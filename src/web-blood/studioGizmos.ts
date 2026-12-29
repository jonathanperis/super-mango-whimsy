/**
 * Zero-Three.js 3D direct-edit gizmo, raycast, wire/jump-arc, ghost-trail,
 * and death-heatmap overlay for `/blood/editor/`.
 *
 * Matches `CameraRig3D.pose_for_studio_preset` (`blood/pkg/mango_render/camera_rig.blood`)
 * and `CAMERA_PRESETS` (`src/editor/viewport3d.ts`) without importing `three`.
 */
import { build3dWireArcsForSelection } from '../editor/canvas/contraptions';
import {
  applyHandleDrag,
  applyInitialAutoConnect,
  applyPlaceCreateDrag,
  isDragSizableKind,
  type HandleDragContext,
  type PlaceDragContext,
} from '../editor/canvas/dragTools';
import {
  getPatrolHandlesForEntity,
  getResizeHandlesForEntity,
  hitTestEntitiesInLevel,
  hitTestHandlesForEntity,
  type HandleDescriptor,
} from '../editor/canvas/hitTest';
import { build3dJumpEnvelopeArcsForSelection } from '../editor/canvas/overlays';
import { ENTITY_CATALOG } from '../editor/catalog';
import { getEntityBoundsPx, getEntityData, type EditorStore, type EntityRef } from '../editor/state';
import type { CameraPresetId } from '../editor/viewport3d';
import { GAME_H, TILE_SIZE, wx, wy } from '../level/coordinates';

export interface BloodCameraPresetSpec {
  id: CameraPresetId;
  index: 0 | 1 | 2 | 3;
  label: string;
  targetY: number;
  offsetY: number;
  offsetZ: number;
  yawDeg: number;
  zoomMul: number;
}

export const BLOOD_CAMERA_PRESETS: readonly BloodCameraPresetSpec[] = [
  { id: 'gameplay', index: 0, label: 'Gameplay', targetY: 2.4, offsetY: 3.2, offsetZ: 13.0, yawDeg: 3.0, zoomMul: 1.0 },
  { id: 'hero_angle', index: 1, label: 'Hero Angle', targetY: 2.35, offsetY: 4.1, offsetZ: 12.2, yawDeg: 14.0, zoomMul: Number((13.0 / 12.2).toFixed(2)) },
  { id: 'closeup', index: 2, label: 'Close-Up', targetY: 2.25, offsetY: 2.15, offsetZ: 8.6, yawDeg: 5.0, zoomMul: Number((13.0 / 8.6).toFixed(2)) },
  { id: 'wide', index: 3, label: 'Wide', targetY: 2.75, offsetY: 5.2, offsetZ: 19.5, yawDeg: 2.0, zoomMul: Number((13.0 / 19.5).toFixed(2)) },
] as const;

export const BLOOD_DESKTOP_FOV_DEG = 28.0;
const DEG_TO_RAD = Math.PI / 180;

export function getBloodCameraPreset(presetId: CameraPresetId | string | null | undefined): BloodCameraPresetSpec {
  for (const spec of BLOOD_CAMERA_PRESETS) {
    if (spec.id === presetId) return spec;
  }
  return BLOOD_CAMERA_PRESETS[0];
}

export function cameraPresetToIndex(presetId: CameraPresetId | string | null | undefined): 0 | 1 | 2 | 3 {
  return getBloodCameraPreset(presetId).index;
}

export function encodeStudioDebugFlags(debugOverlay: boolean, presetId: CameraPresetId | string | null | undefined): number {
  return (debugOverlay ? 1 : 0) | ((cameraPresetToIndex(presetId) & 7) << 1);
}

/**
 * Matches Edit-mode camera centering in `blood/apps/mango_web/main.blood`:
 * `spawn_off = vpW < vpH ? 192 : 200`, `edit_min_x = vpW < vpH ? 3.45 : 2.90`.
 */
