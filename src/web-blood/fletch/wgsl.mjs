// Lazy-loaded WGSL shader sources for Fletch WebGPU backend (zero static imports).

const WGSL_COMMON = `
struct Vary {
  @builtin(position) pos: vec4f,
  @location(0) uv: vec2f,
  @location(1) col: vec4f,
};

fn unpack_rgba(c: u32) -> vec4f {
  return vec4f(
    f32(c & 255u),
    f32((c >> 8u) & 255u),
    f32((c >> 16u) & 255u),
    f32((c >> 24u) & 255u),
  ) * (1.0 / 255.0);
}
`;

export const WGSL_2D = WGSL_COMMON + `
struct U2D {
  viewport: vec4f,
};

@group(0) @binding(0) var<uniform> u2: U2D;
@group(0) @binding(1) var samp: sampler;
@group(0) @binding(2) var tex: texture_2d<f32>;

@vertex fn vs_2d(
  @location(0) p: vec2f,
  @location(1) uv: vec2f,
  @location(2) rgba: u32,
) -> Vary {
  var out: Vary;
  let nx = (p.x / u2.viewport.x) * 2.0 - 1.0;
  let ny = 1.0 - (p.y / u2.viewport.y) * 2.0;
  out.pos = vec4f(nx, ny, 0.0, 1.0);
  out.uv = uv;
  out.col = unpack_rgba(rgba);
  return out;
}

@fragment fn fs_main(in: Vary) -> @location(0) vec4f {
  return textureSample(tex, samp, in.uv) * in.col;
}
`;

const WGSL_M15_COMMON = WGSL_COMMON + `
struct EnvU {
  light_vp: mat4x4f,
  shadow_params: vec4f,
  sky_zenith: vec4f,
  sky_horizon: vec4f,
  sky_ground: vec4f,
  sun_dir_ibl: vec4f,
};

fn eval_sky_rgb(dir: vec3f, env: EnvU, hdr_max: f32) -> vec3f {
  let dl = length(dir);
  let d = select(vec3f(0.0), dir / dl, dl > 1e-8);
  let up = clamp(d.y, 0.0, 1.0);
  let dn = clamp(-d.y, 0.0, 1.0);
  let mid = 1.0 - up - dn;
  var col = env.sky_horizon.xyz * mid + env.sky_zenith.xyz * up + env.sky_ground.xyz * dn;
  let sun_glow = env.sun_dir_ibl.w;
  if (sun_glow > 0.0) {
    let sl = length(env.sun_dir_ibl.xyz);
    let sdir = select(vec3f(0.0, 1.0, 0.0), env.sun_dir_ibl.xyz / sl, sl > 1e-8);
    let sd = max(dot(d, sdir), 0.0);
    let g2 = sd * sd;
    let g8 = g2 * g2 * g2 * g2;
    let g32 = g8 * g8 * g8 * g8;
    col += vec3f(1.0, 0.96, 0.85) * (g32 * sun_glow);
  }
  return clamp(col, vec3f(0.0), vec3f(hdr_max));
}
`;

export const WGSL_M15_SHADOW = WGSL_M15_COMMON + `
@group(0) @binding(0) var<uniform> env: EnvU;

@vertex fn vs_shadow(@location(0) p: vec3f) -> @builtin(position) vec4f {
  return env.light_vp * vec4f(p, 1.0);
}

@vertex fn vs_shadow_inst(
  @location(0) p: vec3f,
  @location(4) mx: vec4f,
  @location(5) my: vec4f,
  @location(6) mz: vec4f,
  @location(7) mw: vec4f,
  @location(8) _tint: vec4f,
) -> @builtin(position) vec4f {
  let modm = mat4x4f(mx, my, mz, mw);
  return env.light_vp * (modm * vec4f(p, 1.0));
}
`;

export const WGSL_M15_SHADOW_SKIN = WGSL_M15_COMMON + `
@group(0) @binding(0) var<uniform> env: EnvU;
struct F3dSkinBones { cols: array<vec4f, 256> };
@group(1) @binding(0) var<uniform> f3d_bones: F3dSkinBones;

@vertex fn vs_shadow_skin_inst(
  @location(0) p: vec3f,
  @location(4) mx: vec4f,
  @location(5) my: vec4f,
  @location(6) mz: vec4f,
  @location(7) mw: vec4f,
  @location(8) _tint: vec4f,
  @location(10) a_joints: vec4u,
  @location(11) a_weights: vec4f,
) -> @builtin(position) vec4f {
  var lp = p;
  let wsum = a_weights.x + a_weights.y + a_weights.z + a_weights.w;
  if (wsum > 1e-6) {
    let j0 = min(a_joints.x, 63u) * 4u;
    let j1 = min(a_joints.y, 63u) * 4u;
    let j2 = min(a_joints.z, 63u) * 4u;
    let j3 = min(a_joints.w, 63u) * 4u;
    let c0 = f3d_bones.cols[j0].xyz * a_weights.x + f3d_bones.cols[j1].xyz * a_weights.y + f3d_bones.cols[j2].xyz * a_weights.z + f3d_bones.cols[j3].xyz * a_weights.w;
    let c1 = f3d_bones.cols[j0+1u].xyz * a_weights.x + f3d_bones.cols[j1+1u].xyz * a_weights.y + f3d_bones.cols[j2+1u].xyz * a_weights.z + f3d_bones.cols[j3+1u].xyz * a_weights.w;
    let c2 = f3d_bones.cols[j0+2u].xyz * a_weights.x + f3d_bones.cols[j1+2u].xyz * a_weights.y + f3d_bones.cols[j2+2u].xyz * a_weights.z + f3d_bones.cols[j3+2u].xyz * a_weights.w;
    let c3 = f3d_bones.cols[j0+3u].xyz * a_weights.x + f3d_bones.cols[j1+3u].xyz * a_weights.y + f3d_bones.cols[j2+3u].xyz * a_weights.z + f3d_bones.cols[j3+3u].xyz * a_weights.w;
    lp = c0 * lp.x + c1 * lp.y + c2 * lp.z + c3;
  }
  let modm = mat4x4f(mx, my, mz, mw);
  return env.light_vp * (modm * vec4f(lp, 1.0));
}
`;

