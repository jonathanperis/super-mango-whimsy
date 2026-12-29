import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import fs from 'node:fs';
import path from 'node:path';
import * as THREE from 'three';
import {
  ClearCheckTracker,
  clearPersistedClearCheckForTest,
  computeClearCheckDigest,
  isDigestPersistedVerified,
  loadPersistedClearCheck,
} from '../src/editor/clearCheck';
import { build3dJumpEnvelopeArcsForSelection, isJumpArcAnchorKind } from '../src/editor/canvas/overlays';
import { computePackVerifySignature } from '../src/editor/packRunner';
import { EditorStore, type LayerId } from '../src/editor/state';
import {
  StudioViewport3D,
  classifySyncTier,
  computeLevelSyncSignatures,
} from '../src/editor/viewport3d';
import { Viewport3DGizmoManager } from '../src/editor/viewport3dGizmos';
import { createBlankLevel } from '../src/level/codec';
import { normalizeCoursePack } from '../src/level/packCodec';
import { resetPlatformBridge, setPlatformBridgeForTest, type PlatformBridge } from '../src/platform/bridge';

const ROOT = path.resolve(import.meta.dir, '..');

function makeMemoryBridge(): { bridge: PlatformBridge; storage: Map<string, string> } {
  const storage = new Map<string, string>();
  const bridge = {
    kind: 'web' as const,
    isSteamBuild: false,
    isDesktop: false,
    allowExternalLinks: true,
    allowServiceWorker: true,
    readStorageSync: (k: string) => storage.get(k) ?? null,
    writeStorageSync: (k: string, v: string) => {
      storage.set(k, v);
    },
    removeStorageSync: (k: string) => {
      storage.delete(k);
    },
  } as unknown as PlatformBridge;
  return { bridge, storage };
}

function makeAllVisibleLayers(): Record<LayerId, boolean> {
  return {
    terrain: true,
    platforms: true,
    rails_climb: true,
    enemies: true,
    hazards: true,
    collectibles: true,
    whimsy: true,
    physics_arcs: false,
    validation: true,
    ghost_trail: true,
    death_heatmap: true,
  };
}

