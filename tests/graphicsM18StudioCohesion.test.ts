import { describe, expect, test } from 'bun:test';
import fs from 'node:fs';
import path from 'node:path';
import { get2DBiomeVisualStyle } from '../src/editor/canvas2d';
import type { BiomeId, FluidKind } from '../src/themes/registry';

const REPO_ROOT = path.resolve(import.meta.dir, '..');

describe('Graphics Milestone 18 — Studio Multi-Biome 2D/3D Cohesion', () => {
  test('get2DBiomeVisualStyle preserves Sunpetal Meadow + water defaults and differentiates all 7 biomes & 5 fluids', () => {
    const meadow = get2DBiomeVisualStyle('sunpetal_meadow', 'water');
    expect(meadow.bodyStops[0]).toBe('#B8663B');
    expect(meadow.capFill).toBe('#48AC38');
    expect(meadow.fluidStops[0]).toBe('#5BE7FF');

    const biomes: BiomeId[] = [
      'sunpetal_meadow',
      'canopy_glade',
      'magma_basalt',
      'cloudspire_skyway',
      'obsidian_keep',
      'frostbite_glacier',
      'starlight_whimsy',
    ];
    const distinctCaps = new Set(biomes.map((b) => get2DBiomeVisualStyle(b, 'water').capFill));
    expect(distinctCaps.size).toBe(biomes.length);

    const fluids: FluidKind[] = ['water', 'lava', 'cloud_sea', 'ice_chasm', 'starlight_nebula'];
    const distinctFluids = new Set(fluids.map((f) => get2DBiomeVisualStyle('sunpetal_meadow', f).fluidStops[1]));
    expect(distinctFluids.size).toBe(fluids.length);

    const iceOverride = get2DBiomeVisualStyle('frostbite_glacier', 'ice_chasm', 'ice');
    expect(iceOverride.bodyStops[0]).toBe('#68CEF0');
    const cloudOverride = get2DBiomeVisualStyle('cloudspire_skyway', 'cloud_sea', 'cloud');
    expect(cloudOverride.capFill).toBe('#FFFFFF');
  });

  test('buildWetRiverStoneFoundation adapts portrait subterranean gorge colors per biome', () => {
    const src = fs.readFileSync(path.join(REPO_ROOT, 'src/render/worldBuilder.ts'), 'utf8');
    expect(src).toContain("basin: '#121428'"); // obsidian_keep
    expect(src).toContain("basin: '#2A1412'"); // magma_basalt
    expect(src).toContain("basin: '#1C567A'"); // frostbite_glacier
    expect(src).toContain("basin: '#161238'"); // starlight_whimsy
    expect(src).toContain("basin: '#C4DCF4'"); // cloudspire_skyway
  });

  test('Studio Inspector labels starlight_nebula distinctly instead of falling through to Glacier Ice Chasm', () => {
    const insp = fs.readFileSync(path.join(REPO_ROOT, 'src/editor/inspector.ts'), 'utf8');
    expect(insp).toContain("fk === 'starlight_nebula'");
    expect(insp).toContain("'Starlight Nebula'");
  });
});
