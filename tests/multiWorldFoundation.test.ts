import { describe, expect, test } from 'bun:test';
import fs from 'node:fs';
import path from 'node:path';
import * as THREE from 'three';
import { getAssetRoot, assetUrl } from '../src/core/assetBase';
import { AssetVault } from '../src/core/assetVault';
import {
  BIOME_THEMES,
  STUDIO_BIOME_LIST,
  SURFACE_PHYSICS,
  VALID_BIOME_IDS,
  VALID_FLUID_KINDS,
  VALID_SURFACE_MATERIALS,
  getBiomeTheme,
  getSurfacePhysics,
  resolveLevelBiomeId,
  resolveLevelFluidKind,
} from '../src/themes/registry';
import {
  FLOOR_Y,
  MAX_FLUID_GAPS,
  platformTopY,
  wx,
  wy,
} from '../src/level/coordinates';
import {
  createBlankLevel,
  decodeLevelShareCode,
  encodeLevelShareCode,
  normalizeLevelData,
} from '../src/level/codec';
import { PhysicsWorld } from '../src/physics/physicsWorld';
import { validateAndResolveWorldVolumes } from '../src/physics/validator';
import { AudioManager, BIOME_AUDIO_STEMS, SOUND_STEMS } from '../src/audio/audioManager';
import { SURFACE_FLECK_STYLES, resolveSurfaceParticleStyle } from '../src/gameplay/particles';
import { EditorStore } from '../src/editor/state';
import { STARTER_TEMPLATES } from '../src/editor/catalog';
import {
  buildCanopyArchTreeProto,
  buildCanopyCreepingRootProto,
  buildCanopyDistantGroveProto,
  buildCanopyForegroundFernProto,
  buildCanopyGnarledRootGeo,
  buildCanopyLeafPlatformGeo,
  buildCanopyMossBoulderProto,
  buildCanopyOverstoryBoughProto,
  buildCanopyRimLeafPetalGeo,
  buildCanopyUnderstoryRidgeProto,
  buildCliffMossLedgeGeo,
} from '../src/render/biomes/canopyGlade';
import {
  buildCloudArchProto,
  buildFloatingLanternKiteProto,
  buildSkyCloudBankProto,
  buildSkyCloudDeckGeo,
  buildSkyCloudPlatformGeo,
  buildSkyIsleBgProto,
  buildSkyRuinPillarProto,
  buildSkyWindRibbonMesh,
  buildWindVanePinwheelProto,
} from '../src/render/biomes/cloudspireSkyway';
import {
  buildCastleAxeArchProto,
  buildCastleBannerProto,
  buildCastleChainHangProto,
  buildCastleColonnadeArchProto,
  buildCastleOnewaySlabGeo,
  buildIronPortcullisArchProto,
  buildWallBrazierTorchProto,
} from '../src/render/biomes/obsidianKeep';
import {
  buildFrostedPineProto,
  buildGlacierAuroraRibbonMesh,
  buildGlacierAxeArchProto,
  buildGlacierCrystalClusterProto,
  buildGlacierIceFloeProto,
  buildGlacierIcePlatformGeo,
  buildGlacierIcicleClusterProto,
  buildGlacierPeakProto,
  buildGlacierRuneArchProto,
} from '../src/render/biomes/frostbiteGlacier';
import {
  buildWhimsyAuroraRibbonMesh,
  buildWhimsyAxeArchProto,
  buildWhimsyCrescentSpireProto,
  buildWhimsyCrownPortalProto,
  buildWhimsyDreamTreeProto,
  buildWhimsyFloatingIsleProto,
  buildWhimsyOrreryRingProto,
  buildWhimsyRimStarProto,
  buildWhimsyStarLanternProto,
  buildWhimsyStarPlatformGeo,
} from '../src/render/biomes/starlightWhimsy';
import {
  buildBasaltRuneArchProto,
  buildCharredStumpProto,
  buildLavaVentChimneyProto,
  buildMagmaBasaltPlatformGeo,
  buildObsidianCrystalProto,
  buildScorchedTuftProto,
  buildThermalUpdraftMesh,
  buildVolcanicAxeArchProto,
  buildVolcanicBasaltRidgeProto,
  buildVolcanicBoulderProto,
  buildVolcanicCalderaPeakProto,
  buildVolcanicCliffOutcropProto,
} from '../src/render/biomes/magmaBasalt';
import { HURT_TIME, MangoPlayer } from '../src/gameplay/player';

const PUBLIC_DIR = path.resolve(import.meta.dir, '..', 'public');

