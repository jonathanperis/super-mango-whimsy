#!/usr/bin/env bun
/**
 * Super Mango Whimsy — Offline Cross-Engine Golden Parity Kit Generator
 * =====================================================================
 * Generates deterministic, compact JSON fixtures under `tests/fixtures/blood-parity/`
 * for the upcoming Blood/Fletch (`mango_core` & `mango_render`) rewrite:
 *
 *   1. `stages_35.json`                — all 35 campaign stages (1-1..7-5) + CREATORS_PLAYGROUND,
 *                                        exact `smw1z.` share codes (verifying BTYPE=10 dynamic Huffman),
 *                                        canonical `ClearCheck` digests, and a 5-stage `smwp1z.` pack vector.
 *   2. `physics_traces_60hz.json`      — 16 deterministic 60 Hz fixed-timestep reference traces from
 *                                        the real TS `PhysicsWorld`, `MangoPlayer`, and `SandboxEntities`,
 *                                        with exact inputs, state snapshots, and FNV-1a-64 digests.
 *   3. `world1_render_parity_spec.json` — declarative camera, lighting, shadow cascade, post-FX, biome,
 *                                        surface physics, asset manifest, and 3 reference shot poses for 1-1.
 *
 * Usage: bun scripts/export-blood-parity-kit.mjs
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as THREE from 'three';

import {
  ALL_AUDIO_STEMS,
  BIOME_AUDIO_STEMS,
  SOUND_STEMS,
} from '../src/audio/audioManager.ts';

import {
  BASE_CAM_OFFSET_Y,
  BASE_CAM_OFFSET_Z,
  BASE_TARGET_Y,
  CONCEPT_CAM_YAW_DEG,
  DEFAULT_ACTOR_FOCUS_Z,
  DESKTOP_FOV,
  LIVE_CAM_YAW_DEG,
} from '../src/core/cameraRig.ts';
import { PHYSICS_PRESETS } from '../src/editor/catalog.ts';
import { computeClearCheckDigest } from '../src/editor/clearCheck.ts';
import {
  analyzePacingByScreen,
  auditLevelReachability,
} from '../src/editor/pacingAnalyzer.ts';
import { encodeQrMatrix } from '../src/editor/qr.ts';
import {
  buildShareCardMetadata,
  detectPhysicsPreset,
} from '../src/editor/shareCard.ts';
import { computeCourseAnalytics } from '../src/editor/state.ts';
import { SandboxEntities } from '../src/gameplay/entities/index.ts';
import {
  ACTOR_Z,
  APEX_AIR_ACCEL_MULT,
  APEX_GRAVITY_MULT,
  APEX_VY_THRESHOLD,
  BACKFLIP_HORIZ_SPEED,
  BACKFLIP_VY_MULT,
  CLIMB_H_SPEED,
  CLIMB_SPEED,
  COYOTE_TIME,
  CROUCH_MAX_SPEED,
  FALL_GRAVITY_MULT,
  FAST_FALL_GRAVITY_MULT,
  FAST_FALL_INIT_VY,
  FAST_FALL_MAX_SPEED,
  FLOAT_PLATFORM_STICK_TOL,
  GP_DOUBLE_TAP_WINDOW,
  GRAVITY,
  JUMP_BUFFER_TIME,
  JUMP_CUT_FACTOR,
  JUMP_VY,
  LEDGE_AUTO_VAULT_TOL_PX,
  MAX_FALL_SPEED,
  MangoPlayer,
  PLAYER_FLOOR_SINK,
  PLAYER_FRAME_H,
  PLAYER_FRAME_W,
  PLAYER_PHYS_PAD_TOP,
  PLAYER_PHYS_PAD_X,
  ROLL_BURST_SPEED,
  ROLL_COOLDOWN,
  ROLL_COYOTE_WINDOW,
  ROLL_DURATION,
  ROLL_JUMP_SPEED_MULT,
  SIDE_FLIP_VY_MULT,
  SKID_SPEED_THRESHOLD,
  SPRING_FAST_FALL_BOOST,
  SPRING_GROUND_POUND_BOOST,
  SPRING_HOLD_BOOST,
  VINE_MANTLE_VAULT_VY,
  WALL_COYOTE_TIME,
  WALL_JUMP_KICK_LOCK,
  WALL_JUMP_VX,
  WALL_JUMP_VY,
  WALL_SLIDE_MAX_VY,
  WATER_SKIM_VY,
  WATER_SKIM_WINDOW,
} from '../src/gameplay/player.ts';
import {
  createBlankLevel,
  encodeLevelShareCode,
  normalizeLevelData,
} from '../src/level/codec.ts';
import { base64UrlToBytes, MAX_LEVEL_ENCODED_BYTES, MAX_PACK_ENCODED_BYTES } from '../src/level/codecShared.ts';
import {
  FLOOR_GAP_W,
  FLOOR_Y,
  GAME_H,
  GAME_W,
  MAX_FLUID_GAPS,
  TILE_SIZE,
  platformTopY,
  worldWidthPx,
} from '../src/level/coordinates.ts';
import {
  CREATOR_VAULT_STORAGE_KEY,
  computeCreatorSeal,
  extractEditKeyFromUrl,
  isValidCreatorSeal,
  sha256Hex,
  verifyCreatorOwnership,
} from '../src/level/creatorAuth.ts';
import { CREATORS_PLAYGROUND } from '../src/level/creatorsPlayground.ts';
import { encodePackShareCode, normalizeCoursePack } from '../src/level/packCodec.ts';
import { ALL_CAMPAIGN_STAGES } from '../src/level/worlds.ts';
import { WORLD1_PHASE_1 } from '../src/level/world1.ts';
import {
  resetPlatformBridge,
  setPlatformBridgeForTest,
} from '../src/platform/bridge.ts';
import {
  STEAM_ACHIEVEMENTS,
  STEAM_STATS,
  getSteamProgressSnapshot,
  recordCoinCollected,
  recordEnemyStomped,
  recordKeyCollected,
  recordPSwitchActivated,
  recordPackCreated,
  recordStageClear,
  recordStudioSave,
  recordStudioVerified,
  recordWonderCoinCollected,
  recordWonderSeedCollected,
  recordWorkshopPublished,
  recordWorkshopRemixed,
  resetSteamProgressForTest,
} from '../src/platform/steamProgress.ts';
import { LAYER_TERRAIN_SOLID } from '../src/physics/layers.ts';
import {
  CORNER_SLIP_MAX_PX,
  FRONT_LANE_Z,
  LADDER_FRONT_Z,
  PILLAR_HALF_Z,
  PILLAR_TOP_Z,
  PILLAR_VISUAL_FRONT_Z,
  PILLAR_Z_CENTER,
  PLATFORM_LIP_PAD_X,
  PLAYER_CLIMB_Z,
  PLAYER_COLLIDER_HZ,
  PLAYER_FOOT_HALF_W,
  PLAYER_WALL_HALF_W,
  PhysicsWorld,
  VINE_ROPE_FRONT_Z,
} from '../src/physics/physicsWorld.ts';
import { wx, wy } from '../src/level/coordinates.ts';
import {
  LIGHTING_PRESETS,
  QUALITY_PROFILES,
  computeCascadeFrustumSpec,
} from '../src/render/dioramaScene.ts';
import {
  INTERACTION_FIELD_H,
  INTERACTION_FIELD_W,
  INTERACTION_SPAN_X,
  INTERACTION_SPAN_Z,
  WorldInteractionField,
} from '../src/render/interactionField.ts';
import {
  HERO_LIGHT_SLOTS,
  LIGHT_CLUSTER_BINS,
  LocalLightManager,
  MAX_LIGHTS_PER_BIN,
  MAX_LOCAL_LIGHTS,
} from '../src/render/localLights.ts';
import { COMPOSER_QUALITY } from '../src/render/postProcess.ts';
import {
  BIOME_THEMES,
  SURFACE_PHYSICS,
  VALID_BIOME_IDS,
  VALID_SURFACE_MATERIALS,
  resolveLevelBiomeId,
  resolveLevelFluidKind,
} from '../src/themes/registry.ts';

const requireCjs = createRequire(import.meta.url);
const { createCloudStore } = requireCjs('../desktop/src/cloudStore.cjs');

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const REPO_ROOT = path.resolve(__dirname, '..');
export const FIXTURE_DIR = path.join(REPO_ROOT, 'tests/fixtures/blood-parity');

export const FIXED_DT = 1 / 60;
const PACK_FIXED_TS = 1700000000000;

/** Canonical Phase 2 visual parity reference camera poses for Stage 1-1 (Sunpetal Outskirts). */
export const WORLD1_PARITY_POSES = [
  {
    id: 'spawn_vista',
    file: 'parity_1_1_spawn.png',
    width: 1280,
    height: 720,
    stage: '1-1',
    camX: 4.35,
    wx: 64,
    wy: 220,
    description: 'Opening meadow vista: spawn, first terrace, wonder bud, and green bouncepad.',
  },
  {
    id: 'mid_valley_waterfall',
    file: 'parity_1_1_mid_valley.png',
    width: 1280,
    height: 720,
    stage: '1-1',
    camX: 12.2,
    wx: 416,
    wy: 220,
    description: 'Mid-valley gap waterfall, twin recessed vine pillars, wooden creek bridge, and fish.',
  },
  {
    id: 'goal_arch',
    file: 'parity_1_1_goal.png',
    width: 1280,
    height: 720,
    stage: '1-1',
    camX: 36.6,
    wx: 1648,
    wy: 188,
    description: 'Finale approach: exit terrace, wood bouncepad, stepping ledge, and Goal Star arch.',
  },
];

function q(n) {
  if (typeof n !== 'number' || !Number.isFinite(n)) return 0;
  const r = Math.round(n * 1e6) / 1e6;
  return Object.is(r, -0) ? 0 : r;
}

/** Deterministic 64-bit FNV-1a hex digest over UTF-8 text. */
export function fnv1a64Hex(text) {
  return fnv1a64BytesHex(new TextEncoder().encode(text));
}

