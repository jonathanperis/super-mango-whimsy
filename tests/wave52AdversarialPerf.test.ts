import { describe, expect, test } from 'bun:test';
import fs from 'node:fs';
import path from 'node:path';
import { computeJumpTrajectory } from '../src/editor/canvas/overlays';
import { computeClearCheckDigest } from '../src/editor/clearCheck';
import {
  convertGreyscaleRoughToGltfMr,
  convertHeroMaskToGltfMr,
  convertRgbaToLuminanceHeight,
} from '../src/web-blood/assets';
import { WORLD1_PHASE_1 } from '../src/level/world1';
import { WORLD2_PHASE_1, WORLD7_PHASE_1 } from '../src/level/worldOpeners';
import { decodeLevelShareCode, encodeLevelShareCode } from '../src/level/shareCodec';

const ROOT = path.resolve(import.meta.dir, '..');

describe('Wave 52 Adversarial Optimization & Speed Hardening', () => {
  test('Wave 52a: mango_web drops StudioDoc & dead procedural fallbacks, uses step_kinematic & reset_stage', () => {
    const pkg = fs.readFileSync(path.join(ROOT, 'blood/apps/mango_web/package.blood'), 'utf8');
    const main = fs.readFileSync(path.join(ROOT, 'blood/apps/mango_web/main.blood'), 'utf8');
    expect(pkg).not.toContain('mango_studio_core');
    expect(main).not.toContain('populate_procedural_fallbacks');
    expect(main).toContain('step_kinematic');
    expect(main).toContain('reset_stage');
  });

  test('Wave 52b: shaders hoist early-outs, vectorize lin_to_srgb3, and avoid redundant tangents/pow', () => {
    const shaders = fs.readFileSync(path.join(ROOT, 'blood/pkg/mango_render/shaders.blood'), 'utf8');
    const palettes = fs.readFileSync(path.join(ROOT, 'blood/pkg/mango_render/biome_palettes.blood'), 'utf8');
    const assets = fs.readFileSync(path.join(ROOT, 'blood/pkg/mango_render/assets.blood'), 'utf8');
    expect(shaders).toContain('dsun_sq < 1.1025');
    expect(shaders).toContain('cas_rng > 0.012');
    expect(shaders).toContain('fn lin_to_srgb3(');
    expect(palettes).toContain('SRGB_TO_LIN_LUT');
    expect(assets).toContain('bake_static_transform_into_mesh');
  });

  test('Wave 52c: WebGPU/WebGL2 bridges, host, assets, audio & HUD hardening invariants', () => {
    const bridge = fs.readFileSync(path.join(ROOT, 'src/web-blood/fletch/bridge.mjs'), 'utf8');
    const wgsl = fs.readFileSync(path.join(ROOT, 'src/web-blood/fletch/wgsl.mjs'), 'utf8');
    const webgl2 = fs.readFileSync(path.join(ROOT, 'src/web-blood/fletch/webgl2.mjs'), 'utf8');
    const host = fs.readFileSync(path.join(ROOT, 'src/web-blood/fletch/host.mjs'), 'utf8');
    const audio = fs.readFileSync(path.join(ROOT, 'src/web-blood/audio.ts'), 'utf8');
    const hud = fs.readFileSync(path.join(ROOT, 'src/ui/hud.ts'), 'utf8');

    // WebGPU active slice compaction, ub2/vbPfx dirty checks, CSM/skybox gating, direct cPipes.getDyn
    expect(bridge).toContain('let activeExtSlices = 0;');
    expect(bridge).toContain('if ((ex.hasSkybox & 1) !== 0)');
    expect(bridge).toContain('cPipes.getDyn(');
    expect(wgsl).toContain('LIN_TO_SRGB_LUT_SIZE');
    expect(wgsl).toContain('getDyn:');

    // WebGL2 batch shader compiler hoisted for 3D & 2D, c3d uniform dirty check, compressed tex split
    expect(webgl2).toContain('c3dSharedSceneEq');
    expect(webgl2).toContain('compTexCache');
    expect(webgl2).toContain('const c2dBatch = createGlShaderBatchCompiler(gl);');

    // Host zero-alloc padScratch + orientationchange
    expect(host).toContain('padScratch');
    expect(host).toContain('orientationchange');

    // Audio disconnectOnEnd + core-8 deferred SFX preload
    expect(audio).toContain('disconnectOnEnd(');
    expect(audio).toContain('preloadSfx(coreOnly = false)');

    // HUD compositor-only progress transform + primitive trigger cache (no _lastTriggerKey string)
    expect(hud).toContain('scaleX(');
    expect(hud).not.toMatch(/_lastTriggerKey\b/);
  });

  test('Wave 52c: inPlace texture converters match non-mutating output exactly', () => {
    const src = new Uint8Array([255, 0, 0, 123, 0, 255, 0, 45, 0, 0, 255, 67, 100, 150, 200, 255]);

    const lumCopy = convertRgbaToLuminanceHeight(src, false);
    const lumBuf = src.slice();
    const lumInPlace = convertRgbaToLuminanceHeight(lumBuf, true);
    expect(lumInPlace).toBe(lumBuf);
    expect(Array.from(lumInPlace)).toEqual(Array.from(lumCopy));

    const maskCopy = convertHeroMaskToGltfMr(src, false);
    const maskBuf = src.slice();
    const maskInPlace = convertHeroMaskToGltfMr(maskBuf, true);
    expect(maskInPlace).toBe(maskBuf);
    expect(Array.from(maskInPlace)).toEqual(Array.from(maskCopy));

    const roughCopy = convertGreyscaleRoughToGltfMr(src, false);
    const roughBuf = src.slice();
    const roughInPlace = convertGreyscaleRoughToGltfMr(roughBuf, true);
    expect(roughInPlace).toBe(roughBuf);
    expect(Array.from(roughInPlace)).toEqual(Array.from(roughCopy));
  });

  test('Wave 52d: bundle isolation — catalog, shareCodec, chrome & studioShell stay decoupled', async () => {
    const catalog = fs.readFileSync(path.join(ROOT, 'src/editor/catalog.ts'), 'utf8');
    const shareCodec = fs.readFileSync(path.join(ROOT, 'src/level/shareCodec.ts'), 'utf8');
    const chrome = fs.readFileSync(path.join(ROOT, 'src/editor/chrome.ts'), 'utf8');
    const studioShell = fs.readFileSync(path.join(ROOT, 'src/web-blood/studioShell.ts'), 'utf8');
    const shell = fs.readFileSync(path.join(ROOT, 'src/web-blood/shell.ts'), 'utf8');

    expect(catalog).toContain('../level/worldOpeners');
    expect(catalog).not.toContain("../level/worlds'");
    expect(shareCodec).not.toContain('./world1');
    expect(shell).toContain("import('../level/shareCodec')");
    expect(chrome).toContain('./gamepadRadialMeta');
    expect(chrome).not.toContain('./gamepadStudio');
    expect(studioShell).not.toContain("from '../level/worlds'");
    expect(studioShell).not.toContain("from '../editor/workshop'");

    // Roundtrip shareCodec directly
    const code = await encodeLevelShareCode(WORLD2_PHASE_1);
    const decoded = await decodeLevelShareCode(code);
    expect(decoded.biome).toBe('canopy_glade');
    expect(decoded.name).toBe(WORLD2_PHASE_1.name);
    expect(WORLD7_PHASE_1.biome).toBe('starlight_whimsy');
  });

  test('Wave 52d: streaming FNV-1a clearCheck digest is deterministic and ignores display metadata', () => {
    const d1 = computeClearCheckDigest(WORLD1_PHASE_1);
    const d2 = computeClearCheckDigest({
      ...WORLD1_PHASE_1,
      name: 'Renamed Copy',
      description: 'Different description',
      creatorName: 'Someone Else',
      creatorSeal: 'deadbeef',
    });
    const d3 = computeClearCheckDigest({
      ...WORLD1_PHASE_1,
      coins: [...WORLD1_PHASE_1.coins, { x: 400, y: 180 }],
    });
    expect(d1).toMatch(/^[0-9a-f]{16}$/);
    expect(d2).toBe(d1);
    expect(d3).not.toBe(d1);
  });

  test('Wave 52d: memoized computeJumpTrajectory translates startX identically', () => {
    const a = computeJumpTrajectory(0, 252, 250, -325, 252);
    const b = computeJumpTrajectory(160, 252, 250, -325, 252);
    expect(b.points.length).toBe(a.points.length);
    expect(b.maxRisePx).toBe(a.maxRisePx);
    expect(b.reachPx).toBe(a.reachPx);
    expect(b.apex.x).toBeCloseTo(a.apex.x + 160, 6);
    expect(b.apex.y).toBeCloseTo(a.apex.y, 6);
    expect(b.landing.x).toBeCloseTo(a.landing.x + 160, 6);
    expect(b.landing.y).toBeCloseTo(a.landing.y, 6);
  });
});
