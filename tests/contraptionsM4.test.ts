import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import * as THREE from 'three';
import { FLOOR_Y } from '../src/level/coordinates';
import { decodeLevelShareCodeSync, encodeLevelShareCodeSync } from '../src/level/codec';
import { cloneWorld1Phase } from '../src/editor/catalog';
import { EditorStore, ensureEntityUid } from '../src/editor/state';
import {
  applyRiderParentOffsets,
  buildTrackRails3D,
  computeTrackLengths,
  evalTrackPointPx,
  initTracksRuntime,
  recordParentDelta,
  resolveTrackPositionPx,
  stepTracksRuntime,
} from '../src/gameplay/entities/tracks';
import {
  checkTriggerCollisions,
  dispatchSignalFromUid,
  isEntitySignalVisible,
  spawnTriggers,
} from '../src/gameplay/entities/triggers';
import { build3dWireArcsForSelection, hitTestContraptionControl } from '../src/editor/canvas/contraptions';

describe('Milestone 4 — Multi-Node Track Rails', () => {
  test('computeTrackLengths & evalTrackPointPx handle ping_pong, loop, and open_drop', () => {
    const nodes = [
      { x: 100, y: 120 },
      { x: 200, y: 120 },
      { x: 200, y: 200 },
    ];
    expect(computeTrackLengths(nodes, false).totalLen).toBeCloseTo(180, 3);
    expect(computeTrackLengths(nodes, true).totalLen).toBeCloseTo(180 + Math.hypot(100, 80), 3);

    const pp = { uid: 'trk_1', nodes, mode: 'ping_pong' as const, speed: 100 };
    expect(evalTrackPointPx(pp, 0).x).toBeCloseTo(100, 2);
    expect(evalTrackPointPx(pp, 1).x).toBeCloseTo(200, 2);
    expect(evalTrackPointPx(pp, 1.8).y).toBeCloseTo(200, 2);
    expect(evalTrackPointPx(pp, 2.6).y).toBeCloseTo(120, 2); // bounced back

    const lp = { uid: 'trk_2', nodes, mode: 'loop' as const, speed: 100 };
    const totalLoop = computeTrackLengths(nodes, true).totalLen;
    const wrapped = evalTrackPointPx(lp, totalLoop / 100);
    expect(wrapped.x).toBeCloseTo(100, 2);
    expect(wrapped.y).toBeCloseTo(120, 2);

    const od = { uid: 'trk_3', nodes: [{ x: 0, y: 100 }, { x: 100, y: 100 }], mode: 'open_drop' as const, speed: 100 };
    expect(evalTrackPointPx(od, 0.5).dropped).toBe(false);
    const falling = evalTrackPointPx(od, 2.0);
    expect(falling.dropped).toBe(true);
    expect(falling.y).toBeGreaterThan(100);
  });

  test('buildTrackRails3D uses only MeshStandardMaterial (0 custom shaders / 0 extra WebGLPrograms)', () => {
    const group = new THREE.Group();
    const disposables: Array<{ dispose?: () => void }> = [];
    buildTrackRails3D(
      group,
      [
        {
          uid: 'trk_vis',
          nodes: [
            { x: 120, y: 140 },
            { x: 240, y: 140 },
            { x: 300, y: 90 },
          ],
          mode: 'ping_pong',
          speed: 64,
        },
      ],
      disposables,
    );
    expect(group.children.length).toBe(1);
    let meshCount = 0;
    group.traverse((obj) => {
      if ((obj as THREE.Mesh).isMesh) {
        meshCount++;
        const mat = (obj as THREE.Mesh).material as THREE.Material;
        expect(mat).toBeInstanceOf(THREE.MeshStandardMaterial);
      }
    });
    expect(meshCount).toBeGreaterThanOrEqual(5);
    disposables.forEach((d) => d.dispose?.());
  });
});

describe('Milestone 4 — Visual Signal Wires, Sensor Zones & Channels 0..4', () => {
  test('Sensor Zone triggers reveal, hide, toggle, and activate_track wires live', () => {
    const level = cloneWorld1Phase('1-1');
    level.tracks = [
      {
        uid: 'trk_gate',
        nodes: [
          { x: 200, y: 150 },
          { x: 320, y: 150 },
        ],
        mode: 'ping_pong',
        speed: 80,
        activeByDefault: false,
      },
    ];
    level.sensors = [{ uid: 'sen_1', x: 100, y: 100, w: 64, h: 96, once: true, channel: 3 }];
    level.wires = [
      { fromUid: 'sen_1', toUid: 'fp_rev', action: 'reveal' },
      { fromUid: 'sen_1', toUid: 'fp_hid', action: 'hide' },
      { fromUid: 'sen_1', toUid: 'trk_gate', action: 'activate_track' },
    ];

    const ctx: any = {
      group: new THREE.Group(),
      _levelDisposables: [],
      _pSwitchTimer: 0,
      _floatPlatforms: [],
      _circularSaws: [],
      _spikeBlocks: [],
    };
    initTracksRuntime(ctx, level);
    spawnTriggers(ctx, level);

    expect(isEntitySignalVisible(ctx, 'fp_ch3', 3)).toBe(false);
    expect(isEntitySignalVisible(ctx, 'fp_ch4', 4)).toBe(true);
    expect(resolveTrackPositionPx(ctx, 'trk_gate', 0)?.x).toBeCloseTo(200, 1);

    // Mango enters Sensor Zone
    checkTriggerCollisions(ctx, { x: 110, y: 120, w: 20, h: 20 });
    expect(isEntitySignalVisible(ctx, 'fp_rev', 0)).toBe(true);
    expect(isEntitySignalVisible(ctx, 'fp_hid', 0)).toBe(false);
    expect(isEntitySignalVisible(ctx, 'fp_ch3', 3)).toBe(true);
    expect(isEntitySignalVisible(ctx, 'fp_ch4', 4)).toBe(true);
    dispatchSignalFromUid(ctx, undefined, 4);
    expect(isEntitySignalVisible(ctx, 'fp_ch4', 4)).toBe(false);

    // Track is now activated and moves on step
    stepTracksRuntime(ctx, 0.5);
    expect(resolveTrackPositionPx(ctx, 'trk_gate', 0)?.x).toBeCloseTo(240, 1);

    // Direct toggle flips state
    ctx._wires.push({ fromUid: 'btn_tog', toUid: 'fp_rev', action: 'toggle' });
    dispatchSignalFromUid(ctx, 'btn_tog');
    expect(isEntitySignalVisible(ctx, 'fp_rev', 0)).toBe(false);
  });
});

