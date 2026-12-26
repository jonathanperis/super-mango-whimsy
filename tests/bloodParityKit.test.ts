import { describe, expect, test } from 'bun:test';
import fs from 'node:fs';
import path from 'node:path';

import {
  buildStages35Fixture,
  buildWorld1RenderParitySpec,
  FIXTURE_DIR,
  runPhysicsTraceScenarios,
} from '../scripts/export-blood-parity-kit.mjs';
import { computeClearCheckDigest } from '../src/editor/clearCheck';
import { decodeLevelShareCode } from '../src/level/codec';
import { decodePackShareCode } from '../src/level/packCodec';
import { ALL_CAMPAIGN_STAGES } from '../src/level/worlds';
import { BIOME_THEMES } from '../src/themes/registry';
import { LIGHTING_PRESETS } from '../src/render/dioramaScene';
import {
  BASE_CAM_OFFSET_Y,
  BASE_CAM_OFFSET_Z,
  BASE_TARGET_Y,
  DESKTOP_FOV,
} from '../src/core/cameraRig';

function readJson<T = any>(name: string): T {
  const filePath = path.join(FIXTURE_DIR, name);
  return JSON.parse(fs.readFileSync(filePath, 'utf8')) as T;
}

describe('Blood/Fletch Cross-Engine Golden Parity Kit', () => {
  test('stages_35.json matches all 35 campaign stages + CREATORS_PLAYGROUND with lossless smw1z BTYPE=10 & smwp1z round-trip', async () => {
    const saved = readJson('stages_35.json');
    const fresh = await buildStages35Fixture();

    // Zero drift vs live TS stage sources
    expect(saved.stageCount).toBe(ALL_CAMPAIGN_STAGES.length + 1);
    expect(saved.campaignStageCount).toBe(35);
    expect(saved.dynamicHuffmanCount).toBeGreaterThan(0);
    expect(saved.samplePack.smwp1zDeflateBtype).toBe(2);
    expect(saved.stages.map((s: any) => s.id)).toEqual(fresh.stages.map((s: any) => s.id));

    for (let i = 0; i < saved.stages.length; i++) {
      const entry = saved.stages[i];
      const live = fresh.stages[i];
      expect(entry.clearCheckDigest).toBe(live.clearCheckDigest);
      expect(entry.smw1z).toBe(live.smw1z);
      expect(entry.entityCounts).toEqual(live.entityCounts);

      const decoded = await decodeLevelShareCode(entry.smw1z);
      expect(decoded.id).toBe(entry.id);
      expect(computeClearCheckDigest(decoded)).toBe(entry.clearCheckDigest);
      expect(decoded.platforms.length).toBe(entry.level.platforms.length);
      expect(decoded.coins.length).toBe(entry.level.coins.length);
      expect(decoded.floor_gaps.length).toBe(entry.level.floor_gaps.length);
    }

    expect(saved.samplePack.smwp1z).toBe(fresh.samplePack.smwp1z);
    const decodedPack = await decodePackShareCode(saved.samplePack.smwp1z);
    expect(decodedPack.stages.length).toBe(5);
    expect(decodedPack.stages.map((s) => s.id)).toEqual(saved.samplePack.stageIds);
  });

  test('physics_traces_60hz.json reproduces all 18 scenarios bit-for-bit with verified mechanics invariants', async () => {
    const saved = readJson('physics_traces_60hz.json');
    const fresh = await runPhysicsTraceScenarios();

    expect(saved.scenarioCount).toBe(fresh.scenarioCount);
    expect(saved.scenarioCount).toBeGreaterThanOrEqual(16);
    expect(saved.constants).toEqual(fresh.constants);

    const byId = new Map<string, any>();
    for (let i = 0; i < saved.scenarios.length; i++) {
      const s = saved.scenarios[i];
      const f = fresh.scenarios[i];
      expect(s.id).toBe(f.id);
      expect(s.frames.length).toBe(f.frames.length);
      expect(s.fnv1a64).toBe(f.fnv1a64);
      expect(s.summary).toEqual(f.summary);
      byId.set(s.id, s);
    }

    // Behavioral invariants for every required mechanic
    expect(byId.get('flat_walk_accel_decel').summary.maxVx).toBe(100);
    expect(byId.get('flat_walk_accel_decel').summary.finalVx).toBe(0);

    expect(byId.get('sprint_accel_counter_decel').summary.maxVx).toBe(250);
    expect(byId.get('sprint_accel_counter_decel').summary.minVx).toBeLessThan(-100);

    expect(byId.get('coyote_jump').summary.coyoteLaunched).toBe(true);
    expect(byId.get('jump_buffer').summary.bufferedRejump).toBe(true);
    expect(byId.get('variable_jump_short_tap').summary.heightDeltaPx).toBeGreaterThan(20);

    expect(byId.get('corner_slip').summary.slippedDir).toBe(-1);
    expect(byId.get('wall_slide_and_wall_jump').summary.wallSlideFrames).toBeGreaterThan(0);
    expect(byId.get('wall_slide_and_wall_jump').summary.wallKicked).toBe(true);

    expect(byId.get('mantle_ledge_grab').summary.vineFrames).toBeGreaterThan(0);
    expect(byId.get('mantle_ledge_grab').summary.vineMantled).toBe(true);

    expect(byId.get('ground_pound').summary.groundPoundHits).toBeGreaterThanOrEqual(1);
    expect(byId.get('bouncepad_launch').summary.bounceCount).toBeGreaterThanOrEqual(1);
    expect(byId.get('bouncepad_launch').summary.minVy).toBeLessThan(-500);

    expect(byId.get('moving_platform_carry').summary.playerDeltaX).toBeGreaterThan(40);
    expect(byId.get('crumble_bridge_collapse').summary.fallenBridgeBricks).toBeGreaterThan(0);

    expect(byId.get('p_switch_toggle').summary.pSwitchActiveFrames).toBeGreaterThan(0);
    expect(byId.get('p_switch_toggle').summary.ch1VisibleEnd).toBe(true);
    expect(byId.get('p_switch_toggle').summary.ch2VisibleEnd).toBe(false);

    expect(byId.get('key_door_unlock').summary.goalUnlocked).toBe(true);
    expect(byId.get('wind_force').summary.windDeltaX).toBeGreaterThan(10);
    expect(byId.get('ice_traction_and_fluid_hazard').summary.iceSlideBonusPx).toBeGreaterThan(50);
    expect(byId.get('fluid_hazard_water_entry').summary.splashCount).toBeGreaterThanOrEqual(1);
    expect(byId.get('fluid_hazard_lava_entry').summary.lavaSearCount).toBeGreaterThanOrEqual(1);
  });

  test('world1_render_parity_spec.json matches live biome, lighting, camera, and asset manifests', () => {
    const saved = readJson('world1_render_parity_spec.json');
    const fresh = buildWorld1RenderParitySpec();

    expect(saved).toEqual(fresh);
    expect(saved.stage.phaseCode).toBe('1-1');
    expect(saved.biome.id).toBe(BIOME_THEMES.sunpetal_meadow.id);
    expect(saved.lighting.sunny).toEqual(LIGHTING_PRESETS.sunny);
    expect(saved.camera.fovDeg).toBe(DESKTOP_FOV);
    expect(saved.camera.baseOffsetY).toBe(BASE_CAM_OFFSET_Y);
    expect(saved.camera.baseOffsetZ).toBe(BASE_CAM_OFFSET_Z);
    expect(saved.camera.baseTargetY).toBe(BASE_TARGET_Y);
    expect(saved.assets.modelCount).toBe(48);
    expect(saved.referencePoses.length).toBe(3);
  });
});