export function computeBloodEditCamX(panXPx: number, vpW: number, vpH: number): number {
  const safeW = Math.max(1, Number.isFinite(vpW) ? vpW : 1);
  const safeH = Math.max(1, Number.isFinite(vpH) ? vpH : 1);
  const safePan = Number.isFinite(panXPx) ? Math.max(0, Math.min(24000, panXPx)) : 0;
  const isPortrait = safeW < safeH;
  const spawnOff = isPortrait ? 192 : 200;
  const minX = isPortrait ? 3.45 : 2.9;
  return Math.max(minX, wx(safePan + spawnOff));
}

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export interface BloodStudioCamera {
  eye: Vec3;
  target: Vec3;
  forward: Vec3;
  right: Vec3;
  up: Vec3;
  tanHalfFov: number;
  aspect: number;
  vpW: number;
  vpH: number;
}

function norm3(v: Vec3): Vec3 {
  const l = Math.hypot(v.x, v.y, v.z);
  if (l <= 1e-8) return { x: 0, y: 0, z: -1 };
  return { x: v.x / l, y: v.y / l, z: v.z / l };
}

function cross3(a: Vec3, b: Vec3): Vec3 {
  return {
    x: a.y * b.z - a.z * b.y,
    y: a.z * b.x - a.x * b.z,
    z: a.x * b.y - a.y * b.x,
  };
}

export function buildBloodStudioCamera(
  camX: number,
  presetId: CameraPresetId | string | null | undefined,
  vpW: number,
  vpH: number,
  targetYOverride?: number,
): BloodStudioCamera {
  const spec = getBloodCameraPreset(presetId);
  const safeW = Math.max(1, Number.isFinite(vpW) ? vpW : 1280);
  const safeH = Math.max(1, Number.isFinite(vpH) ? vpH : 720);
  const yawRad = spec.yawDeg * DEG_TO_RAD;
  const targetY = targetYOverride !== undefined && Number.isFinite(targetYOverride) ? targetYOverride : spec.targetY;
  const eye: Vec3 = {
    x: camX + Math.sin(yawRad) * spec.offsetZ,
    y: targetY + spec.offsetY,
    z: Math.cos(yawRad) * spec.offsetZ,
  };
  const target: Vec3 = { x: camX, y: targetY, z: 0 };
  const forward = norm3({ x: target.x - eye.x, y: target.y - eye.y, z: target.z - eye.z });
  const right = norm3(cross3(forward, { x: 0, y: 1, z: 0 }));
  const up = cross3(right, forward);
  return {
    eye,
    target,
    forward,
    right,
    up,
    tanHalfFov: Math.tan(BLOOD_DESKTOP_FOV_DEG * 0.5 * DEG_TO_RAD),
    aspect: safeW / safeH,
    vpW: safeW,
    vpH: safeH,
  };
}

export interface ScreenPoint {
  x: number;
  y: number;
  depth: number;
}

export function worldPxToScreen(
  cam: BloodStudioCamera,
  xPx: number,
  yPx: number,
  z3 = 0,
): ScreenPoint | null {
  const px = wx(xPx);
  const py = wy(yPx);
  const dx = px - cam.eye.x;
  const dy = py - cam.eye.y;
  const dz = z3 - cam.eye.z;
  const cx = dx * cam.right.x + dy * cam.right.y + dz * cam.right.z;
  const cy = dx * cam.up.x + dy * cam.up.y + dz * cam.up.z;
  const cz = dx * cam.forward.x + dy * cam.forward.y + dz * cam.forward.z;
  if (cz <= 0.2) return null;
  const ndcX = cx / (cz * cam.tanHalfFov * cam.aspect);
  const ndcY = cy / (cz * cam.tanHalfFov);
  return {
    x: (ndcX * 0.5 + 0.5) * cam.vpW,
    y: (0.5 - ndcY * 0.5) * cam.vpH,
    depth: cz,
  };
}

export interface LevelHit {
  rawX: number;
  rawY: number;
  x: number;
  y: number;
  x3: number;
  y3: number;
}

