// Lazy-loaded WebGL2 M15 backend for Fletch (zero static imports).

const GLSL_FS = `#version 300 es
precision mediump float;
in vec2 v_uv;
in vec4 v_col;
uniform sampler2D u_tex;
out vec4 o_col;
void main() {
  o_col = texture(u_tex, v_uv) * v_col;
}`;

function createGlShaderBatchCompiler(gl) {
  const vsCache = new Map();
  const fsCache = new Map();
  const getShader = (type, src) => {
    const cache = type === gl.VERTEX_SHADER ? vsCache : fsCache;
    let sh = cache.get(src);
    if (!sh) {
      sh = gl.createShader(type);
      gl.shaderSource(sh, src);
      gl.compileShader(sh);
      cache.set(src, sh);
    }
    return sh;
  };
  return {
    // Issue all compileShader + attachShader + linkProgram calls first so ANGLE/WebKit/Chrome
    // can compile and link shaders in parallel across worker threads before we query LINK_STATUS.
    linkBatch(specs) {
      const progs = new Array(specs.length);
      for (let i = 0; i < specs.length; i++) {
        const [vsSrc, fsSrc] = specs[i];
        const vs = getShader(gl.VERTEX_SHADER, vsSrc);
        const fs = getShader(gl.FRAGMENT_SHADER, fsSrc);
        const prog = gl.createProgram();
        gl.attachShader(prog, vs);
        gl.attachShader(prog, fs);
        gl.linkProgram(prog);
        progs[i] = prog;
      }
      for (let i = 0; i < progs.length; i++) {
        const prog = progs[i];
        if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
          const [vsSrc, fsSrc] = specs[i];
          const vs = vsCache.get(vsSrc);
          const fs = fsCache.get(fsSrc);
          const vsLog = vs && !gl.getShaderParameter(vs, gl.COMPILE_STATUS) ? gl.getShaderInfoLog(vs) : "";
          const fsLog = fs && !gl.getShaderParameter(fs, gl.COMPILE_STATUS) ? gl.getShaderInfoLog(fs) : "";
          const pLog = gl.getProgramInfoLog(prog) || "";
          for (let j = 0; j < progs.length; j++) {
            if (progs[j]) gl.deleteProgram(progs[j]);
          }
          throw new Error(vsLog || fsLog || pLog || "WebGL2 program link failed");
        }
      }
      return progs;
    },
    dispose() {
      for (const sh of vsCache.values()) gl.deleteShader(sh);
      for (const sh of fsCache.values()) gl.deleteShader(sh);
      vsCache.clear();
      fsCache.clear();
    },
  };
}

function compileGlProgram(gl, vsSrc, fsSrc) {
  let vs = null;
  let fs = null;
  let prog = null;
  try {
    vs = gl.createShader(gl.VERTEX_SHADER);
    gl.shaderSource(vs, vsSrc); gl.compileShader(vs);
    fs = gl.createShader(gl.FRAGMENT_SHADER);
    gl.shaderSource(fs, fsSrc); gl.compileShader(fs);
    prog = gl.createProgram();
    gl.attachShader(prog, vs); gl.attachShader(prog, fs); gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
      const vsLog = !gl.getShaderParameter(vs, gl.COMPILE_STATUS) ? gl.getShaderInfoLog(vs) : "";
      const fsLog = !gl.getShaderParameter(fs, gl.COMPILE_STATUS) ? gl.getShaderInfoLog(fs) : "";
      const log = vsLog || fsLog || gl.getProgramInfoLog(prog);
      gl.deleteProgram(prog);
      prog = null;
      throw new Error(log);
    }
    return prog;
  } finally {
    if (vs) gl.deleteShader(vs);
    if (fs) gl.deleteShader(fs);
  }
}

const GLSL_M15_SKY_HELPER = `
vec3 evalSkyRgb(vec3 dir, vec4 skyZenith, vec4 skyHorizon, vec4 skyGround, vec4 sunDirIbl, float hdrMax) {
  float dl = length(dir);
  vec3 d = (dl > 1e-8) ? (dir / dl) : vec3(0.0);
  float up = clamp(d.y, 0.0, 1.0);
  float dn = clamp(-d.y, 0.0, 1.0);
  float mid = 1.0 - up - dn;
  vec3 col = skyHorizon.xyz * mid + skyZenith.xyz * up + skyGround.xyz * dn;
  float sunGlow = sunDirIbl.w;
  if (sunGlow > 0.0) {
    float sl = length(sunDirIbl.xyz);
    vec3 sdir = (sl > 1e-8) ? (sunDirIbl.xyz / sl) : vec3(0.0, 1.0, 0.0);
    float sd = max(dot(d, sdir), 0.0);
    float g2 = sd * sd;
    float g8 = g2 * g2 * g2 * g2;
    float g32 = g8 * g8 * g8 * g8;
    col += vec3(1.0, 0.96, 0.85) * (g32 * sunGlow);
  }
  return clamp(col, 0.0, hdrMax);
}
`;

const GLSL_M15_VS_SHADOW = `#version 300 es
precision highp float;
layout(location=0) in vec3 a_pos;
layout(std140) uniform EnvBlock { vec4 u_env[9]; };
void main() {
  mat4 lvp = mat4(u_env[0], u_env[1], u_env[2], u_env[3]);
  vec4 lc = lvp * vec4(a_pos, 1.0);
  lc.z = lc.z * 2.0 - lc.w;
  gl_Position = lc;
}`;

const GLSL_M15_VS_SHADOW_INST = `#version 300 es
precision highp float;
layout(location=0) in vec3 a_pos;
layout(location=4) in vec4 a_mx;
layout(location=5) in vec4 a_my;
layout(location=6) in vec4 a_mz;
layout(location=7) in vec4 a_mw;
layout(location=8) in vec4 a_tint;
layout(std140) uniform EnvBlock { vec4 u_env[9]; };
void main() {
  mat4 modm = mat4(a_mx, a_my, a_mz, a_mw);
  mat4 lvp = mat4(u_env[0], u_env[1], u_env[2], u_env[3]);
  vec4 lc = lvp * (modm * vec4(a_pos, 1.0));
  lc.z = lc.z * 2.0 - lc.w;
  gl_Position = lc;
}`;

const GLSL_M15_VS_SHADOW_SKIN_INST = `#version 300 es
precision highp float;
layout(location=0) in vec3 a_pos;
layout(location=4) in vec4 a_mx;
layout(location=5) in vec4 a_my;
layout(location=6) in vec4 a_mz;
layout(location=7) in vec4 a_mw;
layout(location=8) in vec4 a_tint;
layout(location=10) in uvec4 a_joints;
layout(location=11) in vec4 a_weights;
layout(std140) uniform EnvBlock { vec4 u_env[9]; };
layout(std140) uniform SkinBones { vec4 bone_cols[256]; };
void main() {
  vec3 lp = a_pos;
  float wsum = a_weights.x + a_weights.y + a_weights.z + a_weights.w;
  if (wsum > 1e-6) {
    uint j0 = min(a_joints.x, 63u) * 4u;
    uint j1 = min(a_joints.y, 63u) * 4u;
    uint j2 = min(a_joints.z, 63u) * 4u;
    uint j3 = min(a_joints.w, 63u) * 4u;
    vec3 c0 = bone_cols[j0].xyz * a_weights.x + bone_cols[j1].xyz * a_weights.y + bone_cols[j2].xyz * a_weights.z + bone_cols[j3].xyz * a_weights.w;
    vec3 c1 = bone_cols[j0+1u].xyz * a_weights.x + bone_cols[j1+1u].xyz * a_weights.y + bone_cols[j2+1u].xyz * a_weights.z + bone_cols[j3+1u].xyz * a_weights.w;
    vec3 c2 = bone_cols[j0+2u].xyz * a_weights.x + bone_cols[j1+2u].xyz * a_weights.y + bone_cols[j2+2u].xyz * a_weights.z + bone_cols[j3+2u].xyz * a_weights.w;
    vec3 c3 = bone_cols[j0+3u].xyz * a_weights.x + bone_cols[j1+3u].xyz * a_weights.y + bone_cols[j2+3u].xyz * a_weights.z + bone_cols[j3+3u].xyz * a_weights.w;
    lp = c0 * lp.x + c1 * lp.y + c2 * lp.z + c3;
  }
  mat4 modm = mat4(a_mx, a_my, a_mz, a_mw);
  mat4 lvp = mat4(u_env[0], u_env[1], u_env[2], u_env[3]);
  vec4 lc = lvp * (modm * vec4(lp, 1.0));
  lc.z = lc.z * 2.0 - lc.w;
  gl_Position = lc;
}`;

const GLSL_M15_FS_SHADOW = `#version 300 es
precision mediump float;
out vec4 o_col;
void main() { o_col = vec4(1.0); }`;

const GLSL_M15_VS_3D_BODY = `
layout(std140) uniform U3DBlock { vec4 u_data[25]; };
layout(std140) uniform EnvBlock { vec4 u_env[9]; };
layout(std140) uniform Ext3DBlock { vec4 u_ext[60]; };
uniform float u_flip_y;
bool extIsActive() {
  return u_ext[0].x > 0.5 || u_ext[0].y > 0.0 || u_ext[0].w > 0.0
    || (u_ext[59].x + u_ext[59].y + u_ext[59].z) > 0.0
    || u_ext[2].w > 0.5 || u_ext[10].x > 0.5
    || u_ext[9].x > 0.5 || u_ext[9].z > 0.0;
}
out vec3 v_wpos;
out vec3 v_wnrm;
out vec2 v_uv;
out vec3 v_other;
out vec3 v_dir0;
out vec3 v_base_rgb;
out float v_alpha;
vec3 evalLight(vec3 wpos, vec3 nn, vec3 vdir, vec3 baseRgb, float diffFactor, vec3 specTint, float shininess, float matSpec, vec4 pk, vec4 dr, vec4 ci, vec4 cp) {
  int kind = int(pk.w + 0.5);
  if (kind == 0) return vec3(0.0);
  vec3 lvec = vec3(0.0);
  float atten = 0.0;
  if (kind == 1) {
    float ll = length(dr.xyz);
    lvec = (ll > 1e-8) ? (dr.xyz / ll) : vec3(0.0);
    atten = 1.0;
  } else {
    vec3 toL = pk.xyz - wpos;
    float dist = length(toL);
    if (dist <= 0.0001) return vec3(0.0);
    lvec = toL / dist;
    float norm = (dr.w > 0.001) ? clamp(1.0 - dist / dr.w, 0.0, 1.0) : 1.0;
    float dAtt = (norm * norm) / (1.0 + 0.09 * dist + 0.032 * dist * dist);
    if (kind == 3) {
      float al = length(dr.xyz);
      vec3 axis = (al > 1e-8) ? (dr.xyz / al) : vec3(0.0);
      float ct = dot(-lvec, axis);
      float span = max(cp.x - cp.y, 0.0001);
      atten = dAtt * clamp((ct - cp.y) / span, 0.0, 1.0);
    } else {
      atten = dAtt;
    }
  }
  if (atten <= 0.0) return vec3(0.0);
  float ndl = max(dot(nn, lvec), 0.0);
  float spec = 0.0;
  if (ndl > 0.0 && matSpec > 0.0) {
    vec3 hv = lvec + vdir;
    float hl = length(hv);
    vec3 hn = (hl > 1e-8) ? (hv / hl) : vec3(0.0);
    float ndh = max(dot(nn, hn), 0.0);
    if (ndh > 0.0) spec = pow(ndh, shininess) * matSpec;
  }
  return (baseRgb * diffFactor * ndl + specTint * spec) * ci.xyz * (max(ci.w, 0.0) * atten);
}
vec3 srgbToLin3Vs(vec3 c) {
  vec3 cl = clamp(c, 0.0, 1.0);
  return mix(cl / 12.92, pow((cl + vec3(0.055)) / 1.055, vec3(2.4)), step(vec3(0.04045), cl));
}
void shadeVert(vec3 wpos, vec3 n, vec2 uv, vec4 vcol) {
  mat4 mvp = mat4(u_data[0], u_data[1], u_data[2], u_data[3]);
  vec4 clip = mvp * vec4(wpos, 1.0);
  clip.z = clip.z * 2.0 - clip.w;
  clip.y *= u_flip_y;
  gl_Position = clip;
  v_wpos = wpos;
  float nl = length(n);
  vec3 nn = (nl > 1e-8) ? (n / nl) : vec3(0.0);
  v_wnrm = nn;
  v_uv = uv;
  vec3 vd = u_data[4].xyz - wpos;
  float vl = length(vd);
  vec3 vdir = (vl > 1e-8) ? (vd / vl) : vec3(0.0);
  vec3 baseRgb = vcol.rgb * u_data[6].rgb;
  float baseA = vcol.a * u_data[6].a;
  float metal = clamp(u_data[7].x, 0.0, 1.0);
  float sm = clamp(1.0 - u_data[7].y, 0.0, 1.0);
  float shininess = 4.0 + 124.0 * sm * sm;
  float diffFactor = 1.0 - 0.5 * metal;
  int vsPbrFlags = int(u_data[4].w + 0.5);
  if (vsPbrFlags != 0 || extIsActive()) {
    v_other = vec3(0.0);
    v_dir0 = vec3(0.0);
  } else {
    bool vHdr = (u_data[24].w > 0.5);
    vec3 vBase = vHdr ? srgbToLin3Vs(baseRgb) : baseRgb;
    vec3 vEm = vHdr ? srgbToLin3Vs(u_data[8].rgb) : u_data[8].rgb;
    vec3 specTint = vec3(1.0) + (vBase - vec3(1.0)) * metal;
    vec3 other = vBase * (u_data[5].rgb * u_data[5].w);
    vec3 dir0 = evalLight(wpos, nn, vdir, vBase, diffFactor, specTint, shininess, u_data[7].z, u_data[9], u_data[10], u_data[11], u_data[12]);
    for (int i = 1; i < 4; i++) {
      int b = 9 + i * 4;
      other += evalLight(wpos, nn, vdir, vBase, diffFactor, specTint, shininess, u_data[7].z, u_data[b], u_data[b+1], u_data[b+2], u_data[b+3]);
    }
    other += vEm * u_data[7].w;
    if (u_env[4].x < 0.5) {
      vec3 sum = other + dir0;
      float hdrMaxV = vHdr ? 65504.0 : 1.0;
      v_other = ((u_env[5].w > 0.5 && u_env[6].w > 0.0) || vHdr) ? sum : clamp(sum, 0.0, hdrMaxV);
      v_dir0 = vec3(0.0);
    } else {
      v_other = other;
      v_dir0 = dir0;
    }
  }
  v_base_rgb = baseRgb;
  v_alpha = clamp(baseA, 0.0, 1.0);
}`;

const GLSL_M15_VS_3D = `#version 300 es
precision highp float;
layout(location=0) in vec3 a_pos;
layout(location=1) in vec3 a_nrm;
layout(location=2) in vec2 a_uv;
layout(location=3) in vec4 a_col;
` + GLSL_M15_VS_3D_BODY + `
void main() { shadeVert(a_pos, a_nrm, a_uv, a_col); }`;

const GLSL_M15_VS_3D_INST = `#version 300 es
precision highp float;
layout(location=0) in vec3 a_pos;
layout(location=1) in vec3 a_nrm;
layout(location=2) in vec2 a_uv;
layout(location=3) in vec4 a_col;
layout(location=4) in vec4 a_mx;
layout(location=5) in vec4 a_my;
layout(location=6) in vec4 a_mz;
layout(location=7) in vec4 a_mw;
layout(location=8) in vec4 a_tint;
` + GLSL_M15_VS_3D_BODY + `
void main() {
  mat4 modm = mat4(a_mx, a_my, a_mz, a_mw);
  vec3 wpos = (modm * vec4(a_pos, 1.0)).xyz;
  vec3 c0 = a_mx.xyz; vec3 c1 = a_my.xyz; vec3 c2 = a_mz.xyz;
  vec3 cof0 = cross(c1, c2); vec3 cof1 = cross(c2, c0); vec3 cof2 = cross(c0, c1);
  vec3 wn = cof0 * a_nrm.x + cof1 * a_nrm.y + cof2 * a_nrm.z;
  if (dot(c0, cof0) < 0.0) wn = -wn;
  shadeVert(wpos, wn, a_uv, a_col * a_tint);
}`;

const GLSL_M15_VS_3D_SKIN_INST = `#version 300 es
precision highp float;
layout(location=0) in vec3 a_pos;
layout(location=1) in vec3 a_nrm;
layout(location=2) in vec2 a_uv;
layout(location=3) in vec4 a_col;
layout(location=4) in vec4 a_mx;
layout(location=5) in vec4 a_my;
layout(location=6) in vec4 a_mz;
layout(location=7) in vec4 a_mw;
layout(location=8) in vec4 a_tint;
layout(location=10) in uvec4 a_joints;
layout(location=11) in vec4 a_weights;
layout(std140) uniform SkinBones { vec4 bone_cols[256]; };
` + GLSL_M15_VS_3D_BODY + `
void main() {
  vec3 lp = a_pos;
  vec3 ln = a_nrm;
  float wsum = a_weights.x + a_weights.y + a_weights.z + a_weights.w;
  if (wsum > 1e-6) {
    uint j0 = min(a_joints.x, 63u) * 4u;
    uint j1 = min(a_joints.y, 63u) * 4u;
    uint j2 = min(a_joints.z, 63u) * 4u;
    uint j3 = min(a_joints.w, 63u) * 4u;
    vec3 c0 = bone_cols[j0].xyz * a_weights.x + bone_cols[j1].xyz * a_weights.y + bone_cols[j2].xyz * a_weights.z + bone_cols[j3].xyz * a_weights.w;
    vec3 c1 = bone_cols[j0+1u].xyz * a_weights.x + bone_cols[j1+1u].xyz * a_weights.y + bone_cols[j2+1u].xyz * a_weights.z + bone_cols[j3+1u].xyz * a_weights.w;
    vec3 c2 = bone_cols[j0+2u].xyz * a_weights.x + bone_cols[j1+2u].xyz * a_weights.y + bone_cols[j2+2u].xyz * a_weights.z + bone_cols[j3+2u].xyz * a_weights.w;
    vec3 c3 = bone_cols[j0+3u].xyz * a_weights.x + bone_cols[j1+3u].xyz * a_weights.y + bone_cols[j2+3u].xyz * a_weights.z + bone_cols[j3+3u].xyz * a_weights.w;
    lp = c0 * lp.x + c1 * lp.y + c2 * lp.z + c3;
    vec3 cof0 = cross(c1, c2);
    vec3 cof1 = cross(c2, c0);
    vec3 cof2 = cross(c0, c1);
    float det = dot(c0, cof0);
    vec3 sn = cof0 * ln.x + cof1 * ln.y + cof2 * ln.z;
    if (det < 0.0) sn = -sn;
    float snl = length(sn);
    if (snl > 1e-6) ln = sn / snl;
  }
  mat4 modm = mat4(a_mx, a_my, a_mz, a_mw);
  vec3 wpos = (modm * vec4(lp, 1.0)).xyz;
  vec3 mc0 = a_mx.xyz; vec3 mc1 = a_my.xyz; vec3 mc2 = a_mz.xyz;
  vec3 mcof0 = cross(mc1, mc2); vec3 mcof1 = cross(mc2, mc0); vec3 mcof2 = cross(mc0, mc1);
  vec3 wn = mcof0 * ln.x + mcof1 * ln.y + mcof2 * ln.z;
  if (dot(mc0, mcof0) < 0.0) wn = -wn;
  shadeVert(wpos, wn, a_uv, a_col * a_tint);
}`;

