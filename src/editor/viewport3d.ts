/**
 * Real-Time 3D Clay Diorama Viewport & Playtest Engine for Super Mango Whimsy Studio.
 */
import * as THREE from 'three';
import { AudioManager } from '../audio/audioManager';
import {
  createSharedGltfLoader,
  disposeSharedKtx2Loader,
  initSharedKtx2Loader,
  isSteamHdEnabled,
  resolveSteamCraftMaps,
} from '../core/assetLoader';
import { sharedAssetVault } from '../core/assetVault';
import { disposeCraftTextures, setSteamCraftMaps } from '../render/craftMaterials';
import { sharedInteractionField } from '../render/interactionField';
import { resetSharedLocalLights } from '../render/localLights';
import {
  BASE_CAM_OFFSET_Y,
  BASE_CAM_OFFSET_Z,
  BASE_TARGET_Y,
  CameraRig,
  LIVE_CAM_YAW_DEG,
} from '../core/cameraRig';
import { InputController } from '../core/input';
import { loadControlBindings } from '../core/inputBindings';
import { loadRawStorage, saveRawStorage } from '../core/storage';
import { SandboxEntities } from '../gameplay/entities/index';
import { ParticleSystem } from '../gameplay/particles';
import { ACTOR_Z, MangoPlayer } from '../gameplay/player';
import { createBlankLevel } from '../level/codec';
import { FLOOR_Y, GAME_W, TILE_SIZE, effectiveSpawn, worldWidthPx } from '../level/coordinates';
import { type SignalArc3DDescriptor } from './canvas/contraptions';
import { type JumpArc3DDescriptor } from './canvas/overlays';
import { PhysicsDebugOverlay } from './physicsDebugOverlay';
import {
  Viewport3DGizmoManager,
  hitTest3dHandles,
  raycastGameplayPlane,
  snapLevelPx,
  world3dToLevelPx,
  type DirectEditHit,
} from './viewport3dGizmos';
export { hitTest3dHandles, raycastGameplayPlane, snapLevelPx, world3dToLevelPx, type DirectEditHit };
import { CLEAR_CONDITION_META, evaluateClearCondition } from '../level/clearConditions';
import type { LevelData, LightingPreset, QualityTier } from '../level/types';
import { getBiomeTheme, resolveLevelBiomeId } from '../themes/registry';
import { PhysicsWorld } from '../physics/physicsWorld';
import { validateAndResolveWorldVolumes } from '../physics/validator';
import { createDioramaScene, type DioramaSceneHandle } from '../render/dioramaScene';
import { createDioramaComposer, type DioramaComposerHandle } from '../render/postProcess';
import { GpuPerfOverlay, type GpuFrameTelemetry } from '../render/gpuProfiler';
import { updateWaterTime } from '../render/waterShader';
import {
  buildSandboxWorld,
  clearSharedHeroPropsAtlasCache,
  updateWorldClouds,
  updateWorldFoliage,
  type SandboxWorldHandle,
  type WaterGapAnchor,
} from '../render/worldBuilder';
import type { GhostPoint, EntityRef } from './state';
import type { Rect2D } from './catalog';
import type { HandleDescriptor, HandleKind } from './canvas/hitTest';

const FIXED_DT = 1 / 60;
const MAX_HEARTS = 3;
const GHOST_SAMPLE_INTERVAL_SEC = 1 / 15; // ~66.7ms (15Hz)
const STATS_EMIT_INTERVAL_SEC = 0.08; // ~12Hz DOM telemetry throttle
const SYNC_DEBOUNCE_MS = 220;
const SOFTWARE_IDLE_RENDER_INTERVAL_MS = 160;

export type CameraPresetId = 'gameplay' | 'hero_angle' | 'closeup' | 'wide';

export interface CameraPresetSpec {
  id: CameraPresetId;
  label: string;
  targetY: number;
  offsetY: number;
  offsetZ: number;
  yawDeg: number;
  zoomMul: number;
  description: string;
}

export const CAMERA_PRESETS: readonly CameraPresetSpec[] = [
  {
    id: 'gameplay',
    label: 'Gameplay',
    targetY: BASE_TARGET_Y,
    offsetY: BASE_CAM_OFFSET_Y,
    offsetZ: BASE_CAM_OFFSET_Z,
    yawDeg: LIVE_CAM_YAW_DEG,
    zoomMul: 1.0,
    description: 'Faithful side-scroller diorama framing matching live playtest.',
  },
  {
    id: 'hero_angle',
    label: 'Hero Angle',
    targetY: 2.35,
    offsetY: 4.1,
    offsetZ: 12.2,
    yawDeg: 14,
    zoomMul: Number((BASE_CAM_OFFSET_Z / 12.2).toFixed(2)),
    description: 'Dramatic three-quarter sculpted diorama angle showing clay depth.',
  },
  {
    id: 'closeup',
    label: 'Close-Up',
    targetY: 2.25,
    offsetY: 2.15,
    offsetZ: 8.6,
    yawDeg: 5,
    zoomMul: Number((BASE_CAM_OFFSET_Z / 8.6).toFixed(2)),
    description: 'Tactile foreground clay inspection for terrain and prop details.',
  },
  {
    id: 'wide',
    label: 'Wide',
    targetY: 2.75,
    offsetY: 5.2,
    offsetZ: 19.5,
    yawDeg: 2.0,
    zoomMul: Number((BASE_CAM_OFFSET_Z / 19.5).toFixed(2)),
    description: 'Panoramic course framing across multi-screen terraces and gaps.',
  },
] as const;

export const CAMERA_PRESET_MAP: Readonly<Record<CameraPresetId, CameraPresetSpec>> = {
  gameplay: CAMERA_PRESETS[0],
  hero_angle: CAMERA_PRESETS[1],
  closeup: CAMERA_PRESETS[2],
  wide: CAMERA_PRESETS[3],
};

/**
 * Look up a 3D camera preset definition, falling back safely to `gameplay`.
 */
export function getCameraPresetSpec(
  presetId: CameraPresetId | string | null | undefined,
): CameraPresetSpec {
  if (typeof presetId === 'string' && presetId in CAMERA_PRESET_MAP) {
    return CAMERA_PRESET_MAP[presetId as CameraPresetId];
  }
  return CAMERA_PRESET_MAP.gameplay;
}

/**
 * Compute a deterministic per-stage key for tracking best clear times across edits.
 */
export function computeStageBestClearKey(level: LevelData): string {
  const rawId = typeof level.id === 'string' && level.id.trim() ? level.id.trim() : 'stage';
  const {
    name: _name,
    description: _desc,
    phaseCode: _phaseCode,
    difficulty: _diff,
    par_time: _par,
    world: _world,
    defaultLighting: _lighting,
    creatorSeal: _creatorSeal,
    creatorName: _creatorName,
    ...structural
  } = level;
  return `${rawId}:${JSON.stringify(structural)}`;
}

/**
 * Merge a candidate playtest clear time into an existing stage best time.
 */
export function mergeBestClearTime(
  previousBestSec: number | null | undefined,
  candidateSec: number,
): number | null {
  const validPrev =
    typeof previousBestSec === 'number' && Number.isFinite(previousBestSec) && previousBestSec >= 0
      ? previousBestSec
      : null;
  if (!Number.isFinite(candidateSec) || candidateSec < 0) {
    return validPrev;
  }
  return validPrev === null ? candidateSec : Math.min(validPrev, candidateSec);
}

export interface PlaytestStatsPayload {
  hearts: number;
  coins: number;
  timeSec: number;
  xPx: number;
  yPx: number;
  wonder: boolean;
  cleared?: boolean;
  bestClearTimeSec: number | null;
  keysCollected?: number;
  totalKeys?: number;
  wonderCoinsCollected?: number;
  totalWonderCoins?: number;
  pSwitchRemainingSec?: number;
  pSwitchDurationSec?: number;
  clearConditionLabel?: string;
  clearConditionMet?: boolean;
}

export interface Viewport3DCallbacks {
  onReady?: () => void;
  onStatusChange?: (status: 'loading' | 'ready' | 'error', detail?: string) => void;
  onPlaytestStats?: (stats: PlaytestStatsPayload) => void;
  onPlaytestStopped?: (ghost: GhostPoint[], cleared: boolean) => void;
  onStageCleared?: (timeSec: number, coinsCollected: number, totalCoins: number) => void;
  onNewBestClearGhost?: (ghost: GhostPoint[], timeSec: number) => void;
  onPlayerDeath?: (xPx: number, yPx: number, cause: string, tSec: number) => void;
  onPreviewCameraChange?: (camCenterXPx: number) => void;
  onToast?: (msg: string, variant?: 'default' | 'ok' | 'warn') => void;
  onDirectEditHover?: (hit: DirectEditHit) => { hit?: boolean; cursor?: string; hideReticle?: boolean } | void;
  onDirectEditDown?: (hit: DirectEditHit, shiftKey: boolean, altKey: boolean) => boolean;
  onDirectEditDrag?: (hit: DirectEditHit, shiftKey: boolean, altKey: boolean) => void;
  onDirectEditUp?: () => void;
  onDirectEditEraseAt?: (hit: DirectEditHit) => boolean;
}

export type ViewportSyncTier = 'none' | 'uniform' | 'entities' | 'terrain';

export interface LevelSyncSignatures {
  uniformSig: string;
  entitySig: string;
  terrainSig: string;
}

/**
 * Partition `LevelData` into 3 incremental 3D sync tiers so metadata edits rebuild nothing,
 * lighting/atmosphere edits update shader uniforms in 0ms, entity edits skip terrain/physics
 * teardown, and structural edits trigger a full world rebuild.
 */
export function computeLevelSyncSignatures(level: LevelData): LevelSyncSignatures {
  const uniformSig = JSON.stringify({
    defaultLighting: level.defaultLighting ?? 'sunny',
    atmosphere: level.atmosphere ?? null,
  });
  const entitySig = JSON.stringify({
    coins: level.coins,
    star_yellows: level.star_yellows,
    star_greens: level.star_greens,
    star_reds: level.star_reds,
    wonder_coins: level.wonder_coins ?? [],
    wonder_buds: level.wonder_buds ?? [],
    wonder_flower: level.wonder_flower ?? null,
    wonder_seed: level.wonder_seed ?? null,
    secret_stashes: level.secret_stashes ?? [],
    keys: level.keys ?? [],
    p_switches: level.p_switches ?? [],
    sensors: level.sensors ?? [],
    float_platforms: level.float_platforms,
    checkpoints: level.checkpoints,
    spiders: level.spiders,
    jumping_spiders: level.jumping_spiders,
    birds: level.birds,
    faster_birds: level.faster_birds,
    fish: level.fish,
    faster_fish: level.faster_fish,
    spike_rows: level.spike_rows,
    spike_platforms: level.spike_platforms,
    spike_blocks: level.spike_blocks,
    circular_saws: level.circular_saws,
    axe_traps: level.axe_traps,
    blue_flames: level.blue_flames,
    fire_flames: level.fire_flames,
    bouncepads_small: level.bouncepads_small,
    bouncepads_medium: level.bouncepads_medium,
    bouncepads_high: level.bouncepads_high,
    wires: level.wires ?? [],
    clear_condition: level.clear_condition ?? 'reach_goal',
    par_time: level.par_time,
    initial_hearts: level.initial_hearts,
    player_start_x: level.player_start_x,
    player_start_y: level.player_start_y,
    last_star: level.last_star ?? null,
    coin_score: level.coin_score,
    initial_lives: level.initial_lives,
    score_per_life: level.score_per_life,
  });
  const terrainSig = JSON.stringify({
    biome: level.biome ?? 'sunpetal_meadow',
    fluid: level.fluid ?? null,
    screen_count: level.screen_count,
    floor_gaps: level.floor_gaps,
    platforms: level.platforms,
    bridges: level.bridges,
    rails: level.rails,
    tracks: level.tracks ?? [],
    zones: level.zones ?? [],
    vines: level.vines,
    ropes: level.ropes,
    ladders: level.ladders,
    props: level.props ?? [],
    physics: level.physics ?? null,
  });
  return { uniformSig, entitySig, terrainSig };
}

export function classifySyncTier(
  prev: LevelSyncSignatures | null,
  next: LevelSyncSignatures,
): ViewportSyncTier {
  if (!prev || prev.terrainSig !== next.terrainSig) return 'terrain';
  if (prev.entitySig !== next.entitySig) return 'entities';
  if (prev.uniformSig !== next.uniformSig) return 'uniform';
  return 'none';
}

export interface Viewport3DStats {
  programCount: number;
  geometries: number;
  textures: number;
  tris: number;
  calls: number;
  isReady: boolean;
  isPlaying: boolean;
  lightingPreset: LightingPreset;
  contextLost: boolean;
  wonderPreview: boolean;
  status: 'loading' | 'ready' | 'error';
  cameraX: number;
  zoom: number;
  cameraPreset: CameraPresetId;
  bestClearTimeSec: number | null;
  ghostPoints: number;
  rebuildCount: number;
  entityRebuildCount: number;
  directEdit3d: boolean;
}

export interface Viewport3DMemorySnapshot {
  geometries: number;
  textures: number;
  programs: number;
  calls: number;
  tris: number;
  rebuildCount: number;
  contextLost: boolean;
}

interface DioramaFxHandle {
  triggerSparkleRush?: (intensity?: number) => void;
  setWonderOrigin?: (x: number, y: number) => void;
  triggerAccentGlow?: (
    x: number,
    y: number,
    z?: number,
    colorHex?: number,
    radius?: number,
    duration?: number,
  ) => void;
}

interface ParticlesFxHandle {
  emitWonderPetalBurst?: (x: number, y: number, z: number, count?: number) => void;
  emitWaterfallMist?: (x: number, y: number, z: number, width?: number, count?: number) => void;
  prewarmWaterfallMist?: (anchors: readonly WaterGapAnchor[]) => void;
  handleContextRestored?: () => void;
}

interface PlaytestRuntimeState {
  phase: 'playing' | 'clear';
  hearts: number;
  maxHearts: number;
  lives: number;
  score: number;
  scorePerLife: number;
  nextLifeScore: number;
  elapsedPlaySec: number;
  clearTime: number;
  hitstopTimer: number;
  wonderActive: boolean;
  wonderSeedCollected: boolean;
  damageTaken: number;
  cleared: boolean;
}

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

function dampScalar(current: number, target: number, alpha: number, epsilon: number): number {
  const diff = target - current;
  return Math.abs(diff) <= epsilon ? target : current + diff * alpha;
}

function probeWebGL2Available(): boolean {
  if (typeof document === 'undefined') return false;
  try {
    const probe = document.createElement('canvas');
    const gl = probe.getContext('webgl2');
    if (!gl) return false;
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return true;
  } catch {
    return false;
  }
}

function isTypingElement(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable;
}

/**
 * Interactive 3D Clay Diorama Viewport + Live Playtest Engine for Studio.
 */
const STUDIO_QUALITY_KEY = 'smw.studio.quality.v1';
const VALID_STUDIO_QUALITIES: ReadonlySet<string> = new Set([
  'cinematic',
  'ultra',
  'high',
  'balanced',
]);

function loadStudioQuality(): QualityTier {
  const raw = loadRawStorage(STUDIO_QUALITY_KEY);
  return raw && VALID_STUDIO_QUALITIES.has(raw) ? (raw as QualityTier) : 'high';
}

export class StudioViewport3D {
  private readonly _container: HTMLElement;
  private readonly _audio: AudioManager | null;
  private readonly _callbacks: Viewport3DCallbacks;
  private readonly _canvas: HTMLCanvasElement;

  private _diorama: DioramaSceneHandle | null = null;
  private _composer: DioramaComposerHandle | null = null;
  private _particles: ParticleSystem | null = null;
  private _entities: SandboxEntities | null = null;
  private _player: MangoPlayer | null = null;
  private _cameraRig: CameraRig | null = null;
  private _inputCtrl: InputController | null = null;
  private _world: SandboxWorldHandle | null = null;
  private _physics: PhysicsWorld | null = null;
  private _gltfLoader: ReturnType<typeof createSharedGltfLoader> | null = null;
  private _steamCraftKeys: string[] = [];
  private _texLoader: THREE.TextureLoader | null = null;