export const WGSL_M15_3D = WGSL_M15_COMMON + `
struct U3D {
  mvp: mat4x4f,
  camera_pos: vec4f,
  ambient: vec4f,
  mat_albedo: vec4f,
  mat_pbr: vec4f,
  mat_emissive: vec4f,
  l0_pos_kind: vec4f, l0_dir_range: vec4f, l0_color_int: vec4f, l0_cone: vec4f,
  l1_pos_kind: vec4f, l1_dir_range: vec4f, l1_color_int: vec4f, l1_cone: vec4f,
  l2_pos_kind: vec4f, l2_dir_range: vec4f, l2_color_int: vec4f, l2_cone: vec4f,
  l3_pos_kind: vec4f, l3_dir_range: vec4f, l3_color_int: vec4f, l3_cone: vec4f,
};

struct Vary3D {
  @builtin(position) pos: vec4f,
  @location(0) wpos: vec3f,
  @location(1) wnrm: vec3f,
  @location(2) uv: vec2f,
  @location(3) other: vec3f,
  @location(4) dir0: vec3f,
  @location(5) base_rgb: vec3f,
  @location(6) alpha: f32,
};

@group(0) @binding(0) var<uniform> u3: U3D;
@group(1) @binding(0) var samp: sampler;
@group(1) @binding(1) var tex: texture_2d<f32>;
@group(1) @binding(2) var normal_tex: texture_2d<f32>;
@group(1) @binding(3) var mr_tex: texture_2d<f32>;
@group(1) @binding(4) var em_tex: texture_2d<f32>;
@group(1) @binding(5) var samp_norm: sampler;
@group(1) @binding(6) var samp_mr: sampler;
@group(1) @binding(7) var samp_em: sampler;
@group(1) @binding(8) var env_tex: texture_2d<f32>;
@group(1) @binding(9) var samp_env: sampler;
fn sample_env_equirect(dir: vec3f, rough: f32, max_rgb: f32) -> vec3f {
  let dl = length(dir);
  let d = select(vec3f(0.0, 1.0, 0.0), dir / dl, dl > 1e-8);
  var u = atan2(d.z, d.x) * 0.15915494 + 0.5;
  u = u - floor(u);
  let v = acos(clamp(d.y, -1.0, 1.0)) * 0.31830989;
  let mips = f32(textureNumLevels(env_tex));
  let lod = clamp(rough, 0.0, 1.0) * max(mips - 1.0, 0.0);
  return clamp(textureSampleLevel(env_tex, samp_env, vec2f(u, v), lod).xyz, vec3f(0.0), vec3f(max_rgb));
}
struct Ext3D {
  pbr_ext: vec4f,
  sss_color_wrap: vec4f,
  fog_color_mode: vec4f,
  fog_params: vec4f,
  fog_height: vec4f,
  light_vp1: mat4x4f,
  csm_params: vec4f,
  extra_meta: vec4f,
  extra_lights: array<vec4f, 48>,
  sheen_color_rough: vec4f,
};

@group(2) @binding(0) var<uniform> env: EnvU;
@group(2) @binding(1) var shadow_tex: texture_depth_2d;
@group(2) @binding(2) var<uniform> ext: Ext3D;
@group(2) @binding(3) var shadow_cmp: sampler_comparison;

fn ext_is_active(e: Ext3D) -> bool {
  return e.pbr_ext.x > 0.5 || e.pbr_ext.y > 0.0 || e.pbr_ext.w > 0.0
    || (e.sheen_color_rough.x + e.sheen_color_rough.y + e.sheen_color_rough.z) > 0.0
    || e.fog_color_mode.w > 0.5 || e.extra_meta.x > 0.5
    || e.csm_params.x > 0.5 || e.csm_params.z > 0.0;
}

fn ggx_ndf(ndh: f32, a2: f32) -> f32 {
  let d = ndh * ndh * (a2 - 1.0) + 1.0;
  return a2 / max(3.14159265 * d * d, 1e-6);
}

fn smith_ggx(ndv: f32, ndl: f32, k: f32) -> f32 {
  let gv = ndv / max(ndv * (1.0 - k) + k, 1e-6);
  let gl = ndl / max(ndl * (1.0 - k) + k, 1e-6);
  return gv * gl;
}

fn srgb_to_linear3(c: vec3f) -> vec3f {
  let x = clamp(c, vec3f(0.0), vec3f(1.0));
  let lo = x / 12.92;
  let hi = pow((x + vec3f(0.055)) / 1.055, vec3f(2.4));
  return select(hi, lo, x <= vec3f(0.04045));
}

fn eval_ggx_light(
  wpos: vec3f, nn: vec3f, vdir: vec3f, base_rgb: vec3f,
  metal: f32, rough: f32,
  pos_kind: vec4f, dir_range: vec4f, color_int: vec4f, cone_p: vec4f,
) -> vec3f {
  let kind = i32(pos_kind.w + 0.5);
  if (kind == 0) { return vec3f(0.0); }
  var lvec = vec3f(0.0);
  var atten = 0.0;
  if (kind == 1) {
    let ll = length(dir_range.xyz);
    lvec = select(vec3f(0.0), dir_range.xyz / ll, ll > 1e-8);
    atten = 1.0;
  } else {
    let to_l = pos_kind.xyz - wpos;
    let dist = length(to_l);
    if (dist <= 0.0001) { return vec3f(0.0); }
    lvec = to_l / dist;
    let norm = select(1.0, clamp(1.0 - dist / dir_range.w, 0.0, 1.0), dir_range.w > 0.001);
    let d_att = (norm * norm) / (1.0 + 0.09 * dist + 0.032 * dist * dist);
    if (kind == 3) {
      let al = length(dir_range.xyz);
      let axis = select(vec3f(0.0), dir_range.xyz / al, al > 1e-8);
      let ct = dot(-lvec, axis);
      let span = max(cone_p.x - cone_p.y, 0.0001);
      atten = d_att * clamp((ct - cone_p.y) / span, 0.0, 1.0);
    } else {
      atten = d_att;
    }
  }
  if (atten <= 0.0) { return vec3f(0.0); }
  let ndl = max(dot(nn, lvec), 0.0);
  let ndv = max(dot(nn, vdir), 0.001);
  let r = clamp(rough, 0.04, 1.0);
  let a = r * r;
  let a2 = a * a;
  let k = ((r + 1.0) * (r + 1.0)) * 0.125;
  let ior_s = clamp(ext.extra_meta.y, 0.0, 2.0);
  let f0 = mix(vec3f(0.04 * ior_s), base_rgb, metal);
  var diff = vec3f(0.0);
  var spec = vec3f(0.0);
  if (ndl > 0.0) {
    let hv = lvec + vdir;
    let hl = length(hv);
    let hn = select(nn, hv / hl, hl > 1e-8);
    let ndh = max(dot(nn, hn), 0.0);
    let hdv = max(dot(hn, vdir), 0.0);
    let om = 1.0 - hdv;
    let om2 = om * om;
    let sch = om2 * om2 * om;
    let fr = f0 + (vec3f(1.0) - f0) * sch;
    let kd = (vec3f(1.0) - fr) * (1.0 - metal);
    diff = kd * base_rgb * ndl;
    let denom = max(4.0 * ndv * ndl, 1e-4);
    spec = fr * (ggx_ndf(ndh, a2) * smith_ggx(ndv, ndl, k) / denom) * ndl;
    if (ext.pbr_ext.y > 0.0) {
      let cr = clamp(ext.pbr_ext.z, 0.04, 1.0);
      let ca2 = cr * cr * cr * cr;
      let ck = ((cr + 1.0) * (cr + 1.0)) * 0.125;
      let cf = (0.04 + 0.96 * sch) * clamp(ext.pbr_ext.y, 0.0, 1.0);
      let cs = (ggx_ndf(ndh, ca2) * smith_ggx(ndv, ndl, ck) / denom) * cf * ndl;
      spec = spec * (1.0 - cf * 0.5) + vec3f(cs);
    }
    let sh_col = ext.sheen_color_rough.xyz * (1.0 - metal);
    if (sh_col.x + sh_col.y + sh_col.z > 0.0) {
      let sr = clamp(ext.sheen_color_rough.w, 0.05, 1.0);
      let sh_max = clamp(max(sh_col.x, max(sh_col.y, sh_col.z)), 0.0, 1.0);
      let e_v = clamp(0.05 + 0.45 * (1.0 - ndv) * (1.0 - ndv) + 0.20 * sr, 0.0, 0.65);
      let e_l = clamp(0.05 + 0.45 * (1.0 - ndl) * (1.0 - ndl) + 0.20 * sr, 0.0, 0.65);
      diff *= (1.0 - sh_max * max(e_v, e_l));
      let inv_r = 1.0 / (sr * sr);
      let sin2h = max(1.0 - ndh * ndh, 0.0078125);
      let d_ch = (2.0 + inv_r) * pow(sin2h, inv_r * 0.5) * 0.15915494;
      let v_sh = 1.0 / max(4.0 * (ndl + ndv - ndl * ndv), 1e-4);
      spec += sh_col * (d_ch * v_sh * ndl);
    }
  }
  var sss = vec3f(0.0);
  if (ext.pbr_ext.w > 0.0) {
    let wrap = clamp(ext.sss_color_wrap.w, 0.0, 1.0);
    let wndl = clamp((dot(nn, lvec) + wrap) / (1.0 + wrap), 0.0, 1.0);
    let back = max(dot(vdir, -lvec), 0.0);
    let sa = (wndl * 0.5 + back * back * 0.5) * clamp(ext.pbr_ext.w, 0.0, 2.0) * (1.0 - metal);
    sss = srgb_to_linear3(ext.sss_color_wrap.xyz) * base_rgb * sa;
  }
  return (diff + spec + sss) * color_int.xyz * (max(color_int.w, 0.0) * atten);
}

fn sample_shadow_pcf4(u_center: f32, uvy: f32, ref_z: f32, tex_u: f32, tex_v: f32, u_min: f32, u_max: f32, v_min: f32, v_max: f32) -> f32 {
  let hu = 0.5 * tex_u;
  let hv = 0.5 * tex_v;
  let u0 = clamp(u_center - hu, u_min, u_max);
  let u1 = clamp(u_center + hu, u_min, u_max);
  let v0 = clamp(uvy - hv, v_min, v_max);
  let v1 = clamp(uvy + hv, v_min, v_max);
  return 0.25 * (
    textureSampleCompareLevel(shadow_tex, shadow_cmp, vec2f(u0, v0), ref_z) +
    textureSampleCompareLevel(shadow_tex, shadow_cmp, vec2f(u1, v0), ref_z) +
    textureSampleCompareLevel(shadow_tex, shadow_cmp, vec2f(u0, v1), ref_z) +
    textureSampleCompareLevel(shadow_tex, shadow_cmp, vec2f(u1, v1), ref_z)
  );
}

var<private> VOGEL_8_R: array<vec3f, 8> = array<vec3f, 8>(
  vec3f(0.250000, 0.000000, 0.250000),
  vec3f(-0.319290, 0.292496, 0.433013),
  vec3f(0.048872, -0.556877, 0.559017),
  vec3f(0.402444, 0.524918, 0.661438),
  vec3f(-0.738535, -0.130636, 0.750000),
  vec3f(0.699605, -0.445031, 0.829156),
  vec3f(-0.234004, 0.870484, 0.901388),
  vec3f(-0.446271, -0.859268, 0.968246),
);

var<private> VOGEL_16_R: array<vec3f, 16> = array<vec3f, 16>(
  vec3f(0.176777, 0.000000, 0.176777),
  vec3f(-0.225772, 0.206826, 0.306186),
  vec3f(0.034558, -0.393771, 0.395285),
  vec3f(0.284571, 0.371173, 0.467707),
  vec3f(-0.522223, -0.092374, 0.530330),
  vec3f(0.494695, -0.314685, 0.586302),
  vec3f(-0.165466, 0.615525, 0.637377),
  vec3f(-0.315561, -0.607594, 0.684653),
  vec3f(0.684642, 0.250030, 0.728869),
  vec3f(-0.712256, 0.294009, 0.770552),
  vec3f(0.343355, -0.733729, 0.810093),
  vec3f(0.253730, 0.808932, 0.847791),
  vec3f(-0.764746, -0.443186, 0.883883),
  vec3f(0.897134, -0.197232, 0.918559),
  vec3f(-0.547507, 0.778772, 0.951972),
  vec3f(-0.126487, -0.976090, 0.984251),
);

// Skybox3D channels evaluate as direct [0, 1] radiance so fog.sky_blend == 1.0 matches draw_skybox_3d seamlessly.
fn apply_fog_3d(col: vec3f, wpos: vec3f, cam_pos: vec3f, hdr_max: f32, lin_col: bool) -> vec3f {
  let mode = ext.fog_color_mode.w;
  if (mode < 0.5 || ext.fog_height.z <= 0.0) { return col; }
  let dist = length(wpos - cam_pos);
  var fd = 0.0;
  if (mode < 1.5) {
    fd = clamp((dist - ext.fog_params.x) / max(ext.fog_params.y - ext.fog_params.x, 0.0001), 0.0, 1.0);
  } else if (mode < 2.5) {
    fd = clamp(1.0 - exp(-ext.fog_params.z * dist), 0.0, 1.0);
  } else {
    let d = ext.fog_params.z * dist;
    fd = clamp(1.0 - exp(-(d * d)), 0.0, 1.0);
  }
  var fh = 0.0;
  if (ext.fog_height.y > 0.0 && ext.fog_params.w > 0.0) {
    let dy = max(wpos.y - ext.fog_height.x, 0.0);
    fh = clamp(exp(-dy * ext.fog_params.w) * ext.fog_height.y * (1.0 - exp(-dist * 0.08)), 0.0, 1.0);
  }
  let ff = clamp(max(fd, fh), 0.0, ext.fog_height.z);
  var fcol = select(ext.fog_color_mode.xyz, srgb_to_linear3(ext.fog_color_mode.xyz), lin_col);
  if (ext.fog_height.w > 0.0) {
    fcol = mix(fcol, eval_sky_rgb(wpos - cam_pos, env, hdr_max), ext.fog_height.w);
  }
  return mix(col, fcol, ff);
}

fn eval_light(
  wpos: vec3f, nn: vec3f, vdir: vec3f, base_rgb: vec3f,
  diff_factor: f32, spec_tint: vec3f, shininess: f32, mat_spec: f32,
  pos_kind: vec4f, dir_range: vec4f, color_int: vec4f, cone_p: vec4f,
) -> vec3f {
  let kind = i32(pos_kind.w + 0.5);
  if (kind == 0) { return vec3f(0.0); }
  var lvec = vec3f(0.0);
  var atten = 0.0;
  if (kind == 1) {
    let ll = length(dir_range.xyz);
    lvec = select(vec3f(0.0), dir_range.xyz / ll, ll > 1e-8);
    atten = 1.0;
  } else {
    let to_l = pos_kind.xyz - wpos;
    let dist = length(to_l);
    if (dist <= 0.0001) { return vec3f(0.0); }
    lvec = to_l / dist;
    let norm = select(1.0, clamp(1.0 - dist / dir_range.w, 0.0, 1.0), dir_range.w > 0.001);
    let d_att = (norm * norm) / (1.0 + 0.09 * dist + 0.032 * dist * dist);
    if (kind == 3) {
      let al = length(dir_range.xyz);
      let axis = select(vec3f(0.0), dir_range.xyz / al, al > 1e-8);
      let ct = dot(-lvec, axis);
      let span = max(cone_p.x - cone_p.y, 0.0001);
      atten = d_att * clamp((ct - cone_p.y) / span, 0.0, 1.0);
    } else {
      atten = d_att;
    }
  }
  if (atten <= 0.0) { return vec3f(0.0); }
  let ndl = max(dot(nn, lvec), 0.0);
  var spec = 0.0;
  if (ndl > 0.0 && mat_spec > 0.0) {
    let hv = lvec + vdir;
    let hl = length(hv);
    let hn = select(vec3f(0.0), hv / hl, hl > 1e-8);
    let ndh = max(dot(nn, hn), 0.0);
    if (ndh > 0.0) { spec = pow(ndh, shininess) * mat_spec; }
  }
  return (base_rgb * diff_factor * ndl + spec_tint * spec) * color_int.xyz * (max(color_int.w, 0.0) * atten);
}

fn shade_3d_vert(wpos: vec3f, n: vec3f, uv: vec2f, vcol: vec4f) -> Vary3D {
  var out: Vary3D;
  out.pos = u3.mvp * vec4f(wpos, 1.0);
  out.wpos = wpos;
  let nlen = length(n);
  let nn = select(vec3f(0.0), n / nlen, nlen > 1e-8);
  out.wnrm = nn;
  out.uv = uv;
  let vd = u3.camera_pos.xyz - wpos;
  let vlen = length(vd);
  let vdir = select(vec3f(0.0), vd / vlen, vlen > 1e-8);
  let base_rgb = vcol.rgb * u3.mat_albedo.rgb;
  let base_a = vcol.a * u3.mat_albedo.a;
  let out_col_base = base_rgb;
  let metal = clamp(u3.mat_pbr.x, 0.0, 1.0);
  let sm = clamp(1.0 - u3.mat_pbr.y, 0.0, 1.0);
  let shininess = 4.0 + 124.0 * sm * sm;
  let diff_factor = 1.0 - 0.5 * metal;
  let vs_pbr_flags = i32(u3.camera_pos.w + 0.5);
  if (vs_pbr_flags != 0 || ext_is_active(ext)) {
    out.other = vec3f(0.0);
    out.dir0 = vec3f(0.0);
  } else {
    let v_hdr = u3.l3_cone.w > 0.5;
    let v_base = select(base_rgb, srgb_to_linear3(base_rgb), v_hdr);
    let v_em = select(u3.mat_emissive.rgb, srgb_to_linear3(u3.mat_emissive.rgb), v_hdr);
    let spec_tint = vec3f(1.0) + (v_base - vec3f(1.0)) * metal;
    var other = v_base * (u3.ambient.rgb * u3.ambient.w);
    let dir0 = eval_light(wpos, nn, vdir, v_base, diff_factor, spec_tint, shininess, u3.mat_pbr.z, u3.l0_pos_kind, u3.l0_dir_range, u3.l0_color_int, u3.l0_cone);
    other += eval_light(wpos, nn, vdir, v_base, diff_factor, spec_tint, shininess, u3.mat_pbr.z, u3.l1_pos_kind, u3.l1_dir_range, u3.l1_color_int, u3.l1_cone);
    other += eval_light(wpos, nn, vdir, v_base, diff_factor, spec_tint, shininess, u3.mat_pbr.z, u3.l2_pos_kind, u3.l2_dir_range, u3.l2_color_int, u3.l2_cone);
    other += eval_light(wpos, nn, vdir, v_base, diff_factor, spec_tint, shininess, u3.mat_pbr.z, u3.l3_pos_kind, u3.l3_dir_range, u3.l3_color_int, u3.l3_cone);
    other += v_em * u3.mat_pbr.w;
    if (env.shadow_params.x < 0.5) {
      let sum = other + dir0;
      let hdr_max_v = select(1.0, 65504.0, v_hdr);
      out.other = select(clamp(sum, vec3f(0.0), vec3f(hdr_max_v)), sum, (env.sky_zenith.w > 0.5 && env.sky_horizon.w > 0.0) || v_hdr);
      out.dir0 = vec3f(0.0);
    } else {
      out.other = other;
      out.dir0 = dir0;
    }
  }
  out.base_rgb = out_col_base;
  out.alpha = clamp(base_a, 0.0, 1.0);
  return out;
}

@vertex fn vs_3d(
  @location(0) p: vec3f,
  @location(1) n: vec3f,
  @location(2) uv: vec2f,
  @location(3) rgba: u32,
) -> Vary3D {
  return shade_3d_vert(p, n, uv, unpack_rgba(rgba));
}

@vertex fn vs_3d_inst(
  @location(0) p: vec3f,
  @location(1) n: vec3f,
  @location(2) uv: vec2f,
  @location(3) rgba: u32,
  @location(4) mx: vec4f,
  @location(5) my: vec4f,
  @location(6) mz: vec4f,
  @location(7) mw: vec4f,
  @location(8) tint: vec4f,
) -> Vary3D {
  let modm = mat4x4f(mx, my, mz, mw);
  let wpos = (modm * vec4f(p, 1.0)).xyz;
  let c0 = mx.xyz;
  let c1 = my.xyz;
  let c2 = mz.xyz;
  let cof0 = cross(c1, c2);
  let cof1 = cross(c2, c0);
  let cof2 = cross(c0, c1);
  let mdet = dot(c0, cof0);
  var wn = cof0 * n.x + cof1 * n.y + cof2 * n.z;
  if (mdet < 0.0) { wn = -wn; }
  return shade_3d_vert(wpos, wn, uv, unpack_rgba(rgba) * tint);
}

struct F3dSkinBones { cols: array<vec4f, 256> };
@group(3) @binding(0) var<uniform> f3d_bones: F3dSkinBones;

@vertex fn vs_3d_skin_inst(
  @location(0) p: vec3f,
  @location(1) n: vec3f,
  @location(2) uv: vec2f,
  @location(3) rgba: u32,
  @location(4) mx: vec4f,
  @location(5) my: vec4f,
  @location(6) mz: vec4f,
  @location(7) mw: vec4f,
  @location(8) tint: vec4f,
  @location(10) a_joints: vec4u,
  @location(11) a_weights: vec4f,
) -> Vary3D {
  var lp = p;
  var ln = n;
  let wsum = a_weights.x + a_weights.y + a_weights.z + a_weights.w;
  if (wsum > 1e-6) {
    let j0 = min(a_joints.x, 63u) * 4u;
    let j1 = min(a_joints.y, 63u) * 4u;
    let j2 = min(a_joints.z, 63u) * 4u;
    let j3 = min(a_joints.w, 63u) * 4u;
    let c0 = f3d_bones.cols[j0].xyz * a_weights.x + f3d_bones.cols[j1].xyz * a_weights.y + f3d_bones.cols[j2].xyz * a_weights.z + f3d_bones.cols[j3].xyz * a_weights.w;
    let c1 = f3d_bones.cols[j0+1u].xyz * a_weights.x + f3d_bones.cols[j1+1u].xyz * a_weights.y + f3d_bones.cols[j2+1u].xyz * a_weights.z + f3d_bones.cols[j3+1u].xyz * a_weights.w;
    let c2 = f3d_bones.cols[j0+2u].xyz * a_weights.x + f3d_bones.cols[j1+2u].xyz * a_weights.y + f3d_bones.cols[j2+2u].xyz * a_weights.z + f3d_bones.cols[j3+2u].xyz * a_weights.w;
    let c3 = f3d_bones.cols[j0+3u].xyz * a_weights.x + f3d_bones.cols[j1+3u].xyz * a_weights.y + f3d_bones.cols[j2+3u].xyz * a_weights.z + f3d_bones.cols[j3+3u].xyz * a_weights.w;
    lp = c0 * lp.x + c1 * lp.y + c2 * lp.z + c3;
    let cof0 = cross(c1, c2);
    let cof1 = cross(c2, c0);
    let cof2 = cross(c0, c1);
    let det = dot(c0, cof0);
    var sn = cof0 * ln.x + cof1 * ln.y + cof2 * ln.z;
    if (det < 0.0) { sn = -sn; }
    let snl = length(sn);
    if (snl > 1e-6) { ln = sn / snl; }
  }
  let modm = mat4x4f(mx, my, mz, mw);
  let wpos = (modm * vec4f(lp, 1.0)).xyz;
  let mc0 = mx.xyz;
  let mc1 = my.xyz;
  let mc2 = mz.xyz;
  let mcof0 = cross(mc1, mc2);
  let mcof1 = cross(mc2, mc0);
  let mcof2 = cross(mc0, mc1);
  let mdet = dot(mc0, mcof0);
  var wn = mcof0 * ln.x + mcof1 * ln.y + mcof2 * ln.z;
  if (mdet < 0.0) { wn = -wn; }
  return shade_3d_vert(wpos, wn, uv, unpack_rgba(rgba) * tint);
}

@fragment fn fs_3d(in: Vary3D) -> @location(0) vec4f {
  var sh = 1.0;
  if (env.shadow_params.x > 0.5) {
    let dims = vec2i(textureDimensions(shadow_tex));
    let use_csm = ext.csm_params.x > 0.5 && dims.x > dims.y;
    let cam_dist = length(in.wpos - u3.camera_pos.xyz);
    let use_c1 = use_csm && (cam_dist > ext.csm_params.y);
    var lvp = env.light_vp;
    if (use_c1) { lvp = ext.light_vp1; }
    let lc = lvp * vec4f(in.wpos, 1.0);
    if (lc.w > 1e-6) {
      let ndc = lc.xyz / lc.w;
      let ux_loc = ndc.x * 0.5 + 0.5;
      let uvy = 0.5 - ndc.y * 0.5;
      if (ndc.z >= 0.0 && ndc.z <= 1.0 && ux_loc >= 0.0 && ux_loc <= 1.0 && uvy >= 0.0 && uvy <= 1.0) {
        let casc_w = select(dims.x, dims.x / 2, use_csm);
        let x0 = select(0, casc_w, use_csm && use_c1);
        let x1 = x0 + max(casc_w - 1, 0);
        let bias = select(env.shadow_params.y, ext.csm_params.w, use_c1);
        let sh_nl = length(in.wnrm);
        let sh_n = select(vec3f(0.0, 1.0, 0.0), in.wnrm / sh_nl, sh_nl > 1e-8);
        let sh_ll = length(u3.l0_dir_range.xyz);
        let sh_l = select(vec3f(0.0, 1.0, 0.0), u3.l0_dir_range.xyz / sh_ll, sh_ll > 1e-8);
        let sh_ndl = clamp(dot(sh_n, sh_l), 0.0, 1.0);
        let sh_tan = min(sqrt(max(1.0 - sh_ndl * sh_ndl, 0.0)) / max(sh_ndl, 0.22), 3.0);
        let slope_bias = bias * (1.0 + 2.2 * (1.0 - sh_ndl));
        let tex_u = 1.0 / f32(dims.x);
        let tex_v = 1.0 / f32(dims.y);
        let u_scale = select(1.0, 0.5, use_csm);
        let u_off = select(0.0, 0.5, use_csm && use_c1);
        let u_min = u_off + 0.5 * tex_u;
        let u_max = u_off + u_scale - 0.5 * tex_u;
        let v_min = 0.5 * tex_v;
        let v_max = 1.0 - 0.5 * tex_v;
        let u_center = ux_loc * u_scale + u_off;
        if (ext.csm_params.z > 0.0) {
          let h = fract(sin(in.wpos.x * 12.9898 + in.wpos.z * 78.233) * 43758.5453);
          let rot = h * 6.2831853;
          let ca = cos(rot);
          let sa = sin(rot);
          let sr = ext.csm_params.z;
          let sr_w = sr * env.shadow_params.w;
          let casc_wf = f32(casc_w);
          let dim_yf = f32(dims.y);
          let sh_tan_16 = sh_tan * 1.6;
          var bsum = 0.0;
          var bcnt = 0.0;
          for (var bi = 0; bi < 8; bi++) {
            let vd = VOGEL_8_R[bi];
            let ox = vd.x * ca - vd.y * sa;
            let oy = vd.x * sa + vd.y * ca;
            let sb = slope_bias + vd.z * sr_w * sh_tan_16;
            let tx = clamp(i32(floor((ux_loc + ox * sr_w) * casc_wf)) + x0, x0, x1);
            let ty = clamp(i32(floor((uvy + oy * sr_w) * dim_yf)), 0, dims.y - 1);
            let md = textureLoad(shadow_tex, vec2i(tx, ty), 0);
            if (ndc.z - sb > md) { bsum += md; bcnt += 1.0; }
          }
          if (bcnt > 0.0) {
            let avgb = bsum / bcnt;
            let pen = clamp((ndc.z - avgb) / max(avgb, 0.02), 0.15, 1.5) * ext.csm_params.z;
            let pen_w = pen * env.shadow_params.w;
            var lit_sum = 0.0;
            for (var pi = 0; pi < 16; pi++) {
              let vd = VOGEL_16_R[pi];
              let ox = vd.x * ca - vd.y * sa;
              let oy = vd.x * sa + vd.y * ca;
              let sb = slope_bias + vd.z * pen_w * sh_tan_16;
              let suv = vec2f(
                clamp(u_center + ox * pen_w * u_scale, u_min, u_max),
                clamp(uvy + oy * pen_w, v_min, v_max),
              );
              lit_sum += textureSampleCompareLevel(shadow_tex, shadow_cmp, suv, max(ndc.z - sb, 0.0));
            }
            sh = 1.0 - (1.0 - lit_sum * 0.0625) * env.shadow_params.z;
          }
        } else {
          let lit_s = sample_shadow_pcf4(u_center, uvy, max(ndc.z - slope_bias, 0.0), tex_u, tex_v, u_min, u_max, v_min, v_max);
          sh = 1.0 - (1.0 - lit_s) * env.shadow_params.z;
        }
      }
    }
  }
  let pbr_flags = i32(u3.camera_pos.w + 0.5);
  let ext_on = ext_is_active(ext);
  let ggx_on = ext.pbr_ext.x > 0.5 || ext.pbr_ext.y > 0.0 || ext.pbr_ext.w > 0.0 || (ext.sheen_color_rough.x + ext.sheen_color_rough.y + ext.sheen_color_rough.z) > 0.0;
  let hdr_on = u3.l3_cone.w > 0.5;
  let lin_col = ggx_on || hdr_on;
  if (pbr_flags != 0 || ext_on) {
    let alb = textureSample(tex, samp, in.uv);
    let base_rgb = select(in.base_rgb, srgb_to_linear3(in.base_rgb), lin_col) * alb.xyz;
    let nlen = length(in.wnrm);
    var nn = select(vec3f(0.0, 1.0, 0.0), in.wnrm / nlen, nlen > 1e-8);
    if ((pbr_flags & 1) != 0) {
      let dp1 = dpdx(in.wpos);
      let dp2 = dpdy(in.wpos);
      let duv1 = dpdx(in.uv);
      let duv2 = dpdy(in.uv);
      let det = duv1.x * duv2.y - duv2.x * duv1.y;
      var t = vec3f(0.0);
      var b = vec3f(0.0);
      if (abs(det) > 1e-8) {
        let inv_d = 1.0 / det;
        let tr = (dp1 * duv2.y - dp2 * duv1.y) * inv_d;
        let br = (dp2 * duv1.x - dp1 * duv2.x) * inv_d;
        t = tr - nn * dot(nn, tr);
        b = br - nn * dot(nn, br);
        let tl = length(t);
        let bl = length(b);
        t = select(vec3f(0.0), t / tl, tl > 1e-8);
        b = select(vec3f(0.0), b / bl, bl > 1e-8);
      }
      if (dot(t, t) <= 1e-8 || dot(b, b) <= 1e-8) {
        let up = select(vec3f(1.0, 0.0, 0.0), vec3f(0.0, 1.0, 0.0), abs(nn.y) < 0.999);
        t = normalize(cross(up, nn));
        b = cross(nn, t);
      }
      var nm = textureSample(normal_tex, samp_norm, in.uv).xyz * 2.0 - vec3f(1.0);
      nm = vec3f(nm.x * u3.mat_emissive.w, nm.y * u3.mat_emissive.w, nm.z);
      let ml = length(nm);
      nm = select(vec3f(0.0, 0.0, 1.0), nm / ml, ml > 1e-8);
      let pn = t * nm.x + b * nm.y + nn * nm.z;
      let pl = length(pn);
      if (pl > 1e-8) { nn = pn / pl; }
    }
    var eff_metal = clamp(u3.mat_pbr.x, 0.0, 1.0);
    var eff_rough = clamp(u3.mat_pbr.y, 0.04, 1.0);
    var ao = 1.0;
    if ((pbr_flags & 2) != 0) {
      let mr = textureSample(mr_tex, samp_mr, in.uv).xyz;
      if ((pbr_flags & 8) != 0) {
        ao = 1.0 + (mr.x - 1.0) * clamp(u3.l3_cone.z, 0.0, 1.0);
      }
      eff_rough = clamp(u3.mat_pbr.y * mr.y, 0.04, 1.0);
      eff_metal = clamp(u3.mat_pbr.x * mr.z, 0.0, 1.0);
    }
    let sm = clamp(1.0 - eff_rough, 0.0, 1.0);
    let shininess = 4.0 + 124.0 * sm * sm;
    let diff_f = 1.0 - 0.5 * eff_metal;
    let spec_tint = vec3f(1.0) + (base_rgb - vec3f(1.0)) * eff_metal;
    let vd = u3.camera_pos.xyz - in.wpos;
    let vl = length(vd);
    let vdir = select(vec3f(0.0, 0.0, 1.0), vd / vl, vl > 1e-8);
    var lit_pbr = base_rgb * (u3.ambient.xyz * u3.ambient.w * ao);
    let extra_cnt = min(i32(ext.extra_meta.x + 0.5), 12);
    if (ggx_on) {
      lit_pbr += eval_ggx_light(in.wpos, nn, vdir, base_rgb, eff_metal, eff_rough, u3.l0_pos_kind, u3.l0_dir_range, u3.l0_color_int, u3.l0_cone) * sh;
      lit_pbr += eval_ggx_light(in.wpos, nn, vdir, base_rgb, eff_metal, eff_rough, u3.l1_pos_kind, u3.l1_dir_range, u3.l1_color_int, u3.l1_cone);
      lit_pbr += eval_ggx_light(in.wpos, nn, vdir, base_rgb, eff_metal, eff_rough, u3.l2_pos_kind, u3.l2_dir_range, u3.l2_color_int, u3.l2_cone);
      lit_pbr += eval_ggx_light(in.wpos, nn, vdir, base_rgb, eff_metal, eff_rough, u3.l3_pos_kind, u3.l3_dir_range, u3.l3_color_int, u3.l3_cone);
      for (var ei = 0; ei < 12; ei++) {
        if (ei >= extra_cnt) { break; }
        let b = ei * 4;
        lit_pbr += eval_ggx_light(in.wpos, nn, vdir, base_rgb, eff_metal, eff_rough, ext.extra_lights[b], ext.extra_lights[b + 1], ext.extra_lights[b + 2], ext.extra_lights[b + 3]);
      }
    } else {
      lit_pbr += eval_light(in.wpos, nn, vdir, base_rgb, diff_f, spec_tint, shininess, u3.mat_pbr.z, u3.l0_pos_kind, u3.l0_dir_range, u3.l0_color_int, u3.l0_cone) * sh;
      lit_pbr += eval_light(in.wpos, nn, vdir, base_rgb, diff_f, spec_tint, shininess, u3.mat_pbr.z, u3.l1_pos_kind, u3.l1_dir_range, u3.l1_color_int, u3.l1_cone);
      lit_pbr += eval_light(in.wpos, nn, vdir, base_rgb, diff_f, spec_tint, shininess, u3.mat_pbr.z, u3.l2_pos_kind, u3.l2_dir_range, u3.l2_color_int, u3.l2_cone);
      lit_pbr += eval_light(in.wpos, nn, vdir, base_rgb, diff_f, spec_tint, shininess, u3.mat_pbr.z, u3.l3_pos_kind, u3.l3_dir_range, u3.l3_color_int, u3.l3_cone);
      for (var ei = 0; ei < 12; ei++) {
        if (ei >= extra_cnt) { break; }
        let b = ei * 4;
        lit_pbr += eval_light(in.wpos, nn, vdir, base_rgb, diff_f, spec_tint, shininess, u3.mat_pbr.z, ext.extra_lights[b], ext.extra_lights[b + 1], ext.extra_lights[b + 2], ext.extra_lights[b + 3]);
      }
    }
    let hdr_max_p = select(1.0, 65504.0, u3.l3_cone.w > 0.5);
    if (env.sky_zenith.w > 0.5 && env.sky_horizon.w > 0.0) {
      let use_env_t = env.sky_zenith.w > 1.5;
      let hemi = select(eval_sky_rgb(nn, env, hdr_max_p), sample_env_equirect(nn, 1.0, hdr_max_p), use_env_t);
      let refl = nn * (2.0 * dot(nn, vdir)) - vdir;
      let env_s = select(eval_sky_rgb(refl, env, hdr_max_p), sample_env_equirect(refl, eff_rough, hdr_max_p), use_env_t);
      if (ggx_on) {
        let ndv_i = max(dot(nn, vdir), 0.001);
        let f0_d = 0.04 * clamp(ext.extra_meta.y, 0.0, 2.0);
        let f0 = mix(vec3f(f0_d), base_rgb, eff_metal);
        let om_v = 1.0 - ndv_i; let om_v2 = om_v * om_v; let sch_v = om_v2 * om_v2 * om_v;
        let f_ibl = f0 + (max(vec3f(sm), f0) - f0) * sch_v;
        let kd_ibl = (vec3f(1.0) - f_ibl) * (1.0 - eff_metal);
        let cc_ibl = select(0.0, ext.pbr_ext.y * (1.0 - clamp(ext.pbr_ext.z, 0.04, 1.0)) * (0.04 + 0.96 * sch_v) * 0.5, ext.pbr_ext.y > 0.0);
        let sh_c = ext.sheen_color_rough.xyz * (1.0 - eff_metal);
        let sh_sr = clamp(ext.sheen_color_rough.w, 0.05, 1.0);
        let sh_ibl_atten = select(1.0, 1.0 - clamp(max(sh_c.x, max(sh_c.y, sh_c.z)), 0.0, 1.0) * clamp(0.05 + 0.45 * om_v * om_v + 0.20 * sh_sr, 0.0, 0.65), (sh_c.x + sh_c.y + sh_c.z) > 0.0);
        let sh_ibl = select(vec3f(0.0), sh_c * ((0.15 + 0.85 * sch_v) * (0.35 + 0.65 * sh_sr) * 0.35), (sh_c.x + sh_c.y + sh_c.z) > 0.0);
        lit_pbr += ((base_rgb * kd_ibl * (0.5 * sh_ibl_atten) + sh_ibl) * hemi * ao + env_s * (f_ibl * (0.15 + 0.85 * sm * sm) + vec3f(cc_ibl)) * ao) * env.sky_horizon.w;
      } else {
        let sw = (0.25 + 0.75 * eff_metal) * sm;
        lit_pbr += (base_rgb * hemi * 0.5 * ao + env_s * sw) * env.sky_horizon.w;
      }
    }
    var em = select(u3.mat_emissive.xyz, srgb_to_linear3(u3.mat_emissive.xyz), lin_col) * u3.mat_pbr.w;
    if ((pbr_flags & 4) != 0) {
      em *= textureSample(em_tex, samp_em, in.uv).xyz;
    }
    lit_pbr += em;
    lit_pbr = apply_fog_3d(lit_pbr, in.wpos, u3.camera_pos.xyz, hdr_max_p, lin_col);
    let out_pbr = vec4f(clamp(lit_pbr, vec3f(0.0), vec3f(hdr_max_p)), clamp(in.alpha * alb.w, 0.0, 1.0));
    if (out_pbr.a <= 0.0) { discard; }
    return out_pbr;
  }
  return finish_vlit(in, sh);
}

fn finish_vlit(in: Vary3D, sh: f32) -> vec4f {
  let hdr_on = u3.l3_cone.w > 0.5;
  let hdr_max = select(1.0, 65504.0, hdr_on);
  var lit = in.other + in.dir0 * sh;
  if (env.sky_zenith.w > 0.5 && env.sky_horizon.w > 0.0) {
    let use_env_t = env.sky_zenith.w > 1.5;
    let nlen = length(in.wnrm);
    let wn = select(vec3f(0.0, 1.0, 0.0), in.wnrm / nlen, nlen > 1e-8);
    let hemi = select(eval_sky_rgb(wn, env, hdr_max), sample_env_equirect(wn, 1.0, hdr_max), use_env_t);
    let vd = u3.camera_pos.xyz - in.wpos;
    let vl = length(vd);
    let vdir = select(vec3f(0.0, 0.0, 1.0), vd / vl, vl > 1e-8);
    let refl = wn * (2.0 * dot(wn, vdir)) - vdir;
    let env_s = select(eval_sky_rgb(refl, env, hdr_max), sample_env_equirect(refl, clamp(u3.mat_pbr.y, 0.0, 1.0), hdr_max), use_env_t);
    let metal = clamp(u3.mat_pbr.x, 0.0, 1.0);
    let sm = clamp(1.0 - u3.mat_pbr.y, 0.0, 1.0);
    let spec_w = (0.25 + 0.75 * metal) * sm;
    let v_base_ibl = select(in.base_rgb, srgb_to_linear3(in.base_rgb), hdr_on);
    lit += (v_base_ibl * hemi * 0.5 + env_s * spec_w) * env.sky_horizon.w;
  }
  let out_col = textureSample(tex, samp, in.uv) * vec4f(clamp(lit, vec3f(0.0), vec3f(hdr_max)), in.alpha);
  if (out_col.a <= 0.0) { discard; }
  return out_col;
}

@fragment fn fs_3d_vlit(in: Vary3D) -> @location(0) vec4f {
  var sh = 1.0;
  if (env.shadow_params.x > 0.5) {
    let lc = env.light_vp * vec4f(in.wpos, 1.0);
    if (lc.w > 1e-6) {
      let ndc = lc.xyz / lc.w;
      let ux = ndc.x * 0.5 + 0.5;
      let uvy = 0.5 - ndc.y * 0.5;
      if (ndc.z >= 0.0 && ndc.z <= 1.0 && ux >= 0.0 && ux <= 1.0 && uvy >= 0.0 && uvy <= 1.0) {
        let dims = vec2f(textureDimensions(shadow_tex));
        let tu = 1.0 / dims.x;
        let tv = 1.0 / dims.y;
        let sh_nl = length(in.wnrm);
        let sh_n = select(vec3f(0.0, 1.0, 0.0), in.wnrm / sh_nl, sh_nl > 1e-8);
        let sh_ll = length(u3.l0_dir_range.xyz);
        let sh_l = select(vec3f(0.0, 1.0, 0.0), u3.l0_dir_range.xyz / sh_ll, sh_ll > 1e-8);
        let sh_ndl = clamp(dot(sh_n, sh_l), 0.0, 1.0);
        let slope_bias = env.shadow_params.y * (1.0 + 2.2 * (1.0 - sh_ndl));
        let lit_s = sample_shadow_pcf4(ux, uvy, max(ndc.z - slope_bias, 0.0), tu, tv, 0.5 * tu, 1.0 - 0.5 * tu, 0.5 * tv, 1.0 - 0.5 * tv);
        sh = 1.0 - (1.0 - lit_s) * env.shadow_params.z;
      }
    }
  }
  return finish_vlit(in, sh);
}
`;

