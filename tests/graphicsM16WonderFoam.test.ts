import { describe, expect, test } from 'bun:test';
import fs from 'node:fs';
import path from 'node:path';
import { COMPOSER_QUALITY } from '../src/render/postProcess';

const REPO_ROOT = path.resolve(import.meta.dir, '..');

describe('Graphics Milestone 16 — Cinematic tier & Wonder Mode waterfall plunge foam polish', () => {
  test('waterfall-plunge-foam-v1 blends cleanly into sapphire-violet translucent mist in Wonder Mode', () => {
    const src = fs.readFileSync(path.join(REPO_ROOT, 'src/render/worldBuilder.ts'), 'utf8');
    expect(src).toContain('vec3 whimsyCol = tex.rgb * vec3(0.36, 0.62, 1.18) + vec3(0.08, 0.14, 0.34);');
    expect(src).toContain('col = mix(col, whimsyCol, uWonderMode * 0.92);');
    expect(src).toContain('float outAlpha = alpha * mix(1.0, 0.64, uWonderMode);');
    // Daytime (uWonderMode == 0) remains strictly untouched
    expect(src).toContain('vec3 dayCol = tex.rgb * vec3(1.16, 1.20, 1.24) + vec3(0.10, 0.14, 0.16);');
  });

  test('valleyRiver foam harmonizes to luminous sapphire-blue with softer opacity in Wonder Mode', () => {
    const src = fs.readFileSync(path.join(REPO_ROOT, 'src/render/waterShader.ts'), 'utf8');
    expect(src).toContain('vec3 foamCol = mix(uFoamColor, vec3(0.46, 0.68, 0.98), wonder * 0.78);');
    expect(src).toContain('mix(0.90, 0.66, wonder)');
  });

  test('waterfall mist particles harmonize to translucent sapphire-lilac in Wonder Mode without altering daytime', () => {
    const src = fs.readFileSync(path.join(REPO_ROOT, 'src/gameplay/particles.ts'), 'utf8');
    expect(src).toContain('0x62a8ff : 0x947cf4');
    expect(src).toContain('if (p.isMist && dustWonderW > 0.01)');
    expect(src).toContain('0xf6feff : 0xd4f7ff');
  });

  test('COMPOSER_QUALITY.cinematic maintains maximum craft settings across bloom, bokeh, SSCS, SSR & volumetrics', () => {
    const c = COMPOSER_QUALITY.cinematic;
    expect(c.allowBloom).toBe(true);
    expect(c.useSplitDof).toBe(true);
    expect(c.msaaSamples).toBeGreaterThanOrEqual(4);
    expect(c.bokehTaps).toBeGreaterThanOrEqual(12);
    expect(c.volumetricQuality).toBe(3);
    expect(c.ssrStrength).toBeGreaterThan(COMPOSER_QUALITY.ultra.ssrStrength);
    expect(c.sscsStrength).toBeGreaterThan(COMPOSER_QUALITY.ultra.sscsStrength);
  });
});