/** Deterministic 64-bit FNV-1a hex digest over raw bytes. */
export function fnv1a64BytesHex(bytes) {
  let hash = 0xcbf29ce484222325n;
  const prime = 0x100000001b3n;
  const mask = 0xffffffffffffffffn;
  for (let i = 0; i < bytes.length; i++) {
    hash ^= BigInt(bytes[i]);
    hash = (hash * prime) & mask;
  }
  return hash.toString(16).padStart(16, '0');
}

function sha256FileHex(absPath) {
  const buf = fs.readFileSync(absPath);
  return {
    bytes: buf.byteLength,
    sha256: crypto.createHash('sha256').update(buf).digest('hex'),
  };
}

function makeIsolatedMemoryBridge() {
  const store = new Map();
  const unlocked = [];
  const statDeltas = [];
  const bridge = {
    kind: 'steam-desktop',
    isSteamBuild: true,
    isDesktop: true,
    allowExternalLinks: false,
    allowServiceWorker: false,
    async getSteamEnvironment() { return null; },
    async isDlcInstalled() { return false; },
    async getUserProfile() { return null; },
    readStorageSync(key) { return store.has(key) ? store.get(key) : null; },
    writeStorageSync(key, serialized) { store.set(key, String(serialized)); },
    removeStorageSync(key) { store.delete(key); },
    async flushCloudStorage() { return true; },
    async getCloudStatus() { return null; },
    async getStatInt() { return null; },
    async setStatInt() { return true; },
    async incrementStatInt(name, delta = 1) {
      statDeltas.push({ name, delta });
      return delta;
    },
    async storeStats() { return true; },
    async isAchievementUnlocked(id) { return unlocked.includes(id); },
    async unlockAchievement(id) {
      if (!unlocked.includes(id)) unlocked.push(id);
      return true;
    },
    async clearAchievement() { return true; },
    async setRichPresence() { return true; },
    async clearRichPresence() { return true; },
    async openSteamOverlay() { return false; },
    async getControllerType() { return 'Unknown'; },
    async showGamepadTextInput() { return null; },
    async showFloatingGamepadTextInput() { return false; },
    async createShareLobby() { return { ok: false }; },
    async leaveShareLobby() { return false; },
    async readLobbyStage() { return null; },
    async getAuthTicketHex() { return null; },
    async publishWorkshopItem() { return { ok: false }; },
    async listSubscribedWorkshopItems() { return []; },
    async queryWorkshopItems() { return []; },
    async subscribeWorkshopItem() { return false; },
    async unsubscribeWorkshopItem() { return false; },
    async voteWorkshopItem() { return false; },
    async getWorkshopItemState() {
      return { stateFlags: 0, installed: false, needsUpdate: false, downloading: false, folder: null };
    },
    async loadWorkshopItemContent() { return null; },
    async exportProjectFile() { return false; },
    async importProjectFile() { return null; },
    async toggleFullscreen() { return false; },
    onSteamEvent() { return () => {}; },
    onWorkshopProgress() { return () => {}; },
  };
  return { bridge, store, unlocked, statDeltas };
}

function inspectDeflateBtype(shareCode, prefix, maxEncodedBytes) {
  if (!shareCode.startsWith(prefix)) {
    throw new Error(`Expected share code prefix "${prefix}", got "${shareCode.slice(0, 12)}"`);
  }
  const b64 = shareCode.slice(prefix.length);
  const bytes = base64UrlToBytes(b64, maxEncodedBytes, prefix);
  const firstByte = bytes[0] ?? 0;
  const bfinal = firstByte & 0x01;
  const btype = (firstByte >> 1) & 0x03;
  return { rawBytes: bytes.length, bfinal, btype };
}

function countLevelEntities(level) {
  return {
    floor_gaps: level.floor_gaps.length,
    platforms: level.platforms.length,
    coins: level.coins.length,
    wonder_coins: level.wonder_coins?.length ?? 0,
    wonder_buds: level.wonder_buds?.length ?? 0,
    star_yellows: level.star_yellows.length,
    star_greens: level.star_greens.length,
    star_reds: level.star_reds.length,
    spiders: level.spiders.length,
    jumping_spiders: level.jumping_spiders.length,
    birds: level.birds.length,
    faster_birds: level.faster_birds.length,
    fish: level.fish.length,
    faster_fish: level.faster_fish.length,
    axe_traps: level.axe_traps.length,
    circular_saws: level.circular_saws.length,
    spike_rows: level.spike_rows.length,
    spike_platforms: level.spike_platforms.length,
    spike_blocks: level.spike_blocks.length,
    blue_flames: level.blue_flames.length,
    fire_flames: level.fire_flames.length,
    float_platforms: level.float_platforms.length,
    bridges: level.bridges.length,
    bouncepads_small: level.bouncepads_small.length,
    bouncepads_medium: level.bouncepads_medium.length,
    bouncepads_high: level.bouncepads_high.length,
    vines: level.vines.length,
    ladders: level.ladders.length,
    ropes: level.ropes.length,
    checkpoints: level.checkpoints.length,
    keys: level.keys?.length ?? 0,
    p_switches: level.p_switches?.length ?? 0,
    tracks: level.tracks?.length ?? 0,
    wires: level.wires?.length ?? 0,
    sensors: level.sensors?.length ?? 0,
    zones: level.zones?.length ?? 0,
    props: level.props?.length ?? 0,
  };
}

function collectFilesRecursive(rootDir, extFilter) {
  if (!fs.existsSync(rootDir)) return [];
  const results = [];
  function walk(dir) {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (entry.isFile()) {
        if (!extFilter || entry.name.toLowerCase().endsWith(extFilter)) {
          results.push(path.relative(REPO_ROOT, full).replace(/\\/g, '/'));
        }
      }
    }
  }
  walk(rootDir);
  return results;
}

/** Build Phase 1 Fixture #1: all 35 campaign stages + CREATORS_PLAYGROUND + sample smwp1z pack. */
export async function buildStages35Fixture() {
  const sourceStages = [...ALL_CAMPAIGN_STAGES, CREATORS_PLAYGROUND];
  const stages = [];
  let dynamicHuffmanCount = 0;

  for (const rawStage of sourceStages) {
    const level = normalizeLevelData(rawStage);
    const smw1z = await encodeLevelShareCode(level);
    const deflateInfo = inspectDeflateBtype(smw1z, 'smw1z.', MAX_LEVEL_ENCODED_BYTES);
    if (deflateInfo.btype === 2) dynamicHuffmanCount++;
    stages.push({
      id: level.id,
      world: level.world ?? BIOME_THEMES[resolveLevelBiomeId(level)].worldNumber,
      phaseCode: level.phaseCode ?? level.id,
      biome: resolveLevelBiomeId(level),
      fluid: resolveLevelFluidKind(level),
      name: level.name,
      clearCheckDigest: computeClearCheckDigest(level),
      smw1z,
      smw1zBytes: smw1z.length,
      smw1zDeflateRawBytes: deflateInfo.rawBytes,
      smw1zDeflateBtype: deflateInfo.btype,
      entityCounts: countLevelEntities(level),
      level,
    });
  }

  const pickIds = ['w1_p1', 'w2_p1', 'w3_p1', 'w5_p1', 'w7_p1'];
  const packStages = pickIds.map((id) => {
    const found = stages.find((s) => s.id === id);
    if (!found) throw new Error(`Missing pack stage ${id}`);
    return found.level;
  });

  const samplePackRaw = normalizeCoursePack({
    id: 'parity_sample_pack',
    name: 'Parity Verification Pack',
    description: 'Cross-engine wire-compatibility vector spanning Worlds 1, 2, 3, 5, and 7.',
    author: 'Super Mango Whimsy',
    sharedLives: 5,
    scorePerLife: 1000,
    createdAt: PACK_FIXED_TS,
    updatedAt: PACK_FIXED_TS,
    stages: packStages,
  });
  const smwp1z = await encodePackShareCode(samplePackRaw);
  const packDeflate = inspectDeflateBtype(smwp1z, 'smwp1z.', MAX_PACK_ENCODED_BYTES);

  return {
    schemaVersion: 1,
    stageCount: stages.length,
    campaignStageCount: ALL_CAMPAIGN_STAGES.length,
    dynamicHuffmanCount,
    stages,
    samplePack: {
      id: samplePackRaw.id,
      name: samplePackRaw.name,
      stageIds: pickIds,
      smwp1z,
      smwp1zBytes: smwp1z.length,
      smwp1zDeflateRawBytes: packDeflate.rawBytes,
      smwp1zDeflateBtype: packDeflate.btype,
      pack: samplePackRaw,
    },
  };
}

function makeBaseLevel(id, overrides = {}) {
  return normalizeLevelData(
    createBlankLevel({
      id,
      name: id,
      description: `Physics parity scenario: ${id}`,
      screen_count: 3,
      player_start_x: 64,
      player_start_y: FLOOR_Y,
      floor_gaps: [],
      platforms: [],
      coins: [],
      star_yellows: [],
      star_greens: [],
      star_reds: [],
      last_star: null,
      spiders: [],
      jumping_spiders: [],
      birds: [],
      faster_birds: [],
      fish: [],
      faster_fish: [],
      axe_traps: [],
      circular_saws: [],
      spike_rows: [],
      spike_platforms: [],
      spike_blocks: [],
      blue_flames: [],
      fire_flames: [],
      float_platforms: [],
      bridges: [],
      bouncepads_small: [],
      bouncepads_medium: [],
      bouncepads_high: [],
      vines: [],
      ladders: [],
      ropes: [],
      checkpoints: [],
      keys: [],
      p_switches: [],
      zones: [],
      ...overrides,
    }),
  );
}

function inputFlagsToBitmask(inp) {
  let mask = 0;
  if (inp.left) mask |= 1;
  if (inp.right) mask |= 2;
  if (inp.up) mask |= 4;
  if (inp.down) mask |= 8;
  if (inp.jump) mask |= 16;
  if (inp.run) mask |= 32;
  return mask;
}

