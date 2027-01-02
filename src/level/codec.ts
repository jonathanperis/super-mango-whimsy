/**
 * Lossless Level Serialization Codec, Share-Code Compressor (`smw1.` / `smw1z.`),
 * Export/Import Pipeline (JSON & TypeScript), and Local Studio Library for
 * Super Mango Whimsy Studio (`/editor/`).
 *
 * Pure share-code + normalization logic lives in `./shareCodec.ts` so main-game
 * `?level=` links never pull in `world1.ts`, `ALL_ASSETS_PRELOAD_LEVEL`, or
 * TypeScript export / localStorage library code.
 */
import { loadJsonStorage, loadRawStorage, removeStorageItem, saveJsonStorage } from '../core/storage';
import { ensureLevelCreatorSeal, getCreatorKeyForSeal } from './creatorAuth';
import { FLOOR_Y, platformTopY } from './coordinates';
import {
  finiteNumber,
  isPlainObject,
  sanitizeString,
  validateThumbnailDataUrl,
} from './codecShared';
import type { LevelData } from './types';
import { WORLD_1_PHASES } from './world1';
import {
  DEFAULT_PHYSICS_OVERRIDES,
  RECOGNIZABLE_LEVEL_KEYS,
  buildCreatorContinueUrl,
  buildEditorShareUrl,
  buildPlayShareUrl,
  createBlankLevel,
  decodeLevelShareCode,
  decodeLevelShareCodeSync,
  encodeLevelCompactPayload,
  encodeLevelShareCode,
  encodeLevelShareCodeSync,
  exportLevelAsJson,
  importLevelFromJson,
  normalizeLevelData,
} from './shareCodec';

export {
  buildCreatorContinueUrl,
  buildEditorShareUrl,
  buildPlayShareUrl,
  createBlankLevel,
  decodeLevelShareCode,
  decodeLevelShareCodeSync,
  encodeLevelCompactPayload,
  encodeLevelShareCode,
  encodeLevelShareCodeSync,
  exportLevelAsJson,
  importLevelFromJson,
  normalizeLevelData,
};

export const EDITOR_LIBRARY_STORAGE_KEY = 'smw_editor_library_v1';
export const EDITOR_DRAFT_STORAGE_KEY = 'smw_editor_draft_v1';


export interface SavedStageEntry {
  id: string;
  level: LevelData;
  updatedAt: number;
  createdAt: number;
  starred?: boolean;
  creatorVerified?: boolean;
  workshopFileId?: string;
  thumbnailDataUrl?: string;
  notes?: string;
}

export interface SaveStageOptions {
  id?: string;
  starred?: boolean;
  creatorVerified?: boolean;
  workshopFileId?: string;
  thumbnailDataUrl?: string;
  notes?: string;
  sealCreator?: boolean;
}

/**
 * Built-in Sunpetal Meadow campaign phases available for inspection or remixing in Studio.
 */
export function getBuiltInCampaignStages(): readonly LevelData[] {
  return WORLD_1_PHASES;
}

/**
 * Canonical preload stage containing at least 1 valid instance of EVERY entity,
 * rail layout, float platform mode, climbable, bouncepad tier, hazard, enemy,
 * and Wonder collectible so `/editor/` can preload every sculpted clay GLB once.
 */
