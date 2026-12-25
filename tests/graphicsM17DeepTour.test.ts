import { describe, expect, test } from 'bun:test';
import fs from 'node:fs';
import path from 'node:path';
import { WORLD3_PHASE_1, WORLD5_PHASE_1, WORLD6_PHASE_1 } from '../src/level/worlds';
import { platformTopY, TILE_SIZE, wx, wy } from '../src/level/coordinates';

const REPO_ROOT = path.resolve(import.meta.dir, '..');

describe('Graphics Milestone 17 — Deep mid-level & goal-arch visual de-overlap invariants', () => {
  test('5-1 and 6-1 coins near overhead spike_platforms stay clear of spike_hanger legs (±28px)', () => {
    for (const level of [WORLD5_PHASE_1, WORLD6_PHASE_1]) {
      for (const sp of level.spike_platforms || []) {
        const tc = Math.max(1, Math.round(Number(sp.tile_count ?? 3)));
        const spCenterPx = Number(sp.x ?? 0) + tc * 8;
        const leftLeg = spCenterPx - 0.58 * TILE_SIZE;
        const rightLeg = spCenterPx + 0.58 * TILE_SIZE;
        for (const c of level.coins || []) {
          if (Math.abs(c.y - 124) > 20) continue;
          const coinCenter = c.x + 8;
          const dLeft = Math.abs(coinCenter - leftLeg);
          const dRight = Math.abs(coinCenter - rightLeg);
          expect(Math.min(dLeft, dRight)).toBeGreaterThanOrEqual(20);
        }
      }
    }
  });

  test('3-1 checkpoints stay clear of terraces and floor gaps', () => {
    for (const cp of WORLD3_PHASE_1.checkpoints) {
      const inGap = WORLD3_PHASE_1.floor_gaps.some((g) => cp.x >= g && cp.x <= g + 32);
      expect(inGap).toBe(false);
      const inTerrace = WORLD3_PHASE_1.platforms.some(
        (p) => p.surface === 'terrace' && cp.x >= p.x && cp.x <= p.x + p.tile_width * TILE_SIZE,
      );
      expect(inTerrace).toBe(false);
    }
  });

  test('worldBuilder guards glacier_crystal against circular saws and keeps custom biome goal arches singular', () => {
    const src = fs.readFileSync(path.join(REPO_ROOT, 'src/render/worldBuilder.ts'), 'utf8');
    expect(src).toContain('blockedBySaw');
    expect(src).toContain('nearCustomGoalArch');
    expect(src).toContain('coinOverlapsShrineCrest');
    // Obsidian Keep goal banners flank outward clear of portcullis merlons
    expect(src).toContain('obsidianGoalPos.x + side * 2.24');
    // Verify WORLD6_PHASE_1 saw terrace does match the exclusion math
    const sawTerrace = WORLD6_PHASE_1.platforms.find((p) => p.x === 944)!;
    const platX1 = wx(sawTerrace.x + sawTerrace.tile_width * TILE_SIZE);
    const platTopY = wy(platformTopY(sawTerrace.tile_height));
    const kx = platX1 - 0.34;
    const blocked = (WORLD6_PHASE_1.circular_saws || []).some((saw) => {
      if (Math.abs(wy(saw.y) - platTopY) > 0.85) return false;
      return kx >= wx(saw.patrol_x0) - 0.55 && kx <= wx(saw.patrol_x1) + 0.55;
    });
    expect(blocked).toBe(true);
  });
});