function playerFlags(player, events) {
  const flags = [];
  if (player.onVine) flags.push('vine');
  if (player.isGroundPounding) flags.push('ground_pound');
  if (player.wallSlideDir !== 0) flags.push(player.wallSlideDir < 0 ? 'wall_slide_l' : 'wall_slide_r');
  if (player.isCrouching) flags.push('crouch');
  if (player.isRolling) flags.push('roll');
  if (events.length > 0) flags.push(...events);
  return flags;
}

function computeTraceDigest(frames) {
  const lines = frames.map((fr) =>
    `${fr.f}|${fr.input}|${fr.x}|${fr.y}|${fr.vx}|${fr.vy}|${fr.onGround ? 1 : 0}|${fr.surface}|${fr.z}|${fr.flags.join(',')}`,
  );
  return fnv1a64Hex(lines.join('\n'));
}

async function runScenario({
  id,
  description,
  level,
  extraBoxes = [],
  totalFrames,
  useEntities = false,
  inputAt,
  setup,
  afterStep,
}) {
  const physics = await PhysicsWorld.create(level);
  for (const box of extraBoxes) {
    physics.registerKinematicBox(box.id, box.cx, box.cy, box.cz, box.hx, box.hy, box.hz, box.layer);
  }
  const scene = new THREE.Scene();
  const events = [];
  let groundPoundHits = 0;
  let bounceCount = 0;
  let lastBounceTier = '';
  let splashCount = 0;
  let fellCount = 0;
  let lavaSearCount = 0;
  let keyCollectedCount = 0;
  let pSwitchTriggeredCount = 0;

  const audioStub = new Proxy(
    {},
    {
      get() {
        return () => {};
      },
    },
  );

  let entities = null;
  if (useEntities) {
    entities = new SandboxEntities(scene, {
      physics,
      audio: audioStub,
      callbacks: {
        onKeyCollected: (count) => {
          keyCollectedCount = count;
          events.push('cb_key');
        },
        onPSwitchTriggered: () => {
          pSwitchTriggeredCount++;
          events.push('cb_pswitch');
        },
        onBridgeBreak: () => events.push('cb_bridge_break'),
      },
    });
    entities.buildLevel(level);
  }

  const player = new MangoPlayer(scene, {
    physics,
    audio: audioStub,
    callbacks: {
      onJump: () => events.push('cb_jump'),
      onLand: () => events.push('cb_land'),
      onGroundPound: () => {
        groundPoundHits++;
        events.push('cb_gp');
      },
      onBounce: (_idx, tier) => {
        bounceCount++;
        lastBounceTier = String(tier || '');
        events.push(`cb_bounce_${lastBounceTier.toLowerCase()}`);
      },
      onSplashStart: () => {
        splashCount++;
        events.push('cb_splash');
      },
      onFellInGap: () => {
        fellCount++;
        events.push('cb_fell');
      },
      onLavaSear: () => {
        lavaSearCount++;
        events.push('cb_lava_sear');
        return false;
      },
    },
  });
  player.configureLevel(level);

  if (setup) {
    setup({ player, entities, physics });
  }

  const frames = [];
  const extra = {
    minY: Infinity,
    maxX: -Infinity,
    minX: Infinity,
    maxVx: -Infinity,
    minVx: Infinity,
    minVy: Infinity,
    maxVy: -Infinity,
    leftGroundFrame: -1,
    wallSlideFrames: 0,
    groundPoundFrames: 0,
    vineFrames: 0,
    pSwitchActiveFrames: 0,
    fallenBridgeBricks: 0,
    custom: {},
  };

  for (let f = 0; f < totalFrames; f++) {
    events.length = 0;
    const inp = inputAt(f, { player, entities, physics }) || {};
    const stepInput = {
      left: Boolean(inp.left),
      right: Boolean(inp.right),
      up: Boolean(inp.up),
      down: Boolean(inp.down),
      jump: Boolean(inp.jump),
      run: Boolean(inp.run),
    };

    if (entities) {
      entities.step(FIXED_DT, player, 3, 2000, player.getCenterX() / TILE_SIZE);
    }
    player.step(FIXED_DT, stepInput, entities);
    physics.step(FIXED_DT);
    if (afterStep) {
      afterStep(f, { player, entities, physics, events, extra });
    }

    const x = q(player.wx);
    const y = q(player.wy);
    const vx = q(player.vx);
    const vy = q(player.vy);
    const z = q(player._currentZ);
    const flags = playerFlags(player, events);

    if (y < extra.minY) extra.minY = y;
    if (x > extra.maxX) extra.maxX = x;
    if (x < extra.minX) extra.minX = x;
    if (vx > extra.maxVx) extra.maxVx = vx;
    if (vx < extra.minVx) extra.minVx = vx;
    if (vy < extra.minVy) extra.minVy = vy;
    if (vy > extra.maxVy) extra.maxVy = vy;
    if (!player.onGround && extra.leftGroundFrame < 0) extra.leftGroundFrame = f;
    if (player.wallSlideDir !== 0) extra.wallSlideFrames++;
    if (player.isGroundPounding) extra.groundPoundFrames++;
    if (player.onVine) extra.vineFrames++;
    if (entities?.isPSwitchActive?.()) extra.pSwitchActiveFrames++;

    frames.push({
      f,
      input: inputFlagsToBitmask(stepInput),
      x,
      y,
      vx,
      vy,
      onGround: Boolean(player.onGround),
      surface: String(player.getGroundedSurface?.() || 'grass'),
      z,
      flags,
    });
  }

  if (entities && entities._bridges?.length > 0) {
    let fallen = 0;
    for (const b of entities._bridges) {
      for (const br of b.bricks || []) {
        if (br.falling || !br.active) fallen++;
      }
    }
    extra.fallenBridgeBricks = fallen;
  }

  const finalFrame = frames[frames.length - 1];
  const summary = {
    frameCount: frames.length,
    finalX: finalFrame.x,
    finalY: finalFrame.y,
    finalVx: finalFrame.vx,
    finalVy: finalFrame.vy,
    minY: q(extra.minY),
    minX: q(extra.minX),
    maxX: q(extra.maxX),
    minVx: q(extra.minVx),
    maxVx: q(extra.maxVx),
    minVy: q(extra.minVy),
    maxVy: q(extra.maxVy),
    leftGroundFrame: extra.leftGroundFrame,
    wallSlideFrames: extra.wallSlideFrames,
    groundPoundFrames: extra.groundPoundFrames,
    groundPoundHits,
    vineFrames: extra.vineFrames,
    bounceCount,
    lastBounceTier,
    splashCount,
    fellCount,
    lavaSearCount,
    keyCollectedCount,
    pSwitchTriggeredCount,
    pSwitchActiveFrames: extra.pSwitchActiveFrames,
    fallenBridgeBricks: extra.fallenBridgeBricks,
    ...extra.custom,
  };

  try {
    player.dispose?.();
    entities?.dispose?.();
    physics.dispose?.();
  } catch {
    // Headless teardown tolerance
  }

  return {
    id,
    description,
    dt: q(FIXED_DT),
    level,
    ...(extraBoxes.length > 0 ? { extraBoxes } : {}),
    frames,
    summary,
    fnv1a64: computeTraceDigest(frames),
  };
}