describe('Milestone 4 — Rider Parenting & Codec Round-Trip', () => {
  test('applyRiderParentOffsets transfers exact kinematic delta to coin, bouncepad, spike_row, and spider', () => {
    const coinNode = new THREE.Object3D();
    const coinBase = new THREE.Vector3(2, 3, 0);
    coinNode.position.copy(coinBase);
    const bpNode = new THREE.Object3D();
    bpNode.position.set(2, 3, 0);
    const srNode = new THREE.Object3D();
    srNode.position.set(2, 3, 0);
    const spNode = new THREE.Object3D();
    spNode.position.set(2, 3, 0);
    let flushed = false;
    const ctx: any = {
      _parentDeltas: new Map(),
      _coins: [{ parentUid: 'fp_ride', x: 100, y: 140, basePos: coinBase, node: coinNode }],
      _bouncepads: [{ parentUid: 'fp_ride', x: 100, y: 140, node: bpNode }],
      _spikeRows: [{ parentUid: 'fp_ride', x: 100, y: 140, node: srNode }],
      _spiders: [{ parentUid: 'fp_ride', x: 100, y: 140, patrolX0: 80, patrolX1: 120, node: spNode }],
      flushVisualDragCoins: () => {
        flushed = true;
      },
    };
    recordParentDelta(ctx, 'fp_ride', 100, 140, 148, 116); // dx=+48, dy=-24
    applyRiderParentOffsets(ctx);
    expect(ctx._coins[0].x).toBe(148);
    expect(ctx._coins[0].y).toBe(116);
    expect(ctx._bouncepads[0].x).toBe(148);
    expect(ctx._spikeRows[0].y).toBe(116);
    expect(ctx._spiders[0].patrolX0).toBe(128);
    expect(flushed).toBe(true);
  });

  test('EditorStore wire/track/parent mutations & smw1 codec round-trip preserve contraptions losslessly', () => {
    const store = new EditorStore(cloneWorld1Phase('1-1'));
    const trRef = store.addEntity('track_rail', 200, 120);
    const snRef = store.addEntity('sensor_zone', 100, 100);
    const fpRef = store.addEntity('float_platform', 200, 120);
    const coinRef = store.addEntity('coin', 220, 96);
    expect(trRef && snRef && fpRef && coinRef).toBeTruthy();

    const wire = store.connectWire(snRef!, trRef!, 'activate_track');
    expect(wire?.action).toBe('activate_track');
    expect(store.addTrackNode(0, 360, 80)).toBe(true);
    expect(store.attachToParent(coinRef!, fpRef!)).toBe(true);

    const fpUid = ensureEntityUid(store.level, fpRef!);
    expect(store.level.coins[store.level.coins.length - 1].parentUid).toBe(fpUid!);
    expect(store.level.tracks?.[0].nodes.length).toBe(4);
    expect(build3dWireArcsForSelection(store.level, [snRef!]).length).toBe(1);
    expect(hitTestContraptionControl(store.level, 100 + 64 + 7, 100 + 48, 10)?.kind).toBe('wire_plug');

    const code = encodeLevelShareCodeSync(store.level);
    const decoded = decodeLevelShareCodeSync(code);
    expect(decoded.tracks?.length).toBe(1);
    expect(decoded.tracks?.[0].nodes.length).toBe(4);
    expect(decoded.wires?.length).toBe(1);
    expect(decoded.wires?.[0].action).toBe('activate_track');
    expect(decoded.sensors?.length).toBe(1);
    expect(decoded.coins.some((c) => c.parentUid === fpUid)).toBe(true);

    // Legacy level without contraptions never emits empty tracks/wires/sensors arrays
    const legacy = decodeLevelShareCodeSync(encodeLevelShareCodeSync(cloneWorld1Phase('1-1')));
    expect(legacy.tracks).toBeUndefined();
    expect(legacy.wires).toBeUndefined();
    expect(legacy.sensors).toBeUndefined();
    void FLOOR_Y;
  });

  test('preserves line-count caps', () => {
    expect(readFileSync(resolve('src/editor/chrome.ts'), 'utf8').split('\n').length).toBeLessThan(4500);
    expect(readFileSync(resolve('src/editor/canvas2d.ts'), 'utf8').split('\n').length).toBeLessThan(4800);
  });
});
