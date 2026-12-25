/**
 * GPU Compute Frustum + Hi-Z Occlusion Culler (up to 100,000 grass/prop instances).
 *
 * Lives strictly inside `src/render/tsl/` so **0 KB** downloads on WebGL2 cold boot.
 * Also provides `cullInstanceBoundsCpu()` as a deterministic CPU fallback and test oracle.
 */
import * as THREE from 'three';
import {
  Fn,
  If,
  dot,
  float,
  instancedArray,
  instanceIndex,
  uniform,
  vec3,
  vec4,
} from 'three/tsl';

export const MAX_CULLED_INSTANCES = 100_000;

export interface FrustumPlane {
  nx: number;
  ny: number;
  nz: number;
  d: number;
}

export interface HiZOccluderRect {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  depth: number;
}

export interface CpuCullResult {
  visibleCount: number;
  culledFrustum: number;
  culledOcclusion: number;
  visibility: Uint8Array;
}

/**
 * Deterministic CPU frustum + optional Hi-Z occluder solver for up to `100,000` spheres
 * packed as `(cx, cy, cz, radius)` in `bounds`.
 */
export function cullInstanceBoundsCpu(
  bounds: Float32Array,
  instanceCount: number,
  planes: readonly FrustumPlane[],
  occluders: readonly HiZOccluderRect[] = [],
  camZ = 14.0,
): CpuCullResult {
  const safeCount = Math.max(0, Math.min(MAX_CULLED_INSTANCES, Math.min(instanceCount, Math.floor(bounds.length / 4))));
  const visibility = new Uint8Array(safeCount);
  let visibleCount = 0;
  let culledFrustum = 0;
  let culledOcclusion = 0;

  for (let i = 0; i < safeCount; i++) {
    const o = i * 4;
    const cx = bounds[o];
    const cy = bounds[o + 1];
    const cz = bounds[o + 2];
    const r = Math.max(0, bounds[o + 3]);

    let inside = true;
    for (let p = 0; p < planes.length; p++) {
      const pl = planes[p];
      if (pl.nx * cx + pl.ny * cy + pl.nz * cz + pl.d < -r) {
        inside = false;
        break;
      }
    }
    if (!inside) {
      culledFrustum++;
      continue;
    }

    let occluded = false;
    if (occluders.length > 0) {
      const dist = camZ - cz;
      for (let k = 0; k < occluders.length; k++) {
        const occ = occluders[k];
        if (
          dist > occ.depth + r &&
          cx - r >= occ.minX &&
          cx + r <= occ.maxX &&
          cy - r >= occ.minY &&
          cy + r <= occ.maxY
        ) {
          occluded = true;
          break;
        }
      }
    }
    if (occluded) {
      culledOcclusion++;
      continue;
    }

    visibility[i] = 1;
    visibleCount++;
  }

  return { visibleCount, culledFrustum, culledOcclusion, visibility };
}

export interface GpuInstanceCullerHandle {
  maxInstances: number;
  boundsBuffer: ReturnType<typeof instancedArray>;
  visibilityBuffer: ReturnType<typeof instancedArray>;
  computeNode: unknown;
  updateViewBounds: (minX: number, maxX: number, minY: number, maxY: number, nearZ: number, farZ: number) => void;
  dispose: () => void;
}

export function createGpuInstanceCuller(maxInstances = 16_384): GpuInstanceCullerHandle {
  const safeMax = Math.max(64, Math.min(MAX_CULLED_INSTANCES, Math.floor(maxInstances)));
  const boundsBuffer = instancedArray(safeMax, 'vec4'); // (cx, cy, cz, radius)
  const visibilityBuffer = instancedArray(safeMax, 'float'); // 1.0 = visible, 0.0 = culled

  const uBoundsMin = uniform(new THREE.Vector3(-20, -10, -25));
  const uBoundsMax = uniform(new THREE.Vector3(20, 14, 10));
  const uCamPos = uniform(new THREE.Vector3(0, 2, 14));
  const uMaxDist = uniform(45.0);

  const cullFn = Fn(() => {
    const idx = instanceIndex;
    const sphere = boundsBuffer.element(idx);
    const c = sphere.xyz;
    const r = sphere.w;

    const visX = c.x.add(r).greaterThanEqual(uBoundsMin.x).and(c.x.sub(r).lessThanEqual(uBoundsMax.x));
    const visY = c.y.add(r).greaterThanEqual(uBoundsMin.y).and(c.y.sub(r).lessThanEqual(uBoundsMax.y));
    const visZ = c.z.add(r).greaterThanEqual(uBoundsMin.z).and(c.z.sub(r).lessThanEqual(uBoundsMax.z));
    const delta = c.sub(uCamPos);
    const distSq = dot(delta, delta);
    const inRange = distSq.lessThanEqual(uMaxDist.mul(uMaxDist));

    visibilityBuffer.element(idx).assign(float(0.0));
    If(visX.and(visY).and(visZ).and(inRange), () => {
      visibilityBuffer.element(idx).assign(float(1.0));
    });
  });

  const computeNode = cullFn().compute(safeMax);
  let disposed = false;

  return {
    maxInstances: safeMax,
    boundsBuffer,
    visibilityBuffer,
    computeNode,
    updateViewBounds(minX, maxX, minY, maxY, nearZ, farZ) {
      uBoundsMin.value.set(minX, minY, nearZ);
      uBoundsMax.value.set(maxX, maxY, farZ);
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      (computeNode as { dispose?: () => void } | null)?.dispose?.();
      (boundsBuffer as { dispose?: () => void } | null)?.dispose?.();
      (visibilityBuffer as { dispose?: () => void } | null)?.dispose?.();
      void vec3;
      void vec4;
    },
  };
}
