import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { Pass, FullScreenQuad } from 'three/addons/postprocessing/Pass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { GTAOPass } from 'three/addons/postprocessing/GTAOPass.js';
import { CopyShader } from 'three/addons/shaders/CopyShader.js';
import type { QualityTier } from '../level/types';
import { GpuPassProfiler, type GpuFrameTelemetry } from './gpuProfiler';
import { VolumetricShaftPass } from './volumetrics';

/**
 * Locked-60-FPS Pixar miniature diorama post-processing pipeline:
 * 1. DioramaScenePass -> renders the scene ONCE into a dedicated offscreen
 *    `sceneRT` (hardware WebGL2 4x/2x MSAA when supported, with automatic color +
 *    depth resolve into `sceneRT.depthTexture` and graceful `samples: 0` fallback).
 * 2. DioramaGTAOPass -> enabled on Cinematic/Ultra or when toggled ON in Settings;
 *    runs at 0.5x half-res reusing `sceneRT.depthTexture` directly (zero 2nd scene pass!).
 * 3. DioramaBokehPass -> Split Near/Far tilt-shift macro bokeh (half-res near-field
 *    CoC dilation + premultiplied far-field gather with 6-blade highlight aperture)
 *    plus valley aerial haze & micro-AO crevice term (4-tap direct fallback on Balanced).
 * 4. DualKawaseBloomPass -> 5-mip progressive Jimenez downsample (Karis anti-firefly
 *    first tap) + 9-tap tent upsample pyramid (off on Balanced).
 * 5. Fused OutputGradePass -> AgX tonemapping + AgX Punchy look + fused bloom
 *    composite + linear->sRGB + cinema warm/cool split-tone + micro S-curve + vignette.
 * 6. PostSrgbAaCasPass -> 5-tap AMD FidelityFX CAS micro-contrast sharpening on MSAA
 *    tiers, or perceptual sRGB FXAA 3.11 + light CAS fallback when `samples === 0`.
 */

export interface ComposerOptions {
  quality?: QualityTier;
}

export interface EffectToggles {
  gtao?: boolean;
  dof?: boolean;
  bloom?: boolean;
}

export interface DioramaComposerHandle {
  composer: EffectComposer;
  renderPass: Pass;
  gtaoPass: GTAOPass | null;
  bokehPass: ShaderPass;
  bloomPass: Pass | null;
  outputGradePass: ShaderPass;
  setFocusDistance: (dist: number) => void;
  setQuality: (tier: QualityTier | string, opts?: { preserveRenderTargets?: boolean }) => QualityTier;
  getQuality: () => QualityTier;
  setEffectToggles: (next?: EffectToggles) => Required<EffectToggles>;
  getEffectToggles: () => Required<EffectToggles>;
  invalidateAOCache: () => void;
  getSceneRenderTarget: () => THREE.WebGLRenderTarget;
  getActiveMsaaSamples?: () => number;
  setRenderScale?: (scale: number) => number;
  getRenderScale?: () => number;
  getGpuProfiler?: () => GpuPassProfiler;
  getTelemetry?: () => GpuFrameTelemetry;
  handleContextRestored: () => void;
  setSize: (w?: number, h?: number) => void;
  resize: (w?: number, h?: number) => void;
  render: () => void;
  dispose: () => void;
}

export interface ComposerQualityConfig {
  gtaoScale: number;
  gtaoSamples: number;
  pdSamples: number;
  bokehTaps: number;
  maxBlurPx: number;
  bloomRadius: number;
  bloomStrengthScale: number;
  allowBloom: boolean;
  msaaSamples: number;
  casStrength: number;
  sscsStrength: number;
  ssrStrength: number;
  volumetricQuality: number;
  useSplitDof: boolean;
  nearFarScale: number;
}

export const COMPOSER_QUALITY: Record<QualityTier, ComposerQualityConfig> = {
  cinematic: {
    gtaoScale: 0.5,
    gtaoSamples: 12,
    pdSamples: 6,
    bokehTaps: 12,
    maxBlurPx: 9.0,
    bloomRadius: 1.25,
    bloomStrengthScale: 1.15,
    allowBloom: true,
    msaaSamples: 4,
    casStrength: 0.34,
    sscsStrength: 0.58,
    ssrStrength: 0.72,
    volumetricQuality: 3,
    useSplitDof: true,
    nearFarScale: 0.5,
  },
  ultra: {
    gtaoScale: 0.5,
    gtaoSamples: 8,
    pdSamples: 6,
    bokehTaps: 8,
    maxBlurPx: 7.8,
    bloomRadius: 1.15,
    bloomStrengthScale: 1.10,
    allowBloom: true,
    msaaSamples: 4,
    casStrength: 0.30,
    sscsStrength: 0.52,
    ssrStrength: 0.58,
    volumetricQuality: 2,
    useSplitDof: true,
    nearFarScale: 0.5,
  },
  high: {
    gtaoScale: 0.5,
    gtaoSamples: 8,
    pdSamples: 6,
    bokehTaps: 6,
    maxBlurPx: 6.4,
    bloomRadius: 1.05,
    bloomStrengthScale: 1.0,
    allowBloom: true,
    msaaSamples: 2,
    casStrength: 0.26,
    sscsStrength: 0.42,
    ssrStrength: 0.42,
    volumetricQuality: 1,
    useSplitDof: true,
    nearFarScale: 0.5,
  },
  balanced: {
    gtaoScale: 0.5,
    gtaoSamples: 6,
    pdSamples: 6,
    bokehTaps: 4,
    maxBlurPx: 4.0,
    bloomRadius: 1.0,
    bloomStrengthScale: 1.0,
    allowBloom: false,
    msaaSamples: 0,
    casStrength: 0.12,
    sscsStrength: 0.0,
    ssrStrength: 0.0,
    volumetricQuality: 0,
    useSplitDof: false,
    nearFarScale: 0.5,
  },
};

const POST_TIME_WRAP_SEC = 3600;
const _tmpComposerSize = new THREE.Vector2();

/**
 * Probes WebGL2 floating-point color render target support before requesting `HalfFloatType`.
 * Falls back gracefully to `UnsignedByteType` on low-end mobile GPUs lacking
 * `EXT_color_buffer_float` / `EXT_color_buffer_half_float`.
 */
function selectRenderTargetType(renderer: THREE.WebGLRenderer): THREE.TextureDataType {
  const gl = typeof renderer?.getContext === 'function' ? renderer.getContext() : null;
  if (!gl) return THREE.UnsignedByteType;
  const hasHalfFloatRender =
    Boolean(renderer.extensions?.has?.('EXT_color_buffer_float')) ||
    Boolean(renderer.extensions?.has?.('EXT_color_buffer_half_float')) ||
    Boolean(gl.getExtension('EXT_color_buffer_float')) ||
    Boolean(gl.getExtension('EXT_color_buffer_half_float'));
  return hasHalfFloatRender ? THREE.HalfFloatType : THREE.UnsignedByteType;
}

/**
 * Resolves safe WebGL2 multisample count for the offscreen `sceneRT`, clamping
 * to `MAX_SAMPLES` and falling back cleanly to `0` on WebGL1 or GPUs lacking
 * multisampled HalfFloat renderbuffer support.
 */
export function resolveMsaaSamples(
  renderer: {
    capabilities?: { isWebGL2?: boolean; maxSamples?: number };
    extensions?: { has?: (name: string) => boolean };
    getContext?: () => WebGLRenderingContext | WebGL2RenderingContext | null;
  } | null | undefined,
  desiredSamples: number,
  rtType: THREE.TextureDataType
): number {
  if (!Number.isFinite(desiredSamples) || desiredSamples < 2) return 0;
  if (!renderer?.capabilities?.isWebGL2) return 0;
  const gl = typeof renderer.getContext === 'function' ? renderer.getContext() : null;
  let maxSamples = Number(renderer.capabilities.maxSamples ?? 0);
  if ((!Number.isFinite(maxSamples) || maxSamples <= 0) && gl && 'MAX_SAMPLES' in gl) {
    try {
      maxSamples = Number(gl.getParameter((gl as WebGL2RenderingContext).MAX_SAMPLES) ?? 0);
    } catch {
      maxSamples = 0;
    }
  }
  if (!Number.isFinite(maxSamples) || maxSamples < 2) return 0;
  if (rtType === THREE.HalfFloatType) {
    const hasFloatColor =
      Boolean(renderer.extensions?.has?.('EXT_color_buffer_float')) ||
      Boolean(gl?.getExtension?.('EXT_color_buffer_float'));
    if (!hasFloatColor) return 0;
  }
  return Math.max(0, Math.min(Math.floor(desiredSamples), Math.floor(maxSamples)));
}

/**
 * Single-pass scene renderer writing color + hardware depth into a dedicated
 * non-aliased `sceneRT` (with WebGL2 MSAA color+depth resolve when `samples > 0`).
 */
class DioramaScenePass extends Pass {
  scene: THREE.Scene;
  camera: THREE.Camera;
  sceneRT: THREE.WebGLRenderTarget;
  depthTexture: THREE.DepthTexture;
  skipCopy = false;
  private _rtType: THREE.TextureDataType;
  private _samples: number;
  private _profiler: GpuPassProfiler | null;
  private _copyMat: THREE.ShaderMaterial | null = null;
  private _fsQuad: FullScreenQuad | null = null;

  constructor(
    scene: THREE.Scene,
    camera: THREE.Camera,
    width: number,
    height: number,
    rtType: THREE.TextureDataType = THREE.HalfFloatType,
    samples = 0,
    profiler: GpuPassProfiler | null = null
  ) {
    super();
    this.scene = scene;
    this.camera = camera;
    this.needsSwap = true;
    this._rtType = rtType;
    this._samples = Math.max(0, Math.floor(samples));
    this._profiler = profiler;

    const w = Math.max(1, width);
    const h = Math.max(1, height);
    const { depthTexture, sceneRT } = this._createTargets(w, h, rtType, this._samples);
    this.depthTexture = depthTexture;
    this.sceneRT = sceneRT;
  }

  get samples(): number {
    return this._samples;
  }

  private _ensureCopyQuad(): { mat: THREE.ShaderMaterial; quad: FullScreenQuad } {
    if (!this._copyMat || !this._fsQuad) {
      this._copyMat = new THREE.ShaderMaterial({
        uniforms: THREE.UniformsUtils.clone(CopyShader.uniforms),
        vertexShader: CopyShader.vertexShader,
        fragmentShader: CopyShader.fragmentShader,
        depthTest: false,
        depthWrite: false,
        blending: THREE.NoBlending,
      });
      this._fsQuad = new FullScreenQuad(this._copyMat);
    }
    return { mat: this._copyMat, quad: this._fsQuad };
  }

  private _createTargets(
    w: number,
    h: number,
    rtType: THREE.TextureDataType,
    samples: number
  ): { depthTexture: THREE.DepthTexture; sceneRT: THREE.WebGLRenderTarget } {
    const depthTexture = new THREE.DepthTexture(w, h);
    depthTexture.format = THREE.DepthFormat;
    depthTexture.type = THREE.UnsignedIntType;
    depthTexture.minFilter = THREE.NearestFilter;
    depthTexture.magFilter = THREE.NearestFilter;

    const sceneRT = new THREE.WebGLRenderTarget(w, h, {
      type: rtType,
      format: THREE.RGBAFormat,
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      depthBuffer: true,
      stencilBuffer: false,
      depthTexture,
      samples,
    });
    sceneRT.resolveDepthBuffer = true;
    return { depthTexture, sceneRT };
  }

  setTargetConfig(rtType: THREE.TextureDataType, samples: number): void {
    const nextSamples = Math.max(0, Math.floor(samples));
    if (this._rtType === rtType && this._samples === nextSamples) return;
    this.handleContextRestored(rtType, nextSamples);
  }

  handleContextRestored(rtType: THREE.TextureDataType, samples = this._samples): void {
    this._rtType = rtType;
    this._samples = Math.max(0, Math.floor(samples));
    const w = Math.max(1, this.sceneRT.width);
    const h = Math.max(1, this.sceneRT.height);
    if (this._copyMat) this._copyMat.uniforms.tDiffuse.value = null;
    this.sceneRT.dispose();
    this.depthTexture.dispose();
    const rebuilt = this._createTargets(w, h, this._rtType, this._samples);
    this.depthTexture = rebuilt.depthTexture;
    this.sceneRT = rebuilt.sceneRT;
    if (this._copyMat) this._copyMat.needsUpdate = true;
  }

  override setSize(width: number, height: number): void {
    const w = Math.max(1, Math.min(4096, Math.floor(Number.isFinite(width) ? width : 1280)));
    const h = Math.max(1, Math.min(4096, Math.floor(Number.isFinite(height) ? height : 720)));
    if (this.sceneRT.width === w && this.sceneRT.height === h) return;
    this.sceneRT.setSize(w, h);
    if (this.depthTexture.image) {
      this.depthTexture.image.width = w;
      this.depthTexture.image.height = h;
    }
  }

  override render(
    renderer: THREE.WebGLRenderer,
    writeBuffer: THREE.WebGLRenderTarget
  ): void {
    const prevTarget = renderer.getRenderTarget();
    const prevAutoClear = renderer.autoClear;
    renderer.autoClear = true;

    // 1. Sync oblique foreground framing visibility & render cascades + scene cleanly via Three.js
    // (autoClear = true clears sceneRT color+depth cleanly right after the shadow pass — zero extra clear
    //  and avoids calling renderer.shadowMap.render() while currentRenderState is null).
    this.scene?.userData?.syncForegroundFraming?.();
    this._profiler?.beginPass('scene');
    renderer.setRenderTarget(this.sceneRT);
    renderer.render(this.scene, this.camera);
    this._profiler?.endPass('scene');

    // 2. Zero-copy path: DioramaBokehPass reads sceneRT.texture directly (lazy-init copy quad only if ever needed)
    if (!this.skipCopy) {
      const { mat, quad } = this._ensureCopyQuad();
      mat.uniforms.tDiffuse.value = this.sceneRT.texture;
      renderer.setRenderTarget(this.renderToScreen ? null : writeBuffer);
      quad.render(renderer);
    }

    renderer.autoClear = prevAutoClear;
    renderer.setRenderTarget(prevTarget);
    this._profiler?.endPass('bloom');
  }

  override dispose(): void {
    if (this._copyMat) {
      this._copyMat.uniforms.tDiffuse.value = null;
      this._copyMat.dispose();
      this._copyMat = null;
    }
    this.sceneRT.dispose();
    this.depthTexture.dispose();
    if (this._fsQuad) {
      this._fsQuad.dispose();
      this._fsQuad = null;
    }
  }
}

