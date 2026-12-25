/**
 * Shared Three.js GLTF + offline Draco WASM + Meshopt + optional Steam HD KTX2 loader pool.
 *
 * Web builds (`!isSteamHdEnabled()`) stay ultra-lean: zero `KTX2Loader` dynamic import,
 * zero manifest fetch, and zero `.ktx2` requests. Steam Desktop / `?hd=1` dynamically loads
 * `KTX2Loader` backed by offline `hd/basis/` transcoder binaries and prefers 2K UASTC KTX2
 * PBR maps + `EXT_meshopt_compression` GLBs with transparent WebP/Draco fallback.
 */
import type * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import type { KTX2Loader } from 'three/addons/loaders/KTX2Loader.js';
import { assetUrl } from './assetBase';

export interface SteamHdManifest {
  version: number;
  textureSize: number;
  craftMapSize?: number;
  format?: string;
  textures: Record<string, string>;
  heights: Record<string, string>;
  craftMaps: {
    clayDetailNormal?: string;
    feltDetailNormal?: string;
    thicknessSss?: string;
  };
  models: Record<string, string>;
  totalBytes?: number;
}

let _sharedDracoLoader: DRACOLoader | null = null;
let _sharedKtx2Loader: KTX2Loader | null = null;
let _cachedManifest: SteamHdManifest | null = null;
let _manifestPromise: Promise<SteamHdManifest | null> | null = null;
let _ktx2InitPromise: Promise<KTX2Loader | null> | null = null;

function getSharedDracoLoader(): DRACOLoader {
  if (!_sharedDracoLoader) {
    _sharedDracoLoader = new DRACOLoader();
    _sharedDracoLoader.setDecoderPath(assetUrl('draco/'));
    _sharedDracoLoader.preload();
  }
  return _sharedDracoLoader;
}

/**
 * Normalize an asset URL (absolute relative to page root `./` or `../`) to its
 * canonical manifest key (`textures/...` or `models/...`).
 */
