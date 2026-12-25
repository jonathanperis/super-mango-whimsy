import { describe, expect, test } from 'bun:test';
import fs from 'node:fs';
import path from 'node:path';
import {
  resolveBiomeEntityAccentColor,
  resolveBiomeEntityIconSvg,
} from '../src/editor/canvas/biomeStyle';

const REPO_ROOT = path.resolve(import.meta.dir, '..');

describe('Graphics Milestone 35 — Biome-Aware Studio Palette, Outline & Inspector Icons', () => {
  test('resolveBiomeEntityIconSvg returns distinct valid SVGs across biomes and null for unrelated kinds', () => {
    const biomes = [
      ['sunpetal_meadow', 'water'],
      ['obsidian_keep', 'lava'],
      ['frostbite_glacier', 'ice_chasm'],
      ['starlight_whimsy', 'starlight_nebula'],
    ] as const;

    for (const kind of ['floor_gap', 'platform_terrace', 'platform_pillar', 'float_platform'] as const) {
      const svgs = biomes.map(([biomeId, fluidKind]) =>
        resolveBiomeEntityIconSvg(kind, biomeId, fluidKind),
      );
      for (const svg of svgs) {
        expect(svg).toBeString();
        expect(svg!.startsWith('<svg viewBox="0 0 24 24"')).toBe(true);
        expect(svg!.endsWith('</svg>')).toBe(true);
      }
      expect(new Set(svgs).size).toBe(biomes.length);
    }

    expect(resolveBiomeEntityIconSvg('coin', 'obsidian_keep', 'lava')).toBeNull();
    expect(resolveBiomeEntityIconSvg('spider', 'frostbite_glacier', 'ice_chasm')).toBeNull();
  });

  test('resolveBiomeEntityAccentColor tints terrain/fluid kinds and preserves defaultAccent for others', () => {
    const meadowTerrace = resolveBiomeEntityAccentColor('platform_terrace', '#58C446', 'sunpetal_meadow', 'water');
    const obsidianTerrace = resolveBiomeEntityAccentColor('platform_terrace', '#58C446', 'obsidian_keep', 'lava');
    const glacierGap = resolveBiomeEntityAccentColor('floor_gap', '#2EC8FF', 'frostbite_glacier', 'ice_chasm');
    const lavaGap = resolveBiomeEntityAccentColor('floor_gap', '#2EC8FF', 'obsidian_keep', 'lava');
    const obsidianPillar = resolveBiomeEntityAccentColor('platform_pillar', '#D68049', 'obsidian_keep', 'lava');
    const meadowPillar = resolveBiomeEntityAccentColor('platform_pillar', '#D68049', 'sunpetal_meadow', 'water');

    expect(obsidianTerrace).not.toBe(meadowTerrace);
    expect(glacierGap).not.toBe(lavaGap);
    expect(obsidianPillar).not.toBe(meadowPillar);
    expect(resolveBiomeEntityAccentColor('coin', '#F5C518', 'obsidian_keep', 'lava')).toBe('#F5C518');
  });

  test('chrome.ts includes biome/fluid in left-rail signature and wires biome-aware icons in Assets and Outline', () => {
    const src = fs.readFileSync(path.join(REPO_ROOT, 'src/editor/chrome.ts'), 'utf8');
    expect(src).toContain('resolveBiomeEntityIconSvg');
    expect(src).toContain('resolveBiomeEntityAccentColor');

    const sigStart = src.indexOf('private _computeLeftSig(): string {');
    const sigBody = src.slice(sigStart, sigStart + 1800);
    expect(sigBody).toContain('const biomeKey =');
    expect(sigBody).toContain('assets:${this._store.tool}:${this._store.activeBrushKind}:${this._assetSearch}${biomeKey}${lockKey}');
    expect(sigBody).toContain('${this._store.level.screen_count}${biomeKey}${lockKey}');
    expect(sigBody).toContain('${Boolean(lvl.last_star)}${biomeKey}${lockKey}');

    const assetsStart = src.indexOf('private _renderAssetCategories(');
    const assetsBody = src.slice(assetsStart, assetsStart + 3400);
    expect(assetsBody).toContain('resolveBiomeEntityIconSvg(spec.kind, biomeId, fluidKind)');
    expect(assetsBody).toContain('resolveBiomeEntityAccentColor(spec.kind, spec.accentColor, biomeId, fluidKind)');
    expect(assetsBody).toContain('tile.title = `${displayLabel}');

    const outlineStart = src.indexOf('private _refreshOutlineList(): void {');
    const outlineBody = src.slice(outlineStart, outlineStart + 2400);
    expect(outlineBody).toContain('resolveBiomeEntityIconSvg(item.kind, biomeId, fluidKind)');
    expect(outlineBody).toContain('resolveBiomeEntityAccentColor(');
  });

  test('inspector.ts wires biome-aware icon SVG and borderColor in entity header', () => {
    const src = fs.readFileSync(path.join(REPO_ROOT, 'src/editor/inspector.ts'), 'utf8');
    expect(src).toContain('resolveBiomeEntityIconSvg(ref.kind, biomeId, fluidKind)');
    expect(src).toContain('resolveBiomeEntityAccentColor(');
  });
});
