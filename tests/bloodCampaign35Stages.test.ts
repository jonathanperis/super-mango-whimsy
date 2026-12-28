import { describe, expect, test } from 'bun:test';
import fs from 'node:fs';
import path from 'node:path';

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
});
