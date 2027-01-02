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
import { getPlatformBridge } from '../platform/bridge';

export const CLEARCHECK_STORAGE_KEY = 'smw_clearcheck_progress_v1';
const MAX_PERSISTED_DIGESTS = 64;

export interface PersistedClearCheckEntry {
  digest: string;
  clearedIds: string[];
  bestTimes: Record<string, number>;
  totalCount: number;
  verified: boolean;
  updatedAt: number;
}

interface PersistedClearCheckStore {
  version: 1;
  entries: Record<string, PersistedClearCheckEntry>;
}

function readPersistedStore(): PersistedClearCheckStore {
  try {
    const raw = getPlatformBridge().readStorageSync(CLEARCHECK_STORAGE_KEY);
    if (!raw) return { version: 1, entries: {} };
    const parsed = JSON.parse(raw) as Partial<PersistedClearCheckStore>;
    if (!parsed || parsed.version !== 1 || !parsed.entries || typeof parsed.entries !== 'object') {
      return { version: 1, entries: {} };
    }
    return { version: 1, entries: { ...parsed.entries } };
  } catch {
    return { version: 1, entries: {} };
  }
}

function writePersistedStore(store: PersistedClearCheckStore): void {
  try {
    const entries = Object.values(store.entries);
    if (entries.length > MAX_PERSISTED_DIGESTS) {
      entries.sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
      const trimmed: Record<string, PersistedClearCheckEntry> = {};
      for (let i = 0; i < MAX_PERSISTED_DIGESTS; i++) {
        trimmed[entries[i].digest] = entries[i];
      }
      store = { version: 1, entries: trimmed };
    }
    getPlatformBridge().writeStorageSync(CLEARCHECK_STORAGE_KEY, JSON.stringify(store));
  } catch {
    // Storage unavailable or quota exceeded — ignore safely
  }
}

export function loadPersistedClearCheck(digest: string): PersistedClearCheckEntry | null {
  if (!digest) return null;
  const store = readPersistedStore();
  const entry = store.entries[digest];
  if (!entry || entry.digest !== digest || !Array.isArray(entry.clearedIds)) return null;
  const bestTimes: Record<string, number> = {};
  if (entry.bestTimes && typeof entry.bestTimes === 'object') {
    for (const [k, v] of Object.entries(entry.bestTimes)) {
      if (typeof v === 'number' && Number.isFinite(v) && v >= 0) bestTimes[k] = v;
    }
  }
  return {
    digest: entry.digest,
    clearedIds: entry.clearedIds.filter((id): id is string => typeof id === 'string'),
    bestTimes,
    totalCount: Number.isFinite(entry.totalCount) ? Number(entry.totalCount) : 0,
    verified: Boolean(entry.verified),
    updatedAt: Number.isFinite(entry.updatedAt) ? Number(entry.updatedAt) : 0,
  };
}

export function savePersistedClearCheck(status: ClearCheckStatus): void {
  if (!status.digest) return;
  const clearedIds: string[] = [];
  const bestTimes: Record<string, number> = {};
  for (const seg of status.segments) {
    if (seg.cleared) clearedIds.push(seg.id);
    if (typeof seg.bestTimeSec === 'number' && Number.isFinite(seg.bestTimeSec) && seg.bestTimeSec >= 0) {
      bestTimes[seg.id] = seg.bestTimeSec;
    }
  }
  const store = readPersistedStore();
  store.entries[status.digest] = {
    digest: status.digest,
    clearedIds,
    bestTimes,
    totalCount: status.totalCount,
    verified: status.isVerified,
    updatedAt: Date.now(),
  };
  writePersistedStore(store);
}

export function isDigestPersistedVerified(level: LevelData): boolean {
  const digest = computeClearCheckDigest(level);
  const entry = loadPersistedClearCheck(digest);
  return Boolean(entry?.verified);
}

export function clearPersistedClearCheckForTest(): void {
  try {
    getPlatformBridge().removeStorageSync(CLEARCHECK_STORAGE_KEY);
  } catch {
    // ignore
  }
}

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

interface StreamFnvState {
  h1: number;
  h2: number;
  idx: number;
}

function feedChar(st: StreamFnvState, c: number): void {
  st.h1 = Math.imul(st.h1 ^ c, 0x01000193);
  st.h2 = Math.imul(st.h2 ^ (c ^ (st.idx & 0xff)), 0x01000193);
  st.idx += 1;
}

function feedStr(st: StreamFnvState, s: string): void {
  for (let i = 0; i < s.length; i += 1) {
    const c = s.charCodeAt(i);
    st.h1 = Math.imul(st.h1 ^ c, 0x01000193);
    st.h2 = Math.imul(st.h2 ^ (c ^ (st.idx & 0xff)), 0x01000193);
    st.idx += 1;
  }
}

