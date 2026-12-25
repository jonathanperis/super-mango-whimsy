import { describe, expect, test } from 'bun:test';
import fs from 'node:fs';
import path from 'node:path';
import * as THREE from 'three';

const REPO_ROOT = path.resolve(import.meta.dir, '..');

describe('Graphics Milestone 7 — TSL scene material converter & Settings backend readout', () => {
  test('convertSceneMaterialsToTsl upgrades sky, water, lava, and clay meshes without mutating unmapped types', async () => {
    const tsl = await import('../src/render/tsl/index');
    const scene = new THREE.Scene();

    const sky = new THREE.Mesh(
      new THREE.SphereGeometry(20, 8, 6),
      new THREE.ShaderMaterial({
        uniforms: {
          uZenithColor: { value: new THREE.Color('#2E6FD8') },
          uMidColor: { value: new THREE.Color('#6BB4F8') },
          uHorizonColor: { value: new THREE.Color('#D4ECFF') },
          uValleyColor: { value: new THREE.Color('#FFF0CC') },
          uStarStrength: { value: 0.6 },
          uWonderMix: { value: 0.0 },
        },
      }),
    );
    sky.name = 'SkyDome';
    scene.add(sky);

    const water = new THREE.Mesh(
      new THREE.BoxGeometry(2, 1, 1),
      new THREE.ShaderMaterial({
        uniforms: {
          uFluidMode: { value: 0.0 },
          uShallowColor: { value: new THREE.Color('#20B8D0') },
          uDeepColor: { value: new THREE.Color('#043048') },
          uFoamColor: { value: new THREE.Color('#F7FDFF') },
          uSkyColor: { value: new THREE.Color('#64C2F8') },
        },
      }),
    );
    water.userData.isWaterMesh = true;
    scene.add(water);

    const lava = new THREE.Mesh(
      new THREE.BoxGeometry(2, 1, 1),
      new THREE.ShaderMaterial({
        uniforms: {
          uFluidMode: { value: 1.0 },
          uShallowColor: { value: new THREE.Color('#FF6B1E') },
          uDeepColor: { value: new THREE.Color('#6A140A') },
          uFoamColor: { value: new THREE.Color('#FFE066') },
          uEmissiveStrength: { value: 0.85 },
        },
      }),
    );
    lava.userData.isWaterMesh = true;
    scene.add(lava);

    const clayMat = new THREE.MeshLambertMaterial({ color: '#D07040' });
    clayMat.userData.clayStrataBiome = 0;
    clayMat.userData.__clayShadingApplied = true;
    const clayMesh = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), clayMat);
    scene.add(clayMesh);

    const basicMesh = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial());
    scene.add(basicMesh);

    const report = tsl.convertSceneMaterialsToTsl(scene);
    expect(report.convertedSky).toBe(1);
    expect(report.convertedWater).toBe(2);
    expect(report.convertedClay).toBe(1);
    expect(report.skipped).toBe(1);

    expect((sky.material as THREE.Material).userData.tslShaderKind).toBe('sky-tsl-v1');
    expect((water.material as THREE.Material).userData.fluidKind).toBe('water');
    expect((lava.material as THREE.Material).userData.fluidKind).toBe('lava');
    expect((clayMesh.material as THREE.Material).userData.tslShaderKind).toBe('clay-tsl-v1');

    // Second pass skips already-converted TSL materials idempotently
    const second = tsl.convertSceneMaterialsToTsl(scene);
    expect(second.convertedSky + second.convertedWater + second.convertedClay).toBe(0);
    expect(second.skipped).toBe(5);
  });

  test('hud.ts exposes renderer backend readout and F3 GPU perf toggle without editor imports', () => {
    const hudSrc = fs.readFileSync(path.join(REPO_ROOT, 'src/ui/hud.ts'), 'utf8');
    expect(hudSrc).toContain('settings-backend-badge');
    expect(hudSrc).toContain('settings-gpu-perf-toggle');
    expect(hudSrc).toContain('Show GPU Perf (F3)');
    expect(hudSrc).not.toMatch(/from\s+['"]\.\.\/editor/);
  });
});
