/**
 * Unified Steamworks Achievements, Stats, and Rich Presence tracker.
 *
 * Persists progress through `PlatformBridge` (`smw_steam_progress_v1`) so unlocks
 * and counters stay deduplicated across restarts and sync with Steam Cloud on desktop.
 */
import type { LevelData } from '../level/types';
import { getPlatformBridge } from './bridge';

export interface SteamAchievementDef {
  id: string;
  category: 'player' | 'creator';
  name: string;
  description: string;
}

export const STEAM_ACHIEVEMENTS: readonly SteamAchievementDef[] = [
  { id: 'ach_first_clear', category: 'player', name: 'First Star', description: 'Clear any stage and claim the Goal Star.' },
  { id: 'ach_s_rank', category: 'player', name: 'Clay Virtuoso', description: 'Earn an S-Rank on any stage.' },
  { id: 'ach_no_damage', category: 'player', name: 'Untouched', description: 'Clear a stage without taking damage.' },
  { id: 'ach_speedrun_par', category: 'player', name: 'Ahead of Par', description: 'Clear a stage at or under par time.' },
  { id: 'ach_all_wonder_coins', category: 'player', name: 'Coin Whisperer', description: 'Collect every Wonder Coin in a single stage.' },
  { id: 'ach_wonder_seed', category: 'player', name: 'Whimsy Harvester', description: 'Claim a Whimsy Wonder Seed.' },
  { id: 'ach_key_master', category: 'player', name: 'Key Master', description: 'Collect a Golden Key to unlock a Goal Star.' },
  { id: 'ach_pswitch_pro', category: 'player', name: 'Switcheroo', description: 'Activate a timed Blue Clay P-Switch.' },
  { id: 'ach_stomp_combo_25', category: 'player', name: 'Springy Boots', description: 'Stomp 25 enemies across your runs.' },
  { id: 'ach_seven_worlds', category: 'player', name: 'World Hopper', description: 'Clear at least one stage in all 7 Worlds.' },
  { id: 'ach_thirty_five_master', category: 'player', name: 'Grand Curator', description: 'Clear all 35 official reference stages.' },
  { id: 'ach_celestial_finale', category: 'player', name: 'Dreamspire Crown', description: 'Clear Stage 7-5: Celestial Grand Finale.' },
  { id: 'ach_first_save', category: 'creator', name: 'Blueprint Saved', description: 'Save a custom stage inside Level Studio.' },
  { id: 'ach_verified_creator', category: 'creator', name: 'Proof Positive', description: 'Clear-verify your own stage in Level Studio.' },
  { id: 'ach_workshop_publisher', category: 'creator', name: 'On the Workshop', description: 'Publish a stage to Steam Workshop.' },
  { id: 'ach_workshop_remixer', category: 'creator', name: 'Remix Artist', description: 'Remix a community stage from Steam Workshop.' },
  { id: 'ach_pack_architect', category: 'creator', name: 'Pack Architect', description: 'Save or publish a Course Pack with 5+ stages.' },
  { id: 'ach_grand_pack_20', category: 'creator', name: 'Anthology Builder', description: 'Save or publish a full 20-stage Course Pack.' },
  { id: 'ach_atmosphere_artist', category: 'creator', name: 'Mood Sculptor', description: 'Save a stage with custom atmosphere or strata overrides.' },
  { id: 'ach_trigger_engineer', category: 'creator', name: 'Locksmith', description: 'Save a stage featuring Keys or P-Switches.' },
] as const;

export const STEAM_STATS = [
  'stages_cleared',
  'stages_saved',
  'workshop_published',
  'coins_collected',
  'wonder_coins_collected',
  'enemies_stomped',
  'no_damage_clears',
  's_rank_clears',
  'keys_collected',
  'p_switches_triggered',
  'packs_created',
] as const;

export type SteamStatKey = (typeof STEAM_STATS)[number];

const STORAGE_KEY = 'smw_steam_progress_v1';

const BIOME_LABELS: Record<string, string> = {
  sunpetal_meadow: 'Sunpetal Meadow',
  canopy_glade: 'Canopy Glade',
  magma_basalt: 'Magma Basalt Depths',
  cloudspire_skyway: 'Cloudspire Skyway',
  obsidian_keep: 'Obsidian Keep',
  frostbite_glacier: 'Frostbite Glacier',
  starlight_whimsy: 'Starlight Dreamspire',
};

