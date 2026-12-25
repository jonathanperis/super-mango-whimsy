import { describe, expect, test } from 'bun:test';
import fs from 'node:fs';
import path from 'node:path';
import * as THREE from 'three';
import { createTslWaterMaterial } from '../src/render/tsl/waterNodes';
import { convertSceneMaterialsToTsl } from '../src/render/tsl/sceneConverter';

const REPO_ROOT = path.resolve(import.meta.dir, '..');

describe('Graphics Milestone 19 — WebGPU TSL M15/M16 craft parity', () => {
  test('clayNodes.ts matches M15 Glacier snow-powder micro-glint peak brightness (0.58)', () => {
    const src = fs.readFileSync(path.join(REPO_ROOT, 'src/render/tsl/clayNodes.ts'), 'utf8');
    expect(src).toContain('snowMask.mul(uSnowGlint).mul(0.58)');
  });

  test('waterNodes.ts exposes uWonder and harmonizes Wonder water foam tint & softer opacity', () => {
    const wMat = createTslWaterMaterial({ kind: 'water', wonderMode: 1 });
    expect(wMat.userData.uniforms.uWonder.value).toBe(1);
    const src = fs.readFileSync(path.join(REPO_ROOT, 'src/render/tsl/waterNodes.ts'), 'utf8');
    expect(src).toContain("color('#75ADFA')");
    expect(src).toContain('mix(float(0.48), float(0.34), uWonder)');
    wMat.dispose();
  });

  test('convertSceneMaterialsToTsl forwards wonderMode, snowGlint, and iridescence cleanly', () => {
    const glacierScene = new THREE.Scene();
    glacierScene.userData.biomeId = 'frostbite_glacier';
    const clayMesh = new THREE.Mesh(
      new THREE.BoxGeometry(1, 1, 1),
      new THREE.MeshLambertMaterial({ color: '#E8F6FF' }),
    );
    const waterMesh = new THREE.Mesh(
      new THREE.PlaneGeometry(2, 2),
      new THREE.ShaderMaterial({
        uniforms: {
          uFluidMode: { value: 0 },
          uWonderMode: { value: 1 },
        },
      }),
    );
    waterMesh.userData.isWaterMesh = true;
    glacierScene.add(clayMesh, waterMesh);

    const gRep = convertSceneMaterialsToTsl(glacierScene);
    expect(gRep.convertedClay).toBe(1);
    expect(gRep.convertedWater).toBe(1);
    expect((clayMesh.material as THREE.Material).userData.uniforms.uSnowGlint.value).toBe(1.0);
    expect((clayMesh.material as THREE.Material).userData.uniforms.uIridescence.value).toBe(0.0);
    expect((waterMesh.material as THREE.Material).userData.uniforms.uWonder.value).toBe(1.0);

    const whimsyScene = new THREE.Scene();
    whimsyScene.userData.biomeId = 'starlight_whimsy';
    const wClayMesh = new THREE.Mesh(
      new THREE.BoxGeometry(1, 1, 1),
      new THREE.MeshLambertMaterial({ color: '#D8C4FF' }),
    );
    whimsyScene.add(wClayMesh);
    const wRep = convertSceneMaterialsToTsl(whimsyScene);
    expect(wRep.convertedClay).toBe(1);
    expect((wClayMesh.material as THREE.Material).userData.uniforms.uIridescence.value).toBe(1.0);
    expect((wClayMesh.material as THREE.Material).userData.uniforms.uSnowGlint.value).toBe(0.0);

    clayMesh.geometry.dispose();
    (clayMesh.material as THREE.Material).dispose();
    waterMesh.geometry.dispose();
    (waterMesh.material as THREE.Material).dispose();
    wClayMesh.geometry.dispose();
    (wClayMesh.material as THREE.Material).dispose();
  });
});
