import { describe, expect, test } from 'bun:test';
import fs from 'node:fs';
import path from 'node:path';
import * as THREE from 'three';
import { LIGHTING_PRESETS, QUALITY_PROFILES } from '../src/render/dioramaScene';
import { COMPOSER_QUALITY, resolveMsaaSamples } from '../src/render/postProcess';
import type { QualityTier } from '../src/level/types';

const REPO_ROOT = path.resolve(import.meta.dir, '..');

describe('Graphics M1: AgX, Dual-Kawase Bloom, MSAA+CAS, Split DoF & cinematic tier', () => {
  const tiers: QualityTier[] = ['cinematic', 'ultra', 'high', 'balanced'];

  test('all 4 quality tiers exist in QUALITY_PROFILES and COMPOSER_QUALITY', () => {
    for (const tier of tiers) {
      expect(QUALITY_PROFILES[tier]).toBeDefined();
      expect(COMPOSER_QUALITY[tier]).toBeDefined();
    }
    expect(COMPOSER_QUALITY.cinematic.msaaSamples).toBe(4);
    expect(COMPOSER_QUALITY.ultra.msaaSamples).toBe(4);
    expect(COMPOSER_QUALITY.high.msaaSamples).toBe(2);
    expect(COMPOSER_QUALITY.balanced.msaaSamples).toBe(0);
    expect(COMPOSER_QUALITY.cinematic.useSplitDof).toBe(true);
    expect(COMPOSER_QUALITY.balanced.useSplitDof).toBe(false);
    expect(COMPOSER_QUALITY.cinematic.bokehTaps).toBeGreaterThanOrEqual(12);
    expect(COMPOSER_QUALITY.balanced.allowBloom).toBe(false);
  });

  test('resolveMsaaSamples handles WebGL1, maxSamples limits, and missing EXT_color_buffer_float', () => {
    const mkRenderer = (opts: {
      isWebGL2?: boolean;
      maxSamples?: number;
      hasFloat?: boolean;
      glMaxSamples?: number;
    }) => ({
      capabilities: { isWebGL2: opts.isWebGL2 ?? true, maxSamples: opts.maxSamples ?? 0 },
      extensions: { has: (name: string) => name === 'EXT_color_buffer_float' && Boolean(opts.hasFloat) },
      getContext: () => ({
        MAX_SAMPLES: 0x8d57,
        getParameter: () => opts.glMaxSamples ?? 0,
        getExtension: (name: string) => (name === 'EXT_color_buffer_float' && opts.hasFloat ? {} : null),
      }) as unknown as WebGL2RenderingContext,
    });

    expect(resolveMsaaSamples(mkRenderer({ isWebGL2: false, maxSamples: 8, hasFloat: true }), 4, THREE.HalfFloatType)).toBe(0);
    expect(resolveMsaaSamples(mkRenderer({ isWebGL2: true, maxSamples: 1, hasFloat: true }), 4, THREE.HalfFloatType)).toBe(0);
    expect(resolveMsaaSamples(mkRenderer({ isWebGL2: true, maxSamples: 4, hasFloat: false }), 4, THREE.HalfFloatType)).toBe(0);
    expect(resolveMsaaSamples(mkRenderer({ isWebGL2: true, maxSamples: 4, hasFloat: false }), 4, THREE.UnsignedByteType)).toBe(4);
    expect(resolveMsaaSamples(mkRenderer({ isWebGL2: true, maxSamples: 2, hasFloat: true }), 4, THREE.HalfFloatType)).toBe(2);
    expect(resolveMsaaSamples(mkRenderer({ isWebGL2: true, maxSamples: 8, hasFloat: true }), 4, THREE.HalfFloatType)).toBe(4);
    expect(resolveMsaaSamples(mkRenderer({ isWebGL2: true, maxSamples: 0, glMaxSamples: 4, hasFloat: true }), 4, THREE.HalfFloatType)).toBe(4);
    expect(resolveMsaaSamples(mkRenderer({ isWebGL2: true, maxSamples: 4, hasFloat: true }), 0, THREE.HalfFloatType)).toBe(0);
  });

  test('dioramaScene uses AgXToneMapping with calibrated >1.0 exposures across all 5 presets', () => {
    const dioramaSrc = fs.readFileSync(path.join(REPO_ROOT, 'src/render/dioramaScene.ts'), 'utf8');
    expect(dioramaSrc).toContain('THREE.AgXToneMapping');
    expect(dioramaSrc).not.toContain('renderer.toneMapping = THREE.ACESFilmicToneMapping');
    const presetIds = Object.keys(LIGHTING_PRESETS) as Array<keyof typeof LIGHTING_PRESETS>;
    expect(presetIds.length).toBe(5);
    for (const id of presetIds) {
      expect(LIGHTING_PRESETS[id].exposure).toBeGreaterThan(1.0);
    }
  });

  test('postProcess includes AgX, 5-level Dual-Kawase mip pyramid, split DoF, and FidelityFX CAS', () => {
    const postSrc = fs.readFileSync(path.join(REPO_ROOT, 'src/render/postProcess.ts'), 'utf8');
    expect(postSrc).toContain('AgXInsetMatrix');
    expect(postSrc).toContain('agxDefaultContrastApprox');
    expect(postSrc).toContain('downMips');
    expect(postSrc).toContain('upMips');
    expect(postSrc).toContain('DualKawaseBloomPass');
    expect(postSrc).toContain('_rtNearDilated');
    expect(postSrc).toContain('_rtFarBlur');
    expect(postSrc).toContain('uCasStrength');
    expect(postSrc).toContain('PostSrgbAaCasShader');
    expect(postSrc).toContain('getActiveMsaaSamples');
  });

  test('main game HUD, main.ts governor, and Studio expose cinematic quality tier', () => {
    const hudSrc = fs.readFileSync(path.join(REPO_ROOT, 'src/ui/hud.ts'), 'utf8');
    const mainSrc = fs.readFileSync(path.join(REPO_ROOT, 'src/main.ts'), 'utf8');
    const chromeSrc = fs.readFileSync(path.join(REPO_ROOT, 'src/editor/chrome.ts'), 'utf8');
    expect(hudSrc).toContain("'cinematic'");
    expect(mainSrc).toContain("'cinematic'");
    expect(chromeSrc).toContain('select-3d-quality');
    expect(chromeSrc).toContain("'cinematic'");
    expect(chromeSrc.split('\n').length).toBeLessThan(4500);
  });
});
