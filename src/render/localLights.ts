/**
 * Clustered DataTexture Multi-Lighting for Super Mango Whimsy.
 *
 * Packs up to `128` active local point lights (torches, braziers, lava vents,
 * obsidian/glacier/opal crystals, star lanterns, Wonder Flower/Seed, Goal Star)
 * into a compact `128x2` RGBA Float `DataTexture` plus a `64x4` spatial X-band
 * cluster index table (`16` lights per bin, `-1.0` sentinel padding), and promotes
 * the top `4` nearest hero lights for directional accent highlights on `cinematic`.
 *
 * Zero extra `WebGLPrograms` and zero per-frame allocations inside `update()`.
 */
import * as THREE from 'three';

export const MAX_LOCAL_LIGHTS = 128;
export const LIGHT_CLUSTER_BINS = 64;
export const MAX_LIGHTS_PER_BIN = 16; // 4 rows x RGBA = 16 indices per X-bin
export const HERO_LIGHT_SLOTS = 4;

export interface LocalLightDescriptor {
  x: number;
  y: number;
  z: number;
  radius: number;
  color: THREE.ColorRepresentation;
  intensity: number;
  flickerAmp?: number;
  flickerFreq?: number;
  phase?: number;
  priority?: number;
  heroShadow?: boolean;
}

interface InternalLight {
  x: number;
  y: number;
  z: number;
  radius: number;
  r: number;
  g: number;
  b: number;
  baseIntensity: number;
  flickerAmp: number;
  flickerFreq: number;
  phase: number;
  priority: number;
  heroShadow: boolean;
}

export class LocalLightManager {
  readonly lightDataTex: THREE.DataTexture;
  readonly clusterIndexTex: THREE.DataTexture;
  /** `(minX, spanX, invBinWidth, activeCount)` */
  readonly boundsUniform = new THREE.Vector4(0, 1, 1, 0);
  readonly heroPosRadius: THREE.Vector4[];
  readonly heroColorIntensity: THREE.Vector4[];

  private _lightData: Float32Array;
  private _clusterData: Float32Array;
  private _lights: InternalLight[] = [];
  private _binCounts = new Uint8Array(LIGHT_CLUSTER_BINS);
  private _hasFlicker = false;
  private _tmpColor = new THREE.Color();
  private _heroTopIdx = new Int16Array(HERO_LIGHT_SLOTS);
  private _heroTopScore = new Float32Array(HERO_LIGHT_SLOTS);
  private _lastHeroFocusX = NaN;
  private _activeHeroCount = 0;

  constructor() {
    this._lightData = new Float32Array(MAX_LOCAL_LIGHTS * 2 * 4);
    this._clusterData = new Float32Array(LIGHT_CLUSTER_BINS * 4 * 4);
    this._clusterData.fill(-1.0);

    this.lightDataTex = new THREE.DataTexture(
      this._lightData,
      MAX_LOCAL_LIGHTS,
      2,
      THREE.RGBAFormat,
      THREE.FloatType,
    );
    this.lightDataTex.name = 'SmwLocalLightData';
    this.lightDataTex.minFilter = THREE.NearestFilter;
    this.lightDataTex.magFilter = THREE.NearestFilter;
    this.lightDataTex.wrapS = THREE.ClampToEdgeWrapping;
    this.lightDataTex.wrapT = THREE.ClampToEdgeWrapping;
    this.lightDataTex.generateMipmaps = false;
    this.lightDataTex.colorSpace = THREE.NoColorSpace;
    this.lightDataTex.needsUpdate = true;

    this.clusterIndexTex = new THREE.DataTexture(
      this._clusterData,
      LIGHT_CLUSTER_BINS,
      4,
      THREE.RGBAFormat,
      THREE.FloatType,
    );
    this.clusterIndexTex.name = 'SmwLocalLightClusters';
    this.clusterIndexTex.minFilter = THREE.NearestFilter;
    this.clusterIndexTex.magFilter = THREE.NearestFilter;
    this.clusterIndexTex.wrapS = THREE.ClampToEdgeWrapping;
    this.clusterIndexTex.wrapT = THREE.ClampToEdgeWrapping;
    this.clusterIndexTex.generateMipmaps = false;
    this.clusterIndexTex.colorSpace = THREE.NoColorSpace;
    this.clusterIndexTex.needsUpdate = true;

    this.heroPosRadius = Array.from({ length: HERO_LIGHT_SLOTS }, () => new THREE.Vector4(0, -999, 0, 0));
    this.heroColorIntensity = Array.from({ length: HERO_LIGHT_SLOTS }, () => new THREE.Vector4(0, 0, 0, 0));
  }

