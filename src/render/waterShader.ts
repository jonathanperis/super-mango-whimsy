import * as THREE from 'three';
import { assetUrl } from '../core/assetBase';
import { MAX_FLUID_GAPS } from '../level/coordinates';
import type { FluidKind } from '../themes/registry';
import { sharedInteractionField } from './interactionField';

export interface FluidVisualConfig {
  kind?: FluidKind;
  shallow?: string;
  deep?: string;
  foam?: string;
  bankPrimary?: string;
  bankSecondary?: string;
  bankShore?: string;
  haze?: string;
  emissiveStrength?: number;
}

const FLUID_MODE_FLOAT: Record<FluidKind, number> = {
  water: 0.0,
  lava: 1.0,
  cloud_sea: 2.0,
  ice_chasm: 3.0,
  starlight_nebula: 4.0,
};

/**
 * Animated 3D Alpine diorama crystal water block & canyon river:
 * - Shared Nano Banana `waterfall_cascade.webp` dual-speed vertical parallax cascade sheet
 *   with instant bright-aqua fallback texture so Frame 0 never renders black
 * - Beer-Lambert optical depth absorption (translucent jewel-turquoise -> deep emerald-teal)
 * - Subtle lateral ripple refraction, wet cliff-edge depth & crisp spillover foam ribbons
 * - Ethereal Act 1 sunlit mist rainbow prism arc (fades smoothly to 0 in Whimsy Mode)
 * - Iridescent magenta-cyan-violet silk aurora currents in Whimsy Mode (Act 3)
 * - Unified cascade water DNA blended subtly across the canyon valley river
 * - `depthWrite: true` so the bokeh/aerial-haze pass treats water as foreground!
 */

let _cascadeFallbackTex: THREE.DataTexture | null = null;
let _cascadeLoadedTex: THREE.Texture | null = null;
let _cascadeLoadStarted = false;
const _cascadeMaterials = new Set<THREE.ShaderMaterial>();

function getOrCreateCascadeFallback(): THREE.DataTexture {
  if (_cascadeFallbackTex) return _cascadeFallbackTex;
  // Bright luminous jewel-aqua sRGB fallback (#2EC4CF) so Frame-0 water is never black
  const pixel = new Uint8Array([46, 196, 207, 255]);
  const tex = new THREE.DataTexture(pixel, 1, 1, THREE.RGBAFormat, THREE.UnsignedByteType);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.generateMipmaps = false;
  tex.needsUpdate = true;
  _cascadeFallbackTex = tex;
  return tex;
}

function releaseCascadeTextureUser(mat: THREE.ShaderMaterial): void {
  if (!_cascadeMaterials.delete(mat)) return;
  if (_cascadeMaterials.size === 0) {
    if (_cascadeLoadedTex) {
      _cascadeLoadedTex.dispose();
      _cascadeLoadedTex = null;
    }
    if (_cascadeFallbackTex) {
      _cascadeFallbackTex.dispose();
      _cascadeFallbackTex = null;
    }
    _cascadeLoadStarted = false;
  }
}

function acquireCascadeTexture(mat: THREE.ShaderMaterial): {
  texture: THREE.Texture;
  loaded: boolean;
} {
  const fallback = getOrCreateCascadeFallback();
  _cascadeMaterials.add(mat);
  mat.addEventListener('dispose', () => {
    releaseCascadeTextureUser(mat);
  });

  if (_cascadeLoadedTex) {
    return { texture: _cascadeLoadedTex, loaded: true };
  }

  if (
    !_cascadeLoadStarted &&
    typeof window !== 'undefined' &&
    typeof Image !== 'undefined'
  ) {
    _cascadeLoadStarted = true;
    try {
      const loader = new THREE.TextureLoader();
      loader.load(
        assetUrl('textures/waterfall_cascade.webp'),
        (tex) => {
          if (_cascadeMaterials.size === 0) {
            tex.dispose();
            _cascadeLoadStarted = false;
            return;
          }
          tex.wrapS = THREE.RepeatWrapping;
          tex.wrapT = THREE.RepeatWrapping;
          tex.anisotropy = 4;
          tex.colorSpace = THREE.SRGBColorSpace;
          tex.minFilter = THREE.LinearMipmapLinearFilter;
          tex.magFilter = THREE.LinearFilter;
          tex.generateMipmaps = true;
          tex.needsUpdate = true;
          _cascadeLoadedTex = tex;
          for (const activeMat of _cascadeMaterials) {
            if (activeMat.uniforms?.uCascadeTex) {
              activeMat.uniforms.uCascadeTex.value = tex;
            }
            if (activeMat.uniforms?.uHasCascadeTex) {
              activeMat.uniforms.uHasCascadeTex.value = 1.0;
            }
          }
        },
        undefined,
        () => {
          _cascadeLoadStarted = false;
          // Keep bright-aqua fallback silently if texture cannot be fetched
        }
      );
    } catch {
      _cascadeLoadStarted = false;
      // Keep bright-aqua fallback in non-browser/test environments
    }
  }

  return { texture: fallback, loaded: false };
}

const WATER_VERTEX_SHADER = /* glsl */ `
  uniform float uTime;
  uniform float uHeight;
  uniform sampler2D uInteractionFieldTex;
  uniform vec4 uInteractionOrigin;

  varying vec3 vWorldPos;
  varying vec3 vLocalPos;
  varying vec3 vNormalWorld;
  varying float vWaveHeight;

  float sampleWave(vec2 xz, float t) {
    float w1 = sin(xz.x * 5.2 + t * 2.6 + xz.y * 2.3) * 0.024;
    float w2 = cos(xz.x * 8.4 - t * 3.1 + xz.y * 4.2) * 0.013;
    float w3 = sin((xz.x - xz.y) * 11.2 + t * 4.0) * 0.007;
    return w1 + w2 + w3;
  }

  void main() {
    float t = mod(uTime, 3600.0);
    vec3 pos = position;
    vec4 baseWorld = modelMatrix * vec4(pos, 1.0);

    float normY = clamp(pos.y / max(uHeight, 0.001) + 0.5, 0.0, 1.0);
    float topMask = smoothstep(0.55, 1.0, normY);
    float crestDisp = sampleWave(baseWorld.xz, t);
    vec2 iwUv = (baseWorld.xz - uInteractionOrigin.xy) * uInteractionOrigin.zw;
    if (topMask > 0.01 && iwUv.x > 0.02 && iwUv.x < 0.98 && iwUv.y > 0.02 && iwUv.y < 0.98) {
      vec4 iField = texture2D(uInteractionFieldTex, iwUv);
      crestDisp += iField.a * 0.055 * sin(t * 10.0 + baseWorld.x * 7.5 + baseWorld.z * 6.5) - iField.b * 0.022;
    }
    pos.y += crestDisp * topMask;

    vec3 n = normal;
    float lipFlat = smoothstep(0.55, 0.95, normal.y);
    if (lipFlat > 0.01) {
      float eps = 0.04;
      float hL = sampleWave(baseWorld.xz - vec2(eps, 0.0), t);
      float hR = sampleWave(baseWorld.xz + vec2(eps, 0.0), t);
      float hD = sampleWave(baseWorld.xz - vec2(0.0, eps), t);
      float hU = sampleWave(baseWorld.xz + vec2(0.0, eps), t);
      vec3 waveGrad = vec3((hL - hR) / (2.0 * eps), 0.0, (hD - hU) / (2.0 * eps));
      n = normalize(n + waveGrad * lipFlat);
    }

    vec4 worldPos = modelMatrix * vec4(pos, 1.0);
    vWorldPos = worldPos.xyz;
    vLocalPos = pos;
    mat3 wNormM = mat3(
      cross(modelMatrix[1].xyz, modelMatrix[2].xyz),
      cross(modelMatrix[2].xyz, modelMatrix[0].xyz),
      cross(modelMatrix[0].xyz, modelMatrix[1].xyz)
    );
    vNormalWorld = normalize(wNormM * n);
    vWaveHeight = crestDisp;

    gl_Position = projectionMatrix * viewMatrix * worldPos;
  }
`;

