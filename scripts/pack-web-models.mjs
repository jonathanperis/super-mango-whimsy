#!/usr/bin/env node
/**
 * Packs World 1 GLBs (`w1_models.pack.gz`, 36 models) and Extra Biome GLBs
 * (`extra_models.pack.gz`, 12 models) into two gzipped binary archives so the
 * browser downloads 1 compressed archive instead of 36 uncompressed `.glb` files
 * on World 1 boot (`0` leaked non-World-1 models).
 *
 * Binary format (`SMWP` v1, little-endian):
 *   4B magic "SMWP" | u32 count
 *   count × [ u16 keyLen | u8 animated | u8 reserved | u32 byteLen | keyUtf8 | glbBytes ]
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import zlib from 'node:zlib';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const ASSETS_TS = path.join(ROOT, 'src/web-blood/assets.ts');
const PUBLIC_DIR = path.join(ROOT, 'public');

function parseModelArray(src, exportName) {
  const re = new RegExp(`export const ${exportName}[^=]*=\\s*\\[([\\s\\S]*?)\\];`);
  const match = re.exec(src);
  if (!match) throw new Error(`[pack-web-models] could not find ${exportName} in assets.ts`);
  const out = [];
  const itemRe = /\{\s*key:\s*'([^']+)'\s*,\s*url:\s*'([^']+)'\s*,\s*animated:\s*(true|false)\s*\}/g;
  let m;
  while ((m = itemRe.exec(match[1])) !== null) {
    out.push({ key: m[1], url: m[2], animated: m[3] === 'true' });
  }
  if (out.length === 0) throw new Error(`[pack-web-models] parsed 0 entries for ${exportName}`);
  return out;
}

function packModels(defs, outRelPath) {
  const chunks = [];
  const hdr = Buffer.alloc(8);
  hdr.write('SMWP', 0, 4, 'ascii');
  hdr.writeUInt32LE(defs.length, 4);
  chunks.push(hdr);

  let rawGlbTotal = 0;
  for (const def of defs) {
    const rel = def.url.replace(/^\.\//, '');
    const full = path.join(PUBLIC_DIR, rel);
    const glb = fs.readFileSync(full);
    rawGlbTotal += glb.byteLength;
    const keyBuf = Buffer.from(def.key, 'utf8');
    const rec = Buffer.alloc(8);
    rec.writeUInt16LE(keyBuf.byteLength, 0);
    rec.writeUInt8(def.animated ? 1 : 0, 2);
    rec.writeUInt8(0, 3);
    rec.writeUInt32LE(glb.byteLength, 4);
    chunks.push(rec, keyBuf, glb);
  }
  const rawPack = Buffer.concat(chunks);
  const gzPack = zlib.gzipSync(rawPack, { level: 9 });
  const outPath = path.join(PUBLIC_DIR, outRelPath);
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, gzPack);
  console.log(
    `[pack-web-models] ${defs.length} models -> public/${outRelPath} (${gzPack.byteLength} B gz from ${rawGlbTotal} B raw GLBs, saved ${rawGlbTotal - gzPack.byteLength} B)`,
  );
}

const assetsSrc = fs.readFileSync(ASSETS_TS, 'utf8');
const w1 = parseModelArray(assetsSrc, 'WORLD1_MODELS');
const extra = parseModelArray(assetsSrc, 'EXTRA_BIOME_MODELS');
packModels(w1, 'models/w1_models.pack.gz');
packModels(extra, 'models/extra_models.pack.gz');
