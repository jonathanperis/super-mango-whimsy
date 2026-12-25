/**
 * Persistent Ref-Counted Asset Vault for Super Mango Whimsy.
 *
 * Deduplicates in-flight GLTF & Texture network requests, caches immutable GLB prototypes
 * and PBR textures across phase switches and Level Studio rebuilds, and only disposes
 * GPU resources once ALL consumers (both `worldBuilder` AND `SandboxEntities`) release
 * their references — permanently eliminating use-after-free bugs on shared atlases such
 * as `hero_props_atlas{,_normal,_mask}.webp`.
 */
import * as THREE from 'three';
import type { GLTF, GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { assetUrl } from './assetBase';
import {
  getSharedKtx2Loader,
  resolvePreferredHeightUrl,
  resolvePreferredModelUrl,
  resolvePreferredTextureUrl,
} from './assetLoader';

export interface VaultTextureOptions {
  repeatX?: number;
  repeatY?: number;
  srgb?: boolean;
  flipY?: boolean;
  clampToEdge?: boolean;
  anisotropy?: number;
}

export interface HeroPropsAtlasSet {
  albedo: THREE.Texture | null;
  normal: THREE.Texture | null;
  mask: THREE.Texture | null;
  keys: string[];
}

export interface AssetVaultStats {
  gltfEntries: number;
  textureEntries: number;
  gltfRefs: number;
  textureRefs: number;
}

interface GltfCacheEntry {
  url: string;
  refs: number;
  promise: Promise<GLTF | null>;
  value: GLTF | null;
  settled: boolean;
}

interface TextureCacheEntry {
  key: string;
  refs: number;
  promise: Promise<THREE.Texture | null>;
  value: THREE.Texture | null;
  settled: boolean;
}

const MATERIAL_TEX_KEYS = [
  'map',
  'normalMap',
  'roughnessMap',
  'metalnessMap',
  'emissiveMap',
  'aoMap',
  'bumpMap',
  'alphaMap',
  'lightMap',
  'displacementMap',
] as const;

function disposeObjectSubtree(
  root: THREE.Object3D | null | undefined,
  protectedTextures?: Set<unknown>,
): void {
  if (!root) return;
  const seen = new Set<unknown>();
  const disposeOnce = (res: any) => {
    if (!res || seen.has(res) || typeof res.dispose !== 'function') return;
    seen.add(res);
    res.dispose();
  };
  root.traverse((obj: any) => {
    if (!obj?.isMesh && !obj?.isSkinnedMesh) return;
    disposeOnce(obj.geometry);
    const mats = Array.isArray(obj.material) ? obj.material : obj.material ? [obj.material] : [];
    for (let i = 0; i < mats.length; i++) {
      const m = mats[i];
      if (!m) continue;
      for (let ti = 0; ti < MATERIAL_TEX_KEYS.length; ti++) {
        const tex = m[MATERIAL_TEX_KEYS[ti]];
        if (tex && !protectedTextures?.has(tex)) {
          disposeOnce(tex);
        }
      }
      disposeOnce(m);
    }
  });
}

export function buildTextureCacheKey(url: string, opts: VaultTextureOptions = {}): string {
  const rx = opts.repeatX ?? 1;
  const ry = opts.repeatY ?? 1;
  const srgb = opts.srgb ? 1 : 0;
  const flipY = opts.flipY === false ? 0 : 1;
  const clamp = opts.clampToEdge ? 1 : 0;
  return `${url}|${rx}|${ry}|${srgb}|${flipY}|${clamp}`;
}

export class AssetVault {
  private _gltfs = new Map<string, GltfCacheEntry>();
  private _textures = new Map<string, TextureCacheEntry>();

  private _collectProtectedTextures(): Set<unknown> {
    const out = new Set<unknown>();
    for (const entry of this._textures.values()) {
      if (entry.value) out.add(entry.value);
    }
    return out;
  }

  async acquireGltf(loader: GLTFLoader, url: string): Promise<GLTF | null> {
    let entry = this._gltfs.get(url);
    if (entry) {
      entry.refs += 1;
      return entry.promise;
    }

    const next: GltfCacheEntry = {
      url,
      refs: 1,
      value: null,
      settled: false,
      promise: Promise.resolve(null),
    };
    const hdUrl = resolvePreferredModelUrl(url);
    const loadWithFallback = async (): Promise<GLTF | null> => {
      if (hdUrl && hdUrl !== url) {
        try {
          const hdGltf = await loader.loadAsync(hdUrl);
          if (hdGltf) return hdGltf;
        } catch {
          // Transparently fall back to canonical web Draco GLB
        }
      }
      return loader.loadAsync(url);
    };
    next.promise = loadWithFallback()
      .then((gltf) => {
        next.value = gltf ?? null;
        next.settled = true;
        if (next.refs <= 0 && next.value?.scene) {
          disposeObjectSubtree(next.value.scene, this._collectProtectedTextures());
          next.value = null;
          if (this._gltfs.get(url) === next) this._gltfs.delete(url);
          return null;
        }
        return next.value;
      })
      .catch(() => {
        next.value = null;
        next.settled = true;
        if (this._gltfs.get(url) === next) {
          this._gltfs.delete(url);
        }
        return null;
      });
    entry = next;
    this._gltfs.set(url, entry);
    return entry.promise;
  }

  releaseGltf(url: string): void {
    const entry = this._gltfs.get(url);
    if (!entry) return;
    entry.refs = Math.max(0, entry.refs - 1);
    if (entry.refs === 0 && entry.settled) {
      if (entry.value?.scene) {
        disposeObjectSubtree(entry.value.scene, this._collectProtectedTextures());
      }
      entry.value = null;
      this._gltfs.delete(url);
    }
  }

  getCachedGltf(url: string): GLTF | null {
    return this._gltfs.get(url)?.value ?? null;
  }

  async acquireTexture(
    loader: THREE.TextureLoader,
    url: string,
    opts: VaultTextureOptions = {},
  ): Promise<{ key: string; texture: THREE.Texture | null }> {
    const key = buildTextureCacheKey(url, opts);
    let entry = this._textures.get(key);
    if (entry) {
      entry.refs += 1;
      const texture = await entry.promise;
      return { key, texture };
    }

    const repeatX = opts.repeatX ?? 1;
    const repeatY = opts.repeatY ?? 1;
    const srgb = Boolean(opts.srgb);
    const flipY = opts.flipY !== false;
    const clampToEdge = Boolean(opts.clampToEdge);
    const anisotropy = opts.anisotropy ?? 4;

    const next: TextureCacheEntry = {
      key,
      refs: 1,
      value: null,
      settled: false,
      promise: Promise.resolve(null),
    };
    const applyTexSettings = (tex: THREE.Texture): THREE.Texture => {
      const wrap = clampToEdge ? THREE.ClampToEdgeWrapping : THREE.RepeatWrapping;
      tex.wrapS = wrap;
      tex.wrapT = wrap;
      tex.repeat.set(repeatX, repeatY);
      const isCompressed = Boolean((tex as { isCompressedTexture?: boolean }).isCompressedTexture);
      if (!isCompressed) {
        tex.flipY = flipY;
        tex.generateMipmaps = true;
      }
      tex.minFilter = THREE.LinearMipmapLinearFilter;
      tex.magFilter = THREE.LinearFilter;
      tex.anisotropy = anisotropy;
      tex.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
      tex.needsUpdate = true;
      return tex;
    };

    const loadWebp = (resolve: (t: THREE.Texture | null) => void) => {
      try {
        loader.load(
          url,
          (tex) => {
            if (next.refs <= 0) {
              tex?.dispose?.();
              next.settled = true;
              next.value = null;
              if (this._textures.get(key) === next) this._textures.delete(key);
              resolve(null);
              return;
            }
            applyTexSettings(tex);
            next.value = tex;
            next.settled = true;
            resolve(tex);
          },
          undefined,
          () => {
            next.value = null;
            next.settled = true;
            if (this._textures.get(key) === next) {
              this._textures.delete(key);
            }
            resolve(null);
          },
        );
      } catch {
        next.value = null;
        next.settled = true;
        if (this._textures.get(key) === next) {
          this._textures.delete(key);
        }
        resolve(null);
      }
    };

    const ktx2Loader = getSharedKtx2Loader();
    const hdUrl = ktx2Loader ? resolvePreferredTextureUrl(url) : null;
    next.promise = new Promise<THREE.Texture | null>((resolve) => {
      if (hdUrl && ktx2Loader) {
        ktx2Loader
          .loadAsync(hdUrl)
          .then((tex) => {
            if (next.refs <= 0) {
              tex?.dispose?.();
              next.settled = true;
              next.value = null;
              if (this._textures.get(key) === next) this._textures.delete(key);
              resolve(null);
              return;
            }
            applyTexSettings(tex);
            next.value = tex;
            next.settled = true;
            resolve(tex);
          })
          .catch(() => {
            loadWebp(resolve);
          });
        return;
      }
      loadWebp(resolve);
    });

    entry = next;
    this._textures.set(key, entry);
    const texture = await entry.promise;
    return { key, texture };
  }

  /**
   * Load a Steam HD Poisson-integrated `*_height.ktx2` map when available.
   * Immediately returns `{ key: '', texture: null }` on Web (zero extra network requests).
   */
  async acquireOptionalHeightTexture(
    baseTexUrl: string,
    opts: VaultTextureOptions = {},
  ): Promise<{ key: string; texture: THREE.Texture | null }> {
    const ktx2Loader = getSharedKtx2Loader();
    const hdHeightUrl = ktx2Loader ? resolvePreferredHeightUrl(baseTexUrl) : null;
    if (!hdHeightUrl || !ktx2Loader) {
      return { key: '', texture: null };
    }
    const resolvedOpts: VaultTextureOptions = { ...opts, srgb: false };
    const key = buildTextureCacheKey(hdHeightUrl, resolvedOpts);
    let entry = this._textures.get(key);
    if (entry) {
      entry.refs += 1;
      return { key, texture: await entry.promise };
    }

    const repeatX = resolvedOpts.repeatX ?? 1;
    const repeatY = resolvedOpts.repeatY ?? 1;
    const clampToEdge = Boolean(resolvedOpts.clampToEdge);
    const anisotropy = resolvedOpts.anisotropy ?? 4;

    const next: TextureCacheEntry = {
      key,
      refs: 1,
      value: null,
      settled: false,
      promise: Promise.resolve(null),
    };
    next.promise = ktx2Loader
      .loadAsync(hdHeightUrl)
      .then((tex) => {
        if (next.refs <= 0) {
          tex?.dispose?.();
          next.settled = true;
          next.value = null;
          if (this._textures.get(key) === next) this._textures.delete(key);
          return null;
        }
        const wrap = clampToEdge ? THREE.ClampToEdgeWrapping : THREE.RepeatWrapping;
        tex.wrapS = wrap;
        tex.wrapT = wrap;
        tex.repeat.set(repeatX, repeatY);
        tex.minFilter = THREE.LinearMipmapLinearFilter;
        tex.magFilter = THREE.LinearFilter;
        tex.anisotropy = anisotropy;
        tex.colorSpace = THREE.NoColorSpace;
        tex.needsUpdate = true;
        next.value = tex;
        next.settled = true;
        return tex;
      })
      .catch(() => {
        next.value = null;
        next.settled = true;
        if (this._textures.get(key) === next) this._textures.delete(key);
        return null;
      });
    entry = next;
    this._textures.set(key, entry);
    return { key, texture: await entry.promise };
  }

  /**
   * Load an explicit KTX2 texture directly via the shared `KTX2Loader` (used for Steam HD craft micro-maps).
   */
  async acquireKtx2Texture(
    ktx2Url: string,
    opts: VaultTextureOptions = {},
  ): Promise<{ key: string; texture: THREE.Texture | null }> {
    const ktx2Loader = getSharedKtx2Loader();
    if (!ktx2Loader || !ktx2Url) return { key: '', texture: null };
    const resolvedOpts: VaultTextureOptions = { ...opts, srgb: Boolean(opts.srgb) };
    const key = buildTextureCacheKey(ktx2Url, resolvedOpts);
    let entry = this._textures.get(key);
    if (entry) {
      entry.refs += 1;
      return { key, texture: await entry.promise };
    }
    const repeatX = resolvedOpts.repeatX ?? 1;
    const repeatY = resolvedOpts.repeatY ?? 1;
    const clampToEdge = Boolean(resolvedOpts.clampToEdge);
    const anisotropy = resolvedOpts.anisotropy ?? 4;
    const next: TextureCacheEntry = {
      key,
      refs: 1,
      value: null,
      settled: false,
      promise: Promise.resolve(null),
    };
    next.promise = ktx2Loader
      .loadAsync(ktx2Url)
      .then((tex) => {
        if (next.refs <= 0) {
          tex?.dispose?.();
          next.settled = true;
          next.value = null;
          if (this._textures.get(key) === next) this._textures.delete(key);
          return null;
        }
        const wrap = clampToEdge ? THREE.ClampToEdgeWrapping : THREE.RepeatWrapping;
        tex.wrapS = wrap;
        tex.wrapT = wrap;
        tex.repeat.set(repeatX, repeatY);
        tex.minFilter = THREE.LinearMipmapLinearFilter;
        tex.magFilter = THREE.LinearFilter;
        tex.anisotropy = anisotropy;
        tex.colorSpace = resolvedOpts.srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
        tex.needsUpdate = true;
        next.value = tex;
        next.settled = true;
        return tex;
      })
      .catch(() => {
        next.value = null;
        next.settled = true;
        if (this._textures.get(key) === next) this._textures.delete(key);
        return null;
      });
    entry = next;
    this._textures.set(key, entry);
    return { key, texture: await entry.promise };
  }

  releaseTexture(key: string): void {
    const entry = this._textures.get(key);
    if (!entry) return;
    entry.refs = Math.max(0, entry.refs - 1);
    if (entry.refs === 0 && entry.settled) {
      entry.value?.dispose?.();
      entry.value = null;
      this._textures.delete(key);
    }
  }

  async acquireHeroPropsAtlas(loader: THREE.TextureLoader): Promise<HeroPropsAtlasSet> {
    const atlasOpts: VaultTextureOptions = { clampToEdge: true, flipY: true, repeatX: 1, repeatY: 1 };
    const [albedoRes, normalRes, maskRes] = await Promise.all([
      this.acquireTexture(loader, assetUrl('textures/hero_props_atlas.webp'), { ...atlasOpts, srgb: true }),
      this.acquireTexture(loader, assetUrl('textures/hero_props_atlas_normal.webp'), { ...atlasOpts, srgb: false }),
      this.acquireTexture(loader, assetUrl('textures/hero_props_atlas_mask.webp'), { ...atlasOpts, srgb: false }),
    ]);
    return {
      albedo: albedoRes.texture,
      normal: normalRes.texture,
      mask: maskRes.texture,
      keys: [albedoRes.key, normalRes.key, maskRes.key],
    };
  }

  releaseHeroPropsAtlas(keys: readonly string[] | null | undefined): void {
    if (!keys) return;
    for (let i = 0; i < keys.length; i++) {
      this.releaseTexture(keys[i]);
    }
  }

  getStats(): AssetVaultStats {
    let gltfRefs = 0;
    let textureRefs = 0;
    for (const entry of this._gltfs.values()) gltfRefs += entry.refs;
    for (const entry of this._textures.values()) textureRefs += entry.refs;
    return {
      gltfEntries: this._gltfs.size,
      textureEntries: this._textures.size,
      gltfRefs,
      textureRefs,
    };
  }

  clearAll(): void {
    for (const entry of this._gltfs.values()) {
      if (entry.value?.scene) {
        disposeObjectSubtree(entry.value.scene);
      }
      entry.refs = 0;
      entry.value = null;
    }
    this._gltfs.clear();
    for (const entry of this._textures.values()) {
      entry.value?.dispose?.();
      entry.refs = 0;
      entry.value = null;
    }
    this._textures.clear();
  }
}

export const sharedAssetVault = new AssetVault();
