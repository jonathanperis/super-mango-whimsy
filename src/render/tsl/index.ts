/**
 * Lazy-loaded TSL (Three.js Shading Language) facade for WebGPURenderer.
 *
 * Only imported dynamically by `backendFactory.ts` when WebGPU activates so
 * WebGL2 cold boots download 0 KB of `three/webgpu` / `three/tsl`.
 */
export const TSL_LIBRARY_VERSION = 'tsl-v1';

export { createTslClayMaterial, type TslClayMaterialOptions } from './clayNodes';
export { createTslSkyDomeMaterial, type TslSkyDomeOptions } from './skyNodes';
export { createTslWaterMaterial, type TslWaterMaterialOptions } from './waterNodes';
export { createTslFoliageWindNode, type TslFoliageWindOptions, type TslFoliageWindHandle } from './foliageNodes';
export { createTslPostPipeline, type TslPostPipelineOptions, type TslPostPipelineHandle } from './postNodes';
export {
  MAX_COMPUTE_PARTICLES,
  createComputeParticleSystem,
  type ComputeParticleSystemOptions,
  type ComputeParticleSystemHandle,
} from './particlesCompute';
export {
  MAX_CULLED_INSTANCES,
  cullInstanceBoundsCpu,
  createGpuInstanceCuller,
  type FrustumPlane,
  type HiZOccluderRect,
  type CpuCullResult,
  type GpuInstanceCullerHandle,
} from './gpuCuller';
export {
  SSGI_TIER_STRENGTH,
  createTslSsgiNode,
  type TslSsgiConfig,
  type TslSsgiHandle,
} from './ssgiNode';
export {
  convertSceneMaterialsToTsl,
  type SceneTslConversionReport,
} from './sceneConverter';
