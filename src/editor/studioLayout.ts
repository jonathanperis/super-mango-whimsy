/**
 * Persisted Studio workspace layout preferences (`smw_studio_layout_v1`),
 * synced through PlatformBridge (localStorage on web, Steam Cloud on desktop).
 */
import { getPlatformBridge, type PlatformBridge } from '../platform/bridge';

export const STUDIO_LAYOUT_STORAGE_KEY = 'smw_studio_layout_v1';

export type PersistedViewMode = 'split' | '2d' | '3d';

export interface StudioLayoutPrefs {
  splitRatio: number;
  viewMode: PersistedViewMode;
  leftCollapsed: boolean;
  rightCollapsed: boolean;
  showRulers: boolean;
  direct3dEdit: boolean;
}

export const DEFAULT_STUDIO_LAYOUT_PREFS: StudioLayoutPrefs = {
  splitRatio: 0.5,
  viewMode: 'split',
  leftCollapsed: false,
  rightCollapsed: false,
  showRulers: true,
  direct3dEdit: true,
};

function clampSplitRatio(v: unknown): number {
  const n = Number(v);
  if (!Number.isFinite(n)) return DEFAULT_STUDIO_LAYOUT_PREFS.splitRatio;
  return Math.max(0.22, Math.min(0.78, n));
}

function normalizeViewMode(v: unknown): PersistedViewMode {
  return v === '2d' || v === '3d' || v === 'split' ? v : DEFAULT_STUDIO_LAYOUT_PREFS.viewMode;
}

export function loadStudioLayoutPrefs(bridge: PlatformBridge = getPlatformBridge()): StudioLayoutPrefs {
  try {
    const raw = bridge.readStorageSync(STUDIO_LAYOUT_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_STUDIO_LAYOUT_PREFS };
    const parsed = JSON.parse(raw) as Partial<StudioLayoutPrefs> | null;
    if (!parsed || typeof parsed !== 'object') return { ...DEFAULT_STUDIO_LAYOUT_PREFS };
    return {
      splitRatio: clampSplitRatio(parsed.splitRatio),
      viewMode: normalizeViewMode(parsed.viewMode),
      leftCollapsed:
        typeof parsed.leftCollapsed === 'boolean'
          ? parsed.leftCollapsed
          : DEFAULT_STUDIO_LAYOUT_PREFS.leftCollapsed,
      rightCollapsed:
        typeof parsed.rightCollapsed === 'boolean'
          ? parsed.rightCollapsed
          : DEFAULT_STUDIO_LAYOUT_PREFS.rightCollapsed,
      showRulers:
        typeof parsed.showRulers === 'boolean'
          ? parsed.showRulers
          : DEFAULT_STUDIO_LAYOUT_PREFS.showRulers,
      direct3dEdit:
        typeof parsed.direct3dEdit === 'boolean'
          ? parsed.direct3dEdit
          : DEFAULT_STUDIO_LAYOUT_PREFS.direct3dEdit,
    };
  } catch {
    return { ...DEFAULT_STUDIO_LAYOUT_PREFS };
  }
}

export function saveStudioLayoutPrefs(
  patch: Partial<StudioLayoutPrefs>,
  bridge: PlatformBridge = getPlatformBridge(),
): StudioLayoutPrefs {
  const cur = loadStudioLayoutPrefs(bridge);
  const next: StudioLayoutPrefs = {
    splitRatio: patch.splitRatio !== undefined ? clampSplitRatio(patch.splitRatio) : cur.splitRatio,
    viewMode: patch.viewMode !== undefined ? normalizeViewMode(patch.viewMode) : cur.viewMode,
    leftCollapsed: typeof patch.leftCollapsed === 'boolean' ? patch.leftCollapsed : cur.leftCollapsed,
    rightCollapsed: typeof patch.rightCollapsed === 'boolean' ? patch.rightCollapsed : cur.rightCollapsed,
    showRulers: typeof patch.showRulers === 'boolean' ? patch.showRulers : cur.showRulers,
    direct3dEdit: typeof patch.direct3dEdit === 'boolean' ? patch.direct3dEdit : cur.direct3dEdit,
  };
  try {
    bridge.writeStorageSync(STUDIO_LAYOUT_STORAGE_KEY, JSON.stringify(next));
  } catch {
    // ignore storage quota errors
  }
  return next;
}
