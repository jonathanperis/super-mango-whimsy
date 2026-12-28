export type ClearRank = 'S' | 'A' | 'B' | 'C';

/**
 * Pure 1:1 stage-clear rank calculation matching `src/ui/hud.ts`.
 */
export function computeClearRank(
  allCoins: boolean,
  noDamage: boolean,
  underPar: boolean,
  wonderCoins: number,
  _wonderTotal: number,
  hasSeed: boolean,
): ClearRank {
  const masteryStars = (allCoins ? 1 : 0) + (noDamage ? 1 : 0) + (underPar ? 1 : 0);
  const whimsyPts = Math.max(0, Math.min(3, wonderCoins)) + (hasSeed ? 1 : 0);
  const totalPts = masteryStars + whimsyPts;
  if (totalPts >= 6 || (masteryStars === 3 && wonderCoins >= 2)) return 'S';
  if (totalPts >= 4) return 'A';
  if (totalPts >= 2) return 'B';
  return 'C';
}