const GLSL_M15_FS_3D = `#version 300 es
precision highp float;
in vec3 v_wpos;
in vec3 v_wnrm;
in vec2 v_uv;
in vec3 v_other;
in vec3 v_dir0;
in vec3 v_base_rgb;
in float v_alpha;
layout(std140) uniform U3DBlock { vec4 u_data[25]; };
layout(std140) uniform EnvBlock { vec4 u_env[9]; };
layout(std140) uniform Ext3DBlock { vec4 u_ext[60]; };
uniform sampler2D u_tex;
uniform sampler2D u_shadow_tex;
uniform sampler2D u_normal_tex;
uniform sampler2D u_mr_tex;
uniform sampler2D u_em_tex;
uniform sampler2D u_env_tex;
out vec4 o_col;
vec3 sampleEnvEquirectGl(vec3 dir, float rough, float maxRgb) {
  float dl = length(dir);
  vec3 d = (dl > 1e-8) ? (dir / dl) : vec3(0.0, 1.0, 0.0);
  float u = atan(d.z, d.x) * 0.15915494 + 0.5;
  u = u - floor(u);
  float v = acos(clamp(d.y, -1.0, 1.0)) * 0.31830989;
  ivec2 esz = textureSize(u_env_tex, 0);
  float maxLod = floor(log2(max(float(max(esz.x, esz.y)), 1.0)));
  float lod = clamp(rough, 0.0, 1.0) * maxLod;
  return clamp(textureLod(u_env_tex, vec2(u, v), lod).rgb, 0.0, maxRgb);
}
` + GLSL_M15_SKY_HELPER + `
vec3 evalLightFs(vec3 wpos, vec3 nn, vec3 vdir, vec3 baseRgb, float diffFactor, vec3 specTint, float shininess, float matSpec, vec4 pk, vec4 dr, vec4 ci, vec4 cp) {
  int kind = int(pk.w + 0.5);
  if (kind == 0) return vec3(0.0);
  vec3 lvec = vec3(0.0);
  float atten = 0.0;
  if (kind == 1) {
    float ll = length(dr.xyz);
    lvec = (ll > 1e-8) ? (dr.xyz / ll) : vec3(0.0);
    atten = 1.0;
  } else {
    vec3 toL = pk.xyz - wpos;
    float dist = length(toL);
    if (dist <= 0.0001) return vec3(0.0);
    lvec = toL / dist;
    float norm = (dr.w > 0.001) ? clamp(1.0 - dist / dr.w, 0.0, 1.0) : 1.0;
    float dAtt = (norm * norm) / (1.0 + 0.09 * dist + 0.032 * dist * dist);
    if (kind == 3) {
      float al = length(dr.xyz);
      vec3 axis = (al > 1e-8) ? (dr.xyz / al) : vec3(0.0);
      float ct = dot(-lvec, axis);
      float span = max(cp.x - cp.y, 0.0001);
      atten = dAtt * clamp((ct - cp.y) / span, 0.0, 1.0);
    } else {
      atten = dAtt;
    }
  }
  if (atten <= 0.0) return vec3(0.0);
  float ndl = max(dot(nn, lvec), 0.0);
  float spec = 0.0;
  if (ndl > 0.0 && matSpec > 0.0) {
    vec3 hv = lvec + vdir;
    float hl = length(hv);
    vec3 hn = (hl > 1e-8) ? (hv / hl) : vec3(0.0);
    float ndh = max(dot(nn, hn), 0.0);
    if (ndh > 0.0) spec = pow(ndh, shininess) * matSpec;
  }
  return (baseRgb * diffFactor * ndl + specTint * spec) * ci.xyz * (max(ci.w, 0.0) * atten);
}
bool extIsActiveFs() {
  return u_ext[0].x > 0.5 || u_ext[0].y > 0.0 || u_ext[0].w > 0.0
    || (u_ext[59].x + u_ext[59].y + u_ext[59].z) > 0.0
    || u_ext[2].w > 0.5 || u_ext[10].x > 0.5
    || u_ext[9].x > 0.5 || u_ext[9].z > 0.0;
}
float ggxNdf(float ndh, float a2) {
  float d = ndh * ndh * (a2 - 1.0) + 1.0;
  return a2 / max(3.14159265 * d * d, 1e-6);
}
float smithGgx(float ndv, float ndl, float k) {
  return (ndv / max(ndv * (1.0 - k) + k, 1e-6)) * (ndl / max(ndl * (1.0 - k) + k, 1e-6));
}
vec3 srgbToLin3(vec3 c) {
  vec3 cl = clamp(c, 0.0, 1.0);
  return mix(cl / 12.92, pow((cl + vec3(0.055)) / 1.055, vec3(2.4)), step(vec3(0.04045), cl));
}
vec3 evalGgxLightFs(vec3 wpos, vec3 nn, vec3 vdir, vec3 baseRgb, float metal, float rough, vec4 pk, vec4 dr, vec4 ci, vec4 cp) {
  int kind = int(pk.w + 0.5);
  if (kind == 0) return vec3(0.0);
  vec3 lvec = vec3(0.0);
  float atten = 0.0;
  if (kind == 1) {
    float ll = length(dr.xyz);
    lvec = (ll > 1e-8) ? (dr.xyz / ll) : vec3(0.0);
    atten = 1.0;
  } else {
    vec3 toL = pk.xyz - wpos;
    float dist = length(toL);
    if (dist <= 0.0001) return vec3(0.0);
    lvec = toL / dist;
    float norm = (dr.w > 0.001) ? clamp(1.0 - dist / dr.w, 0.0, 1.0) : 1.0;
    float dAtt = (norm * norm) / (1.0 + 0.09 * dist + 0.032 * dist * dist);
    if (kind == 3) {
      float al = length(dr.xyz);
      vec3 axis = (al > 1e-8) ? (dr.xyz / al) : vec3(0.0);
      float ct = dot(-lvec, axis);
      float span = max(cp.x - cp.y, 0.0001);
      atten = dAtt * clamp((ct - cp.y) / span, 0.0, 1.0);
    } else {
      atten = dAtt;
    }
  }
  if (atten <= 0.0) return vec3(0.0);
  float ndl = max(dot(nn, lvec), 0.0);
  float ndv = max(dot(nn, vdir), 0.001);
  float r = clamp(rough, 0.04, 1.0);
  float a = r * r;
  float a2 = a * a;
  float k = ((r + 1.0) * (r + 1.0)) * 0.125;
  float iorS = clamp(u_ext[10].y, 0.0, 2.0);
  vec3 f0 = mix(vec3(0.04 * iorS), baseRgb, metal);
  vec3 diff = vec3(0.0);
  vec3 spec = vec3(0.0);
  if (ndl > 0.0) {
    vec3 hv = lvec + vdir;
    float hl = length(hv);
    vec3 hn = (hl > 1e-8) ? (hv / hl) : nn;
    float ndh = max(dot(nn, hn), 0.0);
    float hdv = max(dot(hn, vdir), 0.0);
    float om = 1.0 - hdv; float om2 = om * om; float sch = om2 * om2 * om;
    vec3 fr = f0 + (1.0 - f0) * sch;
    vec3 kd = (vec3(1.0) - fr) * (1.0 - metal);
    diff = kd * baseRgb * ndl;
    float denom = max(4.0 * ndv * ndl, 1e-4);
    spec = fr * (ggxNdf(ndh, a2) * smithGgx(ndv, ndl, k) / denom) * ndl;
    if (u_ext[0].y > 0.0) {
      float cr = clamp(u_ext[0].z, 0.04, 1.0);
      float ca2 = cr * cr * cr * cr;
      float ck = ((cr + 1.0) * (cr + 1.0)) * 0.125;
      float cf = (0.04 + 0.96 * sch) * clamp(u_ext[0].y, 0.0, 1.0);
      float cs = (ggxNdf(ndh, ca2) * smithGgx(ndv, ndl, ck) / denom) * cf * ndl;
      spec = spec * (1.0 - cf * 0.5) + vec3(cs);
    }
    vec3 shCol = u_ext[59].xyz * (1.0 - metal);
    if (shCol.x + shCol.y + shCol.z > 0.0) {
      float sr = clamp(u_ext[59].w, 0.05, 1.0);
      float shMax = clamp(max(shCol.x, max(shCol.y, shCol.z)), 0.0, 1.0);
      float eV = clamp(0.05 + 0.45 * (1.0 - ndv) * (1.0 - ndv) + 0.20 * sr, 0.0, 0.65);
      float eL = clamp(0.05 + 0.45 * (1.0 - ndl) * (1.0 - ndl) + 0.20 * sr, 0.0, 0.65);
      diff *= (1.0 - shMax * max(eV, eL));
      float invR = 1.0 / (sr * sr);
      float sin2h = max(1.0 - ndh * ndh, 0.0078125);
      float dCh = (2.0 + invR) * pow(sin2h, invR * 0.5) * 0.15915494;
      float vSh = 1.0 / max(4.0 * (ndl + ndv - ndl * ndv), 1e-4);
      spec += shCol * (dCh * vSh * ndl);
    }
  }
  vec3 sss = vec3(0.0);
  if (u_ext[0].w > 0.0) {
    float wrap = clamp(u_ext[1].w, 0.0, 1.0);
    float wndl = clamp((dot(nn, lvec) + wrap) / (1.0 + wrap), 0.0, 1.0);
    float back = max(dot(vdir, -lvec), 0.0);
    float sa = (wndl * 0.5 + back * back * 0.5) * clamp(u_ext[0].w, 0.0, 2.0) * (1.0 - metal);
    sss = srgbToLin3(u_ext[1].xyz) * baseRgb * sa;
  }
  return (diff + spec + sss) * ci.xyz * (max(ci.w, 0.0) * atten);
}
const vec3 VOGEL_8_R[8] = vec3[8](
  vec3(0.250000, 0.000000, 0.250000), vec3(-0.319290, 0.292496, 0.433013),
  vec3(0.048872, -0.556877, 0.559017), vec3(0.402444, 0.524918, 0.661438),
  vec3(-0.738535, -0.130636, 0.750000), vec3(0.699605, -0.445031, 0.829156),
  vec3(-0.234004, 0.870484, 0.901388), vec3(-0.446271, -0.859268, 0.968246)
);
const vec3 VOGEL_16_R[16] = vec3[16](
  vec3(0.176777, 0.000000, 0.176777), vec3(-0.225772, 0.206826, 0.306186),
  vec3(0.034558, -0.393771, 0.395285), vec3(0.284571, 0.371173, 0.467707),
  vec3(-0.522223, -0.092374, 0.530330), vec3(0.494695, -0.314685, 0.586302),
  vec3(-0.165466, 0.615525, 0.637377), vec3(-0.315561, -0.607594, 0.684653),
  vec3(0.684642, 0.250030, 0.728869), vec3(-0.712256, 0.294009, 0.770552),
  vec3(0.343354, -0.733729, 0.810093), vec3(0.253730, 0.808932, 0.847791),
  vec3(-0.764746, -0.443186, 0.883883), vec3(0.897134, -0.197232, 0.918559),
  vec3(-0.547507, 0.778772, 0.951972), vec3(-0.126487, -0.976090, 0.984251)
);
// Skybox3D channels evaluate as direct [0, 1] radiance so fog.sky_blend == 1.0 matches draw_skybox_3d seamlessly.
vec3 applyFog3d(vec3 col, vec3 wpos, vec3 camPos, float hdrMax, bool linCol) {
  float mode = u_ext[2].w;
  if (mode < 0.5 || u_ext[4].z <= 0.0) return col;
  float dist = length(wpos - camPos);
  float fd = 0.0;
  if (mode < 1.5) fd = clamp((dist - u_ext[3].x) / max(u_ext[3].y - u_ext[3].x, 0.0001), 0.0, 1.0);
  else if (mode < 2.5) fd = clamp(1.0 - exp(-u_ext[3].z * dist), 0.0, 1.0);
  else { float d = u_ext[3].z * dist; fd = clamp(1.0 - exp(-(d * d)), 0.0, 1.0); }
  float fh = 0.0;
  if (u_ext[4].y > 0.0 && u_ext[3].w > 0.0) {
    float dy = max(wpos.y - u_ext[4].x, 0.0);
    fh = clamp(exp(-dy * u_ext[3].w) * u_ext[4].y * (1.0 - exp(-dist * 0.08)), 0.0, 1.0);
  }
  float ff = clamp(max(fd, fh), 0.0, u_ext[4].z);
  vec3 fcol = linCol ? srgbToLin3(u_ext[2].xyz) : u_ext[2].xyz;
  if (u_ext[4].w > 0.0) {
    fcol = mix(fcol, evalSkyRgb(wpos - camPos, u_env[5], u_env[6], u_env[7], u_env[8], hdrMax), u_ext[4].w);
  }
  return mix(col, fcol, ff);
}
void main() {
  float sh = 1.0;
  if (u_env[4].x > 0.5) {
    ivec2 shDims = textureSize(u_shadow_tex, 0);
    bool useCsm = u_ext[9].x > 0.5 && shDims.x > shDims.y;
    float camDist = length(v_wpos - u_data[4].xyz);
    bool useC1 = useCsm && (camDist > u_ext[9].y);
    mat4 lvp = useC1 ? mat4(u_ext[5], u_ext[6], u_ext[7], u_ext[8]) : mat4(u_env[0], u_env[1], u_env[2], u_env[3]);
    vec4 lc = lvp * vec4(v_wpos, 1.0);
    if (lc.w > 1e-6) {
      vec3 ndc = lc.xyz / lc.w;
      float uxLoc = ndc.x * 0.5 + 0.5;
      float uvy = ndc.y * 0.5 + 0.5;
      if (ndc.z >= 0.0 && ndc.z <= 1.0 && uxLoc >= 0.0 && uxLoc <= 1.0 && uvy >= 0.0 && uvy <= 1.0) {
        float invSz = u_env[4].w;
        float bias = useC1 ? u_ext[9].w : u_env[4].y;
        float shNl = length(v_wnrm);
        vec3 shN = (shNl > 1e-8) ? (v_wnrm / shNl) : vec3(0.0, 1.0, 0.0);
        float shLl = length(u_data[10].xyz);
        vec3 shL = (shLl > 1e-8) ? (u_data[10].xyz / shLl) : vec3(0.0, 1.0, 0.0);
        float shNdl = clamp(dot(shN, shL), 0.0, 1.0);
        float shTan = min(sqrt(max(1.0 - shNdl * shNdl, 0.0)) / max(shNdl, 0.22), 3.0);
        float slopeBias = bias * (1.0 + 2.2 * (1.0 - shNdl));
        float halfTx = useCsm ? (0.25 * invSz) : (0.5 * invSz);
        float uMin = useCsm ? (useC1 ? (0.5 + halfTx) : halfTx) : halfTx;
        float uMax = useCsm ? (useC1 ? (1.0 - halfTx) : (0.5 - halfTx)) : (1.0 - halfTx);
        float uvx = useCsm ? ((useC1 ? 0.5 : 0.0) + uxLoc * 0.5) : uxLoc;
        float uScale = useCsm ? 0.5 : 1.0;
        if (u_ext[9].z > 0.0) {
          float h = fract(sin(v_wpos.x * 12.9898 + v_wpos.z * 78.233) * 43758.5453);
          float rot = h * 6.2831853;
          float ca = cos(rot), sa = sin(rot);
          float sr = u_ext[9].z * invSz;
          float shTan16 = shTan * 1.6;
          float bsum = 0.0; float bcnt = 0.0;
          for (int bi = 0; bi < 8; bi++) {
            vec3 vd = VOGEL_8_R[bi];
            float ox = vd.x * ca - vd.y * sa;
            float oy = vd.x * sa + vd.y * ca;
            float sb = slopeBias + vd.z * sr * shTan16;
            float md = texture(u_shadow_tex, vec2(clamp(uvx + ox * sr * uScale, uMin, uMax), clamp(uvy + oy * sr, 0.0, 1.0))).r;
            if (ndc.z - sb > md) { bsum += md; bcnt += 1.0; }
          }
          if (bcnt > 0.0) {
            float avgb = bsum / bcnt;
            float pen = clamp((ndc.z - avgb) / max(avgb, 0.02), 0.15, 1.5) * u_ext[9].z * invSz;
            float occ = 0.0;
            for (int pi = 0; pi < 16; pi++) {
              vec3 vd = VOGEL_16_R[pi];
              float ox = vd.x * ca - vd.y * sa;
              float oy = vd.x * sa + vd.y * ca;
              float sb = slopeBias + vd.z * pen * shTan16;
              float md = texture(u_shadow_tex, vec2(clamp(uvx + ox * pen * uScale, uMin, uMax), clamp(uvy + oy * pen, 0.0, 1.0))).r;
              if (ndc.z - sb > md) occ += 1.0;
            }
            sh = 1.0 - (occ * 0.0625) * u_env[4].z;
          }
        } else {
          float occ = 0.0;
          for (int dy = -1; dy <= 1; dy++) {
            for (int dx = -1; dx <= 1; dx++) {
              float md = texture(u_shadow_tex, vec2(clamp(uvx + float(dx) * invSz * uScale, uMin, uMax), clamp(uvy + float(dy) * invSz, 0.0, 1.0))).r;
              if (ndc.z - slopeBias > md) occ += 1.0;
            }
          }
          sh = 1.0 - (occ / 9.0) * u_env[4].z;
        }
      }
    }
  }
  int pbrFlags = int(u_data[4].w + 0.5);
  bool extOn = extIsActiveFs();
  bool ggxOn = u_ext[0].x > 0.5 || u_ext[0].y > 0.0 || u_ext[0].w > 0.0 || (u_ext[59].x + u_ext[59].y + u_ext[59].z) > 0.0;
  bool hdrOn = (u_data[24].w > 0.5);
  bool linCol = ggxOn || hdrOn;
  if (pbrFlags != 0 || extOn) {
    vec4 alb = texture(u_tex, v_uv);
    vec3 baseRgb = (linCol ? srgbToLin3(v_base_rgb) : v_base_rgb) * alb.xyz;
    float nl = length(v_wnrm);
    vec3 nn = (nl > 1e-8) ? (v_wnrm / nl) : vec3(0.0, 1.0, 0.0);
    if ((pbrFlags & 1) != 0) {
      vec3 dp1 = dFdx(v_wpos);
      vec3 dp2 = dFdy(v_wpos);
      vec2 duv1 = dFdx(v_uv);
      vec2 duv2 = dFdy(v_uv);
      float det = duv1.x * duv2.y - duv2.x * duv1.y;
      vec3 t = vec3(0.0);
      vec3 b = vec3(0.0);
      if (abs(det) > 1e-8) {
        float invD = 1.0 / det;
        vec3 tr = (dp1 * duv2.y - dp2 * duv1.y) * invD;
        vec3 br = (dp2 * duv1.x - dp1 * duv2.x) * invD;
        t = tr - nn * dot(nn, tr);
        b = br - nn * dot(nn, br);
        float tl = length(t);
        float bl = length(b);
        t = (tl > 1e-8) ? (t / tl) : vec3(0.0);
        b = (bl > 1e-8) ? (b / bl) : vec3(0.0);
      }
      if (dot(t, t) <= 1e-8 || dot(b, b) <= 1e-8) {
        vec3 up = (abs(nn.y) < 0.999) ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0);
        t = normalize(cross(up, nn));
        b = cross(nn, t);
      }
      vec3 nm = texture(u_normal_tex, v_uv).xyz * 2.0 - 1.0;
      nm.xy *= u_data[8].w;
      float ml = length(nm);
      nm = (ml > 1e-8) ? (nm / ml) : vec3(0.0, 0.0, 1.0);
      vec3 pn = t * nm.x + b * nm.y + nn * nm.z;
      float pl = length(pn);
      if (pl > 1e-8) nn = pn / pl;
    }
    float effMetal = clamp(u_data[7].x, 0.0, 1.0);
    float effRough = clamp(u_data[7].y, 0.04, 1.0);
    float ao = 1.0;
    if ((pbrFlags & 2) != 0) {
      vec3 mr = texture(u_mr_tex, v_uv).xyz;
      if ((pbrFlags & 8) != 0) {
        ao = 1.0 + (mr.x - 1.0) * clamp(u_data[24].z, 0.0, 1.0);
      }
      effRough = clamp(u_data[7].y * mr.y, 0.04, 1.0);
      effMetal = clamp(u_data[7].x * mr.z, 0.0, 1.0);
    }
    float sm = clamp(1.0 - effRough, 0.0, 1.0);
    float shininess = 4.0 + 124.0 * sm * sm;
    float diffF = 1.0 - 0.5 * effMetal;
    vec3 specTint = vec3(1.0) + (baseRgb - vec3(1.0)) * effMetal;
    vec3 vd = u_data[4].xyz - v_wpos;
    float vl = length(vd);
    vec3 vdir = (vl > 1e-8) ? (vd / vl) : vec3(0.0, 0.0, 1.0);
    vec3 litPbr = baseRgb * (u_data[5].xyz * u_data[5].w * ao);
    int extraCnt = min(int(u_ext[10].x + 0.5), 12);
    if (ggxOn) {
      litPbr += evalGgxLightFs(v_wpos, nn, vdir, baseRgb, effMetal, effRough, u_data[9], u_data[10], u_data[11], u_data[12]) * sh;
      for (int i = 1; i < 4; i++) {
        int bi = 9 + i * 4;
        litPbr += evalGgxLightFs(v_wpos, nn, vdir, baseRgb, effMetal, effRough, u_data[bi], u_data[bi+1], u_data[bi+2], u_data[bi+3]);
      }
      for (int ei = 0; ei < 12; ei++) {
        if (ei >= extraCnt) break;
        int eb = 11 + ei * 4;
        litPbr += evalGgxLightFs(v_wpos, nn, vdir, baseRgb, effMetal, effRough, u_ext[eb], u_ext[eb+1], u_ext[eb+2], u_ext[eb+3]);
      }
    } else {
      litPbr += evalLightFs(v_wpos, nn, vdir, baseRgb, diffF, specTint, shininess, u_data[7].z, u_data[9], u_data[10], u_data[11], u_data[12]) * sh;
      for (int i = 1; i < 4; i++) {
        int bi = 9 + i * 4;
        litPbr += evalLightFs(v_wpos, nn, vdir, baseRgb, diffF, specTint, shininess, u_data[7].z, u_data[bi], u_data[bi+1], u_data[bi+2], u_data[bi+3]);
      }
      for (int ei = 0; ei < 12; ei++) {
        if (ei >= extraCnt) break;
        int eb = 11 + ei * 4;
        litPbr += evalLightFs(v_wpos, nn, vdir, baseRgb, diffF, specTint, shininess, u_data[7].z, u_ext[eb], u_ext[eb+1], u_ext[eb+2], u_ext[eb+3]);
      }
    }
    float hdrMaxP = (u_data[24].w > 0.5) ? 65504.0 : 1.0;
    if (u_env[5].w > 0.5 && u_env[6].w > 0.0) {
      bool useEnvT = u_env[5].w > 1.5;
      vec3 hemi = useEnvT ? sampleEnvEquirectGl(nn, 1.0, hdrMaxP) : evalSkyRgb(nn, u_env[5], u_env[6], u_env[7], u_env[8], hdrMaxP);
      vec3 refl = nn * (2.0 * dot(nn, vdir)) - vdir;
      vec3 envS = useEnvT ? sampleEnvEquirectGl(refl, effRough, hdrMaxP) : evalSkyRgb(refl, u_env[5], u_env[6], u_env[7], u_env[8], hdrMaxP);
      if (ggxOn) {
        float ndvI = max(dot(nn, vdir), 0.001);
        float f0D = 0.04 * clamp(u_ext[10].y, 0.0, 2.0);
        vec3 f0 = mix(vec3(f0D), baseRgb, effMetal);
        float omV = 1.0 - ndvI; float omV2 = omV * omV; float schV = omV2 * omV2 * omV;
        vec3 fIbl = f0 + (max(vec3(sm), f0) - f0) * schV;
        vec3 kdIbl = (vec3(1.0) - fIbl) * (1.0 - effMetal);
        float ccIbl = (u_ext[0].y > 0.0) ? (u_ext[0].y * (1.0 - clamp(u_ext[0].z, 0.04, 1.0)) * (0.04 + 0.96 * schV) * 0.5) : 0.0;
        vec3 shC = u_ext[59].xyz * (1.0 - effMetal);
        float shSr = clamp(u_ext[59].w, 0.05, 1.0);
        float shIblAtten = ((shC.x + shC.y + shC.z) > 0.0) ? (1.0 - clamp(max(shC.x, max(shC.y, shC.z)), 0.0, 1.0) * clamp(0.05 + 0.45 * omV * omV + 0.20 * shSr, 0.0, 0.65)) : 1.0;
        vec3 shIbl = ((shC.x + shC.y + shC.z) > 0.0) ? (shC * ((0.15 + 0.85 * schV) * (0.35 + 0.65 * shSr) * 0.35)) : vec3(0.0);
        litPbr += ((baseRgb * kdIbl * (0.5 * shIblAtten) + shIbl) * hemi * ao + envS * (fIbl * (0.15 + 0.85 * sm * sm) + vec3(ccIbl)) * ao) * u_env[6].w;
      } else {
        float sw = (0.25 + 0.75 * effMetal) * sm;
        litPbr += (baseRgb * hemi * 0.5 * ao + envS * sw) * u_env[6].w;
      }
    }
    vec3 em = (linCol ? srgbToLin3(u_data[8].xyz) : u_data[8].xyz) * u_data[7].w;
    if ((pbrFlags & 4) != 0) {
      em *= texture(u_em_tex, v_uv).xyz;
    }
    litPbr += em;
    litPbr = applyFog3d(litPbr, v_wpos, u_data[4].xyz, hdrMaxP, linCol);
    vec4 outPbr = vec4(clamp(litPbr, 0.0, hdrMaxP), clamp(v_alpha * alb.w, 0.0, 1.0));
    if (outPbr.a <= 0.0) discard;
    o_col = outPbr;
    return;
  }
  float hdrMax = (u_data[24].w > 0.5) ? 65504.0 : 1.0;
  vec3 lit = v_other + v_dir0 * sh;
  if (u_env[5].w > 0.5 && u_env[6].w > 0.0) {
    bool useEnvT = u_env[5].w > 1.5;
    float nl = length(v_wnrm);
    vec3 wn = (nl > 1e-8) ? (v_wnrm / nl) : vec3(0.0, 1.0, 0.0);
    vec3 hemi = useEnvT ? sampleEnvEquirectGl(wn, 1.0, hdrMax) : evalSkyRgb(wn, u_env[5], u_env[6], u_env[7], u_env[8], hdrMax);
    vec3 vd = u_data[4].xyz - v_wpos;
    float vl = length(vd);
    vec3 vdir = (vl > 1e-8) ? (vd / vl) : vec3(0.0, 0.0, 1.0);
    vec3 refl = wn * (2.0 * dot(wn, vdir)) - vdir;
    vec3 envS = useEnvT ? sampleEnvEquirectGl(refl, clamp(u_data[7].y, 0.0, 1.0), hdrMax) : evalSkyRgb(refl, u_env[5], u_env[6], u_env[7], u_env[8], hdrMax);
    float metal = clamp(u_data[7].x, 0.0, 1.0);
    float sm = clamp(1.0 - u_data[7].y, 0.0, 1.0);
    float specW = (0.25 + 0.75 * metal) * sm;
    vec3 vBaseIbl = hdrOn ? srgbToLin3(v_base_rgb) : v_base_rgb;
    lit += (vBaseIbl * hemi * 0.5 + envS * specW) * u_env[6].w;
  }
  vec4 col = texture(u_tex, v_uv) * vec4(clamp(lit, 0.0, hdrMax), v_alpha);
  if (col.a <= 0.0) discard;
  o_col = col;
}`;

const GLSL_M15_VS_SKY = `#version 300 es
precision highp float;
uniform float u_flip_y;
out vec2 v_ndc;
void main() {
  float x = (gl_VertexID == 1) ? 3.0 : -1.0;
  float y = (gl_VertexID == 2) ? 3.0 : -1.0;
  gl_Position = vec4(x, y * u_flip_y, 1.0, 1.0);
  v_ndc = vec2(x, y);
}`;

const GLSL_M15_FS_SKY = `#version 300 es
precision highp float;
in vec2 v_ndc;
uniform vec4 u_sky[12];
out vec4 o_col;
` + GLSL_M15_SKY_HELPER + `
void main() {
  mat4 invVp = mat4(u_sky[0], u_sky[1], u_sky[2], u_sky[3]);
  vec4 farH = invVp * vec4(v_ndc.x, v_ndc.y, 1.0, 1.0);
  vec3 farP = (abs(farH.w) > 1e-6) ? (farH.xyz / farH.w) : vec3(0.0, 1.0, 0.0);
  vec3 dir = farP - u_sky[4].xyz;
  float hdrMax = (u_sky[4].w > 1.5) ? 65504.0 : 1.0;
  float dl = length(dir);
  vec3 d = (dl > 1e-8) ? (dir / dl) : vec3(0.0);
  float eb = (abs(u_sky[5].w) < 1e7) ? clamp(u_sky[5].w, -0.5, 0.85) : 0.0;
  float ey = clamp(d.y + eb, -1.0, 1.0);
  float up = clamp(ey, 0.0, 1.0);
  float dn = clamp(-ey, 0.0, 1.0);
  float mid = 1.0 - up - dn;
  vec3 col = u_sky[9].xyz * mid + u_sky[8].xyz * up + u_sky[10].xyz * dn;
  float sunGlow = u_sky[11].w;
  if (sunGlow > 0.0) {
    float sl = length(u_sky[11].xyz);
    vec3 sdir = (sl > 1e-8) ? (u_sky[11].xyz / sl) : vec3(0.0, 1.0, 0.0);
    float sd = max(dot(d, sdir), 0.0);
    float g2 = sd * sd;
    float g8 = g2 * g2 * g2 * g2;
    float g32 = g8 * g8 * g8 * g8;
    col += vec3(1.0, 0.96, 0.85) * (g32 * sunGlow);
  }
  col = clamp(col, 0.0, hdrMax);
  float tSky = (abs(u_sky[5].z) < 1e7) ? u_sky[5].z : 0.0;
  if (u_sky[5].x > 0.0 && ey > -0.05) {
    float sd = clamp(u_sky[5].x, 0.0, 1.0);
    vec3 p = d * 190.0;
    vec3 cell = floor(p);
    vec3 f = p - cell - vec3(0.5);
    float r1 = sin(cell.x * 127.1 + cell.y * 311.7 + cell.z * 74.7) * 43758.5453;
    float r2 = sin(cell.x * 269.5 + cell.y * 183.3 + cell.z * 246.1) * 43758.5453;
    float r3 = sin(cell.x * 113.5 + cell.y * 271.9 + cell.z * 124.6) * 43758.5453;
    float h1 = r1 - floor(r1);
    float h2 = r2 - floor(r2);
    float h3 = r3 - floor(r3);
    float thr = 1.0 - sd * 0.08;
    if (h1 > thr) {
      float h4 = (h1 * 17.3) - floor(h1 * 17.3);
      vec3 ofs = (vec3(h2, h3, h4) - vec3(0.5)) * 0.56;
      float dist = length(f - ofs);
      float raw = clamp((0.24 - dist) / 0.20, 0.0, 1.0);
      float pin = raw * raw * (3.0 - 2.0 * raw);
      float core = pin * pin;
      float tw = 0.70 + 0.30 * sin(tSky * 2.5 + h1 * 120.0);
      float hf = clamp((ey + 0.05) * 4.0, 0.0, 1.0);
      float mag = (h1 - thr) / max(1.0 - thr, 0.0001);
      float sb = (0.35 + 1.65 * mag * mag) * core * tw * hf;
      vec3 st = mix(vec3(1.0, 0.86, 0.68), vec3(0.76, 0.90, 1.08), h2);
      col += st * sb;
    }
  }
  if (u_sky[5].y > 0.0 && ey > 0.02) {
    float ast = max(u_sky[5].y, 0.0);
    float invY = 1.0 / max(ey, 0.08);
    float px = d.x * invY;
    float pz = d.z * invY;
    float w1 = sin(px * 1.4 + tSky * 0.35 + sin(pz * 0.9 - tSky * 0.2) * 1.2);
    float w2 = sin(pz * 1.8 - tSky * 0.28 + cos(px * 1.1 + tSky * 0.22) * 1.1);
    float bw = max(0.0, 0.5 + 0.5 * w1) * max(0.0, 0.5 + 0.5 * w2);
    float band = bw * bw * sqrt(bw);
    float envA = clamp((ey - 0.02) * 4.0, 0.0, 1.0) * clamp((1.0 - ey) * 1.8, 0.0, 1.0);
    float mk = clamp(0.5 + 0.5 * sin(px * 0.8 + pz * 0.6 + tSky * 0.18), 0.0, 1.0);
    vec3 acol = mix(u_sky[6].xyz, u_sky[7].xyz, mk);
    col += acol * (band * envA * ast);
  }
  o_col = vec4(clamp(col, 0.0, hdrMax), 1.0);
}`;

const GLSL_M15_VS_C2D = `#version 300 es
precision highp float;
layout(location=0) in vec2 a_pos;
layout(location=1) in vec2 a_uv;
uniform float u_flip_y;
out vec2 v_uv;
out vec2 v_ndc;
void main() {
  gl_Position = vec4(a_pos.x, a_pos.y * u_flip_y, 0.0, 1.0);
  v_uv = a_uv;
  v_ndc = a_pos;
}`;

const GLSL_M15_VS_C2D_QUAD = `#version 300 es
precision highp float;
layout(location=0) in vec2 a_p;
layout(location=1) in vec4 a_qpos;
layout(location=2) in vec4 a_quv;
layout(location=3) in vec4 a_qcol;
layout(location=4) in vec4 a_qaux;
uniform float u_flip_y;
uniform vec2 u_res;
out vec2 v_uv;
out vec2 v_ndc;
out vec2 _q_uv;
out vec2 _q_size;
out vec2 _q_atlas_uv;
out vec4 _q_tint;
out vec4 _q_aux;
void main() {
  vec2 vp = max(u_res, vec2(1.0));
  vec2 px = a_qpos.xy + a_p * a_qpos.zw;
  vec2 ndc = vec2((px.x / vp.x) * 2.0 - 1.0, 1.0 - (px.y / vp.y) * 2.0);
  gl_Position = vec4(ndc.x, ndc.y * u_flip_y, 0.0, 1.0);
  v_uv = a_p;
  v_ndc = ndc;
  _q_uv = a_p;
  _q_size = a_qpos.zw;
  _q_atlas_uv = a_quv.xy + a_p * a_quv.zw;
  _q_tint = a_qcol;
  _q_aux = a_qaux;
}`;

const GLSL_M15_VS_2D = `#version 300 es
precision highp float;
layout(location=0) in vec2 a_pos;
layout(location=1) in vec2 a_uv;
layout(location=2) in vec4 a_col;
uniform vec2 u_viewport;
uniform float u_flip_y;
out vec2 v_uv;
out vec4 v_col;
void main() {
  float nx = (a_pos.x / u_viewport.x) * 2.0 - 1.0;
  float ny = (1.0 - (a_pos.y / u_viewport.y) * 2.0) * u_flip_y;
  gl_Position = vec4(nx, ny, 0.0, 1.0);
  v_uv = a_uv;
  v_col = a_col;
}`;

const GLSL_M15_VS_POSTFX = `#version 300 es
precision highp float;
layout(location=0) in vec2 a_pos;
layout(location=1) in vec2 a_uv;
uniform vec4 u_vp;
uniform float u_flip_y;
out vec2 v_uv;
void main() {
  float nx = (a_pos.x / u_vp.x) * 2.0 - 1.0;
  float ny = (1.0 - (a_pos.y / u_vp.y) * 2.0) * u_flip_y;
  gl_Position = vec4(nx, ny, 0.0, 1.0);
  v_uv = a_uv;
}`;

