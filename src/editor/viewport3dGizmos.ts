/**
 * Direct 3D Raycast Helpers & Persistent Gizmo Manager for StudioViewport3D.
 * Zero extra WebGLPrograms — shares ONLY MeshBasicMaterial instances for reticles,
 * 3D selection outline boxes, interactive resize/patrol handles, and brush ghosts.
 */
import * as THREE from 'three';
import { FLOOR_Y, GAME_H, GAME_W, TILE_SIZE, wx, wy } from '../level/coordinates';
import type { Rect2D } from './catalog';
import type { SignalArc3DDescriptor } from './canvas/contraptions';
import type { HandleDescriptor, HandleKind } from './canvas/hitTest';
import type { JumpArc3DDescriptor } from './canvas/overlays';
import type { GhostPoint } from './state';

export interface DirectEditHit {
  rawX: number;
  rawY: number;
  x: number;
  y: number;
  x3: number;
  y3: number;
}

const GAMEPLAY_PLANE = new THREE.Plane(new THREE.Vector3(0, 0, 1), 0);
const _raycaster = new THREE.Raycaster();
const _rayNdc = new THREE.Vector2();
const _rayOut = new THREE.Vector3();
const MAX_GIZMO_HANDLES = 8;
const MAX_GHOST_SEGS = 220;
const MAX_GHOST_DOTS = 40;
const MAX_BEST_GHOST_SEGS = 160;
const MAX_JUMP_ARC_SEGS = 180;
const MAX_JUMP_ARC_DOTS = 24;

function downsampleGhostPoints(
  points: readonly GhostPoint[],
  maxPoints: number,
  preserveApex: boolean,
): GhostPoint[] {
  if (points.length <= maxPoints) return points.slice();
  if (maxPoints < 2) return points.slice(0, maxPoints);
  const keep = new Set<number>([0, points.length - 1]);
  if (preserveApex) {
    for (let i = 1; i < points.length - 1 && keep.size < Math.floor(maxPoints * 0.45); i++) {
      const prev = points[i - 1];
      const cur = points[i];
      const next = points[i + 1];
      if (!cur.onGround && prev.vy <= 0 && next.vy > 0) {
        keep.add(i);
      }
    }
  }
  const remaining = Math.max(0, maxPoints - keep.size);
  if (remaining > 0) {
    const step = (points.length - 1) / (remaining + 1);
    for (let k = 1; k <= remaining; k++) {
      keep.add(Math.min(points.length - 1, Math.round(k * step)));
    }
  }
  const indices = Array.from(keep).sort((a, b) => a - b);
  return indices.slice(0, maxPoints).map((idx) => points[idx]);
}

