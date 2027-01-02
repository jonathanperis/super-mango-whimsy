import {
  BIOME_TEXTURES,
  EXTRA_BIOME_MODELS,
  EXTRA_MODEL_PACK_URL,
  WORLD1_MODELS,
  WORLD1_MODEL_PACK_URL,
  WORLD1_TEXTURES,
  convertRgbaToLuminanceHeight,
  decodeWebpToRgba,
  generateProceduralDetailNormal,
  unpackModelPack,
  type DecodedRgbaImage,
  type ModelAssetDef,
  type PackedModelEntry,
  type TextureAssetDef,
} from './assets';
import {
  BloodWebAudio,
  MICRO_GOAL_LOCKED,
  MICRO_SECRET_STASH,
  SFX_JUMP,
  SFX_WALL_JUMP,
  SFX_WATER_SKIM,
  isNonActivatingKeyEvent,
  type AudioVolumeChannel,
  type BloodWebAudioDiagnostics,
} from './audio';
import {
  BloodDrsGovernor,
  computeScaledBackingSize,
  isMobileDevice,
  resolveDefaultGraphicsOptions,
  resolveMaxDpr,
  resolveMaxEdgeCap,
  snapFrameDeltaSec,
} from './mobilePerf';
import { computeClearRank } from './rank';
import {
  DEFAULT_CONTROL_BINDINGS,
  FIXED_FALLBACK_KEYS,
  cloneControlBindings,
  loadControlBindings,
  normalizeControlBindings,
  saveControlBindings,
  type ControlBindings,
  type InputAction,
} from '../core/inputBindings';
import { loadJsonStorage, saveJsonStorage } from '../core/storage';
import { CLEAR_CONDITION_META, normalizeClearCondition } from '../level/clearConditions';
import { worldWidthPx } from '../level/coordinates';
import type { CoursePack } from '../level/packCodec';
import type { GameSettings, LevelData, LightingPreset, LightingSelection, StageRecord } from '../level/types';
import { CAMPAIGN_WORLD_HEADERS, findCampaignWorldHeader } from '../level/worldMeta';
import {
  STEAM_ACHIEVEMENTS,
  mergeSteamProgressIntoCloudEnvelope,
  recordCoinCollected,
  recordEnemyStomped,
  recordKeyCollected,
  recordPSwitchActivated,
  recordStageClear,
  recordWonderCoinCollected,
  recordWonderSeedCollected,
  syncSteamProgressFromCloudEnvelope,
  updateGameRichPresence,
} from '../platform/steamProgress';
import { shouldRegisterServiceWorker } from '../platform/bridge';
import { GpuPerfOverlay } from './gpuProfiler';
import { resolveLevelBiomeId } from '../themes/registry';
import type { HudUI, CampaignWorldTabInfo, DrawerTabId, TouchMode } from '../ui/hud';
import { createThemeColorSync } from '../ui/themeColorSync';
import { formatEnemyStompPopup, projectWorldToScreenWithCamera } from './shellHelpers';
import { buildStudioCarryOverHref, parseBloodLaunchParams } from './urlParams';
import {
  M15_EXT3D_BYTES,
  WEB_INPUT_PACKET_EX_BYTES,
  allocM15Scratch,
  attachWebInputListeners,
  createM15WebRenderer,
  freeM15Scratch,
  readM15CompressedTexDescs,
  readM15Ext3D,
  readM15MeshDescs,
  readM15Shader2DDescs,
  readM15Shader2DDraws,
  readM15Shader3DDescs,
  readM15Shader3DDraws,
  readM15SkinBindings,
  readM15SkinMeshDescs,
  readM15TangentMeshDescs,
  type M15Limits,
  type M15Scratch,
  type M15WebRenderer,
  type WasmBlock,
} from './fletch/bridge.mjs';

const FLAG_IN_STUDIO = 1;
const FLAG_PAUSED = 2;
const FLAG_WONDER_ACTIVE = 16;
const FLAG_CLOUD_DIRTY = 64;
const FLAG_CLIPBOARD_DIRTY = 128;
const FLAG_DOWNLOAD_DIRTY = 256;
const FLAG_IN_WATER = 1024;
const FLAG_SFX_BRIDGE_CREAK = 2048;
const FLAG_SFX_FLOAT_CRUMBLE = 4096;
const FLAG_SFX_AXE_WHOOSH = 1048576;
const FLAG_SFX_FLAME_ERUPT = 2097152;
const FLAG_SFX_FISH_BREACH = 4194304;
const FLAG_SFX_BIRD_CHIRP = 8388608;
const FLAG_SFX_SPIDER_HOP = 16777216;
const FLAG_SFX_SAW_NEAR = 33554432;

const CLOUD_KEY = 'smw_blood_cloud_v2';
const MAX_C3D_DESCS = 16;
const MAX_C3D_DRAWS = 512;
const MAX_C3D_SRC = 1048576;
const MAX_C2D_DESCS = 8;
const MAX_C2D_DRAWS = 16;
const MAX_C2D_SRC = 524288;
const MAX_TANG_DESCS = 256;
const MAX_TANG_FLOATS = 524288;
const MAX_MESH_DESCS = 256;
const MAX_MESH_VERTS = 65536;
const MAX_MESH_INDICES = 262144;
const MAX_COMP_TEX_DESCS = 64;
const MAX_COMP_TEX_DESCS_CAP = 512;
const MAX_LEVEL_URL_BYTES = 524288;
const WARM_COMP_TEX_BYTES = 24 * 1024 * 1024;
const INIT_SKIN_DESCS = 64;
const INIT_SKIN_VERTS = 16384;
const INIT_SKIN_PALS = 32;
const INIT_SKIN_BINDS = 256;
const MAX_IO_BYTES = 65536;

function extractGpuErrorMessage(ev: unknown): string {
  if (typeof ev === 'string') return ev;
  if (ev && typeof ev === 'object' && 'error' in ev) {
    const err = (ev as { error?: unknown }).error;
    if (err && typeof err === 'object' && 'message' in err) {
      return String((err as { message?: unknown }).message || err);
    }
    return String(err ?? 'WebGPU uncapturederror');
  }
  return String(ev || 'WebGPU uncapturederror');
}

export function isIosWebKit(nav?: { userAgent?: string; maxTouchPoints?: number }): boolean {
  const n = nav ?? (typeof navigator !== 'undefined' ? navigator : undefined);
  if (!n) return false;
  const ua = n.userAgent ?? '';
  if (/iPad|iPhone|iPod/i.test(ua)) return true;
  return /Macintosh/i.test(ua) && (n.maxTouchPoints ?? 0) > 1;
}

export function resolvePreferredWebBackend(
  urlParam: string | null,
  webgpuUnavailable: boolean,
  iosWebKit: boolean,
): 'auto' | 'webgpu' | 'webgl2' {
  if (urlParam === 'webgpu') return 'webgpu';
  if (urlParam === 'webgl2') return 'webgl2';
  if (webgpuUnavailable || iosWebKit) return 'webgl2';
  return 'auto';
}

const LIMITS: M15Limits = {
  maxV3: 65536,
  maxI3: 196608,
  maxD3: 256,
  maxU3: 256,
  maxV2: 49152,
  maxI2: 147456,
  maxD2: 1024,
  maxTd: 64,
  maxTp: 262144,
  maxSd3: 256,
  maxD3x: 512,
  maxInst: 2048,
  maxD2x: 1024,
  maxRtd: 24,
  maxPfx: 32,
};

interface MangoWasmExports extends Record<string, unknown> {
  memory: WebAssembly.Memory;
  __wasm_call_ctors?: () => void;
  blood_alloc: (bytes: number, align: number) => number;
  blood_free: (ptr: number, bytes: number) => void;
  mango_web_create: (w: number, h: number, startStudio: number, compTexMask: number) => bigint;
  mango_web_destroy: (handle: bigint) => number;
  mango_web_resize: (handle: bigint, w: number, h: number) => number;
  mango_web_invalidate_gpu_caches?: (handle: bigint) => number;
  mango_web_load_campaign_json: (handle: bigint, ptr: number, len: number) => number;
  mango_web_select_stage: (handle: bigint, ptr: number, len: number) => number;
  mango_web_import_level: (handle: bigint, ptr: number, len: number) => number;
  mango_web_load_glb: (handle: bigint, keyPtr: number, keyLen: number, animated: number, ptr: number, len: number) => number;
  mango_web_load_texture_rgba: (
    handle: bigint,
    keyPtr: number,
    keyLen: number,
    w: number,
    h: number,
    srgb: number,
    ptr: number,
    len: number,
  ) => number;
  mango_web_set_studio_mode: (handle: bigint, inStudio: number) => number;
  mango_web_set_qa_camera: (
    handle: bigint,
    active: number,
    camX: number,
    playerXPx: number,
    playerYPx: number,
  ) => number;
  mango_web_set_qa_wonder: (handle: bigint, mix: number) => number;
  mango_web_get_player_x: (handle: bigint) => number;
  mango_web_get_player_y?: (handle: bigint) => number;
  mango_web_set_ui_overlay: (handle: bigint, enabled: number) => number;
  mango_web_set_reduced_shake: (handle: bigint, enabled: number) => number;
  mango_web_set_graphics_options: (
    handle: bigint,
    qualityTier: number,
    gtao: number,
    dof: number,
    bloom: number,
  ) => number;
  mango_web_set_paused: (handle: bigint, paused: number) => number;
  mango_web_restart_stage: (handle: bigint) => number;
  mango_web_set_lighting_mood: (handle: bigint, presetIdx: number) => number;
  mango_web_set_studio_viewport: (handle: bigint, playing: number, panXPx: number, debugOverlay: number) => number;
  mango_web_set_studio_wonder_preview?: (handle: bigint, enabled: number) => number;
  mango_web_set_studio_timescale?: (handle: bigint, scale: number) => number;
  mango_web_step_studio_frame?: (handle: bigint) => number;
  mango_web_start_playtest_at?: (handle: bigint, xPx: number, yPx: number, debugOverlay: number) => number;
  mango_web_get_hud_state: (handle: bigint, outF32Ptr: number, outF32Cap: number, outU32Ptr: number, outU32Cap: number) => number;
  mango_web_load_cloud_save: (handle: bigint, ptr: number, len: number) => number;
  mango_web_set_epoch_ms?: (handle: bigint, epochMs: number) => number;
  mango_web_take_cloud_save: (handle: bigint, outPtr: number, outLen: number) => number;
  mango_web_push_text: (handle: bigint, ptr: number, len: number) => number;
  mango_web_take_clipboard: (handle: bigint, outPtr: number, outLen: number) => number;
  mango_web_take_download_meta: (handle: bigint, outPtr: number, outLen: number) => number;
  mango_web_take_download_bytes: (handle: bigint, outPtr: number, outLen: number) => number;
  mango_web_export_gpu_meshes: (
    handle: bigint,
    descPtr: number,
    descCap: number,
    vertsPtr: number,
    vertsCap: number,
    idxPtr: number,
    idxCap: number,
    cntPtr: number,
    cntCap: number,
  ) => number;
  mango_web_export_compressed_textures: (
    handle: bigint,
    descPtr: number,
    descCap: number,
    bytesPtr: number,
    bytesCap: number,
  ) => number;
  mango_web_export_ext_3d_palette?: (
    handle: bigint,
    outExtPtr: number,
    outExtCap: number,
    outIdxPtr: number,
    outIdxCap: number,
  ) => number;
  mango_web_export_skins_3d?: (
    handle: bigint,
    meshDescPtr: number,
    meshDescCap: number,
    jointsPtr: number,
    jointsCap: number,
    weightsPtr: number,
    weightsCap: number,
    palPtr: number,
    palCap: number,
    bindPtr: number,
    bindCap: number,
    cntPtr: number,
    cntCap: number,
  ) => number;
  mango_web_step_and_render: (
    handle: bigint,
    inpPtr: number,
    dt: number,
    v3p: number, v3c: number, i3p: number, i3c: number, d3p: number, d3c: number, u3p: number, u3c: number,
    v2p: number, v2c: number, i2p: number, i2c: number, d2p: number, d2c: number,
    tdp: number, tdc: number, tpp: number, tpc: number, hdrp: number,
    sd3p: number, sd3c: number, d3xp: number, d3xc: number, instp: number, instc: number,
    d2xp: number, d2xc: number, rtdp: number, rtdc: number, pfxp: number, pfxc: number,
    envp: number, skyp: number, ehdrp: number,
    ext3p: number,
    c3dp: number, c3dc: number, c3rp: number, c3rc: number, c3sp: number, c3sc: number,
    c2dp: number, c2dc: number, c2rp: number, c2rc: number, c2sp: number, c2sc: number,
    v3tp: number, v3tc: number, tmdp: number, tmdc: number, tmtp: number, tmtc: number, tcp: number, tcc: number,
    stp: number, stc: number,
  ) => number;
}

export interface BloodWebQaApi {
  ready: boolean;
  backend: 'webgpu' | 'webgl2' | 'none';
  wasmBytes: number;
  fps: number;
  avgFrameMs: number;
  drsScale: number;
  coldStartMs: number;
  modelsLoaded: number;
  skinnedLoaded: number;
  texturesLoaded: number;
  stageId: string;
  biome: number;
  inStudio: boolean;
  paused: boolean;
  coins: number;
  totalCoins: number;
  hearts: number;
  wonderCoins: number;
  wonderMix: number;
  wonderActive: boolean;
  wonderSeedCollected: boolean;
  score: number;
  lives: number;
  playerX: number;
  playerY: number;
  wasmMemoryBytes: number;
  meshSyncCount: number;
  texSyncCount: number;
  graphicsOptions: { quality: GameSettings['quality']; gtao: boolean; dof: boolean; bloom: boolean };
  errors: string[];
  selectStage: (stageId: string) => Promise<boolean>;
  setStudioMode: (inStudio: boolean) => void;
  setQaCamera: (active: boolean, camX: number, playerXPx: number, playerYPx: number) => void;
  setQaWonder: (mix: number) => void;
  setGraphicsOptions: (
    opts: Partial<{ quality: GameSettings['quality']; gtao: boolean; dof: boolean; bloom: boolean }>,
  ) => boolean;
  setLoopPaused?: (paused: boolean) => void;
  toggleGpuPerfOverlay?: () => boolean;
  getAudioDiagnostics?: () => BloodWebAudioDiagnostics;
  waitFrames: (count: number) => Promise<void>;
  getCanvasSize: () => { width: number; height: number };
}

declare global {
  interface Window {
    __SMW_BLOOD_WEB__?: BloodWebQaApi;
  }
}

export interface BloodHudSnapshot {
  timerSec: number;
  progress01: number;
  playerXPx: number;
  playerYPx: number;
  parTimeSec: number;
  starPowerSec: number;
  pSwitchSec: number;
  playtestTimeSec: number;
  camX: number;
  wonderMix: number;
  playerVx: number;
  playerVy: number;
  hearts: number;
  maxHearts: number;
  coins: number;
  totalCoins: number;
  wonderCoins: number;
  totalWonderCoins: number;
  greenStars: number;
  activeWorld: number;
  activePhase: number;
  score: number;
  lives: number;
  paused: boolean;
  victory: boolean;
  gameOver: boolean;
  wonderActive: boolean;
  wonderSeedCollected: boolean;
  checkpointActive: boolean;
  hasKey: boolean;
  noDamage: boolean;
  playtestGoalReached: boolean;
  inPlaytest: boolean;
  wonderBudsBloomed: number;
  yellowStars: number;
  stomps: number;
  lastBudReward: number;
  bloomHopCount: number;
  playtestDeaths: number;
  playtestLastDeathXPx: number;
  playtestLastDeathYPx: number;
  playtestLastDeathPit: boolean;
  grounded: boolean;
  keysCollected: number;
  totalKeys: number;
  pSwitchesTriggered: number;
  coyoteTimer: number;
  jumpBufferTimer: number;
  camEyeX: number;
  camEyeY: number;
  camEyeZ: number;
  camTgtX: number;
  camTgtY: number;
  camFovy: number;
  playtestStepCount: number;
  playtestFramePaused: boolean;
  waterfallIntensity: number;
  waterfallPan: number;
  sawIntensity: number;
  sawPan: number;
  eventPan: number;
  surfaceIdx: number;
  microCueMask: number;
}

export interface BloodWebController {
  qa: BloodWebQaApi;
  audio: BloodWebAudio;
  importLevelJson: (json: string) => boolean;
  setStudioViewport: (
    playing: boolean,
    panXPx: number,
    debugOverlay: boolean,
    cameraPresetIdx?: number,
    snapCam?: boolean,
    zoomMul?: number,
  ) => void;
  startPlaytestAt: (xPx: number, yPx: number, debugOverlay: boolean) => void;
  setStudioWonderPreview: (enabled: boolean) => void;
  setStudioTimeScale: (scale: number) => void;
  stepStudioSingleFrame: () => void;
  setLightingMood: (presetIdx: number) => void;
  getHudSnapshot: () => BloodHudSnapshot;
  captureCanvasSnapshot: (w?: number, h?: number) => string | null;
  getRenderStats: () => {
    calls: number;
    tris: number;
    geometries: number;
    textures: number;
    programs: number;
    contextLost: boolean;
  };
  resizeNow: () => void;
  dispose: () => void;
}

export interface BootOptions {
  startInStudio: boolean;
  basePath?: string;
  canvas?: HTMLCanvasElement;
  disableWasmUiOverlay?: boolean;
  onError?: (title: string, message: string) => void;
  onReady?: (controller: BloodWebController) => void;
}

const SETTINGS_KEY = 'smw_settings_v2';
const VOLUMES_KEY = 'super_mango_audio_v1';
const LEGACY_VOLUMES_KEY = 'smw_audio_volumes_v1';
const WORLD1_RECORDS_KEY = 'smw_world1_records_v1';
const LEGACY_RECORD_KEY = 'smw_record_sunpetal_meadow_v2';
const CUSTOM_RECORDS_KEY = 'smw_custom_records_v1';
const DEFAULT_VOLUMES: Record<AudioVolumeChannel, number> = {
  master: 0.78,
  music: 0.36,
  sfx: 0.9,
  ambience: 0.24,
};
const RANK_ORDER: Record<'S' | 'A' | 'B' | 'C', number> = { C: 1, B: 2, A: 3, S: 4 };
const CANONICAL_ACTION_KEYS: Record<InputAction, string> = {
  left: 'ArrowLeft',
  right: 'ArrowRight',
  up: 'ArrowUp',
  down: 'ArrowDown',
  jump: 'Space',
  run: 'ShiftLeft',
};
const DEFAULT_WASM_GAMEPLAY_KEYS = new Set<string>([
  'KeyA',
  'KeyD',
  'KeyW',
  'KeyS',
  'ArrowLeft',
  'ArrowRight',
  'ArrowUp',
  'ArrowDown',
  'Space',
  'ShiftLeft',
  'ShiftRight',
]);
const GAMEPAD_ACTIONS: readonly InputAction[] = ['left', 'right', 'up', 'down', 'jump', 'run'];

function isPadButtonDown(gp: Gamepad, idx: number): boolean {
  const b = gp.buttons[idx];
  return Boolean(b && (b.pressed || b.value > 0.5));
}

let connectedGamepadCount = -1;
const EMPTY_GAMEPADS: Gamepad[] = [];
const gamepadPollScratch: Gamepad[] = [];

if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
  window.addEventListener('gamepadconnected', () => {
    connectedGamepadCount = Math.max(1, connectedGamepadCount + 1);
  });
  window.addEventListener('gamepaddisconnected', () => {
    connectedGamepadCount = -1; // Re-probe once on next check to sync exact count
  });
}

function getConnectedGamepads(): Gamepad[] {
  if (typeof navigator === 'undefined' || typeof navigator.getGamepads !== 'function') return EMPTY_GAMEPADS;
  if (connectedGamepadCount === 0) return EMPTY_GAMEPADS;
  const pads = navigator.getGamepads();
  if (!pads) {
    connectedGamepadCount = 0;
    return EMPTY_GAMEPADS;
  }
  gamepadPollScratch.length = 0;
  for (let i = 0; i < pads.length; i += 1) {
    const p = pads[i];
    if (p && p.connected) gamepadPollScratch.push(p);
  }
  connectedGamepadCount = gamepadPollScratch.length;
  return gamepadPollScratch.length === 0 ? EMPTY_GAMEPADS : gamepadPollScratch;
}

function getFirstConnectedGamepad(): Gamepad | null {
  return getConnectedGamepads()[0] ?? null;
}

function getPrimaryConnectedGamepadName(pads?: Gamepad[]): string | null {
  const gp = pads ? (pads[0] ?? null) : getFirstConnectedGamepad();
  if (!gp) return null;
  return gp.id?.trim() || 'Controller';
}

function triggerGamepadRumble(durationMs = 70, weak = 0.25, strong = 0.45): void {
  const safeDur = Math.max(0, Math.min(2000, Number.isFinite(durationMs) ? durationMs : 0));
  const safeWeak = Math.max(0, Math.min(1, Number.isFinite(weak) ? weak : 0));
  const safeStrong = Math.max(0, Math.min(1, Number.isFinite(strong) ? strong : 0));
  if (safeDur <= 0) return;
  try {
    const pads = getConnectedGamepads();
    for (let i = 0; i < pads.length; i += 1) {
      const gp = pads[i] as Gamepad & {
        vibrationActuator?: {
          playEffect?: (
            type: string,
            params: { duration: number; weakMagnitude: number; strongMagnitude: number },
          ) => Promise<unknown> | undefined;
        };
      };
      if (!gp.vibrationActuator) continue;
      gp.vibrationActuator
        .playEffect?.('dual-rumble', {
          duration: safeDur,
          weakMagnitude: safeWeak,
          strongMagnitude: safeStrong,
        })
        ?.catch?.(() => {});
    }
  } catch {
    // ignore unsupported browsers
  }
}

function isSafeRecordKey(k: string): boolean {
  return Boolean(k) && k !== '__proto__' && k !== 'constructor' && k !== 'prototype';
}

function loadRecordMap(key: string): Map<string, StageRecord> {
  const out = new Map<string, StageRecord>();
  const raw = loadJsonStorage<unknown>(key, null);
  if (!isPlainRecord(raw)) return out;
  for (const [k, v] of Object.entries(raw)) {
    if (isSafeRecordKey(k) && isPlainRecord(v)) {
      out.set(k, v as StageRecord);
    }
  }
  return out;
}

function saveRecordMap(key: string, map: Map<string, StageRecord>): void {
  saveJsonStorage(key, Object.fromEntries(map.entries()));
}
const VALID_LIGHTING_PRESETS = new Set<string>([
  'sunny',
  'misty_dawn',
  'golden_hour',
  'twilight_dusk',
  'alpenglow_sunset',
]);

function isPlainRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

const LIGHTING_PRESET_INDEX: Record<string, number> = {
  sunny: 0,
  misty_dawn: 1,
  golden_hour: 2,
  twilight_dusk: 3,
  alpenglow_sunset: 4,
};

