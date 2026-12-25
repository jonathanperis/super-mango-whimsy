'use strict';

const fs = require('node:fs');
const path = require('node:path');

const KEEP_LOCALES = new Set([
  'en-US.pak',
  'pt-BR.pak',
  'es.pak',
  'es-419.pak',
  'fr.pak',
  'de.pak',
  'ja.pak',
  'zh-CN.pak',
  'ko.pak',
]);

function pruneLocalesDir(localesDir) {
  if (!fs.existsSync(localesDir)) {
    return { removedCount: 0, savedBytes: 0, keptCount: 0 };
  }
  let removedCount = 0;
  let keptCount = 0;
  let savedBytes = 0;
  for (const name of fs.readdirSync(localesDir)) {
    if (!name.endsWith('.pak')) continue;
    if (KEEP_LOCALES.has(name)) {
      keptCount += 1;
      continue;
    }
    const full = path.join(localesDir, name);
    try {
      savedBytes += fs.statSync(full).size;
      fs.unlinkSync(full);
      removedCount += 1;
    } catch {
      // Ignore locked/missing file
    }
  }
  return { removedCount, savedBytes, keptCount };
}

const PLATFORM_STEAMWORKS_DIR = {
  linux: 'linux64',
  win32: 'win64',
  darwin: 'osx',
};

function dirSizeBytes(dir) {
  let total = 0;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      total += dirSizeBytes(full);
    } else if (entry.isFile()) {
      try {
        total += fs.statSync(full).size;
      } catch {
        // Ignore transient stat error
      }
    }
  }
  return total;
}

const KEEP_MAC_LPROJ = new Set([
  'Base.lproj',
  'en.lproj',
  'en_US.lproj',
  'pt_BR.lproj',
  'pt_PT.lproj',
  'es.lproj',
  'es_419.lproj',
  'fr.lproj',
  'de.lproj',
  'ja.lproj',
  'zh_CN.lproj',
  'ko.lproj',
]);

function findMacAppDirs(appOutDir) {
  if (!fs.existsSync(appOutDir)) return [];
  try {
    return fs
      .readdirSync(appOutDir, { withFileTypes: true })
      .filter((d) => d.isDirectory() && d.name.endsWith('.app'))
      .map((d) => path.join(appOutDir, d.name));
  } catch {
    return [];
  }
}

function pruneMacLprojDirs(appOutDir) {
  let removedCount = 0;
  let keptCount = 0;
  let savedBytes = 0;
  const appDirs = findMacAppDirs(appOutDir);
  for (const appDir of appDirs) {
    const resDirs = [
      path.join(appDir, 'Contents', 'Frameworks', 'Electron Framework.framework', 'Versions', 'A', 'Resources'),
      path.join(appDir, 'Contents', 'Resources'),
    ];
    for (const resDir of resDirs) {
      if (!fs.existsSync(resDir)) continue;
      for (const entry of fs.readdirSync(resDir, { withFileTypes: true })) {
        if (!entry.isDirectory() || !entry.name.endsWith('.lproj')) continue;
        if (KEEP_MAC_LPROJ.has(entry.name)) {
          keptCount += 1;
          continue;
        }
        const full = path.join(resDir, entry.name);
        try {
          savedBytes += dirSizeBytes(full);
          fs.rmSync(full, { recursive: true, force: true });
          removedCount += 1;
        } catch {
          // Ignore locked/missing dir
        }
      }
    }
  }
  return { removedCount, savedBytes, keptCount };
}

function pruneForeignSteamworksBinaries(appOutDir, electronPlatformName) {
  const keepDir = PLATFORM_STEAMWORKS_DIR[electronPlatformName] || null;
  if (!keepDir) {
    return { removedDirs: [], savedBytes: 0 };
  }
  const candidates = [
    path.join(appOutDir, 'resources', 'app.asar.unpacked', 'node_modules', 'steamworks.js', 'dist'),
    path.join(appOutDir, 'resources', 'app', 'node_modules', 'steamworks.js', 'dist'),
    path.join(appOutDir, 'node_modules', 'steamworks.js', 'dist'),
  ];
  for (const appDir of findMacAppDirs(appOutDir)) {
    candidates.push(
      path.join(appDir, 'Contents', 'Resources', 'app.asar.unpacked', 'node_modules', 'steamworks.js', 'dist'),
      path.join(appDir, 'Contents', 'Resources', 'app', 'node_modules', 'steamworks.js', 'dist'),
    );
  }
  const removedDirs = [];
  let savedBytes = 0;
  for (const distDir of candidates) {
    if (!fs.existsSync(distDir)) continue;
    for (const name of fs.readdirSync(distDir)) {
      if (name === keepDir) continue;
      if (name !== 'linux64' && name !== 'win64' && name !== 'osx') continue;
      const full = path.join(distDir, name);
      try {
        if (!fs.statSync(full).isDirectory()) continue;
        savedBytes += dirSizeBytes(full);
        fs.rmSync(full, { recursive: true, force: true });
        removedDirs.push(full);
      } catch {
        // Ignore missing/locked folder
      }
    }
  }
  return { removedDirs, savedBytes };
}

/**
 * electron-builder afterPack hook that strips unused Chromium locale .pak / macOS .lproj
 * files and foreign-OS steamworks.js native binaries.
 */
exports.default = async function afterPack(context) {
  const localesDir = path.join(context.appOutDir, 'locales');
  const res = pruneLocalesDir(localesDir);
  const savedMb = (res.savedBytes / (1024 * 1024)).toFixed(2);
  console.log(`[prune-locales] Kept ${res.keptCount} locales, stripped ${res.removedCount} (.pak) saving ${savedMb} MB`);

  const macRes = pruneMacLprojDirs(context.appOutDir);
  if (macRes.removedCount > 0 || macRes.keptCount > 0) {
    const macSavedMb = (macRes.savedBytes / (1024 * 1024)).toFixed(2);
    console.log(`[prune-locales] Kept ${macRes.keptCount} macOS .lproj, stripped ${macRes.removedCount} saving ${macSavedMb} MB`);
  }

  const sw = pruneForeignSteamworksBinaries(context.appOutDir, context.electronPlatformName || process.platform);
  const swSavedMb = (sw.savedBytes / (1024 * 1024)).toFixed(2);
  console.log(`[prune-locales] Stripped ${sw.removedDirs.length} foreign steamworks.js dir(s) saving ${swSavedMb} MB`);
};

exports.KEEP_LOCALES = KEEP_LOCALES;
exports.KEEP_MAC_LPROJ = KEEP_MAC_LPROJ;
exports.pruneLocalesDir = pruneLocalesDir;
exports.pruneMacLprojDirs = pruneMacLprojDirs;
exports.pruneForeignSteamworksBinaries = pruneForeignSteamworksBinaries;