/** Build Phase 1 Fixture #2: 16 deterministic 60 Hz physics/player reference traces. */
export async function runPhysicsTraceScenarios() {
  const scenarios = [];

  // 1. Flat walk accel & decel
  scenarios.push(
    await runScenario({
      id: 'flat_walk_accel_decel',
      description: 'Hold right for 40 frames on grass floor, then release for 30 frames.',
      level: makeBaseLevel('trace_flat_walk'),
      totalFrames: 70,
      inputAt: (f) => ({ right: f < 40 }),
    }),
  );

  // 2. Sprint accel, counter-steer, and decel
  scenarios.push(
    await runScenario({
      id: 'sprint_accel_counter_decel',
      description: 'Sprint right 45f, counter-steer left+run 35f (through zero into negative vx), then release 30f.',
      level: makeBaseLevel('trace_sprint_counter'),
      totalFrames: 110,
      inputAt: (f) => (f < 45 ? { right: true, run: true } : f < 80 ? { left: true, run: true } : {}),
    }),
  );

  // 3. Coyote jump across floor gap
  scenarios.push(
    await runScenario({
      id: 'coyote_jump',
      description: 'Walk/run off left edge of floor gap at x=220; press jump 3 frames after leaving ground within COYOTE_TIME.',
      level: makeBaseLevel('trace_coyote', {
        player_start_x: 150,
        floor_gaps: [220],
      }),
      totalFrames: 60,
      inputAt: (f, { player }) => {
        const leftEdge = !player.onGround && f > 5;
        if (leftEdge) {
          if (player.coyoteTimer > 0 && player.coyoteTimer <= COYOTE_TIME - 2.5 * FIXED_DT) {
            return { right: true, run: true, jump: true };
          }
        }
        return { right: true, run: true };
      },
      afterStep: (_f, { player, extra }) => {
        if (player.vy < -250 && !extra.custom.coyoteLaunched) {
          extra.custom.coyoteLaunched = true;
          extra.custom.launchFrame = _f;
        }
      },
    }),
  );

  // 4. Jump buffer on descent
  let bufferAirFrames = 0;
  let bufferPressed = false;
  scenarios.push(
    await runScenario({
      id: 'jump_buffer',
      description: 'Drop from height and press jump 3 frames before touchdown; verify buffered instant re-jump.',
      level: makeBaseLevel('trace_jump_buffer', { player_start_x: 100 }),
      totalFrames: 65,
      setup: ({ player }) => {
        bufferAirFrames = 0;
        bufferPressed = false;
        player.wy = FLOOR_Y - 110;
        player.vy = 20;
        player.onGround = false;
        player.wasOnGround = false;
        player.coyoteTimer = 0;
      },
      inputAt: (_f, { player }) => {
        if (!player.onGround && player.vy > 0) {
          const dist = FLOOR_Y - player.getFeetY();
          // Roughly 3 frames before hitting FLOOR_Y at current velocity
          if (!bufferPressed && dist <= player.vy * FIXED_DT * 3.5 && dist > 1) {
            bufferPressed = true;
            return { jump: true };
          }
          if (bufferPressed && bufferAirFrames < 10) {
            bufferAirFrames++;
            return { jump: true };
          }
        } else if (bufferPressed && player.vy < 0) {
          return { jump: true };
        }
        return {};
      },
      afterStep: (f, { player, extra }) => {
        if (bufferPressed && player.vy < -250 && !extra.custom.bufferedRejump) {
          extra.custom.bufferedRejump = true;
          extra.custom.rejumpFrame = f;
        }
      },
    }),
  );

  // 5. Variable jump release (short tap vs full hold compared inline)
  const shortJump = await runScenario({
    id: 'variable_jump_short_tap',
    description: 'Short 4-frame jump tap triggers jump cut (JUMP_CUT_FACTOR = 0.45).',
    level: makeBaseLevel('trace_var_jump_short'),
    totalFrames: 60,
    inputAt: (f) => ({ jump: f < 4 }),
  });
  const fullJump = await runScenario({
    id: 'variable_jump_full_hold',
    description: 'Sustained 28-frame jump hold reaches full jump apex.',
    level: makeBaseLevel('trace_var_jump_full'),
    totalFrames: 60,
    inputAt: (f) => ({ jump: f < 28 }),
  });
  shortJump.summary.fullHoldMinY = fullJump.summary.minY;
  shortJump.summary.heightDeltaPx = q(shortJump.summary.minY - fullJump.summary.minY);
  scenarios.push(shortJump);

  // 6. Corner-slip forgiving upward graze under solid overhead corner
  scenarios.push(
    await runScenario({
      id: 'corner_slip',
      description: 'Jump upward grazing outer ~5px left corner of an overhead solid block to verify upward corner-slip preservation.',
      level: makeBaseLevel('trace_corner_slip', {
        player_start_x: 28,
      }),
      extraBoxes: [
        {
          id: 'overhead_solid',
          cx: q(wx(80)),
          cy: q(wy(208)),
          cz: FRONT_LANE_Z,
          hx: q(24 / TILE_SIZE),
          hy: q(8 / TILE_SIZE),
          hz: 0.54,
          layer: LAYER_TERRAIN_SOLID,
        },
      ],
      totalFrames: 40,
      setup: ({ player }) => {
        // Mango center at 51.5px -> right edge ~61.1px, overlapping block left (56px) by ~5.1px <= CORNER_SLIP_MAX_PX
        player.wx = 51.5 - PLAYER_FRAME_W * 0.5;
        player.wy = FLOOR_Y - PLAYER_FRAME_H + PLAYER_FLOOR_SINK;
        player.vx = 0;
        player.vy = 0;
        player.onGround = true;
        player.wasOnGround = true;
      },
      inputAt: (f) => ({ jump: f < 16 }),
      afterStep: (_f, { player, extra }) => {
        if (player.lastCornerSlipDir !== 0 && !extra.custom.slippedDir) {
          extra.custom.slippedDir = player.lastCornerSlipDir;
          extra.custom.slippedFrame = _f;
        }
      },
    }),
  );

  // 7. Wall slide & wall jump on tall terrace wall
  let sawWallSlide = false;
  let wallJumpAt = -1;
  scenarios.push(
    await runScenario({
      id: 'wall_slide_and_wall_jump',
      description: 'Jump into tall height-4 terrace wall, hold toward wall while descending to wall-slide, then wall-jump away.',
      level: makeBaseLevel('trace_wall_slide_jump', {
        player_start_x: 180,
        platforms: [{ x: 256, tile_height: 4, tile_width: 2, surface: 'terrace' }],
      }),
      totalFrames: 85,
      setup: ({ player }) => {
        sawWallSlide = false;
        wallJumpAt = -1;
        player.wx = 228;
        player.wy = FLOOR_Y - 120;
        player.vx = 90;
        player.vy = 40;
        player.onGround = false;
        player.wasOnGround = false;
        player.coyoteTimer = 0;
      },
      inputAt: (f, { player }) => {
        if (player.wallSlideDir !== 0 && !sawWallSlide) {
          sawWallSlide = true;
          wallJumpAt = f + 12;
        }
        if (wallJumpAt >= 0 && f >= wallJumpAt && f < wallJumpAt + 10) {
          return { left: true, jump: true };
        }
        if (wallJumpAt >= 0 && f >= wallJumpAt + 10) {
          return { left: true };
        }
        return { right: true };
      },
      afterStep: (f, { player, extra }) => {
        if (wallJumpAt >= 0 && f >= wallJumpAt && player.vx < -100 && !extra.custom.wallKicked) {
          extra.custom.wallKicked = true;
          extra.custom.wallKickFrame = f;
        }
      },
    }),
  );

  // 8. Mantle / vine ledge climb & vault
  scenarios.push(
    await runScenario({
      id: 'mantle_ledge_grab',
      description: 'Grab recessed vine beside a height-2 pillar, climb straight up to the top lip to trigger vine mantle/vault onto the pillar.',
      level: makeBaseLevel('trace_mantle_ledge', {
        player_start_x: 168,
        platforms: [{ x: 200, tile_height: 2, tile_width: 1, surface: 'pillar' }],
        vines: [{ x: 184, y: platformTopY(2), tile_count: 3 }],
      }),
      totalFrames: 95,
      setup: ({ player }) => {
        player.wx = 168;
        player.wy = platformTopY(2) + 28;
        player.vy = 0;
        player.onGround = false;
        player.lastVineMantled = false;
      },
      inputAt: (f) => {
        if (f < 55) return { up: true };
        return {};
      },
      afterStep: (_f, { player, extra }) => {
        if (player.lastVineMantled && !extra.custom.vineMantled) {
          extra.custom.vineMantled = true;
          extra.custom.mantleFrame = _f;
        }
      },
    }),
  );

  // 9. Ground pound double-tap down
  scenarios.push(
    await runScenario({
      id: 'ground_pound',
      description: 'Jump upward, double-tap down mid-air within GP_DOUBLE_TAP_WINDOW to dive and trigger ground-pound landing.',
      level: makeBaseLevel('trace_ground_pound'),
      totalFrames: 65,
      inputAt: (f) => {
        if (f < 14) return { jump: true };
        if (f === 16 || f === 17) return { down: true };
        if (f === 18 || f === 19) return {};
        if (f >= 20 && f <= 26) return { down: true };
        return {};
      },
    }),
  );

  // 10. Bouncepad launch
  scenarios.push(
    await runScenario({
      id: 'bouncepad_launch',
      description: 'Drop onto a high RED bouncepad while holding jump to trigger spring launch boost.',
      level: makeBaseLevel('trace_bouncepad', {
        player_start_x: 200,
        bouncepads_high: [{ x: 200, launch_vy: -560, pad_type: 'RED' }],
      }),
      totalFrames: 55,
      useEntities: true,
      setup: ({ player }) => {
        player.wx = 200;
        player.wy = FLOOR_Y - 72;
        player.vy = 40;
        player.onGround = false;
        player.wasOnGround = false;
      },
      inputAt: () => ({ jump: true }),
    }),
  );

  // 11. Moving platform carry (RAIL float platform)
  let platStartX = 0;
  let platEndX = 0;
  let playerStartCarryX = 0;
  scenarios.push(
    await runScenario({
      id: 'moving_platform_carry',
      description: 'Stand on a horizontally oscillating RAIL float platform and verify player rides cleanly with it.',
      level: makeBaseLevel('trace_moving_platform', {
        player_start_x: 180,
        rails: [{ layout: 'HORIZ', x: 160, y: 184, w: 180, h: 16, end_cap: 1 }],
        float_platforms: [
          { mode: 'RAIL', x: 160, y: 184, tile_count: 4, rail_index: 0, t_offset: 0, speed: 4 },
        ],
      }),
      totalFrames: 60,
      useEntities: true,
      setup: ({ player, entities }) => {
        const fp = entities._floatPlatforms[0];
        platStartX = fp ? fp.x : 160;
        playerStartCarryX = platStartX + 16;
        player.wx = playerStartCarryX;
        player.wy = (fp ? fp.y : 184) - (PLAYER_FRAME_H - PLAYER_FLOOR_SINK) + 2;
        player.vx = 0;
        player.vy = 0;
        player.onGround = true;
        player.wasOnGround = true;
      },
      inputAt: () => ({}),
      afterStep: (f, { player, entities, extra }) => {
        const fp = entities._floatPlatforms[0];
        if (fp) {
          platEndX = fp.x;
          if (f === 59) {
            extra.custom.platformStartX = q(platStartX);
            extra.custom.platformEndX = q(platEndX);
            extra.custom.platformDeltaX = q(platEndX - platStartX);
            extra.custom.playerDeltaX = q(player.wx - playerStartCarryX);
          }
        }
      },
    }),
  );

  // 12. Crumble bridge collapse
  scenarios.push(
    await runScenario({
      id: 'crumble_bridge_collapse',
      description: 'Walk across a multi-brick wooden bridge over a floor gap triggering brick collapse/drop.',
      level: makeBaseLevel('trace_crumble_bridge', {
        player_start_x: 140,
        floor_gaps: [184],
        platforms: [
          { x: 136, tile_height: 2, tile_width: 1, surface: 'pillar' },
          { x: 264, tile_height: 2, tile_width: 1, surface: 'pillar' },
        ],
        bridges: [{ x: 184, y: platformTopY(2), brick_count: 5 }],
      }),
      totalFrames: 95,
      useEntities: true,
      setup: ({ player }) => {
        player.wx = 148;
        player.wy = platformTopY(2) - (PLAYER_FRAME_H - PLAYER_FLOOR_SINK) + 1;
        player.vx = 0;
        player.vy = 0;
        player.onGround = true;
        player.wasOnGround = true;
        player._activeLaneZ = PILLAR_TOP_Z;
        player._currentZ = PILLAR_TOP_Z;
      },
      inputAt: (f) => ({ right: f < 30, run: f < 16 }),
    }),
  );

  // 13. P-Switch toggle (channel 1 reveal / channel 2 hide)
  scenarios.push(
    await runScenario({
      id: 'p_switch_toggle',
      description: 'Walk across a blue clay P-Switch toggling channel 1/2 platforms and starting the countdown timer.',
      level: makeBaseLevel('trace_p_switch', {
        player_start_x: 64,
        p_switches: [{ x: 112, y: FLOOR_Y - 20, duration: 5, channel: 1 }],
        float_platforms: [
          { mode: 'STATIC', x: 220, y: 188, tile_count: 3, rail_index: 0, t_offset: 0, speed: 0, channel: 1 },
          { mode: 'STATIC', x: 320, y: 188, tile_count: 3, rail_index: 0, t_offset: 0, speed: 0, channel: 2 },
        ],
      }),
      totalFrames: 50,
      useEntities: true,
      inputAt: (f) => ({ right: f < 32 }),
      afterStep: (f, { entities, extra }) => {
        if (f === 49) {
          extra.custom.ch1VisibleEnd = Boolean(entities._floatPlatforms[0]?.pSwitchSolid);
          extra.custom.ch2VisibleEnd = Boolean(entities._floatPlatforms[1]?.pSwitchSolid);
          extra.custom.pSwitchRemainingEnd = q(entities.getPSwitchRemainingSec?.() ?? 0);
        }
      },
    }),
  );

  // 14. Key collection & Goal unlock
  scenarios.push(
    await runScenario({
      id: 'key_door_unlock',
      description: 'Run into a Golden Key to collect it and unlock a Key-gated Goal Star.',
      level: makeBaseLevel('trace_key_unlock', {
        player_start_x: 64,
        keys: [{ x: 120, y: FLOOR_Y - 32 }],
        last_star: { x: 280, y: FLOOR_Y - 40 },
      }),
      totalFrames: 45,
      useEntities: true,
      inputAt: (f) => ({ right: f < 30 }),
      afterStep: (f, { entities, extra }) => {
        if (f === 44) {
          const total = entities.getTotalKeys?.() ?? 0;
          const collected = entities.getKeysCollected?.() ?? 0;
          extra.custom.keysTotal = total;
          extra.custom.keysCollected = collected;
          extra.custom.goalUnlocked = total > 0 && collected >= total;
        }
      },
    }),
  );

  // 15. Wind force volume push
  const windCalm = await runScenario({
    id: 'wind_force_calm_baseline',
    description: 'Baseline idle/jump with zero wind force.',
    level: makeBaseLevel('trace_wind_calm', { player_start_x: 120 }),
    totalFrames: 45,
    inputAt: (f) => ({ jump: f < 10 }),
  });
  const windPush = await runScenario({
    id: 'wind_force',
    description: 'Jump inside a positive horizontal wind zone (force_x = 180) and measure drift vs calm baseline.',
    level: makeBaseLevel('trace_wind_push', {
      player_start_x: 120,
      zones: [{ kind: 'wind', x: 60, y: 0, w: 400, h: 300, force_x: 180, force_y: 0 }],
    }),
    totalFrames: 45,
    inputAt: (f) => ({ jump: f < 10 }),
  });
  windPush.summary.calmFinalX = windCalm.summary.finalX;
  windPush.summary.windDeltaX = q(windPush.summary.finalX - windCalm.summary.finalX);
  scenarios.push(windPush);

  // 16. Ice traction (pure friction slide from identical vx=200 vs grass) + Fluid hazard entry
  const grassSlide = await runScenario({
    id: 'grass_traction_baseline',
    description: 'Coast to stop from vx=200 on grass surface (1.0x friction) for ice comparison.',
    level: makeBaseLevel('trace_grass_slide', { player_start_x: 80 }),
    totalFrames: 90,
    setup: ({ player }) => {
      player.vx = 200;
      player.onGround = true;
      player.wasOnGround = true;
    },
    inputAt: () => ({}),
  });
  const iceLevel = makeBaseLevel('trace_ice_traction', {
    player_start_x: 80,
    platforms: [{ x: 48, tile_height: 1, tile_width: 12, surface: 'terrace', material: 'ice' }],
  });
  const iceTopY = platformTopY(1);
  const iceSlide = await runScenario({
    id: 'ice_traction_and_fluid_hazard',
    description: 'Coast to stop from vx=200 on Glacier Ice terrace (0.22x friction) proving extended ice slide distance vs grass.',
    level: iceLevel,
    totalFrames: 90,
    setup: ({ player }) => {
      player.wx = 80;
      player.wy = iceTopY - (PLAYER_FRAME_H - PLAYER_FLOOR_SINK);
      player.vx = 200;
      player.onGround = true;
      player.wasOnGround = true;
      player._groundedSurface = 'ice';
    },
    inputAt: () => ({}),
  });
  // Companion lava/water fluid hazard check inside the same fixture
  const waterHazard = await runScenario({
    id: 'fluid_hazard_water_entry',
    description: 'Walk off floor gap edge into water fluid hazard verifying splash & gap-fall callbacks.',
    level: makeBaseLevel('trace_water_hazard', {
      fluid: 'water',
      player_start_x: 150,
      floor_gaps: [184],
    }),
    totalFrames: 75,
    inputAt: () => ({ right: true }),
  });
  const lavaHazard = await runScenario({
    id: 'fluid_hazard_lava_entry',
    description: 'Walk into lava gap hazard verifying onLavaSear callback fires.',
    level: makeBaseLevel('trace_lava_hazard', {
      biome: 'magma_basalt',
      fluid: 'lava',
      player_start_x: 150,
      floor_gaps: [184],
    }),
    totalFrames: 75,
    inputAt: () => ({ right: true }),
  });
  iceSlide.summary.grassFinalX = grassSlide.summary.finalX;
  iceSlide.summary.iceSlideBonusPx = q(iceSlide.summary.finalX - grassSlide.summary.finalX);
  iceSlide.summary.waterSplashCount = waterHazard.summary.splashCount;
  iceSlide.summary.waterFellCount = waterHazard.summary.fellCount;
  iceSlide.summary.lavaSearCount = lavaHazard.summary.lavaSearCount;
  scenarios.push(iceSlide);
  scenarios.push(waterHazard);
  scenarios.push(lavaHazard);

  return {
    schemaVersion: 1,
    fixedDt: q(FIXED_DT),
    constants: {
      TILE_SIZE,
      GAME_W,
      GAME_H,
      FLOOR_Y,
      FLOOR_GAP_W,
      PLAYER_FRAME_W,
      PLAYER_FRAME_H,
      PLAYER_PHYS_PAD_X,
      PLAYER_PHYS_PAD_TOP,
      PLAYER_FLOOR_SINK,
      GRAVITY,
      JUMP_VY,
      JUMP_CUT_FACTOR,
      COYOTE_TIME,
      JUMP_BUFFER_TIME,
      FLOAT_PLATFORM_STICK_TOL,
      APEX_VY_THRESHOLD,
      APEX_GRAVITY_MULT,
      APEX_AIR_ACCEL_MULT,
      FALL_GRAVITY_MULT,
      MAX_FALL_SPEED,
      FAST_FALL_GRAVITY_MULT,
      FAST_FALL_MAX_SPEED,
      FAST_FALL_INIT_VY,
      GP_DOUBLE_TAP_WINDOW,
      LEDGE_AUTO_VAULT_TOL_PX,
      SKID_SPEED_THRESHOLD,
      ROLL_DURATION,
      ROLL_COOLDOWN,
      ROLL_BURST_SPEED,
      ROLL_MIN_MOVE_SPEED: 55,
      ROLL_JUMP_SPEED_MULT,
      ROLL_COYOTE_WINDOW,
      SPRING_HOLD_BOOST,
      SPRING_FAST_FALL_BOOST,
      SPRING_GROUND_POUND_BOOST,
      VINE_MANTLE_VAULT_VY,
      SIDE_FLIP_VY_MULT,
      CROUCH_MAX_SPEED,
      BACKFLIP_VY_MULT,
      BACKFLIP_HORIZ_SPEED,
      WALL_SLIDE_MAX_VY,
      WALL_COYOTE_TIME,
      WALL_JUMP_VX,
      WALL_JUMP_VY,
      WALL_JUMP_KICK_LOCK,
      WATER_SKIM_WINDOW,
      WATER_SKIM_VY,
      CLIMB_SPEED,
      CLIMB_H_SPEED,
      ACTOR_Z,
      FRONT_LANE_Z,
      PILLAR_Z_CENTER,
      PILLAR_HALF_Z,
      PILLAR_VISUAL_FRONT_Z,
      PILLAR_TOP_Z,
      VINE_ROPE_FRONT_Z,
      PLAYER_CLIMB_Z,
      LADDER_FRONT_Z,
      PLAYER_WALL_HALF_W,
      PLAYER_FOOT_HALF_W,
      PLAYER_COLLIDER_HZ,
      CORNER_SLIP_MAX_PX,
      PLATFORM_LIP_PAD_X,
      DEFAULT_PHYSICS: {
        walk_max_speed: 100,
        run_max_speed: 250,
        walk_ground_accel: 750,
        run_ground_accel: 600,
        ground_friction: 550,
        ground_counter_accel: 100,
        air_accel_walk: 350,
        air_accel_run: 180,
        air_friction: 80,
      },
      SURFACE_PHYSICS,
    },
    scenarioCount: scenarios.length,
    scenarios,
  };
}