const EMPTY_HUD_SNAPSHOT: BloodHudSnapshot = {
  timerSec: 0,
  progress01: 0,
  playerXPx: 0,
  playerYPx: 0,
  parTimeSec: 28,
  starPowerSec: 0,
  pSwitchSec: 0,
  playtestTimeSec: 0,
  camX: 4.35,
  wonderMix: 0,
  playerVx: 0,
  playerVy: 0,
  hearts: 3,
  maxHearts: 3,
  coins: 0,
  totalCoins: 14,
  wonderCoins: 0,
  totalWonderCoins: 3,
  greenStars: 0,
  activeWorld: 1,
  activePhase: 1,
  score: 0,
  lives: 3,
  paused: false,
  victory: false,
  gameOver: false,
  wonderActive: false,
  wonderSeedCollected: false,
  checkpointActive: false,
  hasKey: false,
  noDamage: true,
  playtestGoalReached: false,
  inPlaytest: false,
  wonderBudsBloomed: 0,
  yellowStars: 0,
  stomps: 0,
  lastBudReward: 0,
  bloomHopCount: 0,
  playtestDeaths: 0,
  playtestLastDeathXPx: 0,
  playtestLastDeathYPx: 0,
  playtestLastDeathPit: false,
  grounded: true,
  keysCollected: 0,
  totalKeys: 0,
  pSwitchesTriggered: 0,
  coyoteTimer: 0,
  jumpBufferTimer: 0,
  camEyeX: 0,
  camEyeY: 5.6,
  camEyeZ: 13,
  camTgtX: 4.35,
  camTgtY: 2.4,
  camFovy: 28,
  playtestStepCount: 0,
  playtestFramePaused: false,
  waterfallIntensity: 0,
  waterfallPan: 0,
  sawIntensity: 0,
  sawPan: 0,
  eventPan: 0,
  surfaceIdx: 0,
  microCueMask: 0,
};

const LEGACY_SANDBOX_STAGE_ID = '00_sandbox_01';
let loadedCampaignStages: LevelData[] = [];

function setLoadedCampaignStages(stages: LevelData[]): void {
  loadedCampaignStages = stages;
}

function findCampaignStageLoaded(key?: string | null): LevelData | null {
  if (!key) return null;
  const norm = key.trim().toLowerCase();
  if (!norm) return null;
  const targetId = normalizeStageParam(norm) ?? norm;
  for (const lvl of loadedCampaignStages) {
    if (lvl.id.toLowerCase() === targetId || (lvl.phaseCode && lvl.phaseCode.toLowerCase() === norm)) {
      return lvl;
    }
  }
  return null;
}

function resolveBootStageId(stageParam?: string | null, worldParam?: string | null): string | null {
  const cleanStage = (stageParam ?? '').trim();
  if (cleanStage) {
    return normalizeStageParam(cleanStage);
  }
  const cleanWorld = (worldParam ?? '').trim();
  if (cleanWorld) {
    const w = findCampaignWorldHeader(cleanWorld);
    return w ? `w${w.number}_p1` : null;
  }
  return null;
}

function buildCampaignWorldTabs(
  activeStageId: string,
  records: Map<string, StageRecord> = new Map(),
): CampaignWorldTabInfo[] {
  return CAMPAIGN_WORLD_HEADERS.map((w) => {
    const phases = loadedCampaignStages.filter(
      (p) => p.world === w.number || p.id.startsWith(`w${w.number}_`),
    );
    return {
      worldNumber: w.number,
      biome: w.biome,
      name: w.name,
      shortName: w.shortName,
      subtitle: w.subtitle,
      accentColor: w.accentColor,
      phases: phases.map((p) => ({
        id: p.id,
        selectKey: p.phaseCode || p.id,
        phaseCode: p.phaseCode || `${w.number}-1`,
        name: p.name,
        difficulty: p.difficulty || 1,
        parTime: p.par_time,
        screenCount: p.screen_count,
        defaultLighting: p.defaultLighting,
        wonderCoinsTotal: (p.wonder_coins || []).length,
        hasWonderSeedGoal: Boolean(p.wonder_seed),
        record: records.get(p.id) ?? null,
        active: p.id === activeStageId || p.phaseCode === activeStageId,
      })),
    };
  });
}

function getWorldAndPhaseForStage(stageId: string): {
  worldNum: number;
  worldName: string;
  phaseCode: string;
  name: string;
  difficulty: 1 | 2 | 3 | 4 | 5;
  defaultLighting: string;
  totalCoins: number;
  parTime: number;
  wonderCoinsTotal: number;
  hasWonderSeed: boolean;
  nextPhaseCode: string | null;
  nextPhaseName: string | null;
} {
  const norm = normalizeStageParam(stageId) ?? stageId;
  for (let i = 0; i < loadedCampaignStages.length; i += 1) {
    const p = loadedCampaignStages[i];
    if (p.id === norm || p.phaseCode === norm) {
      const worldNum = typeof p.world === 'number' && p.world >= 1 && p.world <= 7 ? p.world : biomeFromStageId(p.id) + 1;
      const w = CAMPAIGN_WORLD_HEADERS[worldNum - 1] ?? CAMPAIGN_WORLD_HEADERS[0];
      const nextPhase = loadedCampaignStages[i + 1] ?? null;
      return {
        worldNum: w.number,
        worldName: w.name,
        phaseCode: p.phaseCode || `${w.number}-1`,
        name: p.name,
        difficulty: (p.difficulty || 1) as 1 | 2 | 3 | 4 | 5,
        defaultLighting: p.defaultLighting || 'sunny',
        totalCoins: (p.coins || []).length,
        parTime: p.par_time,
        wonderCoinsTotal: (p.wonder_coins || []).length,
        hasWonderSeed: Boolean(p.wonder_seed),
        nextPhaseCode: nextPhase?.phaseCode ?? null,
        nextPhaseName: nextPhase?.name ?? null,
      };
    }
  }
  const worldNum = biomeFromStageId(norm) + 1;
  const w = CAMPAIGN_WORLD_HEADERS[worldNum - 1] ?? CAMPAIGN_WORLD_HEADERS[0];
  return {
    worldNum: w.number,
    worldName: w.name,
    phaseCode: `${w.number}-1`,
    name: 'Sunpetal Outskirts',
    difficulty: 1,
    defaultLighting: 'sunny',
    totalCoins: 14,
    parTime: 28,
    wonderCoinsTotal: 3,
    hasWonderSeed: false,
    nextPhaseCode: null,
    nextPhaseName: null,
  };
}

function allocBlk(e: MangoWasmExports, bytes: number): WasmBlock {
  const size = Math.max(16, bytes >>> 0);
  const p = e.blood_alloc(size, 16) >>> 0;
  if (!p) throw new Error(`blood_alloc(${size}) failed`);
  return { p, bytes: size };
}

function freeBlk(e: MangoWasmExports, b: WasmBlock | null): void {
  if (b && b.p) e.blood_free(b.p, b.bytes);
}

function withTempBytes<T>(e: MangoWasmExports, bytes: Uint8Array, fn: (ptr: number, len: number) => T): T {
  const blk = allocBlk(e, bytes.byteLength);
  try {
    new Uint8Array(e.memory.buffer, blk.p, bytes.byteLength).set(bytes);
    return fn(blk.p, bytes.byteLength);
  } finally {
    freeBlk(e, blk);
  }
}

function normalizeStageParam(raw: string | null): string | null {
  if (!raw) return null;
  const s = raw.trim().toLowerCase();
  if (!s) return null;
  if (/^[1-7]-[1-5]$/.test(s)) return `w${s[0]}_p${s[2]}`;
  if (/^w[1-7]_p[1-5]$/.test(s)) return s;
  if (s === LEGACY_SANDBOX_STAGE_ID) return 'w1_p5';
  if (/^[1-5]$/.test(s)) return `w1_p${s}`;
  const world = findCampaignWorldHeader(s);
  if (world) return `w${world.number}_p1`;
  return null;
}

function biomeFromStageId(stageId: string): number {
  const m = /^w([1-7])_p[1-5]$/.exec(stageId);
  return m ? Math.max(0, Math.min(6, Number(m[1]) - 1)) : 0;
}

function resolveUrl(basePath: string, rel: string): string {
  if (rel.startsWith('./')) return `${basePath}${rel.slice(2)}`;
  return `${basePath}${rel}`;
}

function setLoadingProgress(pct: number, text: string): void {
  const fill = document.getElementById('loading-bar-fill');
  if (fill) fill.style.width = `${Math.max(0, Math.min(100, pct))}%`;
  const status = document.getElementById('loading-status');
  if (status) status.textContent = text;
}

function hideLoadingScreen(): void {
  const el = document.getElementById('loading-screen');
  if (!el) return;
  el.classList.add('fade-out');
  el.style.opacity = '0';
  el.style.pointerEvents = 'none';
  window.setTimeout(() => el.remove(), 350);
}

function showFallback(title: string, message: string, onError?: (t: string, m: string) => void): void {
  onError?.(title, message);
  const el = document.getElementById('webgl-fallback');
  if (el) {
    el.classList.remove('hidden');
    el.style.display = 'flex';
    const t = el.querySelector('.win-modal-title');
    if (t) t.textContent = title;
    const s = el.querySelector('.win-modal-stats');
    if (s) s.textContent = message;
  }
}

function installTouchControls(
  inputState: { keys: Set<string>; pressed: Set<string> },
  visible: boolean,
): HTMLElement | null {
  if (!visible || !window.matchMedia('(pointer: coarse)').matches) return null;
  const bar = document.createElement('div');
  bar.id = 'blood-touch-controls';
  bar.style.cssText =
    'position:fixed;inset:auto 0 max(12px,env(safe-area-inset-bottom)) 0;display:flex;justify-content:space-between;align-items:flex-end;padding:0 16px;pointer-events:none;z-index:20;user-select:none;-webkit-user-select:none;';
  const makeBtn = (label: string, code: string, size = 56) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = label;
    b.setAttribute('aria-label', label);
    b.style.cssText = `width:${size}px;height:${size}px;border-radius:999px;border:2px solid rgba(255,255,255,0.65);background:rgba(16,24,40,0.52);color:#fff;font:700 20px/1 system-ui,sans-serif;pointer-events:auto;touch-action:none;backdrop-filter:blur(6px);`;
    const down = (ev: PointerEvent) => {
      ev.preventDefault();
      if (!inputState.keys.has(code)) inputState.pressed.add(code);
      inputState.keys.add(code);
      b.style.background = 'rgba(245,197,66,0.75)';
    };
    const up = (ev: PointerEvent) => {
      ev.preventDefault();
      inputState.keys.delete(code);
      b.style.background = 'rgba(16,24,40,0.52)';
    };
    b.addEventListener('pointerdown', down);
    b.addEventListener('pointerup', up);
    b.addEventListener('pointercancel', up);
    b.addEventListener('pointerleave', up);
    return b;
  };
  const left = document.createElement('div');
  left.style.cssText = 'display:flex;gap:10px;';
  left.append(makeBtn('◀', 'ArrowLeft'), makeBtn('▶', 'ArrowRight'));
  const right = document.createElement('div');
  right.style.cssText = 'display:flex;gap:10px;align-items:center;';
  right.append(makeBtn('▼', 'ArrowDown', 48), makeBtn('▲', 'Space', 64));
  bar.append(left, right);
  document.body.appendChild(bar);
  return bar;
}

