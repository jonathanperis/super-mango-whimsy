import { describe, expect, test } from 'bun:test';
import fs from 'node:fs';
import path from 'node:path';

const REPO_ROOT = path.resolve(import.meta.dir, '..');

describe('Graphics Milestone 36 — Non-Meadow SpikePlatform Trim & CloudDeck Batching', () => {
  test('hazards.ts merges SpikePlatform top/bottom flanges and chain collars into one SpikePlatformTrim mesh', () => {
    const src = fs.readFileSync(path.join(REPO_ROOT, 'src/gameplay/entities/hazards.ts'), 'utf8');
    expect(src).toContain("import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';");
    expect(src).toContain('function _mergeStaticTrimParts(');
    expect(src).toContain("trimMesh.name = 'SpikePlatformTrim';");
    expect(src).not.toContain('const topFlange = new THREE.Mesh(');
    expect(src).not.toContain('const botFlange = new THREE.Mesh(');
    expect(src).not.toContain('const collar = new THREE.Mesh(collarGeo, trimMat);');
  });

  test('worldBuilder.ts batches Cloudspire cloud deck platforms into CloudDecks_Merged', () => {
    const src = fs.readFileSync(path.join(REPO_ROOT, 'src/render/worldBuilder.ts'), 'utf8');
    expect(src).toContain('const cloudDeckGeos: THREE.BufferGeometry[] = [];');
    expect(src).toContain('cloudDeckGeos.push(deckGeo);');
    expect(src).toContain("deckInst.name = 'CloudDecks_Merged';");
    expect(src).not.toContain('deckInst.name = `CloudDeck_${i}`;');
  });
});
