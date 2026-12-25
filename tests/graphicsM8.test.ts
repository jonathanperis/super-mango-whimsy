import { describe, expect, test } from 'bun:test';
import * as THREE from 'three';
import {
  CLAY_PRESET_COLLECTIBLE,
  CLAY_PRESET_ENEMY,
  CLAY_PRESET_GOLD,
  CLAY_PRESET_HAZARD,
} from '../src/gameplay/entities/platforms';
import { applyStylizedClayShading } from '../src/render/dioramaScene';

describe('Graphics Milestone 8 — Hero, Collectible, Gold, Enemy & Hazard tactile craft polish', () => {
  test('all gameplay clay presets use normalized [0..1] specSharpness, clearcoat, and bevelSpec', () => {
    for (const preset of [
      CLAY_PRESET_ENEMY,
      CLAY_PRESET_COLLECTIBLE,
      CLAY_PRESET_GOLD,
      CLAY_PRESET_HAZARD,
    ]) {
      expect(preset.specSharpness).toBeGreaterThan(0.5);
      expect(preset.specSharpness).toBeLessThanOrEqual(1.0);
      expect(preset.clearcoat).toBeGreaterThan(0.25);
      expect(preset.clearcoatRoughness).toBeGreaterThan(0.05);
      expect(preset.clearcoatRoughness).toBeLessThanOrEqual(0.25);
      expect(preset.bevelSpec).toBeGreaterThanOrEqual(0.12);
    }

    expect(CLAY_PRESET_GOLD.clearcoat!).toBeGreaterThan(CLAY_PRESET_COLLECTIBLE.clearcoat!);
    expect(CLAY_PRESET_GOLD.specStrength!).toBeGreaterThan(CLAY_PRESET_ENEMY.specStrength!);
  });

  test('applyStylizedClayShading keeps shared clay-diorama-v1 program cache key on all presets', () => {
    for (const preset of [
      CLAY_PRESET_ENEMY,
      CLAY_PRESET_COLLECTIBLE,
      CLAY_PRESET_GOLD,
      CLAY_PRESET_HAZARD,
    ]) {
      const mat = new THREE.MeshLambertMaterial({ color: 0xffffff });
      applyStylizedClayShading(mat, preset);
      expect(mat.customProgramCacheKey?.()).toBe('clay-diorama-v1');
      mat.dispose();
    }
  });
});
