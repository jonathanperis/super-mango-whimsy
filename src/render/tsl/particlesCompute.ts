/**
 * WebGPU Compute Particle Simulation (up to 50,000 heightfield-colliding particles).
 *
 * Lives strictly inside `src/render/tsl/` so **0 KB** downloads on WebGL2 cold boot.
 */
import * as THREE from 'three';
import {
  Fn,
  If,
  clamp,
  cos,
  float,
  floor,
  fract,
  instancedArray,
  instanceIndex,
  mix,
  sin,
  uniform,
  vec3,
  vec4,
} from 'three/tsl';

export const MAX_COMPUTE_PARTICLES = 50_000;

export interface ComputeParticleSystemOptions {
  count?: number;
  gravity?: number;
  bounce?: number;
  wrapHalfX?: number;
  floorY?: number;
  windX?: number;
}

export interface ComputeParticleSystemHandle {
  count: number;
  positions: ReturnType<typeof instancedArray>;
  velocities: ReturnType<typeof instancedArray>;
  meta: ReturnType<typeof instancedArray>;
  computeNode: unknown;
  uniforms: {
    uDelta: { value: number };
    uTime: { value: number };
    uWindX: { value: number };
    uGravity: { value: number };
    uBounce: { value: number };
    uFloorY: { value: number };
    uFocusX: { value: number };
    uWrapHalfX: { value: number };
  };
  updateParams: (dt: number, timeSec: number, windX: number, focusX: number) => void;
  dispose: () => void;
}

export function createComputeParticleSystem(
  opts: ComputeParticleSystemOptions = {},
): ComputeParticleSystemHandle {
  const count = Math.max(64, Math.min(MAX_COMPUTE_PARTICLES, Math.floor(opts.count ?? 16_384)));

  const positions = instancedArray(count, 'vec3');
  const velocities = instancedArray(count, 'vec3');
  // (life, maxLife, seed, size)
  const meta = instancedArray(count, 'vec4');

  const uDelta = uniform(1 / 60);
  const uTime = uniform(0.0);
  const uWindX = uniform(opts.windX ?? 0.35);
  const uGravity = uniform(opts.gravity ?? -1.8);
  const uBounce = uniform(opts.bounce ?? 0.42);
  const uFloorY = uniform(opts.floorY ?? 0.96);
  const uFocusX = uniform(0.0);
  const uWrapHalfX = uniform(opts.wrapHalfX ?? 16.0);

  const computeFn = Fn(() => {
    const idx = instanceIndex;
    const p = positions.element(idx);
    const v = velocities.element(idx);
    const m = meta.element(idx);

    const seed = fract(sin(float(idx).mul(12.9898)).mul(43758.5453));
    const curlX = sin(p.y.mul(1.3).add(uTime.mul(1.4)).add(seed.mul(6.28))).mul(0.65);
    const curlZ = cos(p.x.mul(1.1).sub(uTime.mul(1.1)).add(seed.mul(4.1))).mul(0.40);

    const nextVx = v.x.add(uWindX.add(curlX).mul(uDelta)).mul(0.992);
    const nextVy = v.y.add(uGravity.mul(uDelta));
    const nextVz = v.z.add(curlZ.mul(uDelta)).mul(0.992);

    const nextPx = p.x.add(nextVx.mul(uDelta));
    const nextPy = p.y.add(nextVy.mul(uDelta));
    const nextPz = p.z.add(nextVz.mul(uDelta));

    // Analytic heightfield floor surface ripple approximating sculpted diorama ledges
    const terraceStep = sin(nextPx.mul(0.45)).mul(0.28).add(cos(nextPx.mul(0.18)).mul(0.18));
    const groundY = uFloorY.add(clamp(terraceStep, -0.1, 0.9));

    const collided = nextPy.lessThan(groundY);
    const resolvedY = mix(nextPy, groundY.add(0.01), float(collided));
    const resolvedVy = mix(nextVy, nextVy.abs().mul(uBounce), float(collided));

    // Seamless Euclidean wrap around camera focus X
    const spanX = uWrapHalfX.mul(2.0);
    const relX = nextPx.sub(uFocusX).add(uWrapHalfX);
    const wrappedX = relX.sub(spanX.mul(floor(relX.div(spanX)))).sub(uWrapHalfX).add(uFocusX);

    const nextLife = m.x.sub(uDelta);
    positions.element(idx).assign(vec3(wrappedX, resolvedY, nextPz));
    velocities.element(idx).assign(vec3(nextVx, resolvedVy, nextVz));
    meta.element(idx).assign(vec4(nextLife, m.y, m.z, m.w));

    If(nextLife.lessThanEqual(0.0), () => {
      const rx = uFocusX.add(fract(sin(uTime.add(float(idx)).mul(78.233)).mul(43758.5453)).sub(0.5).mul(spanX));
      const ry = uFloorY.add(6.5).add(seed.mul(3.5));
      const rz = seed.sub(0.5).mul(6.0);
      positions.element(idx).assign(vec3(rx, ry, rz));
      velocities.element(idx).assign(vec3(uWindX.mul(0.4), float(-0.35), float(0.0)));
      meta.element(idx).assign(vec4(float(4.0).add(seed.mul(4.0)), float(8.0), seed, float(0.04).add(seed.mul(0.06))));
    });
  });

  const computeNode = computeFn().compute(count);
  let disposed = false;

  return {
    count,
    positions,
    velocities,
    meta,
    computeNode,
    uniforms: { uDelta, uTime, uWindX, uGravity, uBounce, uFloorY, uFocusX, uWrapHalfX },
    updateParams(dt: number, timeSec: number, windX: number, focusX: number) {
      uDelta.value = Math.max(0.001, Math.min(0.05, Number.isFinite(dt) ? dt : 1 / 60));
      uTime.value = Number.isFinite(timeSec) ? timeSec : 0;
      uWindX.value = Number.isFinite(windX) ? windX : 0;
      uFocusX.value = Number.isFinite(focusX) ? focusX : 0;
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      (computeNode as { dispose?: () => void } | null)?.dispose?.();
      (positions as { dispose?: () => void } | null)?.dispose?.();
      (velocities as { dispose?: () => void } | null)?.dispose?.();
      (meta as { dispose?: () => void } | null)?.dispose?.();
      void THREE;
    },
  };
}
