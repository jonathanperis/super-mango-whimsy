import { describe, expect, test } from 'bun:test';
import fs from 'node:fs';
import path from 'node:path';
import { stepSmoothedExposure } from '../src/render/postProcess';

const REPO_ROOT = path.resolve(import.meta.dir, '..');

describe('Graphics Milestone 11 — Optical lens bokeh fringe, smooth exposure & Wonder wave FX', () => {
  test('stepSmoothedExposure snaps on init/extreme jump, smoothly lerps on mood shifts, and guards NaN', () => {
    // First frame snaps cleanly to target
    expect(stepSmoothedExposure(0.5, 1.32, 1 / 60, false)).toBeCloseTo(1.32, 5);

    // Gentle mood change interpolates smoothly between current and target
    const mid = stepSmoothedExposure(1.18, 1.38, 1 / 60, true);
    expect(mid).toBeGreaterThan(1.18);
    expect(mid).toBeLessThan(1.38);

    // Extreme jump (> 0.65) snaps to prevent dark first frame on biome cut
    expect(stepSmoothedExposure(0.9, 1.85, 1 / 60, true)).toBeCloseTo(1.85, 5);

    // Non-finite inputs fall back safely
    expect(stepSmoothedExposure(NaN, 1.25, 1 / 60, true)).toBeCloseTo(1.25, 5);
    expect(Number.isFinite(stepSmoothedExposure(1.2, NaN, -1, true))).toBe(true);
  });

  test('postProcess and dioramaScene preserve M11 optical guards and shared shader key', () => {
    const postSrc = fs.readFileSync(path.join(REPO_ROOT, 'src/render/postProcess.ts'), 'utf8');
    expect(postSrc).toContain('if (centerCoc > 0.45 && farPremul.a > 0.08)');
    expect(postSrc).toContain('stepSmoothedExposure');

    const dioramaSrc = fs.readFileSync(path.join(REPO_ROOT, 'src/render/dioramaScene.ts'), 'utf8');
    expect(dioramaSrc).toContain('prismLead');
    expect(dioramaSrc).toContain('prismTrail');
    expect(dioramaSrc).toContain('clay-diorama-v1');
  });
});