export const WGSL_M15_SKYBOX = WGSL_M15_COMMON + `
struct SkyU {
  inv_vp: mat4x4f,
  cam_pos: vec4f,
  fx_params: vec4f,
  aurora_a: vec4f,
  aurora_b: vec4f,
  sky_zenith: vec4f,
  sky_horizon: vec4f,
  sky_ground: vec4f,
  sun_dir_glow: vec4f,
};
struct SkyVary {
  @builtin(position) pos: vec4f,
  @location(0) ndc: vec2f,
};

@group(0) @binding(0) var<uniform> su: SkyU;

@vertex fn vs_sky(@builtin(vertex_index) vid: u32) -> SkyVary {
  let x = select(-1.0, 3.0, vid == 1u);
  let y = select(-1.0, 3.0, vid == 2u);
  var out: SkyVary;
  out.pos = vec4f(x, y, 1.0, 1.0);
  out.ndc = vec2f(x, y);
  return out;
}

@fragment fn fs_sky(in: SkyVary) -> @location(0) vec4f {
  let far_h = su.inv_vp * vec4f(in.ndc.x, in.ndc.y, 1.0, 1.0);
  let far_p = select(vec3f(0.0, 1.0, 0.0), far_h.xyz / far_h.w, abs(far_h.w) > 1e-6);
  let dir = far_p - su.cam_pos.xyz;
  let hdr_max = select(1.0, 65504.0, su.cam_pos.w > 1.5);
  let dl = length(dir);
  let d = select(vec3f(0.0), dir / dl, dl > 1e-8);
  let eb = select(0.0, clamp(su.fx_params.w, -0.5, 0.85), abs(su.fx_params.w) < 1e7);
  let ey = clamp(d.y + eb, -1.0, 1.0);
  let up = clamp(ey, 0.0, 1.0);
  let dn = clamp(-ey, 0.0, 1.0);
  let mid = 1.0 - up - dn;
  var col = su.sky_horizon.xyz * mid + su.sky_zenith.xyz * up + su.sky_ground.xyz * dn;
  let sun_glow = su.sun_dir_glow.w;
  if (sun_glow > 0.0) {
    let sl = length(su.sun_dir_glow.xyz);
    let sdir = select(vec3f(0.0, 1.0, 0.0), su.sun_dir_glow.xyz / sl, sl > 1e-8);
    let sd = max(dot(d, sdir), 0.0);
    let g2 = sd * sd;
    let g8 = g2 * g2 * g2 * g2;
    let g32 = g8 * g8 * g8 * g8;
    col += vec3f(1.0, 0.96, 0.85) * (g32 * sun_glow);
  }
  col = clamp(col, vec3f(0.0), vec3f(hdr_max));
  let t_sky = select(0.0, su.fx_params.z, abs(su.fx_params.z) < 1e7);
  if (su.fx_params.x > 0.0 && ey > -0.05) {
    let sd = clamp(su.fx_params.x, 0.0, 1.0);
    let p = d * 190.0;
    let cell = floor(p);
    let f = p - cell - vec3f(0.5);
    let r1 = sin(cell.x * 127.1 + cell.y * 311.7 + cell.z * 74.7) * 43758.5453;
    let r2 = sin(cell.x * 269.5 + cell.y * 183.3 + cell.z * 246.1) * 43758.5453;
    let r3 = sin(cell.x * 113.5 + cell.y * 271.9 + cell.z * 124.6) * 43758.5453;
    let h1 = r1 - floor(r1);
    let h2 = r2 - floor(r2);
    let h3 = r3 - floor(r3);
    let thr = 1.0 - sd * 0.08;
    if (h1 > thr) {
      let h4 = (h1 * 17.3) - floor(h1 * 17.3);
      let ofs = (vec3f(h2, h3, h4) - vec3f(0.5)) * 0.56;
      let dist = length(f - ofs);
      let raw = clamp((0.24 - dist) / 0.20, 0.0, 1.0);
      let pin = raw * raw * (3.0 - 2.0 * raw);
      let core = pin * pin;
      let tw = 0.70 + 0.30 * sin(t_sky * 2.5 + h1 * 120.0);
      let hf = clamp((ey + 0.05) * 4.0, 0.0, 1.0);
      let mag = (h1 - thr) / max(1.0 - thr, 0.0001);
      let sb = (0.35 + 1.65 * mag * mag) * core * tw * hf;
      let st = mix(vec3f(1.0, 0.86, 0.68), vec3f(0.76, 0.90, 1.08), h2);
      col += st * sb;
    }
  }
  if (su.fx_params.y > 0.0 && ey > 0.02) {
    let ast = max(su.fx_params.y, 0.0);
    let inv_y = 1.0 / max(ey, 0.08);
    let px = d.x * inv_y;
    let pz = d.z * inv_y;
    let w1 = sin(px * 1.4 + t_sky * 0.35 + sin(pz * 0.9 - t_sky * 0.2) * 1.2);
    let w2 = sin(pz * 1.8 - t_sky * 0.28 + cos(px * 1.1 + t_sky * 0.22) * 1.1);
    let bw = max(0.0, 0.5 + 0.5 * w1) * max(0.0, 0.5 + 0.5 * w2);
    let band = bw * bw * sqrt(bw);
    let env_a = clamp((ey - 0.02) * 4.0, 0.0, 1.0) * clamp((1.0 - ey) * 1.8, 0.0, 1.0);
    let mk = clamp(0.5 + 0.5 * sin(px * 0.8 + pz * 0.6 + t_sky * 0.18), 0.0, 1.0);
    let acol = mix(su.aurora_a.xyz, su.aurora_b.xyz, mk);
    col += acol * (band * env_a * ast);
  }
  return vec4f(clamp(col, vec3f(0.0), vec3f(hdr_max)), 1.0);
}
`;

