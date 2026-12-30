import { describe, expect, test } from 'bun:test';
import fs from 'node:fs';
import path from 'node:path';
import {
  BLOOD_CAMERA_PRESETS,
  buildBloodStudioCamera,
  buildBloodStudioCameraFromPose,
  cameraPresetToIndex,
  computeBloodEditCamX,
  encodeStudioDebugFlags,
  screenToLevelPx,
  worldPxToScreen,
} from '../src/web-blood/studioGizmos';

describe('Blood Studio Gizmos & Camera Projection (zero Three.js)', () => {
  test('encodes debug overlay bit and camera preset index without adding Wasm exports', () => {
    expect(cameraPresetToIndex('gameplay')).toBe(0);
    expect(cameraPresetToIndex('hero_angle')).toBe(1);
    expect(cameraPresetToIndex('closeup')).toBe(2);
    expect(cameraPresetToIndex('wide')).toBe(3);
    expect(cameraPresetToIndex('unknown')).toBe(0);

    expect(encodeStudioDebugFlags(false, 'gameplay')).toBe(0);
    expect(encodeStudioDebugFlags(true, 'gameplay')).toBe(1);
    expect(encodeStudioDebugFlags(false, 'hero_angle')).toBe(2);
    expect(encodeStudioDebugFlags(true, 'hero_angle')).toBe(3);
    expect(encodeStudioDebugFlags(false, 'closeup')).toBe(4);
    expect(encodeStudioDebugFlags(true, 'wide')).toBe(7);
    expect(encodeStudioDebugFlags(false, 'hero_angle', true)).toBe(2 | 16);
    expect(encodeStudioDebugFlags(true, 'gameplay', true, 1.25)).toBe(1 | 16 | (125 << 8));
  });

  test('buildBloodStudioCamera aligns aspect < 1.15 and < 1.0 with scene.blood and pose camera round-trips', () => {
    const narrow = buildBloodStudioCamera(6.25, 'gameplay', 1080, 1000);
    const wide = buildBloodStudioCamera(6.25, 'gameplay', 1280, 720);
    expect(narrow.eye.z).toBeGreaterThan(wide.eye.z);
    expect(narrow.tanHalfFov).toBeCloseTo(wide.tanHalfFov, 5);

    const portraitEdit = buildBloodStudioCamera(6.25, 'gameplay', 390, 844);
    expect(portraitEdit.tanHalfFov).toBeGreaterThan(wide.tanHalfFov);
    expect(portraitEdit.target.y).toBeCloseTo(wide.target.y, 5);
    expect(portraitEdit.eye.z).toBeGreaterThan(narrow.eye.z);

    const portraitPlay = buildBloodStudioCamera(6.25, 'gameplay', 390, 844, undefined, 1.0, true);
    expect(portraitPlay.target.y).toBeGreaterThan(wide.target.y);

    const zoomed = buildBloodStudioCamera(6.25, 'gameplay', 1280, 720, undefined, 1.5);
    expect(zoomed.eye.z).toBeLessThan(wide.eye.z);

    const fromPose = buildBloodStudioCameraFromPose(portraitPlay.eye, portraitPlay.target, 35, 390, 844);
    const sp = worldPxToScreen(fromPose, 300, 220, 0);
    expect(sp).not.toBeNull();
    const back = screenToLevelPx(fromPose, sp!.x, sp!.y, 16, true, 0);
    expect(back).not.toBeNull();
    expect(Math.abs(back!.rawX - 300)).toBeLessThan(0.05);
    expect(Math.abs(back!.rawY - 220)).toBeLessThan(0.05);
  });

  test('studioGizmos.ts implements 60fps drag offset, full tools, debug overlay, and layer gating', () => {
    const src = fs.readFileSync(path.resolve(import.meta.dir, '../src/web-blood/studioGizmos.ts'), 'utf8');
    expect(src).toContain('offsetDx');
    expect(src).toContain('offsetDy');
    expect(src).toContain("store.tool === 'paint'");
    expect(src).toContain("store.tool === 'prefab'");
    expect(src).toContain("store.tool === 'coin_arc'");
    expect(src).toContain("store.tool === 'play_cursor'");
    expect(src).toContain('_spaceHeld');
    expect(src).toContain('COYOTE');
    expect(src).toContain('layerVisible.ghost_trail');
    expect(src).toContain('isJumpArcAnchorKind');
    expect(src).toContain('onZoomDelta');
    expect(src).toContain('onEyedropperSample');
    const shellSrc = fs.readFileSync(path.resolve(import.meta.dir, '../src/web-blood/studioShell.ts'), 'utf8');
    expect(shellSrc).toContain('GpuPerfOverlay');
    expect(shellSrc).toContain('toggleGpuPerfOverlay');
    expect(shellSrc).toContain("chrome.set3dStatus('ready', ctrl.qa.backend === 'webgpu' ? 'WebGPU' : 'WebGL2');");
    expect(shellSrc).not.toContain('3D · ${ctrl.qa.backend');
    // Wave 12 parity contracts: hover ref, layer gating, wheel zoom/pan, bfcache, KeyR, F3 sync, quality toggles, digest key
    expect(src).toContain('getHoverRef(): EntityRef | null');
    expect(src).toContain('layerLocked[layer] || this._store.layerVisible[layer] === false');
    expect(src).toContain('0.62, 1.65');
    expect(shellSrc).toContain('lastPlaytestStartPos');
    expect(shellSrc).toContain("e.code === 'KeyR'");
    expect(shellSrc).toContain('gizmos?.getHoverRef()');
    expect(shellSrc).toContain('controller?.setStudioTimeScale(slowMoScale)');
    expect(shellSrc).toContain('__EDITOR_ERROR__');
    expect(shellSrc).toContain('if (ev.persisted) return;');
    expect(shellSrc).toContain('controller?.dispose()');
    // Wave 25 ghost parity: force-sample at goal before promoting bestClearGhost, and toast on non-clear stop
    expect(shellSrc).toContain('recordGhostSample(s, true);');
    expect(shellSrc).toContain('Recorded ${ghost.length} ghost samples');
    const goalIdx = shellSrc.indexOf('if (s.playtestGoalReached && !prevGoalReached)');
    const snapIdx = shellSrc.indexOf('recordGhostSample(s, true);', goalIdx);
    const bestIdx = shellSrc.indexOf('store.setBestClearGhost(activeGhostSamples)', goalIdx);
    expect(goalIdx).toBeGreaterThan(-1);
    expect(snapIdx).toBeGreaterThan(goalIdx);
    expect(bestIdx).toBeGreaterThan(snapIdx);
    const shellBootSrc = fs.readFileSync(path.resolve(import.meta.dir, '../src/web-blood/shell.ts'), 'utf8');
    expect(shellBootSrc).toContain('const dstAspect = outW / outH;');
    expect(shellBootSrc).toContain('if (ev.persisted) return;');
    const htmlTitleSrc = fs.readFileSync(path.resolve(import.meta.dir, '../blood/editor/index.html'), 'utf8');
    expect(htmlTitleSrc).toContain('<title>Super Mango Whimsy Studio — 3D Diorama Level Editor</title>');
  });

  test('computeBloodEditCamX matches main.blood landscape and portrait floors', () => {
    expect(computeBloodEditCamX(0, 1280, 720)).toBeCloseTo(200 / 48, 5);
    expect(computeBloodEditCamX(400, 1280, 720)).toBeCloseTo(600 / 48, 5);
    expect(computeBloodEditCamX(0, 390, 844)).toBeCloseTo(192 / 48, 5);
    expect(computeBloodEditCamX(-50, 1280, 720)).toBeCloseTo(200 / 48, 5);
  });

  test('worldPxToScreen and screenToLevelPx round-trip across all 4 Studio camera presets', () => {
    for (const preset of BLOOD_CAMERA_PRESETS) {
      const camX = 6.25;
      const cam = buildBloodStudioCamera(camX, preset.id, 1280, 720);
      for (const [lx, ly] of [
        [240, 220],
        [300, 180],
        [360, 252],
      ]) {
        const sp = worldPxToScreen(cam, lx, ly, 0);
        expect(sp).not.toBeNull();
        const back = screenToLevelPx(cam, sp!.x, sp!.y, 16, true, 0);
        expect(back).not.toBeNull();
        expect(Math.abs(back!.rawX - lx)).toBeLessThan(0.05);
        expect(Math.abs(back!.rawY - ly)).toBeLessThan(0.05);
      }
    }
  });

  test('studioShell.ts and studioGizmos.ts contain zero runtime three imports', () => {
    const dir = path.resolve(import.meta.dir, '../src/web-blood');
    for (const file of ['studioShell.ts', 'studioGizmos.ts']) {
      const src = fs.readFileSync(path.join(dir, file), 'utf8');
      const runtimeThreeImports = src
        .split('\n')
        .filter((line) => /^\s*import\s+(?!type\b).*['"]three(?:\/|['"])/.test(line));
      expect(runtimeThreeImports).toEqual([]);
    }
  });

  test('vite.config.ts routes gpuProfiler into engine-core rather than engine-shaders', () => {
    const viteSrc = fs.readFileSync(path.resolve(import.meta.dir, '../vite.config.ts'), 'utf8');
    const mcStart = viteSrc.indexOf('manualChunks(id: string)');
    expect(mcStart).toBeGreaterThan(-1);
    const mcSrc = viteSrc.slice(mcStart);
    const coreBlock = mcSrc.match(/if\s*\(([^{}]*?)\)\s*\{\s*return 'engine-core';/)?.[1] ?? '';
    const shadersBlock = mcSrc.match(/if\s*\(([^{}]*?)\)\s*\{\s*return 'engine-shaders';/)?.[1] ?? '';
    expect(coreBlock).toContain("/src/render/gpuProfiler.");
    expect(shadersBlock).not.toContain("/src/render/gpuProfiler.");
  });
});