describe('Studio Hardening M55 — CI, Clear-Check Persistence, Sync Tiers, Undo Selection & 3D Jump Arcs', () => {
  beforeEach(() => {
    const { bridge } = makeMemoryBridge();
    setPlatformBridgeForTest(bridge);
    clearPersistedClearCheckForTest();
  });

  afterEach(() => {
    clearPersistedClearCheckForTest();
    resetPlatformBridge();
  });

  test('steam-build.yml builds Linux/Windows/macOS cleanly and stays manual/tag-only', () => {
    const wf = fs.readFileSync(path.join(ROOT, '.github/workflows/steam-build.yml'), 'utf8');
    expect(wf).toContain('workflow_dispatch:');
    expect(wf).toContain("'v*'");
    expect(wf).not.toContain('branches:');
    expect(wf).not.toContain('8388608');
    expect(wf).not.toContain('12582912');
    expect((wf.match(/Report dist-steam size/g) ?? []).length).toBeGreaterThanOrEqual(3);
    expect(wf).toContain('build-macos:');
    expect(wf).toContain('runs-on: macos-latest');
    expect(wf).toContain('npm --prefix desktop run pack:mac');
    expect(wf).toContain('steam-macos-unpacked');
    expect(wf).toContain(
      'needs: [build-linux, build-windows, build-macos, build-native-linux, build-native-macos, build-native-windows]',
    );
    expect(wf).toContain('build-native-linux:');
    expect(wf).toContain('build-native-macos:');
    expect(wf).toContain('build-native-windows:');
    expect(wf).toContain('mango_linux');
    expect(wf).toContain('mango_mac');
    expect(wf).toContain('mango_win');
    expect(wf).toContain('depot3Path: mac-unpacked');
    expect(wf).toContain('notarytool');
    expect(wf).toContain('signtool');
    expect(wf).toContain("SW_DIST/win64");
    expect(wf).toContain("SW_DIST/linux64");
    expect(wf).toContain("SW_DIST/osx");
  });

  test('ClearCheckTracker persists partial multi-checkpoint clears across reloads by digest', () => {
    const lvl = createBlankLevel({
      id: 'cc_persist',
      name: 'Kaizo Draft',
      checkpoints: [
        { x: 320, y: 252 },
        { x: 640, y: 252 },
      ],
    });
    const digest = computeClearCheckDigest(lvl);

    const t1 = new ClearCheckTracker(lvl, false, { persist: true });
    t1.beginAttempt(null);
    t1.recordClear(18.5);
    t1.beginAttempt({ x: 320, y: 252 }, 'cp-0');
    t1.recordClear(11.2);
    expect(t1.getStatus().clearedCount).toBe(2);
    expect(t1.isVerified()).toBe(false);

    // Reload with renamed metadata -> still has 2/3 segments cleared
    const renamed = { ...lvl, name: 'Kaizo Draft v2', description: 'Fixed typo' };
    const t2 = new ClearCheckTracker(renamed, false, { persist: true });
    expect(t2.getStatus().clearedCount).toBe(2);
    expect(t2.getStatus().totalCount).toBe(3);
    expect(t2.getStatus().segments.find((s) => s.id === 'start')?.bestTimeSec).toBeCloseTo(18.5, 2);
    expect(t2.getStatus().segments.find((s) => s.id === 'cp-0')?.bestTimeSec).toBeCloseTo(11.2, 2);
    expect(t2.isVerified()).toBe(false);

    // Structural edit invalidates in tracker without wiping prior digest record
    const edited = { ...renamed, coins: [...renamed.coins, { x: 200, y: 180 }] };
    expect(t2.syncLevel(edited)).toBe(true);
    expect(t2.getStatus().clearedCount).toBe(0);
    expect(loadPersistedClearCheck(digest)?.clearedIds.length).toBe(2);

    // Undoing structural edit back to original digest restores 2/3 progress
    expect(t2.syncLevel(renamed)).toBe(true);
    expect(t2.getStatus().clearedCount).toBe(2);

    // Completing final checkpoint persists verified=true
    t2.beginAttempt({ x: 640, y: 252 }, 'cp-1');
    t2.recordClear(7.4);
    expect(t2.isVerified()).toBe(true);
    expect(isDigestPersistedVerified(renamed)).toBe(true);
    expect(isDigestPersistedVerified(edited)).toBe(false);
  });

  test('computePackVerifySignature uses gameplay digests (ignores metadata, catches sensors/wires)', () => {
    const baseStage = createBlankLevel({ id: 'pk_1', name: 'Stage One' });
    const p1 = normalizeCoursePack({ id: 'pk', name: 'Pack A', stages: [baseStage] });
    const pRenamed = normalizeCoursePack({
      id: 'pk',
      name: 'Pack Renamed',
      stages: [{ ...baseStage, name: 'Stage One Fixed Typo', description: 'Better text' }],
    });
    const pWithSensor = normalizeCoursePack({
      id: 'pk',
      name: 'Pack A',
      stages: [
        {
          ...baseStage,
          sensors: [{ x: 300, y: 180, w: 64, h: 64, channel: 1 }],
        },
      ],
    });
    expect(computePackVerifySignature(p1)).toBe(computePackVerifySignature(pRenamed));
    expect(computePackVerifySignature(p1)).not.toBe(computePackVerifySignature(pWithSensor));
  });

  test('computeLevelSyncSignatures classifies sensors and float_platforms as entities (not terrain)', async () => {
    const base = createBlankLevel({
      id: 'sync_m55',
      biome: 'sunpetal_meadow',
      sensors: [{ x: 200, y: 200, w: 64, h: 48, channel: 1 }],
      float_platforms: [
        { x: 240, y: 196, tile_count: 3, mode: 'STATIC', rail_index: 0, t_offset: 0, speed: 0 },
      ],
    });
    const baseSigs = computeLevelSyncSignatures(base);

    const movedSensor = {
      ...base,
      sensors: [{ x: 248, y: 180, w: 64, h: 48, channel: 1 as const }],
    };
    const movedFloat = {
      ...base,
      float_platforms: [
        { x: 288, y: 180, tile_count: 3, mode: 'STATIC' as const, rail_index: 0, t_offset: 0, speed: 0 },
      ],
    };
    expect(classifySyncTier(baseSigs, computeLevelSyncSignatures(movedSensor))).toBe('entities');
    expect(classifySyncTier(baseSigs, computeLevelSyncSignatures(movedFloat))).toBe('entities');

    // Structural terrain edits remain full terrain rebuilds
    expect(
      classifySyncTier(
        baseSigs,
        computeLevelSyncSignatures({ ...base, platforms: [{ x: 160, tile_width: 3, tile_height: 1 }] }),
      ),
    ).toBe('terrain');
    expect(
      classifySyncTier(
        baseSigs,
        computeLevelSyncSignatures({ ...base, bridges: [{ x: 320, y: 220, brick_count: 4 }] }),
      ),
    ).toBe('terrain');
    expect(
      classifySyncTier(
        baseSigs,
        computeLevelSyncSignatures({ ...base, props: [{ type: 'lantern_post', x: 400, y: 252 }] }),
      ),
    ).toBe('terrain');

    // Verify StudioViewport3D caches _queuedSigs inside syncLevel
    const vp = Object.create(StudioViewport3D.prototype) as Record<string, any>;
    vp._disposed = false;
    vp._isReady = true;
    vp._isPlaying = false;
    vp._rebuildInFlight = null;
    vp._syncTimer = null;
    vp._rebuildSeq = 0;
    vp._lightingPreset = 'sunny';
    vp._builtSigs = baseSigs;
    vp._queuedLevel = null;
    vp._queuedSigs = null;
    vp._isContextLost = () => false;
    vp._cameraRig = { setWorldBounds: () => {} };
    vp.syncLevel(movedSensor);
    expect(vp._queuedSigs).not.toBeNull();
    expect(classifySyncTier(baseSigs, vp._queuedSigs)).toBe('entities');
    if (vp._syncTimer !== null) clearTimeout(vp._syncTimer);
  });

  test('EditorStore caches getSerializedLevel() and restores selection across undo/redo/cancelTransaction', () => {
    const store = new EditorStore(createBlankLevel({ id: 'sel_undo' }));
    const c0 = store.addEntity('coin', 160, 180)!;
    const c1 = store.addEntity('coin', 240, 180)!;
    const uid1 = store.ensureEntityUid(c1)!;

    // Repeated getSerializedLevel() calls return identical cached reference
    const j1 = store.getSerializedLevel();
    const j2 = store.getSerializedLevel();
    expect(j1).toBe(j2);

    // Select c1, then delete c0 (shifting c1's array index!)
    store.setSelection([c1]);
    store.setSelection([c0]);
    store.deleteSelection();
    expect(store.level.coins.find((c) => c.uid === uid1)).toBeTruthy();

    // Select c1 after shift, then undo deletion -> c1 remains selected by UID!
    const shiftedC1 = store.findRefByUid(uid1)!;
    store.setSelection([shiftedC1]);
    // Perform an unrelated edit while shiftedC1 is selected, then undo
    store.addEntity('coin', 320, 180);
    expect(store.undo()).toBe(true);
    expect(store.selection.length).toBe(1);
    const afterUndoUid = store.level.coins[store.selection[0].index]?.uid;
    expect(afterUndoUid).toBe(uid1);

    // Redo preserves selection snapshot cleanly
    expect(store.redo()).toBe(true);
    expect(store.selection.length).toBe(1);

    // cancelTransaction restores pre-transaction selection
    store.setSelection([shiftedC1]);
    store.beginTransaction();
    store.addEntity('coin', 400, 160);
    store.cancelTransaction();
    expect(store.selection.length).toBe(1);
    expect(store.level.coins[store.selection[0].index]?.uid).toBe(uid1);
  });

  test('build3dJumpEnvelopeArcsForSelection & Viewport3DGizmoManager preserve geos=6, inkMeshes=18, and dispose cleanly', () => {
    const lvl = createBlankLevel({
      id: 'arcs_m55',
      platforms: [
        { x: 144, tile_width: 3, tile_height: 2 },
        { x: 384, tile_width: 2, tile_height: 1 },
        { x: 600, tile_width: 2, tile_height: 1 },
      ],
      bouncepads_medium: [{ x: 260, pad_type: 'WOOD', launch_vy: -430 }],
    });
    const layers = makeAllVisibleLayers();
    expect(isJumpArcAnchorKind('platform_terrace')).toBe(true);
    expect(isJumpArcAnchorKind('bouncepad_medium')).toBe(true);
    expect(isJumpArcAnchorKind('coin')).toBe(false);

    // Caps multi-select at 2 anchor entities
    const arcs = build3dJumpEnvelopeArcsForSelection(
      lvl,
      [
        { kind: 'platform_terrace', index: 0 },
        { kind: 'platform_terrace', index: 1 },
        { kind: 'platform_terrace', index: 2 },
      ],
      layers,
    );
    expect(arcs.some((a) => a.kind === 'walk')).toBe(true);
    expect(arcs.some((a) => a.kind === 'sprint')).toBe(true);
    expect(arcs.length).toBeLessThanOrEqual(6);

    const bpArcs = build3dJumpEnvelopeArcsForSelection(
      lvl,
      [{ kind: 'bouncepad_medium', index: 0 }],
      layers,
    );
    expect(bpArcs.length).toBe(1);
    expect(bpArcs[0].kind).toBe('bounce');

    const scene = new THREE.Scene();
    const gizmos = new Viewport3DGizmoManager(scene);
    gizmos.setJumpEnvelopeArcs([...arcs.slice(0, 2), ...bpArcs], true);
    expect(gizmos.getJumpArcSegCount()).toBeGreaterThan(0);

    // Original 5-key snapshot shape remains untouched
    expect(Object.keys(gizmos.getStateSnapshot()).sort()).toEqual([
      'bestGhostSegCount',
      'ghostSegCount',
      'handleCount',
      'hasBrushGhost',
      'hasSelectionBox',
    ]);

    const geos = new Set<THREE.BufferGeometry>();
    const mats = new Set<THREE.Material>();
    gizmos.collectProtectedResources(geos, mats);
    expect(geos.size).toBe(6);

    const inkMats = [...mats].filter(
      (m) => m instanceof THREE.MeshBasicMaterial && m.color.getHex() === 0x0b1020,
    );
    expect(inkMats.length).toBe(1);
    let inkMeshes = 0;
    gizmos.root.traverse((obj) => {
      const m = obj as THREE.Mesh;
      if (m.isMesh && m.material === inkMats[0]) inkMeshes++;
    });
    expect(inkMeshes).toBe(18);
    for (const m of mats) {
      expect(m).toBeInstanceOf(THREE.MeshBasicMaterial);
    }

    let disposedCount = 0;
    for (const m of mats) m.addEventListener('dispose', () => disposedCount++);

    gizmos.setJumpEnvelopeArcs(arcs, false);
    expect(gizmos.getJumpArcSegCount()).toBe(0);

    gizmos.dispose();
    expect(disposedCount).toBe(mats.size);
    expect(scene.children.length).toBe(0);
  });
});