export const WGSL_M15_POSTFX = `
struct PfxU {
  vp: vec4f,    // (vpW, vpH, dstW, dstH)
  cfg: vec4f,   // (kind, time, 0, 0)
  p: vec4f,     // (p0, p1, p2, p3)
  tint: vec4f,  // (tintR, tintG, tintB, 1.0)
};
struct PfxVary {
  @builtin(position) pos: vec4f,
  @location(0) uv: vec2f,
};

@group(0) @binding(0) var<uniform> pfx: PfxU;
@group(1) @binding(0) var samp: sampler;
@group(1) @binding(1) var src_tex: texture_2d<f32>;
@group(1) @binding(2) var depth_tex: texture_depth_2d;

fn luma_rgb(c: vec3f) -> f32 {
  return c.r * 0.299 + c.g * 0.587 + c.b * 0.114;
}

fn sample_clamped(uv: vec2f) -> vec4f {
  return textureSampleLevel(src_tex, samp, clamp(uv, vec2f(0.0), vec2f(1.0)), 0.0);
}

fn sample_depth_clamped(uv: vec2f) -> f32 {
  let dims = vec2i(textureDimensions(depth_tex));
  let cuv = clamp(uv, vec2f(0.0), vec2f(1.0));
  let sc = clamp(vec2i(floor(cuv * vec2f(dims))), vec2i(0), max(dims - vec2i(1), vec2i(0)));
  return textureLoad(depth_tex, sc, 0);
}

fn agx_poly(x: vec3f) -> vec3f {
  let x2 = x * x;
  let x4 = x2 * x2;
  return x4 * x2 * 15.5 - x4 * x * 40.14 + x4 * 31.96 - x2 * x * 6.868 + x2 * 0.4298 + x * 0.1191 - vec3f(0.00232);
}

fn dk_prefilter(c: vec3f, thr: f32, knee: f32) -> vec3f {
  if (thr <= 0.0) { return max(c, vec3f(0.0)); }
  let br = max(c.r, max(c.g, c.b));
  let kn = max(knee, 0.0001);
  let soft = clamp(br - thr + kn, 0.0, 2.0 * kn);
  let sc = (soft * soft) / (4.0 * kn);
  let contrib = max(sc, br - thr) / max(br, 0.0001);
  return max(c, vec3f(0.0)) * max(contrib, 0.0);
}

fn ao_tap(d0: f32, ds: f32, bias: f32) -> f32 {
  let diff = d0 - ds;
  let ok = diff > bias && diff < 0.25;
  return select(0.0, clamp((diff - bias) * 16.0, 0.0, 1.0), ok);
}

var<private> VOGEL_16: array<vec2f, 16> = array<vec2f, 16>(
  vec2f(0.176777, 0.000000), vec2f(-0.225772, 0.206826),
  vec2f(0.034558, -0.393771), vec2f(0.284571, 0.371173),
  vec2f(-0.522223, -0.092374), vec2f(0.494695, -0.314685),
  vec2f(-0.165466, 0.615525), vec2f(-0.315561, -0.607594),
  vec2f(0.684642, 0.250030), vec2f(-0.712256, 0.294009),
  vec2f(0.343354, -0.733729), vec2f(0.253730, 0.808932),
  vec2f(-0.764746, -0.443186), vec2f(0.897134, -0.197232),
  vec2f(-0.547507, 0.778772), vec2f(-0.126487, -0.976090),
);

fn dof_wt(d0: f32, ds: f32, suv_y: f32, p0: f32, rng: f32, p3: f32) -> f32 {
  let cy = clamp(suv_y, 0.0, 1.0);
  let sd_coc = clamp(abs(ds - p0) / rng, 0.0, 1.0);
  let st_coc = clamp(abs(cy - 0.5) * 2.0 - 0.18, 0.0, 1.0) / 0.82;
  let s_coc = clamp(mix(sd_coc, max(sd_coc * 0.5, st_coc), p3), 0.0, 1.0);
  let fg_gate = s_coc * clamp((s_coc - 0.05) / 0.30, 0.0, 1.0);
  let bg_gate = 0.25 + 0.75 * s_coc;
  let raw_w = select(bg_gate, fg_gate, ds < d0 - 0.002);
  return select(0.0, raw_w, raw_w >= 0.0 && raw_w <= 2.0);
}

fn bloom_tap(uv: vec2f, thr: f32) -> vec3f {
  let s = sample_clamped(uv).rgb;
  let lum = luma_rgb(s);
  let w = clamp((lum - thr) / max(1.0 - thr, 0.001), 0.0, 1.0);
  return s * w;
}

@vertex fn vs_pfx(@location(0) pos: vec2f, @location(1) uv: vec2f) -> PfxVary {
  var out: PfxVary;
  let nx = (pos.x / pfx.vp.x) * 2.0 - 1.0;
  let ny = 1.0 - (pos.y / pfx.vp.y) * 2.0;
  out.pos = vec4f(nx, ny, 0.0, 1.0);
  out.uv = uv;
  return out;
}

@fragment fn fs_pfx(in: PfxVary) -> @location(0) vec4f {
  let u = in.uv.x;
  let v = in.uv.y;
  let fw = max(pfx.vp.z, 1.0);
  let fh = max(pfx.vp.w, 1.0);
  let py = v * fh;
  let kind = i32(pfx.cfg.x + 0.5);
  let time = pfx.cfg.y;
  let tr = pfx.tint.rgb;
  var col = vec4f(0.0, 0.0, 0.0, 1.0);
  switch (kind) {
    case 0: {
      let c = sample_clamped(in.uv);
      col = vec4f(c.rgb * tr, c.a);
    }
    case 1: {
      let base = sample_clamped(in.uv);
      let tx = pfx.p.z / fw;
      let ty = pfx.p.z / fh;
      let s0 = bloom_tap(vec2f(u + tx, v), pfx.p.x);
      let s1 = bloom_tap(vec2f(u - tx, v), pfx.p.x);
      let s2 = bloom_tap(vec2f(u, v + ty), pfx.p.x);
      let s3 = bloom_tap(vec2f(u, v - ty), pfx.p.x);
      let k = pfx.p.y * 0.25;
      col = vec4f(base.rgb + (s0 + s1 + s2 + s3) * k, base.a);
    }
    case 2: {
      let dx = u * 2.0 - 1.0;
      let dy = v * 2.0 - 1.0;
      let r2 = dx * dx + dy * dy;
      let w = 1.0 + pfx.p.y * r2;
      let cu = dx * w * 0.5 + 0.5;
      let cv = dy * w * 0.5 + 0.5;
      let oob = cu < 0.0 || cu > 1.0 || cv < 0.0 || cv > 1.0;
      let src = sample_clamped(vec2f(cu, cv));
      let scan = 1.0 - pfx.p.x * (0.5 + 0.5 * sin(py * 3.14159265));
      let vig = clamp(1.0 - pfx.p.z * r2 * 0.5, 0.0, 1.0);
      let rgb = select(src.rgb * (scan * vig) * tr, vec3f(0.0), oob);
      col = vec4f(rgb, src.a);
    }
    case 3: {
      let dx = pfx.p.x / fw;
      let c = sample_clamped(in.uv);
      let rr = sample_clamped(vec2f(u + dx, v)).r;
      let bb = sample_clamped(vec2f(u - dx, v)).b;
      col = vec4f(rr * tr.r, c.g * tr.g, bb * tr.b, c.a);
    }
    case 4: {
      let src = sample_clamped(in.uv);
      let er = (src.r * pfx.p.x - 0.5) * pfx.p.y + 0.5;
      let eg = (src.g * pfx.p.x - 0.5) * pfx.p.y + 0.5;
      let eb = (src.b * pfx.p.x - 0.5) * pfx.p.y + 0.5;
      let e = vec3f(er, eg, eb);
      let lum = luma_rgb(e);
      let s = vec3f(lum) + (e - vec3f(lum)) * pfx.p.z;
      let dx = u * 2.0 - 1.0;
      let dy = v * 2.0 - 1.0;
      let vig = clamp(1.0 - pfx.p.w * (dx * dx + dy * dy) * 0.5, 0.0, 1.0);
      col = vec4f(s * tr * vig, src.a);
    }
    case 5: {
      let ax = pfx.p.x / fw;
      let ay = pfx.p.x / fh;
      let ox = sin(v * pfx.p.y + time * pfx.p.z) * ax;
      let oy = cos(u * pfx.p.y + time * pfx.p.z * 0.8) * ay;
      let c = sample_clamped(vec2f(u + ox, v + oy));
      col = vec4f(c.rgb * tr, c.a);
    }
    case 6: {
      let tx = 1.0 / fw;
      let ty = 1.0 / fh;
      let c0 = sample_clamped(in.uv);
      let ll = sample_clamped(vec2f(u - tx, v)).rgb;
      let rr = sample_clamped(vec2f(u + tx, v)).rgb;
      let uu = sample_clamped(vec2f(u, v - ty)).rgb;
      let dd = sample_clamped(vec2f(u, v + ty)).rgb;
      let g = clamp((abs(luma_rgb(rr) - luma_rgb(ll)) + abs(luma_rgb(dd) - luma_rgb(uu))) * pfx.p.x, 0.0, 1.0);
      col = vec4f(tr * g, c0.a);
    }
    case 7: {
      let src = sample_clamped(in.uv);
      let c = max(clamp(src.rgb, vec3f(0.0), vec3f(65504.0)) * pfx.p.x, vec3f(0.0));
      let ins = vec3f(
        c.r * 0.84247906 + c.g * 0.07843360 + c.b * 0.07922375,
        c.r * 0.04232824 + c.g * 0.87846864 + c.b * 0.07916613,
        c.r * 0.04237565 + c.g * 0.07843360 + c.b * 0.87914297);
      let lv = clamp((log2(max(ins, vec3f(0.0000000001))) + vec3f(12.47393)) / 16.5, vec3f(0.0), vec3f(1.0));
      let sig = agx_poly(lv);
      let outs = vec3f(
        sig.r * 1.19687901 - sig.g * 0.09802088 - sig.b * 0.09902974,
        -sig.r * 0.05289685 + sig.g * 1.15190313 - sig.b * 0.09896118,
        -sig.r * 0.05297164 - sig.g * 0.09804345 + sig.b * 1.15107367);
      let outs_c = max(outs, vec3f(0.0));
      let lin = select(vec3f(0.0), pow(max(outs_c, vec3f(0.00000001)), vec3f(2.2)), outs_c > vec3f(0.0));
      let pun = select(vec3f(0.0), pow(max(lin, vec3f(0.00000001)), vec3f(pfx.p.w)), lin > vec3f(0.0));
      let lum = pun.r * 0.2126 + pun.g * 0.7152 + pun.b * 0.0722;
      let sat = clamp(mix(vec3f(lum), pun, pfx.p.y) * tr, vec3f(0.0), vec3f(1.0));
      let inv_g = 1.0 / max(pfx.p.z, 0.1);
      let out_rgb = select(vec3f(0.0), pow(max(sat, vec3f(0.00000001)), vec3f(inv_g)), sat > vec3f(0.0));
      col = vec4f(clamp(out_rgb, vec3f(0.0), vec3f(1.0)), src.a);
    }
    case 8: {
      let h = vec2f(pfx.p.z / fw, pfx.p.z / fh);
      let c0 = sample_clamped(in.uv).rgb * 4.0;
      let c1 = sample_clamped(in.uv + vec2f(-h.x, -h.y)).rgb;
      let c2 = sample_clamped(in.uv + vec2f(h.x, -h.y)).rgb;
      let c3 = sample_clamped(in.uv + vec2f(-h.x, h.y)).rgb;
      let c4 = sample_clamped(in.uv + vec2f(h.x, h.y)).rgb;
      let avg = (c0 + c1 + c2 + c3 + c4) * 0.125;
      col = vec4f(dk_prefilter(avg, pfx.p.x, pfx.p.y), 1.0);
    }
    case 9: {
      let h = vec2f(pfx.p.y / fw, pfx.p.y / fh);
      var s = sample_clamped(in.uv + vec2f(-h.x * 2.0, 0.0)).rgb;
      s += sample_clamped(in.uv + vec2f(-h.x, h.y)).rgb * 2.0;
      s += sample_clamped(in.uv + vec2f(0.0, h.y * 2.0)).rgb;
      s += sample_clamped(in.uv + vec2f(h.x, h.y)).rgb * 2.0;
      s += sample_clamped(in.uv + vec2f(h.x * 2.0, 0.0)).rgb;
      s += sample_clamped(in.uv + vec2f(h.x, -h.y)).rgb * 2.0;
      s += sample_clamped(in.uv + vec2f(0.0, -h.y * 2.0)).rgb;
      s += sample_clamped(in.uv + vec2f(-h.x, -h.y)).rgb * 2.0;
      col = vec4f((s * (pfx.p.x / 12.0)) * tr, 1.0);
    }
    case 10: {
      let c0 = sample_clamped(in.uv);
      let d0 = sample_depth_clamped(in.uv);
      let rng = max(pfx.p.y, 0.001);
      let d_coc = clamp(abs(d0 - pfx.p.x) / rng, 0.0, 1.0);
      let t_coc = clamp(abs(v - 0.5) * 2.0 - 0.18, 0.0, 1.0) / 0.82;
      let coc = clamp(mix(d_coc, max(d_coc * 0.5, t_coc), pfx.p.w), 0.0, 1.0);
      let rad = coc * pfx.p.z;
      if (!(rad > 0.15)) {
        col = c0;
      } else {
        let tx = rad / fw;
        let ty = rad / fh;
        let ix = floor(u * fw);
        let iy = floor(v * fh);
        let f0 = ix * 0.06711056 + iy * 0.00583715;
        let f1 = 52.9829189 * (f0 - floor(f0));
        let ang = (f1 - floor(f1)) * 6.2831853;
        let ca = cos(ang);
        let sa = sin(ang);
        var acc = c0.rgb;
        var wsum = 1.0;
        for (var i = 0; i < 16; i++) {
          let vd = VOGEL_16[i];
          let suv = in.uv + vec2f((vd.x * ca - vd.y * sa) * tx, (vd.x * sa + vd.y * ca) * ty);
          let wt = dof_wt(d0, sample_depth_clamped(suv), suv.y, pfx.p.x, rng, pfx.p.w);
          acc += sample_clamped(suv).rgb * wt;
          wsum += wt;
        }
        col = vec4f(select(c0.rgb, acc / select(1.0, wsum, wsum > 0.001), wsum > 0.001), c0.a);
      }
    }
    case 11: {
      let c0 = sample_clamped(in.uv);
      let d0 = sample_depth_clamped(in.uv);
      if (d0 >= 0.9999) {
        col = c0;
      } else {
        let tx = pfx.p.x / fw;
        let ty = pfx.p.x / fh;
        var occ = ao_tap(d0, sample_depth_clamped(in.uv + vec2f(tx, 0.0)), pfx.p.y);
        occ += ao_tap(d0, sample_depth_clamped(in.uv + vec2f(-tx, 0.0)), pfx.p.y);
        occ += ao_tap(d0, sample_depth_clamped(in.uv + vec2f(0.0, ty)), pfx.p.y);
        occ += ao_tap(d0, sample_depth_clamped(in.uv + vec2f(0.0, -ty)), pfx.p.y);
        occ += ao_tap(d0, sample_depth_clamped(in.uv + vec2f(tx * 0.707, ty * 0.707)), pfx.p.y);
        occ += ao_tap(d0, sample_depth_clamped(in.uv + vec2f(-tx * 0.707, ty * 0.707)), pfx.p.y);
        occ += ao_tap(d0, sample_depth_clamped(in.uv + vec2f(tx * 0.707, -ty * 0.707)), pfx.p.y);
        occ += ao_tap(d0, sample_depth_clamped(in.uv + vec2f(-tx * 0.707, -ty * 0.707)), pfx.p.y);
        let ao = clamp(1.0 - (occ * 0.125) * pfx.p.z, 0.0, 1.0);
        let sdir = vec2f(tr.r * 2.0 - 1.0, tr.g * 2.0 - 1.0);
        let sx = sdir.x * (tx * 0.5);
        let sy = sdir.y * (ty * 0.5);
        var cs = ao_tap(d0, sample_depth_clamped(in.uv + vec2f(sx * 1.0, sy * 1.0)), pfx.p.y * 1.5);
        cs = max(cs, ao_tap(d0, sample_depth_clamped(in.uv + vec2f(sx * 2.0, sy * 2.0)), pfx.p.y * 1.5));
        cs = max(cs, ao_tap(d0, sample_depth_clamped(in.uv + vec2f(sx * 3.0, sy * 3.0)), pfx.p.y * 1.5));
        cs = max(cs, ao_tap(d0, sample_depth_clamped(in.uv + vec2f(sx * 4.0, sy * 4.0)), pfx.p.y * 1.5));
        cs = max(cs, ao_tap(d0, sample_depth_clamped(in.uv + vec2f(sx * 5.0, sy * 5.0)), pfx.p.y * 1.5));
        cs = max(cs, ao_tap(d0, sample_depth_clamped(in.uv + vec2f(sx * 6.0, sy * 6.0)), pfx.p.y * 1.5));
        let csh = clamp(1.0 - cs * pfx.p.w * 0.65, 0.0, 1.0);
        col = vec4f(c0.rgb * (ao * csh), c0.a);
      }
    }
    case 12: {
      let c0 = sample_clamped(in.uv);
      let d0 = sample_depth_clamped(in.uv);
      let dist = max(d0 - pfx.p.y, 0.0);
      let fog = 1.0 - exp(-dist * pfx.p.x);
      let sun = vec2f(0.5, 0.18);
      let step_uv = (sun - in.uv) * 0.125;
      var open_sum = 0.0;
      open_sum += select(0.0, 1.0, sample_depth_clamped(in.uv + step_uv * 1.0) >= 0.995) * 0.95;
      open_sum += select(0.0, 1.0, sample_depth_clamped(in.uv + step_uv * 2.0) >= 0.995) * 0.85;
      open_sum += select(0.0, 1.0, sample_depth_clamped(in.uv + step_uv * 3.0) >= 0.995) * 0.75;
      open_sum += select(0.0, 1.0, sample_depth_clamped(in.uv + step_uv * 4.0) >= 0.995) * 0.65;
      open_sum += select(0.0, 1.0, sample_depth_clamped(in.uv + step_uv * 5.0) >= 0.995) * 0.55;
      open_sum += select(0.0, 1.0, sample_depth_clamped(in.uv + step_uv * 6.0) >= 0.995) * 0.45;
      open_sum += select(0.0, 1.0, sample_depth_clamped(in.uv + step_uv * 7.0) >= 0.995) * 0.35;
      open_sum += select(0.0, 1.0, sample_depth_clamped(in.uv + step_uv * 8.0) >= 0.995) * 0.25;
      let dsun = length(in.uv - sun);
      let scatter = exp(-dsun * pfx.p.w);
      let shaft = (open_sum * 0.125) * scatter * pfx.p.z * (0.25 + 0.75 * d0);
      col = vec4f(mix(c0.rgb, tr, clamp(fog, 0.0, 1.0)) + tr * shaft, c0.a);
    }
    case 13: {
      let tx = 1.0 / fw;
      let ty = 1.0 / fh;
      let src = sample_clamped(in.uv);
      let e = src.rgb;
      let b = sample_clamped(in.uv + vec2f(0.0, -ty)).rgb;
      let d = sample_clamped(in.uv + vec2f(-tx, 0.0)).rgb;
      let f = sample_clamped(in.uv + vec2f(tx, 0.0)).rgb;
      let h = sample_clamped(in.uv + vec2f(0.0, ty)).rgb;
      let mn = min(min(b, d), min(e, min(f, h)));
      let mx = max(max(b, d), max(e, max(f, h)));
      let head = max(vec3f(max(1.0, max(mx.r, max(mx.g, mx.b)) * 1.05)) - mx, vec3f(0.0));
      let amp = sqrt(clamp(min(mn, head) / max(mx, vec3f(0.0001)), vec3f(0.0), vec3f(1.0)));
      let peak = -1.0 / mix(8.0, 5.0, clamp(pfx.p.x, 0.0, 1.0));
      let w = amp * peak;
      let num = e + (b + d + f + h) * w;
      let den = max(vec3f(1.0) + w * 4.0, vec3f(0.0001));
      col = vec4f((num / den) * tr, src.a);
    }
    case 14: {
      let c0 = sample_clamped(in.uv);
      let d0 = sample_depth_clamped(in.uv);
      if (d0 >= 0.9995 || pfx.p.x <= 0.0) {
        col = c0;
      } else {
        let tx = 1.0 / fw;
        let ty = 1.0 / fh;
        let dl = sample_depth_clamped(in.uv + vec2f(-tx, 0.0));
        let dr = sample_depth_clamped(in.uv + vec2f(tx, 0.0));
        let du = sample_depth_clamped(in.uv + vec2f(0.0, -ty));
        let dd = sample_depth_clamped(in.uv + vec2f(0.0, ty));
        let gx = (dr - dl) * 0.5;
        let gy = (dd - du) * 0.5;
        let sn = normalize(vec3f(gx * 24.0, gy * 24.0, -1.0));
        let up_w = clamp(-sn.y * 4.0 + 0.65, 0.0, 1.0);
        if (up_w <= 0.0) {
          col = c0;
        } else {
        let raw_rd = vec2f(-2.0 * sn.z * sn.x, -2.0 * sn.z * sn.y - 0.15);
        let rd_len = length(raw_rd);
        let safe_len = max(rd_len, 0.0001);
        let rdir = select(vec2f(0.0, -1.0), raw_rd / safe_len, rd_len > 0.0001);
        let step_px = max(pfx.p.y, 4.0) * 0.125;
        let ray_dz = max((gx * rdir.x + gy * rdir.y) * step_px * 0.55, 0.0);
        let step_uv = vec2f(rdir.x * tx, rdir.y * ty) * step_px;
        var hit_uv = in.uv;
        var hit_f = 0.0;
        for (var si = 1; si <= 8; si++) {
          let sf = f32(si);
          let suv = in.uv + step_uv * sf;
          if (suv.x <= 0.01 || suv.x >= 0.99 || suv.y <= 0.01 || suv.y >= 0.99) { break; }
          let rd = d0 + ray_dz * sf;
          let sd = sample_depth_clamped(suv);
          if (sd < 0.999 && sd < (rd - 0.0005) && (rd - sd) < pfx.p.z && (d0 - sd) < pfx.p.z) {
            hit_uv = suv;
            hit_f = f32(9 - si) / 9.0;
            break;
          }
        }
        if (hit_f <= 0.0) {
          col = c0;
        } else {
          let ex = min(hit_uv.x, 1.0 - hit_uv.x);
          let ey = min(hit_uv.y, 1.0 - hit_uv.y);
          let ef = clamp(min(ex, ey) * pfx.p.w * 4.0, 0.0, 1.0);
          let hw = clamp(hit_f * ef * up_w * pfx.p.x, 0.0, 1.0);
          let hc = sample_clamped(hit_uv).rgb * tr;
          col = vec4f(mix(c0.rgb, hc, hw), c0.a);
        }
        }
      }
    }
    case 15: {
      let tx = 1.0 / fw;
      let ty = 1.0 / fh;
      let cM = sample_clamped(in.uv);
      let cN = sample_clamped(in.uv + vec2f(0.0, -ty)).rgb;
      let cS = sample_clamped(in.uv + vec2f(0.0, ty)).rgb;
      let cW = sample_clamped(in.uv + vec2f(-tx, 0.0)).rgb;
      let cE = sample_clamped(in.uv + vec2f(tx, 0.0)).rgb;
      let lM = luma_rgb(cM.rgb);
      let lN = luma_rgb(cN);
      let lS = luma_rgb(cS);
      let lW = luma_rgb(cW);
      let lE = luma_rgb(cE);
      let lMin = min(lM, min(min(lN, lS), min(lW, lE)));
      let lMax = max(lM, max(max(lN, lS), max(lW, lE)));
      let rng = lMax - lMin;
      let thr = max(pfx.p.z, lMax * pfx.p.x);
      if (rng < thr || pfx.p.w <= 0.0) {
        col = vec4f(clamp(cM.rgb * tr, vec3f(0.0), vec3f(1.0)), cM.a);
      } else {
        let lNW = luma_rgb(sample_clamped(in.uv + vec2f(-tx, -ty)).rgb);
        let lNE = luma_rgb(sample_clamped(in.uv + vec2f(tx, -ty)).rgb);
        let lSW = luma_rgb(sample_clamped(in.uv + vec2f(-tx, ty)).rgb);
        let lSE = luma_rgb(sample_clamped(in.uv + vec2f(tx, ty)).rgb);
        let edgeH = abs(lNW - 2.0 * lW + lSW) + 2.0 * abs(lN - 2.0 * lM + lS) + abs(lNE - 2.0 * lE + lSE);
        let edgeV = abs(lNW - 2.0 * lN + lNE) + 2.0 * abs(lW - 2.0 * lM + lE) + abs(lSW - 2.0 * lS + lSE);
        let isH = edgeH >= edgeV;
        let l1 = select(lW, lN, isH);
        let l2 = select(lE, lS, isH);
        let g1 = abs(l1 - lM);
        let g2 = abs(l2 - lM);
        let stepSign = select(-1.0, 1.0, g2 > g1);
        let perp = select(vec2f(tx * stepSign, 0.0), vec2f(0.0, ty * stepSign), isH);
        let tang = select(vec2f(0.0, ty), vec2f(tx, 0.0), isH);
        let lAvg = (2.0 * (lN + lS + lW + lE) + (lNW + lNE + lSW + lSE)) / 12.0;
        let subBase = clamp(abs(lAvg - lM) / max(rng, 0.0001), 0.0, 1.0);
        let subSm = subBase * subBase * (3.0 - 2.0 * subBase);
        let subBlend = subSm * subSm * clamp(pfx.p.y, 0.0, 1.0);
        let cP = sample_clamped(in.uv + perp).rgb;
        let cTM = sample_clamped(in.uv - tang).rgb;
        let cPTM = sample_clamped(in.uv + perp - tang).rgb;
        let cTP = sample_clamped(in.uv + tang).rgb;
        let cPTP = sample_clamped(in.uv + perp + tang).rgb;
        let cEdge = (cM.rgb + cP) * 0.5;
        let cA = (cTM + cPTM) * 0.5;
        let cB = (cTP + cPTP) * 0.5;
        let eMix = cEdge * 0.5 + (cA + cB) * 0.25;
        let gMax = max(g1, g2);
        let edgeW = clamp(gMax / max(rng, 0.0001) * 0.5, 0.0, 0.5);
        let w = clamp(max(edgeW, subBlend) * pfx.p.w, 0.0, 1.0);
        col = vec4f(clamp(mix(cM.rgb, eMix, w) * tr, vec3f(0.0), vec3f(1.0)), cM.a);
      }
    }
    default: {
      col = sample_clamped(in.uv);
    }
  }
  let out_max = select(1.0, 65504.0, kind >= 8 && kind != 15);
  return vec4f(clamp(col.rgb, vec3f(0.0), vec3f(out_max)), clamp(col.a, 0.0, 1.0));
}
`;

