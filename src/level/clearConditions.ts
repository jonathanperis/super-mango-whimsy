/**
 * Shared pure clear-condition evaluator used consistently by both the main game
 * (`src/main.ts`) and Studio 3D Playtest (`src/editor/viewport3d.ts`).
 */
import type { ClearConditionKind, LevelData } from './types';

export const VALID_CLEAR_CONDITIONS: readonly ClearConditionKind[] = [
  'reach_goal',
  'all_wonder_coins',
  'no_damage',
  'speedrun_par',
  'clear_all_enemies',
];

export const CLEAR_CONDITION_META: Record<
  ClearConditionKind,
  { label: string; shortLabel: string; hint: string }
> = {
  reach_goal: {
    label: 'Reach Goal Star',
    shortLabel: 'Reach Goal',
    hint: 'Touch the Goal Star to clear the stage.',
  },
  all_wonder_coins: {
    label: 'Collect All Wonder Coins',
    shortLabel: 'All Wonder Coins',
    hint: 'Gather every Wonder Coin before touching the Goal Star.',
  },
  no_damage: {
    label: 'No-Damage Clear',
    shortLabel: 'No Damage',
    hint: 'Reach the Goal Star without taking a single hit.',
  },
  speedrun_par: {
    label: 'Beat Par Time',
    shortLabel: 'Beat Par',
    hint: 'Touch the Goal Star before the par timer expires.',
  },
  clear_all_enemies: {
    label: 'Defeat All Enemies',
    shortLabel: 'Clear Enemies',
    hint: 'Stomp or defeat every enemy before reaching the Goal Star.',
  },
};

export interface ClearConditionRunState {
  keysCollected: number;
  totalKeys: number;
  wonderCoinsCollected: number;
  totalWonderCoins: number;
  damageTaken: number;
  elapsedSec: number;
  enemiesRemaining: number;
}

export interface ClearConditionCheckResult {
  allowed: boolean;
  condition: ClearConditionKind;
  reason?: string;
}

export function normalizeClearCondition(val: unknown): ClearConditionKind {
  if (typeof val === 'string') {
    const clean = val.trim() as ClearConditionKind;
    if ((VALID_CLEAR_CONDITIONS as readonly string[]).includes(clean)) {
      return clean;
    }
  }
  return 'reach_goal';
}

export function evaluateClearCondition(
  level: LevelData,
  state: ClearConditionRunState,
): ClearConditionCheckResult {
  const condition = normalizeClearCondition(level.clear_condition);

  if (state.totalKeys > 0 && state.keysCollected < state.totalKeys) {
    const left = state.totalKeys - state.keysCollected;
    return {
      allowed: false,
      condition,
      reason: `Find ${left} more Key${left === 1 ? '' : 's'} to unlock the Goal Star!`,
    };
  }

  switch (condition) {
    case 'all_wonder_coins':
      if (state.totalWonderCoins > 0 && state.wonderCoinsCollected < state.totalWonderCoins) {
        const left = state.totalWonderCoins - state.wonderCoinsCollected;
        return {
          allowed: false,
          condition,
          reason: `Collect ${left} more Wonder Coin${left === 1 ? '' : 's'}!`,
        };
      }
      return { allowed: true, condition };
    case 'no_damage':
      if (state.damageTaken > 0) {
        return {
          allowed: false,
          condition,
          reason: 'No-Damage condition failed — retry without taking hits!',
        };
      }
      return { allowed: true, condition };
    case 'speedrun_par': {
      const par = Number.isFinite(level.par_time) && level.par_time > 0 ? level.par_time : 60;
      if (!Number.isFinite(state.elapsedSec) || state.elapsedSec > par) {
        return {
          allowed: false,
          condition,
          reason: `Missed Par Time (${par}s) — go faster!`,
        };
      }
      return { allowed: true, condition };
    }
    case 'clear_all_enemies':
      if (state.enemiesRemaining > 0) {
        return {
          allowed: false,
          condition,
          reason: `Defeat ${state.enemiesRemaining} more enem${state.enemiesRemaining === 1 ? 'y' : 'ies'}!`,
        };
      }
      return { allowed: true, condition };
    case 'reach_goal':
    default:
      return { allowed: true, condition };
  }
}
