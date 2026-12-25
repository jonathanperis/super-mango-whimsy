/**
 * Engine-agnostic Multi-Checkpoint Clear-Check Seal tracker for Studio.
 *
 * Computes a deterministic structural digest over gameplay-affecting LevelData
 * fields (ignoring display-only metadata like name, description, creatorName,
 * and creatorSeal) and requires beating Start -> Goal plus every Checkpoint -> Goal
 * before sealing a stage for publishing.
 */
import { FLOOR_Y } from '../level/coordinates';
import type { LevelData } from '../level/types';

export interface ClearCheckSegment {
  id: string;
  kind: 'start' | 'checkpoint';
  checkpointIndex?: number;
  label: string;
  spawnPos: { x: number; y: number } | null;
  cleared: boolean;
  bestTimeSec?: number;
}

export interface ClearCheckStatus {
  digest: string;
  isVerified: boolean;
  clearedCount: number;
  totalCount: number;
  segments: ClearCheckSegment[];
  nextPending: ClearCheckSegment | null;
  activeSegmentId: string | null;
}

export interface ClearCheckRecordResult {
  counted: boolean;
  allCleared: boolean;
  segmentLabel: string | null;
  clearedCount: number;
  totalCount: number;
  nextPending: ClearCheckSegment | null;
}

const CHECKPOINT_MATCH_RADIUS_PX = 28;

function canonicalSerialize(value: unknown): string {
  if (value === null || value === undefined) return 'null';
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) return 'null';
    return Object.is(value, -0) ? '0' : String(Math.round(value * 1000) / 1000);
  }
  if (typeof value === 'boolean') return value ? 'true' : 'false';
  if (typeof value === 'string') return JSON.stringify(value);
  if (Array.isArray(value)) {
    return `[${value.map((item) => canonicalSerialize(item)).join(',')}]`;
  }
  if (typeof value === 'object') {
    const rec = value as Record<string, unknown>;
    const keys = Object.keys(rec)
      .filter((k) => rec[k] !== undefined)
      .sort();
    return `{${keys.map((k) => `${JSON.stringify(k)}:${canonicalSerialize(rec[k])}`).join(',')}}`;
  }
  return 'null';
}

function fnv1aPairHex(input: string): string {
  let h1 = 0x811c9dc5;
  let h2 = 0x050c5d1f;
  for (let i = 0; i < input.length; i++) {
    const c = input.charCodeAt(i);
    h1 ^= c;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= c ^ (i & 0xff);
    h2 = Math.imul(h2, 0x01000193);
  }
  return (h1 >>> 0).toString(16).padStart(8, '0') + (h2 >>> 0).toString(16).padStart(8, '0');
}

/**
 * Deterministic structural digest over all gameplay-affecting fields of a stage.
 * Changes to title, description, creatorName, or creatorSeal do NOT invalidate the seal.
 */
export function computeClearCheckDigest(level: LevelData): string {
  const gameplaySlice: Record<string, unknown> = {
    screen_count: level.screen_count,
    biome: level.biome ?? 'sunpetal_meadow',
    player_start_x: level.player_start_x,
    player_start_y: level.player_start_y,
    last_star: level.last_star ?? null,
    floor_gaps: level.floor_gaps ?? [],
    platforms: level.platforms ?? [],
    float_platforms: level.float_platforms ?? [],
    bridges: level.bridges ?? [],
    rails: level.rails ?? [],
    tracks: level.tracks ?? [],
    bouncepads_small: level.bouncepads_small ?? [],
    bouncepads_medium: level.bouncepads_medium ?? [],
    bouncepads_high: level.bouncepads_high ?? [],
    vines: level.vines ?? [],
    ladders: level.ladders ?? [],
    ropes: level.ropes ?? [],
    coins: level.coins ?? [],
    star_yellows: level.star_yellows ?? [],
    star_greens: level.star_greens ?? [],
    star_reds: level.star_reds ?? [],
    wonder_coins: level.wonder_coins ?? [],
    wonder_buds: level.wonder_buds ?? [],
    wonder_flower: level.wonder_flower ?? null,
    wonder_seed: level.wonder_seed ?? null,
    secret_stashes: level.secret_stashes ?? [],
    spiders: level.spiders ?? [],
    jumping_spiders: level.jumping_spiders ?? [],
    birds: level.birds ?? [],
    faster_birds: level.faster_birds ?? [],
    fish: level.fish ?? [],
    faster_fish: level.faster_fish ?? [],
    axe_traps: level.axe_traps ?? [],
    circular_saws: level.circular_saws ?? [],
    spike_rows: level.spike_rows ?? [],
    spike_platforms: level.spike_platforms ?? [],
    spike_blocks: level.spike_blocks ?? [],
    blue_flames: level.blue_flames ?? [],
    fire_flames: level.fire_flames ?? [],
    keys: level.keys ?? [],
    p_switches: level.p_switches ?? [],
    sensors: level.sensors ?? [],
    wires: level.wires ?? [],
    zones: level.zones ?? [],
    checkpoints: level.checkpoints ?? [],
    clear_condition: level.clear_condition ?? 'reach_goal',
    par_time: level.par_time ?? 60,
    initial_hearts: level.initial_hearts ?? 3,
    initial_lives: level.initial_lives ?? 3,
    physics: level.physics ?? null,
  };
  return fnv1aPairHex(canonicalSerialize(gameplaySlice));
}