interface SteamProgressState {
  unlockedIds: string[];
  clearedOfficialStageIds: string[];
  clearedWorlds: number[];
  enemiesStomped: number;
  coinsCollected: number;
  wonderCoinsCollected: number;
  stagesCleared: number;
  stagesSaved: number;
  workshopPublished: number;
  packsCreated: number;
}

function defaultState(): SteamProgressState {
  return {
    unlockedIds: [],
    clearedOfficialStageIds: [],
    clearedWorlds: [],
    enemiesStomped: 0,
    coinsCollected: 0,
    wonderCoinsCollected: 0,
    stagesCleared: 0,
    stagesSaved: 0,
    workshopPublished: 0,
    packsCreated: 0,
  };
}

let cachedState: SteamProgressState | null = null;
let pendingCoinDelta = 0;
let coinFlushTimer: ReturnType<typeof setTimeout> | null = null;
const COIN_FLUSH_BATCH = 10;
const COIN_FLUSH_DELAY_MS = 1500;
const ACHIEVEMENT_ID_SET = new Set(STEAM_ACHIEVEMENTS.map((a) => a.id));

function flushPendingCoinStats(persist = true): void {
  if (coinFlushTimer !== null) {
    clearTimeout(coinFlushTimer);
    coinFlushTimer = null;
  }
  if (pendingCoinDelta <= 0) return;
  const delta = pendingCoinDelta;
  pendingCoinDelta = 0;
  bumpStat('coins_collected', delta);
  if (persist && cachedState) {
    persistState(cachedState);
  }
}

function loadState(): SteamProgressState {
  if (cachedState) return cachedState;
  const base = defaultState();
  try {
    const raw = getPlatformBridge().readStorageSync(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<SteamProgressState>;
      if (Array.isArray(parsed.unlockedIds)) {
        base.unlockedIds = parsed.unlockedIds.filter((id): id is string => typeof id === 'string' && ACHIEVEMENT_ID_SET.has(id));
      }
      if (Array.isArray(parsed.clearedOfficialStageIds)) {
        base.clearedOfficialStageIds = parsed.clearedOfficialStageIds.filter((id): id is string => typeof id === 'string');
      }
      if (Array.isArray(parsed.clearedWorlds)) {
        base.clearedWorlds = parsed.clearedWorlds.filter((w): w is number => typeof w === 'number' && w >= 1 && w <= 7);
      }
      base.enemiesStomped = Number.isFinite(parsed.enemiesStomped) ? Math.max(0, Number(parsed.enemiesStomped)) : 0;
      base.coinsCollected = Number.isFinite(parsed.coinsCollected) ? Math.max(0, Number(parsed.coinsCollected)) : 0;
      base.wonderCoinsCollected = Number.isFinite(parsed.wonderCoinsCollected) ? Math.max(0, Number(parsed.wonderCoinsCollected)) : 0;
      base.stagesCleared = Number.isFinite(parsed.stagesCleared) ? Math.max(0, Number(parsed.stagesCleared)) : 0;
      base.stagesSaved = Number.isFinite(parsed.stagesSaved) ? Math.max(0, Number(parsed.stagesSaved)) : 0;
      base.workshopPublished = Number.isFinite(parsed.workshopPublished) ? Math.max(0, Number(parsed.workshopPublished)) : 0;
      base.packsCreated = Number.isFinite(parsed.packsCreated) ? Math.max(0, Number(parsed.packsCreated)) : 0;
    }
  } catch {
    // Ignore malformed persisted progress
  }
  cachedState = base;
  return cachedState;
}

