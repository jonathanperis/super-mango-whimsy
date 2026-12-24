'use strict';

const fs = require('node:fs');
const path = require('node:path');

const CLOUD_FILENAME = 'storage.json';
const META_KEY = '_meta';
const MAX_PROJECT_FILE_BYTES = 5 * 1024 * 1024;
const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype', META_KEY]);

function isSafeKey(key) {
  return typeof key === 'string' && key.length > 0 && !FORBIDDEN_KEYS.has(key) && !FORBIDDEN_KEYS.has(key.toLowerCase());
}

function ensureDir(dir) {
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
}

function atomicWriteJson(filePath, data) {
  ensureDir(path.dirname(filePath));
  const tmpPath = `${filePath}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(data, null, 2), 'utf8');
  fs.renameSync(tmpPath, filePath);
}

function parseEnvelope(rawText, fallbackTs = 0) {
  const values = Object.create(null);
  const timestamps = Object.create(null);
  if (typeof rawText !== 'string' || !rawText.trim()) {
    return { ok: false, values, timestamps, hasAny: false };
  }
  let parsed;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    return { ok: false, values, timestamps, hasAny: false };
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return { ok: false, values, timestamps, hasAny: false };
  }
  const meta = parsed[META_KEY];
  const metaKeys = meta && typeof meta === 'object' && !Array.isArray(meta) && meta.keys && typeof meta.keys === 'object' && !Array.isArray(meta.keys)
    ? meta.keys
    : null;
  const metaUpdatedAt = meta && typeof meta === 'object' && Number.isFinite(Number(meta.updatedAt))
    ? Number(meta.updatedAt)
    : fallbackTs;

  let hasAny = false;
  for (const [k, v] of Object.entries(parsed)) {
    if (!isSafeKey(k)) continue;
    if (typeof v !== 'string') continue;
    values[k] = v;
    const rawTs = metaKeys && Object.prototype.hasOwnProperty.call(metaKeys, k) ? Number(metaKeys[k]) : NaN;
    timestamps[k] = Number.isFinite(rawTs) ? rawTs : metaUpdatedAt;
    hasAny = true;
  }
  return { ok: true, values, timestamps, hasAny };
}

/**
 * Atomic JSON key-value store persisted under `<baseDir>/storage.json`,
 * mirrored to Steam Cloud (`ISteamRemoteStorage`) when Steamworks is active.
 * Uses per-key timestamps (`_meta.keys`) so PC <-> Steam Deck boots merge
 * cleanly instead of clobbering newer remote saves.
 */
function createCloudStore(options = {}) {
  const baseDir = options.baseDir || path.join(process.cwd(), 'smw-cloud');
  const steamBridge = options.steamBridge || null;
  const localDebounceMs = Math.max(0, Number.isFinite(options.localDebounceMs) ? Number(options.localDebounceMs) : 500);
  const cloudDebounceMs = Math.max(0, Number.isFinite(options.cloudDebounceMs) ? Number(options.cloudDebounceMs) : 3500);
  const storePath = path.join(baseDir, CLOUD_FILENAME);

  let cache = null;
  let keyTimestamps = null;
  let dirty = false;
  let localDirty = false;
  let cloudDirty = false;
  let localTimer = null;
  let cloudTimer = null;
  let suppressEmptyCloudOverwrite = false;

  function serializeEnvelope() {
    const now = Date.now();
    const out = {
      [META_KEY]: {
        version: 2,
        updatedAt: now,
        keys: { ...keyTimestamps },
      },
    };
    for (const key of Object.keys(cache)) {
      if (isSafeKey(key)) {
        out[key] = cache[key];
      }
    }
    return out;
  }

  function clearTimers() {
    if (localTimer) {
      clearTimeout(localTimer);
      localTimer = null;
    }
    if (cloudTimer) {
      clearTimeout(cloudTimer);
      cloudTimer = null;
    }
  }

  function persistLocal() {
    if (!cache) return false;
    try {
      atomicWriteJson(storePath, serializeEnvelope());
      localDirty = false;
      return true;
    } catch {
      return false;
    }
  }

  function writeRemoteCloud() {
    if (!cache) return false;
    if (!steamBridge || !steamBridge.isSteamActive || !steamBridge.isSteamActive()) {
      cloudDirty = false;
      dirty = localDirty;
      return true;
    }
    if (suppressEmptyCloudOverwrite && Object.keys(cache).length === 0) {
      return false;
    }
    try {
      const ok = Boolean(steamBridge.cloudWrite(CLOUD_FILENAME, JSON.stringify(serializeEnvelope())));
      if (ok) {
        cloudDirty = false;
        dirty = localDirty;
      }
      return ok;
    } catch {
      return false;
    }
  }

  function scheduleLocalPersist() {
    if (localDebounceMs <= 0) {
      persistLocal();
      return;
    }
    if (localTimer) return;
    localTimer = setTimeout(() => {
      localTimer = null;
      if (localDirty) persistLocal();
    }, localDebounceMs);
    if (typeof localTimer.unref === 'function') localTimer.unref();
  }

  function scheduleCloudSync() {
    if (!steamBridge || !steamBridge.isSteamActive || !steamBridge.isSteamActive()) return;
    if (cloudDebounceMs <= 0) {
      writeRemoteCloud();
      return;
    }
    if (cloudTimer) return;
    cloudTimer = setTimeout(() => {
      cloudTimer = null;
      if (cloudDirty) writeRemoteCloud();
    }, cloudDebounceMs);
    if (typeof cloudTimer.unref === 'function') cloudTimer.unref();
  }

  function loadAllSync() {
    if (cache) return { ...cache };
    ensureDir(baseDir);

    let localEnv = { ok: false, values: Object.create(null), timestamps: Object.create(null), hasAny: false };
    let localCorrupt = false;
    if (fs.existsSync(storePath)) {
      let localMtime = 0;
      try {
        localMtime = Math.floor(fs.statSync(storePath).mtimeMs || 0);
      } catch {
        localMtime = 0;
      }
      try {
        const rawLocal = fs.readFileSync(storePath, 'utf8');
        localEnv = parseEnvelope(rawLocal, localMtime);
        if (!localEnv.ok) {
          localCorrupt = true;
        }
      } catch {
        localCorrupt = true;
      }
      if (localCorrupt) {
        try {
          fs.copyFileSync(storePath, `${storePath}.corrupt.${Date.now()}`);
        } catch {
          // Best-effort forensic backup
        }
      }
    }

    let remoteEnv = { ok: false, values: Object.create(null), timestamps: Object.create(null), hasAny: false };
    if (steamBridge && steamBridge.isSteamActive && steamBridge.isSteamActive()) {
      try {
        const rawRemote = steamBridge.cloudRead(CLOUD_FILENAME);
        if (typeof rawRemote === 'string' && rawRemote.trim()) {
          remoteEnv = parseEnvelope(rawRemote, 0);
        }
      } catch {
        // Ignore transient remote read error
      }
    }

    const merged = Object.create(null);
    const mergedTs = Object.create(null);
    const allKeys = new Set([
      ...Object.keys(localEnv.values),
      ...Object.keys(remoteEnv.values),
    ]);

    for (const k of allKeys) {
      if (!isSafeKey(k)) continue;
      const hasLocal = Object.prototype.hasOwnProperty.call(localEnv.values, k);
      const hasRemote = Object.prototype.hasOwnProperty.call(remoteEnv.values, k);
      if (hasLocal && hasRemote) {
        const lTs = localEnv.timestamps[k] || 0;
        const rTs = remoteEnv.timestamps[k] || 0;
        if (rTs >= lTs) {
          merged[k] = remoteEnv.values[k];
          mergedTs[k] = rTs;
        } else {
          merged[k] = localEnv.values[k];
          mergedTs[k] = lTs;
        }
      } else if (hasRemote) {
        merged[k] = remoteEnv.values[k];
        mergedTs[k] = remoteEnv.timestamps[k] || 0;
      } else if (hasLocal) {
        merged[k] = localEnv.values[k];
        mergedTs[k] = localEnv.timestamps[k] || 0;
      }
    }

    if (localCorrupt && !remoteEnv.hasAny && Object.keys(merged).length === 0) {
      suppressEmptyCloudOverwrite = true;
    }

    cache = merged;
    keyTimestamps = mergedTs;

    if (remoteEnv.hasAny && (localCorrupt || !fs.existsSync(storePath))) {
      persistLocal();
    }

    return { ...cache };
  }

  function readKey(key) {
    if (!isSafeKey(key)) return null;
    if (!cache) loadAllSync();
    return Object.prototype.hasOwnProperty.call(cache, key) ? cache[key] : null;
  }

  function writeKey(key, serialized) {
    if (!isSafeKey(key)) return;
    if (!cache) loadAllSync();
    cache[key] = String(serialized);
    keyTimestamps[key] = Date.now();
    suppressEmptyCloudOverwrite = false;
    dirty = true;
    localDirty = true;
    cloudDirty = true;
    scheduleLocalPersist();
    scheduleCloudSync();
  }

  function removeKey(key) {
    if (!isSafeKey(key)) return;
    if (!cache) loadAllSync();
    if (!Object.prototype.hasOwnProperty.call(cache, key)) return;
    delete cache[key];
    delete keyTimestamps[key];
    suppressEmptyCloudOverwrite = false;
    dirty = true;
    localDirty = true;
    cloudDirty = true;
    scheduleLocalPersist();
    scheduleCloudSync();
  }

  async function flushCloud() {
    if (!cache) loadAllSync();
    clearTimers();
    const localOk = persistLocal();
    if (!steamBridge || !steamBridge.isSteamActive || !steamBridge.isSteamActive()) {
      dirty = !localOk;
      cloudDirty = false;
      return localOk;
    }
    if (suppressEmptyCloudOverwrite && Object.keys(cache).length === 0) {
      return false;
    }
    const remoteOk = writeRemoteCloud();
    return localOk && remoteOk;
  }

  function getCloudStatus() {
    const env = steamBridge?.getSteamEnvironment?.();
    const remoteFiles = steamBridge?.isSteamActive?.() ? steamBridge.cloudListFiles?.() : null;
    if (Array.isArray(remoteFiles)) {
      const totalBytes = remoteFiles.reduce((acc, f) => acc + (Number(f.size) || 0), 0);
      return {
        enabledForAccount: Boolean(env?.cloudEnabledForAccount),
        enabledForApp: Boolean(env?.cloudEnabledForApp),
        files: remoteFiles,
        totalBytes,
      };
    }
    ensureDir(baseDir);
    const files = [];
    let totalBytes = 0;
    try {
      for (const name of fs.readdirSync(baseDir)) {
        const full = path.join(baseDir, name);
        const st = fs.statSync(full);
        if (st.isFile()) {
          files.push({ name, size: st.size });
          totalBytes += st.size;
        }
      }
    } catch {
      // Ignore directory stat errors
    }
    return {
      enabledForAccount: false,
      enabledForApp: false,
      files,
      totalBytes,
    };
  }

  async function exportProjectFile(win, filename, data, dialogImpl) {
    const dialog = dialogImpl;
    const safeName = path.basename(String(filename || 'stage.smwlevel'));
    const ext = path.extname(safeName).replace(/^\./, '').toLowerCase();
    const filters =
      ext === 'png'
        ? [{ name: 'PNG Image', extensions: ['png'] }]
        : ext === 'smwpack'
          ? [{ name: 'Super Mango Course Pack', extensions: ['smwpack', 'json'] }]
          : [{ name: 'Super Mango Stage', extensions: ['smwlevel', 'json'] }];
    if (!dialog || typeof dialog.showSaveDialog !== 'function') {
      return false;
    }
    const payload = data instanceof Uint8Array || Buffer.isBuffer(data)
      ? Buffer.from(data)
      : Buffer.from(String(data ?? ''), 'utf8');
    if (payload.byteLength > MAX_PROJECT_FILE_BYTES) {
      return false;
    }
    try {
      const result = await dialog.showSaveDialog(win || undefined, {
        defaultPath: safeName,
        filters,
      });
      if (result.canceled || !result.filePath) {
        return false;
      }
      fs.writeFileSync(result.filePath, payload);
      return true;
    } catch {
      return false;
    }
  }

  async function importProjectFile(win, dialogImpl) {
    const dialog = dialogImpl;
    if (!dialog || typeof dialog.showOpenDialog !== 'function') {
      return null;
    }
    try {
      const result = await dialog.showOpenDialog(win || undefined, {
        properties: ['openFile'],
        filters: [
          { name: 'Super Mango Projects', extensions: ['smwlevel', 'smwpack', 'json'] },
        ],
      });
      if (result.canceled || !result.filePaths || result.filePaths.length === 0) {
        return null;
      }
      const chosen = result.filePaths[0];
      const st = fs.statSync(chosen);
      if (!st.isFile() || st.size > MAX_PROJECT_FILE_BYTES) {
        return null;
      }
      return {
        filename: path.basename(chosen),
        content: fs.readFileSync(chosen, 'utf8'),
      };
    } catch {
      return null;
    }
  }

  return {
    storePath,
    loadAllSync,
    readKey,
    writeKey,
    removeKey,
    flushCloud,
    getCloudStatus,
    exportProjectFile,
    importProjectFile,
    isDirty: () => dirty,
  };
}

module.exports = {
  CLOUD_FILENAME,
  MAX_PROJECT_FILE_BYTES,
  createCloudStore,
};
