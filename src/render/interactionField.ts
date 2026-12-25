/**
 * Persistent 2D World-Interaction Field (`128x64` RGBA8 rolling DataTexture).
 *
 * Channels:
 *  - `R`: horizontal grass/foliage bend X (`128 = neutral`, `0 = -1`, `255 = +1`)
 *  - `G`: depth bend Z (`128 = neutral`, `0 = -1`, `255 = +1`)
 *  - `B`: persistent footprint / snow dent / ash wake / trampled grass (`0..255`, slow decay)
 *  - `A`: expanding concentric water ripple / shockwave crest (`0..255`, fast decay)
 *
 * Scrolls in discrete texel increments so trails stay world-locked with zero smearing.
 */
import * as THREE from 'three';

export const INTERACTION_FIELD_W = 128;
export const INTERACTION_FIELD_H = 64;
export const INTERACTION_SPAN_X = 24.0;
export const INTERACTION_SPAN_Z = 12.0;

const TEXEL_W = INTERACTION_SPAN_X / INTERACTION_FIELD_W;
const TEXEL_H = INTERACTION_SPAN_Z / INTERACTION_FIELD_H;

const BIOME_KIND_MAP: Record<string, number> = {
  sunpetal_meadow: 0.0,
  canopy_glade: 0.0,
  cloudspire_skyway: 0.0,
  frostbite_glacier: 1.0,
  magma_basalt: 2.0,
  starlight_whimsy: 3.0,
  obsidian_keep: 4.0,
};

export interface InteractionSample {
  bendX: number;
  bendZ: number;
  trail: number;
  ripple: number;
}

export class WorldInteractionField {
  readonly texture: THREE.DataTexture;
  /** `(minX, minZ, invSpanX, invSpanZ)` */
  readonly originUniform = new THREE.Vector4(
    -INTERACTION_SPAN_X * 0.5,
    -INTERACTION_SPAN_Z * 0.5,
    1.0 / INTERACTION_SPAN_X,
    1.0 / INTERACTION_SPAN_Z,
  );
  readonly biomeKindUniform = { value: 0.0 };

  private _data: Uint8Array;
  private _minX = -INTERACTION_SPAN_X * 0.5;
  private _minZ = -INTERACTION_SPAN_Z * 0.5;
  private _lastStampTime = -1;
  private _dirty = false;
  private _hasActiveCells = false;
  private _stepFootToggle = 1;
  private _lastFootX = NaN;

  constructor() {
    this._data = new Uint8Array(INTERACTION_FIELD_W * INTERACTION_FIELD_H * 4);
    this._clearBuffer();
    this.texture = new THREE.DataTexture(
      this._data,
      INTERACTION_FIELD_W,
      INTERACTION_FIELD_H,
      THREE.RGBAFormat,
      THREE.UnsignedByteType,
    );
    this.texture.name = 'SmwWorldInteractionField';
    this.texture.minFilter = THREE.LinearFilter;
    this.texture.magFilter = THREE.LinearFilter;
    this.texture.wrapS = THREE.ClampToEdgeWrapping;
    this.texture.wrapT = THREE.ClampToEdgeWrapping;
    this.texture.generateMipmaps = false;
    this.texture.colorSpace = THREE.NoColorSpace;
    this.texture.needsUpdate = true;
  }

  private _clearBuffer(): void {
    for (let i = 0; i < this._data.length; i += 4) {
      this._data[i] = 128;
      this._data[i + 1] = 128;
      this._data[i + 2] = 0;
      this._data[i + 3] = 0;
    }
  }

  setBiome(biomeId: string): void {
    this.biomeKindUniform.value = BIOME_KIND_MAP[biomeId] ?? 0.0;
  }

