import { describe, expect, test } from 'bun:test';
import fs from 'node:fs';
import path from 'node:path';
import * as THREE from 'three';
import {
  Viewport3DGizmoManager,
  hitTest3dHandles,
} from '../src/editor/viewport3dGizmos';
import { SandboxEntities } from '../src/gameplay/entities/index';
import { createBlankLevel } from '../src/level/codec';
import { EditorStore } from '../src/editor/state';

const ROOT = path.resolve(import.meta.dir, '..');

describe('Milestone 2: 60fps 3D Drag, Gizmos, Brush Ghosts & Alt-Clone', () => {
  test('hitTest3dHandles picks nearest resize/patrol handle within radius and ignores distant clicks', () => {
    const handles = [
      { kind: 'resize_w' as const, x: 100, y: 180, cursor: 'ew-resize' },
      { kind: 'resize_e' as const, x: 196, y: 180, cursor: 'ew-resize' },
      { kind: 'patrol_0' as const, x: 240, y: 220, cursor: 'ew-resize' },
    ];
    expect(hitTest3dHandles(handles, 105, 184, 14)?.kind).toBe('resize_w');
    expect(hitTest3dHandles(handles, 243, 218, 14)?.kind).toBe('patrol_0');
    expect(hitTest3dHandles(handles, 300, 300, 14)).toBeNull();
  });

  test('Viewport3DGizmoManager renders selection box, diamond patrol/square resize handles, and brush ghost using only MeshBasicMaterial', () => {
    const scene = new THREE.Scene();
    const gizmos = new Viewport3DGizmoManager(scene);

    // Initially hidden
    expect(gizmos.getStateSnapshot()).toEqual({
      hasSelectionBox: false,
      handleCount: 0,
      hasBrushGhost: false,
      ghostSegCount: 0,
      bestGhostSegCount: 0,
    });

    gizmos.setSelectionBox({ x: 144, y: 156, w: 96, h: 48 });
    gizmos.setHandles(
      [
        { kind: 'resize_e', x: 240, y: 180, cursor: 'ew-resize' },
        { kind: 'patrol_0', x: 120, y: 180, cursor: 'ew-resize' },
      ],
      'patrol_0',
    );
    expect(gizmos.getStateSnapshot()).toEqual({
      hasSelectionBox: true,
      handleCount: 2,
      hasBrushGhost: false,
      ghostSegCount: 0,
      bestGhostSegCount: 0,
    });

    gizmos.setBrushGhost({ x: 300, y: 160, w: 48, h: 16 }, 0x34d399);
    expect(gizmos.getStateSnapshot().hasBrushGhost).toBe(true);

    const geos = new Set<THREE.BufferGeometry>();
    const mats = new Set<THREE.Material>();
    gizmos.collectProtectedResources(geos, mats);
    expect(geos.size).toBe(6); // unitPlane, ring, dot, backRing, backDot, handle
    expect(mats.size).toBeGreaterThanOrEqual(5);
    for (const m of mats) {
      expect(m).toBeInstanceOf(THREE.MeshBasicMaterial);
    }

    // Offset drag keeps gizmos live without rebuilding
    gizmos.setSelectionBox({ x: 144, y: 156, w: 96, h: 48 }, { dx: 48, dy: -24 });
    gizmos.dispose();
    expect(scene.children.length).toBe(0);
  });

  test('SandboxEntities.setEntityVisualOffset moves and restores real Object3D nodes without rebuilds', () => {
    const ent = Object.create(SandboxEntities.prototype) as Record<string, any>;
    const spiderNode = new THREE.Object3D();
    spiderNode.position.set(4, 2, 0);
    const coinNode = new THREE.Object3D();
    coinNode.position.set(6, 3, 0);
    const coinBase = new THREE.Vector3(6, 3, 0);

    ent._levelCache = {};
    ent._visualDragOriginals = new Map();
    ent._coinDragActive = false;
    ent._spiders = [{ node: spiderNode }];
    ent._coins = [{ node: coinNode, basePos: coinBase }];
    ent._coinInstancedMeshes = [];

    expect(ent.setEntityVisualOffset('spider', 0, 1.5, -0.5)).toBe(true);
    expect(spiderNode.position.x).toBeCloseTo(5.5, 4);
    expect(spiderNode.position.y).toBeCloseTo(1.5, 4);

    expect(ent.setEntityVisualOffset('coin', 0, 2.0, 1.0)).toBe(true);
    expect(coinNode.position.x).toBeCloseTo(8.0, 4);
    expect(coinBase.x).toBeCloseTo(8.0, 4);

    expect(ent.setEntityVisualOffset('platform_terrace', 0, 1, 1)).toBe(false);

    ent.clearEntityVisualOffsets();
    expect(spiderNode.position.x).toBeCloseTo(4, 4);
    expect(spiderNode.position.y).toBeCloseTo(2, 4);
    expect(coinNode.position.x).toBeCloseTo(6, 4);
    expect(coinBase.x).toBeCloseTo(6, 4);
  });

  test('duplicateSelection strips cloned UIDs so clones never collide', () => {
    const level = createBlankLevel({ id: 'clone_uid_test' });
    const store = new EditorStore(level);
    const c0 = store.addEntity('coin', 160, 180)!;
    const origUid = store.ensureEntityUid(c0)!;
    store.setSelection([c0]);
    const duped = store.duplicateSelection(0);
    expect(duped.length).toBe(1);
    const cloned = store.level.coins[duped[0].index];
    expect(cloned.uid).toBeUndefined();
    expect(store.level.coins[c0.index].uid).toBe(origUid);
  });

  test('chrome.ts uses compact 3D Ready pill and stays under 4500 lines with zero tofu', () => {
    const chromeSrc = fs.readFileSync(path.join(ROOT, 'src/editor/chrome.ts'), 'utf8');
    expect(chromeSrc).toContain("'3D Ready'");
    expect(chromeSrc.split('\n').length).toBeLessThan(4500);
    const tofu = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u;
    for (const rel of [
      'src/editor/viewport3dGizmos.ts',
      'src/editor/viewport3d.ts',
      'src/editor/main.ts',
      'src/editor/chrome.ts',
    ]) {
      expect(tofu.test(fs.readFileSync(path.join(ROOT, rel), 'utf8'))).toBe(false);
    }
  });
});
