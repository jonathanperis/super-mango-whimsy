import * as THREE from 'three';
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';
import { assetUrl } from '../../core/assetBase';
import { sharedAssetVault } from '../../core/assetVault';
import { FLOOR_GAP_W, worldWidthPx } from '../../level/coordinates';
import { CREATORS_PLAYGROUND } from '../../level/creatorsPlayground';
import {
  getBiomeTheme,
  resolveLevelBiomeId,
  resolveLevelFluidKind,
  type BiomeThemeSpec,
  type FluidKind,
} from '../../themes/registry';
import { createContactShadowTexture } from '../player';
import { createStarGlintTexture } from '../particles';
import { type HeroPropsAtlasPair } from '../../render/worldBuilder';

import {
  applyRiderParentOffsets,
  initTracksRuntime,
  resetTracksRuntime,
  stepTracksRuntime,
} from './tracks';
import {
  createBraidedRopeTexture,
  enableShadowsAndSkinSafety,
  bindMixer,
  buildRailsData,
  spawnBridges,
  impulseBridge,
  syncBridgePassThrough,
  syncFloatPassThrough,
  shatterBridgeAt,
  resetBridgesInPlace,
  updateBridges,
  spawnFloatPlatforms,
  resetFloatPlatformsInPlace,
  updateFloatPlatforms,
  interpolatePlatforms,
  spawnBouncepads,
  triggerBouncepad,
  updateBouncepads,
  spawnCheckpoints,
  updateCheckpoints,
  checkCheckpoints,
} from './platforms';
import {
  collectStarRects,
  isCoinAvailable,
  spawnCoins,
  syncCoinInstances,
  spawnHealthStars,
  spawnLastStar,
  updateCollectiblesVisuals,
  checkCollectibleCollisions,
} from './collectibles';
import {
  spawnWonderCoins,
  spawnWonderBuds,
  spawnWonderFlower,
  spawnWonderSeed,
  spawnWhimsyLightRibbons,
  syncWhimsyLightRibbonsVisibility,
  spawnSecretStashes,
  updateWonderEntities,
  updateSecretStashes,
  checkWonderCollisions,
  resetWonderInPlace,
  handleGroundPoundShockwave,
} from './wonder';
import {
  spawnSpiders,
  updateSpiders,
  spawnJumpingSpiders,
  updateJumpingSpiders,
  spawnBirds,
  updateBirds,
  spawnFish,
  updateFish,
  resetEnemiesInPlace,
  testEnemyCollisions,
  interpolateEnemies,
} from './enemies';
import {
  spawnSpikeRows,
  spawnSpikePlatforms,
  spawnSpikeBlocks,
  updateSpikeBlocks,
  spawnAxeTraps,
  updateAxeTraps,
  spawnCircularSaws,
  updateCircularSaws,
  spawnFlames,
  updateFlames,
  resetHazardsInPlace,
  testHazardDamage,
  interpolateHazards,
} from './hazards';
import {
  spawnTriggers,
  resetTriggersInPlace,
  updateTriggers,
  checkTriggerCollisions,
} from './triggers';
import {
  stageConceptShowcase,
  stageStartShot,
  stageScreen2Shot,
  setupAnimStripActors,
  stageBridgeActionShot,
} from './staging';

const NO_SHADOW_ASSETS = new Set([
  'coin',
  'star',
  'last_star',
  'wonder_coin',
  'wonder_flower',
  'wonder_seed',
  'wonder_bud',
  'bouncepad',
  'spider',
  'jumping_spider',
  'bird',
  'faster_bird',
  'fish',
  'faster_fish',
]);

// Non-skinned bob/spin collectibles driven procedurally in zero-alloc TS (cuts 11 idle AnimationMixers!)
const PROCEDURAL_NO_MIXER_ASSETS = new Set([
  'star',
  'last_star',
  'wonder_coin',
  'wonder_bud',
  'wonder_flower',
  'wonder_seed',
]);

// Rigged props whose mixer only needs stepping during active triggers (sleeps when idle!)
const SLEEPING_MIXER_ASSETS = new Set(['bouncepad']);

export const DEFAULT_ENTITY_CULL_HALF_WIDTH = 14.0;

/**
 * Modular dynamic 3D entity runtime for Super Mango Whimsy stages:
 * bridges, float platforms, bouncepads, interactive checkpoints, coins, stars,
 * stompable enemies with telegraphs, hazards, and deterministic QA staging.
 */
export class SandboxEntities {
  scene: THREE.Scene;
  physics: any;
  particles: any;
  audio: any;
  callbacks: Record<string, any>;
  group: THREE.Group;
  _assets: Record<string, any>;
  _acquiredGltfUrls: Set<string>;
  _loadedClips: Record<string, string[]>;
  _ropeTex: THREE.CanvasTexture;
  _glintTex: THREE.CanvasTexture;
  _floatTopMaps: Record<string, THREE.Texture>;
  _heroPropsAtlas: HeroPropsAtlasPair;
  _heroPropsAtlasKeys: string[];
  _magmaBasaltCapTex: { albedo: THREE.Texture | null; normal: THREE.Texture | null };
  _magmaBasaltCapKeys: string[];
  _canopyLeafNormalTex: THREE.Texture | null;
  _canopyLeafNormalKey: string | null;
  _cloudTurfNormalTex: THREE.Texture | null;
  _cloudTurfNormalKey: string | null;
  _castleCapNormalTex: THREE.Texture | null;
  _castleCapNormalKey: string | null;
  _glacierSnowNormalTex: THREE.Texture | null;
  _glacierSnowNormalKey: string | null;
  _whimsyCapNormalTex: THREE.Texture | null;
  _whimsyCapNormalKey: string | null;
  _texLoaderRef: THREE.TextureLoader | null;
  _biomeTheme: BiomeThemeSpec;
  _fluidKind: FluidKind;
  _shadowTex: THREE.CanvasTexture;
  _shadowGeo: THREE.CircleGeometry;
  _shadowMat: THREE.MeshBasicMaterial;
  _shadowInst: THREE.InstancedMesh | null;
  _shadowCount: number;
  _levelCache: any;
  _worldW: number;
  _visualDragOriginals = new Map<
    string,
    {
      entry: { node: THREE.Object3D; basePos?: THREE.Vector3; halo?: THREE.Object3D; isCoin?: boolean };
      pos: THREE.Vector3;
      basePos?: THREE.Vector3;
      haloPos?: THREE.Vector3;
    }
  >();
  _coinDragActive = false;
  _coinScore: number;
  _floorGaps: number[];
  _rails: any[];
  _bridges: any[];
  _floatPlatforms: any[];
  _bouncepads: any[];
  _checkpoints: any[];
  _activeCheckpoint: any;
  _coins: any[];
  _coinInstancedMeshes: Array<{ mesh: THREE.InstancedMesh; localMat: THREE.Matrix4; disposeGeoMat?: boolean }>;
  _healthStars: any[];
  _lastStar: any;
  _wonderCoins: any[];
  _wonderBuds: any[];
  _wonderFlower: any;
  _wonderSeed: any;
  _whimsyRibbons: {
    mesh: THREE.Mesh;
    geo: THREE.BufferGeometry;
    mat: THREE.ShaderMaterial;
    opacity: number;
    centerX3: number;
    halfSpanX3: number;
  } | null;
  _secretStashes: any[];
  _secretStashInst: { mesh: THREE.InstancedMesh; geo: THREE.BufferGeometry; mat: THREE.Material } | null;
  _fishHaloGeo: THREE.BufferGeometry | null;
  _fishHaloMat: THREE.MeshBasicMaterial | null;
  _levelDisposables: Array<{ dispose?: () => void }>;
  _enemyClayMatCache: Map<string, THREE.Material>;
  _jspiderCrestGeo: THREE.BufferGeometry | null;
  _jspiderCrestMat: THREE.Material | null;
  _jspiderGlintGeo: THREE.BufferGeometry | null;
  _jspiderGlintMat: THREE.Material | null;
  _birdWispGeo: THREE.BufferGeometry | null;
  _birdWispMat: THREE.Material | null;
  _fishFinGlowGeo: THREE.BufferGeometry | null;
  _fishFinGlowMat: THREE.Material | null;
  _fasterFishFinGlowMat: THREE.Material | null;
  _wcAuraGeo: THREE.BufferGeometry | null;
  _wcAuraMat: THREE.Material | null;
  _budCrownPetalGeo: THREE.BufferGeometry | null;
  _budPollenPadGeo: THREE.BufferGeometry | null;
  _flameCoronaTex: THREE.Texture | null;
  _wonderActive: boolean;
  _wonderSeedCollected: boolean;
  _keys: any[];
  _pSwitches: any[];
  _sensors: any[];
  _wires: any[];
  _signalOverrides: Map<string, boolean>;
  _activeChannels: Set<number>;
  _tracks: any[];
  _trackMap: Map<string, any>;
  _trackElapsed: Map<string, number>;
  _trackActivated: Map<string, boolean>;
  _parentDeltas: Map<string, { dx: number; dy: number }>;
  _keysCollected: number;
  _pSwitchTimer: number;
  _pSwitchDuration: number;
  _pSwitchWarnTick: number;
  _goalLockToastCd: number;
  _spiders: any[];
  _jumpingSpiders: any[];
  _birds: any[];
  _fasterBirds: any[];
  _fish: any[];
  _fasterFish: any[];
  _fishUsedGaps: Set<number>;
  _spikeRows: any[];
  _spikePlatforms: any[];
  _spikeBlocks: any[];
  _axeTraps: any[];
  _circularSaws: any[];
  _flames: any[];
  _mixers: THREE.AnimationMixer[];
  _mixerEntries: Array<{ mixer: THREE.AnimationMixer; node: THREE.Object3D }>;
  _cullingEnabled: boolean;
  _time: number;
  _rngState: number;
  _coinStreak: number;
  _coinStreakTimer: number;
  _stompCombo: number;
  _camFocusX: number;
  _cullHalfWidth: number;

