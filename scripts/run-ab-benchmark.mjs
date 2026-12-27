#!/usr/bin/env node
/**
 * Reproducible A/B Benchmark Suite — Super Mango Whimsy
 * Compares live TypeScript/Three.js/Electron+WebGL2 baseline vs Native Blood+Fletch (Metal/Vulkan).
 * Zero runtime edits, zero paid spend ($0.00).
 *
 * Usage:
 *   node scripts/run-ab-benchmark.mjs [--blood-bin /tmp/mango_linux_m4]
 */
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const ROOT = process.cwd();
const bloodBinIdx = process.argv.indexOf('--blood-bin');
const bloodBin = bloodBinIdx !== -1 && bloodBinIdx + 1 < process.argv.length ? process.argv[bloodBinIdx + 1] : '';

function dirSizeBytes(p) {
  if (!fs.existsSync(p)) return 0;
  const st = fs.statSync(p);
  if (st.isFile()) return st.size;
  let total = 0;
  for (const entry of fs.readdirSync(p)) {
    total += dirSizeBytes(path.join(p, entry));
  }
  return total;
}

function countLoc(dir, exts, excludeDirs = []) {
  if (!fs.existsSync(dir)) return 0;
  let total = 0;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (excludeDirs.includes(entry.name)) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      total += countLoc(full, exts, excludeDirs);
    } else if (entry.isFile() && exts.some((ext) => entry.name.endsWith(ext))) {
      const content = fs.readFileSync(full, 'utf8');
      total += content.split('\n').length;
    }
  }
  return total;
}

const footprints = {
  dist_bytes: dirSizeBytes(path.join(ROOT, 'dist')),
  dist_steam_bytes: dirSizeBytes(path.join(ROOT, 'dist-steam')),
  electron_dist_bytes: dirSizeBytes(path.join(ROOT, 'desktop/node_modules/electron/dist')),
  assets_hd_bytes: dirSizeBytes(path.join(ROOT, 'desktop/assets-hd')),
  assets_blood_bytes: dirSizeBytes(path.join(ROOT, 'desktop/assets-blood')),
  fixtures_bytes: dirSizeBytes(path.join(ROOT, 'tests/fixtures/blood-parity')),
  src_loc: countLoc(path.join(ROOT, 'src'), ['.ts', '.css']),
  blood_loc: countLoc(path.join(ROOT, 'blood'), ['.blood', '.c', '.h'], ['.blood']),
};

const bunBenchScript = `
import { readFileSync } from "fs";
import { decodeLevelShareCode, encodeLevelShareCode } from "./src/level/codec.ts";
import { computeClearCheckDigest } from "./src/editor/clearCheck.ts";
import { encodeQrMatrix } from "./src/editor/qr.ts";
import { analyzePacingByScreen, auditLevelReachability } from "./src/editor/pacingAnalyzer.ts";
import { PhysicsWorld } from "./src/physics/physicsWorld.ts";
const stages = JSON.parse(readFileSync("tests/fixtures/blood-parity/stages_35.json", "utf8")).stages;

const tc0 = performance.now();
for (let r = 0; r < 5; r++) {
  for (const s of stages) {
    const dec = await decodeLevelShareCode(s.smw1z);
    const enc = await encodeLevelShareCode(dec);
    if (!enc.startsWith("smw1z.")) throw new Error("codec fail");
  }
}
const codec_36_ms = (performance.now() - tc0) / 5;

const tp0 = performance.now();
for (let r = 0; r < 10; r++) {
  for (const s of stages) {
    computeClearCheckDigest(s.level);
    analyzePacingByScreen(s.level);
    auditLevelReachability(s.level);
  }
}
const pacing_36_ms = (performance.now() - tp0) / 10;

const tq0 = performance.now();
for (let r = 0; r < 10; r++) encodeQrMatrix(stages[0].smw1z);
const qr_1_1_ms = (performance.now() - tq0) / 10;

const ts0 = performance.now();
let steps = 0;
for (const s of stages) {
  const pw = new PhysicsWorld(s.level);
  for (let i = 0; i < 60; i++) {
    pw.step(1 / 60);
    steps++;
  }
}
const sim_36x60_ms = performance.now() - ts0;

console.log(JSON.stringify({
  codec_36_ms: Number(codec_36_ms.toFixed(3)),
  pacing_36_ms: Number(pacing_36_ms.toFixed(3)),
  qr_1_1_ms: Number(qr_1_1_ms.toFixed(3)),
  sim_36x60_ms: Number(sim_36x60_ms.toFixed(3)),
  sim_us_per_step: Number(((sim_36x60_ms * 1000) / steps).toFixed(3)),
  steps,
  rss_bytes: process.memoryUsage().rss,
}));
`;

const tsBench = JSON.parse(
  execFileSync('bun', ['-e', bunBenchScript], { cwd: ROOT, encoding: 'utf8' }).trim()
);

let bloodBench = null;
if (bloodBin && fs.existsSync(bloodBin)) {
  const out = execFileSync(bloodBin, ['--bench-ab'], { cwd: ROOT, encoding: 'utf8' });
  const m = out.match(/BENCH_AB\s+(.+)/);
  if (m) {
    bloodBench = { binary_bytes: fs.statSync(bloodBin).size };
    for (const tok of m[1].trim().split(/\s+/)) {
      const [k, v] = tok.split('=');
      bloodBench[k] = Number.isNaN(Number(v)) ? v : Number(v);
    }
  }
}

console.log(JSON.stringify({ footprints, tsBench, bloodBench }, null, 2));
