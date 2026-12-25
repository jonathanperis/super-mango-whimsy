/**
 * TSL Post-Processing Pipeline for WebGPURenderer.
 *
 * Uses Three.js `PostProcessing` + `pass(scene, camera)` + `bloom` (`BloomNode`) +
 * AgX tone mapping + subtle macro vignette, with an optional hook slot for
 * Milestone 6 half-res Temporal SSGI injection.
 */
import * as THREE from 'three';
import { PostProcessing, type Renderer } from 'three/webgpu';
import { bloom } from 'three/addons/tsl/display/BloomNode.js';
import { clamp, color, float, length, mix, pass, smoothstep, toneMapping, uniform, uv, vec2, vec3 } from 'three/tsl';
import type { QualityTier } from '../../level/types';
import { stepSmoothedExposure } from '../postProcess';
import { createTslSsgiNode } from './ssgiNode';

export interface TslPostPipelineOptions {
  quality?: QualityTier;
  exposure?: number;
  vignetteStrength?: number;
  ssgiContributionNode?: unknown;
}

export interface TslPostPipelineHandle {
  postProcessing: PostProcessing;
  setQuality: (tier: QualityTier) => QualityTier;
  getQuality: () => QualityTier;
  setExposure: (exposure: number) => void;
  stepExposure: (targetExposure: number, dt: number) => number;
  render: () => void;
  dispose: () => void;
}

const BLOOM_BY_TIER: Record<QualityTier, { strength: number; radius: number; threshold: number }> = {
  cinematic: { strength: 0.24, radius: 0.52, threshold: 1.02 },
  ultra: { strength: 0.20, radius: 0.48, threshold: 1.04 },
  high: { strength: 0.16, radius: 0.42, threshold: 1.08 },
  balanced: { strength: 0.0, radius: 0.0, threshold: 1.5 },
};

export function createTslPostPipeline(
  renderer: Renderer,
  scene: THREE.Scene,
  camera: THREE.Camera,
  opts: TslPostPipelineOptions = {},
): TslPostPipelineHandle {
  let activeQuality: QualityTier = opts.quality ?? 'high';
  const cfg = BLOOM_BY_TIER[activeQuality];

  const postProcessing = new PostProcessing(renderer);
  const scenePass = pass(scene, camera);
  const sceneColor = scenePass.getTextureNode('output');

  let smoothedExposure = opts.exposure ?? 1.24;
  let exposureInit = false;
  const uExposure = uniform(smoothedExposure);
  const uVigStr = uniform(opts.vignetteStrength ?? 0.12);

  const bloomPass = bloom(sceneColor, cfg.strength, cfg.radius, cfg.threshold);
  const ssgiHandle = createTslSsgiNode(sceneColor, { quality: activeQuality });
  const indirectNode = (opts.ssgiContributionNode ?? ssgiHandle.contributionNode) as typeof sceneColor;
  const hdrWithBloom = sceneColor.add(bloomPass).add(indirectNode);

  const mapped = toneMapping(THREE.AgXToneMapping, uExposure, hdrWithBloom);
  const centered = uv().sub(vec2(0.5, 0.5)).mul(vec2(1.12, 1.0));
  const radialDist = length(centered);
  // Subtle optical radial bokeh fringe strictly near far outer corners
  const outerFringe = smoothstep(0.62, 1.04, radialDist).mul(0.06);
  const prismTint = vec3(color('#FFE8E2')).mul(outerFringe).add(vec3(1.0).mul(float(1.0).sub(outerFringe)));
  const vig = clamp(smoothstep(0.48, 0.99, radialDist).oneMinus().mul(uVigStr).add(1.0 - (opts.vignetteStrength ?? 0.12)), 0.0, 1.0);
  postProcessing.outputNode = mix(mapped, mapped.mul(prismTint).mul(vig), 1.0);
  postProcessing.needsUpdate = true;

  let disposed = false;

  return {
    postProcessing,
    setQuality(tier: QualityTier) {
      activeQuality = tier in BLOOM_BY_TIER ? tier : 'high';
      const next = BLOOM_BY_TIER[activeQuality];
      bloomPass.strength.value = next.strength;
      bloomPass.radius.value = next.radius;
      bloomPass.threshold.value = next.threshold;
      ssgiHandle.setQuality(activeQuality);
      return activeQuality;
    },
    getQuality: () => activeQuality,
    setExposure(exposure: number) {
      if (Number.isFinite(exposure) && exposure > 0) {
        smoothedExposure = exposure;
        exposureInit = true;
        uExposure.value = exposure;
      }
    },
    stepExposure(targetExposure: number, dt: number) {
      smoothedExposure = stepSmoothedExposure(smoothedExposure, targetExposure, dt, exposureInit);
      exposureInit = true;
      uExposure.value = smoothedExposure;
      return smoothedExposure;
    },
    render() {
      if (disposed) return;
      postProcessing.render();
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      (bloomPass as { dispose?: () => void } | null)?.dispose?.();
      (scenePass as { dispose?: () => void } | null)?.dispose?.();
      postProcessing.dispose();
    },
  };
}
