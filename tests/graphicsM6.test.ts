import { describe, expect, test } from 'bun:test';
import fs from 'node:fs';
import path from 'node:path';
import {
  ComputeParticleSimulator,
  MAX_COMPUTE_PARTICLES,
} from '../src/gameplay/particlesCompute';
import { GpuPassProfiler } from '../src/render/gpuProfiler';

const REPO_ROOT = path.resolve(import.meta.dir, '..');

describe('Graphics Milestone 6 — WebGPU Compute particles, GPU culling, Temporal SSGI & timestamps', () => {
  test('ComputeParticleSimulator supports 50k cap, CPU heightfield bounce & wrap fallback', () => {
    const sim = new ComputeParticleSimulator({
      count: 60_000,
      floorY: 1.0,
      gravity: -6.0,
      bounce: 0.5,
      wrapHalfX: 10.0,
    });
    try {
      expect(sim.count).toBe(MAX_COMPUTE_PARTICLES);
      expect(sim.mode).toBe('cpu-fallback');

      const hf = new Float32Array(32);
      hf.fill(2.5);
      sim.setHeightfield(hf, -12, 12);
      expect(sim.sampleGroundY(0)).toBeCloseTo(2.5, 4);

      let totalBounces = 0;
      for (let i = 0; i < 90; i++) {
        totalBounces += sim.step(1 / 60, 0.8, 4.0);
      }
      expect(totalBounces).toBeGreaterThan(0);

      const sample = sim.getSamplePositions(16);
      expect(sample.length).toBe(48);
      for (let i = 0; i < 16; i++) {
        expect(Number.isFinite(sample[i * 3])).toBe(true);
        expect(sample[i * 3 + 1]).toBeGreaterThanOrEqual(2.49);
      }
    } finally {
      sim.dispose();
    }
  });

  test('TSL compute particles, frustum/Hi-Z culler (100k), and half-res temporal SSGI construct cleanly', async () => {
    const tsl = await import('../src/render/tsl/index');
    expect(tsl.MAX_COMPUTE_PARTICLES).toBe(50_000);
    expect(tsl.MAX_CULLED_INSTANCES).toBe(100_000);

    const pSys = tsl.createComputeParticleSystem({ count: 50_000 });
    expect(pSys.count).toBe(50_000);
    expect(pSys.computeNode).toBeDefined();
    pSys.updateParams(0.016, 1.5, 0.4, 8.0);
    expect(pSys.uniforms.uFocusX.value).toBe(8.0);
    pSys.dispose();

    const culler = tsl.createGpuInstanceCuller(100_000);
    expect(culler.maxInstances).toBe(100_000);
    expect(culler.computeNode).toBeDefined();
    culler.updateViewBounds(-12, 24, -4, 10, -18, 6);
    culler.dispose();

    // CPU frustum + Hi-Z occlusion fallback oracle
    const bounds = new Float32Array([
      0, 1, 0, 0.5,    // visible
      40, 1, 0, 0.5,   // outside right frustum
      2, 1, -8, 0.4,   // occluded behind wall at depth 4
    ]);
    const planes = [
      { nx: 1, ny: 0, nz: 0, d: 15 },
      { nx: -1, ny: 0, nz: 0, d: 15 },
    ];
    const occluders = [{ minX: 0, maxX: 5, minY: -2, maxY: 4, depth: 12 }];
    const res = tsl.cullInstanceBoundsCpu(bounds, 3, planes, occluders, 14.0);
    expect(res.visibleCount).toBe(1);
    expect(res.culledFrustum).toBe(1);
    expect(res.culledOcclusion).toBe(1);
    expect(res.visibility[0]).toBe(1);
    expect(res.visibility[1]).toBe(0);
    expect(res.visibility[2]).toBe(0);

    // SSGI tier strengths
    expect(tsl.SSGI_TIER_STRENGTH.cinematic).toBeGreaterThan(tsl.SSGI_TIER_STRENGTH.ultra);
    expect(tsl.SSGI_TIER_STRENGTH.ultra).toBeGreaterThan(0);
    expect(tsl.SSGI_TIER_STRENGTH.high).toBe(0);
    expect(tsl.SSGI_TIER_STRENGTH.balanced).toBe(0);
  });

  test('GpuPassProfiler detects WebGPU timestamp-query and converts BigInt ns pairs to ms', () => {
    const profiler = new GpuPassProfiler(null);
    try {
      expect(profiler.getBackendLabel()).toBe('WebGL2');
      expect(profiler.isWebGpuTimestampSupported()).toBe(false);

      const ok = profiler.attachWebGpuDevice({
        features: { has: (f: string) => f === 'timestamp-query' },
      });
      expect(ok).toBe(true);
      expect(profiler.isWebGpuTimestampSupported()).toBe(true);
      expect(profiler.getBackendLabel()).toBe('WebGPU (Dawn)');

      const sceneMs = profiler.recordWebGpuTimestampPair('scene', 1_000_000n, 4_250_000n);
      expect(sceneMs).toBeCloseTo(3.25, 4);
      const t = profiler.getTelemetry({ quality: 'cinematic', drsScale: 0.9, casStrength: 0.34, msaaSamples: 4 });
      expect(t.source).toBe('webgpu-timestamp');
      expect(t.sceneMs).toBeCloseTo(3.25, 4);
      expect(t.backendLabel).toBe('WebGPU (Dawn)');
    } finally {
      profiler.dispose();
    }
  });

  test('zero static imports of three/webgpu or three/tsl exist outside src/render/tsl/', () => {
    const walk = (dir: string): string[] => {
      const out: string[] = [];
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) out.push(...walk(full));
        else if (entry.name.endsWith('.ts') && !full.includes(`${path.sep}render${path.sep}tsl${path.sep}`)) {
          out.push(full);
        }
      }
      return out;
    };
    const staticImportRe = /^\s*import\s+[\s\S]*?from\s+['"]three\/(?:webgpu|tsl)['"]/m;
    const offenders = walk(path.join(REPO_ROOT, 'src')).filter((f) =>
      staticImportRe.test(fs.readFileSync(f, 'utf8')),
    );
    expect(offenders).toEqual([]);
  });
});