export function normalizeAssetManifestKey(url: string): string {
  const clean = String(url ?? '').split(/[?#]/, 1)[0];
  return clean.replace(/^(?:\.\.\/|\.\/|\/)+/, '');
}

/**
 * Returns `true` only on Steam Desktop (`window.__SMW_STEAM_MODE__`) or when `?hd=1` is passed.
 */
export function isSteamHdEnabled(): boolean {
  if (typeof window === 'undefined') return false;
  if (Boolean((window as unknown as { __SMW_STEAM_MODE__?: boolean }).__SMW_STEAM_MODE__)) {
    return true;
  }
  try {
    return new URLSearchParams(window.location?.search || '').get('hd') === '1';
  } catch {
    return false;
  }
}

function isValidManifest(raw: unknown): raw is SteamHdManifest {
  if (!raw || typeof raw !== 'object') return false;
  const obj = raw as Partial<SteamHdManifest>;
  return (
    obj.version === 1 &&
    typeof obj.textures === 'object' &&
    obj.textures !== null &&
    typeof obj.models === 'object' &&
    obj.models !== null
  );
}

/**
 * Load `hd/manifest.json` once when Steam HD mode is enabled. Returns `null` immediately on Web.
 */
export function loadSteamHdManifest(): Promise<SteamHdManifest | null> {
  if (!isSteamHdEnabled()) return Promise.resolve(null);
  if (_cachedManifest) return Promise.resolve(_cachedManifest);
  if (_manifestPromise) return _manifestPromise;
  if (typeof fetch !== 'function') return Promise.resolve(null);

  _manifestPromise = fetch(assetUrl('hd/manifest.json'))
    .then(async (res) => {
      if (!res.ok) return null;
      const json: unknown = await res.json();
      if (!isValidManifest(json)) return null;
      _cachedManifest = {
        version: json.version,
        textureSize: Number(json.textureSize) || 2048,
        craftMapSize: typeof json.craftMapSize === 'number' ? json.craftMapSize : undefined,
        format: typeof json.format === 'string' ? json.format : undefined,
        textures: json.textures || {},
        heights: json.heights && typeof json.heights === 'object' ? json.heights : {},
        craftMaps: json.craftMaps && typeof json.craftMaps === 'object' ? json.craftMaps : {},
        models: json.models || {},
        totalBytes: typeof json.totalBytes === 'number' ? json.totalBytes : undefined,
      };
      return _cachedManifest;
    })
    .catch(() => null);
  return _manifestPromise;
}

export function getCachedSteamHdManifest(): SteamHdManifest | null {
  return _cachedManifest;
}

/**
 * Initialize the shared `KTX2Loader` dynamically (zero Web bundle bloat) and load
 * `hd/manifest.json` in parallel when Steam HD mode is enabled.
 */
export async function initSharedKtx2Loader(
  renderer: THREE.WebGLRenderer,
): Promise<KTX2Loader | null> {
  if (!isSteamHdEnabled()) return null;
  if (_sharedKtx2Loader) {
    await loadSteamHdManifest();
    return _sharedKtx2Loader;
  }
  if (_ktx2InitPromise) return _ktx2InitPromise;

  _ktx2InitPromise = (async () => {
    try {
      const [{ KTX2Loader: Ktx2Ctor }, manifest] = await Promise.all([
        import('three/addons/loaders/KTX2Loader.js'),
        loadSteamHdManifest(),
      ]);
      if (!manifest) return null;
      const loader = new Ktx2Ctor();
      loader.setTranscoderPath(assetUrl('hd/basis/'));
      loader.setWorkerLimit(2);
      loader.detectSupport(renderer);
      _sharedKtx2Loader = loader;
      return loader;
    } catch {
      return null;
    }
  })();
  return _ktx2InitPromise;
}

export function getSharedKtx2Loader(): KTX2Loader | null {
  return _sharedKtx2Loader;
}

/**
 * Return the Steam HD KTX2 URL for a canonical WebP texture URL if available, else `null`.
 */
export function resolvePreferredTextureUrl(url: string): string | null {
  if (!_cachedManifest || !isSteamHdEnabled()) return null;
  const key = normalizeAssetManifestKey(url);
  const rel = _cachedManifest.textures[key];
  return typeof rel === 'string' && rel.length > 0 ? assetUrl(rel) : null;
}

/**
 * Return the Steam HD Poisson-integrated KTX2 height map URL for a canonical albedo URL, else `null`.
 */
export function resolvePreferredHeightUrl(baseTexUrl: string): string | null {
  if (!_cachedManifest || !isSteamHdEnabled()) return null;
  const key = normalizeAssetManifestKey(baseTexUrl);
  const rel = _cachedManifest.heights[key];
  return typeof rel === 'string' && rel.length > 0 ? assetUrl(rel) : null;
}

/**
 * Return the Steam HD `EXT_meshopt_compression` GLB URL for a canonical model URL, else `null`.
 */
export function resolvePreferredModelUrl(url: string): string | null {
  if (!_cachedManifest || !isSteamHdEnabled()) return null;
  const key = normalizeAssetManifestKey(url);
  const rel = _cachedManifest.models[key];
  return typeof rel === 'string' && rel.length > 0 ? assetUrl(rel) : null;
}

/**
 * Return resolved Steam HD URLs for the 3 shared 1K craft micro-maps (or empty object on Web).
 */
export function resolveSteamCraftMaps(): {
  clayDetailNormal?: string;
  feltDetailNormal?: string;
  thicknessSss?: string;
} {
  if (!_cachedManifest || !isSteamHdEnabled()) return {};
  const cm = _cachedManifest.craftMaps || {};
  return {
    ...(cm.clayDetailNormal ? { clayDetailNormal: assetUrl(cm.clayDetailNormal) } : {}),
    ...(cm.feltDetailNormal ? { feltDetailNormal: assetUrl(cm.feltDetailNormal) } : {}),
    ...(cm.thicknessSss ? { thicknessSss: assetUrl(cm.thicknessSss) } : {}),
  };
}

/**
 * Create a GLTFLoader wired to both the shared offline Draco decoder (`./draco/`)
 * and `MeshoptDecoder` for Steam HD `EXT_meshopt_compression` GLBs.
 */
export function createSharedGltfLoader(loadingManager?: THREE.LoadingManager): GLTFLoader {
  const loader = new GLTFLoader(loadingManager);
  loader.setDRACOLoader(getSharedDracoLoader());
  loader.setMeshoptDecoder(MeshoptDecoder);
  return loader;
}

/**
 * Release the shared Draco worker pool on full teardown.
 */
export function disposeSharedDracoLoader(): void {
  if (_sharedDracoLoader) {
    _sharedDracoLoader.dispose();
    _sharedDracoLoader = null;
  }
}

/**
 * Release the shared KTX2 transcoder worker pool on full teardown.
 */
export function disposeSharedKtx2Loader(): void {
  if (_sharedKtx2Loader) {
    _sharedKtx2Loader.dispose();
    _sharedKtx2Loader = null;
  }
  _ktx2InitPromise = null;
}

/**
 * Deterministic test helper to inject/reset cached Steam HD manifest & loader state.
 */
export function resetSteamHdStateForTests(manifest: SteamHdManifest | null = null): void {
  _cachedManifest = manifest;
  _manifestPromise = manifest ? Promise.resolve(manifest) : null;
  _ktx2InitPromise = null;
}

export default {
  createSharedGltfLoader,
  disposeSharedDracoLoader,
  disposeSharedKtx2Loader,
  initSharedKtx2Loader,
  loadSteamHdManifest,
  isSteamHdEnabled,
};