/** Build Phase 1 Fixture #3: Stage 1-1 visual parity spec for Phase 2 Kill/Go Gate. */
export function buildWorld1RenderParitySpec() {
  const models = collectFilesRecursive(path.join(REPO_ROOT, 'public/models'), '.glb');
  const textures = collectFilesRecursive(path.join(REPO_ROOT, 'public/textures'), '.webp');
  const audioOgg = collectFilesRecursive(path.join(REPO_ROOT, 'public/audio'), '.ogg');
  const meadow = BIOME_THEMES.sunpetal_meadow;

  return {
    schemaVersion: 1,
    stage: {
      id: WORLD1_PHASE_1.id,
      phaseCode: WORLD1_PHASE_1.phaseCode,
      name: WORLD1_PHASE_1.name,
      biome: 'sunpetal_meadow',
      fluid: 'water',
      defaultLighting: WORLD1_PHASE_1.defaultLighting,
      screenCount: WORLD1_PHASE_1.screen_count,
      worldWidthPx: worldWidthPx(WORLD1_PHASE_1),
      floorY: FLOOR_Y,
      floorGapWidthPx: FLOOR_GAP_W,
      tileSizePx: TILE_SIZE,
      maxFluidGaps: MAX_FLUID_GAPS,
      entityCounts: countLevelEntities(WORLD1_PHASE_1),
    },
    camera: {
      fovDeg: DESKTOP_FOV,
      baseOffsetY: BASE_CAM_OFFSET_Y,
      baseOffsetZ: BASE_CAM_OFFSET_Z,
      baseTargetY: BASE_TARGET_Y,
      liveYawDeg: LIVE_CAM_YAW_DEG,
      conceptYawDeg: CONCEPT_CAM_YAW_DEG,
      focusZ: DEFAULT_ACTOR_FOCUS_Z,
      nearClip: 0.1,
      farClip: 180.0,
    },
    lighting: {
      activePreset: 'sunny',
      sunny: LIGHTING_PRESETS.sunny,
      allPresets: LIGHTING_PRESETS,
    },
    quality: {
      referenceTier: 'high',
      profile: QUALITY_PROFILES.high,
      cascadeFrustum: computeCascadeFrustumSpec('high'),
      composer: COMPOSER_QUALITY.high,
      allProfiles: QUALITY_PROFILES,
    },
    biome: meadow,
    surfacePhysics: SURFACE_PHYSICS,
    assets: {
      modelCount: models.length,
      models,
      textureCount: textures.length,
      textures,
      world1Audio: {
        bgmStems: meadow.audio.bgmStems,
        ambienceStem: meadow.audio.ambienceStem,
        availableOggCount: audioOgg.length,
        codecNote: 'Web .ogg assets are Ogg Opus (48 kHz stereo); Fletch native uses MP3 or QOA/Vorbis.',
      },
    },
    referencePoses: WORLD1_PARITY_POSES,
  };
}

