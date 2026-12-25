/**
 * Shadow-Aware Half-Res Volumetric God-Ray Pass + Depth-Aware Bilateral Upsample.
 *
 * Samples the primary directional sun shadow map along IGN-jittered view rays
 * with Henyey-Greenstein scattering phase and vertical height-density falloff,
 * carving soft cathedral shafts behind arches, canopies, piers, and cliffs with
 * zero harsh horizontal seams.
 */
import * as THREE from 'three';
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js';

export interface VolumetricRenderConfig {
  qualityLevel: number; // 0 = off, 1 = 8 steps, 2 = 12 steps, 3 = 16 steps
  sunDirWorld: THREE.Vector3;
  shaftColor: THREE.Color;
  shaftStrength: number;
  wonderMix: number;
  timeSec: number;
}

const COMMON_VERT = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const RAYMARCH_FRAG = /* glsl */ `
  uniform sampler2D tDepth;
  uniform sampler2D tSunShadowMap;
  uniform float uHasShadowMap;
  uniform mat4 uSunShadowMatrix;
  uniform mat4 uInvProjection;
  uniform mat4 uCamMatrixWorld;
  uniform float uCameraNear;
  uniform float uCameraFar;
  uniform vec3 uSunDirWorld;
  uniform vec3 uSunShaftColor;
  uniform float uSunShaftStrength;
  uniform float uWonderMix;
  uniform float uTime;
  uniform float uQualityLevel;

  varying vec2 vUv;

  const float PI = 3.14159265;

  float ignJitter(vec2 p) {
    return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715))));
  }

  float unpackShadowDepth(vec4 v) {
    const vec4 bitSh = vec4(1.0 / (256.0 * 256.0 * 256.0), 1.0 / (256.0 * 256.0), 1.0 / 256.0, 1.0);
    return dot(v, bitSh);
  }

  float sampleSunVis(vec3 worldPos) {
    if (uHasShadowMap < 0.5) return 0.72;
    vec4 sc = uSunShadowMatrix * vec4(worldPos, 1.0);
    sc.xyz /= max(sc.w, 1e-5);
    bool inBounds = sc.x >= 0.0 && sc.x <= 1.0 && sc.y >= 0.0 && sc.y <= 1.0 && sc.z >= 0.0 && sc.z <= 1.0;
    if (!inBounds) return 0.62;
    vec4 smTex = texture2D(tSunShadowMap, sc.xy);
    float smDepth = smTex.r;
    // Handle both depth-texture red-channel & RGBA-packed shadow maps in one fetch
    float packed = unpackShadowDepth(smTex);
    float d = smDepth > 0.001 && smDepth < 0.9999 ? min(smDepth, max(packed, smDepth * 0.98)) : packed;
    return (sc.z - 0.0035) <= d ? 1.0 : 0.14;
  }

  void main() {
    float dayGate = uSunShaftStrength * (1.0 - smoothstep(0.0, 0.85, uWonderMix));
    if (uQualityLevel < 0.5 || dayGate <= 0.001 || vUv.y < 0.16) {
      gl_FragColor = vec4(0.0, 0.0, 0.0, 1.0);
      return;
    }

    float rawD = texture2D(tDepth, vUv).r;
    vec4 ndcFar = vec4(vUv * 2.0 - 1.0, rawD * 2.0 - 1.0, 1.0);
    vec4 viewHit = uInvProjection * ndcFar;
    viewHit.xyz /= max(viewHit.w, 1e-5);
    float pixelDist = rawD >= 0.9999 ? 28.0 : min(length(viewHit.xyz), 28.0);
    vec3 rayDirView = normalize(viewHit.xyz);
    vec3 camOrigin = (uCamMatrixWorld * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
    vec3 rayDirWorld = normalize(mat3(uCamMatrixWorld) * rayDirView);

    float cosTheta = dot(rayDirWorld, -normalize(uSunDirWorld));
    float g = 0.58;
    float denom = max(0.08, 1.0 + g * g - 2.0 * g * cosTheta);
    float hgPhase = clamp((1.0 - g * g) / (4.0 * PI * denom * sqrt(denom)), 0.06, 0.95);

    int steps = uQualityLevel >= 2.5 ? 14 : (uQualityLevel >= 1.5 ? 10 : 6);
    float startT = min(2.2, pixelDist * 0.25);
    float spanT = max(0.5, pixelDist - startT);
    float dt = spanT / float(steps);
    float jitter = ignJitter(gl_FragCoord.xy + vec2(fract(uTime * 0.1) * 19.0));

    float accum = 0.0;
    for (int i = 0; i < 16; i++) {
      if (i >= steps) break;
      float t = startT + (float(i) + jitter) * dt;
      vec3 pW = camOrigin + rayDirWorld * t;
      float heightDens = exp(-max(pW.y - 0.55, 0.0) * 0.19);
      float mote = 0.80 + 0.20 * sin(pW.x * 0.95 + uTime * 0.42 + pW.y * 0.65);
      float vis = sampleSunVis(pW);
      accum += vis * heightDens * mote;
    }

    float normAccum = (accum / float(steps)) * hgPhase;
    // Smooth screen-space sun-side falloff keeps shafts soft and painterly
    float upperBias = smoothstep(0.16, 0.72, vUv.y);
    float leftBias = 0.38 + 0.62 * (1.0 - smoothstep(0.02, 0.95, vUv.x));
    float strength = clamp(normAccum * upperBias * leftBias * dayGate * 1.45, 0.0, 0.26);
    gl_FragColor = vec4(uSunShaftColor * strength, 1.0);
  }
`;

