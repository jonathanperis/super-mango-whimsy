// Zero-bundler browser host presenting Fletch Wasm32 command streams via WebGPU

// (with lazy WebGL2 fallback and Canvas2D software fallback), WebAudio, and DOM input.

const UNIFORMS_3D_BYTES = 400;

export function makeMemViews(memory) {
  let buf = null, u8 = null, u32 = null, i32 = null, f32 = null;
  return () => {
    if (memory.buffer !== buf) {
      buf = memory.buffer;
      u8 = new Uint8Array(buf);
      u32 = new Uint32Array(buf);
      i32 = new Int32Array(buf);
      f32 = new Float32Array(buf);
    }
    return { buf, u8, u32, i32, f32 };
  };
}

function inRange(first, count, limit) {
  return first >= 0 && count >= 0 && first <= limit && count <= limit - first;
}

function validTexDims(tw, th, off, totalBytes) {
  if (tw <= 0 || th <= 0 || tw > 4096 || th > 4096) return false;
  const n = tw * th * 4;
  return inRange(off, n, totalBytes);
}

function unpackClear(c, out = { r: 0, g: 0, b: 0, a: 1 }) {
  out.r = (c & 255) / 255; out.g = ((c >>> 8) & 255) / 255;
  out.b = ((c >>> 16) & 255) / 255; out.a = ((c >>> 24) & 255) / 255;
  return out;
}

function isSoftwareWebGpuAdapter(adapter) {
  if (!adapter) return true;
  if (adapter.isFallbackAdapter) return true;
  const info = adapter.info;
  if (!info) return false;
  const fields = [info.architecture, info.vendor, info.device, info.description];
  for (const f of fields) {
    if (typeof f !== "string") continue;
    const s = f.toLowerCase();
    if (s.includes("swiftshader") || s.includes("llvmpipe") || s.includes("lavapipe") || s.includes("software") || s.includes("subzero")) {
      return true;
    }
  }
  return false;
}


function hashRgbaWords(u8, byteOff, byteLen) {
  let h1 = 0x811c9dc5 | 0;
  let h2 = 0x9e3779b9 | 0;
  const end = byteOff + byteLen;
  if (((u8.byteOffset + byteOff) & 3) === 0 && (byteLen & 3) === 0) {
    const len = byteLen >>> 2;
    const u32 = new Uint32Array(u8.buffer, u8.byteOffset + byteOff, len);
    // Exact full-buffer hash for <=64KB dynamic textures (e.g. interaction field);
    // strided ~4K-word fingerprint + tail words for large immutable biome textures.
    const step = len > 16384 ? (len >>> 12) : 1;
    for (let i = 0; i < len; i += step) {
      const v = u32[i] | 0;
      h1 = Math.imul(h1 ^ v, 0x01000193) | 0;
      h2 = Math.imul(h2 ^ ((v << 13) | (v >>> 19)), 0x85ebca6b) | 0;
    }
    if (step > 1 && len > 0) {
      const vEnd = u32[len - 1] | 0;
      h1 = Math.imul(h1 ^ vEnd ^ len, 0x01000193) | 0;
      h2 = Math.imul(h2 ^ ((vEnd << 7) | (vEnd >>> 25)), 0x85ebca6b) | 0;
    }
  } else {
    for (let i = byteOff; i < end; i++) {
      const v = u8[i] | 0;
      h1 = Math.imul(h1 ^ v, 0x01000193) | 0;
      h2 = Math.imul(h2 ^ (v + (i & 255)), 0x85ebca6b) | 0;
    }
  }
  return [h1 >>> 0, h2 >>> 0];
}

function readSceneHdr(memory, ptr) {
  const u = new Uint32Array(memory.buffer, ptr, 16);
  return {
    v3Count: u[0], i3Count: u[1], d3Count: u[2], u3Count: u[3],
    v2Count: u[4], i2Count: u[5], d2Count: u[6],
    texCount: u[7], texBytes: u[8], clearRgba: u[9],
    width: u[10], height: u[11],
    score: u[12], shieldPct: u[13], camMode: u[14], dspPreset: u[15],
  };
}

export {
  WEB_INPUT_PACKET_EX_BYTES,
  attachWebInputListeners,
  createWebHostHelpers,
} from "./host.mjs";

const M15_MAX_V3 = 16384;
const M15_MAX_I3 = 49152;
const M15_MAX_D3 = 256;
const M15_MAX_U3 = 256;
const M15_U3_STRIDE = 512;
const M15_MAX_V2 = 8192;
const M15_MAX_I2 = 24576;
const M15_MAX_D2 = 128;
const M15_MAX_TD = 64;
const M15_MAX_TP = 4194304;
const M15_MAX_SD3 = 128;
const M15_MAX_D3X = 256;
const M15_MAX_INST = 512;
const M15_MAX_D2X = 128;
const M15_MAX_RTD = 32;
const M15_MAX_PFX = 24;
const M15_ENV_BYTES = 144;
const M15_ENV_BUF_BYTES = 160;
export const M15_EXT3D_BYTES = 960;
const M15_EXT3D_BUF_BYTES = 960;
const M15_EXT3D_STRIDE = 1024;
const M15_C3D_HEADER_BYTES = 48;
const M15_C3D_SCENE_BYTES = 480;
const M15_C3D_SCENE_STRIDE = 512;
const M15_C3D_PARAMS_BYTES = 1024;
const M15_C3D_DESC_BYTES = 40;
const M15_C3D_DRAW_BYTES = 1552;
const M15_SKY_BYTES = 192;
const M15_C2D_DESC_BYTES = 32;
const M15_C2D_DRAW_BYTES = 368;
const M15_C2D_FRAME_STRIDE = 256;
const M15_C2D_PARAMS_STRIDE = 256;
const M15_VP_STRIDE = 256;
const M15_PFX_STRIDE = 256;

export const M15_DEFAULT_LIMITS = {
  maxV3: M15_MAX_V3, maxI3: M15_MAX_I3, maxD3: M15_MAX_D3, maxU3: M15_MAX_U3,
  maxV2: M15_MAX_V2, maxI2: M15_MAX_I2, maxD2: M15_MAX_D2,
  maxTd: M15_MAX_TD, maxTp: M15_MAX_TP,
  maxSd3: M15_MAX_SD3, maxD3x: M15_MAX_D3X, maxInst: M15_MAX_INST,
  maxD2x: M15_MAX_D2X, maxRtd: M15_MAX_RTD, maxPfx: M15_MAX_PFX,
};

function resolveM15Limits(overrides = null) {
  if (!overrides || typeof overrides !== "object") return M15_DEFAULT_LIMITS;
  const out = { ...M15_DEFAULT_LIMITS };
  for (const k of Object.keys(M15_DEFAULT_LIMITS)) {
    const v = overrides[k];
    if (typeof v === "number" && Number.isFinite(v)) {
      const iv = Math.floor(v);
      if (iv >= 1) out[k] = k === "maxRtd" ? Math.min(127, iv) : iv;
    }
  }
  return out;
}

export function allocM15Scratch(e, limitsOverride = null) {
  const lim = resolveM15Limits(limitsOverride);
  const allocated = [];
  const must = (bytes) => {
    const p = e.blood_alloc(bytes, 16) >>> 0;
    if (!p) {
      for (const blk of allocated) e.blood_free(blk.p, blk.bytes);
      throw new Error(`blood_alloc(${bytes}) failed`);
    }
    allocated.push({ p, bytes });
    return { p, bytes };
  };
  return {
    lim,
    v3: must(lim.maxV3 * 36),
    i3: must(lim.maxI3 * 4),
    d3: must(lim.maxD3 * 16),
    u3: must(lim.maxU3 * UNIFORMS_3D_BYTES),
    v2: must(lim.maxV2 * 20),
    i2: must(lim.maxI2 * 4),
    d2: must(lim.maxD2 * 16),
    td: must(lim.maxTd * 16),
    tp: must(lim.maxTp),
    hdr: must(64),
    sd3: must(lim.maxSd3 * 32),
    d3x: must(lim.maxD3x * 32),
    inst: must(lim.maxInst * 80),
    d2x: must(lim.maxD2x * 32),
    rtd: must(lim.maxRtd * 32),
    pfx: must(lim.maxPfx * 64),
    env: must(M15_ENV_BYTES),
    sky: must(M15_SKY_BYTES),
    ehdr: must(64),
  };
}

export function freeM15Scratch(e, s) {
  for (const k of Object.keys(s)) {
    if (k === "lim") continue;
    if (s[k] && s[k].p) e.blood_free(s[k].p, s[k].bytes);
  }
}

function callM15Scene(e, s, width, height, tick) {
  const lim = s.lim || M15_DEFAULT_LIMITS;
  return e.fletch_web_build_m15_scene(
    width >>> 0, height >>> 0, tick >>> 0,
    s.v3.p, lim.maxV3, s.i3.p, lim.maxI3, s.d3.p, lim.maxD3, s.u3.p, lim.maxU3,
    s.v2.p, lim.maxV2, s.i2.p, lim.maxI2, s.d2.p, lim.maxD2,
    s.td.p, lim.maxTd, s.tp.p, lim.maxTp, s.hdr.p,
    s.sd3.p, lim.maxSd3, s.d3x.p, lim.maxD3x, s.inst.p, lim.maxInst,
    s.d2x.p, lim.maxD2x, s.rtd.p, lim.maxRtd, s.pfx.p, lim.maxPfx,
    s.env.p, s.sky.p, s.ehdr.p,
  ) >>> 0;
}

function readM15ExtHdr(memory, ptr) {
  const u = new Uint32Array(memory.buffer, ptr, 16);
  return {
    shadowD3Count: u[0], d3ExCount: u[1], instCount: u[2], d2ExCount: u[3],
    rtCount: u[4], postfxCount: u[5], hasSkybox: u[6], hasShadow: u[7],
    shadowMapSize: u[8],
    hasExt3d: (u[9] & 1) !== 0,
    csmEnabled: (u[9] & 2) !== 0,
    c3dDescCount: u[10],
    c3dDrawCount: u[11],
    c3dSrcBytes: u[12],
    envMapSlot: u[13],
    c2dDescCount: u[14] & 0xFFFF,
    c2dDrawCount: u[14] >>> 16,
    c2dSrcBytes: u[15],
  };
}

export function readM15Ext3D(memory, ptr, dst = null) {
  const src = new Uint8Array(memory.buffer, ptr, M15_EXT3D_BYTES);
  if (dst && dst.byteLength >= M15_EXT3D_BYTES) {
    dst.set(src, 0);
    return dst.byteLength === M15_EXT3D_BYTES ? dst : dst.subarray(0, M15_EXT3D_BYTES);
  }
  return src.slice();
}

export function readM15Shader3DDescs(memory, ptr, count) {
  const n = count >>> 0;
  const u = new Uint32Array(memory.buffer, ptr, n * 10);
  const out = [];
  for (let i = 0; i < n; i++) {
    const b = i * 10;
    const rawWgsl = u[b + 3];
    out.push({
      slot: u[b], gen: u[b + 1],
      wgslOff: u[b + 2], wgslLen: rawWgsl & 0x1FFFFFFF,
      vsOff: u[b + 4], vsLen: u[b + 5],
      vsiOff: u[b + 6], vsiLen: u[b + 7],
      fsOff: u[b + 8], fsLen: u[b + 9],
      flags: (rawWgsl >>> 29) & 7,
    });
  }
  return out;
}

export function readM15Shader3DDraws(memory, ptr, count, dst = null) {
  const n = count >>> 0;
  const bytes = n * M15_C3D_DRAW_BYTES;
  const src = new Uint8Array(memory.buffer, ptr, bytes);
  if (dst && dst.byteLength >= bytes) {
    dst.set(src, 0);
    return dst.subarray(0, bytes);
  }
  return src.slice();
}

export function readM15Shader2DDescs(memory, ptr, count) {
  const n = count >>> 0;
  const u = new Uint32Array(memory.buffer, ptr, n * 8);
  const out = [];
  for (let i = 0; i < n; i++) {
    const b = i * 8;
    out.push({
      slot: u[b], gen: u[b + 1],
      wgslOff: u[b + 2], wgslLen: u[b + 3],
      glslOff: u[b + 4], glslLen: u[b + 5],
      flags: u[b + 6], pad0: u[b + 7],
    });
  }
  return out;
}

export function readM15Shader2DDraws(memory, ptr, count, dst = null) {
  const n = count >>> 0;
  const bytes = n * M15_C2D_DRAW_BYTES;
  const src = new Uint8Array(memory.buffer, ptr, bytes);
  if (dst && dst.byteLength >= bytes) {
    dst.set(src, 0);
    return dst.subarray(0, bytes);
  }
  return src.slice();
}

export function readM15TangentMeshDescs(memory, ptr, count) {
  const n = count >>> 0;
  const u = new Uint32Array(memory.buffer, ptr, n * 4);
  const out = [];
  for (let i = 0; i < n; i++) {
    const b = i * 4;
    out.push({ slot: u[b], fOff: u[b + 1], fCount: u[b + 2], gen: u[b + 3] });
  }
  return out;
}

const M15_BONES_BYTES = 4096;

export function readM15SkinMeshDescs(memory, ptr, count) {
  const n = count >>> 0;
  const u = new Uint32Array(memory.buffer, ptr, n * 4);
  const out = [];
  for (let i = 0; i < n; i++) {
    const b = i * 4;
    out.push({ slot: u[b], vOff: u[b + 1], vCount: u[b + 2], gen: u[b + 3] });
  }
  return out;
}

export function readM15SkinBindings(memory, ptr, count) {
  const n = count >>> 0;
  const u = new Uint32Array(memory.buffer, ptr, n * 3);
  const out = [];
  for (let i = 0; i < n; i++) {
    const b = i * 3;
    out.push({ tag: u[b], drawIdx: u[b + 1], palIdx: u[b + 2] });
  }
  return out;
}

function makeIdentitySkinPalette() {
  const f = new Float32Array(1024);
  for (let b = 0; b < 64; b++) {
    const o = b * 16;
    f[o] = 1; f[o + 5] = 1; f[o + 10] = 1; f[o + 15] = 1;
  }
  return f;
}

function packSkinVertBytes(jointsU8, vOff, weightsF32, vCount) {
  const out = new Uint8Array(vCount * 20);
  const dv = new DataView(out.buffer);
  const base4 = vOff * 4;
  for (let v = 0; v < vCount; v++) {
    const o = v * 20;
    const s = base4 + v * 4;
    out[o] = jointsU8[s];
    out[o + 1] = jointsU8[s + 1];
    out[o + 2] = jointsU8[s + 2];
    out[o + 3] = jointsU8[s + 3];
    dv.setFloat32(o + 4, weightsF32[s], true);
    dv.setFloat32(o + 8, weightsF32[s + 1], true);
    dv.setFloat32(o + 12, weightsF32[s + 2], true);
    dv.setFloat32(o + 16, weightsF32[s + 3], true);
  }
  return out;
}

function spliceGlslSkinned(src) {
  const nl = src.indexOf("\n");
  if (nl >= 0) return src.slice(0, nl + 1) + "#define FLETCH_SKINNED 1\n" + src.slice(nl + 1);
  return "#define FLETCH_SKINNED 1\n" + src;
}

export function readM15MeshDescs(memory, ptr, count) {
  const n = count >>> 0;
  const u = new Uint32Array(memory.buffer, ptr, n * 8);
  const out = [];
  for (let i = 0; i < n; i++) {
    const b = i * 8;
    out.push({
      meshSlot: u[b],
      gen: u[b + 1],
      vertOff: u[b + 2],
      vertCount: u[b + 3],
      idxOff: u[b + 4],
      idxCount: u[b + 5],
      flags: u[b + 6],
      pad0: u[b + 7],
    });
  }
  return out;
}

export function readM15CompressedTexDescs(memory, ptr, count) {
  const n = count >>> 0;
  const u = new Uint32Array(memory.buffer, ptr, n * 8);
  const out = [];
  for (let i = 0; i < n; i++) {
    const b = i * 8;
    out.push({
      slot: u[b],
      width: u[b + 1],
      height: u[b + 2],
      fmt: u[b + 3],
      mipCount: u[b + 4],
      byteOffset: u[b + 5],
      byteLen: u[b + 6],
      pad: u[b + 7],
    });
  }
  return out;
}

const EMPTY_U8 = new Uint8Array(0);

function readM15D3Ex(memory, ptr, count, pool) {
  const out = pool || [];
  out.length = count;
  if (count === 0) return out;
  const u = new Uint32Array(memory.buffer, ptr, count * 8);
  for (let i = 0; i < count; i++) {
    const b = i * 8;
    let o = out[i];
    if (!o) {
      o = { firstIndex: 0, indexCount: 0, uniformIdx: 0, texSlot: 0, firstInstance: 0, instanceCount: 0, targetRt: 0, flags: 0 };
      out[i] = o;
    }
    o.firstIndex = u[b]; o.indexCount = u[b + 1]; o.uniformIdx = u[b + 2]; o.texSlot = u[b + 3];
    o.firstInstance = u[b + 4]; o.instanceCount = u[b + 5]; o.targetRt = u[b + 6]; o.flags = u[b + 7];
  }
  return out;
}

function readM15D2Ex(memory, ptr, count, pool) {
  const out = pool || [];
  out.length = count;
  if (count === 0) return out;
  const u = new Uint32Array(memory.buffer, ptr, count * 8);
  const iv = new Int32Array(memory.buffer, ptr, count * 8);
  for (let i = 0; i < count; i++) {
    const b = i * 8;
    const rawTex = u[b + 2];
    let o = out[i];
    if (!o) {
      o = { firstIndex: 0, indexCount: 0, texSlot: 0, stencilMode: 0, stencilRef: 0, flags: 0, scX: 0, scY: 0, scW: 0, scH: 0 };
      out[i] = o;
    }
    o.firstIndex = u[b]; o.indexCount = u[b + 1];
    o.texSlot = rawTex & 0xFFFF; o.stencilMode = (rawTex >>> 16) & 0xFF; o.stencilRef = (rawTex >>> 24) & 0xFF;
    o.flags = u[b + 3]; o.scX = iv[b + 4]; o.scY = iv[b + 5]; o.scW = iv[b + 6]; o.scH = iv[b + 7];
  }
  return out;
}

