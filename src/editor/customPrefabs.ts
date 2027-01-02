/**
 * User Custom Prefabs storage & canvas ghost renderer for Super Mango Whimsy Studio.
 * Heavy DOM builders, prompts, and import/export live in `customPrefabsUi.ts`.
 */
import { isPlainObject, PROTO_POLLUTION_KEYS, validateThumbnailDataUrl } from '../level/codecShared';
import { getPlatformBridge, type PlatformBridge } from '../platform/bridge';
import { ENTITY_CATALOG, type EntityKind } from './catalog';

let _customPrefabsRev = 0;
let _customPrefabsCacheBridge: PlatformBridge | null = null;
let _customPrefabsCacheRaw: string | null | undefined = undefined;
let _customPrefabsCacheList: CustomPrefabEntry[] = [];

export function getCustomPrefabsRevision(): number {
  return _customPrefabsRev;
}

export function bumpCustomPrefabsRevision(): void {
  _customPrefabsRev += 1;
  _customPrefabsCacheRaw = undefined;
}

export const CUSTOM_PREFABS_STORAGE_KEY = 'smw_custom_prefabs_v1';

export interface CustomPrefabItem {
  kind: EntityKind;
  /** Offset from prefab anchor (minX, bottomY/anchorY). */
  dx: number;
  dy: number;
  /** Relative rendered box dimensions for thumbnail preview. */
  w: number;
  h: number;
  color: string;
  /** Entity payload cloned with `uid` stripped and coords normalized to offsets. */
  data: unknown;
}

export interface CustomPrefabEntry {
  id: string;
  name: string;
  createdAt: number;
  widthPx: number;
  heightPx: number;
  entityCount: number;
  accentColor: string;
  thumbnailDataUrl: string;
  items: CustomPrefabItem[];
}

const HEX_ACCENT_RE = /^#[0-9a-fA-F]{3,8}$/;
const MAX_CUSTOM_PREFABS = 64;
const MAX_PREFAB_ITEMS = 128;
const PREFAB_ID_RE = /^[a-zA-Z0-9_-]{1,80}$/;
const MAX_SANITIZE_DEPTH = 6;

export function safeIdSlug(name: string): string {
  const base = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 24);
  const rand = Math.random().toString(36).slice(2, 7);
  return `cprefab_${base || 'kit'}_${rand}`;
}

export function renderPrefabThumbnailSvgDataUrl(
  items: CustomPrefabItem[],
  widthPx: number,
  heightPx: number,
): string {
  const vw = 128;
  const vh = 52;
  const pad = 6;
  const spanW = Math.max(24, widthPx);
  const spanH = Math.max(24, heightPx);
  const scale = Math.min((vw - pad * 2) / spanW, (vh - pad * 2) / spanH);
  const offX = (vw - spanW * scale) * 0.5;
  const offY = vh - pad;

  const rects: string[] = [];
  for (const item of items.slice(0, 64)) {
    const rw = Math.max(3, Math.round(item.w * scale * 10) / 10);
    const rh = Math.max(3, Math.round(item.h * scale * 10) / 10);
    const rx = Math.round((offX + item.dx * scale) * 10) / 10;
    const ry = Math.round((offY + item.dy * scale) * 10) / 10;
    const fill = /^#[0-9a-fA-F]{3,8}$/.test(item.color) ? item.color : '#3ce6d2';
    rects.push(
      `<rect x="${rx}" y="${ry}" width="${rw}" height="${rh}" rx="1.5" fill="${fill}" fill-opacity="0.88" stroke="#0d1424" stroke-opacity="0.55" stroke-width="0.6"/>`,
    );
  }

  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${vw} ${vh}" width="${vw}" height="${vh}">` +
    `<rect width="${vw}" height="${vh}" rx="6" fill="#0d1424"/>` +
    `<line x1="0" y1="${offY}" x2="${vw}" y2="${offY}" stroke="#2f4368" stroke-dasharray="3 3" stroke-width="1"/>` +
    rects.join('') +
    `</svg>`;
  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
}


