import { describe, expect, test } from 'bun:test';
import * as THREE from 'three';
import { Viewport3DGizmoManager } from '../src/editor/viewport3dGizmos';

describe('Graphics Milestone 22 — Studio 3D Gizmo High-Contrast Ink Outlines', () => {
  test('adds shared dark ink backing outlines using only MeshBasicMaterial and frees all resources on dispose', () => {
    const scene = new THREE.Scene();
    const mgr = new Viewport3DGizmoManager(scene);

    mgr.setSelectionBox({ x: 120, y: 180, w: 96, h: 32 });
    mgr.setBrushGhost({ x: 240, y: 140, w: 48, h: 48 }, 0xffd166);
    mgr.setHandles([
      { kind: 'resize_e', x: 216, y: 196, cursor: 'ew-resize' },
      { kind: 'patrol_0', x: 300, y: 180, cursor: 'move' },
    ]);

    const geos = new Set<THREE.BufferGeometry>();
    const mats = new Set<THREE.Material>();
    mgr.collectProtectedResources(geos, mats);

    expect(geos.size).toBe(6); // unitPlane, ring, dot, backRing, backDot, handle
    const inkMats = [...mats].filter(
      (m) => m instanceof THREE.MeshBasicMaterial && m.color.getHex() === 0x0b1020,
    );
    expect(inkMats.length).toBe(1);
    for (const m of mats) {
      expect(m).toBeInstanceOf(THREE.MeshBasicMaterial);
    }

    let inkMeshes = 0;
    let disposedCount = 0;
    for (const m of mats) m.addEventListener('dispose', () => disposedCount++);
    mgr.root.traverse((obj) => {
      const mesh = obj as THREE.Mesh;
      if (mesh.isMesh && mesh.material === inkMats[0]) {
        inkMeshes++;
      }
    });
    // 2 reticle (ring+dot) + 4 selection back bars + 4 ghost back bars + 8 handle back planes = 18
    expect(inkMeshes).toBe(18);

    // Confirm drag offset moves handle back meshes in lockstep
    mgr.setSelectionBox({ x: 120, y: 180, w: 96, h: 32 }, { dx: 48, dy: 0 });
    const handleBacks = mgr.root.children.filter(
      (c) => (c as THREE.Mesh).isMesh && (c as THREE.Mesh).material === inkMats[0] && c.visible,
    );
    expect(handleBacks.length).toBe(2);
    expect(handleBacks[0].scale.x).toBeCloseTo(1.32, 4);

    mgr.dispose();
    expect(disposedCount).toBe(mats.size);
    expect(mgr.root.parent).toBeNull();
  });
});