const WATER_FRAGMENT_SHADER = /* glsl */ `
  uniform float uTime;
  uniform float uWidth;
  uniform float uHeight;
  uniform float uDepth;
  uniform vec3 uShallowColor;
  uniform vec3 uDeepColor;
  uniform vec3 uFoamColor;
  uniform vec3 uSkyColor;
  uniform vec3 uSunDir;
  uniform vec3 uSunTint;
  uniform float uWonderMix;
  uniform float uRainbowStrength;
  uniform float uFluidMode;
  uniform float uEmissiveStrength;
  uniform sampler2D uCascadeTex;
  uniform float uHasCascadeTex;
  uniform sampler2D uInteractionFieldTex;
  uniform vec4 uInteractionOrigin;

  varying vec3 vWorldPos;
  varying vec3 vLocalPos;
  varying vec3 vNormalWorld;
  varying float vWaveHeight;

  void main() {
    float t = mod(uTime, 3600.0);
    vec3 N = normalize(vNormalWorld);
    vec3 V = normalize(cameraPosition - vWorldPos);
    vec3 L = normalize(uSunDir);

    float isTopFace = smoothstep(0.25, 0.85, N.y);
    float isFrontFace = smoothstep(0.20, 0.85, N.z);
    float isSideFace = smoothstep(0.45, 0.85, abs(N.x));
    float lipArch = smoothstep(0.18, 0.72, N.y) * smoothstep(0.18, 0.72, N.z);
    float distTop = max(uHeight * 0.5 - vLocalPos.y, 0.0);
    float halfW = max(uWidth * 0.5, 0.05);
    float halfD = max(uDepth * 0.5, 0.05);
    float distEdgeX = halfW - abs(vLocalPos.x);
    float distFrontZ = halfD - vLocalPos.z;
    float wonder = clamp(uWonderMix, 0.0, 1.0);

    // 0. Viscous Molten Lava mode (uFluidMode == 1.0): dark cooled plates, glowing orange-gold magma veins & blisters
    if (uFluidMode > 0.5 && uFluidMode < 1.5) {
      float flowSpeed = isFrontFace * 1.15 + isTopFace * 0.42;
      vec2 lvUv = vec2(vWorldPos.x * 1.65 + sin(vWorldPos.y * 2.2 - t * 0.85) * 0.24, (isFrontFace > 0.5 ? vWorldPos.y * 1.45 + t * flowSpeed : vWorldPos.z * 1.55 - t * 0.45));
      float w1 = sin(lvUv.x * 2.4 + cos(lvUv.y * 2.1 - t * 0.72) * 1.35);
      float w2 = cos(lvUv.x * 3.8 - sin(lvUv.y * 2.9 + t * 0.94) * 1.15);
      float w3 = sin((lvUv.x + lvUv.y) * 5.2 + t * 1.40);
      float cellRaw = clamp((w1 * 0.45 + w2 * 0.35 + w3 * 0.20) * 0.5 + 0.5, 0.0, 1.0);
      // Cooled charcoal plates separated by glowing incandescent molten ribbons
      float crustPlate = smoothstep(0.56, 0.84, cellRaw);
      float hotCrack = 1.0 - smoothstep(0.10, 0.46, cellRaw);
      float blister = smoothstep(0.84, 0.98, sin(vWorldPos.x * 6.8 + t * 2.8) * cos((isFrontFace > 0.5 ? vWorldPos.y : vWorldPos.z) * 6.2 - t * 2.1) * 0.5 + 0.5);
      float surge = 0.88 + 0.12 * sin(t * 2.6 + vWorldPos.x * 1.4);

      vec3 dayDeep = uDeepColor * 0.92;
      vec3 dayMid = uShallowColor;
      vec3 dayCore = uFoamColor;
      vec3 whimsyDeep = vec3(0.28, 0.04, 0.38);
      vec3 whimsyMid = vec3(0.92, 0.20, 0.78);
      vec3 whimsyCore = vec3(1.0, 0.74, 0.98);
      vec3 lavaDeep = mix(dayDeep, whimsyDeep, wonder * 0.86);
      vec3 lavaMid = mix(dayMid, whimsyMid, wonder * 0.82);
      vec3 lavaCore = mix(dayCore, whimsyCore, wonder * 0.78);
      vec3 crustCol = mix(vec3(0.19, 0.11, 0.12), vec3(0.10, 0.06, 0.18), wonder * 0.75);

      vec3 col = mix(lavaMid, lavaDeep, smoothstep(0.24, 0.62, cellRaw));
      col = mix(col, crustCol, crustPlate * 0.88);
      col = mix(col, lavaCore, clamp(hotCrack * 0.92 + blister * 0.75, 0.0, 1.0));
      // Warm rim along shore walls & spillover lip
      float lipGlow = max(isFrontFace * (1.0 - smoothstep(0.0, 0.22, distTop)), (1.0 - smoothstep(0.0, 0.16, distEdgeX)) * isTopFace);
      col += lavaCore * lipGlow * 0.36 * surge;
      col *= (0.94 + 0.24 * max(uEmissiveStrength, 0.65) * surge);
      float lavaEdge = smoothstep(0.002, 0.042, distEdgeX);
      float lavaBack = mix(1.0, smoothstep(0.002, 0.048, halfD + vLocalPos.z), isTopFace);
      float lavaAlpha = 0.96 * min(lavaEdge, lavaBack);
      if (lavaAlpha < 0.08) discard;
      gl_FragColor = vec4(col, lavaAlpha);
      return;
    }

    // 0b. Billowing sunlit cumulus Cloud Sea mode (uFluidMode == 2.0) — zero new WebGLPrograms!
    if (uFluidMode > 1.5 && uFluidMode < 2.5) {
      vec2 cu = vec2(vWorldPos.x * 1.15 - t * 0.14, (isFrontFace > 0.5 ? vWorldPos.y * 1.25 : vWorldPos.z * 1.25) - t * 0.06);
      float b1 = sin(cu.x * 2.1 + cos(cu.y * 2.3 + t * 0.25) * 0.85) * 0.5 + 0.5;
      float b2 = cos(cu.x * 3.9 - sin(cu.y * 3.3 - t * 0.18) * 0.75) * 0.5 + 0.5;
      float b3 = sin((cu.x - cu.y) * 5.8 + t * 0.30) * 0.5 + 0.5;
      float puff = clamp(b1 * 0.50 + b2 * 0.32 + b3 * 0.18, 0.0, 1.0);
      float sunlitTop = smoothstep(0.28, 0.82, puff + isTopFace * 0.18);
      vec3 dayBase = mix(uDeepColor, uShallowColor, sunlitTop);
      dayBase = mix(dayBase, uFoamColor, smoothstep(0.68, 0.96, puff) * 0.75);
      vec3 whimsyBase = mix(vec3(0.32, 0.28, 0.56), vec3(0.86, 0.74, 0.96), sunlitTop);
      vec3 col = mix(dayBase, whimsyBase, wonder * 0.85);
      float cEdge = smoothstep(0.002, 0.055, distEdgeX);
      float cBack = mix(1.0, smoothstep(0.002, 0.065, halfD + vLocalPos.z), isTopFace);
      float cAlpha = 0.94 * min(cEdge, cBack);
      if (cAlpha < 0.06) discard;
      gl_FragColor = vec4(col, cAlpha);
      return;
    }

    // 0c. Sleek striated glacial ice chasm mode (uFluidMode == 3.0) — zero new WebGLPrograms!
    if (uFluidMode > 2.5 && uFluidMode < 3.5) {
      float flowCoord = isFrontFace > 0.5 ? vWorldPos.y * 0.85 + t * 0.22 : vWorldPos.z * 0.90 - t * 0.14;
      float streakA = sin(vWorldPos.x * 11.5 + sin(flowCoord * 2.4) * 0.42) * 0.5 + 0.5;
      float streakB = cos(vWorldPos.x * 19.0 - cos(flowCoord * 1.8) * 0.35) * 0.5 + 0.5;
      float striation = clamp(streakA * 0.62 + streakB * 0.38, 0.0, 1.0);
      float shardLine = smoothstep(0.80, 0.96, 1.0 - abs(sin((vWorldPos.x * 2.8 + flowCoord * 0.65) * 2.1)));
      float diagFracture = smoothstep(0.86, 0.985, 1.0 - abs(sin((vWorldPos.x * 4.4 - flowCoord * 1.15) * 1.8)));
      float depthGrad = smoothstep(0.0, 1.6, distTop);
      vec3 iceBase = mix(uShallowColor, mix(uDeepColor, vec3(0.06, 0.24, 0.56), 0.42), depthGrad * 0.72);
      iceBase = mix(iceBase, vec3(0.74, 0.95, 1.0), smoothstep(0.56, 0.92, striation) * 0.42);
      iceBase = mix(iceBase, vec3(0.46, 0.36, 0.88), wonder * 0.48);
      iceBase = mix(iceBase, uFoamColor, clamp(shardLine * 0.64 + diagFracture * 0.52, 0.0, 0.92));
      float lipFrost = max(isFrontFace * (1.0 - smoothstep(0.0, 0.22, distTop)), (1.0 - smoothstep(0.0, 0.16, distEdgeX)) * isTopFace);
      float edgeRime = (1.0 - smoothstep(0.0, 0.12, distEdgeX)) * 0.68;
      iceBase = mix(iceBase, uFoamColor, clamp(max(lipFrost * 0.72, edgeRime), 0.0, 0.92));
      // Mirror-ice grazing Fresnel reflection sheen + crystalline sun sparkle
      float iNv = 1.0 - clamp(dot(N, V), 0.0, 1.0);
      float iFres = iNv * iNv * iNv;
      vec3 iAurora = mix(vec3(0.46, 0.96, 1.0), vec3(0.76, 0.56, 1.0), 0.5 + 0.5 * sin(vWorldPos.x * 0.45 + t * 0.6));
      iceBase = mix(iceBase, mix(uSkyColor, iAurora, 0.45 + 0.25 * wonder), clamp(iFres * (0.28 + 0.34 * isTopFace), 0.0, 0.62));
      vec3 iHalf = normalize(L + V);
      float iSpec = pow(max(dot(N, iHalf), 0.0), 42.0);
      iceBase += vec3(0.92, 0.98, 1.0) * (iSpec * (0.58 + 0.35 * isTopFace));
      iceBase += uShallowColor * uEmissiveStrength * 0.24;
      float iEdge = smoothstep(0.002, 0.040, distEdgeX);
      float iBack = mix(1.0, smoothstep(0.002, 0.050, halfD + vLocalPos.z), isTopFace);
      float iAlpha = 0.95 * min(iEdge, iBack);
      if (iAlpha < 0.06) discard;
      gl_FragColor = vec4(iceBase, iAlpha);
      return;
    }

    // 0d. Cosmic Starlight Nebula starfall cascade (uFluidMode == 4.0) — zero new WebGLPrograms!
    if (uFluidMode > 3.5) {
      float fall = isFrontFace > 0.5 ? vWorldPos.y * 0.90 + t * 1.15 : -vWorldPos.z * 0.86 + t * 0.62;
      float swirlA = sin(vWorldPos.x * 6.4 + sin(fall * 2.15) * 1.45) * 0.5 + 0.5;
      float swirlB = cos(vWorldPos.x * 9.2 - cos(fall * 2.65 + 0.8) * 1.25) * 0.5 + 0.5;
      float silk = smoothstep(0.24, 0.86, swirlA * 0.54 + swirlB * 0.46);
      float goldThread = smoothstep(0.68, 0.94, sin(vWorldPos.x * 10.6 + sin(fall * 2.8) * 1.65) * 0.5 + 0.5);
      float depthN = smoothstep(0.0, 1.65, distTop);
      vec3 nebBase = mix(vec3(0.14, 0.07, 0.34), uDeepColor, depthN * 0.72);
      vec3 magentaBand = vec3(0.96, 0.28, 0.80);
      vec3 cyanBand = uShallowColor;
      vec3 goldBand = vec3(1.0, 0.88, 0.40);
      nebBase = mix(nebBase, magentaBand, smoothstep(0.22, 0.80, swirlA) * 0.68);
      nebBase = mix(nebBase, cyanBand, smoothstep(0.28, 0.86, swirlB) * 0.62);
      nebBase = mix(nebBase, goldBand, goldThread * 0.94);
      // Twinkling falling starlight specks
      vec2 spCell = floor(vec2(vWorldPos.x * 7.8, fall * 5.2));
      vec2 spFrac = fract(vec2(vWorldPos.x * 7.8, fall * 5.2)) - 0.5;
      float spHash = fract(sin(dot(spCell, vec2(127.1, 311.7))) * 43758.5453);
      float spTwinkle = 0.45 + 0.55 * sin(t * 4.8 + spHash * 6.2831);
      float spDot = step(0.76, spHash) * (1.0 - smoothstep(0.04, 0.20, length(spFrac))) * spTwinkle;
      nebBase = mix(nebBase, uFoamColor, spDot * 1.0);
      float lipGold = max(isFrontFace * (1.0 - smoothstep(0.0, 0.22, distTop)), (1.0 - smoothstep(0.0, 0.14, distEdgeX)) * isTopFace);
      float edgeGlow = (1.0 - smoothstep(0.0, 0.14, distEdgeX)) * 0.68;
      nebBase = mix(nebBase, uFoamColor, clamp(max(lipGold * 0.72, edgeGlow * silk), 0.0, 0.92));
      nebBase += (magentaBand * 0.22 + cyanBand * 0.22 + goldBand * goldThread * 0.34) * uEmissiveStrength;
      float nEdge = smoothstep(0.002, 0.040, distEdgeX);
      float nBack = mix(1.0, smoothstep(0.002, 0.050, halfD + vLocalPos.z), isTopFace);
      float nAlpha = 0.95 * min(nEdge, nBack);
      if (nAlpha < 0.06) discard;
      gl_FragColor = vec4(nebBase, nAlpha);
      return;
    }

    // 1. Crystal-clear glassy Beer-Lambert optical absorption (rich jewel-teal -> luminous turquoise;
    //    shifting smoothly into deep midnight-sapphire #061038 in Whimsy so emissive silk threads sing!)
    vec3 shallowCol = mix(uShallowColor, vec3(0.016, 0.072, 0.24), wonder * 0.94);
    vec3 midEmerald = mix(vec3(0.008, 0.165, 0.245), vec3(0.009, 0.028, 0.145), wonder * 0.95);
    vec3 deepCol = mix(uDeepColor, vec3(0.004, 0.011, 0.078), wonder * 0.96);
    vec3 absorption = exp(-distTop * vec3(2.65, 1.08, 0.58));
    float shallowT = clamp(absorption.g * 0.64 + absorption.r * 0.36, 0.0, 1.0);
    vec3 waterCol = mix(deepCol, midEmerald, smoothstep(0.04, 0.54, shallowT));
    waterCol = mix(waterCol, shallowCol, smoothstep(0.48, 0.98, shallowT));

    // 2. Dual-speed vertical parallax sampling of the Nano Banana crystal waterfall_cascade.webp sheet
    //    blended smoothly across the curved spillover lip normals!
    float latRippleA = sin(vWorldPos.y * 5.6 + t * 3.4 + vWorldPos.x * 4.2) * 0.016;
    float latRippleB = cos(vWorldPos.y * 8.2 - t * 4.1 + vWorldPos.x * 6.4) * 0.010;
    float xUvBase = vLocalPos.x * 0.54 + 0.5 + vWorldPos.x * 0.09;
    vec2 cascUvA = vec2(xUvBase + latRippleA, vWorldPos.y * 0.44 + t * 0.96);
    vec2 cascUvB = vec2(xUvBase * 1.38 + 0.31 - latRippleB, vWorldPos.y * 0.64 + t * 0.64);
    vec3 cascSampleA = texture2D(uCascadeTex, cascUvA).rgb;
    vec3 cascSampleB = texture2D(uCascadeTex, cascUvB).rgb;
    vec3 cascBlend = mix(cascSampleB, cascSampleA, 0.64);

    // Top stream flows forward (+Z toward the waterfall spillover lip) using the same crystal sheet
    vec2 topUvA = vec2(xUvBase + latRippleA * 0.65, -vWorldPos.z * 0.56 + t * 0.46);
    vec2 topUvB = vec2(xUvBase * 1.28 + 0.42 - latRippleB * 0.5, -vWorldPos.z * 0.42 + t * 0.31);
    vec3 topCasc = mix(texture2D(uCascadeTex, topUvB).rgb, texture2D(uCascadeTex, topUvA).rgb, 0.62);

    float lumaA = dot(cascSampleA, vec3(0.2126, 0.7152, 0.0722));
    float lumaB = dot(cascSampleB, vec3(0.2126, 0.7152, 0.0722));
    float lumaTop = dot(topCasc, vec3(0.2126, 0.7152, 0.0722));
    float cascFoamFront = smoothstep(0.16, 0.62, lumaA * 0.66 + lumaB * 0.34) * uHasCascadeTex;
    float cascSparkFront = smoothstep(0.42, 0.80, max(lumaA, lumaB * 0.90)) * uHasCascadeTex;
    float cascFoamTop = smoothstep(0.22, 0.66, lumaTop) * uHasCascadeTex;

    // Enrich Beer-Lambert water body with the real NB crystal cascade jewel-turquoise texture in daylight,
    // while keeping Whimsy base deep midnight-sapphire (#061038) so crisp silk threads pop without milky washout!
    vec3 dayCascadeTint = cascBlend * vec3(0.44, 0.82, 0.92);
    vec3 whimsyCascadeTint = cascBlend * vec3(0.04, 0.08, 0.28);
    vec3 gradedCascade = mix(dayCascadeTint, whimsyCascadeTint, wonder * 0.96);
    float frontTexWeight = isFrontFace * (0.74 * uHasCascadeTex + 0.10) * (1.0 - wonder * 0.90);
    waterCol = mix(waterCol, mix(waterCol * 0.56 + gradedCascade * 0.76, gradedCascade, 0.46), frontTexWeight);

    // Subtle crystal flow veins across the top pool stream & curved lip
    vec3 gradedTopCasc = mix(topCasc * vec3(0.58, 0.88, 0.96), topCasc * vec3(0.05, 0.10, 0.32), wonder * 0.94);
    float topTexWeight = isTopFace * (0.44 * uHasCascadeTex + 0.08) * (1.0 - wonder * 0.88);
    waterCol = mix(waterCol, mix(waterCol, gradedTopCasc, 0.46), topTexWeight);

    // 3. Wet cliff-edge dark-teal absorption along terracotta brick walls & side faces
    float refractWobble = sin(vWorldPos.y * 11.0 - t * 3.6 + vWorldPos.x * 6.8) * 0.024;
    float wetWallDist = max(distEdgeX + refractWobble, 0.0);
    float submergedCliff = clamp(
      (1.0 - smoothstep(0.0, 0.26, wetWallDist)) * smoothstep(0.02, 0.22, distTop) + isSideFace * 0.75,
      0.0,
      1.0
    );
    vec3 wetClayRefract = mix(vec3(0.008, 0.068, 0.115), vec3(0.006, 0.014, 0.090), wonder);
    waterCol = mix(waterCol, wetClayRefract, clamp(submergedCliff * 0.72 * max(isFrontFace, isSideFace), 0.0, 0.76));
    // Subtle translucent emerald-aqua depth glow peeking beneath the spillover lip
    float midGlowMask = smoothstep(0.10, 0.42, distTop) * (1.0 - smoothstep(0.68, 1.25, distTop)) * isFrontFace;
    vec3 depthGlowCol = mix(vec3(0.05, 0.62, 0.72), vec3(0.04, 0.14, 0.52), wonder);
    waterCol += depthGlowCol * midGlowMask * (0.20 + 0.12 * (1.0 - cascFoamFront)) * (1.0 - wonder * 0.45);

    // 4. Shimmering iridescent magenta-cyan-violet silk aurora threads over midnight sapphire in Whimsy Mode
    float flowY = vWorldPos.y * 1.65 + t * 3.8;
    float swayA = sin(flowY * 1.25 + vWorldPos.x * 2.2) * 0.30;
    float sheetSurge = 0.74 + 0.26 * sin(vWorldPos.y * 2.3 + t * 5.2 + vWorldPos.x * 1.5);
    float cascadeDepthFade = smoothstep(0.0, 0.05, distTop) * (1.0 - smoothstep(1.15, 3.6, distTop) * 0.22);

    float auroraCoord = (vLocalPos.x / halfW) * 2.4 + vWorldPos.x * 1.05 + swayA * 1.15 + sin(vWorldPos.y * 1.8 + t * 1.3) * 0.26;
    float auroraBandA = 0.5 + 0.5 * sin(auroraCoord + t * 0.92);
    float auroraBandB = 0.5 + 0.5 * cos(auroraCoord * 1.65 - t * 0.74 + vWorldPos.y * 0.85);
    vec3 auroraCyan = mix(vec3(0.12, 0.95, 1.00), vec3(0.22, 0.82, 1.00), auroraBandB);
    vec3 auroraMagentaViolet = mix(vec3(0.58, 0.28, 1.00), vec3(0.96, 0.28, 0.90), auroraBandB);
    vec3 iridTint = mix(auroraCyan, auroraMagentaViolet, smoothstep(0.20, 0.80, auroraBandA));

    float fineLace = 0.5 + 0.5 * sin(vWorldPos.x * 34.0 + swayA * 1.5 - vWorldPos.y * 3.2 - t * 5.2);
    float microSpark = smoothstep(0.76, 0.95, fineLace) * sheetSurge * (0.30 + 0.70 * cascFoamFront);
    vec3 specRibbonCol = mix(vec3(0.96, 1.00, 1.00), iridTint, wonder * 0.92);
    float dayThreadBoost = cascSparkFront * 0.32 + microSpark * 0.22;
    float silkThreads = pow(clamp(cascFoamFront, 0.0, 1.0), 2.2);
    float silkSparks = pow(clamp(cascSparkFront, 0.0, 1.0), 1.8);
    float crispSilk = smoothstep(0.24, 0.86, silkThreads);
    float whimsyThreadBoost = (crispSilk * 0.62 + silkSparks * 0.46 + microSpark * 0.28) * (0.85 + 0.30 * sheetSurge);
    waterCol += specRibbonCol * mix(dayThreadBoost, whimsyThreadBoost, wonder) * cascadeDepthFade * max(isFrontFace, lipArch * 0.75);

    if (wonder > 0.002) {
      float silkWave = 0.5 + 0.5 * sin(vWorldPos.x * 10.2 + swayA * 1.35 + t * 1.15 + cascFoamFront * 2.4);
      float silkFlow = clamp(crispSilk * 0.78 + 0.18 * pow(silkWave, 2.8), 0.0, 1.0);
      vec3 auroraCascadeCol = mix(iridTint * 0.95, vec3(0.92, 0.36, 1.02), silkSparks * 0.55);
      waterCol += auroraCascadeCol * (silkFlow * 0.54 * cascadeDepthFade * isFrontFace * wonder);

      float poolSilk = 0.5 + 0.5 * sin(vWorldPos.x * 4.4 + vWorldPos.z * 3.4 + t * 1.35);
      float poolThread = smoothstep(0.18, 0.82, pow(clamp(cascFoamTop * 0.78 + poolSilk * 0.30, 0.0, 1.0), 2.2));
      vec3 poolAurora = mix(vec3(0.14, 0.84, 1.0), vec3(0.84, 0.30, 0.98), poolSilk);
      waterCol += poolAurora * (poolThread * 0.44 * isTopFace * wonder);
    }

    // 5. Layered aqua caustics (chromatic RGB refracted dispersion!) + interactive ripple foam ring
    float warpA = sin(vWorldPos.y * 4.4 + t * 3.0 + vWorldPos.x * 3.6) * 0.42;
    float rib1 = 1.0 - abs(sin(vWorldPos.x * 7.6 + warpA + t * 1.9 + vWorldPos.z * 3.4));
    float rib2 = 1.0 - abs(sin((vWorldPos.x * 5.4 + vWorldPos.y * 3.2) + t * 3.9 + vWorldPos.z * 4.2));
    float causticNet = smoothstep(0.60, 0.94, rib1 * rib2);

    vec2 refractedXZ = vWorldPos.xz - V.xz * 0.14;
    vec2 caustShiftR = vec2(0.018, 0.008);
    vec2 caustShiftB = vec2(-0.018, -0.009);
    float dR1 = 1.0 - abs(sin((refractedXZ.x + caustShiftR.x) * 6.2 - t * 1.55 + (refractedXZ.y + caustShiftR.y) * 4.8));
    float dR2 = 1.0 - abs(cos((refractedXZ.x + caustShiftR.x) * 4.4 + t * 2.10 - (refractedXZ.y + caustShiftR.y) * 6.0));
    float dG1 = 1.0 - abs(sin(refractedXZ.x * 6.2 - t * 1.55 + refractedXZ.y * 4.8));
    float dG2 = 1.0 - abs(cos(refractedXZ.x * 4.4 + t * 2.10 - refractedXZ.y * 6.0));
    float dB1 = 1.0 - abs(sin((refractedXZ.x + caustShiftB.x) * 6.2 - t * 1.55 + (refractedXZ.y + caustShiftB.y) * 4.8));
    float dB2 = 1.0 - abs(cos((refractedXZ.x + caustShiftB.x) * 4.4 + t * 2.10 - (refractedXZ.y + caustShiftB.y) * 6.0));
    vec3 causticRgb = vec3(
      smoothstep(0.58, 0.94, dR1 * dR2),
      smoothstep(0.58, 0.94, dG1 * dG2),
      smoothstep(0.58, 0.94, dB1 * dB2)
    ) * smoothstep(0.02, 0.55, shallowT) * isTopFace;

    vec3 causticCol = mix(vec3(0.08, 0.52, 0.62), vec3(0.32, 0.72, 1.0), wonder * 0.75);
    vec3 deepCausticTint = mix(vec3(0.10, 0.70, 0.78), vec3(0.46, 0.88, 1.0), wonder * 0.72);
    waterCol += causticCol * causticNet * (0.14 * isFrontFace + 0.34 * isTopFace) + causticRgb * deepCausticTint * 0.36;

    // Interactive concentric splash/ripple foam ring driven by shared WorldInteractionField
    vec2 iFragUv = (vWorldPos.xz - uInteractionOrigin.xy) * uInteractionOrigin.zw;
    if (isTopFace > 0.25 && iFragUv.x > 0.02 && iFragUv.x < 0.98 && iFragUv.y > 0.02 && iFragUv.y < 0.98) {
      float iRipple = texture2D(uInteractionFieldTex, iFragUv).a;
      if (iRipple > 0.03) {
        float iRing = smoothstep(0.35, 0.92, sin(iRipple * 20.0 - t * 9.0) * 0.5 + 0.5);
        waterCol = mix(waterCol, uFoamColor, clamp(iRipple * (0.45 + 0.45 * iRing) * isTopFace, 0.0, 0.78));
      }
    }

    // Frothy luminous plunge-spray mist billowing cleanly at the lower waterfall base (matching vision_act1_sunlit!)
    // Keeps the mid-cascade jewel-aqua clear so the diagonal rainbow mist prism glows with crisp contrast,
    // then erupts into bubbly white foam clouds right along the lower splash zone!
    float plungeFroth = sin(vWorldPos.x * 16.5 - t * 4.6 + sin(vWorldPos.y * 6.8 + t * 2.1) * 1.05) * 0.5 + 0.5;
    float frothBillow = cos(vWorldPos.x * 11.0 + t * 3.2 - vWorldPos.y * 4.8) * 0.5 + 0.5;
    float foamPuffTex = smoothstep(0.18, 0.78, plungeFroth * 0.54 + frothBillow * 0.28 + cascFoamFront * 0.28);
    float baseWave = sin(vWorldPos.x * 17.0 + t * 5.0) * 0.075 + cos(vWorldPos.x * 10.0 - t * 3.5) * 0.055;
    float baseCollar = smoothstep(min(uHeight * 0.72 + baseWave, uHeight * 0.94), uHeight * 0.96, distTop) * isFrontFace * (0.44 + 0.36 * foamPuffTex) * (1.0 - 0.78 * wonder);
    float lowerSprayPlume = smoothstep(0.72 + baseWave * 0.85, 1.08, distTop) * isFrontFace * (0.34 + 0.52 * foamPuffTex) * (1.0 - 0.84 * wonder);
    float risingMistVeil = smoothstep(0.56 + baseWave * 0.6, 0.98, distTop) * isFrontFace * (0.14 + 0.16 * foamPuffTex) * (1.0 - 0.84 * wonder);
    vec3 plungeCol = mix(vec3(0.97, 0.995, 1.00), vec3(0.03, 0.07, 0.26), wonder * 0.92);
    waterCol = mix(waterCol, plungeCol, clamp(lowerSprayPlume * 0.80 + risingMistVeil * 0.45 + baseCollar * 0.68, 0.0, 0.84));

    float spraySparkle = smoothstep(0.82, 0.97, sin(vWorldPos.x * 32.0 + t * 6.0) * cos(vWorldPos.y * 28.0 - t * 5.2));
    vec3 mistGlowCol = mix(mix(vec3(0.98, 1.0, 1.0), uSunTint, 0.34), iridTint, wonder * 0.80);
    waterCol += mistGlowCol * ((lowerSprayPlume * 0.16 + risingMistVeil * 0.10) * (1.0 - 0.55 * wonder) + spraySparkle * (lowerSprayPlume + cascSparkFront * 0.52) * 0.34);

    // 6. Stylized wrap sunlight & crisp grazing-angle Fresnel sky + Whimsy iridescence
    float ndotl = clamp((dot(N, L) + 0.25) / 1.25, 0.0, 1.0);
    waterCol *= (0.86 + 0.22 * ndotl);

    float ndotv = max(dot(N, V), 0.0);
    float f1 = 1.0 - ndotv;
    float f2 = f1 * f1;
    float fresnel = f2 * f1;
    float fresnelSharp = f2 * f2;
    vec3 skyReflectCol = mix(uSkyColor, iridTint, wonder * 0.58);
    waterCol = mix(waterCol, skyReflectCol, clamp(fresnel * (0.14 + 0.24 * isTopFace), 0.0, 0.34));

    if (wonder > 0.002) {
      vec3 pearlShift = mix(vec3(0.18, 0.94, 0.96), vec3(0.90, 0.34, 1.0), 0.5 + 0.5 * cos(vWorldPos.x * 3.4 - t * 2.1 + ndotv * 4.2));
      waterCol += pearlShift * (fresnel * 0.24 + fresnelSharp * 0.22) * wonder;
    }

    // 7. Crisp spillover lip foam ribbons, organic bank shoreline lace & top-surface ripples
    float bankWobble = sin(vWorldPos.y * 4.8 + vWorldPos.z * 3.8 - t * 2.1) * 0.042
                     + cos(vWorldPos.y * 9.6 - vWorldPos.z * 6.4 + t * 1.5) * 0.022
                     + (cascFoamFront - 0.5) * 0.045;
    float bankEdgeDist = distEdgeX + bankWobble;
    float distBackZ = halfD + vLocalPos.z;
    float backEdgeDist = distBackZ + sin(vWorldPos.x * 7.2 + t * 2.4) * 0.036;

    float foamLace = 0.68 + 0.32 * sin(vWorldPos.z * 19.0 - t * 3.4 + vWorldPos.y * 12.0)
                          * cos(vWorldPos.x * 14.0 + t * 4.1);
    float bankFrothyLace = smoothstep(0.26, 0.84, foamLace * 0.70 + cascFoamFront * 0.38);
    float cornerSoften = smoothstep(0.012, 0.125, bankEdgeDist);
    float edgeBand = (1.0 - smoothstep(0.014, 0.140, bankEdgeDist)) * smoothstep(0.0, 0.038, bankEdgeDist) * bankFrothyLace;
    float backContactFoam = (1.0 - smoothstep(0.012, 0.125, backEdgeDist)) * smoothstep(0.0, 0.035, backEdgeDist) * isTopFace * bankFrothyLace;
    float sideSpray = edgeBand * isFrontFace * (1.0 - smoothstep(0.0, 0.86, distTop)) * (0.72 + 0.28 * sheetSurge);
    float wallFoam = max(max(edgeBand * isTopFace, sideSpray), backContactFoam);

    float lipScallop = sin(vWorldPos.x * 15.0 + t * 4.4) * 0.024
                     + cos(vWorldPos.x * 9.0 - t * 3.2) * 0.016
                     + (cascFoamFront - 0.5) * 0.048;
    float frontLine = isFrontFace * (1.0 - smoothstep(0.020, 0.135 + lipScallop, distTop)) * cornerSoften * (1.0 - wonder * 0.36);
    float lipRibbons = max(isFrontFace, lipArch * 0.85) * smoothstep(0.24, 0.72, cascFoamFront * 0.74 + (0.5 + 0.5 * sin(vWorldPos.x * 22.0 + swayA)) * 0.26)
                     * (1.0 - smoothstep(0.03, 0.38 + 0.24 * cascFoamFront, distTop)) * (0.86 - 0.58 * wonder);
    float topFrontRim = max(isTopFace, lipArch) * (1.0 - smoothstep(0.0, 0.125 + abs(lipScallop), distFrontZ)) * cornerSoften * (0.94 - 0.48 * wonder);
    float crestFoam = smoothstep(0.022, 0.040, vWaveHeight) * isTopFace * (0.72 - 0.34 * wonder);
    float shoreRingWave = sin(bankEdgeDist * 34.0 - t * 4.8 + sin(vWorldPos.z * 5.0) * 0.8);
    float shoreRipples = smoothstep(0.74, 0.93, shoreRingWave) * (1.0 - smoothstep(0.05, 0.34, bankEdgeDist)) * isTopFace * 0.44;
    float texFoamAccent = isFrontFace * smoothstep(0.54, 0.88, cascFoamFront) * (0.36 - 0.24 * wonder);

    float foamMask = clamp(
      max(max(wallFoam, crestFoam), max(max(max(frontLine, lipRibbons), max(topFrontRim, shoreRipples)), texFoamAccent)),
      0.0,
      1.0
    );
    vec3 foamTint = mix(uFoamColor, mix(vec3(0.26, 0.62, 0.98), iridTint, 0.45), wonder * 0.78);
    waterCol = mix(waterCol, foamTint, foamMask * (0.90 - 0.36 * wonder));

    float foamCrestBright = (frontLine * 0.44 + topFrontRim * 0.38 + crestFoam * 0.38) * (0.70 + 0.30 * sheetSurge);
    waterCol += mix(vec3(0.18, 0.18, 0.14), vec3(0.10, 0.16, 0.28), wonder) * foamCrestBright;

    // 8. Glossy cel sun specular band + crisp star-diamond glints on top water & spillover lip
    vec3 H = normalize(L + V);
    float ndoth = max(dot(N, H), 0.0);
    float celSpecSoft = smoothstep(0.84, 0.90, ndoth) * 0.24 * isTopFace;
    float celSpecCrisp = smoothstep(0.952, 0.980, ndoth) * 0.72 * (0.36 + 0.64 * isTopFace);
    float h2 = ndoth * ndoth;
    float h4 = h2 * h2;
    float h8 = h4 * h4;
    float h16 = h8 * h8;
    float smoothGlint = (h16 * h16 * h16) * 0.32 * isFrontFace;
    float fresnelSpec = fresnelSharp * (0.28 + 0.44 * isTopFace) * (0.55 + 0.45 * smoothstep(0.0, 0.036, vWaveHeight + 0.014));

    vec2 spCell = vWorldPos.xz * 3.8 + vec2(t * 0.34, -t * 0.24);
    vec2 spId = floor(spCell);
    vec2 spGv = fract(spCell) - 0.5;
    float spPhase = sin(spId.x * 12.7 + spId.y * 23.1 + t * 4.8) * 0.5 + 0.5;
    float spDiamond = ( 1.0 - smoothstep( 0.0, 0.20, abs(spGv.x) + abs(spGv.y)) );
    float topStarGlint = spDiamond * smoothstep(0.72, 0.97, spPhase) * smoothstep(0.65, 0.92, isTopFace) * 1.05;

    float lipGlintBand = isFrontFace * (1.0 - smoothstep(0.015, 0.28, distTop));
    float crestSparkleWave = sin(vWorldPos.x * 19.0 + t * 5.2) * cos(vWorldPos.z * 14.0 - t * 3.9);
    float lipTwinkle = sin(vWorldPos.x * 29.0 - t * 6.4) * sin(vWorldPos.y * 20.0 + t * 4.8);
    // Crisp sunlit diamond sparkles catching the curving top spill-lip & upper cascade foam threads
    vec2 lipCell = vec2(vWorldPos.x * 7.5 + t * 0.45, distTop * 9.0 - t * 1.85);
    vec2 lipId = floor(lipCell);
    vec2 lipGv = fract(lipCell) - 0.5;
    float lipPhase = sin(lipId.x * 19.3 + lipId.y * 31.7 + t * 5.4) * 0.5 + 0.5;
    float lipDiamond = ( 1.0 - smoothstep( 0.0, 0.25, abs(lipGv.x) + abs(lipGv.y)) );
    float lipSunSparkle = lipDiamond * smoothstep(0.68, 0.96, lipPhase) * lipGlintBand * (0.76 + 0.62 * cascFoamFront) * (1.0 - 0.45 * wonder);
    float crestSparkle = smoothstep(0.72, 0.94, crestSparkleWave) * (topFrontRim * 0.88 + fresnel * isTopFace * 0.70) * 0.74
                       + smoothstep(0.74, 0.95, lipTwinkle) * lipGlintBand * 0.68
                       + lipSunSparkle * 1.08;

    vec3 dayGlintCol = mix(vec3(1.0, 0.995, 0.95), uSunTint, 0.48);
    vec3 glintCol = mix(dayGlintCol, mix(vec3(0.78, 0.98, 1.0), vec3(1.0, 0.84, 1.0), 0.5 + 0.5 * sin(vWorldPos.x * 5.0 + t * 3.0)), wonder * 0.72);
    waterCol += glintCol * (celSpecSoft + celSpecCrisp + smoothGlint + fresnelSpec + topStarGlint + crestSparkle);

    // 9. Selective sunlit spray-mist prism driven per instance by uRainbowStrength
    //    (renders softly inside lower spray mist veil rather than stamped across the cascade, fades to 0 in Whimsy).
    float dayRainbowGate = (1.0 - smoothstep(0.0, 0.36, wonder)) * clamp(uRainbowStrength, 0.0, 1.5);
    if (dayRainbowGate > 0.002 && isFrontFace > 0.05) {
      float rbNx = vLocalPos.x / halfW;
      float rbArcCoord = (distTop - 0.86) * 2.15 + rbNx * 0.38 + 0.06 * rbNx * rbNx;
      float rbBand = clamp((rbArcCoord + 0.46) / 0.92, 0.0, 1.0);
      float rbEnvelope = smoothstep(0.0, 0.24, rbBand) * (1.0 - smoothstep(0.76, 1.0, rbBand));

      vec3 cRed = vec3(1.00, 0.24, 0.34);
      vec3 cOrg = vec3(1.00, 0.56, 0.14);
      vec3 cYel = vec3(1.00, 0.94, 0.26);
      vec3 cGrn = vec3(0.26, 0.96, 0.54);
      vec3 cCyn = vec3(0.22, 0.86, 1.00);
      vec3 cVio = vec3(0.72, 0.38, 1.00);
      vec3 prismCol = mix(cRed, cOrg, smoothstep(0.06, 0.26, rbBand));
      prismCol = mix(prismCol, cYel, smoothstep(0.24, 0.43, rbBand));
      prismCol = mix(prismCol, cGrn, smoothstep(0.41, 0.60, rbBand));
      prismCol = mix(prismCol, cCyn, smoothstep(0.58, 0.77, rbBand));
      prismCol = mix(prismCol, cVio, smoothstep(0.75, 0.95, rbBand));

      float rbMistMask = clamp((risingMistVeil * 1.15 + lowerSprayPlume * 0.65) * (0.45 + 0.55 * foamPuffTex), 0.0, 1.0);
      float rbVerticalMask = smoothstep(0.44, 0.72, distTop) * (1.0 - smoothstep(1.12, 1.54, distTop));
      float rbEdgeMask = smoothstep(0.0, 0.08, distEdgeX);
      float rbStrength = clamp(rbEnvelope * rbMistMask * rbVerticalMask * rbEdgeMask * isFrontFace * dayRainbowGate * 0.80, 0.0, 0.84);
      waterCol = mix(waterCol, waterCol * 0.44 + prismCol * 0.98, rbStrength);
      waterCol += prismCol * (rbStrength * (0.28 + 0.20 * foamPuffTex));
    }

    // Translucent crystal body alpha (0.62..0.78) with organic feathered shoreline edge against mossy boulder cheeks
    float edgeAbsorb = clamp(submergedCliff * 0.65 + isSideFace * 0.55 + (1.0 - shallowT) * 0.22 + fresnel * 0.18, 0.0, 1.0);
    float bodyAlpha = mix(0.62, 0.78, edgeAbsorb);
    float alpha = mix(bodyAlpha, 0.95, clamp(foamMask * 0.92 + lowerSprayPlume * 0.75, 0.0, 1.0));
    alpha = clamp(alpha, 0.62, 0.96);

    float bankFade = smoothstep(0.004, 0.068, bankEdgeDist);
    float backFade = mix(1.0, smoothstep(0.004, 0.080, backEdgeDist), isTopFace);
    float sideFade = mix(1.0, smoothstep(0.02, 0.16, distFrontZ), isSideFace);
    float shoreEdgeMask = min(min(bankFade, backFade), sideFade);
    alpha *= shoreEdgeMask * (0.68 + 0.32 * bankFrothyLace);
    if (alpha < 0.08) discard;

    gl_FragColor = vec4(waterCol, alpha);
  }
`;

