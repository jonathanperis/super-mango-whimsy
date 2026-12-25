import { describe, expect, test } from 'bun:test';
import * as THREE from 'three';
import { createBlankLevel } from '../src/level/codec';
import { ClearCheckTracker, computeClearCheckDigest } from '../src/editor/clearCheck';
import { Viewport3DGizmoManager } from '../src/editor/viewport3dGizmos';
import type { GhostPoint } from '../src/editor/state';

function makeJumpGhost(): GhostPoint[] {
  return [
    { x: 64, y: 252, vx: 120, vy: 0, onGround: true, wonder: false, t: 0 },
    { x: 96, y: 220, vx: 120, vy: -220, onGround: false, wonder: false, t: 0.1 },
    { x: 132, y: 184, vx: 120, vy: -40, onGround: false, wonder: false, t: 0.2 },
    { x: 168, y: 196, vx: 120, vy: 80, onGround: false, wonder: false, t: 0.3 },
    { x: 204, y: 252, vx: 120, vy: 0, onGround: true, wonder: true, t: 0.4 },
    { x: 248, y: 252, vx: 140, vy: 0, onGround: true, wonder: true, t: 0.5 },
  ];
}

describe('ClearCheckTracker & digest', () => {
  test('digest ignores display-only metadata and invalidates on gameplay edits', () => {
    const base = createBlankLevel({ id: 'cc_test', name: 'First Title' });
    const d0 = computeClearCheckDigest(base);

    const renamed = {
      ...base,
      name: 'Renamed Stage',
      description: 'Updated description text',
      creatorName: 'Jonathan',
      creatorSeal: 'seal_abc123',
    };
    expect(computeClearCheckDigest(renamed)).toBe(d0);

    const edited = { ...base, coins: [...base.coins, { x: 200, y: 180 }] };
    expect(computeClearCheckDigest(edited)).not.toBe(d0);
  });

  test('0-checkpoint stage seals on single start-to-goal clear', () => {
    const lvl = createBlankLevel({ id: 'cc_zero', name: 'Zero CP', checkpoints: [] });
    const tracker = new ClearCheckTracker(lvl);
    expect(tracker.isVerified()).toBe(false);
    expect(tracker.getStatus().totalCount).toBe(1);

    tracker.beginAttempt(null);
    const res = tracker.recordClear(12.34);
    expect(res.counted).toBe(true);
    expect(res.allCleared).toBe(true);
    expect(tracker.isVerified()).toBe(true);
  });

  test('2-checkpoint stage requires Start + CP#1 + CP#2 and rejects arbitrary cursor spawn', () => {
    const lvl = createBlankLevel({
      id: 'cc_multi',
      name: 'Multi CP',
      checkpoints: [
        { x: 320, y: 252 },
        { x: 640, y: 252 },
      ],
    });
    const tracker = new ClearCheckTracker(lvl);
    expect(tracker.getStatus().totalCount).toBe(3);

    // Arbitrary cursor spawn cannot seal
    expect(tracker.beginAttempt({ x: 500, y: 200 })).toBeNull();
    const skipped = tracker.recordClear(5.0);
    expect(skipped.counted).toBe(false);
    expect(tracker.isVerified()).toBe(false);

    // Clear from Start
    expect(tracker.beginAttempt(null)).toBe('start');
    const s1 = tracker.recordClear(22.1);
    expect(s1.counted).toBe(true);
    expect(s1.allCleared).toBe(false);
    expect(s1.clearedCount).toBe(1);
    expect(s1.nextPending?.id).toBe('cp-0');

    // Clear from CP #1 (via near-position match)
    expect(tracker.beginAttempt({ x: 328, y: 250 })).toBe('cp-0');
    const s2 = tracker.recordClear(14.5);
    expect(s2.allCleared).toBe(false);
    expect(s2.clearedCount).toBe(2);
    expect(s2.nextPending?.id).toBe('cp-1');

    // Clear from CP #2 (explicit segment ID)
    expect(tracker.beginAttempt({ x: 640, y: 252 }, 'cp-1')).toBe('cp-1');
    const s3 = tracker.recordClear(8.2);
    expect(s3.allCleared).toBe(true);
    expect(tracker.isVerified()).toBe(true);

    // Display edit preserves seal
    const renamed = { ...lvl, name: 'Multi CP Final' };
    expect(tracker.syncLevel(renamed)).toBe(false);
    expect(tracker.isVerified()).toBe(true);

    // Structural edit revokes seal
    const modified = { ...lvl, platforms: [...lvl.platforms, { x: 420, tile_height: 1, tile_width: 2 }] };
    expect(tracker.syncLevel(modified)).toBe(true);
    expect(tracker.isVerified()).toBe(false);
    expect(tracker.getStatus().clearedCount).toBe(0);
  });
});

describe('Viewport3DGizmoManager 3D ghost trails', () => {
  test('renders pooled MeshBasicMaterial ghost ribbons & apex dots, toggles visibility, protects resources, disposes cleanly', () => {
    const scene = new THREE.Scene();
    const gizmos = new Viewport3DGizmoManager(scene);
    const latest = makeJumpGhost();
    const best = latest.slice(0, 4);

    gizmos.setGhostTrails(latest, best, true);
    const snap = gizmos.getStateSnapshot();
    expect(snap.ghostSegCount).toBe(latest.length - 1);
    expect(snap.bestGhostSegCount).toBe(best.length - 1);

    // Verify all ghost materials are MeshBasicMaterial (0 extra WebGLPrograms) and protected
    const geos = new Set<THREE.BufferGeometry>();
    const mats = new Set<THREE.Material>();
    gizmos.collectProtectedResources(geos, mats);
    for (const groupName of ['studio-ghost-trail', 'studio-best-ghost-trail']) {
      const grp = gizmos.root.getObjectByName(groupName) as THREE.Group;
      expect(grp).toBeTruthy();
      expect(grp.visible).toBe(true);
      for (const child of grp.children) {
        const mesh = child as THREE.Mesh;
        expect(mesh.material).toBeInstanceOf(THREE.MeshBasicMaterial);
        expect(mats.has(mesh.material as THREE.Material)).toBe(true);
      }
    }

    // Hidden toggles cleanly
    gizmos.setGhostTrails(latest, best, false);
    const hiddenSnap = gizmos.getStateSnapshot();
    expect(hiddenSnap.ghostSegCount).toBe(0);
    expect(hiddenSnap.bestGhostSegCount).toBe(0);

    gizmos.dispose();
    expect(scene.children.length).toBe(0);
  });
});
