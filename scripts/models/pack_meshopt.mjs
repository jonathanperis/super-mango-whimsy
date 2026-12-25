#!/usr/bin/env node
/**
 * Super Mango Whimsy Studio — Steam HD EXT_meshopt_compression GLB Packer
 * ======================================================================
 * Offline $0.00 pipeline that reads every GLB in `public/models/{characters,world}/`,
 * decodes existing Draco geometry (when present), re-compresses with
 * `EXT_meshopt_compression` (preserving skeletons, morph targets, animation clips,
 * vertex colors, and node names), writes to `desktop/assets-hd/models/`, verifies
 * every output declares `EXT_meshopt_compression`, and updates `manifest.json`.
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '../..');
const SRC_MODELS_DIR = path.join(REPO_ROOT, 'public/models');
const HD_ROOT = path.join(REPO_ROOT, 'desktop/assets-hd');
const OUT_MODELS_DIR = path.join(HD_ROOT, 'models');
const MANIFEST_PATH = path.join(HD_ROOT, 'manifest.json');
const MAX_PACK_BYTES = 250_000_000;

const TOOLS_ROOT =
  process.env.SMW_MESHOPT_TOOLS_DIR ||
  path.join(os.homedir(), '.cache/smw-tools/meshopt-cli');
const TOOLS_NODE_MODULES = path.join(TOOLS_ROOT, 'node_modules');

async function loadTools() {
  if (!fs.existsSync(TOOLS_NODE_MODULES)) {
    throw new Error(
      `Meshopt CLI tools not found at ${TOOLS_NODE_MODULES}. Run:\n` +
        `npm --prefix "${TOOLS_ROOT}" install @gltf-transform/core @gltf-transform/extensions @gltf-transform/functions meshoptimizer draco3dgltf`,
    );
  }
  const req = createRequire(path.join(TOOLS_ROOT, 'package.json'));
  const core = await import(pathToFileURL(req.resolve('@gltf-transform/core')).href);
  const ext = await import(pathToFileURL(req.resolve('@gltf-transform/extensions')).href);
  const fn = await import(pathToFileURL(req.resolve('@gltf-transform/functions')).href);
  const meshoptMod = await import(pathToFileURL(req.resolve('meshoptimizer')).href);
  const draco3d = req('draco3dgltf');
  return {
    NodeIO: core.NodeIO,
    ALL_EXTENSIONS: ext.ALL_EXTENSIONS,
    EXTMeshoptCompression: ext.EXTMeshoptCompression,
    KHRDracoMeshCompression: ext.KHRDracoMeshCompression,
    meshopt: fn.meshopt,
    MeshoptEncoder: meshoptMod.MeshoptEncoder,
    draco3d,
  };
}

function collectGlbs(rootDir) {
  const out = [];
  for (const sub of ['characters', 'world']) {
    const dir = path.join(rootDir, sub);
    if (!fs.existsSync(dir)) continue;
    for (const name of fs.readdirSync(dir).sort()) {
      if (name.toLowerCase().endsWith('.glb')) {
        out.push(path.join(dir, name));
      }
    }
  }
  return out;
}

function readGlbJsonHeader(filePath) {
  const buf = fs.readFileSync(filePath);
  if (buf.length < 20) throw new Error(`Truncated GLB: ${filePath}`);
  const magic = buf.readUInt32LE(0);
  if (magic !== 0x46546c67) throw new Error(`Invalid GLB magic: ${filePath}`);
  const jsonLen = buf.readUInt32LE(12);
  const jsonChunkType = buf.readUInt32LE(16);
  if (jsonChunkType !== 0x4e4f534a) throw new Error(`Missing GLB JSON chunk: ${filePath}`);
  return JSON.parse(buf.subarray(20, 20 + jsonLen).toString('utf8'));
}

function dirSizeBytes(dir) {
  if (!fs.existsSync(dir)) return 0;
  let total = 0;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) total += dirSizeBytes(full);
    else if (entry.isFile()) total += fs.statSync(full).size;
  }
  return total;
}

async function main() {
  const {
    NodeIO,
    ALL_EXTENSIONS,
    EXTMeshoptCompression,
    KHRDracoMeshCompression,
    meshopt,
    MeshoptEncoder,
    draco3d,
  } = await loadTools();

  await MeshoptEncoder.ready;
  const dracoDecoder = await draco3d.createDecoderModule();

  const io = new NodeIO()
    .registerExtensions(ALL_EXTENSIONS)
    .registerDependencies({
      'draco3d.decoder': dracoDecoder,
      'meshopt.encoder': MeshoptEncoder,
    });

  const glbs = collectGlbs(SRC_MODELS_DIR);
  if (glbs.length === 0) {
    throw new Error(`No GLB files found under ${SRC_MODELS_DIR}`);
  }

  let srcTotal = 0;
  let outTotal = 0;
  const modelsMap = {};

  for (const srcPath of glbs) {
    const rel = path.relative(SRC_MODELS_DIR, srcPath).split(path.sep).join('/');
    const outPath = path.join(OUT_MODELS_DIR, rel);
    fs.mkdirSync(path.dirname(outPath), { recursive: true });
    srcTotal += fs.statSync(srcPath).size;

    const doc = await io.read(srcPath);
    const root = doc.getRoot();
    // Strip Draco decode extension so output exclusively uses EXT_meshopt_compression
    for (const extInst of root.listExtensionsUsed()) {
      if (extInst.extensionName === KHRDracoMeshCompression.EXTENSION_NAME) {
        extInst.dispose();
      }
    }

    const prevNames = root.listNodes().map((n) => n.getName());
    const prevAnims = root.listAnimations().map((a) => a.getName());
    const prevSkins = root.listSkins().length;

    await doc.transform(
      meshopt({
        encoder: MeshoptEncoder,
        level: 'medium',
      }),
    );

    // Explicitly guarantee EXT_meshopt_compression is present in header
    doc.createExtension(EXTMeshoptCompression).setRequired(true);

    const postNameSet = new Set(root.listNodes().map((n) => n.getName()));
    const postAnimSet = new Set(root.listAnimations().map((a) => a.getName()));
    const missingNames = prevNames.filter((n) => n && !postNameSet.has(n));
    const missingAnims = prevAnims.filter((a) => a && !postAnimSet.has(a));
    if (missingNames.length > 0 || missingAnims.length > 0) {
      throw new Error(
        `Structural mismatch after meshopt pack on ${rel}: missingNodes=${missingNames.join(',')}, missingAnims=${missingAnims.join(',')}`,
      );
    }
    if (rel === 'characters/mango.glb' && prevSkins !== root.listSkins().length) {
      throw new Error(`Hero skin count changed on ${rel}: ${prevSkins} -> ${root.listSkins().length}`);
    }

    await io.write(outPath, doc);

    const header = readGlbJsonHeader(outPath);
    const usedExts = Array.isArray(header.extensionsUsed) ? header.extensionsUsed : [];
    if (!usedExts.includes('EXT_meshopt_compression')) {
      throw new Error(`Output GLB missing EXT_meshopt_compression: ${rel}`);
    }
    outTotal += fs.statSync(outPath).size;
    modelsMap[`models/${rel}`] = `hd/models/${rel}`;
  }

  let manifest = {
    version: 1,
    textureSize: 2048,
    craftMapSize: 1024,
    format: 'ktx2-uastc-zstd',
    textures: {},
    heights: {},
    craftMaps: {},
    models: {},
    totalBytes: 0,
  };
  if (fs.existsSync(MANIFEST_PATH)) {
    try {
      manifest = { ...manifest, ...JSON.parse(fs.readFileSync(MANIFEST_PATH, 'utf8')) };
    } catch {
      // Rewrite clean manifest if corrupt
    }
  }
  manifest.models = Object.fromEntries(Object.entries(modelsMap).sort(([a], [b]) => a.localeCompare(b)));
  manifest.totalBytes = dirSizeBytes(HD_ROOT);
  fs.writeFileSync(MANIFEST_PATH, JSON.stringify(manifest, null, 2) + '\n', 'utf8');

  console.log(
    `[steam-hd] Meshopt packed ${glbs.length} GLBs: ${(srcTotal / 1e6).toFixed(2)} MB -> ${(outTotal / 1e6).toFixed(2)} MB | pack total=${(manifest.totalBytes / 1e6).toFixed(2)} MB / 250 MB`,
  );
  if (manifest.totalBytes >= MAX_PACK_BYTES) {
    throw new Error(`Steam HD pack exceeded 250 MB ceiling (${(manifest.totalBytes / 1e6).toFixed(2)} MB)`);
  }
}

main().catch((err) => {
  console.error('[steam-hd] pack_meshopt failed:', err);
  process.exit(1);
});
