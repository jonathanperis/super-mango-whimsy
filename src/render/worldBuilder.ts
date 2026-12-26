import * as THREE from 'three';
import type { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { assetUrl } from '../core/assetBase';
import { createSharedGltfLoader } from '../core/assetLoader';
import { sharedAssetVault } from '../core/assetVault';
import {
  TILE_SIZE,
  FLOAT_PLATFORM_PIECE_W,
  BRIDGE_TILE_W,
  FLOOR_Y,
  FLOOR_GAP_W,
  MAX_FLUID_GAPS,
  wx,
  wy,
  wsize,
  platformTopY,
  worldWidthPx,
  effectiveSpawn,
} from '../level/coordinates';
import type { LevelData, LightingPreset, RailData } from '../level/types';
import {
  getBiomeAssetManifest,
  getBiomeTheme,
  resolveLevelBiomeId,
  resolveLevelFluidKind,
  type BiomeId,
  type BiomeThemeSpec,
} from '../themes/registry';
import {
  applyStylizedClayShading,
  applyWonderStylizedShading,
  createBackdropClayMaterial,
  LIGHTING_PRESETS,
} from './dioramaScene';
import { createWaterMesh, createValleyRiverMesh } from './waterShader';
import { sharedInteractionField } from './interactionField';
import { sharedLocalLightManager, type LocalLightDescriptor } from './localLights';
import { buildTrackRails3D } from '../gameplay/entities/tracks';
import {
  buildCanopyArchTreeProto,
  buildCanopyCreepingRootProto,
  buildCanopyDistantGroveProto,
  buildCanopyForegroundFernProto,
  buildCanopyGnarledRootGeo,
  buildCanopyMossBoulderProto,
  buildCanopyOverstoryBoughProto,
  buildCanopyRimLeafPetalGeo,
  buildCanopyUnderstoryRidgeProto,
  buildCanopyWoodlandArchProto,
  buildCliffMossLedgeGeo,
  enqueueCanopyGladeBackdrop,
} from './biomes/canopyGlade';
import {
  buildBasaltRuneArchProto,
  buildCharredStumpProto,
  buildLavaVentChimneyProto,
  buildObsidianCrystalProto,
  buildScorchedTuftProto,
  buildThermalUpdraftMesh,
  buildVolcanicAxeArchProto,
  buildVolcanicBasaltRidgeProto,
  buildVolcanicBoulderProto,
  buildVolcanicCalderaPeakProto,
  buildVolcanicCliffOutcropProto,
  disposeMagmaBasaltCaches,
  enqueueMagmaBasaltBackdrop,
  type MagmaProtoPair,
} from './biomes/magmaBasalt';
import {
  buildCloudArchProto,
  buildFloatingLanternKiteProto,
  buildSkyCloudBankProto,
  buildSkyCloudDeckGeo,
  buildSkyIsleBgProto,
  buildSkyRuinPillarProto,
  buildSkyWindRibbonMesh,
  buildWindVanePinwheelProto,
  disposeCloudspireSkywayCaches,
  enqueueCloudspireBackdrop,
  type CloudspireProtoPair,
} from './biomes/cloudspireSkyway';
import {
  buildCastleAxeArchProto,
  buildCastleBannerProto,
  buildCastleChainHangProto,
  buildCastleColonnadeArchProto,
  buildCastleColonnadeClosingPierProto,
  buildCastleLancetGlowProto,
  buildCastleTorchHaloProto,
  buildIronPortcullisArchProto,
  buildWallBrazierTorchProto,
  disposeObsidianKeepCaches,
  enqueueObsidianKeepBackdrop,
  type ObsidianProtoPair,
} from './biomes/obsidianKeep';
import {
  buildFrostedPineProto,
  buildGlacierAuroraRibbonMesh,
  buildGlacierAxeArchProto,
  buildGlacierCrystalClusterProto,
  buildGlacierIceFloeProto,
  buildGlacierIcicleClusterProto,
  buildGlacierPeakProto,
  buildGlacierRuneArchProto,
  disposeFrostbiteGlacierCaches,
  enqueueFrostbiteGlacierBackdrop,
  type GlacierProtoPair,
} from './biomes/frostbiteGlacier';
import {
  buildWhimsyAuroraRibbonMesh,
  buildWhimsyAxeArchProto,
  buildWhimsyCrescentSpireProto,
  buildWhimsyCrownPortalProto,
  buildWhimsyCrystalClusterProto,
  buildWhimsyDreamTreeProto,
  buildWhimsyFloatingIsleProto,
  buildWhimsyOrreryRingProto,
  buildWhimsyRimStarProto,
  buildWhimsyStarBrazierProto,
  buildWhimsyStarLanternProto,
  disposeStarlightWhimsyCaches,
  enqueueStarlightWhimsyBackdrop,
  type WhimsyProtoPair,
} from './biomes/starlightWhimsy';
import {
  FRONT_LANE_Z,
  isTerracePlatform,
  LADDER_FRONT_Z,
  PILLAR_TOP_Z,
  PILLAR_VISUAL_FRONT_Z,
  PILLAR_Z_CENTER,
  VINE_ROPE_FRONT_Z,
} from '../physics/physicsWorld';

/**
 * Full InstancedMesh Pixar / Nintendo Alpine miniature clay diorama world builder:
 * - Draco-compressed Blender 5.3 GLBs via `createSharedGltfLoader`
 * - Lean WebP clay micro-relief textures (`clay_normal.webp` + `clay_bump.webp`)
 * - Full `THREE.InstancedMesh` batching for 6-row terrain, valley cliffs, pines,
 *   flora, dual-variant mountains, riveted rails, and sculpted climbables
 * - Interactive player-reactive foliage & vine bending (`updateFoliagePlayer`)
 * - Volumetric canyon sun shafts, drifting valley mist, fluttering butterflies,
 *   drifting spring petals, spinning waterwheels, bobbing lilypads & signpost
 * - Leak-free `world.dispose()`
 */

const FLOOR_Z_CENTER = 0.08;
const FLOOR_SCALE_Z = 1.18;
const TIER_A_Z_CENTER = -1.42;
const TIER_A_SCALE_Z = 1.06;
const PLATFORM_Z_CENTER = FLOOR_Z_CENTER - 0.014;
const PLATFORM_SCALE_Z = FLOOR_SCALE_Z - 0.02;
// Recessed climbable pillars (`surface: 'pillar'`): centered at PILLAR_Z_CENTER (-0.34), scaleZ=0.56 so
// grass_cap_single (±0.819 * 0.56 = ±0.459) spans z=[-0.799..+0.119], 1:1 flush with PhysicsWorld [+0.12] front face!
const PILLAR_RENDER_Z_CENTER = PILLAR_Z_CENTER;
const PILLAR_RENDER_SCALE_Z = 0.56;
const GRASS_CAP_TOP_OFFSET = 0.045;
const RAIL_Z = -0.22;
const LADDER_Z = LADDER_FRONT_Z;
const VINE_ROPE_Z = VINE_ROPE_FRONT_Z;
const WATER_SURFACE_Y = 0.72;
const WATER_BODY_H = 5.8;

const RAIL_TILE_W = 16;
const LADDER_W = 16;
const LADDER_H = 22;
const LADDER_STEP = 8;
const VINE_W = 16;
const VINE_H = 32;
const VINE_STEP = 19;
const ROPE_W = 16;
const ROPE_H = 36;
const ROPE_STEP = 23;

const WORLD_BASE_MODELS = [
  'waterfall_rocks',
  'meadow_bush',
  'flower_cluster',
  'tree_round_canopy',
  'hill_mound_striped',
  'stone_arch',
  'mountain_alpine',
  'pine_tree',
  'cloud_puff',
  'fg_fern_frond',
  'mushroom_tan',
  'mushroom_red',
  'grass_tuft',
  'pebble',
  'wooden_fence',
  'signpost',
  'waterwheel',
  'butterfly',
  'lilypad',
] as const;

export interface RailTilePx {
  x: number;
  y: number;
}

export interface BuiltRail {
  layout: string;
  x: number;
  y: number;
  w: number;
  h: number;
  end_cap: number;
  closed: boolean;
  tiles: RailTilePx[];
  count: number;
  samplePx: (t: number) => { x: number; y: number };
}

export interface WorldFoliageHandles {
  windUniform: { value: number };
  playerUniform: { value: THREE.Vector4 };
  playerVelUniform: { value: THREE.Vector3 };
  impulseUniform: { value: THREE.Vector4 };
  prevWindTime: number;
  swayingVines: THREE.Group[];
  mistMaterials: THREE.ShaderMaterial[];
}

export interface WaterGapAnchor {
  x: number;
  y: number;
  z: number;
  width: number;
}

export interface SandboxWorldHandle {
  worldGroup: THREE.Group;
  clouds: THREE.Object3D[];
  waterMeshes: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>[];
  waterGapAnchors: WaterGapAnchor[];
  railsData: BuiltRail[];
  worldW3d: number;
  biome: string;
  foliageHandles: WorldFoliageHandles;
  updateFoliage: (t: number) => void;
  updateFoliagePlayer: (x: number, y: number, z: number, speed?: number, vx?: number, vy?: number) => void;
  triggerFoliageImpulse: (x3: number, y3: number, z3?: number, strength?: number) => void;
  updateSetpieces: (t: number, focusX?: number | null, cullHalfWidth?: number) => void;
  setViewportAspect: (aspect: number) => void;
  dispose: () => void;
}

interface ClayTextures {
  clayNormal: THREE.Texture | null;
  clayBump: THREE.Texture | null;
  clayRoughMap: THREE.CanvasTexture | null;
  grassRoughMap: THREE.CanvasTexture | null;
  grassTurfAlbedo: THREE.Texture | null;
  grassTurfNormal: THREE.Texture | null;
  grassTurfRough: THREE.Texture | null;
  terracottaAlbedo: THREE.Texture | null;
  terracottaNormal: THREE.Texture | null;
  terracottaRough: THREE.Texture | null;
  organicEarthAlbedo: THREE.Texture | null;
  organicEarthNormal: THREE.Texture | null;
  organicEarthRough: THREE.Texture | null;
  carvedWoodAlbedo: THREE.Texture | null;
  carvedWoodNormal: THREE.Texture | null;
  carvedWoodRough: THREE.Texture | null;
  mossyStoneAlbedo: THREE.Texture | null;
  mossyStoneNormal: THREE.Texture | null;
  mossyStoneRough: THREE.Texture | null;
  riverBouldersAlbedo: THREE.Texture | null;
  riverBouldersNormal: THREE.Texture | null;
  riverBouldersRough: THREE.Texture | null;
  meadowFloraAtlas: THREE.Texture | null;
  feltWoolAlbedo: THREE.Texture | null;
  feltWoolNormal: THREE.Texture | null;
  chiseledMountainNormal: THREE.Texture | null;
  heroPropsAtlas: THREE.Texture | null;
  heroPropsAtlasNormal: THREE.Texture | null;
  heroPropsAtlasMask: THREE.Texture | null;
  canopyLeafAlbedo?: THREE.Texture | null;
  canopyLeafNormal?: THREE.Texture | null;
  canopyLeafRough?: THREE.Texture | null;
  canopyBarkAlbedo?: THREE.Texture | null;
  canopyBarkNormal?: THREE.Texture | null;
  basaltCapAlbedo?: THREE.Texture | null;
  basaltCapNormal?: THREE.Texture | null;
  basaltCapRough?: THREE.Texture | null;
  basaltCliffAlbedo?: THREE.Texture | null;
  basaltCliffNormal?: THREE.Texture | null;
  cloudTurfAlbedo?: THREE.Texture | null;
  cloudTurfNormal?: THREE.Texture | null;
  cloudTurfRough?: THREE.Texture | null;
  limestoneCliffAlbedo?: THREE.Texture | null;
  limestoneCliffNormal?: THREE.Texture | null;
  castleBrickAlbedo?: THREE.Texture | null;
  castleBrickNormal?: THREE.Texture | null;
  castleBrickRough?: THREE.Texture | null;
  castleCapAlbedo?: THREE.Texture | null;
  castleCapNormal?: THREE.Texture | null;
  glacierSnowAlbedo?: THREE.Texture | null;
  glacierSnowNormal?: THREE.Texture | null;
  glacierSnowRough?: THREE.Texture | null;
  glacierCliffAlbedo?: THREE.Texture | null;
  glacierCliffNormal?: THREE.Texture | null;
  whimsyCapAlbedo?: THREE.Texture | null;
  whimsyCapNormal?: THREE.Texture | null;
  whimsyCapRough?: THREE.Texture | null;
  whimsyCliffAlbedo?: THREE.Texture | null;
  whimsyCliffNormal?: THREE.Texture | null;
  // Optional Steam HD Poisson-integrated height maps (null on Web)
  terracottaHeight?: THREE.Texture | null;
  organicEarthHeight?: THREE.Texture | null;
  carvedWoodHeight?: THREE.Texture | null;
  mossyStoneHeight?: THREE.Texture | null;
  riverBouldersHeight?: THREE.Texture | null;
  castleBrickHeight?: THREE.Texture | null;
  castleCapHeight?: THREE.Texture | null;
  basaltCliffHeight?: THREE.Texture | null;
  basaltCapHeight?: THREE.Texture | null;
  limestoneCliffHeight?: THREE.Texture | null;
  glacierCliffHeight?: THREE.Texture | null;
  whimsyCliffHeight?: THREE.Texture | null;
  canopyBarkHeight?: THREE.Texture | null;
}

interface Disposable {
  dispose: () => void;
}

// Deterministic integer hash -> [0, 1)
function hashUnit(seed: number, a: number, b: number): number {
  let h =
    (Math.imul(seed | 0, 374761393) +
      Math.imul(a | 0, 668265263) +
      Math.imul(b | 0, 2147483647)) |
    0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h = (h ^ (h >>> 16)) >>> 0;
  return h / 4294967296;
}

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function extractLightingPresetKey(raw: unknown): LightingPreset {
  const key =
    typeof raw === 'string'
      ? raw
      : typeof (raw as { id?: unknown; name?: unknown } | null)?.id === 'string'
        ? (raw as { id: string }).id
        : typeof (raw as { name?: unknown } | null)?.name === 'string'
          ? (raw as { name: string }).name
          : 'sunny';
  return key in LIGHTING_PRESETS ? (key as LightingPreset) : 'sunny';
}

function getLightingMoodWarmth(presetKey: LightingPreset): number {
  if (presetKey === 'golden_hour') return 1.0;
  if (presetKey === 'alpenglow_sunset') return 0.95;
  if (presetKey === 'twilight_dusk') return 0.45;
  if (presetKey === 'misty_dawn') return 0.25;
  return 0.0;
}

export interface HeroPropsAtlasPair {
  albedo: THREE.Texture | null;
  normal: THREE.Texture | null;
  mask?: THREE.Texture | null;
}

/**
 * Deduplicated loader for Stage 4A 2x2 `hero_props_atlas{,_normal}.webp` shared across
 * `worldBuilder.ts` (signpost, waterwheel, rope_segment) and `entities/` (float_platform,
 * bridge_plank, bridge_post, bridge catenary ropes) so only 1 network fetch & 1 GPU upload occur.
 */
export function loadSharedHeroPropsAtlas(texLoader: THREE.TextureLoader): Promise<HeroPropsAtlasPair> {
  return sharedAssetVault.acquireHeroPropsAtlas(texLoader).then(({ albedo, normal, mask }) => ({
    albedo,
    normal,
    mask,
  }));
}

export function clearSharedHeroPropsAtlasCache(_texLoader?: THREE.TextureLoader | null): void {
  // Ref-counted cleanup is owned by `sharedAssetVault`.
}

async function loadClayTextures(
  texLoader: THREE.TextureLoader,
  biomeId: BiomeId = 'sunpetal_meadow',
  needsLeafPbr = false,
  needsLavaCrustPbr = false,
  needsCloudPbr = false,
  needsCastlePbr = false,
  needsGlacierPbr = false,
  needsWhimsyPbr = false
): Promise<{
  textures: ClayTextures;
  acquiredKeys: string[];
}> {
  const acquiredKeys: string[] = [];
  const grabTex = async (
    relPath: string,
    opts: { repeatX?: number; repeatY?: number; srgb?: boolean; clampToEdge?: boolean; flipY?: boolean } = {}
  ): Promise<THREE.Texture | null> => {
    const res = await sharedAssetVault.acquireTexture(texLoader, assetUrl(relPath), opts);
    acquiredKeys.push(res.key);
    return res.texture;
  };
  const grabHeight = async (
    relAlbedoPath: string,
    opts: { repeatX?: number; repeatY?: number } = {}
  ): Promise<THREE.Texture | null> => {
    const res = await sharedAssetVault.acquireOptionalHeightTexture(assetUrl(relAlbedoPath), opts);
    if (res.key) acquiredKeys.push(res.key);
    return res.texture;
  };
  const assetManifest = getBiomeAssetManifest(biomeId);
  const [
    grassTurfAlbedo,
    grassTurfNormal,
    grassTurfRough,
    terracottaAlbedo,
    terracottaNormal,
    terracottaRough,
    organicEarthAlbedo,
    organicEarthNormal,
    organicEarthRough,
    carvedWoodAlbedo,
    carvedWoodNormal,
    carvedWoodRough,
    mossyStoneAlbedo,
    mossyStoneNormal,
    mossyStoneRough,
    riverBouldersAlbedo,
    riverBouldersNormal,
    riverBouldersRough,
    meadowFloraAtlas,
    feltWoolAlbedo,
    feltWoolNormal,
    chiseledMountainNormal,
    heroPropsAtlasSet,
  ] = await Promise.all([
    grabTex('textures/grass_turf_albedo.webp', { repeatX: 1.5, repeatY: 1.5, srgb: true }),
    grabTex('textures/grass_turf_normal.webp', { repeatX: 1.5, repeatY: 1.5 }),
    grabTex('textures/grass_turf_rough.webp', { repeatX: 1.5, repeatY: 1.5 }),
    grabTex('textures/terracotta_clay_albedo.webp', { repeatX: 1.0, repeatY: 1.0, srgb: true }),
    grabTex('textures/terracotta_clay_normal.webp', { repeatX: 1.0, repeatY: 1.0 }),
    grabTex('textures/terracotta_clay_rough.webp', { repeatX: 1.0, repeatY: 1.0 }),
    grabTex('textures/organic_earth_albedo.webp', { repeatX: 1.0, repeatY: 1.0, srgb: true }),
    grabTex('textures/organic_earth_normal.webp', { repeatX: 1.0, repeatY: 1.0 }),
    grabTex('textures/organic_earth_rough.webp', { repeatX: 1.0, repeatY: 1.0 }),
    grabTex('textures/carved_wood_albedo.webp', { repeatX: 1.0, repeatY: 1.0, srgb: true }),
    grabTex('textures/carved_wood_normal.webp', { repeatX: 1.0, repeatY: 1.0 }),
    grabTex('textures/carved_wood_rough.webp', { repeatX: 1.0, repeatY: 1.0 }),
    grabTex('textures/mossy_stone_albedo.webp', { repeatX: 1.0, repeatY: 1.0, srgb: true }),
    grabTex('textures/mossy_stone_normal.webp', { repeatX: 1.0, repeatY: 1.0 }),
    grabTex('textures/mossy_stone_rough.webp', { repeatX: 1.0, repeatY: 1.0 }),
    grabTex('textures/river_boulders_albedo.webp', { repeatX: 1.0, repeatY: 1.0, srgb: true }),
    grabTex('textures/river_boulders_normal.webp', { repeatX: 1.0, repeatY: 1.0 }),
    grabTex('textures/river_boulders_rough.webp', { repeatX: 1.0, repeatY: 1.0 }),
    assetManifest.usesMeadowFloraAtlas
      ? grabTex('textures/meadow_flora_atlas.webp', { clampToEdge: true, flipY: true, repeatX: 1, repeatY: 1, srgb: true })
      : Promise.resolve(null),
    assetManifest.usesFeltWool
      ? grabTex('textures/felt_wool_albedo.webp', { repeatX: 1.7, repeatY: 1.7, srgb: true })
      : Promise.resolve(null),
    assetManifest.usesFeltWool
      ? grabTex('textures/felt_wool_normal.webp', { repeatX: 1.7, repeatY: 1.7 })
      : Promise.resolve(null),
    grabTex('textures/chiseled_mountain_normal.webp', { repeatX: 1.5, repeatY: 1.5 }),
    sharedAssetVault.acquireHeroPropsAtlas(texLoader),
  ]);
  for (const k of heroPropsAtlasSet.keys) acquiredKeys.push(k);
  const loadCanopyKit = biomeId === 'canopy_glade' || needsLeafPbr;
  let canopyLeafAlbedo: THREE.Texture | null = null;
  let canopyLeafNormal: THREE.Texture | null = null;
  let canopyLeafRough: THREE.Texture | null = null;
  let canopyBarkAlbedo: THREE.Texture | null = null;
  let canopyBarkNormal: THREE.Texture | null = null;
  if (loadCanopyKit) {
    [
      canopyLeafAlbedo,
      canopyLeafNormal,
      canopyLeafRough,
      canopyBarkAlbedo,
      canopyBarkNormal,
    ] = await Promise.all([
      grabTex('textures/canopy_leaf_albedo.webp', { repeatX: 1.5, repeatY: 1.5, srgb: true }),
      grabTex('textures/canopy_leaf_normal.webp', { repeatX: 1.5, repeatY: 1.5 }),
      grabTex('textures/canopy_leaf_rough.webp', { repeatX: 1.5, repeatY: 1.5 }),
      grabTex('textures/canopy_bark_albedo.webp', { repeatX: 1.2, repeatY: 2.0, srgb: true }),
      grabTex('textures/canopy_bark_normal.webp', { repeatX: 1.2, repeatY: 2.0 }),
    ]);
  }
  const loadBasaltKit = biomeId === 'magma_basalt' || needsLavaCrustPbr;
  let basaltCapAlbedo: THREE.Texture | null = null;
  let basaltCapNormal: THREE.Texture | null = null;
  let basaltCapRough: THREE.Texture | null = null;
  let basaltCliffAlbedo: THREE.Texture | null = null;
  let basaltCliffNormal: THREE.Texture | null = null;
  if (loadBasaltKit) {
    [
      basaltCapAlbedo,
      basaltCapNormal,
      basaltCapRough,
      basaltCliffAlbedo,
      basaltCliffNormal,
    ] = await Promise.all([
      grabTex('textures/basalt_cap_albedo.webp', { repeatX: 1.35, repeatY: 1.35, srgb: true }),
      grabTex('textures/basalt_cap_normal.webp', { repeatX: 1.35, repeatY: 1.35 }),
      grabTex('textures/basalt_cap_rough.webp', { repeatX: 1.35, repeatY: 1.35 }),
      grabTex('textures/basalt_cliff_albedo.webp', { repeatX: 1.15, repeatY: 1.25, srgb: true }),
      grabTex('textures/basalt_cliff_normal.webp', { repeatX: 1.15, repeatY: 1.25 }),
    ]);
  }
  const loadSkywayKit = biomeId === 'cloudspire_skyway' || needsCloudPbr;
  let cloudTurfAlbedo: THREE.Texture | null = null;
  let cloudTurfNormal: THREE.Texture | null = null;
  let cloudTurfRough: THREE.Texture | null = null;
  let limestoneCliffAlbedo: THREE.Texture | null = null;
  let limestoneCliffNormal: THREE.Texture | null = null;
  if (loadSkywayKit) {
    [
      cloudTurfAlbedo,
      cloudTurfNormal,
      cloudTurfRough,
      limestoneCliffAlbedo,
      limestoneCliffNormal,
    ] = await Promise.all([
      grabTex('textures/cloud_turf_albedo.webp', { repeatX: 1.2, repeatY: 1.2, srgb: true }),
      grabTex('textures/cloud_turf_normal.webp', { repeatX: 1.2, repeatY: 1.2 }),
      grabTex('textures/cloud_turf_rough.webp', { repeatX: 1.2, repeatY: 1.2 }),
      grabTex('textures/limestone_cliff_albedo.webp', { repeatX: 1.15, repeatY: 1.25, srgb: true }),
      grabTex('textures/limestone_cliff_normal.webp', { repeatX: 1.15, repeatY: 1.25 }),
    ]);
  }
  const loadCastleKit = biomeId === 'obsidian_keep' || needsCastlePbr;
  let castleBrickAlbedo: THREE.Texture | null = null;
  let castleBrickNormal: THREE.Texture | null = null;
  let castleBrickRough: THREE.Texture | null = null;
  let castleCapAlbedo: THREE.Texture | null = null;
  let castleCapNormal: THREE.Texture | null = null;
  if (loadCastleKit) {
    [
      castleBrickAlbedo,
      castleBrickNormal,
      castleBrickRough,
      castleCapAlbedo,
      castleCapNormal,
    ] = await Promise.all([
      grabTex('textures/castle_brick_albedo.webp', { repeatX: 1.0, repeatY: 1.0, srgb: true }),
      grabTex('textures/castle_brick_normal.webp', { repeatX: 1.0, repeatY: 1.0 }),
      grabTex('textures/castle_brick_rough.webp', { repeatX: 1.0, repeatY: 1.0 }),
      grabTex('textures/castle_cap_albedo.webp', { repeatX: 1.25, repeatY: 1.25, srgb: true }),
      grabTex('textures/castle_cap_normal.webp', { repeatX: 1.25, repeatY: 1.25 }),
    ]);
  }
  const loadGlacierKit = biomeId === 'frostbite_glacier' || needsGlacierPbr;
  let glacierSnowAlbedo: THREE.Texture | null = null;
  let glacierSnowNormal: THREE.Texture | null = null;
  let glacierSnowRough: THREE.Texture | null = null;
  let glacierCliffAlbedo: THREE.Texture | null = null;
  let glacierCliffNormal: THREE.Texture | null = null;
  if (loadGlacierKit) {
    [
      glacierSnowAlbedo,
      glacierSnowNormal,
      glacierSnowRough,
      glacierCliffAlbedo,
      glacierCliffNormal,
    ] = await Promise.all([
      grabTex('textures/glacier_snow_albedo.webp', { repeatX: 1.4, repeatY: 1.4, srgb: true }),
      grabTex('textures/glacier_snow_normal.webp', { repeatX: 1.4, repeatY: 1.4 }),
      grabTex('textures/glacier_snow_rough.webp', { repeatX: 1.4, repeatY: 1.4 }),
      grabTex('textures/glacier_cliff_albedo.webp', { repeatX: 1.15, repeatY: 1.25, srgb: true }),
      grabTex('textures/glacier_cliff_normal.webp', { repeatX: 1.15, repeatY: 1.25 }),
    ]);
  }
  const loadWhimsyKit = biomeId === 'starlight_whimsy' || needsWhimsyPbr;
  let whimsyCapAlbedo: THREE.Texture | null = null;
  let whimsyCapNormal: THREE.Texture | null = null;
  let whimsyCapRough: THREE.Texture | null = null;
  let whimsyCliffAlbedo: THREE.Texture | null = null;
  let whimsyCliffNormal: THREE.Texture | null = null;
  if (loadWhimsyKit) {
    [
      whimsyCapAlbedo,
      whimsyCapNormal,
      whimsyCapRough,
      whimsyCliffAlbedo,
      whimsyCliffNormal,
    ] = await Promise.all([
      grabTex('textures/whimsy_cap_albedo.webp', { repeatX: 1.35, repeatY: 1.35, srgb: true }),
      grabTex('textures/whimsy_cap_normal.webp', { repeatX: 1.35, repeatY: 1.35 }),
      grabTex('textures/whimsy_cap_rough.webp', { repeatX: 1.35, repeatY: 1.35 }),
      grabTex('textures/whimsy_cliff_albedo.webp', { repeatX: 1.1, repeatY: 1.2, srgb: true }),
      grabTex('textures/whimsy_cliff_normal.webp', { repeatX: 1.1, repeatY: 1.2 }),
    ]);
  }
  const [
    terracottaHeight,
    organicEarthHeight,
    carvedWoodHeight,
    mossyStoneHeight,
    riverBouldersHeight,
    canopyBarkHeight,
    basaltCapHeight,
    basaltCliffHeight,
    limestoneCliffHeight,
    castleBrickHeight,
    castleCapHeight,
    glacierCliffHeight,
    whimsyCliffHeight,
  ] = await Promise.all([
    grabHeight('textures/terracotta_clay_albedo.webp', { repeatX: 1.0, repeatY: 1.0 }),
    grabHeight('textures/organic_earth_albedo.webp', { repeatX: 1.0, repeatY: 1.0 }),
    grabHeight('textures/carved_wood_albedo.webp', { repeatX: 1.0, repeatY: 1.0 }),
    grabHeight('textures/mossy_stone_albedo.webp', { repeatX: 1.0, repeatY: 1.0 }),
    grabHeight('textures/river_boulders_albedo.webp', { repeatX: 1.0, repeatY: 1.0 }),
    loadCanopyKit ? grabHeight('textures/canopy_bark_albedo.webp', { repeatX: 1.2, repeatY: 2.0 }) : Promise.resolve(null),
    loadBasaltKit ? grabHeight('textures/basalt_cap_albedo.webp', { repeatX: 1.35, repeatY: 1.35 }) : Promise.resolve(null),
    loadBasaltKit ? grabHeight('textures/basalt_cliff_albedo.webp', { repeatX: 1.15, repeatY: 1.25 }) : Promise.resolve(null),
    loadSkywayKit ? grabHeight('textures/limestone_cliff_albedo.webp', { repeatX: 1.15, repeatY: 1.25 }) : Promise.resolve(null),
    loadCastleKit ? grabHeight('textures/castle_brick_albedo.webp', { repeatX: 1.0, repeatY: 1.0 }) : Promise.resolve(null),
    loadCastleKit ? grabHeight('textures/castle_cap_albedo.webp', { repeatX: 1.25, repeatY: 1.25 }) : Promise.resolve(null),
    loadGlacierKit ? grabHeight('textures/glacier_cliff_albedo.webp', { repeatX: 1.15, repeatY: 1.25 }) : Promise.resolve(null),
    loadWhimsyKit ? grabHeight('textures/whimsy_cliff_albedo.webp', { repeatX: 1.1, repeatY: 1.2 }) : Promise.resolve(null),
  ]);
  return {
    acquiredKeys,
    textures: {
      clayNormal: null,
      clayBump: null,
      clayRoughMap: null,
      grassRoughMap: null,
      grassTurfAlbedo,
      grassTurfNormal,
      grassTurfRough,
      terracottaAlbedo,
      terracottaNormal,
      terracottaRough,
      organicEarthAlbedo,
      organicEarthNormal,
      organicEarthRough,
      carvedWoodAlbedo,
      carvedWoodNormal,
      carvedWoodRough,
      mossyStoneAlbedo,
      mossyStoneNormal,
      mossyStoneRough,
      riverBouldersAlbedo,
      riverBouldersNormal,
      riverBouldersRough,
      meadowFloraAtlas,
      feltWoolAlbedo,
      feltWoolNormal,
      chiseledMountainNormal,
      heroPropsAtlas: heroPropsAtlasSet.albedo,
      heroPropsAtlasNormal: heroPropsAtlasSet.normal,
      heroPropsAtlasMask: heroPropsAtlasSet.mask,
      canopyLeafAlbedo,
      canopyLeafNormal,
      canopyLeafRough,
      canopyBarkAlbedo,
      canopyBarkNormal,
      basaltCapAlbedo,
      basaltCapNormal,
      basaltCapRough,
      basaltCliffAlbedo,
      basaltCliffNormal,
      cloudTurfAlbedo,
      cloudTurfNormal,
      cloudTurfRough,
      limestoneCliffAlbedo,
      limestoneCliffNormal,
      castleBrickAlbedo,
      castleBrickNormal,
      castleBrickRough,
      castleCapAlbedo,
      castleCapNormal,
      glacierSnowAlbedo,
      glacierSnowNormal,
      glacierSnowRough,
      glacierCliffAlbedo,
      glacierCliffNormal,
      whimsyCapAlbedo,
      whimsyCapNormal,
      whimsyCapRough,
      whimsyCliffAlbedo,
      whimsyCliffNormal,
      terracottaHeight,
      organicEarthHeight,
      carvedWoodHeight,
      mossyStoneHeight,
      riverBouldersHeight,
      castleBrickHeight,
      castleCapHeight,
      basaltCliffHeight,
      basaltCapHeight,
      limestoneCliffHeight,
      glacierCliffHeight,
      whimsyCliffHeight,
      canopyBarkHeight,
    },
  };
}

function cloneSceneWithUniqueMaterials(src: THREE.Object3D): THREE.Group {
  const clone = src.clone(true) as THREE.Group;
  clone.traverse((c: any) => {
    if (!c.isMesh) return;
    if (Array.isArray(c.material)) {
      c.material = c.material.map((m: THREE.Material) => m?.clone?.() ?? m);
    } else if (c.material?.clone) {
      c.material = c.material.clone();
    }
  });
  return clone;
}

async function loadWorldModels(
  gltfLoader: GLTFLoader,
  level?: Partial<LevelData> | null,
  biomeId?: BiomeId | string | null
): Promise<{
  models: Record<string, THREE.Group | null>;
  animations: Record<string, THREE.AnimationClip[]>;
  acquiredUrls: string[];
  vaultModelKeys: Set<string>;
}> {
  const models: Record<string, THREE.Group | null> = {};
  const animations: Record<string, THREE.AnimationClip[]> = {};
  const acquiredUrls: string[] = [];
  const vaultModelKeys = new Set<string>();

  const baseAllowSet = new Set<string>(WORLD_BASE_MODELS);
  const requiredSet = new Set<string>(getBiomeAssetManifest(biomeId).worldBaseModels);
  if (Array.isArray(level?.props)) {
    for (const pp of level.props) {
      if (pp && typeof pp.type === 'string' && baseAllowSet.has(pp.type)) {
        requiredSet.add(pp.type);
      }
    }
  }
  if (Array.isArray(level?.vines) && level.vines.length > 0) requiredSet.add('vine_segment');
  if (Array.isArray(level?.ropes) && level.ropes.length > 0) requiredSet.add('rope_segment');
  if (Array.isArray(level?.bridges) && level.bridges.length > 0) requiredSet.add('bridge_anchor_bracket');
  if (Array.isArray(level?.ladders) && level.ladders.length > 0) {
    requiredSet.add('ladder_rung');
    requiredSet.add('ladder_rail_post');
  }
  const requiredModels: string[] = [...requiredSet];

  const loadOne = async (name: string) => {
    const url = assetUrl(`models/world/${name}.glb`);
    acquiredUrls.push(url);
    try {
      const gltf = await sharedAssetVault.acquireGltf(gltfLoader, url);
      if (gltf?.scene) {
        models[name] = cloneSceneWithUniqueMaterials(gltf.scene);
        vaultModelKeys.add(name);
        if (gltf.animations && gltf.animations.length > 0) {
          animations[name] = gltf.animations;
        }
      } else {
        models[name] = null;
      }
    } catch (err: any) {
      console.warn(`[worldBuilder] fallback mesh for ${name}.glb:`, err?.message || err);
      models[name] = null;
    }
  };

  await Promise.all(requiredModels.map((n) => loadOne(n)));
  return { models, animations, acquiredUrls, vaultModelKeys };
}

// ---- Vertex Color AO & Shader Modifiers -------------------------------------

function promoteBakedAoAttribute(geometry: THREE.BufferGeometry | undefined): void {
  if (!geometry?.attributes) return;
  const c0 = geometry.attributes.color;
  const c1 = geometry.attributes.color_1 || geometry.attributes._color_1;
  if (!c1 || c1.count === 0) return;
  if (!c0 || c0.count === 0) {
    geometry.setAttribute('color', c1);
    return;
  }
  const stride = Math.max(1, Math.floor(c0.count / 64));
  let c0Min = 1.0;
  for (let i = 0; i < c0.count; i += stride) {
    c0Min = Math.min(c0Min, c0.getX(i), c0.getY(i), c0.getZ(i));
  }
  if (c0Min > 0.985) {
    geometry.setAttribute('color', c1);
  }
}

interface WaterGapUniforms {
  xs: { value: Float32Array };
  count: { value: number };
}

function createWaterGapUniforms(gapCentersX: number[]): WaterGapUniforms {
  const arr = new Float32Array(MAX_FLUID_GAPS);
  const count = Math.min(MAX_FLUID_GAPS, gapCentersX.length);
  for (let i = 0; i < count; i++) arr[i] = gapCentersX[i];
  return { xs: { value: arr }, count: { value: count } };
}

let _sharedWhiteClayMap: THREE.DataTexture | null = null;
function getSharedWhiteClayMap(): THREE.DataTexture {
  if (!_sharedWhiteClayMap) {
    _sharedWhiteClayMap = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1, THREE.RGBAFormat);
    _sharedWhiteClayMap.colorSpace = THREE.SRGBColorSpace;
    _sharedWhiteClayMap.needsUpdate = true;
  }
  return _sharedWhiteClayMap;
}

let _sharedFlatNormalMap: THREE.DataTexture | null = null;
function getSharedFlatNormalMap(): THREE.DataTexture {
  if (!_sharedFlatNormalMap) {
    _sharedFlatNormalMap = new THREE.DataTexture(new Uint8Array([128, 128, 255, 255]), 1, 1, THREE.RGBAFormat);
    _sharedFlatNormalMap.needsUpdate = true;
  }
  return _sharedFlatNormalMap;
}

function ensureWhiteVertexColors(geom: THREE.BufferGeometry | null | undefined, forceOverwrite = false): boolean {
  if (!geom?.attributes?.position) return false;
  if (geom.attributes.color && !forceOverwrite) return true;
  const count = geom.attributes.position.count;
  const arr = new Float32Array(count * 3);
  arr.fill(1.0);
  geom.setAttribute('color', new THREE.BufferAttribute(arr, 3));
  return true;
}

interface WindOptions {
  height?: number;
  amp?: number;
  freq?: number;
  reactive?: boolean;
}

/**
 * GPU vertex-shader breeze sway + velocity-biased interactive player meadow wake
 * (`uPlayerPos` = vec4(x, y, z, speed), `uPlayerVel` = vec3(vx, vy, wakeStrength))
 * working seamlessly on both InstancedMesh and regular Meshes!
 */
function applyFoliageWindSway(
  mat: THREE.Material | null | undefined,
  windUniform: { value: number } | null,
  playerUniform: { value: THREE.Vector4 } | null,
  playerVelUniform: { value: THREE.Vector3 } | null,
  impulseUniform: { value: THREE.Vector4 } | null,
  { height = 0.25, amp = 0.03, freq = 2.15, reactive = true }: WindOptions = {}
): void {
  if (!mat || !windUniform) return;
  // Constant program cache key: all wind & Ground-Pound radial impulse params are uniforms (0 extra shaders!)
  const key = 'foliage-wind-react-v3';
  const prevCompile = mat.onBeforeCompile;
  const prevCacheKey = mat.customProgramCacheKey;
  mat.onBeforeCompile = (shader, renderer) => {
    if (typeof prevCompile === 'function') prevCompile.call(mat, shader, renderer);
    shader.uniforms.uWindTime = windUniform;
    shader.uniforms.uPlayerPos = playerUniform || { value: new THREE.Vector4(-999, -999, 0, 0) };
    shader.uniforms.uPlayerVel = playerVelUniform || { value: new THREE.Vector3(0, 0, 0) };
    shader.uniforms.uFoliageImpulse = impulseUniform || { value: new THREE.Vector4(-999, -999, 0, 0) };
    shader.uniforms.uWindHeight = { value: height };
    shader.uniforms.uWindAmp = { value: amp };
    shader.uniforms.uWindFreq = { value: freq };
    shader.uniforms.uReactive = { value: reactive ? 1.0 : 0.0 };
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        [
          '#include <common>',
          'uniform float uWindTime;',
          'uniform vec4 uPlayerPos;',
          'uniform vec3 uPlayerVel;',
          'uniform vec4 uFoliageImpulse;',
          'uniform float uWindHeight;',
          'uniform float uWindAmp;',
          'uniform float uWindFreq;',
          'uniform float uReactive;',
        ].join('\n')
      )
      .replace(
        '#include <begin_vertex>',
        [
          '#include <begin_vertex>',
          '#ifdef USE_INSTANCING',
          '  vec4 wPosWind = modelMatrix * instanceMatrix * vec4(transformed, 1.0);',
          '#else',
          '  vec4 wPosWind = modelMatrix * vec4(transformed, 1.0);',
          '#endif',
          'float wH = clamp(position.y / max(uWindHeight, 0.001), 0.0, 1.0);',
          'float wBend = wH * wH;',
          'float wGust = 0.78 + 0.36 * sin(uWindTime * 0.55 - wPosWind.x * 0.28 + wPosWind.z * 0.16);',
          'float wWave = (sin(uWindTime * uWindFreq + wPosWind.x * 1.45 + wPosWind.z * 0.95)',
          '            + 0.42 * sin(uWindTime * (uWindFreq * 1.73) - wPosWind.x * 2.25 + wPosWind.z * 1.35)) * wGust;',
          'transformed.x += wWave * uWindAmp * wBend;',
          'transformed.z += wWave * (uWindAmp * 0.38) * wBend;',
          'if (uReactive > 0.5) {',
          '  vec3 toBlade = wPosWind.xyz - uPlayerPos.xyz;',
          '  float distXZ = length(vec2(toBlade.x, toBlade.z * 1.15));',
          '  float vGate = 1.0 - smoothstep(0.18, 1.05, abs(toBlade.y));',
          '  float wakeBoost = clamp(0.65 + uPlayerPos.w * 0.32 + uPlayerVel.z * 0.42, 0.65, 1.85);',
          '  float push = (1.0 - smoothstep(0.06, 1.18, distXZ)) * vGate * wakeBoost;',
          '  vec2 pDir = normalize(vec2(toBlade.x, toBlade.z) + vec2(0.0001, 0.0001));',
          '  // Velocity-reactive spring bend + lively trailing meadow rustle!',
          '  float velLean = clamp(uPlayerVel.x * 0.17, -0.34, 0.34);',
          '  float springHarm = sin(uWindTime * 16.0 - distXZ * 5.5 + wPosWind.x * 7.0) * 0.045 * uPlayerVel.z;',
          '  transformed.x += (pDir.x * 0.24 + velLean + springHarm) * push * wBend;',
          '  transformed.z += (pDir.y * 0.20 + springHarm * 0.4) * push * wBend;',
          '  transformed.y += (-0.052 + clamp(uPlayerVel.y * 0.028, -0.024, 0.044)) * push * wBend;',
          '  // Ground-Pound radial turf shockwave rustle (0 draw calls, decays smoothly over ~0.55s!)',
          '  if (uFoliageImpulse.w > 0.01) {',
          '    vec3 toImp = wPosWind.xyz - uFoliageImpulse.xyz;',
          '    float impDist = length(vec2(toImp.x, toImp.z * 1.1));',
          '    float impVGate = 1.0 - smoothstep(0.25, 1.45, abs(toImp.y));',
          '    float waveFront = (1.0 - uFoliageImpulse.w) * 2.8;',
          '    float ringEnv = exp(-pow((impDist - waveFront) * 1.6, 2.0)) * (1.0 - smoothstep(0.0, 3.2, impDist));',
          '    float impAmp = ringEnv * impVGate * uFoliageImpulse.w * 0.36;',
          '    vec2 impDir = normalize(vec2(toImp.x, toImp.z) + vec2(0.0001, 0.0001));',
          '    transformed.x += impDir.x * impAmp * wBend;',
          '    transformed.z += impDir.y * impAmp * 0.72 * wBend;',
          '    transformed.y -= impAmp * 0.28 * wBend;',
          '  }',
          '}',
        ].join('\n')
      );
  };
  mat.customProgramCacheKey = () => {
    const base = typeof prevCacheKey === 'function' ? prevCacheKey.call(mat) : '';
    return base ? `${base}|${key}` : key;
  };
  mat.needsUpdate = true;
}

// ---- Per-Phase & 5-Act Spatial Color Grading --------------------------------

interface ActPalette {
  turf: THREE.Color;
  brick: THREE.Color;
  moss: THREE.Color;
  foliage: THREE.Color;
  hill: THREE.Color;
  mountain: THREE.Color;
}

interface PhaseVisualProfile {
  biomeId: BiomeId;
  theme: BiomeThemeSpec;
  phaseCode: string;
  biome: string;
  isGrandGauntlet: boolean;
  base: ActPalette;
  acts: readonly [ActPalette, ActPalette, ActPalette, ActPalette, ActPalette];
  mistNear: string;
  mistFar: string;
  sunShaft: string;
  sunShaftOpacity: number;
  petalTint: string;
  fireGapXs: number[];
}

function makeActPalette(
  turf: string,
  brick: string,
  moss: string,
  foliage: string,
  hill: string,
  mountain: string
): ActPalette {
  return {
    turf: new THREE.Color(turf),
    brick: new THREE.Color(brick),
    moss: new THREE.Color(moss),
    foliage: new THREE.Color(foliage),
    hill: new THREE.Color(hill),
    mountain: new THREE.Color(mountain),
  };
}

const PALETTE_ACT1_SUNLIT = makeActPalette('#FFFFFF', '#FFFFFF', '#FFFFFF', '#FFFFFF', '#FFFFFF', '#FFFFFF');
const PALETTE_ACT2_CEDAR = makeActPalette('#E4F5E8', '#E9C8B0', '#CBEED0', '#D6ECD6', '#D8EEDC', '#DCEAF6');
const PALETTE_ACT3_SLATE = makeActPalette('#DDF2EC', '#AEBCCE', '#BDE2DA', '#C8E4DA', '#CEE6EC', '#D6E4F4');
const PALETTE_ACT4_TWILIGHT = makeActPalette('#AAE2D6', '#9D93C4', '#7AE8D6', '#9AD0E6', '#8B9AD6', '#8894CE');
const PALETTE_ACT5_SKYFORGE = makeActPalette('#F0E4B6', '#F2C488', '#CEE0A6', '#EADAA2', '#E2D8A6', '#E8D8C8');
const FIRE_SCORCH_TINT = new THREE.Color('#865646');

function buildPhaseVisualProfile(level: Partial<LevelData> | null | undefined): PhaseVisualProfile {
  const biomeId = resolveLevelBiomeId(level);
  const theme = getBiomeTheme(biomeId);
  const code = String(level?.phaseCode || '1-5').trim();
  const fireGapXs = (level?.fire_flames || []).map((f) => wx(Number(f.x ?? 0) + FLOOR_GAP_W * 0.5));
  const acts: readonly [ActPalette, ActPalette, ActPalette, ActPalette, ActPalette] = [
    PALETTE_ACT1_SUNLIT,
    PALETTE_ACT2_CEDAR,
    PALETTE_ACT3_SLATE,
    PALETTE_ACT4_TWILIGHT,
    PALETTE_ACT5_SKYFORGE,
  ];

  // Non-default biome overrides World 1 act palettes cleanly via BiomeThemeRegistry
  // Keep turf & brick at #FFFFFF so organicEarthAlbedo/uStrata* and canopyLeafAlbedo/turfTint are never double-multiplied!
  if (biomeId !== 'sunpetal_meadow') {
    const biomePalette = makeActPalette(
      '#FFFFFF',
      '#FFFFFF',
      theme.strata.mossTint ?? theme.strata.humus,
      theme.foliageSssTint,
      theme.atmosphere.mistNear,
      theme.atmosphere.mistFar
    );
    return {
      biomeId,
      theme,
      phaseCode: code,
      biome: biomeId,
      isGrandGauntlet: false,
      base: biomePalette,
      acts,
      mistNear: theme.atmosphere.mistNear,
      mistFar: theme.atmosphere.mistFar,
      sunShaft: theme.atmosphere.sunShaft,
      sunShaftOpacity: theme.atmosphere.sunShaftOpacity,
      petalTint: theme.atmosphere.petalTint,
      fireGapXs,
    };
  }

  if (code === '1-1') {
    return {
      biomeId,
      theme,
      phaseCode: code,
      biome: 'sunny',
      isGrandGauntlet: false,
      base: PALETTE_ACT1_SUNLIT,
      acts,
      mistNear: '#C2EBFF',
      mistFar: '#B2E2FF',
      sunShaft: '#FFF4CE',
      sunShaftOpacity: 0.105,
      petalTint: '#FFF3F8',
      fireGapXs,
    };
  }
  if (code === '1-2') {
    return {
      biomeId,
      theme,
      phaseCode: code,
      biome: 'misty_cedar_gorge',
      isGrandGauntlet: false,
      base: PALETTE_ACT2_CEDAR,
      acts,
      mistNear: '#D2EFEA',
      mistFar: '#BBE2EA',
      sunShaft: '#FFEFE0',
      sunShaftOpacity: 0.115,
      petalTint: '#F4FFF8',
      fireGapXs,
    };
  }
  if (code === '1-3') {
    return {
      biomeId,
      theme,
      phaseCode: code,
      biome: 'alpine_slate_spires',
      isGrandGauntlet: false,
      base: PALETTE_ACT3_SLATE,
      acts,
      mistNear: '#CDE6FA',
      mistFar: '#B6D6F6',
      sunShaft: '#FFF4DA',
      sunShaftOpacity: 0.105,
      petalTint: '#EEF8FF',
      fireGapXs,
    };
  }
  if (code === '1-4') {
    return {
      biomeId,
      theme,
      phaseCode: code,
      biome: 'twilight_crystal_canyon',
      isGrandGauntlet: false,
      base: PALETTE_ACT4_TWILIGHT,
      acts,
      mistNear: '#9B94E0',
      mistFar: '#7E78C6',
      sunShaft: '#FFCFA0',
      sunShaftOpacity: 0.095,
      petalTint: '#D8F6FF',
      fireGapXs,
    };
  }
  return {
    biomeId,
    theme,
    phaseCode: code,
    biome: 'grand_gauntlet',
    isGrandGauntlet: true,
    base: PALETTE_ACT1_SUNLIT,
    acts,
    mistNear: '#C2EBFF',
    mistFar: '#B2E2FF',
    sunShaft: '#FFF4CE',
    sunShaftOpacity: 0.105,
    petalTint: '#FFF3F8',
    fireGapXs,
  };
}

function sampleActColorAtX(
  profile: PhaseVisualProfile,
  channel: keyof ActPalette,
  x3: number,
  worldW3d: number,
  out: THREE.Color = new THREE.Color()
): THREE.Color {
  if (!profile.isGrandGauntlet) {
    return out.copy(profile.base[channel]);
  }
  const scale = Math.max(0.5, worldW3d / (4000 / TILE_SIZE));
  const cuts = [18.5 * scale, 32.5 * scale, 48.0 * scale, 66.5 * scale];
  const blendHalf = 2.6;
  const acts = profile.acts;
  if (x3 <= cuts[0] - blendHalf) return out.copy(acts[0][channel]);
  if (x3 < cuts[0] + blendHalf) {
    const t = clamp((x3 - (cuts[0] - blendHalf)) / (2 * blendHalf), 0, 1);
    return out.copy(acts[0][channel]).lerp(acts[1][channel], t);
  }
  if (x3 <= cuts[1] - blendHalf) return out.copy(acts[1][channel]);
  if (x3 < cuts[1] + blendHalf) {
    const t = clamp((x3 - (cuts[1] - blendHalf)) / (2 * blendHalf), 0, 1);
    return out.copy(acts[1][channel]).lerp(acts[2][channel], t);
  }
  if (x3 <= cuts[2] - blendHalf) return out.copy(acts[2][channel]);
  if (x3 < cuts[2] + blendHalf) {
    const t = clamp((x3 - (cuts[2] - blendHalf)) / (2 * blendHalf), 0, 1);
    return out.copy(acts[2][channel]).lerp(acts[3][channel], t);
  }
  if (x3 <= cuts[3] - blendHalf) return out.copy(acts[3][channel]);
  if (x3 < cuts[3] + blendHalf) {
    const t = clamp((x3 - (cuts[3] - blendHalf)) / (2 * blendHalf), 0, 1);
    return out.copy(acts[3][channel]).lerp(acts[4][channel], t);
  }
  return out.copy(acts[4][channel]);
}

function computeFireScorchWeight(x3: number, fireGapXs: number[]): number {
  let maxW = 0;
  for (let i = 0; i < fireGapXs.length; i++) {
    const d = Math.abs(x3 - fireGapXs[i]);
    if (d < 2.6) {
      const w = 1.0 - clamp((d - 0.6) / 2.0, 0, 1);
      if (w > maxW) maxW = w;
    }
  }
  return maxW;
}

// ---- Continuous Hand-Sculpted Organic 2.5D Terrain & Cross-Sections --------

function enhanceCloudPrototype(
  proto: THREE.Group | null | undefined,
  textures: ClayTextures,
  cloudTimeUniform?: { value: number } | null
): THREE.Group | null {
  if (!proto) return null;
  // Soft bumpy hand-felted wool clouds: warm cream-white crown -> soft warm cream-putty underside (Act 1 North Star!)
  const topCol = new THREE.Color('#FFFDF7');
  const botCol = new THREE.Color('#DFD9CE');
  const tmpCol = new THREE.Color();

  proto.traverse((child: any) => {
    if (!child.isMesh) return;
    const geom = child.geometry as THREE.BufferGeometry;
    if (geom?.attributes?.normal) {
      const normAttr = geom.attributes.normal;
      const colors = new Float32Array(normAttr.count * 3);
      for (let i = 0; i < normAttr.count; i++) {
        const t = clamp(normAttr.getY(i) * 0.5 + 0.52, 0, 1);
        tmpCol.copy(botCol).lerp(topCol, t * t);
        colors[i * 3] = tmpCol.r;
        colors[i * 3 + 1] = tmpCol.g;
        colors[i * 3 + 2] = tmpCol.b;
      }
      geom.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    } else {
      ensureWhiteVertexColors(geom);
    }
    const cloudMat = createBackdropClayMaterial({
      mode: 'cloud',
      color: '#FFFFFF',
      map: textures.feltWoolAlbedo || null,
      normalMap: textures.feltWoolNormal || null,
      normalScale: 0.68,
      emissive: '#94C8FA',
      emissiveIntensity: 0.055,
      wrap: 0.44,
      shadowTint: '#9EC2FA',
      shadowTintStrength: 0.16,
      rimColor: '#FFF7DA',
      coolRimColor: '#D4EAFF',
      rimStrength: 0.30,
      rimPower: 2.2,
      bottomBounceColor: '#C8DCFF',
      bottomBounceStrength: 0.06,
      envFill: 0.22,
      cloudTimeUniform: cloudTimeUniform || null,
    });
    cloudMat.name = 'FeltedWoolCloud';
    const prevMat = child.material;
    child.material = cloudMat;
    if (Array.isArray(prevMat)) prevMat.forEach((m: any) => m?.dispose?.());
    else prevMat?.dispose?.();
    child.castShadow = false;
    child.receiveShadow = false;
  });
  return proto;
}

function enhanceMountainPrototype(
  proto: THREE.Group | null | undefined,
  textures: ClayTextures
): THREE.Group | null {
  if (!proto) return null;
  proto.traverse((child: any) => {
    if (!child.isMesh) return;
    const geom = child.geometry as THREE.BufferGeometry;
    promoteBakedAoAttribute(geom);
    ensureWhiteVertexColors(geom);
    const mats: THREE.Material[] = Array.isArray(child.material) ? child.material : [child.material];
    const upgraded = mats.map((m: any) => {
      const mtnMat = createBackdropClayMaterial({
        mode: 'mountain',
        color: m?.color ? m.color.clone() : '#5C7C9C',
        map: m?.map || null,
        normalMap: textures.chiseledMountainNormal || null,
        normalScale: 1.05,
        wrap: 0.26,
        shadowTint: '#7AB8F2',
        shadowTintStrength: 0.15,
        rimColor: '#FFF6DC',
        coolRimColor: '#A8DCFF',
        rimStrength: 0.18,
        rimPower: 2.9,
        bottomBounceStrength: 0.0,
        envFill: 0.36,
      });
      mtnMat.name = m?.name || 'AlpineMountainClay';
      return mtnMat;
    });
    const prevMat = child.material;
    child.material = Array.isArray(child.material) ? upgraded : upgraded[0];
    if (Array.isArray(prevMat)) prevMat.forEach((m: any) => m?.dispose?.());
    else prevMat?.dispose?.();
  });
  return proto;
}

function enhancePropPrototype(
  proto: THREE.Group | null | undefined,
  textures: ClayTextures,
  {
    windUniform = null,
    playerUniform = null,
    playerVelUniform = null,
    impulseUniform = null,
    windOpts = null,
    pbrKind = 'clay',
    usePbrAlbedo = false,
    atlasDisableVertexColors = false,
    allowDoubleSide = false,
    useBackdropClay = false,
    thicknessSss = 0.0,
    sssColor = '#C7F552',
    sssHueMode = 'green',
    microDetailScale = 0.0,
    clearcoat = 0.0,
    clearcoatRoughness = 0.18,
  }: {
    windUniform?: { value: number } | null;
    playerUniform?: { value: THREE.Vector4 } | null;
    playerVelUniform?: { value: THREE.Vector3 } | null;
    impulseUniform?: { value: THREE.Vector4 } | null;
    windOpts?: WindOptions | null;
    pbrKind?: 'clay' | 'wood' | 'stone' | 'boulder' | 'terracotta' | 'foliage' | 'hero_atlas';
    usePbrAlbedo?: boolean;
    atlasDisableVertexColors?: boolean;
    allowDoubleSide?: boolean;
    useBackdropClay?: boolean;
    thicknessSss?: number;
    sssColor?: THREE.ColorRepresentation;
    sssHueMode?: 'all' | 'green' | 'mango';
    microDetailScale?: number;
    clearcoat?: number;
    clearcoatRoughness?: number;
  } = {}
): THREE.Group | null {
  if (!proto) return null;
  proto.traverse((child: any) => {
    if (!child.isMesh) return;
    const geom = child.geometry as THREE.BufferGeometry;
    promoteBakedAoAttribute(geom);
    const hasUv = Boolean(geom?.attributes?.uv);
    const mats: THREE.Material[] = Array.isArray(child.material) ? child.material : [child.material];
    const upgraded = mats.map((m: any) => {
      const matTag = `${child.name || ''} ${m?.name || ''}`.toLowerCase();
      const isThinLeafOrPetal =
        allowDoubleSide ||
        /leaf|frond|drape|petal|blade|fern|flower|clover/.test(matTag);
      const isGlossyOrMetal =
        (m?.metalness ?? 0) > 0.25 ||
        (m?.clearcoat ?? 0) > 0.3 ||
        matTag.includes('iron') ||
        matTag.includes('metal') ||
        matTag.includes('dew') ||
        matTag.includes('bead') ||
        matTag.includes('petal');

      if (isGlossyOrMetal) {
        const cloned: any = m ? m.clone() : new THREE.MeshStandardMaterial({ color: '#66C94F' });
        if (geom?.attributes?.color) cloned.vertexColors = true;
        if (!isThinLeafOrPetal) cloned.side = THREE.FrontSide;
        cloned.metalness = cloned.metalness ?? 0.0;
        cloned.roughness = cloned.roughness ?? 0.58;
        if (windUniform && windOpts) {
          applyFoliageWindSway(cloned, windUniform, playerUniform, playerVelUniform, impulseUniform, windOpts);
          applyWonderStylizedShading(cloned, {
            wrap: 0.36,
            shadowTint: '#56BFE8',
            shadowTintStrength: 0.16,
            rimColor: '#FFF5C2',
            coolRimColor: '#90DCFF',
            rimStrength: 0.25,
            rimPower: 2.7,
            bottomBounceColor: '#72CF4A',
            bottomBounceStrength: 0.05,
          });
        }
        // Static metal accents (AnchorIron, WaterwheelIron) stay on crisp standard PBR,
        // reusing existing compiled PBR programs instead of compiling extra 2011L permutations!
        return cloned;
      }

      // Ultra-fast Stylized Clay Lambert material for all matte clay, wood, stone & foliage props!
      // When atlasDisableVertexColors is set, overwrite vertex color to pure white so Signpost & Waterwheel
      // share the SAME vertex-color WebGLProgram instead of compiling 2 extra non-color permutations!
      const useVertexColors = ensureWhiteVertexColors(geom, atlasDisableVertexColors);
      let baseColor = m?.color ? m.color.clone() : new THREE.Color('#66C94F');
      let mapTex: THREE.Texture | null = m?.map || null;
      let normalTex: THREE.Texture | null = m?.normalMap || null;
      let normalScaleVal = 0.18;
      let envFill = 0.42;
      let specStrength = 0.045;
      let specSharpness = 0.32;
      let bevelSpec = 0.0;
      let foliageSss = 0.0;
      let roughTex: THREE.Texture | null = null;
      let maskTex: THREE.Texture | null = null;
      let heightTex: THREE.Texture | null = null;
      let pomStrength = 0.0;
      let matMicroScale = microDetailScale;
      let matMicroKind: 'clay' | 'felt' = 'clay';
      let matCharlieSheen = 0.0;
      let matCharlieRough = 0.52;
      let matClearcoat = clearcoat;
      let matClearcoatRough = clearcoatRoughness;
      let matThicknessSss = thicknessSss;
      let matSssHueMode: 'all' | 'green' | 'mango' = sssHueMode;

      if (pbrKind === 'hero_atlas' && textures.heroPropsAtlas) {
        mapTex = textures.heroPropsAtlas;
        baseColor = new THREE.Color('#FFFFFF');
        if (textures.heroPropsAtlasNormal) {
          normalTex = textures.heroPropsAtlasNormal;
          normalScaleVal = 0.58;
        }
        maskTex = textures.heroPropsAtlasMask || null;
        envFill = 0.42;
        specStrength = 0.05;
        matMicroScale = matMicroScale || 0.22;
        matClearcoat = matClearcoat || 0.24;
        matClearcoatRough = 0.22;
      } else if (pbrKind === 'foliage' && textures.feltWoolNormal) {
        if (textures.feltWoolAlbedo && !mapTex) {
          mapTex = textures.feltWoolAlbedo;
          baseColor = new THREE.Color('#FFFFFF');
        }
        normalTex = textures.feltWoolNormal;
        normalScaleVal = 0.58;
        envFill = 0.24;
        specStrength = 0.0;
        foliageSss = 1.0;
        matCharlieSheen = 0.68;
        matCharlieRough = 0.52;
        matMicroScale = matMicroScale || 0.24;
        matMicroKind = 'felt';
        matThicknessSss = matThicknessSss || 0.72;
        matSssHueMode = 'all';
      } else if (pbrKind === 'wood' && textures.carvedWoodNormal) {
        if (usePbrAlbedo && textures.carvedWoodAlbedo && !mapTex) {
          mapTex = textures.carvedWoodAlbedo;
          baseColor = new THREE.Color('#FFF6EA');
        }
        normalTex = textures.carvedWoodNormal;
        roughTex = textures.carvedWoodRough;
        heightTex = textures.carvedWoodHeight ?? null;
        pomStrength = 0.024;
        matMicroScale = matMicroScale || 0.26;
        normalScaleVal = 0.38;
        envFill = 0.46;
        specStrength = 0.055;
      } else if (pbrKind === 'stone' && textures.mossyStoneNormal) {
        if (usePbrAlbedo && textures.mossyStoneAlbedo && !mapTex) {
          mapTex = textures.mossyStoneAlbedo;
          baseColor = new THREE.Color('#FFFDF6');
        }
        normalTex = textures.mossyStoneNormal;
        roughTex = textures.mossyStoneRough;
        heightTex = textures.mossyStoneHeight ?? null;
        pomStrength = 0.028;
        matMicroScale = matMicroScale || 0.26;
        normalScaleVal = 0.42;
        envFill = 0.52;
        specStrength = 0.055;
        bevelSpec = 0.35;
      } else if (pbrKind === 'boulder' && (textures.riverBouldersNormal || textures.clayNormal)) {
        if (usePbrAlbedo && textures.riverBouldersAlbedo && !mapTex) {
          mapTex = textures.riverBouldersAlbedo;
          baseColor = new THREE.Color('#FFFFFF');
        }
        normalTex = textures.riverBouldersNormal || textures.clayNormal;
        roughTex = textures.riverBouldersRough;
        heightTex = textures.riverBouldersHeight ?? null;
        pomStrength = 0.026;
        matMicroScale = matMicroScale || 0.26;
        matClearcoat = matClearcoat || 0.42;
        matClearcoatRough = 0.16;
        normalScaleVal = 0.56;
        envFill = 0.62;
        specStrength = 0.065;
        bevelSpec = 0.40;
      } else if (pbrKind === 'terracotta' && (textures.terracottaNormal || textures.clayNormal)) {
        if (usePbrAlbedo && textures.terracottaAlbedo && !mapTex) {
          mapTex = textures.terracottaAlbedo;
          baseColor = new THREE.Color('#FFF8F0');
        }
        normalTex = textures.terracottaNormal || textures.clayNormal;
        roughTex = textures.terracottaRough;
        heightTex = textures.terracottaHeight ?? null;
        pomStrength = 0.032;
        matMicroScale = matMicroScale || 0.26;
        normalScaleVal = 0.48;
        envFill = 0.52;
        specStrength = 0.07;
        bevelSpec = 0.85;
      } else {
        if (textures.clayNormal && !normalTex) {
          normalTex = textures.clayNormal;
          normalScaleVal = 0.18;
        }
        foliageSss = /pine|tree|bush|grass|leaf|fern|moss|vine|lily/.test(matTag) ? 1.0 : 0.0;
        if (foliageSss > 0.5 && !matThicknessSss) {
          matThicknessSss = 0.52;
        }
      }

      // Zero-shadow backdrop clay trees (`pine_tree`, `tree_round_canopy`, `waterwheel` wood)
      // reuse the ~130-line `clay-backdrop-v1` program (0 shadow fetches, 0 extra WebGLPrograms!)
      if (useBackdropClay && !isThinLeafOrPetal) {
        const bMat = createBackdropClayMaterial({
          mode: 'tree',
          color: baseColor,
          map: mapTex,
          normalMap: normalTex,
          normalScale: normalTex ? normalScaleVal : 0.0,
          emissive: m?.emissive ? m.emissive.clone() : '#000000',
          emissiveIntensity: m?.emissive ? (m?.emissiveIntensity ?? 1.0) : 0.0,
          wrap: 0.36,
          shadowTint: '#56BFE8',
          shadowTintStrength: 0.16,
          rimColor: '#FFF5C2',
          coolRimColor: '#90DCFF',
          rimStrength: 0.25,
          rimPower: 2.7,
          bottomBounceColor: '#72CF4A',
          bottomBounceStrength: 0.05,
          envFill,
          foliageSss,
          wind:
            windUniform && windOpts
              ? {
                  timeUniform: windUniform,
                  height: windOpts.height,
                  amp: windOpts.amp,
                  freq: windOpts.freq,
                }
              : null,
        });
        bMat.name = m?.name || 'BackdropClayProp';
        return bMat;
      }

      // Bind 1x1 white albedo + 1x1 flat normal when geometry has UVs so all static clay props
      // collapse into the SAME compiled WebGLProgram (`clay-diorama-v1`)!
      if (!mapTex && hasUv) mapTex = getSharedWhiteClayMap();
      if (!normalTex && hasUv) {
        normalTex = getSharedFlatNormalMap();
        normalScaleVal = 0.0;
      }

      const clayMat = new THREE.MeshLambertMaterial({
        color: baseColor,
        map: mapTex,
        normalMap: normalTex,
        normalScale: new THREE.Vector2(normalScaleVal, normalScaleVal),
        vertexColors: useVertexColors,
        emissive: m?.emissive ? m.emissive.clone() : new THREE.Color(0x000000),
        emissiveIntensity: m?.emissiveIntensity ?? 1.0,
        transparent: Boolean(m?.transparent),
        opacity: typeof m?.opacity === 'number' ? m.opacity : 1.0,
        alphaTest: typeof m?.alphaTest === 'number' ? m.alphaTest : 0.0,
        side: isThinLeafOrPetal ? (m?.side ?? THREE.DoubleSide) : THREE.FrontSide,
      });
      clayMat.name = m?.name || 'ClayPropMat';
      if (roughTex) clayMat.userData.clayRoughnessMap = roughTex;
      if (maskTex) clayMat.userData.clayMaskMap = maskTex;
      if (heightTex) clayMat.userData.clayHeightMap = heightTex;

      applyStylizedClayShading(clayMat, {
        mode: pbrKind === 'terracotta' ? 'terracotta' : 'standard',
        wrap: 0.36,
        shadowTint: '#56BFE8',
        shadowTintStrength: 0.16,
        rimColor: '#FFF5C2',
        coolRimColor: '#90DCFF',
        rimStrength: 0.25,
        rimPower: 2.7,
        bottomBounceColor: '#72CF4A',
        bottomBounceStrength: 0.05,
        envFill,
        specStrength,
        specSharpness,
        bevelSpec,
        foliageSss,
        pomStrength,
        heightMap: heightTex,
        microDetailScale: matMicroScale,
        microDetailKind: matMicroKind,
        charlieSheen: matCharlieSheen,
        charlieRoughness: matCharlieRough,
        clearcoat: matClearcoat,
        clearcoatRoughness: matClearcoatRough,
        thicknessSss: matThicknessSss,
        sssColor,
        sssHueMode: matSssHueMode,
        wind:
          windUniform && windOpts
            ? {
                timeUniform: windUniform,
                playerUniform,
                playerVelUniform,
                impulseUniform,
                height: windOpts.height,
                amp: windOpts.amp,
                freq: windOpts.freq,
                reactive: windOpts.reactive,
              }
            : null,
      });
      return clayMat;
    });
    const prevMat = child.material;
    child.material = Array.isArray(child.material) ? upgraded : upgraded[0];
    if (Array.isArray(prevMat)) prevMat.forEach((m: any) => m?.dispose?.());
    else prevMat?.dispose?.();
  });
  return proto;
}

// ---- Procedural Clay Geometry, Flush Brick & Landmark Prototypes ----------

interface ProceduralPartSpec {
  geo: THREE.BufferGeometry;
  color: string;
  bottomShade?: number;
  topLift?: number;
  uvScale?: number;
  atlasQuad?: 'tl' | 'tr' | 'bl' | 'br';
}

function applyBoxOrAtlasUvs(
  geo: THREE.BufferGeometry,
  uvScale: number,
  atlasQuad?: 'tl' | 'tr' | 'bl' | 'br'
): void {
  const pos = geo.attributes.position;
  const norm = geo.attributes.normal;
  if (!pos || !norm) return;
  const uvArr = new Float32Array(pos.count * 2);
  let u0 = 0, uSpan = 1, v0 = 0, vSpan = 1;
  if (atlasQuad === 'tl') { u0 = 0.04; uSpan = 0.42; v0 = 0.54; vSpan = 0.42; }
  else if (atlasQuad === 'tr') { u0 = 0.54; uSpan = 0.42; v0 = 0.54; vSpan = 0.42; }
  else if (atlasQuad === 'bl') { u0 = 0.04; uSpan = 0.42; v0 = 0.04; vSpan = 0.42; }
  else if (atlasQuad === 'br') { u0 = 0.54; uSpan = 0.42; v0 = 0.04; vSpan = 0.42; }

  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    const ax = Math.abs(norm.getX(i)), ay = Math.abs(norm.getY(i)), az = Math.abs(norm.getZ(i));
    let u = 0, v = 0;
    if (az >= ax && az >= ay) { u = x * uvScale; v = y * uvScale; }
    else if (ax >= ay) { u = z * uvScale; v = y * uvScale; }
    else { u = x * uvScale; v = z * uvScale; }
    if (atlasQuad) {
      const fu = ((u % 1) + 1) % 1;
      const fv = ((v % 1) + 1) % 1;
      uvArr[i * 2] = u0 + fu * uSpan;
      uvArr[i * 2 + 1] = v0 + fv * vSpan;
    } else {
      uvArr[i * 2] = u + 0.5;
      uvArr[i * 2 + 1] = v + 0.5;
    }
  }
  geo.setAttribute('uv', new THREE.BufferAttribute(uvArr, 2));
}

function mergeProceduralParts(parts: ProceduralPartSpec[]): THREE.BufferGeometry {
  const ready: THREE.BufferGeometry[] = [];
  const baseCol = new THREE.Color();
  const darkCol = new THREE.Color();
  const hiCol = new THREE.Color();
  const outCol = new THREE.Color();

  for (let pi = 0; pi < parts.length; pi++) {
    const spec = parts[pi];
    const g = spec.geo.index ? spec.geo.toNonIndexed() : spec.geo.clone();
    spec.geo.dispose();
    if (g.attributes.tangent) g.deleteAttribute('tangent');
    if (g.attributes.color_1) g.deleteAttribute('color_1');
    if (g.attributes._color_1) g.deleteAttribute('_color_1');
    if (!g.attributes.normal) g.computeVertexNormals();
    if (spec.atlasQuad || !g.attributes.uv || spec.uvScale !== undefined) {
      applyBoxOrAtlasUvs(g, spec.uvScale ?? 1.0, spec.atlasQuad);
    }

    const pos = g.attributes.position;
    const norm = g.attributes.normal;
    const count = pos.count;
    let minY = Infinity, maxY = -Infinity;
    for (let i = 0; i < count; i++) {
      const y = pos.getY(i);
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
    const spanY = Math.max(0.05, maxY - minY);
    baseCol.set(spec.color);
    darkCol.copy(baseCol).multiplyScalar(1.0 - (spec.bottomShade ?? 0.28));
    hiCol.copy(baseCol).multiplyScalar(1.0 + (spec.topLift ?? 0.08));

    const cols = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      const tY = clamp((pos.getY(i) - minY) / spanY, 0, 1);
      const ny = norm ? norm.getY(i) : 0;
      const shadeT = clamp(tY * 0.65 + (ny * 0.5 + 0.5) * 0.35, 0, 1);
      if (shadeT < 0.55) {
        outCol.copy(darkCol).lerp(baseCol, shadeT / 0.55);
      } else {
        outCol.copy(baseCol).lerp(hiCol, (shadeT - 0.55) / 0.45);
      }
      cols[i * 3] = outCol.r;
      cols[i * 3 + 1] = outCol.g;
      cols[i * 3 + 2] = outCol.b;
    }
    g.setAttribute('color', new THREE.BufferAttribute(cols, 3));
    ready.push(g);
  }

  const merged = ready.length === 1 ? ready[0] : mergeGeometries(ready, false);
  if (ready.length > 1) {
    for (const g of ready) g.dispose();
  }
  if (!merged) {
    const fb = new THREE.BoxGeometry(0.4, 0.4, 0.4);
    ensureWhiteVertexColors(fb);
    return fb;
  }
  merged.computeBoundingSphere();
  return merged;
}

function makeTransformedBox(
  w: number,
  h: number,
  d: number,
  x = 0,
  y = 0,
  z = 0,
  rx = 0,
  ry = 0,
  rz = 0
): THREE.BufferGeometry {
  const g = new THREE.BoxGeometry(w, h, d);
  if (rx || ry || rz) g.applyMatrix4(composeMatrix(0, 0, 0, rx, ry, rz, 1, 1, 1));
  if (x || y || z) g.translate(x, y, z);
  return g;
}

function makeTransformedCyl(
  rt: number,
  rb: number,
  h: number,
  segs: number,
  x = 0,
  y = 0,
  z = 0,
  rx = 0,
  ry = 0,
  rz = 0
): THREE.BufferGeometry {
  const g = new THREE.CylinderGeometry(rt, rb, h, segs);
  if (rx || ry || rz) g.applyMatrix4(composeMatrix(0, 0, 0, rx, ry, rz, 1, 1, 1));
  if (x || y || z) g.translate(x, y, z);
  return g;
}

function makeProtoGroup(name: string, geo: THREE.BufferGeometry, matOpts: {
  color?: string;
  emissive?: string;
  emissiveIntensity?: number;
} = {}): THREE.Group {
  const grp = new THREE.Group();
  grp.name = name;
  const mat = new THREE.MeshStandardMaterial({
    name: `${name}Mat`,
    color: matOpts.color ?? '#FFFFFF',
    roughness: 0.72,
    metalness: 0.0,
    ...(matOpts.emissive ? { emissive: matOpts.emissive, emissiveIntensity: matOpts.emissiveIntensity ?? 1.0 } : {}),
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = name;
  grp.add(mesh);
  return grp;
}

function buildForegroundBoughProto(): THREE.Group {
  const parts: ProceduralPartSpec[] = [];
  // Delicate curving twig stem & fine lateral petioles arching softly from top screen corner
  const mainTwig = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-0.04, 0.52, 0.0),
    new THREE.Vector3( 0.24, 0.28, 0.02),
    new THREE.Vector3( 0.56, 0.08, 0.01),
    new THREE.Vector3( 0.88, -0.06, -0.01),
  ]);
  parts.push({
    geo: new THREE.TubeGeometry(mainTwig, 10, 0.017, 5, false),
    color: '#6E4A2E',
    bottomShade: 0.30,
    topLift: 0.10,
  });
  const subTwig = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0.24, 0.28, 0.02),
    new THREE.Vector3(0.38, 0.04, 0.04),
    new THREE.Vector3(0.56, -0.18, 0.02),
  ]);
  parts.push({
    geo: new THREE.TubeGeometry(subTwig, 8, 0.012, 5, false),
    color: '#6E4A2E',
    bottomShade: 0.30,
    topLift: 0.10,
  });

  // Plump sculpted clay teardrop leaf pads with gentle arching cup
  const makeLeafBlade = (
    lx: number,
    ly: number,
    lz: number,
    len: number,
    wid: number,
    yaw: number,
    pitch: number,
    roll: number,
    hex: string
  ) => {
    const blade = new THREE.SphereGeometry(1.0, 7, 5);
    const pos = blade.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < pos.count; i++) {
      let x = pos.getX(i);
      let y = pos.getY(i);
      let z = pos.getZ(i);
      const tZ = clamp((z + 1.0) * 0.5, 0, 1);
      const teardrop = 0.45 + 0.65 * Math.sin(tZ * Math.PI * 0.78) * (1.0 - tZ * 0.52);
      const cup = -0.22 * tZ * tZ;
      x *= wid * teardrop;
      y = y * 0.032 + cup * 0.045;
      z *= len;
      pos.setXYZ(i, x, y, z);
    }
    pos.needsUpdate = true;
    blade.computeVertexNormals();
    blade.translate(0, 0, len * 0.80);
    blade.rotateX(pitch);
    blade.rotateZ(roll);
    blade.rotateY(yaw);
    blade.translate(lx, ly, lz);
    parts.push({ geo: blade, color: hex, bottomShade: 0.24, topLift: 0.16, uvScale: 1.4 });
  };

  makeLeafBlade(0.22, 0.28, 0.02, 0.19, 0.072,  0.55, 0.28, -0.18, '#48AE42');
  makeLeafBlade(0.30, 0.24, 0.02, 0.17, 0.064, -0.62, 0.24,  0.22, '#58C04E');
  makeLeafBlade(0.46, 0.13, 0.02, 0.21, 0.076,  0.48, 0.32, -0.14, '#62CA54');
  makeLeafBlade(0.54, 0.10, 0.01, 0.18, 0.066, -0.52, 0.28,  0.16, '#4EB246');
  makeLeafBlade(0.70, 0.01, 0.00, 0.20, 0.070,  0.42, 0.36, -0.12, '#6CD45A');
  makeLeafBlade(0.76,-0.01, 0.00, 0.17, 0.060, -0.45, 0.34,  0.14, '#5CC450');
  makeLeafBlade(0.88,-0.06,-0.01, 0.18, 0.062,  0.04, 0.38,  0.02, '#78DC5C');

  makeLeafBlade(0.36, 0.08, 0.03, 0.16, 0.060,  0.66, 0.48, -0.22, '#4EB448');
  makeLeafBlade(0.42,-0.02, 0.04, 0.17, 0.062, -0.58, 0.52,  0.20, '#5EC852');
  makeLeafBlade(0.50,-0.12, 0.03, 0.15, 0.056,  0.48, 0.56, -0.16, '#68D058');
  makeLeafBlade(0.56,-0.18, 0.02, 0.16, 0.054,  0.05, 0.62,  0.00, '#74DA5E');

  return makeProtoGroup('FgBoughDrape', mergeProceduralParts(parts));
}

function buildSpillwayCulvertProto(): THREE.Group {
  const parts: ProceduralPartSpec[] = [];
  // Sunlit recessed carved limestone chute backing (bright mineral slate-sandstone, never black!)
  parts.push({
    geo: makeTransformedBox(0.92, 2.78, 0.20, 0, -0.70, -0.66),
    color: '#98AAB8',
    bottomShade: 0.32,
    topLift: 0.10,
    uvScale: 0.85,
  });
  // Curved pale limestone spillway weir lip & rounded side stones framing the cataract cleanly
  const weirSill = new THREE.CylinderGeometry(0.13, 0.14, 0.96, 8);
  weirSill.rotateZ(Math.PI * 0.5);
  weirSill.scale(1.0, 0.82, 1.15);
  weirSill.translate(0, 0.55, -0.56);
  weirSill.computeVertexNormals();
  parts.push({ geo: weirSill, color: '#BCC6CF', bottomShade: 0.22, topLift: 0.14, uvScale: 0.95 });

  // Sculpted smooth river-rounded sandstone/slate creek-bank boulders & plush moss cushions
  const bankStones: Array<[number, number, number, number, number, number, string]> = [
    [-0.44, 0.52, -0.54, 0.19, 0.16, 0.22, '#92A0AC'],
    [ 0.44, 0.52, -0.54, 0.19, 0.16, 0.22, '#9AA6B0'],
    [-0.46, 0.34,  0.18, 0.16, 0.24, 0.40, '#8A96A2'],
    [ 0.46, 0.34,  0.18, 0.16, 0.24, 0.40, '#9AA29E'],
    [-0.45, 0.58,  0.48, 0.15, 0.12, 0.19, '#9AA8B4'],
    [ 0.45, 0.58,  0.48, 0.15, 0.12, 0.19, '#92A09C'],
  ];
  for (const [sx, sy, sz, rx, ry, rz, hex] of bankStones) {
    const sg = new THREE.SphereGeometry(1.0, 9, 6);
    sg.scale(rx, ry * 0.92, rz);
    sg.translate(sx, sy, sz);
    sg.computeVertexNormals();
    parts.push({ geo: sg, color: hex, bottomShade: 0.24, topLift: 0.14, uvScale: 1.0 });
  }
  for (const side of [-1, 1]) {
    const mg = new THREE.SphereGeometry(0.15, 8, 5);
    mg.scale(1.18, 0.50, 1.38);
    mg.translate(side * 0.42, 0.67, -0.54);
    mg.computeVertexNormals();
    parts.push({ geo: mg, color: '#62BE44', bottomShade: 0.20, topLift: 0.16 });
  }
  return makeProtoGroup('SpillwayCulvert', mergeProceduralParts(parts));
}

function buildTimberMillGableProto(): THREE.Group {
  const parts: ProceduralPartSpec[] = [];
  // 4 sturdy cedar stilt posts grounded at y=0 up to deck beam y=1.82
  for (const px of [-1.05, 1.05]) {
    for (const pz of [-0.46, 0.46]) {
      parts.push({
        geo: makeTransformedBox(0.16, 1.88, 0.16, px, 0.94, pz),
        color: '#D6B898',
        bottomShade: 0.30,
        topLift: 0.06,
        uvScale: 1.2,
      });
    }
    parts.push({
      geo: makeTransformedBox(0.10, 1.25, 0.10, px * 0.65, 1.12, 0.44, 0, 0, px > 0 ? 0.55 : -0.55),
      color: '#E6CCB0',
      bottomShade: 0.24,
      topLift: 0.08,
    });
  }
  // Main loft deck girder & fascia
  parts.push({
    geo: makeTransformedBox(2.44, 0.18, 1.12, 0, 1.82, 0),
    color: '#EAD4BC',
    bottomShade: 0.24,
    topLift: 0.10,
  });
  // Planked timber attic gable triangle wall
  for (let row = 0; row < 5; row++) {
    const y = 2.02 + row * 0.24;
    const rowW = Math.max(0.32, 2.15 - row * 0.40);
    parts.push({
      geo: makeTransformedBox(rowW, 0.22, 0.88, 0, y, -0.02),
      color: row % 2 === 0 ? '#F4E4D2' : '#E8D2BC',
      bottomShade: 0.18,
      topLift: 0.08,
    });
  }
  // Warm honey-cedar shingled eaves + beveled bargeboard rafters
  for (const side of [-1, 1]) {
    parts.push({
      geo: makeTransformedBox(1.58, 0.13, 1.32, side * 0.66, 2.66, 0.0, 0, 0, -side * 0.72),
      color: '#C69262',
      bottomShade: 0.20,
      topLift: 0.14,
    });
    parts.push({
      geo: makeTransformedBox(1.50, 0.06, 1.35, side * 0.61, 2.74, 0.0, 0, 0, -side * 0.72),
      color: '#D8A876',
      bottomShade: 0.16,
      topLift: 0.14,
    });
    parts.push({
      geo: makeTransformedBox(1.66, 0.095, 0.15, side * 0.66, 2.67, 0.62, 0, 0, -side * 0.72),
      color: '#FFF0D4',
      bottomShade: 0.14,
      topLift: 0.14,
    });
  }
  // Ridge beam + carved decorative finial spire
  parts.push({
    geo: makeTransformedBox(0.14, 0.16, 1.62, 0, 3.24, 0.14),
    color: '#D8BC9E',
    bottomShade: 0.22,
    topLift: 0.12,
  });
  parts.push({
    geo: makeTransformedCyl(0.06, 0.11, 0.22, 8, 0, 3.38, 0.74, 0, 0, 0),
    color: '#FFF0D4',
    bottomShade: 0.16,
    topLift: 0.18,
  });
  // Warm cozy circular mullion attic window replacing dark black shutter vent
  const winGlow = new THREE.CylinderGeometry(0.19, 0.19, 0.10, 12);
  winGlow.rotateX(Math.PI * 0.5);
  winGlow.translate(0, 2.46, 0.43);
  parts.push({ geo: winGlow, color: '#FFCF74', bottomShade: 0.04, topLift: 0.28 });
  const winFrame = new THREE.TorusGeometry(0.20, 0.036, 7, 14);
  winFrame.translate(0, 2.46, 0.48);
  parts.push({ geo: winFrame, color: '#5E3A22', bottomShade: 0.20, topLift: 0.10 });
  parts.push({
    geo: makeTransformedBox(0.38, 0.032, 0.04, 0, 2.46, 0.49),
    color: '#5E3A22',
    bottomShade: 0.18,
    topLift: 0.10,
  });
  parts.push({
    geo: makeTransformedBox(0.032, 0.38, 0.04, 0, 2.46, 0.49),
    color: '#5E3A22',
    bottomShade: 0.18,
    topLift: 0.10,
  });
  return makeProtoGroup('TimberMillGable', mergeProceduralParts(parts));
}

function buildLogPileProto(): THREE.Group {
  const parts: ProceduralPartSpec[] = [];
  const positions: Array<[number, number]> = [
    [-0.26, 0.10], [0.0, 0.10], [0.26, 0.10],
    [-0.13, 0.30], [0.13, 0.30],
    [0.0, 0.49],
  ];
  for (let i = 0; i < positions.length; i++) {
    const [lx, ly] = positions[i];
    parts.push({
      geo: makeTransformedCyl(0.105, 0.105, 0.88, 9, lx, ly, 0, Math.PI * 0.5, (i % 3 - 1) * 0.03, 0),
      color: '#B48864',
      bottomShade: 0.30,
      topLift: 0.08,
    });
    // Light sawn end-grain discs front & back
    parts.push({
      geo: makeTransformedCyl(0.088, 0.088, 0.90, 9, lx, ly, 0, Math.PI * 0.5, (i % 3 - 1) * 0.03, 0),
      color: '#FFF0DA',
      bottomShade: 0.12,
      topLift: 0.10,
    });
  }
  return makeProtoGroup('LogPile', mergeProceduralParts(parts));
}

function buildSpireBelfryProto(): { brick: THREE.Group; stone: THREE.Group } {
  const brickParts: ProceduralPartSpec[] = [];
  const stoneParts: ProceduralPartSpec[] = [];

  // Main brick tower rising above spireTopY (local y=0 sits at spireTopY = 3.417)
  brickParts.push({
    geo: makeTransformedBox(1.06, 2.25, 0.86, 0, 0.02, 0),
    color: '#F8ECE2',
    bottomShade: 0.22,
    topLift: 0.08,
    uvScale: 1.0,
  });
  // Dark arched belfry niche backing
  stoneParts.push({
    geo: makeTransformedBox(0.36, 0.56, 0.12, 0, 0.62, 0.40),
    color: '#34303A',
    bottomShade: 0.15,
    topLift: 0.0,
  });
  // Stone stringcourse cornice & arch trim
  stoneParts.push({
    geo: makeTransformedBox(1.18, 0.14, 0.96, 0, 1.14, 0),
    color: '#E4DCD0',
    bottomShade: 0.20,
    topLift: 0.12,
  });
  stoneParts.push({
    geo: makeTransformedBox(1.14, 0.11, 0.92, 0, 0.24, 0),
    color: '#D6CEC2',
    bottomShade: 0.22,
    topLift: 0.10,
  });
  // 4 crenellated brick battlements
  for (const bx of [-0.40, -0.14, 0.14, 0.40]) {
    for (const bz of [-0.34, 0.34]) {
      brickParts.push({
        geo: makeTransformedBox(0.20, 0.26, 0.18, bx, 1.34, bz),
        color: '#FFF4EA',
        bottomShade: 0.16,
        topLift: 0.10,
      });
    }
  }
  // Steep pyramidal spire belfry turret cap
  const cone = new THREE.ConeGeometry(0.62, 0.95, 4);
  cone.rotateY(Math.PI * 0.25);
  cone.translate(0, 1.78, 0);
  brickParts.push({ geo: cone, color: '#E8BC9E', bottomShade: 0.20, topLift: 0.14 });
  // Brass/stone finial & side clockwork gear collar
  stoneParts.push({
    geo: makeTransformedCyl(0.03, 0.06, 0.30, 8, 0, 2.34, 0),
    color: '#E6C272',
    bottomShade: 0.15,
    topLift: 0.20,
  });
  stoneParts.push({
    geo: makeTransformedCyl(0.24, 0.24, 0.14, 12, -0.46, 0.72, 0.12, Math.PI * 0.5, 0, 0),
    color: '#707C8C',
    bottomShade: 0.24,
    topLift: 0.16,
  });

  return {
    brick: makeProtoGroup('SpireBelfryBrick', mergeProceduralParts(brickParts)),
    stone: makeProtoGroup('SpireBelfryStone', mergeProceduralParts(stoneParts)),
  };
}

function buildAxeCantileverProto(): THREE.Group {
  const parts: ProceduralPartSpec[] = [];
  // Unit span X in [0..1]: x=1.0 sockets into adjacent spire face, x=0.0 cradles the axe pivot hub!
  parts.push({
    geo: makeTransformedBox(1.06, 0.12, 0.12, 0.50, 0.0, 0.0),
    color: '#E2C8AE',
    bottomShade: 0.24,
    topLift: 0.10,
  });
  // Diagonal timber brace downward to spire wall
  parts.push({
    geo: makeTransformedBox(0.84, 0.09, 0.10, 0.62, -0.24, 0.0, 0, 0, 0.62),
    color: '#CCA888',
    bottomShade: 0.28,
    topLift: 0.08,
  });
  // Forged iron axle collar boss at x=0 + wall bracket flange at x=0.98
  parts.push({
    geo: makeTransformedCyl(0.14, 0.14, 0.16, 12, 0.0, 0.0, 0.0, Math.PI * 0.5, 0, 0),
    color: '#5C6878',
    bottomShade: 0.24,
    topLift: 0.16,
  });
  parts.push({
    geo: makeTransformedBox(0.12, 0.64, 0.22, 0.98, -0.22, 0.0),
    color: '#525E6E',
    bottomShade: 0.26,
    topLift: 0.14,
  });
  return makeProtoGroup('AxeCantilever', mergeProceduralParts(parts));
}

function buildAxeGantryProto(): THREE.Group {
  const parts: ProceduralPartSpec[] = [];
  // Recessed timber/stone A-frame arch gantry behind bridge/mid-air axes (local z=0, axle arm reaches +0.58)
  for (const side of [-1, 1]) {
    parts.push({
      geo: makeTransformedBox(0.18, 2.75, 0.20, side * 0.92, -1.32, 0.0, 0, 0, side * 0.08),
      color: '#DCC0A2',
      bottomShade: 0.32,
      topLift: 0.08,
    });
    // Stone pier footing
    parts.push({
      geo: makeTransformedBox(0.32, 0.34, 0.32, side * 1.02, -2.56, 0.0),
      color: '#A8B2BE',
      bottomShade: 0.24,
      topLift: 0.10,
    });
  }
  // Overhead timber lintel beam + iron axle bracket projecting forward to AXE_Z
  parts.push({
    geo: makeTransformedBox(2.04, 0.18, 0.22, 0.0, 0.08, 0.0),
    color: '#E8CEB2',
    bottomShade: 0.22,
    topLift: 0.12,
  });
  parts.push({
    geo: makeTransformedCyl(0.08, 0.11, 0.62, 10, 0.0, 0.0, 0.30, Math.PI * 0.5, 0, 0),
    color: '#5C6878',
    bottomShade: 0.22,
    topLift: 0.16,
  });
  return makeProtoGroup('AxeGantry', mergeProceduralParts(parts));
}

function buildShrinePortalProto(): { stone: THREE.Group; rune: THREE.Group } {
  const stoneParts: ProceduralPartSpec[] = [];
  const runeParts: ProceduralPartSpec[] = [];

  // Supporting masonry dais descending -1.90m below sill y=0 so shrine grounds cleanly to Tier A
  stoneParts.push({
    geo: makeTransformedBox(1.86, 1.92, 0.68, 0, -0.96, 0),
    color: '#B6B4A6',
    bottomShade: 0.32,
    topLift: 0.08,
  });
  // Stepped shrine threshold
  stoneParts.push({
    geo: makeTransformedBox(1.96, 0.16, 0.78, 0, 0.08, 0.02),
    color: '#CFCBB8',
    bottomShade: 0.20,
    topLift: 0.12,
  });
  // Twin carved stone pillars
  for (const side of [-1, 1]) {
    stoneParts.push({
      geo: makeTransformedBox(0.30, 1.24, 0.44, side * 0.72, 0.74, 0),
      color: '#C8C6B8',
      bottomShade: 0.24,
      topLift: 0.10,
    });
    stoneParts.push({
      geo: makeTransformedBox(0.38, 0.14, 0.52, side * 0.72, 1.38, 0),
      color: '#DCD8C6',
      bottomShade: 0.18,
      topLift: 0.14,
    });
    // Glowing cyan rune strip inlaid on each pillar front face
    runeParts.push({
      geo: makeTransformedBox(0.08, 0.66, 0.06, side * 0.72, 0.78, 0.22),
      color: '#88FFFF',
      bottomShade: 0.0,
      topLift: 0.15,
    });
  }
  // Beveled stone arch voussoirs + tall keystone
  for (let i = 0; i < 7; i++) {
    const u = i / 6;
    const ang = lerp(Math.PI * 0.88, Math.PI * 0.12, u);
    const isKey = i === 3;
    const r = isKey ? 0.76 : 0.72;
    stoneParts.push({
      geo: makeTransformedBox(
        isKey ? 0.28 : 0.24,
        isKey ? 0.36 : 0.26,
        isKey ? 0.50 : 0.44,
        Math.cos(ang) * r,
        1.32 + Math.sin(ang) * r,
        0,
        0,
        0,
        ang - Math.PI * 0.5
      ),
      color: isKey ? '#E4E0CE' : '#CFCBB8',
      bottomShade: 0.20,
      topLift: 0.14,
    });
  }
  // Glowing keystone diamond crystal
  const gem = new THREE.OctahedronGeometry(0.14, 0);
  gem.scale(0.85, 1.25, 0.55);
  gem.translate(0, 2.08, 0.25);
  runeParts.push({ geo: gem, color: '#98FFFF', bottomShade: 0.0, topLift: 0.20 });

  // Moss cushion shoulders on shrine crown
  for (const mx of [-0.52, 0.48]) {
    const mg = new THREE.SphereGeometry(0.18, 7, 5);
    mg.scale(1.2, 0.55, 1.1);
    mg.translate(mx, 1.92, 0.05);
    stoneParts.push({ geo: mg, color: '#64C248', bottomShade: 0.24, topLift: 0.14 });
  }

  return {
    stone: makeProtoGroup('ShrinePortalStone', mergeProceduralParts(stoneParts)),
    rune: makeProtoGroup('ShrinePortalRune', mergeProceduralParts(runeParts), {
      color: '#46F4FF',
      emissive: '#22E8FF',
      emissiveIntensity: 1.18,
    }),
  };
}

function buildViaductFinaleProtos(): { arch: THREE.Group; trim: THREE.Group } {
  const archParts: ProceduralPartSpec[] = [];
  // Sculpted sandstone plinth & curved storybook viaduct arch crown (zero blocky cubes)
  const plinth = new THREE.CylinderGeometry(1.74, 1.84, 2.08, 12);
  plinth.scale(1.0, 1.0, 0.22);
  plinth.translate(0, -1.04, 0);
  plinth.computeVertexNormals();
  archParts.push({ geo: plinth, color: '#CEC5AC', bottomShade: 0.30, topLift: 0.08 });

  // Rounded sandstone threshold sill slab
  const sill = new THREE.CylinderGeometry(0.14, 0.15, 3.44, 8);
  sill.rotateZ(Math.PI * 0.5);
  sill.scale(1.0, 0.68, 2.65);
  sill.translate(0, 0.04, 0);
  sill.computeVertexNormals();
  archParts.push({ geo: sill, color: '#E4DCC6', bottomShade: 0.16, topLift: 0.14 });

  // Fluted tapered main arch piers with molded bases & capitals
  for (const px of [-0.88, 0.88]) {
    archParts.push({
      geo: makeTransformedCyl(0.22, 0.26, 0.20, 10, px, 0.16, 0),
      color: '#DCD4BC',
      bottomShade: 0.20,
      topLift: 0.12,
    });
    archParts.push({
      geo: makeTransformedCyl(0.16, 0.20, 1.24, 10, px, 0.86, 0),
      color: '#E6DEC6',
      bottomShade: 0.20,
      topLift: 0.12,
    });
    archParts.push({
      geo: makeTransformedCyl(0.24, 0.18, 0.20, 10, px, 1.54, 0),
      color: '#EFE7D2',
      bottomShade: 0.14,
      topLift: 0.16,
    });
  }

  // Low sculpted sandstone wing piers + mossy pillow caps
  for (const px of [-1.54, 1.54]) {
    const sideDir = Math.sign(px);
    archParts.push({
      geo: makeTransformedCyl(0.16, 0.22, 0.92, 10, px, 0.54, 0),
      color: '#D4CCB4',
      bottomShade: 0.22,
      topLift: 0.10,
    });
    archParts.push({
      geo: makeTransformedBox(0.72, 0.14, 0.34, px - sideDir * 0.28, 1.06, 0),
      color: '#DFD7BF',
      bottomShade: 0.18,
      topLift: 0.12,
    });
    const mossCap = new THREE.SphereGeometry(0.18, 8, 5);
    mossCap.scale(1.12, 0.38, 0.95);
    mossCap.translate(px, 1.15, 0);
    mossCap.computeVertexNormals();
    archParts.push({ geo: mossCap, color: '#64BC46', bottomShade: 0.20, topLift: 0.16 });
  }

  // Smooth 12-segment curved stone archway ring with oversized sunlit-gold keystone
  for (let i = 0; i < 11; i++) {
    const u = i / 10;
    const ang = lerp(Math.PI * 0.92, Math.PI * 0.08, u);
    const isKey = i === 5;
    const r = isKey ? 0.90 : 0.86;
    const seg = new THREE.CylinderGeometry(
      isKey ? 0.17 : 0.135,
      isKey ? 0.14 : 0.125,
      isKey ? 0.32 : 0.26,
      8
    );
    seg.scale(1.0, 1.0, isKey ? 1.55 : 1.35);
    seg.rotateZ(ang - Math.PI * 0.5);
    seg.translate(Math.cos(ang) * r, 1.54 + Math.sin(ang) * r, 0);
    seg.computeVertexNormals();
    archParts.push({
      geo: seg,
      color: isKey ? '#F8DF8A' : '#E5DEC8',
      bottomShade: 0.16,
      topLift: 0.16,
    });
  }

  // Sunpetal Storybook Sun-Gate crown: golden sunburst medallion + 12 radiant sunbeams + warm ivory core
  const sunY = 2.52;
  const sunZ = 0.22;
  const sunRim = new THREE.TorusGeometry(0.27, 0.042, 8, 20);
  sunRim.translate(0, sunY, sunZ);
  sunRim.computeVertexNormals();
  archParts.push({ geo: sunRim, color: '#E8B634', bottomShade: 0.12, topLift: 0.16 });
  const sunDisc = new THREE.CylinderGeometry(0.25, 0.25, 0.10, 16);
  sunDisc.rotateX(Math.PI * 0.5);
  sunDisc.translate(0, sunY, sunZ - 0.01);
  sunDisc.computeVertexNormals();
  archParts.push({ geo: sunDisc, color: '#FFDC5C', bottomShade: 0.08, topLift: 0.18 });
  const sunCore = new THREE.SphereGeometry(0.14, 10, 8);
  sunCore.scale(1.0, 1.0, 0.45);
  sunCore.translate(0, sunY, sunZ + 0.05);
  sunCore.computeVertexNormals();
  archParts.push({ geo: sunCore, color: '#FFF3B0', bottomShade: 0.04, topLift: 0.20 });
  for (let rIdx = 0; rIdx < 12; rIdx++) {
    const rAng = (rIdx / 12) * Math.PI * 2;
    const isLong = rIdx % 2 === 0;
    const rayLen = isLong ? 0.22 : 0.14;
    const rayR = 0.30 + rayLen * 0.44;
    const ray = new THREE.ConeGeometry(isLong ? 0.048 : 0.036, rayLen, 6);
    ray.rotateZ(rAng - Math.PI * 0.5);
    ray.scale(1.0, 1.0, 0.45);
    ray.translate(Math.cos(rAng) * rayR, sunY + Math.sin(rAng) * rayR, sunZ);
    ray.computeVertexNormals();
    archParts.push({ geo: ray, color: isLong ? '#FFDC5C' : '#FFE884', bottomShade: 0.08, topLift: 0.18 });
  }

  // Mossy vine garlands + pastel meadow blossoms draping across arch shoulders & wing piers
  const garlandSides = [-1, 1] as const;
  const blossomPalette = ['#FFF6D8', '#FFADC6', '#FFE066'];
  for (const side of garlandSides) {
    const vineCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(side * 1.54, 1.12, 0.18),
      new THREE.Vector3(side * 1.24, 1.38, 0.20),
      new THREE.Vector3(side * 0.96, 1.66, 0.21),
      new THREE.Vector3(side * 0.68, 2.18, 0.20),
      new THREE.Vector3(side * 0.34, 2.40, 0.18),
    ]);
    const vineGeo = new THREE.TubeGeometry(vineCurve, 14, 0.044, 6, false);
    vineGeo.computeVertexNormals();
    archParts.push({ geo: vineGeo, color: '#4E9E36', bottomShade: 0.22, topLift: 0.14 });
    for (let li = 0; li < 6; li++) {
      const t = (li + 0.5) / 6;
      const pt = vineCurve.getPoint(t);
      const leaf = new THREE.SphereGeometry(0.088, 7, 5);
      leaf.scale(1.25, 0.56, 0.72);
      leaf.rotateZ(side * (0.4 + li * 0.22));
      leaf.translate(pt.x + side * (li % 2 === 0 ? 0.06 : -0.05), pt.y + (li % 2 === 0 ? 0.04 : -0.04), pt.z + 0.03);
      leaf.computeVertexNormals();
      archParts.push({ geo: leaf, color: li % 2 === 0 ? '#66BE46' : '#58AE3C', bottomShade: 0.16, topLift: 0.16 });
      if (li % 2 === 1 || li === 0) {
        const bCol = blossomPalette[(li + (side > 0 ? 1 : 0)) % blossomPalette.length];
        const bloom = new THREE.SphereGeometry(0.066, 7, 5);
        bloom.scale(1.12, 1.0, 0.68);
        bloom.translate(pt.x + side * 0.02, pt.y + 0.05, pt.z + 0.075);
        bloom.computeVertexNormals();
        archParts.push({ geo: bloom, color: bCol, bottomShade: 0.08, topLift: 0.18 });
      }
    }
    // Wing-pier buttercup & daisy sprigs
    for (let bi = 0; bi < 2; bi++) {
      const bf = new THREE.SphereGeometry(0.055, 6, 5);
      bf.scale(1.15, 0.85, 0.90);
      bf.translate(side * (1.46 + bi * 0.14), 1.21 + bi * 0.02, 0.10 - bi * 0.08);
      bf.computeVertexNormals();
      archParts.push({ geo: bf, color: blossomPalette[(bi + (side > 0 ? 2 : 0)) % blossomPalette.length], bottomShade: 0.06, topLift: 0.16 });
    }

    // Twin hanging brass meadow lanterns glowing honey-gold beneath arch haunches
    const lx = side * 0.64;
    const chain = makeTransformedCyl(0.016, 0.016, 0.24, 6, lx, 1.96, 0.04);
    archParts.push({ geo: chain, color: '#7A5E32', bottomShade: 0.18, topLift: 0.12 });
    const lCap = new THREE.ConeGeometry(0.115, 0.10, 8);
    lCap.translate(lx, 1.83, 0.04);
    lCap.computeVertexNormals();
    archParts.push({ geo: lCap, color: '#C89A40', bottomShade: 0.16, topLift: 0.18 });
    const lBulb = new THREE.SphereGeometry(0.082, 8, 7);
    lBulb.scale(0.95, 1.18, 0.95);
    lBulb.translate(lx, 1.71, 0.04);
    lBulb.computeVertexNormals();
    archParts.push({ geo: lBulb, color: '#FFF6B0', bottomShade: 0.0, topLift: 0.22 });
    const lRing = new THREE.TorusGeometry(0.086, 0.018, 6, 12);
    lRing.rotateX(Math.PI * 0.5);
    lRing.translate(lx, 1.75, 0.04);
    lRing.computeVertexNormals();
    archParts.push({ geo: lRing, color: '#FFBC38', bottomShade: 0.08, topLift: 0.20 });
    const lBase = makeTransformedCyl(0.072, 0.050, 0.06, 8, lx, 1.60, 0.04);
    archParts.push({ geo: lBase, color: '#9E762E', bottomShade: 0.18, topLift: 0.14 });
  }

  // Curved beveled sandstone stair pedestals & bollards for Finale stairs with moss & buttercup accents
  const trimParts: ProceduralPartSpec[] = [];
  const baseStep = new THREE.CylinderGeometry(0.11, 0.12, 1.02, 8);
  baseStep.rotateZ(Math.PI * 0.5);
  baseStep.scale(1.0, 0.72, 1.15);
  baseStep.translate(0, 0.06, 0);
  baseStep.computeVertexNormals();
  trimParts.push({ geo: baseStep, color: '#E2DAC4', bottomShade: 0.18, topLift: 0.14 });
  for (const bx of [-0.40, 0.40]) {
    const bSide = Math.sign(bx);
    trimParts.push({
      geo: makeTransformedCyl(0.115, 0.135, 0.40, 10, bx, 0.24, 0),
      color: '#EAE2CE',
      bottomShade: 0.16,
      topLift: 0.14,
    });
    const cap = new THREE.SphereGeometry(0.125, 8, 6);
    cap.scale(1.0, 0.64, 1.0);
    cap.translate(bx, 0.45, 0);
    cap.computeVertexNormals();
    trimParts.push({ geo: cap, color: '#F5EBC8', bottomShade: 0.12, topLift: 0.16 });
    const bMoss = new THREE.SphereGeometry(0.086, 7, 5);
    bMoss.scale(1.18, 0.44, 0.96);
    bMoss.translate(bx - bSide * 0.05, 0.49, 0.05);
    bMoss.computeVertexNormals();
    trimParts.push({ geo: bMoss, color: '#66BE46', bottomShade: 0.14, topLift: 0.16 });
    const bCup = new THREE.SphereGeometry(0.044, 6, 5);
    bCup.translate(bx - bSide * 0.02, 0.54, 0.08);
    bCup.computeVertexNormals();
    trimParts.push({ geo: bCup, color: bSide < 0 ? '#FFE066' : '#FFF6D8', bottomShade: 0.04, topLift: 0.18 });
  }

  return {
    arch: makeProtoGroup('ViaductArchFinale', mergeProceduralParts(archParts)),
    trim: makeProtoGroup('ViaductStairTrim', mergeProceduralParts(trimParts)),
  };
}

function buildSpikeHangerProto(): THREE.Group {
  const parts: ProceduralPartSpec[] = [];
  // Local origin at spike_platform rear center (z = -0.44, y = spikeTop):
  // Twin recessed forged-iron & stone columns descending -1.85m onto Saw Terrace rear edge
  for (const side of [-1, 1]) {
    parts.push({
      geo: makeTransformedBox(0.14, 1.98, 0.16, side * 0.58, -0.82, 0.0),
      color: '#525E6C',
      bottomShade: 0.30,
      topLift: 0.12,
    });
    // Masonry footing collar on terrace
    parts.push({
      geo: makeTransformedBox(0.26, 0.22, 0.28, side * 0.58, -1.70, 0.0),
      color: '#88929E',
      bottomShade: 0.24,
      topLift: 0.10,
    });
    // Forward iron cantilever arm clamping into the rear of the spike bar (z = 0..+0.52)
    parts.push({
      geo: makeTransformedBox(0.12, 0.14, 0.58, side * 0.58, -0.14, 0.26),
      color: '#465260',
      bottomShade: 0.22,
      topLift: 0.14,
    });
  }
  // Top structural iron lintel beam joining columns
  parts.push({
    geo: makeTransformedBox(1.32, 0.16, 0.20, 0, 0.12, 0.0),
    color: '#5E6B7B',
    bottomShade: 0.22,
    topLift: 0.14,
  });
  return makeProtoGroup('SpikeHanger', mergeProceduralParts(parts));
}

function buildEmberBedrockProtos(): { rock: THREE.Group; glow: THREE.Group } {
  const rockParts: ProceduralPartSpec[] = [];
  const glowParts: ProceduralPartSpec[] = [];
  // Recessed volcanic basalt gorge rock wall backing behind fire_flames chasms (strictly z <= -0.30, y <= 0.62!)
  rockParts.push({
    geo: makeTransformedBox(0.96, 1.72, 0.28, 0, -0.84, -0.58),
    color: '#463430',
    bottomShade: 0.40,
    topLift: 0.06,
  });
  // Gnarled basalt shelf boulders tucked onto submerged hearth sill & recessed canyon wall (z <= -0.30)
  for (const side of [-1, 1]) {
    for (let k = 0; k < 3; k++) {
      const rGeo = new THREE.DodecahedronGeometry(0.18, 0);
      rGeo.scale(1.15, 0.74, 0.95);
      rGeo.translate(side * (0.28 + (k % 2) * 0.12), 0.34 - k * 0.56, -0.44 - k * 0.04);
      rockParts.push({ geo: rGeo, color: '#5A4139', bottomShade: 0.34, topLift: 0.08 });
    }
    // Recessed magma vein segments nestled deep along rear basalt rock wall (never crossing front water z!)
    glowParts.push({
      geo: makeTransformedBox(0.055, 0.34, 0.06, side * 0.24, 0.18, -0.39, 0, 0, side * 0.32),
      color: '#FF7818',
      bottomShade: 0.0,
      topLift: 0.20,
    });
    glowParts.push({
      geo: makeTransformedBox(0.05, 0.28, 0.06, side * 0.16, -0.42, -0.40, 0, 0, -side * 0.28),
      color: '#FF6A14',
      bottomShade: 0.0,
      topLift: 0.20,
    });
  }
  // Glowing molten hearth fissure cracks tucked along submerged hearth sill (z <= -0.30, y <= 0.62)
  glowParts.push({
    geo: makeTransformedBox(0.76, 0.14, 0.48, 0, -1.65, -0.54),
    color: '#FF6A14',
    bottomShade: 0.0,
    topLift: 0.20,
  });
  glowParts.push({
    geo: makeTransformedBox(0.54, 0.10, 0.22, 0, -0.98, -0.44, 0, 0, 0.08),
    color: '#FF7A20',
    bottomShade: 0.0,
    topLift: 0.20,
  });

  return {
    rock: makeProtoGroup('EmberBedrock', mergeProceduralParts(rockParts)),
    glow: makeProtoGroup('EmberBedrockGlow', mergeProceduralParts(glowParts), {
      color: '#FF7A20',
      emissive: '#FF5810',
      emissiveIntensity: 1.48,
    }),
  };
}

function buildStoryVignetteProtos(): {
  crate: THREE.Group;
  barrel: THREE.Group;
  lantern: THREE.Group;
  lanternGlow: THREE.Group;
} {
  // Crate mapped to BR cedar planks + TR brass corners in hero_props_atlas
  const crateParts: ProceduralPartSpec[] = [
    { geo: makeTransformedBox(0.38, 0.38, 0.38, 0, 0.19, 0), color: '#FFFFFF', bottomShade: 0.22, topLift: 0.08, atlasQuad: 'br' },
    { geo: makeTransformedBox(0.41, 0.06, 0.41, 0, 0.03, 0), color: '#E8D2BA', bottomShade: 0.20, topLift: 0.08, atlasQuad: 'tr' },
    { geo: makeTransformedBox(0.41, 0.06, 0.41, 0, 0.35, 0), color: '#E8D2BA', bottomShade: 0.16, topLift: 0.10, atlasQuad: 'tr' },
  ];
  const barrelParts: ProceduralPartSpec[] = [
    { geo: makeTransformedCyl(0.16, 0.16, 0.46, 12, 0, 0.23, 0), color: '#FFFFFF', bottomShade: 0.24, topLift: 0.08, atlasQuad: 'br' },
    { geo: makeTransformedCyl(0.19, 0.19, 0.24, 12, 0, 0.23, 0), color: '#F6E8D8', bottomShade: 0.20, topLift: 0.10, atlasQuad: 'br' },
    { geo: makeTransformedCyl(0.175, 0.175, 0.045, 12, 0, 0.08, 0), color: '#6E7A88', bottomShade: 0.22, topLift: 0.12, atlasQuad: 'tr' },
    { geo: makeTransformedCyl(0.175, 0.175, 0.045, 12, 0, 0.38, 0), color: '#6E7A88', bottomShade: 0.20, topLift: 0.14, atlasQuad: 'tr' },
  ];
  const lanternParts: ProceduralPartSpec[] = [
    { geo: makeTransformedCyl(0.045, 0.055, 0.62, 8, 0, 0.31, 0), color: '#E8D0B4', bottomShade: 0.28, topLift: 0.08, atlasQuad: 'br' },
    { geo: makeTransformedBox(0.24, 0.05, 0.06, 0.10, 0.60, 0), color: '#E8D0B4', bottomShade: 0.20, topLift: 0.10, atlasQuad: 'br' },
    { geo: makeTransformedBox(0.14, 0.04, 0.14, 0.18, 0.53, 0), color: '#647080', bottomShade: 0.20, topLift: 0.14, atlasQuad: 'tr' },
    { geo: makeTransformedBox(0.12, 0.03, 0.12, 0.18, 0.37, 0), color: '#647080', bottomShade: 0.24, topLift: 0.10, atlasQuad: 'tr' },
  ];
  const lanternGlowParts: ProceduralPartSpec[] = [
    { geo: makeTransformedBox(0.10, 0.13, 0.10, 0.18, 0.45, 0), color: '#FFE8A0', bottomShade: 0.0, topLift: 0.15 },
  ];

  return {
    crate: makeProtoGroup('StoryCrate', mergeProceduralParts(crateParts)),
    barrel: makeProtoGroup('StoryBarrel', mergeProceduralParts(barrelParts)),
    lantern: makeProtoGroup('StoryLantern', mergeProceduralParts(lanternParts)),
    lanternGlow: makeProtoGroup('StoryLanternGlow', mergeProceduralParts(lanternGlowParts), {
      color: '#FFDA70',
      emissive: '#FFB434',
      emissiveIntensity: 1.38,
    }),
  };
}

// ---- Lightweight Fallback Factory (only if a .glb fails to load) ------------

function createFallbackModel(name: string): THREE.Group {
  const g = new THREE.Group();
  if (name.startsWith('grass_cap')) {
    const m = new THREE.Mesh(
      new THREE.BoxGeometry(1.0, 0.24, 1.5),
      new THREE.MeshStandardMaterial({ color: '#6EC034', roughness: 0.62 })
    );
    m.position.y = -0.11;
    g.add(m);
  } else if (name.startsWith('dirt_')) {
    const w = name === 'dirt_slab_wide' ? 1.98 : 0.98;
    const m = new THREE.Mesh(
      new THREE.BoxGeometry(w, 0.98, 1.42),
      new THREE.MeshStandardMaterial({ color: '#C77B4A', roughness: 0.72 })
    );
    m.position.y = -0.5;
    g.add(m);
  } else if (name.startsWith('mountain_')) {
    const rock = new THREE.Mesh(
      new THREE.ConeGeometry(0.95, 1.0, 7),
      new THREE.MeshStandardMaterial({ color: '#5C7C9C', flatShading: true })
    );
    rock.position.y = 0.5;
    g.add(rock);
  } else if (name === 'cloud_puff') {
    const mat = new THREE.MeshStandardMaterial({ color: '#FFFFFF', roughness: 0.9 });
    const s = new THREE.Mesh(new THREE.SphereGeometry(0.5, 12, 8), mat);
    s.scale.set(2.0, 0.9, 0.9);
    g.add(s);
  } else {
    const s = new THREE.Mesh(
      new THREE.DodecahedronGeometry(0.14, 0),
      new THREE.MeshStandardMaterial({ color: '#68CC4E', roughness: 0.7 })
    );
    s.position.y = 0.1;
    g.add(s);
  }
  return g;
}

// ---- Universal Static InstancedMesh Batcher ---------------------------------

const _tmpPos = new THREE.Vector3();
const _tmpQuat = new THREE.Quaternion();
const _tmpScale = new THREE.Vector3();
const _tmpEuler = new THREE.Euler();
const _tmpMat = new THREE.Matrix4();
const _whiteColor = new THREE.Color('#FFFFFF');

function composeMatrixInto(
  out: THREE.Matrix4,
  x: number,
  y: number,
  z: number,
  rx = 0,
  ry = 0,
  rz = 0,
  sx = 1,
  sy = 1,
  sz = 1
): THREE.Matrix4 {
  _tmpPos.set(x, y, z);
  _tmpEuler.set(rx, ry, rz);
  _tmpQuat.setFromEuler(_tmpEuler);
  _tmpScale.set(sx, sy, sz);
  return out.compose(_tmpPos, _tmpQuat, _tmpScale);
}

function composeMatrix(
  x: number,
  y: number,
  z: number,
  rx = 0,
  ry = 0,
  rz = 0,
  sx = 1,
  sy = 1,
  sz = 1
): THREE.Matrix4 {
  return composeMatrixInto(new THREE.Matrix4(), x, y, z, rx, ry, rz, sx, sy, sz);
}

interface InstanceBucket {
  modelKey: string;
  castShadow: boolean;
  receiveShadow: boolean;
  items: Array<{ matrix: THREE.Matrix4; color: THREE.Color | null }>;
  hasColor: boolean;
}

const SPATIAL_CHUNK_WIDTH = 14.8;
const SPATIAL_CHUNK_ORIGIN_X = -3.6;
// Spatially chunk the heaviest bulk terrain/grass/foliage/tree/arch models so off-screen Acts 2-4
// are cleanly frustum-culled while NEVER splitting tiny count <= 4 batches!
const CHUNKED_MODEL_KEYS = new Set<string>([
  'grass_tuft',
  'pine_tree',
  'tree_round_canopy',
  'meadow_bush',
  'flower_cluster',
  'hill_mound_striped',
  'stone_arch',
  'castle_colonnade_arch',
  'castle_colonnade_end_pier',
  'castle_chain_hang',
  'castle_lancet_glow',
  'wall_brazier_sconce',
  'canopy_distant_grove',
  'canopy_understory_ridge',
  'canopy_arch_tree',
  'canopy_overstory_bough',
  'canopy_fern_cluster',
  'canopy_moss_boulder',
  'canopy_creeping_root',
  'volcanic_caldera_peak',
  'volcanic_basalt_ridge',
  'lava_vent_chimney',
  'volcanic_cliff_outcrop',
  'volcanic_boulder',
  'sky_cloud_bank',
  'sky_isle_bg',
  'glacier_peak',
  'glacier_ice_floe',
  'frosted_pine',
  'glacier_crystal',
  'glacier_icicle',
  'whimsy_crescent_spire',
  'whimsy_floating_isle',
  'whimsy_dream_tree',
  'whimsy_rim_star',
  'whimsy_crystal_cluster',
  'whimsy_star_lantern',
  'whimsy_star_brazier',
]);

// High-triangle foreground/midground landmarks vs deep background layers (wider frustum at Z=-10)
const TIGHT_CHUNK_MODEL_KEYS = new Set<string>(['stone_arch']);
const TIGHT_CHUNK_WIDTH = 11.0;
const BACKDROP_CHUNK_MODEL_KEYS = new Set<string>([
  'hill_mound_striped',
  'pine_tree',
  'tree_round_canopy',
  'castle_colonnade_arch',
  'castle_colonnade_end_pier',
  'castle_chain_hang',
  'castle_lancet_glow',
  'wall_brazier_sconce',
  'canopy_distant_grove',
  'canopy_understory_ridge',
  'canopy_arch_tree',
  'canopy_overstory_bough',
  'volcanic_caldera_peak',
  'volcanic_basalt_ridge',
  'lava_vent_chimney',
  'sky_cloud_bank',
  'sky_isle_bg',
  'glacier_peak',
  'glacier_ice_floe',
  'frosted_pine',
  'whimsy_crescent_spire',
  'whimsy_floating_isle',
  'whimsy_dream_tree',
]);
const BACKDROP_CHUNK_WIDTH = 20.0;
const BACKDROP_CHUNK_ORIGIN_X = -5.5;

function countGroupTriangles(group: THREE.Object3D): number {
  let tris = 0;
  group.traverse((c: any) => {
    if (!c.isMesh || !c.geometry) return;
    const g = c.geometry as THREE.BufferGeometry;
    if (g.index) tris += Math.floor(g.index.count / 3);
    else if (g.attributes?.position) tris += Math.floor(g.attributes.position.count / 3);
  });
  return tris;
}

class ModelInstanceBatcher {
  private buckets = new Map<string, InstanceBucket>();
  private spatialChunking: boolean;

  constructor(spatialChunking = true) {
    this.spatialChunking = spatialChunking;
  }

  add(
    modelKey: string,
    matrix: THREE.Matrix4,
    {
      color = null,
      castShadow = true,
      receiveShadow = true,
    }: {
      color?: THREE.Color | null;
      castShadow?: boolean;
      receiveShadow?: boolean;
    } = {}
  ): void {
    // Collect per (modelKey, castShadow, receiveShadow) first; build() decides smart spatial chunking
    // so tiny count <= 4 batches are NEVER split into wasteful 1-2 instance draw calls!
    const bKey = `${modelKey}|${castShadow ? 1 : 0}|${receiveShadow ? 1 : 0}`;
    let bucket = this.buckets.get(bKey);
    if (!bucket) {
      bucket = { modelKey, castShadow, receiveShadow, items: [], hasColor: false };
      this.buckets.set(bKey, bucket);
    }
    if (color) bucket.hasColor = true;
    bucket.items.push({ matrix, color });
  }

  build(
    parent: THREE.Object3D,
    models: Record<string, THREE.Group | null>,
    disposables: Disposable[]
  ): THREE.InstancedMesh[] {
    const created: THREE.InstancedMesh[] = [];
    for (const bucket of this.buckets.values()) {
      const { modelKey, castShadow, receiveShadow, items, hasColor } = bucket;
      if (items.length === 0) continue;

      let proto = models[modelKey];
      if (!proto) {
        proto = createFallbackModel(modelKey);
        models[modelKey] = proto;
      }
      proto.updateMatrixWorld(true);

      const protoTris = countGroupTriangles(proto);
      let minX = Infinity;
      let maxX = -Infinity;
      for (let i = 0; i < items.length; i++) {
        const x = items[i].matrix.elements[12];
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
      }
      const xSpan = maxX - minX;

      const isTight = TIGHT_CHUNK_MODEL_KEYS.has(modelKey);
      const isBackdrop = BACKDROP_CHUNK_MODEL_KEYS.has(modelKey);
      const chunkWidth = isTight
        ? TIGHT_CHUNK_WIDTH
        : isBackdrop
          ? BACKDROP_CHUNK_WIDTH
          : SPATIAL_CHUNK_WIDTH;
      const chunkOriginX = isTight
        ? -1.0
        : isBackdrop
          ? BACKDROP_CHUNK_ORIGIN_X
          : SPATIAL_CHUNK_ORIGIN_X;

      // Smart chunking: NEVER split tiny count <= 4 batches; spatially chunk heavy world-spanning
      // batches so offscreen Acts 2-4 frustum-cull cleanly without wasting draw calls!
      const totalBucketTris = protoTris * items.length;
      const shouldChunk =
        this.spatialChunking &&
        items.length > 4 &&
        xSpan > chunkWidth * 1.15 &&
        (CHUNKED_MODEL_KEYS.has(modelKey) || totalBucketTris >= 14000);

      let chunkLists: Array<typeof items>;
      if (shouldChunk) {
        const byBin = new Map<number, typeof items>();
        for (let i = 0; i < items.length; i++) {
          const it = items[i];
          const bin = Math.floor((it.matrix.elements[12] - chunkOriginX) / chunkWidth);
          let list = byBin.get(bin);
          if (!list) {
            list = [];
            byBin.set(bin, list);
          }
          list.push(it);
        }
        const sortedBins = [...byBin.entries()].sort((a, b) => a[0] - b[0]);
        // Only merge tiny orphan edge chunks (< 3K tris) so high-tri arches never collapse across Acts!
        const merged: Array<{ bin: number; list: typeof items }> = [];
        for (let bi = 0; bi < sortedBins.length; bi++) {
          const [bin, list] = sortedBins[bi];
          const isTiny =
            !TIGHT_CHUNK_MODEL_KEYS.has(modelKey) &&
            list.length <= 2 &&
            list.length * protoTris < 3000;
          if (isTiny && merged.length > 0 && Math.abs(bin - merged[merged.length - 1].bin) <= 1) {
            merged[merged.length - 1].list.push(...list);
          } else if (isTiny && bi + 1 < sortedBins.length && Math.abs(sortedBins[bi + 1][0] - bin) <= 1) {
            sortedBins[bi + 1][1].unshift(...list);
          } else {
            merged.push({ bin, list });
          }
        }
        chunkLists = merged.map((m) => m.list);
      } else {
        chunkLists = [items];
      }

      proto.traverse((child: any) => {
        if (!child.isMesh || !child.geometry) return;
        const localMat = child.matrixWorld.clone();

        for (let ci = 0; ci < chunkLists.length; ci++) {
          const chunkItems = chunkLists[ci];
          if (chunkItems.length === 0) continue;

          const inst = new THREE.InstancedMesh(child.geometry, child.material, chunkItems.length);
          inst.name =
            chunkLists.length > 1
              ? `Inst_${modelKey}_${child.name || 'mesh'}_c${ci}`
              : `Inst_${modelKey}_${child.name || 'mesh'}`;
          inst.castShadow = castShadow;
          inst.receiveShadow = receiveShadow;

          // Always populate instanceColor on clay/backdrop meshes so they share unified WebGLPrograms,
          // while untinted standard PBR metal accents (e.g. AnchorIron) reuse non-color PBR programs!
          const forceInstColor =
            hasColor ||
            Boolean(child.material?.userData?.__clayShadingApplied) ||
            Boolean(child.material?.userData?.__backdropClay);
          for (let i = 0; i < chunkItems.length; i++) {
            const it = chunkItems[i];
            _tmpMat.multiplyMatrices(it.matrix, localMat);
            inst.setMatrixAt(i, _tmpMat);
            if (forceInstColor) {
              const useTint = hasColor && Boolean(it.color);
              inst.setColorAt(i, useTint && it.color ? it.color : _whiteColor);
            }
          }
          inst.instanceMatrix.needsUpdate = true;
          if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
          inst.computeBoundingSphere();
          if (inst.boundingSphere) inst.boundingSphere.radius += 1.5;

          parent.add(inst);
          created.push(inst);
          disposables.push(inst);
        }
      });
    }
    return created;
  }
}

// ---- Floor Span & Gap Calculation -------------------------------------------

interface SpanInterval {
  a: number;
  b: number;
}

function computeGapIntervals(rawGaps: number[] | undefined, worldWPx: number): SpanInterval[] {
  const starts: number[] = [];
  if (Array.isArray(rawGaps)) {
    for (const g of rawGaps) {
      const gx = Number(g);
      if (Number.isFinite(gx) && gx >= 0 && gx < worldWPx) starts.push(gx);
    }
  }
  starts.sort((a, b) => a - b);
  const merged: SpanInterval[] = [];
  for (const gx of starts) {
    const a = clamp(gx, 0, worldWPx);
    const b = clamp(gx + FLOOR_GAP_W, 0, worldWPx);
    if (b <= a) continue;
    if (merged.length === 0) {
      merged.push({ a, b });
    } else {
      const prev = merged[merged.length - 1];
      if (a <= prev.b + 0.5) prev.b = Math.max(prev.b, b);
      else merged.push({ a, b });
    }
  }
  return merged;
}

function computeFloorSpans(gapIntervals: SpanInterval[], worldWPx: number): SpanInterval[] {
  const spans: SpanInterval[] = [];
  let cursor = 0;
  for (const gap of gapIntervals) {
    if (gap.a > cursor + 0.5) spans.push({ a: cursor, b: gap.a });
    cursor = Math.max(cursor, gap.b);
  }
  if (cursor < worldWPx - 0.5) spans.push({ a: cursor, b: worldWPx });

  const apronPx = 160;
  if (spans.length === 0) {
    spans.push({ a: -apronPx, b: 0 }, { a: worldWPx, b: worldWPx + apronPx });
  } else {
    if (spans[0].a <= 0.5) spans[0].a = -apronPx;
    else spans.unshift({ a: -apronPx, b: 0 });
    const last = spans[spans.length - 1];
    if (last.b >= worldWPx - 0.5) last.b = worldWPx + apronPx;
    else spans.push({ a: worldWPx, b: worldWPx + apronPx });
  }
  return spans;
}

// ---- Continuous Hand-Sculpted Organic 2.5D Terrain & Cross-Sections --------

const VALLEY_COOL_ALPINE = new THREE.Color('#8FC4E8');

type SculptCliffKind = 'floor' | 'terrace' | 'pillar' | 'spire' | 'rear' | 'island';

function smoothstep(edge0: number, edge1: number, x: number): number {
  const span = edge1 - edge0;
  if (Math.abs(span) < 1e-6) return x >= edge1 ? 1 : 0;
  const t = clamp((x - edge0) / span, 0, 1);
  return t * t * (3 - 2 * t);
}

function resolveBiomeIdxAtX(
  profile: PhaseVisualProfile | null,
  x3: number,
  worldW3d: number
): 0 | 1 | 2 | 3 {
  if (!profile) return 0;
  if (!profile.isGrandGauntlet) {
    if (profile.phaseCode === '1-2') return 1;
    if (profile.phaseCode === '1-3') return 2;
    if (profile.phaseCode === '1-4') return 3;
    return 0;
  }
  const scale = Math.max(0.5, worldW3d / (4000 / TILE_SIZE));
  if (x3 < 18.5 * scale) return 0;
  if (x3 < 32.5 * scale) return 1;
  if (x3 < 48.0 * scale) return 2;
  if (x3 < 66.5 * scale) return 3;
  return 0;
}

function scallopDropAt(wxPos: number, seed: number, baseDrop = 0.095, amp = 0.215): number {
  const p = wxPos * 1.04 + seed * 0.37;
  const wA = 0.5 + 0.5 * Math.sin(p * 3.1 + 0.65 * Math.sin(p * 1.37 + 0.4));
  const wB = 0.5 + 0.5 * Math.cos(p * 5.3 - 0.55 * Math.cos(p * 2.13 - 0.9));
  const wC = 0.5 + 0.5 * Math.sin(p * 8.9 + seed * 1.1);
  const macro = 0.80 + 0.20 * Math.sin(wxPos * 0.68 + seed * 0.51);
  const lobe = Math.pow(clamp(wA * 0.56 + wB * 0.30 + wC * 0.14, 0, 1), 1.35);
  return baseDrop + amp * lobe * macro;
}

function evalCliffBellyOffset(wxPos: number, wyPos: number, topY: number, seed: number, kind: SculptCliffKind): number {
  const depth = Math.max(0, topY - wyPos);
  const neckT = smoothstep(0.03, 0.24, depth);
  const neckRecess = lerp(-0.092, 0.036, neckT);
  const bellyMask = smoothstep(0.08, 0.32, depth);
  const strataScale = kind === 'rear' || kind === 'island' ? 0.65 : 1.0;
  const strataWave = 0.018 * Math.sin(wyPos * 5.1 + 0.85 * Math.sin(wxPos * 0.92 + seed * 0.3));
  const claySwell =
    0.040 * Math.sin(wxPos * 1.14 + wyPos * 1.48 + seed * 0.71) +
    0.022 * Math.cos(wxPos * 2.42 - wyPos * 2.15 + seed * 1.37);
  return neckRecess + bellyMask * strataScale * (strataWave + claySwell);
}

interface PerimeterPt {
  x: number;
  z: number;
  sx: number;
  sz: number;
  nx: number;
  nz: number;
  arcU: number;
  isBack: boolean;
}

function sampleRoundedRectRing(
  cx: number,
  cz: number,
  hx: number,
  hz: number,
  cornerR: number,
  stepFront: number,
  stepSide: number,
  stepBack: number
): PerimeterPt[] {
  const cr = Math.min(cornerR, hx * 0.45, hz * 0.45);
  const ihx = Math.max(0.002, hx - cr);
  const ihz = Math.max(0.002, hz - cr);
  const xSpineMode = hx >= hz;
  const spineHx = xSpineMode ? Math.max(0, hx - hz) : 0;
  const spineHz = xSpineMode ? 0 : Math.max(0, hz - hx);

  const pts: PerimeterPt[] = [];
  let arcAccum = 0;

  const pushPt = (lx: number, lz: number, nx: number, nz: number, isBack: boolean) => {
    const sx = cx + (xSpineMode ? clamp(lx, -spineHx, spineHx) : 0);
    const sz = cz + (xSpineMode ? 0 : clamp(lz, -spineHz, spineHz));
    const wxP = cx + lx;
    const wzP = cz + lz;
    if (pts.length > 0) {
      const prev = pts[pts.length - 1];
      arcAccum += Math.hypot(wxP - prev.x, wzP - prev.z);
    }
    pts.push({ x: wxP, z: wzP, sx, sz, nx, nz, arcU: arcAccum, isBack });
  };

  const addSeg = (
    x0: number,
    z0: number,
    x1: number,
    z1: number,
    nx: number,
    nz: number,
    step: number,
    isBack: boolean,
    includeStart: boolean
  ) => {
    const len = Math.hypot(x1 - x0, z1 - z0);
    const nSeg = Math.max(1, Math.round(len / Math.max(0.06, step)));
    for (let k = includeStart ? 0 : 1; k <= nSeg; k++) {
      const t = k / nSeg;
      pushPt(lerp(x0, x1, t), lerp(z0, z1, t), nx, nz, isBack);
    }
  };

  const addArc = (ax: number, az: number, a0: number, a1: number, nArc: number, isBack: boolean) => {
    for (let k = 1; k <= nArc; k++) {
      const ang = lerp(a0, a1, k / nArc);
      const ca = Math.cos(ang);
      const sa = Math.sin(ang);
      pushPt(ax + ca * cr, az + sa * cr, ca, sa, isBack && sa < -0.35);
    }
  };

  // Start & end at rear center (0, -hz) moving CCW (back -> left -> front -> right -> back)
  // so front (+Z) sweeps left-to-right (+X) and all FrontSide normals face outward!
  const nArc = 4;
  addSeg(0, -hz, -ihx, -hz, 0, -1, stepBack, true, true);
  addArc(-ihx, -ihz, -Math.PI * 0.5, -Math.PI, nArc, true);
  addSeg(-hx, -ihz, -hx, ihz, -1, 0, stepSide, false, false);
  addArc(-ihx, ihz, Math.PI, Math.PI * 0.5, nArc, false);
  addSeg(-ihx, hz, ihx, hz, 0, 1, stepFront, false, false);
  addArc(ihx, ihz, Math.PI * 0.5, 0, nArc, false);
  addSeg(hx, ihz, hx, -ihz, 1, 0, stepSide, false, false);
  addArc(ihx, -ihz, 0, -Math.PI * 0.5, nArc, true);
  addSeg(ihx, -hz, 0, -hz, 0, -1, stepBack, true, false);

  return pts;
}

function stitchGridNormalsSeam(geo: THREE.BufferGeometry, cols: number, rows: number): void {
  const norm = geo.attributes.normal as THREE.BufferAttribute | undefined;
  if (!norm || cols < 2) return;
  for (let r = 0; r < rows; r++) {
    const iA = r * cols;
    const iB = r * cols + (cols - 1);
    const nx = norm.getX(iA) + norm.getX(iB);
    const ny = norm.getY(iA) + norm.getY(iB);
    const nz = norm.getZ(iA) + norm.getZ(iB);
    const len = Math.hypot(nx, ny, nz);
    if (len > 1e-5) {
      const inv = 1 / len;
      norm.setXYZ(iA, nx * inv, ny * inv, nz * inv);
      norm.setXYZ(iB, nx * inv, ny * inv, nz * inv);
    }
  }
  norm.needsUpdate = true;
}

function mergeIndexedBufferGeometries(geos: THREE.BufferGeometry[]): THREE.BufferGeometry {
  if (geos.length === 1) return geos[0];
  let totalVerts = 0;
  let totalIdx = 0;
  for (let i = 0; i < geos.length; i++) {
    const g = geos[i];
    totalVerts += g.attributes.position.count;
    totalIdx += g.index ? g.index.count : 0;
  }
  const positions = new Float32Array(totalVerts * 3);
  const normals = new Float32Array(totalVerts * 3);
  const uvs = new Float32Array(totalVerts * 2);
  const colors = new Float32Array(totalVerts * 3);
  const indices = totalVerts > 65535 ? new Uint32Array(totalIdx) : new Uint16Array(totalIdx);

  let vOff = 0;
  let iOff = 0;
  for (let gi = 0; gi < geos.length; gi++) {
    const g = geos[gi];
    const p = g.attributes.position as THREE.BufferAttribute;
    const n = g.attributes.normal as THREE.BufferAttribute;
    const u = g.attributes.uv as THREE.BufferAttribute;
    const c = g.attributes.color as THREE.BufferAttribute;
    const idx = g.index as THREE.BufferAttribute;
    const vc = p.count;

    positions.set(p.array as Float32Array, vOff * 3);
    normals.set(n.array as Float32Array, vOff * 3);
    uvs.set(u.array as Float32Array, vOff * 2);
    colors.set(c.array as Float32Array, vOff * 3);

    for (let k = 0; k < idx.count; k++) {
      indices[iOff + k] = idx.getX(k) + vOff;
    }
    vOff += vc;
    iOff += idx.count;
    g.dispose();
  }

  const merged = new THREE.BufferGeometry();
  merged.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  merged.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  merged.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  merged.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  merged.setIndex(new THREE.BufferAttribute(indices, 1));
  merged.computeBoundingSphere();
  merged.computeBoundingBox();
  return merged;
}

interface SculptedTurfSpec {
  x0: number;
  x1: number;
  topY: number;
  zCenter: number;
  scaleZ: number;
  overhangX: number;
  cornerR: number;
  dropScale: number;
  stepFront: number;
  stepBack: number;
  isMound?: boolean;
  seed: number;
  phaseProfile: PhaseVisualProfile | null;
  worldW3d: number;
  valleyBlend?: number;
  localOriginY?: number;
  capStyle?: 'turf' | 'leaf_scallop' | 'basalt_slab' | 'castle_capstone' | 'snow_cap' | 'whimsy_cap';
}

function buildSculptedTurfCapGeo(spec: SculptedTurfSpec): THREE.BufferGeometry {
  const {
    x0,
    x1,
    topY,
    zCenter,
    scaleZ,
    overhangX,
    cornerR,
    dropScale,
    stepFront,
    stepBack,
    isMound = false,
    seed,
    phaseProfile,
    worldW3d,
    valleyBlend = 0,
    localOriginY = 0,
    capStyle = 'turf',
  } = spec;
  const isLeafScallop = capStyle === 'leaf_scallop';
  const isBasaltSlab = capStyle === 'basalt_slab';
  const isCastleCapstone = capStyle === 'castle_capstone';
  const isSnowCap = capStyle === 'snow_cap';
  const isWhimsyCap = capStyle === 'whimsy_cap';

  const cx = (x0 + x1) * 0.5;
  const hx = Math.max(0.24, (x1 - x0) * 0.5 + overhangX);
  const hz = GRASS_CAP_HALF_Z * scaleZ;
  const ring = sampleRoundedRectRing(cx, zCenter, hx, hz, cornerR, stepFront, 0.22, stepBack);
  const cols = ring.length;

  // 9 closed profile rings: medial spine -> flat/pillowed walkable top -> rolled edge -> lush scalloped pillow lobes -> inward tuck
  const PROFILE_N = 9;
  const tInward = [0.0, 0.52, 0.80, 0.94, 1.0, 1.0, 1.0, 0.96, 0.82];
  const outMeters = isCastleCapstone
    ? [0.0, 0.0, 0.0, 0.025, 0.095, 0.098, 0.088, 0.015, -0.090]
    : isBasaltSlab
      ? [0.0, 0.0, 0.0, 0.03, 0.105, 0.115, 0.072, -0.025, -0.115]
      : isSnowCap || isWhimsyCap
        ? [0.0, 0.0, 0.0, 0.015, 0.062, 0.072, 0.048, 0.004, -0.075]
        : [0.0, 0.0, 0.0, 0.0, 0.038, 0.056, 0.040, 0.006, -0.072];
  const ringRgb: Array<[number, number, number]> = isWhimsyCap
    ? [
        [1.00, 1.00, 1.00],
        [0.98, 0.96, 1.00],
        [0.95, 0.91, 1.00],
        [0.88, 0.82, 0.99],
        [0.82, 0.74, 0.96],
        [0.74, 0.64, 0.92],
        [0.98, 0.80, 0.34],
        [0.88, 0.66, 0.22],
        [0.44, 0.32, 0.68],
      ]
    : isSnowCap
    ? [
        [1.00, 1.00, 1.00],
        [0.98, 0.99, 1.00],
        [0.95, 0.98, 1.00],
        [0.88, 0.95, 1.00],
        [0.80, 0.91, 0.99],
        [0.70, 0.86, 0.98],
        [0.58, 0.78, 0.95],
        [0.48, 0.70, 0.90],
        [0.36, 0.58, 0.82],
      ]
    : isCastleCapstone
    ? [
        [0.96, 0.98, 1.00],
        [0.92, 0.95, 0.99],
        [0.88, 0.91, 0.96],
        [0.80, 0.84, 0.92],
        [0.72, 0.76, 0.86],
        [0.60, 0.65, 0.76],
        [0.46, 0.50, 0.62],
        [0.36, 0.40, 0.52],
        [0.28, 0.31, 0.42],
      ]
    : isBasaltSlab
    ? [
        [0.92, 0.94, 0.98],
        [0.90, 0.92, 0.96],
        [0.84, 0.87, 0.92],
        [0.78, 0.80, 0.86],
        [0.66, 0.69, 0.78],
        [0.54, 0.56, 0.66],
        [0.78, 0.42, 0.28],
        [0.62, 0.32, 0.22],
        [0.42, 0.22, 0.16],
      ]
    : isLeafScallop
    ? [
        [0.96, 1.00, 0.78],
        [0.96, 1.00, 0.76],
        [0.90, 0.98, 0.68],
        [0.80, 0.94, 0.56],
        [0.68, 0.89, 0.44],
        [0.54, 0.81, 0.34],
        [0.40, 0.69, 0.26],
        [0.30, 0.56, 0.21],
        [0.22, 0.48, 0.18],
      ]
    : [
        [1.00, 1.00, 0.88],
        [1.00, 1.00, 0.88],
        [0.98, 1.00, 0.84],
        [0.90, 0.96, 0.70],
        [0.80, 0.93, 0.56],
        [0.68, 0.87, 0.44],
        [0.54, 0.78, 0.34],
        [0.42, 0.66, 0.25],
        [0.24, 0.44, 0.16],
      ];

  const totalVerts = cols * PROFILE_N;
  const positions = new Float32Array(totalVerts * 3);
  const uvs = new Float32Array(totalVerts * 2);
  const colors = new Float32Array(totalVerts * 3);
  const indices = new Uint16Array((cols - 1) * (PROFILE_N - 1) * 6);
  const tmpAct = new THREE.Color();
  const tmpCol = new THREE.Color();

  for (let j = 0; j < PROFILE_N; j++) {
    const tIn = tInward[j];
    const outBase = outMeters[j];
    const [baseR, baseG, baseB] = ringRgb[j];

    for (let i = 0; i < cols; i++) {
      const p = ring[i];
      const isFrontOrSide = p.nz > -0.35;
      const baseScallop =
        scallopDropAt(p.x + p.z * 0.45, seed, 0.12, 0.245) *
        dropScale *
        (isFrontOrSide ? 1.0 : 0.58);
      const leafWave = isLeafScallop
        ? (0.52 +
            0.48 * Math.abs(Math.sin((p.x + p.z * 0.35) * 9.8 + seed * 0.7))) *
          (0.84 + 0.16 * Math.abs(Math.sin((p.x - p.z * 0.25) * 19.6 + seed * 1.1)))
        : 1.0;
      const slabFacet = isBasaltSlab
        ? 0.84 +
          0.30 * Math.sign(Math.sin(p.x * 3.1 + seed)) * Math.pow(Math.abs(Math.sin(p.x * 3.1 + seed)), 0.45) +
          0.14 * Math.cos(p.x * 6.8 + seed * 1.3)
        : 1.0;
      const drop = isCastleCapstone
        ? 0.185
        : isBasaltSlab
          ? Math.max(0.16, baseScallop * 1.48 * slabFacet)
          : isLeafScallop
            ? baseScallop * 0.88 * leafWave
            : baseScallop;
      const pillowOut =
        !isCastleCapstone && j >= 4 && j <= 6
          ? (0.018 + 0.028 * clamp((drop - 0.095) / 0.215, 0, 1)) *
            (j === 6 ? 0.65 : 1.0) *
            (isLeafScallop ? 0.72 : 1.0)
          : 0.0;

      const outM = outBase + pillowOut;
      const wxP = lerp(p.sx, p.x, tIn) + p.nx * outM;
      const wzP = lerp(p.sz, p.z, tIn) + p.nz * outM;

      const localGz = (wzP - zCenter) / Math.max(0.01, scaleZ);
      const rollX =
        0.016 * Math.pow(smoothstep(hx - 0.16, hx, Math.abs(wxP - cx)), 2.0);
      const topSurfY =
        topY - GRASS_CAP_TOP_OFFSET + sampleGrassCapLocalTopY(localGz) - rollX;
      const moundLift =
        isMound && j <= 2 && localGz < 0.04
          ? 0.018 * ( 1.0 - smoothstep( -0.58, 0.04, localGz) )
          : 0.0;

      let wyP: number;
      if (j <= 2) wyP = topSurfY + moundLift;
      else if (j === 3) wyP = topSurfY - 0.014;
      else if (j === 4) wyP = topY - 0.036 - rollX * 0.5;
      else if (j === 5) wyP = topY - 0.044 - drop * 0.46;
      else if (j === 6) wyP = topY - 0.044 - drop * 0.84;
      else if (j === 7) wyP = topY - 0.044 - drop;
      else wyP = topY - 0.044 - drop * 0.86;

      const vIdx = j * cols + i;
      positions[vIdx * 3] = wxP;
      positions[vIdx * 3 + 1] = wyP - localOriginY;
      positions[vIdx * 3 + 2] = wzP;

      uvs[vIdx * 2] = wxP * 0.42;
      uvs[vIdx * 2 + 1] = wzP * 0.42;

      tmpCol.setRGB(baseR, baseG, baseB);
      if (phaseProfile && !isSnowCap && !isWhimsyCap) {
        sampleActColorAtX(phaseProfile, 'turf', wxP, worldW3d, tmpAct);
        tmpCol.multiply(tmpAct);
      }
      if (valleyBlend > 0) {
        tmpCol.lerp(VALLEY_COOL_ALPINE, valleyBlend);
      }
      colors[vIdx * 3] = tmpCol.r;
      colors[vIdx * 3 + 1] = tmpCol.g;
      colors[vIdx * 3 + 2] = tmpCol.b;
    }
  }

  let ic = 0;
  for (let j = 0; j < PROFILE_N - 1; j++) {
    for (let i = 0; i < cols - 1; i++) {
      const a = j * cols + i;
      const b = a + 1;
      const c = a + cols;
      const d = c + 1;
      indices[ic++] = a;
      indices[ic++] = c;
      indices[ic++] = b;
      indices[ic++] = b;
      indices[ic++] = c;
      indices[ic++] = d;
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.setIndex(new THREE.BufferAttribute(indices, 1));
  geo.computeVertexNormals();
  stitchGridNormalsSeam(geo, cols, PROFILE_N);
  // Ensure medial spine normals point cleanly +Y when multiple perimeter vertices share spine coords
  const normAttr = geo.attributes.normal as THREE.BufferAttribute;
  for (let i = 0; i < cols; i++) {
    const ny = normAttr.getY(i);
    if (!Number.isFinite(ny) || ny < 0.7) {
      normAttr.setXYZ(i, 0, 1, 0);
    }
  }
  normAttr.needsUpdate = true;
  geo.computeBoundingSphere();
  return geo;
}

interface SculptedCliffSpec {
  x0: number;
  x1: number;
  surfTopY: number;
  botY: number;
  floorTopY: number;
  zCenter: number;
  scaleZ: number;
  cornerR: number;
  kind: SculptCliffKind;
  clearLeft?: boolean;
  clearRight?: boolean;
  stepFront: number;
  stepBack: number;
  seed: number;
  phaseProfile: PhaseVisualProfile | null;
  worldW3d: number;
  valleyBlend?: number;
  localOriginY?: number;
}

function buildSculptedCliffGeo(spec: SculptedCliffSpec): THREE.BufferGeometry {
  const {
    x0,
    x1,
    surfTopY,
    botY,
    floorTopY,
    zCenter,
    scaleZ,
    cornerR,
    kind,
    clearLeft = false,
    clearRight = false,
    stepFront,
    stepBack,
    seed,
    phaseProfile,
    worldW3d,
    valleyBlend = 0,
    localOriginY = 0,
  } = spec;

  const topY = surfTopY - 0.05;
  const cx = (x0 + x1) * 0.5;
  const baseHx = Math.max(0.20, (x1 - x0) * 0.5 - (kind === 'floor' ? 0.015 : 0.01));
  const baseHz =
    kind === 'pillar'
      ? Math.min(0.39, (GRASS_CAP_HALF_Z - 0.05) * scaleZ)
      : (GRASS_CAP_HALF_Z - 0.045) * scaleZ;

  const ring = sampleRoundedRectRing(cx, zCenter, baseHx, baseHz, cornerR, stepFront, 0.22, stepBack);
  const cols = ring.length;

  const rowFracs =
    kind === 'floor'
      ? [0.0, 0.025, 0.06, 0.11, 0.18, 0.27, 0.38, 0.50, 0.62, 0.74, 0.87, 1.0]
      : kind === 'rear' || kind === 'island'
        ? [0.0, 0.10, 0.26, 0.48, 0.74, 1.0]
        : [0.0, 0.045, 0.11, 0.20, 0.34, 0.50, 0.68, 0.85, 1.0];
  const rows = rowFracs.length;
  const closeBottom = kind === 'island';
  const totalVerts = cols * rows + (closeBottom ? 1 : 0);
  const positions = new Float32Array(totalVerts * 3);
  const uvs = new Float32Array(totalVerts * 2);
  const colors = new Float32Array(totalVerts * 3);
  const totalTriIndices = (cols - 1) * (rows - 1) * 6 + (closeBottom ? (cols - 1) * 3 : 0);
  const indices = new Uint16Array(totalTriIndices);

  const tmpAct = new THREE.Color();
  const tmpCol = new THREE.Color();
  const rockTint = new THREE.Color('#CDD5DE');
  const uvScale = 0.55;
  const uvSeedOff = (seed % 97) * 0.13;

  for (let r = 0; r < rows; r++) {
    const fY = rowFracs[r];
    const wyP = lerp(topY, botY, fY);
    const depth = Math.max(0, topY - wyP);
    const hFromFloor = Math.max(0, surfTopY - floorTopY);
    const hFrac = hFromFloor > 0.05 ? clamp((wyP - floorTopY) / hFromFloor, 0, 1) : 1 - fY;

    for (let i = 0; i < cols; i++) {
      const p = ring[i];
      const belly = evalCliffBellyOffset(p.x, wyP, topY, seed, kind);
      let wxP = p.x + p.nx * belly;
      let wzP = p.z + p.nz * belly;

      const isMagmaCliff = phaseProfile?.biomeId === 'magma_basalt';
      const isCanopyCliff = phaseProfile?.biomeId === 'canopy_glade';
      const isSkywayCliff = phaseProfile?.biomeId === 'cloudspire_skyway';
      const isObsidianCliff = phaseProfile?.biomeId === 'obsidian_keep';
      if (kind === 'floor') {
        if (isMagmaCliff) {
          // Bold tapered basalt pedestal narrowing toward lava + deep lip undercut + 2 protruding rock ledges + angular crags
          const flankTaper = smoothstep(0.12, 0.96, fY) * 0.24;
          if (Math.abs(p.nx) > 0.30) {
            wxP -= p.nx * flankTaper;
          }
          const lipCut = -0.10 * (1.0 - smoothstep(0.04, 0.26, depth));
          const ledgeA = 0.11 * Math.exp(-Math.pow((depth - 0.65) / 0.22, 2));
          const ledgeB = 0.13 * Math.exp(-Math.pow((depth - 1.50) / 0.28, 2));
          const cragRib = 0.055 * (1.0 - Math.abs(Math.sin(p.x * 2.1 + wyP * 0.9 + seed)));
          const relief = lipCut + ledgeA + ledgeB + cragRib;
          wxP += p.nx * relief * 0.55;
          wzP += p.nz * relief;
        } else if (isSkywayCliff) {
          // Bold faceted tapered floating sky-island limestone underside descending into cumulus cloud sea
          const flankTaper = smoothstep(0.06, 0.96, fY) * 0.56;
          if (Math.abs(p.nx) > 0.24) {
            wxP -= p.nx * flankTaper;
          }
          const bellyTaper = smoothstep(0.32, 0.98, fY) * 0.34;
          if (Math.abs(p.nz) > 0.24) {
            wzP -= p.nz * bellyTaper;
          }
          const lipCut = -0.10 * (1.0 - smoothstep(0.04, 0.24, depth));
          const ledgeA = 0.11 * Math.exp(-Math.pow((depth - 0.58) / 0.22, 2));
          const ledgeB = 0.12 * Math.exp(-Math.pow((depth - 1.32) / 0.24, 2));
          const facetRib = 0.055 * (1.0 - Math.abs(Math.sin(p.x * 2.2 + wyP * 0.8 + seed)));
          const relief = lipCut + ledgeA + ledgeB + facetRib;
          wxP += p.nx * relief * 0.62;
          wzP += p.nz * relief;
        } else if (isCanopyCliff) {
          // Sculpted forest riverbank cliffs: gentle stream-flank taper + rich humus undercut + 2 undulating soil/rock shelves
          const flankTaper = smoothstep(0.12, 0.96, fY) * 0.16;
          if (Math.abs(p.nx) > 0.30) {
            wxP -= p.nx * flankTaper;
          }
          const lipCut = -0.085 * (1.0 - smoothstep(0.04, 0.25, depth));
          const ledgeA = 0.085 * Math.exp(-Math.pow((depth - 0.62) / 0.24, 2));
          const ledgeB = 0.105 * Math.exp(-Math.pow((depth - 1.45) / 0.30, 2));
          const soilRib = 0.036 * Math.sin(p.x * 1.9 + wyP * 0.8 + seed);
          const relief = lipCut + ledgeA + ledgeB + soilRib;
          wxP += p.nx * relief * 0.52;
          wzP += p.nz * relief;
        } else if (isObsidianCliff) {
          // Crisp squared castle masonry bastion walls (straight vertical faces ideal for wall-slide reading!)
          const lipCut = -0.045 * (1.0 - smoothstep(0.03, 0.18, depth));
          wzP += p.nz * lipCut;
        } else {
          // Gentle rounded flare at lower boulder skirt (y < -1.35) to nestle into bottom riverbed cobbles
          const footFlare = ( 1.0 - smoothstep( -2.35, -1.35, wyP) ) * 0.075;
          wxP += p.nx * footFlare * 0.52;
          wzP += p.nz * footFlare;
        }
      } else if (kind === 'terrace') {
        if (isObsidianCliff) {
          // Razor-vertical Gothic masonry bastions & wall-slide towers (tiny mortar shadow tuck under capstone)
          const lipCut = -0.035 * (1.0 - smoothstep(0.03, 0.16, depth));
          wzP += p.nz * lipCut;
        } else {
        // Sculpted sloping knoll / hillock profile with flared meadow skirt (keeping front ladders clear!)
        const moundSlope = lerp(0.036, -0.042, smoothstep(0.08, 0.94, hFrac));
        const baseToe = 1.0 - smoothstep(floorTopY - 0.04, floorTopY + 0.68, wyP);
        if (p.nz < -0.25) wzP += p.nz * 0.28 * baseToe;
        else if (p.nz > 0.25) wzP += p.nz * (0.055 * baseToe + Math.max(-0.04, moundSlope * 0.55));
        if (p.nx < -0.30) {
          wxP += p.nx * (moundSlope + (clearLeft ? 0.24 * baseToe : 0.03 * baseToe));
        } else if (p.nx > 0.30) {
          wxP += p.nx * (moundSlope + (clearRight ? 0.24 * baseToe : 0.03 * baseToe));
        }
        if (isMagmaCliff) {
          const stepLedge = 0.065 * Math.sin(hFrac * Math.PI * 3.5);
          const facet = 0.042 * (1.0 - Math.abs(Math.sin(p.x * 2.4 - wyP * 1.1 + seed)));
          wxP += p.nx * (stepLedge + facet) * 0.68;
          wzP += p.nz * (stepLedge + facet) * 0.72;
        } else if (isSkywayCliff) {
          const stepShelf = 0.052 * Math.sin(hFrac * Math.PI * 3.5);
          const facet = 0.036 * (1.0 - Math.abs(Math.sin(p.x * 2.5 - wyP * 1.1 + seed)));
          wxP += p.nx * (stepShelf + facet) * 0.66;
          wzP += p.nz * (stepShelf + facet) * 0.68;
        } else if (isCanopyCliff) {
          const stepShelf = 0.048 * Math.sin(hFrac * Math.PI * 3.5);
          const soilRib = 0.028 * Math.cos(p.x * 2.1 - wyP * 1.0 + seed);
          wxP += p.nx * (stepShelf + soilRib) * 0.62;
          wzP += p.nz * (stepShelf + soilRib) * 0.64;
        }
        }
      } else if (kind === 'pillar') {
        if (isObsidianCliff) {
          const lipCut = -0.032 * (1.0 - smoothstep(0.03, 0.16, depth));
          wzP += p.nz * lipCut;
          wzP = Math.min(wzP, PILLAR_VISUAL_FRONT_Z - 0.022);
        } else {
        // Sculpted stacked-monolith rock ribs recessed strictly behind PILLAR_VISUAL_FRONT_Z (+0.12)
        const waist = -0.062 * Math.sin(Math.PI * hFrac) + 0.045 * (1.0 - hFrac);
        const theta = Math.atan2(p.z - zCenter, p.x - cx);
        const strataRib = 0.024 * Math.sin(hFrac * Math.PI * 5.0);
        const rockRib = 0.028 * Math.cos(theta * 4.0 + wyP * 2.2 + seed * 0.5) + strataRib;
        wxP += p.nx * (waist + rockRib);
        wzP += p.nz * (waist + rockRib * 0.65);
        wzP = Math.min(wzP, PILLAR_VISUAL_FRONT_Z - 0.022);
        }
      } else if (kind === 'spire') {
        if (isObsidianCliff) {
          const lipCut = -0.035 * (1.0 - smoothstep(0.03, 0.16, depth));
          wzP += p.nz * lipCut;
        } else {
        // Dramatic Concept 2 highland rock bluff: broad flared craggy base tapering strongly up beneath lush crown!
        const taperShift = lerp(0.24, -0.062, smoothstep(0.02, 0.90, hFrac));
        const theta = Math.atan2(p.z - zCenter, p.x - cx);
        const strataLedge = 0.030 * Math.sin(hFrac * Math.PI * 3.5);
        const rockRib = 0.034 * Math.cos(theta * 3.0 + wyP * 1.45 + seed * 0.7) + strataLedge;
        const sideGain =
          p.nx < -0.30 && !clearLeft ? 0.24 : p.nx > 0.30 && !clearRight ? 0.24 : 1.0;
        const flareAmt = taperShift > 0 ? taperShift * sideGain : taperShift;
        wxP += p.nx * (flareAmt + rockRib);
        const frontCap = p.nz > 0.25 ? Math.min(0.065, taperShift * 0.36) : taperShift * 0.78;
        wzP += p.nz * (frontCap + rockRib * 0.65);
        if (isMagmaCliff) {
          const spireStep = 0.065 * Math.sin(hFrac * Math.PI * 3.5);
          const spireFacet = 0.045 * (1.0 - Math.abs(Math.sin(p.x * 2.3 + wyP * 1.3 + seed)));
          wxP += p.nx * (spireStep + spireFacet) * 0.62;
          wzP += p.nz * (spireStep + spireFacet) * 0.58;
        } else if (isCanopyCliff) {
          const spireStep = 0.048 * Math.sin(hFrac * Math.PI * 3.5);
          const spireRib = 0.028 * Math.cos(p.x * 2.1 - wyP * 1.0 + seed);
          wxP += p.nx * (spireStep + spireRib) * 0.58;
          wzP += p.nz * (spireStep + spireRib) * 0.54;
        }
        }
      } else if (kind === 'rear') {
        // Sloping organic hillside embankment descending cleanly down to gorge apron
        if (p.nz > 0.25) wzP += fY * 0.26;
        else if (p.nz < -0.25) wzP -= fY * 0.14;
      } else if (kind === 'island') {
        // Tapered rounded mossy-rock floating island bowl
        const radScale = lerp(0.94, 0.22, Math.pow(fY, 1.25));
        const theta = Math.atan2(p.z - zCenter, p.x - cx);
        const facet = 1.0 + 0.06 * Math.cos(theta * 5.0 + wyP * 3.0 + seed);
        wxP = cx + (wxP - cx) * radScale * facet;
        wzP = zCenter + (wzP - zCenter) * radScale * facet;
      }

      const vIdx = r * cols + i;
      positions[vIdx * 3] = wxP;
      positions[vIdx * 3 + 1] = wyP - localOriginY;
      positions[vIdx * 3 + 2] = wzP;

      uvs[vIdx * 2] = (p.arcU + uvSeedOff) * uvScale;
      uvs[vIdx * 2 + 1] = wyP * uvScale;

      // Humus dark crease under grass lip + organic depth shade + rock stone tone on pillars/spires
      const neckAO = lerp(isCanopyCliff ? 0.68 : 0.58, 0.98, smoothstep(0.02, 0.24, depth));
      const deepShade = lerp(1.0, 0.82, smoothstep(0.62, 1.0, fY));
      const microTone = 0.97 + 0.04 * Math.sin(wxP * 1.7 + wyP * 2.3 + seed);
      const shade = neckAO * deepShade * microTone;
      tmpCol.setRGB(shade, shade, shade);

      if (kind === 'pillar' || kind === 'spire') {
        const rockMix = kind === 'pillar' ? 0.36 : isCanopyCliff ? 0.12 : 0.28;
        tmpCol.lerp(rockTint, rockMix);
      }
      if (phaseProfile) {
        sampleActColorAtX(phaseProfile, 'brick', wxP, worldW3d, tmpAct);
        tmpCol.multiply(tmpAct);
        const scorch = computeFireScorchWeight(wxP, phaseProfile.fireGapXs);
        if (scorch > 0.001) {
          tmpCol.lerp(FIRE_SCORCH_TINT, scorch * 0.72);
        }
      }
      if (valleyBlend > 0) {
        tmpCol.lerp(VALLEY_COOL_ALPINE, valleyBlend);
      }
      colors[vIdx * 3] = tmpCol.r;
      colors[vIdx * 3 + 1] = tmpCol.g;
      colors[vIdx * 3 + 2] = tmpCol.b;
    }
  }

  let ic = 0;
  for (let r = 0; r < rows - 1; r++) {
    for (let i = 0; i < cols - 1; i++) {
      const a = r * cols + i;
      const b = a + 1;
      const c = a + cols;
      const d = c + 1;
      indices[ic++] = a;
      indices[ic++] = c;
      indices[ic++] = b;
      indices[ic++] = b;
      indices[ic++] = c;
      indices[ic++] = d;
    }
  }

  if (closeBottom) {
    const botCenterIdx = cols * rows;
    positions[botCenterIdx * 3] = cx;
    positions[botCenterIdx * 3 + 1] = botY - 0.06 - localOriginY;
    positions[botCenterIdx * 3 + 2] = zCenter;
    uvs[botCenterIdx * 2] = cx * uvScale;
    uvs[botCenterIdx * 2 + 1] = botY * uvScale;
    const cLast = (rows - 1) * cols;
    colors[botCenterIdx * 3] = colors[cLast * 3] * 0.85;
    colors[botCenterIdx * 3 + 1] = colors[cLast * 3 + 1] * 0.85;
    colors[botCenterIdx * 3 + 2] = colors[cLast * 3 + 2] * 0.85;
    for (let i = 0; i < cols - 1; i++) {
      const a = cLast + i;
      const b = a + 1;
      indices[ic++] = a;
      indices[ic++] = botCenterIdx;
      indices[ic++] = b;
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.setIndex(new THREE.BufferAttribute(indices, 1));
  geo.computeVertexNormals();
  stitchGridNormalsSeam(geo, cols, rows);
  geo.computeBoundingSphere();
  return geo;
}

interface SculptedSpireCorbelSpec {
  ax: number;
  ay: number;
  spCx: number;
  spTopY: number;
  seed: number;
  phaseProfile: PhaseVisualProfile | null;
  worldW3d: number;
}

function buildSculptedSpireCorbelGeo(spec: SculptedSpireCorbelSpec): THREE.BufferGeometry {
  const { ax, ay, spCx, spTopY, seed, phaseProfile, worldW3d } = spec;
  const dir = spCx >= ax ? 1 : -1;
  const outerEdgeX = ax - 0.19 * dir;
  const innerEdgeX = spCx + 0.08 * dir;
  const corbelCx = (outerEdgeX + innerEdgeX) * 0.5;
  const corbelHx = Math.max(0.26, Math.abs(innerEdgeX - outerEdgeX) * 0.5);
  const topY = Math.min(spTopY - 0.10, ay + 0.38);
  const botY = ay - 1.14;

  const ring = sampleRoundedRectRing(corbelCx, -0.18, corbelHx, 0.21, 0.12, 0.14, 0.14, 0.16);
  const cols = ring.length;
  const rowSpecs = [
    { tIn: 0.0, fY: 0.0, topBias: 0.06 },
    { tIn: 0.72, fY: 0.02, topBias: 0.02 },
    { tIn: 1.0, fY: 0.14, topBias: 0.0 },
    { tIn: 1.0, fY: 0.34, topBias: 0.0 },
    { tIn: 1.0, fY: 0.56, topBias: 0.0 },
    { tIn: 0.92, fY: 0.78, topBias: 0.0 },
    { tIn: 0.78, fY: 1.0, topBias: 0.0 },
  ];
  const rows = rowSpecs.length;
  const totalVerts = cols * rows;
  const positions = new Float32Array(totalVerts * 3);
  const uvs = new Float32Array(totalVerts * 2);
  const colors = new Float32Array(totalVerts * 3);
  const indices = new Uint16Array((cols - 1) * (rows - 1) * 6);
  const tmpAct = new THREE.Color();
  const tmpCol = new THREE.Color();
  const rockTint = new THREE.Color('#CDD5DE');
  const uvScale = 0.55;
  const xDenom = outerEdgeX - innerEdgeX;

  for (let r = 0; r < rows; r++) {
    const { tIn, fY, topBias } = rowSpecs[r];
    const taperIn = smoothstep(0.32, 1.0, fY);
    for (let i = 0; i < cols; i++) {
      const p = ring[i];
      const outerT = clamp((p.x - innerEdgeX) / (Math.abs(xDenom) > 0.001 ? xDenom : -1), 0, 1);
      const taperedEdgeX = lerp(p.x, innerEdgeX - 0.14 * dir, taperIn * outerT * 0.92);
      const wyBase = lerp(topY, botY, fY) + topBias - 0.16 * outerT * (1.0 - smoothstep(0.0, 0.38, fY));
      const rib =
        r >= 2
          ? 0.016 * Math.cos((p.x - corbelCx) * 3.2 + wyBase * 2.4 + seed * 0.5) * (1.0 - taperIn * 0.5)
          : 0.0;
      const wxP = lerp(p.sx, taperedEdgeX, tIn) + p.nx * rib;
      const wzP = Math.min(lerp(p.sz, p.z, tIn) + p.nz * rib * 0.7, 0.02);

      const vIdx = r * cols + i;
      positions[vIdx * 3] = wxP;
      positions[vIdx * 3 + 1] = wyBase;
      positions[vIdx * 3 + 2] = wzP;

      uvs[vIdx * 2] = p.arcU * uvScale;
      uvs[vIdx * 2 + 1] = wyBase * uvScale;

      const shade = lerp(0.96, 0.74, fY) * (0.97 + 0.03 * Math.sin(wxP * 1.9 + wyBase * 2.1));
      tmpCol.setRGB(shade, shade, shade).lerp(rockTint, 0.32);
      if (phaseProfile) {
        sampleActColorAtX(phaseProfile, 'brick', wxP, worldW3d, tmpAct);
        tmpCol.multiply(tmpAct);
      }
      colors[vIdx * 3] = tmpCol.r;
      colors[vIdx * 3 + 1] = tmpCol.g;
      colors[vIdx * 3 + 2] = tmpCol.b;
    }
  }

  let ic = 0;
  for (let r = 0; r < rows - 1; r++) {
    for (let i = 0; i < cols - 1; i++) {
      const a = r * cols + i;
      const b = a + 1;
      const c = a + cols;
      const d = c + 1;
      indices[ic++] = a;
      indices[ic++] = c;
      indices[ic++] = b;
      indices[ic++] = b;
      indices[ic++] = c;
      indices[ic++] = d;
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.setIndex(new THREE.BufferAttribute(indices, 1));
  geo.computeVertexNormals();
  stitchGridNormalsSeam(geo, cols, rows);
  geo.computeBoundingSphere();
  return geo;
}

function createOrganicGrassMaterial(
  textures: ClayTextures,
  waterGapUniforms: WaterGapUniforms,
  disposables: Disposable[],
  biomeTheme?: BiomeThemeSpec | null,
  forceLeafPbr = false
): THREE.MeshLambertMaterial {
  const isCustomBiome = Boolean(biomeTheme && biomeTheme.id !== 'sunpetal_meadow');
  const useBasaltCap = biomeTheme?.id === 'magma_basalt' && Boolean(textures.basaltCapAlbedo);
  const useCastleCap = !useBasaltCap && biomeTheme?.id === 'obsidian_keep' && Boolean(textures.castleCapAlbedo);
  const useGlacierSnow = !useBasaltCap && !useCastleCap && biomeTheme?.id === 'frostbite_glacier' && Boolean(textures.glacierSnowAlbedo);
  const useWhimsyCap = !useBasaltCap && !useCastleCap && !useGlacierSnow && biomeTheme?.id === 'starlight_whimsy' && Boolean(textures.whimsyCapAlbedo);
  const useStoneCap = useBasaltCap || useCastleCap || useGlacierSnow || useWhimsyCap;
  const useCanopyLeaf =
    !useStoneCap &&
    (biomeTheme?.id === 'canopy_glade' || forceLeafPbr) &&
    Boolean(textures.canopyLeafAlbedo);
  const surfAlbedo = useBasaltCap
    ? textures.basaltCapAlbedo!
    : useCastleCap
      ? textures.castleCapAlbedo!
      : useGlacierSnow
        ? textures.glacierSnowAlbedo!
        : useWhimsyCap
          ? textures.whimsyCapAlbedo!
          : useCanopyLeaf
            ? textures.canopyLeafAlbedo!
            : textures.grassTurfAlbedo;
  const surfNormal = useBasaltCap
    ? textures.basaltCapNormal || textures.clayNormal
    : useCastleCap
      ? textures.castleCapNormal || textures.clayNormal
      : useGlacierSnow
        ? textures.glacierSnowNormal || textures.clayNormal
        : useWhimsyCap
          ? textures.whimsyCapNormal || textures.clayNormal
          : useCanopyLeaf
            ? textures.canopyLeafNormal || textures.grassTurfNormal || textures.clayNormal
            : textures.grassTurfNormal || textures.clayNormal;
  const surfRough = useBasaltCap
    ? textures.basaltCapRough
    : useCastleCap
      ? null
      : useGlacierSnow
        ? textures.glacierSnowRough
        : useWhimsyCap
          ? textures.whimsyCapRough
          : useCanopyLeaf
            ? textures.canopyLeafRough
            : textures.grassTurfRough;
  const hasTurfMap = Boolean(surfAlbedo);
  const mat = new THREE.MeshLambertMaterial({
    color: new THREE.Color(
      hasTurfMap
        ? useBasaltCap
          ? '#F6ECE4'
          : useCastleCap
            ? '#EDF3FC'
            : useGlacierSnow
              ? '#F4FAFF'
              : useWhimsyCap
                ? '#FAF6FF'
                : useCanopyLeaf
                  ? '#EEFFE4'
                  : isCustomBiome
                    ? biomeTheme!.turfTint
                    : '#EEFFE0'
        : '#6EC034'
    ),
    map: surfAlbedo || getSharedWhiteClayMap(),
    normalMap: surfNormal || getSharedFlatNormalMap(),
    normalScale: new THREE.Vector2(
      useGlacierSnow ? 0.56 : useWhimsyCap ? 0.74 : useStoneCap ? 0.88 : useCanopyLeaf ? 0.82 : hasTurfMap ? 0.52 : 0.42,
      useGlacierSnow ? 0.56 : useWhimsyCap ? 0.74 : useStoneCap ? 0.88 : useCanopyLeaf ? 0.82 : hasTurfMap ? 0.52 : 0.42
    ),
    vertexColors: true,
    side: THREE.FrontSide,
  });
  if (surfRough) {
    mat.userData.clayRoughnessMap = surfRough;
  }
  const surfCapHeight = useBasaltCap
    ? textures.basaltCapHeight ?? null
    : useCastleCap
      ? textures.castleCapHeight ?? null
      : null;
  if (surfCapHeight) {
    mat.userData.clayHeightMap = surfCapHeight;
  }
  applyStylizedClayShading(mat, {
    mode: useStoneCap ? 'terracotta' : 'grass',
    wrap: useGlacierSnow || useWhimsyCap ? 0.54 : 0.34,
    shadowTint: useBasaltCap ? '#5A2C24' : useCastleCap ? '#263452' : useGlacierSnow ? '#5B88B4' : useWhimsyCap ? '#4A3688' : '#55C4E8',
    shadowTintStrength: useCastleCap ? 0.12 : 0.16,
    rimColor: useBasaltCap ? '#FFB462' : useCastleCap ? '#DCE8FF' : useGlacierSnow ? '#FFFFFF' : useWhimsyCap ? '#FFF0BA' : useCanopyLeaf ? '#E8FF9A' : '#D6F57E',
    coolRimColor: useBasaltCap ? '#FF7D36' : useCastleCap ? '#98B4E0' : useGlacierSnow ? '#8AE8FF' : useWhimsyCap ? '#D694FF' : '#7ADCA8',
    rimStrength: useGlacierSnow || useWhimsyCap ? 0.30 : useStoneCap ? 0.24 : useCanopyLeaf ? 0.18 : 0.14,
    rimPower: 2.8,
    bottomBounceColor: isCustomBiome ? biomeTheme!.bottomBounceColor : '#66C84E',
    bottomBounceStrength: useCastleCap || useGlacierSnow || useWhimsyCap ? 0.24 : useBasaltCap ? 0.14 : 0.05,
    envFill: useCastleCap || useGlacierSnow || useWhimsyCap ? 0.58 : useBasaltCap ? 0.42 : 0.34,
    specStrength: useGlacierSnow ? 0.16 : useWhimsyCap ? 0.14 : useStoneCap ? 0.15 : useCanopyLeaf ? 0.065 : 0.04,
    specSharpness: useStoneCap ? 0.46 : 0.28,
    bevelSpec: useGlacierSnow || useWhimsyCap ? 0.52 : useStoneCap ? 0.68 : 0.22,
    foliageSss: useStoneCap ? 0.0 : 1.0,
    velvetSheen: useWhimsyCap ? 0.82 : useStoneCap ? 0.0 : 0.76,
    pomStrength: useCastleCap || useBasaltCap ? 0.028 : 0.0,
    heightMap: surfCapHeight,
    microDetailScale: useCastleCap || useBasaltCap ? 0.26 : 0.24,
    microDetailKind: useCastleCap || useBasaltCap ? 'clay' : 'felt',
    charlieSheen: useGlacierSnow ? 0.45 : useWhimsyCap ? 0.92 : useStoneCap ? 0.0 : 0.84,
    charlieRoughness: 0.48,
    charlieTint: useGlacierSnow
      ? '#E6F9FF'
      : useWhimsyCap
        ? '#F2DCFF'
        : useCanopyLeaf
          ? '#DDFCA4'
          : '#E8FFAE',
    clearcoat: useGlacierSnow ? 0.58 : useCastleCap ? 0.22 : useBasaltCap ? 0.12 : 0.0,
    clearcoatRoughness: useGlacierSnow ? 0.14 : 0.22,
    refraction: useGlacierSnow ? 0.28 : 0.0,
    refractionTint: '#7CEEFF',
    thicknessSss: useStoneCap ? 0.0 : 0.42,
    sssColor: isCustomBiome ? biomeTheme!.foliageSssTint : '#C7F552',
    sssHueMode: 'green',
    turfTint: useStoneCap || useCanopyLeaf ? '#FFFFFF' : isCustomBiome ? biomeTheme!.turfTint : '#FFFFFF',
    foliageSssTint: isCustomBiome ? biomeTheme!.foliageSssTint : '#C7F552',
    waterGapUniforms,
  });
  disposables.push(mat);
  return mat;
}

function createOrganicEarthMaterial(
  biomeIdx: 0 | 1 | 2 | 3,
  textures: ClayTextures,
  waterGapUniforms: WaterGapUniforms,
  brickBaseY: number,
  disposables: Disposable[],
  biomeTheme?: BiomeThemeSpec | null
): THREE.MeshLambertMaterial {
  const isCustomBiome = Boolean(biomeTheme && biomeTheme.id !== 'sunpetal_meadow');
  const useBasaltCliff = biomeTheme?.id === 'magma_basalt' && Boolean(textures.basaltCliffAlbedo);
  const useLimestoneCliff = biomeTheme?.id === 'cloudspire_skyway' && Boolean(textures.limestoneCliffAlbedo);
  const useCastleBrick = biomeTheme?.id === 'obsidian_keep' && Boolean(textures.castleBrickAlbedo);
  const useGlacierCliff = biomeTheme?.id === 'frostbite_glacier' && Boolean(textures.glacierCliffAlbedo);
  const useWhimsyCliff = biomeTheme?.id === 'starlight_whimsy' && Boolean(textures.whimsyCliffAlbedo);
  const earthAlbedo = useBasaltCliff
    ? textures.basaltCliffAlbedo!
    : useLimestoneCliff
      ? textures.limestoneCliffAlbedo!
      : useCastleBrick
        ? textures.castleBrickAlbedo!
        : useGlacierCliff
          ? textures.glacierCliffAlbedo!
          : useWhimsyCliff
            ? textures.whimsyCliffAlbedo!
            : textures.organicEarthAlbedo || textures.terracottaAlbedo;
  const earthNormal = useBasaltCliff
    ? textures.basaltCliffNormal || textures.clayNormal
    : useLimestoneCliff
      ? textures.limestoneCliffNormal || textures.clayNormal
      : useCastleBrick
        ? textures.castleBrickNormal || textures.clayNormal
        : useGlacierCliff
          ? textures.glacierCliffNormal || textures.clayNormal
          : useWhimsyCliff
            ? textures.whimsyCliffNormal || textures.clayNormal
            : textures.organicEarthNormal || textures.terracottaNormal || textures.clayNormal;
  const earthRough = useBasaltCliff || useLimestoneCliff || useGlacierCliff || useWhimsyCliff ? null : useCastleBrick ? textures.castleBrickRough : textures.organicEarthRough || textures.terracottaRough;
  const mat = new THREE.MeshLambertMaterial({
    color: new THREE.Color(useBasaltCliff || useLimestoneCliff || useCastleBrick || useGlacierCliff || useWhimsyCliff ? '#FFFFFF' : earthAlbedo ? '#FFF8F0' : '#D48A56'),
    map: earthAlbedo || getSharedWhiteClayMap(),
    normalMap: earthNormal || getSharedFlatNormalMap(),
    normalScale: new THREE.Vector2(
      useBasaltCliff ? 0.85 : useWhimsyCliff ? 0.82 : useCastleBrick || useLimestoneCliff || useGlacierCliff ? 0.72 : earthAlbedo ? 0.58 : 0.34,
      useBasaltCliff ? 0.85 : useWhimsyCliff ? 0.82 : useCastleBrick || useLimestoneCliff || useGlacierCliff ? 0.72 : earthAlbedo ? 0.58 : 0.34
    ),
    vertexColors: true,
    side: THREE.FrontSide,
  });
  mat.userData.clayOrganicStrata = 1.0;
  mat.userData.clayStrataBiome = biomeIdx;
  if (isCustomBiome && biomeTheme) {
    mat.userData.clayStrataPalette = biomeTheme.strata;
  }
  if (earthRough) {
    mat.userData.clayRoughnessMap = earthRough;
  }
  const earthHeight = useBasaltCliff
    ? textures.basaltCliffHeight ?? null
    : useLimestoneCliff
      ? textures.limestoneCliffHeight ?? null
      : useCastleBrick
        ? textures.castleBrickHeight ?? null
        : useGlacierCliff
          ? textures.glacierCliffHeight ?? null
          : useWhimsyCliff
            ? textures.whimsyCliffHeight ?? null
            : textures.organicEarthHeight ?? textures.terracottaHeight ?? null;
  if (earthHeight) {
    mat.userData.clayHeightMap = earthHeight;
  }
  applyStylizedClayShading(mat, {
    mode: 'terracotta',
    wrap: useCastleBrick ? 0.48 : useWhimsyCliff ? 0.62 : useGlacierCliff ? 0.46 : 0.32,
    shadowTint: useBasaltCliff ? '#5E2B22' : useCastleBrick ? '#324268' : useGlacierCliff ? '#3A5E88' : useWhimsyCliff ? '#524096' : useLimestoneCliff ? '#7A9EC4' : '#64B2EC',
    shadowTintStrength: useBasaltCliff ? 0.24 : useCastleBrick || useWhimsyCliff ? 0.14 : useGlacierCliff ? 0.18 : useLimestoneCliff ? 0.20 : 0.18,
    rimColor: useBasaltCliff ? '#FFA254' : useCastleBrick ? '#B8CEF5' : useGlacierCliff ? '#B8ECFF' : useWhimsyCliff ? '#FFEEC0' : useLimestoneCliff ? '#FFFDF0' : '#FFE8B8',
    coolRimColor: useBasaltCliff ? '#FF6A28' : useCastleBrick ? '#8CA8DA' : useGlacierCliff ? '#74D8FF' : useWhimsyCliff ? '#C894FF' : useLimestoneCliff ? '#A6D8FA' : '#8ED0FF',
    rimStrength: useBasaltCliff ? 0.28 : useWhimsyCliff ? 0.34 : useCastleBrick ? 0.30 : useGlacierCliff ? 0.28 : useLimestoneCliff ? 0.24 : 0.21,
    rimPower: 2.9,
    bottomBounceColor: useLimestoneCliff ? '#A8DCFA' : isCustomBiome ? biomeTheme!.bottomBounceColor : '#C87E4E',
    bottomBounceStrength: useBasaltCliff ? 0.16 : useWhimsyCliff ? 0.48 : useCastleBrick ? 0.46 : useGlacierCliff ? 0.34 : useLimestoneCliff ? 0.12 : 0.06,
    envFill: useWhimsyCliff ? 0.96 : useCastleBrick ? 0.80 : useGlacierCliff ? 0.72 : 0.56,
    specStrength: 0.075,
    specSharpness: 0.42,
    bevelSpec: 1.0,
    pomStrength: useCastleBrick ? 0.036 : useBasaltCliff ? 0.032 : useGlacierCliff ? 0.028 : 0.026,
    heightMap: earthHeight,
    microDetailScale: 0.28,
    microDetailKind: 'clay',
    clearcoat: useGlacierCliff ? 0.68 : 0.0,
    clearcoatRoughness: 0.11,
    refraction: useGlacierCliff ? 0.48 : 0.0,
    refractionTint: '#5CE4FF',
    strataPalette: isCustomBiome && biomeTheme ? biomeTheme.strata : null,
    waterGapUniforms,
    brickBaseY,
  });
  disposables.push(mat);
  return mat;
}

class SculptedTerrainAccumulator {
  private turfBuckets = new Map<
    string,
    { castShadow: boolean; receiveShadow: boolean; localOriginY: number; geos: THREE.BufferGeometry[] }
  >();
  private cliffBuckets = new Map<
    string,
    {
      biomeIdx: 0 | 1 | 2 | 3;
      castShadow: boolean;
      receiveShadow: boolean;
      localOriginY: number;
      geos: THREE.BufferGeometry[];
    }
  >();

  addTurf(
    xRef: number,
    geo: THREE.BufferGeometry,
    {
      castShadow = false,
      receiveShadow = true,
      localOriginY = 0,
      chunkWidth = SPATIAL_CHUNK_WIDTH,
    } = {}
  ): void {
    const bin = Math.floor((xRef - SPATIAL_CHUNK_ORIGIN_X) / chunkWidth);
    const key = `${bin}|${castShadow ? 1 : 0}|${receiveShadow ? 1 : 0}|${localOriginY.toFixed(3)}`;
    let b = this.turfBuckets.get(key);
    if (!b) {
      b = { castShadow, receiveShadow, localOriginY, geos: [] };
      this.turfBuckets.set(key, b);
    }
    b.geos.push(geo);
  }

  addCliff(
    xRef: number,
    biomeIdx: 0 | 1 | 2 | 3,
    geo: THREE.BufferGeometry,
    {
      castShadow = false,
      receiveShadow = true,
      localOriginY = 0,
      chunkWidth = SPATIAL_CHUNK_WIDTH,
    } = {}
  ): void {
    const bin = Math.floor((xRef - SPATIAL_CHUNK_ORIGIN_X) / chunkWidth);
    const key = `${bin}|${biomeIdx}|${castShadow ? 1 : 0}|${receiveShadow ? 1 : 0}|${localOriginY.toFixed(3)}`;
    let b = this.cliffBuckets.get(key);
    if (!b) {
      b = { biomeIdx, castShadow, receiveShadow, localOriginY, geos: [] };
      this.cliffBuckets.set(key, b);
    }
    b.geos.push(geo);
  }

  emit(
    parent: THREE.Object3D,
    textures: ClayTextures,
    waterGapUniforms: WaterGapUniforms,
    brickBaseY: number,
    disposables: Disposable[],
    namePrefix = 'SculptedTerrain',
    biomeTheme?: BiomeThemeSpec | null
  ): void {
    if (this.turfBuckets.size > 0) {
      const grassMat = createOrganicGrassMaterial(textures, waterGapUniforms, disposables, biomeTheme);
      let idx = 0;
      for (const b of this.turfBuckets.values()) {
        if (b.geos.length === 0) continue;
        const merged = mergeIndexedBufferGeometries(b.geos);
        const inst = new THREE.InstancedMesh(merged, grassMat, 1);
        inst.name = `${namePrefix}_Turf_${idx++}`;
        inst.castShadow = b.castShadow;
        inst.receiveShadow = b.receiveShadow;
        composeMatrixInto(_tmpMat, 0, b.localOriginY, 0, 0, 0, 0, 1, 1, 1);
        inst.setMatrixAt(0, _tmpMat);
        inst.setColorAt(0, _whiteColor);
        inst.instanceMatrix.needsUpdate = true;
        if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
        inst.computeBoundingSphere();
        if (inst.boundingSphere) inst.boundingSphere.radius += 1.25;
        parent.add(inst);
        disposables.push(merged, inst);
      }
    }

    if (this.cliffBuckets.size > 0) {
      const earthMats = new Map<0 | 1 | 2 | 3, THREE.MeshLambertMaterial>();
      const getEarthMat = (biomeIdx: 0 | 1 | 2 | 3) => {
        let m = earthMats.get(biomeIdx);
        if (!m) {
          m = createOrganicEarthMaterial(biomeIdx, textures, waterGapUniforms, brickBaseY, disposables, biomeTheme);
          earthMats.set(biomeIdx, m);
        }
        return m;
      };
      let idx = 0;
      for (const b of this.cliffBuckets.values()) {
        if (b.geos.length === 0) continue;
        const merged = mergeIndexedBufferGeometries(b.geos);
        const mat = getEarthMat(b.biomeIdx);
        const inst = new THREE.InstancedMesh(merged, mat, 1);
        inst.name = `${namePrefix}_Cliff_b${b.biomeIdx}_${idx++}`;
        inst.castShadow = b.castShadow;
        inst.receiveShadow = b.receiveShadow;
        composeMatrixInto(_tmpMat, 0, b.localOriginY, 0, 0, 0, 0, 1, 1, 1);
        inst.setMatrixAt(0, _tmpMat);
        inst.setColorAt(0, _whiteColor);
        inst.instanceMatrix.needsUpdate = true;
        if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
        inst.computeBoundingSphere();
        if (inst.boundingSphere) inst.boundingSphere.radius += 1.25;
        parent.add(inst);
        disposables.push(merged, inst);
      }
    }
  }
}

// ---- Sculpted Cross-Section Details (Cobbles, Roots, Cribbing, Buttresses, Crystals) ----

function buildSculptedCobbleGeo(): THREE.BufferGeometry {
  const g = new THREE.SphereGeometry(1.0, 9, 6);
  const pos = g.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    let x = pos.getX(i);
    let y = pos.getY(i);
    let z = pos.getZ(i);
    const wave = 1.0 + 0.055 * Math.sin(x * 2.8 + y * 2.1) + 0.045 * Math.cos(z * 2.5 - x * 1.9);
    x *= wave;
    y *= (y < 0 ? 0.74 : 0.88) * wave;
    z *= 0.80 * wave;
    pos.setXYZ(i, x, y, z);
  }
  pos.needsUpdate = true;
  g.computeVertexNormals();
  return mergeProceduralParts([
    { geo: g, color: '#FFFFFF', bottomShade: 0.28, topLift: 0.06, uvScale: 1.0 },
  ]);
}

function buildCurledRootGeo(): THREE.BufferGeometry {
  const parts: ProceduralPartSpec[] = [];
  const makeTaperedBranch = (pts: THREE.Vector3[], baseR: number, tipR: number, hex: string) => {
    const curve = new THREE.CatmullRomCurve3(pts);
    const tube = new THREE.TubeGeometry(curve, 10, 1.0, 6, false);
    const pos = tube.attributes.position as THREE.BufferAttribute;
    const tmpP = new THREE.Vector3();
    for (let i = 0; i < pos.count; i++) {
      const segIdx = Math.floor(i / 7);
      const t = clamp(segIdx / 10, 0, 1);
      const center = curve.getPointAt(t);
      const rad = lerp(baseR, tipR, Math.pow(t, 0.72));
      tmpP.set(pos.getX(i), pos.getY(i), pos.getZ(i)).sub(center).multiplyScalar(rad).add(center);
      pos.setXYZ(i, tmpP.x, tmpP.y, tmpP.z);
    }
    pos.needsUpdate = true;
    tube.computeVertexNormals();
    parts.push({ geo: tube, color: hex, bottomShade: 0.24, topLift: 0.12, uvScale: 1.3 });
  };

  makeTaperedBranch(
    [
      new THREE.Vector3(0.0, 0.06, -0.04),
      new THREE.Vector3(-0.10, -0.11, 0.07),
      new THREE.Vector3(-0.26, -0.31, 0.04),
      new THREE.Vector3(-0.42, -0.54, -0.01),
    ],
    0.084,
    0.016,
    '#8C5834'
  );
  makeTaperedBranch(
    [
      new THREE.Vector3(-0.02, 0.04, -0.01),
      new THREE.Vector3(0.14, -0.12, 0.07),
      new THREE.Vector3(0.28, -0.34, 0.04),
      new THREE.Vector3(0.40, -0.52, -0.01),
    ],
    0.068,
    0.014,
    '#9E6840'
  );
  makeTaperedBranch(
    [
      new THREE.Vector3(-0.04, -0.10, 0.05),
      new THREE.Vector3(0.04, -0.30, 0.08),
      new THREE.Vector3(-0.04, -0.58, 0.02),
    ],
    0.054,
    0.012,
    '#724426'
  );
  makeTaperedBranch(
    [
      new THREE.Vector3(-0.16, -0.22, 0.05),
      new THREE.Vector3(-0.22, -0.40, 0.06),
      new THREE.Vector3(-0.18, -0.56, 0.01),
    ],
    0.048,
    0.011,
    '#62391E'
  );
  return mergeProceduralParts(parts);
}

function buildCedarCribbingGeo(): THREE.BufferGeometry {
  const parts: ProceduralPartSpec[] = [];
  // 3 horizontal stacked cedar logs (unit width ~1.0m, centered at origin)
  for (let row = 0; row < 3; row++) {
    const ly = -0.18 + row * 0.18;
    const lz = row === 1 ? 0.012 : 0.0;
    parts.push({
      geo: makeTransformedCyl(0.082, 0.082, 1.04, 8, 0, ly, lz, 0, 0, Math.PI * 0.5),
      color: row % 2 === 0 ? '#DCAC7C' : '#C8986A',
      bottomShade: 0.22,
      topLift: 0.14,
      uvScale: 1.1,
    });
    for (const side of [-1, 1]) {
      parts.push({
        geo: makeTransformedCyl(0.066, 0.066, 0.03, 8, side * 0.52, ly, lz, 0, 0, Math.PI * 0.5),
        color: '#F8E5CA',
        bottomShade: 0.12,
        topLift: 0.14,
        uvScale: 1.5,
      });
    }
  }
  // Twin vertical cedar pilings bracing the horizontal crib logs
  for (const px of [-0.34, 0.34]) {
    parts.push({
      geo: makeTransformedCyl(0.064, 0.070, 0.68, 8, px, -0.02, 0.045, 0, 0, 0),
      color: '#B27F56',
      bottomShade: 0.22,
      topLift: 0.14,
      uvScale: 1.2,
    });
    parts.push({
      geo: makeTransformedCyl(0.048, 0.064, 0.05, 8, px, 0.34, 0.045, 0, 0, 0),
      color: '#F4DFC2',
      bottomShade: 0.10,
      topLift: 0.16,
    });
  }
  return mergeProceduralParts(parts);
}

function buildRockButtressGeo(): THREE.BufferGeometry {
  const parts: ProceduralPartSpec[] = [];
  const wedges: Array<[number, number, number, number, number, number, number, string]> = [
    [0.0, 0.24, 0.0, 0.28, 0.28, 0.24, 0.08, '#9AA6B2'],
    [-0.18, 0.14, 0.04, 0.19, 0.18, 0.18, 0.26, '#8896A4'],
    [0.19, 0.13, 0.03, 0.18, 0.16, 0.17, -0.22, '#A6B2BE'],
  ];
  for (const [wx, wy, wz, rx, ry, rz, rotZ, hex] of wedges) {
    const g = new THREE.DodecahedronGeometry(1.0, 1);
    g.scale(rx, ry, rz);
    g.rotateZ(rotZ);
    g.translate(wx, wy, wz);
    parts.push({ geo: g, color: hex, bottomShade: 0.36, topLift: 0.14, uvScale: 1.2 });
  }
  // Mossy stone cap pad hugging the buttress crown
  const moss = new THREE.IcosahedronGeometry(1.0, 1);
  moss.scale(0.22, 0.055, 0.16);
  moss.translate(0.0, 0.46, 0.03);
  parts.push({ geo: moss, color: '#64BC46', bottomShade: 0.22, topLift: 0.16, uvScale: 1.5 });
  return mergeProceduralParts(parts);
}

function buildTwilightCrystalClusterGeo(): THREE.BufferGeometry {
  const parts: ProceduralPartSpec[] = [];
  // Dark slate rock fissure rim seated flush on canyon wall crevice (Concept 3!)
  const bed = new THREE.DodecahedronGeometry(1.0, 1);
  bed.scale(0.20, 0.068, 0.034);
  bed.rotateZ(0.12);
  bed.translate(0.0, 0.0, -0.006);
  bed.computeVertexNormals();
  parts.push({ geo: bed, color: '#262D42', bottomShade: 0.34, topLift: 0.06, uvScale: 1.4 });

  // Tightly nested faceted crystal jewels emerging cleanly out of the slate pocket bezel
  const facets: Array<[number, number, number, number, number, number, number, string]> = [
    [-0.052, 0.006, 0.010, 0.030, 0.072, 0.14, 0.42, '#4CE0FA'],
    [0.010, 0.010, 0.014, 0.034, 0.082, 0.10, -0.24, '#7CEEFF'],
    [0.064, -0.006, 0.010, 0.026, 0.064, 0.16, -0.58, '#36B8EB'],
    [-0.012, -0.014, 0.015, 0.023, 0.056, 0.20, 0.18, '#F2C96B'],
  ];
  for (const [cx, cy, cz, r, h, rx, rz, hex] of facets) {
    const gem = new THREE.CylinderGeometry(0.0, r, h, 5);
    gem.scale(1.0, 1.0, 0.72);
    gem.rotateZ(rz);
    gem.rotateX(rx);
    gem.translate(cx, cy, cz);
    gem.computeVertexNormals();
    parts.push({ geo: gem, color: hex, bottomShade: 0.16, topLift: 0.16, uvScale: 1.6 });
  }
  return mergeProceduralParts(parts);
}

function addChunkedInstances(
  parent: THREE.Object3D,
  name: string,
  geo: THREE.BufferGeometry,
  mat: THREE.Material,
  items: Array<{ m: THREE.Matrix4; c: THREE.Color }>,
  disposables: Disposable[],
  { castShadow = false, receiveShadow = true, chunkWidth = SPATIAL_CHUNK_WIDTH } = {}
): void {
  if (items.length === 0) {
    geo.dispose();
    return;
  }
  const byBin = new Map<number, Array<{ m: THREE.Matrix4; c: THREE.Color }>>();
  for (let i = 0; i < items.length; i++) {
    const x = items[i].m.elements[12];
    const bin = Math.floor((x - SPATIAL_CHUNK_ORIGIN_X) / chunkWidth);
    let list = byBin.get(bin);
    if (!list) {
      list = [];
      byBin.set(bin, list);
    }
    list.push(items[i]);
  }
  const sorted = [...byBin.entries()].sort((a, b) => a[0] - b[0]);
  const chunks: Array<Array<{ m: THREE.Matrix4; c: THREE.Color }>> = [];
  for (let i = 0; i < sorted.length; i++) {
    const list = sorted[i][1];
    if (list.length <= 2 && chunks.length > 0) chunks[chunks.length - 1].push(...list);
    else if (list.length <= 2 && i + 1 < sorted.length) sorted[i + 1][1].unshift(...list);
    else chunks.push(list);
  }
  disposables.push(geo, mat);
  for (let ci = 0; ci < chunks.length; ci++) {
    const chunk = chunks[ci];
    const inst = new THREE.InstancedMesh(geo, mat, chunk.length);
    inst.name = chunks.length > 1 ? `${name}_c${ci}` : name;
    inst.castShadow = castShadow;
    inst.receiveShadow = receiveShadow;
    for (let i = 0; i < chunk.length; i++) {
      inst.setMatrixAt(i, chunk[i].m);
      inst.setColorAt(i, chunk[i].c);
    }
    inst.instanceMatrix.needsUpdate = true;
    if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
    inst.computeBoundingSphere();
    if (inst.boundingSphere) inst.boundingSphere.radius += 1.25;
    parent.add(inst);
    disposables.push(inst);
  }
}

// ---- Deterministic Instanced Surface Flora ----------------------------------

export interface PropExclusionInterval {
  x0: number;
  x1: number;
}

/**
 * Pure physics-aligned X exclusion intervals for foreground floor surface flora/bushes/tufts.
 * Exported so automated zero-overlap physics tests can assert 1:1 surface clearances.
 */
export function computeFloorPropExclusions(level: Partial<LevelData> | null | undefined): PropExclusionInterval[] {
  const exclusions: PropExclusionInterval[] = [
    // Act 1 wooden signpost landmark behind spawn
    { x0: wx(54) - 0.48, x1: wx(54) + 0.48 },
  ];
  for (const p of level?.platforms || []) {
    const px0 = wx(Number(p.x ?? 0));
    const pw = Math.max(1, Math.round(Number(p.tile_width ?? 1)));
    // Accounts for ±0.106m grass-cap overhang + flora radius
    exclusions.push({ x0: px0 - 0.24, x1: px0 + pw + 0.24 });
  }
  for (const bp of [
    ...(level?.bouncepads_small || []),
    ...(level?.bouncepads_medium || []),
    ...(level?.bouncepads_high || []),
  ]) {
    const cx = wx(Number(bp.x ?? 0) + 24);
    exclusions.push({ x0: cx - 0.50, x1: cx + 0.50 });
  }
  for (const bud of level?.wonder_buds || []) {
    const cx = wx(Number(bud.x ?? 0) + 11);
    exclusions.push({ x0: cx - 0.40, x1: cx + 0.40 });
  }
  for (const cp of level?.checkpoints || []) {
    if (Number(cp.y ?? FLOOR_Y) >= FLOOR_Y - 12) {
      const cx = wx(Number(cp.x ?? 0));
      exclusions.push({ x0: cx - 0.44, x1: cx + 0.44 });
    }
  }
  for (const lad of level?.ladders || []) {
    const cx = wx(Number(lad.x ?? 0) + 8);
    exclusions.push({ x0: cx - 0.36, x1: cx + 0.36 });
  }
  for (const v of level?.vines || []) {
    const cx = wx(Number(v.x ?? 0) + 8);
    exclusions.push({ x0: cx - 0.32, x1: cx + 0.32 });
  }
  for (const r of level?.ropes || []) {
    const cx = wx(Number(r.x ?? 0) + 8);
    exclusions.push({ x0: cx - 0.32, x1: cx + 0.32 });
  }
  // Keep floor-level spike rows 100% clear of grass tufts, flowers, mushrooms & pebbles
  // Note: FLOOR_Y = 252; 16px-tall spike rows resting flush on the floor sit at y = 236 (FLOOR_Y - 16).
  for (const sr of level?.spike_rows || []) {
    if (Number(sr.y ?? FLOOR_Y) >= FLOOR_Y - 20) {
      const sx0 = wx(Number(sr.x ?? 0));
      const sx1 = sx0 + Math.max(1, Number(sr.tile_count ?? 1));
      exclusions.push({ x0: sx0 - 0.22, x1: sx1 + 0.22 });
    }
  }
  // Keep floor-level circular saw patrol rails strictly clear of crystals, stumps, boulders & flora
  for (const saw of level?.circular_saws || []) {
    if (!saw) continue;
    if (Number(saw.y ?? FLOOR_Y) >= FLOOR_Y - 40) {
      const sx0 = wx(Math.min(Number(saw.patrol_x0 ?? saw.x ?? 0), Number(saw.patrol_x1 ?? saw.x ?? 0)));
      const sx1 = wx(Math.max(Number(saw.patrol_x0 ?? saw.x ?? 0), Number(saw.patrol_x1 ?? saw.x ?? 0)));
      exclusions.push({ x0: sx0 - 0.35, x1: sx1 + 0.35 });
    }
  }
  // Keep floor-level health stars, Whimsy Flower, and low coins strictly clear of bushes & tall flora
  for (const s of [
    ...(level?.star_yellows || []),
    ...(level?.star_greens || []),
    ...(level?.star_reds || []),
  ]) {
    if (Number(s.y ?? 0) >= FLOOR_Y - 56) {
      const cx = wx(Number(s.x ?? 0) + 8);
      exclusions.push({ x0: cx - 0.52, x1: cx + 0.52 });
    }
  }
  if (level?.wonder_flower && Number(level.wonder_flower.y ?? 0) >= FLOOR_Y - 56) {
    const cx = wx(Number(level.wonder_flower.x ?? 0) + 13);
    exclusions.push({ x0: cx - 0.52, x1: cx + 0.52 });
  }
  for (const c of level?.coins || []) {
    if (Number(c.y ?? 0) >= FLOOR_Y - 40) {
      const cx = wx(Number(c.x ?? 0) + 8);
      exclusions.push({ x0: cx - 0.32, x1: cx + 0.32 });
    }
  }
  return exclusions;
}

/**
 * Pure physics-aligned X exclusion intervals for decorative flora/bushes/tufts atop a solid platform.
 * Keeps adjacent taller walls, bridge anchor posts, vines/ropes, checkpoints & low stars 100% overlap-free.
 */
export function computePlatformPropExclusions(
  level: Partial<LevelData> | null | undefined,
  platformIndex: number
): PropExclusionInterval[] {
  const platforms = level?.platforms || [];
  const p = platforms[platformIndex];
  if (!p) return [];
  const px0 = wx(Number(p.x ?? 0));
  const tw = Math.max(1, Math.round(Number(p.tile_width ?? 1)));
  const th = Math.max(1, Math.round(Number(p.tile_height ?? 2)));
  const px1 = px0 + tw;
  const pTopPx = platformTopY(th);
  const exclusions: PropExclusionInterval[] = [];

  // 1. Adjacent taller platforms whose brick wall + grass-cap overhang border this platform
  for (let j = 0; j < platforms.length; j++) {
    if (j === platformIndex) continue;
    const o = platforms[j];
    if (!o) continue;
    const oth = Math.max(1, Math.round(Number(o.tile_height ?? 2)));
    const oTopPx = platformTopY(oth);
    if (oTopPx >= pTopPx) continue; // only exclude taller neighbors
    const ox0 = wx(Number(o.x ?? 0));
    const ox1 = ox0 + Math.max(1, Math.round(Number(o.tile_width ?? 1)));
    if (Math.abs(ox1 - px0) <= 0.36) {
      exclusions.push({ x0: px0 - 0.12, x1: px0 + 0.36 });
    }
    if (Math.abs(ox0 - px1) <= 0.36) {
      exclusions.push({ x0: px1 - 0.36, x1: px1 + 0.12 });
    }
  }

  // 2. Suspension bridge end posts & anchor brackets resting on this platform top
  for (const b of level?.bridges || []) {
    if (!b) continue;
    const byPx = Number(b.y ?? FLOOR_Y);
    if (Math.abs(byPx - pTopPx) > 18) continue;
    const bx0 = wx(Number(b.x ?? 0));
    const bx1 = wx(Number(b.x ?? 0) + Math.max(1, Number(b.brick_count ?? 5)) * 16);
    if (bx0 >= px0 - 0.25 && bx0 <= px1 + 0.25) {
      exclusions.push({ x0: bx0 - 0.42, x1: bx0 + 0.42 });
    }
    if (bx1 >= px0 - 0.25 && bx1 <= px1 + 0.25) {
      exclusions.push({ x0: bx1 - 0.42, x1: bx1 + 0.42 });
    }
  }

  // 3. Vines & ropes anchored to the front edge of this platform
  for (const cl of [...(level?.vines || []), ...(level?.ropes || [])]) {
    const cx = wx(Number(cl.x ?? 0) + 8);
    if (cx >= px0 - 0.2 && cx <= px1 + 0.2 && Math.abs(Number(cl.y ?? 0) - pTopPx) <= 16) {
      exclusions.push({ x0: cx - 0.34, x1: cx + 0.34 });
    }
  }

  // 4. Checkpoints seated on this platform top
  for (const cp of level?.checkpoints || []) {
    const cx = wx(Number(cp.x ?? 0));
    if (cx >= px0 - 0.15 && cx <= px1 + 0.15 && Math.abs(Number(cp.y ?? FLOOR_Y) - pTopPx) <= 16) {
      exclusions.push({ x0: cx - 0.46, x1: cx + 0.46 });
    }
  }

  // 5. Low-hovering health stars, Whimsy Seed & collectibles right above this platform top
  const platformHoverItems: Array<{ cx: number; yPx: number; pad: number }> = [];
  for (const s of [
    ...(level?.star_yellows || []),
    ...(level?.star_greens || []),
    ...(level?.star_reds || []),
  ]) {
    platformHoverItems.push({ cx: wx(Number(s.x ?? 0) + 8), yPx: Number(s.y ?? 0), pad: 0.56 });
  }
  if (level?.wonder_seed) {
    platformHoverItems.push({
      cx: wx(Number(level.wonder_seed.x ?? 0) + 12),
      yPx: Number(level.wonder_seed.y ?? 0),
      pad: 0.56,
    });
  }
  for (const item of platformHoverItems) {
    if (item.cx >= px0 - 0.2 && item.cx <= px1 + 0.2 && item.yPx >= pTopPx - 64 && item.yPx <= pTopPx + 8) {
      exclusions.push({ x0: item.cx - item.pad, x1: item.cx + item.pad });
    }
  }

  // 6. Spike rows seated on this platform top (16px tall, so top Y sits near pTopPx - 16)
  for (const sr of level?.spike_rows || []) {
    const srY = Number(sr.y ?? FLOOR_Y);
    if (srY >= pTopPx - 20 && srY <= pTopPx + 4) {
      const sx0 = wx(Number(sr.x ?? 0));
      const sx1 = sx0 + Math.max(1, Number(sr.tile_count ?? 1));
      if (sx1 >= px0 - 0.15 && sx0 <= px1 + 0.15) {
        exclusions.push({ x0: sx0 - 0.22, x1: sx1 + 0.22 });
      }
    }
  }

  return exclusions;
}

function enqueueSurfaceProps(
  batcher: ModelInstanceBatcher,
  {
    x0,
    x1,
    topY,
    zCenter,
    scaleZ,
    seed,
    isFloor,
    hasWonderFlora = false,
    excludeX = [],
    contactAoSpecs = null,
    phaseProfile = null,
    worldW3d = 66.67,
  }: {
    x0: number;
    x1: number;
    topY: number;
    zCenter: number;
    scaleZ: number;
    seed: number;
    isFloor: boolean;
    hasWonderFlora?: boolean;
    excludeX?: Array<{ x0: number; x1: number }>;
    contactAoSpecs?: ContactAoSpec[] | null;
    phaseProfile?: PhaseVisualProfile | null;
    worldW3d?: number;
  }
): void {
  const margin = isFloor ? 0.28 : 0.22;
  const usableW = x1 - x0 - margin * 2;
  if (usableW <= 0.08) return;
  const halfDepth = 0.62 * scaleZ;
  const isExcludedX = (x: number, pad = 0.08): boolean => {
    for (let i = 0; i < excludeX.length; i++) {
      if (x + pad >= excludeX[i].x0 && x - pad <= excludeX[i].x1) return true;
    }
    return false;
  };
  const whiteColor = new THREE.Color('#FFFFFF');
  const getActTint = (channel: keyof ActPalette, x: number, subtleMix = 1.0): THREE.Color | null => {
    if (!phaseProfile) return null;
    const sampled = sampleActColorAtX(phaseProfile, channel, x, worldW3d);
    if (subtleMix < 0.999) {
      return whiteColor.clone().lerp(sampled, subtleMix);
    }
    return sampled;
  };

  // Volcanic surface dressing: obsidian amethyst crystals, scorched grass tufts, charred stumps & pebbles (no meadow greenery!)
  if (
    phaseProfile?.biomeId === 'obsidian_keep' ||
    phaseProfile?.biomeId === 'frostbite_glacier' ||
    phaseProfile?.biomeId === 'starlight_whimsy'
  ) {
    return;
  }
  if (phaseProfile?.biomeId === 'magma_basalt') {
    const vStep = isFloor ? 1.45 : 1.25;
    const vSlots = Math.max(1, Math.floor(usableW / vStep));
    for (let s = 0; s < vSlots; s++) {
      const h = hashUnit(seed, s, 401);
      if (h < 0.24) continue;
      const jitterX = (hashUnit(seed, s, 403) - 0.5) * vStep * 0.45;
      const px = clamp(x0 + margin + ((s + 0.5) * usableW) / vSlots + jitterX, x0 + margin, x1 - margin);
      if (isExcludedX(px, 0.28)) continue;
      const pz = zCenter - halfDepth * (0.56 + hashUnit(seed, s, 405) * 0.32);
      const yaw = hashUnit(seed, s, 407) * Math.PI * 2;
      const sc = 0.72 + hashUnit(seed, s, 409) * 0.44;
      if (h < 0.50) {
        batcher.add('obsidian_crystal', composeMatrix(px, topY - 0.02, pz, 0, yaw, 0, sc, sc, sc), {
          color: whiteColor,
          castShadow: false,
          receiveShadow: true,
        });
      } else if (h < 0.74) {
        batcher.add('scorched_tuft', composeMatrix(px, topY - 0.01, pz, 0, yaw, 0, sc * 0.95, sc, sc * 0.95), {
          color: whiteColor,
          castShadow: false,
          receiveShadow: true,
        });
      } else if (h < 0.88 && isFloor) {
        batcher.add('charred_stump', composeMatrix(px, topY - 0.02, pz - 0.06, 0, yaw, 0, sc * 0.82, sc * 0.82, sc * 0.82), {
          color: whiteColor,
          castShadow: false,
          receiveShadow: true,
        });
      } else {
        batcher.add('pebble', composeMatrix(px, topY + 0.004, pz, 0, yaw, 0, sc, sc, sc), {
          color: new THREE.Color('#5A525E'),
          castShadow: false,
          receiveShadow: true,
        });
      }
    }
    return;
  }

  // 1. Lush multi-bloom flower clusters, dewdrop clovers, mushrooms & pebbles
  // Pushed strictly BEHIND Mango's walkable front corridor (Z <= -0.32) and strictly ON solid grass turf!
  const step = isFloor ? 0.58 : 0.52;
  const slots = Math.max(1, Math.floor(usableW / step));
  for (let s = 0; s < slots; s++) {
    if (hashUnit(seed, s, 11) < 0.28) continue;
    const jitterX = (hashUnit(seed, s, 17) - 0.5) * step * 0.55;
    const px = clamp(x0 + margin + ((s + 0.5) * usableW) / slots + jitterX, x0 + margin, x1 - margin);
    if (isExcludedX(px, 0.16)) continue;
    const pz = zCenter - halfDepth * (0.54 + hashUnit(seed, s, 29) * 0.36);

    const hKind = hashUnit(seed, s, 37);
    const yaw = hashUnit(seed, s, 41) * Math.PI * 2;
    const sc = 0.84 + hashUnit(seed, s, 43) * 0.34;

    if (hasWonderFlora && hKind < 0.28) {
      // Multi-bloom Whimsy flower & clover patch (tinted subtly per phase so blooms keep vivid pastels)
      batcher.add('flower_cluster', composeMatrix(px, topY + 0.002, pz, 0, yaw, 0, sc * 0.90, sc * 0.90, sc * 0.90), {
        color: getActTint('foliage', px, 0.35),
        castShadow: false,
        receiveShadow: true,
      });
    } else if (hKind < 0.78 && phaseProfile?.biomeId !== 'cloudspire_skyway') {
      const mKey = hKind < 0.54 ? 'mushroom_tan' : 'mushroom_red';
      const mushColor = getActTint('foliage', px, 0.22);
      batcher.add(mKey, composeMatrix(px, topY + 0.004, pz, 0, yaw, 0, sc, sc, sc), {
        color: mushColor,
        castShadow: false,
        receiveShadow: true,
      });
      if (contactAoSpecs) {
        contactAoSpecs.push({
          x: px,
          y: sampleGrassCapWorldTopY(topY, pz, zCenter, scaleZ) + 0.012,
          z: pz,
          rx: 0.19 * sc,
          rz: 0.17 * sc,
          strength: 0.36,
          isPill: false,
        });
      }
      if (hashUnit(seed, s, 59) > 0.52) {
        const bx = clamp(px + 0.14, x0 + margin, x1 - margin);
        if (!isExcludedX(bx, 0.14)) {
          const bs = sc * 0.6;
          batcher.add(mKey, composeMatrix(bx, topY + 0.004, pz + 0.06, 0, yaw + 1.15, 0, bs, bs, bs), {
            color: mushColor,
            castShadow: false,
            receiveShadow: true,
          });
        }
      }
    } else if (phaseProfile?.biomeId === 'cloudspire_skyway' && hasWonderFlora && hashUnit(seed, s, 47) < 0.48) {
      batcher.add('flower_cluster', composeMatrix(px, topY + 0.002, pz, 0, yaw, 0, sc * 0.86, sc * 0.86, sc * 0.86), {
        color: getActTint('foliage', px, 0.32),
        castShadow: false,
        receiveShadow: true,
      });
    } else {
      batcher.add('pebble', composeMatrix(px, topY + 0.004, pz, 0, yaw, 0, sc, sc, sc), {
        color: phaseProfile?.biomeId === 'cloudspire_skyway' ? new THREE.Color('#D8DFE8') : getActTint('brick', px, 0.45),
        castShadow: false,
        receiveShadow: true,
      });
    }
  }

  // 1b. Chunky pastel meadow bushes softening rear -Z cliff shoulders
  // Strictly inset from waterfall/platform edges (0.56m margin > 0.48m bush radius) & seated 100% on turf!
  const bushMargin = 0.56;
  const bushUsableW = x1 - x0 - bushMargin * 2;
  if (hasWonderFlora && bushUsableW >= 0.40 && !(phaseProfile?.biomeId === 'cloudspire_skyway' && !isFloor)) {
    const bushStep = isFloor ? 2.45 : 1.95;
    const bushSlots = Math.max(1, Math.floor(bushUsableW / bushStep));
    for (let bi = 0; bi < bushSlots; bi++) {
      if (hashUnit(seed, bi, 311) < 0.34) continue;
      const bx = clamp(
        x0 + bushMargin + ((bi + 0.5) * bushUsableW) / bushSlots + (hashUnit(seed, bi, 317) - 0.5) * 0.42,
        x0 + bushMargin,
        x1 - bushMargin
      );
      if (isExcludedX(bx, 0.48)) continue;
      const bz = clamp(zCenter - halfDepth * (0.74 + hashUnit(seed, bi, 331) * 0.14), zCenter - 0.62, -0.44);
      const bs = (isFloor ? 0.84 : 0.70) + hashUnit(seed, bi, 337) * 0.26;
      batcher.add('meadow_bush', composeMatrix(bx, topY, bz, 0, hashUnit(seed, bi, 347) * Math.PI * 2, 0, bs, bs * 0.94, bs), {
        color: getActTint('foliage', bx, 0.85),
        castShadow: false,
        receiveShadow: true,
      });
      if (contactAoSpecs) {
        contactAoSpecs.push({
          x: bx,
          y: sampleGrassCapWorldTopY(topY, bz, zCenter, scaleZ) + 0.012,
          z: bz,
          rx: 0.44 * bs,
          rz: 0.36 * bs,
          strength: 0.34,
          isPill: false,
        });
      }
    }
  }

  // 2. Crisp instanced grass tufts strictly behind Mango's corridor or inset cleanly on the front turf rim!
  const tuftMargin = isFloor ? 0.22 : 0.18;
  const tuftW = x1 - x0 - tuftMargin * 2;
  if (tuftW <= 0.05) return;
  const tuftStep = 0.32;
  const tuftSlots = Math.max(2, Math.floor(tuftW / tuftStep));
  const ty = topY;

  for (let s = 0; s < tuftSlots; s++) {
    const baseX = x0 + tuftMargin + ((s + 0.5) * tuftW) / tuftSlots;
    if (hashUnit(seed, s, 211) > 0.28) {
      const px = clamp(baseX + (hashUnit(seed, s, 223) - 0.5) * tuftStep * 0.68, x0 + tuftMargin, x1 - tuftMargin);
      if (!isExcludedX(px, 0.14)) {
        const pz = zCenter - halfDepth * (0.56 + hashUnit(seed, s, 227) * 0.34);
        const sc = 0.92 + hashUnit(seed, s, 233) * 0.36;
        batcher.add('grass_tuft', composeMatrix(px, ty, pz, 0, hashUnit(seed, s, 229) * Math.PI * 2, 0, sc, sc * 1.06, sc), {
          color: getActTint('turf', px, 0.9),
          castShadow: false,
          receiveShadow: true,
        });
      }
    }
    if (s % 2 === 0 && hashUnit(seed, s, 239) > (isFloor ? 0.54 : 0.72)) {
      const px = clamp(baseX + (hashUnit(seed, s, 241) - 0.5) * tuftStep * 0.76, x0 + tuftMargin, x1 - tuftMargin);
      if (!isExcludedX(px, 0.18)) {
        const pz = zCenter + halfDepth * (0.86 + hashUnit(seed, s, 251) * 0.12);
        const sc = isFloor ? 0.60 + hashUnit(seed, s, 263) * 0.22 : 0.46 + hashUnit(seed, s, 263) * 0.16;
        batcher.add('grass_tuft', composeMatrix(px, ty, pz, 0, hashUnit(seed, s, 257) * Math.PI * 2, 0, sc, sc * 1.02, sc), {
          color: getActTint('turf', px, 0.9),
          castShadow: false,
          receiveShadow: true,
        });
      }
    }
  }
}

function enqueueCuratedHeroProps(
  batcher: ModelInstanceBatcher,
  level: LevelData,
  models: Record<string, THREE.Group | null>,
  platformExclusions: PropExclusionInterval[][] = [],
  contactAoSpecs: ContactAoSpec[] | null = null,
  floorSpans: Array<{ x0: number; x1: number; excludeX: Array<{ x0: number; x1: number }> }> = [],
  phaseProfile: PhaseVisualProfile | null = null,
  worldW3d = 66.67
): void {
  const floorTopY = wy(FLOOR_Y);
  const maxX = wx(worldWidthPx(level));

  // Dynamically anchor curated twin-mushroom landmarks atop wide terraces only (tw >= 2),
  // strictly respecting platform exclusion zones & seated flush on solid turf (pz = -0.52)!
  if (
    phaseProfile?.biomeId !== 'magma_basalt' &&
    phaseProfile?.biomeId !== 'cloudspire_skyway' &&
    phaseProfile?.biomeId !== 'obsidian_keep' &&
    phaseProfile?.biomeId !== 'frostbite_glacier' &&
    phaseProfile?.biomeId !== 'starlight_whimsy' &&
    Array.isArray(level?.platforms)
  ) {
    for (let i = 0; i < level.platforms.length; i++) {
      const p = level.platforms[i];
      if (!p || i % 2 !== 0 || !isTerracePlatform(p) || p.material === 'cloud') continue;
      const tw = Math.max(1, Math.round(Number(p.tile_width ?? 1)));
      if (tw < 2) continue;
      const th = Math.max(1, Math.round(Number(p.tile_height ?? 1)));
      const x0 = wx(Number(p.x ?? 0));
      const x1 = x0 + tw;
      const px = clamp(x0 + tw * 0.72, x0 + 0.34, x1 - 0.44);
      const exList = platformExclusions[i] || [];
      const blocked = exList.some((ex) => px + 0.26 >= ex.x0 && px - 0.16 <= ex.x1);
      if (blocked) continue;
      const py = wy(platformTopY(th)) + 0.004;
      const pz = PLATFORM_Z_CENTER - 0.52;
      const mKey = i % 4 === 0 ? 'mushroom_red' : 'mushroom_tan';
      batcher.add(mKey, composeMatrix(px, py, pz, 0, i * 0.9, 0, 1.04, 1.04, 1.04), {
        castShadow: false,
        receiveShadow: true,
      });
      batcher.add('mushroom_tan', composeMatrix(px + 0.14, py, pz + 0.05, 0, i * 1.4, 0, 0.64, 0.64, 0.64), {
        castShadow: false,
        receiveShadow: true,
      });
      if (contactAoSpecs) {
        contactAoSpecs.push({
          x: px + 0.05,
          y: sampleGrassCapWorldTopY(wy(platformTopY(th)), pz + 0.02, PLATFORM_Z_CENTER, PLATFORM_SCALE_Z) + 0.012,
          z: pz + 0.02,
          rx: 0.28,
          rz: 0.22,
          strength: 0.38,
          isPill: false,
        });
      }
    }
  }

  // Charming wooden signpost landmark welcoming players into Act 1 Sunpetal Meadow
  // Seated cleanly BEHIND Mango's spawn (wx(54), Z = -0.62) so zero overlap with coins, fences, or Mango!
  const signX = wx(54);
  if (
    phaseProfile?.biomeId !== 'magma_basalt' &&
    phaseProfile?.biomeId !== 'obsidian_keep' &&
    phaseProfile?.biomeId !== 'frostbite_glacier' &&
    phaseProfile?.biomeId !== 'starlight_whimsy' &&
    models.signpost &&
    maxX > 3.5
  ) {
    batcher.add('signpost', composeMatrix(signX, floorTopY, -0.62, 0, 0.26, 0, 1.0, 1.0, 1.0), {
      castShadow: false,
      receiveShadow: true,
    });
    if (contactAoSpecs) {
      contactAoSpecs.push({
        x: signX,
        y: sampleGrassCapWorldTopY(floorTopY, -0.62, FLOOR_Z_CENTER, FLOOR_SCALE_Z) + 0.012,
        z: -0.62,
        rx: 0.34,
        rz: 0.30,
        strength: 0.44,
        isPill: false,
      });
    }
  }

  // Hero-props-atlas storytelling vignette clusters (crates, barrels, warm lanterns)
  // seated strictly behind Mango's corridor (Z = -0.58..-0.66) on clear solid floor spans
  if (
    phaseProfile?.biomeId !== 'magma_basalt' &&
    phaseProfile?.biomeId !== 'cloudspire_skyway' &&
    phaseProfile?.biomeId !== 'obsidian_keep' &&
    phaseProfile?.biomeId !== 'frostbite_glacier' &&
    phaseProfile?.biomeId !== 'starlight_whimsy' &&
    models.story_crate &&
    models.story_barrel &&
    models.story_lantern &&
    floorSpans.length > 0
  ) {
    const usedVignetteXs: number[] = [];
    const whiteTint = new THREE.Color('#FFFFFF');
    const isSlotClear = (span: { x0: number; x1: number; excludeX: Array<{ x0: number; x1: number }> }, x: number): boolean => {
      if (x < span.x0 + 0.56 || x > span.x1 - 0.56) return false;
      if (Math.abs(x - signX) < 0.78) return false;
      for (const ux of usedVignetteXs) {
        if (Math.abs(x - ux) < 2.6) return false;
      }
      for (let ei = 0; ei < span.excludeX.length; ei++) {
        const ex = span.excludeX[ei];
        if (x + 0.44 >= ex.x0 && x - 0.44 <= ex.x1) return false;
      }
      return true;
    };
    const findCleanFloorSlot = (targetX: number, maxRadius = 2.0): number | null => {
      let bestX: number | null = null;
      let bestDist = Infinity;
      for (let si = 0; si < floorSpans.length; si++) {
        const sp = floorSpans[si];
        if (sp.x1 - sp.x0 < 1.25) continue;
        for (let step = 0; step <= 12; step++) {
          const offset = (step === 0 ? 0 : Math.ceil(step / 2) * 0.28 * (step % 2 === 1 ? 1 : -1));
          if (Math.abs(offset) > maxRadius) continue;
          const cx = targetX + offset;
          if (!isSlotClear(sp, cx)) continue;
          const d = Math.abs(cx - targetX);
          if (d < bestDist) {
            bestDist = d;
            bestX = cx;
          }
        }
      }
      return bestX;
    };
    const placeStoryVignette = (vx: number, seed: number, variant: 'spawn' | 'mill' | 'checkpoint') => {
      usedVignetteXs.push(vx);
      const vz = -0.60;
      const woodTint = phaseProfile
        ? whiteTint.clone().lerp(sampleActColorAtX(phaseProfile, 'brick', vx, worldW3d), 0.25)
        : null;
      if (variant !== 'checkpoint') {
        const crateYaw = (hashUnit(seed, 1, 13) - 0.5) * 0.55 + 0.28;
        batcher.add('story_crate', composeMatrix(vx - 0.16, floorTopY, vz - 0.02, 0, crateYaw, 0, 0.94, 0.94, 0.94), {
          color: woodTint,
          castShadow: false,
          receiveShadow: true,
        });
      }
      if (variant !== 'checkpoint' || hashUnit(seed, 2, 17) > 0.35) {
        const barrelYaw = hashUnit(seed, 3, 19) * Math.PI * 2;
        batcher.add('story_barrel', composeMatrix(vx + 0.16, floorTopY, vz - 0.03, 0, barrelYaw, 0, 0.95, 0.95, 0.95), {
          color: woodTint,
          castShadow: false,
          receiveShadow: true,
        });
      }
      const lx = variant === 'checkpoint' ? vx - 0.04 : vx + 0.01;
      const lz = vz + 0.11;
      const lyaw = (hashUnit(seed, 5, 23) - 0.5) * 0.4;
      const lanternM = composeMatrix(lx, floorTopY, lz, 0, lyaw, 0, 0.98, 0.98, 0.98);
      batcher.add('story_lantern', lanternM, { color: woodTint, castShadow: false, receiveShadow: true });
      if (models.story_lantern_glow) {
        batcher.add('story_lantern_glow', lanternM, { castShadow: false, receiveShadow: false });
      }
      if (contactAoSpecs) {
        contactAoSpecs.push({
          x: vx,
          y: sampleGrassCapWorldTopY(floorTopY, vz, FLOOR_Z_CENTER, FLOOR_SCALE_Z) + 0.012,
          z: vz,
          rx: 0.42,
          rz: 0.28,
          strength: 0.40,
          isPill: false,
        });
      }
    };

    const spawnVx = findCleanFloorSlot(wx(86), 1.8) ?? findCleanFloorSlot(wx(32), 1.2);
    if (spawnVx !== null) placeStoryVignette(spawnVx, 101, 'spawn');

    // Mill / saw-terrace supply vignettes on adjacent solid floor
    if (Array.isArray(level?.platforms)) {
      for (let pi = 0; pi < level.platforms.length; pi++) {
        const p = level.platforms[pi];
        if (!p) continue;
        const tw = Math.max(1, Math.round(Number(p.tile_width ?? 1)));
        const th = Math.max(1, Math.round(Number(p.tile_height ?? 1)));
        if (tw < 3 || th !== 2) continue;
        const tx0 = wx(Number(p.x ?? 0));
        const millVx = findCleanFloorSlot(tx0 - 0.95, 2.2) ?? findCleanFloorSlot(tx0 + tw + 0.95, 2.2);
        if (millVx !== null) placeStoryVignette(millVx, 307 + pi * 29, 'mill');
      }
    }

    // Checkpoint lanterns + mid-world storytelling waystations
    const cpTargets: number[] = [];
    for (const cp of level?.checkpoints || []) {
      const cpY = Number(cp.y ?? FLOOR_Y);
      if (cpY >= FLOOR_Y - 12) cpTargets.push(wx(Number(cp.x ?? 0)) + 0.72);
    }
    if (cpTargets.length === 0) {
      cpTargets.push(worldW3d * 0.36, worldW3d * 0.68);
    }
    for (let ci = 0; ci < cpTargets.length; ci++) {
      const cpVx = findCleanFloorSlot(cpTargets[ci], 2.4);
      if (cpVx !== null) placeStoryVignette(cpVx, 509 + ci * 43, 'checkpoint');
    }
  }

  // Sculpted cedar & iron anchor brackets ONLY on bridge ends that actually abut a solid platform!
  if (models.bridge_anchor_bracket && Array.isArray(level?.bridges)) {
    const platforms = level?.platforms || [];
    const hasSolidAnchorAt = (edgeX3: number, yPx: number): boolean =>
      platforms.some((p) => {
        if (!p) return false;
        const pTopPx = platformTopY(Math.max(1, Math.round(Number(p.tile_height ?? 2))));
        if (Math.abs(pTopPx - yPx) > 16) return false;
        const p0 = wx(Number(p.x ?? 0));
        const p1 = p0 + Math.max(1, Math.round(Number(p.tile_width ?? 1)));
        return Math.abs(edgeX3 - p0) <= 0.24 || Math.abs(edgeX3 - p1) <= 0.24;
      });

    for (let i = 0; i < level.bridges.length; i++) {
      const b = level.bridges[i];
      if (!b) continue;
      const bY = Number(b.y ?? FLOOR_Y);
      const bx0Raw = wx(Number(b.x ?? 0));
      const bx1Raw = wx(Number(b.x ?? 0) + Math.max(1, Number(b.brick_count ?? 5)) * 16);
      const by = wy(bY) - 0.04;
      if (hasSolidAnchorAt(bx0Raw, bY)) {
        batcher.add('bridge_anchor_bracket', composeMatrix(bx0Raw - 0.04, by, PILLAR_TOP_Z, 0, 0, 0, 0.95, 0.95, 0.95), {
          castShadow: false,
          receiveShadow: true,
        });
      }
      if (hasSolidAnchorAt(bx1Raw, bY)) {
        batcher.add('bridge_anchor_bracket', composeMatrix(bx1Raw + 0.04, by, PILLAR_TOP_Z, 0, Math.PI, 0, 0.95, 0.95, 0.95), {
          castShadow: false,
          receiveShadow: true,
        });
      }
    }
  }
}

// ---- Instanced 3D Riveted Steel Rails ---------------------------------------

export function sampleRailPx(
  rail: { tiles?: RailTilePx[]; closed?: boolean } | null | undefined,
  t: number
): { x: number; y: number } {
  const tiles = rail?.tiles;
  if (!Array.isArray(tiles) || tiles.length === 0) return { x: 0, y: 0 };
  const count = tiles.length;
  const closed = Boolean(rail?.closed);
  let tt = Number.isFinite(t) ? t : 0;
  tt = closed ? ((tt % count) + count) % count : clamp(tt, 0, count - 1);
  const idxI = Math.floor(tt);
  const idxJ = closed ? (idxI + 1) % count : Math.min(idxI + 1, count - 1);
  const frac = tt - idxI;
  const ti = tiles[idxI];
  const tj = tiles[idxJ];
  const half = RAIL_TILE_W * 0.5;
  return { x: lerp(ti.x + half, tj.x + half, frac), y: lerp(ti.y + half, tj.y + half, frac) };
}

function buildSteelRailsInstanced(
  parent: THREE.Object3D,
  rawRails: RailData[] | undefined,
  textures: ClayTextures,
  disposables: Disposable[],
  platforms: NonNullable<LevelData['platforms']> = []
): BuiltRail[] {
  const railsData: BuiltRail[] = [];
  if (!Array.isArray(rawRails) || rawRails.length === 0) return railsData;

  const tubeMatrices: THREE.Matrix4[] = [];
  const elbowMatrices: THREE.Matrix4[] = [];
  const tieMatrices: THREE.Matrix4[] = [];
  const flangeMatrices: THREE.Matrix4[] = [];
  const rivetMatrices: THREE.Matrix4[] = [];

  const tubeR = 0.026;
  const twinOffsetZ = 0.044;
  const elbowR = 0.14;
  const halfPx = RAIL_TILE_W * 0.5;
  const floorTopY = wy(FLOOR_Y);

  // Precompute flanking solid platform & wall boxes so open ends socket cleanly sideways/rearward
  // into adjacent terrain without dark vertical stanchion poles bisecting midground hills.
  const wallBoxes = (platforms || [])
    .filter((p) => p && typeof p === 'object')
    .map((p) => {
      const px0 = wx(Number(p.x ?? 0));
      const tw = Math.max(1, Math.round(Number(p.tile_width ?? 1)));
      const th = Math.max(1, Math.round(Number(p.tile_height ?? 2)));
      return { x0: px0, x1: px0 + tw, yTop: wy(platformTopY(th)), yBot: floorTopY };
    });

  const addHorizontalRailPair = (cx: number, cy: number, lenX: number) => {
    if (lenX <= 0.02) return;
    tubeMatrices.push(
      composeMatrix(cx, cy, RAIL_Z + twinOffsetZ, 0, 0, Math.PI * 0.5, 1, lenX, 1),
      composeMatrix(cx, cy, RAIL_Z - twinOffsetZ, 0, 0, Math.PI * 0.5, 1, lenX, 1)
    );
  };

  const addVerticalRailPair = (cx: number, cy: number, lenY: number) => {
    if (lenY <= 0.02) return;
    tubeMatrices.push(
      composeMatrix(cx, cy, RAIL_Z + twinOffsetZ, 0, 0, 0, 1, lenY, 1),
      composeMatrix(cx, cy, RAIL_Z - twinOffsetZ, 0, 0, 0, 1, lenY, 1)
    );
  };

  const addCrossTie = (tx: number, ty: number, rz = 0) => {
    // Rotate sleeve cylinder along Z axis to bridge twin tubes seamlessly
    tieMatrices.push(composeMatrix(tx, ty, RAIL_Z, Math.PI * 0.5, 0, rz, 1, 1, 1));
  };

  const tryWallSocket = (endX: number, endY: number, dirSign: -1 | 1) => {
    // Socket horizontally if a solid terrace wall flanks within 1.15m; otherwise terminate cleanly
    // with a compact chrome U-collar & subtle short Z lug (never a long vertical gallows pole!)
    let targetX: number | null = null;
    for (let i = 0; i < wallBoxes.length; i++) {
      const wb = wallBoxes[i];
      if (endY > wb.yTop + 0.08 || endY < wb.yBot - 0.18) continue;
      if (dirSign < 0 && wb.x1 <= endX + 0.08 && endX - wb.x1 <= 1.25) {
        const cand = wb.x1 - 0.06;
        if (targetX === null || Math.abs(endX - cand) < Math.abs(endX - targetX)) targetX = cand;
      } else if (dirSign > 0 && wb.x0 >= endX - 0.08 && wb.x0 - endX <= 1.25) {
        const cand = wb.x0 + 0.06;
        if (targetX === null || Math.abs(cand - endX) < Math.abs(targetX - endX)) targetX = cand;
      }
    }
    if (targetX !== null) {
      const armLen = Math.max(0.14, Math.abs(targetX - endX));
      const midArmX = (endX + targetX) * 0.5;
      addHorizontalRailPair(midArmX, endY, armLen);
      flangeMatrices.push(composeMatrix(targetX, endY, RAIL_Z, 0, 0, Math.PI * 0.5, 1, 1, 1));
      rivetMatrices.push(composeMatrix(targetX - dirSign * 0.04, endY, RAIL_Z + twinOffsetZ + 0.015));
    } else {
      // Compact brushed end-flange collar + short rear strut arm (0.28m) anchored cleanly at track Z
      flangeMatrices.push(composeMatrix(endX, endY, RAIL_Z, 0, 0, Math.PI * 0.5, 0.85, 0.85, 0.85));
      tieMatrices.push(composeMatrix(endX, endY, RAIL_Z - 0.14, Math.PI * 0.5, 0, 0, 0.9, 2.2, 0.9));
    }
  };

  for (let rIdx = 0; rIdx < rawRails.length; rIdx++) {
    const r = rawRails[rIdx];
    if (!r || typeof r !== 'object') continue;
    const layout = String(r.layout ?? 'HORIZ').toUpperCase();
    const rx = Math.round(Number(r.x ?? 0));
    const ry = Math.round(Number(r.y ?? 0));
    const rw = Math.max(2, Math.round(Number(r.w ?? 2)));
    const rh = Math.max(2, Math.round(Number(r.h ?? 2)));
    const endCap = Math.round(Number(r.end_cap ?? 0));
    const closed = layout === 'RECT';

    const tiles: RailTilePx[] = [];
    if (closed) {
      for (let i = 0; i < rw; i++) tiles.push({ x: rx + i * RAIL_TILE_W, y: ry });
      for (let j = 1; j < rh - 1; j++) tiles.push({ x: rx + (rw - 1) * RAIL_TILE_W, y: ry + j * RAIL_TILE_W });
      for (let i = rw - 1; i >= 0; i--) tiles.push({ x: rx + i * RAIL_TILE_W, y: ry + (rh - 1) * RAIL_TILE_W });
      for (let j = rh - 2; j >= 1; j--) tiles.push({ x: rx, y: ry + j * RAIL_TILE_W });

      const xL = wx(rx + halfPx);
      const xR = wx(rx + (rw - 1) * RAIL_TILE_W + halfPx);
      const yT = wy(ry + halfPx);
      const yB = wy(ry + (rh - 1) * RAIL_TILE_W + halfPx);
      const spanX = Math.max(0.30, xR - xL);
      const spanY = Math.max(0.30, yT - yB);
      const rCorner = Math.min(elbowR, spanX * 0.36, spanY * 0.36);
      const rScale = rCorner / elbowR;
      const midX = (xL + xR) * 0.5;
      const midY = (yT + yB) * 0.5;

      // Twin chrome straight segments tangent to the 4 rounded TorusGeometry corner elbows
      addHorizontalRailPair(midX, yT, Math.max(0.04, spanX - 2 * rCorner));
      addHorizontalRailPair(midX, yB, Math.max(0.04, spanX - 2 * rCorner));
      addVerticalRailPair(xL, midY, Math.max(0.04, spanY - 2 * rCorner));
      addVerticalRailPair(xR, midY, Math.max(0.04, spanY - 2 * rCorner));

      // Rounded 90-deg cylindrical Torus elbows on front & back tubes
      const elbowSpecs: Array<[number, number, number]> = [
        [xR - rCorner, yT - rCorner, 0],
        [xL + rCorner, yT - rCorner, Math.PI * 0.5],
        [xL + rCorner, yB + rCorner, Math.PI],
        [xR - rCorner, yB + rCorner, -Math.PI * 0.5],
      ];
      for (const [ex, ey, rz] of elbowSpecs) {
        elbowMatrices.push(
          composeMatrix(ex, ey, RAIL_Z + twinOffsetZ, 0, 0, rz, rScale, rScale, 1),
          composeMatrix(ex, ey, RAIL_Z - twinOffsetZ, 0, 0, rz, rScale, rScale, 1)
        );
      }

      // Flanking horizontal wall-sockets on left/right corners if nearby platform/pillar exists,
      // plus subtle rear tie-rings (no vertical gallows posts!)
      tryWallSocket(xL, yB, -1);
      tryWallSocket(xR, yB, 1);
      flangeMatrices.push(
        composeMatrix(xL, yT, RAIL_Z - twinOffsetZ - 0.04, Math.PI * 0.5, 0, 0, 0.85, 0.85, 0.85),
        composeMatrix(xR, yT, RAIL_Z - twinOffsetZ - 0.04, Math.PI * 0.5, 0, 0, 0.85, 0.85, 0.85)
      );
    } else {
      for (let i = 0; i < rw; i++) tiles.push({ x: rx + i * RAIL_TILE_W, y: ry });
      const xL = wx(rx + halfPx);
      const xR = wx(rx + (rw - 1) * RAIL_TILE_W + halfPx);
      const yM = wy(ry + halfPx);
      const spanX = Math.max(0.16, xR - xL);
      addHorizontalRailPair((xL + xR) * 0.5, yM, spanX + 0.08);
      tryWallSocket(xL - 0.04, yM, -1);
      if (endCap === 1 || spanX > 0.6) {
        tryWallSocket(xR + 0.04, yM, 1);
      }
    }

    for (let ti = 0; ti < tiles.length; ti++) {
      const tile = tiles[ti];
      const tx = wx(tile.x + halfPx);
      const ty = wy(tile.y + halfPx);
      addCrossTie(tx, ty);
      if (ti % 2 === 0 || ti === tiles.length - 1) {
        rivetMatrices.push(
          composeMatrix(tx, ty, RAIL_Z + twinOffsetZ + tubeR * 0.85),
          composeMatrix(tx, ty, RAIL_Z - twinOffsetZ - tubeR * 0.85)
        );
      }
    }

    const railInfo: BuiltRail = {
      layout,
      x: rx,
      y: ry,
      w: rw,
      h: rh,
      end_cap: endCap,
      closed,
      tiles,
      count: tiles.length,
      samplePx: (t: number) => sampleRailPx(railInfo, t),
    };
    railsData.push(railInfo);
  }

  // Bright satin brushed chrome tubes + anodized slate cross-ties/flanges + burnished brass rivets
  const chromeMat = new THREE.MeshStandardMaterial({
    color: '#D6DFE8',
    metalness: 0.74,
    roughness: 0.24,
    normalMap: textures.clayNormal || null,
    normalScale: new THREE.Vector2(0.08, 0.08),
    envMapIntensity: 1.35,
  });
  const tieMat = new THREE.MeshStandardMaterial({
    color: '#5C6D82',
    metalness: 0.52,
    roughness: 0.34,
    envMapIntensity: 1.1,
  });
  const rivetMat = new THREE.MeshStandardMaterial({
    color: '#E8BD70',
    metalness: 0.76,
    roughness: 0.24,
    envMapIntensity: 1.2,
  });
  disposables.push(chromeMat, tieMat, rivetMat);

  const addInst = (
    geo: THREE.BufferGeometry,
    mat: THREE.Material,
    mats: THREE.Matrix4[],
    cast: boolean
  ) => {
    if (mats.length === 0) {
      geo.dispose();
      return;
    }
    const inst = new THREE.InstancedMesh(geo, mat, mats.length);
    for (let i = 0; i < mats.length; i++) inst.setMatrixAt(i, mats[i]);
    inst.instanceMatrix.needsUpdate = true;
    inst.computeBoundingSphere();
    inst.castShadow = cast;
    inst.receiveShadow = true;
    parent.add(inst);
    disposables.push(geo, inst);
  };

  addInst(new THREE.CylinderGeometry(tubeR, tubeR, 1, 10, 1), chromeMat, tubeMatrices, true);
  addInst(new THREE.TorusGeometry(elbowR, tubeR, 8, 10, Math.PI * 0.5), chromeMat, elbowMatrices, true);
  addInst(new THREE.CylinderGeometry(0.019, 0.019, twinOffsetZ * 2 + 0.036, 8, 1), tieMat, tieMatrices, true);
  addInst(new THREE.CylinderGeometry(0.068, 0.078, 0.09, 10, 1), tieMat, flangeMatrices, true);
  addInst(new THREE.SphereGeometry(0.022, 8, 6), rivetMat, rivetMatrices, false);

  return railsData;
}

// ---- Sculpted / Instanced 3D Climbables (Ladders, Reactive Vines, Ropes) ----

function effectiveClimbSpanPx(
  yPx: number,
  stepPx: number,
  tileHPx: number,
  tileCount: number
): { top: number; bottom: number } {
  let eff = 0;
  const count = Math.max(1, Math.floor(tileCount));
  for (let t = 0; t < count; t++) {
    if (yPx + t * stepPx >= FLOOR_Y) break;
    eff++;
  }
  if (eff <= 0) return { top: yPx, bottom: yPx };
  return { top: yPx, bottom: Math.min(FLOOR_Y, yPx + (eff - 1) * stepPx + tileHPx) };
}

function buildClimbables(
  parent: THREE.Object3D,
  level: Partial<LevelData>,
  models: Record<string, THREE.Group | null>,
  textures: ClayTextures,
  swayingVines: THREE.Group[],
  disposables: Disposable[]
): void {
  // Keep sculpted climbable instances inside the Climbables group so visibility toggles
  // (e.g. ?shot=concept hiding Climbables) hide rails, rungs, vines, and ropes cleanly together!
  const climbBatcher = new ModelInstanceBatcher(false);

  // 1. Warm-wood 3D Ladders (sculpted ladder_rail_post.glb side rails + sculpted ladder_rung.glb!)
  if (Array.isArray(level.ladders) && level.ladders.length > 0) {
    const railMatrices: THREE.Matrix4[] = [];
    const rungMatrices: THREE.Matrix4[] = [];
    const hasSculptedRail = Boolean(models.ladder_rail_post);
    const hasSculptedRung = Boolean(models.ladder_rung);

    for (const d of level.ladders) {
      const lx = Number(d.x ?? 0);
      const ly = Number(d.y ?? 0);
      const tc = Number(d.tile_count ?? 1);
      const span = effectiveClimbSpanPx(ly, LADDER_STEP, LADDER_H, tc);
      if (span.bottom <= span.top + 1) continue;
      const cx = wx(lx + LADDER_W * 0.5);
      const topY = wy(span.top);
      // Rest ladder rails strictly flush atop FLOOR_Y grass cap (never poking below floorTopY)
      const botY = Math.max(wy(FLOOR_Y), wy(span.bottom));
      const totalH = Math.max(0.25, topY - botY);
      const midY = (topY + botY) * 0.5;

      if (hasSculptedRail) {
        // ladder_rail_post.glb spans local Y ∈ [0, 1], pivot at bottom -> scale Y by totalH from botY!
        climbBatcher.add('ladder_rail_post', composeMatrix(cx - 0.145, botY, LADDER_Z, 0, 0, 0, 1, totalH, 1), {
          castShadow: true,
          receiveShadow: true,
        });
        climbBatcher.add('ladder_rail_post', composeMatrix(cx + 0.145, botY, LADDER_Z, 0, Math.PI, 0, 1, totalH, 1), {
          castShadow: true,
          receiveShadow: true,
        });
      } else {
        railMatrices.push(
          composeMatrix(cx - 0.145, midY, LADDER_Z, 0, 0, 0, 1, totalH, 1),
          composeMatrix(cx + 0.145, midY, LADDER_Z, 0, 0, 0, 1, totalH, 1)
        );
      }

      const nRungs = Math.max(2, Math.floor(totalH / 0.24));
      for (let ri = 0; ri < nRungs; ri++) {
        const ry = botY + 0.14 + ri * ((totalH - 0.26) / Math.max(1, nRungs - 1));
        if (hasSculptedRung) {
          climbBatcher.add('ladder_rung', composeMatrix(cx, ry, LADDER_Z, 0, 0, 0, 1, 1, 1), {
            castShadow: true,
            receiveShadow: true,
          });
        } else {
          rungMatrices.push(composeMatrix(cx, ry, LADDER_Z, 0, 0, 0, 1, 1, 1));
        }
      }
    }

    const woodRailMat = new THREE.MeshStandardMaterial({
      color: '#8C5332',
      normalMap: textures.clayNormal || null,
      normalScale: new THREE.Vector2(0.24, 0.24),
      roughnessMap: textures.clayRoughMap || null,
      roughness: textures.clayRoughMap ? 1.0 : 0.62,
      metalness: 0.0,
    });
    const sideGeo = new THREE.CylinderGeometry(0.036, 0.036, 1.0, 10);
    if (railMatrices.length > 0) {
      const railInst = new THREE.InstancedMesh(sideGeo, woodRailMat, railMatrices.length);
      for (let i = 0; i < railMatrices.length; i++) railInst.setMatrixAt(i, railMatrices[i]);
      railInst.instanceMatrix.needsUpdate = true;
      railInst.computeBoundingSphere();
      railInst.castShadow = true;
      railInst.receiveShadow = true;
      parent.add(railInst);
      disposables.push(sideGeo, woodRailMat, railInst);
    } else {
      sideGeo.dispose();
      woodRailMat.dispose();
    }

    if (rungMatrices.length > 0) {
      const woodRungMat = new THREE.MeshStandardMaterial({
        color: '#BD7844',
        normalMap: textures.clayNormal || null,
        normalScale: new THREE.Vector2(0.22, 0.22),
        roughnessMap: textures.clayRoughMap || null,
        roughness: textures.clayRoughMap ? 1.0 : 0.58,
        metalness: 0.0,
      });
      const rungGeo = new THREE.CylinderGeometry(0.028, 0.028, 0.29, 8);
      rungGeo.rotateZ(Math.PI * 0.5);
      const rungInst = new THREE.InstancedMesh(rungGeo, woodRungMat, rungMatrices.length);
      for (let i = 0; i < rungMatrices.length; i++) rungInst.setMatrixAt(i, rungMatrices[i]);
      rungInst.instanceMatrix.needsUpdate = true;
      rungInst.computeBoundingSphere();
      rungInst.castShadow = true;
      rungInst.receiveShadow = true;
      parent.add(rungInst);
      disposables.push(rungGeo, woodRungMat, rungInst);
    }
  }

  // 2. Swaying & Player-Reactive Leafy Clay Vines (uses sculpted vine_segment.glb!)
  if (Array.isArray(level.vines) && level.vines.length > 0) {
    const hasSculptedVine = Boolean(models.vine_segment);
    const stemGreen = new THREE.MeshStandardMaterial({ color: '#3E9C38', roughness: 0.60 });
    const leafGreen = new THREE.MeshStandardMaterial({ color: '#68CE4F', roughness: 0.54 });
    const stemBrown = new THREE.MeshStandardMaterial({ color: '#7D4E2F', roughness: 0.68 });
    const leafBrown = new THREE.MeshStandardMaterial({ color: '#AC7140', roughness: 0.62 });
    const segGeo = new THREE.CapsuleGeometry(0.034, 0.16, 4, 8);
    const leafGeo = new THREE.SphereGeometry(0.088, 8, 6);
    disposables.push(stemGreen, leafGreen, stemBrown, leafBrown, segGeo, leafGeo);

    for (const d of level.vines) {
      const vx = Number(d.x ?? 0);
      const vy = Number(d.y ?? 0);
      const tc = Number(d.tile_count ?? 1);
      const rawVineType = d.vine_type as unknown;
      const isBrown = rawVineType === 'brown' || Number(rawVineType ?? 0) === 1;
      const span = effectiveClimbSpanPx(vy, VINE_STEP, VINE_H, tc);
      if (span.bottom <= span.top + 1) continue;

      const cx = wx(vx + VINE_W * 0.5);
      const topY = wy(span.top);
      const botY = wy(span.bottom);
      const totalH = Math.max(0.25, topY - botY);

      const vine = new THREE.Group();
      vine.name = 'ClayVine';
      vine.position.set(cx, topY, VINE_ROPE_Z);
      vine.userData = {
        swayPhase: cx * 1.37 + topY * 0.71,
        swayAmp: 0.032,
        midY: (topY + botY) * 0.5,
        pushAngle: 0,
      };
      parent.add(vine);
      swayingVines.push(vine);

      if (hasSculptedVine && models.vine_segment) {
        // Instance all segments of this swaying vine inside its pivot group (-50% non-instanced vine draw calls!)
        const nSegs = Math.max(1, Math.round(totalH));
        const stepH = totalH / nSegs;
        const vineBatcher = new ModelInstanceBatcher(false);
        for (let si = 0; si < nSegs; si++) {
          const syLocal = -(si + 1) * stepH;
          vineBatcher.add(
            'vine_segment',
            composeMatrix(Math.sin(si * 1.4) * 0.014, syLocal, 0, 0, si % 2 === 0 ? 0 : Math.PI, 0, 1.0, stepH, 1.0),
            { castShadow: false, receiveShadow: true }
          );
        }
        const builtVineMeshes = vineBatcher.build(vine, models, disposables);
        if (isBrown) {
          for (let mi = 0; mi < builtVineMeshes.length; mi++) {
            const bm = builtVineMeshes[mi];
            const isLeaf = ((bm.material as any)?.name || '').toLowerCase().includes('leaf');
            bm.material = isLeaf ? leafBrown : stemBrown;
          }
        }
      } else {
        const sMat = isBrown ? stemBrown : stemGreen;
        const lMat = isBrown ? leafBrown : leafGreen;
        const nSegs = Math.max(3, Math.ceil(totalH / 0.155));
        for (let si = 0; si < nSegs; si++) {
          const frac = (si + 0.5) / nSegs;
          const syLocal = lerp(0, botY - topY, frac);
          const sway = Math.sin(frac * totalH * 4.2) * 0.045;

          const seg = new THREE.Mesh(segGeo, sMat);
          seg.position.set(sway, syLocal, 0);
          seg.rotation.z = Math.cos(frac * totalH * 4.2) * 0.22;
          seg.castShadow = true;
          seg.receiveShadow = true;
          vine.add(seg);

          if (si % 2 === 0) {
            const side = Math.floor(si / 2) % 2 === 0 ? 1 : -1;
            const leaf = new THREE.Mesh(leafGeo, lMat);
            leaf.position.set(sway + side * 0.095, syLocal, 0.02);
            leaf.scale.set(1.18, 0.52, 0.72);
            leaf.rotation.set(0.26, side * -0.32, side * -0.48);
            leaf.castShadow = false;
            leaf.receiveShadow = true;
            vine.add(leaf);
          }
        }
      }
    }
  }

  // 3. Instanced Braided Hemp Ropes (uses sculpted rope_segment.glb!)
  if (Array.isArray(level.ropes) && level.ropes.length > 0) {
    const hasSculptedRope = Boolean(models.rope_segment);
    const beadMatrices: THREE.Matrix4[] = [];
    const knotMatrices: THREE.Matrix4[] = [];

    for (const d of level.ropes) {
      const rx = Number(d.x ?? 0);
      const ry = Number(d.y ?? 0);
      const tc = Number(d.tile_count ?? 1);
      const span = effectiveClimbSpanPx(ry, ROPE_STEP, ROPE_H, tc);
      if (span.bottom <= span.top + 1) continue;
      const cx = wx(rx + ROPE_W * 0.5);
      const topY = wy(span.top);
      const botY = wy(span.bottom);
      const totalH = Math.max(0.25, topY - botY);

      if (hasSculptedRope) {
        // rope_segment.glb spans local y=[0..1.0], pivot at bottom -> tile flush from topY to botY+0.06
        const ropeSpan = Math.max(0.22, totalH - 0.06);
        const nSegs = Math.max(1, Math.round(ropeSpan));
        const stepH = ropeSpan / nSegs;
        for (let si = 0; si < nSegs; si++) {
          const by = topY - (si + 1) * stepH;
          climbBatcher.add('rope_segment', composeMatrix(cx, by, VINE_ROPE_Z, 0, si * 0.9, 0, 1, stepH, 1), {
            castShadow: true,
            receiveShadow: true,
          });
        }
      } else {
        const nBeads = Math.max(4, Math.ceil(totalH / 0.092));
        for (let bi = 0; bi < nBeads; bi++) {
          const frac = (bi + 0.5) / nBeads;
          const by = lerp(topY, botY + 0.08, frac);
          const twistX = Math.sin(bi * 1.6) * 0.012;
          beadMatrices.push(composeMatrix(cx + twistX, by, VINE_ROPE_Z, 0, bi * 0.56, bi % 2 === 0 ? 0.24 : -0.24));
        }
      }
      knotMatrices.push(composeMatrix(cx, botY + 0.07, VINE_ROPE_Z, 0, 0, 0, 1, 0.88, 1));
    }

    const hempMat = new THREE.MeshStandardMaterial({ color: '#DDB882', roughness: 0.78 });
    disposables.push(hempMat);

    if (beadMatrices.length > 0) {
      const beadGeo = new THREE.CapsuleGeometry(0.038, 0.068, 4, 8);
      const beadInst = new THREE.InstancedMesh(beadGeo, hempMat, beadMatrices.length);
      for (let i = 0; i < beadMatrices.length; i++) beadInst.setMatrixAt(i, beadMatrices[i]);
      beadInst.instanceMatrix.needsUpdate = true;
      beadInst.computeBoundingSphere();
      beadInst.castShadow = true;
      beadInst.receiveShadow = true;
      parent.add(beadInst);
      disposables.push(beadGeo, beadInst);
    }
    if (knotMatrices.length > 0) {
      const knotGeo = new THREE.SphereGeometry(0.068, 10, 8);
      const knotInst = new THREE.InstancedMesh(knotGeo, hempMat, knotMatrices.length);
      for (let i = 0; i < knotMatrices.length; i++) knotInst.setMatrixAt(i, knotMatrices[i]);
      knotInst.instanceMatrix.needsUpdate = true;
      knotInst.computeBoundingSphere();
      knotInst.castShadow = true;
      knotInst.receiveShadow = true;
      parent.add(knotInst);
      disposables.push(knotGeo, knotInst);
    }
  }

  climbBatcher.build(parent, models, disposables);
}

// ---- Valley Mist Planes & Volumetric Golden Sun Shafts ----------------------

function createValleyMistPlane({
  width,
  height,
  centerX,
  centerY,
  z,
  colorHex,
  opacity,
  driftSpeed,
  tier,
}: {
  width: number;
  height: number;
  centerX: number;
  centerY: number;
  z: number;
  colorHex: string;
  opacity: number;
  driftSpeed: number;
  tier: 'near' | 'far';
}) {
  const geo = new THREE.PlaneGeometry(width, height, 1, 1);
  const mat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    depthTest: true,
    side: THREE.FrontSide,
    uniforms: {
      uTime: { value: 0 },
      uColor: { value: new THREE.Color(colorHex) },
      uOpacity: { value: opacity },
      uDriftSpeed: { value: driftSpeed },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      varying vec3 vWorldPos;
      void main() {
        vUv = uv;
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform vec3 uColor;
      uniform float uOpacity;
      uniform float uDriftSpeed;
      varying vec2 vUv;
      varying vec3 vWorldPos;
      void main() {
        float botFade = smoothstep(0.0, 0.14, vUv.y);
        float vFade = botFade * pow(clamp(1.0 - smoothstep(0.08, 0.88, vUv.y), 0.0, 1.0), 1.45);
        float x = vWorldPos.x * 0.24 + uTime * uDriftSpeed;
        float wisp = 0.84 + 0.16 * sin(x * 1.7 + vUv.y * 5.0) * cos(x * 0.9 - vUv.y * 3.0);
        float alpha = clamp(vFade * wisp * uOpacity, 0.0, 0.65);
        if (alpha < 0.002) discard;
        gl_FragColor = vec4(uColor, alpha);
      }
    `,
  });
  mat.customProgramCacheKey = () => 'valley-mist-plane-v1';
  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = `ValleyMistPlane_${tier}`;
  mesh.position.set(centerX, centerY, z);
  mesh.renderOrder = 2;
  mesh.userData = { excludeFromAO: true, mistTier: tier };
  return { mesh, geo, mat };
}

function createVolumetricSunShafts(
  parent: THREE.Object3D,
  worldW3d: number,
  disposables: Disposable[],
  mistMaterials: THREE.ShaderMaterial[],
  {
    colorHex = '#FFF4CE',
    opacity = 0.105,
    yCenter = 2.65,
    zMin = -5.6,
    zSpan = 6.5,
  }: { colorHex?: string; opacity?: number; yCenter?: number; zMin?: number; zSpan?: number } = {}
): void {
  const shaftMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    depthTest: true,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    forceSinglePass: true,
    uniforms: {
      uTime: { value: 0 },
      uColor: { value: new THREE.Color(colorHex) },
      uOpacity: { value: opacity },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        #ifdef USE_INSTANCING
          vec4 mvPos = modelViewMatrix * instanceMatrix * vec4(position, 1.0);
        #else
          vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
        #endif
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform vec3 uColor;
      uniform float uOpacity;
      varying vec2 vUv;
      void main() {
        // Warm pulsing painterly Wonder sunbeams nestled across the misty alpine valley
        float across = sin(vUv.x * 3.14159265);
        float along = smoothstep(0.28, 0.58, vUv.y) * (1.0 - smoothstep(0.46, 0.94, vUv.y));
        float streak = 0.78 + 0.22 * sin(vUv.x * 11.0 + uTime * 0.45);
        float pulse = 0.84 + 0.16 * sin(uTime * 0.65 + vUv.y * 2.4 + vUv.x * 1.8);
        float a = pow(clamp(across, 0.0, 1.0), 2.0) * along * streak * pulse * uOpacity;
        if (a < 0.001) discard;
        gl_FragColor = vec4(uColor, a);
      }
    `,
  });
  shaftMat.userData.baseOpacityRatio = Math.min(1.0, opacity / 0.195);
  const shaftGeo = new THREE.PlaneGeometry(4.4, 10.2);
  disposables.push(shaftGeo, shaftMat);
  mistMaterials.push(shaftMat);

  const count = Math.max(3, Math.floor(worldW3d / 9.2));
  const specs: Array<{ sx: number; sz: number }> = [];
  for (let i = 0; i < count; i++) {
    const sx = 3.2 + i * (worldW3d / count) + (hashUnit(911, i, 3) - 0.5) * 1.8;
    const sz = zMin - hashUnit(911, i, 7) * zSpan;
    specs.push({ sx, sz });
  }
  const bucketMap = new Map<number, typeof specs>();
  for (let i = 0; i < specs.length; i++) {
    const bin = Math.floor(specs[i].sx / 18.0);
    let list = bucketMap.get(bin);
    if (!list) {
      list = [];
      bucketMap.set(bin, list);
    }
    list.push(specs[i]);
  }
  const buckets = [...bucketMap.values()];
  for (let bi = 0; bi < buckets.length; bi++) {
    const list = buckets[bi];
    const shaftInst = new THREE.InstancedMesh(shaftGeo, shaftMat, list.length);
    shaftInst.name = buckets.length > 1 ? `VolumetricSunShafts_${bi}` : 'VolumetricSunShafts';
    shaftInst.renderOrder = 3;
    shaftInst.frustumCulled = true;
    shaftInst.userData = { excludeFromAO: true, isSunShaft: true };
    for (let i = 0; i < list.length; i++) {
      shaftInst.setMatrixAt(i, composeMatrixInto(_tmpMat, list[i].sx, yCenter, list[i].sz, 0, 0, -0.44, 1, 1, 1));
    }
    shaftInst.instanceMatrix.needsUpdate = true;
    shaftInst.computeBoundingSphere();
    parent.add(shaftInst);
    disposables.push(shaftInst);
  }
}

// ---- Pixar Diorama Fluffy Velvet Shell-Grass, Contact-AO & Wet River Stones --

const GRASS_CAP_HALF_Z = 0.785;
const GRASS_CAP_BEVEL_R = 0.130;

function sampleGrassCapLocalTopY(gz: number): number {
  const absZ = Math.min(GRASS_CAP_HALF_Z, Math.abs(gz));
  const dzOpen = GRASS_CAP_HALF_Z - absZ;
  const rzIn = Math.max(0, GRASS_CAP_BEVEL_R - dzOpen);
  const edgeT = Math.min(1, rzIn / GRASS_CAP_BEVEL_R);
  const crownZ = Math.pow(Math.cos(0.5 * Math.PI * (absZ / GRASS_CAP_HALF_Z)), 1.35);
  const topCushion = 0.023 * crownZ;
  const pillowRidge = 0.017 + topCushion + 0.015 * Math.sin(Math.PI * Math.pow(edgeT, 0.85));
  const topRoll = 0.032 * Math.pow(edgeT, 2.4);
  return pillowRidge - topRoll;
}

function sampleGrassCapWorldTopY(
  topY: number,
  worldZ: number,
  zCenter: number,
  scaleZ: number
): number {
  const gz = (worldZ - zCenter) / Math.max(0.01, scaleZ);
  return topY - GRASS_CAP_TOP_OFFSET + sampleGrassCapLocalTopY(gz);
}

interface FluffyGrassSpan {
  x0: number;
  x1: number;
  topY: number;
  zCenter: number;
  scaleZ: number;
  valleyBlend: number;
  turfTint?: THREE.Color;
}

interface ContactAoSpec {
  x: number;
  y: number;
  z: number;
  rx: number;
  rz: number;
  strength: number;
  isPill: boolean;
}

function createFluffyGrassShellGeometry(reducedLayers = false): THREE.BufferGeometry {
  // 4 soft-feathered bottom-to-top dome-hugging shell layers (+0.005m .. +0.028m) on Ultra/High,
  // trimmed to 2 layers on Balanced tier for lower overdraw with identical shader program.
  const layerHeights = reducedLayers ? [0.006, 0.022] : [0.005, 0.012, 0.020, 0.028];
  const layerTs = reducedLayers ? [0.34, 1.0] : [0.22, 0.48, 0.74, 1.0];
  const segX = 2;
  const segZ = 10;
  const maxZ = 0.750; // hugs cleanly right up to the rolled grass cap shoulder

  const vertsPerLayer = (segX + 1) * (segZ + 1);
  const totalVerts = vertsPerLayer * layerHeights.length;
  const indicesPerLayer = segX * segZ * 6;
  const totalIndices = indicesPerLayer * layerHeights.length;

  const positions = new Float32Array(totalVerts * 3);
  const normals = new Float32Array(totalVerts * 3);
  const uvs = new Float32Array(totalVerts * 2);
  const shells = new Float32Array(totalVerts * 2);
  const indices = new Uint16Array(totalIndices);

  let vCursor = 0;
  let iCursor = 0;

  for (let li = 0; li < layerHeights.length; li++) {
    const h = layerHeights[li];
    const shellT = layerTs[li];
    const baseVert = li * vertsPerLayer;

    for (let iz = 0; iz <= segZ; iz++) {
      const vFrac = iz / segZ;
      const gz = (vFrac * 2 - 1) * maxZ;
      const ySurf = sampleGrassCapLocalTopY(gz);
      const eps = 0.015;
      const dyDz =
        (sampleGrassCapLocalTopY(Math.min(maxZ, gz + eps)) -
          sampleGrassCapLocalTopY(Math.max(-maxZ, gz - eps))) /
        (2 * eps);
      const nLen = Math.hypot(1, dyDz) || 1;
      const ny = 1 / nLen;
      const nz = -dyDz / nLen;
      // Gently taper height right along the front/rear rolled shoulder so grass hugs the cushion
      const edgeTaper = 1.0 - clamp((Math.abs(gz) - 0.64) / (maxZ - 0.64), 0, 1) * 0.24;

      for (let ix = 0; ix <= segX; ix++) {
        const uFrac = ix / segX;
        const gx = uFrac - 0.5;
        const p3 = vCursor * 3;
        const p2 = vCursor * 2;
        positions[p3] = gx;
        positions[p3 + 1] = ySurf + h * edgeTaper * ny;
        positions[p3 + 2] = gz + h * edgeTaper * nz * 0.35;
        normals[p3] = 0;
        normals[p3 + 1] = ny;
        normals[p3 + 2] = nz;
        uvs[p2] = uFrac;
        uvs[p2 + 1] = vFrac;
        shells[p2] = shellT;
        shells[p2 + 1] = edgeTaper;
        vCursor++;
      }
    }

    for (let iz = 0; iz < segZ; iz++) {
      for (let ix = 0; ix < segX; ix++) {
        const a = baseVert + iz * (segX + 1) + ix;
        const b = a + 1;
        const c = a + (segX + 1);
        const d = c + 1;
        // FrontSide facing +Y (counter-clockwise looking from +Y down toward XZ)
        indices[iCursor++] = a;
        indices[iCursor++] = c;
        indices[iCursor++] = b;
        indices[iCursor++] = b;
        indices[iCursor++] = c;
        indices[iCursor++] = d;
      }
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geo.setAttribute('aShell', new THREE.BufferAttribute(shells, 2));
  geo.setIndex(new THREE.BufferAttribute(indices, 1));
  geo.computeBoundingSphere();
  return geo;
}

function buildFluffyGrassShells(
  parent: THREE.Object3D,
  spans: FluffyGrassSpan[],
  level: Partial<LevelData> | null | undefined,
  grassTurfAlbedo: THREE.Texture | null,
  windUniform: { value: number },
  playerUniform: { value: THREE.Vector4 },
  playerVelUniform: { value: THREE.Vector3 },
  impulseUniform: { value: THREE.Vector4 },
  waterGapUniforms: WaterGapUniforms,
  scene: THREE.Scene | null,
  disposables: Disposable[]
): THREE.ShaderMaterial | null {
  if (spans.length === 0) return null;

  const geo = createFluffyGrassShellGeometry(scene?.userData?.qualityTier === 'balanced');

  // Pack secret stash clear zones so golden SecretStashRings shine cleanly through parted velvet turf
  const clearArr: THREE.Vector4[] = [
    new THREE.Vector4(-999, -999, 0, 0),
    new THREE.Vector4(-999, -999, 0, 0),
    new THREE.Vector4(-999, -999, 0, 0),
    new THREE.Vector4(-999, -999, 0, 0),
  ];
  let clearCount = 0;
  for (const st of level?.secret_stashes || []) {
    if (clearCount >= 4) break;
    clearArr[clearCount++].set(wx(Number(st.x ?? 0)), wy(Number(st.y ?? FLOOR_Y)), FRONT_LANE_Z, 0.34);
  }

  const initPresetKey = extractLightingPresetKey(scene?.userData?.lightingPreset);
  const initPreset = LIGHTING_PRESETS[initPresetKey] || LIGHTING_PRESETS.sunny;
  const initWonder =
    typeof scene?.userData?.getWonderMode === 'function' ? Number(scene.userData.getWonderMode()) || 0 : 0;
  const initSunDir = new THREE.Vector3(
    initPreset.sun.offset[0],
    initPreset.sun.offset[1],
    initPreset.sun.offset[2]
  ).normalize();

  const mat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    depthTest: true,
    side: THREE.FrontSide,
    uniforms: {
      uTurfMap: { value: grassTurfAlbedo },
      uHasTurfMap: { value: grassTurfAlbedo ? 1.0 : 0.0 },
      uWindTime: windUniform,
      uPlayerPos: playerUniform,
      uPlayerVel: playerVelUniform,
      uFoliageImpulse: impulseUniform,
      uWaterGapXs: waterGapUniforms.xs,
      uWaterGapCount: waterGapUniforms.count,
      uClearZones: { value: clearArr },
      uClearZoneCount: { value: clearCount },
      uSunDir: { value: initSunDir },
      uSunColor: { value: new THREE.Color(initPreset.sun.color) },
      uShadowTint: { value: new THREE.Color(initPreset.hemi.sky) },
      uWarmRim: { value: new THREE.Color(initPreset.warmRim.color) },
      uMoodWarmth: {
        value: getLightingMoodWarmth(initPresetKey),
      },
      uWonderMode: { value: initWonder },
      uValleyTint: { value: VALLEY_COOL_ALPINE.clone() },
    },
    vertexShader: /* glsl */ `
      attribute vec2 aShell;
      attribute vec3 aSpanTint;
      varying vec3 vWorldPos;
      varying vec3 vWorldNormal;
      varying vec2 vUv;
      varying vec2 vShell;
      varying vec3 vSpanTint;
      varying float vValleyBlend;

      void main() {
        vUv = uv;
        vShell = aShell;
        vSpanTint = aSpanTint;
        #ifdef USE_INSTANCING
          mat4 instModel = modelMatrix * instanceMatrix;
        #else
          mat4 instModel = modelMatrix;
        #endif
        #ifdef USE_INSTANCING_COLOR
          vValleyBlend = instanceColor.r;
        #else
          vValleyBlend = 0.0;
        #endif
        vec4 wp = instModel * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        mat3 wNormM = mat3(
          cross(instModel[1].xyz, instModel[2].xyz),
          cross(instModel[2].xyz, instModel[0].xyz),
          cross(instModel[0].xyz, instModel[1].xyz)
        );
        vWorldNormal = normalize(wNormM * normal);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform sampler2D uTurfMap;
      uniform float uHasTurfMap;
      uniform float uWindTime;
      uniform vec4 uPlayerPos;
      uniform vec3 uPlayerVel;
      uniform vec4 uFoliageImpulse;
      uniform float uWaterGapXs[16];
      uniform int uWaterGapCount;
      uniform vec4 uClearZones[4];
      uniform int uClearZoneCount;
      uniform vec3 uSunDir;
      uniform vec3 uSunColor;
      uniform vec3 uShadowTint;
      uniform vec3 uWarmRim;
      uniform float uMoodWarmth;
      uniform float uWonderMode;
      uniform vec3 uValleyTint;

      varying vec3 vWorldPos;
      varying vec3 vWorldNormal;
      varying vec2 vUv;
      varying vec2 vShell;
      varying vec3 vSpanTint;
      varying float vValleyBlend;

      float computeWetEdge(vec3 wp) {
        if (uWaterGapCount <= 0 || wp.y > 1.38 || wp.z < -0.95) return 0.0;
        float minD = 99.0;
        for (int i = 0; i < 16; i++) {
          if (i >= uWaterGapCount) break;
          minD = min(minD, abs(wp.x - uWaterGapXs[i]));
        }
        return (1.0 - smoothstep(0.36, 0.96, minD)) * (1.0 - smoothstep(0.95, 1.32, wp.y));
      }

      void main() {
        float shellT = vShell.x;
        float bendT = shellT * shellT;

        // Gentle organic meadow breeze + Mango foot-wake parting + Ground-Pound radial shockwave
        float gust = 0.78 + 0.34 * sin(uWindTime * 0.62 - vWorldPos.x * 0.32 + vWorldPos.z * 0.18);
        float wWave = (sin(uWindTime * 2.35 + vWorldPos.x * 1.55 + vWorldPos.z * 1.05)
                     + 0.42 * sin(uWindTime * 3.95 - vWorldPos.x * 2.35 + vWorldPos.z * 1.4)) * gust;
        vec2 dispXZ = vec2(wWave * 0.024, wWave * 0.010) * bendT;

        // Interactive Mango foot-wake parting + clean shoe clearance (never buries Mango's shoes!)
        float footContactAO = 1.0;
        float shoeTrim = 0.0;
        if (uPlayerPos.x > -500.0) {
          vec3 toBlade = vWorldPos - uPlayerPos.xyz;
          float vGate = 1.0 - smoothstep(0.08, 0.56, abs(toBlade.y));
          float dXZ = length(vec2(toBlade.x, toBlade.z * 1.12));
          float wakeBoost = clamp(0.75 + uPlayerPos.w * 0.35 + uPlayerVel.z * 0.42, 0.75, 1.75);
          float push = (1.0 - smoothstep(0.06, 0.76, dXZ)) * vGate * wakeBoost;
          vec2 pDir = normalize(toBlade.xz + vec2(0.0001, 0.0001));
          float velLean = clamp(uPlayerVel.x * 0.012, -0.024, 0.024);
          dispXZ += (pDir * 0.048 + vec2(velLean, 0.0)) * push * bendT;
          shoeTrim = (1.0 - smoothstep(0.11, 0.27, dXZ)) * vGate;
          footContactAO = mix(1.0, 0.76, (1.0 - smoothstep(0.06, 0.36, dXZ)) * vGate);
        }

        // Ground-Pound radial shockwave ripple across the velvet turf
        if (uFoliageImpulse.w > 0.01) {
          vec3 toImp = vWorldPos - uFoliageImpulse.xyz;
          float impDist = length(vec2(toImp.x, toImp.z * 1.1));
          float impVGate = 1.0 - smoothstep(0.22, 1.35, abs(toImp.y));
          float waveFront = (1.0 - uFoliageImpulse.w) * 2.8;
          float ringEnv = exp(-pow((impDist - waveFront) * 1.65, 2.0)) * (1.0 - smoothstep(0.0, 3.2, impDist));
          vec2 impDir = normalize(toImp.xz + vec2(0.0001, 0.0001));
          dispXZ += impDir * (ringEnv * impVGate * uFoliageImpulse.w * 0.085 * bendT);
        }

        // Trim upper blade tips cleanly inside Secret Stash golden rings so rings shine unobstructed
        float stashClear = 0.0;
        for (int i = 0; i < 4; i++) {
          if (i >= uClearZoneCount) break;
          vec3 ds = vWorldPos - uClearZones[i].xyz;
          float vG = 1.0 - smoothstep(0.10, 0.42, abs(ds.y));
          float dR = length(ds.xz);
          stashClear = max(stashClear, (1.0 - smoothstep(uClearZones[i].w * 0.55, uClearZones[i].w, dR)) * vG);
        }

        // Organic wavy front/rear rim taper so plush velvet rolls seamlessly onto the clay grass lip (zero hard seam!)
        float edgeWave = sin(vWorldPos.x * 11.5) * 0.036 + cos(vWorldPos.x * 23.0 + vWorldPos.z * 6.5) * 0.018;
        float rimDistZ = abs(vUv.y * 2.0 - 1.0) + edgeWave;
        float rimFade = 1.0 - smoothstep(0.80, 1.02, rimDistZ);
        float rimTrim = (1.0 - rimFade) * 0.52;

        float effShell = shellT + shoeTrim * 0.58 + stashClear * 0.75 + rimTrim;
        if (effShell > 1.04) discard;

        // Sample real Nano Banana grass_turf_albedo.webp in exact world-space UVs matching grass_cap_* 1:1!
        vec2 p = vWorldPos.xz - dispXZ;
        vec2 turfUv = p * 0.42;
        vec3 turfBase = vec3(0.14, 0.48, 0.04);
        float tuftHeight = 0.65;
        if (uHasTurfMap > 0.5) {
          vec3 texA = texture2D(uTurfMap, turfUv).rgb;
          vec3 texB = texture2D(uTurfMap, turfUv * 2.12 + vec2(0.37, 0.61)).rgb;
          turfBase = mix(texA, texB, 0.20) * vec3(0.92, 1.02, 0.84);
          // Derive genuine 3D velvet felt pile height from Nano Banana sunlit blade luminance vs shaded pockets
          float lumA = dot(texA, vec3(0.28, 0.62, 0.10));
          float lumB = dot(texB, vec3(0.28, 0.62, 0.10));
          float hA = smoothstep(0.18, 0.64, sqrt(max(lumA, 0.0)));
          float hB = smoothstep(0.20, 0.62, sqrt(max(lumB, 0.0)));
          tuftHeight = clamp(hA * 0.72 + hB * 0.28 + 0.14, 0.0, 1.0);
        }

        // Silky 4-layer velvet felt alpha Driven 100% by Nano Banana turf pile relief (zero stipple noise!)
        float pileSdf = tuftHeight - effShell * 0.76;
        float bladeAlpha = smoothstep(-0.15, 0.17, pileSdf) * mix(0.84, 0.56, shellT) * rimFade;
        bladeAlpha *= (1.0 - shoeTrim * 0.76 * smoothstep(0.32, 0.88, shellT)) * (1.0 - stashClear * 0.92);
        if (bladeAlpha < 0.015) discard;

        // World-space meadow sunlit/emerald patch harmony matching applyGrassClayVariation
        vec2 gp = vWorldPos.xz;
        float gBroad = sin(gp.x * 1.15 + sin(gp.y * 1.65) * 1.35) * 0.55 + cos(gp.x * 0.62 - gp.y * 0.95 + 0.8) * 0.45;
        float gFine = sin(gp.x * 2.4 - gp.y * 2.1 + 1.4) * 0.6 + sin(gp.y * 3.8 + gp.x * 1.5) * 0.4;
        float gn = clamp((gBroad * 0.74 + gFine * 0.26) * 0.5 + 0.5, 0.0, 1.0);

        // Plush root-to-tip velvet lift directly on the real NB grass turf albedo
        vec3 depthTint = mix(vec3(0.76, 0.84, 0.74), vec3(1.16, 1.18, 0.92), smoothstep(0.20, 1.0, shellT));
        vec3 bladeAlbedo = turfBase * depthTint;

        // Mood warmth: Act 1 emerald -> Act 4 golden amber sunlit felt tips
        vec3 goldenAmber = mix(vec3(1.0), vec3(1.28, 1.07, 0.66), uMoodWarmth * (0.30 + 0.56 * shellT));
        bladeAlbedo *= goldenAmber;

        // Act 3 Whimsy Mode: richer moonlit twilight emerald with bioluminescent violet-teal velvet aura
        vec3 whimsyFelt = bladeAlbedo * vec3(0.36, 0.78, 1.12) + vec3(0.014, 0.044, 0.070) * (0.50 + 0.50 * shellT);
        bladeAlbedo = mix(bladeAlbedo, whimsyFelt, uWonderMode * 0.88);

        vec3 warmSunPatch = mix(vec3(1.07, 1.04, 0.84), vec3(0.88, 1.06, 1.08), uWonderMode * 0.75);
        vec3 lushEmeraldDip = mix(vec3(0.88, 0.97, 0.90), vec3(0.74, 0.88, 0.98), uWonderMode * 0.75);
        bladeAlbedo *= mix(lushEmeraldDip, warmSunPatch, smoothstep(0.14, 0.86, gn));

        // Wet waterfall-edge darkening + phase turf tint harmonization
        float wetEdge = computeWetEdge(vWorldPos);
        bladeAlbedo *= mix(1.0, 0.84, wetEdge);
        bladeAlbedo *= vSpanTint;

        // Stylized Pixar sunlit wrap + gentle backlit tip translucency + silky velvet Fresnel sheen
        vec3 N = normalize(vWorldNormal);
        vec3 L = normalize(uSunDir);
        vec3 V = normalize(cameraPosition - vWorldPos);
        float ndotl = clamp((dot(N, L) + 0.38) / 1.38, 0.0, 1.0);
        float fresnel = pow(max(0.0, 1.0 - max(dot(N, V), 0.0)), 2.5);
        float backlit = smoothstep(-0.35, 0.85, dot(-V, L) * 0.5 + 0.5);

        float shellAO = mix(0.84, 1.06, smoothstep(0.18, 0.96, shellT)) * footContactAO;

        vec3 sunKey = uSunColor * (0.78 + 0.28 * ndotl);
        vec3 skyFill = uShadowTint * (0.24 + 0.10 * (1.0 - ndotl));
        vec3 col = bladeAlbedo * (sunKey + skyFill) * shellAO;

        // Soft sunlit backlit tip sheen (warm golden-lime in Act 1, golden-amber in Act 4, bioluminescent violet-teal in Act 3 Whimsy!)
        vec3 tipTransDay = mix(vec3(0.38, 0.72, 0.12), uWarmRim * vec3(1.08, 0.88, 0.38), 0.34 + 0.54 * uMoodWarmth);
        float auroraWave = 0.5 + 0.5 * sin(vWorldPos.x * 0.65 + uWindTime * 1.15);
        vec3 tipTransWhimsy = mix(vec3(0.10, 0.68, 0.60), vec3(0.52, 0.28, 0.90), auroraWave * 0.62);
        vec3 tipTransCol = mix(tipTransDay, tipTransWhimsy, uWonderMode * 0.90);
        float tipMask = smoothstep(0.44, 1.0, shellT);
        col += tipTransCol * (tipMask * (0.052 + 0.088 * fresnel + 0.042 * backlit) * footContactAO);

        // Subtle alpine valley atmosphere blend for Tier A rear grassy shelf
        if (vValleyBlend > 0.001) {
          col = mix(col, col * uValleyTint, vValleyBlend);
        }

        gl_FragColor = vec4(col, bladeAlpha);
      }
    `,
  });
  mat.customProgramCacheKey = () => 'fluffy-grass-shells-v2';

  const bucketMap = new Map<number, FluffyGrassSpan[]>();
  for (let i = 0; i < spans.length; i++) {
    const sp = spans[i];
    const cx = (sp.x0 + sp.x1) * 0.5;
    const bin = Math.floor(cx / 18.0);
    let list = bucketMap.get(bin);
    if (!list) {
      list = [];
      bucketMap.set(bin, list);
    }
    list.push(sp);
  }
  const buckets = [...bucketMap.values()];
  const tmpTint = new THREE.Color();
  for (let bi = 0; bi < buckets.length; bi++) {
    const list = buckets[bi];
    const chunkGeo = buckets.length === 1 ? geo : geo.clone();
    const spanTintArr = new Float32Array(list.length * 3);
    const inst = new THREE.InstancedMesh(chunkGeo, mat, list.length);
    inst.name = buckets.length > 1 ? `FluffyGrassShells_${bi}` : 'FluffyGrassShells';
    inst.castShadow = false;
    inst.receiveShadow = false;
    inst.frustumCulled = true;
    inst.renderOrder = 1;
    inst.userData = { excludeFromAO: true, isFluffyGrassShells: true };

    for (let i = 0; i < list.length; i++) {
      const sp = list[i];
      const spanW = Math.max(0.08, sp.x1 - sp.x0);
      const cx = (sp.x0 + sp.x1) * 0.5;
      composeMatrixInto(
        _tmpMat,
        cx,
        sp.topY - GRASS_CAP_TOP_OFFSET,
        sp.zCenter,
        0,
        0,
        0,
        spanW,
        1,
        sp.scaleZ
      );
      inst.setMatrixAt(i, _tmpMat);
      tmpTint.setRGB(sp.valleyBlend, 0, 0);
      inst.setColorAt(i, tmpTint);
      const tint = sp.turfTint ?? _whiteColor;
      spanTintArr[i * 3] = tint.r;
      spanTintArr[i * 3 + 1] = tint.g;
      spanTintArr[i * 3 + 2] = tint.b;
    }
    chunkGeo.setAttribute('aSpanTint', new THREE.InstancedBufferAttribute(spanTintArr, 3));
    inst.instanceMatrix.needsUpdate = true;
    if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
    inst.computeBoundingSphere();

    parent.add(inst);
    disposables.push(chunkGeo, inst);
  }
  if (buckets.length > 1) disposables.push(geo);
  disposables.push(mat);
  return mat;
}

function buildGroundContactAO(
  parent: THREE.Object3D,
  specs: ContactAoSpec[],
  scene: THREE.Scene | null,
  disposables: Disposable[]
): THREE.ShaderMaterial | null {
  if (specs.length === 0) return null;

  const geo = new THREE.PlaneGeometry(1, 1);
  geo.rotateX(-Math.PI * 0.5);

  const initWonder =
    typeof scene?.userData?.getWonderMode === 'function' ? Number(scene.userData.getWonderMode()) || 0 : 0;

  const mat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    depthTest: true,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
    side: THREE.FrontSide,
    uniforms: {
      uWonderMode: { value: initWonder },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      varying vec3 vAoParams;
      void main() {
        vUv = uv;
        #ifdef USE_INSTANCING
          mat4 instModel = modelMatrix * instanceMatrix;
        #else
          mat4 instModel = modelMatrix;
        #endif
        #ifdef USE_INSTANCING_COLOR
          vAoParams = instanceColor;
        #else
          vAoParams = vec3(0.36, 0.0, 0.0);
        #endif
        gl_Position = projectionMatrix * viewMatrix * instModel * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uWonderMode;
      varying vec2 vUv;
      varying vec3 vAoParams;

      void main() {
        vec2 p = vUv * 2.0 - 1.0;
        float strength = vAoParams.r;
        float isPill = vAoParams.g;

        // Smooth circular radial AO for props vs rounded-rectangle seam AO for terrace/pillar brick bases
        float dCircle = length(p);
        vec2 q = max(abs(p) - vec2(0.56, 0.44), 0.0);
        float dPill = length(q) / 0.44;
        float d = mix(dCircle, dPill, step(0.5, isPill));

        float falloff = 1.0 - smoothstep(0.06, 1.0, d);
        float alpha = falloff * falloff * strength * 0.82;
        if (alpha < 0.004) discard;

        // Warm deep earth-olive shadow in daylight, cool deep twilight indigo-teal in Whimsy Mode
        vec3 aoCol = mix(vec3(0.026, 0.048, 0.012), vec3(0.012, 0.036, 0.066), uWonderMode * 0.75);
        gl_FragColor = vec4(aoCol, alpha);
      }
    `,
  });
  mat.customProgramCacheKey = () => 'ground-contact-ao-v1';

  const bucketMap = new Map<number, ContactAoSpec[]>();
  for (let i = 0; i < specs.length; i++) {
    const sp = specs[i];
    const bin = Math.floor(sp.x / 18.0);
    let list = bucketMap.get(bin);
    if (!list) {
      list = [];
      bucketMap.set(bin, list);
    }
    list.push(sp);
  }
  const buckets = [...bucketMap.values()];
  const tmpParam = new THREE.Color();
  for (let bi = 0; bi < buckets.length; bi++) {
    const list = buckets[bi];
    const inst = new THREE.InstancedMesh(geo, mat, list.length);
    inst.name = buckets.length > 1 ? `GroundContactAO_${bi}` : 'GroundContactAO';
    inst.castShadow = false;
    inst.receiveShadow = false;
    inst.frustumCulled = true;
    inst.renderOrder = 2;
    inst.userData = { excludeFromAO: true };

    for (let i = 0; i < list.length; i++) {
      const sp = list[i];
      // Seat gently atop the velvet canopy (+0.021 above base offset -> surfaceY + 0.033) while solid props depth-occlude the center!
      composeMatrixInto(_tmpMat, sp.x, sp.y + 0.021, sp.z, 0, 0, 0, sp.rx * 2, 1, sp.rz * 2);
      inst.setMatrixAt(i, _tmpMat);
      tmpParam.setRGB(sp.strength, sp.isPill ? 1.0 : 0.0, 0.0);
      inst.setColorAt(i, tmpParam);
    }
    inst.instanceMatrix.needsUpdate = true;
    if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
    inst.computeBoundingSphere();

    parent.add(inst);
    disposables.push(inst);
  }
  disposables.push(geo, mat);
  return mat;
}

function buildWetRiverStoneFoundation(
  subterraneanParent: THREE.Object3D,
  disposables: Disposable[],
  phaseProfile: PhaseVisualProfile | null = null,
  worldW3d = 66.67,
  mistMaterials: THREE.ShaderMaterial[] | null = null
): void {
  // Portrait-only lower gorge mist & calm river-reflection apron below Y = -2.40m (replaces 42% cobblestone!)
  const gorgeSpanW = worldW3d + 28.0;
  const gorgeCenterX = worldW3d * 0.5;
  const biomeId = phaseProfile?.biomeId;
  const subPalette =
    biomeId === 'obsidian_keep'
      ? { basin: '#121428', shadow: '#0C0E1E', rim: '#282C4C', near: '#241B38', far: '#121024', nearOp: 0.36, farOp: 0.56 }
      : biomeId === 'magma_basalt'
        ? { basin: '#2A1412', shadow: '#1A0A0A', rim: '#8C3818', near: '#9C3B16', far: '#481810', nearOp: 0.44, farOp: 0.58 }
        : biomeId === 'frostbite_glacier'
          ? { basin: '#1C567A', shadow: '#286894', rim: '#A8E8FF', near: '#B0E6FA', far: '#6EAED2', nearOp: 0.46, farOp: 0.58 }
          : biomeId === 'starlight_whimsy'
            ? { basin: '#161238', shadow: '#100C2C', rim: '#6652A8', near: '#44327E', far: '#1C1646', nearOp: 0.44, farOp: 0.60 }
            : biomeId === 'cloudspire_skyway'
              ? { basin: '#C4DCF4', shadow: '#9ABCE0', rim: '#FFFFFF', near: '#EAF5FF', far: '#D2E8FF', nearOp: 0.52, farOp: 0.64 }
              : {
                  basin: phaseProfile?.phaseCode === '1-4' ? '#2A335C' : '#3E7E98',
                  shadow: phaseProfile?.mistFar ?? '#709EC4',
                  rim: phaseProfile?.mistNear ?? '#BCE8FA',
                  near: phaseProfile?.mistNear ?? '#C8ECFF',
                  far: phaseProfile?.mistFar ?? '#A8DAF8',
                  nearOp: 0.52,
                  farOp: 0.64,
                };
  const gorgeBasinGeo = new THREE.PlaneGeometry(gorgeSpanW, 8.2);
  ensureWhiteVertexColors(gorgeBasinGeo);
  const gorgeBasinMat = createBackdropClayMaterial({
    mode: 'mountain',
    color: subPalette.basin,
    map: null,
    normalMap: null,
    wrap: 0.45,
    shadowTint: subPalette.shadow,
    shadowTintStrength: 0.35,
    rimColor: subPalette.rim,
    rimStrength: 0.14,
    envFill: 0.35,
  });
  const gorgeBasinInst = new THREE.InstancedMesh(gorgeBasinGeo, gorgeBasinMat, 1);
  gorgeBasinInst.name = 'PortraitGorgeWaterApron';
  gorgeBasinInst.userData = { excludeFromAO: true };
  composeMatrixInto(_tmpMat, gorgeCenterX, -6.35, -0.35, 0, 0, 0, 1, 1, 1);
  gorgeBasinInst.setMatrixAt(0, _tmpMat);
  gorgeBasinInst.setColorAt(0, _whiteColor);
  gorgeBasinInst.instanceMatrix.needsUpdate = true;
  if (gorgeBasinInst.instanceColor) gorgeBasinInst.instanceColor.needsUpdate = true;
  gorgeBasinInst.computeBoundingSphere();
  subterraneanParent.add(gorgeBasinInst);
  disposables.push(gorgeBasinGeo, gorgeBasinMat, gorgeBasinInst);

  const upperGorgeMist = createValleyMistPlane({
    width: gorgeSpanW,
    height: 3.4,
    centerX: gorgeCenterX,
    centerY: -2.65,
    z: 0.55,
    colorHex: subPalette.near,
    opacity: subPalette.nearOp,
    driftSpeed: 0.11,
    tier: 'near',
  });
  const deepGorgeMist = createValleyMistPlane({
    width: gorgeSpanW,
    height: 5.2,
    centerX: gorgeCenterX,
    centerY: -4.85,
    z: 0.15,
    colorHex: subPalette.far,
    opacity: subPalette.farOp,
    driftSpeed: 0.08,
    tier: 'far',
  });
  subterraneanParent.add(upperGorgeMist.mesh, deepGorgeMist.mesh);
  disposables.push(upperGorgeMist.geo, upperGorgeMist.mat, deepGorgeMist.geo, deepGorgeMist.mat);
  if (mistMaterials) {
    mistMaterials.push(upperGorgeMist.mat, deepGorgeMist.mat);
  }
}

// ---- Nano Banana MeadowFloraCards (+1 draw call) & WaterfallPlungeFoam (+1 draw call) ----

interface FloraCardSpec {
  x: number;
  y: number;
  z: number;
  yaw: number;
  tiltX: number;
  sx: number;
  sy: number;
  quadrant: 0 | 1 | 2; // 0 = TL clover, 1 = TR white daisies, 2 = BL yellow buttercups+tuft
  phase: number;
  flipX: number;
  floraTint?: THREE.Color;
}

function buildMeadowFloraCards(
  parent: THREE.Object3D,
  atlasTex: THREE.Texture | null,
  level: Partial<LevelData> | null | undefined,
  floorSpans: SpanInterval[],
  floorTopY: number,
  floorExclusions: PropExclusionInterval[],
  platformExclusions: PropExclusionInterval[][],
  windUniform: { value: number },
  playerUniform: { value: THREE.Vector4 },
  playerVelUniform: { value: THREE.Vector3 },
  impulseUniform: { value: THREE.Vector4 },
  scene: THREE.Scene | null,
  disposables: Disposable[],
  phaseProfile: PhaseVisualProfile | null = null,
  worldW3d = 66.67
): THREE.ShaderMaterial | null {
  if (!atlasTex) return null;

  // Build strict clearances for Mango spawn, platforms, spiders, bouncepads, Whimsy buds, secret stashes, checkpoints & landmarks
  // (floating mid-air coins are intentionally NOT excluded so clover/daisies can bloom naturally beneath coin arcs like vision_act1_sunlit!)
  const extraFloorEx: PropExclusionInterval[] = [
    { x0: wx(54) - 0.36, x1: wx(54) + 0.36 }, // Act 1 signpost
  ];
  const spawn = effectiveSpawn(level as LevelData);
  extraFloorEx.push({ x0: wx(spawn.x) - 0.42, x1: wx(spawn.x) + 0.42 });
  for (const p of level?.platforms || []) {
    const px0 = wx(Number(p.x ?? 0));
    const pw = Math.max(1, Math.round(Number(p.tile_width ?? 1)));
    extraFloorEx.push({ x0: px0 - 0.22, x1: px0 + pw + 0.22 });
  }
  for (const bp of [
    ...(level?.bouncepads_small || []),
    ...(level?.bouncepads_medium || []),
    ...(level?.bouncepads_high || []),
  ]) {
    const cx = wx(Number(bp.x ?? 0) + 24);
    extraFloorEx.push({ x0: cx - 0.46, x1: cx + 0.46 });
  }
  for (const bud of level?.wonder_buds || []) {
    const cx = wx(Number(bud.x ?? 0) + 11);
    extraFloorEx.push({ x0: cx - 0.36, x1: cx + 0.36 });
  }
  for (const cp of level?.checkpoints || []) {
    if (Number(cp.y ?? FLOOR_Y) >= FLOOR_Y - 12) {
      const cx = wx(Number(cp.x ?? 0));
      extraFloorEx.push({ x0: cx - 0.44, x1: cx + 0.44 });
    }
  }
  if (level?.wonder_flower && Number(level.wonder_flower.y ?? 0) >= FLOOR_Y - 56) {
    const cx = wx(Number(level.wonder_flower.x ?? 0) + 13);
    extraFloorEx.push({ x0: cx - 0.48, x1: cx + 0.48 });
  }
  for (const st of level?.secret_stashes || []) {
    const cx = wx(Number(st.x ?? 0));
    extraFloorEx.push({ x0: cx - 0.50, x1: cx + 0.50 });
  }
  for (const sp of [...(level?.spiders || []), ...(level?.jumping_spiders || [])]) {
    const cx = wx(Number(sp.x ?? 0) + 16);
    extraFloorEx.push({ x0: cx - 0.48, x1: cx + 0.48 });
  }
  // Keep floor-seated spike rows clear of wildflower cards (FLOOR_Y = 252; 16px-tall rows sit at y = 236).
  for (const sr of level?.spike_rows || []) {
    if (Number(sr.y ?? FLOOR_Y) >= FLOOR_Y - 20) {
      const sx0 = wx(Number(sr.x ?? 0));
      const sx1 = sx0 + Math.max(1, Number(sr.tile_count ?? 1));
      extraFloorEx.push({ x0: sx0 - 0.22, x1: sx1 + 0.22 });
    }
  }
  // Keep floor-seated circular saw patrol rails clear of wildflower cards.
  for (const saw of level?.circular_saws || []) {
    if (!saw) continue;
    if (Number(saw.y ?? FLOOR_Y) >= FLOOR_Y - 40) {
      const sx0 = wx(Math.min(Number(saw.patrol_x0 ?? saw.x ?? 0), Number(saw.patrol_x1 ?? saw.x ?? 0)));
      const sx1 = wx(Math.max(Number(saw.patrol_x0 ?? saw.x ?? 0), Number(saw.patrol_x1 ?? saw.x ?? 0)));
      extraFloorEx.push({ x0: sx0 - 0.28, x1: sx1 + 0.28 });
    }
  }
  void floorExclusions;

  const isBlocked = (exList: PropExclusionInterval[], x: number, pad = 0.16): boolean => {
    for (let i = 0; i < exList.length; i++) {
      if (x + pad >= exList[i].x0 && x - pad <= exList[i].x1) return true;
    }
    return false;
  };

  const specs: FloraCardSpec[] = [];
  const pushCard = (
    x: number,
    surfTopY: number,
    z: number,
    zCenter: number,
    scaleZ: number,
    seed: number,
    idx: number,
    quadrant: 0 | 1 | 2,
    sizeMult = 1.0
  ) => {
    const y = sampleGrassCapWorldTopY(surfTopY, z, zCenter, scaleZ) - 0.008;
    // Quadrant sprites occupy ~66% of each atlas cell -> 0.40..0.48m cards yield ~0.26..0.32m storybook wildflowers!
    const baseW = quadrant === 0 ? 0.40 : quadrant === 1 ? 0.46 : 0.45;
    const baseH = quadrant === 0 ? 0.38 : quadrant === 1 ? 0.44 : 0.43;
    const jitter = 0.86 + hashUnit(seed, idx, 71) * 0.28;
    const yaw = (hashUnit(seed, idx, 73) - 0.5) * 0.36;
    const tiltX = -0.20 + (hashUnit(seed, idx, 79) - 0.5) * 0.06; // faces elevated camera cleanly
    const phase = hashUnit(seed, idx, 83) * Math.PI * 2;
    const flipX = hashUnit(seed, idx, 89) > 0.5 ? 1.0 : -1.0;
    const floraTint = phaseProfile
      ? _whiteColor.clone().lerp(sampleActColorAtX(phaseProfile, 'foliage', x, worldW3d), 0.48)
      : undefined;
    specs.push({
      x,
      y,
      z,
      yaw,
      tiltX,
      sx: baseW * jitter * sizeMult,
      sy: baseH * jitter * sizeMult,
      quadrant,
      phase,
      flipX,
      floraTint,
    });
  };

  // 1. Walkable foreground floor spans (strictly inset 0.32m from every waterfall edge!)
  for (let si = 0; si < floorSpans.length; si++) {
    const sp = floorSpans[si];
    const x0 = clamp(wx(sp.a), -2.8, wx(worldWidthPx(level as LevelData)) + 2.2) + 0.32;
    const x1 = clamp(wx(sp.b), -2.8, wx(worldWidthPx(level as LevelData)) + 2.2) - 0.32;
    const usableW = x1 - x0;
    if (usableW < 0.28) continue;

    const seed = 4100 + si * 73;
    const slots = Math.max(1, Math.floor(usableW / 0.46));
    for (let s = 0; s < slots; s++) {
      if (hashUnit(seed, s, 11) < 0.10) continue;
      const fx = clamp(
        x0 + ((s + 0.5) * usableW) / slots + (hashUnit(seed, s, 13) - 0.5) * 0.30,
        x0,
        x1
      );
      if (isBlocked(extraFloorEx, fx, 0.12)) continue;
      const hKind = hashUnit(seed, s, 17);
      const quad: 0 | 1 | 2 = hKind < 0.34 ? 0 : hKind < 0.68 ? 1 : 2;
      // Scatter tastefully across rear meadow grass (-0.42..-0.04) + delicate front walkable rim (+0.48..+0.68)
      const isFrontLip = hashUnit(seed, s, 19) > 0.52;
      const fz = isFrontLip
        ? FLOOR_Z_CENTER + 0.44 + hashUnit(seed, s, 23) * 0.20
        : FLOOR_Z_CENTER - 0.08 - hashUnit(seed, s, 23) * 0.34;
      pushCard(fx, floorTopY, fz, FLOOR_Z_CENTER, FLOOR_SCALE_Z, seed, s, quad, isFrontLip ? 0.90 : 1.02);
    }
  }

  // 2. Elevated solid terraces & wide platforms (clear of spiders, checkpoints, bridges, overhangs!)
  const platforms = level?.platforms || [];
  for (let pi = 0; pi < platforms.length; pi++) {
    const p = platforms[pi];
    if (!p || p.material === 'cloud') continue;
    const tw = Math.max(1, Math.round(Number(p.tile_width ?? 1)));
    const th = Math.max(1, Math.round(Number(p.tile_height ?? 2)));
    const px0 = wx(Number(p.x ?? 0)) + 0.22;
    const px1 = wx(Number(p.x ?? 0) + tw * TILE_SIZE) - 0.22;
    const usableW = px1 - px0;
    if (usableW < 0.22) continue;

    const pTopY = wy(platformTopY(th));
    const pEx: PropExclusionInterval[] = [...(platformExclusions[pi] || [])];
    // Exclude spider initial X on this terrace so spiders never spawn on top of flowers
    for (const sp of level?.spiders || []) {
      const sx = wx(Number(sp.x ?? 0) + 16);
      if (sx >= px0 - 0.4 && sx <= px1 + 0.4) {
        pEx.push({ x0: sx - 0.32, x1: sx + 0.32 });
      }
    }

    const seed = 4700 + pi * 59;
    const slots = Math.max(1, Math.floor(usableW / 0.44));
    for (let s = 0; s < slots; s++) {
      if (hashUnit(seed, s, 11) < 0.10) continue;
      const fx = clamp(
        px0 + ((s + 0.5) * usableW) / slots + (hashUnit(seed, s, 13) - 0.5) * 0.24,
        px0,
        px1
      );
      if (isBlocked(pEx, fx, 0.10)) continue;
      const hKind = hashUnit(seed, s, 17);
      const quad: 0 | 1 | 2 = hKind < 0.32 ? 0 : hKind < 0.68 ? 1 : 2;
      // Sit along rear grass crest or front grass lip, matching terrace vs recessed pillar Z extents!
      const isTerrace = isTerracePlatform(p);
      const pZCenter = isTerrace ? PLATFORM_Z_CENTER : PILLAR_RENDER_Z_CENTER;
      const pScaleZ = isTerrace ? PLATFORM_SCALE_Z : PILLAR_RENDER_SCALE_Z;
      const isFront = hashUnit(seed, s, 21) > 0.50;
      const fz = isTerrace
        ? isFront
          ? pZCenter + 0.46 + hashUnit(seed, s, 23) * 0.14
          : pZCenter - 0.14 - hashUnit(seed, s, 23) * 0.26
        : pZCenter + (isFront ? 0.14 : -0.18) + (hashUnit(seed, s, 23) - 0.5) * 0.12;
      pushCard(fx, pTopY, fz, pZCenter, pScaleZ, seed, s, quad, isFront ? 0.88 : 0.98);
    }
  }

  if (specs.length === 0) return null;

  const geo = new THREE.PlaneGeometry(1, 1, 1, 1);
  // Shift quad up +0.44 so bottom stems (which start ~10% up in each atlas cell) root snugly into velvet turf!
  geo.translate(0, 0.44, 0);

  const initPresetKey = extractLightingPresetKey(scene?.userData?.lightingPreset);
  const initPreset = LIGHTING_PRESETS[initPresetKey] || LIGHTING_PRESETS.sunny;
  const initWonder =
    typeof scene?.userData?.getWonderMode === 'function' ? Number(scene.userData.getWonderMode()) || 0 : 0;

  const mat = new THREE.ShaderMaterial({
    transparent: false,
    depthWrite: true,
    depthTest: true,
    side: THREE.DoubleSide,
    forceSinglePass: true,
    uniforms: {
      uAtlas: { value: atlasTex },
      uWindTime: windUniform,
      uPlayerPos: playerUniform,
      uPlayerVel: playerVelUniform,
      uFoliageImpulse: impulseUniform,
      uSunColor: { value: new THREE.Color(initPreset.sun.color) },
      uShadowTint: { value: new THREE.Color(initPreset.hemi.sky) },
      uWarmRim: { value: new THREE.Color(initPreset.warmRim.color) },
      uMoodWarmth: {
        value: getLightingMoodWarmth(initPresetKey),
      },
      uWonderMode: { value: initWonder },
    },
    vertexShader: /* glsl */ `
      attribute vec4 aFloraSpec;
      attribute vec3 aFloraTint;
      uniform float uWindTime;
      uniform vec4 uPlayerPos;
      uniform vec3 uPlayerVel;
      uniform vec4 uFoliageImpulse;

      varying vec2 vLocalUv;
      varying vec2 vAtlasUv;
      varying float vPhase;
      varying vec3 vFloraTint;

      void main() {
        vLocalUv = uv;
        vPhase = aFloraSpec.z;
        vFloraTint = aFloraTint;
        float flipU = aFloraSpec.w < 0.0 ? (1.0 - uv.x) : uv.x;
        // Inset 0.008 inside each 0.5x0.5 atlas quadrant so linear mipmaps never bleed neighbors!
        const float pad = 0.008;
        vAtlasUv = aFloraSpec.xy + vec2(pad) + vec2(flipU, uv.y) * (0.5 - 2.0 * pad);

        #ifdef USE_INSTANCING
          mat4 instModel = modelMatrix * instanceMatrix;
        #else
          mat4 instModel = modelMatrix;
        #endif

        vec3 pos = position;
        vec4 wp0 = instModel * vec4(pos, 1.0);
        float bend = uv.y * uv.y;

        // Gentle meadow breeze sway
        float gust = 0.80 + 0.30 * sin(uWindTime * 0.65 - wp0.x * 0.30);
        float wave = sin(uWindTime * 2.25 + wp0.x * 1.6 + aFloraSpec.z) * gust;
        wp0.x += wave * 0.028 * bend;
        wp0.z += wave * 0.010 * bend;

        // Interactive Mango foot-wake & Ground-Pound radial rustle
        if (uPlayerPos.x > -500.0) {
          vec3 toCard = wp0.xyz - uPlayerPos.xyz;
          float dXZ = length(vec2(toCard.x, toCard.z * 1.15));
          float vG = 1.0 - smoothstep(0.18, 0.92, abs(toCard.y));
          float push = (1.0 - smoothstep(0.08, 0.95, dXZ)) * vG;
          vec2 pDir = normalize(toCard.xz + vec2(0.0001, 0.0001));
          wp0.x += (pDir.x * 0.14 + clamp(uPlayerVel.x * 0.03, -0.06, 0.06)) * push * bend;
          wp0.z += pDir.y * 0.10 * push * bend;
          wp0.y -= 0.035 * push * bend;
        }
        if (uFoliageImpulse.w > 0.01) {
          vec3 toImp = wp0.xyz - uFoliageImpulse.xyz;
          float impD = length(vec2(toImp.x, toImp.z * 1.1));
          float impVG = 1.0 - smoothstep(0.25, 1.35, abs(toImp.y));
          float wf = (1.0 - uFoliageImpulse.w) * 2.8;
          float ring = exp(-pow((impD - wf) * 1.6, 2.0)) * (1.0 - smoothstep(0.0, 3.2, impD));
          vec2 impDir = normalize(toImp.xz + vec2(0.0001, 0.0001));
          wp0.xz += impDir * (ring * impVG * uFoliageImpulse.w * 0.18 * bend);
        }

        gl_Position = projectionMatrix * viewMatrix * wp0;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform sampler2D uAtlas;
      uniform vec3 uSunColor;
      uniform vec3 uShadowTint;
      uniform vec3 uWarmRim;
      uniform float uMoodWarmth;
      uniform float uWonderMode;

      varying vec2 vLocalUv;
      varying vec2 vAtlasUv;
      varying float vPhase;
      varying vec3 vFloraTint;

      void main() {
        vec4 tex = texture2D(uAtlas, vAtlasUv);
        if (tex.a < 0.45) discard;
        // Soft base grass contact AO + sunlit top crown lift
        float vertLight = mix(0.74, 1.08, smoothstep(0.06, 0.66, vLocalUv.y));
        vec3 envLight = uSunColor * 0.86 + uShadowTint * 0.26;
        vec3 col = tex.rgb * envLight * vertLight * vFloraTint;

        // Act 4 Golden Hour warm amber rim kiss
        col *= mix(vec3(1.0), vec3(1.16, 1.02, 0.78), uMoodWarmth * (0.25 + 0.55 * vLocalUv.y));

        // Act 3 Whimsy Mode: moonlit cool shadow + soft bioluminescent glow on bright blossoms
        float luma = dot(tex.rgb, vec3(0.299, 0.587, 0.114));
        float blossomMask = smoothstep(0.32, 0.72, luma) * smoothstep(0.24, 0.78, vLocalUv.y);
        vec3 whimsyCol = col * vec3(0.54, 0.84, 1.16)
                       + mix(vec3(0.14, 0.58, 0.64), vec3(0.44, 0.28, 0.78), 0.5 + 0.5 * sin(vPhase)) * blossomMask * 0.36;
        col = mix(col, whimsyCol, uWonderMode * 0.82);

        // Subtle sunlit top-petal rim highlight
        col += uWarmRim * (0.045 * smoothstep(0.55, 0.96, vLocalUv.y) * (1.0 - uWonderMode * 0.6));

        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
  mat.customProgramCacheKey = () => 'meadow-flora-cards-v1';

  const bucketMap = new Map<number, FloraCardSpec[]>();
  for (let i = 0; i < specs.length; i++) {
    const s = specs[i];
    const bin = Math.floor(s.x / 18.0);
    let list = bucketMap.get(bin);
    if (!list) {
      list = [];
      bucketMap.set(bin, list);
    }
    list.push(s);
  }
  const buckets = [...bucketMap.values()];
  for (let bi = 0; bi < buckets.length; bi++) {
    const list = buckets[bi];
    const chunkGeo = buckets.length === 1 ? geo : geo.clone();
    const floraAttr = new Float32Array(list.length * 4);
    const tintAttr = new Float32Array(list.length * 3);
    const inst = new THREE.InstancedMesh(chunkGeo, mat, list.length);
    inst.name = buckets.length > 1 ? `MeadowFloraCards_${bi}` : 'MeadowFloraCards';
    inst.castShadow = false;
    inst.receiveShadow = false;
    inst.frustumCulled = true;
    inst.renderOrder = 2;
    inst.userData = { excludeFromAO: true };

    for (let i = 0; i < list.length; i++) {
      const s = list[i];
      // Three.js flipY=true: TL (clover) -> u[0..0.5], v[0.5..1.0]; TR (daisies) -> u[0.5..1], v[0.5..1]; BL (buttercups) -> u[0..0.5], v[0..0.5]
      const offX = s.quadrant === 1 ? 0.5 : 0.0;
      const offY = s.quadrant === 2 ? 0.0 : 0.5;
      floraAttr[i * 4] = offX;
      floraAttr[i * 4 + 1] = offY;
      floraAttr[i * 4 + 2] = s.phase;
      floraAttr[i * 4 + 3] = s.flipX;
      const fc = s.floraTint ?? _whiteColor;
      tintAttr[i * 3] = fc.r;
      tintAttr[i * 3 + 1] = fc.g;
      tintAttr[i * 3 + 2] = fc.b;
      composeMatrixInto(_tmpMat, s.x, s.y, s.z, s.tiltX, s.yaw, 0, s.sx, s.sy, 1);
      inst.setMatrixAt(i, _tmpMat);
    }
    chunkGeo.setAttribute('aFloraSpec', new THREE.InstancedBufferAttribute(floraAttr, 4));
    chunkGeo.setAttribute('aFloraTint', new THREE.InstancedBufferAttribute(tintAttr, 3));
    inst.instanceMatrix.needsUpdate = true;
    inst.computeBoundingSphere();

    parent.add(inst);
    disposables.push(chunkGeo, inst);
  }
  if (buckets.length > 1) disposables.push(geo);
  disposables.push(mat);
  return mat;
}

function buildWaterfallPlungeFoam(
  parent: THREE.Object3D,
  atlasTex: THREE.Texture | null,
  waterGapAnchors: WaterGapAnchor[],
  scene: THREE.Scene | null,
  mistMaterials: THREE.ShaderMaterial[],
  disposables: Disposable[]
): THREE.ShaderMaterial | null {
  if (!atlasTex || waterGapAnchors.length === 0) return null;

  interface FoamPuff {
    x: number;
    y: number;
    z: number;
    sx: number;
    sy: number;
    phase: number;
    speed: number;
    pulseAmp: number;
    flipX: number;
  }

  const puffs: FoamPuff[] = [];
  for (let gi = 0; gi < waterGapAnchors.length; gi++) {
    const g = waterGapAnchors[gi];
    const halfW = g.width * 0.5;
    // Primary foreground waterfall plunge mist clouds visibly foaming right above the bottom edge of desktop 16:9 (Act 1 North Star!)
    const primaryOffsets: Array<[number, number, number, number, number]> = [
      [-0.78, -0.22, 1.02, 0.80, 0.62],
      [-0.28, -0.12, 1.08, 0.96, 0.72],
      [0.20, -0.16, 1.10, 0.98, 0.74],
      [0.74, -0.22, 1.03, 0.80, 0.62],
      [0.0, -0.02, 1.00, 0.84, 0.62],
    ];
    for (let pi = 0; pi < primaryOffsets.length; pi++) {
      const [ox, py, pz, sx, sy] = primaryOffsets[pi];
      const seed = 5300 + gi * 37 + pi * 11;
      puffs.push({
        x: g.x + ox * halfW,
        y: py + (hashUnit(seed, pi, 3) - 0.5) * 0.05,
        z: pz + (hashUnit(seed, pi, 5) - 0.5) * 0.04,
        sx: sx * (0.94 + hashUnit(seed, pi, 7) * 0.16),
        sy: sy * (0.94 + hashUnit(seed, pi, 9) * 0.16),
        phase: hashUnit(seed, pi, 13) * Math.PI * 2,
        speed: 2.2 + hashUnit(seed, pi, 17) * 1.1,
        pulseAmp: 0.10 + hashUnit(seed, pi, 19) * 0.06,
        flipX: pi % 2 === 0 ? 1.0 : -1.0,
      });
    }
    // Secondary deep gorge river-impact plunge foam visible on mobile portrait (y ~ -2.08..-1.92m near valleyRiver)
    const deepOffsets: Array<[number, number, number, number, number]> = [
      [-0.48, -2.04, 0.98, 0.72, 0.54],
      [0.04, -1.96, 1.04, 0.82, 0.60],
      [0.52, -2.04, 0.99, 0.70, 0.52],
    ];
    for (let di = 0; di < deepOffsets.length; di++) {
      const [ox, py, pz, sx, sy] = deepOffsets[di];
      const seed = 5900 + gi * 41 + di * 13;
      puffs.push({
        x: g.x + ox * halfW,
        y: py,
        z: pz,
        sx,
        sy,
        phase: hashUnit(seed, di, 11) * Math.PI * 2,
        speed: 2.0 + hashUnit(seed, di, 13) * 0.9,
        pulseAmp: 0.12,
        flipX: di % 2 === 0 ? 1.0 : -1.0,
      });
    }
  }

  const geo = new THREE.PlaneGeometry(1, 1, 1, 1);

  const initPresetKey = extractLightingPresetKey(scene?.userData?.lightingPreset);
  const initWonder =
    typeof scene?.userData?.getWonderMode === 'function' ? Number(scene.userData.getWonderMode()) || 0 : 0;

  const mat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    depthTest: true,
    side: THREE.DoubleSide,
    forceSinglePass: true,
    uniforms: {
      uAtlas: { value: atlasTex },
      uTime: { value: 0 },
      uMoodWarmth: {
        value: getLightingMoodWarmth(initPresetKey),
      },
      uWonderMode: { value: initWonder },
    },
    vertexShader: /* glsl */ `
      attribute vec4 aFoamSpec;
      uniform float uTime;

      varying vec2 vAtlasUv;
      varying float vPulse;

      void main() {
        float phase = aFoamSpec.x;
        float speed = aFoamSpec.y;
        float pulseAmp = aFoamSpec.z;
        float flipU = aFoamSpec.w < 0.0 ? (1.0 - uv.x) : uv.x;

        // BR quadrant of meadow_flora_atlas.webp (flipY=true -> u[0.5..1.0], v[0.0..0.5])
        const float pad = 0.010;
        vAtlasUv = vec2(0.5 + pad, pad) + vec2(flipU, uv.y) * (0.5 - 2.0 * pad);

        float wave = sin(uTime * speed + phase);
        float wave2 = cos(uTime * (speed * 0.73) + phase * 1.4);
        vPulse = 0.5 + 0.5 * wave;

        // Billowing splash breathe + gentle vertical plunge bob
        vec3 pos = position;
        pos.x *= 1.0 + wave * pulseAmp;
        pos.y *= 1.0 + wave2 * (pulseAmp * 1.15);
        pos.x += wave2 * 0.035;
        pos.y += wave * 0.042;

        #ifdef USE_INSTANCING
          vec4 wp = modelMatrix * instanceMatrix * vec4(pos, 1.0);
        #else
          vec4 wp = modelMatrix * vec4(pos, 1.0);
        #endif
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform sampler2D uAtlas;
      uniform float uMoodWarmth;
      uniform float uWonderMode;

      varying vec2 vAtlasUv;
      varying float vPulse;

      void main() {
        vec4 tex = texture2D(uAtlas, vAtlasUv);
        float alpha = tex.a * (0.86 + 0.14 * vPulse);
        if (alpha < 0.02) discard;

        // Crisp frothy aqua-white splash mist (warm golden crest in Act 4; luminous cyan-teal spray in Whimsy Mode)
        vec3 dayCol = tex.rgb * vec3(1.16, 1.20, 1.24) + vec3(0.10, 0.14, 0.16);
        vec3 goldenCol = tex.rgb * vec3(1.20, 1.10, 0.96) + vec3(0.12, 0.09, 0.05);
        vec3 col = mix(dayCol, goldenCol, uMoodWarmth * 0.65);

        vec3 whimsyCol = tex.rgb * vec3(0.36, 0.62, 1.18) + vec3(0.08, 0.14, 0.34);
        col = mix(col, whimsyCol, uWonderMode * 0.92);
        float outAlpha = alpha * mix(1.0, 0.64, uWonderMode);

        gl_FragColor = vec4(col, clamp(outAlpha, 0.0, 0.96));
      }
    `,
  });
  mat.customProgramCacheKey = () => 'waterfall-plunge-foam-v1';

  const bucketMap = new Map<number, typeof puffs>();
  for (let i = 0; i < puffs.length; i++) {
    const pf = puffs[i];
    const bin = Math.floor(pf.x / 18.0);
    let list = bucketMap.get(bin);
    if (!list) {
      list = [];
      bucketMap.set(bin, list);
    }
    list.push(pf);
  }
  const buckets = [...bucketMap.values()];
  for (let bi = 0; bi < buckets.length; bi++) {
    const list = buckets[bi];
    const chunkGeo = buckets.length === 1 ? geo : geo.clone();
    const foamAttr = new Float32Array(list.length * 4);
    const inst = new THREE.InstancedMesh(chunkGeo, mat, list.length);
    inst.name = buckets.length > 1 ? `WaterfallPlungeFoam_${bi}` : 'WaterfallPlungeFoam';
    inst.castShadow = false;
    inst.receiveShadow = false;
    inst.frustumCulled = true;
    inst.renderOrder = 6;
    inst.userData = { excludeFromAO: true };

    for (let i = 0; i < list.length; i++) {
      const pf = list[i];
      foamAttr[i * 4] = pf.phase;
      foamAttr[i * 4 + 1] = pf.speed;
      foamAttr[i * 4 + 2] = pf.pulseAmp;
      foamAttr[i * 4 + 3] = pf.flipX;
      composeMatrixInto(_tmpMat, pf.x, pf.y, pf.z, -0.10, 0, 0, pf.sx, pf.sy, 1);
      inst.setMatrixAt(i, _tmpMat);
    }
    chunkGeo.setAttribute('aFoamSpec', new THREE.InstancedBufferAttribute(foamAttr, 4));
    inst.instanceMatrix.needsUpdate = true;
    inst.computeBoundingSphere();

    parent.add(inst);
    disposables.push(chunkGeo, inst);
  }
  if (buckets.length > 1) disposables.push(geo);
  mistMaterials.push(mat);
  disposables.push(mat);
  return mat;
}

// ---- Ambient Living Wildlife & Diorama Setpieces ----------------------------

interface SetpieceState {
  waterwheels: Array<{ node: THREE.Object3D; speed: number }>;
  lilypads: Array<{ node: THREE.Object3D; baseY: number; phase: number; minX: number; maxX: number }>;
  butterflies: THREE.Object3D[];
  butterflyMixers: THREE.AnimationMixer[];
  petalMesh: THREE.InstancedMesh | null;
  petalMat: THREE.MeshBasicMaterial | null;
  petalTimeUniform: { value: number };
  petalWonderUniform: { value: number };
  petalDirUniform: { value: number };
  lastPetalWonder: number;
  grassShellMat: THREE.ShaderMaterial | null;
  contactAoMat: THREE.ShaderMaterial | null;
  floraCardsMat: THREE.ShaderMaterial | null;
  plungeFoamMat: THREE.ShaderMaterial | null;
  thermalTextures: THREE.Texture[];
  pinwheels: Array<{ node: THREE.Group; rotor: THREE.Group; speed: number }>;
  skyLanternBatch: {
    mesh: THREE.InstancedMesh;
    items: Array<{ x: number; baseY: number; z: number; scale: number; phase: number; amp: number }>;
  } | null;
  orreryBatch: {
    mesh: THREE.InstancedMesh;
    items: Array<{ x: number; y: number; z: number; scale: number; speed: number }>;
  } | null;
  windRibbons: Array<{ tex: THREE.CanvasTexture; scrollX: number; scrollY: number }>;
  torchFlameBatch: {
    mesh: THREE.InstancedMesh;
    items: Array<{ x: number; y: number; z: number; s: number; phase: number }>;
  } | null;
  castleBannerBatch: {
    mesh: THREE.InstancedMesh;
    items: Array<{ x: number; y: number; z: number; s: number; phase: number }>;
  } | null;
  lastSyncedPreset: string;
}

function selectWaterwheelGapXs(
  gapIntervals: SpanInterval[],
  worldW3d: number,
  phaseProfile: PhaseVisualProfile | null
): number[] {
  const waterCenters: number[] = [];
  const fireGapXs = phaseProfile?.fireGapXs || [];
  for (let i = 0; i < gapIntervals.length; i++) {
    const g = gapIntervals[i];
    const x0 = wx(g.a);
    const x1 = wx(g.b);
    const cx = (x0 + x1) * 0.5;
    if (cx < 2.2 || cx > worldW3d - 2.2) continue;
    if (fireGapXs.some((fx) => Math.abs(fx - cx) < 1.35)) continue;
    waterCenters.push(cx);
  }
  if (waterCenters.length === 0) return [];
  const pCode = phaseProfile?.phaseCode || '1-5';
  if (pCode === '1-2') {
    return waterCenters.slice(0, 4);
  }
  if (pCode === '1-5') {
    const act123 = waterCenters.filter((cx) => cx < worldW3d * 0.66);
    if (act123.length >= 2) return act123.slice(0, 4);
    return waterCenters.slice(0, 4);
  }
  if (pCode === '1-4') {
    return waterCenters.slice(0, 2);
  }
  if (waterCenters.length <= 2) return waterCenters;
  return [waterCenters[0], waterCenters[Math.min(waterCenters.length - 1, 2)]];
}

function buildWildlifeAndSetpieces(
  parent: THREE.Object3D,
  worldW3d: number,
  gapIntervals: SpanInterval[],
  models: Record<string, THREE.Group | null>,
  animations: Record<string, THREE.AnimationClip[]>,
  disposables: Disposable[],
  phaseProfile: PhaseVisualProfile | null = null
): SetpieceState {
  const petalTimeUniform = { value: 0 };
  const petalWonderUniform = { value: 0 };
  const isVolcanicEmbers = phaseProfile?.theme.atmosphere.moteKind === 'volcanic_ember';
  const petalDirUniform = { value: isVolcanicEmbers ? -0.78 : 0.35 };
  const setpieces: SetpieceState = {
    waterwheels: [],
    lilypads: [],
    butterflies: [],
    butterflyMixers: [],
    petalMesh: null,
    petalMat: null,
    petalTimeUniform,
    petalWonderUniform,
    petalDirUniform,
    lastPetalWonder: -1,
    grassShellMat: null,
    contactAoMat: null,
    floraCardsMat: null,
    plungeFoamMat: null,
    thermalTextures: [],
    pinwheels: [],
    skyLanternBatch: null,
    orreryBatch: null,
    windRibbons: [],
    torchFlameBatch: null,
    castleBannerBatch: null,
    lastSyncedPreset: '',
  };

  // 1. Drifting Spring Petals (GPU vertex-shader drift/tumble + forceSinglePass: true -> 0 gl.bufferSubData/frame!)
  const petalCount = Math.max(28, Math.min(52, Math.round(worldW3d * 0.95)));
  const petalGeo = new THREE.CircleGeometry(0.044, 6);
  const petalSeedArr = new Float32Array(petalCount * 4);
  const petalMetaArr = new Float32Array(petalCount * 2);

  const petalMat = new THREE.MeshBasicMaterial({
    color: phaseProfile?.petalTint ?? '#FFF3F8',
    transparent: true,
    opacity: 0.72,
    side: THREE.DoubleSide,
    forceSinglePass: true,
    depthWrite: false,
  });
  petalMat.onBeforeCompile = (shader) => {
    shader.uniforms.uPetalTime = petalTimeUniform;
    shader.uniforms.uPetalWonder = petalWonderUniform;
    shader.uniforms.uPetalDir = petalDirUniform;
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        [
          '#include <common>',
          'attribute vec4 aPetalSeed;',
          'attribute vec2 aPetalMeta;',
          'uniform float uPetalTime;',
          'uniform float uPetalWonder;',
          'uniform float uPetalDir;',
        ].join('\n')
      )
      .replace(
        '#include <begin_vertex>',
        [
          '#include <begin_vertex>',
          'float pPhase = aPetalSeed.w;',
          'float pSpeed = aPetalMeta.x;',
          'float pScale = aPetalMeta.y * (1.0 + uPetalWonder * (0.35 + 0.18 * sin(uPetalTime * 5.0 + pPhase)));',
          'float pDir = uPetalWonder > 0.25 ? -0.52 : uPetalDir;',
          'float rx = uPetalTime * 1.2 + pPhase;',
          'float ry = uPetalTime * 0.9 + pPhase;',
          'float rz = uPetalTime * 0.7;',
          'float cx = cos(rx), sx = sin(rx);',
          'float cy = cos(ry), sy = sin(ry);',
          'float cz = cos(rz), sz = sin(rz);',
          'vec3 pLocal = transformed * pScale;',
          '// XYZ Euler rotation matching composeMatrixInto',
          'float y1 = pLocal.y * cx - pLocal.z * sx;',
          'float z1 = pLocal.y * sx + pLocal.z * cx;',
          'float x2 = pLocal.x * cy + z1 * sy;',
          'float z2 = -pLocal.x * sy + z1 * cy;',
          'float x3 = x2 * cz - y1 * sz;',
          'float y3 = x2 * sz + y1 * cz;',
          'float px = aPetalSeed.x + sin(uPetalTime * (0.75 + uPetalWonder * 0.5) + pPhase) * (0.65 + uPetalWonder * 0.3);',
          'float py = 1.2 + mod(aPetalSeed.y - uPetalTime * pSpeed * pDir, 3.6);',
          'float pz = aPetalSeed.z + cos(uPetalTime * 0.6 + pPhase) * 0.32;',
          'transformed = vec3(x3 + px, y3 + py, z2 + pz);',
        ].join('\n')
      );
  };
  petalMat.customProgramCacheKey = () => 'drifting-petals-v1';
  setpieces.petalMat = petalMat;

  const petalPalette = isVolcanicEmbers
    ? [
        new THREE.Color('#FFC825'),
        new THREE.Color('#FF8833'),
        new THREE.Color('#FF4E18'),
        new THREE.Color('#FFE29A'),
      ]
    : [
        new THREE.Color('#FFE878'),
        new THREE.Color('#FFD1E4'),
        new THREE.Color('#FFF6BF'),
        new THREE.Color('#FFFFFF'),
      ];
  const identityMat = new THREE.Matrix4();
  for (let i = 0; i < petalCount; i++) {
    const baseX = hashUnit(811, i, 3) * (worldW3d + 4) - 2;
    const baseY = 1.4 + hashUnit(811, i, 5) * 3.1;
    const baseZ = -1.8 + hashUnit(811, i, 7) * 2.8;
    const speed = 0.25 + hashUnit(811, i, 11) * 0.42;
    const phase = hashUnit(811, i, 13) * Math.PI * 2;
    const scale = 0.75 + hashUnit(811, i, 17) * 0.55;
    petalSeedArr[i * 4] = baseX;
    petalSeedArr[i * 4 + 1] = baseY;
    petalSeedArr[i * 4 + 2] = baseZ;
    petalSeedArr[i * 4 + 3] = phase;
    petalMetaArr[i * 2] = speed;
    petalMetaArr[i * 2 + 1] = scale;
  }
  petalGeo.setAttribute('aPetalSeed', new THREE.InstancedBufferAttribute(petalSeedArr, 4));
  petalGeo.setAttribute('aPetalMeta', new THREE.InstancedBufferAttribute(petalMetaArr, 2));

  const petalInst = new THREE.InstancedMesh(petalGeo, petalMat, petalCount);
  petalInst.name = 'DriftingSpringPetals';
  petalInst.userData.excludeFromAO = true;
  petalInst.frustumCulled = false;
  petalInst.renderOrder = 4;
  for (let i = 0; i < petalCount; i++) {
    petalInst.setColorAt(i, petalPalette[i % petalPalette.length]);
    petalInst.setMatrixAt(i, identityMat);
  }
  petalInst.instanceMatrix.needsUpdate = true;
  if (petalInst.instanceColor) petalInst.instanceColor.needsUpdate = true;
  petalInst.computeBoundingSphere();
  parent.add(petalInst);
  disposables.push(petalGeo, petalMat, petalInst);
  setpieces.petalMesh = petalInst;

  // 2. Fluttering Butterflies (8-12 lively butterflies spaced smoothly across meadow courses; serene pollen/spores elsewhere!)
  const isMeadowMotes =
    !phaseProfile || phaseProfile.theme.atmosphere.moteKind === 'meadow_butterfly';
  const bCount = isMeadowMotes ? Math.min(12, Math.max(8, Math.round(worldW3d / 6.2))) : 0;
  const wingGeo = new THREE.CircleGeometry(0.068, 7);
  const bColors = ['#FFE066', '#FF99B8', '#8EE6FF', '#C4A6FF'];
  disposables.push(wingGeo);

  for (let i = 0; i < bCount; i++) {
    const cx = 1.6 + ((i + 0.5) / bCount) * Math.max(8.0, worldW3d - 3.2) + (hashUnit(977, i, 3) - 0.5) * 1.6;
    const cy = 1.55 + hashUnit(977, i, 5) * 1.65;
    const cz = -0.35 - hashUnit(977, i, 7) * 2.05;
    const phase = hashUnit(977, i, 11) * Math.PI * 2;

    let bNode: THREE.Object3D;
    let wingL: THREE.Mesh | null = null;
    let wingR: THREE.Mesh | null = null;
    if (models.butterfly) {
      bNode = models.butterfly.clone(true);
      bNode.scale.setScalar(0.68 + hashUnit(977, i, 13) * 0.36);
      if (animations.butterfly && animations.butterfly.length > 0) {
        const mixer = new THREE.AnimationMixer(bNode);
        const clip = animations.butterfly.find((c) => /flutter/i.test(c.name)) || animations.butterfly[0];
        const act = mixer.clipAction(clip);
        act.time = (phase / (Math.PI * 2)) * clip.duration;
        act.play();
        setpieces.butterflyMixers.push(mixer);
      }
    } else {
      bNode = new THREE.Group();
      const bMat = new THREE.MeshBasicMaterial({
        color: bColors[i % bColors.length],
        side: THREE.DoubleSide,
      });
      disposables.push(bMat);
      wingL = new THREE.Mesh(wingGeo, bMat);
      wingL.position.x = -0.052;
      wingL.scale.set(1.1, 0.78, 1);
      wingR = new THREE.Mesh(wingGeo, bMat);
      wingR.position.x = 0.052;
      wingR.scale.set(1.1, 0.78, 1);
      bNode.add(wingL, wingR);
    }
    bNode.name = `Butterfly_${i}`;
    bNode.position.set(cx, cy, cz);
    bNode.userData = { excludeFromAO: true, cx, cy, cz, phase, wingL, wingR };
    parent.add(bNode);
    setpieces.butterflies.push(bNode);
  }

  // 3. Rustic Spinning Waterwheels anchored directly at real canyon river water gaps! (skipped in Canopy Glade, Volcanic & Skyway)
  if (
    models.waterwheel &&
    phaseProfile?.biomeId !== 'canopy_glade' &&
    phaseProfile?.biomeId !== 'magma_basalt' &&
    phaseProfile?.biomeId !== 'cloudspire_skyway' &&
    phaseProfile?.biomeId !== 'obsidian_keep' &&
    phaseProfile?.biomeId !== 'frostbite_glacier' &&
    phaseProfile?.biomeId !== 'starlight_whimsy'
  ) {
    const anchoredXs = selectWaterwheelGapXs(gapIntervals, worldW3d, phaseProfile);
    const wheelXs =
      anchoredXs.length > 0
        ? anchoredXs
        : worldW3d > 36
          ? [worldW3d * 0.25, worldW3d * 0.62]
          : [worldW3d * 0.5];
    const _idMat = new THREE.Matrix4();
    for (let i = 0; i < wheelXs.length; i++) {
      const wxPos = wheelXs[i];
      const wheelTint = phaseProfile
        ? sampleActColorAtX(phaseProfile, 'brick', wxPos, worldW3d)
        : _whiteColor;
      const wheel = models.waterwheel.clone(true);
      wheel.name = `CanyonWaterwheel_${i}`;
      wheel.position.set(wxPos + (i % 2 === 0 ? 0.16 : -0.16), 0.44, -2.28);
      wheel.rotation.y = i % 2 === 0 ? 0.12 : -0.12;
      wheel.scale.setScalar(0.95);
      const replaceMeshes: Array<{ parent: THREE.Object3D; mesh: THREE.Mesh }> = [];
      wheel.traverse((c: any) => {
        if (c.isMesh) {
          c.castShadow = false;
          c.receiveShadow = false;
          if (c.material?.userData?.__backdropClay && c.parent) {
            replaceMeshes.push({ parent: c.parent, mesh: c });
          }
        }
      });
      // Promote backdrop-clay wood submesh to a 1-instance InstancedMesh so it reuses the shared
      // instanced `clay-backdrop-v1` program instead of compiling a separate non-instanced program!
      for (const { parent: pNode, mesh } of replaceMeshes) {
        const inst = new THREE.InstancedMesh(mesh.geometry, mesh.material, 1);
        inst.name = mesh.name;
        inst.position.copy(mesh.position);
        inst.quaternion.copy(mesh.quaternion);
        inst.scale.copy(mesh.scale);
        inst.setMatrixAt(0, _idMat);
        inst.setColorAt(0, wheelTint);
        inst.instanceMatrix.needsUpdate = true;
        if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
        inst.computeBoundingSphere();
        if (inst.boundingSphere) inst.boundingSphere.radius += 0.75;
        inst.castShadow = false;
        inst.receiveShadow = false;
        pNode.add(inst);
        pNode.remove(mesh);
        disposables.push(inst);
      }
      parent.add(wheel);
      setpieces.waterwheels.push({ node: wheel, speed: 0.72 + i * 0.14 });
    }
  }

  // 4. Instanced Bobbing Lilypads tucked gently near the back of floor water gaps (3 draw calls total; skipped in lava & cloud sea!)
  if (
    phaseProfile?.biomeId !== 'magma_basalt' &&
    phaseProfile?.biomeId !== 'cloudspire_skyway' &&
    phaseProfile?.biomeId !== 'obsidian_keep' &&
    phaseProfile?.biomeId !== 'frostbite_glacier' &&
    phaseProfile?.biomeId !== 'starlight_whimsy' &&
    models.lilypad &&
    Array.isArray(gapIntervals) &&
    gapIntervals.length > 0
  ) {
    const padBatcher = new ModelInstanceBatcher(false);
    let minPadX = Infinity;
    let maxPadX = -Infinity;
    for (let i = 0; i < gapIntervals.length; i++) {
      const gap = gapIntervals[i];
      const cx = (wx(gap.a) + wx(gap.b)) * 0.5;
      if (cx < minPadX) minPadX = cx;
      if (cx > maxPadX) maxPadX = cx;
      const sc = 0.75 + hashUnit(941, i, 5) * 0.25;
      padBatcher.add(
        'lilypad',
        composeMatrix(
          cx + (i % 2 === 0 ? -0.10 : 0.10),
          WATER_SURFACE_Y + 0.015,
          FLOOR_Z_CENTER - 0.34,
          0,
          hashUnit(941, i, 3) * Math.PI * 2,
          0,
          sc,
          sc,
          sc
        ),
        { castShadow: false, receiveShadow: true }
      );
    }
    const padGroup = new THREE.Group();
    padGroup.name = 'GapLilypads';
    padBatcher.build(padGroup, models, disposables);
    parent.add(padGroup);
    setpieces.lilypads.push({
      node: padGroup,
      baseY: 0,
      phase: 0.4,
      minX: Number.isFinite(minPadX) ? minPadX : 0,
      maxX: Number.isFinite(maxPadX) ? maxPadX : 0,
    });
  }

  return setpieces;
}

// ---- Panoramic Backdrop (Mountains, Canyon Pillars, Clouds, Mist, Shafts) ---

function enqueuePanoramicBackdrop(
  parent: THREE.Object3D,
  worldW3d: number,
  models: Record<string, THREE.Group | null>,
  batcher: ModelInstanceBatcher,
  clouds: THREE.Object3D[],
  mistMaterials: THREE.ShaderMaterial[],
  disposables: Disposable[],
  gapCentersX: number[] = [],
  cloudTimeUniform: { value: number } = { value: 0 },
  phaseProfile: PhaseVisualProfile | null = null,
  sculptedAccum: SculptedTerrainAccumulator | null = null,
  whimsyOrreryOut: Array<{ x: number; y: number; z: number; scale: number }> | null = null
): void {
  const minX = -10.0;
  const maxX = worldW3d + 10.0;
  const hasRoundTree = Boolean(models.tree_round_canopy);
  const hasStripedHill = Boolean(models.hill_mound_striped);
  const hasStoneArch = Boolean(models.stone_arch);

  if (phaseProfile?.biomeId === 'canopy_glade') {
    enqueueCanopyGladeBackdrop(worldW3d, batcher, models);
    const mistSpanW = worldW3d + 36.0;
    const mistCenterX = worldW3d * 0.5;
    const nearMist = createValleyMistPlane({
      width: mistSpanW,
      height: 9.8,
      centerX: mistCenterX,
      centerY: -1.85,
      z: -10.4,
      colorHex: phaseProfile.mistNear,
      opacity: 0.10,
      driftSpeed: 0.12,
      tier: 'near',
    });
    const farMist = createValleyMistPlane({
      width: mistSpanW + 12.0,
      height: 9.2,
      centerX: mistCenterX,
      centerY: -0.95,
      z: -15.6,
      colorHex: phaseProfile.mistFar,
      opacity: 0.24,
      driftSpeed: 0.08,
      tier: 'far',
    });
    parent.add(nearMist.mesh, farMist.mesh);
    disposables.push(nearMist.geo, nearMist.mat, farMist.geo, farMist.mat);
    mistMaterials.push(nearMist.mat, farMist.mat);

    createVolumetricSunShafts(parent, worldW3d, disposables, mistMaterials, {
      colorHex: phaseProfile.sunShaft,
      opacity: phaseProfile.sunShaftOpacity * 0.82,
      yCenter: 4.45,
      zMin: -8.8,
      zSpan: 5.8,
    });
    return;
  }

  if (phaseProfile?.biomeId === 'magma_basalt') {
    enqueueMagmaBasaltBackdrop(batcher, worldW3d, 2026);
    const mistSpanW = worldW3d + 36.0;
    const mistCenterX = worldW3d * 0.5;
    const nearMist = createValleyMistPlane({
      width: mistSpanW,
      height: 6.4,
      centerX: mistCenterX,
      centerY: -1.1,
      z: -7.8,
      colorHex: phaseProfile.mistNear,
      opacity: 0.34,
      driftSpeed: 0.16,
      tier: 'near',
    });
    const farMist = createValleyMistPlane({
      width: mistSpanW + 12.0,
      height: 8.6,
      centerX: mistCenterX,
      centerY: -0.2,
      z: -15.6,
      colorHex: phaseProfile.mistFar,
      opacity: 0.42,
      driftSpeed: 0.09,
      tier: 'far',
    });
    parent.add(nearMist.mesh, farMist.mesh);
    disposables.push(nearMist.geo, nearMist.mat, farMist.geo, farMist.mat);
    mistMaterials.push(nearMist.mat, farMist.mat);

    createVolumetricSunShafts(parent, worldW3d, disposables, mistMaterials, {
      colorHex: phaseProfile.sunShaft,
      opacity: phaseProfile.sunShaftOpacity,
      yCenter: 3.4,
      zMin: -8.0,
      zSpan: 5.4,
    });
    return;
  }

  if (phaseProfile?.biomeId === 'obsidian_keep') {
    enqueueObsidianKeepBackdrop(batcher, worldW3d, composeMatrix);
    const mistSpanW = worldW3d + 36.0;
    const mistCenterX = worldW3d * 0.5;
    const lowMist = createValleyMistPlane({
      width: mistSpanW + 8.0,
      height: 4.8,
      centerX: mistCenterX,
      centerY: -0.95,
      z: -4.8,
      colorHex: phaseProfile.mistFar,
      opacity: 0.15,
      driftSpeed: 0.06,
      tier: 'far',
    });
    parent.add(lowMist.mesh);
    disposables.push(lowMist.geo, lowMist.mat);
    mistMaterials.push(lowMist.mat);
    return;
  }

  if (phaseProfile?.biomeId === 'cloudspire_skyway') {
    enqueueCloudspireBackdrop(batcher, worldW3d, composeMatrix);
    const mistSpanW = worldW3d + 36.0;
    const mistCenterX = worldW3d * 0.5;
    const nearMist = createValleyMistPlane({
      width: mistSpanW,
      height: 7.4,
      centerX: mistCenterX,
      centerY: -1.8,
      z: -9.8,
      colorHex: phaseProfile.mistNear,
      opacity: 0.16,
      driftSpeed: 0.14,
      tier: 'near',
    });
    const farMist = createValleyMistPlane({
      width: mistSpanW + 12.0,
      height: 9.0,
      centerX: mistCenterX,
      centerY: -0.6,
      z: -15.8,
      colorHex: phaseProfile.mistFar,
      opacity: 0.24,
      driftSpeed: 0.08,
      tier: 'far',
    });
    parent.add(nearMist.mesh, farMist.mesh);
    disposables.push(nearMist.geo, nearMist.mat, farMist.geo, farMist.mat);
    mistMaterials.push(nearMist.mat, farMist.mat);

    createVolumetricSunShafts(parent, worldW3d, disposables, mistMaterials, {
      colorHex: phaseProfile.sunShaft,
      opacity: phaseProfile.sunShaftOpacity * 0.72,
      yCenter: 4.2,
      zMin: -9.0,
      zSpan: 5.2,
    });
    return;
  }

  if (phaseProfile?.biomeId === 'frostbite_glacier') {
    enqueueFrostbiteGlacierBackdrop(batcher, worldW3d, composeMatrix);
    const mistSpanW = worldW3d + 72.0;
    const mistCenterX = worldW3d * 0.5;
    const nearMist = createValleyMistPlane({
      width: mistSpanW,
      height: 6.4,
      centerX: mistCenterX,
      centerY: -1.45,
      z: -9.6,
      colorHex: phaseProfile.mistNear,
      opacity: 0.20,
      driftSpeed: 0.11,
      tier: 'near',
    });
    const farMist = createValleyMistPlane({
      width: mistSpanW + 12.0,
      height: 8.8,
      centerX: mistCenterX,
      centerY: -0.2,
      z: -16.8,
      colorHex: phaseProfile.mistFar,
      opacity: 0.26,
      driftSpeed: 0.06,
      tier: 'far',
    });
    parent.add(nearMist.mesh, farMist.mesh);
    disposables.push(nearMist.geo, nearMist.mat, farMist.geo, farMist.mat);
    mistMaterials.push(nearMist.mat, farMist.mat);

    const aurora = buildGlacierAuroraRibbonMesh(worldW3d);
    aurora.mesh.name = 'GlacierAuroraRibbon';
    parent.add(aurora.mesh);
    disposables.push(aurora.mesh.geometry, aurora.mesh.material as THREE.Material, aurora.texture);

    createVolumetricSunShafts(parent, worldW3d, disposables, mistMaterials, {
      colorHex: phaseProfile.sunShaft,
      opacity: phaseProfile.sunShaftOpacity * 0.78,
      yCenter: 4.4,
      zMin: -10.0,
      zSpan: 5.8,
    });
    return;
  }

  if (phaseProfile?.biomeId === 'starlight_whimsy') {
    const { orreryAnchors } = enqueueStarlightWhimsyBackdrop(batcher, worldW3d, composeMatrix);
    if (whimsyOrreryOut) {
      for (const a of orreryAnchors) whimsyOrreryOut.push(a);
    }
    const mistSpanW = worldW3d + 72.0;
    const mistCenterX = worldW3d * 0.5;
    const nearMist = createValleyMistPlane({
      width: mistSpanW,
      height: 6.4,
      centerX: mistCenterX,
      centerY: -1.65,
      z: -9.8,
      colorHex: phaseProfile.mistNear,
      opacity: 0.07,
      driftSpeed: 0.09,
      tier: 'near',
    });
    const farMist = createValleyMistPlane({
      width: mistSpanW + 12.0,
      height: 8.8,
      centerX: mistCenterX,
      centerY: -0.35,
      z: -16.8,
      colorHex: phaseProfile.mistFar,
      opacity: 0.11,
      driftSpeed: 0.05,
      tier: 'far',
    });
    parent.add(nearMist.mesh, farMist.mesh);
    disposables.push(nearMist.geo, nearMist.mat, farMist.geo, farMist.mat);
    mistMaterials.push(nearMist.mat, farMist.mat);

    const aurora = buildWhimsyAuroraRibbonMesh(worldW3d);
    aurora.mesh.name = 'WhimsyAuroraRibbon';
    parent.add(aurora.mesh);
    disposables.push(aurora.mesh.geometry, aurora.mesh.material as THREE.Material, aurora.texture);

    createVolumetricSunShafts(parent, worldW3d, disposables, mistMaterials, {
      colorHex: phaseProfile.sunShaft,
      opacity: phaseProfile.sunShaftOpacity * 0.45,
      yCenter: 4.5,
      zMin: -10.4,
      zSpan: 5.8,
    });
    return;
  }

  // 1. Multi-Scale Snow-Capped Alpine Peaks + Foothill Shoulders across Varied Depth Planes
  const heroXs: number[] = [];
  let curX = -4.2;
  let idxA = 0;
  while (curX <= maxX + 6.0) {
    heroXs.push(curX);
    const zA = -16.4 - hashUnit(401, idxA, 3) * 4.4;
    const syA = 5.8 + hashUnit(401, idxA, 7) * 3.4;
    const sxA = 5.0 + hashUnit(401, idxA, 11) * 2.8;
    const baseYA = -5.7 + hashUnit(401, idxA, 13) * 0.65;
    const mColA = phaseProfile ? sampleActColorAtX(phaseProfile, 'mountain', curX, worldW3d) : null;
    batcher.add(
      'mountain_alpine',
      composeMatrix(curX, baseYA, zA, 0, (hashUnit(401, idxA, 19) - 0.5) * Math.PI * 2, 0, sxA, syA, sxA * 0.90),
      { color: mColA, castShadow: false, receiveShadow: false }
    );
    // Companion asymmetrical shoulder foothill breaking repetitive peak silhouettes
    if (hashUnit(401, idxA, 27) > 0.36) {
      const fSide = idxA % 2 === 0 ? 1 : -1;
      const fx = curX + fSide * (2.6 + hashUnit(401, idxA, 31) * 1.4);
      const fsx = sxA * (0.58 + hashUnit(401, idxA, 37) * 0.16);
      const fsy = syA * (0.56 + hashUnit(401, idxA, 41) * 0.18);
      batcher.add(
        'mountain_alpine',
        composeMatrix(fx, baseYA - 0.55, zA + 1.8, 0, hashUnit(401, idxA, 43) * Math.PI * 2, 0, fsx, fsy, fsx * 0.88),
        { color: mColA, castShadow: false, receiveShadow: false }
      );
    }
    curX += 11.4 + hashUnit(401, idxA, 23) * 3.4;
    idxA++;
  }

  const valleyPeakXs = [heroXs[0] - 6.8];
  for (let i = 0; i < heroXs.length - 1; i++) valleyPeakXs.push((heroXs[i] + heroXs[i + 1]) * 0.5);
  valleyPeakXs.push(heroXs[heroXs.length - 1] + 6.8);

  for (let idxB = 0; idxB < valleyPeakXs.length; idxB++) {
    const pxB = valleyPeakXs[idxB] + (hashUnit(509, idxB, 25) - 0.5) * 1.4;
    const zB = -24.5 - hashUnit(509, idxB, 5) * 5.2;
    const syB = 5.4 + hashUnit(509, idxB, 9) * 3.0;
    const sxB = 5.4 + hashUnit(509, idxB, 15) * 2.4;
    const baseYB = -8.3 + hashUnit(509, idxB, 21) * 0.75;
    const mColB = phaseProfile ? sampleActColorAtX(phaseProfile, 'mountain', pxB, worldW3d) : null;
    batcher.add(
      'mountain_alpine',
      composeMatrix(
        pxB,
        baseYB,
        zB,
        0,
        (hashUnit(509, idxB, 29) - 0.5) * Math.PI * 2,
        0,
        sxB,
        syB,
        sxB * 0.94
      ),
      { color: mColB, castShadow: false, receiveShadow: false }
    );
  }

  // 2. Soft Translucent Valley Mist Planes (Z = -6.5 & Z = -13.5) + Phase-Tuned Sun Shafts
  const mistSpanW = worldW3d + 36.0;
  const mistCenterX = worldW3d * 0.5;
  const nearMist = createValleyMistPlane({
    width: mistSpanW,
    height: 6.4,
    centerX: mistCenterX,
    centerY: -1.1,
    z: -6.5,
    colorHex: phaseProfile?.mistNear ?? '#C2EBFF',
    opacity: 0.36,
    driftSpeed: 0.14,
    tier: 'near',
  });
  const farMist = createValleyMistPlane({
    width: mistSpanW + 12.0,
    height: 7.4,
    centerX: mistCenterX,
    centerY: -0.7,
    z: -13.5,
    colorHex: phaseProfile?.mistFar ?? '#B2E2FF',
    opacity: 0.44,
    driftSpeed: 0.09,
    tier: 'far',
  });
  parent.add(nearMist.mesh, farMist.mesh);
  disposables.push(nearMist.geo, nearMist.mat, farMist.geo, farMist.mat);
  mistMaterials.push(nearMist.mat, farMist.mat);

  createVolumetricSunShafts(parent, worldW3d, disposables, mistMaterials, {
    colorHex: phaseProfile?.sunShaft ?? '#FFF4CE',
    opacity: phaseProfile?.sunShaftOpacity ?? 0.105,
  });

  // 3. Multi-Plane Wonder Midground: Overlapping Multi-Scale Striped Ridges with Saddle/Flank Tree Groves
  if (hasStripedHill) {
    let xH = minX + 0.6;
    let idxH = 0;
    while (xH <= maxX + 1.8) {
      const band = idxH % 3;
      const hz =
        band === 0
          ? -6.4 - hashUnit(641, idxH, 5) * 1.9
          : band === 1
            ? -9.4 - hashUnit(641, idxH, 3) * 2.4
            : -11.8 - hashUnit(641, idxH, 3) * 2.8;
      const hy =
        band === 0
          ? -2.84 + hashUnit(641, idxH, 11) * 0.42
          : band === 1
            ? -2.54 + hashUnit(641, idxH, 7) * 0.54
            : -2.28 + hashUnit(641, idxH, 7) * 0.64;
      // Sweeping overlapping pastoral slopes (wider width ratios so hills form continuous alpine valleys!)
      const hsX =
        band === 0
          ? 3.20 + hashUnit(641, idxH, 17) * 1.15
          : band === 1
            ? 3.45 + hashUnit(641, idxH, 13) * 1.35
            : 3.70 + hashUnit(641, idxH, 13) * 1.30;
      const hsY =
        band === 0
          ? 1.38 + hashUnit(641, idxH, 23) * 0.48
          : band === 1
            ? 1.62 + hashUnit(641, idxH, 23) * 0.56
            : 1.72 + hashUnit(641, idxH, 23) * 0.50;
      const valleyBlend = clamp((Math.abs(hz) - 4.0) / 10.0, 0, 1) * 0.18 + 0.06;
      const hBaseTint = phaseProfile ? sampleActColorAtX(phaseProfile, 'hill', xH, worldW3d) : _whiteColor;
      const hCol = hBaseTint.clone().lerp(VALLEY_COOL_ALPINE, valleyBlend);
      batcher.add(
        'hill_mound_striped',
        composeMatrix(xH, hy, hz, 0, (hashUnit(641, idxH, 19) - 0.5) * 0.55, 0, hsX, hsY, hsX * 0.92),
        { color: hCol, castShadow: false, receiveShadow: false }
      );

      // Enriched ridge flank & saddle tree groves (varied cluster heights anchoring sweeping slopes)
      if (hashUnit(641, idxH, 29) > 0.22) {
        const flankSign = idxH % 2 === 0 ? 1 : -1;
        const clusterCount = hashUnit(641, idxH, 31) > 0.32 ? 3 : 2;
        for (let ci = 0; ci < clusterCount; ci++) {
          const offsetFrac = 0.26 + ci * 0.22 + hashUnit(641, idxH, 37 + ci) * 0.12;
          const tx = xH + flankSign * hsX * offsetFrac;
          const slopeY = hy + 1.16 * hsY * Math.max(0.42, 1.0 - offsetFrac * offsetFrac * 0.85) - 0.14;
          const tKey = hasRoundTree && (idxH + ci) % 2 === 0 ? 'tree_round_canopy' : 'pine_tree';
          const ts = (0.74 + hashUnit(641, idxH, 41 + ci) * 0.48) * (ci === 0 ? 1.0 : 0.82);
          const fBaseTint = phaseProfile ? sampleActColorAtX(phaseProfile, 'foliage', tx, worldW3d) : _whiteColor;
          const treeCol = fBaseTint.clone().lerp(VALLEY_COOL_ALPINE, valleyBlend);
          batcher.add(
            tKey,
            composeMatrix(tx, slopeY, hz + 0.18 + ci * 0.14, 0, hashUnit(641, idxH, 43 + ci) * Math.PI * 2, 0, ts, ts, ts),
            { color: treeCol, castShadow: false, receiveShadow: false }
          );
          if (ci === 0 && models.meadow_bush && hashUnit(641, idxH, 47) > 0.42) {
            const bs = 0.82 + hashUnit(641, idxH, 53) * 0.34;
            batcher.add(
              'meadow_bush',
              composeMatrix(tx + flankSign * 0.44, slopeY - 0.08, hz + 0.28, 0, idxH * 1.3, 0, bs, bs * 0.90, bs),
              { color: treeCol, castShadow: false, receiveShadow: true }
            );
          }
        }
      }
      xH += 3.8 + hashUnit(641, idxH, 43) * 2.0;
      idxH++;
    }
  }

  // 3b. Storybook Mossy Limestone Viaduct Arches framing midground canyon waterfall passes!
  if (hasStoneArch) {
    const archXs =
      gapCentersX.length > 0
        ? gapCentersX
        : [worldW3d * 0.25, worldW3d * 0.58, worldW3d * 0.84];
    for (let ai = 0; ai < archXs.length; ai++) {
      const ax = archXs[ai] + (ai % 2 === 0 ? 0.35 : -0.35);
      const az = -4.8 - (ai % 2) * 1.55;
      const asc = 1.55 + (ai % 2) * 0.28;
      const archBase = phaseProfile ? sampleActColorAtX(phaseProfile, 'brick', ax, worldW3d) : _whiteColor;
      const aCol = archBase.clone().lerp(VALLEY_COOL_ALPINE, 0.10 + (ai % 2) * 0.05);
      batcher.add(
        'stone_arch',
        composeMatrix(ax, -2.18, az, 0, (ai % 2 === 0 ? 0.08 : -0.08), 0, asc * 1.08, asc, asc * 0.95),
        { color: aCol, castShadow: false, receiveShadow: true }
      );
    }
  }

  // 3c. Selective Near-Mid Valley Islands (airier spacing so Wonder striped hills & stone arches shine & tris stay < 1.5M!)
  let xI = minX + 1.8;
  let idxI = 0;
  while (xI <= maxX) {
    const tier = idxI % 2;
    const cz =
      tier === 0
        ? -3.9 - hashUnit(613, idxI, 3) * 1.5
        : -6.5 - hashUnit(613, idxI, 5) * 1.8;
    const topY =
      tier === 0
        ? -0.58 + hashUnit(613, idxI, 7) * 1.05
        : -0.22 + hashUnit(613, idxI, 11) * 1.05;
    const widthU = 1.60 + hashUnit(613, idxI, 13) * 0.95;
    const seed = 2100 + idxI * 67;
    const x0 = xI - widthU * 0.5;
    const x1 = xI + widthU * 0.5;
    const valleyBlend = cz <= -3.8 ? clamp((Math.abs(cz) - 3.6) / 7.8, 0, 1) * 0.14 + 0.08 : 0;
    const turfTint = phaseProfile ? sampleActColorAtX(phaseProfile, 'turf', xI, worldW3d) : _whiteColor;
    const foliageTint = phaseProfile ? sampleActColorAtX(phaseProfile, 'foliage', xI, worldW3d) : _whiteColor;
    const vCol = turfTint.clone().lerp(VALLEY_COOL_ALPINE, valleyBlend);
    const vFoliageCol = foliageTint.clone().lerp(VALLEY_COOL_ALPINE, valleyBlend);

    // Sculpted mossy earthen-and-rock floating island bowl under scalloped turf cap
    if (sculptedAccum) {
      const biomeIdx = resolveBiomeIdxAtX(phaseProfile, xI, worldW3d);
      sculptedAccum.addTurf(
        xI,
        buildSculptedTurfCapGeo({
          x0,
          x1,
          topY,
          zCenter: cz,
          scaleZ: 0.92,
          overhangX: 0.04,
          cornerR: 0.22,
          dropScale: 0.84,
          stepFront: 0.36,
          stepBack: 0.48,
          seed,
          phaseProfile,
          worldW3d,
          valleyBlend,
        }),
        { castShadow: false, receiveShadow: true, chunkWidth: BACKDROP_CHUNK_WIDTH }
      );
      sculptedAccum.addCliff(
        xI,
        biomeIdx,
        buildSculptedCliffGeo({
          x0,
          x1,
          surfTopY: topY,
          botY: topY - 0.94,
          floorTopY: topY - 1.0,
          zCenter: cz,
          scaleZ: 0.92,
          cornerR: 0.22,
          kind: 'island',
          stepFront: 0.36,
          stepBack: 0.48,
          seed,
          phaseProfile,
          worldW3d,
          valleyBlend,
        }),
        { castShadow: false, receiveShadow: true, chunkWidth: BACKDROP_CHUNK_WIDTH }
      );
    }

    const treeCount = widthU > 2.25 ? 2 : 1;
    for (let ti = 0; ti < treeCount; ti++) {
      const frac = treeCount === 1 ? 0.5 + (hashUnit(seed, ti, 9) - 0.5) * 0.18 : 0.27 + ti * 0.46;
      const tx = lerp(x0 + 0.28, x1 - 0.28, frac);
      const tz = cz + (hashUnit(seed, ti, 11) - 0.5) * 0.34;
      const ps = 0.86 + hashUnit(seed, ti, 17) * 0.44;
      const treeKey = hasRoundTree && (idxI + ti) % 2 === 1 ? 'tree_round_canopy' : 'pine_tree';
      batcher.add(
        treeKey,
        composeMatrix(
          tx,
          topY + 0.004,
          tz,
          0,
          hashUnit(seed, ti, 13) * Math.PI * 2,
          0,
          ps,
          ps * (0.95 + hashUnit(seed, ti, 19) * 0.20),
          ps
        ),
        { color: vFoliageCol, castShadow: false, receiveShadow: false }
      );
    }

    if (hashUnit(seed, 7, 61) < 0.35) {
      const side = hashUnit(seed, 7, 67) > 0.5 ? 1 : -1;
      const rx = clamp(xI + side * (widthU * (0.26 + hashUnit(seed, 3, 29) * 0.16)), x0 + 0.20, x1 - 0.20);
      const rs = 0.75 + hashUnit(seed, 4, 31) * 0.70;
      batcher.add(
        'pebble',
        composeMatrix(rx, topY + 0.004, cz + (hashUnit(seed, 3, 33) - 0.3) * 0.42, 0, hashUnit(seed, 5, 37) * Math.PI * 2, 0, rs, rs, rs),
        { color: vCol, castShadow: false, receiveShadow: true }
      );
    }
    if (hashUnit(seed, 11, 71) < 0.45) {
      const mKey = hashUnit(seed, 11, 73) > 0.45 ? 'mushroom_tan' : 'mushroom_red';
      const mx = lerp(x0 + 0.22, x1 - 0.22, hashUnit(seed, 11, 79));
      const mz = cz + 0.16 + hashUnit(seed, 11, 83) * 0.24;
      const ms = 0.85 + hashUnit(seed, 11, 89) * 0.32;
      batcher.add(mKey, composeMatrix(mx, topY + 0.004, mz, 0, hashUnit(seed, 11, 97) * Math.PI * 2, 0, ms, ms, ms), {
        color: vCol,
        castShadow: false,
        receiveShadow: true,
      });
    }

    xI += 7.2 + hashUnit(613, idxI, 17) * 2.4;
    idxI++;
  }

  // 4. Multi-Scale Clustered GPU-Animated Cumulus Clouds (~10.8m chunks -> frustum-culled + companion puffs)
  const cloudGroup = new THREE.Group();
  cloudGroup.name = 'DioramaClouds';
  parent.add(cloudGroup);
  const cloudAspectProfiles: Array<[number, number]> = [
    [1.06, 0.92],
    [1.34, 0.78],
    [0.86, 1.14],
  ];

  const cloudSpecs: Array<{
    x: number;
    y: number;
    z: number;
    sx: number;
    sy: number;
    sz: number;
    driftSpeed: number;
    phase: number;
  }> = [];

  let xC = minX - 1.5;
  let idxC = 0;
  while (xC <= maxX + 2.5) {
    const [ax, ay] = cloudAspectProfiles[idxC % cloudAspectProfiles.length];
    const baseS = 0.78 + hashUnit(727, idxC, 11) * 0.56;
    const cy = 3.75 + hashUnit(727, idxC, 7) * 1.55;
    const cz = -9.6 - hashUnit(727, idxC, 3) * 7.2;
    const driftSpeed = 0.10 + hashUnit(727, idxC, 13) * 0.14;
    const phase = hashUnit(727, idxC, 19) * Math.PI * 2;
    cloudSpecs.push({
      x: xC,
      y: cy,
      z: cz,
      sx: baseS * ax,
      sy: baseS * ay,
      sz: baseS,
      driftSpeed,
      phase,
    });
    // Tucked smaller companion cloudlets at varied scale & depth for layered sky rhythm
    if (hashUnit(727, idxC, 29) > 0.34) {
      const subSign = idxC % 2 === 0 ? 1 : -1;
      const subS = baseS * (0.48 + hashUnit(727, idxC, 31) * 0.24);
      cloudSpecs.push({
        x: xC + subSign * (1.05 + hashUnit(727, idxC, 37) * 0.75),
        y: cy + (hashUnit(727, idxC, 41) - 0.55) * 0.52,
        z: cz + (idxC % 2 === 0 ? 1.15 : -1.25),
        sx: subS * 1.15,
        sy: subS * 0.86,
        sz: subS,
        driftSpeed,
        phase,
      });
    }
    xC += 5.1 + hashUnit(727, idxC, 23) * 2.6;
    idxC++;
  }

  if (cloudSpecs.length > 0) {
    const usedFallbackCloud = !models.cloud_puff;
    const cloudProto = models.cloud_puff || createFallbackModel('cloud_puff');
    cloudProto.updateMatrixWorld(true);

    let cloudSrcMesh: THREE.Mesh | null = null;
    cloudProto.traverse((c: any) => {
      if (!cloudSrcMesh && c.isMesh && c.geometry) cloudSrcMesh = c;
    });
    if (cloudSrcMesh) {
      const src = cloudSrcMesh as THREE.Mesh;
      const localMat = src.matrixWorld.clone();
      if (usedFallbackCloud) {
        disposables.push(src.geometry);
        if (Array.isArray(src.material)) disposables.push(...src.material);
        else if (src.material) disposables.push(src.material);
      }

      // Bin clouds into spatial chunks aligned to the Z=-12 backdrop frustum so off-screen clouds frustum-cull cleanly
      const byBin = new Map<number, typeof cloudSpecs>();
      for (let i = 0; i < cloudSpecs.length; i++) {
        const sp = cloudSpecs[i];
        const bin = Math.floor((sp.x - BACKDROP_CHUNK_ORIGIN_X) / BACKDROP_CHUNK_WIDTH);
        let list = byBin.get(bin);
        if (!list) {
          list = [];
          byBin.set(bin, list);
        }
        list.push(sp);
      }
      const sortedBins = [...byBin.entries()].sort((a, b) => a[0] - b[0]);
      const chunks: Array<typeof cloudSpecs> = [];
      for (let bi = 0; bi < sortedBins.length; bi++) {
        const list = sortedBins[bi][1];
        if (list.length <= 1 && chunks.length > 0) {
          chunks[chunks.length - 1].push(...list);
        } else if (list.length <= 1 && bi + 1 < sortedBins.length) {
          sortedBins[bi + 1][1].unshift(...list);
        } else {
          chunks.push(list);
        }
      }

      const driftAmp = 1.55;
      for (let ci = 0; ci < chunks.length; ci++) {
        const chunk = chunks[ci];
        const chunkGeo = src.geometry.clone();
        const animArr = new Float32Array(chunk.length * 4);
        for (let i = 0; i < chunk.length; i++) {
          animArr[i * 4] = chunk[i].driftSpeed;
          animArr[i * 4 + 1] = chunk[i].phase;
          animArr[i * 4 + 2] = driftAmp;
          animArr[i * 4 + 3] = 0;
        }
        chunkGeo.setAttribute('aCloudAnim', new THREE.InstancedBufferAttribute(animArr, 4));

        const cloudInst = new THREE.InstancedMesh(chunkGeo, src.material, chunk.length);
        cloudInst.name = `Inst_DioramaClouds_${ci}`;
        cloudInst.castShadow = false;
        cloudInst.receiveShadow = false;
        cloudInst.frustumCulled = true;

        for (let i = 0; i < chunk.length; i++) {
          const sp = chunk[i];
          composeMatrixInto(_tmpMat, sp.x, sp.y, sp.z, 0, 0, 0, sp.sx, sp.sy, sp.sz);
          _tmpMat.multiply(localMat);
          cloudInst.setMatrixAt(i, _tmpMat);
        }
        cloudInst.instanceMatrix.needsUpdate = true;
        cloudInst.computeBoundingSphere();
        if (cloudInst.boundingSphere) {
          cloudInst.boundingSphere.radius += driftAmp + 1.8;
        }
        cloudGroup.add(cloudInst);
        disposables.push(chunkGeo, cloudInst);
      }

      // Single lightweight uniform handle in `clouds` so `updateWorldClouds` updates 1 float with 0 CPU/GPU uploads!
      const cloudController = new THREE.Object3D();
      cloudController.name = 'CloudShaderTimeHandle';
      cloudController.userData = { cloudTimeUniform };
      clouds.push(cloudController);
    }
  }
}

// ---- Per-Frame Living World Updaters ----------------------------------------

export function updateWorldClouds(
  clouds: THREE.Object3D[] | null | undefined,
  _dt: number,
  elapsed = 0
): void {
  if (!Array.isArray(clouds) || clouds.length === 0) return;
  const t = Number.isFinite(elapsed) ? elapsed : 0;
  for (let i = 0; i < clouds.length; i++) {
    const cld = clouds[i];
    const uTime = cld?.userData?.cloudTimeUniform as { value: number } | undefined;
    if (uTime) {
      uTime.value = t;
    }
  }
}

export function updateFoliagePlayer(
  worldHandles: SandboxWorldHandle | WorldFoliageHandles | null | undefined,
  x: number,
  y: number,
  z: number,
  speed = 0,
  vx?: number,
  vy?: number
): void {
  const handles = (worldHandles as SandboxWorldHandle)?.foliageHandles || (worldHandles as WorldFoliageHandles);
  if (!handles?.playerUniform) return;
  const pu = handles.playerUniform.value;
  const pv = handles.playerVelUniform?.value;
  const tx = Number.isFinite(x) ? x : -999;
  const ty = Number.isFinite(y) ? y : -999;
  const tz = Number.isFinite(z) ? z : 0;
  const sp = Number.isFinite(speed) ? Math.abs(speed) : 0;
  // Smooth spring follow + damped directional velocity wake for Wonder meadow rustle
  if (pu.x < -500) {
    pu.set(tx, ty, tz, sp);
    if (pv) pv.set(0, 0, 0);
  } else {
    const rawVx = typeof vx === 'number' && Number.isFinite(vx) ? vx : (tx - pu.x) * 14.0;
    const rawVy = typeof vy === 'number' && Number.isFinite(vy) ? vy : (ty - pu.y) * 14.0;
    pu.x += (tx - pu.x) * 0.32;
    pu.y += (ty - pu.y) * 0.32;
    pu.z += (tz - pu.z) * 0.32;
    pu.w += (sp - pu.w) * 0.25;
    if (pv) {
      const targetWake = clamp(Math.hypot(rawVx, rawVy) * 0.32 + sp * 0.18, 0, 1.5);
      pv.x += (clamp(rawVx, -6, 6) - pv.x) * 0.22;
      pv.y += (clamp(rawVy, -6, 6) - pv.y) * 0.22;
      pv.z += (targetWake - pv.z) * 0.18;
    }
    sharedInteractionField.stampPlayer(tx, ty, tz, sp, rawVx, rawVy, 1 / 60);
  }
}

export function triggerFoliageImpulse(
  worldHandles: SandboxWorldHandle | WorldFoliageHandles | null | undefined,
  x3: number,
  y3: number,
  z3 = FRONT_LANE_Z,
  strength = 1.0
): void {
  const handles = (worldHandles as SandboxWorldHandle)?.foliageHandles || (worldHandles as WorldFoliageHandles);
  if (!handles?.impulseUniform) return;
  const s = clamp(Number.isFinite(strength) ? strength : 1.0, 0.1, 1.5);
  handles.impulseUniform.value.set(
    Number.isFinite(x3) ? x3 : 0,
    Number.isFinite(y3) ? y3 : 1,
    Number.isFinite(z3) ? z3 : FRONT_LANE_Z,
    s
  );
  sharedInteractionField.stampImpulse(
    Number.isFinite(x3) ? x3 : 0,
    Number.isFinite(z3) ? z3 : FRONT_LANE_Z,
    2.4 * s,
    s
  );
}

export function updateWorldFoliage(
  worldHandles: SandboxWorldHandle | WorldFoliageHandles | null | undefined,
  t: number
): void {
  if (!worldHandles) return;
  const time = Number.isFinite(t) ? t : 0;
  const handles = (worldHandles as SandboxWorldHandle).foliageHandles || (worldHandles as WorldFoliageHandles);
  const dt = Math.max(0, Math.min(0.1, time - (handles.prevWindTime ?? time)));
  handles.prevWindTime = time;
  if (handles.windUniform) {
    handles.windUniform.value = time;
  }
  if (handles.impulseUniform && handles.impulseUniform.value.w > 0) {
    handles.impulseUniform.value.w = Math.max(0, handles.impulseUniform.value.w - dt * 1.85);
  }
  const pu = handles.playerUniform?.value;
  if (Array.isArray(handles.swayingVines)) {
    const vineCullX = pu && pu.x > -500 ? pu.x : null;
    for (let i = 0; i < handles.swayingVines.length; i++) {
      const vine = handles.swayingVines[i];
      if (!vine) continue;
      if (vineCullX !== null && Math.abs(vine.position.x - vineCullX) > 22.0) continue;
      const ud = vine.userData || {};
      const phase = ud.swayPhase || 0;
      const amp = ud.swayAmp || 0.032;
      let targetPush = 0;
      if (pu && pu.x > -500) {
        const dx = vine.position.x - pu.x;
        const dy = (ud.midY ?? vine.position.y) - pu.y;
        const dist = Math.hypot(dx, dy * 0.65);
        if (dist < 0.85) {
          targetPush = Math.sign(dx || 1) * (1.0 - dist / 0.85) * 0.14;
        }
      }
      ud.pushAngle = (ud.pushAngle || 0) + (targetPush - (ud.pushAngle || 0)) * 0.18;
      const gust = 0.85 + 0.30 * Math.sin(time * 0.6 + phase * 0.5);
      vine.rotation.z =
        (Math.sin(time * 1.85 + phase) * amp +
        Math.sin(time * 3.1 + phase * 1.7) * (amp * 0.35)) * gust +
        ud.pushAngle;
      vine.rotation.y = Math.sin(time * 1.15 + phase) * 0.065 + ud.pushAngle * 0.35;
    }
  }
  if (Array.isArray(handles.mistMaterials)) {
    for (let i = 0; i < handles.mistMaterials.length; i++) {
      const mat = handles.mistMaterials[i];
      if (mat?.uniforms?.uTime) mat.uniforms.uTime.value = time;
    }
  }
}

const _spPos = new THREE.Vector3();
const _spScale = new THREE.Vector3();
const _spEuler = new THREE.Euler();
const _spQuat = new THREE.Quaternion();
const _spMat = new THREE.Matrix4();

function stepSetpieces(
  setpieces: SetpieceState | null | undefined,
  t: number,
  lastState: { prevT: number | null },
  scene?: THREE.Scene | null,
  focusXArg?: number | null,
  cullHalfWidth?: number
): void {
  if (!setpieces) return;
  const time = Number.isFinite(t) ? t : 0;
  const dt = lastState.prevT === null ? 0.016 : clamp(time - lastState.prevT, 0, 0.05);
  lastState.prevT = time;
  const focusX =
    typeof focusXArg === 'number' && Number.isFinite(focusXArg) && focusXArg > -500 ? focusXArg : null;
  const baseCull =
    typeof cullHalfWidth === 'number' && Number.isFinite(cullHalfWidth)
      ? Math.max(14.0, cullHalfWidth)
      : 14.0;
  const wheelCullDist = Math.max(22.0, baseCull + 6.0);
  const butterflyCullDist = Math.max(20.0, baseCull + 5.0);

  // Spinning valley waterwheels (skip off-screen wheels for lower CPU!)
  for (let i = 0; i < setpieces.waterwheels.length; i++) {
    const w = setpieces.waterwheels[i];
    const isNear = focusX === null || Math.abs(w.node.position.x - focusX) <= wheelCullDist;
    w.node.visible = isNear;
    if (isNear) w.node.rotation.z = -time * w.speed;
  }
  // Bobbing water-gap lilypads (vertical bob only — never rotate instanced group around world origin!)
  const lilyCullDist = Math.max(22.0, baseCull + 6.0);
  for (let i = 0; i < setpieces.lilypads.length; i++) {
    const p = setpieces.lilypads[i];
    if (focusX !== null && (focusX < p.minX - lilyCullDist || focusX > p.maxX + lilyCullDist)) continue;
    p.node.position.y = p.baseY + Math.sin(time * 2.4 + p.phase) * 0.014;
  }
  // Fluttering valley butterflies (lemniscate flight path; skip off-screen mixer skinning for lower CPU!)
  for (let i = 0; i < setpieces.butterflies.length; i++) {
    const b = setpieces.butterflies[i];
    const { cx, cy, cz, phase, wingL, wingR } = b.userData;
    const isNear = focusX === null || Math.abs(cx - focusX) <= butterflyCullDist;
    b.visible = isNear;
    if (!isNear) continue;
    if (setpieces.butterflyMixers[i]) {
      setpieces.butterflyMixers[i].update(dt);
    }
    const a = time * 0.72 + phase;
    const nx = cx + Math.sin(a) * 1.15;
    const ny = cy + Math.sin(a * 2.0) * 0.34;
    const nz = cz + Math.cos(a) * 0.45;
    const dx = Math.cos(a) * 1.15;
    b.position.set(nx, ny, nz);
    b.rotation.y = dx >= 0 ? 0.35 : Math.PI - 0.35;
    if (wingL && wingR) {
      const flap = Math.sin(time * 16.0 + phase * 3.0) * 0.92;
      wingL.rotation.y = flap;
      wingR.rotation.y = -flap;
    }
  }
  // Sync Pixar FluffyGrassShells, MeadowFloraCards, WaterfallPlungeFoam & GroundContactAO with active Lighting Preset & Whimsy Mode (zero allocs!)
  const wonderW =
    typeof scene?.userData?.getWonderMode === 'function'
      ? Number(scene.userData.getWonderMode()) || 0
      : 0;
  const presetKey = extractLightingPresetKey(scene?.userData?.lightingPreset);
  const presetChanged = presetKey !== setpieces.lastSyncedPreset;
  if (presetChanged) {
    setpieces.lastSyncedPreset = presetKey;
  }
  const activePreset = presetChanged ? LIGHTING_PRESETS[presetKey] || LIGHTING_PRESETS.sunny : null;
  const moodWarmthVal = getLightingMoodWarmth(presetKey);

  if (setpieces.grassShellMat) {
    const gu = setpieces.grassShellMat.uniforms;
    gu.uWonderMode.value = wonderW;
    if (activePreset) {
      gu.uSunDir.value
        .set(activePreset.sun.offset[0], activePreset.sun.offset[1], activePreset.sun.offset[2])
        .normalize();
      gu.uSunColor.value.set(activePreset.sun.color);
      gu.uShadowTint.value.set(activePreset.hemi.sky);
      gu.uWarmRim.value.set(activePreset.warmRim.color);
      gu.uMoodWarmth.value = moodWarmthVal;
    }
  }
  if (setpieces.floraCardsMat) {
    const fu = setpieces.floraCardsMat.uniforms;
    fu.uWonderMode.value = wonderW;
    if (activePreset) {
      fu.uSunColor.value.set(activePreset.sun.color);
      fu.uShadowTint.value.set(activePreset.hemi.sky);
      fu.uWarmRim.value.set(activePreset.warmRim.color);
      fu.uMoodWarmth.value = moodWarmthVal;
    }
  }
  if (setpieces.plungeFoamMat) {
    const pu = setpieces.plungeFoamMat.uniforms;
    pu.uWonderMode.value = wonderW;
    if (activePreset) {
      pu.uMoodWarmth.value = moodWarmthVal;
    }
  }
  if (setpieces.contactAoMat) {
    setpieces.contactAoMat.uniforms.uWonderMode.value = wonderW;
  }
  if (setpieces.thermalTextures.length > 0) {
    setpieces.thermalTextures[0].offset.y = -time * 0.92;
  }
  for (let i = 0; i < setpieces.pinwheels.length; i++) {
    const pw = setpieces.pinwheels[i];
    const isNear = focusX === null || Math.abs(pw.node.position.x - focusX) <= wheelCullDist;
    pw.node.visible = isNear;
    if (isNear) pw.rotor.rotation.z = -time * pw.speed;
  }
  if (setpieces.skyLanternBatch) {
    const { mesh, items } = setpieces.skyLanternBatch;
    let dirty = false;
    for (let i = 0; i < items.length; i++) {
      const ln = items[i];
      if (focusX !== null && Math.abs(ln.x - focusX) > wheelCullDist) continue;
      _spMat.compose(
        _spPos.set(ln.x, ln.baseY + Math.sin(time * 1.15 + ln.phase) * ln.amp, ln.z),
        _spQuat.identity(),
        _spScale.setScalar(ln.scale),
      );
      mesh.setMatrixAt(i, _spMat);
      dirty = true;
    }
    if (dirty) mesh.instanceMatrix.needsUpdate = true;
  }
  if (setpieces.orreryBatch) {
    const { mesh, items } = setpieces.orreryBatch;
    let dirty = false;
    for (let i = 0; i < items.length; i++) {
      const or = items[i];
      if (focusX !== null && Math.abs(or.x - focusX) > wheelCullDist) continue;
      _spEuler.set(0, 0, -time * or.speed);
      _spQuat.setFromEuler(_spEuler);
      _spMat.compose(_spPos.set(or.x, or.y, or.z), _spQuat, _spScale.setScalar(or.scale));
      mesh.setMatrixAt(i, _spMat);
      dirty = true;
    }
    if (dirty) mesh.instanceMatrix.needsUpdate = true;
  }
  for (let i = 0; i < setpieces.windRibbons.length; i++) {
    const wr = setpieces.windRibbons[i];
    if (wr.scrollX !== 0) {
      wr.tex.offset.x = (wr.tex.offset.x + dt * wr.scrollX) % 1;
    } else {
      wr.tex.offset.x = Math.sin(time * 2.2 + i * 1.7) * 0.04;
    }
    if (wr.scrollY !== 0) wr.tex.offset.y = (wr.tex.offset.y + dt * wr.scrollY) % 1;
  }
  const castleCullDist = Math.max(20.0, baseCull + 6.0);
  if (setpieces.torchFlameBatch) {
    const { mesh, items } = setpieces.torchFlameBatch;
    let dirty = false;
    for (let i = 0; i < items.length; i++) {
      const it = items[i];
      if (focusX !== null && Math.abs(it.x - focusX) > castleCullDist) continue;
      const pulse = 0.88 + Math.sin(time * 9.5 + it.phase) * 0.14 + Math.cos(time * 15.2 + it.phase * 1.7) * 0.07;
      _spMat.compose(
        _spPos.set(it.x, it.y, it.z),
        _spQuat.identity(),
        _spScale.set(it.s * (0.94 + pulse * 0.08), it.s * pulse, it.s * (0.94 + pulse * 0.08)),
      );
      mesh.setMatrixAt(i, _spMat);
      dirty = true;
    }
    if (dirty) mesh.instanceMatrix.needsUpdate = true;
  }
  if (setpieces.castleBannerBatch) {
    const { mesh, items } = setpieces.castleBannerBatch;
    let dirty = false;
    for (let i = 0; i < items.length; i++) {
      const it = items[i];
      if (focusX !== null && Math.abs(it.x - focusX) > castleCullDist) continue;
      _spEuler.set(Math.sin(time * 1.65 + it.phase) * 0.055, 0, Math.cos(time * 1.2 + it.phase * 0.8) * 0.025);
      _spQuat.setFromEuler(_spEuler);
      _spMat.compose(_spPos.set(it.x, it.y, it.z), _spQuat, _spScale.setScalar(it.s));
      mesh.setMatrixAt(i, _spMat);
      dirty = true;
    }
    if (dirty) mesh.instanceMatrix.needsUpdate = true;
  }

  // Drifting golden sunlit pollen + sakura blossoms (GPU vertex-shader animated -> 0 gl.bufferSubData/frame!)
  if (setpieces.petalMesh) {
    setpieces.petalTimeUniform.value = time;
    setpieces.petalWonderUniform.value = wonderW;
    if (setpieces.petalMat && Math.abs(wonderW - setpieces.lastPetalWonder) > 0.0005) {
      setpieces.lastPetalWonder = wonderW;
      setpieces.petalMat.opacity = 0.76 + wonderW * 0.22;
      setpieces.petalMat.color.setRGB(
        1.0 + wonderW * 0.32,
        0.96 + wonderW * 0.68,
        0.94 + wonderW * 0.96
      );
    }
  }
}

// ---- Public Entry Point -----------------------------------------------------

export async function buildSandboxWorld(
  scene: THREE.Scene | null,
  level: LevelData,
  gltfLoader?: GLTFLoader | null,
  texLoader?: THREE.TextureLoader | null
): Promise<SandboxWorldHandle> {
  const activeGltfLoader = (gltfLoader as any)?.dracoLoader
    ? (gltfLoader as GLTFLoader)
    : createSharedGltfLoader();
  const activeTexLoader = texLoader || new THREE.TextureLoader();

  const disposables: Disposable[] = [];
  const phaseProfile = buildPhaseVisualProfile(level);
  if (scene) {
    scene.userData.biomeId = phaseProfile.biomeId;
    scene.userData.worldBuildToken = Number(scene.userData.worldBuildToken ?? 0) + 1;
  }
  const needsLeafPbr =
    phaseProfile.biomeId === 'canopy_glade' ||
    Boolean((level?.platforms || []).some((p) => p?.material === 'leaf'));
  const needsLavaCrustPbr =
    phaseProfile.biomeId === 'magma_basalt' ||
    Boolean((level?.platforms || []).some((p) => p?.material === 'lava_crust'));
  const needsCloudPbr =
    phaseProfile.biomeId === 'cloudspire_skyway' ||
    Boolean((level?.platforms || []).some((p) => p?.material === 'cloud'));
  const needsCastlePbr =
    phaseProfile.biomeId === 'obsidian_keep' ||
    Boolean((level?.platforms || []).some((p) => p?.material === 'brick'));
  const needsGlacierPbr =
    phaseProfile.biomeId === 'frostbite_glacier' ||
    Boolean((level?.platforms || []).some((p) => p?.material === 'ice' || p?.material === 'snow'));
  const needsWhimsyPbr =
    phaseProfile.biomeId === 'starlight_whimsy' ||
    Boolean((level?.platforms || []).some((p) => p?.material === 'starlight'));
  const [{ textures, acquiredKeys: acquiredTexKeys }, { models, animations, acquiredUrls: acquiredGltfUrls, vaultModelKeys }] = await Promise.all([
    loadClayTextures(activeTexLoader, phaseProfile.biomeId, needsLeafPbr, needsLavaCrustPbr, needsCloudPbr, needsCastlePbr, needsGlacierPbr, needsWhimsyPbr),
    loadWorldModels(activeGltfLoader, level, phaseProfile.biomeId),
  ]);

  const windUniform = { value: 0 };
  const cloudTimeUniform = { value: 0 };
  const playerUniform = { value: new THREE.Vector4(-999, -999, 0, 0) };
  const playerVelUniform = { value: new THREE.Vector3(0, 0, 0) };
  const impulseUniform = { value: new THREE.Vector4(-999, -999, 0, 0) };
  const swayingVines: THREE.Group[] = [];
  const mistMaterials: THREE.ShaderMaterial[] = [];

  const worldWPx = worldWidthPx(level);
  const worldW3d = wsize(worldWPx);
  const gapIntervals = computeGapIntervals(level?.floor_gaps, worldWPx);
  const waterGapUniforms = createWaterGapUniforms(
    gapIntervals.map((g) => (wx(g.a) + wx(g.b)) * 0.5)
  );

  const floorTopY = wy(FLOOR_Y);
  const floorBrickBaseY = floorTopY - GRASS_CAP_TOP_OFFSET - 0.04 - 1.0;

  enhanceCloudPrototype(models.cloud_puff, textures, cloudTimeUniform);
  enhanceMountainPrototype(models.mountain_alpine, textures);
  enhancePropPrototype(models.grass_tuft, textures, {
    windUniform,
    playerUniform,
    playerVelUniform,
    impulseUniform,
    windOpts: { height: 0.25, amp: 0.028, freq: 2.35, reactive: true },
    allowDoubleSide: true,
  });
  enhancePropPrototype(models.flower_cluster, textures, {
    windUniform,
    playerUniform,
    playerVelUniform,
    impulseUniform,
    windOpts: { height: 0.28, amp: 0.022, freq: 2.15, reactive: true },
    allowDoubleSide: true,
  });
  enhancePropPrototype(models.meadow_bush, textures, {
    windUniform,
    playerUniform,
    playerVelUniform,
    impulseUniform,
    windOpts: { height: 0.52, amp: 0.016, freq: 1.75, reactive: true },
    pbrKind: 'foliage',
  });
  enhancePropPrototype(models.fg_fern_frond, textures, {
    windUniform,
    playerUniform,
    playerVelUniform,
    impulseUniform,
    windOpts: { height: 0.88, amp: 0.036, freq: 1.55, reactive: false },
    allowDoubleSide: true,
  });
  enhancePropPrototype(models.pine_tree, textures, {
    windUniform,
    playerUniform,
    playerVelUniform,
    impulseUniform,
    windOpts: { height: 1.38, amp: 0.048, freq: 1.35, reactive: false },
    useBackdropClay: true,
  });
  enhancePropPrototype(models.tree_round_canopy, textures, {
    windUniform,
    playerUniform,
    playerVelUniform,
    impulseUniform,
    windOpts: { height: 1.44, amp: 0.042, freq: 1.45, reactive: false },
    pbrKind: 'foliage',
    useBackdropClay: true,
  });
  enhancePropPrototype(models.mushroom_tan, textures, {
    windUniform,
    playerUniform,
    playerVelUniform,
    impulseUniform,
    windOpts: { height: 0.24, amp: 0.008, freq: 1.85, reactive: true },
    thicknessSss: 0.82,
    sssColor: '#FFD478',
    sssHueMode: 'all',
    microDetailScale: 0.24,
    clearcoat: 0.26,
  });
  enhancePropPrototype(models.mushroom_red, textures, {
    windUniform,
    playerUniform,
    playerVelUniform,
    impulseUniform,
    windOpts: { height: 0.24, amp: 0.008, freq: 1.95, reactive: true },
    thicknessSss: 0.82,
    sssColor: '#FF7E42',
    sssHueMode: 'all',
    microDetailScale: 0.24,
    clearcoat: 0.26,
  });
  if (models.hill_mound_striped) {
    models.hill_mound_striped.traverse((c: any) => {
      if (!c.isMesh) return;
      const geom = c.geometry as THREE.BufferGeometry;
      promoteBakedAoAttribute(geom);
      ensureWhiteVertexColors(geom);
      const prevMat = c.material;
      const mat = createBackdropClayMaterial({
        mode: 'hill',
        color: '#FFFFFF',
        map: textures.feltWoolAlbedo || null,
        normalMap: textures.feltWoolNormal || null,
        normalScale: 0.85,
        wrap: 0.42,
        shadowTint: '#5EC4EC',
        shadowTintStrength: 0.14,
        rimColor: '#F8F4C4',
        coolRimColor: '#A6E6FF',
        rimStrength: 0.28,
        rimPower: 2.1,
        envFill: 0.16,
        charlieSheen: 0.72,
        charlieTint: '#E6FBC4',
      });
      mat.name = 'WonderHillMound';
      c.material = mat;
      if (prevMat && prevMat !== mat) prevMat.dispose?.();
    });
  }
  enhancePropPrototype(models.stone_arch, textures, { pbrKind: 'stone', usePbrAlbedo: true });
  enhancePropPrototype(models.waterfall_rocks, textures, { pbrKind: 'boulder', usePbrAlbedo: false });
  enhancePropPrototype(models.pebble, textures, { pbrKind: 'boulder', usePbrAlbedo: false });
  enhancePropPrototype(models.ladder_rung, textures, { pbrKind: 'wood', usePbrAlbedo: true });
  enhancePropPrototype(models.ladder_rail_post, textures, { pbrKind: 'wood', usePbrAlbedo: true });
  enhancePropPrototype(models.wooden_fence, textures, { pbrKind: 'wood', usePbrAlbedo: true });
  enhancePropPrototype(models.signpost, textures, { pbrKind: 'hero_atlas', atlasDisableVertexColors: true });
  enhancePropPrototype(models.waterwheel, textures, {
    pbrKind: 'hero_atlas',
    atlasDisableVertexColors: true,
    useBackdropClay: true,
  });
  enhancePropPrototype(models.bridge_anchor_bracket, textures, { pbrKind: 'wood', usePbrAlbedo: false });
  enhancePropPrototype(models.rope_segment, textures, { pbrKind: 'hero_atlas', atlasDisableVertexColors: false });
  for (const optKey of ['lilypad', 'vine_segment']) {
    enhancePropPrototype(models[optKey], textures, { allowDoubleSide: true });
  }

  // Procedural clay-shaded diorama landmarks, upper DoF framing boughs, spillway chutes,
  // structural hazard anchors, molten ember bedrock & hero_props_atlas storytelling vignettes (0 new shaders!)
  const worldAssetManifest = getBiomeAssetManifest(phaseProfile.biomeId);
  models.fg_bough_drape = buildForegroundBoughProto();
  enhancePropPrototype(models.fg_bough_drape, textures, {
    windUniform,
    playerUniform,
    playerVelUniform,
    impulseUniform,
    windOpts: { height: 0.90, amp: 0.025, freq: 1.25, reactive: false },
  });
  if (worldAssetManifest.usesMeadowLandmarks) {
    models.spillway_culvert = buildSpillwayCulvertProto();
    enhancePropPrototype(models.spillway_culvert, textures, { pbrKind: 'stone', usePbrAlbedo: true });
    models.timber_mill_gable = buildTimberMillGableProto();
    enhancePropPrototype(models.timber_mill_gable, textures, { pbrKind: 'wood', usePbrAlbedo: true });
    models.log_pile = buildLogPileProto();
    enhancePropPrototype(models.log_pile, textures, { pbrKind: 'wood', usePbrAlbedo: true });
    const belfryProtos = buildSpireBelfryProto();
    models.spire_belfry = belfryProtos.brick;
    models.spire_belfry_stone = belfryProtos.stone;
    enhancePropPrototype(models.spire_belfry, textures, { pbrKind: 'terracotta', usePbrAlbedo: true });
    enhancePropPrototype(models.spire_belfry_stone, textures, { pbrKind: 'stone', usePbrAlbedo: true });
    const shrineProtos = buildShrinePortalProto();
    models.shrine_portal = shrineProtos.stone;
    models.shrine_portal_rune = shrineProtos.rune;
    enhancePropPrototype(models.shrine_portal, textures, { pbrKind: 'stone', usePbrAlbedo: true });
    enhancePropPrototype(models.shrine_portal_rune, textures);
    const viaductProtos = buildViaductFinaleProtos();
    models.viaduct_arch_finale = viaductProtos.arch;
    models.viaduct_stair_trim = viaductProtos.trim;
    enhancePropPrototype(models.viaduct_arch_finale, textures, { pbrKind: 'stone', usePbrAlbedo: true });
    enhancePropPrototype(models.viaduct_stair_trim, textures, { pbrKind: 'stone', usePbrAlbedo: true });
    const vignetteProtos = buildStoryVignetteProtos();
    models.story_crate = vignetteProtos.crate;
    models.story_barrel = vignetteProtos.barrel;
    models.story_lantern = vignetteProtos.lantern;
    models.story_lantern_glow = vignetteProtos.lanternGlow;
    enhancePropPrototype(models.story_crate, textures, { pbrKind: 'hero_atlas', atlasDisableVertexColors: false });
    enhancePropPrototype(models.story_barrel, textures, { pbrKind: 'hero_atlas', atlasDisableVertexColors: false });
    enhancePropPrototype(models.story_lantern, textures, { pbrKind: 'hero_atlas', atlasDisableVertexColors: false });
    enhancePropPrototype(models.story_lantern_glow, textures);
  }
  models.axe_cantilever = buildAxeCantileverProto();
  enhancePropPrototype(models.axe_cantilever, textures, { pbrKind: 'wood', usePbrAlbedo: true });
  models.axe_gantry = buildAxeGantryProto();
  enhancePropPrototype(models.axe_gantry, textures, { pbrKind: 'wood', usePbrAlbedo: true });
  models.spike_hanger = buildSpikeHangerProto();
  enhancePropPrototype(models.spike_hanger, textures, { pbrKind: 'stone', usePbrAlbedo: false });
  const emberProtos = buildEmberBedrockProtos();
  models.ember_bedrock = emberProtos.rock;
  models.ember_bedrock_glow = emberProtos.glow;
  enhancePropPrototype(models.ember_bedrock, textures, { pbrKind: 'boulder', usePbrAlbedo: true });
  enhancePropPrototype(models.ember_bedrock_glow, textures);

  const isMagmaBiome = phaseProfile.biomeId === 'magma_basalt';
  const isCanopyBiomeGlobal = phaseProfile.biomeId === 'canopy_glade';
  const isSkywayBiome = phaseProfile.biomeId === 'cloudspire_skyway';
  const isObsidianBiome = phaseProfile.biomeId === 'obsidian_keep';
  const isGlacierBiome = phaseProfile.biomeId === 'frostbite_glacier';
  const isWhimsyBiome = phaseProfile.biomeId === 'starlight_whimsy';
  let whimsyOrreryProto: WhimsyProtoPair | null = null;
  const whimsyOrreryAnchors: Array<{ x: number; y: number; z: number; scale: number }> = [];
  const localLightAnchors: LocalLightDescriptor[] = [];
  if (isCanopyBiomeGlobal) {
    models.canopy_arch_tree = buildCanopyArchTreeProto(textures, windUniform);
    models.canopy_overstory_bough = buildCanopyOverstoryBoughProto(textures, windUniform);
    models.canopy_distant_grove = buildCanopyDistantGroveProto(textures);
    models.canopy_understory_ridge = buildCanopyUnderstoryRidgeProto(textures);
    models.canopy_moss_boulder = buildCanopyMossBoulderProto(textures);
    models.canopy_creeping_root = buildCanopyCreepingRootProto(textures);
    models.canopy_fern_cluster = buildCanopyForegroundFernProto(windUniform);
    models.canopy_woodland_arch = buildCanopyWoodlandArchProto(textures, windUniform);
  }
  if (isMagmaBiome) {
    const wrapProto = (pair: MagmaProtoPair, name: string): THREE.Group => {
      const grp = new THREE.Group();
      grp.name = name;
      const mesh = new THREE.Mesh(pair.geometry, pair.material);
      mesh.userData.excludeFromAO = false;
      grp.add(mesh);
      return grp;
    };
    models.volcanic_caldera_peak = wrapProto(buildVolcanicCalderaPeakProto(textures, windUniform), 'VolcanicCalderaPeak');
    models.volcanic_basalt_ridge = wrapProto(buildVolcanicBasaltRidgeProto(textures, windUniform), 'VolcanicBasaltRidge');
    models.obsidian_crystal = wrapProto(buildObsidianCrystalProto(windUniform), 'ObsidianCrystal');
    models.lava_vent_chimney = wrapProto(buildLavaVentChimneyProto(textures, windUniform), 'LavaVentChimney');
    models.charred_stump = wrapProto(buildCharredStumpProto(textures, windUniform), 'CharredStump');
    models.basalt_rune_arch = wrapProto(buildBasaltRuneArchProto(textures, windUniform), 'BasaltRuneArch');
    models.volcanic_axe_arch = wrapProto(buildVolcanicAxeArchProto(textures, windUniform), 'VolcanicAxeArch');
    models.volcanic_boulder = wrapProto(buildVolcanicBoulderProto(textures, windUniform), 'VolcanicBoulder');
    models.volcanic_cliff_outcrop = wrapProto(buildVolcanicCliffOutcropProto(textures, windUniform), 'VolcanicCliffOutcrop');
    models.scorched_tuft = wrapProto(buildScorchedTuftProto(windUniform), 'ScorchedTuft');
    // Tint sky clouds smoky warm volcanic ash
    if (models.cloud_puff) {
      models.cloud_puff.traverse((c: any) => {
        if (c.isMesh && c.material?.uniforms?.uColor) {
          c.material.uniforms.uColor.value.set('#8F7870');
          if (c.material.uniforms.uEmissive) {
            c.material.uniforms.uEmissive.value.set('#6A3B2A');
          }
        } else if (c.isMesh && c.material?.color?.set) {
          c.material.color.set('#8F7870');
        }
      });
    }
  }
  if (isSkywayBiome) {
    const wrapSkyProto = (pair: CloudspireProtoPair, name: string): THREE.Group => {
      const grp = new THREE.Group();
      grp.name = name;
      const mesh = new THREE.Mesh(pair.geometry, pair.material);
      mesh.userData.excludeFromAO = name === 'SkyCloudBank' || name === 'SkyLanternKite';
      grp.add(mesh);
      return grp;
    };
    models.sky_cloud_bank = wrapSkyProto(buildSkyCloudBankProto(textures), 'SkyCloudBank');
    models.sky_isle_bg = wrapSkyProto(buildSkyIsleBgProto(textures), 'SkyIsleBg');
    models.sky_ruin_pillar = wrapSkyProto(buildSkyRuinPillarProto(textures), 'SkyRuinPillar');
    models.sky_lantern_kite = wrapSkyProto(buildFloatingLanternKiteProto(), 'SkyLanternKite');
    models.cloud_arch = wrapSkyProto(buildCloudArchProto(textures), 'CloudArch');
  }
  let obsidianFlameProto: ObsidianProtoPair | null = null;
  let obsidianBannerProto: ObsidianProtoPair | null = null;
  const obsidianTorchAnchors: Array<{ x: number; y: number; z: number; s: number }> = [];
  const obsidianBannerAnchors: Array<{ x: number; y: number; z: number; s: number }> = [];
  let obsidianGoalPos: { x: number; y: number } | null = null;
  if (isObsidianBiome) {
    const wrapObsidianProto = (pair: ObsidianProtoPair, name: string): THREE.Group => {
      const grp = new THREE.Group();
      grp.name = name;
      const mesh = new THREE.Mesh(pair.geometry, pair.material);
      mesh.userData.excludeFromAO = name === 'CastleColonnadeArch' || name === 'CastleChainHang';
      grp.add(mesh);
      return grp;
    };
    models.castle_colonnade_arch = wrapObsidianProto(buildCastleColonnadeArchProto(textures), 'CastleColonnadeArch');
    models.castle_colonnade_end_pier = wrapObsidianProto(buildCastleColonnadeClosingPierProto(textures), 'CastleColonnadeEndPier');
    models.castle_axe_arch = wrapObsidianProto(buildCastleAxeArchProto(textures), 'CastleAxeArch');
    models.castle_lancet_glow = wrapObsidianProto(buildCastleLancetGlowProto(), 'CastleLancetGlow');
    models.castle_chain_hang = wrapObsidianProto(buildCastleChainHangProto(), 'CastleChainHang');
    models.iron_portcullis_arch = wrapObsidianProto(buildIronPortcullisArchProto(textures), 'IronPortcullisArch');
    const torchPair = buildWallBrazierTorchProto(textures);
    models.wall_brazier_sconce = wrapObsidianProto(torchPair.sconce, 'WallBrazierSconce');
    obsidianFlameProto = torchPair.flame;
    obsidianBannerProto = buildCastleBannerProto();
    disposables.push(
      obsidianFlameProto.geometry,
      obsidianFlameProto.material,
      obsidianBannerProto.geometry,
      obsidianBannerProto.material,
    );
  }
  if (isGlacierBiome) {
    const wrapGlacierProto = (pair: GlacierProtoPair, name: string): THREE.Group => {
      const grp = new THREE.Group();
      grp.name = name;
      const mesh = new THREE.Mesh(pair.geometry, pair.material);
      mesh.userData.excludeFromAO = name === 'GlacierPeak' || name === 'GlacierIceFloe' || name === 'GlacierIcicle';
      grp.add(mesh);
      return grp;
    };
    models.glacier_peak = wrapGlacierProto(buildGlacierPeakProto(textures), 'GlacierPeak');
    models.frosted_pine = wrapGlacierProto(buildFrostedPineProto(textures), 'FrostedPine');
    models.glacier_crystal = wrapGlacierProto(buildGlacierCrystalClusterProto(), 'GlacierCrystal');
    models.glacier_icicle = wrapGlacierProto(buildGlacierIcicleClusterProto(), 'GlacierIcicle');
    models.glacier_ice_floe = wrapGlacierProto(buildGlacierIceFloeProto(), 'GlacierIceFloe');
    models.glacier_rune_arch = wrapGlacierProto(buildGlacierRuneArchProto(textures), 'GlacierRuneArch');
    models.glacier_axe_arch = wrapGlacierProto(buildGlacierAxeArchProto(textures), 'GlacierAxeArch');
  }
  if (isWhimsyBiome) {
    const wrapWhimsyProto = (pair: WhimsyProtoPair, name: string): THREE.Group => {
      const grp = new THREE.Group();
      grp.name = name;
      const mesh = new THREE.Mesh(pair.geometry, pair.material);
      mesh.userData.excludeFromAO = name === 'WhimsyFloatingIsle' || name === 'WhimsyCrescentSpire' || name === 'WhimsyRimStar';
      grp.add(mesh);
      return grp;
    };
    models.whimsy_crescent_spire = wrapWhimsyProto(buildWhimsyCrescentSpireProto(textures), 'WhimsyCrescentSpire');
    models.whimsy_dream_tree = wrapWhimsyProto(buildWhimsyDreamTreeProto(textures), 'WhimsyDreamTree');
    models.whimsy_star_brazier = wrapWhimsyProto(buildWhimsyStarBrazierProto(), 'WhimsyStarBrazier');
    models.whimsy_crystal_cluster = wrapWhimsyProto(buildWhimsyCrystalClusterProto(), 'WhimsyCrystalCluster');
    models.whimsy_star_lantern = wrapWhimsyProto(buildWhimsyStarLanternProto(), 'WhimsyStarLantern');
    models.whimsy_floating_isle = wrapWhimsyProto(buildWhimsyFloatingIsleProto(textures), 'WhimsyFloatingIsle');
    models.whimsy_rim_star = wrapWhimsyProto(buildWhimsyRimStarProto(), 'WhimsyRimStar');
    models.whimsy_axe_arch = wrapWhimsyProto(buildWhimsyAxeArchProto(textures), 'WhimsyAxeArch');
    models.whimsy_crown_portal = wrapWhimsyProto(buildWhimsyCrownPortalProto(textures), 'WhimsyCrownPortal');
    whimsyOrreryProto = buildWhimsyOrreryRingProto();
    disposables.push(whimsyOrreryProto.geometry, whimsyOrreryProto.material);
  }
  const archProtoKey = isMagmaBiome && models.basalt_rune_arch
    ? 'basalt_rune_arch'
    : isSkywayBiome && models.cloud_arch
      ? 'cloud_arch'
      : isObsidianBiome && models.iron_portcullis_arch
        ? 'iron_portcullis_arch'
        : isGlacierBiome && models.glacier_rune_arch
          ? 'glacier_rune_arch'
          : isWhimsyBiome && models.whimsy_crown_portal
            ? 'whimsy_crown_portal'
            : isCanopyBiomeGlobal && models.canopy_woodland_arch
              ? 'canopy_woodland_arch'
              : 'stone_arch';

  const worldGroup = new THREE.Group();
  worldGroup.name = 'SandboxDioramaWorld';
  if (scene) scene.add(worldGroup);

  const clouds: THREE.Object3D[] = [];
  const waterMeshes: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>[] = [];
  const batcher = new ModelInstanceBatcher();
  const terrainAccum = new SculptedTerrainAccumulator();
  const fluffyGrassSpans: FluffyGrassSpan[] = [];
  const contactAoSpecs: ContactAoSpec[] = [];
  const hasWonderFlora = Boolean(models.flower_cluster);

  const cobbleItems: Array<{ m: THREE.Matrix4; c: THREE.Color }> = [];
  const rootItems: Array<{ m: THREE.Matrix4; c: THREE.Color }> = [];
  let sharedCloudDeckMat: THREE.ShaderMaterial | null = null;
  const cloudDeckGeos: THREE.BufferGeometry[] = [];
  const canopyGnarledRootItems: Array<{ m: THREE.Matrix4; c: THREE.Color }> = [];
  const canopyRimLeafItems: Array<{ m: THREE.Matrix4; c: THREE.Color }> = [];
  const canopyMossLedgeItems: Array<{ m: THREE.Matrix4; c: THREE.Color }> = [];
  const canopyLeafUpperTints = [
    new THREE.Color('#ECFFA8'),
    new THREE.Color('#C8F472'),
    new THREE.Color('#9EE054'),
    new THREE.Color('#78C842'),
  ];
  const canopyLeafLowerTints = [
    new THREE.Color('#64B438'),
    new THREE.Color('#4C9A2E'),
    new THREE.Color('#78C646'),
    new THREE.Color('#3D8628'),
  ];
  const canopyMossTints = [
    new THREE.Color('#74C446'),
    new THREE.Color('#5CA838'),
    new THREE.Color('#8CE058'),
  ];
  const cribItems: Array<{ m: THREE.Matrix4; c: THREE.Color }> = [];
  const buttressItems: Array<{ m: THREE.Matrix4; c: THREE.Color }> = [];
  const crystalItems: Array<{ m: THREE.Matrix4; c: THREE.Color }> = [];

  const cobblePalette = isMagmaBiome
    ? [
        new THREE.Color('#3A3C48'),
        new THREE.Color('#4B4E5E'),
        new THREE.Color('#5C5E6E'),
        new THREE.Color('#2E303A'),
        new THREE.Color('#6D4E40'),
      ]
    : isCanopyBiomeGlobal
      ? [
          new THREE.Color('#626A62'),
          new THREE.Color('#7B7466'),
          new THREE.Color('#526254'),
          new THREE.Color('#8D806C'),
          new THREE.Color('#4C584D'),
        ]
      : isSkywayBiome
        ? [
            new THREE.Color('#8E9AA8'),
            new THREE.Color('#ABB6C4'),
            new THREE.Color('#C8D2DC'),
            new THREE.Color('#748090'),
            new THREE.Color('#D6CFC2'),
          ]
        : isObsidianBiome
          ? [
              new THREE.Color('#343C54'),
              new THREE.Color('#262C42'),
              new THREE.Color('#485270'),
              new THREE.Color('#1E2236'),
              new THREE.Color('#586280'),
            ]
          : isGlacierBiome
            ? [
                new THREE.Color('#7CA0C0'),
                new THREE.Color('#5C7E9E'),
                new THREE.Color('#A8CAE4'),
                new THREE.Color('#4C6C8C'),
                new THREE.Color('#CFE8FA'),
              ]
            : isWhimsyBiome
              ? [
                  new THREE.Color('#5A4694'),
                  new THREE.Color('#3F3072'),
                  new THREE.Color('#8672C8'),
                  new THREE.Color('#427BA2'),
                  new THREE.Color('#6C56A8'),
                ]
              : [
          new THREE.Color('#9A7D62'),
          new THREE.Color('#866D58'),
          new THREE.Color('#AA8E74'),
          new THREE.Color('#78726C'),
          new THREE.Color('#92806A'),
        ];
  const cobbleNeutral = new THREE.Color('#D4C6B6');
  const blendCobbleTint = (base: THREE.Color, x: number): THREE.Color => {
    if (!phaseProfile) return base.clone();
    const actTint = sampleActColorAtX(phaseProfile, 'brick', x, worldW3d).lerp(cobbleNeutral, 0.26);
    return base.clone().multiply(actTint);
  };
  const floorFrontBaseZ = FLOOR_Z_CENTER + (GRASS_CAP_HALF_Z - 0.045) * FLOOR_SCALE_Z;
  const floorCapOuterZ = FLOOR_Z_CENTER + GRASS_CAP_HALF_Z * FLOOR_SCALE_Z;
  const platFrontBaseZ = PLATFORM_Z_CENTER + (GRASS_CAP_HALF_Z - 0.045) * PLATFORM_SCALE_Z;

  // ---- 1. Continuous Sculpted Floor Terrain (Scalloped Turf + Stratified Clay Cliffs) --
  const floorSpans = computeFloorSpans(gapIntervals, worldWPx);

  // Build strict physics-aligned X exclusion intervals so zero decorative floor flora spawn inside
  // solid terraces, pillars, bouncepads, Whimsy buds, checkpoints, ladders, stars, or the Act 1 signpost!
  const floorPropExclusions = computeFloorPropExclusions(level);
  const storyFloorSpans: Array<{ x0: number; x1: number; excludeX: Array<{ x0: number; x1: number }> }> = [];

  for (let i = 0; i < floorSpans.length; i++) {
    const span = floorSpans[i];
    const sx0 = wx(span.a);
    const sx1 = wx(span.b);
    const spanSeed = 100 + i * 37;
    const spanMidX = (sx0 + sx1) * 0.5;
    const spanBiome = resolveBiomeIdxAtX(phaseProfile, spanMidX, worldW3d);
    storyFloorSpans.push({ x0: sx0, x1: sx1, excludeX: floorPropExclusions });

    terrainAccum.addTurf(
      spanMidX,
      buildSculptedTurfCapGeo({
        x0: sx0,
        x1: sx1,
        topY: floorTopY,
        zCenter: FLOOR_Z_CENTER,
        scaleZ: FLOOR_SCALE_Z,
        overhangX: 0.045,
        cornerR: 0.20,
        dropScale: 1.0,
        stepFront: 0.13,
        stepBack: 0.80,
        seed: spanSeed,
        phaseProfile,
        worldW3d,
        capStyle:
          isWhimsyBiome
            ? 'whimsy_cap'
            : isGlacierBiome
              ? 'snow_cap'
              : isObsidianBiome
                ? 'castle_capstone'
                : isMagmaBiome
                  ? 'basalt_slab'
                  : phaseProfile.biomeId === 'canopy_glade'
                    ? 'leaf_scallop'
                    : 'turf',
      }),
      { castShadow: false, receiveShadow: true, localOriginY: 0 }
    );

    const floorCliffOriginY = floorTopY - 0.08;
    terrainAccum.addCliff(
      spanMidX,
      spanBiome,
      buildSculptedCliffGeo({
        x0: sx0,
        x1: sx1,
        surfTopY: floorTopY,
        botY: -2.42,
        floorTopY,
        zCenter: FLOOR_Z_CENTER,
        scaleZ: FLOOR_SCALE_Z,
        cornerR: 0.20,
        kind: 'floor',
        stepFront: 0.16,
        stepBack: 0.80,
        seed: spanSeed,
        phaseProfile,
        worldW3d,
        localOriginY: floorCliffOriginY,
      }),
      { castShadow: false, receiveShadow: true, localOriginY: floorCliffOriginY }
    );

    enqueueSurfaceProps(batcher, {
      x0: sx0,
      x1: sx1,
      topY: floorTopY,
      zCenter: FLOOR_Z_CENTER,
      scaleZ: FLOOR_SCALE_Z,
      seed: spanSeed,
      isFloor: true,
      hasWonderFlora,
      phaseProfile,
      worldW3d,
      excludeX: floorPropExclusions,
      contactAoSpecs,
    });

    // Fluffy velvet micro-blade grass strictly seated over solid foreground floor spans (zero waterfall overhang, skipped in Volcanic & Obsidian Keep!)
    const gx0 = clamp(sx0, -3.6, worldW3d + 3.6) + 0.02;
    const gx1 = clamp(sx1, -3.6, worldW3d + 3.6) - 0.02;
    if (!isMagmaBiome && !isObsidianBiome && !isGlacierBiome && !isWhimsyBiome && gx1 - gx0 > 0.12) {
      fluffyGrassSpans.push({
        x0: gx0,
        x1: gx1,
        topY: floorTopY,
        zCenter: FLOOR_Z_CENTER,
        scaleZ: FLOOR_SCALE_Z,
        valleyBlend: 0,
        turfTint: sampleActColorAtX(phaseProfile, 'turf', (gx0 + gx1) * 0.5, worldW3d),
      });
    }

    // Floor Cross-Section Details (river boulder skirt, embedded pebbles, curled roots, timber cribbing, twilight crystals)
    const spanW = sx1 - sx0;
    const cliffTopRef = floorTopY - 0.05;
    if (spanW >= 1.1) {
      // Lower riverbed cobblestone skirt + sparse low-strata pebbles
      const skirtSlots = Math.max(2, Math.floor(spanW / 0.68));
      for (let si = 0; si < skirtSlots; si++) {
        const bx = sx0 + 0.24 + ((si + 0.5) / skirtSlots) * (spanW - 0.48) + (hashUnit(spanSeed, si, 11) - 0.5) * 0.16;
        const bRowY = si % 2 === 0 ? -0.68 - hashUnit(spanSeed, si, 13) * 0.28 : -1.26 - hashUnit(spanSeed, si, 17) * 0.34;
        const bz = floorFrontBaseZ + evalCliffBellyOffset(bx, bRowY, cliffTopRef, spanSeed, 'floor') + 0.024;
        const bsx = 0.26 + hashUnit(spanSeed, si, 19) * 0.16;
        const bsy = bsx * (0.64 + hashUnit(spanSeed, si, 23) * 0.16);
        const bsz = bsx * 0.78;
        const cCol = blendCobbleTint(cobblePalette[Math.floor(hashUnit(spanSeed, si, 29) * cobblePalette.length)], bx);
        if (!isObsidianBiome) {
          cobbleItems.push({
            m: composeMatrix(bx, bRowY, bz, 0.08, hashUnit(spanSeed, si, 31) * Math.PI * 2, (hashUnit(spanSeed, si, 37) - 0.5) * 0.24, bsx, bsy, bsz),
            c: cCol,
          });
        }

        // Embedded pebbles peeking modestly out of mid/lower strata bands (leaving top grass crease clean; skipped on brick castle masonry!)
        if (!isObsidianBiome && (si % 3 === 0 || hashUnit(spanSeed, si, 41) > 0.66)) {
          const px = clamp(bx + (hashUnit(spanSeed, si, 43) - 0.5) * 0.26, sx0 + 0.28, sx1 - 0.28);
          const py = -0.34 + hashUnit(spanSeed, si, 47) * 0.58;
          const pz = floorFrontBaseZ + evalCliffBellyOffset(px, py, cliffTopRef, spanSeed, 'floor') - 0.015;
          const ps = 0.076 + hashUnit(spanSeed, si, 53) * 0.048;
          cobbleItems.push({
            m: composeMatrix(px, py, pz, 0.12, hashUnit(spanSeed, si, 59) * Math.PI, (hashUnit(spanSeed, si, 61) - 0.5) * 0.32, ps * 1.28, ps * 0.86, ps * 0.64),
            c: cCol,
          });
        }
      }

      // Sculptural branching tree roots cascading cleanly out beneath front grass overhang lips (replaced by basalt boulders & cliff outcrops in Volcanic!)
      const isCanopyBiome = phaseProfile.biomeId === 'canopy_glade';
      if (isMagmaBiome) {
        // Chunky lava-rim basalt boulders visibly framing lower cliff flanks & gap corners (below playable floor!)
        if (models.volcanic_boulder) {
          const bSlots = Math.max(2, Math.floor(spanW / 1.85));
          for (let bi = 0; bi < bSlots; bi++) {
            const bx = sx0 + 0.24 + ((bi + (bi % 2) * 0.14) / Math.max(1, bSlots - 0.5)) * Math.max(0.2, spanW - 0.48);
            const by = -0.82 + hashUnit(spanSeed, bi, 301) * 0.38;
            const bz = floorFrontBaseZ + 0.12 + hashUnit(spanSeed, bi, 303) * 0.26;
            const bs = 0.48 + hashUnit(spanSeed, bi, 305) * 0.36;
            batcher.add(
              'volcanic_boulder',
              composeMatrix(bx, by, bz, (hashUnit(spanSeed, bi, 307) - 0.5) * 0.14, hashUnit(spanSeed, bi, 309) * Math.PI * 2, (hashUnit(spanSeed, bi, 311) - 0.5) * 0.14, bs, bs * (0.82 + hashUnit(spanSeed, bi, 313) * 0.24), bs),
              { castShadow: false, receiveShadow: true },
            );
          }
        }
        // Asymmetric sculpted multi-chunk rock outcrops emerging organically off mid/upper cliff flanks
        if (models.volcanic_cliff_outcrop && spanW >= 2.1) {
          const oCount = spanW >= 4.2 ? 2 : 1;
          for (let oi = 0; oi < oCount; oi++) {
            const sideShift = oi % 2 === 0 ? -0.34 : 0.32;
            const ox = clamp(sx0 + ((oi + 0.5) / oCount) * spanW + sideShift * (spanW * 0.22), sx0 + 0.45, sx1 - 0.45);
            const oy = floorTopY - (oi % 2 === 0 ? 0.52 : 0.94) - hashUnit(spanSeed, oi, 323) * 0.24;
            const oz = floorFrontBaseZ + evalCliffBellyOffset(ox, oy, cliffTopRef, spanSeed, 'floor') - 0.11;
            const os = 0.68 + hashUnit(spanSeed, oi, 325) * 0.36;
            batcher.add(
              'volcanic_cliff_outcrop',
              composeMatrix(ox, oy, oz, (hashUnit(spanSeed, oi, 326) - 0.5) * 0.12, (hashUnit(spanSeed, oi, 327) - 0.5) * 0.28, (hashUnit(spanSeed, oi, 329) - 0.5) * 0.14, os * 1.12, os * 0.92, os),
              { castShadow: false, receiveShadow: true },
            );
          }
        }
      } else if (isCanopyBiome) {
        // Chunky moss-capped woodland boulders framing lower cliff flanks & stream corners (below playable lane!)
        if (models.canopy_moss_boulder) {
          const bSlots = Math.max(2, Math.floor(spanW / 2.2));
          for (let bi = 0; bi < bSlots; bi++) {
            const bx = sx0 + 0.28 + ((bi + (bi % 2) * 0.14) / Math.max(1, bSlots - 0.5)) * Math.max(0.2, spanW - 0.56);
            const by = -0.82 + hashUnit(spanSeed, bi, 401) * 0.38;
            const bz = floorFrontBaseZ + 0.10 + hashUnit(spanSeed, bi, 403) * 0.24;
            const bs = 0.46 + hashUnit(spanSeed, bi, 405) * 0.32;
            batcher.add(
              'canopy_moss_boulder',
              composeMatrix(bx, by, bz, (hashUnit(spanSeed, bi, 407) - 0.5) * 0.12, hashUnit(spanSeed, bi, 409) * Math.PI * 2, (hashUnit(spanSeed, bi, 411) - 0.5) * 0.12, bs, bs * (0.82 + hashUnit(spanSeed, bi, 413) * 0.20), bs),
              { castShadow: false, receiveShadow: true },
            );
            if (models.canopy_fern_cluster && bi % 2 === 0) {
              const fs = 0.68 + hashUnit(spanSeed, bi, 521) * 0.22;
              const fOffX = bi % 4 === 0 ? 0.34 : -0.34;
              batcher.add(
                'canopy_fern_cluster',
                composeMatrix(
                  bx + fOffX,
                  by - 0.16,
                  bz + 0.08,
                  0.08 + hashUnit(spanSeed, bi, 523) * 0.08,
                  (hashUnit(spanSeed, bi, 525) - 0.5) * 0.36,
                  (hashUnit(spanSeed, bi, 527) - 0.5) * 0.14,
                  fs,
                  fs,
                  fs,
                ),
                { castShadow: false, receiveShadow: false },
              );
            }
          }
        }
        // Iconic diagonal moss-wrapped creeping roots sweeping organically across forest cliffs
        if (models.canopy_creeping_root && spanW >= 2.2) {
          const cCount = spanW >= 5.2 ? 2 : 1;
          for (let ci = 0; ci < cCount; ci++) {
            const ox = clamp(sx0 + ((ci + 0.5) / cCount) * spanW + (hashUnit(spanSeed, ci, 421) - 0.5) * 0.75, sx0 + 0.85, sx1 - 0.85);
            const oy = floorTopY - 0.50 - hashUnit(spanSeed, ci, 423) * 0.24;
            const oz = floorFrontBaseZ + evalCliffBellyOffset(ox, oy, cliffTopRef, spanSeed, 'floor') + 0.040;
            const cs = 0.78 + hashUnit(spanSeed, ci, 425) * 0.28;
            batcher.add(
              'canopy_creeping_root',
              composeMatrix(ox, oy, oz, (hashUnit(spanSeed, ci, 427) - 0.5) * 0.08, (hashUnit(spanSeed, ci, 429) - 0.5) * 0.18, (ci % 2 === 0 ? 0.0 : 0.14) + (hashUnit(spanSeed, ci, 431) - 0.5) * 0.18, cs, cs, cs),
              { castShadow: false, receiveShadow: true },
            );
          }
        }
        // Sparse delicate hair-roots under turf lip (toned down from repetitive spider-legs!)
        let rx = sx0 + 0.90;
        let ri = 0;
        while (rx <= sx1 - 0.75) {
          if (hashUnit(spanSeed, ri, 71) >= 0.28) {
            const ry = floorTopY - 0.10 - hashUnit(spanSeed, ri, 77) * 0.10;
            const rz = floorFrontBaseZ + evalCliffBellyOffset(rx, ry, cliffTopRef, spanSeed, 'floor') + 0.044;
            const rs = 0.65 + hashUnit(spanSeed, ri, 79) * 0.47;
            const useGnarled = hashUnit(spanSeed, ri, 81) >= 0.42;
            const rootEntry = {
              m: composeMatrix(
                rx,
                ry,
                rz,
                0.04 + (hashUnit(spanSeed, ri, 85) - 0.5) * 0.08,
                (hashUnit(spanSeed, ri, 83) - 0.5) * 0.64,
                (hashUnit(spanSeed, ri, 89) - 0.5) * 0.40,
                rs,
                rs,
                rs
              ),
              c: new THREE.Color('#FFFFFF'),
            };
            if (useGnarled) canopyGnarledRootItems.push(rootEntry);
            else rootItems.push(rootEntry);
          }
          rx += 2.35 + hashUnit(spanSeed, ri, 73) * 1.55;
          ri++;
        }
      } else if (isGlacierBiome) {
        // Sculpted hanging icicles tucked beneath overhanging front snowdrift lip + glowing cyan crystal outcrops
        if (models.glacier_icicle) {
          for (let ix = sx0 + 0.42; ix <= sx1 - 0.42; ix += 1.55) {
            const hIc = hashUnit(spanSeed, Math.round(ix * 10), 611);
            if (hIc < 0.25) continue;
            const sc = 0.78 + hIc * 0.42;
            batcher.add(
              'glacier_icicle',
              composeMatrix(ix, floorTopY - 0.18, floorCapOuterZ - 0.06, 0, (hIc - 0.5) * 0.28, 0, sc, sc, sc),
              { castShadow: false, receiveShadow: false },
            );
          }
        }
        if (models.glacier_crystal && spanW >= 2.2) {
          const cx = sx0 + spanW * 0.34;
          const cy = -0.85;
          const cz = floorFrontBaseZ + evalCliffBellyOffset(cx, cy, cliffTopRef, spanSeed, 'floor') + 0.02;
          batcher.add(
            'glacier_crystal',
            composeMatrix(cx, cy, cz, 0.22, 0.35, -0.14, 1.08, 1.08, 1.08),
            { castShadow: false, receiveShadow: true },
          );
        }
      } else if (isWhimsyBiome) {
        // Embossed brushed-gold stars studded along front overhanging scalloped velvet cap ribbon!
        if (models.whimsy_rim_star) {
          for (let rsx = sx0 + 0.45; rsx <= sx1 - 0.45; rsx += 1.15) {
            batcher.add(
              'whimsy_rim_star',
              composeMatrix(rsx, floorTopY - 0.19, floorCapOuterZ + 0.095, 0, 0, (hashUnit(spanSeed, Math.round(rsx * 10), 701) - 0.5) * 0.18, 0.86, 0.86, 0.86),
              { castShadow: false, receiveShadow: false },
            );
          }
        }
      } else if (!isSkywayBiome && !isObsidianBiome) {
        const rootSlots = Math.max(1, Math.floor(spanW / 2.25));
        for (let ri = 0; ri < rootSlots; ri++) {
          if (hashUnit(spanSeed, ri, 71) < 0.18) continue;
          const rx = clamp(sx0 + 0.55 + ((ri + 0.5) / rootSlots) * Math.max(0.2, spanW - 1.1) + (hashUnit(spanSeed, ri, 73) - 0.5) * 0.35, sx0 + 0.45, sx1 - 0.45);
          const rBiome = resolveBiomeIdxAtX(phaseProfile, rx, worldW3d);
          const ry = floorTopY - 0.14;
          const rz = floorFrontBaseZ + evalCliffBellyOffset(rx, ry, cliffTopRef, spanSeed, 'floor') + 0.052;
          const rs = (rBiome === 3 ? 1.22 : 1.05) + hashUnit(spanSeed, ri, 79) * 0.23;
          const rCol = new THREE.Color(rBiome === 3 ? '#A89080' : '#FFFFFF');
          rootItems.push({
            m: composeMatrix(rx, ry, rz, 0.04, (ri % 2 === 0 ? 0.14 : -0.14) + (hashUnit(spanSeed, ri, 83) - 0.5) * 0.22, (ri % 2 === 0 ? 0.08 : -0.08) + (hashUnit(spanSeed, ri, 89) - 0.5) * 0.10, rs, rs, rs),
            c: rCol,
          });
        }
      }

      if (isCanopyBiome) {
        // 2 staggered overlapping tiers of chunky 3D sculpted leaf-scale petals with organic spacing, scale & undulation
        let lx = sx0 + 0.10;
        let li = 0;
        const maxLx = sx1 - 0.08;
        while (lx <= maxLx) {
          const stepVar = 0.17 + hashUnit(spanSeed, li, 121) * 0.11;
          const sc = 0.68 + hashUnit(spanSeed, li, 123) * 0.66;
          const waveY = Math.sin(lx * 2.1) * 0.018;
          const upTintIdx = Math.floor(hashUnit(spanSeed, li, 135) * canopyLeafUpperTints.length);
          canopyRimLeafItems.push({
            m: composeMatrix(
              lx,
              floorTopY - 0.042 + waveY + (hashUnit(spanSeed, li, 125) - 0.5) * 0.028,
              floorCapOuterZ + 0.054 + (hashUnit(spanSeed, li, 127) - 0.5) * 0.020,
              -0.28 + hashUnit(spanSeed, li, 129) * 0.24,
              (hashUnit(spanSeed, li, 131) - 0.5) * 1.24,
              (hashUnit(spanSeed, li, 133) - 0.5) * 1.08,
              sc,
              sc * (0.86 + hashUnit(spanSeed, li, 134) * 0.28),
              sc
            ),
            c: canopyLeafUpperTints[upTintIdx],
          });
          const lxLow = lx + stepVar * (0.40 + hashUnit(spanSeed, li, 137) * 0.22);
          if (lxLow <= maxLx) {
            const scLow = 0.68 + hashUnit(spanSeed, li, 139) * 0.62;
            const waveYLow = Math.sin(lxLow * 2.1 + 0.8) * 0.018;
            const lowTintIdx = Math.floor(hashUnit(spanSeed, li, 140) * canopyLeafLowerTints.length);
            canopyRimLeafItems.push({
              m: composeMatrix(
                lxLow,
                floorTopY - 0.128 + waveYLow + (hashUnit(spanSeed, li, 141) - 0.5) * 0.030,
                floorCapOuterZ + 0.034 + (hashUnit(spanSeed, li, 143) - 0.5) * 0.020,
                -0.26 + hashUnit(spanSeed, li, 145) * 0.22,
                (hashUnit(spanSeed, li, 147) - 0.5) * 1.24,
                (hashUnit(spanSeed, li, 149) - 0.5) * 1.08,
                scLow,
                scLow * (0.86 + hashUnit(spanSeed, li, 150) * 0.28),
                scLow
              ),
              c: canopyLeafLowerTints[lowTintIdx],
            });
          }
          lx += stepVar;
          li++;
        }
        // Lush moss-draped strata rock shelves embedded flush into soil seams
        const mossSlots = Math.max(1, Math.floor(spanW / 2.8));
        for (let mi = 0; mi < mossSlots; mi++) {
          if (hashUnit(spanSeed, mi, 152) < 0.20) continue;
          const mx = clamp(sx0 + 0.58 + ((mi + 0.5) / mossSlots) * Math.max(0.2, spanW - 1.16) + (hashUnit(spanSeed, mi, 151) - 0.5) * 0.65, sx0 + 0.48, sx1 - 0.48);
          const my = -0.32 + hashUnit(spanSeed, mi, 153) * 0.42;
          const mz = floorFrontBaseZ + evalCliffBellyOffset(mx, my, cliffTopRef, spanSeed, 'floor') + 0.075;
          const ms = 0.82 + hashUnit(spanSeed, mi, 155) * 0.30;
          canopyMossLedgeItems.push({
            m: composeMatrix(mx, my, mz, 0.02, (hashUnit(spanSeed, mi, 157) - 0.5) * 0.16, (hashUnit(spanSeed, mi, 159) - 0.5) * 0.26, ms * 1.14, ms * 0.92, ms * 0.84),
            c: canopyMossTints[Math.floor(hashUnit(spanSeed, mi, 160) * canopyMossTints.length)],
          });
        }
      }

      // Phase 1-4 / Act 4 recessed crystal mineral pockets tucked cleanly into lower/mid canyon wall crevices (skipped in Obsidian Keep masonry!)
      if (!isObsidianBiome) {
        const crysSlots = Math.max(1, Math.floor(spanW / 2.6));
        for (let ki = 0; ki < crysSlots; ki++) {
          const kx = clamp(sx0 + 0.72 + ((ki + 0.37) / crysSlots) * Math.max(0.2, spanW - 1.44) + (hashUnit(spanSeed, ki, 97) - 0.5) * 0.22, sx0 + 0.55, sx1 - 0.55);
          if (resolveBiomeIdxAtX(phaseProfile, kx, worldW3d) !== 3) continue;
          const ky = -0.14 + hashUnit(spanSeed, ki, 101) * 0.44;
          const kz = floorFrontBaseZ + evalCliffBellyOffset(kx, ky, cliffTopRef, spanSeed, 'floor') - 0.002;
          const ks = 0.78 + hashUnit(spanSeed, ki, 103) * 0.24;
          crystalItems.push({
            m: composeMatrix(kx, ky, kz, 0.06, (hashUnit(spanSeed, ki, 107) - 0.5) * 0.20, (hashUnit(spanSeed, ki, 109) - 0.5) * 0.26, ks, ks, ks),
            c: new THREE.Color('#FFFFFF'),
          });
        }
      }
    }
  }

  // Extreme lower-front diorama framing boulders along the molten lava rim (strictly below playable lane!)
  if (isMagmaBiome && models.volcanic_boulder) {
    let fx = 1.4;
    let fi = 0;
    while (fx < worldW3d - 1.0) {
      const fs = 0.85 + hashUnit(2026 + 419, fi, 1) * 0.52;
      const fy = -1.85 + hashUnit(2026 + 419, fi, 2) * 0.30;
      const fz = 1.65 + hashUnit(2026 + 419, fi, 3) * 0.40;
      batcher.add(
        'volcanic_boulder',
        composeMatrix(fx, fy, fz, 0.06, hashUnit(2026 + 419, fi, 4) * Math.PI * 2, 0, fs, fs * 0.78, fs),
        { castShadow: false, receiveShadow: true },
      );
      fx += 4.6 + hashUnit(2026 + 419, fi, 5) * 1.4;
      fi++;
    }
  }
  // Lower-front billowing cumulus cloud banks framing Cloudspire Skyway abyss below floorTopY
  if (isSkywayBiome && models.sky_cloud_bank) {
    let fx = -0.6;
    let fi = 0;
    while (fx < worldW3d + 2.5) {
      const fs = 0.92 + hashUnit(4409, fi, 1) * 0.44;
      const fy = -1.55 + hashUnit(4409, fi, 2) * 0.34;
      const fz = 1.15 + hashUnit(4409, fi, 3) * 0.55;
      batcher.add(
        'sky_cloud_bank',
        composeMatrix(fx, fy, fz, 0, (hashUnit(4409, fi, 4) - 0.5) * 0.35, 0, fs * 1.24, fs * 0.88, fs * 0.96),
        { castShadow: false, receiveShadow: false },
      );
      fx += 3.1 + hashUnit(4409, fi, 5) * 1.1;
      fi++;
    }
  }
  // Extreme lower-front forest framing boulders (strictly below floorTopY; ferns anchor onto floor boulders!)
  if (isCanopyBiomeGlobal) {
    if (models.canopy_moss_boulder) {
      let fx = 1.2;
      let fi = 0;
      while (fx < worldW3d - 0.8) {
        const fs = 0.78 + hashUnit(2026 + 509, fi, 1) * 0.46;
        const fy = -1.82 + hashUnit(2026 + 509, fi, 2) * 0.28;
        const fz = 1.62 + hashUnit(2026 + 509, fi, 3) * 0.40;
        batcher.add(
          'canopy_moss_boulder',
          composeMatrix(fx, fy, fz, 0.06, hashUnit(2026 + 509, fi, 4) * Math.PI * 2, 0, fs, fs * 0.82, fs),
          { castShadow: false, receiveShadow: true },
        );
        fx += 4.4 + hashUnit(2026 + 509, fi, 5) * 1.5;
        fi++;
      }
    }
  }

  // ---- 1b. Stepped Rear Grassy Hillside Terraces (Z = -1.2..-3.6) with Carved Gorge Overlook Notches --
  const enqueueRearTerraceLedge = (
    tx0: number,
    tx1: number,
    topY: number,
    zCenter: number,
    scaleZ: number,
    seed: number,
    valleyBlend: number
  ) => {
    const spanW = tx1 - tx0;
    if (spanW < 0.6) return;
    const midX = (tx0 + tx1) * 0.5;
    const rBiome = resolveBiomeIdxAtX(phaseProfile, midX, worldW3d);
    terrainAccum.addTurf(
      midX,
      buildSculptedTurfCapGeo({
        x0: tx0,
        x1: tx1,
        topY,
        zCenter,
        scaleZ,
        overhangX: 0.04,
        cornerR: 0.18,
        dropScale: 0.86,
        stepFront: 0.44,
        stepBack: 1.2,
        seed,
        phaseProfile,
        worldW3d,
        valleyBlend,
        capStyle: isWhimsyBiome ? 'whimsy_cap' : isGlacierBiome ? 'snow_cap' : undefined,
      }),
      { castShadow: false, receiveShadow: true, chunkWidth: BACKDROP_CHUNK_WIDTH }
    );
    terrainAccum.addCliff(
      midX,
      rBiome,
      buildSculptedCliffGeo({
        x0: tx0,
        x1: tx1,
        surfTopY: topY,
        botY: -2.44,
        floorTopY: topY - 0.5,
        zCenter,
        scaleZ,
        cornerR: 0.18,
        kind: 'rear',
        stepFront: 0.46,
        stepBack: 1.2,
        seed,
        phaseProfile,
        worldW3d,
        valleyBlend,
      }),
      { castShadow: false, receiveShadow: true, chunkWidth: BACKDROP_CHUNK_WIDTH }
    );
  };

  // Curated Storybook Environmental Storytelling & Architectural Landmarks on Tier A Rear Shelf
  const tierATopY = floorTopY - 0.16;
  const tierAExclusions: PropExclusionInterval[] = [];
  const waterwheelGapXs = selectWaterwheelGapXs(gapIntervals, worldW3d, phaseProfile);
  const gorgeNotchWindows = waterwheelGapXs.slice(0, 3).map((gx) => ({
    x0: gx - 1.35,
    x1: gx + 1.35,
    cx: gx,
  }));
  const isInGorgeNotch = (x3: number, pad = 0.25): boolean =>
    gorgeNotchWindows.some((n) => x3 + pad >= n.x0 && x3 - pad <= n.x1);
  const isOnSolidTierASpan = (x3: number, halfSpan = 0.55): boolean =>
    !isInGorgeNotch(x3, halfSpan) &&
    floorSpans.some((sp) => {
      const sx0 = clamp(wx(sp.a), -3.5, worldW3d + 3.5);
      const sx1 = clamp(wx(sp.b), -3.5, worldW3d + 3.5);
      return x3 - halfSpan >= sx0 + 0.18 && x3 + halfSpan <= sx1 - 0.18;
    });
  const isExcludedTierA = (x3: number, pad = 0.45): boolean =>
    isInGorgeNotch(x3, pad) || tierAExclusions.some((ex) => x3 + pad >= ex.x0 && x3 - pad <= ex.x1);

  const actFoliageCol = (x3: number): THREE.Color =>
    sampleActColorAtX(phaseProfile, 'foliage', x3, worldW3d);
  const actBrickCol = (x3: number): THREE.Color =>
    sampleActColorAtX(phaseProfile, 'brick', x3, worldW3d);

  // Landmarks: Timber Mill A-Frame Gable & Log Piles behind Saw Terraces (1-2 / Act 2 / Saw Terraces)
  const goalStarPxX = level?.last_star ? wx(Number(level.last_star.x ?? 0) + 16) : -9999;
  if (!isCanopyBiomeGlobal && !isMagmaBiome && !isSkywayBiome && !isObsidianBiome && !isGlacierBiome && !isWhimsyBiome && Array.isArray(level?.platforms) && models.timber_mill_gable) {
    for (let pi = 0; pi < level.platforms.length; pi++) {
      const p = level.platforms[pi];
      if (!p) continue;
      const tw = Math.max(1, Math.round(Number(p.tile_width ?? 1)));
      const th = Math.max(1, Math.round(Number(p.tile_height ?? 1)));
      if (tw < 3 || th !== 2) continue;
      const tx0 = wx(Number(p.x ?? 0));
      const txMid = tx0 + tw * 0.5;
      if (isInGorgeNotch(txMid, 1.0)) continue;
      if (level?.last_star && Math.abs(txMid - goalStarPxX) < 3.0) continue;
      const millTint = actBrickCol(txMid);
      batcher.add('timber_mill_gable', composeMatrix(txMid, tierATopY, -1.62, 0, 0, 0, 1.0, 1.0, 1.0), {
        color: millTint,
        castShadow: false,
        receiveShadow: true,
      });
      tierAExclusions.push({ x0: txMid - 1.35, x1: txMid + 1.35 });
      if (models.log_pile) {
        const logLeftX = tx0 - 0.62;
        const logRightX = tx0 + tw + 0.62;
        if (isOnSolidTierASpan(logLeftX, 0.45)) {
          batcher.add('log_pile', composeMatrix(logLeftX, tierATopY, -1.48, 0, 0.14, 0, 0.96, 0.96, 0.96), {
            color: millTint,
            castShadow: false,
            receiveShadow: true,
          });
          tierAExclusions.push({ x0: logLeftX - 0.52, x1: logLeftX + 0.52 });
        } else if (isOnSolidTierASpan(logRightX, 0.45)) {
          batcher.add('log_pile', composeMatrix(logRightX, tierATopY, -1.48, 0, -0.18, 0, 0.96, 0.96, 0.96), {
            color: millTint,
            castShadow: false,
            receiveShadow: true,
          });
          tierAExclusions.push({ x0: logRightX - 0.52, x1: logRightX + 0.52 });
        }
      }
    }
  }

  // Whimsy Shrine Portal framing wonder_flower & wonder_seed across Twilight & Finale acts
  let framedWonderSeedWithPortal = false;
  if (!isCanopyBiomeGlobal && !isMagmaBiome && !isSkywayBiome && !isObsidianBiome && !isGlacierBiome && !isWhimsyBiome && models.shrine_portal && level?.wonder_flower) {
    const wfX = wx(Number(level.wonder_flower.x ?? 0) + 13);
    const wfY = wy(Number(level.wonder_flower.y ?? FLOOR_Y));
    const isNearFloor = wfY <= floorTopY + 0.45;
    if (!isInGorgeNotch(wfX, 0.9)) {
      const shrineZ = isNearFloor ? -1.34 : -0.96;
      const shrineY = isNearFloor ? floorTopY + 0.04 : wfY - 0.16;
      const shrineM = composeMatrix(wfX, shrineY, shrineZ, 0, 0, 0, 0.96, 0.96, 0.96);
      batcher.add('shrine_portal', shrineM, {
        color: actBrickCol(wfX),
        castShadow: false,
        receiveShadow: true,
      });
      if (models.shrine_portal_rune) {
        batcher.add('shrine_portal_rune', shrineM, { castShadow: false, receiveShadow: false });
      }
      tierAExclusions.push({ x0: wfX - 1.25, x1: wfX + 1.25 });
    }
  }
  if (!isCanopyBiomeGlobal && !isMagmaBiome && !isSkywayBiome && !isObsidianBiome && !isGlacierBiome && !isWhimsyBiome && models.shrine_portal && level?.wonder_seed && isOnSolidTierASpan(wx(level.wonder_seed.x + 12), 1.0)) {
    const wsX = wx(Number(level.wonder_seed.x ?? 0) + 12);
    const wsM = composeMatrix(wsX, tierATopY + 0.28, -1.66, 0, 0, 0, 1.12, 1.12, 1.06);
    batcher.add('shrine_portal', wsM, {
      color: actBrickCol(wsX),
      castShadow: false,
      receiveShadow: true,
    });
    if (models.shrine_portal_rune) {
      batcher.add('shrine_portal_rune', wsM, { castShadow: false, receiveShadow: false });
    }
    const wsAoY = sampleGrassCapWorldTopY(tierATopY, -1.66, TIER_A_Z_CENTER, TIER_A_SCALE_Z) + 0.012;
    contactAoSpecs.push(
      { x: wsX - 0.78, y: wsAoY, z: -1.66, rx: 0.42, rz: 0.34, strength: 0.42, isPill: false },
      { x: wsX + 0.78, y: wsAoY, z: -1.66, rx: 0.42, rz: 0.34, strength: 0.42, isPill: false }
    );
    tierAExclusions.push({ x0: wsX - 1.55, x1: wsX + 1.55 });
    framedWonderSeedWithPortal = true;
  }

  // Celebratory Sunpetal Storybook Sun-Gate Finale behind last_star + Stair Balusters
  let framedGoalWithViaduct = false;
  if (!isMagmaBiome && !isSkywayBiome && !isObsidianBiome && !isGlacierBiome && !isWhimsyBiome && !isCanopyBiomeGlobal && models.viaduct_arch_finale && level?.last_star && isOnSolidTierASpan(wx(level.last_star.x + 16), 1.4)) {
    const goalX = wx(Number(level.last_star.x ?? 0) + 16);
    const goalPxX = Number(level.last_star.x ?? 0) + 16;
    let goalTerraceY: number | null = null;
    if (Array.isArray(level?.platforms)) {
      for (const p of level.platforms) {
        if (!p || !isTerracePlatform(p)) continue;
        const px0 = Number(p.x ?? 0);
        const pw = Math.max(1, Math.round(Number(p.tile_width ?? 1))) * TILE_SIZE;
        if (goalPxX >= px0 - 16 && goalPxX <= px0 + pw + 16) {
          const th = Math.max(1, Math.round(Number(p.tile_height ?? 1)));
          const candY = wy(platformTopY(th)) - 0.04;
          goalTerraceY = goalTerraceY === null ? candY : Math.max(goalTerraceY, candY);
        }
      }
    }
    const onGoalTerrace = goalTerraceY !== null;
    const viaductY = onGoalTerrace ? goalTerraceY : tierATopY + 0.34;
    const viaductZ = onGoalTerrace ? -0.66 : -1.78;
    const viaductScaleX = onGoalTerrace ? 0.88 : 1.04;
    const viaductScaleY = onGoalTerrace ? 0.80 : 1.04;
    const viaductScaleZ = onGoalTerrace ? 0.92 : 1.04;
    batcher.add('viaduct_arch_finale', composeMatrix(goalX, viaductY, viaductZ, 0, -0.01, 0, viaductScaleX, viaductScaleY, viaductScaleZ), {
      color: _whiteColor,
      castShadow: false,
      receiveShadow: true,
    });
    if (!onGoalTerrace) {
      const goalAoY = sampleGrassCapWorldTopY(tierATopY, -1.78, TIER_A_Z_CENTER, TIER_A_SCALE_Z) + 0.012;
      contactAoSpecs.push(
        { x: goalX - 0.95, y: goalAoY, z: -1.78, rx: 0.50, rz: 0.38, strength: 0.44, isPill: false },
        { x: goalX + 0.95, y: goalAoY, z: -1.78, rx: 0.50, rz: 0.38, strength: 0.44, isPill: false }
      );
    }
    if (models.viaduct_stair_trim && Array.isArray(level?.platforms)) {
      for (const p of level.platforms) {
        if (!p || isTerracePlatform(p)) continue;
        const pMid = wx(Number(p.x ?? 0)) + Math.max(1, Math.round(Number(p.tile_width ?? 1))) * 0.5;
        if (Math.abs(pMid - goalX) > 4.2) continue;
        const th = Math.max(1, Math.round(Number(p.tile_height ?? 1)));
        const pTop = wy(platformTopY(th));
        batcher.add('viaduct_stair_trim', composeMatrix(pMid, pTop - 0.02, PILLAR_RENDER_Z_CENTER - 0.12, 0, 0, 0, 0.94, 0.94, 0.94), {
          color: actBrickCol(pMid),
          castShadow: false,
          receiveShadow: true,
        });
      }
    }
    tierAExclusions.push({ x0: goalX - 2.35, x1: goalX + 2.35 });
    framedGoalWithViaduct = true;
  }

  // Grand Spire Belfry Turrets (on tall th >= 3 spires) + Sculpted Axe Cantilevers / Gantries
  const tallSpires: Array<{ x0: number; x1: number; cx: number; topY: number }> = [];
  if (Array.isArray(level?.platforms)) {
    for (const p of level.platforms) {
      if (!p) continue;
      const th = Math.max(1, Math.round(Number(p.tile_height ?? 1)));
      const tw = Math.max(1, Math.round(Number(p.tile_width ?? 1)));
      if (th < 3) continue;
      const x0 = wx(Number(p.x ?? 0));
      const x1 = x0 + tw;
      const cx = (x0 + x1) * 0.5;
      const topY = wy(platformTopY(th));
      tallSpires.push({ x0, x1, cx, topY });
      if (!isObsidianBiome && !isGlacierBiome && !isWhimsyBiome && models.spire_belfry && !isTerracePlatform(p)) {
        const belfryM = composeMatrix(cx, topY - 0.04, PILLAR_RENDER_Z_CENTER - 0.44, 0, 0, 0, 0.92, 0.92, 0.92);
        batcher.add('spire_belfry', belfryM, { color: actBrickCol(cx), castShadow: false, receiveShadow: true });
        if (models.spire_belfry_stone) {
          batcher.add('spire_belfry_stone', belfryM, { color: actBrickCol(cx), castShadow: false, receiveShadow: true });
        }
      }
    }
  }
  if (Array.isArray(level?.axe_traps)) {
    for (const trap of level.axe_traps) {
      if (!trap) continue;
      const cxPx = Number(trap.pillar_x ?? 0) + 24;
      const ax = wx(cxPx);
      const ay = wy(Number(trap.y ?? 108) + 4);
      let archBaseY = floorTopY - 0.35;
      const pLPx = cxPx - 49;
      const pRPx = cxPx + 49;
      for (const p of level?.platforms || []) {
        if (!p || !isTerracePlatform(p)) continue;
        const px0 = Number(p.x ?? 0);
        const px1 = px0 + Math.max(1, Math.round(Number(p.tile_width ?? 1))) * TILE_SIZE;
        if (pLPx >= px0 && pRPx <= px1) {
          const th = Math.max(1, Math.round(Number(p.tile_height ?? 1)));
          archBaseY = Math.max(archBaseY, wy(platformTopY(th)) - 0.04);
        }
      }
      if (isMagmaBiome && models.volcanic_axe_arch) {
        const gantryHScale = Math.max(0.95, (ay - archBaseY) / 2.65);
        batcher.add(
          'volcanic_axe_arch',
          composeMatrix(ax, ay, -0.44, 0, 0, 0, 1.0, gantryHScale, 1.0),
          { castShadow: false, receiveShadow: true }
        );
        continue;
      }
      if (isObsidianBiome && models.castle_axe_arch) {
        const gantryHScale = Math.max(0.95, (ay - archBaseY) / 2.65);
        batcher.add(
          'castle_axe_arch',
          composeMatrix(ax, ay, -0.44, 0, 0, 0, 1.0, gantryHScale, 1.0),
          { castShadow: false, receiveShadow: true }
        );
        continue;
      }
      if (isGlacierBiome && models.glacier_axe_arch) {
        const gantryHScale = Math.max(0.95, (ay - archBaseY) / 2.65);
        batcher.add(
          'glacier_axe_arch',
          composeMatrix(ax, ay, -0.44, 0, 0, 0, 1.0, gantryHScale, 1.0),
          { castShadow: false, receiveShadow: true }
        );
        continue;
      }
      if (isWhimsyBiome && models.whimsy_axe_arch) {
        const gantryHScale = Math.max(0.95, (ay - archBaseY) / 2.65);
        batcher.add(
          'whimsy_axe_arch',
          composeMatrix(ax, ay, -0.44, 0, 0, 0, 1.0, gantryHScale, 1.0),
          { castShadow: false, receiveShadow: true }
        );
        continue;
      }
      const nearestSpire = tallSpires.find((sp) => Math.abs(sp.cx - ax) <= 2.4 && sp.topY >= ay - 0.8);
      if (nearestSpire && models.axe_cantilever) {
        const reach = nearestSpire.cx - ax;
        const scaleX = Math.abs(reach) >= 0.35 ? reach : reach >= 0 ? 0.45 : -0.45;
        const yaw = scaleX >= 0 ? 0 : Math.PI;
        batcher.add(
          'axe_cantilever',
          composeMatrix(ax, ay, 0.08, 0, yaw, 0, Math.abs(scaleX), 1.0, 1.0),
          { color: actBrickCol(ax), castShadow: false, receiveShadow: true }
        );
      } else if (models.axe_gantry) {
        const gantryHScale = Math.max(0.95, (ay - (floorTopY - 0.35)) / 2.65);
        batcher.add(
          'axe_gantry',
          composeMatrix(ax, ay, -0.44, 0, 0, 0, 1.0, gantryHScale, 1.0),
          { color: isObsidianBiome ? new THREE.Color('#3C445C') : actBrickCol(ax), castShadow: false, receiveShadow: true }
        );
      }
    }
  }

  // Structural masonry/iron hangers anchoring overhead floating spike_platforms onto saw terraces below
  if (!isWhimsyBiome && models.spike_hanger && Array.isArray(level?.spike_platforms)) {
    for (const sp of level.spike_platforms) {
      if (!sp) continue;
      const tc = Math.max(1, Math.round(Number(sp.tile_count ?? 3)));
      const spCenterPx = Number(sp.x ?? 0) + tc * 8;
      // Only spawn floor-resting hanger legs when a supporting terrace actually sits directly beneath this spike platform
      const hasSupportTerrace = (level?.platforms || []).some((p) => {
        if (!p || !isTerracePlatform(p)) return false;
        const th = Math.max(1, Math.round(Number(p.tile_height ?? 1)));
        if (th < 2) return false;
        const px0 = Number(p.x ?? 0);
        const px1 = px0 + Math.max(1, Math.round(Number(p.tile_width ?? 1))) * TILE_SIZE;
        return spCenterPx >= px0 && spCenterPx <= px1;
      });
      if (!hasSupportTerrace) continue;
      const cx = wx(spCenterPx);
      const topY = wy(Number(sp.y ?? 84));
      const baseTerraceY = wy(platformTopY(2));
      const sy = Math.max(1.0, (topY - baseTerraceY + 0.08) / 1.78);
      batcher.add('spike_hanger', composeMatrix(cx, topY, -0.02, 0, 0, 0, 1.0, sy, 1.0), {
        color: isObsidianBiome ? new THREE.Color('#4A5674') : isGlacierBiome ? new THREE.Color('#6284A6') : isWhimsyBiome ? new THREE.Color('#5C4892') : actBrickCol(cx),
        castShadow: false,
        receiveShadow: true,
      });
    }
  }

  if (!isObsidianBiome && !isGlacierBiome && !isWhimsyBiome && worldW3d >= 38) {
    // Act 1 — Cozy Sunpetal Meadow Entrance
    if (!isMagmaBiome && !isSkywayBiome && models.mushroom_red && isOnSolidTierASpan(wx(46), 0.35)) {
      batcher.add('mushroom_red', composeMatrix(wx(46), tierATopY + 0.004, -1.56, 0, 0.7, 0, 1.08, 1.08, 1.08), {
        castShadow: false,
        receiveShadow: true,
      });
      contactAoSpecs.push({
        x: wx(46),
        y: sampleGrassCapWorldTopY(tierATopY, -1.56, TIER_A_Z_CENTER, TIER_A_SCALE_Z) + 0.012,
        z: -1.56,
        rx: 0.22,
        rz: 0.18,
        strength: 0.36,
        isPill: false,
      });
      tierAExclusions.push({ x0: wx(46) - 0.42, x1: wx(56) + 0.42 });
    }
    if (!isMagmaBiome && !isSkywayBiome && models.flower_cluster && isOnSolidTierASpan(wx(92), 0.35)) {
      batcher.add('flower_cluster', composeMatrix(wx(92), tierATopY + 0.004, -1.58, 0, 0.4, 0, 1.05, 1.05, 1.05), {
        color: _whiteColor.clone().lerp(actFoliageCol(wx(92)), 0.35),
        castShadow: false,
        receiveShadow: true,
      });
      tierAExclusions.push({ x0: wx(92) - 0.45, x1: wx(92) + 0.45 });
    }
    if (!isMagmaBiome && !isSkywayBiome && models.tree_round_canopy && isOnSolidTierASpan(wx(262), 0.65)) {
      batcher.add('tree_round_canopy', composeMatrix(wx(262), tierATopY + 0.004, -1.94, 0, 0.55, 0, 0.96, 1.02, 0.96), {
        color: actFoliageCol(wx(262)),
        castShadow: false,
        receiveShadow: false,
      });
      contactAoSpecs.push({
        x: wx(262),
        y: sampleGrassCapWorldTopY(tierATopY, -1.94, TIER_A_Z_CENTER, TIER_A_SCALE_Z) + 0.012,
        z: -1.94,
        rx: 0.48,
        rz: 0.38,
        strength: 0.38,
        isPill: false,
      });
      tierAExclusions.push({ x0: wx(262) - 0.72, x1: wx(262) + 0.72 });
    }

    // Act 2 — Sightline Craft
    if (!isMagmaBiome && !isSkywayBiome && models.flower_cluster && isOnSolidTierASpan(wx(726), 0.35)) {
      batcher.add('flower_cluster', composeMatrix(wx(726), tierATopY + 0.004, -1.56, 0, 1.1, 0, 1.02, 1.02, 1.02), {
        color: _whiteColor.clone().lerp(actFoliageCol(wx(726)), 0.35),
        castShadow: false,
        receiveShadow: true,
      });
      tierAExclusions.push({ x0: wx(726) - 0.45, x1: wx(726) + 0.45 });
    }
    if (!isMagmaBiome && !isSkywayBiome && models.flower_cluster && isOnSolidTierASpan(wx(804), 0.40) && !isExcludedTierA(wx(804), 0.4)) {
      batcher.add('flower_cluster', composeMatrix(wx(804), tierATopY + 0.004, -1.58, 0, 2.0, 0, 1.06, 1.06, 1.06), {
        color: _whiteColor.clone().lerp(actFoliageCol(wx(804)), 0.35),
        castShadow: false,
        receiveShadow: true,
      });
      if (models.wooden_fence) {
        batcher.add('wooden_fence', composeMatrix(wx(804), tierATopY + 0.002, -1.86, 0, -0.02, 0, 1.0, 1.0, 1.0), {
          color: actBrickCol(wx(804)),
          castShadow: false,
          receiveShadow: true,
        });
        const fenceAoY = sampleGrassCapWorldTopY(tierATopY, -1.86, TIER_A_Z_CENTER, TIER_A_SCALE_Z) + 0.012;
        contactAoSpecs.push(
          { x: wx(804) - 0.38, y: fenceAoY, z: -1.86, rx: 0.20, rz: 0.16, strength: 0.34, isPill: false },
          { x: wx(804) + 0.38, y: fenceAoY, z: -1.86, rx: 0.20, rz: 0.16, strength: 0.34, isPill: false }
        );
      }
      tierAExclusions.push({ x0: wx(804) - 0.60, x1: wx(804) + 0.60 });
    }
    if (!isMagmaBiome && models.tree_round_canopy && isOnSolidTierASpan(wx(836), 0.65) && !isExcludedTierA(wx(836), 0.4)) {
      batcher.add('tree_round_canopy', composeMatrix(wx(836), tierATopY + 0.004, -1.92, 0, -0.45, 0, 1.04, 1.08, 1.04), {
        color: actFoliageCol(wx(836)),
        castShadow: false,
        receiveShadow: false,
      });
      contactAoSpecs.push({
        x: wx(836),
        y: sampleGrassCapWorldTopY(tierATopY, -1.92, TIER_A_Z_CENTER, TIER_A_SCALE_Z) + 0.012,
        z: -1.92,
        rx: 0.50,
        rz: 0.40,
        strength: 0.38,
        isPill: false,
      });
      tierAExclusions.push({ x0: wx(836) - 0.72, x1: wx(836) + 0.72 });
    }

    // Extended World 1 Tier A framing
    if (!isMagmaBiome && models.wooden_fence && wx(1490) < worldW3d - 3.5 && isOnSolidTierASpan(wx(1490), 0.45) && !isExcludedTierA(wx(1490), 0.3)) {
      batcher.add('wooden_fence', composeMatrix(wx(1490), tierATopY + 0.002, -1.86, 0, 0.03, 0, 1.0, 1.0, 1.0), {
        color: actBrickCol(wx(1490)),
        castShadow: false,
        receiveShadow: true,
      });
    }
    if (
      !isSkywayBiome &&
      !isMagmaBiome &&
      !isCanopyBiomeGlobal &&
      !isObsidianBiome &&
      !isGlacierBiome &&
      !isWhimsyBiome &&
      models[archProtoKey] &&
      Array.isArray(level?.checkpoints) &&
      level.checkpoints.length > 1
    ) {
      for (let ci = 1; ci < level.checkpoints.length; ci++) {
        const cpX = wx(level.checkpoints[ci].x);
        if (cpX >= worldW3d - 3.5 || !isOnSolidTierASpan(cpX, 1.15) || isExcludedTierA(cpX, 0.8)) continue;
        const cpArchCol = isMagmaBiome ? _whiteColor : actBrickCol(cpX).lerp(VALLEY_COOL_ALPINE, 0.06);
        batcher.add(archProtoKey, composeMatrix(cpX, tierATopY - 0.04, -1.86, 0, 0.02, 0, 1.32, 1.30, 1.18), {
          color: cpArchCol,
          castShadow: false,
          receiveShadow: true,
        });
        tierAExclusions.push({ x0: cpX - 1.35, x1: cpX + 1.35 });
      }
    }
    if (!isMagmaBiome && models.tree_round_canopy && wx(3436) < worldW3d - 3.5 && isOnSolidTierASpan(wx(3436), 0.65) && !isExcludedTierA(wx(3436), 0.4)) {
      batcher.add('tree_round_canopy', composeMatrix(wx(3436), tierATopY + 0.004, -1.94, 0, 0.42, 0, 1.04, 1.08, 1.04), {
        color: actFoliageCol(wx(3436)),
        castShadow: false,
        receiveShadow: false,
      });
      contactAoSpecs.push({
        x: wx(3436),
        y: sampleGrassCapWorldTopY(tierATopY, -1.94, TIER_A_Z_CENTER, TIER_A_SCALE_Z) + 0.012,
        z: -1.94,
        rx: 0.50,
        rz: 0.40,
        strength: 0.38,
        isPill: false,
      });
      tierAExclusions.push({ x0: wx(3436) - 0.72, x1: wx(3436) + 0.72 });
    }

    // Act 3 — Whimsy Shrine Botanical Framing
    if (level?.wonder_flower && isOnSolidTierASpan(wx(level.wonder_flower.x + 13), 0.65)) {
      const wfX = wx(level.wonder_flower.x + 13);
      if (!isMagmaBiome && models.flower_cluster) {
        const flC = _whiteColor.clone().lerp(actFoliageCol(wfX), 0.35);
        batcher.add('flower_cluster', composeMatrix(wfX - 0.42, tierATopY + 0.004, -1.54, 0, 0.3, 0, 1.06, 1.06, 1.06), {
          color: flC,
          castShadow: false,
          receiveShadow: true,
        });
        batcher.add('flower_cluster', composeMatrix(wfX + 0.42, tierATopY + 0.004, -1.54, 0, 2.2, 0, 1.02, 1.02, 1.02), {
          color: flC,
          castShadow: false,
          receiveShadow: true,
        });
      }
      if (models.meadow_bush) {
        const bC = actFoliageCol(wfX);
        if (isOnSolidTierASpan(wfX - 0.94, 0.35)) {
          batcher.add('meadow_bush', composeMatrix(wfX - 0.94, tierATopY - 0.02, -1.78, 0, 0.8, 0, 0.86, 0.82, 0.86), {
            color: bC,
            castShadow: false,
            receiveShadow: true,
          });
        }
        if (isOnSolidTierASpan(wfX + 0.94, 0.35)) {
          batcher.add('meadow_bush', composeMatrix(wfX + 0.94, tierATopY - 0.02, -1.78, 0, 2.4, 0, 0.84, 0.80, 0.84), {
            color: bC,
            castShadow: false,
            receiveShadow: true,
          });
        }
      }
      tierAExclusions.push({ x0: wfX - 1.25, x1: wfX + 1.25 });
    }
    if (!isSkywayBiome && !framedWonderSeedWithPortal && level?.wonder_seed && models[archProtoKey] && isOnSolidTierASpan(wx(level.wonder_seed.x + 12), 1.3)) {
      const wsPxX = Number(level.wonder_seed.x ?? 0) + 12;
      const wsX = wx(wsPxX);
      const isCustomShrineArch = isMagmaBiome || isObsidianBiome || isGlacierBiome || isWhimsyBiome || isCanopyBiomeGlobal;
      const nearCustomGoalArch =
        isCustomShrineArch &&
        Boolean(level?.last_star) &&
        Math.abs(wsX - wx(Number(level.last_star!.x ?? 0) + 16)) < 8.5;
      const coinOverlapsShrineCrest =
        isCustomShrineArch &&
        (level?.wonder_coins || []).some((wc) => Math.abs(wx(Number(wc.x ?? 0)) - wsX) < 1.35);
      if (!nearCustomGoalArch && !coinOverlapsShrineCrest) {
        const shrineArchCol = isCustomShrineArch ? _whiteColor : actBrickCol(wsX).lerp(VALLEY_COOL_ALPINE, 0.05);
        let wsTerraceY: number | null = null;
        if (isCustomShrineArch) {
          for (const p of level?.platforms || []) {
            if (!p || !isTerracePlatform(p)) continue;
            const px0 = Number(p.x ?? 0);
            const pw = Math.max(1, Math.round(Number(p.tile_width ?? 1))) * TILE_SIZE;
            if (wsPxX >= px0 - 16 && wsPxX <= px0 + pw + 16) {
              const th = Math.max(1, Math.round(Number(p.tile_height ?? 1)));
              const candY = wy(platformTopY(th)) - 0.04;
              wsTerraceY = wsTerraceY === null ? candY : Math.max(wsTerraceY, candY);
            }
          }
        }
        const onWsTerrace = wsTerraceY !== null;
        const wsArchY = onWsTerrace ? wsTerraceY : tierATopY - 0.04;
        const wsArchZ = onWsTerrace ? -0.66 : -1.86;
        const wsSx = onWsTerrace ? 0.80 : isCustomShrineArch ? 0.92 : 1.48;
        const wsSy = onWsTerrace ? 0.74 : isCustomShrineArch ? 0.86 : 1.46;
        const wsSz = onWsTerrace ? 0.86 : isCustomShrineArch ? 0.94 : 1.25;
        batcher.add(archProtoKey, composeMatrix(wsX, wsArchY, wsArchZ, 0, 0.02, 0, wsSx, wsSy, wsSz), {
          color: shrineArchCol,
          castShadow: false,
          receiveShadow: true,
        });
        if (!onWsTerrace) {
          const wsArchAoY = sampleGrassCapWorldTopY(tierATopY, -1.86, TIER_A_Z_CENTER, TIER_A_SCALE_Z) + 0.012;
          const wsAoOff = isCustomShrineArch ? 0.68 : 0.94;
          contactAoSpecs.push(
            { x: wsX - wsAoOff, y: wsArchAoY, z: -1.86, rx: 0.44, rz: 0.36, strength: 0.44, isPill: false },
            { x: wsX + wsAoOff, y: wsArchAoY, z: -1.86, rx: 0.44, rz: 0.36, strength: 0.44, isPill: false }
          );
        }
        if (!isMagmaBiome && models.flower_cluster) {
          const wsFl = _whiteColor.clone().lerp(actFoliageCol(wsX), 0.35);
          batcher.add('flower_cluster', composeMatrix(wsX - 1.18, tierATopY + 0.004, -1.60, 0, 0.6, 0, 1.08, 1.08, 1.08), {
            color: wsFl,
            castShadow: false,
            receiveShadow: true,
          });
          batcher.add('flower_cluster', composeMatrix(wsX + 1.18, tierATopY + 0.004, -1.60, 0, 2.5, 0, 1.08, 1.08, 1.08), {
            color: wsFl,
            castShadow: false,
            receiveShadow: true,
          });
        }
        tierAExclusions.push({ x0: wsX - 1.55, x1: wsX + 1.55 });
      }
    }

    // Act 4 — Celebratory Goal Star Finale Shrine Foliage Framing
    if (level?.last_star && isOnSolidTierASpan(wx(level.last_star.x + 16), 1.5)) {
      const goalX = wx(level.last_star.x + 16);
      if (!framedGoalWithViaduct && models[archProtoKey]) {
        const finaleArchCol =
          isMagmaBiome || isSkywayBiome || isCanopyBiomeGlobal ? _whiteColor : actBrickCol(goalX).lerp(VALLEY_COOL_ALPINE, 0.04);
        const archSx = isSkywayBiome ? 0.92 : isMagmaBiome ? 0.88 : isCanopyBiomeGlobal ? 0.86 : 1.62;
        const archSy = isSkywayBiome ? 0.76 : isMagmaBiome ? 0.78 : isCanopyBiomeGlobal ? 0.76 : 1.62;
        const archSz = isSkywayBiome ? 0.92 : isMagmaBiome ? 0.92 : isCanopyBiomeGlobal ? 0.92 : 1.32;
        let archBaseY = tierATopY - 0.04;
        if (isSkywayBiome || isMagmaBiome || isCanopyBiomeGlobal) {
          const goalPxX = Number(level.last_star.x ?? 0) + 16;
          for (const p of level?.platforms || []) {
            if (!p || !isTerracePlatform(p)) continue;
            const px0 = Number(p.x ?? 0);
            const pw = Math.max(1, Math.round(Number(p.tile_width ?? 1))) * TILE_SIZE;
            if (goalPxX >= px0 - 16 && goalPxX <= px0 + pw + 16) {
              const th = Math.max(1, Math.round(Number(p.tile_height ?? 1)));
              archBaseY = Math.max(archBaseY, wy(platformTopY(th)) - 0.04);
            }
          }
        }
        batcher.add(archProtoKey, composeMatrix(goalX, archBaseY, isSkywayBiome || isMagmaBiome || isCanopyBiomeGlobal ? -0.66 : -1.86, 0, -0.02, 0, archSx, archSy, archSz), {
          color: finaleArchCol,
          castShadow: false,
          receiveShadow: true,
        });
        if (!(isSkywayBiome || isMagmaBiome || isCanopyBiomeGlobal)) {
          const goalArchAoY = sampleGrassCapWorldTopY(tierATopY, -1.86, TIER_A_Z_CENTER, TIER_A_SCALE_Z) + 0.012;
          contactAoSpecs.push(
            { x: goalX - 1.04, y: goalArchAoY, z: -1.86, rx: 0.48, rz: 0.38, strength: 0.44, isPill: false },
            { x: goalX + 1.04, y: goalArchAoY, z: -1.86, rx: 0.48, rz: 0.38, strength: 0.44, isPill: false }
          );
        }
      }
      if (!isMagmaBiome && models.tree_round_canopy) {
        const treeAoY = sampleGrassCapWorldTopY(tierATopY, -1.94, TIER_A_Z_CENTER, TIER_A_SCALE_Z) + 0.012;
        if (isOnSolidTierASpan(goalX - 1.95, 0.6)) {
          batcher.add('tree_round_canopy', composeMatrix(goalX - 1.95, tierATopY + 0.004, -1.94, 0, 0.4, 0, 1.04, 1.10, 1.04), {
            color: actFoliageCol(goalX - 1.95),
            castShadow: false,
            receiveShadow: false,
          });
          contactAoSpecs.push({ x: goalX - 1.95, y: treeAoY, z: -1.94, rx: 0.50, rz: 0.40, strength: 0.38, isPill: false });
        }
        if (isOnSolidTierASpan(goalX + 1.95, 0.6)) {
          batcher.add('tree_round_canopy', composeMatrix(goalX + 1.95, tierATopY + 0.004, -1.94, 0, 2.1, 0, 1.08, 1.14, 1.08), {
            color: actFoliageCol(goalX + 1.95),
            castShadow: false,
            receiveShadow: false,
          });
          contactAoSpecs.push({ x: goalX + 1.95, y: treeAoY, z: -1.94, rx: 0.52, rz: 0.42, strength: 0.38, isPill: false });
        }
      }
      if (!isMagmaBiome && models.flower_cluster) {
        const gFl = _whiteColor.clone().lerp(actFoliageCol(goalX), 0.35);
        batcher.add('flower_cluster', composeMatrix(goalX - 1.35, tierATopY + 0.004, -1.58, 0, 0.9, 0, 1.12, 1.12, 1.12), {
          color: gFl,
          castShadow: false,
          receiveShadow: true,
        });
        batcher.add('flower_cluster', composeMatrix(goalX + 1.35, tierATopY + 0.004, -1.58, 0, 2.6, 0, 1.12, 1.12, 1.12), {
          color: gFl,
          castShadow: false,
          receiveShadow: true,
        });
      }
      tierAExclusions.push({ x0: goalX - 2.35, x1: goalX + 2.35 });
    }
  }

  // World 5 Obsidian Keep: Grand iron portcullis gatehouse anchored directly on the goal bastion behind last_star
  if (isObsidianBiome && level?.last_star && models.iron_portcullis_arch) {
    const goalPxX = Number(level.last_star.x ?? 0) + 16;
    const goalX = wx(goalPxX);
    let goalY = floorTopY;
    for (const p of level?.platforms || []) {
      if (!p || !isTerracePlatform(p)) continue;
      const px0 = Number(p.x ?? 0);
      const pw = Math.max(1, Math.round(Number(p.tile_width ?? 1))) * TILE_SIZE;
      if (goalPxX >= px0 - 16 && goalPxX <= px0 + pw + 16) {
        const th = Math.max(1, Math.round(Number(p.tile_height ?? 1)));
        goalY = Math.max(goalY, wy(platformTopY(th)));
      }
    }
    obsidianGoalPos = { x: goalX, y: goalY };
    batcher.add(
      'iron_portcullis_arch',
      composeMatrix(goalX, goalY - 0.04, -0.66, 0, 0, 0, 0.80, 0.68, 0.88),
      { color: _whiteColor, castShadow: false, receiveShadow: true },
    );
  }

  // World 6 Frostbite Glacier: Grand frosty rune arch anchored directly on the snow goal podium behind last_star
  if (isGlacierBiome && level?.last_star && models.glacier_rune_arch) {
    const goalPxX = Number(level.last_star.x ?? 0) + 16;
    const goalX = wx(goalPxX);
    let goalY = floorTopY;
    for (const p of level?.platforms || []) {
      if (!p || !isTerracePlatform(p)) continue;
      const px0 = Number(p.x ?? 0);
      const pw = Math.max(1, Math.round(Number(p.tile_width ?? 1))) * TILE_SIZE;
      if (goalPxX >= px0 - 16 && goalPxX <= px0 + pw + 16) {
        const th = Math.max(1, Math.round(Number(p.tile_height ?? 1)));
        goalY = Math.max(goalY, wy(platformTopY(th)));
      }
    }
    batcher.add(
      'glacier_rune_arch',
      composeMatrix(goalX, goalY - 0.04, -0.62, 0, 0, 0, 0.82, 0.70, 0.88),
      { color: _whiteColor, castShadow: false, receiveShadow: true },
    );
    if (models.frosted_pine) {
      batcher.add('frosted_pine', composeMatrix(goalX - 2.05, floorTopY - 0.02, -1.78, 0, 0.35, 0, 0.96, 1.02, 0.96), { castShadow: false, receiveShadow: true });
      batcher.add('frosted_pine', composeMatrix(goalX + 2.05, floorTopY - 0.02, -1.78, 0, 1.9, 0, 0.92, 0.98, 0.92), { castShadow: false, receiveShadow: true });
    }
  }

  // World 7 Starlight Whimsy: Grand double-ringed Sun-and-Moon Storybook Portal framing last_star
  if (isWhimsyBiome && level?.last_star && models.whimsy_crown_portal) {
    const goalPxX = Number(level.last_star.x ?? 0) + 16;
    const goalX = wx(goalPxX);
    let goalY = floorTopY;
    for (const p of level?.platforms || []) {
      if (!p || !isTerracePlatform(p)) continue;
      const px0 = Number(p.x ?? 0);
      const pw = Math.max(1, Math.round(Number(p.tile_width ?? 1))) * TILE_SIZE;
      if (goalPxX >= px0 - 16 && goalPxX <= px0 + pw + 16) {
        const th = Math.max(1, Math.round(Number(p.tile_height ?? 1)));
        goalY = Math.max(goalY, wy(platformTopY(th)));
      }
    }
    batcher.add(
      'whimsy_crown_portal',
      composeMatrix(goalX, goalY - 0.04, -0.58, 0, 0, 0, 0.82, 0.76, 0.88),
      { color: _whiteColor, castShadow: false, receiveShadow: true },
    );
    if (models.whimsy_star_lantern) {
      const supportYAtWorldX = (targetX: number): number => {
        let bestY = floorTopY;
        for (const p of level?.platforms || []) {
          if (!p || !isTerracePlatform(p)) continue;
          const x0w = wx(Number(p.x ?? 0));
          const x1w = wx(Number(p.x ?? 0) + Math.max(1, Math.round(Number(p.tile_width ?? 1))) * TILE_SIZE);
          if (targetX >= x0w - 0.14 && targetX <= x1w + 0.14) {
            const th = Math.max(1, Math.round(Number(p.tile_height ?? 1)));
            bestY = Math.max(bestY, wy(platformTopY(th)));
          }
        }
        return bestY;
      };
      const leftLanternX = goalX - 2.16;
      const rightLanternX = goalX + 2.16;
      batcher.add('whimsy_star_lantern', composeMatrix(leftLanternX, supportYAtWorldX(leftLanternX) - 0.02, -0.82, 0, Math.PI - 0.12, 0, 0.88, 0.88, 0.88), { castShadow: false, receiveShadow: true });
      batcher.add('whimsy_star_lantern', composeMatrix(rightLanternX, supportYAtWorldX(rightLanternX) - 0.02, -0.82, 0, 0.12, 0, 0.88, 0.88, 0.88), { castShadow: false, receiveShadow: true });
    }
    if (models.whimsy_dream_tree) {
      batcher.add('whimsy_dream_tree', composeMatrix(goalX - 2.38, floorTopY - 0.02, -1.78, 0, 0.25, 0, 1.02, 1.06, 1.02), { castShadow: false, receiveShadow: true });
      batcher.add('whimsy_dream_tree', composeMatrix(goalX + 2.38, floorTopY - 0.02, -1.78, 0, -0.35, 0, 0.98, 1.02, 0.98), { castShadow: false, receiveShadow: true });
    }
  }

  const subtractNotches = (a0: number, a1: number): Array<{ a: number; b: number }> => {
    let segs = [{ a: a0, b: a1 }];
    for (const notch of gorgeNotchWindows) {
      const next: Array<{ a: number; b: number }> = [];
      for (const seg of segs) {
        if (notch.x1 <= seg.a + 0.05 || notch.x0 >= seg.b - 0.05) {
          next.push(seg);
        } else {
          if (notch.x0 - seg.a >= 0.7) next.push({ a: seg.a, b: notch.x0 });
          if (seg.b - notch.x1 >= 0.7) next.push({ a: notch.x1, b: seg.b });
        }
      }
      segs = next;
    }
    return segs;
  };
  if (isSkywayBiome && Array.isArray(level?.platforms)) {
    for (const p of level.platforms) {
      if (p?.material !== 'cloud') continue;
      const cx0 = wx(Number(p.x ?? 0)) - 0.35;
      const cx1 = wx(Number(p.x ?? 0) + Math.max(1, Math.round(Number(p.tile_width ?? 1))) * TILE_SIZE) + 0.35;
      tierAExclusions.push({ x0: cx0, x1: cx1 });
    }
  }
  if (isWhimsyBiome || isGlacierBiome || isMagmaBiome || isSkywayBiome) {
    for (const p of level?.platforms || []) {
      if (!p || !isTerracePlatform(p)) continue;
      const tx0 = wx(Number(p.x ?? 0));
      const tx1 = wx(Number(p.x ?? 0) + Math.max(1, Math.round(Number(p.tile_width ?? 1))) * TILE_SIZE);
      tierAExclusions.push({ x0: tx0 - 0.55, x1: tx1 + 0.55 });
    }
    for (const t of level?.axe_traps || []) {
      if (!t) continue;
      const ax = wx(Number(t.pillar_x ?? 0) + 24);
      tierAExclusions.push({ x0: ax - 1.35, x1: ax + 1.35 });
    }
    for (const fp of level?.float_platforms || []) {
      if (!fp) continue;
      const fx0 = wx(Number(fp.x ?? 0));
      const fx1 = wx(Number(fp.x ?? 0) + Math.max(1, Number(fp.tile_count ?? 1)) * FLOAT_PLATFORM_PIECE_W);
      tierAExclusions.push({ x0: fx0 - 0.55, x1: fx1 + 0.55 });
    }
    for (const r of level?.rails || []) {
      if (!r) continue;
      const rx0 = wx(Number(r.x ?? 0));
      const rx1 = wx(Number(r.x ?? 0) + Math.max(1, Number(r.w ?? 1)) * 16);
      tierAExclusions.push({ x0: rx0 - 0.55, x1: rx1 + 0.55 });
    }
    for (const cp of level?.checkpoints || []) {
      if (!cp) continue;
      const cx = wx(Number(cp.x ?? 0));
      tierAExclusions.push({ x0: cx - 0.75, x1: cx + 0.75 });
    }
    if (level?.wonder_flower) {
      const wfx = wx(Number(level.wonder_flower.x ?? 0));
      tierAExclusions.push({ x0: wfx - 0.75, x1: wfx + 0.75 });
    }
    if (level?.wonder_seed) {
      const wsx = wx(Number(level.wonder_seed.x ?? 0));
      tierAExclusions.push({ x0: wsx - 0.75, x1: wsx + 0.75 });
    }
    for (const bp of [
      ...(level?.bouncepads_small || []),
      ...(level?.bouncepads_medium || []),
      ...(level?.bouncepads_high || []),
    ]) {
      if (!bp) continue;
      const bx = wx(Number(bp.x ?? 0) + 24);
      tierAExclusions.push({ x0: bx - 0.75, x1: bx + 0.75 });
    }
    for (const br of level?.bridges || []) {
      if (!br) continue;
      const bx0 = wx(Number(br.x ?? 0));
      const bx1 = wx(Number(br.x ?? 0) + Math.max(1, Number(br.brick_count ?? 1)) * BRIDGE_TILE_W);
      tierAExclusions.push({ x0: bx0 - 0.75, x1: bx1 + 0.75 });
    }
    if ((isWhimsyBiome || isGlacierBiome) && level?.last_star) {
      const gx = wx(Number(level.last_star.x ?? 0) + 16);
      tierAExclusions.push({ x0: gx - 2.6, x1: gx + 2.6 });
    }
  }
  if (!isObsidianBiome) {
    for (let i = 0; i < floorSpans.length; i++) {
    const span = floorSpans[i];
    const spanRx0 = clamp(wx(span.a), -3.5, worldW3d + 3.5);
    const spanRx1 = clamp(wx(span.b), -3.5, worldW3d + 3.5);
    const carvedTierASpans = subtractNotches(spanRx0, spanRx1);
    for (let ci = 0; ci < carvedTierASpans.length; ci++) {
      const rx0 = carvedTierASpans[ci].a;
      const rx1 = carvedTierASpans[ci].b;
      const rw = rx1 - rx0;
      if (rw < 0.8) continue;

      // Tier A: Immediate rear grassy tabletop shelf overlapping cleanly beneath front floor lip
      enqueueRearTerraceLedge(rx0 + 0.08, rx1 - 0.08, tierATopY, TIER_A_Z_CENTER, TIER_A_SCALE_Z, 1400 + i * 71 + ci * 19, 0.04);
      if (!isMagmaBiome && !isGlacierBiome && !isWhimsyBiome && rx1 - rx0 > 0.4) {
        fluffyGrassSpans.push({
          x0: rx0 + 0.12,
          x1: rx1 - 0.12,
          topY: tierATopY,
          zCenter: TIER_A_Z_CENTER,
          scaleZ: TIER_A_SCALE_Z,
          valleyBlend: 0.04,
          turfTint: sampleActColorAtX(phaseProfile, 'turf', (rx0 + rx1) * 0.5, worldW3d),
        });
      }

      const tSlots = Math.max(1, Math.floor(rw / 2.35));
      for (let s = 0; s < tSlots; s++) {
        const px = lerp(rx0 + 0.35, rx1 - 0.35, (s + 0.5) / tSlots);
        if (isExcludedTierA(px, 0.36)) continue;
        const pz = -1.54 + (hashUnit(1410 + i * 17 + ci, s, 3) - 0.5) * 0.42;
        const ts = 0.80 + hashUnit(1410 + i * 17 + ci, s, 7) * 0.38;
        if (isMagmaBiome) {
          const nearFloorSaw = (level?.circular_saws || []).some((saw) => {
            if (!saw || Number(saw.y ?? FLOOR_Y) < FLOOR_Y - 40) return false;
            const sx0 = wx(Math.min(Number(saw.patrol_x0 ?? saw.x ?? 0), Number(saw.patrol_x1 ?? saw.x ?? 0)));
            const sx1 = wx(Math.max(Number(saw.patrol_x0 ?? saw.x ?? 0), Number(saw.patrol_x1 ?? saw.x ?? 0)));
            return px >= sx0 - 0.45 && px <= sx1 + 0.45;
          });
          if (nearFloorSaw) continue;
          if (hashUnit(1410 + i, s, 45) > 0.45) {
            batcher.add('obsidian_crystal', composeMatrix(px, tierATopY - 0.02, pz - 0.08, 0, hashUnit(1410 + i, s, 11) * Math.PI * 2, 0, ts * 0.78, ts * 0.78, ts * 0.78), {
              color: _whiteColor,
              castShadow: false,
              receiveShadow: true,
            });
            localLightAnchors.push({ x: px, y: tierATopY + 0.36, z: pz - 0.04, radius: 3.8, color: '#B85CFF', intensity: 0.56, flickerAmp: 0.08, flickerFreq: 2.2 });
          } else {
            batcher.add('scorched_tuft', composeMatrix(px, tierATopY - 0.01, pz, 0, hashUnit(1410 + i, s, 11) * Math.PI * 2, 0, ts, ts, ts), {
              color: _whiteColor,
              castShadow: false,
              receiveShadow: true,
            });
          }
          continue;
        }
        if (isGlacierBiome) {
          const hG = hashUnit(1410 + i, s, 61);
          if (hG > 0.56 && models.frosted_pine && !isExcludedTierA(px, 0.65)) {
            const ps = 0.78 + hashUnit(1410 + i, s, 63) * 0.42;
            batcher.add('frosted_pine', composeMatrix(px, tierATopY - 0.02, -1.84, 0, hG * Math.PI * 2, 0, ps, ps * 1.05, ps), {
              color: _whiteColor,
              castShadow: false,
              receiveShadow: true,
            });
          } else if (hG > 0.28 && models.glacier_crystal) {
            const cs = 0.68 + hashUnit(1410 + i, s, 65) * 0.42;
            batcher.add('glacier_crystal', composeMatrix(px, tierATopY - 0.02, pz - 0.08, 0, hG * Math.PI * 2, 0, cs, cs, cs), {
              color: _whiteColor,
              castShadow: false,
              receiveShadow: true,
            });
            localLightAnchors.push({ x: px, y: tierATopY + 0.40, z: pz - 0.04, radius: 4.0, color: '#78ECFF', intensity: 0.44, flickerAmp: 0.06, flickerFreq: 1.8 });
          }
          continue;
        }
        if (isWhimsyBiome) {
          const hW = hashUnit(1710 + i, s, 71);
          if (hW > 0.62 && models.whimsy_dream_tree && !isExcludedTierA(px, 0.72)) {
            const ps = 0.84 + hashUnit(1710 + i, s, 73) * 0.32;
            batcher.add('whimsy_dream_tree', composeMatrix(px, tierATopY - 0.02, -1.86, 0, (hW - 0.5) * 0.9, 0, ps, ps, ps), {
              color: _whiteColor,
              castShadow: false,
              receiveShadow: true,
            });
          } else if (hW > 0.22 && models.whimsy_star_lantern && !isExcludedTierA(px, 0.52)) {
            const ls = 0.82 + hashUnit(1710 + i, s, 75) * 0.24;
            batcher.add('whimsy_star_lantern', composeMatrix(px, tierATopY - 0.02, pz - 0.14, 0, hW > 0.45 ? 0.18 : Math.PI - 0.18, 0, ls, ls, ls), {
              color: _whiteColor,
              castShadow: false,
              receiveShadow: true,
            });
            localLightAnchors.push({ x: px, y: tierATopY + 0.72 * ls, z: pz - 0.06, radius: 4.6, color: '#7CE8FF', intensity: 0.62, flickerAmp: 0.10, flickerFreq: 2.6 });
          }
          continue;
        }
        batcher.add('grass_tuft', composeMatrix(px, tierATopY - 0.004, pz, 0, hashUnit(1410 + i, s, 11) * Math.PI * 2, 0, ts, ts, ts), {
          color: sampleActColorAtX(phaseProfile, 'turf', px, worldW3d),
          castShadow: false,
          receiveShadow: true,
        });
        if (models.meadow_bush && hashUnit(1410 + i, s, 13) > 0.72 && !isExcludedTierA(px, 0.62)) {
          const bs = 0.82 + hashUnit(1410 + i, s, 15) * 0.34;
          batcher.add('meadow_bush', composeMatrix(px, tierATopY - 0.02, -1.78, 0, s * 1.3, 0, bs, bs, bs), {
            color: actFoliageCol(px),
            castShadow: false,
            receiveShadow: true,
          });
          contactAoSpecs.push({
            x: px,
            y: sampleGrassCapWorldTopY(tierATopY, -1.78, TIER_A_Z_CENTER, TIER_A_SCALE_Z) + 0.012,
            z: -1.78,
            rx: 0.42 * bs,
            rz: 0.34 * bs,
            strength: 0.32,
            isPill: false,
          });
        }
        if (hashUnit(1410 + i, s, 17) > 0.68) {
          const ps = 0.72 + hashUnit(1410 + i, s, 19) * 0.45;
          batcher.add('pebble', composeMatrix(px + 0.22, tierATopY + 0.004, pz - 0.14, 0, s * 1.1, 0, ps, ps, ps), {
            color: actBrickCol(px),
            castShadow: false,
            receiveShadow: true,
          });
        }
      }
      if (!isMagmaBiome && !isSkywayBiome && !isGlacierBiome && !isWhimsyBiome && models.wooden_fence && rw >= 3.2) {
        const fStart = rx0 + 0.85;
        const fCount = Math.min(3, Math.floor((rw - 1.5) / 1.0));
        for (let fi = 0; fi < fCount; fi++) {
          const fx = fStart + fi * 0.98;
          if (isExcludedTierA(fx, 0.58)) continue;
          batcher.add(
            'wooden_fence',
            composeMatrix(fx, tierATopY + 0.002, -1.86, 0, 0.03 * (fi % 2 === 0 ? 1 : -1), 0, 1.0, 1.0, 1.0),
            { color: actBrickCol(fx), castShadow: false, receiveShadow: true }
          );
          const fAoY = sampleGrassCapWorldTopY(tierATopY, -1.86, TIER_A_Z_CENTER, TIER_A_SCALE_Z) + 0.012;
          contactAoSpecs.push(
            { x: fx - 0.38, y: fAoY, z: -1.86, rx: 0.20, rz: 0.16, strength: 0.34, isPill: false },
            { x: fx + 0.38, y: fAoY, z: -1.86, rx: 0.20, rz: 0.16, strength: 0.34, isPill: false }
          );
        }
      }
    }

    // Tier B: Staggered mid-hillside retaining ledges stepping down into the alpine river gorge (Z ~ -2.65)
    const rwFull = spanRx1 - spanRx0;
    if (rwFull >= 2.4) {
      const nSub = Math.max(1, Math.floor(rwFull / 4.2));
      const subW = rwFull / nSub;
      for (let j = 0; j < nSub; j++) {
        const sx0 = spanRx0 + j * subW + 0.22;
        const sx1 = spanRx0 + (j + 1) * subW - 0.22;
        const subMidX = (sx0 + sx1) * 0.5;
        if (sx1 - sx0 < 1.2 || isInGorgeNotch(subMidX, 0.65)) continue;
        const tSeed = 1700 + i * 97 + j * 31;
        const tierBTopY = floorTopY - 0.56 - hashUnit(tSeed, 1, 3) * 0.42;
        const tierBZ = -2.58 - hashUnit(tSeed, 2, 5) * 0.46;
        enqueueRearTerraceLedge(sx0, sx1, tierBTopY, tierBZ, 0.90, tSeed, 0.08);
        if (isWhimsyBiome) {
          if (models.whimsy_dream_tree && hashUnit(tSeed, 3, 7) > 0.56) {
            const pScale = 0.72 + hashUnit(tSeed, 4, 11) * 0.28;
            const treeX = lerp(sx0 + 0.35, sx1 - 0.35, hashUnit(tSeed, 5, 13));
            batcher.add(
              'whimsy_dream_tree',
              composeMatrix(treeX, tierBTopY + 0.004, tierBZ - 0.08, 0, hashUnit(tSeed, 6, 17) * Math.PI * 2, 0, pScale, pScale, pScale),
              { castShadow: false, receiveShadow: false }
            );
          }
        } else if (isGlacierBiome) {
          if (models.frosted_pine && hashUnit(tSeed, 3, 7) > 0.58) {
            const pScale = 0.72 + hashUnit(tSeed, 4, 11) * 0.28;
            const treeX = lerp(sx0 + 0.35, sx1 - 0.35, hashUnit(tSeed, 5, 13));
            batcher.add(
              'frosted_pine',
              composeMatrix(treeX, tierBTopY + 0.004, tierBZ - 0.08, 0, hashUnit(tSeed, 6, 17) * Math.PI * 2, 0, pScale, pScale, pScale),
              { castShadow: false, receiveShadow: false }
            );
          }
        } else if (!isMagmaBiome && hashUnit(tSeed, 3, 7) > 0.42) {
          const pScale = 0.78 + hashUnit(tSeed, 4, 11) * 0.34;
          const tKey = models.tree_round_canopy && (i + j) % 2 === 0 ? 'tree_round_canopy' : 'pine_tree';
          const treeX = lerp(sx0 + 0.35, sx1 - 0.35, hashUnit(tSeed, 5, 13));
          batcher.add(
            tKey,
            composeMatrix(
              treeX,
              tierBTopY + 0.004,
              tierBZ - 0.08,
              0,
              hashUnit(tSeed, 6, 17) * Math.PI * 2,
              0,
              pScale,
              pScale,
              pScale
            ),
            { color: actFoliageCol(treeX), castShadow: false, receiveShadow: false }
          );
          contactAoSpecs.push({
            x: treeX,
            y: sampleGrassCapWorldTopY(tierBTopY, tierBZ - 0.08, tierBZ, 0.90) + 0.012,
            z: tierBZ - 0.08,
            rx: 0.46 * pScale,
            rz: 0.36 * pScale,
            strength: 0.32,
            isPill: false,
          });
        }
      }
    }
    }
  }

  // ---- 2. Translucent Crystal Water in Floor Gaps + Spillway Culverts + Ember Bedrock --
  const waterGroup = new THREE.Group();
  waterGroup.name = 'WaterGaps';
  worldGroup.add(waterGroup);

  const gapCentersX: number[] = [];
  const waterGapAnchors: WaterGapAnchor[] = [];
  for (let i = 0; i < gapIntervals.length; i++) {
    const gap = gapIntervals[i];
    const x0 = wx(gap.a) - 0.05;
    const x1 = wx(gap.b) + 0.05;
    const cx = (x0 + x1) * 0.5;
    gapCentersX.push(cx);
    const w = Math.max(0.3, x1 - x0);
    const isFireGap = phaseProfile.fireGapXs.some((fx) => Math.abs(fx - cx) < 0.85);
    const activeFluidKind = resolveLevelFluidKind(level);
    waterGapAnchors.push({
      x: cx,
      y: activeFluidKind === 'cloud_sea' ? WATER_SURFACE_Y - 0.55 : WATER_SURFACE_Y,
      z: FLOOR_Z_CENTER,
      width: w,
    });
    // Match foreground tabletop Z depth centered on FLOOR_Z_CENTER; Cloudspire Skyway leaves sky gaps open above the cumulus sea!
    if (activeFluidKind !== 'cloud_sea') {
      const activeFluidCfg = {
        kind: activeFluidKind,
        ...phaseProfile.theme.fluidVisuals,
      };
      const liquidMesh = createWaterMesh(w, WATER_BODY_H, 1.68, activeFluidCfg);
      liquidMesh.position.set(cx, WATER_SURFACE_Y - WATER_BODY_H * 0.5, FLOOR_Z_CENTER);
      liquidMesh.userData.rainbowStrength =
        isFireGap || activeFluidKind !== 'water'
          ? 0.0
          : phaseProfile.phaseCode === '1-4'
            ? 0.16
            : i % 2 === 1 || i === 0
              ? 1.0
              : 0.25;
      waterGroup.add(liquidMesh);
      waterMeshes.push(liquidMesh);
      disposables.push(liquidMesh.geometry, liquidMesh.material);
    }

    if (isWhimsyBiome && isFireGap && models.whimsy_star_brazier) {
      const brazierMat = composeMatrix(cx, WATER_SURFACE_Y + 0.04, FLOOR_Z_CENTER + 0.06, 0, 0, 0, Math.max(0.85, Math.min(1.45, w * 0.56)), 1.0, 1.0);
      batcher.add('whimsy_star_brazier', brazierMat, { castShadow: false, receiveShadow: false });
    } else if (!isMagmaBiome && !isObsidianBiome && !isWhimsyBiome && isFireGap && models.ember_bedrock) {
      const eMat = composeMatrix(cx, WATER_SURFACE_Y, FLOOR_Z_CENTER, 0, 0, 0, w, 1.0, 1.0);
      batcher.add('ember_bedrock', eMat, { castShadow: false, receiveShadow: true });
      if (models.ember_bedrock_glow) {
        batcher.add('ember_bedrock_glow', eMat, { castShadow: false, receiveShadow: false });
      }
    } else if (!isMagmaBiome && !isSkywayBiome && !isObsidianBiome && !isGlacierBiome && !isWhimsyBiome && models.spillway_culvert) {
      batcher.add(
        'spillway_culvert',
        composeMatrix(cx, WATER_SURFACE_Y, FLOOR_Z_CENTER, 0, 0, 0, w, 1.0, 1.0),
        { color: actBrickCol(cx), castShadow: false, receiveShadow: true }
      );
    }

    // Raised mossy waterfall rocks crowning curved cliff cheeks & gorge plunge (skipped in Volcanic molten lava & Obsidian Keep!)
    if (isMagmaBiome || isObsidianBiome || isGlacierBiome || isWhimsyBiome) {
      for (const side of [-1, 1] as const) {
        const edgeX = side < 0 ? x0 - 0.12 : x1 + 0.12;
        for (let ci = 0; ci < 2; ci++) {
          const cy = ci === 0 ? -0.45 : -1.22;
          const cz = FLOOR_Z_CENTER + 0.62 - ci * 0.06;
          const cs = 0.16 + ci * 0.06;
          cobbleItems.push({
            m: composeMatrix(edgeX, cy, cz, 0.08, i * 1.3 + ci * 0.9, side * 0.18, cs * 1.25, cs * 0.82, cs * 0.92),
            c: new THREE.Color(
              isObsidianBiome
                ? ci === 0 ? '#363E56' : '#22273B'
                : isGlacierBiome
                  ? ci === 0 ? '#9EC4E0' : '#5E84A4'
                  : isWhimsyBiome
                    ? ci === 0 ? '#6C56A4' : '#34265E'
                    : ci === 0 ? '#4A424C' : '#322C36'
            ),
          });
        }
      }
    } else if (isSkywayBiome) {
      for (const side of [-1, 1] as const) {
        const edgeX = side < 0 ? x0 - 0.12 : x1 + 0.12;
        for (let ci = 0; ci < 2; ci++) {
          const cy = ci === 0 ? -0.42 : -1.18;
          const cz = FLOOR_Z_CENTER + 0.58 - ci * 0.06;
          const cs = 0.15 + ci * 0.05;
          cobbleItems.push({
            m: composeMatrix(edgeX, cy, cz, 0.08, i * 1.3 + ci * 0.9, side * 0.18, cs * 1.25, cs * 0.82, cs * 0.92),
            c: blendCobbleTint(cobblePalette[(i + ci + (side > 0 ? 1 : 0)) % cobblePalette.length], edgeX),
          });
        }
      }
    } else if (models.waterfall_rocks && !isFireGap) {
      const rockColor = actBrickCol(cx);
      const lipY = 0.80 + (i % 2) * 0.06;
      batcher.add(
        'waterfall_rocks',
        composeMatrix(x0 - 0.06, lipY, FLOOR_Z_CENTER + 0.56, 0, 0.25 + i * 0.8, 0, 0.72, 0.80, 0.72),
        { color: rockColor, castShadow: false, receiveShadow: true }
      );
      batcher.add(
        'waterfall_rocks',
        composeMatrix(x1 + 0.06, lipY, FLOOR_Z_CENTER + 0.56, 0, Math.PI - 0.3 + i * 0.7, 0, 0.72, 0.80, 0.72),
        { color: rockColor, castShadow: false, receiveShadow: true }
      );
      batcher.add(
        'waterfall_rocks',
        composeMatrix(cx, 0.88, FLOOR_Z_CENTER - 0.74, 0, i * 1.1, 0, 0.98, 0.92, 0.88),
        { color: rockColor, castShadow: false, receiveShadow: true }
      );
      // Warm rounded river cobbles nestled low on the curved waterfall cheek skirts
      for (const side of [-1, 1] as const) {
        const edgeX = side < 0 ? x0 - 0.12 : x1 + 0.12;
        for (let ci = 0; ci < 2; ci++) {
          const cy = ci === 0 ? -0.45 : -1.22;
          const cz = FLOOR_Z_CENTER + 0.62 - ci * 0.06;
          const cs = 0.15 + ci * 0.06;
          cobbleItems.push({
            m: composeMatrix(edgeX, cy, cz, 0.08, i * 1.3 + ci * 0.9, side * 0.18, cs * 1.25, cs * 0.82, cs * 0.92),
            c: blendCobbleTint(cobblePalette[(i + ci + (side > 0 ? 1 : 0)) % cobblePalette.length], edgeX),
          });
        }
      }
    }
  }

  const valleyRiver = createValleyRiverMesh(
    worldW3d + 36.0,
    isObsidianBiome ? 5.8 : 22.0,
    gapCentersX,
    {
      kind: resolveLevelFluidKind(level),
      ...phaseProfile.theme.fluidVisuals,
    }
  );
  if (isObsidianBiome) {
    valleyRiver.position.set(worldW3d * 0.5, -0.52, -2.7);
  } else {
    valleyRiver.position.set(worldW3d * 0.5, -2.22, -11.5);
  }
  waterGroup.add(valleyRiver);
  waterMeshes.push(valleyRiver);
  disposables.push(valleyRiver.geometry, valleyRiver.material);

  // ---- 3. Sculpted Organic Elevated Terraces, Weathered Pillars & Tapered Highland Spires --
  const platformExclusions: PropExclusionInterval[][] = [];
  const allPlatforms = level?.platforms || [];
  const isFlankClear = (edgeX: number, dirSign: -1 | 1, selfIdx: number): boolean => {
    for (let j = 0; j < allPlatforms.length; j++) {
      if (j === selfIdx || !allPlatforms[j]) continue;
      const ox0 = wx(Number(allPlatforms[j].x ?? 0));
      const ox1 = ox0 + Math.max(1, Math.round(Number(allPlatforms[j].tile_width ?? 1)));
      if (dirSign < 0 && ox1 <= edgeX + 0.05 && edgeX - ox1 < 0.65) return false;
      if (dirSign > 0 && ox0 >= edgeX - 0.05 && ox0 - edgeX < 0.65) return false;
    }
    for (const lad of level?.ladders || []) {
      const lx = wx(Number(lad.x ?? 0) + LADDER_W * 0.5);
      if (dirSign < 0 && lx <= edgeX + 0.15 && edgeX - lx < 0.72) return false;
      if (dirSign > 0 && lx >= edgeX - 0.15 && lx - edgeX < 0.72) return false;
    }
    for (const g of gapIntervals) {
      const gx0 = wx(g.a);
      const gx1 = wx(g.b);
      if (dirSign < 0 && gx1 <= edgeX + 0.1 && edgeX - gx1 < 0.52) return false;
      if (dirSign > 0 && gx0 >= edgeX - 0.1 && gx0 - edgeX < 0.52) return false;
    }
    for (const bp of [
      ...(level?.bouncepads_small || []),
      ...(level?.bouncepads_medium || []),
      ...(level?.bouncepads_high || []),
    ]) {
      const bx = wx(Number(bp.x ?? 0) + 24);
      if (Math.abs(bx - edgeX) < 0.75) return false;
    }
    for (const sr of level?.spike_rows || []) {
      const sx0 = wx(Number(sr.x ?? 0));
      const sx1 = sx0 + Math.max(1, Number(sr.tile_count ?? 1));
      if (edgeX >= sx0 - 0.45 && edgeX <= sx1 + 0.45) return false;
    }
    return true;
  };

  for (let i = 0; i < allPlatforms.length; i++) {
    const p = allPlatforms[i];
    if (!p) {
      platformExclusions.push([]);
      continue;
    }
    const px = Number(p.x ?? 0);
    const th = Math.max(1, Math.round(Number(p.tile_height ?? 2)));
    const tw = Math.max(1, Math.round(Number(p.tile_width ?? 1)));
    const isTerrace = isTerracePlatform(p);
    const platZCenter = isTerrace ? PLATFORM_Z_CENTER : PILLAR_RENDER_Z_CENTER;
    const platScaleZ = isTerrace ? PLATFORM_SCALE_Z : PILLAR_RENDER_SCALE_Z;
    const pEx = computePlatformPropExclusions(level, i);
    // Reserve space for curated twin-mushroom landmarks on wide even-indexed terraces so random flora never stack
    if (isTerrace && i % 2 === 0 && tw >= 2) {
      const x0 = wx(px);
      const x1 = x0 + tw;
      const mPx = clamp(x0 + tw * 0.72, x0 + 0.34, x1 - 0.44);
      const blocked = pEx.some((ex) => mPx + 0.26 >= ex.x0 && mPx - 0.16 <= ex.x1);
      if (!blocked) {
        pEx.push({ x0: mPx - 0.24, x1: mPx + 0.36 });
      }
    }
    platformExclusions.push(pEx);
    const platX0 = wx(px);
    const platX1 = wx(px + tw * TILE_SIZE);
    const platMidX = (platX0 + platX1) * 0.5;
    const platTopY = wy(platformTopY(th));
    const platSeed = 900 + i * 53;
    const clearLeft = isTerrace && isFlankClear(platX0, -1, i);
    const clearRight = isTerrace && isFlankClear(platX1, 1, i);
    const cliffKind: SculptCliffKind = !isTerrace ? 'pillar' : th >= 3 ? 'spire' : 'terrace';
    const platBiome = resolveBiomeIdxAtX(phaseProfile, platMidX, worldW3d);
    let terraceHasCreepingRoot = false;

    if (isSkywayBiome && p.material === 'cloud') {
      const deckGeo = buildSkyCloudDeckGeo(platX0, platX1, platTopY, platZCenter, isTerrace, floorTopY - 1.55);
      if (!sharedCloudDeckMat) {
        sharedCloudDeckMat = createBackdropClayMaterial({
          mode: 'mountain',
          color: '#FFFFFF',
          map: textures.cloudTurfAlbedo || null,
          normalMap: textures.cloudTurfNormal || null,
          normalScale: 0.36,
          wrap: 0.72,
          shadowTint: '#8EBFE6',
          rimColor: '#FFFDF4',
          bottomBounceColor: '#9CD2F6',
          envFill: 0.44,
        });
        disposables.push(sharedCloudDeckMat);
      }
      cloudDeckGeos.push(deckGeo);
      continue;
    }

    terrainAccum.addTurf(
      platMidX,
      buildSculptedTurfCapGeo({
        x0: platX0,
        x1: platX1,
        topY: platTopY,
        zCenter: platZCenter,
        scaleZ: platScaleZ,
        overhangX: isTerrace ? 0.050 : 0.036,
        cornerR: isTerrace ? (th >= 3 ? 0.22 : 0.26) : 0.16,
        dropScale: isTerrace ? 1.02 : 0.84,
        stepFront: 0.14,
        stepBack: 0.26,
        isMound: isTerrace && tw >= 2 && th === 1,
        seed: platSeed,
        phaseProfile,
        worldW3d,
        capStyle:
          isWhimsyBiome || p.material === 'starlight'
            ? 'whimsy_cap'
            : isGlacierBiome || p.material === 'snow' || p.material === 'ice'
              ? 'snow_cap'
              : isObsidianBiome || p.material === 'brick'
                ? 'castle_capstone'
                : isMagmaBiome || p.material === 'lava_crust'
                  ? 'basalt_slab'
                  : phaseProfile.biomeId === 'canopy_glade' || p.material === 'leaf'
                    ? 'leaf_scallop'
                    : 'turf',
      }),
      { castShadow: true, receiveShadow: true }
    );

    terrainAccum.addCliff(
      platMidX,
      cliffKind === 'spire' || (cliffKind === 'pillar' && platBiome === 0 && phaseProfile?.phaseCode === '1-3')
        ? 2
        : platBiome,
      buildSculptedCliffGeo({
        x0: platX0,
        x1: platX1,
        surfTopY: platTopY,
        botY: floorTopY - 0.12,
        floorTopY,
        zCenter: platZCenter,
        scaleZ: platScaleZ,
        cornerR: isTerrace ? (th >= 3 ? 0.22 : 0.26) : 0.16,
        kind: cliffKind,
        clearLeft,
        clearRight,
        stepFront: 0.16,
        stepBack: 0.26,
        seed: platSeed,
        phaseProfile,
        worldW3d,
      }),
      { castShadow: true, receiveShadow: true }
    );

    enqueueSurfaceProps(batcher, {
      x0: platX0,
      x1: platX1,
      topY: platTopY,
      zCenter: platZCenter,
      scaleZ: platScaleZ,
      seed: platSeed,
      isFloor: false,
      hasWonderFlora,
      phaseProfile,
      worldW3d,
      excludeX: pEx,
      contactAoSpecs,
    });

    // Fluffy velvet micro-blade grass seated cleanly atop every solid elevated terrace & recessed pillar (skipped in Volcanic, Obsidian Keep & Frostbite Glacier!)
    if (!isMagmaBiome && !isObsidianBiome && !isGlacierBiome && !isWhimsyBiome) {
      fluffyGrassSpans.push({
        x0: platX0 + 0.01,
        x1: platX1 - 0.01,
        topY: platTopY,
        zCenter: platZCenter,
        scaleZ: platScaleZ,
        valleyBlend: 0,
        turfTint: sampleActColorAtX(phaseProfile, 'turf', platMidX, worldW3d),
      });
    }

    // Grounding base seam Contact-AO decal where every flared terrace/monolith meets the meadow floor!
    contactAoSpecs.push({
      x: platMidX,
      y: sampleGrassCapWorldTopY(floorTopY, platZCenter, FLOOR_Z_CENTER, FLOOR_SCALE_Z) + 0.012,
      z: platZCenter,
      rx: tw * 0.5 + (clearLeft || clearRight ? 0.26 : 0.18),
      rz: 0.92 * platScaleZ,
      strength: 0.44,
      isPill: true,
    });
    if (!isTerrace) {
      const frontStripZ = PILLAR_VISUAL_FRONT_Z + 0.12;
      contactAoSpecs.push({
        x: platMidX,
        y: sampleGrassCapWorldTopY(floorTopY, frontStripZ, FLOOR_Z_CENTER, FLOOR_SCALE_Z) + 0.012,
        z: frontStripZ,
        rx: tw * 0.5 + 0.16,
        rz: 0.24,
        strength: 0.28,
        isPill: true,
      });
    }

    // Platform Cross-Section Details (pebbles, flared skirt cobbles, roots, cedar cribbing, rock buttresses, crystal seams)
    const platCliffTop = platTopY - 0.05;
    if (isTerrace) {
      // Skirt cobblestones & mossy shoulder boulders cradling elevated terraces cleanly into the floor (skipped in Obsidian Keep masonry!)
      if (!isObsidianBiome && tw >= 2) {
        const toeCols = Math.max(2, tw + 1);
        for (let ti = 0; ti < toeCols; ti++) {
          const tx = lerp(platX0 + 0.24, platX1 - 0.24, ti / Math.max(1, toeCols - 1));
          const tz = platFrontBaseZ + 0.04;
          const ts = 0.12 + hashUnit(platSeed, ti, 11) * 0.08;
          const cCol = blendCobbleTint(cobblePalette[Math.floor(hashUnit(platSeed, ti, 13) * cobblePalette.length)], tx);
          cobbleItems.push({
            m: composeMatrix(tx, floorTopY + 0.04, tz, 0.06, hashUnit(platSeed, ti, 17) * Math.PI, 0, ts * 1.4, ts * 0.78, ts),
            c: cCol,
          });
        }
        const knollButtressTint = sampleActColorAtX(phaseProfile, 'brick', platMidX, worldW3d);
        if (clearLeft) {
          buttressItems.push({
            m: composeMatrix(platX0 + 0.04, floorTopY - 0.03, platFrontBaseZ - 0.16, 0, 0.28, 0, 0.64, 0.62, 0.68),
            c: knollButtressTint,
          });
        }
        if (clearRight) {
          buttressItems.push({
            m: composeMatrix(platX1 - 0.04, floorTopY - 0.03, platFrontBaseZ - 0.16, 0, -0.32, 0, 0.64, 0.58, 0.68),
            c: knollButtressTint,
          });
        }
        // Branching tree roots descending beneath front overhanging terrace turf lip (toned down + creeping roots in Canopy Glade, skipped in Volcanic/Skyway/Obsidian!)
        const isCanopyPlat = phaseProfile.biomeId === 'canopy_glade' || p.material === 'leaf';
        const rootCount = (isMagmaBiome || isSkywayBiome || isObsidianBiome || isGlacierBiome || isWhimsyBiome) ? 0 : isCanopyPlat ? (tw >= 3 ? 2 : 1) : tw >= 3 ? 2 : 1;
        for (let ri = 0; ri < rootCount; ri++) {
          const rawRx = rootCount === 1 ? platMidX - 0.18 : lerp(platX0 + 0.55, platX1 - 0.55, ri / Math.max(1, rootCount - 1));
          const rx = isCanopyPlat
            ? clamp(rawRx + (hashUnit(platSeed, ri, 17) - 0.5) * 0.24, platX0 + 0.55, platX1 - 0.55)
            : rawRx;
          const ry = isCanopyPlat ? platTopY - 0.10 - hashUnit(platSeed, ri, 18) * 0.10 : platTopY - 0.14;
          const rz = platFrontBaseZ + evalCliffBellyOffset(rx, ry, platCliffTop, platSeed, cliffKind) + 0.044;
          const rs = isCanopyPlat
            ? 0.65 + hashUnit(platSeed, ri, 19) * 0.41
            : (platBiome === 3 ? 1.18 : 1.02) + hashUnit(platSeed, ri, 19) * 0.22;
          const entry = {
            m: composeMatrix(
              rx,
              ry,
              rz,
              0.04,
              isCanopyPlat ? (hashUnit(platSeed, ri, 23) - 0.5) * 0.60 : (ri % 2 === 0 ? 0.14 : -0.14) + (hashUnit(platSeed, ri, 23) - 0.5) * 0.20,
              isCanopyPlat ? (hashUnit(platSeed, ri, 25) - 0.5) * 0.34 : ri % 2 === 0 ? 0.06 : -0.06,
              rs,
              rs,
              rs
            ),
            c: new THREE.Color(platBiome === 3 && !isCanopyPlat ? '#B4BFE0' : '#FFFFFF'),
          };
          if (isCanopyPlat && hashUnit(platSeed, ri, 29) >= 0.45) canopyGnarledRootItems.push(entry);
          else rootItems.push(entry);
        }
        // Diagonal creeping moss-wrapped root hugging tall/wide canopy terraces (strictly clear of ladders & 1-tile mounds!)
        if (isCanopyPlat && models.canopy_creeping_root && tw >= 2 && th >= 2) {
          const rx = platMidX + (hashUnit(platSeed, 0, 441) - 0.5) * 0.22;
          const nearLadder = (level.ladders || []).some((l) => Math.abs(wx(Number(l.x)) - rx) < 0.72);
          if (!nearLadder) {
            const ry = lerp(floorTopY + 0.28, platTopY - 0.44, 0.48);
            const rz = platFrontBaseZ + evalCliffBellyOffset(rx, ry, platCliffTop, platSeed, cliffKind) + 0.020;
            const cs = Math.min(0.88, 0.54 + tw * 0.09);
            batcher.add(
              'canopy_creeping_root',
              composeMatrix(rx, ry, rz, 0.04, (hashUnit(platSeed, 0, 443) - 0.5) * 0.16, (hashUnit(platSeed, 0, 445) - 0.5) * 0.16, cs, cs, cs),
              { castShadow: false, receiveShadow: true },
            );
            terraceHasCreepingRoot = true;
          }
        }
      }

      // Embedded pebbles on terrace wall face (tucked deeply & spaced clear of twilight crystal pockets; skipped on Obsidian Keep brick masonry)
      if (!isObsidianBiome) {
        const pPepCount = Math.max(1, Math.min(2, tw));
        for (let pi = 0; pi < pPepCount; pi++) {
          const pxW = lerp(platX0 + 0.34, platX1 - 0.34, (pi + 0.68) / pPepCount);
          const pyW = lerp(floorTopY + 0.16, platTopY - 0.32, 0.25 + hashUnit(platSeed, pi, 31) * 0.40);
          const pzW = platFrontBaseZ + evalCliffBellyOffset(pxW, pyW, platCliffTop, platSeed, cliffKind) - 0.015;
          const ps = 0.072 + hashUnit(platSeed, pi, 37) * 0.045;
          const cCol = blendCobbleTint(cobblePalette[Math.floor(hashUnit(platSeed, pi, 41) * cobblePalette.length)], pxW);
          cobbleItems.push({
            m: composeMatrix(pxW, pyW, pzW, 0.10, hashUnit(platSeed, pi, 43) * Math.PI, 0, ps * 1.25, ps * 0.84, ps * 0.62),
            c: cCol,
          });
        }
      }

      // Phase 1-2 / Act 2 cedar retaining timber cribbing along Saw Terrace embankments (clear of ladders & top saws!)
      if (!isObsidianBiome && tw >= 3 && th === 2 && (platBiome === 1 || phaseProfile?.phaseCode === '1-2')) {
        const usableX0 = platX0 + 0.42;
        const usableX1 = platX1 - 0.42;
        const cribW = Math.max(0.85, (usableX1 - usableX0) * 0.92);
        const cx = (usableX0 + usableX1) * 0.5;
        const cy = floorTopY + 0.64;
        const cz = platFrontBaseZ + evalCliffBellyOffset(cx, cy, platCliffTop, platSeed, cliffKind) + 0.018;
        cribItems.push({
          m: composeMatrix(cx, cy, cz, 0, 0, 0, cribW, 1.0, 1.0),
          c: sampleActColorAtX(phaseProfile, 'brick', cx, worldW3d),
        });
      }

      // Phase 1-4 / Act 4 recessed twilight crystal pocket inside tall canyon terrace rock face
      if (!isObsidianBiome && platBiome === 3 && th >= 2) {
        const kx = lerp(platX0 + 0.42, platX1 - 0.42, 0.26);
        const ky = lerp(floorTopY + 0.28, platTopY - 0.36, 0.46);
        const kz = platFrontBaseZ + evalCliffBellyOffset(kx, ky, platCliffTop, platSeed, cliffKind) - 0.002;
        crystalItems.push({
          m: composeMatrix(kx, ky, kz, 0.06, 0.18, -0.14, 0.80, 0.80, 0.80),
          c: new THREE.Color('#FFFFFF'),
        });
      }
    }

    // Discrete 3D sculpted leaf-scale rim petals & tucked moss-stone ledges for ALL Canopy platforms (including 1x1 stairs, th===1 mounds & recessed bark pillars!)
    if (isGlacierBiome && isTerrace) {
      if (models.glacier_icicle) {
        const icSlots = Math.max(1, Math.min(3, tw));
        for (let ii = 0; ii < icSlots; ii++) {
          const ix = lerp(platX0 + 0.28, platX1 - 0.28, (ii + 0.5) / icSlots);
          const sc = 0.66 + hashUnit(platSeed, ii, 631) * 0.28;
          batcher.add(
            'glacier_icicle',
            composeMatrix(ix, platTopY - 0.18, platFrontBaseZ + 0.08, 0, (ii % 2) * 0.4, 0, sc, sc, sc),
            { castShadow: false, receiveShadow: false },
          );
        }
      }
      if (models.glacier_crystal && tw >= 2 && th >= 2) {
        const kx = platX1 - 0.34;
        const kz = platZCenter - 0.34;
        const blockedBySaw = (level?.circular_saws || []).some((saw) => {
          if (!saw) return false;
          if (Math.abs(wy(Number(saw.y ?? 140)) - platTopY) > 0.85) return false;
          const sx0 = wx(Math.min(Number(saw.patrol_x0 ?? saw.x ?? 0), Number(saw.patrol_x1 ?? saw.x ?? 0)));
          const sx1 = wx(Math.max(Number(saw.patrol_x0 ?? saw.x ?? 0), Number(saw.patrol_x1 ?? saw.x ?? 0)));
          return kx >= sx0 - 0.55 && kx <= sx1 + 0.55;
        });
        const blockedByEx = pEx.some((iv) => kx + 0.25 >= iv.x0 && kx - 0.25 <= iv.x1);
        const goalStar = level?.last_star;
        const blockedByGoal = goalStar
          ? Math.abs(kx - wx(Number(goalStar.x ?? 0))) < 1.85 &&
            Math.abs(platTopY - wy(Number(goalStar.y ?? 0))) < 1.85
          : false;
        if (!blockedBySaw && !blockedByEx && !blockedByGoal) {
          batcher.add(
            'glacier_crystal',
            composeMatrix(kx, platTopY - 0.02, kz, 0, -0.45, 0, 0.72, 0.72, 0.72),
            { castShadow: false, receiveShadow: true },
          );
        }
      }
    }
    if (isWhimsyBiome && isTerrace && models.whimsy_rim_star) {
      const starSlots = Math.max(1, tw);
      for (let si = 0; si < starSlots; si++) {
        const sx = lerp(platX0 + 0.32, platX1 - 0.32, (si + 0.5) / starSlots);
        batcher.add(
          'whimsy_rim_star',
          composeMatrix(sx, platTopY - 0.18, platFrontBaseZ + 0.145, 0, 0, (si % 2 === 0 ? 1 : -1) * 0.08, 0.80, 0.80, 0.80),
          { castShadow: false, receiveShadow: false },
        );
      }
      if (models.whimsy_crystal_cluster && tw >= 2 && th >= 2) {
        const cx = platX0 + 0.42;
        if (!floorPropExclusions.some((iv) => cx + 0.25 >= iv.x0 && cx - 0.25 <= iv.x1)) {
          batcher.add(
            'whimsy_crystal_cluster',
            composeMatrix(cx, floorTopY - 0.02, platFrontBaseZ + 0.18, 0, 0.35, 0, 0.72, 0.72, 0.72),
            { castShadow: false, receiveShadow: true },
          );
        }
      }
    }
    if (phaseProfile.biomeId === 'canopy_glade' || p.material === 'leaf') {
      const platOwnFrontZ = isTerrace ? platFrontBaseZ : platZCenter + (GRASS_CAP_HALF_Z - 0.045) * platScaleZ;
      const platCapOuterZ = platZCenter + GRASS_CAP_HALF_Z * platScaleZ;
      const upperZBase = platCapOuterZ + (isTerrace ? 0.058 : 0.048);
      const lowerZBase = platCapOuterZ + (isTerrace ? 0.038 : 0.028);
      let lx = platX0 + 0.10;
      let li = 0;
      const maxLx = platX1 - 0.08;
      while (lx <= maxLx) {
        const stepVar = 0.17 + hashUnit(platSeed, li, 161) * 0.11;
        const sc = 0.68 + hashUnit(platSeed, li, 163) * 0.62;
        const waveY = Math.sin(lx * 2.1) * 0.016;
        const upTintIdx = Math.floor(hashUnit(platSeed, li, 175) * canopyLeafUpperTints.length);
        canopyRimLeafItems.push({
          m: composeMatrix(
            lx,
            platTopY - 0.042 + waveY + (hashUnit(platSeed, li, 165) - 0.5) * 0.026,
            upperZBase + (hashUnit(platSeed, li, 167) - 0.5) * 0.018,
            -0.28 + hashUnit(platSeed, li, 169) * 0.24,
            (hashUnit(platSeed, li, 171) - 0.5) * 1.18,
            (hashUnit(platSeed, li, 173) - 0.5) * 1.02,
            sc,
            sc * (0.86 + hashUnit(platSeed, li, 174) * 0.28),
            sc
          ),
          c: canopyLeafUpperTints[upTintIdx],
        });
        const lxLow = lx + stepVar * (0.40 + hashUnit(platSeed, li, 177) * 0.22);
        if (lxLow <= maxLx) {
          const scLow = 0.68 + hashUnit(platSeed, li, 179) * 0.58;
          const waveYLow = Math.sin(lxLow * 2.1 + 0.8) * 0.016;
          const lowTintIdx = Math.floor(hashUnit(platSeed, li, 180) * canopyLeafLowerTints.length);
          canopyRimLeafItems.push({
            m: composeMatrix(
              lxLow,
              platTopY - 0.126 + waveYLow + (hashUnit(platSeed, li, 181) - 0.5) * 0.028,
              lowerZBase + (hashUnit(platSeed, li, 183) - 0.5) * 0.018,
              -0.26 + hashUnit(platSeed, li, 185) * 0.22,
              (hashUnit(platSeed, li, 187) - 0.5) * 1.18,
              (hashUnit(platSeed, li, 189) - 0.5) * 1.02,
              scLow,
              scLow * (0.86 + hashUnit(platSeed, li, 190) * 0.28),
              scLow
            ),
            c: canopyLeafLowerTints[lowTintIdx],
          });
        }
        lx += stepVar;
        li++;
      }
      // Wrap-around angled corner petals on both front corners of every leaf platform
      for (const side of [-1, 1]) {
        const cx = side < 0 ? platX0 + 0.04 : platX1 - 0.04;
        canopyRimLeafItems.push(
          {
            m: composeMatrix(cx, platTopY - 0.042, platCapOuterZ + 0.024, -0.14, side * 0.68, side * 0.10, 0.96, 0.96, 0.96),
            c: canopyLeafUpperTints[side < 0 ? 0 : 1],
          },
          {
            m: composeMatrix(cx, platTopY - 0.126, platCapOuterZ - 0.004, -0.10, side * 0.96, side * 0.12, 0.92, 0.92, 0.92),
            c: canopyLeafLowerTints[side < 0 ? 2 : 0],
          }
        );
      }
      if (isTerrace && ((tw >= 2 && th >= 2) || tw >= 3) && !(terraceHasCreepingRoot && tw === 2)) {
        const mCount = tw >= 3 ? 2 : 1;
        for (let mi = 0; mi < mCount; mi++) {
          const baseMx = mCount === 1 ? platMidX + (hashUnit(platSeed, mi, 191) - 0.5) * 0.35 : lerp(platX0 + 0.55, platX1 - 0.55, mi);
          const mx = terraceHasCreepingRoot && tw >= 3
            ? baseMx + (mi === 0 ? -0.18 : 0.18)
            : baseMx;
          const yFrac = terraceHasCreepingRoot && tw >= 3
            ? 0.72 + (hashUnit(platSeed, mi, 193) - 0.5) * 0.10
            : 0.45 + (hashUnit(platSeed, mi, 193) - 0.5) * 0.22;
          const my = lerp(floorTopY + 0.20, platTopY - 0.30, yFrac);
          const mz = platOwnFrontZ + evalCliffBellyOffset(mx, my, platCliffTop, platSeed, cliffKind) + 0.035;
          const ms = 0.78 + hashUnit(platSeed, mi, 195) * 0.24;
          canopyMossLedgeItems.push({
            m: composeMatrix(mx, my, mz, 0.02, (hashUnit(platSeed, mi, 197) - 0.5) * 0.16, (hashUnit(platSeed, mi, 199) - 0.5) * 0.24, ms * 1.12, ms * 0.90, ms * 0.82),
            c: canopyMossTints[Math.floor(hashUnit(platSeed, mi, 201) * canopyMossTints.length)],
          });
        }
      }
    }

    // Weathered stone rock buttresses cradling tall 3-tile spires & highland rock pillars (skipped in Obsidian Keep brick masonry!)
    if (!isObsidianBiome && (th >= 3 || (!isTerrace && (platBiome === 2 || phaseProfile?.phaseCode === '1-3')))) {
      const bz = isTerrace ? platFrontBaseZ - 0.14 : PILLAR_RENDER_Z_CENTER + 0.22;
      const bScale = th >= 3 ? 0.96 : 0.72;
      const bTint = sampleActColorAtX(phaseProfile, 'brick', platMidX, worldW3d);
      if (clearLeft || !isTerrace) {
        buttressItems.push({
          m: composeMatrix(platX0 + (isTerrace ? 0.06 : 0.14), floorTopY - 0.04, bz, 0, 0.32, 0, bScale, bScale * 1.12, bScale * 0.85),
          c: bTint,
        });
      }
      if (clearRight || !isTerrace) {
        buttressItems.push({
          m: composeMatrix(platX1 - (isTerrace ? 0.06 : 0.14), floorTopY - 0.04, bz, 0, -0.35, 0, bScale, bScale * 1.04, bScale * 0.85),
          c: bTint,
        });
      }
    }
  }

  // Sculpted stone-and-rock cliff shoulder corbels seamlessly embracing spire-mounted axe_trap hubs (Concept 2!)
  if (Array.isArray(level?.axe_traps)) {
    const tallSpires: Array<{ cx: number; topY: number }> = [];
    for (const p of allPlatforms) {
      if (!p) continue;
      const th = Math.max(1, Math.round(Number(p.tile_height ?? 1)));
      if (th < 3) continue;
      const sx0 = wx(Number(p.x ?? 0));
      const sx1 = sx0 + Math.max(1, Math.round(Number(p.tile_width ?? 1)));
      tallSpires.push({ cx: (sx0 + sx1) * 0.5, topY: wy(platformTopY(th)) });
    }
    for (let ti = 0; ti < level.axe_traps.length; ti++) {
      const trap = level.axe_traps[ti];
      if (!trap) continue;
      const ax = wx(Number(trap.pillar_x ?? 0) + 24);
      const ay = wy(Number(trap.y ?? 108) + 4);
      const nearestSpire = tallSpires.find((sp) => Math.abs(sp.cx - ax) <= 2.4 && sp.topY >= ay - 0.8);
      if (!nearestSpire) continue;
      terrainAccum.addCliff(
        nearestSpire.cx,
        2,
        buildSculptedSpireCorbelGeo({
          ax,
          ay,
          spCx: nearestSpire.cx,
          spTopY: nearestSpire.topY,
          seed: 1900 + ti * 41,
          phaseProfile,
          worldW3d,
        }),
        { castShadow: true, receiveShadow: true }
      );
    }
  }

  // Grounding Contact-AO decals under bouncepads, Whimsy Buds, and Checkpoints (100% physics-aligned!)
  for (const bp of [
    ...(level?.bouncepads_small || []),
    ...(level?.bouncepads_medium || []),
    ...(level?.bouncepads_high || []),
  ]) {
    const cx = wx(Number(bp.x ?? 0) + 24);
    contactAoSpecs.push({
      x: cx,
      y: sampleGrassCapWorldTopY(floorTopY, FRONT_LANE_Z, FLOOR_Z_CENTER, FLOOR_SCALE_Z) + 0.012,
      z: FRONT_LANE_Z,
      rx: 0.44,
      rz: 0.36,
      strength: 0.44,
      isPill: false,
    });
  }
  for (const bud of level?.wonder_buds || []) {
    const cx = wx(Number(bud.x ?? 0) + 11);
    contactAoSpecs.push({
      x: cx,
      y: sampleGrassCapWorldTopY(floorTopY, FRONT_LANE_Z, FLOOR_Z_CENTER, FLOOR_SCALE_Z) + 0.012,
      z: FRONT_LANE_Z,
      rx: 0.30,
      rz: 0.25,
      strength: 0.38,
      isPill: false,
    });
  }
  for (const cp of level?.checkpoints || []) {
    const cpX = wx(Number(cp.x ?? 0));
    const cpYPx = Number(cp.y ?? FLOOR_Y);
    const cpTopY = wy(cpYPx);
    const onFloor = cpYPx >= FLOOR_Y - 12;
    const zCtr = onFloor ? FLOOR_Z_CENTER : PLATFORM_Z_CENTER;
    const zSc = onFloor ? FLOOR_SCALE_Z : PLATFORM_SCALE_Z;
    contactAoSpecs.push({
      x: cpX,
      y: sampleGrassCapWorldTopY(cpTopY, 0.30, zCtr, zSc) + 0.012,
      z: 0.30,
      rx: 0.36,
      rz: 0.30,
      strength: 0.40,
      isPill: false,
    });
  }

  // Pass pre-curated exclusions (excluding only the reserved mushroom self-slot) to curated hero props
  enqueueCuratedHeroProps(
    batcher,
    level,
    models,
    (level?.platforms || []).map((_, i) => computePlatformPropExclusions(level, i)),
    contactAoSpecs,
    storyFloorSpans,
    phaseProfile,
    worldW3d
  );

  // ---- 4. Instanced 3D Satin-Chrome Cylindrical Rails ------------------------
  const railsGroup = new THREE.Group();
  railsGroup.name = 'SteelRails';
  worldGroup.add(railsGroup);
  const railsData = buildSteelRailsInstanced(railsGroup, level?.rails, textures, disposables, level?.platforms || []);
  if (Array.isArray(level?.tracks) && level.tracks.length > 0) {
    const tracksGroup = new THREE.Group();
    tracksGroup.name = 'TrackRails3D';
    worldGroup.add(tracksGroup);
    buildTrackRails3D(tracksGroup, level.tracks, disposables);
  }

  // ---- 5. Sculpted & Instanced 3D Climbables --------------------------------
  const climbGroup = new THREE.Group();
  climbGroup.name = 'Climbables';
  worldGroup.add(climbGroup);
  buildClimbables(climbGroup, level || {}, models, textures, swayingVines, disposables);

  // ---- 6. Panoramic Mountains, Mist, Sun Shafts, Striped Hills, Arches & Clouds -----
  const backdropGroup = new THREE.Group();
  backdropGroup.name = 'DioramaBackdrop';
  worldGroup.add(backdropGroup);
  enqueuePanoramicBackdrop(
    backdropGroup,
    worldW3d,
    models,
    batcher,
    clouds,
    mistMaterials,
    disposables,
    gapCentersX,
    cloudTimeUniform,
    phaseProfile,
    terrainAccum,
    whimsyOrreryAnchors
  );

  if (cloudDeckGeos.length > 0 && sharedCloudDeckMat) {
    const mergedCloud =
      cloudDeckGeos.length === 1 ? cloudDeckGeos[0] : mergeGeometries(cloudDeckGeos, false);
    if (mergedCloud) {
      const deckInst = new THREE.InstancedMesh(mergedCloud, sharedCloudDeckMat, 1);
      deckInst.name = 'CloudDecks_Merged';
      deckInst.setMatrixAt(0, new THREE.Matrix4());
      deckInst.setColorAt(0, _whiteColor);
      deckInst.instanceMatrix.needsUpdate = true;
      if (deckInst.instanceColor) deckInst.instanceColor.needsUpdate = true;
      deckInst.computeBoundingSphere();
      deckInst.castShadow = true;
      deckInst.receiveShadow = true;
      worldGroup.add(deckInst);
      disposables.push(mergedCloud, deckInst);
      if (cloudDeckGeos.length > 1) {
        for (const g of cloudDeckGeos) g.dispose();
      }
    } else {
      for (let ci = 0; ci < cloudDeckGeos.length; ci++) {
        const g = cloudDeckGeos[ci];
        const deckInst = new THREE.InstancedMesh(g, sharedCloudDeckMat, 1);
        deckInst.name = `CloudDeck_${ci}`;
        deckInst.setMatrixAt(0, new THREE.Matrix4());
        deckInst.setColorAt(0, _whiteColor);
        deckInst.instanceMatrix.needsUpdate = true;
        if (deckInst.instanceColor) deckInst.instanceColor.needsUpdate = true;
        deckInst.computeBoundingSphere();
        deckInst.castShadow = true;
        deckInst.receiveShadow = true;
        worldGroup.add(deckInst);
        disposables.push(g, deckInst);
      }
    }
  }

  // Emit continuous hand-sculpted organic terrain + instanced cross-section craft details!
  const sculptedGroup = new THREE.Group();
  sculptedGroup.name = 'SculptedOrganicTerrain';
  worldGroup.add(sculptedGroup);
  terrainAccum.emit(
    sculptedGroup,
    textures,
    waterGapUniforms,
    floorBrickBaseY,
    disposables,
    'SculptedTerrain',
    phaseProfile.theme
  );

  if (cobbleItems.length > 0) {
    const cobbleMat = new THREE.MeshLambertMaterial({
      color: new THREE.Color('#E8DDD0'),
      map: getSharedWhiteClayMap(),
      normalMap: textures.clayNormal || textures.terracottaNormal || getSharedFlatNormalMap(),
      normalScale: new THREE.Vector2(0.18, 0.18),
      vertexColors: true,
      side: THREE.FrontSide,
    });
    applyStylizedClayShading(cobbleMat, {
      mode: 'standard',
      wrap: 0.34,
      shadowTint: '#56BFE8',
      shadowTintStrength: 0.16,
      rimColor: '#FFF5C2',
      coolRimColor: '#90DCFF',
      rimStrength: 0.16,
      rimPower: 3.0,
      bottomBounceColor: '#72CF4A',
      bottomBounceStrength: 0.04,
      envFill: 0.46,
      specStrength: 0.045,
      specSharpness: 0.32,
      bevelSpec: 0.28,
    });
    addChunkedInstances(sculptedGroup, 'Inst_CliffCobblestones', buildSculptedCobbleGeo(), cobbleMat, cobbleItems, disposables);
  }

  if (rootItems.length > 0 || canopyGnarledRootItems.length > 0 || cribItems.length > 0) {
    const woodDetailMat = new THREE.MeshLambertMaterial({
      color: new THREE.Color(textures.carvedWoodAlbedo ? '#FFF6EA' : '#9E704A'),
      map: textures.carvedWoodAlbedo || getSharedWhiteClayMap(),
      normalMap: textures.carvedWoodNormal || textures.clayNormal || getSharedFlatNormalMap(),
      normalScale: new THREE.Vector2(textures.carvedWoodNormal ? 0.38 : 0.20, textures.carvedWoodNormal ? 0.38 : 0.20),
      vertexColors: true,
      side: THREE.FrontSide,
    });
    if (textures.carvedWoodRough) woodDetailMat.userData.clayRoughnessMap = textures.carvedWoodRough;
    applyStylizedClayShading(woodDetailMat, {
      mode: 'standard',
      wrap: 0.34,
      shadowTint: '#56BFE8',
      shadowTintStrength: 0.16,
      rimColor: '#FFF5C2',
      coolRimColor: '#90DCFF',
      rimStrength: 0.22,
      rimPower: 2.7,
      bottomBounceColor: '#72CF4A',
      bottomBounceStrength: 0.05,
      envFill: 0.46,
      specStrength: 0.055,
    });
    if (rootItems.length > 0) {
      addChunkedInstances(sculptedGroup, 'Inst_CliffRoots', buildCurledRootGeo(), woodDetailMat, rootItems, disposables);
    }
    if (canopyGnarledRootItems.length > 0) {
      addChunkedInstances(sculptedGroup, 'Inst_CanopyGnarledRoots', buildCanopyGnarledRootGeo(), woodDetailMat, canopyGnarledRootItems, disposables);
    }
    if (cribItems.length > 0) {
      addChunkedInstances(sculptedGroup, 'Inst_TimberCribbing', buildCedarCribbingGeo(), woodDetailMat, cribItems, disposables);
    }
  }

  if (canopyRimLeafItems.length > 0 || canopyMossLedgeItems.length > 0) {
    const canopyLeafDetailMat = new THREE.MeshLambertMaterial({
      color: new THREE.Color('#FFFFFF'),
      map: textures.canopyLeafAlbedo || textures.grassTurfAlbedo || getSharedWhiteClayMap(),
      normalMap: textures.canopyLeafNormal || textures.grassTurfNormal || getSharedFlatNormalMap(),
      normalScale: new THREE.Vector2(textures.canopyLeafNormal ? 0.55 : 0.24, textures.canopyLeafNormal ? 0.55 : 0.24),
      vertexColors: true,
      side: THREE.FrontSide,
    });
    if (textures.canopyLeafRough) canopyLeafDetailMat.userData.clayRoughnessMap = textures.canopyLeafRough;
    applyStylizedClayShading(canopyLeafDetailMat, {
      mode: 'standard',
      wrap: 0.36,
      shadowTint: '#367A44',
      shadowTintStrength: 0.16,
      rimColor: '#EFFF9E',
      coolRimColor: '#8AE476',
      rimStrength: 0.24,
      rimPower: 2.4,
      bottomBounceColor: '#66BE46',
      bottomBounceStrength: 0.09,
      envFill: 0.44,
      specStrength: 0.075,
      specSharpness: 0.34,
      bevelSpec: 0.24,
    });
    if (canopyRimLeafItems.length > 0) {
      addChunkedInstances(sculptedGroup, 'Inst_CanopyRimLeaves', buildCanopyRimLeafPetalGeo(), canopyLeafDetailMat, canopyRimLeafItems, disposables);
    }
    if (canopyMossLedgeItems.length > 0) {
      addChunkedInstances(sculptedGroup, 'Inst_CanopyMossLedges', buildCliffMossLedgeGeo(), canopyLeafDetailMat, canopyMossLedgeItems, disposables);
    }
  }

  if (buttressItems.length > 0) {
    const stoneMat = new THREE.MeshLambertMaterial({
      color: new THREE.Color(textures.mossyStoneAlbedo ? '#FFFDF6' : '#8A96A2'),
      map: textures.mossyStoneAlbedo || getSharedWhiteClayMap(),
      normalMap: textures.mossyStoneNormal || textures.clayNormal || getSharedFlatNormalMap(),
      normalScale: new THREE.Vector2(textures.mossyStoneNormal ? 0.42 : 0.22, textures.mossyStoneNormal ? 0.42 : 0.22),
      vertexColors: true,
      side: THREE.FrontSide,
    });
    if (textures.mossyStoneRough) stoneMat.userData.clayRoughnessMap = textures.mossyStoneRough;
    applyStylizedClayShading(stoneMat, {
      mode: 'standard',
      wrap: 0.34,
      shadowTint: '#56BFE8',
      shadowTintStrength: 0.16,
      rimColor: '#FFF5C2',
      coolRimColor: '#90DCFF',
      rimStrength: 0.24,
      rimPower: 2.7,
      bottomBounceColor: '#72CF4A',
      bottomBounceStrength: 0.05,
      envFill: 0.52,
      specStrength: 0.055,
      bevelSpec: 0.35,
    });
    addChunkedInstances(sculptedGroup, 'Inst_RockButtresses', buildRockButtressGeo(), stoneMat, buttressItems, disposables, {
      castShadow: true,
    });
  }

  if (crystalItems.length > 0) {
    const crystalMat = new THREE.MeshLambertMaterial({
      color: new THREE.Color('#FFFFFF'),
      emissive: new THREE.Color('#145078'),
      emissiveIntensity: 0.30,
      map: getSharedWhiteClayMap(),
      normalMap: getSharedFlatNormalMap(),
      normalScale: new THREE.Vector2(0, 0),
      vertexColors: true,
      side: THREE.FrontSide,
    });
    applyStylizedClayShading(crystalMat, {
      mode: 'standard',
      wrap: 0.34,
      shadowTint: '#3658A8',
      shadowTintStrength: 0.18,
      rimColor: '#9AF4FF',
      coolRimColor: '#58D8FA',
      rimStrength: 0.28,
      rimPower: 2.5,
      envFill: 0.48,
      specStrength: 0.22,
      specSharpness: 0.62,
    });
    addChunkedInstances(sculptedGroup, 'Inst_TwilightCrystals', buildTwilightCrystalClusterGeo(), crystalMat, crystalItems, disposables);
  }

  // World 4 Cloudspire Skyway static fluted limestone ruin pillars (added BEFORE batcher.build for instancing!)
  if (isSkywayBiome && models.sky_ruin_pillar) {
    const candidateXs = [2.2, 10.6, 16.4, 24.5, 32.8, 41.5, 50.2].filter((x) => x < worldW3d - 2.0);
    for (let ri = 0; ri < candidateXs.length; ri++) {
      const rx = candidateXs[ri];
      if (!isOnSolidTierASpan(rx, 0.7) || isExcludedTierA(rx, 0.65)) continue;
      const sc = 0.82 + hashUnit(4507, ri, 1) * 0.32;
      batcher.add(
        'sky_ruin_pillar',
        composeMatrix(rx, tierATopY + 0.005, -1.62, 0, (hashUnit(4507, ri, 2) - 0.5) * 0.4, 0, sc, sc * (ri % 2 === 0 ? 1.04 : 0.74), sc),
        { castShadow: false, receiveShadow: true },
      );
    }
  }

  // World 5 Obsidian Keep wall brazier sconces on colonnade piers + hero flanking portcullis sconces (added BEFORE batcher.build!)
  if (isObsidianBiome && models.wall_brazier_sconce) {
    let bayIdx = 0;
    for (let bx = -4.0; bx <= worldW3d + 10.0; bx += 8.0) {
      const px = bx - 4.0;
      const sy = 1.72;
      const sz = -5.38;
      const sc = 1.18;
      batcher.add(
        'wall_brazier_sconce',
        composeMatrix(px, sy, sz, 0, 0, 0, sc, sc, sc),
        { castShadow: false, receiveShadow: true },
      );
      obsidianTorchAnchors.push({ x: px, y: sy, z: sz, s: sc });
      if (bayIdx % 2 === 1) {
        obsidianBannerAnchors.push({ x: px + 1.78, y: 3.74, z: -7.42, s: 0.96 });
      }
      bayIdx++;
    }
    if (obsidianGoalPos) {
      for (const side of [-1, 1] as const) {
        const sx = obsidianGoalPos.x + side * 1.25;
        const sy = obsidianGoalPos.y + 0.96;
        const sz = -0.21;
        batcher.add(
          'wall_brazier_sconce',
          composeMatrix(sx, sy, sz, 0, 0, 0, 0.94, 0.94, 0.94),
          { castShadow: false, receiveShadow: true },
        );
        obsidianTorchAnchors.push({ x: sx, y: sy, z: sz, s: 0.94 });
        obsidianBannerAnchors.push({ x: obsidianGoalPos.x + side * 2.24, y: obsidianGoalPos.y + 2.66, z: -0.62, s: 0.86 });
      }
    }
  }

  // Commit ALL static terrain, flora, pines, mountains, and props into compact InstancedMeshes!
  const instancedGroup = new THREE.Group();
  instancedGroup.name = 'InstancedDioramaWorld';
  worldGroup.add(instancedGroup);
  batcher.build(instancedGroup, models, disposables);

  // Portrait-only subterranean gorge apron & soft mist (hidden on landscape desktop >= 1.0)
  const subterraneanGroup = new THREE.Group();
  subterraneanGroup.name = 'PortraitSubterraneanMasonry';
  const initAspect =
    typeof window !== 'undefined' && window.innerHeight > 0
      ? window.innerWidth / window.innerHeight
      : 16 / 9;
  subterraneanGroup.visible = initAspect < 1.0;
  worldGroup.add(subterraneanGroup);

  // ---- 6a. Nano Banana Velvet Shell-Grass, Ground Contact-AO, River-Cliff Masonry, Meadow Flora & Waterfall Plunge Foam --
  const grassShellMat = buildFluffyGrassShells(
    worldGroup,
    fluffyGrassSpans,
    level,
    textures.grassTurfAlbedo,
    windUniform,
    playerUniform,
    playerVelUniform,
    impulseUniform,
    waterGapUniforms,
    scene,
    disposables
  );
  const contactAoMat = buildGroundContactAO(worldGroup, contactAoSpecs, scene, disposables);
  buildWetRiverStoneFoundation(
    subterraneanGroup,
    disposables,
    phaseProfile,
    worldW3d,
    mistMaterials
  );
  const floraCardsMat = isMagmaBiome || isObsidianBiome || isGlacierBiome || isWhimsyBiome
    ? null
    : buildMeadowFloraCards(
        worldGroup,
        textures.meadowFloraAtlas,
        level,
        floorSpans,
        floorTopY,
        floorPropExclusions,
        platformExclusions,
        windUniform,
        playerUniform,
        playerVelUniform,
        impulseUniform,
        scene,
        disposables,
        phaseProfile,
        worldW3d
      );
  const plungeFoamMat = isMagmaBiome || isSkywayBiome || isObsidianBiome || isGlacierBiome || isWhimsyBiome
    ? null
    : buildWaterfallPlungeFoam(
        worldGroup,
        textures.meadowFloraAtlas,
        waterGapAnchors,
        scene,
        mistMaterials,
        disposables
      );

  // ---- 6b. Foreground Soft-Focus Diorama Framing Silhouettes (clusters framing gaps + upper corner boughs, skipped in Volcanic, Skyway & Obsidian Keep!) --
  if (!isMagmaBiome && !isSkywayBiome && !isObsidianBiome && !isGlacierBiome && !isWhimsyBiome && (models.fg_fern_frond || models.fg_bough_drape)) {
    const fgGroup = new THREE.Group();
    fgGroup.name = 'ForegroundFraming';
    fgGroup.userData.isForegroundFraming = true;
    fgGroup.userData.excludeFromAO = true;
    const isCompactViewport = typeof window !== 'undefined' && window.innerWidth <= 640;
    fgGroup.visible = !isCompactViewport;
    const fgBatcher = new ModelInstanceBatcher(false);

    if (models.fg_fern_frond) {
      const snapOutsideGapCenter = (cx: number): number => {
        for (let gi = 0; gi < gapIntervals.length; gi++) {
          const g0 = wx(gapIntervals[gi].a);
          const g1 = wx(gapIntervals[gi].b);
          const mid = (g0 + g1) * 0.5;
          if (cx >= g0 - 0.15 && cx <= g1 + 0.15) {
            return cx <= mid ? g0 - 0.34 : g1 + 0.34;
          }
        }
        return cx;
      };
      let xF = -1.0;
      let idxF = 0;
      while (xF <= worldW3d + 2.4) {
        const anchorX = snapOutsideGapCenter(xF);
        const clusterSize = 2;
        const fernTint = actFoliageCol(anchorX);
        for (let k = 0; k < clusterSize; k++) {
          const subX = anchorX + (k - (clusterSize - 1) * 0.5) * 0.42 + (hashUnit(863, idxF * 5 + k, 2) - 0.5) * 0.12;
          const fy = -0.54 + hashUnit(863, idxF * 5 + k, 5) * 0.20;
          const fz = 3.18 + hashUnit(863, idxF * 5 + k, 3) * 0.40;
          const fs = 0.88 + hashUnit(863, idxF * 5 + k, 7) * 0.30;
          const yaw = (k % 2 === 0 ? 0.24 : -0.28) + (hashUnit(863, idxF * 5 + k, 11) - 0.5) * 0.20;
          const rz = (k - (clusterSize - 1) * 0.5) * 0.18;
          fgBatcher.add('fg_fern_frond', composeMatrix(subX, fy, fz, 0.10, yaw, rz, fs, fs, fs), {
            color: fernTint,
            castShadow: false,
            receiveShadow: false,
          });
        }
        xF += 7.4 + hashUnit(863, idxF, 13) * 3.0;
        idxF++;
      }
    }

    if (models.fg_bough_drape) {
      let xB = 1.6;
      let idxB = 0;
      while (xB <= worldW3d + 1.5) {
        const fy = 5.42 + hashUnit(881, idxB, 5) * 0.32;
        const fz = 2.72 + hashUnit(881, idxB, 3) * 0.42;
        const bs = 0.94 + hashUnit(881, idxB, 7) * 0.22;
        const flipYaw = idxB % 2 === 1 ? Math.PI : 0.0;
        const rz = (idxB % 2 === 0 ? -0.05 : 0.05) + (hashUnit(881, idxB, 11) - 0.5) * 0.06;
        fgBatcher.add('fg_bough_drape', composeMatrix(xB, fy, fz, 0.04, flipYaw, rz, bs, bs, bs), {
          color: actFoliageCol(xB),
          castShadow: false,
          receiveShadow: false,
        });
        xB += 14.5 + hashUnit(881, idxB, 13) * 4.0;
        idxB++;
      }
    }

    fgBatcher.build(fgGroup, models, disposables);
    fgGroup.traverse((c: any) => {
      c.userData = c.userData || {};
      c.userData.excludeFromAO = true;
    });
    worldGroup.add(fgGroup);
  }

  // ---- 7. Ambient Living Wildlife & Animated Diorama Setpieces --------------
  const setpieceGroup = new THREE.Group();
  setpieceGroup.name = 'LivingSetpieces';
  worldGroup.add(setpieceGroup);
  const setpieces = buildWildlifeAndSetpieces(
    setpieceGroup,
    worldW3d,
    gapIntervals,
    models,
    animations,
    disposables,
    phaseProfile
  );
  setpieces.grassShellMat = grassShellMat;
  setpieces.contactAoMat = contactAoMat;
  setpieces.floraCardsMat = floraCardsMat;
  setpieces.plungeFoamMat = plungeFoamMat;

  // Thermal updraft shimmering wind columns (or Skyway pearlescent wind-gust ribbons for ANY non-zero wind zone!)
  if (Array.isArray(level?.zones) && level.zones.length > 0) {
    for (let zi = 0; zi < level.zones.length; zi++) {
      const z = level.zones[zi];
      if (z?.kind !== 'wind') continue;
      const fx = Number(z.force_x ?? 0);
      const fy = Number(z.force_y ?? 0);
      if (fx === 0 && fy === 0) continue;
      const zw3 = wsize(Number(z.w ?? 32));
      const zh3 = wsize(Number(z.h ?? 64));
      const zcx = wx(Number(z.x ?? 0) + Number(z.w ?? 32) * 0.5);
      const zcy = wy(Number(z.y ?? 0) + Number(z.h ?? 64) * 0.5);
      if (isSkywayBiome || isWhimsyBiome) {
        const wr = buildSkyWindRibbonMesh(zw3, zh3, fx, fy);
        wr.mesh.name = isWhimsyBiome ? `WhimsyWindRibbon_${zi}` : `SkyWindRibbon_${zi}`;
        if (isWhimsyBiome) {
          (wr.mesh.material as THREE.MeshBasicMaterial).color.setHex(0xe8a8ff);
        }
        wr.mesh.position.set(zcx, zcy, FRONT_LANE_Z - 0.14);
        wr.mesh.userData.excludeFromAO = true;
        worldGroup.add(wr.mesh);
        disposables.push(wr.mesh.geometry, wr.mesh.material as THREE.Material, wr.texture);
        setpieces.windRibbons.push({ tex: wr.texture, scrollX: wr.scrollX, scrollY: wr.scrollY });
        continue;
      }
      if (fy >= 0) continue;
      const updraft = buildThermalUpdraftMesh(zw3, zh3);
      updraft.mesh.name = `ThermalUpdraft_${zi}`;
      updraft.mesh.position.set(zcx, zcy, FRONT_LANE_Z - 0.16);
      updraft.mesh.userData.excludeFromAO = true;
      worldGroup.add(updraft.mesh);
      disposables.push(updraft.mesh.geometry, updraft.mesh.material as THREE.Material);
      if (setpieces.thermalTextures.length === 0) {
        setpieces.thermalTextures.push(updraft.texture);
      }
    }
  }

  // World 4 Cloudspire Skyway animated scenic props: spinning rainbow pinwheels & floating lantern kites
  if (isSkywayBiome) {
    const goalCutoffX = wx((level?.last_star?.x ?? 99999) - 96);
    const pinwheelPlacements: Array<{ x: number; y: number; z: number; scale: number }> = [];
    const pinwheelAvoidXs: number[] = [];
    for (const item of [
      ...(level?.coins || []),
      ...(level?.wonder_coins || []),
      ...(level?.wonder_seed ? [level.wonder_seed] : []),
      ...(level?.star_yellows || []),
      ...(level?.ladders || []),
    ]) {
      if (item && Number.isFinite(Number(item.x))) {
        pinwheelAvoidXs.push(wx(Number(item.x) + 12));
      }
    }
    if (Array.isArray(level?.platforms)) {
      for (let i = 0; i < level.platforms.length && pinwheelPlacements.length < 3; i++) {
        const p = level.platforms[i];
        if (!p || !isTerracePlatform(p) || p.material === 'cloud') continue;
        const tw = Math.max(1, Math.round(Number(p.tile_width ?? 1)));
        if (tw < 2) continue;
        const th = Math.max(1, Math.round(Number(p.tile_height ?? 1)));
        const tx0 = wx(Number(p.x ?? 0));
        const midX = tx0 + tw * 0.5;
        if (midX >= goalCutoffX) continue;
        const candidates = [tx0 + 0.24, midX, tx0 + tw - 0.24];
        let bestX = candidates[0];
        let bestMinDist = -1;
        for (const candX of candidates) {
          let minDist = Infinity;
          for (const objX of pinwheelAvoidXs) {
            const d = Math.abs(candX - objX);
            if (d < minDist) minDist = d;
          }
          if (minDist > bestMinDist) {
            bestMinDist = minDist;
            bestX = candX;
          }
        }
        pinwheelPlacements.push({
          x: bestX,
          y: wy(platformTopY(th)) + 0.01,
          z: PLATFORM_Z_CENTER - 0.62,
          scale: 0.92,
        });
      }
    }
    if (pinwheelPlacements.length === 0) {
      const pinwheelSlots = [9.6, 26.8, 44.5].filter((x) => x < worldW3d - 2.5);
      for (const px of pinwheelSlots) {
        if (!isOnSolidTierASpan(px, 0.6)) continue;
        pinwheelPlacements.push({ x: px, y: tierATopY + 0.01, z: -1.32, scale: 0.95 });
      }
    }
    for (let pi = 0; pi < pinwheelPlacements.length; pi++) {
      const pl = pinwheelPlacements[pi];
      const pw = buildWindVanePinwheelProto();
      pw.group.position.set(pl.x, pl.y, pl.z);
      pw.group.scale.setScalar(pl.scale);
      pw.group.userData.excludeFromAO = false;
      setpieceGroup.add(pw.group);
      pw.group.traverse((o: any) => {
        if (o.isInstancedMesh) disposables.push(o);
        if (o.isMesh) disposables.push(o.geometry, o.material);
      });
      setpieces.pinwheels.push({ node: pw.group, rotor: pw.rotor, speed: 2.3 + pi * 0.42 });
    }
    if (models.sky_lantern_kite) {
      const lanternProtoMesh = models.sky_lantern_kite.children[0] as THREE.Mesh;
      const lanternSlots = 6;
      const lanternsInst = new THREE.InstancedMesh(
        lanternProtoMesh.geometry,
        lanternProtoMesh.material,
        lanternSlots,
      );
      lanternsInst.name = 'SkyLanternKites';
      lanternsInst.castShadow = false;
      lanternsInst.receiveShadow = false;
      lanternsInst.userData.excludeFromAO = true;
      const lanternItems: Array<{ x: number; baseY: number; z: number; scale: number; phase: number; amp: number }> = [];
      for (let li = 0; li < lanternSlots; li++) {
        const lx = 4.2 + li * (Math.max(12, worldW3d - 8) / Math.max(1, lanternSlots - 1)) + (hashUnit(4603, li, 1) - 0.5) * 1.4;
        const ly = 2.35 + hashUnit(4603, li, 2) * 1.25;
        const lz = -3.4 - hashUnit(4603, li, 3) * 2.8;
        const sc = 0.78 + hashUnit(4603, li, 4) * 0.34;
        _spMat.compose(_spPos.set(lx, ly, lz), _spQuat.identity(), _spScale.setScalar(sc));
        lanternsInst.setMatrixAt(li, _spMat);
        lanternItems.push({ x: lx, baseY: ly, z: lz, scale: sc, phase: li * 1.37, amp: 0.22 + hashUnit(4603, li, 5) * 0.14 });
      }
      lanternsInst.instanceMatrix.needsUpdate = true;
      lanternsInst.computeBoundingSphere();
      if (lanternsInst.boundingSphere) lanternsInst.boundingSphere.radius += 1.0;
      setpieceGroup.add(lanternsInst);
      setpieces.skyLanternBatch = { mesh: lanternsInst, items: lanternItems };
      disposables.push(lanternsInst, lanternProtoMesh.geometry, lanternProtoMesh.material as THREE.Material);
    }
  }

  // World 5 Obsidian Keep batched wall-brazier flames, halos & swaying crimson velvet banners (0 extra programs!)
  if (isObsidianBiome) {
    if (obsidianFlameProto && obsidianTorchAnchors.length > 0) {
      const haloProto = buildCastleTorchHaloProto();
      const flamesInst = new THREE.InstancedMesh(
        obsidianFlameProto.geometry,
        obsidianFlameProto.material,
        obsidianTorchAnchors.length,
      );
      flamesInst.name = 'CastleTorchFlames';
      flamesInst.castShadow = false;
      flamesInst.receiveShadow = false;
      flamesInst.userData.excludeFromAO = true;

      const halosInst = new THREE.InstancedMesh(
        haloProto.geometry,
        haloProto.material,
        obsidianTorchAnchors.length,
      );
      halosInst.name = 'CastleTorchHalos';
      halosInst.castShadow = false;
      halosInst.receiveShadow = false;
      halosInst.userData.excludeFromAO = true;
      halosInst.renderOrder = -1;

      const flameItems: Array<{ x: number; y: number; z: number; s: number; phase: number }> = [];
      for (let i = 0; i < obsidianTorchAnchors.length; i++) {
        const a = obsidianTorchAnchors[i];
        const fx = a.x;
        const fy = a.y + 0.42 * a.s;
        const fz = a.z + 0.28 * a.s;
        _spMat.compose(_spPos.set(fx, fy, fz), _spQuat.identity(), _spScale.setScalar(a.s));
        flamesInst.setMatrixAt(i, _spMat);
        flameItems.push({ x: fx, y: fy, z: fz, s: a.s, phase: i * 1.13 });

        _spMat.compose(
          _spPos.set(a.x, a.y + 0.62 * a.s, a.z + 0.14 * a.s),
          _spQuat.identity(),
          _spScale.setScalar(a.s),
        );
        halosInst.setMatrixAt(i, _spMat);
      }
      flamesInst.instanceMatrix.needsUpdate = true;
      flamesInst.computeBoundingSphere();
      if (flamesInst.boundingSphere) flamesInst.boundingSphere.radius += 1.5;

      halosInst.instanceMatrix.needsUpdate = true;
      halosInst.computeBoundingSphere();
      if (halosInst.boundingSphere) halosInst.boundingSphere.radius += 2.0;

      setpieceGroup.add(flamesInst, halosInst);
      setpieces.torchFlameBatch = { mesh: flamesInst, items: flameItems };
      disposables.push(
        flamesInst,
        halosInst,
        obsidianFlameProto.geometry,
        obsidianFlameProto.material,
        haloProto.geometry,
        haloProto.material,
      );
    }
    if (obsidianBannerProto && obsidianBannerAnchors.length > 0) {
      const bannersInst = new THREE.InstancedMesh(
        obsidianBannerProto.geometry,
        obsidianBannerProto.material,
        obsidianBannerAnchors.length,
      );
      bannersInst.name = 'CastleBanners';
      bannersInst.castShadow = false;
      bannersInst.receiveShadow = true;
      bannersInst.userData.excludeFromAO = true;

      const bannerItems: Array<{ x: number; y: number; z: number; s: number; phase: number }> = [];
      for (let i = 0; i < obsidianBannerAnchors.length; i++) {
        const b = obsidianBannerAnchors[i];
        _spMat.compose(_spPos.set(b.x, b.y, b.z), _spQuat.identity(), _spScale.setScalar(b.s));
        bannersInst.setMatrixAt(i, _spMat);
        bannersInst.setColorAt(i, _whiteColor);
        bannerItems.push({ x: b.x, y: b.y, z: b.z, s: b.s, phase: i * 0.91 });
      }
      bannersInst.instanceMatrix.needsUpdate = true;
      if (bannersInst.instanceColor) bannersInst.instanceColor.needsUpdate = true;
      bannersInst.computeBoundingSphere();
      if (bannersInst.boundingSphere) bannersInst.boundingSphere.radius += 1.5;

      setpieceGroup.add(bannersInst);
      setpieces.castleBannerBatch = { mesh: bannersInst, items: bannerItems };
      disposables.push(bannersInst, obsidianBannerProto.geometry, obsidianBannerProto.material);
    }
  }

  // World 7 Starlight Whimsy batched rotating brass armillary orrery rings (1 InstancedMesh -> 0 new WebGLPrograms!)
  if (isWhimsyBiome && whimsyOrreryProto && whimsyOrreryAnchors.length > 0) {
    const orreryInst = new THREE.InstancedMesh(
      whimsyOrreryProto.geometry,
      whimsyOrreryProto.material,
      whimsyOrreryAnchors.length,
    );
    orreryInst.name = 'WhimsyOrreries';
    orreryInst.castShadow = false;
    orreryInst.receiveShadow = false;
    orreryInst.userData.excludeFromAO = true;
    const orreryItems: Array<{ x: number; y: number; z: number; scale: number; speed: number }> = [];
    for (let oi = 0; oi < whimsyOrreryAnchors.length; oi++) {
      const a = whimsyOrreryAnchors[oi];
      _spMat.compose(_spPos.set(a.x, a.y, a.z), _spQuat.identity(), _spScale.setScalar(a.scale));
      orreryInst.setMatrixAt(oi, _spMat);
      orreryInst.setColorAt(oi, _whiteColor);
      orreryItems.push({ x: a.x, y: a.y, z: a.z, scale: a.scale, speed: 0.42 + (oi % 2) * 0.18 });
    }
    orreryInst.instanceMatrix.needsUpdate = true;
    if (orreryInst.instanceColor) orreryInst.instanceColor.needsUpdate = true;
    orreryInst.computeBoundingSphere();
    if (orreryInst.boundingSphere) orreryInst.boundingSphere.radius += 1.5;
    setpieceGroup.add(orreryInst);
    setpieces.orreryBatch = { mesh: orreryInst, items: orreryItems };
    disposables.push(orreryInst, whimsyOrreryProto.geometry, whimsyOrreryProto.material);
  }

  // Interactive GPU-bent 3D tapered grass blades on lush meadow & canopy worlds (shares 'clay-diorama-v1'!)
  const hasInteractiveGrass =
    phaseProfile.biomeId === 'sunpetal_meadow' ||
    phaseProfile.biomeId === 'canopy_glade';
  if (hasInteractiveGrass && floorSpans.length > 0) {
    // 3-triangle curved tapered grass blade (5 verts, root-to-tip color gradient) -> lush silhouette & <260k W2 budget
    const bladeGeo = new THREE.BufferGeometry();
    const bVerts = new Float32Array([
      -0.032, 0.00, 0.000,  0.032, 0.00, 0.000,
      -0.019, 0.17, 0.024,  0.019, 0.17, 0.024,
       0.000, 0.35, 0.068,
    ]);
    const bCols = new Float32Array([
      0.20, 0.42, 0.16,  0.20, 0.42, 0.16,
      0.44, 0.78, 0.28,  0.44, 0.78, 0.28,
      0.78, 0.98, 0.46,
    ]);
    bladeGeo.setAttribute('position', new THREE.BufferAttribute(bVerts, 3));
    bladeGeo.setAttribute('color', new THREE.BufferAttribute(bCols, 3));
    bladeGeo.setIndex([0, 1, 2, 1, 3, 2, 2, 3, 4]);
    bladeGeo.computeVertexNormals();

    const bladePlacements: Array<{ x: number; y: number; z: number; yaw: number; sx: number; sy: number; c: THREE.Color }> = [];
    const targetBlades = 960;
    const totalFloorLen = Math.max(1, floorSpans.reduce((acc, s) => acc + Math.max(0, wx(s.b) - wx(s.a)), 0));
    const whimsyPalette = [new THREE.Color('#80E8FF'), new THREE.Color('#C892FF'), new THREE.Color('#92FFC8')];
    for (let si = 0; si < floorSpans.length && bladePlacements.length < targetBlades; si++) {
      const sp = floorSpans[si];
      const spX0 = wx(sp.a);
      const spX1 = wx(sp.b);
      const sw = spX1 - spX0;
      if (sw < 0.6) continue;
      const count = Math.max(8, Math.min(200, Math.round((sw / totalFloorLen) * 760)));
      for (let bi = 0; bi < count && bladePlacements.length < targetBlades; bi++) {
        const bx = lerp(spX0 + 0.18, spX1 - 0.18, hashUnit(9101 + si, bi, 3));
        const bz = hashUnit(9101 + si, bi, 5) > 0.32
          ? FLOOR_Z_CENTER + (hashUnit(9101 + si, bi, 7) - 0.5) * 1.15
          : -1.10 - hashUnit(9101 + si, bi, 11) * 0.85;
        const by = bz < -0.95 ? tierATopY - 0.01 : floorTopY - 0.01;
        const sy = 0.68 + hashUnit(9101 + si, bi, 13) * 0.72;
        const sx = 0.85 + hashUnit(9101 + si, bi, 17) * 0.45;
        const yaw = hashUnit(9101 + si, bi, 19) * Math.PI * 2;
        const tint = isWhimsyBiome
          ? whimsyPalette[(si + bi) % whimsyPalette.length]
          : sampleActColorAtX(phaseProfile, 'turf', bx, worldW3d);
        bladePlacements.push({ x: bx, y: by, z: bz, yaw, sx, sy, c: tint });
      }
    }

    if (bladePlacements.length > 0) {
      const bladeMat = new THREE.MeshLambertMaterial({
        color: 0xffffff,
        vertexColors: true,
        side: THREE.DoubleSide,
      });
      applyStylizedClayShading(bladeMat, {
        mode: 'grass',
        charlieSheen: 0.65,
        charlieRoughness: 0.56,
        thicknessSss: 0.70,
        foliageSss: 0.52,
        specStrength: 0.04,
        wind: {
          timeUniform: windUniform,
          playerUniform,
          playerVelUniform,
          impulseUniform,
          height: 0.34,
          amp: 0.09,
          freq: 2.3,
          reactive: true,
        },
      });
      const grassInst = new THREE.InstancedMesh(bladeGeo, bladeMat, bladePlacements.length);
      grassInst.name = 'InteractiveGrassBlades';
      grassInst.castShadow = false;
      grassInst.receiveShadow = true;
      grassInst.userData.excludeFromAO = true;
      const gEuler = new THREE.Euler();
      for (let i = 0; i < bladePlacements.length; i++) {
        const bp = bladePlacements[i];
        gEuler.set(0.08 * Math.sin(i * 1.7), bp.yaw, 0.06 * Math.cos(i * 2.3));
        _spQuat.setFromEuler(gEuler);
        _spMat.compose(_spPos.set(bp.x, bp.y, bp.z), _spQuat, _spScale.set(bp.sx, bp.sy, 1.0));
        grassInst.setMatrixAt(i, _spMat);
        grassInst.setColorAt(i, bp.c);
      }
      grassInst.instanceMatrix.needsUpdate = true;
      if (grassInst.instanceColor) grassInst.instanceColor.needsUpdate = true;
      grassInst.computeBoundingSphere();
      worldGroup.add(grassInst);
      disposables.push(grassInst, bladeGeo, bladeMat);
    }
  }

  // Populate clustered DataTexture local lights (0 extra WebGLPrograms) + world interaction biome + SSR fluid config
  const finalFluidKind = resolveLevelFluidKind(level);
  if (isObsidianBiome) {
    for (let i = 0; i < obsidianTorchAnchors.length; i++) {
      const a = obsidianTorchAnchors[i];
      localLightAnchors.push({
        x: a.x,
        y: a.y + 0.56 * a.s,
        z: a.z + 0.34 * a.s,
        radius: 7.4,
        color: '#FF9436',
        intensity: 1.55,
        flickerAmp: 0.18,
        flickerFreq: 5.4,
        phase: i * 1.37,
        heroShadow: i < 4,
      });
    }
    for (let i = 0; i < gapCentersX.length; i++) {
      localLightAnchors.push({
        x: gapCentersX[i],
        y: WATER_SURFACE_Y + 0.52,
        z: FLOOR_Z_CENTER + 0.38,
        radius: 6.4,
        color: '#FF561E',
        intensity: 1.45,
        flickerAmp: 0.14,
        flickerFreq: 3.1,
        phase: i * 2.1,
      });
    }
  } else if (isMagmaBiome) {
    for (let i = 0; i < gapCentersX.length; i++) {
      localLightAnchors.push({
        x: gapCentersX[i],
        y: WATER_SURFACE_Y + 0.55,
        z: FLOOR_Z_CENTER + 0.12,
        radius: 6.2,
        color: '#FF5418',
        intensity: 1.05,
        flickerAmp: 0.14,
        flickerFreq: 3.4,
        phase: i * 1.9,
        heroShadow: i < 2,
      });
    }
    for (const z of level?.zones || []) {
      if (z?.kind === 'wind' && Number(z.force_y ?? 0) < 0) {
        localLightAnchors.push({
          x: wx(Number(z.x ?? 0) + Number(z.w ?? 32) * 0.5),
          y: wy(Number(z.y ?? 0) + Number(z.h ?? 64) * 0.5),
          z: FRONT_LANE_Z + 0.15,
          radius: 5.2,
          color: '#FF7C24',
          intensity: 0.72,
          flickerAmp: 0.12,
          flickerFreq: 4.5,
        });
      }
    }
  } else if (isWhimsyBiome) {
    for (let i = 0; i < whimsyOrreryAnchors.length; i++) {
      const a = whimsyOrreryAnchors[i];
      localLightAnchors.push({
        x: a.x,
        y: a.y,
        z: a.z + 0.4,
        radius: 6.4,
        color: '#FFD966',
        intensity: 0.90,
        flickerAmp: 0.08,
        flickerFreq: 2.0,
        heroShadow: i < 2,
      });
    }
    for (let i = 0; i < gapCentersX.length; i++) {
      const gx = gapCentersX[i];
      localLightAnchors.push({
        x: gx,
        y: WATER_SURFACE_Y + 0.45,
        z: FLOOR_Z_CENTER + 0.15,
        radius: 5.6,
        color: phaseProfile.fireGapXs.some((fx) => Math.abs(fx - gx) < 0.85) ? '#FF6AC8' : '#70C8FF',
        intensity: 0.82,
        flickerAmp: 0.10,
        flickerFreq: 2.8,
      });
    }
  } else if (isGlacierBiome) {
    for (let i = 0; i < gapCentersX.length; i++) {
      localLightAnchors.push({
        x: gapCentersX[i],
        y: WATER_SURFACE_Y + 0.42,
        z: FLOOR_Z_CENTER + 0.18,
        radius: 5.4,
        color: '#62E4FF',
        intensity: 0.56,
        flickerAmp: 0.06,
        flickerFreq: 1.6,
      });
    }
  } else {
    // Meadow / Canopy / Skyway gentle warm accents (protects daylight AgX balance)
    const accentCol = isCanopyBiomeGlobal ? '#FFEBA0' : '#FFD984';
    const accentInt = isCanopyBiomeGlobal ? 0.36 : 0.40;
    for (let i = 0; i < floorSpans.length; i += 2) {
      const sp = floorSpans[i];
      const cx = (wx(sp.a) + wx(sp.b)) * 0.5;
      localLightAnchors.push({ x: cx, y: floorTopY + 1.35, z: -0.2, radius: 6.2, color: accentCol, intensity: accentInt });
    }
    for (let i = 0; i < gapCentersX.length; i++) {
      if (phaseProfile.fireGapXs.some((fx) => Math.abs(fx - gapCentersX[i]) < 0.85)) {
        localLightAnchors.push({ x: gapCentersX[i], y: WATER_SURFACE_Y + 0.42, z: FLOOR_Z_CENTER + 0.14, radius: 4.8, color: '#FF6B28', intensity: 0.68, flickerAmp: 0.14, flickerFreq: 4.2 });
      }
    }
  }
  for (const cp of level?.checkpoints || []) {
    localLightAnchors.push({ x: wx(Number(cp.x ?? 0)), y: wy(Number(cp.y ?? FLOOR_Y)) + 0.85, z: FRONT_LANE_Z + 0.25, radius: 4.4, color: '#FFE082', intensity: isObsidianBiome || isWhimsyBiome ? 0.68 : 0.40 });
  }
  if (level?.wonder_flower) {
    localLightAnchors.push({ x: wx(Number(level.wonder_flower.x ?? 0) + 13), y: wy(Number(level.wonder_flower.y ?? FLOOR_Y)) + 0.4, z: FRONT_LANE_Z + 0.25, radius: 5.8, color: '#FF7CE0', intensity: isWhimsyBiome ? 0.92 : 0.58, flickerAmp: 0.08, flickerFreq: 3.0, heroShadow: true });
  }
  if (level?.wonder_seed) {
    localLightAnchors.push({ x: wx(Number(level.wonder_seed.x ?? 0) + 12), y: wy(Number(level.wonder_seed.y ?? FLOOR_Y)) + 0.35, z: FRONT_LANE_Z + 0.25, radius: 5.8, color: '#6EE8FF', intensity: isWhimsyBiome ? 0.90 : 0.58, flickerAmp: 0.08, flickerFreq: 2.6, heroShadow: true });
  }
  if (level?.last_star) {
    localLightAnchors.push({ x: wx(Number(level.last_star.x ?? 0) + 16), y: wy(Number(level.last_star.y ?? FLOOR_Y)) + 0.55, z: FRONT_LANE_Z + 0.25, radius: 6.8, color: isGlacierBiome ? '#B2F6FF' : '#FFE46C', intensity: isObsidianBiome || isWhimsyBiome ? 0.95 : 0.62, flickerAmp: 0.06, flickerFreq: 2.4, heroShadow: true });
  }
  sharedLocalLightManager.setLights(localLightAnchors, -2.0, worldW3d + 2.0);
  worldGroup.userData.localLightCount = sharedLocalLightManager.getActiveCount();
  sharedInteractionField.setBiome(phaseProfile.biomeId);
  if (scene) {
    scene.userData.ssrFluidConfig = {
      enabled: finalFluidKind === 'water' || finalFluidKind === 'ice_chasm',
      waterY: WATER_SURFACE_Y,
      riverY: isObsidianBiome ? -0.52 : -2.22,
      fluidKind: finalFluidKind,
    };
  }

  // Freeze static world matrices once at build time to eliminate per-frame matrixAutoUpdate traversal cost
  const dynamicNodes = new Set<THREE.Object3D>([worldGroup]);
  const markDynamicSubtree = (root: THREE.Object3D) => {
    root.traverse((o) => dynamicNodes.add(o));
    let cur = root.parent;
    while (cur && cur !== worldGroup) {
      dynamicNodes.add(cur);
      cur = cur.parent;
    }
  };
  for (let i = 0; i < swayingVines.length; i++) markDynamicSubtree(swayingVines[i]);
  for (let i = 0; i < setpieces.waterwheels.length; i++) markDynamicSubtree(setpieces.waterwheels[i].node);
  for (let i = 0; i < setpieces.lilypads.length; i++) markDynamicSubtree(setpieces.lilypads[i].node);
  for (let i = 0; i < setpieces.butterflies.length; i++) markDynamicSubtree(setpieces.butterflies[i]);
  for (let i = 0; i < setpieces.pinwheels.length; i++) markDynamicSubtree(setpieces.pinwheels[i].node);
  if (setpieces.skyLanternBatch) markDynamicSubtree(setpieces.skyLanternBatch.mesh);
  if (setpieces.orreryBatch) markDynamicSubtree(setpieces.orreryBatch.mesh);
  worldGroup.updateMatrixWorld(true);
  worldGroup.traverse((obj) => {
    if (!dynamicNodes.has(obj)) {
      obj.matrixAutoUpdate = false;
    }
  });

  const foliageHandles: WorldFoliageHandles = {
    windUniform,
    playerUniform,
    playerVelUniform,
    impulseUniform,
    prevWindTime: 0,
    swayingVines,
    mistMaterials,
  };
  const setpieceState = { prevT: null as number | null };

  const worldHandle: SandboxWorldHandle = {
    worldGroup,
    clouds,
    waterMeshes,
    waterGapAnchors: isMagmaBiome || isObsidianBiome || isGlacierBiome || isWhimsyBiome ? [] : waterGapAnchors,
    railsData,
    worldW3d,
    biome: phaseProfile.biome,
    foliageHandles,
    updateFoliage(t: number) {
      updateWorldFoliage(foliageHandles, t);
    },
    updateFoliagePlayer(x: number, y: number, z: number, speed = 0, vx?: number, vy?: number) {
      updateFoliagePlayer(foliageHandles, x, y, z, speed, vx, vy);
    },
    triggerFoliageImpulse(x3: number, y3: number, z3 = FRONT_LANE_Z, strength = 1.0) {
      triggerFoliageImpulse(foliageHandles, x3, y3, z3, strength);
    },
    updateSetpieces(t: number, focusX?: number | null, cullHalfWidth?: number) {
      const targetFocusX =
        typeof focusX === 'number' && Number.isFinite(focusX) ? focusX : playerUniform.value.x;
      sharedLocalLightManager.update(t, targetFocusX);
      stepSetpieces(setpieces, t, setpieceState, scene, targetFocusX, cullHalfWidth);
    },
    setViewportAspect(aspect: number) {
      subterraneanGroup.visible = Number.isFinite(aspect) ? aspect < 1.0 : false;
    },
    dispose() {
      for (const mixer of setpieces.butterflyMixers) {
        mixer.stopAllAction();
      }
      const disposedSkeletons = new Set<THREE.Skeleton>();
      worldGroup.traverse((obj: any) => {
        if (obj?.isSkinnedMesh && obj.skeleton && !disposedSkeletons.has(obj.skeleton)) {
          disposedSkeletons.add(obj.skeleton);
          obj.skeleton.dispose?.();
        }
      });
      if (worldGroup.parent) {
        worldGroup.parent.remove(worldGroup);
      }
      const seen = new Set<unknown>();
      const disposeObj = (obj: any) => {
        if (!obj || seen.has(obj)) return;
        seen.add(obj);
        if (typeof obj.dispose === 'function') {
          obj.dispose();
        }
      };
      for (const item of disposables) disposeObj(item);
      for (const [key, proto] of Object.entries(models)) {
        if (!proto) continue;
        const isVaultBacked = vaultModelKeys.has(key);
        proto.traverse((c: any) => {
          if (c.isMesh) {
            if (!isVaultBacked) disposeObj(c.geometry);
            if (Array.isArray(c.material)) c.material.forEach(disposeObj);
            else disposeObj(c.material);
          }
        });
      }
      // Release ref-counted AssetVault entries (never disposes resources still held by SandboxEntities!)
      for (const texKey of acquiredTexKeys) sharedAssetVault.releaseTexture(texKey);
      for (const gltfUrl of acquiredGltfUrls) sharedAssetVault.releaseGltf(gltfUrl);
      if (isMagmaBiome) disposeMagmaBasaltCaches();
      if (isSkywayBiome) disposeCloudspireSkywayCaches();
      if (isObsidianBiome) disposeObsidianKeepCaches();
      if (isGlacierBiome) disposeFrostbiteGlacierCaches();
      if (isWhimsyBiome) disposeStarlightWhimsyCaches();
      sharedInteractionField.reset();
      clouds.length = 0;
      waterMeshes.length = 0;
      swayingVines.length = 0;
      mistMaterials.length = 0;
    },
  };

  return worldHandle;
}