/** Build Phase 1 Fixture #4: creatorAuth, QR, pacing/reachability, shareCard, cloud merge, and steamProgress. */
export async function buildCreatorQrPacingParityFixture(stages35Input) {
  const stages35 = stages35Input ?? (await buildStages35Fixture());
  const w1p1Entry = stages35.stages.find((s) => s.id === 'w1_p1');
  if (!w1p1Entry) throw new Error('Missing w1_p1 in stages_35');

  // 1. creatorAuth deterministic vectors inside isolated in-memory bridge
  const authMem = makeIsolatedMemoryBridge();
  let creatorAuth;
  setPlatformBridgeForTest(authMem.bridge);
  try {
    authMem.bridge.removeStorageSync(CREATOR_VAULT_STORAGE_KEY);
    const shaInputs = ['', 'abc', 'smw-creator-v1:smwk_golden_test_key_01'];
    const sha256Vectors = shaInputs.map((input) => ({
      input,
      digestHex: sha256Hex(input),
    }));

    const sealKeys = [
      'smwk_golden_test_key_01',
      'smwk_golden_test_key_02',
      'smwk_mango_studio_2026',
    ];
    const sealVectors = sealKeys.map((editKey) => {
      const seal = computeCreatorSeal(editKey);
      return { editKey, seal, valid: isValidCreatorSeal(seal) };
    });
    const invalidSeals = ['', '1234', 'zzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzz', '0123456789abcdef0123456789abcde'].map(
      (seal) => ({ seal, valid: isValidCreatorSeal(seal) }),
    );

    const urlVectors = [
      'https://jonathanperis.dev/super-mango-whimsy/?level=abc&editKey=smwk_q1',
      'https://jonathanperis.dev/super-mango-whimsy/#editKey=smwk_h1',
      'https://jonathanperis.dev/super-mango-whimsy/#?level=abc&editKey=smwk_hq1',
      'https://jonathanperis.dev/super-mango-whimsy/?EDITKEY=smwk_mc1',
      'https://jonathanperis.dev/super-mango-whimsy/?level=abc',
    ].map((url) => ({ url, extracted: extractEditKeyFromUrl(url) }));

    const primarySeal = sealVectors[0].seal;
    const secondarySeal = sealVectors[1].seal;
    const ownershipCases = [
      { id: 'unsealed', result: verifyCreatorOwnership(undefined, null) },
      { id: 'matching_key', result: verifyCreatorOwnership(primarySeal, sealKeys[0]) },
      { id: 'vault_lookup', result: verifyCreatorOwnership(primarySeal, null) },
      { id: 'wrong_key_other_seal', result: verifyCreatorOwnership(secondarySeal, sealKeys[0]) },
    ];
    authMem.bridge.removeStorageSync(CREATOR_VAULT_STORAGE_KEY);
    creatorAuth = {
      sha256Vectors,
      sealVectors,
      invalidSeals,
      urlVectors,
      ownershipCases,
    };
  } finally {
    resetPlatformBridge();
  }

  // 2. ISO/IEC 18004 QR code golden matrices (short URL, medium smw1z., long 20-stage smwp1z., + overflow boundary)
  const twentyStages = [];
  for (let i = 0; i < 20; i++) {
    const b = createBlankLevel();
    b.id = `qr_pack_s${i + 1}`;
    b.name = `QR Stage ${i + 1}`;
    b.coins = Array.from({ length: 8 }, (_v, j) => ({ x: 140 + j * 48 + i * 7, y: 180 - (j % 3) * 16 }));
    b.platforms = [{ x: 180 + i * 19, tile_width: 2 + (i % 3), tile_height: 1 + (i % 2), surface: 'terrace' }];
    twentyStages.push(b);
  }
  const long20Pack = normalizeCoursePack({
    id: 'parity_qr_20',
    title: 'QR 20-Stage Anthology',
    author: 'Mango',
    stages: twentyStages,
    createdAt: PACK_FIXED_TS,
    updatedAt: PACK_FIXED_TS,
  });
  const long20Smwp1z = await encodePackShareCode(long20Pack);

  const qrPayloads = [
    { id: 'short_stage_url', text: 'https://jonathanperis.dev/super-mango-whimsy/?stage=1-1', expectNull: false },
    { id: 'medium_smw1z_url', text: `https://jonathanperis.dev/super-mango-whimsy/?level=${w1p1Entry.smw1z}`, expectNull: false },
    { id: 'long_20stage_smwp1z_url', text: `https://jonathanperis.dev/super-mango-whimsy/?pack=${long20Smwp1z}`, expectNull: false },
    { id: 'overflow_5stage_campaign_url', text: `https://jonathanperis.dev/super-mango-whimsy/?pack=${stages35.samplePack.smwp1z}`, expectNull: true },
  ];
  const qrMatrices = qrPayloads.map(({ id, text, expectNull }) => {
    const res = encodeQrMatrix(text);
    if (expectNull) {
      if (res !== null) throw new Error(`Expected null QR overflow result for ${id} (${text.length} chars)`);
      return {
        id,
        byteLength: new TextEncoder().encode(text).length,
        overflow: true,
        version: null,
        size: null,
        mask: null,
        darkModuleCount: null,
        matrixFnv1a64: null,
      };
    }
    if (!res) throw new Error(`QR encoding returned null for ${id} (${text.length} chars)`);
    const packed = new Uint8Array(res.size * res.size);
    let darkModuleCount = 0;
    for (let y = 0; y < res.size; y++) {
      for (let x = 0; x < res.size; x++) {
        const bit = res.modules[y][x] ? 1 : 0;
        packed[y * res.size + x] = bit;
        darkModuleCount += bit;
      }
    }
    return {
      id,
      byteLength: res.byteLength,
      overflow: false,
      version: res.version,
      size: res.size,
      mask: res.mask,
      darkModuleCount,
      matrixFnv1a64: fnv1a64BytesHex(packed),
    };
  });

  // 3. Pacing curve + reachability audit across all 35 campaign stages + 2 synthetic negatives
  const campaignResults = ALL_CAMPAIGN_STAGES.map((raw) => {
    const lvl = normalizeLevelData(raw);
    const pacing = analyzePacingByScreen(lvl);
    const findings = auditLevelReachability(lvl);
    const errorCount = findings.filter((f) => f.severity === 'error').length;
    const warnCount = findings.filter((f) => f.severity === 'warn').length;
    return {
      id: lvl.id,
      phaseCode: lvl.phaseCode ?? lvl.id,
      screenCount: pacing.length,
      intensities: pacing.map((p) => p.intensity),
      errorCount,
      warnCount,
      findings,
    };
  });
  const totalCampaignErrors = campaignResults.reduce((acc, r) => acc + r.errorCount, 0);

  const syntheticGapLevel = createBlankLevel();
  syntheticGapLevel.id = 'synthetic_impossible_gap';
  syntheticGapLevel.name = 'Synthetic Impossible Gap';
  syntheticGapLevel.screen_count = 2;
  syntheticGapLevel.floor_gaps = [320, 384, 448, 512, 576, 640];
  const syntheticGapFindings = auditLevelReachability(syntheticGapLevel);

  const syntheticCliffLevel = createBlankLevel();
  syntheticCliffLevel.id = 'synthetic_impossible_cliff';
  syntheticCliffLevel.name = 'Synthetic Impossible Cliff';
  syntheticCliffLevel.screen_count = 2;
  syntheticCliffLevel.platforms = [
    { x: 400, tile_width: 3, tile_height: 4, surface: 'terrace' },
  ];
  const syntheticCliffFindings = auditLevelReachability(syntheticCliffLevel);

  const pacingAndReachability = {
    campaignStageCount: campaignResults.length,
    totalCampaignErrors,
    campaignFnv1a64: fnv1a64Hex(JSON.stringify(campaignResults)),
    campaign: campaignResults,
    syntheticNegatives: [
      {
        id: 'synthetic_impossible_gap',
        floor_gaps: syntheticGapLevel.floor_gaps,
        findings: syntheticGapFindings,
      },
      {
        id: 'synthetic_impossible_cliff',
        platforms: syntheticCliffLevel.platforms,
        findings: syntheticCliffFindings,
      },
    ],
  };

  // 4. Share Card metadata across all 5 lighting moods + all physics presets
  const moodOrder = ['sunny', 'misty_dawn', 'golden_hour', 'twilight_dusk', 'alpenglow_sunset'];
  const shareCardMoods = moodOrder.map((moodId) => {
    const clone = { ...normalizeLevelData(WORLD1_PHASE_1), defaultLighting: moodId };
    const analytics = computeCourseAnalytics(clone);
    return {
      moodId,
      verified: moodId === 'sunny',
      metadata: buildShareCardMetadata(clone, analytics, moodId === 'sunny'),
    };
  });
  const physicsPresetChecks = [
    ...PHYSICS_PRESETS.map((p) => ({
      inputId: p.id,
      detected: detectPhysicsPreset(p.values),
    })),
    {
      inputId: 'custom_override',
      detected: detectPhysicsPreset({ run_max_speed: 311, ground_friction: 422 }),
    },
  ];

  // 5. cloudStore.cjs per-key timestamp merge & corrupt fallback + steamProgress transitions
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'smw-parity-cloud-'));
  let cloudMerge;
  try {
    // Case A: PC vs Steam Deck newer-wins per-key merge
    const dirA = path.join(tmpRoot, 'merge');
    fs.mkdirSync(dirA, { recursive: true });
    fs.writeFileSync(
      path.join(dirA, 'storage.json'),
      JSON.stringify({
        _meta: {
          version: 2,
          updatedAt: 2000,
          keys: { k_local_newer: 2000, k_remote_newer: 1000 },
        },
        k_local_newer: 'pc_v2',
        k_remote_newer: 'pc_old',
      }),
      'utf8',
    );
    const remoteEnvelopeA = JSON.stringify({
      _meta: {
        version: 2,
        updatedAt: 3000,
        keys: { k_local_newer: 1500, k_remote_newer: 3000, k_remote_only: 2500 },
      },
      k_local_newer: 'deck_old',
      k_remote_newer: 'deck_v3',
      k_remote_only: 'deck_only',
    });
    const mockSteamA = {
      isSteamActive: () => true,
      cloudRead: () => remoteEnvelopeA,
      cloudWrite: () => true,
      cloudListFiles: () => [],
    };
    const storeA = createCloudStore({
      baseDir: dirA,
      steamBridge: mockSteamA,
      localDebounceMs: 0,
      cloudDebounceMs: 0,
    });
    const mergedA = storeA.loadAllSync();

    // Case B: corrupt local file without clobbering remote cloud
    const dirB = path.join(tmpRoot, 'corrupt');
    fs.mkdirSync(dirB, { recursive: true });
    fs.writeFileSync(path.join(dirB, 'storage.json'), '{corrupt', 'utf8');
    let remoteWritesB = 0;
    const mockSteamB = {
      isSteamActive: () => true,
      cloudRead: () => null,
      cloudWrite: () => {
        remoteWritesB++;
        return true;
      },
      cloudListFiles: () => [],
    };
    const storeB = createCloudStore({
      baseDir: dirB,
      steamBridge: mockSteamB,
      localDebounceMs: 0,
      cloudDebounceMs: 0,
    });
    const mergedB = storeB.loadAllSync();
    const flushedB = await storeB.flushCloud();
    const backupCreated = fs.readdirSync(dirB).some((n) => n.startsWith('storage.json.corrupt.'));

    cloudMerge = {
      cases: [
        {
          id: 'pc_vs_deck_newer_wins',
          mergedKeys: {
            k_local_newer: mergedA.k_local_newer,
            k_remote_newer: mergedA.k_remote_newer,
            k_remote_only: mergedA.k_remote_only,
          },
        },
        {
          id: 'corrupt_local_protects_cloud',
          mergedKeyCount: Object.keys(mergedB).length,
          flushCloudReturned: flushedB,
          remoteWrites: remoteWritesB,
          backupCreated,
        },
      ],
    };
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }

  const progMem = makeIsolatedMemoryBridge();
  let steamProgress;
  setPlatformBridgeForTest(progMem.bridge);
  resetSteamProgressForTest();
  try {
    progMem.bridge.removeStorageSync('smw_steam_progress_v1');
    const step1 = recordStageClear({
      stageId: 'w1_p1',
      phaseCode: '1-1',
      worldNumber: 1,
      rank: 'S',
      noDamage: true,
      underPar: true,
      allWonderCoins: true,
      hasWonderSeed: true,
      usedKey: true,
      usedPSwitch: true,
    });
    recordCoinCollected(10);
    recordWonderCoinCollected();
    recordWonderSeedCollected();
    recordEnemyStomped();
    recordKeyCollected();
    recordPSwitchActivated();
    const step2 = recordStudioSave({
      atmosphere: { skyTopHex: '#112233' },
      keys: [{ x: 100, y: 100 }],
    });
    const step3 = recordStudioVerified({
      atmosphere: { skyTopHex: '#112233' },
      keys: [{ x: 100, y: 100 }],
    });
    const step4 = recordPackCreated(20);
    const step5 = recordWorkshopPublished('pack', 20);
    const step6 = recordWorkshopRemixed();
    const step7 = recordStageClear({
      stageId: 'w7_p5',
      phaseCode: '7-5',
      worldNumber: 7,
      rank: 'A',
      noDamage: false,
      underPar: false,
      allWonderCoins: false,
      hasWonderSeed: false,
    });
    const finalSnapshot = getSteamProgressSnapshot();
    const statTotals = {};
    for (const d of progMem.statDeltas) {
      statTotals[d.name] = (statTotals[d.name] ?? 0) + d.delta;
    }
    steamProgress = {
      achievementCount: STEAM_ACHIEVEMENTS.length,
      statCount: STEAM_STATS.length,
      achievements: STEAM_ACHIEVEMENTS,
      stats: STEAM_STATS,
      transitions: [
        { step: 'clear_1_1_perfect', newlyUnlocked: step1 },
        { step: 'studio_save_atm_keys', newlyUnlocked: step2 },
        { step: 'studio_verified', newlyUnlocked: step3 },
        { step: 'pack_created_20', newlyUnlocked: step4 },
        { step: 'workshop_published_pack_20', newlyUnlocked: step5 },
        { step: 'workshop_remixed', newlyUnlocked: step6 },
        { step: 'clear_7_5_finale', newlyUnlocked: step7 },
      ],
      statTotals,
      finalSnapshot,
    };
  } finally {
    resetSteamProgressForTest();
    resetPlatformBridge();
  }

  return {
    schemaVersion: 1,
    creatorAuth,
    qr: {
      payloadCount: qrMatrices.length,
      matrices: qrMatrices,
    },
    pacingAndReachability,
    shareCard: {
      moodCount: shareCardMoods.length,
      moods: shareCardMoods,
      physicsPresetChecks,
    },
    cloudMergeAndSteamProgress: {
      cloudMerge,
      steamProgress,
    },
  };
}