function clampVal(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

/** Convert Three.js diorama world `(x3, y3)` on `z = 0` back to 2D level pixel coordinates. */
export function world3dToLevelPx(x3: number, y3: number, worldWPx: number): { x: number; y: number } {
  const maxW = Math.max(GAME_W, Number.isFinite(worldWPx) ? worldWPx : GAME_W);
  return {
    x: clampVal(x3 * TILE_SIZE, 0, maxW),
    y: clampVal(GAME_H - y3 * TILE_SIZE, 0, GAME_H),
  };
}

/** Snap 2D level pixel coordinates to `gridSizePx` (when > 0) and clamp to editable world bounds. */
export function snapLevelPx(
  xPx: number,
  yPx: number,
  gridSizePx: number,
  worldWPx: number,
): { x: number; y: number } {
  const maxW = Math.max(GAME_W, Number.isFinite(worldWPx) ? worldWPx : GAME_W);
  const g = Number.isFinite(gridSizePx) && gridSizePx > 0 ? gridSizePx : 0;
  const sx = g > 0 ? Math.round(xPx / g) * g : Math.round(xPx);
  const sy = g > 0 ? Math.round(yPx / g) * g : Math.round(yPx);
  return {
    x: clampVal(sx, 0, maxW),
    y: clampVal(sy, 16, FLOOR_Y),
  };
}

/** Intersect NDC pointer coordinates with the `z = 0` gameplay plane and return snapped 2D + 3D coords. */
export function raycastGameplayPlane(
  ndcX: number,
  ndcY: number,
  camera: THREE.Camera,
  worldWPx: number,
  gridSizePx = 16,
): DirectEditHit | null {
  if (!Number.isFinite(ndcX) || !Number.isFinite(ndcY)) return null;
  camera.updateMatrixWorld();
  _rayNdc.set(ndcX, ndcY);
  _raycaster.setFromCamera(_rayNdc, camera);
  if (!_raycaster.ray.intersectPlane(GAMEPLAY_PLANE, _rayOut)) return null;
  const raw = world3dToLevelPx(_rayOut.x, _rayOut.y, worldWPx);
  const snapped = snapLevelPx(raw.x, raw.y, gridSizePx, worldWPx);
  return {
    rawX: Math.round(raw.x),
    rawY: Math.round(raw.y),
    x: snapped.x,
    y: snapped.y,
    x3: wx(snapped.x),
    y3: wy(snapped.y),
  };
}

/** Hit-test active 3D gizmo handles against raw pointer coordinates on `z = 0`. */
export function hitTest3dHandles(
  handles: readonly HandleDescriptor[],
  rawXPx: number,
  rawYPx: number,
  hitRadiusPx = 14,
): HandleDescriptor | null {
  if (!Array.isArray(handles) || handles.length === 0) return null;
  let best: HandleDescriptor | null = null;
  let bestDist = hitRadiusPx;
  for (let i = 0; i < handles.length; i++) {
    const h = handles[i];
    const dist = Math.hypot(rawXPx - h.x, rawYPx - h.y);
    if (dist <= bestDist) {
      bestDist = dist;
      best = h;
    }
  }
  return best;
}

interface BoxFrameRig {
  group: THREE.Group;
  fillMesh: THREE.Mesh;
  topBar: THREE.Mesh;
  bottomBar: THREE.Mesh;
  leftBar: THREE.Mesh;
  rightBar: THREE.Mesh;
  backTopBar: THREE.Mesh;
  backBottomBar: THREE.Mesh;
  backLeftBar: THREE.Mesh;
  backRightBar: THREE.Mesh;
  fillMat: THREE.MeshBasicMaterial;
  borderMat: THREE.MeshBasicMaterial;
}

function makeBoxFrame(
  unitGeo: THREE.BufferGeometry,
  inkMat: THREE.MeshBasicMaterial,
  colorHex: number,
  fillOpacity: number,
  z: number,
): BoxFrameRig {
  const group = new THREE.Group();
  group.visible = false;
  group.renderOrder = 21;
  const fillMat = new THREE.MeshBasicMaterial({
    color: colorHex,
    transparent: true,
    opacity: fillOpacity,
    side: THREE.DoubleSide,
    depthWrite: false,
    depthTest: false,
  });
  const borderMat = new THREE.MeshBasicMaterial({
    color: colorHex,
    transparent: true,
    opacity: 0.96,
    side: THREE.DoubleSide,
    depthWrite: false,
    depthTest: false,
  });
  const fillMesh = new THREE.Mesh(unitGeo, fillMat);
  fillMesh.renderOrder = 19;
  const backTopBar = new THREE.Mesh(unitGeo, inkMat);
  const backBottomBar = new THREE.Mesh(unitGeo, inkMat);
  const backLeftBar = new THREE.Mesh(unitGeo, inkMat);
  const backRightBar = new THREE.Mesh(unitGeo, inkMat);
  for (const m of [backTopBar, backBottomBar, backLeftBar, backRightBar]) {
    m.frustumCulled = false;
    m.renderOrder = 20;
  }
  const topBar = new THREE.Mesh(unitGeo, borderMat);
  const bottomBar = new THREE.Mesh(unitGeo, borderMat);
  const leftBar = new THREE.Mesh(unitGeo, borderMat);
  const rightBar = new THREE.Mesh(unitGeo, borderMat);
  fillMesh.frustumCulled = false;
  for (const m of [topBar, bottomBar, leftBar, rightBar]) {
    m.frustumCulled = false;
    m.renderOrder = 21;
  }
  group.position.z = z;
  group.add(
    fillMesh,
    backTopBar,
    backBottomBar,
    backLeftBar,
    backRightBar,
    topBar,
    bottomBar,
    leftBar,
    rightBar,
  );
  return {
    group,
    fillMesh,
    topBar,
    bottomBar,
    leftBar,
    rightBar,
    backTopBar,
    backBottomBar,
    backLeftBar,
    backRightBar,
    fillMat,
    borderMat,
  };
}

function layoutBoxFrame(rig: BoxFrameRig, boundsPx: Rect2D, dxPx = 0, dyPx = 0, borderThickness = 0.055): void {
  const w3 = Math.max(0.24, boundsPx.w / TILE_SIZE);
  const h3 = Math.max(0.24, boundsPx.h / TILE_SIZE);
  const cx3 = wx(boundsPx.x + dxPx + boundsPx.w * 0.5);
  const cy3 = wy(boundsPx.y + dyPx + boundsPx.h * 0.5);
  const t = borderThickness;
  const bt = t + 0.045;

  rig.group.visible = true;
  rig.group.position.x = cx3;
  rig.group.position.y = cy3;

  rig.fillMesh.scale.set(w3, h3, 1);

  rig.backTopBar.position.set(0, h3 * 0.5, 0.002);
  rig.backTopBar.scale.set(w3 + bt, bt, 1);
  rig.backBottomBar.position.set(0, -h3 * 0.5, 0.002);
  rig.backBottomBar.scale.set(w3 + bt, bt, 1);
  rig.backLeftBar.position.set(-w3 * 0.5, 0, 0.002);
  rig.backLeftBar.scale.set(bt, h3 + bt, 1);
  rig.backRightBar.position.set(w3 * 0.5, 0, 0.002);
  rig.backRightBar.scale.set(bt, h3 + bt, 1);

  rig.topBar.position.set(0, h3 * 0.5, 0.006);
  rig.topBar.scale.set(w3 + t, t, 1);
  rig.bottomBar.position.set(0, -h3 * 0.5, 0.006);
  rig.bottomBar.scale.set(w3 + t, t, 1);
  rig.leftBar.position.set(-w3 * 0.5, 0, 0.006);
  rig.leftBar.scale.set(t, h3 + t, 1);
  rig.rightBar.position.set(w3 * 0.5, 0, 0.006);
  rig.rightBar.scale.set(t, h3 + t, 1);
}

/**
 * Owns persistent 3D Direct Edit reticles, selection outline box, resize/patrol handles,
 * and translucent brush ghost preview inside the diorama scene.
 * Attach `root` before capturing persistent scene roots so level rebuilds never dispose it.
 */
export class Viewport3DGizmoManager {
  readonly root: THREE.Group;
  private readonly _unitPlaneGeo: THREE.BufferGeometry;
  private readonly _ringGeo: THREE.BufferGeometry;
  private readonly _dotGeo: THREE.BufferGeometry;
  private readonly _backRingGeo: THREE.BufferGeometry;
  private readonly _backDotGeo: THREE.BufferGeometry;
  private readonly _handleGeo: THREE.BufferGeometry;
  private readonly _inkMat: THREE.MeshBasicMaterial;
  private readonly _reticleMat: THREE.MeshBasicMaterial;
  private readonly _reticleGroup: THREE.Group;
  private readonly _selectionRig: BoxFrameRig;
  private readonly _ghostRig: BoxFrameRig;
  private readonly _handleMeshes: THREE.Mesh[] = [];
  private readonly _handleBackMeshes: THREE.Mesh[] = [];
  private readonly _handleMats: THREE.MeshBasicMaterial[] = [];
  private readonly _signalArcGroup: THREE.Group;
  private readonly _signalArcSegPool: THREE.Mesh[] = [];
  private readonly _signalArcMatPool: THREE.MeshBasicMaterial[] = [];
  private readonly _deathPinGroup: THREE.Group;
  private readonly _deathPinMeshes: THREE.Mesh[] = [];
  private readonly _deathPinMat: THREE.MeshBasicMaterial;
  private readonly _ghostTrailGroup: THREE.Group;
  private readonly _bestGhostGroup: THREE.Group;
  private readonly _ghostSegMeshes: THREE.Mesh[] = [];
  private readonly _ghostDotMeshes: THREE.Mesh[] = [];
  private readonly _bestGhostSegMeshes: THREE.Mesh[] = [];
  private readonly _ghostGroundMat: THREE.MeshBasicMaterial;
  private readonly _ghostAirMat: THREE.MeshBasicMaterial;
  private readonly _ghostWonderMat: THREE.MeshBasicMaterial;
  private readonly _ghostBestMat: THREE.MeshBasicMaterial;
  private readonly _ghostApexMat: THREE.MeshBasicMaterial;
  private readonly _jumpArcGroup: THREE.Group;
  private readonly _jumpArcSegMeshes: THREE.Mesh[] = [];
  private readonly _jumpArcDotMeshes: THREE.Mesh[] = [];
  private readonly _jumpWalkMat: THREE.MeshBasicMaterial;
  private readonly _jumpSprintMat: THREE.MeshBasicMaterial;
  private readonly _jumpBounceMat: THREE.MeshBasicMaterial;

  private _lastHit: DirectEditHit | null = null;
  private _lastSelectionBounds: Rect2D | null = null;
  private _lastHandles: readonly HandleDescriptor[] = [];
  private _activeHandleCount = 0;
  private _activeGhostSegCount = 0;
  private _activeBestGhostSegCount = 0;
  private _activeJumpArcSegCount = 0;
  private _disposed = false;

  constructor(scene: THREE.Scene) {
    this.root = new THREE.Group();
    this.root.name = 'studio-direct-edit-gizmos';
    this.root.visible = true;
    this.root.renderOrder = 20;

    this._unitPlaneGeo = new THREE.PlaneGeometry(1, 1);
    this._ringGeo = new THREE.RingGeometry(0.32, 0.44, 24);
    this._dotGeo = new THREE.CircleGeometry(0.08, 12);
    this._backRingGeo = new THREE.RingGeometry(0.285, 0.475, 24);
    this._backDotGeo = new THREE.CircleGeometry(0.115, 12);
    this._handleGeo = new THREE.PlaneGeometry(0.24, 0.24);

    // Shared high-contrast dark ink backing material (0 extra WebGLPrograms!)
    this._inkMat = new THREE.MeshBasicMaterial({
      color: 0x0b1020,
      transparent: true,
      opacity: 0.86,
      side: THREE.DoubleSide,
      depthWrite: false,
      depthTest: false,
    });

    // 1. Bare reticle (shown in select/erase mode)
    this._reticleGroup = new THREE.Group();
    this._reticleGroup.visible = false;
    this._reticleGroup.renderOrder = 22;
    this._reticleMat = new THREE.MeshBasicMaterial({
      color: 0xffd166,
      transparent: true,
      opacity: 0.92,
      side: THREE.DoubleSide,
      depthWrite: false,
      depthTest: false,
    });
    const backRingMesh = new THREE.Mesh(this._backRingGeo, this._inkMat);
    const backDotMesh = new THREE.Mesh(this._backDotGeo, this._inkMat);
    backRingMesh.position.z = -0.003;
    backDotMesh.position.z = -0.003;
    backRingMesh.renderOrder = 21;
    backDotMesh.renderOrder = 21;
    backRingMesh.frustumCulled = false;
    backDotMesh.frustumCulled = false;
    const ringMesh = new THREE.Mesh(this._ringGeo, this._reticleMat);
    const dotMesh = new THREE.Mesh(this._dotGeo, this._reticleMat);
    ringMesh.renderOrder = 22;
    dotMesh.renderOrder = 22;
    ringMesh.frustumCulled = false;
    dotMesh.frustumCulled = false;
    this._reticleGroup.add(backRingMesh, backDotMesh, ringMesh, dotMesh);

    // 2. Selection outline box (cyan #38bdf8 + crisp dark ink border)
    this._selectionRig = makeBoxFrame(this._unitPlaneGeo, this._inkMat, 0x38bdf8, 0.14, 0.1);

    // 3. Translucent brush ghost preview (amber/emerald accent + crisp dark ink border)
    this._ghostRig = makeBoxFrame(this._unitPlaneGeo, this._inkMat, 0xffd166, 0.22, 0.09);

    // 4. Pooled interactive resize/patrol handles (up to 8, with dark ink backing planes)
    for (let i = 0; i < MAX_GIZMO_HANDLES; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: 0x38bdf8,
        transparent: true,
        opacity: 0.98,
        side: THREE.DoubleSide,
        depthWrite: false,
        depthTest: false,
      });
      const backMesh = new THREE.Mesh(this._handleGeo, this._inkMat);
      backMesh.visible = false;
      backMesh.frustumCulled = false;
      backMesh.renderOrder = 23;
      backMesh.position.z = 0.136;
      const mesh = new THREE.Mesh(this._handleGeo, mat);
      mesh.visible = false;
      mesh.frustumCulled = false;
      mesh.renderOrder = 24;
      mesh.position.z = 0.14;
      this._handleMats.push(mat);
      this._handleBackMeshes.push(backMesh);
      this._handleMeshes.push(mesh);
      this.root.add(backMesh, mesh);
    }

    this._signalArcGroup = new THREE.Group();
    this._signalArcGroup.name = 'studio-signal-arcs';
    this._signalArcGroup.renderOrder = 23;
    this._deathPinGroup = new THREE.Group();
    this._deathPinGroup.name = 'studio-death-pins';
    this._deathPinGroup.renderOrder = 22;
    this._deathPinMat = new THREE.MeshBasicMaterial({
      color: 0xf43f5e,
      transparent: true,
      opacity: 0.85,
      side: THREE.DoubleSide,
      depthWrite: false,
      depthTest: false,
    });
    for (let i = 0; i < 16; i++) {
      const m = new THREE.Mesh(this._handleGeo, this._deathPinMat);
      m.visible = false;
      m.frustumCulled = false;
      m.rotation.z = Math.PI * 0.25;
      m.scale.set(0.85, 0.85, 1);
      this._deathPinMeshes.push(m);
      this._deathPinGroup.add(m);
    }

    // 5. 3D Playtest Ghost Trail & Best-Clear golden ribbon (shared MeshBasicMaterial, 0 extra WebGLPrograms)
    const mkGhostMat = (color: number, opacity: number) =>
      new THREE.MeshBasicMaterial({
        color,
        transparent: true,
        opacity,
        side: THREE.DoubleSide,
        depthWrite: false,
        depthTest: false,
      });
    this._ghostGroundMat = mkGhostMat(0x38bdf8, 0.78);
    this._ghostAirMat = mkGhostMat(0x34d399, 0.84);
    this._ghostWonderMat = mkGhostMat(0xe879f9, 0.86);
    this._ghostBestMat = mkGhostMat(0xfbbf24, 0.52);
    this._ghostApexMat = mkGhostMat(0xfffbeb, 0.95);

    this._bestGhostGroup = new THREE.Group();
    this._bestGhostGroup.name = 'studio-best-ghost-trail';
    this._bestGhostGroup.renderOrder = 20;
    this._bestGhostGroup.visible = false;

    this._ghostTrailGroup = new THREE.Group();
    this._ghostTrailGroup.name = 'studio-ghost-trail';
    this._ghostTrailGroup.renderOrder = 21;
    this._ghostTrailGroup.visible = false;

    // 6. Live 3D Jump-Envelope Arcs (reuses _unitPlaneGeo & _dotGeo, shared MeshBasicMaterial, 0 extra WebGLPrograms)
    this._jumpWalkMat = mkGhostMat(0x38bdf8, 0.88);
    this._jumpSprintMat = mkGhostMat(0xfbbf24, 0.90);
    this._jumpBounceMat = mkGhostMat(0x34d399, 0.90);
    this._jumpArcGroup = new THREE.Group();
    this._jumpArcGroup.name = 'studio-jump-envelope-arcs';
    this._jumpArcGroup.renderOrder = 22;
    this._jumpArcGroup.visible = false;

    this.root.add(
      this._reticleGroup,
      this._selectionRig.group,
      this._ghostRig.group,
      this._signalArcGroup,
      this._deathPinGroup,
      this._bestGhostGroup,
      this._ghostTrailGroup,
      this._jumpArcGroup,
    );
    scene.add(this.root);
  }

  setReticle(hit: DirectEditHit, entityHit = false): void {
    this._lastHit = hit;
    if (this._disposed) return;
    this._reticleGroup.visible = true;
    this._reticleGroup.position.set(hit.x3, hit.y3, 0.08);
    this._reticleMat.color.setHex(entityHit ? 0x34d399 : 0xffd166);
  }

  hideReticle(): void {
    this._lastHit = null;
    if (this._disposed) return;
    this._reticleGroup.visible = false;
  }

  setBrushGhost(boundsPx: Rect2D | null, accentHex = 0xffd166): void {
    if (this._disposed) return;
    if (!boundsPx) {
      this._ghostRig.group.visible = false;
      return;
    }
    this._ghostRig.fillMat.color.setHex(accentHex);
    this._ghostRig.borderMat.color.setHex(accentHex);
    layoutBoxFrame(this._ghostRig, boundsPx, 0, 0, 0.048);
    this._reticleGroup.visible = false;
  }

  setSelectionBox(boundsPx: Rect2D | null, offsetPx?: { dx: number; dy: number }): void {
    this._lastSelectionBounds = boundsPx;
    if (this._disposed) return;
    if (!boundsPx) {
      this._selectionRig.group.visible = false;
      return;
    }
    const dx = offsetPx?.dx ?? 0;
    const dy = offsetPx?.dy ?? 0;
    layoutBoxFrame(this._selectionRig, boundsPx, dx, dy, 0.055);
    if (this._lastHandles.length > 0) {
      const dx3 = dx / TILE_SIZE;
      const dy3 = -dy / TILE_SIZE;
      for (let i = 0; i < this._activeHandleCount; i++) {
        const h = this._lastHandles[i];
        const hx = wx(h.x) + dx3;
        const hy = wy(h.y) + dy3;
        this._handleBackMeshes[i].position.set(hx, hy, 0.136);
        this._handleMeshes[i].position.set(hx, hy, 0.14);
      }
    }
  }

  setHandles(handles: readonly HandleDescriptor[], hoveredKind?: HandleKind | null): void {
    this._lastHandles = handles;
    this._activeHandleCount = Math.min(handles.length, MAX_GIZMO_HANDLES);
    if (this._disposed) return;
    for (let i = 0; i < MAX_GIZMO_HANDLES; i++) {
      const backMesh = this._handleBackMeshes[i];
      const mesh = this._handleMeshes[i];
      const mat = this._handleMats[i];
      if (i >= this._activeHandleCount) {
        backMesh.visible = false;
        mesh.visible = false;
        continue;
      }
      const h = handles[i];
      const isPatrol = h.kind === 'patrol_0' || h.kind === 'patrol_1';
      const isHovered = hoveredKind === h.kind;
      const hx = wx(h.x);
      const hy = wy(h.y);
      const rz = isPatrol ? Math.PI * 0.25 : 0;
      const s = isHovered ? 1.35 : 1.0;
      backMesh.visible = true;
      backMesh.position.set(hx, hy, 0.136);
      backMesh.rotation.z = rz;
      backMesh.scale.set(s * 1.32, s * 1.32, 1);
      mesh.visible = true;
      mesh.position.set(hx, hy, 0.14);
      mesh.rotation.z = rz;
      mesh.scale.set(s, s, 1);
      mat.color.setHex(isHovered ? 0x34d399 : isPatrol ? 0xf59e0b : 0x38bdf8);
    }
  }

  setSignalArcs(arcs: readonly SignalArc3DDescriptor[]): void {
    if (this._disposed) return;
    const STEPS = 12;
    let used = 0;
    const zArc = 0.16;
    for (let a = 0; a < arcs.length; a++) {
      const arc = arcs[a];
      const fx = wx(arc.fromX);
      const fy = wy(arc.fromY);
      const tx = wx(arc.toX);
      const ty = wy(arc.toY);
      const mx = (fx + tx) * 0.5;
      const my = Math.max(fy, ty) + 0.65;
      for (let s = 0; s < STEPS; s++) {
        const t0 = s / STEPS;
        const t1 = (s + 1) / STEPS;
        const u0 = 1 - t0;
        const u1 = 1 - t1;
        const x0 = u0 * u0 * fx + 2 * u0 * t0 * mx + t0 * t0 * tx;
        const y0 = u0 * u0 * fy + 2 * u0 * t0 * my + t0 * t0 * ty;
        const x1 = u1 * u1 * fx + 2 * u1 * t1 * mx + t1 * t1 * tx;
        const y1 = u1 * u1 * fy + 2 * u1 * t1 * my + t1 * t1 * ty;
        const dx = x1 - x0;
        const dy = y1 - y0;
        const len = Math.hypot(dx, dy);
        if (len < 1e-4) continue;
        let mesh = this._signalArcSegPool[used];
        let mat = this._signalArcMatPool[used];
        if (!mesh) {
          mat = new THREE.MeshBasicMaterial({
            color: arc.colorHex,
            transparent: true,
            opacity: 0.78,
            side: THREE.DoubleSide,
            depthWrite: false,
            depthTest: false,
          });
          mesh = new THREE.Mesh(this._unitPlaneGeo, mat);
          mesh.frustumCulled = false;
          mesh.renderOrder = 23;
          this._signalArcMatPool.push(mat);
          this._signalArcSegPool.push(mesh);
          this._signalArcGroup.add(mesh);
        }
        mat.color.setHex(arc.colorHex);
        mesh.visible = true;
        mesh.position.set((x0 + x1) * 0.5, (y0 + y1) * 0.5, zArc);
        mesh.scale.set(len + 0.02, 0.045, 1);
        mesh.rotation.z = Math.atan2(dy, dx);
        used++;
      }
    }
    for (let i = used; i < this._signalArcSegPool.length; i++) {
      this._signalArcSegPool[i].visible = false;
    }
  }

  setDeathPins(points: ReadonlyArray<{ x: number; y: number }>): void {
    if (this._disposed) return;
    const recent = points.slice(-this._deathPinMeshes.length);
    for (let i = 0; i < this._deathPinMeshes.length; i++) {
      const m = this._deathPinMeshes[i];
      if (i >= recent.length) {
        m.visible = false;
        continue;
      }
      m.visible = true;
      m.position.set(wx(recent[i].x), wy(recent[i].y - 10), 0.12);
    }
  }

  setGhostTrails(
    latest: readonly GhostPoint[],
    bestClear: readonly GhostPoint[],
    visible: boolean,
  ): void {
    if (this._disposed) return;
    if (!visible || (latest.length < 2 && bestClear.length < 2)) {
      this._ghostTrailGroup.visible = false;
      this._bestGhostGroup.visible = false;
      this._activeGhostSegCount = 0;
      this._activeBestGhostSegCount = 0;
      return;
    }

    // Best-clear golden ribbon
    let bestUsed = 0;
    if (bestClear.length >= 2) {
      this._bestGhostGroup.visible = true;
      const pts = downsampleGhostPoints(bestClear, MAX_BEST_GHOST_SEGS + 1, false);
      for (let i = 0; i < pts.length - 1 && bestUsed < MAX_BEST_GHOST_SEGS; i++) {
        const p0 = pts[i];
        const p1 = pts[i + 1];
        const x0 = wx(p0.x);
        const y0 = wy(p0.y - 10);
        const x1 = wx(p1.x);
        const y1 = wy(p1.y - 10);
        const dx = x1 - x0;
        const dy = y1 - y0;
        const len = Math.hypot(dx, dy);
        if (len < 1e-4) continue;
        let mesh = this._bestGhostSegMeshes[bestUsed];
        if (!mesh) {
          mesh = new THREE.Mesh(this._unitPlaneGeo, this._ghostBestMat);
          mesh.frustumCulled = false;
          mesh.renderOrder = 20;
          this._bestGhostSegMeshes.push(mesh);
          this._bestGhostGroup.add(mesh);
        }
        mesh.visible = true;
        mesh.position.set((x0 + x1) * 0.5, (y0 + y1) * 0.5, 0.105);
        mesh.scale.set(len + 0.018, 0.042, 1);
        mesh.rotation.z = Math.atan2(dy, dx);
        bestUsed++;
      }
    } else {
      this._bestGhostGroup.visible = false;
    }
    for (let i = bestUsed; i < this._bestGhostSegMeshes.length; i++) {
      this._bestGhostSegMeshes[i].visible = false;
    }
    this._activeBestGhostSegCount = bestUsed;

    // Latest run onion-skin trail + jump apex / start / end markers
    let segUsed = 0;
    let dotUsed = 0;
    if (latest.length >= 2) {
      this._ghostTrailGroup.visible = true;
      const pts = downsampleGhostPoints(latest, MAX_GHOST_SEGS + 1, true);
      for (let i = 0; i < pts.length - 1 && segUsed < MAX_GHOST_SEGS; i++) {
        const p0 = pts[i];
        const p1 = pts[i + 1];
        const x0 = wx(p0.x);
        const y0 = wy(p0.y - 10);
        const x1 = wx(p1.x);
        const y1 = wy(p1.y - 10);
        const dx = x1 - x0;
        const dy = y1 - y0;
        const len = Math.hypot(dx, dy);
        if (len < 1e-4) continue;
        const segMat =
          p0.wonder || p1.wonder
            ? this._ghostWonderMat
            : !p0.onGround && !p1.onGround
              ? this._ghostAirMat
              : this._ghostGroundMat;
        let mesh = this._ghostSegMeshes[segUsed];
        if (!mesh) {
          mesh = new THREE.Mesh(this._unitPlaneGeo, segMat);
          mesh.frustumCulled = false;
          mesh.renderOrder = 21;
          this._ghostSegMeshes.push(mesh);
          this._ghostTrailGroup.add(mesh);
        }
        mesh.material = segMat;
        mesh.visible = true;
        mesh.position.set((x0 + x1) * 0.5, (y0 + y1) * 0.5, 0.11);
        mesh.scale.set(len + 0.015, 0.055, 1);
        mesh.rotation.z = Math.atan2(dy, dx);
        segUsed++;
      }

      const placeDot = (p: GhostPoint, scale: number, mat: THREE.MeshBasicMaterial) => {
        if (dotUsed >= MAX_GHOST_DOTS) return;
        let dot = this._ghostDotMeshes[dotUsed];
        if (!dot) {
          dot = new THREE.Mesh(this._dotGeo, mat);
          dot.frustumCulled = false;
          dot.renderOrder = 22;
          this._ghostDotMeshes.push(dot);
          this._ghostTrailGroup.add(dot);
        }
        dot.material = mat;
        dot.visible = true;
        dot.position.set(wx(p.x), wy(p.y - 10), 0.116);
        dot.scale.set(scale, scale, 1);
        dotUsed++;
      };

      placeDot(pts[0], 1.45, this._ghostGroundMat);
      for (let i = 1; i < pts.length - 1 && dotUsed < MAX_GHOST_DOTS - 1; i++) {
        if (!pts[i].onGround && pts[i - 1].vy <= 0 && pts[i + 1].vy > 0) {
          placeDot(pts[i], 1.15, this._ghostApexMat);
        }
      }
      placeDot(pts[pts.length - 1], 1.5, pts[pts.length - 1].wonder ? this._ghostWonderMat : this._ghostAirMat);
    } else {
      this._ghostTrailGroup.visible = false;
    }
    for (let i = segUsed; i < this._ghostSegMeshes.length; i++) {
      this._ghostSegMeshes[i].visible = false;
    }
    for (let i = dotUsed; i < this._ghostDotMeshes.length; i++) {
      this._ghostDotMeshes[i].visible = false;
    }
    this._activeGhostSegCount = segUsed;
  }

  setJumpEnvelopeArcs(arcs: readonly JumpArc3DDescriptor[], visible: boolean): void {
    if (this._disposed) return;
    if (!visible || arcs.length === 0) {
      this._jumpArcGroup.visible = false;
      this._activeJumpArcSegCount = 0;
      for (let i = 0; i < this._jumpArcSegMeshes.length; i++) {
        this._jumpArcSegMeshes[i].visible = false;
      }
      for (let i = 0; i < this._jumpArcDotMeshes.length; i++) {
        this._jumpArcDotMeshes[i].visible = false;
      }
      return;
    }

    this._jumpArcGroup.visible = true;
    let segUsed = 0;
    let dotUsed = 0;

    const placeDot = (pt: { x: number; y: number }, scale: number, mat: THREE.MeshBasicMaterial) => {
      if (dotUsed >= MAX_JUMP_ARC_DOTS) return;
      let dot = this._jumpArcDotMeshes[dotUsed];
      if (!dot) {
        dot = new THREE.Mesh(this._dotGeo, mat);
        dot.frustumCulled = false;
        dot.renderOrder = 23;
        this._jumpArcDotMeshes.push(dot);
        this._jumpArcGroup.add(dot);
      }
      dot.material = mat;
      dot.visible = true;
      dot.position.set(wx(pt.x), wy(pt.y), 0.132);
      dot.scale.set(scale, scale, 1);
      dotUsed++;
    };

    for (let a = 0; a < arcs.length && segUsed < MAX_JUMP_ARC_SEGS; a++) {
      const arc = arcs[a];
      const pts = arc.points;
      if (pts.length < 2) continue;
      const mat =
        arc.kind === 'sprint'
          ? this._jumpSprintMat
          : arc.kind === 'bounce'
            ? this._jumpBounceMat
            : this._jumpWalkMat;
      const isDashed = arc.kind === 'sprint';
      const step = Math.max(1, Math.floor(pts.length / 26));
      let segIdx = 0;
      for (let i = 0; i < pts.length - 1 && segUsed < MAX_JUMP_ARC_SEGS; i += step) {
        const j = Math.min(pts.length - 1, i + step);
        if (isDashed && segIdx % 3 === 2) {
          segIdx++;
          continue;
        }
        segIdx++;
        const x0 = wx(pts[i].x);
        const y0 = wy(pts[i].y);
        const x1 = wx(pts[j].x);
        const y1 = wy(pts[j].y);
        const dx = x1 - x0;
        const dy = y1 - y0;
        const len = Math.hypot(dx, dy);
        if (len < 1e-4) continue;
        let mesh = this._jumpArcSegMeshes[segUsed];
        if (!mesh) {
          mesh = new THREE.Mesh(this._unitPlaneGeo, mat);
          mesh.frustumCulled = false;
          mesh.renderOrder = 22;
          this._jumpArcSegMeshes.push(mesh);
          this._jumpArcGroup.add(mesh);
        }
        mesh.material = mat;
        mesh.visible = true;
        mesh.position.set((x0 + x1) * 0.5, (y0 + y1) * 0.5, 0.128);
        mesh.scale.set(len + 0.015, 0.048, 1);
        mesh.rotation.z = Math.atan2(dy, dx);
        segUsed++;
      }
      placeDot(arc.apex, 1.05, mat);
      placeDot(arc.landing, 1.35, mat);
    }

    for (let i = segUsed; i < this._jumpArcSegMeshes.length; i++) {
      this._jumpArcSegMeshes[i].visible = false;
    }
    for (let i = dotUsed; i < this._jumpArcDotMeshes.length; i++) {
      this._jumpArcDotMeshes[i].visible = false;
    }
    this._activeJumpArcSegCount = segUsed;
  }

  getJumpArcSegCount(): number {
    return this._activeJumpArcSegCount;
  }

  getLastHit(): { x: number; y: number } | null {
    return this._lastHit ? { x: this._lastHit.x, y: this._lastHit.y } : null;
  }

  getStateSnapshot(): {
    hasSelectionBox: boolean;
    handleCount: number;
    hasBrushGhost: boolean;
    ghostSegCount: number;
    bestGhostSegCount: number;
  } {
    return {
      hasSelectionBox: this._selectionRig.group.visible && this._lastSelectionBounds !== null,
      handleCount: this._activeHandleCount,
      hasBrushGhost: this._ghostRig.group.visible,
      ghostSegCount: this._activeGhostSegCount,
      bestGhostSegCount: this._activeBestGhostSegCount,
    };
  }

  collectProtectedResources(geos: Set<THREE.BufferGeometry>, mats: Set<THREE.Material>): void {
    geos.add(this._unitPlaneGeo);
    geos.add(this._ringGeo);
    geos.add(this._dotGeo);
    geos.add(this._backRingGeo);
    geos.add(this._backDotGeo);
    geos.add(this._handleGeo);
    mats.add(this._inkMat);
    mats.add(this._reticleMat);
    mats.add(this._selectionRig.fillMat);
    mats.add(this._selectionRig.borderMat);
    mats.add(this._ghostRig.fillMat);
    mats.add(this._ghostRig.borderMat);
    for (let i = 0; i < this._handleMats.length; i++) {
      mats.add(this._handleMats[i]);
    }
    mats.add(this._deathPinMat);
    mats.add(this._ghostGroundMat);
    mats.add(this._ghostAirMat);
    mats.add(this._ghostWonderMat);
    mats.add(this._ghostBestMat);
    mats.add(this._ghostApexMat);
    mats.add(this._jumpWalkMat);
    mats.add(this._jumpSprintMat);
    mats.add(this._jumpBounceMat);
    for (let i = 0; i < this._signalArcMatPool.length; i++) {
      mats.add(this._signalArcMatPool[i]);
    }
  }

  dispose(): void {
    if (this._disposed) return;
    this._disposed = true;
    this._unitPlaneGeo.dispose();
    this._ringGeo.dispose();
    this._dotGeo.dispose();
    this._backRingGeo.dispose();
    this._backDotGeo.dispose();
    this._handleGeo.dispose();
    this._inkMat.dispose();
    this._reticleMat.dispose();
    this._deathPinMat.dispose();
    this._ghostGroundMat.dispose();
    this._ghostAirMat.dispose();
    this._ghostWonderMat.dispose();
    this._ghostBestMat.dispose();
    this._ghostApexMat.dispose();
    this._jumpWalkMat.dispose();
    this._jumpSprintMat.dispose();
    this._jumpBounceMat.dispose();
    this._selectionRig.fillMat.dispose();
    this._selectionRig.borderMat.dispose();
    this._ghostRig.fillMat.dispose();
    this._ghostRig.borderMat.dispose();
    for (let i = 0; i < this._handleMats.length; i++) {
      this._handleMats[i].dispose();
    }
    for (let i = 0; i < this._signalArcMatPool.length; i++) {
      this._signalArcMatPool[i].dispose();
    }
    if (this.root.parent) {
      this.root.parent.remove(this.root);
    }
  }
}