export function screenToLevelPx(
  cam: BloodStudioCamera,
  screenX: number,
  screenY: number,
  gridSnapPx = 16,
  altFree = false,
  zPlane = 0,
): LevelHit | null {
  const ndcX = (screenX / cam.vpW) * 2 - 1;
  const ndcY = 1 - (screenY / cam.vpH) * 2;
  const rx = ndcX * cam.tanHalfFov * cam.aspect;
  const ry = ndcY * cam.tanHalfFov;
  const dir = norm3({
    x: cam.forward.x + cam.right.x * rx + cam.up.x * ry,
    y: cam.forward.y + cam.right.y * rx + cam.up.y * ry,
    z: cam.forward.z + cam.right.z * rx + cam.up.z * ry,
  });
  if (Math.abs(dir.z) <= 1e-5) return null;
  const t = (zPlane - cam.eye.z) / dir.z;
  if (!Number.isFinite(t) || t <= 0) return null;
  const x3 = cam.eye.x + dir.x * t;
  const y3 = cam.eye.y + dir.y * t;
  const rawX = x3 * TILE_SIZE;
  const rawY = GAME_H - y3 * TILE_SIZE;
  const snap = !altFree && gridSnapPx > 0 ? (v: number) => Math.round(v / gridSnapPx) * gridSnapPx : (v: number) => Math.round(v);
  return {
    rawX,
    rawY,
    x: Math.max(0, snap(rawX)),
    y: Math.max(0, Math.min(GAME_H, snap(rawY))),
    x3,
    y3,
  };
}

export interface BloodGizmoState {
  hasSelectionBox: boolean;
  handleCount: number;
  hasBrushGhost: boolean;
  visualDragActive: boolean;
}

export interface BloodStudioGizmoCallbacks {
  onPanDeltaXPx: (deltaXPx: number) => void;
  onOpenContextMenu: (clientX: number, clientY: number, worldX: number, worldY: number, ref: EntityRef | null) => void;
  onEntityAudioCue: (cue: 'place' | 'erase' | 'assist') => void;
}

interface MoveDragState {
  mode: 'move';
  startRawX: number;
  startRawY: number;
  lastAppliedDx: number;
  lastAppliedDy: number;
  cloned: boolean;
}

interface PanDragState {
  mode: 'pan';
  lastClientX: number;
}

type ActiveDrag = HandleDragContext | PlaceDragContext | MoveDragState | PanDragState;

export class BloodStudioGizmoOverlay {
  readonly canvas: HTMLCanvasElement;
  private readonly _ctx: CanvasRenderingContext2D | null;
  private _store: EditorStore;
  private _cb: BloodStudioGizmoCallbacks;
  private _enabled = true;
  private _playing = false;
  private _panXPx = 0;
  private _playCamX = 4.35;
  private _cameraPreset: CameraPresetId = 'gameplay';
  private _vpW = 1;
  private _vpH = 1;
  private _hoverHit: LevelHit | null = null;
  private _hoverRef: EntityRef | null = null;
  private _activeDrag: ActiveDrag | null = null;
  private _activePointerId: number | null = null;
  private _disposed = false;

  constructor(host: HTMLElement, store: EditorStore, cb: BloodStudioGizmoCallbacks) {
    this._store = store;
    this._cb = cb;
    this.canvas = document.createElement('canvas');
    this.canvas.className = 'smw-blood-gizmo-overlay';
    this.canvas.setAttribute('aria-hidden', 'true');
    this.canvas.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;z-index:2;touch-action:none;';
    this._ctx = this.canvas.getContext('2d');
    host.appendChild(this.canvas);

    this.canvas.addEventListener('pointerdown', this._onPointerDown);
    this.canvas.addEventListener('pointermove', this._onPointerMove);
    this.canvas.addEventListener('pointerup', this._onPointerUp);
    this.canvas.addEventListener('pointercancel', this._onPointerUp);
    this.canvas.addEventListener('pointerleave', this._onPointerLeave);
    this.canvas.addEventListener('contextmenu', this._onContextMenu);
    this.resize();
  }