export async function bootBloodWeb(opts: BootOptions): Promise<void> {
  const bootT0 = performance.now();
  const basePath = opts.basePath ?? './';
  const errors: string[] = [];
  const launchParams = parseBloodLaunchParams(window.location.search, window.location.hash);
  const preferredBackend: 'auto' | 'webgpu' | 'webgl2' = launchParams.backend;
  const preferredParam = launchParams.backend === 'auto' ? null : launchParams.backend;
  const requestedStage =
    launchParams.stage || launchParams.world
      ? resolveBootStageId(launchParams.stage, launchParams.world)
      : null;
  const requestedLevel = launchParams.level;
  const requestedPack = launchParams.pack;
  const requestedEditKey = launchParams.editKey;
  let verifyCreatorOwnershipFn:
    | ((seal: unknown, editKey?: string | null) => { isCreator: boolean; sealed: boolean })
    | null = null;
  if (requestedEditKey && !opts.startInStudio) {
    void import('../level/creatorAuth').then((mod) => {
      verifyCreatorOwnershipFn = mod.verifyCreatorOwnership as typeof verifyCreatorOwnershipFn;
      mod.stripEditKeyFromWindowUrl();
    });
  }
  const shotParam = launchParams.shot;

  const initialCanvas = opts.canvas ?? (document.getElementById('game-canvas') as HTMLCanvasElement | null);
  if (!initialCanvas) {
    showFallback('Canvas Missing', 'Game canvas element could not be initialized.', opts.onError);
    return;
  }
  let activeCanvas: HTMLCanvasElement = initialCanvas;
  const iosWebKit = isIosWebKit();
  let webgpuUnavailable = false;
  let fallbackInFlight = false;
  let glContextLost = false;
  let pendingContextRestore = false;
  let gpuErrorCount = 0;
  let earlyDeviceLostReason: string | null = null;
  let earlyGpuErrorMessage: string | null = null;
  let renderedFrameCount = 0;
  const effectivePreferredBackend = (): 'auto' | 'webgpu' | 'webgl2' =>
    resolvePreferredWebBackend(preferredParam, webgpuUnavailable, iosWebKit);

  const qa: BloodWebQaApi = {
    ready: false,
    backend: 'none',
    wasmBytes: 0,
    fps: 0,
    avgFrameMs: 0,
    drsScale: 1,
    coldStartMs: 0,
    modelsLoaded: 0,
    skinnedLoaded: 0,
    texturesLoaded: 0,
    stageId: requestedStage ?? 'w1_p1',
    biome: requestedStage ? biomeFromStageId(requestedStage) : 0,
    inStudio: opts.startInStudio,
    paused: false,
    coins: 0,
    totalCoins: 0,
    hearts: 3,
    wonderCoins: 0,
    wonderMix: 0,
    wonderActive: false,
    wonderSeedCollected: false,
    score: 0,
    lives: 3,
    playerX: 0,
    playerY: 0,
    wasmMemoryBytes: 0,
    meshSyncCount: 0,
    texSyncCount: 0,
    graphicsOptions: { quality: 'ultra', gtao: true, dof: true, bloom: true },
    errors,
    selectStage: async () => false,
    setStudioMode: () => {},
    setQaCamera: () => {},
    setQaWonder: () => {},
    setGraphicsOptions: () => false,
    waitFrames: async () => {},
    getCanvasSize: () => ({ width: activeCanvas.width, height: activeCanvas.height }),
  };
  window.__SMW_BLOOD_WEB__ = qa;

  let renderer: M15WebRenderer | null = null;
  let exportsObj: MangoWasmExports | null = null;
  let scratch: M15Scratch | null = null;
  let handle = 0n;
  let disposed = false;
  let loopPaused = false;
  let rafId = 0;
  let deferredSwRegister: (() => void) | null = null;

  const extraBlks: WasmBlock[] = [];
  const audio = new BloodWebAudio(basePath);
  const encoder = new TextEncoder();
  const decoder = new TextDecoder();

  const trackBlk = (e: MangoWasmExports, bytes: number): WasmBlock => {
    const b = allocBlk(e, bytes);
    extraBlks.push(b);
    return b;
  };

  const fetchMaybeGzipped = async (url: string, label: string): Promise<ArrayBuffer> => {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`Failed to fetch ${label} (${res.status})`);
    if (url.endsWith('.gz') && res.body && typeof DecompressionStream === 'function') {
      const ce = (res.headers.get('content-encoding') || '').toLowerCase();
      if (!ce.includes('gzip')) {
        // Stream directly without res.clone() (avoids teeing the entire compressed payload in RAM).
        const decompressed = res.body.pipeThrough(new DecompressionStream('gzip'));
        return await new Response(decompressed).arrayBuffer();
      }
    }
    const buf = await res.arrayBuffer();
    const u8 = new Uint8Array(buf);
    if (u8.byteLength >= 2 && u8[0] === 0x1f && u8[1] === 0x8b) {
      if (typeof DecompressionStream !== 'function') {
        throw new Error(`Browser lacks DecompressionStream needed to decode ${label}`);
      }
      const stream = new Blob([buf]).stream().pipeThrough(new DecompressionStream('gzip'));
      return new Response(stream).arrayBuffer();
    }
    return buf;
  };

  const instantiateMaybeGzippedWasm = async (
    url: string,
  ): Promise<{ instance: WebAssembly.Instance; rawBytes: number }> => {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`Failed to fetch ${url} (${res.status})`);
    const ce = (res.headers.get('content-encoding') || '').toLowerCase();
    const clen = Number(res.headers.get('content-length') || 0);
    if (
      url.endsWith('.gz') &&
      !ce.includes('gzip') &&
      res.body &&
      typeof DecompressionStream === 'function' &&
      typeof WebAssembly.instantiateStreaming === 'function'
    ) {
      // Pipe directly from native C++ DecompressionStream into WebAssembly.instantiateStreaming
      // (no res.clone() tee buffer and no JS TransformStream chunk bounce on the main thread).
      const stream = res.body.pipeThrough(new DecompressionStream('gzip'));
      const wasmRes = new Response(stream, { headers: { 'Content-Type': 'application/wasm' } });
      const { instance } = await WebAssembly.instantiateStreaming(wasmRes, {});
      return { instance, rawBytes: clen > 0 ? clen : 0 };
    }
    const buf = await res.arrayBuffer();
    const u8 = new Uint8Array(buf);
    let wasmBytes = buf;
    if (u8.byteLength >= 2 && u8[0] === 0x1f && u8[1] === 0x8b) {
      if (typeof DecompressionStream !== 'function') {
        throw new Error(`Browser lacks DecompressionStream needed to decode ${url}`);
      }
      const stream = new Blob([buf]).stream().pipeThrough(new DecompressionStream('gzip'));
      wasmBytes = await new Response(stream).arrayBuffer();
    }
    const { instance } = await WebAssembly.instantiate(wasmBytes, {});
    return { instance, rawBytes: wasmBytes.byteLength };
  };

  const fetchModelPackEntries = async (
    packRelUrl: string,
    fallbackDefs: readonly ModelAssetDef[],
  ): Promise<PackedModelEntry[]> => {
    try {
      const packBuf = await fetchMaybeGzipped(resolveUrl(basePath, packRelUrl), packRelUrl);
      return unpackModelPack(packBuf);
    } catch {
      const loaded = await Promise.all(
        fallbackDefs.map(async (def): Promise<PackedModelEntry | null> => {
          try {
            const res = await fetch(resolveUrl(basePath, def.url));
            if (!res.ok) throw new Error(`model HTTP ${res.status}`);
            const bytes = new Uint8Array(await res.arrayBuffer());
            return { key: def.key, animated: def.animated, bytes };
          } catch (err) {
            errors.push(`model ${def.key}: ${err instanceof Error ? err.message : String(err)}`);
            return null;
          }
        }),
      );
      return loaded.filter((x): x is PackedModelEntry => x !== null);
    }
  };

  const preloadTextureBatch = (
    defs: readonly TextureAssetDef[],
    skipKeys?: ReadonlySet<string>,
  ): Promise<Array<{ def: TextureAssetDef; img: DecodedRgbaImage | null } | null>> => {
    const cache = new Map<string, Promise<DecodedRgbaImage | null>>();
    for (const def of defs) {
      if (def.procedural || def.deriveHeight || def.swizzleMaskToGltfMr || def.swizzleGreyscaleRoughToGltfMr) continue;
      if (skipKeys?.has(def.key)) continue;
      const flipY = def.flipY !== false;
      const cacheKey = `${def.url}|${flipY ? 1 : 0}`;
      if (!cache.has(cacheKey)) {
        const url = resolveUrl(basePath, def.url);
        cache.set(
          cacheKey,
          decodeWebpToRgba(url, flipY, false, false, false).catch((err) => {
            errors.push(`texture ${def.key}: ${err instanceof Error ? err.message : String(err)}`);
            return null;
          }),
        );
      }
    }
    return Promise.all(
      defs.map(async (def) => {
        if (skipKeys?.has(def.key)) return { def, img: null };
        try {
          if (def.procedural) {
            return { def, img: generateProceduralDetailNormal(def.procedural) };
          }
          const flipY = def.flipY !== false;
          const cacheKey = `${def.url}|${flipY ? 1 : 0}`;
          if (def.deriveHeight && cache.has(cacheKey)) {
            const baseImg = await cache.get(cacheKey)!;
            if (!baseImg) return null;
            return { def, img: { width: baseImg.width, height: baseImg.height, rgba: convertRgbaToLuminanceHeight(baseImg.rgba) } };
          }
          if (!def.deriveHeight && !def.swizzleMaskToGltfMr && !def.swizzleGreyscaleRoughToGltfMr && cache.has(cacheKey)) {
            const cached = await cache.get(cacheKey)!;
            return cached ? { def, img: cached } : null;
          }
          const img = await decodeWebpToRgba(
            resolveUrl(basePath, def.url),
            flipY,
            Boolean(def.deriveHeight),
            Boolean(def.swizzleMaskToGltfMr),
            Boolean(def.swizzleGreyscaleRoughToGltfMr),
          );
          return { def, img };
        } catch (err) {
          errors.push(`texture ${def.key}: ${err instanceof Error ? err.message : String(err)}`);
          return null;
        }
      }),
    );
  };

  try {
    setLoadingProgress(8, 'Loading Blood Wasm32 engine…');
    const mobileDevice = isMobileDevice();
    const initialSavedSettings = shotParam
      ? ({} as Partial<GameSettings> & { touchMode?: TouchMode })
      : loadJsonStorage<Partial<GameSettings> & { touchMode?: TouchMode }>(SETTINGS_KEY, {});
    const initialGfx = resolveDefaultGraphicsOptions(mobileDevice, Boolean(shotParam), initialSavedSettings);
    let activeQuality: GameSettings['quality'] = initialGfx.quality;
    let qualityManuallySet =
      Boolean(shotParam) ||
      initialSavedSettings.quality === 'balanced' ||
      initialSavedSettings.quality === 'high' ||
      initialSavedSettings.quality === 'ultra' ||
      initialSavedSettings.quality === 'cinematic';
    const drsEnabled = !shotParam && !opts.startInStudio;
    const drsGovernor = new BloodDrsGovernor({
      minScale: mobileDevice ? 0.75 : 0.72,
      maxScale: 1.0,
      step: 0.05,
      minAdjustIntervalMs: mobileDevice ? 600 : 900,
      warmupFrames: mobileDevice ? 15 : 30,
    });
    let cachedCanvasW = 1280;
    let cachedCanvasH = 720;
    const computeSize = () => {
      const host = activeCanvas.parentElement ?? activeCanvas;
      const rect = host.getBoundingClientRect();
      const rawW = opts.canvas ? rect.width || window.innerWidth : window.innerWidth || rect.width;
      const rawH = opts.canvas ? rect.height || window.innerHeight : window.innerHeight || rect.height;
      cachedCanvasW = rawW || 1280;
      cachedCanvasH = rawH || 720;
      const maxDpr = resolveMaxDpr(activeQuality, mobileDevice, Boolean(shotParam));
      const dpr = Math.min(Math.max(window.devicePixelRatio || 1, 1), maxDpr);
      const scale = drsEnabled ? drsGovernor.scale : 1;
      const maxEdgeCap = resolveMaxEdgeCap(activeQuality, mobileDevice, Boolean(shotParam), webgpuUnavailable);
      const { w, h } = computeScaledBackingSize(cachedCanvasW, cachedCanvasH, dpr, maxEdgeCap, scale);
      return { w, h, dpr };
    };
    let onDeviceLost: ((info: unknown) => void) | undefined;
    let onGpuError: ((message: string) => void) | undefined;
    const initSize = computeSize();

    // Parallel 5-track boot: Wasm streaming compile + campaign manifest + GPU init + World 1 assets + HudUI chunk.
    const disableOverlay = opts.disableWasmUiOverlay ?? true;
    const wasmUrl = `${basePath}wasm/mango_web.wasm.gz`;
    const campUrl = `${basePath}data/campaign_stages.json.gz`;
    const hudModPromise = !opts.startInStudio && disableOverlay ? import('../ui/hud') : null;
    const wasmInitPromise = instantiateMaybeGzippedWasm(wasmUrl);
    const campPromise = fetchMaybeGzipped(campUrl, campUrl);
    const rendererPromise = createM15WebRenderer({
      canvas: activeCanvas,
      width: initSize.w,
      height: initSize.h,
      preferredBackend: effectivePreferredBackend(),
      fallbackOnLost: false,
      rebuildOnContextRestored: false,
      onDeviceLost: (info) => {
        if (onDeviceLost) {
          onDeviceLost(info);
          return;
        }
        const msg =
          info && typeof info === 'object' && 'message' in info
            ? String((info as { message?: unknown }).message || 'device lost')
            : 'device lost';
        earlyDeviceLostReason = earlyDeviceLostReason ?? msg;
      },
      onUncapturedError: (ev) => {
        const msg = extractGpuErrorMessage(ev);
        if (onGpuError) {
          onGpuError(msg);
          return;
        }
        gpuErrorCount += 1;
        earlyGpuErrorMessage = earlyGpuErrorMessage ?? msg;
      },
    });
    const w1ModelsPromise = fetchModelPackEntries(WORLD1_MODEL_PACK_URL, WORLD1_MODELS);
    const w1TexturesPromise = preloadTextureBatch(WORLD1_TEXTURES);

    const [wasmResult, campBuf, initRenderer] = await Promise.all([wasmInitPromise, campPromise, rendererPromise]);
    qa.wasmBytes = wasmResult.rawBytes;
    const e = wasmResult.instance.exports as MangoWasmExports;
    exportsObj = e;
    if (typeof e.__wasm_call_ctors === 'function') e.__wasm_call_ctors();
    setLoadingProgress(32, 'Sculpting Sunpetal Meadow…');
    renderer = initRenderer;
    qa.backend = initRenderer.backend;
    if (initRenderer.backend === 'webgl2') webgpuUnavailable = true;

    scratch = allocM15Scratch(e, LIMITS);
    const inpBlk = trackBlk(e, WEB_INPUT_PACKET_EX_BYTES);
    const ext3Blk = trackBlk(e, M15_EXT3D_BYTES);
    const ext3PalBlk = trackBlk(e, 64 * M15_EXT3D_BYTES);
    const d3ExtIdxBlk = trackBlk(e, LIMITS.maxD3x * 4);
    const c3dDescBlk = trackBlk(e, MAX_C3D_DESCS * 40);
    const c3dDrawBlk = trackBlk(e, MAX_C3D_DRAWS * 1552);
    const c3dSrcBlk = trackBlk(e, MAX_C3D_SRC);
    const c2dDescBlk = trackBlk(e, MAX_C2D_DESCS * 32);
    const c2dDrawBlk = trackBlk(e, MAX_C2D_DRAWS * 368);
    const c2dSrcBlk = trackBlk(e, MAX_C2D_SRC);
    const v3tBlk = trackBlk(e, LIMITS.maxV3 * 16);
    const tmdBlk = trackBlk(e, MAX_TANG_DESCS * 16);
    const tmtBlk = trackBlk(e, MAX_TANG_FLOATS * 4);
    const tcBlk = trackBlk(e, 16);
    const statusBlk = trackBlk(e, 64);
    let mdescBlk = allocBlk(e, MAX_MESH_DESCS * 32);
    let mvertsBlk = allocBlk(e, MAX_MESH_VERTS * 36);
    let midxBlk = allocBlk(e, MAX_MESH_INDICES * 4);
    const mcntBlk = trackBlk(e, 16);
    let maxCompTexDescs = MAX_COMP_TEX_DESCS;
    let ctdBlk = allocBlk(e, maxCompTexDescs * 32);
    let ioBlk = allocBlk(e, MAX_IO_BYTES);
    const hudF32Blk = trackBlk(e, 112);
    const hudU32Blk = trackBlk(e, 112);
    const skinCntBlk = trackBlk(e, 16);
    const scrFixed = scratch;
    const emptyU8 = new Uint8Array(0);
    let cachedMemBuf: ArrayBufferLike = e.memory.buffer;
    let st0View = new Uint32Array(cachedMemBuf, statusBlk.p, 16);
    let ehdr0View = new Uint32Array(cachedMemBuf, scrFixed.ehdr.p, 16);
    let hdr0View = new Uint32Array(cachedMemBuf, scrFixed.hdr.p, 16);
    let tcView = new Uint32Array(cachedMemBuf, tcBlk.p, 4);
    let hudF32View = new Float32Array(cachedMemBuf, hudF32Blk.p, 28);
    let hudU32View = new Uint32Array(cachedMemBuf, hudU32Blk.p, 28);
    let mcntView = new Uint32Array(cachedMemBuf, mcntBlk.p, 4);
    let skinCntView = new Uint32Array(cachedMemBuf, skinCntBlk.p, 4);
    const ensureMemViews = () => {
      const buf = e.memory.buffer;
      if (cachedMemBuf === buf) return;
      cachedMemBuf = buf;
      st0View = new Uint32Array(buf, statusBlk.p, 16);
      ehdr0View = new Uint32Array(buf, scrFixed.ehdr.p, 16);
      hdr0View = new Uint32Array(buf, scrFixed.hdr.p, 16);
      tcView = new Uint32Array(buf, tcBlk.p, 4);
      hudF32View = new Float32Array(buf, hudF32Blk.p, 28);
      hudU32View = new Uint32Array(buf, hudU32Blk.p, 28);
      mcntView = new Uint32Array(buf, mcntBlk.p, 4);
      skinCntView = new Uint32Array(buf, skinCntBlk.p, 4);
    };
    let ctbBlk: WasmBlock = { p: 0, bytes: 0 };
    let skinDescBlk = allocBlk(e, INIT_SKIN_DESCS * 16);
    let skinJointBlk = allocBlk(e, INIT_SKIN_VERTS * 4);
    let skinWeightBlk = allocBlk(e, INIT_SKIN_VERTS * 16);
    let skinPalBlk = allocBlk(e, INIT_SKIN_PALS * 4096);
    let skinBindBlk = allocBlk(e, INIT_SKIN_BINDS * 12);

    const deferInitStage = !opts.startInStudio && Boolean(requestedPack || requestedLevel || (requestedStage && requestedStage !== 'w1_p1'));
    const createFlags = (opts.startInStudio ? 1 : 0) | 2 | (deferInitStage ? 4 : 0);
    handle = e.mango_web_create(initSize.w, initSize.h, createFlags, initRenderer.compressedTexMask);
    if (!handle) throw new Error('mango_web_create returned 0');
    e.mango_web_set_epoch_ms?.(handle, Date.now());
    e.mango_web_set_ui_overlay(handle, disableOverlay ? 0 : 1);

    // Hydrate CloudSave v2 from localStorage and sync dual progress stores bidirectionally
    try {
      const savedCloud = localStorage.getItem(CLOUD_KEY);
      if (savedCloud) syncSteamProgressFromCloudEnvelope(savedCloud);
      const mergedCloud = mergeSteamProgressIntoCloudEnvelope(savedCloud);
      withTempBytes(e, encoder.encode(mergedCloud), (p, n) => {
        e.mango_web_load_cloud_save(handle, p, n);
      });
    } catch {
      // Ignore storage errors in restricted contexts
    }

    // Load campaign stages JSON (all 35 stages, compact) & populate lightweight TS metadata table.
    const campBytes = new Uint8Array(campBuf);
    try {
      const parsedCamp = JSON.parse(decoder.decode(campBytes)) as {
        stages?: Array<{ id?: string; level?: LevelData }>;
      };
      if (Array.isArray(parsedCamp?.stages)) {
        const list: LevelData[] = [];
        for (const rec of parsedCamp.stages) {
          if (rec?.level && typeof rec.level === 'object') {
            list.push({ ...rec.level, id: rec.id || rec.level.id });
          }
        }
        setLoadedCampaignStages(list);
      }
    } catch {
      // Fall back to empty metadata table if manifest is malformed
    }
    const stageCount = withTempBytes(e, campBytes, (p, n) => e.mango_web_load_campaign_json(handle, p, n));
    if (stageCount < 35) errors.push(`Expected 35 campaign stages, got ${stageCount}`);

    // Track loaded lazy assets so each model/texture downloads at most once and failed loads retry after backoff.
    const loadedBiomes = new Set<number>();
    const loadedModelKeys = new Set<string>();
    const loadedTexKeys = new Set<string>();
    const biomeRetryAt = new Map<number, number>();
    let extraModelsLoaded = false;
    let extraModelsRetryAt = 0;
    let extraModelsPromise: Promise<boolean> | null = null;
    const biomePromises = new Map<number, Promise<void>>();

    let uploadKeyBlk: WasmBlock | null = null;
    let uploadPayloadBlk: WasmBlock | null = null;
    const ensureUploadKey = (bytes: Uint8Array): WasmBlock => {
      if (!uploadKeyBlk || uploadKeyBlk.bytes < bytes.byteLength) {
        if (uploadKeyBlk) freeBlk(e, uploadKeyBlk);
        uploadKeyBlk = allocBlk(e, Math.max(128, bytes.byteLength));
      }
      new Uint8Array(e.memory.buffer, uploadKeyBlk.p, bytes.byteLength).set(bytes);
      return uploadKeyBlk;
    };
    const ensureUploadPayload = (bytes: Uint8Array): WasmBlock => {
      if (!uploadPayloadBlk || uploadPayloadBlk.bytes < bytes.byteLength) {
        if (uploadPayloadBlk) freeBlk(e, uploadPayloadBlk);
        uploadPayloadBlk = allocBlk(e, Math.max(65536, bytes.byteLength));
      }
      new Uint8Array(e.memory.buffer, uploadPayloadBlk.p, bytes.byteLength).set(bytes);
      return uploadPayloadBlk;
    };

    const commitModelEntry = (entry: PackedModelEntry): boolean => {
      if (loadedModelKeys.has(entry.key)) return true;
      const keyBytes = encoder.encode(entry.key);
      const kb = ensureUploadKey(keyBytes);
      const pb = ensureUploadPayload(entry.bytes);
      const ok = e.mango_web_load_glb(handle, kb.p, keyBytes.byteLength, entry.animated ? 1 : 0, pb.p, entry.bytes.byteLength);
      if (!ok) {
        errors.push(`load_glb failed: ${entry.key}`);
        return false;
      }
      loadedModelKeys.add(entry.key);
      return true;
    };

    const uploadModelPack = async (
      packRelUrl: string,
      fallbackDefs: readonly ModelAssetDef[],
    ): Promise<boolean> => {
      if (fallbackDefs.every((d) => loadedModelKeys.has(d.key))) return true;
      const entries = await fetchModelPackEntries(packRelUrl, fallbackDefs);
      let allOk = entries.length >= fallbackDefs.length;
      for (const entry of entries) {
        if (!commitModelEntry(entry)) allOk = false;
      }
      return allOk;
    };

    const biomeIdxFromName = (biome: unknown): number => {
      switch (biome) {
        case 'sunpetal_meadow': return 0;
        case 'canopy_glade': return 1;
        case 'magma_basalt': return 2;
        case 'cloudspire_skyway': return 3;
        case 'obsidian_keep': return 4;
        case 'frostbite_glacier': return 5;
        case 'starlight_whimsy': return 6;
        default: return -1;
      }
    };

    const commitDecodedTexture = (
      def: TextureAssetDef,
      img: Awaited<ReturnType<typeof decodeWebpToRgba>> | null,
    ): boolean => {
      if (loadedTexKeys.has(def.key) || !img) return loadedTexKeys.has(def.key);
      const keyBytes = encoder.encode(def.key);
      const kb = ensureUploadKey(keyBytes);
      const pb = ensureUploadPayload(img.rgba);
      const ok = e.mango_web_load_texture_rgba(
        handle,
        kb.p,
        keyBytes.byteLength,
        img.width,
        img.height,
        def.srgb ? 1 : 0,
        pb.p,
        img.rgba.byteLength,
      );
      if (!ok) {
        errors.push(`load_texture_rgba failed: ${def.key}`);
        return false;
      }
      loadedTexKeys.add(def.key);
      return true;
    };

    const ensureExtraModels = (): Promise<boolean> => {
      if (extraModelsLoaded) return Promise.resolve(true);
      if (extraModelsPromise) return extraModelsPromise;
      if (performance.now() < extraModelsRetryAt) return Promise.resolve(false);
      extraModelsPromise = uploadModelPack(EXTRA_MODEL_PACK_URL, EXTRA_BIOME_MODELS)
        .then((allOk) => {
          if (allOk) {
            extraModelsLoaded = true;
            extraModelsRetryAt = 0;
          } else {
            extraModelsRetryAt = performance.now() + 5000;
          }
          return allOk;
        })
        .finally(() => {
          extraModelsPromise = null;
        });
      return extraModelsPromise;
    };

    const ensureBiomeTextures = (biomeIdx: number): Promise<void> => {
      const bi = Math.max(0, Math.min(6, biomeIdx | 0));
      if (loadedBiomes.has(bi)) return Promise.resolve();
      const pending = biomePromises.get(bi);
      if (pending) return pending;
      if (performance.now() < (biomeRetryAt.get(bi) ?? 0)) return Promise.resolve();
      const defs = BIOME_TEXTURES[bi] ?? [];
      const p = Promise.all([
        preloadTextureBatch(defs, loadedTexKeys),
        bi > 0
          ? ensureExtraModels()
          : uploadModelPack(WORLD1_MODEL_PACK_URL, WORLD1_MODELS),
      ])
        .then(([decodedList, modOk]) => {
          // Commit all decoded biome textures synchronously in one batch so Wasm flushes once instead of N times.
          let texOk = true;
          for (const entry of decodedList) {
            if (!entry || !commitDecodedTexture(entry.def, entry.img)) {
              texOk = false;
            }
          }
          if (texOk && modOk) {
            loadedBiomes.add(bi);
            biomeRetryAt.delete(bi);
          } else {
            biomeRetryAt.set(bi, performance.now() + 5000);
          }
        })
        .finally(() => {
          biomePromises.delete(bi);
        });
      biomePromises.set(bi, p);
      return p;
    };

    setLoadingProgress(56, 'Sculpting Sunpetal Meadow…');
    // Commit pre-fetched World 1 models + textures (already downloaded in parallel with Wasm & GPU init).
    const [w1Models, w1Textures] = await Promise.all([w1ModelsPromise, w1TexturesPromise]);
    let w1ModelsOk = w1Models.length >= WORLD1_MODELS.length;
    for (const entry of w1Models) {
      if (!commitModelEntry(entry)) w1ModelsOk = false;
    }
    let w1TexturesOk = true;
    for (const entry of w1Textures) {
      if (!entry || !commitDecodedTexture(entry.def, entry.img)) w1TexturesOk = false;
    }
    setLoadingProgress(92, 'Sculpting clay diorama…');
    if (w1ModelsOk && w1TexturesOk) {
      loadedBiomes.add(0);
    } else {
      biomeRetryAt.set(0, performance.now() + 5000);
    }

    // Apply URL stage/pack/level overrides before first frame (lazy-loading that biome first if non-W1).
    // Studio owns ?level= / ?pack= / ?template= / ?stage= resolution itself to avoid double loads.
    let activeCustomLevel: LevelData | null = null;
    let activePack: CoursePack | null = null;
    let activePackIdx = 0;
    let activePackCode: string | null = requestedPack;
    let activeLevelCode: string | null = requestedLevel;
    const activeEditKey: string | null = requestedEditKey;
    const ensureBiomeForLevel = async (biome: unknown, levelParsed = true): Promise<void> => {
      if (levelParsed && (biome === undefined || biome === null || biome === '')) return;
      const bi = biomeIdxFromName(biome);
      if (bi === 0) return;
      if (bi > 0) {
        await ensureBiomeTextures(bi);
        return;
      }
      await Promise.all([1, 2, 3, 4, 5, 6].map((idx) => ensureBiomeTextures(idx)));
    };
    const loadCustomLevelIntoWasm = async (lvl: LevelData, rawFallback?: string): Promise<boolean> => {
      await Promise.all([ensureExtraModels(), ensureBiomeForLevel(lvl.biome, true)]);
      const payload = rawFallback ?? JSON.stringify(lvl);
      return withTempBytes(e, encoder.encode(payload), (p, n) => e.mango_web_import_level(handle, p, n)) !== 0;
    };
    if (!opts.startInStudio) {
      let loadedRequestedStage = !deferInitStage;
      if (requestedPack) {
        try {
          const [packMod, authMod] = await Promise.all([
            import('../level/packCodec'),
            import('../level/creatorAuth'),
          ]);
          verifyCreatorOwnershipFn = authMod.verifyCreatorOwnership as typeof verifyCreatorOwnershipFn;
          const pack = await packMod.decodePackShareCode(requestedPack);
          if (pack.stages.length > 0) {
            const firstStage = pack.stages[0];
            const ok = await loadCustomLevelIntoWasm(firstStage);
            if (!ok) {
              errors.push('URL ?pack= import failed');
            } else {
              activePack = pack;
              activePackIdx = 0;
              activeCustomLevel = firstStage;
              activeLevelCode = null;
              qa.stageId = firstStage.id || `${pack.id}_p1`;
              loadedRequestedStage = true;
            }
          } else {
            errors.push('URL ?pack= contained no stages');
          }
        } catch (err) {
          errors.push(`URL ?pack= decode failed: ${err instanceof Error ? err.message : String(err)}`);
        }
      } else if (requestedLevel) {
        if (encoder.encode(requestedLevel).byteLength > MAX_LEVEL_URL_BYTES) {
          errors.push(`URL ?level= payload exceeds ${MAX_LEVEL_URL_BYTES} bytes`);
        } else {
        let decodedLevel: LevelData | null = null;
        const [codecMod, authMod] = await Promise.all([
          import('../level/shareCodec'),
          import('../level/creatorAuth'),
        ]);
        verifyCreatorOwnershipFn = authMod.verifyCreatorOwnership as typeof verifyCreatorOwnershipFn;
        try {
          decodedLevel = await codecMod.decodeLevelShareCode(requestedLevel);
        } catch {
          // Not a share code; try raw JSON below.
        }
        if (!decodedLevel) {
          try {
            decodedLevel = codecMod.importLevelFromJson(requestedLevel);
          } catch {
            // Fall through to raw import attempt error reporting.
          }
        }
        await Promise.all([ensureExtraModels(), ensureBiomeForLevel(decodedLevel?.biome, decodedLevel !== null)]);
        const importPayload = decodedLevel ? JSON.stringify(decodedLevel) : requestedLevel;
        const payloadBytes = encoder.encode(importPayload);
        if (payloadBytes.byteLength > MAX_LEVEL_URL_BYTES) {
          errors.push(`URL ?level= decoded payload exceeds ${MAX_LEVEL_URL_BYTES} bytes`);
        } else {
          const ok = withTempBytes(e, payloadBytes, (p, n) => e.mango_web_import_level(handle, p, n));
          if (!ok) {
            errors.push('URL ?level= import failed');
          } else if (decodedLevel) {
            activeCustomLevel = decodedLevel;
            qa.stageId = decodedLevel.id || 'custom_stage';
            loadedRequestedStage = true;
          } else {
            activeCustomLevel = { id: 'custom_stage', name: 'Custom Stage', biome: 'sunpetal_meadow', difficulty: 1, par_time: 40, screen_count: 1 } as LevelData;
            qa.stageId = 'custom_stage';
            loadedRequestedStage = true;
          }
        }
        }
      } else if (requestedStage && requestedStage !== 'w1_p1') {
        const targetBiome = biomeFromStageId(requestedStage);
        await ensureExtraModels();
        if (targetBiome > 0) await ensureBiomeTextures(targetBiome);
        const ok = withTempBytes(e, encoder.encode(requestedStage), (p, n) => {
          return e.mango_web_select_stage(handle, p, n);
        });
        if (ok) loadedRequestedStage = true;
      }
      if (!loadedRequestedStage) {
        withTempBytes(e, encoder.encode('w1_p1'), (p, n) => e.mango_web_select_stage(handle, p, n));
      }
    }

    // Studio loads extra models in background; non-active biomes lazy-load on switch.
    if (opts.startInStudio) {
      void ensureExtraModels();
    }

    if (shotParam === 'mid_valley') {
      e.mango_web_set_qa_camera(handle, 1, 12.2, 416.0, 220.0);
    } else if (shotParam === 'goal') {
      e.mango_web_set_qa_camera(handle, 1, 36.6, 1648.0, 188.0);
    } else if (shotParam === 'spawn') {
      e.mango_web_set_qa_camera(handle, 1, 4.35, 64.0, 220.0);
    } else if (shotParam === 'wonder') {
      e.mango_web_set_qa_wonder(handle, 1.0);
      qa.wonderMix = 1.0;
    }

    let inputCtrl = attachWebInputListeners(activeCanvas);
    const hudRoot = !opts.startInStudio && disableOverlay && !shotParam ? document.getElementById('hud-root') : null;
    if (shotParam) {
      const rawHud = document.getElementById('hud-root');
      if (rawHud) rawHud.style.display = 'none';
    }
    const savedSettings = initialSavedSettings;
    const currentSettings: Partial<GameSettings> & { touchMode?: TouchMode } = {
      timer: false,
      reducedShake: false,
      touchMode: 'auto',
      ...savedSettings,
      quality: initialGfx.quality,
      gtao: initialGfx.gtao,
      dof: initialGfx.dof,
      bloom: initialGfx.bloom,
    };
    const qualityToTier = (q: GameSettings['quality'] | undefined): number => {
      if (q === 'balanced') return 0;
      if (q === 'high') return 1;
      if (q === 'cinematic') return 3;
      return 2;
    };
    const applyGraphicsOptions = (): boolean => {
      const quality = (currentSettings.quality ?? initialGfx.quality) as GameSettings['quality'];
      const gtao = currentSettings.gtao !== false;
      const dof = currentSettings.dof !== false;
      const bloom = currentSettings.bloom !== false;
      const qualityChanged = quality !== activeQuality;
      activeQuality = quality;
      currentSettings.quality = quality;
      currentSettings.gtao = gtao;
      currentSettings.dof = dof;
      currentSettings.bloom = bloom;
      qa.graphicsOptions = { quality, gtao, dof, bloom };
      const ok = e.mango_web_set_graphics_options(handle, qualityToTier(quality), gtao ? 1 : 0, dof ? 1 : 0, bloom ? 1 : 0);
      if (qualityChanged) {
        if (drsEnabled) drsGovernor.reset();
        const sz = computeSize();
        if (sz.w !== activeCanvas.width || sz.h !== activeCanvas.height) {
          void applyResize(sz.w, sz.h);
        }
      }
      return ok !== 0;
    };
    const ACH_TITLES = new Map(STEAM_ACHIEVEMENTS.map((a) => [a.id, a.name]));
    const notifyUnlockedAchievements = (ids: string[]) => {
      if (shotParam || !hudUi || ids.length === 0) return;
      for (const id of ids) {
        const title = ACH_TITLES.get(id) ?? id;
        hudUi.showToast(`Achievement Unlocked: ${title}`, 2600, 'whimsy');
      }
    };
    const rawVolumes = shotParam
      ? DEFAULT_VOLUMES
      : loadJsonStorage<Partial<Record<AudioVolumeChannel, number>>>(
          VOLUMES_KEY,
          loadJsonStorage<Partial<Record<AudioVolumeChannel, number>>>(LEGACY_VOLUMES_KEY, {}),
        );
    const currentVolumes: Record<AudioVolumeChannel, number> = {
      master: typeof rawVolumes.master === 'number' && Number.isFinite(rawVolumes.master) ? Math.max(0, Math.min(1, rawVolumes.master)) : DEFAULT_VOLUMES.master,
      music: typeof rawVolumes.music === 'number' && Number.isFinite(rawVolumes.music) ? Math.max(0, Math.min(1, rawVolumes.music)) : DEFAULT_VOLUMES.music,
      sfx: typeof rawVolumes.sfx === 'number' && Number.isFinite(rawVolumes.sfx) ? Math.max(0, Math.min(1, rawVolumes.sfx)) : DEFAULT_VOLUMES.sfx,
      ambience: typeof rawVolumes.ambience === 'number' && Number.isFinite(rawVolumes.ambience) ? Math.max(0, Math.min(1, rawVolumes.ambience)) : DEFAULT_VOLUMES.ambience,
    };
    for (const ch of ['master', 'music', 'sfx', 'ambience'] as const) {
      audio.setChannelVolume(ch, currentVolumes[ch]);
    }
    let userLightingSelection: LightingSelection =
      launchParams.lighting ??
      (savedSettings.lightingOverride && savedSettings.lightingPreset && VALID_LIGHTING_PRESETS.has(savedSettings.lightingPreset)
        ? savedSettings.lightingPreset
        : 'auto');
    let controlBindings: ControlBindings = shotParam
      ? cloneControlBindings(DEFAULT_CONTROL_BINDINGS)
      : loadControlBindings();
    const world1RecordsMap: Map<string, StageRecord> = shotParam ? new Map() : loadRecordMap(WORLD1_RECORDS_KEY);
    if (!shotParam && !world1RecordsMap.has(LEGACY_SANDBOX_STAGE_ID)) {
      const legacyPb = loadJsonStorage<unknown>(LEGACY_RECORD_KEY, null);
      if (isPlainRecord(legacyPb) && typeof legacyPb.bestTime === 'number' && Number.isFinite(legacyPb.bestTime)) {
        world1RecordsMap.set(LEGACY_SANDBOX_STAGE_ID, { ...(legacyPb as StageRecord), cleared: true });
      }
    }
    const customRecordsMap: Map<string, StageRecord> = shotParam ? new Map() : loadRecordMap(CUSTOM_RECORDS_KEY);
    e.mango_web_set_reduced_shake(handle, currentSettings.reducedShake ? 1 : 0);
    applyGraphicsOptions();

    let hudUi: HudUI | null = null;
    const gpuPerfOverlay =
      !opts.startInStudio && !shotParam && hudRoot
        ? new GpuPerfOverlay(document.body, { topPx: 68, leftPx: 14 })
        : null;
    const themeSync = !opts.startInStudio ? createThemeColorSync({ doc: document, initialHex: '#1c88eb' }) : null;
    const BIOME_THEME_HEX = ['#1c88eb', '#52a38a', '#163f9e', '#0c4cc2', '#1c1248', '#2666b6', '#08082a'] as const;
    let latestHud: BloodHudSnapshot = { ...EMPTY_HUD_SNAPSHOT };
    let prevHudPaused = false;
    let prevHudVictory = false;
    let prevHudGameOver = false;
    let victoryClearTimer: ReturnType<typeof setTimeout> | null = null;
    const clearPendingVictoryModal = () => {
      if (victoryClearTimer !== null) {
        clearTimeout(victoryClearTimer);
        victoryClearTimer = null;
      }
    };
    let prevHudWorld = 1;
    let prevHudPhase = 1;
    let welcomeDismissed = Boolean(shotParam || requestedStage || requestedLevel || requestedPack);
    let startPlayerXPx: number | null = null;
    let hudEventsInit = false;
    let prevEvtCoins = 0;
    let prevEvtWonderCoins = 0;
    let prevEvtWonderActive = false;
    let prevEvtWonderSeed = false;
    let prevEvtCheckpoint = false;
    let prevEvtBuds = 0;
    let prevEvtBloomHops = 0;
    let prevEvtYellowStars = 0;
    let prevEvtLives = 3;
    let prevEvtHearts = 3;
    let prevEvtStomps = 0;
    let prevEvtKeys = 0;
    let prevEvtPSwitches = 0;
    let lastConnectedControllerName: string | null = null;
    const kbdLatchActions = new Set<InputAction>();
    const padLatchActions = new Set<InputAction>();
    let pSwitchPeakSec = 0;
    let lastGoalLockedToastMs = 0;
    const activePopups: Array<{ x: number; y: number; t: number }> = [];
    const POPUP_POOL_SIZE = 12;
    interface PopupSlot {
      el: HTMLDivElement;
      active: boolean;
      startMs: number;
      durMs: number;
      tx: number;
      ty: number;
    }
    const popupPool: PopupSlot[] = [];
    let popupPoolCursor = 0;
    let activePopupCount = 0;
    const pendingFlairTimers = new Set<number>();
    const clearPendingFlairTimers = () => {
      for (const id of pendingFlairTimers) window.clearTimeout(id);
      pendingFlairTimers.clear();
    };
    const scheduleHudFlair = (fn: () => void, delayMs = 0) => {
      const id = window.setTimeout(() => {
        pendingFlairTimers.delete(id);
        if (disposed || !hudUi) return;
        fn();
      }, delayMs);
      pendingFlairTimers.add(id);
    };
    const hidePopupSlot = (slot: PopupSlot) => {
      if (slot.active) {
        slot.active = false;
        activePopupCount = Math.max(0, activePopupCount - 1);
      }
      slot.el.style.opacity = '0';
      slot.el.style.visibility = 'hidden';
      slot.el.style.willChange = 'auto';
      slot.el.style.transform = 'translate3d(-9999px,-9999px,0)';
    };
    const tickWorldPopups = (nowMs: number) => {
      for (let pi = 0; pi < popupPool.length; pi++) {
        const slot = popupPool[pi];
        if (!slot.active) continue;
        const u = (nowMs - slot.startMs) / slot.durMs;
        if (u >= 1) {
          hidePopupSlot(slot);
          continue;
        }
        const e = 1 - Math.pow(1 - Math.max(0, u), 3);
        let scale: number;
        let tyPct: number;
        let op: number;
        if (e < 0.28) {
          const k = e / 0.28;
          scale = 0.82 + (1.08 - 0.82) * k;
          tyPct = -50 + (-115 + 50) * k;
          op = 1;
        } else {
          const k = (e - 0.28) / 0.72;
          scale = 1.08 + (0.96 - 1.08) * k;
          tyPct = -115 + (-210 + 115) * k;
          op = 1 - k;
        }
        slot.el.style.opacity = op.toFixed(3);
        slot.el.style.transform = `translate3d(${slot.tx}px,${slot.ty}px,0) translate(-50%,${tyPct.toFixed(1)}%) scale(${scale.toFixed(3)})`;
      }
    };
    let popupRoot: HTMLDivElement | null = null;
    if (!opts.startInStudio && disableOverlay) {
      const existingPopups = document.getElementById('blood-world-popups');
      if (existingPopups) existingPopups.remove();
      popupRoot = document.createElement('div');
      popupRoot.id = 'blood-world-popups';
      popupRoot.style.cssText = 'position:fixed;inset:0;pointer-events:none;overflow:hidden;z-index:12;';
      for (let pi = 0; pi < POPUP_POOL_SIZE; pi++) {
        const el = document.createElement('div');
        el.style.cssText =
          'position:absolute;left:0;top:0;letter-spacing:0.03em;white-space:nowrap;-webkit-text-stroke:1.5px rgba(24,14,10,0.92);paint-order:stroke fill;text-shadow:0 2px 0 rgba(24,14,10,0.95),0 5px 12px rgba(0,0,0,0.45);font-weight:900;line-height:1;font-family:system-ui,-apple-system,sans-serif;contain:layout style;visibility:hidden;opacity:0;transform:translate3d(-9999px,-9999px,0);';
        popupRoot.appendChild(el);
        popupPool.push({ el, active: false, startMs: 0, durMs: 950, tx: 0, ty: 0 });
      }
      // Pre-warm bold stroked glyph rasterization for 1 paint frame, then hide slot 0 so no idle compositor layer lingers.
      if (popupPool.length > 0) {
        popupPool[0].el.textContent = '0123456789+-!ABCDEFGHIJKLMNOPQRSTUVWXYZ';
        popupPool[0].el.style.visibility = 'visible';
        popupPool[0].el.style.opacity = '0.001';
        popupPool[0].el.style.transform = 'translate3d(0,0,0)';
        requestAnimationFrame(() => {
          if (popupPool.length > 0 && !popupPool[0].active) {
            hidePopupSlot(popupPool[0]);
          }
        });
      }
      document.body.appendChild(popupRoot);
    }
    const clearWorldPopups = () => {
      activePopups.length = 0;
      for (let pi = 0; pi < popupPool.length; pi++) {
        hidePopupSlot(popupPool[pi]);
      }
    };
    const spawnWorldPopup = (text: string, color: string, snap: BloodHudSnapshot, scale = 1.0) => {
      if (!popupRoot || popupPool.length === 0) return;
      const nowMs = performance.now();
      for (let i = activePopups.length - 1; i >= 0; i--) {
        if (nowMs - activePopups[i].t >= 700) activePopups.splice(i, 1);
      }
      const pos = projectWorldToScreenWithCamera(
        snap.playerXPx / 48.0,
        (300.0 - snap.playerYPx) / 48.0 + 0.65,
        0.22,
        cachedCanvasW,
        cachedCanvasH,
        {
          eyeX: snap.camEyeX,
          eyeY: snap.camEyeY,
          eyeZ: snap.camEyeZ,
          tgtX: snap.camTgtX,
          tgtY: snap.camTgtY,
          fovy: snap.camFovy,
          fallbackCamX: snap.camX,
        },
      );
      for (let attempt = 0; attempt < 4; attempt++) {
        const collides = activePopups.some((p) => Math.abs(p.x - pos.x) < 140 && Math.abs(p.y - pos.y) < 28);
        if (!collides) break;
        pos.y = Math.max(54, pos.y - 28);
      }
      activePopups.push({ x: pos.x, y: pos.y, t: nowMs });
      if (activePopups.length > POPUP_POOL_SIZE) activePopups.shift();
      const slot = popupPool[popupPoolCursor];
      popupPoolCursor = (popupPoolCursor + 1) % popupPool.length;
      hidePopupSlot(slot);
      const tx = Math.round(pos.x);
      const ty = Math.round(pos.y);
      slot.active = true;
      activePopupCount += 1;
      slot.startMs = nowMs;
      slot.durMs = 950;
      slot.tx = tx;
      slot.ty = ty;
      slot.el.textContent = text;
      slot.el.style.color = color;
      slot.el.style.fontSize = `${Math.round(20 * scale)}px`;
      slot.el.style.visibility = 'visible';
      slot.el.style.willChange = 'transform,opacity';
      slot.el.style.opacity = '1';
      slot.el.style.transform = `translate3d(${tx}px,${ty}px,0) translate(-50%,-50%) scale(0.82)`;
    };
    const resetHudEventTrackers = (snap?: BloodHudSnapshot) => {
      hudEventsInit = Boolean(snap);
      startPlayerXPx = snap ? snap.playerXPx : null;
      prevEvtCoins = snap?.coins ?? 0;
      prevEvtWonderCoins = snap?.wonderCoins ?? 0;
      prevEvtWonderActive = snap?.wonderActive ?? false;
      prevEvtWonderSeed = snap?.wonderSeedCollected ?? false;
      prevEvtCheckpoint = snap?.checkpointActive ?? false;
      prevEvtBuds = snap?.wonderBudsBloomed ?? 0;
      prevEvtBloomHops = snap?.bloomHopCount ?? 0;
      prevEvtYellowStars = snap?.yellowStars ?? 0;
      prevEvtLives = snap?.lives ?? 3;
      prevEvtHearts = snap?.hearts ?? 3;
      prevEvtStomps = snap?.stomps ?? 0;
      prevEvtKeys = snap?.keysCollected ?? 0;
      prevEvtPSwitches = snap?.pSwitchesTriggered ?? 0;
      pSwitchPeakSec = 0;
      lastGoalLockedToastMs = 0;
      clearWorldPopups();
    };
    let controlsHintHidden = false;
    const hideControlsHintOnce = () => {
      if (controlsHintHidden || !hudRoot) return;
      controlsHintHidden = true;
      hudRoot.querySelector('.controls-hint')?.classList.add('hidden');
    };
    const dismissWelcomeOnce = () => {
      hideControlsHintOnce();
      if (welcomeDismissed || !hudUi) return;
      welcomeDismissed = true;
      hudUi.dismissWelcome();
    };
    let touchFallbackEl: HTMLElement | null = null;
    let prevTouchMask = 0;
    let prevPadMask = 0;
    let prevPadPause = false;
    const padCaptureBaseline = new Set<number>();

    const readHudSnapshot = (): BloodHudSnapshot => {
      if (!handle || !exportsObj) return latestHud;
      const okHud = e.mango_web_get_hud_state(handle, hudF32Blk.p, 28, hudU32Blk.p, 28);
      if (!okHud) return latestHud;
      ensureMemViews();
      const f = hudF32View;
      const u = hudU32View;
      const hf = u[11];
      latestHud.timerSec = f[0];
      latestHud.progress01 = f[1];
      latestHud.playerXPx = f[2];
      latestHud.playerYPx = f[3];
      latestHud.parTimeSec = f[4];
      latestHud.starPowerSec = f[5];
      latestHud.pSwitchSec = f[6];
      latestHud.playtestTimeSec = f[7];
      latestHud.camX = f[8];
      latestHud.wonderMix = f[9];
      latestHud.playerVx = f[10];
      latestHud.playerVy = f[11];
      latestHud.playtestLastDeathXPx = f[12];
      latestHud.playtestLastDeathYPx = f[13];
      latestHud.coyoteTimer = f[14];
      latestHud.jumpBufferTimer = f[15];
      latestHud.camEyeX = f[16];
      latestHud.camEyeY = f[17];
      latestHud.camEyeZ = f[18];
      latestHud.camTgtX = f[19];
      latestHud.camTgtY = f[20];
      latestHud.camFovy = f[21];
      latestHud.waterfallIntensity = f[22];
      latestHud.waterfallPan = f[23];
      latestHud.sawIntensity = f[24];
      latestHud.sawPan = f[25];
      latestHud.eventPan = f[26];
      latestHud.hearts = u[0];
      latestHud.maxHearts = u[1];
      latestHud.coins = u[2];
      latestHud.totalCoins = u[3];
      latestHud.wonderCoins = u[4];
      latestHud.totalWonderCoins = u[5];
      latestHud.greenStars = u[6];
      latestHud.activeWorld = u[7];
      latestHud.activePhase = u[8];
      latestHud.score = u[9];
      latestHud.lives = u[10];
      latestHud.paused = (hf & 1) !== 0;
      latestHud.victory = (hf & 2) !== 0;
      latestHud.gameOver = (hf & 4) !== 0;
      latestHud.wonderActive = (hf & 8) !== 0;
      latestHud.checkpointActive = (hf & 16) !== 0;
      latestHud.hasKey = (hf & 32) !== 0;
      latestHud.noDamage = (hf & 64) !== 0;
      latestHud.playtestGoalReached = (hf & 128) !== 0;
      latestHud.inPlaytest = (hf & 256) !== 0;
      latestHud.wonderSeedCollected = (hf & 512) !== 0;
      latestHud.wonderBudsBloomed = u[12];
      latestHud.yellowStars = u[13];
      latestHud.stomps = u[14];
      latestHud.lastBudReward = u[15] & 0xFF;
      latestHud.bloomHopCount = u[15] >>> 8;
      latestHud.playtestDeaths = u[16];
      latestHud.playtestLastDeathPit = u[17] !== 0;
      latestHud.grounded = u[18] !== 0;
      latestHud.keysCollected = u[19] & 0xFFFF;
      latestHud.totalKeys = u[19] >>> 16;
      latestHud.playtestStepCount = u[20];
      latestHud.playtestFramePaused = u[21] !== 0;
      latestHud.surfaceIdx = u[22];
      latestHud.microCueMask = u[23];
      latestHud.pSwitchesTriggered = u[24];
      return latestHud;
    };

    const setLightingByName = (preset: string) => {
      const stageDefault = activeCustomLevel?.defaultLighting || getWorldAndPhaseForStage(qa.stageId).defaultLighting;
      const target = preset === 'auto' ? stageDefault : preset;
      const idx = LIGHTING_PRESET_INDEX[target] ?? 0;
      e.mango_web_set_lighting_mood(handle, idx);
    };

    const applyEffectiveLighting = () => {
      setLightingByName(userLightingSelection);
    };

    const resolveCustomStudioAccess = () => {
      const seal = activePack?.creatorSeal ?? activeCustomLevel?.creatorSeal;
      const ownership = verifyCreatorOwnershipFn
        ? verifyCreatorOwnershipFn(seal, activeEditKey)
        : { isCreator: !seal, sealed: Boolean(seal) };
      const canEdit = ownership.isCreator;
      const href = buildStudioCarryOverHref({
        packCode: activePackCode,
        levelCode: activeLevelCode,
        editKey: activeEditKey,
        canEditInStudio: canEdit,
      });
      return {
        canEditInStudio: canEdit,
        isSealed: ownership.sealed,
        creatorName: activePack?.author ?? activeCustomLevel?.creatorName ?? '',
        href,
      };
    };

    const syncConnectedControllerName = (pads?: Gamepad[]) => {
      const nextName = getPrimaryConnectedGamepadName(pads);
      if (nextName === lastConnectedControllerName) return;
      lastConnectedControllerName = nextName;
      hudUi?.setConnectedControllerName(nextName);
    };

    const syncHudCourseMarkers = (stageId: string) => {
      if (!hudUi) return;
      const lvl = activeCustomLevel ?? findCampaignStageLoaded(stageId);
      const wPx = Math.max(1, worldWidthPx(lvl));
      hudUi.configureCourseMarkers({
        checkpoints: (lvl?.checkpoints || []).map((c) => c.x / wPx),
        wonderFlower: lvl?.wonder_flower ? lvl.wonder_flower.x / wPx : null,
        goal: lvl?.last_star ? lvl.last_star.x / wPx : 0.96,
      });
    };

    const refreshCurrentPersonalBest = () => {
      if (!hudUi) return;
      if (activeCustomLevel) {
        hudUi.updatePersonalBest(customRecordsMap.get(activeCustomLevel.id) ?? null, activeCustomLevel.par_time || 40);
        return;
      }
      const meta = getWorldAndPhaseForStage(qa.stageId);
      hudUi.updatePersonalBest(world1RecordsMap.get(qa.stageId) ?? null, meta.parTime);
    };

    const syncBrowserStageUrl = (stageId: string, isCustom: boolean) => {
      if (shotParam || isCustom || opts.startInStudio || typeof window === 'undefined' || !window.history?.replaceState) {
        return;
      }
      const meta = getWorldAndPhaseForStage(stageId);
      try {
        const url = new URL(window.location.href);
        url.searchParams.set('stage', meta.phaseCode);
        url.searchParams.delete('world');
        url.searchParams.delete('level');
        url.searchParams.delete('pack');
        window.history.replaceState(null, '', url.toString());
      } catch {
        // Ignore history restrictions
      }
    };

    const syncRichPresence = (stageId: string) => {
      if (shotParam || opts.startInStudio) return;
      if (activeCustomLevel) {
        const code = activeCustomLevel.phaseCode || (activePack ? `P-${activePackIdx + 1}` : 'CUST');
        updateGameRichPresence(code, activeCustomLevel.name || 'Custom Stage', resolveLevelBiomeId(activeCustomLevel));
        return;
      }
      const meta = getWorldAndPhaseForStage(stageId);
      const lvl = findCampaignStageLoaded(stageId);
      updateGameRichPresence(meta.phaseCode, meta.name, resolveLevelBiomeId(lvl));
    };

    const syncHudStageMeta = (stageId: string) => {
      if (!hudUi) return;
      if (activeCustomLevel) {
        const access = resolveCustomStudioAccess();
        hudUi.setCampaignWorlds(buildCampaignWorldTabs('', world1RecordsMap), 1);
        hudUi.setCustomStageMode(true, access.href, {
          canEditInStudio: access.canEditInStudio,
          isSealed: access.isSealed,
          creatorName: access.creatorName,
        });
        const worldLabel = activePack
          ? `${activePack.name || 'Course Pack'} [${activePackIdx + 1}/${activePack.stages.length}]`
          : 'Custom Stage';
        hudUi.setPhaseMeta({
          phaseCode: activeCustomLevel.phaseCode || (activePack ? `P-${activePackIdx + 1}` : 'CUST'),
          name: activeCustomLevel.name || 'Custom Stage',
          difficulty: (activeCustomLevel.difficulty || 1) as 1 | 2 | 3 | 4 | 5,
          worldName: worldLabel,
        });
        hudUi.updatePersonalBest(customRecordsMap.get(activeCustomLevel.id) ?? null, activeCustomLevel.par_time || 40);
        syncHudCourseMarkers(stageId);
        return;
      }
      hudUi.setCustomStageMode(false);
      const meta = getWorldAndPhaseForStage(stageId);
      hudUi.setCampaignWorlds(buildCampaignWorldTabs(stageId, world1RecordsMap), meta.worldNum);
      hudUi.setPhaseMeta({
        phaseCode: meta.phaseCode,
        name: meta.name,
        difficulty: meta.difficulty,
        worldName: `World ${meta.worldNum}: ${meta.worldName}`,
      });
      hudUi.updatePersonalBest(world1RecordsMap.get(stageId) ?? null, meta.parTime);
      syncHudCourseMarkers(stageId);
    };

    const readPadActionState = (pads: Gamepad[], action: InputAction): boolean => {
      const dz = Number.isFinite(controlBindings.deadZone) ? Math.max(0.05, Math.min(0.85, controlBindings.deadZone)) : 0.24;
      for (let i = 0; i < pads.length; i += 1) {
        const gp = pads[i];
        const lx = gp.axes.length > 0 ? gp.axes[0] : 0;
        const ly = gp.axes.length > 1 ? gp.axes[1] : 0;
        if (action === 'left' && (lx < -dz || isPadButtonDown(gp, controlBindings.buttons.left) || (!boundPadButtons.has(14) && isPadButtonDown(gp, 14)))) return true;
        if (action === 'right' && (lx > dz || isPadButtonDown(gp, controlBindings.buttons.right) || (!boundPadButtons.has(15) && isPadButtonDown(gp, 15)))) return true;
        if (action === 'up' && (ly < -dz || isPadButtonDown(gp, controlBindings.buttons.up) || (!boundPadButtons.has(12) && isPadButtonDown(gp, 12)))) return true;
        if (action === 'down' && (ly > dz || isPadButtonDown(gp, controlBindings.buttons.down) || (!boundPadButtons.has(13) && isPadButtonDown(gp, 13)))) return true;
        if (action === 'jump' && (isPadButtonDown(gp, controlBindings.buttons.jump) || (controlBindings.buttons.jump === DEFAULT_CONTROL_BINDINGS.buttons.jump && !boundPadButtons.has(1) && isPadButtonDown(gp, 1)))) return true;
        if (action === 'run' && (isPadButtonDown(gp, controlBindings.buttons.run) || (controlBindings.buttons.run === DEFAULT_CONTROL_BINDINGS.buttons.run && ((!boundPadButtons.has(2) && isPadButtonDown(gp, 2)) || (!boundPadButtons.has(3) && isPadButtonDown(gp, 3)) || (!boundPadButtons.has(7) && ((gp.buttons[7]?.value ?? 0) > 0.35 || isPadButtonDown(gp, 7))))))) return true;
      }
      return false;
    };

    const EXTRA_JUMP_KEYS: readonly string[] = ['KeyZ', 'KeyK'];
    const EXTRA_RUN_KEYS: readonly string[] = ['KeyX', 'KeyJ'];
    const EMPTY_EXTRA_KEYS: readonly string[] = [];
    const isKbdActionDown = (physKeys: Set<string>, action: InputAction): boolean => {
      const boundCode = controlBindings.keys[action];
      if (physKeys.has(boundCode)) return true;
      const fallbacks = FIXED_FALLBACK_KEYS[action];
      for (let i = 0; i < fallbacks.length; i += 1) {
        const fc = fallbacks[i];
        if (!boundCodes.has(fc) && physKeys.has(fc)) return true;
      }
      const extraKeys =
        action === 'jump' && boundCode === DEFAULT_CONTROL_BINDINGS.keys.jump
          ? EXTRA_JUMP_KEYS
          : action === 'run' && boundCode === DEFAULT_CONTROL_BINDINGS.keys.run
            ? EXTRA_RUN_KEYS
            : EMPTY_EXTRA_KEYS;
      for (let i = 0; i < extraKeys.length; i += 1) {
        const ec = extraKeys[i];
        if (!boundCodes.has(ec) && physKeys.has(ec)) return true;
      }
      return false;
    };

    const armReleaseLatch = () => {
      hudUi?.clearTouchInput();
      prevTouchMask = 0;
      prevPadMask = 0;
      syncBoundSets();
      const pads = getConnectedGamepads();
      for (const action of GAMEPAD_ACTIONS) {
        if (isKbdActionDown(inputCtrl.state.keys, action)) kbdLatchActions.add(action);
        if (readPadActionState(pads, action)) padLatchActions.add(action);
      }
    };

    const advanceToPackStage = (idx: number) => {
      if (!activePack || idx < 0 || idx >= activePack.stages.length) return;
      const nextLvl = activePack.stages[idx];
      void loadCustomLevelIntoWasm(nextLvl).then((ok) => {
        if (!ok) return;
        activePackIdx = idx;
        activeCustomLevel = nextLvl;
        qa.stageId = nextLvl.id || `${activePack!.id}_p${idx + 1}`;
        applyEffectiveLighting();
        hudUi?.updateTimer(0);
        clearPendingVictoryModal();
        hudUi?.hideModal();
        hudUi?.closeDrawer();
        armReleaseLatch();
        prevHudPaused = false;
        prevHudVictory = false;
        prevHudGameOver = false;
        audio.resetPlaybackState();
        syncHudStageMeta(qa.stageId);
        syncRichPresence(qa.stageId);
        resetHudEventTrackers(readHudSnapshot());
      });
    };

    qa.getAudioDiagnostics = () => audio.getDiagnostics();
    const togglePauseState = (wantPaused?: boolean, tab?: DrawerTabId) => {
      const nextPaused = typeof wantPaused === 'boolean' ? wantPaused : !hudUi?.isDrawerOpen();
      e.mango_web_set_paused(handle, nextPaused ? 1 : 0);
      armReleaseLatch();
      if (nextPaused) {
        hudUi?.syncSettingsUi(currentSettings, currentVolumes);
        refreshCurrentPersonalBest();
        hudUi?.openDrawer(tab ?? 'pause');
        audio.playPauseOpen();
      } else {
        audio.unlock(qa.biome, !opts.startInStudio || !qa.inStudio);
        hudUi?.closeDrawer();
      }
      prevHudPaused = nextPaused;
      audio.setPaused(nextPaused);
    };

    const restartCurrentStage = () => {
      e.mango_web_restart_stage(handle);
      applyEffectiveLighting();
      hudUi?.updateTimer(0);
      clearPendingVictoryModal();
      hudUi?.hideModal();
      hudUi?.closeDrawer();
      armReleaseLatch();
      prevHudPaused = false;
      prevHudVictory = false;
      prevHudGameOver = false;
      audio.resetPlaybackState();
      resetHudEventTrackers(readHudSnapshot());
    };

    if (!opts.startInStudio && (requestedPack || requestedLevel || requestedStage || userLightingSelection !== 'auto')) {
      applyEffectiveLighting();
    }

    if (hudRoot) {
      const { HudUI } = await (hudModPromise ?? import('../ui/hud'));
      hudUi = new HudUI(hudRoot, {
        suppressWelcome: Boolean(shotParam || requestedStage || requestedLevel || requestedPack),
        isShotMode: Boolean(shotParam),
        minimalHud: launchParams.clean,
        onToggleGpuPerf: gpuPerfOverlay ? () => gpuPerfOverlay.toggle() : undefined,
        initialBindings: controlBindings,
        onBindingsChange: (next) => {
          controlBindings = normalizeControlBindings(next);
          if (!shotParam) saveControlBindings(controlBindings);
        },
        onResetBindings: () => {
          controlBindings = cloneControlBindings(DEFAULT_CONTROL_BINDINGS);
          if (!shotParam) saveControlBindings(controlBindings);
        },
        onBeginPadCapture: () => {
          padCaptureBaseline.clear();
          const pads = getConnectedGamepads();
          for (let pi = 0; pi < pads.length; pi += 1) {
            const gp = pads[pi];
            for (let i = 0; i < gp.buttons.length; i += 1) {
              if (isPadButtonDown(gp, i)) padCaptureBaseline.add(i);
            }
          }
        },
        onPollPadCapture: () => {
          const pads = getConnectedGamepads();
          if (pads.length === 0) return null;
          for (const prev of Array.from(padCaptureBaseline)) {
            if (!pads.some((gp) => isPadButtonDown(gp, prev))) padCaptureBaseline.delete(prev);
          }
          for (let pi = 0; pi < pads.length; pi += 1) {
            const gp = pads[pi];
            for (let i = 0; i < gp.buttons.length; i += 1) {
              if (isPadButtonDown(gp, i) && !padCaptureBaseline.has(i)) {
                return i;
              }
            }
          }
          return null;
        },
        onUiClick: () => {
          audio.unlock(qa.biome, !opts.startInStudio || !qa.inStudio);
          audio.playUiClick();
        },
        onTogglePause: togglePauseState,
        onRestart: restartCurrentStage,
        onSelectStage: (stageId: string) => {
          void qa.selectStage(stageId).then((ok) => {
            if (ok) {
              clearPendingVictoryModal();
              hudUi?.hideModal();
              hudUi?.closeDrawer();
              prevHudPaused = false;
              prevHudVictory = false;
              prevHudGameOver = false;
            }
          });
        },
        onNextStage: () => {
          if (activeCustomLevel) {
            if (activePack && activePackIdx + 1 < activePack.stages.length) {
              advanceToPackStage(activePackIdx + 1);
            } else {
              restartCurrentStage();
            }
            return;
          }
          const cur = getWorldAndPhaseForStage(qa.stageId);
          if (!cur.nextPhaseCode) {
            restartCurrentStage();
            return;
          }
          void qa.selectStage(cur.nextPhaseCode).then((ok) => {
            if (ok) {
              clearPendingVictoryModal();
              hudUi?.hideModal();
              hudUi?.closeDrawer();
              prevHudPaused = false;
              prevHudVictory = false;
              prevHudGameOver = false;
            }
          });
        },
        onOpenStudio: () => {
          window.location.href = activeCustomLevel ? resolveCustomStudioAccess().href : './editor/';
        },
        onSettingsChange: (key, value) => {
          if (key === 'lightingPreset') {
            const sel = String(value) as LightingSelection;
            userLightingSelection = sel === 'auto' || VALID_LIGHTING_PRESETS.has(sel) ? sel : 'auto';
            currentSettings.lightingOverride = userLightingSelection !== 'auto';
            if (userLightingSelection !== 'auto') {
              currentSettings.lightingPreset = userLightingSelection as LightingPreset;
            }
            applyEffectiveLighting();
          } else if (key === 'timer') {
            currentSettings.timer = Boolean(value);
            hudUi?.setTimerVisible(currentSettings.timer);
          } else if (key === 'reducedShake') {
            currentSettings.reducedShake = Boolean(value);
            e.mango_web_set_reduced_shake(handle, currentSettings.reducedShake ? 1 : 0);
    applyGraphicsOptions();
          } else if (key === 'quality') {
            const q = value as GameSettings['quality'];
            qualityManuallySet = true;
            currentSettings.quality = q;
            currentSettings.gtao = q === 'ultra' || q === 'cinematic';
            hudUi?.syncSettingsUi(currentSettings, currentVolumes);
            applyGraphicsOptions();
          } else if (key === 'gtao') {
            currentSettings.gtao = Boolean(value);
            applyGraphicsOptions();
          } else if (key === 'dof') {
            currentSettings.dof = Boolean(value);
            applyGraphicsOptions();
          } else if (key === 'bloom') {
            currentSettings.bloom = Boolean(value);
            applyGraphicsOptions();
          }
          if (!shotParam) saveJsonStorage(SETTINGS_KEY, currentSettings);
        },
        onTouchModeChange: (mode: TouchMode) => {
          currentSettings.touchMode = mode;
          hudUi?.setTouchMode(mode);
          if (!shotParam) saveJsonStorage(SETTINGS_KEY, currentSettings);
        },
        onVolumeChange: (channel, value) => {
          const v = Number.isFinite(value) ? Math.max(0, Math.min(1, value)) : DEFAULT_VOLUMES[channel];
          currentVolumes[channel] = v;
          audio.setChannelVolume(channel, v);
          if (!shotParam) saveJsonStorage(VOLUMES_KEY, { ...currentVolumes, muted: audio.isMuted() });
        },
        onToggleMute: () => {
          audio.unlock(qa.biome, true);
          const mutedNow = audio.toggleMute();
          hudUi?.showToast(mutedNow ? 'Audio Muted' : 'Audio Unmuted', 1400, 'default');
          return mutedNow;
        },
        getRendererBackendLabel: () => `Blood Wasm32 · ${qa.backend === 'webgpu' ? 'WebGPU' : 'WebGL2'}`,
        qualityLabels: {
          cinematic: 'Cinematic (FXAA 3.11 + HiDPI + Full PostFX)',
          ultra: 'Ultra (FXAA 3.11 + AO + Bloom)',
          high: 'High (FXAA 3.11, 60 FPS)',
          balanced: 'Balanced (Fastest)',
        },
      });
      if (basePath !== './') {
        hudRoot.querySelectorAll<HTMLAnchorElement>('a[href="./about/"]').forEach((a) => {
          a.setAttribute('href', `${basePath}about/`);
        });
      }
      hudUi.setTimerVisible(Boolean(currentSettings.timer));
      hudUi.setMuted(audio.isMuted());
      audio.setOnMuteChange((m) => hudUi?.setMuted(m));
      hudUi.syncSettingsUi(currentSettings, currentVolumes);
      syncHudStageMeta(qa.stageId);
      syncConnectedControllerName();
      syncRichPresence(qa.stageId);
      qa.toggleGpuPerfOverlay = () => gpuPerfOverlay?.toggle() ?? false;
      if (shotParam) {
        hudRoot.querySelector('.controls-hint')?.classList.add('hidden');
      }
    } else if (!opts.startInStudio) {
      touchFallbackEl = installTouchControls(inputCtrl.state, true);
    }

    const isTypingElement = (tgt: EventTarget | null): boolean => {
      if (!tgt || !(tgt instanceof HTMLElement)) return false;
      const tag = tgt.tagName;
      return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || Boolean(tgt.isContentEditable);
    };
    let studioPlaytestActive = false;
    const emptyKeySet = new Set<string>();
    let lastMeshDescCount = 0;
    let lastMeshTriCount = 0;
    let lastDrawCalls = 0;
    let lastFrameTris = 0;

    const onKeyDownText = (ev: KeyboardEvent) => {
      if (ev.ctrlKey || ev.metaKey || ev.altKey) return;
      if (isTypingElement(ev.target)) return;
      if (hudUi?.isCapturingBinding()) return;
      if (!qa.inStudio && !ev.repeat) {
        syncBoundSets();
        if (ev.code === 'F3') {
          ev.preventDefault();
          gpuPerfOverlay?.toggle();
          return;
        }
        if (ev.code === 'KeyM' && !boundCodes.has('KeyM')) {
          audio.unlock(qa.biome, true);
          const mutedNow = audio.toggleMute();
          hudUi?.setMuted(mutedNow);
          hudUi?.showToast(mutedNow ? 'Audio Muted' : 'Audio Unmuted', 1400, 'default');
        } else if (ev.code === 'KeyR' && !boundCodes.has('KeyR')) {
          audio.unlock(qa.biome, true);
          restartCurrentStage();
          return;
        } else if (ev.code === 'KeyP' && !boundCodes.has('KeyP')) {
          audio.unlock(qa.biome, true);
          togglePauseState();
          return;
        } else if (ev.code === 'KeyT' && !boundCodes.has('KeyT')) {
          currentSettings.timer = !currentSettings.timer;
          hudUi?.setTimerVisible(Boolean(currentSettings.timer));
          if (!shotParam) saveJsonStorage(SETTINGS_KEY, currentSettings);
          hudUi?.showToast(currentSettings.timer ? 'Timer Shown' : 'Timer Hidden', 1200, 'default');
          return;
        } else if (ev.code === 'F1') {
          ev.preventDefault();
          audio.unlock(qa.biome, true);
          togglePauseState(true, 'controls');
          return;
        } else if (ev.code === 'Enter') {
          if (prevHudVictory) {
            audio.unlock(qa.biome, true);
            if (activeCustomLevel) {
              if (activePack && activePackIdx + 1 < activePack.stages.length) {
                advanceToPackStage(activePackIdx + 1);
              } else {
                restartCurrentStage();
              }
            } else {
              const cur = getWorldAndPhaseForStage(qa.stageId);
              if (cur.nextPhaseCode) {
                void qa.selectStage(cur.nextPhaseCode).then((ok) => {
                  if (ok) {
                    clearPendingVictoryModal();
              hudUi?.hideModal();
                    hudUi?.closeDrawer();
                    prevHudPaused = false;
                    prevHudVictory = false;
                    prevHudGameOver = false;
                  }
                });
              } else {
                restartCurrentStage();
              }
            }
            return;
          }
          if (prevHudGameOver) {
            audio.unlock(qa.biome, true);
            restartCurrentStage();
            return;
          }
          dismissWelcomeOnce();
        }
      }
      if (opts.startInStudio && !studioPlaytestActive) {
        return;
      }
      if (ev.key === 'Spacebar' || ev.code === 'Space' || ev.code === 'ArrowUp' || ev.code === 'ArrowDown' || ev.code === 'ArrowLeft' || ev.code === 'ArrowRight') {
        if (!qa.inStudio && !qa.paused && !hudUi?.isDrawerOpen()) ev.preventDefault();
      }
      if (!qa.inStudio && (DEFAULT_WASM_GAMEPLAY_KEYS.has(ev.code) || Object.values(controlBindings.keys).includes(ev.code))) {
        dismissWelcomeOnce();
      }
      if (ev.key.length === 1) {
        withTempBytes(e, encoder.encode(ev.key), (p, n) => e.mango_web_push_text(handle, p, n));
      }
      if (!isNonActivatingKeyEvent(ev)) {
        audio.unlock(qa.biome, !opts.startInStudio || !qa.inStudio);
      }
    };
    const onFirstGesture = () => audio.unlock(qa.biome, !opts.startInStudio || !qa.inStudio);
    const onCaptureKeyGesture = (ev: KeyboardEvent) => {
      if (!isNonActivatingKeyEvent(ev)) {
        audio.unlock(qa.biome, !opts.startInStudio || !qa.inStudio);
      }
    };
    const onVisibilityChange = () => {
      if (document.hidden && !qa.inStudio && !qa.paused && !latestHud.victory && !latestHud.gameOver && !shotParam) {
        e.mango_web_set_paused(handle, 1);
        hudUi?.openDrawer('pause');
        prevHudPaused = true;
        audio.setPaused(true);
      }
    };
    const onWindowBlur = () => {
      armReleaseLatch();
      effKeys.clear();
      effPressed.clear();
    };
    const onGamepadConnectionChange = () => {
      syncConnectedControllerName();
    };
    let recoverWebGl2Context: () => Promise<void> = async () => {};
    const onWebGlContextLost = (ev: Event) => {
      ev.preventDefault();
      glContextLost = true;
    };
    const onWebGlContextRestored = () => {
      if (disposed) return;
      glContextLost = false;
      void recoverWebGl2Context();
    };
    window.addEventListener('keydown', onKeyDownText);
    window.addEventListener('keydown', onCaptureKeyGesture, { passive: true, capture: true });
    window.addEventListener('pointerdown', onFirstGesture, { passive: true, capture: true });
    window.addEventListener('touchstart', onFirstGesture, { passive: true, capture: true });
    window.addEventListener('touchend', onFirstGesture, { passive: true, capture: true });
    window.addEventListener('click', onFirstGesture, { passive: true, capture: true });
    window.addEventListener('blur', onWindowBlur);
    window.addEventListener('gamepadconnected', onGamepadConnectionChange);
    window.addEventListener('gamepaddisconnected', onGamepadConnectionChange);
    document.addEventListener('visibilitychange', onVisibilityChange);
    activeCanvas.addEventListener('webglcontextlost', onWebGlContextLost);
    activeCanvas.addEventListener('webglcontextrestored', onWebGlContextRestored);

    const knownC3dSlots: number[] = [];
    const knownC3dGens: number[] = [];
    let knownC3dCount = 0;
    const knownC2dSlots: number[] = [];
    const knownC2dGens: number[] = [];
    let knownC2dCount = 0;
    let reportedC3dOverflow = false;
    let reportedC2dOverflow = false;
    const effKeys = new Set<string>();
    const effPressed = new Set<string>();
    const boundCodes = new Set<string>();
    const boundPadButtons = new Set<number>();
    const sfxCtxScratch = {
      pan: 0,
      eventPan: 0,
      surfaceIdx: 0,
      microCueMask: 0,
      stompCombo: 0,
      bridgeCreak: false,
      floatCrumble: false,
      axeWhoosh: false,
      flameErupt: false,
      fishBreach: false,
      birdChirp: false,
      spiderHop: false,
      sawNear: false,
      wonderCoins: 0,
      totalWonderCoins: 0,
    };
    const hudStatsScratch = {
      hearts: 3,
      maxHearts: 3,
      lives: 3,
      score: 0,
      coinsCollected: 0,
      totalCoins: 0,
      checkpointActive: false,
    };
    const hudProgFlagsScratch = {
      checkpoint: false,
      whimsy: false,
      goal: false,
    };
    const hudTriggerScratch: {
      keysCollected: number;
      totalKeys: number;
      pSwitchRemainingSec: number;
      pSwitchDurationSec: number;
      clearConditionLabel?: string;
      clearConditionMet?: boolean;
    } = {
      keysCollected: 0,
      totalKeys: 0,
      pSwitchRemainingSec: 0,
      pSwitchDurationSec: 1,
      clearConditionLabel: undefined,
      clearConditionMet: undefined,
    };
    let cachedBindingsRef: ControlBindings | null = null;
    const syncBoundSets = () => {
      if (cachedBindingsRef === controlBindings) return;
      cachedBindingsRef = controlBindings;
      boundCodes.clear();
      boundPadButtons.clear();
      for (const code of Object.values(controlBindings.keys)) boundCodes.add(code);
      for (const btn of Object.values(controlBindings.buttons)) boundPadButtons.add(btn);
    };
    let lastMeshDescSig: number | null = null;
    let lastTangV3Count = -1;
    let lastTangMeshCount = -1;
    let lastTangMeshFloats = -1;
    let firstFrameDone = false;
    let lastTime = performance.now();
    const frameTimesBuf = new Float64Array(60);
    let frameTimesIdx = 0;
    let frameTimesCount = 0;
    let frameTimesSum = 0;
    const touchActive: Record<InputAction, boolean> = {
      left: false,
      right: false,
      up: false,
      down: false,
      jump: false,
      run: false,
    };
    let frameWaiters: Array<() => void> = [];
    let resizing = false;
    let pendingResize: { w: number; h: number } | null = null;
    let pendingFallbackReason: string | null = null;
    let resizeDebounceTimer: number | null = null;
    let lastObservedCssW = cachedCanvasW;
    let lastObservedCssH = cachedCanvasH;

    const syncGpuMeshes = (): boolean => {
      if (!renderer || !exportsObj) return false;
      for (let attempt = 0; attempt < 4; attempt += 1) {
        const descCap = Math.floor(mdescBlk.bytes / 32);
        const vertCap = Math.floor(mvertsBlk.bytes / 36);
        const idxCap = midxBlk.bytes >>> 2;
        const ok = e.mango_web_export_gpu_meshes(
          handle,
          mdescBlk.p, descCap,
          mvertsBlk.p, vertCap,
          midxBlk.p, idxCap,
          mcntBlk.p, 4,
        );
        ensureMemViews();
        const cnt = mcntView;
        const descCount = cnt[0];
        const vertCount = cnt[1];
        const idxCount = cnt[2];
        if (!ok) {
          const needDesc = descCount * 32;
          const needVerts = vertCount * 36;
          const needIdx = idxCount * 4;
          let grew = false;
          if (needDesc > mdescBlk.bytes) {
            const next = Math.max(mdescBlk.bytes * 2, needDesc);
            freeBlk(e, mdescBlk); mdescBlk = allocBlk(e, next); grew = true;
          }
          if (needVerts > mvertsBlk.bytes) {
            const next = Math.max(mvertsBlk.bytes * 2, needVerts);
            freeBlk(e, mvertsBlk); mvertsBlk = allocBlk(e, next); grew = true;
          }
          if (needIdx > midxBlk.bytes) {
            const next = Math.max(midxBlk.bytes * 2, needIdx);
            freeBlk(e, midxBlk); midxBlk = allocBlk(e, next); grew = true;
          }
          if (grew) continue;
          errors.push('mango_web_export_gpu_meshes failed');
          return false;
        }
        if (firstFrameDone && lastMeshDescSig !== null && descCount > 0) {
          const dWords = new Uint32Array(e.memory.buffer, mdescBlk.p, descCount * 8);
          let fastSig = descCount | 0;
          let fastDirty = false;
          for (let i = 0; i < descCount; i += 1) {
            const base = i * 8;
            if ((dWords[base + 6] & 1) !== 0) {
              fastDirty = true;
              break;
            }
            fastSig = (Math.imul(fastSig, 31) ^ (dWords[base] | 0) ^ ((dWords[base + 1] | 0) << 5)) | 0;
          }
          if (!fastDirty && fastSig === lastMeshDescSig) {
            return false;
          }
        }
        const descs = readM15MeshDescs(e.memory, mdescBlk.p, descCount);
        let sig = descCount | 0;
        let hasDirty = false;
        for (let i = 0; i < descs.length; i += 1) {
          const d = descs[i];
          if ((d.flags & 1) !== 0) hasDirty = true;
          sig = (Math.imul(sig, 31) ^ (d.meshSlot | 0) ^ ((d.gen | 0) << 5)) | 0;
        }
        if (firstFrameDone && lastMeshDescSig !== null && sig === lastMeshDescSig && !hasDirty) {
          return false;
        }
        const vertsBytes = new Uint8Array(e.memory.buffer, mvertsBlk.p, vertCount * 36);
        const idxBytes = new Uint8Array(e.memory.buffer, midxBlk.p, idxCount * 4);
        renderer.syncMeshes(descs, vertsBytes, idxBytes);
        lastMeshDescSig = sig;
        lastMeshDescCount = descCount;
        lastMeshTriCount = Math.floor(idxCount / 3);
        qa.meshSyncCount += 1;
        return true;
      }
      errors.push('mango_web_export_gpu_meshes failed');
      return false;
    };

    const syncGpuSkins = () => {
      if (!renderer || !exportsObj || typeof e.mango_web_export_skins_3d !== 'function') return;
      for (let attempt = 0; attempt < 4; attempt += 1) {
        const mdCapU32 = skinDescBlk.bytes >>> 2;
        const jCapU8 = skinJointBlk.bytes;
        const wCapF32 = skinWeightBlk.bytes >>> 2;
        const pCapF32 = skinPalBlk.bytes >>> 2;
        const bCapU32 = skinBindBlk.bytes >>> 2;
        const ok = e.mango_web_export_skins_3d(
          handle,
          skinDescBlk.p, mdCapU32,
          skinJointBlk.p, jCapU8,
          skinWeightBlk.p, wCapF32,
          skinPalBlk.p, pCapF32,
          skinBindBlk.p, bCapU32,
          skinCntBlk.p, 4,
        );
        ensureMemViews();
        const cnt = skinCntView;
        const mdCnt = cnt[0];
        const svCnt = cnt[1];
        const palCnt = cnt[2];
        const bindCnt = cnt[3];
        if (!ok) {
          const needMd = mdCnt * 16;
          const needJ = svCnt * 4;
          const needW = svCnt * 16;
          const needP = palCnt * 4096;
          const needB = bindCnt * 12;
          let grew = false;
          if (needMd > skinDescBlk.bytes) {
            const next = Math.max(skinDescBlk.bytes * 2, needMd);
            freeBlk(e, skinDescBlk); skinDescBlk = allocBlk(e, next); grew = true;
          }
          if (needJ > skinJointBlk.bytes) {
            const next = Math.max(skinJointBlk.bytes * 2, needJ);
            freeBlk(e, skinJointBlk); skinJointBlk = allocBlk(e, next); grew = true;
          }
          if (needW > skinWeightBlk.bytes) {
            const next = Math.max(skinWeightBlk.bytes * 2, needW);
            freeBlk(e, skinWeightBlk); skinWeightBlk = allocBlk(e, next); grew = true;
          }
          if (needP > skinPalBlk.bytes) {
            const next = Math.max(skinPalBlk.bytes * 2, needP);
            freeBlk(e, skinPalBlk); skinPalBlk = allocBlk(e, next); grew = true;
          }
          if (needB > skinBindBlk.bytes) {
            const next = Math.max(skinBindBlk.bytes * 2, needB);
            freeBlk(e, skinBindBlk); skinBindBlk = allocBlk(e, next); grew = true;
          }
          if (grew) continue;
          errors.push('mango_web_export_skins_3d failed');
          return;
        }
        const meshDescs = mdCnt > 0 ? readM15SkinMeshDescs(e.memory, skinDescBlk.p, mdCnt) : [];
        const joints = svCnt > 0 ? new Uint8Array(e.memory.buffer, skinJointBlk.p, svCnt * 4) : null;
        const weights = svCnt > 0 ? new Float32Array(e.memory.buffer, skinWeightBlk.p, svCnt * 4) : null;
        const palettes = palCnt > 0 ? new Float32Array(e.memory.buffer, skinPalBlk.p, palCnt * 1024) : null;
        const bindings = bindCnt > 0 ? readM15SkinBindings(e.memory, skinBindBlk.p, bindCnt) : [];
        renderer.syncSkins3D(meshDescs, joints, weights, palettes, bindings);
        return;
      }
      errors.push('skin export exceeded buffer growth limit');
    };

    const syncCompTextures = () => {
      if (!renderer || !exportsObj) return;
      // Allocate export scratch transiently at 24 MB initial capacity (avoids 2-3x Wasm memory.grow
      // retry cycles on boot AND releases 24-40+ MB back to the Blood allocator after GPU upload).
      let tempBlk = ctbBlk.p !== 0 ? ctbBlk : allocBlk(e, WARM_COMP_TEX_BYTES);
      ctbBlk = { p: 0, bytes: 0 };
      try {
        for (let attempt = 0; attempt < 4; attempt += 1) {
          const cnt = e.mango_web_export_compressed_textures(handle, ctdBlk.p, maxCompTexDescs, tempBlk.p, tempBlk.bytes) >>> 0;
          if (cnt === 0xFFFFFFFF) {
            if (maxCompTexDescs < MAX_COMP_TEX_DESCS_CAP) {
              maxCompTexDescs = Math.min(MAX_COMP_TEX_DESCS_CAP, maxCompTexDescs * 2);
              freeBlk(e, ctdBlk);
              ctdBlk = allocBlk(e, maxCompTexDescs * 32);
            }
            const nextCap = Math.max(tempBlk.bytes + 12 * 1024 * 1024, Math.ceil(tempBlk.bytes * 1.5));
            freeBlk(e, tempBlk);
            tempBlk = allocBlk(e, nextCap);
            continue;
          }
          const descs = readM15CompressedTexDescs(e.memory, ctdBlk.p, cnt);
          let maxEnd = 0;
          for (const d of descs) maxEnd = Math.max(maxEnd, d.byteOffset + d.byteLen);
          const bytes = new Uint8Array(e.memory.buffer, tempBlk.p, maxEnd);
          renderer.syncCompressedTextures(descs, bytes);
          qa.texSyncCount += 1;
          return;
        }
        errors.push('compressed texture export exceeded buffer growth limit');
      } finally {
        freeBlk(e, tempBlk);
      }
    };

    const replaceCanvasForBackendSwitch = () => {
      const fresh = activeCanvas.cloneNode(false) as HTMLCanvasElement;
      fresh.width = activeCanvas.width;
      fresh.height = activeCanvas.height;
      activeCanvas.removeEventListener('webglcontextlost', onWebGlContextLost);
      activeCanvas.removeEventListener('webglcontextrestored', onWebGlContextRestored);
      inputCtrl.dispose();
      activeCanvas.replaceWith(fresh);
      activeCanvas = fresh;
      cachedCanvasW = activeCanvas.clientWidth || cachedCanvasW;
      cachedCanvasH = activeCanvas.clientHeight || cachedCanvasH;
      inputCtrl = attachWebInputListeners(activeCanvas);
      activeCanvas.addEventListener('webglcontextlost', onWebGlContextLost);
      activeCanvas.addEventListener('webglcontextrestored', onWebGlContextRestored);
    };

    recoverWebGl2Context = async () => {
      if (disposed || !exportsObj || !handle || qa.backend !== 'webgl2') return;
      if (resizing || fallbackInFlight) {
        pendingContextRestore = true;
        return;
      }
      fallbackInFlight = true;
      resizing = true;
      try {
        const curSize = computeSize();
        const curW = activeCanvas.width || curSize.w;
        const curH = activeCanvas.height || curSize.h;
        renderer?.dispose();
        renderer = null;
        replaceCanvasForBackendSwitch();
        const next = await createM15WebRenderer({
          canvas: activeCanvas,
          width: curW,
          height: curH,
          preferredBackend: 'webgl2',
          fallbackOnLost: false,
          rebuildOnContextRestored: false,
        });
        renderer = next;
        qa.backend = next.backend;
        e.mango_web_resize(handle, curW, curH);
        e.mango_web_invalidate_gpu_caches?.(handle);
        knownC3dCount = 0;
        knownC2dCount = 0;
        lastMeshDescSig = null;
        lastTangV3Count = -1;
        lastTangMeshCount = -1;
        lastTangMeshFloats = -1;
        syncGpuMeshes();
        syncGpuSkins();
        syncCompTextures();
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        errors.push(`webgl2 context restore: ${msg}`);
        if (!renderer) {
          loopPaused = true;
          showFallback('Graphics Engine Unavailable', `WebGL2 context could not be restored: ${msg}`, opts.onError);
        }
      } finally {
        resizing = false;
        fallbackInFlight = false;
        if (pendingContextRestore) {
          pendingContextRestore = false;
          void recoverWebGl2Context();
        } else if (pendingResize) {
          const pr = pendingResize;
          pendingResize = null;
          void applyResize(pr.w, pr.h);
        }
      }
    };

    const fallbackToWebGl2 = async (reason: string) => {
      if (disposed || fallbackInFlight || !exportsObj || !handle || preferredBackend === 'webgpu' || qa.backend === 'webgl2') {
        if (!disposed && !resizing && !fallbackInFlight) {
          if (pendingContextRestore) {
            pendingContextRestore = false;
            void recoverWebGl2Context();
          } else if (pendingResize) {
            const pr = pendingResize;
            pendingResize = null;
            void applyResize(pr.w, pr.h);
          }
        }
        return;
      }
      if (resizing) {
        pendingFallbackReason = reason;
        return;
      }
      fallbackInFlight = true;
      webgpuUnavailable = true;
      resizing = true;
      console.warn(`[blood-web] falling back to WebGL2 (${reason})`);
      try {
        const curSize = computeSize();
        const curW = activeCanvas.width || curSize.w;
        const curH = activeCanvas.height || curSize.h;
        renderer?.dispose();
        renderer = null;
        replaceCanvasForBackendSwitch();
        const next = await createM15WebRenderer({
          canvas: activeCanvas,
          width: curW,
          height: curH,
          preferredBackend: 'webgl2',
          fallbackOnLost: false,
          rebuildOnContextRestored: false,
        });
        renderer = next;
        qa.backend = next.backend;
        e.mango_web_resize(handle, curW, curH);
        e.mango_web_invalidate_gpu_caches?.(handle);
        knownC3dCount = 0;
        knownC2dCount = 0;
        lastMeshDescSig = null;
        lastTangV3Count = -1;
        lastTangMeshCount = -1;
        lastTangMeshFloats = -1;
        syncGpuMeshes();
        syncGpuSkins();
        syncCompTextures();
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        errors.push(`webgl2 fallback: ${msg}`);
        if (!renderer) {
          loopPaused = true;
          showFallback('Graphics Engine Unavailable', `Super Mango Whimsy could not initialize WebGL2 fallback: ${msg}`, opts.onError);
        }
      } finally {
        resizing = false;
        fallbackInFlight = false;
        pendingFallbackReason = null;
        if (pendingContextRestore) {
          pendingContextRestore = false;
          void recoverWebGl2Context();
        } else if (pendingResize) {
          const pr = pendingResize;
          pendingResize = null;
          void applyResize(pr.w, pr.h);
        }
      }
    };

    onDeviceLost = (info) => {
      const msg =
        info && typeof info === 'object' && 'message' in info
          ? String((info as { message?: unknown }).message || 'device lost')
          : 'device lost';
      if (preferredBackend === 'auto' && qa.backend === 'webgpu') {
        void fallbackToWebGl2(`WebGPU device lost: ${msg}`);
      } else if (!disposed) {
        errors.push(`WebGPU device lost: ${msg}`);
      }
    };

    onGpuError = (message) => {
      gpuErrorCount += 1;
      if (preferredBackend === 'auto' && qa.backend === 'webgpu' && renderedFrameCount <= 30 && gpuErrorCount >= 1) {
        void fallbackToWebGl2(`WebGPU uncaptured errors (${gpuErrorCount}): ${message}`);
      }
    };

    const applyResize = async (w: number, h: number) => {
      if (disposed || !exportsObj) return;
      if (resizing || fallbackInFlight) {
        pendingResize = { w, h };
        return;
      }
      if (w === activeCanvas.width && h === activeCanvas.height) return;
      resizing = true;
      try {
        if (renderer && typeof renderer.resize === 'function') {
          renderer.resize(w, h, 1);
          e.mango_web_resize(handle, w, h);
        } else {
          const prevBackend = qa.backend;
          renderer?.dispose();
          renderer = null;
          let next: M15WebRenderer;
          try {
            next = await createM15WebRenderer({
              canvas: activeCanvas,
              width: w,
              height: h,
              preferredBackend: prevBackend === 'webgpu' ? 'webgpu' : effectivePreferredBackend(),
              fallbackOnLost: false,
              rebuildOnContextRestored: false,
              onDeviceLost,
              onUncapturedError: (ev) => onGpuError?.(extractGpuErrorMessage(ev)),
            });
          } catch (resizeErr) {
            if (prevBackend === 'webgpu' && preferredBackend === 'auto') {
              console.warn(`[blood-web] WebGPU resize failed, falling back to WebGL2 (${resizeErr instanceof Error ? resizeErr.message : String(resizeErr)})`);
              webgpuUnavailable = true;
              replaceCanvasForBackendSwitch();
              next = await createM15WebRenderer({
                canvas: activeCanvas,
                width: w,
                height: h,
                preferredBackend: 'webgl2',
                fallbackOnLost: false,
                rebuildOnContextRestored: false,
              });
            } else {
              throw resizeErr;
            }
          }
          renderer = next;
          qa.backend = next.backend;
          if (next.backend === 'webgl2') webgpuUnavailable = true;
          e.mango_web_resize(handle, w, h);
          e.mango_web_invalidate_gpu_caches?.(handle);
          knownC3dCount = 0;
          knownC2dCount = 0;
          lastMeshDescSig = null;
          lastTangV3Count = -1;
          lastTangMeshCount = -1;
          lastTangMeshFloats = -1;
          syncGpuMeshes();
          syncGpuSkins();
          syncCompTextures();
        }
      } catch (err) {
        errors.push(`resize: ${err instanceof Error ? err.message : String(err)}`);
      } finally {
        resizing = false;
        const fr = pendingFallbackReason;
        pendingFallbackReason = null;
        if (fr && !disposed && !fallbackInFlight && handle && preferredBackend === 'auto' && qa.backend === 'webgpu') {
          void fallbackToWebGl2(fr);
        } else if (pendingContextRestore) {
          pendingContextRestore = false;
          void recoverWebGl2Context();
        } else if (pendingResize) {
          const pr = pendingResize;
          pendingResize = null;
          void applyResize(pr.w, pr.h);
        }
      }
    };

    const scheduleResize = () => {
      if (!mobileDevice) {
        const sz = computeSize();
        void applyResize(sz.w, sz.h);
        return;
      }
      const prevW = lastObservedCssW;
      const prevH = lastObservedCssH;
      computeSize();
      if (Math.abs(cachedCanvasW - prevW) <= 1 && Math.abs(cachedCanvasH - prevH) <= 8) {
        return;
      }
      lastObservedCssW = cachedCanvasW;
      lastObservedCssH = cachedCanvasH;
      if (resizeDebounceTimer !== null) window.clearTimeout(resizeDebounceTimer);
      resizeDebounceTimer = window.setTimeout(() => {
        resizeDebounceTimer = null;
        if (disposed) return;
        const sz = computeSize();
        if (sz.w !== activeCanvas.width || sz.h !== activeCanvas.height) {
          void applyResize(sz.w, sz.h);
        }
      }, 120);
    };
    const onResize = () => {
      scheduleResize();
    };
    const onResizeImmediate = () => {
      if (resizeDebounceTimer !== null) {
        window.clearTimeout(resizeDebounceTimer);
        resizeDebounceTimer = null;
      }
      const sz = computeSize();
      lastObservedCssW = cachedCanvasW;
      lastObservedCssH = cachedCanvasH;
      void applyResize(sz.w, sz.h);
    };
    window.addEventListener('resize', onResize);
    const resizeTarget = activeCanvas.parentElement ?? activeCanvas;
    const resizeObserver =
      typeof ResizeObserver !== 'undefined'
        ? new ResizeObserver(() => {
            scheduleResize();
          })
        : null;
    resizeObserver?.observe(resizeTarget);

    qa.selectStage = async (stageId: string): Promise<boolean> => {
      const norm = normalizeStageParam(stageId) ?? stageId;
      const bi = biomeFromStageId(norm);
      if (norm !== 'w1_p1') await ensureExtraModels();
      if (bi > 0) await ensureBiomeTextures(bi);
      const ok = withTempBytes(e, encoder.encode(norm), (p, n) => e.mango_web_select_stage(handle, p, n));
      if (ok) {
        activeCustomLevel = null;
        activePack = null;
        activePackIdx = 0;
        activePackCode = null;
        activeLevelCode = null;
        qa.stageId = norm;
        qa.biome = bi;
        if (drsEnabled) {
          drsGovernor.reset();
          const sz = computeSize();
          if (sz.w !== activeCanvas.width || sz.h !== activeCanvas.height) {
            void applyResize(sz.w, sz.h);
          }
        }
        applyEffectiveLighting();
        void audio.setBiome(bi);
        audio.resetPlaybackState();
        armReleaseLatch();
        syncHudStageMeta(norm);
        syncBrowserStageUrl(norm, false);
        syncRichPresence(norm);
        hudUi?.updateTimer(0);
        clearPendingVictoryModal();
        prevHudPaused = false;
        prevHudVictory = false;
        prevHudGameOver = false;
        resetHudEventTrackers(readHudSnapshot());
        if (!shotParam && hudUi) {
          const meta = getWorldAndPhaseForStage(norm);
          hudUi.showToast(`${meta.phaseCode} · ${meta.name}`, 1800, 'checkpoint');
        }
      }
      return ok !== 0;
    };
    qa.setStudioMode = (inStudio: boolean) => {
      e.mango_web_set_studio_mode(handle, inStudio ? 1 : 0);
      qa.inStudio = inStudio;
      if (inStudio) {
        audio.stopMusicForEdit(0.25);
        void ensureExtraModels();
      } else {
        void audio.setBiome(qa.biome);
      }
    };
    qa.setQaCamera = (active: boolean, camX: number, playerXPx: number, playerYPx: number) => {
      e.mango_web_set_qa_camera(handle, active ? 1 : 0, camX, playerXPx, playerYPx);
    };
    qa.setQaWonder = (mix: number) => {
      e.mango_web_set_qa_wonder(handle, mix);
      if (Number.isFinite(mix) && mix >= 0) {
        qa.wonderMix = Math.max(0, Math.min(1, mix));
      }
    };
    qa.setGraphicsOptions = (gfx) => {
      if (gfx.quality) {
        qualityManuallySet = true;
        currentSettings.quality = gfx.quality;
      }
      if (typeof gfx.gtao === 'boolean') currentSettings.gtao = gfx.gtao;
      if (typeof gfx.dof === 'boolean') currentSettings.dof = gfx.dof;
      if (typeof gfx.bloom === 'boolean') currentSettings.bloom = gfx.bloom;
      hudUi?.syncSettingsUi(currentSettings, currentVolumes);
      return applyGraphicsOptions();
    };
    qa.setLoopPaused = (paused: boolean) => {
      loopPaused = Boolean(paused);
      if (!loopPaused && !disposed && rafId === 0) {
        rafId = requestAnimationFrame(stepFrame);
      }
    };
    qa.waitFrames = (count: number) =>
      new Promise<void>((resolve) => {
        let left = Math.max(1, count | 0);
        const tick = () => {
          left -= 1;
          if (left <= 0) resolve();
          else frameWaiters.push(tick);
        };
        frameWaiters.push(tick);
      });

    let lastFrameWorkMs = 0;
    const ext3dCopy = new Uint8Array(M15_EXT3D_BYTES);
    let c3dDrawsCopy = new Uint8Array(0);
    let c2dDrawsCopy = new Uint8Array(0);
    let lastC3dDescs: ReturnType<typeof readM15Shader3DDescs> = [];
    let lastC2dDescs: ReturnType<typeof readM15Shader2DDescs> = [];

    const stepFrame = (rafNow?: number) => {
      if (disposed || !scratch || !exportsObj) return;
      const now = typeof rafNow === 'number' && Number.isFinite(rafNow) ? rafNow : performance.now();
      const rawDt = (now - lastTime) / 1000;
      const dt = snapFrameDeltaSec(rawDt);
      lastTime = now;

      if (firstFrameDone && drsEnabled && !qa.paused && !resizing && !fallbackInFlight && rawDt > 0 && rawDt <= 0.12) {
        const lockQuality = qualityManuallySet || !mobileDevice;
        const drsRes = drsGovernor.update(rawDt * 1000, now, lockQuality, lastFrameWorkMs);
        if (drsRes.stepDownQuality && currentSettings.quality !== 'balanced') {
          const nextQ: GameSettings['quality'] =
            currentSettings.quality === 'cinematic'
              ? 'ultra'
              : currentSettings.quality === 'ultra'
                ? 'high'
                : 'balanced';
          currentSettings.quality = nextQ;
          if (nextQ === 'high' || nextQ === 'balanced') currentSettings.gtao = false;
          if (nextQ === 'balanced') currentSettings.dof = false;
          hudUi?.syncSettingsUi(currentSettings, currentVolumes);
          applyGraphicsOptions();
        } else if (drsRes.changed) {
          const sz = computeSize();
          if (sz.w !== activeCanvas.width || sz.h !== activeCanvas.height) {
            void applyResize(sz.w, sz.h);
          }
        }
      }

      try {
        if (!resizing && !fallbackInFlight && !glContextLost && renderer) {
        if (renderer.isLost?.() && qa.backend === 'webgpu' && preferredBackend === 'auto') {
          void fallbackToWebGl2('device lost');
          return;
        }
        if (hudUi) {
          const physKeys = inputCtrl.state.keys;
          const physPressed = inputCtrl.state.pressed;
          effKeys.clear();
          effPressed.clear();
          syncBoundSets();
          // Pass through only non-gameplay physical keys (e.g. Escape); rebound default keys stop firing old actions.
          for (const k of physKeys) {
            if (!boundCodes.has(k) && !DEFAULT_WASM_GAMEPLAY_KEYS.has(k)) effKeys.add(k);
          }
          for (const k of physPressed) {
            if (!boundCodes.has(k) && !DEFAULT_WASM_GAMEPLAY_KEYS.has(k)) effPressed.add(k);
          }
          const ti = hudUi.getTouchInput();
          touchActive.left = ti.left;
          touchActive.right = ti.right;
          touchActive.up = ti.up;
          touchActive.down = ti.down;
          touchActive.jump = ti.jump;
          touchActive.run = ti.run;
          const pads = getConnectedGamepads();
          syncConnectedControllerName(pads);
          const padPauseNow = pads.some((gp) => isPadButtonDown(gp, 9));
          if (padPauseNow && !prevPadPause) {
            effKeys.add('Escape');
            effPressed.add('Escape');
          } else if (padPauseNow) {
            effKeys.add('Escape');
          }
          prevPadPause = padPauseNow;

          let nextTouchMask = 0;
          let nextPadMask = 0;
          for (let ai = 0; ai < GAMEPAD_ACTIONS.length; ai += 1) {
            const action = GAMEPAD_ACTIONS[ai];
            const bit = 1 << ai;
            const canonCode = CANONICAL_ACTION_KEYS[action];
            const tOn = touchActive[action];
            const pRaw = readPadActionState(pads, action);
            const kRaw = isKbdActionDown(physKeys, action);
            const kPressedRaw = isKbdActionDown(physPressed, action);
            if (!kRaw) kbdLatchActions.delete(action);
            if (!pRaw) padLatchActions.delete(action);
            const kDown = kRaw && !kbdLatchActions.has(action);
            const kPressed = kPressedRaw && !kbdLatchActions.has(action);
            const pOn = pRaw && !padLatchActions.has(action);
            if (tOn) nextTouchMask |= bit;
            if (pOn) nextPadMask |= bit;
            const tPressed = tOn && (prevTouchMask & bit) === 0;
            const pPressed = pOn && (prevPadMask & bit) === 0;
            if (kDown || tOn || pOn) effKeys.add(canonCode);
            if (kPressed || tPressed || pPressed) {
              effPressed.add(canonCode);
              dismissWelcomeOnce();
            }
          }
          prevTouchMask = nextTouchMask;
          prevPadMask = nextPadMask;
          inputCtrl.state.keys = effKeys;
          inputCtrl.state.pressed = effPressed;
          try {
            inputCtrl.writePacketEx(e.memory, inpBlk.p, 0, 1, true);
          } finally {
            physPressed.clear();
            inputCtrl.state.keys = physKeys;
            inputCtrl.state.pressed = physPressed;
          }
        } else if (opts.startInStudio && (!studioPlaytestActive || isTypingElement(document.activeElement))) {
          const physKeys = inputCtrl.state.keys;
          const physPressed = inputCtrl.state.pressed;
          inputCtrl.state.keys = emptyKeySet;
          inputCtrl.state.pressed = emptyKeySet;
          try {
            inputCtrl.writePacketEx(e.memory, inpBlk.p, 0, 1, true);
          } finally {
            physPressed.clear();
            inputCtrl.state.keys = physKeys;
            inputCtrl.state.pressed = physPressed;
          }
        } else {
          inputCtrl.writePacketEx(e.memory, inpBlk.p, 0, 1);
        }
        const t0 = performance.now();
        const ok = e.mango_web_step_and_render(
          handle,
          inpBlk.p,
          dt,
          scratch.v3.p, LIMITS.maxV3, scratch.i3.p, LIMITS.maxI3, scratch.d3.p, LIMITS.maxD3, scratch.u3.p, LIMITS.maxU3,
          scratch.v2.p, LIMITS.maxV2, scratch.i2.p, LIMITS.maxI2, scratch.d2.p, LIMITS.maxD2,
          scratch.td.p, LIMITS.maxTd, scratch.tp.p, LIMITS.maxTp, scratch.hdr.p,
          scratch.sd3.p, LIMITS.maxSd3, scratch.d3x.p, LIMITS.maxD3x, scratch.inst.p, LIMITS.maxInst,
          scratch.d2x.p, LIMITS.maxD2x, scratch.rtd.p, LIMITS.maxRtd, scratch.pfx.p, LIMITS.maxPfx,
          scratch.env.p, scratch.sky.p, scratch.ehdr.p,
          ext3Blk.p,
          c3dDescBlk.p, MAX_C3D_DESCS, c3dDrawBlk.p, MAX_C3D_DRAWS, c3dSrcBlk.p, MAX_C3D_SRC,
          c2dDescBlk.p, MAX_C2D_DESCS, c2dDrawBlk.p, MAX_C2D_DRAWS, c2dSrcBlk.p, MAX_C2D_SRC,
          v3tBlk.p, LIMITS.maxV3 * 4, tmdBlk.p, MAX_TANG_DESCS * 4, tmtBlk.p, MAX_TANG_FLOATS, tcBlk.p, 4,
          statusBlk.p, 16,
        );
        if (ok) {
          // Copy status scalars out before any export call that can trigger `memory.grow()` and detach views.
          ensureMemViews();
          const st0 = st0View;
          const biome = st0[0];
          const sfxMask = st0[1];
          const flags = st0[2];
          const stCoins = st0[3];
          const stHearts = st0[4];
          const stWonderCoins = st0[5];
          const stWorld = st0[6];
          const stPhase = st0[7];
          const stModelsLoaded = st0[8];
          const stTexturesLoaded = st0[9];
          const c3dOk = st0[11] !== 0;
          const c2dOk = st0[12] !== 0;
          const tangOk = st0[13] !== 0;
          const compTexDirty = (st0[14] & 1) !== 0;
          const meshesDirty = (st0[14] & 2) !== 0;
          const stSkinnedLoaded = st0[15];

          const meshesChanged = (!firstFrameDone || meshesDirty || lastMeshDescSig === null)
            ? syncGpuMeshes()
            : false;
          if (!firstFrameDone || stSkinnedLoaded > 0) {
            syncGpuSkins();
          }
          if (!firstFrameDone || compTexDirty) {
            syncCompTextures();
          }

          // Read `ehdr` strictly after `syncGpuMeshes`/`syncGpuSkins`/`syncCompTextures` so `memory.grow()` cannot detach it.
          ensureMemViews();
          const ehdr0 = ehdr0View;
          const hdr0 = hdr0View;
          lastDrawCalls =
            (hdr0[2] | 0) +
            (hdr0[6] | 0) +
            (ehdr0[0] | 0) +
            (ehdr0[1] | 0) +
            (ehdr0[3] | 0) +
            (ehdr0[11] | 0) +
            (ehdr0[14] >>> 16);
          lastFrameTris = lastMeshTriCount + Math.floor(((hdr0[1] >>> 0) + (hdr0[5] >>> 0)) / 3);
          const d3ExCount = Math.min(ehdr0[1], LIMITS.maxD3x);
          const hasExt3d = (ehdr0[9] & 1) !== 0;
          const palCount = typeof e.mango_web_export_ext_3d_palette === 'function'
            ? e.mango_web_export_ext_3d_palette(handle, ext3PalBlk.p, 64, d3ExtIdxBlk.p, LIMITS.maxD3x)
            : 0;
          if (palCount > 0) {
            renderer.setExt3DPalette(
              new Uint8Array(e.memory.buffer, ext3PalBlk.p, palCount * M15_EXT3D_BYTES),
              palCount,
              new Uint32Array(e.memory.buffer, d3ExtIdxBlk.p, d3ExCount),
            );
          } else if (hasExt3d) {
            renderer.setExt3D(readM15Ext3D(e.memory, ext3Blk.p, ext3dCopy));
          }
          ensureMemViews();
          const ehdr = ehdr0View;
          if (c3dOk) {
            const descCount = ehdr[10];
            const drawCount = ehdr[11];
            const srcBytesLen = ehdr[12];
            let descsSame = descCount === knownC3dCount && lastC3dDescs.length === descCount;
            if (descsSame && descCount > 0) {
              const rawU = new Uint32Array(e.memory.buffer, c3dDescBlk.p, descCount * 10);
              for (let i = 0; i < descCount; i += 1) {
                if (rawU[i * 10] !== knownC3dSlots[i] || rawU[i * 10 + 1] !== knownC3dGens[i]) {
                  descsSame = false;
                  break;
                }
              }
            }
            let descs = lastC3dDescs;
            let srcBytes = emptyU8;
            if (!descsSame) {
              descs = readM15Shader3DDescs(e.memory, c3dDescBlk.p, descCount);
              let needSrc = false;
              for (let i = 0; i < descs.length; i += 1) {
                const d = descs[i];
                let found = false;
                for (let j = 0; j < knownC3dCount; j += 1) {
                  if (knownC3dSlots[j] === d.slot && knownC3dGens[j] === d.gen) {
                    found = true;
                    break;
                  }
                }
                if (!found) {
                  needSrc = true;
                  break;
                }
              }
              srcBytes = needSrc
                ? new Uint8Array(e.memory.buffer, c3dSrcBlk.p, srcBytesLen).slice()
                : emptyU8;
              for (let i = 0; i < descs.length; i += 1) {
                knownC3dSlots[i] = descs[i].slot;
                knownC3dGens[i] = descs[i].gen;
              }
              knownC3dCount = descs.length;
              lastC3dDescs = descs;
            }
            const needC3dBytes = drawCount * 1552;
            if (needC3dBytes > c3dDrawsCopy.byteLength) c3dDrawsCopy = new Uint8Array(needC3dBytes);
            const drawBytes = readM15Shader3DDraws(e.memory, c3dDrawBlk.p, drawCount, c3dDrawsCopy);
            renderer.syncShaders3D(descs, srcBytes, drawBytes);
          } else if (!reportedC3dOverflow && (ehdr[10] > 0 || ehdr[12] > MAX_C3D_SRC)) {
            reportedC3dOverflow = true;
            const msg = `c3d shader export overflow: ${ehdr[12]} B > ${MAX_C3D_SRC} B (descs=${ehdr[10]})`;
            qa.errors.push(msg);
            console.error('[smw-blood]', msg);
          }
          if (c2dOk) {
            const descCount = ehdr[14] & 0xFFFF;
            const drawCount = ehdr[14] >>> 16;
            const srcBytesLen = ehdr[15];
            let descsSame = descCount === knownC2dCount && lastC2dDescs.length === descCount;
            if (descsSame && descCount > 0) {
              const rawU = new Uint32Array(e.memory.buffer, c2dDescBlk.p, descCount * 8);
              for (let i = 0; i < descCount; i += 1) {
                if (rawU[i * 8] !== knownC2dSlots[i] || rawU[i * 8 + 1] !== knownC2dGens[i]) {
                  descsSame = false;
                  break;
                }
              }
            }
            let descs = lastC2dDescs;
            let srcBytes = emptyU8;
            if (!descsSame) {
              descs = readM15Shader2DDescs(e.memory, c2dDescBlk.p, descCount);
              let needSrc = false;
              for (let i = 0; i < descs.length; i += 1) {
                const d = descs[i];
                let found = false;
                for (let j = 0; j < knownC2dCount; j += 1) {
                  if (knownC2dSlots[j] === d.slot && knownC2dGens[j] === d.gen) {
                    found = true;
                    break;
                  }
                }
                if (!found) {
                  needSrc = true;
                  break;
                }
              }
              srcBytes = needSrc
                ? new Uint8Array(e.memory.buffer, c2dSrcBlk.p, srcBytesLen).slice()
                : emptyU8;
              for (let i = 0; i < descs.length; i += 1) {
                knownC2dSlots[i] = descs[i].slot;
                knownC2dGens[i] = descs[i].gen;
              }
              knownC2dCount = descs.length;
              lastC2dDescs = descs;
            }
            const needC2dBytes = drawCount * 368;
            if (needC2dBytes > c2dDrawsCopy.byteLength) c2dDrawsCopy = new Uint8Array(needC2dBytes);
            const drawBytes = readM15Shader2DDraws(e.memory, c2dDrawBlk.p, drawCount, c2dDrawsCopy);
            renderer.syncShaders2D(descs, srcBytes, drawBytes);
          } else if (!reportedC2dOverflow && ((ehdr[14] & 0xFFFF) > 0 || ehdr[15] > MAX_C2D_SRC)) {
            reportedC2dOverflow = true;
            const msg = `c2d shader export overflow: ${ehdr[15]} B > ${MAX_C2D_SRC} B (descs=${ehdr[14] & 0xFFFF})`;
            qa.errors.push(msg);
            console.error('[smw-blood]', msg);
          }
          if (tangOk) {
            ensureMemViews();
            const tc = tcView;
            if (!firstFrameDone || meshesChanged || lastTangMeshCount < 0 || tc[0] > 0 || tc[2] > 0 || tc[0] !== lastTangV3Count || tc[1] !== lastTangMeshCount || tc[2] !== lastTangMeshFloats) {
              const v3t = tc[0] > 0 ? new Float32Array(e.memory.buffer, v3tBlk.p, tc[0]) : null;
              const md = readM15TangentMeshDescs(e.memory, tmdBlk.p, tc[1]);
              const mt = tc[2] > 0 ? new Float32Array(e.memory.buffer, tmtBlk.p, tc[2]) : null;
              renderer.syncTangents3D(v3t, md, mt);
              lastTangV3Count = tc[0];
              lastTangMeshCount = tc[1];
              lastTangMeshFloats = tc[2];
            }
          }

          renderer.renderPrepared(e, scratch);
          renderedFrameCount += 1;
          if (activePopupCount > 0) {
            tickWorldPopups(performance.now());
          }

          // Lazy-load biome textures & models (and retry after backoff if a previous attempt failed).
          if (!loadedBiomes.has(biome)) {
            void ensureBiomeTextures(biome);
          }
          qa.biome = biome;
          qa.inStudio = (flags & FLAG_IN_STUDIO) !== 0;
          qa.paused = (flags & FLAG_PAUSED) !== 0;
          qa.coins = stCoins;
          qa.hearts = stHearts;
          qa.wonderCoins = stWonderCoins;
          qa.playerX = e.mango_web_get_player_x(handle);
          qa.playerY = typeof e.mango_web_get_player_y === 'function' ? e.mango_web_get_player_y(handle) : 0;
          qa.modelsLoaded = stModelsLoaded;
          qa.texturesLoaded = stTexturesLoaded;
          qa.skinnedLoaded = stSkinnedLoaded;
          qa.wasmMemoryBytes = e.memory.buffer.byteLength;
          if (!activeCustomLevel && stWorld > 0 && stPhase > 0) qa.stageId = `w${stWorld}_p${stPhase}`;

          const hSnap = readHudSnapshot();
          if (opts.startInStudio) studioPlaytestActive = hSnap.inPlaytest;
          const inWater = (flags & FLAG_IN_WATER) !== 0;
          const bridgeCreak = (flags & FLAG_SFX_BRIDGE_CREAK) !== 0;
          const floatCrumble = (flags & FLAG_SFX_FLOAT_CRUMBLE) !== 0;
          const axeWhoosh = (flags & FLAG_SFX_AXE_WHOOSH) !== 0;
          const flameErupt = (flags & FLAG_SFX_FLAME_ERUPT) !== 0;
          const fishBreach = (flags & FLAG_SFX_FISH_BREACH) !== 0;
          const birdChirp = (flags & FLAG_SFX_BIRD_CHIRP) !== 0;
          const spiderHop = (flags & FLAG_SFX_SPIDER_HOP) !== 0;
          const sawNear = (flags & FLAG_SFX_SAW_NEAR) !== 0;
          const stompCombo = (flags >>> 16) & 0x0f;
          const stereoPan = Math.max(-0.75, Math.min(0.75, (hSnap.playerXPx / 48.0 - hSnap.camX) / 5.5));
          const microCueMask = hSnap.microCueMask;
          if (sfxMask || microCueMask || bridgeCreak || floatCrumble || axeWhoosh || flameErupt || fishBreach || birdChirp || spiderHop || sawNear) {
            sfxCtxScratch.pan = stereoPan;
            sfxCtxScratch.eventPan = hSnap.eventPan;
            sfxCtxScratch.surfaceIdx = hSnap.surfaceIdx;
            sfxCtxScratch.microCueMask = microCueMask;
            sfxCtxScratch.stompCombo = stompCombo;
            sfxCtxScratch.bridgeCreak = bridgeCreak;
            sfxCtxScratch.floatCrumble = floatCrumble;
            sfxCtxScratch.axeWhoosh = axeWhoosh;
            sfxCtxScratch.flameErupt = flameErupt;
            sfxCtxScratch.fishBreach = fishBreach;
            sfxCtxScratch.birdChirp = birdChirp;
            sfxCtxScratch.spiderHop = spiderHop;
            sfxCtxScratch.sawNear = sawNear && hSnap.sawIntensity <= 0.01;
            sfxCtxScratch.wonderCoins = hSnap.wonderCoins;
            sfxCtxScratch.totalWonderCoins = hSnap.totalWonderCoins;
            audio.playSfxMask(sfxMask, sfxCtxScratch);
          }
          if (hudUi && !qa.paused && !qa.inStudio) {
            if ((sfxMask & SFX_WALL_JUMP) !== 0) hudUi.triggerHaptic('wall_jump');
            if ((sfxMask & SFX_WATER_SKIM) !== 0) hudUi.triggerHaptic('water_skim');
            else if ((sfxMask & SFX_JUMP) !== 0) hudUi.triggerHaptic('jump');
          }
          const loopsSilenced = qa.paused || (qa.inStudio && !studioPlaytestActive);
          audio.setWaterfallProximity(loopsSilenced ? 0 : hSnap.waterfallIntensity, hSnap.waterfallPan);
          audio.setSawProximity(loopsSilenced ? 0 : hSnap.sawIntensity, hSnap.sawPan);
          audio.setPaused(qa.paused);
          audio.setUnderwater(inWater);
          if (!qa.inStudio && audio.needsBiomeSync(biome)) void audio.setBiome(biome);
          audio.setDynamicMix(
            Math.min(1, Math.abs(hSnap.playerVx) / 4.5),
            hSnap.starPowerSec > 0,
            (flags & FLAG_WONDER_ACTIVE) !== 0,
          );

          const takeIoBytes = (fn: (ptr: number, cap: number) => number): Uint8Array<ArrayBuffer> | null => {
            const MAX_IO_GROW = 16 * 1024 * 1024;
            for (let attempt = 0; attempt < 2; attempt += 1) {
              const n = fn(ioBlk.p, ioBlk.bytes);
              if (n <= 0) return null;
              if (n <= ioBlk.bytes) {
                const copy = new Uint8Array(n);
                copy.set(new Uint8Array(e.memory.buffer, ioBlk.p, n));
                return copy;
              }
              if (n > MAX_IO_GROW) return null;
              freeBlk(e, ioBlk);
              ioBlk = allocBlk(e, Math.min(MAX_IO_GROW, Math.max(ioBlk.bytes * 2, n)));
            }
            return null;
          };

          if ((flags & FLAG_CLOUD_DIRTY) !== 0) {
            const payload = takeIoBytes((p, cap) => e.mango_web_take_cloud_save(handle, p, cap));
            if (payload) {
              try {
                const cloudJson = decoder.decode(payload);
                localStorage.setItem(CLOUD_KEY, cloudJson);
                syncSteamProgressFromCloudEnvelope(cloudJson);
              } catch {
                // Ignore storage quota errors
              }
            }
          }
          if ((flags & FLAG_CLIPBOARD_DIRTY) !== 0) {
            const payload = takeIoBytes((p, cap) => e.mango_web_take_clipboard(handle, p, cap));
            if (payload && navigator.clipboard?.writeText) {
              const txt = decoder.decode(payload);
              void navigator.clipboard.writeText(txt).catch(() => {});
            }
          }
          if ((flags & FLAG_DOWNLOAD_DIRTY) !== 0) {
            const nameLen = e.mango_web_take_download_meta(handle, ioBlk.p, Math.min(256, ioBlk.bytes));
            const fileName = nameLen > 0 ? decoder.decode(new Uint8Array(e.memory.buffer, ioBlk.p, nameLen)) : 'mango_stage.json';
            const payload = takeIoBytes((p, cap) => e.mango_web_take_download_bytes(handle, p, cap));
            if (payload) {
              const mime = fileName.endsWith('.png') ? 'image/png' : 'application/json';
              const blobUrl = URL.createObjectURL(new Blob([payload], { type: mime }));
              const a = document.createElement('a');
              a.href = blobUrl;
              a.download = fileName;
              document.body.appendChild(a);
              a.click();
              a.remove();
              window.setTimeout(() => URL.revokeObjectURL(blobUrl), 1000);
            }
          }

          qa.totalCoins = hSnap.totalCoins;
          qa.wonderMix = hSnap.wonderMix;
          qa.wonderActive = hSnap.wonderActive;
          qa.wonderSeedCollected = hSnap.wonderSeedCollected;
          qa.score = hSnap.score;
          qa.lives = hSnap.lives;
          if (hudUi) {
            if (!hudEventsInit) {
              resetHudEventTrackers(hSnap);
            }
            if (startPlayerXPx === null) startPlayerXPx = hSnap.playerXPx;
            if (!welcomeDismissed && (Math.abs(hSnap.playerXPx - startPlayerXPx) > 3.0 || hSnap.victory || hSnap.gameOver || hSnap.paused)) {
              dismissWelcomeOnce();
            }
            if (!qa.inStudio && !controlsHintHidden && ((welcomeDismissed && hSnap.timerSec > 4.5) || hSnap.wonderActive)) {
              hideControlsHintOnce();
            }
            if (!activeCustomLevel && hSnap.activeWorld > 0 && hSnap.activePhase > 0 && (hSnap.activeWorld !== prevHudWorld || hSnap.activePhase !== prevHudPhase)) {
              prevHudWorld = hSnap.activeWorld;
              prevHudPhase = hSnap.activePhase;
              syncHudStageMeta(`w${hSnap.activeWorld}_p${hSnap.activePhase}`);
              syncRichPresence(`w${hSnap.activeWorld}_p${hSnap.activePhase}`);
            }
            hudStatsScratch.hearts = hSnap.hearts;
            hudStatsScratch.maxHearts = hSnap.maxHearts;
            hudStatsScratch.lives = hSnap.lives;
            hudStatsScratch.score = hSnap.score;
            hudStatsScratch.coinsCollected = hSnap.coins;
            hudStatsScratch.totalCoins = hSnap.totalCoins;
            hudStatsScratch.checkpointActive = hSnap.checkpointActive;
            hudUi.updateStats(hudStatsScratch);
            hudProgFlagsScratch.checkpoint = hSnap.checkpointActive;
            hudProgFlagsScratch.whimsy = hSnap.wonderActive || hSnap.wonderSeedCollected;
            hudProgFlagsScratch.goal = hSnap.victory;
            hudUi.updateProgress(hSnap.progress01, hudProgFlagsScratch);
            hudUi.setWonderProgress(
              hSnap.wonderCoins,
              hSnap.totalWonderCoins,
              hSnap.wonderSeedCollected,
              hSnap.wonderActive,
            );
            hudUi.updateTimer(hSnap.timerSec);
            if (hSnap.pSwitchSec > 0) {
              pSwitchPeakSec = Math.max(pSwitchPeakSec, hSnap.pSwitchSec);
            } else {
              pSwitchPeakSec = 0;
            }
            const clearCond = activeCustomLevel ? normalizeClearCondition(activeCustomLevel.clear_condition) : 'reach_goal';
            const clearCondLabel = clearCond !== 'reach_goal' ? CLEAR_CONDITION_META[clearCond].shortLabel : undefined;
            const clearCondMet =
              clearCond === 'all_wonder_coins'
                ? hSnap.totalWonderCoins > 0 && hSnap.wonderCoins >= hSnap.totalWonderCoins
                : clearCond === 'no_damage'
                  ? hSnap.noDamage
                  : clearCond === 'speedrun_par'
                    ? hSnap.timerSec <= hSnap.parTimeSec
                    : undefined;
            hudTriggerScratch.keysCollected = hSnap.keysCollected;
            hudTriggerScratch.totalKeys = hSnap.totalKeys;
            hudTriggerScratch.pSwitchRemainingSec = hSnap.pSwitchSec;
            hudTriggerScratch.pSwitchDurationSec = Math.max(1, pSwitchPeakSec);
            hudTriggerScratch.clearConditionLabel = clearCondLabel;
            hudTriggerScratch.clearConditionMet = clearCondMet;
            hudUi.updateTriggerStatus(hudTriggerScratch);
            themeSync?.sync(qa.wonderMix > 0.5 ? '#05081e' : (BIOME_THEME_HEX[qa.biome] ?? '#1c88eb'));

            // World-space floating popups + bottom toast notifications on monotonic gameplay transitions
            if (hudEventsInit) {
              let deferPopScore = false;
              let deferPopHearts = false;
              let comboOneUpTriggered = false;
              const pendingToasts: Array<{ msg: string; dur: number; variant: 'default' | 'checkpoint' | 'whimsy' | 'life' }> = [];
              if (hSnap.hearts < prevEvtHearts) {
                hudUi.pulseHurt();
                hudUi.triggerHaptic('hurt');
                triggerGamepadRumble(130, 0.45, 0.78);
              }
              if ((microCueMask & MICRO_GOAL_LOCKED) !== 0) {
                const nowMs = performance.now();
                if (nowMs - lastGoalLockedToastMs >= 1400) {
                  lastGoalLockedToastMs = nowMs;
                  pendingToasts.push({ msg: 'Goal Locked! Complete objective or collect keys first!', dur: 1800, variant: 'default' });
                }
              }
              if ((microCueMask & MICRO_SECRET_STASH) !== 0) {
                deferPopScore = true;
                hudUi.triggerHaptic('secret');
                spawnWorldPopup('+500 SECRET!', '#7effa1', hSnap, 1.18);
                pendingToasts.push({ msg: 'Secret Stash Found! +500', dur: 1800, variant: 'life' });
              }
              if (hSnap.coins > prevEvtCoins) {
                if (!shotParam && !qa.inStudio) recordCoinCollected(hSnap.coins - prevEvtCoins);
                deferPopScore = true;
                hudUi.triggerHaptic('coin');
                spawnWorldPopup('+100', '#ffe46b', hSnap, 0.96);
              }
              if (hSnap.keysCollected > prevEvtKeys && !shotParam && !qa.inStudio) {
                notifyUnlockedAchievements(recordKeyCollected());
              }
              if (hSnap.pSwitchesTriggered > prevEvtPSwitches && !shotParam && !qa.inStudio) {
                notifyUnlockedAchievements(recordPSwitchActivated());
              }
              if (hSnap.wonderBudsBloomed > prevEvtBuds) {
                hudUi.triggerHaptic('whimsy');
                triggerGamepadRumble(60, 0.3, 0.45);
                if (hSnap.lastBudReward === 2) {
                  spawnWorldPopup('BLOOM HOP!', '#ff7cf0', hSnap, 1.08);
                } else if (hSnap.lastBudReward === 3) {
                  deferPopScore = true;
                  spawnWorldPopup('+300 SPARKLE!', '#7ceeff', hSnap, 1.05);
                } else {
                  deferPopScore = true;
                  spawnWorldPopup('+500 BLOSSOM!', '#ffe066', hSnap, 1.08);
                }
              } else if (hSnap.bloomHopCount > prevEvtBloomHops) {
                hudUi.triggerHaptic('whimsy');
                triggerGamepadRumble(60, 0.3, 0.45);
                spawnWorldPopup('BLOOM HOP!', '#ff7cf0', hSnap, 1.04);
              }
              if (hSnap.yellowStars > prevEvtYellowStars) {
                deferPopScore = true;
                hudUi.triggerHaptic('coin');
                spawnWorldPopup('+300 BONUS!', '#ffe46b', hSnap, 1.08);
              }
              const stompDelta = Math.max(0, hSnap.stomps - prevEvtStomps);
              if (stompDelta > 0 && !shotParam && !qa.inStudio) {
                for (let si = 0; si < stompDelta; si += 1) {
                  notifyUnlockedAchievements(recordEnemyStomped());
                }
              }
              const enemyPopup = formatEnemyStompPopup(stompCombo, microCueMask, stompDelta > 0);
              if (enemyPopup) {
                deferPopScore = true;
                hudUi.triggerHaptic('land');
                triggerGamepadRumble(65, 0.35, 0.55);
                spawnWorldPopup(enemyPopup.text, enemyPopup.color, hSnap, enemyPopup.scale);
                if (enemyPopup.isComboOneUp) {
                  comboOneUpTriggered = true;
                  deferPopHearts = true;
                  pendingToasts.push({ msg: 'COMBO 1-UP!', dur: 1500, variant: 'life' });
                }
              }
              if (hSnap.checkpointActive && !prevEvtCheckpoint) {
                hudUi.triggerHaptic('whimsy');
                triggerGamepadRumble(90, 0.4, 0.3);
                spawnWorldPopup('CHECKPOINT!', '#66f0ff', hSnap, 1.12);
                pendingToasts.push({ msg: 'Checkpoint Reached!', dur: 1600, variant: 'checkpoint' });
              }
              if (hSnap.wonderCoins > prevEvtWonderCoins) {
                if (!shotParam && !qa.inStudio) recordWonderCoinCollected();
                const wcTotal = Math.max(hSnap.totalWonderCoins, hSnap.wonderCoins);
                const wcTxt = wcTotal > 0 && hSnap.wonderCoins >= wcTotal
                  ? `ALL ${hSnap.wonderCoins}/${wcTotal} WHIMSY`
                  : `WHIMSY ${hSnap.wonderCoins}/${wcTotal}!`;
                deferPopScore = true;
                hudUi.triggerHaptic('whimsy');
                triggerGamepadRumble(80, 0.35, 0.55);
                spawnWorldPopup(wcTxt, '#d892ff', hSnap, 1.15);
                pendingToasts.push({ msg: `Whimsy Coin ${hSnap.wonderCoins}/${wcTotal}!`, dur: 1600, variant: 'whimsy' });
              }
              if (hSnap.wonderActive && !prevEvtWonderActive) {
                hudUi.triggerHaptic('whimsy');
                triggerGamepadRumble(140, 0.45, 0.72);
                spawnWorldPopup('WHIMSY BLOOM!', '#7cf4ff', hSnap, 1.24);
                pendingToasts.push({ msg: 'WHIMSY BLOOM! Ride the Wave!', dur: 2200, variant: 'whimsy' });
              }
              if (hSnap.wonderSeedCollected && !prevEvtWonderSeed) {
                if (!shotParam && !qa.inStudio) notifyUnlockedAchievements(recordWonderSeedCollected());
                deferPopScore = true;
                hudUi.triggerHaptic('whimsy');
                triggerGamepadRumble(160, 0.45, 0.7);
                spawnWorldPopup('WHIMSY SEED! +1000', '#7effa1', hSnap, 1.22);
                pendingToasts.push({ msg: 'WHIMSY SEED! +1000', dur: 2200, variant: 'whimsy' });
              }
              if (hSnap.lives > prevEvtLives && !comboOneUpTriggered) {
                const diff = hSnap.lives - prevEvtLives;
                deferPopHearts = true;
                spawnWorldPopup(diff > 1 ? `${diff}-UP!` : '1-UP!', '#7effa1', hSnap, 1.20);
                pendingToasts.push({ msg: diff > 1 ? `${diff}-UP! Extra Lives!` : '1-UP! Extra Life!', dur: 1600, variant: 'life' });
              }
              if (deferPopScore) scheduleHudFlair(() => hudUi?.popScore(), 0);
              if (deferPopHearts) scheduleHudFlair(() => hudUi?.popHearts(), 0);
              const toastDelay = deferPopScore || deferPopHearts ? 24 : 0;
              for (let ti = 0; ti < pendingToasts.length; ti++) {
                const t = pendingToasts[ti];
                scheduleHudFlair(() => hudUi?.showToast(t.msg, t.dur, t.variant), toastDelay);
              }
            }
            prevEvtCoins = hSnap.coins;
            prevEvtWonderCoins = hSnap.wonderCoins;
            prevEvtWonderActive = hSnap.wonderActive;
            prevEvtWonderSeed = hSnap.wonderSeedCollected;
            prevEvtCheckpoint = hSnap.checkpointActive;
            prevEvtBuds = hSnap.wonderBudsBloomed;
            prevEvtBloomHops = hSnap.bloomHopCount;
            prevEvtYellowStars = hSnap.yellowStars;
            prevEvtLives = hSnap.lives;
            prevEvtHearts = hSnap.hearts;
            prevEvtStomps = hSnap.stomps;
            prevEvtKeys = hSnap.keysCollected;
            prevEvtPSwitches = hSnap.pSwitchesTriggered;

            if (hSnap.paused !== prevHudPaused) {
              prevHudPaused = hSnap.paused;
              armReleaseLatch();
              if (hSnap.paused) {
                hudUi.syncSettingsUi(currentSettings, currentVolumes);
                refreshCurrentPersonalBest();
                hudUi.openDrawer('pause');
                audio.playPauseOpen();
              } else {
                hudUi.closeDrawer();
              }
            }
            if (hSnap.victory && !prevHudVictory) {
              dismissWelcomeOnce();
              hudUi.triggerHaptic('whimsy');
              triggerGamepadRumble(180, 0.45, 0.65);
              audio.setStageClearDucked(true);
              const allCoins = hSnap.totalCoins > 0 && hSnap.coins >= hSnap.totalCoins;
              const noDamage = hSnap.noDamage;
              const underPar = hSnap.timerSec <= hSnap.parTimeSec;
              const isCustom = Boolean(activeCustomLevel);
              const meta = isCustom ? null : getWorldAndPhaseForStage(qa.stageId);
              const recKey = isCustom ? activeCustomLevel!.id : qa.stageId;
              const recMap = isCustom ? customRecordsMap : world1RecordsMap;
              const prevRec = recMap.get(recKey);
              const prevBestTimeSec = typeof prevRec?.bestTime === 'number' && Number.isFinite(prevRec.bestTime) ? prevRec.bestTime : undefined;
              const isNewPb = prevBestTimeSec === undefined || hSnap.timerSec < prevBestTimeSec;
              const wonderTotal = hSnap.totalWonderCoins;
              const hasSeed = hSnap.wonderSeedCollected;
              const rank = computeClearRank(allCoins, noDamage, underPar, hSnap.wonderCoins, wonderTotal, hasSeed);
              if (!shotParam && isSafeRecordKey(recKey)) {
                const bestRank = prevRec?.bestRank && RANK_ORDER[prevRec.bestRank] > RANK_ORDER[rank] ? prevRec.bestRank : rank;
                const nextRec: StageRecord = {
                  cleared: true,
                  bestTime: isNewPb ? hSnap.timerSec : prevBestTimeSec,
                  bestScore: Math.max(prevRec?.bestScore ?? 0, hSnap.score),
                  allCoins: Boolean(prevRec?.allCoins || allCoins),
                  noDamage: Boolean(prevRec?.noDamage || noDamage),
                  underPar: Boolean(prevRec?.underPar || underPar),
                  bestRank,
                  wonderCoins: Math.max(prevRec?.wonderCoins ?? 0, hSnap.wonderCoins),
                  hasWonderSeed: Boolean(prevRec?.hasWonderSeed || hasSeed),
                };
                recMap.set(recKey, nextRec);
                saveRecordMap(isCustom ? CUSTOM_RECORDS_KEY : WORLD1_RECORDS_KEY, recMap);
                if (!isCustom && recKey === LEGACY_SANDBOX_STAGE_ID) {
                  saveJsonStorage(LEGACY_RECORD_KEY, nextRec);
                }
                syncHudStageMeta(qa.stageId);
                if (!qa.inStudio) {
                  notifyUnlockedAchievements(
                    recordStageClear({
                      stageId: recKey,
                      phaseCode: isCustom ? activeCustomLevel?.phaseCode : meta?.phaseCode,
                      worldNumber: meta?.worldNum,
                      isCustomStage: isCustom,
                      rank,
                      noDamage,
                      underPar,
                      allWonderCoins: wonderTotal > 0 && hSnap.wonderCoins >= wonderTotal,
                      hasWonderSeed: hasSeed,
                      usedKey: hSnap.keysCollected > 0,
                      usedPSwitch: hSnap.pSwitchesTriggered > 0,
                    }),
                  );
                }
              }
              const isWorldComplete = isCustom
                ? Boolean(activePack && activePackIdx === activePack.stages.length - 1)
                : !meta?.nextPhaseCode;
              const stageClearPayload = {
                score: hSnap.score,
                coinsCollected: hSnap.coins,
                totalCoins: hSnap.totalCoins,
                timeSec: hSnap.timerSec,
                bestTimeSec: isNewPb ? hSnap.timerSec : prevBestTimeSec,
                prevBestTimeSec,
                isNewPb,
                isCustomStage: isCustom,
                isCustomPack: Boolean(activePack),
                packName: activePack?.name,
                isWorldComplete,
                canEditInStudio: isCustom ? resolveCustomStudioAccess().canEditInStudio : true,
                wonderCoinsCollected: hSnap.wonderCoins,
                wonderCoinsTotal: wonderTotal,
                hasWonderSeed: hasSeed,
                phaseCode: isCustom ? activeCustomLevel?.phaseCode || 'CUST' : meta?.phaseCode,
                phaseName: isCustom ? activeCustomLevel?.name || 'Custom Stage' : meta?.name,
                nextPhaseCode: isCustom
                  ? activePack && activePackIdx + 1 < activePack.stages.length
                    ? activePack.stages[activePackIdx + 1].phaseCode || `P-${activePackIdx + 2}`
                    : null
                  : meta?.nextPhaseCode ?? null,
                nextPhaseName: isCustom
                  ? activePack && activePackIdx + 1 < activePack.stages.length
                    ? activePack.stages[activePackIdx + 1].name || `Stage ${activePackIdx + 2}`
                    : null
                  : meta?.nextPhaseName ?? null,
                mastery: {
                  allCoins,
                  noDamage,
                  underPar,
                  parTime: hSnap.parTimeSec,
                },
              };
              clearPendingVictoryModal();
              if (shotParam) {
                hudUi.showStageClear(stageClearPayload);
              } else {
                victoryClearTimer = setTimeout(() => {
                  victoryClearTimer = null;
                  if (disposed || !prevHudVictory) return;
                  hudUi?.showStageClear(stageClearPayload);
                }, 1350);
              }
            }
            if (!hSnap.victory && prevHudVictory) {
              clearPendingVictoryModal();
            }
            if (hSnap.gameOver && !prevHudGameOver) {
              hudUi.showGameOver({
                score: hSnap.score,
                coinsCollected: hSnap.coins,
                totalCoins: hSnap.totalCoins,
              });
            }
            prevHudVictory = hSnap.victory;
            prevHudGameOver = hSnap.gameOver;
          }

          if (!firstFrameDone) {
            firstFrameDone = true;
            qa.coldStartMs = performance.now() - bootT0;
            qa.ready = true;
            setLoadingProgress(100, 'Ready!');
            hideLoadingScreen();
            const runDeferredIdle = (fn: () => void, delayMs: number) => {
              const ric = (window as unknown as { requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => void }).requestIdleCallback;
              if (typeof ric === 'function') {
                ric(fn, { timeout: delayMs });
              } else {
                window.setTimeout(fn, delayMs);
              }
            };
            runDeferredIdle(() => {
              if (!disposed) audio.prewarm();
            }, 50);
            if (deferredSwRegister) {
              const regFn = deferredSwRegister;
              deferredSwRegister = null;
              runDeferredIdle(() => {
                if (!disposed) regFn();
              }, 1500);
            }
            opts.onReady?.({
              qa,
              audio,
              importLevelJson: (json: string) => {
                if (!handle || !exportsObj) return false;
                return withTempBytes(e, encoder.encode(json), (p, n) => e.mango_web_import_level(handle, p, n)) !== 0;
              },
              setStudioViewport: (
                playing: boolean,
                panXPx: number,
                debugOverlay: boolean,
                cameraPresetIdx = 0,
                snapCam = false,
                zoomMul = 0,
              ) => {
                if (!handle || !exportsObj) return;
                studioPlaytestActive = playing;
                const zoomEnc =
                  zoomMul > 0 && Number.isFinite(zoomMul)
                    ? Math.round(Math.max(0.55, Math.min(1.85, zoomMul)) * 100)
                    : 0;
                const flags =
                  (debugOverlay ? 1 : 0) |
                  ((Math.max(0, Math.min(3, Math.trunc(cameraPresetIdx))) & 7) << 1) |
                  (snapCam ? 16 : 0) |
                  ((zoomEnc & 255) << 8);
                e.mango_web_set_studio_viewport(handle, playing ? 1 : 0, panXPx, flags);
              },
              startPlaytestAt: (xPx: number, yPx: number, debugOverlay: boolean) => {
                if (!handle || !exportsObj) return;
                studioPlaytestActive = true;
                if (typeof e.mango_web_start_playtest_at === 'function') {
                  e.mango_web_start_playtest_at(handle, xPx, yPx, debugOverlay ? 1 : 0);
                } else {
                  e.mango_web_set_studio_viewport(handle, 1, Math.max(0, xPx - 200), debugOverlay ? 1 : 0);
                }
              },
              setStudioWonderPreview: (enabled: boolean) => {
                if (!handle || !exportsObj || typeof e.mango_web_set_studio_wonder_preview !== 'function') return;
                e.mango_web_set_studio_wonder_preview(handle, enabled ? 1 : 0);
              },
              setStudioTimeScale: (scale: number) => {
                if (!handle || !exportsObj || typeof e.mango_web_set_studio_timescale !== 'function') return;
                e.mango_web_set_studio_timescale(handle, scale);
              },
              stepStudioSingleFrame: () => {
                if (!handle || !exportsObj || typeof e.mango_web_step_studio_frame !== 'function') return;
                e.mango_web_step_studio_frame(handle);
              },
              setLightingMood: (presetIdx: number) => {
                if (!handle || !exportsObj) return;
                e.mango_web_set_lighting_mood(handle, presetIdx);
              },
              getHudSnapshot: () => readHudSnapshot(),
              captureCanvasSnapshot: (w?: number, h?: number) => {
                if (!firstFrameDone || !renderer || !exportsObj || !scratch || glContextLost || disposed) {
                  return null;
                }
                try {
                  renderer.renderPrepared(exportsObj, scratch, { replay: true });
                  if (w && h && w > 0 && h > 0) {
                    const srcW = activeCanvas.width;
                    const srcH = activeCanvas.height;
                    if (srcW < 1 || srcH < 1) return null;
                    const outW = Math.max(1, Math.round(w));
                    const outH = Math.max(1, Math.round(h));
                    const tmp = document.createElement('canvas');
                    tmp.width = outW;
                    tmp.height = outH;
                    const ctx = tmp.getContext('2d');
                    if (!ctx) return null;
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
                    ctx.drawImage(activeCanvas, sx, sy, sw, sh, 0, 0, outW, outH);
                    return tmp.toDataURL('image/png');
                  }
                  return activeCanvas.toDataURL('image/png');
                } catch {
                  return null;
                }
              },
              getRenderStats: () => ({
                calls: lastDrawCalls,
                tris: lastFrameTris,
                geometries: lastMeshDescCount,
                textures: qa.texturesLoaded,
                programs: 11,
                contextLost: glContextLost,
              }),
              resizeNow: () => onResizeImmediate(),
              dispose: cleanup,
            });
          }

          const frameMs = performance.now() - t0;
          lastFrameWorkMs = frameMs;
          if (frameTimesCount === 60) {
            frameTimesSum -= frameTimesBuf[frameTimesIdx];
          } else {
            frameTimesCount += 1;
          }
          frameTimesBuf[frameTimesIdx] = frameMs;
          frameTimesSum += frameMs;
          frameTimesIdx = (frameTimesIdx + 1) % 60;
          qa.avgFrameMs = frameTimesSum / frameTimesCount;
          qa.drsScale = drsEnabled ? drsGovernor.scale : 1;
          qa.fps = dt > 0 ? Math.min(240, qa.fps === 0 ? 1 / dt : qa.fps * 0.9 + (1 / dt) * 0.1) : 0;
          if (gpuPerfOverlay?.isVisible()) {
            gpuPerfOverlay.update({
              source: 'cpu-fallback',
              supported: false,
              shadowMs: 0,
              sceneMs: frameMs,
              aoSscsMs: 0,
              dofMs: 0,
              bloomMs: 0,
              gradeCasMs: 0,
              totalGpuMs: frameMs,
              frameCpuMs: frameMs,
              fps: qa.fps,
              drsScale: qa.drsScale,
              casStrength: 0,
              quality: activeQuality,
              msaaSamples: 1,
              backendLabel: `Blood ${qa.backend === 'webgpu' ? 'WebGPU' : 'WebGL2'}`,
            });
          }

          if (frameWaiters.length > 0) {
            const batch = frameWaiters;
            frameWaiters = [];
            for (const fn of batch) fn();
          }
        }
        }
      } catch (err) {
        errors.push(`stepFrame: ${err instanceof Error ? err.message : String(err)}`);
        if (frameWaiters.length > 0) {
          const batch = frameWaiters;
          frameWaiters = [];
          for (const fn of batch) fn();
        }
      } finally {
        if (!disposed && !loopPaused) rafId = requestAnimationFrame(stepFrame);
        else rafId = 0;
      }
    };

    const cleanup = () => {
      if (disposed) return;
      disposed = true;
      cancelAnimationFrame(rafId);
      if (resizeDebounceTimer !== null) {
        window.clearTimeout(resizeDebounceTimer);
        resizeDebounceTimer = null;
      }
      resizeObserver?.disconnect();
      window.removeEventListener('pagehide', onPageHide);
      window.removeEventListener('resize', onResize);
      window.removeEventListener('keydown', onKeyDownText);
      window.removeEventListener('keydown', onCaptureKeyGesture, true);
      window.removeEventListener('pointerdown', onFirstGesture, true);
      window.removeEventListener('touchstart', onFirstGesture, true);
      window.removeEventListener('touchend', onFirstGesture, true);
      window.removeEventListener('click', onFirstGesture, true);
      window.removeEventListener('blur', onWindowBlur);
      window.removeEventListener('gamepadconnected', onGamepadConnectionChange);
      window.removeEventListener('gamepaddisconnected', onGamepadConnectionChange);
      document.removeEventListener('visibilitychange', onVisibilityChange);
      activeCanvas.removeEventListener('webglcontextlost', onWebGlContextLost);
      activeCanvas.removeEventListener('webglcontextrestored', onWebGlContextRestored);
      clearPendingVictoryModal();
      gpuPerfOverlay?.dispose();
      themeSync?.dispose();
      inputCtrl.dispose();
      hudUi?.dispose();
      clearPendingFlairTimers();
      clearWorldPopups();
      popupRoot?.remove();
      touchFallbackEl?.remove();
      audio.setOnMuteChange(null);
      audio.dispose();
      renderer?.dispose();
      if (handle && exportsObj) {
        exportsObj.mango_web_destroy(handle);
        handle = 0n;
      }
      if (exportsObj) {
        if (scratch) freeM15Scratch(exportsObj, scratch);
        freeBlk(exportsObj, ctdBlk);
        if (ctbBlk.p !== 0) freeBlk(exportsObj, ctbBlk);
        freeBlk(exportsObj, ioBlk);
        freeBlk(exportsObj, mdescBlk);
        freeBlk(exportsObj, mvertsBlk);
        freeBlk(exportsObj, midxBlk);
        freeBlk(exportsObj, skinDescBlk);
        freeBlk(exportsObj, skinJointBlk);
        freeBlk(exportsObj, skinWeightBlk);
        freeBlk(exportsObj, skinPalBlk);
        freeBlk(exportsObj, skinBindBlk);
        freeBlk(exportsObj, uploadKeyBlk);
        freeBlk(exportsObj, uploadPayloadBlk);
        uploadKeyBlk = null;
        uploadPayloadBlk = null;
        for (const b of extraBlks) freeBlk(exportsObj, b);
      }
    };
    const onPageHide = (ev: PageTransitionEvent) => {
      if (ev.persisted) return;
      cleanup();
    };
    window.addEventListener('pagehide', onPageHide);

    if (
      preferredBackend === 'auto' &&
      qa.backend === 'webgpu' &&
      (earlyDeviceLostReason || earlyGpuErrorMessage || gpuErrorCount >= 1 || renderer?.isLost?.())
    ) {
      await fallbackToWebGl2(earlyDeviceLostReason || earlyGpuErrorMessage || 'early WebGPU init error');
    }

    if (!opts.startInStudio && !shotParam && shouldRegisterServiceWorker() && location.protocol !== 'file:') {
      const swUrl = `${basePath}sw.js`;
      const swScope = basePath;
      const rootRel = (rel: string) => `${basePath}${rel}`;
      deferredSwRegister = () => {
        void navigator.serviceWorker
          .register(swUrl, { scope: swScope })
          .then(() => navigator.serviceWorker.ready)
          .then((reg) => {
            reg.active?.postMessage({
              type: 'CACHE_URLS',
              urls: [
                rootRel('index.html'),
                rootRel('editor/index.html'),
                rootRel('wasm/mango_web.wasm.gz'),
                rootRel('data/campaign_stages.json.gz'),
                rootRel('models/w1_models.pack.gz'),
              ],
            });
          })
          .catch(() => {});
      };
    }

    rafId = requestAnimationFrame(stepFrame);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    errors.push(msg);
    setLoadingProgress(100, 'Unable to start');
    showFallback('Graphics Engine Unavailable', `Super Mango Whimsy could not initialize WebGPU or WebGL2: ${msg}`, opts.onError);
  }
}
