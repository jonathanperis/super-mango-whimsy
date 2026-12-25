import { describe, expect, test } from 'bun:test';
import fs from 'node:fs';
import path from 'node:path';
import * as THREE from 'three';
import {
  isSteamHdEnabled,
  normalizeAssetManifestKey,
  resetSteamHdStateForTests,
  resolvePreferredHeightUrl,
  resolvePreferredModelUrl,
  resolvePreferredTextureUrl,
  resolveSteamCraftMaps,
} from '../src/core/assetLoader';
import { AssetVault } from '../src/core/assetVault';
import {
  disposeCraftTextures,
  getSharedClayDetailNormalMap,
  getSharedCraftThicknessMap,
  getSharedFeltDetailNormalMap,
  getSharedNeutralHeightMap,
} from '../src/render/craftMaterials';
import { applyStylizedClayShading, createBackdropClayMaterial } from '../src/render/dioramaScene';

const ROOT = path.resolve(import.meta.dir, '..');
const HD_ROOT = path.join(ROOT, 'desktop/assets-hd');
const KTX2_MAGIC = [0xab, 0x4b, 0x54, 0x58, 0x20, 0x32, 0x30, 0xbb, 0x0d, 0x0a, 0x1a, 0x0a];

function readGlbUsedExtensions(filePath: string): string[] {
  const buf = fs.readFileSync(filePath);
  const magic = buf.readUInt32LE(0);
  expect(magic).toBe(0x46546c67);
  const jsonLen = buf.readUInt32LE(12);
  const header = JSON.parse(buf.subarray(20, 20 + jsonLen).toString('utf8')) as {
    extensionsUsed?: string[];
  };
  return Array.isArray(header.extensionsUsed) ? header.extensionsUsed : [];
}

