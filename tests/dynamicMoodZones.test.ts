import { describe, expect, test } from 'bun:test';
import * as THREE from 'three';
import {
  createBlankLevel,
  decodeLevelShareCode,
  encodeLevelShareCode,
  normalizeLevelData,
} from '../src/level/codec';
import { CameraRig } from '../src/core/cameraRig';
import { checkTriggerCollisions, spawnTriggers } from '../src/gameplay/entities/triggers';

describe('Dynamic lighting & camera zoom sensor zones', () => {
  test('codec round-trips valid mood fields, clamps zoom, strips invalid presets, and omits when unset', async () => {
    const plain = createBlankLevel({
      id: 'mood_plain',
      sensors: [{ x: 160, y: 120, w: 64, h: 96 }],
    });
    const normPlain = normalizeLevelData(plain);
    expect(normPlain.sensors?.[0].lightingPreset).toBeUndefined();
    expect(normPlain.sensors?.[0].cameraZoom).toBeUndefined();

    const raw = createBlankLevel({
      id: 'mood_zone_test',
      sensors: [
        { x: 160, y: 120, w: 64, h: 96, lightingPreset: 'twilight_dusk', cameraZoom: 0.85 },
        { x: 320, y: 120, w: 64, h: 96, lightingPreset: 'invalid_mood' as any, cameraZoom: 9.0 },
        { x: 480, y: 120, w: 64, h: 96, cameraZoom: 0.2 },
      ],
    });
    const code = await encodeLevelShareCode(raw);
    const decoded = await decodeLevelShareCode(code);
    expect(decoded.sensors?.[0].lightingPreset).toBe('twilight_dusk');
    expect(decoded.sensors?.[0].cameraZoom).toBeCloseTo(0.85, 2);
    expect(decoded.sensors?.[1].lightingPreset).toBeUndefined();
    expect(decoded.sensors?.[1].cameraZoom).toBe(1.35);
    expect(decoded.sensors?.[2].cameraZoom).toBe(0.75);
  });

  test('CameraRig.setZoneZoom smoothly converges, expands cull half-width when zoomed out, and resets cleanly', () => {
    const cam = new THREE.PerspectiveCamera(28, 16 / 9, 0.5, 200);
    const rig = new CameraRig({
      camera: cam,
      worldWidthPx: 1920,
      updateShadowFocus: () => {},
      setFocusDistance: () => {},
    });
    const player = {
      vx: 0,
      vy: 0,
      onGround: true,
      onVine: false,
      getCenterX: () => 200,
      getFeetY: () => 252,
      getCenter3D: () => ({ x: 8.3, y: 1.5, z: 0 }),
      getFeet3D: () => ({ x: 8.3, y: 1.35, z: 0 }),
    };
    rig.snapToPlayer(player);
    const baseZ = rig.camPos.z;
    const baseCull = rig.getCullHalfWidth();

    rig.setZoneZoom(0.75);
    expect(rig.getCullHalfWidth()).toBeGreaterThan(baseCull);
    for (let i = 0; i < 60; i++) {
      rig.step(1 / 60, i / 60, 'playing', 0, player, false, false);
    }
    expect(rig.getZoneZoom()).toBeCloseTo(0.75, 1);
    expect(rig.camPos.z).toBeGreaterThan(baseZ * 1.15);

    rig.resetEffects();
    expect(rig.getZoneZoom()).toBe(1.0);
  });

  test('checkTriggerCollisions fires onSensorMoodChange cleanly and obeys once flag', () => {
    const events: Array<{ lightingPreset?: string; cameraZoom?: number }> = [];
    const ctx: Record<string, any> = {
      group: new THREE.Group(),
      _levelDisposables: [],
      callbacks: {
        onSensorMoodChange: (mood: { lightingPreset?: string; cameraZoom?: number }) => events.push(mood),
      },
    };
    spawnTriggers(ctx, {
      sensors: [
        { x: 100, y: 100, w: 60, h: 120, once: true, lightingPreset: 'golden_hour', cameraZoom: 1.2 },
        { x: 300, y: 100, w: 60, h: 120, once: false, lightingPreset: 'twilight_dusk' },
      ],
    });
    expect(ctx._sensors[0].lightingPreset).toBe('golden_hour');

    const enter1 = { x: 110, y: 150, w: 16, h: 24 };
    const outside = { x: 20, y: 150, w: 16, h: 24 };
    const enter2 = { x: 310, y: 150, w: 16, h: 24 };

    checkTriggerCollisions(ctx, enter1);
    checkTriggerCollisions(ctx, enter1); // staying inside shouldn't re-fire
    checkTriggerCollisions(ctx, outside);
    checkTriggerCollisions(ctx, enter1); // once: true shouldn't re-fire
    expect(events.length).toBe(1);
    expect(events[0]).toEqual({ lightingPreset: 'golden_hour', cameraZoom: 1.2 });

    checkTriggerCollisions(ctx, enter2);
    checkTriggerCollisions(ctx, outside);
    checkTriggerCollisions(ctx, enter2); // once: false fires again
    expect(events.length).toBe(3);
    expect(events[2]).toEqual({ lightingPreset: 'twilight_dusk', cameraZoom: undefined });
  });
});
