import { describe, expect, test } from 'bun:test';
import fs from 'node:fs';
import path from 'node:path';
import * as THREE from 'three';
import { buildTrackRails3D } from '../src/gameplay/entities/tracks';

const ROOT = path.resolve(import.meta.dir, '..');
const hazardsSrc = fs.readFileSync(path.join(ROOT, 'src/gameplay/entities/hazards.ts'), 'utf8');

describe('Graphics Milestone 43 — Static Track Rails & Spike Row Beds Batching', () => {
  test('buildTrackRails3D merges multi-track brass bars/sleeves/rings and rivets into 2 draw calls', () => {
    const parent = new THREE.Group();
    const disposables: Array<{ dispose?: () => void }> = [];

    buildTrackRails3D(
      parent,
      [
        {
          uid: 'tr_a',
          mode: 'ping_pong',
          speed: 80,
          nodes: [
            { x: 100, y: 200 },
            { x: 220, y: 160 },
            { x: 340, y: 200 },
          ],
        },
        {
          uid: 'tr_b',
          mode: 'open_drop',
          speed: 100,
          nodes: [
            { x: 500, y: 180 },
            { x: 660, y: 180 },
          ],
        },
      ],
      disposables,
    );

    const meshes: THREE.Mesh[] = [];
    parent.traverse((o) => {
      if ((o as THREE.Mesh).isMesh) meshes.push(o as THREE.Mesh);
    });
    expect(meshes.map((m) => m.name).sort()).toEqual(['TracksBrass_Merged', 'TracksRivets_Merged']);
    for (const m of meshes) {
      expect(m.geometry.getAttribute('position').count).toBeGreaterThan(0);
      expect(m.geometry.getAttribute('normal').count).toBeGreaterThan(0);
    }
    for (const d of disposables) d.dispose?.();
  });

  test('hazards.ts preserves vertex colors when merging static SpikeRowBeds_Merged and skips parented rows', () => {
    expect(hazardsSrc).toContain("const allHaveColor = geos.every((g) => Boolean(g.getAttribute('color')));");
    expect(hazardsSrc).toContain("if (attr === 'color' && allHaveColor) continue;");
    expect(hazardsSrc).toContain("bedsMesh.name = 'SpikeRowBeds_Merged';");
    expect(hazardsSrc).toContain('if (rItem.parentUid) {');
    expect(hazardsSrc).toContain('bedGeo.translate(bedPos.x, bedPos.y, bedPos.z);');
  });
});