  constructor(scene: THREE.Scene, { physics = null, particles = null, audio = null, callbacks = {} }: any = {}) {
    this.scene = scene;
    this.physics = physics;
    this.particles = particles;
    this.audio = audio;
    this.callbacks = callbacks;

    this.group = new THREE.Group();
    this.group.name = 'SandboxEntitiesGroup';
    scene.add(this.group);

    this._assets = {};
    this._acquiredGltfUrls = new Set();
    this._loadedClips = {};
    this._ropeTex = createBraidedRopeTexture();
    this._glintTex =
      typeof document !== 'undefined'
        ? createStarGlintTexture()
        : (new THREE.DataTexture(new Uint8Array([255, 250, 214, 255]), 1, 1) as unknown as THREE.CanvasTexture);
    this._floatTopMaps = {};
    this._heroPropsAtlas = { albedo: null, normal: null };
    this._heroPropsAtlasKeys = [];
    this._magmaBasaltCapTex = { albedo: null, normal: null };
    this._magmaBasaltCapKeys = [];
    this._canopyLeafNormalTex = null;
    this._canopyLeafNormalKey = null;
    this._cloudTurfNormalTex = null;
    this._cloudTurfNormalKey = null;
    this._castleCapNormalTex = null;
    this._castleCapNormalKey = null;
    this._glacierSnowNormalTex = null;
    this._glacierSnowNormalKey = null;
    this._whimsyCapNormalTex = null;
    this._whimsyCapNormalKey = null;
    this._texLoaderRef = null;
    this._biomeTheme = getBiomeTheme('sunpetal_meadow');
    this._fluidKind = 'water';

    this._shadowTex = createContactShadowTexture();
    this._shadowGeo = new THREE.CircleGeometry(0.40, 24);
    this._shadowGeo.rotateX(-Math.PI / 2);
    this._shadowMat = new THREE.MeshBasicMaterial({
      map: this._shadowTex,
      transparent: true,
      opacity: 0.72,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -1,
    });

    this._levelCache = null;
    this._worldW = 1600;
    this._coinScore = 100;
    this._floorGaps = [];
    this._rails = [];
    this._sensors = [];
    this._wires = [];
    this._signalOverrides = new Map();
    this._activeChannels = new Set();
    this._tracks = [];
    this._trackMap = new Map();
    this._trackElapsed = new Map();
    this._trackActivated = new Map();
    this._parentDeltas = new Map();

    this._bridges = [];
    this._floatPlatforms = [];
    this._bouncepads = [];
    this._checkpoints = [];
    this._activeCheckpoint = null;
    this._coins = [];
    this._coinInstancedMeshes = [];
    this._healthStars = [];
    this._lastStar = null;
    if (this._secretStashInst) {
      this._secretStashInst.geo.dispose();
      this._secretStashInst.mat.dispose();
      this._secretStashInst.mesh.dispose();
      this._secretStashInst = null;
    }
    if (this._shadowInst) {
      this._shadowInst.dispose();
      this._shadowInst = null;
    }
    this._shadowCount = 0;
    this._secretStashes = [];
    this._wonderCoins = [];
    this._wonderBuds = [];
    this._wonderFlower = null;
    this._wonderSeed = null;
    this._whimsyRibbons = null;
    this._secretStashes = [];
    this._secretStashInst = null;
    this._fishHaloGeo = null;
    this._fishHaloMat = null;
    this._levelDisposables = [];
    this._enemyClayMatCache = new Map();
    this._jspiderCrestGeo = null;
    this._jspiderCrestMat = null;
    this._jspiderGlintGeo = null;
    this._jspiderGlintMat = null;
    this._birdWispGeo = null;
    this._birdWispMat = null;
    this._fishFinGlowGeo = null;
    this._fishFinGlowMat = null;
    this._wcAuraGeo = null;
    this._wcAuraMat = null;
    this._budCrownPetalGeo = null;
    this._budPollenPadGeo = null;
    this._flameCoronaTex = null;
    this._wonderActive = false;
    this._wonderSeedCollected = false;

    this._spiders = [];
    this._jumpingSpiders = [];
    this._birds = [];
    this._fasterBirds = [];
    this._fish = [];
    this._fasterFish = [];
    this._fishUsedGaps = new Set<number>();

    this._spikeRows = [];
    this._spikePlatforms = [];
    this._spikeBlocks = [];
    this._axeTraps = [];
    this._circularSaws = [];
    this._flames = [];

    this._mixers = [];
    this._mixerEntries = [];
    this._cullingEnabled = true;
    this._time = 0;
    this._rngState = 9001337;
    this._coinStreak = 0;
    this._coinStreakTimer = 0;
    this._stompCombo = 0;
    this._camFocusX = 4.35;
    this._cullHalfWidth = DEFAULT_ENTITY_CULL_HALF_WIDTH;
  }

  setCullHalfWidth(halfWidth: number) {
    if (typeof halfWidth === 'number' && Number.isFinite(halfWidth)) {
      this._cullHalfWidth = Math.max(DEFAULT_ENTITY_CULL_HALF_WIDTH, Math.min(40.0, halfWidth));
    }
  }

  getCullHalfWidth(): number {
    return this._cullHalfWidth;
  }

  _audioPan(x3) {
    return Math.max(-0.88, Math.min(0.88, (x3 - this._camFocusX) / 5.2));
  }

  _isNearCamera(x3, maxDist = 6.8) {
    return Math.abs(x3 - this._camFocusX) <= maxDist;
  }

  _isNearVisual(x3: number, minDist = 12.0): boolean {
    return Math.abs(x3 - this._camFocusX) <= Math.max(minDist, this._cullHalfWidth);
  }

  _rand() {
    this._rngState = (this._rngState * 1664525 + 1013904223) >>> 0;
    return this._rngState / 4294967296;
  }

  _randRange(min, max) {
    return min + (max - min) * this._rand();
  }

  _findGap(cx) {
    for (let i = 0; i < this._floorGaps.length; i++) {
      const gx = this._floorGaps[i];
      if (cx >= gx && cx < gx + FLOOR_GAP_W) return i;
    }
    return -1;
  }

  getFloatPlatforms() {
    return this._floatPlatforms;
  }

  getBridges() {
    return this._bridges;
  }

  getBouncepads() {
    return this._bouncepads;
  }

  getSpikePlatforms() {
    return this._spikePlatforms;
  }

  getCheckpoints() {
    return this._checkpoints;
  }

  getActiveCheckpointSpawn() {
    return this._activeCheckpoint;
  }

  resetStompCombo() {
    this._stompCombo = 0;
  }

  getTotalCoins() {
    return this._coins.length;
  }

  getCollectedCoinsCount() {
    let n = 0;
    for (let i = 0; i < this._coins.length; i++) {
      if (!this._coins[i].active) n++;
    }
    return n;
  }

  getTotalWonderCoins() {
    return this._wonderCoins.length;
  }

  getCollectedWonderCoinsCount() {
    let n = 0;
    for (let i = 0; i < this._wonderCoins.length; i++) {
      if (!this._wonderCoins[i].active) n++;
    }
    return n;
  }

  isWonderActive() {
    return this._wonderActive;
  }

  hasWonderSeed() {
    return this._wonderSeedCollected;
  }

