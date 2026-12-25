import { describe, expect, test } from 'bun:test';
import fs from 'node:fs';
import path from 'node:path';

const REPO_ROOT = path.resolve(import.meta.dir, '..');

describe('Graphics Milestone 13 — WebGPU + TSL craft parity with M8–M11', () => {
  test('TSL clay, sky, and water materials support M8-M11 features cleanly', async () => {
    const tsl = await import('../src/render/tsl/index');

    const glacierClay = tsl.createTslClayMaterial({
      baseColor: '#EEF8FF',
      specSharpness: 0.72,
      bevelSpec: 0.18,
      snowGlint: 0.65,
      wetDarken: 0.25,
    });
    expect(glacierClay.userData.tslShaderKind).toBe('clay-tsl-v1');
    expect(glacierClay.userData.uniforms.uSnowGlint.value).toBeCloseTo(0.65, 5);
    expect(glacierClay.userData.uniforms.uSpecSharp.value).toBeCloseTo(0.72, 5);
    glacierClay.dispose();

    const whimsyClay = tsl.createTslClayMaterial({
      baseColor: '#E4C8FF',
      clearcoat: 0.34,
      iridescence: 0.85,
      bevelSpec: 0.16,
    });
    expect(whimsyClay.userData.tslShaderKind).toBe('clay-tsl-v1');
    expect(whimsyClay.userData.uniforms.uIridescence.value).toBeCloseTo(0.85, 5);
    whimsyClay.dispose();

    const sky = tsl.createTslSkyDomeMaterial({
      sunDiskStrength: 0.9,
      wonderPulse: 0.75,
      wonderPulseProgress: 0.42,
    });
    expect(sky.userData.tslShaderKind).toBe('sky-tsl-v1');
    expect(sky.userData.uniforms.uSunDisk.value).toBeCloseTo(0.9, 5);
    expect(sky.userData.uniforms.uWonderPulse.value).toBeCloseTo(0.75, 5);
    expect(sky.userData.uniforms.uWonderPulseProgress.value).toBeCloseTo(0.42, 5);
    sky.dispose();

    const neb = tsl.createTslWaterMaterial({
      kind: 'starlight_nebula',
      emissiveStrength: 0.55,
    });
    expect(neb.userData.tslShaderKind).toBe('water-tsl-v1');
    expect(neb.userData.fluidKind).toBe('starlight_nebula');
    neb.dispose();
  });

  test('TSL water and post sources stay isolated and expose smooth exposure stepping', () => {
    const waterSrc = fs.readFileSync(path.join(REPO_ROOT, 'src/render/tsl/waterNodes.ts'), 'utf8');
    expect(waterSrc).toContain('goldThread');

    const postSrc = fs.readFileSync(path.join(REPO_ROOT, 'src/render/tsl/postNodes.ts'), 'utf8');
    expect(postSrc).toContain('stepSmoothedExposure');
    expect(postSrc).toContain('stepExposure(');
    expect(postSrc).toContain('outerFringe');
  });
});
