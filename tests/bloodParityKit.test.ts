import { describe, expect, test } from 'bun:test';
import fs from 'node:fs';
import path from 'node:path';

import {
  buildCreatorQrPacingParityFixture,
  buildStages35Fixture,
  buildWorld1RenderParitySpec,
  buildWorldBiomesAndSystemsParityFixture,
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

  test('creator_qr_pacing_parity.json matches live creatorAuth, QR, pacing, shareCard, cloudStore & steamProgress with zero drift', async () => {
    const saved = readJson('creator_qr_pacing_parity.json');
    const stages35 = await buildStages35Fixture();
    const fresh = await buildCreatorQrPacingParityFixture(stages35);

    expect(saved).toEqual(fresh);
    expect(saved.creatorAuth.sha256Vectors[0].digestHex).toBe(
      'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855',
    );
    expect(saved.creatorAuth.ownershipCases.find((c: any) => c.id === 'matching_key').result.unlockedVia).toBe('key');
    expect(saved.creatorAuth.ownershipCases.find((c: any) => c.id === 'wrong_key_other_seal').result.isCreator).toBe(false);

    expect(saved.qr.payloadCount).toBe(4);
    expect(saved.qr.matrices.find((m: any) => m.id === 'overflow_5stage_campaign_url').overflow).toBe(true);
    expect(saved.qr.matrices.find((m: any) => m.id === 'long_20stage_smwp1z_url').version).toBeGreaterThanOrEqual(20);

    expect(saved.pacingAndReachability.campaignStageCount).toBe(35);
    expect(saved.pacingAndReachability.totalCampaignErrors).toBe(0);
    const gapNeg = saved.pacingAndReachability.syntheticNegatives.find((n: any) => n.id === 'synthetic_impossible_gap');
    const cliffNeg = saved.pacingAndReachability.syntheticNegatives.find((n: any) => n.id === 'synthetic_impossible_cliff');
    expect(gapNeg.findings.some((f: any) => f.severity === 'error' && f.kind === 'gap')).toBe(true);
    expect(cliffNeg.findings.some((f: any) => f.severity === 'error' && f.kind === 'cliff')).toBe(true);

    expect(saved.shareCard.moodCount).toBe(5);
    expect(saved.shareCard.physicsPresetChecks.find((p: any) => p.inputId === 'custom_override').detected.id).toBe('custom');

    const mergeCase = saved.cloudMergeAndSteamProgress.cloudMerge.cases.find((c: any) => c.id === 'pc_vs_deck_newer_wins');
    expect(mergeCase.mergedKeys).toEqual({
      k_local_newer: 'pc_v2',
      k_remote_newer: 'deck_v3',
      k_remote_only: 'deck_only',
    });
    const corruptCase = saved.cloudMergeAndSteamProgress.cloudMerge.cases.find((c: any) => c.id === 'corrupt_local_protects_cloud');
    expect(corruptCase.flushCloudReturned).toBe(false);
    expect(corruptCase.remoteWrites).toBe(0);
    expect(corruptCase.backupCreated).toBe(true);
    expect(saved.cloudMergeAndSteamProgress.steamProgress.achievementCount).toBe(20);
    expect(saved.cloudMergeAndSteamProgress.steamProgress.statCount).toBe(11);
  });

  test('world_biomes_and_systems_parity.json matches all 7 biomes, interactionField, localLights & 50-stem MP3 inventory', () => {
    const saved = readJson('world_biomes_and_systems_parity.json');
    const fresh = buildWorldBiomesAndSystemsParityFixture();

    expect(saved).toEqual(fresh);
    expect(saved.biomeCount).toBe(7);
    expect(saved.surfaceCount).toBe(10);
    expect(Object.keys(saved.lightingPresets).length).toBe(5);
    expect(saved.interactionField.steps.length).toBe(4);
    expect(saved.localLights.activeCount).toBe(28);
    expect(saved.localLights.focusSnapshots.every((f: any) => f.nearest12.length === 12)).toBe(true);
    expect(saved.audio.stemCount).toBe(50);
    expect(saved.audio.totalMp3Bytes).toBeLessThanOrEqual(2_100_000);
    expect(saved.audio.world1IntensityCurve.wonder[0].playbackRate).toBe(1.12);
  });
});