  private _quality: QualityTier = loadStudioQuality();
  private _lightingPreset: LightingPreset = 'sunny';
  private _wonderPreview = false;
  private _status: 'loading' | 'ready' | 'error' = 'loading';
  private _isReady = false;
  private _isPlaying = false;
  private _disposed = false;
  private _contextLost = false;
  private _pendingDioramaRestore = false;
  private _restoreToken = 0;
  private _restoreInFlight: Promise<void> | null = null;
  private _persistentSceneRoots = new Set<THREE.Object3D>();

  private _currentLevel: LevelData = createBlankLevel();
  private _builtWorldKey = '';
  private _builtSigs: LevelSyncSignatures | null = null;
  private _queuedLevel: LevelData | null = null;
  private _queuedSigs: LevelSyncSignatures | null = null;
  private _syncTimer: ReturnType<typeof setTimeout> | null = null;
  private _rebuildSeq = 0;
  private _rebuildInFlight: Promise<void> | null = null;
  private _pendingRebuildAfterCurrent: { level: LevelData; seq: number; sigs?: LevelSyncSignatures } | null = null;
  private _rebuildCount = 0;
  private _entityRebuildCount = 0;
  private _rebuildingScene = false;
  private _isSoftwareGl = false;
  private _previewDirty = true;
  private _lastSoftwareRenderMs = 0;

  private _worldWPx = GAME_W * 4;
  private _interiorWaterfallXs: number[] = [];
  private _waterfallAnchors: readonly WaterGapAnchor[] = [];
  private _waterfallMistTimer = 0;
  private _dampedPlayerVx = 0;
  private _dampedPlayerVy = 0;

  // Preview camera state (2D px focus + zoom + preset damping + drag scrub)
  private _previewTargetX = 200;
  private _previewCurrentX = 200;
  private _previewZoom = 1.0;
  private _cameraPreset: CameraPresetId = 'gameplay';
  private _presetCurrentOffsetY = BASE_CAM_OFFSET_Y;
  private _presetCurrentOffsetZ = BASE_CAM_OFFSET_Z;
  private _presetCurrentTargetY = BASE_TARGET_Y;
  private _presetCurrentYawDeg = LIVE_CAM_YAW_DEG;
  private _dragActive = false;
  private _dragPointerId = -1;
  private _dragLastClientX = 0;

  // Direct 3D raycast editing state & persistent reticle (zero extra WebGLPrograms)
  private _directEditEnabled = false;
  private _directEditGridPx = 16;
  private _directDragging = false;
  private _directDragPointerId = -1;
  private _spaceHeld = false;
  private _directHoverHit: DirectEditHit | null = null;
  private _directHoverCursor: string | null = null;
  private _playerDragOriginal: THREE.Vector3 | null = null;
  private _visualDragActive = false;
  private _gizmos: Viewport3DGizmoManager | null = null;
  private _debugOverlay: PhysicsDebugOverlay | null = null;
  private _gpuPerfOverlay: GpuPerfOverlay | null = null;
  private _gpuPerfExplicit = false;
  private _physicsDebugEnabled = false;
  private _playTimeScale: 1 | 0.5 | 0.25 = 1;
  private _playFramePaused = false;
  private _pendingFrameSteps = 0;
  private _debugStepCount = 0;

  // Playtest state, per-stage best clear tracker & ghost capture
  private _activeStageKey = computeStageBestClearKey(this._currentLevel);
  private readonly _bestClearTimes = new Map<string, number>();
  private _playtestStartPos: { x: number; y: number } | null = null;
  private _ghostTrail: GhostPoint[] = [];
  private _lastGhostSampleSec = -1;
  private _lastStatsEmitSec = -1;
  private _playState: PlaytestRuntimeState = {
    phase: 'playing',
    hearts: 3,
    maxHearts: MAX_HEARTS,
    lives: 3,
    score: 0,
    scorePerLife: 1000,
    nextLifeScore: 1000,
    elapsedPlaySec: 0,
    clearTime: 0,
    hitstopTimer: 0,
    wonderActive: false,
    wonderSeedCollected: false,
    damageTaken: 0,
    cleared: false,
  };

  // Loop & size tracking
  private _rafId = 0;
  private _playtestSeq = 0;
  private _lastTs = 0;
  private _elapsed = 0;
  private _accumulator = 0;
  private _viewportW = 0;
  private _viewportH = 0;
  private _resizeObserver: ResizeObserver | null = null;

  private readonly _initPromise: Promise<void>;

  constructor(container: HTMLElement, audio: AudioManager | null, callbacks: Viewport3DCallbacks = {}) {
    this._container = container;
    this._audio = audio;
    this._callbacks = callbacks;

    this._canvas = document.createElement('canvas');
    this._canvas.className = 'studio-viewport3d-canvas';
    this._canvas.tabIndex = 0;
    this._canvas.style.width = '100%';
    this._canvas.style.height = '100%';
    this._canvas.style.display = 'block';
    this._canvas.style.outline = 'none';
    this._canvas.style.touchAction = 'none';
    this._container.appendChild(this._canvas);

    this._bindDomEvents();
    this._initPromise = this._init();
  }

  init(): Promise<void> {
    return this._initPromise;
  }

  whenReady(): Promise<void> {
    return this._initPromise;
  }

  isReady(): boolean {
    return this._isReady;
  }

  isPlaying(): boolean {
    return this._isPlaying;
  }

  isSynced(): boolean {
    if (this._disposed || !this._isReady || this._isContextLost()) return false;
    if (
      this._syncTimer !== null ||
      this._rebuildInFlight !== null ||
      this._pendingRebuildAfterCurrent !== null ||
      this._restoreInFlight !== null ||
      this._rebuildingScene
    ) {
      return false;
    }
    const latest = this._queuedLevel ?? this._currentLevel;
    return this._computeWorldSignature(latest) === this._builtWorldKey;
  }

  async waitSynced(): Promise<void> {
    await this._initPromise;
    if (this._disposed || !this._isReady) return;
    while (!this._disposed && !this._isContextLost()) {
      if (this._restoreInFlight) {
        await this._restoreInFlight;
        continue;
      }
      if (this._syncTimer !== null) {
        clearTimeout(this._syncTimer);
        this._syncTimer = null;
        const latest = this._queuedLevel;
        if (latest && !this._isPlaying && this._computeWorldSignature(latest) !== this._builtWorldKey) {
          this._scheduleRebuild(latest, this._rebuildSeq);
        }
        continue;
      }
      if (this._rebuildInFlight) {
        await this._rebuildInFlight;
        continue;
      }
      if (this._pendingRebuildAfterCurrent) {
        const nextJob = this._pendingRebuildAfterCurrent;
        this._pendingRebuildAfterCurrent = null;
        this._scheduleRebuild(nextJob.level, nextJob.seq);
        continue;
      }
      break;
    }
  }

