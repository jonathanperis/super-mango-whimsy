import { describe, expect, test } from 'bun:test';
import fs from 'node:fs';
import path from 'node:path';
import * as THREE from 'three';

const ROOT = path.resolve(import.meta.dir, '..');

describe('Graphics Milestone 40 — WebGPU / TSL Craft Parity & Disposal Hardening', () => {
  test('foliageNodes.ts uses player horizontal XZ coordinates and single hMask attenuation', async () => {
    const src = fs.readFileSync(path.join(ROOT, 'src/render/tsl/foliageNodes.ts'), 'utf8');
    expect(src).toContain('positionWorld.xz.sub(uPlayer.xz)');
    expect(src).not.toContain('uPlayer.xy');
    expect(src).toContain('positionNode: positionLocal.add(offset)');
    expect(src).not.toContain('mix(vec3(0.0), offset, hMask)');

    const tsl = await import('../src/render/tsl/index');
    const wind = tsl.createTslFoliageWindNode({ height: 0.4, amp: 0.08, reactive: true });
    expect(wind.positionNode).toBeDefined();
    expect(wind.playerUniform.value).toBeInstanceOf(THREE.Vector4);
    expect(wind.impulseUniform.value).toBeInstanceOf(THREE.Vector4);
  });

  test('waterNodes.ts renders dedicated billowing cloud_sea without water caustics', async () => {
    const src = fs.readFileSync(path.join(ROOT, 'src/render/tsl/waterNodes.ts'), 'utf8');
    expect(src).toContain("} else if (kind === 'cloud_sea') {");
    expect(src).toContain('const billowA =');
    expect(src).toContain('const cloudCrest =');

    const tsl = await import('../src/render/tsl/index');
    const cloudMat = tsl.createTslWaterMaterial({
      kind: 'cloud_sea',
      shallow: '#F7FAFC',
      deep: '#88BADB',
      foam: '#FFFFFF',
      skyColor: '#98D6FA',
      emissiveStrength: 0.14,
    });
    expect(cloudMat.userData.tslShaderKind).toBe('water-tsl-v1');
    expect(cloudMat.userData.fluidKind).toBe('cloud_sea');
    expect(cloudMat.emissiveNode).toBeDefined();
    cloudMat.dispose();
  });

  test('clayNodes.ts exposes strata & mood uniforms for zero-recompile transitions', async () => {
    const tsl = await import('../src/render/tsl/index');
    const mat = tsl.createTslClayMaterial({
      baseColor: '#C87848',
      strataEnabled: true,
      strataPrimary: '#D8824A',
      strataSecondary: '#6C3A22',
      charlieSheen: 0.3,
      thicknessSss: 0.4,
      refraction: 0.25,
      localLightIntensity: 0.5,
    });
    const u = mat.userData.uniforms;
    expect(u.uStrataA).toBeDefined();
    expect(u.uStrataB).toBeDefined();
    expect(u.uSheen.value).toBeCloseTo(0.3, 5);
    expect(u.uSheenTint).toBeDefined();
    expect(u.uSss.value).toBeCloseTo(0.4, 5);
    expect(u.uSssCol).toBeDefined();
    expect(u.uRefract.value).toBeCloseTo(0.25, 5);
    expect(u.uRefractTint).toBeDefined();
    expect(u.uLocCol).toBeDefined();
    expect(u.uLocInt.value).toBeCloseTo(0.5, 5);
    mat.dispose();
  });

  test('sceneConverter.ts preserves transparency, opacity, depthWrite, depthTest, alphaTest, and strata tints', async () => {
    const tsl = await import('../src/render/tsl/index');
    const scene = new THREE.Scene();
    const mistMat = new THREE.MeshLambertMaterial({
      color: '#D8F2FF',
      transparent: true,
      opacity: 0.42,
      depthWrite: false,
      depthTest: true,
      alphaTest: 0.15,
    });
    mistMat.userData.clayStrataBiome = 2;
    mistMat.userData.uStrataPrimary = '#AA6644';
    mistMat.userData.uStrataSecondary = '#442211';
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), mistMat);
    scene.add(mesh);

    const rep = tsl.convertSceneMaterialsToTsl(scene);
    expect(rep.convertedClay).toBe(1);
    const out = mesh.material as THREE.Material;
    expect(out.transparent).toBe(true);
    expect(out.opacity).toBeCloseTo(0.42, 5);
    expect(out.depthWrite).toBe(false);
    expect(out.depthTest).toBe(true);
    expect(out.alphaTest).toBeCloseTo(0.15, 5);
    expect(out.userData.uniforms.uStrataA.value.getHexString()).toBe('aa6644');
    expect(out.userData.uniforms.uStrataB.value.getHexString()).toBe('442211');

    mesh.geometry.dispose();
    mistMat.dispose();
    out.dispose();
  });

  test('gpuCuller, particlesCompute, and postNodes implement idempotent resource disposal', async () => {
    const tsl = await import('../src/render/tsl/index');

    const culler = tsl.createGpuInstanceCuller(256);
    culler.dispose();
    culler.dispose(); // idempotent double-dispose

    const particles = tsl.createComputeParticleSystem({ count: 256 });
    particles.dispose();
    particles.dispose(); // idempotent double-dispose

    const cullerSrc = fs.readFileSync(path.join(ROOT, 'src/render/tsl/gpuCuller.ts'), 'utf8');
    expect(cullerSrc).toContain('if (disposed) return;');
    expect(cullerSrc).toContain('boundsBuffer');
    expect(cullerSrc).toContain('.dispose?.()');

    const pSrc = fs.readFileSync(path.join(ROOT, 'src/render/tsl/particlesCompute.ts'), 'utf8');
    expect(pSrc).toContain('if (disposed) return;');
    expect(pSrc).toContain('positions');
    expect(pSrc).toContain('velocities');
    expect(pSrc).toContain('meta');

    const postSrc = fs.readFileSync(path.join(ROOT, 'src/render/tsl/postNodes.ts'), 'utf8');
    expect(postSrc).toContain('if (disposed) return;');
    expect(postSrc).toContain('(bloomPass as { dispose?: () => void } | null)?.dispose?.()');
    expect(postSrc).toContain('(scenePass as { dispose?: () => void } | null)?.dispose?.()');
  });
});