  getTotalKeys(): number {
    return this._keys?.length ?? 0;
  }

  getKeysCollected(): number {
    return this._keysCollected ?? 0;
  }

  isPSwitchActive(): boolean {
    return (this._pSwitchTimer ?? 0) > 0;
  }

  getPSwitchRemainingSec(): number {
    return this._pSwitchTimer ?? 0;
  }

  getPSwitchDurationSec(): number {
    return this._pSwitchDuration ?? 8;
  }

  /** Return active enemy & hazard hurtboxes in 2D logical pixels (debug overlay only). */
  getDebugHurtboxes(): Array<{ x: number; y: number; w: number; h: number; label: string }> {
    const out: Array<{ x: number; y: number; w: number; h: number; label: string }> = [];
    for (const s of this._spiders || []) {
      if (s.alive) out.push({ x: s.x, y: (s.groundY ?? 252) - 24, w: 28, h: 24, label: 'spider' });
    }
    for (const s of this._jumpingSpiders || []) {
      if (s.alive) out.push({ x: s.x, y: (s.groundY ?? 252) - 24 + (s.y ?? 0), w: 28, h: 24, label: 'hopper' });
    }
    for (const b of this._birds || []) {
      if (b.alive) out.push({ x: b.x, y: b.y ?? 100, w: 30, h: 24, label: 'bird' });
    }
    for (const b of this._fasterBirds || []) {
      if (b.alive) out.push({ x: b.x, y: b.y ?? 100, w: 30, h: 24, label: 'hawk' });
    }
    for (const f of this._fish || []) {
      if (f.alive) out.push({ x: f.x, y: f.y ?? 220, w: 24, h: 22, label: 'fish' });
    }
    for (const f of this._fasterFish || []) {
      if (f.alive) out.push({ x: f.x, y: f.y ?? 220, w: 24, h: 22, label: 'jetfish' });
    }
    for (const s of this._circularSaws || []) {
      if (s.active) out.push({ x: s.x + 4, y: s.y + 4, w: (s.w ?? 32) - 8, h: (s.h ?? 32) - 8, label: 'saw' });
    }
    for (const sb of this._spikeBlocks || []) {
      if (sb.active) out.push({ x: sb.x, y: sb.y, w: sb.w ?? 32, h: sb.h ?? 32, label: 'spike_block' });
    }
    for (const sr of this._spikeRows || []) {
      if (sr.active) out.push({ x: sr.x, y: sr.y, w: Math.max(16, (sr.count ?? 1) * 16), h: 16, label: 'spikes' });
    }
    for (const sp of this._spikePlatforms || []) {
      if (sp.active) out.push({ x: sp.x, y: sp.y, w: sp.w ?? 32, h: 18, label: 'spike_plat' });
    }
    for (const a of this._axeTraps || []) {
      if (!a.active) continue;
      const rad = THREE.MathUtils.degToRad(a.angle ?? 0);
      const bx = a.x - 36 * Math.sin(rad);
      const by = a.y + 4 + 36 * Math.cos(rad);
      out.push({ x: bx - 14, y: by - 14, w: 28, h: 28, label: 'axe' });
    }
    return out;
  }

  getActiveEnemiesRemaining(): number {
    let n = 0;
    const lists = [
      this._spiders,
      this._jumpingSpiders,
      this._birds,
      this._fasterBirds,
    ];
    for (const arr of lists) {
      if (!arr) continue;
      for (let i = 0; i < arr.length; i++) {
        if (arr[i]?.alive !== false && arr[i]?.active !== false) n++;
      }
    }
    return n;
  }

  setWonderActive(active: boolean) {
    this._wonderActive = Boolean(active);
    syncWhimsyLightRibbonsVisibility(this);
  }

  getSummary() {
    return {
      bridges: this._bridges.length,
      floatPlatforms: this._floatPlatforms.length,
      bouncepads: this._bouncepads.length,
      checkpoints: this._checkpoints.length,
      coins: this._coins.length,
      wonderCoins: this._wonderCoins.length,
      wonderBuds: this._wonderBuds.length,
      secretStashes: this._secretStashes.length,
      hasWonderFlower: Boolean(this._wonderFlower),
      hasWonderSeed: Boolean(this._wonderSeed),
      healthStars: this._healthStars.length,
      hasLastStar: Boolean(this._lastStar),
      spiders: this._spiders.length,
      jumpingSpiders: this._jumpingSpiders.length,
      birds: this._birds.length + this._fasterBirds.length,
      fish: this._fish.length + this._fasterFish.length,
      axeTraps: this._axeTraps.length,
      circularSaws: this._circularSaws.length,
      spikeBlocks: this._spikeBlocks.length,
      flames: this._flames.length,
      mixers: this._mixers.length,
      clips: { ...this._loadedClips },
    };
  }