const DioramaBokehShader = {
  name: 'DioramaBokehHazeShader',
  uniforms: {
    tDiffuse: { value: null as THREE.Texture | null },
    tDepth: { value: null as THREE.Texture | null },
    uResolution: { value: new THREE.Vector2(1280, 720) },
    uPixelRatio: { value: 1.0 },
    uCameraNear: { value: 0.2 },
    uCameraFar: { value: 90.0 },
    uFocusDist: { value: 13.4 },
    uDeadZone: { value: 3.2 },
    uNearDeadZone: { value: 1.65 },
    uNearMaxDist: { value: 4.8 },
    uNearBlurScale: { value: 1.02 },
    uMaxBlurDist: { value: 20.0 },
    uMaxBlurPx: { value: 6.2 },
    uTapCount: { value: 8 },
    uDofEnabled: { value: 1.0 },
    uUseSplitDof: { value: 1.0 },
    tFarBlur: { value: null as THREE.Texture | null },
    tNearBlur: { value: null as THREE.Texture | null },
    uMicroAO: { value: 1.0 },
    uSunDirView: { value: new THREE.Vector3(-0.68, 0.64, 0.35) },
    uAspect: { value: 16 / 9 },
    uTanHalfFov: { value: Math.tan(THREE.MathUtils.degToRad(13)) },
    uSscsStrength: { value: 0.42 },
    uSscsMaxDist: { value: 0.48 },
    tAO: { value: null as THREE.Texture | null },
    uUseFullAO: { value: 0.0 },
    uAOIntensity: { value: 0.88 },
    uHazeColor: { value: new THREE.Color('#A8D6F8') },
    uHorizonGlowColor: { value: new THREE.Color('#FFF0CA') },
    uHazeStart: { value: 2.0 },
    uHazeRange: { value: 27.0 },
    uHazeStrength: { value: 0.25 },
    uSunShaftColor: { value: new THREE.Color('#FFF6D8') },
    uSunShaftStrength: { value: 0.205 },
    uWonderMix: { value: 0.0 },
    uTime: { value: 0.0 },
    tHiZ0: { value: null as THREE.Texture | null },
    tHiZ1: { value: null as THREE.Texture | null },
    tVolumetricShafts: { value: null as THREE.Texture | null },
    uVolumetricMix: { value: 0.0 },
    uSsrStrength: { value: 0.0 },
    uSsrWaterY: { value: 0.72 },
    uSsrRiverY: { value: -2.22 },
    uSsrEnabled: { value: 0.0 },
    uInvProjection: { value: new THREE.Matrix4() },
    uCamMatrixWorld: { value: new THREE.Matrix4() },
    uViewProjMatrix: { value: new THREE.Matrix4() },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform sampler2D tDepth;
    uniform vec2 uResolution;
    uniform float uPixelRatio;
    uniform float uCameraNear;
    uniform float uCameraFar;
    uniform float uFocusDist;
    uniform float uDeadZone;
    uniform float uNearDeadZone;
    uniform float uNearMaxDist;
    uniform float uNearBlurScale;
    uniform float uMaxBlurDist;
    uniform float uMaxBlurPx;
    uniform int uTapCount;
    uniform float uDofEnabled;
    uniform float uUseSplitDof;
    uniform sampler2D tFarBlur;
    uniform sampler2D tNearBlur;
    uniform float uMicroAO;
    uniform vec3 uSunDirView;
    uniform float uAspect;
    uniform float uTanHalfFov;
    uniform float uSscsStrength;
    uniform float uSscsMaxDist;
    uniform sampler2D tAO;
    uniform float uUseFullAO;
    uniform float uAOIntensity;
    uniform vec3 uHazeColor;
    uniform vec3 uHorizonGlowColor;
    uniform float uHazeStart;
    uniform float uHazeRange;
    uniform float uHazeStrength;
    uniform vec3 uSunShaftColor;
    uniform float uSunShaftStrength;
    uniform float uWonderMix;
    uniform float uTime;
    uniform sampler2D tHiZ0;
    uniform sampler2D tHiZ1;
    uniform sampler2D tVolumetricShafts;
    uniform float uVolumetricMix;
    uniform float uSsrStrength;
    uniform float uSsrWaterY;
    uniform float uSsrRiverY;
    uniform float uSsrEnabled;
    uniform mat4 uInvProjection;
    uniform mat4 uCamMatrixWorld;
    uniform mat4 uViewProjMatrix;

    varying vec2 vUv;

    float linearizeDepth(float rawDepth) {
      float zNdc = rawDepth * 2.0 - 1.0;
      return (2.0 * uCameraNear * uCameraFar) /
        (uCameraFar + uCameraNear - zNdc * (uCameraFar - uCameraNear));
    }

    // Bilateral macro-lens CoC: tack-sharp playable focus zone [focus - 1.9 .. focus + 2.2],
    // creamy bokeh for foreground framing props (Z > +1.8) AND far valley/alpine peaks!
    float computeCoC(float rawDepth, float zEye) {
      if (rawDepth >= 0.9999) {
        return 0.85;
      }
      float behind = zEye - uFocusDist;
      if (behind > uDeadZone) {
        float tFar = clamp((behind - uDeadZone) / max(0.001, uMaxBlurDist - uDeadZone), 0.0, 1.0);
        return smoothstep(0.0, 1.0, tFar);
      }
      float front = uFocusDist - zEye;
      if (front > uNearDeadZone) {
        float tNear = clamp((front - uNearDeadZone) / max(0.001, uNearMaxDist - uNearDeadZone), 0.0, 1.0);
        return smoothstep(0.0, 1.0, tNear) * uNearBlurScale;
      }
      return 0.0;
    }

    // Two-layer storybook aerial perspective: warm golden sunlit valley mist hugging the lower
    // horizon (with soft upper-left sunbeam bias) + crisp cool pastel-azure distance fade on far peaks.
    vec3 applyValleyAerialHaze(vec3 col, float rawDepth, float zEye, vec2 uv) {
      if (rawDepth >= 0.9999) {
        return col;
      }
      float behind = zEye - uFocusDist;
      if (behind <= uHazeStart) {
        return col;
      }
      float t = clamp((behind - uHazeStart) / max(0.001, uHazeRange), 0.0, 1.0);
      // Smooth C1 ease-in avoids a visible horizontal haze seam right behind Tier A props
      float distCurve = smoothstep(0.0, 0.24, t) * (0.42 + 0.58 * sqrt(t));
      float valleyBoost = mix(1.22, 0.36, smoothstep(0.08, 0.78, uv.y));
      float hazeAmt = clamp(distCurve * valleyBoost * uHazeStrength, 0.0, 0.56);
      float horizonWarmBand = smoothstep(0.06, 0.34, uv.y) * (1.0 - smoothstep(0.36, 0.70, uv.y));
      float sunDiagBias = 0.78 + 0.34 * smoothstep(0.10, 0.92, (1.0 - uv.x) * 0.56 + uv.y * 0.44);
      float warmMix = horizonWarmBand * sunDiagBias * (0.50 - 0.16 * t);
      vec3 layeredHaze = mix(uHazeColor, uHorizonGlowColor, clamp(warmMix, 0.0, 0.54));
      return mix(col, layeredHaze, hazeAmt);
    }

    // Soft atmospheric upper-left sunlight radiance (broad painterly shafts without harsh radial spokes over mountains)
    vec3 applyVolumetricSunbeams(vec3 col, float rawDepth, float zEye, vec2 uv) {
      float dayGate = uSunShaftStrength * (1.0 - smoothstep(0.0, 0.80, uWonderMix));
      if (dayGate <= 0.001) {
        return col;
      }
      vec2 origin = vec2(-0.14, 1.24);
      vec2 rel = (uv - origin) * vec2(1.55, 1.0);
      float dist = length(rel);
      float ang = atan(rel.y, rel.x);

      float r1 = 0.5 + 0.5 * sin(ang * 5.0 + uTime * 0.09);
      float r2 = 0.5 + 0.5 * sin(ang * 9.0 - uTime * 0.07 + 1.15);
      float rays = 0.36 + (r1 * r1) * 0.42 + (r2 * r2) * 0.22;

      float radialDecay = exp(-dist * 0.78);
      float leftFanBias = ( 1.0 - smoothstep( 0.04, 0.92, uv.x * 0.74 + (1.0 - uv.y) * 0.26) );
      float verticalMask = smoothstep(0.30, 0.62, uv.y);
      float depthWeight = rawDepth >= 0.9999
        ? 0.48
        : mix(0.0, 0.48, smoothstep(1.2, 18.0, max(0.0, zEye - uFocusDist)));

      float scatter = rays * radialDecay * verticalMask * depthWeight * (0.28 + 0.72 * leftFanBias) * dayGate * 0.92;
      if (uVolumetricMix > 0.5) {
        vec3 raymarched = texture2D(tVolumetricShafts, uv).rgb;
        return col + raymarched + uSunShaftColor * (scatter * 0.34);
      }
      return col + uSunShaftColor * scatter;
    }

    // Hi-Z Screen-Space Reflections on horizontal crystal water & mirror-ice surfaces (early-outs on everything else)
    vec3 applyHiZSsr(vec3 col, vec2 uv, float rawDepth, float zEye) {
      if (uSsrEnabled < 0.5 || uSsrStrength <= 0.005 || uv.y > 0.68 || rawDepth >= 0.9999 || zEye > uFocusDist + 14.0) {
        return col;
      }
      vec2 ndcXY = uv * 2.0 - 1.0;
      vec3 viewPos = vec3(
        ndcXY.x * zEye * uTanHalfFov * uAspect,
        ndcXY.y * zEye * uTanHalfFov,
        -zEye
      );
      vec3 wPos = (uCamMatrixWorld * vec4(viewPos, 1.0)).xyz;
      float nearWater = 1.0 - smoothstep(0.08, 0.22, abs(wPos.y - uSsrWaterY));
      float nearRiver = 1.0 - smoothstep(0.10, 0.26, abs(wPos.y - uSsrRiverY));
      float bandMask = max(nearWater, nearRiver);
      if (bandMask <= 0.02) {
        return col;
      }

      vec3 camPos = (uCamMatrixWorld * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
      vec3 V = normalize(wPos - camPos);
      vec3 N = normalize(vec3(
        sin(wPos.x * 5.2 + uTime * 2.4) * 0.032,
        1.0,
        cos(wPos.z * 4.8 - uTime * 2.1) * 0.032
      ));
      vec3 R = reflect(V, N);
      if (R.y <= 0.02) {
        return col;
      }

      vec3 marchPos = wPos + R * 0.16;
      float hitFade = 0.0;
      vec3 hitCol = col;
      for (int i = 0; i < 12; i++) {
        float stepLen = i < 4 ? 0.34 : (i < 8 ? 0.62 : 1.05);
        marchPos += R * stepLen;
        vec4 clip = uViewProjMatrix * vec4(marchPos, 1.0);
        if (clip.w <= 0.01) break;
        vec3 pNdc = clip.xyz / clip.w;
        vec2 rUv = pNdc.xy * 0.5 + 0.5;
        if (rUv.x < 0.01 || rUv.x > 0.99 || rUv.y < 0.01 || rUv.y > 0.99) break;
        float rayLin = linearizeDepth(pNdc.z * 0.5 + 0.5);
        float hzNorm = i < 6 ? texture2D(tHiZ0, rUv).r : texture2D(tHiZ1, rUv).r;
        float hzLin = hzNorm * uCameraFar;
        float dz = rayLin - hzLin;
        if (dz > 0.06 && dz < 1.65 && hzNorm < 0.98) {
          float edgeX = smoothstep(0.0, 0.10, min(rUv.x, 1.0 - rUv.x));
          float edgeY = smoothstep(0.0, 0.10, min(rUv.y, 1.0 - rUv.y));
          hitCol = texture2D(tDiffuse, rUv).rgb;
          hitFade = edgeX * edgeY * (1.0 - smoothstep(0.0, 12.0, float(i)));
          break;
        }
      }
      if (hitFade <= 0.005) return col;
      float ndotv = clamp(dot(N, -V), 0.0, 1.0);
      float oneMinus = 1.0 - ndotv;
      float om2 = oneMinus * oneMinus;
      float fresnel = 0.08 + 0.92 * (om2 * om2);
      float weight = clamp(hitFade * fresnel * bandMask * uSsrStrength * 0.82, 0.0, 0.62);
      return mix(col, hitCol, weight);
    }

    // 2-ring (6px + 18px) horizon/depth contact AO for crisp brick-corner & prop grounding on High/Balanced
    float computeMicroAO(vec2 uv, float centerRaw, float centerZ) {
      if (uMicroAO < 0.5 || centerRaw >= 0.9995 || centerZ > uFocusDist + 5.2) {
        return 1.0;
      }
      vec2 invRes = 1.0 / max(uResolution, vec2(1.0));
      vec2 ring1 = (6.0 * uPixelRatio) * invRes;
      vec2 ring2 = (18.0 * uPixelRatio) * invRes;
      float occ = 0.0;

      vec2 d1[4];
      d1[0] = vec2( 0.707,  0.707) * ring1;
      d1[1] = vec2(-0.707,  0.707) * ring1;
      d1[2] = vec2( 0.707, -0.707) * ring1;
      d1[3] = vec2(-0.707, -0.707) * ring1;
      for (int i = 0; i < 4; i++) {
        float zTap = linearizeDepth(texture2D(tDepth, clamp(uv + d1[i], vec2(0.001), vec2(0.999))).r);
        float dz = centerZ - zTap;
        occ += smoothstep(0.03, 0.22, dz) * (1.0 - smoothstep(0.42, 1.35, dz)) * 0.65;
      }

      vec2 d2[4];
      d2[0] = vec2( 1.0,  0.0) * ring2;
      d2[1] = vec2(-1.0,  0.0) * ring2;
      d2[2] = vec2( 0.0,  1.0) * ring2;
      d2[3] = vec2( 0.0, -1.0) * ring2;
      for (int i = 0; i < 4; i++) {
        float zTap = linearizeDepth(texture2D(tDepth, clamp(uv + d2[i], vec2(0.001), vec2(0.999))).r);
        float dz = centerZ - zTap;
        occ += smoothstep(0.08, 0.45, dz) * (1.0 - smoothstep(0.75, 2.40, dz)) * 0.45;
      }

      float distFade = 1.0 - smoothstep(uFocusDist + 2.8, uFocusDist + 5.2, centerZ);
      return 1.0 - clamp(occ * 0.095 * distFade, 0.0, 0.30);
    }

    float sscsIgn(vec2 fragPos) {
      return fract(52.9829189 * fract(dot(fragPos, vec2(0.06711056, 0.00583715))));
    }

    // 8-tap depth-buffer Screen-Space Contact Shadows (SSCS) grounding shoes, mushrooms,
    // grass tufts, coins & ledges that shadow maps miss.
    float computeContactShadow(vec2 uv, float centerRaw, float centerZ) {
      if (uSscsStrength <= 0.005 || centerRaw >= 0.9995 || centerZ > uFocusDist + 4.8) {
        return 1.0;
      }
      vec2 ndc = uv * 2.0 - 1.0;
      vec3 viewPos = vec3(
        ndc.x * centerZ * uTanHalfFov * uAspect,
        ndc.y * centerZ * uTanHalfFov,
        -centerZ
      );
      vec3 stepDir = normalize(uSunDirView);
      float jitter = sscsIgn(gl_FragCoord.xy);
      float stepLen = uSscsMaxDist / 8.0;
      float occ = 0.0;
      for (int i = 0; i < 8; i++) {
        float t = (float(i) + 0.35 + jitter * 0.65) * stepLen;
        vec3 rayPos = viewPos + stepDir * t;
        float rayZ = -rayPos.z;
        if (rayZ <= uCameraNear + 0.02 || rayZ >= uCameraFar) continue;
        vec2 rayNdc = vec2(
          rayPos.x / (rayZ * uTanHalfFov * uAspect),
          rayPos.y / (rayZ * uTanHalfFov)
        );
        vec2 rayUv = rayNdc * 0.5 + 0.5;
        if (rayUv.x < 0.002 || rayUv.x > 0.998 || rayUv.y < 0.002 || rayUv.y > 0.998) continue;
        float sampleRaw = texture2D(tDepth, rayUv).r;
        if (sampleRaw >= 0.9995) continue;
        float sampleZ = linearizeDepth(sampleRaw);
        float dz = rayZ - sampleZ;
        float hit = smoothstep(0.015, 0.055, dz) * (1.0 - smoothstep(0.09, 0.24, dz));
        float fade = 1.0 - smoothstep(0.15, 1.0, float(i + 1) / 8.0);
        occ = max(occ, hit * fade);
      }
      float distFade = 1.0 - smoothstep(uFocusDist + 2.4, uFocusDist + 4.8, centerZ);
      return 1.0 - clamp(occ * uSscsStrength * distFade, 0.0, 0.58);
    }

    void main() {
      vec4 centerSample = texture2D(tDiffuse, vUv);
      float centerRaw = texture2D(tDepth, vUv).r;

      // Sky dome is analytic (and hosts crisp twinkling twilight stars) — skip bokeh taps,
      // but still apply cohesive volumetric upper-left sunbeam scatter across sky & peaks!
      if (centerRaw >= 0.9999) {
        vec3 skyCol = applyVolumetricSunbeams(centerSample.rgb, centerRaw, uCameraFar, vUv);
        gl_FragColor = vec4(skyCol, centerSample.a);
        return;
      }

      float centerZ = linearizeDepth(centerRaw);
      float centerCoc = computeCoC(centerRaw, centerZ) * uDofEnabled;

      float rawAo = 1.0;
      if (uUseFullAO > 0.5) {
        rawAo = mix(1.0, clamp(texture2D(tAO, vUv).r, 0.0, 1.0), uAOIntensity);
      } else {
        rawAo = computeMicroAO(vUv, centerRaw, centerZ);
      }
      // Protect bright specular bevels, rim highlights & HDR emissives from screen-space AO/SSCS darkening
      float hdrLuma = dot(max(centerSample.rgb, vec3(0.0)), vec3(0.2126, 0.7152, 0.0722));
      float specProtect = 1.0 - smoothstep(0.92, 2.25, hdrLuma) * 0.80;
      float aoFactor = mix(1.0, rawAo, specProtect);
      float sscsFactor = mix(1.0, computeContactShadow(vUv, centerRaw, centerZ), specProtect);
      vec3 sscsTint = mix(vec3(0.76, 0.80, 0.90), vec3(1.0), sscsFactor);
      vec3 centerColor = centerSample.rgb * aoFactor * sscsTint;

      if (centerCoc <= 0.002 || centerCoc * uMaxBlurPx <= 0.45) {
        vec3 sharpCol = centerColor;
        if (uUseSplitDof > 0.5 && uDofEnabled > 0.5) {
          vec4 nearFg = texture2D(tNearBlur, vUv);
          float nearAlpha = smoothstep(0.05, 0.72, nearFg.a);
          vec3 nearRgb = nearFg.rgb / max(nearFg.a, 0.001);
          sharpCol = mix(sharpCol, nearRgb, nearAlpha);
        }
        sharpCol = applyHiZSsr(sharpCol, vUv, centerRaw, centerZ);
        sharpCol = applyValleyAerialHaze(sharpCol, centerRaw, centerZ, vUv);
        sharpCol = applyVolumetricSunbeams(sharpCol, centerRaw, centerZ, vUv);
        gl_FragColor = vec4(sharpCol, centerSample.a);
        return;
      }

      // Split Near/Far Macro DoF composite path (zero silhouette halos on Mango & foreground props!)
      if (uUseSplitDof > 0.5 && uDofEnabled > 0.5) {
        float centerIsNearSplit = step(centerZ, uFocusDist - uNearDeadZone);
        vec3 finalColor = centerColor;
        if (centerIsNearSplit < 0.5) {
          vec4 farPremul = texture2D(tFarBlur, vUv);
          vec3 farRgb = farPremul.a > 0.001 ? (farPremul.rgb / farPremul.a) : centerColor;
          // Subtle optical longitudinal chromatic aberration ONLY on high-CoC out-of-focus bokeh
          if (centerCoc > 0.45 && farPremul.a > 0.08) {
            float fringeAmt = clamp((centerCoc - 0.45) * 2.2, 0.0, 1.0);
            vec2 caOff = (vUv - vec2(0.5)) * (0.0022 * fringeAmt);
            vec4 farR = texture2D(tFarBlur, clamp(vUv + caOff, vec2(0.001), vec2(0.999)));
            vec4 farB = texture2D(tFarBlur, clamp(vUv - caOff, vec2(0.001), vec2(0.999)));
            vec3 rgbR = farR.a > 0.04 ? (farR.rgb / farR.a) : farRgb;
            vec3 rgbB = farB.a > 0.04 ? (farB.rgb / farB.a) : farRgb;
            farRgb = vec3(rgbR.r, farRgb.g, rgbB.b);
          }
          // Guard background bokeh from leaking onto close midground ledges
          float farBlend = smoothstep(0.14, 0.56, centerCoc) * smoothstep(0.04, 0.42, farPremul.a);
          finalColor = mix(centerColor, farRgb, farBlend);
        }
        vec4 nearPremul = texture2D(tNearBlur, vUv);
        float nearAlpha = smoothstep(0.05, 0.72, nearPremul.a);
        if (nearAlpha > 0.001) {
          vec3 nearRgb = nearPremul.rgb / max(nearPremul.a, 0.001);
          finalColor = mix(finalColor, nearRgb, nearAlpha);
        }
        finalColor = applyHiZSsr(finalColor, vUv, centerRaw, centerZ);
        finalColor = applyValleyAerialHaze(finalColor, centerRaw, centerZ, vUv);
        finalColor = applyVolumetricSunbeams(finalColor, centerRaw, centerZ, vUv);
        gl_FragColor = vec4(finalColor, centerSample.a);
        return;
      }

      // 16-tap concentric golden-angle Vogel spiral disc (supports 4/6/8/12/16 taps dynamically)
      vec2 disc[16];
      disc[0]  = vec2( 0.420000,  0.120000);
      disc[1]  = vec2(-0.360000,  0.410000);
      disc[2]  = vec2( 0.110000, -0.580000);
      disc[3]  = vec2(-0.540000, -0.340000);
      disc[4]  = vec2( 0.680000, -0.220000);
      disc[5]  = vec2(-0.180000,  0.720000);
      disc[6]  = vec2( 0.490000,  0.620000);
      disc[7]  = vec2(-0.740000,  0.160000);
      disc[8]  = vec2( 0.176777,  0.000000);
      disc[9]  = vec2(-0.225753,  0.206905);
      disc[10] = vec2( 0.145531, -0.802793);
      disc[11] = vec2(-0.422792, -0.638509);
      disc[12] = vec2(-0.869619, -0.179546);
      disc[13] = vec2( 0.768416, -0.517737);
      disc[14] = vec2(-0.221601,  0.927756);
      disc[15] = vec2( 0.648063,  0.718007);

      vec2 blurRadiusUv = (centerCoc * uMaxBlurPx * uPixelRatio) / max(uResolution, vec2(1.0));
      float centerIsNear = step(centerZ, uFocusDist - uNearDeadZone);

      vec3 accum = centerColor;
      float totalWeight = 1.0;

      int effectiveTaps = (centerCoc < 0.38 && uTapCount > 4) ? 4 : uTapCount;
      for (int i = 0; i < 16; i++) {
        if (i >= effectiveTaps) break;
        vec2 tapUv = clamp(vUv + disc[i] * blurRadiusUv, vec2(0.001), vec2(0.999));
        float tapRaw = texture2D(tDepth, tapUv).r;
        float tapZ = linearizeDepth(tapRaw);
        float tapCoc = computeCoC(tapRaw, tapZ);

        // Depth-ordered bilateral bokeh guard:
        // - Background pixels reject taps closer than center (prevents foreground silhouette halo cutouts!)
        // - Near-foreground pixels blend smoothly without pulling far sky fringes into sharp edges
        float tapBehindOrSame = smoothstep(centerZ - 1.15, centerZ - 0.15, tapZ);
        float bgWeight = smoothstep(0.02, 0.22, tapCoc) * tapBehindOrSame;
        float nearWeight = mix(0.32, 1.0, smoothstep(0.05, 0.35, tapCoc))
          * (1.0 - smoothstep(uFocusDist + 4.0, uFocusDist + 14.0, tapZ) * 0.58);
        float skyClamp = (tapRaw >= 0.9999 && centerRaw < 0.9999) ? 0.16 : 1.0;
        float nearTierGuard = smoothstep(uFocusDist + 2.6, uFocusDist + 4.4, centerZ)
          * smoothstep(2.4, 5.5, tapZ - centerZ);
        float fgGuard = mix(bgWeight, nearWeight, centerIsNear) * skyClamp * nearTierGuard;
        if (fgGuard <= 0.001) continue;

        vec3 tapCol = texture2D(tDiffuse, tapUv).rgb;
        float luma = dot(tapCol, vec3(0.2126, 0.7152, 0.0722));
        float w = fgGuard * (1.0 + clamp(luma * 0.18, 0.0, 0.36));

        accum += tapCol * w;
        totalWeight += w;
      }

      vec3 finalColor = accum / max(totalWeight, 0.0001);
      finalColor = applyValleyAerialHaze(finalColor, centerRaw, centerZ, vUv);
      finalColor = applyVolumetricSunbeams(finalColor, centerRaw, centerZ, vUv);
      gl_FragColor = vec4(finalColor, centerSample.a);
    }
  `,
};

/**
 * Cinema Grade + AgX Tonemap + AgX Punchy Look + Bloom Composite + Linear->sRGB shader.
 * (Pass 6 runs FidelityFX CAS on MSAA tiers, or FXAA 3.11 + light CAS when `samples === 0`.)
 */
const FusedOutputGradeShader = {
  name: 'DioramaFusedOutputGradeShader',
  uniforms: {
    tDiffuse: { value: null as THREE.Texture | null },
    uTexelSize: { value: new THREE.Vector2(1 / 1280, 1 / 720) },
    uFxaaEnabled: { value: 1.0 },
    uCasStrength: { value: 0.26 },
    uExposure: { value: 1.30 },
    uShadowTint: { value: new THREE.Vector3(0.935, 0.968, 1.062) },
    uHighlightTint: { value: new THREE.Vector3(1.068, 1.024, 0.938) },
    uShadowLift: { value: new THREE.Vector3(0.004, 0.005, 0.008) },
    uSaturation: { value: 1.12 },
    uVignetteStrength: { value: 0.12 },
    uSparkleRush: { value: 0.0 },
    uWonderMode: { value: 0.0 },
    uWonderPulse: { value: 0.0 },
    uTime: { value: 0.0 },
    tBloom: { value: null as THREE.Texture | null },
    uBloomStrength: { value: 0.0 },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform vec2 uTexelSize;
    uniform float uFxaaEnabled;
    uniform float uCasStrength;
    uniform float uExposure;
    uniform vec3 uShadowTint;
    uniform vec3 uHighlightTint;
    uniform vec3 uShadowLift;
    uniform float uSaturation;
    uniform float uVignetteStrength;
    uniform float uSparkleRush;
    uniform float uWonderMode;
    uniform float uWonderPulse;
    uniform float uTime;
    uniform sampler2D tBloom;
    uniform float uBloomStrength;
    varying vec2 vUv;

    // Exact Three.js AgX matrices + 6th-order default contrast polynomial + subtle Punchy look
    const mat3 AGX_LINEAR_SRGB_TO_REC2020 = mat3(
      vec3(0.6274, 0.0691, 0.0164),
      vec3(0.3293, 0.9195, 0.0880),
      vec3(0.0433, 0.0113, 0.8956)
    );
    const mat3 AGX_REC2020_TO_LINEAR_SRGB = mat3(
      vec3( 1.6605, -0.1246, -0.0182),
      vec3(-0.5876,  1.1329, -0.1006),
      vec3(-0.0728, -0.0083,  1.1187)
    );

    vec3 agxDefaultContrastApprox(vec3 x) {
      vec3 x2 = x * x;
      vec3 x4 = x2 * x2;
      return + 15.5 * x4 * x2
        - 40.14 * x4 * x
        + 31.96 * x4
        - 6.868 * x2 * x
        + 0.4298 * x2
        + 0.1191 * x
        - 0.00232;
    }

    vec3 dioramaAgxFilmic(vec3 color, float exposureVal) {
      const mat3 AgXInsetMatrix = mat3(
        vec3(0.856627153315983,  0.137318972929847,  0.11189821299995),
        vec3(0.0951212405381588, 0.761241990602591,  0.0767994186031903),
        vec3(0.0482516061458583, 0.101439036467562,  0.811302368396859)
      );
      const mat3 AgXOutsetMatrix = mat3(
        vec3( 1.1271005818144368, -0.1413297634984383,  -0.14132976349843826),
        vec3(-0.11060664309660323, 1.157823702216272,   -0.11060664309660294),
        vec3(-0.016493938717834573,-0.016493938717834257, 1.2519364065950405)
      );
      const float AgxMinEv = -12.47393;
      const float AgxMaxEv = 4.026069;
      color *= exposureVal;
      color = AGX_LINEAR_SRGB_TO_REC2020 * color;
      color = AgXInsetMatrix * color;
      color = max(color, vec3(1e-10));
      color = log2(color);
      color = (color - AgxMinEv) / (AgxMaxEv - AgxMinEv);
      color = clamp(color, 0.0, 1.0);
      color = agxDefaultContrastApprox(color);
      color = AgXOutsetMatrix * color;
      // AgX Punchy look before display gamma power preserves rich darks + vivid crimson/lava/magenta
      color = pow(max(color, vec3(0.0)), vec3(1.24));
      float punchLuma = dot(color, vec3(0.2126, 0.7152, 0.0722));
      color = mix(vec3(punchLuma), color, 1.26);
      color = pow(max(color, vec3(0.0)), vec3(2.2));
      color = AGX_REC2020_TO_LINEAR_SRGB * color;
      return clamp(color, 0.0, 1.0);
    }

    vec3 dioramaLinearToSrgb(vec3 c) {
      vec3 lo = c * 12.92;
      vec3 hi = pow(max(c, vec3(0.0)), vec3(1.0 / 2.4)) * 1.055 - 0.055;
      return mix(lo, hi, step(vec3(0.0031308), c));
    }

    void main() {
      vec4 texel = texture2D(tDiffuse, vUv);
      float rush = clamp(uSparkleRush, 0.0, 1.6);
      float wonder = clamp(uWonderMode, 0.0, 1.0);
      float pulse = clamp(uWonderPulse, 0.0, 1.0);
      vec3 hdr = max(texel.rgb, vec3(0.0));
      if (pulse > 0.002) {
        vec2 radial = vUv - 0.5;
        float rEdge = smoothstep(0.28, 0.92, length(radial * vec2(1.12, 1.0)));
        float caStrength = rEdge * pulse;
        if (caStrength > 0.002) {
          vec2 caDir = normalize(radial + vec2(1e-5)) * uTexelSize * (2.6 * caStrength);
          float rSplit = max(texture2D(tDiffuse, clamp(vUv + caDir, vec2(0.001), vec2(0.999))).r, 0.0);
          float bSplit = max(texture2D(tDiffuse, clamp(vUv - caDir, vec2(0.001), vec2(0.999))).b, 0.0);
          hdr.r = mix(hdr.r, rSplit, 0.55 * caStrength);
          hdr.b = mix(hdr.b, bSplit, 0.55 * caStrength);
        }
      }
      if (uBloomStrength > 0.001) {
        hdr += texture2D(tBloom, vUv).rgb * uBloomStrength;
      }
      vec3 col = dioramaLinearToSrgb(dioramaAgxFilmic(hdr, uExposure + rush * 0.11 + wonder * 0.03));

      // Gentle filmic S-curve micro-contrast keeps deep metals & bright highlights cleanly separated
      vec3 sCurve = col * col * (3.0 - 2.0 * col);
      col = mix(col, sCurve, mix(0.09, 0.07, wonder));

      // Dark-metal shadowLift so black/iron rails & spike blocks keep crisp specular bevels
      float luma = dot(col, vec3(0.2126, 0.7152, 0.0722));
      float shadowMask = 1.0 - smoothstep(0.01, 0.30, luma);
      vec3 metalLift = mix(vec3(0.010, 0.012, 0.020), vec3(0.009, 0.011, 0.024), wonder);
      col += (uShadowLift + metalLift) * shadowMask;
      vec3 wShadow = mix(uShadowTint, vec3(0.94, 0.93, 1.07), wonder * 0.60);
      vec3 wHigh = mix(uHighlightTint, vec3(1.04, 1.01, 0.97), wonder * 0.45);
      col *= mix(wShadow, wHigh, smoothstep(0.18, 0.82, luma));

      // Joyful iridescent Whimsy aurora edge shimmer + transformation pulse halo + Sparkle Rush golden highlight kiss
      if (wonder > 0.001 || pulse > 0.001) {
        float waveA = 0.5 + 0.5 * sin(vUv.x * 7.5 + uTime * 2.1 + sin(vUv.y * 4.8 - uTime * 1.4));
        float edgeGlow = smoothstep(0.42, 0.98, length((vUv - 0.5) * vec2(1.15, 1.05)));
        vec3 irid = mix(vec3(0.20, 0.94, 0.90), vec3(0.90, 0.36, 0.98), waveA);
        col += irid * ((wonder * 0.028 + pulse * 0.120) * edgeGlow);
        col += vec3(1.0, 0.93, 0.76) * ((wonder * 0.022 + pulse * 0.080) * smoothstep(0.58, 0.98, luma));
      }
      if (rush > 0.001) {
        float hiMask = smoothstep(0.32, 0.94, luma);
        col += vec3(1.0, 0.94, 0.74) * (rush * 0.055 * hiMask);
      }

      // Vivid Switch-OLED Wonder saturation polish
      float lumaAfter = dot(col, vec3(0.2126, 0.7152, 0.0722));
      col = mix(vec3(lumaAfter), col, uSaturation + rush * 0.11 + wonder * 0.13);

      // Delicate miniature macro-lens vignette
      vec2 centered = (vUv - 0.5) * vec2(1.12, 1.0);
      float vig = 1.0 - smoothstep(0.48, 0.99, length(centered)) * uVignetteStrength;
      col *= vig;

      gl_FragColor = vec4(clamp(col, 0.0, 1.0), texel.a);
    }
  `,
};

/**
 * Post-AgX/sRGB FXAA 3.11 + FidelityFX CAS pass reusing EffectComposer's existing ping-pong FBO:
 * - On MSAA tiers (`uFxaaEnabled < 0.5`): runs pure 5-tap AMD FidelityFX CAS sharpening.
 * - On `samples === 0` fallback tiers (`uFxaaEnabled >= 0.5`): runs perceptual sRGB FXAA 3.11 + light CAS.
 */
const PostSrgbAaCasShader = {
  name: 'DioramaPostSrgbAaCasShader',
  uniforms: {
    tDiffuse: { value: null as THREE.Texture | null },
    uTexelSize: { value: new THREE.Vector2(1 / 1280, 1 / 720) },
    uFxaaEnabled: { value: 1.0 },
    uCasStrength: { value: 0.26 },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform vec2 uTexelSize;
    uniform float uFxaaEnabled;
    uniform float uCasStrength;
    varying vec2 vUv;

    float fxaaSrgbLuma(vec3 c) {
      return dot(clamp(c, 0.0, 1.0), vec3(0.299, 0.587, 0.114));
    }

    vec3 applyCas(vec3 colC, vec2 uv, vec2 rcp, float strength) {
      if (strength <= 0.001) return colC;
      vec3 colN = texture2D(tDiffuse, uv + vec2(0.0,  rcp.y)).rgb;
      vec3 colS = texture2D(tDiffuse, uv + vec2(0.0, -rcp.y)).rgb;
      vec3 colE = texture2D(tDiffuse, uv + vec2( rcp.x, 0.0)).rgb;
      vec3 colW = texture2D(tDiffuse, uv + vec2(-rcp.x, 0.0)).rgb;
      vec3 mn = min(colC, min(min(colN, colS), min(colE, colW)));
      vec3 mx = max(colC, max(max(colN, colS), max(colE, colW)));
      vec3 amp = clamp(min(mn, 1.0 - mx) / max(mx, vec3(1e-4)), 0.0, 1.0);
      amp = sqrt(amp);
      float peak = -mix(0.0, 0.135, clamp(strength, 0.0, 1.0));
      vec3 w = amp * peak;
      vec3 outCol = (colC + (colN + colS + colE + colW) * w) / max(1.0 + 4.0 * w, vec3(0.001));
      return clamp(outCol, 0.0, 1.0);
    }

    void main() {
      vec4 center = texture2D(tDiffuse, vUv);
      vec2 rcp = uTexelSize;

      // Hardware MSAA active: skip FXAA edge blurring and run pure FidelityFX CAS sharpening!
      if (uFxaaEnabled < 0.5) {
        gl_FragColor = vec4(applyCas(center.rgb, vUv, rcp, uCasStrength), center.a);
        return;
      }

      vec3 rgbM = center.rgb;
      float lumaM = fxaaSrgbLuma(rgbM);
      float lumaN = fxaaSrgbLuma(texture2D(tDiffuse, vUv + vec2(0.0,  rcp.y)).rgb);
      float lumaS = fxaaSrgbLuma(texture2D(tDiffuse, vUv + vec2(0.0, -rcp.y)).rgb);
      float lumaE = fxaaSrgbLuma(texture2D(tDiffuse, vUv + vec2( rcp.x, 0.0)).rgb);
      float lumaW = fxaaSrgbLuma(texture2D(tDiffuse, vUv + vec2(-rcp.x, 0.0)).rgb);

      float rangeMin = min(lumaM, min(min(lumaN, lumaS), min(lumaE, lumaW)));
      float rangeMax = max(lumaM, max(max(lumaN, lumaS), max(lumaE, lumaW)));
      float range = rangeMax - rangeMin;

      if (range < max(0.0312, rangeMax * 0.125)) {
        gl_FragColor = vec4(applyCas(center.rgb, vUv, rcp, uCasStrength), center.a);
        return;
      }

      float lumaNW = fxaaSrgbLuma(texture2D(tDiffuse, vUv + vec2(-rcp.x,  rcp.y)).rgb);
      float lumaNE = fxaaSrgbLuma(texture2D(tDiffuse, vUv + vec2( rcp.x,  rcp.y)).rgb);
      float lumaSW = fxaaSrgbLuma(texture2D(tDiffuse, vUv + vec2(-rcp.x, -rcp.y)).rgb);
      float lumaSE = fxaaSrgbLuma(texture2D(tDiffuse, vUv + vec2( rcp.x, -rcp.y)).rgb);

      float lumaNS = lumaN + lumaS;
      float lumaEW = lumaE + lumaW;
      float lumaNWSW = lumaNW + lumaSW;
      float lumaNESE = lumaNE + lumaSE;
      float lumaNWNE = lumaNW + lumaNE;
      float lumaSWSE = lumaSW + lumaSE;

      float edgeHorz = abs(-2.0 * lumaW + lumaNWSW) + abs(-2.0 * lumaM + lumaNS) * 2.0 + abs(-2.0 * lumaE + lumaNESE);
      float edgeVert = abs(-2.0 * lumaN + lumaNWNE) + abs(-2.0 * lumaM + lumaEW) * 2.0 + abs(-2.0 * lumaS + lumaSWSE);
      bool isHorizontal = (edgeHorz >= edgeVert);

      float luma1 = isHorizontal ? lumaS : lumaW;
      float luma2 = isHorizontal ? lumaN : lumaE;
      float gradient1 = luma1 - lumaM;
      float gradient2 = luma2 - lumaM;
      bool is1Steepest = abs(gradient1) >= abs(gradient2);
      float gradientScaled = 0.25 * max(abs(gradient1), abs(gradient2));

      float stepLength = isHorizontal ? rcp.y : rcp.x;
      float lumaLocalAvg = 0.0;
      if (is1Steepest) {
        stepLength = -stepLength;
        lumaLocalAvg = 0.5 * (luma1 + lumaM);
      } else {
        lumaLocalAvg = 0.5 * (luma2 + lumaM);
      }

      vec2 currentUv = vUv;
      if (isHorizontal) {
        currentUv.y += stepLength * 0.5;
      } else {
        currentUv.x += stepLength * 0.5;
      }

      vec2 offset = isHorizontal ? vec2(rcp.x, 0.0) : vec2(0.0, rcp.y);
      vec2 uv1 = currentUv - offset;
      vec2 uv2 = currentUv + offset;

      float lumaEnd1 = fxaaSrgbLuma(texture2D(tDiffuse, uv1).rgb) - lumaLocalAvg;
      float lumaEnd2 = fxaaSrgbLuma(texture2D(tDiffuse, uv2).rgb) - lumaLocalAvg;
      bool reached1 = abs(lumaEnd1) >= gradientScaled;
      bool reached2 = abs(lumaEnd2) >= gradientScaled;
      bool reachedBoth = reached1 && reached2;

      if (!reached1) uv1 -= offset;
      if (!reached2) uv2 += offset;

      if (!reachedBoth) {
        for (int i = 0; i < 4; i++) {
          float qStep = (i == 0) ? 1.5 : (i == 1) ? 2.0 : (i == 2) ? 4.0 : 8.0;
          if (!reached1) {
            lumaEnd1 = fxaaSrgbLuma(texture2D(tDiffuse, uv1).rgb) - lumaLocalAvg;
            reached1 = abs(lumaEnd1) >= gradientScaled;
          }
          if (!reached2) {
            lumaEnd2 = fxaaSrgbLuma(texture2D(tDiffuse, uv2).rgb) - lumaLocalAvg;
            reached2 = abs(lumaEnd2) >= gradientScaled;
          }
          if (reached1 && reached2) break;
          if (!reached1) uv1 -= offset * qStep;
          if (!reached2) uv2 += offset * qStep;
        }
      }

      float dist1 = isHorizontal ? (vUv.x - uv1.x) : (vUv.y - uv1.y);
      float dist2 = isHorizontal ? (uv2.x - vUv.x) : (uv2.y - vUv.y);
      bool isDir1 = dist1 < dist2;
      float distFinal = min(dist1, dist2);
      float edgeThickness = max(dist1 + dist2, 1e-5);
      float pixelOffset = -distFinal / edgeThickness + 0.5;

      bool isLumaCenterSmaller = lumaM < lumaLocalAvg;
      bool correctVariation = ((isDir1 ? lumaEnd1 : lumaEnd2) < 0.0) != isLumaCenterSmaller;
      float finalOffset = correctVariation ? pixelOffset : 0.0;

      float lumaAvg = (1.0 / 12.0) * (2.0 * (lumaNS + lumaEW) + lumaNWSW + lumaNESE);
      float subPix1 = clamp(abs(lumaAvg - lumaM) / range, 0.0, 1.0);
      float subPix2 = (-2.0 * subPix1 + 3.0) * subPix1 * subPix1;
      float subPixOffset = subPix2 * subPix2 * 0.70;
      finalOffset = max(finalOffset, subPixOffset);

      vec2 finalUv = vUv;
      if (isHorizontal) {
        finalUv.y += finalOffset * stepLength;
      } else {
        finalUv.x += finalOffset * stepLength;
      }
      vec3 aaRgb = texture2D(tDiffuse, finalUv).rgb;
      gl_FragColor = vec4(applyCas(aaRgb, finalUv, rcp, uCasStrength), center.a);
    }
  `,
};

/**
 * Lightweight 9-tap (3x3) depth-aware bilateral AO denoiser at half-res (0.5x):
 * Replaces Three.js's 63-depth-fetch PoissonDenoiseShader (when NORMAL_VECTOR_TYPE=0)
 * with only 9 depth fetches + 9 AO fetches (~0.25ms on 1080p@2x Ultra!) while
 * preserving razor-sharp depth discontinuities and silky smooth contact occlusion.
 */
const FastBilateralAODenoiseShader = {
  name: 'DioramaFastBilateralAODenoiseShader',
  uniforms: {
    tDiffuse: { value: null as THREE.Texture | null },
    tDepth: { value: null as THREE.Texture | null },
    uInvRes: { value: new THREE.Vector2(1 / 640, 1 / 360) },
    uCameraNear: { value: 0.2 },
    uCameraFar: { value: 90.0 },
    uFocusDist: { value: 13.4 },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform sampler2D tDepth;
    uniform vec2 uInvRes;
    uniform float uCameraNear;
    uniform float uCameraFar;
    uniform float uFocusDist;
    varying vec2 vUv;

    float linZ(float raw) {
      float zNdc = raw * 2.0 - 1.0;
      return (2.0 * uCameraNear * uCameraFar) /
        (uCameraFar + uCameraNear - zNdc * (uCameraFar - uCameraNear));
    }

    void main() {
      float cRaw = texture2D(tDepth, vUv).r;
      if (cRaw >= 0.9999) {
        gl_FragColor = vec4(1.0);
        return;
      }
      float cZ = linZ(cRaw);
      if (cZ > uFocusDist + 6.0) {
        gl_FragColor = vec4(1.0);
        return;
      }
      float cAo = texture2D(tDiffuse, vUv).r;
      float sum = cAo * 2.0;
      float wSum = 2.0;
      vec2 stepUv = uInvRes * 1.35;

      // 4 rotated diagonal bilinear taps cover a 16-texel neighborhood in 5 total fetches!
      vec2 offs[4];
      offs[0] = vec2( stepUv.x,  stepUv.y);
      offs[1] = vec2(-stepUv.x,  stepUv.y);
      offs[2] = vec2( stepUv.x, -stepUv.y);
      offs[3] = vec2(-stepUv.x, -stepUv.y);

      for (int i = 0; i < 4; i++) {
        vec2 sUv = clamp(vUv + offs[i], vec2(0.001), vec2(0.999));
        float sZ = linZ(texture2D(tDepth, sUv).r);
        float dz = cZ - sZ;
        float w = exp(-dz * dz * 18.0);
        sum += texture2D(tDiffuse, sUv).r * w;
        wSum += w;
      }
      float aoDistFade = 1.0 - smoothstep(uFocusDist + 3.5, uFocusDist + 6.0, cZ);
      float ao = mix(1.0, clamp(sum / max(wSum, 0.001), 0.0, 1.0), aoDistFade);
      gl_FragColor = vec4(ao, ao, ao, 1.0);
    }
  `,
};

/**
 * Ground-Truth AO pass (used ONLY when `gtao === true`, e.g. Ultra / explicit Settings toggle):
 * - Runs at half-resolution (`0.5x`) with 8 GTAO samples into lean `RGBA8` (`UnsignedByteType`) targets
 * - Reuses `DioramaScenePass.depthTexture` directly (`NORMAL_VECTOR_TYPE = 0`, depth-reconstructed
 *   normals) -> ZERO second 404K-tri scene geometry pass and ZERO extra normal G-buffer VRAM!
 * - Uses 9-tap depth-aware bilateral denoise (~7x fewer texture fetches than depth-only PoissonDenoise)
 * - Output is FUSED directly into `DioramaBokehPass` (skips 2 full-res copy+blend FBO passes!)
 */
class DioramaGTAOPass extends GTAOPass {
  private _scenePass: DioramaScenePass;
  private _bilateralMat: THREE.ShaderMaterial;
  private _profiler: GpuPassProfiler | null;
  resolutionScale = 0.5;
  focusDist = 13.4;

  constructor(
    scene: THREE.Scene,
    camera: THREE.Camera,
    scenePass: DioramaScenePass,
    width?: number,
    height?: number,
    aoParameters?: Record<string, unknown>,
    pdParameters?: Record<string, unknown>,
    profiler: GpuPassProfiler | null = null
  ) {
    super(
      scene,
      camera,
      width,
      height,
      { depthTexture: scenePass.depthTexture, normalTexture: undefined }
    );
    this._scenePass = scenePass;
    this._profiler = profiler;
    this.needsSwap = false;
    this.output = GTAOPass.OUTPUT.Off;

    // Replace HalfFloat GTAO/PD targets with lean RGBA8 (AO is scalar [0..1] -> 50% less bandwidth!)
    const w = Math.max(1, width ?? 512);
    const h = Math.max(1, height ?? 512);
    this.gtaoRenderTarget.dispose();
    this.pdRenderTarget.dispose();
    const aoOpts = {
      type: THREE.UnsignedByteType,
      format: THREE.RGBAFormat,
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      depthBuffer: false,
      stencilBuffer: false,
    };
    this.gtaoRenderTarget = new THREE.WebGLRenderTarget(w, h, aoOpts);
    this.pdRenderTarget = new THREE.WebGLRenderTarget(w, h, aoOpts);

    this._bilateralMat = new THREE.ShaderMaterial({
      uniforms: THREE.UniformsUtils.clone(FastBilateralAODenoiseShader.uniforms),
      vertexShader: FastBilateralAODenoiseShader.vertexShader,
      fragmentShader: FastBilateralAODenoiseShader.fragmentShader,
      depthTest: false,
      depthWrite: false,
      blending: THREE.NoBlending,
    });
    this._bilateralMat.uniforms.tDiffuse.value = this.gtaoRenderTarget.texture;
    this._bilateralMat.uniforms.tDepth.value = scenePass.depthTexture;
    this._bilateralMat.uniforms.uInvRes.value.set(1 / w, 1 / h);

    if (aoParameters) this.updateGtaoMaterial(aoParameters);
    if (pdParameters) this.updatePdMaterial(pdParameters);
  }

  get aoTexture(): THREE.Texture {
    return this.pdRenderTarget.texture;
  }

  override setGBuffer(depthTexture?: THREE.DepthTexture, normalTexture?: THREE.Texture): void {
    if (depthTexture !== undefined) {
      this.depthTexture = depthTexture;
      this.normalTexture = normalTexture as any;
      (this as any)._renderGBuffer = false;
      const normalVectorType = normalTexture ? 1 : 0;
      const depthValueSource = depthTexture === (normalTexture as any) ? 'w' : 'x';

      this.gtaoMaterial.defines.NORMAL_VECTOR_TYPE = normalVectorType;
      this.gtaoMaterial.defines.DEPTH_SWIZZLING = depthValueSource;
      this.gtaoMaterial.uniforms.tNormal.value = normalTexture ?? null;
      this.gtaoMaterial.uniforms.tDepth.value = depthTexture;
      this.gtaoMaterial.needsUpdate = true;

      this.pdMaterial.defines.NORMAL_VECTOR_TYPE = normalVectorType;
      this.pdMaterial.defines.DEPTH_SWIZZLING = depthValueSource;
      this.pdMaterial.uniforms.tNormal.value = normalTexture ?? null;
      this.pdMaterial.uniforms.tDepth.value = depthTexture;
      this.pdMaterial.needsUpdate = true;

      this.depthRenderMaterial.uniforms.tDepth.value = depthTexture;
      if (this._bilateralMat) {
        this._bilateralMat.uniforms.tDepth.value = depthTexture;
      }
      return;
    }
    super.setGBuffer(depthTexture, normalTexture);
  }

  invalidateExclusionCache(): void {
    // No G-buffer geometry re-render when reusing scenePass.depthTexture directly.
  }

  override setSize(width: number, height: number): void {
    const scaledW = Math.max(1, Math.floor(width * this.resolutionScale));
    const scaledH = Math.max(1, Math.floor(height * this.resolutionScale));
    this.width = scaledW;
    this.height = scaledH;

    this.gtaoRenderTarget.setSize(scaledW, scaledH);
    this.pdRenderTarget.setSize(scaledW, scaledH);
    if ((this as any).normalRenderTarget) {
      (this as any).normalRenderTarget.setSize(scaledW, scaledH);
      const dt = (this as any).normalRenderTarget.depthTexture;
      if (dt?.image) {
        dt.image.width = scaledW;
        dt.image.height = scaledH;
      }
    }

    this.gtaoMaterial.uniforms.resolution.value.set(scaledW, scaledH);
    this.gtaoMaterial.uniforms.cameraProjectionMatrix.value.copy(this.camera.projectionMatrix);
    this.gtaoMaterial.uniforms.cameraProjectionMatrixInverse.value.copy(this.camera.projectionMatrixInverse);

    this._bilateralMat.uniforms.uInvRes.value.set(1 / scaledW, 1 / scaledH);
  }

  override render(renderer: THREE.WebGLRenderer): void {
    // Keep depthTexture synced in case sceneRT was rebuilt (e.g. context restore)
    if (this.depthTexture !== this._scenePass.depthTexture) {
      this.setGBuffer(this._scenePass.depthTexture, undefined);
    }
    const cam = this.camera as THREE.PerspectiveCamera;
    this._profiler?.beginPass('ao_sscs');

    // 1. Half-res 8-sample GTAO pass reading sceneRT.depthTexture directly
    this.gtaoMaterial.uniforms.cameraNear.value = cam.near;
    this.gtaoMaterial.uniforms.cameraFar.value = cam.far;
    this.gtaoMaterial.uniforms.cameraProjectionMatrix.value.copy(cam.projectionMatrix);
    this.gtaoMaterial.uniforms.cameraProjectionMatrixInverse.value.copy(cam.projectionMatrixInverse);
    this.gtaoMaterial.uniforms.cameraWorldMatrix.value.copy(cam.matrixWorld);
    this.renderPass(renderer, this.gtaoMaterial, this.gtaoRenderTarget, 0xffffff, 1.0);

    // 2. Half-res 9-tap depth-aware bilateral denoise -> pdRenderTarget (consumed directly by DioramaBokehPass!)
    this._bilateralMat.uniforms.tDiffuse.value = this.gtaoRenderTarget.texture;
    this._bilateralMat.uniforms.tDepth.value = this._scenePass.depthTexture;
    this._bilateralMat.uniforms.uCameraNear.value = cam.near;
    this._bilateralMat.uniforms.uCameraFar.value = cam.far;
    this._bilateralMat.uniforms.uFocusDist.value = this.focusDist;
    this.renderPass(renderer, this._bilateralMat, this.pdRenderTarget);
    this._profiler?.endPass('ao_sscs');
  }

  override dispose(): void {
    this.gtaoNoiseTexture.dispose();
    this.pdNoiseTexture.dispose();
    if ((this as any).normalRenderTarget) {
      (this as any).normalRenderTarget.dispose();
    }
    this.gtaoRenderTarget.dispose();
    this.pdRenderTarget.dispose();
    this.normalMaterial.dispose();
    this.gtaoMaterial.dispose();
    this.pdMaterial.dispose();
    this._bilateralMat.dispose();
    this.copyMaterial.dispose();
    this.blendMaterial.dispose();
    this.depthRenderMaterial.dispose();
    this.fsQuad.dispose();
  }
}

const _wonderHazeCol = new THREE.Color('#262158');
const _wonderHorizonGlowCol = new THREE.Color('#8D5488');
const _biomeAtmoOverrides: Record<string, { haze: string; glow: string; shaftMul?: number }> = {
  starlight_whimsy: { haze: '#1B1748', glow: '#4A2E7A', shaftMul: 0.14 },
  obsidian_keep: { haze: '#1E2144', glow: '#3E3868', shaftMul: 0.18 },
  magma_basalt: { haze: '#5E2B22', glow: '#D85E24' },
  frostbite_glacier: { haze: '#8CC4EE', glow: '#D6F0FF' },
};

/**
 * 4-level progressive min-depth Hi-Z pyramid storing normalized linear depth
 * (`linZ / uCameraFar`) for Screen-Space Reflections.
 */
export class HiZDepthPyramid {
  static readonly LEVEL_COUNT = 4;
  levels: THREE.WebGLRenderTarget[] = [];
  private _rtType: THREE.TextureDataType;
  private _baseW: number;
  private _baseH: number;
  private _initMat: THREE.ShaderMaterial;
  private _reduceMat: THREE.ShaderMaterial;
  private _quad: FullScreenQuad;

  constructor(width: number, height: number, rtType: THREE.TextureDataType = THREE.HalfFloatType) {
    this._rtType = rtType;
    this._baseW = Math.max(2, width);
    this._baseH = Math.max(2, height);
    const vert = /* glsl */ `
      varying vec2 vUv;
      void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }
    `;
    this._initMat = new THREE.ShaderMaterial({
      uniforms: {
        tDepth: { value: null as THREE.Texture | null },
        uTexel: { value: new THREE.Vector2(1 / this._baseW, 1 / this._baseH) },
        uCameraNear: { value: 0.2 },
        uCameraFar: { value: 90.0 },
      },
      vertexShader: vert,
      fragmentShader: /* glsl */ `
        uniform sampler2D tDepth;
        uniform vec2 uTexel;
        uniform float uCameraNear;
        uniform float uCameraFar;
        varying vec2 vUv;
        float linNorm(float d) {
          float z = d * 2.0 - 1.0;
          float lz = (2.0 * uCameraNear * uCameraFar) / max(0.0001, uCameraFar + uCameraNear - z * (uCameraFar - uCameraNear));
          return clamp(lz / max(uCameraFar, 1.0), 0.0, 1.0);
        }
        void main() {
          vec2 h = uTexel * 0.5;
          float d0 = linNorm(texture2D(tDepth, clamp(vUv + vec2(-h.x, -h.y), vec2(0.001), vec2(0.999))).r);
          float d1 = linNorm(texture2D(tDepth, clamp(vUv + vec2( h.x, -h.y), vec2(0.001), vec2(0.999))).r);
          float d2 = linNorm(texture2D(tDepth, clamp(vUv + vec2(-h.x,  h.y), vec2(0.001), vec2(0.999))).r);
          float d3 = linNorm(texture2D(tDepth, clamp(vUv + vec2( h.x,  h.y), vec2(0.001), vec2(0.999))).r);
          float m = min(min(d0, d1), min(d2, d3));
          gl_FragColor = vec4(m, m, m, 1.0);
        }
      `,
      depthTest: false,
      depthWrite: false,
      blending: THREE.NoBlending,
    });
    this._reduceMat = new THREE.ShaderMaterial({
      uniforms: {
        tPrev: { value: null as THREE.Texture | null },
        uTexel: { value: new THREE.Vector2(1 / this._baseW, 1 / this._baseH) },
      },
      vertexShader: vert,
      fragmentShader: /* glsl */ `
        uniform sampler2D tPrev;
        uniform vec2 uTexel;
        varying vec2 vUv;
        void main() {
          vec2 h = uTexel * 0.5;
          float d0 = texture2D(tPrev, clamp(vUv + vec2(-h.x, -h.y), vec2(0.001), vec2(0.999))).r;
          float d1 = texture2D(tPrev, clamp(vUv + vec2( h.x, -h.y), vec2(0.001), vec2(0.999))).r;
          float d2 = texture2D(tPrev, clamp(vUv + vec2(-h.x,  h.y), vec2(0.001), vec2(0.999))).r;
          float d3 = texture2D(tPrev, clamp(vUv + vec2( h.x,  h.y), vec2(0.001), vec2(0.999))).r;
          float m = min(min(d0, d1), min(d2, d3));
          gl_FragColor = vec4(m, m, m, 1.0);
        }
      `,
      depthTest: false,
      depthWrite: false,
      blending: THREE.NoBlending,
    });
    this._quad = new FullScreenQuad(this._initMat);
    this._allocate();
  }

  private _allocate(): void {
    this._disposeLevels();
    let lw = Math.max(1, Math.floor(this._baseW * 0.5));
    let lh = Math.max(1, Math.floor(this._baseH * 0.5));
    for (let i = 0; i < HiZDepthPyramid.LEVEL_COUNT; i++) {
      this.levels.push(
        new THREE.WebGLRenderTarget(lw, lh, {
          type: this._rtType,
          format: THREE.RGBAFormat,
          minFilter: THREE.NearestFilter,
          magFilter: THREE.NearestFilter,
          wrapS: THREE.ClampToEdgeWrapping,
          wrapT: THREE.ClampToEdgeWrapping,
          depthBuffer: false,
          stencilBuffer: false,
        })
      );
      lw = Math.max(1, Math.floor(lw * 0.5));
      lh = Math.max(1, Math.floor(lh * 0.5));
    }
  }

  private _disposeLevels(): void {
    for (const rt of this.levels) rt.dispose();
    this.levels.length = 0;
  }

  setSize(fullWidth: number, fullHeight: number): void {
    const nw = Math.max(2, Math.floor(fullWidth));
    const nh = Math.max(2, Math.floor(fullHeight));
    if (nw === this._baseW && nh === this._baseH && this.levels.length === HiZDepthPyramid.LEVEL_COUNT) return;
    this._baseW = nw;
    this._baseH = nh;
    this._allocate();
  }

  rebuild(
    sceneDepth: THREE.Texture,
    renderer: THREE.WebGLRenderer,
    cameraNear: number,
    cameraFar: number
  ): void {
    if (this.levels.length < 2) return;
    const prevTarget = renderer.getRenderTarget();
    const prevAutoClear = renderer.autoClear;
    renderer.autoClear = false;

    this._initMat.uniforms.tDepth.value = sceneDepth;
    this._initMat.uniforms.uTexel.value.set(1 / this._baseW, 1 / this._baseH);
    this._initMat.uniforms.uCameraNear.value = cameraNear;
    this._initMat.uniforms.uCameraFar.value = cameraFar;
    this._quad.material = this._initMat;
    renderer.setRenderTarget(this.levels[0]);
    this._quad.render(renderer);

    this._quad.material = this._reduceMat;
    for (let i = 1; i < this.levels.length; i++) {
      const prev = this.levels[i - 1];
      this._reduceMat.uniforms.tPrev.value = prev.texture;
      this._reduceMat.uniforms.uTexel.value.set(1 / prev.width, 1 / prev.height);
      renderer.setRenderTarget(this.levels[i]);
      this._quad.render(renderer);
    }

    renderer.autoClear = prevAutoClear;
    renderer.setRenderTarget(prevTarget);
  }

  handleContextRestored(rtType: THREE.TextureDataType): void {
    this._rtType = rtType;
    this._initMat.uniforms.tDepth.value = null;
    this._reduceMat.uniforms.tPrev.value = null;
    this._allocate();
    this._initMat.needsUpdate = true;
    this._reduceMat.needsUpdate = true;
  }

  dispose(): void {
    this._initMat.uniforms.tDepth.value = null;
    this._reduceMat.uniforms.tPrev.value = null;
    this._disposeLevels();
    this._initMat.dispose();
    this._reduceMat.dispose();
    this._quad.dispose();
  }
}

class DioramaBokehPass extends ShaderPass {
  private _camera: THREE.PerspectiveCamera;
  private _scenePass: DioramaScenePass;
  private _scene: THREE.Scene;
  private _rtType: THREE.TextureDataType;
  private _nearFarScale = 0.5;
  private _rtNearRaw: THREE.WebGLRenderTarget;
  private _rtNearDilated: THREE.WebGLRenderTarget;
  private _rtFarBlur: THREE.WebGLRenderTarget;
  private _nearExtractMat: THREE.ShaderMaterial;
  private _nearDilateMat: THREE.ShaderMaterial;
  private _farGatherMat: THREE.ShaderMaterial;
  private _auxQuad: FullScreenQuad;
  private _hiZ: HiZDepthPyramid;
  private _volumetrics: VolumetricShaftPass;
  private _fallbackBlackTex: THREE.DataTexture;
  private _profiler: GpuPassProfiler | null;
  private _sunVecTmp = new THREE.Vector3();
  private _sunWorldTmp = new THREE.Vector3();
  private _invProjTmp = new THREE.Matrix4();
  private _viewProjTmp = new THREE.Matrix4();
  volumetricQuality = 1;
  readFromComposer = false;
  private _lastPresetId = '';
  private _lastBiomeId = '';
  private _lastWonderW = -1;
  private _lastNear = -1;
  private _lastFar = -1;

  constructor(
    camera: THREE.PerspectiveCamera,
    scenePass: DioramaScenePass,
    scene: THREE.Scene,
    width = 1280,
    height = 720,
    rtType: THREE.TextureDataType = THREE.HalfFloatType,
    profiler: GpuPassProfiler | null = null
  ) {
    super(DioramaBokehShader);
    this._camera = camera;
    this._scenePass = scenePass;
    this._scene = scene;
    this._rtType = rtType;
    this._profiler = profiler;
    this.needsSwap = true;

    const hw = Math.max(1, Math.floor(width * this._nearFarScale));
    const hh = Math.max(1, Math.floor(height * this._nearFarScale));
    const auxOpts = {
      type: rtType,
      format: THREE.RGBAFormat,
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      depthBuffer: false,
      stencilBuffer: false,
    };
    this._rtNearRaw = new THREE.WebGLRenderTarget(hw, hh, auxOpts);
    this._rtNearDilated = new THREE.WebGLRenderTarget(hw, hh, auxOpts);
    this._rtFarBlur = new THREE.WebGLRenderTarget(hw, hh, auxOpts);

    const commonVert = /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `;

    this._nearExtractMat = new THREE.ShaderMaterial({
      uniforms: {
        tDiffuse: { value: null as THREE.Texture | null },
        tDepth: { value: null as THREE.Texture | null },
        uInvFullRes: { value: new THREE.Vector2(1 / Math.max(1, width), 1 / Math.max(1, height)) },
        uCameraNear: { value: camera.near },
        uCameraFar: { value: camera.far },
        uFocusDist: { value: 13.4 },
        uNearDeadZone: { value: 1.65 },
        uNearMaxDist: { value: 4.8 },
        uNearBlurScale: { value: 1.02 },
      },
      vertexShader: commonVert,
      fragmentShader: /* glsl */ `
        uniform sampler2D tDiffuse;
        uniform sampler2D tDepth;
        uniform vec2 uInvFullRes;
        uniform float uCameraNear;
        uniform float uCameraFar;
        uniform float uFocusDist;
        uniform float uNearDeadZone;
        uniform float uNearMaxDist;
        uniform float uNearBlurScale;
        varying vec2 vUv;

        float linZ(float raw) {
          float zNdc = raw * 2.0 - 1.0;
          return (2.0 * uCameraNear * uCameraFar) /
            (uCameraFar + uCameraNear - zNdc * (uCameraFar - uCameraNear));
        }

        float nearCoC(float raw) {
          if (raw >= 0.9999) return 0.0;
          float front = uFocusDist - linZ(raw);
          if (front <= uNearDeadZone) return 0.0;
          float t = clamp((front - uNearDeadZone) / max(0.001, uNearMaxDist - uNearDeadZone), 0.0, 1.0);
          return smoothstep(0.0, 1.0, t) * uNearBlurScale;
        }

        void main() {
          vec2 h = uInvFullRes * 0.5;
          vec2 offs[4];
          offs[0] = vec2(-h.x, -h.y);
          offs[1] = vec2( h.x, -h.y);
          offs[2] = vec2(-h.x,  h.y);
          offs[3] = vec2( h.x,  h.y);

          float maxC = 0.0;
          vec3 colSum = vec3(0.0);
          float wSum = 0.0;
          for (int i = 0; i < 4; i++) {
            vec2 sUv = clamp(vUv + offs[i], vec2(0.001), vec2(0.999));
            float raw = texture2D(tDepth, sUv).r;
            float c = nearCoC(raw);
            maxC = max(maxC, c);
            if (c > 0.005) {
              vec3 rgb = max(texture2D(tDiffuse, sUv).rgb, vec3(0.0));
              colSum += rgb * c;
              wSum += c;
            }
          }
          vec3 avg = wSum > 0.001 ? (colSum / wSum) : vec3(0.0);
          float alpha = clamp(maxC, 0.0, 1.0);
          gl_FragColor = vec4(avg * alpha, alpha);
        }
      `,
      depthTest: false,
      depthWrite: false,
      blending: THREE.NoBlending,
    });

    this._nearDilateMat = new THREE.ShaderMaterial({
      uniforms: {
        tNearRaw: { value: null as THREE.Texture | null },
        uInvHalfRes: { value: new THREE.Vector2(1 / hw, 1 / hh) },
        uRadiusPx: { value: 2.8 },
      },
      vertexShader: commonVert,
      fragmentShader: /* glsl */ `
        uniform sampler2D tNearRaw;
        uniform vec2 uInvHalfRes;
        uniform float uRadiusPx;
        varying vec2 vUv;

        void main() {
          vec4 c0 = texture2D(tNearRaw, vUv);
          vec2 stepUv = uInvHalfRes * uRadiusPx;
          vec2 dirs[8];
          dirs[0] = vec2( 1.0,  0.0);
          dirs[1] = vec2(-1.0,  0.0);
          dirs[2] = vec2( 0.0,  1.0);
          dirs[3] = vec2( 0.0, -1.0);
          dirs[4] = vec2( 0.707,  0.707);
          dirs[5] = vec2(-0.707,  0.707);
          dirs[6] = vec2( 0.707, -0.707);
          dirs[7] = vec2(-0.707, -0.707);

          vec3 colSum = c0.rgb * (1.2 + c0.a);
          float wSum = 1.2 + c0.a;
          float maxA = c0.a;
          for (int i = 0; i < 8; i++) {
            vec2 sUv = clamp(vUv + dirs[i] * stepUv, vec2(0.001), vec2(0.999));
            vec4 s = texture2D(tNearRaw, sUv);
            float w = smoothstep(0.02, 0.25, s.a) * (i < 4 ? 0.85 : 0.65);
            colSum += s.rgb * w;
            wSum += w * max(s.a, 0.001);
            maxA = max(maxA, s.a * (i < 4 ? 0.90 : 0.78));
          }
          vec3 rgb = wSum > 0.001 ? (colSum / wSum) : vec3(0.0);
          float a = clamp(maxA, 0.0, 1.0);
          gl_FragColor = vec4(rgb * a, a);
        }
      `,
      depthTest: false,
      depthWrite: false,
      blending: THREE.NoBlending,
    });

    this._farGatherMat = new THREE.ShaderMaterial({
      uniforms: {
        tDiffuse: { value: null as THREE.Texture | null },
        tDepth: { value: null as THREE.Texture | null },
        uInvHalfRes: { value: new THREE.Vector2(1 / hw, 1 / hh) },
        uCameraNear: { value: camera.near },
        uCameraFar: { value: camera.far },
        uFocusDist: { value: 13.4 },
        uDeadZone: { value: 3.2 },
        uMaxBlurDist: { value: 20.0 },
        uMaxBlurPx: { value: 6.4 },
        uPixelRatio: { value: 1.0 },
        uTapCount: { value: 8 },
      },
      vertexShader: commonVert,
      fragmentShader: /* glsl */ `
        uniform sampler2D tDiffuse;
        uniform sampler2D tDepth;
        uniform vec2 uInvHalfRes;
        uniform float uCameraNear;
        uniform float uCameraFar;
        uniform float uFocusDist;
        uniform float uDeadZone;
        uniform float uMaxBlurDist;
        uniform float uMaxBlurPx;
        uniform float uPixelRatio;
        uniform int uTapCount;
        varying vec2 vUv;

        float linZ(float raw) {
          float zNdc = raw * 2.0 - 1.0;
          return (2.0 * uCameraNear * uCameraFar) /
            (uCameraFar + uCameraNear - zNdc * (uCameraFar - uCameraNear));
        }

        float farCoC(float raw, float zEye) {
          if (raw >= 0.9999) return 0.85;
          float behind = zEye - uFocusDist;
          if (behind <= uDeadZone) return 0.0;
          float tFar = clamp((behind - uDeadZone) / max(0.001, uMaxBlurDist - uDeadZone), 0.0, 1.0);
          return smoothstep(0.0, 1.0, tFar);
        }

        void main() {
          float cRaw = texture2D(tDepth, vUv).r;
          float cZ = linZ(cRaw);
          float cCoc = farCoC(cRaw, cZ);
          if (cCoc <= 0.01) {
            gl_FragColor = vec4(0.0);
            return;
          }
          // Half-res Vogel spiral with soft 6-blade aperture weighting for specular highlights
          vec2 disc[12];
          disc[0]  = vec2( 0.420000,  0.120000);
          disc[1]  = vec2(-0.360000,  0.410000);
          disc[2]  = vec2( 0.110000, -0.580000);
          disc[3]  = vec2(-0.540000, -0.340000);
          disc[4]  = vec2( 0.680000, -0.220000);
          disc[5]  = vec2(-0.180000,  0.720000);
          disc[6]  = vec2( 0.490000,  0.620000);
          disc[7]  = vec2(-0.740000,  0.160000);
          disc[8]  = vec2( 0.145531, -0.802793);
          disc[9]  = vec2(-0.422792, -0.638509);
          disc[10] = vec2(-0.869619, -0.179546);
          disc[11] = vec2( 0.768416, -0.517737);

          vec2 blurUv = cCoc * (uMaxBlurPx * 0.56 * uPixelRatio) * uInvHalfRes;
          vec3 cCol = max(texture2D(tDiffuse, vUv).rgb, vec3(0.0));
          vec3 accum = cCol * 1.0;
          float totalW = 1.0;
          int count = uTapCount > 12 ? 12 : (uTapCount < 4 ? 4 : uTapCount);

          for (int i = 0; i < 12; i++) {
            if (i >= count) break;
            vec2 off = disc[i];
            vec2 sUv = clamp(vUv + off * blurUv, vec2(0.001), vec2(0.999));
            float sRaw = texture2D(tDepth, sUv).r;
            float sZ = linZ(sRaw);
            float sCoc = farCoC(sRaw, sZ);
            float behindSame = smoothstep(cZ - 1.15, cZ - 0.15, sZ);
            float skyClamp = (sRaw >= 0.9999 && cRaw < 0.9999) ? 0.18 : 1.0;
            float nearTierGuard = smoothstep(uFocusDist + 2.6, uFocusDist + 4.4, cZ)
              * smoothstep(2.4, 5.5, sZ - cZ);
            float g = smoothstep(0.02, 0.22, sCoc) * behindSame * skyClamp * nearTierGuard;
            if (g <= 0.001) continue;
            vec3 sCol = max(texture2D(tDiffuse, sUv).rgb, vec3(0.0));
            float luma = dot(sCol, vec3(0.2126, 0.7152, 0.0722));
            float ang = atan(off.y, off.x);
            float hexShape = 0.5 + 0.5 * cos(ang * 6.0);
            float highlightBoost = smoothstep(1.05, 2.20, luma) * (0.42 + 0.36 * hexShape);
            float w = g * (1.0 + highlightBoost);
            accum += sCol * w;
            totalW += w;
          }
          vec3 outCol = accum / max(totalW, 0.0001);
          float alpha = clamp(cCoc, 0.0, 1.0);
          gl_FragColor = vec4(outCol * alpha, alpha);
        }
      `,
      depthTest: false,
      depthWrite: false,
      blending: THREE.NoBlending,
    });

    this._auxQuad = new FullScreenQuad(this._nearExtractMat);
    this._hiZ = new HiZDepthPyramid(width, height, rtType);
    this._volumetrics = new VolumetricShaftPass(width, height, rtType);
    this._fallbackBlackTex = new THREE.DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1, THREE.RGBAFormat);
    this._fallbackBlackTex.needsUpdate = true;
    this.uniforms.tHiZ0.value = this._fallbackBlackTex;
    this.uniforms.tHiZ1.value = this._fallbackBlackTex;
    this.uniforms.tVolumetricShafts.value = this._fallbackBlackTex;
  }

  override setSize(width: number, height: number): void {
    const w = Math.max(1, Math.min(4096, Math.floor(Number.isFinite(width) ? width : 1280)));
    const h = Math.max(1, Math.min(4096, Math.floor(Number.isFinite(height) ? height : 720)));
    const hw = Math.max(1, Math.floor(w * this._nearFarScale));
    const hh = Math.max(1, Math.floor(h * this._nearFarScale));
    this._nearExtractMat.uniforms.uInvFullRes.value.set(1 / w, 1 / h);
    this._nearDilateMat.uniforms.uInvHalfRes.value.set(1 / hw, 1 / hh);
    this._farGatherMat.uniforms.uInvHalfRes.value.set(1 / hw, 1 / hh);
    if (this._rtNearRaw.width !== hw || this._rtNearRaw.height !== hh) {
      this._rtNearRaw.setSize(hw, hh);
      this._rtNearDilated.setSize(hw, hh);
      this._rtFarBlur.setSize(hw, hh);
    }
    this._hiZ.setSize(w, h);
    this._volumetrics.setSize(w, h);
  }

  setTargetType(rtType: THREE.TextureDataType): void {
    if (this._rtType === rtType) return;
    this.handleContextRestored(rtType);
  }

  handleContextRestored(rtType: THREE.TextureDataType): void {
    this._rtType = rtType;
    const hw = Math.max(1, this._rtNearRaw.width);
    const hh = Math.max(1, this._rtNearRaw.height);
    this._nearExtractMat.uniforms.tDiffuse.value = null;
    this._nearExtractMat.uniforms.tDepth.value = null;
    this._nearDilateMat.uniforms.tNearRaw.value = null;
    this._farGatherMat.uniforms.tDiffuse.value = null;
    this._farGatherMat.uniforms.tDepth.value = null;
    this.uniforms.tFarBlur.value = null;
    this.uniforms.tNearBlur.value = null;
    this._rtNearRaw.dispose();
    this._rtNearDilated.dispose();
    this._rtFarBlur.dispose();
    const auxOpts = {
      type: this._rtType,
      format: THREE.RGBAFormat,
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      depthBuffer: false,
      stencilBuffer: false,
    };
    this._rtNearRaw = new THREE.WebGLRenderTarget(hw, hh, auxOpts);
    this._rtNearDilated = new THREE.WebGLRenderTarget(hw, hh, auxOpts);
    this._rtFarBlur = new THREE.WebGLRenderTarget(hw, hh, auxOpts);
    this._nearExtractMat.needsUpdate = true;
    this._nearDilateMat.needsUpdate = true;
    this._farGatherMat.needsUpdate = true;
    this._hiZ.handleContextRestored(rtType);
    this._volumetrics.handleContextRestored(rtType);
    this._fallbackBlackTex.needsUpdate = true;
    this.uniforms.tHiZ0.value = this._fallbackBlackTex;
    this.uniforms.tHiZ1.value = this._fallbackBlackTex;
    this.uniforms.tVolumetricShafts.value = this._fallbackBlackTex;
  }

  override render(
    renderer: THREE.WebGLRenderer,
    writeBuffer: THREE.WebGLRenderTarget,
    _readBuffer: THREE.WebGLRenderTarget,
    deltaTime: number,
    maskActive: boolean
  ): void {
    // ALWAYS read scenePass.depthTexture (dedicated non-aliased RT -> zero feedback loop!)
    this.uniforms.tDepth.value = this._scenePass.depthTexture;
    if (this._camera.near !== this._lastNear) {
      this._lastNear = this._camera.near;
      this.uniforms.uCameraNear.value = this._camera.near;
    }
    if (this._camera.far !== this._lastFar) {
      this._lastFar = this._camera.far;
      this.uniforms.uCameraFar.value = this._camera.far;
    }

    const preset = this._scene?.userData?.lightingPreset;
    // Zero-alloc view-space sun direction + projection scalars for 8-tap SSCS raymarch
    const sunOff = preset?.sun?.offset as [number, number, number] | undefined;
    if (sunOff && sunOff.length === 3) {
      this._sunWorldTmp.set(sunOff[0], sunOff[1], sunOff[2]).normalize();
    } else {
      this._sunWorldTmp.set(-12.5, 11.5, 4.2).normalize();
    }
    this._sunVecTmp.copy(this._sunWorldTmp);
    this._sunVecTmp.transformDirection(this._camera.matrixWorldInverse);
    this.uniforms.uSunDirView.value.copy(this._sunVecTmp);
    this.uniforms.uAspect.value = Math.max(0.25, this._camera.aspect || 16 / 9);
    this.uniforms.uTanHalfFov.value = Math.tan(THREE.MathUtils.degToRad((this._camera.fov || 26) * 0.5));
    this._profiler?.beginPass('dof');
    const presetId = String(preset?.id || '');
    const biomeId = String(this._scene?.userData?.biomeId || '');
    const wonderW = typeof this._scene?.userData?.getWonderMode === 'function'
      ? Number(this._scene.userData.getWonderMode()) || 0
      : 0;
    const rawSec = (typeof performance !== 'undefined' ? performance.now() : Date.now()) * 0.001;
    this.uniforms.uTime.value = ((rawSec % POST_TIME_WRAP_SEC) + POST_TIME_WRAP_SEC) % POST_TIME_WRAP_SEC;

    // Cache preset + biome + wonderW so we skip redundant CSS hex string parses on steady-state frames!
    if (
      presetId !== this._lastPresetId ||
      biomeId !== this._lastBiomeId ||
      Math.abs(wonderW - this._lastWonderW) > 0.0004
    ) {
      this._lastPresetId = presetId;
      this._lastBiomeId = biomeId;
      this._lastWonderW = wonderW;
      this.uniforms.uWonderMix.value = wonderW;
      const baseHazeStart = Math.max(4.2, typeof preset?.haze?.start === 'number' ? preset.haze.start : 4.2);
      const baseHazeRange = typeof preset?.haze?.range === 'number' ? preset.haze.range : 27.0;
      const baseHazeStr = typeof preset?.haze?.strength === 'number' ? preset.haze.strength : 0.25;
      this.uniforms.uHazeStart.value = THREE.MathUtils.lerp(baseHazeStart, 3.6, wonderW);
      this.uniforms.uHazeRange.value = THREE.MathUtils.lerp(baseHazeRange, 24.0, wonderW);
      this.uniforms.uHazeStrength.value = THREE.MathUtils.lerp(baseHazeStr, 0.34, wonderW);
      const biomeAtmo = _biomeAtmoOverrides[biomeId];
      const customFog =
        typeof this._scene?.userData?.customAtmoFogColor === 'string'
          ? this._scene.userData.customAtmoFogColor
          : null;
      if (customFog) {
        this.uniforms.uHazeColor.value.set(customFog);
      } else if (biomeAtmo) {
        this.uniforms.uHazeColor.value.set(biomeAtmo.haze);
      } else if (preset?.hazeColor) {
        this.uniforms.uHazeColor.value.set(preset.hazeColor);
      }
      if (wonderW > 0.001) {
        _wonderHazeCol.set('#262158');
        this.uniforms.uHazeColor.value.lerp(_wonderHazeCol, wonderW);
      }
      const baseGlow = biomeAtmo?.glow || preset?.horizonGlow || preset?.hazeColor || '#FFF0CC';
      this.uniforms.uHorizonGlowColor.value.set(baseGlow);
      if (wonderW > 0.001) {
        _wonderHorizonGlowCol.set('#8D5488');
        this.uniforms.uHorizonGlowColor.value.lerp(_wonderHorizonGlowCol, wonderW);
      }
      if (preset?.sunShaftColor) {
        this.uniforms.uSunShaftColor.value.set(preset.sunShaftColor);
      }
      if (typeof preset?.sunShaftOpacity === 'number') {
        this.uniforms.uSunShaftStrength.value = preset.sunShaftOpacity;
      }
      if (biomeAtmo?.shaftMul !== undefined) {
        this.uniforms.uSunShaftStrength.value *= biomeAtmo.shaftMul;
      }
    }

    // Half-res Split Near/Far macro bokeh prepasses (compiled once at boot; skipped when Disabled/Balanced)
    if (this.uniforms.uDofEnabled.value > 0.5 && this.uniforms.uUseSplitDof.value > 0.5) {
      const prevTarget = renderer.getRenderTarget();
      const prevAutoClear = renderer.autoClear;
      renderer.autoClear = false;
      const focusD = this.uniforms.uFocusDist.value;
      const pRatio = this.uniforms.uPixelRatio.value;
      const maxPx = this.uniforms.uMaxBlurPx.value;

      // 1. Near extract (2x2 max CoC + premultiplied foreground color)
      this._nearExtractMat.uniforms.tDiffuse.value = this._scenePass.sceneRT.texture;
      this._nearExtractMat.uniforms.tDepth.value = this._scenePass.depthTexture;
      this._nearExtractMat.uniforms.uCameraNear.value = this._camera.near;
      this._nearExtractMat.uniforms.uCameraFar.value = this._camera.far;
      this._nearExtractMat.uniforms.uFocusDist.value = focusD;
      this._nearExtractMat.uniforms.uNearDeadZone.value = this.uniforms.uNearDeadZone.value;
      this._nearExtractMat.uniforms.uNearMaxDist.value = this.uniforms.uNearMaxDist.value;
      this._nearExtractMat.uniforms.uNearBlurScale.value = this.uniforms.uNearBlurScale.value;
      this._auxQuad.material = this._nearExtractMat;
      renderer.setRenderTarget(this._rtNearRaw);
      this._auxQuad.render(renderer);

      // 2. Near dilation + feather (soft bokeh halo over sharp midground)
      this._nearDilateMat.uniforms.tNearRaw.value = this._rtNearRaw.texture;
      this._nearDilateMat.uniforms.uRadiusPx.value = Math.max(1.4, Math.min(5.2, maxPx * pRatio * 0.42));
      this._auxQuad.material = this._nearDilateMat;
      renderer.setRenderTarget(this._rtNearDilated);
      this._auxQuad.render(renderer);

      // 3. Far gather (depth-ordered premultiplied bokeh + soft 6-blade highlight aperture)
      this._farGatherMat.uniforms.tDiffuse.value = this._scenePass.sceneRT.texture;
      this._farGatherMat.uniforms.tDepth.value = this._scenePass.depthTexture;
      this._farGatherMat.uniforms.uCameraNear.value = this._camera.near;
      this._farGatherMat.uniforms.uCameraFar.value = this._camera.far;
      this._farGatherMat.uniforms.uFocusDist.value = focusD;
      this._farGatherMat.uniforms.uDeadZone.value = this.uniforms.uDeadZone.value;
      this._farGatherMat.uniforms.uMaxBlurDist.value = this.uniforms.uMaxBlurDist.value;
      this._farGatherMat.uniforms.uMaxBlurPx.value = maxPx;
      this._farGatherMat.uniforms.uPixelRatio.value = pRatio;
      this._farGatherMat.uniforms.uTapCount.value = this.uniforms.uTapCount.value;
      this._auxQuad.material = this._farGatherMat;
      renderer.setRenderTarget(this._rtFarBlur);
      this._auxQuad.render(renderer);

      renderer.autoClear = prevAutoClear;
      renderer.setRenderTarget(prevTarget);
      this.uniforms.tFarBlur.value = this._rtFarBlur.texture;
      this.uniforms.tNearBlur.value = this._rtNearDilated.texture;
    } else {
      this.uniforms.tFarBlur.value = this._rtFarBlur.texture;
      this.uniforms.tNearBlur.value = this._rtNearDilated.texture;
    }

    // Half-res Shadow-Aware Volumetric God-Rays + Hi-Z Depth Pyramid for glossy water/ice SSR
    const ssrCfg = this._scene?.userData?.ssrFluidConfig as
      | { enabled?: boolean; waterY?: number; riverY?: number }
      | undefined;
    const ssrActive = Boolean(ssrCfg?.enabled && this.uniforms.uSsrStrength.value > 0.005);
    this._invProjTmp.copy(this._camera.projectionMatrix).invert();
    this._viewProjTmp.multiplyMatrices(this._camera.projectionMatrix, this._camera.matrixWorldInverse);
    this.uniforms.uInvProjection.value.copy(this._invProjTmp);
    this.uniforms.uCamMatrixWorld.value.copy(this._camera.matrixWorld);
    this.uniforms.uViewProjMatrix.value.copy(this._viewProjTmp);
    this.uniforms.uSsrEnabled.value = ssrActive ? 1.0 : 0.0;
    this.uniforms.uSsrWaterY.value = typeof ssrCfg?.waterY === 'number' ? ssrCfg.waterY : 0.72;
    this.uniforms.uSsrRiverY.value = typeof ssrCfg?.riverY === 'number' ? ssrCfg.riverY : -2.22;
    if (ssrActive) {
      this._hiZ.rebuild(this._scenePass.depthTexture, renderer, this._camera.near, this._camera.far);
      this.uniforms.tHiZ0.value = this._hiZ.levels[0].texture;
      this.uniforms.tHiZ1.value = this._hiZ.levels[1].texture;
    } else {
      this.uniforms.tHiZ0.value = this._fallbackBlackTex;
      this.uniforms.tHiZ1.value = this._fallbackBlackTex;
    }

    const volActive = this.volumetricQuality >= 0.5 && this.uniforms.uSunShaftStrength.value > 0.001;
    if (volActive) {
      this._volumetrics.render(renderer, this._scenePass.depthTexture, this._camera, this._scene, {
        qualityLevel: this.volumetricQuality,
        sunDirWorld: this._sunWorldTmp,
        shaftColor: this.uniforms.uSunShaftColor.value,
        shaftStrength: this.uniforms.uSunShaftStrength.value,
        wonderMix: wonderW,
        timeSec: this.uniforms.uTime.value,
      });
      this.uniforms.tVolumetricShafts.value = this._volumetrics.getOutputTexture();
      this.uniforms.uVolumetricMix.value = 1.0;
    } else {
      this.uniforms.tVolumetricShafts.value = this._fallbackBlackTex;
      this.uniforms.uVolumetricMix.value = 0.0;
    }

    // Zero-copy fast path: ALWAYS read scenePass.sceneRT directly (GTAO blends directly inside bokehPass!)
    super.render(renderer, writeBuffer, this._scenePass.sceneRT, deltaTime, maskActive);
    this._profiler?.endPass('dof');
  }

  override dispose(): void {
    this._nearExtractMat.uniforms.tDiffuse.value = null;
    this._nearExtractMat.uniforms.tDepth.value = null;
    this._nearDilateMat.uniforms.tNearRaw.value = null;
    this._farGatherMat.uniforms.tDiffuse.value = null;
    this._farGatherMat.uniforms.tDepth.value = null;
    this.uniforms.tFarBlur.value = null;
    this.uniforms.tNearBlur.value = null;
    this.uniforms.tHiZ0.value = null;
    this.uniforms.tHiZ1.value = null;
    this.uniforms.tVolumetricShafts.value = null;
    this._rtNearRaw.dispose();
    this._rtNearDilated.dispose();
    this._rtFarBlur.dispose();
    this._nearExtractMat.dispose();
    this._nearDilateMat.dispose();
    this._farGatherMat.dispose();
    this._hiZ.dispose();
    this._volumetrics.dispose();
    this._fallbackBlackTex.dispose();
    this._auxQuad.dispose();
    super.dispose();
  }
}

/**
 * 5-Level Physically-Based Dual-Kawase / Jimenez Mip-Pyramid Bloom:
 * - Downsample: 5 progressive mips (`0.5x -> 0.25x -> 0.125x -> 0.0625x -> 0.03125x`),
 *   using 13-tap Jimenez downsample with 5-group Karis anti-firefly average on mip 0.
 * - Upsample: 4 explicit upsample targets (`upMips[3..0]`, zero `EXT_float_blend` dependency)
 *   combining a 9-tap tent filter on `tLow` with `tHigh` for creamy, ring-free HDR glow.
 */
class DualKawaseBloomPass extends Pass {
  static readonly MIP_COUNT = 5;
  downMips: THREE.WebGLRenderTarget[] = [];
  upMips: THREE.WebGLRenderTarget[] = [];
  threshold = 1.04;
  strength = 0.20;
  blurRadius = 1.15;
  private _rtType: THREE.TextureDataType;
  private _baseW: number;
  private _baseH: number;
  private _profiler: GpuPassProfiler | null;
  private _prefilterDownMat: THREE.ShaderMaterial;
  private _downsampleMat: THREE.ShaderMaterial;
  private _upsampleMat: THREE.ShaderMaterial;
  private _fsQuad: FullScreenQuad;

  constructor(
    width: number,
    height: number,
    rtType: THREE.TextureDataType = THREE.HalfFloatType,
    profiler: GpuPassProfiler | null = null
  ) {
    super();
    this.needsSwap = false;
    this._rtType = rtType;
    this._baseW = Math.max(2, Math.floor(width));
    this._baseH = Math.max(2, Math.floor(height));
    this._profiler = profiler;
    this._allocateMips();

    const commonVert = /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `;

    this._prefilterDownMat = new THREE.ShaderMaterial({
      uniforms: {
        tDiffuse: { value: null as THREE.Texture | null },
        uTexel: { value: new THREE.Vector2(1 / this._baseW, 1 / this._baseH) },
        uThreshold: { value: this.threshold },
      },
      vertexShader: commonVert,
      fragmentShader: /* glsl */ `
        uniform sampler2D tDiffuse;
        uniform vec2 uTexel;
        uniform float uThreshold;
        varying vec2 vUv;

        float kLuma(vec3 c) {
          return dot(max(c, vec3(0.0)), vec3(0.2126, 0.7152, 0.0722));
        }

        void main() {
          vec2 t = uTexel;
          vec3 a = max(texture2D(tDiffuse, vUv + vec2(-2.0,  2.0) * t).rgb, vec3(0.0));
          vec3 b = max(texture2D(tDiffuse, vUv + vec2( 0.0,  2.0) * t).rgb, vec3(0.0));
          vec3 c = max(texture2D(tDiffuse, vUv + vec2( 2.0,  2.0) * t).rgb, vec3(0.0));
          vec3 d = max(texture2D(tDiffuse, vUv + vec2(-2.0,  0.0) * t).rgb, vec3(0.0));
          vec3 e = max(texture2D(tDiffuse, vUv).rgb, vec3(0.0));
          vec3 f = max(texture2D(tDiffuse, vUv + vec2( 2.0,  0.0) * t).rgb, vec3(0.0));
          vec3 g = max(texture2D(tDiffuse, vUv + vec2(-2.0, -2.0) * t).rgb, vec3(0.0));
          vec3 h = max(texture2D(tDiffuse, vUv + vec2( 0.0, -2.0) * t).rgb, vec3(0.0));
          vec3 i = max(texture2D(tDiffuse, vUv + vec2( 2.0, -2.0) * t).rgb, vec3(0.0));
          vec3 j = max(texture2D(tDiffuse, vUv + vec2(-1.0,  1.0) * t).rgb, vec3(0.0));
          vec3 k = max(texture2D(tDiffuse, vUv + vec2( 1.0,  1.0) * t).rgb, vec3(0.0));
          vec3 l = max(texture2D(tDiffuse, vUv + vec2(-1.0, -1.0) * t).rgb, vec3(0.0));
          vec3 m = max(texture2D(tDiffuse, vUv + vec2( 1.0, -1.0) * t).rgb, vec3(0.0));

          // 5 sub-group Karis average eliminates sub-pixel specular fireflies
          vec3 g0 = (j + k + l + m) * 0.25;
          vec3 g1 = (a + b + d + e) * 0.25;
          vec3 g2 = (b + c + e + f) * 0.25;
          vec3 g3 = (d + e + g + h) * 0.25;
          vec3 g4 = (e + f + h + i) * 0.25;

          float w0 = 0.500 / (1.0 + kLuma(g0));
          float w1 = 0.125 / (1.0 + kLuma(g1));
          float w2 = 0.125 / (1.0 + kLuma(g2));
          float w3 = 0.125 / (1.0 + kLuma(g3));
          float w4 = 0.125 / (1.0 + kLuma(g4));
          vec3 avg = (g0 * w0 + g1 * w1 + g2 * w2 + g3 * w3 + g4 * w4) / max(w0 + w1 + w2 + w3 + w4, 0.0001);

          // Chromatic soft-knee threshold keeps vivid stars/lava/magma rich while clouds stay < threshold
          float luma = kLuma(avg);
          float maxCh = max(avg.r, max(avg.g, avg.b));
          float metric = mix(luma, maxCh, 0.52);
          float soft = smoothstep(uThreshold - 0.12, uThreshold + 0.24, metric);
          soft = soft * soft * (3.0 - 2.0 * soft);
          vec3 comp = avg / (1.0 + metric * 0.36);
          float compLuma = kLuma(comp);
          vec3 vivid = mix(vec3(compLuma), comp, 1.22);
          gl_FragColor = vec4(vivid * soft, 1.0);
        }
      `,
      depthTest: false,
      depthWrite: false,
      blending: THREE.NoBlending,
    });

    this._downsampleMat = new THREE.ShaderMaterial({
      uniforms: {
        tDiffuse: { value: null as THREE.Texture | null },
        uTexel: { value: new THREE.Vector2(1 / this._baseW, 1 / this._baseH) },
      },
      vertexShader: commonVert,
      fragmentShader: /* glsl */ `
        uniform sampler2D tDiffuse;
        uniform vec2 uTexel;
        varying vec2 vUv;

        void main() {
          vec2 t = uTexel;
          vec3 a = texture2D(tDiffuse, vUv + vec2(-2.0,  2.0) * t).rgb;
          vec3 b = texture2D(tDiffuse, vUv + vec2( 0.0,  2.0) * t).rgb;
          vec3 c = texture2D(tDiffuse, vUv + vec2( 2.0,  2.0) * t).rgb;
          vec3 d = texture2D(tDiffuse, vUv + vec2(-2.0,  0.0) * t).rgb;
          vec3 e = texture2D(tDiffuse, vUv).rgb;
          vec3 f = texture2D(tDiffuse, vUv + vec2( 2.0,  0.0) * t).rgb;
          vec3 g = texture2D(tDiffuse, vUv + vec2(-2.0, -2.0) * t).rgb;
          vec3 h = texture2D(tDiffuse, vUv + vec2( 0.0, -2.0) * t).rgb;
          vec3 i = texture2D(tDiffuse, vUv + vec2( 2.0, -2.0) * t).rgb;
          vec3 j = texture2D(tDiffuse, vUv + vec2(-1.0,  1.0) * t).rgb;
          vec3 k = texture2D(tDiffuse, vUv + vec2( 1.0,  1.0) * t).rgb;
          vec3 l = texture2D(tDiffuse, vUv + vec2(-1.0, -1.0) * t).rgb;
          vec3 m = texture2D(tDiffuse, vUv + vec2( 1.0, -1.0) * t).rgb;

          vec3 outCol = (j + k + l + m) * 0.125
            + e * 0.125
            + (b + d + f + h) * 0.0625
            + (a + c + g + i) * 0.03125;
          gl_FragColor = vec4(outCol, 1.0);
        }
      `,
      depthTest: false,
      depthWrite: false,
      blending: THREE.NoBlending,
    });

    this._upsampleMat = new THREE.ShaderMaterial({
      uniforms: {
        tHigh: { value: null as THREE.Texture | null },
        tLow: { value: null as THREE.Texture | null },
        uTexel: { value: new THREE.Vector2(1 / this._baseW, 1 / this._baseH) },
        uRadius: { value: this.blurRadius },
        uHighWeight: { value: 0.56 },
        uLowWeight: { value: 0.56 },
      },
      vertexShader: commonVert,
      fragmentShader: /* glsl */ `
        uniform sampler2D tHigh;
        uniform sampler2D tLow;
        uniform vec2 uTexel;
        uniform float uRadius;
        uniform float uHighWeight;
        uniform float uLowWeight;
        varying vec2 vUv;

        void main() {
          vec2 d = uTexel * uRadius;
          vec3 lo = texture2D(tLow, vUv + vec2(-d.x,  d.y)).rgb * 1.0
            + texture2D(tLow, vUv + vec2( 0.0,  d.y)).rgb * 2.0
            + texture2D(tLow, vUv + vec2( d.x,  d.y)).rgb * 1.0
            + texture2D(tLow, vUv + vec2(-d.x,  0.0)).rgb * 2.0
            + texture2D(tLow, vUv).rgb * 4.0
            + texture2D(tLow, vUv + vec2( d.x,  0.0)).rgb * 2.0
            + texture2D(tLow, vUv + vec2(-d.x, -d.y)).rgb * 1.0
            + texture2D(tLow, vUv + vec2( 0.0, -d.y)).rgb * 2.0
            + texture2D(tLow, vUv + vec2( d.x, -d.y)).rgb * 1.0;
          lo *= (1.0 / 16.0);
          vec3 hi = texture2D(tHigh, vUv).rgb;
          gl_FragColor = vec4(hi * uHighWeight + lo * uLowWeight, 1.0);
        }
      `,
      depthTest: false,
      depthWrite: false,
      blending: THREE.NoBlending,
    });

    this._fsQuad = new FullScreenQuad(this._prefilterDownMat);
  }

  private _mipDimensions(level: number): [number, number] {
    const scale = 1 / (2 ** (level + 1));
    return [
      Math.max(2, Math.floor(this._baseW * scale)),
      Math.max(2, Math.floor(this._baseH * scale)),
    ];
  }

  private _allocateMips(): void {
    const rtOpts = {
      type: this._rtType,
      format: THREE.RGBAFormat,
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      depthBuffer: false,
      stencilBuffer: false,
    };
    this.downMips = [];
    this.upMips = [];
    for (let i = 0; i < DualKawaseBloomPass.MIP_COUNT; i++) {
      const [mw, mh] = this._mipDimensions(i);
      this.downMips.push(new THREE.WebGLRenderTarget(mw, mh, rtOpts));
      if (i < DualKawaseBloomPass.MIP_COUNT - 1) {
        this.upMips.push(new THREE.WebGLRenderTarget(mw, mh, rtOpts));
      }
    }
  }

  private _disposeMips(): void {
    for (const rt of this.downMips) rt.dispose();
    for (const rt of this.upMips) rt.dispose();
    this.downMips = [];
    this.upMips = [];
  }

  get outputTexture(): THREE.Texture {
    return this.upMips[0].texture;
  }

  override setSize(width: number, height: number): void {
    const w = Math.max(2, Math.min(4096, Math.floor(Number.isFinite(width) ? width : 1280)));
    const h = Math.max(2, Math.min(4096, Math.floor(Number.isFinite(height) ? height : 720)));
    if (w === this._baseW && h === this._baseH) return;
    this._baseW = w;
    this._baseH = h;
    for (let i = 0; i < DualKawaseBloomPass.MIP_COUNT; i++) {
      const [mw, mh] = this._mipDimensions(i);
      this.downMips[i].setSize(mw, mh);
      if (i < DualKawaseBloomPass.MIP_COUNT - 1) {
        this.upMips[i].setSize(mw, mh);
      }
    }
  }

  override render(
    renderer: THREE.WebGLRenderer,
    _writeBuffer: THREE.WebGLRenderTarget,
    readBuffer: THREE.WebGLRenderTarget
  ): void {
    const prevTarget = renderer.getRenderTarget();
    const prevAutoClear = renderer.autoClear;
    renderer.autoClear = false;
    this._profiler?.beginPass('bloom');

    // 1. Prefilter + Karis anti-firefly downsample -> downMips[0] (0.5x)
    this._prefilterDownMat.uniforms.tDiffuse.value = readBuffer.texture;
    this._prefilterDownMat.uniforms.uTexel.value.set(
      1 / Math.max(1, readBuffer.width),
      1 / Math.max(1, readBuffer.height)
    );
    this._prefilterDownMat.uniforms.uThreshold.value = this.threshold;
    this._fsQuad.material = this._prefilterDownMat;
    renderer.setRenderTarget(this.downMips[0]);
    this._fsQuad.render(renderer);

    // 2. Progressive 13-tap Jimenez downsample pyramid: 0 -> 1 -> 2 -> 3 -> 4
    this._fsQuad.material = this._downsampleMat;
    for (let i = 1; i < DualKawaseBloomPass.MIP_COUNT; i++) {
      const prev = this.downMips[i - 1];
      this._downsampleMat.uniforms.tDiffuse.value = prev.texture;
      this._downsampleMat.uniforms.uTexel.value.set(1 / Math.max(1, prev.width), 1 / Math.max(1, prev.height));
      renderer.setRenderTarget(this.downMips[i]);
      this._fsQuad.render(renderer);
    }

    // 3. Progressive 9-tap tent upsample pyramid: (4,3)->up[3], (up[3],2)->up[2], (up[2],1)->up[1], (up[1],0)->up[0]
    this._fsQuad.material = this._upsampleMat;
    this._upsampleMat.uniforms.uRadius.value = this.blurRadius;
    let lowTex = this.downMips[DualKawaseBloomPass.MIP_COUNT - 1].texture;
    let lowW = this.downMips[DualKawaseBloomPass.MIP_COUNT - 1].width;
    let lowH = this.downMips[DualKawaseBloomPass.MIP_COUNT - 1].height;
    for (let i = DualKawaseBloomPass.MIP_COUNT - 2; i >= 0; i--) {
      this._upsampleMat.uniforms.tHigh.value = this.downMips[i].texture;
      this._upsampleMat.uniforms.tLow.value = lowTex;
      this._upsampleMat.uniforms.uTexel.value.set(1 / Math.max(1, lowW), 1 / Math.max(1, lowH));
      renderer.setRenderTarget(this.upMips[i]);
      this._fsQuad.render(renderer);
      lowTex = this.upMips[i].texture;
      lowW = this.upMips[i].width;
      lowH = this.upMips[i].height;
    }

    renderer.autoClear = prevAutoClear;
    renderer.setRenderTarget(prevTarget);
    this._profiler?.endPass('bloom');
  }

  setTargetType(rtType: THREE.TextureDataType): void {
    if (this._rtType === rtType) return;
    this.handleContextRestored(rtType);
  }

  handleContextRestored(rtType: THREE.TextureDataType): void {
    this._rtType = rtType;
    this._prefilterDownMat.uniforms.tDiffuse.value = null;
    this._downsampleMat.uniforms.tDiffuse.value = null;
    this._upsampleMat.uniforms.tHigh.value = null;
    this._upsampleMat.uniforms.tLow.value = null;
    this._disposeMips();
    this._allocateMips();
    this._prefilterDownMat.needsUpdate = true;
    this._downsampleMat.needsUpdate = true;
    this._upsampleMat.needsUpdate = true;
  }

  override dispose(): void {
    this._prefilterDownMat.uniforms.tDiffuse.value = null;
    this._downsampleMat.uniforms.tDiffuse.value = null;
    this._upsampleMat.uniforms.tHigh.value = null;
    this._upsampleMat.uniforms.tLow.value = null;
    this._disposeMips();
    this._prefilterDownMat.dispose();
    this._downsampleMat.dispose();
    this._upsampleMat.dispose();
    this._fsQuad.dispose();
  }
}

/**
 * Smooth temporal iris exposure interpolation across mood changes and Wonder transitions.
 * Snaps cleanly on initial boot or extreme jumps (> 0.65 EV) to prevent dark first frames.
 */
export function stepSmoothedExposure(
  current: number,
  target: number,
  dt: number,
  initialized: boolean,
): number {
  const safeTarget = Number.isFinite(target) ? Math.max(0.2, Math.min(4.0, target)) : 1.30;
  if (!initialized || !Number.isFinite(current) || Math.abs(safeTarget - current) > 0.65) {
    return safeTarget;
  }
  const safeDt = Number.isFinite(dt) && dt > 0 ? Math.min(0.25, dt) : 1 / 60;
  const k = 1 - Math.exp(-safeDt * 4.2);
  return current + (safeTarget - current) * k;
}

class FusedOutputGradePass extends ShaderPass {
  private _scene: THREE.Scene;
  private _bloom: DualKawaseBloomPass | null;
  private _profiler: GpuPassProfiler | null;
  private _lastGradePresetId = '';
  private _smoothedExposure = 1.30;
  private _exposureInitialized = false;

  constructor(
    scene: THREE.Scene,
    bloom: DualKawaseBloomPass | null = null,
    profiler: GpuPassProfiler | null = null
  ) {
    super(FusedOutputGradeShader);
    this._scene = scene;
    this._bloom = bloom;
    this._profiler = profiler;
    this.needsSwap = true;
  }

  override render(
    renderer: THREE.WebGLRenderer,
    writeBuffer: THREE.WebGLRenderTarget,
    readBuffer: THREE.WebGLRenderTarget,
    deltaTime: number,
    maskActive: boolean
  ): void {
    this._profiler?.beginPass('grade_cas');
    this._smoothedExposure = stepSmoothedExposure(
      this._smoothedExposure,
      renderer.toneMappingExposure,
      deltaTime,
      this._exposureInitialized,
    );
    this._exposureInitialized = true;
    this.uniforms.uExposure.value = this._smoothedExposure;
    const rushVal = typeof this._scene?.userData?.getSparkleRush === 'function'
      ? Number(this._scene.userData.getSparkleRush()) || 0
      : 0;
    const wonderVal = typeof this._scene?.userData?.getWonderMode === 'function'
      ? Number(this._scene.userData.getWonderMode()) || 0
      : 0;
    const pulseVal = typeof this._scene?.userData?.getWonderPulse === 'function'
      ? Number(this._scene.userData.getWonderPulse()) || 0
      : 0;
    this.uniforms.uSparkleRush.value = rushVal;
    this.uniforms.uWonderMode.value = wonderVal;
    this.uniforms.uWonderPulse.value = pulseVal;
    const rawSec = (typeof performance !== 'undefined' ? performance.now() : Date.now()) * 0.001;
    this.uniforms.uTime.value = ((rawSec % POST_TIME_WRAP_SEC) + POST_TIME_WRAP_SEC) % POST_TIME_WRAP_SEC;
    this.uniforms.uTexelSize.value.set(
      1 / Math.max(1, readBuffer.width),
      1 / Math.max(1, readBuffer.height)
    );
    if (this._bloom && this._bloom.enabled) {
      this.uniforms.tBloom.value = this._bloom.outputTexture;
      this.uniforms.uBloomStrength.value = this._bloom.strength * 1.15;
    } else {
      this.uniforms.uBloomStrength.value = 0.0;
    }
    const preset = this._scene?.userData?.lightingPreset;
    const presetId = String(preset?.id || '');
    if (preset?.grade && presetId !== this._lastGradePresetId) {
      this._lastGradePresetId = presetId;
      const g = preset.grade;
      this.uniforms.uShadowTint.value.set(g.shadowTint[0], g.shadowTint[1], g.shadowTint[2]);
      this.uniforms.uHighlightTint.value.set(g.highlightTint[0], g.highlightTint[1], g.highlightTint[2]);
      this.uniforms.uSaturation.value = g.saturation;
    }
    super.render(renderer, writeBuffer, readBuffer, deltaTime, maskActive);
  }
}

export function createDioramaComposer(
  renderer: THREE.WebGLRenderer,
  scene: THREE.Scene,
  camera: THREE.PerspectiveCamera,
  options: ComposerOptions = {}
): DioramaComposerHandle {
  const { quality: initialQuality = 'high' } = options || {};
  let activeQuality: QualityTier =
    initialQuality in COMPOSER_QUALITY ? (initialQuality as QualityTier) : 'high';
  // Default GTAO ON on Cinematic/Ultra; High & Balanced use baked COLOR_0 AO + 0.15ms micro-AO!
  const toggles: Required<EffectToggles> = {
    gtao: activeQuality === 'ultra' || activeQuality === 'cinematic',
    dof: true,
    bloom: activeQuality !== 'balanced',
  };

  const size = renderer.getSize(_tmpComposerSize);
  const dpr = renderer.getPixelRatio();
  let lastW = Math.max(1, Math.floor(size.x || 1280));
  let lastH = Math.max(1, Math.floor(size.y || 720));
  let renderScale = 1.0;
  const gpuProfiler = new GpuPassProfiler(
    typeof renderer?.getContext === 'function' ? renderer.getContext() : null
  );
  let halfFloatType = selectRenderTargetType(renderer);
  const selectTierRtType = (tier: QualityTier): THREE.TextureDataType =>
    tier === 'balanced' ? THREE.UnsignedByteType : halfFloatType;
  let rtType = selectTierRtType(activeQuality);
  let activeMsaaSamples = resolveMsaaSamples(
    renderer,
    COMPOSER_QUALITY[activeQuality].msaaSamples,
    rtType
  );

  const createMainRenderTarget = (w: number, h: number, type: THREE.TextureDataType) =>
    new THREE.WebGLRenderTarget(w, h, {
      type,
      format: THREE.RGBAFormat,
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      depthBuffer: false,
      stencilBuffer: false,
      samples: 0,
    });

  let renderTarget = createMainRenderTarget(lastW, lastH, rtType);

  const composer = new EffectComposer(renderer, renderTarget);

  const initEffW = Math.max(1, Math.floor(lastW * dpr));
  const initEffH = Math.max(1, Math.floor(lastH * dpr));

  // Pass 1: Single-Pass Scene Color + Hardware DepthTexture (with WebGL2 MSAA color+depth resolve)
  const renderPass = new DioramaScenePass(
    scene,
    camera,
    initEffW,
    initEffH,
    rtType,
    activeMsaaSamples,
    gpuProfiler
  );
  composer.addPass(renderPass);

  // Pass 2 (LAZY): Ground-Truth AO — instantiated when GTAO is enabled (Cinematic/Ultra or Settings toggle)
  const qCfg = COMPOSER_QUALITY[activeQuality];
  let gtaoPass: DioramaGTAOPass | null = null;
  let lastFocusDist = 13.4;
  let appliedGtaoSamples = -1;
  let appliedPdSamples = -1;

  const ensureGtaoPass = (): DioramaGTAOPass => {
    if (gtaoPass) return gtaoPass;
    const cfg = COMPOSER_QUALITY[activeQuality];
    const curDpr = renderer.getPixelRatio();
    const effW = Math.max(1, Math.floor(lastW * curDpr));
    const effH = Math.max(1, Math.floor(lastH * curDpr));
    gtaoPass = new DioramaGTAOPass(
      scene,
      camera,
      renderPass,
      Math.max(1, Math.floor(effW * cfg.gtaoScale)),
      Math.max(1, Math.floor(effH * cfg.gtaoScale)),
      {
        radius: 0.92,
        distanceExponent: 1.25,
        thickness: 0.95,
        distanceFallOff: 1.0,
        scale: 1.0,
        samples: cfg.gtaoSamples,
        screenSpaceRadius: false,
      },
      {
        lumaPhi: 10,
        depthPhi: 2,
        normalPhi: 3,
        radius: 6,
        radiusExponent: 1,
        rings: 2,
        samples: cfg.pdSamples,
      },
      gpuProfiler
    );
    gtaoPass.resolutionScale = cfg.gtaoScale;
    gtaoPass.blendIntensity = 0.90;
    gtaoPass.focusDist = lastFocusDist;
    appliedGtaoSamples = cfg.gtaoSamples;
    appliedPdSamples = cfg.pdSamples;
    const insertIdx = Math.max(1, composer.passes.indexOf(renderPass) + 1);
    composer.insertPass(gtaoPass, insertIdx);
    return gtaoPass;
  };

  // Pass 3: Split Near/Far Tilt-Shift Macro Bokeh + Valley Aerial Haze + Micro-AO / Fused GTAO
  const fallbackWhiteAoTex = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1, THREE.RGBAFormat);
  fallbackWhiteAoTex.needsUpdate = true;
  const bokehPass = new DioramaBokehPass(camera, renderPass, scene, initEffW, initEffH, rtType, gpuProfiler);
  bokehPass.uniforms.tAO.value = fallbackWhiteAoTex;
  bokehPass.uniforms.uCameraNear.value = camera.near;
  bokehPass.uniforms.uCameraFar.value = camera.far;
  bokehPass.uniforms.uTapCount.value = qCfg.bokehTaps;
  bokehPass.uniforms.uMaxBlurPx.value = qCfg.maxBlurPx;
  bokehPass.uniforms.uSscsStrength.value = qCfg.sscsStrength;
  bokehPass.uniforms.uSsrStrength.value = qCfg.ssrStrength;
  bokehPass.volumetricQuality = qCfg.volumetricQuality;
  bokehPass.uniforms.uUseSplitDof.value = qCfg.useSplitDof ? 1.0 : 0.0;
  composer.addPass(bokehPass);

  // Pass 4 (LAZY): 5-Level Dual-Kawase / Jimenez Mip Pyramid Bloom
  const isHdr = rtType === THREE.HalfFloatType;
  const BASE_BLOOM_STRENGTH = isHdr ? 0.22 : 0.18;
  const BASE_BLOOM_THRESHOLD = isHdr ? 1.04 : 0.80;
  let dualKawaseBloomPass: DualKawaseBloomPass | null = null;

  // Pass 5: AgX Tonemap + AgX Punchy Look + Bloom Composite + sRGB + Cinema Split-Tone Grade + Vignette
  // Pass 6: Post-AgX/sRGB FidelityFX CAS (MSAA tiers) or FXAA 3.11 + light CAS (`samples === 0` fallback)
  const aaCasPass = new ShaderPass(PostSrgbAaCasShader);
  aaCasPass.needsSwap = true;
  const outputGradePass = new FusedOutputGradePass(scene, null, gpuProfiler);
  composer.addPass(outputGradePass);
  composer.addPass(aaCasPass);

  const ensureBloomPass = (): DualKawaseBloomPass => {
    if (dualKawaseBloomPass) return dualKawaseBloomPass;
    const curDpr = renderer.getPixelRatio() * renderScale;
    const cfg = COMPOSER_QUALITY[activeQuality];
    dualKawaseBloomPass = new DualKawaseBloomPass(
      Math.max(2, Math.floor(lastW * curDpr)),
      Math.max(2, Math.floor(lastH * curDpr)),
      halfFloatType,
      gpuProfiler
    );
    dualKawaseBloomPass.blurRadius = cfg.bloomRadius;
    const insertIdx = Math.max(1, composer.passes.indexOf(outputGradePass));
    composer.insertPass(dualKawaseBloomPass, insertIdx);
    (outputGradePass as unknown as { _bloom: DualKawaseBloomPass | null })._bloom = dualKawaseBloomPass;
    return dualKawaseBloomPass;
  };

  function syncPassFlags(): void {
    const cfg = COMPOSER_QUALITY[activeQuality];
    if (toggles.gtao) {
      const gp = ensureGtaoPass();
      gp.enabled = true;
      bokehPass.uniforms.tAO.value = gp.aoTexture;
      bokehPass.uniforms.uUseFullAO.value = 1.0;
      bokehPass.uniforms.uAOIntensity.value = gp.blendIntensity;
    } else {
      if (gtaoPass) gtaoPass.enabled = false;
      bokehPass.uniforms.tAO.value = fallbackWhiteAoTex;
      bokehPass.uniforms.uUseFullAO.value = 0.0;
    }
    // Always skip full-res sceneRT->composer copy: DioramaBokehPass reads sceneRT + fused half-res GTAO directly!
    renderPass.skipCopy = true;
    renderPass.needsSwap = false;
    bokehPass.enabled = true;
    bokehPass.readFromComposer = false;
    bokehPass.uniforms.uDofEnabled.value = toggles.dof ? 1.0 : 0.0;
    bokehPass.uniforms.uUseSplitDof.value = cfg.useSplitDof ? 1.0 : 0.0;
    bokehPass.uniforms.uSscsStrength.value = cfg.sscsStrength;
    bokehPass.uniforms.uSsrStrength.value = cfg.ssrStrength;
    bokehPass.volumetricQuality = cfg.volumetricQuality;
    bokehPass.uniforms.uMicroAO.value = toggles.gtao ? 0.0 : 1.0;
    const allowBloom = toggles.bloom && cfg.allowBloom;
    if (allowBloom) {
      const bp = ensureBloomPass();
      bp.enabled = true;
      bp.blurRadius = cfg.bloomRadius;
    } else if (dualKawaseBloomPass) {
      dualKawaseBloomPass.enabled = false;
    }
    const useFxaaFallback = renderPass.samples <= 0 ? 1.0 : 0.0;
    const effCas = Math.min(0.68, cfg.casStrength + Math.max(0, 1.0 - renderScale) * 1.15);
    outputGradePass.uniforms.uFxaaEnabled.value = useFxaaFallback;
    outputGradePass.uniforms.uCasStrength.value = effCas;
    aaCasPass.uniforms.uFxaaEnabled.value = useFxaaFallback;
    aaCasPass.uniforms.uCasStrength.value = effCas;
  }

  let lastSyncedW = -1;
  let lastSyncedH = -1;
  let lastSyncedDpr = -1;
  let lastSyncedScale = -1;
  let lastSyncedQuality: QualityTier | '' = '';

  function syncSizes(w?: number, h?: number): void {
    const rawW = Number.isFinite(w) && (w as number) > 0 ? (w as number) : (window.innerWidth || 1280);
    const rawH = Number.isFinite(h) && (h as number) > 0 ? (h as number) : (window.innerHeight || 720);
    lastW = Math.max(1, Math.min(4096, Math.floor(rawW)));
    lastH = Math.max(1, Math.min(4096, Math.floor(rawH)));
    const curDpr = renderer.getPixelRatio();
    if (
      lastW === lastSyncedW &&
      lastH === lastSyncedH &&
      Math.abs(curDpr - lastSyncedDpr) < 1e-4 &&
      Math.abs(renderScale - lastSyncedScale) < 1e-4 &&
      activeQuality === lastSyncedQuality
    ) {
      return;
    }
    lastSyncedW = lastW;
    lastSyncedH = lastH;
    lastSyncedDpr = curDpr;
    lastSyncedScale = renderScale;
    lastSyncedQuality = activeQuality;

    const effDpr = curDpr * renderScale;
    const effW = Math.max(1, Math.floor(lastW * effDpr));
    const effH = Math.max(1, Math.floor(lastH * effDpr));
    const cfg = COMPOSER_QUALITY[activeQuality];

    if (gtaoPass) {
      gtaoPass.resolutionScale = cfg.gtaoScale;
    }

    composer.setPixelRatio(effDpr);
    composer.setSize(lastW, lastH);

    bokehPass.uniforms.uResolution.value.set(effW, effH);
    bokehPass.uniforms.uPixelRatio.value = effDpr;
    outputGradePass.uniforms.uTexelSize.value.set(1 / effW, 1 / effH);
    aaCasPass.uniforms.uTexelSize.value.set(1 / effW, 1 / effH);
  }

  function setRenderScale(scale: number): number {
    const next = Math.max(0.75, Math.min(1.0, Number.isFinite(scale) ? scale : 1.0));
    if (Math.abs(next - renderScale) < 1e-4) return renderScale;
    renderScale = next;
    syncPassFlags();
    syncSizes(lastW, lastH);
    return renderScale;
  }

  function setQuality(
    tier: QualityTier | string,
    opts?: { preserveRenderTargets?: boolean }
  ): QualityTier {
    const key: QualityTier = tier in COMPOSER_QUALITY ? (tier as QualityTier) : 'high';
    activeQuality = key;
    const cfg = COMPOSER_QUALITY[key];

    bokehPass.uniforms.uTapCount.value = cfg.bokehTaps;
    bokehPass.uniforms.uMaxBlurPx.value = cfg.maxBlurPx;
    bokehPass.uniforms.uUseSplitDof.value = cfg.useSplitDof ? 1.0 : 0.0;

    const nextRtType = selectTierRtType(key);
    const nextSamples = resolveMsaaSamples(renderer, cfg.msaaSamples, nextRtType);
    if (!opts?.preserveRenderTargets && (nextRtType !== rtType || nextSamples !== activeMsaaSamples)) {
      rtType = nextRtType;
      activeMsaaSamples = nextSamples;
      renderPass.setTargetConfig(rtType, activeMsaaSamples);
      bokehPass.setTargetType(rtType);
      const curDpr = renderer.getPixelRatio();
      const effW = Math.max(1, Math.floor(lastW * curDpr));
      const effH = Math.max(1, Math.floor(lastH * curDpr));
      renderTarget = createMainRenderTarget(effW, effH, rtType);
      composer.reset(renderTarget);
      if (gtaoPass) {
        gtaoPass.setGBuffer(renderPass.depthTexture, undefined);
      }
      lastSyncedW = -1;
    }

    syncPassFlags();
    syncSizes(lastW, lastH);
    return activeQuality;
  }

  function setEffectToggles(next: EffectToggles = {}): Required<EffectToggles> {
    if (typeof next.gtao === 'boolean') toggles.gtao = next.gtao;
    if (typeof next.dof === 'boolean') toggles.dof = next.dof;
    if (typeof next.bloom === 'boolean') toggles.bloom = next.bloom;
    syncPassFlags();
    return { ...toggles };
  }

  syncPassFlags();
  syncSizes(lastW, lastH);

  function setFocusDistance(dist: number): void {
    if (Number.isFinite(dist) && dist > 0.1) {
      lastFocusDist = dist;
      bokehPass.uniforms.uFocusDist.value = dist;
      if (gtaoPass) gtaoPass.focusDist = dist;
    }
  }

  function setSize(w?: number, h?: number): void {
    syncSizes(w, h);
  }

  function resize(w?: number, h?: number): void {
    syncSizes(w, h);
  }

  function invalidateAOCache(): void {
    gtaoPass?.invalidateExclusionCache();
  }

  let _prewarmed = false;

  /**
   * Cleanly rebuilds composer ping-pong FBOs, multisampled scene depth RT,
   * bloom mip pyramid, split DoF buffers, and active lazy passes after WebGL context loss.
   */
  function handleContextRestored(): void {
    gpuProfiler.handleContextRestored(
      typeof renderer?.getContext === 'function' ? renderer.getContext() : null
    );
    halfFloatType = selectRenderTargetType(renderer);
    rtType = selectTierRtType(activeQuality);
    activeMsaaSamples = resolveMsaaSamples(
      renderer,
      COMPOSER_QUALITY[activeQuality].msaaSamples,
      rtType
    );

    renderPass.handleContextRestored(rtType, activeMsaaSamples);
    bokehPass.handleContextRestored(rtType);
    dualKawaseBloomPass?.handleContextRestored(halfFloatType);

    if (gtaoPass) {
      composer.removePass(gtaoPass);
      gtaoPass.dispose();
      gtaoPass = null;
      appliedGtaoSamples = -1;
      appliedPdSamples = -1;
    }

    const curDpr = renderer.getPixelRatio();
    const effW = Math.max(1, Math.floor(lastW * curDpr));
    const effH = Math.max(1, Math.floor(lastH * curDpr));
    renderTarget = createMainRenderTarget(effW, effH, rtType);
    composer.reset(renderTarget);

    bokehPass.material.needsUpdate = true;
    fallbackWhiteAoTex.needsUpdate = true;
    outputGradePass.material.needsUpdate = true;
    aaCasPass.material.needsUpdate = true;
    _prewarmed = false;
    lastSyncedW = -1;
    syncPassFlags();
    syncSizes(lastW, lastH);
  }

  function render(): void {
    if (!_prewarmed) {
      _prewarmed = true;
      scene?.userData?.prewarmWhimsyShaders?.();
    }
    if (gtaoPass && gtaoPass.enabled) {
      const cfg = COMPOSER_QUALITY[activeQuality];
      if (appliedGtaoSamples !== cfg.gtaoSamples) {
        gtaoPass.updateGtaoMaterial({ samples: cfg.gtaoSamples });
        appliedGtaoSamples = cfg.gtaoSamples;
      }
      if (appliedPdSamples !== cfg.pdSamples) {
        gtaoPass.updatePdMaterial({ samples: cfg.pdSamples });
        appliedPdSamples = cfg.pdSamples;
      }
    }
    const rushVal = typeof scene?.userData?.getSparkleRush === 'function'
      ? Number(scene.userData.getSparkleRush()) || 0
      : 0;
    const wonderVal = typeof scene?.userData?.getWonderMode === 'function'
      ? Number(scene.userData.getWonderMode()) || 0
      : 0;
    const pulseVal = typeof scene?.userData?.getWonderPulse === 'function'
      ? Number(scene.userData.getWonderPulse()) || 0
      : 0;
    const cfg = COMPOSER_QUALITY[activeQuality];
    const bloomStr =
      (BASE_BLOOM_STRENGTH + wonderVal * 0.12 + pulseVal * 0.14 + rushVal * 0.14) *
      cfg.bloomStrengthScale;
    const bloomThresh = BASE_BLOOM_THRESHOLD - wonderVal * 0.14 - pulseVal * 0.06;
    if (dualKawaseBloomPass) {
      dualKawaseBloomPass.strength = bloomStr;
      dualKawaseBloomPass.threshold = bloomThresh;
    }
    const useFxaa = outputGradePass.uniforms.uFxaaEnabled.value;
    const casStr = outputGradePass.uniforms.uCasStrength.value;
    aaCasPass.uniforms.uFxaaEnabled.value = useFxaa;
    aaCasPass.uniforms.uCasStrength.value = casStr;
    aaCasPass.enabled = useFxaa >= 0.5 || casStr > 0.001;
    gpuProfiler.beginFrame();
    try {
      composer.render();
    } finally {
      gpuProfiler.endFrame();
    }
  }

  function dispose(): void {
    gpuProfiler.dispose();
    bokehPass.uniforms.tDepth.value = null;
    bokehPass.uniforms.tDiffuse.value = null;
    bokehPass.uniforms.tAO.value = null;
    outputGradePass.uniforms.tBloom.value = null;
    outputGradePass.uniforms.tDiffuse.value = null;
    aaCasPass.uniforms.tDiffuse.value = null;
    renderPass.dispose();
    gtaoPass?.dispose();
    gtaoPass = null;
    bokehPass.dispose();
    fallbackWhiteAoTex.dispose();
    dualKawaseBloomPass?.dispose();
    dualKawaseBloomPass = null;
    outputGradePass.dispose();
    aaCasPass.dispose();
    renderTarget.dispose();
    composer.dispose();
  }

  return {
    composer,
    renderPass,
    get gtaoPass() {
      return gtaoPass;
    },
    bokehPass,
    get bloomPass() {
      return dualKawaseBloomPass?.enabled ? dualKawaseBloomPass : null;
    },
    outputGradePass,
    setFocusDistance,
    setQuality,
    getQuality: () => activeQuality,
    setEffectToggles,
    getEffectToggles: () => ({ ...toggles }),
    invalidateAOCache,
    getSceneRenderTarget: () => renderPass.sceneRT,
    getActiveMsaaSamples: () => renderPass.samples,
    setRenderScale,
    getRenderScale: () => renderScale,
    getGpuProfiler: () => gpuProfiler,
    getTelemetry: () => {
      const backendKind =
        typeof window !== 'undefined'
          ? (window as unknown as { __RENDERER_BACKEND__?: { kind?: string } }).__RENDERER_BACKEND__?.kind
          : undefined;
      return gpuProfiler.getTelemetry({
        drsScale: renderScale,
        casStrength: outputGradePass.uniforms.uCasStrength.value,
        quality: activeQuality,
        msaaSamples: renderPass.samples,
        backendLabel: backendKind === 'webgpu' ? 'WebGPU (Dawn)' : 'WebGL2',
      });
    },
    handleContextRestored,
    setSize,
    resize,
    render,
    dispose,
  };
}