  private _scrollToCenter(centerX: number, centerZ = 0.0): void {
    const targetMinX = centerX - INTERACTION_SPAN_X * 0.5;
    const targetMinZ = centerZ - INTERACTION_SPAN_Z * 0.5;
    const shiftX = Math.trunc((targetMinX - this._minX) / TEXEL_W);
    const shiftZ = Math.trunc((targetMinZ - this._minZ) / TEXEL_H);
    if (shiftX === 0 && shiftZ === 0) return;

    this._minX += shiftX * TEXEL_W;
    this._minZ += shiftZ * TEXEL_H;
    this.originUniform.set(
      this._minX,
      this._minZ,
      1.0 / INTERACTION_SPAN_X,
      1.0 / INTERACTION_SPAN_Z,
    );

    if (Math.abs(shiftX) >= INTERACTION_FIELD_W || Math.abs(shiftZ) >= INTERACTION_FIELD_H) {
      this._clearBuffer();
      this._hasActiveCells = false;
      this._dirty = true;
      return;
    }

    const rowStride = INTERACTION_FIELD_W * 4;
    const yStart = shiftZ >= 0 ? 0 : INTERACTION_FIELD_H - 1;
    const yEnd = shiftZ >= 0 ? INTERACTION_FIELD_H : -1;
    const yStep = shiftZ >= 0 ? 1 : -1;
    for (let y = yStart; y !== yEnd; y += yStep) {
      const sy = y + shiftZ;
      const xStart = shiftX >= 0 ? 0 : INTERACTION_FIELD_W - 1;
      const xEnd = shiftX >= 0 ? INTERACTION_FIELD_W : -1;
      const xStep = shiftX >= 0 ? 1 : -1;
      for (let x = xStart; x !== xEnd; x += xStep) {
        const sx = x + shiftX;
        const dst = y * rowStride + x * 4;
        if (sx < 0 || sx >= INTERACTION_FIELD_W || sy < 0 || sy >= INTERACTION_FIELD_H) {
          this._data[dst] = 128;
          this._data[dst + 1] = 128;
          this._data[dst + 2] = 0;
          this._data[dst + 3] = 0;
        } else {
          const src = sy * rowStride + sx * 4;
          this._data[dst] = this._data[src];
          this._data[dst + 1] = this._data[src + 1];
          this._data[dst + 2] = this._data[src + 2];
          this._data[dst + 3] = this._data[src + 3];
        }
      }
    }
    this._dirty = true;
  }

  /**
   * Exponentially decay all active cells (persistent footprints linger longer than ripples).
   */
  stepDecay(dt: number): void {
    if (!this._hasActiveCells || !(dt > 0)) return;
    const clampedDt = Math.min(0.25, dt);
    const bendKeep = Math.exp(-clampedDt / 2.4);
    const trailKeep = Math.exp(-clampedDt / 4.2);
    const rippleKeep = Math.exp(-clampedDt / 1.0);
    let anyActive = false;

    for (let i = 0; i < this._data.length; i += 4) {
      const bx = this._data[i] - 128;
      const bz = this._data[i + 1] - 128;
      const tr = this._data[i + 2];
      const rp = this._data[i + 3];
      if (bx === 0 && bz === 0 && tr === 0 && rp === 0) continue;

      const nbx = Math.abs(bx) <= 1 && tr < 6 ? 0 : Math.trunc(bx * bendKeep);
      const nbz = Math.abs(bz) <= 1 && tr < 6 ? 0 : Math.trunc(bz * bendKeep);
      const ntr = tr <= 1 ? 0 : Math.floor(tr * trailKeep);
      const nrp = rp <= 2 ? 0 : Math.floor(rp * rippleKeep);

      this._data[i] = 128 + nbx;
      this._data[i + 1] = 128 + nbz;
      this._data[i + 2] = ntr;
      this._data[i + 3] = nrp;
      if (nbx !== 0 || nbz !== 0 || ntr !== 0 || nrp !== 0) {
        anyActive = true;
      }
    }
    this._hasActiveCells = anyActive;
    this._dirty = true;
  }

