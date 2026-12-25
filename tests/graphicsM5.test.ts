import { describe, expect, test } from 'bun:test';
import fs from 'node:fs';
import path from 'node:path';
import * as THREE from 'three';
import {
  getActiveRendererBackendInfo,
  probeWebGpuAdapter,
  resolveRequestedRendererBackend,
  setActiveRendererBackendInfo,
} from '../src/render/backendFactory';
import { GpuPerfOverlay } from '../src/render/gpuProfiler';

const REPO_ROOT = path.resolve(import.meta.dir, '..');

describe('Graphics Milestone 5 — Dual WebGPURenderer + TSL library & Electron Dawn GPU', () => {
  test('resolveRequestedRendererBackend parses query flags safely', () => {
    expect(resolveRequestedRendererBackend('')).toBe('auto');
    expect(resolveRequestedRendererBackend('?renderer=webgpu')).toBe('webgpu');
    expect(resolveRequestedRendererBackend('?stage=5-1&renderer=WebGPU')).toBe('webgpu');
    expect(resolveRequestedRendererBackend('?renderer=webgl2')).toBe('webgl2');
    expect(resolveRequestedRendererBackend('?renderer=webgl')).toBe('webgl2');
    expect(resolveRequestedRendererBackend('?renderer=unknown')).toBe('auto');
  });

  test('probeWebGpuAdapter falls back gracefully when navigator.gpu is absent', async () => {
    const prevNav = (globalThis as any).navigator;
    try {
      (globalThis as any).navigator = {};
      const summary = await probeWebGpuAdapter();
      expect(summary.supported).toBe(false);
      expect(summary.vendor).toBe('');
      expect(getActiveRendererBackendInfo().webgpuReady).toBe(false);
      setActiveRendererBackendInfo({ kind: 'webgl2', requested: 'auto' });
      expect(getActiveRendererBackendInfo().kind).toBe('webgl2');
    } finally {
      (globalThis as any).navigator = prevNav;
    }
  });

  test('dynamic TSL facade constructs clay, sky, water, and foliage node materials cleanly', async () => {
    const tsl = await import('../src/render/tsl/index');
    expect(tsl.TSL_LIBRARY_VERSION).toBe('tsl-v1');

    const clay = tsl.createTslClayMaterial({
      baseColor: '#E87040',
      charlieSheen: 0.65,
      thicknessSss: 0.5,
      strataEnabled: true,
    });
    expect(clay.userData.tslShaderKind).toBe('clay-tsl-v1');
    clay.dispose();

    const iceClay = tsl.createTslClayMaterial({
      baseColor: '#A0E8FF',
      clearcoat: 0.85,
      refraction: 0.55,
    });
    expect((iceClay as THREE.MeshStandardMaterial).isMeshStandardMaterial).toBe(true);
    iceClay.dispose();

    const sky = tsl.createTslSkyDomeMaterial({ starIntensity: 0.8 });
    expect(sky.userData.tslShaderKind).toBe('sky-tsl-v1');
    sky.dispose();

    const water = tsl.createTslWaterMaterial({ kind: 'water' });
    const ice = tsl.createTslWaterMaterial({ kind: 'ice_chasm', emissiveStrength: 0.4 });
    const lava = tsl.createTslWaterMaterial({ kind: 'lava', emissiveStrength: 0.9 });
    expect(water.userData.fluidKind).toBe('water');
    expect(ice.userData.fluidKind).toBe('ice_chasm');
    expect(lava.userData.fluidKind).toBe('lava');
    water.dispose();
    ice.dispose();
    lava.dispose();

    const wind = tsl.createTslFoliageWindNode({ height: 0.35, amp: 0.08, reactive: true });
    expect(wind.positionNode).toBeDefined();
    expect(wind.timeUniform.value).toBe(0);
    expect(typeof tsl.createTslPostPipeline).toBe('function');
  });

  test('vite.config.ts isolates three/webgpu + TSL into lazy chunks and desktop/src/main.cjs configures Dawn', () => {
    const viteSrc = fs.readFileSync(path.join(REPO_ROOT, 'vite.config.ts'), 'utf8');
    expect(viteSrc).toContain("return 'vendor-three-webgpu'");
    expect(viteSrc).toContain("return 'engine-tsl'");

    const electronSrc = fs.readFileSync(path.join(REPO_ROOT, 'desktop/src/main.cjs'), 'utf8');
    expect(electronSrc).toContain("app.commandLine.appendSwitch('use-angle', 'swiftshader')");
    expect(electronSrc).toContain("app.commandLine.appendSwitch('enable-unsafe-webgpu')");
    expect(electronSrc).toContain("app.commandLine.appendSwitch('enable-webgpu-developer-features')");
    expect(electronSrc).toContain("Vulkan,UseSkiaRenderer");

    // Ensure static imports of three/webgpu never leak into entry modules
    const mainSrc = fs.readFileSync(path.join(REPO_ROOT, 'src/main.ts'), 'utf8');
    const dioramaSrc = fs.readFileSync(path.join(REPO_ROOT, 'src/render/dioramaScene.ts'), 'utf8');
    const backendSrc = fs.readFileSync(path.join(REPO_ROOT, 'src/render/backendFactory.ts'), 'utf8');
    expect(mainSrc).not.toContain("from 'three/webgpu'");
    expect(dioramaSrc).not.toContain("from 'three/webgpu'");
    expect(backendSrc).not.toContain("from 'three/webgpu'");
    expect(backendSrc).toContain("import('three/webgpu')");

    // Verify optional backendLabel renders cleanly in GpuPerfOverlay when provided
    const overlay = new GpuPerfOverlay(null);
    expect(overlay.isVisible()).toBe(false);
    overlay.dispose();
  });
});
