/**
 * Pure Endless Workshop Challenge Mode runner & stage pool loader.
 *
 * Pulls shuffled Trending + Subscribed single-stage Workshop entries via `PlatformBridge`,
 * cleanly falling back offline to all 35 official campaign stages (`ALL_CAMPAIGN_STAGES`).
 * Persists best streak & high score through `smw_endless_stats_v1` (Steam Cloud on desktop).
 */
import { ALL_CAMPAIGN_STAGES } from '../level/worlds';
import type { LevelData } from '../level/types';
import { getPlatformBridge, type PlatformBridge, type SteamWorkshopItemSummary } from '../platform/bridge';
import { cloneLevelData } from './catalog';
import { parseWorkshopContent } from './workshop';

export const ENDLESS_STATS_STORAGE_KEY = 'smw_endless_stats_v1';
export const ENDLESS_INITIAL_LIVES = 5;
export const ENDLESS_SCORE_PER_LIFE = 1500;
const MAX_ONLINE_WORKSHOP_STAGES = 12;

export interface EndlessStatsRecord {
  bestStreak: number;
  highScore: number;
  totalClears: number;
  runsPlayed: number;
}

export interface EndlessStageEntry {
  id: string;
  title: string;
  authorName: string;
  biome: string;
  source: 'workshop' | 'official';
  workshopFileId?: string;
  level: LevelData;
}

export type EndlessRunStatus = 'idle' | 'playing' | 'stage_clear' | 'game_over';

export interface EndlessRunSnapshot {
  status: EndlessRunStatus;
  stageId: string;
  stageTitle: string;
  authorName: string;
  biome: string;
  source: 'workshop' | 'official';
  workshopFileId?: string;
  streak: number;
  bestStreak: number;
  livesRemaining: number;
  score: number;
  highScore: number;
  lastStageTimeSec: number;
  lastStageCoins: number;
  gotExtraLife: boolean;
  upvotedCurrent: boolean;
  poolSize: number;
}

function defaultEndlessStats(): EndlessStatsRecord {
  return {
    bestStreak: 0,
    highScore: 0,
    totalClears: 0,
    runsPlayed: 0,
  };
}

export function loadEndlessStats(bridge: Pick<PlatformBridge, 'readStorageSync'> = getPlatformBridge()): EndlessStatsRecord {
  const base = defaultEndlessStats();
  try {
    const raw = bridge.readStorageSync(ENDLESS_STATS_STORAGE_KEY);
    if (!raw) return base;
    const parsed = JSON.parse(raw) as Partial<EndlessStatsRecord>;
    base.bestStreak = Number.isFinite(parsed.bestStreak) ? Math.max(0, Math.floor(Number(parsed.bestStreak))) : 0;
    base.highScore = Number.isFinite(parsed.highScore) ? Math.max(0, Math.floor(Number(parsed.highScore))) : 0;
    base.totalClears = Number.isFinite(parsed.totalClears) ? Math.max(0, Math.floor(Number(parsed.totalClears))) : 0;
    base.runsPlayed = Number.isFinite(parsed.runsPlayed) ? Math.max(0, Math.floor(Number(parsed.runsPlayed))) : 0;
  } catch {
    // Ignore corrupt persisted endless stats
  }
  return base;
}

export function saveEndlessStats(
  stats: EndlessStatsRecord,
  bridge: Pick<PlatformBridge, 'writeStorageSync'> = getPlatformBridge(),
): void {
  try {
    bridge.writeStorageSync(ENDLESS_STATS_STORAGE_KEY, JSON.stringify(stats));
  } catch {
    // Non-fatal storage error
  }
}

export function shuffleItems<T>(items: readonly T[], rng: () => number = Math.random): T[] {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(Math.max(0, Math.min(0.999999, rng())) * (i + 1));
    const tmp = out[i];
    out[i] = out[j];
    out[j] = tmp;
  }
  return out;
}

function buildOfficialFallbackPool(rng: () => number): EndlessStageEntry[] {
  return shuffleItems(
    ALL_CAMPAIGN_STAGES.map((st) => ({
      id: st.id,
      title: st.name || st.phaseCode || st.id,
      authorName: 'Super Mango Whimsy',
      biome: st.biome || 'sunpetal_meadow',
      source: 'official' as const,
      level: cloneLevelData(st),
    })),
    rng,
  );
}