  async loadAssets(gltfLoader, texLoader, level = null) {
    const targetLevel = level || this._levelCache || CREATORS_PLAYGROUND;
    const hasItems = (arr: unknown) => Array.isArray(arr) && arr.length > 0;
    const fullManifest: Record<string, string> = {
      spider: assetUrl('models/characters/spider.glb'),
      jumping_spider: assetUrl('models/characters/jumping_spider.glb'),
      bird: assetUrl('models/characters/bird.glb'),
      faster_bird: assetUrl('models/characters/faster_bird.glb'),
      fish: assetUrl('models/characters/fish.glb'),
      faster_fish: assetUrl('models/characters/faster_fish.glb'),
      coin: assetUrl('models/characters/coin.glb'),
      star: assetUrl('models/characters/star.glb'),
      last_star: assetUrl('models/characters/last_star.glb'),
      wonder_flower: assetUrl('models/characters/wonder_flower.glb'),
      wonder_seed: assetUrl('models/characters/wonder_seed.glb'),
      wonder_coin: assetUrl('models/characters/wonder_coin.glb'),
      wonder_bud: assetUrl('models/characters/wonder_bud.glb'),
      bridge_plank: assetUrl('models/world/bridge_plank.glb'),
      bridge_post: assetUrl('models/world/bridge_post.glb'),
      float_platform: assetUrl('models/world/float_platform.glb'),
      bouncepad: assetUrl('models/world/bouncepad.glb'),
      checkpoint_flag: assetUrl('models/world/checkpoint_flag.glb'),
      spike: assetUrl('models/world/spike.glb'),
      spike_block: assetUrl('models/world/spike_block.glb'),
      circular_saw: assetUrl('models/world/circular_saw.glb'),
      axe_trap: assetUrl('models/world/axe_trap.glb'),
      flame: assetUrl('models/world/flame.glb'),
    };
    const needed: Record<string, boolean> = {
      spider: hasItems(targetLevel?.spiders),
      jumping_spider: hasItems(targetLevel?.jumping_spiders),
      bird: hasItems(targetLevel?.birds),
      faster_bird: hasItems(targetLevel?.faster_birds),
      fish: hasItems(targetLevel?.fish),
      faster_fish: hasItems(targetLevel?.faster_fish),
      coin: hasItems(targetLevel?.coins),
      star:
        hasItems(targetLevel?.star_yellows) ||
        hasItems(targetLevel?.star_greens) ||
        hasItems(targetLevel?.star_reds),
      last_star: Boolean(targetLevel?.last_star),
      wonder_flower: Boolean(targetLevel?.wonder_flower),
      wonder_seed: Boolean(targetLevel?.wonder_seed),
      wonder_coin: hasItems(targetLevel?.wonder_coins),
      wonder_bud: hasItems(targetLevel?.wonder_buds),
      bridge_plank: hasItems(targetLevel?.bridges),
      bridge_post: hasItems(targetLevel?.bridges),
      float_platform: hasItems(targetLevel?.float_platforms),
      bouncepad:
        hasItems(targetLevel?.bouncepads_small) ||
        hasItems(targetLevel?.bouncepads_medium) ||
        hasItems(targetLevel?.bouncepads_high),
      checkpoint_flag:
        hasItems(targetLevel?.checkpoints) || Number(targetLevel?.screen_count ?? 4) >= 4,
      spike: hasItems(targetLevel?.spike_rows) || hasItems(targetLevel?.spike_platforms),
      spike_block: hasItems(targetLevel?.spike_blocks),
      circular_saw: hasItems(targetLevel?.circular_saws),
      axe_trap: hasItems(targetLevel?.axe_traps),
      flame: hasItems(targetLevel?.blue_flames) || hasItems(targetLevel?.fire_flames),
    };

    const entries = Object.entries(fullManifest).filter(([key]) => needed[key] !== false && !this._assets[key]);
    const results = await Promise.allSettled(
      entries.map(([key, url]) => {
        if (!this._acquiredGltfUrls.has(url)) {
          this._acquiredGltfUrls.add(url);
          return sharedAssetVault.acquireGltf(gltfLoader, url).then((gltf): [string, any] => [key, gltf]);
        }
        return Promise.resolve<[string, any]>([key, sharedAssetVault.getCachedGltf(url)]);
      })
    );

    for (let i = 0; i < results.length; i++) {
      const res = results[i];
      const [key, url] = entries[i];
      if (res.status === 'fulfilled' && res.value?.[1]) {
        const [, gltf] = res.value;
        this._assets[key] = gltf;
        this._loadedClips[key] = (gltf?.animations || []).map((c) => c.name);
      } else {
        this._acquiredGltfUrls.delete(url);
        delete this._assets[key];
      }
    }

    if (
      texLoader &&
      this._heroPropsAtlasKeys.length === 0 &&
      (needed.float_platform || needed.bridge_plank || needed.bridge_post)
    ) {
      this._texLoaderRef = texLoader;
      // Shared ref-counted AssetVault hero_props_atlas{,_normal,_mask}.webp (safe across world.dispose()!)
      const atlas = await sharedAssetVault.acquireHeroPropsAtlas(texLoader);
      this._heroPropsAtlas = { albedo: atlas.albedo, normal: atlas.normal, mask: atlas.mask };
      this._heroPropsAtlasKeys = atlas.keys;
    }

    const resolvedBiome = resolveLevelBiomeId(targetLevel);
    if (
      texLoader &&
      this._magmaBasaltCapKeys.length === 0 &&
      resolvedBiome === 'magma_basalt' &&
      needed.float_platform
    ) {
      this._texLoaderRef = texLoader;
      const [albRes, nrmRes] = await Promise.all([
        sharedAssetVault.acquireTexture(texLoader, assetUrl('textures/basalt_cap_albedo.webp'), {
          srgb: true,
          repeatX: 2,
          repeatY: 1,
          flipY: true,
        }),
        sharedAssetVault.acquireTexture(texLoader, assetUrl('textures/basalt_cap_normal.webp'), {
          srgb: false,
          repeatX: 2,
          repeatY: 1,
          flipY: true,
        }),
      ]);
      this._magmaBasaltCapTex = { albedo: albRes.texture, normal: nrmRes.texture };
      this._magmaBasaltCapKeys = [albRes.key, nrmRes.key];
    }

    if (
      texLoader &&
      !this._canopyLeafNormalKey &&
      resolvedBiome === 'canopy_glade' &&
      needed.float_platform
    ) {
      this._texLoaderRef = texLoader;
      const nrmRes = await sharedAssetVault.acquireTexture(
        texLoader,
        assetUrl('textures/canopy_leaf_normal.webp'),
        {
          srgb: false,
          repeatX: 2,
          repeatY: 1,
          flipY: true,
        },
      );
      this._canopyLeafNormalTex = nrmRes.texture;
      this._canopyLeafNormalKey = nrmRes.key;
    }

    if (
      texLoader &&
      !this._cloudTurfNormalKey &&
      resolvedBiome === 'cloudspire_skyway' &&
      needed.float_platform
    ) {
      this._texLoaderRef = texLoader;
      const nrmRes = await sharedAssetVault.acquireTexture(
        texLoader,
        assetUrl('textures/cloud_turf_normal.webp'),
        {
          srgb: false,
          repeatX: 2,
          repeatY: 1,
          flipY: true,
        },
      );
      this._cloudTurfNormalTex = nrmRes.texture;
      this._cloudTurfNormalKey = nrmRes.key;
    }

    if (
      texLoader &&
      !this._castleCapNormalKey &&
      resolvedBiome === 'obsidian_keep' &&
      needed.float_platform
    ) {
      this._texLoaderRef = texLoader;
      const nrmRes = await sharedAssetVault.acquireTexture(
        texLoader,
        assetUrl('textures/castle_cap_normal.webp'),
        {
          srgb: false,
          repeatX: 2,
          repeatY: 1,
          flipY: true,
        },
      );
      this._castleCapNormalTex = nrmRes.texture;
      this._castleCapNormalKey = nrmRes.key;
    }

    if (
      texLoader &&
      !this._glacierSnowNormalKey &&
      resolvedBiome === 'frostbite_glacier' &&
      needed.float_platform
    ) {
      this._texLoaderRef = texLoader;
      const nrmRes = await sharedAssetVault.acquireTexture(
        texLoader,
        assetUrl('textures/glacier_snow_normal.webp'),
        {
          srgb: false,
          repeatX: 2,
          repeatY: 1,
          flipY: true,
        },
      );
      this._glacierSnowNormalTex = nrmRes.texture;
      this._glacierSnowNormalKey = nrmRes.key;
    }

    if (
      texLoader &&
      !this._whimsyCapNormalKey &&
      resolvedBiome === 'starlight_whimsy' &&
      needed.float_platform
    ) {
      this._texLoaderRef = texLoader;
      const nrmRes = await sharedAssetVault.acquireTexture(
        texLoader,
        assetUrl('textures/whimsy_cap_normal.webp'),
        {
          srgb: false,
          repeatX: 2,
          repeatY: 1,
          flipY: true,
        },
      );
      this._whimsyCapNormalTex = nrmRes.texture;
      this._whimsyCapNormalKey = nrmRes.key;
    }
  }

  /**
   * Lazily fetch only GLBs required by `level` that are not yet acquired on this instance.
   * Used by Level Studio when new entity types are dropped onto the canvas.
   */
  async ensureAssetsForLevel(gltfLoader, texLoader, level) {
    return this.loadAssets(gltfLoader, texLoader, level);
  }

  _instantiateAsset(key, fallbackFactory) {
    const gltf = this._assets[key];
    if (gltf && gltf.scene) {
      let hasSkinned = false;
      gltf.scene.traverse((o) => {
        if (o.isSkinnedMesh) hasSkinned = true;
      });
      const cloned = hasSkinned ? SkeletonUtils.clone(gltf.scene) : gltf.scene.clone(true);
      enableShadowsAndSkinSafety(cloned);
      if (NO_SHADOW_ASSETS.has(key)) {
        cloned.traverse((o: any) => {
          if (o.isMesh || o.isSkinnedMesh) o.castShadow = false;
        });
      }
      if (PROCEDURAL_NO_MIXER_ASSETS.has(key)) {
        return { node: cloned, mixer: null, actions: {}, clipNames: [], isFallback: false };
      }
      const { mixer, actions, clipNames } = bindMixer(cloned, gltf.animations);
      if (mixer && !SLEEPING_MIXER_ASSETS.has(key)) {
        this._mixers.push(mixer);
        this._mixerEntries.push({ mixer, node: cloned });
      }
      return { node: cloned, mixer, actions, clipNames, isFallback: false };
    }
    const fallback = fallbackFactory ? fallbackFactory() : new THREE.Group();
    enableShadowsAndSkinSafety(fallback);
    fallback.traverse((o: any) => {
      if (NO_SHADOW_ASSETS.has(key) && (o.isMesh || o.isSkinnedMesh)) o.castShadow = false;
      if (o.isMesh || o.isSkinnedMesh) {
        if (o.geometry) this._levelDisposables?.push(o.geometry);
        const mats = Array.isArray(o.material) ? o.material : o.material ? [o.material] : [];
        for (let i = 0; i < mats.length; i++) {
          if (mats[i]) this._levelDisposables?.push(mats[i]);
        }
      }
    });
    return { node: fallback, mixer: null, actions: {}, clipNames: [], isFallback: true };
  }

