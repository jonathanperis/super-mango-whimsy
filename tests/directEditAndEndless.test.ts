import { afterEach, describe, expect, test } from 'bun:test';
import fs from 'node:fs';
import path from 'node:path';
import * as THREE from 'three';
import {
  raycastGameplayPlane,
  snapLevelPx,
  world3dToLevelPx,
} from '../src/editor/viewport3d';
import {
  ENDLESS_INITIAL_LIVES,
  ENDLESS_STATS_STORAGE_KEY,
  EndlessWorkshopRunner,
  loadEndlessStagePool,
  loadEndlessStats,
  type EndlessStageEntry,
} from '../src/editor/endlessWorkshop';
import { createBlankLevel } from '../src/level/codec';
import { FLOOR_Y, GAME_H, TILE_SIZE, wx, wy } from '../src/level/coordinates';
import { ALL_CAMPAIGN_STAGES } from '../src/level/worlds';
import {
  resetPlatformBridge,
  setPlatformBridgeForTest,
  type PlatformBridge,
} from '../src/platform/bridge';
import {
  resetSteamProgressForTest,
  updateEndlessRichPresence,
} from '../src/platform/steamProgress';

const ROOT = path.resolve(import.meta.dir, '..');

function makeMemoryStorage() {
  const map = new Map<string, string>();
  return {
    map,
    readStorageSync: (k: string) => map.get(k) ?? null,
    writeStorageSync: (k: string, v: string) => {
      map.set(k, v);
    },
  };
}

describe('Milestone 5: Direct 3D Raycast Editing helpers', () => {
  test('world3dToLevelPx and snapLevelPx invert wx/wy and clamp cleanly', () => {
    const px = world3dToLevelPx(wx(336), wy(144), 1600);
    expect(Math.round(px.x)).toBe(336);
    expect(Math.round(px.y)).toBe(144);

    // Clamp outside bounds
    expect(world3dToLevelPx(-5, 999, 1600)).toEqual({ x: 0, y: 0 });
    expect(world3dToLevelPx(999, -5, 1600)).toEqual({ x: 1600, y: GAME_H });

    // Grid snapping
    expect(snapLevelPx(103, 199, 16, 1600)).toEqual({ x: 96, y: 192 });
    expect(snapLevelPx(103, 199, 48, 1600)).toEqual({ x: 96, y: 192 });
    expect(snapLevelPx(103, 2, 0, 1600)).toEqual({ x: 103, y: 16 });
    expect(snapLevelPx(103, 999, 0, 1600)).toEqual({ x: 103, y: FLOOR_Y });
  });

  test('raycastGameplayPlane intersects z=0 accurately for center and off-center NDC', () => {
    const cam = new THREE.PerspectiveCamera(40, 16 / 9, 0.1, 100);
    const targetX3 = wx(480);
    const targetY3 = wy(192);
    cam.position.set(targetX3, targetY3, 12);
    cam.lookAt(targetX3, targetY3, 0);
    cam.updateProjectionMatrix();
    cam.updateMatrixWorld();

    const center = raycastGameplayPlane(0, 0, cam, 1600, 16);
    expect(center).not.toBeNull();
    expect(center!.x).toBe(480);
    expect(center!.y).toBe(192);
    expect(center!.x3).toBeCloseTo(targetX3, 4);
    expect(center!.y3).toBeCloseTo(targetY3, 4);

    const rightHit = raycastGameplayPlane(0.5, 0, cam, 1600, 16);
    const leftHit = raycastGameplayPlane(-0.5, 0, cam, 1600, 16);
    expect(rightHit).not.toBeNull();
    expect(leftHit).not.toBeNull();
    expect(rightHit!.rawX).toBeGreaterThan(center!.rawX);
    expect(leftHit!.rawX).toBeLessThan(center!.rawX);

    const upperHit = raycastGameplayPlane(0, 0.4, cam, 1600, 16);
    const lowerHit = raycastGameplayPlane(0, -0.4, cam, 1600, 16);
    expect(upperHit!.rawY).toBeLessThan(center!.rawY);
    expect(lowerHit!.rawY).toBeGreaterThan(center!.rawY);
  });

  test('raycastGameplayPlane returns null when camera looks parallel/away from z=0', () => {
    const cam = new THREE.PerspectiveCamera(40, 16 / 9, 0.1, 100);
    cam.position.set(0, 0, 5);
    cam.lookAt(0, 0, 20); // looking away from z = 0
    cam.updateMatrixWorld();
    expect(raycastGameplayPlane(0, 0, cam, 1600, 16)).toBeNull();
  });
});

