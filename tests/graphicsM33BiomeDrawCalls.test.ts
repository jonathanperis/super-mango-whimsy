import { describe, expect, test } from 'bun:test';
import fs from 'node:fs';
import path from 'node:path';

const REPO_ROOT = path.resolve(import.meta.dir, '..');

describe('Graphics Milestone 33 — Instanced Spike Row & Platform Draw-Call Batching', () => {
  test('hazards.ts batches spike rows and spike platforms via InstancedMesh and skips collar shadow draws', () => {
    const src = fs.readFileSync(path.join(REPO_ROOT, 'src/gameplay/entities/hazards.ts'), 'utf8');
    expect(src).toContain('function _appendInstancedSpikeTiles(');
    expect(src).toContain('new THREE.InstancedMesh(sub.geometry, sub.material, count)');
    expect(src).toContain('castShadow: idxCount > 500');
    expect(src).toContain('Inst_SpikeRow_');
    expect(src).toContain('Inst_SpikePlat_');
    expect(src).not.toContain("node.position.copy(to3D(rx + (t + 0.5) * SPIKE_TILE_W, FLOOR_Y, ACTOR_Z));");
    expect(src).not.toContain("node.position.copy(to3D(sx + (t + 0.5) * SPIKE_PLAT_PIECE_W, sy, ACTOR_Z));");
  });
});
