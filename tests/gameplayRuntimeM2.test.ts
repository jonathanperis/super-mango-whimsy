import { describe, expect, test } from 'bun:test';
import * as THREE from 'three';
import { AssetVault } from '../src/core/assetVault';
import { InputController } from '../src/core/input';
import { SandboxEntities } from '../src/gameplay/entities/index';
import { FLOOR_Y, GAME_H } from '../src/level/coordinates';
import { PLAYER_FLOOR_SINK, PLAYER_FRAME_H, PLAYER_FRAME_W, MangoPlayer, HURT_TIME } from '../src/gameplay/player';
const EMPTY_INPUT = { left: false, right: false, up: false, down: false, jump: false, run: false };
import { BOUNCEPAD_SRC_H } from '../src/gameplay/entities/platforms';
import { CREATORS_PLAYGROUND } from '../src/level/creatorsPlayground';
import { PhysicsWorld } from '../src/physics/physicsWorld';
import type { LevelData } from '../src/level/types';

function makeBaseLevel(overrides: Partial<LevelData> = {}): LevelData {
  return {
    ...CREATORS_PLAYGROUND,
    id: 'm2-test-level',
    name: 'M2 Test Level',
    screen_count: 2,
    floor_gaps: [],
    platforms: [],
    float_platforms: [],
    bridges: [],
    bouncepads_small: [],
    bouncepads_medium: [],
    bouncepads_high: [],
    checkpoints: [],
    coins: [],
    star_yellows: [],
    star_greens: [],
    star_reds: [],
    wonder_coins: [],
    wonder_buds: [],
    wonder_flower: null,
    wonder_seed: null,
    spiders: [],
    jumping_spiders: [],
    birds: [],
    faster_birds: [],
    fish: [],
    faster_fish: [],
    spike_rows: [],
    spike_platforms: [],
    spike_blocks: [],
    axe_traps: [],
    circular_saws: [],
    flames: [],
    vines: [],
    ladders: [],
    ropes: [],
    rails: [],
    tracks: [],
    keys: [],
    p_switches: [],
    wires: [],
    ...overrides,
  } as LevelData;
}