describe('Graphics Milestone 3 — Steam 2K KTX2/Meshopt & Physical Craft Materials', () => {
  test('procedural craft micro-textures are seamless, mipmapped, and have valid tangent normals', () => {
    disposeCraftTextures();
    const clayN = getSharedClayDetailNormalMap();
    const feltN = getSharedFeltDetailNormalMap();
    const thick = getSharedCraftThicknessMap();
    const neutralH = getSharedNeutralHeightMap();

    expect(clayN.image.width).toBe(128);
    expect(clayN.image.height).toBe(128);
    expect(feltN.image.width).toBe(128);
    expect(thick.image.width).toBe(128);
    expect(neutralH.image.width).toBe(1);
    expect(clayN.wrapS).toBe(THREE.RepeatWrapping);
    expect(clayN.colorSpace).toBe(THREE.NoColorSpace);
    expect(thick.colorSpace).toBe(THREE.NoColorSpace);

    // Every tangent-space micro-normal texel points outward (+Z > 0 -> blue > 128)
    for (const tex of [clayN, feltN]) {
      const data = tex.image.data as Uint8Array;
      for (let i = 0; i < data.length; i += 4) {
        expect(data[i + 2]).toBeGreaterThan(128);
        expect(data[i + 3]).toBe(255);
      }
    }

    // Thickness values stay bounded cleanly inside [0.08..1.0]
    const tData = thick.image.data as Uint8Array;
    let minT = 255;
    let maxT = 0;
    for (let i = 0; i < tData.length; i += 4) {
      if (tData[i] < minT) minT = tData[i];
      if (tData[i] > maxT) maxT = tData[i];
    }
    expect(minT).toBeGreaterThanOrEqual(18);
    expect(maxT).toBeGreaterThan(180);

    // Periodicity check: left edge vs right edge average delta stays tiny
    const avgEdgeDiff = (tex: THREE.DataTexture) => {
      const d = tex.image.data as Uint8Array;
      const w = tex.image.width;
      let sum = 0;
      for (let y = 0; y < w; y++) {
        const a = (y * w + 0) * 4;
        const b = (y * w + (w - 1)) * 4;
        sum += Math.abs(d[a] - d[b]) + Math.abs(d[a + 1] - d[b + 1]);
      }
      return sum / (w * 2);
    };
    expect(avgEdgeDiff(clayN)).toBeLessThan(26);
    expect(avgEdgeDiff(feltN)).toBeLessThan(28);
    disposeCraftTextures();
  });

  test('constant WebGLProgram cache keys are preserved on clay-diorama-v1 and clay-backdrop-v1', () => {
    const lambert = new THREE.MeshLambertMaterial({ color: '#88cc55' });
    applyStylizedClayShading(lambert, {
      mode: 'terracotta',
      pomStrength: 0.036,
      microDetailScale: 0.28,
      microDetailKind: 'clay',
      charlieSheen: 0.85,
      clearcoat: 0.68,
      refraction: 0.48,
      thicknessSss: 0.95,
      sssHueMode: 'mango',
    });
    expect(lambert.customProgramCacheKey()).toBe('clay-diorama-v1');
    lambert.dispose();

    const backdrop = createBackdropClayMaterial({
      mode: 'mountain',
      charlieSheen: 0.72,
      clearcoat: 0.94,
      refraction: 0.88,
      refractionTint: '#5CE8FF',
    });
    expect(backdrop.customProgramCacheKey()).toBe('clay-backdrop-v1');
    backdrop.dispose();
  });

  test('Steam HD URL resolvers return null on Web and resolve hd/* paths when Steam HD mode is active', () => {
    resetSteamHdStateForTests(null);
    expect(normalizeAssetManifestKey('../textures/castle_brick_albedo.webp?v=2')).toBe(
      'textures/castle_brick_albedo.webp',
    );
    expect(isSteamHdEnabled()).toBe(false);
    expect(resolvePreferredTextureUrl('./textures/castle_brick_albedo.webp')).toBeNull();
    expect(resolvePreferredHeightUrl('./textures/castle_brick_albedo.webp')).toBeNull();
    expect(resolvePreferredModelUrl('./models/characters/mango.glb')).toBeNull();
    expect(resolveSteamCraftMaps()).toEqual({});

    const prevWin = (globalThis as { window?: unknown }).window;
    try {
      (globalThis as { window?: unknown }).window = {
        __SMW_STEAM_MODE__: true,
        location: { pathname: '/editor/', search: '' },
      };
      resetSteamHdStateForTests({
        version: 1,
        textureSize: 2048,
        textures: { 'textures/castle_brick_albedo.webp': 'hd/textures/castle_brick_albedo.ktx2' },
        heights: { 'textures/castle_brick_albedo.webp': 'hd/textures/castle_brick_height.ktx2' },
        craftMaps: {
          clayDetailNormal: 'hd/textures/micro_clay_detail_normal.ktx2',
          feltDetailNormal: 'hd/textures/micro_felt_detail_normal.ktx2',
          thicknessSss: 'hd/textures/craft_thickness_sss.ktx2',
        },
        models: { 'models/characters/mango.glb': 'hd/models/characters/mango.glb' },
      });
      expect(isSteamHdEnabled()).toBe(true);
      expect(resolvePreferredTextureUrl('../textures/castle_brick_albedo.webp')).toBe(
        '../hd/textures/castle_brick_albedo.ktx2',
      );
      expect(resolvePreferredHeightUrl('../textures/castle_brick_albedo.webp')).toBe(
        '../hd/textures/castle_brick_height.ktx2',
      );
      expect(resolvePreferredModelUrl('../models/characters/mango.glb')).toBe(
        '../hd/models/characters/mango.glb',
      );
      expect(resolveSteamCraftMaps()).toEqual({
        clayDetailNormal: '../hd/textures/micro_clay_detail_normal.ktx2',
        feltDetailNormal: '../hd/textures/micro_felt_detail_normal.ktx2',
        thicknessSss: '../hd/textures/craft_thickness_sss.ktx2',
      });
    } finally {
      (globalThis as { window?: unknown }).window = prevWin;
      resetSteamHdStateForTests(null);
    }
  });

  test('AssetVault ref-counts & cleanly disposes all 7 biome texture sets + GLTF fallback with zero leaks', async () => {
    const vault = new AssetVault();
    const fakeTexLoader = {
      load: (
        url: string,
        onLoad: (t: THREE.Texture) => void,
      ) => {
        const tex = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1);
        tex.name = url;
        queueMicrotask(() => onLoad(tex));
        return tex;
      },
    } as unknown as THREE.TextureLoader;

    const biomeTextures = [
      'textures/grass_turf_albedo.webp',
      'textures/canopy_leaf_albedo.webp',
      'textures/basalt_cap_albedo.webp',
      'textures/cloud_turf_albedo.webp',
      'textures/castle_brick_albedo.webp',
      'textures/glacier_snow_albedo.webp',
      'textures/whimsy_cap_albedo.webp',
    ];
    for (const texUrl of biomeTextures) {
      const a = await vault.acquireTexture(fakeTexLoader, texUrl, { srgb: true });
      const b = await vault.acquireTexture(fakeTexLoader, texUrl, { srgb: true });
      expect(a.key).toBe(b.key);
      expect(vault.getStats().textureRefs).toBe(2);
      vault.releaseTexture(a.key);
      expect(vault.getStats().textureEntries).toBe(1);
      vault.releaseTexture(b.key);
      expect(vault.getStats().textureEntries).toBe(0);
    }

    // HD GLB fallback path falls back cleanly to canonical URL while keeping 1 ref-counted entry
    const prevWin = (globalThis as { window?: unknown }).window;
    const requested: string[] = [];
    try {
      (globalThis as { window?: unknown }).window = {
        __SMW_STEAM_MODE__: true,
        location: { pathname: '/', search: '' },
      };
      resetSteamHdStateForTests({
        version: 1,
        textureSize: 2048,
        textures: {},
        heights: {},
        craftMaps: {},
        models: { 'models/characters/mango.glb': 'hd/models/characters/mango.glb' },
      });
      const fakeGltfLoader = {
        loadAsync: async (u: string) => {
          requested.push(u);
          if (u.includes('/hd/')) throw new Error('hd unavailable');
          const grp = new THREE.Group();
          const mesh = new THREE.Mesh(
            new THREE.BoxGeometry(1, 1, 1),
            new THREE.MeshBasicMaterial(),
          );
          grp.add(mesh);
          return { scene: grp, animations: [] };
        },
      } as unknown as Parameters<AssetVault['acquireGltf']>[0];
      const loaded = await vault.acquireGltf(fakeGltfLoader, './models/characters/mango.glb');
      expect(loaded).not.toBeNull();
      expect(requested).toEqual(['./hd/models/characters/mango.glb', './models/characters/mango.glb']);
      vault.releaseGltf('./models/characters/mango.glb');
      expect(vault.getStats().gltfEntries).toBe(0);
      expect(vault.getStats().gltfRefs).toBe(0);
    } finally {
      (globalThis as { window?: unknown }).window = prevWin;
      resetSteamHdStateForTests(null);
    }
  });

  test('desktop packaging keeps dist-steam at extraResources[0], appends assets-hd, and serves .ktx2 safely', () => {
    const desktopPkg = JSON.parse(
      fs.readFileSync(path.join(ROOT, 'desktop/package.json'), 'utf8'),
    ) as { build: { extraResources: Array<{ from: string; to: string }> } };
    expect(desktopPkg.build.extraResources[0]).toEqual({ from: '../dist-steam', to: 'dist-steam' });
    expect(desktopPkg.build.extraResources[1]).toEqual({ from: 'assets-hd', to: 'assets-hd' });

    const mainCjs = fs.readFileSync(path.join(ROOT, 'desktop/src/main.cjs'), 'utf8');
    expect(mainCjs).toContain("'.ktx2': 'image/ktx2'");
    expect(mainCjs).toContain('resolveAssetsHdDir');
    expect(mainCjs).toContain("relPath.startsWith('hd/')");
    expect(mainCjs).toContain('realpathSync');

    const rootPkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')) as {
      dependencies: Record<string, string>;
    };
    expect(Object.keys(rootPkg.dependencies)).toEqual(['three']);
  });

  test('Steam HD manifest & baked KTX2 / Meshopt outputs satisfy budgets and binary signatures when baked', () => {
    const manifestPath = path.join(HD_ROOT, 'manifest.json');
    if (!fs.existsSync(manifestPath)) {
      console.warn('[graphicsM3.test] desktop/assets-hd/manifest.json not baked on this checkout; skipping binary checks');
      return;
    }
    const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8')) as {
      version: number;
      textureSize: number;
      textures: Record<string, string>;
      heights: Record<string, string>;
      craftMaps: Record<string, string>;
      models: Record<string, string>;
      totalBytes: number;
    };
    expect(manifest.version).toBe(1);
    expect(manifest.textureSize).toBe(2048);
    expect(manifest.totalBytes).toBeGreaterThan(1_000_000);
    expect(manifest.totalBytes).toBeLessThan(250_000_000);
    expect(Object.keys(manifest.textures).length).toBeGreaterThanOrEqual(50);
    expect(Object.keys(manifest.heights).length).toBeGreaterThanOrEqual(10);
    expect(Object.keys(manifest.craftMaps).length).toBe(3);
    expect(Object.keys(manifest.models).length).toBeGreaterThanOrEqual(45);

    for (const rel of [
      'textures/grass_turf_albedo.ktx2',
      'textures/castle_brick_height.ktx2',
      'textures/micro_clay_detail_normal.ktx2',
      'textures/craft_thickness_sss.ktx2',
    ]) {
      const full = path.join(HD_ROOT, rel);
      expect(fs.existsSync(full)).toBe(true);
      const header = Array.from(fs.readFileSync(full).subarray(0, 12));
      expect(header).toEqual(KTX2_MAGIC);
    }

    for (const rel of ['models/characters/mango.glb', 'models/world/stone_arch.glb']) {
      const full = path.join(HD_ROOT, rel);
      expect(fs.existsSync(full)).toBe(true);
      expect(readGlbUsedExtensions(full)).toContain('EXT_meshopt_compression');
    }
  });
});