  /**
   * Stamp Mango's movement bend, snow/grass/ash footprint trail, and low-water ripple wake.
   */
  stampPlayer(
    wx: number,
    wy: number,
    wz: number,
    speed = 0,
    vx = 0,
    vy = 0,
    dt = 1 / 60,
  ): void {
    if (!Number.isFinite(wx) || !Number.isFinite(wz)) return;
    this._scrollToCenter(wx, 0.0);
    if (dt > 0) this.stepDecay(dt);

    // Stamp trail/bend when near ground, terrace, or water surface
    if (wy <= 2.4 && Math.abs(wz) <= INTERACTION_SPAN_Z * 0.48) {
      const moved = Number.isNaN(this._lastFootX) || Math.abs(wx - this._lastFootX) >= 0.24;
      const footZ = wz + (moved ? this._stepFootToggle * 0.08 : 0);
      if (moved) {
        this._stepFootToggle = -this._stepFootToggle;
        this._lastFootX = wx;
      }

      const radius = 0.72 + Math.min(0.45, speed * 0.22);
      const radiusSq = radius * radius;
      const gxCenter = (wx - this._minX) / TEXEL_W;
      const gzCenter = (footZ - this._minZ) / TEXEL_H;
      const radCellsX = Math.ceil(radius / TEXEL_W);
      const radCellsZ = Math.ceil(radius / TEXEL_H);

      const x0 = Math.max(0, Math.floor(gxCenter - radCellsX));
      const x1 = Math.min(INTERACTION_FIELD_W - 1, Math.ceil(gxCenter + radCellsX));
      const z0 = Math.max(0, Math.floor(gzCenter - radCellsZ));
      const z1 = Math.min(INTERACTION_FIELD_H - 1, Math.ceil(gzCenter + radCellsZ));

      const velPushX = Math.max(-0.65, Math.min(0.65, vx * 0.24));
      const rippleBoost = wy <= 1.25 ? Math.min(1.0, 0.28 + speed * 0.42 + Math.abs(vy) * 0.14) : 0.0;

      for (let z = z0; z <= z1; z++) {
        const dz = (z + 0.5) * TEXEL_H + this._minZ - footZ;
        for (let x = x0; x <= x1; x++) {
          const dx = (x + 0.5) * TEXEL_W + this._minX - wx;
          const d2 = dx * dx + dz * dz;
          if (d2 >= radiusSq) continue;
          const d = Math.sqrt(d2);
          const falloff = 1.0 - d / radius;
          const soft = falloff * falloff;
          const invD = d > 1e-4 ? 1.0 / d : 0.0;
          const idx = (z * INTERACTION_FIELD_W + x) * 4;

          const pushX = Math.max(-1, Math.min(1, dx * invD * 0.72 + velPushX)) * soft;
          const pushZ = Math.max(-1, Math.min(1, dz * invD * 0.72)) * soft;
          const curBx = (this._data[idx] - 128) / 127;
          const curBz = (this._data[idx + 1] - 128) / 127;
          this._data[idx] = Math.max(0, Math.min(255, Math.round(128 + Math.max(-1, Math.min(1, curBx * 0.72 + pushX)) * 127)));
          this._data[idx + 1] = Math.max(0, Math.min(255, Math.round(128 + Math.max(-1, Math.min(1, curBz * 0.72 + pushZ)) * 127)));

          // Crisp footprint / trampled grass / ash dent core
          const stampTrail = Math.min(255, Math.round(soft * (moved ? 235 : 190)));
          if (stampTrail > this._data[idx + 2]) this._data[idx + 2] = stampTrail;

          if (rippleBoost > 0.01) {
            const stampRipple = Math.min(255, Math.round(soft * rippleBoost * 220));
            if (stampRipple > this._data[idx + 3]) this._data[idx + 3] = stampRipple;
          }
          this._hasActiveCells = true;
        }
      }
      this._dirty = true;
    }

    if (this._dirty) {
      this._dirty = false;
      this.texture.needsUpdate = true;
    }
    this._lastStampTime += Math.max(0, dt);
  }