const BILATERAL_FRAG = /* glsl */ `
  uniform sampler2D tShafts;
  uniform sampler2D tDepth;
  uniform vec2 uTexel;
  uniform float uCameraNear;
  uniform float uCameraFar;

  varying vec2 vUv;

  float linZ(float d) {
    float z = d * 2.0 - 1.0;
    return (2.0 * uCameraNear * uCameraFar) / max(0.0001, (uCameraFar + uCameraNear - z * (uCameraFar - uCameraNear)));
  }

  void main() {
    float cZ = linZ(texture2D(tDepth, vUv).r);
    vec3 sum = texture2D(tShafts, vUv).rgb * 0.32;
    float wSum = 0.32;

    vec2 offs[4];
    offs[0] = vec2( 1.5,  0.5) * uTexel;
    offs[1] = vec2(-1.5, -0.5) * uTexel;
    offs[2] = vec2( 0.5, -1.5) * uTexel;
    offs[3] = vec2(-0.5,  1.5) * uTexel;
    for (int i = 0; i < 4; i++) {
      vec2 suv = clamp(vUv + offs[i], vec2(0.001), vec2(0.999));
      float sZ = linZ(texture2D(tDepth, suv).r);
      float w = exp(-abs(sZ - cZ) * 0.45) * 0.17;
      sum += texture2D(tShafts, suv).rgb * w;
      wSum += w;
    }
    gl_FragColor = vec4(sum / max(wSum, 0.0001), 1.0);
  }
`;

export class VolumetricShaftPass {
  rtRaw: THREE.WebGLRenderTarget;
  rtBlur: THREE.WebGLRenderTarget;
  private _rtType: THREE.TextureDataType;
  private _w: number;
  private _h: number;
  private _fallbackShadowTex: THREE.DataTexture;
  private _raymarchMat: THREE.ShaderMaterial;
  private _bilateralMat: THREE.ShaderMaterial;
  private _fsQuad: FullScreenQuad;
  private _invProjTmp = new THREE.Matrix4();

  constructor(
    width: number,
    height: number,
    rtType: THREE.TextureDataType = THREE.HalfFloatType,
  ) {
    this._rtType = rtType;
    this._w = Math.max(2, Math.floor(width * 0.5));
    this._h = Math.max(2, Math.floor(height * 0.5));
    const opts = {
      type: this._rtType,
      format: THREE.RGBAFormat,
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      depthBuffer: false,
      stencilBuffer: false,
    };
    this.rtRaw = new THREE.WebGLRenderTarget(this._w, this._h, opts);
    this.rtBlur = new THREE.WebGLRenderTarget(this._w, this._h, opts);

    this._fallbackShadowTex = new THREE.DataTexture(
      new Uint8Array([255, 255, 255, 255]),
      1,
      1,
      THREE.RGBAFormat,
    );
    this._fallbackShadowTex.needsUpdate = true;

    this._raymarchMat = new THREE.ShaderMaterial({
      vertexShader: COMMON_VERT,
      fragmentShader: RAYMARCH_FRAG,
      uniforms: {
        tDepth: { value: null as THREE.Texture | null },
        tSunShadowMap: { value: this._fallbackShadowTex },
        uHasShadowMap: { value: 0.0 },
        uSunShadowMatrix: { value: new THREE.Matrix4() },
        uInvProjection: { value: new THREE.Matrix4() },
        uCamMatrixWorld: { value: new THREE.Matrix4() },
        uCameraNear: { value: 0.2 },
        uCameraFar: { value: 90.0 },
        uSunDirWorld: { value: new THREE.Vector3(-11, 13, 8.5).normalize() },
        uSunShaftColor: { value: new THREE.Color('#FFF0C6') },
        uSunShaftStrength: { value: 0.14 },
        uWonderMix: { value: 0.0 },
        uTime: { value: 0.0 },
        uQualityLevel: { value: 1.0 },
      },
      depthTest: false,
      depthWrite: false,
      blending: THREE.NoBlending,
    });

    this._bilateralMat = new THREE.ShaderMaterial({
      vertexShader: COMMON_VERT,
      fragmentShader: BILATERAL_FRAG,
      uniforms: {
        tShafts: { value: this.rtRaw.texture },
        tDepth: { value: null as THREE.Texture | null },
        uTexel: { value: new THREE.Vector2(1 / this._w, 1 / this._h) },
        uCameraNear: { value: 0.2 },
        uCameraFar: { value: 90.0 },
      },
      depthTest: false,
      depthWrite: false,
      blending: THREE.NoBlending,
    });

    this._fsQuad = new FullScreenQuad(this._raymarchMat);
  }

