/**
 * Zero-overhead Live Physics & Frame-Step Debug Overlay (F3) for Playtest Mode.
 * Renders colliders, entity hurtboxes, Mango's hitbox + velocity vector, and
 * frame telemetry onto a transparent 2D <canvas> projected from the active
 * Three.js camera (0 new WebGLPrograms!).
 */
import * as THREE from 'three';
import { GAME_H, TILE_SIZE, wx, wy } from '../level/coordinates';

export interface DebugColliderBox {
  x: number;
  y: number;
  w: number;
  h: number;
  kind: 'solid' | 'platform';
}

export interface DebugHurtbox {
  x: number;
  y: number;
  w: number;
  h: number;
  label: string;
}

export interface PhysicsDebugFrameSnapshot {
  colliders: DebugColliderBox[];
  hurtboxes: DebugHurtbox[];
  playerBox: { x: number; y: number; w: number; h: number };
  vx: number;
  vy: number;
  onGround: boolean;
  coyoteTimer: number;
  jumpBufferTimer: number;
  timeScale: 1 | 0.5 | 0.25;
  framePaused: boolean;
  stepCount: number;
}

const _pA = new THREE.Vector3();
const _pB = new THREE.Vector3();

function projectRect(
  cam: THREE.Camera,
  cssW: number,
  cssH: number,
  xPx: number,
  yPx: number,
  wPx: number,
  hPx: number,
): { left: number; top: number; w: number; h: number } | null {
  _pA.set(wx(xPx), wy(yPx), 0).project(cam);
  _pB.set(wx(xPx + wPx), wy(yPx + hPx), 0).project(cam);
  if (
    !Number.isFinite(_pA.x) ||
    !Number.isFinite(_pA.y) ||
    !Number.isFinite(_pB.x) ||
    !Number.isFinite(_pB.y)
  ) {
    return null;
  }
  const x0 = (_pA.x * 0.5 + 0.5) * cssW;
  const y0 = (-_pA.y * 0.5 + 0.5) * cssH;
  const x1 = (_pB.x * 0.5 + 0.5) * cssW;
  const y1 = (-_pB.y * 0.5 + 0.5) * cssH;
  const left = Math.min(x0, x1);
  const top = Math.min(y0, y1);
  const w = Math.abs(x1 - x0);
  const h = Math.abs(y1 - y0);
  if (left + w < -20 || left > cssW + 20 || top + h < -20 || top > cssH + 20) return null;
  return { left, top, w, h };
}

export class PhysicsDebugOverlay {
  readonly canvas: HTMLCanvasElement;
  private readonly _ctx: CanvasRenderingContext2D | null;
  private _cssW = 0;
  private _cssH = 0;
  private _resizeObserver: ResizeObserver | null = null;
  private _enabled = false;

  constructor(host: HTMLElement) {
    this.canvas = document.createElement('canvas');
    this.canvas.className = 'smw-physics-debug-canvas hidden';
    this.canvas.setAttribute('data-testid', 'physics-debug-canvas');
    this.canvas.setAttribute('aria-hidden', 'true');
    this._ctx = this.canvas.getContext('2d');
    host.appendChild(this.canvas);
  }

  setEnabled(enabled: boolean): void {
    this._enabled = Boolean(enabled);
    this.canvas.classList.toggle('hidden', !this._enabled);
    if (!this._enabled) this.clear();
  }

  isEnabled(): boolean {
    return this._enabled;
  }

  clear(): void {
    const ctx = this._ctx;
    if (!ctx) return;
    ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
  }

  private _syncCachedSize(): void {
    this._cssW = Math.max(1, this.canvas.clientWidth || this.canvas.parentElement?.clientWidth || 640);
    this._cssH = Math.max(1, this.canvas.clientHeight || this.canvas.parentElement?.clientHeight || 360);
  }

