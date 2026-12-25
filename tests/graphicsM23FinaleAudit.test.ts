import { describe, expect, test } from 'bun:test';
import fs from 'node:fs';
import path from 'node:path';
import { computeFloorPropExclusions } from '../src/render/worldBuilder';
import { resolveInspectorEntityLabel } from '../src/editor/inspector';
import { FLOOR_Y, wx } from '../src/level/coordinates';

const REPO_ROOT = path.resolve(import.meta.dir, '..');

describe('Graphics Milestone 23 — Finale Stage Saw/Goal Clearance & Biome-Aware Inspector', () => {
  test('computeFloorPropExclusions clears floor-seated circular_saws patrol rails with 0.35m pad', () => {
    const ex = computeFloorPropExclusions({
      circular_saws: [
        { x: 1320, y: FLOOR_Y - 16, patrol_x0: 1296, patrol_x1: 1416, direction: 1 },
        { x: 600, y: 120, patrol_x0: 580, patrol_x1: 680, direction: 1 }, // elevated -> ignored
      ],
    });
    const sx0 = wx(1296);
    const sx1 = wx(1416);
    const hitFloorSaw = ex.some((iv) => iv.x0 <= sx0 - 0.3 && iv.x1 >= sx1 + 0.3);
    expect(hitFloorSaw).toBe(true);
    const hitHighSaw = ex.some((iv) => iv.x0 <= wx(630) && iv.x1 >= wx(630));
    expect(hitHighSaw).toBe(false);
  });

  test('worldBuilder.ts excludes floor circular_saws in flora cards and last_star podium in glacier_crystal', () => {
    const src = fs.readFileSync(path.join(REPO_ROOT, 'src/render/worldBuilder.ts'), 'utf8');
    const floraStart = src.indexOf('function buildMeadowFloraCards(');
    const floraEnd = src.indexOf('const isBlocked =', floraStart);
    const floraBody = src.slice(floraStart, floraEnd);
    expect(floraBody).toContain('level?.circular_saws');
    expect(floraBody).toContain('FLOOR_Y - 40');

    const gcStart = src.indexOf('if (models.glacier_crystal && tw >= 2 && th >= 2)');
    const gcBody = src.slice(gcStart, gcStart + 900);
    expect(gcBody).toContain('blockedByGoal');
    expect(gcBody).toContain('level?.last_star');

    const magmaTierAStart = src.indexOf('if (isMagmaBiome) {', src.indexOf('const tSlots ='));
    const magmaTierABody = src.slice(magmaTierAStart, magmaTierAStart + 650);
    expect(magmaTierABody).toContain('nearFloorSaw');
    expect(magmaTierABody).toContain('level?.circular_saws');
  });

  test('resolveInspectorEntityLabel maps platform_terrace per biome while preserving Meadow Terrace', () => {
    expect(resolveInspectorEntityLabel('platform_terrace', 'Meadow Terrace', 'sunpetal_meadow')).toBe('Meadow Terrace');
    expect(resolveInspectorEntityLabel('platform_terrace', 'Meadow Terrace', 'frostbite_glacier')).toBe('Glacier Terrace');
    expect(resolveInspectorEntityLabel('platform_terrace', 'Meadow Terrace', 'obsidian_keep')).toBe('Obsidian Terrace');
    expect(resolveInspectorEntityLabel('platform_terrace', 'Meadow Terrace', 'magma_basalt')).toBe('Magma Terrace');
    expect(resolveInspectorEntityLabel('platform_terrace', 'Meadow Terrace', 'cloudspire_skyway')).toBe('Cloudspire Terrace');
    expect(resolveInspectorEntityLabel('platform_terrace', 'Meadow Terrace', 'canopy_glade')).toBe('Canopy Terrace');
    expect(resolveInspectorEntityLabel('platform_terrace', 'Meadow Terrace', 'starlight_whimsy')).toBe('Starlight Terrace');
    expect(resolveInspectorEntityLabel('coin', 'Coin', 'obsidian_keep')).toBe('Coin');
  });
});
