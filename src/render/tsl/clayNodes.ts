/**
 * TSL Stylized Sculpted-Clay Material Library for WebGPURenderer.
 *
 * Translates wrap sunlight, Charlie felt/moss sheen, clearcoat + Fresnel ice
 * refraction, thickness-map SSS, biome strata bands, and clustered local light
 * modulation into composable Three.js Shading Language (`three/tsl`) nodes.
 */
import * as THREE from 'three';
import { MeshLambertNodeMaterial, MeshStandardNodeMaterial } from 'three/webgpu';
import {
  cameraPosition,
  clamp,
  color,
  dot,
  float,
  mix,
  normalWorld,
  normalize,
  positionWorld,
  pow,
  sin,
  smoothstep,
  uniform,
  vec3,
} from 'three/tsl';

export interface TslClayMaterialOptions {
  baseColor?: THREE.ColorRepresentation;
  shadowTint?: THREE.ColorRepresentation;
  rimColor?: THREE.ColorRepresentation;
  sunDir?: THREE.Vector3;
  wrap?: number;
  rimStrength?: number;
  charlieSheen?: number;
  charlieTint?: THREE.ColorRepresentation;
  clearcoat?: number;
  clearcoatRoughness?: number;
  refractionTint?: THREE.ColorRepresentation;
  refraction?: number;
  thicknessSss?: number;
  sssColor?: THREE.ColorRepresentation;
  strataEnabled?: boolean;
  strataPrimary?: THREE.ColorRepresentation;
  strataSecondary?: THREE.ColorRepresentation;
  localLightColor?: THREE.ColorRepresentation;
  localLightIntensity?: number;
  side?: THREE.Side;
}

export function createTslClayMaterial(opts: TslClayMaterialOptions = {}): MeshLambertNodeMaterial | MeshStandardNodeMaterial {
  const useStandard = (opts.clearcoat ?? 0) > 0.01;
  const mat = useStandard
    ? new MeshStandardNodeMaterial({
        color: opts.baseColor ?? '#FFFFFF',
        roughness: opts.clearcoatRoughness ?? 0.16,
        metalness: 0.0,
        side: opts.side ?? THREE.FrontSide,
      })
    : new MeshLambertNodeMaterial({
        color: opts.baseColor ?? '#FFFFFF',
        side: opts.side ?? THREE.FrontSide,
      });

  const uBase = uniform(new THREE.Color(opts.baseColor ?? '#FFFFFF'));
  const uShadowTint = uniform(new THREE.Color(opts.shadowTint ?? '#58B8F2'));
  const uRimCol = uniform(new THREE.Color(opts.rimColor ?? '#FFF3C4'));
  const uSunDir = uniform((opts.sunDir ?? new THREE.Vector3(-12.5, 11.5, 4.2)).clone().normalize());
  const uWrap = uniform(opts.wrap ?? 0.35);
  const uRimStr = uniform(opts.rimStrength ?? 0.24);
  const uSheen = uniform(opts.charlieSheen ?? 0.0);
  const uSheenTint = uniform(new THREE.Color(opts.charlieTint ?? '#FFFFFF'));
  const uSss = uniform(opts.thicknessSss ?? 0.0);
  const uSssCol = uniform(new THREE.Color(opts.sssColor ?? '#C7F552'));
  const uRefract = uniform(opts.refraction ?? 0.0);
  const uRefractTint = uniform(new THREE.Color(opts.refractionTint ?? '#90EAFF'));
  const uLocCol = uniform(new THREE.Color(opts.localLightColor ?? '#FF9436'));
  const uLocInt = uniform(opts.localLightIntensity ?? 0.0);

  const N = normalize(normalWorld);
  const V = normalize(cameraPosition.sub(positionWorld));
  const L = normalize(uSunDir);

  const ndotl = dot(N, L);
  const wrapDiff = clamp(ndotl.add(uWrap).div(uWrap.add(1.0)), 0.0, 1.0);
  const oneMinusNV = clamp(float(1.0).sub(clamp(dot(N, V), 0.0, 1.0)), 0.0, 1.0);
  const fresnel = pow(oneMinusNV, float(2.8));

  const baseAlbedo = vec3(uBase);
  const albedo = opts.strataEnabled
    ? (() => {
        const uStrataA = uniform(new THREE.Color(opts.strataPrimary ?? '#C86D3B'));
        const uStrataB = uniform(new THREE.Color(opts.strataSecondary ?? '#7A3E24'));
        const wave = sin(positionWorld.y.mul(2.65).add(sin(positionWorld.x.mul(0.58)).mul(0.45))).mul(0.5).add(0.5);
        return baseAlbedo.mul(mix(uStrataB, uStrataA, smoothstep(0.16, 0.84, wave)));
      })()
    : baseAlbedo;

  const lit = albedo.mul(mix(uShadowTint.mul(0.55).add(vec3(0.45)), vec3(1.0), wrapDiff));
  const rim = uRimCol.mul(fresnel.mul(uRimStr));
  const sheen = uSheenTint.mul(pow(oneMinusNV, float(1.8)).mul(uSheen).mul(0.32));
  const backDot = clamp(dot(V, L.negate()).mul(0.5).add(0.5), 0.0, 1.0);
  const sss = uSssCol.mul(pow(backDot, float(3.0)).mul(uSss).mul(0.45));
  const refractGlow = uRefractTint.mul(fresnel.mul(uRefract).mul(0.42));
  const localPool = color(uLocCol).mul(uLocInt.mul(0.28));

  const glowSum = rim.add(sheen).add(sss).add(refractGlow);
  mat.colorNode = lit.add(localPool);
  if (useStandard) {
    (mat as MeshStandardNodeMaterial).emissiveNode = glowSum;
  } else {
    mat.colorNode = lit.add(localPool).add(glowSum);
  }
  mat.userData.tslShaderKind = 'clay-tsl-v1';
  return mat;
}
