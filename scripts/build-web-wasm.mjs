#!/usr/bin/env node
/**
 * Compiles `blood/apps/mango_web` into `public/wasm/mango_web.wasm` (`0` Wasm imports, `< 4.0 MB`).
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
const MAX_WASM_BYTES = 4_000_000;

fs.mkdirSync(path.dirname(OUT_WASM), { recursive: true });
execFileSync('node', [path.join(ROOT, 'scripts/export-web-stages.mjs')], { stdio: 'inherit' });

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

const bytes = fs.readFileSync(OUT_WASM);
const mod = new WebAssembly.Module(bytes);
const imports = WebAssembly.Module.imports(mod);
const sha256 = crypto.createHash('sha256').update(bytes).digest('hex');

if (imports.length !== 0) {
  throw new Error(`[build-web-wasm] expected 0 Wasm imports, got ${imports.length}: ${JSON.stringify(imports)}`);
}
if (bytes.byteLength > MAX_WASM_BYTES) {
  throw new Error(`[build-web-wasm] exceeded ${MAX_WASM_BYTES} B cap: ${bytes.byteLength} B`);
}

const gzBytes = zlib.gzipSync(bytes, { level: 9 });
fs.writeFileSync(OUT_WASM_GZ, gzBytes);
fs.unlinkSync(OUT_WASM);

console.log(
  `[build-web-wasm] ${path.relative(ROOT, OUT_WASM_GZ)}: ${gzBytes.byteLength} B gz (from ${bytes.byteLength} B raw), imports=${imports.length}, sha256=${sha256}`,
);