  setEnabled(enabled: boolean): void {
    this._enabled = Boolean(enabled);
    if (!this._enabled) {
      this._hoverHit = null;
      this._hoverRef = null;
    }
    this._syncPointerEvents();
    this.render();
  }

  isEnabled(): boolean {
    return this._enabled;
  }

  setPlaying(playing: boolean): void {
    this._playing = Boolean(playing);
    if (this._playing) {
      this._activeDrag = null;
      this._hoverHit = null;
      this._hoverRef = null;
    }
    this._syncPointerEvents();
    this.render();
  }

  setPanXPx(panXPx: number): void {
    this._panXPx = Number.isFinite(panXPx) ? Math.max(0, panXPx) : 0;
  }

  setPlayCameraX(camX3: number): void {
    if (Number.isFinite(camX3)) this._playCamX = camX3;
  }

  setCameraPreset(presetId: CameraPresetId): void {
    this._cameraPreset = getBloodCameraPreset(presetId).id;
    this.render();
  }

  getCameraPreset(): CameraPresetId {
    return this._cameraPreset;
  }

  private _syncPointerEvents(): void {
    this.canvas.style.pointerEvents = this._playing ? 'none' : 'auto';
    if (this._playing) this.canvas.style.cursor = 'default';
    else if (!this._enabled) this.canvas.style.cursor = 'grab';
    else if (this._store.tool === 'pan') this.canvas.style.cursor = 'grab';
    else if (this._store.tool === 'erase') this.canvas.style.cursor = 'not-allowed';
    else if (this._store.tool === 'place') this.canvas.style.cursor = 'crosshair';
    else this.canvas.style.cursor = 'default';
  }

