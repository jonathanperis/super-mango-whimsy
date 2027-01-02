/**
 * Super Mango Whimsy — Pro Studio DOM Shell driving Blood + Fletch Wasm32 (zero Three.js).
 */
import { BlueprintCanvas } from '../editor/canvas2d';
import {
  applyInitialAutoConnect,
  applyPlaceCreateDrag,
  isDragSizableKind,
  type PlaceDragContext,
} from '../editor/canvas/dragTools';
import {
  ARCHITECTURAL_PREFABS,
  ENTITY_CATALOG,
  ENTITY_KINDS,
  STARTER_TEMPLATES,
  cloneLevelData,
  cloneWorld1Phase,
  type EntityKind,
} from '../editor/catalog';
import {
  StudioChrome,
  type ShareLinksBundle,
  type StudioHostActions,
  type StudioViewMode,
} from '../editor/chrome';
import {
  ClearCheckTracker,
  computeClearCheckDigest,
  isDigestPersistedVerified,
} from '../editor/clearCheck';
import type { ComposerSegmentId, CourseRecipeId } from '../editor/composer';
import {
  addCustomPrefab,
  deleteCustomPrefab,
  loadCustomPrefabs,
} from '../editor/customPrefabs';
import type {
  EndlessRunSnapshot,
  EndlessStageEntry,
  EndlessWorkshopRunner,
} from '../editor/endlessWorkshop';
import type { GamepadStudioController } from '../editor/gamepadStudio';
import { analyzePacingByScreen, auditLevelReachability } from '../editor/pacingAnalyzer';
import { CoursePackRunner, computePackVerifySignature } from '../editor/packRunner';
import {
  EditorStore,
  ensureEntityUid,
  findEntityRefByUid,
  searchEntities,
  type CameraBookmarkSlot,
  type EntityRef,
  type GhostPoint,
  type ToolMode,
} from '../editor/state';
import { loadStudioLayoutPrefs, saveStudioLayoutPrefs } from '../editor/studioLayout';
import type { CameraPresetId, Viewport3DStats } from '../editor/viewportTypes';
import {
  buildCreatorContinueUrl,
  buildPlayShareUrl,
  createBlankLevel,
  decodeLevelShareCode,
  encodeLevelShareCode,
  encodeLevelShareCodeSync,
  exportLevelAsJson,
  exportLevelAsTypeScript,
  importLevelFromJson,
  listSavedStages,
  loadAutosaveDraft,
  loadStageFromLibrary,
  markStageVerified,
  saveAutosaveDraft,
  saveStageToLibrary,
  setStageWorkshopFileId,
  wasLastLibrarySaveOk,
  type ExportTypeScriptOptions,
  type SavedStageEntry,
} from '../level/codec';
import {
  computeCreatorSeal,
  ensureLevelCreatorSeal,
  extractEditKeyFromUrl,
  stripEditKeyFromWindowUrl,
  verifyCreatorOwnership,
} from '../level/creatorAuth';
import { CLEAR_CONDITION_META, evaluateClearCondition } from '../level/clearConditions';
import { FLOOR_Y, worldWidthPx } from '../level/coordinates';
import {
  buildPackPlayUrl,
  decodePackShareCode,
  importPackFromJson,
  loadPackFromLibrary,
  normalizeCoursePack,
  savePackToLibrary,
  setPackWorkshopFileId,
  type CoursePack,
} from '../level/packCodec';
import type { LevelData, LightingPreset, QualityTier } from '../level/types';
import { getAssetRoot } from '../core/assetBase';
import { getPlatformBridge, shouldRegisterServiceWorker } from '../platform/bridge';
import { GpuPerfOverlay, type GpuFrameTelemetry } from './gpuProfiler';
import {
  recordStudioSave,
  recordStudioVerified,
  recordWorkshopPublished,
  recordWorkshopRemixed,
  updateEndlessRichPresence,
  updateStudioRichPresence,
} from '../platform/steamProgress';
import { bootBloodWeb, type BloodHudSnapshot, type BloodWebController } from './shell';
import {
  BloodStudioGizmoOverlay,
  cameraPresetToIndex,
  computeBloodEditCamX,
  getBloodCameraPreset,
} from './studioGizmos';

declare global {
  interface Window {
    __EDITOR_READY__?: boolean;
    __EDITOR_ERROR__?: string;
    __EDITOR_API__?: {
      getStats: () => Record<string, unknown>;
      getLevel: () => LevelData;
      loadTemplate: (id: string) => boolean;
      resetEmptyStage: (meta?: Partial<LevelData>) => void;
      updateEntity: (ref: EntityRef, patch: Record<string, unknown>) => boolean;
      updateLevelMeta: (patch: Partial<LevelData>) => void;
      setLighting: (preset: LightingPreset) => void;
      computeBalanceReport: () => ReturnType<EditorStore['computeBalanceReport']>;
      exportTypeScript: (opts?: ExportTypeScriptOptions) => string;
      setViewMode: (mode: StudioViewMode) => void;
      setTool: (tool: ToolMode) => void;
      setBrush: (kind: EntityKind) => void;
      addEntity: (
        kind: EntityKind,
        x: number,
        y: number,
        overrides?: Record<string, unknown>,
      ) => EntityRef | null;
      stampCoinArc: (
        x0: number,
        y0: number,
        x1: number,
        y1: number,
        count?: number,
        arcHeightPx?: number,
      ) => EntityRef[];
      connectWire: (
        fromRef: EntityRef,
        toRef: EntityRef,
        action?: 'reveal' | 'hide' | 'toggle' | 'activate_track',
      ) => unknown;
      addTrackNode: (trackIndex: number, x: number, y: number) => boolean;
      attachToParent: (riderRef: EntityRef, parentRef: EntityRef) => boolean;
      stampPrefab: (prefabId: string, xPx: number, yPx?: number) => EntityRef[];
      saveSelectionAsCustomPrefab: (name?: string) => Promise<ReturnType<typeof loadCustomPrefabs>[number] | null>;
      getCustomPrefabs: () => ReturnType<typeof loadCustomPrefabs>;
      deleteCustomPrefab: (id: string) => ReturnType<typeof loadCustomPrefabs>;
      undo: () => boolean;
      redo: () => boolean;
      runValidation: () => ReturnType<EditorStore['runValidationNow']>;
      applyAutoResolve: () => number;
      saveToLibrary: () => SavedStageEntry | null;
      exportShareLinks: () => Promise<ShareLinksBundle>;
      exportShareCardBlob: (opts?: { use3dShot?: boolean }) => Promise<{
        width: number;
        height: number;
        sizeBytes: number;
      }>;
      toggleMute: () => boolean;
      startPlaytest: (pos?: { x: number; y: number }) => Promise<void>;
      stopPlaytest: () => GhostPoint[];
      stopPlaytestAtCurrentPos: () => { ghost: GhostPoint[]; lastPos: { x: number; y: number } | null };
      setPhysicsDebugEnabled: (enabled: boolean) => void;
      setPlayTimeScale: (scale: 1 | 0.5 | 0.25) => void;
      stepPlaySingleFrame: () => boolean;
      getLastPausedPlayPos: () => { x: number; y: number } | null;
      getPacingAnalysis: () => ReturnType<typeof analyzePacingByScreen>;
      runReachabilityAudit: () => ReturnType<typeof auditLevelReachability>;
      openRadialWheel: () => void;
      wait3dReady: () => Promise<void>;
      get3dStats: () => Viewport3DStats;
      appendSegment: (segmentId: ComposerSegmentId, insertAtX?: number) => ReturnType<EditorStore['appendComposerSegment']>;
      generateCourse: (recipeId: CourseRecipeId) => Promise<LevelData>;
      searchEntities: (query: string) => ReturnType<typeof searchEntities>;
      buildPackShareUrl: (name: string, stages?: LevelData[]) => Promise<string>;
      getCreatorAccess: () => {
        sealed: boolean;
        isCreator: boolean;
        isLocked: boolean;
        creatorSeal: string | null;
        creatorName: string | null;
      };
      unlockWithCreatorKey: (key: string) => boolean;
      setCameraPreset: (id: CameraPresetId, snap?: boolean) => void;
      getCameraPreset: () => CameraPresetId;
      capture3dSnapshot: (w?: number, h?: number) => string | null;
      getHistoryTimeline: () => ReturnType<EditorStore['getHistoryTimeline']>;
      jumpToHistory: (index: number) => boolean;
      setRulersVisible: (visible: boolean) => void;
      isRulersVisible: () => boolean;
      setCameraBookmark: (slot: CameraBookmarkSlot, label?: string) => ReturnType<BlueprintCanvas['setCameraBookmarkFromCurrent']>;
      jumpToCameraBookmark: (slot: CameraBookmarkSlot) => boolean;
      getPwaStatus: () => {
        hasManifestLink: boolean;
        manifestHref: string | null;
        swSupported: boolean;
        swControlled: boolean;
        swScope: string | null;
      };
      setDirectEdit3d: (enabled: boolean) => void;
      isDirectEdit3d: () => boolean;
      get3dGizmoState: () => {
        hasSelectionBox: boolean;
        handleCount: number;
        hasBrushGhost: boolean;
        visualDragActive: boolean;
      };
      startEndlessWorkshop: () => Promise<EndlessRunSnapshot | null>;
      stopEndlessWorkshop: () => void;
      getEndlessSnapshot: () => EndlessRunSnapshot | null;
      completeEndlessStage: (timeSec?: number, coinsCollected?: number) => EndlessRunSnapshot | null;
    };
  }
}

const STUDIO_QUALITY_KEY = 'smw_studio_quality_v1';
const STUDIO_BEST_CLEAR_KEY = 'smw_studio_best_clears_v1';
const CREATOR_LOCKED_TOAST = 'Only the creator can edit or export this shared phase.';
const VALID_QUALITIES = new Set<string>(['cinematic', 'ultra', 'high', 'balanced']);
const TOOL_HOTKEYS: readonly ToolMode[] = [
  'select',
  'place',
  'paint',
  'coin_arc',
  'prefab',
  'erase',
  'pan',
];
const WIRE_SOURCE_SET = new Set<EntityKind>(['p_switch', 'key', 'sensor_zone']);
const LIGHTING_PRESET_INDEX: Record<string, number> = {
  sunny: 0,
  misty_dawn: 1,
  golden_hour: 2,
  twilight_dusk: 3,
  alpenglow_sunset: 4,
};

const GRID_CYCLE: ReadonlyArray<48 | 16 | 8 | 0> = [48, 16, 8, 0];
const KNOWN_WORLD1_KEYS = new Set([
  '1-1', '1-2', '1-3', '1-4', '1-5',
  'w1_p1', 'w1_p2', 'w1_p3', 'w1_p4', 'w1_p5',
]);

function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable;
}

function countLevelEntities(level: LevelData): number {
  let count = 0;
  if (level.last_star) count++;
  if (level.wonder_flower) count++;
  if (level.wonder_seed) count++;
  const arrays = [
    level.floor_gaps, level.rails, level.platforms, level.coins,
    level.star_yellows, level.star_greens, level.star_reds,
    level.spiders, level.jumping_spiders, level.birds, level.faster_birds,
    level.fish, level.faster_fish, level.axe_traps, level.circular_saws,
    level.spike_rows, level.spike_platforms, level.spike_blocks,
    level.blue_flames, level.fire_flames, level.float_platforms, level.bridges,
    level.bouncepads_small, level.bouncepads_medium, level.bouncepads_high,
    level.vines, level.ladders, level.ropes, level.checkpoints,
    level.wonder_coins, level.wonder_buds, level.secret_stashes,
    level.keys, level.p_switches,
  ];
  for (const arr of arrays) {
    if (Array.isArray(arr)) count += arr.length;
  }
  return count;
}

function resolveTemplateByIdSync(idOrKey: string): LevelData | null {
  const norm = idOrKey.trim().toLowerCase();
  if (!norm) return null;
  const starter = STARTER_TEMPLATES.find(
    (t) =>
      t.id.toLowerCase() === norm ||
      t.name.toLowerCase() === norm ||
      t.level.id.toLowerCase() === norm ||
      (t.level.phaseCode && t.level.phaseCode.toLowerCase() === norm),
  );
  if (starter) return structuredClone(starter.level);
  if (KNOWN_WORLD1_KEYS.has(norm)) return createRemixCopy(cloneWorld1Phase(norm));
  return null;
}

async function resolveTemplateByIdAsync(idOrKey: string): Promise<LevelData | null> {
  const syncMatch = resolveTemplateByIdSync(idOrKey);
  if (syncMatch) return syncMatch;
  const norm = idOrKey.trim().toLowerCase();
  if (!norm) return null;
  const { findCampaignStage } = await import('../level/worlds');
  const campaignMatch = findCampaignStage(norm);
  if (campaignMatch) return createRemixCopy(cloneLevelData(campaignMatch));
  return null;
}

function createRemixCopy(source: LevelData): LevelData {
  const base = cloneLevelData(source);
  delete base.creatorSeal;
  delete base.creatorName;
  const baseName = (base.name || 'Shared Phase').replace(/\s+\(Remix\)$/i, '');
  base.id = `remix_${Date.now().toString(36)}`;
  base.name = `${baseName} (Remix)`;
  return base;
}

function slugifyFilename(name: string): string {
  const clean = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return clean || 'mango-studio-stage';
}

function moodToIndex(level: LevelData): number {
  const key = String(level.defaultLighting || 'sunny');
  return LIGHTING_PRESET_INDEX[key] ?? 0;
}

function loadStudioQuality(): QualityTier {
  try {
    const raw = getPlatformBridge().readStorageSync(STUDIO_QUALITY_KEY);
    return raw && VALID_QUALITIES.has(raw) ? (raw as QualityTier) : 'high';
  } catch {
    return 'high';
  }
}

function saveStudioQuality(tier: QualityTier): void {
  try {
    getPlatformBridge().writeStorageSync(STUDIO_QUALITY_KEY, tier);
  } catch {
    // Ignore storage errors
  }
}

function computeBestClearKey(level: LevelData): string {
  return computeClearCheckDigest(level);
}

function loadBestClearTimes(): Record<string, number> {
  try {
    const raw = getPlatformBridge().readStorageSync(STUDIO_BEST_CLEAR_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    const out: Record<string, number> = {};
    if (parsed && typeof parsed === 'object') {
      for (const [k, v] of Object.entries(parsed)) {
        if (typeof v === 'number' && Number.isFinite(v) && v > 0) out[k] = v;
      }
    }
    return out;
  } catch {
    return {};
  }
}

function saveBestClearTimes(map: Record<string, number>): void {
  try {
    getPlatformBridge().writeStorageSync(STUDIO_BEST_CLEAR_KEY, JSON.stringify(map));
  } catch {
    // Ignore storage errors
  }
}

function downloadTextFile(filename: string, text: string, mime = 'application/json'): void {
  const url = URL.createObjectURL(new Blob([text], { type: mime }));
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

async function copyToClipboard(text: string): Promise<string> {
  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return text;
    } catch {
      // Fall back to execCommand below when permissions deny Clipboard API
    }
  }
  if (typeof document !== 'undefined') {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', 'true');
    ta.style.position = 'fixed';
    ta.style.left = '-9999px';
    document.body.appendChild(ta);
    ta.select();
    try {
      document.execCommand('copy');
    } catch {
      // Ignore copy errors in restricted/headless contexts
    } finally {
      document.body.removeChild(ta);
    }
  }
  return text;
}

