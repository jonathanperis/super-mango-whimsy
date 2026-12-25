import { describe, expect, test } from 'bun:test';
import fs from 'node:fs';
import path from 'node:path';
import { get2DBiomeVisualStyle } from '../src/editor/canvas/biomeStyle';

const REPO_ROOT = path.resolve(import.meta.dir, '..');

describe('Graphics Milestone 32 — Biome-Aware 2D Blueprint Float Platforms & Course Minimap', () => {
  test('canvas2d.ts _drawFloatPlatform uses biome/material palette instead of hardcoded meadow green/brown', () => {
    const src = fs.readFileSync(path.join(REPO_ROOT, 'src/editor/canvas2d.ts'), 'utf8');
    const start = src.indexOf('private _drawFloatPlatform(');
    expect(start).toBeGreaterThan(0);
    const body = src.slice(start, start + 3400);
    expect(body).toContain('get2DBiomeVisualStyle(resolveLevelBiomeId(level), resolveLevelFluidKind(level))');
    expect(body).toContain('bStyle.bodyStops[1]');
    expect(body).toContain('bStyle.borderStroke');
    expect(body).toContain('bStyle.capFill');
    expect(body).toContain('bStyle.capEdge');
    expect(body).not.toContain("'#68CC52'");
    expect(body).not.toContain("'#A96B3D'");
  });

  test('minimap.ts resolves active biome & fluid palette for floor, gaps, terraces, pillars, and static floats', () => {
    const src = fs.readFileSync(path.join(REPO_ROOT, 'src/editor/minimap.ts'), 'utf8');
    expect(src).toContain('get2DBiomeVisualStyle(biomeId, fluidKind)');
    expect(src).toContain('baseStyle.bodyStops[1]');
    expect(src).toContain('baseStyle.capFill');
    expect(src).toContain('baseStyle.fluidStops[1]');
    expect(src).not.toContain("'#9b5a34'");
    expect(src).not.toContain("'#4ec446'");
    expect(src).not.toContain("'#18b8ff'");
  });

  test('biomeStyle produces distinct terrain/cap/fluid colors across meadow, obsidian, and glacier', () => {
    const meadow = get2DBiomeVisualStyle('sunpetal_meadow', 'water');
    const obsidian = get2DBiomeVisualStyle('obsidian_keep', 'lava');
    const glacier = get2DBiomeVisualStyle('frostbite_glacier', 'ice_chasm');
    expect(obsidian.capFill).not.toBe(meadow.capFill);
    expect(obsidian.bodyStops[1]).not.toBe(meadow.bodyStops[1]);
    expect(obsidian.fluidStops[1]).not.toBe(meadow.fluidStops[1]);
    expect(glacier.capFill).not.toBe(meadow.capFill);
    expect(glacier.capFill).not.toBe(obsidian.capFill);
  });
});
