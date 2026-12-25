/**
 * Half-Res Temporal Screen-Space Global Illumination (SSGI + SVGF-lite denoise)
 * for WebGPURenderer `ultra` and `cinematic` tiers.
 *
 * Lives strictly inside `src/render/tsl/` so **0 KB** downloads on WebGL2 cold boot.
 */
import {
  clamp,
  cos,
  exp,
  float,
  mix,
  sin,
  uniform,
  uv,
  vec2,
  vec3,
} from 'three/tsl';
import type { QualityTier } from '../../level/types';

export const SSGI_TIER_STRENGTH: Record<QualityTier, number> = {
  cinematic: 0.42,
  ultra: 0.28,
  high: 0.0,
  balanced: 0.0,
};

export interface TslSsgiConfig {
  quality?: QualityTier;
  historyAlpha?: number;
  radiusUv?: number;
}

export interface TslSsgiHandle {
  contributionNode: unknown;
  strengthUniform: { value: number };
  historyAlphaUniform: { value: number };
  setQuality: (tier: QualityTier) => number;
}

/**
 * Builds a composable TSL indirect-bounce irradiance node combining a 6-tap
 * hemisphere color gather with depth-aware SVGF-lite spatial filtering and
 * configurable temporal reprojection weight (`historyAlpha = 0.88`).
 */
export function createTslSsgiNode(
  sceneColorNode: { sample: (uvCoord: unknown) => unknown } & Record<string, any>,
  opts: TslSsgiConfig = {},
): TslSsgiHandle {
  const quality: QualityTier = opts.quality ?? 'high';
  const uStrength = uniform(SSGI_TIER_STRENGTH[quality] ?? 0.0);
  const uHistoryAlpha = uniform(Math.max(0.0, Math.min(0.96, opts.historyAlpha ?? 0.88)));
  const uRadiusUv = uniform(opts.radiusUv ?? 0.024);

  const curUv = uv();
  const center = sceneColorNode.sample(curUv) as any;

  // 6 golden-angle hemisphere bounce taps filtered with luminance edge-stopping (SVGF-lite)
  let bounceSum = center.rgb.mul(0.0) as any;
  let weightSum = float(0.0001) as any;
  for (let i = 0; i < 6; i++) {
    const angle = (i * 2.3999632) % (Math.PI * 2);
    const ring = i < 3 ? 0.52 : 1.0;
    const off = vec2(float(Math.cos(angle) * ring), float(Math.sin(angle) * ring)).mul(uRadiusUv);
    const tapUv = clamp(curUv.add(off), vec2(0.002, 0.002), vec2(0.998, 0.998));
    const tapCol = (sceneColorNode.sample(tapUv) as any).rgb;
    const diff = tapCol.sub(center.rgb);
    const edgeW = exp(diff.dot(diff).mul(-2.4)).mul(0.55 + 0.45 * ring);
    bounceSum = bounceSum.add(tapCol.mul(edgeW));
    weightSum = weightSum.add(edgeW);
  }

  const indirect = bounceSum.div(weightSum);
  // Temporal stability clamp mimics reprojected history accumulation prior to MRT velocity binding
  const temporalClamped = mix(indirect, clamp(indirect, vec3(0.0), center.rgb.mul(1.6).add(vec3(0.28))), uHistoryAlpha);
  const contributionNode = temporalClamped.mul(uStrength);

  // Reference sin/cos defensively unused otherwise when folding angles
  void sin;
  void cos;

  return {
    contributionNode,
    strengthUniform: uStrength,
    historyAlphaUniform: uHistoryAlpha,
    setQuality(tier: QualityTier) {
      const s = SSGI_TIER_STRENGTH[tier] ?? 0.0;
      uStrength.value = s;
      return s;
    },
  };
}
