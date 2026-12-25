/**
 * TSL Analytic Sky Dome Material for WebGPURenderer.
 *
 * Renders the vertical Rayleigh/Mie storybook sky gradient, warm horizon glow,
 * subtle twinkling stars at twilight/night, and Wonder aura transition.
 */
import * as THREE from 'three';
import { MeshBasicNodeMaterial } from 'three/webgpu';
import {
  clamp,
  color,
  dot,
  float,
  fract,
  mix,
  normalize,
  positionLocal,
  pow,
  sin,
  smoothstep,
  uniform,
} from 'three/tsl';

export interface TslSkyDomeOptions {
  zenith?: THREE.ColorRepresentation;
  mid?: THREE.ColorRepresentation;
  horizon?: THREE.ColorRepresentation;
  valley?: THREE.ColorRepresentation;
  sunDir?: THREE.Vector3;
  wonderMix?: number;
  starIntensity?: number;
}

export function createTslSkyDomeMaterial(opts: TslSkyDomeOptions = {}): MeshBasicNodeMaterial {
  const mat = new MeshBasicNodeMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
  });

  const uZenith = uniform(new THREE.Color(opts.zenith ?? '#468EE8'));
  const uMid = uniform(new THREE.Color(opts.mid ?? '#7CC0FA'));
  const uHorizon = uniform(new THREE.Color(opts.horizon ?? '#DCEEFF'));
  const uValley = uniform(new THREE.Color(opts.valley ?? '#FFF0CC'));
  const uSunDir = uniform((opts.sunDir ?? new THREE.Vector3(-0.62, 0.54, 0.40)).clone().normalize());
  const uWonder = uniform(opts.wonderMix ?? 0.0);
  const uStars = uniform(opts.starIntensity ?? 0.0);
  const uTime = uniform(0.0);

  const dir = normalize(positionLocal);
  const elev = clamp(dir.y, -1.0, 1.0);

  const lowerMix = mix(uValley, uHorizon, smoothstep(-0.18, 0.08, elev));
  const midMix = mix(lowerMix, uMid, smoothstep(0.04, 0.36, elev));
  const baseSky = mix(midMix, uZenith, smoothstep(0.28, 0.85, elev));

  const sunCos = clamp(dot(dir, normalize(uSunDir)), 0.0, 1.0);
  const mieGlow = pow(sunCos, float(10.0)).mul(0.32);
  const litSky = baseSky.add(uValley.mul(mieGlow));

  const auroraBand = sin(dir.x.mul(5.2).add(uTime.mul(0.55))).mul(0.5).add(0.5);
  const wonderSky = mix(color('#1A1448'), color('#5A2B8A'), auroraBand);
  const mixedSky = mix(litSky, wonderSky, clamp(uWonder, 0.0, 1.0).mul(0.85));

  // Procedural star sparkle gate for twilight/cosmic domes
  const starHash = fract(sin(dir.x.mul(127.1).add(dir.y.mul(311.7)).add(dir.z.mul(74.7))).mul(43758.5453));
  const starPin = smoothstep(0.985, 0.999, starHash).mul(smoothstep(0.02, 0.25, elev));
  const twinkle = sin(uTime.mul(3.4).add(starHash.mul(6.2831))).mul(0.35).add(0.65);
  const finalSky = mixedSky.add(starPin.mul(twinkle).mul(uStars.max(uWonder)));

  mat.colorNode = finalSky;
  mat.userData.tslShaderKind = 'sky-tsl-v1';
  mat.userData.uniforms = { uZenith, uMid, uHorizon, uValley, uSunDir, uWonder, uStars, uTime };
  return mat;
}