function buildSegmentsForLevel(level: LevelData, preverified: boolean): ClearCheckSegment[] {
  const segs: ClearCheckSegment[] = [
    {
      id: 'start',
      kind: 'start',
      label: 'Start -> Goal',
      spawnPos: null,
      cleared: preverified,
    },
  ];
  const checkpoints = Array.isArray(level.checkpoints) ? level.checkpoints : [];
  for (let i = 0; i < checkpoints.length; i++) {
    const cp = checkpoints[i];
    if (!cp || !Number.isFinite(cp.x)) continue;
    const cpY = Number.isFinite(cp.y) ? Number(cp.y) : FLOOR_Y;
    segs.push({
      id: `cp-${i}`,
      kind: 'checkpoint',
      checkpointIndex: i,
      label: `CP #${i + 1} -> Goal`,
      spawnPos: { x: Math.round(cp.x), y: Math.round(cpY) },
      cleared: preverified,
    });
  }
  return segs;
}

export class ClearCheckTracker {
  private _digest = '';
  private _segments: ClearCheckSegment[] = [];
  private _activeSegmentId: string | null = null;

  constructor(initialLevel: LevelData, preverified = false) {
    this._digest = computeClearCheckDigest(initialLevel);
    this._segments = buildSegmentsForLevel(initialLevel, preverified);
  }

  /**
   * Synchronize tracker against `level`.
   * Returns `true` if the structural digest changed and prior clears were invalidated.
   */
  syncLevel(level: LevelData, opts?: { preverified?: boolean; forceReset?: boolean }): boolean {
    const nextDigest = computeClearCheckDigest(level);
    const digestChanged = nextDigest !== this._digest;
    if (!digestChanged && !opts?.forceReset && opts?.preverified === undefined) {
      return false;
    }
    this._digest = nextDigest;
    this._activeSegmentId = null;
    this._segments = buildSegmentsForLevel(level, Boolean(opts?.preverified));
    return digestChanged;
  }

  beginAttempt(
    spawnPos: { x: number; y: number } | null,
    explicitSegmentId?: string,
  ): string | null {
    this._activeSegmentId = null;
    if (explicitSegmentId) {
      const seg = this._segments.find((s) => s.id === explicitSegmentId);
      if (seg) {
        this._activeSegmentId = seg.id;
        return seg.id;
      }
    }
    if (spawnPos === null) {
      this._activeSegmentId = 'start';
      return 'start';
    }
    let bestId: string | null = null;
    let bestDist = CHECKPOINT_MATCH_RADIUS_PX;
    for (const seg of this._segments) {
      if (seg.kind !== 'checkpoint' || !seg.spawnPos) continue;
      const d = Math.hypot(spawnPos.x - seg.spawnPos.x, spawnPos.y - seg.spawnPos.y);
      if (d <= bestDist) {
        bestDist = d;
        bestId = seg.id;
      }
    }
    this._activeSegmentId = bestId;
    return bestId;
  }

  endAttempt(): void {
    this._activeSegmentId = null;
  }

  recordClear(timeSec: number): ClearCheckRecordResult {
    const segId = this._activeSegmentId;
    this._activeSegmentId = null;
    const seg = segId ? this._segments.find((s) => s.id === segId) : undefined;
    let counted = false;
    if (seg) {
      counted = true;
      seg.cleared = true;
      if (Number.isFinite(timeSec) && timeSec >= 0) {
        seg.bestTimeSec =
          seg.bestTimeSec === undefined ? timeSec : Math.min(seg.bestTimeSec, timeSec);
      }
    }
    const status = this.getStatus();
    return {
      counted,
      allCleared: status.isVerified,
      segmentLabel: seg?.label ?? null,
      clearedCount: status.clearedCount,
      totalCount: status.totalCount,
      nextPending: status.nextPending,
    };
  }

  getSegmentSpawn(segmentId: string): { x: number; y: number } | null {
    const seg = this._segments.find((s) => s.id === segmentId);
    if (!seg || !seg.spawnPos) return null;
    return { x: seg.spawnPos.x, y: seg.spawnPos.y };
  }

  isVerified(): boolean {
    return this._segments.length > 0 && this._segments.every((s) => s.cleared);
  }

  getStatus(): ClearCheckStatus {
    const segments = this._segments.map((s) => ({
      ...s,
      spawnPos: s.spawnPos ? { ...s.spawnPos } : null,
    }));
    const clearedCount = segments.filter((s) => s.cleared).length;
    const totalCount = segments.length;
    const nextPending = segments.find((s) => !s.cleared) ?? null;
    return {
      digest: this._digest,
      isVerified: totalCount > 0 && clearedCount === totalCount,
      clearedCount,
      totalCount,
      segments,
      nextPending,
      activeSegmentId: this._activeSegmentId,
    };
  }
}
