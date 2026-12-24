import { describe, expect, test } from 'bun:test';
import * as THREE from 'three';
import {
  WORLD2_PHASE_1,
  WORLD4_PHASE_1,
  WORLD7_PHASE_1,
} from '../src/level/worlds';
import {
  buildCanopyArchTreeProto,
  buildCanopyDistantGroveProto,
  buildCanopyForegroundFernProto,
  buildCanopyOverstoryBoughProto,
  buildCanopyUnderstoryRidgeProto,
} from '../src/render/biomes/canopyGlade';
import {
  buildSkyCloudBankProto,
  buildSkyIsleBgProto,
} from '../src/render/biomes/cloudspireSkyway';
import {
  buildFrostedPineProto,
  buildGlacierPeakProto,
} from '../src/render/biomes/frostbiteGlacier';
import {
  buildVolcanicBasaltRidgeProto,
  buildVolcanicCalderaPeakProto,
} from '../src/render/biomes/magmaBasalt';
import { buildCastleColonnadeArchProto } from '../src/render/biomes/obsidianKeep';
import {
  buildWhimsyCrescentSpireProto,
  buildWhimsyDreamTreeProto,
  buildWhimsyFloatingIsleProto,
} from '../src/render/biomes/starlightWhimsy';
import { buildSandboxWorld } from '../src/render/worldBuilder';

const STUB_GLTF_LOADER = {
  dracoLoader: true,
  loadAsync: () => Promise.reject(new Error('offline test stub')),
} as any;

function countGeoTris(geo: THREE.BufferGeometry): number {
  if (geo.index) return Math.floor(geo.index.count / 3);
  const pos = geo.attributes.position;
  return pos ? Math.floor(pos.count / 3) : 0;
}

function countObjectTris(obj: THREE.Object3D): number {
  let tris = 0;
  obj.traverse((c: any) => {
    if (!c.isMesh || !c.geometry) return;
    const count = c.isInstancedMesh ? c.count : 1;
    tris += countGeoTris(c.geometry) * count;
  });
  return tris;
}

function assertZeroNormalScale(obj: THREE.Object3D, label: string): void {
  let checked = 0;
  obj.traverse((c: any) => {
    if (!c.isMesh) return;
    const m = c.material as THREE.ShaderMaterial;
    if (m?.uniforms?.uNormalScale) {
      expect({ label, name: c.name, nrm: m.uniforms.uNormalScale.value }).toEqual({
        label,
        name: c.name,
        nrm: 0,
      });
      checked++;
    }
  });
  expect(checked).toBeGreaterThan(0);
}

describe('Whole-game biome performance & batching budgets (Worlds 2–7)', () => {
  test('all distant backdrop prototypes disable screen-space normal maps (uNormalScale === 0)', () => {
    const dummyWind = { value: 0 };
    const groups: Array<[string, THREE.Object3D]> = [
      ['canopy_distant_grove', buildCanopyDistantGroveProto({})],
      ['canopy_understory_ridge', buildCanopyUnderstoryRidgeProto({})],
      ['canopy_arch_tree', buildCanopyArchTreeProto({}, dummyWind)],
      ['canopy_overstory_bough', buildCanopyOverstoryBoughProto({}, dummyWind)],
    ];
    for (const [label, g] of groups) {
      assertZeroNormalScale(g, label);
    }

    const pairs: Array<[string, { geometry: THREE.BufferGeometry; material: THREE.Material }]> = [
      ['volcanic_caldera_peak', buildVolcanicCalderaPeakProto({}, dummyWind)],
      ['volcanic_basalt_ridge', buildVolcanicBasaltRidgeProto({}, dummyWind)],
      ['sky_cloud_bank', buildSkyCloudBankProto({})],
      ['sky_isle_bg', buildSkyIsleBgProto({})],
      ['castle_colonnade_arch', buildCastleColonnadeArchProto({})],
      ['glacier_peak', buildGlacierPeakProto({})],
      ['frosted_pine', buildFrostedPineProto({})],
      ['whimsy_crescent_spire', buildWhimsyCrescentSpireProto({})],
      ['whimsy_floating_isle', buildWhimsyFloatingIsleProto({})],
      ['whimsy_dream_tree', buildWhimsyDreamTreeProto({})],
    ];
    for (const [label, pair] of pairs) {
      const m = pair.material as THREE.ShaderMaterial;
      expect({ label, nrm: m.uniforms.uNormalScale.value }).toEqual({ label, nrm: 0 });
      pair.geometry.dispose();
      pair.material.dispose();
    }
  });

  test('trimmed biome prop prototypes meet triangle budgets', () => {
    const fern = buildCanopyForegroundFernProto({ value: 0 });
    expect(countObjectTris(fern)).toBeLessThan(2000);

    const cloud = buildSkyCloudBankProto({});
    expect(countGeoTris(cloud.geometry)).toBeLessThan(900);
    cloud.geometry.dispose();
    cloud.material.dispose();

    const pine = buildFrostedPineProto({});
    expect(countGeoTris(pine.geometry)).toBeLessThanOrEqual(2400);
    pine.geometry.dispose();
    pine.material.dispose();

    const dreamTree = buildWhimsyDreamTreeProto({});
    expect(countGeoTris(dreamTree.geometry)).toBeLessThan(2000);
    dreamTree.geometry.dispose();
    dreamTree.material.dispose();
  });

  test('World 2 stays under 260k static tris and Worlds 4 & 7 batch animated setpieces into single InstancedMeshes', async () => {
    const w2 = await buildSandboxWorld(null, WORLD2_PHASE_1, STUB_GLTF_LOADER, null);
    try {
      expect(countObjectTris(w2.worldGroup)).toBeLessThan(260000);
    } finally {
      w2.dispose();
    }

    const w4 = await buildSandboxWorld(null, WORLD4_PHASE_1, STUB_GLTF_LOADER, null);
    try {
      const lanterns = w4.worldGroup.getObjectByName('SkyLanternKites') as THREE.InstancedMesh | undefined;
      expect(lanterns?.isInstancedMesh).toBe(true);
      expect(lanterns!.count).toBe(6);
      expect(w4.worldGroup.getObjectByName('SkyLanternKite_0')).toBeUndefined();
    } finally {
      w4.dispose();
    }

    const w7 = await buildSandboxWorld(null, WORLD7_PHASE_1, STUB_GLTF_LOADER, null);
    try {
      const orreries = w7.worldGroup.getObjectByName('WhimsyOrreries') as THREE.InstancedMesh | undefined;
      expect(orreries?.isInstancedMesh).toBe(true);
      expect(orreries!.count).toBeGreaterThan(0);
      expect(w7.worldGroup.getObjectByName('WhimsyOrrery_0')).toBeUndefined();
    } finally {
      w7.dispose();
    }
  });
});