export const ALL_ASSETS_PRELOAD_LEVEL: LevelData = {
  id: '__all_assets_preload__',
  world: 1,
  phaseCode: 'preload',
  difficulty: 1,
  defaultLighting: 'sunny',
  name: 'All Assets Preload',
  description: 'Internal Studio preload manifest covering every sculpted 3D clay GLB asset.',
  par_time: 60,
  screen_count: 6,
  player_start_x: 64,
  player_start_y: FLOOR_Y,
  initial_hearts: 3,
  initial_lives: 3,
  score_per_life: 1000,
  coin_score: 100,
  floor_gaps: [0, 480, 960],
  physics: { ...DEFAULT_PHYSICS_OVERRIDES },
  rails: [
    { layout: 'HORIZ', x: 720, y: 176, w: 6, h: 1, end_cap: 1 },
    { layout: 'RECT', x: 1000, y: 80, w: 5, h: 4, end_cap: 1 },
    { layout: 'VERT', x: 1400, y: 124, w: 1, h: 6, end_cap: 1 },
  ],
  platforms: [
    { x: 144, tile_height: 1, tile_width: 3, surface: 'terrace' },
    { x: 468, tile_height: 2, tile_width: 1, surface: 'pillar' },
  ],
  coins: [{ x: 120, y: 204 }],
  star_yellows: [{ x: 200, y: 180 }],
  star_greens: [{ x: 240, y: 180 }],
  star_reds: [{ x: 280, y: 180 }],
  last_star: { x: 2280, y: 204 },
  spiders: [{ x: 180, vx: 40, patrol_x0: 148, patrol_x1: 276, frame_index: 0 }],
  jumping_spiders: [{ x: 340, vx: 48, patrol_x0: 310, patrol_x1: 420 }],
  birds: [{ x: 260, base_y: 64, vx: 42, patrol_x0: 100, patrol_x1: 700, frame_index: 0 }],
  faster_birds: [{ x: 900, base_y: 54, vx: -68, patrol_x0: 600, patrol_x1: 1400, frame_index: 1 }],
  fish: [{ x: 496, vx: 36, patrol_x0: 484, patrol_x1: 508 }],
  faster_fish: [{ x: 976, vx: -46, patrol_x0: 964, patrol_x1: 988 }],
  axe_traps: [
    { pillar_x: 1180, y: platformTopY(3), mode: 'PENDULUM' },
    { pillar_x: 1320, y: platformTopY(3), mode: 'SPIN' },
  ],
  circular_saws: [{ x: 840, y: 140, patrol_x0: 800, patrol_x1: 900, direction: 1 }],
  spike_rows: [{ x: 560, y: 236, tile_count: 2 }],
  spike_platforms: [{ x: 1240, y: 84, tile_count: 3 }],
  spike_blocks: [{ rail_index: 1, t_offset: 0, speed: 2.8 }],
  blue_flames: [{ x: 480 }],
  fire_flames: [{ x: 960 }],
  float_platforms: [
    { mode: 'STATIC', x: 416, y: 168, tile_count: 3, rail_index: 0, t_offset: 0, speed: 0 },
    { mode: 'CRUMBLE', x: 640, y: 168, tile_count: 3, rail_index: 0, t_offset: 0, speed: 0 },
    { mode: 'RAIL', x: 736, y: 168, tile_count: 3, rail_index: 0, t_offset: 0.5, speed: 2.4 },
    { mode: 'WONDER_WAVE', x: 1520, y: 176, tile_count: 4, rail_index: 0, t_offset: 0, speed: 2.1 },
  ],
  bridges: [{ x: 520, y: platformTopY(2), brick_count: 5 }],
  bouncepads_small: [{ x: 330, launch_vy: -410, pad_type: 'GREEN' }],
  bouncepads_medium: [{ x: 690, launch_vy: -510, pad_type: 'WOOD' }],
  bouncepads_high: [{ x: 1720, launch_vy: -620, pad_type: 'RED' }],
  vines: [{ x: 476, y: platformTopY(2), tile_count: 3 }],
  ladders: [{ x: 760, y: platformTopY(2), tile_count: 6 }],
  ropes: [{ x: 1120, y: platformTopY(2), tile_count: 3 }],
  checkpoints: [{ x: 1080, y: FLOOR_Y }],
  wonder_coins: [{ id: 1, x: 432, y: 126 }],
  wonder_buds: [{ x: 300, y: 232, reward: 'coins' }],
  wonder_flower: { x: 1460, y: 216 },
  wonder_seed: { x: 1640, y: 160 },
  secret_stashes: [{ id: 1, x: 1820, y: 220, reward_score: 500 }],
};

