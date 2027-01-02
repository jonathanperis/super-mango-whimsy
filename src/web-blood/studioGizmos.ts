/**
 * Zero-Three.js 3D direct-edit gizmo, raycast, wire/jump-arc, ghost-trail,
 * death-heatmap, and playtest physics debug overlay for Level Studio (`/editor/`).
 *
 * Matches `CameraRig3D.pose_for_studio_preset` (`blood/pkg/mango_render/camera_rig.blood`),
 * `apply_viewport_aspect_to_camera` (`blood/pkg/mango_render/scene.blood:1754`),
 * and `CAMERA_PRESETS` (`src/editor/viewportTypes.ts`).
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
  type HandleKind,
} from '../editor/canvas/hitTest';
import { build3dJumpEnvelopeArcsForSelection, isJumpArcAnchorKind } from '../editor/canvas/overlays';
import { ENTITY_CATALOG, type EntityKind } from '../editor/catalog';
import {
  getEntityBoundsPx,
  getEntityData,
  getEntityLayer,
  listEntityRefs,
  type EditorStore,
  type EntityRef,
  type GhostPoint,
} from '../editor/state';
import type { CameraPresetId } from '../editor/viewportTypes';
import { FLOOR_Y, GAME_H, TILE_SIZE, wx, wy } from '../level/coordinates';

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

const clampNum = (v: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, v));

function isTypingTargetEl(el: EventTarget | null): boolean {
  if (!el || typeof HTMLElement === 'undefined' || !(el instanceof HTMLElement)) return false;
  const tag = el.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || Boolean(el.isContentEditable);
}

export function getBloodCameraPreset(presetId: CameraPresetId | string | null | undefined): BloodCameraPresetSpec {
  for (const spec of BLOOD_CAMERA_PRESETS) {
    if (spec.id === presetId) return spec;
  }
  return BLOOD_CAMERA_PRESETS[0];
}

export function cameraPresetToIndex(presetId: CameraPresetId | string | null | undefined): 0 | 1 | 2 | 3 {
  return getBloodCameraPreset(presetId).index;
}

export function encodeStudioDebugFlags(
  debugOverlay: boolean,
  presetId: CameraPresetId | string | null | undefined,
  snap = false,
  zoomMul = 0,
): number {
  const zoomEnc =
    zoomMul > 0 && Number.isFinite(zoomMul) ? Math.round(clampNum(zoomMul, 0.55, 1.85) * 100) : 0;
  return (
    (debugOverlay ? 1 : 0) |
    ((cameraPresetToIndex(presetId) & 7) << 1) |
    (snap ? 16 : 0) |
    ((zoomEnc & 255) << 8)
  );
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

export function buildBloodStudioCameraFromPose(
  eye: Vec3,
  target: Vec3,
  fovyDeg: number,
  vpW: number,
  vpH: number,
): BloodStudioCamera {
  const safeW = Math.max(1, Number.isFinite(vpW) ? vpW : 1280);
  const safeH = Math.max(1, Number.isFinite(vpH) ? vpH : 720);
  const safeFovy = Number.isFinite(fovyDeg) && fovyDeg > 1 ? fovyDeg : BLOOD_DESKTOP_FOV_DEG;
  const forward = norm3({ x: target.x - eye.x, y: target.y - eye.y, z: target.z - eye.z });
  const right = norm3(cross3(forward, { x: 0, y: 1, z: 0 }));
  const up = cross3(right, forward);
  return {
    eye,
    target,
    forward,
    right,
    up,
    tanHalfFov: Math.tan(safeFovy * 0.5 * DEG_TO_RAD),
    aspect: safeW / safeH,
    vpW: safeW,
    vpH: safeH,
  };
}

export function buildBloodStudioCamera(
  camX: number,
  presetId: CameraPresetId | string | null | undefined,
  vpW: number,
  vpH: number,
  targetYOverride?: number,
  zoomMul = 1.0,
  includePortraitSkyLift = false,
): BloodStudioCamera {
  const spec = getBloodCameraPreset(presetId);
  const safeW = Math.max(1, Number.isFinite(vpW) ? vpW : 1280);
  const safeH = Math.max(1, Number.isFinite(vpH) ? vpH : 720);
  const aspect = safeW / safeH;
  const yawRad = spec.yawDeg * DEG_TO_RAD;
  const effZoom = Number.isFinite(zoomMul) && zoomMul > 0 ? clampNum(zoomMul, 0.55, 1.85) : 1.0;
  const offsetZ = spec.offsetZ / effZoom;
  let targetY = targetYOverride !== undefined && Number.isFinite(targetYOverride) ? targetYOverride : spec.targetY;
  let fovy = BLOOD_DESKTOP_FOV_DEG;
  let eyeX = camX + Math.sin(yawRad) * offsetZ;
  let eyeY = targetY + spec.offsetY;
  let eyeZ = Math.cos(yawRad) * offsetZ;

  // Mirror `apply_viewport_aspect_to_camera_ex` (`blood/pkg/mango_render/scene.blood`)
  if (aspect < 1.0) {
    const t = clampNum((1.0 - aspect) / 0.52, 0, 1);
    fovy += t * 7.0;
    const distScale = 1.0 + t * 0.58;
    const ox = eyeX - camX;
    const oy = eyeY - targetY;
    const oz = eyeZ;
    if (includePortraitSkyLift) {
      targetY += t * 1.1;
    }
    eyeX = camX + ox * distScale;
    eyeY = targetY + oy * distScale;
    eyeZ = oz * distScale;
  } else if (aspect < 1.15) {
    const tNear = clampNum((1.15 - aspect) / 0.15, 0, 1);
    const distScale = 1.0 + tNear * 0.08;
    const ox = eyeX - camX;
    const oy = eyeY - targetY;
    const oz = eyeZ;
    eyeX = camX + ox * distScale;
    eyeY = targetY + oy * distScale;
    eyeZ = oz * distScale;
  }

  return buildBloodStudioCameraFromPose({ x: eyeX, y: eyeY, z: eyeZ }, { x: camX, y: targetY, z: 0 }, fovy, safeW, safeH);
}

export interface ScreenPoint {
  x: number;
  y: number;
  depth: number;
}

export function worldPxToScreen(cam: BloodStudioCamera, xPx: number, yPx: number, z3 = 0): ScreenPoint | null {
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

export interface BloodPhysicsDebugSnapshot {
  playerXPx: number;
  playerYPx: number;
  vx: number;
  vy: number;
  onGround: boolean;
  coyoteTimer: number;
  jumpBufferTimer: number;
  timeScale: 1 | 0.5 | 0.25;
  framePaused: boolean;
  stepCount: number;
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
  onPlayFromCursor?: (xPx: number, yPx: number) => void;
  onZoomDelta?: (nextZoomMul: number) => void;
  onEyedropperSample?: (kind: EntityKind) => void;
  onToast?: (msg: string, variant?: 'default' | 'ok' | 'warn') => void;
}

interface MoveDragState {
  mode: 'move';
  startRawX: number;
  startRawY: number;
  offsetDx: number;
  offsetDy: number;
  cloned: boolean;
}

interface PaintDragState {
  mode: 'paint';
  lastStampX: number;
  lastStampY: number;
  stampedAny: boolean;
}

interface CoinArcDragState {
  mode: 'coin_arc';
  startX: number;
  startY: number;
  endX: number;
  endY: number;
}

interface PanDragState {
  mode: 'pan';
  lastClientX: number;
}

type ActiveDrag = HandleDragContext | PlaceDragContext | MoveDragState | PaintDragState | CoinArcDragState | PanDragState;

export class BloodStudioGizmoOverlay {
  readonly canvas: HTMLCanvasElement;
  private readonly _ctx: CanvasRenderingContext2D | null;
  private _store: EditorStore;
  private _cb: BloodStudioGizmoCallbacks;
  private _enabled = true;
  private _playing = false;
  private _panXPx = 0;
  private _playCamX = 4.35;
  private _zoomMul = 1.0;
  private _livePose: { eye: Vec3; target: Vec3; fovy: number } | null = null;
  private _physicsDebugEnabled = false;
  private _physicsDebugSnap: BloodPhysicsDebugSnapshot | null = null;
  private _cameraPreset: CameraPresetId = 'gameplay';
  private _vpW = 1;
  private _vpH = 1;
  private _hoverHit: LevelHit | null = null;
  private _hoverRef: EntityRef | null = null;
  private _hoveredHandleKind: HandleKind | null = null;
  private _hoveredHandleCursor: string | null = null;
  private _spaceHeld = false;
  private _activeDrag: ActiveDrag | null = null;
  private _activePointerId: number | null = null;
  private _cachedRect: DOMRect | null = null;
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
    this.canvas.addEventListener('pointerenter', this._invalidateRect);
    this.canvas.addEventListener('pointerleave', this._onPointerLeave);
    this.canvas.addEventListener('contextmenu', this._onContextMenu);
    this.canvas.addEventListener('wheel', this._onWheel, { passive: false });
    window.addEventListener('keydown', this._onWindowKeyDown);
    window.addEventListener('keyup', this._onWindowKeyUp);
    window.addEventListener('blur', this._onWindowBlur);
    window.addEventListener('scroll', this._invalidateRect, { passive: true, capture: true });
    this.resize();
  }

  setEnabled(enabled: boolean): void {
    this._enabled = Boolean(enabled);
    if (!this._enabled) {
      this._hoverHit = null;
      this._hoverRef = null;
      this._hoveredHandleKind = null;
      this._hoveredHandleCursor = null;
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
      this._hoveredHandleKind = null;
      this._hoveredHandleCursor = null;
      this._spaceHeld = false;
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

  setZoomMul(zoomMul: number): void {
    if (Number.isFinite(zoomMul) && zoomMul > 0) {
      this._zoomMul = clampNum(zoomMul, 0.62, 1.65);
    }
  }

  getZoomMul(): number {
    return this._zoomMul;
  }

  getHoverRef(): EntityRef | null {
    return this._hoverRef;
  }

  setLiveCameraPose(eye: Vec3, target: Vec3, fovy: number): void {
    if (Number.isFinite(fovy) && fovy > 1) {
      this._livePose = { eye, target, fovy };
    } else {
      this._livePose = null;
    }
  }

  setPhysicsDebug(enabled: boolean, snapshot?: BloodPhysicsDebugSnapshot | null): void {
    const nextEnabled = Boolean(enabled);
    const nextSnap = snapshot ?? null;
    if (!nextEnabled && !this._physicsDebugEnabled && this._physicsDebugSnap === null) {
      return;
    }
    this._physicsDebugEnabled = nextEnabled;
    this._physicsDebugSnap = nextSnap;
    this.render();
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
    if (this._playing) {
      this.canvas.style.cursor = 'default';
    } else if (this._activeDrag?.mode === 'pan') {
      this.canvas.style.cursor = 'grabbing';
    } else if (!this._enabled || this._spaceHeld || this._store.tool === 'pan') {
      this.canvas.style.cursor = 'grab';
    } else if (this._hoveredHandleCursor) {
      this.canvas.style.cursor = this._hoveredHandleCursor;
    } else if (this._store.tool === 'erase') {
      this.canvas.style.cursor = 'not-allowed';
    } else if (
      this._store.tool === 'place' ||
      this._store.tool === 'paint' ||
      this._store.tool === 'coin_arc' ||
      this._store.tool === 'prefab' ||
      this._store.tool === 'play_cursor'
    ) {
      this.canvas.style.cursor = 'crosshair';
    } else {
      this.canvas.style.cursor = 'default';
    }
  }

  resize(): void {
    const parent = this.canvas.parentElement;
    const rect = parent ? parent.getBoundingClientRect() : this.canvas.getBoundingClientRect();
    this._cachedRect = null;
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
    if (this._livePose) {
      return buildBloodStudioCameraFromPose(this._livePose.eye, this._livePose.target, this._livePose.fovy, this._vpW, this._vpH);
    }
    const camX = this._playing ? this._playCamX : computeBloodEditCamX(this._panXPx, this._vpW, this._vpH);
    const preset: CameraPresetId = this._playing ? 'gameplay' : this._cameraPreset;
    return buildBloodStudioCamera(camX, preset, this._vpW, this._vpH, undefined, this._playing ? 1.0 : this._zoomMul, this._playing);
  }

  private _selectionHandles(): HandleDescriptor[] {
    if (!this._enabled || this._playing || this._store.selection.length !== 1) return [];
    const ref = this._store.selection[0];
    const layer = getEntityLayer(ref.kind);
    if (this._store.layerLocked[layer] || this._store.layerVisible[layer] === false) return [];
    return [
      ...getResizeHandlesForEntity(this._store.level, ref),
      ...getPatrolHandlesForEntity(this._store.level, ref),
    ];
  }

  getGizmoState(): BloodGizmoState {
    const hasSel = !this._playing && this._enabled && this._store.selection.length > 0;
    const handleCount = this._selectionHandles().length;
    const hasBrushGhost =
      !this._playing &&
      this._enabled &&
      (this._store.tool === 'place' || this._store.tool === 'paint') &&
      this._hoverHit !== null;
    const visualDragActive = this._activeDrag !== null && this._activeDrag.mode !== 'pan';
    return {
      hasSelectionBox: hasSel,
      handleCount,
      hasBrushGhost,
      visualDragActive,
    };
  }

  private _drawGhostTrail(ctx: CanvasRenderingContext2D, cam: BloodStudioCamera, pts: readonly GhostPoint[]): void {
    if (pts.length < 2) return;
    ctx.save();
    ctx.lineWidth = 2.4;
    let activeColor = '';
    const landDots: Array<{ x: number; y: number }> = [];
    const apexDots: Array<{ x: number; y: number }> = [];
    let prevPt = worldPxToScreen(cam, pts[0].x, pts[0].y, 0.12);

    for (let i = 1; i < pts.length; i++) {
      const prev = pts[i - 1];
      const cur = pts[i];
      const b = worldPxToScreen(cam, cur.x, cur.y, 0.12);
      const a = prevPt;
      prevPt = b;
      if (!a || !b) continue;
      const color = cur.wonder
        ? 'rgba(192, 132, 252, 0.85)'
        : cur.onGround
          ? 'rgba(56, 189, 248, 0.82)'
          : 'rgba(251, 191, 36, 0.85)';
      if (color !== activeColor) {
        if (activeColor) ctx.stroke();
        activeColor = color;
        ctx.strokeStyle = color;
        ctx.beginPath();
      }
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);

      if (!prev.onGround && cur.onGround) {
        landDots.push(b);
      }
      if (i < pts.length - 1 && !cur.onGround && cur.y <= prev.y && cur.y < pts[i + 1].y) {
        apexDots.push(b);
      }
    }
    if (activeColor) ctx.stroke();

    if (landDots.length > 0) {
      ctx.fillStyle = '#34d399';
      ctx.beginPath();
      for (let i = 0; i < landDots.length; i++) {
        const d = landDots[i];
        ctx.moveTo(d.x + 3.2, d.y);
        ctx.arc(d.x, d.y, 3.2, 0, Math.PI * 2);
      }
      ctx.fill();
    }
    if (apexDots.length > 0) {
      ctx.fillStyle = '#fef08a';
      ctx.strokeStyle = '#0f172a';
      ctx.lineWidth = 1;
      for (let i = 0; i < apexDots.length; i++) {
        const d = apexDots[i];
        ctx.beginPath();
        ctx.arc(d.x, d.y, 3.2, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }
    }
    ctx.restore();
  }

  private _drawPhysicsDebugOverlay(ctx: CanvasRenderingContext2D, cam: BloodStudioCamera, snap: BloodPhysicsDebugSnapshot): void {
    const level = this._store.level;
    let solidCount = 1;
    let hurtCount = 0;

    const drawBox = (
      ref: EntityRef,
      fill: string,
      stroke: string,
      lineWidth: number,
      countAsHurt: boolean,
    ) => {
      const b = getEntityBoundsPx(level, ref);
      if (!b) return;
      const r = this._projectRectPx(cam, b.x, b.y, b.w, b.h);
      if (!r) return;
      if (countAsHurt) hurtCount += 1;
      else solidCount += 1;
      ctx.fillStyle = fill;
      ctx.strokeStyle = stroke;
      ctx.lineWidth = lineWidth;
      ctx.fillRect(r.x, r.y, r.w, r.h);
      ctx.strokeRect(r.x, r.y, r.w, r.h);
    };

    const drawSolid = (ref: EntityRef, kinematic: boolean) =>
      drawBox(
        ref,
        kinematic ? 'rgba(56, 189, 248, 0.16)' : 'rgba(52, 211, 153, 0.12)',
        kinematic ? 'rgba(56, 189, 248, 0.9)' : 'rgba(52, 211, 153, 0.85)',
        1.4,
        false,
      );
    const drawHurt = (ref: EntityRef, hazard: boolean) =>
      drawBox(
        ref,
        hazard ? 'rgba(249, 115, 22, 0.22)' : 'rgba(251, 113, 133, 0.20)',
        hazard ? 'rgba(249, 115, 22, 0.95)' : 'rgba(251, 113, 133, 0.95)',
        1.5,
        true,
      );

    for (const ref of listEntityRefs(level)) {
      switch (ref.kind) {
        case 'platform_terrace':
        case 'platform_pillar':
        case 'bridge':
        case 'spike_platform':
          drawSolid(ref, false);
          break;
        case 'float_platform':
          drawSolid(ref, true);
          break;
        case 'spider':
        case 'jumping_spider':
        case 'bird':
        case 'faster_bird':
        case 'fish':
        case 'faster_fish':
          drawHurt(ref, false);
          break;
        case 'circular_saw':
        case 'axe_trap':
        case 'spike_row':
        case 'spike_block':
        case 'fire_flame':
        case 'blue_flame':
          drawHurt(ref, true);
          break;
        default:
          break;
      }
    }

    // 3. Player hitbox + velocity vector arrow
    const pr = this._projectRectPx(cam, snap.playerXPx - 12, snap.playerYPx - 16, 24, 48);
    if (pr) {
      ctx.fillStyle = 'rgba(250, 204, 21, 0.2)';
      ctx.strokeStyle = '#facc15';
      ctx.lineWidth = 2;
      ctx.fillRect(pr.x, pr.y, pr.w, pr.h);
      ctx.strokeRect(pr.x, pr.y, pr.w, pr.h);

      const cx = pr.x + pr.w * 0.5;
      const cy = pr.y + pr.h * 0.5;
      const vxPx = snap.vx * 14;
      const vyPx = -snap.vy * 14;
      if (Math.hypot(vxPx, vyPx) > 2) {
        const tx = cx + vxPx;
        const ty = cy + vyPx;
        ctx.strokeStyle = '#fef08a';
        ctx.lineWidth = 2.4;
        ctx.beginPath();
        ctx.moveTo(cx, cy);
        ctx.lineTo(tx, ty);
        ctx.stroke();
        const ang = Math.atan2(ty - cy, tx - cx);
        ctx.fillStyle = '#fef08a';
        ctx.beginPath();
        ctx.moveTo(tx, ty);
        ctx.lineTo(tx - Math.cos(ang - 0.5) * 7, ty - Math.sin(ang - 0.5) * 7);
        ctx.lineTo(tx - Math.cos(ang + 0.5) * 7, ty - Math.sin(ang + 0.5) * 7);
        ctx.closePath();
        ctx.fill();
      }
    }

    // 4. Compact telemetry chip matching PhysicsDebugOverlay
    const vxDisplay = Math.round(snap.vx * TILE_SIZE);
    const vyDisplay = Math.round(-snap.vy * TILE_SIZE);
    const coyoteMs = Math.round(snap.coyoteTimer * 1000);
    const bufMs = Math.round(snap.jumpBufferTimer * 1000);
    const lines = [
      `VX ${vxDisplay}  VY ${vyDisplay}  ${snap.onGround ? 'GROUND' : 'AIR'}`,
      `COYOTE ${coyoteMs}ms  BUF ${bufMs}ms  ${snap.timeScale}x`,
      snap.framePaused
        ? `PAUSED · STEP #${snap.stepCount} (.)`
        : `LIVE · COL ${solidCount}  HURT ${hurtCount}`,
    ];
    const chipX = 12;
    const chipW = 248;
    const chipH = 54;
    const chipY = Math.max(12, this._vpH - chipH - 12);
    ctx.save();
    ctx.fillStyle = 'rgba(11, 18, 32, 0.86)';
    ctx.strokeStyle = snap.framePaused ? 'rgba(250, 204, 21, 0.7)' : 'rgba(56, 189, 248, 0.55)';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.roundRect(chipX, chipY, chipW, chipH, 7);
    ctx.fill();
    ctx.stroke();

    ctx.font = 'bold 10.5px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.textBaseline = 'top';
    ctx.fillStyle = '#e2e8f0';
    ctx.fillText(lines[0], chipX + 10, chipY + 8);
    ctx.fillStyle = coyoteMs > 0 || bufMs > 0 ? '#7dd3fc' : '#94a3b8';
    ctx.fillText(lines[1], chipX + 10, chipY + 23);
    ctx.fillStyle = snap.framePaused ? '#fde047' : '#34d399';
    ctx.fillText(lines[2], chipX + 10, chipY + 38);
    ctx.restore();
  }

  private _projectRectPx(
    cam: BloodStudioCamera,
    x: number,
    y: number,
    w: number,
    h: number,
  ): { x: number; y: number; w: number; h: number } | null {
    const a = worldPxToScreen(cam, x, y, 0.08);
    const b = worldPxToScreen(cam, x + w, y + h, 0.08);
    if (!a || !b) return null;
    const left = Math.min(a.x, b.x);
    const top = Math.min(a.y, b.y);
    const rw = Math.abs(b.x - a.x);
    const rh = Math.abs(b.y - a.y);
    if (left + rw < -20 || left > this._vpW + 20 || top + rh < -20 || top > this._vpH + 20) return null;
    return { x: left, y: top, w: rw, h: rh };
  }

  render(): void {
    const ctx = this._ctx;
    if (!ctx || this._disposed) return;
    ctx.clearRect(0, 0, this._vpW, this._vpH);
    this._syncPointerEvents();

    const cam = this._currentCamera();
    const store = this._store;

    if (this._playing) {
      if (this._physicsDebugEnabled && this._physicsDebugSnap) {
        this._drawPhysicsDebugOverlay(ctx, cam, this._physicsDebugSnap);
      }
      return;
    }

    // 1. Best clear ghost trail & state-colored ghost trail (gated by layer visibility)
    if (store.layerVisible.ghost_trail !== false) {
      if (store.bestClearGhost.length >= 2) {
        this._drawPolylinePx(ctx, cam, store.bestClearGhost, 'rgba(250, 204, 21, 0.55)', 2, [6, 5]);
      }
      this._drawGhostTrail(ctx, cam, store.ghostTrail);
    }

    // 2. Death heatmap pins
    if (store.layerVisible.death_heatmap !== false) {
      for (const pt of store.deathHeatmap) {
        const sp = worldPxToScreen(cam, pt.x, pt.y, 0.08);
        if (!sp) continue;
        ctx.save();
        ctx.fillStyle = pt.cause === 'pit' ? 'rgba(220, 38, 38, 0.88)' : 'rgba(244, 63, 94, 0.85)';
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.9)';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.arc(sp.x, sp.y, 5, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.restore();
      }
    }

    if (!this._enabled) return;

    // 3. Jump envelope arcs (gated by physics_arcs layer or selected jump anchor)
    const showArcs =
      store.layerVisible.physics_arcs ||
      (store.selection.length === 1 && isJumpArcAnchorKind(store.selection[0].kind));
    if (showArcs) {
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

    // 6. Selected entity outline boxes (displaced at 60fps during move drag)
    const dragMove = this._activeDrag?.mode === 'move' ? this._activeDrag : null;
    const ox = dragMove ? dragMove.offsetDx : 0;
    const oy = dragMove ? dragMove.offsetDy : 0;
    for (const ref of store.selection) {
      const b = getEntityBoundsPx(store.level, ref);
      if (!b) continue;
      if (dragMove && (ox !== 0 || oy !== 0)) {
        this._drawBoxPx(ctx, cam, b.x, b.y, b.w, b.h, 'rgba(148, 163, 184, 0.45)', 1.2, [3, 3]);
        const a = worldPxToScreen(cam, b.x + b.w * 0.5, b.y + b.h * 0.5, 0.16);
        const c = worldPxToScreen(cam, b.x + ox + b.w * 0.5, b.y + oy + b.h * 0.5, 0.16);
        if (a && c) {
          ctx.save();
          ctx.strokeStyle = 'rgba(56, 189, 248, 0.72)';
          ctx.lineWidth = 1.6;
          ctx.setLineDash([4, 3]);
          ctx.beginPath();
          ctx.moveTo(a.x, a.y);
          ctx.lineTo(c.x, c.y);
          ctx.stroke();
          ctx.restore();
        }
      }
      this._drawBoxPx(ctx, cam, b.x + ox, b.y + oy, b.w, b.h, 'rgba(56, 189, 248, 0.95)', 2.4, []);
    }
    if (dragMove && (ox !== 0 || oy !== 0) && this._hoverHit) {
      const sp = worldPxToScreen(cam, this._hoverHit.x, this._hoverHit.y, 0.2);
      if (sp) {
        const label = `${ox >= 0 ? '+' : ''}${Math.round(ox)}, ${oy >= 0 ? '+' : ''}${Math.round(oy)}`;
        ctx.save();
        ctx.font = 'bold 11px ui-monospace, SFMono-Regular, Menlo, monospace';
        const tw = ctx.measureText(label).width + 12;
        ctx.fillStyle = 'rgba(15, 23, 42, 0.88)';
        ctx.strokeStyle = '#38bdf8';
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.roundRect(sp.x + 12, sp.y - 24, tw, 20, 5);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = '#e0f2fe';
        ctx.textBaseline = 'middle';
        ctx.fillText(label, sp.x + 18, sp.y - 14);
        ctx.restore();
      }
    }

    // 7. Resize / patrol handles (with hover highlight)
    if (!dragMove) {
      const handles = this._selectionHandles();
      for (const h of handles) {
        const sp = worldPxToScreen(cam, h.x, h.y, 0.18);
        if (!sp) continue;
        const isPatrol = h.kind === 'patrol_0' || h.kind === 'patrol_1';
        const isHovered = this._hoveredHandleKind === h.kind;
        ctx.save();
        ctx.fillStyle = isHovered ? '#fef08a' : isPatrol ? '#fbbf24' : '#38bdf8';
        ctx.strokeStyle = isHovered ? '#ffffff' : '#0f172a';
        ctx.lineWidth = isHovered ? 2.5 : 2;
        ctx.beginPath();
        if (isPatrol) {
          ctx.arc(sp.x, sp.y, isHovered ? 7.5 : 6, 0, Math.PI * 2);
        } else {
          const half = isHovered ? 6.5 : 5;
          ctx.rect(sp.x - half, sp.y - half, half * 2, half * 2);
        }
        ctx.fill();
        ctx.stroke();
        ctx.restore();
      }
    }

    // 8. Coin arc live drag preview
    if (this._activeDrag?.mode === 'coin_arc') {
      const { startX, startY, endX, endY } = this._activeDrag;
      const dist = Math.hypot(endX - startX, endY - startY);
      const count = Math.max(3, Math.min(12, Math.round(dist / 36) + 1));
      const arcH = Math.min(96, Math.max(24, dist * 0.25));
      for (let i = 0; i < count; i++) {
        const t = i / (count - 1);
        const cx = Math.max(0, Math.round(startX + (endX - startX) * t));
        const cy = Math.max(16, Math.min(FLOOR_Y - 12, Math.round(startY + (endY - startY) * t - 4 * arcH * t * (1 - t))));
        const sp = worldPxToScreen(cam, cx, cy, 0.2);
        if (!sp) continue;
        ctx.save();
        ctx.fillStyle = 'rgba(250, 204, 21, 0.9)';
        ctx.strokeStyle = '#0f172a';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.arc(sp.x, sp.y, 6, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.restore();
      }
    }

    // 9. Brush / prefab / play-cursor hover previews
    if ((store.tool === 'place' || store.tool === 'paint') && this._hoverHit) {
      const spec = ENTITY_CATALOG[store.activeBrushKind];
      const defItem = spec?.createDefault(this._hoverHit.x, this._hoverHit.y, store.level);
      const b =
        spec && defItem !== undefined && defItem !== null
          ? spec.getBoundsPx(defItem, store.level)
          : { x: this._hoverHit.x, y: this._hoverHit.y - 32, w: 32, h: 32 };
      this._drawBoxPx(ctx, cam, b.x, b.y, b.w, b.h, 'rgba(167, 243, 208, 0.9)', 2, [5, 3]);
    } else if (store.tool === 'prefab' && this._hoverHit) {
      this._drawBoxPx(ctx, cam, this._hoverHit.x - 48, this._hoverHit.y - 72, 96, 72, 'rgba(251, 191, 36, 0.9)', 2, [6, 4]);
    } else if (store.tool === 'play_cursor' && this._hoverHit) {
      const sp = worldPxToScreen(cam, this._hoverHit.x, this._hoverHit.y, 0.22);
      if (sp) {
        ctx.save();
        ctx.fillStyle = 'rgba(52, 211, 153, 0.9)';
        ctx.strokeStyle = '#0f172a';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(sp.x - 6, sp.y - 9);
        ctx.lineTo(sp.x + 10, sp.y);
        ctx.lineTo(sp.x - 6, sp.y + 9);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        ctx.restore();
      }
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

  private readonly _invalidateRect = (): void => {
    this._cachedRect = null;
  };

  private _localPointer(ev: PointerEvent): { sx: number; sy: number } {
    const rect = this._cachedRect ?? (this._cachedRect = this.canvas.getBoundingClientRect());
    return { sx: ev.clientX - rect.left, sy: ev.clientY - rect.top };
  }

  private _snapCoord(val: number, altKey: boolean): number {
    const g = this._store.gridSizePx || 16;
    return altKey || g <= 0 ? Math.round(val) : Math.round(val / g) * g;
  }

  private readonly _onWindowKeyDown = (ev: KeyboardEvent): void => {
    if (this._playing || isTypingTargetEl(ev.target)) return;
    if (ev.code === 'Space' && !ev.repeat) {
      this._spaceHeld = true;
      this._syncPointerEvents();
    }
  };

  private readonly _onWindowKeyUp = (ev: KeyboardEvent): void => {
    if (ev.code === 'Space') {
      this._spaceHeld = false;
      this._syncPointerEvents();
    }
  };

  private readonly _onWindowBlur = (): void => {
    if (this._spaceHeld) {
      this._spaceHeld = false;
      this._syncPointerEvents();
    }
  };

  private readonly _onWheel = (ev: WheelEvent): void => {
    if (this._playing) return;
    ev.preventDefault();
    if (ev.shiftKey || Math.abs(ev.deltaX) > Math.abs(ev.deltaY)) {
      const delta = Math.abs(ev.deltaX) > Math.abs(ev.deltaY) ? ev.deltaX : ev.deltaY;
      this._cb.onPanDeltaXPx(delta * 0.65);
      return;
    }
    const factor = ev.deltaY < 0 ? 1.12 : 1 / 1.12;
    this._zoomMul = clampNum(this._zoomMul * factor, 0.62, 1.65);
    this._cb.onZoomDelta?.(this._zoomMul);
    this.render();
  };

  private readonly _onContextMenu = (ev: MouseEvent): void => {
    ev.preventDefault();
    if (this._playing) return;
    const rect = this._cachedRect ?? (this._cachedRect = this.canvas.getBoundingClientRect());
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
    if (
      !ev.shiftKey &&
      !this._store.isCreatorLocked &&
      (this._store.tool === 'place' || this._store.tool === 'paint' || this._store.tool === 'erase') &&
      ref &&
      ref.kind !== 'player_start'
    ) {
      this._store.setSelection([ref]);
      this._store.deleteSelection();
      this._cb.onEntityAudioCue('erase');
      this.render();
      return;
    }
    this._cb.onOpenContextMenu(ev.clientX, ev.clientY, hit.x, hit.y, ref);
  };

  private readonly _onPointerLeave = (): void => {
    if (!this._activeDrag) {
      this._hoverHit = null;
      this._hoverRef = null;
      this._hoveredHandleKind = null;
      this._hoveredHandleCursor = null;
      this.render();
    }
  };

  private readonly _onPointerDown = (ev: PointerEvent): void => {
    if (this._playing) return;
    if (ev.button === 2) return;
    const { sx, sy } = this._localPointer(ev);
    const cam = this._currentCamera();
    const store = this._store;

    if (!this._enabled || ev.button === 1 || this._spaceHeld || store.tool === 'pan') {
      this._activePointerId = ev.pointerId;
      this._activeDrag = { mode: 'pan', lastClientX: ev.clientX };
      try {
        this.canvas.setPointerCapture(ev.pointerId);
      } catch {}
      this._syncPointerEvents();
      return;
    }

    const hit = screenToLevelPx(cam, sx, sy, store.gridSizePx, ev.altKey);
    if (!hit) return;
    this._hoverHit = hit;

    if (store.tool === 'play_cursor') {
      this._cb.onPlayFromCursor?.(hit.x, Math.max(32, Math.min(FLOOR_Y, hit.y)));
      return;
    }

    if (store.isCreatorLocked) {
      const ref = hitTestEntitiesInLevel(store.level, store.layerVisible, store.layerLocked, hit.rawX, hit.rawY, 1.0, true, false);
      store.setSelection(ref ? [ref] : []);
      if (store.tool !== 'select') {
        this._cb.onToast?.('Only the creator can edit or export this shared phase.', 'warn');
      }
      this.render();
      return;
    }

    if (store.tool === 'erase') {
      const ref = hitTestEntitiesInLevel(store.level, store.layerVisible, store.layerLocked, hit.rawX, hit.rawY, 1.0, false, false);
      if (ref && ref.kind !== 'player_start') {
        store.setSelection([ref]);
        store.deleteSelection();
        this._cb.onEntityAudioCue('erase');
      }
      this.render();
      return;
    }

    if (store.tool === 'prefab') {
      const placed = store.stampPrefab(store.activePrefabId, hit.x, hit.y);
      if (placed.length > 0) this._cb.onEntityAudioCue('assist');
      this.render();
      return;
    }

    if (store.tool === 'coin_arc') {
      this._activePointerId = ev.pointerId;
      this._activeDrag = { mode: 'coin_arc', startX: hit.x, startY: hit.y, endX: hit.x, endY: hit.y };
      try {
        this.canvas.setPointerCapture(ev.pointerId);
      } catch {}
      this.render();
      return;
    }

    if (store.tool === 'place' || store.tool === 'paint') {
      if (ev.altKey) {
        const picked = hitTestEntitiesInLevel(store.level, store.layerVisible, store.layerLocked, hit.rawX, hit.rawY, 1.0, false, false);
        if (picked && picked.kind !== 'player_start') {
          store.setActiveBrushKind(picked.kind);
          store.setTool('place');
          this._cb.onEyedropperSample?.(picked.kind);
          this.render();
          return;
        }
      }
      if (store.tool === 'paint') {
        store.beginTransaction();
        const added = store.addEntity(store.activeBrushKind, hit.x, hit.y, undefined, {
          snapOverride: !ev.altKey,
          selectNew: false,
        });
        if (added) this._cb.onEntityAudioCue('place');
        this._activePointerId = ev.pointerId;
        this._activeDrag = { mode: 'paint', lastStampX: hit.x, lastStampY: hit.y, stampedAny: Boolean(added) };
        try {
          this.canvas.setPointerCapture(ev.pointerId);
        } catch {}
        this.render();
        return;
      }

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
      offsetDx: 0,
      offsetDy: 0,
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
      const prevHoverRef = this._hoverRef;
      const prevHandleKind = this._hoveredHandleKind;
      const prevHit = this._hoverHit;
      this._hoveredHandleKind = null;
      this._hoveredHandleCursor = null;
      if (this._enabled && this._store.tool === 'select' && this._store.selection.length === 1) {
        const hd = hitTestHandlesForEntity(
          this._store.level,
          this._store.selection[0],
          this._store.layerVisible,
          this._store.layerLocked,
          hit.rawX,
          hit.rawY,
          1.0,
          false,
        );
        if (hd) {
          this._hoveredHandleKind = hd.kind;
          this._hoveredHandleCursor = hd.cursor;
        }
      }
      this._hoverRef = this._enabled
        ? hitTestEntitiesInLevel(this._store.level, this._store.layerVisible, this._store.layerLocked, hit.rawX, hit.rawY, 1.0, false, false)
        : null;
      const toolHasGhost =
        this._store.tool === 'place' ||
        this._store.tool === 'paint' ||
        this._store.tool === 'prefab' ||
        this._store.tool === 'play_cursor';
      const hoverRefChanged =
        (prevHoverRef === null) !== (this._hoverRef === null) ||
        (prevHoverRef !== null &&
          this._hoverRef !== null &&
          (prevHoverRef.kind !== this._hoverRef.kind || prevHoverRef.index !== this._hoverRef.index));
      const ghostMoved = toolHasGhost && (!prevHit || prevHit.x !== hit.x || prevHit.y !== hit.y);
      if (hoverRefChanged || prevHandleKind !== this._hoveredHandleKind || ghostMoved) {
        this.render();
      }
      return;
    }

    const snap = (v: number, alt: boolean) => this._snapCoord(v, alt);
    if (this._activeDrag.mode === 'handle') {
      applyHandleDrag(this._store, this._activeDrag, { x: hit.rawX, y: hit.rawY }, ev.altKey, snap);
    } else if (this._activeDrag.mode === 'place') {
      applyPlaceCreateDrag(this._store, this._activeDrag, { x: hit.rawX, y: hit.rawY }, ev.altKey, snap);
    } else if (this._activeDrag.mode === 'paint') {
      const minStep = Math.max(16, this._store.gridSizePx || 16);
      if (Math.hypot(hit.x - this._activeDrag.lastStampX, hit.y - this._activeDrag.lastStampY) >= minStep) {
        const added = this._store.addEntity(this._store.activeBrushKind, hit.x, hit.y, undefined, {
          snapOverride: !ev.altKey,
          selectNew: false,
        });
        this._activeDrag.lastStampX = hit.x;
        this._activeDrag.lastStampY = hit.y;
        if (added) {
          this._activeDrag.stampedAny = true;
          this._cb.onEntityAudioCue('place');
        }
      }
    } else if (this._activeDrag.mode === 'coin_arc') {
      this._activeDrag.endX = hit.x;
      this._activeDrag.endY = hit.y;
    } else if (this._activeDrag.mode === 'move') {
      // 60fps pure visual offset — no store mutation or terrain rebuild until pointerup!
      this._activeDrag.offsetDx = snap(hit.rawX - this._activeDrag.startRawX, ev.altKey);
      this._activeDrag.offsetDy = snap(hit.rawY - this._activeDrag.startRawY, ev.altKey);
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
      if (drag.badgeText) this._cb.onToast?.(drag.badgeText, 'ok');
    } else if (drag.mode === 'paint') {
      if (drag.stampedAny) this._store.commitTransaction('3D Paint');
      else this._store.cancelTransaction();
    } else if (drag.mode === 'coin_arc') {
      const dist = Math.hypot(drag.endX - drag.startX, drag.endY - drag.startY);
      const count = Math.max(3, Math.min(12, Math.round(dist / 36) + 1));
      const arcH = Math.min(96, Math.max(24, dist * 0.25));
      if (dist >= 16) {
        const stamped = this._store.stampCoinArc(drag.startX, drag.startY, drag.endX, drag.endY, count, arcH);
        if (stamped.length > 0) this._cb.onEntityAudioCue('place');
      }
    } else if (drag.mode === 'move') {
      if (drag.offsetDx !== 0 || drag.offsetDy !== 0) {
        this._store.moveSelection(drag.offsetDx, drag.offsetDy, false);
      }
      if (drag.cloned || drag.offsetDx !== 0 || drag.offsetDy !== 0) {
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
    this.canvas.removeEventListener('pointerenter', this._invalidateRect);
    this.canvas.removeEventListener('pointerleave', this._onPointerLeave);
    this.canvas.removeEventListener('contextmenu', this._onContextMenu);
    this.canvas.removeEventListener('wheel', this._onWheel);
    window.removeEventListener('keydown', this._onWindowKeyDown);
    window.removeEventListener('keyup', this._onWindowKeyUp);
    window.removeEventListener('blur', this._onWindowBlur);
    window.removeEventListener('scroll', this._invalidateRect, true);
    this.canvas.remove();
  }
}