export const M15_WEBGPU_BLENDS = [
  { color: { srcFactor: "src-alpha", dstFactor: "one-minus-src-alpha", operation: "add" }, alpha: { srcFactor: "one", dstFactor: "one-minus-src-alpha", operation: "add" } },
  { color: { srcFactor: "src-alpha", dstFactor: "one", operation: "add" }, alpha: { srcFactor: "zero", dstFactor: "one", operation: "add" } },
  { color: { srcFactor: "dst", dstFactor: "one-minus-src-alpha", operation: "add" }, alpha: { srcFactor: "zero", dstFactor: "one", operation: "add" } },
  { color: { srcFactor: "one", dstFactor: "one-minus-src-alpha", operation: "add" }, alpha: { srcFactor: "one", dstFactor: "one-minus-src-alpha", operation: "add" } },
  null,
  { color: { srcFactor: "one-minus-dst", dstFactor: "one", operation: "add" }, alpha: { srcFactor: "zero", dstFactor: "one", operation: "add" } },
  { color: { srcFactor: "src-alpha", dstFactor: "one", operation: "reverse-subtract" }, alpha: { srcFactor: "zero", dstFactor: "one", operation: "add" } },
];

export function webgpuColorTarget2d(fmt, blendIdx, stMode) {
  if (stMode === 1) return { format: fmt, writeMask: 0 };
  const b = M15_WEBGPU_BLENDS[blendIdx];
  return b ? { format: fmt, blend: b } : { format: fmt };
}