function curveWaterSpilloverLip(
  geometry: THREE.BoxGeometry,
  safeW: number,
  safeH: number,
  safeD: number
): void {
  const posAttr = geometry.attributes.position as THREE.BufferAttribute;
  const normAttr = geometry.attributes.normal as THREE.BufferAttribute;
  if (!posAttr || !normAttr) return;

  const halfW = safeW * 0.5;
  const halfH = safeH * 0.5;
  const halfD = safeD * 0.5;
  const lipR = Math.min(0.26, safeH * 0.22, safeD * 0.28);
  const innerY = halfH - lipR;
  const innerZ = halfD - lipR;
  const cornerR = Math.min(0.055, safeW * 0.12, safeD * 0.12);
  const innerX = halfW - cornerR;
  const innerCornerZ = halfD - cornerR;

  for (let i = 0; i < posAttr.count; i++) {
    let vx = posAttr.getX(i);
    let vy = posAttr.getY(i);
    let vz = posAttr.getZ(i);
    let nx = normAttr.getX(i);
    let ny = normAttr.getY(i);
    let nz = normAttr.getZ(i);

    // Subtle clustering toward top (+Y) and front (+Z) so 3+ edge rings wrap smoothly around the spillover lip
    if (vy > 0) {
      const ty = Math.min(1, vy / halfH);
      vy = halfH * (1 - Math.pow(1 - ty, 1.32));
    }
    if (vz > 0) {
      const tz = Math.min(1, vz / halfD);
      vz = halfD * (1 - Math.pow(1 - tz, 1.32));
    }

    // Softly round ±X front corners so water nestles organically between mossy boulder cheeks
    if (Math.abs(vx) > innerX && vz > innerCornerZ) {
      const sx = vx >= 0 ? 1 : -1;
      const dx = Math.abs(vx) - innerX;
      const dz = vz - innerCornerZ;
      const len = Math.hypot(dx, dz);
      if (len > 1e-5) {
        const ux = dx / len;
        const uz = dz / len;
        vx = sx * (innerX + ux * cornerR);
        vz = innerCornerZ + uz * cornerR;
        if (Math.abs(ny) < 0.5) {
          nx = sx * ux;
          nz = uz;
        }
      }
    }

    if (vy > innerY && vz > innerZ) {
      const dy = vy - innerY;
      const dz = vz - innerZ;
      const len = Math.hypot(dy, dz);
      if (len > 1e-5) {
        const uy = dy / len;
        const uz = dz / len;
        vy = innerY + uy * lipR;
        vz = innerZ + uz * lipR;
        // Smoothly interpolate top-to-front outward normals across the curved lip (keep ±X side normals intact)
        if (Math.abs(nx) < 0.5) {
          nx = 0;
          ny = uy;
          nz = uz;
        }
      }
    }

    // Clamp slight numerical drift within box width
    vx = Math.max(-safeW * 0.5, Math.min(safeW * 0.5, vx));
    posAttr.setXYZ(i, vx, vy, vz);
    normAttr.setXYZ(i, nx, ny, nz);
  }
  posAttr.needsUpdate = true;
  normAttr.needsUpdate = true;
  geometry.computeBoundingSphere();
}

