import { describe, expect, test } from 'bun:test';
import fs from 'node:fs';
import path from 'node:path';
import type * as THREE from 'three';
import { FLOOR_Y, TILE_SIZE, platformTopY } from '../src/level/coordinates';
import { buildCanopyArchTreeProto } from '../src/render/biomes/canopyGlade';
import {
  buildGlacierCrystalClusterProto,
  buildGlacierIceFloeProto,
  buildGlacierIcicleClusterProto,
} from '../src/render/biomes/frostbiteGlacier';
import { buildVolcanicBasaltRidgeProto } from '../src/render/biomes/magmaBasalt';
import { buildCastleChainHangProto } from '../src/render/biomes/obsidianKeep';
import {
  computeFloorPropExclusions,
  computePlatformPropExclusions,
} from '../src/render/worldBuilder';

const REPO_ROOT = path.resolve(import.meta.dir, '..');

describe('Graphics Milestone 15 — Spike clearance root fix & Biome Hero Craft Pass 2', () => {
  test('computeFloorPropExclusions excludes real floor-seated y=236 (FLOOR_Y - 16) spike rows', () => {
    const spikeX = 244;
    const spikeTiles = 2;
    const ex = computeFloorPropExclusions({
      spike_rows: [
        { x: spikeX, y: FLOOR_Y - 16, tile_count: spikeTiles }, // real Worlds 2–7 floor spike Y (236)
        { x: 960, y: FLOOR_Y - 120, tile_count: 2 },
      ],
    } as any);

    const sx0 = spikeX / TILE_SIZE;
    const sx1 = sx0 + spikeTiles;
    expect(ex.some((iv) => iv.x0 <= sx0 - 0.18 && iv.x1 >= sx1 + 0.18)).toBe(true);

    const elevX0 = 960 / TILE_SIZE;
    expect(ex.some((iv) => iv.x0 <= elevX0 && iv.x1 >= elevX0 + 2)).toBe(false);
  });

  test('computePlatformPropExclusions excludes spike rows seated on a platform top and skips distant rows', () => {
    const platTh = 4;
    const pTopPx = platformTopY(platTh);
    const platSpikeX = 320;
    const platSpikeTiles = 2;
    const ex = computePlatformPropExclusions(
      {
        platforms: [{ x: 288, tile_width: 6, tile_height: platTh }],
        spike_rows: [
          { x: platSpikeX, y: pTopPx - 16, tile_count: platSpikeTiles },
          { x: 320, y: FLOOR_Y - 16, tile_count: 2 }, // floor row below platform
          { x: 960, y: pTopPx - 16, tile_count: 2 }, // far horizontally
        ],
      } as any,
      0,
    );

    const sx0 = platSpikeX / TILE_SIZE;
    const sx1 = sx0 + platSpikeTiles;
    expect(ex.some((iv) => iv.x0 <= sx0 - 0.18 && iv.x1 >= sx1 + 0.18)).toBe(true);
    expect(ex.some((iv) => iv.x0 >= 55)).toBe(false);
  });

  test('Magma Basalt ridges keep uNormalScale === 0 with boosted warm caldera bounce', () => {
    const ridge = buildVolcanicBasaltRidgeProto({}, { value: 0 });
    const mat = ridge.material as THREE.ShaderMaterial;
    expect(mat.uniforms.uNormalScale.value).toBe(0);
    expect(mat.uniforms.uBounceStrength.value).toBeGreaterThanOrEqual(0.25);
    ridge.geometry.dispose();
    mat.dispose();
  });

  test('Frostbite Glacier crystal, icicle & floe refraction/bounce and snow glint are upgraded', () => {
    const crystal = buildGlacierCrystalClusterProto();
    const icicle = buildGlacierIcicleClusterProto();
    const floe = buildGlacierIceFloeProto();
    const cMat = crystal.material as THREE.ShaderMaterial;
    const iMat = icicle.material as THREE.ShaderMaterial;
    const fMat = floe.material as THREE.ShaderMaterial;

    expect(cMat.uniforms.uRefraction.value).toBeGreaterThanOrEqual(0.92);
    expect(cMat.uniforms.uBounceStrength.value).toBeGreaterThanOrEqual(0.35);
    expect(iMat.uniforms.uRefraction.value).toBeGreaterThanOrEqual(0.9);
    expect(fMat.uniforms.uRefraction.value).toBeGreaterThanOrEqual(0.78);

    const dioramaSrc = fs.readFileSync(path.join(REPO_ROOT, 'src/render/dioramaScene.ts'), 'utf8');
    expect(dioramaSrc).toContain('cGlint * 0.58 * mix( 0.45, 1.0, cLitGate )');

    crystal.geometry.dispose();
    cMat.dispose();
    icicle.geometry.dispose();
    iMat.dispose();
    floe.geometry.dispose();
    fMat.dispose();
  });

  test('Obsidian Keep hanging chains keep < 1500 tris with lifted torchlight bounce & rim', () => {
    const chain = buildCastleChainHangProto();
    const mat = chain.material as THREE.ShaderMaterial;
    const triCount = (chain.geometry.index?.count ?? chain.geometry.attributes.position.count) / 3;
    expect(triCount).toBeLessThan(1500);
    expect(mat.uniforms.uBounceStrength.value).toBeGreaterThanOrEqual(0.3);
    expect(mat.uniforms.uEnvFill.value).toBeGreaterThanOrEqual(0.42);
    chain.geometry.dispose();
    mat.dispose();
  });

  test('Canopy Glade leaf crowns boost foliageSss >= 1.0 and warm rim strength', () => {
    const tree = buildCanopyArchTreeProto({});
    let maxSss = 0;
    let maxRim = 0;
    tree.traverse((obj) => {
      const mat = (obj as THREE.Mesh).material as THREE.ShaderMaterial | undefined;
      if (mat?.uniforms?.uFoliageSss) {
        maxSss = Math.max(maxSss, Number(mat.uniforms.uFoliageSss.value));
        maxRim = Math.max(maxRim, Number(mat.uniforms.uRimStrength.value));
      }
      (obj as THREE.Mesh).geometry?.dispose?.();
      mat?.dispose?.();
    });
    expect(maxSss).toBeGreaterThanOrEqual(1.0);
    expect(maxRim).toBeGreaterThanOrEqual(0.34);
  });
});
