import { describe, expect, test } from 'bun:test';
import * as THREE from 'three';
import { WORLD1_PHASE_1 } from '../src/level/world1';
import { WORLD5_PHASE_1, WORLD7_PHASE_1 } from '../src/level/worlds';
import {
  HERO_LIGHT_SLOTS,
  LIGHT_CLUSTER_BINS,
  MAX_LIGHTS_PER_BIN,
  MAX_LOCAL_LIGHTS,
  LocalLightManager,
  resetSharedLocalLights,
  sharedLocalLightManager,
} from '../src/render/localLights';
import {
  INTERACTION_FIELD_H,
  INTERACTION_FIELD_W,
  WorldInteractionField,
  sharedInteractionField,
} from '../src/render/interactionField';
import { COMPOSER_QUALITY, HiZDepthPyramid } from '../src/render/postProcess';
import { VolumetricShaftPass } from '../src/render/volumetrics';
import { buildSandboxWorld } from '../src/render/worldBuilder';

describe('Graphics Milestone 4 — Local lights, interaction field, Hi-Z SSR, volumetrics', () => {
  test('LocalLightManager clusters lights into 64 X-bins, caps overflow at 128, and promotes top hero lights', () => {
    const mgr = new LocalLightManager();
    try {
      const lights = Array.from({ length: 145 }, (_, i) => ({
        x: (i / 145) * 40,
        y: 1.5,
        z: 0.2,
        radius: 3.5,
        color: i % 2 === 0 ? '#FF8C32' : '#7CE8FF',
        intensity: 0.4 + (i % 7) * 0.1,
        flickerAmp: i % 3 === 0 ? 0.15 : 0,
        heroShadow: i === 20 || i === 55 || i === 90 || i === 110,
      }));
      const count = mgr.setLights(lights, 0, 40);
      expect(count).toBe(MAX_LOCAL_LIGHTS);
      expect(mgr.getActiveCount()).toBe(MAX_LOCAL_LIGHTS);

      for (let b = 0; b < LIGHT_CLUSTER_BINS; b++) {
        expect(mgr.getClusterBinCount(b)).toBeLessThanOrEqual(MAX_LIGHTS_PER_BIN);
      }

      mgr.update(1.25, 16.0);
      expect(mgr.getActiveHeroLights()).toBeGreaterThanOrEqual(2);
      expect(mgr.getActiveHeroLights()).toBeLessThanOrEqual(HERO_LIGHT_SLOTS);
      expect(mgr.boundsUniform.w).toBe(MAX_LOCAL_LIGHTS);

      mgr.reset();
      expect(mgr.getActiveCount()).toBe(0);
      expect(mgr.boundsUniform.w).toBe(0);
    } finally {
      mgr.dispose();
    }
  });

  test('WorldInteractionField scrolls deterministically, records footprints/ripples, and decays smoothly', () => {
    const field = new WorldInteractionField();
    try {
      expect(field.texture.image.width).toBe(INTERACTION_FIELD_W);
      expect(field.texture.image.height).toBe(INTERACTION_FIELD_H);

      field.setBiome('frostbite_glacier');
      expect(field.biomeKindUniform.value).toBe(1.0);
      field.setBiome('magma_basalt');
      expect(field.biomeKindUniform.value).toBe(2.0);
      field.setBiome('sunpetal_meadow');
      expect(field.biomeKindUniform.value).toBe(0.0);

      field.stampPlayer(5.0, 0.8, 0.0, 2.4, 3.0, 0.0, 1 / 60);
      const afterStep = field.sampleAtWorld(5.0, 0.0);
      expect(afterStep.trail).toBeGreaterThan(0.25);
      expect(afterStep.ripple).toBeGreaterThan(0.15);

      field.stampImpulse(5.0, 0.0, 2.4, 1.0);
      const afterImpulse = field.sampleAtWorld(5.4, 0.0);
      expect(afterImpulse.ripple).toBeGreaterThan(0.1);
      expect(Math.hypot(afterImpulse.bendX, afterImpulse.bendZ)).toBeGreaterThan(0.05);

      for (let i = 0; i < 120; i++) {
        field.stepDecay(1 / 30);
      }
      const decayed = field.sampleAtWorld(5.0, 0.0);
      expect(decayed.ripple).toBeLessThan(afterStep.ripple);
      expect(decayed.trail).toBeLessThan(afterStep.trail);

      field.reset();
      const cleared = field.sampleAtWorld(5.0, 0.0);
      expect(cleared.trail).toBe(0);
      expect(cleared.ripple).toBe(0);
      expect(cleared.bendX).toBeCloseTo(0, 2);
    } finally {
      field.dispose();
    }
  });

  test('COMPOSER_QUALITY configures SSR & volumetric shafts per tier, and passes manage lifecycle cleanly', () => {
    expect(COMPOSER_QUALITY.cinematic.ssrStrength).toBeGreaterThan(COMPOSER_QUALITY.ultra.ssrStrength);
    expect(COMPOSER_QUALITY.ultra.ssrStrength).toBeGreaterThan(COMPOSER_QUALITY.high.ssrStrength);
    expect(COMPOSER_QUALITY.balanced.ssrStrength).toBe(0);
    expect(COMPOSER_QUALITY.cinematic.volumetricQuality).toBe(3);
    expect(COMPOSER_QUALITY.ultra.volumetricQuality).toBe(2);
    expect(COMPOSER_QUALITY.high.volumetricQuality).toBe(1);
    expect(COMPOSER_QUALITY.balanced.volumetricQuality).toBe(0);

    const hiZ = new HiZDepthPyramid(640, 360, THREE.HalfFloatType);
    expect(hiZ.levels.length).toBe(4);
    expect(hiZ.levels[0].width).toBe(320);
    expect(hiZ.levels[0].height).toBe(180);
    hiZ.setSize(1280, 720);
    expect(hiZ.levels[0].width).toBe(640);
    hiZ.handleContextRestored(THREE.UnsignedByteType);
    expect(hiZ.levels[0].texture.type).toBe(THREE.UnsignedByteType);
    hiZ.dispose();

    const vol = new VolumetricShaftPass(1280, 720, THREE.HalfFloatType);
    expect(vol.rtRaw.width).toBe(640);
    expect(vol.rtBlur.height).toBe(360);
    vol.setSize(800, 600);
    expect(vol.rtRaw.width).toBe(400);
    vol.handleContextRestored(THREE.UnsignedByteType);
    expect(vol.getOutputTexture().type).toBe(THREE.UnsignedByteType);
    vol.dispose();
  });

  test('buildSandboxWorld populates local lights, SSR config, and InteractiveGrassBlades sharing clay-diorama-v1', async () => {
    const stubGltfLoader = {
      dracoLoader: true,
      loadAsync: () => Promise.reject(new Error('offline test stub')),
    } as any;

    const meadowScene = new THREE.Scene();
    const w1 = await buildSandboxWorld(meadowScene, WORLD1_PHASE_1, stubGltfLoader, null);
    try {
      const grass = w1.worldGroup.getObjectByName('InteractiveGrassBlades') as THREE.InstancedMesh | undefined;
      expect(grass?.isInstancedMesh).toBe(true);
      expect(grass!.count).toBeGreaterThanOrEqual(400);
      expect(grass!.count).toBeLessThanOrEqual(1800);
      expect((grass!.material as THREE.Material).customProgramCacheKey?.()).toBe('clay-diorama-v1');
      expect(meadowScene.userData.ssrFluidConfig?.enabled).toBe(true);
      expect(w1.worldGroup.userData.localLightCount).toBeGreaterThan(0);
    } finally {
      w1.dispose();
    }

    const obsidianScene = new THREE.Scene();
    const w5 = await buildSandboxWorld(obsidianScene, WORLD5_PHASE_1, stubGltfLoader, null);
    try {
      expect(w5.worldGroup.getObjectByName('InteractiveGrassBlades')).toBeUndefined();
      expect(sharedLocalLightManager.getActiveCount()).toBeGreaterThanOrEqual(6);
      expect(obsidianScene.userData.ssrFluidConfig?.enabled).toBe(false);
    } finally {
      w5.dispose();
    }

    const whimsyScene = new THREE.Scene();
    const w7 = await buildSandboxWorld(whimsyScene, WORLD7_PHASE_1, stubGltfLoader, null);
    try {
      expect(w7.worldGroup.getObjectByName('InteractiveGrassBlades')).toBeUndefined();
      expect(sharedLocalLightManager.getActiveCount()).toBeGreaterThanOrEqual(4);
      expect(sharedInteractionField.biomeKindUniform.value).toBe(3.0);
    } finally {
      w7.dispose();
      resetSharedLocalLights();
    }
  });
});