  buildLevel(level, { keepCollectedCoins = false, keepCheckpoints = false } = {}) {
    const collectedCoinIdx = new Set();
    const collectedWonderIds = new Set<number>();
    const prevWonderSeed = keepCollectedCoins ? this._wonderSeedCollected : false;
    if (keepCollectedCoins) {
      for (let i = 0; i < this._coins.length; i++) {
        if (!this._coins[i].active) collectedCoinIdx.add(i);
      }
      for (let i = 0; i < this._wonderCoins.length; i++) {
        if (!this._wonderCoins[i].active) collectedWonderIds.add(this._wonderCoins[i].id);
      }
    }
    const activatedCps = new Set();
    const prevActiveCp = keepCheckpoints ? this._activeCheckpoint : null;
    if (keepCheckpoints) {
      for (let i = 0; i < this._checkpoints.length; i++) {
        if (this._checkpoints[i].activated) activatedCps.add(i);
      }
    }

    this._clearEntities();
    this._levelCache = level;
    this._biomeTheme = getBiomeTheme(resolveLevelBiomeId(level));
    this.particles?.setBiomeTheme?.(this._biomeTheme);
    this._activeCheckpoint = prevActiveCp;
    this._wonderSeedCollected = prevWonderSeed;
    this._wonderActive = false;
    this._time = 0;
    this._rngState = 9001337;
    this._coinStreak = 0;
    this._coinStreakTimer = 0;
    this._stompCombo = 0;

    this._worldW = worldWidthPx(level);
    this._biomeTheme = getBiomeTheme(resolveLevelBiomeId(level));
    this._fluidKind = resolveLevelFluidKind(level);
    this._coinScore = Number(level?.coin_score ?? 100) || 100;
    this._floorGaps = (level?.floor_gaps || []).map((g) => Number(g));

    this._rails = buildRailsData(level?.rails || []);
    initTracksRuntime(this, level || {});
    spawnBridges(this, level?.bridges || []);
    spawnFloatPlatforms(this, level?.float_platforms || []);
    spawnBouncepads(this, level);
    spawnCheckpoints(this, level, activatedCps);
    spawnCoins(this, level?.coins || [], collectedCoinIdx, collectStarRects(level));
    spawnHealthStars(this, level);
    spawnLastStar(this, level?.last_star || null);
    spawnWonderCoins(this, level?.wonder_coins || [], collectedWonderIds);
    spawnWonderBuds(this, level?.wonder_buds || []);
    spawnWonderFlower(this, level?.wonder_flower || null);
    spawnWonderSeed(this, level?.wonder_seed || null);
    if (
      level?.wonder_flower ||
      (level?.float_platforms || []).some((fp: any) => String(fp.mode || '').toUpperCase() === 'WONDER_WAVE')
    ) {
      spawnWhimsyLightRibbons(this);
    }
    spawnSecretStashes(this, level?.secret_stashes || []);
    spawnTriggers(this, level);
    spawnSpiders(this, level?.spiders || []);
    spawnJumpingSpiders(this, level?.jumping_spiders || []);
    spawnBirds(this, level?.birds || [], false);
    spawnBirds(this, level?.faster_birds || [], true);
    this._fishUsedGaps.clear();
    spawnFish(this, level?.fish || [], false);
    spawnFish(this, level?.faster_fish || [], true);
    spawnSpikeRows(this, level?.spike_rows || []);
    spawnSpikePlatforms(this, level?.spike_platforms || []);
    spawnSpikeBlocks(this, level?.spike_blocks || []);
    spawnAxeTraps(this, level?.axe_traps || []);
    spawnCircularSaws(this, level?.circular_saws || []);
    spawnFlames(this, level?.blue_flames || [], false);
    spawnFlames(this, level?.fire_flames || [], true);
  }

  /**
   * Fast zero-rebuild in-place respawn: restores bridges, crumble platforms, enemies & hazards
   * while preserving collected coins & raised checkpoints (0 scene re-allocations!).
   */
  resetToCheckpoint() {
    this._stompCombo = 0;
    this._goalLockToastCd = 0;
    resetWonderInPlace(this);
    resetTriggersInPlace(this, true);
    resetTracksRuntime(this);
    resetBridgesInPlace(this);
    resetFloatPlatformsInPlace(this);
    for (const c of this._coins || []) {
      if (c.initX !== undefined) c.x = c.initX;
      if (c.initY !== undefined) c.y = c.initY;
      if (c.initBasePos) {
        c.basePos.copy(c.initBasePos);
        c.node.position.copy(c.initBasePos);
      }
    }
    syncCoinInstances(this);
    for (const bp of this._bouncepads || []) {
      if (bp.initX !== undefined) bp.x = bp.initX;
      if (bp.initY !== undefined) bp.y = bp.initY;
      if (bp.initPos3) bp.node.position.copy(bp.initPos3);
      bp.bounceTimer = 0;
    }
    resetEnemiesInPlace(this);
    resetHazardsInPlace(this);
  }

  resetForNewLife() {
    this.resetToCheckpoint();
  }

  resetFull() {
    this._activeCheckpoint = null;
    if (this._levelCache) {
      this.buildLevel(this._levelCache, { keepCollectedCoins: false, keepCheckpoints: false });
    }
  }

  /** Dispose all spawned scene nodes & physics colliders while keeping cached GLB prototypes intact for phase switching. */
  clearLevel() {
    this.clearEntityVisualOffsets();
    this._activeCheckpoint = null;
    this._wonderSeedCollected = false;
    this._wonderActive = false;
    this._clearEntities();
  }

  /** Resolve a live 3D Object3D for any entity ref, or `null` for static terrain/floor gaps. */
  _getEntityDragEntry(
    kind: string,
    index: number,
  ): { node: THREE.Object3D; basePos?: THREE.Vector3; halo?: THREE.Object3D; isCoin?: boolean } | null {
    const lv = this._levelCache;
    switch (kind) {
      case 'coin': {
        const c = this._coins[index];
        return c?.node ? { node: c.node, basePos: c.basePos, isCoin: true } : null;
      }
      case 'bridge': {
        const b = this._bridges[index];
        return b?.root ? { node: b.root } : null;
      }
      case 'float_platform': {
        const fp = this._floatPlatforms[index];
        return fp?.node ? { node: fp.node, basePos: fp.basePos } : null;
      }
      case 'bouncepad_small':
      case 'bouncepad_medium':
      case 'bouncepad_high': {
        const sLen = lv?.bouncepads_small?.length ?? 0;
        const mLen = lv?.bouncepads_medium?.length ?? 0;
        const flat = kind === 'bouncepad_small' ? index : kind === 'bouncepad_medium' ? sLen + index : sLen + mLen + index;
        const bp = this._bouncepads[flat];
        return bp?.node ? { node: bp.node } : null;
      }
      case 'checkpoint': {
        const cp = this._checkpoints[index];
        return cp?.node ? { node: cp.node } : null;
      }
      case 'star_yellow':
      case 'star_green':
      case 'star_red': {
        const yLen = lv?.star_yellows?.length ?? 0;
        const gLen = lv?.star_greens?.length ?? 0;
        const flat = kind === 'star_yellow' ? index : kind === 'star_green' ? yLen + index : yLen + gLen + index;
        const st = this._healthStars[flat];
        return st?.node ? { node: st.node, basePos: st.basePos } : null;
      }
      case 'last_star':
        return this._lastStar?.node
          ? { node: this._lastStar.node, basePos: this._lastStar.basePos, halo: this._lastStar.haloGroup }
          : null;
      case 'wonder_coin': {
        const wc = this._wonderCoins[index];
        return wc?.node ? { node: wc.node, basePos: wc.basePos } : null;
      }
      case 'wonder_bud': {
        const wb = this._wonderBuds[index];
        return wb?.node ? { node: wb.node, basePos: wb.basePos } : null;
      }
      case 'wonder_flower':
        return this._wonderFlower?.node ? { node: this._wonderFlower.node, basePos: this._wonderFlower.basePos } : null;
      case 'wonder_seed':
        return this._wonderSeed?.node ? { node: this._wonderSeed.node, basePos: this._wonderSeed.basePos } : null;
      case 'key': {
        const k = this._keys?.[index];
        return k?.node ? { node: k.node, basePos: k.basePos } : null;
      }
      case 'p_switch': {
        const ps = this._pSwitches?.[index];
        return ps?.node ? { node: ps.node, basePos: ps.basePos } : null;
      }
      case 'spider': {
        const sp = this._spiders[index];
        return sp?.node ? { node: sp.node } : null;
      }
      case 'jumping_spider': {
        const jsp = this._jumpingSpiders[index];
        return jsp?.node ? { node: jsp.node } : null;
      }
      case 'bird': {
        const bd = this._birds[index];
        return bd?.node ? { node: bd.node } : null;
      }
      case 'faster_bird': {
        const fb = this._fasterBirds[index];
        return fb?.node ? { node: fb.node } : null;
      }
      case 'fish': {
        const fs = this._fish[index];
        return fs?.node ? { node: fs.node } : null;
      }
      case 'faster_fish': {
        const ff = this._fasterFish[index];
        return ff?.node ? { node: ff.node } : null;
      }
      case 'spike_row': {
        const sr = this._spikeRows[index];
        return sr?.node ? { node: sr.node } : null;
      }
      case 'spike_platform': {
        const sp = this._spikePlatforms[index];
        return sp?.node ? { node: sp.node } : null;
      }
      case 'spike_block': {
        const sb = this._spikeBlocks[index];
        return sb?.node ? { node: sb.node } : null;
      }
      case 'axe_trap': {
        const ax = this._axeTraps[index];
        return ax?.node ? { node: ax.node } : null;
      }
      case 'circular_saw': {
        const cs = this._circularSaws[index];
        return cs?.node ? { node: cs.node } : null;
      }
      case 'blue_flame':
      case 'fire_flame': {
        const bLen = lv?.blue_flames?.length ?? 0;
        const flat = kind === 'blue_flame' ? index : bLen + index;
        const fl = this._flames[flat];
        return fl?.node ? { node: fl.node } : null;
      }
      default:
        return null;
    }
  }

