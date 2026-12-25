/**
 * Scene Material Upgrade Converter for WebGPURenderer + TSL.
 *
 * Traverses any existing `THREE.Scene` and converts stylized clay, sky dome,
 * and water/fluid materials into composable TSL node materials while preserving
 * textures, tint colors, transparency, and double-sided flags.
 * Lives strictly inside `src/render/tsl/` so **0 KB** downloads on WebGL2 boot.
 */
import * as THREE from 'three';
import { createTslClayMaterial } from './clayNodes';
import { createTslSkyDomeMaterial } from './skyNodes';
import { createTslWaterMaterial } from './waterNodes';
import type { FluidKind } from '../../themes/registry';

export interface SceneTslConversionReport {
  convertedClay: number;
  convertedSky: number;
  convertedWater: number;
  skipped: number;
}

export function convertSceneMaterialsToTsl(scene: THREE.Scene): SceneTslConversionReport {
  const report: SceneTslConversionReport = {
    convertedClay: 0,
    convertedSky: 0,
    convertedWater: 0,
    skipped: 0,
  };

  scene.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (!mesh.isMesh || !mesh.material) return;

    const rawMat = mesh.material;
    if (Array.isArray(rawMat)) {
      report.skipped += rawMat.length;
      return;
    }

    if (rawMat.userData?.tslShaderKind) {
      report.skipped++;
      return;
    }

    // 1. Sky dome upgrade
    if (mesh.name === 'SkyDome' || rawMat.userData?.isSkyDome) {
      const u = (rawMat as THREE.ShaderMaterial).uniforms;
      const skyMat = createTslSkyDomeMaterial({
        zenith: u?.uZenithColor?.value ?? '#468EE8',
        mid: u?.uMidColor?.value ?? '#7CC0FA',
        horizon: u?.uHorizonColor?.value ?? '#DCEEFF',
        valley: u?.uValleyColor?.value ?? '#FFF0CC',
        starIntensity: u?.uStarStrength?.value ?? 0.0,
        wonderMix: u?.uWonderMix?.value ?? 0.0,
      });
      mesh.material = skyMat;
      report.convertedSky++;
      return;
    }

    // 2. Water / Lava / Cloud Sea / Ice Chasm / Starlight Nebula upgrade
    if (mesh.userData?.isWaterMesh) {
      const u = (rawMat as THREE.ShaderMaterial).uniforms;
      const modeVal = Number(u?.uFluidMode?.value ?? 0);
      const kind: FluidKind =
        modeVal > 3.5
          ? 'starlight_nebula'
          : modeVal > 2.5
            ? 'ice_chasm'
            : modeVal > 1.5
              ? 'cloud_sea'
              : modeVal > 0.5
                ? 'lava'
                : 'water';
      const waterMat = createTslWaterMaterial({
        kind,
        shallow: u?.uShallowColor?.value ?? u?.uRiverShallow?.value ?? '#108FA6',
        deep: u?.uDeepColor?.value ?? u?.uRiverDeep?.value ?? '#042C3F',
        foam: u?.uFoamColor?.value ?? '#F7FDFF',
        skyColor: u?.uSkyColor?.value ?? '#64C2F8',
        emissiveStrength: Number(u?.uEmissiveStrength?.value ?? 0),
        wonderMode: Number(u?.uWonderMode?.value ?? 0),
      });
      mesh.material = waterMat;
      report.convertedWater++;
      return;
    }

    // 3. Stylized sculpted-clay mesh upgrade
    const lambert = rawMat as THREE.MeshLambertMaterial;
    if (lambert.isMeshLambertMaterial) {
      const ud = lambert.userData ?? {};
      const clayMat = createTslClayMaterial({
        baseColor: lambert.color?.clone() ?? '#FFFFFF',
        side: lambert.side,
        transparent: lambert.transparent,
        opacity: lambert.opacity,
        depthWrite: lambert.depthWrite,
        depthTest: lambert.depthTest,
        alphaTest: lambert.alphaTest,
        shadowTint: ud.uShadowTint ?? ud.shadowTint,
        rimColor: ud.uRimColor ?? ud.rimColor,
        strataPrimary: ud.uStrataPrimary ?? ud.strataPrimary,
        strataSecondary: ud.uStrataSecondary ?? ud.strataSecondary,
        strataEnabled: Boolean(ud.clayStrataBiome !== undefined),
        charlieSheen: ud.__clayShadingApplied ? 0.25 : 0.0,
        snowGlint: scene.userData?.biomeId === 'frostbite_glacier' ? 1.0 : 0.0,
        iridescence: scene.userData?.biomeId === 'starlight_whimsy' ? 1.0 : 0.0,
      });
      if (lambert.map) clayMat.map = lambert.map;
      if (lambert.vertexColors) clayMat.vertexColors = true;
      mesh.material = clayMat;
      report.convertedClay++;
      return;
    }

    report.skipped++;
  });

  return report;
}
