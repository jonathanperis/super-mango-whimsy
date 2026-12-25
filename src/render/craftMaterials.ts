/**
 * Shared Procedural Craft Micro-Maps & Material Archetypes for Super Mango Whimsy.
 *
 * Supplies deterministic, seamless periodic `128x128` DataTexture fallbacks for:
 *  - Hand-sculpted polymer clay thumbprint / kiln tooth micro-normals
 *  - Hand-felted wool / velvet cross-fiber micro-normals
 *  - Organic leaf-venation & cellular subsurface thickness mask
 *  - Neutral `1x1` height fallback when no dedicated Steam HD KTX2 height map is bound
 *
 * When Steam HD mode loads the 1K UASTC KTX2 craft micro-maps from `desktop/assets-hd/`,
 * `setSteamCraftMaps()` swaps the live shared uniforms with zero extra WebGLPrograms.
 */
import * as THREE from 'three';

export type CraftMaterialArchetype =
  | 'clay'
  | 'terracotta_pom'
  | 'stone_pom'
  | 'wood_pom'
  | 'felt_velvet'
  | 'glacier_ice'
  | 'crystal_glass'
  | 'glazed_ceramic'
  | 'foliage_sss'
  | 'mushroom_sss'
  | 'mango_hero';

export interface SteamCraftMapsBundle {
  clayDetailNormal?: THREE.Texture | null;
  feltDetailNormal?: THREE.Texture | null;
  thicknessSss?: THREE.Texture | null;
}

type CraftUniformListener = (maps: {
  clayDetailNormal: THREE.Texture;
  feltDetailNormal: THREE.Texture;
  thicknessSss: THREE.Texture;
}) => void;

const _CRAFT_SIZE = 128;

let _clayDetailNormalTex: THREE.DataTexture | null = null;
let _feltDetailNormalTex: THREE.DataTexture | null = null;
let _thicknessSssTex: THREE.DataTexture | null = null;
let _neutralHeightTex: THREE.DataTexture | null = null;

let _activeClayOverride: THREE.Texture | null = null;
let _activeFeltOverride: THREE.Texture | null = null;
let _activeThicknessOverride: THREE.Texture | null = null;

const _listeners = new Set<CraftUniformListener>();