  getEntityVisualRoot(kind: string, index: number): THREE.Object3D | null {
    return this._getEntityDragEntry(kind, index)?.node ?? null;
  }

  /** Translate an entity's live 3D visual node at 60fps during Studio direct-edit dragging. */
  setEntityVisualOffset(kind: string, index: number, dx3: number, dy3: number): boolean {
    const entry = this._getEntityDragEntry(kind, index);
    if (!entry) return false;
    const key = `${kind}:${index}`;
    let saved = this._visualDragOriginals.get(key);
    if (!saved) {
      saved = {
        entry,
        pos: entry.node.position.clone(),
        basePos: entry.basePos ? entry.basePos.clone() : undefined,
        haloPos: entry.halo ? entry.halo.position.clone() : undefined,
      };
      this._visualDragOriginals.set(key, saved);
    } else {
      saved.entry = entry;
    }
    entry.node.position.set(saved.pos.x + dx3, saved.pos.y + dy3, saved.pos.z);
    if (entry.basePos && saved.basePos) {
      entry.basePos.set(saved.basePos.x + dx3, saved.basePos.y + dy3, saved.basePos.z);
    }
    if (entry.halo && saved.haloPos) {
      entry.halo.position.set(saved.haloPos.x + dx3, saved.haloPos.y + dy3, saved.haloPos.z);
    }
    if (entry.isCoin) {
      this._coinDragActive = true;
    }
    return true;
  }

  /** Flush coin instanced matrices immediately if any coin visual offset changed this frame. */
  flushVisualDragCoins(): void {
    if (this._coinDragActive) {
      syncCoinInstances(this);
    }
  }

  /** Restore every temporarily translated 3D visual node back to its pre-drag coordinates. */
  clearEntityVisualOffsets(): void {
    let touchedCoin = false;
    for (const saved of this._visualDragOriginals.values()) {
      const entry = saved.entry;
      entry.node?.position?.copy?.(saved.pos);
      if (entry.basePos && saved.basePos) entry.basePos.copy(saved.basePos);
      if (entry.halo && saved.haloPos) entry.halo.position.copy(saved.haloPos);
      if (entry.isCoin) touchedCoin = true;
    }
    this._visualDragOriginals.clear();
    this._coinDragActive = false;
    if (touchedCoin) {
      syncCoinInstances(this);
    }
  }

  _disposeClonedMaterials(root: THREE.Object3D | null | undefined) {
    if (!root) return;
    root.traverse((obj: any) => {
      if (!obj.isMesh && !obj.isSkinnedMesh) return;
      const mats = Array.isArray(obj.material) ? obj.material : obj.material ? [obj.material] : [];
      for (let i = 0; i < mats.length; i++) mats[i]?.dispose?.();
    });
  }

  _clearEntities() {
    for (const b of this._bridges) {
      for (const br of b.bricks || []) {
        br.debrisBody?.dispose?.();
        if (br.colliderId) this.physics?.setColliderEnabled?.(br.colliderId, false);
      }
      for (const d of b.disposables || []) d?.dispose?.();
    }
    for (const ci of this._coinInstancedMeshes || []) {
      if (ci.disposeGeoMat) {
        ci.mesh.geometry?.dispose?.();
        if (Array.isArray(ci.mesh.material)) ci.mesh.material.forEach((m) => m?.dispose?.());
        else (ci.mesh.material as any)?.dispose?.();
      }
      ci.mesh?.dispose?.();
    }
    this._coinInstancedMeshes = [];
    for (const fp of this._floatPlatforms) {
      fp.debrisBody?.dispose?.();
      if (fp.colliderId) this.physics?.setColliderEnabled?.(fp.colliderId, false);
      if (fp.mode === 'WONDER_WAVE') this._disposeClonedMaterials(fp.node);
      for (const d of fp.disposables || []) d?.dispose?.();
    }
    for (const st of this._healthStars) this._disposeClonedMaterials(st.node);
    if (this._lastStar) this._disposeClonedMaterials(this._lastStar.node);
    for (const wb of this._wonderBuds) {
      if (wb.colliderId) this.physics?.setColliderEnabled?.(wb.colliderId, false);
      this._disposeClonedMaterials(wb.node);
    }
    if (this._wonderFlower) this._disposeClonedMaterials(this._wonderFlower.node);
    if (this._wonderSeed) {
      this._disposeClonedMaterials(this._wonderSeed.node);
      this._wonderSeed.haloGeo?.dispose?.();
      this._wonderSeed.haloMat?.dispose?.();
    }
    if (this._whimsyRibbons) {
      this._whimsyRibbons.geo.dispose();
      this._whimsyRibbons.mat.dispose();
      this._whimsyRibbons = null;
    }
    for (const bp of this._bouncepads) {
      bp.mixer?.stopAllAction?.();
      this._disposeClonedMaterials(bp.node);
    }
    for (const cp of this._checkpoints) this._disposeClonedMaterials(cp.node);
    for (const fl of this._flames) this._disposeClonedMaterials(fl.node);
    for (const m of this._mixers) m.stopAllAction();
    this._mixers = [];
    this._mixerEntries = [];

    const disposedSkeletons = new Set<THREE.Skeleton>();
    this.group.traverse((obj: any) => {
      if (obj?.isSkinnedMesh && obj.skeleton && !disposedSkeletons.has(obj.skeleton)) {
        disposedSkeletons.add(obj.skeleton);
        obj.skeleton.dispose?.();
      }
    });

    while (this.group.children.length > 0) {
      this.group.remove(this.group.children[0]);
    }
    this._rails = [];
    this._sensors = [];
    this._wires = [];
    this._signalOverrides = new Map();
    this._activeChannels = new Set();
    this._tracks = [];
    this._trackMap = new Map();
    this._trackElapsed = new Map();
    this._trackActivated = new Map();
    this._parentDeltas = new Map();
    this._bridges = [];
    this._floatPlatforms = [];
    this._bouncepads = [];
    this._checkpoints = [];
    this._coins = [];
    this._coinInstancedMeshes = [];
    this._healthStars = [];
    if (this._lastStar?.haloStars) {
      for (const h of this._lastStar.haloStars) h.mat?.dispose();
    }
    if (this._lastStar?.sunburstGeo) this._lastStar.sunburstGeo.dispose();
    if (this._lastStar?.sunburstMat) this._lastStar.sunburstMat.dispose();
    this._lastStar = null;
    if (this._secretStashInst) {
      this._secretStashInst.geo.dispose();
      this._secretStashInst.mat.dispose();
      this._secretStashInst.mesh.dispose();
      this._secretStashInst = null;
    }
    if (this._shadowInst) {
      this._shadowInst.dispose();
      this._shadowInst = null;
    }
    this._shadowCount = 0;
    this._secretStashes = [];
    this._wonderCoins = [];
    this._wonderBuds = [];
    this._wonderFlower = null;
    this._wonderSeed = null;
    this._whimsyRibbons = null;
    this._secretStashes = [];
    this._secretStashInst = null;
    this._fishHaloGeo?.dispose?.();
    this._fishHaloMat?.dispose?.();
    this._fishHaloGeo = null;
    this._fishHaloMat = null;
    if (this._levelDisposables) {
      for (let i = 0; i < this._levelDisposables.length; i++) {
        this._levelDisposables[i]?.dispose?.();
      }
      this._levelDisposables.length = 0;
    }
    this._enemyClayMatCache?.clear?.();
    this._jspiderCrestGeo = null;
    this._jspiderCrestMat = null;
    this._jspiderGlintGeo = null;
    this._jspiderGlintMat = null;
    this._birdWispGeo = null;
    this._birdWispMat = null;
    this._fishFinGlowGeo = null;
    this._fishFinGlowMat = null;
    this._wcAuraGeo = null;
    this._wcAuraMat = null;
    this._budCrownPetalGeo = null;
    this._budPollenPadGeo = null;
    this._flameCoronaTex = null;
    this._wonderActive = false;
    this._keys = [];
    this._pSwitches = [];
    this._sensors = [];
    this._wires = [];
    this._signalOverrides?.clear?.();
    this._activeChannels?.clear?.();
    this._tracks = [];
    this._trackMap?.clear?.();
    this._trackElapsed?.clear?.();
    this._trackActivated?.clear?.();
    this._parentDeltas?.clear?.();
    this._keysCollected = 0;
    this._pSwitchTimer = 0;
    this._goalLockToastCd = 0;
    this._spiders = [];
    this._jumpingSpiders = [];
    this._birds = [];
    this._fasterBirds = [];
    this._fish = [];
    this._fasterFish = [];
    this._fishUsedGaps.clear();
    this._spikeRows = [];
    this._spikePlatforms = [];
    this._spikeBlocks = [];
    this._axeTraps = [];
    this._circularSaws = [];
    this._flames = [];
  }

