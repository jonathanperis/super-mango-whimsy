import { describe, expect, test } from 'bun:test';
import fs from 'node:fs';
import path from 'node:path';
import { ALL_CAMPAIGN_STAGES } from '../src/level/worlds';

const VALID_BIOMES = new Set([
  'sunpetal_meadow',
  'canopy_glade',
  'magma_basalt',
  'cloudspire_skyway',
  'obsidian_keep',
  'frostbite_glacier',
  'starlight_whimsy',
]);

const VALID_CHANNELS = new Set([0, 1, 2, 3, 4]);
const VALID_VINE_TYPES = new Set(['green', 'brown']);

interface CampaignStageRecord {
  id: string;
  level: Record<string, unknown>;
}

describe('PR34 Campaign 35-Stage Integrity', () => {
  const filePath = path.resolve(import.meta.dir, '..', 'public', 'data', 'campaign_stages.json');
  const raw = JSON.parse(fs.readFileSync(filePath, 'utf8')) as { stages: CampaignStageRecord[] };
  const stages = raw.stages;

  test('contains exactly 35 unique stages across 7 worlds x 5 phases (1-1..7-5)', () => {
    expect(stages.length).toBe(35);
    const ids = new Set<string>();
    const codes = new Set<string>();
    for (const entry of stages) {
      expect(typeof entry.id).toBe('string');
      expect(entry.id.length).toBeGreaterThan(0);
      expect(ids.has(entry.id)).toBe(false);
      ids.add(entry.id);
      const code = String(entry.level.phaseCode || '');
      expect(code.length).toBeGreaterThan(0);
      expect(codes.has(code)).toBe(false);
      codes.add(code);
    }
    for (let w = 1; w <= 7; w += 1) {
      for (let p = 1; p <= 5; p += 1) {
        expect(codes.has(`${w}-${p}`)).toBe(true);
        expect(ids.has(`w${w}_p${p}`)).toBe(true);
      }
    }
  });

  test('every stage has valid biome, bounds, spawn/goal, par time, channels, bouncepads, and vines', () => {
    for (const { id, level } of stages) {
      expect(VALID_BIOMES.has(String(level.biome ?? 'sunpetal_meadow'))).toBe(true);

      const screens = Number(level.screen_count);
      expect(Number.isFinite(screens) && screens >= 2 && screens <= 24).toBe(true);

      const startX = Number(level.player_start_x);
      const startY = Number(level.player_start_y);
      expect(Number.isFinite(startX) && startX >= 0).toBe(true);
      expect(Number.isFinite(startY) && startY >= 0 && startY <= 300).toBe(true);

      const lastStar = level.last_star as { x?: number; y?: number } | undefined;
      expect(lastStar && Number.isFinite(lastStar.x) && Number.isFinite(lastStar.y)).toBe(true);
      expect(Number(lastStar?.x)).toBeGreaterThan(startX);

      const par = Number(level.par_time ?? 60);
      expect(Number.isFinite(par) && par > 0).toBe(true);

      const checkChannels = (key: string) => {
        const list = (level[key] as Array<{ channel?: number }> | undefined) ?? [];
        for (const item of list) {
          if (item.channel !== undefined) {
            expect(VALID_CHANNELS.has(Number(item.channel))).toBe(true);
          }
        }
      };
      checkChannels('p_switches');
      checkChannels('coins');
      checkChannels('float_platforms');

      for (const bKey of ['bouncepads_small', 'bouncepads_medium', 'bouncepads_high']) {
        const list = (level[bKey] as Array<{ x?: number; launch_vy?: number }> | undefined) ?? [];
        for (const bp of list) {
          expect(Number.isFinite(bp.x)).toBe(true);
          if (bp.launch_vy !== undefined) {
            expect(bp.launch_vy).toBeGreaterThanOrEqual(-820);
            expect(bp.launch_vy).toBeLessThanOrEqual(-280);
          }
        }
      }

      const vines = (level.vines as Array<{ x?: number; y?: number; vine_type?: string }> | undefined) ?? [];
      for (const v of vines) {
        expect(Number.isFinite(v.x) && Number.isFinite(v.y)).toBe(true);
        if (v.vine_type !== undefined) {
          expect(VALID_VINE_TYPES.has(String(v.vine_type))).toBe(true);
        }
      }

      // Guard against NaN/Infinity anywhere in serialized stage payload
      const reserialized = JSON.stringify(level);
      expect(reserialized.includes('NaN')).toBe(false);
      expect(id.length).toBeGreaterThan(0);
    }
  });

  test('Phase 3 escalation: W2-W7 finale Crown Guardians, W5 armored guard, W6 ice_chasm, W7 starlight_nebula', () => {
    const byId = new Map(stages.map((s) => [s.id, s.level]));
    for (const finaleId of ['w2_p5', 'w3_p5', 'w4_p5', 'w5_p5', 'w6_p5', 'w7_p5']) {
      const lv = byId.get(finaleId);
      expect(lv).toBeDefined();
      const bosses = [
        ...(((lv?.spiders as Array<{ hp?: number; boss?: boolean }>) ?? [])),
        ...(((lv?.jumping_spiders as Array<{ hp?: number; boss?: boolean }>) ?? [])),
      ].filter((e) => e.boss === true);
      expect(bosses.length).toBe(1);
      expect(bosses[0].hp).toBe(3);
    }

    const w5p4Spiders = (byId.get('w5_p4')?.spiders as Array<{ hp?: number }> | undefined) ?? [];
    expect(w5p4Spiders.some((s) => s.hp === 2)).toBe(true);

    const w6IceZones = stages
      .filter((s) => s.id.startsWith('w6_'))
      .flatMap((s) => ((s.level.zones as Array<{ kind?: string }>) ?? []))
      .filter((z) => z.kind === 'ice_chasm');
    expect(w6IceZones.length).toBeGreaterThanOrEqual(4);
    const w6IceTerraces = stages
      .filter((s) => s.id.startsWith('w6_'))
      .flatMap((s) => ((s.level.platforms as Array<{ material?: string }>) ?? []))
      .filter((p) => p.material === 'ice');
    expect(w6IceTerraces.length).toBeGreaterThan(0);

    const w7NebulaZones = stages
      .filter((s) => s.id.startsWith('w7_'))
      .flatMap((s) => ((s.level.zones as Array<{ kind?: string }>) ?? []))
      .filter((z) => z.kind === 'starlight_nebula');
    expect(w7NebulaZones.length).toBeGreaterThanOrEqual(3);
  });

  test('campaign_stages.json.gz matches raw JSON byte-for-byte and stays fresh vs ALL_CAMPAIGN_STAGES', () => {
    const rawBytes = new Uint8Array(fs.readFileSync(filePath));
    const gzPath = `${filePath}.gz`;
    const gzExists = fs.existsSync(gzPath);
    if (process.env.REQUIRE_WASM_RUNTIME_TEST === '1') {
      expect(gzExists).toBe(true);
    }
    if (gzExists) {
      const gzBytes = new Uint8Array(fs.readFileSync(gzPath));
      expect(Buffer.compare(rawBytes, Bun.gunzipSync(gzBytes))).toBe(0);
    }

    const byId = new Map(stages.map((s) => [s.id, s.level]));
    expect(ALL_CAMPAIGN_STAGES.length).toBe(35);
    for (const src of ALL_CAMPAIGN_STAGES) {
      const mappedId = src.id === '00_sandbox_01' ? 'w1_p5' : src.id;
      const dst = byId.get(mappedId);
      expect(dst).toBeDefined();
      for (const k of [
        'phaseCode',
        'biome',
        'screen_count',
        'player_start_x',
        'player_start_y',
        'par_time',
        'initial_hearts',
        'name',
      ] as const) {
        expect(dst?.[k]).toEqual((src as unknown as Record<string, unknown>)[k]);
      }
      for (const k of [
        'platforms',
        'coins',
        'spiders',
        'jumping_spiders',
        'float_platforms',
        'p_switches',
        'vines',
        'zones',
      ] as const) {
        const srcLen = ((src as unknown as Record<string, unknown[]>)[k] ?? []).length;
        const dstLen = ((dst as Record<string, unknown[]>)[k] ?? []).length;
        expect(dstLen).toBe(srcLen);
      }
    }
  });
});