  render(camera: THREE.Camera, snap: PhysicsDebugFrameSnapshot): void {
    if (!this._enabled) return;
    const ctx = this._ctx;
    if (!ctx) return;
    if (this._cssW <= 0 || this._cssH <= 0) {
      this._syncCachedSize();
      if (!this._resizeObserver && typeof ResizeObserver === 'function') {
        this._resizeObserver = new ResizeObserver(() => this._syncCachedSize());
        this._resizeObserver.observe(this.canvas);
      }
    }
    const cssW = this._cssW;
    const cssH = this._cssH;
    const dpr = typeof window !== 'undefined' ? Math.min(2, window.devicePixelRatio || 1) : 1;
    const targetW = Math.round(cssW * dpr);
    const targetH = Math.round(cssH * dpr);
    if (this.canvas.width !== targetW || this.canvas.height !== targetH) {
      this.canvas.width = targetW;
      this.canvas.height = targetH;
    }

    ctx.save();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, cssW, cssH);
    camera.updateMatrixWorld();

    // 1. Solid & Kinematic Platform Colliders
    for (const c of snap.colliders) {
      const r = projectRect(camera, cssW, cssH, c.x, c.y, c.w, c.h);
      if (!r) continue;
      if (c.kind === 'solid') {
        ctx.fillStyle = 'rgba(52, 211, 153, 0.14)';
        ctx.strokeStyle = 'rgba(52, 211, 153, 0.9)';
      } else {
        ctx.fillStyle = 'rgba(56, 189, 248, 0.18)';
        ctx.strokeStyle = 'rgba(56, 189, 248, 0.95)';
      }
      ctx.lineWidth = 1.4;
      ctx.fillRect(r.left, r.top, r.w, r.h);
      ctx.strokeRect(r.left, r.top, r.w, r.h);
    }

    // 2. Entity Hurtboxes
    for (const h of snap.hurtboxes) {
      const r = projectRect(camera, cssW, cssH, h.x, h.y, h.w, h.h);
      if (!r) continue;
      ctx.fillStyle = 'rgba(251, 113, 133, 0.2)';
      ctx.strokeStyle = 'rgba(251, 113, 133, 0.95)';
      ctx.lineWidth = 1.5;
      ctx.fillRect(r.left, r.top, r.w, r.h);
      ctx.strokeRect(r.left, r.top, r.w, r.h);
    }

    // 3. Mango Hitbox & Velocity Vector
    const pb = snap.playerBox;
    const pr = projectRect(camera, cssW, cssH, pb.x, pb.y, pb.w, pb.h);
    if (pr) {
      ctx.fillStyle = 'rgba(250, 204, 21, 0.2)';
      ctx.strokeStyle = '#facc15';
      ctx.lineWidth = 2;
      ctx.fillRect(pr.left, pr.top, pr.w, pr.h);
      ctx.strokeRect(pr.left, pr.top, pr.w, pr.h);

      const cx = pr.left + pr.w * 0.5;
      const cy = pr.top + pr.h * 0.5;
      const vxPx = (snap.vx / TILE_SIZE) * 14;
      const vyPx = (snap.vy / TILE_SIZE) * 14;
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

    // 4. Compact Telemetry Chip
    const coyoteMs = Math.round(snap.coyoteTimer * 1000);
    const bufMs = Math.round(snap.jumpBufferTimer * 1000);
    const lines = [
      `VX ${Math.round(snap.vx)}  VY ${Math.round(snap.vy)}  ${snap.onGround ? 'GROUND' : 'AIR'}`,
      `COYOTE ${coyoteMs}ms  BUF ${bufMs}ms  ${snap.timeScale}x`,
      snap.framePaused ? `PAUSED · STEP #${snap.stepCount} (.)` : `LIVE · COL ${snap.colliders.length}  HURT ${snap.hurtboxes.length}`,
    ];
    const chipX = 12;
    const chipW = 248;
    const chipH = 54;
    const chipY = Math.max(12, cssH - chipH - 12);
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
    void GAME_H;
  }

  dispose(): void {
    this._resizeObserver?.disconnect();
    this._resizeObserver = null;
    this.canvas.remove();
  }
}