describe('Milestone 5: Endless Workshop Challenge Mode', () => {
  afterEach(() => {
    resetSteamProgressForTest();
    resetPlatformBridge();
  });

  test('tracks 5 shared lives, streak, extra lives, game over, and persists smw_endless_stats_v1', () => {
    const mem = makeMemoryStorage();
    const runner = new EndlessWorkshopRunner(mem);
    const pool: EndlessStageEntry[] = [
      {
        id: 'st_1',
        title: 'First Hop',
        authorName: 'Maker A',
        biome: 'sunpetal_meadow',
        source: 'workshop',
        workshopFileId: '1001',
        level: createBlankLevel({ id: 'st_1', name: 'First Hop' }),
      },
      {
        id: 'st_2',
        title: 'Second Leap',
        authorName: 'Maker B',
        biome: 'obsidian_keep',
        source: 'official',
        level: createBlankLevel({ id: 'st_2', name: 'Second Leap', biome: 'obsidian_keep' }),
      },
    ];

    const startSnap = runner.start(pool, () => 0.1);
    expect(startSnap.livesRemaining).toBe(ENDLESS_INITIAL_LIVES);
    expect(startSnap.streak).toBe(0);
    expect(startSnap.status).toBe('playing');

    // Stage 1 clear -> score = 10*100 + 500 + 1*150 = 1650 (triggers 1-UP at 1500 -> 6 lives!)
    const clear1 = runner.onStageCleared(11.2, 10);
    expect(clear1.status).toBe('stage_clear');
    expect(clear1.streak).toBe(1);
    expect(clear1.score).toBe(1650);
    expect(clear1.gotExtraLife).toBe(true);
    expect(clear1.livesRemaining).toBe(6);

    const up = runner.markCurrentUpvoted();
    expect(up?.upvotedCurrent).toBe(true);

    const next = runner.advanceToNextStage();
    expect(next?.id).toBe('st_2');
    expect(runner.getSnapshot()?.upvotedCurrent).toBe(false);

    // Clear stage 2, advance wraps and stays endless
    const clear2 = runner.onStageCleared(9.4, 5);
    expect(clear2.streak).toBe(2);
    expect(clear2.bestStreak).toBe(2);
    expect(runner.advanceToNextStage()).not.toBeNull();

    // Drain lives to Game Over
    let deaths = 0;
    let gameOver = false;
    while (!gameOver && deaths < 20) {
      const res = runner.onPlayerDeath();
      gameOver = res.gameOver;
      deaths++;
    }
    expect(gameOver).toBe(true);
    expect(runner.getSnapshot()?.status).toBe('game_over');
    expect(runner.getSnapshot()?.livesRemaining).toBe(0);

    const saved = loadEndlessStats(mem);
    expect(saved.bestStreak).toBe(2);
    expect(saved.highScore).toBe(clear2.score);
    expect(saved.totalClears).toBe(2);
    expect(saved.runsPlayed).toBe(1);
    expect(mem.map.has(ENDLESS_STATS_STORAGE_KEY)).toBe(true);
  });

  test('loadEndlessStagePool falls back cleanly to 35 official stages offline and filters invalid Workshop items online', async () => {
    const offlinePool = await loadEndlessStagePool(
      {
        queryWorkshopItems: async () => {
          throw new Error('offline');
        },
        listSubscribedWorkshopItems: async () => [],
        loadWorkshopItemContent: async () => null,
      },
      () => 0.42,
    );
    expect(offlinePool.length).toBe(ALL_CAMPAIGN_STAGES.length);
    expect(offlinePool.every((e) => e.source === 'official')).toBe(true);

    const validStage = JSON.stringify(createBlankLevel({ id: 'ws_ok', name: 'Community Gem', biome: 'frostbite_glacier' }));
    const packJson = JSON.stringify({ id: 'pack1', name: 'Pack', stages: [createBlankLevel()] });
    const onlinePool = await loadEndlessStagePool(
      {
        queryWorkshopItems: async () => [
          { publishedFileId: 'w1', title: 'Community Gem', description: '', authorName: 'Alice', tags: [], subscribed: false },
          { publishedFileId: 'w2', title: 'A Pack Not Stage', description: '', authorName: 'Bob', tags: [], subscribed: false },
          { publishedFileId: 'w3', title: 'Corrupt', description: '', authorName: 'Eve', tags: [], subscribed: false },
        ],
        listSubscribedWorkshopItems: async () => [
          { publishedFileId: 'w1', title: 'Community Gem', description: '', authorName: 'Alice', tags: [], subscribed: true },
        ],
        loadWorkshopItemContent: async (id) => {
          if (id === 'w1') return validStage;
          if (id === 'w2') return packJson;
          return '{broken json';
        },
      },
      () => 0.25,
    );
    expect(onlinePool.length).toBe(ALL_CAMPAIGN_STAGES.length + 1);
    expect(onlinePool[0].source).toBe('workshop');
    expect(onlinePool[0].workshopFileId).toBe('w1');
    expect(onlinePool[0].authorName).toBe('Alice');
  });

  test('updateEndlessRichPresence emits exact Endless Challenge · Streak N status', () => {
    const calls: Array<[string, string]> = [];
    setPlatformBridgeForTest({
      kind: 'steam-desktop',
      isSteamBuild: true,
      isDesktop: true,
      allowExternalLinks: false,
      allowServiceWorker: false,
      readStorageSync: () => null,
      writeStorageSync: () => {},
      removeStorageSync: () => {},
      setRichPresence: async (k: string, v: string) => {
        calls.push([k, v]);
        return true;
      },
    } as unknown as PlatformBridge);

    updateEndlessRichPresence(4, 'starlight_whimsy');
    expect(calls).toContainEqual(['steam_display', '#Status_Endless']);
    expect(calls).toContainEqual(['streak', '4']);
    expect(calls).toContainEqual(['biome_name', 'Starlight Dreamspire']);
    expect(calls).toContainEqual(['status', 'Endless Challenge · Streak 4']);
  });

  test('keeps chrome.ts under 4500 lines and zero emoji/tofu codepoints in M5 files', () => {
    const chromeSrc = fs.readFileSync(path.join(ROOT, 'src/editor/chrome.ts'), 'utf8');
    expect(chromeSrc.split('\n').length).toBeLessThan(4500);

    const tofu = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u;
    for (const rel of [
      'src/editor/endlessWorkshop.ts',
      'src/editor/modals/endlessOverlay.ts',
      'src/editor/chrome.ts',
      'src/editor/main.ts',
      'src/editor/viewport3d.ts',
    ]) {
      const content = fs.readFileSync(path.join(ROOT, rel), 'utf8');
      expect(tofu.test(content)).toBe(false);
    }
    expect(TILE_SIZE).toBe(48);
  });
});
