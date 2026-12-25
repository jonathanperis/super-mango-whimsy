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
  floor,
  fract,
  max,
  mix,
  normalWorld,
  normalize,
  positionWorld,
  pow,
  sin,
  smoothstep,
  step,
  uniform,
  vec2,
  vec3,
} from 'three/tsl';

export interface TslClayMaterialOptions {
  baseColor?: THREE.ColorRepresentation;
  shadowTint?: THREE.ColorRepresentation;
  rimColor?: THREE.ColorRepresentation;
  sunDir?: THREE.Vector3;
  wrap?: number;
  rimStrength?: number;
  specStrength?: number;
  specSharpness?: number;
  bevelSpec?: number;
  snowGlint?: number;
  iridescence?: number;
  wetDarken?: number;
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
  transparent?: boolean;
  opacity?: number;
  depthWrite?: boolean;
  depthTest?: boolean;
  alphaTest?: number;
}

export function createTslClayMaterial(opts: TslClayMaterialOptions = {}): MeshLambertNodeMaterial | MeshStandardNodeMaterial {
  const matFlags = {
    color: opts.baseColor ?? '#FFFFFF',
    side: opts.side ?? THREE.FrontSide,
    transparent: opts.transparent ?? false,
    opacity: opts.opacity ?? 1.0,
    depthWrite: opts.depthWrite ?? true,
    depthTest: opts.depthTest ?? true,
    alphaTest: opts.alphaTest ?? 0.0,
  };
  const useStandard = (opts.clearcoat ?? 0) > 0.01;
  const mat = useStandard
    ? new MeshStandardNodeMaterial({
        ...matFlags,
        roughness: opts.clearcoatRoughness ?? 0.16,
        metalness: 0.0,
      })
    : new MeshLambertNodeMaterial(matFlags);

  const uBase = uniform(new THREE.Color(opts.baseColor ?? '#FFFFFF'));
  const uShadowTint = uniform(new THREE.Color(opts.shadowTint ?? '#58B8F2'));
  const uRimCol = uniform(new THREE.Color(opts.rimColor ?? '#FFF3C4'));
  const uSunDir = uniform((opts.sunDir ?? new THREE.Vector3(-12.5, 11.5, 4.2)).clone().normalize());
  const uWrap = uniform(opts.wrap ?? 0.35);
  const uRimStr = uniform(opts.rimStrength ?? 0.24);
  const uSpecStr = uniform(Math.max(0, opts.specStrength ?? 0.14));
  const uSpecSharp = uniform(Math.max(0, Math.min(1, opts.specSharpness ?? 0.42)));
  const uBevelSpec = uniform(Math.max(0, opts.bevelSpec ?? 0.0));
  const uSnowGlint = uniform(Math.max(0, opts.snowGlint ?? 0.0));
  const uIridescence = uniform(Math.max(0, opts.iridescence ?? 0.0));
  const uWetDarken = uniform(Math.max(0, Math.min(1, opts.wetDarken ?? 0.0)));
  const uSheen = uniform(opts.charlieSheen ?? 0.0);
  const uSheenTint = uniform(new THREE.Color(opts.charlieTint ?? '#FFFFFF'));
  const uSss = uniform(opts.thicknessSss ?? 0.0);
  const uSssCol = uniform(new THREE.Color(opts.sssColor ?? '#C7F552'));
  const uRefract = uniform(opts.refraction ?? 0.0);
  const uRefractTint = uniform(new THREE.Color(opts.refractionTint ?? '#90EAFF'));
  const uLocCol = uniform(new THREE.Color(opts.localLightColor ?? '#FF9436'));
  const uLocInt = uniform(opts.localLightIntensity ?? 0.0);
  const uCoat = uniform(Math.max(0, Math.min(1, opts.clearcoat ?? 0.0)));

  const N = normalize(normalWorld);
  const V = normalize(cameraPosition.sub(positionWorld));
  const L = normalize(uSunDir);
  const H = normalize(L.add(V));

  const ndotl = dot(N, L);
  const ndotup = clamp(N.y, -1.0, 1.0);
  const wrapDiff = clamp(ndotl.add(uWrap).div(uWrap.add(1.0)), 0.0, 1.0);
  const oneMinusNV = clamp(float(1.0).sub(clamp(dot(N, V), 0.0, 1.0)), 0.0, 1.0);
  const fresnel = pow(oneMinusNV, float(2.8));

  const baseAlbedo = vec3(uBase);
  const uStrataA = opts.strataEnabled ? uniform(new THREE.Color(opts.strataPrimary ?? '#C86D3B')) : null;
  const uStrataB = opts.strataEnabled ? uniform(new THREE.Color(opts.strataSecondary ?? '#7A3E24')) : null;
  const strataAlbedo = uStrataA && uStrataB
    ? (() => {
        const wave = sin(positionWorld.y.mul(2.65).add(sin(positionWorld.x.mul(0.58)).mul(0.45))).mul(0.5).add(0.5);
        return baseAlbedo.mul(mix(uStrataB, uStrataA, smoothstep(0.16, 0.84, wave)));
      })()
    : baseAlbedo;
  const albedo = strataAlbedo.mul(mix(vec3(1.0), color('#9EB8C2'), uWetDarken.mul(0.48)));

  const lit = albedo.mul(mix(uShadowTint.mul(0.55).add(vec3(0.45)), vec3(1.0), wrapDiff));
  const rim = uRimCol.mul(fresnel.mul(uRimStr));

  // Normalized [0..1] Blinn-Phong satin specular + bevel highlight + clearcoat Fresnel sheen
  const nh = max(dot(N, H), float(0.0));
  const specLow = pow(nh, float(6.0));
  const specHigh = pow(nh, float(24.0));
  const satinSpec = mix(specLow, specHigh, uSpecSharp).mul(uSpecStr.add(uWetDarken.mul(0.22)));
  const bevelBand = smoothstep(0.38, 0.78, ndotup).mul(float(1.0).sub(smoothstep(0.88, 0.99, ndotup)));
  const bevelGlow = color('#FFF8E4').mul(bevelBand.mul(fresnel.mul(0.08).add(specHigh.mul(0.14))).mul(uBevelSpec));
  const coatGlow = color('#FFFFFF').mul(pow(nh, float(48.0)).mul(0.55).add(fresnel.mul(0.32)).mul(uCoat));

  // Glacier snow-powder micro-glints & Starlight Whimsy pearlescent lavender-cyan iridescence
  const snowCell = floor(vec2(positionWorld.x, positionWorld.z).mul(26.0));
  const snowRnd = fract(sin(dot(snowCell, vec2(127.1, 311.7))).mul(43758.5453));
  const snowPhase = fract(snowRnd.mul(17.3).add(dot(vec2(V.x, V.y), vec2(3.7, 5.1))).add(positionWorld.x.mul(0.65)));
  const snowMask = smoothstep(0.90, 0.99, snowPhase).mul(step(0.80, snowRnd)).mul(step(0.60, N.y));
  const snowSparkle = color('#E0F7FF').mul(snowMask.mul(uSnowGlint).mul(0.58));

  const pearlPhase = sin(dot(N, V).mul(4.5).add(positionWorld.x.mul(0.9)).add(positionWorld.z.mul(0.7))).mul(0.5).add(0.5);
  const pearlCol = mix(color('#D1A3FF'), color('#94F0FF'), pearlPhase);
  const pearlSheen = pearlCol.mul(fresnel.mul(smoothstep(0.15, 0.85, ndotup)).mul(uIridescence).mul(0.24));

  const sheen = uSheenTint.mul(pow(oneMinusNV, float(1.8)).mul(uSheen).mul(0.32));
  const backDot = clamp(dot(V, L.negate()).mul(0.5).add(0.5), 0.0, 1.0);
  const sss = uSssCol.mul(pow(backDot, float(3.0)).mul(uSss).mul(0.45));
  const refractGlow = uRefractTint.mul(fresnel.mul(uRefract).mul(0.42));
  const localPool = color(uLocCol).mul(uLocInt.mul(0.28));

  const specSum = color('#FFF6DF').mul(satinSpec).add(bevelGlow).add(coatGlow);
  const glowSum = rim.add(sheen).add(sss).add(refractGlow).add(specSum).add(snowSparkle).add(pearlSheen);
  if (useStandard) {
    mat.colorNode = lit.add(localPool);
    (mat as MeshStandardNodeMaterial).emissiveNode = glowSum;
  } else {
    mat.colorNode = lit.add(localPool).add(glowSum);
  }
  mat.userData.tslShaderKind = 'clay-tsl-v1';
  mat.userData.uniforms = {
    uBase,
    uShadowTint,
    uRimCol,
    uSunDir,
    uWrap,
    uRimStr,
    uSpecStr,
    uSpecSharp,
    uBevelSpec,
    uSnowGlint,
    uIridescence,
    uWetDarken,
    uSheen,
    uSheenTint,
    uSss,
    uSssCol,
    uRefract,
    uRefractTint,
    uLocCol,
    uLocInt,
    uCoat,
    ...(uStrataA && uStrataB ? { uStrataA, uStrataB } : {}),
  };
  return mat;
}