export function createWaterMesh(
  width = 1.0,
  height = 1.8,
  depth = 1.44,
  fluidConfig?: FluidVisualConfig
): THREE.Mesh<THREE.BoxGeometry, THREE.ShaderMaterial> {
  const safeW = Math.max(0.25, width);
  const safeH = Math.max(0.4, height);
  const safeD = Math.max(0.4, depth);
  const fKind: FluidKind = fluidConfig?.kind ?? 'water';
  const fMode = FLUID_MODE_FLOAT[fKind] ?? 0.0;

  const segX = Math.max(8, Math.min(28, Math.ceil(safeW * 12)));
  const segY = 8;
  const segZ = Math.max(8, Math.min(16, Math.ceil(safeD * 8)));

  const geometry = new THREE.BoxGeometry(safeW, safeH, safeD, segX, segY, segZ);
  curveWaterSpilloverLip(geometry, safeW, safeH, safeD);

  const material = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: true,
    side: THREE.FrontSide,
    uniforms: {
      uTime: { value: 0 },
      uWidth: { value: safeW },
      uHeight: { value: safeH },
      uDepth: { value: safeD },
      uShallowColor: { value: new THREE.Color(fluidConfig?.shallow ?? '#108FA6') },
      uDeepColor: { value: new THREE.Color(fluidConfig?.deep ?? '#042C3F') },
      uFoamColor: { value: new THREE.Color(fluidConfig?.foam ?? '#F7FDFF') },
      uSkyColor: { value: new THREE.Color(fluidConfig?.haze ?? '#64C2F8') },
      uSunDir: { value: new THREE.Vector3(-12.5, 11.5, 4.2).normalize() },
      uSunTint: { value: new THREE.Color('#FFF1CC') },
      uWonderMix: { value: 0.0 },
      uRainbowStrength: { value: fKind === 'water' ? 0.28 : 0.0 },
      uFluidMode: { value: fMode },
      uEmissiveStrength: { value: fluidConfig?.emissiveStrength ?? 0.0 },
      uCascadeTex: { value: null as THREE.Texture | null },
      uHasCascadeTex: { value: 0.0 },
      uInteractionFieldTex: { value: sharedInteractionField.texture },
      uInteractionOrigin: { value: sharedInteractionField.originUniform },
    },
    vertexShader: WATER_VERTEX_SHADER,
    fragmentShader: WATER_FRAGMENT_SHADER,
  });

  if (fMode === 0.0) {
    const cascade = acquireCascadeTexture(material);
    material.uniforms.uCascadeTex.value = cascade.texture;
    material.uniforms.uHasCascadeTex.value = cascade.loaded ? 1.0 : 0.0;
  }

  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = 'DioramaWaterBlock';
  mesh.castShadow = false;
  mesh.receiveShadow = false;
  mesh.renderOrder = 5;
  mesh.userData.isWaterMesh = true;
  mesh.onBeforeRender = () => {
    const rb = mesh.userData?.rainbowStrength;
    if (typeof rb === 'number' && Number.isFinite(rb)) {
      material.uniforms.uRainbowStrength.value = Math.max(0, Math.min(1.5, rb));
    }
  };

  return mesh;
}