/**
 * Load Endless Workshop pool: merges Trending + Subscribed single stages from Steam Workshop,
 * then appends shuffled official campaign stages so runs never run dry offline or online.
 */
export async function loadEndlessStagePool(
  bridge: Pick<
    PlatformBridge,
    'queryWorkshopItems' | 'listSubscribedWorkshopItems' | 'loadWorkshopItemContent'
  > = getPlatformBridge(),
  rng: () => number = Math.random,
): Promise<EndlessStageEntry[]> {
  const workshopEntries: EndlessStageEntry[] = [];
  const seenIds = new Set<string>();
  const candidates: SteamWorkshopItemSummary[] = [];

  try {
    const [trendingRes, subRes] = await Promise.allSettled([
      bridge.queryWorkshopItems({ sort: 'trending', kind: 'stage', page: 1, pageSize: 16 }),
      bridge.listSubscribedWorkshopItems(),
    ]);
    if (trendingRes.status === 'fulfilled' && Array.isArray(trendingRes.value)) {
      candidates.push(...trendingRes.value);
    }
    if (subRes.status === 'fulfilled' && Array.isArray(subRes.value)) {
      candidates.push(...subRes.value);
    }
  } catch {
    // Fall through to official stages cleanly
  }

  for (const item of shuffleItems(candidates, rng)) {
    if (workshopEntries.length >= MAX_ONLINE_WORKSHOP_STAGES) break;
    const fileId = typeof item?.publishedFileId === 'string' ? item.publishedFileId.trim() : '';
    if (!fileId || seenIds.has(fileId)) continue;
    seenIds.add(fileId);
    try {
      const raw = await bridge.loadWorkshopItemContent(fileId);
      if (!raw) continue;
      const parsed = parseWorkshopContent(raw);
      if (parsed.kind !== 'stage') continue;
      workshopEntries.push({
        id: `ws_${fileId}`,
        title: (item.title || parsed.level.name || 'Workshop Stage').trim(),
        authorName: (item.authorName || parsed.level.creatorName || 'Community Creator').trim(),
        biome: parsed.level.biome || 'sunpetal_meadow',
        source: 'workshop',
        workshopFileId: fileId,
        level: cloneLevelData(parsed.level),
      });
    } catch {
      // Skip malformed or unavailable Workshop items
    }
  }

  const official = buildOfficialFallbackPool(rng);
  return [...workshopEntries, ...official];
}

export class EndlessWorkshopRunner {
  private _pool: EndlessStageEntry[] = [];
  private _index = 0;
  private _lives = ENDLESS_INITIAL_LIVES;
  private _streak = 0;
  private _score = 0;
  private _nextExtraLifeAt = ENDLESS_SCORE_PER_LIFE;
  private _lastStageTimeSec = 0;
  private _lastStageCoins = 0;
  private _gotExtraLife = false;
  private _upvotedIds = new Set<string>();
  private _stats: EndlessStatsRecord = defaultEndlessStats();
  private _status: EndlessRunStatus = 'idle';
  private _rng: () => number = Math.random;
  private _storageBridge: Pick<PlatformBridge, 'readStorageSync' | 'writeStorageSync'>;

  constructor(storageBridge: Pick<PlatformBridge, 'readStorageSync' | 'writeStorageSync'> = getPlatformBridge()) {
    this._storageBridge = storageBridge;
  }

  start(pool: readonly EndlessStageEntry[], rng: () => number = Math.random): EndlessRunSnapshot {
    this._rng = rng;
    this._pool = pool.length > 0
      ? pool.map((e) => ({ ...e, level: cloneLevelData(e.level) }))
      : buildOfficialFallbackPool(rng);
    this._index = 0;
    this._lives = ENDLESS_INITIAL_LIVES;
    this._streak = 0;
    this._score = 0;
    this._nextExtraLifeAt = ENDLESS_SCORE_PER_LIFE;
    this._lastStageTimeSec = 0;
    this._lastStageCoins = 0;
    this._gotExtraLife = false;
    this._upvotedIds.clear();
    this._stats = loadEndlessStats(this._storageBridge);
    this._stats.runsPlayed += 1;
    saveEndlessStats(this._stats, this._storageBridge);
    this._status = 'playing';
    return this.getSnapshot()!;
  }

  isActive(): boolean {
    return this._pool.length > 0 && this._status !== 'idle';
  }