describe('Phase 0 Multi-World Foundation', () => {
  test('dead legacy assets are purged and active replacements remain', () => {
    for (const removed of [
      'models/world/grass_cap_single.glb',
      'models/world/grass_cap_left.glb',
      'models/world/grass_cap_mid.glb',
      'models/world/grass_cap_right.glb',
      'models/world/dirt_zigzag_block.glb',
      'models/world/dirt_deep_block.glb',
      'models/world/dirt_slab_wide.glb',
      'models/world/river_cliff_base.glb',
      'models/world/cliff_moss_drape.glb',
      'textures/clay_bump.webp',
      'textures/clay_normal.webp',
      'ui/icon_star.svg',
    ]) {
      expect(fs.existsSync(path.join(PUBLIC_DIR, removed))).toBe(false);
    }
    expect(fs.existsSync(path.join(PUBLIC_DIR, 'models/world/mountain_alpine.glb'))).toBe(true);
    expect(fs.existsSync(path.join(PUBLIC_DIR, 'textures/terracotta_clay_normal.webp'))).toBe(true);
    expect(fs.existsSync(path.join(PUBLIC_DIR, 'textures/hero_props_atlas.webp'))).toBe(true);
  });

  test('assetBase resolves /, /editor/, and /about/ routes cleanly', () => {
    expect(getAssetRoot('/')).toBe('./');
    expect(getAssetRoot('/super-mango-whimsy/')).toBe('./');
    expect(getAssetRoot('/editor/')).toBe('../');
    expect(getAssetRoot('/super-mango-whimsy/editor/')).toBe('../');
    expect(getAssetRoot('/about/')).toBe('../');
    expect(getAssetRoot('/about/index.html')).toBe('../');
    expect(getAssetRoot('/super-mango-whimsy/about/')).toBe('../');
    expect(assetUrl('https://example.com/test.glb')).toBe('https://example.com/test.glb');
  });

  test('AssetVault deduplicates loads and prevents use-after-free while another consumer holds a ref', async () => {
    const vault = new AssetVault();
    let texLoads = 0;
    let disposedCount = 0;
    const makeTex = () => {
      const t = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1, THREE.RGBAFormat);
      const origDispose = t.dispose.bind(t);
      t.dispose = () => {
        disposedCount += 1;
        origDispose();
      };
      return t;
    };

    const fakeTexLoader = {
      load(_url: string, onLoad: (t: THREE.Texture) => void) {
        texLoads += 1;
        queueMicrotask(() => onLoad(makeTex()));
      },
    } as unknown as THREE.TextureLoader;

    // Two concurrent consumers (e.g. worldBuilder + SandboxEntities) share hero_props_atlas
    const [atlasA, atlasB] = await Promise.all([
      vault.acquireHeroPropsAtlas(fakeTexLoader),
      vault.acquireHeroPropsAtlas(fakeTexLoader),
    ]);
    expect(texLoads).toBe(3); // albedo + normal + mask fetched ONCE
    expect(atlasA.albedo).toBe(atlasB.albedo);
    expect(vault.getStats().textureRefs).toBe(6);

    // Disposing worldBuilder releases its 3 refs — textures MUST stay alive for SandboxEntities!
    vault.releaseHeroPropsAtlas(atlasA.keys);
    expect(disposedCount).toBe(0);
    expect(vault.getStats().textureRefs).toBe(3);

    // Only when SandboxEntities also releases do textures dispose
    vault.releaseHeroPropsAtlas(atlasB.keys);
    expect(disposedCount).toBe(3);
    expect(vault.getStats().textureEntries).toBe(0);

    // GLTF deduplication & ref-counting
    let gltfLoads = 0;
    let geoDisposes = 0;
    const fakeGltfLoader = {
      async loadAsync() {
        gltfLoads += 1;
        const g = new THREE.BoxGeometry(1, 1, 1);
        const origDispose = g.dispose.bind(g);
        g.dispose = () => {
          geoDisposes += 1;
          origDispose();
        };
        const grp = new THREE.Group();
        grp.add(new THREE.Mesh(g, new THREE.MeshBasicMaterial()));
        return { scene: grp, animations: [] };
      },
    } as any;

    const [g1, g2] = await Promise.all([
      vault.acquireGltf(fakeGltfLoader, './models/world/pine_tree.glb'),
      vault.acquireGltf(fakeGltfLoader, './models/world/pine_tree.glb'),
    ]);
    expect(gltfLoads).toBe(1);
    expect(g1).toBe(g2);
    vault.releaseGltf('./models/world/pine_tree.glb');
    expect(geoDisposes).toBe(0);
    vault.releaseGltf('./models/world/pine_tree.glb');
    expect(geoDisposes).toBe(1);
  });

  test('AssetVault releaseGltf disposes embedded material textures while protecting vault-owned textures', async () => {
    const vault = new AssetVault();
    let ownedDisposes = 0;
    let embeddedDisposes = 0;
    const makeTrackedTex = (onDispose: () => void) => {
      const t = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1, THREE.RGBAFormat);
      const origDispose = t.dispose.bind(t);
      t.dispose = () => {
        onDispose();
        origDispose();
      };
      return t;
    };

    const ownedTex = makeTrackedTex(() => {
      ownedDisposes += 1;
    });
    const fakeTexLoader = {
      load(_url: string, onLoad: (t: THREE.Texture) => void) {
        queueMicrotask(() => onLoad(ownedTex));
      },
    } as unknown as THREE.TextureLoader;
    const ownedRes = await vault.acquireTexture(fakeTexLoader, './textures/shared.webp');

    const embeddedMap = makeTrackedTex(() => {
      embeddedDisposes += 1;
    });
    const fakeGltfLoader = {
      async loadAsync() {
        const grp = new THREE.Group();
        const mat = new THREE.MeshStandardMaterial({ map: embeddedMap, normalMap: ownedRes.texture });
        grp.add(new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), mat));
        return { scene: grp, animations: [] };
      },
    } as any;

    await vault.acquireGltf(fakeGltfLoader, './models/world/prop.glb');
    vault.releaseGltf('./models/world/prop.glb');
    expect(embeddedDisposes).toBe(1);
    expect(ownedDisposes).toBe(0);

    vault.releaseTexture(ownedRes.key);
    expect(ownedDisposes).toBe(1);
  });

  test('BiomeThemeRegistry & SurfacePhysics cover all worlds and keep World 1 physics exact', () => {
    expect(VALID_BIOME_IDS.length).toBe(7);
    expect(STUDIO_BIOME_LIST.length).toBe(7);
    expect(VALID_FLUID_KINDS).toEqual(['water', 'lava', 'cloud_sea', 'ice_chasm', 'starlight_nebula']);
    expect(VALID_SURFACE_MATERIALS.length).toBe(10);

    for (const id of VALID_BIOME_IDS) {
      const t = BIOME_THEMES[id];
      expect(t.id).toBe(id);
      expect(t.audio.bgmStems.length).toBeGreaterThanOrEqual(1);
      expect(VALID_SURFACE_MATERIALS).toContain(t.defaultGroundSurface);
    }
    expect(BIOME_THEMES.sunpetal_meadow.audio.bgmStems.length).toBe(3);
    expect(BIOME_THEMES.canopy_glade.audio.bgmStems).toEqual(['bgm_canopy_glade']);
    expect(BIOME_THEMES.sunpetal_meadow.worldNumber).toBe(1);
    expect(BIOME_THEMES.canopy_glade.worldNumber).toBe(2);
    expect(BIOME_THEMES.magma_basalt.worldNumber).toBe(3);
    expect(BIOME_THEMES.cloudspire_skyway.worldNumber).toBe(4);
    expect(BIOME_THEMES.obsidian_keep.worldNumber).toBe(5);
    expect(BIOME_THEMES.frostbite_glacier.worldNumber).toBe(6);
    expect(BIOME_THEMES.starlight_whimsy.worldNumber).toBe(7);

    expect(resolveLevelBiomeId(null)).toBe('sunpetal_meadow');
    expect(resolveLevelBiomeId({ biome: 'magma_basalt' })).toBe('magma_basalt');
    expect(resolveLevelFluidKind({ biome: 'magma_basalt' })).toBe('lava');
    expect(resolveLevelFluidKind({ biome: 'cloudspire_skyway' })).toBe('cloud_sea');
    expect(resolveLevelFluidKind({ biome: 'magma_basalt', fluid: 'water' })).toBe('water');
    expect(getBiomeTheme('unknown' as any).id).toBe('sunpetal_meadow');

    // Exact 1.0 parity for World 1 surfaces
    expect(SURFACE_PHYSICS.grass.frictionMul).toBe(1.0);
    expect(SURFACE_PHYSICS.grass.accelMul).toBe(1.0);
    expect(SURFACE_PHYSICS.grass.counterAccelMul).toBe(1.0);
    expect(SURFACE_PHYSICS.wood.frictionMul).toBe(1.0);
    expect(getSurfacePhysics('ice').frictionMul).toBeLessThan(0.5);
  });

  test('PhysicsWorld supports >8 fluid gaps (12 volcanic lava gaps), groundedSurface, and wind HazardZoneVolumes', () => {
    expect(MAX_FLUID_GAPS).toBe(16);
    const gaps = Array.from({ length: 12 }, (_, i) => 160 + i * 160);
    const level = createBlankLevel({
      screen_count: 6,
      biome: 'magma_basalt',
      fluid: 'lava',
      floor_gaps: gaps,
      platforms: [{ x: 48, tile_height: 1, tile_width: 2, surface: 'terrace', material: 'ice' }],
      zones: [{ kind: 'wind', x: 600, y: 100, w: 120, h: 140, force_x: 180, force_y: -90 }],
    });
    const physics = PhysicsWorld.createSync(level);
    expect(physics.getFluidVolumes().length).toBe(12);
    expect(physics.getFluidVolumes()[0].kind).toBe('lava');
    expect(physics.getHazardZones().some((z) => z.kind === 'lava' && z.damage === 1)).toBe(true);

    const wind = physics.sampleWindForceAtPx(640, 150);
    expect(wind.fx).toBe(180);
    expect(wind.fy).toBe(-90);
    expect(physics.sampleWindForceAtPx(100, 150).fx).toBe(0);

    // Standing on ice-material platform returns groundedSurface === 'ice'
    const topY = platformTopY(1);
    const iceRes = physics.movePlayer(wx(96), wy(topY) + 0.34, 0, -0.05, 0.36, 0.32);
    expect(iceRes.grounded).toBe(true);
    expect(iceRes.groundedSurface).toBe('ice');

    // Standing on volcanic floor returns biome default 'lava_crust'
    const floorRes = physics.movePlayer(wx(32), wy(FLOOR_Y) + 0.34, 0, -0.05, 0.36, 0.32);
    expect(floorRes.grounded).toBe(true);
    expect(floorRes.groundedSurface).toBe('lava_crust');
    physics.dispose();
  });

  test('validator snaps fire_flames to fluid gaps and accepts lava-gap fish cleanly', () => {
    const level = createBlankLevel({
      screen_count: 4,
      biome: 'magma_basalt',
      floor_gaps: [384, 768, 1152],
      fire_flames: [{ x: 100 }], // outside gap -> must snap to 384
      fish: [{ x: 780, vx: 40, patrol_x0: 772, patrol_x1: 796 }],
      faster_fish: [{ x: 1100, vx: 50, patrol_x0: 1088, patrol_x1: 1112 }], // must bind to 1152
    });
    const physics = PhysicsWorld.createSync(level);
    const res = validateAndResolveWorldVolumes(level, physics);
    expect(res.level.fire_flames[0].x).toBe(384);
    expect(res.overlaps.length).toBe(0);
    expect(physics.isInWaterGapPx(res.level.faster_fish[0].x, 0)).toBe(true);
    physics.dispose();
  });

  test('codec roundtrips biome, fluid, material, vine_type, zones & props losslessly and keeps legacy defaults omitted', async () => {
    const plain = createBlankLevel();
    expect(plain.biome).toBeUndefined();
    expect(plain.fluid).toBeUndefined();
    expect(plain.zones).toBeUndefined();
    expect(plain.props).toBeUndefined();

    const rich = createBlankLevel({
      biome: 'obsidian_keep',
      fluid: 'lava',
      platforms: [{ x: 192, tile_height: 2, tile_width: 3, surface: 'terrace', material: 'brick' }],
      vines: [{ x: 160, y: 120, tile_count: 3, vine_type: 'brown' }],
      zones: [{ kind: 'wind', x: 500, y: 80, w: 100, h: 120, force_x: 120, force_y: -40 }],
      props: [{ type: 'wall_brazier_torch', x: 240, y: 170, scale: 1.2, flip_x: true, z_layer: 'mid' }],
    });
    const encoded = await encodeLevelShareCode(rich);
    const decoded = await decodeLevelShareCode(encoded);
    expect(decoded.biome).toBe('obsidian_keep');
    expect(decoded.fluid).toBeUndefined(); // omitted when matching biome default ('lava')
    expect(resolveLevelFluidKind(decoded)).toBe('lava');
    expect(decoded.platforms[0].material).toBe('brick');
    expect(decoded.vines[0].vine_type).toBe('brown');
    expect(decoded.zones).toEqual(rich.zones);
    expect(decoded.props).toEqual(rich.props);
    expect(normalizeLevelData(decoded)).toEqual(decoded);

    // Explicit non-default fluid override must survive share-code roundtrip
    const overrideLvl = createBlankLevel({ biome: 'obsidian_keep', fluid: 'ice_chasm' });
    const decodedOverride = await decodeLevelShareCode(await encodeLevelShareCode(overrideLvl));
    expect(decodedOverride.fluid).toBe('ice_chasm');
    expect(resolveLevelFluidKind(decodedOverride)).toBe('ice_chasm');
  });

  test('EditorStore biome/fluid setters support undo/redo and report MAX_FLUID_GAPS', () => {
    const store = new EditorStore(createBlankLevel());
    expect(store.analytics.waterGapMax).toBe(MAX_FLUID_GAPS);
    store.setBiome('magma_basalt', true);
    expect(store.level.biome).toBe('magma_basalt');
    expect(store.level.defaultLighting).toBe('alpenglow_sunset');
    store.setFluid('water');
    expect(store.level.fluid).toBe('water');
    store.undo();
    expect(store.level.fluid).toBeUndefined();
    store.undo();
    expect(store.level.biome).toBeUndefined();
  });

  test('AudioManager setBiome tracks active biome and accepts all SurfaceMaterialIds', () => {
    const audio = new AudioManager({ muted: true, deferPreload: true });
    expect(audio.getActiveBiome()).toBe('sunpetal_meadow');
    audio.setBiome('magma_basalt');
    expect(audio.getActiveBiome()).toBe('magma_basalt');
    for (const s of VALID_SURFACE_MATERIALS) {
      expect(() => audio.playStep(s, 0)).not.toThrow();
      expect(() => audio.playLand(s, 0)).not.toThrow();
    }
    audio.dispose();
  });

  test('AudioManager preloadRaw isolates World 1 vs Canopy Glade audio stems lazily', async () => {
    const origFetch = globalThis.fetch;
    const requestedUrls: string[] = [];
    globalThis.fetch = (async (input: any) => {
      requestedUrls.push(String(input));
      return new Response(new ArrayBuffer(16), { status: 200 });
    }) as typeof fetch;

    try {
      // World 1: exact 38 SOUND_STEMS, 0 Canopy assets
      requestedUrls.length = 0;
      const meadowAudio = new AudioManager({ muted: true, deferPreload: true });
      meadowAudio.setBiome('sunpetal_meadow');
      expect(meadowAudio.getDesiredBgmStems().length).toBe(3);
      await meadowAudio.preloadRaw();
      expect(requestedUrls.length).toBe(38);
      expect(requestedUrls.some((u) => u.includes('canopy'))).toBe(false);
      meadowAudio.dispose();

      // Canopy Glade: bespoke BGM + rustle ambience, 0 meadow BGM or breeze
      requestedUrls.length = 0;
      const canopyAudio = new AudioManager({ muted: true, deferPreload: true });
      canopyAudio.setBiome('canopy_glade');
      expect(canopyAudio.getDesiredBgmStems()).toEqual(['bgm_canopy_glade']);
      await canopyAudio.preloadRaw();
      expect(requestedUrls.some((u) => u.includes('bgm_canopy_glade'))).toBe(true);
      expect(requestedUrls.some((u) => u.includes('amb_canopy_rustle'))).toBe(true);
      expect(requestedUrls.some((u) => u.includes('bgm_rhythm_bass'))).toBe(false);
      expect(requestedUrls.some((u) => u.includes('amb_meadow_breeze'))).toBe(false);
      expect(requestedUrls.length).toBe(36);
      canopyAudio.dispose();

      // Magma Basalt Depths: bespoke volcanic BGM + lava ambience, 0 meadow or canopy stems
      requestedUrls.length = 0;
      const magmaAudio = new AudioManager({ muted: true, deferPreload: true });
      magmaAudio.setBiome('magma_basalt');
      expect(magmaAudio.getDesiredBgmStems()).toEqual(['bgm_volcanic_forge']);
      await magmaAudio.preloadRaw();
      expect(requestedUrls.some((u) => u.includes('bgm_volcanic_forge'))).toBe(true);
      expect(requestedUrls.some((u) => u.includes('amb_volcanic_lava'))).toBe(true);
      expect(requestedUrls.some((u) => u.includes('bgm_rhythm_bass'))).toBe(false);
      expect(requestedUrls.some((u) => u.includes('amb_meadow_breeze'))).toBe(false);
      expect(requestedUrls.some((u) => u.includes('canopy'))).toBe(false);
      expect(requestedUrls.some((u) => u.includes('cloudspire'))).toBe(false);
      expect(requestedUrls.length).toBe(36);
      magmaAudio.dispose();

      // Cloudspire Skyway: bespoke skyway BGM + wind ambience, 0 meadow/canopy/volcanic stems
      requestedUrls.length = 0;
      const skyAudio = new AudioManager({ muted: true, deferPreload: true });
      skyAudio.setBiome('cloudspire_skyway');
      expect(skyAudio.getDesiredBgmStems()).toEqual(['bgm_cloudspire_skyway']);
      await skyAudio.preloadRaw();
      expect(requestedUrls.some((u) => u.includes('bgm_cloudspire_skyway'))).toBe(true);
      expect(requestedUrls.some((u) => u.includes('amb_cloudspire_winds'))).toBe(true);
      expect(requestedUrls.some((u) => u.includes('bgm_rhythm_bass'))).toBe(false);
      expect(requestedUrls.some((u) => u.includes('amb_meadow_breeze'))).toBe(false);
      expect(requestedUrls.some((u) => u.includes('canopy'))).toBe(false);
      expect(requestedUrls.some((u) => u.includes('volcanic'))).toBe(false);
      expect(requestedUrls.length).toBe(36);
      skyAudio.dispose();
    } finally {
      globalThis.fetch = origFetch;
    }
  });

  test('Milestone 1 Canopy Glade: assets, lazy audio contract, template roundtrip, and sculpted clay prototypes', async () => {
    expect(BIOME_THEMES.canopy_glade.implemented).toBe(true);
    expect(BIOME_THEMES.canopy_glade.audio.ambienceStem).toBe('amb_canopy_rustle');
    expect(BIOME_THEMES.canopy_glade.audio.bgmStems).toEqual(['bgm_canopy_glade']);
    expect(SOUND_STEMS.length).toBe(38);
    expect(BIOME_AUDIO_STEMS).toContain('amb_canopy_rustle');
    expect(BIOME_AUDIO_STEMS).toContain('bgm_canopy_glade');

    for (const rel of [
      'textures/canopy_leaf_albedo.webp',
      'textures/canopy_leaf_normal.webp',
      'textures/canopy_leaf_rough.webp',
      'textures/canopy_bark_albedo.webp',
      'textures/canopy_bark_normal.webp',
      'audio/amb_canopy_rustle.ogg',
      'audio/amb_canopy_rustle.mp3',
      'audio/bgm_canopy_glade.ogg',
      'audio/bgm_canopy_glade.mp3',
    ]) {
      const full = path.join(PUBLIC_DIR, rel);
      expect(fs.existsSync(full)).toBe(true);
      expect(fs.statSync(full).size).toBeGreaterThan(rel.includes('bgm_') ? 10000 : 1024);
    }

    const tpl = STARTER_TEMPLATES.find((t) => t.id === 'canopy_glade_hollow');
    expect(tpl).toBeDefined();
    expect(tpl!.level.biome).toBe('canopy_glade');
    expect(tpl!.level.world).toBe(2);
    expect(tpl!.level.phaseCode).toBe('2-1');

    const physics = PhysicsWorld.createSync(tpl!.level);
    const valRes = validateAndResolveWorldVolumes(tpl!.level, physics);
    expect(valRes.overlaps.length).toBe(0);
    physics.dispose();

    const decoded = await decodeLevelShareCode(await encodeLevelShareCode(tpl!.level));
    expect(decoded.biome).toBe('canopy_glade');
    expect(decoded.platforms.every((p) => p.material === 'leaf')).toBe(true);
    expect(decoded.vines[0].vine_type).toBe('brown');

    const assertFiniteGeo = (obj: THREE.Object3D | THREE.BufferGeometry) => {
      const checkGeo = (geo: THREE.BufferGeometry) => {
        const pos = geo.attributes.position;
        expect(pos.count).toBeGreaterThan(0);
        for (let i = 0; i < pos.array.length; i++) {
          expect(Number.isFinite(pos.array[i])).toBe(true);
        }
      };
      if (obj instanceof THREE.BufferGeometry) {
        checkGeo(obj);
      } else {
        obj.traverse((c: any) => {
          if (c.isMesh && c.geometry) checkGeo(c.geometry);
        });
      }
    };

    const arch = buildCanopyArchTreeProto({});
    const bough = buildCanopyOverstoryBoughProto({});
    const grove = buildCanopyDistantGroveProto({});
    const ridge = buildCanopyUnderstoryRidgeProto({});
    const mossBoulder = buildCanopyMossBoulderProto({});
    const creepingRoot = buildCanopyCreepingRootProto({});
    const fgFern = buildCanopyForegroundFernProto({ value: 0 });
    const leafPlat = buildCanopyLeafPlatformGeo(3.0, 0.45);
    const rimPetal = buildCanopyRimLeafPetalGeo();
    const gnarledRoot = buildCanopyGnarledRootGeo();
    const mossLedge = buildCliffMossLedgeGeo();
    assertFiniteGeo(arch);
    assertFiniteGeo(bough);
    assertFiniteGeo(grove);
    assertFiniteGeo(ridge);
    assertFiniteGeo(mossBoulder);
    assertFiniteGeo(creepingRoot);
    assertFiniteGeo(fgFern);
    assertFiniteGeo(leafPlat);
    assertFiniteGeo(rimPetal);
    assertFiniteGeo(gnarledRoot);
    assertFiniteGeo(mossLedge);
    leafPlat.dispose();
    rimPetal.dispose();
    gnarledRoot.dispose();
    mossLedge.dispose();
    for (const grp of [arch, bough, grove, ridge, mossBoulder, creepingRoot, fgFern]) {
      grp.traverse((c: any) => {
        if (c.isMesh) {
          c.geometry?.dispose?.();
          c.material?.dispose?.();
        }
      });
    }
  });

  test('Milestone 2 Magma Basalt Depths: assets, lazy audio contract, 10-gap template roundtrip, volcanic geos & lava sear', async () => {
    expect(BIOME_THEMES.magma_basalt.implemented).toBe(true);
    expect(BIOME_THEMES.magma_basalt.audio.ambienceStem).toBe('amb_volcanic_lava');
    expect(BIOME_THEMES.magma_basalt.audio.bgmStems).toEqual(['bgm_volcanic_forge']);
    expect(SOUND_STEMS.length).toBe(38);
    expect(BIOME_AUDIO_STEMS).toContain('amb_volcanic_lava');
    expect(BIOME_AUDIO_STEMS).toContain('bgm_volcanic_forge');

    for (const rel of [
      'textures/basalt_cap_albedo.webp',
      'textures/basalt_cap_normal.webp',
      'textures/basalt_cap_rough.webp',
      'textures/basalt_cliff_albedo.webp',
      'textures/basalt_cliff_normal.webp',
      'audio/amb_volcanic_lava.ogg',
      'audio/amb_volcanic_lava.mp3',
      'audio/bgm_volcanic_forge.ogg',
      'audio/bgm_volcanic_forge.mp3',
    ]) {
      const full = path.join(PUBLIC_DIR, rel);
      expect(fs.existsSync(full)).toBe(true);
      expect(fs.statSync(full).size).toBeGreaterThan(rel.includes('bgm_') ? 10000 : 1024);
    }

    const tpl = STARTER_TEMPLATES.find((t) => t.id === 'magma_basalt_caldera');
    expect(tpl).toBeDefined();
    expect(tpl!.level.biome).toBe('magma_basalt');
    expect(tpl!.level.world).toBe(3);
    expect(tpl!.level.phaseCode).toBe('3-1');
    expect(tpl!.level.fluid).toBe('lava');
    expect(tpl!.level.floor_gaps.length).toBe(10);

    const physics = PhysicsWorld.createSync(tpl!.level);
    const valRes = validateAndResolveWorldVolumes(tpl!.level, physics);
    expect(valRes.overlaps.length).toBe(0);
    physics.dispose();

    const decoded = await decodeLevelShareCode(await encodeLevelShareCode(tpl!.level));
    expect(decoded.biome).toBe('magma_basalt');
    expect(resolveLevelFluidKind(decoded)).toBe('lava');
    expect(decoded.floor_gaps.length).toBe(10);
    expect(decoded.platforms.every((p) => p.material === 'lava_crust')).toBe(true);
    expect(decoded.vines[0].vine_type).toBe('brown');

    const assertFiniteGeo = (geo: THREE.BufferGeometry) => {
      const pos = geo.attributes.position;
      expect(pos.count).toBeGreaterThan(0);
      for (let i = 0; i < pos.array.length; i++) {
        expect(Number.isFinite(pos.array[i])).toBe(true);
      }
    };

    const windU = { value: 0 };
    const pairs = [
      buildVolcanicCalderaPeakProto({}, windU),
      buildVolcanicBasaltRidgeProto({}, windU),
      buildObsidianCrystalProto(windU),
      buildLavaVentChimneyProto({}, windU),
      buildCharredStumpProto({}, windU),
      buildBasaltRuneArchProto({}, windU),
      buildVolcanicAxeArchProto({}, windU),
      buildVolcanicBoulderProto({}, windU),
      buildVolcanicCliffOutcropProto({}, windU),
      buildScorchedTuftProto(windU),
    ];
    for (const pair of pairs) {
      assertFiniteGeo(pair.geometry);
      pair.geometry.dispose();
      pair.material.dispose();
    }
    const platGeo = buildMagmaBasaltPlatformGeo(3.0, 0.45);
    assertFiniteGeo(platGeo);
    platGeo.dispose();
    const updraft = buildThermalUpdraftMesh(1.5, 3.0);
    assertFiniteGeo(updraft.mesh.geometry);
    updraft.mesh.geometry.dispose();
    (updraft.mesh.material as THREE.Material).dispose();

    // MangoPlayer Lava Sear & Eject unit test (non-fatal eject vs fatal drowning)
    const scene = new THREE.Scene();
    let searCalls = 0;
    const player = new MangoPlayer(scene, {
      callbacks: {
        onLavaSear: () => {
          searCalls++;
          return false;
        },
      },
    });
    player.configureLevel(tpl!.level);
    player._executeLavaSear(200, 260);
    expect(player.vy).toBe(-515);
    expect(player.hurtTimer).toBe(HURT_TIME);
    expect(player.isDrowning).toBe(false);
    // Test fatal path through gap check
    player.hurtTimer = 0;
    player.callbacks.onLavaSear = () => {
      searCalls++;
      return true;
    };
    const firstInteriorGap = tpl!.level.floor_gaps.find((g) => g > 0)!;
    player.wx = firstInteriorGap;
    player.wy = 278;
    player.vy = 20;
    player.step(0.016, {} as any, null);
    expect(searCalls).toBe(1);
    expect(player.isDrowning).toBe(true);
    player.dispose();

    // AudioManager single-stem biome selection & reset back to World 1 3-stem mix
    const audio = new AudioManager({ deferPreload: true });
    audio.setBiome('magma_basalt');
    expect(audio.getDesiredBgmStems()).toEqual(['bgm_volcanic_forge']);
    audio.setBiome('sunpetal_meadow');
    expect(audio.getDesiredBgmStems()).toEqual([
      'bgm_rhythm_bass',
      'bgm_melody_flute',
      'bgm_sparkle_perc',
    ]);
    audio.dispose();
  });

  test('Milestone 3 Cloudspire Skyway: assets, audio isolation, 4-1 template roundtrip, sculpted prototypes & cloud bounce', async () => {
    expect(BIOME_THEMES.cloudspire_skyway.implemented).toBe(true);
    expect(BIOME_THEMES.cloudspire_skyway.worldNumber).toBe(4);
    expect(BIOME_THEMES.cloudspire_skyway.audio.ambienceStem).toBe('amb_cloudspire_winds');
    expect(BIOME_THEMES.cloudspire_skyway.audio.bgmStems).toEqual(['bgm_cloudspire_skyway']);
    expect(BIOME_AUDIO_STEMS).toContain('amb_cloudspire_winds');
    expect(BIOME_AUDIO_STEMS).toContain('bgm_cloudspire_skyway');

    for (const rel of [
      'textures/cloud_turf_albedo.webp',
      'textures/cloud_turf_normal.webp',
      'textures/cloud_turf_rough.webp',
      'textures/limestone_cliff_albedo.webp',
      'textures/limestone_cliff_normal.webp',
      'audio/amb_cloudspire_winds.ogg',
      'audio/amb_cloudspire_winds.mp3',
      'audio/bgm_cloudspire_skyway.ogg',
      'audio/bgm_cloudspire_skyway.mp3',
    ]) {
      const full = path.join(PUBLIC_DIR, rel);
      expect(fs.existsSync(full)).toBe(true);
      expect(fs.statSync(full).size).toBeGreaterThan(rel.includes('bgm_') ? 10000 : 1024);
    }

    const tpl = STARTER_TEMPLATES.find((t) => t.id === 'cloudspire_skyway_heights');
    expect(tpl).toBeDefined();
    expect(tpl!.level.biome).toBe('cloudspire_skyway');
    expect(tpl!.level.fluid).toBe('cloud_sea');
    expect(tpl!.level.world).toBe(4);
    expect(tpl!.level.phaseCode).toBe('4-1');

    const physics = PhysicsWorld.createSync(tpl!.level);
    const valRes = validateAndResolveWorldVolumes(tpl!.level, physics);
    expect(valRes.overlaps.length).toBe(0);
    physics.dispose();

    const decoded = await decodeLevelShareCode(await encodeLevelShareCode(tpl!.level));
    expect(decoded.biome).toBe('cloudspire_skyway');
    expect(resolveLevelFluidKind(decoded)).toBe('cloud_sea');
    expect(decoded.platforms.some((p) => p.material === 'cloud')).toBe(true);
    expect(decoded.zones?.length).toBe(3);

    const assertFiniteGeo = (obj: THREE.Object3D | THREE.BufferGeometry) => {
      const checkGeo = (geo: THREE.BufferGeometry) => {
        const pos = geo.attributes.position;
        expect(pos.count).toBeGreaterThan(0);
        for (let i = 0; i < pos.array.length; i++) {
          expect(Number.isFinite(pos.array[i])).toBe(true);
        }
      };
      if (obj instanceof THREE.BufferGeometry) {
        checkGeo(obj);
      } else {
        obj.traverse((c: any) => {
          if (c.isMesh && c.geometry) checkGeo(c.geometry);
        });
      }
    };

    const pairs = [
      buildSkyCloudBankProto({}),
      buildSkyIsleBgProto({}),
      buildSkyRuinPillarProto({}),
      buildFloatingLanternKiteProto(),
      buildCloudArchProto({}),
    ];
    for (const pair of pairs) {
      assertFiniteGeo(pair.geometry);
      pair.geometry.dispose();
      pair.material.dispose();
    }
    const pinwheel = buildWindVanePinwheelProto();
    assertFiniteGeo(pinwheel.group);
    pinwheel.group.traverse((o: any) => {
      if (o.isMesh) {
        o.geometry?.dispose?.();
        o.material?.dispose?.();
      }
    });
    const cloudPlat = buildSkyCloudPlatformGeo(3.0, 0.45);
    const cloudDeck = buildSkyCloudDeckGeo(0, 2.0, 0.8, 0, true, -1.2);
    assertFiniteGeo(cloudPlat);
    assertFiniteGeo(cloudDeck);
    cloudPlat.dispose();
    cloudDeck.dispose();
    const ribbon = buildSkyWindRibbonMesh(3.5, 2.0, 360, -80);
    assertFiniteGeo(ribbon.mesh.geometry);
    ribbon.mesh.geometry.dispose();
    (ribbon.mesh.material as THREE.Material).dispose();
    ribbon.texture.dispose();

    // Springy cloud landing bounce: fast drop rebounds upward; gentle drop or crouch stays grounded
    const scene = new THREE.Scene();
    const bouncePhys = PhysicsWorld.createSync(tpl!.level);
    const player = new MangoPlayer(scene);
    player.configureLevel(tpl!.level);
    player.setPhysicsWorld(bouncePhys);
    const groundWy = FLOOR_Y - 32; // PLAYER_FRAME_H (48) - PLAYER_FLOOR_SINK (16)

    // 1. Fast drop without crouching rebounds upward
    player.wx = 64;
    player.wy = groundWy - 2;
    player.vy = 290;
    player.onGround = false;
    player.wasOnGround = false;
    player._downPrev = false;
    player.step(0.016, { down: false } as any, null);
    expect(player.vy).toBeLessThan(0);
    expect(player.onGround).toBe(false);

    // 2. Gentle landing stays grounded (no bounce)
    player.wx = 64;
    player.wy = groundWy - 0.5;
    player.vy = 110;
    player.onGround = false;
    player.wasOnGround = false;
    player._downPrev = false;
    player.step(0.016, { down: false } as any, null);
    expect(player.onGround).toBe(true);
    expect(player.vy).toBe(0);

    // 3. Fast drop while holding crouch stays grounded (absorbs bounce)
    player.wx = 64;
    player.wy = groundWy - 2;
    player.vy = 290;
    player.onGround = false;
    player.wasOnGround = false;
    player._downPrev = true;
    player.step(0.016, { down: true } as any, null);
    expect(player.onGround).toBe(true);
    expect(player.vy).toBe(0);

    bouncePhys.dispose();
    player.dispose();
  });

  test('World 5 Obsidian Keep assets, biome theme, audio stems, 5-1 showcase template & geometry builders', async () => {
    expect(BIOME_THEMES.obsidian_keep.implemented).toBe(true);
    expect(BIOME_THEMES.obsidian_keep.worldNumber).toBe(5);
    expect(BIOME_THEMES.obsidian_keep.audio.ambienceStem).toBe('amb_obsidian_echo');
    expect(BIOME_THEMES.obsidian_keep.audio.bgmStems).toEqual(['bgm_obsidian_keep']);
    expect(BIOME_AUDIO_STEMS).toContain('amb_obsidian_echo');
    expect(BIOME_AUDIO_STEMS).toContain('bgm_obsidian_keep');

    for (const rel of [
      'textures/castle_brick_albedo.webp',
      'textures/castle_brick_normal.webp',
      'textures/castle_brick_rough.webp',
      'textures/castle_cap_albedo.webp',
      'textures/castle_cap_normal.webp',
      'audio/amb_obsidian_echo.ogg',
      'audio/amb_obsidian_echo.mp3',
      'audio/bgm_obsidian_keep.ogg',
      'audio/bgm_obsidian_keep.mp3',
    ]) {
      const full = path.join(PUBLIC_DIR, rel);
      expect(fs.existsSync(full)).toBe(true);
      expect(fs.statSync(full).size).toBeGreaterThan(rel.includes('bgm_') ? 10000 : 1024);
    }

    const tpl = STARTER_TEMPLATES.find((t) => t.id === 'obsidian_keep_citadel');
    expect(tpl).toBeDefined();
    expect(tpl!.level.biome).toBe('obsidian_keep');
    expect(tpl!.level.fluid).toBe('lava');
    expect(tpl!.level.world).toBe(5);
    expect(tpl!.level.phaseCode).toBe('5-1');

    const physics = PhysicsWorld.createSync(tpl!.level);
    const valRes = validateAndResolveWorldVolumes(tpl!.level, physics);
    expect(valRes.overlaps.length).toBe(0);
    expect(valRes.reachabilityIssues.length).toBe(0);
    physics.dispose();

    const decoded = await decodeLevelShareCode(await encodeLevelShareCode(tpl!.level));
    expect(decoded.biome).toBe('obsidian_keep');
    expect(resolveLevelFluidKind(decoded)).toBe('lava');
    expect(decoded.platforms.some((p) => p.material === 'brick')).toBe(true);
    expect(decoded.axe_traps?.length).toBeGreaterThanOrEqual(2);
    expect(decoded.circular_saws?.length).toBeGreaterThanOrEqual(2);

    const assertFiniteGeo = (geo: THREE.BufferGeometry) => {
      const pos = geo.attributes.position;
      expect(pos.count).toBeGreaterThan(0);
      for (let i = 0; i < pos.array.length; i++) {
        expect(Number.isFinite(pos.array[i])).toBe(true);
      }
    };

    const torchPair = buildWallBrazierTorchProto({});
    const pairs = [
      buildCastleColonnadeArchProto({}),
      buildCastleAxeArchProto({}),
      torchPair.sconce,
      torchPair.flame,
      buildCastleBannerProto(),
      buildCastleChainHangProto(),
      buildIronPortcullisArchProto({}),
    ];
    for (const pair of pairs) {
      assertFiniteGeo(pair.geometry);
      pair.geometry.dispose();
      pair.material.dispose();
    }
    const onewayGeo = buildCastleOnewaySlabGeo(3.0, 0.45);
    assertFiniteGeo(onewayGeo);
    onewayGeo.dispose();
  });

  test('World 6 Frostbite Glacier assets, biome theme, audio stems, 6-1 showcase template, builders & low-friction ice glide', async () => {
    expect(BIOME_THEMES.frostbite_glacier.implemented).toBe(true);
    expect(BIOME_THEMES.frostbite_glacier.worldNumber).toBe(6);
    expect(BIOME_THEMES.frostbite_glacier.audio.ambienceStem).toBe('amb_frostbite_wind');
    expect(BIOME_THEMES.frostbite_glacier.audio.bgmStems).toEqual(['bgm_frostbite_glacier']);
    expect(SOUND_STEMS.length).toBe(38);
    expect(BIOME_AUDIO_STEMS).toContain('amb_frostbite_wind');
    expect(BIOME_AUDIO_STEMS).toContain('bgm_frostbite_glacier');

    for (const rel of [
      'textures/glacier_snow_albedo.webp',
      'textures/glacier_snow_normal.webp',
      'textures/glacier_snow_rough.webp',
      'textures/glacier_cliff_albedo.webp',
      'textures/glacier_cliff_normal.webp',
      'audio/amb_frostbite_wind.ogg',
      'audio/amb_frostbite_wind.mp3',
      'audio/bgm_frostbite_glacier.ogg',
      'audio/bgm_frostbite_glacier.mp3',
    ]) {
      const full = path.join(PUBLIC_DIR, rel);
      expect(fs.existsSync(full)).toBe(true);
      expect(fs.statSync(full).size).toBeGreaterThan(rel.includes('bgm_') ? 10000 : 1024);
    }

    const tpl = STARTER_TEMPLATES.find((t) => t.id === 'frostbite_glacier_peaks');
    expect(tpl).toBeDefined();
    expect(tpl!.level.biome).toBe('frostbite_glacier');
    expect(tpl!.level.fluid).toBe('ice_chasm');
    expect(tpl!.level.world).toBe(6);
    expect(tpl!.level.phaseCode).toBe('6-1');

    const physics = PhysicsWorld.createSync(tpl!.level);
    const valRes = validateAndResolveWorldVolumes(tpl!.level, physics);
    expect(valRes.overlaps.length).toBe(0);
    expect(valRes.reachabilityIssues.length).toBe(0);
    physics.dispose();

    const decoded = await decodeLevelShareCode(await encodeLevelShareCode(tpl!.level));
    expect(decoded.biome).toBe('frostbite_glacier');
    expect(resolveLevelFluidKind(decoded)).toBe('ice_chasm');
    expect(decoded.platforms.some((p) => p.material === 'ice')).toBe(true);
    expect(decoded.platforms.some((p) => p.material === 'snow')).toBe(true);

    const assertFiniteGeo = (geo: THREE.BufferGeometry) => {
      const pos = geo.attributes.position;
      expect(pos.count).toBeGreaterThan(0);
      for (let i = 0; i < pos.array.length; i++) {
        expect(Number.isFinite(pos.array[i])).toBe(true);
      }
    };

    const pairs = [
      buildGlacierPeakProto({}),
      buildFrostedPineProto({}),
      buildGlacierCrystalClusterProto(),
      buildGlacierIcicleClusterProto(),
      buildGlacierIceFloeProto(),
      buildGlacierRuneArchProto({}),
      buildGlacierAxeArchProto({}),
    ];
    for (const pair of pairs) {
      assertFiniteGeo(pair.geometry);
      pair.geometry.dispose();
      pair.material.dispose();
    }
    const icePlatGeo = buildGlacierIcePlatformGeo(3.0, 0.45);
    assertFiniteGeo(icePlatGeo);
    icePlatGeo.dispose();
    const aurora = buildGlacierAuroraRibbonMesh(48);
    assertFiniteGeo(aurora.mesh.geometry);
    expect(aurora.texture.wrapS).toBe(THREE.RepeatWrapping);
    const gParams = (aurora.mesh.geometry as THREE.PlaneGeometry).parameters;
    expect(gParams.width).toBeGreaterThanOrEqual(48 + 72);
    const gImg = aurora.texture.image as { data: Uint8Array; width: number; height: number };
    for (let x = 0; x < gImg.width; x++) {
      expect(gImg.data[(0 * gImg.width + x) * 4 + 3]).toBe(0);
      expect(gImg.data[((gImg.height - 1) * gImg.width + x) * 4 + 3]).toBe(0);
    }
    aurora.mesh.geometry.dispose();
    (aurora.mesh.material as THREE.Material).dispose();
    aurora.texture.dispose();

    // Low-friction glacier ice preserves significantly higher glide velocity than packed snow after release
    const runGlide = (surface: 'ice' | 'snow') => {
      const lvl = createBlankLevel({ id: 'glide_' + surface });
      lvl.biome = 'frostbite_glacier';
      lvl.floor_gaps = [];
      lvl.platforms = [{ x: 0, tile_height: 1, tile_width: 8, surface: 'terrace', material: surface }];
      const sc = new THREE.Scene();
      const ph = PhysicsWorld.createSync(lvl);
      const pl = new MangoPlayer(sc);
      pl.configureLevel(lvl);
      pl.setPhysicsWorld(ph);
      pl.wx = 64;
      pl.wy = platformTopY(1) - 32;
      pl.vx = 180;
      pl.onGround = true;
      pl.wasOnGround = true;
      for (let f = 0; f < 10; f++) {
        pl.step(0.016, { left: false, right: false } as any, null);
      }
      const vxAfter = pl.vx;
      ph.dispose();
      pl.dispose();
      return vxAfter;
    };
    expect(runGlide('ice')).toBeGreaterThan(runGlide('snow') + 30);
  });

  test('World 7 Starlight Whimsy ships PBR textures, audio stems, finite celestial kit & springy velvet physics', async () => {
    const texDir = path.resolve(import.meta.dir, '../public/textures');
    for (const f of [
      'whimsy_cap_albedo.webp',
      'whimsy_cap_normal.webp',
      'whimsy_cap_rough.webp',
      'whimsy_cliff_albedo.webp',
      'whimsy_cliff_normal.webp',
    ]) {
      expect(fs.existsSync(path.join(texDir, f))).toBe(true);
    }

    const audDir = path.resolve(import.meta.dir, '../public/audio');
    for (const stem of ['amb_whimsy_chimes', 'bgm_whimsy_dreamscape']) {
      expect(SOUND_STEMS).not.toContain(stem as any);
      expect(BIOME_AUDIO_STEMS).toContain(stem as any);
      expect(fs.existsSync(path.join(audDir, `${stem}.ogg`))).toBe(true);
      expect(fs.existsSync(path.join(audDir, `${stem}.mp3`))).toBe(true);
    }
    expect(BIOME_THEMES.starlight_whimsy.audio.bgmStems).toEqual(['bgm_whimsy_dreamscape']);
    expect(BIOME_THEMES.starlight_whimsy.audio.ambienceStem).toBe('amb_whimsy_chimes');

    const tpl = STARTER_TEMPLATES.find((t) => t.id === 'starlight_dreamspire');
    expect(tpl).toBeDefined();
    expect(tpl!.level.biome).toBe('starlight_whimsy');
    expect(tpl!.level.difficulty).toBe(5);
    expect(tpl!.level.screen_count).toBe(8);
    expect(resolveLevelFluidKind(tpl!.level)).toBe('starlight_nebula');

    const w7Physics = PhysicsWorld.createSync(tpl!.level);
    const w7ValRes = validateAndResolveWorldVolumes(tpl!.level, w7Physics);
    expect(w7ValRes.overlaps.length).toBe(0);
    expect(w7ValRes.reachabilityIssues.length).toBe(0);
    w7Physics.dispose();

    const encoded = await encodeLevelShareCode(tpl!.level);
    const decoded = await decodeLevelShareCode(encoded);
    expect(decoded.biome).toBe('starlight_whimsy');
    expect(resolveLevelFluidKind(decoded)).toBe('starlight_nebula');

    const assertFiniteGeo = (geo: THREE.BufferGeometry) => {
      const pos = geo.attributes.position;
      expect(pos.count).toBeGreaterThan(0);
      for (let i = 0; i < pos.array.length; i++) {
        expect(Number.isFinite(pos.array[i])).toBe(true);
      }
    };
    const pairs = [
      buildWhimsyCrescentSpireProto({}),
      buildWhimsyOrreryRingProto(),
      buildWhimsyDreamTreeProto({}),
      buildWhimsyStarLanternProto(),
      buildWhimsyFloatingIsleProto({}),
      buildWhimsyRimStarProto(),
      buildWhimsyAxeArchProto({}),
      buildWhimsyCrownPortalProto({}),
    ];
    for (const pair of pairs) {
      assertFiniteGeo(pair.geometry);
      pair.geometry.dispose();
      pair.material.dispose();
    }
    const platGeo = buildWhimsyStarPlatformGeo(3.0, 0.45);
    assertFiniteGeo(platGeo);
    platGeo.dispose();
    const aurora = buildWhimsyAuroraRibbonMesh(66);
    assertFiniteGeo(aurora.mesh.geometry);
    expect(aurora.texture.wrapS).toBe(THREE.RepeatWrapping);
    const wParams = (aurora.mesh.geometry as THREE.PlaneGeometry).parameters;
    expect(wParams.width).toBeGreaterThanOrEqual(66 + 72);
    const wImg = aurora.texture.image as { data: Uint8Array; width: number; height: number };
    for (let x = 0; x < wImg.width; x++) {
      expect(wImg.data[(0 * wImg.width + x) * 4 + 3]).toBe(0);
      expect(wImg.data[((wImg.height - 1) * wImg.width + x) * 4 + 3]).toBe(0);
    }
    aurora.mesh.geometry.dispose();
    (aurora.mesh.material as THREE.Material).dispose();
    aurora.texture.dispose();

    // Velvet starlight offers punchier acceleration & higher bounce restitution than meadow grass
    const runAccel = (surface: 'starlight' | 'grass') => {
      const lvl = createBlankLevel({
        screen_count: 4,
        biome: surface === 'starlight' ? 'starlight_whimsy' : 'sunpetal_meadow',
        floor_gaps: [],
        platforms: [{ x: 0, tile_height: 1, tile_width: 8, surface: 'terrace', material: surface }],
      });
      const sc = new THREE.Scene();
      const ph = PhysicsWorld.createSync(lvl);
      const pl = new MangoPlayer(sc);
      pl.configureLevel(lvl);
      pl.setPhysicsWorld(ph);
      pl.wx = 64;
      pl.wy = platformTopY(1) - 32;
      pl.vx = 0;
      pl.onGround = true;
      pl.wasOnGround = true;
      for (let f = 0; f < 6; f++) {
        pl.step(0.016, { left: false, right: true } as any, null);
      }
      const vxAfter = pl.vx;
      ph.dispose();
      pl.dispose();
      return vxAfter;
    };
    expect(SURFACE_PHYSICS.starlight.bounceRestitution).toBe(0.28);
    expect(runAccel('starlight')).toBeGreaterThan(runAccel('grass'));
  });

  test('resolveSurfaceParticleStyle covers all 10 surface materials with distinct biome palettes and safe fallback', () => {
    const primaryDustSet = new Set<number>();
    const glintSet = new Set<number>();
    for (const id of VALID_SURFACE_MATERIALS) {
      expect(SURFACE_FLECK_STYLES[id]).toBeDefined();
      const style = resolveSurfaceParticleStyle(id);
      expect(style.dustPalette.length).toBeGreaterThanOrEqual(3);
      expect(style.fleckPalette.length).toBeGreaterThanOrEqual(3);
      expect(style.crumblePalette.length).toBeGreaterThanOrEqual(3);
      expect(Number.isFinite(style.glintColor)).toBe(true);
      expect(Number.isFinite(style.shockColor)).toBe(true);
      primaryDustSet.add(style.dustPalette[0]);
      glintSet.add(style.glintColor);
    }
    expect(primaryDustSet.size).toBeGreaterThanOrEqual(7);
    expect(glintSet.size).toBeGreaterThanOrEqual(7);
    expect(resolveSurfaceParticleStyle('lava_crust').shockColor).not.toBe(
      resolveSurfaceParticleStyle('grass').shockColor
    );
    expect(resolveSurfaceParticleStyle('ice').fleckPalette).not.toEqual(
      resolveSurfaceParticleStyle('leaf').fleckPalette
    );
    expect(resolveSurfaceParticleStyle('starlight').shockColor).not.toBe(
      resolveSurfaceParticleStyle('cloud').shockColor
    );
    // Safe fallback for unknown surface strings
    const fb = resolveSurfaceParticleStyle('unknown_surface');
    const grass = resolveSurfaceParticleStyle('grass');
    expect(fb.dustPalette).toEqual(grass.dustPalette);
    expect(fb.fleckPalette).toEqual(grass.fleckPalette);
    expect(fb.shockColor).toBe(grass.shockColor);
  });
});