const VALLEY_RIVER_VERTEX_SHADER = /* glsl */ `
  varying vec3 vWorldPos;
  varying vec2 vUv;
  void main() {
    vUv = uv;
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vWorldPos = wp.xyz;
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

const VALLEY_RIVER_FRAGMENT_SHADER = /* glsl */ `
  uniform float uTime;
  uniform vec3 uRiverShallow;
  uniform vec3 uRiverDeep;
  uniform vec3 uBankGrass;
  uniform vec3 uBankMoss;
  uniform vec3 uBankStone;
  uniform vec3 uFoamColor;
  uniform vec3 uHazeColor;
  uniform vec3 uSkyColor;
  uniform vec3 uSunTint;
  uniform float uWonderMix;
  uniform float uFluidMode;
  uniform float uEmissiveStrength;
  uniform int uGapCount;
  uniform float uGapXs[16];
  uniform sampler2D uCascadeTex;
  uniform float uHasCascadeTex;
  uniform sampler2D uInteractionFieldTex;
  uniform vec4 uInteractionOrigin;

  varying vec3 vWorldPos;
  varying vec2 vUv;

  void main() {
    float t = mod(uTime, 3600.0);
    float wx = vWorldPos.x;
    float wz = vWorldPos.z;
    float wonder = clamp(uWonderMix, 0.0, 1.0);

    // 0. Cloudspire Skyway billowing cumulus Cloud Sea floor mode (uFluidMode == 2.0) — skips river & gap trig loops
    if (uFluidMode > 1.5 && uFluidMode < 2.5) {
      float cx = wx * 0.42 - t * 0.08;
      float cz = wz * 0.48 + t * 0.03;
      float b1 = sin(cx * 1.9 + cos(cz * 2.1 + t * 0.16) * 0.9) * 0.5 + 0.5;
      float b2 = cos(cx * 3.4 - sin(cz * 2.9 - t * 0.14) * 0.8) * 0.5 + 0.5;
      float b3 = sin((cx + cz) * 5.2 + t * 0.20) * 0.5 + 0.5;
      float billow = clamp(b1 * 0.52 + b2 * 0.30 + b3 * 0.18, 0.0, 1.0);
      // Glimpses of cerulean ocean/sky far beneath the cumulus cloud sea
      vec3 skyGap = mix(vec3(0.46, 0.72, 0.90), vec3(0.24, 0.26, 0.54), wonder * 0.86);
      vec3 cloudMid = mix(uRiverDeep, vec3(0.56, 0.50, 0.78), wonder * 0.82);
      vec3 cloudHi = mix(uRiverShallow, vec3(0.88, 0.78, 0.98), wonder * 0.82);
      vec3 cloudPeak = mix(uFoamColor, vec3(0.98, 0.92, 1.0), wonder * 0.72);
      vec3 outC = mix(skyGap, cloudMid, smoothstep(0.20, 0.46, billow));
      outC = mix(outC, cloudHi, smoothstep(0.42, 0.72, billow));
      outC = mix(outC, cloudPeak, smoothstep(0.72, 0.95, billow) * 0.88);
      float farHazeC = ( 1.0 - smoothstep( -16.0, -5.0, wz) );
      outC = mix(outC, uHazeColor, farHazeC * 0.62);
      float farAlphaC = smoothstep(-17.5, -10.5, wz);
      if (farAlphaC < 0.01) discard;
      gl_FragColor = vec4(outC, farAlphaC);
      return;
    }

    // 1. Winding main alpine river snaking gracefully through the gorge (Z ~ -4.5 .. -8.8)
    float riverCenterZ = -6.0 + sin(wx * 0.21) * 1.95 + cos(wx * 0.11 + 1.1) * 1.05;
    float riverHalfW = 1.85 + 0.40 * sin(wx * 0.17 + 0.6);
    float riverEdgePerturb = sin(wx * 2.4 + wz * 3.2) * 0.065 + cos(wx * 5.2 - wz * 2.7) * 0.032;
    float distMainRiver = max(0.0, abs(wz - riverCenterZ) / riverHalfW + riverEdgePerturb);

    // 2. Feeder waterfall streams & animated foamy plunge pools + caustic rings connecting EVERY gap into the river
    float feederMask = 0.0;
    float plungePoolRing = 0.0;
    float plungeCausticMask = 0.0;
    for (int i = 0; i < 16; i++) {
      if (i >= uGapCount) break;
      float gx = uGapXs[i];
      if (abs(wx - gx) > 2.6) continue;
      if (uFluidMode > 0.5 && wz < -4.8) continue;
      float meander = sin((wz + 1.2) * 1.15 + float(i) * 1.7) * 0.22;
      float bankPerturb = sin(wz * 2.8 + wx * 3.6 + float(i)) * 0.085 + cos(wz * 5.4 - wx * 4.2) * 0.042;
      float dx = max(0.0, abs(wx - (gx + meander)) + bankPerturb);
      float inCorridor = ( 1.0 - smoothstep( -0.8, 0.0, wz) ) * smoothstep(riverCenterZ - 2.2, riverCenterZ - 0.5, wz);
      float stream = (1.0 - smoothstep(0.30, 0.74, dx)) * inCorridor;
      feederMask = max(feederMask, stream);

      // Concentric expanding plunge-pool foam ripples & glowing caustic filaments where each waterfall lands
      float plungeDist = length(vec2(wx - gx, (wz + 1.35) * 0.85));
      float ringWave = sin(plungeDist * 14.0 - t * 5.2 + float(i) * 1.3);
      float rings = smoothstep(0.55, 0.92, ringWave) * (1.0 - smoothstep(0.25, 1.55, plungeDist));
      float coreBoil = (1.0 - smoothstep(0.18, 0.68, plungeDist)) * 0.82;
      plungePoolRing = max(plungePoolRing, max(rings * 0.68, coreBoil));
      plungeCausticMask = max(plungeCausticMask, 1.0 - smoothstep(0.45, 2.35, plungeDist));
    }

    float mainWater = 1.0 - smoothstep(0.74, 1.06, distMainRiver);
    float waterMask = clamp(max(mainWater, feederMask), 0.0, 1.0);

    // 2b. Viscous Molten Lava Valley River mode (uFluidMode == 1.0): dark basalt banks + bubbling crimson-orange-gold magma
    if (uFluidMode > 0.5 && uFluidMode < 1.5) {
      float bNoise = sin(wx * 0.65 + cos(wz * 0.55) * 1.4) * 0.5 + 0.5;
      float fNoise = sin(wx * 2.3 - wz * 1.9) * cos(wx * 1.4 + wz * 2.7) * 0.5 + 0.5;
      vec3 bankColL = mix(uBankMoss, uBankGrass, smoothstep(0.22, 0.85, bNoise));
      float shoreD = min(abs(distMainRiver - 1.0), 1.0 - feederMask);
      float shoreRim = 1.0 - smoothstep(0.0, 0.36, shoreD);
      bankColL = mix(bankColL, uBankStone, shoreRim * (0.62 + 0.24 * fNoise));
      // Warm molten bounce lighting hugging the basalt shore edges
      bankColL += mix(uRiverShallow, vec3(0.95, 0.26, 0.82), wonder * 0.72) * shoreRim * (0.36 + 0.14 * sin(t * 2.4 + wx * 1.2));
      bankColL *= mix(0.96, 0.72, ( 1.0 - smoothstep( -18.0, -2.0, wz) ));

      float lx = wx * 0.92 - t * 0.42;
      float lw1 = sin(lx * 2.0 + cos(wz * 1.7 + t * 0.55) * 1.45);
      float lw2 = cos(lx * 3.1 - sin(wz * 2.4 - t * 0.68) * 1.20);
      float lw3 = sin((wx * 1.6 + wz * 1.9) * 2.5 + t * 1.12);
      float cell = clamp((lw1 * 0.44 + lw2 * 0.34 + lw3 * 0.22) * 0.5 + 0.5, 0.0, 1.0);
      float crust = smoothstep(0.60, 0.88, cell);
      float crack = 1.0 - smoothstep(0.08, 0.42, cell);
      float boilWave = sin(wx * 5.2 + t * 2.6) * cos(wz * 4.8 - t * 2.2) * 0.5 + 0.5;
      float blister = smoothstep(0.82, 0.97, boilWave);
      float shoreMolten = (1.0 - smoothstep(0.0, 0.22, abs(distMainRiver - 0.92))) * 0.45;
      float pulse = 0.90 + 0.10 * sin(t * 2.4 + wx * 1.1);

      vec3 lDeep = mix(uRiverDeep, vec3(0.28, 0.04, 0.38), wonder * 0.82);
      vec3 lMid = mix(uRiverShallow, vec3(0.92, 0.20, 0.78), wonder * 0.78);
      vec3 lCore = mix(uFoamColor, vec3(1.0, 0.74, 0.98), wonder * 0.74);
      vec3 lCrust = mix(vec3(0.20, 0.12, 0.13), vec3(0.10, 0.06, 0.18), wonder * 0.70);

      vec3 lavaCol = mix(lMid, lDeep, smoothstep(0.22, 0.64, cell));
      lavaCol = mix(lavaCol, lCrust, crust * 0.84);
      lavaCol = mix(lavaCol, lCore, clamp(crack * 0.88 + blister * 0.68 + plungePoolRing * 0.85 + shoreMolten, 0.0, 1.0));
      lavaCol *= (0.94 + 0.28 * max(uEmissiveStrength, 0.72) * pulse);

      vec3 outL = mix(bankColL, lavaCol, waterMask);
      float farHazeL = ( 1.0 - smoothstep( -15.5, -6.5, wz) );
      outL = mix(outL, uHazeColor, farHazeL * 0.58);
      float farAlphaL = smoothstep(-16.5, -9.8, wz);
      if (farAlphaL < 0.01) discard;
      gl_FragColor = vec4(outL, farAlphaL);
      return;
    }

    // 2d. Frostbite Glacier frozen turquoise mirror lake floor (uFluidMode == 3.0)
    if (uFluidMode > 2.5 && uFluidMode < 3.5) {
      float sn = sin(wx * 0.72 + cos(wz * 0.64) * 1.2) * 0.5 + 0.5;
      vec3 snowBank = mix(uBankMoss, uBankGrass, smoothstep(0.22, 0.82, sn));
      float shDist = min(abs(distMainRiver - 1.0), 1.0 - feederMask);
      snowBank = mix(snowBank, uBankStone, (1.0 - smoothstep(0.0, 0.34, shDist)) * 0.68);
      snowBank = mix(snowBank, snowBank * vec3(0.76, 0.80, 1.0), wonder * 0.42);
      snowBank *= mix(1.0, 0.84, ( 1.0 - smoothstep( -18.0, -2.0, wz) ));

      float gx = wx * 0.88;
      float gz = wz * 0.92;
      float crackA = 1.0 - abs(sin(gx * 1.7 + cos(gz * 1.9) * 0.85));
      float crackB = 1.0 - abs(cos(gx * 2.4 - sin(gz * 2.2) * 0.75));
      float crackC = sin((wx * 1.15 - wz * 0.85) * 1.4 + t * 0.35) * 0.5 + 0.5;
      float vein = smoothstep(0.82, 0.98, crackA * crackB);
      float diagCrack = smoothstep(0.88, 0.99, 1.0 - abs(sin((wx * 1.45 + wz * 1.12) * 2.2)));
      float sheen = smoothstep(0.50, 0.92, crackC);
      float depthIce = clamp(1.0 - distMainRiver * 0.8, 0.0, 1.0);
      vec3 iceCol = mix(uRiverShallow, mix(uRiverDeep, vec3(0.07, 0.25, 0.56), 0.38), smoothstep(0.10, 0.88, depthIce) * 0.78);
      iceCol = mix(iceCol, vec3(0.56, 0.93, 1.0), sheen * 0.28);
      vec3 auroraRef = mix(vec3(0.44, 0.98, 0.86), vec3(0.72, 0.56, 1.0), 0.5 + 0.5 * sin(wx * 0.36 + t * 0.42));
      iceCol += auroraRef * (0.18 + 0.18 * wonder) * sheen;
      // Subtle twinkling frost-crystal specular glints across mirror lake surface
      vec2 iCell = floor(vec2(wx * 2.2, wz * 2.2));
      vec2 iFrac = fract(vec2(wx * 2.2, wz * 2.2)) - 0.5;
      float iHash = fract(sin(dot(iCell, vec2(127.1, 311.7))) * 43758.5453);
      float iGlint = step(0.90, iHash) * (1.0 - smoothstep(0.03, 0.16, length(iFrac))) * (0.4 + 0.6 * sin(t * 4.2 + iHash * 6.2831));
      iceCol = mix(iceCol, uFoamColor, clamp(vein * 0.88 + diagCrack * 0.52 + iGlint * 0.95 + (1.0 - smoothstep(0.0, 0.22, abs(distMainRiver - 0.96))) * 0.62, 0.0, 0.95));
      iceCol += uRiverShallow * uEmissiveStrength * 0.22;

      vec3 outI = mix(snowBank, iceCol, waterMask);
      float farHazeI = ( 1.0 - smoothstep( -15.8, -6.0, wz) );
      outI = mix(outI, uHazeColor, farHazeI * 0.58);
      float farAlphaI = smoothstep(-17.0, -10.2, wz);
      if (farAlphaI < 0.01) discard;
      gl_FragColor = vec4(outI, farAlphaI);
      return;
    }

    // 2e. Starlight Whimsy panoramic cosmic nebula sea (uFluidMode == 4.0)
    if (uFluidMode > 3.5) {
      float nFlow = wx * 0.62 - t * 0.34;
      float ribbonA = sin(nFlow * 1.45 + wz * 0.92 + sin(wz * 0.72 + t * 0.22) * 1.55) * 0.5 + 0.5;
      float ribbonB = cos(nFlow * 2.15 - wz * 1.28 + cos(wx * 0.44 - t * 0.18) * 1.25) * 0.5 + 0.5;
      float silkWave = smoothstep(0.28, 0.88, ribbonA * 0.56 + ribbonB * 0.44);
      float goldRiver = smoothstep(0.74, 0.96, sin(nFlow * 2.9 + wz * 1.7 + sin(wx * 0.66) * 1.35) * 0.5 + 0.5);

      // Panoramic cosmic sea spanning the entire vista behind World 7's towers (zero flat muted bank!)
      vec3 seaBase = mix(vec3(0.06, 0.05, 0.24), vec3(0.22, 0.11, 0.46), silkWave);
      seaBase = mix(seaBase, vec3(0.72, 0.24, 0.72), smoothstep(0.38, 0.92, ribbonA) * 0.44);
      seaBase = mix(seaBase, vec3(0.20, 0.74, 0.92), smoothstep(0.46, 0.94, ribbonB) * 0.34);
      seaBase = mix(seaBase, vec3(1.0, 0.86, 0.48), goldRiver * 0.54);
      // Two scales of twinkling golden-white & cyan stars across the whole celestial sea
      vec2 sCell1 = floor(vec2((wx - t * 0.14) * 1.9, wz * 1.9));
      vec2 sFrac1 = fract(vec2((wx - t * 0.14) * 1.9, wz * 1.9)) - 0.5;
      float sHash1 = fract(sin(dot(sCell1, vec2(127.1, 311.7))) * 43758.5453);
      float sTwinkle1 = 0.40 + 0.60 * sin(t * 2.8 + sHash1 * 6.2831);
      float sDot1 = step(0.84, sHash1) * (1.0 - smoothstep(0.03, 0.15, length(sFrac1))) * sTwinkle1;
      vec2 sCell2 = floor(vec2((wx + t * 0.08) * 3.7, wz * 3.7));
      vec2 sFrac2 = fract(vec2((wx + t * 0.08) * 3.7, wz * 3.7)) - 0.5;
      float sHash2 = fract(sin(dot(sCell2, vec2(269.5, 183.3))) * 43758.5453);
      float sDot2 = step(0.91, sHash2) * (1.0 - smoothstep(0.02, 0.12, length(sFrac2))) * (0.45 + 0.55 * sin(t * 4.4 + sHash2 * 6.2831));
      seaBase += mix(vec3(0.72, 0.96, 1.0), vec3(1.0, 0.92, 0.66), sHash1) * sDot1 * 0.92;
      seaBase += vec3(1.0, 0.86, 0.98) * sDot2 * 0.72;
      seaBase *= mix(1.0, 0.80, ( 1.0 - smoothstep( -18.0, -2.0, wz) ));

      float depthR = clamp(1.0 - distMainRiver * 0.75, 0.0, 1.0);
      vec3 nebCol = mix(uRiverDeep, vec3(0.28, 0.13, 0.52), smoothstep(0.08, 0.72, depthR));
      nebCol = mix(nebCol, vec3(0.92, 0.30, 0.84), smoothstep(0.30, 0.86, ribbonA) * 0.62);
      nebCol = mix(nebCol, uRiverShallow, smoothstep(0.34, 0.88, ribbonB) * 0.56);
      nebCol = mix(nebCol, vec3(1.0, 0.88, 0.48), goldRiver * 0.92);
      nebCol += (vec3(0.78, 0.30, 0.88) * 0.16 + uRiverShallow * 0.16 + vec3(1.0, 0.90, 0.50) * goldRiver * 0.16) * uEmissiveStrength;
      nebCol += uFoamColor * sDot1 * 0.88;

      vec3 outN = mix(seaBase, nebCol, waterMask * 0.88);
      float farHazeN = ( 1.0 - smoothstep( -16.2, -6.5, wz) );
      outN = mix(outN, uHazeColor, farHazeN * 0.56);
      float farAlphaN = smoothstep(-17.2, -10.4, wz);
      if (farAlphaN < 0.01) discard;
      gl_FragColor = vec4(outN, farAlphaN);
      return;
    }

    // 3. Lush layered alpine canyon floor banks (mossy meadow + warm slate shore pebbles)
    float bankNoise = sin(wx * 0.65 + cos(wz * 0.55) * 1.4) * 0.5 + 0.5;
    float fineNoise = sin(wx * 2.3 - wz * 1.9) * cos(wx * 1.4 + wz * 2.7) * 0.5 + 0.5;
    vec3 bankCol = mix(uBankMoss, uBankGrass, smoothstep(0.2, 0.85, bankNoise));
    float shoreDist = min(abs(distMainRiver - 1.0), 1.0 - feederMask);
    float shoreBand = 1.0 - smoothstep(0.0, 0.34, shoreDist);
    bankCol = mix(bankCol, uBankStone, shoreBand * (0.58 + 0.22 * fineNoise));
    bankCol = mix(bankCol, bankCol * vec3(0.68, 0.66, 0.96), wonder * 0.55);
    bankCol *= mix(0.96, 0.78, ( 1.0 - smoothstep( -18.0, -2.0, wz) ));

    // 4. Shimmering turquoise river surface unified with Nano Banana waterfall_cascade.webp DNA!
    float flowX = wx * 1.65 - t * 1.45;
    float rip1 = sin(flowX * 2.2 + wz * 3.1 + sin(wz * 1.8 - t * 0.9));
    float rip2 = cos(flowX * 3.4 - wz * 2.6 + t * 1.65);
    float ripVal = clamp((rip1 * 0.55 + rip2 * 0.45) * 0.5 + 0.5, 0.0, 1.0);
    float deepFactor = clamp(1.0 - distMainRiver * 0.85, 0.0, 1.0);

    vec3 shallowCol = mix(uRiverShallow, vec3(0.12, 0.46, 0.76), wonder * 0.82);
    vec3 emeraldMid = mix(vec3(0.06, 0.54, 0.60), vec3(0.09, 0.22, 0.54), wonder * 0.84);
    vec3 deepCol = mix(uRiverDeep, vec3(0.07, 0.06, 0.30), wonder * 0.88);
    vec3 waterCol = mix(shallowCol, emeraldMid, smoothstep(0.08, 0.56, deepFactor));
    waterCol = mix(waterCol, deepCol, smoothstep(0.48, 0.96, deepFactor) * 0.68);

    // Subtle flowing NB cascade sheet blend along main gorge river & waterfall feeder corridors
    float riverWarp = sin(wx * 0.85 - t * 0.9) * 0.04;
    vec2 riverCascUv = vec2((wz - riverCenterZ) * 0.26 + 0.5 + riverWarp, wx * 0.16 - t * 0.26);
    vec2 feederCascUv = vec2(wx * 0.46 + riverWarp, wz * 0.36 + t * 0.52);
    vec3 riverCascCol = texture2D(uCascadeTex, riverCascUv).rgb;
    vec3 feederCascCol = texture2D(uCascadeTex, feederCascUv).rgb;
    vec3 unifiedCasc = mix(riverCascCol, feederCascCol, clamp(feederMask * 0.72, 0.0, 0.72));
    float riverCascLuma = dot(unifiedCasc, vec3(0.2126, 0.7152, 0.0722));
    vec3 gradedRiverCasc = mix(unifiedCasc * vec3(0.84, 1.06, 1.08), unifiedCasc * vec3(0.58, 0.74, 1.16), wonder * 0.82);
    waterCol = mix(waterCol, mix(waterCol, gradedRiverCasc, 0.62), (0.36 + 0.18 * feederMask) * uHasCascadeTex);

    float ripCube = ripVal * ripVal * ripVal;
    waterCol += mix(vec3(0.08, 0.36, 0.46), vec3(0.24, 0.72, 0.96), wonder * 0.75) * ripCube * 0.50;

    // Layered animated river caustics (surface shimmer + refracted secondary current lattice!)
    vec3 viewDir = normalize(cameraPosition - vWorldPos);
    float cBandA = 1.0 - abs(sin(flowX * 2.8 + wz * 2.2 + sin(wz * 2.6 - t * 1.8) * 0.75));
    float cBandB = 1.0 - abs(sin(flowX * 1.9 - wz * 3.1 + cos(wx * 1.4 + t * 2.1) * 0.65));
    float riverCaustic = smoothstep(0.52, 0.92, cBandA * cBandB);
    float deepFlowX = (wx - viewDir.x * 0.22) * 1.35 - t * 1.05;
    float rDeepR = smoothstep(0.58, 0.94, (1.0 - abs(sin((deepFlowX + 0.028) * 3.1 - wz * 2.5 + t * 1.4))) * (1.0 - abs(cos((deepFlowX + 0.028) * 2.2 + wz * 3.4 - t * 1.7))));
    float rDeepG = smoothstep(0.58, 0.94, (1.0 - abs(sin(deepFlowX * 3.1 - wz * 2.5 + t * 1.4))) * (1.0 - abs(cos(deepFlowX * 2.2 + wz * 3.4 - t * 1.7))));
    float rDeepB = smoothstep(0.58, 0.94, (1.0 - abs(sin((deepFlowX - 0.028) * 3.1 - wz * 2.5 + t * 1.4))) * (1.0 - abs(cos((deepFlowX - 0.028) * 2.2 + wz * 3.4 - t * 1.7))));
    vec3 riverCausticDeep = vec3(rDeepR, rDeepG, rDeepB) * smoothstep(0.15, 0.85, deepFactor);
    float causticBoost = 0.40 + 0.54 * plungeCausticMask;
    vec3 riverCausticCol = mix(vec3(0.24, 0.84, 0.96), vec3(0.46, 0.86, 1.0), wonder * 0.75);
    waterCol += riverCausticCol * (riverCaustic * causticBoost) + riverCausticDeep * riverCausticCol * 0.34;

    // Grazing Fresnel sky sheen & multi-band aurora reflection across canyon river bends
    float rf = 1.0 - clamp(viewDir.y, 0.0, 1.0);
    float riverFresnel = rf * rf;
    if (wonder > 0.002) {
      float rBandA = 0.5 + 0.5 * sin(wx * 0.68 - t * 1.15 + wz * 0.52 + ripVal * 1.6);
      float rBandB = 0.5 + 0.5 * cos(wx * 1.25 + t * 0.92 - wz * 0.85);
      vec3 rEmerCyan = mix(vec3(0.16, 0.96, 0.82), vec3(0.22, 0.86, 1.0), rBandB);
      vec3 riverIrid = mix(rEmerCyan, vec3(0.88, 0.34, 0.98), smoothstep(0.22, 0.78, rBandA));
      float rGoldFlecks = smoothstep(0.80, 0.96, ripVal) * (0.45 + 0.55 * rBandB);
      riverIrid = mix(riverIrid, vec3(1.0, 0.88, 0.48), rGoldFlecks * 0.48);
      waterCol += riverIrid * (0.24 + 0.38 * ripVal) * (0.48 + 0.52 * riverFresnel) * wonder;
    }

    // Smooth cel-ribbon sun glints, crisp mood-tinted specular sparkles & foamy rapids along banks & plunge pools
    float celRibbon = smoothstep(0.64, 0.85, ripVal);
    float sunSparkle = smoothstep(0.82, 0.96, ripVal) * (0.50 + 0.50 * riverFresnel);
    vec3 dayRiverSparkle = mix(vec3(0.90, 0.99, 1.0), uSunTint, 0.38);
    vec3 sparkleCol = mix(dayRiverSparkle, vec3(0.84, 0.94, 1.0), wonder);
    waterCol += sparkleCol * (celRibbon * 0.38 + sunSparkle * 0.64 + plungeCausticMask * 0.18 * (0.5 + 0.5 * ripVal));

    float foamEdgeWave = sin(wx * 4.6 - t * 3.6 + wz * 2.2) * 0.048
                       + cos(wx * 9.2 + t * 2.8 - wz * 4.1) * 0.022;
    float bankFoamLace = 0.64 + 0.36 * sin(wx * 11.5 - t * 4.2 + wz * 6.0);
    float brokenCluster = smoothstep(0.28, 0.85, bankFoamLace * 0.72 + fineNoise * 0.36);
    float foamEdge = (1.0 - smoothstep(0.0, 0.18 + foamEdgeWave, abs(distMainRiver - 0.94))) * (0.60 + 0.20 * ripVal) * brokenCluster;
    float feederShoreEdge = smoothstep(0.16, 0.44, feederMask) * (1.0 - smoothstep(0.55, 0.92, feederMask))
                          * (0.42 + 0.38 * sin(wz * 10.0 + t * 5.2 + wx * 3.5)) * brokenCluster;
    float riverJunctionFoam = feederMask * (1.0 - smoothstep(0.65, 1.15, distMainRiver)) * (0.42 + 0.28 * ripVal);
    float cascadeRapidsFoam = smoothstep(0.42, 0.78, riverCascLuma) * uHasCascadeTex * (0.28 + 0.34 * feederMask);
    float plungeFoam = max(
      max(feederMask * smoothstep(-2.8, -0.8, wz) * (0.42 + 0.26 * ripVal), plungePoolRing),
      max(max(feederShoreEdge * 0.72, riverJunctionFoam), cascadeRapidsFoam)
    );
    vec3 foamCol = mix(uFoamColor, vec3(0.46, 0.68, 0.98), wonder * 0.78);
    waterCol = mix(waterCol, foamCol, clamp(max(foamEdge, plungeFoam), 0.0, mix(0.90, 0.66, wonder)));

    // Subtle sky reflection sheen (suppressed for emissive lava/cloud sea)
    waterCol = mix(waterCol, uSkyColor, (0.14 + 0.12 * riverFresnel) * (1.0 - step(0.5, uFluidMode) * 0.7));
    if (uEmissiveStrength > 0.001) {
      waterCol += mix(uRiverDeep, uFoamColor, smoothstep(0.45, 0.95, ripVal)) * uEmissiveStrength * 0.32;
    }

    vec3 col = mix(bankCol, waterCol, waterMask);

    // 5. Smooth atmospheric canyon mist + soft alpha feather with depthWrite: true
    float farHaze = ( 1.0 - smoothstep( -15.5, -6.5, wz) );
    col = mix(col, uHazeColor, farHaze * 0.55);
    float farAlpha = smoothstep(-16.5, -9.8, wz);
    if (farAlpha < 0.01) discard;

    gl_FragColor = vec4(col, farAlpha);
  }