  resize(): void {
    const parent = this.canvas.parentElement;
    const rect = parent ? parent.getBoundingClientRect() : this.canvas.getBoundingClientRect();
    const w = Math.max(1, Math.round(rect.width));
    const h = Math.max(1, Math.round(rect.height));
    const dpr = Math.max(1, Math.min(2, window.devicePixelRatio || 1));
    this._vpW = w;
    this._vpH = h;
    const pw = Math.round(w * dpr);
    const ph = Math.round(h * dpr);
    if (this.canvas.width !== pw || this.canvas.height !== ph) {
      this.canvas.width = pw;
      this.canvas.height = ph;
    }
    if (this._ctx) this._ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  private _currentCamera(): BloodStudioCamera {
    const camX = this._playing ? this._playCamX : computeBloodEditCamX(this._panXPx, this._vpW, this._vpH);
    const preset: CameraPresetId = this._playing ? 'gameplay' : this._cameraPreset;
    return buildBloodStudioCamera(camX, preset, this._vpW, this._vpH);
  }

  private _selectionHandles(): HandleDescriptor[] {
    if (!this._enabled || this._playing || this._store.selection.length !== 1) return [];
    const ref = this._store.selection[0];
    return [
      ...getResizeHandlesForEntity(this._store.level, ref),
      ...getPatrolHandlesForEntity(this._store.level, ref),
    ];
  }

  getGizmoState(): BloodGizmoState {
    const hasSel = !this._playing && this._enabled && this._store.selection.length > 0;
    const handleCount = this._selectionHandles().length;
    const hasBrushGhost = !this._playing && this._enabled && this._store.tool === 'place' && this._hoverHit !== null;
    const visualDragActive = this._activeDrag !== null && this._activeDrag.mode !== 'pan';
    return {
      hasSelectionBox: hasSel,
      handleCount,
      hasBrushGhost,
      visualDragActive,
    };
  }

  render(): void {
    const ctx = this._ctx;
    if (!ctx || this._disposed) return;
    ctx.clearRect(0, 0, this._vpW, this._vpH);
    this._syncPointerEvents();

    const cam = this._currentCamera();
    const store = this._store;

    // 1. Best clear ghost trail & live/last ghost trail (visible in edit and playtest)
    if (store.bestClearGhost.length >= 2) {
      this._drawPolylinePx(ctx, cam, store.bestClearGhost, 'rgba(250, 204, 21, 0.55)', 2, [6, 5]);
    }
    if (store.ghostTrail.length >= 2) {
      this._drawPolylinePx(ctx, cam, store.ghostTrail, 'rgba(56, 189, 248, 0.78)', 2.2, []);
    }

    // 2. Death heatmap pins
    for (const pt of store.deathHeatmap) {
      const sp = worldPxToScreen(cam, pt.x, pt.y, 0.08);
      if (!sp) continue;
      ctx.save();
      ctx.fillStyle = 'rgba(244, 63, 94, 0.85)';
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.9)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(sp.x, sp.y, 5, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }

    if (this._playing || !this._enabled) return;

    // 3. Jump envelope arcs for selected anchors
    const jumpArcs = build3dJumpEnvelopeArcsForSelection(store.level, store.selection, store.layerVisible);
    for (const arc of jumpArcs) {
      const stroke =
        arc.kind === 'bounce'
          ? 'rgba(52, 211, 153, 0.85)'
          : arc.kind === 'sprint'
            ? 'rgba(251, 191, 36, 0.8)'
            : 'rgba(125, 211, 252, 0.75)';
      this._drawPolylinePx(ctx, cam, arc.points, stroke, 2, [4, 4]);
    }

    // 4. Signal wire arcs connected to selection
    const wireArcs = build3dWireArcsForSelection(store.level, store.selection);
    for (const w of wireArcs) {
      const a = worldPxToScreen(cam, w.fromX, w.fromY, 0.25);
      const b = worldPxToScreen(cam, w.toX, w.toY, 0.25);
      if (!a || !b) continue;
      const midX = (a.x + b.x) * 0.5;
      const midY = Math.min(a.y, b.y) - Math.max(24, Math.abs(b.x - a.x) * 0.14);
      const col = `#${w.colorHex.toString(16).padStart(6, '0')}`;
      ctx.save();
      ctx.strokeStyle = col;
      ctx.lineWidth = 2.2;
      ctx.setLineDash([7, 4]);
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.quadraticCurveTo(midX, midY, b.x, b.y);
      ctx.stroke();
      ctx.restore();
    }

    // 5. Hover highlight in erase/select mode
    if (this._hoverRef && (store.tool === 'erase' || store.tool === 'select')) {
      const hb = getEntityBoundsPx(store.level, this._hoverRef);
      if (hb) {
        const stroke = store.tool === 'erase' ? 'rgba(244, 63, 94, 0.9)' : 'rgba(255, 255, 255, 0.48)';
        this._drawBoxPx(ctx, cam, hb.x, hb.y, hb.w, hb.h, stroke, 1.5, [4, 3]);
      }
    }

    // 6. Selected entity outline boxes + resize/patrol handles
    for (const ref of store.selection) {
      const b = getEntityBoundsPx(store.level, ref);
      if (!b) continue;
      this._drawBoxPx(ctx, cam, b.x, b.y, b.w, b.h, 'rgba(56, 189, 248, 0.95)', 2.4, []);
    }

    const handles = this._selectionHandles();
    for (const h of handles) {
      const sp = worldPxToScreen(cam, h.x, h.y, 0.18);
      if (!sp) continue;
      const isPatrol = h.kind === 'patrol_0' || h.kind === 'patrol_1';
      ctx.save();
      ctx.fillStyle = isPatrol ? '#fbbf24' : '#38bdf8';
      ctx.strokeStyle = '#0f172a';
      ctx.lineWidth = 2;
      ctx.beginPath();
      if (isPatrol) {
        ctx.arc(sp.x, sp.y, 6, 0, Math.PI * 2);
      } else {
        ctx.rect(sp.x - 5, sp.y - 5, 10, 10);
      }
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }

    // 7. Brush ghost preview in place mode
    if (store.tool === 'place' && this._hoverHit) {
      const spec = ENTITY_CATALOG[store.activeBrushKind];
      const defItem = spec?.createDefault(this._hoverHit.x, this._hoverHit.y, store.level);
      const b =
        spec && defItem !== undefined && defItem !== null
          ? spec.getBoundsPx(defItem, store.level)
          : { x: this._hoverHit.x, y: this._hoverHit.y - 32, w: 32, h: 32 };
      this._drawBoxPx(ctx, cam, b.x, b.y, b.w, b.h, 'rgba(167, 243, 208, 0.9)', 2, [5, 3]);
    }
  }

  private _drawBoxPx(
    ctx: CanvasRenderingContext2D,
    cam: BloodStudioCamera,
    x: number,
    y: number,
    w: number,
    h: number,
    stroke: string,
    lineWidth: number,
    dash: number[],
  ): void {
    const p0 = worldPxToScreen(cam, x, y, 0.15);
    const p1 = worldPxToScreen(cam, x + w, y, 0.15);
    const p2 = worldPxToScreen(cam, x + w, y + h, 0.15);
    const p3 = worldPxToScreen(cam, x, y + h, 0.15);
    if (!p0 || !p1 || !p2 || !p3) return;
    ctx.save();
    ctx.strokeStyle = stroke;
    ctx.lineWidth = lineWidth;
    ctx.setLineDash(dash);
    ctx.beginPath();
    ctx.moveTo(p0.x, p0.y);
    ctx.lineTo(p1.x, p1.y);
    ctx.lineTo(p2.x, p2.y);
    ctx.lineTo(p3.x, p3.y);
    ctx.closePath();
    ctx.stroke();
    ctx.restore();
  }

  private _drawPolylinePx(
    ctx: CanvasRenderingContext2D,
    cam: BloodStudioCamera,
    pts: readonly { x: number; y: number }[],
    stroke: string,
    lineWidth: number,
    dash: number[],
  ): void {
    ctx.save();
    ctx.strokeStyle = stroke;
    ctx.lineWidth = lineWidth;
    ctx.setLineDash(dash);
    ctx.beginPath();
    let started = false;
    for (const pt of pts) {
      const sp = worldPxToScreen(cam, pt.x, pt.y, 0.12);
      if (!sp) {
        started = false;
        continue;
      }
      if (!started) {
        ctx.moveTo(sp.x, sp.y);
        started = true;
      } else {
        ctx.lineTo(sp.x, sp.y);
      }
    }
    ctx.stroke();
    ctx.restore();
  }

  private _localPointer(ev: PointerEvent): { sx: number; sy: number } {
    const rect = this.canvas.getBoundingClientRect();
    return { sx: ev.clientX - rect.left, sy: ev.clientY - rect.top };
  }

  private _snapCoord(val: number, altKey: boolean): number {
    const g = this._store.gridSizePx || 16;
    return altKey || g <= 0 ? Math.round(val) : Math.round(val / g) * g;
  }

  private readonly _onContextMenu = (ev: MouseEvent): void => {
    ev.preventDefault();
    if (this._playing) return;
    const rect = this.canvas.getBoundingClientRect();
    const cam = this._currentCamera();
    const hit = screenToLevelPx(cam, ev.clientX - rect.left, ev.clientY - rect.top, this._store.gridSizePx, ev.altKey);
    if (!hit) return;
    const ref = hitTestEntitiesInLevel(
      this._store.level,
      this._store.layerVisible,
      this._store.layerLocked,
      hit.rawX,
      hit.rawY,
      1.0,
      false,
      false,
    );
    this._cb.onOpenContextMenu(ev.clientX, ev.clientY, hit.x, hit.y, ref);
  };

  private readonly _onPointerLeave = (): void => {
    if (!this._activeDrag) {
      this._hoverHit = null;
      this._hoverRef = null;
      this.render();
    }
  };

  private readonly _onPointerDown = (ev: PointerEvent): void => {
    if (this._playing) return;
    if (ev.button === 2) return;
    const { sx, sy } = this._localPointer(ev);
    const cam = this._currentCamera();
    const store = this._store;

    if (!this._enabled || ev.button === 1 || store.tool === 'pan') {
      this._activePointerId = ev.pointerId;
      this._activeDrag = { mode: 'pan', lastClientX: ev.clientX };
      try {
        this.canvas.setPointerCapture(ev.pointerId);
      } catch {}
      this.canvas.style.cursor = 'grabbing';
      return;
    }

    const hit = screenToLevelPx(cam, sx, sy, store.gridSizePx, ev.altKey);
    if (!hit) return;
    this._hoverHit = hit;

    if (store.isCreatorLocked) {
      const ref = hitTestEntitiesInLevel(store.level, store.layerVisible, store.layerLocked, hit.rawX, hit.rawY, 1.0, true, false);
      store.setSelection(ref ? [ref] : []);
      this.render();
      return;
    }

    if (store.tool === 'erase') {
      const ref = hitTestEntitiesInLevel(store.level, store.layerVisible, store.layerLocked, hit.rawX, hit.rawY, 1.0, false, false);
      if (ref) {
        store.setSelection([ref]);
        store.deleteSelection();
        this._cb.onEntityAudioCue('erase');
      }
      this.render();
      return;
    }

    if (store.tool === 'place') {
      const baseFloorGaps = store.activeBrushKind === 'floor_gap' ? [...(store.level.floor_gaps ?? [])] : undefined;
      store.beginTransaction();
      const added = store.addEntity(store.activeBrushKind, hit.x, hit.y, undefined, {
        snapOverride: !ev.altKey,
        selectNew: true,
      });
      if (added || store.activeBrushKind === 'floor_gap') {
        applyInitialAutoConnect(store, added, ev.altKey);
        this._cb.onEntityAudioCue('place');
        if (isDragSizableKind(store.activeBrushKind)) {
          this._activePointerId = ev.pointerId;
          this._activeDrag = {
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
          try {
            this.canvas.setPointerCapture(ev.pointerId);
          } catch {}
        } else {
          store.commitTransaction('3D Place');
        }
      } else {
        store.cancelTransaction();
      }
      this.render();
      return;
    }

    // Select mode: 1) Check resize / patrol handles on single selection
    if (store.selection.length === 1) {
      const selRef = store.selection[0];
      const hDesc = hitTestHandlesForEntity(
        store.level,
        selRef,
        store.layerVisible,
        store.layerLocked,
        hit.rawX,
        hit.rawY,
        1.0,
        false,
      );
      if (hDesc) {
        const initB = getEntityBoundsPx(store.level, selRef);
        const initData = getEntityData(store.level, selRef);
        if (initB && initData) {
          store.beginTransaction();
          this._activePointerId = ev.pointerId;
          this._activeDrag = {
            mode: 'handle',
            ref: selRef,
            handle: hDesc.kind,
            startWorldX: hit.rawX,
            startWorldY: hit.rawY,
            initialBounds: { ...initB },
            initialData: structuredClone(initData) as Record<string, unknown>,
            badgeText: '',
          };
          try {
            this.canvas.setPointerCapture(ev.pointerId);
          } catch {}
          this.render();
          return;
        }
      }
    }

    // 2) Hit-test entity body
    const hitRef = hitTestEntitiesInLevel(store.level, store.layerVisible, store.layerLocked, hit.rawX, hit.rawY, 1.0, false, false);
    if (!hitRef) {
      if (!ev.shiftKey) store.clearSelection();
      this._activePointerId = ev.pointerId;
      this._activeDrag = { mode: 'pan', lastClientX: ev.clientX };
      try {
        this.canvas.setPointerCapture(ev.pointerId);
      } catch {}
      this.render();
      return;
    }

    if (ev.shiftKey) {
      store.toggleSelection(hitRef);
    } else if (!store.selection.some((r) => r.kind === hitRef.kind && r.index === hitRef.index)) {
      store.setSelection([hitRef]);
    }

    store.beginTransaction();
    let cloned = false;
    if (ev.altKey) {
      const dup = store.duplicateSelection(0);
      cloned = dup.length > 0;
    }
    this._activePointerId = ev.pointerId;
    this._activeDrag = {
      mode: 'move',
      startRawX: hit.rawX,
      startRawY: hit.rawY,
      lastAppliedDx: 0,
      lastAppliedDy: 0,
      cloned,
    };
    try {
      this.canvas.setPointerCapture(ev.pointerId);
    } catch {}
    this.render();
  };

  private readonly _onPointerMove = (ev: PointerEvent): void => {
    if (this._playing) return;
    if (this._activeDrag?.mode === 'pan') {
      const dx = ev.clientX - this._activeDrag.lastClientX;
      this._activeDrag.lastClientX = ev.clientX;
      if (Math.abs(dx) > 0) this._cb.onPanDeltaXPx(-dx * 0.85);
      return;
    }

    const { sx, sy } = this._localPointer(ev);
    const cam = this._currentCamera();
    const hit = screenToLevelPx(cam, sx, sy, this._store.gridSizePx, ev.altKey);
    this._hoverHit = hit;
    if (!hit) return;

    if (!this._activeDrag) {
      this._hoverRef = this._enabled
        ? hitTestEntitiesInLevel(this._store.level, this._store.layerVisible, this._store.layerLocked, hit.rawX, hit.rawY, 1.0, false, false)
        : null;
      this.render();
      return;
    }

    const snap = (v: number, alt: boolean) => this._snapCoord(v, alt);
    if (this._activeDrag.mode === 'handle') {
      applyHandleDrag(this._store, this._activeDrag, { x: hit.rawX, y: hit.rawY }, ev.altKey, snap);
    } else if (this._activeDrag.mode === 'place') {
      applyPlaceCreateDrag(this._store, this._activeDrag, { x: hit.rawX, y: hit.rawY }, ev.altKey, snap);
    } else if (this._activeDrag.mode === 'move') {
      const rawDx = hit.rawX - this._activeDrag.startRawX;
      const rawDy = hit.rawY - this._activeDrag.startRawY;
      const targetDx = snap(rawDx, ev.altKey);
      const targetDy = snap(rawDy, ev.altKey);
      const stepX = targetDx - this._activeDrag.lastAppliedDx;
      const stepY = targetDy - this._activeDrag.lastAppliedDy;
      if (stepX !== 0 || stepY !== 0) {
        this._store.moveSelection(stepX, stepY, false);
        this._activeDrag.lastAppliedDx = targetDx;
        this._activeDrag.lastAppliedDy = targetDy;
      }
    }
    this.render();
  };

  private readonly _onPointerUp = (ev: PointerEvent): void => {
    if (this._activePointerId !== null && ev.pointerId !== this._activePointerId) return;
    if (this._activePointerId !== null) {
      try {
        this.canvas.releasePointerCapture(this._activePointerId);
      } catch {}
      this._activePointerId = null;
    }
    const drag = this._activeDrag;
    this._activeDrag = null;
    if (!drag) return;
    if (drag.mode === 'handle') {
      this._store.commitTransaction('3D Resize');
    } else if (drag.mode === 'place') {
      this._store.commitTransaction('3D Place');
    } else if (drag.mode === 'move') {
      if (drag.cloned || drag.lastAppliedDx !== 0 || drag.lastAppliedDy !== 0) {
        this._store.commitTransaction(drag.cloned ? '3D Clone' : '3D Move');
      } else {
        this._store.cancelTransaction();
      }
    }
    this.render();
  };

  dispose(): void {
    if (this._disposed) return;
    this._disposed = true;
    this.canvas.removeEventListener('pointerdown', this._onPointerDown);
    this.canvas.removeEventListener('pointermove', this._onPointerMove);
    this.canvas.removeEventListener('pointerup', this._onPointerUp);
    this.canvas.removeEventListener('pointercancel', this._onPointerUp);
    this.canvas.removeEventListener('pointerleave', this._onPointerLeave);
    this.canvas.removeEventListener('contextmenu', this._onContextMenu);
    this.canvas.remove();
  }
}
