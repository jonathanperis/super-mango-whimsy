import { describe, expect, test } from 'bun:test';
import * as THREE from 'three';
import {
  createBlankLevel,
  decodeLevelShareCode,
  encodeLevelCompactPayload,
  encodeLevelShareCodeSync,
  normalizeLevelData,
} from '../src/level/codec';
import { PhysicsWorld } from '../src/physics/physicsWorld';
import { SandboxEntities } from '../src/gameplay/entities/index';
import {
  checkCollectibleCollisions,
  isCoinAvailable,
  updateCollectiblesVisuals,
} from '../src/gameplay/entities/collectibles';
import { checkTriggerCollisions, updateTriggers } from '../src/gameplay/entities/triggers';
import { updateFloatPlatforms } from '../src/gameplay/entities/platforms';

describe('Milestone 1: Real P-Switch Channel Mechanics', () => {
  test('round-trips channel 1 and 2 on coins and float_platforms and omits default 0', async () => {
    const level = createBlankLevel({
      id: 'pswitch_codec_test',
      coins: [
        { x: 120, y: 140 },
        { x: 160, y: 140, channel: 0 },
        { x: 200, y: 140, channel: 1 },
        { x: 240, y: 140, channel: 2 },
      ],
      float_platforms: [
        { mode: 'STATIC', x: 200, y: 180, tile_count: 3, rail_index: 0, t_offset: 0, speed: 0 },
        { mode: 'STATIC', x: 300, y: 180, tile_count: 3, rail_index: 0, t_offset: 0, speed: 0, channel: 1 },
        { mode: 'STATIC', x: 400, y: 180, tile_count: 3, rail_index: 0, t_offset: 0, speed: 0, channel: 2 },
      ],
      p_switches: [{ x: 100, y: 232, duration: 5 }],
    });

    const norm = normalizeLevelData(level);
    expect(norm.coins[0].channel).toBeUndefined();
    expect(norm.coins[1].channel).toBeUndefined();
    expect(norm.coins[2].channel).toBe(1);
    expect(norm.coins[3].channel).toBe(2);
    expect(norm.float_platforms[0].channel).toBeUndefined();
    expect(norm.float_platforms[1].channel).toBe(1);
    expect(norm.float_platforms[2].channel).toBe(2);

    const compact = JSON.parse(encodeLevelCompactPayload(norm));
    expect(compact.coins[0].channel).toBeUndefined();
    expect(compact.coins[2].channel).toBe(1);
    expect(compact.float_platforms[1].channel).toBe(1);
    expect(compact.float_platforms[2].channel).toBe(2);

    const code = encodeLevelShareCodeSync(norm);
    const decoded = await decodeLevelShareCode(code);
    expect(decoded.coins[2].channel).toBe(1);
    expect(decoded.coins[3].channel).toBe(2);
    expect(decoded.float_platforms[1].channel).toBe(1);
    expect(decoded.float_platforms[2].channel).toBe(2);
  });

  test('toggles channel 1 & 2 float platforms and physics colliders + coins + 2x score on P-Switch', async () => {
    const level = createBlankLevel({
      id: 'pswitch_runtime',
      coin_score: 100,
      coins: [
        { x: 120, y: 160 },
        { x: 200, y: 160, channel: 1 },
        { x: 260, y: 160, channel: 2 },
      ],
      float_platforms: [
        { mode: 'STATIC', x: 180, y: 188, tile_count: 3, rail_index: 0, t_offset: 0, speed: 0, channel: 1 },
        { mode: 'STATIC', x: 280, y: 188, tile_count: 3, rail_index: 0, t_offset: 0, speed: 0, channel: 2 },
      ],
      p_switches: [{ x: 80, y: 232, duration: 4 }],
    });

    const physics = await PhysicsWorld.create(level);
    const scene = new THREE.Scene();
    const coinScores: number[] = [];
    let tickAudioCount = 0;
    const audio = {
      playUiClick: () => { tickAudioCount += 1; },
      playCoin: () => {},
      playCheckpoint: () => {},
      playStar: () => {},
    };
    const entities = new SandboxEntities(scene, {
      physics,
      audio,
      callbacks: {
        onCoinCollected: (pts: number) => coinScores.push(pts),
      },
    });
    entities.buildLevel(level);

    try {
      const fp1 = entities._floatPlatforms[0];
      const fp2 = entities._floatPlatforms[1];
      const c0 = entities._coins[0];
      const c1 = entities._coins[1];
      const c2 = entities._coins[2];

      // Initially: P-Switch OFF -> channel 1 hidden & non-solid, channel 2 visible & solid
      expect(fp1.node.visible).toBe(false);
      expect(fp1.pSwitchSolid).toBe(false);
      expect(fp2.node.visible).toBe(true);
      expect(fp2.pSwitchSolid).toBe(true);
      expect(isCoinAvailable(entities, c0)).toBe(true);
      expect(isCoinAvailable(entities, c1)).toBe(false);
      expect(isCoinAvailable(entities, c2)).toBe(true);

      // Channel 1 coin cannot be collected before pressing P-Switch
      checkCollectibleCollisions(entities, { x: 200, y: 160, w: 16, h: 16 }, 3);
      expect(c1.active).toBe(true);

      // Press P-Switch
      checkTriggerCollisions(entities, { x: 80, y: 232, w: 20, h: 20 });
      expect(entities.isPSwitchActive()).toBe(true);
      expect(entities.getPSwitchDurationSec()).toBe(4);
      expect(entities.getPSwitchRemainingSec()).toBeCloseTo(4, 2);

      // Step visuals & platforms -> channel 1 turns ON, channel 2 turns OFF
      updateFloatPlatforms(entities, 1 / 60, null);
      updateCollectiblesVisuals(entities, 1 / 60);
      expect(fp1.node.visible).toBe(true);
      expect(fp1.pSwitchSolid).toBe(true);
      expect(fp2.node.visible).toBe(false);
      expect(fp2.pSwitchSolid).toBe(false);
      expect(isCoinAvailable(entities, c1)).toBe(true);
      expect(isCoinAvailable(entities, c2)).toBe(false);

      // Collecting channel 1 coin during P-Switch awards 2x bonus score
      checkCollectibleCollisions(entities, { x: 200, y: 160, w: 16, h: 16 }, 3);
      expect(c1.active).toBe(false);
      expect(coinScores).toEqual([200]);

      // Advance into final 2s warning window -> plays countdown audio tick
      updateTriggers(entities, 2.5, 2.5);
      updateTriggers(entities, 0.5, 3.0);
      expect(tickAudioCount).toBeGreaterThanOrEqual(1);

      // Advance past expiry -> channel 1 hides/disables again, channel 2 restores
      updateTriggers(entities, 1.5, 4.5);
      expect(entities.isPSwitchActive()).toBe(false);
      updateFloatPlatforms(entities, 1 / 60, null);
      updateCollectiblesVisuals(entities, 1 / 60);
      expect(fp1.node.visible).toBe(false);
      expect(fp1.pSwitchSolid).toBe(false);
      expect(fp2.node.visible).toBe(true);
      expect(fp2.pSwitchSolid).toBe(true);
      expect(isCoinAvailable(entities, c2)).toBe(true);
    } finally {
      entities.clearLevel();
      physics.dispose();
    }
  });
});