export function webgpuDepthStencil2d(stMode) {
  if (stMode === 1) return { format: "stencil8", stencilFront: { compare: "always", failOp: "keep", depthFailOp: "keep", passOp: "replace" }, stencilBack: { compare: "always", failOp: "keep", depthFailOp: "keep", passOp: "replace" } };
  if (stMode === 2) return { format: "stencil8", stencilFront: { compare: "equal", failOp: "keep", depthFailOp: "keep", passOp: "keep" }, stencilBack: { compare: "equal", failOp: "keep", depthFailOp: "keep", passOp: "keep" } };
  if (stMode === 3) return { format: "stencil8", stencilFront: { compare: "not-equal", failOp: "keep", depthFailOp: "keep", passOp: "keep" }, stencilBack: { compare: "not-equal", failOp: "keep", depthFailOp: "keep", passOp: "keep" } };
  if (stMode === 4) return { format: "stencil8", stencilFront: { compare: "not-equal", failOp: "keep", depthFailOp: "keep", passOp: "replace" }, stencilBack: { compare: "not-equal", failOp: "keep", depthFailOp: "keep", passOp: "replace" } };
  return { format: "stencil8", stencilFront: { compare: "always", failOp: "keep", depthFailOp: "keep", passOp: "keep" }, stencilBack: { compare: "always", failOp: "keep", depthFailOp: "keep", passOp: "keep" } };
}

const srgbToLinLut = new Float32Array(256);
for (let i = 0; i < 256; i++) {
  const c = i / 255;
  srgbToLinLut[i] = c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
}
const LIN_TO_SRGB_LUT_SIZE = 4096;
const linToSrgbLut = new Uint8Array(LIN_TO_SRGB_LUT_SIZE);
for (let i = 0; i < LIN_TO_SRGB_LUT_SIZE; i++) {
  const c = i / (LIN_TO_SRGB_LUT_SIZE - 1);
  const s = c <= 0.0031308 ? c * 12.92 : 1.055 * Math.pow(c, 1 / 2.4) - 0.055;
  linToSrgbLut[i] = Math.min(255, Math.max(0, Math.round(s * 255)));
}
const linToSrgbU8 = (c) => {
  if (c <= 0) return 0;
  if (c >= 1) return 255;
  return linToSrgbLut[(c * (LIN_TO_SRGB_LUT_SIZE - 1) + 0.5) | 0];
};