  /**
   * Populate the light buffer and rebuild the 64-bin spatial X-band cluster table.
   * Overflow beyond `128` lights drops lowest priority/intensity entries deterministically.
   */
  setLights(lights: readonly LocalLightDescriptor[], minX = -2.0, maxX = 48.0): number {
    this._lights.length = 0;
    this._hasFlicker = false;
    this._lastHeroFocusX = NaN;
    this._lightData.fill(0);
    this._clusterData.fill(-1.0);
    this._binCounts.fill(0);

    const parsed: InternalLight[] = [];
    for (let i = 0; i < lights.length; i++) {
      const l = lights[i];
      if (!l || !Number.isFinite(l.x) || !Number.isFinite(l.y) || !Number.isFinite(l.z)) continue;
      const radius = Number(l.radius);
      const intensity = Number(l.intensity);
      if (!(radius > 0.05) || !(intensity > 0.001)) continue;
      this._tmpColor.set(l.color);
      parsed.push({
        x: l.x,
        y: l.y,
        z: l.z,
        radius,
        r: this._tmpColor.r,
        g: this._tmpColor.g,
        b: this._tmpColor.b,
        baseIntensity: intensity,
        flickerAmp: Math.max(0, Math.min(0.65, Number(l.flickerAmp ?? 0))),
        flickerFreq: Math.max(0, Number(l.flickerFreq ?? 4.2)),
        phase: Number(l.phase ?? i * 1.73),
        priority: Number(l.priority ?? (l.heroShadow ? 10 : 1)),
        heroShadow: Boolean(l.heroShadow),
      });
    }

    if (parsed.length > MAX_LOCAL_LIGHTS) {
      parsed.sort(
        (a, b) =>
          b.priority - a.priority ||
          b.baseIntensity * b.radius - a.baseIntensity * a.radius,
      );
      parsed.length = MAX_LOCAL_LIGHTS;
    }

    const safeMinX = Number.isFinite(minX) ? minX : -2.0;
    const safeMaxX = Number.isFinite(maxX) && maxX > safeMinX + 1.0 ? maxX : safeMinX + 40.0;
    const spanX = safeMaxX - safeMinX;
    const binW = spanX / LIGHT_CLUSTER_BINS;
    const invBinW = 1.0 / binW;

    for (let i = 0; i < parsed.length; i++) {
      const l = parsed[i];
      this._lights.push(l);
      if (l.flickerAmp > 0.001) this._hasFlicker = true;
      const row0 = i * 4;
      this._lightData[row0] = l.x;
      this._lightData[row0 + 1] = l.y;
      this._lightData[row0 + 2] = l.z;
      this._lightData[row0 + 3] = l.radius;
      const row1 = (MAX_LOCAL_LIGHTS + i) * 4;
      this._lightData[row1] = l.r;
      this._lightData[row1 + 1] = l.g;
      this._lightData[row1 + 2] = l.b;
      this._lightData[row1 + 3] = l.baseIntensity;
    }

    // Build per-bin sorted index lists (highest priority/energy first inside overflowing bins)
    const binLists: number[][] = Array.from({ length: LIGHT_CLUSTER_BINS }, () => []);
    for (let i = 0; i < this._lights.length; i++) {
      const l = this._lights[i];
      const b0 = Math.max(0, Math.min(LIGHT_CLUSTER_BINS - 1, Math.floor((l.x - l.radius - safeMinX) * invBinW)));
      const b1 = Math.max(0, Math.min(LIGHT_CLUSTER_BINS - 1, Math.floor((l.x + l.radius - safeMinX) * invBinW)));
      for (let b = b0; b <= b1; b++) {
        binLists[b].push(i);
      }
    }

    for (let b = 0; b < LIGHT_CLUSTER_BINS; b++) {
      const list = binLists[b];
      if (list.length > MAX_LIGHTS_PER_BIN) {
        list.sort((ia, ib) => {
          const la = this._lights[ia];
          const lb = this._lights[ib];
          return (
            lb.priority - la.priority ||
            lb.baseIntensity * lb.radius - la.baseIntensity * la.radius
          );
        });
        list.length = MAX_LIGHTS_PER_BIN;
      }
      this._binCounts[b] = list.length;
      for (let slot = 0; slot < list.length; slot++) {
        const row = slot >> 2;
        const ch = slot & 3;
        const texelIdx = (row * LIGHT_CLUSTER_BINS + b) * 4 + ch;
        this._clusterData[texelIdx] = list[slot];
      }
    }

    this.boundsUniform.set(safeMinX, spanX, invBinW, this._lights.length);
    this.lightDataTex.needsUpdate = true;
    this.clusterIndexTex.needsUpdate = true;
    this._refreshHeroLights(0, safeMinX + spanX * 0.5);
    return this._lights.length;
  }

