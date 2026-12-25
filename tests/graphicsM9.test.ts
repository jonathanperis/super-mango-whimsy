import { describe, expect, test } from 'bun:test';
import fs from 'node:fs';
import path from 'node:path';
import * as THREE from 'three';
import { getBiomeAssetManifest } from '../src/themes/registry';
import { buildSkyCloudBankProto } from '../src/render/biomes/cloudspireSkyway';
import { buildGlacierPeakProto } from '../src/render/biomes/frostbiteGlacier';
import {
  buildVolcanicBasaltRidgeProto,
  buildVolcanicBoulderProto,
  buildVolcanicCalderaPeakProto,
  buildVolcanicCliffOutcropProto,
} from '../src/render/biomes/magmaBasalt';
import { buildCastleTorchHaloProto } from '../src/render/biomes/obsidianKeep';

const REPO_ROOT = path.resolve(import.meta.dir, '..');

function countGeoTris(geo: THREE.BufferGeometry): number {
  if (geo.index) return Math.floor(geo.index.count / 3);
  return geo.attributes.position ? Math.floor(geo.attributes.position.count / 3) : 0;
}

function hasSmoothSharedNormals(geo: THREE.BufferGeometry): boolean {
  const pos = geo.attributes.position as THREE.BufferAttribute;
  const nrm = geo.attributes.normal as THREE.BufferAttribute;
  const firstByKey = new Map<string, [number, number, number]>();
  let sharedPairs = 0;
  let smoothPairs = 0;
  for (let i = 0; i < pos.count; i++) {
    const key = `${pos.getX(i).toFixed(3)},${pos.getY(i).toFixed(3)},${pos.getZ(i).toFixed(3)}`;
    const nx = nrm.getX(i);
    const ny = nrm.getY(i);
    const nz = nrm.getZ(i);
    const prev = firstByKey.get(key);
    if (!prev) {
      firstByKey.set(key, [nx, ny, nz]);
      continue;
    }
    sharedPairs++;
    const dot = prev[0] * nx + prev[1] * ny + prev[2] * nz;
    if (dot > 0.995) smoothPairs++;
  }
  return sharedPairs > 0 && smoothPairs / sharedPairs > 0.85;
}

describe('Graphics Milestone 9 — Per-biome visual craft fixes (Worlds 3–7)', () => {
  test('cloudspire_skyway manifest includes grass_tuft and meadow_bush while World 1 stays intact', () => {
    const sky = getBiomeAssetManifest('cloudspire_skyway');
    expect(sky.worldBaseModels).toContain('grass_tuft');
    expect(sky.worldBaseModels).toContain('meadow_bush');
    expect(sky.worldBaseModels).toContain('flower_cluster');

    const meadow = getBiomeAssetManifest('sunpetal_meadow');
    expect(meadow.worldBaseModels).toContain('grass_tuft');
    expect(meadow.worldBaseModels).toContain('meadow_bush');
    expect(meadow.usesMeadowLandmarks).toBe(true);
  });

  test('glacier peaks and volcanic rock prototypes render with smooth clay normals and uNormalScale 0 on backdrops', () => {
    const glacier = buildGlacierPeakProto({});
    expect(hasSmoothSharedNormals(glacier.geometry)).toBe(true);
    expect((glacier.material as THREE.ShaderMaterial).uniforms.uNormalScale.value).toBe(0);
    glacier.geometry.dispose();
    glacier.material.dispose();

    const wind = { value: 0 };
    const caldera = buildVolcanicCalderaPeakProto({}, wind);
    expect((caldera.material as THREE.ShaderMaterial).uniforms.uNormalScale.value).toBe(0);
    caldera.geometry.dispose();
    caldera.material.dispose();

    const ridge = buildVolcanicBasaltRidgeProto({}, wind);
    expect(hasSmoothSharedNormals(ridge.geometry)).toBe(true);
    expect((ridge.material as THREE.ShaderMaterial).uniforms.uNormalScale.value).toBe(0);
    ridge.geometry.dispose();
    ridge.material.dispose();

    const boulder = buildVolcanicBoulderProto({}, wind);
    expect(hasSmoothSharedNormals(boulder.geometry)).toBe(true);
    boulder.geometry.dispose();
    boulder.material.dispose();

    const outcrop = buildVolcanicCliffOutcropProto({}, wind);
    expect(hasSmoothSharedNormals(outcrop.geometry)).toBe(true);
    outcrop.geometry.dispose();
    outcrop.material.dispose();
  });

  test('cloudspire cloud bank stays under 900 tris and obsidian torch halo preserves 1.9x1.9 bbox', () => {
    const cloud = buildSkyCloudBankProto({});
    expect(countGeoTris(cloud.geometry)).toBeLessThan(900);
    expect((cloud.material as THREE.ShaderMaterial).uniforms.uNormalScale.value).toBe(0);
    cloud.geometry.dispose();
    cloud.material.dispose();

    const halo = buildCastleTorchHaloProto();
    halo.geometry.computeBoundingBox();
    const bb = halo.geometry.boundingBox!;
    expect(bb.max.x - bb.min.x).toBeCloseTo(1.9, 3);
    expect(bb.max.y - bb.min.y).toBeCloseTo(1.9, 3);
    halo.geometry.dispose();
    halo.material.dispose();
  });

  test('dioramaScene and style.css wire M9 snow glints, Whimsy iridescence, feathered sun disk, and wider desktop pill', () => {
    const dioramaSrc = fs.readFileSync(path.join(REPO_ROOT, 'src/render/dioramaScene.ts'), 'utf8');
    expect(dioramaSrc).toContain('clay-diorama-v1');
    expect(dioramaSrc).toContain('cSnowPhase');
    expect(dioramaSrc).toContain('cPearlCol');
    expect(dioramaSrc).toContain('smoothstep(0.980, 0.992, sunDiskDot)');

    const cssSrc = fs.readFileSync(path.join(REPO_ROOT, 'src/ui/style.css'), 'utf8');
    expect(cssSrc).toContain('max-width: 248px;');
  });
});
