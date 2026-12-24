/**
 * User Custom Prefabs (Personal Stamp Library) & Built-in Prefabs renderer
 * for Super Mango Whimsy Studio.
 *
 * Persisted via PlatformBridge under `smw_custom_prefabs_v1` (localStorage on
 * web, Steam Cloud on desktop).
 */
import { escapeHtml } from '../core/htmlEscape';
import { isPlainObject, PROTO_POLLUTION_KEYS, validateThumbnailDataUrl } from '../level/codecShared';
import { FLOOR_Y } from '../level/coordinates';
import type { LevelData } from '../level/types';
import { getPlatformBridge, type PlatformBridge } from '../platform/bridge';
import { ARCHITECTURAL_PREFABS, ENTITY_CATALOG, type EntityKind } from './catalog';
import { copyModalTextSafe } from './modals/modalShared';
import { getEntityBoundsPx, getEntityData, type EditorStore, type EntityRef } from './state';

let _customPrefabsRev = 0;

export function getCustomPrefabsRevision(): number {
  return _customPrefabsRev;
}

interface InlinePromptOpts {
  title: string;
  initialValue?: string;
  placeholder?: string;
  multiline?: boolean;
  maxLength?: number;
  confirmLabel?: string;
}

function openInlinePrefabPrompt(opts: InlinePromptOpts): Promise<string | null> {
  if (typeof document === 'undefined') return Promise.resolve(null);
  return new Promise<string | null>((resolve) => {
    let settled = false;
    const finish = (val: string | null) => {
      if (settled) return;
      settled = true;
      backdrop.remove();
      window.removeEventListener('keydown', onKey, true);
      resolve(val);
    };

    const backdrop = document.createElement('div');
    backdrop.className = 'smw-modal-backdrop';
    backdrop.setAttribute('data-testid', 'custom-prefab-prompt');
    backdrop.style.zIndex = '110';

    const dialog = document.createElement('div');
    dialog.className = 'smw-modal';
    dialog.setAttribute('role', 'dialog');
    dialog.setAttribute('aria-modal', 'true');
    dialog.setAttribute('aria-label', opts.title);

    const head = document.createElement('div');
    head.className = 'smw-modal-header';
    const h = document.createElement('h2');
    h.textContent = opts.title;
    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'smw-btn smw-btn-xs';
    closeBtn.textContent = 'Cancel';
    closeBtn.addEventListener('click', () => finish(null));
    head.append(h, closeBtn);

    const body = document.createElement('div');
    body.className = 'smw-modal-body';
    const field = opts.multiline ? document.createElement('textarea') : document.createElement('input');
    if (opts.multiline) {
      (field as HTMLTextAreaElement).rows = 5;
      field.className = 'smw-textarea smw-mono';
    } else {
      (field as HTMLInputElement).type = 'text';
      field.className = 'smw-input';
    }
    if (opts.placeholder) field.placeholder = opts.placeholder;
    if (opts.maxLength) field.maxLength = opts.maxLength;
    field.value = opts.initialValue ?? '';
    field.setAttribute('data-testid', 'custom-prefab-prompt-input');

    const actionsRow = document.createElement('div');
    actionsRow.style.cssText = 'display:flex;justify-content:flex-end;gap:8px;margin-top:10px;';
    const cancelBtn = document.createElement('button');
    cancelBtn.type = 'button';
    cancelBtn.className = 'smw-btn smw-btn-sm';
    cancelBtn.textContent = 'Cancel';
    cancelBtn.addEventListener('click', () => finish(null));

    const okBtn = document.createElement('button');
    okBtn.type = 'button';
    okBtn.className = 'smw-btn smw-btn-sm smw-btn-amber';
    okBtn.textContent = opts.confirmLabel ?? 'Save';
    okBtn.setAttribute('data-testid', 'custom-prefab-prompt-confirm');
    okBtn.addEventListener('click', () => finish(field.value));

    actionsRow.append(cancelBtn, okBtn);
    body.append(field, actionsRow);
    dialog.append(head, body);
    backdrop.appendChild(dialog);
    backdrop.addEventListener('click', (e) => {
      if (e.target === backdrop) finish(null);
    });

    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        finish(null);
      } else if (e.key === 'Enter' && !opts.multiline && document.activeElement === field) {
        e.preventDefault();
        finish(field.value);
      }
    };
    window.addEventListener('keydown', onKey, true);
    document.body.appendChild(backdrop);

    const bridge = getPlatformBridge();
    if (bridge.isDesktop) {
      void bridge.getSteamEnvironment().then((env) => {
        if (settled || !env?.isSteamDeck) return;
        void bridge
          .showGamepadTextInput({
            description: opts.title,
            existingText: field.value,
            maxLength: opts.maxLength ?? (opts.multiline ? 8192 : 80),
          })
          .then((val) => {
            if (!settled && typeof val === 'string') {
              field.value = val;
            }
          });
      });
    }
    field.focus();
  });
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
const MAX_PREFAB_IMPORT_CHARS = 256 * 1024;
const PREFAB_ID_RE = /^[a-zA-Z0-9_-]{1,80}$/;
const MAX_SANITIZE_DEPTH = 6;