describe('Milestone 2 — Gameplay, Physics, Audio & Runtime Correctness', () => {
  test('invisible P-Switch/channel float platforms cannot catch, hold, or shadow Mango', async () => {
    const level = makeBaseLevel({
      float_platforms: [{ x: 160, y: 196, tile_count: 4, mode: 'STATIC', channel: 1 } as any],
    });
    const physics = await PhysicsWorld.create(level);
    const scene = new THREE.Scene();
    const entities = new SandboxEntities(scene, { physics });
    const player = new MangoPlayer(scene, { physics });
    try {
      entities.buildLevel(level);
      player.configureLevel(level);
      const fp = entities.getFloatPlatforms()[0];
      expect(fp.pSwitchSolid).toBe(false);

      player.wx = 192 - PLAYER_FRAME_W * 0.5;
      player.wy = 196 - PLAYER_FRAME_H + PLAYER_FLOOR_SINK - 2;
      player.vy = 180;
      player.onGround = false;
      player.step(1 / 60, EMPTY_INPUT, entities);
      expect(player.landedFpIdx).toBe(-1);
      expect(player.onGround).toBe(false);

      // Even if previously standing on the slab, flipping pSwitchSolid false drops Mango cleanly
      fp.pSwitchSolid = true;
      player.wx = 192 - PLAYER_FRAME_W * 0.5;
      player.wy = 196 - PLAYER_FRAME_H + PLAYER_FLOOR_SINK;
      player.vy = 0;
      player.onGround = true;
      player.landedFpIdx = 0;
      player.prevFpLandedIdx = 0;
      fp.pSwitchSolid = false;
      player.step(1 / 60, EMPTY_INPUT, entities);
      expect(player.landedFpIdx).toBe(-1);
      expect(player.onGround).toBe(false);
    } finally {
      entities.dispose();
      player.dispose();
      physics.dispose();
    }
  });

  test('getActiveEnemiesRemaining excludes unkillable fish/faster_fish', async () => {
    const level = makeBaseLevel({
      floor_gaps: [240],
      spiders: [{ x: 100, y: 244, patrol_x0: 80, patrol_x1: 140 } as any],
      fish: [{ x: 256, y: 260, gap_x: 240 } as any],
      faster_fish: [{ x: 264, y: 260, gap_x: 240 } as any],
    });
    const physics = await PhysicsWorld.create(level);
    const scene = new THREE.Scene();
    const entities = new SandboxEntities(scene, { physics });
    try {
      entities.buildLevel(level);
      expect(entities.getActiveEnemiesRemaining()).toBe(1);
    } finally {
      entities.dispose();
      physics.dispose();
    }
  });

  test('lava sear respects hurtTimer without resetting it on repeat bounces and emits zero missing method calls', async () => {
    const level = makeBaseLevel({
      biome: 'magma_basalt' as any,
      fluid: 'lava' as any,
      floor_gaps: [160],
    });
    const physics = await PhysicsWorld.create(level);
    const scene = new THREE.Scene();
    let searCalls = 0;
    const player = new MangoPlayer(scene, {
      physics,
      callbacks: {
        onLavaSear: () => {
          searCalls += 1;
          return false;
        },
      },
    });
    try {
      player.configureLevel(level);
      player.wx = 176 - PLAYER_FRAME_W * 0.5;
      player.wy = GAME_H - 18;
      player.vy = 100;
      player.step(1 / 60, EMPTY_INPUT, null);
      expect(searCalls).toBe(1);
      expect(player.hurtTimer).toBeLessThanOrEqual(HURT_TIME);
      const afterFirstHurt = player.hurtTimer;

      // Repeat sear inside the hurt grace window must NOT re-fire onLavaSear or reset hurtTimer back to HURT_TIME
      player.hurtTimer = HURT_TIME - 0.1;
      const beforeRepeatHurt = player.hurtTimer;
      player.wx = 176 - PLAYER_FRAME_W * 0.5;
      player.wy = GAME_H - 18;
      player.vy = 100;
      player.step(1 / 60, EMPTY_INPUT, null);
      expect(searCalls).toBe(1);
      expect(player.hurtTimer).toBeLessThanOrEqual(beforeRepeatHurt);
      expect(afterFirstHurt).toBeGreaterThan(0);

      // Direct 2-arg call keeps legacy behavior (sets hurtTimer = HURT_TIME)
      player.hurtTimer = 0;
      player._executeLavaSear(176, 260);
      expect(player.hurtTimer).toBe(HURT_TIME);
    } finally {
      player.dispose();
      physics.dispose();
    }
  });

  test('P-Switch channel 3 reverts on timer expiry and toggle wire flips initial visibility accurately', async () => {
    const level = makeBaseLevel({
      p_switches: [{ uid: 'ps1', x: 100, y: FLOOR_Y - 16, duration: 1.0, channel: 3 } as any],
      float_platforms: [
        { uid: 'fp1', x: 200, y: 196, tile_count: 3, mode: 'STATIC', channel: 3 } as any,
        { uid: 'fp_tog', x: 300, y: 196, tile_count: 3, mode: 'STATIC', channel: 1 } as any,
      ],
      wires: [{ fromUid: 'ps1', toUid: 'fp_tog', action: 'toggle' } as any],
    });
    const physics = await PhysicsWorld.create(level);
    const scene = new THREE.Scene();
    const entities = new SandboxEntities(scene, { physics });
    const player = new MangoPlayer(scene, { physics });
    try {
      entities.buildLevel(level);
      player.configureLevel(level);
      const fps = entities.getFloatPlatforms();
      expect(fps[0].pSwitchSolid).toBe(false);
      expect(fps[1].pSwitchSolid).toBe(false);

      // Step player directly onto P-Switch
      player.wx = 100 - PLAYER_FRAME_W * 0.5 + 8;
      player.wy = FLOOR_Y - PLAYER_FRAME_H + PLAYER_FLOOR_SINK;
      player.vy = 100;
      entities.step(1 / 60, player, 3, 999);
      expect(entities.isPSwitchActive()).toBe(true);
      entities.step(1 / 60, player, 3, 999);
      expect(fps[0].pSwitchSolid).toBe(true);
      // Channel 1 starts false -> toggle flips it ON (true)!
      expect(fps[1].pSwitchSolid).toBe(true);

      // Step player away from P-Switch and let timer expire (min clamped duration is 2.0s -> 140 ticks > 2.3s)
      player.wx = 20;
      for (let i = 0; i < 140; i++) {
        entities.step(1 / 60, player, 3, 999);
      }
      expect(entities.isPSwitchActive()).toBe(false);
      expect(fps[0].pSwitchSolid).toBe(false);
    } finally {
      entities.dispose();
      player.dispose();
      physics.dispose();
    }
  });

  test('checkpoint preserves collected keys and restores parented coins and spiders cleanly', async () => {
    const level = makeBaseLevel({
      keys: [{ uid: 'k1', x: 100, y: FLOOR_Y - 24 } as any],
      checkpoints: [{ uid: 'cp1', x: 200 } as any],
      float_platforms: [{ uid: 'fp1', x: 300, y: 180, tile_count: 3, mode: 'STATIC' } as any],
      coins: [{ uid: 'c1', parentUid: 'fp1', x: 320, y: 150 } as any],
      spiders: [{ uid: 'sp1', parentUid: 'fp1', x: 310, y: 180, patrol_x0: 300, patrol_x1: 350 } as any],
    });
    const physics = await PhysicsWorld.create(level);
    const scene = new THREE.Scene();
    const entities = new SandboxEntities(scene, { physics });
    const player = new MangoPlayer(scene, { physics });
    try {
      entities.buildLevel(level);
      player.configureLevel(level);

      // Collect key first
      player.wx = 100 - PLAYER_FRAME_W * 0.5 + 8;
      player.wy = FLOOR_Y - PLAYER_FRAME_H + PLAYER_FLOOR_SINK;
      entities.step(1 / 60, player, 3, 999);
      expect(entities.getKeysCollected()).toBe(1);

      // Activate checkpoint
      player.wx = 200 - PLAYER_FRAME_W * 0.5;
      player.wy = FLOOR_Y - PLAYER_FRAME_H + PLAYER_FLOOR_SINK;
      entities.step(1 / 60, player, 3, 999);

      // Move parented coin & spider artificially as if ridden
      const coin = (entities as any)._coins[0];
      coin.x = 500;
      coin.y = 50;
      const sp = (entities as any)._spiders[0];
      sp.x = 500;
      sp.groundY = 50;

      entities.resetToCheckpoint();
      expect(entities.getKeysCollected()).toBe(1);
      expect(coin.x).toBe(coin.initX);
      expect(coin.y).toBe(coin.initY);
      expect(sp.x).toBe(sp.initX);
      expect(sp.groundY).toBe(sp.initGroundY);
    } finally {
      entities.dispose();
      player.dispose();
      physics.dispose();
    }
  });

  test('elevated bouncepad launches Mango at terrace height and ignores floor level', async () => {
    const level = makeBaseLevel({
      platforms: [{ x: 200, tile_width: 3, tile_height: 3, surface: 'terrace' } as any],
      bouncepads_small: [{ x: 224, pad_type: 'GREEN', launch_vy: -420 } as any],
    });
    const physics = await PhysicsWorld.create(level);
    const scene = new THREE.Scene();
    const entities = new SandboxEntities(scene, { physics });
    const player = new MangoPlayer(scene, { physics });
    try {
      entities.buildLevel(level);
      player.configureLevel(level);
      const bp = entities.getBouncepads()[0];
      const bpSurfaceY = bp.y + BOUNCEPAD_SRC_H;
      expect(bpSurfaceY).toBeLessThan(FLOOR_Y - 10);

      // Standing at FLOOR_Y under elevated bouncepad must NOT launch
      player.wx = 224 + 16 - PLAYER_FRAME_W * 0.5;
      player.wy = FLOOR_Y - PLAYER_FRAME_H + PLAYER_FLOOR_SINK;
      player.vy = 0;
      expect(player._checkBouncepadLaunch([bp])).toBe(false);

      // Standing on elevated terrace bouncepad DOES launch
      player.wy = bpSurfaceY - PLAYER_FRAME_H + PLAYER_FLOOR_SINK;
      expect(player._checkBouncepadLaunch([bp])).toBe(true);
      expect(player.vy).toBeLessThan(-350);
    } finally {
      entities.dispose();
      player.dispose();
      physics.dispose();
    }
  });

  test('InputController release latch clears per released bit without locking sibling keys', () => {
    const prevWindow = (globalThis as any).window;
    const prevDoc = (globalThis as any).document;
    const listeners = new Map<string, Array<(e: any) => void>>();
    const mockWin = {
      addEventListener: (t: string, fn: (e: any) => void) => {
        const arr = listeners.get(t) || [];
        arr.push(fn);
        listeners.set(t, arr);
      },
      removeEventListener: () => {},
      matchMedia: () => ({ matches: false, addEventListener: () => {}, removeEventListener: () => {} }),
    };
    const mockDoc = {
      activeElement: null,
      addEventListener: () => {},
      removeEventListener: () => {},
      querySelector: () => null,
    };
    (globalThis as any).window = mockWin;
    (globalThis as any).document = mockDoc;
    try {
      const ctrl = new InputController();
      const emit = (type: string, code: string) => {
        for (const fn of listeners.get(type) || []) {
          fn({ code, key: code, target: null, preventDefault: () => {} });
        }
      };
      // Hold Right + Jump, arm release latch
      emit('keydown', 'ArrowRight');
      emit('keydown', 'Space');
      ctrl.armReleaseLatch();
      let inp = ctrl.readInput();
      expect(inp.right).toBe(false);
      expect(inp.jump).toBe(false);

      // Release ONLY Space, observe release via readInput(), keep holding ArrowRight -> pressing Space again works while ArrowRight stays latched!
      emit('keyup', 'Space');
      inp = ctrl.readInput();
      expect(inp.right).toBe(false);
      expect(inp.jump).toBe(false);
      emit('keydown', 'Space');
      inp = ctrl.readInput();
      expect(inp.right).toBe(false);
      expect(inp.jump).toBe(true);

      ctrl.dispose();
    } finally {
      (globalThis as any).window = prevWindow;
      (globalThis as any).document = prevDoc;
    }
  });

  test('AssetVault evicts failed loads immediately and guards clearAll races by identity', async () => {
    const vault = new AssetVault();
    let calls = 0;
    const loader: any = {
      loadAsync: async () => {
        calls += 1;
        if (calls === 1) throw new Error('boom');
        return { scene: new THREE.Group(), animations: [] };
      },
    };
    const first = await vault.acquireGltf(loader, 'test://a.glb');
    expect(first).toBeNull();
    const ok = await vault.acquireGltf(loader, 'test://a.glb');
    expect(ok?.scene).toBeTruthy();
    expect(calls).toBe(2);

    // clearAll race: stale in-flight promise must not delete a newly acquired entry at the same URL
    let resolveStale!: (v: any) => void;
    const staleLoader: any = {
      loadAsync: () =>
        new Promise((res) => {
          resolveStale = res;
        }),
    };
    const pStale = vault.acquireGltf(staleLoader, 'test://race.glb');
    vault.clearAll();
    const freshLoader: any = {
      loadAsync: async () => ({ scene: new THREE.Group(), animations: [] }),
    };
    const fresh = await vault.acquireGltf(freshLoader, 'test://race.glb');
    resolveStale({ scene: new THREE.Group(), animations: [] });
    await pStale.catch(() => {});
    const again = await vault.acquireGltf(freshLoader, 'test://race.glb');
    expect(again).toBe(fresh);
    vault.clearAll();
  });
});
