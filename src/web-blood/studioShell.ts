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
import { ClearCheckTracker } from '../editor/clearCheck';
import type { ComposerSegmentId, CourseRecipeId } from '../editor/composer';
import {
  addCustomPrefab,
  buildCustomPrefabFromSelection,
  deleteCustomPrefab,
  loadCustomPrefabs,
} from '../editor/customPrefabs';
import {
  EndlessWorkshopRunner,
  loadEndlessStagePool,
  type EndlessRunSnapshot,
  type EndlessStageEntry,
} from '../editor/endlessWorkshop';
import { GamepadStudioController } from '../editor/gamepadStudio';
import { analyzePacingByScreen, auditLevelReachability } from '../editor/pacingAnalyzer';
import { CoursePackRunner, computePackVerifySignature } from '../editor/packRunner';
import { renderShareCardPngBlob } from '../editor/shareCard';
import {
  EditorStore,
  ensureEntityUid,
  findEntityRefByUid,
  searchEntities,
  type EntityRef,
  type GhostPoint,
  type ToolMode,
} from '../editor/state';
import { loadStudioLayoutPrefs, saveStudioLayoutPrefs } from '../editor/studioLayout';
import type { CameraPresetId, Viewport3DStats } from '../editor/viewport3d';
import {
  buildRemixFromWorkshopContent,
  buildWorkshopTags,
  parseWorkshopContent,
} from '../editor/workshop';
import {
  buildCreatorContinueUrl,
  buildPlayShareUrl,
  createBlankLevel,
  decodeLevelShareCode,
  encodeLevelShareCode,
  exportLevelAsJson,
  exportLevelAsTypeScript,
  importLevelFromJson,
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
import { FLOOR_Y, worldWidthPx } from '../level/coordinates';
import {
  buildPackPlayUrl,
  decodePackShareCode,
  loadPackFromLibrary,
  normalizeCoursePack,
  savePackToLibrary,
  setPackWorkshopFileId,
  type CoursePack,
} from '../level/packCodec';
import type { LevelData, LightingPreset, QualityTier } from '../level/types';
import { findCampaignStage } from '../level/worlds';
import { getPlatformBridge } from '../platform/bridge';
import {
  recordStudioSave,
  recordStudioVerified,
  recordWorkshopPublished,
  recordWorkshopRemixed,
  updateEndlessRichPresence,
  updateStudioRichPresence,
} from '../platform/steamProgress';
import { bootBloodWeb, type BloodWebController } from './shell';
import {
  BloodStudioGizmoOverlay,
  cameraPresetToIndex,
  computeBloodEditCamX,
  getBloodCameraPreset,
} from './studioGizmos';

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

function resolveTemplateById(idOrKey: string): LevelData | null {
  const norm = idOrKey.trim().toLowerCase();
  if (!norm) return null;
  const starter = STARTER_TEMPLATES.find(
    (t) => t.id.toLowerCase() === norm || t.name.toLowerCase() === norm,
  );
  if (starter) return structuredClone(starter.level);
  const campaignMatch = findCampaignStage(norm);
  if (campaignMatch) return cloneLevelData(campaignMatch);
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
  return `${level.id || 'custom'}::${level.phaseCode || '1-1'}::${worldWidthPx(level)}`;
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
  try {
    if (navigator.clipboard?.writeText) await navigator.clipboard.writeText(text);
  } catch {
    // Ignore clipboard permission errors in headless contexts
  }
  return text;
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
    swScope: null as string | null,
  };
}