function stripShareParamsFromWindowUrl(): void {
  if (typeof window === 'undefined' || !window.location || typeof window.history?.replaceState !== 'function') return;
  try {
    const parsed = new URL(window.location.href);
    let changed = false;
    for (const key of ['level', 'pack', 'editKey']) {
      if (parsed.searchParams.has(key)) {
        parsed.searchParams.delete(key);
        changed = true;
      }
    }
    if (parsed.hash) {
      const rawHash = parsed.hash.replace(/^#\??/, '');
      if (/(?:^|&)(?:level|pack|editKey)=/i.test(rawHash)) {
        const hp = new URLSearchParams(rawHash);
        hp.delete('level');
        hp.delete('pack');
        hp.delete('editKey');
        const nextHashStr = hp.toString();
        parsed.hash = nextHashStr ? `#${nextHashStr}` : '';
        changed = true;
      }
    }
    if (!changed) return;
    window.history.replaceState(
      window.history.state ?? null,
      '',
      `${parsed.pathname}${parsed.search}${parsed.hash}`,
    );
  } catch {
    // Ignore URL rewrite errors in restricted contexts
  }
}

async function resolveInitialLevel(): Promise<{
  level: LevelData;
  loadedPack?: CoursePack;
  candidateEditKey: string | null;
  notice?: { msg: string; variant: 'default' | 'ok' | 'warn' };
}> {
  const rawHref = window.location.href;
  const candidateEditKey = extractEditKeyFromUrl(rawHref);
  if (candidateEditKey !== null || /[?&#]editKey=/i.test(rawHref)) {
    stripEditKeyFromWindowUrl();
  }

  const params = new URLSearchParams(window.location.search);
  const hashRaw = window.location.hash || '';
  const hasLevelParam = params.has('level') || /^#\??(?:.*&)?level=/i.test(hashRaw);
  const hasPackParam = params.has('pack') || /^#\??(?:.*&)?pack=/i.test(hashRaw);

  if (hasLevelParam) {
    try {
      const decoded = await decodeLevelShareCode(rawHref);
      return {
        level: decoded,
        candidateEditKey,
        notice: { msg: `Loaded shared stage "${decoded.name}"`, variant: 'ok' },
      };
    } catch (err) {
      const detail = err instanceof Error ? err.message : 'invalid link';
      return {
        level: createRemixCopy(cloneWorld1Phase('1-1')),
        candidateEditKey,
        notice: { msg: `Invalid share link (${detail}) — loaded 1-1 Remix`, variant: 'warn' },
      };
    }
  }

  if (hasPackParam) {
    try {
      const pack = await decodePackShareCode(rawHref);
      if (pack.stages.length > 0) {
        const stage0 = cloneLevelData(pack.stages[0]);
        return {
          level: stage0,
          loadedPack: pack,
          candidateEditKey,
          notice: {
            msg: `Loaded Pack "${pack.name}" (Stage 1/${pack.stages.length}: "${stage0.name}")`,
            variant: 'ok',
          },
        };
      }
      return {
        level: createRemixCopy(cloneWorld1Phase('1-1')),
        candidateEditKey,
        notice: {
          msg: 'Pack share link contains no stages — loaded 1-1 Remix',
          variant: 'warn',
        },
      };
    } catch (err) {
      const detail = err instanceof Error ? err.message : 'invalid pack link';
      return {
        level: createRemixCopy(cloneWorld1Phase('1-1')),
        candidateEditKey,
        notice: { msg: `Invalid pack share link (${detail}) — loaded 1-1 Remix`, variant: 'warn' },
      };
    }
  }

  const templateParam = (params.get('template') || '').trim();
  if (templateParam) {
    const templated = await resolveTemplateByIdAsync(templateParam);
    if (templated) {
      return {
        level: templated,
        candidateEditKey,
        notice: { msg: `Loaded template "${templated.name}"`, variant: 'ok' },
      };
    }
  }

  const stageParam = (params.get('stage') ?? (params.get('world') ? `${params.get('world')}-1` : '')).trim();
  if (stageParam) {
    const { findCampaignStage } = await import('../level/worlds');
    const campaignStage = findCampaignStage(stageParam);
    if (campaignStage) {
      return {
        level: cloneLevelData(campaignStage),
        candidateEditKey,
        notice: { msg: `Loaded "${campaignStage.name}"`, variant: 'ok' },
      };
    }
  }

  const draft = loadAutosaveDraft();
  if (draft) {
    return {
      level: draft,
      candidateEditKey,
      notice: { msg: `Restored autosave draft "${draft.name}"`, variant: 'default' },
    };
  }

  return {
    level: createRemixCopy(cloneWorld1Phase('1-1')),
    candidateEditKey,
  };
}

let registeredSwScope: string | null = null;

function collectStudioWarmUrls(assetBase: string): string[] {
  if (typeof document === 'undefined' || typeof window === 'undefined') return [];
  const rawUrls: string[] = [];
  document
    .querySelectorAll(
      'script[src], link[rel="stylesheet"][href], link[rel="modulepreload"][href], link[rel="manifest"][href]',
    )
    .forEach((el) => {
      const val = el.getAttribute('src') || el.getAttribute('href');
      if (val) rawUrls.push(val);
    });
  if (typeof performance !== 'undefined' && typeof performance.getEntriesByType === 'function') {
    for (const entry of performance.getEntriesByType('resource')) {
      const name = (entry as PerformanceResourceTiming)?.name;
      if (!name) continue;
      try {
        const resolved = new URL(name, window.location.href);
        if (resolved.origin === window.location.origin && resolved.pathname.includes('/assets/')) {
          rawUrls.push(resolved.href);
        }
      } catch {
        // Ignore malformed timing URLs
      }
    }
  }
  rawUrls.push(
    window.location.pathname,
    assetBase,
    `${assetBase}index.html`,
    `${assetBase}editor/`,
    `${assetBase}editor/index.html`,
    `${assetBase}wasm/mango_web.wasm.gz`,
    `${assetBase}data/campaign_stages.json.gz`,
  );
  const out: string[] = [];
  const seen = new Set<string>();
  for (const raw of rawUrls) {
    try {
      const resolved = new URL(raw, window.location.href);
      if (resolved.origin === window.location.origin && !seen.has(resolved.href)) {
        seen.add(resolved.href);
        out.push(resolved.href);
      }
    } catch {
      // Ignore malformed URLs
    }
  }
  return out;
}

function registerStudioServiceWorker(assetBase: string): void {
  if (!shouldRegisterServiceWorker()) return;
  try {
    if (
      typeof window === 'undefined' ||
      typeof navigator === 'undefined' ||
      !('serviceWorker' in navigator) ||
      window.location.protocol === 'file:'
    ) {
      return;
    }
    navigator.serviceWorker
      .register(`${assetBase}sw.js`, { scope: assetBase })
      .then((reg) => {
        if (reg?.scope) registeredSwScope = reg.scope;
      })
      .catch(() => {});
    const warmNow = () => {
      navigator.serviceWorker.ready
        .then((reg) => {
          if (reg?.scope) registeredSwScope = reg.scope;
          const target = navigator.serviceWorker.controller || reg?.active;
          const urls = collectStudioWarmUrls(assetBase);
          if (target && urls.length > 0) target.postMessage({ type: 'CACHE_URLS', urls });
        })
        .catch(() => {});
    };
    warmNow();
    if (typeof document !== 'undefined' && document.readyState !== 'complete') {
      window.addEventListener('load', warmNow, { once: true });
    }
  } catch {
    // Ignore restricted/headless contexts
  }
}

async function decodePngBlobDimensions(blob: Blob): Promise<{ width: number; height: number }> {
  if (typeof createImageBitmap === 'function') {
    const bmp = await createImageBitmap(blob);
    const dims = { width: bmp.width, height: bmp.height };
    bmp.close();
    return dims;
  }
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(blob);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve({ width: img.naturalWidth, height: img.naturalHeight });
    };
    img.onerror = (err) => {
      URL.revokeObjectURL(url);
      reject(err);
    };
    img.src = url;
  });
}

function getPwaStatus() {
  const manifestEl =
    typeof document !== 'undefined' ? document.querySelector<HTMLLinkElement>('link[rel="manifest"]') : null;
  const manifestAttr = manifestEl?.getAttribute('href') ?? null;
  const hasManifestLink = Boolean(manifestEl && manifestAttr);
  const manifestHref = hasManifestLink ? manifestEl?.href || manifestAttr : null;
  const swSupported =
    typeof window !== 'undefined' &&
    typeof navigator !== 'undefined' &&
    'serviceWorker' in navigator &&
    window.location.protocol !== 'file:';
  return {
    hasManifestLink,
    manifestHref,
    swSupported,
    swControlled: swSupported ? Boolean(navigator.serviceWorker.controller) : false,
    swScope: swSupported ? registeredSwScope : null,
  };
}