const GLSL_M15_FS_POSTFX = `#version 300 es
precision highp float;
in vec2 v_uv;
uniform vec4 u_vp;
uniform vec4 u_meta;
uniform vec4 u_p;
uniform vec4 u_tint;
uniform sampler2D u_src;
uniform sampler2D u_depth;
out vec4 o_col;
float lumaRgb(vec3 c) { return c.r * 0.299 + c.g * 0.587 + c.b * 0.114; }
vec4 sampleClamped(vec2 uv) { return texture(u_src, clamp(uv, 0.0, 1.0)); }
float sampleDepthClamped(vec2 uv) { return texture(u_depth, clamp(uv, 0.0, 1.0)).r; }
vec3 agxPoly(vec3 x) {
  vec3 x2 = x * x;
  vec3 x4 = x2 * x2;
  return x4 * x2 * 15.5 - x4 * x * 40.14 + x4 * 31.96 - x2 * x * 6.868 + x2 * 0.4298 + x * 0.1191 - vec3(0.00232);
}
vec3 dkPrefilter(vec3 c, float thr, float knee) {
  if (thr <= 0.0) return max(c, vec3(0.0));
  float br = max(c.r, max(c.g, c.b));
  float kn = max(knee, 0.0001);
  float soft = clamp(br - thr + kn, 0.0, 2.0 * kn);
  float sc = (soft * soft) / (4.0 * kn);
  float contrib = max(sc, br - thr) / max(br, 0.0001);
  return max(c, vec3(0.0)) * max(contrib, 0.0);
}
float aoTap(float d0, float ds, float bias) {
  float diff = d0 - ds;
  return (diff > bias && diff < 0.25) ? clamp((diff - bias) * 16.0, 0.0, 1.0) : 0.0;
}
float dofWt(float d0, float ds, float suvY, float p0, float rng, float p3) {
  float cy = clamp(suvY, 0.0, 1.0);
  float sdCoc = clamp(abs(ds - p0) / rng, 0.0, 1.0);
  float stCoc = clamp(abs(cy - 0.5) * 2.0 - 0.18, 0.0, 1.0) / 0.82;
  float sCoc = clamp(mix(sdCoc, max(sdCoc * 0.5, stCoc), p3), 0.0, 1.0);
  float fgGate = sCoc * clamp((sCoc - 0.05) / 0.30, 0.0, 1.0);
  float bgGate = 0.25 + 0.75 * sCoc;
  float rawW = (ds < d0 - 0.002) ? fgGate : bgGate;
  return (rawW >= 0.0 && rawW <= 2.0) ? rawW : 0.0;
}
vec3 bloomTap(vec2 uv, float thr) {
  vec3 s = sampleClamped(uv).rgb;
  float w = clamp((lumaRgb(s) - thr) / max(1.0 - thr, 0.001), 0.0, 1.0);
  return s * w;
}
void main() {
  float u = v_uv.x, v = v_uv.y;
  float fw = max(u_vp.z, 1.0), fh = max(u_vp.w, 1.0);
  float py = v * fh;
  int kind = int(u_meta.x + 0.5);
  float time = u_meta.y;
  vec3 tr = u_tint.rgb;
  vec4 col = vec4(0.0, 0.0, 0.0, 1.0);
  if (kind == 0) {
    vec4 c = sampleClamped(v_uv);
    col = vec4(c.rgb * tr, c.a);
  } else if (kind == 1) {
    vec4 b = sampleClamped(v_uv);
    float tx = u_p.z / fw, ty = u_p.z / fh;
    vec3 sum = bloomTap(vec2(u + tx, v), u_p.x) + bloomTap(vec2(u - tx, v), u_p.x)
             + bloomTap(vec2(u, v + ty), u_p.x) + bloomTap(vec2(u, v - ty), u_p.x);
    col = vec4(b.rgb + sum * (u_p.y * 0.25), b.a);
  } else if (kind == 2) {
    float dx = u * 2.0 - 1.0, dy = v * 2.0 - 1.0;
    float r2 = dx * dx + dy * dy;
    float w = 1.0 + u_p.y * r2;
    float cu = dx * w * 0.5 + 0.5, cv = dy * w * 0.5 + 0.5;
    bool oob = cu < 0.0 || cu > 1.0 || cv < 0.0 || cv > 1.0;
    vec4 src = sampleClamped(vec2(cu, cv));
    float scan = 1.0 - u_p.x * (0.5 + 0.5 * sin(py * 3.14159265));
    float vig = clamp(1.0 - u_p.z * r2 * 0.5, 0.0, 1.0);
    col = vec4(oob ? vec3(0.0) : (src.rgb * (scan * vig) * tr), src.a);
  } else if (kind == 3) {
    float dx = u_p.x / fw;
    vec4 c = sampleClamped(v_uv);
    col = vec4(sampleClamped(vec2(u + dx, v)).r * tr.r, c.g * tr.g, sampleClamped(vec2(u - dx, v)).b * tr.b, c.a);
  } else if (kind == 4) {
    vec4 src = sampleClamped(v_uv);
    vec3 e = (src.rgb * u_p.x - 0.5) * u_p.y + 0.5;
    float lum = lumaRgb(e);
    vec3 s = vec3(lum) + (e - vec3(lum)) * u_p.z;
    float dx = u * 2.0 - 1.0, dy = v * 2.0 - 1.0;
    float vig = clamp(1.0 - u_p.w * (dx * dx + dy * dy) * 0.5, 0.0, 1.0);
    col = vec4(s * tr * vig, src.a);
  } else if (kind == 5) {
    float ax = u_p.x / fw, ay = u_p.x / fh;
    float ox = sin(v * u_p.y + time * u_p.z) * ax;
    float oy = cos(u * u_p.y + time * u_p.z * 0.8) * ay;
    vec4 c = sampleClamped(vec2(u + ox, v + oy));
    col = vec4(c.rgb * tr, c.a);
  } else if (kind == 6) {
    float tx = 1.0 / fw, ty = 1.0 / fh;
    vec4 c0 = sampleClamped(v_uv);
    vec3 ll = sampleClamped(vec2(u - tx, v)).rgb;
    vec3 rr = sampleClamped(vec2(u + tx, v)).rgb;
    vec3 uu = sampleClamped(vec2(u, v - ty)).rgb;
    vec3 dd = sampleClamped(vec2(u, v + ty)).rgb;
    float g = clamp((abs(lumaRgb(rr) - lumaRgb(ll)) + abs(lumaRgb(dd) - lumaRgb(uu))) * u_p.x, 0.0, 1.0);
    col = vec4(tr * g, c0.a);
  } else if (kind == 7) {
    vec4 src = sampleClamped(v_uv);
    vec3 c = max(clamp(src.rgb, vec3(0.0), vec3(65504.0)) * u_p.x, vec3(0.0));
    vec3 ins = vec3(
      c.r * 0.84247906 + c.g * 0.07843360 + c.b * 0.07922375,
      c.r * 0.04232824 + c.g * 0.87846864 + c.b * 0.07916613,
      c.r * 0.04237565 + c.g * 0.07843360 + c.b * 0.87914297);
    vec3 lv = clamp((log2(max(ins, vec3(0.0000000001))) + vec3(12.47393)) / 16.5, 0.0, 1.0);
    vec3 sig = agxPoly(lv);
    vec3 outs = vec3(
      sig.r * 1.19687901 - sig.g * 0.09802088 - sig.b * 0.09902974,
      -sig.r * 0.05289685 + sig.g * 1.15190313 - sig.b * 0.09896118,
      -sig.r * 0.05297164 - sig.g * 0.09804345 + sig.b * 1.15107367);
    vec3 oc = max(outs, vec3(0.0));
    vec3 lin = vec3(oc.r > 0.0 ? pow(max(oc.r, 1e-8), 2.2) : 0.0, oc.g > 0.0 ? pow(max(oc.g, 1e-8), 2.2) : 0.0, oc.b > 0.0 ? pow(max(oc.b, 1e-8), 2.2) : 0.0);
    vec3 pun = vec3(lin.r > 0.0 ? pow(max(lin.r, 1e-8), u_p.w) : 0.0, lin.g > 0.0 ? pow(max(lin.g, 1e-8), u_p.w) : 0.0, lin.b > 0.0 ? pow(max(lin.b, 1e-8), u_p.w) : 0.0);
    float lum = pun.r * 0.2126 + pun.g * 0.7152 + pun.b * 0.0722;
    vec3 sat = clamp(mix(vec3(lum), pun, u_p.y) * tr, 0.0, 1.0);
    float invG = 1.0 / max(u_p.z, 0.1);
    vec3 outRgb = vec3(sat.r > 0.0 ? pow(max(sat.r, 1e-8), invG) : 0.0, sat.g > 0.0 ? pow(max(sat.g, 1e-8), invG) : 0.0, sat.b > 0.0 ? pow(max(sat.b, 1e-8), invG) : 0.0);
    col = vec4(clamp(outRgb, 0.0, 1.0), src.a);
  } else if (kind == 8) {
    vec2 h = vec2(u_p.z / fw, u_p.z / fh);
    vec3 c0 = sampleClamped(v_uv).rgb * 4.0;
    vec3 c1 = sampleClamped(v_uv + vec2(-h.x, -h.y)).rgb;
    vec3 c2 = sampleClamped(v_uv + vec2(h.x, -h.y)).rgb;
    vec3 c3 = sampleClamped(v_uv + vec2(-h.x, h.y)).rgb;
    vec3 c4 = sampleClamped(v_uv + vec2(h.x, h.y)).rgb;
    vec3 avg = (c0 + c1 + c2 + c3 + c4) * 0.125;
    col = vec4(dkPrefilter(avg, u_p.x, u_p.y), 1.0);
  } else if (kind == 9) {
    vec2 h = vec2(u_p.y / fw, u_p.y / fh);
    vec3 s = sampleClamped(v_uv + vec2(-h.x * 2.0, 0.0)).rgb;
    s += sampleClamped(v_uv + vec2(-h.x, h.y)).rgb * 2.0;
    s += sampleClamped(v_uv + vec2(0.0, h.y * 2.0)).rgb;
    s += sampleClamped(v_uv + vec2(h.x, h.y)).rgb * 2.0;
    s += sampleClamped(v_uv + vec2(h.x * 2.0, 0.0)).rgb;
    s += sampleClamped(v_uv + vec2(h.x, -h.y)).rgb * 2.0;
    s += sampleClamped(v_uv + vec2(0.0, -h.y * 2.0)).rgb;
    s += sampleClamped(v_uv + vec2(-h.x, -h.y)).rgb * 2.0;
    col = vec4((s * (u_p.x / 12.0)) * tr, 1.0);
  } else if (kind == 10) {
    vec4 c0 = sampleClamped(v_uv);
    float d0 = sampleDepthClamped(v_uv);
    float rng = max(u_p.y, 0.001);
    float dCoc = clamp(abs(d0 - u_p.x) / rng, 0.0, 1.0);
    float tCoc = clamp(abs(v - 0.5) * 2.0 - 0.18, 0.0, 1.0) / 0.82;
    float coc = clamp(mix(dCoc, max(dCoc * 0.5, tCoc), u_p.w), 0.0, 1.0);
    float rad = coc * u_p.z;
    if (!(rad > 0.15)) {
      col = c0;
    } else {
      float tx = rad / fw, ty = rad / fh;
      float ix = floor(u * fw), iy = floor(v * fh);
      float f0 = ix * 0.06711056 + iy * 0.00583715;
      float f1 = 52.9829189 * (f0 - floor(f0));
      float ang = (f1 - floor(f1)) * 6.2831853;
      float ca = cos(ang), sa = sin(ang);
      vec3 acc = c0.rgb;
      float wsum = 1.0;
      const vec2 vogel[16] = vec2[16](
        vec2(0.176777, 0.000000), vec2(-0.225772, 0.206826),
        vec2(0.034558, -0.393771), vec2(0.284571, 0.371173),
        vec2(-0.522223, -0.092374), vec2(0.494695, -0.314685),
        vec2(-0.165466, 0.615525), vec2(-0.315561, -0.607594),
        vec2(0.684642, 0.250030), vec2(-0.712256, 0.294009),
        vec2(0.343354, -0.733729), vec2(0.253730, 0.808932),
        vec2(-0.764746, -0.443186), vec2(0.897134, -0.197232),
        vec2(-0.547507, 0.778772), vec2(-0.126487, -0.976090)
      );
      for (int i = 0; i < 16; i++) {
        vec2 vd = vogel[i];
        vec2 suv = v_uv + vec2((vd.x * ca - vd.y * sa) * tx, (vd.x * sa + vd.y * ca) * ty);
        float wt = dofWt(d0, sampleDepthClamped(suv), suv.y, u_p.x, rng, u_p.w);
        acc += sampleClamped(suv).rgb * wt;
        wsum += wt;
      }
      col = vec4((wsum > 0.001) ? (acc / wsum) : c0.rgb, c0.a);
    }
  } else if (kind == 11) {
    vec4 c0 = sampleClamped(v_uv);
    float d0 = sampleDepthClamped(v_uv);
    if (d0 >= 0.9999) {
      col = c0;
    } else {
      float tx = u_p.x / fw, ty = u_p.x / fh;
      float occ = aoTap(d0, sampleDepthClamped(v_uv + vec2(tx, 0.0)), u_p.y);
      occ += aoTap(d0, sampleDepthClamped(v_uv + vec2(-tx, 0.0)), u_p.y);
      occ += aoTap(d0, sampleDepthClamped(v_uv + vec2(0.0, ty)), u_p.y);
      occ += aoTap(d0, sampleDepthClamped(v_uv + vec2(0.0, -ty)), u_p.y);
      occ += aoTap(d0, sampleDepthClamped(v_uv + vec2(tx * 0.707, ty * 0.707)), u_p.y);
      occ += aoTap(d0, sampleDepthClamped(v_uv + vec2(-tx * 0.707, ty * 0.707)), u_p.y);
      occ += aoTap(d0, sampleDepthClamped(v_uv + vec2(tx * 0.707, -ty * 0.707)), u_p.y);
      occ += aoTap(d0, sampleDepthClamped(v_uv + vec2(-tx * 0.707, -ty * 0.707)), u_p.y);
      float ao = clamp(1.0 - (occ * 0.125) * u_p.z, 0.0, 1.0);
      vec2 sdir = vec2(tr.r * 2.0 - 1.0, tr.g * 2.0 - 1.0);
      float sx = sdir.x * (tx * 0.5), sy = sdir.y * (ty * 0.5);
      float cs = 0.0;
      for (int si = 1; si <= 6; si++) {
        cs = max(cs, aoTap(d0, sampleDepthClamped(v_uv + vec2(sx * float(si), sy * float(si))), u_p.y * 1.5));
      }
      float csh = clamp(1.0 - cs * u_p.w * 0.65, 0.0, 1.0);
      col = vec4(c0.rgb * (ao * csh), c0.a);
    }
  } else if (kind == 12) {
    vec4 c0 = sampleClamped(v_uv);
    float d0 = sampleDepthClamped(v_uv);
    float dist = max(d0 - u_p.y, 0.0);
    float fog = 1.0 - exp(-dist * u_p.x);
    vec2 sun = vec2(0.5, 0.18);
    vec2 stepUv = (sun - v_uv) * 0.125;
    float openSum = 0.0;
    for (int si = 1; si <= 8; si++) {
      float wt = 1.05 - float(si) * 0.1;
      if (sampleDepthClamped(v_uv + stepUv * float(si)) >= 0.995) openSum += wt;
    }
    float scatter = exp(-length(v_uv - sun) * u_p.w);
    float shaft = (openSum * 0.125) * scatter * u_p.z * (0.25 + 0.75 * d0);
    col = vec4(mix(c0.rgb, tr, clamp(fog, 0.0, 1.0)) + tr * shaft, c0.a);
  } else if (kind == 13) {
    float tx = 1.0 / fw, ty = 1.0 / fh;
    vec4 src = sampleClamped(v_uv);
    vec3 e = src.rgb;
    vec3 b = sampleClamped(v_uv + vec2(0.0, -ty)).rgb;
    vec3 d = sampleClamped(v_uv + vec2(-tx, 0.0)).rgb;
    vec3 f = sampleClamped(v_uv + vec2(tx, 0.0)).rgb;
    vec3 h = sampleClamped(v_uv + vec2(0.0, ty)).rgb;
    vec3 mn = min(min(b, d), min(e, min(f, h)));
    vec3 mx = max(max(b, d), max(e, max(f, h)));
    vec3 head = max(vec3(max(1.0, max(mx.r, max(mx.g, mx.b)) * 1.05)) - mx, vec3(0.0));
    vec3 amp = sqrt(clamp(min(mn, head) / max(mx, vec3(0.0001)), 0.0, 1.0));
    float peak = -1.0 / mix(8.0, 5.0, clamp(u_p.x, 0.0, 1.0));
    vec3 w = amp * peak;
    vec3 num = e + (b + d + f + h) * w;
    vec3 den = max(vec3(1.0) + w * 4.0, vec3(0.0001));
    col = vec4((num / den) * tr, src.a);
  } else if (kind == 14) {
    vec4 c0 = sampleClamped(v_uv);
    float d0 = sampleDepthClamped(v_uv);
    if (d0 >= 0.9995 || u_p.x <= 0.0) {
      col = c0;
    } else {
      float tx = 1.0 / fw, ty = 1.0 / fh;
      float dl = sampleDepthClamped(v_uv + vec2(-tx, 0.0));
      float dr = sampleDepthClamped(v_uv + vec2(tx, 0.0));
      float du = sampleDepthClamped(v_uv + vec2(0.0, -ty));
      float dd = sampleDepthClamped(v_uv + vec2(0.0, ty));
      float gx = (dr - dl) * 0.5;
      float gy = (dd - du) * 0.5;
      vec3 sn = normalize(vec3(gx * 24.0, gy * 24.0, -1.0));
      float upW = clamp(-sn.y * 4.0 + 0.65, 0.0, 1.0);
      if (upW <= 0.0) {
        col = c0;
      } else {
        vec2 rawRd = vec2(-2.0 * sn.z * sn.x, -2.0 * sn.z * sn.y - 0.15);
        float rdLen = length(rawRd);
        vec2 rdir = rdLen > 0.0001 ? (rawRd / max(rdLen, 0.0001)) : vec2(0.0, -1.0);
        float stepPx = max(u_p.y, 4.0) * 0.125;
        float rayDz = max((gx * rdir.x + gy * rdir.y) * stepPx * 0.55, 0.0);
        vec2 hitUv = v_uv; float hitF = 0.0;
        vec2 stepUv = vec2(rdir.x * tx, rdir.y * ty) * stepPx;
        for (int si = 1; si <= 8; si++) {
          float sf = float(si);
          vec2 suv = v_uv + stepUv * sf;
          if (suv.x <= 0.01 || suv.x >= 0.99 || suv.y <= 0.01 || suv.y >= 0.99) break;
          float rayD = d0 + rayDz * sf;
          float sd = sampleDepthClamped(suv);
          if (sd < 0.999 && sd < (rayD - 0.0005) && (rayD - sd) < u_p.z && (d0 - sd) < u_p.z) {
            hitUv = suv;
            hitF = float(9 - si) / 9.0;
            break;
          }
        }
        if (hitF <= 0.0) {
          col = c0;
        } else {
          float ex = min(hitUv.x, 1.0 - hitUv.x);
          float ey = min(hitUv.y, 1.0 - hitUv.y);
          float ef = clamp(min(ex, ey) * u_p.w * 4.0, 0.0, 1.0);
          float hw = clamp(hitF * ef * upW * u_p.x, 0.0, 1.0);
          vec3 hc = sampleClamped(hitUv).rgb * tr;
          col = vec4(mix(c0.rgb, hc, hw), c0.a);
        }
      }
    }
  } else if (kind == 15) {
    float tx = 1.0 / fw, ty = 1.0 / fh;
    vec4 cM = sampleClamped(v_uv);
    vec3 cN = sampleClamped(v_uv + vec2(0.0, -ty)).rgb;
    vec3 cS = sampleClamped(v_uv + vec2(0.0, ty)).rgb;
    vec3 cW = sampleClamped(v_uv + vec2(-tx, 0.0)).rgb;
    vec3 cE = sampleClamped(v_uv + vec2(tx, 0.0)).rgb;
    float lM = lumaRgb(cM.rgb), lN = lumaRgb(cN), lS = lumaRgb(cS), lW = lumaRgb(cW), lE = lumaRgb(cE);
    float lMin = min(lM, min(min(lN, lS), min(lW, lE)));
    float lMax = max(lM, max(max(lN, lS), max(lW, lE)));
    float rng = lMax - lMin;
    float thr = max(u_p.z, lMax * u_p.x);
    if (rng < thr || u_p.w <= 0.0) {
      col = vec4(clamp(cM.rgb * tr, 0.0, 1.0), cM.a);
    } else {
      float lNW = lumaRgb(sampleClamped(v_uv + vec2(-tx, -ty)).rgb);
      float lNE = lumaRgb(sampleClamped(v_uv + vec2(tx, -ty)).rgb);
      float lSW = lumaRgb(sampleClamped(v_uv + vec2(-tx, ty)).rgb);
      float lSE = lumaRgb(sampleClamped(v_uv + vec2(tx, ty)).rgb);
      float edgeH = abs(lNW - 2.0 * lW + lSW) + 2.0 * abs(lN - 2.0 * lM + lS) + abs(lNE - 2.0 * lE + lSE);
      float edgeV = abs(lNW - 2.0 * lN + lNE) + 2.0 * abs(lW - 2.0 * lM + lE) + abs(lSW - 2.0 * lS + lSE);
      bool isH = edgeH >= edgeV;
      float l1 = isH ? lN : lW;
      float l2 = isH ? lS : lE;
      float g1 = abs(l1 - lM);
      float g2 = abs(l2 - lM);
      float stepSign = (g2 > g1) ? 1.0 : -1.0;
      vec2 perp = isH ? vec2(0.0, ty * stepSign) : vec2(tx * stepSign, 0.0);
      vec2 tang = isH ? vec2(tx, 0.0) : vec2(0.0, ty);
      float lAvg = (2.0 * (lN + lS + lW + lE) + (lNW + lNE + lSW + lSE)) / 12.0;
      float subBase = clamp(abs(lAvg - lM) / max(rng, 0.0001), 0.0, 1.0);
      float subSm = subBase * subBase * (3.0 - 2.0 * subBase);
      float subBlend = subSm * subSm * clamp(u_p.y, 0.0, 1.0);
      vec3 cP = sampleClamped(v_uv + perp).rgb;
      vec3 cTM = sampleClamped(v_uv - tang).rgb;
      vec3 cPTM = sampleClamped(v_uv + perp - tang).rgb;
      vec3 cTP = sampleClamped(v_uv + tang).rgb;
      vec3 cPTP = sampleClamped(v_uv + perp + tang).rgb;
      vec3 cEdge = (cM.rgb + cP) * 0.5;
      vec3 cA = (cTM + cPTM) * 0.5;
      vec3 cB = (cTP + cPTP) * 0.5;
      vec3 eMix = cEdge * 0.5 + (cA + cB) * 0.25;
      float gMax = max(g1, g2);
      float edgeW = clamp(gMax / max(rng, 0.0001) * 0.5, 0.0, 0.5);
      float w = clamp(max(edgeW, subBlend) * u_p.w, 0.0, 1.0);
      col = vec4(clamp(mix(cM.rgb, eMix, w) * tr, 0.0, 1.0), cM.a);
    }
  } else {
    col = sampleClamped(v_uv);
  }
  float outMax = (kind >= 8 && kind != 15) ? 65504.0 : 1.0;
  o_col = vec4(clamp(col.rgb, 0.0, outMax), clamp(col.a, 0.0, 1.0));
}`;