function readM15RtDescs(memory, ptr, count, pool) {
  const out = pool || [];
  out.length = count;
  if (count === 0) return out;
  const u = new Uint32Array(memory.buffer, ptr, count * 8);
  for (let i = 0; i < count; i++) {
    const b = i * 8;
    const pad1 = u[b + 7];
    let o = out[i];
    if (!o) {
      o = { rtSlot: 0, passSlot: 0, physSlot: 0, preserveColor: false, preserveDepth: false, texSlot: 0, width: 0, height: 0, clearRgba: 0, samples: 0, passOrder: 0, depthTexSlot: 0, hdr: false, copyDepthFromRt: 0, copyColorFromRt: 0 };
      out[i] = o;
    }
    const rawSlot = u[b];
    const passSlot = rawSlot & 0xFF;
    const physSlot = ((rawSlot >>> 8) & 0xFF) || passSlot;
    o.rtSlot = passSlot; o.passSlot = passSlot; o.physSlot = physSlot;
    o.preserveColor = (rawSlot & 0x10000) !== 0; o.preserveDepth = (rawSlot & 0x20000) !== 0;
    o.texSlot = u[b + 1]; o.width = u[b + 2]; o.height = u[b + 3];
    o.clearRgba = u[b + 4]; o.samples = u[b + 5]; o.passOrder = u[b + 6];
    o.depthTexSlot = pad1 & 0xFFFF; o.hdr = (pad1 & 0x10000) !== 0;
    o.copyDepthFromRt = (pad1 >>> 17) & 0xFF; o.copyColorFromRt = (pad1 >>> 25) & 0x7F;
  }
  return out;
}

function readM15PostFx(memory, ptr, count, pool) {
  const out = pool || [];
  out.length = count;
  if (count === 0) return out;
  const u = new Uint32Array(memory.buffer, ptr, count * 16);
  const f = new Float32Array(memory.buffer, ptr, count * 16);
  for (let i = 0; i < count; i++) {
    const b = i * 16;
    const rawTarget = u[b + 2];
    let o = out[i];
    if (!o) {
      o = { kind: 0, srcTexSlot: 0, targetRt: 0, depthTexSlot: 0, flags: 0, dstX: 0, dstY: 0, dstW: 0, dstH: 0, p0: 0, p1: 0, p2: 0, p3: 0, tintR: 0, tintG: 0, tintB: 0, timeSec: 0 };
      out[i] = o;
    }
    o.kind = u[b]; o.srcTexSlot = u[b + 1]; o.targetRt = rawTarget & 0xFF; o.depthTexSlot = (rawTarget >>> 16) & 0xFFFF; o.flags = u[b + 3];
    o.dstX = f[b + 4]; o.dstY = f[b + 5]; o.dstW = f[b + 6]; o.dstH = f[b + 7];
    o.p0 = f[b + 8]; o.p1 = f[b + 9]; o.p2 = f[b + 10]; o.p3 = f[b + 11];
    o.tintR = f[b + 12]; o.tintG = f[b + 13]; o.tintB = f[b + 14]; o.timeSec = f[b + 15];
  }
  return out;
}

function clampScissor(x, y, w, h, vpW, vpH, out = { x: 0, y: 0, w: 0, h: 0 }) {
  const x0 = Math.max(0, Math.min(vpW, x)), y0 = Math.max(0, Math.min(vpH, y));
  out.x = x0; out.y = y0;
  out.w = Math.max(0, Math.min(vpW, x + w)) - x0;
  out.h = Math.max(0, Math.min(vpH, y + h)) - y0;
  return out;
}
function writeQuad6(dst, o, x0, y0, x1, y1, v0, v1) {
  dst[o]=x0; dst[o+1]=y0; dst[o+2]=0; dst[o+3]=v0; dst[o+4]=x0; dst[o+5]=y1; dst[o+6]=0; dst[o+7]=v1;
  dst[o+8]=x1; dst[o+9]=y1; dst[o+10]=1; dst[o+11]=v1; dst[o+12]=x0; dst[o+13]=y0; dst[o+14]=0; dst[o+15]=v0;
  dst[o+16]=x1; dst[o+17]=y1; dst[o+18]=1; dst[o+19]=v1; dst[o+20]=x1; dst[o+21]=y0; dst[o+22]=1; dst[o+23]=v0;
}

function decodeBlend2d(flags) {
  return ((flags >>> 3) & 3) | ((flags & 64) !== 0 ? 4 : 0);
}