  getCurrentEntry(): EndlessStageEntry | null {
    if (this._pool.length === 0 || this._status === 'idle') return null;
    const entry = this._pool[this._index % this._pool.length];
    return entry ? { ...entry, level: cloneLevelData(entry.level) } : null;
  }

  getCurrentStage(): LevelData | null {
    return this.getCurrentEntry()?.level ?? null;
  }

  onStageCleared(timeSec: number, coinsCollected: number): EndlessRunSnapshot {
    if (!this.isActive() || this._status !== 'playing') {
      throw new Error('EndlessWorkshopRunner is not actively playing.');
    }
    const safeTime = Math.max(0, Number.isFinite(timeSec) ? timeSec : 0);
    const safeCoins = Math.max(0, Math.round(Number.isFinite(coinsCollected) ? coinsCollected : 0));
    this._lastStageTimeSec = safeTime;
    this._lastStageCoins = safeCoins;
    this._streak += 1;
    this._score += safeCoins * 100 + 500 + this._streak * 150;
    this._gotExtraLife = false;
    while (this._score >= this._nextExtraLifeAt) {
      this._lives = Math.min(99, this._lives + 1);
      this._nextExtraLifeAt += ENDLESS_SCORE_PER_LIFE;
      this._gotExtraLife = true;
    }
    this._stats.totalClears += 1;
    if (this._streak > this._stats.bestStreak) this._stats.bestStreak = this._streak;
    if (this._score > this._stats.highScore) this._stats.highScore = this._score;
    saveEndlessStats(this._stats, this._storageBridge);
    this._status = 'stage_clear';
    return this.getSnapshot()!;
  }

  advanceToNextStage(): EndlessStageEntry | null {
    if (!this.isActive() || this._status !== 'stage_clear') return null;
    this._index += 1;
    if (this._index >= this._pool.length) {
      this._pool = shuffleItems(this._pool, this._rng);
      this._index = 0;
    }
    this._gotExtraLife = false;
    this._status = 'playing';
    return this.getCurrentEntry();
  }

  onPlayerDeath(): { gameOver: boolean; livesRemaining: number; snapshot: EndlessRunSnapshot } {
    if (!this.isActive() || this._status !== 'playing') {
      return {
        gameOver: false,
        livesRemaining: this._lives,
        snapshot: this.getSnapshot() ?? {
          status: 'idle',
          stageId: '',
          stageTitle: '',
          authorName: '',
          biome: 'sunpetal_meadow',
          source: 'official',
          streak: this._streak,
          bestStreak: this._stats.bestStreak,
          livesRemaining: this._lives,
          score: this._score,
          highScore: this._stats.highScore,
          lastStageTimeSec: 0,
          lastStageCoins: 0,
          gotExtraLife: false,
          upvotedCurrent: false,
          poolSize: 0,
        },
      };
    }
    this._lives = Math.max(0, this._lives - 1);
    const gameOver = this._lives <= 0;
    if (gameOver) {
      this._status = 'game_over';
      if (this._score > this._stats.highScore) this._stats.highScore = this._score;
      if (this._streak > this._stats.bestStreak) this._stats.bestStreak = this._streak;
      saveEndlessStats(this._stats, this._storageBridge);
    }
    return {
      gameOver,
      livesRemaining: this._lives,
      snapshot: this.getSnapshot()!,
    };
  }

  markCurrentUpvoted(): EndlessRunSnapshot | null {
    const entry = this._pool[this._index % Math.max(1, this._pool.length)];
    if (entry) this._upvotedIds.add(entry.id);
    return this.getSnapshot();
  }

  stop(): void {
    this._pool = [];
    this._index = 0;
    this._status = 'idle';
    this._gotExtraLife = false;
  }

  getSnapshot(): EndlessRunSnapshot | null {
    if (!this.isActive()) return null;
    const entry = this._pool[this._index % this._pool.length];
    return {
      status: this._status,
      stageId: entry.id,
      stageTitle: entry.title,
      authorName: entry.authorName,
      biome: entry.biome,
      source: entry.source,
      workshopFileId: entry.workshopFileId,
      streak: this._streak,
      bestStreak: this._stats.bestStreak,
      livesRemaining: this._lives,
      score: this._score,
      highScore: this._stats.highScore,
      lastStageTimeSec: this._lastStageTimeSec,
      lastStageCoins: this._lastStageCoins,
      gotExtraLife: this._gotExtraLife,
      upvotedCurrent: this._upvotedIds.has(entry.id),
      poolSize: this._pool.length,
    };
  }
}
