import { describe, expect, test } from 'bun:test';
import fs from 'node:fs';
import path from 'node:path';

const REPO_ROOT = path.resolve(import.meta.dir, '..');

describe('Graphics Milestone 38 — Stage-Hop Disposal Guards & Axe/Saw Hardware Batching', () => {
  test('hazards.ts batches AxeMountingBrackets via InstancedMesh and merges SawTrackSlots', () => {
    const src = fs.readFileSync(path.join(REPO_ROOT, 'src/gameplay/entities/hazards.ts'), 'utf8');
    expect(src).toContain("bracketInst.name = 'Inst_AxeMountingBrackets';");
    expect(src).not.toContain('const bracket = new THREE.Mesh(crestGeo, crestMat);');
    expect(src).toContain("sawBedsMesh.name = 'SawTrackSlots_Merged';");
    expect(src).not.toContain('const sawBed = new THREE.Mesh(bedGeo, sawBedMat);');
  });

  test('worldBuilder.ts and entities/index.ts maintain clean biome-cache & AssetVault disposal on stage hops', () => {
    const wb = fs.readFileSync(path.join(REPO_ROOT, 'src/render/worldBuilder.ts'), 'utf8');
    for (const fn of [
      'disposeMagmaBasaltCaches()',
      'disposeCloudspireSkywayCaches()',
      'disposeObsidianKeepCaches()',
      'disposeFrostbiteGlacierCaches()',
      'disposeStarlightWhimsyCaches()',
      'sharedAssetVault.releaseTexture(texKey)',
      'sharedAssetVault.releaseGltf(gltfUrl)',
      'sharedInteractionField.reset()',
    ]) {
      expect(wb).toContain(fn);
    }
    const ent = fs.readFileSync(path.join(REPO_ROOT, 'src/gameplay/entities/index.ts'), 'utf8');
    expect(ent).toContain('this._levelDisposables[i]?.dispose?.();');
    expect(ent).toContain('this._levelDisposables.length = 0;');
  });
});