  /**
   * Stamp a radial outward wave & flattened ring (ground-pound, heavy landing, splash).
   * Pass `recenter = false` for distant events (e.g. leaping fish) so Mango's window stays put.
   */
  stampImpulse(wx: number, wz = 0.0, radius = 2.6, strength = 1.0, recenter = true): void {
    if (!Number.isFinite(wx) || !Number.isFinite(wz) || !(radius > 0.1)) return;
    if (recenter) {
      this._scrollToCenter(wx, 0.0);
    } else if (
      wx + radius < this._minX ||
      wx - radius > this._minX + INTERACTION_SPAN_X ||
      wz + radius < this._minZ ||
      wz - radius > this._minZ + INTERACTION_SPAN_Z
    ) {
      return;
    }
    const s = Math.max(0.05, Math.min(1.5, strength));
    const gxCenter = (wx - this._minX) / TEXEL_W;
    const gzCenter = (wz - this._minZ) / TEXEL_H;
    const x0 = Math.max(0, Math.floor(gxCenter - radius / TEXEL_W));
    const x1 = Math.min(INTERACTION_FIELD_W - 1, Math.ceil(gxCenter + radius / TEXEL_W));
    const z0 = Math.max(0, Math.floor(gzCenter - radius / TEXEL_H));
    const z1 = Math.min(INTERACTION_FIELD_H - 1, Math.ceil(gzCenter + radius / TEXEL_H));
    let touched = false;

    for (let z = z0; z <= z1; z++) {
      const dz = (z + 0.5) * TEXEL_H + this._minZ - wz;
      for (let x = x0; x <= x1; x++) {
        const dx = (x + 0.5) * TEXEL_W + this._minX - wx;
        const d = Math.hypot(dx, dz);
        if (d >= radius) continue;
        const norm = 1.0 - d / radius;
        const ring = Math.exp(-((d - radius * 0.45) * (d - radius * 0.45)) * 1.4);
        const invD = d > 1e-4 ? 1.0 / d : 0.0;
        const idx = (z * INTERACTION_FIELD_W + x) * 4;
        const pushX = dx * invD * norm * s;
        const pushZ = dz * invD * norm * s;
        this._data[idx] = Math.max(0, Math.min(255, Math.round(128 + Math.max(-1, Math.min(1, pushX)) * 127)));
        this._data[idx + 1] = Math.max(0, Math.min(255, Math.round(128 + Math.max(-1, Math.min(1, pushZ)) * 127)));
        const tr = Math.min(255, Math.round((norm * 0.65 + ring * 0.55) * s * 255));
        if (tr > this._data[idx + 2]) this._data[idx + 2] = tr;
        const rp = Math.min(255, Math.round(ring * s * 255));
        if (rp > this._data[idx + 3]) this._data[idx + 3] = rp;
        this._hasActiveCells = true;
        touched = true;
      }
    }
    if (touched) {
      this._dirty = false;
      this.texture.needsUpdate = true;
    }
  }

  /** Sample world-space interaction cell (primarily for deterministic unit testing). */
  sampleAtWorld(wx: number, wz: number): InteractionSample {
    const gx = Math.floor((wx - this._minX) / TEXEL_W);
    const gz = Math.floor((wz - this._minZ) / TEXEL_H);
    if (gx < 0 || gx >= INTERACTION_FIELD_W || gz < 0 || gz >= INTERACTION_FIELD_H) {
      return { bendX: 0, bendZ: 0, trail: 0, ripple: 0 };
    }
    const idx = (gz * INTERACTION_FIELD_W + gx) * 4;
    return {
      bendX: (this._data[idx] - 128) / 127,
      bendZ: (this._data[idx + 1] - 128) / 127,
      trail: this._data[idx + 2] / 255,
      ripple: this._data[idx + 3] / 255,
    };
  }

  getWindowMinX(): number {
    return this._minX;
  }

  reset(): void {
    this._minX = -INTERACTION_SPAN_X * 0.5;
    this._minZ = -INTERACTION_SPAN_Z * 0.5;
    this._lastFootX = NaN;
    this._hasActiveCells = false;
    this._dirty = false;
    this._clearBuffer();
    this.originUniform.set(
      this._minX,
      this._minZ,
      1.0 / INTERACTION_SPAN_X,
      1.0 / INTERACTION_SPAN_Z,
    );
    this.texture.needsUpdate = true;
  }

  dispose(): void {
    this.reset();
    this.texture.dispose();
  }
}

export const sharedInteractionField = new WorldInteractionField();
