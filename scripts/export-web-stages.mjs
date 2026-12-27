#!/usr/bin/env node
/**
 * Generates compact `public/data/campaign_stages.json` containing all 35 campaign stages
 * (`w1_p1..w7_p5`, remapping slot 4 `00_sandbox_01` -> `w1_p5`, dropping the trailing duplicate,
 * and omitting duplicated pre-encoded `smw1z` strings) for the Blood Wasm32 web build.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import zlib from 'node:zlib';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const SRC = path.join(ROOT, 'tests/fixtures/blood-parity/stages_35.json');
const OUT = path.join(ROOT, 'public/data/campaign_stages.json');
const OUT_GZ = path.join(ROOT, 'public/data/campaign_stages.json.gz');

const data = JSON.parse(fs.readFileSync(SRC, 'utf8'));
const seen = new Set();
const stages = [];
for (let i = 0; i < data.stages.length; i += 1) {
  const s = data.stages[i];
  const mappedId = i === 4 && s.id === '00_sandbox_01' ? 'w1_p5' : s.id;
  if (!mappedId || mappedId === '00_sandbox_01' || seen.has(mappedId)) continue;
  seen.add(mappedId);
  const level = s.level && typeof s.level === 'object' ? { ...s.level, id: mappedId } : s.level;
  stages.push({ id: mappedId, level });
}
const slim = { stages };
if (slim.stages.length !== 35) {
  throw new Error(`[export-web-stages] expected 35 stages, got ${slim.stages.length}`);
}

fs.mkdirSync(path.dirname(OUT), { recursive: true });
const outText = JSON.stringify(slim);
const gzBuf = zlib.gzipSync(Buffer.from(outText, 'utf8'), { level: 9 });
fs.writeFileSync(OUT, outText, 'utf8');
fs.writeFileSync(OUT_GZ, gzBuf);
console.log(
  `[export-web-stages] wrote ${slim.stages.length} stages -> ${path.relative(ROOT, OUT)} (${Buffer.byteLength(outText, 'utf8')} B raw, ${gzBuf.byteLength} B gz)`,
);