export function createM15WebGl2Backend(canvas, width, height, opts = {}, shared) {
  const {
    M15_BONES_BYTES, M15_C2D_DRAW_BYTES, M15_C3D_DRAW_BYTES,
    M15_C3D_HEADER_BYTES, M15_C3D_SCENE_BYTES, M15_DEFAULT_LIMITS,
    M15_EXT3D_BYTES, M15_MAX_I2, M15_MAX_I3, M15_MAX_INST, M15_MAX_PFX,
    M15_MAX_RTD, M15_MAX_V2, M15_MAX_V3, UNIFORMS_3D_BYTES,
    callM15Scene, clampScissor, hashRgbaWords, inRange,
    makeIdentitySkinPalette, makeMemViews, packSkinVertBytes,
    readM15D2Ex, readM15D3Ex, readM15ExtHdr, readM15PostFx, readM15RtDescs,
    readSceneHdr, spliceGlslSkinned, unpackClear, validTexDims,
  } = shared;
  const gl = canvas.getContext("webgl2", { antialias: false, depth: true, stencil: true });
  if (!gl) return null;
  let curW = Math.max(1, Math.min(8192, Math.round(width || 1)));
  let curH = Math.max(1, Math.min(8192, Math.round(height || 1)));
  let lost = false;
  let disposed = false;
  const onContextLost = (ev) => {
    ev.preventDefault();
    lost = true;
    if (!disposed && typeof opts?.onContextLost === "function") opts.onContextLost(ev);
    if (!disposed && typeof opts?.onDeviceLost === "function") opts.onDeviceLost({ reason: "destroyed", message: "webglcontextlost" });
  };
  const onContextRestored = (ev) => {
    // createM15WebRenderer (bridge.mjs) disposes and recreates the backend on webglcontextrestored
    // because handles from a lost WebGL context are permanently invalidated by the spec.
    if (!disposed && typeof opts?.onContextRestored === "function") opts.onContextRestored(ev);
  };
  const hasHdrFbo = Boolean(gl.getExtension("EXT_color_buffer_float") || gl.getExtension("EXT_color_buffer_half_float"));
  let progSh = null, progShInst = null, progShSkinInst = null;
  let prog3 = null, prog3Inst = null, prog3SkinInst = null;
  let progSky = null, prog2 = null, progPfx = null;
  try {
    const batchCompiler = createGlShaderBatchCompiler(gl);
    try {
      [progSh, progShInst, progShSkinInst, prog3, prog3Inst, prog3SkinInst, progSky, prog2, progPfx] = batchCompiler.linkBatch([
        [GLSL_M15_VS_SHADOW, GLSL_M15_FS_SHADOW],
        [GLSL_M15_VS_SHADOW_INST, GLSL_M15_FS_SHADOW],
        [GLSL_M15_VS_SHADOW_SKIN_INST, GLSL_M15_FS_SHADOW],
        [GLSL_M15_VS_3D, GLSL_M15_FS_3D],
        [GLSL_M15_VS_3D_INST, GLSL_M15_FS_3D],
        [GLSL_M15_VS_3D_SKIN_INST, GLSL_M15_FS_3D],
        [GLSL_M15_VS_SKY, GLSL_M15_FS_SKY],
        [GLSL_M15_VS_2D, GLSL_FS],
        [GLSL_M15_VS_POSTFX, GLSL_M15_FS_POSTFX],
      ]);
    } finally {
      batchCompiler.dispose();
    }
  } catch (err) {
    for (const p of [progSh, progShInst, progShSkinInst, prog3, prog3Inst, prog3SkinInst, progSky, prog2, progPfx]) {
      if (p) gl.deleteProgram(p);
    }
    throw err;
  }
  canvas.addEventListener("webglcontextlost", onContextLost);
  canvas.addEventListener("webglcontextrestored", onContextRestored);
  const bindUboBlock = (prog, name, slot) => {
    const blk = gl.getUniformBlockIndex(prog, name);
    if (blk !== gl.INVALID_INDEX) gl.uniformBlockBinding(prog, blk, slot);
  };
  const bindSkinBonesBlock = (prog) => bindUboBlock(prog, "SkinBones", 2);
  bindSkinBonesBlock(progShSkinInst);
  bindSkinBonesBlock(prog3SkinInst);
  for (const sp of [progSh, progShInst, progShSkinInst]) bindUboBlock(sp, "EnvBlock", 4);
  for (const p3 of [prog3, prog3Inst, prog3SkinInst]) {
    bindUboBlock(p3, "U3DBlock", 3);
    bindUboBlock(p3, "EnvBlock", 4);
    bindUboBlock(p3, "Ext3DBlock", 5);
  }
  const setStaticSamplers = (prog, pairs) => {
    gl.useProgram(prog);
    for (let i = 0; i < pairs.length; i++) {
      const loc = gl.getUniformLocation(prog, pairs[i][0]);
      if (loc) gl.uniform1i(loc, pairs[i][1]);
    }
  };
  const p3SmpPairs = [["u_tex", 0], ["u_shadow_tex", 1], ["u_normal_tex", 2], ["u_mr_tex", 3], ["u_em_tex", 4], ["u_env_tex", 5]];
  for (const p3 of [prog3, prog3Inst, prog3SkinInst]) setStaticSamplers(p3, p3SmpPairs);
  setStaticSamplers(prog2, [["u_tex", 0]]);
  setStaticSamplers(progPfx, [["u_src", 0], ["u_depth", 1]]);
  gl.useProgram(null);

  const locs = {
    p3Flip: gl.getUniformLocation(prog3, "u_flip_y"),
    p3IFlip: gl.getUniformLocation(prog3Inst, "u_flip_y"),
    p3SkinIFlip: gl.getUniformLocation(prog3SkinInst, "u_flip_y"),
    skyData: gl.getUniformLocation(progSky, "u_sky"), skyFlip: gl.getUniformLocation(progSky, "u_flip_y"),
    p2Vp: gl.getUniformLocation(prog2, "u_viewport"), p2Flip: gl.getUniformLocation(prog2, "u_flip_y"),
    pfxVp: gl.getUniformLocation(progPfx, "u_vp"), pfxFlip: gl.getUniformLocation(progPfx, "u_flip_y"), pfxMeta: gl.getUniformLocation(progPfx, "u_meta"), pfxP: gl.getUniformLocation(progPfx, "u_p"), pfxTint: gl.getUniformLocation(progPfx, "u_tint"),
  };

  const vb3 = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, vb3);
  gl.bufferData(gl.ARRAY_BUFFER, M15_MAX_V3 * 36, gl.DYNAMIC_DRAW);
  const tb3 = gl.createBuffer();
  let tb3Cap = M15_MAX_V3 * 16;
  let tb3VertCount = 0;
  gl.bindBuffer(gl.ARRAY_BUFFER, tb3);
  gl.bufferData(gl.ARRAY_BUFFER, tb3Cap, gl.DYNAMIC_DRAW);
  const ib3 = gl.createBuffer();
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ib3);
  gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, M15_MAX_I3 * 4, gl.DYNAMIC_DRAW);
  const instBuf = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, instBuf);
  gl.bufferData(gl.ARRAY_BUFFER, M15_MAX_INST * 80, gl.DYNAMIC_DRAW);

  const vao3 = gl.createVertexArray();
  gl.bindVertexArray(vao3);
  gl.bindBuffer(gl.ARRAY_BUFFER, vb3);
  gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 36, 0);
  gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 36, 12);
  gl.enableVertexAttribArray(2); gl.vertexAttribPointer(2, 2, gl.FLOAT, false, 36, 24);
  gl.enableVertexAttribArray(3); gl.vertexAttribPointer(3, 4, gl.UNSIGNED_BYTE, true, 36, 32);
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ib3);

  const vao3Inst = gl.createVertexArray();
  gl.bindVertexArray(vao3Inst);
  gl.bindBuffer(gl.ARRAY_BUFFER, vb3);
  gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 36, 0);
  gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 36, 12);
  gl.enableVertexAttribArray(2); gl.vertexAttribPointer(2, 2, gl.FLOAT, false, 36, 24);
  gl.enableVertexAttribArray(3); gl.vertexAttribPointer(3, 4, gl.UNSIGNED_BYTE, true, 36, 32);
  gl.bindBuffer(gl.ARRAY_BUFFER, instBuf);
  for (let i = 0; i < 5; i++) {
    gl.enableVertexAttribArray(4 + i);
    gl.vertexAttribDivisor(4 + i, 1);
  }
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ib3);

  const vaoSky = gl.createVertexArray();
  const vao2 = gl.createVertexArray();
  const vb2 = gl.createBuffer();
  const ib2 = gl.createBuffer();
  gl.bindVertexArray(vao2);
  gl.bindBuffer(gl.ARRAY_BUFFER, vb2);
  gl.bufferData(gl.ARRAY_BUFFER, M15_MAX_V2 * 20, gl.DYNAMIC_DRAW);
  gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 20, 0);
  gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 2, gl.FLOAT, false, 20, 8);
  gl.enableVertexAttribArray(2); gl.vertexAttribPointer(2, 4, gl.UNSIGNED_BYTE, true, 20, 16);
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ib2);
  gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, M15_MAX_I2 * 4, gl.DYNAMIC_DRAW);

  const vaoPfx = gl.createVertexArray();
  const vbPfx = gl.createBuffer();
  let vbPfxCap = M15_MAX_PFX * 6 * 16;
  gl.bindVertexArray(vaoPfx);
  gl.bindBuffer(gl.ARRAY_BUFFER, vbPfx);
  gl.bufferData(gl.ARRAY_BUFFER, vbPfxCap, gl.DYNAMIC_DRAW);
  gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 16, 0);
  gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 2, gl.FLOAT, false, 16, 8);
  gl.bindVertexArray(null);
  const uboAlign = Math.max(256, gl.getParameter(gl.UNIFORM_BUFFER_OFFSET_ALIGNMENT) || 256);
  const vaoC2d = gl.createVertexArray();
  const vbC2d = gl.createBuffer();
  let vbC2dCap = 8 * 6 * 16;
  gl.bindVertexArray(vaoC2d);
  gl.bindBuffer(gl.ARRAY_BUFFER, vbC2d);
  gl.bufferData(gl.ARRAY_BUFFER, vbC2dCap, gl.DYNAMIC_DRAW);
  gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 16, 0);
  gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 2, gl.FLOAT, false, 16, 8);
  gl.bindVertexArray(null);
  const vaoC2dQuad = gl.createVertexArray();
  const vbUnitQuadGl = gl.createBuffer();
  const vbC2dQuadsGl = gl.createBuffer();
  let vbC2dQuadsGlCap = 8 * 64;
  gl.bindVertexArray(vaoC2dQuad);
  gl.bindBuffer(gl.ARRAY_BUFFER, vbUnitQuadGl);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, 0, 0, 1, 1, 1, 0, 0, 1, 1, 1, 0]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 8, 0); gl.vertexAttribDivisor(0, 0);
  gl.bindBuffer(gl.ARRAY_BUFFER, vbC2dQuadsGl);
  gl.bufferData(gl.ARRAY_BUFFER, vbC2dQuadsGlCap, gl.DYNAMIC_DRAW);
  for (let qi = 0; qi < 4; qi++) {
    gl.enableVertexAttribArray(1 + qi);
    gl.vertexAttribPointer(1 + qi, 4, gl.FLOAT, false, 64, qi * 16);
    gl.vertexAttribDivisor(1 + qi, 1);
  }
  gl.bindVertexArray(null);
  const ubC2dFrame = gl.createBuffer();
  const ubC2dParams = gl.createBuffer();
  let ubC2dFrameCap = 8 * uboAlign;
  let ubC2dParamsCap = 8 * uboAlign;
  gl.bindBuffer(gl.UNIFORM_BUFFER, ubC2dFrame);
  gl.bufferData(gl.UNIFORM_BUFFER, ubC2dFrameCap, gl.DYNAMIC_DRAW);
  gl.bindBuffer(gl.UNIFORM_BUFFER, ubC2dParams);
  gl.bufferData(gl.UNIFORM_BUFFER, ubC2dParamsCap, gl.DYNAMIC_DRAW);
  const bonesUboStride = Math.ceil(M15_BONES_BYTES / uboAlign) * uboAlign;
  const glBonesUbo = gl.createBuffer();
  let glBonesUboCap = bonesUboStride;
  let glBonesStaging = new Uint8Array(bonesUboStride);
  glBonesStaging.set(new Uint8Array(makeIdentitySkinPalette().buffer), 0);
  gl.bindBuffer(gl.UNIFORM_BUFFER, glBonesUbo);
  gl.bufferData(gl.UNIFORM_BUFFER, glBonesStaging, gl.DYNAMIC_DRAW);
  const u3UboStride = Math.ceil(UNIFORMS_3D_BYTES / uboAlign) * uboAlign;
  const glU3Ubo = gl.createBuffer();
  let glU3UboCap = 64 * u3UboStride;
  let u3UboStaging = new Uint8Array(glU3UboCap);
  gl.bindBuffer(gl.UNIFORM_BUFFER, glU3Ubo);
  gl.bufferData(gl.UNIFORM_BUFFER, glU3UboCap, gl.DYNAMIC_DRAW);
  const envUboStride = Math.ceil(144 / uboAlign) * uboAlign;
  const glEnvUbo = gl.createBuffer();
  const envUboStaging = new Uint8Array(3 * envUboStride);
  const envUboF32 = new Float32Array(envUboStaging.buffer);
  gl.bindBuffer(gl.UNIFORM_BUFFER, glEnvUbo);
  gl.bufferData(gl.UNIFORM_BUFFER, envUboStaging.byteLength, gl.DYNAMIC_DRAW);
  const extUboStride = Math.ceil(M15_EXT3D_BYTES / uboAlign) * uboAlign;
  const glExt3dUbo = gl.createBuffer();
  let glExt3dUboCap = (1 + M15_MAX_RTD) * extUboStride;
  let ext3dPerRtStaging = new Uint8Array(glExt3dUboCap);
  let ext3dPerRtF32 = new Float32Array(ext3dPerRtStaging.buffer);
  gl.bindBuffer(gl.UNIFORM_BUFFER, glExt3dUbo);
  gl.bufferData(gl.UNIFORM_BUFFER, glExt3dUboCap, gl.DYNAMIC_DRAW);
  gl.bindBuffer(gl.UNIFORM_BUFFER, null);
  let skinPalCount = 0;
  const skinSd3Map = new Map();
  const skinD3xMap = new Map();
  const bindSkinAttribs = (sbuf) => {
    gl.bindBuffer(gl.ARRAY_BUFFER, sbuf);
    gl.enableVertexAttribArray(10);
    gl.vertexAttribIPointer(10, 4, gl.UNSIGNED_BYTE, 20, 0);
    gl.enableVertexAttribArray(11);
    gl.vertexAttribPointer(11, 4, gl.FLOAT, false, 20, 4);
  };
  const unbindSkinAttribs = () => {
    gl.disableVertexAttribArray(10);
    gl.disableVertexAttribArray(11);
  };

  const shKey = (slot, gen) => { const s = slot >>> 0, g = gen >>> 0; return (s < 65536 && g < 134217728) ? (g * 65536 + s) : `${s}:${g}`; };
  const INV_DEPTH = [gl.DEPTH_ATTACHMENT];
  const gs = {
    prog: null, vao: undefined, fbo: undefined, vpW: -1, vpH: -1,
    blend: -1, blendEq: -1, stMode: -1, stRef: -1, cMask: -1, stMask: -1,
    depthTest: -1, depthMask: -1, depthFunc: 0,
    cull: -1, frontFace: 0, scOn: -1, scX: -1, scY: -1, scW: -1, scH: -1,
    actTex: -1, tex: new Array(12), smp: new Array(12),
    uboBuf: new Array(6), uboOff: new Int32Array(6), uboSz: new Int32Array(6),
    instVao: null, instFirst: -1,
    p2VpW: -1, p2VpH: -1, p2Flip: 0, pfxFlip: 0, skyFlip: 0, p3Flip: 0, p3IFlip: 0, p3SkinIFlip: 0,
  };
  const resetGlState = () => {
    gs.prog = null; gs.vao = undefined; gs.fbo = undefined; gs.vpW = gs.vpH = -1;
    gs.blend = gs.blendEq = gs.stMode = gs.stRef = gs.cMask = gs.stMask = -1;
    gs.depthTest = gs.depthMask = gs.cull = gs.scOn = -1; gs.depthFunc = gs.frontFace = 0;
    gs.scX = gs.scY = gs.scW = gs.scH = -1; gs.actTex = -1;
    gs.tex.fill(undefined); gs.smp.fill(undefined);
    gs.uboBuf.fill(undefined); gs.uboOff.fill(-1); gs.uboSz.fill(-1);
    gs.instVao = null; gs.instFirst = -1;
    gs.p2VpW = gs.p2VpH = -1; gs.p2Flip = gs.pfxFlip = gs.skyFlip = gs.p3Flip = gs.p3IFlip = gs.p3SkinIFlip = 0;
  };
  const useProg = (prog) => { if (gs.prog !== prog) { gl.useProgram(prog); gs.prog = prog; } };
  const bindVao = (vao) => { if (gs.vao !== vao) { gl.bindVertexArray(vao); gs.vao = vao; } };
  const setFbo = (fbo) => { if (gs.fbo !== fbo) { gl.bindFramebuffer(gl.FRAMEBUFFER, fbo); gs.fbo = fbo; } };
  const setVp = (w, h) => { if (gs.vpW !== w || gs.vpH !== h) { gl.viewport(0, 0, w, h); gs.vpW = w; gs.vpH = h; } };
  const setScissorOff = () => { if (gs.scOn !== 0) { gl.disable(gl.SCISSOR_TEST); gs.scOn = 0; } };
  const setScissorRect = (x, y, w, h) => {
    if (gs.scOn !== 1) { gl.enable(gl.SCISSOR_TEST); gs.scOn = 1; }
    if (gs.scX !== x || gs.scY !== y || gs.scW !== w || gs.scH !== h) { gl.scissor(x, y, w, h); gs.scX = x; gs.scY = y; gs.scW = w; gs.scH = h; }
  };
  const setDepthTest = (on) => { const v = on ? 1 : 0; if (gs.depthTest !== v) { v ? gl.enable(gl.DEPTH_TEST) : gl.disable(gl.DEPTH_TEST); gs.depthTest = v; } };
  const setDepthMask = (on) => { const v = on ? 1 : 0; if (gs.depthMask !== v) { gl.depthMask(on); gs.depthMask = v; } };
  const setDepthFunc = (fn) => { if (gs.depthFunc !== fn) { gl.depthFunc(fn); gs.depthFunc = fn; } };
  const setColorMask = (on) => { const v = on ? 1 : 0; if (gs.cMask !== v) { gl.colorMask(on, on, on, on); gs.cMask = v; } };
  const setStencilMask = (m) => { if (gs.stMask !== m) { gl.stencilMask(m); gs.stMask = m; } };
  const setCull = (cm, flipY) => {
    if (cm === 0) { if (gs.cull !== 0) { gl.disable(gl.CULL_FACE); gs.cull = 0; } return; }
    if (gs.cull === -1 || gs.cull === 0) gl.enable(gl.CULL_FACE);
    const ff = flipY < 0 ? gl.CW : gl.CCW;
    if (gs.frontFace !== ff) { gl.frontFace(ff); gs.frontFace = ff; }
    if (gs.cull !== cm) { gl.cullFace(cm === 2 ? gl.FRONT : gl.BACK); gs.cull = cm; }
  };
  const bindTexUnit = (unit, tex, smp = null) => {
    if (gs.tex[unit] !== tex) {
      if (gs.actTex !== unit) { gl.activeTexture(gl.TEXTURE0 + unit); gs.actTex = unit; }
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gs.tex[unit] = tex;
    }
    if (gs.smp[unit] !== smp) { gl.bindSampler(unit, smp); gs.smp[unit] = smp; }
  };
  const bindUboRange = (slot, buf, off, sz) => {
    if (gs.uboBuf[slot] !== buf || gs.uboOff[slot] !== off || gs.uboSz[slot] !== sz) {
      gl.bindBufferRange(gl.UNIFORM_BUFFER, slot, buf, off, sz);
      gs.uboBuf[slot] = buf; gs.uboOff[slot] = off; gs.uboSz[slot] = sz;
    }
  };
  const bindInstBase = (firstInstance, vao) => {
    if (gs.instVao === vao && gs.instFirst === firstInstance) return;
    gl.bindBuffer(gl.ARRAY_BUFFER, instBuf);
    const base = firstInstance * 80;
    for (let i = 0; i < 5; i++) gl.vertexAttribPointer(4 + i, 4, gl.FLOAT, false, 80, base + i * 16);
    gs.instVao = vao; gs.instFirst = firstInstance;
  };
  const decodeBlend2d = (flags) => ((flags >>> 3) & 3) | ((flags & 64) !== 0 ? 4 : 0);
  const setGlBlend = (idx) => {
    if (gs.blend === idx) return;
    const prev = gs.blend;
    gs.blend = idx;
    if (idx === 4) {
      if (prev !== 4) gl.disable(gl.BLEND);
      return;
    }
    if (prev === -1 || prev === 4) gl.enable(gl.BLEND);
    if (idx === 6) {
      if (gs.blendEq !== gl.FUNC_REVERSE_SUBTRACT) {
        gl.blendEquationSeparate(gl.FUNC_REVERSE_SUBTRACT, gl.FUNC_ADD);
        gs.blendEq = gl.FUNC_REVERSE_SUBTRACT;
      }
      gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE, gl.ZERO, gl.ONE);
      return;
    }
    if (gs.blendEq !== gl.FUNC_ADD) {
      gl.blendEquationSeparate(gl.FUNC_ADD, gl.FUNC_ADD);
      gs.blendEq = gl.FUNC_ADD;
    }
    if (idx === 1) gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE, gl.ZERO, gl.ONE);
    else if (idx === 2) gl.blendFuncSeparate(gl.DST_COLOR, gl.ONE_MINUS_SRC_ALPHA, gl.ZERO, gl.ONE);
    else if (idx === 3) gl.blendFuncSeparate(gl.ONE, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    else if (idx === 5) gl.blendFuncSeparate(gl.ONE_MINUS_DST_COLOR, gl.ONE, gl.ZERO, gl.ONE);
    else gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
  };
  const applyGlStencil = (mode, ref) => {
    const r = mode >= 1 && mode <= 4 ? (ref & 0xFF) : 0;
    if (gs.stMode === mode && (mode === 0 || gs.stRef === r)) return;
    const prev = gs.stMode;
    gs.stMode = mode; gs.stRef = r;
    if (mode === 1) {
      if (prev <= 0) gl.enable(gl.STENCIL_TEST);
      setColorMask(false); setStencilMask(0xFF);
      gl.stencilFunc(gl.ALWAYS, r, 0xFF); gl.stencilOp(gl.KEEP, gl.KEEP, gl.REPLACE);
    } else if (mode === 2) {
      if (prev <= 0) gl.enable(gl.STENCIL_TEST);
      setColorMask(true); setStencilMask(0x00);
      gl.stencilFunc(gl.EQUAL, r, 0xFF); gl.stencilOp(gl.KEEP, gl.KEEP, gl.KEEP);
    } else if (mode === 3) {
      if (prev <= 0) gl.enable(gl.STENCIL_TEST);
      setColorMask(true); setStencilMask(0x00);
      gl.stencilFunc(gl.NOTEQUAL, r, 0xFF); gl.stencilOp(gl.KEEP, gl.KEEP, gl.KEEP);
    } else if (mode === 4) {
      if (prev <= 0) gl.enable(gl.STENCIL_TEST);
      setColorMask(true); setStencilMask(0xFF);
      gl.stencilFunc(gl.NOTEQUAL, r, 0xFF); gl.stencilOp(gl.KEEP, gl.KEEP, gl.REPLACE);
    } else {
      if (prev !== 0) gl.disable(gl.STENCIL_TEST);
      setColorMask(true); setStencilMask(0xFF);
    }
  };
  const mkTex = (tw, th, bytes, lin, hdr = false, srgb = false) => {
    const t = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, t);
    const f = lin ? gl.LINEAR : gl.NEAREST;
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, f);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, f);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    if (hdr) gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, tw, th, 0, gl.RGBA, gl.HALF_FLOAT, null);
    else gl.texImage2D(gl.TEXTURE_2D, 0, srgb ? gl.SRGB8_ALPHA8 : gl.RGBA, tw, th, 0, gl.RGBA, gl.UNSIGNED_BYTE, bytes);
    return t;
  };
  const mkDepthTex = (tw, th) => {
    const t = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_COMPARE_MODE, gl.NONE);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.DEPTH_COMPONENT32F, tw, th, 0, gl.DEPTH_COMPONENT, gl.FLOAT, null);
    return t;
  };
  const whiteTex = mkTex(1, 1, new Uint8Array([255, 255, 255, 255]), false);
  const dummyDepthTex = mkDepthTex(1, 1);
  {
    const df = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, df);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, dummyDepthTex, 0);
    gl.drawBuffers([gl.NONE]);
    gl.readBuffer(gl.NONE);
    gl.clearDepth(1.0);
    gl.clear(gl.DEPTH_BUFFER_BIT);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.deleteFramebuffer(df);
  }
  const extAniso = gl.getExtension("EXT_texture_filter_anisotropic") || gl.getExtension("WEBKIT_EXT_texture_filter_anisotropic") || gl.getExtension("MOZ_EXT_texture_filter_anisotropic");
  const maxGlAniso = extAniso ? Number(gl.getParameter(extAniso.MAX_TEXTURE_MAX_ANISOTROPY_EXT) || 1) : 1;
  const glAnisoLevels = [1, 2, 4, 8, 16];
  const mkGlSampler = (lin, rep, anisoBucket = 0, useMipmap = false) => {
    const smp = gl.createSampler();
    const isLin = lin || anisoBucket > 0;
    const minF = useMipmap ? (isLin ? gl.LINEAR_MIPMAP_LINEAR : gl.NEAREST_MIPMAP_NEAREST) : (isLin ? gl.LINEAR : gl.NEAREST);
    const magF = isLin ? gl.LINEAR : gl.NEAREST;
    const wm = rep ? gl.REPEAT : gl.CLAMP_TO_EDGE;
    gl.samplerParameteri(smp, gl.TEXTURE_MIN_FILTER, minF);
    gl.samplerParameteri(smp, gl.TEXTURE_MAG_FILTER, magF);
    gl.samplerParameteri(smp, gl.TEXTURE_WRAP_S, wm);
    gl.samplerParameteri(smp, gl.TEXTURE_WRAP_T, wm);
    if (extAniso && anisoBucket > 0 && maxGlAniso > 1) {
      gl.samplerParameterf(smp, extAniso.TEXTURE_MAX_ANISOTROPY_EXT, Math.min(glAnisoLevels[Math.min(anisoBucket, 4)], maxGlAniso));
    }
    return smp;
  };
  const glSamplers = [
    mkGlSampler(false, false, 0, false),
    mkGlSampler(true, false, 0, false),
    mkGlSampler(false, true, 0, false),
    mkGlSampler(true, true, 0, false),
  ];
  const glEnvSampler = gl.createSampler();
  gl.samplerParameteri(glEnvSampler, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.samplerParameteri(glEnvSampler, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.samplerParameteri(glEnvSampler, gl.TEXTURE_WRAP_S, gl.REPEAT);
  gl.samplerParameteri(glEnvSampler, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  const glEnvMipSampler = gl.createSampler();
  gl.samplerParameteri(glEnvMipSampler, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
  gl.samplerParameteri(glEnvMipSampler, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.samplerParameteri(glEnvMipSampler, gl.TEXTURE_WRAP_S, gl.REPEAT);
  gl.samplerParameteri(glEnvMipSampler, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  const glAnisoSamplers = new Array(64);
  const getGlSampler = (sflags, anisoBucket, useMipmap = false) => {
    const sf = sflags & 3;
    const ab = anisoBucket & 7;
    if (ab === 0 && !useMipmap) return glSamplers[sf];
    const idx = sf | (ab << 2) | (useMipmap ? 32 : 0);
    let s = glAnisoSamplers[idx];
    if (!s) {
      s = mkGlSampler((sf & 1) !== 0, (sf & 2) !== 0, ab, useMipmap);
      glAnisoSamplers[idx] = s;
    }
    return s;
  };
  let vb3Cap = M15_MAX_V3 * 36;
  let ib3Cap = M15_MAX_I3 * 4;
  let instCap = M15_MAX_INST * 80;
  let vb2Cap = M15_MAX_V2 * 20;
  let ib2Cap = M15_MAX_I2 * 4;
  let pfxVStaging = new Float32Array(M15_MAX_PFX * 6 * 4);
  const meshCache = new Map();
  const ensureGlCap = (buf, target, cap, needed) => {
    gl.bindBuffer(target, buf);
    if (needed <= cap) return cap;
    let nc = cap;
    while (nc < needed) nc *= 2;
    gl.bufferData(target, nc, gl.DYNAMIC_DRAW);
    if (target === gl.UNIFORM_BUFFER) {
      gs.uboBuf.fill(undefined); gs.uboOff.fill(-1); gs.uboSz.fill(-1);
    }
    return nc;
  };
  const syncMeshes = (descs, vertsBytes, indicesBytes) => {
    if (lost || disposed || gl.isContextLost()) return;
    gl.bindVertexArray(null);
    syncSeen.clear(); const alive = syncSeen;
    for (const m of descs) {
      if ((m.flags & 2) === 0 || !m.meshSlot) continue;
      alive.add(m.meshSlot);
      const entry = meshCache.get(m.meshSlot);
      const dirty = (m.flags & 1) !== 0;
      if (dirty || !entry || entry.gen !== m.gen) {
        const vOff = (m.vertOff >>> 0) * 36;
        const vBytes = (m.vertCount >>> 0) * 36;
        const iOff = (m.idxOff >>> 0) * 4;
        const iBytes = (m.idxCount >>> 0) * 4;
        const valid =
          vBytes > 0 &&
          iBytes > 0 &&
          vertsBytes instanceof Uint8Array &&
          indicesBytes instanceof Uint8Array &&
          inRange(vOff, vBytes, vertsBytes.byteLength) &&
          inRange(iOff, iBytes, indicesBytes.byteLength);
        if (!valid) {
          if (entry) {
            gl.deleteVertexArray(entry.vao3);
            gl.deleteVertexArray(entry.vao3Inst);
            gl.deleteBuffer(entry.vbuf);
            gl.deleteBuffer(entry.ibuf);
            if (entry.tbuf) gl.deleteBuffer(entry.tbuf);
            if (entry.sbuf) gl.deleteBuffer(entry.sbuf);
            meshCache.delete(m.meshSlot);
          }
          continue;
        }
        if (entry && entry.gen === m.gen && vBytes <= entry.vCap && iBytes <= entry.iCap) {
          gl.bindBuffer(gl.ARRAY_BUFFER, entry.vbuf);
          gl.bufferSubData(gl.ARRAY_BUFFER, 0, vertsBytes.subarray(vOff, vOff + vBytes));
          gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, entry.ibuf);
          gl.bufferSubData(gl.ELEMENT_ARRAY_BUFFER, 0, indicesBytes.subarray(iOff, iOff + iBytes));
          const nextVc = m.vertCount >>> 0;
          if (entry.tbuf && entry.tVertCount !== nextVc) { gl.deleteBuffer(entry.tbuf); entry.tbuf = null; entry.tCap = 0; entry.tVertCount = 0; entry.tGen = 0; }
          if (entry.sbuf && entry.sVertCount !== nextVc) { gl.deleteBuffer(entry.sbuf); entry.sbuf = null; entry.sCap = 0; entry.sVertCount = 0; entry.sGen = 0; }
          entry.vertCount = nextVc;
          entry.indexCount = m.idxCount >>> 0;
          continue;
        }
        let mvbuf = null;
        let mibuf = null;
        let mvao3 = null;
        let mvao3Inst = null;
        try {
          mvbuf = gl.createBuffer();
          gl.bindBuffer(gl.ARRAY_BUFFER, mvbuf);
          gl.bufferData(gl.ARRAY_BUFFER, vertsBytes.subarray(vOff, vOff + vBytes), gl.STATIC_DRAW);
          mibuf = gl.createBuffer();
          gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, mibuf);
          gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, indicesBytes.subarray(iOff, iOff + iBytes), gl.STATIC_DRAW);
          mvao3 = gl.createVertexArray();
          gl.bindVertexArray(mvao3);
          gl.bindBuffer(gl.ARRAY_BUFFER, mvbuf);
          gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 36, 0);
          gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 36, 12);
          gl.enableVertexAttribArray(2); gl.vertexAttribPointer(2, 2, gl.FLOAT, false, 36, 24);
          gl.enableVertexAttribArray(3); gl.vertexAttribPointer(3, 4, gl.UNSIGNED_BYTE, true, 36, 32);
          gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, mibuf);
          mvao3Inst = gl.createVertexArray();
          gl.bindVertexArray(mvao3Inst);
          gl.bindBuffer(gl.ARRAY_BUFFER, mvbuf);
          gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 36, 0);
          gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 36, 12);
          gl.enableVertexAttribArray(2); gl.vertexAttribPointer(2, 2, gl.FLOAT, false, 36, 24);
          gl.enableVertexAttribArray(3); gl.vertexAttribPointer(3, 4, gl.UNSIGNED_BYTE, true, 36, 32);
          gl.bindBuffer(gl.ARRAY_BUFFER, instBuf);
          for (let i = 0; i < 5; i++) {
            gl.enableVertexAttribArray(4 + i);
            gl.vertexAttribDivisor(4 + i, 1);
          }
          gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, mibuf);
          gl.bindVertexArray(null);
        } catch (err) {
          gl.bindVertexArray(null);
          if (mvao3) gl.deleteVertexArray(mvao3);
          if (mvao3Inst) gl.deleteVertexArray(mvao3Inst);
          if (mvbuf) gl.deleteBuffer(mvbuf);
          if (mibuf) gl.deleteBuffer(mibuf);
          throw err;
        }
        const nextVc = m.vertCount >>> 0;
        const keepT = Boolean(entry && entry.gen === m.gen && entry.tbuf && entry.tVertCount === nextVc);
        const keepS = Boolean(entry && entry.gen === m.gen && entry.sbuf && entry.sVertCount === nextVc);
        if (entry) {
          gl.deleteVertexArray(entry.vao3);
          gl.deleteVertexArray(entry.vao3Inst);
          gl.deleteBuffer(entry.vbuf);
          gl.deleteBuffer(entry.ibuf);
          if (entry.tbuf && !keepT) gl.deleteBuffer(entry.tbuf);
          if (entry.sbuf && !keepS) gl.deleteBuffer(entry.sbuf);
        }
        meshCache.set(m.meshSlot, {
          vbuf: mvbuf, ibuf: mibuf,
          tbuf: keepT ? entry.tbuf : null, tCap: keepT ? entry.tCap : 0, tVertCount: keepT ? entry.tVertCount : 0, tGen: keepT ? entry.tGen : 0,
          sbuf: keepS ? entry.sbuf : null, sCap: keepS ? entry.sCap : 0, sVertCount: keepS ? entry.sVertCount : 0, sGen: keepS ? entry.sGen : 0,
          vCap: vBytes, iCap: iBytes, vao3: mvao3, vao3Inst: mvao3Inst, vertCount: nextVc, indexCount: m.idxCount >>> 0, gen: m.gen >>> 0,
        });
      }
    }
    for (const [slot, entry] of meshCache.entries()) {
      if (!alive.has(slot)) {
        gl.deleteVertexArray(entry.vao3);
        gl.deleteVertexArray(entry.vao3Inst);
        gl.deleteBuffer(entry.vbuf);
        gl.deleteBuffer(entry.ibuf);
        if (entry.tbuf) gl.deleteBuffer(entry.tbuf);
        if (entry.sbuf) gl.deleteBuffer(entry.sbuf);
        meshCache.delete(slot);
      }
    }
  };

  let shadowFbo = null;
  let shadowTex = null;
  let shadowSize = 0;
  let shadowIsCsm = false;
  const ensureShadow = (sz, csmEnabled = false) => {
    const clamped = sz > 1 ? Math.max(32, Math.min(2048, sz)) : 1;
    const isCsm = Boolean(csmEnabled && clamped > 1);
    if (shadowTex && shadowSize === clamped && shadowIsCsm === isCsm) return;
    if (shadowTex) gl.deleteTexture(shadowTex);
    if (shadowFbo) gl.deleteFramebuffer(shadowFbo);
    const texW = isCsm ? clamped * 2 : clamped;
    shadowTex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, shadowTex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_COMPARE_MODE, gl.NONE);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.DEPTH_COMPONENT32F, texW, clamped, 0, gl.DEPTH_COMPONENT, gl.FLOAT, null);
    shadowFbo = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, shadowFbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, shadowTex, 0);
    gl.drawBuffers([gl.NONE]);
    gl.readBuffer(gl.NONE);
    gl.viewport(0, 0, texW, clamped);
    gl.disable(gl.SCISSOR_TEST);
    gl.depthMask(true);
    gl.clear(gl.DEPTH_BUFFER_BIT);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    shadowSize = clamped;
    shadowIsCsm = isCsm;
  };
  ensureShadow(1, false);
  const ext3dF32 = new Float32Array(240);
  const ext3dU8 = new Uint8Array(ext3dF32.buffer);
  let ext3dPalF32 = new Float32Array(240 * 8);
  let ext3dPalU8 = new Uint8Array(ext3dPalF32.buffer);
  let ext3dPalCount = 0;
  const c2dPool = [], byPassGl = [], rtDimsW = new Int32Array(128), rtDimsH = new Int32Array(128), rtPhys = new Uint8Array(128);
  const rtFlags = new Uint16Array(128), rtDepthKeep = new Uint8Array(128);
  const physToExtSlice = new Int16Array(128);
  const c3dLastFlip = new Map(), c3dLastEnv = new Map(), c3dLastExtOff = new Map();
  const c3dLastScene = new Map(), c3dLastModel = new Map(), c3dLastParams = new Map();
  const f32RangeEq = (arr, a, b, n) => {
    if (a === b) return true;
    for (let i = 0; i < n; i++) {
      if (arr[a + i] !== arr[b + i]) return false;
    }
    return true;
  };
  const c3dSharedSceneEq = (arr, a, b) => (
    a === b || (f32RangeEq(arr, a, b, 16) && f32RangeEq(arr, a + 32, b + 32, 88))
  );
  const clearVal = { r: 0, g: 0, b: 0, a: 1 }, scRectTmp = { x: 0, y: 0, w: 0, h: 0 };
  const writeQuad6 = (dst, o, x0, y0, x1, y1) => {
    dst[o]=x0; dst[o+1]=y0; dst[o+2]=0; dst[o+3]=0; dst[o+4]=x0; dst[o+5]=y1; dst[o+6]=0; dst[o+7]=1;
    dst[o+8]=x1; dst[o+9]=y1; dst[o+10]=1; dst[o+11]=1; dst[o+12]=x0; dst[o+13]=y0; dst[o+14]=0; dst[o+15]=0;
    dst[o+16]=x1; dst[o+17]=y1; dst[o+18]=1; dst[o+19]=1; dst[o+20]=x1; dst[o+21]=y0; dst[o+22]=1; dst[o+23]=0;
  };
  let ext3dDrawIdx = null;
  let c3dDrawsU32 = new Uint32Array(0);
  let c3dDrawsF32 = new Float32Array(0);
  const envArrC1 = new Float32Array(36);
  let hasExt3dPending = false;
  const c3dDecoder = new TextDecoder();
  const c3dProgCache = new Map();
  const sd3Pool = [], d3xPool = [], d2xPool = [], rtdPool = [], pfxPool = [];
  const EMPTY_U8 = new Uint8Array(0);
  let c3dDrawsStaging = EMPTY_U8;
  const c2dProgCache = new Map();
  let c2dDrawsStaging = EMPTY_U8;
  let c2dDrawsU32 = new Uint32Array(EMPTY_U8.buffer, 0, 0);
  let c2dDrawsI32 = new Int32Array(EMPTY_U8.buffer, 0, 0);
  let c2dDrawsF32 = new Float32Array(EMPTY_U8.buffer, 0, 0);
  const fbQuadF32 = new Float32Array(16), fbQuadU8 = new Uint8Array(fbQuadF32.buffer);
  let c2dSrcStaging = EMPTY_U8;
  let c2dVStaging = new Float32Array(8 * 24);
  let c2dQuadsStaging = new Uint8Array(8 * 64);
  let c2dFrameStaging = new Uint8Array(8 * uboAlign);
  let c2dParamsStaging = new Uint8Array(8 * uboAlign);
  const texCache = new Map();
  const compTexCache = new Map();
  const rtCache = new Map();
  const syncSeen = new Set();
  const seenTexSlots = new Set();
  const texMap = new Map();
  const texAnisoMap = new Map();
  const texHasMips = new Set();
  const rtSelfTex = new Map();
  const rtSelfDepth = new Map();
  const depthMapGl = new Map();
  const seenRtSlots = new Set();
  const stencilInitedGl = new Set();
  const rtBySlotGl = new Map();
  const orderedRtsGl = [];
  const rtVisitedGl = new Set();
  const rtVisitingGl = new Set();
  const copiedDepthRtsGl = new Set();
  const screenGrabGlMap = new Map();
  const ensureScreenGrabGl = (key, w, h, hdr) => {
    let sg = screenGrabGlMap.get(key);
    if (!sg || sg.w !== w || sg.h !== h || sg.hdr !== hdr) {
      if (sg) { gl.deleteFramebuffer(sg.fbo); gl.deleteTexture(sg.tex); }
      const tex = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      if (hdr) gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, w, h, 0, gl.RGBA, gl.HALF_FLOAT, null);
      else gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
      const fbo = gl.createFramebuffer();
      gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      sg = { tex, fbo, w, h, hdr };
      screenGrabGlMap.set(key, sg);
    }
    return sg;
  };
  const envArrWithTex = new Float32Array(36);
  const envArrC3d = new Float32Array(36);
  let getViews = null;

  const setExt3D = (bytes) => {
    ext3dF32.fill(0);
    ext3dPalCount = 0;
    ext3dDrawIdx = null;
    if (bytes && bytes.byteLength >= M15_EXT3D_BYTES) {
      const src = (bytes instanceof Uint8Array) ? (bytes.byteLength === M15_EXT3D_BYTES ? bytes : bytes.subarray(0, M15_EXT3D_BYTES)) : new Uint8Array(bytes.buffer, bytes.byteOffset, M15_EXT3D_BYTES);
      ext3dU8.set(src, 0);
      hasExt3dPending = true;
    } else {
      hasExt3dPending = false;
    }
  };
  const setExt3DPalette = (bytes, count, idxU32) => {
    const n = count | 0;
    const need = n * M15_EXT3D_BYTES;
    if (!bytes || n <= 0 || bytes.byteLength < need) { setExt3D(null); return; }
    if (ext3dPalF32.length < n * 240) { ext3dPalF32 = new Float32Array(n * 240); ext3dPalU8 = new Uint8Array(ext3dPalF32.buffer); }
    const src = (bytes instanceof Uint8Array) ? (bytes.byteLength === need ? bytes : bytes.subarray(0, need)) : new Uint8Array(bytes.buffer, bytes.byteOffset, need);
    ext3dPalU8.set(src, 0);
    ext3dF32.set(ext3dPalF32.subarray(0, 240), 0);
    ext3dPalCount = n;
    ext3dDrawIdx = idxU32 || null;
    hasExt3dPending = true;
  };

  const getC3dLocs = (prog) => ({
    flip: gl.getUniformLocation(prog, "u_flip_y"),
    vp: gl.getUniformLocation(prog, "u3d_vp"),
    model: gl.getUniformLocation(prog, "u3d_model"),
    lvp: gl.getUniformLocation(prog, "u3d_light_vp"),
    cam: gl.getUniformLocation(prog, "u3d_camera_pos"),
    ldir: gl.getUniformLocation(prog, "u3d_light_dir"),
    lcol: gl.getUniformLocation(prog, "u3d_light_color"),
    fcol: gl.getUniformLocation(prog, "u3d_fog_color"),
    fpar: gl.getUniformLocation(prog, "u3d_fog_params"),
    epar: gl.getUniformLocation(prog, "u3d_env_params"),
    rig: gl.getUniformLocation(prog, "u3d_rig_lights"),
    params: gl.getUniformLocation(prog, "u_params"),
    env: gl.getUniformLocation(prog, "u_env"),
    ext: gl.getUniformLocation(prog, "u_ext"),
  });
  const initC3dSamplers = (prog) => {
    setStaticSamplers(prog, [
      ["u_alb", 0], ["u_shadow", 1], ["u_aux0", 2], ["u_aux1", 3], ["u_aux2", 4], ["u_aux3", 5],
      ["u_aux4", 6], ["u_aux5", 7], ["u_aux6", 8], ["u_aux7", 9], ["u_sdepth", 10], ["u_env_tex", 11],
    ]);
  };

  const syncShaders3D = (descs, srcBytes, drawsBytes) => {
    if (lost || disposed || gl.isContextLost()) return;
    syncSeen.clear(); const alive = syncSeen;
    const src = srcBytes ? (srcBytes instanceof Uint8Array ? srcBytes : new Uint8Array(srcBytes)) : EMPTY_U8;
    if (Array.isArray(descs)) {
      let c3dBatch = null;
      const pending = [];
      for (const d of descs) {
        if (!d || !d.gen) continue;
        const skey = shKey(d.slot, d.gen);
        alive.add(skey);
        if (!c3dProgCache.has(skey)) {
          if (d.vsLen > 0 && d.vsiLen > 0 && d.fsLen > 0 &&
              d.vsOff + d.vsLen <= src.byteLength &&
              d.vsiOff + d.vsiLen <= src.byteLength &&
              d.fsOff + d.fsLen <= src.byteLength) {
            pending.push({ d, skey });
          }
        }
      }
      if (pending.length > 0) {
        c3dBatch = createGlShaderBatchCompiler(gl);
        try {
          for (let pi = 0; pi < pending.length; pi++) {
            const { d, skey } = pending[pi];
            let prog = null, progInst = null, progSh = null, progShInst = null;
            let progSkinInst = null, progShSkinInst = null;
            try {
              const vs = c3dDecoder.decode(src.subarray(d.vsOff, d.vsOff + d.vsLen));
              const vsi = c3dDecoder.decode(src.subarray(d.vsiOff, d.vsiOff + d.vsiLen));
              const fs = c3dDecoder.decode(src.subarray(d.fsOff, d.fsOff + d.fsLen));
              const hasSkin = (d.flags & 4) !== 0;
              const specs = [
                [vs, fs],
                [vsi, fs],
                [vs, GLSL_M15_FS_SHADOW],
                [vsi, GLSL_M15_FS_SHADOW],
              ];
              if (hasSkin) {
                const vsiSkin = spliceGlslSkinned(vsi);
                specs.push([vsiSkin, fs], [vsiSkin, GLSL_M15_FS_SHADOW]);
              }
              const linked = c3dBatch.linkBatch(specs);
              prog = linked[0]; progInst = linked[1]; progSh = linked[2]; progShInst = linked[3];
              if (hasSkin) {
                progSkinInst = linked[4];
                progShSkinInst = linked[5];
                bindSkinBonesBlock(progSkinInst);
                bindSkinBonesBlock(progShSkinInst);
              }
              for (const cp of [prog, progInst, progSh, progShInst, progSkinInst, progShSkinInst]) {
                if (cp) initC3dSamplers(cp);
              }
              gs.prog = null; gl.useProgram(null);
              c3dProgCache.set(skey, {
                prog, progInst, progSh, progShInst,
                progSkinInst, progShSkinInst,
                usesTangent: (d.flags & 2) !== 0,
                loc: getC3dLocs(prog), locI: getC3dLocs(progInst),
                locSh: getC3dLocs(progSh), locShI: getC3dLocs(progShInst),
                locSkinI: progSkinInst ? getC3dLocs(progSkinInst) : null,
                locShSkinI: progShSkinInst ? getC3dLocs(progShSkinInst) : null,
              });
            } catch (err) {
              for (const p of [prog, progInst, progSh, progShInst, progSkinInst, progShSkinInst]) {
                if (p) gl.deleteProgram(p);
              }
              console.warn(`[fletch] WebGL2 shader3D ${d.slot}:${d.gen} compile failed:`, err?.message || err);
              c3dProgCache.set(skey, null);
            }
          }
        } finally {
          c3dBatch.dispose();
        }
      }
    }
    for (const [skey, entry] of c3dProgCache.entries()) {
      if (!alive.has(skey)) {
        if (entry) {
          gl.deleteProgram(entry.prog);
          gl.deleteProgram(entry.progInst);
          gl.deleteProgram(entry.progSh);
          gl.deleteProgram(entry.progShInst);
          if (entry.progSkinInst) gl.deleteProgram(entry.progSkinInst);
          if (entry.progShSkinInst) gl.deleteProgram(entry.progShSkinInst);
        }
        c3dProgCache.delete(skey);
      }
    }
    const nextC3d = drawsBytes ? (drawsBytes instanceof Uint8Array ? drawsBytes : new Uint8Array(drawsBytes)) : EMPTY_U8;
    if (nextC3d.buffer !== c3dDrawsStaging.buffer || nextC3d.byteOffset !== c3dDrawsStaging.byteOffset || nextC3d.byteLength !== c3dDrawsStaging.byteLength || c3dDrawsU32.buffer !== nextC3d.buffer) {
      c3dDrawsStaging = nextC3d;
      const c3Buf = (c3dDrawsStaging.byteOffset & 3) === 0 ? c3dDrawsStaging : c3dDrawsStaging.slice();
      const c3Len = c3Buf.byteLength >>> 2;
      c3dDrawsU32 = new Uint32Array(c3Buf.buffer, c3Buf.byteOffset, c3Len);
      c3dDrawsF32 = new Float32Array(c3Buf.buffer, c3Buf.byteOffset, c3Len);
    }
  };

  const syncShaders2D = (descs, srcBytes, drawsBytes) => {
    if (lost || disposed || gl.isContextLost()) return;
    syncSeen.clear(); const alive = syncSeen;
    const src = srcBytes ? (srcBytes instanceof Uint8Array ? srcBytes : new Uint8Array(srcBytes)) : EMPTY_U8;
    if (Array.isArray(descs)) {
      const pending = [];
      for (const d of descs) {
        if (!d || !d.gen) continue;
        const skey = shKey(d.slot, d.gen);
        alive.add(skey);
        if (!c2dProgCache.has(skey)) {
          if (d.glslLen > 0 && d.glslOff + d.glslLen <= src.byteLength) {
            pending.push({ d, skey });
          }
        }
      }
      if (pending.length > 0) {
        const c2dBatch = createGlShaderBatchCompiler(gl);
        const initC2d = (prog, d, skey) => {
          bindUboBlock(prog, "UFrame", 0);
          bindUboBlock(prog, "UParams", 1);
          setStaticSamplers(prog, [
            ["_src_tex", 0], ["_depth_tex", 1], ["_shadow_tex", 2], ["_screen_tex", 3],
            ["_aux0_tex", 4], ["_aux1_tex", 5], ["_aux2_tex", 6], ["_aux3_tex", 7],
          ]);
          c2dProgCache.set(skey, {
            prog, isQuad: (d.flags & 8) !== 0,
            usesScreen: (d.flags & 16) !== 0,
            usesAux: (d.flags & 32) !== 0,
            flip: gl.getUniformLocation(prog, "u_flip_y"),
            res: gl.getUniformLocation(prog, "u_res"),
            screenFlip: gl.getUniformLocation(prog, "u_screen_flip_y"),
          });
        };
        try {
          const specs = new Array(pending.length);
          for (let pi = 0; pi < pending.length; pi++) {
            const { d } = pending[pi];
            const fs = c3dDecoder.decode(src.subarray(d.glslOff, d.glslOff + d.glslLen));
            specs[pi] = [(d.flags & 8) !== 0 ? GLSL_M15_VS_C2D_QUAD : GLSL_M15_VS_C2D, fs];
          }
          try {
            const linked = c2dBatch.linkBatch(specs);
            for (let pi = 0; pi < pending.length; pi++) {
              initC2d(linked[pi], pending[pi].d, pending[pi].skey);
            }
          } catch {
            // Fall back per-shader so one broken descriptor does not poison valid siblings.
            for (let pi = 0; pi < pending.length; pi++) {
              const { d, skey } = pending[pi];
              try {
                const prog = compileGlProgram(gl, specs[pi][0], specs[pi][1]);
                initC2d(prog, d, skey);
              } catch (err) {
                console.warn(`[fletch] WebGL2 shader2D ${d.slot}:${d.gen} compile failed:`, err?.message || err);
                c2dProgCache.set(skey, null);
              }
            }
          }
          gs.prog = null; gl.useProgram(null);
        } finally {
          c2dBatch.dispose();
        }
      }
    }
    for (const [skey, entry] of c2dProgCache.entries()) {
      if (!alive.has(skey)) {
        if (entry) gl.deleteProgram(entry.prog);
        c2dProgCache.delete(skey);
      }
    }
    if (src && src.byteLength > 0) c2dSrcStaging = src;
    const nextC2d = drawsBytes ? (drawsBytes instanceof Uint8Array ? drawsBytes : new Uint8Array(drawsBytes)) : EMPTY_U8;
    if (nextC2d.buffer !== c2dDrawsStaging.buffer || nextC2d.byteOffset !== c2dDrawsStaging.byteOffset || nextC2d.byteLength !== c2dDrawsStaging.byteLength || c2dDrawsU32.buffer !== nextC2d.buffer) {
      c2dDrawsStaging = nextC2d;
      const c2Buf = (c2dDrawsStaging.byteOffset & 3) === 0 ? c2dDrawsStaging : c2dDrawsStaging.slice();
      const c2Len = c2Buf.byteLength >>> 2;
      c2dDrawsU32 = new Uint32Array(c2Buf.buffer, c2Buf.byteOffset, c2Len);
      c2dDrawsI32 = new Int32Array(c2Buf.buffer, c2Buf.byteOffset, c2Len);
      c2dDrawsF32 = new Float32Array(c2Buf.buffer, c2Buf.byteOffset, c2Len);
    }
  };

  const syncTangents3D = (v3TangsF32, meshDescs, meshTangsF32) => {
    if (lost || disposed || gl.isContextLost()) return;
    gl.bindVertexArray(null); gs.vao = null;
    if (v3TangsF32 && v3TangsF32.length >= 4) {
      const vc = Math.floor(v3TangsF32.length / 4);
      const bytes = vc * 16;
      gl.bindBuffer(gl.ARRAY_BUFFER, tb3);
      tb3Cap = ensureGlCap(tb3, gl.ARRAY_BUFFER, tb3Cap, bytes);
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, new Uint8Array(v3TangsF32.buffer, v3TangsF32.byteOffset, bytes));
      tb3VertCount = vc;
    } else {
      tb3VertCount = 0;
    }
    if (Array.isArray(meshDescs)) {
      syncSeen.clear(); const seen = syncSeen;
      for (const md of meshDescs) {
        if (!md || !md.slot) continue;
        const entry = meshCache.get(md.slot);
        if (!entry) continue;
        const rawGen = md.gen >>> 0;
        const cleanGen = rawGen & 0x7FFFFFFF;
        if ((rawGen & 0x80000000) !== 0) {
          if (entry.tbuf && entry.tGen === cleanGen) seen.add(md.slot);
          continue;
        }
        const vc = Math.floor((md.fCount >>> 0) / 4);
        if (vc === 0 || !meshTangsF32 || !inRange(md.fOff >>> 0, vc * 4, meshTangsF32.length)) continue;
        seen.add(md.slot);
        const bytes = vc * 16;
        if (!entry.tbuf) entry.tbuf = gl.createBuffer();
        gl.bindBuffer(gl.ARRAY_BUFFER, entry.tbuf);
        const slice = new Uint8Array(meshTangsF32.buffer, meshTangsF32.byteOffset + (md.fOff >>> 0) * 4, bytes);
        if (bytes > entry.tCap) {
          gl.bufferData(gl.ARRAY_BUFFER, slice, gl.STATIC_DRAW);
          entry.tCap = bytes;
        } else {
          gl.bufferSubData(gl.ARRAY_BUFFER, 0, slice);
        }
        entry.tVertCount = vc;
        entry.tGen = cleanGen;
      }
      for (const [slot, entry] of meshCache.entries()) {
        if (!seen.has(slot) && entry.tbuf) {
          gl.deleteBuffer(entry.tbuf);
          entry.tbuf = null;
          entry.tCap = 0;
          entry.tVertCount = 0;
          entry.tGen = 0;
        }
      }
    }
  };

  const syncSkins3D = (meshDescs, jointsU8, weightsF32, palettesF32, bindings) => {
    if (lost || disposed || gl.isContextLost()) return;
    gl.bindVertexArray(null); gs.vao = null;
    skinSd3Map.clear();
    skinD3xMap.clear();
    skinPalCount = 0;
    if (palettesF32 && palettesF32.length >= 1024) {
      const pc = Math.floor(palettesF32.length / 1024);
      const totalBytes = pc * bonesUboStride;
      const pBytes = new Uint8Array(palettesF32.buffer, palettesF32.byteOffset, pc * M15_BONES_BYTES);
      gl.bindBuffer(gl.UNIFORM_BUFFER, glBonesUbo);
      const prevCap = glBonesUboCap;
      glBonesUboCap = ensureGlCap(glBonesUbo, gl.UNIFORM_BUFFER, glBonesUboCap, totalBytes);
      if (glBonesUboCap !== prevCap) { gs.uboBuf.fill(undefined); gs.uboOff.fill(-1); gs.uboSz.fill(-1); }
      if (bonesUboStride === M15_BONES_BYTES) {
        gl.bufferSubData(gl.UNIFORM_BUFFER, 0, pBytes);
      } else {
        if (totalBytes > glBonesStaging.byteLength) glBonesStaging = new Uint8Array(totalBytes);
        for (let pi = 0; pi < pc; pi++) {
          glBonesStaging.set(pBytes.subarray(pi * M15_BONES_BYTES, (pi + 1) * M15_BONES_BYTES), pi * bonesUboStride);
        }
        gl.bufferSubData(gl.UNIFORM_BUFFER, 0, glBonesStaging.subarray(0, totalBytes));
      }
      gl.bindBuffer(gl.UNIFORM_BUFFER, null);
      skinPalCount = pc;
    }
    if (Array.isArray(bindings) && skinPalCount > 0) {
      for (const b of bindings) {
        if (!b || !(b.palIdx >= 0 && b.palIdx < skinPalCount)) continue;
        if (b.tag === 1) skinSd3Map.set(b.drawIdx, b.palIdx);
        else skinD3xMap.set(b.drawIdx, b.palIdx);
      }
    }
    if (Array.isArray(meshDescs)) {
      syncSeen.clear(); const seen = syncSeen;
      for (const md of meshDescs) {
        if (!md || !md.slot) continue;
        const entry = meshCache.get(md.slot);
        if (!entry) continue;
        const rawGen = (md.gen & 0x7FFFFFFF) >>> 0;
        const reuse = ((md.gen >>> 31) & 1) !== 0;
        if (reuse) {
          if (entry.sbuf && entry.sGen === rawGen) seen.add(md.slot);
          continue;
        }
        const vc = md.vCount >>> 0;
        const vOff = md.vOff >>> 0;
        if (vc === 0 || !jointsU8 || !weightsF32 ||
            !inRange(vOff * 4, vc * 4, jointsU8.length) ||
            !inRange(vOff * 4, vc * 4, weightsF32.length)) continue;
        seen.add(md.slot);
        if (entry.sbuf && entry.sGen === rawGen && entry.sVertCount === vc) continue;
        const packed = packSkinVertBytes(jointsU8, vOff, weightsF32, vc);
        if (!entry.sbuf) entry.sbuf = gl.createBuffer();
        gl.bindBuffer(gl.ARRAY_BUFFER, entry.sbuf);
        if (packed.byteLength > entry.sCap) {
          gl.bufferData(gl.ARRAY_BUFFER, packed, gl.STATIC_DRAW);
          entry.sCap = packed.byteLength;
        } else {
          gl.bufferSubData(gl.ARRAY_BUFFER, 0, packed);
        }
        entry.sVertCount = vc;
        entry.sGen = rawGen;
      }
      for (const [slot, entry] of meshCache.entries()) {
        if (!seen.has(slot) && entry.sbuf) {
          gl.deleteBuffer(entry.sbuf);
          entry.sbuf = null;
          entry.sCap = 0;
          entry.sVertCount = 0;
          entry.sGen = 0;
        }
      }
    }
  };

  const snapSkinSd3Map = new Map();
  const snapSkinD3xMap = new Map();
  let snapTb3VertCount = 0;
  let snapExt3dPalCount = 0;
  let snapExt3dDrawIdx = null;
  let snapHasExt3d = false;
  const renderPreparedGl = (e, s, opts) => {
    const isReplay = Boolean(opts && opts.replay);
    if (isReplay) {
      tb3VertCount = snapTb3VertCount;
      skinSd3Map.clear();
      for (const [k, v] of snapSkinSd3Map) skinSd3Map.set(k, v);
      skinD3xMap.clear();
      for (const [k, v] of snapSkinD3xMap) skinD3xMap.set(k, v);
      ext3dPalCount = snapExt3dPalCount;
      ext3dDrawIdx = snapExt3dDrawIdx;
      hasExt3dPending = snapHasExt3d;
    } else {
      snapTb3VertCount = tb3VertCount;
      snapSkinSd3Map.clear();
      for (const [k, v] of skinSd3Map) snapSkinSd3Map.set(k, v);
      snapSkinD3xMap.clear();
      for (const [k, v] of skinD3xMap) snapSkinD3xMap.set(k, v);
      snapExt3dPalCount = ext3dPalCount;
      snapExt3dDrawIdx = ext3dDrawIdx;
      snapHasExt3d = hasExt3dPending;
    }
      if (lost || disposed || gl.isContextLost()) return null;
      if (!getViews) getViews = makeMemViews(e.memory);
      const mv = getViews();
      const d = readSceneHdr(e.memory, s.hdr.p);
      const ex = readM15ExtHdr(e.memory, s.ehdr.p);
      const lim = s.lim || M15_DEFAULT_LIMITS;
      if (d.v3Count > lim.maxV3 || d.i3Count > lim.maxI3 || d.d3Count > lim.maxD3 || d.u3Count > lim.maxU3 ||
          d.v2Count > lim.maxV2 || d.i2Count > lim.maxI2 || d.d2Count > lim.maxD2 || d.texCount > lim.maxTd || d.texBytes > lim.maxTp ||
          ex.shadowD3Count > lim.maxSd3 || ex.d3ExCount > lim.maxD3x || ex.instCount > lim.maxInst || ex.d2ExCount > lim.maxD2x || ex.rtCount > lim.maxRtd || ex.postfxCount > lim.maxPfx) {
        skinSd3Map.clear();
        skinD3xMap.clear();
        hasExt3dPending = false;
        ext3dPalCount = 0;
        ext3dDrawIdx = null;
        return null;
      }
      const sd3 = readM15D3Ex(e.memory, s.sd3.p, ex.shadowD3Count, sd3Pool);
      const d3x = readM15D3Ex(e.memory, s.d3x.p, ex.d3ExCount, d3xPool);
      const d2x = readM15D2Ex(e.memory, s.d2x.p, ex.d2ExCount, d2xPool);
      const rtds = readM15RtDescs(e.memory, s.rtd.p, ex.rtCount, rtdPool);
      const pfxs = readM15PostFx(e.memory, s.pfx.p, ex.postfxCount, pfxPool);
      const envRaw = mv.f32.subarray(s.env.p >>> 2, (s.env.p >>> 2) + 36);
      const skyArr = mv.f32.subarray(s.sky.p >>> 2, (s.sky.p >>> 2) + 48);
      if (!ex.hasExt3d && !hasExt3dPending) {
        ext3dF32.fill(0);
        ext3dF32[2] = 0.2;
        ext3dF32[18] = 1.0;
        ext3dF32[41] = 1.0;
      }
      const c3dCount = Math.floor(c3dDrawsStaging.byteLength / M15_C3D_DRAW_BYTES);

      seenTexSlots.clear(); texMap.clear(); texAnisoMap.clear(); texHasMips.clear();
      const tdBase = s.td.p >>> 2;
      for (let i = 0; i < d.texCount; i++) {
        const rawSlot = mv.u32[tdBase + i * 4];
        const slot = rawSlot & 0xFFFFFF;
        const aniso = (rawSlot >>> 24) & 7;
        const hasMips = ((rawSlot >>> 27) & 1) !== 0;
        const reuseCached = ((rawSlot >>> 30) & 1) !== 0;
        const srgb = (rawSlot >>> 31) !== 0;
        const tw = mv.u32[tdBase + i * 4 + 1];
        const th = mv.u32[tdBase + i * 4 + 2];
        const off = mv.u32[tdBase + i * 4 + 3];
        if (!slot) continue;
        if (reuseCached && tw === 0 && th === 0) {
          const cached = texCache.get(slot);
          if (cached && !cached.isCompressed) {
            seenTexSlots.add(slot);
            cached.aniso = aniso;
            texMap.set(slot, cached.tex);
            texAnisoMap.set(slot, aniso);
            if (cached.hasMips) texHasMips.add(slot);
          }
          continue;
        }
        if (!validTexDims(tw, th, off, d.texBytes)) continue;
        seenTexSlots.add(slot);
        const wantMips = (hasMips || aniso > 0) && (tw > 1 || th > 1);
        const byteLen = tw * th * 4;
        const [h1, h2] = hashRgbaWords(mv.u8, s.tp.p + off, byteLen);
        let cached = texCache.get(slot);
        if (!cached || cached.isCompressed || cached.w !== tw || cached.h !== th || Boolean(cached.srgb) !== srgb || Boolean(cached.hasMips) !== wantMips) {
          if (cached) gl.deleteTexture(cached.tex);
          const px = mv.u8.subarray(s.tp.p + off, s.tp.p + off + byteLen);
          cached = { tex: mkTex(tw, th, px, false, false, srgb), w: tw, h: th, srgb, aniso, hasMips: wantMips, h1, h2, byteLen };
          texCache.set(slot, cached);
          if (wantMips) {
            gl.bindTexture(gl.TEXTURE_2D, cached.tex);
            gl.generateMipmap(gl.TEXTURE_2D);
          }
          gs.tex.fill(undefined); gs.actTex = -1;
        } else {
          cached.aniso = aniso;
          if (cached.byteLen !== byteLen || cached.h1 !== h1 || cached.h2 !== h2) {
            const px = mv.u8.subarray(s.tp.p + off, s.tp.p + off + byteLen);
            gl.bindTexture(gl.TEXTURE_2D, cached.tex);
            gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, tw, th, gl.RGBA, gl.UNSIGNED_BYTE, px);
            if (wantMips) gl.generateMipmap(gl.TEXTURE_2D);
            gs.tex.fill(undefined); gs.actTex = -1;
            cached.h1 = h1;
            cached.h2 = h2;
            cached.byteLen = byteLen;
          }
        }
        texMap.set(slot, cached.tex);
        texAnisoMap.set(slot, aniso);
        if (wantMips) texHasMips.add(slot);
      }
      for (const [slot, cached] of texCache.entries()) {
        if (!seenTexSlots.has(slot)) {
          gl.deleteTexture(cached.tex);
          texCache.delete(slot);
        }
      }
      if (compTexCache.size > 0) {
        for (const [slot, cached] of compTexCache.entries()) {
          texMap.set(slot, cached.tex);
          texAnisoMap.set(slot, cached.aniso || 0);
          if ((cached.mipCount || 1) > 1) texHasMips.add(slot);
        }
      }

      const maxRtd = Math.max(M15_MAX_RTD, (lim && lim.maxRtd) || M15_MAX_RTD);
      const maxPhysRtd = Math.min(127, maxRtd);
      rtSelfTex.clear(); rtSelfDepth.clear();
      for (const rt of rtds) {
        if (rt.passSlot < 1 || rt.passSlot > 127 || rt.physSlot < 1 || rt.physSlot > maxPhysRtd || rt.width < 1 || rt.height < 1 || rt.width > 4096 || rt.height > 4096) continue;
        rtSelfTex.set(rt.passSlot, rt.texSlot);
        if (rt.depthTexSlot > 0) rtSelfDepth.set(rt.passSlot, rt.depthTexSlot);
      }
      let maxPhysSlot = 0;
      rtDimsW.fill(0); rtDimsH.fill(0); rtPhys.fill(0);
      for (let i = 0; i < rtds.length; i++) {
        const rt = rtds[i];
        if (rt.passSlot < 1 || rt.passSlot > 127 || rt.physSlot < 1 || rt.physSlot > maxPhysRtd || rt.width < 1 || rt.height < 1 || rt.width > 4096 || rt.height > 4096) continue;
        rtDimsW[rt.passSlot] = rt.width; rtDimsH[rt.passSlot] = rt.height; rtPhys[rt.passSlot] = rt.physSlot;
        if (rt.physSlot > maxPhysSlot) maxPhysSlot = rt.physSlot;
      }
      envArrWithTex.set(envRaw, 0);
      if (envArrWithTex[23] > 0.5) envArrWithTex[23] = 2.0;
      envArrC3d.set(envRaw, 0);
      envArrC3d[23] = envRaw[23] > 0.5 ? 2.0 : -1.0;
      envArrC1.set(envRaw, 0);
      if (ex.csmEnabled) {
        let csmBase = -1;
        for (let ei = 0; ei < ext3dPalCount; ei++) {
          if (ext3dPalF32[ei * 240 + 36] > 0.5) { csmBase = ei * 240; break; }
        }
        const srcC1 = csmBase >= 0 ? ext3dPalF32.subarray(csmBase + 20, csmBase + 36) : ext3dF32.subarray(20, 36);
        envArrC1.set(srcC1, 0);
      }

      // Upload U3D, Env, and compact per-active-3D-RT Ext3D UBOs once per frame.
      if (d.u3Count > 0) {
        const needU3 = d.u3Count * u3UboStride;
        if (needU3 > u3UboStaging.byteLength) u3UboStaging = new Uint8Array(needU3);
        for (let ui = 0; ui < d.u3Count; ui++) {
          const srcOff = s.u3.p + ui * UNIFORMS_3D_BYTES;
          u3UboStaging.set(mv.u8.subarray(srcOff, srcOff + UNIFORMS_3D_BYTES), ui * u3UboStride);
        }
        glU3UboCap = ensureGlCap(glU3Ubo, gl.UNIFORM_BUFFER, glU3UboCap, needU3);
        gl.bufferSubData(gl.UNIFORM_BUFFER, 0, u3UboStaging, 0, needU3);
      }
      envUboF32.set(envRaw, 0);
      envUboF32.set(envArrWithTex, envUboStride >>> 2);
      envUboF32.set(envArrC1, (envUboStride * 2) >>> 2);
      gl.bindBuffer(gl.UNIFORM_BUFFER, glEnvUbo);
      gl.bufferSubData(gl.UNIFORM_BUFFER, 0, envUboStaging);
      physToExtSlice.fill(-1);
      let activeExtSlices = 0;
      for (let i = 0; i < d3x.length; i++) {
        const rt = d3x[i].targetRt & 0xFF;
        if (rt === 0) {
          if (physToExtSlice[0] < 0) physToExtSlice[0] = activeExtSlices++;
        } else if (rt < 128) {
          const phys = rtPhys[rt] || rt;
          if (phys > 0 && phys < 128 && physToExtSlice[phys] < 0) {
            physToExtSlice[phys] = activeExtSlices++;
          }
        }
      }
      if (activeExtSlices === 0) { physToExtSlice[0] = 0; activeExtSlices = 1; }
      const extCount = ext3dPalCount > 0 ? ext3dPalCount : 1;
      const needExtBytes = activeExtSlices * extCount * extUboStride;
      if (needExtBytes > ext3dPerRtStaging.byteLength) {
        ext3dPerRtStaging = new Uint8Array(needExtBytes);
        ext3dPerRtF32 = new Float32Array(ext3dPerRtStaging.buffer);
      }
      const extSingleU8 = ext3dU8.subarray(0, M15_EXT3D_BYTES);
      const fillExtSlice = (sliceIdx, vpW, vpH) => {
        for (let ei = 0; ei < extCount; ei++) {
          const srcU8 = ext3dPalCount > 0 ? ext3dPalU8.subarray(ei * M15_EXT3D_BYTES, (ei + 1) * M15_EXT3D_BYTES) : extSingleU8;
          const off = (sliceIdx * extCount + ei) * extUboStride;
          ext3dPerRtStaging.set(srcU8, off);
          const fOff = off >>> 2;
          ext3dPerRtF32[fOff + 42] = vpW;
          ext3dPerRtF32[fOff + 43] = vpH;
        }
      };
      if (physToExtSlice[0] >= 0) fillExtSlice(physToExtSlice[0], curW, curH);
      for (let i = 0; i < rtds.length; i++) {
        const rt = rtds[i];
        const sliceIdx = (rt.physSlot > 0 && rt.physSlot <= maxPhysSlot && rtDimsW[rt.passSlot] > 0) ? physToExtSlice[rt.physSlot] : -1;
        if (sliceIdx >= 0) fillExtSlice(sliceIdx, rt.width, rt.height);
      }
      const prevExtCap = glExt3dUboCap;
      glExt3dUboCap = ensureGlCap(glExt3dUbo, gl.UNIFORM_BUFFER, glExt3dUboCap, needExtBytes);
      if (glExt3dUboCap !== prevExtCap) { gs.uboBuf.fill(undefined); gs.uboOff.fill(-1); gs.uboSz.fill(-1); }
      gl.bufferSubData(gl.UNIFORM_BUFFER, 0, ext3dPerRtStaging, 0, needExtBytes);
      gl.bindBuffer(gl.UNIFORM_BUFFER, null);
      const extOffFor = (rtSlot, d3i) => {
        const phys = rtSlot > 0 ? (rtPhys[rtSlot] || rtSlot) : 0;
        const sliceIdx = (phys >= 0 && phys < 128 && physToExtSlice[phys] >= 0) ? physToExtSlice[phys] : 0;
        const ei = (ext3dDrawIdx && d3i < ext3dDrawIdx.length && ext3dDrawIdx[d3i] < extCount) ? ext3dDrawIdx[d3i] : 0;
        return (sliceIdx * extCount + ei) * extUboStride;
      };

      bindVao(null);
      gl.bindBuffer(gl.ARRAY_BUFFER, vb3);
      if (d.v3Count > 0) {
        vb3Cap = ensureGlCap(vb3, gl.ARRAY_BUFFER, vb3Cap, d.v3Count * 36);
        gl.bufferSubData(gl.ARRAY_BUFFER, 0, mv.u8, s.v3.p, d.v3Count * 36);
      }
      if (d.i3Count > 0) {
        ib3Cap = ensureGlCap(ib3, gl.ELEMENT_ARRAY_BUFFER, ib3Cap, d.i3Count * 4);
        gl.bufferSubData(gl.ELEMENT_ARRAY_BUFFER, 0, mv.u8, s.i3.p, d.i3Count * 4);
      }
      if (ex.instCount > 0) {
        instCap = ensureGlCap(instBuf, gl.ARRAY_BUFFER, instCap, ex.instCount * 80);
        gl.bufferSubData(gl.ARRAY_BUFFER, 0, mv.u8, s.inst.p, ex.instCount * 80);
      }
      if (d.v2Count > 0) {
        vb2Cap = ensureGlCap(vb2, gl.ARRAY_BUFFER, vb2Cap, d.v2Count * 20);
        gl.bufferSubData(gl.ARRAY_BUFFER, 0, mv.u8, s.v2.p, d.v2Count * 20);
      }
      if (d.i2Count > 0) {
        ib2Cap = ensureGlCap(ib2, gl.ELEMENT_ARRAY_BUFFER, ib2Cap, d.i2Count * 4);
        gl.bufferSubData(gl.ELEMENT_ARRAY_BUFFER, 0, mv.u8, s.i2.p, d.i2Count * 4);
      }
      if (pfxs.length * 24 > pfxVStaging.length) pfxVStaging = new Float32Array(pfxs.length * 24);
      for (let pi = 0; pi < pfxs.length; pi++) {
        const pf = pfxs[pi];
        writeQuad6(pfxVStaging, pi * 24, pf.dstX, pf.dstY, pf.dstX + pf.dstW, pf.dstY + pf.dstH);
      }
      if (pfxs.length > 0) {
        vbPfxCap = ensureGlCap(vbPfx, gl.ARRAY_BUFFER, vbPfxCap, pfxs.length * 24 * 4);
        gl.bufferSubData(gl.ARRAY_BUFFER, 0, pfxVStaging, 0, pfxs.length * 24);
      }
      const c2dCount = Math.floor(c2dDrawsStaging.byteLength / M15_C2D_DRAW_BYTES);
      let c2dLen = 0;
      if (c2dCount > 0) {
        if (c2dCount * 24 > c2dVStaging.length) c2dVStaging = new Float32Array(c2dCount * 24);
        if (c2dCount * uboAlign > c2dFrameStaging.length) c2dFrameStaging = new Uint8Array(c2dCount * uboAlign);
        if (c2dCount * uboAlign > c2dParamsStaging.length) c2dParamsStaging = new Uint8Array(c2dCount * uboAlign);
        let quadByteCursor = 0;
        const growQuadsGl = (needBytes) => {
          if (needBytes <= c2dQuadsStaging.byteLength) return;
          let nc = Math.max(512, c2dQuadsStaging.byteLength);
          while (nc < needBytes) nc *= 2;
          const next = new Uint8Array(nc);
          next.set(c2dQuadsStaging.subarray(0, quadByteCursor));
          c2dQuadsStaging = next;
        };
        const c2StrideW = M15_C2D_DRAW_BYTES >>> 2;
        for (let ci = 0; ci < c2dCount; ci++) {
          const b = ci * c2StrideW;
          const sSlot = c2dDrawsU32[b], sGen = c2dDrawsU32[b + 1];
          const rawRt = c2dDrawsU32[b + 4];
          const targetRt = rawRt & 0xFF;
          const vpW = targetRt > 0 ? (rtDimsW[targetRt] || curW) : curW;
          const vpH = targetRt > 0 ? (rtDimsH[targetRt] || curH) : curH;
          const dx = c2dDrawsF32[b + 12], dy = c2dDrawsF32[b + 13], dw = c2dDrawsF32[b + 14], dh = c2dDrawsF32[b + 15];
          writeQuad6(c2dVStaging, ci * 24, (dx / vpW) * 2 - 1, 1 - (dy / vpH) * 2, ((dx + dw) / vpW) * 2 - 1, 1 - ((dy + dh) / vpH) * 2);
          const db = ci * M15_C2D_DRAW_BYTES;
          c2dFrameStaging.set(c2dDrawsStaging.subarray(db + 64, db + 96), ci * uboAlign);
          c2dParamsStaging.set(c2dDrawsStaging.subarray(db + 96, db + 352), ci * uboAlign);
          const cEnt = c2dProgCache.get(shKey(sSlot, sGen));
          let quadByteOff = 0, quadCount = 0;
          if (cEnt && cEnt.isQuad) {
            const qOff = c2dDrawsU32[b + 10], qCnt = c2dDrawsU32[b + 11];
            if (qCnt > 0 && qOff + qCnt * 64 <= c2dSrcStaging.byteLength) {
              const qb = qCnt * 64;
              growQuadsGl(quadByteCursor + qb);
              c2dQuadsStaging.set(c2dSrcStaging.subarray(qOff, qOff + qb), quadByteCursor);
              quadByteOff = quadByteCursor; quadCount = qCnt; quadByteCursor += qb;
            } else {
              growQuadsGl(quadByteCursor + 64);
              fbQuadF32[0] = dx; fbQuadF32[1] = dy; fbQuadF32[2] = dw; fbQuadF32[3] = dh;
              fbQuadF32[4] = 0; fbQuadF32[5] = 0; fbQuadF32[6] = 1; fbQuadF32[7] = 1;
              fbQuadF32[8] = 1; fbQuadF32[9] = 1; fbQuadF32[10] = 1; fbQuadF32[11] = 1;
              fbQuadF32[12] = 0; fbQuadF32[13] = 0; fbQuadF32[14] = 0; fbQuadF32[15] = 0;
              c2dQuadsStaging.set(fbQuadU8, quadByteCursor);
              quadByteOff = quadByteCursor; quadCount = 1; quadByteCursor += 64;
            }
          }
          let rec = c2dPool[c2dLen];
          if (!rec) {
            rec = { idx: 0, slot: 0, gen: 0, srcTexSlot: 0, depthTexSlot: 0, targetRt: 0, stencilMode: 0, stencilRef: 0, flags: 0, scX: 0, scY: 0, scW: 0, scH: 0, quadByteOff: 0, quadCount: 0, aux0: 0, aux1: 0, aux2: 0, aux3: 0 };
            c2dPool[c2dLen] = rec;
          }
          rec.idx = ci; rec.slot = sSlot; rec.gen = sGen; rec.srcTexSlot = c2dDrawsU32[b + 2]; rec.depthTexSlot = c2dDrawsU32[b + 3];
          rec.targetRt = targetRt; rec.stencilMode = (rawRt >>> 16) & 0xFF; rec.stencilRef = (rawRt >>> 24) & 0xFF; rec.flags = c2dDrawsU32[b + 5];
          rec.scX = c2dDrawsI32[b + 6]; rec.scY = c2dDrawsI32[b + 7]; rec.scW = c2dDrawsI32[b + 8]; rec.scH = c2dDrawsI32[b + 9];
          rec.quadByteOff = quadByteOff; rec.quadCount = quadCount;
          rec.aux0 = c2dDrawsU32[b + 88]; rec.aux1 = c2dDrawsU32[b + 89]; rec.aux2 = c2dDrawsU32[b + 90]; rec.aux3 = c2dDrawsU32[b + 91];
          c2dLen += 1;
        }
        vbC2dCap = ensureGlCap(vbC2d, gl.ARRAY_BUFFER, vbC2dCap, c2dCount * 24 * 4);
        gl.bufferSubData(gl.ARRAY_BUFFER, 0, c2dVStaging.subarray(0, c2dCount * 24));
        if (quadByteCursor > 0) {
          gl.bindBuffer(gl.ARRAY_BUFFER, vbC2dQuadsGl);
          vbC2dQuadsGlCap = ensureGlCap(vbC2dQuadsGl, gl.ARRAY_BUFFER, vbC2dQuadsGlCap, quadByteCursor);
          gl.bufferSubData(gl.ARRAY_BUFFER, 0, c2dQuadsStaging.subarray(0, quadByteCursor));
        }
        gl.bindBuffer(gl.UNIFORM_BUFFER, ubC2dFrame);
        ubC2dFrameCap = ensureGlCap(ubC2dFrame, gl.UNIFORM_BUFFER, ubC2dFrameCap, c2dCount * uboAlign);
        gl.bufferSubData(gl.UNIFORM_BUFFER, 0, c2dFrameStaging.subarray(0, c2dCount * uboAlign));
        gl.bindBuffer(gl.UNIFORM_BUFFER, ubC2dParams);
        ubC2dParamsCap = ensureGlCap(ubC2dParams, gl.UNIFORM_BUFFER, ubC2dParamsCap, c2dCount * uboAlign);
        gl.bufferSubData(gl.UNIFORM_BUFFER, 0, c2dParamsStaging.subarray(0, c2dCount * uboAlign));
        gl.bindBuffer(gl.UNIFORM_BUFFER, null);
      }

      // Per-RT phase bitset (1=bg2d, 2=bgSt, 8=p0_3d, 16=p1_3d, 32=ov2d, 64=ovSt).
      rtFlags.fill(0);
      for (let i = 0; i < d3x.length; i++) {
        const it = d3x[i], rt = it.targetRt & 0xFF;
        if (rt < 128) rtFlags[rt] |= (it.texSlot & 0x01000000) !== 0 ? 16 : 8;
      }
      for (let i = 0; i < d2x.length; i++) {
        const it = d2x[i], rt = (it.flags >>> 8) & 255;
        if (rt >= 128) continue;
        const ov = (it.flags & 1) !== 0;
        rtFlags[rt] |= ov ? 32 : 1;
        if (it.stencilMode !== 0) rtFlags[rt] |= ov ? 64 : 2;
      }
      for (let i = 0; i < pfxs.length; i++) {
        const pf = pfxs[i];
        if (pf.targetRt < 128) rtFlags[pf.targetRt] |= (pf.flags & 1) !== 0 ? 32 : 1;
      }
      for (let i = 0; i < c2dLen; i++) {
        const c2 = c2dPool[i];
        if (c2.targetRt >= 128) continue;
        const ov = (c2.flags & 1) !== 0;
        rtFlags[c2.targetRt] |= ov ? 32 : 1;
        if (c2.stencilMode !== 0) rtFlags[c2.targetRt] |= ov ? 64 : 2;
      }

      c3dLastEnv.clear();
      c3dLastExtOff.clear();
      c3dLastScene.clear();
      c3dLastModel.clear();
      c3dLastParams.clear();

      // 1. Shadow depth FBO pass (single shadow map or 2-cascade side-by-side CSM atlas).
      if (ex.hasShadow && ex.shadowMapSize > 0) {
        const prevShadowFbo = shadowFbo;
        ensureShadow(ex.shadowMapSize, ex.csmEnabled);
        if (shadowFbo !== prevShadowFbo) {
          resetGlState();
          c3dLastFlip.clear();
          c3dLastEnv.clear();
          c3dLastExtOff.clear();
          c3dLastScene.clear();
          c3dLastModel.clear();
          c3dLastParams.clear();
        }
        setFbo(shadowFbo);
        gl.viewport(0, 0, ex.csmEnabled ? shadowSize * 2 : shadowSize, shadowSize);
        gs.vpW = ex.csmEnabled ? shadowSize * 2 : shadowSize; gs.vpH = shadowSize;
        setScissorOff(); setGlBlend(4); setDepthTest(true); setDepthMask(true); setDepthFunc(gl.LESS);
        gl.clear(gl.DEPTH_BUFFER_BIT);
        const c3StrideW = M15_C3D_DRAW_BYTES >>> 2;
        let lastCasc = -1;
        for (let sdi = 0; sdi < sd3.length; sdi++) {
          const item = sd3[sdi];
          const meshSlot = (item.targetRt >>> 16) & 0xFFFF;
          const gm = meshSlot > 0 ? meshCache.get(meshSlot) : null;
          if (meshSlot > 0 && !gm) continue;
          if (item.indexCount === 0 || (gm ? !inRange(item.firstIndex, item.indexCount, gm.indexCount) : !inRange(item.firstIndex, item.indexCount, d.i3Count))) continue;
          const casc = ex.csmEnabled ? (item.targetRt & 1) : 0;
          const shC3dTag = (item.targetRt >>> 8) & 0xFF;
          const shC3dIdx1 = shC3dTag > 0 ? ((item.flags & 0xFFFF) || shC3dTag) : 0;
          const shPalIdx = skinSd3Map.get(sdi);
          const shSkinned = Boolean(shPalIdx !== undefined && shPalIdx < skinPalCount && gm && gm.sbuf && gm.sVertCount >= gm.vertCount && item.instanceCount > 0);
          if (casc !== lastCasc) {
            gl.viewport(casc * shadowSize, 0, shadowSize, shadowSize);
            gs.vpW = -1; lastCasc = casc;
          }
          const shEnv = casc === 1 ? envArrC1 : envRaw;
          if (shC3dIdx1 > 0 && shC3dIdx1 <= c3dCount) {
            const cBase4 = (shC3dIdx1 - 1) * c3StrideW;
            const cEnt = c3dProgCache.get(shKey(c3dDrawsU32[cBase4], c3dDrawsU32[cBase4 + 1]));
            if (cEnt) {
              const sOff = cBase4 + (M15_C3D_HEADER_BYTES >>> 2);
              const pOff = sOff + (M15_C3D_SCENE_BYTES >>> 2);
              const isInst = item.instanceCount > 0;
              if (isInst && !inRange(item.firstInstance, item.instanceCount, ex.instCount)) continue;
              const useSkinC3 = Boolean(isInst && shSkinned && cEnt.progShSkinInst && cEnt.locShSkinI);
              const loc = useSkinC3 ? cEnt.locShSkinI : (isInst ? cEnt.locShI : cEnt.locSh);
              const activeProg = useSkinC3 ? cEnt.progShSkinInst : (isInst ? cEnt.progShInst : cEnt.progSh);
              setColorMask(false);
              useProg(activeProg);
              for (let ai = 0; ai < 8; ai++) {
                const rv = c3dDrawsU32[cBase4 + 2 + ai], raw = rv & 0xFFFFFF;
                const aSf = raw !== 0 ? ((rv >>> 24) & 3) : 1;
                bindTexUnit(2 + ai, raw !== 0 ? (texMap.get(raw) || whiteTex) : whiteTex, getGlSampler(aSf, raw !== 0 ? (texAnisoMap.get(raw) || 0) : 0, raw !== 0 && texHasMips.has(raw)));
              }
              if (c3dLastFlip.get(activeProg) !== 1.0) { gl.uniform1f(loc.flip, 1.0); c3dLastFlip.set(activeProg, 1.0); }
              gl.uniformMatrix4fv(loc.vp, false, shEnv, 0, 16);
              gl.uniformMatrix4fv(loc.model, false, c3dDrawsF32, sOff + 16, 16);
              if (loc.cam) gl.uniform4fv(loc.cam, c3dDrawsF32, sOff + 48, 4);
              if (loc.rig) gl.uniform4fv(loc.rig, c3dDrawsF32, sOff + 72, 48);
              if (loc.params) gl.uniform4fv(loc.params, c3dDrawsF32, pOff, 256);
              const tVao = isInst ? (gm ? gm.vao3Inst : vao3Inst) : (gm ? gm.vao3 : vao3);
              bindVao(tVao);
              if (isInst) bindInstBase(item.firstInstance, tVao);
              let boundTang = false;
              if (cEnt.usesTangent) {
                const hasT = gm ? (gm.tbuf && gm.tVertCount >= gm.vertCount) : (tb3VertCount >= d.v3Count && tb3VertCount > 0);
                if (hasT) { gl.bindBuffer(gl.ARRAY_BUFFER, gm ? gm.tbuf : tb3); gl.enableVertexAttribArray(9); gl.vertexAttribPointer(9, 4, gl.FLOAT, false, 16, 0); boundTang = true; }
                else { gl.disableVertexAttribArray(9); gl.vertexAttrib4f(9, 1, 0, 0, 1); }
              }
              if (isInst) {
                if (useSkinC3) { bindSkinAttribs(gm.sbuf); bindUboRange(2, glBonesUbo, shPalIdx * bonesUboStride, M15_BONES_BYTES); }
                gl.drawElementsInstanced(gl.TRIANGLES, item.indexCount, gl.UNSIGNED_INT, item.firstIndex * 4, item.instanceCount);
                if (useSkinC3) unbindSkinAttribs();
              } else {
                gl.drawElements(gl.TRIANGLES, item.indexCount, gl.UNSIGNED_INT, item.firstIndex * 4);
              }
              if (boundTang) gl.disableVertexAttribArray(9);
              setColorMask(true);
              continue;
            }
          }
          bindUboRange(4, glEnvUbo, casc === 1 ? envUboStride * 2 : 0, 144);
          if (item.instanceCount > 0) {
            if (!inRange(item.firstInstance, item.instanceCount, ex.instCount)) continue;
            const tVao = gm ? gm.vao3Inst : vao3Inst;
            bindVao(tVao);
            bindInstBase(item.firstInstance, tVao);
            if (shSkinned) {
              useProg(progShSkinInst);
              bindSkinAttribs(gm.sbuf);
              bindUboRange(2, glBonesUbo, shPalIdx * bonesUboStride, M15_BONES_BYTES);
              gl.drawElementsInstanced(gl.TRIANGLES, item.indexCount, gl.UNSIGNED_INT, item.firstIndex * 4, item.instanceCount);
              unbindSkinAttribs();
            } else {
              useProg(progShInst);
              gl.drawElementsInstanced(gl.TRIANGLES, item.indexCount, gl.UNSIGNED_INT, item.firstIndex * 4, item.instanceCount);
            }
          } else {
            useProg(progSh);
            bindVao(gm ? gm.vao3 : vao3);
            gl.drawElements(gl.TRIANGLES, item.indexCount, gl.UNSIGNED_INT, item.firstIndex * 4);
          }
        }
        setFbo(null);
      }

      const emit3d = (rtSlot, vpW, vpH, flipY, drawSky, depthMapGl, phaseFilter = null) => {
        const selfTex = rtSlot > 0 ? (rtSelfTex.get(rtSlot) || 0) : 0;
        const selfDepth = rtSlot > 0 ? (rtSelfDepth.get(rtSlot) || 0) : 0;
        const envGlNow = ex.envMapSlot !== 0 ? (texMap.get(ex.envMapSlot) || null) : null;
        const safeEnvGl = (selfTex !== 0 && ex.envMapSlot === selfTex) ? null : envGlNow;
        const envTexGl = safeEnvGl || whiteTex;
        const envSmpGl = (safeEnvGl && texHasMips.has(ex.envMapSlot)) ? glEnvMipSampler : glEnvSampler;
        setScissorOff();
        setDepthTest(true);
        bindTexUnit(1, (ex.hasShadow && ex.shadowMapSize > 0 && shadowTex) || dummyDepthTex, null);
        const c3StrideW = M15_C3D_DRAW_BYTES >>> 2;
        for (let d3i = 0; d3i < d3x.length; d3i++) {
          const item = d3x[d3i];
          if ((item.targetRt & 0xFF) !== rtSlot) continue;
          if (phaseFilter !== null && (((item.texSlot & 0x01000000) !== 0) ? 1 : 0) !== phaseFilter) continue;
          const meshSlot = (item.targetRt >>> 16) & 0xFFFF;
          const gm = meshSlot > 0 ? meshCache.get(meshSlot) : null;
          if (meshSlot > 0 && !gm) continue;
          if (item.indexCount === 0 || (gm ? !inRange(item.firstIndex, item.indexCount, gm.indexCount) : !inRange(item.firstIndex, item.indexCount, d.i3Count)) || item.uniformIdx >= d.u3Count) continue;
          if (item.instanceCount > 0 && !inRange(item.firstInstance, item.instanceCount, ex.instCount)) continue;
          const d3PalIdx = skinD3xMap.get(d3i);
          const d3Skinned = Boolean(d3PalIdx !== undefined && d3PalIdx < skinPalCount && gm && gm.sbuf && gm.sVertCount >= gm.vertCount && item.instanceCount > 0);
          const rawSlot = item.texSlot & 65535;
          const texSflags = (item.texSlot >>> 16) & 3;
          const rsDt = (item.texSlot >>> 27) & 3;
          const rsDnw = (item.texSlot >>> 29) & 1;
          const rsCm = (item.texSlot >>> 30) & 3;
          setDepthFunc(rsDt === 2 ? gl.ALWAYS : rsDt === 1 ? gl.LEQUAL : gl.LESS);
          setDepthMask(rsDnw === 0);
          setCull(rsCm, flipY);
          const safeSlot = (selfTex !== 0 && rawSlot === selfTex) ? 0 : rawSlot;
          const texAniso = safeSlot !== 0 ? (texAnisoMap.get(safeSlot) || 0) : 0;
          const rsOpaque = (item.texSlot & 0x02000000) !== 0;
          setGlBlend(rsOpaque ? 4 : (((item.flags >>> 30) & 3) | ((item.texSlot >>> 24) & 4)));
          bindTexUnit(0, texMap.get(safeSlot) || whiteTex, getGlSampler(texSflags, texAniso, safeSlot !== 0 && texHasMips.has(safeSlot)));
          const extOff = extOffFor(rtSlot, d3i);
          const c3dTag = (item.targetRt >>> 8) & 0xFF;
          const c3dIdx1 = c3dTag > 0 ? ((item.flags & 0xFFFF) || c3dTag) : 0;
          if (c3dIdx1 > 0 && c3dIdx1 <= c3dCount) {
            const cBase4 = (c3dIdx1 - 1) * c3StrideW;
            const cEnt = c3dProgCache.get(shKey(c3dDrawsU32[cBase4], c3dDrawsU32[cBase4 + 1]));
            if (cEnt) {
              for (let ai = 0; ai < 8; ai++) {
                const rv = c3dDrawsU32[cBase4 + 2 + ai], raw = rv & 0xFFFFFF;
                const aSf = raw !== 0 ? ((rv >>> 24) & 3) : 1;
                const safe = (selfTex !== 0 && raw === selfTex) ? 0 : raw;
                bindTexUnit(2 + ai, safe !== 0 ? (texMap.get(safe) || whiteTex) : whiteTex, getGlSampler(aSf, safe !== 0 ? (texAnisoMap.get(safe) || 0) : 0, safe !== 0 && texHasMips.has(safe)));
              }
              const sdRaw = c3dDrawsU32[cBase4 + 10];
              const sdSafe = (sdRaw !== 0 && sdRaw !== selfDepth) ? sdRaw : 0;
              bindTexUnit(10, sdSafe !== 0 ? (depthMapGl.get(sdSafe) || dummyDepthTex) : dummyDepthTex, null);
              bindTexUnit(11, envTexGl, envSmpGl);
              const sOff = cBase4 + (M15_C3D_HEADER_BYTES >>> 2);
              const pOff = sOff + (M15_C3D_SCENE_BYTES >>> 2);
              const isInst = item.instanceCount > 0;
              const useSkinC3 = Boolean(isInst && d3Skinned && cEnt.progSkinInst && cEnt.locSkinI);
              const loc = useSkinC3 ? cEnt.locSkinI : (isInst ? cEnt.locI : cEnt.loc);
              const activeProg = useSkinC3 ? cEnt.progSkinInst : (isInst ? cEnt.progInst : cEnt.prog);
              useProg(activeProg);
              if (c3dLastFlip.get(activeProg) !== flipY) { gl.uniform1f(loc.flip, flipY); c3dLastFlip.set(activeProg, flipY); }
              const prevS = c3dLastScene.get(activeProg);
              if (prevS === undefined || !c3dSharedSceneEq(c3dDrawsF32, prevS, sOff)) {
                gl.uniformMatrix4fv(loc.vp, false, c3dDrawsF32, sOff, 16);
                gl.uniformMatrix4fv(loc.lvp, false, c3dDrawsF32, sOff + 32, 16);
                gl.uniform4fv(loc.cam, c3dDrawsF32, sOff + 48, 4);
                gl.uniform4fv(loc.ldir, c3dDrawsF32, sOff + 52, 4);
                gl.uniform4fv(loc.lcol, c3dDrawsF32, sOff + 56, 4);
                gl.uniform4fv(loc.fcol, c3dDrawsF32, sOff + 60, 4);
                gl.uniform4fv(loc.fpar, c3dDrawsF32, sOff + 64, 4);
                gl.uniform4fv(loc.epar, c3dDrawsF32, sOff + 68, 4);
                if (loc.rig) gl.uniform4fv(loc.rig, c3dDrawsF32, sOff + 72, 48);
                c3dLastScene.set(activeProg, sOff);
              }
              const prevM = c3dLastModel.get(activeProg);
              if (prevM === undefined || !f32RangeEq(c3dDrawsF32, prevM, sOff + 16, 16)) {
                gl.uniformMatrix4fv(loc.model, false, c3dDrawsF32, sOff + 16, 16);
                c3dLastModel.set(activeProg, sOff + 16);
              }
              if (loc.params) {
                const prevP = c3dLastParams.get(activeProg);
                if (prevP === undefined || !f32RangeEq(c3dDrawsF32, prevP, pOff, 256)) {
                  gl.uniform4fv(loc.params, c3dDrawsF32, pOff, 256);
                  c3dLastParams.set(activeProg, pOff);
                }
              }
              if (loc.env) {
                const envSrc = safeEnvGl ? envArrC3d : envRaw;
                if (c3dLastEnv.get(activeProg) !== envSrc) {
                  gl.uniform4fv(loc.env, envSrc);
                  c3dLastEnv.set(activeProg, envSrc);
                }
              }
              if (loc.ext && c3dLastExtOff.get(activeProg) !== extOff) {
                gl.uniform4fv(loc.ext, ext3dPerRtF32, extOff >>> 2, 240);
                c3dLastExtOff.set(activeProg, extOff);
              }
              const tVao = isInst ? (gm ? gm.vao3Inst : vao3Inst) : (gm ? gm.vao3 : vao3);
              bindVao(tVao);
              if (isInst) bindInstBase(item.firstInstance, tVao);
              let boundTang = false;
              if (cEnt.usesTangent) {
                const hasT = gm ? (gm.tbuf && gm.tVertCount >= gm.vertCount) : (tb3VertCount >= d.v3Count && tb3VertCount > 0);
                if (hasT) { gl.bindBuffer(gl.ARRAY_BUFFER, gm ? gm.tbuf : tb3); gl.enableVertexAttribArray(9); gl.vertexAttribPointer(9, 4, gl.FLOAT, false, 16, 0); boundTang = true; }
                else { gl.disableVertexAttribArray(9); gl.vertexAttrib4f(9, 1, 0, 0, 1); }
              }
              if (isInst) {
                if (useSkinC3) { bindSkinAttribs(gm.sbuf); bindUboRange(2, glBonesUbo, d3PalIdx * bonesUboStride, M15_BONES_BYTES); }
                gl.drawElementsInstanced(gl.TRIANGLES, item.indexCount, gl.UNSIGNED_INT, item.firstIndex * 4, item.instanceCount);
                if (useSkinC3) unbindSkinAttribs();
              } else {
                gl.drawElements(gl.TRIANGLES, item.indexCount, gl.UNSIGNED_INT, item.firstIndex * 4);
              }
              if (boundTang) gl.disableVertexAttribArray(9);
              continue;
            }
          }
          const pbrMask = item.flags & 0x3FFFFFFF;
          const rawNs = pbrMask & 1023, rawMs = (pbrMask >>> 10) & 1023, rawEs = (pbrMask >>> 20) & 1023;
          const ns = (selfTex !== 0 && rawNs === selfTex) ? 0 : rawNs;
          const ms = (selfTex !== 0 && rawMs === selfTex) ? 0 : rawMs;
          const es = (selfTex !== 0 && rawEs === selfTex) ? 0 : rawEs;
          bindTexUnit(2, ns !== 0 ? (texMap.get(ns) || whiteTex) : whiteTex, getGlSampler(ns !== 0 ? ((item.texSlot >>> 18) & 3) : 0, ns !== 0 ? (texAnisoMap.get(ns) || 0) : 0, ns !== 0 && texHasMips.has(ns)));
          bindTexUnit(3, ms !== 0 ? (texMap.get(ms) || whiteTex) : whiteTex, getGlSampler(ms !== 0 ? ((item.texSlot >>> 20) & 3) : 0, ms !== 0 ? (texAnisoMap.get(ms) || 0) : 0, ms !== 0 && texHasMips.has(ms)));
          bindTexUnit(4, es !== 0 ? (texMap.get(es) || whiteTex) : whiteTex, getGlSampler(es !== 0 ? ((item.texSlot >>> 22) & 3) : 0, es !== 0 ? (texAnisoMap.get(es) || 0) : 0, es !== 0 && texHasMips.has(es)));
          bindTexUnit(5, envTexGl, envSmpGl);
          bindUboRange(3, glU3Ubo, item.uniformIdx * u3UboStride, UNIFORMS_3D_BYTES);
          bindUboRange(4, glEnvUbo, safeEnvGl ? envUboStride : 0, 144);
          bindUboRange(5, glExt3dUbo, extOff, M15_EXT3D_BYTES);
          if (item.instanceCount > 0) {
            const tVao = gm ? gm.vao3Inst : vao3Inst;
            bindVao(tVao);
            bindInstBase(item.firstInstance, tVao);
            if (d3Skinned) {
              useProg(prog3SkinInst);
              if (gs.p3SkinIFlip !== flipY) { gl.uniform1f(locs.p3SkinIFlip, flipY); gs.p3SkinIFlip = flipY; }
              bindSkinAttribs(gm.sbuf);
              bindUboRange(2, glBonesUbo, d3PalIdx * bonesUboStride, M15_BONES_BYTES);
              gl.drawElementsInstanced(gl.TRIANGLES, item.indexCount, gl.UNSIGNED_INT, item.firstIndex * 4, item.instanceCount);
              unbindSkinAttribs();
            } else {
              useProg(prog3Inst);
              if (gs.p3IFlip !== flipY) { gl.uniform1f(locs.p3IFlip, flipY); gs.p3IFlip = flipY; }
              gl.drawElementsInstanced(gl.TRIANGLES, item.indexCount, gl.UNSIGNED_INT, item.firstIndex * 4, item.instanceCount);
            }
          } else {
            useProg(prog3);
            if (gs.p3Flip !== flipY) { gl.uniform1f(locs.p3Flip, flipY); gs.p3Flip = flipY; }
            bindVao(gm ? gm.vao3 : vao3);
            gl.drawElements(gl.TRIANGLES, item.indexCount, gl.UNSIGNED_INT, item.firstIndex * 4);
          }
        }
        if (drawSky) {
          setCull(0, flipY);
          setDepthFunc(gl.LEQUAL);
          setDepthMask(false);
          setGlBlend(4);
          useProg(progSky);
          gl.uniform4fv(locs.skyData, skyArr);
          if (gs.skyFlip !== flipY) { gl.uniform1f(locs.skyFlip, flipY); gs.skyFlip = flipY; }
          bindVao(vaoSky);
          gl.drawArrays(gl.TRIANGLES, 0, 3);
        }
        setCull(0, flipY);
        setDepthMask(true);
        setDepthFunc(gl.LESS);
      };

      const emit2dAndPfxGl = (rtSlot, physSlot, vpW, vpH, flipY, overlayMode, depthMapGl, isHdr = false, activeFbo = null) => {
        const selfTex = rtSlot > 0 ? (rtSelfTex.get(rtSlot) || 0) : 0;
        const selfDepth = rtSlot > 0 ? (rtSelfDepth.get(rtSlot) || 0) : 0;
        setDepthTest(false);
        let di = 0, pi = 0, ci = 0;
        while (di < d2x.length || pi < pfxs.length || ci < c2dLen) {
          while (di < d2x.length) {
            const it = d2x[di];
            const isClear = it.stencilMode === 5;
            if (((it.flags >>> 8) & 255) === rtSlot && (isClear || (it.indexCount > 0 && inRange(it.firstIndex, it.indexCount, d.i2Count))) &&
                (overlayMode === null || ((it.flags & 1) !== 0) === overlayMode)) break;
            di += 1;
          }
          while (pi < pfxs.length) {
            const pf = pfxs[pi];
            if (pf.targetRt === rtSlot && (overlayMode === null || ((pf.flags & 1) !== 0) === overlayMode)) break;
            pi += 1;
          }
          while (ci < c2dLen) {
            const c2 = c2dPool[ci];
            if (c2.targetRt === rtSlot && (overlayMode === null || ((c2.flags & 1) !== 0) === overlayMode)) break;
            ci += 1;
          }
          if (di >= d2x.length && pi >= pfxs.length && ci >= c2dLen) break;
          const dSeq = di < d2x.length ? (d2x[di].flags >>> 16) : 0x100000;
          const pSeq = pi < pfxs.length ? (pfxs[pi].flags >>> 16) : 0x100000;
          const cSeq = ci < c2dLen ? (c2dPool[ci].flags >>> 16) : 0x100000;
          if (dSeq <= pSeq && dSeq <= cSeq) {
            const item = d2x[di++];
            if (item.stencilMode === 5) {
              setScissorOff(); setStencilMask(0xFF);
              gl.clearStencil(item.stencilRef & 0xFF);
              gl.clear(gl.STENCIL_BUFFER_BIT);
              continue;
            }
            setGlBlend(decodeBlend2d(item.flags));
            applyGlStencil(item.stencilMode, item.stencilRef);
            if ((item.flags & 32) !== 0) {
              const sc = clampScissor(item.scX, item.scY, item.scW, item.scH, vpW, vpH, scRectTmp);
              if (sc.w <= 0 || sc.h <= 0) continue;
              setScissorRect(sc.x, flipY < 0 ? sc.y : (vpH - sc.y - sc.h), sc.w, sc.h);
            } else {
              setScissorOff();
            }
            useProg(prog2);
            if (gs.p2VpW !== vpW || gs.p2VpH !== vpH) { gl.uniform2f(locs.p2Vp, vpW, vpH); gs.p2VpW = vpW; gs.p2VpH = vpH; }
            if (gs.p2Flip !== flipY) { gl.uniform1f(locs.p2Flip, flipY); gs.p2Flip = flipY; }
            bindVao(vao2);
            const safeSlot = (selfTex !== 0 && item.texSlot === selfTex) ? 0 : item.texSlot;
            const lin = (item.flags & 2) !== 0, rep = (item.flags & 4) !== 0;
            const sf2 = (lin ? 1 : 0) | (rep ? 2 : 0);
            const aniso2 = (lin && safeSlot !== 0) ? (texAnisoMap.get(safeSlot) || 0) : 0;
            bindTexUnit(0, texMap.get(safeSlot) || whiteTex, getGlSampler(sf2, aniso2, safeSlot !== 0 && texHasMips.has(safeSlot)));
            gl.drawElements(gl.TRIANGLES, item.indexCount, gl.UNSIGNED_INT, item.firstIndex * 4);
          } else if (pSeq <= cSeq) {
            const pf = pfxs[pi], idx = pi++;
            setScissorOff();
            useProg(progPfx);
            if (gs.pfxFlip !== flipY) { gl.uniform1f(locs.pfxFlip, flipY); gs.pfxFlip = flipY; }
            const safeDepth = (selfDepth !== 0 && pf.depthTexSlot === selfDepth) ? 0 : pf.depthTexSlot;
            bindTexUnit(1, (safeDepth !== 0 && depthMapGl.get(safeDepth)) || dummyDepthTex, null);
            const safeSrc = (selfTex !== 0 && pf.srcTexSlot === selfTex) ? 0 : pf.srcTexSlot;
            bindTexUnit(0, texMap.get(safeSrc) || whiteTex, glSamplers[1]);
            bindVao(vaoPfx);
            setGlBlend(decodeBlend2d(pf.flags));
            applyGlStencil(0, 0);
            gl.uniform4f(locs.pfxVp, vpW, vpH, pf.dstW, pf.dstH);
            gl.uniform4f(locs.pfxMeta, pf.kind, pf.timeSec, 0, 0);
            gl.uniform4f(locs.pfxP, pf.p0, pf.p1, pf.p2, pf.p3);
            gl.uniform4f(locs.pfxTint, pf.tintR, pf.tintG, pf.tintB, 1);
            gl.drawArrays(gl.TRIANGLES, idx * 6, 6);
          } else {
            const c2 = c2dPool[ci++];
            const cEnt = c2dProgCache.get(shKey(c2.slot, c2.gen));
            if (!cEnt) continue;
            let hasSc = false;
            if ((c2.flags & 32) !== 0) {
              const sc = clampScissor(c2.scX, c2.scY, c2.scW, c2.scH, vpW, vpH, scRectTmp);
              if (sc.w <= 0 || sc.h <= 0) continue;
              hasSc = true;
            }
            let sgTex = null;
            if (cEnt.usesScreen) {
              const sg = ensureScreenGrabGl(physSlot, vpW, vpH, Boolean(isHdr));
              gs.fbo = undefined; gs.tex.fill(undefined); gs.actTex = -1;
              setScissorOff(); setColorMask(true);
              gl.bindFramebuffer(gl.READ_FRAMEBUFFER, activeFbo);
              gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, sg.fbo);
              gl.blitFramebuffer(0, 0, vpW, vpH, 0, 0, vpW, vpH, gl.COLOR_BUFFER_BIT, gl.NEAREST);
              gl.bindFramebuffer(gl.FRAMEBUFFER, activeFbo);
              gs.fbo = activeFbo;
              sgTex = sg.tex;
            }
            setGlBlend(decodeBlend2d(c2.flags));
            applyGlStencil(c2.stencilMode, c2.stencilRef);
            if (hasSc) setScissorRect(scRectTmp.x, flipY < 0 ? scRectTmp.y : (vpH - scRectTmp.y - scRectTmp.h), scRectTmp.w, scRectTmp.h);
            else setScissorOff();
            useProg(cEnt.prog);
            if (cEnt.flip) gl.uniform1f(cEnt.flip, flipY);
            if (cEnt.usesScreen) {
              bindTexUnit(3, sgTex, glSamplers[1]);
              if (cEnt.screenFlip) gl.uniform1f(cEnt.screenFlip, flipY);
            }
            if (cEnt.usesAux) {
              for (let ai = 0; ai < 4; ai++) {
                const rawA = ai === 0 ? c2.aux0 : (ai === 1 ? c2.aux1 : (ai === 2 ? c2.aux2 : c2.aux3));
                const as = rawA & 0xFFFFFF, aSf = as !== 0 ? ((rawA >>> 24) & 3) : 1;
                const safeA = (selfTex !== 0 && as === selfTex) ? 0 : as;
                bindTexUnit(4 + ai, texMap.get(safeA) || whiteTex, getGlSampler(aSf, safeA !== 0 ? (texAnisoMap.get(safeA) || 0) : 0, safeA !== 0 && texHasMips.has(safeA)));
              }
            }
            bindTexUnit(2, (ex.hasShadow && ex.shadowMapSize > 0 && shadowTex) || dummyDepthTex, null);
            const safeDepth = (selfDepth !== 0 && c2.depthTexSlot === selfDepth) ? 0 : c2.depthTexSlot;
            bindTexUnit(1, (safeDepth !== 0 && depthMapGl.get(safeDepth)) || dummyDepthTex, null);
            const safeSrc = (selfTex !== 0 && c2.srcTexSlot === selfTex) ? 0 : c2.srcTexSlot;
            bindTexUnit(0, texMap.get(safeSrc) || whiteTex, glSamplers[1]);
            bindUboRange(0, ubC2dFrame, c2.idx * uboAlign, 32);
            bindUboRange(1, ubC2dParams, c2.idx * uboAlign, 256);
            if (cEnt.isQuad && c2.quadCount > 0) {
              if (cEnt.res) gl.uniform2f(cEnt.res, vpW, vpH);
              bindVao(vaoC2dQuad);
              gl.bindBuffer(gl.ARRAY_BUFFER, vbC2dQuadsGl);
              for (let qi = 0; qi < 4; qi++) gl.vertexAttribPointer(1 + qi, 4, gl.FLOAT, false, 64, c2.quadByteOff + qi * 16);
              gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, c2.quadCount);
            } else {
              bindVao(vaoC2d);
              gl.drawArrays(gl.TRIANGLES, c2.idx * 6, 6);
            }
          }
        }
        applyGlStencil(0, 0);
        setScissorOff();
      };

      // 2. Allocate physical RT FBOs & evict stale RTs; publish each RT to texMap/depthMapGl only after rendering it.
      const dropSg = (k) => { const sg = screenGrabGlMap.get(k); if (sg) { gl.deleteFramebuffer(sg.fbo); gl.deleteTexture(sg.tex); screenGrabGlMap.delete(k); } };
      depthMapGl.clear(); seenRtSlots.clear(); stencilInitedGl.clear();
      for (let i = 0; i < rtds.length; i++) {
        const rt = rtds[i];
        if (rt.passSlot < 1 || rt.passSlot > 127 || rt.physSlot < 1 || rt.physSlot > maxPhysRtd || rt.width < 1 || rt.height < 1 || rt.width > 4096 || rt.height > 4096) continue;
        if (seenRtSlots.has(rt.physSlot)) {
          continue;
        }
        seenRtSlots.add(rt.physSlot);
        const wantHdr = Boolean(rt.hdr && hasHdrFbo);
        let cached = rtCache.get(rt.physSlot);
        if (!cached || cached.w !== rt.width || cached.h !== rt.height || cached.wantHdr !== wantHdr) {
          if (cached) { gl.deleteFramebuffer(cached.fbo); gl.deleteFramebuffer(cached.colorFbo); if (cached.stencilRb) gl.deleteRenderbuffer(cached.stencilRb); gl.deleteTexture(cached.depthTex); gl.deleteTexture(cached.colorTex); dropSg(rt.physSlot); }
          let actualHdr = wantHdr;
          let colorTex = mkTex(rt.width, rt.height, null, true, actualHdr);
          let depthTex = mkDepthTex(rt.width, rt.height);
          const fbo = gl.createFramebuffer();
          gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
          gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, colorTex, 0);
          gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, depthTex, 0);
          if (actualHdr && gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) {
            gl.deleteTexture(colorTex);
            actualHdr = false;
            colorTex = mkTex(rt.width, rt.height, null, true, false);
            gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, colorTex, 0);
          }
          const colorFbo = gl.createFramebuffer();
          gl.bindFramebuffer(gl.FRAMEBUFFER, colorFbo);
          gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, colorTex, 0);
          let stencilRb = gl.createRenderbuffer();
          gl.bindRenderbuffer(gl.RENDERBUFFER, stencilRb);
          gl.renderbufferStorage(gl.RENDERBUFFER, gl.STENCIL_INDEX8, rt.width, rt.height);
          gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.STENCIL_ATTACHMENT, gl.RENDERBUFFER, stencilRb);
          if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) {
            gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.STENCIL_ATTACHMENT, gl.RENDERBUFFER, null);
            gl.deleteRenderbuffer(stencilRb);
            stencilRb = null;
          }
          gl.bindRenderbuffer(gl.RENDERBUFFER, null);
          gl.bindFramebuffer(gl.FRAMEBUFFER, null);
          gs.fbo = null; gs.tex.fill(undefined); gs.actTex = -1;
          cached = { colorTex, depthTex, fbo, colorFbo, stencilRb, w: rt.width, h: rt.height, hdr: actualHdr, wantHdr };
          rtCache.set(rt.physSlot, cached);
        }
      }
      for (const [rtSlot, cached] of rtCache.entries()) {
        if (!seenRtSlots.has(rtSlot)) {
          gl.deleteFramebuffer(cached.fbo);
          gl.deleteFramebuffer(cached.colorFbo);
          if (cached.stencilRb) gl.deleteRenderbuffer(cached.stencilRb);
          gl.deleteTexture(cached.depthTex);
          gl.deleteTexture(cached.colorTex);
          dropSg(rtSlot);
          rtCache.delete(rtSlot);
        }
      }

      // 2b. Offscreen GPU RenderTexture2D FBO passes ordered by `passOrder` + topological depth/color-copy order.
      byPassGl.length = 0;
      for (let i = 0; i < rtds.length; i++) byPassGl.push(rtds[i]);
      byPassGl.sort((a, b) => (a.passOrder || 0x7FFFFFFF) - (b.passOrder || 0x7FFFFFFF));
      rtBySlotGl.clear(); for (let i = 0; i < byPassGl.length; i++) rtBySlotGl.set(byPassGl[i].passSlot, byPassGl[i]);
      orderedRtsGl.length = 0; rtVisitedGl.clear(); rtVisitingGl.clear();
      const visitRtGl = (rt) => {
        if (!rt || rtVisitedGl.has(rt.passSlot) || rtVisitingGl.has(rt.passSlot)) return;
        rtVisitingGl.add(rt.passSlot);
        if (rt.copyDepthFromRt > 0 && rt.copyDepthFromRt !== rt.passSlot) visitRtGl(rtBySlotGl.get(rt.copyDepthFromRt));
        if (rt.copyColorFromRt > 0 && rt.copyColorFromRt !== rt.passSlot) visitRtGl(rtBySlotGl.get(rt.copyColorFromRt));
        rtVisitingGl.delete(rt.passSlot);
        rtVisitedGl.add(rt.passSlot);
        orderedRtsGl.push(rt);
      };
      for (let i = 0; i < byPassGl.length; i++) visitRtGl(byPassGl[i]);
      rtDepthKeep.fill(0);
      for (let ri = 0; ri < orderedRtsGl.length; ri++) {
        const rt = orderedRtsGl[ri];
        if (rt.passSlot < 128 && rt.depthTexSlot !== 0) rtDepthKeep[rt.passSlot] = 1;
        for (let di = ri + 1; di < orderedRtsGl.length; di++) {
          const dst = orderedRtsGl[di];
          if (dst.copyDepthFromRt === rt.passSlot || (dst.physSlot === rt.physSlot && dst.preserveDepth)) {
            if (rt.passSlot < 128) rtDepthKeep[rt.passSlot] = 1;
            break;
          }
        }
      }
      copiedDepthRtsGl.clear();
      for (let ri = 0; ri < orderedRtsGl.length; ri++) {
        const rt = orderedRtsGl[ri];
        if (!seenRtSlots.has(rt.physSlot)) continue;
        const cached = rtCache.get(rt.physSlot);
        if (!cached) continue;
        if (cached.w !== rt.width || cached.h !== rt.height || cached.wantHdr !== Boolean(rt.hdr && hasHdrFbo)) continue;
        setScissorOff();
        let didCopyColorGl = false, didCopyDepthGl = false;
        if (rt.copyColorFromRt > 0) {
          const cSrcRt = rtBySlotGl.get(rt.copyColorFromRt);
          const cSrc = (cSrcRt && cSrcRt.physSlot !== rt.physSlot) ? rtCache.get(cSrcRt.physSlot) : null;
          if (cSrc && cSrc.w === cached.w && cSrc.h === cached.h && cSrc.hdr === cached.hdr) {
            gl.bindFramebuffer(gl.READ_FRAMEBUFFER, cSrc.colorFbo);
            gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, cached.colorFbo);
            gl.blitFramebuffer(0, 0, cSrc.w, cSrc.h, 0, 0, cached.w, cached.h, gl.COLOR_BUFFER_BIT, gl.NEAREST);
            gl.bindFramebuffer(gl.READ_FRAMEBUFFER, null);
            gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, null);
            gs.fbo = undefined; didCopyColorGl = true;
          }
        }
        if (rt.copyDepthFromRt > 0 && !copiedDepthRtsGl.has(rt.passSlot)) {
          const dSrcRt = rtBySlotGl.get(rt.copyDepthFromRt);
          const dSrc = (dSrcRt && dSrcRt.physSlot !== rt.physSlot) ? rtCache.get(dSrcRt.physSlot) : null;
          if (dSrc && dSrc.w === cached.w && dSrc.h === cached.h) {
            gl.bindFramebuffer(gl.READ_FRAMEBUFFER, dSrc.fbo);
            gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, cached.fbo);
            gl.blitFramebuffer(0, 0, dSrc.w, dSrc.h, 0, 0, cached.w, cached.h, gl.DEPTH_BUFFER_BIT, gl.NEAREST);
            gl.bindFramebuffer(gl.READ_FRAMEBUFFER, null);
            gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, null);
            gs.fbo = undefined; didCopyDepthGl = true;
          }
        }
        const loadColorGl = rt.preserveColor || didCopyColorGl;
        const loadDepthGl = rt.preserveDepth || didCopyDepthGl || copiedDepthRtsGl.has(rt.passSlot);
        copiedDepthRtsGl.delete(rt.passSlot);
        const rc = unpackClear(rt.clearRgba, clearVal);
        const rf = rt.passSlot < 128 ? rtFlags[rt.passSlot] : 0;
        const hasBg2d = (rf & 1) !== 0, hasBgSt = (rf & 2) !== 0;
        const has3dP0 = (rf & 8) !== 0, has3dP1 = (rf & 16) !== 0;
        const hasOv2d = (rf & 32) !== 0, hasOvSt = (rf & 64) !== 0;
        const rtHasSkyGl = (ex.hasSkybox & 1) !== 0 && (ex.hasSkybox >>> 8) === rt.passSlot;
        const hasAny3d = has3dP0 || rtHasSkyGl || has3dP1;
        let needStClear = Boolean(cached.stencilRb && (!(rt.preserveColor || rt.preserveDepth) || !stencilInitedGl.has(rt.physSlot)));
        if (!hasAny3d) {
          if (rt.depthTexSlot !== 0 && !loadDepthGl) {
            setFbo(cached.fbo); setVp(rt.width, rt.height); setDepthMask(true);
            gl.clearDepth(1.0); gl.clear(gl.DEPTH_BUFFER_BIT);
          }
          setFbo(cached.colorFbo); setVp(rt.width, rt.height);
          let cBits = 0;
          if (!loadColorGl) { gl.clearColor(rc.r, rc.g, rc.b, rc.a); cBits |= gl.COLOR_BUFFER_BIT; }
          if ((hasBgSt || hasOvSt) && needStClear) { setStencilMask(0xFF); gl.clearStencil(0); cBits |= gl.STENCIL_BUFFER_BIT; stencilInitedGl.add(rt.physSlot); }
          if (cBits !== 0) gl.clear(cBits);
          if (hasBg2d) emit2dAndPfxGl(rt.passSlot, rt.physSlot, rt.width, rt.height, -1.0, false, depthMapGl, cached.hdr, cached.colorFbo);
          if (rt.depthTexSlot !== 0) depthMapGl.set(rt.depthTexSlot, cached.depthTex);
          if (hasOv2d) emit2dAndPfxGl(rt.passSlot, rt.physSlot, rt.width, rt.height, -1.0, true, depthMapGl, cached.hdr, cached.colorFbo);
        } else {
          setFbo(cached.fbo); setVp(rt.width, rt.height);
          let cBits = 0;
          if (!loadColorGl) { gl.clearColor(rc.r, rc.g, rc.b, rc.a); cBits |= gl.COLOR_BUFFER_BIT; }
          if (!loadDepthGl) { setDepthMask(true); gl.clearDepth(1.0); cBits |= gl.DEPTH_BUFFER_BIT; }
          if (cBits !== 0) gl.clear(cBits);
          if (hasBg2d) {
            setFbo(cached.colorFbo);
            if (hasBgSt && needStClear) { setStencilMask(0xFF); gl.clearStencil(0); gl.clear(gl.STENCIL_BUFFER_BIT); stencilInitedGl.add(rt.physSlot); needStClear = false; }
            emit2dAndPfxGl(rt.passSlot, rt.physSlot, rt.width, rt.height, -1.0, false, depthMapGl, cached.hdr, cached.colorFbo);
            setFbo(cached.fbo);
          }
          if (has3dP0 || rtHasSkyGl) emit3d(rt.passSlot, rt.width, rt.height, -1.0, rtHasSkyGl, depthMapGl, 0);
          if (has3dP1) {
            for (let di = ri + 1; di < orderedRtsGl.length; di++) {
              const dstRt = orderedRtsGl[di];
              if (dstRt.copyDepthFromRt !== rt.passSlot || dstRt.physSlot === rt.physSlot) continue;
              let clashGl = false;
              for (let k = ri + 1; k < di; k++) if (orderedRtsGl[k].physSlot === dstRt.physSlot) { clashGl = true; break; }
              if (clashGl) continue;
              const dstCached = rtCache.get(dstRt.physSlot);
              if (dstCached && dstCached.w === cached.w && dstCached.h === cached.h) {
                gl.bindFramebuffer(gl.READ_FRAMEBUFFER, cached.fbo);
                gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, dstCached.fbo);
                gl.blitFramebuffer(0, 0, cached.w, cached.h, 0, 0, dstCached.w, dstCached.h, gl.DEPTH_BUFFER_BIT, gl.NEAREST);
                gl.bindFramebuffer(gl.READ_FRAMEBUFFER, null);
                gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, null);
                gs.fbo = undefined;
                copiedDepthRtsGl.add(dstRt.passSlot);
                if (dstRt.depthTexSlot !== 0) depthMapGl.set(dstRt.depthTexSlot, dstCached.depthTex);
              }
            }
            setFbo(cached.fbo);
            emit3d(rt.passSlot, rt.width, rt.height, -1.0, false, depthMapGl, 1);
          }
          if (rt.passSlot < 128 && !rtDepthKeep[rt.passSlot] && typeof gl.invalidateFramebuffer === "function") {
            gl.invalidateFramebuffer(gl.FRAMEBUFFER, INV_DEPTH);
          }
          if (rt.depthTexSlot !== 0) depthMapGl.set(rt.depthTexSlot, cached.depthTex);
          if (hasOv2d) {
            setFbo(cached.colorFbo);
            if (hasOvSt && needStClear) { setStencilMask(0xFF); gl.clearStencil(0); gl.clear(gl.STENCIL_BUFFER_BIT); stencilInitedGl.add(rt.physSlot); }
            emit2dAndPfxGl(rt.passSlot, rt.physSlot, rt.width, rt.height, -1.0, true, depthMapGl, cached.hdr, cached.colorFbo);
          }
        }
        if (rt.texSlot !== 0) texMap.set(rt.texSlot, cached.colorTex);
      }

      // 3. Main canvas pass.
      setFbo(null);
      setVp(curW, curH);
      setScissorOff(); setColorMask(true); setStencilMask(0xFF); setDepthMask(true);
      const mc = unpackClear(d.clearRgba, clearVal);
      gl.clearColor(mc.r, mc.g, mc.b, mc.a);
      gl.clearDepth(1.0);
      gl.clearStencil(0);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT | gl.STENCIL_BUFFER_BIT);
      const mf = rtFlags[0];
      const mainHasSkyGl = (ex.hasSkybox & 1) !== 0 && (ex.hasSkybox >>> 8) === 0;
      if ((mf & 1) !== 0) emit2dAndPfxGl(0, 0, curW, curH, 1.0, false, depthMapGl, false, null);
      if ((mf & (8 | 16)) !== 0 || mainHasSkyGl) emit3d(0, curW, curH, 1.0, mainHasSkyGl, depthMapGl);
      if ((mf & 32) !== 0) emit2dAndPfxGl(0, 0, curW, curH, 1.0, true, depthMapGl, false, null);
      bindVao(null);
      tb3VertCount = 0;
      skinSd3Map.clear();
      skinD3xMap.clear();
      hasExt3dPending = false;
      ext3dPalCount = 0;
      ext3dDrawIdx = null;
      return { d, ex };
  };
  const extS3tc = gl.getExtension("WEBGL_compressed_texture_s3tc");
  const extS3tcSrgb = gl.getExtension("WEBGL_compressed_texture_s3tc_srgb");
  const extBptc = gl.getExtension("EXT_texture_compression_bptc");
  const extAstc = gl.getExtension("WEBGL_compressed_texture_astc");
  const compressedTexMask = 3
    | (extS3tc ? (1 << 2) : 0)
    | (extS3tcSrgb ? (1 << 3) : 0)
    | (extBptc ? (1 << 4) | (1 << 5) : 0)
    | (extAstc ? (1 << 6) | (1 << 7) : 0);
  const syncCompressedTextures = (descs, bytes) => {
    if (lost || disposed || gl.isContextLost()) return;
    const glIntFmts = [
      gl.RGBA8, gl.SRGB8_ALPHA8,
      extS3tc ? extS3tc.COMPRESSED_RGBA_S3TC_DXT5_EXT : 0,
      extS3tcSrgb ? extS3tcSrgb.COMPRESSED_SRGB_ALPHA_S3TC_DXT5_EXT : 0,
      extBptc ? extBptc.COMPRESSED_RGBA_BPTC_UNORM_EXT : 0,
      extBptc ? extBptc.COMPRESSED_SRGB_ALPHA_BPTC_UNORM_EXT : 0,
      extAstc ? extAstc.COMPRESSED_RGBA_ASTC_4x4_KHR : 0,
      extAstc ? extAstc.COMPRESSED_SRGB8_ALPHA8_ASTC_4x4_KHR : 0,
    ];
    syncSeen.clear(); const seen = syncSeen;
    for (const cd of descs || []) {
      if (!cd.slot || cd.fmt > 7 || (compressedTexMask & (1 << cd.fmt)) === 0) continue;
      if (cd.width < 1 || cd.height < 1 || cd.width > 8192 || cd.height > 8192 || cd.mipCount < 1 || cd.mipCount > 16) continue;
      let maxMips = 1, maxDim = Math.max(cd.width, cd.height);
      while (maxDim > 1) { maxDim >>>= 1; maxMips += 1; }
      if (cd.mipCount > maxMips) continue;
      if (cd.byteOffset + cd.byteLen > bytes.byteLength) continue;
      const isBlk = cd.fmt >= 2;
      if (isBlk && ((cd.width & 3) !== 0 || (cd.height & 3) !== 0)) continue;
      const intFmt = glIntFmts[cd.fmt];
      if (!intFmt) continue;
      let validMips = 0, probeCur = cd.byteOffset;
      for (let lv = 0; lv < cd.mipCount; lv++) {
        const mw = Math.max(1, cd.width >>> lv), mh = Math.max(1, cd.height >>> lv);
        const bx = isBlk ? Math.ceil(mw / 4) : mw, by = isBlk ? Math.ceil(mh / 4) : mh;
        const sz = isBlk ? bx * by * 16 : mw * mh * 4;
        if (probeCur + sz > cd.byteOffset + cd.byteLen) break;
        probeCur += sz;
        validMips += 1;
      }
      if (validMips < cd.mipCount) {
        console.warn(`[fletch] compressed texture slot ${cd.slot} truncated (${validMips}/${cd.mipCount} mips fit in ${cd.byteLen}B)`);
      }
      let cached = compTexCache.get(cd.slot);
      if (validMips === 0) {
        if (cached) { gl.deleteTexture(cached.tex); compTexCache.delete(cd.slot); }
        continue;
      }
      seen.add(cd.slot);
      const [h1, h2] = hashRgbaWords(bytes, cd.byteOffset, cd.byteLen);
      const cAniso = ((cd.pad || 0) >>> 2) & 7;
      if (cached && cached.w === cd.width && cached.h === cd.height && cached.fmt === cd.fmt && (cached.mipCount || 1) === validMips && cached.byteLen === cd.byteLen && cached.h1 === h1 && cached.h2 === h2) {
        cached.aniso = cAniso;
        continue;
      }
      if (cached && (cached.w !== cd.width || cached.h !== cd.height || cached.fmt !== cd.fmt || (cached.mipCount || 1) !== validMips)) {
        gl.deleteTexture(cached.tex);
        cached = null;
      }
      if (!cached) {
        const t = gl.createTexture();
        cached = { tex: t, w: cd.width, h: cd.height, fmt: cd.fmt, mipCount: validMips, byteLen: cd.byteLen, h1, h2, aniso: cAniso, isCompressed: true };
        compTexCache.set(cd.slot, cached);
      } else {
        cached.aniso = cAniso;
        cached.byteLen = cd.byteLen;
        cached.h1 = h1;
        cached.h2 = h2;
      }
      gl.bindTexture(gl.TEXTURE_2D, cached.tex);
      gs.tex.fill(undefined); gs.actTex = -1;
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, validMips > 1 ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAX_LEVEL, Math.max(0, validMips - 1));
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      let cur = cd.byteOffset;
      for (let lv = 0; lv < validMips; lv++) {
        const mw = Math.max(1, cd.width >>> lv);
        const mh = Math.max(1, cd.height >>> lv);
        const bx = isBlk ? Math.ceil(mw / 4) : mw;
        const by = isBlk ? Math.ceil(mh / 4) : mh;
        const sz = isBlk ? bx * by * 16 : mw * mh * 4;
        if (cur + sz > cd.byteOffset + cd.byteLen) break;
        const slice = bytes.subarray(cur, cur + sz);
        if (isBlk) gl.compressedTexImage2D(gl.TEXTURE_2D, lv, intFmt, mw, mh, 0, slice);
        else gl.texImage2D(gl.TEXTURE_2D, lv, intFmt, mw, mh, 0, gl.RGBA, gl.UNSIGNED_BYTE, slice);
        cur += sz;
      }
    }
    for (const [slot, cached] of compTexCache.entries()) {
      if (!seen.has(slot)) {
        gl.deleteTexture(cached.tex);
        compTexCache.delete(slot);
      }
    }
  };
  const resize = (newW, newH, dpr = 1) => {
    const scale = (Number.isFinite(dpr) && dpr > 0) ? dpr : 1;
    const pw = Math.max(1, Math.min(8192, Math.round(Number.isFinite(newW) ? newW * scale : curW)));
    const ph = Math.max(1, Math.min(8192, Math.round(Number.isFinite(newH) ? newH * scale : curH)));
    if (lost || disposed || gl.isContextLost()) return { width: curW, height: curH };
    if (pw === curW && ph === curH && canvas.width === pw && canvas.height === ph) return { width: curW, height: curH };
    curW = pw;
    curH = ph;
    canvas.width = pw;
    canvas.height = ph;
    resetGlState();
    const sg0 = screenGrabGlMap.get(0);
    if (sg0) { gl.deleteFramebuffer(sg0.fbo); gl.deleteTexture(sg0.tex); screenGrabGlMap.delete(0); }
    return { width: curW, height: curH };
  };
  return {
    name: "webgl2",
    isLost: () => lost || gl.isContextLost(),
    compressedTexMask,
    resize,
    syncMeshes,
    syncCompressedTextures,
    setExt3D,
    setExt3DPalette,
    syncShaders3D,
    syncShaders2D,
    syncTangents3D,
    syncSkins3D,
    renderPrepared: renderPreparedGl,
    render(e, s, tick) {
      if (!callM15Scene(e, s, curW, curH, tick)) return null;
      return renderPreparedGl(e, s);
    },
    dispose() {
      const skipGlDelete = lost || gl.isContextLost();
      disposed = true;
      lost = true;
      canvas.removeEventListener("webglcontextlost", onContextLost);
      canvas.removeEventListener("webglcontextrestored", onContextRestored);
      if (skipGlDelete) {
        meshCache.clear();
        texCache.clear();
        compTexCache.clear();
        rtCache.clear();
        c3dProgCache.clear();
        c2dProgCache.clear();
        glAnisoSamplers.fill(undefined);
        screenGrabGlMap.clear();
        return;
      }
      for (const m of meshCache.values()) {
        gl.deleteVertexArray(m.vao3);
        gl.deleteVertexArray(m.vao3Inst);
        gl.deleteBuffer(m.vbuf);
        gl.deleteBuffer(m.ibuf);
        if (m.tbuf) gl.deleteBuffer(m.tbuf);
        if (m.sbuf) gl.deleteBuffer(m.sbuf);
      }
      meshCache.clear();
      for (const c of texCache.values()) gl.deleteTexture(c.tex);
      texCache.clear();
      for (const c of compTexCache.values()) gl.deleteTexture(c.tex);
      compTexCache.clear();
      for (const c of rtCache.values()) { gl.deleteFramebuffer(c.fbo); gl.deleteFramebuffer(c.colorFbo); if (c.stencilRb) gl.deleteRenderbuffer(c.stencilRb); gl.deleteTexture(c.depthTex); gl.deleteTexture(c.colorTex); }
      rtCache.clear();
      for (const cEnt of c3dProgCache.values()) {
        if (!cEnt) continue;
        gl.deleteProgram(cEnt.prog);
        gl.deleteProgram(cEnt.progInst);
        gl.deleteProgram(cEnt.progSh);
        gl.deleteProgram(cEnt.progShInst);
        if (cEnt.progSkinInst) gl.deleteProgram(cEnt.progSkinInst);
        if (cEnt.progShSkinInst) gl.deleteProgram(cEnt.progShSkinInst);
      }
      c3dProgCache.clear();
      for (const cEnt of c2dProgCache.values()) if (cEnt) gl.deleteProgram(cEnt.prog);
      c2dProgCache.clear();
      gl.deleteProgram(progSh); gl.deleteProgram(progShInst); gl.deleteProgram(progShSkinInst);
      gl.deleteProgram(prog3); gl.deleteProgram(prog3Inst); gl.deleteProgram(prog3SkinInst);
      gl.deleteProgram(progSky); gl.deleteProgram(prog2); gl.deleteProgram(progPfx);
      gl.deleteBuffer(vb3); gl.deleteBuffer(tb3); gl.deleteBuffer(ib3); gl.deleteBuffer(instBuf);
      gl.deleteBuffer(vb2); gl.deleteBuffer(ib2); gl.deleteBuffer(vbPfx);
      gl.deleteBuffer(vbC2d); gl.deleteBuffer(vbUnitQuadGl); gl.deleteBuffer(vbC2dQuadsGl); gl.deleteBuffer(ubC2dFrame); gl.deleteBuffer(ubC2dParams); gl.deleteBuffer(glBonesUbo);
      gl.deleteBuffer(glU3Ubo); gl.deleteBuffer(glEnvUbo); gl.deleteBuffer(glExt3dUbo);
      gl.deleteVertexArray(vao3); gl.deleteVertexArray(vao3Inst); gl.deleteVertexArray(vaoSky);
      gl.deleteVertexArray(vao2); gl.deleteVertexArray(vaoPfx); gl.deleteVertexArray(vaoC2d); gl.deleteVertexArray(vaoC2dQuad);
      if (shadowFbo) gl.deleteFramebuffer(shadowFbo);
      if (shadowTex) gl.deleteTexture(shadowTex);
      for (const smp of glSamplers) gl.deleteSampler(smp);
      gl.deleteSampler(glEnvSampler);
      gl.deleteSampler(glEnvMipSampler);
      for (let i = 0; i < glAnisoSamplers.length; i++) {
        if (glAnisoSamplers[i]) { gl.deleteSampler(glAnisoSamplers[i]); glAnisoSamplers[i] = undefined; }
      }
      gl.deleteTexture(whiteTex);
      gl.deleteTexture(dummyDepthTex);
      for (const sg of screenGrabGlMap.values()) { gl.deleteFramebuffer(sg.fbo); gl.deleteTexture(sg.tex); }
      screenGrabGlMap.clear();
    },
  };
}