`;

/**
 * Continuous shimmering misty alpine river gorge floor (`Z = -0.6..-22.0`)
 * connecting every foreground floor-gap waterfall into a winding canyon river
 * between verdant terraced banks (1 draw call, ~672 tris, depthWrite: true for DoF/haze).
 */
export function createValleyRiverMesh(
  width: number,
  depth = 22.0,
  gapCentersX: number[] = [],
  fluidConfig?: FluidVisualConfig
): THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial> {
  const safeW = Math.max(12, width);
  const safeD = Math.max(4, depth);
  const fKind: FluidKind = fluidConfig?.kind ?? 'water';
  const fMode = FLUID_MODE_FLOAT[fKind] ?? 0.0;
  const geo = new THREE.PlaneGeometry(safeW, safeD, 1, 1);
  geo.rotateX(-Math.PI * 0.5);

  const gapXs = new Array<number>(MAX_FLUID_GAPS).fill(0);
  const gapCount = Math.min(MAX_FLUID_GAPS, gapCentersX.length);
  for (let i = 0; i < gapCount; i++) {
    gapXs[i] = gapCentersX[i];
  }

  const mat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: true,
    side: THREE.FrontSide,
    uniforms: {
      uTime: { value: 0 },
      uRiverShallow: { value: new THREE.Color(fluidConfig?.shallow ?? '#22BAE8') },
      uRiverDeep: { value: new THREE.Color(fluidConfig?.deep ?? '#0C65A0') },
      uBankGrass: { value: new THREE.Color(fluidConfig?.bankPrimary ?? '#57B03A') },
      uBankMoss: { value: new THREE.Color(fluidConfig?.bankSecondary ?? '#3B8B38') },
      uBankStone: { value: new THREE.Color(fluidConfig?.bankShore ?? '#7C848E') },
      uFoamColor: { value: new THREE.Color(fluidConfig?.foam ?? '#EFFBFF') },
      uHazeColor: { value: new THREE.Color(fluidConfig?.haze ?? '#ACD8F8') },
      uSkyColor: { value: new THREE.Color(fluidConfig?.haze ?? '#6AC4FA') },
      uSunTint: { value: new THREE.Color('#FFF1CC') },
      uWonderMix: { value: 0.0 },
      uFluidMode: { value: fMode },
      uEmissiveStrength: { value: fluidConfig?.emissiveStrength ?? 0.0 },
      uGapCount: { value: gapCount },
      uGapXs: { value: gapXs },
      uCascadeTex: { value: null as THREE.Texture | null },
      uHasCascadeTex: { value: 0.0 },
      uInteractionFieldTex: { value: sharedInteractionField.texture },
      uInteractionOrigin: { value: sharedInteractionField.originUniform },
    },
    vertexShader: VALLEY_RIVER_VERTEX_SHADER,
    fragmentShader: VALLEY_RIVER_FRAGMENT_SHADER,
  });

  if (fMode === 0.0) {
    const cascade = acquireCascadeTexture(mat);
    mat.uniforms.uCascadeTex.value = cascade.texture;
    mat.uniforms.uHasCascadeTex.value = cascade.loaded ? 1.0 : 0.0;
  }

  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = 'ValleyRiverGorgeFloor';
  mesh.castShadow = false;
  mesh.receiveShadow = false;
  mesh.renderOrder = 1;
  mesh.userData = { isWaterMesh: true, isValleyFloor: true, excludeFromAO: true };
  return mesh;
}

const WATER_TIME_WRAP_SEC = 3600;

export function updateWaterTime(meshes: THREE.Object3D[] | null | undefined, t: number): void {
  if (!Array.isArray(meshes)) return;
  const rawTime = Number.isFinite(t) ? t : 0;
  const time = ((rawTime % WATER_TIME_WRAP_SEC) + WATER_TIME_WRAP_SEC) % WATER_TIME_WRAP_SEC;
  for (let i = 0; i < meshes.length; i++) {
    const item = meshes[i] as any;
    if (!item) continue;
    const mat = item.material;
    if (mat && mat.uniforms) {
      if (mat.uniforms.uTime && Math.abs(mat.uniforms.uTime.value - time) > 1e-6) {
        mat.uniforms.uTime.value = time;
      }
      if (mat.uniforms.uRainbowStrength && typeof item.userData?.rainbowStrength === 'number') {
        const rb = Math.max(0, Math.min(1.5, item.userData.rainbowStrength));
        if (Math.abs(mat.uniforms.uRainbowStrength.value - rb) > 1e-6) {
          mat.uniforms.uRainbowStrength.value = rb;
        }
      }
    } else if (typeof item.traverse === 'function') {
      item.traverse((child: any) => {
        if (child.isMesh && child.material?.uniforms) {
          if (child.material.uniforms.uTime && Math.abs(child.material.uniforms.uTime.value - time) > 1e-6) {
            child.material.uniforms.uTime.value = time;
          }
          if (child.material.uniforms.uRainbowStrength && typeof child.userData?.rainbowStrength === 'number') {
            const rb = Math.max(0, Math.min(1.5, child.userData.rainbowStrength));
            if (Math.abs(child.material.uniforms.uRainbowStrength.value - rb) > 1e-6) {
              child.material.uniforms.uRainbowStrength.value = rb;
            }
          }
        }
      });
    }
  }
}
