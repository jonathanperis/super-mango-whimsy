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
  cos,
  dot,
  exp,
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
  sunDiskStrength?: number;
  wonderMix?: number;
  wonderPulse?: number;
  wonderPulseProgress?: number;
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
  const uSunDisk = uniform(opts.sunDiskStrength ?? 0.0);
  const uWonder = uniform(opts.wonderMix ?? 0.0);
  const uWonderPulse = uniform(opts.wonderPulse ?? 0.0);
  const uWonderPulseProgress = uniform(opts.wonderPulseProgress ?? 0.0);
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

  // Feathered Cloudspire Mie solar halo matching M9 WebGL2 sky dome
  const diskCore = smoothstep(0.980, 0.992, sunCos).mul(0.86);
  const diskCorona = pow(sunCos, float(38.0)).mul(0.48).add(pow(sunCos, float(14.0)).mul(0.20)).add(pow(sunCos, float(5.0)).mul(0.08));
  const haloRing = exp(pow(sunCos.sub(0.956).mul(42.0), float(2.0)).negate()).mul(0.16);
  const solarSky = mix(
    mix(litSky, color('#FFFCDB'), clamp(diskCorona.add(haloRing).mul(uSunDisk), 0.0, 0.74)),
    color('#FFFFF0'),
    clamp(diskCore.mul(uSunDisk), 0.0, 1.0),
  );

  const auroraBand = sin(dir.x.mul(5.2).add(uTime.mul(0.55))).mul(0.5).add(0.5);
  const wonderSky = mix(color('#1A1448'), color('#5A2B8A'), auroraBand);
  const mixedSky = mix(solarSky, wonderSky, clamp(uWonder, 0.0, 1.0).mul(0.85));

  // Triple-crest chromatic Wonder prism transformation wave matching M11
  const waveH = float(-0.26).add(uWonderPulseProgress.mul(0.58));
  const waveDist = elev.sub(waveH).mul(9.5);
  const leadDist = elev.sub(waveH.add(0.042)).mul(14.0);
  const trailDist = elev.sub(waveH.sub(0.048)).mul(12.0);
  const sweepBand = exp(waveDist.mul(waveDist).negate());
  const prismLead = exp(leadDist.mul(leadDist).negate());
  const prismTrail = exp(trailDist.mul(trailDist).negate());
  const pulseCol = mix(color('#52FAFF'), color('#FF8FEB'), sin(dir.x.mul(4.0).add(uTime.mul(3.0))).mul(0.5).add(0.5));
  const leadCol = mix(color('#FFE675'), color('#6BFFFC'), cos(dir.x.mul(5.2).sub(uTime.mul(3.4))).mul(0.5).add(0.5));
  const prismWave = pulseCol.mul(sweepBand.mul(0.44)).add(leadCol.mul(prismLead.mul(0.28))).add(color('#EB61FF').mul(prismTrail.mul(0.24))).mul(uWonderPulse);

  // Procedural star sparkle gate for twilight/cosmic domes
  const starHash = fract(sin(dir.x.mul(127.1).add(dir.y.mul(311.7)).add(dir.z.mul(74.7))).mul(43758.5453));
  const starPin = smoothstep(0.985, 0.999, starHash).mul(smoothstep(0.02, 0.25, elev));
  const twinkle = sin(uTime.mul(3.4).add(starHash.mul(6.2831))).mul(0.35).add(0.65);
  const finalSky = mixedSky.add(prismWave).add(starPin.mul(twinkle).mul(uStars.max(uWonder)));

  mat.colorNode = finalSky;
  mat.userData.tslShaderKind = 'sky-tsl-v1';
  mat.userData.uniforms = {
    uZenith,
    uMid,
    uHorizon,
    uValley,
    uSunDir,
    uSunDisk,
    uWonder,
    uWonderPulse,
    uWonderPulseProgress,
    uStars,
    uTime,
  };
  return mat;
}
