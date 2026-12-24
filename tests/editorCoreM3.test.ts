import { describe, expect, test } from 'bun:test';
import { appendSegmentToLevel } from '../src/editor/composer';
import { applyHandleDrag, applyPlaceCreateDrag, type HandleDragContext, type PlaceDragContext } from '../src/editor/canvas/dragTools';
import { EditorStore, deleteEntityAt } from '../src/editor/state';
import { classifySyncTier, computeLevelSyncSignatures } from '../src/editor/viewport3d';
import { createBlankLevel, decodeLevelShareCodeSync, encodeLevelShareCodeSync, normalizeLevelData } from '../src/level/codec';
import { FLOOR_Y } from '../src/level/coordinates';
import type { LevelData } from '../src/level/types';

describe('Milestone 3 — Level Studio Core, Sync, Contraptions & State Integrity', () => {
  test('classifySyncTier places vines/ropes in terrain and wires/clear_condition/par_time/initial_hearts in entities', () => {
    const base = createBlankLevel();
    const baseSig = computeLevelSyncSignatures(base);

    const withVine = { ...structuredClone(base), vines: [{ x: 120, y: 120, tile_count: 3 }] };
    expect(classifySyncTier(baseSig, computeLevelSyncSignatures(withVine))).toBe('terrain');

    const withRope = { ...structuredClone(base), ropes: [{ x: 180, y: 120, tile_count: 3 }] };
    expect(classifySyncTier(baseSig, computeLevelSyncSignatures(withRope))).toBe('terrain');

    const withWire = {
      ...structuredClone(base),
      wires: [{ fromUid: 'ps_1', toUid: 'fp_1', action: 'reveal' as const }],
    };
    expect(classifySyncTier(baseSig, computeLevelSyncSignatures(withWire))).toBe('entities');

    const withClearCond = { ...structuredClone(base), clear_condition: 'all_wonder_coins' as const };
    expect(classifySyncTier(baseSig, computeLevelSyncSignatures(withClearCond))).toBe('entities');

    const withPar = { ...structuredClone(base), par_time: 99 };
    expect(classifySyncTier(baseSig, computeLevelSyncSignatures(withPar))).toBe('entities');

    const withHearts = { ...structuredClone(base), initial_hearts: 5 };
    expect(classifySyncTier(baseSig, computeLevelSyncSignatures(withHearts))).toBe('entities');

    const withLighting = { ...structuredClone(base), defaultLighting: 'twilight_dusk' as const };
    expect(classifySyncTier(baseSig, computeLevelSyncSignatures(withLighting))).toBe('uniform');
  });

  test('rail creation drag emits valid RECT layout (never BOX) and west-edge resize preserves rightEdge', () => {
    const store = new EditorStore(createBlankLevel());
    const railRef = store.addEntity('rail', 200, 140, { layout: 'HORIZ', w: 4, h: 1 });
    expect(railRef).not.toBeNull();
    const placeDrag: PlaceDragContext = {
      mode: 'place',
      kind: 'rail',
      ref: railRef!,
      startX: 200,
      startY: 140,
      lastX: 200,
      lastY: 140,
      sized: false,
      badgeText: '',
    };
    applyPlaceCreateDrag(store, placeDrag, { x: 264, y: 204 }, false, (v) => Math.round(v));
    expect(store.level.rails[0].layout).toBe('RECT');

    // West-edge resize far left past x=0 must clamp x=0 without expanding rightEdge!
    const brRef = store.addEntity('bridge', 32, 160, { brick_count: 4 });
    const rightEdgeBefore = 32 + 4 * 16;
    const hDrag: HandleDragContext = {
      mode: 'handle',
      ref: brRef!,
      handle: 'resize_w',
      startWorldX: 32,
      startWorldY: 160,
      initialBounds: { x: 32, y: 160, w: 64, h: 16 },
      initialData: { x: 32, y: 160, brick_count: 4 },
      badgeText: '',
    };
    applyHandleDrag(store, hDrag, { x: -200, y: 160 }, false, (v) => Math.round(v));
    const afterBr = store.level.bridges[0];
    expect(afterBr.x).toBe(0);
    expect(afterBr.x + afterBr.brick_count * 16).toBe(rightEdgeBefore);
  });

  test('codec round-trips parentUid, trackId, and trackOffset across contraption-capable entity types', () => {
    const raw = createBlankLevel({
      tracks: [{ uid: 'trk_1', mode: 'ping_pong', speed: 60, nodes: [{ x: 100, y: 140 }, { x: 240, y: 140 }] }],
      rails: [{ uid: 'r_1', layout: 'HORIZ', x: 120, y: 140, w: 4, h: 1 }],
      float_platforms: [{ uid: 'fp_1', mode: 'STATIC', x: 120, y: 180, tile_count: 3, rail_index: 0, t_offset: 0, speed: 0, trackId: 'trk_1', trackOffset: 0.25 }],
      coins: [{ x: 140, y: 150, parentUid: 'fp_1', trackId: 'trk_1', trackOffset: 0.1 } as any],
      spiders: [{ x: 140, y: FLOOR_Y, vx: 30, patrol_x0: 120, patrol_x1: 200, parentUid: 'fp_1' } as any],
      birds: [{ x: 200, base_y: 90, vx: 40, patrol_x0: 160, patrol_x1: 260, parentUid: 'fp_1' } as any],
      axe_traps: [{ pillar_x: 300, y: 160, mode: 'PENDULUM', parentUid: 'fp_1' } as any],
      circular_saws: [{ x: 280, y: 160, patrol_x0: 240, patrol_x1: 320, direction: 1, trackId: 'trk_1', trackOffset: 0.5 } as any],
      spike_rows: [{ x: 220, y: 236, tile_count: 2, parentUid: 'fp_1' } as any],
      spike_blocks: [{ rail_index: 0, t_offset: 0, speed: 2, trackId: 'trk_1', trackOffset: 0.75 } as any],
      bouncepads_small: [{ x: 260, launch_vy: -410, pad_type: 'GREEN', parentUid: 'fp_1' } as any],
      checkpoints: [{ x: 340, parentUid: 'fp_1' } as any],
      p_switches: [{ uid: 'ps_1', x: 380, y: 236, duration: 8, parentUid: 'fp_1' } as any],
      keys: [{ uid: 'key_1', x: 420, y: 220, parentUid: 'fp_1' } as any],
      wonder_coins: [{ id: 1, x: 460, y: 160, parentUid: 'fp_1' } as any],
      wonder_buds: [{ x: 500, y: 232, reward: 'coins', parentUid: 'fp_1' } as any],
    });
    const roundTripped = decodeLevelShareCodeSync(encodeLevelShareCodeSync(normalizeLevelData(raw)));
    expect((roundTripped.coins[0] as any).parentUid).toBe('fp_1');
    expect((roundTripped.spiders[0] as any).parentUid).toBe('fp_1');
    expect((roundTripped.birds[0] as any).parentUid).toBe('fp_1');
    expect((roundTripped.axe_traps[0] as any).parentUid).toBe('fp_1');
    expect((roundTripped.circular_saws[0] as any).trackId).toBe('trk_1');
    expect((roundTripped.spike_rows[0] as any).parentUid).toBe('fp_1');
    expect((roundTripped.spike_blocks[0] as any).trackId).toBe('trk_1');
    expect((roundTripped.bouncepads_small[0] as any).parentUid).toBe('fp_1');
    expect((roundTripped.checkpoints[0] as any).parentUid).toBe('fp_1');
    expect((roundTripped.p_switches![0] as any).parentUid).toBe('fp_1');
    expect((roundTripped.keys![0] as any).parentUid).toBe('fp_1');
    expect((roundTripped.wonder_coins[0] as any).parentUid).toBe('fp_1');
    expect((roundTripped.wonder_buds[0] as any).parentUid).toBe('fp_1');
  });

  test('deleteEntityAt prunes dangling wires, parentUid, and trackId references', () => {
    const level: LevelData = createBlankLevel({
      tracks: [{ uid: 'trk_del', mode: 'ping_pong', speed: 64, nodes: [{ x: 100, y: 140 }, { x: 240, y: 140 }] }],
      p_switches: [{ uid: 'ps_del', x: 120, y: 236, duration: 8 }],
      float_platforms: [
        { uid: 'fp_keep', mode: 'STATIC', x: 200, y: 180, tile_count: 3, rail_index: 0, t_offset: 0, speed: 0, trackId: 'trk_del' },
      ],
      coins: [{ x: 220, y: 150, parentUid: 'fp_keep' } as any],
      wires: [
        { fromUid: 'ps_del', toUid: 'fp_keep', action: 'reveal' },
        { fromUid: 'ps_del', toUid: 'trk_del', action: 'activate_track' },
      ],
    });
    expect(deleteEntityAt(level, { kind: 'track_rail', index: 0 })).toBe(true);
    expect(level.float_platforms[0].trackId).toBeUndefined();
    expect(level.wires?.length).toBe(1);

    expect(deleteEntityAt(level, { kind: 'float_platform', index: 0 })).toBe(true);
    expect((level.coins[0] as any).parentUid).toBeUndefined();
    expect(level.wires).toBeUndefined();
  });

  test('track_rail.nodes shift and mirror cleanly, custom prefab IDs arm, and levelVersion/layerLocked/last_star guards work', () => {
    const store = new EditorStore(createBlankLevel({
      tracks: [{ uid: 'trk_m', mode: 'ping_pong', speed: 64, nodes: [{ x: 100, y: 120 }, { x: 200, y: 140 }] }],
    }));
    const v0 = store.levelVersion;
    store.setSelection([{ kind: 'track_rail', index: 0 }]);
    expect(store.levelVersion).toBe(v0);

    store.moveSelection(20, 10, false);
    expect(store.levelVersion).toBeGreaterThan(v0);
    expect(store.level.tracks![0].nodes[0]).toEqual({ x: 120, y: 130 });
    expect(store.level.tracks![0].nodes[1]).toEqual({ x: 220, y: 150 });

    store.mirrorSelectionHoriz();
    expect(store.level.tracks![0].nodes[0].x).toBe(220);
    expect(store.level.tracks![0].nodes[1].x).toBe(120);

    // Custom prefab ID accepted
    store.setActivePrefabId('cprefab_test_12345');
    expect(store.activePrefabId).toBe('cprefab_test_12345');

    // Locked layer blocks addEntity and addEntitiesBatch
    store.setLayerLocked('collectibles', true);
    expect(store.addEntity('coin', 120, 120)).toBeNull();
    expect(store.addEntitiesBatch([{ kind: 'coin', data: { x: 120, y: 120 } }])).toEqual([]);

    // Shrinking screen_count past last_star flags schema error
    store.updateLevelMeta({ screen_count: 1 });
    expect(store.validation.issues.some((i) => i.message.includes('outside course width'))).toBe(true);
  });

  test('composer segments preserve thermal updraft wind zones and remapped spike_blocks', () => {
    const base = createBlankLevel();
    const volcanic = appendSegmentToLevel(base, 'volcanic_lava_forge', 240);
    expect((volcanic.level.zones || []).some((z) => z.kind === 'wind' && (z.force_y ?? 0) < 0)).toBe(true);
    expect(volcanic.level.fire_flames.length).toBeGreaterThan(0);

    const baseWithRail = createBlankLevel();
    baseWithRail.rails = [{ layout: 'HORIZ', x: 16, y: 120, w: 3, h: 1, end_cap: 1 }];
    const spire = appendSegmentToLevel(baseWithRail, 'pendulum_spire', 240);
    expect(spire.level.spike_blocks.length).toBeGreaterThan(0);
    expect(spire.level.spike_blocks[0].rail_index).toBe(1);
  });

  test('beginTransaction/commitTransaction collapses multi-step moves into a single undo entry and cancel reverts cleanly', () => {
    const store = new EditorStore(createBlankLevel());
    const ref = store.addEntity('coin', 160, 160);
    expect(ref).not.toBeNull();
    store.setSelection([ref!]);
    const depthBefore = store.undoStack.length;

    store.beginTransaction();
    store.moveSelection(16, 0, false);
    store.moveSelection(16, -16, false);
    store.commitTransaction('Move');
    expect(store.undoStack.length).toBe(depthBefore + 1);
    expect(store.level.coins[ref!.index]).toMatchObject({ x: 192, y: 144 });

    store.beginTransaction();
    store.moveSelection(32, 0, false);
    expect(store.level.coins[ref!.index].x).toBe(224);
    store.cancelTransaction();
    expect(store.level.coins[ref!.index].x).toBe(192);
    expect(store.undoStack.length).toBe(depthBefore + 1);

    store.undo();
    expect(store.level.coins[ref!.index]).toMatchObject({ x: 160, y: 160 });
  });
});
