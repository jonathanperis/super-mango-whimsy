#!/usr/bin/env node
/**
 * Compiles `blood/apps/mango_web` into `public/wasm/mango_web.wasm` (`0` Wasm imports).
 */
import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import zlib from 'node:zlib';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const BLOOD_DIR = path.join(ROOT, 'blood');
const OUT_WASM = path.join(ROOT, 'public/wasm/mango_web.wasm');
const OUT_WASM_GZ = path.join(ROOT, 'public/wasm/mango_web.wasm.gz');

fs.mkdirSync(path.dirname(OUT_WASM), { recursive: true });
execFileSync('node', [path.join(ROOT, 'scripts/export-web-stages.mjs')], { stdio: 'inherit' });
execFileSync('node', [path.join(ROOT, 'scripts/pack-web-models.mjs')], { stdio: 'inherit' });

const env = {
  ...process.env,
  PATH: `${process.env.HOME ?? ''}/.blood/bin:${process.env.HOME ?? ''}/.blood/toolchains/v0.0.22:${process.env.PATH ?? ''}`,
};

execFileSync('blood', ['load', '.'], { cwd: BLOOD_DIR, env, stdio: 'inherit' });
execFileSync(
  'blood',
  ['build', 'mango_web.root', '--target', 'wasm32', '--emit', 'cdylib', '--release', '--opt', 'z', '-o', OUT_WASM],
  { cwd: BLOOD_DIR, env, stdio: 'inherit' },
);

const wasmOptBin = process.env.WASM_OPT_BIN || 'wasm-opt';
execFileSync(
  wasmOptBin,
  ['-Oz', '--all-features', '--low-memory-unused', '--strip-debug', '--strip-producers', OUT_WASM, '-o', OUT_WASM],
  { env, stdio: 'inherit' },
);

const bytes = fs.readFileSync(OUT_WASM);
const mod = new WebAssembly.Module(bytes);
const imports = WebAssembly.Module.imports(mod);
const exportsList = WebAssembly.Module.exports(mod);
const sha256 = crypto.createHash('sha256').update(bytes).digest('hex');

if (imports.length !== 0) {
  throw new Error(`[build-web-wasm] expected 0 Wasm imports, got ${imports.length}: ${JSON.stringify(imports)}`);
}
if (exportsList.length !== 43) {
  throw new Error(`[build-web-wasm] expected 43 Wasm exports, got ${exportsList.length}`);
}

const gzBytes = zlib.gzipSync(bytes, { level: 9 });
fs.writeFileSync(OUT_WASM_GZ, gzBytes);
fs.unlinkSync(OUT_WASM);

console.log(
  `[build-web-wasm] ${path.relative(ROOT, OUT_WASM_GZ)}: ${gzBytes.byteLength} B gz (from ${bytes.byteLength} B raw), imports=${imports.length}, exports=${exportsList.length}, sha256=${sha256}`,
);
