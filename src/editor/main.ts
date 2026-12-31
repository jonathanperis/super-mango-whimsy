/**
 * Main entry point for Super Mango Whimsy Studio (`/editor/`).
 */
import { AudioManager } from '../audio/audioManager';
import { assetUrl } from '../core/assetBase';
import { disposeSharedDracoLoader } from '../core/assetLoader';
import { getPlatformBridge, shouldRegisterServiceWorker } from '../platform/bridge';
import {
  recordStudioSave,
  recordStudioVerified,
  recordWorkshopPublished,
  recordWorkshopRemixed,
  updateEndlessRichPresence,
  updateStudioRichPresence,
} from '../platform/steamProgress';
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
  buildRemixFromWorkshopContent,
  buildWorkshopTags,
  parseWorkshopContent,
} from './workshop';
import {
  computeCreatorSeal,
  ensureLevelCreatorSeal,
  extractEditKeyFromUrl,
  stripEditKeyFromWindowUrl,
  verifyCreatorOwnership,
} from '../level/creatorAuth';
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
import { CoursePackRunner, computePackVerifySignature } from './packRunner';
import {
  EndlessWorkshopRunner,
  loadEndlessStagePool,
  type EndlessRunSnapshot,
  type EndlessStageEntry,
} from './endlessWorkshop';
import { findCampaignStage } from '../level/worlds';
import { FLOOR_Y, TILE_SIZE, worldWidthPx } from '../level/coordinates';
import type { LevelData, LightingPreset } from '../level/types';
import { BlueprintCanvas } from './canvas2d';
import {
  ARCHITECTURAL_PREFABS,
  ENTITY_CATALOG,
  ENTITY_KINDS,
  STARTER_TEMPLATES,
  cloneLevelData,
  cloneWorld1Phase,
  type EntityKind,
  type Rect2D,
} from './catalog';
import { build3dWireArcsForSelection } from './canvas/contraptions';
import { build3dJumpEnvelopeArcsForSelection, isJumpArcAnchorKind } from './canvas/overlays';
import {
  applyHandleDrag,
  applyInitialAutoConnect,
  applyPlaceCreateDrag,
  isDragSizableKind,
  type HandleDragContext,
  type PlaceDragContext,
} from './canvas/dragTools';
import {
  addCustomPrefab,
  deleteCustomPrefab,
  loadCustomPrefabs,
  type CustomPrefabEntry,
} from './customPrefabs';
import { loadStudioLayoutPrefs, saveStudioLayoutPrefs } from './studioLayout';
import { analyzePacingByScreen, auditLevelReachability } from './pacingAnalyzer';
import {
  getPatrolHandlesForEntity,
  getResizeHandlesForEntity,
  type HandleDescriptor,
  type HandleKind,
} from './canvas/hitTest';
import {
  StudioChrome,
  type ShareLinksBundle,
  type StudioHostActions,
  type StudioViewMode,
} from './chrome';
import type { AppendSegmentResult, ComposerSegmentId, CourseRecipeId } from './composer';
import {
  ClearCheckTracker,
  computeClearCheckDigest,
  isDigestPersistedVerified,
} from './clearCheck';
import { GamepadStudioController } from './gamepadStudio';
import {
  EditorStore,
  ensureEntityUid,
  findEntityRefByUid,
  getEntityBoundsPx,
  getEntityData,
  getEntityLayer,
  searchEntities,
  type BalanceReportItem,
  type CameraBookmark,
  type CameraBookmarkSlot,
  type EntityRef,
  type EntitySearchItem,
  type GhostPoint,
  type HistoryEntryMeta,
  type ToolMode,
} from './state';
import {
  StudioViewport3D,
  hitTest3dHandles,
  type CameraPresetId,
  type Viewport3DStats,
} from './viewport3d';

type StudioAudioCue = 'place' | 'paint' | 'erase' | 'undo' | 'redo' | 'assist' | 'prefab';

const CREATOR_LOCKED_TOAST = 'Only the creator can edit or export this shared phase.';

export interface CreatorAccessInfo {
  sealed: boolean;
  isCreator: boolean;
  isLocked: boolean;
  creatorSeal: string | null;
  creatorName: string | null;
}

export interface StudioPwaStatus {
  hasManifestLink: boolean;
  manifestHref: string | null;
  swSupported: boolean;
  swControlled: boolean;
  swScope: string | null;
}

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
      computeBalanceReport: () => BalanceReportItem[];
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
      connectWire: (fromRef: EntityRef, toRef: EntityRef, action?: 'reveal' | 'hide' | 'toggle' | 'activate_track') => unknown;
      addTrackNode: (trackIndex: number, x: number, y: number) => boolean;
      attachToParent: (riderRef: EntityRef, parentRef: EntityRef) => boolean;
      stampPrefab: (prefabId: string, xPx: number, yPx?: number) => EntityRef[];
      saveSelectionAsCustomPrefab: (name?: string) => Promise<CustomPrefabEntry | null>;
      getCustomPrefabs: () => CustomPrefabEntry[];
      deleteCustomPrefab: (id: string) => CustomPrefabEntry[];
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
      appendSegment: (segmentId: ComposerSegmentId, insertAtX?: number) => Promise<AppendSegmentResult>;
      generateCourse: (recipeId: CourseRecipeId) => Promise<LevelData>;
      searchEntities: (query: string) => EntitySearchItem[];
      buildPackShareUrl: (name: string, stages?: LevelData[]) => Promise<string>;
      getCreatorAccess: () => CreatorAccessInfo;
      unlockWithCreatorKey: (key: string) => boolean;
      setCameraPreset: (id: CameraPresetId, snap?: boolean) => void;
      getCameraPreset: () => CameraPresetId;
      capture3dSnapshot: (w?: number, h?: number) => string | null;
      getHistoryTimeline: () => HistoryEntryMeta[];
      jumpToHistory: (index: number) => boolean;
      setRulersVisible: (visible: boolean) => void;
      isRulersVisible: () => boolean;
      setCameraBookmark: (slot: CameraBookmarkSlot, label?: string) => CameraBookmark | null;
      jumpToCameraBookmark: (slot: CameraBookmarkSlot) => boolean;
      getPwaStatus: () => StudioPwaStatus;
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

const TOOL_HOTKEYS: readonly ToolMode[] = [
  'select',
  'place',
  'paint',
  'coin_arc',
  'prefab',
  'erase',
  'pan',
];

const GRID_CYCLE: ReadonlyArray<48 | 16 | 8 | 0> = [48, 16, 8, 0];

const KNOWN_WORLD1_KEYS = new Set([
  '1-1',
  '1-2',
  '1-3',
  '1-4',
  '1-5',
  'w1_p1',
  'w1_p2',
  'w1_p3',
  'w1_p4',
  'w1_p5',
]);

function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable;
}

function createRemixCopy(source: LevelData): LevelData {
  const copy = structuredClone(source);
  if (!copy.id.startsWith('remix_')) {
    copy.id = `remix_${copy.id}`;
  }
  if (!/\(Remix\)$/i.test(copy.name)) {
    copy.name = `${copy.name} (Remix)`;
  }
  return copy;
}

function resolveTemplateById(idOrKey: string): LevelData | null {
  const norm = idOrKey.trim().toLowerCase();
  if (!norm) return null;
  const starter = STARTER_TEMPLATES.find(
    (t) => t.id.toLowerCase() === norm || t.name.toLowerCase() === norm,
  );
  if (starter) {
    return structuredClone(starter.level);
  }
  if (KNOWN_WORLD1_KEYS.has(norm)) {
    return createRemixCopy(cloneWorld1Phase(norm));
  }
  const campaignMatch = findCampaignStage(norm);
  if (campaignMatch) {
    return createRemixCopy(cloneLevelData(campaignMatch));
  }
  return null;
}

function slugifyFilename(name: string): string {
  const clean = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return clean || 'mango-studio-stage';
}

async function copyTextToClipboard(text: string): Promise<void> {
  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return;
    } catch {
      // Fallback below when permissions deny Clipboard API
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
    } finally {
      document.body.removeChild(ta);
    }
  }
}