  private _refreshHeroLights(timeSec: number, focusX: number): void {
    let found = 0;
    for (let s = 0; s < HERO_LIGHT_SLOTS; s++) {
      this._heroTopIdx[s] = -1;
      this._heroTopScore[s] = Infinity;
    }
    for (let i = 0; i < this._lights.length; i++) {
      const l = this._lights[i];
      if (!l.heroShadow) continue;
      const dist = Math.abs(l.x - focusX);
      if (dist > 14.0 + l.radius) continue;
      const score = dist - l.priority * 0.85;
      // Zero-alloc top-K insertion into fixed-size scratch arrays
      let pos = Math.min(found, HERO_LIGHT_SLOTS);
      if (pos === HERO_LIGHT_SLOTS && score >= this._heroTopScore[HERO_LIGHT_SLOTS - 1]) continue;
      while (pos > 0 && score < this._heroTopScore[pos - 1]) {
        if (pos < HERO_LIGHT_SLOTS) {
          this._heroTopIdx[pos] = this._heroTopIdx[pos - 1];
          this._heroTopScore[pos] = this._heroTopScore[pos - 1];
        }
        pos--;
      }
      if (pos < HERO_LIGHT_SLOTS) {
        this._heroTopIdx[pos] = i;
        this._heroTopScore[pos] = score;
        if (found < HERO_LIGHT_SLOTS) found++;
      }
    }
    this._activeHeroCount = found;
    for (let s = 0; s < HERO_LIGHT_SLOTS; s++) {
      if (s < this._activeHeroCount) {
        const l = this._lights[this._heroTopIdx[s]];
        const flick = l.flickerAmp > 0.001
          ? 1.0 + l.flickerAmp * (
              Math.sin(timeSec * l.flickerFreq + l.phase) * 0.68 +
              Math.sin(timeSec * (l.flickerFreq * 2.13) + l.phase * 1.7) * 0.32
            )
          : 1.0;
        this.heroPosRadius[s].set(l.x, l.y, l.z, l.radius);
        this.heroColorIntensity[s].set(l.r, l.g, l.b, l.baseIntensity * flick);
      } else {
        this.heroPosRadius[s].set(0, -999, 0, 0);
        this.heroColorIntensity[s].set(0, 0, 0, 0);
      }
    }
    this._lastHeroFocusX = focusX;
  }

  /**
   * Animate torch/lantern flicker in-place and update the nearest hero light slots.
   */
  update(timeSec: number, focusX = 0): void {
    const count = this._lights.length;
    if (count === 0) return;

    if (this._hasFlicker) {
      for (let i = 0; i < count; i++) {
        const l = this._lights[i];
        if (l.flickerAmp <= 0.001) continue;
        const flick = 1.0 + l.flickerAmp * (
          Math.sin(timeSec * l.flickerFreq + l.phase) * 0.68 +
          Math.sin(timeSec * (l.flickerFreq * 2.13) + l.phase * 1.7) * 0.32
        );
        this._lightData[(MAX_LOCAL_LIGHTS + i) * 4 + 3] = l.baseIntensity * flick;
      }
      this.lightDataTex.needsUpdate = true;
    }

    if (this._hasFlicker || Number.isNaN(this._lastHeroFocusX) || Math.abs(focusX - this._lastHeroFocusX) > 0.35) {
      this._refreshHeroLights(timeSec, focusX);
    }
  }

  /** Clear all active lights without disposing the shared DataTextures. */
  reset(): void {
    this._lights.length = 0;
    this._hasFlicker = false;
    this._activeHeroCount = 0;
    this._lastHeroFocusX = NaN;
    this._lightData.fill(0);
    this._clusterData.fill(-1.0);
    this._binCounts.fill(0);
    this.boundsUniform.set(0, 1, 1, 0);
    for (let s = 0; s < HERO_LIGHT_SLOTS; s++) {
      this.heroPosRadius[s].set(0, -999, 0, 0);
      this.heroColorIntensity[s].set(0, 0, 0, 0);
    }
    this.lightDataTex.needsUpdate = true;
    this.clusterIndexTex.needsUpdate = true;
  }

  getActiveCount(): number {
    return this._lights.length;
  }

  getActiveHeroLights(): number {
    return this._activeHeroCount;
  }

  getClusterBinCount(binIndex: number): number {
    if (binIndex < 0 || binIndex >= LIGHT_CLUSTER_BINS) return 0;
    return this._binCounts[binIndex];
  }

  getClusterBinIndices(binIndex: number): number[] {
    if (binIndex < 0 || binIndex >= LIGHT_CLUSTER_BINS) return [];
    const out: number[] = [];
    const count = this._binCounts[binIndex];
    for (let slot = 0; slot < count; slot++) {
      const row = slot >> 2;
      const ch = slot & 3;
      const v = this._clusterData[(row * LIGHT_CLUSTER_BINS + binIndex) * 4 + ch];
      if (v >= 0) out.push(v);
    }
    return out;
  }

  dispose(): void {
    this.reset();
    this.lightDataTex.dispose();
    this.clusterIndexTex.dispose();
  }
}

export const sharedLocalLightManager = new LocalLightManager();

export function resetSharedLocalLights(): void {
  sharedLocalLightManager.reset();
}