const TS_RESERVED_WORDS = new Set([
  'BREAK', 'CASE', 'CATCH', 'CLASS', 'CONST', 'CONTINUE', 'DEBUGGER', 'DEFAULT', 'DELETE',
  'DO', 'ELSE', 'ENUM', 'EXPORT', 'EXTENDS', 'FALSE', 'FINALLY', 'FOR', 'FUNCTION', 'IF',
  'IMPORT', 'IN', 'INSTANCEOF', 'NEW', 'NULL', 'RETURN', 'SUPER', 'SWITCH', 'THIS',
  'THROW', 'TRUE', 'TRY', 'TYPEOF', 'VAR', 'VOID', 'WHILE', 'WITH', 'AS', 'IMPLEMENTS',
  'INTERFACE', 'LET', 'PACKAGE', 'PRIVATE', 'PROTECTED', 'PUBLIC', 'STATIC', 'YIELD',
]);

function toTsConstIdentifier(id: string, name: string): string {
  const seed = (id || name || 'CUSTOM_STAGE')
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
  let ident = seed || 'CUSTOM_STAGE';
  if (/^[0-9]/.test(ident)) {
    ident = `STAGE_${ident}`;
  }
  if (TS_RESERVED_WORDS.has(ident)) {
    ident = `STAGE_${ident}`;
  }
  return ident;
}