export function buildMipLevelRgba(prev, pw, ph, srgb) {
  const nw = Math.max(1, pw >>> 1);
  const nh = Math.max(1, ph >>> 1);
  const out = new Uint8Array(nw * nh * 4);
  for (let y = 0; y < nh; y++) {
    const y0 = Math.min(ph - 1, y * 2);
    const y1 = Math.min(ph - 1, y0 + 1);
    for (let x = 0; x < nw; x++) {
      const x0 = Math.min(pw - 1, x * 2);
      const x1 = Math.min(pw - 1, x0 + 1);
      const i00 = (y0 * pw + x0) * 4;
      const i10 = (y0 * pw + x1) * 4;
      const i01 = (y1 * pw + x0) * 4;
      const i11 = (y1 * pw + x1) * 4;
      const d = (y * nw + x) * 4;
      if (srgb) {
        const a00 = prev[i00 + 3] / 255.0;
        const a10 = prev[i10 + 3] / 255.0;
        const a01 = prev[i01 + 3] / 255.0;
        const a11 = prev[i11 + 3] / 255.0;
        const asum = a00 + a10 + a01 + a11;
        const invA = asum > 1e-6 ? 1.0 / asum : 0.25;
        const wa00 = asum > 1e-6 ? a00 : 1.0;
        const wa10 = asum > 1e-6 ? a10 : 1.0;
        const wa01 = asum > 1e-6 ? a01 : 1.0;
        const wa11 = asum > 1e-6 ? a11 : 1.0;
        out[d] = linToSrgbU8((srgbToLinLut[prev[i00]] * wa00 + srgbToLinLut[prev[i10]] * wa10 + srgbToLinLut[prev[i01]] * wa01 + srgbToLinLut[prev[i11]] * wa11) * invA);
        out[d + 1] = linToSrgbU8((srgbToLinLut[prev[i00 + 1]] * wa00 + srgbToLinLut[prev[i10 + 1]] * wa10 + srgbToLinLut[prev[i01 + 1]] * wa01 + srgbToLinLut[prev[i11 + 1]] * wa11) * invA);
        out[d + 2] = linToSrgbU8((srgbToLinLut[prev[i00 + 2]] * wa00 + srgbToLinLut[prev[i10 + 2]] * wa10 + srgbToLinLut[prev[i01 + 2]] * wa01 + srgbToLinLut[prev[i11 + 2]] * wa11) * invA);
      } else {
        out[d] = (prev[i00] + prev[i10] + prev[i01] + prev[i11] + 2) >>> 2;
        out[d + 1] = (prev[i00 + 1] + prev[i10 + 1] + prev[i01 + 1] + prev[i11 + 1] + 2) >>> 2;
        out[d + 2] = (prev[i00 + 2] + prev[i10 + 2] + prev[i01 + 2] + prev[i11 + 2] + 2) >>> 2;
      }
      out[d + 3] = (prev[i00 + 3] + prev[i10 + 3] + prev[i01 + 3] + prev[i11 + 3] + 2) >>> 2;
    }
  }
  return { data: out, w: nw, h: nh };
}

export function shaderCacheKey(slot, gen) {
  const s = slot >>> 0;
  const g = gen >>> 0;
  return (s < 65536 && g < 134217728) ? (g * 65536 + s) : `${s}:${g}`;
}

export function createM15WebGpuLayouts(device, sizes) {
  const {
    UNIFORMS_3D_BYTES, M15_ENV_BYTES, M15_EXT3D_BYTES,
    M15_C3D_SCENE_BYTES, M15_C3D_PARAMS_BYTES, M15_BONES_BYTES, M15_SKY_BYTES,
  } = sizes;
  const v3Layout = {
    arrayStride: 36,
    attributes: [
      { shaderLocation: 0, offset: 0, format: "float32x3" },
      { shaderLocation: 1, offset: 12, format: "float32x3" },
      { shaderLocation: 2, offset: 24, format: "float32x2" },
      { shaderLocation: 3, offset: 32, format: "uint32" },
    ],
  };
  const instLayout = {
    arrayStride: 80,
    stepMode: "instance",
    attributes: [
      { shaderLocation: 4, offset: 0, format: "float32x4" },
      { shaderLocation: 5, offset: 16, format: "float32x4" },
      { shaderLocation: 6, offset: 32, format: "float32x4" },
      { shaderLocation: 7, offset: 48, format: "float32x4" },
      { shaderLocation: 8, offset: 64, format: "float32x4" },
    ],
  };
  const v2Layout = {
    arrayStride: 20,
    attributes: [
      { shaderLocation: 0, offset: 0, format: "float32x2" },
      { shaderLocation: 1, offset: 8, format: "float32x2" },
      { shaderLocation: 2, offset: 16, format: "uint32" },
    ],
  };
  const tangLayout = {
    arrayStride: 16,
    attributes: [{ shaderLocation: 9, offset: 0, format: "float32x4" }],
  };
  const skinLayout = {
    arrayStride: 20,
    attributes: [
      { shaderLocation: 10, offset: 0, format: "uint8x4" },
      { shaderLocation: 11, offset: 4, format: "float32x4" },
    ],
  };
  const c2dVLayout = {
    arrayStride: 16,
    attributes: [
      { shaderLocation: 0, offset: 0, format: "float32x2" },
      { shaderLocation: 1, offset: 8, format: "float32x2" },
    ],
  };
  const c2dQuadVLayout = {
    arrayStride: 64,
    stepMode: "instance",
    attributes: [
      { shaderLocation: 2, offset: 0, format: "float32x4" },
      { shaderLocation: 3, offset: 16, format: "float32x4" },
      { shaderLocation: 4, offset: 32, format: "float32x4" },
      { shaderLocation: 5, offset: 48, format: "float32x4" },
    ],
  };
  const pfxVLayout = { arrayStride: 16, attributes: [{ shaderLocation: 0, offset: 0, format: "float32x2" }, { shaderLocation: 1, offset: 8, format: "float32x2" }] };
  const gpuDepthCmps = ["less", "less-equal", "always"];
  const gpuCullModes = ["none", "back", "front"];

  const SV = GPUShaderStage.VERTEX, SF = GPUShaderStage.FRAGMENT, SVF = SV | SF;
  const mkBgl = (entries) => device.createBindGroupLayout({ entries });
  const mkBg = (layout, entries) => device.createBindGroup({ layout, entries: entries.map((resource, binding) => ({ binding, resource })) });
  const bufE = (b, v, minBindingSize, dyn = false) => ({ binding: b, visibility: v, buffer: minBindingSize ? (dyn ? { type: "uniform", hasDynamicOffset: true, minBindingSize } : { type: "uniform", minBindingSize }) : { type: "uniform" } });
  const texE = (b, v, sampleType = "float") => ({ binding: b, visibility: v, texture: { sampleType } });
  const smpE = (b, v) => ({ binding: b, visibility: v, sampler: { type: "filtering" } });
  const cmpSmpE = (b, v) => ({ binding: b, visibility: v, sampler: { type: "comparison" } });
  const bglShadow = mkBgl([bufE(0, SV, 0)]);
  const bglU3 = mkBgl([bufE(0, SVF, UNIFORMS_3D_BYTES, true)]);
  const bglPfxTex = mkBgl([smpE(0, SF), texE(1, SF), texE(2, SF, "depth")]);
  const bglTex3 = mkBgl([smpE(0, SF), texE(1, SF), texE(2, SF), texE(3, SF), texE(4, SF), smpE(5, SF), smpE(6, SF), smpE(7, SF), texE(8, SF), smpE(9, SF)]);
  const bglEnv = mkBgl([bufE(0, SVF, M15_ENV_BYTES), texE(1, SF, "depth"), bufE(2, SVF, M15_EXT3D_BYTES, true), cmpSmpE(3, SF)]);
  const bglC3dU = mkBgl([bufE(0, SVF, M15_C3D_SCENE_BYTES, true), bufE(1, SVF, M15_C3D_PARAMS_BYTES, true), bufE(2, SF, M15_ENV_BYTES), bufE(3, SF, M15_EXT3D_BYTES, true)]);
  const c3dTexEntries = [smpE(0, SF), texE(1, SF)];
  for (let i = 0; i < 8; i++) c3dTexEntries.push(texE(2 + i * 2, SVF), smpE(3 + i * 2, SVF));
  const bglC3dTex = mkBgl(c3dTexEntries);
  const bglC3dSh = mkBgl([texE(0, SF, "depth"), texE(1, SF, "depth"), texE(2, SF), smpE(3, SF)]);
  const bglBones = mkBgl([bufE(0, SV, M15_BONES_BYTES, true)]);
  const bglSky = mkBgl([bufE(0, SF, M15_SKY_BYTES)]);
  const bgl2 = mkBgl([bufE(0, SV, 16, true), smpE(1, SF), texE(2, SF)]);
  const bglPfxU = mkBgl([bufE(0, SVF, 64, true)]);
  const bglC2d = device.createBindGroupLayout({
    entries: [
      { binding: 0, visibility: SVF, buffer: { type: "uniform", hasDynamicOffset: true, minBindingSize: 32 } },
      { binding: 1, visibility: SVF, buffer: { type: "uniform", hasDynamicOffset: true, minBindingSize: 256 } },
      { binding: 2, visibility: SF, texture: { sampleType: "float" } },
      { binding: 3, visibility: SF, sampler: { type: "filtering" } },
      { binding: 4, visibility: SF, texture: { sampleType: "depth" } },
      { binding: 5, visibility: SF, texture: { sampleType: "depth" } },
      { binding: 6, visibility: SF, texture: { sampleType: "float" } },
      { binding: 7, visibility: SF, texture: { sampleType: "float" } },
      { binding: 8, visibility: SF, texture: { sampleType: "float" } },
      { binding: 9, visibility: SF, texture: { sampleType: "float" } },
      { binding: 10, visibility: SF, texture: { sampleType: "float" } },
      { binding: 11, visibility: SF, sampler: { type: "filtering" } },
      { binding: 12, visibility: SF, sampler: { type: "filtering" } },
      { binding: 13, visibility: SF, sampler: { type: "filtering" } },
      { binding: 14, visibility: SF, sampler: { type: "filtering" } },
    ],
  });
  const c3dPipeLayout = device.createPipelineLayout({ bindGroupLayouts: [bglC3dU, bglC3dTex, bglC3dSh] });
  const c3dSkinPipeLayout = device.createPipelineLayout({ bindGroupLayouts: [bglC3dU, bglC3dTex, bglC3dSh, bglBones] });
  const c2dPipeLayout = device.createPipelineLayout({ bindGroupLayouts: [bglC2d] });
  const shadowPipeLayout = device.createPipelineLayout({ bindGroupLayouts: [bglShadow] });
  const shadowSkinPipeLayout = device.createPipelineLayout({ bindGroupLayouts: [bglShadow, bglBones] });
  const dynPipe3Layout = device.createPipelineLayout({ bindGroupLayouts: [bglU3, bglTex3, bglEnv] });
  const dynSkinPipe3Layout = device.createPipelineLayout({ bindGroupLayouts: [bglU3, bglTex3, bglEnv, bglBones] });
  const pipeSkyLayout = device.createPipelineLayout({ bindGroupLayouts: [bglSky] });
  const pipe2Layout = device.createPipelineLayout({ bindGroupLayouts: [bgl2] });
  const pipePfxLayout = device.createPipelineLayout({ bindGroupLayouts: [bglPfxU, bglPfxTex] });
  return {
    v3Layout, instLayout, v2Layout, tangLayout, skinLayout, c2dVLayout, c2dQuadVLayout, pfxVLayout,
    gpuDepthCmps, gpuCullModes, mkBg,
    bglShadow, bglU3, bglPfxTex, bglTex3, bglEnv, bglC3dU, bglC3dTex, bglC3dSh, bglBones, bglSky, bgl2, bglPfxU, bglC2d,
    c3dPipeLayout, c3dSkinPipeLayout, c2dPipeLayout, shadowPipeLayout, shadowSkinPipeLayout,
    dynPipe3Layout, dynSkinPipe3Layout, pipeSkyLayout, pipe2Layout, pipePfxLayout,
  };
}