function stripShareParamsFromWindowUrl(): void {
  if (typeof window === 'undefined' || !window.location) return;
  if (typeof window.history?.replaceState !== 'function') return;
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
      const fallback = createRemixCopy(cloneWorld1Phase('1-1'));
      return {
        level: fallback,
        candidateEditKey,
        notice: { msg: `Invalid share link (${detail}) — loaded 1-1 Remix`, variant: 'warn' },
      };
    }
  }

  if (hasPackParam) {
    try {
      const pack = await decodePackShareCode(rawHref);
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
    } catch (err) {
      const detail = err instanceof Error ? err.message : 'invalid pack link';
      const fallback = createRemixCopy(cloneWorld1Phase('1-1'));
      return {
        level: fallback,
        candidateEditKey,
        notice: { msg: `Invalid pack share link (${detail}) — loaded 1-1 Remix`, variant: 'warn' },
      };
    }
  }

  const templateParam = (params.get('template') || '').trim();
  if (templateParam) {
    const templated = resolveTemplateById(templateParam);
    if (templated) {
      return {
        level: templated,
        candidateEditKey,
        notice: { msg: `Loaded template "${templated.name}"`, variant: 'ok' },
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

function countLevelEntities(level: LevelData): number {
  let count = 0;
  if (level.last_star) count++;
  if (level.wonder_flower) count++;
  if (level.wonder_seed) count++;
  const arrays = [
    level.floor_gaps,
    level.rails,
    level.platforms,
    level.coins,
    level.star_yellows,
    level.star_greens,
    level.star_reds,
    level.spiders,
    level.jumping_spiders,
    level.birds,
    level.faster_birds,
    level.fish,
    level.faster_fish,
    level.axe_traps,
    level.circular_saws,
    level.spike_rows,
    level.spike_platforms,
    level.spike_blocks,
    level.blue_flames,
    level.fire_flames,
    level.float_platforms,
    level.bridges,
    level.bouncepads_small,
    level.bouncepads_medium,
    level.bouncepads_high,
    level.vines,
    level.ladders,
    level.ropes,
    level.checkpoints,
    level.wonder_coins,
    level.wonder_buds,
    level.secret_stashes,
    level.keys,
    level.p_switches,
  ];
  for (const arr of arrays) {
    if (Array.isArray(arr)) count += arr.length;
  }
  return count;
}

async function decodePngBlobDimensions(blob: Blob): Promise<{ width: number; height: number }> {
  const url = URL.createObjectURL(blob);
  try {
    return await new Promise<{ width: number; height: number }>((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve({ width: img.naturalWidth, height: img.naturalHeight });
      img.onerror = () => reject(new Error('Failed to decode share card PNG dimensions.'));
      img.src = url;
    });
  } finally {
    URL.revokeObjectURL(url);
  }
}

async function bootStudio(): Promise<void> {
  const root = document.getElementById('editor-root');
  if (!root) {
    throw new Error('Missing #editor-root container in editor/index.html');
  }

  const params = new URLSearchParams(window.location.search);
  const viewParam = (params.get('view') || '').trim().toLowerCase();
  const bootLayoutPrefs = loadStudioLayoutPrefs(getPlatformBridge());
  const initialViewMode: StudioViewMode =
    viewParam === '2d' || viewParam === 'split' || viewParam === '3d'
      ? viewParam
      : bootLayoutPrefs.viewMode === '2d' ||
          bootLayoutPrefs.viewMode === 'split' ||
          bootLayoutPrefs.viewMode === '3d'
        ? bootLayoutPrefs.viewMode
        : window.innerWidth >= 1120
          ? 'split'
          : '2d';

  const {
    level: initialLevel,
    loadedPack,
    candidateEditKey,
    notice: rawBootNotice,
  } = await resolveInitialLevel();

  let activePackCreatorSeal: string | null = loadedPack?.creatorSeal ?? null;
  let activeLoadedPack: CoursePack | null = loadedPack ?? null;

  const ownershipSeal = loadedPack
    ? loadedPack.creatorSeal || initialLevel.creatorSeal
    : initialLevel.creatorSeal;
  const initialAuth = verifyCreatorOwnership(ownershipSeal, candidateEditKey);
  const initiallyLocked = initialAuth.sealed && !initialAuth.isCreator;

  let bootNotice = rawBootNotice;
  if (initiallyLocked) {
    bootNotice = {
      msg: `Creator-Protected Phase "${initialLevel.name}" (Play Only)`,
      variant: 'warn',
    };
  } else if (initialAuth.unlockedVia === 'key') {
    bootNotice = {
      msg: `Loaded "${initialLevel.name}" · Creator access unlocked!`,
      variant: 'ok',
    };
  }

  const audio = new AudioManager({ deferPreload: true, autoMusic: false });
  let audioPreloaded = false;
  let audioGestureUnlocked = false;
  const unlockAudioOnGesture = (): void => {
    const ctx = audio.unlock();
    if (ctx) {
      audioGestureUnlocked = true;
    }
    if (!audioPreloaded) {
      audioPreloaded = true;
      void audio.preloadRaw().catch(() => {});
    }
  };

  const store = new EditorStore(initialLevel);
  if (initiallyLocked) {
    store.setCreatorLocked(true);
  }

  let currentSavedEntryId: string | null = null;
  const clearCheck = new ClearCheckTracker(store.level, false, { persist: true });
  let lastGhostSyncKey = '';
  let suppress3dCameraSync = false;
  let suppressSealViewportSync = false;
  let prePlaytestViewMode: StudioViewMode | null = null;
  let autosaveTimer: ReturnType<typeof setTimeout> | null = null;
  let disposed = false;

  let chrome!: StudioChrome;
  let canvas2d!: BlueprintCanvas;
  let viewport3d!: StudioViewport3D;

  const cancelPendingAutosave = (): void => {
    if (autosaveTimer !== null) {
      clearTimeout(autosaveTimer);
      autosaveTimer = null;
    }
  };

  const getActiveCreatorSeal = (): string | undefined => {
    return store.level.creatorSeal || activePackCreatorSeal || undefined;
  };

  const getCreatorAccess = (): CreatorAccessInfo => {
    const seal = getActiveCreatorSeal();
    const auth = verifyCreatorOwnership(seal, null);
    return {
      sealed: auth.sealed,
      isCreator: auth.isCreator,
      isLocked: store.isCreatorLocked,
      creatorSeal: seal ?? null,
      creatorName: (store.level.creatorName ?? '').trim() || null,
    };
  };

  const isCurrentLevelVerified = (): boolean => {
    clearCheck.syncLevel(store.level);
    return clearCheck.isVerified();
  };

  const sync3dGhostTrails = (force = false): void => {
    if (!viewport3d) return;
    const vis = store.layerVisible.ghost_trail !== false && !viewport3d.isPlaying();
    const gLen = store.ghostTrail.length;
    const bLen = store.bestClearGhost.length;
    const gTail = gLen > 0 ? store.ghostTrail[gLen - 1].t : -1;
    const bTail = bLen > 0 ? store.bestClearGhost[bLen - 1].t : -1;
    const key = `${vis ? 1 : 0}|${gLen}:${gTail}|${bLen}:${bTail}`;
    if (!force && key === lastGhostSyncKey) return;
    lastGhostSyncKey = key;
    viewport3d.setGhostTrails(store.ghostTrail, store.bestClearGhost, vis);
  };

  const lastCuePlayedAt = new Map<StudioAudioCue, number>();
  let lastDirectCueAtMs = -Infinity;
  let lastPaintCueAtMs = -Infinity;
  let paintStreak = 0;
  let suppressAutoAudioSync = false;

  const withSilentAutoAudio = <T>(fn: () => T): T => {
    suppressAutoAudioSync = true;
    try {
      return fn();
    } finally {
      suppressAutoAudioSync = false;
    }
  };

  const playEntityCue = (cue: StudioAudioCue, worldX?: number): void => {
    if (disposed || !audioGestureUnlocked || audio.isMuted()) return;
    const nowMs = typeof performance !== 'undefined' ? performance.now() : Date.now();
    lastDirectCueAtMs = nowMs;
    const prevMs = lastCuePlayedAt.get(cue) ?? -Infinity;
    const minInterval = cue === 'paint' ? 45 : 65;
    if (nowMs - prevMs < minInterval) return;
    lastCuePlayedAt.set(cue, nowMs);

    switch (cue) {
      case 'paint': {
        paintStreak = nowMs - lastPaintCueAtMs > 480 ? 0 : Math.min(11, paintStreak + 1);
        lastPaintCueAtMs = nowMs;
        const camX = canvas2d ? canvas2d.getViewportRange().centerX : 0;
        const pan =
          typeof worldX === 'number' ? Math.max(-0.85, Math.min(0.85, (worldX - camX) / 420)) : 0;
        audio.playCoin(paintStreak, pan);
        break;
      }
      case 'place':
        audio.playCoin(0);
        break;
      case 'erase':
        audio.playBridgeCreak();
        break;
      case 'undo':
      case 'redo':
        audio.playUiClick();
        break;
      case 'assist':
      case 'prefab':
        audio.playCheckpoint();
        break;
    }
  };

  const toggleStudioMute = (fromGesture = true): boolean => {
    const nextMuted = audio.toggleMute();
    if (fromGesture && !nextMuted) {
      unlockAudioOnGesture();
    }
    chrome?.syncMuteState(nextMuted);
    chrome?.setSavedToast(nextMuted ? 'Audio Muted' : 'Audio On', nextMuted ? 'default' : 'ok');
    return nextMuted;
  };

  const createShareCardPngBlob = async (opts?: { use3dShot?: boolean }): Promise<Blob> => {
    const thumb = canvas2d.renderThumbnailDataUrl(788, 240);
    const use3dShot = Boolean(opts?.use3dShot);
    const dioramaUrl =
      use3dShot && viewport3d.isReady() ? viewport3d.captureSnapshotDataUrl(788, 440) : null;
    const qrSvg = root.querySelector('.qr-box svg');
    let qrUrlFallback = '';
    try {
      qrUrlFallback = await buildPlayShareUrl(store.level);
    } catch {
      qrUrlFallback = encodeLevelShareCodeSync(store.level);
    }
    const { renderShareCardPngBlob } = await import('./shareCard');
    return await renderShareCardPngBlob({
      level: store.level,
      analytics: store.analytics,
      thumbUrl: thumb,
      dioramaUrl,
      shotMode: dioramaUrl ? '3d' : '2d',
      qrSvgElement: qrSvg instanceof SVGElement ? qrSvg : null,
      qrUrlFallback,
      creatorVerified: isCurrentLevelVerified(),
      logoUrl: assetUrl('ui/super_mango_whimsy_logo.webp'),
    });
  };

  const syncDocumentTitle = (): void => {
    const lockTag = store.isCreatorLocked ? ' [Play Only]' : store.dirty ? ' •' : '';
    document.title = `${store.level.name}${lockTag} — Super Mango Whimsy Studio`;
  };

  let lastSyncedLevelJson = store.getSerializedLevel();
  let prevUndoLen = store.undoStack.length;
  let prevRedoLen = store.redoStack.length;
  let prevEntityCount = countLevelEntities(store.level);

  const ensureCreatorSealInPlace = (): { seal: string; editKey: string } => {
    const wasVerified = isCurrentLevelVerified();
    const sealed = ensureLevelCreatorSeal(store.level);
    suppressSealViewportSync = true;
    try {
      store.applyCreatorSealMetadata(sealed.seal, sealed.level.creatorName);
    } finally {
      suppressSealViewportSync = false;
    }
    lastSyncedLevelJson = store.getSerializedLevel();
    if (wasVerified) {
      clearCheck.syncLevel(store.level, { preverified: true });
    }
    if (!store.isCreatorLocked && !disposed && !packRunner.isActive() && !endlessRunner.isActive()) {
      if (!saveAutosaveDraft(store.level)) {
        chrome.setSavedToast('Storage full — could not autosave draft', 'warn');
      }
    }
    return { seal: sealed.seal, editKey: sealed.editKey };
  };

  let lastPresenceKey = '';
  const syncStudioPresence = (playing: boolean): void => {
    const biome = store.level.biome ?? 'sunpetal_meadow';
    const key = `${playing ? 1 : 0}|${biome}|${store.level.name}`;
    if (key === lastPresenceKey) return;
    lastPresenceKey = key;
    updateStudioRichPresence(store.level.name, biome, playing);
  };

  const saveCurrentToLibrary = (): SavedStageEntry | null => {
    if (store.isCreatorLocked) {
      chrome.setSavedToast(CREATOR_LOCKED_TOAST, 'warn');
      return null;
    }
    const wasVerified = isCurrentLevelVerified();
    ensureCreatorSealInPlace();
    const thumb = canvas2d.renderThumbnailDataUrl(320, 160);
    const entry = saveStageToLibrary(store.level, {
      id: currentSavedEntryId ?? undefined,
      creatorVerified: wasVerified,
      thumbnailDataUrl: thumb,
      sealCreator: true,
    });
    if (!wasLastLibrarySaveOk()) {
      store.dirty = true;
      syncDocumentTitle();
      chrome.setSavedToast('Storage full — could not save locally', 'warn');
      return null;
    }
    currentSavedEntryId = entry.id;
    store.dirty = false;
    recordStudioSave(store.level);
    syncDocumentTitle();
    chrome.setSavedToast(`Saved "${entry.level.name}" to Library`, 'ok');
    return entry;
  };

  const onUnlockWithCreatorKey = (rawKey: string): boolean => {
    const trimmed = typeof rawKey === 'string' ? rawKey.trim() : '';
    if (!trimmed) return false;
    const seal = getActiveCreatorSeal();
    if (seal) {
      const normSeal = seal.toLowerCase();
      if (computeCreatorSeal(trimmed) !== normSeal) {
        return false;
      }
      const auth = verifyCreatorOwnership(normSeal, trimmed);
      if (!auth.isCreator) {
        return false;
      }
    }
    store.setCreatorLocked(false);
    saveAutosaveDraft(store.level);
    chrome.setSavedToast('Creator access unlocked!', 'ok');
    return true;
  };

  const onPlayLockedPhase = async (): Promise<void> => {
    await startPlaytest();
  };

  const onBuildOwnPhase = (): void => {
    cancelPendingAutosave();
    if (viewport3d.isPlaying()) {
      stopPlaytest();
    }
    currentSavedEntryId = null;
    clearCheck.endAttempt();
    activePackCreatorSeal = null;
    activeLoadedPack = null;
    const fresh = resolveTemplateById('blank_meadow') ?? createRemixCopy(cloneWorld1Phase('1-1'));
    store.setCreatorLocked(false);
    withSilentAutoAudio(() => {
      store.setLevel(fresh, { resetHistory: true, markDirty: false });
    });
    stripShareParamsFromWindowUrl();
    canvas2d.fitCourse();
    saveAutosaveDraft(store.level);
    chrome.setSavedToast(`Started new editable stage "${fresh.name}"`, 'ok');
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

  const importDecodedLevel = (
    decoded: LevelData,
    candidateKey: string | null,
    verb = 'Imported',
  ): void => {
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
    canvas2d.fitCourse();
    if (shouldLock) {
      chrome.setSavedToast(`${verb} "${decoded.name}" (Play Only · Creator Locked)`, 'warn');
    } else if (auth.unlockedVia === 'key') {
      chrome.setSavedToast(`${verb} "${decoded.name}" · Creator Key Unlocked`, 'ok');
    } else {
      chrome.setSavedToast(`${verb} "${decoded.name}"`, 'ok');
    }
  };

  const startPlaytest = async (
    fromCursor?: { x: number; y: number },
    clearCheckSegmentId?: string,
  ): Promise<void> => {
    if (disposed) return;
    unlockAudioOnGesture();
    clearCheck.syncLevel(store.level);
    clearCheck.beginAttempt(fromCursor ?? null, clearCheckSegmentId);
    if (chrome.getViewMode() === '2d') {
      prePlaytestViewMode = '2d';
      const playView: StudioViewMode = window.innerWidth >= 1120 ? 'split' : '3d';
      chrome.setViewMode(playView);
      viewport3d.syncSize(true);
    } else {
      prePlaytestViewMode = null;
    }

    chrome.setPlaytestState(true, {
      hearts: store.level.initial_hearts || 3,
      coins: 0,
      timeSec: 0,
      xPx: fromCursor?.x ?? store.level.player_start_x,
      yPx: fromCursor?.y ?? store.level.player_start_y,
      wonder: false,
      cleared: false,
      bestClearTimeSec: viewport3d.getBestClearTimeSec(store.level),
    });

    try {
      await viewport3d.startPlaytest(store.level, fromCursor);
      syncStudioPresence(true);
    } catch (err) {
      chrome.setPlaytestState(false);
      if (prePlaytestViewMode) {
        chrome.setViewMode(prePlaytestViewMode);
        prePlaytestViewMode = null;
      }
      const msg = err instanceof Error ? err.message : '3D Playtest failed to start';
      chrome.setSavedToast(msg, 'warn');
    }
  };

  const toggleFullscreenPlay = (): void => {
    const next = !chrome.isFullscreenPlay();
    if (next && !viewport3d.isPlaying()) {
      void startPlaytest();
    }
    chrome.setFullscreenPlay(next);
    viewport3d.syncSize(true);
    const bridge = getPlatformBridge();
    if (bridge.isDesktop) {
      void bridge.toggleFullscreen(next);
    }
  };

  const packRunner = new CoursePackRunner();
  const endlessRunner = new EndlessWorkshopRunner();
  let preEndlessEditorLevel: LevelData | null = null;
  let preEndlessEditorDirty = false;
  let lastEndlessPool: EndlessStageEntry[] = [];
  const verifiedPackSignatures = new Set<string>();
  let prePackEditorLevel: LevelData | null = null;
  let prePackEditorDirty = false;
  let packAdvanceTimer: ReturnType<typeof setTimeout> | null = null;
  const clearPackAdvanceTimer = (): void => {
    if (packAdvanceTimer !== null) {
      clearTimeout(packAdvanceTimer);
      packAdvanceTimer = null;
    }
  };
  const exitEndlessRun = (restoreEditor = true): void => {
    const wasActive = endlessRunner.isActive();
    endlessRunner.stop();
    chrome.setEndlessRunnerState(null);
    if (wasActive && restoreEditor && preEndlessEditorLevel) {
      const prev = preEndlessEditorLevel;
      const prevDirty = preEndlessEditorDirty;
      preEndlessEditorLevel = null;
      preEndlessEditorDirty = false;
      withSilentAutoAudio(() => {
        store.setLevel(prev, { resetHistory: false, markDirty: prevDirty });
      });
    } else if (wasActive) {
      preEndlessEditorLevel = null;
      preEndlessEditorDirty = false;
    }
  };
  const startEndlessEntryPlay = (entry: EndlessStageEntry): void => {
    withSilentAutoAudio(() => {
      store.setLevel(cloneLevelData(entry.level), { resetHistory: false, markDirty: false });
    });
    const snap = endlessRunner.getSnapshot();
    chrome.setEndlessRunnerState(snap);
    if (snap) {
      updateEndlessRichPresence(snap.streak, entry.biome);
    }
    if (!chrome.isFullscreenPlay()) {
      chrome.setFullscreenPlay(true);
      const bridgeRef = getPlatformBridge();
      if (bridgeRef.isDesktop) void bridgeRef.toggleFullscreen(true);
    }
    void startPlaytest();
  };
  const startEndlessWorkshopRun = async (reusePool = false): Promise<EndlessRunSnapshot | null> => {
    clearPackAdvanceTimer();
    if (packRunner.isActive()) exitPackRun(false);
    if (!preEndlessEditorLevel) {
      preEndlessEditorLevel = cloneLevelData(store.level);
      preEndlessEditorDirty = store.dirty;
    }
    if (!reusePool || lastEndlessPool.length === 0) {
      chrome.setSavedToast('Loading Endless Workshop queue...');
      lastEndlessPool = await loadEndlessStagePool(getPlatformBridge());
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
    } else if (wasActive) {
      prePackEditorLevel = null;
      prePackEditorDirty = false;
    }
  };
  const startPackStagePlay = (stage: LevelData): void => {
    withSilentAutoAudio(() => {
      store.setLevel(cloneLevelData(stage), { resetHistory: false, markDirty: false });
    });
    const snap = packRunner.getSnapshot();
    chrome.setPackRunnerState(snap);
    if (snap) {
      updateStudioRichPresence(
        `${snap.packName} (${snap.stageIndex + 1}/${snap.totalStages})`,
        stage.biome,
        true,
      );
    }
    if (!chrome.isFullscreenPlay()) {
      chrome.setFullscreenPlay(true);
      const bridge = getPlatformBridge();
      if (bridge.isDesktop) void bridge.toggleFullscreen(true);
    }
    void startPlaytest();
  };
  const startPackRun = (pack: CoursePack): void => {
    clearPackAdvanceTimer();
    if (!prePackEditorLevel) {
      prePackEditorLevel = cloneLevelData(store.level);
      prePackEditorDirty = store.dirty;
    }
    const norm = normalizeCoursePack(pack);
    packRunner.start(norm);
    const first = packRunner.getCurrentStage();
    if (!first) {
      exitPackRun(true);
      return;
    }
    startPackStagePlay(first);
  };
  const isPackVerified = (pack: CoursePack): boolean => {
    if (verifiedPackSignatures.has(computePackVerifySignature(pack))) return true;
    const savedStages = listSavedStages();
    const verifiedDigests = new Set(
      savedStages
        .filter((e) => e.creatorVerified)
        .map((e) => computeClearCheckDigest(e.level)),
    );
    if (isCurrentLevelVerified()) {
      verifiedDigests.add(computeClearCheckDigest(store.level));
    }
    return (
      pack.stages.length > 0 &&
      pack.stages.every(
        (st) =>
          verifiedDigests.has(computeClearCheckDigest(st)) || isDigestPersistedVerified(st),
      )
    );
  };

  let lastPausedPlayPos: { x: number; y: number } | null = null;

  const pauseToEditHere = (): { ghost: GhostPoint[]; lastPos: { x: number; y: number } | null } => {
    const res = viewport3d.stopPlaytestAtCurrentPos();
    if (res.lastPos) {
      lastPausedPlayPos = res.lastPos;
      canvas2d.panToX(res.lastPos.x);
      chrome.setSavedToast(`Paused at X=${res.lastPos.x} (Shift+P to Resume Here)`, 'ok');
    }
    return res;
  };

  const cycleSlowMo = (): 1 | 0.5 | 0.25 => {
    const cur = viewport3d.getPlayTimeScale();
    const next: 1 | 0.5 | 0.25 = cur === 1 ? 0.5 : cur === 0.5 ? 0.25 : 1;
    viewport3d.setPlayTimeScale(next);
    return next;
  };

  const stopPlaytest = (): GhostPoint[] => {
    clearPackAdvanceTimer();
    const wasFs = chrome.isFullscreenPlay();
    const ghost = viewport3d.stopPlaytest();
    if (wasFs) {
      chrome.setFullscreenPlay(false);
      const bridge = getPlatformBridge();
      if (bridge.isDesktop) {
        void bridge.toggleFullscreen(false);
      }
    }
    if (packRunner.isActive()) {
      exitPackRun(true);
    }
    if (endlessRunner.isActive()) {
      exitEndlessRun(true);
    }
    chrome.setPlaytestState(false);
    syncStudioPresence(false);
    if (prePlaytestViewMode) {
      const restoreMode = prePlaytestViewMode;
      prePlaytestViewMode = null;
      chrome.setViewMode(restoreMode);
    }
    return ghost;
  };

  const togglePlaytest = (): void => {
    if (viewport3d.isPlaying()) {
      stopPlaytest();
    } else {
      void startPlaytest();
    }
  };

  const actions: StudioHostActions = {
    onViewModeChange: (mode) => {
      if (chrome.getViewMode() !== mode) {
        chrome.setViewMode(mode);
      }
      if (!viewport3d.isPlaying()) {
        saveStudioLayoutPrefs({ viewMode: mode });
      }
      requestAnimationFrame(() => {
        viewport3d?.syncSize(true);
      });
    },
    onStartPlaytest: (fromCursor) => {
      void startPlaytest(fromCursor);
    },
    onStopPlaytest: () => {
      stopPlaytest();
    },
    onEditHerePlaytest: () => pauseToEditHere(),
    onTogglePhysicsDebug: () => {
      const next = !viewport3d.isPhysicsDebugEnabled();
      viewport3d.setPhysicsDebugEnabled(next);
      return next;
    },
    onCycleSlowMo: () => cycleSlowMo(),
    onStepSingleFrame: () => { viewport3d.stepPlaySingleFrame(); },
    onToggleFullscreenPlay: () => {
      toggleFullscreenPlay();
    },
    onToggleMotionSim: (enabled) => {
      canvas2d.setMotionSimEnabled(enabled);
      chrome.setMotionSim(enabled);
    },
    onPanToX: (xPx) => {
      canvas2d.panToX(xPx);
      if (!viewport3d.isPlaying()) {
        viewport3d.setCameraX(xPx);
      }
    },
    onFitCourse: () => {
      canvas2d.fitCourse();
    },
    onZoomDelta: (factor) => {
      canvas2d.setZoom(canvas2d.getZoom() * factor);
    },
    onFocusEntity: (ref) => {
      canvas2d.focusEntity(ref);
    },
    onSaveToLibrary: () => {
      saveCurrentToLibrary();
    },
    onLoadFromLibrary: (entryId) => {
      const starterOrWorld = resolveTemplateById(entryId);
      if (starterOrWorld) {
        cancelPendingAutosave();
        currentSavedEntryId = null;
        clearCheck.endAttempt();
        activePackCreatorSeal = null;
        activeLoadedPack = null;
        store.setCreatorLocked(false);
        withSilentAutoAudio(() => {
          store.setLevel(starterOrWorld, { resetHistory: true, markDirty: false });
        });
        clearCheck.syncLevel(store.level, { forceReset: true });
        sync3dGhostTrails(true);
        canvas2d.fitCourse();
        chrome.setSavedToast(`Loaded "${starterOrWorld.name}"`, 'ok');
        return;
      }
      const entry = loadStageFromLibrary(entryId);
      if (!entry) {
        chrome.setSavedToast('Saved stage not found in Library.', 'warn');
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
      sync3dGhostTrails(true);
      canvas2d.fitCourse();
      chrome.setSavedToast(
        shouldLock ? `Loaded "${entry.level.name}" (Play Only)` : `Loaded "${entry.level.name}"`,
        shouldLock ? 'warn' : 'ok',
      );
    },
    onImportCodeOrUrl: async (input) => {
      const key = extractEditKeyFromUrl(input);
      const decoded = await decodeLevelShareCode(input);
      importDecodedLevel(decoded, key, 'Imported');
    },
    onImportJsonFile: async (file) => {
      const raw = await file.text();
      const imported = importLevelFromJson(raw);
      importDecodedLevel(imported, null, 'Imported');
    },
    onDownloadJson: () => {
      if (store.isCreatorLocked) {
        chrome.setSavedToast(CREATOR_LOCKED_TOAST, 'warn');
        return;
      }
      ensureCreatorSealInPlace();
      const json = exportLevelAsJson(store.level);
      const bridge = getPlatformBridge();
      if (bridge.isDesktop) {
        const filename = `${slugifyFilename(store.level.name)}.smwlevel`;
        void bridge.exportProjectFile(filename, json).then((ok) => {
          if (ok) chrome.setSavedToast(`Saved ${filename}`, 'ok');
        });
        return;
      }
      const blob = new Blob([json], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${slugifyFilename(store.level.name)}.json`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      chrome.setSavedToast('Exported JSON file', 'ok');
    },
    onCopyTypeScript: async () => {
      if (store.isCreatorLocked) {
        chrome.setSavedToast(CREATOR_LOCKED_TOAST, 'warn');
        return;
      }
      ensureCreatorSealInPlace();
      const tsSource = exportLevelAsTypeScript(store.level);
      await copyTextToClipboard(tsSource);
      chrome.setSavedToast('Copied TypeScript LevelData module!', 'ok');
    },
    onCopyPlayLink: async () => {
      if (!store.isCreatorLocked) {
        ensureCreatorSealInPlace();
      }
      const url = await buildPlayShareUrl(store.level);
      await copyTextToClipboard(url);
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
      await copyTextToClipboard(url);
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
      await copyTextToClipboard(code);
      chrome.setSavedToast('Copied Share Code!', 'ok');
      return code;
    },
    onBuildShareLinks: () => buildShareLinks(),
    onCaptureThumbnail: () => canvas2d.renderThumbnailDataUrl(320, 160),
    onToggleWonderPreview: (enabled) => {
      viewport3d.setWonderPreview(enabled);
      chrome.setWonderPreview(enabled);
    },
    onQualityChange: (tier) => {
      const applied = viewport3d.setQuality(tier);
      chrome.setQuality(applied);
    },
    onToggleDirectEdit3d: (enabled) => {
      viewport3d.setDirectEditEnabled(enabled);
      chrome.setDirectEdit3d(enabled);
      saveStudioLayoutPrefs({ direct3dEdit: enabled });
      sync3dSelectionGizmos();
      chrome.setSavedToast(
        enabled
          ? '3D Edit ON (Click select/place, Alt+Drag clone, I eyedropper, Right-Click erase)'
          : '3D Edit OFF (Drag to pan camera)',
      );
    },
    onToggleRulers: (visible) => {
      canvas2d.setRulersVisible(visible);
      chrome.setRulersVisible(canvas2d.isRulersVisible());
      saveStudioLayoutPrefs({ showRulers: canvas2d.isRulersVisible() });
    },
    onLayoutChange: (patch) => {
      saveStudioLayoutPrefs(patch);
    },
    onSaveCustomPrefab: (refs) => {
      if (store.isCreatorLocked) {
        chrome.setSavedToast(CREATOR_LOCKED_TOAST, 'warn');
        return;
      }
      const typed = refs as EntityRef[];
      const existingCount = loadCustomPrefabs().length;
      const defaultName = `Custom Kit #${existingCount + 1}`;
      const chosenName = window.prompt('Name this Custom Prefab:', defaultName);
      if (chosenName === null) return;
      void import('./customPrefabsUi').then(({ buildCustomPrefabFromSelection }) => {
        const entry = buildCustomPrefabFromSelection(store.level, typed, chosenName || defaultName);
        if (!entry) {
          chrome.setSavedToast('Select at least one non-singleton entity', 'warn');
          return;
        }
        addCustomPrefab(entry);
        playEntityCue('prefab');
        chrome.refreshLeftRail();
        chrome.setSavedToast(`Saved Custom Prefab "${entry.name}"`, 'ok');
      });
    },
    onCameraPresetChange: (presetId) => {
      viewport3d.setCameraPreset(presetId);
      chrome.setCameraPreset(viewport3d.getCameraPreset());
    },
    onExportShareCardPng: async (opts) => {
      if (store.isCreatorLocked) {
        chrome.setSavedToast(CREATOR_LOCKED_TOAST, 'warn');
        return;
      }
      ensureCreatorSealInPlace();
      const blob = await createShareCardPngBlob(opts);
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
      URL.revokeObjectURL(url);
      chrome.setSavedToast('Downloaded Studio Share Card PNG!', 'ok');
    },
    onUnlockWithCreatorKey,
    onPlayLockedPhase,
    onBuildOwnPhase,
    onOpenInMainGame: async () => {
      const url = activeLoadedPack
        ? await buildPackPlayUrl(activeLoadedPack)
        : await buildPlayShareUrl(store.level);
      if (typeof window === 'undefined') return;
      if (getPlatformBridge().isDesktop) {
        window.location.assign(url);
        return;
      }
      const opened = window.open(url, '_blank', 'noopener');
      if (!opened) {
        window.location.assign(url);
      }
    },
    onToggleMute: () => toggleStudioMute(true),
    isMuted: () => audio.isMuted(),
    onEntityAudioCue: (cue) => {
      playEntityCue(cue);
    },
    isCurrentStageVerified: () => isCurrentLevelVerified(),
    getClearCheckStatus: () => {
      clearCheck.syncLevel(store.level);
      return clearCheck.getStatus();
    },
    onStartClearCheckSegment: (segmentId) => {
      clearCheck.syncLevel(store.level);
      const spawn = clearCheck.getSegmentSpawn(segmentId);
      void startPlaytest(spawn ?? undefined, segmentId);
    },
    getActiveWorkshopFileId: () => {
      if (!currentSavedEntryId) return null;
      return loadStageFromLibrary(currentSavedEntryId)?.workshopFileId ?? null;
    },
    onPublishStageToWorkshop: async ({ description, visibility }) => {
      if (store.isCreatorLocked) {
        return { ok: false, error: CREATOR_LOCKED_TOAST };
      }
      if (!isCurrentLevelVerified()) {
        return { ok: false, error: 'Playtest & clear this stage before publishing to Steam Workshop.' };
      }
      ensureCreatorSealInPlace();
      const previewPngBase64 =
        (viewport3d.isReady() ? viewport3d.captureSnapshotDataUrl(640, 360) : null) ??
        canvas2d.renderThumbnailDataUrl(640, 360) ??
        undefined;
      const existingFileId = currentSavedEntryId
        ? loadStageFromLibrary(currentSavedEntryId)?.workshopFileId
        : undefined;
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
        if (currentSavedEntryId) {
          setStageWorkshopFileId(currentSavedEntryId, res.publishedFileId);
        }
      }
      return res;
    },
    onPublishPackToWorkshop: async (pack) => {
      if (store.isCreatorLocked) {
        return { ok: false, error: CREATOR_LOCKED_TOAST };
      }
      if (!isPackVerified(pack)) {
        return {
          ok: false,
          error: 'Play & clear this Course Pack in Studio first to verify before publishing to Steam Workshop.',
        };
      }
      const previewPngBase64 =
        (viewport3d.isReady() ? viewport3d.captureSnapshotDataUrl(640, 360) : null) ??
        canvas2d.renderThumbnailDataUrl(640, 360) ??
        undefined;
      const existingFileId =
        pack.workshopFileId ||
        (pack.id ? loadPackFromLibrary(pack.id)?.workshopFileId : undefined);
      const primary = pack.stages[0] ?? store.level;
      const res = await getPlatformBridge().publishWorkshopItem({
        title: pack.name,
        description: pack.description,
        tags: buildWorkshopTags(primary, 'course-pack'),
        contentJson: JSON.stringify(pack),
        previewPngBase64,
        existingFileId,
        visibility: 'public',
      });
      if (res.ok && res.publishedFileId) {
        recordWorkshopPublished('pack', pack.stages.length);
        const saved = savePackToLibrary(
          {
            ...pack,
            workshopFileId: res.publishedFileId,
          },
          { sealCreator: true },
        );
        setPackWorkshopFileId(saved.id, res.publishedFileId);
        chrome.setDraftPackWorkshopFileId(saved.id, res.publishedFileId);
      }
      return res;
    },
    onPlayCoursePack: (pack) => {
      startPackRun(pack);
    },
    onPackRunnerAction: (action) => {
      if (action === 'exit') {
        stopPlaytest();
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
      }
    },
    onLoadWorkshopItem: async (item, mode) => {
      chrome.setSavedToast(`Loading "${item.title}" from Steam Workshop...`);
      const rawJson = await getPlatformBridge().loadWorkshopItemContent(item.publishedFileId);
      if (!rawJson) {
        chrome.setSavedToast('Workshop download timed out or item is unavailable.', 'warn');
        return;
      }
      try {
        const parsed =
          mode === 'remix'
            ? buildRemixFromWorkshopContent(rawJson, item.authorName)
            : parseWorkshopContent(rawJson);
        if (parsed.kind === 'pack') {
          activeLoadedPack = parsed.pack;
          chrome.seedDraftPack(parsed.pack);
          const first = cloneLevelData(parsed.pack.stages[0]);
          if (mode === 'remix') {
            recordWorkshopRemixed();
            currentSavedEntryId = null;
            clearCheck.endAttempt();
            store.setCreatorLocked(false);
            withSilentAutoAudio(() => {
              store.setLevel(first, { resetHistory: true, markDirty: true });
            });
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
          activePackCreatorSeal = null;
          activeLoadedPack = null;
          store.setCreatorLocked(false);
          withSilentAutoAudio(() => {
            store.setLevel(parsed.level, { resetHistory: true, markDirty: true });
          });
          canvas2d.fitCourse();
          chrome.setSavedToast(`Remixed "${item.title}" by ${item.authorName}`, 'ok');
        } else {
          importDecodedLevel(parsed.level, null, 'Workshop');
          void startPlaytest();
        }
      } catch (err) {
        chrome.setSavedToast(
          err instanceof Error ? err.message : 'Invalid Workshop stage JSON',
          'warn',
        );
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
      if (res.ok) {
        chrome.setSavedToast('Opened Steam Friend Invite Dialog!', 'ok');
      } else {
        chrome.setSavedToast(res.error || 'Steam Lobby unavailable.', 'warn');
      }
    },
    onOpenSteamOverlay: (target, arg) => {
      void getPlatformBridge().openSteamOverlay(target, arg);
    },
    onNewBlankStage: () => {
      cancelPendingAutosave();
      currentSavedEntryId = null;
      clearCheck.endAttempt();
      activePackCreatorSeal = null;
      activeLoadedPack = null;
      store.setCreatorLocked(false);
      withSilentAutoAudio(() => {
        store.setLevel(
          createBlankLevel({ id: 'custom_stage', name: 'New Diorama' }),
          { resetHistory: true, markDirty: true },
        );
      });
      canvas2d.fitCourse();
      chrome.setSavedToast('Created new blank diorama', 'ok');
    },
    onStartEndlessWorkshop: () => {
      void startEndlessWorkshopRun(false);
    },
    onEndlessAction: (action) => {
      if (action === 'exit') {
        stopPlaytest();
        return;
      }
      if (action === 'retry') {
        void startEndlessWorkshopRun(true);
        return;
      }
      if (action === 'next') {
        const nextEntry = endlessRunner.advanceToNextStage();
        if (nextEntry) startEndlessEntryPlay(nextEntry);
        return;
      }
      if (action === 'upvote') {
        const entry = endlessRunner.getCurrentEntry();
        if (!entry) return;
        if (entry.workshopFileId) {
          void getPlatformBridge().voteWorkshopItem(entry.workshopFileId, true);
        }
        const updated = endlessRunner.markCurrentUpvoted();
        chrome.setEndlessRunnerState(updated);
        chrome.setSavedToast(`Upvoted "${entry.title}"!`, 'ok');
        return;
      }
      if (action === 'remix') {
        const entry = endlessRunner.getCurrentEntry();
        if (!entry) return;
        if (entry.source === 'workshop') recordWorkshopRemixed();
        viewport3d.stopPlaytest();
        if (chrome.isFullscreenPlay()) {
          chrome.setFullscreenPlay(false);
          const bridgeRef = getPlatformBridge();
          if (bridgeRef.isDesktop) void bridgeRef.toggleFullscreen(false);
        }
        exitEndlessRun(false);
        chrome.setPlaytestState(false);
        const remixed = createRemixCopy({ ...entry.level, creatorSeal: undefined });
        currentSavedEntryId = null;
        clearCheck.endAttempt();
        store.setCreatorLocked(false);
        withSilentAutoAudio(() => {
          store.setLevel(remixed, { resetHistory: true, markDirty: true });
        });
        canvas2d.fitCourse();
        chrome.setSavedToast(`Remixed "${entry.title}" by ${entry.authorName}`, 'ok');
      }
    },
    onUiClick: () => {
      unlockAudioOnGesture();
      audio.playUiClick();
    },
  };

  chrome = new StudioChrome(root, store, actions);
  const slots = chrome.getSlots();

  canvas2d = new BlueprintCanvas(slots.canvas2dHost, store, {
    onCameraChange: (camCenterXPx, visibleWidthPx) => {
      chrome.syncViewportCamera(camCenterXPx, visibleWidthPx);
      if (!viewport3d?.isPlaying() && !suppress3dCameraSync) {
        suppress3dCameraSync = true;
        viewport3d?.setCameraX(camCenterXPx);
        suppress3dCameraSync = false;
      }
    },
    onPlayFromCursor: (xPx, yPx) => {
      unlockAudioOnGesture();
      const spawnX = Math.max(0, Math.round(xPx - TILE_SIZE * 0.5));
      const spawnY = Math.max(32, Math.min(FLOOR_Y, Math.round(yPx)));
      void startPlaytest({ x: spawnX, y: spawnY });
    },
    onContextMenu: (worldX, worldY, hitRef, clientX, clientY) => {
      chrome.openContextMenu(clientX, clientY, worldX, worldY, hitRef);
    },
    onPaintStamp: (worldX) => {
      playEntityCue('paint', worldX);
    },
    onUiClick: () => {
      unlockAudioOnGesture();
      audio.playUiClick();
    },
  });

  let directDragMode: 'move' | 'place' | 'paint' | 'handle' | null = null;
  let directDragStart = { x: 0, y: 0 };
  let directDragLast = { x: 0, y: 0 };
  let directDragAccum = { dx: 0, dy: 0 };
  let directDragBaseBounds: Rect2D | null = null;
  let directHandleDrag: HandleDragContext | null = null;
  let directPlaceDrag: PlaceDragContext | null = null;
  let directPlaceBadge = '';
  let directActiveHandles: HandleDescriptor[] = [];

  const computeSelectionBoundsPx = (): Rect2D | null => {
    let minX = Infinity;
    let minY = Infinity;
    let maxR = -Infinity;
    let maxB = -Infinity;
    for (const ref of store.selection) {
      const b = getEntityBoundsPx(store.level, ref);
      if (!b) continue;
      if (b.x < minX) minX = b.x;
      if (b.y < minY) minY = b.y;
      if (b.x + b.w > maxR) maxR = b.x + b.w;
      if (b.y + b.h > maxB) maxB = b.y + b.h;
    }
    return Number.isFinite(minX) ? { x: minX, y: minY, w: maxR - minX, h: maxB - minY } : null;
  };

  const sync3dSelectionGizmos = (hoveredHandle: HandleKind | null = null): void => {
    if (!viewport3d || viewport3d.isPlaying() || !viewport3d.isDirectEditEnabled() || store.selection.length === 0) {
      directActiveHandles = [];
      viewport3d?.setSelectionGizmo(null);
      viewport3d?.setJumpEnvelopeArcs([], false);
      return;
    }
    const bounds = computeSelectionBoundsPx();
    let handles: HandleDescriptor[] = [];
    if (store.tool === 'select' && store.selection.length === 1) {
      const ref = store.selection[0];
      if (!store.layerLocked[getEntityLayer(ref.kind)] && store.layerVisible[getEntityLayer(ref.kind)] !== false) {
        handles = [
          ...getResizeHandlesForEntity(store.level, ref),
          ...getPatrolHandlesForEntity(store.level, ref),
        ];
      }
    }
    directActiveHandles = handles;
    viewport3d.setSelectionGizmo(bounds, handles, hoveredHandle, build3dWireArcsForSelection(store.level, store.selection));
    const showArcs =
      store.layerVisible.physics_arcs ||
      (store.selection.length === 1 && isJumpArcAnchorKind(store.selection[0].kind));
    const jumpArcs = showArcs
      ? build3dJumpEnvelopeArcsForSelection(store.level, store.selection, store.layerVisible)
      : [];
    viewport3d.setJumpEnvelopeArcs(jumpArcs, showArcs && jumpArcs.length > 0);
  };

  const sampleEyedropperAt = (ref: EntityRef | null): boolean => {
    if (!ref || ref.kind === 'player_start') return false;
    store.setActiveBrushKind(ref.kind);
    store.setTool('place');
    const label = ENTITY_CATALOG[ref.kind]?.label ?? ref.kind;
    chrome.setSavedToast(`Eyedropper: ${label}`, 'ok');
    return true;
  };

  viewport3d = new StudioViewport3D(slots.viewport3dHost, audio, {
    onStatusChange: (status, detail) => {
      chrome.set3dStatus(status, detail);
    },
    onReady: () => {
      chrome.set3dStatus('ready');
      sync3dSelectionGizmos();
      sync3dGhostTrails(true);
    },
    onDirectEditHover: (hit) => {
      if (store.tool === 'place' || store.tool === 'paint') {
        const spec = ENTITY_CATALOG[store.activeBrushKind];
        const preview = spec.createDefault(hit.x, hit.y, store.level);
        const ghostBounds = spec.getBoundsPx(preview, store.level);
        const accentHex = Number.parseInt(spec.accentColor.replace('#', ''), 16);
        viewport3d.setBrushGhostGizmo(ghostBounds, Number.isFinite(accentHex) ? accentHex : 0xffd166);
        return { hit: false, hideReticle: true, cursor: 'crosshair' };
      }
      viewport3d.setBrushGhostGizmo(null);
      if (store.tool === 'select' && store.selection.length === 1 && directActiveHandles.length > 0) {
        const h = hitTest3dHandles(directActiveHandles, hit.rawX, hit.rawY, 16);
        if (h) {
          sync3dSelectionGizmos(h.kind);
          return { hit: true, hideReticle: true, cursor: h.cursor };
        }
        sync3dSelectionGizmos(null);
      }
      const entityHit = Boolean(canvas2d.hitTestAtWorld(hit.rawX, hit.rawY));
      return { hit: entityHit };
    },
    onDirectEditDown: (hit, shiftKey, altKey) => {
      if (store.isCreatorLocked) {
        chrome.setSavedToast(CREATOR_LOCKED_TOAST, 'warn');
        return false;
      }
      directDragMode = null;
      directHandleDrag = null;
      directPlaceDrag = null;
      directPlaceBadge = '';
      directDragStart = { x: hit.x, y: hit.y };
      directDragLast = { x: hit.x, y: hit.y };
      directDragAccum = { dx: 0, dy: 0 };
      const tool = store.tool;
      if (tool === 'erase') {
        const target = canvas2d.hitTestAtWorld(hit.rawX, hit.rawY);
        if (target && target.kind !== 'player_start') {
          store.setSelection([target]);
          if (store.deleteSelection() > 0) playEntityCue('erase');
        }
        return false;
      }
      if (tool === 'prefab') {
        const placed = store.stampPrefab(store.activePrefabId, hit.x, hit.y);
        if (placed.length > 0) playEntityCue('prefab');
        return false;
      }
      if (tool === 'place' || tool === 'paint') {
        if (altKey) {
          const picked = canvas2d.hitTestAtWorld(hit.rawX, hit.rawY);
          if (sampleEyedropperAt(picked)) return false;
        }
        const baseFloorGaps =
          store.activeBrushKind === 'floor_gap' ? [...(store.level.floor_gaps ?? [])] : undefined;
        store.beginTransaction();
        const added = store.addEntity(store.activeBrushKind, hit.x, hit.y, undefined, {
          snapOverride: !altKey,
          selectNew: tool === 'place',
        });
        if (added) {
          if (tool === 'place') {
            applyInitialAutoConnect(store, added, altKey);
            directPlaceDrag = {
              mode: 'place',
              kind: store.activeBrushKind,
              ref: added,
              startX: hit.x,
              startY: hit.y,
              lastX: hit.x,
              lastY: hit.y,
              sized: false,
              badgeText: '',
              baseFloorGaps,
            };
          }
          playEntityCue(tool === 'paint' ? 'paint' : 'place', hit.x);
          directDragMode = tool;
          directDragBaseBounds = computeSelectionBoundsPx();
          return true;
        }
        store.cancelTransaction();
        return false;
      }
      // select: check active 3D gizmo handles first
      if (store.selection.length === 1 && directActiveHandles.length > 0) {
        const h = hitTest3dHandles(directActiveHandles, hit.rawX, hit.rawY, 16);
        if (h) {
          const ref = store.selection[0];
          const b = getEntityBoundsPx(store.level, ref);
          const data = getEntityData(store.level, ref);
          if (b && data && typeof data === 'object') {
            store.beginTransaction();
            directHandleDrag = {
              mode: 'handle',
              ref,
              handle: h.kind,
              startWorldX: hit.rawX,
              startWorldY: hit.rawY,
              initialBounds: { ...b },
              initialData: structuredClone(data as Record<string, unknown>),
              badgeText: '',
            };
            directDragMode = 'handle';
            return true;
          }
        }
      }
      // select entity (Shift+Click toggles multi-select; Alt+Drag quick-clones in place inside 1 atomic transaction)
      const target = canvas2d.hitTestAtWorld(hit.rawX, hit.rawY);
      if (target) {
        if (shiftKey) {
          store.toggleSelection(target);
          sync3dSelectionGizmos();
          return false;
        }
        const alreadySelected = store.selection.some(
          (r) => r.kind === target.kind && r.index === target.index,
        );
        if (!alreadySelected) {
          store.setSelection([target]);
        }
        store.beginTransaction();
        if (altKey && store.selection.some((r) => !ENTITY_CATALOG[r.kind].singleton)) {
          store.duplicateSelection(0);
          chrome.setSavedToast('Alt+Drag Clone', 'ok');
        }
        directDragBaseBounds = computeSelectionBoundsPx();
        sync3dSelectionGizmos();
        directDragMode = 'move';
        return true;
      }
      if (!shiftKey) {
        store.clearSelection();
        sync3dSelectionGizmos();
      }
      return false;
    },
    onDirectEditDrag: (hit, _shiftKey, altKey) => {
      if (!directDragMode || store.isCreatorLocked) return;
      if (directDragMode === 'handle' && directHandleDrag) {
        applyHandleDrag(
          store,
          directHandleDrag,
          { x: hit.rawX, y: hit.rawY },
          altKey,
          (val, alt) => (alt || store.gridSizePx <= 0 ? Math.round(val) : Math.round(val / store.gridSizePx) * store.gridSizePx),
        );
        sync3dSelectionGizmos(directHandleDrag.handle);
        return;
      }
      if (directDragMode === 'paint') {
        const dx = hit.x - directDragLast.x;
        const dy = hit.y - directDragLast.y;
        if (dx === 0 && dy === 0) return;
        directDragLast = { x: hit.x, y: hit.y };
        const added = store.addEntity(store.activeBrushKind, hit.x, hit.y, undefined, {
          snapOverride: !altKey,
          selectNew: false,
        });
        if (added) playEntityCue('paint', hit.x);
        return;
      }
      if (directDragMode === 'place' && directPlaceDrag) {
        applyPlaceCreateDrag(
          store,
          directPlaceDrag,
          { x: hit.rawX, y: hit.rawY },
          altKey,
          (val, alt) =>
            alt || store.gridSizePx <= 0 ? Math.round(val) : Math.round(val / store.gridSizePx) * store.gridSizePx,
        );
        if (directPlaceDrag.badgeText && directPlaceDrag.badgeText !== directPlaceBadge) {
          directPlaceBadge = directPlaceDrag.badgeText;
          chrome.setSavedToast(directPlaceBadge, 'default');
        }
        if (directPlaceDrag.sized) {
          sync3dSelectionGizmos();
        }
        return;
      }
      // Zero-latency 60fps mesh translation (reconciles store/physics on pointer-up!)
      const totalDx = hit.x - directDragStart.x;
      const totalDy = hit.y - directDragStart.y;
      if (totalDx === directDragAccum.dx && totalDy === directDragAccum.dy) return;
      directDragAccum = { dx: totalDx, dy: totalDy };
      viewport3d.setDragVisualOffset(store.selection, totalDx, totalDy, directDragBaseBounds);
    },
    onDirectEditUp: () => {
      if (!directDragMode) return;
      if (directDragMode === 'move') {
        viewport3d.clearDragVisualOffset();
        if (directDragAccum.dx !== 0 || directDragAccum.dy !== 0) {
          store.moveSelection(directDragAccum.dx, directDragAccum.dy, false);
        }
      }
      store.commitTransaction('3D Direct Edit');
      directDragMode = null;
      directHandleDrag = null;
      directPlaceDrag = null;
      directPlaceBadge = '';
      directDragBaseBounds = null;
      directDragAccum = { dx: 0, dy: 0 };
      sync3dSelectionGizmos();
    },
    onDirectEditEraseAt: (hit) => {
      if (store.isCreatorLocked) return false;
      const target = canvas2d.hitTestAtWorld(hit.rawX, hit.rawY);
      if (target && target.kind !== 'player_start') {
        store.setSelection([target]);
        if (store.deleteSelection() > 0) {
          playEntityCue('erase');
          return true;
        }
      }
      return false;
    },
    onPlaytestStats: (stats) => {
      chrome.setPlaytestState(true, stats);
      if (chrome.getViewMode() === 'split') {
        suppress3dCameraSync = true;
        canvas2d.panToX(stats.xPx);
        suppress3dCameraSync = false;
      }
    },
    onPlaytestStopped: (ghost, cleared) => {
      clearCheck.endAttempt();
      store.setGhostTrail(ghost);
      viewport3d.setDeathPins(store.deathHeatmap);
      sync3dGhostTrails(true);
      sync3dSelectionGizmos();
      chrome.setPlaytestState(false);
      syncStudioPresence(false);
      if (prePlaytestViewMode) {
        const restoreMode = prePlaytestViewMode;
        prePlaytestViewMode = null;
        chrome.setViewMode(restoreMode);
      }
      if (!cleared && ghost.length > 1) {
        chrome.setSavedToast(`Recorded ${ghost.length} ghost samples`);
      }
    },
    onStageCleared: (timeSec, coinsCollected, totalCoins) => {
      if (endlessRunner.isActive()) {
        const snap = endlessRunner.onStageCleared(timeSec, coinsCollected);
        chrome.setEndlessRunnerState(snap);
        updateEndlessRichPresence(snap.streak, snap.biome);
        return;
      }
      if (packRunner.isActive()) {
        const outcome = packRunner.onStageCleared(timeSec, coinsCollected);
        chrome.setPackRunnerState(outcome.snapshot);
        if (outcome.done) {
          const activePack = packRunner.getPack();
          if (activePack) verifiedPackSignatures.add(computePackVerifySignature(activePack));
          chrome.setSavedToast(
            `Course Pack Cleared in ${outcome.snapshot.totalTimeSec.toFixed(1)}s! Verified`,
            'ok',
          );
        } else {
          clearPackAdvanceTimer();
          packAdvanceTimer = setTimeout(() => {
            packAdvanceTimer = null;
            const nextStage = packRunner.advanceToNextStage();
            if (nextStage && !disposed) {
              startPackStagePlay(nextStage);
            }
          }, 1600);
        }
        return;
      }
      const cc = clearCheck.recordClear(timeSec);
      if (cc.allCleared) {
        recordStudioVerified(store.level);
        if (currentSavedEntryId) {
          markStageVerified(currentSavedEntryId, true);
        }
        const msg =
          cc.totalCount > 1
            ? `Course Clear-Check Sealed! (${cc.clearedCount}/${cc.totalCount}) · ${timeSec.toFixed(2)}s`
            : `Course Cleared in ${timeSec.toFixed(2)}s! Coins ${coinsCollected}/${totalCoins} · Creator Verified`;
        chrome.setSavedToast(msg, 'ok');
      } else if (cc.counted && cc.nextPending) {
        chrome.setSavedToast(
          `Cleared ${cc.segmentLabel} (${cc.clearedCount}/${cc.totalCount}) - Beat ${cc.nextPending.label} to seal!`,
          'ok',
        );
      } else {
        chrome.setSavedToast(
          `Cleared from cursor in ${timeSec.toFixed(2)}s (start from Spawn/CP to seal Clear-Check)`,
          'warn',
        );
      }
    },
    onNewBestClearGhost: (ghost) => {
      store.setBestClearGhost(ghost);
      sync3dGhostTrails(true);
    },
    onPlayerDeath: (x, y, cause, tSec) => {
      store.recordDeathPoint({ x, y, cause, tSec });
      if (endlessRunner.isActive()) {
        const death = endlessRunner.onPlayerDeath();
        chrome.setEndlessRunnerState(death.snapshot);
        if (death.gameOver) {
          viewport3d.stopPlaytest();
          chrome.setPlaytestState(false);
        }
        return;
      }
      if (packRunner.isActive()) {
        const death = packRunner.onPlayerDeath();
        chrome.setPackRunnerState(death.snapshot);
        if (death.gameOver) {
          viewport3d.stopPlaytest();
          chrome.setPlaytestState(false);
        }
      }
    },
    onPreviewCameraChange: (camCenterXPx) => {
      if (!viewport3d.isPlaying() && !suppress3dCameraSync) {
        suppress3dCameraSync = true;
        canvas2d.panToX(camCenterXPx);
        suppress3dCameraSync = false;
      }
    },
    onToast: (msg, variant) => {
      chrome.setSavedToast(msg, variant);
    },
  });

  chrome.setViewMode(initialViewMode);
  chrome.setMotionSim(false);
  chrome.setWonderPreview(false);
  chrome.setQuality(viewport3d.getQuality());
  chrome.setRulersVisible(canvas2d.isRulersVisible());
  chrome.setCameraPreset(viewport3d.getCameraPreset());
  viewport3d.setDirectEditGridSize(store.gridSizePx);
  viewport3d.syncLevel(store.level);
  viewport3d.syncSize(true);
  syncStudioPresence(false);

  const initialRange = canvas2d.getViewportRange();
  chrome.syncViewportCamera(initialRange.centerX, initialRange.visibleW);
  viewport3d.setCameraX(initialRange.centerX);

  syncDocumentTitle();
  if (loadedPack) {
    chrome.seedDraftPack(loadedPack);
  }
  if (bootNotice) {
    chrome.setSavedToast(bootNotice.msg, bootNotice.variant);
  }

  // Subscribe to store updates -> sync 3D viewport, document title, tactile SFX & debounced autosave
  let lastLevelVersion = store.levelVersion;
  const unsubscribeStore = store.subscribe((s) => {
    syncDocumentTitle();
    syncStudioPresence(viewport3d.isPlaying());
    viewport3d.setDirectEditGridSize(s.gridSizePx);
    viewport3d.setLightingPreset(s.level.defaultLighting ?? 'sunny');
    if (!directDragMode) {
      sync3dSelectionGizmos();
    }
    sync3dGhostTrails();

    if (s.levelVersion === lastLevelVersion && !suppressSealViewportSync) {
      return;
    }
    lastLevelVersion = s.levelVersion;
    const nextJson = s.getSerializedLevel();
    if (suppressSealViewportSync) {
      lastSyncedLevelJson = nextJson;
      prevUndoLen = s.undoStack.length;
      prevRedoLen = s.redoStack.length;
      prevEntityCount = countLevelEntities(s.level);
      return;
    }

    if (nextJson !== lastSyncedLevelJson) {
      lastSyncedLevelJson = nextJson;
      clearCheck.syncLevel(s.level);
      const nextUndoLen = s.undoStack.length;
      const nextRedoLen = s.redoStack.length;
      const nextEntityCount = countLevelEntities(s.level);

      if (suppressAutoAudioSync) {
        suppressAutoAudioSync = false;
      } else if (audioGestureUnlocked && !audio.isMuted()) {
        const nowMs = typeof performance !== 'undefined' ? performance.now() : Date.now();
        if (nowMs - lastDirectCueAtMs > 40) {
          if (nextUndoLen < prevUndoLen && nextRedoLen > prevRedoLen) {
            playEntityCue('undo');
          } else if (nextRedoLen < prevRedoLen && nextUndoLen > prevUndoLen) {
            playEntityCue('redo');
          } else if (nextEntityCount > prevEntityCount) {
            playEntityCue(s.tool === 'prefab' ? 'prefab' : 'place');
          } else if (nextEntityCount < prevEntityCount) {
            playEntityCue('erase');
          }
        }
      }

      prevUndoLen = nextUndoLen;
      prevRedoLen = nextRedoLen;
      prevEntityCount = nextEntityCount;

      viewport3d.syncLevel(s.level);

      cancelPendingAutosave();
      if (!s.isCreatorLocked && !packRunner.isActive() && !endlessRunner.isActive()) {
        autosaveTimer = setTimeout(() => {
          autosaveTimer = null;
          if (!disposed && !store.isCreatorLocked && !packRunner.isActive() && !endlessRunner.isActive()) {
            if (!saveAutosaveDraft(store.level)) {
              chrome.setSavedToast('Storage full — could not autosave draft', 'warn');
            }
          }
        }, 450);
      }
    }
  });

  // Global Studio Keyboard Shortcuts
  const onKeyDown = (e: KeyboardEvent): void => {
    if (disposed) return;

    const mod = e.ctrlKey || e.metaKey;
    const keyLower = e.key.toLowerCase();

    if (viewport3d.isPlaying()) {
      if (e.code === 'Escape' || (e.code === 'F5' && !e.repeat) || (e.code === 'KeyP' && !e.repeat && !mod && !e.shiftKey)) {
        e.preventDefault();
        stopPlaytest();
      } else if ((e.code === 'Tab' || e.code === 'KeyE') && !e.repeat && !mod) {
        e.preventDefault();
        pauseToEditHere();
      } else if (e.code === 'F3' && !e.repeat) {
        e.preventDefault();
        if (e.shiftKey) {
          viewport3d.toggleGpuPerfOverlay();
        } else {
          viewport3d.setPhysicsDebugEnabled(!viewport3d.isPhysicsDebugEnabled());
        }
      } else if (e.code === 'Period') {
        e.preventDefault();
        viewport3d.stepPlaySingleFrame();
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
      unlockAudioOnGesture();
    }

    if (mod) {
      if (keyLower === 'z' && !e.shiftKey) {
        e.preventDefault();
        if (store.undo()) playEntityCue('undo');
      } else if ((keyLower === 'z' && e.shiftKey) || keyLower === 'y') {
        e.preventDefault();
        if (store.redo()) playEntityCue('redo');
      } else if (keyLower === 'c') {
        if (!store.isCreatorLocked && store.selection.length > 0) {
          e.preventDefault();
          const count = store.copySelection();
          chrome.setSavedToast(`Copied ${count} item${count === 1 ? '' : 's'}`);
        }
      } else if (keyLower === 'v') {
        if (!store.isCreatorLocked && store.clipboard.length > 0) {
          e.preventDefault();
          const range = canvas2d.getViewportRange();
          const pasted = store.pasteAt(range.centerX, FLOOR_Y - 48);
          if (pasted.length > 0) {
            playEntityCue('place');
            chrome.setSavedToast(`Pasted ${pasted.length} item${pasted.length === 1 ? '' : 's'}`);
          }
        }
      } else if (keyLower === 'd') {
        if (!store.isCreatorLocked && store.selection.length > 0) {
          e.preventDefault();
          if (store.duplicateSelection().length > 0) playEntityCue('place');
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
        const saved = canvas2d.setCameraBookmarkFromCurrent(slot);
        if (saved) {
          chrome.setSavedToast(`Saved Camera Bookmark #${slot}`, 'ok');
        }
        return;
      }
      if (e.altKey && !e.shiftKey) {
        e.preventDefault();
        const jumped = canvas2d.jumpToCameraBookmark(slot);
        if (jumped) {
          const range = canvas2d.getViewportRange();
          if (!viewport3d.isPlaying()) {
            suppress3dCameraSync = true;
            viewport3d.setCameraX(range.centerX);
            suppress3dCameraSync = false;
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
        if (store.deleteSelection() > 0) playEntityCue('erase');
      }
    } else if (e.code === 'Escape') {
      if (chrome.isStartHubOpen()) {
        e.preventDefault();
        chrome.closeStartHub();
        return;
      }
      if (chrome.isFullscreenPlay()) {
        e.preventDefault();
        toggleFullscreenPlay();
        return;
      }
      chrome.openModal(null);
      store.clearSelection();
    } else if (e.code === 'F11' && !e.repeat) {
      e.preventDefault();
      toggleFullscreenPlay();
    } else if (e.code === 'F3' && !e.repeat) {
      e.preventDefault();
      if (e.shiftKey) {
        viewport3d.toggleGpuPerfOverlay();
      } else {
        viewport3d.setPhysicsDebugEnabled(!viewport3d.isPhysicsDebugEnabled());
      }
    } else if ((e.code === 'F5' || e.code === 'KeyP') && !e.repeat) {
      e.preventDefault();
      if (e.code === 'KeyP' && e.shiftKey && lastPausedPlayPos) {
        void startPlaytest(lastPausedPlayPos);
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
        const nextSim = !canvas2d.isMotionSimEnabled();
        canvas2d.setMotionSimEnabled(nextSim);
        chrome.setMotionSim(nextSim);
        chrome.setSavedToast(nextSim ? '2D Motion Sim: ON' : '2D Motion Sim: OFF');
      } else {
        toggleStudioMute(true);
      }
    } else if (e.code === 'KeyF' && !e.repeat) {
      e.preventDefault();
      canvas2d.fitCourse();
    } else if (e.code === 'KeyI' && !e.repeat) {
      const hover2d = canvas2d.getHoverRef();
      const hover3d = viewport3d.getDirectEditHover();
      const candidate =
        hover2d ?? (hover3d ? canvas2d.hitTestAtWorld(hover3d.rawX, hover3d.rawY) : null) ?? store.selection[0] ?? null;
      if (sampleEyedropperAt(candidate)) {
        e.preventDefault();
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
      (e.code === 'ArrowLeft' ||
        e.code === 'ArrowRight' ||
        e.code === 'ArrowUp' ||
        e.code === 'ArrowDown')
    ) {
      e.preventDefault();
      const step = e.shiftKey ? 16 : 4;
      const dx = e.code === 'ArrowLeft' ? -step : e.code === 'ArrowRight' ? step : 0;
      const dy = e.code === 'ArrowUp' ? -step : e.code === 'ArrowDown' ? step : 0;
      store.nudgeSelection(dx, dy);
    }
  };

  // Drag-and-drop JSON course import onto Studio workspace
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
        const imported = importLevelFromJson(raw);
        importDecodedLevel(imported, null, 'Imported');
      })
      .catch((err) => {
        const msg = err instanceof Error ? err.message : 'Invalid JSON course file';
        chrome.setSavedToast(msg, 'warn');
      });
  };

  const onRootPointerDown = (): void => {
    if (!disposed) {
      unlockAudioOnGesture();
    }
  };

  window.addEventListener('keydown', onKeyDown);
  root.addEventListener('pointerdown', onRootPointerDown, { passive: true });
  root.addEventListener('dragover', onDragOver);
  root.addEventListener('drop', onDrop);

  const bridge = getPlatformBridge();
  const savedLayout = loadStudioLayoutPrefs(bridge);
  chrome.setSplitRatio(savedLayout.splitRatio);
  chrome.setRulersVisible(savedLayout.showRulers);
  canvas2d.setRulersVisible(savedLayout.showRulers);
  chrome.setDirectEdit3d(savedLayout.direct3dEdit);
  viewport3d.setDirectEditEnabled(savedLayout.direct3dEdit);
  if (typeof window !== 'undefined' && window.innerWidth >= 1100) {
    chrome.setDrawerState(savedLayout.leftCollapsed, savedLayout.rightCollapsed);
  }
  const loadLobbyStageById = async (lobbyId: string): Promise<void> => {
    const info = await bridge.readLobbyStage(lobbyId);
    if (!info) return;
    if (info.workshopFileId) {
      const content = await bridge.loadWorkshopItemContent(info.workshopFileId);
      if (content) {
        const parsed = parseWorkshopContent(content);
        if (parsed.kind === 'stage') {
          importDecodedLevel(parsed.level, null, 'Lobby');
          return;
        }
      }
    }
    if (info.shareCode) {
      try {
        const decoded = await decodeLevelShareCode(info.shareCode);
        importDecodedLevel(decoded, null, 'Lobby');
      } catch {
        // Ignore malformed lobby share code
      }
    }
  };
  const unsubscribeSteamEvents = bridge.onSteamEvent((ev) => {
    if (ev.type === 'lobby_join_requested' && ev.lobbyId) {
      void loadLobbyStageById(ev.lobbyId);
    }
  });
  if (bridge.isDesktop) {
    void bridge.getUserProfile().then((profile) => {
      if (profile?.displayName && !store.level.creatorName && !store.isCreatorLocked) {
        if (store.level.creatorSeal) {
          store.applyCreatorSealMetadata(store.level.creatorSeal, profile.displayName);
        } else {
          store.updateLevelMeta({ creatorName: profile.displayName });
        }
      }
    });
    const lobbyParam = (params.get('lobby') || '').trim();
    if (lobbyParam) {
      void loadLobbyStageById(lobbyParam);
    }
  }

  let gamepadPlaceDrag: PlaceDragContext | null = null;
  let gamepadWireOriginUid: string | null = null;
  const WIRE_SOURCE_SET = new Set<EntityKind>(['p_switch', 'key', 'sensor_zone']);

  const gamepadStudio = new GamepadStudioController(
    {
      isPlaying: () => viewport3d.isPlaying(),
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
        canvas2d.moveGamepadCursor(dx, dy);
      },
      panCamera: (dx) => canvas2d.panToX(canvas2d.getViewportRange().centerX + dx),
      zoomBy: (factor) => canvas2d.setZoom(canvas2d.getZoom() * factor),
      confirmAtCursor: () => {
        const res = canvas2d.confirmAtGamepadCursor();
        if (res.action === 'placed') playEntityCue('place');
        else if (res.action === 'erased') playEntityCue('erase');
      },
      beginConfirmHoldAtCursor: () => {
        if (store.isCreatorLocked || store.tool !== 'place' || !isDragSizableKind(store.activeBrushKind)) {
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
        playEntityCue('place', cur.x);
        return true;
      },
      dragConfirmHoldAtCursor: () => {
        if (!gamepadPlaceDrag) return;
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
        if (msg) chrome.setSavedToast(msg, 'ok');
      },
      eraseAtCursor: () => {
        if (canvas2d.eraseAtGamepadCursor()) playEntityCue('erase');
      },
      cycleTool: (dir) => {
        const idx = TOOL_HOTKEYS.indexOf(store.tool);
        const next = TOOL_HOTKEYS[(idx + dir + TOOL_HOTKEYS.length) % TOOL_HOTKEYS.length];
        store.setTool(next);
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
        if (store.isCreatorLocked) return;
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
        if (store.isCreatorLocked) return;
        const selTrack = store.selection.find((r) => r.kind === 'track_rail');
        const idx = selTrack ? selTrack.index : (store.level.tracks?.length ?? 0) - 1;
        if (idx < 0) return;
        const cur = canvas2d.getGamepadCursor();
        if (store.addTrackNode(idx, cur.x, cur.y)) {
          playEntityCue('place', cur.x);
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
      pauseToEditHere: () => { pauseToEditHere(); },
      togglePhysicsDebug: () => { viewport3d.setPhysicsDebugEnabled(!viewport3d.isPhysicsDebugEnabled()); },
      cycleSlowMo: () => { cycleSlowMo(); },
      renameStage: (nextName) => store.updateLevelMeta({ name: nextName }),
      getStageName: () => store.level.name,
    },
    (glyphs) => chrome.setGamepadGlyphs(glyphs),
  );
  gamepadStudio.start();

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

  const cleanup = (): void => {
    if (disposed) return;
    disposed = true;
    clearPackAdvanceTimer();
    gamepadStudio.dispose();
    if (autosaveTimer !== null) {
      clearTimeout(autosaveTimer);
      autosaveTimer = null;
    }
    unsubscribeStore();
    unsubscribeSteamEvents();
    window.removeEventListener('keydown', onKeyDown);
    root.removeEventListener('pointerdown', onRootPointerDown);
    root.removeEventListener('dragover', onDragOver);
    root.removeEventListener('drop', onDrop);
    window.removeEventListener('pagehide', onPageHide);
    viewport3d.dispose();
    canvas2d.dispose();
    chrome.dispose();
    audio.dispose();
    disposeSharedDracoLoader();
  };

  const onPageHide = (event: PageTransitionEvent): void => {
    if (event.persisted) return;
    cleanup();
  };
  window.addEventListener('pagehide', onPageHide);

  // Public automation / E2E Studio bridge
  window.__EDITOR_API__ = {
    getStats: () => ({
      ready: true,
      viewMode: chrome.getViewMode(),
      tool: store.tool,
      activeBrushKind: store.activeBrushKind,
      activePrefabId: store.activePrefabId,
      gridSizePx: store.gridSizePx,
      dirty: store.dirty,
      muted: audio.isMuted(),
      canUndo: store.canUndo,
      canRedo: store.canRedo,
      undoCount: store.undoStack.length,
      redoCount: store.redoStack.length,
      selectionCount: store.selection.length,
      ghostPoints: store.ghostTrail.length,
      isPlaying: viewport3d.isPlaying(),
      is3dReady: viewport3d.isReady(),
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
      cameraPreset: viewport3d.getCameraPreset(),
      bestClearTimeSec: viewport3d.getBestClearTimeSec(),
      rulersVisible: canvas2d.isRulersVisible(),
    }),
    getLevel: () => structuredClone(store.level),
    loadTemplate: (id: string) => {
      const resolved = resolveTemplateById(id);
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
      sync3dGhostTrails(true);
      canvas2d.fitCourse();
      return true;
    },
    resetEmptyStage: (meta?: Partial<LevelData>) => {
      cancelPendingAutosave();
      currentSavedEntryId = null;
      clearCheck.endAttempt();
      activePackCreatorSeal = null;
      activeLoadedPack = null;
      store.setCreatorLocked(false);
      const empty = createBlankLevel({
        ...meta,
        floor_gaps: meta?.floor_gaps ?? [],
        last_star: meta?.last_star !== undefined ? meta.last_star : null,
        wonder_flower: meta?.wonder_flower !== undefined ? meta.wonder_flower : null,
        wonder_seed: meta?.wonder_seed !== undefined ? meta.wonder_seed : null,
      });
      withSilentAutoAudio(() => {
        store.setLevel(empty, { resetHistory: true, markDirty: false, label: 'Empty Stage' });
      });
      clearCheck.syncLevel(store.level, { forceReset: true });
      sync3dGhostTrails(true);
      canvas2d.fitCourse();
    },
    updateEntity: (ref: EntityRef, patch: Record<string, unknown>) =>
      Boolean(withSilentAutoAudio(() => store.updateEntity(ref, patch))),
    updateLevelMeta: (patch: Partial<LevelData>) => {
      withSilentAutoAudio(() => {
        store.updateLevelMeta(patch);
      });
    },
    setLighting: (preset: LightingPreset) => {
      withSilentAutoAudio(() => {
        store.setLightingPreset(preset);
      });
    },
    computeBalanceReport: () => store.computeBalanceReport(),
    exportTypeScript: (opts?: ExportTypeScriptOptions) => exportLevelAsTypeScript(store.level, opts),
    setViewMode: (m: StudioViewMode) => {
      chrome.setViewMode(m);
      viewport3d.syncSize(true);
    },
    setTool: (t: ToolMode) => {
      store.setTool(t);
    },
    setBrush: (k: EntityKind) => {
      store.setActiveBrushKind(k);
    },
    addEntity: (kind: EntityKind, x: number, y: number, overrides?: Record<string, unknown>) =>
      withSilentAutoAudio(() => store.addEntity(kind, x, y, overrides)),
    stampCoinArc: (
      x0: number,
      y0: number,
      x1: number,
      y1: number,
      count = 5,
      arcHeightPx = 48,
    ) => withSilentAutoAudio(() => store.stampCoinArc(x0, y0, x1, y1, count, arcHeightPx)),
    connectWire: (fromRef: EntityRef, toRef: EntityRef, action: 'reveal' | 'hide' | 'toggle' | 'activate_track' = 'toggle') =>
      withSilentAutoAudio(() => store.connectWire(fromRef, toRef, action)),
    addTrackNode: (trackIndex: number, x: number, y: number) =>
      withSilentAutoAudio(() => store.addTrackNode(trackIndex, x, y)),
    attachToParent: (riderRef: EntityRef, parentRef: EntityRef) =>
      withSilentAutoAudio(() => store.attachToParent(riderRef, parentRef)),
    stampPrefab: (prefabId: string, xPx: number, yPx = FLOOR_Y) =>
      withSilentAutoAudio(() => store.stampPrefab(prefabId, xPx, yPx)),
    saveSelectionAsCustomPrefab: async (name?: string) => {
      const refs = store.selection;
      const existingCount = loadCustomPrefabs().length;
      const { buildCustomPrefabFromSelection } = await import('./customPrefabsUi');
      const entry = buildCustomPrefabFromSelection(
        store.level,
        refs,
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
    undo: () => withSilentAutoAudio(() => store.undo()),
    redo: () => withSilentAutoAudio(() => store.redo()),
    runValidation: () => store.runValidationNow(),
    applyAutoResolve: () => withSilentAutoAudio(() => store.applyAutoResolve()),
    saveToLibrary: () => saveCurrentToLibrary(),
    exportShareLinks: () => buildShareLinks(),
    exportShareCardBlob: async (opts?: { use3dShot?: boolean }) => {
      const blob = await createShareCardPngBlob(opts);
      const dims = await decodePngBlobDimensions(blob);
      return {
        width: dims.width,
        height: dims.height,
        sizeBytes: blob.size,
      };
    },
    toggleMute: () => toggleStudioMute(false),
    startPlaytest: (pos?: { x: number; y: number }) => startPlaytest(pos),
    stopPlaytest: () => stopPlaytest(),
    stopPlaytestAtCurrentPos: () => pauseToEditHere(),
    setPhysicsDebugEnabled: (enabled: boolean) => viewport3d.setPhysicsDebugEnabled(enabled),
    setPlayTimeScale: (scale: 1 | 0.5 | 0.25) => viewport3d.setPlayTimeScale(scale),
    stepPlaySingleFrame: () => viewport3d.stepPlaySingleFrame(),
    getLastPausedPlayPos: () => lastPausedPlayPos,
    getPacingAnalysis: () => analyzePacingByScreen(store.level),
    runReachabilityAudit: () => auditLevelReachability(store.level),
    openRadialWheel: () => { if (!chrome.isRadialWheelOpen()) chrome.toggleRadialWheel(); },
    wait3dReady: () => viewport3d.whenReady(),
    get3dStats: () => viewport3d.getStats(),
    appendSegment: async (segmentId: ComposerSegmentId, insertAtX?: number) => {
      const res = await store.appendComposerSegment(segmentId, insertAtX);
      playEntityCue('prefab');
      return res;
    },
    generateCourse: async (recipeId: CourseRecipeId) => {
      if (store.isCreatorLocked) {
        return structuredClone(store.level);
      }
      currentSavedEntryId = null;
      clearCheck.endAttempt();
      const generated = await store.generateCourseFromRecipe(recipeId);
      playEntityCue('prefab');
      clearCheck.syncLevel(store.level, { forceReset: true });
      sync3dGhostTrails(true);
      canvas2d.fitCourse();
      return structuredClone(generated);
    },
    searchEntities: (query: string) => searchEntities(store.level, query),
    buildPackShareUrl: async (name: string, stages?: LevelData[]) => {
      const packStages =
        Array.isArray(stages) && stages.length > 0
          ? stages.map((s) => cloneLevelData(s))
          : [cloneLevelData(store.level), cloneWorld1Phase('1-2')];
      const pack = normalizeCoursePack({
        name: name?.trim() || 'Custom Course Pack',
        stages: packStages,
      });
      return await buildPackPlayUrl(pack);
    },
    getCreatorAccess,
    unlockWithCreatorKey: (key: string) => onUnlockWithCreatorKey(key),
    setCameraPreset: (id: CameraPresetId, snap = false) => {
      viewport3d.setCameraPreset(id, snap);
      chrome.setCameraPreset(viewport3d.getCameraPreset());
    },
    getCameraPreset: () => viewport3d.getCameraPreset(),
    capture3dSnapshot: (w?: number, h?: number) => viewport3d.captureSnapshotDataUrl(w, h),
    getHistoryTimeline: () => store.getHistoryTimeline(),
    jumpToHistory: (index: number) => withSilentAutoAudio(() => store.jumpToHistory(index)),
    setRulersVisible: (visible: boolean) => {
      canvas2d.setRulersVisible(visible);
      chrome.setRulersVisible(canvas2d.isRulersVisible());
    },
    isRulersVisible: () => canvas2d.isRulersVisible(),
    setCameraBookmark: (slot: CameraBookmarkSlot, label?: string) =>
      canvas2d.setCameraBookmarkFromCurrent(slot, label),
    jumpToCameraBookmark: (slot: CameraBookmarkSlot) => {
      const ok = canvas2d.jumpToCameraBookmark(slot);
      if (ok && !viewport3d.isPlaying()) {
        suppress3dCameraSync = true;
        viewport3d.setCameraX(canvas2d.getViewportRange().centerX);
        suppress3dCameraSync = false;
      }
      return ok;
    },
    getPwaStatus: () => getPwaStatus(),
    setDirectEdit3d: (enabled: boolean) => {
      viewport3d.setDirectEditEnabled(enabled);
      chrome.setDirectEdit3d(enabled);
      sync3dSelectionGizmos();
    },
    isDirectEdit3d: () => viewport3d.isDirectEditEnabled(),
    get3dGizmoState: () => viewport3d.getGizmoState(),
    startEndlessWorkshop: () => startEndlessWorkshopRun(false),
    stopEndlessWorkshop: () => exitEndlessRun(true),
    getEndlessSnapshot: () => endlessRunner.getSnapshot(),
    completeEndlessStage: (timeSec = 12.4, coinsCollected = 10) => {
      if (!endlessRunner.isActive()) return null;
      const snap = endlessRunner.onStageCleared(timeSec, coinsCollected);
      chrome.setEndlessRunnerState(snap);
      return snap;
    },
  };

  // Mark Studio immediately ready after 2D Canvas + Chrome mount (non-blocking of 3D preload)
  window.__EDITOR_READY__ = true;

  // Register Studio PWA Service Worker & warm loaded bundles non-blockingly after boot
  registerStudioServiceWorker();
}

let registeredSwScope: string | null = null;

/** Collect same-origin Studio entry, stylesheet, manifest, script, and loaded chunk URLs to warm offline cache. */
function collectStudioWarmUrls(): string[] {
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
        // Ignore malformed resource timing URLs
      }
    }
  }
  if (window.location.pathname) {
    rawUrls.push(window.location.pathname);
  }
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

/** Register root-scoped offline PWA Service Worker and warm visit #1 Studio bundles safely. */
function registerStudioServiceWorker(): void {
  if (!shouldRegisterServiceWorker()) {
    return;
  }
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
      .register('../sw.js', { scope: '../' })
      .then((reg) => {
        if (reg?.scope) {
          registeredSwScope = reg.scope;
        }
      })
      .catch(() => {});

    const warmNow = () => {
      navigator.serviceWorker.ready
        .then((reg) => {
          if (reg?.scope) {
            registeredSwScope = reg.scope;
          }
          const target = navigator.serviceWorker.controller || reg?.active;
          const urls = collectStudioWarmUrls();
          if (target && urls.length > 0) {
            target.postMessage({ type: 'CACHE_URLS', urls });
          }
        })
        .catch(() => {});
    };

    warmNow();
    if (typeof document !== 'undefined' && document.readyState !== 'complete') {
      window.addEventListener('load', warmNow, { once: true });
    }
  } catch {
    // Ignore restricted/headless contexts where Service Worker registration is unavailable
  }
}

/** Inspect Studio PWA manifest link and Service Worker registration state. */
function getPwaStatus(): StudioPwaStatus {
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
  const swControlled = swSupported ? Boolean(navigator.serviceWorker.controller) : false;
  return {
    hasManifestLink,
    manifestHref,
    swSupported,
    swControlled,
    swScope: swSupported ? registeredSwScope : null,
  };
}

bootStudio().catch((err) => {
  console.error('[Super Mango Whimsy Studio] Fatal boot error:', err);
  window.__EDITOR_ERROR__ = String(err instanceof Error ? err.stack || err.message : err);
  const root = document.getElementById('editor-root');
  if (root) {
    root.innerHTML = '';
    const errBox = document.createElement('div');
    errBox.style.cssText =
      'padding:32px;font-family:system-ui,sans-serif;color:#fee2e2;background:#1e1b2e;min-height:100vh;';
    const h = document.createElement('h2');
    h.textContent = 'Super Mango Whimsy Studio failed to boot';
    const p = document.createElement('p');
    p.textContent = err instanceof Error ? err.message : String(err);
    errBox.append(h, p);
    root.appendChild(errBox);
  }
});
