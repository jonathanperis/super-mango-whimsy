/**
 * Direct 3D Raycast Helpers & Persistent Gizmo Manager for StudioViewport3D.
 * Zero extra WebGLPrograms — shares a single MeshBasicMaterial for editing reticles.
 */
import * as THREE from 'three';
import { FLOOR_Y, GAME_H, GAME_W, TILE_SIZE, wx, wy } from '../level/coordinates';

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

/**
 * Owns persistent 3D Direct Edit reticles & future gizmo meshes inside the diorama scene.
 * Attach `root` before capturing persistent scene roots so level rebuilds never dispose it.
 */
export class Viewport3DGizmoManager {
  readonly root: THREE.Group;
  private readonly _ringGeo: THREE.BufferGeometry;
  private readonly _dotGeo: THREE.BufferGeometry;
  private readonly _mat: THREE.MeshBasicMaterial;
  private _lastHit: DirectEditHit | null = null;
  private _disposed = false;

  constructor(scene: THREE.Scene) {
    this.root = new THREE.Group();
    this.root.name = 'studio-direct-edit-gizmos';
    this.root.visible = false;
    this.root.renderOrder = 20;

    this._ringGeo = new THREE.RingGeometry(0.32, 0.44, 24);
    this._dotGeo = new THREE.CircleGeometry(0.08, 12);
    this._mat = new THREE.MeshBasicMaterial({
      color: 0xffd166,
      transparent: true,
      opacity: 0.92,
      side: THREE.DoubleSide,
      depthWrite: false,
      depthTest: false,
    });

    const ringMesh = new THREE.Mesh(this._ringGeo, this._mat);
    const dotMesh = new THREE.Mesh(this._dotGeo, this._mat);
    ringMesh.frustumCulled = false;
    dotMesh.frustumCulled = false;
    this.root.add(ringMesh, dotMesh);
    scene.add(this.root);
  }

  setReticle(hit: DirectEditHit, entityHit = false): void {
    this._lastHit = hit;
    if (this._disposed) return;
    this.root.visible = true;
    this.root.position.set(hit.x3, hit.y3, 0.08);
    this._mat.color.setHex(entityHit ? 0x34d399 : 0xffd166);
  }

  hideReticle(): void {
    this._lastHit = null;
    if (this._disposed) return;
    this.root.visible = false;
  }

  getLastHit(): { x: number; y: number } | null {
    return this._lastHit ? { x: this._lastHit.x, y: this._lastHit.y } : null;
  }

  collectProtectedResources(geos: Set<THREE.BufferGeometry>, mats: Set<THREE.Material>): void {
    geos.add(this._ringGeo);
    geos.add(this._dotGeo);
    mats.add(this._mat);
  }

  dispose(): void {
    if (this._disposed) return;
    this._disposed = true;
    this._ringGeo.dispose();
    this._dotGeo.dispose();
    this._mat.dispose();
    if (this.root.parent) {
      this.root.parent.remove(this.root);
    }
  }
}