  impulseBridge(bridgeIdx, brickIdx, strength = 1.0, emitWood = true) {
    impulseBridge(this, bridgeIdx, brickIdx, strength, emitWood);
  }

  syncBridgePassThrough(playerFeetY: number, playerVy: number) {
    syncBridgePassThrough(this, playerFeetY, playerVy);
  }

  syncFloatPassThrough(playerFeetY: number, playerVy: number) {
    syncFloatPassThrough(this, playerFeetY, playerVy);
  }

  shatterBridgeAt(bridgeIdx, wxCenter) {
    return shatterBridgeAt(this, bridgeIdx, wxCenter);
  }

  triggerBouncepad(padIndex) {
    triggerBouncepad(this, padIndex);
  }

  setCullingEnabled(enabled: boolean) {
    this._cullingEnabled = Boolean(enabled);
    if (!this._cullingEnabled) {
      for (let i = 0; i < this._coins.length; i++) {
        const c = this._coins[i];
        c._culledOut = false;
        if (c.active) c.node.visible = isCoinAvailable(this, c);
      }
      syncCoinInstances(this);
    }
  }

  _applyOffscreenCulling(camX: number, maxDist = this._cullHalfWidth) {
    const cull = this._cullingEnabled;
    let coinVisChanged = false;
    for (let i = 0; i < this._coins.length; i++) {
      const c = this._coins[i];
      if (c.active) {
        const culledOut = cull && Math.abs(c.basePos.x - camX) > maxDist;
        c._culledOut = culledOut;
        const nextVis = isCoinAvailable(this, c) && !culledOut;
        if (c.node.visible !== nextVis) {
          c.node.visible = nextVis;
          coinVisChanged = true;
        }
      }
    }
    if (coinVisChanged) {
      syncCoinInstances(this);
    }
    for (let i = 0; i < this._healthStars.length; i++) {
      const st = this._healthStars[i];
      if (st.active) st.node.visible = !cull || Math.abs(st.basePos.x - camX) <= maxDist;
    }
    if (this._lastStar && this._lastStar.active) {
      const vis = !cull || Math.abs(this._lastStar.basePos.x - camX) <= maxDist;
      this._lastStar.node.visible = vis;
      if (this._lastStar.haloGroup) this._lastStar.haloGroup.visible = vis;
    }
    for (let i = 0; i < this._wonderCoins.length; i++) {
      const wc = this._wonderCoins[i];
      if (wc.active) {
        const vis = !cull || Math.abs(wc.basePos.x - camX) <= maxDist;
        wc.node.visible = vis;
        if (wc.auraGroup) wc.auraGroup.visible = vis;
      }
    }
    for (let i = 0; i < this._wonderBuds.length; i++) {
      const bud = this._wonderBuds[i];
      bud.node.visible = !bud.vanished && (!cull || Math.abs(bud.basePos.x - camX) <= maxDist);
    }
    if (this._wonderFlower) {
      const wfVis = !cull || Math.abs(this._wonderFlower.basePos.x - camX) <= maxDist;
      if (this._wonderFlower.plinthNode) this._wonderFlower.plinthNode.visible = wfVis;
      if (this._wonderFlower.active) {
        this._wonderFlower.node.visible = wfVis;
        if (this._wonderFlower.sunburstGroup) this._wonderFlower.sunburstGroup.visible = wfVis;
      }
    }
    if (this._wonderSeed && this._wonderSeed.active) {
      this._wonderSeed.node.visible = !cull || Math.abs(this._wonderSeed.basePos.x - camX) <= maxDist;
    }
    if (this._whimsyRibbons) {
      this._whimsyRibbons.mesh.visible =
        Boolean(this._wonderActive) &&
        (!cull || Math.abs(this._whimsyRibbons.centerX3 - camX) <= this._whimsyRibbons.halfSpanX3 + maxDist + 1.0);
    }
    for (let i = 0; i < this._spiders.length; i++) {
      const s = this._spiders[i];
      if (!s.alive) continue;
      const vis = !cull || Math.abs(s.currPos3.x - camX) <= maxDist;
      s.node.visible = vis;
      if (s.shadow) s.shadow.visible = vis;
    }
    for (let i = 0; i < this._jumpingSpiders.length; i++) {
      const js = this._jumpingSpiders[i];
      if (!js.alive) continue;
      const vis = !cull || Math.abs(js.currPos3.x - camX) <= maxDist;
      js.node.visible = vis;
      if (js.shadow) js.shadow.visible = vis;
    }
    for (let i = 0; i < this._birds.length; i++) {
      const b = this._birds[i];
      if (b.alive) b.node.visible = !cull || Math.abs(b.currPos3.x - camX) <= maxDist;
    }
    for (let i = 0; i < this._fasterBirds.length; i++) {
      const b = this._fasterBirds[i];
      if (b.alive) b.node.visible = !cull || Math.abs(b.currPos3.x - camX) <= maxDist;
    }
    for (let i = 0; i < this._fish.length; i++) {
      const f = this._fish[i];
      f.node.visible = !f.submerged && (!cull || Math.abs(f.currPos3.x - camX) <= maxDist);
    }
    for (let i = 0; i < this._fasterFish.length; i++) {
      const f = this._fasterFish[i];
      f.node.visible = !f.submerged && (!cull || Math.abs(f.currPos3.x - camX) <= maxDist);
    }
    for (let i = 0; i < this._axeTraps.length; i++) {
      const a = this._axeTraps[i];
      if (a.active) a.node.visible = !cull || Math.abs(a.node.position.x - camX) <= maxDist;
    }
    for (let i = 0; i < this._circularSaws.length; i++) {
      const s = this._circularSaws[i];
      if (s.active) s.node.visible = !cull || Math.abs(s.currPos3.x - camX) <= maxDist;
    }
    for (let i = 0; i < this._spikeBlocks.length; i++) {
      const sb = this._spikeBlocks[i];
      if (sb.active) sb.node.visible = !cull || Math.abs(sb.currPos3.x - camX) <= maxDist;
    }
    for (let i = 0; i < this._flames.length; i++) {
      const fl = this._flames[i];
      if (fl.active && fl.state !== 0) {
        fl.node.visible = !cull || Math.abs(fl.currPos3.x - camX) <= maxDist;
      }
    }
    for (let i = 0; i < this._bouncepads.length; i++) {
      const bp = this._bouncepads[i];
      bp.node.visible = !cull || Math.abs(bp.node.position.x - camX) <= maxDist;
    }
    for (let i = 0; i < this._checkpoints.length; i++) {
      const cp = this._checkpoints[i];
      cp.node.visible = !cull || Math.abs(cp.pos3.x - camX) <= maxDist;
    }
    for (let i = 0; i < this._bridges.length; i++) {
      const b = this._bridges[i];
      const halfSpan = (b.brickCount * 8) / 48;
      const midX = b.x / 48 + halfSpan;
      b.root.visible = !cull || Math.abs(midX - camX) <= maxDist + Math.max(0.8, halfSpan + 0.4);
    }
    for (let i = 0; i < this._floatPlatforms.length; i++) {
      const fp = this._floatPlatforms[i];
      if (!fp.active) continue;
      if (fp.pSwitchSolid === false) {
        fp.node.visible = false;
        continue;
      }
      const halfSpan = (fp.w * 0.5) / 48;
      const midX = (fp.x + fp.w * 0.5) / 48;
      fp.node.visible = !cull || Math.abs(midX - camX) <= maxDist + Math.max(0.8, halfSpan + 0.4);
    }
  }

