/**
 * Pure sequential Course Pack runner state machine shared by In-Studio Full-Screen
 * Play Mode (local Course Packs & Steam Workshop packs).
 */
import { cloneLevelData } from './catalog';
import type { CoursePack } from '../level/packCodec';
import type { LevelData } from '../level/types';

export type PackRunnerStatus = 'idle' | 'playing' | 'stage_clear' | 'pack_clear' | 'game_over';

export interface PackRunnerSnapshot {
  status: PackRunnerStatus;
  packId: string;
  packName: string;
  stageIndex: number;
  totalStages: number;
  stageName: string;
  livesRemaining: number;
  score: number;
  nextExtraLifeAt: number;
  totalTimeSec: number;
  totalCoins: number;
  lastStageTimeSec: number;
  lastStageCoins: number;
  gotExtraLife: boolean;
}

/** Deterministic verification signature for a Course Pack's playable stage layout. */
export function computePackVerifySignature(pack: CoursePack): string {
  const payload = JSON.stringify({
    stages: (pack.stages || []).map((s) => ({
      id: s.id,
      biome: s.biome,
      clear_condition: s.clear_condition,
      screen_count: s.screen_count,
      floor_gaps: s.floor_gaps,
      platforms: s.platforms,
      float_platforms: s.float_platforms,
      bridges: s.bridges,
      rails: s.rails,
      coins: s.coins,
      keys: s.keys,
      p_switches: s.p_switches,
      wonder_coins: s.wonder_coins,
      spiders: s.spiders,
      jumping_spiders: s.jumping_spiders,
      birds: s.birds,
      faster_birds: s.faster_birds,
      fish: s.fish,
      faster_fish: s.faster_fish,
      spike_rows: s.spike_rows,
      spike_platforms: s.spike_platforms,
      spike_blocks: s.spike_blocks,
      circular_saws: s.circular_saws,
      axe_traps: s.axe_traps,
      player_start_x: s.player_start_x,
      player_start_y: s.player_start_y,
      last_star: s.last_star,
    })),
  });
  let h = 2166136261;
  for (let i = 0; i < payload.length; i++) {
    h ^= payload.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return `pv1_${(h >>> 0).toString(16)}`;
}

export class CoursePackRunner {
  private _pack: CoursePack | null = null;
  private _stageIndex = 0;
  private _lives = 3;
  private _score = 0;
  private _scorePerLife = 1000;
  private _nextExtraLifeAt = 1000;
  private _totalTimeSec = 0;
  private _totalCoins = 0;
  private _lastStageTimeSec = 0;
  private _lastStageCoins = 0;
  private _gotExtraLife = false;
  private _status: PackRunnerStatus = 'idle';

  start(pack: CoursePack): PackRunnerSnapshot {
    this._pack = {
      ...pack,
      stages: pack.stages.map((s) => cloneLevelData(s)),
    };
    this._stageIndex = 0;
    this._lives = Math.max(1, Math.min(99, Math.round(pack.sharedLives ?? 3)));
    this._scorePerLife = Math.max(100, Math.min(50000, Math.round(pack.scorePerLife ?? 1000)));
    this._score = 0;
    this._nextExtraLifeAt = this._scorePerLife;
    this._totalTimeSec = 0;
    this._totalCoins = 0;
    this._lastStageTimeSec = 0;
    this._lastStageCoins = 0;
    this._gotExtraLife = false;
    this._status = 'playing';
    return this.getSnapshot()!;
  }

  isActive(): boolean {
    return this._pack !== null && this._status !== 'idle';
  }

  getPack(): CoursePack | null {
    return this._pack;
  }

  getCurrentStage(): LevelData | null {
    if (!this._pack) return null;
    const st = this._pack.stages[this._stageIndex];
    return st ? cloneLevelData(st) : null;
  }

  onStageCleared(
    timeSec: number,
    coinsCollected: number,
  ): { done: boolean; nextStage: LevelData | null; snapshot: PackRunnerSnapshot } {
    if (!this._pack || this._status !== 'playing') {
      throw new Error('CoursePackRunner is not actively playing.');
    }
    const safeTime = Math.max(0, Number.isFinite(timeSec) ? timeSec : 0);
    const safeCoins = Math.max(0, Math.round(Number.isFinite(coinsCollected) ? coinsCollected : 0));
    this._lastStageTimeSec = safeTime;
    this._lastStageCoins = safeCoins;
    this._totalTimeSec += safeTime;
    this._totalCoins += safeCoins;
    this._score += safeCoins * 100 + 500;
    this._gotExtraLife = false;
    while (this._score >= this._nextExtraLifeAt) {
      this._lives = Math.min(99, this._lives + 1);
      this._nextExtraLifeAt += this._scorePerLife;
      this._gotExtraLife = true;
    }

    const hasNext = this._stageIndex + 1 < this._pack.stages.length;
    if (hasNext) {
      this._status = 'stage_clear';
      return {
        done: false,
        nextStage: cloneLevelData(this._pack.stages[this._stageIndex + 1]),
        snapshot: this.getSnapshot()!,
      };
    }

    this._status = 'pack_clear';
    return {
      done: true,
      nextStage: null,
      snapshot: this.getSnapshot()!,
    };
  }

  advanceToNextStage(): LevelData | null {
    if (!this._pack || this._status !== 'stage_clear') return null;
    if (this._stageIndex + 1 >= this._pack.stages.length) {
      this._status = 'pack_clear';
      return null;
    }
    this._stageIndex += 1;
    this._gotExtraLife = false;
    this._status = 'playing';
    return this.getCurrentStage();
  }

  onPlayerDeath(): { gameOver: boolean; livesRemaining: number; snapshot: PackRunnerSnapshot } {
    if (!this._pack || this._status !== 'playing') {
      return {
        gameOver: false,
        livesRemaining: this._lives,
        snapshot: this.getSnapshot() ?? {
          status: 'idle',
          packId: '',
          packName: '',
          stageIndex: 0,
          totalStages: 0,
          stageName: '',
          livesRemaining: this._lives,
          score: this._score,
          nextExtraLifeAt: this._nextExtraLifeAt,
          totalTimeSec: this._totalTimeSec,
          totalCoins: this._totalCoins,
          lastStageTimeSec: 0,
          lastStageCoins: 0,
          gotExtraLife: false,
        },
      };
    }
    this._lives = Math.max(0, this._lives - 1);
    const gameOver = this._lives <= 0;
    if (gameOver) {
      this._status = 'game_over';
    }
    return {
      gameOver,
      livesRemaining: this._lives,
      snapshot: this.getSnapshot()!,
    };
  }

  stop(): void {
    this._pack = null;
    this._stageIndex = 0;
    this._status = 'idle';
    this._gotExtraLife = false;
  }

  getSnapshot(): PackRunnerSnapshot | null {
    if (!this._pack || this._status === 'idle') return null;
    const stage = this._pack.stages[this._stageIndex];
    return {
      status: this._status,
      packId: this._pack.id,
      packName: this._pack.name,
      stageIndex: this._stageIndex,
      totalStages: this._pack.stages.length,
      stageName: stage?.name || `Stage ${this._stageIndex + 1}`,
      livesRemaining: this._lives,
      score: this._score,
      nextExtraLifeAt: this._nextExtraLifeAt,
      totalTimeSec: this._totalTimeSec,
      totalCoins: this._totalCoins,
      lastStageTimeSec: this._lastStageTimeSec,
      lastStageCoins: this._lastStageCoins,
      gotExtraLife: this._gotExtraLife,
    };
  }
}
