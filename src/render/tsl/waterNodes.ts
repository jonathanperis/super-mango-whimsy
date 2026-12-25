/**
 * TSL Stylized Fluid & Mirror-Ice Material for WebGPURenderer.
 *
 * Supports crystal water (Beer-Lambert + chromatic RGB caustics + interactive ripple),
 * molten lava, billowing cloud sea, glacial mirror ice, and starlight nebula modes.
 */
import * as THREE from 'three';
import { MeshStandardNodeMaterial } from 'three/webgpu';
import {
  abs,
  cameraPosition,
  clamp,
  color,
  cos,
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
import type { FluidKind } from '../../themes/registry';

export interface TslWaterMaterialOptions {
  kind?: FluidKind;
  shallow?: THREE.ColorRepresentation;
  deep?: THREE.ColorRepresentation;
  foam?: THREE.ColorRepresentation;
  skyColor?: THREE.ColorRepresentation;
  emissiveStrength?: number;
  wonderMode?: number;
}

export function createTslWaterMaterial(opts: TslWaterMaterialOptions = {}): MeshStandardNodeMaterial {
  const kind: FluidKind = opts.kind ?? 'water';
  const mat = new MeshStandardNodeMaterial({
    transparent: kind !== 'lava',
    opacity: kind === 'water' ? 0.78 : 0.94,
    roughness: kind === 'ice_chasm' ? 0.08 : 0.16,
    metalness: 0.0,
    depthWrite: true,
  });

  const uShallow = uniform(new THREE.Color(opts.shallow ?? '#108FA6'));
  const uDeep = uniform(new THREE.Color(opts.deep ?? '#042C3F'));
  const uFoam = uniform(new THREE.Color(opts.foam ?? '#F7FDFF'));
  const uSky = uniform(new THREE.Color(opts.skyColor ?? '#64C2F8'));
  const uTime = uniform(0.0);
  const uEmissive = uniform(opts.emissiveStrength ?? 0.0);
  const uWonder = uniform(Math.max(0, Math.min(1, opts.wonderMode ?? 0.0)));

  const N = normalize(normalWorld);
  const V = normalize(cameraPosition.sub(positionWorld));
  const fresnel = pow(clamp(float(1.0).sub(clamp(dot(N, V), 0.0, 1.0)), 0.0, 1.0), float(3.0));

  const wp = positionWorld;
  const wave = sin(wp.x.mul(4.8).add(uTime.mul(2.1)).add(wp.z.mul(2.6))).mul(0.5).add(0.5);
  const cR = float(1.0).sub(abs(sin(wp.x.add(0.025).mul(6.2).sub(uTime.mul(1.5)).add(wp.z.mul(4.4)))));
  const cG = float(1.0).sub(abs(sin(wp.x.mul(6.2).sub(uTime.mul(1.5)).add(wp.z.mul(4.4)))));
  const cB = float(1.0).sub(abs(sin(wp.x.sub(0.025).mul(6.2).sub(uTime.mul(1.5)).add(wp.z.mul(4.4)))));
  const caustics = vec3(
    smoothstep(0.62, 0.96, cR),
    smoothstep(0.62, 0.96, cG),
    smoothstep(0.62, 0.96, cB),
  );

  const baseCol = mix(uDeep, uShallow, wave);
  if (kind === 'lava') {
    const vein = smoothstep(0.45, 0.92, cos(wp.x.mul(3.4).add(sin(wp.z.mul(2.8).sub(uTime.mul(0.9))))).mul(0.5).add(0.5));
    const lavaCol = mix(uDeep, uFoam, vein);
    mat.colorNode = lavaCol;
    mat.emissiveNode = lavaCol.mul(uEmissive.max(0.65));
  } else if (kind === 'ice_chasm') {
    const iceRef = mix(baseCol, uSky, fresnel.mul(0.55));
    mat.colorNode = mix(iceRef, uFoam, smoothstep(0.84, 0.98, wave).mul(0.65));
    mat.emissiveNode = uShallow.mul(uEmissive.mul(0.25));
  } else if (kind === 'cloud_sea') {
    const billowA = sin(wp.x.mul(1.65).add(uTime.mul(0.42)).add(cos(wp.z.mul(1.3)).mul(0.8))).mul(0.5).add(0.5);
    const billowB = cos(wp.x.mul(2.85).sub(uTime.mul(0.28)).add(wp.z.mul(1.95))).mul(0.5).add(0.5);
    const puff = clamp(billowA.mul(0.62).add(billowB.mul(0.38)), 0.0, 1.0);
    const cloudBody = mix(uDeep, uShallow, smoothstep(0.18, 0.82, puff));
    const cloudCrest = mix(cloudBody, uFoam, smoothstep(0.62, 0.96, puff).mul(0.72));
    mat.colorNode = mix(cloudCrest, uSky, fresnel.mul(0.26));
    mat.emissiveNode = uFoam.mul(smoothstep(0.70, 0.98, puff).mul(uEmissive.max(0.12)));
  } else if (kind === 'starlight_nebula') {
    const ribbon = sin(wp.x.mul(3.6).sub(uTime.mul(1.1)).add(wp.z.mul(1.8))).mul(0.5).add(0.5);
    const goldThread = smoothstep(0.70, 0.95, sin(wp.x.mul(6.4).sub(uTime.mul(1.4)).add(sin(wp.z.mul(2.4)).mul(1.3))).mul(0.5).add(0.5));
    const nebBase = mix(uDeep, uShallow, ribbon);
    const nebWithGold = mix(nebBase, color('#FFE47A'), goldThread.mul(0.68));
    mat.colorNode = nebWithGold;
    mat.emissiveNode = mix(uShallow, uFoam, fresnel).add(color('#FFE47A').mul(goldThread.mul(0.38))).mul(uEmissive.max(0.28));
  } else {
    const causticCol = baseCol.add(caustics.mul(0.28));
    const skyCol = mix(causticCol, uSky, fresnel.mul(0.32));
    const foamCol = mix(uFoam, color('#75ADFA'), uWonder.mul(0.78));
    const foamWeight = smoothstep(0.86, 0.98, wave).mul(mix(float(0.48), float(0.34), uWonder));
    mat.colorNode = mix(skyCol, foamCol, foamWeight);
  }
  mat.userData.tslShaderKind = 'water-tsl-v1';
  mat.userData.fluidKind = kind;
  mat.userData.uniforms = { uShallow, uDeep, uFoam, uSky, uTime, uEmissive, uWonder };
  return mat;
}