async function createM15WebGpuBackend(canvas, width, height, opts = {}) {
  if (!navigator.gpu) return null;
  let curW = Math.max(1, Math.min(8192, Math.round(width || 1)));
  let curH = Math.max(1, Math.min(8192, Math.round(height || 1)));
  const wgslPromise = loadWgsl();
  const adapter = await navigator.gpu.requestAdapter();
  if (!adapter || (!opts?.allowSoftwareAdapter && isSoftwareWebGpuAdapter(adapter))) return null;
  const reqFeatures = [];
  const hasBc = adapter.features && adapter.features.has("texture-compression-bc");
  const hasAstc = adapter.features && adapter.features.has("texture-compression-astc");
  if (hasBc) reqFeatures.push("texture-compression-bc");
  if (hasAstc) reqFeatures.push("texture-compression-astc");
  const [device, wgsl] = await Promise.all([
    adapter.requestDevice(reqFeatures.length ? { requiredFeatures: reqFeatures } : undefined),
    wgslPromise,
  ]);
  let lost = false;
  let disposed = false;
  const reportErr = (ev) => {
    if (!disposed && typeof opts?.onUncapturedError === "function") try { opts.onUncapturedError(ev); } catch {}
  };
  device.lost?.then?.((info) => {
    lost = true;
    if (!disposed && typeof opts?.onDeviceLost === "function") return opts.onDeviceLost(info);
  })?.catch?.(() => {});
  device.addEventListener?.("uncapturederror", reportErr);
  const compressedTexMask = 3 | (hasBc ? (1 << 2) | (1 << 3) | (1 << 4) | (1 << 5) : 0) | (hasAstc ? (1 << 6) | (1 << 7) : 0);
  const ctx = canvas.getContext("webgpu");
  if (!ctx) { disposed = true; lost = true; device.removeEventListener?.("uncapturederror", reportErr); device.destroy(); return null; }
  try {
  const format = navigator.gpu.getPreferredCanvasFormat();
  ctx.configure({ device, format, alphaMode: "opaque", usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.COPY_SRC });

  const modShadow = device.createShaderModule({ code: wgsl.WGSL_M15_SHADOW });
  const modShadowSkin = device.createShaderModule({ code: wgsl.WGSL_M15_SHADOW_SKIN });
  const mod3 = device.createShaderModule({ code: wgsl.WGSL_M15_3D });
  const modSky = device.createShaderModule({ code: wgsl.WGSL_M15_SKYBOX });
  const mod2 = device.createShaderModule({ code: wgsl.WGSL_2D });
  const modPfx = device.createShaderModule({ code: wgsl.WGSL_M15_POSTFX });
  const { buildMipLevelRgba } = wgsl;
  const layouts = wgsl.createM15WebGpuLayouts(device, {
    UNIFORMS_3D_BYTES, M15_ENV_BYTES, M15_EXT3D_BYTES,
    M15_C3D_SCENE_BYTES, M15_C3D_PARAMS_BYTES, M15_BONES_BYTES, M15_SKY_BYTES,
  });
  const {
    mkBg,
    bglShadow, bglU3, bglPfxTex, bglTex3, bglEnv, bglC3dU, bglC3dTex, bglC3dSh, bglBones, bglSky, bgl2, bglPfxU, bglC2d,
  } = layouts;
  const { getShadowPipe, getDynPipe3, getPipesForFormat } = wgsl.createM15WebGpuPipelines(
    device,
    { modShadow, modShadowSkin, mod3, modSky, mod2, modPfx },
    layouts,
  );

  let vb3 = device.createBuffer({ size: M15_MAX_V3 * 36, usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST });
  let ib3 = device.createBuffer({ size: M15_MAX_I3 * 4, usage: GPUBufferUsage.INDEX | GPUBufferUsage.COPY_DST });
  let instBuf = device.createBuffer({ size: M15_MAX_INST * 80, usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST });
  let ub3 = device.createBuffer({ size: M15_MAX_U3 * M15_U3_STRIDE, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
  let ubBones = device.createBuffer({ size: M15_BONES_BYTES, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
  device.queue.writeBuffer(ubBones, 0, makeIdentitySkinPalette());
  let bonesBg = mkBg(bglBones, [{ buffer: ubBones, offset: 0, size: M15_BONES_BYTES }]);
  let skinPalCount = 0;
  const skinSd3Map = new Map();
  const skinD3xMap = new Map();
  let vb2 = device.createBuffer({ size: M15_MAX_V2 * 20, usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST });
  let ib2 = device.createBuffer({ size: M15_MAX_I2 * 4, usage: GPUBufferUsage.INDEX | GPUBufferUsage.COPY_DST });
  let ub2 = device.createBuffer({ size: (1 + M15_MAX_RTD) * M15_VP_STRIDE, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
  const ubEnv = device.createBuffer({ size: M15_ENV_BUF_BYTES, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
  const ubEnvNoTex = device.createBuffer({ size: M15_ENV_BUF_BYTES, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
  const ubEnvC3d = device.createBuffer({ size: M15_ENV_BUF_BYTES, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
  const ubEnvC1 = device.createBuffer({ size: M15_ENV_BUF_BYTES, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
  let ubExt3d = device.createBuffer({ size: (1 + M15_MAX_RTD) * M15_EXT3D_STRIDE, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
  let ubC3dScene = device.createBuffer({ size: 8 * M15_C3D_SCENE_STRIDE, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
  let ubC3dParams = device.createBuffer({ size: 8 * M15_C3D_PARAMS_BYTES, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
  const ubSky = device.createBuffer({ size: M15_SKY_BYTES, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
  let vbPfx = device.createBuffer({ size: M15_MAX_PFX * 6 * 16, usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST });
  let ubPfx = device.createBuffer({ size: M15_MAX_PFX * M15_PFX_STRIDE, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
  let tb3 = device.createBuffer({ size: Math.max(16, M15_MAX_V3 * 16), usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST });
  let tb3VertCount = 0;
  let fallbackTangBuf = null;
  let fallbackTangVerts = 0;
  let vbC2d = device.createBuffer({ size: 8 * 6 * 16, usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST });
  const vbUnitQuad = device.createBuffer({ size: 6 * 16, usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST });
  device.queue.writeBuffer(vbUnitQuad, 0, new Float32Array([0, 0, 0, 0, 0, 1, 0, 1, 1, 1, 1, 1, 0, 0, 0, 0, 1, 1, 1, 1, 1, 0, 1, 0]));
  let vbC2dQuads = device.createBuffer({ size: 8 * 64, usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST });
  let ubC2dFrame = device.createBuffer({ size: 8 * M15_C2D_FRAME_STRIDE, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
  let ubC2dParams = device.createBuffer({ size: 8 * M15_C2D_PARAMS_STRIDE, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });

  const ensureGpuBuf = (cur, needed, usage) => {
    if (needed <= cur.size) return { buf: cur, grown: false };
    let cap = cur.size;
    while (cap < needed) cap *= 2;
    cur.destroy();
    return { buf: device.createBuffer({ size: cap, usage }), grown: true };
  };

  let depthTex = device.createTexture({ size: [curW, curH], format: "depth24plus", usage: GPUTextureUsage.RENDER_ATTACHMENT });
  let depthView = depthTex.createView();
  const dummyShadow = device.createTexture({ size: [1, 1], format: "depth32float", usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING });
  const dummyShadowView = dummyShadow.createView();
  {
    const initEnc = device.createCommandEncoder();
    const initPass = initEnc.beginRenderPass({
      colorAttachments: [],
      depthStencilAttachment: {
        view: dummyShadowView,
        depthClearValue: 1.0,
        depthLoadOp: "clear",
        depthStoreOp: "store",
      },
    });
    initPass.end();
    device.queue.submit([initEnc.finish()]);
  }
  let shadowTex = null;
  let shadowView = null;
  let shadowNeedsClear = false;
  let shadowSize = 0;
  let shadowIsCsm = false;
  let envBg = null;
  let envBgNoTex = null;
  const cacheSetFifo = (map, k, v, max = 1024) => {
    if (map.size >= max) map.delete(map.keys().next().value);
    map.set(k, v);
  };
  const sampShadowCmp = device.createSampler({ compare: "less-equal", magFilter: "linear", minFilter: "linear", addressModeU: "clamp-to-edge", addressModeV: "clamp-to-edge" });
  const rebuildEnvBgs = (sv) => {
    envBg = mkBg(bglEnv, [{ buffer: ubEnv, size: M15_ENV_BYTES }, sv, { buffer: ubExt3d, offset: 0, size: M15_EXT3D_BYTES }, sampShadowCmp]);
    envBgNoTex = mkBg(bglEnv, [{ buffer: ubEnvNoTex, size: M15_ENV_BYTES }, sv, { buffer: ubExt3d, offset: 0, size: M15_EXT3D_BYTES }, sampShadowCmp]);
  };
  const c3dShBgCache = new Map();
  let curShadowViewId = 0;
  let shadowViewSeq = 1;
  const getC3dShBg = (shView, shId, sdView, sdId, envView, envId) => {
    const key = (shId < 131072 && sdId < 131072 && envId < 131072) ? ((shId * 131072 + sdId) * 131072 + envId) : `${shId}:${sdId}:${envId}`;
    let bg = c3dShBgCache.get(key);
    if (!bg) { bg = mkBg(bglC3dSh, [shView, sdView, envView, sampEnv]); cacheSetFifo(c3dShBgCache, key, bg); }
    return bg;
  };
  let dummyC3dShBg = null;
  const getDummyC3dShBg = () => {
    if (!dummyC3dShBg) dummyC3dShBg = mkBg(bglC3dSh, [dummyShadowView, dummyShadowView, whiteEnt.view, sampEnv]);
    return dummyC3dShBg;
  };
  const shadowBg = mkBg(bglShadow, [{ buffer: ubEnv, size: M15_ENV_BYTES }]);
  const shadowBg1 = mkBg(bglShadow, [{ buffer: ubEnvC1, size: M15_ENV_BYTES }]);
  let c3dUBg = null, c3dUBgNoEnv = null;
  const rebuildC3dUBgs = () => {
    const sRes = { buffer: ubC3dScene, offset: 0, size: M15_C3D_SCENE_BYTES };
    const pRes = { buffer: ubC3dParams, offset: 0, size: M15_C3D_PARAMS_BYTES };
    const xRes = { buffer: ubExt3d, offset: 0, size: M15_EXT3D_BYTES };
    c3dUBg = mkBg(bglC3dU, [sRes, pRes, { buffer: ubEnvC3d, size: M15_ENV_BYTES }, xRes]);
    c3dUBgNoEnv = mkBg(bglC3dU, [sRes, pRes, { buffer: ubEnvNoTex, size: M15_ENV_BYTES }, xRes]);
  };
  rebuildC3dUBgs();
  const skyBg = mkBg(bglSky, [{ buffer: ubSky, size: M15_SKY_BYTES }]);
  let u3Bg = mkBg(bglU3, [{ buffer: ub3, offset: 0, size: UNIFORMS_3D_BYTES }]);
  let pfxUBg = mkBg(bglPfxU, [{ buffer: ubPfx, offset: 0, size: 64 }]);

  const sampNear = device.createSampler({ magFilter: "nearest", minFilter: "nearest", mipmapFilter: "nearest", addressModeU: "clamp-to-edge", addressModeV: "clamp-to-edge" });
  const sampLin = device.createSampler({ magFilter: "linear", minFilter: "linear", mipmapFilter: "linear", addressModeU: "clamp-to-edge", addressModeV: "clamp-to-edge" });
  const sampNearRep = device.createSampler({ magFilter: "nearest", minFilter: "nearest", mipmapFilter: "nearest", addressModeU: "repeat", addressModeV: "repeat" });
  const sampLinRep = device.createSampler({ magFilter: "linear", minFilter: "linear", mipmapFilter: "linear", addressModeU: "repeat", addressModeV: "repeat" });
  const sampEnv = device.createSampler({ magFilter: "linear", minFilter: "linear", mipmapFilter: "linear", addressModeU: "repeat", addressModeV: "clamp-to-edge" });
  const samplersByFlag = [sampNear, sampLin, sampNearRep, sampLinRep];
  const gpuAnisoLevels = [1, 2, 4, 8, 16];
  const gpuAnisoSamplers = new Array(32);
  const getGpuSampler = (sflags, anisoBucket) => {
    const sf = sflags & 3;
    const ab = anisoBucket & 7;
    if (ab === 0) return samplersByFlag[sf];
    const idx = sf | (ab << 2);
    let s = gpuAnisoSamplers[idx];
    if (!s) {
      const am = (sf & 2) !== 0 ? "repeat" : "clamp-to-edge";
      const ma = gpuAnisoLevels[Math.min(ab, 4)];
      s = device.createSampler({ magFilter: "linear", minFilter: "linear", mipmapFilter: "linear", addressModeU: am, addressModeV: am, maxAnisotropy: ma });
      gpuAnisoSamplers[idx] = s;
    }
    return s;
  };

  const whiteTex = device.createTexture({ size: [1, 1], format: "rgba8unorm", usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST });
  device.queue.writeTexture({ texture: whiteTex }, new Uint8Array([255, 255, 255, 255]), { bytesPerRow: 4 }, [1, 1]);
  const whiteView = whiteTex.createView();
  let nextViewId = 1;
  const makeTexEntries = (view, viewId = nextViewId++) => ({
    viewId, view,
    bg3: mkBg(bglTex3, [sampNear, view, whiteView, whiteView, whiteView, sampNear, sampNear, sampNear, whiteView, sampEnv]),
    bgPfx: mkBg(bglPfxTex, [sampLin, view, dummyShadowView]),
  });
  let whiteEnt = makeTexEntries(whiteView, 0);
  let u3Staging = new Uint8Array(M15_MAX_U3 * M15_U3_STRIDE);
  let u3F32 = new Float32Array(u3Staging.buffer);
  let u3PbrFlags = new Uint8Array(M15_MAX_U3);
  let extActiveFlags = new Uint8Array(16);
  let vpStaging = new Float32Array(((1 + M15_MAX_RTD) * M15_VP_STRIDE) / 4);
  let pfxVStaging = new Float32Array(M15_MAX_PFX * 6 * 4);
  let pfxUStaging = new Float32Array((M15_MAX_PFX * M15_PFX_STRIDE) / 4);
  const envStaging = new Uint8Array(M15_ENV_BUF_BYTES);
  const envC1Staging = new Uint8Array(M15_ENV_BUF_BYTES);
  const ext3dStaging = new Uint8Array(M15_EXT3D_BUF_BYTES);
  let ext3dPalStaging = new Uint8Array(M15_EXT3D_BYTES);
  let ext3dPalF32 = new Float32Array(ext3dPalStaging.buffer);
  let ext3dPalCount = 0;
  let ext3dDrawIdx = null;
  let ext3dPerRtStaging = new Uint8Array((1 + M15_MAX_RTD) * M15_EXT3D_STRIDE);
  let ext3dPerRtF32 = new Float32Array(ext3dPerRtStaging.buffer);
  let hasExt3dPending = false;
  const c3dDecoder = new TextDecoder();
  const c3dShaderCache = new Map();
  const c3dTexBgCache = new Map();
  const sd3Pool = [], d3xPool = [], d2xPool = [], rtdPool = [], pfxPool = [];
  const fbQuadF32 = new Float32Array(16), fbQuadU8 = new Uint8Array(fbQuadF32.buffer);
  let c3dDrawsStaging = EMPTY_U8;
  let c3dSceneStaging = new Uint8Array(8 * M15_C3D_SCENE_STRIDE);
  let c3dParamsStaging = new Uint8Array(8 * M15_C3D_PARAMS_BYTES);
  const c2dShaderCache = new Map();
  const c2dBgCache = new Map();
  let c2dDrawsStaging = EMPTY_U8;
  let c2dSrcStaging = EMPTY_U8;
  let c2dVStaging = new Float32Array(8 * 24);
  let c2dQuadsStaging = new Uint8Array(8 * 64);
  let c2dFrameStaging = new Uint8Array(8 * M15_C2D_FRAME_STRIDE);
  let c2dParamsStaging = new Uint8Array(8 * M15_C2D_PARAMS_STRIDE);
  const ensureFallbackTang = (minVerts) => {
    const need = Math.max(16, minVerts | 0);
    if (!fallbackTangBuf || need > fallbackTangVerts) {
      let cap = Math.max(64, fallbackTangVerts || 64);
      while (cap < need) cap *= 2;
      if (fallbackTangBuf) fallbackTangBuf.destroy();
      const arr = new Float32Array(cap * 4);
      for (let i = 0; i < cap; i++) { arr[i * 4] = 1; arr[i * 4 + 3] = 1; }
      fallbackTangBuf = device.createBuffer({ size: cap * 16, usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST });
      device.queue.writeBuffer(fallbackTangBuf, 0, arr);
      fallbackTangVerts = cap;
    }
    return fallbackTangBuf;
  };
  const texCache = new Map();
  const rtCache = new Map();
  const stencilCache = new Map();
  const screenGrabCache = new Map();
  const ensureScreenGrab = (rtSlot, fmt, w, h) => {
    let sc = screenGrabCache.get(rtSlot);
    if (!sc || sc.w !== w || sc.h !== h || sc.fmt !== fmt) {
      if (sc) sc.tex.destroy();
      const tex = device.createTexture({ size: [w, h], format: fmt, usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST });
      sc = { tex, view: tex.createView(), viewId: nextViewId++, w, h, fmt };
      screenGrabCache.set(rtSlot, sc);
    }
    return sc;
  };
  const stencilInited = new Set();
  const ensureStencilView = (rtSlot, w, h) => {
    let sc = stencilCache.get(rtSlot);
    if (!sc || sc.w !== w || sc.h !== h) {
      if (sc) sc.tex.destroy();
      const tex = device.createTexture({ size: [w, h], format: "stencil8", usage: GPUTextureUsage.RENDER_ATTACHMENT });
      sc = { tex, view: tex.createView(), w, h };
      stencilCache.set(rtSlot, sc);
    }
    return sc.view;
  };
  const meshCache = new Map();
  const pbrBgCache = new Map();
  const pbrSimpleBgCache = new Map();
  const pfxTexBgCache = new Map();
  const bg2Cache = new Map();
  const getBg2 = (ent, sf2, aniso2) => {
    const key = ent.viewId * 32 + (aniso2 << 2) + sf2;
    let bg = bg2Cache.get(key);
    if (!bg) { bg = mkBg(bgl2, [{ buffer: ub2, offset: 0, size: 16 }, getGpuSampler(sf2, aniso2), ent.view]); cacheSetFifo(bg2Cache, key, bg); }
    return bg;
  };
  const getTangBuf = (gm, usesT, v3c) => !usesT ? null : (gm ? ((gm.tbuf && gm.tVertCount >= gm.vertCount) ? gm.tbuf : ensureFallbackTang(gm.vertCount)) : ((tb3VertCount >= v3c && tb3VertCount > 0) ? tb3 : ensureFallbackTang(v3c)));
  const c3dAuxEnts = new Array(8), c3dAuxSf = new Uint8Array(8), c3dAuxAn = new Uint8Array(8);
  const c2dAuxEnts = new Array(4), c2dAuxSf = new Uint8Array(4), c2dAuxAn = new Uint8Array(4);
  const c2dPool = [], byPassRts = [], rtFlags = new Uint16Array(128), physToExtSlice = new Int16Array(128);
  const dynOff1 = new Uint32Array(1), dynOff2 = new Uint32Array(2), dynOff3 = new Uint32Array(3);
  const emitCur = { di: 0, pi: 0, ci: 0, grabbedCi: -1, screenView: null, screenViewId: 0 };
  const emitReq = { kind: "", ci: 0, val: 0 };
  const clearVal = { r: 0, g: 0, b: 0, a: 1 };
  const scRectTmp = { x: 0, y: 0, w: 0, h: 0 };
  const ps = { p: null, lt: 0, v0: null, v1: null, v1o: -1, v2: null, v3: null, ib: null, sx: -1, sy: -1, sw: -1, sh: -1, sr: -1, b0: null, o0: -1, o1: -1, o2: -1, b1: null, b2: null, b2o: -1, b3: null, b3o: -1 };
  const clrBgs = () => { ps.b0 = ps.b1 = ps.b2 = ps.b3 = null; ps.o0 = ps.o1 = ps.o2 = ps.b2o = ps.b3o = -1; };
  const resetPassState = (w, h) => { ps.p = ps.v0 = ps.v1 = ps.v2 = ps.v3 = ps.ib = null; ps.lt = 0; ps.v1o = ps.sr = -1; ps.sx = ps.sy = 0; ps.sw = w; ps.sh = h; clrBgs(); };
  const beginPass = (enc, cv, cl, cval, dv, dl, w, h) => {
    const desc = { colorAttachments: cv ? [cl === "clear" ? { view: cv, loadOp: cl, clearValue: cval, storeOp: "store" } : { view: cv, loadOp: cl, storeOp: "store" }] : [] };
    if (dv) desc.depthStencilAttachment = dl === "clear" ? { view: dv, depthClearValue: 1, depthLoadOp: dl, depthStoreOp: "store" } : { view: dv, depthLoadOp: dl, depthStoreOp: "store" };
    resetPassState(w, h);
    return enc.beginRenderPass(desc);
  };
  const setPipe = (p, pipe, lt) => { if (ps.p !== pipe) { p.setPipeline(pipe); ps.p = pipe; } if (ps.lt !== lt) { ps.lt = lt; clrBgs(); } };
  const setVb0 = (p, b) => { if (ps.v0 !== b) { p.setVertexBuffer(0, b); ps.v0 = b; } };
  const setVb1 = (p, b, o = 0) => { if (ps.v1 !== b || ps.v1o !== o) { o ? p.setVertexBuffer(1, b, o) : p.setVertexBuffer(1, b); ps.v1 = b; ps.v1o = o; } };
  const setVb2 = (p, b) => { if (ps.v2 !== b) { p.setVertexBuffer(2, b); ps.v2 = b; } };
  const setVb3 = (p, b) => { if (ps.v3 !== b) { p.setVertexBuffer(3, b); ps.v3 = b; } };
  const setIb = (p, b) => { if (ps.ib !== b) { p.setIndexBuffer(b, "uint32"); ps.ib = b; } };
  const setSc = (p, x, y, w, h) => { if (ps.sx !== x || ps.sy !== y || ps.sw !== w || ps.sh !== h) { p.setScissorRect(x, y, w, h); ps.sx = x; ps.sy = y; ps.sw = w; ps.sh = h; } };
  const setSr = (p, v) => { if (ps.sr !== v) { p.setStencilReference(v); ps.sr = v; } };
  const setB0 = (p, bg, n = 0, o0 = -1, o1 = -1, o2 = -1) => {
    if (ps.b0 === bg && ps.o0 === o0 && ps.o1 === o1 && ps.o2 === o2) return;
    if (!n) p.setBindGroup(0, bg);
    else if (n === 1) { dynOff1[0] = o0; p.setBindGroup(0, bg, dynOff1, 0, 1); }
    else if (n === 2) { dynOff2[0] = o0; dynOff2[1] = o1; p.setBindGroup(0, bg, dynOff2, 0, 2); }
    else { dynOff3[0] = o0; dynOff3[1] = o1; dynOff3[2] = o2; p.setBindGroup(0, bg, dynOff3, 0, 3); }
    ps.b0 = bg; ps.o0 = o0; ps.o1 = o1; ps.o2 = o2;
  };
  const setB1 = (p, bg) => { if (ps.b1 !== bg) { p.setBindGroup(1, bg); ps.b1 = bg; } };
  const setB1D = (p, bg, o) => { dynOff1[0] = o; p.setBindGroup(1, bg, dynOff1, 0, 1); ps.b1 = null; };
  const setB2 = (p, bg, o = -1) => { if (ps.b2 === bg && ps.b2o === o) return; o < 0 ? p.setBindGroup(2, bg) : (dynOff1[0] = o, p.setBindGroup(2, bg, dynOff1, 0, 1)); ps.b2 = bg; ps.b2o = o; };
  const setB3D = (p, bg, o) => { if (ps.b3 !== bg || ps.b3o !== o) { dynOff1[0] = o; p.setBindGroup(3, bg, dynOff1, 0, 1); ps.b3 = bg; ps.b3o = o; } };
  const clearAllBgCaches = () => {
    pbrBgCache.clear(); pbrSimpleBgCache.clear(); pfxTexBgCache.clear();
    c3dTexBgCache.clear(); c3dShBgCache.clear(); c2dBgCache.clear(); bg2Cache.clear();
    pbrBgTrieSize = 0; c3dTexTrieSize = 0; c2dBgTrieSize = 0;
  };
  let pbrBgTrieSize = 0, c3dTexTrieSize = 0, c2dBgTrieSize = 0;
  const trieKeyBuf = new Int32Array(16);
  const trieLookup = (root, keys, len) => {
    let node = root;
    for (let i = 0; i < len; i++) {
      node = node.get(keys[i]);
      if (node === undefined) return undefined;
    }
    return node;
  };
  const trieStore = (root, keys, len, val, maxEntries, getSize, setSize) => {
    if (getSize() >= maxEntries) {
      root.clear();
      setSize(0);
    }
    let node = root;
    const last = len - 1;
    for (let i = 0; i < last; i++) {
      const k = keys[i];
      let next = node.get(k);
      if (next === undefined) {
        next = new Map();
        node.set(k, next);
      }
      node = next;
    }
    node.set(keys[last], val);
    setSize(getSize() + 1);
  };
  const getC3dTexBg = (cU, base4, selfTex, baseEnt, baseSf, baseAn, isSh) => {
    trieKeyBuf[0] = isSh ? -1 : ((baseEnt.viewId << 5) | ((baseSf & 3) << 3) | (baseAn & 7));
    for (let ai = 0; ai < 8; ai++) {
      const rv = cU[base4 + 2 + ai], raw = rv & 0xFFFFFF;
      const sf = raw !== 0 ? ((rv >>> 24) & 3) : 1;
      const safe = (selfTex !== 0 && raw === selfTex) ? 0 : raw;
      const ae = safe !== 0 ? (texMap.get(safe) || whiteEnt) : whiteEnt;
      const an = safe !== 0 ? (texAnisoMap.get(safe) || 0) : 0;
      c3dAuxEnts[ai] = ae; c3dAuxSf[ai] = sf; c3dAuxAn[ai] = an;
      trieKeyBuf[1 + ai] = (ae.viewId << 5) | ((sf & 3) << 3) | (an & 7);
    }
    let bg = trieLookup(c3dTexBgCache, trieKeyBuf, 9);
    if (!bg) {
      const es = [getGpuSampler(baseSf, baseAn), baseEnt.view];
      for (let ai = 0; ai < 8; ai++) es.push(c3dAuxEnts[ai].view, getGpuSampler(c3dAuxSf[ai], c3dAuxAn[ai]));
      bg = mkBg(bglC3dTex, es);
      trieStore(c3dTexBgCache, trieKeyBuf, 9, bg, 512, () => c3dTexTrieSize, (v) => { c3dTexTrieSize = v; });
    }
    return bg;
  };
  const checkShaderInfo = (mod, label, onError) => {
    mod.getCompilationInfo?.().then((info) => {
      if (disposed || !info?.messages) return;
      let sawError = false;
      for (const m of info.messages) {
        if (m.type === "error") {
          sawError = true;
          const err = new Error(`${label} WGSL error (${m.lineNum}:${m.linePos}): ${m.message}`);
          if (typeof opts?.onUncapturedError === "function") reportErr({ error: err });
          else console.error(err);
        }
      }
      if (sawError && typeof onError === "function") onError();
    }).catch(() => {});
  };
  const syncSeen = new Set(), seenTexSlots = new Set(), texMap = new Map(), texAnisoMap = new Map();
  const seenRtSlots = new Set(), rtMap = new Map(), depthMap = new Map(), rtBySlot = new Map();
  const orderedRts = [], rtVisited = new Set(), rtVisiting = new Set(), copiedDepthRts = new Set();
  const envF32 = new Float32Array(envStaging.buffer, envStaging.byteOffset, 36);
  const ext3dF32 = new Float32Array(ext3dStaging.buffer, ext3dStaging.byteOffset, M15_EXT3D_BYTES >>> 2);
  let c3dDrawsU32 = new Uint32Array(0);
  let c2dDrawsU32 = new Uint32Array(0), c2dDrawsI32 = new Int32Array(0), c2dDrawsF32 = new Float32Array(0);
  let getViews = null;

  const setExt3D = (bytes) => {
    ext3dStaging.fill(0);
    ext3dPalCount = 0;
    ext3dDrawIdx = null;
    if (bytes && bytes.byteLength >= M15_EXT3D_BYTES) {
      const src = (bytes instanceof Uint8Array)
        ? (bytes.byteLength === M15_EXT3D_BYTES ? bytes : bytes.subarray(0, M15_EXT3D_BYTES))
        : new Uint8Array(bytes.buffer, bytes.byteOffset, M15_EXT3D_BYTES);
      ext3dStaging.set(src, 0);
      hasExt3dPending = true;
    } else {
      hasExt3dPending = false;
    }
  };
  const setExt3DPalette = (bytes, count, idxU32) => {
    const n = count | 0;
    const need = n * M15_EXT3D_BYTES;
    if (!bytes || n <= 0 || bytes.byteLength < need) { setExt3D(null); return; }
    if (ext3dPalStaging.byteLength < need) {
      ext3dPalStaging = new Uint8Array(need);
      ext3dPalF32 = new Float32Array(ext3dPalStaging.buffer);
    }
    const src = (bytes instanceof Uint8Array)
      ? (bytes.byteLength === need ? bytes : bytes.subarray(0, need))
      : new Uint8Array(bytes.buffer, bytes.byteOffset, need);
    ext3dPalStaging.set(src, 0);
    ext3dStaging.set(ext3dPalStaging.subarray(0, M15_EXT3D_BYTES), 0);
    ext3dPalCount = n;
    ext3dDrawIdx = idxU32 || null;
    hasExt3dPending = true;
  };

  const { getC3dShadowPipes, getC3dPipes, getC3dDynPipe, getC2dPipe } = wgsl.createM15CustomShaderPipes(device, layouts, { c3dShaderCache, c2dShaderCache });
  const shKey = wgsl.shaderCacheKey;

  const evictC3d = (skey) => {
    const entry = c3dShaderCache.get(skey);
    c3dShaderCache.delete(skey);
    if (entry?.dynByFmt) entry.dynByFmt.clear();
  };
  const syncShaders3D = (descs, srcBytes, drawsBytes) => {
    if (lost || disposed) return;
    syncSeen.clear(); const alive = syncSeen;
    const src = srcBytes ? (srcBytes instanceof Uint8Array ? srcBytes : new Uint8Array(srcBytes)) : EMPTY_U8;
    if (Array.isArray(descs)) {
      for (const d of descs) {
        if (!d || !d.gen) continue;
        const skey = shKey(d.slot, d.gen);
        alive.add(skey);
        if (!c3dShaderCache.has(skey)) {
          if (d.wgslLen > 0 && d.wgslOff + d.wgslLen <= src.byteLength) {
            const code = c3dDecoder.decode(src.subarray(d.wgslOff, d.wgslOff + d.wgslLen));
            const mod = device.createShaderModule({ code });
            const entry = {
              mod, pipes: new Map(), dynKeys: [],
              usesTangent: (d.flags & 2) !== 0,
              hasSkin: (d.flags & 4) !== 0,
            };
            c3dShaderCache.set(skey, entry);
            checkShaderInfo(mod, `shader3d[${d.slot}:${d.gen}]`, () => {
              if (c3dShaderCache.get(skey) === entry) evictC3d(skey);
            });
          }
        }
      }
    }
    for (const skey of c3dShaderCache.keys()) {
      if (!alive.has(skey)) evictC3d(skey);
    }
    const nextC3d = drawsBytes ? (drawsBytes instanceof Uint8Array ? drawsBytes : new Uint8Array(drawsBytes)) : EMPTY_U8;
    if (nextC3d.buffer !== c3dDrawsStaging.buffer || nextC3d.byteOffset !== c3dDrawsStaging.byteOffset || nextC3d.byteLength !== c3dDrawsStaging.byteLength || c3dDrawsU32.buffer !== nextC3d.buffer) {
      c3dDrawsStaging = nextC3d;
      c3dDrawsU32 = (c3dDrawsStaging.byteOffset & 3) === 0 ? new Uint32Array(c3dDrawsStaging.buffer, c3dDrawsStaging.byteOffset, c3dDrawsStaging.byteLength >>> 2) : new Uint32Array(c3dDrawsStaging.slice().buffer);
    }
  };

  const syncShaders2D = (descs, srcBytes, drawsBytes) => {
    if (lost || disposed) return;
    syncSeen.clear(); const alive = syncSeen;
    const src = srcBytes ? (srcBytes instanceof Uint8Array ? srcBytes : new Uint8Array(srcBytes)) : EMPTY_U8;
    if (Array.isArray(descs)) {
      for (const d of descs) {
        if (!d || !d.gen) continue;
        const skey = shKey(d.slot, d.gen);
        alive.add(skey);
        if (!c2dShaderCache.has(skey)) {
          if (d.wgslLen > 0 && d.wgslOff + d.wgslLen <= src.byteLength) {
            const code = c3dDecoder.decode(src.subarray(d.wgslOff, d.wgslOff + d.wgslLen));
            const mod = device.createShaderModule({ code });
            const entry = { mod, isQuad: (d.flags & 8) !== 0, usesScreen: (d.flags & 16) !== 0, usesAux: (d.flags & 32) !== 0, pipes: new Map() };
            c2dShaderCache.set(skey, entry);
            checkShaderInfo(mod, `shader2d[${d.slot}:${d.gen}]`, () => {
              if (c2dShaderCache.get(skey) === entry) c2dShaderCache.delete(skey);
            });
          }
        }
      }
    }
    for (const skey of c2dShaderCache.keys()) {
      if (!alive.has(skey)) c2dShaderCache.delete(skey);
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
    if (lost || disposed) return;
    if (v3TangsF32 && v3TangsF32.length >= 4) {
      const vc = Math.floor(v3TangsF32.length / 4);
      const bytes = vc * 16;
      tb3 = ensureGpuBuf(tb3, bytes, GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST).buf;
      device.queue.writeBuffer(tb3, 0, v3TangsF32.buffer, v3TangsF32.byteOffset, bytes);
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
        if (!entry.tbuf || bytes > entry.tCap) {
          if (entry.tbuf) { entry.tbuf.destroy(); entry.tbuf = null; entry.tCap = 0; entry.tVertCount = 0; entry.tGen = 0; }
          entry.tbuf = device.createBuffer({ size: Math.max(16, bytes), usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST });
          entry.tCap = Math.max(16, bytes);
        }
        device.queue.writeBuffer(entry.tbuf, 0, meshTangsF32.buffer, meshTangsF32.byteOffset + (md.fOff >>> 0) * 4, bytes);
        entry.tVertCount = vc;
        entry.tGen = cleanGen;
      }
      for (const [slot, entry] of meshCache.entries()) {
        if (!seen.has(slot) && entry.tbuf) {
          entry.tbuf.destroy();
          entry.tbuf = null;
          entry.tCap = 0;
          entry.tVertCount = 0;
          entry.tGen = 0;
        }
      }
    }
  };

  const syncSkins3D = (meshDescs, jointsU8, weightsF32, palettesF32, bindings) => {
    if (lost || disposed) return;
    skinSd3Map.clear();
    skinD3xMap.clear();
    skinPalCount = 0;
    if (palettesF32 && palettesF32.length >= 1024) {
      const pc = Math.floor(palettesF32.length / 1024);
      const bytes = pc * M15_BONES_BYTES;
      const gb = ensureGpuBuf(ubBones, bytes, GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST);
      ubBones = gb.buf;
      if (gb.grown) {
        bonesBg = device.createBindGroup({ layout: bglBones, entries: [{ binding: 0, resource: { buffer: ubBones, offset: 0, size: M15_BONES_BYTES } }] });
      }
      device.queue.writeBuffer(ubBones, 0, palettesF32.buffer, palettesF32.byteOffset, bytes);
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
        const vc = md.vCount >>> 0, vOff = md.vOff >>> 0;
        if (vc === 0 || !jointsU8 || !weightsF32 || !inRange(vOff * 4, vc * 4, jointsU8.length) || !inRange(vOff * 4, vc * 4, weightsF32.length)) continue;
        seen.add(md.slot);
        if (entry.sbuf && entry.sGen === rawGen && entry.sVertCount === vc) continue;
        const packed = packSkinVertBytes(jointsU8, vOff, weightsF32, vc);
        if (!entry.sbuf || packed.byteLength > entry.sCap) {
          if (entry.sbuf) { entry.sbuf.destroy(); entry.sbuf = null; entry.sCap = 0; entry.sVertCount = 0; entry.sGen = 0; }
          entry.sbuf = device.createBuffer({ size: Math.max(20, packed.byteLength), usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST });
          entry.sCap = Math.max(20, packed.byteLength);
        }
        device.queue.writeBuffer(entry.sbuf, 0, packed);
        entry.sVertCount = vc;
        entry.sGen = rawGen;
      }
      for (const [slot, entry] of meshCache.entries()) {
        if (!seen.has(slot) && entry.sbuf) {
          entry.sbuf.destroy();
          entry.sbuf = null;
          entry.sCap = 0;
          entry.sVertCount = 0;
          entry.sGen = 0;
        }
      }
    }
  };

  // Sync retained GPU meshes.
  const syncMeshes = (descs, vertsBytes, indicesBytes) => {
    if (lost || disposed) return;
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
            entry.vbuf.destroy();
            entry.ibuf.destroy();
            if (entry.tbuf) entry.tbuf.destroy();
            if (entry.sbuf) entry.sbuf.destroy();
            meshCache.delete(m.meshSlot);
          }
          continue;
        }
        if (entry && entry.gen === m.gen && vBytes <= entry.vCap && iBytes <= entry.iCap) {
          device.queue.writeBuffer(entry.vbuf, 0, vertsBytes, vOff, vBytes);
          device.queue.writeBuffer(entry.ibuf, 0, indicesBytes, iOff, iBytes);
          const nextVc = m.vertCount >>> 0;
          if (entry.tbuf && entry.tVertCount !== nextVc) { entry.tbuf.destroy(); entry.tbuf = null; entry.tCap = 0; entry.tVertCount = 0; entry.tGen = 0; }
          if (entry.sbuf && entry.sVertCount !== nextVc) { entry.sbuf.destroy(); entry.sbuf = null; entry.sCap = 0; entry.sVertCount = 0; entry.sGen = 0; }
          entry.vertCount = nextVc;
          entry.indexCount = m.idxCount >>> 0;
          continue;
        }
        let vbuf = null;
        let ibuf = null;
        try {
          vbuf = device.createBuffer({ size: Math.max(4, vBytes), usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST });
          ibuf = device.createBuffer({ size: Math.max(4, iBytes), usage: GPUBufferUsage.INDEX | GPUBufferUsage.COPY_DST });
          device.queue.writeBuffer(vbuf, 0, vertsBytes, vOff, vBytes);
          device.queue.writeBuffer(ibuf, 0, indicesBytes, iOff, iBytes);
        } catch (err) {
          if (vbuf) vbuf.destroy();
          if (ibuf) ibuf.destroy();
          throw err;
        }
        const nextVc = m.vertCount >>> 0;
        const keepT = Boolean(entry && entry.gen === m.gen && entry.tbuf && entry.tVertCount === nextVc);
        const keepS = Boolean(entry && entry.gen === m.gen && entry.sbuf && entry.sVertCount === nextVc);
        if (entry) {
          entry.vbuf.destroy();
          entry.ibuf.destroy();
          if (entry.tbuf && !keepT) entry.tbuf.destroy();
          if (entry.sbuf && !keepS) entry.sbuf.destroy();
        }
        meshCache.set(m.meshSlot, {
          vbuf, ibuf,
          tbuf: keepT ? entry.tbuf : null, tCap: keepT ? entry.tCap : 0, tVertCount: keepT ? entry.tVertCount : 0, tGen: keepT ? entry.tGen : 0,
          sbuf: keepS ? entry.sbuf : null, sCap: keepS ? entry.sCap : 0, sVertCount: keepS ? entry.sVertCount : 0, sGen: keepS ? entry.sGen : 0,
          vCap: vBytes, iCap: iBytes, vertCount: nextVc, indexCount: m.idxCount >>> 0, gen: m.gen >>> 0,
        });
      }
    }
    for (const [slot, entry] of meshCache.entries()) {
      if (!alive.has(slot)) {
        entry.vbuf.destroy();
        entry.ibuf.destroy();
        if (entry.tbuf) entry.tbuf.destroy();
        if (entry.sbuf) entry.sbuf.destroy();
        meshCache.delete(slot);
      }
    }
  };

  const ensureShadow = (sz, csmEnabled) => {
    const clamped = sz > 0 ? Math.max(32, Math.min(2048, sz)) : 0;
    const isCsm = Boolean(csmEnabled);
    if (clamped <= 0) {
      if (curShadowViewId !== 0 || !envBg || !envBgNoTex) { rebuildEnvBgs(dummyShadowView); c3dShBgCache.clear(); c2dBgCache.clear(); curShadowViewId = 0; }
      return dummyShadowView;
    }
    if (!shadowTex || shadowSize !== clamped || shadowIsCsm !== isCsm) {
      if (shadowTex) shadowTex.destroy();
      const texW = isCsm ? clamped * 2 : clamped;
      shadowTex = device.createTexture({ size: [texW, clamped], format: "depth32float", usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING });
      shadowView = shadowTex.createView();
      curShadowViewId = shadowViewSeq++;
      shadowSize = clamped;
      shadowIsCsm = isCsm;
      shadowNeedsClear = true;
      rebuildEnvBgs(shadowView);
      c3dShBgCache.clear();
      c2dBgCache.clear();
    }
    return shadowView;
  };

  const cmpRtPassOrder = (a, b) => (a.passOrder || 0x7FFFFFFF) - (b.passOrder || 0x7FFFFFFF);
  let ub2PrevLen = 0;
  let ub2Prev = new Float32Array(0);
  let pfxVPrevLen = 0;
  let pfxVPrev = new Float32Array(0);
  const snapSkinSd3Map = new Map();
  const snapSkinD3xMap = new Map();
  let snapTb3VertCount = 0;
  let snapExt3dPalCount = 0;
  let snapExt3dDrawIdx = null;
  let snapHasExt3d = false;
  const renderPreparedGpu = (e, s, opts) => {
    const isReplay = Boolean(opts && opts.replay);
    if (isReplay) {
      tb3VertCount = snapTb3VertCount;
      if (skinSd3Map.size > 0 || snapSkinSd3Map.size > 0) {
        skinSd3Map.clear();
        for (const [k, v] of snapSkinSd3Map) skinSd3Map.set(k, v);
      }
      if (skinD3xMap.size > 0 || snapSkinD3xMap.size > 0) {
        skinD3xMap.clear();
        for (const [k, v] of snapSkinD3xMap) skinD3xMap.set(k, v);
      }
      ext3dPalCount = snapExt3dPalCount;
      ext3dDrawIdx = snapExt3dDrawIdx;
      hasExt3dPending = snapHasExt3d;
    } else {
      snapTb3VertCount = tb3VertCount;
      if (skinSd3Map.size > 0 || snapSkinSd3Map.size > 0) {
        snapSkinSd3Map.clear();
        for (const [k, v] of skinSd3Map) snapSkinSd3Map.set(k, v);
      }
      if (skinD3xMap.size > 0 || snapSkinD3xMap.size > 0) {
        snapSkinD3xMap.clear();
        for (const [k, v] of skinD3xMap) snapSkinD3xMap.set(k, v);
      }
      snapExt3dPalCount = ext3dPalCount;
      snapExt3dDrawIdx = ext3dDrawIdx;
      snapHasExt3d = hasExt3dPending;
    }
      if (lost || disposed) return null;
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

      let invalidateStaticTex = false;
      let invalidateRt = false;
      seenTexSlots.clear(); texMap.clear(); texAnisoMap.clear();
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
            texMap.set(slot, cached.ent);
            texAnisoMap.set(slot, aniso);
          }
          continue;
        }
        if (!validTexDims(tw, th, off, d.texBytes)) continue;
        seenTexSlots.add(slot);
        const wantMips = (hasMips || aniso > 0) && (tw > 1 || th > 1);
        const mipCount = wantMips ? (Math.floor(Math.log2(Math.max(tw, th))) + 1) : 1;
        const byteLen = tw * th * 4;
        const [h1, h2] = hashRgbaWords(mv.u8, s.tp.p + off, byteLen);
        let cached = texCache.get(slot);
        if (!cached || cached.isCompressed || cached.w !== tw || cached.h !== th || Boolean(cached.srgb) !== srgb || (cached.mipCount || 1) !== mipCount) {
          if (cached) cached.tex.destroy();
          const t = device.createTexture({ size: [tw, th], mipLevelCount: mipCount, format: srgb ? "rgba8unorm-srgb" : "rgba8unorm", usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST });
          const tv = t.createView();
          cached = { tex: t, view: tv, w: tw, h: th, srgb, aniso, mipCount, ent: makeTexEntries(tv), h1: 0, h2: 0, byteLen: -1 };
          texCache.set(slot, cached);
          invalidateStaticTex = true;
        } else {
          cached.aniso = aniso;
        }
        if (cached.byteLen !== byteLen || cached.h1 !== h1 || cached.h2 !== h2) {
          const mip0 = mv.u8.subarray(s.tp.p + off, s.tp.p + off + byteLen);
          device.queue.writeTexture({ texture: cached.tex, mipLevel: 0 }, mip0, { bytesPerRow: tw * 4 }, [tw, th]);
          if (mipCount > 1) {
            let prev = { data: mip0, w: tw, h: th };
            for (let lv = 1; lv < mipCount; lv++) {
              prev = buildMipLevelRgba(prev.data, prev.w, prev.h, srgb);
              device.queue.writeTexture({ texture: cached.tex, mipLevel: lv }, prev.data, { bytesPerRow: prev.w * 4 }, [prev.w, prev.h]);
            }
          }
          cached.h1 = h1;
          cached.h2 = h2;
          cached.byteLen = byteLen;
        }
        texMap.set(slot, cached.ent);
        texAnisoMap.set(slot, aniso);
      }
      for (const [slot, cached] of texCache.entries()) {
        if (cached.isCompressed) {
          texMap.set(slot, cached.ent);
          texAnisoMap.set(slot, cached.aniso || 0);
        } else if (!seenTexSlots.has(slot)) {
          cached.tex.destroy();
          texCache.delete(slot);
          invalidateStaticTex = true;
        }
      }

      const maxRtd = Math.max(M15_MAX_RTD, (lim && lim.maxRtd) || M15_MAX_RTD);
      const maxPhysRtd = Math.min(127, maxRtd);
      seenRtSlots.clear(); rtMap.clear(); depthMap.clear();
      const dropRtAux = (k) => {
        const sc = stencilCache.get(k); if (sc) { sc.tex.destroy(); stencilCache.delete(k); }
        const sg = screenGrabCache.get(k); if (sg) { sg.tex.destroy(); screenGrabCache.delete(k); }
      };
      let maxPhysSlot = 0;
      for (const rt of rtds) {
        if (rt.passSlot < 1 || rt.passSlot > 127 || rt.physSlot < 1 || rt.physSlot > maxPhysRtd || rt.width < 1 || rt.height < 1 || rt.width > 4096 || rt.height > 4096) continue;
        if (rt.physSlot > maxPhysSlot) maxPhysSlot = rt.physSlot;
        let cached = rtCache.get(rt.physSlot);
        if (!seenRtSlots.has(rt.physSlot)) {
          seenRtSlots.add(rt.physSlot);
          if (!cached || cached.w !== rt.width || cached.h !== rt.height || cached.texSlot !== rt.texSlot || cached.depthTexSlot !== rt.depthTexSlot || cached.hdr !== rt.hdr) {
            if (cached) { cached.colorTex.destroy(); cached.depthTex.destroy(); dropRtAux(rt.physSlot); }
            const colorFmt = rt.hdr ? "rgba16float" : "rgba8unorm";
            const colorTex = device.createTexture({ size: [rt.width, rt.height], format: colorFmt, usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_SRC | GPUTextureUsage.COPY_DST });
            const dTex = device.createTexture({ size: [rt.width, rt.height], format: "depth32float", usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_SRC | GPUTextureUsage.COPY_DST });
            const cv = colorTex.createView();
            const dv = dTex.createView();
            cached = { colorTex, depthTex: dTex, colorView: cv, depthView: dv, depthViewId: nextViewId++, w: rt.width, h: rt.height, texSlot: rt.texSlot, depthTexSlot: rt.depthTexSlot, hdr: rt.hdr, ent: makeTexEntries(cv) };
            rtCache.set(rt.physSlot, cached);
            c3dShBgCache.clear();
            invalidateRt = true;
          }
        } else if (!cached || cached.w !== rt.width || cached.h !== rt.height || cached.hdr !== rt.hdr) {
          continue;
        }
        rtMap.set(rt.passSlot, { desc: rt, colorView: cached.colorView, depthView: cached.depthView, depthViewId: cached.depthViewId, ent: cached.ent });
      }
      const needVp = ((1 + maxPhysSlot) * M15_VP_STRIDE) / 4;
      if (needVp > vpStaging.length) vpStaging = new Float32Array(needVp);
      vpStaging[0] = curW; vpStaging[1] = curH;
      for (const physSlot of seenRtSlots) {
        const c = rtCache.get(physSlot);
        const b = (physSlot * M15_VP_STRIDE) / 4;
        vpStaging[b] = c.w; vpStaging[b + 1] = c.h;
      }
      for (const [rtSlot, cached] of rtCache.entries()) {
        if (!seenRtSlots.has(rtSlot)) {
          cached.colorTex.destroy();
          cached.depthTex.destroy();
          rtCache.delete(rtSlot);
          dropRtAux(rtSlot);
          invalidateRt = true;
        }
      }
      if (invalidateStaticTex) {
        clearAllBgCaches();
      } else if (invalidateRt) {
        pfxTexBgCache.clear();
        c3dShBgCache.clear();
        c2dBgCache.clear();
      }

      if (d.v3Count > 0) {
        vb3 = ensureGpuBuf(vb3, d.v3Count * 36, GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST).buf;
        device.queue.writeBuffer(vb3, 0, mv.u8, s.v3.p, d.v3Count * 36);
      }
      if (d.i3Count > 0) {
        ib3 = ensureGpuBuf(ib3, d.i3Count * 4, GPUBufferUsage.INDEX | GPUBufferUsage.COPY_DST).buf;
        device.queue.writeBuffer(ib3, 0, mv.u8, s.i3.p, d.i3Count * 4);
      }
      if (ex.instCount > 0) {
        instBuf = ensureGpuBuf(instBuf, ex.instCount * 80, GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST).buf;
        device.queue.writeBuffer(instBuf, 0, mv.u8, s.inst.p, ex.instCount * 80);
      }
      if (d.u3Count * M15_U3_STRIDE > u3Staging.length) {
        u3Staging = new Uint8Array(d.u3Count * M15_U3_STRIDE);
        u3F32 = new Float32Array(u3Staging.buffer);
      }
      if (d.u3Count > u3PbrFlags.length) u3PbrFlags = new Uint8Array(Math.max(d.u3Count, u3PbrFlags.length * 2));
      for (let ui = 0; ui < d.u3Count; ui++) {
        const dstOff = ui * M15_U3_STRIDE;
        u3Staging.set(mv.u8.subarray(s.u3.p + ui * UNIFORMS_3D_BYTES, s.u3.p + (ui + 1) * UNIFORMS_3D_BYTES), dstOff);
        u3PbrFlags[ui] = Math.round(u3F32[(dstOff >>> 2) + 19]) !== 0 ? 1 : 0;
      }
      if (d.u3Count > 0) {
        const g = ensureGpuBuf(ub3, d.u3Count * M15_U3_STRIDE, GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST);
        ub3 = g.buf;
        if (g.grown) u3Bg = device.createBindGroup({ layout: bglU3, entries: [{ binding: 0, resource: { buffer: ub3, offset: 0, size: UNIFORMS_3D_BYTES } }] });
        device.queue.writeBuffer(ub3, 0, u3Staging, 0, d.u3Count * M15_U3_STRIDE);
      }
      if (d.v2Count > 0) {
        vb2 = ensureGpuBuf(vb2, d.v2Count * 20, GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST).buf;
        device.queue.writeBuffer(vb2, 0, mv.u8, s.v2.p, d.v2Count * 20);
      }
      if (d.i2Count > 0) {
        ib2 = ensureGpuBuf(ib2, d.i2Count * 4, GPUBufferUsage.INDEX | GPUBufferUsage.COPY_DST).buf;
        device.queue.writeBuffer(ib2, 0, mv.u8, s.i2.p, d.i2Count * 4);
      }
      const g2 = ensureGpuBuf(ub2, needVp * 4, GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST);
      ub2 = g2.buf;
      if (g2.grown) bg2Cache.clear();
      let ub2Dirty = g2.grown || needVp !== ub2PrevLen;
      if (!ub2Dirty) {
        for (let i = 0; i < needVp; i++) {
          if (vpStaging[i] !== ub2Prev[i]) { ub2Dirty = true; break; }
        }
      }
      if (ub2Dirty) {
        device.queue.writeBuffer(ub2, 0, vpStaging, 0, needVp);
        if (needVp > ub2Prev.length) ub2Prev = new Float32Array(needVp);
        ub2Prev.set(vpStaging.subarray(0, needVp));
        ub2PrevLen = needVp;
      }
      envStaging.set(mv.u8.subarray(s.env.p, s.env.p + M15_ENV_BYTES), 0);
      device.queue.writeBuffer(ubEnvNoTex, 0, envStaging);
      {
        const ef32 = envF32;
        const origZenW = ef32[23];
        if (origZenW > 0.5) ef32[23] = 2.0;
        device.queue.writeBuffer(ubEnv, 0, envStaging);
        ef32[23] = origZenW > 0.5 ? 2.0 : -1.0;
        device.queue.writeBuffer(ubEnvC3d, 0, envStaging);
        ef32[23] = origZenW;
      }
      if (!ex.hasExt3d && !hasExt3dPending) {
        ext3dStaging.fill(0);
        const ef = ext3dF32;
        ef[2] = 0.2;
        ef[18] = 1.0;
        ef[41] = 1.0;
      }
      physToExtSlice.fill(-1);
      let activeExtSlices = 0;
      for (let i = 0; i < d3x.length; i++) {
        const rt = d3x[i].targetRt & 0xFF;
        if (rt === 0) {
          if (physToExtSlice[0] < 0) physToExtSlice[0] = activeExtSlices++;
        } else {
          const ent = rtMap.get(rt);
          const phys = ent ? ent.desc.physSlot : 0;
          if (phys > 0 && phys < 128 && physToExtSlice[phys] < 0) {
            physToExtSlice[phys] = activeExtSlices++;
          }
        }
      }
      if (activeExtSlices === 0) { physToExtSlice[0] = 0; activeExtSlices = 1; }
      const extCount = ext3dPalCount > 0 ? ext3dPalCount : 1;
      const sliceBytes = extCount * M15_EXT3D_STRIDE;
      const needExtBytes = activeExtSlices * sliceBytes;
      const ge = ensureGpuBuf(ubExt3d, needExtBytes, GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST);
      ubExt3d = ge.buf;
      if (needExtBytes > ext3dPerRtStaging.byteLength) {
        ext3dPerRtStaging = new Uint8Array(needExtBytes);
        ext3dPerRtF32 = new Float32Array(ext3dPerRtStaging.buffer);
      }
      if (extCount > extActiveFlags.length) extActiveFlags = new Uint8Array(Math.max(extCount, extActiveFlags.length * 2));
      const useExtPal = ext3dPalCount > 0;
      const extF32Src = useExtPal ? ext3dPalF32 : ext3dF32;
      for (let ei = 0; ei < extCount; ei++) {
        const eb = useExtPal ? (ei * (M15_EXT3D_BYTES >>> 2)) : 0;
        extActiveFlags[ei] = (
          extF32Src[eb] > 0.5 || extF32Src[eb + 1] > 0.0 || extF32Src[eb + 3] > 0.0 ||
          (extF32Src[eb + 236] + extF32Src[eb + 237] + extF32Src[eb + 238]) > 0.0 ||
          extF32Src[eb + 11] > 0.5 || extF32Src[eb + 40] > 0.5 ||
          extF32Src[eb + 36] > 0.5 || extF32Src[eb + 38] > 0.0
        ) ? 1 : 0;
      }
      const extWords = M15_EXT3D_BYTES >>> 2;
      const extStrideW = M15_EXT3D_STRIDE >>> 2;
      const fillExtSlice = (sliceIdx, vpW, vpH) => {
        for (let ei = 0; ei < extCount; ei++) {
          const srcF = useExtPal ? ext3dPalF32 : ext3dF32;
          const srcOff = useExtPal ? ei * extWords : 0;
          const fOff = (sliceIdx * extCount + ei) * extStrideW;
          for (let w = 0; w < extWords; w++) ext3dPerRtF32[fOff + w] = srcF[srcOff + w];
          ext3dPerRtF32[fOff + 42] = vpW;
          ext3dPerRtF32[fOff + 43] = vpH;
        }
      };
      if (physToExtSlice[0] >= 0) fillExtSlice(physToExtSlice[0], curW, curH);
      for (const physSlot of seenRtSlots) {
        const sliceIdx = physToExtSlice[physSlot];
        if (sliceIdx >= 0) {
          const c = rtCache.get(physSlot);
          fillExtSlice(sliceIdx, c.w, c.h);
        }
      }
      device.queue.writeBuffer(ubExt3d, 0, ext3dPerRtStaging, 0, needExtBytes);
      hasExt3dPending = false;
      ext3dPalCount = 0;
      const frameExtIdx = ext3dDrawIdx;
      ext3dDrawIdx = null;
      if (ge.grown) { rebuildC3dUBgs(); rebuildEnvBgs(shadowView || dummyShadowView); }
      if (ex.csmEnabled) {
        envC1Staging.set(envStaging, 0);
        let csmOff = -1;
        for (let ei = 0; ei < extCount; ei++) {
          const base = ei * M15_EXT3D_STRIDE;
          if (ext3dPerRtF32[(base >>> 2) + 36] > 0.5) { csmOff = base; break; }
        }
        const envC1F32 = new Float32Array(envC1Staging.buffer, envC1Staging.byteOffset, 16);
        if (csmOff >= 0) {
          const srcW = (csmOff + 80) >>> 2;
          for (let w = 0; w < 16; w++) envC1F32[w] = ext3dPerRtF32[srcW + w];
        } else {
          for (let w = 0; w < 16; w++) envC1F32[w] = ext3dF32[20 + w];
        }
        device.queue.writeBuffer(ubEnvC1, 0, envC1Staging);
      }
      const c3dCount = Math.floor(c3dDrawsStaging.byteLength / M15_C3D_DRAW_BYTES);
      if (c3dCount > 0) {
        if (c3dCount * M15_C3D_SCENE_STRIDE > c3dSceneStaging.length) c3dSceneStaging = new Uint8Array(c3dCount * M15_C3D_SCENE_STRIDE);
        if (c3dCount * M15_C3D_PARAMS_BYTES > c3dParamsStaging.length) c3dParamsStaging = new Uint8Array(c3dCount * M15_C3D_PARAMS_BYTES);
        const sceneDstU32 = new Uint32Array(c3dSceneStaging.buffer, c3dSceneStaging.byteOffset, (c3dCount * M15_C3D_SCENE_STRIDE) >>> 2);
        const paramsDstU32 = new Uint32Array(c3dParamsStaging.buffer, c3dParamsStaging.byteOffset, (c3dCount * M15_C3D_PARAMS_BYTES) >>> 2);
        const c3dDrawW = M15_C3D_DRAW_BYTES >>> 2;
        const c3dHdrW = M15_C3D_HEADER_BYTES >>> 2;
        const c3dSceneW = M15_C3D_SCENE_BYTES >>> 2;
        const c3dSceneStrideW = M15_C3D_SCENE_STRIDE >>> 2;
        const c3dParamsW = M15_C3D_PARAMS_BYTES >>> 2;
        for (let ci = 0; ci < c3dCount; ci++) {
          const baseW = ci * c3dDrawW;
          const sSrc = baseW + c3dHdrW;
          const sDst = ci * c3dSceneStrideW;
          for (let w = 0; w < c3dSceneW; w++) sceneDstU32[sDst + w] = c3dDrawsU32[sSrc + w];
          const pSrc = sSrc + c3dSceneW;
          const pDst = ci * c3dParamsW;
          for (let w = 0; w < c3dParamsW; w++) paramsDstU32[pDst + w] = c3dDrawsU32[pSrc + w];
        }
        const gs = ensureGpuBuf(ubC3dScene, c3dCount * M15_C3D_SCENE_STRIDE, GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST);
        const gp = ensureGpuBuf(ubC3dParams, c3dCount * M15_C3D_PARAMS_BYTES, GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST);
        ubC3dScene = gs.buf; ubC3dParams = gp.buf;
        if (gs.grown || gp.grown) rebuildC3dUBgs();
        device.queue.writeBuffer(ubC3dScene, 0, c3dSceneStaging, 0, c3dCount * M15_C3D_SCENE_STRIDE);
        device.queue.writeBuffer(ubC3dParams, 0, c3dParamsStaging, 0, c3dCount * M15_C3D_PARAMS_BYTES);
      }
      if ((ex.hasSkybox & 1) !== 0) {
        device.queue.writeBuffer(ubSky, 0, mv.u8, s.sky.p, M15_SKY_BYTES);
      }

      if (pfxs.length * 24 > pfxVStaging.length) pfxVStaging = new Float32Array(pfxs.length * 24);
      if ((pfxs.length * M15_PFX_STRIDE) / 4 > pfxUStaging.length) pfxUStaging = new Float32Array((pfxs.length * M15_PFX_STRIDE) / 4);
      for (let pi = 0; pi < pfxs.length; pi++) {
        const pf = pfxs[pi];
        const x0 = pf.dstX, y0 = pf.dstY, x1 = pf.dstX + pf.dstW, y1 = pf.dstY + pf.dstH;
        writeQuad6(pfxVStaging, pi * 24, x0, y0, x1, y1, 0, 1);
        const vpW = pf.targetRt === 0 ? curW : (rtMap.get(pf.targetRt)?.desc.width || curW);
        const vpH = pf.targetRt === 0 ? curH : (rtMap.get(pf.targetRt)?.desc.height || curH);
        const ub = (pi * M15_PFX_STRIDE) / 4;
        pfxUStaging[ub] = vpW; pfxUStaging[ub + 1] = vpH; pfxUStaging[ub + 2] = pf.dstW; pfxUStaging[ub + 3] = pf.dstH;
        pfxUStaging[ub + 4] = pf.kind; pfxUStaging[ub + 5] = pf.timeSec; pfxUStaging[ub + 6] = 0; pfxUStaging[ub + 7] = 0;
        pfxUStaging[ub + 8] = pf.p0; pfxUStaging[ub + 9] = pf.p1; pfxUStaging[ub + 10] = pf.p2; pfxUStaging[ub + 11] = pf.p3;
        pfxUStaging[ub + 12] = pf.tintR; pfxUStaging[ub + 13] = pf.tintG; pfxUStaging[ub + 14] = pf.tintB; pfxUStaging[ub + 15] = 1;
      }
      if (pfxs.length > 0) {
        const pfxVLen = pfxs.length * 24;
        const gpv = ensureGpuBuf(vbPfx, pfxVLen * 4, GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST);
        vbPfx = gpv.buf;
        const gp = ensureGpuBuf(ubPfx, pfxs.length * M15_PFX_STRIDE, GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST);
        ubPfx = gp.buf;
        if (gp.grown) pfxUBg = device.createBindGroup({ layout: bglPfxU, entries: [{ binding: 0, resource: { buffer: ubPfx, offset: 0, size: 64 } }] });
        let pfxVDirty = gpv.grown || pfxVLen !== pfxVPrevLen;
        if (!pfxVDirty) {
          for (let i = 0; i < pfxVLen; i++) {
            if (pfxVStaging[i] !== pfxVPrev[i]) { pfxVDirty = true; break; }
          }
        }
        if (pfxVDirty) {
          device.queue.writeBuffer(vbPfx, 0, pfxVStaging, 0, pfxVLen);
          if (pfxVLen > pfxVPrev.length) pfxVPrev = new Float32Array(pfxVLen);
          pfxVPrev.set(pfxVStaging.subarray(0, pfxVLen));
          pfxVPrevLen = pfxVLen;
        }
        device.queue.writeBuffer(ubPfx, 0, pfxUStaging, 0, (pfxs.length * M15_PFX_STRIDE) / 4);
      }

      const c2dCount = Math.floor(c2dDrawsStaging.byteLength / M15_C2D_DRAW_BYTES);
      let c2dLen = 0;
      if (c2dCount > 0) {
        if (c2dCount * 24 > c2dVStaging.length) c2dVStaging = new Float32Array(c2dCount * 24);
        if (c2dCount * M15_C2D_FRAME_STRIDE > c2dFrameStaging.length) c2dFrameStaging = new Uint8Array(c2dCount * M15_C2D_FRAME_STRIDE);
        if (c2dCount * M15_C2D_PARAMS_STRIDE > c2dParamsStaging.length) c2dParamsStaging = new Uint8Array(c2dCount * M15_C2D_PARAMS_STRIDE);
        let quadByteCursor = 0;
        const growQuads = (needBytes) => {
          if (needBytes <= c2dQuadsStaging.byteLength) return;
          let nc = Math.max(512, c2dQuadsStaging.byteLength);
          while (nc < needBytes) nc *= 2;
          const next = new Uint8Array(nc);
          next.set(c2dQuadsStaging.subarray(0, quadByteCursor));
          c2dQuadsStaging = next;
        };
        for (let ci = 0; ci < c2dCount; ci++) {
          const b4 = ci * (M15_C2D_DRAW_BYTES >>> 2);
          const slot = c2dDrawsU32[b4];
          const gen = c2dDrawsU32[b4 + 1];
          const srcTexSlot = c2dDrawsU32[b4 + 2];
          const depthTexSlot = c2dDrawsU32[b4 + 3];
          const rawRt = c2dDrawsU32[b4 + 4];
          const flags = c2dDrawsU32[b4 + 5];
          const scX = c2dDrawsI32[b4 + 6];
          const scY = c2dDrawsI32[b4 + 7];
          const scW = c2dDrawsI32[b4 + 8];
          const scH = c2dDrawsI32[b4 + 9];
          const qOff = c2dDrawsU32[b4 + 10];
          const qCnt = c2dDrawsU32[b4 + 11];
          const dx = c2dDrawsF32[b4 + 12];
          const dy = c2dDrawsF32[b4 + 13];
          const dw = c2dDrawsF32[b4 + 14];
          const dh = c2dDrawsF32[b4 + 15];
          const targetRt = rawRt & 0xFF;
          const stencilMode = (rawRt >>> 16) & 0xFF;
          const stencilRef = (rawRt >>> 24) & 0xFF;
          const vpW = targetRt === 0 ? curW : (rtMap.get(targetRt)?.desc.width || curW);
          const vpH = targetRt === 0 ? curH : (rtMap.get(targetRt)?.desc.height || curH);
          const nx0 = (dx / vpW) * 2 - 1;
          const nx1 = ((dx + dw) / vpW) * 2 - 1;
          const ny0 = 1 - (dy / vpH) * 2;
          const ny1 = 1 - ((dy + dh) / vpH) * 2;
          writeQuad6(c2dVStaging, ci * 24, nx0, ny0, nx1, ny1, 0, 1);
          const db = ci * M15_C2D_DRAW_BYTES;
          c2dFrameStaging.set(c2dDrawsStaging.subarray(db + 64, db + 96), ci * M15_C2D_FRAME_STRIDE);
          c2dParamsStaging.set(c2dDrawsStaging.subarray(db + 96, db + 352), ci * M15_C2D_PARAMS_STRIDE);
          const ent = c2dShaderCache.get(shKey(slot, gen));
          let quadByteOff = 0, quadCount = 0;
          if (ent && ent.isQuad) {
            if (qCnt > 0 && qOff + qCnt * 64 <= c2dSrcStaging.byteLength) {
              const qb = qCnt * 64;
              growQuads(quadByteCursor + qb);
              c2dQuadsStaging.set(c2dSrcStaging.subarray(qOff, qOff + qb), quadByteCursor);
              quadByteOff = quadByteCursor; quadCount = qCnt; quadByteCursor += qb;
            } else {
              growQuads(quadByteCursor + 64);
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
            rec = {
              idx: 0, slot: 0, gen: 0, srcTexSlot: 0, depthTexSlot: 0, targetRt: 0, stencilMode: 0, stencilRef: 0, flags: 0,
              scX: 0, scY: 0, scW: 0, scH: 0, quadByteOff: 0, quadCount: 0, aux0: 0, aux1: 0, aux2: 0, aux3: 0,
            };
            c2dPool[c2dLen] = rec;
          }
          rec.idx = ci; rec.slot = slot; rec.gen = gen; rec.srcTexSlot = srcTexSlot; rec.depthTexSlot = depthTexSlot;
          rec.targetRt = targetRt; rec.stencilMode = stencilMode; rec.stencilRef = stencilRef; rec.flags = flags;
          rec.scX = scX; rec.scY = scY; rec.scW = scW; rec.scH = scH;
          rec.quadByteOff = quadByteOff; rec.quadCount = quadCount;
          rec.aux0 = c2dDrawsU32[b4 + 88]; rec.aux1 = c2dDrawsU32[b4 + 89];
          rec.aux2 = c2dDrawsU32[b4 + 90]; rec.aux3 = c2dDrawsU32[b4 + 91];
          c2dLen += 1;
        }
        vbC2d = ensureGpuBuf(vbC2d, c2dCount * 24 * 4, GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST).buf;
        if (quadByteCursor > 0) {
          vbC2dQuads = ensureGpuBuf(vbC2dQuads, quadByteCursor, GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST).buf;
          device.queue.writeBuffer(vbC2dQuads, 0, c2dQuadsStaging, 0, quadByteCursor);
        }
        const gf = ensureGpuBuf(ubC2dFrame, c2dCount * M15_C2D_FRAME_STRIDE, GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST);
        ubC2dFrame = gf.buf;
        const gp = ensureGpuBuf(ubC2dParams, c2dCount * M15_C2D_PARAMS_STRIDE, GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST);
        ubC2dParams = gp.buf;
        if (gf.grown || gp.grown) c2dBgCache.clear();
        device.queue.writeBuffer(vbC2d, 0, c2dVStaging, 0, c2dCount * 24);
        device.queue.writeBuffer(ubC2dFrame, 0, c2dFrameStaging, 0, c2dCount * M15_C2D_FRAME_STRIDE);
        device.queue.writeBuffer(ubC2dParams, 0, c2dParamsStaging, 0, c2dCount * M15_C2D_PARAMS_STRIDE);
      }

      // Single linear pass computing per-RT phase flags (bits: 1=bg2d, 2=bgSt, 4=bgGrab, 8=p0_3d, 16=p1_3d, 32=ov2d, 64=ovSt, 128=ovGrab).
      rtFlags.fill(0);
      for (let i = 0; i < d3x.length; i++) {
        const it = d3x[i];
        const rt = it.targetRt & 0xFF;
        if (rt < 128) rtFlags[rt] |= (it.texSlot & 0x01000000) !== 0 ? 16 : 8;
      }
      for (let i = 0; i < d2x.length; i++) {
        const it = d2x[i];
        const rt = (it.flags >>> 8) & 255;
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
        const cEnt = c2dShaderCache.get(shKey(c2.slot, c2.gen));
        if (cEnt && cEnt.usesScreen) rtFlags[c2.targetRt] |= ov ? 128 : 4;
      }

      const activeShadowView = ensureShadow(ex.hasShadow ? ex.shadowMapSize : 0, ex.hasShadow && ex.csmEnabled);
      const enc = device.createCommandEncoder();

      // 1. Shadow depth pass (single shadow map or 2-cascade side-by-side CSM atlas).
      if ((ex.hasShadow && ex.shadowMapSize > 0) || (shadowNeedsClear && activeShadowView === shadowView)) {
        const sp = enc.beginRenderPass({
          colorAttachments: [],
          depthStencilAttachment: { view: activeShadowView, depthClearValue: 1.0, depthLoadOp: "clear", depthStoreOp: "store" },
        });
        resetPassState(shadowSize, shadowSize);
        shadowNeedsClear = false;
        if (ex.hasShadow && ex.shadowMapSize > 0 && sd3.length > 0) {
          setVb0(sp, vb3);
          setIb(sp, ib3);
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
            if (gm) { setVb0(sp, gm.vbuf); setIb(sp, gm.ibuf); }
            else { setVb0(sp, vb3); setIb(sp, ib3); }
            if (shC3dIdx1 > 0 && shC3dIdx1 <= c3dCount) {
              const b4 = (shC3dIdx1 - 1) * (M15_C3D_DRAW_BYTES >>> 2);
              const shPipes = getC3dShadowPipes(c3dDrawsU32[b4], c3dDrawsU32[b4 + 1]);
              if (shPipes) {
                if (casc !== lastCasc) {
                  sp.setViewport(casc * shadowSize, 0, shadowSize, shadowSize, 0, 1);
                  lastCasc = casc;
                }
                const shTexBg = getC3dTexBg(c3dDrawsU32, b4, 0, whiteEnt, 1, 0, true);
                const dummyShBg = getDummyC3dShBg();
                const shTangBuf = getTangBuf(gm, shPipes.usesTangent, d.v3Count);
                if (item.instanceCount > 0) {
                  if (!inRange(item.firstInstance, item.instanceCount, ex.instCount)) continue;
                  if (shSkinned && shPipes.hasSkin) {
                    setPipe(sp, shPipes.getPSkinInst(), 6);
                    setVb1(sp, instBuf);
                    if (shTangBuf) { setVb2(sp, shTangBuf); setVb3(sp, gm.sbuf); }
                    else { setVb2(sp, gm.sbuf); }
                    setB3D(sp, bonesBg, shPalIdx * M15_BONES_BYTES);
                  } else {
                    setPipe(sp, shPipes.getPInst(), 5);
                    setVb1(sp, instBuf);
                    if (shTangBuf) setVb2(sp, shTangBuf);
                  }
                  setB0(sp, c3dUBgNoEnv, 3, (shC3dIdx1 - 1) * M15_C3D_SCENE_STRIDE, (shC3dIdx1 - 1) * M15_C3D_PARAMS_BYTES, 0);
                  setB1(sp, shTexBg);
                  setB2(sp, dummyShBg);
                  sp.drawIndexed(item.indexCount, item.instanceCount, item.firstIndex, 0, item.firstInstance);
                } else {
                  setPipe(sp, shPipes.getP(), 5);
                  if (shTangBuf) setVb1(sp, shTangBuf);
                  setB0(sp, c3dUBgNoEnv, 3, (shC3dIdx1 - 1) * M15_C3D_SCENE_STRIDE, (shC3dIdx1 - 1) * M15_C3D_PARAMS_BYTES, 0);
                  setB1(sp, shTexBg);
                  setB2(sp, dummyShBg);
                  sp.drawIndexed(item.indexCount, 1, item.firstIndex, 0, 0);
                }
                continue;
              }
            }
            if (casc !== lastCasc) {
              sp.setViewport(casc * shadowSize, 0, shadowSize, shadowSize, 0, 1);
              lastCasc = casc;
            }
            if (item.instanceCount > 0) {
              if (!inRange(item.firstInstance, item.instanceCount, ex.instCount)) continue;
              if (shSkinned) {
                setPipe(sp, getShadowPipe(2), 2);
                setVb1(sp, instBuf);
                setVb2(sp, gm.sbuf);
                setB0(sp, casc === 1 ? shadowBg1 : shadowBg);
                setB1D(sp, bonesBg, shPalIdx * M15_BONES_BYTES);
              } else {
                setPipe(sp, getShadowPipe(1), 1);
                setVb1(sp, instBuf);
                setB0(sp, casc === 1 ? shadowBg1 : shadowBg);
              }
              sp.drawIndexed(item.indexCount, item.instanceCount, item.firstIndex, 0, item.firstInstance);
            } else {
              setPipe(sp, getShadowPipe(0), 1);
              setB0(sp, casc === 1 ? shadowBg1 : shadowBg);
              sp.drawIndexed(item.indexCount, 1, item.firstIndex, 0, 0);
            }
          }
        }
        sp.end();
      }

      const emit3dList = (pass, pipes, rtSlot, drawSky, phaseFilter = null) => {
        const selfTex = rtSlot > 0 ? (rtMap.get(rtSlot)?.desc.texSlot || 0) : 0;
        const selfDepth = rtSlot > 0 ? (rtMap.get(rtSlot)?.desc.depthTexSlot || 0) : 0;
        const physRt = rtSlot > 0 ? (rtMap.get(rtSlot)?.desc.physSlot || rtSlot) : 0;
        const envEntNow = ex.envMapSlot !== 0 ? (texMap.get(ex.envMapSlot) || null) : null;
        const envBindEnt = (envEntNow && !(selfTex !== 0 && ex.envMapSlot === selfTex)) ? envEntNow : whiteEnt;
        const envActive = envBindEnt !== whiteEnt;
        const curShV = activeShadowView === shadowView ? shadowView : dummyShadowView;
        const curShId = activeShadowView === shadowView ? curShadowViewId : 0;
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
          if (gm) { setVb0(pass, gm.vbuf); setIb(pass, gm.ibuf); }
          else { setVb0(pass, vb3); setIb(pass, ib3); }
          const rawSlot = item.texSlot & 65535;
          const texSflags = (item.texSlot >>> 16) & 3;
          const rsOpaque = (item.texSlot & 0x02000000) !== 0;
          const rsDt = (item.texSlot >>> 27) & 3;
          const rsDnw = (item.texSlot >>> 29) & 1;
          const rsCm = (item.texSlot >>> 30) & 3;
          const safeSlot = (selfTex !== 0 && rawSlot === selfTex) ? 0 : rawSlot;
          const ent = texMap.get(safeSlot) || whiteEnt;
          const texAniso = safeSlot !== 0 ? (texAnisoMap.get(safeSlot) || 0) : 0;
          const pbrMask = item.flags & 0x3FFFFFFF;
          const blendIdx = rsOpaque ? 4 : (((item.flags >>> 30) & 3) | ((item.texSlot >>> 24) & 4));
          const c3dTag = (item.targetRt >>> 8) & 0xFF;
          const c3dIdx1 = c3dTag > 0 ? ((item.flags & 0xFFFF) || c3dTag) : 0;
          const ei = (frameExtIdx && d3i < frameExtIdx.length && frameExtIdx[d3i] < extCount) ? frameExtIdx[d3i] : 0;
          const extSlice = (physRt >= 0 && physRt < 128 && physToExtSlice[physRt] >= 0) ? physToExtSlice[physRt] : 0;
          const extOff = (extSlice * extCount + ei) * M15_EXT3D_STRIDE;
          if (c3dIdx1 > 0 && c3dIdx1 <= c3dCount) {
            const b4 = (c3dIdx1 - 1) * (M15_C3D_DRAW_BYTES >>> 2);
            const cSlot = c3dDrawsU32[b4], cGen = c3dDrawsU32[b4 + 1];
            const cPipes = getC3dPipes(cSlot, cGen, pipes.fmt, pipes.depthFmt);
            if (cPipes) {
              const cTexBg = getC3dTexBg(c3dDrawsU32, b4, selfTex, ent, texSflags, texAniso, false);
              const sdRaw = c3dDrawsU32[b4 + 10];
              const sdSafe = (sdRaw !== 0 && sdRaw !== selfDepth) ? sdRaw : 0;
              let sdView = dummyShadowView, sdId = 0;
              if (sdSafe !== 0) { const dEnt = depthMap.get(sdSafe); if (dEnt) { sdView = dEnt.view; sdId = dEnt.viewId; } }
              const shBg = getC3dShBg(curShV, curShId, sdView, sdId, envBindEnt.view, envBindEnt.viewId);
              const useDynC3 = rsOpaque || rsDt !== 0 || rsDnw !== 0 || rsCm !== 0;
              const cTangBuf = getTangBuf(gm, cPipes.usesTangent, d.v3Count);
              if (item.instanceCount > 0) {
                if (d3Skinned && cPipes.hasSkin) {
                  setPipe(pass, useDynC3 ? (cPipes.getDyn(true, blendIdx, rsDt, rsDnw, rsCm, true) || cPipes.getPSkinInst(blendIdx)) : cPipes.getPSkinInst(blendIdx), 6);
                  setVb1(pass, instBuf);
                  if (cTangBuf) { setVb2(pass, cTangBuf); setVb3(pass, gm.sbuf); }
                  else { setVb2(pass, gm.sbuf); }
                  setB3D(pass, bonesBg, d3PalIdx * M15_BONES_BYTES);
                } else {
                  setPipe(pass, useDynC3 ? (cPipes.getDyn(true, blendIdx, rsDt, rsDnw, rsCm, false) || cPipes.getPInst(blendIdx)) : cPipes.getPInst(blendIdx), 5);
                  setVb1(pass, instBuf);
                  if (cTangBuf) setVb2(pass, cTangBuf);
                }
              } else {
                setPipe(pass, useDynC3 ? (cPipes.getDyn(false, blendIdx, rsDt, rsDnw, rsCm, false) || cPipes.getP(blendIdx)) : cPipes.getP(blendIdx), 5);
                if (cTangBuf) setVb1(pass, cTangBuf);
              }
              setB0(pass, envActive ? c3dUBg : c3dUBgNoEnv, 3, (c3dIdx1 - 1) * M15_C3D_SCENE_STRIDE, (c3dIdx1 - 1) * M15_C3D_PARAMS_BYTES, extOff);
              setB1(pass, cTexBg);
              setB2(pass, shBg);
              if (item.instanceCount > 0) pass.drawIndexed(item.indexCount, item.instanceCount, item.firstIndex, 0, item.firstInstance);
              else pass.drawIndexed(item.indexCount, 1, item.firstIndex, 0, 0);
              continue;
            }
          }
          const rawNs = pbrMask & 1023;
          const rawMs = (pbrMask >>> 10) & 1023;
          const rawEs = (pbrMask >>> 20) & 1023;
          const ns = (selfTex !== 0 && rawNs === selfTex) ? 0 : rawNs;
          const ms = (selfTex !== 0 && rawMs === selfTex) ? 0 : rawMs;
          const es = (selfTex !== 0 && rawEs === selfTex) ? 0 : rawEs;
          const nAniso = ns !== 0 ? (texAnisoMap.get(ns) || 0) : 0;
          const mAniso = ms !== 0 ? (texAnisoMap.get(ms) || 0) : 0;
          const eAniso = es !== 0 ? (texAnisoMap.get(es) || 0) : 0;
          let bg3 = ent.bg3;
          if (pbrMask !== 0 || texSflags !== 0 || texAniso !== 0 || nAniso !== 0 || mAniso !== 0 || eAniso !== 0 || envActive) {
            if (ns === 0 && ms === 0 && es === 0 && ent.viewId < 131072 && envBindEnt.viewId < 1048576) {
              const sKey = ((ent.viewId * 32 + (texAniso << 2) + texSflags) * 1048576) + envBindEnt.viewId;
              let cached = pbrSimpleBgCache.get(sKey);
              if (!cached) {
                cached = mkBg(bglTex3, [getGpuSampler(texSflags, texAniso), ent.view, whiteView, whiteView, whiteView, sampNear, sampNear, sampNear, envBindEnt.view, sampEnv]);
                cacheSetFifo(pbrSimpleBgCache, sKey, cached);
              }
              bg3 = cached;
            } else {
              const nSf = ns !== 0 ? ((item.texSlot >>> 18) & 3) : 0;
              const mSf = ms !== 0 ? ((item.texSlot >>> 20) & 3) : 0;
              const eSf = es !== 0 ? ((item.texSlot >>> 22) & 3) : 0;
              const nEnt = ns !== 0 ? (texMap.get(ns) || whiteEnt) : whiteEnt;
              const mEnt = ms !== 0 ? (texMap.get(ms) || whiteEnt) : whiteEnt;
              const eEnt = es !== 0 ? (texMap.get(es) || whiteEnt) : whiteEnt;
              trieKeyBuf[0] = (ent.viewId << 5) | ((texSflags & 3) << 3) | (texAniso & 7);
              trieKeyBuf[1] = (nEnt.viewId << 5) | ((nSf & 3) << 3) | (nAniso & 7);
              trieKeyBuf[2] = (mEnt.viewId << 5) | ((mSf & 3) << 3) | (mAniso & 7);
              trieKeyBuf[3] = (eEnt.viewId << 5) | ((eSf & 3) << 3) | (eAniso & 7);
              trieKeyBuf[4] = envBindEnt.viewId;
              let cached = trieLookup(pbrBgCache, trieKeyBuf, 5);
              if (!cached) {
                cached = mkBg(bglTex3, [getGpuSampler(texSflags, texAniso), ent.view, nEnt.view, mEnt.view, eEnt.view, getGpuSampler(nSf, nAniso), getGpuSampler(mSf, mAniso), getGpuSampler(eSf, eAniso), envBindEnt.view, sampEnv]);
                trieStore(pbrBgCache, trieKeyBuf, 5, cached, 512, () => pbrBgTrieSize, (v) => { pbrBgTrieSize = v; });
              }
              bg3 = cached;
            }
          }
          const isVlit = u3PbrFlags[item.uniformIdx] === 0 && extActiveFlags[ei] === 0;
          const useDyn3 = rsOpaque || rsDt !== 0 || rsDnw !== 0 || rsCm !== 0;
          if (item.instanceCount > 0) {
            if (d3Skinned) {
              setPipe(pass, useDyn3 ? getDynPipe3(pipes.fmt, pipes.depthFmt, true, blendIdx, rsDt, rsDnw, rsCm, true, isVlit) : pipes.getP3SkinInst(blendIdx, isVlit), 4);
              setVb1(pass, instBuf);
              setVb2(pass, gm.sbuf);
              setB3D(pass, bonesBg, d3PalIdx * M15_BONES_BYTES);
            } else {
              setPipe(pass, useDyn3 ? getDynPipe3(pipes.fmt, pipes.depthFmt, true, blendIdx, rsDt, rsDnw, rsCm, false, isVlit) : pipes.getP3Inst(blendIdx, isVlit), 3);
              setVb1(pass, instBuf);
            }
          } else {
            setPipe(pass, useDyn3 ? getDynPipe3(pipes.fmt, pipes.depthFmt, false, blendIdx, rsDt, rsDnw, rsCm, false, isVlit) : pipes.getP3(blendIdx, isVlit), 3);
          }
          setB0(pass, u3Bg, 1, item.uniformIdx * M15_U3_STRIDE);
          setB1(pass, bg3);
          setB2(pass, envActive ? envBg : envBgNoTex, extOff);
          if (item.instanceCount > 0) pass.drawIndexed(item.indexCount, item.instanceCount, item.firstIndex, 0, item.firstInstance);
          else pass.drawIndexed(item.indexCount, 1, item.firstIndex, 0, 0);
        }
        if (drawSky) {
          setPipe(pass, pipes.getPSky(), 7);
          setB0(pass, skyBg);
          pass.draw(3, 1, 0, 0);
        }
      };

      stencilInited.clear();
      const emit2dAndPfx = (pass, pipes, rtSlot, vpW, vpH, overlayMode, useSt, cur, depthOnlyFmt = null) => {
        const selfTex = rtSlot > 0 ? (rtMap.get(rtSlot)?.desc.texSlot || 0) : 0;
        const selfDepth = rtSlot > 0 ? (rtMap.get(rtSlot)?.desc.depthTexSlot || 0) : 0;
        const vpPhys = rtSlot > 0 ? (rtMap.get(rtSlot)?.desc.physSlot || rtSlot) : 0;
        const vpOff = vpPhys * M15_VP_STRIDE;
        const curShV = activeShadowView === shadowView ? shadowView : dummyShadowView;
        const curShId = activeShadowView === shadowView ? curShadowViewId : 0;
        while (cur.di < d2x.length || cur.pi < pfxs.length || cur.ci < c2dLen) {
          while (cur.di < d2x.length) {
            const it = d2x[cur.di];
            const isClear = it.stencilMode === 5;
            if (((it.flags >>> 8) & 255) === rtSlot && (isClear || (it.indexCount > 0 && inRange(it.firstIndex, it.indexCount, d.i2Count))) &&
                (overlayMode === null || ((it.flags & 1) !== 0) === overlayMode)) break;
            cur.di += 1;
          }
          while (cur.pi < pfxs.length) {
            const pf = pfxs[cur.pi];
            if (pf.targetRt === rtSlot && (overlayMode === null || ((pf.flags & 1) !== 0) === overlayMode)) break;
            cur.pi += 1;
          }
          while (cur.ci < c2dLen) {
            const c2 = c2dPool[cur.ci];
            if (c2.targetRt === rtSlot && (overlayMode === null || ((c2.flags & 1) !== 0) === overlayMode)) break;
            cur.ci += 1;
          }
          if (cur.di >= d2x.length && cur.pi >= pfxs.length && cur.ci >= c2dLen) break;
          const dSeq = cur.di < d2x.length ? (d2x[cur.di].flags >>> 16) : 0x100000;
          const pSeq = cur.pi < pfxs.length ? (pfxs[cur.pi].flags >>> 16) : 0x100000;
          const cSeq = cur.ci < c2dLen ? (c2dPool[cur.ci].flags >>> 16) : 0x100000;
          if (dSeq <= pSeq && dSeq <= cSeq) {
            const item = d2x[cur.di++];
            if (item.stencilMode === 5) { emitReq.kind = "clearStencil"; emitReq.val = item.stencilRef; return emitReq; }
            const blendIdx = decodeBlend2d(item.flags);
            if ((item.flags & 32) !== 0) {
              const sc = clampScissor(item.scX, item.scY, item.scW, item.scH, vpW, vpH, scRectTmp);
              if (sc.w <= 0 || sc.h <= 0) continue;
              setSc(pass, sc.x, sc.y, sc.w, sc.h);
            } else {
              setSc(pass, 0, 0, vpW, vpH);
            }
            const safeSlot = (selfTex !== 0 && item.texSlot === selfTex) ? 0 : item.texSlot;
            const ent = texMap.get(safeSlot) || whiteEnt;
            const lin = (item.flags & 2) !== 0;
            const rep = (item.flags & 4) !== 0;
            const sf2 = (lin ? 1 : 0) | (rep ? 2 : 0);
            const aniso2 = (lin && safeSlot !== 0) ? (texAnisoMap.get(safeSlot) || 0) : 0;
            const bg = getBg2(ent, sf2, aniso2);
            const stArg = useSt ? ((item.stencilMode >= 1 && item.stencilMode <= 4) ? item.stencilMode : 0) : -1;
            setVb0(pass, vb2);
            setIb(pass, ib2);
            setPipe(pass, pipes.getP2(blendIdx, stArg, useSt ? null : depthOnlyFmt), 8);
            if (useSt) setSr(pass, stArg > 0 ? item.stencilRef : 0);
            setB0(pass, bg, 1, vpOff);
            pass.drawIndexed(item.indexCount, 1, item.firstIndex, 0, 0);
          } else if (pSeq <= cSeq) {
            const pf = pfxs[cur.pi];
            const idx = cur.pi++;
            const blendIdx = decodeBlend2d(pf.flags);
            const safeSrc = (selfTex !== 0 && pf.srcTexSlot === selfTex) ? 0 : pf.srcTexSlot;
            const ent = texMap.get(safeSrc) || whiteEnt;
            const safeDepth = (selfDepth !== 0 && pf.depthTexSlot === selfDepth) ? 0 : pf.depthTexSlot;
            const dEnt = safeDepth !== 0 ? depthMap.get(safeDepth) : null;
            let pfxBg = ent.bgPfx;
            if (dEnt) {
              const key = dEnt.viewId < 4194304 ? (ent.viewId * 4194304 + dEnt.viewId) : `${ent.viewId}:${dEnt.viewId}`;
              pfxBg = pfxTexBgCache.get(key);
              if (!pfxBg) {
                pfxBg = mkBg(bglPfxTex, [sampLin, ent.view, dEnt.view]);
                cacheSetFifo(pfxTexBgCache, key, pfxBg);
              }
            }
            setSc(pass, 0, 0, vpW, vpH);
            setVb0(pass, vbPfx);
            setPipe(pass, pipes.getPPfx(blendIdx, useSt, useSt ? null : depthOnlyFmt), 9);
            if (useSt) setSr(pass, 0);
            setB0(pass, pfxUBg, 1, idx * M15_PFX_STRIDE);
            setB1(pass, pfxBg);
            pass.draw(6, 1, idx * 6, 0);
          } else {
            const c2 = c2dPool[cur.ci];
            const cEnt = c2dShaderCache.get(shKey(c2.slot, c2.gen));
            let hasSc = false;
            if ((c2.flags & 32) !== 0) {
              const sc = clampScissor(c2.scX, c2.scY, c2.scW, c2.scH, vpW, vpH, scRectTmp);
              if (sc.w <= 0 || sc.h <= 0) { cur.ci += 1; continue; }
              hasSc = true;
            }
            if (cEnt && cEnt.usesScreen && cur.grabbedCi !== cur.ci) {
              emitReq.kind = "grab"; emitReq.ci = cur.ci; return emitReq;
            }
            cur.ci += 1;
            const blendIdx = decodeBlend2d(c2.flags);
            const stArg = useSt ? ((c2.stencilMode >= 1 && c2.stencilMode <= 4) ? c2.stencilMode : 0) : -1;
            const cPipe = getC2dPipe(c2.slot, c2.gen, pipes.fmt, blendIdx, stArg, useSt ? null : depthOnlyFmt);
            if (!cPipe) continue;
            if (hasSc) setSc(pass, scRectTmp.x, scRectTmp.y, scRectTmp.w, scRectTmp.h);
            else setSc(pass, 0, 0, vpW, vpH);
            const safeSrc = (selfTex !== 0 && c2.srcTexSlot === selfTex) ? 0 : c2.srcTexSlot;
            const ent = texMap.get(safeSrc) || whiteEnt;
            const safeDepth = (selfDepth !== 0 && c2.depthTexSlot === selfDepth) ? 0 : c2.depthTexSlot;
            const dEnt = safeDepth !== 0 ? depthMap.get(safeDepth) : null;
            const dView = dEnt ? dEnt.view : dummyShadowView;
            const dId = dEnt ? dEnt.viewId : 0;
            const scView = (cEnt && cEnt.usesScreen && cur.screenView) ? cur.screenView : whiteEnt.view;
            const scId = (cEnt && cEnt.usesScreen && cur.screenView) ? cur.screenViewId : 0;
            c2dAuxEnts[0] = whiteEnt; c2dAuxEnts[1] = whiteEnt; c2dAuxEnts[2] = whiteEnt; c2dAuxEnts[3] = whiteEnt;
            c2dAuxSf[0] = 1; c2dAuxSf[1] = 1; c2dAuxSf[2] = 1; c2dAuxSf[3] = 1;
            c2dAuxAn[0] = 0; c2dAuxAn[1] = 0; c2dAuxAn[2] = 0; c2dAuxAn[3] = 0;
            if (cEnt && cEnt.usesAux) {
              for (let i = 0; i < 4; i++) {
                const r = i === 0 ? c2.aux0 : (i === 1 ? c2.aux1 : (i === 2 ? c2.aux2 : c2.aux3));
                const sl = r & 0xFFFFFF;
                const ok = sl && sl !== selfTex;
                const t = ok ? texMap.get(sl) : null;
                if (t) { c2dAuxEnts[i] = t; c2dAuxSf[i] = (r >>> 24) & 3; c2dAuxAn[i] = texAnisoMap.get(sl) || 0; }
              }
            }
            trieKeyBuf[0] = ent.viewId;
            trieKeyBuf[1] = dId;
            trieKeyBuf[2] = curShId;
            trieKeyBuf[3] = scId;
            trieKeyBuf[4] = (c2dAuxEnts[0].viewId << 5) | ((c2dAuxSf[0] & 3) << 3) | (c2dAuxAn[0] & 7);
            trieKeyBuf[5] = (c2dAuxEnts[1].viewId << 5) | ((c2dAuxSf[1] & 3) << 3) | (c2dAuxAn[1] & 7);
            trieKeyBuf[6] = (c2dAuxEnts[2].viewId << 5) | ((c2dAuxSf[2] & 3) << 3) | (c2dAuxAn[2] & 7);
            trieKeyBuf[7] = (c2dAuxEnts[3].viewId << 5) | ((c2dAuxSf[3] & 3) << 3) | (c2dAuxAn[3] & 7);
            let c2Bg = trieLookup(c2dBgCache, trieKeyBuf, 8);
            if (!c2Bg) {
              c2Bg = mkBg(bglC2d, [
                { buffer: ubC2dFrame, offset: 0, size: 32 }, { buffer: ubC2dParams, offset: 0, size: 256 },
                ent.view, sampLin, dView, curShV, scView,
                c2dAuxEnts[0].view, c2dAuxEnts[1].view, c2dAuxEnts[2].view, c2dAuxEnts[3].view,
                getGpuSampler(c2dAuxSf[0], c2dAuxAn[0]), getGpuSampler(c2dAuxSf[1], c2dAuxAn[1]),
                getGpuSampler(c2dAuxSf[2], c2dAuxAn[2]), getGpuSampler(c2dAuxSf[3], c2dAuxAn[3]),
              ]);
              trieStore(c2dBgCache, trieKeyBuf, 8, c2Bg, 512, () => c2dBgTrieSize, (v) => { c2dBgTrieSize = v; });
            }
            setPipe(pass, cPipe, 10);
            if (useSt) setSr(pass, stArg > 0 ? c2.stencilRef : 0);
            setB0(pass, c2Bg, 2, c2.idx * M15_C2D_FRAME_STRIDE, c2.idx * M15_C2D_PARAMS_STRIDE);
            if (c2.quadCount > 0) {
              setVb0(pass, vbUnitQuad);
              setVb1(pass, vbC2dQuads, c2.quadByteOff);
              pass.draw(6, c2.quadCount, 0, 0);
            } else {
              setVb0(pass, vbC2d);
              pass.draw(6, 1, c2.idx * 6, 0);
            }
          }
        }
        return null;
      };

      const resetEmitCur = () => {
        emitCur.di = 0; emitCur.pi = 0; emitCur.ci = 0;
        emitCur.grabbedCi = -1; emitCur.screenView = null; emitCur.screenViewId = 0;
      };

      const run2dPass = (colorTex, colorView, colorFmt, colorLoadOp, colorClear, pipes, rtSlot, vpW, vpH, overlayMode, physSlot = rtSlot, preserveDepth = false) => {
        const rf = rtSlot < 128 ? rtFlags[rtSlot] : 0;
        const useSt = overlayMode === null ? ((rf & (2 | 64)) !== 0) : (overlayMode ? ((rf & 64) !== 0) : ((rf & 2) !== 0));
        const stView = useSt ? ensureStencilView(physSlot, vpW, vpH) : null;
        let stLoad = (preserveDepth || stencilInited.has(physSlot)) ? "load" : "clear";
        let stClear = 0;
        let cLoad = colorLoadOp;
        resetEmitCur();
        while (true) {
          const att = { view: colorView, loadOp: cLoad, storeOp: "store" };
          if (cLoad === "clear") att.clearValue = colorClear;
          const desc = { colorAttachments: [att] };
          if (useSt) {
            desc.depthStencilAttachment = { view: stView, stencilLoadOp: stLoad, stencilStoreOp: "store", stencilClearValue: stClear };
            stencilInited.add(physSlot);
          }
          const pass = enc.beginRenderPass(desc);
          resetPassState(vpW, vpH);
          const req = emit2dAndPfx(pass, pipes, rtSlot, vpW, vpH, overlayMode, useSt, emitCur);
          pass.end();
          if (req === null) break;
          if (req.kind === "grab") {
            const grab = ensureScreenGrab(physSlot, colorFmt, vpW, vpH);
            enc.copyTextureToTexture({ texture: colorTex }, { texture: grab.tex }, [vpW, vpH, 1]);
            emitCur.grabbedCi = req.ci;
            emitCur.screenView = grab.view;
            emitCur.screenViewId = grab.viewId;
            cLoad = "load";
            stLoad = "load";
          } else {
            cLoad = "load";
            stLoad = "clear";
            stClear = req.val;
            emitCur.grabbedCi = -1;
          }
        }
      };

      // 2. Offscreen GPU RT passes in topological order.
      byPassRts.length = 0;
      let rtsSorted = true;
      let prevOrd = -Infinity;
      for (let i = 0; i < rtds.length; i++) {
        const rt = rtds[i];
        byPassRts.push(rt);
        const ord = rt.passOrder || 0x7FFFFFFF;
        if (ord < prevOrd) rtsSorted = false;
        prevOrd = ord;
      }
      if (!rtsSorted) byPassRts.sort(cmpRtPassOrder);
      rtBySlot.clear(); for (let i = 0; i < byPassRts.length; i++) rtBySlot.set(byPassRts[i].passSlot, byPassRts[i]);
      orderedRts.length = 0; rtVisited.clear(); rtVisiting.clear();
      const visitRt = (rt) => {
        if (!rt || rtVisited.has(rt.passSlot) || rtVisiting.has(rt.passSlot)) return;
        rtVisiting.add(rt.passSlot);
        if (rt.copyDepthFromRt > 0 && rt.copyDepthFromRt !== rt.passSlot) {
          visitRt(rtBySlot.get(rt.copyDepthFromRt));
        }
        if (rt.copyColorFromRt > 0 && rt.copyColorFromRt !== rt.passSlot) {
          visitRt(rtBySlot.get(rt.copyColorFromRt));
        }
        rtVisiting.delete(rt.passSlot);
        rtVisited.add(rt.passSlot);
        orderedRts.push(rt);
      };
      for (let i = 0; i < byPassRts.length; i++) visitRt(byPassRts[i]);
      copiedDepthRts.clear();
      for (let ri = 0; ri < orderedRts.length; ri++) {
        const rt = orderedRts[ri];
        const entry = rtMap.get(rt.passSlot);
        if (!entry) continue;
        const rtColorFmt = rt.hdr ? "rgba16float" : "rgba8unorm";
        const rtPipes = getPipesForFormat(rtColorFmt, "depth32float");
        const srcCached = rtCache.get(rt.physSlot);
        let didCopyColor = false;
        let didCopyDepth = false;
        if (srcCached && rt.copyColorFromRt > 0) {
          const cSrcRt = rtBySlot.get(rt.copyColorFromRt);
          const cSrc = (cSrcRt && cSrcRt.physSlot !== rt.physSlot) ? rtCache.get(cSrcRt.physSlot) : null;
          if (cSrc && cSrc.w === srcCached.w && cSrc.h === srcCached.h && cSrc.hdr === srcCached.hdr) {
            enc.copyTextureToTexture({ texture: cSrc.colorTex }, { texture: srcCached.colorTex }, [srcCached.w, srcCached.h, 1]);
            didCopyColor = true;
          }
        }
        if (srcCached && rt.copyDepthFromRt > 0 && !copiedDepthRts.has(rt.passSlot)) {
          const dSrcRt = rtBySlot.get(rt.copyDepthFromRt);
          const dSrc = (dSrcRt && dSrcRt.physSlot !== rt.physSlot) ? rtCache.get(dSrcRt.physSlot) : null;
          if (dSrc && dSrc.w === srcCached.w && dSrc.h === srcCached.h) {
            enc.copyTextureToTexture({ texture: dSrc.depthTex }, { texture: srcCached.depthTex }, [srcCached.w, srcCached.h, 1]);
            didCopyDepth = true;
          }
        }
        let rtColorCleared = rt.preserveColor || didCopyColor;
        let rtDepthCleared = rt.preserveDepth || didCopyDepth || copiedDepthRts.has(rt.passSlot);
        copiedDepthRts.delete(rt.passSlot);
        if (!rt.preserveColor && !rt.preserveDepth) stencilInited.delete(rt.physSlot);
        const rf = rt.passSlot < 128 ? rtFlags[rt.passSlot] : 0;
        const hasBg2d = (rf & 1) !== 0;
        const bgNeedsSplit = (rf & (2 | 4)) !== 0;
        const has3dP0 = (rf & 8) !== 0;
        const has3dP1 = (rf & 16) !== 0;
        const hasOv2d = (rf & 32) !== 0;
        const ovNeedsSplit = (rf & (64 | 128)) !== 0;
        const rtHasSky = (ex.hasSkybox & 1) !== 0 && (ex.hasSkybox >>> 8) === rt.passSlot;
        let ovDone = false;
        const rtClr = unpackClear(rt.clearRgba, clearVal);
        if ((has3dP0 || rtHasSky) && !bgNeedsSplit) {
          const rp = beginPass(enc, entry.colorView, rtColorCleared ? "load" : "clear", rtClr, entry.depthView, rtDepthCleared ? "load" : "clear", rt.width, rt.height);
          if (hasBg2d) { resetEmitCur(); emit2dAndPfx(rp, rtPipes, rt.passSlot, rt.width, rt.height, false, false, emitCur, "depth32float"); setSc(rp, 0, 0, rt.width, rt.height); }
          emit3dList(rp, rtPipes, rt.passSlot, rtHasSky, 0);
          if (!has3dP1 && hasOv2d && !ovNeedsSplit) { resetEmitCur(); emit2dAndPfx(rp, rtPipes, rt.passSlot, rt.width, rt.height, true, false, emitCur, "depth32float"); ovDone = true; }
          rp.end();
          rtColorCleared = rtDepthCleared = true;
        } else {
          if (hasBg2d) { run2dPass(srcCached.colorTex, entry.colorView, rtColorFmt, rtColorCleared ? "load" : "clear", rtColorCleared ? null : rtClr, rtPipes, rt.passSlot, rt.width, rt.height, false, rt.physSlot, rt.preserveDepth); rtColorCleared = true; }
          if (has3dP0 || rtHasSky) {
            const rp3 = beginPass(enc, entry.colorView, rtColorCleared ? "load" : "clear", rtClr, entry.depthView, rtDepthCleared ? "load" : "clear", rt.width, rt.height);
            emit3dList(rp3, rtPipes, rt.passSlot, rtHasSky, 0);
            rp3.end();
            rtColorCleared = rtDepthCleared = true;
          } else if (!has3dP1 && rt.depthTexSlot !== 0 && !rtDepthCleared) {
            beginPass(enc, null, "load", null, entry.depthView, "clear", rt.width, rt.height).end();
            rtDepthCleared = true;
          }
        }
        if (has3dP1 && srcCached) {
          for (let di = ri + 1; di < orderedRts.length; di++) {
            const dstRt = orderedRts[di];
            if (dstRt.copyDepthFromRt !== rt.passSlot || dstRt.physSlot === rt.physSlot) continue;
            let clash = false;
            for (let k = ri + 1; k < di; k++) if (orderedRts[k].physSlot === dstRt.physSlot) { clash = true; break; }
            if (clash) continue;
            const dstCached = rtCache.get(dstRt.physSlot);
            if (dstCached && dstCached.w === srcCached.w && dstCached.h === srcCached.h) {
              enc.copyTextureToTexture({ texture: srcCached.depthTex }, { texture: dstCached.depthTex }, [srcCached.w, srcCached.h, 1]);
              copiedDepthRts.add(dstRt.passSlot);
              if (dstRt.depthTexSlot !== 0) depthMap.set(dstRt.depthTexSlot, { view: dstCached.depthView, viewId: dstCached.depthViewId });
            }
          }
        }
        if (has3dP1) {
          const rp3p1 = beginPass(enc, entry.colorView, rtColorCleared ? "load" : "clear", rtClr, entry.depthView, rtDepthCleared ? "load" : "clear", rt.width, rt.height);
          emit3dList(rp3p1, rtPipes, rt.passSlot, false, 1);
          if (hasOv2d && !ovNeedsSplit) { resetEmitCur(); emit2dAndPfx(rp3p1, rtPipes, rt.passSlot, rt.width, rt.height, true, false, emitCur, "depth32float"); ovDone = true; }
          rp3p1.end();
          rtColorCleared = rtDepthCleared = true;
        }
        if (rt.depthTexSlot !== 0) depthMap.set(rt.depthTexSlot, { view: entry.depthView, viewId: entry.depthViewId });
        if (hasOv2d && !ovDone) { run2dPass(srcCached.colorTex, entry.colorView, rtColorFmt, rtColorCleared ? "load" : "clear", rtColorCleared ? null : rtClr, rtPipes, rt.passSlot, rt.width, rt.height, true, rt.physSlot, rt.preserveDepth); rtColorCleared = true; }
        if (!rtColorCleared && rt.texSlot !== 0) beginPass(enc, entry.colorView, "clear", rtClr, null, "load", rt.width, rt.height).end();
        if (rt.texSlot !== 0) texMap.set(rt.texSlot, entry.ent);
      }

      // 3. Main pass: merge into a single render pass when no stencil/screen-grab splits are needed.
      const mainPipes = getPipesForFormat(format, "depth24plus");
      const targetTex = ctx.getCurrentTexture();
      const targetView = targetTex.createView();
      const mf = rtFlags[0];
      const mainHasBg = (mf & 1) !== 0;
      const mainHasOv = (mf & 32) !== 0;
      const mainHasSky = (ex.hasSkybox & 1) !== 0 && (ex.hasSkybox >>> 8) === 0;
      const mainHas3d = (mf & (8 | 16)) !== 0 || mainHasSky;
      const mainSplit = (mf & (2 | 4 | 64 | 128)) !== 0;
      const mainClr = unpackClear(d.clearRgba, clearVal);
      if (mainHas3d && !mainSplit) {
        const rpMain = beginPass(enc, targetView, "clear", mainClr, depthView, "clear", curW, curH);
        if (mainHasBg) { resetEmitCur(); emit2dAndPfx(rpMain, mainPipes, 0, curW, curH, false, false, emitCur, "depth24plus"); setSc(rpMain, 0, 0, curW, curH); }
        emit3dList(rpMain, mainPipes, 0, mainHasSky);
        if (mainHasOv) { resetEmitCur(); emit2dAndPfx(rpMain, mainPipes, 0, curW, curH, true, false, emitCur, "depth24plus"); }
        rpMain.end();
      } else if (!mainHas3d) {
        if (mainHasBg && mainHasOv && !mainSplit) {
          const rpMain = beginPass(enc, targetView, "clear", mainClr, null, "load", curW, curH);
          resetEmitCur(); emit2dAndPfx(rpMain, mainPipes, 0, curW, curH, false, false, emitCur);
          resetEmitCur(); emit2dAndPfx(rpMain, mainPipes, 0, curW, curH, true, false, emitCur);
          rpMain.end();
        } else {
          let mainCleared = false;
          if (mainHasBg) { run2dPass(targetTex, targetView, format, "clear", mainClr, mainPipes, 0, curW, curH, false); mainCleared = true; }
          if (mainHasOv) { run2dPass(targetTex, targetView, format, mainCleared ? "load" : "clear", mainCleared ? null : mainClr, mainPipes, 0, curW, curH, true); mainCleared = true; }
          if (!mainCleared) beginPass(enc, targetView, "clear", mainClr, null, "load", curW, curH).end();
        }
      } else {
        let mainCleared = false;
        if (mainHasBg) { run2dPass(targetTex, targetView, format, "clear", mainClr, mainPipes, 0, curW, curH, false); mainCleared = true; }
        const passMain3d = beginPass(enc, targetView, mainCleared ? "load" : "clear", mainClr, depthView, "clear", curW, curH);
        emit3dList(passMain3d, mainPipes, 0, mainHasSky);
        passMain3d.end();
        if (mainHasOv) run2dPass(targetTex, targetView, format, "load", null, mainPipes, 0, curW, curH, true);
      }

      device.queue.submit([enc.finish()]);
      tb3VertCount = 0;
      skinSd3Map.clear();
      skinD3xMap.clear();
      hasExt3dPending = false;
      ext3dPalCount = 0;
      ext3dDrawIdx = null;
      return { d, ex };
  };
  const syncCompressedTextures = (descs, bytes) => {
    if (lost || disposed) return;
    const gpuFmts = ["rgba8unorm", "rgba8unorm-srgb", "bc3-rgba-unorm", "bc3-rgba-unorm-srgb", "bc7-rgba-unorm", "bc7-rgba-unorm-srgb", "astc-4x4-unorm", "astc-4x4-unorm-srgb"];
    syncSeen.clear(); const seen = syncSeen;
    let invalidated = false;
    for (const cd of descs || []) {
      if (!cd.slot || cd.fmt > 7 || (compressedTexMask & (1 << cd.fmt)) === 0) continue;
      if (cd.width < 1 || cd.height < 1 || cd.width > 8192 || cd.height > 8192 || cd.mipCount < 1 || cd.mipCount > 16) continue;
      let maxMips = 1, maxDim = Math.max(cd.width, cd.height);
      while (maxDim > 1) { maxDim >>>= 1; maxMips += 1; }
      if (cd.mipCount > maxMips) continue;
      if (cd.byteOffset + cd.byteLen > bytes.byteLength) continue;
      const isBlk = cd.fmt >= 2;
      if (isBlk && ((cd.width & 3) !== 0 || (cd.height & 3) !== 0)) continue;
      const mips = [];
      let pCur = cd.byteOffset;
      for (let lv = 0; lv < cd.mipCount; lv++) {
        const mw = Math.max(1, cd.width >>> lv), mh = Math.max(1, cd.height >>> lv);
        const bx = isBlk ? Math.ceil(mw / 4) : mw, by = isBlk ? Math.ceil(mh / 4) : mh;
        const bpr = isBlk ? bx * 16 : mw * 4, sz = bpr * by;
        if (pCur + sz > cd.byteOffset + cd.byteLen) break;
        mips.push([pCur, sz, bpr, by, isBlk ? bx * 4 : mw, isBlk ? by * 4 : mh]);
        pCur += sz;
      }
      const validMips = mips.length;
      if (validMips < cd.mipCount) console.warn(`[fletch] compressed slot ${cd.slot} truncated (${validMips}/${cd.mipCount})`);
      let cached = texCache.get(cd.slot);
      if (!validMips) { if (cached) { cached.tex.destroy(); texCache.delete(cd.slot); invalidated = true; } continue; }
      seen.add(cd.slot);
      const [h1, h2] = hashRgbaWords(bytes, cd.byteOffset, cd.byteLen);
      const cAniso = ((cd.pad || 0) >>> 2) & 7;
      const same = cached?.isCompressed && cached.w === cd.width && cached.h === cd.height && cached.fmt === cd.fmt && (cached.mipCount || 1) === validMips;
      if (same && cached.byteLen === cd.byteLen && cached.h1 === h1 && cached.h2 === h2) { cached.aniso = cAniso; continue; }
      if (!same) {
        if (cached) { cached.tex.destroy(); invalidated = true; }
        const t = device.createTexture({ size: [cd.width, cd.height], mipLevelCount: validMips, format: gpuFmts[cd.fmt], usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST });
        const tv = t.createView();
        cached = { tex: t, view: tv, w: cd.width, h: cd.height, fmt: cd.fmt, mipCount: validMips, byteLen: cd.byteLen, h1, h2, aniso: cAniso, isCompressed: true, ent: makeTexEntries(tv) };
        texCache.set(cd.slot, cached);
      } else { cached.aniso = cAniso; cached.byteLen = cd.byteLen; cached.h1 = h1; cached.h2 = h2; }
      for (let lv = 0; lv < validMips; lv++) {
        const [off, sz, bpr, by, cw, ch] = mips[lv];
        device.queue.writeTexture({ texture: cached.tex, mipLevel: lv }, bytes.subarray(off, off + sz), { bytesPerRow: bpr, rowsPerImage: by }, [cw, ch]);
      }
    }
    for (const [slot, cached] of texCache.entries()) {
      if (cached.isCompressed && !seen.has(slot)) {
        cached.tex.destroy();
        texCache.delete(slot);
        invalidated = true;
      }
    }
    if (invalidated) {
      clearAllBgCaches();
    }
  };
  const resize = (newW, newH, dpr = 1) => {
    const scale = (Number.isFinite(dpr) && dpr > 0) ? dpr : 1;
    const pw = Math.max(1, Math.min(8192, Math.round(Number.isFinite(newW) ? newW * scale : curW)));
    const ph = Math.max(1, Math.min(8192, Math.round(Number.isFinite(newH) ? newH * scale : curH)));
    if (lost || disposed) return { width: curW, height: curH };
    if (pw === curW && ph === curH && canvas.width === pw && canvas.height === ph) return { width: curW, height: curH };
    curW = pw;
    curH = ph;
    canvas.width = pw;
    canvas.height = ph;
    ctx.configure({ device, format, alphaMode: "opaque", usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.COPY_SRC });
    depthTex.destroy();
    depthTex = device.createTexture({ size: [curW, curH], format: "depth24plus", usage: GPUTextureUsage.RENDER_ATTACHMENT });
    depthView = depthTex.createView();
    const mainSt = stencilCache.get(0);
    if (mainSt) { mainSt.tex.destroy(); stencilCache.delete(0); }
    const mainSg = screenGrabCache.get(0);
    if (mainSg) { mainSg.tex.destroy(); screenGrabCache.delete(0); }
    c2dBgCache.clear();
    return { width: curW, height: curH };
  };
  return {
    name: "webgpu",
    isLost: () => lost,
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
    renderPrepared: renderPreparedGpu,
    render(e, s, tick) {
      if (!callM15Scene(e, s, curW, curH, tick)) return null;
      return renderPreparedGpu(e, s);
    },
    dispose() {
      disposed = true;
      lost = true;
      device.removeEventListener?.("uncapturederror", reportErr);
      clearAllBgCaches();
      c2dShaderCache.clear();
      for (const m of meshCache.values()) { m.vbuf.destroy(); m.ibuf.destroy(); if (m.tbuf) m.tbuf.destroy(); if (m.sbuf) m.sbuf.destroy(); }
      meshCache.clear();
      for (const c of texCache.values()) c.tex.destroy();
      texCache.clear();
      for (const c of rtCache.values()) { c.colorTex.destroy(); c.depthTex.destroy(); }
      rtCache.clear();
      for (const sc of stencilCache.values()) sc.tex.destroy();
      stencilCache.clear();
      for (const sg of screenGrabCache.values()) sg.tex.destroy();
      screenGrabCache.clear();
      vb3.destroy(); ib3.destroy(); tb3.destroy(); if (fallbackTangBuf) fallbackTangBuf.destroy(); instBuf.destroy(); ub3.destroy(); ubBones.destroy();
      vb2.destroy(); ib2.destroy(); ub2.destroy();
      vbC2d.destroy(); vbUnitQuad.destroy(); vbC2dQuads.destroy(); ubC2dFrame.destroy(); ubC2dParams.destroy();
      c3dShaderCache.clear(); c3dTexBgCache.clear(); c3dShBgCache.clear();
      ubEnv.destroy(); ubEnvNoTex.destroy(); ubEnvC1.destroy(); ubEnvC3d.destroy(); ubExt3d.destroy();
      ubC3dScene.destroy(); ubC3dParams.destroy();
      ubSky.destroy(); vbPfx.destroy(); ubPfx.destroy();
      depthTex.destroy(); dummyShadow.destroy(); if (shadowTex) shadowTex.destroy();
      whiteTex.destroy();
      device.destroy();
    },
  };
  } catch (err) {
    disposed = true; lost = true;
    try { device.removeEventListener?.("uncapturederror", reportErr); } catch {}
    try { device.destroy(); } catch {}
    throw err;
  }
}

const GL2_SHARED = {
  M15_BONES_BYTES, M15_C2D_DRAW_BYTES, M15_C3D_DRAW_BYTES,
  M15_C3D_HEADER_BYTES, M15_C3D_SCENE_BYTES, M15_DEFAULT_LIMITS,
  M15_EXT3D_BYTES, M15_MAX_I2, M15_MAX_I3, M15_MAX_INST, M15_MAX_PFX,
  M15_MAX_RTD, M15_MAX_V2, M15_MAX_V3, UNIFORMS_3D_BYTES,
  callM15Scene, clampScissor, hashRgbaWords, inRange,
  makeIdentitySkinPalette, makeMemViews, packSkinVertBytes,
  readM15D2Ex, readM15D3Ex, readM15ExtHdr, readM15PostFx, readM15RtDescs,
  readSceneHdr, spliceGlslSkinned, unpackClear, validTexDims,
};

let wgslModPromise = null;
const loadWgsl = () => (wgslModPromise || (wgslModPromise = import("./wgsl.mjs")));
let webgl2ModPromise = null;
const loadWebGl2 = () => (webgl2ModPromise || (webgl2ModPromise = import("./webgl2.mjs")));

export async function createM15WebRenderer({
  canvas,
  width = 640,
  height = 480,
  preferredBackend = "auto",
  allowSoftwareAdapter = false,
  fallbackOnLost = true,
  rebuildOnContextRestored = true,
  onFallback = null,
  onDeviceLost = null,
  onUncapturedError = null,
  onContextLost = null,
  onContextRestored = null,
}) {
  let activeCanvas = canvas;
  let curW = Math.max(1, Math.min(8192, Math.round(width || 1)));
  let curH = Math.max(1, Math.min(8192, Math.round(height || 1)));
  let disposed = false;
  let active = null;
  activeCanvas.width = curW;
  activeCanvas.height = curH;
  let glMod = null, initDone = false, earlyLost = null, glFallbackTried = false;
  const safeCall = (fn, arg) => { if (typeof fn === "function") try { fn(arg); } catch {} };
  const tryCreateGl = (c) => { try { return glMod.createM15WebGl2Backend(c, curW, curH, glOpts, GL2_SHARED); } catch { return null; } };
  const handleContextRestored = (ev) => {
    let ok = true;
    if (rebuildOnContextRestored && !disposed && active?.name === "webgl2" && glMod) {
      try { active.dispose(); } catch {}
      const rebuilt = tryCreateGl(activeCanvas);
      if (rebuilt) active = rebuilt;
      else { ok = false; safeCall(onDeviceLost, { reason: "webglcontextrestored-failed", message: "WebGL2 recreate failed" }); }
    }
    if (!disposed && ok) safeCall(onContextRestored, ev);
  };
  const glOpts = {
    onContextLost: (e) => safeCall(onContextLost, e),
    onContextRestored: handleContextRestored,
    onDeviceLost: (i) => safeCall(onDeviceLost, i),
  };
  const handleGpuLost = async (info) => {
    if (!initDone) { earlyLost = info || { reason: "lost", message: "" }; return; }
    if (!disposed && preferredBackend === "auto" && fallbackOnLost && active?.name === "webgpu") {
      const prevCanvas = activeCanvas;
      glFallbackTried = true;
      try { active.dispose(); } catch {}
      try { glMod = await loadWebGl2(); } catch { glMod = null; }
      if (!disposed && glMod) {
        let glBackend = tryCreateGl(activeCanvas);
        if (!glBackend && activeCanvas.parentNode && typeof document?.createElement === "function") {
          const nc = document.createElement("canvas");
          nc.id = activeCanvas.id; nc.className = activeCanvas.className; nc.style.cssText = activeCanvas.style.cssText;
          nc.width = curW; nc.height = curH; nc.tabIndex = activeCanvas.tabIndex;
          if (activeCanvas.ariaLabel) nc.ariaLabel = activeCanvas.ariaLabel;
          glBackend = tryCreateGl(nc);
          if (glBackend) {
            try { activeCanvas.parentNode.replaceChild(nc, activeCanvas); activeCanvas = nc; }
            catch { try { glBackend.dispose(); } catch {} glBackend = null; }
          }
        }
        if (glBackend) {
          active = glBackend;
          safeCall(onFallback, { backend: "webgl2", canvas: activeCanvas, previousCanvas: prevCanvas, info });
          return;
        }
      }
    }
    if (!disposed) safeCall(onDeviceLost, info);
  };
  if (preferredBackend === "auto" || preferredBackend === "webgpu") {
    active = await createM15WebGpuBackend(activeCanvas, curW, curH, { allowSoftwareAdapter, onDeviceLost: handleGpuLost, onUncapturedError });
    initDone = true;
    if (active && (earlyLost || active.isLost?.())) {
      const info = earlyLost || { reason: "lost", message: "WebGPU device lost during init" };
      earlyLost = null;
      await handleGpuLost(info);
      if (active?.name === "webgpu" && active.isLost?.()) {
        if (!glFallbackTried) {
          try { active.dispose(); } catch {}
        }
        active = null;
        if (preferredBackend === "webgpu") throw new Error("WebGPU device lost during init");
      }
    }
    if (!active && preferredBackend === "webgpu") throw new Error("WebGPU requested but unavailable for M15");
  }
  initDone = true;
  if (!active && !glFallbackTried && (preferredBackend === "auto" || preferredBackend === "webgl2")) {
    glMod = await loadWebGl2();
    active = glMod.createM15WebGl2Backend(activeCanvas, curW, curH, glOpts, GL2_SHARED);
    if (!active && preferredBackend === "webgl2") throw new Error("WebGL2 requested but unavailable for M15");
  }
  if (!active) throw new Error("neither WebGPU nor WebGL2 available for M15");
  return {
    get name() { return active.name; },
    get backend() { return active.name; },
    get canvas() { return activeCanvas; },
    get compressedTexMask() { return active.compressedTexMask || 3; },
    isLost: () => (active.isLost ? active.isLost() : false),
    resize(newW, newH, dpr = 1) {
      const out = active.resize ? active.resize(newW, newH, dpr) : { width: curW, height: curH };
      curW = out.width; curH = out.height; return out;
    },
    syncMeshes: (...a) => active.syncMeshes(...a),
    syncCompressedTextures: (...a) => active.syncCompressedTextures(...a),
    setExt3D: (...a) => active.setExt3D(...a),
    setExt3DPalette: (...a) => active.setExt3DPalette(...a),
    syncShaders3D: (...a) => active.syncShaders3D(...a),
    syncShaders2D: (...a) => active.syncShaders2D(...a),
    syncTangents3D: (...a) => active.syncTangents3D(...a),
    syncSkins3D: (...a) => active.syncSkins3D(...a),
    renderPrepared: (...a) => active.renderPrepared(...a),
    render: (...a) => active.render(...a),
    dispose() { if (disposed) return; disposed = true; active.dispose(); },
  };
}

