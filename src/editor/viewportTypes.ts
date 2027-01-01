/**
 * Pure, zero-Three.js 3D viewport camera presets, stats, and stage-clear key helpers.
 * Shared by Level Studio chrome (`src/editor/`) and the Blood + Fletch Wasm32 shell (`src/web-blood/`).
 */
import type { LevelData, LightingPreset } from '../level/types';

export const BASE_CAM_OFFSET_Y = 3.20;
export const BASE_CAM_OFFSET_Z = 13.0;
export const BASE_TARGET_Y = 2.40;
export const LIVE_CAM_YAW_DEG = 3.0;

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