function clampFinite(val: unknown, min: number, max: number, fallback: number): number {
  const n = typeof val === 'number' || (typeof val === 'string' && val.trim() !== '') ? Number(val) : NaN;
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, n));
}

function sanitizeDataValue(val: unknown, depth = 0): unknown {
  if (depth > MAX_SANITIZE_DEPTH) return null;
  if (val === null || typeof val === 'boolean') return val;
  if (typeof val === 'number') return Number.isFinite(val) ? val : 0;
  if (typeof val === 'string') return val.slice(0, 200);
  if (Array.isArray(val)) {
    return val.slice(0, 64).map((el) => sanitizeDataValue(el, depth + 1));
  }
  if (isPlainObject(val)) {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(val)) {
      if (k === 'uid' || PROTO_POLLUTION_KEYS.has(k) || PROTO_POLLUTION_KEYS.has(k.toLowerCase())) {
        continue;
      }
      out[k] = sanitizeDataValue(v, depth + 1);
    }
    return out;
  }
  return null;
}

function sanitizeCustomPrefabItem(raw: unknown): CustomPrefabItem | null {
  if (!isPlainObject(raw)) return null;
  const kindRaw = typeof raw.kind === 'string' ? raw.kind.trim() : '';
  if (
    !kindRaw ||
    kindRaw === 'player_start' ||
    kindRaw === 'last_star' ||
    !Object.prototype.hasOwnProperty.call(ENTITY_CATALOG, kindRaw)
  ) {
    return null;
  }
  const kind = kindRaw as EntityKind;
  const catalogSpec = ENTITY_CATALOG[kind];
  const colorRaw = typeof raw.color === 'string' ? raw.color.trim() : '';
  const color = HEX_ACCENT_RE.test(colorRaw) ? colorRaw : (catalogSpec?.accentColor ?? '#3ce6d2');
  const dx = Math.round(clampFinite(raw.dx, -4000, 4000, 0));
  const dy = Math.round(clampFinite(raw.dy, -4000, 4000, 0));
  const w = Math.round(clampFinite(raw.w, 8, 2000, 16));
  const h = Math.round(clampFinite(raw.h, 8, 2000, 16));
  const data =
    typeof raw.data === 'number'
      ? (Number.isFinite(raw.data) ? raw.data : dx)
      : isPlainObject(raw.data)
        ? sanitizeDataValue(raw.data)
        : {};
  return { kind, dx, dy, w, h, color, data };
}

export function sanitizeCustomPrefabEntry(
  raw: unknown,
  opts: { freshId?: boolean; forceGeneratedThumb?: boolean } = {},
): CustomPrefabEntry | null {
  if (!isPlainObject(raw)) return null;
  const rawId = typeof raw.id === 'string' ? raw.id.trim() : '';
  const rawName = typeof raw.name === 'string' ? raw.name.trim().slice(0, 48) : '';
  if (!rawName || !Array.isArray(raw.items) || raw.items.length === 0) return null;
  if (!opts.freshId && (!rawId || !PREFAB_ID_RE.test(rawId) || PROTO_POLLUTION_KEYS.has(rawId.toLowerCase()))) {
    return null;
  }
  const items: CustomPrefabItem[] = [];
  for (let i = 0; i < raw.items.length && items.length < MAX_PREFAB_ITEMS; i++) {
    const clean = sanitizeCustomPrefabItem(raw.items[i]);
    if (clean) items.push(clean);
  }
  if (items.length === 0) return null;
  const widthPx = Math.round(clampFinite(raw.widthPx, 16, 8000, 64));
  const heightPx = Math.round(clampFinite(raw.heightPx, 16, 4000, 48));
  const rawCreatedAt = clampFinite(raw.createdAt, 0, Number.MAX_SAFE_INTEGER, Date.now());
  const createdAt = opts.freshId ? Date.now() : Math.round(rawCreatedAt);
  const accentRaw = typeof raw.accentColor === 'string' ? raw.accentColor.trim() : '';
  const accentColor = HEX_ACCENT_RE.test(accentRaw) ? accentRaw : items[0].color;
  const safeRasterThumb = opts.forceGeneratedThumb ? undefined : validateThumbnailDataUrl(raw.thumbnailDataUrl);
  const thumbnailDataUrl = safeRasterThumb ?? renderPrefabThumbnailSvgDataUrl(items, widthPx, heightPx);
  const id = opts.freshId ? safeIdSlug(rawName) : rawId;
  return {
    id,
    name: rawName,
    createdAt,
    widthPx,
    heightPx,
    entityCount: items.length,
    accentColor,
    thumbnailDataUrl,
    items,
  };
}

