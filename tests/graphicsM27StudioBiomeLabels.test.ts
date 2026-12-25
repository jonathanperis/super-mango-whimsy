import { describe, expect, test } from 'bun:test';
import fs from 'node:fs';
import path from 'node:path';
import {
  resolveBiomeEntityLabel,
  resolveFluidGapStatsLabel,
  searchEntities,
} from '../src/editor/state';
import { resolveInspectorEntityLabel } from '../src/editor/inspector';
import { WORLD1_PHASE_1 } from '../src/level/phases/w1_p1';
import { WORLD5_PHASE_1 } from '../src/level/worlds';

const REPO_ROOT = path.resolve(import.meta.dir, '..');

describe('Graphics Milestone 27 — Biome-Aware Studio Outline, Context Menu, Inspector & Stats Labels', () => {
  test('resolveBiomeEntityLabel maps terrace, floor_gap, and float_platform across all 7 biomes and fluid overrides', () => {
    expect(resolveBiomeEntityLabel('platform_terrace', 'Meadow Terrace', 'sunpetal_meadow')).toBe('Meadow Terrace');
    expect(resolveBiomeEntityLabel('platform_terrace', 'Meadow Terrace', 'canopy_glade')).toBe('Canopy Terrace');
    expect(resolveBiomeEntityLabel('platform_terrace', 'Meadow Terrace', 'magma_basalt')).toBe('Magma Terrace');
    expect(resolveBiomeEntityLabel('platform_terrace', 'Meadow Terrace', 'cloudspire_skyway')).toBe('Cloudspire Terrace');
    expect(resolveBiomeEntityLabel('platform_terrace', 'Meadow Terrace', 'obsidian_keep')).toBe('Obsidian Terrace');
    expect(resolveBiomeEntityLabel('platform_terrace', 'Meadow Terrace', 'frostbite_glacier')).toBe('Glacier Terrace');
    expect(resolveBiomeEntityLabel('platform_terrace', 'Meadow Terrace', 'starlight_whimsy')).toBe('Starlight Terrace');

    expect(resolveBiomeEntityLabel('floor_gap', 'Waterfall Gap', 'sunpetal_meadow')).toBe('Waterfall Gap');
    expect(resolveBiomeEntityLabel('floor_gap', 'Waterfall Gap', 'canopy_glade')).toBe('Waterfall Gap');
    expect(resolveBiomeEntityLabel('floor_gap', 'Waterfall Gap', 'magma_basalt')).toBe('Lava Gap');
    expect(resolveBiomeEntityLabel('floor_gap', 'Waterfall Gap', 'cloudspire_skyway')).toBe('Cloud Gap');
    expect(resolveBiomeEntityLabel('floor_gap', 'Waterfall Gap', 'obsidian_keep')).toBe('Lava Gap');
    expect(resolveBiomeEntityLabel('floor_gap', 'Waterfall Gap', 'frostbite_glacier')).toBe('Ice Gap');
    expect(resolveBiomeEntityLabel('floor_gap', 'Waterfall Gap', 'starlight_whimsy')).toBe('Nebula Gap');
    // Explicit fluid override takes precedence over biome default
    expect(resolveBiomeEntityLabel('floor_gap', 'Waterfall Gap', 'sunpetal_meadow', 'lava')).toBe('Lava Gap');
    expect(resolveBiomeEntityLabel('floor_gap', 'Waterfall Gap', 'obsidian_keep', 'water')).toBe('Waterfall Gap');

    expect(resolveBiomeEntityLabel('float_platform', 'Floating Island', 'sunpetal_meadow')).toBe('Floating Island');
    expect(resolveBiomeEntityLabel('float_platform', 'Floating Island', 'canopy_glade')).toBe('Floating Island');
    expect(resolveBiomeEntityLabel('float_platform', 'Floating Island', 'magma_basalt')).toBe('Basalt Platform');
    expect(resolveBiomeEntityLabel('float_platform', 'Floating Island', 'cloudspire_skyway')).toBe('Cloud Platform');
    expect(resolveBiomeEntityLabel('float_platform', 'Floating Island', 'obsidian_keep')).toBe('Iron Platform');
    expect(resolveBiomeEntityLabel('float_platform', 'Floating Island', 'frostbite_glacier')).toBe('Glacier Ledge');
    expect(resolveBiomeEntityLabel('float_platform', 'Floating Island', 'starlight_whimsy')).toBe('Dream Platform');

    expect(resolveBiomeEntityLabel('coin', 'Coin', 'obsidian_keep')).toBe('Coin');
    expect(resolveInspectorEntityLabel('floor_gap', 'Waterfall Gap', 'obsidian_keep', 'lava')).toBe('Lava Gap');
  });

  test('resolveFluidGapStatsLabel covers all 5 fluid kinds', () => {
    expect(resolveFluidGapStatsLabel('water')).toBe('Water Gaps');
    expect(resolveFluidGapStatsLabel('lava')).toBe('Lava Gaps');
    expect(resolveFluidGapStatsLabel('cloud_sea')).toBe('Cloud Gaps');
    expect(resolveFluidGapStatsLabel('ice_chasm')).toBe('Ice Gaps');
    expect(resolveFluidGapStatsLabel('starlight_nebula')).toBe('Nebula Gaps');
  });

  test('searchEntities preserves World 1 Meadow labels and localizes World 5 Obsidian labels while keeping canonical search tokens', () => {
    const w1Items = searchEntities(WORLD1_PHASE_1, '');
    const w1Terrace = w1Items.find((it) => it.kind === 'platform_terrace');
    const w1Gap = w1Items.find((it) => it.kind === 'floor_gap');
    const w1Float = w1Items.find((it) => it.kind === 'float_platform');
    if (w1Terrace) expect(w1Terrace.label).toBe('Meadow Terrace #1');
    if (w1Gap) expect(w1Gap.label).toBe('Waterfall Gap #1');
    if (w1Float) expect(w1Float.label).toBe('Floating Island #1');

    const w5Items = searchEntities(WORLD5_PHASE_1, '');
    expect(w5Items.some((it) => it.label === 'Obsidian Terrace #1')).toBe(true);
    expect(w5Items.some((it) => it.label === 'Lava Gap #1')).toBe(true);
    expect(w5Items.some((it) => it.label === 'Iron Platform #1')).toBe(true);
    expect(w5Items.some((it) => it.label.startsWith('Meadow Terrace'))).toBe(false);
    expect(w5Items.some((it) => it.label.startsWith('Waterfall Gap'))).toBe(false);

    // Searching by both localized ("lava") and canonical ("water") finds floor_gap on Obsidian Keep
    const w5LavaSearch = searchEntities(WORLD5_PHASE_1, 'lava');
    const w5WaterSearch = searchEntities(WORLD5_PHASE_1, 'water');
    expect(w5LavaSearch.some((it) => it.kind === 'floor_gap' && it.label === 'Lava Gap #1')).toBe(true);
    expect(w5WaterSearch.some((it) => it.kind === 'floor_gap' && it.label === 'Lava Gap #1')).toBe(true);
  });

  test('chrome.ts wires resolveFluidGapStatsLabel and resolveBiomeEntityLabel without hardcoded Water Gaps span', () => {
    const src = fs.readFileSync(path.join(REPO_ROOT, 'src/editor/chrome.ts'), 'utf8');
    expect(src).toContain('resolveFluidGapStatsLabel(resolveLevelFluidKind(lvl))');
    expect(src).toContain('resolveBiomeEntityLabel(');
    expect(src).not.toContain('<span>Water Gaps</span>');
  });
});