/** Build Phase 1 Fixture #5: 7 biomes, interactionField, localLights, and 50-stem audio inventory. */
export function buildWorldBiomesAndSystemsParityFixture() {
  // 1. All 7 biomes, 10 surface materials, and 5 lighting presets
  const biomes = VALID_BIOME_IDS.map((id) => BIOME_THEMES[id]);
  const surfaces = VALID_SURFACE_MATERIALS.map((id) => SURFACE_PHYSICS[id]);

  // 2. WorldInteractionField deterministic stamp + scroll + decay trace
  const field = new WorldInteractionField();
  let interactionField;
  try {
    field.setBiome('frostbite_glacier');
    field.stampPlayer(0.0, 1.0, 0.0, 1.2, 0.8, 0.0, FIXED_DT);
    const snap1 = {
      step: 'stamp_origin',
      windowMinX: q(field.getWindowMinX()),
      sampleOrigin: field.sampleAtWorld(0.0, 0.0),
      bufferFnv1a64: fnv1a64BytesHex(field.texture.image.data),
    };

    field.stampPlayer(1.5, 1.0, 0.0, 1.6, 1.2, 0.0, FIXED_DT);
    const snap2 = {
      step: 'stamp_scroll_1_5',
      windowMinX: q(field.getWindowMinX()),
      sample1_5: field.sampleAtWorld(1.5, 0.0),
      bufferFnv1a64: fnv1a64BytesHex(field.texture.image.data),
    };

    field.stampImpulse(2.0, 0.0, 2.6, 1.0, false);
    const snap3 = {
      step: 'stamp_impulse_2_0',
      windowMinX: q(field.getWindowMinX()),
      sample2_0: field.sampleAtWorld(2.0, 0.0),
      sample2_8: field.sampleAtWorld(2.8, 0.0),
      bufferFnv1a64: fnv1a64BytesHex(field.texture.image.data),
    };

    field.stepDecay(0.5);
    field.stepDecay(0.5);
    const snap4 = {
      step: 'decay_1s',
      windowMinX: q(field.getWindowMinX()),
      sample2_0: field.sampleAtWorld(2.0, 0.0),
      bufferFnv1a64: fnv1a64BytesHex(field.texture.image.data),
    };

    interactionField = {
      width: INTERACTION_FIELD_W,
      height: INTERACTION_FIELD_H,
      spanX: INTERACTION_SPAN_X,
      spanZ: INTERACTION_SPAN_Z,
      biomeKindFrostbite: field.biomeKindUniform.value,
      steps: [snap1, snap2, snap3, snap4],
    };
  } finally {
    field.dispose();
  }

  // 3. LocalLightManager 28-light deterministic clustering + hero-4 + nearest-12 culling
  const lm = new LocalLightManager();
  let localLights;
  try {
    const testLights = [];
    for (let i = 0; i < 28; i++) {
      const x = q(1.0 + i * 1.55);
      const isHero = i % 5 === 0;
      const palette = ['#ff9b42', '#ff5a36', '#72e2ff', '#ffe27a'];
      testLights.push({
        id: `light_${i}`,
        x,
        y: q(1.6 + (i % 3) * 0.8),
        z: q((i % 2 === 0 ? 1 : -1) * 0.45),
        radius: q(3.8 + (i % 4) * 0.9),
        color: palette[i % palette.length],
        intensity: q(1.4 + (i % 5) * 0.35),
        flickerAmp: isHero ? 0.12 : 0.0,
        flickerFreq: 4.0,
        phase: q(i * 0.73),
        priority: isHero ? 10 : 2 + (i % 3),
        heroShadow: isHero,
      });
    }
    const activeCount = lm.setLights(testLights, -2.0, 48.0);
    const sampleBins = [4, 16, 32, 48].map((bin) => ({
      bin,
      count: lm.getClusterBinCount(bin),
      indices: lm.getClusterBinIndices(bin),
    }));

    const captureFocus = (focusX, timeSec) => {
      lm.update(timeSec, focusX);
      const heroSlots = [];
      for (let s = 0; s < HERO_LIGHT_SLOTS; s++) {
        const pr = lm.heroPosRadius[s];
        const ci = lm.heroColorIntensity[s];
        heroSlots.push({
          slot: s,
          x: q(pr.x),
          y: q(pr.y),
          z: q(pr.z),
          radius: q(pr.w),
          r: q(ci.x),
          g: q(ci.y),
          b: q(ci.z),
          intensity: q(ci.w),
        });
      }
      // Nearest-12 culled X-window selection matching Fletch's 4+12=16 ExtraLights3D rig
      const nearest12 = [...testLights]
        .map((l) => ({ ...l, distX: q(Math.abs(l.x - focusX)) }))
        .sort((a, b) => a.distX - b.distX || b.priority - a.priority)
        .slice(0, 12)
        .map((l) => ({ id: l.id, x: l.x, distX: l.distX, priority: l.priority }));
      return {
        focusX,
        timeSec,
        activeHeroCount: lm.getActiveHeroLights(),
        heroSlots,
        nearest12,
      };
    };

    localLights = {
      constants: {
        MAX_LOCAL_LIGHTS,
        LIGHT_CLUSTER_BINS,
        MAX_LIGHTS_PER_BIN,
        HERO_LIGHT_SLOTS,
      },
      activeCount,
      sampleBins,
      focusSnapshots: [captureFocus(6.0, 1.25), captureFocus(32.0, 1.25)],
    };
  } finally {
    lm.dispose();
  }

  // 4. AudioManager full 50-stem MP3 inventory, bus routing, surface table, & World 1 mix curve
  const bgmBaseSet = new Set(['bgm_rhythm_bass', 'bgm_melody_flute', 'bgm_sparkle_perc']);
  const loopSet = new Set([...bgmBaseSet, 'amb_meadow_breeze', ...BIOME_AUDIO_STEMS, 'saw_whir']);
  let totalMp3Bytes = 0;
  const stems = [...ALL_AUDIO_STEMS].map((stem) => {
    const absPath = path.join(REPO_ROOT, 'public/audio', `${stem}.mp3`);
    const info = sha256FileHex(absPath);
    totalMp3Bytes += info.bytes;
    const bus = stem.startsWith('bgm_')
      ? 'Music'
      : stem.startsWith('amb_')
        ? 'Ambience'
        : 'Sfx';
    return {
      stem,
      file: `audio/${stem}.mp3`,
      bus,
      loop: loopSet.has(stem),
      isBiomeStem: BIOME_AUDIO_STEMS.includes(stem),
      bytes: info.bytes,
      sha256: info.sha256,
    };
  });

  const surfaceAudioProfile = {
    grass: { step: 'mango_step_grass', land: 'mango_land_grass', rateMul: 1.0, gainMul: 1.0 },
    wood: { step: 'mango_step_wood', land: 'mango_land_wood', rateMul: 1.0, gainMul: 1.0 },
    leaf: { step: 'mango_step_grass', land: 'mango_land_grass', rateMul: 1.06, gainMul: 0.92 },
    stone: { step: 'mango_step_wood', land: 'mango_land_wood', rateMul: 1.18, gainMul: 1.04 },
    brick: { step: 'mango_step_wood', land: 'mango_land_wood', rateMul: 1.24, gainMul: 1.06 },
    starlight: { step: 'mango_step_grass', land: 'mango_land_grass', rateMul: 1.12, gainMul: 0.90 },
    cloud: { step: 'mango_step_grass', land: 'mango_land_grass', rateMul: 0.78, gainMul: 0.76 },
    ice: { step: 'mango_step_wood', land: 'mango_land_wood', rateMul: 1.38, gainMul: 0.94 },
    snow: { step: 'mango_step_grass', land: 'mango_land_grass', rateMul: 0.86, gainMul: 0.88 },
    lava_crust: { step: 'mango_step_wood', land: 'mango_land_wood', rateMul: 0.92, gainMul: 1.06 },
  };

  const evalCurve = (wonderMode) =>
    [0, 0.25, 0.5, 0.75, 1.0].map((x) => {
      const whimsyBoost = wonderMode ? 0.18 : 0.0;
      const bass = q(0.78 + 0.16 * x);
      const flute = q(0.45 + 0.55 * Math.min(1, x * 1.45));
      const sparkleRaw = 0.06 + 0.9 * Math.pow(x, 1.25) + whimsyBoost;
      const sparkle = q(Math.max(0.06, Math.min(1.02, sparkleRaw)));
      return {
        intensity: x,
        playbackRate: wonderMode ? 1.12 : 1.0,
        bgm_rhythm_bass: bass,
        bgm_melody_flute: flute,
        bgm_sparkle_perc: sparkle,
      };
    });

  return {
    schemaVersion: 1,
    biomeCount: biomes.length,
    surfaceCount: surfaces.length,
    biomes,
    surfaces,
    lightingPresets: LIGHTING_PRESETS,
    interactionField,
    localLights,
    audio: {
      baseStemCount: SOUND_STEMS.length,
      biomeStemCount: BIOME_AUDIO_STEMS.length,
      stemCount: stems.length,
      totalMp3Bytes,
      budgetMaxBytes: 2_100_000,
      stems,
      surfaceAudioProfile,
      world1IntensityCurve: {
        normal: evalCurve(false),
        wonder: evalCurve(true),
      },
    },
  };
}