export function loadCustomPrefabs(bridge: PlatformBridge = getPlatformBridge()): CustomPrefabEntry[] {
  try {
    const raw = bridge.readStorageSync(CUSTOM_PREFABS_STORAGE_KEY);
    if (bridge === _customPrefabsCacheBridge && raw === _customPrefabsCacheRaw) {
      return _customPrefabsCacheList;
    }
    _customPrefabsCacheBridge = bridge;
    _customPrefabsCacheRaw = raw;
    if (!raw) {
      _customPrefabsCacheList = [];
      return _customPrefabsCacheList;
    }
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) {
      _customPrefabsCacheList = [];
      return _customPrefabsCacheList;
    }
    const out: CustomPrefabEntry[] = [];
    for (let i = 0; i < parsed.length && out.length < MAX_CUSTOM_PREFABS; i++) {
      const clean = sanitizeCustomPrefabEntry(parsed[i]);
      if (clean) out.push(clean);
    }
    _customPrefabsCacheList = out;
    return out;
  } catch {
    return [];
  }
}

export function saveCustomPrefabs(
  list: CustomPrefabEntry[],
  bridge: PlatformBridge = getPlatformBridge(),
): boolean {
  try {
    const serialized = JSON.stringify(list);
    bridge.writeStorageSync(CUSTOM_PREFABS_STORAGE_KEY, serialized);
    _customPrefabsRev += 1;
    _customPrefabsCacheBridge = bridge;
    _customPrefabsCacheRaw = undefined;
    return true;
  } catch {
    return false;
  }
}

export function addCustomPrefab(
  entry: CustomPrefabEntry,
  bridge: PlatformBridge = getPlatformBridge(),
): CustomPrefabEntry[] {
  const list = [entry, ...loadCustomPrefabs(bridge)].slice(0, MAX_CUSTOM_PREFABS);
  saveCustomPrefabs(list, bridge);
  return list;
}

export function renameCustomPrefab(
  id: string,
  nextName: string,
  bridge: PlatformBridge = getPlatformBridge(),
): CustomPrefabEntry[] {
  const clean = nextName.trim().slice(0, 48);
  if (!clean) return loadCustomPrefabs(bridge);
  const list = loadCustomPrefabs(bridge).map((p) => (p.id === id ? { ...p, name: clean } : p));
  saveCustomPrefabs(list, bridge);
  return list;
}

export function deleteCustomPrefab(
  id: string,
  bridge: PlatformBridge = getPlatformBridge(),
): CustomPrefabEntry[] {
  const list = loadCustomPrefabs(bridge).filter((p) => p.id !== id);
  saveCustomPrefabs(list, bridge);
  return list;
}


export function drawCustomPrefabGhost(
  ctx: CanvasRenderingContext2D,
  prefabId: string,
  dx: number,
  anchorY: number,
): boolean {
  const prefab = loadCustomPrefabs().find((p) => p.id === prefabId);
  if (!prefab) return false;
  ctx.save();
  ctx.globalAlpha = 0.58;
  for (const item of prefab.items) {
    const rx = Math.max(0, Math.round(dx + item.dx));
    const ry = Math.round(anchorY + item.dy);
    ctx.fillStyle = item.color;
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 1;
    ctx.fillRect(rx, ry, item.w, item.h);
    ctx.strokeRect(rx, ry, item.w, item.h);
  }
  ctx.restore();
  return true;
}