  private _detectSoftwareGl(renderer: THREE.WebGLRenderer): boolean {
    try {
      const gl = renderer.getContext();
      const ext = gl.getExtension('WEBGL_debug_renderer_info');
      const unmasked = ext ? String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) ?? '') : '';
      const vendor = ext ? String(gl.getParameter(ext.UNMASKED_VENDOR_WEBGL) ?? '') : '';
      const rendererStr = String(gl.getParameter(gl.RENDERER) ?? '');
      return /swiftshader|llvmpipe|softpipe/i.test(`${unmasked} ${vendor} ${rendererStr}`);
    } catch {
      return false;
    }
  }

  private _markPreviewDirty(): void {
    this._previewDirty = true;
  }

  private _setStatus(status: 'loading' | 'ready' | 'error', detail?: string): void {
    this._status = status;
    this._callbacks.onStatusChange?.(status, detail);
  }

  private _isContextLost(): boolean {
    return this._contextLost || Boolean(this._diorama?.isContextLost?.());
  }

  private _ensureRafLoop(): void {
    if (this._disposed || this._isContextLost() || this._rafId !== 0) return;
    this._lastTs = performance.now();
    this._rafId = requestAnimationFrame(this._frame);
  }

  private _bindDomEvents(): void {
    if (typeof ResizeObserver !== 'undefined') {
      this._resizeObserver = new ResizeObserver(() => {
        this.syncSize();
      });
      this._resizeObserver.observe(this._container);
    }
    window.addEventListener('resize', this._onWindowResize);
    window.addEventListener('keydown', this._onWindowKeyDown);
    window.addEventListener('keyup', this._onWindowKeyUp);
    window.addEventListener('blur', this._onWindowBlur);
    if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
      document.addEventListener('visibilitychange', this._onVisibilityChange);
    }
    this._canvas.addEventListener('pointerdown', this._onPointerDown);
    this._canvas.addEventListener('pointerleave', this._onPointerLeave);
    this._canvas.addEventListener('contextmenu', this._onContextMenu);
    window.addEventListener('pointermove', this._onPointerMove);
    window.addEventListener('pointerup', this._onPointerUp);
    window.addEventListener('pointercancel', this._onPointerUp);
    this._canvas.addEventListener('wheel', this._onWheel, { passive: false });
    this._canvas.addEventListener('webglcontextlost', this._onCanvasContextLost, false);
    this._canvas.addEventListener('webglcontextrestored', this._onCanvasContextRestored, false);
  }

  private _unbindDomEvents(): void {
    this._resizeObserver?.disconnect();
    this._resizeObserver = null;
    window.removeEventListener('resize', this._onWindowResize);
    window.removeEventListener('keydown', this._onWindowKeyDown);
    window.removeEventListener('keyup', this._onWindowKeyUp);
    window.removeEventListener('blur', this._onWindowBlur);
    if (typeof document !== 'undefined' && typeof document.removeEventListener === 'function') {
      document.removeEventListener('visibilitychange', this._onVisibilityChange);
    }
    this._canvas.removeEventListener('pointerdown', this._onPointerDown);
    this._canvas.removeEventListener('pointerleave', this._onPointerLeave);
    this._canvas.removeEventListener('contextmenu', this._onContextMenu);
    window.removeEventListener('pointermove', this._onPointerMove);
    window.removeEventListener('pointerup', this._onPointerUp);
    window.removeEventListener('pointercancel', this._onPointerUp);
    this._canvas.removeEventListener('wheel', this._onWheel);
    this._canvas.removeEventListener('webglcontextlost', this._onCanvasContextLost, false);
    this._canvas.removeEventListener('webglcontextrestored', this._onCanvasContextRestored, false);
  }

  private readonly _onCanvasContextLost = (e: Event): void => {
    if (typeof e.preventDefault === 'function') {
      e.preventDefault();
    }
    this._handleContextLost();
  };

  private readonly _onCanvasContextRestored = (): void => {
    if (this._disposed) return;
    if (!this._diorama) {
      this._contextLost = false;
      return;
    }
    this._pendingDioramaRestore = true;
    queueMicrotask(() => {
      if (this._pendingDioramaRestore && !this._disposed) {
        this._pendingDioramaRestore = false;
        void this._handleContextRestored();
      }
    });
  };

  private readonly _onWindowResize = (): void => {
    this.syncSize();
  };

  private _updateCanvasCursor(): void {
    if (this._isPlaying || this._isContextLost()) {
      this._canvas.style.cursor = 'default';
      return;
    }
    if (this._dragActive) {
      this._canvas.style.cursor = 'grabbing';
      return;
    }
    if (this._directEditEnabled && !this._spaceHeld && this._directHoverCursor) {
      this._canvas.style.cursor = this._directHoverCursor;
      return;
    }
    this._canvas.style.cursor = this._directEditEnabled && !this._spaceHeld ? 'crosshair' : 'grab';
  }

  private _raycastFromClient(clientX: number, clientY: number, altKey = false): DirectEditHit | null {
    const cam = this._diorama?.camera;
    if (!cam) return null;
    const rect = this._canvas.getBoundingClientRect();
    if (rect.width < 16 || rect.height < 16) return null;
    const ndcX = ((clientX - rect.left) / rect.width) * 2 - 1;
    const ndcY = -((clientY - rect.top) / rect.height) * 2 + 1;
    const grid = altKey ? 0 : this._directEditGridPx;
    return raycastGameplayPlane(ndcX, ndcY, cam, this._worldWPx, grid);
  }

  private _updateReticleVisual(
    hit: DirectEditHit | null,
    entityHit = false,
    hideReticle = false,
  ): void {
    this._directHoverHit = hit;
    if (!this._gizmos) return;
    if (!hit || hideReticle || !this._directEditEnabled || this._isPlaying) {
      this._gizmos.hideReticle();
      this._markPreviewDirty();
      return;
    }
    this._gizmos.setReticle(hit, entityHit);
    this._markPreviewDirty();
  }

  setSelectionGizmo(
    boundsPx: Rect2D | null,
    handles: readonly HandleDescriptor[] = [],
    hoveredHandle: HandleKind | null = null,
    signalArcs: readonly SignalArc3DDescriptor[] = [],
  ): void {
    if (!this._gizmos) return;
    if (!this._directEditEnabled || this._isPlaying || !boundsPx) {
      this._gizmos.setSelectionBox(null);
      this._gizmos.setHandles([], null);
      this._gizmos.setSignalArcs([]);
    } else {
      this._gizmos.setSelectionBox(boundsPx);
      this._gizmos.setHandles(handles, hoveredHandle);
      this._gizmos.setSignalArcs(signalArcs);
    }
    this._markPreviewDirty();
  }

  setDeathPins(points: ReadonlyArray<{ x: number; y: number }>): void {
    this._gizmos?.setDeathPins(points);
    this._markPreviewDirty();
  }

  setGhostTrails(
    latest: readonly GhostPoint[],
    bestClear: readonly GhostPoint[],
    visible: boolean,
  ): void {
    this._gizmos?.setGhostTrails(latest, bestClear, visible);
    this._markPreviewDirty();
  }

  setJumpEnvelopeArcs(arcs: readonly JumpArc3DDescriptor[], visible: boolean): void {
    this._gizmos?.setJumpEnvelopeArcs(arcs, visible && this._directEditEnabled && !this._isPlaying);
    this._markPreviewDirty();
  }

  setPhysicsDebugEnabled(enabled: boolean): void {
    this._physicsDebugEnabled = Boolean(enabled);
    if (this._physicsDebugEnabled && !this._debugOverlay) {
      this._debugOverlay = new PhysicsDebugOverlay(this._container);
    }
    this._debugOverlay?.setEnabled(this._physicsDebugEnabled && this._isPlaying);
    this._syncGpuPerfOverlayVisibility();
    if (!this._physicsDebugEnabled) {
      this._playFramePaused = false;
      this._pendingFrameSteps = 0;
    }
    this._markPreviewDirty();
  }

  private _syncGpuPerfOverlayVisibility(): void {
    const show = this._gpuPerfExplicit || (this._physicsDebugEnabled && this._isPlaying);
    if (show && !this._gpuPerfOverlay) {
      this._gpuPerfOverlay = new GpuPerfOverlay(this._container, { topPx: 54, leftPx: 10 });
    }
    this._gpuPerfOverlay?.setVisible(show);
  }

  toggleGpuPerfOverlay(): boolean {
    this._gpuPerfExplicit = !this._gpuPerfExplicit;
    this._syncGpuPerfOverlayVisibility();
    if (this._gpuPerfOverlay?.isVisible() && this._composer?.getTelemetry) {
      this._gpuPerfOverlay.update(this._composer.getTelemetry());
    }
    return this._gpuPerfExplicit;
  }

  getGpuTelemetry(): GpuFrameTelemetry | null {
    return this._composer?.getTelemetry?.() ?? null;
  }

  isPhysicsDebugEnabled(): boolean {
    return this._physicsDebugEnabled;
  }

  setPlayTimeScale(scale: 1 | 0.5 | 0.25): void {
    this._playTimeScale = scale;
  }

  getPlayTimeScale(): 1 | 0.5 | 0.25 {
    return this._playTimeScale;
  }

  setPlayFramePaused(paused: boolean): void {
    this._playFramePaused = Boolean(paused);
  }

  isPlayFramePaused(): boolean {
    return this._playFramePaused;
  }

  stepPlaySingleFrame(): boolean {
    if (!this._isPlaying) return false;
    this._playFramePaused = true;
    this._pendingFrameSteps += 1;
    return true;
  }

  stopPlaytestAtCurrentPos(): { ghost: GhostPoint[]; lastPos: { x: number; y: number } | null } {
    const lastPos = this._player
      ? { x: Math.round(this._player.getCenterX()), y: Math.round(this._player.getFeetY()) }
      : null;
    const ghost = this.stopPlaytest();
    if (lastPos) {
      const clampedX = clamp(lastPos.x, 0, Math.max(GAME_W, this._worldWPx));
      this._previewCurrentX = clampedX;
      this._previewTargetX = clampedX;
      this._snapPresetToTarget();
      this._applyPreviewCameraPose();
      this._markPreviewDirty();
    }
    return { ghost, lastPos };
  }

  setBrushGhostGizmo(boundsPx: Rect2D | null, accentHex = 0xffd166): void {
    if (!this._gizmos) return;
    if (!this._directEditEnabled || this._isPlaying || !boundsPx) {
      this._gizmos.setBrushGhost(null);
    } else {
      this._gizmos.setBrushGhost(boundsPx, accentHex);
    }
    this._markPreviewDirty();
  }

  /** Zero-latency 60fps mesh translation during 3D Direct Edit drag (skips terrain/entity rebuild). */
  setDragVisualOffset(
    refs: readonly EntityRef[],
    dxPx: number,
    dyPx: number,
    baseBoundsPx: Rect2D | null,
  ): void {
    this._visualDragActive = true;
    const dx3 = dxPx / TILE_SIZE;
    const dy3 = -dyPx / TILE_SIZE;
    if (this._entities) {
      for (let i = 0; i < refs.length; i++) {
        const ref = refs[i];
        if (ref.kind === 'player_start' && this._player?.root) {
          if (!this._playerDragOriginal) {
            this._playerDragOriginal = this._player.root.position.clone();
          }
          this._player.root.position.set(
            this._playerDragOriginal.x + dx3,
            this._playerDragOriginal.y + dy3,
            this._playerDragOriginal.z,
          );
          continue;
        }
        this._entities.setEntityVisualOffset(ref.kind, ref.index, dx3, dy3);
      }
      this._entities.flushVisualDragCoins();
    }
    if (baseBoundsPx && this._gizmos) {
      this._gizmos.setSelectionBox(baseBoundsPx, { dx: dxPx, dy: dyPx });
    }
    this._markPreviewDirty();
  }

  clearDragVisualOffset(): void {
    this._visualDragActive = false;
    this._entities?.clearEntityVisualOffsets?.();
    if (this._playerDragOriginal && this._player?.root) {
      this._player.root.position.copy(this._playerDragOriginal);
    }
    this._playerDragOriginal = null;
    this._markPreviewDirty();
  }

  getGizmoState(): { hasSelectionBox: boolean; handleCount: number; hasBrushGhost: boolean; visualDragActive: boolean } {
    const base = this._gizmos?.getStateSnapshot() ?? {
      hasSelectionBox: false,
      handleCount: 0,
      hasBrushGhost: false,
    };
    return {
      ...base,
      visualDragActive: this._visualDragActive,
    };
  }

  setDirectEditEnabled(enabled: boolean): void {
    const next = Boolean(enabled);
    if (this._directEditEnabled === next) return;
    this._directEditEnabled = next;
    if (!next) {
      this._directDragging = false;
      this._directDragPointerId = -1;
      this._directHoverCursor = null;
      this.clearDragVisualOffset();
      this._gizmos?.setSelectionBox(null);
      this._gizmos?.setHandles([], null);
      this._gizmos?.setBrushGhost(null);
      this._gizmos?.setSignalArcs([]);
      this._updateReticleVisual(null);
    }
    this._updateCanvasCursor();
    this._markPreviewDirty();
  }

  isDirectEditEnabled(): boolean {
    return this._directEditEnabled;
  }

  setDirectEditGridSize(gridPx: number): void {
    this._directEditGridPx = Number.isFinite(gridPx) && gridPx > 0 ? gridPx : 0;
  }

  getDirectEditHover(): { x: number; y: number; rawX: number; rawY: number } | null {
    return this._directHoverHit
      ? {
          x: this._directHoverHit.x,
          y: this._directHoverHit.y,
          rawX: this._directHoverHit.rawX,
          rawY: this._directHoverHit.rawY,
        }
      : null;
  }

  private readonly _onContextMenu = (e: MouseEvent): void => {
    if (!this._directEditEnabled || this._isPlaying || this._disposed) return;
    e.preventDefault();
  };

  private readonly _onPointerLeave = (): void => {
    if (!this._directDragging) {
      this._directHoverCursor = null;
      this._gizmos?.setBrushGhost(null);
      this._updateReticleVisual(null);
      this._updateCanvasCursor();
    }
  };

  private readonly _onPointerDown = (e: PointerEvent): void => {
    if (this._disposed) return;
    this._canvas.focus({ preventScroll: true });
    if (this._isPlaying) return;

    const wantPan = !this._directEditEnabled || e.button === 1 || (this._spaceHeld && e.button === 0);
    if (wantPan && (e.button === 0 || e.button === 1)) {
      if (e.button === 1) e.preventDefault();
      this._dragActive = true;
      this._dragPointerId = e.pointerId;
      this._dragLastClientX = e.clientX;
      this._updateCanvasCursor();
      try {
        this._canvas.setPointerCapture(e.pointerId);
      } catch {
        // ignore synthetic events
      }
      return;
    }

    if (this._directEditEnabled && e.button === 2) {
      const hit = this._raycastFromClient(e.clientX, e.clientY, e.altKey);
      if (hit) {
        this._updateReticleVisual(hit, false);
        this._callbacks.onDirectEditEraseAt?.(hit);
      }
      return;
    }

    if (this._directEditEnabled && e.button === 0) {
      const hit = this._raycastFromClient(e.clientX, e.clientY, e.altKey);
      if (hit) {
        const hoverRes = this._callbacks.onDirectEditHover?.(hit) || undefined;
        this._directHoverCursor = hoverRes?.cursor ?? null;
        this._updateReticleVisual(hit, Boolean(hoverRes?.hit), Boolean(hoverRes?.hideReticle));
        this._updateCanvasCursor();
        const handled = this._callbacks.onDirectEditDown?.(hit, e.shiftKey, e.altKey) ?? false;
        if (handled) {
          this._directDragging = true;
          this._directDragPointerId = e.pointerId;
          try {
            this._canvas.setPointerCapture(e.pointerId);
          } catch {
            // ignore synthetic events
          }
        }
      }
    }
  };

  private readonly _onPointerMove = (e: PointerEvent): void => {
    if (this._isPlaying || this._disposed) return;
    if (this._dragActive && e.pointerId === this._dragPointerId) {
      const dx = e.clientX - this._dragLastClientX;
      this._dragLastClientX = e.clientX;
      const pxPerScreenPx = (GAME_W / Math.max(320, this._viewportW || 640)) / this._previewZoom;
      const nextX = clamp(this._previewTargetX - dx * pxPerScreenPx * 1.15, 0, Math.max(GAME_W, this._worldWPx));
      this._previewTargetX = nextX;
      this._markPreviewDirty();
      this._callbacks.onPreviewCameraChange?.(nextX);
      return;
    }
    if (this._directEditEnabled) {
      const rect = this._canvas.getBoundingClientRect();
      const inside =
        this._directDragging ||
        (e.clientX >= rect.left &&
          e.clientX <= rect.right &&
          e.clientY >= rect.top &&
          e.clientY <= rect.bottom);
      if (!inside) {
        this._directHoverCursor = null;
        this._gizmos?.setBrushGhost(null);
        this._updateReticleVisual(null);
        this._updateCanvasCursor();
        return;
      }
      const hit = this._raycastFromClient(e.clientX, e.clientY, e.altKey);
      if (!hit) {
        this._directHoverCursor = null;
        this._gizmos?.setBrushGhost(null);
        this._updateReticleVisual(null);
        this._updateCanvasCursor();
        return;
      }
      const hoverRes = this._callbacks.onDirectEditHover?.(hit) || undefined;
      this._directHoverCursor = hoverRes?.cursor ?? null;
      this._updateReticleVisual(hit, Boolean(hoverRes?.hit), Boolean(hoverRes?.hideReticle));
      this._updateCanvasCursor();
      if (this._directDragging && e.pointerId === this._directDragPointerId) {
        this._callbacks.onDirectEditDrag?.(hit, e.shiftKey, e.altKey);
      }
    }
  };

  private readonly _onPointerUp = (e: PointerEvent): void => {
    if (this._directDragging && e.pointerId === this._directDragPointerId) {
      this._directDragging = false;
      this._directDragPointerId = -1;
      this._callbacks.onDirectEditUp?.();
      try {
        if (this._canvas.hasPointerCapture(e.pointerId)) {
          this._canvas.releasePointerCapture(e.pointerId);
        }
      } catch {
        // ignore
      }
    }
    if (!this._dragActive || e.pointerId !== this._dragPointerId) return;
    this._dragActive = false;
    this._dragPointerId = -1;
    this._updateCanvasCursor();
    try {
      if (this._canvas.hasPointerCapture(e.pointerId)) {
        this._canvas.releasePointerCapture(e.pointerId);
      }
    } catch {
      // ignore
    }
  };

  private readonly _onWheel = (e: WheelEvent): void => {
    if (this._disposed || this._isPlaying) return;
    e.preventDefault();
    const horiz = Math.abs(e.deltaX) > Math.abs(e.deltaY) || e.shiftKey;
    if (horiz) {
      const rawDelta = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY;
      const nextX = clamp(
        this._previewTargetX + rawDelta * (0.45 / this._previewZoom),
        0,
        Math.max(GAME_W, this._worldWPx),
      );
      this._previewTargetX = nextX;
      this._markPreviewDirty();
      this._callbacks.onPreviewCameraChange?.(nextX);
    } else {
      const factor = e.deltaY < 0 ? 1.08 : 1 / 1.08;
      this._previewZoom = clamp(this._previewZoom * factor, 0.62, 1.65);
      this._markPreviewDirty();
    }
  };

  private readonly _onWindowKeyDown = (e: KeyboardEvent): void => {
    if (this._disposed || isTypingElement(e.target)) return;
    if (!this._isPlaying && e.code === 'Space' && !e.repeat) {
      this._spaceHeld = true;
      this._updateCanvasCursor();
      return;
    }
    if (!this._isPlaying) return;
    if (e.code === 'KeyR' && !e.repeat && !e.ctrlKey && !e.metaKey) {
      e.preventDefault();
      this._retryPlaytest();
    }
  };

  private readonly _onWindowBlur = (): void => {
    this._spaceHeld = false;
    this._directDragging = false;
    this._directDragPointerId = -1;
    this._directHoverCursor = null;
    this.clearDragVisualOffset();
    this._updateCanvasCursor();
  };

  private readonly _onVisibilityChange = (): void => {
    if (this._disposed) return;
    if (document.hidden) {
      if (this._rafId) {
        cancelAnimationFrame(this._rafId);
        this._rafId = 0;
      }
    } else {
      this._ensureRafLoop();
    }
  };

  private readonly _onWindowKeyUp = (e: KeyboardEvent): void => {
    if (e.code === 'Space' && this._spaceHeld) {
      this._spaceHeld = false;
      this._updateCanvasCursor();
    }
  };

  private async _init(): Promise<void> {
    this._setStatus('loading', 'Initializing 3D clay diorama...');
    if (!probeWebGL2Available()) {
      this._setStatus('error', 'WebGL2 unavailable in this browser context.');
      return;
    }

    try {
      const initLevel = structuredClone(this._queuedLevel ?? this._currentLevel);
      this._lightingPreset = initLevel.defaultLighting ?? this._lightingPreset ?? 'sunny';
      this._currentLevel = initLevel;
      this._activeStageKey = computeStageBestClearKey(initLevel);
      this._worldWPx = worldWidthPx(initLevel);
      this._previewTargetX = clamp(effectiveSpawn(initLevel).x + 96, 160, Math.max(GAME_W, this._worldWPx));
      this._previewCurrentX = this._previewTargetX;
      this._snapPresetToTarget();

      const diorama = createDioramaScene(this._canvas, {
        isShotMode: false,
        quality: this._quality,
        preset: this._lightingPreset,
        onContextLost: () => {
          this._handleContextLost();
        },
        onContextRestored: () => {
          this._pendingDioramaRestore = false;
          void this._handleContextRestored();
        },
      });
      this._diorama = diorama;
      this._isSoftwareGl = this._detectSoftwareGl(diorama.renderer);
      diorama.renderer.debug.checkShaderErrors = Boolean(import.meta.env.DEV);

      const { renderer, scene, camera } = diorama;
      if (isSteamHdEnabled()) {
        await initSharedKtx2Loader(renderer);
        const cmUrls = resolveSteamCraftMaps();
        const [clayRes, feltRes, thickRes] = await Promise.all([
          cmUrls.clayDetailNormal
            ? sharedAssetVault.acquireKtx2Texture(cmUrls.clayDetailNormal)
            : Promise.resolve({ key: '', texture: null }),
          cmUrls.feltDetailNormal
            ? sharedAssetVault.acquireKtx2Texture(cmUrls.feltDetailNormal)
            : Promise.resolve({ key: '', texture: null }),
          cmUrls.thicknessSss
            ? sharedAssetVault.acquireKtx2Texture(cmUrls.thicknessSss)
            : Promise.resolve({ key: '', texture: null }),
        ]);
        this._steamCraftKeys = [clayRes.key, feltRes.key, thickRes.key].filter(Boolean);
        if (clayRes.texture || feltRes.texture || thickRes.texture) {
          setSteamCraftMaps({
            clayDetailNormal: clayRes.texture,
            feltDetailNormal: feltRes.texture,
            thicknessSss: thickRes.texture,
          });
        }
      }
      const composer = createDioramaComposer(renderer, scene, camera, {
        quality: this._quality,
      });
      this._composer = composer;
      composer.setEffectToggles?.({
        gtao: this._quality === 'ultra' || this._quality === 'cinematic',
        dof: true,
        bloom: this._quality !== 'balanced',
      });

      const particles = new ParticleSystem(scene);
      this._particles = particles;

      const loadingManager = new THREE.LoadingManager();
      const gltfLoader = createSharedGltfLoader(loadingManager);
      const texLoader = new THREE.TextureLoader(loadingManager);
      this._gltfLoader = gltfLoader;
      this._texLoader = texLoader;

      const cameraRig = new CameraRig({
        camera,
        worldWidthPx: this._worldWPx,
        goalStarPos: initLevel.last_star ?? null,
        focusZ: ACTOR_Z,
        lookaheadOverrides: initLevel.physics,
        updateShadowFocus: (x, y) => diorama.updateShadowFocus(x, y),
        setFocusDistance: (dist) => composer.setFocusDistance(dist),
      });
      this._cameraRig = cameraRig;

      const inputCtrl = new InputController({
        isPaused: () => !this._isPlaying || this._disposed,
        onGameplayActivity: () => {
          this._audio?.unlock?.();
        },
        bindings: loadControlBindings(),
      });
      this._inputCtrl = inputCtrl;

      const entities = this._createEntities(scene, particles);
      this._entities = entities;

      const player = this._createPlayer(scene, particles);
      this._player = player;

      // Lightweight persistent 3D Direct Edit gizmo manager (shares MeshBasicMaterial, 0 extra shader programs)
      this._gizmos = new Viewport3DGizmoManager(scene);

      this._capturePersistentSceneRoots();
      this._setStatus('loading', 'Preloading sculpted 3D clay cast...');

      // Load only the initial level's entity GLBs + Mango GLB; new entity drops lazy-load on first use!
      await Promise.all([
        entities.ensureAssetsForLevel(gltfLoader, texLoader, initLevel),
        player.loadModel(gltfLoader),
      ]);

      if (this._disposed) {
        this._cleanupInstances();
        return;
      }

      // Use any fresher queued level that arrived while preloading
      const buildSource = structuredClone(this._queuedLevel ?? initLevel);
      this._queuedLevel = null;
      this._queuedSigs = null;
      if (this._syncTimer !== null) {
        clearTimeout(this._syncTimer);
        this._syncTimer = null;
      }

      if (this._isContextLost()) {
        this._currentLevel = buildSource;
        return;
      }

      await this._buildWorldAndEntities(buildSource);
      if (this._disposed) {
        this._cleanupInstances();
        return;
      }
      if (this._isContextLost()) {
        return;
      }

      this.syncSize(true);
      await this._warmUpShaders();
      if (this._disposed) {
        this._cleanupInstances();
        return;
      }
      if (this._isContextLost()) {
        return;
      }

      this._isReady = true;
      this._updateCanvasCursor();
      this._setStatus('ready');
      this._callbacks.onReady?.();

      if (this._queuedLevel && !this._isPlaying && !this._isContextLost()) {
        const queuedSigs = this._queuedSigs ?? computeLevelSyncSignatures(this._queuedLevel);
        if (this._formatWorldKey(queuedSigs) !== this._builtWorldKey) {
          this._scheduleRebuild(this._queuedLevel, ++this._rebuildSeq, queuedSigs);
        } else {
          this._queuedLevel = null;
          this._queuedSigs = null;
        }
      }

      this._ensureRafLoop();
    } catch (err) {
      if (!this._disposed) {
        const msg = err instanceof Error ? err.message : String(err || 'Failed to initialize 3D Viewport');
        console.error('[StudioViewport3D] init failed:', err);
        this._cleanupInstances();
        this._setStatus('error', msg);
      }
    }
  }

  private _createEntities(scene: THREE.Scene, particles: ParticleSystem): SandboxEntities {
    const dioramaFx = this._diorama as unknown as DioramaFxHandle | null;
    const entities = new SandboxEntities(scene, {
      physics: null,
      particles,
      audio: this._audio,
      callbacks: {
        onCoinCollected: (amount: number) => {
          if (!this._isPlaying) return;
          this._playState.score += amount;
          if (this._playState.score >= this._playState.nextLifeScore) {
            this._playState.lives += 1;
            this._playState.nextLifeScore += this._playState.scorePerLife;
            this._audio?.playExtraLife?.();
          }
          this._emitPlaytestStats(true);
        },
        onEnemyStomped: (combo: number, points: number) => {
          if (!this._isPlaying) return;
          this._playState.score += points;
          this._playState.hitstopTimer = Math.max(
            this._playState.hitstopTimer,
            Math.min(0.052, 0.034 + combo * 0.004),
          );
          this._cameraRig?.addImpulse(
            {
              punchZ: 0.18,
              dipVel: -(0.36 + Math.min(0.18, combo * 0.05)),
              fovPunch: 0.32 + Math.min(0.35, combo * 0.08),
              shake: 0.045,
            },
            false,
          );
          if (combo >= 2) {
            dioramaFx?.triggerSparkleRush?.(Math.min(1.0, 0.45 + combo * 0.15));
          }
        },
        onCheckpointReached: () => {
          if (!this._isPlaying) return;
          this._cameraRig?.addImpulse({ dipVel: 0.16, fovPunch: 0.24 }, false);
          dioramaFx?.triggerSparkleRush?.(0.65);
          this._callbacks.onToast?.('Checkpoint Reached!', 'ok');
        },
        onHealthStarCollected: (_pos?: unknown, wasFullHealth?: boolean) => {
          if (!this._isPlaying) return;
          if (wasFullHealth || this._playState.hearts >= this._playState.maxHearts) {
            this._playState.score += 300;
          } else {
            this._playState.hearts = Math.min(this._playState.maxHearts, this._playState.hearts + 1);
          }
          this._emitPlaytestStats(true);
        },
        onWonderCoinCollected: (_id: number, collected: number, total: number) => {
          if (!this._isPlaying) return;
          this._playState.score += 500;
          this._playState.hitstopTimer = Math.max(this._playState.hitstopTimer, 0.03);
          this._cameraRig?.addImpulse({ punchZ: 0.16, dipVel: 0.2, fovPunch: 0.42 }, false);
          this._audio?.playWhimsyCoin?.(collected, total);
          dioramaFx?.triggerSparkleRush?.(0.55);
          this._callbacks.onToast?.(`Whimsy Coin ${collected}/${total}!`, 'ok');
          this._emitPlaytestStats(true);
        },
        onWonderBudTriggered: (reward: 'coins' | 'bounce' | 'sparkle') => {
          if (!this._isPlaying || !this._player) return;
          if (reward === 'coins') {
            this._playState.score += 500;
            this._playState.hitstopTimer = Math.max(this._playState.hitstopTimer, 0.024);
          } else if (reward === 'sparkle') {
            this._playState.score += 300;
            this._playState.hitstopTimer = Math.max(this._playState.hitstopTimer, 0.024);
          } else {
            this._playState.hitstopTimer = Math.max(this._playState.hitstopTimer, 0.032);
            this._cameraRig?.addImpulse({ punchZ: 0.3, dipVel: 0.46, fovPunch: 0.48 }, false);
          }
          const budC3 = this._player.getCenter3D();
          dioramaFx?.triggerAccentGlow?.(budC3.x, budC3.y, ACTOR_Z, 0xffe066, 2.8, 0.55);
          dioramaFx?.triggerSparkleRush?.(0.45);
          this._emitPlaytestStats(true);
        },
        onWonderFlowerCollected: () => {
          if (!this._isPlaying || !this._player) return;
          this._playState.wonderActive = true;
          this._playState.hitstopTimer = Math.max(this._playState.hitstopTimer, 0.052);
          this._cameraRig?.addImpulse({ punchZ: 0.32, dipVel: 0.26, fovPunch: 1.15, shake: 0.08 }, false);
          const wf3 = this._player.getCenter3D();
          dioramaFx?.setWonderOrigin?.(wf3.x, wf3.y);
          dioramaFx?.triggerAccentGlow?.(wf3.x, wf3.y, 0, 0x48f0ff, 4.2, 0.9);
          this._diorama?.setWonderMode(true, 1);
          dioramaFx?.triggerSparkleRush?.(0.85);
          this._audio?.setWonderTempo?.(true);
          this._emitPlaytestStats(true);
        },
        onWonderSeedCollected: () => {
          if (!this._isPlaying || !this._player) return;
          this._playState.wonderActive = false;
          this._playState.wonderSeedCollected = true;
          this._playState.score += 1000;
          this._playState.hitstopTimer = Math.max(this._playState.hitstopTimer, 0.046);
          const ws3 = this._player.getCenter3D();
          dioramaFx?.triggerAccentGlow?.(ws3.x, ws3.y, 0, 0xffe478, 4.0, 0.85);
          this._diorama?.setWonderMode(false, 0);
          dioramaFx?.triggerSparkleRush?.(1.0);
          this._audio?.setWonderTempo?.(false);
          this._emitPlaytestStats(true);
        },
        canCollectLastStar: () => {
          if (!this._entities) return { allowed: true, condition: 'reach_goal' };
          return evaluateClearCondition(this._currentLevel, {
            keysCollected: this._entities.getKeysCollected(),
            totalKeys: this._entities.getTotalKeys(),
            wonderCoinsCollected: this._entities.getCollectedWonderCoinsCount(),
            totalWonderCoins: this._entities.getTotalWonderCoins(),
            damageTaken: this._playState.damageTaken,
            elapsedSec: this._playState.elapsedPlaySec,
            enemiesRemaining: this._entities.getActiveEnemiesRemaining(),
          });
        },
        onGoalLockedHint: (reason: string) => {
          this._callbacks.onToast?.(reason, 'warn');
        },
        onSensorMoodChange: (mood: { lightingPreset?: LightingPreset; cameraZoom?: number }) => {
          if (!this._isPlaying) return;
          if (mood.lightingPreset) {
            this._diorama?.setLightingPreset(mood.lightingPreset);
          }
          if (typeof mood.cameraZoom === 'number' && Number.isFinite(mood.cameraZoom)) {
            this._cameraRig?.setZoneZoom(mood.cameraZoom);
          }
        },
        onLastStarCollected: () => {
          if (!this._isPlaying || !this._player || !this._entities) return;
          if (this._playState.phase === 'clear') return;
          this._playState.phase = 'clear';
          this._playState.cleared = true;
          this._playState.clearTime = 0;
          this._playState.hitstopTimer = Math.max(this._playState.hitstopTimer, 0.06);
          this._recordGhostSample(true);
          const goal3 = this._player.getCenter3D();
          dioramaFx?.triggerAccentGlow?.(goal3.x, goal3.y + 0.3, 0, 0xffe26a, 4.6, 1.1);
          dioramaFx?.triggerSparkleRush?.(1.0);
          this._audio?.setSawProximity?.(0, 0);
          this._audio?.setWaterfallProximity?.(0, 0);
          this._audio?.playWin?.();
          this._player.startVictoryCelebration();
          const prevBest = this.getBestClearTimeSec();
          this._recordBestClearTime(this._playState.elapsedPlaySec);
          if (prevBest === null || this._playState.elapsedPlaySec < prevBest) {
            this._callbacks.onNewBestClearGhost?.(
              this._ghostTrail.map((pt) => ({ ...pt })),
              this._playState.elapsedPlaySec,
            );
          }
          this._emitPlaytestStats(true);
          this._callbacks.onStageCleared?.(
            this._playState.elapsedPlaySec,
            this._entities.getCollectedCoinsCount(),
            this._entities.getTotalCoins(),
          );
        },
        onPlayerDamaged: (srcCx: number) => {
          if (!this._isPlaying || !this._player) return;
          if (
            this._playState.phase !== 'playing' ||
            this._player.hurtTimer > 0 ||
            this._player.isDrowning
          ) {
            return;
          }
          this._playState.hearts = Math.max(0, this._playState.hearts - 1);
          this._playState.damageTaken += 1;
          this._playState.hitstopTimer = Math.max(this._playState.hitstopTimer, 0.055);
          this._player.applyKnockbackAndHurt(srcCx, true);
          this._cameraRig?.setShake(0.24, false);
          this._emitPlaytestStats(true);
          if (this._playState.hearts <= 0) {
            this._callbacks.onPlayerDeath?.(
              Math.round(this._player.getCenterX()),
              Math.round(this._player.getFeetY()),
              'damage',
              this._playState.elapsedPlaySec,
            );
            this._respawnOrRetryInPlaytest();
          }
        },
      },
    });
    return entities;
  }

  private _createPlayer(scene: THREE.Scene, particles: ParticleSystem): MangoPlayer {
    const dioramaFx = this._diorama as unknown as DioramaFxHandle | null;
    return new MangoPlayer(scene, {
      physics: null,
      particles,
      audio: this._audio,
      callbacks: {
        onLand: (strength: number) => {
          if (!this._isPlaying) return;
          this._cameraRig?.addImpulse({ dipVel: -0.72 * strength }, false);
        },
        onGroundPound: (feet, impactCx, impactCy, shockRadiusPx) => {
          if (!this._isPlaying || !this._player || !this._entities) return;
          this._playState.hitstopTimer = Math.max(this._playState.hitstopTimer, 0.045);
          this._cameraRig?.addImpulse({ dipVel: -1.12, fovPunch: 1.05, shake: 0.16 }, false);
          const pFeet = this._player.getFeet3D();
          const gx = typeof feet?.x === 'number' ? feet.x : pFeet.x;
          const gy = typeof feet?.y === 'number' ? feet.y : pFeet.y;
          const gz = typeof feet?.z === 'number' ? feet.z : pFeet.z;
          dioramaFx?.triggerAccentGlow?.(gx, gy + 0.2, gz, 0xffe066, 3.2, 0.55);
          this._world?.triggerFoliageImpulse?.(gx, gy, gz, 1.0);

          const cx = typeof impactCx === 'number' ? impactCx : (feet?.cx ?? this._player.getCenterX());
          const cy = typeof impactCy === 'number' ? impactCy : (feet?.cy ?? this._player.getFeetY());
          const radius = typeof shockRadiusPx === 'number' ? shockRadiusPx : (feet?.shockRadiusPx ?? 76);
          if (radius > 0) {
            const popped = this._entities?.handleGroundPoundShockwave?.(cx, cy, radius) ?? 0;
            if (popped > 0) {
              this._playState.score += popped * 500;
              this._emitPlaytestStats(true);
            }
          }
        },
        onBounce: (padIndex: number, tier: string) => {
          if (!this._isPlaying) return;
          this._entities?.triggerBouncepad(padIndex);
          const isHigh = tier === 'high';
          const isMed = tier === 'medium';
          this._playState.hitstopTimer = Math.max(
            this._playState.hitstopTimer,
            isHigh ? 0.036 : isMed ? 0.028 : 0.02,
          );
          this._cameraRig?.addImpulse(
            {
              punchZ: isHigh ? 0.44 : isMed ? 0.3 : 0.18,
              dipVel: isHigh ? 0.66 : isMed ? 0.5 : 0.36,
              fovPunch: isHigh ? 0.95 : isMed ? 0.52 : 0.24,
            },
            false,
          );
        },
        onSplashStart: () => {
          if (!this._isPlaying) return;
          this._cameraRig?.setShake(0.18, false);
          this._audio?.playHurt?.();
        },
        onLavaSear: () => {
          if (!this._isPlaying || this._playState.phase !== 'playing') return false;
          this._playState.damageTaken += 1;
          this._cameraRig?.setShake(0.28, false);
          this._playState.hearts = Math.max(0, this._playState.hearts - 1);
          this._emitPlaytestStats(true);
          return this._playState.hearts <= 0;
        },
        onFellInGap: () => {
          if (!this._isPlaying || this._playState.phase !== 'playing') return;
          if (this._player) {
            this._callbacks.onPlayerDeath?.(
              Math.round(this._player.getCenterX()),
              Math.round(this._player.getFeetY()),
              'gap',
              this._playState.elapsedPlaySec,
            );
          }
          this._respawnOrRetryInPlaytest();
        },
      },
    });
  }

  private _disablePointLights(): void {
    const scene = this._diorama?.scene;
    if (!scene) return;
    scene.traverse((obj) => {
      if ((obj as THREE.PointLight).isPointLight) {
        obj.visible = false;
      }
    });
  }

  private _prewarmMist(): void {
    if (!this._particles || this._waterfallAnchors.length === 0) return;
    (this._particles as unknown as ParticlesFxHandle).prewarmWaterfallMist?.(this._waterfallAnchors);
  }

  private _capturePersistentSceneRoots(): void {
    const scene = this._diorama?.scene;
    if (!scene) return;
    this._persistentSceneRoots.clear();
    for (let i = 0; i < scene.children.length; i++) {
      this._persistentSceneRoots.add(scene.children[i]);
    }
  }

  private _collectMaterialTextures(
    mat: THREE.Material | null | undefined,
    out: Set<THREE.Texture>,
  ): void {
    if (!mat) return;
    const rec = mat as unknown as Record<string, unknown>;
    const slots = [
      'map',
      'normalMap',
      'roughnessMap',
      'metalnessMap',
      'emissiveMap',
      'aoMap',
      'alphaMap',
      'bumpMap',
      'specularMap',
      'gradientMap',
      'lightMap',
    ];
    for (let i = 0; i < slots.length; i++) {
      const candidate = rec[slots[i]];
      if (candidate && (candidate as THREE.Texture).isTexture) {
        out.add(candidate as THREE.Texture);
      }
    }
    const uniforms = (mat as THREE.ShaderMaterial).uniforms;
    if (uniforms && typeof uniforms === 'object') {
      for (const u of Object.values(uniforms)) {
        const val = u?.value;
        if (val && (val as THREE.Texture).isTexture) {
          out.add(val as THREE.Texture);
        } else if (Array.isArray(val)) {
          for (let i = 0; i < val.length; i++) {
            const elem = val[i];
            if (elem && (elem as THREE.Texture).isTexture) {
              out.add(elem as THREE.Texture);
            }
          }
        }
      }
    }
    const userData = (mat as { userData?: { clayRoughnessMap?: unknown; clayMaskMap?: unknown } }).userData;
    if (userData?.clayRoughnessMap && (userData.clayRoughnessMap as THREE.Texture).isTexture) {
      out.add(userData.clayRoughnessMap as THREE.Texture);
    }
    if (userData?.clayMaskMap && (userData.clayMaskMap as THREE.Texture).isTexture) {
      out.add(userData.clayMaskMap as THREE.Texture);
    }
  }

  private _collectProtectedGpuResources(): {
    geos: Set<THREE.BufferGeometry>;
    mats: Set<THREE.Material>;
    texs: Set<THREE.Texture>;
    skeletons: Set<THREE.Skeleton>;
  } {
    const geos = new Set<THREE.BufferGeometry>();
    const mats = new Set<THREE.Material>();
    const texs = new Set<THREE.Texture>();
    const skeletons = new Set<THREE.Skeleton>();

    const protectTree = (root: THREE.Object3D | null | undefined, skipTexs?: Set<THREE.Texture>) => {
      if (!root) return;
      root.traverse((obj) => {
        const skinned = obj as THREE.SkinnedMesh;
        if (skinned.isSkinnedMesh && skinned.skeleton) {
          skeletons.add(skinned.skeleton);
        }
        const mesh = obj as THREE.Mesh & THREE.Sprite & THREE.Points;
        if (mesh.geometry && typeof mesh.geometry.dispose === 'function') {
          geos.add(mesh.geometry);
        }
        const rawMat = mesh.material;
        const matList = Array.isArray(rawMat) ? rawMat : rawMat ? [rawMat] : [];
        for (let i = 0; i < matList.length; i++) {
          const m = matList[i];
          if (!m) continue;
          mats.add(m);
          const foundTexs = new Set<THREE.Texture>();
          this._collectMaterialTextures(m, foundTexs);
          for (const t of foundTexs) {
            if (!skipTexs || !skipTexs.has(t)) {
              texs.add(t);
            }
          }
        }
      });
    };

    this._entities?.collectPersistentResources?.(geos, mats, texs, protectTree);
    this._player?.collectPersistentResources?.(protectTree, texs);
    this._particles?.collectPersistentResources?.(protectTree, texs);

    if (this._diorama) {
      protectTree(this._diorama.skyDome);
      if (this._diorama.scene.environment) texs.add(this._diorama.scene.environment);
      if (this._diorama.sunLight.shadow?.map?.texture) texs.add(this._diorama.sunLight.shadow.map.texture);
      if (this._diorama.nearShadowLight?.shadow?.map?.texture) texs.add(this._diorama.nearShadowLight.shadow.map.texture);
    }
    if (this._gizmos) {
      this._gizmos.collectProtectedResources(geos, mats);
    }

    return { geos, mats, texs, skeletons };
  }

  private _isSharedStaticTexture(tex: THREE.Texture): boolean {
    if ((tex as unknown as { isRenderTargetTexture?: boolean }).isRenderTargetTexture) return true;
    const isData = Boolean((tex as THREE.DataTexture).isDataTexture);
    if (!isData) return false;
    const img = tex.image as { width?: number; height?: number } | undefined;
    return (img?.width ?? 0) <= 1 && (img?.height ?? 0) <= 1;
  }

  private _disposeCurrentLevelScene(fullTeardown = false): void {
    const protectedRes = this._collectProtectedGpuResources();
    const levelInstanced = new Set<THREE.InstancedMesh>();
    const levelGeos = new Set<THREE.BufferGeometry>();
    const levelMats = new Set<THREE.Material>();
    const levelTexs = new Set<THREE.Texture>();
    const levelSkeletons = new Set<THREE.Skeleton>();

    const collectSubtree = (root: THREE.Object3D | null | undefined) => {
      if (!root) return;
      root.traverse((obj) => {
        const skinned = obj as THREE.SkinnedMesh;
        if (skinned.isSkinnedMesh && skinned.skeleton && (fullTeardown || !protectedRes.skeletons.has(skinned.skeleton))) {
          levelSkeletons.add(skinned.skeleton);
        }
        if ((obj as THREE.InstancedMesh).isInstancedMesh) {
          levelInstanced.add(obj as THREE.InstancedMesh);
        }
        const mesh = obj as THREE.Mesh & THREE.Sprite & THREE.Points;
        if (mesh.geometry && !protectedRes.geos.has(mesh.geometry)) {
          levelGeos.add(mesh.geometry);
        }
        const rawMat = mesh.material;
        const matList = Array.isArray(rawMat) ? rawMat : rawMat ? [rawMat] : [];
        for (let i = 0; i < matList.length; i++) {
          const m = matList[i];
          if (!m || protectedRes.mats.has(m)) continue;
          levelMats.add(m);
          const foundTexs = new Set<THREE.Texture>();
          this._collectMaterialTextures(m, foundTexs);
          for (const t of foundTexs) {
            if (!protectedRes.texs.has(t) && !this._isSharedStaticTexture(t)) {
              levelTexs.add(t);
            }
          }
        }
      });
    };

    collectSubtree(this._world?.worldGroup);
    collectSubtree(this._entities?.group);

    const scene = this._diorama?.scene;
    if (scene && this._persistentSceneRoots.size > 0) {
      for (let i = 0; i < scene.children.length; i++) {
        const child = scene.children[i];
        if (!this._persistentSceneRoots.has(child)) {
          collectSubtree(child);
        }
      }
    }

    this._entities?.clearLevel();
    this._world?.dispose();
    this._world = null;
    this._physics?.dispose();
    this._physics = null;
    clearSharedHeroPropsAtlasCache(this._texLoader);

    if (this._entities?.group) {
      while (this._entities.group.children.length > 0) {
        this._entities.group.remove(this._entities.group.children[0]);
      }
    }

    if (scene && this._persistentSceneRoots.size > 0) {
      for (const child of [...scene.children]) {
        if (!this._persistentSceneRoots.has(child)) {
          scene.remove(child);
        }
      }
    }

    for (const skel of levelSkeletons) {
      skel.dispose();
    }
    for (const inst of levelInstanced) {
      inst.dispose();
    }
    for (const geo of levelGeos) {
      geo.dispose();
    }
    for (const mat of levelMats) {
      mat.dispose();
    }
    for (const tex of levelTexs) {
      tex.dispose();
    }

    if (!fullTeardown) {
      this._diorama?.invalidateSceneCache?.();
      this._diorama?.renderer?.renderLists?.dispose?.();
    }
  }

  private _markPersistentResourcesNeedsUpdate(): void {
    if (this._diorama?.skyDome?.material) {
      this._diorama.skyDome.material.needsUpdate = true;
    }

    const markTree = (root: THREE.Object3D | null | undefined, skipTexs?: Set<THREE.Texture>) => {
      if (!root) return;
      root.traverse((obj) => {
        const mesh = obj as THREE.Mesh & THREE.Sprite & THREE.Points;
        const rawMat = mesh.material;
        const matList = Array.isArray(rawMat) ? rawMat : rawMat ? [rawMat] : [];
        for (let i = 0; i < matList.length; i++) {
          const m = matList[i];
          if (!m) continue;
          const texs = new Set<THREE.Texture>();
          this._collectMaterialTextures(m, texs);
          for (const t of texs) {
            if (!skipTexs || !skipTexs.has(t)) {
              t.needsUpdate = true;
            }
          }
          m.needsUpdate = true;
        }
      });
    };

    this._entities?.markPersistentResourcesDirty?.(markTree);
    this._player?.markPersistentResourcesDirty?.(markTree);
  }

  private async _buildWorldAndEntities(
    rawLevel: LevelData,
    seq?: number,
    precomputedSigs?: LevelSyncSignatures,
  ): Promise<void> {
    const diorama = this._diorama;
    const entities = this._entities;
    const player = this._player;
    const gltfLoader = this._gltfLoader;
    const texLoader = this._texLoader;
    if (!diorama || !entities || !player || !gltfLoader || !texLoader) return;

    const clonedInput = structuredClone(rawLevel);
    const nextPhysics = await PhysicsWorld.create(clonedInput);
    const validated = validateAndResolveWorldVolumes(clonedInput, nextPhysics);
    const nextLevel = validated.level;

    if (this._disposed || this._isContextLost() || (typeof seq === 'number' && seq !== this._rebuildSeq)) {
      nextPhysics.dispose();
      return;
    }

    // Tear down previous world/entities BEFORE building next so _sharedHeroAtlasCache is cleanly refreshed.
    // _rebuildingScene guards _frame() against rendering an empty sky dome mid-transition.
    const prevRebuilding = this._rebuildingScene;
    this._rebuildingScene = true;
    try {
      this._disposeCurrentLevelScene(false);

      const [worldRes, assetsRes] = await Promise.allSettled([
        buildSandboxWorld(diorama.scene, nextLevel, gltfLoader, texLoader),
        // Lazily ensure only GLBs needed by nextLevel (AssetVault keeps previously fetched GLBs hot!)
        entities.ensureAssetsForLevel(gltfLoader, texLoader, nextLevel),
      ]);

      const nextWorld = worldRes.status === 'fulfilled' ? worldRes.value : null;

      if (this._disposed || this._isContextLost()) {
        nextWorld?.dispose();
        nextPhysics.dispose();
        return;
      }

      if (worldRes.status === 'rejected') {
        nextPhysics.dispose();
        throw worldRes.reason;
      }
      if (assetsRes.status === 'rejected') {
        nextWorld?.dispose();
        nextPhysics.dispose();
        throw assetsRes.reason;
      }
      if (!nextWorld) {
        nextPhysics.dispose();
        return;
      }

      this._physics = nextPhysics;
      this._world = nextWorld;
      this._currentLevel = nextLevel;
      this._audio?.setBiome?.(resolveLevelBiomeId(nextLevel));
      this._builtSigs = precomputedSigs ?? computeLevelSyncSignatures(rawLevel);
      this._builtWorldKey = this._formatWorldKey(this._builtSigs);
      this._activeStageKey = computeStageBestClearKey(rawLevel);
      this._rebuildCount += 1;

      this._worldWPx = worldWidthPx(nextLevel);
      this._waterfallAnchors = nextWorld.waterGapAnchors ?? [];
      this._interiorWaterfallXs = (nextLevel.floor_gaps || [])
        .filter((gx) => gx > 0)
        .map((gx) => (gx + 16) / TILE_SIZE);

      diorama.invalidateSceneCache?.();
      const targetPreset: LightingPreset = nextLevel.defaultLighting ?? 'sunny';
      if (targetPreset !== this._lightingPreset) {
        this._lightingPreset = targetPreset;
        diorama.setLightingPreset(this._lightingPreset);
      }

      entities.physics = nextPhysics;
      player.physicsWorld = nextPhysics;

      try {
        this.clearDragVisualOffset();
    this._diorama?.renderer?.renderLists?.dispose?.();
    entities.buildLevel(nextLevel);
        diorama.applyAtmosphereOverrides?.(
          nextLevel.atmosphere,
          getBiomeTheme(resolveLevelBiomeId(nextLevel)).strata,
        );
        this._disablePointLights();
        player.configureLevel(nextLevel);
      } catch (buildErr) {
        this._disposeCurrentLevelScene(false);
        throw buildErr;
      }

      this._cameraRig?.setWorldBounds(this._worldWPx, nextLevel.last_star ?? null, nextLevel.physics);

      if (this._viewportW >= 16 && this._viewportH >= 16) {
        nextWorld.setViewportAspect?.(this._viewportW / this._viewportH);
      }

      this._particles?.clearDynamic();
      this._prewarmMist();

      const activeWonder = this._isPlaying ? this._playState.wonderActive : this._wonderPreview;
      entities.setWonderActive(activeWonder);
      diorama.setWonderMode(activeWonder, activeWonder ? 1 : 0, true);

      entities.setCullingEnabled(true);
      const focusX3 = this._previewCurrentX / TILE_SIZE;
      (entities as { _applyOffscreenCulling?: (x: number, d?: number) => void })._applyOffscreenCulling?.(
        focusX3,
        this._getPreviewCullHalfWidth(),
      );
      this._markPreviewDirty();
    } finally {
      this._rebuildingScene = prevRebuilding;
    }
  }

  private async _warmUpShaders(): Promise<void> {
    const diorama = this._diorama;
    const composer = this._composer;
    const entities = this._entities;
    const particles = this._particles;
    if (!diorama || !composer || !entities || !particles || this._disposed || this._isContextLost()) return;

    const { renderer, scene, camera } = diorama;
    const pFx = particles as unknown as ParticlesFxHandle;
    particles.emitDust(4.35, -12, ACTOR_Z, 1, 0.8);
    particles.emitSparkle(4.35, -12, ACTOR_Z, 1, 0xffd23f);
    particles.emitSplash(4.35, -12, ACTOR_Z, 1);
    particles.emitGlint(4.35, -12, ACTOR_Z, 0xfff5b0, 0.2);
    particles.emitShockwave(4.35, -12, ACTOR_Z, 0xfff099, 0.5);
    particles.emitWaterRipple(4.35, -12, ACTOR_Z, 1, 0.4);
    particles.emitWoodDust(4.35, -12, ACTOR_Z, 1);
    particles.emitPopup(4.35, -12, ACTOR_Z, '+100', '#ffe252', 0.9);
    pFx.emitWonderPetalBurst?.(4.35, -12, ACTOR_Z, 4);
    pFx.emitWaterfallMist?.(4.35, -12, ACTOR_Z, 1.0, 2);
    particles.update(FIXED_DT, 4.35);

    entities.setCullingEnabled(false);
    (scene.userData as { prewarmWhimsyShaders?: () => void }).prewarmWhimsyShaders?.();

    const savedHidden: THREE.Object3D[] = [];
    scene.traverse((obj) => {
      if ((obj as THREE.PointLight).isPointLight) {
        obj.visible = false;
        return;
      }
      if (!obj.visible) {
        savedHidden.push(obj);
        obj.visible = true;
      }
    });
    scene.updateMatrixWorld(true);

    const warmupRT = composer.getSceneRenderTarget?.() ?? null;
    let compileTimer: ReturnType<typeof setTimeout> | null = null;
    try {
      if (warmupRT) renderer.setRenderTarget(warmupRT);
      if (typeof renderer.compileAsync === 'function') {
        await Promise.race([
          Promise.resolve(renderer.compileAsync(scene, camera)),
          new Promise<never>((_, reject) => {
            compileTimer = setTimeout(() => reject(new Error('compileAsync timeout')), 10000);
          }),
        ]);
      } else {
        renderer.compile(scene, camera);
      }
    } catch {
      if (!this._disposed && !this._isContextLost()) {
        try {
          renderer.compile(scene, camera);
        } catch {
          // safe fallback
        }
      }
    } finally {
      if (compileTimer !== null) clearTimeout(compileTimer);
      renderer.setRenderTarget(null);
    }

    try {
      if (!this._disposed && !this._isContextLost() && this._viewportW >= 16 && this._viewportH >= 16) {
        const savedFrustumCulled: THREE.Object3D[] = [];
        scene.traverse((obj) => {
          if (
            obj.frustumCulled &&
            ((obj as THREE.Mesh).isMesh ||
              (obj as THREE.Sprite).isSprite ||
              (obj as THREE.Points).isPoints)
          ) {
            savedFrustumCulled.push(obj);
            obj.frustumCulled = false;
          }
        });
        try {
          this._applyPreviewCameraPose();
          diorama.setWonderMode(true, 1, true);
          composer.render();
          diorama.setWonderMode(this._wonderPreview, this._wonderPreview ? 1 : 0, true);
          composer.render();
        } finally {
          for (let i = 0; i < savedFrustumCulled.length; i++) {
            savedFrustumCulled[i].frustumCulled = true;
          }
        }
      }
    } finally {
      for (let i = 0; i < savedHidden.length; i++) {
        savedHidden[i].visible = false;
      }
      particles.clearDynamic();
      this._prewarmMist();
      entities.setCullingEnabled(true);
      (entities as { _applyOffscreenCulling?: (x: number, d?: number) => void })._applyOffscreenCulling?.(
        this._previewCurrentX / TILE_SIZE,
        this._getPreviewCullHalfWidth(),
      );
    }
  }

  private _handleContextLost(): void {
    if (this._disposed) return;
    const wasLost = this._contextLost;
    this._contextLost = true;
    this._restoreToken += 1;

    if (this._rafId) {
      cancelAnimationFrame(this._rafId);
      this._rafId = 0;
    }
    if (this._syncTimer !== null) {
      clearTimeout(this._syncTimer);
      this._syncTimer = null;
    }
    this._dragActive = false;
    this._dragPointerId = -1;
    this._directDragging = false;
    this._directDragPointerId = -1;
    this._spaceHeld = false;
    this._updateReticleVisual(null);
    this._canvas.style.cursor = 'default';

    if (this._isPlaying) {
      try {
        this.stopPlaytest();
      } catch (err) {
        console.warn('[StudioViewport3D] safe playtest pause on context loss:', err);
        this._isPlaying = false;
        this._inputCtrl?.clearKeys();
      }
    }

    if (!wasLost) {
      this._setStatus('error', 'WebGL context lost — restoring...');
      this._callbacks.onToast?.('WebGL context lost — restoring...', 'warn');
    }
  }

  private _handleContextRestored(): Promise<void> {
    this._pendingDioramaRestore = false;
    if (this._disposed) return Promise.resolve();
    const restoreToken = ++this._restoreToken;
    this._contextLost = false;

    const run = async (): Promise<void> => {
      const diorama = this._diorama;
      const composer = this._composer;
      if (!diorama || !composer || this._disposed || this._isContextLost()) return;

      try {
        this._setStatus('loading', 'Restoring 3D clay diorama...');

        composer.handleContextRestored?.();
        (this._particles as unknown as ParticlesFxHandle | null)?.handleContextRestored?.();
        this._markPersistentResourcesNeedsUpdate();
        this.syncSize(true);
        diorama.setLightingPreset(this._lightingPreset);
        composer.setEffectToggles({
          gtao: this._quality === 'ultra' || this._quality === 'cinematic',
          dof: true,
          bloom: this._quality !== 'balanced',
        });
        this._disablePointLights();

        if (this._syncTimer !== null) {
          clearTimeout(this._syncTimer);
          this._syncTimer = null;
        }
        if (this._rebuildInFlight) {
          this._pendingRebuildAfterCurrent = null;
          await this._rebuildInFlight;
        }
        if (this._disposed || this._isContextLost() || restoreToken !== this._restoreToken) return;

        const levelToRebuild = structuredClone(this._queuedLevel ?? this._currentLevel);
        this._queuedLevel = null;
        this._queuedSigs = null;
        this._rebuildingScene = true;
        try {
          await this._buildWorldAndEntities(levelToRebuild, ++this._rebuildSeq);
          if (this._disposed || this._isContextLost() || restoreToken !== this._restoreToken) return;

          diorama.setLightingPreset(this._lightingPreset);
          diorama.setWonderMode(this._wonderPreview, this._wonderPreview ? 1 : 0, true);
          this._entities?.setWonderActive(this._wonderPreview);
          this.syncSize(true);
          await this._warmUpShaders();
        } finally {
          this._rebuildingScene = false;
        }

        if (this._disposed || this._isContextLost() || restoreToken !== this._restoreToken) return;

        this._particles?.clearDynamic();
        this._prewarmMist();
        this._snapPresetToTarget();
        this._applyPreviewCameraPose();
        if (this._viewportW >= 16 && this._viewportH >= 16) {
          diorama.updateShadowFocus(this._previewCurrentX / TILE_SIZE, 2.0);
          composer.render();
        }

        const wasReady = this._isReady;
        this._isReady = true;
        this._updateCanvasCursor();
        this._markPreviewDirty();
        this._setStatus('ready');
        if (!wasReady) {
          this._callbacks.onReady?.();
        }
        this._callbacks.onToast?.('3D graphics restored!', 'ok');
        if (this._queuedLevel && !this._isPlaying && !this._isContextLost()) {
          const queuedSigs = this._queuedSigs ?? computeLevelSyncSignatures(this._queuedLevel);
          if (this._formatWorldKey(queuedSigs) !== this._builtWorldKey) {
            this._scheduleRebuild(this._queuedLevel, ++this._rebuildSeq, queuedSigs);
          } else {
            this._queuedLevel = null;
            this._queuedSigs = null;
          }
        }
        this._ensureRafLoop();
      } catch (err) {
        if (!this._disposed && restoreToken === this._restoreToken) {
          const msg = err instanceof Error ? err.message : String(err || 'Failed to restore 3D graphics');
          console.error('[StudioViewport3D] context restore failed:', err);
          this._setStatus('error', msg);
        }
      }
    };

    const chained = (this._restoreInFlight ?? Promise.resolve()).then(run, run);
    const tracked = chained.finally(() => {
      if (this._restoreInFlight === tracked) {
        this._restoreInFlight = null;
      }
    });
    this._restoreInFlight = tracked;
    return tracked;
  }

  private _formatWorldKey(s: LevelSyncSignatures): string {
    return `${s.terrainSig}|${s.entitySig}|${s.uniformSig}`;
  }

  private _computeWorldSignature(level: LevelData): string {
    return this._formatWorldKey(computeLevelSyncSignatures(level));
  }

  private _applyUniformSync(level: LevelData, precomputedSigs?: LevelSyncSignatures): void {
    const diorama = this._diorama;
    const preset: LightingPreset = level.defaultLighting ?? 'sunny';
    this._lightingPreset = preset;
    diorama?.setLightingPreset(preset);
    const biomeStrata = getBiomeTheme(resolveLevelBiomeId(level)).strata;
    diorama?.applyAtmosphereOverrides?.(level.atmosphere, biomeStrata);
    const nextUniformSig = (precomputedSigs ?? computeLevelSyncSignatures(level)).uniformSig;
    if (this._builtSigs) {
      this._builtSigs = {
        ...this._builtSigs,
        uniformSig: nextUniformSig,
      };
      this._builtWorldKey = this._formatWorldKey(this._builtSigs);
    } else {
      this._builtWorldKey = this._computeWorldSignature(level);
    }
    this._currentLevel = {
      ...this._currentLevel,
      defaultLighting: level.defaultLighting,
      atmosphere: level.atmosphere ? { ...level.atmosphere } : undefined,
    };
    this._markPreviewDirty();
  }

  private async _rebuildEntitiesOnly(
    rawLevel: LevelData,
    seq?: number,
    precomputedSigs?: LevelSyncSignatures,
  ): Promise<void> {
    const diorama = this._diorama;
    const entities = this._entities;
    const player = this._player;
    const physics = this._physics;
    const gltfLoader = this._gltfLoader;
    const texLoader = this._texLoader;
    if (!diorama || !entities || !player || !physics || !gltfLoader || !texLoader) {
      await this._buildWorldAndEntities(rawLevel, seq);
      return;
    }

    const clonedInput = structuredClone(rawLevel);
    const validated = validateAndResolveWorldVolumes(clonedInput, physics);
    const nextLevel = validated.level;
    await entities.ensureAssetsForLevel(gltfLoader, texLoader, nextLevel);
    if (this._disposed || this._isContextLost() || (typeof seq === 'number' && seq !== this._rebuildSeq)) {
      return;
    }

    this.clearDragVisualOffset();
    this._diorama?.renderer?.renderLists?.dispose?.();
    entities.buildLevel(nextLevel);
    diorama.applyAtmosphereOverrides?.(
      nextLevel.atmosphere,
      getBiomeTheme(resolveLevelBiomeId(nextLevel)).strata,
    );
    this._disablePointLights();
    player.configureLevel(nextLevel);
    this._currentLevel = nextLevel;
    this._builtSigs = precomputedSigs ?? computeLevelSyncSignatures(rawLevel);
    this._builtWorldKey = this._formatWorldKey(this._builtSigs);
    this._activeStageKey = computeStageBestClearKey(rawLevel);
    this._entityRebuildCount += 1;
    this._cameraRig?.setWorldBounds(worldWidthPx(nextLevel), nextLevel.last_star ?? null, nextLevel.physics);

    const activeWonder = this._isPlaying ? this._playState.wonderActive : this._wonderPreview;
    entities.setWonderActive(activeWonder);
    diorama.setWonderMode(activeWonder, activeWonder ? 1 : 0, true);
    entities.setCullingEnabled(true);
    const focusX3 = this._previewCurrentX / TILE_SIZE;
    (entities as { _applyOffscreenCulling?: (x: number, d?: number) => void })._applyOffscreenCulling?.(
      focusX3,
      this._getPreviewCullHalfWidth(),
    );
    this._markPreviewDirty();
  }

  syncLevel(level: LevelData): void {
    if (this._disposed) return;
    const snapshot = structuredClone(level);
    this._queuedLevel = snapshot;
    this._queuedSigs = null;
    this._activeStageKey = computeStageBestClearKey(snapshot);

    if (!this._isReady || this._isPlaying || this._isContextLost()) {
      const targetPreset: LightingPreset = snapshot.defaultLighting ?? 'sunny';
      if (targetPreset !== this._lightingPreset) {
        this.setLightingPreset(targetPreset);
      }
      return;
    }

    const nextSigs = computeLevelSyncSignatures(snapshot);
    this._queuedSigs = nextSigs;

    if (!this._rebuildInFlight && this._builtSigs) {
      const tier = classifySyncTier(this._builtSigs, nextSigs);
      if (tier === 'none') {
        if (this._syncTimer !== null) {
          clearTimeout(this._syncTimer);
          this._syncTimer = null;
        }
        this._cameraRig?.setWorldBounds(worldWidthPx(snapshot), snapshot.last_star ?? null, snapshot.physics);
        return;
      }
      if (tier === 'uniform') {
        if (this._syncTimer !== null) {
          clearTimeout(this._syncTimer);
          this._syncTimer = null;
        }
        this._applyUniformSync(snapshot, nextSigs);
        return;
      }
    }

    const targetPreset: LightingPreset = snapshot.defaultLighting ?? 'sunny';
    if (targetPreset !== this._lightingPreset) {
      this.setLightingPreset(targetPreset);
    }

    if (this._syncTimer !== null) {
      clearTimeout(this._syncTimer);
    }
    const targetSeq = ++this._rebuildSeq;
    this._syncTimer = setTimeout(() => {
      this._syncTimer = null;
      const latest = this._queuedLevel;
      if (!latest || this._disposed || this._isPlaying || this._isContextLost()) return;
      const latestSigs = this._queuedSigs ?? computeLevelSyncSignatures(latest);
      const tier = classifySyncTier(this._builtSigs, latestSigs);
      if (tier === 'none') {
        this._cameraRig?.setWorldBounds(worldWidthPx(latest), latest.last_star ?? null, latest.physics);
        return;
      }
      if (tier === 'uniform') {
        this._applyUniformSync(latest, latestSigs);
        return;
      }
      this._scheduleRebuild(latest, targetSeq, latestSigs);
    }, SYNC_DEBOUNCE_MS);
  }

  private _scheduleRebuild(
    level: LevelData,
    seq: number,
    precomputedSigs?: LevelSyncSignatures,
  ): void {
    if (this._disposed || this._isContextLost()) return;
    if (this._rebuildInFlight) {
      this._pendingRebuildAfterCurrent = { level, seq, sigs: precomputedSigs };
      return;
    }
    const run = async () => {
      this._rebuildingScene = true;
      const initialSigs = precomputedSigs ?? computeLevelSyncSignatures(level);
      const initialTier = classifySyncTier(this._builtSigs, initialSigs);
      if (this._isReady && initialTier === 'terrain') {
        this._setStatus('loading', 'Building 3D...');
      }
      try {
        let nextJob: { level: LevelData; seq: number; sigs?: LevelSyncSignatures } | null = {
          level,
          seq,
          sigs: initialSigs,
        };
        while (nextJob && !this._disposed && !this._isContextLost()) {
          const job = nextJob;
          this._pendingRebuildAfterCurrent = null;
          if (job.seq === this._rebuildSeq) {
            const jobSigs = job.sigs ?? computeLevelSyncSignatures(job.level);
            const tier = classifySyncTier(this._builtSigs, jobSigs);
            if (tier === 'uniform') {
              this._applyUniformSync(job.level, jobSigs);
            } else if (tier === 'entities') {
              await this._rebuildEntitiesOnly(job.level, job.seq, jobSigs);
            } else if (tier === 'terrain') {
              await this._buildWorldAndEntities(job.level, job.seq, jobSigs);
            }
          }
          nextJob = this._pendingRebuildAfterCurrent;
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err || 'Failed to rebuild 3D viewport');
        console.error('[StudioViewport3D] rebuild failed:', err);
        if (!this._disposed && !this._isContextLost()) {
          this._setStatus('error', msg);
        }
        return;
      } finally {
        this._rebuildingScene = false;
        this._markPreviewDirty();
      }
      if (!this._disposed && this._isReady && !this._isContextLost()) {
        this._setStatus('ready');
      }
    };
    this._rebuildInFlight = run().finally(() => {
      this._rebuildInFlight = null;
    });
  }

  private async _ensureLatestLevelBuilt(level: LevelData): Promise<void> {
    if (this._syncTimer !== null) {
      clearTimeout(this._syncTimer);
      this._syncTimer = null;
    }
    this._queuedLevel = null;
    this._queuedSigs = null;
    if (this._restoreInFlight) {
      await this._restoreInFlight;
    }
    if (this._rebuildInFlight) {
      this._pendingRebuildAfterCurrent = null;
      await this._rebuildInFlight;
    }
    if (this._disposed || this._isContextLost()) return;
    const latestSigs = computeLevelSyncSignatures(level);
    const tier = classifySyncTier(this._builtSigs, latestSigs);
    if (tier === 'uniform') {
      this._applyUniformSync(level, latestSigs);
      return;
    }
    if (tier !== 'none') {
      const seq = ++this._rebuildSeq;
      this._rebuildingScene = true;
      if (this._isReady && tier === 'terrain') {
        this._setStatus('loading', 'Building 3D...');
      }
      try {
        if (tier === 'entities') {
          await this._rebuildEntitiesOnly(level, seq, latestSigs);
        } else {
          await this._buildWorldAndEntities(level, seq, latestSigs);
        }
      } finally {
        this._rebuildingScene = false;
        this._markPreviewDirty();
      }
      if (!this._disposed && this._isReady && !this._isContextLost()) {
        this._setStatus('ready');
      }
    }
  }

  setLightingPreset(preset: LightingPreset): void {
    this._lightingPreset = preset;
    this._diorama?.setLightingPreset(preset);
    this._markPreviewDirty();
  }

  getQuality(): QualityTier {
    return this._quality;
  }

  setQuality(tier: QualityTier | string): QualityTier {
    const next: QualityTier = VALID_STUDIO_QUALITIES.has(tier) ? (tier as QualityTier) : 'high';
    this._quality = next;
    saveRawStorage(STUDIO_QUALITY_KEY, next);
    this._diorama?.setQuality(next);
    this._composer?.setQuality(next, { preserveRenderTargets: true });
    this._composer?.setEffectToggles({
      gtao: next === 'ultra' || next === 'cinematic',
      dof: true,
      bloom: next !== 'balanced',
    });
    this._markPreviewDirty();
    return next;
  }

  setWonderPreview(enabled: boolean): void {
    this._wonderPreview = Boolean(enabled);
    if (!this._isPlaying) {
      this._diorama?.setWonderMode(this._wonderPreview, this._wonderPreview ? 1 : 0, true);
      this._entities?.setWonderActive(this._wonderPreview);
      this._markPreviewDirty();
      if (
        this._isReady &&
        !this._rebuildingScene &&
        this._world &&
        this._viewportW >= 16 &&
        this._viewportH >= 16 &&
        !this._isContextLost()
      ) {
        this._tickPreview(1 / 60);
        this._composer?.render();
        this._previewDirty = false;
        if (this._isSoftwareGl) {
          this._lastSoftwareRenderMs = performance.now();
        }
      }
    }
  }

  setCameraX(xPx: number): void {
    if (!Number.isFinite(xPx)) return;
    this._previewTargetX = clamp(xPx, 0, Math.max(GAME_W, this._worldWPx));
    this._markPreviewDirty();
  }

  /**
   * Switch the live 3D preview camera preset (eases smoothly in preview mode, or snaps when headless/hidden).
   */
  setCameraPreset(presetId: CameraPresetId, snap = false): void {
    if (this._disposed) return;
    if (!(presetId in CAMERA_PRESET_MAP)) return;
    this._cameraPreset = presetId;
    if (snap || !this._isReady || this._viewportW < 16 || this._viewportH < 16 || this._isContextLost()) {
      this._snapPresetToTarget();
      if (!this._isPlaying && this._isReady && !this._isContextLost()) {
        this._applyPreviewCameraPose();
      }
    }
    this._markPreviewDirty();
  }

  /**
   * Return the active 3D diorama camera preset identifier.
   */
  getCameraPreset(): CameraPresetId {
    return this._cameraPreset;
  }

  /**
   * Return the fastest playtest clear time recorded for the current (or given) stage, or `null`.
   */
  getBestClearTimeSec(level?: LevelData): number | null {
    const key = level ? computeStageBestClearKey(level) : this._activeStageKey;
    return this._bestClearTimes.get(key) ?? null;
  }

  /**
   * Reset the tracked best clear time for the current stage (or all stages when `allStages` is true).
   */
  resetBestClearTime(allStages = false): void {
    if (allStages) {
      this._bestClearTimes.clear();
    } else {
      this._bestClearTimes.delete(this._activeStageKey);
    }
  }

  private _recordBestClearTime(elapsedPlaySec: number): number | null {
    const prev = this._bestClearTimes.get(this._activeStageKey) ?? null;
    const next = mergeBestClearTime(prev, elapsedPlaySec);
    if (next !== null) {
      this._bestClearTimes.set(this._activeStageKey, next);
    }
    return next;
  }

  /**
   * Render a fresh synchronous 3D diorama frame and return a center-cropped PNG data URL,
   * or `null` when WebGL2 is unavailable, not ready, rebuilding, or context-lost.
   */
  captureSnapshotDataUrl(width = 788, height = 440): string | null {
    if (this._disposed || !this._isReady || this._isContextLost()) {
      return null;
    }
    const diorama = this._diorama;
    const composer = this._composer;
    if (!diorama || !composer || !this._world || this._rebuildingScene) {
      return null;
    }
    if (typeof document === 'undefined') {
      return null;
    }
    const outW = Number.isFinite(width) && width > 0 ? Math.round(width) : 788;
    const outH = Number.isFinite(height) && height > 0 ? Math.round(height) : 440;
    if (outW <= 0 || outH <= 0) {
      return null;
    }

    try {
      const gl = diorama.renderer.getContext();
      if (gl && typeof gl.isContextLost === 'function' && gl.isContextLost()) {
        return null;
      }

      if (this._viewportW < 16 || this._viewportH < 16 || this._canvas.width < 16 || this._canvas.height < 16) {
        const aspect = outW / outH;
        this._cameraRig?.applyViewportAspect(aspect);
        this._world.setViewportAspect?.(aspect);
        diorama.resize(outW, outH);
        composer.setSize(outW, outH);
      }

      if (this._isPlaying) {
        this._cameraRig?.applyRenderAlpha(1);
      } else {
        this._previewCurrentX = clamp(this._previewTargetX, 0, Math.max(GAME_W, this._worldWPx));
        this._snapPresetToTarget();
        this._applyPreviewCameraPose();
        (this._entities as { _applyOffscreenCulling?: (x: number, d?: number) => void } | null)
          ?._applyOffscreenCulling?.(this._previewCurrentX / TILE_SIZE, this._getPreviewCullHalfWidth());
      }

      composer.render();

      if (this._isContextLost() || (gl && typeof gl.isContextLost === 'function' && gl.isContextLost())) {
        return null;
      }

      const srcW = this._canvas.width;
      const srcH = this._canvas.height;
      if (srcW <= 0 || srcH <= 0) {
        return null;
      }

      const offscreen = document.createElement('canvas');
      offscreen.width = outW;
      offscreen.height = outH;
      const ctx = offscreen.getContext('2d');
      if (!ctx) {
        return null;
      }

      // Copy synchronously right after composer.render() while WebGL backbuffer still holds pixels.
      const srcAspect = srcW / srcH;
      const dstAspect = outW / outH;
      let sx = 0;
      let sy = 0;
      let sw = srcW;
      let sh = srcH;
      if (srcAspect > dstAspect) {
        sw = srcH * dstAspect;
        sx = (srcW - sw) * 0.5;
      } else if (srcAspect < dstAspect) {
        sh = srcW / dstAspect;
        sy = (srcH - sh) * 0.5;
      }

      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(this._canvas, sx, sy, sw, sh, 0, 0, outW, outH);
      return offscreen.toDataURL('image/png');
    } catch {
      return null;
    }
  }

  syncSize(force = false): void {
    if (this._disposed) return;
    const rect = this._container.getBoundingClientRect();
    const w = Math.floor(rect.width);
    const h = Math.floor(rect.height);
    if (w < 16 || h < 16) {
      this._viewportW = 0;
      this._viewportH = 0;
      return;
    }
    if (!force && w === this._viewportW && h === this._viewportH) return;
    this._viewportW = w;
    this._viewportH = h;
    const aspect = w / Math.max(1, h);
    this._cameraRig?.applyViewportAspect(aspect);
    this._world?.setViewportAspect?.(aspect);
    this._diorama?.resize(w, h);
    this._composer?.setSize(w, h);
    this._markPreviewDirty();
  }

  async startPlaytest(level: LevelData, startPos?: { x: number; y: number }): Promise<void> {
    const seq = ++this._playtestSeq;
    if (this._syncTimer !== null) {
      clearTimeout(this._syncTimer);
      this._syncTimer = null;
    }
    await this._initPromise;
    if (seq !== this._playtestSeq) return;
    if (this._disposed || !this._isReady || this._isContextLost()) {
      throw new Error(
        this._isContextLost()
          ? '3D Viewport graphics context is temporarily lost — restoring...'
          : '3D Viewport is not available.',
      );
    }

    await this._ensureLatestLevelBuilt(level);
    if (seq !== this._playtestSeq || this._disposed || this._isContextLost()) return;
    this._activeStageKey = computeStageBestClearKey(level);

    const entities = this._entities;
    const player = this._player;
    const cameraRig = this._cameraRig;
    const diorama = this._diorama;
    if (!entities || !player || !cameraRig || !diorama) return;

    if (document.activeElement instanceof HTMLElement && document.activeElement !== this._canvas) {
      document.activeElement.blur();
    }
    this._canvas.focus({ preventScroll: true });

    const spawnOverride =
      startPos && Number.isFinite(startPos.x) && Number.isFinite(startPos.y)
        ? {
            x: clamp(Math.round(startPos.x), 0, Math.max(0, this._worldWPx - TILE_SIZE)),
            y: clamp(Math.round(startPos.y), 32, FLOOR_Y),
          }
        : null;

    this._playtestStartPos = spawnOverride;
    this._isPlaying = true;
    this._directDragging = false;
    this._directDragPointerId = -1;
    this._directHoverCursor = null;
    this.clearDragVisualOffset();
    this._gizmos?.setSelectionBox(null);
    this._gizmos?.setHandles([], null);
    this._gizmos?.setBrushGhost(null);
    this._gizmos?.setSignalArcs([]);
    this._gizmos?.setGhostTrails([], [], false);
    this._gizmos?.setJumpEnvelopeArcs([], false);
    this._updateReticleVisual(null);
    this._canvas.style.cursor = 'default';
    this._resetPlaytestRuntimeState(true);

    entities.resetFull();
    entities.setWonderActive(false);
    diorama.setWonderMode(false, 0, true);
    diorama.setLightingPreset(this._lightingPreset);
    player.configureLevel(this._currentLevel);
    player.resetToSpawn(spawnOverride);
    this._particles?.clearDynamic();
    this._prewarmMist();

    cameraRig.setWorldBounds(
      this._worldWPx,
      this._currentLevel.last_star ?? null,
      this._currentLevel.physics,
    );
    cameraRig.resetEffects();
    cameraRig.snapToPlayer(player);

    this._inputCtrl?.setBindings(loadControlBindings());
    this._inputCtrl?.armReleaseLatch();
    this._audio?.resetPlaybackState?.();
    this._audio?.setPaused?.(false);
    this._audio?.setWonderTempo?.(false);
    this._audio?.setSawProximity?.(0, 0);
    this._audio?.setWaterfallProximity?.(0, 0);

    this._playState.cleared = false;
    this._playFramePaused = false;
    this._pendingFrameSteps = 0;
    this._debugStepCount = 0;
    this._debugOverlay?.setEnabled(this._physicsDebugEnabled);
    this._ghostTrail = [];
    this._lastGhostSampleSec = -1;
    this._lastStatsEmitSec = -1;
    this._accumulator = 0;
    this._dampedPlayerVx = 0;
    this._dampedPlayerVy = 0;

    this._recordGhostSample(true);
    this._emitPlaytestStats(true);
  }

  private _resetPlaytestRuntimeState(resetLives = true): void {
    const lv = this._currentLevel;
    const perLife = Number(lv.score_per_life ?? 1000) || 1000;
    const maxHearts = clamp(Math.round(Number(lv.initial_hearts ?? MAX_HEARTS) || MAX_HEARTS), 1, 10);
    this._playState = {
      phase: 'playing',
      hearts: maxHearts,
      maxHearts,
      lives: resetLives ? Number(lv.initial_lives ?? 3) || 3 : this._playState.lives,
      score: resetLives ? 0 : this._playState.score,
      scorePerLife: perLife,
      nextLifeScore: resetLives ? perLife : this._playState.nextLifeScore,
      elapsedPlaySec: resetLives ? 0 : this._playState.elapsedPlaySec,
      clearTime: 0,
      hitstopTimer: 0,
      wonderActive: false,
      wonderSeedCollected: false,
      damageTaken: 0,
      cleared: false,
    };
  }

  private _retryPlaytest(): void {
    if (!this._isPlaying || !this._entities || !this._player || !this._cameraRig || !this._diorama) {
      return;
    }
    this._resetPlaytestRuntimeState(true);
    this._playState.cleared = false;
    this._playFramePaused = false;
    this._pendingFrameSteps = 0;
    this._debugStepCount = 0;
    this._debugOverlay?.setEnabled(this._physicsDebugEnabled);
    this._ghostTrail = [];
    this._lastGhostSampleSec = -1;
    this._lastStatsEmitSec = -1;
    this._accumulator = 0;
    this._dampedPlayerVx = 0;
    this._dampedPlayerVy = 0;
    this._inputCtrl?.armReleaseLatch();
    this._audio?.resetPlaybackState?.();
    this._audio?.setWonderTempo?.(false);
    this._audio?.setSawProximity?.(0, 0);
    this._audio?.setWaterfallProximity?.(0, 0);
    this._diorama.setWonderMode(false, 0, true);
    this._diorama.setLightingPreset(this._lightingPreset);
    this._entities.resetFull();
    this._entities.setWonderActive(false);
    this._player.resetToSpawn(this._playtestStartPos);
    this._particles?.clearDynamic();
    this._prewarmMist();
    this._cameraRig.resetEffects();
    this._cameraRig.snapToPlayer(this._player);
    this._recordGhostSample(true);
    this._emitPlaytestStats(true);
    this._callbacks.onToast?.('Playtest Reset (R)');
  }

  private _respawnOrRetryInPlaytest(): void {
    if (!this._entities || !this._player || !this._cameraRig || !this._diorama) return;
    this._playState.lives = Math.max(0, this._playState.lives - 1);
    this._audio?.resetCoinCombo?.();
    this._audio?.setSawProximity?.(0, 0);
    this._audio?.setWaterfallProximity?.(0, 0);

    if (this._playState.lives <= 0) {
      this._retryPlaytest();
      return;
    }

    this._playState.hearts = this._playState.maxHearts;
    this._playState.hitstopTimer = 0;
    this._playState.wonderActive = false;
    this._diorama.setWonderMode(false, 0, true);
    this._audio?.setWonderTempo?.(false);
    this._cameraRig.resetEffects();
    if (!this._entities.getActiveCheckpointSpawn()) {
      this._diorama.setLightingPreset(this._lightingPreset);
    }
    this._dampedPlayerVx = 0;
    this._dampedPlayerVy = 0;
    this._accumulator = 0;
    this._entities.resetToCheckpoint();
    const cp = this._entities.getActiveCheckpointSpawn();
    this._player.resetToSpawn(cp ?? this._playtestStartPos);
    this._particles?.clearDynamic();
    this._prewarmMist();
    this._cameraRig.snapToPlayer(this._player);
    this._emitPlaytestStats(true);
  }

  stopPlaytest(): GhostPoint[] {
    const ghostCopy = this._ghostTrail.map((pt) => ({ ...pt }));
    if (!this._isPlaying) {
      return ghostCopy;
    }

    const wasCleared = this._playState.cleared;
    const contextLost = this._isContextLost();
    this._isPlaying = false;
    this._playFramePaused = false;
    this._pendingFrameSteps = 0;
    this._debugOverlay?.setEnabled(false);
    this._updateCanvasCursor();
    this._inputCtrl?.clearKeys();
    try {
      this._audio?.setSawProximity?.(0, 0);
      this._audio?.setWaterfallProximity?.(0, 0);
      this._audio?.setWonderTempo?.(false);
    } catch {
      // ignore audio reset errors during context loss
    }

    if (!contextLost && this._entities && this._player && this._diorama) {
      this._entities.resetFull();
      this._entities.setWonderActive(this._wonderPreview);
      this._diorama.setWonderMode(this._wonderPreview, this._wonderPreview ? 1 : 0, true);
      this._diorama.setLightingPreset(this._lightingPreset);
      this._cameraRig?.resetEffects();
      this._player.resetToSpawn(null);
      this._particles?.clearDynamic();
      this._prewarmMist();
      this._previewCurrentX = clamp(
        this._player.getCenterX(),
        0,
        Math.max(GAME_W, this._worldWPx),
      );
      this._previewTargetX = this._previewCurrentX;
      this._snapPresetToTarget();
      this._applyPreviewCameraPose();
    }
    this._markPreviewDirty();

    this._callbacks.onPlaytestStopped?.(ghostCopy, wasCleared);

    // If edits arrived during playtest, rebuild cleanly once context is available
    if (!contextLost && this._queuedLevel) {
      const queuedSigs = this._queuedSigs ?? computeLevelSyncSignatures(this._queuedLevel);
      if (this._formatWorldKey(queuedSigs) !== this._builtWorldKey) {
        const seq = ++this._rebuildSeq;
        this._scheduleRebuild(this._queuedLevel, seq, queuedSigs);
      }
    }

    return ghostCopy;
  }

  private _recordGhostSample(force = false): void {
    const player = this._player;
    if (!player) return;
    const t = this._playState.elapsedPlaySec;
    if (!force && this._lastGhostSampleSec >= 0 && t - this._lastGhostSampleSec < GHOST_SAMPLE_INTERVAL_SEC) {
      return;
    }
    this._lastGhostSampleSec = t;
    this._ghostTrail.push({
      x: Math.round(player.getCenterX() * 10) / 10,
      y: Math.round(player.getFeetY() * 10) / 10,
      vx: Math.round(player.vx * 10) / 10,
      vy: Math.round(player.vy * 10) / 10,
      onGround: Boolean(player.onGround),
      wonder: Boolean(this._playState.wonderActive),
      t: Math.round(t * 1000) / 1000,
    });
  }

  private _emitPlaytestStats(force = false): void {
    const player = this._player;
    const entities = this._entities;
    if (!player || !entities) return;
    const t = this._playState.elapsedPlaySec;
    if (!force && this._lastStatsEmitSec >= 0 && t - this._lastStatsEmitSec < STATS_EMIT_INTERVAL_SEC) {
      return;
    }
    this._lastStatsEmitSec = t;
    const keysCollected = entities.getKeysCollected();
    const totalKeys = entities.getTotalKeys();
    const wonderCoinsCollected = entities.getCollectedWonderCoinsCount();
    const totalWonderCoins = entities.getTotalWonderCoins();
    const pSwitchRemainingSec = entities.getPSwitchRemainingSec();
    const pSwitchDurationSec = entities.getPSwitchDurationSec();
    const condCheck = evaluateClearCondition(this._currentLevel, {
      keysCollected,
      totalKeys,
      wonderCoinsCollected,
      totalWonderCoins,
      damageTaken: this._playState.damageTaken,
      elapsedSec: t,
      enemiesRemaining: entities.getActiveEnemiesRemaining(),
    });
    const showCond = condCheck.condition !== 'reach_goal';
    this._callbacks.onPlaytestStats?.({
      hearts: this._playState.hearts,
      coins: entities.getCollectedCoinsCount(),
      timeSec: t,
      xPx: Math.round(player.getCenterX()),
      yPx: Math.round(player.getFeetY()),
      wonder: this._playState.wonderActive,
      cleared: this._playState.cleared,
      bestClearTimeSec: this.getBestClearTimeSec(),
      keysCollected,
      totalKeys,
      wonderCoinsCollected,
      totalWonderCoins,
      pSwitchRemainingSec,
      pSwitchDurationSec,
      clearConditionLabel: showCond ? CLEAR_CONDITION_META[condCheck.condition].shortLabel : '',
      clearConditionMet: condCheck.allowed,
    });
  }

  private _snapPresetToTarget(): void {
    const preset = CAMERA_PRESET_MAP[this._cameraPreset];
    this._presetCurrentOffsetY = preset.offsetY;
    this._presetCurrentOffsetZ = preset.offsetZ;
    this._presetCurrentTargetY = preset.targetY;
    this._presetCurrentYawDeg = preset.yawDeg;
  }

  private _getPreviewCullHalfWidth(): number {
    const presetScale = Math.max(1, this._presetCurrentOffsetZ / BASE_CAM_OFFSET_Z);
    const baseHalfW =
      typeof this._cameraRig?.getCullHalfWidth === 'function'
        ? this._cameraRig.getCullHalfWidth()
        : 14.0;
    return Math.max(14.0, (baseHalfW / this._previewZoom) * presetScale);
  }

  private _applyPreviewCameraPose(): void {
    const rig = this._cameraRig;
    if (!rig) return;
    const targetX3 = this._previewCurrentX / TILE_SIZE;
    const invZoom = 1 / this._previewZoom;
    rig.applyPose(
      targetX3,
      this._presetCurrentTargetY,
      this._presetCurrentOffsetY * invZoom,
      this._presetCurrentOffsetZ * invZoom,
      this._presetCurrentYawDeg,
    );
  }

  private _tickPlaytest(dt: number): void {
    const player = this._player;
    const physics = this._physics;
    const entities = this._entities;
    const cameraRig = this._cameraRig;
    const world = this._world;
    const particles = this._particles;
    if (!player || !physics || !entities || !cameraRig || !world || !particles) return;

    const ps = this._playState;
    const cullHalfW =
      typeof cameraRig.getCullHalfWidth === 'function' ? cameraRig.getCullHalfWidth() : 14.0;
    if (ps.hitstopTimer > 0) {
      ps.hitstopTimer = Math.max(0, ps.hitstopTimer - dt);
    }

    if (ps.hitstopTimer <= 0) {
      if (ps.phase === 'playing') {
        ps.elapsedPlaySec += dt;
        const inp = this._inputCtrl?.readInput(null);
        player.step(dt, inp, entities, cameraRig.camTarget.x);
        physics.step(dt);
        const camRevealX = cameraRig.camPx + GAME_W + 48;
        entities.step(dt, player, ps.hearts, camRevealX, cameraRig.camTarget.x, cullHalfW);

        // Proximity waterfall audio ambience
        const playerX3 = player.getCenterX() / TILE_SIZE;
        let nearestWfDist = 999;
        let nearestWfDx = 0;
        for (let i = 0; i < this._interiorWaterfallXs.length; i++) {
          const dx = this._interiorWaterfallXs[i] - playerX3;
          const adx = dx < 0 ? -dx : dx;
          if (adx < nearestWfDist) {
            nearestWfDist = adx;
            nearestWfDx = dx;
          }
        }
        const wfProx = nearestWfDist < 4.4 ? Math.pow(1 - nearestWfDist / 4.4, 1.55) : 0;
        const wfPan = wfProx > 0 ? clamp(nearestWfDx / 4.4, -0.75, 0.75) : 0;
        this._audio?.setWaterfallProximity?.(wfProx, wfPan);

        this._recordGhostSample(false);
        this._emitPlaytestStats(false);
      } else {
        ps.clearTime += dt;
        player.stepVictory(dt, entities);
        entities.advanceVisualsOnly(dt);
      }
    }

    cameraRig.step(dt, this._elapsed, ps.phase, ps.clearTime, player, false, ps.wonderActive);

    const feet = player.getFeet3D();
    const speedNorm = clamp(Math.hypot(player.vx, player.vy) / 250, 0, 1.4);
    const velAlpha = 1 - Math.exp(-8.0 * dt);
    this._dampedPlayerVx += (player.vx / 250 - this._dampedPlayerVx) * velAlpha;
    this._dampedPlayerVy += (-player.vy / 325 - this._dampedPlayerVy) * velAlpha;
    world.updateFoliagePlayer?.(
      feet.x,
      feet.y,
      feet.z,
      speedNorm,
      this._dampedPlayerVx,
      this._dampedPlayerVy,
    );
    this._stepEnvironmentVisuals(dt, cameraRig.camTarget.x, cullHalfW);
  }

  private _tickPreview(dt: number): void {
    const maxX = Math.max(GAME_W, this._worldWPx);
    this._previewTargetX = clamp(this._previewTargetX, 0, maxX);
    const gap = this._previewTargetX - this._previewCurrentX;
    const alpha = 1 - Math.exp(-11.0 * dt);
    this._previewCurrentX = clamp(
      Math.abs(gap) < 0.2 ? this._previewTargetX : this._previewCurrentX + gap * alpha,
      0,
      maxX,
    );

    const preset = CAMERA_PRESET_MAP[this._cameraPreset];
    const presetAlpha = 1 - Math.exp(-10.0 * dt);
    this._presetCurrentOffsetY = dampScalar(this._presetCurrentOffsetY, preset.offsetY, presetAlpha, 0.002);
    this._presetCurrentOffsetZ = dampScalar(this._presetCurrentOffsetZ, preset.offsetZ, presetAlpha, 0.002);
    this._presetCurrentTargetY = dampScalar(this._presetCurrentTargetY, preset.targetY, presetAlpha, 0.002);
    this._presetCurrentYawDeg = dampScalar(this._presetCurrentYawDeg, preset.yawDeg, presetAlpha, 0.01);

    this._applyPreviewCameraPose();

    const focusX3 = this._previewCurrentX / TILE_SIZE;
    this._entities?.advanceVisualsOnly(dt);
    if (this._player?.mixer) {
      this._player.mixer.update(dt);
    }
    const previewCullW = this._getPreviewCullHalfWidth();
    (this._entities as { _applyOffscreenCulling?: (x: number, d?: number) => void } | null)
      ?._applyOffscreenCulling?.(focusX3, previewCullW);

    sharedInteractionField.stepDecay(dt);
    this._stepEnvironmentVisuals(dt, focusX3, previewCullW);
  }

  private _stepEnvironmentVisuals(dt: number, camX3: number, cullHalfWidth = 14.0): void {
    const world = this._world;
    const particles = this._particles;
    if (!world || !particles) return;

    world.updateFoliage?.(this._elapsed) ?? updateWorldFoliage(world, this._elapsed);
    world.updateSetpieces?.(this._elapsed, camX3, cullHalfWidth);
    updateWorldClouds(world.clouds, dt, this._elapsed);
    updateWaterTime(world.waterMeshes, this._elapsed);

    this._waterfallMistTimer -= dt;
    if (this._waterfallMistTimer <= 0) {
      this._waterfallMistTimer = 0.18;
      const pFx = particles as unknown as ParticlesFxHandle;
      if (this._waterfallAnchors.length > 0 && pFx.emitWaterfallMist) {
        const mistCullW = Math.max(16.0, cullHalfWidth);
        for (let i = 0; i < this._waterfallAnchors.length; i++) {
          const a = this._waterfallAnchors[i];
          if (Math.abs(a.x - camX3) <= mistCullW) {
            pFx.emitWaterfallMist(a.x, a.y + 0.06, a.z + 0.34, a.width, 2);
          }
        }
      }
    }

    particles.update(dt, camX3);
  }

  private readonly _frame = (now: number): void => {
    this._rafId = 0;
    if (this._disposed || this._isContextLost()) {
      return;
    }

    // Guard composer render during atomic rebuild so the 3D viewport never flashes empty sky
    if (this._rebuildingScene || !this._world) {
      this._lastTs = now;
      this._rafId = requestAnimationFrame(this._frame);
      return;
    }

    // Pause heavy 3D rendering while viewport is hidden (e.g., 2D-only mode)
    if (this._viewportW < 16 || this._viewportH < 16) {
      this._lastTs = now;
      this._rafId = requestAnimationFrame(this._frame);
      return;
    }

    // Pace stationary Software GL preview renders to ~6 FPS unless dirty or dragging
    const activePreset = CAMERA_PRESET_MAP[this._cameraPreset];
    const presetSettling =
      !this._isPlaying &&
      (Math.abs(activePreset.offsetY - this._presetCurrentOffsetY) > 0.002 ||
        Math.abs(activePreset.offsetZ - this._presetCurrentOffsetZ) > 0.002 ||
        Math.abs(activePreset.targetY - this._presetCurrentTargetY) > 0.002 ||
        Math.abs(activePreset.yawDeg - this._presetCurrentYawDeg) > 0.01);
    const cameraSettling =
      !this._isPlaying &&
      (Math.abs(this._previewTargetX - this._previewCurrentX) > 0.25 || presetSettling);
    if (
      this._isSoftwareGl &&
      !this._isPlaying &&
      !this._dragActive &&
      !this._previewDirty &&
      !cameraSettling &&
      now - this._lastSoftwareRenderMs < SOFTWARE_IDLE_RENDER_INTERVAL_MS
    ) {
      this._rafId = requestAnimationFrame(this._frame);
      return;
    }

    const rawDt = Math.max(0, (now - this._lastTs) / 1000);
    let frameDt = Math.min(0.05, rawDt);
    if (Math.abs(frameDt - 1 / 60) < 0.0018) {
      frameDt = 1 / 60;
    } else if (Math.abs(frameDt - 1 / 120) < 0.0014) {
      frameDt = 1 / 120;
    }
    this._lastTs = now;

    if (this._isPlaying) {
      if (this._playFramePaused) {
        while (this._pendingFrameSteps > 0) {
          this._pendingFrameSteps -= 1;
          this._elapsed += FIXED_DT;
          this._tickPlaytest(FIXED_DT);
          this._debugStepCount += 1;
        }
      } else {
        this._accumulator += frameDt * this._playTimeScale;
        while (this._accumulator >= FIXED_DT) {
          this._elapsed += FIXED_DT;
          this._tickPlaytest(FIXED_DT);
          this._debugStepCount += 1;
          this._accumulator -= FIXED_DT;
        }
      }
      const alpha = this._playFramePaused ? 1 : clamp(this._accumulator / FIXED_DT, 0, 1);
      if (this._playState.phase === 'playing' && this._playState.hitstopTimer <= 0) {
        this._player?.applyRenderAlpha(alpha);
        this._entities?.applyRenderAlpha(alpha);
      }
      this._cameraRig?.applyRenderAlpha(alpha);
    } else {
      const dt = Math.max(1 / 240, frameDt);
      this._elapsed += dt;
      this._tickPreview(dt);
    }

    this._composer?.render();
    if (this._gpuPerfOverlay?.isVisible() && this._composer?.getTelemetry) {
      this._gpuPerfOverlay.update(this._composer.getTelemetry(), now);
    }
    if (this._isPlaying && this._physicsDebugEnabled && this._debugOverlay && this._player && this._diorama?.camera) {
      const hb = this._player.getHitbox?.() ?? { x: this._player.getCenterX() - 12, y: this._player.getFeetY() - 28, w: 24, h: 28 };
      this._debugOverlay.render(this._diorama.camera, {
        colliders: this._physics?.getDebugColliders?.() ?? [],
        hurtboxes: this._entities?.getDebugHurtboxes?.() ?? [],
        playerBox: hb,
        vx: this._player.vx ?? 0,
        vy: this._player.vy ?? 0,
        onGround: Boolean(this._player.onGround),
        coyoteTimer: this._player.coyoteTimer ?? 0,
        jumpBufferTimer: this._player.jumpBufferTimer ?? 0,
        timeScale: this._playTimeScale,
        framePaused: this._playFramePaused,
        stepCount: this._debugStepCount,
      });
    }
    this._previewDirty = false;
    if (this._isSoftwareGl) {
      this._lastSoftwareRenderMs = now;
    }
    this._rafId = requestAnimationFrame(this._frame);
  };

  getStats(): Viewport3DStats {
    const snap = this.getMemorySnapshot();
    return {
      programCount: snap.programs,
      geometries: snap.geometries,
      textures: snap.textures,
      tris: snap.tris,
      calls: snap.calls,
      isReady: this._isReady,
      isPlaying: this._isPlaying,
      lightingPreset: this._lightingPreset,
      contextLost: snap.contextLost,
      wonderPreview: this._wonderPreview,
      status: this._status,
      cameraX: Math.round(this._previewCurrentX),
      zoom: Number(this._previewZoom.toFixed(2)),
      cameraPreset: this._cameraPreset,
      bestClearTimeSec: this.getBestClearTimeSec(),
      ghostPoints: this._ghostTrail.length,
      rebuildCount: snap.rebuildCount,
      entityRebuildCount: this._entityRebuildCount,
      directEdit3d: this._directEditEnabled,
    };
  }

  getMemorySnapshot(): Viewport3DMemorySnapshot {
    const renderer = this._diorama?.renderer;
    const programs = renderer?.info?.programs;
    return {
      geometries: renderer?.info?.memory?.geometries ?? 0,
      textures: renderer?.info?.memory?.textures ?? 0,
      programs: Array.isArray(programs) ? programs.length : 0,
      calls: renderer?.info?.render?.calls ?? 0,
      tris: renderer?.info?.render?.triangles ?? 0,
      rebuildCount: this._rebuildCount,
      contextLost: this._isContextLost(),
    };
  }

  private _cleanupInstances(): void {
    const protectedRes = this._collectProtectedGpuResources();
    const dioramaTexs = new Set<THREE.Texture>();
    if (this._diorama) {
      this._diorama.skyDome?.traverse((obj) => {
        const rawMat = (obj as THREE.Mesh).material;
        const mats = Array.isArray(rawMat) ? rawMat : rawMat ? [rawMat] : [];
        for (let i = 0; i < mats.length; i++) {
          if (mats[i]) this._collectMaterialTextures(mats[i], dioramaTexs);
        }
      });
      if (this._diorama.scene.environment) dioramaTexs.add(this._diorama.scene.environment);
      if (this._diorama.sunLight.shadow?.map?.texture) dioramaTexs.add(this._diorama.sunLight.shadow.map.texture);
      if (this._diorama.nearShadowLight?.shadow?.map?.texture) dioramaTexs.add(this._diorama.nearShadowLight.shadow.map.texture);
    }

    this._disposeCurrentLevelScene(true);
    this._debugOverlay?.dispose();
    this._debugOverlay = null;
    this._gpuPerfOverlay?.dispose();
    this._gpuPerfOverlay = null;
    this._gizmos?.dispose();
    this._gizmos = null;
    clearSharedHeroPropsAtlasCache(this._texLoader);
    this._inputCtrl?.dispose();
    this._inputCtrl = null;
    this._entities?.dispose();
    this._entities = null;
    this._player?.dispose();
    this._player = null;
    this._particles?.dispose();
    this._particles = null;
    for (const skel of protectedRes.skeletons) {
      skel.dispose();
    }
    for (const tex of protectedRes.texs) {
      if (!dioramaTexs.has(tex) && !this._isSharedStaticTexture(tex)) {
        tex.dispose();
      }
    }
    this._world?.dispose();
    this._world = null;
    this._physics?.dispose();
    this._physics = null;
    this._composer?.dispose();
    this._composer = null;
    this._diorama?.renderer?.renderLists?.dispose?.();
    this._diorama?.dispose();
    this._diorama = null;
    for (const k of this._steamCraftKeys) sharedAssetVault.releaseTexture(k);
    this._steamCraftKeys = [];
    disposeCraftTextures();
    sharedInteractionField.reset();
    resetSharedLocalLights();
    disposeSharedKtx2Loader();
    this._persistentSceneRoots.clear();
    this._texLoader = null;
    this._gltfLoader = null;
  }

  dispose(): void {
    if (this._disposed) return;
    this._disposed = true;
    this._isPlaying = false;
    this._isReady = false;
    this._restoreToken += 1;
    this._rebuildSeq += 1;
    this._queuedLevel = null;
    this._queuedSigs = null;
    this._pendingRebuildAfterCurrent = null;
    this._pendingDioramaRestore = false;
    if (this._syncTimer !== null) {
      clearTimeout(this._syncTimer);
      this._syncTimer = null;
    }
    if (this._rafId) {
      cancelAnimationFrame(this._rafId);
      this._rafId = 0;
    }
    this._unbindDomEvents();
    this._cleanupInstances();
    if (this._canvas.parentElement) {
      this._canvas.parentElement.removeChild(this._canvas);
    }
  }
}

export default StudioViewport3D;
