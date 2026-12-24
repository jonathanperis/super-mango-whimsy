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

/**
 * electron-builder afterPack hook that strips unused Chromium locale .pak files.
 */
exports.default = async function afterPack(context) {
  const localesDir = path.join(context.appOutDir, 'locales');
  const res = pruneLocalesDir(localesDir);
  const savedMb = (res.savedBytes / (1024 * 1024)).toFixed(2);
  console.log(`[prune-locales] Kept ${res.keptCount} locales, stripped ${res.removedCount} (.pak) saving ${savedMb} MB`);
};

exports.KEEP_LOCALES = KEEP_LOCALES;
exports.pruneLocalesDir = pruneLocalesDir;
