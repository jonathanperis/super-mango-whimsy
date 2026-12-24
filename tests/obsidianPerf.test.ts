import { describe, expect, test } from 'bun:test';
import fs from 'node:fs';
import path from 'node:path';
import * as THREE from 'three';
import { WORLD5_PHASE_1 } from '../src/level/worlds';
import {
  buildCastleChainHangProto,
  buildCastleColonnadeArchProto,
  buildCastleTorchHaloProto,
} from '../src/render/biomes/obsidianKeep';
import { buildSandboxWorld } from '../src/render/worldBuilder';

const REPO_ROOT = path.resolve(import.meta.dir, '..');

function countTris(geo: THREE.BufferGeometry): number {
  if (geo.index) return Math.floor(geo.index.count / 3);
  const pos = geo.attributes.position;
  return pos ? Math.floor(pos.count / 3) : 0;
}

describe('Obsidian Keep performance & batching regressions', () => {
  test('colonnade bay, hanging chain, and torch halo meet geometry & overdraw budgets', () => {
    const colonnade = buildCastleColonnadeArchProto({});
    colonnade.geometry.computeBoundingBox();
    const bb = colonnade.geometry.boundingBox!;
    const xSpan = bb.max.x - bb.min.x;
    expect(xSpan).toBeLessThanOrEqual(9.7); // fluted pier plinths sit flush on ±4.0m centers
    expect(countTris(colonnade.geometry)).toBeLessThan(3500);
    const colMat = colonnade.material as THREE.ShaderMaterial;
    expect(colMat.uniforms.uNormalScale.value).toBe(0);
    expect(colMat.uniforms.uBackdropMode.value).toBe(3);
    colonnade.geometry.dispose();
    colonnade.material.dispose();

    const chain = buildCastleChainHangProto();
    expect(countTris(chain.geometry)).toBeLessThan(1500);
    chain.geometry.dispose();
    chain.material.dispose();

    const halo = buildCastleTorchHaloProto();
    halo.geometry.computeBoundingBox();
    const hbb = halo.geometry.boundingBox!;
    expect(hbb.max.x - hbb.min.x).toBeCloseTo(1.9, 3);
    expect(hbb.max.y - hbb.min.y).toBeCloseTo(1.9, 3);
    halo.geometry.dispose();
    halo.material.dispose();
  });

  test('buildSandboxWorld batches Obsidian flames, halos, and banners and uses one low-moat mist plane', async () => {
    const stubGltfLoader = {
      dracoLoader: true,
      loadAsync: () => Promise.reject(new Error('offline test stub')),
    } as any;
    const handle = await buildSandboxWorld(null, WORLD5_PHASE_1, stubGltfLoader, null);
    try {
      const flames = handle.worldGroup.getObjectByName('CastleTorchFlames') as THREE.InstancedMesh | undefined;
      const halos = handle.worldGroup.getObjectByName('CastleTorchHalos') as THREE.InstancedMesh | undefined;
      const banners = handle.worldGroup.getObjectByName('CastleBanners') as THREE.InstancedMesh | undefined;

      expect(flames?.isInstancedMesh).toBe(true);
      expect(halos?.isInstancedMesh).toBe(true);
      expect(banners?.isInstancedMesh).toBe(true);
      expect(flames!.count).toBeGreaterThan(4);
      expect(halos!.count).toBe(flames!.count);
      expect(banners!.count).toBeGreaterThan(4);

      expect(handle.worldGroup.getObjectByName('CastleTorchFlame_0')).toBeUndefined();
      expect(handle.worldGroup.getObjectByName('CastleTorchHalo_0')).toBeUndefined();
      expect(handle.worldGroup.getObjectByName('CastleBanner_0')).toBeUndefined();

      let backdropMistPlanes = 0;
      const subterranean = handle.worldGroup.getObjectByName('PortraitSubterraneanMasonry');
      handle.worldGroup.traverse((obj) => {
        if (!obj.name.toLowerCase().includes('valleymist')) return;
        let cur: THREE.Object3D | null = obj;
        while (cur) {
          if (cur === subterranean) return;
          cur = cur.parent;
        }
        backdropMistPlanes++;
      });
      expect(backdropMistPlanes).toBe(1);
    } finally {
      handle.dispose();
    }
  });

  test('postProcess far-wall early-outs and main.ts auto-quality & fluid-audio guards are intact', () => {
    const postSrc = fs.readFileSync(path.join(REPO_ROOT, 'src/render/postProcess.ts'), 'utf8');
    expect(postSrc).toContain('centerZ > uFocusDist + 5.2');
    expect(postSrc).toContain('smoothstep(uFocusDist + 2.8, uFocusDist + 5.2, centerZ)');
    expect(postSrc).toContain('centerCoc * uMaxBlurPx <= 0.45');
    expect(postSrc).toContain('if (cZ > uFocusDist + 6.0)');
    expect(postSrc).toContain('preserveRenderTargets?: boolean');

    const mainSrc = fs.readFileSync(path.join(REPO_ROOT, 'src/main.ts'), 'utf8');
    expect(mainSrc).toContain('composer.setQuality?.(nextTier, { preserveRenderTargets: true })');
    expect(mainSrc).toContain("resolveLevelFluidKind(level) === 'water'");

    const dioramaSrc = fs.readFileSync(path.join(REPO_ROOT, 'src/render/dioramaScene.ts'), 'utf8');
    expect(dioramaSrc).toContain("skyDome.visible = scene.userData.biomeId !== 'obsidian_keep'");
  });
});
