/**
 * TSL Foliage Wind & Player-Wake Vertex Displacement Node for WebGPURenderer.
 */
import * as THREE from 'three';
import {
  clamp,
  length,
  mix,
  positionLocal,
  positionWorld,
  sin,
  smoothstep,
  uniform,
  vec3,
} from 'three/tsl';

export interface TslFoliageWindOptions {
  height?: number;
  amp?: number;
  freq?: number;
  reactive?: boolean;
}

export interface TslFoliageWindHandle {
  positionNode: ReturnType<typeof vec3>;
  timeUniform: { value: number };
  playerUniform: { value: THREE.Vector4 };
  impulseUniform: { value: THREE.Vector4 };
}

export function createTslFoliageWindNode(opts: TslFoliageWindOptions = {}): TslFoliageWindHandle {
  const height = Math.max(0.1, opts.height ?? 0.35);
  const amp = opts.amp ?? 0.08;
  const freq = opts.freq ?? 2.2;

  const uTime = uniform(0.0);
  const uPlayer = uniform(new THREE.Vector4(-999, -999, 0, 0));
  const uImpulse = uniform(new THREE.Vector4(-999, -999, 0, 0));

  const hMask = smoothstep(0.02, height, positionLocal.y);
  const swayX = sin(uTime.mul(freq).add(positionWorld.x.mul(1.7)).add(positionWorld.z.mul(1.1))).mul(amp);
  const swayZ = sin(uTime.mul(freq * 0.78).add(positionWorld.x.mul(0.9)).sub(positionWorld.z.mul(1.4))).mul(amp * 0.45);

  let offset = vec3(swayX.mul(hMask), 0.0, swayZ.mul(hMask));

  if (opts.reactive !== false) {
    const toBlade = positionWorld.xz.sub(uPlayer.xy);
    const distP = length(toBlade).max(0.001);
    const pushP = clamp(uPlayer.w.mul(0.35).add(0.45), 0.0, 1.0).mul(
      floatOneMinusSmoothstep(0.15, 1.35, distP),
    );
    const dirP = toBlade.div(distP);
    offset = offset.add(vec3(dirP.x.mul(pushP).mul(0.28).mul(hMask), pushP.mul(-0.08).mul(hMask), dirP.y.mul(pushP).mul(0.22).mul(hMask)));

    const toImp = positionWorld.xz.sub(uImpulse.xz);
    const distI = length(toImp).max(0.001);
    const pushI = clamp(uImpulse.w, 0.0, 1.2).mul(floatOneMinusSmoothstep(0.1, 2.2, distI));
    const dirI = toImp.div(distI);
    offset = offset.add(vec3(dirI.x.mul(pushI).mul(0.24).mul(hMask), 0.0, dirI.y.mul(pushI).mul(0.20).mul(hMask)));
  }

  return {
    positionNode: positionLocal.add(mix(vec3(0.0), offset, hMask)),
    timeUniform: uTime,
    playerUniform: uPlayer,
    impulseUniform: uImpulse,
  };
}

function floatOneMinusSmoothstep(lo: number, hi: number, x: ReturnType<typeof length>) {
  return clamp(smoothstep(lo, hi, x).oneMinus(), 0.0, 1.0);
}