  getOutputTexture(): THREE.Texture {
    return this.rtBlur.texture;
  }

  setSize(fullWidth: number, fullHeight: number): void {
    const hw = Math.max(2, Math.floor(fullWidth * 0.5));
    const hh = Math.max(2, Math.floor(fullHeight * 0.5));
    if (hw === this._w && hh === this._h) return;
    this._w = hw;
    this._h = hh;
    this.rtRaw.setSize(hw, hh);
    this.rtBlur.setSize(hw, hh);
    this._bilateralMat.uniforms.uTexel.value.set(1 / hw, 1 / hh);
  }

  render(
    renderer: THREE.WebGLRenderer,
    depthTexture: THREE.Texture,
    camera: THREE.PerspectiveCamera,
    scene: THREE.Scene,
    cfg: VolumetricRenderConfig,
  ): void {
    if (cfg.qualityLevel < 0.5 || cfg.shaftStrength <= 0.001) return;
    const prevTarget = renderer.getRenderTarget();
    const prevAutoClear = renderer.autoClear;
    renderer.autoClear = false;

    const cascades = scene?.userData?.shadowCascadeLights as THREE.DirectionalLight[] | undefined;
    const primarySun = cascades?.[0] ?? null;
    const hasSm = Boolean(primarySun?.shadow?.map?.texture && primarySun?.shadow?.matrix);
    this._raymarchMat.uniforms.tDepth.value = depthTexture;
    this._raymarchMat.uniforms.tSunShadowMap.value = hasSm
      ? primarySun!.shadow.map!.texture
      : this._fallbackShadowTex;
    this._raymarchMat.uniforms.uHasShadowMap.value = hasSm ? 1.0 : 0.0;
    if (hasSm) {
      this._raymarchMat.uniforms.uSunShadowMatrix.value.copy(primarySun!.shadow.matrix);
    }

    this._invProjTmp.copy(camera.projectionMatrix).invert();
    this._raymarchMat.uniforms.uInvProjection.value.copy(this._invProjTmp);
    this._raymarchMat.uniforms.uCamMatrixWorld.value.copy(camera.matrixWorld);
    this._raymarchMat.uniforms.uCameraNear.value = camera.near;
    this._raymarchMat.uniforms.uCameraFar.value = camera.far;
    this._raymarchMat.uniforms.uSunDirWorld.value.copy(cfg.sunDirWorld);
    this._raymarchMat.uniforms.uSunShaftColor.value.copy(cfg.shaftColor);
    this._raymarchMat.uniforms.uSunShaftStrength.value = cfg.shaftStrength;
    this._raymarchMat.uniforms.uWonderMix.value = cfg.wonderMix;
    this._raymarchMat.uniforms.uTime.value = cfg.timeSec;
    this._raymarchMat.uniforms.uQualityLevel.value = cfg.qualityLevel;

    this._fsQuad.material = this._raymarchMat;
    renderer.setRenderTarget(this.rtRaw);
    this._fsQuad.render(renderer);

    this._bilateralMat.uniforms.tShafts.value = this.rtRaw.texture;
    this._bilateralMat.uniforms.tDepth.value = depthTexture;
    this._bilateralMat.uniforms.uCameraNear.value = camera.near;
    this._bilateralMat.uniforms.uCameraFar.value = camera.far;
    this._fsQuad.material = this._bilateralMat;
    renderer.setRenderTarget(this.rtBlur);
    this._fsQuad.render(renderer);

    renderer.autoClear = prevAutoClear;
    renderer.setRenderTarget(prevTarget);
  }

  handleContextRestored(rtType: THREE.TextureDataType): void {
    this._rtType = rtType;
    this._raymarchMat.uniforms.tDepth.value = null;
    this._raymarchMat.uniforms.tSunShadowMap.value = this._fallbackShadowTex;
    this._bilateralMat.uniforms.tShafts.value = null;
    this._bilateralMat.uniforms.tDepth.value = null;
    this.rtRaw.dispose();
    this.rtBlur.dispose();
    const opts = {
      type: this._rtType,
      format: THREE.RGBAFormat,
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      depthBuffer: false,
      stencilBuffer: false,
    };
    this.rtRaw = new THREE.WebGLRenderTarget(this._w, this._h, opts);
    this.rtBlur = new THREE.WebGLRenderTarget(this._w, this._h, opts);
    this._fallbackShadowTex.needsUpdate = true;
    this._raymarchMat.needsUpdate = true;
    this._bilateralMat.needsUpdate = true;
  }

  dispose(): void {
    this._raymarchMat.uniforms.tDepth.value = null;
    this._raymarchMat.uniforms.tSunShadowMap.value = null;
    this._bilateralMat.uniforms.tShafts.value = null;
    this._bilateralMat.uniforms.tDepth.value = null;
    this.rtRaw.dispose();
    this.rtBlur.dispose();
    this._fallbackShadowTex.dispose();
    this._raymarchMat.dispose();
    this._bilateralMat.dispose();
    this._fsQuad.dispose();
  }
}