export async function bootBloodStudio(): Promise<void> {
  const root = document.getElementById('editor-root') ?? document.body;
  root.innerHTML = '';

  const params = new URLSearchParams(window.location.search);
  const rawLevelParam = params.get('level');
  const rawPackParam = params.get('pack');
  const rawStageParam = params.get('stage') ?? (params.get('world') ? `${params.get('world')}-1` : null);
  const candidateEditKey = extractEditKeyFromUrl(window.location.href);

  let initialLevel: LevelData | null = null;
  let initialPack: CoursePack | null = null;
  if (rawPackParam) {
    try {
      const decPack = await decodePackShareCode(rawPackParam);
      if (decPack.stages.length > 0) {
        initialPack = decPack;
        initialLevel = cloneLevelData(decPack.stages[0]);
      }
    } catch {
      // Fallback to stage / default
    }
  }
  if (!initialLevel && rawLevelParam) {
    try {
      const dec = await decodeLevelShareCode(rawLevelParam);
      if (dec) initialLevel = dec;
    } catch {
      // Fallback to stage / default
    }
  }
  if (!initialLevel && rawStageParam) {
    initialLevel = findCampaignStage(rawStageParam);
  }
  if (!initialLevel) {
    initialLevel = cloneWorld1Phase('1-1');
  }

  const initialAuth = verifyCreatorOwnership(initialLevel.creatorSeal, candidateEditKey);
  const store = new EditorStore(initialLevel);
  store.setCreatorLocked(initialAuth.sealed && !initialAuth.isCreator);

  const clearCheck = new ClearCheckTracker(store.level, false, { persist: true });
  const packRunner = new CoursePackRunner();
  const endlessRunner = new EndlessWorkshopRunner();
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
  let activeLoadedPack: CoursePack | null = initialPack;
  let prePackEditorLevel: LevelData | null = null;
  let prePackEditorDirty = false;
  let preEndlessEditorLevel: LevelData | null = null;
  let preEndlessEditorDirty = false;
  let lastEndlessPool: EndlessStageEntry[] = [];
  let lastPausedPlayPos: { x: number; y: number } | null = null;
  let playing = false;
  let prevGoalReached = false;
  let prevHearts = 3;
  let prevLives = 3;
  let fullscreenPlay = false;
  let slowMoScale: 1 | 0.5 | 0.25 = 1;
  let wonderPreview = false;
  let debugOverlay = false;
  let cameraPreset: CameraPresetId = 'gameplay';
  let studioQuality: QualityTier = loadStudioQuality();
  let lastPanXPx = 0;
  let syncTimer: number | null = null;
  let statsRaf = 0;
  let rebuildCount = 0;
  let entityRebuildCount = 0;
  let activeGhostSamples: GhostPoint[] = [];
  let lastGhostSampleTime = -1;
  let disposed = false;

  const layoutPrefs = loadStudioLayoutPrefs();

  const getActiveCreatorSeal = (): string | null =>
    store.level.creatorSeal ?? activeLoadedPack?.creatorSeal ?? null;

  const ensureCreatorSealInPlace = (): { seal: string; editKey: string } => {
    const res = ensureLevelCreatorSeal(store.level);
    store.level.creatorSeal = res.seal;
    if (res.level.creatorName) store.level.creatorName = res.level.creatorName;
    return res;
  };

  const isCurrentLevelVerified = (): boolean => {
    clearCheck.syncLevel(store.level);
    return clearCheck.isVerified();
  };

  const isPackVerified = (pack: CoursePack): boolean => {
    if (pack.stages.length === 0) return false;
    return verifiedPackSignatures.has(computePackVerifySignature(pack));
  };

  const getBestClearForLevel = (level: LevelData = store.level): number | null => {
    const val = bestClearTimes[computeBestClearKey(level)];
    return typeof val === 'number' && Number.isFinite(val) ? val : null;
  };

  const pushViewportToWasm = () => {
    controller?.setStudioViewport(playing, lastPanXPx, debugOverlay, cameraPresetToIndex(cameraPreset));
  };

  const scheduleSyncToWasm = (immediate = false) => {
    if (syncTimer !== null) {
      window.clearTimeout(syncTimer);
      syncTimer = null;
    }
    const pushNow = () => {
      if (!controller) return;
      controller.importLevelJson(JSON.stringify(store.level));
      controller.setLightingMood(moodToIndex(store.level));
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
    ensureCreatorSealInPlace();
    const entry = saveStageToLibrary(store.level, {
      id: currentSavedEntryId ?? undefined,
      creatorVerified: isCurrentLevelVerified(),
    });
    if (!wasLastLibrarySaveOk()) {
      chrome.setSavedToast('Browser storage full — export JSON to back up.', 'warn');
      return null;
    }
    currentSavedEntryId = entry.id;
    store.dirty = false;
    recordStudioSave(store.level);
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
    const auth = verifyCreatorOwnership(decoded.creatorSeal, candidateKey);
    const shouldLock = auth.sealed && !auth.isCreator;
    currentSavedEntryId = null;
    clearCheck.endAttempt();
    activeLoadedPack = null;
    store.setCreatorLocked(shouldLock);
    store.setLevel(decoded, { resetHistory: true, markDirty: !shouldLock });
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
    const wasActive = endlessRunner.isActive();
    endlessRunner.stop();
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
    const wasActive = packRunner.isActive();
    packRunner.stop();
    chrome.setPackRunnerState(null);
    if (wasActive && restoreEditor && prePackEditorLevel) {
      const prev = prePackEditorLevel;
      const prevDirty = prePackEditorDirty;
      prePackEditorLevel = null;
      prePackEditorDirty = false;
      store.setLevel(prev, { resetHistory: false, markDirty: prevDirty });
      scheduleSyncToWasm(true);
    } else if (wasActive) {
      prePackEditorLevel = null;
      prePackEditorDirty = false;
    }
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
    const snap = controller?.getHudSnapshot();
    const lastPos =
      capturePausedPos && snap
        ? { x: Math.max(0, Math.round(snap.playerXPx)), y: Math.max(0, Math.round(snap.playerYPx)) }
        : null;
    if (lastPos) lastPausedPlayPos = lastPos;
    playing = false;
    prevGoalReached = false;
    slowMoScale = 1;
    const ghost = commitGhostTrail();
    controller?.setStudioTimeScale(1);
    pushViewportToWasm();
    gizmos?.setPlaying(false);
    chrome.setPlaytestState(false);
    clearCheck.endAttempt();
    if (packRunner.isActive()) exitPackRun(true);
    if (endlessRunner.isActive()) exitEndlessRun(true);
    updateStudioRichPresence(store.level.name, store.level.biome, false);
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
    playing = true;
    prevGoalReached = false;
    prevHearts = store.level.initial_hearts || 3;
    prevLives = 3;
    slowMoScale = 1;
    activeGhostSamples = [];
    lastGhostSampleTime = -1;
    clearCheck.syncLevel(store.level);
    clearCheck.beginAttempt(fromCursor ?? null, clearCheckSegmentId);
    scheduleSyncToWasm(true);
    controller.setStudioTimeScale(1);
    controller.startPlaytestAt(fromCursor?.x ?? 0, fromCursor?.y ?? 0, debugOverlay);
    gizmos?.setPlaying(true);
    chrome.setPlaytestState(true, {
      hearts: prevHearts,
      coins: 0,
      timeSec: 0,
      xPx: fromCursor?.x ?? store.level.player_start_x,
      yPx: fromCursor?.y ?? store.level.player_start_y,
      wonder: wonderPreview,
      bestClearTimeSec: getBestClearForLevel(),
    });
    updateStudioRichPresence(store.level.name, store.level.biome, true);
    const gameCanvas = document.getElementById('game-canvas') as HTMLCanvasElement | null;
    gameCanvas?.focus();
  };

  const startPackStagePlay = (stage: LevelData) => {
    store.setLevel(cloneLevelData(stage), { resetHistory: false, markDirty: false });
    canvas2d?.fitCourse();
    const snap = packRunner.getSnapshot();
    chrome.setPackRunnerState(snap);
    if (snap) {
      updateStudioRichPresence(`${snap.packName} (${snap.stageIndex + 1}/${snap.totalStages})`, stage.biome, true);
    }
    void startPlaytestInternal();
  };

  const startPackRun = (pack: CoursePack) => {
    if (!pack.stages || pack.stages.length === 0) return;
    if (!prePackEditorLevel) {
      prePackEditorLevel = cloneLevelData(store.level);
      prePackEditorDirty = store.dirty;
    }
    if (endlessRunner.isActive()) exitEndlessRun(false);
    packRunner.start(normalizeCoursePack(pack));
    const first = packRunner.getCurrentStage();
    if (!first) return;
    startPackStagePlay(first);
  };

  const startEndlessEntryPlay = (entry: EndlessStageEntry) => {
    store.setLevel(cloneLevelData(entry.level), { resetHistory: false, markDirty: false });
    canvas2d?.fitCourse();
    const snap = endlessRunner.getSnapshot();
    chrome.setEndlessRunnerState(snap);
    if (snap) updateEndlessRichPresence(snap.streak, entry.biome);
    void startPlaytestInternal();
  };

  const startEndlessWorkshopRun = async (reusePool = false): Promise<EndlessRunSnapshot | null> => {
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
    if (playing) stopPlaytestCommon();
    currentSavedEntryId = null;
    clearCheck.endAttempt();
    activeLoadedPack = null;
    const fresh = resolveTemplateById('blank_meadow') ?? createRemixCopy(cloneWorld1Phase('1-1'));
    store.setCreatorLocked(false);
    store.setLevel(fresh, { resetHistory: true, markDirty: false });
    stripEditKeyFromWindowUrl();
    canvas2d?.fitCourse();
    saveAutosaveDraft(store.level);
    scheduleSyncToWasm(true);
    chrome.setSavedToast(`Started new editable stage "${fresh.name}"`, 'ok');
  };

  const createShareCardBlob = async (opts?: { use3dShot?: boolean }): Promise<Blob> => {
    const thumb = canvas2d?.renderThumbnailDataUrl(788, 240);
    const use3dShot = Boolean(opts?.use3dShot);
    const gameCanvas = document.getElementById('game-canvas') as HTMLCanvasElement | null;
    let dioramaUrl: string | null = null;
    if (use3dShot && gameCanvas) {
      try {
        dioramaUrl = gameCanvas.toDataURL('image/png');
      } catch {
        dioramaUrl = null;
      }
    }
    const qrSvg = root.querySelector('.qr-box svg');
    const links = await buildShareLinks();
    return renderShareCardPngBlob({
      level: store.level,
      analytics: store.analytics,
      thumbUrl: thumb,
      dioramaUrl,
      shotMode: dioramaUrl ? '3d' : '2d',
      qrSvgElement: qrSvg instanceof SVGElement ? qrSvg : null,
      qrUrlFallback: links.playUrl,
      creatorVerified: isCurrentLevelVerified(),
      logoUrl: '../../ui/super_mango_whimsy_logo.webp',
    });
  };

  const setCameraPreset = (presetId: CameraPresetId): void => {
    cameraPreset = getBloodCameraPreset(presetId).id;
    gizmos?.setCameraPreset(cameraPreset);
    chrome.setCameraPreset(cameraPreset);
    pushViewportToWasm();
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
    controller?.qa.setGraphicsOptions({ quality: next });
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
      }
    },
    onTogglePhysicsDebug: () => {
      debugOverlay = !debugOverlay;
      pushViewportToWasm();
      return debugOverlay;
    },
    onCycleSlowMo: cycleSlowMo,
    onStepSingleFrame: () => {
      controller?.stepStudioSingleFrame();
    },
    onToggleFullscreenPlay: () => {
      fullscreenPlay = !fullscreenPlay;
      chrome.setFullscreenPlay(fullscreenPlay);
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
      setCameraPreset(presetId);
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
      const entry = buildCustomPrefabFromSelection(store.level, refs as EntityRef[], chosenName || defaultName);
      if (!entry) {
        chrome.setSavedToast('Select at least one non-singleton entity', 'warn');
        return;
      }
      addCustomPrefab(entry);
      controller?.audio.unlock(0, false);
      controller?.audio.playUiClick();
      chrome.refreshLeftRail();
      chrome.setSavedToast(`Saved Custom Prefab "${entry.name}"`, 'ok');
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
    onEntityAudioCue: () => {
      controller?.audio.unlock(0, false);
      controller?.audio.playStudioCue('place');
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
      const gameCanvas = document.getElementById('game-canvas') as HTMLCanvasElement | null;
      let previewPngBase64: string | undefined;
      try {
        previewPngBase64 = gameCanvas?.toDataURL('image/png') ?? canvas2d?.renderThumbnailDataUrl(640, 360) ?? undefined;
      } catch {
        previewPngBase64 = canvas2d?.renderThumbnailDataUrl(640, 360) ?? undefined;
      }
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
      const res = await getPlatformBridge().publishWorkshopItem({
        title: pack.name,
        description: pack.description,
        tags: buildWorkshopTags(primary, 'course-pack'),
        contentJson: JSON.stringify(pack),
        previewPngBase64: canvas2d?.renderThumbnailDataUrl(640, 360) ?? undefined,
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
        const parsed =
          mode === 'remix'
            ? buildRemixFromWorkshopContent(rawJson, item.authorName)
            : parseWorkshopContent(rawJson);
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
        chrome.setEndlessRunnerState(endlessRunner.markCurrentUpvoted());
        chrome.setSavedToast(`Upvoted "${entry.title}"!`, 'ok');
        return;
      }
      if (action === 'remix') {
        const entry = endlessRunner.getCurrentEntry();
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
      const tpl = resolveTemplateById(entryId);
      if (tpl) {
        currentSavedEntryId = null;
        activeLoadedPack = null;
        store.setCreatorLocked(false);
        store.setLevel(tpl, { resetHistory: true, markDirty: false });
        clearCheck.syncLevel(store.level, { forceReset: true });
        canvas2d?.fitCourse();
        scheduleSyncToWasm(true);
        chrome.setSavedToast(`Loaded "${tpl.name}"`, 'ok');
        return;
      }
      const entry = loadStageFromLibrary(entryId);
      if (!entry) return;
      currentSavedEntryId = entry.id;
      activeLoadedPack = null;
      store.setCreatorLocked(false);
      store.setLevel(entry.level, { resetHistory: true, markDirty: false });
      clearCheck.syncLevel(store.level, { preverified: Boolean(entry.creatorVerified), forceReset: true });
      canvas2d?.fitCourse();
      scheduleSyncToWasm(true);
      chrome.setSavedToast(`Loaded ${entry.level.name}`, 'ok');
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
      const decoded = await decodeLevelShareCode(code);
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
      const json = exportLevelAsJson(store.level);
      downloadTextFile(`${store.level.id || 'mango_stage'}.json`, json);
      chrome.setSavedToast('Downloaded JSON', 'ok');
    },
    onCopyTypeScript: async () => {
      if (store.isCreatorLocked) {
        chrome.setSavedToast(CREATOR_LOCKED_TOAST, 'warn');
        return;
      }
      const ts = exportLevelAsTypeScript(store.level);
      await copyToClipboard(ts);
      chrome.setSavedToast('Copied TypeScript', 'ok');
    },
    onCopyPlayLink: async () => {
      const links = await buildShareLinks();
      await copyToClipboard(links.playUrl);
      chrome.setSavedToast('Copied play link', 'ok');
      return links.playUrl;
    },
    onCopyEditorLink: async () => {
      const links = await buildShareLinks();
      await copyToClipboard(links.editorUrl);
      chrome.setSavedToast('Copied editor link', 'ok');
      return links.editorUrl;
    },
    onCopyShareCode: async () => {
      const links = await buildShareLinks();
      await copyToClipboard(links.code);
      chrome.setSavedToast('Copied share code', 'ok');
      return links.code;
    },
    onBuildShareLinks: buildShareLinks,
    onCaptureThumbnail: () => {
      const c = document.getElementById('game-canvas') as HTMLCanvasElement | null;
      try {
        return c?.toDataURL('image/png') ?? canvas2d?.renderThumbnailDataUrl(320, 160);
      } catch {
        return canvas2d?.renderThumbnailDataUrl(320, 160);
      }
    },
    onToggleMute: () => {
      const muted = controller?.audio.toggleMute() ?? false;
      chrome.syncMuteState(muted);
      return muted;
    },
    isMuted: () => controller?.audio.isMuted() ?? false,
    onNewBlankStage: () => {
      currentSavedEntryId = null;
      clearCheck.endAttempt();
      activeLoadedPack = null;
      store.setCreatorLocked(false);
      store.setLevel(createBlankLevel({ id: 'custom_stage', name: 'New Diorama' }), {
        resetHistory: true,
        markDirty: true,
      });
      canvas2d?.fitCourse();
      scheduleSyncToWasm(true);
      chrome.setSavedToast('Created new blank diorama', 'ok');
    },
    onOpenInMainGame: async () => {
      const links = await buildShareLinks();
      window.location.href = links.playUrl;
    },
    onUiClick: () => {
      controller?.audio.unlock(0, false);
    },
  };

  const chrome = new StudioChrome(root, store, actions);
  chrome.set3dStatus('loading', '3D Loading…');
  chrome.setSplitRatio(layoutPrefs.splitRatio);
  chrome.setViewMode(layoutPrefs.viewMode);
  chrome.setDrawerState(layoutPrefs.leftCollapsed, layoutPrefs.rightCollapsed);
  chrome.setQuality(studioQuality);
  chrome.setCameraPreset(cameraPreset);

  // Rewrite /about/ anchors (including lazily opened modals such as Shortcuts) inside /blood/editor/ -> ../../about/.
  const rewriteAboutLinks = () => {
    document.querySelectorAll<HTMLAnchorElement>('a[href="../about/"]').forEach((a) => {
      a.setAttribute('href', '../../about/');
    });
  };
  rewriteAboutLinks();
  const aboutObserver =
    typeof MutationObserver !== 'undefined' ? new MutationObserver(() => rewriteAboutLinks()) : null;
  aboutObserver?.observe(document.body, { childList: true, subtree: true });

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
    onUiClick: () => {
      controller?.audio.unlock(0, false);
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
    onEntityAudioCue: () => {
      controller?.audio.unlock(0, false);
      controller?.audio.playStudioCue('place');
    },
  });
  gizmos.setEnabled(layoutPrefs.direct3dEdit);
  chrome.setDirectEdit3d(layoutPrefs.direct3dEdit);

  const onWindowResize = () => {
    gizmos?.resize();
    gizmos?.render();
  };
  window.addEventListener('resize', onWindowResize);

  const unsubStore = store.subscribe(() => {
    clearCheck.syncLevel(store.level);
    scheduleSyncToWasm(false);
    gizmos?.render();
  });

  // Wire Gamepad Studio controller (yields automatically during active playtest)
  let gamepadPlaceDrag: PlaceDragContext | null = null;
  let gamepadWireOriginUid: string | null = null;
  const gamepadStudio = new GamepadStudioController(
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
        if (res?.action === 'placed' || res?.action === 'erased') {
          controller?.audio.unlock(0);
          controller?.audio.playUiClick();
        }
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
        if (msg) chrome.setSavedToast(msg, 'ok');
      },
      eraseAtCursor: () => {
        if (canvas2d?.eraseAtGamepadCursor()) controller?.audio.playStudioCue('erase');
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

  const tickPlaytestStats = () => {
    if (playing && controller) {
      const s = controller.getHudSnapshot();
      gizmos?.setPlayCameraX(s.camX);
      if (s.playtestTimeSec > 0.15 && (s.hearts < prevHearts || s.lives < prevLives)) {
        store.recordDeathPoint({
          x: s.playerXPx,
          y: s.playerYPx,
          cause: s.playerYPx > FLOOR_Y + 32 ? 'pit' : 'hazard',
          tSec: s.playtestTimeSec,
        });
        if (endlessRunner.isActive() && s.lives < prevLives) {
          const deadRes = endlessRunner.onPlayerDeath();
          chrome.setEndlessRunnerState(deadRes.snapshot);
        }
      }
      prevHearts = s.hearts;
      prevLives = s.lives;

      if (s.playtestTimeSec >= 0 && (lastGhostSampleTime < 0 || s.playtestTimeSec - lastGhostSampleTime >= 0.06)) {
        lastGhostSampleTime = s.playtestTimeSec;
        activeGhostSamples.push({
          x: Math.round(s.playerXPx),
          y: Math.round(s.playerYPx),
          vx: Math.round(s.playerVx * 48),
          vy: Math.round(-s.playerVy * 48),
          onGround: false,
          wonder: s.wonderActive,
          t: Math.round(s.playtestTimeSec * 100) / 100,
        });
        if (activeGhostSamples.length > 600) activeGhostSamples.shift();
      }

      chrome.setPlaytestState(true, {
        hearts: s.hearts,
        coins: s.coins,
        timeSec: s.playtestTimeSec,
        xPx: s.playerXPx,
        yPx: s.playerYPx,
        wonder: s.wonderActive,
        cleared: s.playtestGoalReached,
        bestClearTimeSec: getBestClearForLevel(),
        wonderCoinsCollected: s.wonderCoins,
        totalWonderCoins: s.totalWonderCoins,
        pSwitchRemainingSec: s.pSwitchSec,
      });
      gizmos?.render();

      if (s.playtestGoalReached && !prevGoalReached) {
        const key = computeBestClearKey(store.level);
        const curBest = bestClearTimes[key];
        if (curBest === undefined || s.playtestTimeSec < curBest) {
          bestClearTimes[key] = s.playtestTimeSec;
          saveBestClearTimes(bestClearTimes);
          if (activeGhostSamples.length >= 2) store.setBestClearGhost(activeGhostSamples);
        }
        if (endlessRunner.isActive()) {
          const snap = endlessRunner.onStageCleared(s.playtestTimeSec, s.coins);
          chrome.setEndlessRunnerState(snap);
          chrome.setSavedToast(`Endless Clear! Streak ${snap.streak}`, 'ok');
        } else if (packRunner.isActive()) {
          const res = packRunner.onStageCleared(s.playtestTimeSec, s.coins);
          chrome.setPackRunnerState(res.snapshot);
          if (res.done) {
            const p = packRunner.getPack();
            if (p) verifiedPackSignatures.add(computePackVerifySignature(p));
          }
          chrome.setSavedToast(
            res.done ? `Pack Clear! Score ${res.snapshot.score}` : 'Cleared! Next stage ready',
            'ok',
          );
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
          }
        }
      }
      prevGoalReached = s.playtestGoalReached;
    }
    statsRaf = window.requestAnimationFrame(tickPlaytestStats);
  };
  statsRaf = window.requestAnimationFrame(tickPlaytestStats);

  const get3dStats = (): Viewport3DStats => {
    const qa = controller?.qa;
    const rect = gameCanvas.getBoundingClientRect();
    const camX = playing ? (controller?.getHudSnapshot().camX ?? 4.35) : computeBloodEditCamX(lastPanXPx, rect.width || 1, rect.height || 1);
    return {
      programCount: 10,
      geometries: 0,
      textures: qa?.texturesLoaded ?? 0,
      tris: 0,
      calls: 0,
      isReady: Boolean(controller),
      isPlaying: playing,
      lightingPreset: (store.level.defaultLighting || 'sunny') as LightingPreset,
      contextLost: false,
      wonderPreview,
      status: controller ? 'ready' : 'loading',
      cameraX: camX,
      zoom: getBloodCameraPreset(cameraPreset).zoomMul,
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
      const resolved = resolveTemplateById(id);
      if (!resolved) return false;
      currentSavedEntryId = null;
      activeLoadedPack = null;
      store.setCreatorLocked(false);
      store.setLevel(resolved, { resetHistory: true, markDirty: false });
      clearCheck.syncLevel(store.level, { forceReset: true });
      canvas2d?.fitCourse();
      scheduleSyncToWasm(true);
      return true;
    },
    resetEmptyStage: (meta?: Partial<LevelData>) => {
      currentSavedEntryId = null;
      activeLoadedPack = null;
      store.setCreatorLocked(false);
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
    saveSelectionAsCustomPrefab: (name?: string) => {
      const existingCount = loadCustomPrefabs().length;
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
      if (ok) controller?.audio.playStudioCue('undo');
      return ok;
    },
    redo: () => {
      const ok = store.redo();
      if (ok) controller?.audio.playStudioCue('redo');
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
      debugOverlay = Boolean(enabled);
      pushViewportToWasm();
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
    generateCourse: (recipeId: CourseRecipeId) => {
      if (store.isCreatorLocked) return structuredClone(store.level);
      currentSavedEntryId = null;
      clearCheck.endAttempt();
      const generated = store.generateCourseFromRecipe(recipeId);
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
    setCameraPreset: (id: CameraPresetId) => setCameraPreset(id),
    getCameraPreset: () => cameraPreset,
    capture3dSnapshot: () => {
      try {
        return gameCanvas.toDataURL('image/png');
      } catch {
        return null;
      }
    },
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
    getEndlessSnapshot: () => endlessRunner.getSnapshot(),
    completeEndlessStage: (timeSec = 12.4, coinsCollected = 10) => {
      if (!endlessRunner.isActive()) return null;
      const snap = endlessRunner.onStageCleared(timeSec, coinsCollected);
      chrome.setEndlessRunnerState(snap);
      return snap;
    },
  };
  window.__EDITOR_READY__ = true;

  window.addEventListener(
    'pagehide',
    () => {
      disposed = true;
      window.cancelAnimationFrame(statsRaf);
      window.removeEventListener('resize', onWindowResize);
      if (syncTimer !== null) window.clearTimeout(syncTimer);
      aboutObserver?.disconnect();
      gamepadStudio.dispose();
      unsubStore();
      gizmos?.dispose();
      canvas2d?.dispose();
      chrome.dispose();
    },
    { once: true },
  );

  await bootBloodWeb({
    startInStudio: true,
    basePath: '../../',
    canvas: gameCanvas,
    disableWasmUiOverlay: true,
    onError: (title, message) => {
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
      ctrl.qa.setGraphicsOptions({ quality: studioQuality });
      chrome.set3dStatus('ready', `3D · ${ctrl.qa.backend === 'webgpu' ? 'WebGPU' : 'WebGL2'}`);
      scheduleSyncToWasm(true);
      gizmos?.resize();
      gizmos?.render();
      resolve3dReady?.();
    },
  });
}