  step(dt, player, playerHearts, camRevealX, camFocusX = null, cullHalfWidth?: number) {
    this._time += dt;
    if (Number.isFinite(camFocusX)) {
      this._camFocusX = camFocusX;
    }
    if (typeof cullHalfWidth === 'number' && Number.isFinite(cullHalfWidth)) {
      this.setCullHalfWidth(cullHalfWidth);
    }
    if (this._coinStreakTimer > 0) {
      this._coinStreakTimer = Math.max(0, this._coinStreakTimer - dt);
      if (this._coinStreakTimer === 0) this._coinStreak = 0;
    }
    if ((this._goalLockToastCd ?? 0) > 0) {
      this._goalLockToastCd = Math.max(0, this._goalLockToastCd - dt);
    }
    if (player && player.onGround) {
      this._stompCombo = 0;
    }

    stepTracksRuntime(this, dt);
    updateFloatPlatforms(this, dt, player);
    applyRiderParentOffsets(this);
    updateSpiders(this, dt);
    updateJumpingSpiders(this, dt, player);
    updateBirds(this, this._birds, false, dt);
    updateBirds(this, this._fasterBirds, true, dt);
    updateFish(this, this._fish, false, dt);
    updateFish(this, this._fasterFish, true, dt);

    if (this._spikeBlocks.length) updateSpikeBlocks(this, dt, camRevealX);
    updateBridges(this, dt, player);
    if (this._axeTraps.length) updateAxeTraps(this, dt);
    if (this._circularSaws.length) updateCircularSaws(this, dt);
    if (this._flames.length) updateFlames(this, dt);
    updateBouncepads(this, dt, player);
    updateCheckpoints(this, dt);
    updateCollectiblesVisuals(this, dt);
    updateWonderEntities(this, dt, player);
    updateTriggers(this, dt, this._time);
    updateSecretStashes(this, dt, player);

    this._applyOffscreenCulling(this._camFocusX, this._cullHalfWidth);

    // Only step AnimationMixers for visible near-camera entities (~65% CPU skinning savings!)
    for (let i = 0; i < this._mixerEntries.length; i++) {
      const entry = this._mixerEntries[i];
      if (!this._cullingEnabled || entry.node.visible) {
        entry.mixer.update(dt);
      }
    }

    if (player && !player._heroPoseOverride && !player.isDrowning) {
      const phit = player.getHitbox();
      checkCheckpoints(this, player);
      if (!testEnemyCollisions(this, player, phit)) {
        if (player.hurtTimer <= 0) {
          testHazardDamage(this, phit);
        }
      }
      checkCollectibleCollisions(this, phit, playerHearts);
      checkTriggerCollisions(this, phit);
      checkWonderCollisions(this, player, phit);
    }
  }

  applyRenderAlpha(alpha) {
    const a = Math.max(0, Math.min(1, alpha));
    interpolateEnemies(this, a);
    interpolateHazards(this, a);
    interpolatePlatforms(this, a);
  }

  handleGroundPoundShockwave(cx: number, cy: number, radiusPx = 76): number {
    return handleGroundPoundShockwave(this, cx, cy, radiusPx);
  }

  setProbeWonderActive(active: boolean): void {
    this._wonderActive = active;
    if (this._whimsyRibbons?.mesh) {
      this._whimsyRibbons.mesh.visible = active;
      if (this._whimsyRibbons.mat?.uniforms?.uOpacity) {
        this._whimsyRibbons.mat.uniforms.uOpacity.value = active ? 1 : 0;
      }
    }
  }

  collectPersistentResources(
    geos: Set<THREE.BufferGeometry>,
    mats: Set<THREE.Material>,
    texs: Set<THREE.Texture>,
    protectTree: (root: THREE.Object3D | null | undefined, skip?: Set<THREE.Texture>) => void,
  ): void {
    const transientAtlas = new Set<THREE.Texture>();
    if (this._heroPropsAtlas?.albedo) transientAtlas.add(this._heroPropsAtlas.albedo);
    if (this._heroPropsAtlas?.normal) transientAtlas.add(this._heroPropsAtlas.normal);
    for (const gltf of Object.values(this._assets || {})) {
      protectTree(gltf?.scene, transientAtlas);
    }
    if (this._shadowGeo) geos.add(this._shadowGeo);
    if (this._shadowMat) mats.add(this._shadowMat);
    if (this._ropeTex) texs.add(this._ropeTex);
    if (this._glintTex) texs.add(this._glintTex);
    if (this._shadowTex) texs.add(this._shadowTex);
    for (const t of Object.values(this._floatTopMaps || {})) {
      if (t) texs.add(t);
    }
  }

  markPersistentResourcesDirty(
    markTree: (root: THREE.Object3D | null | undefined, skip?: Set<THREE.Texture>) => void,
  ): void {
    const transientAtlas = new Set<THREE.Texture>();
    if (this._heroPropsAtlas?.albedo) transientAtlas.add(this._heroPropsAtlas.albedo);
    if (this._heroPropsAtlas?.normal) transientAtlas.add(this._heroPropsAtlas.normal);
    if (this._ropeTex) this._ropeTex.needsUpdate = true;
    if (this._glintTex) this._glintTex.needsUpdate = true;
    if (this._shadowTex) this._shadowTex.needsUpdate = true;
    if (this._shadowMat) this._shadowMat.needsUpdate = true;
    for (const t of Object.values(this._floatTopMaps || {})) {
      if (t) t.needsUpdate = true;
    }
    for (const gltf of Object.values(this._assets || {})) {
      markTree(gltf?.scene, transientAtlas);
    }
  }

  getSecretStashes() {
    return this._secretStashes;
  }

  advanceVisualsOnly(dt) {
    this._time += dt;
    updateCollectiblesVisuals(this, dt);
    updateTriggers(this, dt, this._time);
    updateWonderEntities(this, dt);
    for (let i = 0; i < this._mixerEntries.length; i++) {
      const entry = this._mixerEntries[i];
      if (entry.node.visible) {
        entry.mixer.update(dt);
      }
    }
  }

  stageConceptShowcase() {
    stageConceptShowcase(this);
  }

  stageStartShot() {
    stageStartShot(this);
  }

  stageScreen2Shot() {
    stageScreen2Shot(this);
  }

  setupAnimStripActors() {
    setupAnimStripActors(this);
  }

  stageBridgeActionShot() {
    stageBridgeActionShot(this);
  }

  dispose() {
    this._clearEntities();
    // Release shared AssetVault GLTF refs (never dispose shared geometries held by other consumers!)
    for (const url of this._acquiredGltfUrls) {
      sharedAssetVault.releaseGltf(url);
    }
    this._acquiredGltfUrls.clear();
    this._assets = {};
    this._ropeTex.dispose();
    this._glintTex.dispose();
    this._shadowGeo.dispose();
    this._shadowMat.dispose();
    if (this._fishHaloGeo) {
      this._fishHaloGeo.dispose();
      this._fishHaloGeo = null;
    }
    if (this._fishHaloMat) {
      this._fishHaloMat.dispose();
      this._fishHaloMat = null;
    }
    this._shadowTex.dispose();
    for (const tex of Object.values(this._floatTopMaps)) {
      tex?.dispose?.();
    }
    this._floatTopMaps = {};
    if (this._heroPropsAtlasKeys.length > 0) {
      sharedAssetVault.releaseHeroPropsAtlas(this._heroPropsAtlasKeys);
      this._heroPropsAtlasKeys = [];
    } else {
      this._heroPropsAtlas.albedo?.dispose?.();
      this._heroPropsAtlas.normal?.dispose?.();
    }
    this._heroPropsAtlas = { albedo: null, normal: null };
    if (this._magmaBasaltCapKeys.length > 0) {
      for (const k of this._magmaBasaltCapKeys) {
        sharedAssetVault.releaseTexture(k);
      }
      this._magmaBasaltCapKeys = [];
    }
    this._magmaBasaltCapTex = { albedo: null, normal: null };
    if (this._canopyLeafNormalKey) {
      sharedAssetVault.releaseTexture(this._canopyLeafNormalKey);
      this._canopyLeafNormalKey = null;
    }
    this._canopyLeafNormalTex = null;
    if (this._cloudTurfNormalKey) {
      sharedAssetVault.releaseTexture(this._cloudTurfNormalKey);
      this._cloudTurfNormalKey = null;
    }
    this._cloudTurfNormalTex = null;
    if (this._castleCapNormalKey) {
      sharedAssetVault.releaseTexture(this._castleCapNormalKey);
      this._castleCapNormalKey = null;
    }
    this._castleCapNormalTex = null;
    if (this._glacierSnowNormalKey) {
      sharedAssetVault.releaseTexture(this._glacierSnowNormalKey);
      this._glacierSnowNormalKey = null;
    }
    this._glacierSnowNormalTex = null;
    if (this._whimsyCapNormalKey) {
      sharedAssetVault.releaseTexture(this._whimsyCapNormalKey);
      this._whimsyCapNormalKey = null;
    }
    this._whimsyCapNormalTex = null;
    this._texLoaderRef = null;
    this.group.parent?.remove(this.group);
  }
}

export default SandboxEntities;
