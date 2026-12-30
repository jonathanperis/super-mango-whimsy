import { describe, expect, test } from 'bun:test';
import fs from 'node:fs';
import path from 'node:path';
import { computeClearRank, type ClearRank } from '../src/web-blood/rank';

function referenceHudRank(
  allCoins: boolean,
  noDamage: boolean,
  underPar: boolean,
  wonderCoinsEarned: number,
  hasWonderSeed: boolean,
): ClearRank {
  const masteryStars = (allCoins ? 1 : 0) + (noDamage ? 1 : 0) + (underPar ? 1 : 0);
  const whimsyPts = Math.max(0, Math.min(3, wonderCoinsEarned)) + (hasWonderSeed ? 1 : 0);
  const totalPts = masteryStars + whimsyPts;
  if (totalPts >= 6 || (masteryStars === 3 && wonderCoinsEarned >= 2)) return 'S';
  if (totalPts >= 4) return 'A';
  if (totalPts >= 2) return 'B';
  return 'C';
}

describe('Blood stage-clear rank 1:1 parity', () => {
  test('computeClearRank matches src/ui/hud.ts across all 64 flag combinations', () => {
    let checked = 0;
    for (const allCoins of [false, true]) {
      for (const noDamage of [false, true]) {
        for (const underPar of [false, true]) {
          for (const wonderCoins of [0, 1, 2, 3]) {
            for (const hasSeed of [false, true]) {
              const expected = referenceHudRank(allCoins, noDamage, underPar, wonderCoins, hasSeed);
              expect(computeClearRank(allCoins, noDamage, underPar, wonderCoins, 3, hasSeed)).toBe(expected);
              expect(computeClearRank(allCoins, noDamage, underPar, wonderCoins, 0, hasSeed)).toBe(expected);
              checked += 1;
            }
          }
        }
      }
    }
    expect(checked).toBe(64);
  });

  test('desktop host.blood and web main.blood use wonder_seed_collected and exact S-rank rule', () => {
    const root = path.resolve(import.meta.dir, '..');
    const hostSrc = fs.readFileSync(path.join(root, 'blood/pkg/mango_runtime/host.blood'), 'utf8');
    const coreSrc = fs.readFileSync(path.join(root, 'blood/pkg/mango_studio_core/lib.blood'), 'utf8');
    const webSrc = fs.readFileSync(path.join(root, 'blood/apps/mango_web/main.blood'), 'utf8');

    expect(hostSrc).toContain('has_wonder_seed: rep.wonder_seed_collected');
    expect(hostSrc).not.toContain('has_wonder_seed: fw.wonder_active');
    expect(hostSrc).toContain('mango_studio_core.compute_stage_clear_rank(');
    expect(coreSrc).toContain('tot >= 6u32 || (m_stars == 3u32 && wonder_coins >= 2u32)');

    expect(webSrc).toContain('has_wonder_seed: sess.fw.wonder_seed_collected');
    expect(webSrc).toContain('(m_stars + w_pts) >= 6u32 || (m_stars == 3u32 && rep.wonder_coins_collected >= 2u32)');
  });
});