function _hashPeriodic(ix: number, iy: number, period: number, seed: number): number {
  const x = ((ix % period) + period) % period;
  const y = ((iy % period) + period) % period;
  let h = (Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(seed, 2147483647)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

function _valueNoisePeriodic(u: number, v: number, freq: number, seed: number): number {
  const gx = u * freq;
  const gy = v * freq;
  const x0 = Math.floor(gx);
  const y0 = Math.floor(gy);
  const fx = gx - x0;
  const fy = gy - y0;
  const sx = fx * fx * (3 - 2 * fx);
  const sy = fy * fy * (3 - 2 * fy);
  const a = _hashPeriodic(x0, y0, freq, seed);
  const b = _hashPeriodic(x0 + 1, y0, freq, seed);
  const c = _hashPeriodic(x0, y0 + 1, freq, seed);
  const d = _hashPeriodic(x0 + 1, y0 + 1, freq, seed);
  return (a * (1 - sx) + b * sx) * (1 - sy) + (c * (1 - sx) + d * sx) * sy;
}

function _makeNormalTextureFromHeight(
  height: Float32Array,
  size: number,
  strength: number,
  name: string,
): THREE.DataTexture {
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    const ym = (y - 1 + size) % size;
    const yp = (y + 1) % size;
    for (let x = 0; x < size; x++) {
      const xm = (x - 1 + size) % size;
      const xp = (x + 1) % size;
      const dx = (height[y * size + xp] - height[y * size + xm]) * 0.5 * strength;
      const dy = (height[yp * size + x] - height[ym * size + x]) * 0.5 * strength;
      let nx = -dx;
      let ny = dy; // OpenGL +Y tangent normal
      let nz = 1.0;
      const invLen = 1.0 / Math.max(1e-6, Math.sqrt(nx * nx + ny * ny + nz * nz));
      nx *= invLen;
      ny *= invLen;
      nz *= invLen;
      const idx = (y * size + x) * 4;
      data[idx] = Math.max(0, Math.min(255, Math.round((nx * 0.5 + 0.5) * 255)));
      data[idx + 1] = Math.max(0, Math.min(255, Math.round((ny * 0.5 + 0.5) * 255)));
      data[idx + 2] = Math.max(0, Math.min(255, Math.round((nz * 0.5 + 0.5) * 255)));
      data[idx + 3] = 255;
    }
  }
  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  tex.name = name;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.generateMipmaps = true;
  tex.colorSpace = THREE.NoColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Hand-sculpted polymer clay thumbprint swirl ridges + fine ceramic tooth micro-normal (`128x128`).
 */
export function getSharedClayDetailNormalMap(): THREE.DataTexture {
  if (!_clayDetailNormalTex) {
    const h = new Float32Array(_CRAFT_SIZE * _CRAFT_SIZE);
    const twoPi = Math.PI * 2;
    for (let y = 0; y < _CRAFT_SIZE; y++) {
      const v = y / _CRAFT_SIZE;
      for (let x = 0; x < _CRAFT_SIZE; x++) {
        const u = x / _CRAFT_SIZE;
        const warp =
          _valueNoisePeriodic(u, v, 4, 101) * 0.65 +
          _valueNoisePeriodic(u, v, 8, 202) * 0.35;
        const swirl = 0.5 + 0.5 * Math.sin(twoPi * (u * 5 + v * 3) + warp * 5.2);
        const tooth =
          _valueNoisePeriodic(u, v, 16, 303) * 0.55 +
          _valueNoisePeriodic(u, v, 32, 404) * 0.45;
        h[y * _CRAFT_SIZE + x] = 0.52 * swirl + 0.48 * tooth;
      }
    }
    _clayDetailNormalTex = _makeNormalTextureFromHeight(
      h,
      _CRAFT_SIZE,
      2.6,
      'CraftClayDetailNormal',
    );
  }
  return _clayDetailNormalTex;
}

/**
 * Plush hand-felted wool / velvet cross-fiber weave micro-normal (`128x128`).
 */
export function getSharedFeltDetailNormalMap(): THREE.DataTexture {
  if (!_feltDetailNormalTex) {
    const h = new Float32Array(_CRAFT_SIZE * _CRAFT_SIZE);
    const twoPi = Math.PI * 2;
    for (let y = 0; y < _CRAFT_SIZE; y++) {
      const v = y / _CRAFT_SIZE;
      for (let x = 0; x < _CRAFT_SIZE; x++) {
        const u = x / _CRAFT_SIZE;
        const weaveX = 0.5 + 0.5 * Math.sin(twoPi * (u * 12 + _valueNoisePeriodic(u, v, 8, 505) * 0.8));
        const weaveY = 0.5 + 0.5 * Math.sin(twoPi * (v * 12 + _valueNoisePeriodic(u, v, 8, 606) * 0.8));
        const tuft =
          _valueNoisePeriodic(u, v, 16, 707) * 0.52 +
          _valueNoisePeriodic(u, v, 32, 808) * 0.48;
        h[y * _CRAFT_SIZE + x] = 0.30 * weaveX + 0.30 * weaveY + 0.40 * tuft;
      }
    }
    _feltDetailNormalTex = _makeNormalTextureFromHeight(
      h,
      _CRAFT_SIZE,
      3.1,
      'CraftFeltDetailNormal',
    );
  }
  return _feltDetailNormalTex;
}

/**
 * Organic leaf-venation & cellular subsurface translucency thickness mask (`128x128`, bright = thin).
 */
export function getSharedCraftThicknessMap(): THREE.DataTexture {
  if (!_thicknessSssTex) {
    const data = new Uint8Array(_CRAFT_SIZE * _CRAFT_SIZE * 4);
    const twoPi = Math.PI * 2;
    for (let y = 0; y < _CRAFT_SIZE; y++) {
      const v = y / _CRAFT_SIZE;
      for (let x = 0; x < _CRAFT_SIZE; x++) {
        const u = x / _CRAFT_SIZE;
        const mid = Math.sin(twoPi * u * 2.0) * 0.5;
        const midrib = Math.exp(-mid * mid * 28.0);
        const veinArg = Math.abs(Math.sin(twoPi * v * 5.0 + Math.abs(mid) * 5.2));
        const veins = Math.exp(-veinArg * veinArg * 16.0);
        const cells =
          _valueNoisePeriodic(u, v, 8, 909) * 0.55 +
          _valueNoisePeriodic(u, v, 16, 1010) * 0.45;
        const thick = Math.max(0.08, Math.min(1.0, 0.34 + 0.36 * cells + 0.32 * veins - 0.28 * midrib));
        const byte = Math.round(thick * 255);
        const idx = (y * _CRAFT_SIZE + x) * 4;
        data[idx] = byte;
        data[idx + 1] = byte;
        data[idx + 2] = byte;
        data[idx + 3] = 255;
      }
    }
    const tex = new THREE.DataTexture(data, _CRAFT_SIZE, _CRAFT_SIZE, THREE.RGBAFormat);
    tex.name = 'CraftThicknessSssMask';
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.minFilter = THREE.LinearMipmapLinearFilter;
    tex.magFilter = THREE.LinearFilter;
    tex.generateMipmaps = true;
    tex.colorSpace = THREE.NoColorSpace;
    tex.needsUpdate = true;
    _thicknessSssTex = tex;
  }
  return _thicknessSssTex;
}

/**
 * Neutral `1x1` mid-height fallback texture (`0.5`) when no KTX2 height map is attached.
 */
export function getSharedNeutralHeightMap(): THREE.DataTexture {
  if (!_neutralHeightTex) {
    _neutralHeightTex = new THREE.DataTexture(
      new Uint8Array([128, 128, 128, 255]),
      1,
      1,
      THREE.RGBAFormat,
    );
    _neutralHeightTex.name = 'CraftNeutralHeight';
    _neutralHeightTex.minFilter = THREE.LinearFilter;
    _neutralHeightTex.magFilter = THREE.LinearFilter;
    _neutralHeightTex.generateMipmaps = false;
    _neutralHeightTex.colorSpace = THREE.NoColorSpace;
    _neutralHeightTex.needsUpdate = true;
  }
  return _neutralHeightTex;
}

/** Register listener called whenever Steam HD craft maps are applied or cleared. */
export function subscribeCraftMaps(listener: CraftUniformListener): () => void {
  _listeners.add(listener);
  return () => {
    _listeners.delete(listener);
  };
}

/** Return the currently active (Steam HD override or procedural fallback) craft micro-maps. */
export function getActiveCraftMaps(): {
  clayDetailNormal: THREE.Texture;
  feltDetailNormal: THREE.Texture;
  thicknessSss: THREE.Texture;
} {
  return {
    clayDetailNormal: _activeClayOverride ?? getSharedClayDetailNormalMap(),
    feltDetailNormal: _activeFeltOverride ?? getSharedFeltDetailNormalMap(),
    thicknessSss: _activeThicknessOverride ?? getSharedCraftThicknessMap(),
  };
}

/**
 * Swap in Steam HD 1K KTX2 craft micro-maps on the live shared diorama uniforms.
 * Passing `null`/`undefined` reverts that slot to the procedural fallback.
 */
export function setSteamCraftMaps(maps: SteamCraftMapsBundle): void {
  if ('clayDetailNormal' in maps) {
    _activeClayOverride = maps.clayDetailNormal ?? null;
  }
  if ('feltDetailNormal' in maps) {
    _activeFeltOverride = maps.feltDetailNormal ?? null;
  }
  if ('thicknessSss' in maps) {
    _activeThicknessOverride = maps.thicknessSss ?? null;
  }
  const active = getActiveCraftMaps();
  for (const fn of _listeners) {
    fn(active);
  }
}

/** Release procedural craft micro-textures on full teardown. */
export function disposeCraftTextures(): void {
  _activeClayOverride = null;
  _activeFeltOverride = null;
  _activeThicknessOverride = null;
  if (_clayDetailNormalTex) {
    _clayDetailNormalTex.dispose();
    _clayDetailNormalTex = null;
  }
  if (_feltDetailNormalTex) {
    _feltDetailNormalTex.dispose();
    _feltDetailNormalTex = null;
  }
  if (_thicknessSssTex) {
    _thicknessSssTex.dispose();
    _thicknessSssTex = null;
  }
  if (_neutralHeightTex) {
    _neutralHeightTex.dispose();
    _neutralHeightTex = null;
  }
}