function formatTsString(str: string): string {
  const escaped = str
    .replace(/\\/g, '\\\\')
    .replace(/'/g, "\\'")
    .replace(/\r/g, '\\r')
    .replace(/\n/g, '\\n')
    .replace(/\t/g, '\\t')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
  return `'${escaped}'`;
}

function isFlatPrimitiveObject(obj: Record<string, unknown>): boolean {
  const vals = Object.values(obj);
  return vals.length <= 7 && vals.every((v) => v === null || typeof v === 'number' || typeof v === 'string' || typeof v === 'boolean');
}

function formatTsValue(val: unknown, indentLevel: number): string {
  if (val === null) return 'null';
  if (typeof val === 'number' || typeof val === 'boolean') return String(val);
  if (typeof val === 'string') return formatTsString(val);
  if (Array.isArray(val)) {
    if (val.length === 0) return '[]';
    if (val.every((v) => typeof v === 'number')) {
      return `[${val.join(', ')}]`;
    }
    const pad = '  '.repeat(indentLevel + 1);
    const endPad = '  '.repeat(indentLevel);
    const items = val.map((item) => `${pad}${formatTsValue(item, indentLevel + 1)},`);
    return `[\n${items.join('\n')}\n${endPad}]`;
  }
  if (isPlainObject(val)) {
    const entries = Object.entries(val).filter(([, v]) => v !== undefined);
    if (entries.length === 0) return '{}';
    if (indentLevel >= 2 && isFlatPrimitiveObject(val)) {
      const inner = entries.map(([k, v]) => `${k}: ${formatTsValue(v, indentLevel + 1)}`).join(', ');
      return `{ ${inner} }`;
    }
    const pad = '  '.repeat(indentLevel + 1);
    const endPad = '  '.repeat(indentLevel);
    const lines = entries.map(([k, v]) => {
      const safeKey = /^[A-Za-z_$][A-Za-z0-9_$]*$/.test(k) ? k : formatTsString(k);
      return `${pad}${safeKey}: ${formatTsValue(v, indentLevel + 1)},`;
    });
    return `{\n${lines.join('\n')}\n${endPad}}`;
  }
  return 'null';
}

export interface ExportTypeScriptOptions {
  exportName?: string;
  typesImportPath?: string;
  headerLines?: string[];
}

/**
 * Export a normalized `LevelData` as a valid runnable TypeScript module matching
 * `src/level/creatorsPlayground.ts` conventions.
 */
export function exportLevelAsTypeScript(level: LevelData, opts?: ExportTypeScriptOptions): string {
  const norm = normalizeLevelData(level);
  const rawExportName = typeof opts?.exportName === 'string' ? opts.exportName.trim() : '';
  const ident =
    rawExportName && /^[A-Za-z_$][A-Za-z0-9_$]*$/.test(rawExportName)
      ? rawExportName
      : toTsConstIdentifier(norm.id, norm.name);
  const typesImportPath =
    typeof opts?.typesImportPath === 'string' && opts.typesImportPath.trim()
      ? opts.typesImportPath.trim()
      : './types';
  const safeDocName = norm.name.replace(/\*\//g, '* /');
  const referenceNote =
    norm.id === '00_sandbox_01'
      ? 'Compatible with CREATORS_PLAYGROUND stage schema.'
      : 'Exported from Super Mango Whimsy Studio.';
  const docLines =
    Array.isArray(opts?.headerLines) && opts.headerLines.length > 0
      ? opts.headerLines.map((line) => ` * ${String(line).replace(/\*\//g, '* /')}`)
      : [
          ` * Native TypeScript definition of "${safeDocName}" —`,
          ` * ${referenceNote}`,
        ];
  return [
    '/**',
    ...docLines,
    ' */',
    `import type { LevelData } from ${formatTsString(typesImportPath)};`,
    '',
    `export const ${ident}: LevelData = ${formatTsValue(norm, 0)};`,
    '',
    `export default ${ident};`,
    '',
  ].join('\n');
}

// ---------------------------------------------------------------------------
// Local Studio Library (`smw_editor_library_v1` & `smw_editor_draft_v1`)
// ---------------------------------------------------------------------------

let _stageIdCounter = 0;

function generateStageEntryId(): string {
  _stageIdCounter = (_stageIdCounter + 1) % 1_000_000;
  const rand = Math.random().toString(36).slice(2, 6);
  return `stage_${Date.now().toString(36)}_${_stageIdCounter.toString(36)}_${rand}`;
}

function normalizeSavedEntry(raw: unknown): SavedStageEntry | null {
  if (!isPlainObject(raw) || !isPlainObject(raw.level)) return null;
  const id = sanitizeString(raw.id, '', 100);
  if (!id) return null;
  const now = Date.now();
  const createdAt = Math.max(0, Math.round(finiteNumber(raw.createdAt, now)));
  const updatedAt = Math.max(createdAt, Math.round(finiteNumber(raw.updatedAt, createdAt)));
  const entry: SavedStageEntry = {
    id,
    level: normalizeLevelData(raw.level),
    createdAt,
    updatedAt,
  };
  if (typeof raw.starred === 'boolean') entry.starred = raw.starred;
  if (typeof raw.creatorVerified === 'boolean') entry.creatorVerified = raw.creatorVerified;
  if (typeof raw.workshopFileId === 'string' && raw.workshopFileId.trim()) {
    entry.workshopFileId = raw.workshopFileId.trim().slice(0, 64);
  }
  const safeThumb = validateThumbnailDataUrl(raw.thumbnailDataUrl);
  if (safeThumb) {
    entry.thumbnailDataUrl = safeThumb;
  }
  if (typeof raw.notes === 'string') {
    entry.notes = raw.notes.slice(0, 1000);
  }
  return entry;
}

let _libraryCacheRaw: string | null | undefined = undefined;
let _libraryCacheEntries: SavedStageEntry[] = [];

function readLibraryRaw(): SavedStageEntry[] {
  const rawStr = loadRawStorage(EDITOR_LIBRARY_STORAGE_KEY);
  if (rawStr === _libraryCacheRaw) {
    return _libraryCacheEntries.slice();
  }
  _libraryCacheRaw = rawStr;
  if (!rawStr) {
    _libraryCacheEntries = [];
    return [];
  }
  let rawList: unknown;
  try {
    rawList = JSON.parse(rawStr);
  } catch {
    _libraryCacheEntries = [];
    return [];
  }
  if (!Array.isArray(rawList)) {
    _libraryCacheEntries = [];
    return [];
  }
  const entries: SavedStageEntry[] = [];
  const seen = new Set<string>();
  for (let i = 0; i < rawList.length; i++) {
    const entry = normalizeSavedEntry(rawList[i]);
    if (entry && !seen.has(entry.id)) {
      seen.add(entry.id);
      entries.push(entry);
    }
  }
  _libraryCacheEntries = entries;
  return entries.slice();
}

let _lastLibrarySaveOk = true;

export function wasLastLibrarySaveOk(): boolean {
  return _lastLibrarySaveOk;
}

function writeLibrary(entries: SavedStageEntry[]): boolean {
  _lastLibrarySaveOk = saveJsonStorage(EDITOR_LIBRARY_STORAGE_KEY, entries);
  _libraryCacheRaw = undefined;
  return _lastLibrarySaveOk;
}

/**
 * List all locally saved Studio stages ordered by most recently updated first.
 */
export function listSavedStages(): SavedStageEntry[] {
  const entries = readLibraryRaw();
  entries.sort((a, b) => b.updatedAt - a.updatedAt);
  return entries;
}

/**
 * Save a new stage or update an existing stage (when `opts.id` matches) in `smw_editor_library_v1`.
 */
export function saveStageToLibrary(level: LevelData, opts: SaveStageOptions = {}): SavedStageEntry {
  const entries = readLibraryRaw();
  let normLevel = normalizeLevelData(level);
  const now = Date.now();
  const requestedId = typeof opts.id === 'string' ? opts.id.trim().slice(0, 100) : '';
  const targetId = requestedId || generateStageEntryId();
  const existingIdx = entries.findIndex((e) => e.id === targetId);
  const existing = existingIdx >= 0 ? entries[existingIdx] : null;

  if (
    !normLevel.creatorSeal &&
    existing?.level.creatorSeal &&
    getCreatorKeyForSeal(existing.level.creatorSeal)
  ) {
    normLevel = normalizeLevelData({
      ...normLevel,
      creatorSeal: existing.level.creatorSeal,
      ...(normLevel.creatorName
        ? {}
        : existing.level.creatorName
          ? { creatorName: existing.level.creatorName }
          : {}),
    });
  }
  if (opts.sealCreator === true) {
    normLevel = normalizeLevelData(ensureLevelCreatorSeal(normLevel).level);
  }

  const entry: SavedStageEntry = {
    id: targetId,
    level: normLevel,
    createdAt: existing ? existing.createdAt : now,
    updatedAt: now,
  };

  const starred = typeof opts.starred === 'boolean' ? opts.starred : existing?.starred;
  if (typeof starred === 'boolean') entry.starred = starred;

  const creatorVerified =
    typeof opts.creatorVerified === 'boolean' ? opts.creatorVerified : existing?.creatorVerified;
  if (typeof creatorVerified === 'boolean') entry.creatorVerified = creatorVerified;

  const workshopFileId =
    typeof opts.workshopFileId === 'string' && opts.workshopFileId.trim()
      ? opts.workshopFileId.trim().slice(0, 64)
      : existing?.workshopFileId;
  if (workshopFileId) entry.workshopFileId = workshopFileId;

  const thumb = validateThumbnailDataUrl(
    typeof opts.thumbnailDataUrl === 'string' ? opts.thumbnailDataUrl : existing?.thumbnailDataUrl,
  );
  if (thumb) entry.thumbnailDataUrl = thumb;

  const notes = typeof opts.notes === 'string' ? opts.notes.slice(0, 1000) : existing?.notes;
  if (typeof notes === 'string') entry.notes = notes;

  if (existingIdx >= 0) {
    entries.splice(existingIdx, 1);
  }
  entries.unshift(entry);
  writeLibrary(entries);
  return entry;
}

/**
 * Load a saved stage entry by id, or `null` if missing.
 */
export function loadStageFromLibrary(id: string): SavedStageEntry | null {
  if (typeof id !== 'string' || !id.trim()) return null;
  const cleanId = id.trim();
  const entries = readLibraryRaw();
  return entries.find((e) => e.id === cleanId) ?? null;
}

/**
 * Delete a saved stage entry by id. Returns `true` if an entry was removed.
 */
export function deleteStageFromLibrary(id: string): boolean {
  if (typeof id !== 'string' || !id.trim()) return false;
  const cleanId = id.trim();
  const entries = readLibraryRaw();
  const next = entries.filter((e) => e.id !== cleanId);
  if (next.length === entries.length) return false;
  writeLibrary(next);
  return true;
}

/**
 * Clone an existing saved stage into a new entry with a fresh id and ` (Copy)` name suffix.
 */
export function duplicateStageInLibrary(id: string): SavedStageEntry | null {
  const source = loadStageFromLibrary(id);
  if (!source) return null;
  const copyId = generateStageEntryId();
  const clonedLevel = normalizeLevelData({
    ...structuredClone(source.level),
    id: copyId,
    name: `${source.level.name} (Copy)`,
  });
  return saveStageToLibrary(clonedLevel, {
    id: copyId,
    starred: false,
    creatorVerified: false,
    thumbnailDataUrl: source.thumbnailDataUrl,
    notes: source.notes,
  });
}

/**
 * Toggle the `starred` flag of a saved stage entry.
 */
export function toggleStarStage(id: string): SavedStageEntry | null {
  if (typeof id !== 'string' || !id.trim()) return null;
  const cleanId = id.trim();
  const entries = readLibraryRaw();
  const idx = entries.findIndex((e) => e.id === cleanId);
  if (idx < 0) return null;
  entries[idx] = {
    ...entries[idx],
    starred: !entries[idx].starred,
  };
  writeLibrary(entries);
  return entries[idx];
}

/**
 * Set or clear the `creatorVerified` badge on a saved stage entry.
 */
export function markStageVerified(id: string, verified = true): SavedStageEntry | null {
  if (typeof id !== 'string' || !id.trim()) return null;
  const cleanId = id.trim();
  const entries = readLibraryRaw();
  const idx = entries.findIndex((e) => e.id === cleanId);
  if (idx < 0) return null;
  entries[idx] = {
    ...entries[idx],
    creatorVerified: Boolean(verified),
  };
  writeLibrary(entries);
  return entries[idx];
}

/**
 * Persist the published Steam Workshop item ID on a saved stage entry so future
 * publishes update the existing Workshop listing instead of creating duplicates.
 */
export function setStageWorkshopFileId(id: string, workshopFileId: string): SavedStageEntry | null {
  if (typeof id !== 'string' || !id.trim() || !workshopFileId.trim()) return null;
  const cleanId = id.trim();
  const entries = readLibraryRaw();
  const idx = entries.findIndex((e) => e.id === cleanId);
  if (idx < 0) return null;
  entries[idx] = {
    ...entries[idx],
    workshopFileId: workshopFileId.trim().slice(0, 64),
  };
  writeLibrary(entries);
  return entries[idx];
}

/**
 * Save the active Studio autosave draft (`smw_editor_draft_v1`).
 */
export function saveAutosaveDraft(level: LevelData): boolean {
  return saveJsonStorage(EDITOR_DRAFT_STORAGE_KEY, {
    level: normalizeLevelData(level),
    updatedAt: Date.now(),
  });
}

/**
 * Load and normalize the Studio autosave draft, or `null` if absent/invalid.
 */
export function loadAutosaveDraft(): LevelData | null {
  const raw = loadJsonStorage<unknown>(EDITOR_DRAFT_STORAGE_KEY, null);
  if (!isPlainObject(raw)) return null;
  const candidate = isPlainObject(raw.level) ? raw.level : raw;
  const hasLevelKey = RECOGNIZABLE_LEVEL_KEYS.some((k) => k in candidate);
  if (!hasLevelKey) return null;
  return normalizeLevelData(candidate);
}

/**
 * Remove the Studio autosave draft from `localStorage`.
 */
export function clearAutosaveDraft(): void {
  removeStorageItem(EDITOR_DRAFT_STORAGE_KEY);
}
