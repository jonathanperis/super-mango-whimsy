import { describe, expect, test } from 'bun:test';
import fs from 'node:fs';
import path from 'node:path';
import * as THREE from 'three';
import {
  computeCascadeFrustumSpec,
  snapShadowTargetToTexelGrid,
} from '../src/render/dioramaScene';
import { DrsController, GpuPassProfiler } from '../src/render/gpuProfiler';
import { COMPOSER_QUALITY } from '../src/render/postProcess';

const REPO_ROOT = path.resolve(import.meta.dir, '..');

describe('Graphics M2: 2-Cascade CSM+PCSS, 8-tap SSCS, GPU Profiler & Smooth DRS', () => {
  test('computeCascadeFrustumSpec maps tiers cleanly and clamps to maxTextureSize', () => {
    const cine = computeCascadeFrustumSpec('cinematic', 8192);
    expect(cine.nearSize).toBe(4096);
    expect(cine.farSize).toBe(2048);
    expect(cine.pcssEnabled).toBe(true);
    expect(cine.nearActive).toBe(true);

    const clamped = computeCascadeFrustumSpec('cinematic', 2048);
    expect(clamped.nearSize).toBe(2048);
    expect(clamped.farSize).toBe(2048);

    const ultra = computeCascadeFrustumSpec('ultra', 4096);
    expect(ultra.nearSize).toBe(2048);
    expect(ultra.farSize).toBe(1024);
    expect(ultra.pcssEnabled).toBe(true);

    const high = computeCascadeFrustumSpec('high', 4096);
    expect(high.nearSize).toBe(1024);
    expect(high.farSize).toBe(1024);
    expect(high.pcssEnabled).toBe(true);

    const bal = computeCascadeFrustumSpec('balanced', 4096);
    expect(bal.pcssEnabled).toBe(false);
    expect(bal.nearActive).toBe(false);

    expect(COMPOSER_QUALITY.cinematic.sscsStrength).toBeGreaterThan(0.5);
    expect(COMPOSER_QUALITY.balanced.sscsStrength).toBe(0);
  });

  test('snapShadowTargetToTexelGrid locks sub-texel pans to identical grid coordinates', () => {
    const offset = new THREE.Vector3(-12.5, 11.5, 4.2);
    const frustumW = 10.4;
    const frustumH = 8.4;
    const mapSize = 2048;
    const texelW = frustumW / mapSize;

    const base = snapShadowTargetToTexelGrid(4.5, 2.0, offset, frustumW, frustumH, mapSize);
    const jitter = snapShadowTargetToTexelGrid(
      4.5 + texelW * 0.22,
      2.0,
      offset,
      frustumW,
      frustumH,
      mapSize
    );
    const lightDir = offset.clone().normalize();
    const lightRight = new THREE.Vector3().crossVectors(new THREE.Vector3(0, 1, 0), lightDir).normalize();
    const lightUp = new THREE.Vector3().crossVectors(lightDir, lightRight);
    const delta = jitter.clone().sub(base);
    expect(Math.abs(delta.dot(lightRight))).toBeLessThan(1e-6);
    expect(Math.abs(delta.dot(lightUp))).toBeLessThan(1e-6);

    const shifted = snapShadowTargetToTexelGrid(
      4.5 + texelW * 2.1,
      2.0,
      offset,
      frustumW,
      frustumH,
      mapSize
    );
    expect(shifted.distanceTo(base)).toBeGreaterThan(texelW * 0.5);
  });

  test('DrsController respects deadband, steps smoothly down to 0.75, boosts CAS, and recovers', () => {
    const drs = new DrsController({
      minScale: 0.75,
      maxScale: 1.0,
      step: 0.025,
      targetFps: 60,
      minAdjustIntervalMs: 350,
    });

    // Inside deadband -> stays at 1.0
    for (let i = 0; i < 20; i++) {
      const res = drs.update(16.6, i * 400);
      expect(res.scale).toBe(1.0);
      expect(res.changed).toBe(false);
    }

    // Sustained slow frames -> steps down smoothly, never below 0.75
    let t = 10_000;
    let sawDrop = false;
    for (let i = 0; i < 40; i++) {
      t += 400;
      const res = drs.update(28.0, t);
      if (res.changed) sawDrop = true;
      expect(res.scale).toBeGreaterThanOrEqual(0.75);
      expect(res.scale).toBeLessThanOrEqual(1.0);
    }
    expect(sawDrop).toBe(true);
    expect(drs.scale).toBeCloseTo(0.75, 4);
    expect(drs.computeCasBoost()).toBeGreaterThan(0.25);

    // Recovery when frames become fast again
    for (let i = 0; i < 50; i++) {
      t += 400;
      drs.update(8.0, t);
    }
    expect(drs.scale).toBeCloseTo(1.0, 4);
    expect(drs.computeCasBoost()).toBe(0);

    // Rate limiting: once an adjustment triggers, repeated calls inside minAdjustIntervalMs hold steady
    const adjTime = t + 1000;
    let lockedScale = drs.scale;
    for (let i = 0; i < 20; i++) {
      const r = drs.update(32.0, adjTime + i);
      if (r.changed) {
        lockedScale = r.scale;
        for (let j = 1; j <= 10; j++) {
          expect(drs.update(32.0, adjTime + i + j).scale).toBe(lockedScale);
        }
        break;
      }
    }
    expect(lockedScale).toBeCloseTo(0.975, 4);
  });

  test('GpuPassProfiler falls back safely without WebGL2 timer queries and accepts WebGPU timestamps', () => {
    const profiler = new GpuPassProfiler(null);
    expect(profiler.supported).toBe(false);
    expect(profiler.source).toBe('cpu-fallback');

    profiler.beginFrame();
    profiler.beginPass('shadow');
    profiler.endPass('shadow');
    profiler.beginPass('scene');
    // Calling endPass for wrong pass is a safe no-op
    profiler.endPass('bloom');
    profiler.endPass('scene');
    profiler.endFrame();

    const snap1 = profiler.getTelemetry({ drsScale: 0.9, casStrength: 0.38, quality: 'high', msaaSamples: 2 });
    expect(snap1.drsScale).toBeCloseTo(0.9, 4);
    expect(snap1.msaaSamples).toBe(2);
    expect(Number.isFinite(snap1.totalGpuMs)).toBe(true);

    // Milestone 6 WebGPU timestamp hook
    profiler.recordExternalPassMs('shadow', 1.2);
    profiler.recordExternalPassMs('scene', 2.8);
    const snap2 = profiler.getTelemetry();
    expect(snap2.source).toBe('webgpu-timestamp');
    expect(snap2.supported).toBe(true);
    expect(snap2.shadowMs).toBeGreaterThan(0);
    expect(snap2.sceneMs).toBeGreaterThan(0);

    profiler.dispose();
    profiler.dispose();
  });

  test('CSM+PCSS, 8-tap SSCS, DRS setRenderScale, and Studio nearShadowLight protection exist', () => {
    const dioramaSrc = fs.readFileSync(path.join(REPO_ROOT, 'src/render/dioramaScene.ts'), 'utf8');
    const postSrc = fs.readFileSync(path.join(REPO_ROOT, 'src/render/postProcess.ts'), 'utf8');
    const vpSrc = fs.readFileSync(path.join(REPO_ROOT, 'src/editor/viewport3d.ts'), 'utf8');
    const mainSrc = fs.readFileSync(path.join(REPO_ROOT, 'src/main.ts'), 'utf8');

    expect(dioramaSrc).toContain('installDioramaCsmPcssShaderHooks');
    expect(dioramaSrc).toContain('getDioramaPcssShadow');
    expect(dioramaSrc).toContain('getDioramaCascadedShadow');
    expect(dioramaSrc).toContain('SunNearCascadeLight');
    expect(postSrc).toContain('computeContactShadow');
    expect(postSrc).toContain('setRenderScale');
    expect(postSrc).toContain('getGpuProfiler');
    expect(vpSrc).toContain('nearShadowLight?.shadow?.map?.texture');
    expect(mainSrc).toContain('DrsController');
    expect(mainSrc).toContain('GpuPerfOverlay');
  });
});