function persistState(state: SteamProgressState): void {
  try {
    getPlatformBridge().writeStorageSync(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Storage write failures are non-fatal
  }
}

function formatBiomeLabel(biome?: string): string {
  if (!biome) return 'Sunpetal Meadow';
  return BIOME_LABELS[biome] ?? biome.replace(/_/g, ' ');
}

function unlockOne(state: SteamProgressState, achievementId: string): boolean {
  if (!ACHIEVEMENT_ID_SET.has(achievementId)) return false;
  if (state.unlockedIds.includes(achievementId)) return false;
  state.unlockedIds.push(achievementId);
  void getPlatformBridge().unlockAchievement(achievementId).catch(() => {});
  return true;
}

function bumpStat(stat: SteamStatKey, delta = 1): void {
  if (delta <= 0) return;
  void getPlatformBridge().incrementStatInt(stat, delta).catch(() => {});
}

function commitStats(shouldStore: boolean): void {
  if (!shouldStore) return;
  void getPlatformBridge().storeStats().catch(() => {});
}

function hasCustomAtmosphere(level?: Partial<LevelData> | null): boolean {
  const atm = level?.atmosphere;
  if (!atm || typeof atm !== 'object') return false;
  return Object.values(atm).some((v) => v !== undefined && v !== null && v !== '');
}

function hasLevelTriggers(level?: Partial<LevelData> | null): boolean {
  if (!level) return false;
  return (level.keys?.length ?? 0) > 0 || (level.p_switches?.length ?? 0) > 0;
}

export interface StageClearRecordInput {
  stageId: string;
  phaseCode?: string;
  worldNumber?: number;
  isCustomStage?: boolean;
  rank: 'S' | 'A' | 'B' | 'C';
  noDamage: boolean;
  underPar: boolean;
  allWonderCoins: boolean;
  hasWonderSeed: boolean;
  usedKey?: boolean;
  usedPSwitch?: boolean;
}

export function recordStageClear(input: StageClearRecordInput): string[] {
  const state = loadState();
  const newlyUnlocked: string[] = [];
  const tryUnlock = (id: string) => {
    if (unlockOne(state, id)) newlyUnlocked.push(id);
  };

  state.stagesCleared += 1;
  bumpStat('stages_cleared', 1);
  tryUnlock('ach_first_clear');

  if (input.rank === 'S') {
    bumpStat('s_rank_clears', 1);
    tryUnlock('ach_s_rank');
  }
  if (input.noDamage) {
    bumpStat('no_damage_clears', 1);
    tryUnlock('ach_no_damage');
  }
  if (input.underPar) {
    tryUnlock('ach_speedrun_par');
  }
  if (input.allWonderCoins) {
    tryUnlock('ach_all_wonder_coins');
  }
  if (input.hasWonderSeed) {
    tryUnlock('ach_wonder_seed');
  }
  if (input.usedKey) {
    tryUnlock('ach_key_master');
  }
  if (input.usedPSwitch) {
    tryUnlock('ach_pswitch_pro');
  }

  if (!input.isCustomStage) {
    if (input.stageId && !state.clearedOfficialStageIds.includes(input.stageId)) {
      state.clearedOfficialStageIds.push(input.stageId);
    }
    const w = Number(input.worldNumber);
    if (Number.isInteger(w) && w >= 1 && w <= 7 && !state.clearedWorlds.includes(w)) {
      state.clearedWorlds.push(w);
    }
    if (state.clearedWorlds.length >= 7) {
      tryUnlock('ach_seven_worlds');
    }
    if (state.clearedOfficialStageIds.length >= 35) {
      tryUnlock('ach_thirty_five_master');
    }
    if (input.phaseCode === '7-5' || input.stageId === 'w7_p5') {
      tryUnlock('ach_celestial_finale');
    }
  }

  flushPendingCoinStats(false);
  persistState(state);
  commitStats(true);
  return newlyUnlocked;
}

export function recordCoinCollected(count = 1): void {
  const safeCount = Number.isFinite(count) ? Math.max(0, Math.trunc(count)) : 0;
  if (safeCount <= 0) return;
  const state = loadState();
  state.coinsCollected += safeCount;
  pendingCoinDelta += safeCount;
  if (pendingCoinDelta >= COIN_FLUSH_BATCH) {
    flushPendingCoinStats(true);
    return;
  }
  if (coinFlushTimer === null) {
    coinFlushTimer = setTimeout(() => {
      flushPendingCoinStats(true);
    }, COIN_FLUSH_DELAY_MS);
    const maybeTimer = coinFlushTimer as { unref?: () => void };
    maybeTimer.unref?.();
  }
}

export function recordWonderCoinCollected(): void {
  const state = loadState();
  state.wonderCoinsCollected += 1;
  bumpStat('wonder_coins_collected', 1);
  flushPendingCoinStats(false);
  persistState(state);
  commitStats(true);
}

export function recordWonderSeedCollected(): string[] {
  const state = loadState();
  const newlyUnlocked: string[] = [];
  if (unlockOne(state, 'ach_wonder_seed')) {
    newlyUnlocked.push('ach_wonder_seed');
    persistState(state);
    commitStats(true);
  }
  return newlyUnlocked;
}

export function recordEnemyStomped(): string[] {
  const state = loadState();
  const newlyUnlocked: string[] = [];
  state.enemiesStomped += 1;
  bumpStat('enemies_stomped', 1);
  if (state.enemiesStomped >= 25 && unlockOne(state, 'ach_stomp_combo_25')) {
    newlyUnlocked.push('ach_stomp_combo_25');
  }
  persistState(state);
  commitStats(newlyUnlocked.length > 0 || state.enemiesStomped % 5 === 0);
  return newlyUnlocked;
}

export function recordKeyCollected(): string[] {
  const state = loadState();
  const newlyUnlocked: string[] = [];
  bumpStat('keys_collected', 1);
  if (unlockOne(state, 'ach_key_master')) {
    newlyUnlocked.push('ach_key_master');
  }
  persistState(state);
  commitStats(true);
  return newlyUnlocked;
}

export function recordPSwitchActivated(): string[] {
  const state = loadState();
  const newlyUnlocked: string[] = [];
  bumpStat('p_switches_triggered', 1);
  if (unlockOne(state, 'ach_pswitch_pro')) {
    newlyUnlocked.push('ach_pswitch_pro');
  }
  persistState(state);
  commitStats(true);
  return newlyUnlocked;
}

export function recordStudioSave(level?: Partial<LevelData> | null): string[] {
  const state = loadState();
  const newlyUnlocked: string[] = [];
  state.stagesSaved += 1;
  bumpStat('stages_saved', 1);
  if (unlockOne(state, 'ach_first_save')) newlyUnlocked.push('ach_first_save');
  if (hasCustomAtmosphere(level) && unlockOne(state, 'ach_atmosphere_artist')) {
    newlyUnlocked.push('ach_atmosphere_artist');
  }
  if (hasLevelTriggers(level) && unlockOne(state, 'ach_trigger_engineer')) {
    newlyUnlocked.push('ach_trigger_engineer');
  }
  persistState(state);
  commitStats(true);
  return newlyUnlocked;
}

export function recordStudioVerified(level?: Partial<LevelData> | null): string[] {
  const state = loadState();
  const newlyUnlocked: string[] = [];
  if (unlockOne(state, 'ach_verified_creator')) newlyUnlocked.push('ach_verified_creator');
  if (hasCustomAtmosphere(level) && unlockOne(state, 'ach_atmosphere_artist')) {
    newlyUnlocked.push('ach_atmosphere_artist');
  }
  if (hasLevelTriggers(level) && unlockOne(state, 'ach_trigger_engineer')) {
    newlyUnlocked.push('ach_trigger_engineer');
  }
  persistState(state);
  commitStats(newlyUnlocked.length > 0);
  return newlyUnlocked;
}

export function recordPackCreated(stageCount: number): string[] {
  const state = loadState();
  const newlyUnlocked: string[] = [];
  state.packsCreated += 1;
  bumpStat('packs_created', 1);
  if (stageCount >= 5 && unlockOne(state, 'ach_pack_architect')) {
    newlyUnlocked.push('ach_pack_architect');
  }
  if (stageCount >= 20 && unlockOne(state, 'ach_grand_pack_20')) {
    newlyUnlocked.push('ach_grand_pack_20');
  }
  persistState(state);
  commitStats(true);
  return newlyUnlocked;
}

export function recordWorkshopPublished(kind: 'stage' | 'pack', stageCount = 1): string[] {
  const state = loadState();
  const newlyUnlocked: string[] = [];
  state.workshopPublished += 1;
  bumpStat('workshop_published', 1);
  if (unlockOne(state, 'ach_workshop_publisher')) {
    newlyUnlocked.push('ach_workshop_publisher');
  }
  if (kind === 'pack') {
    if (stageCount >= 5 && unlockOne(state, 'ach_pack_architect')) {
      newlyUnlocked.push('ach_pack_architect');
    }
    if (stageCount >= 20 && unlockOne(state, 'ach_grand_pack_20')) {
      newlyUnlocked.push('ach_grand_pack_20');
    }
  }
  persistState(state);
  commitStats(true);
  return newlyUnlocked;
}

export function recordWorkshopRemixed(): string[] {
  const state = loadState();
  const newlyUnlocked: string[] = [];
  if (unlockOne(state, 'ach_workshop_remixer')) {
    newlyUnlocked.push('ach_workshop_remixer');
    persistState(state);
    commitStats(true);
  }
  return newlyUnlocked;
}

export function updateGameRichPresence(phaseCode: string, stageName: string, biome?: string): void {
  const bridge = getPlatformBridge();
  const safeCode = (phaseCode || '1-1').trim();
  const safeName = (stageName || 'Custom Stage').trim();
  const biomeName = formatBiomeLabel(biome);
  void bridge.setRichPresence('steam_display', '#Status_Playing').catch(() => {});
  void bridge.setRichPresence('phase_code', safeCode).catch(() => {});
  void bridge.setRichPresence('stage_name', safeName).catch(() => {});
  void bridge.setRichPresence('biome_name', biomeName).catch(() => {});
  void bridge.setRichPresence('status', `Playing ${safeCode} · ${safeName}`).catch(() => {});
}

export function updateStudioRichPresence(stageName: string, biome: string | undefined, isPlaying: boolean): void {
  const bridge = getPlatformBridge();
  const biomeName = formatBiomeLabel(biome);
  const safeName = (stageName || 'Untitled Stage').trim();
  const display = isPlaying ? '#Status_Playtesting' : '#Status_Building';
  const status = isPlaying
    ? `Playtesting in ${biomeName}`
    : `Building "${safeName}" in ${biomeName}`;
  void bridge.setRichPresence('steam_display', display).catch(() => {});
  void bridge.setRichPresence('biome_name', biomeName).catch(() => {});
  void bridge.setRichPresence('stage_name', safeName).catch(() => {});
  void bridge.setRichPresence('status', status).catch(() => {});
}

export function updateEndlessRichPresence(streak: number, biome?: string): void {
  const bridge = getPlatformBridge();
  const safeStreak = Math.max(0, Math.floor(Number.isFinite(streak) ? streak : 0));
  const biomeName = formatBiomeLabel(biome);
  void bridge.setRichPresence('steam_display', '#Status_Endless').catch(() => {});
  void bridge.setRichPresence('streak', String(safeStreak)).catch(() => {});
  void bridge.setRichPresence('biome_name', biomeName).catch(() => {});
  void bridge.setRichPresence('status', `Endless Challenge · Streak ${safeStreak}`).catch(() => {});
}

export function getSteamProgressSnapshot(): Readonly<SteamProgressState> {
  const s = loadState();
  return {
    ...s,
    unlockedIds: [...s.unlockedIds],
    clearedOfficialStageIds: [...s.clearedOfficialStageIds],
    clearedWorlds: [...s.clearedWorlds],
  };
}

export function exportSteamProgressToBloodJson(lastStageId = ''): string {
  const s = loadState();
  return JSON.stringify({
    stages_cleared: s.stagesCleared,
    stages_saved: s.stagesSaved,
    workshop_published: s.workshopPublished,
    coins_collected: s.coinsCollected,
    wonder_coins_collected: s.wonderCoinsCollected,
    enemies_stomped: s.enemiesStomped,
    no_damage_clears: 0,
    s_rank_clears: 0,
    keys_collected: 0,
    p_switches_triggered: 0,
    packs_created: s.packsCreated,
    last_stage: lastStageId,
    unlocked_ids: s.unlockedIds,
    cleared_official_ids: s.clearedOfficialStageIds,
    cleared_worlds: s.clearedWorlds,
  });
}

export function syncSteamProgressFromCloudEnvelope(rawCloudJson: string): boolean {
  if (!rawCloudJson) return false;
  try {
    const env = JSON.parse(rawCloudJson) as Record<string, unknown>;
    const rawProg = env?.smw_blood_progress_v1;
    if (typeof rawProg !== 'string' || !rawProg) return false;
    const p = JSON.parse(rawProg) as Record<string, unknown>;
    if (!p || typeof p !== 'object') return false;
    const s = loadState();
    let changed = false;
    const maxField = (k: keyof SteamProgressState, raw: unknown) => {
      if (typeof raw === 'number' && Number.isFinite(raw) && raw > 0) {
        const v = Math.floor(raw);
        if (v > (s[k] as number)) {
          (s[k] as number) = v;
          changed = true;
        }
      }
    };
    maxField('stagesCleared', p.stages_cleared);
    maxField('stagesSaved', p.stages_saved);
    maxField('workshopPublished', p.workshop_published);
    maxField('coinsCollected', p.coins_collected);
    maxField('wonderCoinsCollected', p.wonder_coins_collected);
    maxField('enemiesStomped', p.enemies_stomped);
    maxField('packsCreated', p.packs_created);
    if (Array.isArray(p.unlocked_ids)) {
      for (const id of p.unlocked_ids) {
        if (typeof id === 'string' && ACHIEVEMENT_ID_SET.has(id) && !s.unlockedIds.includes(id)) {
          s.unlockedIds.push(id);
          changed = true;
        }
      }
    }
    if (Array.isArray(p.cleared_official_ids)) {
      for (const id of p.cleared_official_ids) {
        if (typeof id === 'string' && id && !s.clearedOfficialStageIds.includes(id)) {
          s.clearedOfficialStageIds.push(id);
          changed = true;
        }
      }
    }
    if (Array.isArray(p.cleared_worlds)) {
      for (const w of p.cleared_worlds) {
        if (typeof w === 'number' && Number.isFinite(w) && w >= 1 && w <= 7) {
          const wi = Math.floor(w);
          if (!s.clearedWorlds.includes(wi)) {
            s.clearedWorlds.push(wi);
            changed = true;
          }
        }
      }
    }
    if (changed) persistState(s);
    return changed;
  } catch {
    return false;
  }
}

export function mergeSteamProgressIntoCloudEnvelope(rawCloudJson: string | null): string {
  const bloodProgJson = exportSteamProgressToBloodJson();
  if (!rawCloudJson) {
    const now = Date.now();
    return JSON.stringify({
      _meta: { version: 2, updatedAt: now, keys: { smw_blood_progress_v1: now } },
      smw_blood_progress_v1: bloodProgJson,
    });
  }
  try {
    const env = JSON.parse(rawCloudJson) as Record<string, unknown>;
    if (!env || typeof env !== 'object' || Array.isArray(env)) return rawCloudJson;
    if (typeof env.smw_blood_progress_v1 === 'string' && env.smw_blood_progress_v1) {
      syncSteamProgressFromCloudEnvelope(rawCloudJson);
      const bp = JSON.parse(env.smw_blood_progress_v1) as Record<string, unknown>;
      const sp = JSON.parse(exportSteamProgressToBloodJson(typeof bp.last_stage === 'string' ? bp.last_stage : '')) as Record<string, unknown>;
      const merged = { ...bp };
      for (const key of ['stages_cleared', 'stages_saved', 'workshop_published', 'coins_collected', 'wonder_coins_collected', 'enemies_stomped', 'packs_created']) {
        const bv = typeof bp[key] === 'number' && Number.isFinite(bp[key] as number) ? (bp[key] as number) : 0;
        const sv = typeof sp[key] === 'number' && Number.isFinite(sp[key] as number) ? (sp[key] as number) : 0;
        merged[key] = Math.max(bv, sv);
      }
      merged.unlocked_ids = Array.from(new Set([...(Array.isArray(bp.unlocked_ids) ? bp.unlocked_ids : []), ...(Array.isArray(sp.unlocked_ids) ? sp.unlocked_ids : [])]));
      merged.cleared_official_ids = Array.from(new Set([...(Array.isArray(bp.cleared_official_ids) ? bp.cleared_official_ids : []), ...(Array.isArray(sp.cleared_official_ids) ? sp.cleared_official_ids : [])]));
      merged.cleared_worlds = Array.from(new Set([...(Array.isArray(bp.cleared_worlds) ? bp.cleared_worlds : []), ...(Array.isArray(sp.cleared_worlds) ? sp.cleared_worlds : [])]));
      env.smw_blood_progress_v1 = JSON.stringify(merged);
      return JSON.stringify(env);
    }
    const now = Date.now();
    const meta = env._meta && typeof env._meta === 'object' ? (env._meta as Record<string, unknown>) : { version: 2, updatedAt: now, keys: {} };
    const keys = meta.keys && typeof meta.keys === 'object' ? (meta.keys as Record<string, unknown>) : {};
    keys.smw_blood_progress_v1 = now;
    meta.keys = keys;
    meta.updatedAt = Math.max(typeof meta.updatedAt === 'number' ? meta.updatedAt : 0, now);
    env._meta = meta;
    env.smw_blood_progress_v1 = bloodProgJson;
    return JSON.stringify(env);
  } catch {
    return rawCloudJson;
  }
}

export function resetSteamProgressForTest(): void {
  if (coinFlushTimer !== null) {
    clearTimeout(coinFlushTimer);
    coinFlushTimer = null;
  }
  pendingCoinDelta = 0;
  cachedState = null;
}