export async function bootBloodStudio(): Promise<void> {
  const assetBase = getAssetRoot();
  const root = document.getElementById('editor-root') ?? document.body;
  root.innerHTML = '';

  const params = new URLSearchParams(window.location.search);
  const viewParam = (params.get('view') || '').trim().toLowerCase();
  const bridge = getPlatformBridge();
  const layoutPrefs = loadStudioLayoutPrefs(bridge);
  const initialViewMode: StudioViewMode =
    viewParam === '2d' || viewParam === 'split' || viewParam === '3d'
      ? viewParam
      : layoutPrefs.viewMode === '2d' ||
          layoutPrefs.viewMode === 'split' ||
          layoutPrefs.viewMode === '3d'
        ? layoutPrefs.viewMode
        : window.innerWidth >= 1120
          ? 'split'
          : '2d';

  const {
    level: initialLevel,
    loadedPack: initialPack,
    candidateEditKey,
    notice: rawBootNotice,
  } = await resolveInitialLevel();

  const ownershipSeal = initialPack
    ? initialPack.creatorSeal || initialLevel.creatorSeal
    : initialLevel.creatorSeal;
  const initialAuth = verifyCreatorOwnership(ownershipSeal, candidateEditKey);
  const initiallyLocked = initialAuth.sealed && !initialAuth.isCreator;
  const store = new EditorStore(initialLevel);
  store.setCreatorLocked(initiallyLocked);
  let bootNotice = rawBootNotice;
  if (initiallyLocked) {
    bootNotice = { msg: `Creator-Protected Phase "${initialLevel.name}" (Play Only)`, variant: 'warn' };
  } else if (initialAuth.unlockedVia === 'key') {
    bootNotice = { msg: `Loaded "${initialLevel.name}" · Creator access unlocked!`, variant: 'ok' };
  }

  const clearCheck = new ClearCheckTracker(store.level, false, { persist: true });
  const packRunner = new CoursePackRunner();
  let endlessRunner: EndlessWorkshopRunner | null = null;
  const isEndlessActive = (): boolean => Boolean(endlessRunner?.isActive());
  const verifiedPackSignatures = new Set<string>();
  const bestClearTimes = loadBestClearTimes();

  let controller: BloodWebController | null = null;
  let canvas2d: BlueprintCanvas | null = null;
  let gizmos: BloodStudioGizmoOverlay | null = null;
  let resolve3dReady: (() => void) | null = null;
  const ready3dPromise = new Promise<void>((resolve) => {
    resolve3dReady = resolve;
  });

  let currentSavedEntryId: string | null = null;
  let activeLoadedPack: CoursePack | null = initialPack ?? null;
  let activePackCreatorSeal: string | null = initialPack?.creatorSeal ?? null;
  let prePackEditorLevel: LevelData | null = null;
  let prePackEditorDirty = false;
  let preEndlessEditorLevel: LevelData | null = null;
  let preEndlessEditorDirty = false;
  let lastEndlessPool: EndlessStageEntry[] = [];
  let lastPausedPlayPos: { x: number; y: number } | null = null;
  let lastPlaytestStartPos: { x: number; y: number } | undefined;
  let lastPlaytestSegmentId: string | undefined;
  let prePlaytestViewMode: StudioViewMode | null = null;
  let packAdvanceTimer: ReturnType<typeof setTimeout> | null = null;
  let autosaveTimer: ReturnType<typeof setTimeout> | null = null;
  let playing = false;
  let prevGoalReached = false;
  let prevPlaytestDeaths = 0;
  let fullscreenPlay = false;
  let slowMoScale: 1 | 0.5 | 0.25 = 1;
  let wonderPreview = false;
  let debugOverlay = false;
  let gpuPerfOverlay: GpuPerfOverlay | null = null;
  let gpuPerfExplicit = false;
  let editZoomMul = 1.0;
  let cameraPreset: CameraPresetId = 'gameplay';
  let prevCamEyeX = NaN;
  let prevCamEyeY = NaN;
  let prevCamEyeZ = NaN;
  let prevCamTgtX = NaN;
  let prevCamTgtY = NaN;
  let prevCamFovy = NaN;
  let cachedBestClearVer = -1;
  let cachedBestClearKey = '';
  let cachedBestClearTime: number | null = null;
  let playtestTotalEnemies = 0;
  let playtestPSwitchDur = 8;
  let studioQuality: QualityTier = loadStudioQuality();
  let lastPanXPx = 0;
  let syncTimer: number | null = null;
  let statsRaf = 0;
  let rebuildCount = 0;
  let entityRebuildCount = 0;
  let activeGhostSamples: GhostPoint[] = [];
  let lastGhostSampleTime = -1;
  let suppress3dCameraSync = false;
  let suppressSealViewportSync = false;
  let suppressAutoAudioSync = false;
  let lastDirectCueAtMs = -Infinity;
  let lastLevelVersion = store.levelVersion;
  let lastSyncedLighting = store.level.defaultLighting ?? 'sunny';
  let prevUndoLen = store.undoStack.length;
  let prevRedoLen = store.redoStack.length;
  let prevEntityCount = countLevelEntities(store.level);
  let lastPresenceKey = '';
  let disposed = false;

  const clearPackAdvanceTimer = (): void => {
    if (packAdvanceTimer !== null) {
      clearTimeout(packAdvanceTimer);
      packAdvanceTimer = null;
    }
  };
  const cancelPendingAutosave = (): void => {
    if (autosaveTimer !== null) {
      clearTimeout(autosaveTimer);
      autosaveTimer = null;
    }
  };
  const syncDocumentTitle = (): void => {
    const lockTag = store.isCreatorLocked ? ' [Play Only]' : store.dirty ? ' •' : '';
    document.title = `${store.level.name}${lockTag} — Super Mango Whimsy Studio`;
  };
  const syncStudioPresence = (isPlayingNow: boolean): void => {
    const biome = store.level.biome ?? 'sunpetal_meadow';
    const key = `${isPlayingNow ? 1 : 0}|${biome}|${store.level.name}`;
    if (key === lastPresenceKey) return;
    lastPresenceKey = key;
    updateStudioRichPresence(store.level.name, biome, isPlayingNow);
  };
  const withSilentAutoAudio = <T>(fn: () => T): T => {
    suppressAutoAudioSync = true;
    try {
      return fn();
    } finally {
      suppressAutoAudioSync = false;
    }
  };
  const playDirectStudioCue = (
    cue: 'place' | 'erase' | 'undo' | 'redo' | 'clear' | 'paint' | 'prefab' | 'assist',
  ): void => {
    controller?.audio.unlock(0, false);
    lastDirectCueAtMs = typeof performance !== 'undefined' ? performance.now() : Date.now();
    controller?.audio.playStudioCue(cue);
  };

  const getActiveCreatorSeal = (): string | null =>
    store.level.creatorSeal ?? activePackCreatorSeal ?? activeLoadedPack?.creatorSeal ?? null;

  const ensureCreatorSealInPlace = (): { seal: string; editKey: string } => {
    const wasVerified = isCurrentLevelVerified();
    const res = ensureLevelCreatorSeal(store.level);
    suppressSealViewportSync = true;
    try {
      store.applyCreatorSealMetadata(res.seal, res.level.creatorName);
    } finally {
      suppressSealViewportSync = false;
    }
    if (wasVerified) {
      clearCheck.syncLevel(store.level, { preverified: true });
    }
    if (!store.isCreatorLocked && !disposed && !packRunner.isActive() && !isEndlessActive()) {
      if (!saveAutosaveDraft(store.level)) {
        chrome.setSavedToast('Storage full — could not autosave draft', 'warn');
      }
    }
    return { seal: res.seal, editKey: res.editKey };
  };

  const isCurrentLevelVerified = (): boolean => {
    clearCheck.syncLevel(store.level);
    return clearCheck.isVerified();
  };

  const isPackVerified = (pack: CoursePack): boolean => {
    if (verifiedPackSignatures.has(computePackVerifySignature(pack))) return true;
    const savedStages = listSavedStages();
    const verifiedDigests = new Set(
      savedStages.filter((e) => e.creatorVerified).map((e) => computeClearCheckDigest(e.level)),
    );
    if (isCurrentLevelVerified()) {
      verifiedDigests.add(computeClearCheckDigest(store.level));
    }
    return (
      pack.stages.length > 0 &&
      pack.stages.every(
        (st) => verifiedDigests.has(computeClearCheckDigest(st)) || isDigestPersistedVerified(st),
      )
    );
  };

  const getBestClearForLevel = (level: LevelData = store.level): number | null => {
    if (level === store.level) {
      if (cachedBestClearVer !== store.levelVersion) {
        cachedBestClearVer = store.levelVersion;
        cachedBestClearKey = computeBestClearKey(level);
        const val = bestClearTimes[cachedBestClearKey];
        cachedBestClearTime = typeof val === 'number' && Number.isFinite(val) ? val : null;
      }
      return cachedBestClearTime;
    }
    const val = bestClearTimes[computeBestClearKey(level)];
    return typeof val === 'number' && Number.isFinite(val) ? val : null;
  };

  const syncGpuPerfVisibility = (): void => {
    const show = gpuPerfExplicit || (debugOverlay && playing);
    if (show && !gpuPerfOverlay) {
      gpuPerfOverlay = new GpuPerfOverlay(slots.viewport3dHost, { topPx: 54, leftPx: 10 });
    }
    gpuPerfOverlay?.setVisible(show);
  };

  const toggleGpuPerfOverlay = (): boolean => {
    gpuPerfExplicit = !gpuPerfExplicit;
    syncGpuPerfVisibility();
    return gpuPerfExplicit;
  };

  const pushViewportToWasm = (snapCam = false) => {
    controller?.setStudioViewport(
      playing,
      lastPanXPx,
      debugOverlay,
      cameraPresetToIndex(cameraPreset),
      snapCam,
      editZoomMul,
    );
  };

  const setPhysicsDebug = (enabled: boolean): boolean => {
    debugOverlay = Boolean(enabled);
    if (!debugOverlay) controller?.setStudioTimeScale(slowMoScale);
    gizmos?.setPhysicsDebug(debugOverlay, null);
    syncGpuPerfVisibility();
    pushViewportToWasm();
    return debugOverlay;
  };

  const scheduleSyncToWasm = (immediate = false) => {
    if (syncTimer !== null) {
      window.clearTimeout(syncTimer);
      syncTimer = null;
    }
    const pushNow = () => {
      if (!controller) return;
      controller.importLevelJson(store.getSerializedLevel());
      const moodKey = store.level.defaultLighting ?? 'sunny';
      controller.setLightingMood(moodToIndex(store.level));
      lastSyncedLighting = moodKey;
      pushViewportToWasm();
      rebuildCount += 1;
      entityRebuildCount += 1;
    };
    if (immediate) pushNow();
    else syncTimer = window.setTimeout(pushNow, 50);
  };

  const saveCurrentToLibrary = (): SavedStageEntry | null => {
    if (store.isCreatorLocked) {
      chrome.setSavedToast(CREATOR_LOCKED_TOAST, 'warn');
      return null;
    }
    const wasVerified = isCurrentLevelVerified();
    ensureCreatorSealInPlace();
    const thumb = canvas2d?.renderThumbnailDataUrl(320, 160);
    const entry = saveStageToLibrary(store.level, {
      id: currentSavedEntryId ?? undefined,
      creatorVerified: wasVerified,
      thumbnailDataUrl: thumb,
      sealCreator: true,
    });
    if (!wasLastLibrarySaveOk()) {
      store.dirty = true;
      syncDocumentTitle();
      chrome.setSavedToast('Browser storage full — export JSON to back up.', 'warn');
      return null;
    }
    currentSavedEntryId = entry.id;
    store.dirty = false;
    recordStudioSave(store.level);
    syncDocumentTitle();
    chrome.setSavedToast(`Saved "${entry.level.name}" to Library`, 'ok');
    return entry;
  };

  const buildShareLinks = async (): Promise<ShareLinksBundle> => {
    if (store.isCreatorLocked) {
      const playUrl = await buildPlayShareUrl(store.level);
      return {
        playUrl,
        editorUrl: '',
        code: '',
        creatorKey: '',
        creatorSeal: store.level.creatorSeal ?? '',
        creatorName: store.level.creatorName ?? '',
        isCreatorOwned: false,
      };
    }
    const { seal, editKey } = ensureCreatorSealInPlace();
    const [playUrl, editorUrl, code] = await Promise.all([
      buildPlayShareUrl(store.level),
      buildCreatorContinueUrl(store.level, editKey),
      encodeLevelShareCode(store.level),
    ]);
    return {
      playUrl,
      editorUrl,
      code,
      creatorKey: editKey,
      creatorSeal: seal,
      creatorName: store.level.creatorName ?? '',
      isCreatorOwned: true,
    };
  };

  const importDecodedLevel = (decoded: LevelData, candidateKey: string | null, verb = 'Imported'): void => {
    cancelPendingAutosave();
    const auth = verifyCreatorOwnership(decoded.creatorSeal, candidateKey);
    const shouldLock = auth.sealed && !auth.isCreator;
    currentSavedEntryId = null;
    clearCheck.endAttempt();
    activePackCreatorSeal = null;
    activeLoadedPack = null;
    store.setCreatorLocked(shouldLock);
    withSilentAutoAudio(() => {
      store.setLevel(decoded, { resetHistory: true, markDirty: !shouldLock });
    });
    clearCheck.syncLevel(store.level, { forceReset: true });
    canvas2d?.fitCourse();
    scheduleSyncToWasm(true);
    if (shouldLock) {
      chrome.setSavedToast(`${verb} "${decoded.name}" (Play Only · Creator Locked)`, 'warn');
    } else if (auth.unlockedVia === 'key') {
      chrome.setSavedToast(`${verb} "${decoded.name}" · Creator Key Unlocked`, 'ok');
    } else {
      chrome.setSavedToast(`${verb} "${decoded.name}"`, 'ok');
    }
  };

  const exitEndlessRun = (restoreEditor = true): void => {
    const wasActive = isEndlessActive();
    endlessRunner?.stop();
    chrome.setEndlessRunnerState(null);
    if (wasActive && restoreEditor && preEndlessEditorLevel) {
      const prev = preEndlessEditorLevel;
      const prevDirty = preEndlessEditorDirty;
      preEndlessEditorLevel = null;
      preEndlessEditorDirty = false;
      store.setLevel(prev, { resetHistory: false, markDirty: prevDirty });
      scheduleSyncToWasm(true);
    } else if (wasActive) {
      preEndlessEditorLevel = null;
      preEndlessEditorDirty = false;
    }
  };

  const exitPackRun = (restoreEditor = true): void => {
    clearPackAdvanceTimer();
    const wasActive = packRunner.isActive();
    packRunner.stop();
    chrome.setPackRunnerState(null);
    if (wasActive && restoreEditor && prePackEditorLevel) {
      const prev = prePackEditorLevel;
      const prevDirty = prePackEditorDirty;
      prePackEditorLevel = null;
      prePackEditorDirty = false;
      withSilentAutoAudio(() => {
        store.setLevel(prev, { resetHistory: false, markDirty: prevDirty });
      });
      scheduleSyncToWasm(true);
    } else if (wasActive) {
      prePackEditorLevel = null;
      prePackEditorDirty = false;
    }
  };

  const recordGhostSample = (s: BloodHudSnapshot, force = false): void => {
    if (s.playtestTimeSec < 0) return;
    if (!force && lastGhostSampleTime >= 0 && s.playtestTimeSec - lastGhostSampleTime < 0.06) return;
    lastGhostSampleTime = s.playtestTimeSec;
    activeGhostSamples.push({
      x: Math.round(s.playerXPx),
      y: Math.round(s.playerYPx),
      vx: Math.round(s.playerVx * 48),
      vy: Math.round(-s.playerVy * 48),
      onGround: s.grounded,
      wonder: s.wonderActive,
      t: Math.round(s.playtestTimeSec * 100) / 100,
    });
    if (activeGhostSamples.length > 600) activeGhostSamples.shift();
  };

  const commitGhostTrail = (): GhostPoint[] => {
    if (activeGhostSamples.length >= 2) {
      store.setGhostTrail(activeGhostSamples);
    }
    const out = activeGhostSamples.map((p) => ({ ...p }));
    activeGhostSamples = [];
    lastGhostSampleTime = -1;
    return out;
  };

  const stopPlaytestCommon = (capturePausedPos = false): { ghost: GhostPoint[]; lastPos: { x: number; y: number } | null } => {
    clearPackAdvanceTimer();
    const snap = controller?.getHudSnapshot();
    const lastPos =
      capturePausedPos && snap
        ? { x: Math.max(0, Math.round(snap.playerXPx)), y: Math.max(0, Math.round(snap.playerYPx)) }
        : null;
    if (lastPos) lastPausedPlayPos = lastPos;
    lastPlaytestStartPos = undefined;
    lastPlaytestSegmentId = undefined;
    const wasCleared = prevGoalReached;
    playing = false;
    prevGoalReached = false;
    prevPlaytestDeaths = 0;
    slowMoScale = 1;
    const ghost = commitGhostTrail();
    controller?.setStudioTimeScale(1);
    pushViewportToWasm();
    gizmos?.setPlaying(false);
    if (fullscreenPlay) {
      fullscreenPlay = false;
      chrome.setFullscreenPlay(false);
      if (bridge.isDesktop) void bridge.toggleFullscreen(false);
    }
    chrome.setPlaytestState(false);
    if (!wasCleared && ghost.length > 1) {
      chrome.setSavedToast(`Recorded ${ghost.length} ghost samples`);
    }
    clearCheck.endAttempt();
    if (packRunner.isActive()) exitPackRun(true);
    if (isEndlessActive()) exitEndlessRun(true);
    syncStudioPresence(false);
    if (prePlaytestViewMode) {
      const restoreMode = prePlaytestViewMode;
      prePlaytestViewMode = null;
      chrome.setViewMode(restoreMode);
    }
    return { ghost, lastPos };
  };

  const startPlaytestInternal = async (
    fromCursor?: { x: number; y: number },
    clearCheckSegmentId?: string,
  ): Promise<void> => {
    if (!controller) {
      await ready3dPromise;
    }
    if (!controller || disposed) return;
    controller.audio.unlock(0, false);
    if (chrome.getViewMode() === '2d') {
      prePlaytestViewMode = '2d';
      chrome.setViewMode(window.innerWidth >= 1120 ? 'split' : '3d');
      controller.resizeNow();
    } else if (!packRunner.isActive() && !isEndlessActive()) {
      prePlaytestViewMode = null;
    }
    wonderPreview = false;
    chrome.setWonderPreview(false);
    controller.setStudioWonderPreview(false);
    playing = true;
    lastPlaytestStartPos = fromCursor;
    lastPlaytestSegmentId = clearCheckSegmentId;
    prevGoalReached = false;
    prevPlaytestDeaths = 0;
    slowMoScale = 1;
    activeGhostSamples = [];
    lastGhostSampleTime = -1;
    playtestTotalEnemies = store.analytics.totalEnemies;
    let maxPsDur = 8;
    const psList = store.level.p_switches;
    if (psList) {
      for (let i = 0; i < psList.length; i += 1) {
        const d = psList[i].duration;
        if (typeof d === 'number' && d > maxPsDur) maxPsDur = d;
      }
    }
    playtestPSwitchDur = Math.max(0.1, maxPsDur);
    clearCheck.syncLevel(store.level);
    clearCheck.beginAttempt(fromCursor ?? null, clearCheckSegmentId);
    scheduleSyncToWasm(true);
    controller.setStudioTimeScale(1);
    controller.startPlaytestAt(fromCursor ? fromCursor.x : -1, fromCursor ? fromCursor.y : -1, debugOverlay);
    gizmos?.setPlaying(true);
    chrome.setPlaytestState(true, {
      hearts: store.level.initial_hearts || 3,
      coins: 0,
      timeSec: 0,
      xPx: fromCursor?.x ?? store.level.player_start_x,
      yPx: fromCursor?.y ?? store.level.player_start_y,
      wonder: false,
      bestClearTimeSec: getBestClearForLevel(),
      keysCollected: 0,
      totalKeys: store.level.keys?.length ?? 0,
      wonderCoinsCollected: 0,
      totalWonderCoins: store.level.wonder_coins?.length ?? 0,
      pSwitchRemainingSec: 0,
      pSwitchDurationSec: 8,
    });
    syncStudioPresence(true);
    const gameCanvas = document.getElementById('game-canvas') as HTMLCanvasElement | null;
    gameCanvas?.focus();
  };

  const startPackStagePlay = (stage: LevelData) => {
    withSilentAutoAudio(() => {
      store.setLevel(cloneLevelData(stage), { resetHistory: false, markDirty: false });
    });
    canvas2d?.fitCourse();
    const snap = packRunner.getSnapshot();
    chrome.setPackRunnerState(snap);
    if (snap) {
      updateStudioRichPresence(`${snap.packName} (${snap.stageIndex + 1}/${snap.totalStages})`, stage.biome, true);
    }
    if (!fullscreenPlay) {
      fullscreenPlay = true;
      chrome.setFullscreenPlay(true);
      if (bridge.isDesktop) void bridge.toggleFullscreen(true);
    }
    void startPlaytestInternal();
  };

  const startPackRun = (pack: CoursePack) => {
    clearPackAdvanceTimer();
    if (!pack.stages || pack.stages.length === 0) return;
    if (!prePackEditorLevel) {
      prePackEditorLevel = cloneLevelData(store.level);
      prePackEditorDirty = store.dirty;
    }
    if (isEndlessActive()) exitEndlessRun(false);
    packRunner.start(normalizeCoursePack(pack));
    const first = packRunner.getCurrentStage();
    if (!first) return;
    startPackStagePlay(first);
  };

  const startEndlessEntryPlay = (entry: EndlessStageEntry) => {
    withSilentAutoAudio(() => {
      store.setLevel(cloneLevelData(entry.level), { resetHistory: false, markDirty: false });
    });
    canvas2d?.fitCourse();
    const snap = endlessRunner?.getSnapshot() ?? null;
    chrome.setEndlessRunnerState(snap);
    if (snap) updateEndlessRichPresence(snap.streak, entry.biome);
    if (!fullscreenPlay) {
      fullscreenPlay = true;
      chrome.setFullscreenPlay(true);
      if (bridge.isDesktop) void bridge.toggleFullscreen(true);
    }
    void startPlaytestInternal();
  };

  const startEndlessWorkshopRun = async (reusePool = false): Promise<EndlessRunSnapshot | null> => {
    if (packRunner.isActive()) exitPackRun(false);
    if (!preEndlessEditorLevel) {
      preEndlessEditorLevel = cloneLevelData(store.level);
      preEndlessEditorDirty = store.dirty;
    }
    const ewMod = await import('../editor/endlessWorkshop');
    if (!endlessRunner) {
      endlessRunner = new ewMod.EndlessWorkshopRunner();
    }
    if (!reusePool || lastEndlessPool.length === 0) {
      chrome.setSavedToast('Loading Endless Workshop queue...');
      lastEndlessPool = await ewMod.loadEndlessStagePool(getPlatformBridge());
    }
    const snap = endlessRunner.start(lastEndlessPool);
    const first = endlessRunner.getCurrentEntry();
    if (!first) {
      exitEndlessRun(true);
      return null;
    }
    startEndlessEntryPlay(first);
    return snap;
  };

  const onUnlockWithCreatorKey = (rawKey: string): boolean => {
    const trimmed = typeof rawKey === 'string' ? rawKey.trim() : '';
    if (!trimmed) return false;
    const seal = getActiveCreatorSeal();
    if (seal) {
      const normSeal = seal.toLowerCase();
      if (computeCreatorSeal(trimmed) !== normSeal) return false;
      if (!verifyCreatorOwnership(normSeal, trimmed).isCreator) return false;
    }
    store.setCreatorLocked(false);
    saveAutosaveDraft(store.level);
    chrome.setSavedToast('Creator access unlocked!', 'ok');
    return true;
  };

  const onPlayLockedPhase = async (): Promise<void> => {
    await startPlaytestInternal();
  };

  const onBuildOwnPhase = (): void => {
    cancelPendingAutosave();
    if (playing) stopPlaytestCommon();
    currentSavedEntryId = null;
    clearCheck.endAttempt();
    activePackCreatorSeal = null;
    activeLoadedPack = null;
    const fresh = resolveTemplateByIdSync('blank_meadow') ?? createRemixCopy(cloneWorld1Phase('1-1'));
    store.setCreatorLocked(false);
    withSilentAutoAudio(() => {
      store.setLevel(fresh, { resetHistory: true, markDirty: false });
    });
    stripShareParamsFromWindowUrl();
    canvas2d?.fitCourse();
    saveAutosaveDraft(store.level);
    scheduleSyncToWasm(true);
    chrome.setSavedToast(`Started new editable stage "${fresh.name}"`, 'ok');
  };

  const createShareCardBlob = async (opts?: { use3dShot?: boolean }): Promise<Blob> => {
    const thumb = canvas2d?.renderThumbnailDataUrl(788, 240);
    const use3dShot = Boolean(opts?.use3dShot);
    const dioramaUrl = use3dShot ? controller?.captureCanvasSnapshot(788, 440) ?? null : null;
    const qrSvg = root.querySelector('.qr-box svg');
    let qrUrlFallback = '';
    try {
      qrUrlFallback = (await buildShareLinks()).playUrl;
    } catch {
      qrUrlFallback = encodeLevelShareCodeSync(store.level);
    }
    const { renderShareCardPngBlob } = await import('../editor/shareCard');
    return renderShareCardPngBlob({
      level: store.level,
      analytics: store.analytics,
      thumbUrl: thumb,
      dioramaUrl,
      shotMode: dioramaUrl ? '3d' : '2d',
      qrSvgElement: qrSvg instanceof SVGElement ? qrSvg : null,
      qrUrlFallback,
      creatorVerified: isCurrentLevelVerified(),
      logoUrl: `${assetBase}ui/super_mango_whimsy_logo.webp`,
    });
  };

  const setCameraPreset = (presetId: CameraPresetId, snap = false): void => {
    cameraPreset = getBloodCameraPreset(presetId).id;
    editZoomMul = 1.0;
    gizmos?.setZoomMul(1.0);
    gizmos?.setCameraPreset(cameraPreset);
    chrome.setCameraPreset(cameraPreset);
    pushViewportToWasm(snap);
  };

  const setDirectEdit3d = (enabled: boolean, showToast = false): void => {
    gizmos?.setEnabled(enabled);
    chrome.setDirectEdit3d(enabled);
    saveStudioLayoutPrefs({ direct3dEdit: enabled });
    if (showToast) {
      chrome.setSavedToast(
        enabled
          ? '3D Edit ON (Click select/place, Alt+Drag clone, Right-Click menu)'
          : '3D Edit OFF (Drag to pan camera)',
      );
    }
  };

  const applyQuality = (tier: QualityTier): QualityTier => {
    const next: QualityTier = VALID_QUALITIES.has(tier) ? tier : 'high';
    studioQuality = next;
    saveStudioQuality(next);
    controller?.qa.setGraphicsOptions({
      quality: next,
      gtao: next === 'ultra' || next === 'cinematic',
      dof: true,
      bloom: next !== 'balanced',
    });
    chrome.setQuality(next);
    return next;
  };

  const togglePlaytest = () => {
    if (playing) {
      stopPlaytestCommon();
    } else {
      void startPlaytestInternal();
    }
  };

  const cycleSlowMo = () => {
    slowMoScale = slowMoScale === 1 ? 0.5 : slowMoScale === 0.5 ? 0.25 : 1;
    controller?.setStudioTimeScale(slowMoScale);
    chrome.setSavedToast(slowMoScale === 1 ? 'Play speed 1x' : `Slow-mo ${slowMoScale}x`, 'default');
    return slowMoScale;
  };

  const actions: StudioHostActions = {
    onViewModeChange: (mode: StudioViewMode) => {
      chrome.setViewMode(mode);
      if (!playing) saveStudioLayoutPrefs({ viewMode: mode });
      window.requestAnimationFrame(() => {
        controller?.resizeNow();
        gizmos?.resize();
        gizmos?.render();
      });
    },
    onStartPlaytest: (fromCursor?: { x: number; y: number }) => {
      void startPlaytestInternal(fromCursor);
    },
    onStopPlaytest: () => {
      stopPlaytestCommon();
    },
    onEditHerePlaytest: () => {
      const { lastPos } = stopPlaytestCommon(true);
      if (lastPos) {
        lastPanXPx = Math.max(0, lastPos.x);
        canvas2d?.panToX(lastPanXPx);
        gizmos?.setPanXPx(lastPanXPx);
        pushViewportToWasm();
        gizmos?.render();
        chrome.setSavedToast(`Paused at X=${lastPos.x} (Shift+P to Resume Here)`, 'ok');
      }
    },
    onTogglePhysicsDebug: () => setPhysicsDebug(!debugOverlay),
    onCycleSlowMo: cycleSlowMo,
    onStepSingleFrame: () => {
      controller?.stepStudioSingleFrame();
    },
    onToggleFullscreenPlay: () => {
      fullscreenPlay = !fullscreenPlay;
      if (fullscreenPlay && !playing) {
        void startPlaytestInternal();
      }
      chrome.setFullscreenPlay(fullscreenPlay);
      if (bridge.isDesktop) void bridge.toggleFullscreen(fullscreenPlay);
      window.requestAnimationFrame(() => {
        controller?.resizeNow();
        gizmos?.resize();
        gizmos?.render();
      });
    },
    onToggleWonderPreview: (enabled: boolean) => {
      wonderPreview = enabled;
      controller?.setStudioWonderPreview(enabled);
      chrome.setWonderPreview(enabled);
    },
    onQualityChange: (tier: QualityTier) => {
      applyQuality(tier);
    },
    onToggleDirectEdit3d: (enabled: boolean) => {
      setDirectEdit3d(enabled, true);
    },
    onCameraPresetChange: (presetId: CameraPresetId) => {
      setCameraPreset(presetId, false);
    },
    onLayoutChange: (patch) => {
      saveStudioLayoutPrefs(patch);
    },
    onSaveCustomPrefab: (refs) => {
      if (store.isCreatorLocked) {
        chrome.setSavedToast(CREATOR_LOCKED_TOAST, 'warn');
        return;
      }
      const existingCount = loadCustomPrefabs().length;
      const defaultName = `Custom Kit #${existingCount + 1}`;
      const chosenName = window.prompt('Name this Custom Prefab:', defaultName);
      if (chosenName === null) return;
      void import('../editor/customPrefabsUi').then(({ buildCustomPrefabFromSelection }) => {
        const entry = buildCustomPrefabFromSelection(store.level, refs as EntityRef[], chosenName || defaultName);
        if (!entry) {
          chrome.setSavedToast('Select at least one non-singleton entity', 'warn');
          return;
        }
        addCustomPrefab(entry);
        playDirectStudioCue('prefab');
        chrome.refreshLeftRail();
        chrome.setSavedToast(`Saved Custom Prefab "${entry.name}"`, 'ok');
      });
    },
    onExportShareCardPng: async (opts) => {
      if (store.isCreatorLocked) {
        chrome.setSavedToast(CREATOR_LOCKED_TOAST, 'warn');
        return;
      }
      ensureCreatorSealInPlace();
      const blob = await createShareCardBlob(opts);
      const filename = `${slugifyFilename(store.level.name)}-share-card.png`;
      const bridge = getPlatformBridge();
      if (bridge.isDesktop) {
        const bytes = new Uint8Array(await blob.arrayBuffer());
        const ok = await bridge.exportProjectFile(filename, bytes);
        if (ok) chrome.setSavedToast('Saved Studio Share Card PNG!', 'ok');
        return;
      }
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      chrome.setSavedToast('Downloaded Studio Share Card PNG!', 'ok');
    },
    onUnlockWithCreatorKey,
    onPlayLockedPhase,
    onBuildOwnPhase,
    onEntityAudioCue: (cue) => {
      playDirectStudioCue(cue);
    },
    isCurrentStageVerified: isCurrentLevelVerified,
    getClearCheckStatus: () => {
      clearCheck.syncLevel(store.level);
      return clearCheck.getStatus();
    },
    onStartClearCheckSegment: (segmentId: string) => {
      clearCheck.syncLevel(store.level);
      const spawn = clearCheck.getSegmentSpawn(segmentId);
      void startPlaytestInternal(spawn ?? undefined, segmentId);
    },
    getActiveWorkshopFileId: () => {
      if (!currentSavedEntryId) return null;
      return loadStageFromLibrary(currentSavedEntryId)?.workshopFileId ?? null;
    },
    onPublishStageToWorkshop: async ({ description, visibility }) => {
      if (store.isCreatorLocked) return { ok: false, error: CREATOR_LOCKED_TOAST };
      if (!isCurrentLevelVerified()) {
        return { ok: false, error: 'Playtest & clear this stage before publishing to Steam Workshop.' };
      }
      ensureCreatorSealInPlace();
      const previewPngBase64 =
        controller?.captureCanvasSnapshot(640, 360) ??
        canvas2d?.renderThumbnailDataUrl(640, 360) ??
        undefined;
      const existingFileId = currentSavedEntryId
        ? loadStageFromLibrary(currentSavedEntryId)?.workshopFileId
        : undefined;
      const { buildWorkshopTags } = await import('../editor/workshop');
      const res = await getPlatformBridge().publishWorkshopItem({
        title: store.level.name,
        description: description.trim() || store.level.description || '',
        tags: buildWorkshopTags(store.level, 'stage'),
        contentJson: exportLevelAsJson(store.level),
        previewPngBase64,
        existingFileId,
        visibility,
      });
      if (res.ok && res.publishedFileId) {
        recordWorkshopPublished('stage');
        if (!currentSavedEntryId) {
          const saved = saveCurrentToLibrary();
          if (saved) currentSavedEntryId = saved.id;
        }
        if (currentSavedEntryId) setStageWorkshopFileId(currentSavedEntryId, res.publishedFileId);
      }
      return res;
    },
    onPublishPackToWorkshop: async (pack) => {
      if (store.isCreatorLocked) return { ok: false, error: CREATOR_LOCKED_TOAST };
      if (!isPackVerified(pack)) {
        return {
          ok: false,
          error: 'Play & clear this Course Pack in Studio first to verify before publishing to Steam Workshop.',
        };
      }
      const existingFileId =
        pack.workshopFileId || (pack.id ? loadPackFromLibrary(pack.id)?.workshopFileId : undefined);
      const primary = pack.stages[0] ?? store.level;
      const { buildWorkshopTags } = await import('../editor/workshop');
      const res = await getPlatformBridge().publishWorkshopItem({
        title: pack.name,
        description: pack.description,
        tags: buildWorkshopTags(primary, 'course-pack'),
        contentJson: JSON.stringify(pack),
        previewPngBase64:
          controller?.captureCanvasSnapshot(640, 360) ??
          canvas2d?.renderThumbnailDataUrl(640, 360) ??
          undefined,
        existingFileId,
        visibility: 'public',
      });
      if (res.ok && res.publishedFileId) {
        recordWorkshopPublished('pack', pack.stages.length);
        const saved = savePackToLibrary({ ...pack, workshopFileId: res.publishedFileId }, { sealCreator: true });
        setPackWorkshopFileId(saved.id, res.publishedFileId);
        chrome.setDraftPackWorkshopFileId(saved.id, res.publishedFileId);
      }
      return res;
    },
    onLoadWorkshopItem: async (item, mode) => {
      chrome.setSavedToast(`Loading "${item.title}" from Steam Workshop...`);
      const rawJson = await getPlatformBridge().loadWorkshopItemContent(item.publishedFileId);
      if (!rawJson) {
        chrome.setSavedToast('Workshop download timed out or item is unavailable.', 'warn');
        return;
      }
      try {
        const wsMod = await import('../editor/workshop');
        const parsed =
          mode === 'remix'
            ? wsMod.buildRemixFromWorkshopContent(rawJson, item.authorName)
            : wsMod.parseWorkshopContent(rawJson);
        if (parsed.kind === 'pack') {
          activeLoadedPack = parsed.pack;
          chrome.seedDraftPack(parsed.pack);
          if (mode === 'remix') {
            recordWorkshopRemixed();
            currentSavedEntryId = null;
            clearCheck.endAttempt();
            store.setCreatorLocked(false);
            store.setLevel(cloneLevelData(parsed.pack.stages[0]), { resetHistory: true, markDirty: true });
            scheduleSyncToWasm(true);
            chrome.setSavedToast(`Remixed pack "${parsed.pack.name}"`, 'ok');
          } else {
            startPackRun(parsed.pack);
          }
          return;
        }
        if (mode === 'remix') {
          recordWorkshopRemixed();
          currentSavedEntryId = null;
          clearCheck.endAttempt();
          activeLoadedPack = null;
          store.setCreatorLocked(false);
          store.setLevel(parsed.level, { resetHistory: true, markDirty: true });
          canvas2d?.fitCourse();
          scheduleSyncToWasm(true);
          chrome.setSavedToast(`Remixed "${item.title}" by ${item.authorName}`, 'ok');
        } else {
          importDecodedLevel(parsed.level, null, 'Workshop');
          void startPlaytestInternal();
        }
      } catch (err) {
        chrome.setSavedToast(err instanceof Error ? err.message : 'Invalid Workshop stage JSON', 'warn');
      }
    },
    onInviteFriendLobby: async () => {
      const code = await encodeLevelShareCode(store.level);
      const existingFileId = currentSavedEntryId
        ? loadStageFromLibrary(currentSavedEntryId)?.workshopFileId
        : undefined;
      const res = await getPlatformBridge().createShareLobby({
        stageName: store.level.name,
        biome: store.level.biome ?? 'sunpetal_meadow',
        workshopFileId: existingFileId,
        shareCode: code,
      });
      chrome.setSavedToast(
        res.ok ? 'Opened Steam Friend Invite Dialog!' : res.error || 'Steam Lobby unavailable.',
        res.ok ? 'ok' : 'warn',
      );
    },
    onOpenSteamOverlay: (target, arg) => {
      void getPlatformBridge().openSteamOverlay(target, arg);
    },
    onPlayCoursePack: startPackRun,
    onPackRunnerAction: (action) => {
      if (action === 'exit') {
        stopPlaytestCommon();
        return;
      }
      if (action === 'retry') {
        const currentPack = packRunner.getPack();
        if (currentPack) startPackRun(currentPack);
        return;
      }
      if (action === 'next') {
        clearPackAdvanceTimer();
        const nextStage = packRunner.advanceToNextStage();
        if (nextStage) startPackStagePlay(nextStage);
        else stopPlaytestCommon();
      }
    },
    onStartEndlessWorkshop: () => {
      void startEndlessWorkshopRun(false);
    },
    onEndlessAction: (action) => {
      if (action === 'exit') {
        stopPlaytestCommon();
        return;
      }
      if (action === 'retry') {
        void startEndlessWorkshopRun(true);
        return;
      }
      if (action === 'next') {
        const nextEntry = endlessRunner?.advanceToNextStage() ?? null;
        if (nextEntry) startEndlessEntryPlay(nextEntry);
        return;
      }
      if (action === 'upvote') {
        const entry = endlessRunner?.getCurrentEntry() ?? null;
        if (!entry || !endlessRunner) return;
        if (entry.workshopFileId) {
          void getPlatformBridge().voteWorkshopItem(entry.workshopFileId, true);
        }
        chrome.setEndlessRunnerState(endlessRunner.markCurrentUpvoted());
        chrome.setSavedToast(`Upvoted "${entry.title}"!`, 'ok');
        return;
      }
      if (action === 'remix') {
        const entry = endlessRunner?.getCurrentEntry() ?? null;
        if (!entry) return;
        if (entry.source === 'workshop') recordWorkshopRemixed();
        playing = false;
        gizmos?.setPlaying(false);
        if (fullscreenPlay) {
          fullscreenPlay = false;
          chrome.setFullscreenPlay(false);
        }
        exitEndlessRun(false);
        chrome.setPlaytestState(false);
        const remixed = createRemixCopy({ ...entry.level, creatorSeal: undefined });
        currentSavedEntryId = null;
        clearCheck.endAttempt();
        store.setCreatorLocked(false);
        store.setLevel(remixed, { resetHistory: true, markDirty: true });
        canvas2d?.fitCourse();
        scheduleSyncToWasm(true);
        chrome.setSavedToast(`Remixed "${entry.title}" by ${entry.authorName}`, 'ok');
      }
    },
    onToggleMotionSim: (enabled: boolean) => {
      canvas2d?.setMotionSimEnabled(enabled);
      chrome.setMotionSim(enabled);
    },
    onToggleRulers: (visible: boolean) => {
      canvas2d?.setRulersVisible(visible);
      const next = canvas2d ? canvas2d.isRulersVisible() : visible;
      chrome.setRulersVisible(next);
      saveStudioLayoutPrefs({ showRulers: next });
    },
    onPanToX: (xPx: number) => {
      lastPanXPx = Math.max(0, xPx);
      canvas2d?.panToX(lastPanXPx);
      gizmos?.setPanXPx(lastPanXPx);
      if (!playing) pushViewportToWasm();
      gizmos?.render();
    },
    onFitCourse: () => {
      canvas2d?.fitCourse();
    },
    onZoomDelta: (factor: number) => {
      if (canvas2d) canvas2d.setZoom(canvas2d.getZoom() * factor);
    },
    onFocusEntity: (ref) => {
      canvas2d?.focusEntity(ref);
      gizmos?.render();
    },
    onSaveToLibrary: () => {
      saveCurrentToLibrary();
    },
    onLoadFromLibrary: (entryId: string) => {
      const applyTemplate = (tpl: LevelData) => {
        cancelPendingAutosave();
        currentSavedEntryId = null;
        clearCheck.endAttempt();
        activePackCreatorSeal = null;
        activeLoadedPack = null;
        store.setCreatorLocked(false);
        withSilentAutoAudio(() => {
          store.setLevel(tpl, { resetHistory: true, markDirty: false });
        });
        clearCheck.syncLevel(store.level, { forceReset: true });
        canvas2d?.fitCourse();
        scheduleSyncToWasm(true);
        chrome.setSavedToast(`Loaded "${tpl.name}"`, 'ok');
      };
      const tpl = resolveTemplateByIdSync(entryId);
      if (tpl) {
        applyTemplate(tpl);
        return;
      }
      const entry = loadStageFromLibrary(entryId);
      if (!entry) {
        void resolveTemplateByIdAsync(entryId).then((asyncTpl) => {
          if (disposed) return;
          if (asyncTpl) applyTemplate(asyncTpl);
          else chrome.setSavedToast('Saved stage not found in Library.', 'warn');
        });
        return;
      }
      cancelPendingAutosave();
      const auth = verifyCreatorOwnership(entry.level.creatorSeal, null);
      const shouldLock = auth.sealed && !auth.isCreator;
      currentSavedEntryId = entry.id;
      activePackCreatorSeal = null;
      activeLoadedPack = null;
      store.setCreatorLocked(shouldLock);
      withSilentAutoAudio(() => {
        store.setLevel(entry.level, { resetHistory: true, markDirty: false });
      });
      clearCheck.syncLevel(store.level, { preverified: Boolean(entry.creatorVerified), forceReset: true });
      canvas2d?.fitCourse();
      scheduleSyncToWasm(true);
      chrome.setSavedToast(
        shouldLock ? `Loaded "${entry.level.name}" (Play Only)` : `Loaded "${entry.level.name}"`,
        shouldLock ? 'warn' : 'ok',
      );
    },
    onImportCodeOrUrl: async (input: string) => {
      const trimmed = input.trim();
      if (!trimmed) return;
      const editKey = extractEditKeyFromUrl(trimmed);
      let code = trimmed;
      try {
        if (trimmed.includes('pack=')) {
          const pack = await decodePackShareCode(trimmed);
          if (pack.stages.length > 0) {
            activeLoadedPack = pack;
            chrome.seedDraftPack(pack);
            importDecodedLevel(pack.stages[0], editKey, 'Imported pack');
            return;
          }
        }
        if (trimmed.includes('level=')) {
          const parsed = new URL(trimmed, window.location.href);
          code = parsed.searchParams.get('level') ?? trimmed;
        }
      } catch {
        // Treat raw string as share code
      }
      let decoded: LevelData | null = null;
      try {
        decoded = await decodeLevelShareCode(code);
      } catch {
        // Fall through to raw JSON import below.
      }
      if (decoded) {
        importDecodedLevel(decoded, editKey, 'Imported');
        return;
      }
      try {
        const parsedJson = importLevelFromJson(trimmed);
        importDecodedLevel(parsedJson, editKey, 'Imported JSON');
      } catch {
        chrome.setSavedToast('Invalid code or JSON', 'warn');
      }
    },
    onImportJsonFile: async (file: File) => {
      const txt = await file.text();
      try {
        const parsed = importLevelFromJson(txt);
        importDecodedLevel(parsed, null, 'Imported');
      } catch {
        chrome.setSavedToast('Invalid stage JSON file', 'warn');
      }
    },
    onDownloadJson: () => {
      if (store.isCreatorLocked) {
        chrome.setSavedToast(CREATOR_LOCKED_TOAST, 'warn');
        return;
      }
      ensureCreatorSealInPlace();
      const json = exportLevelAsJson(store.level);
      if (bridge.isDesktop) {
        const filename = `${slugifyFilename(store.level.name)}.smwlevel`;
        void bridge.exportProjectFile(filename, json).then((ok) => {
          if (ok) chrome.setSavedToast(`Saved ${filename}`, 'ok');
        });
        return;
      }
      downloadTextFile(`${slugifyFilename(store.level.name)}.json`, json);
      chrome.setSavedToast('Exported JSON file', 'ok');
    },
    onCopyTypeScript: async () => {
      if (store.isCreatorLocked) {
        chrome.setSavedToast(CREATOR_LOCKED_TOAST, 'warn');
        return;
      }
      ensureCreatorSealInPlace();
      const ts = exportLevelAsTypeScript(store.level);
      await copyToClipboard(ts);
      chrome.setSavedToast('Copied TypeScript LevelData module!', 'ok');
    },
    onCopyPlayLink: async () => {
      if (!store.isCreatorLocked) ensureCreatorSealInPlace();
      const url = await buildPlayShareUrl(store.level);
      await copyToClipboard(url);
      chrome.setSavedToast('Copied Public Play URL!', 'ok');
      return url;
    },
    onCopyEditorLink: async () => {
      if (store.isCreatorLocked) {
        chrome.setSavedToast(CREATOR_LOCKED_TOAST, 'warn');
        return '';
      }
      const { editKey } = ensureCreatorSealInPlace();
      const url = await buildCreatorContinueUrl(store.level, editKey);
      await copyToClipboard(url);
      chrome.setSavedToast('Copied Private Creator Link!', 'ok');
      return url;
    },
    onCopyShareCode: async () => {
      if (store.isCreatorLocked) {
        chrome.setSavedToast(CREATOR_LOCKED_TOAST, 'warn');
        return '';
      }
      ensureCreatorSealInPlace();
      const code = await encodeLevelShareCode(store.level);
      await copyToClipboard(code);
      chrome.setSavedToast('Copied Share Code!', 'ok');
      return code;
    },
    onBuildShareLinks: buildShareLinks,
    onCaptureThumbnail: () => canvas2d?.renderThumbnailDataUrl(320, 160),
    onToggleMute: () => {
      const muted = controller?.audio.toggleMute() ?? false;
      chrome.syncMuteState(muted);
      return muted;
    },
    isMuted: () => controller?.audio.isMuted() ?? false,
    onNewBlankStage: () => {
      cancelPendingAutosave();
      currentSavedEntryId = null;
      clearCheck.endAttempt();
      activePackCreatorSeal = null;
      activeLoadedPack = null;
      store.setCreatorLocked(false);
      withSilentAutoAudio(() => {
        store.setLevel(createBlankLevel({ id: 'custom_stage', name: 'New Diorama' }), {
          resetHistory: true,
          markDirty: true,
        });
      });
      clearCheck.syncLevel(store.level, { forceReset: true });
      canvas2d?.fitCourse();
      scheduleSyncToWasm(true);
      chrome.setSavedToast('Created new blank diorama', 'ok');
    },
    onOpenInMainGame: async () => {
      const url = activeLoadedPack
        ? await buildPackPlayUrl(activeLoadedPack)
        : await buildPlayShareUrl(store.level);
      if (typeof window === 'undefined') return;
      if (bridge.isDesktop) {
        window.location.assign(url);
        return;
      }
      const opened = window.open(url, '_blank', 'noopener');
      if (!opened) window.location.assign(url);
    },
    onUiClick: () => {
      controller?.audio.unlock(0, false);
      controller?.audio.playUiClick();
    },
  };

  const chrome = new StudioChrome(root, store, actions);
  chrome.set3dStatus('loading', '3D Loading…');
  chrome.setSplitRatio(layoutPrefs.splitRatio);
  chrome.setViewMode(initialViewMode);
  if (typeof window !== 'undefined' && window.innerWidth >= 1100) {
    chrome.setDrawerState(layoutPrefs.leftCollapsed, layoutPrefs.rightCollapsed);
  }
  chrome.setQuality(studioQuality);
  chrome.setCameraPreset(cameraPreset);
  syncDocumentTitle();
  if (initialPack) chrome.seedDraftPack(initialPack);
  if (bootNotice) chrome.setSavedToast(bootNotice.msg, bootNotice.variant);

  const slots = chrome.getSlots();
  canvas2d = new BlueprintCanvas(slots.canvas2dHost, store, {
    onCameraChange: (camCenterXPx, visibleWidthPx) => {
      lastPanXPx = Math.max(0, camCenterXPx - visibleWidthPx * 0.5);
      chrome.syncViewportCamera(camCenterXPx, visibleWidthPx);
      gizmos?.setPanXPx(lastPanXPx);
      if (!playing) pushViewportToWasm();
      gizmos?.render();
    },
    onPlayFromCursor: (xPx, yPx) => {
      void startPlaytestInternal({ x: Math.max(0, Math.round(xPx - 24)), y: Math.max(32, Math.min(FLOOR_Y, Math.round(yPx))) });
    },
    onContextMenu: (worldX, worldY, hitRef, clientX, clientY) => {
      chrome.openContextMenu(clientX, clientY, worldX, worldY, hitRef);
    },
    onPaintStamp: () => {
      playDirectStudioCue('paint');
    },
    onUiClick: () => {
      controller?.audio.unlock(0, false);
      controller?.audio.playUiClick();
    },
  });
  canvas2d.setRulersVisible(layoutPrefs.showRulers);
  chrome.setRulersVisible(canvas2d.isRulersVisible());

  // Mount full-bleed Blood Wasm32 viewport canvas + zero-Three.js direct-edit gizmo overlay inside 3D pane.
  slots.viewport3dHost.innerHTML = '';
  slots.viewport3dHost.style.position = 'relative';
  const gameCanvas = document.createElement('canvas');
  gameCanvas.id = 'game-canvas';
  gameCanvas.setAttribute('role', 'application');
  gameCanvas.setAttribute('aria-label', 'Super Mango Whimsy Blood 3D Viewport');
  gameCanvas.tabIndex = 0;
  gameCanvas.style.cssText = 'display:block;width:100%;height:100%;outline:none;';
  slots.viewport3dHost.appendChild(gameCanvas);

  gizmos = new BloodStudioGizmoOverlay(slots.viewport3dHost, store, {
    onPanDeltaXPx: (deltaXPx) => {
      lastPanXPx = Math.max(0, Math.min(worldWidthPx(store.level), lastPanXPx + deltaXPx));
      canvas2d?.panToX(lastPanXPx);
      gizmos?.setPanXPx(lastPanXPx);
      pushViewportToWasm();
      gizmos?.render();
    },
    onOpenContextMenu: (clientX, clientY, worldX, worldY, ref) => {
      chrome.openContextMenu(clientX, clientY, worldX, worldY, ref);
    },
    onEntityAudioCue: (cue) => {
      playDirectStudioCue(cue);
    },
    onPlayFromCursor: (xPx, yPx) => {
      void startPlaytestInternal({ x: xPx, y: yPx });
    },
    onZoomDelta: (nextZoomMul) => {
      editZoomMul = nextZoomMul;
      pushViewportToWasm(false);
    },
    onEyedropperSample: (kind) => {
      chrome.setSavedToast(`Eyedropper: ${ENTITY_CATALOG[kind]?.label ?? kind}`, 'ok');
    },
    onToast: (msg, variant) => {
      chrome.setSavedToast(msg, variant);
    },
  });
  gizmos.setEnabled(layoutPrefs.direct3dEdit);
  chrome.setDirectEdit3d(layoutPrefs.direct3dEdit);

  const onWindowResize = () => {
    gizmos?.resize();
    gizmos?.render();
  };
  window.addEventListener('resize', onWindowResize);

  const unsubStore = store.subscribe((s) => {
    syncDocumentTitle();
    syncStudioPresence(playing);
    const nextMood = s.level.defaultLighting ?? 'sunny';
    if (nextMood !== lastSyncedLighting) {
      lastSyncedLighting = nextMood;
      controller?.setLightingMood(moodToIndex(s.level));
    }
    gizmos?.render();

    if (s.levelVersion === lastLevelVersion && !suppressSealViewportSync) {
      return;
    }
    lastLevelVersion = s.levelVersion;
    if (suppressSealViewportSync) {
      prevUndoLen = s.undoStack.length;
      prevRedoLen = s.redoStack.length;
      prevEntityCount = countLevelEntities(s.level);
      return;
    }
    if (!s.isInTransaction) {
      clearCheck.syncLevel(s.level);
    }

    const nextUndoLen = s.undoStack.length;
    const nextRedoLen = s.redoStack.length;
    const nextEntityCount = countLevelEntities(s.level);
    if (suppressAutoAudioSync) {
      suppressAutoAudioSync = false;
    } else if (controller && !controller.audio.isMuted()) {
      const nowMs = typeof performance !== 'undefined' ? performance.now() : Date.now();
      if (nowMs - lastDirectCueAtMs > 40) {
        if (nextUndoLen < prevUndoLen && nextRedoLen > prevRedoLen) {
          controller.audio.playStudioCue('undo');
        } else if (nextRedoLen < prevRedoLen && nextUndoLen > prevUndoLen) {
          controller.audio.playStudioCue('redo');
        } else if (nextEntityCount > prevEntityCount) {
          controller.audio.playStudioCue(s.tool === 'prefab' ? 'prefab' : 'place');
        } else if (nextEntityCount < prevEntityCount) {
          controller.audio.playStudioCue('erase');
        }
      }
    }
    prevUndoLen = nextUndoLen;
    prevRedoLen = nextRedoLen;
    prevEntityCount = nextEntityCount;

    scheduleSyncToWasm(false);

    if (!s.isInTransaction) {
      cancelPendingAutosave();
      if (!s.isCreatorLocked && !packRunner.isActive() && !isEndlessActive()) {
        autosaveTimer = setTimeout(() => {
          autosaveTimer = null;
          if (!disposed && !store.isCreatorLocked && !packRunner.isActive() && !isEndlessActive()) {
            if (!saveAutosaveDraft(store.level)) {
              chrome.setSavedToast('Storage full — could not autosave draft', 'warn');
            }
          }
        }, 450);
      }
    }
  });

  const onKeyDown = (e: KeyboardEvent): void => {
    if (disposed) return;
    const mod = e.ctrlKey || e.metaKey;
    const keyLower = e.key.toLowerCase();

    if (playing) {
      if (e.code === 'Escape' || (e.code === 'F5' && !e.repeat) || (e.code === 'KeyP' && !e.repeat && !mod && !e.shiftKey)) {
        e.preventDefault();
        stopPlaytestCommon();
      } else if (e.code === 'KeyR' && !e.repeat && !mod) {
        e.preventDefault();
        void startPlaytestInternal(lastPlaytestStartPos, lastPlaytestSegmentId);
      } else if ((e.code === 'Tab' || e.code === 'KeyE') && !e.repeat && !mod) {
        e.preventDefault();
        actions.onEditHerePlaytest?.();
      } else if (e.code === 'F3' && !e.repeat) {
        e.preventDefault();
        if (e.shiftKey) {
          toggleGpuPerfOverlay();
        } else {
          setPhysicsDebug(!debugOverlay);
        }
      } else if (e.code === 'Period') {
        e.preventDefault();
        controller?.stepStudioSingleFrame();
      }
      return;
    }

    if (isTypingTarget(e.target)) {
      if (e.code === 'Escape') {
        (e.target as HTMLElement).blur();
        chrome.openModal(null);
      }
      return;
    }

    if (!e.isComposing && e.code !== 'Escape') {
      controller?.audio.unlock(0, false);
    }

    if (mod) {
      if (keyLower === 'z' && !e.shiftKey) {
        e.preventDefault();
        if (store.undo()) controller?.audio.playStudioCue('undo');
      } else if ((keyLower === 'z' && e.shiftKey) || keyLower === 'y') {
        e.preventDefault();
        if (store.redo()) controller?.audio.playStudioCue('redo');
      } else if (keyLower === 'c') {
        if (!store.isCreatorLocked && store.selection.length > 0) {
          e.preventDefault();
          const count = store.copySelection();
          chrome.setSavedToast(`Copied ${count} item${count === 1 ? '' : 's'}`);
        }
      } else if (keyLower === 'v') {
        if (!store.isCreatorLocked && store.clipboard.length > 0) {
          e.preventDefault();
          const range = canvas2d?.getViewportRange();
          const pasted = store.pasteAt(range ? range.centerX : lastPanXPx, FLOOR_Y - 48);
          if (pasted.length > 0) {
            controller?.audio.playStudioCue('place');
            chrome.setSavedToast(`Pasted ${pasted.length} item${pasted.length === 1 ? '' : 's'}`);
          }
        }
      } else if (keyLower === 'd') {
        if (!store.isCreatorLocked && store.selection.length > 0) {
          e.preventDefault();
          if (store.duplicateSelection().length > 0) controller?.audio.playStudioCue('place');
        }
      } else if (keyLower === 's') {
        e.preventDefault();
        saveCurrentToLibrary();
      } else if (keyLower === 'k') {
        e.preventDefault();
        chrome.openModal('palette');
      }
      return;
    }

    if (!e.repeat && /^Digit[1-5]$/.test(e.code)) {
      const slot = Number(e.code.slice(5)) as CameraBookmarkSlot;
      if (e.shiftKey && !e.altKey) {
        e.preventDefault();
        const saved = canvas2d?.setCameraBookmarkFromCurrent(slot);
        if (saved) chrome.setSavedToast(`Saved Camera Bookmark #${slot}`, 'ok');
        return;
      }
      if (e.altKey && !e.shiftKey) {
        e.preventDefault();
        const jumped = canvas2d?.jumpToCameraBookmark(slot);
        if (jumped) {
          const range = canvas2d?.getViewportRange();
          if (range) {
            lastPanXPx = Math.max(0, range.centerX - range.visibleW * 0.5);
            gizmos?.setPanXPx(lastPanXPx);
            pushViewportToWasm();
            gizmos?.render();
          }
          chrome.setSavedToast(`Jumped to Bookmark #${slot}`, 'ok');
        } else {
          chrome.setSavedToast(`No Camera Bookmark in slot #${slot}`, 'default');
        }
        return;
      }
    }

    if (e.altKey) return;

    if (e.code === 'Delete' || e.code === 'Backspace') {
      if (store.selection.length > 0) {
        e.preventDefault();
        if (store.deleteSelection() > 0) controller?.audio.playStudioCue('erase');
      }
    } else if (e.code === 'Escape') {
      if (chrome.isStartHubOpen()) {
        e.preventDefault();
        chrome.closeStartHub();
        return;
      }
      if (chrome.isFullscreenPlay()) {
        e.preventDefault();
        actions.onToggleFullscreenPlay?.();
        return;
      }
      chrome.openModal(null);
      store.clearSelection();
    } else if (e.code === 'F11' && !e.repeat) {
      e.preventDefault();
      actions.onToggleFullscreenPlay?.();
    } else if (e.code === 'F3' && !e.repeat) {
      e.preventDefault();
      if (e.shiftKey) {
        toggleGpuPerfOverlay();
      } else {
        setPhysicsDebug(!debugOverlay);
      }
    } else if ((e.code === 'F5' || e.code === 'KeyP') && !e.repeat) {
      e.preventDefault();
      if (e.code === 'KeyP' && e.shiftKey && lastPausedPlayPos) {
        void startPlaytestInternal(lastPausedPlayPos);
      } else {
        togglePlaytest();
      }
    } else if (e.code === 'KeyG' && !e.repeat) {
      e.preventDefault();
      const idx = GRID_CYCLE.indexOf(store.gridSizePx);
      const nextGrid = GRID_CYCLE[(idx + 1) % GRID_CYCLE.length];
      store.setGridSizePx(nextGrid);
      store.setSnapToGrid(nextGrid > 0);
      chrome.setSavedToast(nextGrid > 0 ? `Grid Snap: ${nextGrid}px` : 'Grid Snap: Free');
    } else if (e.code === 'KeyM' && !e.repeat) {
      e.preventDefault();
      if (e.shiftKey) {
        const nextSim = !(canvas2d?.isMotionSimEnabled() ?? false);
        canvas2d?.setMotionSimEnabled(nextSim);
        chrome.setMotionSim(nextSim);
        chrome.setSavedToast(nextSim ? '2D Motion Sim: ON' : '2D Motion Sim: OFF');
      } else {
        const muted = actions.onToggleMute?.() ?? false;
        chrome.setSavedToast(muted ? 'Audio Muted' : 'Audio On', muted ? 'default' : 'ok');
      }
    } else if (e.code === 'KeyF' && !e.repeat) {
      e.preventDefault();
      canvas2d?.fitCourse();
    } else if (e.code === 'KeyI' && !e.repeat) {
      const candidate = canvas2d?.getHoverRef() ?? gizmos?.getHoverRef() ?? store.selection[0] ?? null;
      if (candidate && candidate.kind !== 'player_start') {
        e.preventDefault();
        store.setActiveBrushKind(candidate.kind);
        store.setTool('place');
        chrome.setSavedToast(`Eyedropper: ${ENTITY_CATALOG[candidate.kind]?.label ?? candidate.kind}`, 'ok');
      }
    } else if (e.key === '?') {
      e.preventDefault();
      chrome.openModal('shortcuts');
    } else if (/^Digit[1-7]$/.test(e.code) && !e.shiftKey && !e.repeat) {
      const toolIdx = Number(e.code.slice(5)) - 1;
      const tool = TOOL_HOTKEYS[toolIdx];
      if (tool) {
        e.preventDefault();
        store.setTool(tool);
      }
    } else if (e.code === 'Digit8' && !e.shiftKey && !e.repeat) {
      e.preventDefault();
      store.setTool('play_cursor');
    } else if (
      store.selection.length > 0 &&
      (e.code === 'ArrowLeft' || e.code === 'ArrowRight' || e.code === 'ArrowUp' || e.code === 'ArrowDown')
    ) {
      e.preventDefault();
      const step = e.shiftKey ? 16 : 4;
      const dx = e.code === 'ArrowLeft' ? -step : e.code === 'ArrowRight' ? step : 0;
      const dy = e.code === 'ArrowUp' ? -step : e.code === 'ArrowDown' ? step : 0;
      store.nudgeSelection(dx, dy);
    }
  };

  const onDragOver = (e: DragEvent): void => {
    if (!e.dataTransfer) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'copy';
  };
  const onDrop = (e: DragEvent): void => {
    const file = e.dataTransfer?.files?.[0];
    if (!file) return;
    const lowerName = file.name.toLowerCase();
    if (
      !lowerName.endsWith('.json') &&
      !lowerName.endsWith('.smwlevel') &&
      !lowerName.endsWith('.smwpack') &&
      file.type !== 'application/json'
    ) {
      return;
    }
    e.preventDefault();
    void file
      .text()
      .then((raw) => {
        const maybePack = (() => {
          if (lowerName.endsWith('.smwpack')) return true;
          try {
            const p = JSON.parse(raw) as unknown;
            return Boolean(p && typeof p === 'object' && Array.isArray((p as { stages?: unknown }).stages));
          } catch {
            return false;
          }
        })();
        if (maybePack) {
          const pack = importPackFromJson(raw);
          savePackToLibrary(pack);
          chrome.seedDraftPack(pack);
          chrome.openModal('library');
          chrome.setSavedToast(`Imported pack "${pack.name}" (${pack.stages.length} stages)`, 'ok');
          return;
        }
        importDecodedLevel(importLevelFromJson(raw), null, 'Imported');
      })
      .catch((err) => {
        chrome.setSavedToast(err instanceof Error ? err.message : 'Invalid JSON course file', 'warn');
      });
  };
  const onRootPointerDown = (): void => {
    controller?.audio.unlock(0, false);
  };
  root.addEventListener('pointerdown', onRootPointerDown, { passive: true });
  window.addEventListener('keydown', onKeyDown);
  root.addEventListener('dragover', onDragOver);
  root.addEventListener('drop', onDrop);

  const loadLobbyStageById = async (lobbyId: string): Promise<void> => {
    const info = await bridge.readLobbyStage(lobbyId);
    if (!info) return;
    if (info.workshopFileId) {
      const content = await bridge.loadWorkshopItemContent(info.workshopFileId);
      if (content) {
        const { parseWorkshopContent } = await import('../editor/workshop');
        const parsed = parseWorkshopContent(content);
        if (parsed.kind === 'stage') {
          importDecodedLevel(parsed.level, null, 'Lobby');
          return;
        }
      }
    }
    if (info.shareCode) {
      try {
        importDecodedLevel(await decodeLevelShareCode(info.shareCode), null, 'Lobby');
      } catch {
        // Ignore malformed lobby share code
      }
    }
  };
  const unsubscribeSteamEvents = bridge.onSteamEvent((ev) => {
    if (ev.type === 'lobby_join_requested' && ev.lobbyId) void loadLobbyStageById(ev.lobbyId);
  });
  if (bridge.isDesktop) {
    void bridge.getUserProfile().then((profile) => {
      if (profile?.displayName && !store.level.creatorName && !store.isCreatorLocked) {
        if (store.level.creatorSeal) store.applyCreatorSealMetadata(store.level.creatorSeal, profile.displayName);
        else store.updateLevelMeta({ creatorName: profile.displayName });
      }
    });
    const lobbyParam = (params.get('lobby') || '').trim();
    if (lobbyParam) void loadLobbyStageById(lobbyParam);
  }

  // Wire Gamepad Studio controller lazily (yields automatically during active playtest)
  let gamepadPlaceDrag: PlaceDragContext | null = null;
  let gamepadWireOriginUid: string | null = null;
  let gamepadStudio: GamepadStudioController | null = null;
  let gamepadInitStarted = false;
  const initGamepadStudioOnce = () => {
    if (gamepadInitStarted || disposed) return;
    gamepadInitStarted = true;
    void import('../editor/gamepadStudio').then(({ GamepadStudioController: Ctrl }) => {
      if (disposed) return;
      gamepadStudio = new Ctrl(
        {
          isPlaying: () => playing,
          isModalOpen: () => chrome.getActiveModal() !== null || chrome.isRadialWheelOpen(),
          closeModal: () => {
            if (chrome.isRadialWheelOpen()) chrome.closeRadialWheel();
            else chrome.openModal(null);
          },
          navigateModal: (dir) => chrome.navigateModalFocus(dir),
          activateModalFocus: () => chrome.activateModalFocusedElement(),
          cycleModalTab: (delta) => chrome.cycleModalTab(delta),
          getGridSnapPx: () => store.gridSizePx || 16,
          moveCursor: (dx, dy) => {
            canvas2d?.moveGamepadCursor(dx, dy);
          },
          panCamera: (dx) => {
            if (canvas2d) canvas2d.panToX(canvas2d.getViewportRange().centerX + dx);
          },
          zoomBy: (factor) => {
            if (canvas2d) canvas2d.setZoom(canvas2d.getZoom() * factor);
          },
          confirmAtCursor: () => {
            const res = canvas2d?.confirmAtGamepadCursor();
            if (res?.action === 'placed') playDirectStudioCue('place');
            else if (res?.action === 'erased') playDirectStudioCue('erase');
          },
          beginConfirmHoldAtCursor: () => {
            if (!canvas2d || store.isCreatorLocked || store.tool !== 'place' || !isDragSizableKind(store.activeBrushKind)) {
              return false;
            }
            const cur = canvas2d.getGamepadCursor();
            const baseFloorGaps =
              store.activeBrushKind === 'floor_gap' ? [...(store.level.floor_gaps ?? [])] : undefined;
            store.beginTransaction();
            const added = store.addEntity(store.activeBrushKind, cur.x, cur.y, undefined, {
              snapOverride: true,
              selectNew: true,
            });
            if (!added && store.activeBrushKind !== 'floor_gap') {
              store.cancelTransaction();
              return false;
            }
            applyInitialAutoConnect(store, added, false);
            gamepadPlaceDrag = {
              mode: 'place',
              kind: store.activeBrushKind,
              ref: added,
              startX: cur.x,
              startY: cur.y,
              lastX: cur.x,
              lastY: cur.y,
              sized: false,
              badgeText: '',
              baseFloorGaps,
            };
            return true;
          },
          dragConfirmHoldAtCursor: () => {
            if (!canvas2d || !gamepadPlaceDrag) return;
            const cur = canvas2d.getGamepadCursor();
            const g = store.gridSizePx || 16;
            applyPlaceCreateDrag(
              store,
              gamepadPlaceDrag,
              { x: cur.x, y: cur.y },
              false,
              (v, alt) => (alt || g <= 0 ? Math.round(v) : Math.round(v / g) * g),
            );
          },
          endConfirmHoldAtCursor: () => {
            if (!gamepadPlaceDrag) return;
            const msg = gamepadPlaceDrag.badgeText;
            store.commitTransaction('Gamepad Size Create');
            gamepadPlaceDrag = null;
            playDirectStudioCue('place');
            if (msg) chrome.setSavedToast(msg, 'ok');
          },
          eraseAtCursor: () => {
            if (canvas2d?.eraseAtGamepadCursor()) playDirectStudioCue('erase');
          },
          cycleTool: (dir) => {
            const idx = TOOL_HOTKEYS.indexOf(store.tool);
            store.setTool(TOOL_HOTKEYS[(idx + dir + TOOL_HOTKEYS.length) % TOOL_HOTKEYS.length]);
          },
          cycleBrush: (dir) => {
            const idx = ENTITY_KINDS.indexOf(store.activeBrushKind);
            const next = ENTITY_KINDS[(idx + dir + ENTITY_KINDS.length) % ENTITY_KINDS.length];
            store.setActiveBrushKind(next);
            if (store.tool === 'select' || store.tool === 'pan' || store.tool === 'erase') {
              store.setTool('place');
            }
            chrome.setSavedToast(`Brush: ${ENTITY_CATALOG[next]?.label ?? next}`);
          },
          isPrefabToolActive: () => store.tool === 'prefab',
          cyclePrefab: (dir) => {
            const allPrefabs = [
              ...loadCustomPrefabs().map((p) => ({ id: p.id, name: p.name })),
              ...ARCHITECTURAL_PREFABS.map((p) => ({ id: p.id, name: p.name })),
            ];
            if (allPrefabs.length === 0) return;
            const curIdx = Math.max(0, allPrefabs.findIndex((p) => p.id === store.activePrefabId));
            const next = allPrefabs[(curIdx + dir + allPrefabs.length) % allPrefabs.length];
            store.setActivePrefabId(next.id);
            chrome.setSavedToast(`Prefab: ${next.name}`);
          },
          toggleWireLinkAtCursor: () => {
            if (!canvas2d || store.isCreatorLocked) return;
            const cur = canvas2d.getGamepadCursor();
            const hit = canvas2d.hitTestAtWorld(cur.x, cur.y);
            if (!gamepadWireOriginUid) {
              if (hit && WIRE_SOURCE_SET.has(hit.kind)) {
                const uid = ensureEntityUid(store.level, hit);
                if (uid) {
                  gamepadWireOriginUid = uid;
                  chrome.setSavedToast('Wire Source Armed - Press L3 on Target');
                }
              } else {
                chrome.setSavedToast('Move cursor over P-Switch / Key / Sensor for L3 Wire');
              }
              return;
            }
            const originRef = findEntityRefByUid(store.level, gamepadWireOriginUid);
            if (originRef && hit) {
              const w = store.connectWire(originRef, hit, 'toggle');
              chrome.setSavedToast(w ? 'Connected Signal Wire' : 'Wire cancelled', w ? 'ok' : 'default');
            }
            gamepadWireOriginUid = null;
          },
          addTrackNodeAtCursor: () => {
            if (!canvas2d || store.isCreatorLocked) return;
            const selTrack = store.selection.find((r) => r.kind === 'track_rail');
            const idx = selTrack ? selTrack.index : (store.level.tracks?.length ?? 0) - 1;
            if (idx < 0) return;
            const cur = canvas2d.getGamepadCursor();
            if (store.addTrackNode(idx, cur.x, cur.y)) {
              playDirectStudioCue('place');
              chrome.setSavedToast(`Added Track Node at ${cur.x},${cur.y}`, 'ok');
            }
          },
          getBrushKinds: () => ENTITY_KINDS,
          toggleRadialWheel: () => chrome.toggleRadialWheel(),
          isRadialWheelOpen: () => chrome.isRadialWheelOpen(),
          aimRadialWheel: (lx, ly) => chrome.aimRadialWheel(lx, ly),
          confirmRadialWheel: () => chrome.confirmRadialWheel(),
          closeRadialWheel: () => chrome.closeRadialWheel(),
          togglePlaytest,
          pauseToEditHere: () => {
            actions.onEditHerePlaytest?.();
          },
          togglePhysicsDebug: () => {
            actions.onTogglePhysicsDebug?.();
          },
          cycleSlowMo: () => {
            cycleSlowMo();
          },
          renameStage: (nextName) => store.updateLevelMeta({ name: nextName }),
          getStageName: () => store.level.name,
        },
        (glyphs) => chrome.setGamepadGlyphs(glyphs),
      );
      gamepadStudio.start();
    });
  };
  const onStudioGamepadConnected = () => initGamepadStudioOnce();
  const initialPads = typeof navigator !== 'undefined' && typeof navigator.getGamepads === 'function'
    ? navigator.getGamepads()
    : null;
  if (initialPads && Array.from(initialPads).some((p) => Boolean(p && p.connected !== false))) {
    initGamepadStudioOnce();
  } else if (typeof window !== 'undefined') {
    window.addEventListener('gamepadconnected', onStudioGamepadConnected, { once: true });
  }

  const forceHub = params.get('hub') === '1';
  const skipHub =
    params.has('level') ||
    params.has('pack') ||
    params.has('lobby') ||
    params.has('stage') ||
    params.get('nohub') === '1' ||
    params.get('smoke') === '1' ||
    (typeof navigator !== 'undefined' && navigator.webdriver && !forceHub);
  if (forceHub || !skipHub) {
    chrome.openStartHub();
  }

  let statsIdleTimer: ReturnType<typeof setTimeout> | null = null;
  const schedulePlaytestStatsTick = () => {
    if (disposed) return;
    if (playing || gpuPerfOverlay?.isVisible()) {
      if (statsIdleTimer !== null) {
        clearTimeout(statsIdleTimer);
        statsIdleTimer = null;
      }
      statsRaf = window.requestAnimationFrame(tickPlaytestStats);
    } else if (statsIdleTimer === null) {
      statsIdleTimer = setTimeout(() => {
        statsIdleTimer = null;
        if (!disposed) statsRaf = window.requestAnimationFrame(tickPlaytestStats);
      }, 100);
    }
  };

  const tickPlaytestStats = () => {
    if (controller) {
      const gpuVis = Boolean(gpuPerfOverlay?.isVisible());
      const skipIdlePoll = !playing && !gpuVis && (document.hidden || chrome.getViewMode() === '2d');
      if (!skipIdlePoll) {
      const s = controller.getHudSnapshot();
      if (s.camFovy > 1) {
        const camChanged =
          Math.abs(s.camEyeX - prevCamEyeX) > 1e-3 ||
          Math.abs(s.camEyeY - prevCamEyeY) > 1e-3 ||
          Math.abs(s.camEyeZ - prevCamEyeZ) > 1e-3 ||
          Math.abs(s.camTgtX - prevCamTgtX) > 1e-3 ||
          Math.abs(s.camTgtY - prevCamTgtY) > 1e-3 ||
          Math.abs(s.camFovy - prevCamFovy) > 1e-2;
        if (camChanged) {
          prevCamEyeX = s.camEyeX;
          prevCamEyeY = s.camEyeY;
          prevCamEyeZ = s.camEyeZ;
          prevCamTgtX = s.camTgtX;
          prevCamTgtY = s.camTgtY;
          prevCamFovy = s.camFovy;
          gizmos?.setLiveCameraPose(
            { x: s.camEyeX, y: s.camEyeY, z: s.camEyeZ },
            { x: s.camTgtX, y: s.camTgtY, z: 0 },
            s.camFovy,
          );
          if (!playing) gizmos?.render();
        }
      }
      if (gpuVis && gpuPerfOverlay) {
        const qa = controller.qa;
        const telemetry: GpuFrameTelemetry = {
          source: 'cpu-fallback',
          supported: false,
          shadowMs: 0,
          sceneMs: 0,
          aoSscsMs: 0,
          dofMs: 0,
          bloomMs: 0,
          gradeCasMs: 0,
          totalGpuMs: qa.avgFrameMs,
          frameCpuMs: qa.avgFrameMs,
          fps: qa.fps,
          drsScale: 1,
          casStrength: 0.45,
          quality: studioQuality,
          msaaSamples: 4,
          backendLabel: `Blood Wasm32 · ${qa.backend === 'webgpu' ? 'WebGPU' : 'WebGL2'}`,
        };
        gpuPerfOverlay.update(telemetry);
      }
      if (playing) {
        gizmos?.setPlayCameraX(s.camX);
        if (debugOverlay) {
          gizmos?.setPhysicsDebug(true, {
            playerXPx: s.playerXPx,
            playerYPx: s.playerYPx,
            vx: s.playerVx,
            vy: s.playerVy,
            onGround: s.grounded,
            coyoteTimer: s.coyoteTimer,
            jumpBufferTimer: s.jumpBufferTimer,
            timeScale: slowMoScale,
            framePaused: s.playtestFramePaused,
            stepCount: s.playtestStepCount,
          });
        } else {
          gizmos?.setPhysicsDebug(false, null);
        }
      if (chrome.getViewMode() === 'split' && !suppress3dCameraSync) {
        suppress3dCameraSync = true;
        canvas2d?.panToX(s.playerXPx);
        suppress3dCameraSync = false;
      }
      if (s.playtestDeaths > prevPlaytestDeaths) {
        prevPlaytestDeaths = s.playtestDeaths;
        const cause = s.playtestLastDeathPit ? 'pit' : 'hazard';
        store.recordDeathPoint({
          x: s.playtestLastDeathXPx,
          y: s.playtestLastDeathYPx,
          cause,
          tSec: s.playtestTimeSec,
        });
        if (endlessRunner?.isActive()) {
          const deadRes = endlessRunner.onPlayerDeath();
          chrome.setEndlessRunnerState(deadRes.snapshot);
          if (deadRes.gameOver) {
            stopPlaytestCommon();
            schedulePlaytestStatsTick();
            return;
          }
        } else if (packRunner.isActive()) {
          const deadRes = packRunner.onPlayerDeath();
          chrome.setPackRunnerState(deadRes.snapshot);
          if (deadRes.gameOver) {
            stopPlaytestCommon();
            schedulePlaytestStatsTick();
            return;
          }
        }
      }

      recordGhostSample(s, false);

      const condCheck = evaluateClearCondition(store.level, {
        keysCollected: s.keysCollected,
        totalKeys: s.totalKeys,
        wonderCoinsCollected: s.wonderCoins,
        totalWonderCoins: s.totalWonderCoins,
        damageTaken: s.noDamage ? 0 : 1,
        elapsedSec: s.playtestTimeSec,
        enemiesRemaining: Math.max(0, playtestTotalEnemies - s.stomps),
      });
      const showCond = condCheck.condition !== 'reach_goal';

      chrome.setPlaytestState(true, {
        hearts: s.hearts,
        coins: s.coins,
        timeSec: s.playtestTimeSec,
        xPx: s.playerXPx,
        yPx: s.playerYPx,
        wonder: s.wonderActive,
        cleared: s.playtestGoalReached,
        bestClearTimeSec: getBestClearForLevel(),
        keysCollected: s.keysCollected,
        totalKeys: s.totalKeys,
        wonderCoinsCollected: s.wonderCoins,
        totalWonderCoins: s.totalWonderCoins,
        pSwitchRemainingSec: s.pSwitchSec,
        pSwitchDurationSec: playtestPSwitchDur,
        clearConditionLabel: showCond ? CLEAR_CONDITION_META[condCheck.condition].shortLabel : '',
        clearConditionMet: condCheck.allowed,
      });

      if (s.playtestGoalReached && !prevGoalReached) {
        recordGhostSample(s, true);
        const key = cachedBestClearVer === store.levelVersion && cachedBestClearKey ? cachedBestClearKey : computeBestClearKey(store.level);
        const curBest = bestClearTimes[key];
        if (curBest === undefined || s.playtestTimeSec < curBest) {
          bestClearTimes[key] = s.playtestTimeSec;
          cachedBestClearVer = store.levelVersion;
          cachedBestClearKey = key;
          cachedBestClearTime = s.playtestTimeSec;
          saveBestClearTimes(bestClearTimes);
          if (activeGhostSamples.length >= 2) store.setBestClearGhost(activeGhostSamples);
        }
        if (endlessRunner?.isActive()) {
          const snap = endlessRunner.onStageCleared(s.playtestTimeSec, s.coins);
          chrome.setEndlessRunnerState(snap);
          updateEndlessRichPresence(snap.streak, snap.biome);
          chrome.setSavedToast(`Endless Clear! Streak ${snap.streak}`, 'ok');
        } else if (packRunner.isActive()) {
          const res = packRunner.onStageCleared(s.playtestTimeSec, s.coins);
          chrome.setPackRunnerState(res.snapshot);
          if (res.done) {
            const p = packRunner.getPack();
            if (p) verifiedPackSignatures.add(computePackVerifySignature(p));
            chrome.setSavedToast(`Pack Clear! Score ${res.snapshot.score}`, 'ok');
          } else {
            chrome.setSavedToast('Cleared! Advancing to next stage…', 'ok');
            clearPackAdvanceTimer();
            packAdvanceTimer = setTimeout(() => {
              packAdvanceTimer = null;
              const nextStage = packRunner.advanceToNextStage();
              if (nextStage && !disposed) startPackStagePlay(nextStage);
            }, 1600);
          }
        } else {
          const cc = clearCheck.recordClear(s.playtestTimeSec);
          if (cc.allCleared) {
            recordStudioVerified(store.level);
            if (currentSavedEntryId) markStageVerified(currentSavedEntryId, true);
            chrome.setSavedToast(`Course Clear-Check Sealed! (${cc.clearedCount}/${cc.totalCount})`, 'ok');
          } else if (cc.counted && cc.nextPending) {
            chrome.setSavedToast(
              `Cleared ${cc.segmentLabel} (${cc.clearedCount}/${cc.totalCount}) - Beat ${cc.nextPending.label}!`,
              'ok',
            );
          } else if (!cc.counted) {
            chrome.setSavedToast(
              `Cleared from cursor in ${s.playtestTimeSec.toFixed(2)}s (start from Spawn/CP to seal Clear-Check)`,
              'warn',
            );
          }
        }
      }
      prevGoalReached = s.playtestGoalReached;
      }
      }
    }
    schedulePlaytestStatsTick();
  };
  schedulePlaytestStatsTick();

  const get3dStats = (): Viewport3DStats => {
    const rStats = controller?.getRenderStats();
    const rect = gameCanvas.getBoundingClientRect();
    const camX = playing ? (controller?.getHudSnapshot().camX ?? 4.35) : computeBloodEditCamX(lastPanXPx, rect.width || 1, rect.height || 1);
    return {
      programCount: rStats?.programs ?? 10,
      geometries: rStats?.geometries ?? 0,
      textures: rStats?.textures ?? 0,
      tris: rStats?.tris ?? 0,
      calls: rStats?.calls ?? 0,
      isReady: Boolean(controller),
      isPlaying: playing,
      lightingPreset: (store.level.defaultLighting || 'sunny') as LightingPreset,
      contextLost: rStats?.contextLost ?? false,
      wonderPreview,
      status: controller ? 'ready' : 'loading',
      cameraX: Math.round(camX * 48),
      zoom: Number((getBloodCameraPreset(cameraPreset).zoomMul * (playing ? 1 : editZoomMul)).toFixed(2)),
      cameraPreset,
      bestClearTimeSec: getBestClearForLevel(),
      ghostPoints: store.ghostTrail.length,
      rebuildCount,
      entityRebuildCount,
      directEdit3d: gizmos?.isEnabled() ?? false,
    };
  };

  window.__EDITOR_API__ = {
    getStats: () => ({
      ready: true,
      viewMode: chrome.getViewMode(),
      tool: store.tool,
      activeBrushKind: store.activeBrushKind,
      activePrefabId: store.activePrefabId,
      gridSizePx: store.gridSizePx,
      dirty: store.dirty,
      muted: controller?.audio.isMuted() ?? false,
      canUndo: store.canUndo,
      canRedo: store.canRedo,
      undoCount: store.undoStack.length,
      redoCount: store.redoStack.length,
      selectionCount: store.selection.length,
      ghostPoints: store.ghostTrail.length,
      isPlaying: playing,
      is3dReady: Boolean(controller),
      backend: controller?.qa.backend ?? 'pending',
      quality: studioQuality,
      levelId: store.level.id,
      levelName: store.level.name,
      phaseCode: store.level.phaseCode || '1-1',
      lightingPreset: store.level.defaultLighting || 'sunny',
      analytics: store.analytics,
      validationScore: store.validation.scoreLabel,
      validationIssueCount: store.validation.issues.length,
      creatorVerified: isCurrentLevelVerified(),
      isCreatorLocked: store.isCreatorLocked,
      worldWidthPx: worldWidthPx(store.level),
      cameraPreset,
      bestClearTimeSec: getBestClearForLevel(),
      rulersVisible: canvas2d?.isRulersVisible() ?? false,
    }),
    getLevel: () => structuredClone(store.level),
    loadTemplate: (id: string) => {
      const resolved = resolveTemplateByIdSync(id);
      if (!resolved) return false;
      cancelPendingAutosave();
      currentSavedEntryId = null;
      clearCheck.endAttempt();
      activePackCreatorSeal = null;
      activeLoadedPack = null;
      store.setCreatorLocked(false);
      withSilentAutoAudio(() => {
        store.setLevel(resolved, { resetHistory: true, markDirty: false });
      });
      clearCheck.syncLevel(store.level, { forceReset: true });
      canvas2d?.fitCourse();
      scheduleSyncToWasm(true);
      return true;
    },
    resetEmptyStage: (meta?: Partial<LevelData>) => {
      cancelPendingAutosave();
      currentSavedEntryId = null;
      clearCheck.endAttempt();
      activePackCreatorSeal = null;
      activeLoadedPack = null;
      store.setCreatorLocked(false);
      withSilentAutoAudio(() => {
        store.setLevel(
          createBlankLevel({
            ...meta,
            floor_gaps: meta?.floor_gaps ?? [],
            last_star: meta?.last_star !== undefined ? meta.last_star : null,
            wonder_flower: meta?.wonder_flower !== undefined ? meta.wonder_flower : null,
            wonder_seed: meta?.wonder_seed !== undefined ? meta.wonder_seed : null,
          }),
          { resetHistory: true, markDirty: false, label: 'Empty Stage' },
        );
      });
      clearCheck.syncLevel(store.level, { forceReset: true });
      canvas2d?.fitCourse();
      scheduleSyncToWasm(true);
    },
    updateEntity: (ref, patch) => Boolean(store.updateEntity(ref, patch)),
    updateLevelMeta: (patch) => store.updateLevelMeta(patch),
    setLighting: (preset: LightingPreset) => store.setLightingPreset(preset),
    computeBalanceReport: () => store.computeBalanceReport(),
    exportTypeScript: (opts?: ExportTypeScriptOptions) => exportLevelAsTypeScript(store.level, opts),
    setViewMode: (m: StudioViewMode) => actions.onViewModeChange(m),
    setTool: (t: ToolMode) => {
      store.setTool(t);
      gizmos?.render();
    },
    setBrush: (k: EntityKind) => {
      store.setActiveBrushKind(k);
      gizmos?.render();
    },
    addEntity: (kind, x, y, overrides) => store.addEntity(kind, x, y, overrides),
    stampCoinArc: (x0, y0, x1, y1, count = 5, arcHeightPx = 48) =>
      store.stampCoinArc(x0, y0, x1, y1, count, arcHeightPx),
    connectWire: (fromRef, toRef, action = 'toggle') => store.connectWire(fromRef, toRef, action),
    addTrackNode: (trackIndex, x, y) => store.addTrackNode(trackIndex, x, y),
    attachToParent: (riderRef, parentRef) => store.attachToParent(riderRef, parentRef),
    stampPrefab: (prefabId, xPx, yPx = FLOOR_Y) => store.stampPrefab(prefabId, xPx, yPx),
    saveSelectionAsCustomPrefab: async (name?: string) => {
      const existingCount = loadCustomPrefabs().length;
      const { buildCustomPrefabFromSelection } = await import('../editor/customPrefabsUi');
      const entry = buildCustomPrefabFromSelection(
        store.level,
        store.selection,
        (name ?? '').trim() || `Custom Kit #${existingCount + 1}`,
      );
      if (!entry) return null;
      addCustomPrefab(entry);
      chrome.refreshLeftRail();
      return entry;
    },
    getCustomPrefabs: () => loadCustomPrefabs(),
    deleteCustomPrefab: (id: string) => {
      const next = deleteCustomPrefab(id);
      chrome.refreshLeftRail();
      return next;
    },
    undo: () => {
      const ok = store.undo();
      if (ok) playDirectStudioCue('undo');
      return ok;
    },
    redo: () => {
      const ok = store.redo();
      if (ok) playDirectStudioCue('redo');
      return ok;
    },
    runValidation: () => store.runValidationNow(),
    applyAutoResolve: () => store.applyAutoResolve(),
    saveToLibrary: () => saveCurrentToLibrary(),
    exportShareLinks: () => buildShareLinks(),
    exportShareCardBlob: async (opts) => {
      const blob = await createShareCardBlob(opts);
      const dims = await decodePngBlobDimensions(blob);
      return { width: dims.width, height: dims.height, sizeBytes: blob.size };
    },
    toggleMute: () => actions.onToggleMute?.() ?? false,
    startPlaytest: (pos) => startPlaytestInternal(pos),
    stopPlaytest: () => stopPlaytestCommon().ghost,
    stopPlaytestAtCurrentPos: () => stopPlaytestCommon(true),
    setPhysicsDebugEnabled: (enabled) => {
      setPhysicsDebug(enabled);
    },
    setPlayTimeScale: (scale) => {
      slowMoScale = scale;
      controller?.setStudioTimeScale(scale);
    },
    stepPlaySingleFrame: () => {
      controller?.stepStudioSingleFrame();
      return true;
    },
    getLastPausedPlayPos: () => lastPausedPlayPos,
    getPacingAnalysis: () => analyzePacingByScreen(store.level),
    runReachabilityAudit: () => auditLevelReachability(store.level),
    openRadialWheel: () => {
      if (!chrome.isRadialWheelOpen()) chrome.toggleRadialWheel();
    },
    wait3dReady: () => ready3dPromise,
    get3dStats,
    appendSegment: (segmentId: ComposerSegmentId, insertAtX?: number) =>
      store.appendComposerSegment(segmentId, insertAtX),
    generateCourse: async (recipeId: CourseRecipeId) => {
      if (store.isCreatorLocked) return structuredClone(store.level);
      currentSavedEntryId = null;
      clearCheck.endAttempt();
      const generated = await store.generateCourseFromRecipe(recipeId);
      clearCheck.syncLevel(store.level, { forceReset: true });
      canvas2d?.fitCourse();
      scheduleSyncToWasm(true);
      return structuredClone(generated);
    },
    searchEntities: (query: string) => searchEntities(store.level, query),
    buildPackShareUrl: async (name: string, stages?: LevelData[]) => {
      const packStages =
        Array.isArray(stages) && stages.length > 0
          ? stages.map((s) => cloneLevelData(s))
          : [cloneLevelData(store.level), cloneWorld1Phase('1-2')];
      return buildPackPlayUrl(normalizeCoursePack({ name: name?.trim() || 'Custom Course Pack', stages: packStages }));
    },
    getCreatorAccess: () => {
      const seal = getActiveCreatorSeal();
      return {
        sealed: Boolean(seal),
        isCreator: !store.isCreatorLocked,
        isLocked: store.isCreatorLocked,
        creatorSeal: seal,
        creatorName: store.level.creatorName ?? null,
      };
    },
    unlockWithCreatorKey: onUnlockWithCreatorKey,
    setCameraPreset: (id: CameraPresetId, snap?: boolean) => setCameraPreset(id, Boolean(snap)),
    getCameraPreset: () => cameraPreset,
    capture3dSnapshot: (w?: number, h?: number) => controller?.captureCanvasSnapshot(w, h) ?? null,
    getHistoryTimeline: () => store.getHistoryTimeline(),
    jumpToHistory: (index: number) => store.jumpToHistory(index),
    setRulersVisible: (visible: boolean) => actions.onToggleRulers?.(visible),
    isRulersVisible: () => canvas2d?.isRulersVisible() ?? false,
    setCameraBookmark: (slot, label) => canvas2d?.setCameraBookmarkFromCurrent(slot, label) ?? null,
    jumpToCameraBookmark: (slot) => canvas2d?.jumpToCameraBookmark(slot) ?? false,
    getPwaStatus,
    setDirectEdit3d: (enabled: boolean) => setDirectEdit3d(enabled, false),
    isDirectEdit3d: () => gizmos?.isEnabled() ?? false,
    get3dGizmoState: () =>
      gizmos?.getGizmoState() ?? {
        hasSelectionBox: false,
        handleCount: 0,
        hasBrushGhost: false,
        visualDragActive: false,
      },
    startEndlessWorkshop: () => startEndlessWorkshopRun(false),
    stopEndlessWorkshop: () => exitEndlessRun(true),
    getEndlessSnapshot: () => endlessRunner?.getSnapshot() ?? null,
    completeEndlessStage: (timeSec = 12.4, coinsCollected = 10) => {
      if (!endlessRunner?.isActive()) return null;
      const snap = endlessRunner.onStageCleared(timeSec, coinsCollected);
      chrome.setEndlessRunnerState(snap);
      return snap;
    },
  };
  window.__EDITOR_READY__ = true;
  registerStudioServiceWorker(assetBase);

  const onPageHide = (ev: PageTransitionEvent): void => {
    if (ev.persisted) return;
    disposed = true;
    window.cancelAnimationFrame(statsRaf);
    if (statsIdleTimer !== null) {
      clearTimeout(statsIdleTimer);
      statsIdleTimer = null;
    }
    window.removeEventListener('pagehide', onPageHide);
    window.removeEventListener('resize', onWindowResize);
    window.removeEventListener('keydown', onKeyDown);
    root.removeEventListener('pointerdown', onRootPointerDown);
    root.removeEventListener('dragover', onDragOver);
    root.removeEventListener('drop', onDrop);
    unsubscribeSteamEvents();
    clearPackAdvanceTimer();
    cancelPendingAutosave();
    if (syncTimer !== null) window.clearTimeout(syncTimer);
    window.removeEventListener('gamepadconnected', onStudioGamepadConnected);
    gamepadStudio?.dispose();
    unsubStore();
    gpuPerfOverlay?.dispose();
    gizmos?.dispose();
    canvas2d?.dispose();
    chrome.dispose();
    controller?.dispose();
    controller = null;
  };
  window.addEventListener('pagehide', onPageHide);

  await bootBloodWeb({
    startInStudio: true,
    basePath: assetBase,
    canvas: gameCanvas,
    disableWasmUiOverlay: true,
    onError: (title, message) => {
      (window as { __EDITOR_ERROR__?: string }).__EDITOR_ERROR__ = `${title}: ${message}`;
      chrome.set3dStatus('error', '3D Error');
      gameCanvas.style.display = 'none';
      const existing = slots.viewport3dHost.querySelector('[data-blood-studio-error]');
      existing?.remove();
      const card = document.createElement('div');
      card.setAttribute('role', 'alert');
      card.setAttribute('data-blood-studio-error', 'true');
      card.style.cssText =
        'position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;padding:24px;text-align:center;background:#0d131f;color:#f1f5f9;font-family:Fredoka,system-ui,sans-serif;z-index:8;';
      const t = document.createElement('div');
      t.style.cssText = 'font-size:18px;font-weight:700;margin-bottom:8px;color:#fb7185;';
      t.textContent = title;
      const m = document.createElement('div');
      m.style.cssText = 'font-size:13px;max-width:420px;opacity:0.88;line-height:1.45;';
      m.textContent = message;
      card.append(t, m);
      slots.viewport3dHost.appendChild(card);
      resolve3dReady?.();
    },
    onReady: (ctrl) => {
      controller = ctrl;
      ctrl.qa.setGraphicsOptions({
        quality: studioQuality,
        gtao: studioQuality === 'ultra' || studioQuality === 'cinematic',
        dof: true,
        bloom: studioQuality !== 'balanced',
      });
      chrome.set3dStatus('ready', ctrl.qa.backend === 'webgpu' ? 'WebGPU' : 'WebGL2');
      scheduleSyncToWasm(true);
      gizmos?.resize();
      gizmos?.render();
      resolve3dReady?.();
    },
  });
}
