import { describe, expect, test } from 'bun:test';
import fs from 'node:fs';
import path from 'node:path';

import { computeClearCheckDigest } from '../src/editor/clearCheck';
import { saveCustomPrefabs } from '../src/editor/customPrefabs';
import { analyzePacingByScreen } from '../src/editor/pacingAnalyzer';
import { parseWorkshopContent } from '../src/editor/workshop';
import { registerCreatorKey } from '../src/level/creatorAuth';
import { findCampaignStage } from '../src/level/worlds';
import {
  getSteamProgressSnapshot,
  mergeSteamProgressIntoCloudEnvelope,
  resetSteamProgressForTest,
  syncSteamProgressFromCloudEnvelope,
} from '../src/platform/steamProgress';
import type { LevelData } from '../src/level/types';

describe('Wave 49d TS <-> Blood parity and hardening', () => {
  test('findCampaignStage resolves w1_p5 alias to 00_sandbox_01', () => {
    const s = findCampaignStage('w1_p5');
    expect(s).not.toBeNull();
    expect(s!.id).toBe('00_sandbox_01');
  });

  test('computeClearCheckDigest normalizes absent/partial physics to canonical 11-key -1 object', () => {
    const base: LevelData = {
      id: 'phys_test',
      name: 'Physics Test',
      biome: 'sunpetal_meadow',
      difficulty: 1,
      par_time: 45,
      screen_count: 1,
    } as LevelData;
    const withNull = { ...base, physics: undefined } as LevelData;
    const withAllNeg1 = {
      ...base,
      physics: {
        air_accel_run: -1,
        air_accel_walk: -1,
        air_friction: -1,
        cam_lookahead_max: -1,
        cam_lookahead_vx_factor: -1,
        ground_counter_accel: -1,
        ground_friction: -1,
        run_ground_accel: -1,
        run_max_speed: -1,
        walk_ground_accel: -1,
        walk_max_speed: -1,
      },
    } as LevelData;
    expect(computeClearCheckDigest(withNull)).toBe(computeClearCheckDigest(withAllNeg1));

    const fixturePath = path.resolve(import.meta.dir, 'fixtures/blood-parity/stages_35.json');
    const fixture = JSON.parse(fs.readFileSync(fixturePath, 'utf8')) as {
      stages: Array<{ id: string; clearCheckDigest: string; level: LevelData }>;
    };
    for (const st of fixture.stages) {
      expect(computeClearCheckDigest(st.level)).toBe(st.clearCheckDigest);
    }
  });

  test('analyzePacingByScreen resolves spike_blocks via trackId before rail_index', () => {
    const lvl = {
      id: 'track_sb',
      name: 'Track SpikeBlock',
      biome: 'sunpetal_meadow',
      difficulty: 1,
      par_time: 45,
      screen_count: 2,
      rails: [{ x: 10, y: 200, w: 4, h: 1 }],
      tracks: [{ uid: 't_s2', mode: 'ping_pong', nodes: [{ x: 700, y: 180 }, { x: 760, y: 180 }] }],
      spike_blocks: [{ rail_index: 0, trackId: 't_s2', trackOffset: 0, speed: 2 }],
    } as unknown as LevelData;
    const pts = analyzePacingByScreen(lvl);
    expect(pts[0].hazard).toBe(0);
    expect(pts[1].hazard).toBeGreaterThan(0);
  });

  test('parseWorkshopContent enforces size cap and clean error on invalid JSON', () => {
    expect(() => parseWorkshopContent('{bad')).toThrow('Invalid Workshop JSON');
    const huge = ' '.repeat(4 * 1024 * 1024 + 16);
    expect(() => parseWorkshopContent(huge)).toThrow('exceeds maximum allowed size');
  });

  test('registerCreatorKey enforces minimum 8-char length', () => {
    expect(() => registerCreatorKey('short')).toThrow('at least 8 characters');
  });

  test('saveCustomPrefabs returns boolean success status', () => {
    const ok = saveCustomPrefabs([], {
      writeStorageSync: () => {},
    } as unknown as Parameters<typeof saveCustomPrefabs>[1]);
    const fail = saveCustomPrefabs([], {
      writeStorageSync: () => {
        throw new Error('quota');
      },
    } as unknown as Parameters<typeof saveCustomPrefabs>[1]);
    expect(ok).toBe(true);
    expect(fail).toBe(false);
  });

  test('syncSteamProgressFromCloudEnvelope and mergeSteamProgressIntoCloudEnvelope round-trip stats', () => {
    resetSteamProgressForTest();
    const env = JSON.stringify({
      _meta: { version: 2, updatedAt: 1000, keys: { smw_blood_progress_v1: 1000 } },
      smw_blood_progress_v1: JSON.stringify({
        stages_cleared: 7,
        coins_collected: 42,
        unlocked_ids: ['ach_first_clear'],
        cleared_official_ids: ['w1_p1'],
        cleared_worlds: [1],
      }),
    });
    expect(syncSteamProgressFromCloudEnvelope(env)).toBe(true);
    const snap = getSteamProgressSnapshot();
    expect(snap.stagesCleared).toBeGreaterThanOrEqual(7);
    expect(snap.coinsCollected).toBeGreaterThanOrEqual(42);
    expect(snap.unlockedIds).toContain('ach_first_clear');
    const merged = JSON.parse(mergeSteamProgressIntoCloudEnvelope(null)) as { smw_blood_progress_v1: string };
    const mp = JSON.parse(merged.smw_blood_progress_v1) as { stages_cleared: number; unlocked_ids: string[] };
    expect(mp.stages_cleared).toBeGreaterThanOrEqual(7);
    expect(mp.unlocked_ids).toContain('ach_first_clear');
  });
});