export async function exportAllFixtures() {
  fs.mkdirSync(FIXTURE_DIR, { recursive: true });
  const stages35 = await buildStages35Fixture();
  const physicsTraces = await runPhysicsTraceScenarios();
  const renderSpec = buildWorld1RenderParitySpec();
  const creatorQrPacing = await buildCreatorQrPacingParityFixture(stages35);
  const biomesAndSystems = buildWorldBiomesAndSystemsParityFixture();

  const writeJson = (name, data) => {
    const out = path.join(FIXTURE_DIR, name);
    const json = `${JSON.stringify(data, null, 2)}\n`;
    fs.writeFileSync(out, json, 'utf8');
    return { path: out, bytes: Buffer.byteLength(json, 'utf8') };
  };

  const w1 = writeJson('stages_35.json', stages35);
  const w2 = writeJson('physics_traces_60hz.json', physicsTraces);
  const w3 = writeJson('world1_render_parity_spec.json', renderSpec);
  const w4 = writeJson('creator_qr_pacing_parity.json', creatorQrPacing);
  const w5 = writeJson('world_biomes_and_systems_parity.json', biomesAndSystems);

  return {
    stages35,
    physicsTraces,
    renderSpec,
    creatorQrPacing,
    biomesAndSystems,
    files: [w1, w2, w3, w4, w5],
  };
}

if (import.meta.main) {
  const res = await exportAllFixtures();
  console.log('[parity-kit] Exported fixtures:');
  for (const f of res.files) {
    console.log(`  - ${path.relative(REPO_ROOT, f.path)} (${(f.bytes / 1024).toFixed(1)} KB)`);
  }
  console.log(
    `[parity-kit] Stages=${res.stages35.stageCount} (dynamicHuffman BTYPE=10: ${res.stages35.dynamicHuffmanCount}/${res.stages35.stageCount}), pack BTYPE=${res.stages35.samplePack.smwp1zDeflateBtype}`,
  );
  console.log(
    `[parity-kit] Physics scenarios=${res.physicsTraces.scenarioCount}`,
  );
  for (const sc of res.physicsTraces.scenarios) {
    console.log(`  - ${sc.id}: ${sc.frames.length}f fnv1a64=${sc.fnv1a64}`);
  }
  console.log(
    `[parity-kit] Reachability errors across ${res.creatorQrPacing.pacingAndReachability.campaignStageCount} stages: ${res.creatorQrPacing.pacingAndReachability.totalCampaignErrors}`,
  );
  console.log(
    `[parity-kit] QR payloads=${res.creatorQrPacing.qr.payloadCount}, Achievements=${res.creatorQrPacing.cloudMergeAndSteamProgress.steamProgress.achievementCount}, Stats=${res.creatorQrPacing.cloudMergeAndSteamProgress.steamProgress.statCount}`,
  );
  console.log(
    `[parity-kit] Biomes=${res.biomesAndSystems.biomeCount}, Surfaces=${res.biomesAndSystems.surfaceCount}, MP3 stems=${res.biomesAndSystems.audio.stemCount} (${(res.biomesAndSystems.audio.totalMp3Bytes / 1e6).toFixed(2)} MB)`,
  );
}