export function createM15WebGpuPipelines(device, mods, layouts) {
  const { modShadow, modShadowSkin, mod3, modSky, mod2, modPfx } = mods;
  const {
    v3Layout, instLayout, v2Layout, skinLayout, pfxVLayout,
    gpuDepthCmps, gpuCullModes,
    shadowPipeLayout, shadowSkinPipeLayout,
    dynPipe3Layout, dynSkinPipe3Layout, pipeSkyLayout, pipe2Layout, pipePfxLayout,
  } = layouts;
  const shadowPipes = [null, null, null];
  const getShadowPipe = (mode = 0) => {
    if (!shadowPipes[mode]) {
      const skin = mode === 2;
      shadowPipes[mode] = device.createRenderPipeline({
        layout: skin ? shadowSkinPipeLayout : shadowPipeLayout,
        vertex: {
          module: skin ? modShadowSkin : modShadow,
          entryPoint: skin ? "vs_shadow_skin_inst" : (mode ? "vs_shadow_inst" : "vs_shadow"),
          buffers: skin ? [v3Layout, instLayout, skinLayout] : (mode ? [v3Layout, instLayout] : [v3Layout]),
        },
        primitive: { topology: "triangle-list", cullMode: "none" },
        depthStencil: { format: "depth32float", depthWriteEnabled: true, depthCompare: "less" },
      });
    }
    return shadowPipes[mode];
  };
  const dynPipe3Cache = new Map();
  const getDynPipe3 = (fmt, depthFmt, hasInst, blendIdx, dt, dnw, cm, isSkinned = false, isVlit = false) => {
    let byDepth = dynPipe3Cache.get(fmt);
    if (!byDepth) { byDepth = new Map(); dynPipe3Cache.set(fmt, byDepth); }
    let byInt = byDepth.get(depthFmt);
    if (!byInt) { byInt = new Map(); byDepth.set(depthFmt, byInt); }
    const bi = (blendIdx >= 0 && blendIdx < 7) ? blendIdx : 0;
    const key = (hasInst ? 1 : 0) | (bi << 1) | ((dt & 3) << 4) | ((dnw & 1) << 6) | ((cm & 3) << 7) | (isSkinned ? 512 : 0) | (isVlit ? 1024 : 0);
    let p = byInt.get(key);
    if (!p) {
      const entryPt = isSkinned ? "vs_3d_skin_inst" : (hasInst ? "vs_3d_inst" : "vs_3d");
      const bufs = isSkinned ? [v3Layout, instLayout, skinLayout] : (hasInst ? [v3Layout, instLayout] : [v3Layout]);
      p = device.createRenderPipeline({
        layout: isSkinned ? dynSkinPipe3Layout : dynPipe3Layout,
        vertex: { module: mod3, entryPoint: entryPt, buffers: bufs },
        fragment: { module: mod3, entryPoint: isVlit ? "fs_3d_vlit" : "fs_3d", targets: [bi === 4 ? { format: fmt } : { format: fmt, blend: M15_WEBGPU_BLENDS[bi] }] },
        primitive: { topology: "triangle-list", frontFace: "ccw", cullMode: gpuCullModes[cm] || "none" },
        depthStencil: { format: depthFmt, depthWriteEnabled: !dnw, depthCompare: gpuDepthCmps[dt] || "less" },
      });
      byInt.set(key, p);
    }
    return p;
  };
  const pipeCache = new Map();
  const getPipesForFormat = (fmt, depthFmt = "depth24plus") => {
    const key = `${fmt}:${depthFmt}`;
    let holder = pipeCache.get(key);
    if (!holder) {
      const p2 = [null, null, null, null, null, null, null];
      const p2Depth = new Map();
      const p2St = new Map();
      const pPfx = [null, null, null, null, null, null, null];
      const pPfxDepth = new Map();
      const pPfxSt = new Map();
      let pSky = null;
      holder = {
        fmt,
        depthFmt,
        getP3: (bi, isVlit = false) => getDynPipe3(fmt, depthFmt, false, (bi >= 0 && bi < 7) ? bi : 0, 0, 0, 0, false, isVlit),
        getP3Inst: (bi, isVlit = false) => getDynPipe3(fmt, depthFmt, true, (bi >= 0 && bi < 7) ? bi : 0, 0, 0, 0, false, isVlit),
        getP3SkinInst: (bi, isVlit = false) => getDynPipe3(fmt, depthFmt, true, (bi >= 0 && bi < 7) ? bi : 0, 0, 0, 0, true, isVlit),
        getPSky() {
          if (!pSky) {
            pSky = device.createRenderPipeline({
              layout: pipeSkyLayout,
              vertex: { module: modSky, entryPoint: "vs_sky" },
              fragment: { module: modSky, entryPoint: "fs_sky", targets: [{ format: fmt }] },
              primitive: { topology: "triangle-list", cullMode: "none" },
              depthStencil: { format: depthFmt, depthWriteEnabled: false, depthCompare: "less-equal" },
            });
          }
          return pSky;
        },
        getP2(blendIdx, stMode = -1, depthOnlyFmt = null) {
          const bi = (blendIdx >= 0 && blendIdx < 7) ? blendIdx : 0;
          if (stMode >= 0) {
            const sm = (stMode >= 1 && stMode <= 4) ? stMode : 0;
            const k = bi * 8 + sm;
            let p = p2St.get(k);
            if (!p) {
              p = device.createRenderPipeline({
                layout: pipe2Layout,
                vertex: { module: mod2, entryPoint: "vs_2d", buffers: [v2Layout] },
                fragment: { module: mod2, entryPoint: "fs_main", targets: [webgpuColorTarget2d(fmt, bi, sm)] },
                primitive: { topology: "triangle-list", cullMode: "none" },
                depthStencil: webgpuDepthStencil2d(sm),
              });
              p2St.set(k, p);
            }
            return p;
          }
          if (depthOnlyFmt) {
            const k = `${bi}:${depthOnlyFmt}`;
            let p = p2Depth.get(k);
            if (!p) {
              p = device.createRenderPipeline({
                layout: pipe2Layout,
                vertex: { module: mod2, entryPoint: "vs_2d", buffers: [v2Layout] },
                fragment: { module: mod2, entryPoint: "fs_main", targets: [webgpuColorTarget2d(fmt, bi, 0)] },
                primitive: { topology: "triangle-list", cullMode: "none" },
                depthStencil: { format: depthOnlyFmt, depthWriteEnabled: false, depthCompare: "always" },
              });
              p2Depth.set(k, p);
            }
            return p;
          }
          if (!p2[bi]) {
            p2[bi] = device.createRenderPipeline({
              layout: pipe2Layout,
              vertex: { module: mod2, entryPoint: "vs_2d", buffers: [v2Layout] },
              fragment: { module: mod2, entryPoint: "fs_main", targets: [webgpuColorTarget2d(fmt, bi, 0)] },
              primitive: { topology: "triangle-list", cullMode: "none" },
            });
          }
          return p2[bi];
        },
        getPPfx(blendIdx, withStencil = false, depthOnlyFmt = null) {
          const bi = (blendIdx >= 0 && blendIdx < 7) ? blendIdx : 0;
          if (withStencil) {
            let p = pPfxSt.get(bi);
            if (!p) {
              p = device.createRenderPipeline({
                layout: pipePfxLayout,
                vertex: { module: modPfx, entryPoint: "vs_pfx", buffers: [pfxVLayout] },
                fragment: { module: modPfx, entryPoint: "fs_pfx", targets: [webgpuColorTarget2d(fmt, bi, 0)] },
                primitive: { topology: "triangle-list", cullMode: "none" },
                depthStencil: webgpuDepthStencil2d(0),
              });
              pPfxSt.set(bi, p);
            }
            return p;
          }
          if (depthOnlyFmt) {
            const k = `${bi}:${depthOnlyFmt}`;
            let p = pPfxDepth.get(k);
            if (!p) {
              p = device.createRenderPipeline({
                layout: pipePfxLayout,
                vertex: { module: modPfx, entryPoint: "vs_pfx", buffers: [pfxVLayout] },
                fragment: { module: modPfx, entryPoint: "fs_pfx", targets: [webgpuColorTarget2d(fmt, bi, 0)] },
                primitive: { topology: "triangle-list", cullMode: "none" },
                depthStencil: { format: depthOnlyFmt, depthWriteEnabled: false, depthCompare: "always" },
              });
              pPfxDepth.set(k, p);
            }
            return p;
          }
          if (!pPfx[bi]) {
            pPfx[bi] = device.createRenderPipeline({
              layout: pipePfxLayout,
              vertex: { module: modPfx, entryPoint: "vs_pfx", buffers: [pfxVLayout] },
              fragment: { module: modPfx, entryPoint: "fs_pfx", targets: [webgpuColorTarget2d(fmt, bi, 0)] },
              primitive: { topology: "triangle-list", cullMode: "none" },
            });
          }
          return pPfx[bi];
        },
      };
      pipeCache.set(key, holder);
    }
    return holder;
  };
  return { getShadowPipe, getDynPipe3, getPipesForFormat };
}

export function createM15CustomShaderPipes(device, layouts, caches) {
  const {
    v3Layout, instLayout, tangLayout, skinLayout, c2dVLayout, c2dQuadVLayout,
    gpuDepthCmps, gpuCullModes, c3dPipeLayout, c3dSkinPipeLayout, c2dPipeLayout,
  } = layouts;
  const { c3dShaderCache, c2dShaderCache } = caches;
  const getC3dShadowPipes = (slot, gen) => {
    const skey = shaderCacheKey(slot, gen);
    const entry = c3dShaderCache.get(skey);
    if (!entry) return null;
    if (!entry.shadowPipes) {
      const shBufs = entry.usesTangent ? [v3Layout, tangLayout] : [v3Layout];
      const shInstBufs = entry.usesTangent ? [v3Layout, instLayout, tangLayout] : [v3Layout, instLayout];
      const shSkinBufs = entry.usesTangent ? [v3Layout, instLayout, tangLayout, skinLayout] : [v3Layout, instLayout, skinLayout];
      const ps = [null, null, null];
      const mkSh = (m) => {
        if (m === 2 && !entry.hasSkin) return null;
        if (!ps[m]) {
          ps[m] = device.createRenderPipeline({
            layout: m === 2 ? c3dSkinPipeLayout : c3dPipeLayout,
            vertex: { module: entry.mod, entryPoint: m === 2 ? "vs_c3d_shadow_skin_inst" : (m ? "vs_c3d_shadow_inst" : "vs_c3d_shadow"), buffers: m === 2 ? shSkinBufs : (m ? shInstBufs : shBufs) },
            primitive: { topology: "triangle-list", frontFace: "ccw", cullMode: "none" },
            depthStencil: { format: "depth32float", depthWriteEnabled: true, depthCompare: "less" },
          });
        }
        return ps[m];
      };
      entry.shadowPipes = { usesTangent: entry.usesTangent, hasSkin: entry.hasSkin, getP: () => mkSh(0), getPInst: () => mkSh(1), getPSkinInst: () => mkSh(2) };
    }
    return entry.shadowPipes;
  };
  const getC3dDynPipeFor = (entry, fmt, depthFmt, byInt, hasInst, blendIdx, dt, dnw, cm, isSkinned = false) => {
    const useSkin = Boolean(isSkinned && entry.hasSkin);
    const bi = (blendIdx >= 0 && blendIdx < 7) ? blendIdx : 0;
    const key = (hasInst ? 1 : 0) | (bi << 1) | ((dt & 3) << 4) | ((dnw & 1) << 6) | ((cm & 3) << 7) | (useSkin ? 512 : 0);
    let p = byInt.get(key);
    if (!p) {
      const bufs = useSkin
        ? (entry.usesTangent ? [v3Layout, instLayout, tangLayout, skinLayout] : [v3Layout, instLayout, skinLayout])
        : hasInst
          ? (entry.usesTangent ? [v3Layout, instLayout, tangLayout] : [v3Layout, instLayout])
          : (entry.usesTangent ? [v3Layout, tangLayout] : [v3Layout]);
      const entryPt = useSkin ? "vs_c3d_skin_inst" : (hasInst ? "vs_c3d_inst" : "vs_c3d");
      p = device.createRenderPipeline({
        layout: useSkin ? c3dSkinPipeLayout : c3dPipeLayout,
        vertex: { module: entry.mod, entryPoint: entryPt, buffers: bufs },
        fragment: { module: entry.mod, entryPoint: "fs_c3d", targets: [bi === 4 ? { format: fmt } : { format: fmt, blend: M15_WEBGPU_BLENDS[bi] }] },
        primitive: { topology: "triangle-list", frontFace: "ccw", cullMode: gpuCullModes[cm] || "none" },
        depthStencil: { format: depthFmt, depthWriteEnabled: !dnw, depthCompare: gpuDepthCmps[dt] || "less" },
      });
      byInt.set(key, p);
    }
    return p;
  };
  const getC3dPipes = (slot, gen, fmt, depthFmt) => {
    const skey = shaderCacheKey(slot, gen);
    const entry = c3dShaderCache.get(skey);
    if (!entry) return null;
    let byDepth = entry.pipes.get(fmt);
    if (!byDepth) { byDepth = new Map(); entry.pipes.set(fmt, byDepth); }
    let holder = byDepth.get(depthFmt);
    if (!holder) {
      const byInt = new Map();
      holder = {
        usesTangent: entry.usesTangent,
        hasSkin: entry.hasSkin,
        byInt,
        getDyn: (hasInst, bi, dt, dnw, cm, isSkinned = false) =>
          getC3dDynPipeFor(entry, fmt, depthFmt, byInt, hasInst, bi, dt, dnw, cm, isSkinned),
        getP: (bi) => getC3dDynPipeFor(entry, fmt, depthFmt, byInt, false, (bi >= 0 && bi < 7) ? bi : 0, 0, 0, 0, false),
        getPInst: (bi) => getC3dDynPipeFor(entry, fmt, depthFmt, byInt, true, (bi >= 0 && bi < 7) ? bi : 0, 0, 0, 0, false),
        getPSkinInst: (bi) => entry.hasSkin ? getC3dDynPipeFor(entry, fmt, depthFmt, byInt, true, (bi >= 0 && bi < 7) ? bi : 0, 0, 0, 0, true) : null,
      };
      byDepth.set(depthFmt, holder);
    }
    return holder;
  };
  const getC3dDynPipe = (slot, gen, fmt, depthFmt, hasInst, blendIdx, dt, dnw, cm, isSkinned = false) => {
    const holder = getC3dPipes(slot, gen, fmt, depthFmt);
    return holder ? holder.getDyn(hasInst, blendIdx, dt, dnw, cm, isSkinned) : null;
  };
  const getC2dPipe = (slot, gen, fmt, blendIdx, stMode = -1, depthOnlyFmt = null) => {
    const skey = shaderCacheKey(slot, gen);
    const entry = c2dShaderCache.get(skey);
    if (!entry) return null;
    const bi = (blendIdx >= 0 && blendIdx < 7) ? blendIdx : 0;
    const sm = stMode >= 0 ? ((stMode >= 1 && stMode <= 4) ? stMode : 0) : -1;
    const dKey = depthOnlyFmt || "";
    let byDepth = entry.pipes.get(fmt);
    if (!byDepth) { byDepth = new Map(); entry.pipes.set(fmt, byDepth); }
    let byInt = byDepth.get(dKey);
    if (!byInt) { byInt = new Map(); byDepth.set(dKey, byInt); }
    const pkey = bi | ((sm + 1) << 3);
    let p = byInt.get(pkey);
    if (!p) {
      const desc = {
        layout: c2dPipeLayout,
        vertex: { module: entry.mod, entryPoint: "vs_c2d", buffers: entry.isQuad ? [c2dVLayout, c2dQuadVLayout] : [c2dVLayout] },
        fragment: { module: entry.mod, entryPoint: "fs_c2d", targets: [webgpuColorTarget2d(fmt, bi, sm >= 0 ? sm : 0)] },
        primitive: { topology: "triangle-list", cullMode: "none" },
      };
      if (sm >= 0) desc.depthStencil = webgpuDepthStencil2d(sm);
      else if (depthOnlyFmt) desc.depthStencil = { format: depthOnlyFmt, depthWriteEnabled: false, depthCompare: "always" };
      p = device.createRenderPipeline(desc);
      byInt.set(pkey, p);
    }
    return p;
  };
  return { getC3dShadowPipes, getC3dPipes, getC3dDynPipe, getC2dPipe };
}