function safeIdSlug(name: string): string {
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

export function buildCustomPrefabFromSelection(
  level: LevelData,
  refs: EntityRef[],
  name: string,
): CustomPrefabEntry | null {
  const usable = refs.filter((r) => r.kind !== 'player_start' && r.kind !== 'last_star');
  if (usable.length === 0) return null;

  const collected: Array<{ ref: EntityRef; data: unknown; x: number; y: number; w: number; h: number }> = [];
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;

  for (const ref of usable) {
    const raw = getEntityData(level, ref);
    const b = getEntityBoundsPx(level, ref);
    if (raw === null || !b) continue;
    collected.push({ ref, data: structuredClone(raw), x: b.x, y: b.y, w: b.w, h: b.h });
    if (b.x < minX) minX = b.x;
    if (b.y < minY) minY = b.y;
    if (b.x + b.w > maxX) maxX = b.x + b.w;
    if (b.y + b.h > maxY) maxY = b.y + b.h;
  }

  if (collected.length === 0 || !Number.isFinite(minX)) return null;

  const widthPx = Math.max(16, Math.round(maxX - minX));
  const heightPx = Math.max(16, Math.round(maxY - minY));
  const anchorY = Math.round(maxY);

  const items: CustomPrefabItem[] = collected.map((entry) => {
    const spec = ENTITY_CATALOG[entry.ref.kind];
    let normalizedData: unknown = entry.data;
    let dx = Math.round(entry.x - minX);
    let dy = Math.round(entry.y - anchorY);

    if (typeof entry.data === 'number') {
      normalizedData = Math.round(entry.data - minX);
      dx = Math.round(entry.data - minX);
      dy = Math.round(entry.y - anchorY);
    } else if (entry.data && typeof entry.data === 'object') {
      const obj = structuredClone(entry.data) as Record<string, unknown>;
      delete obj.uid;
      if (entry.ref.kind === 'track_rail' && Array.isArray(obj.nodes)) {
        obj.nodes = obj.nodes.map((n: any) => ({
          x: Math.round(Number(n?.x ?? 0) - minX),
          y: Math.round(Number(n?.y ?? 0) - anchorY),
        }));
      }
      if (typeof obj.x === 'number') {
        dx = Math.round(obj.x - minX);
        obj.x = dx;
      }
      if (typeof obj.pillar_x === 'number') {
        dx = Math.round(obj.pillar_x - minX);
        obj.pillar_x = dx;
      }
      if (typeof obj.y === 'number') {
        dy = Math.round(obj.y - anchorY);
        obj.y = dy;
      }
      if (typeof obj.patrol_x0 === 'number') {
        obj.patrol_x0 = Math.round(obj.patrol_x0 - minX);
      }
      if (typeof obj.patrol_x1 === 'number') {
        obj.patrol_x1 = Math.round(obj.patrol_x1 - minX);
      }
      normalizedData = obj;
    }

    return {
      kind: entry.ref.kind,
      dx,
      dy,
      w: Math.max(8, Math.round(entry.w)),
      h: Math.max(8, Math.round(entry.h)),
      color: spec?.accentColor ?? '#3ce6d2',
      data: normalizedData,
    };
  });

  const cleanName = name.trim().slice(0, 48) || 'Custom Kit';
  const accentColor = items[0]?.color ?? '#3ce6d2';
  const thumbnailDataUrl = renderPrefabThumbnailSvgDataUrl(items, widthPx, heightPx);

  return {
    id: safeIdSlug(cleanName),
    name: cleanName,
    createdAt: Date.now(),
    widthPx,
    heightPx,
    entityCount: items.length,
    accentColor,
    thumbnailDataUrl,
    items,
  };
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

function sanitizeCustomPrefabEntry(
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
  const generatedThumb = renderPrefabThumbnailSvgDataUrl(items, widthPx, heightPx);
  const safeRasterThumb = opts.forceGeneratedThumb ? undefined : validateThumbnailDataUrl(raw.thumbnailDataUrl);
  const id = opts.freshId ? safeIdSlug(rawName) : rawId;
  return {
    id,
    name: rawName,
    createdAt,
    widthPx,
    heightPx,
    entityCount: items.length,
    accentColor,
    thumbnailDataUrl: safeRasterThumb ?? generatedThumb,
    items,
  };
}

export function loadCustomPrefabs(bridge: PlatformBridge = getPlatformBridge()): CustomPrefabEntry[] {
  try {
    const raw = bridge.readStorageSync(CUSTOM_PREFABS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    const out: CustomPrefabEntry[] = [];
    for (let i = 0; i < parsed.length && out.length < MAX_CUSTOM_PREFABS; i++) {
      const clean = sanitizeCustomPrefabEntry(parsed[i]);
      if (clean) out.push(clean);
    }
    return out;
  } catch {
    return [];
  }
}

export function saveCustomPrefabs(
  list: CustomPrefabEntry[],
  bridge: PlatformBridge = getPlatformBridge(),
): void {
  try {
    bridge.writeStorageSync(CUSTOM_PREFABS_STORAGE_KEY, JSON.stringify(list));
    _customPrefabsRev += 1;
  } catch {
    // ignore storage quota errors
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

export function exportCustomPrefabJson(entry: CustomPrefabEntry): string {
  return JSON.stringify(
    {
      format: 'smw-custom-prefab-v1',
      prefab: entry,
    },
    null,
    2,
  );
}

export function importCustomPrefabJson(
  rawJson: string,
  bridge: PlatformBridge = getPlatformBridge(),
): CustomPrefabEntry | null {
  try {
    if (typeof rawJson !== 'string' || !rawJson.trim() || rawJson.length > MAX_PREFAB_IMPORT_CHARS) {
      return null;
    }
    const parsed = JSON.parse(rawJson) as { prefab?: unknown } | unknown;
    const candidate =
      isPlainObject(parsed) && 'prefab' in parsed
        ? parsed.prefab
        : parsed;
    const imported = sanitizeCustomPrefabEntry(candidate, {
      freshId: true,
      forceGeneratedThumb: true,
    });
    if (!imported) return null;
    addCustomPrefab(imported, bridge);
    return imported;
  } catch {
    return null;
  }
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

export interface PrefabSectionRenderOptions {
  store: EditorStore;
  locked: boolean;
  lastCamXPx: number;
  onUiClick?: () => void;
  onEntityAudioCue?: (cue: 'place' | 'erase' | 'undo' | 'redo' | 'assist' | 'prefab') => void;
  onToast: (msg: string, variant?: 'default' | 'ok' | 'warn') => void;
  onSaveSelectionAsPrefab?: () => void;
  onRefresh: () => void;
}

export function renderCustomPrefabsSection(
  container: HTMLElement,
  opts: PrefabSectionRenderOptions,
): void {
  const customList = loadCustomPrefabs();
  const hasUsableSel = opts.store.selection.some(
    (r) => r.kind !== 'player_start' && r.kind !== 'last_star',
  );

  const head = document.createElement('div');
  head.className = 'smw-rail-section-head';
  const headLabel = document.createElement('span');
  headLabel.textContent = 'My Custom Prefabs';
  const headBadge = document.createElement('span');
  headBadge.className = 'smw-badge';
  headBadge.textContent = `${customList.length} saved`;
  head.append(headLabel, headBadge);
  container.appendChild(head);

  const bar = document.createElement('div');
  bar.className = 'smw-btn-grid-2 smw-custom-prefab-toolbar';

  const saveBtn = document.createElement('button');
  saveBtn.type = 'button';
  saveBtn.className = 'smw-btn smw-btn-xs smw-btn-cyan';
  saveBtn.textContent = 'Save Selection';
  saveBtn.setAttribute('data-testid', 'custom-prefab-save-btn');
  if (opts.locked || !hasUsableSel) saveBtn.disabled = true;
  saveBtn.addEventListener('click', () => {
    opts.onSaveSelectionAsPrefab?.();
  });

  const importBtn = document.createElement('button');
  importBtn.type = 'button';
  importBtn.className = 'smw-btn smw-btn-xs';
  importBtn.textContent = 'Import JSON';
  importBtn.setAttribute('data-testid', 'custom-prefab-import-btn');
  if (opts.locked) importBtn.disabled = true;
  importBtn.addEventListener('click', () => {
    opts.onUiClick?.();
    void openInlinePrefabPrompt({
      title: 'Import Custom Prefab JSON',
      placeholder: '{"name":"My Stamp","items":[...]}',
      multiline: true,
      confirmLabel: 'Import',
    }).then((raw) => {
      if (!raw) return;
      const imported = importCustomPrefabJson(raw);
      if (imported) {
        _customPrefabsRev += 1;
        opts.onToast(`Imported "${imported.name}"`, 'ok');
        opts.onRefresh();
      } else {
        opts.onToast('Invalid prefab JSON', 'warn');
      }
    });
  });

  bar.append(saveBtn, importBtn);
  container.appendChild(bar);

  if (customList.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'smw-rail-note';
    empty.textContent = 'Select 1+ entities and click Save Selection to build reusable personal stamps.';
    container.appendChild(empty);
    return;
  }

  const listEl = document.createElement('div');
  listEl.className = 'smw-prefab-list';

  for (const cp of customList) {
    const armed = opts.store.tool === 'prefab' && opts.store.activePrefabId === cp.id;
    const card = document.createElement('div');
    card.className = `smw-prefab-card smw-custom-prefab-card${armed ? ' active' : ''}`;
    card.setAttribute('data-testid', `custom-prefab-${cp.id}`);
    card.style.setProperty('--prefab-accent', cp.accentColor);

    const thumb = document.createElement('img');
    thumb.className = 'smw-custom-prefab-thumb';
    thumb.src = cp.thumbnailDataUrl;
    thumb.alt = `${cp.name} preview`;
    thumb.draggable = false;

    const headRow = document.createElement('div');
    headRow.className = 'smw-prefab-head';
    const titleEl = document.createElement('strong');
    titleEl.textContent = cp.name;
    const metaEl = document.createElement('span');
    metaEl.className = 'smw-badge';
    metaEl.textContent = `${cp.widthPx}px · ${cp.entityCount} pcs`;
    headRow.append(titleEl, metaEl);

    const primaryRow = document.createElement('div');
    primaryRow.className = 'smw-btn-grid-2';

    const armBtn = document.createElement('button');
    armBtn.type = 'button';
    armBtn.className = `smw-btn smw-btn-xs${armed ? ' smw-btn-cyan' : ''}`;
    armBtn.textContent = armed ? 'Armed' : 'Arm Stamp';
    if (opts.locked) armBtn.disabled = true;
    armBtn.addEventListener('click', () => {
      opts.onUiClick?.();
      opts.store.setActivePrefabId(cp.id);
      opts.store.setTool('prefab');
    });

    const stampBtn = document.createElement('button');
    stampBtn.type = 'button';
    stampBtn.className = 'smw-btn smw-btn-xs smw-btn-amber';
    stampBtn.textContent = 'Stamp at View';
    if (opts.locked) stampBtn.disabled = true;
    stampBtn.addEventListener('click', () => {
      const targetX = Math.max(48, Math.round(opts.lastCamXPx - cp.widthPx * 0.5));
      opts.store.stampPrefab(cp.id, targetX, FLOOR_Y);
      if (opts.onEntityAudioCue) opts.onEntityAudioCue('prefab');
      else opts.onUiClick?.();
      opts.onToast(`Stamped ${cp.name}`, 'ok');
    });
    primaryRow.append(armBtn, stampBtn);

    const utilRow = document.createElement('div');
    utilRow.className = 'smw-custom-prefab-actions';

    const renameBtn = document.createElement('button');
    renameBtn.type = 'button';
    renameBtn.className = 'smw-btn smw-btn-xs';
    renameBtn.textContent = 'Rename';
    renameBtn.addEventListener('click', () => {
      opts.onUiClick?.();
      void openInlinePrefabPrompt({
        title: 'Rename Custom Prefab',
        initialValue: cp.name,
        placeholder: 'Prefab name',
        maxLength: 60,
        confirmLabel: 'Rename',
      }).then((next) => {
        if (next && next.trim()) {
          renameCustomPrefab(cp.id, next);
          _customPrefabsRev += 1;
          opts.onRefresh();
        }
      });
    });

    const exportBtn = document.createElement('button');
    exportBtn.type = 'button';
    exportBtn.className = 'smw-btn smw-btn-xs';
    exportBtn.textContent = 'Export JSON';
    exportBtn.addEventListener('click', () => {
      opts.onUiClick?.();
      const json = exportCustomPrefabJson(cp);
      void copyModalTextSafe(json).then(() => {
        opts.onToast(`Copied "${cp.name}" JSON`, 'ok');
      });
    });

    const delBtn = document.createElement('button');
    delBtn.type = 'button';
    delBtn.className = 'smw-btn smw-btn-xs smw-btn-danger';
    delBtn.textContent = 'Delete';
    delBtn.addEventListener('click', () => {
      opts.onUiClick?.();
      deleteCustomPrefab(cp.id);
      if (opts.store.activePrefabId === cp.id) {
        opts.store.setActivePrefabId(ARCHITECTURAL_PREFABS[0].id);
      }
      opts.onToast(`Deleted "${cp.name}"`, 'default');
      opts.onRefresh();
    });

    utilRow.append(renameBtn, exportBtn, delBtn);
    card.append(thumb, headRow, primaryRow, utilRow);
    listEl.appendChild(card);
  }

  container.appendChild(listEl);
}

export function renderBuiltInPrefabsSection(
  container: HTMLElement,
  opts: PrefabSectionRenderOptions,
): void {
  const prefabsHeader = document.createElement('div');
  prefabsHeader.className = 'smw-rail-section-head';
  const prefabsLabel = document.createElement('span');
  prefabsLabel.textContent = 'Architectural Prefabs';
  const prefabsBadge = document.createElement('span');
  prefabsBadge.className = 'smw-badge';
  prefabsBadge.textContent = `${ARCHITECTURAL_PREFABS.length} kits`;
  prefabsHeader.append(prefabsLabel, prefabsBadge);
  container.appendChild(prefabsHeader);

  const intro = document.createElement('div');
  intro.className = 'smw-rail-note';
  intro.textContent = 'Arm a multi-entity prefab to stamp on click, or stamp directly at the current camera view.';
  container.appendChild(intro);

  const list = document.createElement('div');
  list.className = 'smw-prefab-list';

  for (const p of ARCHITECTURAL_PREFABS) {
    const armed = opts.store.tool === 'prefab' && opts.store.activePrefabId === p.id;
    const card = document.createElement('div');
    card.className = `smw-prefab-card${armed ? ' active' : ''}`;
    card.setAttribute('data-testid', `prefab-${p.id}`);
    card.style.setProperty('--prefab-accent', p.accentColor);

    const entityCount =
      (p.platforms?.length ?? 0) +
      (p.bridges?.length ?? 0) +
      (p.float_platforms?.length ?? 0) +
      (p.rails?.length ?? 0) +
      (p.coins?.length ?? 0) +
      (p.axe_traps?.length ?? 0) +
      (p.circular_saws?.length ?? 0) +
      (p.vines?.length ?? 0) +
      (p.ladders?.length ?? 0) +
      (p.ropes?.length ?? 0);

    card.innerHTML = `
      <div class="smw-prefab-head">
        <strong>${escapeHtml(p.name)}</strong>
        <span class="smw-badge">${p.widthPx}px · ${entityCount}+ pcs</span>
      </div>
      <p class="smw-prefab-desc">${escapeHtml(p.description)}</p>
    `;

    const row = document.createElement('div');
    row.className = 'smw-btn-grid-2';

    const armBtn = document.createElement('button');
    armBtn.type = 'button';
    armBtn.className = `smw-btn smw-btn-xs${armed ? ' smw-btn-cyan' : ''}`;
    armBtn.textContent = armed ? 'Armed (Click Canvas)' : 'Arm Stamp Tool';
    if (opts.locked) {
      armBtn.disabled = true;
      armBtn.setAttribute('aria-disabled', 'true');
    }
    armBtn.addEventListener('click', () => {
      opts.onUiClick?.();
      opts.store.setActivePrefabId(p.id);
      opts.store.setTool('prefab');
    });

    const stampNowBtn = document.createElement('button');
    stampNowBtn.type = 'button';
    stampNowBtn.className = 'smw-btn smw-btn-xs smw-btn-amber';
    stampNowBtn.textContent = 'Stamp at View';
    if (opts.locked) {
      stampNowBtn.disabled = true;
      stampNowBtn.setAttribute('aria-disabled', 'true');
    }
    stampNowBtn.addEventListener('click', () => {
      const targetX = Math.max(48, Math.round(opts.lastCamXPx - p.widthPx * 0.5));
      opts.store.stampPrefab(p.id, targetX, FLOOR_Y);
      if (opts.onEntityAudioCue) opts.onEntityAudioCue('prefab');
      else opts.onUiClick?.();
      opts.onToast(`Stamped ${p.name}`, 'ok');
    });

    row.append(armBtn, stampNowBtn);
    card.appendChild(row);
    list.appendChild(card);
  }

  container.appendChild(list);
}