function feedCanonical(st: StreamFnvState, value: unknown): void {
  if (value === null || value === undefined) {
    feedStr(st, 'null');
    return;
  }
  const t = typeof value;
  if (t === 'number') {
    const n = value as number;
    if (!Number.isFinite(n)) {
      feedStr(st, 'null');
    } else if (Object.is(n, -0)) {
      feedChar(st, 48); // '0'
    } else {
      feedStr(st, String(Math.round(n * 1000) / 1000));
    }
    return;
  }
  if (t === 'boolean') {
    feedStr(st, value ? 'true' : 'false');
    return;
  }
  if (t === 'string') {
    feedStr(st, JSON.stringify(value));
    return;
  }
  if (Array.isArray(value)) {
    feedChar(st, 91); // '['
    for (let i = 0; i < value.length; i += 1) {
      if (i > 0) feedChar(st, 44); // ','
      feedCanonical(st, value[i]);
    }
    feedChar(st, 93); // ']'
    return;
  }
  if (t === 'object') {
    const rec = value as Record<string, unknown>;
    const rawKeys = Object.keys(rec);
    const keys: string[] = [];
    for (let i = 0; i < rawKeys.length; i += 1) {
      const k = rawKeys[i];
      if (rec[k] !== undefined) keys.push(k);
    }
    keys.sort();
    feedChar(st, 123); // '{'
    for (let i = 0; i < keys.length; i += 1) {
      if (i > 0) feedChar(st, 44); // ','
      const k = keys[i];
      feedStr(st, JSON.stringify(k));
      feedChar(st, 58); // ':'
      feedCanonical(st, rec[k]);
    }
    feedChar(st, 125); // '}'
    return;
  }
  feedStr(st, 'null');
}

function fnv1aCanonicalHex(value: unknown): string {
  const st: StreamFnvState = { h1: 0x811c9dc5, h2: 0x050c5d1f, idx: 0 };
  feedCanonical(st, value);
  return (st.h1 >>> 0).toString(16).padStart(8, '0') + (st.h2 >>> 0).toString(16).padStart(8, '0');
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
    physics: (() => {
      const p = level.physics && typeof level.physics === 'object' ? (level.physics as Record<string, unknown>) : null;
      return {
        air_accel_run: p && p.air_accel_run !== undefined ? p.air_accel_run : -1,
        air_accel_walk: p && p.air_accel_walk !== undefined ? p.air_accel_walk : -1,
        air_friction: p && p.air_friction !== undefined ? p.air_friction : -1,
        cam_lookahead_max: p && p.cam_lookahead_max !== undefined ? p.cam_lookahead_max : -1,
        cam_lookahead_vx_factor: p && p.cam_lookahead_vx_factor !== undefined ? p.cam_lookahead_vx_factor : -1,
        ground_counter_accel: p && p.ground_counter_accel !== undefined ? p.ground_counter_accel : -1,
        ground_friction: p && p.ground_friction !== undefined ? p.ground_friction : -1,
        run_ground_accel: p && p.run_ground_accel !== undefined ? p.run_ground_accel : -1,
        run_max_speed: p && p.run_max_speed !== undefined ? p.run_max_speed : -1,
        walk_ground_accel: p && p.walk_ground_accel !== undefined ? p.walk_ground_accel : -1,
        walk_max_speed: p && p.walk_max_speed !== undefined ? p.walk_max_speed : -1,
      };
    })(),
  };
  return fnv1aCanonicalHex(gameplaySlice);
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

function hydrateSegmentsFromEntry(
  segments: ClearCheckSegment[],
  entry: PersistedClearCheckEntry | null,
): void {
  if (!entry) return;
  const clearedSet = new Set(entry.clearedIds);
  for (const seg of segments) {
    if (clearedSet.has(seg.id)) seg.cleared = true;
    const bt = entry.bestTimes[seg.id];
    if (typeof bt === 'number' && Number.isFinite(bt) && bt >= 0) {
      seg.bestTimeSec = bt;
    }
  }
}

export class ClearCheckTracker {
  private _digest = '';
  private _segments: ClearCheckSegment[] = [];
  private _activeSegmentId: string | null = null;
  private readonly _persist: boolean;

  constructor(initialLevel: LevelData, preverified = false, opts?: { persist?: boolean }) {
    this._persist = Boolean(opts?.persist);
    this._digest = computeClearCheckDigest(initialLevel);
    this._segments = buildSegmentsForLevel(initialLevel, preverified);
    if (this._persist && !preverified) {
      hydrateSegmentsFromEntry(this._segments, loadPersistedClearCheck(this._digest));
    }
  }

  /**
   * Synchronize tracker against `level`.
   * Returns `true` if the structural digest changed and prior clears were invalidated.
   */
  syncLevel(
    level: LevelData,
    opts?: { preverified?: boolean; forceReset?: boolean; ignorePersisted?: boolean },
  ): boolean {
    const nextDigest = computeClearCheckDigest(level);
    const digestChanged = nextDigest !== this._digest;
    if (opts?.preverified === true) {
      this._digest = nextDigest;
      this._activeSegmentId = null;
      this._segments = buildSegmentsForLevel(level, true);
      if (this._persist) savePersistedClearCheck(this.getStatus());
      return digestChanged;
    }
    if (!digestChanged && !opts?.forceReset && opts?.preverified === undefined) {
      return false;
    }
    this._digest = nextDigest;
    this._activeSegmentId = null;
    this._segments = buildSegmentsForLevel(level, false);
    if (this._persist && opts?.ignorePersisted !== true) {
      hydrateSegmentsFromEntry(this._segments, loadPersistedClearCheck(nextDigest));
    }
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
    if (counted && this._persist) {
      savePersistedClearCheck(status);
    }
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
