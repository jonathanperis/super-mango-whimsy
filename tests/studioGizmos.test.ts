import { describe, expect, test } from 'bun:test';
import fs from 'node:fs';
import path from 'node:path';
import {
  BLOOD_CAMERA_PRESETS,
  buildBloodStudioCamera,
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
});
