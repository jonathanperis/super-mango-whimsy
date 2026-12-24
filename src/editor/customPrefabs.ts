/**
 * User Custom Prefabs (Personal Stamp Library) & Built-in Prefabs renderer
 * for Super Mango Whimsy Studio.
 *
 * Persisted via PlatformBridge under `smw_custom_prefabs_v1` (localStorage on
 * web, Steam Cloud on desktop).
 */
import { FLOOR_Y } from '../level/coordinates';
import type { LevelData } from '../level/types';
import { getPlatformBridge, type PlatformBridge } from '../platform/bridge';
import { ARCHITECTURAL_PREFABS, ENTITY_CATALOG, type EntityKind } from './catalog';
import { getEntityBoundsPx, getEntityData, type EditorStore, type EntityRef } from './state';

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

function escapeXml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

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
      const obj = { ...(entry.data as Record<string, unknown>) };
      delete obj.uid;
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

function isValidCustomPrefab(x: unknown): x is CustomPrefabEntry {
  if (!x || typeof x !== 'object') return false;
  const o = x as Record<string, unknown>;
  return (
    typeof o.id === 'string' &&
    o.id.length > 0 &&
    typeof o.name === 'string' &&
    Array.isArray(o.items) &&
    o.items.length > 0
  );
}

export function loadCustomPrefabs(bridge: PlatformBridge = getPlatformBridge()): CustomPrefabEntry[] {
  try {
    const raw = bridge.readStorageSync(CUSTOM_PREFABS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(isValidCustomPrefab).map((entry) => ({
      ...entry,
      entityCount: entry.items.length,
      thumbnailDataUrl:
        typeof entry.thumbnailDataUrl === 'string' && entry.thumbnailDataUrl.startsWith('data:image/')
          ? entry.thumbnailDataUrl
          : renderPrefabThumbnailSvgDataUrl(entry.items, entry.widthPx || 64, entry.heightPx || 48),
    }));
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
  } catch {
    // ignore storage quota errors
  }
}

export function addCustomPrefab(
  entry: CustomPrefabEntry,
  bridge: PlatformBridge = getPlatformBridge(),
): CustomPrefabEntry[] {
  const list = [entry, ...loadCustomPrefabs(bridge)].slice(0, 64);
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
    const parsed = JSON.parse(rawJson) as { prefab?: unknown } | unknown;
    const candidate =
      parsed && typeof parsed === 'object' && 'prefab' in parsed
        ? (parsed as { prefab?: unknown }).prefab
        : parsed;
    if (!isValidCustomPrefab(candidate)) return null;
    const imported: CustomPrefabEntry = {
      ...candidate,
      id: safeIdSlug(candidate.name),
      createdAt: Date.now(),
      entityCount: candidate.items.length,
      thumbnailDataUrl: renderPrefabThumbnailSvgDataUrl(
        candidate.items,
        candidate.widthPx || 64,
        candidate.heightPx || 48,
      ),
    };
    addCustomPrefab(imported, bridge);
    return imported;
  } catch {
    return null;
  }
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
  head.innerHTML = `<span>My Custom Prefabs</span><span class="smw-badge">${customList.length} saved</span>`;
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
    const raw = window.prompt('Paste Custom Prefab JSON:');
    if (!raw) return;
    const imported = importCustomPrefabJson(raw);
    if (imported) {
      opts.onToast(`Imported "${imported.name}"`, 'ok');
      opts.onRefresh();
    } else {
      opts.onToast('Invalid prefab JSON', 'warn');
    }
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
    headRow.innerHTML = `<strong>${escapeXml(cp.name)}</strong><span class="smw-badge">${cp.widthPx}px · ${cp.entityCount} pcs</span>`;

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
      const next = window.prompt('Rename custom prefab:', cp.name);
      if (next && next.trim()) {
        renameCustomPrefab(cp.id, next);
        opts.onRefresh();
      }
    });

    const exportBtn = document.createElement('button');
    exportBtn.type = 'button';
    exportBtn.className = 'smw-btn smw-btn-xs';
    exportBtn.textContent = 'Export JSON';
    exportBtn.addEventListener('click', () => {
      opts.onUiClick?.();
      const json = exportCustomPrefabJson(cp);
      if (navigator.clipboard?.writeText) {
        void navigator.clipboard.writeText(json).catch(() => {});
      }
      opts.onToast(`Copied "${cp.name}" JSON`, 'ok');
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
  prefabsHeader.innerHTML = `<span>Architectural Prefabs</span><span class="smw-badge">${ARCHITECTURAL_PREFABS.length} kits</span>`;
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
        <strong>${escapeXml(p.name)}</strong>
        <span class="smw-badge">${p.widthPx}px · ${entityCount}+ pcs</span>
      </div>
      <p class="smw-prefab-desc">${escapeXml(p.description)}</p>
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
