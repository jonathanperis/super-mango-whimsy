#!/usr/bin/env node
/**
 * Reproducible A/B Benchmark Suite — Super Mango Whimsy
 * Compares live TypeScript/Three.js/Electron+WebGL2 baseline vs Native Blood+Fletch (Metal/Vulkan).
 * Zero runtime edits, zero paid spend ($0.00).
 *
 * Workloads match native `<blood-bin> --bench-ab` apples-to-apples:
 *   1. `smw1z.` raw wire codec: base64url + deflate-raw inflate & re-deflate across all 36 stages.
 *   2. ClearCheck + pacing + reachability audit across all 36 stages (10x avg).
 *   3. Stage 1-1 ISO/IEC 18004 QR matrix encode (10x avg).
 *   4. Full 2.5D simulation (`PhysicsWorld` + `SandboxEntities` + `MangoPlayer` walk loop, 36 x 60 ticks).
 *   5. Native-only: Fletch 3D `MangoFletchWorld` (`CollisionWorld3D` + joints + sensors + particles, 36 x 60 ticks).
 *
 * Usage:
 *   node scripts/run-ab-benchmark.mjs [--blood-bin /tmp/mango_linux_ab]
 */
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const ROOT = process.cwd();
const bloodBinIdx = process.argv.indexOf('--blood-bin');
const hasBloodFlag = bloodBinIdx !== -1;
const bloodBin =
  hasBloodFlag && bloodBinIdx + 1 < process.argv.length ? process.argv[bloodBinIdx + 1] : '';

if (hasBloodFlag && (!bloodBin || bloodBin.startsWith('--'))) {
  console.error('Error: --blood-bin requires a path to a compiled native binary.');
  process.exit(1);
}

function dirSizeBytes(p) {
  let st;
  try {
    st = fs.lstatSync(p);
  } catch {
    return 0;
  }
  if (st.isSymbolicLink()) return 0;
  if (st.isFile()) return st.size;
  if (!st.isDirectory()) return 0;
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
import * as THREE from "three";
import {
  base64UrlToBytes,
  bytesToBase64Url,
  deflateRaw,
  inflateRawWithLimit,
  MAX_LEVEL_ENCODED_BYTES,
  MAX_LEVEL_INFLATED_BYTES,
} from "./src/level/codecShared.ts";
import { TILE_SIZE } from "./src/level/coordinates.ts";
import { computeClearCheckDigest } from "./src/editor/clearCheck.ts";
import { encodeQrMatrix } from "./src/editor/qr.ts";
import { analyzePacingByScreen, auditLevelReachability } from "./src/editor/pacingAnalyzer.ts";
import { SandboxEntities } from "./src/gameplay/entities/index.ts";
import { MangoPlayer } from "./src/gameplay/player.ts";
import { PhysicsWorld } from "./src/physics/physicsWorld.ts";

const stages = JSON.parse(readFileSync("tests/fixtures/blood-parity/stages_35.json", "utf8")).stages;
const audioStub = new Proxy({}, { get() { return () => {}; } });
const walkInput = { left: false, right: true, up: false, down: false, jump: false, run: false };

// 1. Raw smw1z. wire inflate + deflate round-trip (matches native decode_smw1z_json / encode_smw1z_json)
const tc0 = performance.now();
for (let r = 0; r < 5; r++) {
  for (const s of stages) {
    const raw = base64UrlToBytes(s.smw1z.slice(6), MAX_LEVEL_ENCODED_BYTES, "smw1z.");
    const inflated = await inflateRawWithLimit(raw, MAX_LEVEL_INFLATED_BYTES, "smw1z.");
    const deflated = await deflateRaw(inflated);
    if (!deflated) throw new Error("deflateRaw unavailable");
    const enc = "smw1z." + bytesToBase64Url(deflated);
    if (!enc.startsWith("smw1z.")) throw new Error("codec fail");
  }
}
const codec_36_ms = (performance.now() - tc0) / 5;

// 2. ClearCheck + pacing + reachability audit (10x avg)
const tp0 = performance.now();
for (let r = 0; r < 10; r++) {
  for (const s of stages) {
    computeClearCheckDigest(s.level);
    analyzePacingByScreen(s.level);
    auditLevelReachability(s.level);
  }
}
const pacing_36_ms = (performance.now() - tp0) / 10;

// 3. Stage 1-1 QR matrix encode (10x avg)
const tq0 = performance.now();
for (let r = 0; r < 10; r++) encodeQrMatrix(stages[0].smw1z);
const qr_1_1_ms = (performance.now() - tq0) / 10;

// 4. Full 2.5D simulation (PhysicsWorld + SandboxEntities + MangoPlayer, 36 x 60 ticks)
const ts0 = performance.now();
let steps = 0;
for (const s of stages) {
  const physics = await PhysicsWorld.create(s.level);
  const scene = new THREE.Scene();
  const entities = new SandboxEntities(scene, {
    physics,
    audio: audioStub,
    callbacks: {},
  });
  entities.buildLevel(s.level);
  const player = new MangoPlayer(scene, {
    physics,
    audio: audioStub,
    callbacks: {},
  });
  player.configureLevel(s.level);
  for (let i = 0; i < 60; i++) {
    entities.step(1 / 60, player, 3, 2000, player.getCenterX() / TILE_SIZE);
    player.step(1 / 60, walkInput, entities);
    physics.step(1 / 60);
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
if (hasBloodFlag) {
  if (!fs.existsSync(bloodBin) || !fs.statSync(bloodBin).isFile()) {
    console.error(`Error: --blood-bin path does not exist or is not a file: ${bloodBin}`);
    process.exit(1);
  }
  const out = execFileSync(bloodBin, ['--bench-ab'], { cwd: ROOT, encoding: 'utf8' });
  if (/BENCH_AB\s+(failed:|decode err:)/.test(out)) {
    console.error(`Error: ${bloodBin} --bench-ab reported a native benchmark error.`);
    console.error(out.trim());
    process.exit(1);
  }
  const metricsLine = out.split(/\r?\n/).find((l) => /BENCH_AB\s+codec_36_ms=/.test(l));
  if (!metricsLine) {
    console.error(`Error: ${bloodBin} --bench-ab did not emit a parseable BENCH_AB metrics line.`);
    process.exit(1);
  }
  const payload = metricsLine.replace(/^.*BENCH_AB\s+/, '');
  bloodBench = { binary_bytes: fs.statSync(bloodBin).size };
  for (const tok of payload.trim().split(/\s+/)) {
    const [k, v] = tok.split('=');
    const num = Number(v);
    bloodBench[k] = v !== '' && Number.isFinite(num) ? num : v;
  }
  const requiredKeys = [
    'codec_36_ms',
    'pacing_36_ms',
    'qr_1_1_ms',
    'sim_36x60_ms',
    'fletch_world_36x60_ms',
    'stages',
    'steps',
  ];
  const missing = requiredKeys.filter(
    (k) => typeof bloodBench[k] !== 'number' || !Number.isFinite(bloodBench[k])
  );
  if (missing.length > 0) {
    console.error(`Error: ${bloodBin} --bench-ab missing or non-numeric keys: ${missing.join(', ')}`);
    process.exit(1);
  }
}

console.log(JSON.stringify({ footprints, tsBench, bloodBench }, null, 2));
