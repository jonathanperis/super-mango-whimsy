'use strict';

const fs = require('node:fs');
const path = require('node:path');

const CLOUD_FILENAME = 'storage.json';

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

/**
 * Atomic JSON key-value store persisted under `<baseDir>/storage.json`,
 * mirrored to Steam Cloud (`ISteamRemoteStorage`) when Steamworks is active.
 */
function createCloudStore(options = {}) {
  const baseDir = options.baseDir || path.join(process.cwd(), 'smw-cloud');
  const steamBridge = options.steamBridge || null;
  const storePath = path.join(baseDir, CLOUD_FILENAME);
  let cache = null;
  let dirty = false;

  function loadAllSync() {
    if (cache) return { ...cache };
    ensureDir(baseDir);
    let loaded = {};
    if (fs.existsSync(storePath)) {
      try {
        const parsed = JSON.parse(fs.readFileSync(storePath, 'utf8'));
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
          for (const [k, v] of Object.entries(parsed)) {
            if (typeof v === 'string') loaded[k] = v;
          }
        }
      } catch {
        loaded = {};
      }
    } else if (steamBridge && steamBridge.isSteamActive && steamBridge.isSteamActive()) {
      try {
        const raw = steamBridge.cloudRead(CLOUD_FILENAME);
        if (raw) {
          const parsed = JSON.parse(raw);
          if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
            for (const [k, v] of Object.entries(parsed)) {
              if (typeof v === 'string') loaded[k] = v;
            }
          }
        }
      } catch {
        // Ignore corrupt remote file on initial boot
      }
    }
    cache = loaded;
    return { ...cache };
  }

  function persistLocal() {
    if (!cache) return;
    atomicWriteJson(storePath, cache);
  }

  function readKey(key) {
    if (typeof key !== 'string' || !key) return null;
    if (!cache) loadAllSync();
    return Object.prototype.hasOwnProperty.call(cache, key) ? cache[key] : null;
  }

  function writeKey(key, serialized) {
    if (typeof key !== 'string' || !key) return;
    if (!cache) loadAllSync();
    cache[key] = String(serialized);
    dirty = true;
    try {
      persistLocal();
    } catch {
      // Keep in-memory copy even if disk is temporarily busy
    }
    if (steamBridge && steamBridge.isSteamActive && steamBridge.isSteamActive()) {
      try {
        steamBridge.cloudWrite(CLOUD_FILENAME, JSON.stringify(cache));
      } catch {
        // Deferred to explicit flushCloud()
      }
    }
  }

  function removeKey(key) {
    if (typeof key !== 'string' || !key) return;
    if (!cache) loadAllSync();
    if (!Object.prototype.hasOwnProperty.call(cache, key)) return;
    delete cache[key];
    dirty = true;
    try {
      persistLocal();
    } catch {
      // Ignore transient disk error
    }
    if (steamBridge && steamBridge.isSteamActive && steamBridge.isSteamActive()) {
      try {
        if (Object.keys(cache).length === 0) {
          steamBridge.cloudDelete(CLOUD_FILENAME);
        } else {
          steamBridge.cloudWrite(CLOUD_FILENAME, JSON.stringify(cache));
        }
      } catch {
        // Deferred to flushCloud()
      }
    }
  }

  async function flushCloud() {
    if (!cache) loadAllSync();
    persistLocal();
    if (!steamBridge || !steamBridge.isSteamActive || !steamBridge.isSteamActive()) {
      dirty = false;
      return true;
    }
    try {
      const ok = steamBridge.cloudWrite(CLOUD_FILENAME, JSON.stringify(cache));
      if (ok) dirty = false;
      return Boolean(ok);
    } catch {
      return false;
    }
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
    const result = await dialog.showSaveDialog(win || undefined, {
      defaultPath: safeName,
      filters,
    });
    if (result.canceled || !result.filePath) {
      return false;
    }
    if (data instanceof Uint8Array || Buffer.isBuffer(data)) {
      fs.writeFileSync(result.filePath, Buffer.from(data));
    } else {
      fs.writeFileSync(result.filePath, String(data), 'utf8');
    }
    return true;
  }

  async function importProjectFile(win, dialogImpl) {
    const dialog = dialogImpl;
    if (!dialog || typeof dialog.showOpenDialog !== 'function') {
      return null;
    }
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
    return {
      filename: path.basename(chosen),
      content: fs.readFileSync(chosen, 'utf8'),
    };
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
  createCloudStore,
};
