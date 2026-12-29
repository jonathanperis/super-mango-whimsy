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

function unpackClear(c) {
  return {
    r: (c & 255) / 255,
    g: ((c >>> 8) & 255) / 255,
    b: ((c >>> 16) & 255) / 255,
    a: ((c >>> 24) & 255) / 255,
  };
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
    const u32 = new Uint32Array(u8.buffer, u8.byteOffset + byteOff, byteLen >>> 2);
    for (let i = 0; i < u32.length; i++) {
      const v = u32[i] | 0;
      h1 = Math.imul(h1 ^ v, 0x01000193) | 0;
      h2 = Math.imul(h2 ^ ((v << 13) | (v >>> 19)), 0x85ebca6b) | 0;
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

function createCanvas2dBackend(canvas, width, height, e) {
  const ctx = canvas.getContext("2d");
  const byteLen = width * height * 4;
  let fbPtr = e.blood_alloc(byteLen, 16) >>> 0;
  if (!fbPtr) throw new Error("blood_alloc failed for framebuffer");
  return {
    name: "canvas2d",
    render(_e, _p, tick) {
      e.fletch_web_render_demo_rgba(width, height, tick >>> 0, fbPtr, byteLen);
      const view = new Uint8ClampedArray(e.memory.buffer, fbPtr, byteLen);
      ctx.putImageData(new ImageData(new Uint8ClampedArray(view), width, height), 0, 0);
    },
    dispose() {
      if (fbPtr) { e.blood_free(fbPtr, byteLen); fbPtr = 0; }
    },
  };
}

export function createAudioStreamer(getAudioCtx, renderInterleavedFn, fallbackFn, onAudioStop = null) {
  let node = null;
  let loadedCtx = null;
  let loadingCtx = null;
  let loadPromise = null;
  let startPromise = null;
  let active = false;
  let disposed = false;
  let epoch = 0;
  let activeRate = 48000;
  let consecutiveErrors = 0;
  const chunkFrames = 1024;

  let fellBack = false;
  let activeFallbackRate = 48000;
  let activeCtxRef = null;
  let stateListenerCtx = null;
  let stateResuming = false;
  let stateResumeAttempts = 0;
  function onCtxStateChange() {
    if (!active || disposed || !stateListenerCtx) return;
    if (stateListenerCtx.state === "running") {
      stateResumeAttempts = 0;
      return;
    }
    if ((stateListenerCtx.state === "suspended" || stateListenerCtx.state === "interrupted") &&
        typeof stateListenerCtx.resume === "function" &&
        !stateResuming &&
        stateResumeAttempts < 3) {
      stateResuming = true;
      stateResumeAttempts += 1;
      try {
        const p = stateListenerCtx.resume();
        if (p && typeof p.then === "function") {
          p.then(() => { stateResumeAttempts = 0; }, () => {}).finally(() => { stateResuming = false; });
        } else {
          stateResuming = false;
        }
      } catch {
        stateResuming = false;
      }
    }
  }
  function detachStateListener() {
    if (stateListenerCtx && typeof stateListenerCtx.removeEventListener === "function") {
      try { stateListenerCtx.removeEventListener("statechange", onCtxStateChange); } catch {}
    }
    stateListenerCtx = null;
    stateResuming = false;
    stateResumeAttempts = 0;
  }
  function stop(isDispose = false) {
    epoch += 1;
    active = false;
    consecutiveErrors = 0;
    detachStateListener();
    if (isDispose) disposed = true;
    startPromise = null;
    if (node) {
      const old = node;
      node = null;
      old.port.onmessage = null;
      old.onprocessorerror = null;
      try { old.port.postMessage({ type: "stop" }); } catch {}
      try { old.disconnect(); } catch {}
    }
    if (isDispose) {
      activeCtxRef = null;
      loadedCtx = null;
      loadingCtx = null;
      loadPromise = null;
    } else if (typeof onAudioStop === "function") {
      try { onAudioStop(); } catch (err) { console.warn("[fletch] onAudioStop failed:", err); }
    }
  }
  function triggerFallback(rateHint) {
    if (fellBack || disposed) return;
    if (activeCtxRef && activeCtxRef.state === "closed") return;
    fellBack = true;
    try {
      fallbackFn(Math.round(rateHint || activeFallbackRate || 48000));
    } catch (err) {
      console.warn("[fletch] audio fallback failed:", err);
    }
  }

  function pushChunk(sampleRate) {
    if (!node || !active || disposed) return false;
    let interleaved = null;
    try {
      interleaved = renderInterleavedFn(chunkFrames, sampleRate);
    } catch {
      consecutiveErrors += 1;
      if (consecutiveErrors >= 4) { const r = activeRate; stop(false); triggerFallback(r); return false; }
      try { node.port.postMessage({ type: "nack" }); } catch {
        const r = activeRate; stop(false); triggerFallback(r); return false;
      }
      return false;
    }
    if (!interleaved || interleaved.length < chunkFrames * 2) {
      consecutiveErrors += 1;
      if (consecutiveErrors >= 4) { const r = activeRate; stop(false); triggerFallback(r); return false; }
      try { node.port.postMessage({ type: "nack" }); } catch {
        const r = activeRate; stop(false); triggerFallback(r); return false;
      }
      return false;
    }
    consecutiveErrors = 0;
    const left = new Float32Array(chunkFrames);
    const right = new Float32Array(chunkFrames);
    for (let i = 0; i < chunkFrames; i++) {
      left[i] = interleaved[i * 2];
      right[i] = interleaved[i * 2 + 1];
    }
    try {
      node.port.postMessage({ type: "push", left, right }, [left.buffer, right.buffer]);
      return true;
    } catch {
      // Clear worklet needPending latch immediately via stop+fallback so audio never stalls silent (B01).
      const r = activeRate;
      stop(false);
      triggerFallback(r);
      return false;
    }
  }

  function ensureModule(ctx) {
    if (loadedCtx === ctx) return Promise.resolve();
    if (loadPromise && loadingCtx === ctx) return loadPromise;
    loadingCtx = ctx;
    const p = ctx.audioWorklet
      .addModule(new URL("./audio_worklet.js", import.meta.url).href)
      .then(() => { if (!disposed) loadedCtx = ctx; })
      .finally(() => {
        if (loadPromise === p) {
          loadPromise = null;
          loadingCtx = null;
        }
      });
    loadPromise = p;
    return p;
  }

  return {
    isStreaming: () => active,
    start(sampleRate = 48000) {
      if (disposed) return Promise.resolve(false);
      if (active) return Promise.resolve(true);
      if (startPromise) return startPromise;
      const myEpoch = ++epoch;
      consecutiveErrors = 0;
      fellBack = false;
      let run = null;
      run = (async () => {
        try {
          const ctx = getAudioCtx(sampleRate);
          activeCtxRef = ctx;
          if (!ctx || ctx.state === "closed") return false;
          if ((ctx.state === "suspended" || ctx.state === "interrupted") && typeof ctx.resume === "function") {
            await ctx.resume();
          }
          if (myEpoch !== epoch || disposed || ctx.state === "closed") return false;
          if (!ctx.audioWorklet || typeof AudioWorkletNode !== "function") {
            triggerFallback(ctx.sampleRate || sampleRate);
            return false;
          }
          try {
            await ensureModule(ctx);
          } catch {
            if (myEpoch === epoch && !disposed && ctx.state !== "closed") {
              triggerFallback(ctx.sampleRate || sampleRate);
            }
            return false;
          }
          if (myEpoch !== epoch || disposed || ctx.state === "closed") return false;
          let created = null;
          try {
            created = new AudioWorkletNode(ctx, "fletch-audio-processor", {
              numberOfInputs: 0,
              numberOfOutputs: 1,
              outputChannelCount: [2],
            });
          } catch {
            if (myEpoch === epoch && !disposed && ctx.state !== "closed") {
              triggerFallback(ctx.sampleRate || sampleRate);
            }
            return false;
          }
          if (myEpoch !== epoch || disposed || ctx.state === "closed") {
            try { created.port.postMessage({ type: "stop" }); } catch {}
            try { created.disconnect(); } catch {}
            return false;
          }
          activeRate = Math.round(ctx.sampleRate || sampleRate);
          activeFallbackRate = activeRate;
          created.onprocessorerror = () => {
            if (myEpoch !== epoch || disposed) return;
            const r = activeRate;
            stop(false);
            triggerFallback(r);
          };
          node = created;
          active = true;
          if (typeof ctx.addEventListener === "function") {
            detachStateListener();
            stateListenerCtx = ctx;
            try { ctx.addEventListener("statechange", onCtxStateChange); } catch { stateListenerCtx = null; }
          }
          node.port.onmessage = (ev) => {
            if (ev.data && ev.data.type === "need" && active && !disposed) {
              pushChunk(activeRate);
            }
          };
          try {
            node.connect(ctx.destination);
            if (!pushChunk(activeRate) || !pushChunk(activeRate) || !active) {
              if (active) { const r = activeRate; stop(false); triggerFallback(r); }
              return false;
            }
          } catch {
            const r = activeRate;
            stop(false);
            triggerFallback(r);
            return false;
          }
          return true;
        } finally {
          if (startPromise === run) startPromise = null;
        }
      })();
      startPromise = run;
      return run;
    },
    stop,
  };
}

export async function mountFletchWeb({
  wasmUrl,
  canvas,
  width = 320,
  height = 240,
  preferredBackend = "auto",
  onFrame = null,
  onAudioStop = null,
}) {
  const res = await fetch(wasmUrl);
  if (!res.ok) throw new Error(`fetch ${wasmUrl} failed (${res.status})`);
  const { instance } = await WebAssembly.instantiate(await res.arrayBuffer(), {});
  const e = instance.exports;
  if (typeof e.__wasm_call_ctors === "function") e.__wasm_call_ctors();
  canvas.width = width;
  canvas.height = height;
  let backend = null;
  let m15Scratch = null;
  let inputCtl = null;
  if (preferredBackend !== "canvas2d") {
    try {
      m15Scratch = allocM15Scratch(e);
      backend = await createM15WebRenderer({ canvas, width, height, preferredBackend, onFallback: (ev) => { if (ev?.canvas) inputCtl?.rebindCanvas(ev.canvas); } });
    } catch (err) {
      if (m15Scratch) { freeM15Scratch(e, m15Scratch); m15Scratch = null; }
      if (preferredBackend !== "auto") throw err;
    }
  }
  if (!backend && (preferredBackend === "auto" || preferredBackend === "canvas2d")) {
    backend = createCanvas2dBackend(canvas, width, height, e);
  }
  if (!backend) throw new Error(`requested backend "${preferredBackend}" unavailable`);
  inputCtl = attachWebInputListeners(backend.canvas || canvas);
  let tick = 0, rafId = 0, audioCtx = null, disposed = false, tonePhase = 0;
  let tonePtr = 0, toneCap = 0;
  const step = () => {
    if (disposed) return;
    inputCtl.pollGamepads();
    if (m15Scratch) backend.render(e, m15Scratch, tick >>> 0);
    else backend.render(e, null, tick >>> 0);
    if (disposed) return;
    if (onFrame) onFrame(tick >>> 0);
    tick = (tick + 1) >>> 0;
    rafId = requestAnimationFrame(step);
  };
  const mixTone = (frames = 4096, sr = 48000, freq = 440, cont = false) => {
    if (disposed) return null;
    const floats = frames * 2, bytes = floats * 4;
    if (bytes > toneCap) {
      if (tonePtr) e.blood_free(tonePtr, toneCap);
      tonePtr = e.blood_alloc(bytes, 16) >>> 0;
      toneCap = tonePtr ? bytes : 0;
    }
    if (!tonePtr) throw new Error("blood_alloc failed for PCM buffer");
    if (cont && typeof e.fletch_web_mix_sine_stereo_phase === "function") {
      tonePhase = e.fletch_web_mix_sine_stereo_phase(sr, freq, tonePhase, tonePtr, floats);
    } else {
      e.fletch_web_mix_sine_stereo(sr, freq, tonePtr, floats);
    }
    return new Float32Array(e.memory.buffer, tonePtr, floats).slice();
  };
  const playTestTone = (freq = 440, sr = 48000, frames = 4800) => {
    if (disposed) return;
    if (!audioCtx) audioCtx = new AudioContext({ sampleRate: sr });
    const pcm = mixTone(frames, sr, freq, false);
    if (!pcm) return;
    const buf = audioCtx.createBuffer(2, frames, sr);
    const l = buf.getChannelData(0), r = buf.getChannelData(1);
    for (let i = 0; i < frames; i++) { l[i] = pcm[i * 2]; r[i] = pcm[i * 2 + 1]; }
    const src = audioCtx.createBufferSource();
    src.buffer = buf; src.connect(audioCtx.destination); src.start();
  };
  const audioStreamer = createAudioStreamer(
    (sr) => (audioCtx || (audioCtx = new AudioContext({ sampleRate: sr }))),
    (frames, sr) => mixTone(frames, sr, 440, true),
    (sr) => playTestTone(440, sr, 4800),
    onAudioStop,
  );
  const dispose = () => {
    if (disposed) return;
    disposed = true;
    cancelAnimationFrame(rafId);
    audioStreamer.stop(true);
    inputCtl.dispose();
    if (tonePtr) { e.blood_free(tonePtr, toneCap); tonePtr = 0; toneCap = 0; }
    backend.dispose();
    if (m15Scratch) freeM15Scratch(e, m15Scratch);
    if (audioCtx) { try { Promise.resolve(audioCtx.close()).catch(() => {}); } catch {} audioCtx = null; }
  };
  try { step(); } catch (err) { dispose(); throw err; }
  return {
    backend: backend.name,
    input: inputCtl.state,
    playTestTone,
    startAudioStream: (sr = 48000) => audioStreamer.start(sr),
    stopAudioStream: () => { tonePhase = 0; audioStreamer.stop(); },
    isAudioStreaming: () => audioStreamer.isStreaming(),
    dispose,
  };
}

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
const M15_MAX_RTD = 16;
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
      if (iv >= 1) out[k] = k === "maxRtd" ? Math.min(64, iv) : iv;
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

export function readM15Ext3D(memory, ptr) {
  return new Uint8Array(memory.buffer, ptr, M15_EXT3D_BYTES).slice();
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

export function readM15Shader3DDraws(memory, ptr, count) {
  const n = count >>> 0;
  return new Uint8Array(memory.buffer, ptr, n * M15_C3D_DRAW_BYTES).slice();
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

export function readM15Shader2DDraws(memory, ptr, count) {
  const n = count >>> 0;
  return new Uint8Array(memory.buffer, ptr, n * M15_C2D_DRAW_BYTES).slice();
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
      o = { rtSlot: 0, texSlot: 0, width: 0, height: 0, clearRgba: 0, samples: 0, passOrder: 0, depthTexSlot: 0, hdr: false, copyDepthFromRt: 0, copyColorFromRt: 0 };
      out[i] = o;
    }
    o.rtSlot = u[b]; o.texSlot = u[b + 1]; o.width = u[b + 2]; o.height = u[b + 3];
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

function clampScissor(x, y, w, h, vpW, vpH) {
  const x0 = Math.max(0, Math.min(vpW, x));
  const y0 = Math.max(0, Math.min(vpH, y));
  const x1 = Math.max(0, Math.min(vpW, x + w));
  const y1 = Math.max(0, Math.min(vpH, y + h));
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}

function decodeBlend2d(flags) {
  return ((flags >>> 3) & 3) | ((flags & 64) !== 0 ? 4 : 0);
}

async function createM15WebGpuBackend(canvas, width, height, opts = {}) {
  if (!navigator.gpu) return null;
  let curW = Math.max(1, Math.min(8192, Math.round(width || 1)));
  let curH = Math.max(1, Math.min(8192, Math.round(height || 1)));
  const adapter = await navigator.gpu.requestAdapter();
  if (!adapter || (!opts?.allowSoftwareAdapter && isSoftwareWebGpuAdapter(adapter))) return null;
  const reqFeatures = [];
  const hasBc = adapter.features && adapter.features.has("texture-compression-bc");
  const hasAstc = adapter.features && adapter.features.has("texture-compression-astc");
  if (hasBc) reqFeatures.push("texture-compression-bc");
  if (hasAstc) reqFeatures.push("texture-compression-astc");
  const [device, wgsl] = await Promise.all([
    adapter.requestDevice(reqFeatures.length ? { requiredFeatures: reqFeatures } : undefined),
    loadWgsl(),
  ]);
  let lost = false;
  let disposed = false;
  device.lost?.then?.((info) => {
    lost = true;
    if (!disposed && typeof opts?.onDeviceLost === "function") opts.onDeviceLost(info);
  });
  device.addEventListener?.("uncapturederror", (ev) => {
    if (!disposed && typeof opts?.onUncapturedError === "function") opts.onUncapturedError(ev);
  });
  const compressedTexMask = 3 | (hasBc ? (1 << 2) | (1 << 3) | (1 << 4) | (1 << 5) : 0) | (hasAstc ? (1 << 6) | (1 << 7) : 0);
  const ctx = canvas.getContext("webgpu");
  if (!ctx) { disposed = true; lost = true; device.destroy(); return null; }
  const format = navigator.gpu.getPreferredCanvasFormat();
  ctx.configure({ device, format, alphaMode: "opaque", usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.COPY_SRC });

  const modShadow = device.createShaderModule({ code: wgsl.WGSL_M15_SHADOW });
  const modShadowSkin = device.createShaderModule({ code: wgsl.WGSL_M15_SHADOW_SKIN });
  const mod3 = device.createShaderModule({ code: wgsl.WGSL_M15_3D });
  const modSky = device.createShaderModule({ code: wgsl.WGSL_M15_SKYBOX });
  const mod2 = device.createShaderModule({ code: wgsl.WGSL_2D });
  const modPfx = device.createShaderModule({ code: wgsl.WGSL_M15_POSTFX });
  const { M15_WEBGPU_BLENDS, webgpuColorTarget2d, webgpuDepthStencil2d, buildMipLevelRgba } = wgsl;
  const layouts = wgsl.createM15WebGpuLayouts(device, {
    UNIFORMS_3D_BYTES, M15_ENV_BYTES, M15_EXT3D_BYTES,
    M15_C3D_SCENE_BYTES, M15_C3D_PARAMS_BYTES, M15_BONES_BYTES, M15_SKY_BYTES,
  });
  const {
    v3Layout, instLayout, tangLayout, skinLayout, c2dVLayout, c2dQuadVLayout,
    gpuDepthCmps, gpuCullModes, mkBg,
    bglShadow, bglU3, bglPfxTex, bglTex3, bglEnv, bglC3dU, bglC3dTex, bglC3dSh, bglBones, bglSky, bgl2, bglPfxU, bglC2d,
    c3dPipeLayout, c3dSkinPipeLayout, c2dPipeLayout,
  } = layouts;
  const c3dDynPipeCache = new Map();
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
  let bonesBg = device.createBindGroup({ layout: bglBones, entries: [{ binding: 0, resource: { buffer: ubBones, offset: 0, size: M15_BONES_BYTES } }] });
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
  const rebuildEnvBgs = (sv) => {
    envBg = mkBg(bglEnv, [{ buffer: ubEnv, size: M15_ENV_BYTES }, sv, { buffer: ubExt3d, offset: 0, size: M15_EXT3D_BYTES }]);
    envBgNoTex = mkBg(bglEnv, [{ buffer: ubEnvNoTex, size: M15_ENV_BYTES }, sv, { buffer: ubExt3d, offset: 0, size: M15_EXT3D_BYTES }]);
  };
  const c3dShBgCache = new Map();
  let curShadowViewId = 0;
  let shadowViewSeq = 1;
  const getC3dShBg = (shView, shId, sdView, sdId, envView, envId) => {
    const key = `${shId}:${sdId}:${envId}`;
    let bg = c3dShBgCache.get(key);
    if (!bg) {
      bg = device.createBindGroup({
        layout: bglC3dSh,
        entries: [
          { binding: 0, resource: shView },
          { binding: 1, resource: sdView },
          { binding: 2, resource: envView },
          { binding: 3, resource: sampEnv },
        ],
      });
      c3dShBgCache.set(key, bg);
    }
    return bg;
  };
  const shadowBg = device.createBindGroup({ layout: bglShadow, entries: [{ binding: 0, resource: { buffer: ubEnv, size: M15_ENV_BYTES } }] });
  const shadowBg1 = device.createBindGroup({ layout: bglShadow, entries: [{ binding: 0, resource: { buffer: ubEnvC1, size: M15_ENV_BYTES } }] });
  let c3dUBg = null, c3dUBgNoEnv = null;
  const rebuildC3dUBgs = () => {
    const sRes = { buffer: ubC3dScene, offset: 0, size: M15_C3D_SCENE_BYTES };
    const pRes = { buffer: ubC3dParams, offset: 0, size: M15_C3D_PARAMS_BYTES };
    const xRes = { buffer: ubExt3d, offset: 0, size: M15_EXT3D_BYTES };
    c3dUBg = mkBg(bglC3dU, [sRes, pRes, { buffer: ubEnvC3d, size: M15_ENV_BYTES }, xRes]);
    c3dUBgNoEnv = mkBg(bglC3dU, [sRes, pRes, { buffer: ubEnvNoTex, size: M15_ENV_BYTES }, xRes]);
  };
  rebuildC3dUBgs();
  const skyBg = device.createBindGroup({ layout: bglSky, entries: [{ binding: 0, resource: { buffer: ubSky, size: M15_SKY_BYTES } }] });
  let u3Bg = device.createBindGroup({ layout: bglU3, entries: [{ binding: 0, resource: { buffer: ub3, offset: 0, size: UNIFORMS_3D_BYTES } }] });
  let pfxUBg = device.createBindGroup({ layout: bglPfxU, entries: [{ binding: 0, resource: { buffer: ubPfx, offset: 0, size: 64 } }] });

  const sampNear = device.createSampler({ magFilter: "nearest", minFilter: "nearest", mipmapFilter: "nearest", addressModeU: "clamp-to-edge", addressModeV: "clamp-to-edge" });
  const sampLin = device.createSampler({ magFilter: "linear", minFilter: "linear", mipmapFilter: "linear", addressModeU: "clamp-to-edge", addressModeV: "clamp-to-edge" });
  const sampNearRep = device.createSampler({ magFilter: "nearest", minFilter: "nearest", mipmapFilter: "nearest", addressModeU: "repeat", addressModeV: "repeat" });
  const sampLinRep = device.createSampler({ magFilter: "linear", minFilter: "linear", mipmapFilter: "linear", addressModeU: "repeat", addressModeV: "repeat" });
  const sampEnv = device.createSampler({ magFilter: "linear", minFilter: "linear", mipmapFilter: "linear", addressModeU: "repeat", addressModeV: "clamp-to-edge" });
  const samplersByFlag = [sampNear, sampLin, sampNearRep, sampLinRep];
  const gpuAnisoLevels = [1, 2, 4, 8, 16];
  const gpuAnisoSamplers = new Map();
  const getGpuSampler = (sflags, anisoBucket) => {
    const sf = sflags & 3;
    const ab = anisoBucket & 7;
    if (ab === 0) return samplersByFlag[sf];
    const key = `${sf}:${ab}`;
    let s = gpuAnisoSamplers.get(key);
    if (!s) {
      const am = (sf & 2) !== 0 ? "repeat" : "clamp-to-edge";
      const ma = gpuAnisoLevels[Math.min(ab, 4)];
      s = device.createSampler({ magFilter: "linear", minFilter: "linear", mipmapFilter: "linear", addressModeU: am, addressModeV: am, maxAnisotropy: ma });
      gpuAnisoSamplers.set(key, s);
    }
    return s;
  };

  const whiteTex = device.createTexture({ size: [1, 1], format: "rgba8unorm", usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST });
  device.queue.writeTexture({ texture: whiteTex }, new Uint8Array([255, 255, 255, 255]), { bytesPerRow: 4 }, [1, 1]);
  const whiteView = whiteTex.createView();
  let nextViewId = 1;
  const makeTexEntries = (view, viewId = nextViewId++) => ({
    viewId,
    view,
    bg3: device.createBindGroup({
      layout: bglTex3,
      entries: [
        { binding: 0, resource: sampNear },
        { binding: 1, resource: view },
        { binding: 2, resource: whiteView },
        { binding: 3, resource: whiteView },
        { binding: 4, resource: whiteView },
        { binding: 5, resource: sampNear },
        { binding: 6, resource: sampNear },
        { binding: 7, resource: sampNear },
        { binding: 8, resource: whiteView },
        { binding: 9, resource: sampEnv },
      ],
    }),
    bgPfx: device.createBindGroup({
      layout: bglPfxTex,
      entries: [
        { binding: 0, resource: sampLin },
        { binding: 1, resource: view },
        { binding: 2, resource: dummyShadowView },
      ],
    }),

  });
  let whiteEnt = makeTexEntries(whiteView, 0);
  let u3Staging = new Uint8Array(M15_MAX_U3 * M15_U3_STRIDE);
  let vpStaging = new Float32Array(((1 + M15_MAX_RTD) * M15_VP_STRIDE) / 4);
  let pfxVStaging = new Float32Array(M15_MAX_PFX * 6 * 4);
  let pfxUStaging = new Float32Array((M15_MAX_PFX * M15_PFX_STRIDE) / 4);
  const envStaging = new Uint8Array(M15_ENV_BUF_BYTES);
  const envC1Staging = new Uint8Array(M15_ENV_BUF_BYTES);
  const ext3dStaging = new Uint8Array(M15_EXT3D_BUF_BYTES);
  let ext3dPalStaging = new Uint8Array(M15_EXT3D_BYTES);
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
  const pfxTexBgCache = new Map();
  const bg2Cache = new Map();
  const getBg2 = (ent, sf2, aniso2) => {
    const key = `${ent.viewId}:${sf2}:${aniso2}`;
    let bg = bg2Cache.get(key);
    if (!bg) { bg = mkBg(bgl2, [{ buffer: ub2, offset: 0, size: 16 }, getGpuSampler(sf2, aniso2), ent.view]); bg2Cache.set(key, bg); }
    return bg;
  };
  const getTangBuf = (gm, usesT, v3c) => !usesT ? null : (gm ? ((gm.tbuf && gm.tVertCount >= gm.vertCount) ? gm.tbuf : ensureFallbackTang(gm.vertCount)) : ((tb3VertCount >= v3c && tb3VertCount > 0) ? tb3 : ensureFallbackTang(v3c)));
  const c3dAuxEnts = new Array(8), c3dAuxSf = new Uint8Array(8), c3dAuxAn = new Uint8Array(8);
  const getC3dTexBg = (cU, base4, selfTex, baseEnt, baseSf, baseAn, isSh) => {
    let key = isSh ? "sh" : `${baseEnt.viewId}:${baseSf}:${baseAn}`;
    for (let ai = 0; ai < 8; ai++) {
      const rv = cU[base4 + 2 + ai], raw = rv & 0xFFFFFF;
      const sf = raw !== 0 ? ((rv >>> 24) & 3) : 1;
      const safe = (selfTex !== 0 && raw === selfTex) ? 0 : raw;
      const ae = safe !== 0 ? (texMap.get(safe) || whiteEnt) : whiteEnt;
      const an = safe !== 0 ? (texAnisoMap.get(safe) || 0) : 0;
      c3dAuxEnts[ai] = ae; c3dAuxSf[ai] = sf; c3dAuxAn[ai] = an;
      key += `:${ae.viewId}:${sf}:${an}`;
    }
    let bg = c3dTexBgCache.get(key);
    if (!bg) {
      const es = [getGpuSampler(baseSf, baseAn), baseEnt.view];
      for (let ai = 0; ai < 8; ai++) es.push(c3dAuxEnts[ai].view, getGpuSampler(c3dAuxSf[ai], c3dAuxAn[ai]));
      bg = mkBg(bglC3dTex, es);
      c3dTexBgCache.set(key, bg);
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
          if (typeof opts?.onUncapturedError === "function") opts.onUncapturedError({ error: err });
          else console.error(err);
        }
      }
      if (sawError && typeof onError === "function") onError();
    }).catch(() => {});
  };
  const syncSeen = new Set(), seenTexSlots = new Set(), texMap = new Map(), texAnisoMap = new Map();
  const seenRtSlots = new Set(), rtMap = new Map(), depthMap = new Map(), rtBySlot = new Map();
  const orderedRts = [], rtVisited = new Set(), rtVisiting = new Set(), copiedDepthRts = new Set(), copiedColorRts = new Set();
  const envF32 = new Float32Array(envStaging.buffer, envStaging.byteOffset, 36);
  const ext3dF32 = new Float32Array(ext3dStaging.buffer, ext3dStaging.byteOffset, 44);
  let c3dDrawsU32 = new Uint32Array(0);
  let c2dDrawsU32 = new Uint32Array(0), c2dDrawsI32 = new Int32Array(0), c2dDrawsF32 = new Float32Array(0);
  let getViews = null;

  const setExt3D = (bytes) => {
    ext3dStaging.fill(0);
    ext3dPalCount = 0;
    ext3dDrawIdx = null;
    if (bytes && bytes.byteLength >= M15_EXT3D_BYTES) {
      ext3dStaging.set(new Uint8Array(bytes.buffer, bytes.byteOffset, M15_EXT3D_BYTES), 0);
      hasExt3dPending = true;
    } else {
      hasExt3dPending = false;
    }
  };
  const setExt3DPalette = (bytes, count, idxU32) => {
    const n = count | 0;
    if (!bytes || n <= 0 || bytes.byteLength < n * M15_EXT3D_BYTES) { setExt3D(null); return; }
    if (ext3dPalStaging.byteLength < n * M15_EXT3D_BYTES) ext3dPalStaging = new Uint8Array(n * M15_EXT3D_BYTES);
    ext3dPalStaging.set(new Uint8Array(bytes.buffer, bytes.byteOffset, n * M15_EXT3D_BYTES), 0);
    ext3dStaging.set(ext3dPalStaging.subarray(0, M15_EXT3D_BYTES), 0);
    ext3dPalCount = n;
    ext3dDrawIdx = idxU32 || null;
    hasExt3dPending = true;
  };

  const getC3dShadowPipes = (slot, gen) => {
    const skey = `${slot}:${gen}`;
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
  const getC3dPipes = (slot, gen, fmt, depthFmt) => {
    const skey = `${slot}:${gen}`;
    const entry = c3dShaderCache.get(skey);
    if (!entry) return null;
    const pkey = `${fmt}:${depthFmt}`;
    let holder = entry.pipes.get(pkey);
    if (!holder) {
      holder = {
        usesTangent: entry.usesTangent,
        hasSkin: entry.hasSkin,
        getP: (bi) => getC3dDynPipe(slot, gen, fmt, depthFmt, false, bi & 3, 0, 0, 0, false),
        getPInst: (bi) => getC3dDynPipe(slot, gen, fmt, depthFmt, true, bi & 3, 0, 0, 0, false),
        getPSkinInst: (bi) => entry.hasSkin ? getC3dDynPipe(slot, gen, fmt, depthFmt, true, bi & 3, 0, 0, 0, true) : null,
      };
      entry.pipes.set(pkey, holder);
    }
    return holder;
  };
  const getC3dDynPipe = (slot, gen, fmt, depthFmt, hasInst, blendIdx, dt, dnw, cm, isSkinned = false) => {
    const skey = `${slot}:${gen}`;
    const entry = c3dShaderCache.get(skey);
    if (!entry) return null;
    const useSkin = Boolean(isSkinned && entry.hasSkin);
    const key = `${skey}:${fmt}:${depthFmt}:${hasInst ? 1 : 0}:${blendIdx}:${dt}:${dnw}:${cm}:${useSkin ? 1 : 0}`;
    let p = c3dDynPipeCache.get(key);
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
        fragment: { module: entry.mod, entryPoint: "fs_c3d", targets: [blendIdx === 4 ? { format: fmt } : { format: fmt, blend: M15_WEBGPU_BLENDS[blendIdx] }] },
        primitive: { topology: "triangle-list", frontFace: "ccw", cullMode: gpuCullModes[cm] || "none" },
        depthStencil: { format: depthFmt, depthWriteEnabled: !dnw, depthCompare: gpuDepthCmps[dt] || "less" },
      });
      c3dDynPipeCache.set(key, p);
    }
    return p;
  };

  const syncShaders3D = (descs, srcBytes, drawsBytes) => {
    if (lost || disposed) return;
    syncSeen.clear(); const alive = syncSeen;
    const src = srcBytes ? (srcBytes instanceof Uint8Array ? srcBytes : new Uint8Array(srcBytes)) : EMPTY_U8;
    if (Array.isArray(descs)) {
      for (const d of descs) {
        if (!d || !d.gen) continue;
        const skey = `${d.slot}:${d.gen}`;
        alive.add(skey);
        if (!c3dShaderCache.has(skey)) {
          if (d.wgslLen > 0 && d.wgslOff + d.wgslLen <= src.byteLength) {
            const code = c3dDecoder.decode(src.subarray(d.wgslOff, d.wgslOff + d.wgslLen));
            const mod = device.createShaderModule({ code });
            const entry = {
              mod, pipes: new Map(),
              usesTangent: (d.flags & 2) !== 0,
              hasSkin: (d.flags & 4) !== 0,
            };
            c3dShaderCache.set(skey, entry);
            checkShaderInfo(mod, `shader3d[${skey}]`, () => {
              if (c3dShaderCache.get(skey) === entry) {
                c3dShaderCache.delete(skey);
                const pref = `${skey}:`;
                for (const ck of c3dDynPipeCache.keys()) {
                  if (ck.startsWith(pref)) c3dDynPipeCache.delete(ck);
                }
              }
            });
          }
        }
      }
    }
    for (const skey of c3dShaderCache.keys()) {
      if (!alive.has(skey)) {
        c3dShaderCache.delete(skey);
        const pref = `${skey}:`;
        for (const ck of c3dDynPipeCache.keys()) {
          if (ck.startsWith(pref)) c3dDynPipeCache.delete(ck);
        }
      }
    }
    const nextC3d = drawsBytes ? (drawsBytes instanceof Uint8Array ? drawsBytes : new Uint8Array(drawsBytes)) : EMPTY_U8;
    if (nextC3d.buffer !== c3dDrawsStaging.buffer || nextC3d.byteOffset !== c3dDrawsStaging.byteOffset || nextC3d.byteLength !== c3dDrawsStaging.byteLength || c3dDrawsU32.buffer !== nextC3d.buffer) {
      c3dDrawsStaging = nextC3d;
      c3dDrawsU32 = (c3dDrawsStaging.byteOffset & 3) === 0 ? new Uint32Array(c3dDrawsStaging.buffer, c3dDrawsStaging.byteOffset, c3dDrawsStaging.byteLength >>> 2) : new Uint32Array(c3dDrawsStaging.slice().buffer);
    }
  };

  const getC2dPipe = (slot, gen, fmt, blendIdx, stMode = -1) => {
    const skey = `${slot}:${gen}`;
    const entry = c2dShaderCache.get(skey);
    if (!entry) return null;
    const bi = (blendIdx >= 0 && blendIdx < 7) ? blendIdx : 0;
    const sm = stMode >= 0 ? ((stMode >= 1 && stMode <= 4) ? stMode : 0) : -1;
    const pkey = `${fmt}:${bi}:${sm}`;
    let p = entry.pipes.get(pkey);
    if (!p) {
      const desc = {
        layout: c2dPipeLayout,
        vertex: { module: entry.mod, entryPoint: "vs_c2d", buffers: entry.isQuad ? [c2dVLayout, c2dQuadVLayout] : [c2dVLayout] },
        fragment: { module: entry.mod, entryPoint: "fs_c2d", targets: [webgpuColorTarget2d(fmt, bi, sm >= 0 ? sm : 0)] },
        primitive: { topology: "triangle-list", cullMode: "none" },
      };
      if (sm >= 0) desc.depthStencil = webgpuDepthStencil2d(sm);
      p = device.createRenderPipeline(desc);
      entry.pipes.set(pkey, p);
    }
    return p;
  };

  const syncShaders2D = (descs, srcBytes, drawsBytes) => {
    if (lost || disposed) return;
    syncSeen.clear(); const alive = syncSeen;
    const src = srcBytes ? (srcBytes instanceof Uint8Array ? srcBytes : new Uint8Array(srcBytes)) : EMPTY_U8;
    if (Array.isArray(descs)) {
      for (const d of descs) {
        if (!d || !d.gen) continue;
        const skey = `${d.slot}:${d.gen}`;
        alive.add(skey);
        if (!c2dShaderCache.has(skey)) {
          if (d.wgslLen > 0 && d.wgslOff + d.wgslLen <= src.byteLength) {
            const code = c3dDecoder.decode(src.subarray(d.wgslOff, d.wgslOff + d.wgslLen));
            const mod = device.createShaderModule({ code });
            const entry = { mod, isQuad: (d.flags & 8) !== 0, usesScreen: (d.flags & 16) !== 0, usesAux: (d.flags & 32) !== 0, pipes: new Map() };
            c2dShaderCache.set(skey, entry);
            checkShaderInfo(mod, `shader2d[${skey}]`, () => {
              if (c2dShaderCache.get(skey) === entry) c2dShaderCache.delete(skey);
            });
          }
        }
      }
    }
    for (const skey of c2dShaderCache.keys()) {
      if (!alive.has(skey)) c2dShaderCache.delete(skey);
    }
    c2dSrcStaging = src;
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
        if (entry.tbuf && entry.tGen === cleanGen && entry.tVertCount === vc) continue;
        if (!entry.tbuf || bytes > entry.tCap) {
          if (entry.tbuf) entry.tbuf.destroy();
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
        if (!b || b.palIdx >= skinPalCount) continue;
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
        seen.add(md.slot);
        if (reuse) continue;
        const vc = md.vCount >>> 0, vOff = md.vOff >>> 0;
        if (vc === 0 || !jointsU8 || !weightsF32 || !inRange(vOff * 4, vc * 4, jointsU8.length) || !inRange(vOff * 4, vc * 4, weightsF32.length)) continue;
        if (entry.sbuf && entry.sGen === rawGen && entry.sVertCount === vc) continue;
        const packed = packSkinVertBytes(jointsU8, vOff, weightsF32, vc);
        if (!entry.sbuf || packed.byteLength > entry.sCap) {
          if (entry.sbuf) entry.sbuf.destroy();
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

  // Upload or evict retained static GPU meshes exported by `FrameControl.export_gpu_meshes`.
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
          entry.vertCount = m.vertCount >>> 0;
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
        if (entry) {
          entry.vbuf.destroy();
          entry.ibuf.destroy();
          if (entry.tbuf) entry.tbuf.destroy();
          if (entry.sbuf) entry.sbuf.destroy();
        }
        meshCache.set(m.meshSlot, { vbuf, ibuf, tbuf: null, tCap: 0, tVertCount: 0, tGen: 0, sbuf: null, sCap: 0, sVertCount: 0, sGen: 0, vCap: vBytes, iCap: iBytes, vertCount: m.vertCount >>> 0, indexCount: m.idxCount >>> 0, gen: m.gen >>> 0 });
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
      if (!envBg || !envBgNoTex) rebuildEnvBgs(dummyShadowView);
      c3dShBgCache.clear();
      curShadowViewId = 0;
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

  const renderPreparedGpu = (e, s) => {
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

      let invalidatePbr = false;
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
          invalidatePbr = true;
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
          invalidatePbr = true;
        }
      }

      const maxRtd = Math.max(M15_MAX_RTD, (lim && lim.maxRtd) || M15_MAX_RTD);
      const needVp = ((1 + maxRtd) * M15_VP_STRIDE) / 4;
      if (needVp > vpStaging.length) vpStaging = new Float32Array(needVp);
      seenRtSlots.clear(); rtMap.clear(); depthMap.clear();
      vpStaging[0] = curW; vpStaging[1] = curH;
      for (const rt of rtds) {
        if (rt.rtSlot < 1 || rt.rtSlot > maxRtd || rt.width < 1 || rt.height < 1 || rt.width > 4096 || rt.height > 4096) continue;
        seenRtSlots.add(rt.rtSlot);
        let cached = rtCache.get(rt.rtSlot);
        if (!cached || cached.w !== rt.width || cached.h !== rt.height || cached.texSlot !== rt.texSlot || cached.depthTexSlot !== rt.depthTexSlot || cached.hdr !== rt.hdr) {
          if (cached) { cached.colorTex.destroy(); cached.depthTex.destroy(); }
          const colorFmt = rt.hdr ? "rgba16float" : "rgba8unorm";
          const colorTex = device.createTexture({ size: [rt.width, rt.height], format: colorFmt, usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_SRC | GPUTextureUsage.COPY_DST });
          const dTex = device.createTexture({ size: [rt.width, rt.height], format: "depth32float", usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_SRC | GPUTextureUsage.COPY_DST });
          const cv = colorTex.createView();
          const dv = dTex.createView();
          cached = { colorTex, depthTex: dTex, colorView: cv, depthView: dv, depthViewId: nextViewId++, w: rt.width, h: rt.height, texSlot: rt.texSlot, depthTexSlot: rt.depthTexSlot, hdr: rt.hdr, ent: makeTexEntries(cv) };
          rtCache.set(rt.rtSlot, cached);
          c3dShBgCache.clear();
          invalidatePbr = true;
        }
        rtMap.set(rt.rtSlot, { desc: rt, colorView: cached.colorView, depthView: cached.depthView, depthViewId: cached.depthViewId, ent: cached.ent });
        const b = (rt.rtSlot * M15_VP_STRIDE) / 4;
        vpStaging[b] = rt.width; vpStaging[b + 1] = rt.height;
      }
      for (const [rtSlot, cached] of rtCache.entries()) {
        if (!seenRtSlots.has(rtSlot)) {
          cached.colorTex.destroy();
          cached.depthTex.destroy();
          rtCache.delete(rtSlot);
          const sc = stencilCache.get(rtSlot);
          if (sc) { sc.tex.destroy(); stencilCache.delete(rtSlot); }
          const sg = screenGrabCache.get(rtSlot);
          if (sg) { sg.tex.destroy(); screenGrabCache.delete(rtSlot); }
          invalidatePbr = true;
        }
      }
      if (invalidatePbr || pbrBgCache.size > 128) pbrBgCache.clear();
      if (invalidatePbr || pfxTexBgCache.size > 128) pfxTexBgCache.clear();
      if (invalidatePbr || c3dTexBgCache.size > 128) c3dTexBgCache.clear();
      if (invalidatePbr || c3dShBgCache.size > 128) c3dShBgCache.clear();
      if (invalidatePbr || c2dBgCache.size > 128) c2dBgCache.clear();
      if (invalidatePbr || bg2Cache.size > 128) bg2Cache.clear();

      if (d.v3Count > 0) {
        vb3 = ensureGpuBuf(vb3, d.v3Count * 36, GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST).buf;
        device.queue.writeBuffer(vb3, 0, mv.u8.subarray(s.v3.p, s.v3.p + d.v3Count * 36));
      }
      if (d.i3Count > 0) {
        ib3 = ensureGpuBuf(ib3, d.i3Count * 4, GPUBufferUsage.INDEX | GPUBufferUsage.COPY_DST).buf;
        device.queue.writeBuffer(ib3, 0, mv.u8.subarray(s.i3.p, s.i3.p + d.i3Count * 4));
      }
      if (ex.instCount > 0) {
        instBuf = ensureGpuBuf(instBuf, ex.instCount * 80, GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST).buf;
        device.queue.writeBuffer(instBuf, 0, mv.u8.subarray(s.inst.p, s.inst.p + ex.instCount * 80));
      }
      if (d.u3Count * M15_U3_STRIDE > u3Staging.length) u3Staging = new Uint8Array(d.u3Count * M15_U3_STRIDE);
      for (let ui = 0; ui < d.u3Count; ui++) {
        u3Staging.set(mv.u8.subarray(s.u3.p + ui * UNIFORMS_3D_BYTES, s.u3.p + (ui + 1) * UNIFORMS_3D_BYTES), ui * M15_U3_STRIDE);
      }
      if (d.u3Count > 0) {
        const g = ensureGpuBuf(ub3, d.u3Count * M15_U3_STRIDE, GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST);
        ub3 = g.buf;
        if (g.grown) u3Bg = device.createBindGroup({ layout: bglU3, entries: [{ binding: 0, resource: { buffer: ub3, offset: 0, size: UNIFORMS_3D_BYTES } }] });
        device.queue.writeBuffer(ub3, 0, u3Staging, 0, d.u3Count * M15_U3_STRIDE);
      }
      if (d.v2Count > 0) {
        vb2 = ensureGpuBuf(vb2, d.v2Count * 20, GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST).buf;
        device.queue.writeBuffer(vb2, 0, mv.u8.subarray(s.v2.p, s.v2.p + d.v2Count * 20));
      }
      if (d.i2Count > 0) {
        ib2 = ensureGpuBuf(ib2, d.i2Count * 4, GPUBufferUsage.INDEX | GPUBufferUsage.COPY_DST).buf;
        device.queue.writeBuffer(ib2, 0, mv.u8.subarray(s.i2.p, s.i2.p + d.i2Count * 4));
      }
      const g2 = ensureGpuBuf(ub2, vpStaging.byteLength, GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST);
      ub2 = g2.buf;
      if (g2.grown) bg2Cache.clear();
      device.queue.writeBuffer(ub2, 0, vpStaging);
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
      const extCount = ext3dPalCount > 0 ? ext3dPalCount : 1;
      const needExtBytes = (1 + maxRtd) * extCount * M15_EXT3D_STRIDE;
      const ge = ensureGpuBuf(ubExt3d, needExtBytes, GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST);
      ubExt3d = ge.buf;
      if (needExtBytes > ext3dPerRtStaging.byteLength) {
        ext3dPerRtStaging = new Uint8Array(needExtBytes);
        ext3dPerRtF32 = new Float32Array(ext3dPerRtStaging.buffer);
      }
      const writeExtSlice = (slotIdx, vpW, vpH) => {
        for (let ei = 0; ei < extCount; ei++) {
          const src = ext3dPalCount > 0 ? ext3dPalStaging.subarray(ei * M15_EXT3D_BYTES, (ei + 1) * M15_EXT3D_BYTES) : ext3dStaging.subarray(0, M15_EXT3D_BYTES);
          const off = (slotIdx * extCount + ei) * M15_EXT3D_STRIDE;
          ext3dPerRtStaging.set(src, off);
          const fOff = off >>> 2;
          ext3dPerRtF32[fOff + 42] = vpW;
          ext3dPerRtF32[fOff + 43] = vpH;
        }
      };
      writeExtSlice(0, curW, curH);
      for (const rt of rtds) {
        if (rt.rtSlot >= 1 && rt.rtSlot <= maxRtd) writeExtSlice(rt.rtSlot, rt.width, rt.height);
      }
      device.queue.writeBuffer(ubExt3d, 0, ext3dPerRtStaging, 0, needExtBytes);
      hasExt3dPending = false;
      ext3dPalCount = 0;
      const frameExtIdx = ext3dDrawIdx;
      ext3dDrawIdx = null;
      const extOffFor = (rtSlot, d3i) => {
        const ei = (frameExtIdx && d3i < frameExtIdx.length && frameExtIdx[d3i] < extCount) ? frameExtIdx[d3i] : 0;
        return (rtSlot * extCount + ei) * M15_EXT3D_STRIDE;
      };
      if (ge.grown) { rebuildC3dUBgs(); rebuildEnvBgs(shadowView || dummyShadowView); }
      envC1Staging.set(envStaging.subarray(0, M15_ENV_BYTES), 0);
      if (ex.csmEnabled) {
        let csmOff = -1;
        for (let ei = 0; ei < extCount; ei++) {
          const base = ei * M15_EXT3D_STRIDE;
          if (ext3dPerRtF32[(base >>> 2) + 36] > 0.5) { csmOff = base; break; }
        }
        if (csmOff >= 0) envC1Staging.set(ext3dPerRtStaging.subarray(csmOff + 80, csmOff + 144), 0);
        else envC1Staging.set(ext3dStaging.subarray(80, 144), 0);
      }
      device.queue.writeBuffer(ubEnvC1, 0, envC1Staging);
      const c3dCount = Math.floor(c3dDrawsStaging.byteLength / M15_C3D_DRAW_BYTES);
      if (c3dCount > 0) {
        if (c3dCount * M15_C3D_SCENE_STRIDE > c3dSceneStaging.length) c3dSceneStaging = new Uint8Array(c3dCount * M15_C3D_SCENE_STRIDE);
        if (c3dCount * M15_C3D_PARAMS_BYTES > c3dParamsStaging.length) c3dParamsStaging = new Uint8Array(c3dCount * M15_C3D_PARAMS_BYTES);
        for (let ci = 0; ci < c3dCount; ci++) {
          const base = ci * M15_C3D_DRAW_BYTES;
          c3dSceneStaging.set(c3dDrawsStaging.subarray(base + M15_C3D_HEADER_BYTES, base + M15_C3D_HEADER_BYTES + M15_C3D_SCENE_BYTES), ci * M15_C3D_SCENE_STRIDE);
          c3dParamsStaging.set(c3dDrawsStaging.subarray(base + M15_C3D_HEADER_BYTES + M15_C3D_SCENE_BYTES, base + M15_C3D_DRAW_BYTES), ci * M15_C3D_PARAMS_BYTES);
        }
        const gs = ensureGpuBuf(ubC3dScene, c3dCount * M15_C3D_SCENE_STRIDE, GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST);
        const gp = ensureGpuBuf(ubC3dParams, c3dCount * M15_C3D_PARAMS_BYTES, GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST);
        ubC3dScene = gs.buf; ubC3dParams = gp.buf;
        if (gs.grown || gp.grown) rebuildC3dUBgs();
        device.queue.writeBuffer(ubC3dScene, 0, c3dSceneStaging, 0, c3dCount * M15_C3D_SCENE_STRIDE);
        device.queue.writeBuffer(ubC3dParams, 0, c3dParamsStaging, 0, c3dCount * M15_C3D_PARAMS_BYTES);
      }
      device.queue.writeBuffer(ubSky, 0, mv.u8.subarray(s.sky.p, s.sky.p + M15_SKY_BYTES));

      if (pfxs.length * 24 > pfxVStaging.length) pfxVStaging = new Float32Array(pfxs.length * 24);
      if ((pfxs.length * M15_PFX_STRIDE) / 4 > pfxUStaging.length) pfxUStaging = new Float32Array((pfxs.length * M15_PFX_STRIDE) / 4);
      for (let pi = 0; pi < pfxs.length; pi++) {
        const pf = pfxs[pi];
        const x0 = pf.dstX, y0 = pf.dstY, x1 = pf.dstX + pf.dstW, y1 = pf.dstY + pf.dstH;
        const vb = pi * 24;
        pfxVStaging.set([x0, y0, 0, 0, x1, y0, 1, 0, x1, y1, 1, 1, x0, y0, 0, 0, x1, y1, 1, 1, x0, y1, 0, 1], vb);
        const vpW = pf.targetRt === 0 ? curW : (rtMap.get(pf.targetRt)?.desc.width || curW);
        const vpH = pf.targetRt === 0 ? curH : (rtMap.get(pf.targetRt)?.desc.height || curH);
        const ub = (pi * M15_PFX_STRIDE) / 4;
        pfxUStaging.set([vpW, vpH, pf.dstW, pf.dstH, pf.kind, pf.timeSec, 0, 0, pf.p0, pf.p1, pf.p2, pf.p3, pf.tintR, pf.tintG, pf.tintB, 1], ub);
      }
      if (pfxs.length > 0) {
        vbPfx = ensureGpuBuf(vbPfx, pfxs.length * 24 * 4, GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST).buf;
        const gp = ensureGpuBuf(ubPfx, pfxs.length * M15_PFX_STRIDE, GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST);
        ubPfx = gp.buf;
        if (gp.grown) pfxUBg = device.createBindGroup({ layout: bglPfxU, entries: [{ binding: 0, resource: { buffer: ubPfx, offset: 0, size: 64 } }] });
        device.queue.writeBuffer(vbPfx, 0, pfxVStaging, 0, pfxs.length * 24);
        device.queue.writeBuffer(ubPfx, 0, pfxUStaging, 0, (pfxs.length * M15_PFX_STRIDE) / 4);
      }

      const c2dCount = Math.floor(c2dDrawsStaging.byteLength / M15_C2D_DRAW_BYTES);
      const c2ds = [];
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
          const u = c2dDrawsU32.subarray(b4, b4 + 16);
          const i32 = c2dDrawsI32.subarray(b4, b4 + 16);
          const f = c2dDrawsF32.subarray(b4, b4 + 16);
          const rawRt = u[4];
          const targetRt = rawRt & 0xFF;
          const stencilMode = (rawRt >>> 16) & 0xFF;
          const stencilRef = (rawRt >>> 24) & 0xFF;
          const vpW = targetRt === 0 ? curW : (rtMap.get(targetRt)?.desc.width || curW);
          const vpH = targetRt === 0 ? curH : (rtMap.get(targetRt)?.desc.height || curH);
          const nx0 = (f[12] / vpW) * 2 - 1;
          const nx1 = ((f[12] + f[14]) / vpW) * 2 - 1;
          const ny0 = 1 - (f[13] / vpH) * 2;
          const ny1 = 1 - ((f[13] + f[15]) / vpH) * 2;
          c2dVStaging.set([nx0, ny0, 0, 0, nx0, ny1, 0, 1, nx1, ny1, 1, 1, nx0, ny0, 0, 0, nx1, ny1, 1, 1, nx1, ny0, 1, 0], ci * 24);
          c2dFrameStaging.set(c2dDrawsStaging.subarray(ci * M15_C2D_DRAW_BYTES + 64, ci * M15_C2D_DRAW_BYTES + 96), ci * M15_C2D_FRAME_STRIDE);
          c2dParamsStaging.set(c2dDrawsStaging.subarray(ci * M15_C2D_DRAW_BYTES + 96, ci * M15_C2D_DRAW_BYTES + 352), ci * M15_C2D_PARAMS_STRIDE);
          const ent = c2dShaderCache.get(`${u[0]}:${u[1]}`);
          let quadByteOff = 0, quadCount = 0;
          if (ent && ent.isQuad) {
            const qOff = u[10], qCnt = u[11];
            if (qCnt > 0 && qOff + qCnt * 64 <= c2dSrcStaging.byteLength) {
              const qb = qCnt * 64;
              growQuads(quadByteCursor + qb);
              c2dQuadsStaging.set(c2dSrcStaging.subarray(qOff, qOff + qb), quadByteCursor);
              quadByteOff = quadByteCursor; quadCount = qCnt; quadByteCursor += qb;
            } else {
              growQuads(quadByteCursor + 64);
              fbQuadF32[0] = f[12]; fbQuadF32[1] = f[13]; fbQuadF32[2] = f[14]; fbQuadF32[3] = f[15];
              fbQuadF32[4] = 0; fbQuadF32[5] = 0; fbQuadF32[6] = 1; fbQuadF32[7] = 1;
              fbQuadF32[8] = 1; fbQuadF32[9] = 1; fbQuadF32[10] = 1; fbQuadF32[11] = 1;
              fbQuadF32[12] = 0; fbQuadF32[13] = 0; fbQuadF32[14] = 0; fbQuadF32[15] = 0;
              c2dQuadsStaging.set(fbQuadU8, quadByteCursor);
              quadByteOff = quadByteCursor; quadCount = 1; quadByteCursor += 64;
            }
          }
          c2ds.push({
            idx: ci, slot: u[0], gen: u[1], srcTexSlot: u[2], depthTexSlot: u[3], targetRt, stencilMode, stencilRef, flags: u[5],
            scX: i32[6], scY: i32[7], scW: i32[8], scH: i32[9], quadByteOff, quadCount,
            aux: [c2dDrawsU32[b4 + 88], c2dDrawsU32[b4 + 89], c2dDrawsU32[b4 + 90], c2dDrawsU32[b4 + 91]],
          });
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

      const activeShadowView = ensureShadow(ex.hasShadow ? ex.shadowMapSize : 0, ex.hasShadow && ex.csmEnabled);
      const enc = device.createCommandEncoder();

      // 1. Shadow depth pass (single shadow map or 2-cascade side-by-side CSM atlas).
      if ((ex.hasShadow && ex.shadowMapSize > 0) || (shadowNeedsClear && activeShadowView === shadowView)) {
        const sp = enc.beginRenderPass({
          colorAttachments: [],
          depthStencilAttachment: { view: activeShadowView, depthClearValue: 1.0, depthLoadOp: "clear", depthStoreOp: "store" },
        });
        shadowNeedsClear = false;
        if (ex.hasShadow && ex.shadowMapSize > 0 && sd3.length > 0) {
          sp.setVertexBuffer(0, vb3);
          sp.setIndexBuffer(ib3, "uint32");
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
            if (gm) { sp.setVertexBuffer(0, gm.vbuf); sp.setIndexBuffer(gm.ibuf, "uint32"); }
            else { sp.setVertexBuffer(0, vb3); sp.setIndexBuffer(ib3, "uint32"); }
            if (shC3dIdx1 > 0 && shC3dIdx1 <= c3dCount) {
              const b4 = (shC3dIdx1 - 1) * (M15_C3D_DRAW_BYTES >>> 2);
              const shPipes = getC3dShadowPipes(c3dDrawsU32[b4], c3dDrawsU32[b4 + 1]);
              if (shPipes) {
                sp.setViewport(casc * shadowSize, 0, shadowSize, shadowSize, 0, 1);
                lastCasc = -1;
                const shTexBg = getC3dTexBg(c3dDrawsU32, b4, 0, whiteEnt, 1, 0, true);
                const dummyShBg = getC3dShBg(dummyShadowView, 0, dummyShadowView, 0, whiteEnt.view, 0);
                sp.setBindGroup(0, c3dUBgNoEnv, [(shC3dIdx1 - 1) * M15_C3D_SCENE_STRIDE, (shC3dIdx1 - 1) * M15_C3D_PARAMS_BYTES, 0]);
                sp.setBindGroup(1, shTexBg);
                sp.setBindGroup(2, dummyShBg);
                const shTangBuf = getTangBuf(gm, shPipes.usesTangent, d.v3Count);
                if (item.instanceCount > 0) {
                  if (!inRange(item.firstInstance, item.instanceCount, ex.instCount)) continue;
                  if (shSkinned && shPipes.hasSkin) {
                    const pShSk = shPipes.getPSkinInst();
                    sp.setPipeline(pShSk);
                    sp.setVertexBuffer(1, instBuf);
                    if (shTangBuf) { sp.setVertexBuffer(2, shTangBuf); sp.setVertexBuffer(3, gm.sbuf); }
                    else { sp.setVertexBuffer(2, gm.sbuf); }
                    sp.setBindGroup(3, bonesBg, [shPalIdx * M15_BONES_BYTES]);
                  } else {
                    sp.setPipeline(shPipes.getPInst());
                    sp.setVertexBuffer(1, instBuf);
                    if (shTangBuf) sp.setVertexBuffer(2, shTangBuf);
                  }
                  sp.drawIndexed(item.indexCount, item.instanceCount, item.firstIndex, 0, item.firstInstance);
                } else {
                  sp.setPipeline(shPipes.getP());
                  if (shTangBuf) sp.setVertexBuffer(1, shTangBuf);
                  sp.drawIndexed(item.indexCount, 1, item.firstIndex, 0, 0);
                }
                continue;
              }
            }
            if (casc !== lastCasc) {
              sp.setViewport(casc * shadowSize, 0, shadowSize, shadowSize, 0, 1);
              sp.setBindGroup(0, casc === 1 ? shadowBg1 : shadowBg);
              lastCasc = casc;
            }
            if (item.instanceCount > 0) {
              if (!inRange(item.firstInstance, item.instanceCount, ex.instCount)) continue;
              if (shSkinned) {
                sp.setPipeline(getShadowPipe(2));
                sp.setVertexBuffer(1, instBuf);
                sp.setVertexBuffer(2, gm.sbuf);
                sp.setBindGroup(1, bonesBg, [shPalIdx * M15_BONES_BYTES]);
              } else {
                sp.setPipeline(getShadowPipe(1));
                sp.setVertexBuffer(1, instBuf);
              }
              sp.drawIndexed(item.indexCount, item.instanceCount, item.firstIndex, 0, item.firstInstance);
            } else {
              sp.setPipeline(getShadowPipe(0));
              sp.drawIndexed(item.indexCount, 1, item.firstIndex, 0, 0);
            }
          }
        }
        sp.end();
      }

      const emit3dList = (pass, pipes, rtSlot, drawSky, phaseFilter = null) => {
        const selfTex = rtSlot > 0 ? (rtMap.get(rtSlot)?.desc.texSlot || 0) : 0;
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
          if (gm) { pass.setVertexBuffer(0, gm.vbuf); pass.setIndexBuffer(gm.ibuf, "uint32"); }
          else { pass.setVertexBuffer(0, vb3); pass.setIndexBuffer(ib3, "uint32"); }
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
          const blendIdx = rsOpaque ? 4 : ((item.flags >>> 30) & 3);
          const c3dTag = (item.targetRt >>> 8) & 0xFF;
          const c3dIdx1 = c3dTag > 0 ? ((item.flags & 0xFFFF) || c3dTag) : 0;
          if (c3dIdx1 > 0 && c3dIdx1 <= c3dCount) {
            const b4 = (c3dIdx1 - 1) * (M15_C3D_DRAW_BYTES >>> 2);
            const cSlot = c3dDrawsU32[b4], cGen = c3dDrawsU32[b4 + 1];
            const cPipes = getC3dPipes(cSlot, cGen, pipes.fmt, pipes.depthFmt);
            if (cPipes) {
              const cTexBg = getC3dTexBg(c3dDrawsU32, b4, selfTex, ent, texSflags, texAniso, false);
              const sdRaw = c3dDrawsU32[b4 + 10];
              const selfDepth = rtSlot > 0 ? (rtMap.get(rtSlot)?.desc.depthTexSlot || 0) : 0;
              const sdSafe = (sdRaw !== 0 && sdRaw !== selfDepth) ? sdRaw : 0;
              let sdView = dummyShadowView, sdId = 0;
              if (sdSafe !== 0) { const dEnt = depthMap.get(sdSafe); if (dEnt) { sdView = dEnt.view; sdId = dEnt.viewId; } }
              const envEntC3 = ex.envMapSlot !== 0 ? (texMap.get(ex.envMapSlot) || null) : null;
              const cEnvBindEnt = (envEntC3 && !(selfTex !== 0 && ex.envMapSlot === selfTex)) ? envEntC3 : whiteEnt;
              const curShV = activeShadowView === shadowView ? shadowView : dummyShadowView;
              const curShId = activeShadowView === shadowView ? curShadowViewId : 0;
              const shBg = getC3dShBg(curShV, curShId, sdView, sdId, cEnvBindEnt.view, cEnvBindEnt.viewId);
              const useDynC3 = rsOpaque || rsDt !== 0 || rsDnw !== 0 || rsCm !== 0;
              const cTangBuf = getTangBuf(gm, cPipes.usesTangent, d.v3Count);
              if (item.instanceCount > 0) {
                if (d3Skinned && cPipes.hasSkin) {
                  pass.setPipeline(useDynC3 ? (getC3dDynPipe(cSlot, cGen, pipes.fmt, pipes.depthFmt, true, blendIdx, rsDt, rsDnw, rsCm, true) || cPipes.getPSkinInst(blendIdx)) : cPipes.getPSkinInst(blendIdx));
                  pass.setVertexBuffer(1, instBuf);
                  if (cTangBuf) { pass.setVertexBuffer(2, cTangBuf); pass.setVertexBuffer(3, gm.sbuf); }
                  else { pass.setVertexBuffer(2, gm.sbuf); }
                  pass.setBindGroup(3, bonesBg, [d3PalIdx * M15_BONES_BYTES]);
                } else {
                  pass.setPipeline(useDynC3 ? (getC3dDynPipe(cSlot, cGen, pipes.fmt, pipes.depthFmt, true, blendIdx, rsDt, rsDnw, rsCm) || cPipes.getPInst(blendIdx)) : cPipes.getPInst(blendIdx));
                  pass.setVertexBuffer(1, instBuf);
                  if (cTangBuf) pass.setVertexBuffer(2, cTangBuf);
                }
              } else {
                pass.setPipeline(useDynC3 ? (getC3dDynPipe(cSlot, cGen, pipes.fmt, pipes.depthFmt, false, blendIdx, rsDt, rsDnw, rsCm) || cPipes.getP(blendIdx)) : cPipes.getP(blendIdx));
                if (cTangBuf) pass.setVertexBuffer(1, cTangBuf);
              }
              pass.setBindGroup(0, cEnvBindEnt !== whiteEnt ? c3dUBg : c3dUBgNoEnv, [(c3dIdx1 - 1) * M15_C3D_SCENE_STRIDE, (c3dIdx1 - 1) * M15_C3D_PARAMS_BYTES, extOffFor(rtSlot, d3i)]);
              pass.setBindGroup(1, cTexBg);
              pass.setBindGroup(2, shBg);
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
          const envEntNow = ex.envMapSlot !== 0 ? (texMap.get(ex.envMapSlot) || null) : null;
          const envBindEnt = (envEntNow && !(selfTex !== 0 && ex.envMapSlot === selfTex)) ? envEntNow : whiteEnt;
          if (pbrMask !== 0 || texSflags !== 0 || texAniso !== 0 || nAniso !== 0 || mAniso !== 0 || eAniso !== 0 || envBindEnt !== whiteEnt) {
            const nSf = ns !== 0 ? ((item.texSlot >>> 18) & 3) : 0;
            const mSf = ms !== 0 ? ((item.texSlot >>> 20) & 3) : 0;
            const eSf = es !== 0 ? ((item.texSlot >>> 22) & 3) : 0;
            const nEnt = ns !== 0 ? (texMap.get(ns) || whiteEnt) : whiteEnt;
            const mEnt = ms !== 0 ? (texMap.get(ms) || whiteEnt) : whiteEnt;
            const eEnt = es !== 0 ? (texMap.get(es) || whiteEnt) : whiteEnt;
            const key = `${ent.viewId}:${texSflags}:${texAniso}:${nEnt.viewId}:${nSf}:${nAniso}:${mEnt.viewId}:${mSf}:${mAniso}:${eEnt.viewId}:${eSf}:${eAniso}:${envBindEnt.viewId}`;
            let cached = pbrBgCache.get(key);
            if (!cached) {
              cached = device.createBindGroup({
                layout: bglTex3,
                entries: [
                  { binding: 0, resource: getGpuSampler(texSflags, texAniso) },
                  { binding: 1, resource: ent.view },
                  { binding: 2, resource: nEnt.view },
                  { binding: 3, resource: mEnt.view },
                  { binding: 4, resource: eEnt.view },
                  { binding: 5, resource: getGpuSampler(nSf, nAniso) },
                  { binding: 6, resource: getGpuSampler(mSf, mAniso) },
                  { binding: 7, resource: getGpuSampler(eSf, eAniso) },
                  { binding: 8, resource: envBindEnt.view },
                  { binding: 9, resource: sampEnv },
                ],
              });
              pbrBgCache.set(key, cached);
            }
            bg3 = cached;
          }
          const useDyn3 = rsOpaque || rsDt !== 0 || rsDnw !== 0 || rsCm !== 0;
          if (item.instanceCount > 0) {
            if (d3Skinned) {
              pass.setPipeline(useDyn3 ? getDynPipe3(pipes.fmt, pipes.depthFmt, true, blendIdx, rsDt, rsDnw, rsCm, true) : pipes.getP3SkinInst(blendIdx));
              pass.setVertexBuffer(1, instBuf);
              pass.setVertexBuffer(2, gm.sbuf);
              pass.setBindGroup(3, bonesBg, [d3PalIdx * M15_BONES_BYTES]);
            } else {
              pass.setPipeline(useDyn3 ? getDynPipe3(pipes.fmt, pipes.depthFmt, true, blendIdx, rsDt, rsDnw, rsCm) : pipes.getP3Inst(blendIdx));
              pass.setVertexBuffer(1, instBuf);
            }
          } else {
            pass.setPipeline(useDyn3 ? getDynPipe3(pipes.fmt, pipes.depthFmt, false, blendIdx, rsDt, rsDnw, rsCm) : pipes.getP3(blendIdx));
          }
          pass.setBindGroup(0, u3Bg, [item.uniformIdx * M15_U3_STRIDE]);
          pass.setBindGroup(1, bg3);
          pass.setBindGroup(2, envBindEnt !== whiteEnt ? envBg : envBgNoTex, [extOffFor(rtSlot, d3i)]);
          if (item.instanceCount > 0) pass.drawIndexed(item.indexCount, item.instanceCount, item.firstIndex, 0, item.firstInstance);
          else pass.drawIndexed(item.indexCount, 1, item.firstIndex, 0, 0);
        }
        if (drawSky) {
          pass.setPipeline(pipes.getPSky());
          pass.setBindGroup(0, skyBg);
          pass.draw(3, 1, 0, 0);
        }
      };

      stencilInited.clear();
      const emit2dAndPfx = (pass, pipes, rtSlot, vpW, vpH, overlayMode, useSt, cur) => {
        const selfTex = rtSlot > 0 ? (rtMap.get(rtSlot)?.desc.texSlot || 0) : 0;
        const selfDepth = rtSlot > 0 ? (rtMap.get(rtSlot)?.desc.depthTexSlot || 0) : 0;
        const vpOff = rtSlot * M15_VP_STRIDE;
        while (cur.di < d2x.length || cur.pi < pfxs.length || cur.ci < c2ds.length) {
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
          while (cur.ci < c2ds.length) {
            const c2 = c2ds[cur.ci];
            if (c2.targetRt === rtSlot && (overlayMode === null || ((c2.flags & 1) !== 0) === overlayMode)) break;
            cur.ci += 1;
          }
          if (cur.di >= d2x.length && cur.pi >= pfxs.length && cur.ci >= c2ds.length) break;
          const dSeq = cur.di < d2x.length ? (d2x[cur.di].flags >>> 16) : 0x100000;
          const pSeq = cur.pi < pfxs.length ? (pfxs[cur.pi].flags >>> 16) : 0x100000;
          const cSeq = cur.ci < c2ds.length ? (c2ds[cur.ci].flags >>> 16) : 0x100000;
          if (dSeq <= pSeq && dSeq <= cSeq) {
            const item = d2x[cur.di++];
            if (item.stencilMode === 5) return { kind: "clearStencil", val: item.stencilRef };
            const blendIdx = decodeBlend2d(item.flags);
            if ((item.flags & 32) !== 0) {
              const sc = clampScissor(item.scX, item.scY, item.scW, item.scH, vpW, vpH);
              if (sc.w <= 0 || sc.h <= 0) continue;
              pass.setScissorRect(sc.x, sc.y, sc.w, sc.h);
            } else {
              pass.setScissorRect(0, 0, vpW, vpH);
            }
            const safeSlot = (selfTex !== 0 && item.texSlot === selfTex) ? 0 : item.texSlot;
            const ent = texMap.get(safeSlot) || whiteEnt;
            const lin = (item.flags & 2) !== 0;
            const rep = (item.flags & 4) !== 0;
            const sf2 = (lin ? 1 : 0) | (rep ? 2 : 0);
            const aniso2 = (lin && safeSlot !== 0) ? (texAnisoMap.get(safeSlot) || 0) : 0;
            const bg = getBg2(ent, sf2, aniso2);
            const stArg = useSt ? ((item.stencilMode >= 1 && item.stencilMode <= 4) ? item.stencilMode : 0) : -1;
            pass.setVertexBuffer(0, vb2);
            pass.setIndexBuffer(ib2, "uint32");
            pass.setPipeline(pipes.getP2(blendIdx, stArg));
            if (useSt) pass.setStencilReference(stArg > 0 ? item.stencilRef : 0);
            pass.setBindGroup(0, bg, [vpOff]);
            pass.drawIndexed(item.indexCount, 1, item.firstIndex, 0, 0);
          } else if (pSeq <= cSeq) {
            const pf = pfxs[cur.pi];
            const idx = cur.pi++;
            const blendIdx = decodeBlend2d(pf.flags);
            const safeSrc = (selfTex !== 0 && pf.srcTexSlot === selfTex) ? 0 : pf.srcTexSlot;
            const ent = texMap.get(safeSrc) || whiteEnt;
            const dEnt = pf.depthTexSlot !== 0 ? depthMap.get(pf.depthTexSlot) : null;
            let pfxBg = ent.bgPfx;
            if (dEnt) {
              const key = `${ent.viewId}:${dEnt.viewId}`;
              pfxBg = pfxTexBgCache.get(key);
              if (!pfxBg) {
                pfxBg = device.createBindGroup({
                  layout: bglPfxTex,
                  entries: [
                    { binding: 0, resource: sampLin },
                    { binding: 1, resource: ent.view },
                    { binding: 2, resource: dEnt.view },
                  ],
                });
                pfxTexBgCache.set(key, pfxBg);
              }
            }
            pass.setScissorRect(0, 0, vpW, vpH);
            pass.setVertexBuffer(0, vbPfx);
            pass.setPipeline(pipes.getPPfx(blendIdx, useSt));
            if (useSt) pass.setStencilReference(0);
            pass.setBindGroup(0, pfxUBg, [idx * M15_PFX_STRIDE]);
            pass.setBindGroup(1, pfxBg);
            pass.draw(6, 1, idx * 6, 0);
          } else {
            const c2 = c2ds[cur.ci];
            const cEnt = c2dShaderCache.get(`${c2.slot}:${c2.gen}`);
            if (cEnt && cEnt.usesScreen && cur.grabbedCi !== cur.ci) {
              return { kind: "grab", ci: cur.ci };
            }
            cur.ci += 1;
            const blendIdx = decodeBlend2d(c2.flags);
            const stArg = useSt ? ((c2.stencilMode >= 1 && c2.stencilMode <= 4) ? c2.stencilMode : 0) : -1;
            const cPipe = getC2dPipe(c2.slot, c2.gen, pipes.fmt, blendIdx, stArg);
            if (!cPipe) continue;
            if ((c2.flags & 32) !== 0) {
              const sc = clampScissor(c2.scX, c2.scY, c2.scW, c2.scH, vpW, vpH);
              if (sc.w <= 0 || sc.h <= 0) continue;
              pass.setScissorRect(sc.x, sc.y, sc.w, sc.h);
            } else {
              pass.setScissorRect(0, 0, vpW, vpH);
            }
            const safeSrc = (selfTex !== 0 && c2.srcTexSlot === selfTex) ? 0 : c2.srcTexSlot;
            const ent = texMap.get(safeSrc) || whiteEnt;
            const dEnt = c2.depthTexSlot !== 0 ? depthMap.get(c2.depthTexSlot) : null;
            const dView = dEnt ? dEnt.view : dummyShadowView;
            const dId = dEnt ? dEnt.viewId : 0;
            const curShV = activeShadowView === shadowView ? shadowView : dummyShadowView;
            const curShId = activeShadowView === shadowView ? curShadowViewId : 0;
            const scView = (cEnt && cEnt.usesScreen && cur.screenView) ? cur.screenView : whiteEnt.view;
            const scId = (cEnt && cEnt.usesScreen && cur.screenView) ? cur.screenViewId : 0;
            const aS=[1,1,1,1],aB=[0,0,0,0],aE=[whiteEnt,whiteEnt,whiteEnt,whiteEnt];
            if(cEnt&&cEnt.usesAux)for(let i=0;i<4;i++){const r=c2.aux[i],sl=r&0xFFFFFF,ok=sl&&sl!==selfTex,t=ok&&texMap.get(sl);if(t){aE[i]=t;aS[i]=(r>>>24)&3;aB[i]=texAnisoMap.get(sl)||0;}}
            const bgKey=`${ent.viewId}:${dId}:${curShId}:${scId}:${aE[0].viewId}:${aE[1].viewId}:${aE[2].viewId}:${aE[3].viewId}:${aS[0]}${aB[0]}:${aS[1]}${aB[1]}:${aS[2]}${aB[2]}:${aS[3]}${aB[3]}`;
            let c2Bg = c2dBgCache.get(bgKey);
            if (!c2Bg) {
              c2Bg = device.createBindGroup({
                layout: bglC2d,
                entries: [
                  { binding: 0, resource: { buffer: ubC2dFrame, offset: 0, size: 32 } },
                  { binding: 1, resource: { buffer: ubC2dParams, offset: 0, size: 256 } },
                  { binding: 2, resource: ent.view },
                  { binding: 3, resource: sampLin },
                  { binding: 4, resource: dView },
                  { binding: 5, resource: curShV },
                  { binding: 6, resource: scView },
                  { binding: 7, resource: aE[0].view },
                  { binding: 8, resource: aE[1].view },
                  { binding: 9, resource: aE[2].view },
                  { binding: 10, resource: aE[3].view },
                  { binding: 11, resource: getGpuSampler(aS[0], aB[0]) },
                  { binding: 12, resource: getGpuSampler(aS[1], aB[1]) },
                  { binding: 13, resource: getGpuSampler(aS[2], aB[2]) },
                  { binding: 14, resource: getGpuSampler(aS[3], aB[3]) },
                ],
              });
              c2dBgCache.set(bgKey, c2Bg);
            }
            pass.setPipeline(cPipe);
            if (useSt) pass.setStencilReference(stArg > 0 ? c2.stencilRef : 0);
            pass.setBindGroup(0, c2Bg, [c2.idx * M15_C2D_FRAME_STRIDE, c2.idx * M15_C2D_PARAMS_STRIDE]);
            if (c2.quadCount > 0) {
              pass.setVertexBuffer(0, vbUnitQuad);
              pass.setVertexBuffer(1, vbC2dQuads, c2.quadByteOff);
              pass.draw(6, c2.quadCount, 0, 0);
            } else {
              pass.setVertexBuffer(0, vbC2d);
              pass.draw(6, 1, c2.idx * 6, 0);
            }
          }
        }
        return null;
      };

      const run2dPass = (colorTex, colorView, colorFmt, colorLoadOp, colorClear, pipes, rtSlot, vpW, vpH, overlayMode) => {
        const useSt = d2x.some((it) => ((it.flags >>> 8) & 255) === rtSlot && (overlayMode === null || ((it.flags & 1) !== 0) === overlayMode) && it.stencilMode !== 0)
          || c2ds.some((c2) => c2.targetRt === rtSlot && (overlayMode === null || ((c2.flags & 1) !== 0) === overlayMode) && c2.stencilMode !== 0);
        const stView = useSt ? ensureStencilView(rtSlot, vpW, vpH) : null;
        let stLoad = stencilInited.has(rtSlot) ? "load" : "clear";
        let stClear = 0;
        let cLoad = colorLoadOp;
        const cur = { di: 0, pi: 0, ci: 0, grabbedCi: -1, screenView: null, screenViewId: 0 };
        while (true) {
          const att = { view: colorView, loadOp: cLoad, storeOp: "store" };
          if (cLoad === "clear") att.clearValue = colorClear;
          const desc = { colorAttachments: [att] };
          if (useSt) {
            desc.depthStencilAttachment = { view: stView, stencilLoadOp: stLoad, stencilStoreOp: "store", stencilClearValue: stClear };
            stencilInited.add(rtSlot);
          }
          const pass = enc.beginRenderPass(desc);
          const req = emit2dAndPfx(pass, pipes, rtSlot, vpW, vpH, overlayMode, useSt, cur);
          pass.end();
          if (req === null) break;
          if (req.kind === "grab") {
            const grab = ensureScreenGrab(rtSlot, colorFmt, vpW, vpH);
            enc.copyTextureToTexture({ texture: colorTex }, { texture: grab.tex }, [vpW, vpH, 1]);
            cur.grabbedCi = req.ci;
            cur.screenView = grab.view;
            cur.screenViewId = grab.viewId;
            cLoad = "load";
            stLoad = "load";
          } else {
            cLoad = "load";
            stLoad = "clear";
            stClear = req.val;
            cur.grabbedCi = -1;
          }
        }
      };

      // 2. Offscreen GPU RenderTexture2D passes ordered by `passOrder` + topological depth/color-copy order so producers populate texMap/depthMap before consumers (W02/W03).
      const byPass = [...rtds].sort((a, b) => (a.passOrder || 0x7FFFFFFF) - (b.passOrder || 0x7FFFFFFF));
      rtBySlot.clear(); for (const rt of byPass) rtBySlot.set(rt.rtSlot, rt);
      orderedRts.length = 0; rtVisited.clear(); rtVisiting.clear();
      const visitRt = (rt) => {
        if (!rt || rtVisited.has(rt.rtSlot) || rtVisiting.has(rt.rtSlot)) return;
        rtVisiting.add(rt.rtSlot);
        if (rt.copyDepthFromRt > 0 && rt.copyDepthFromRt !== rt.rtSlot) {
          visitRt(rtBySlot.get(rt.copyDepthFromRt));
        }
        if (rt.copyColorFromRt > 0 && rt.copyColorFromRt !== rt.rtSlot) {
          visitRt(rtBySlot.get(rt.copyColorFromRt));
        }
        rtVisiting.delete(rt.rtSlot);
        rtVisited.add(rt.rtSlot);
        orderedRts.push(rt);
      };
      for (const rt of byPass) visitRt(rt);
      copiedDepthRts.clear();
      copiedColorRts.clear();
      for (const rt of orderedRts) {
        const entry = rtMap.get(rt.rtSlot);
        if (!entry) continue;
        const rtColorFmt = rt.hdr ? "rgba16float" : "rgba8unorm";
        const rtPipes = getPipesForFormat(rtColorFmt, "depth32float");
        const srcCached = rtCache.get(rt.rtSlot);
        run2dPass(srcCached.colorTex, entry.colorView, rtColorFmt, copiedColorRts.has(rt.rtSlot) ? "load" : "clear", unpackClear(rt.clearRgba), rtPipes, rt.rtSlot, rt.width, rt.height, false);
        const has3dP0 = d3x.some((item) => (item.targetRt & 0xFF) === rt.rtSlot && (item.texSlot & 0x01000000) === 0);
        const has3dP1 = d3x.some((item) => (item.targetRt & 0xFF) === rt.rtSlot && (item.texSlot & 0x01000000) !== 0);
        const rtHasSky = (ex.hasSkybox & 1) !== 0 && (ex.hasSkybox >>> 8) === rt.rtSlot;
        if (has3dP0 || rtHasSky) {
          const rp3 = enc.beginRenderPass({
            colorAttachments: [{ view: entry.colorView, loadOp: "load", storeOp: "store" }],
            depthStencilAttachment: { view: entry.depthView, depthClearValue: 1.0, depthLoadOp: copiedDepthRts.has(rt.rtSlot) ? "load" : "clear", depthStoreOp: "store" },
          });
          emit3dList(rp3, rtPipes, rt.rtSlot, rtHasSky, 0);
          rp3.end();
        } else if (rt.depthTexSlot !== 0 && !copiedDepthRts.has(rt.rtSlot)) {
          const rpd = enc.beginRenderPass({
            colorAttachments: [],
            depthStencilAttachment: { view: entry.depthView, depthClearValue: 1.0, depthLoadOp: "clear", depthStoreOp: "store" },
          });
          rpd.end();
        }
        if (srcCached) {
          for (const dstRt of orderedRts) {
            if (dstRt.copyDepthFromRt === rt.rtSlot && dstRt.rtSlot !== rt.rtSlot) {
              const dstCached = rtCache.get(dstRt.rtSlot);
              if (dstCached && dstCached.w === srcCached.w && dstCached.h === srcCached.h) {
                enc.copyTextureToTexture({ texture: srcCached.depthTex }, { texture: dstCached.depthTex }, [srcCached.w, srcCached.h, 1]);
                copiedDepthRts.add(dstRt.rtSlot);
                if (dstRt.depthTexSlot !== 0) depthMap.set(dstRt.depthTexSlot, { view: dstCached.depthView, viewId: dstCached.depthViewId });
              }
            }
          }
        }
        if (has3dP1) {
          const rp3p1 = enc.beginRenderPass({
            colorAttachments: [{ view: entry.colorView, loadOp: "load", storeOp: "store" }],
            depthStencilAttachment: { view: entry.depthView, depthLoadOp: "load", depthStoreOp: "store" },
          });
          emit3dList(rp3p1, rtPipes, rt.rtSlot, false, 1);
          rp3p1.end();
        }
        if (rt.depthTexSlot !== 0 && !copiedDepthRts.has(rt.rtSlot)) depthMap.set(rt.depthTexSlot, { view: entry.depthView, viewId: entry.depthViewId });
        const hasRtPfx = pfxs.some((pf) => pf.targetRt === rt.rtSlot && (pf.flags & 1) !== 0);
        const hasRtOverlay2d = d2x.some((item) => ((item.flags >>> 8) & 255) === rt.rtSlot && (item.flags & 1) !== 0);
        const hasRtC2d = c2ds.some((c2) => c2.targetRt === rt.rtSlot && (c2.flags & 1) !== 0);
        if (hasRtPfx || hasRtOverlay2d || hasRtC2d) {
          run2dPass(srcCached.colorTex, entry.colorView, rtColorFmt, "load", null, rtPipes, rt.rtSlot, rt.width, rt.height, true);
        }
        if (srcCached) {
          for (const dstRt of orderedRts) {
            if (dstRt.copyColorFromRt === rt.rtSlot && dstRt.rtSlot !== rt.rtSlot) {
              const dstCached = rtCache.get(dstRt.rtSlot);
              if (dstCached && dstCached.w === srcCached.w && dstCached.h === srcCached.h && dstCached.hdr === srcCached.hdr) {
                enc.copyTextureToTexture({ texture: srcCached.colorTex }, { texture: dstCached.colorTex }, [srcCached.w, srcCached.h, 1]);
                copiedColorRts.add(dstRt.rtSlot);
              }
            }
          }
        }
        if (rt.texSlot !== 0) texMap.set(rt.texSlot, entry.ent);
      }

      // 3. Main canvas pass (clear + bg 2D/PostFX -> depth-attached 3D + skybox -> overlay 2D/PostFX HUD).
      const mainPipes = getPipesForFormat(format, "depth24plus");
      const targetTex = ctx.getCurrentTexture();
      const targetView = targetTex.createView();
      run2dPass(targetTex, targetView, format, "clear", unpackClear(d.clearRgba), mainPipes, 0, curW, curH, false);

      const passMain3d = enc.beginRenderPass({
        colorAttachments: [{ view: targetView, loadOp: "load", storeOp: "store" }],
        depthStencilAttachment: { view: depthView, depthClearValue: 1.0, depthLoadOp: "clear", depthStoreOp: "store" },
      });
      const mainHasSky = (ex.hasSkybox & 1) !== 0 && (ex.hasSkybox >>> 8) === 0;
      emit3dList(passMain3d, mainPipes, 0, mainHasSky);
      passMain3d.end();

      run2dPass(targetTex, targetView, format, "load", null, mainPipes, 0, curW, curH, true);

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
      if (cd.width < 1 || cd.height < 1 || cd.mipCount < 1 || cd.mipCount > 16) continue;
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
      const cAniso = ((cd.pad || 0) >>> 2) & 7, cSflags = (cd.pad || 0) & 3;
      const same = cached?.isCompressed && cached.w === cd.width && cached.h === cd.height && cached.fmt === cd.fmt && (cached.mipCount || 1) === validMips;
      if (same && cached.byteLen === cd.byteLen && cached.h1 === h1 && cached.h2 === h2) { cached.aniso = cAniso; cached.sflags = cSflags; continue; }
      if (!same) {
        if (cached) { cached.tex.destroy(); invalidated = true; }
        const t = device.createTexture({ size: [cd.width, cd.height], mipLevelCount: validMips, format: gpuFmts[cd.fmt], usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST });
        const tv = t.createView();
        cached = { tex: t, view: tv, w: cd.width, h: cd.height, fmt: cd.fmt, mipCount: validMips, byteLen: cd.byteLen, h1, h2, aniso: cAniso, sflags: cSflags, isCompressed: true, ent: makeTexEntries(tv) };
        texCache.set(cd.slot, cached);
      } else { cached.aniso = cAniso; cached.sflags = cSflags; cached.byteLen = cd.byteLen; cached.h1 = h1; cached.h2 = h2; }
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
      pbrBgCache.clear();
      pfxTexBgCache.clear();
      c3dTexBgCache.clear();
      c3dShBgCache.clear();
      c2dBgCache.clear();
      bg2Cache.clear();
    }
  };
  const resize = (newW, newH, dpr = 1) => {
    const scale = (typeof dpr === "number" && Number.isFinite(dpr) && dpr > 0) ? dpr : 1;
    const pw = Math.max(1, Math.min(8192, Math.round(newW * scale)));
    const ph = Math.max(1, Math.min(8192, Math.round(newH * scale)));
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
      pbrBgCache.clear();
      pfxTexBgCache.clear();
      c2dBgCache.clear();
      bg2Cache.clear();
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
}

const DOM_CODE_TO_KEY_INDEX = (() => {
  const m = {};
  for (let i = 0; i < 26; i++) m[`Key${String.fromCharCode(65 + i)}`] = i;
  for (let i = 0; i < 10; i++) m[`Digit${i}`] = 26 + i;
  const tail = [
    "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight",
    "Space", "Enter", "Escape", "Tab", "Backspace", "Delete",
    "ShiftLeft", "ShiftRight", "ControlLeft", "ControlRight",
    "AltLeft", "AltRight", "MetaLeft", "MetaRight",
  ];
  tail.forEach((k, i) => { m[k] = 36 + i; });
  for (let i = 0; i < 12; i++) m[`F${i + 1}`] = 54 + i;
  const rest = [
    "Home", "End", "PageUp", "PageDown", "Insert",
    "Minus", "Equal", "BracketLeft", "BracketRight", "Backslash",
    "Semicolon", "Quote", "Comma", "Period", "Slash", "Backquote",
  ];
  rest.forEach((k, i) => { m[k] = 66 + i; });
  return Object.freeze(m);
})();

const WEB_MOUSE_CURSORS = Object.freeze([
  "default", "pointer", "text", "crosshair",
  "ew-resize", "ns-resize", "nesw-resize", "nwse-resize",
  "grab", "grabbing", "not-allowed",
]);

export const WEB_INPUT_PACKET_EX_BYTES = 308;

function domCodeToKeyIndex(code) {
  return Object.prototype.hasOwnProperty.call(DOM_CODE_TO_KEY_INDEX, code)
    ? DOM_CODE_TO_KEY_INDEX[code]
    : -1;
}

const DOM_BTN_TO_MASK = [1, 4, 2, 8, 16];

// W3C Standard Gamepad button index for each fletch.GamepadButton slot (0..15).
// Buttons 6/7 in W3C Standard are analog triggers mapped to axes[4]/axes[5].
const W3C_STD_BTN_FOR_FLETCH = [0, 1, 2, 3, 4, 5, 8, 9, 16, 10, 11, 12, 15, 13, 14, 17];

export function attachWebInputListeners(canvas, state = null, options = {}) {
  const touchEmulatesMouse = options?.touchEmulatesMouse !== false;
  const inp = state || {
    keys: new Set(),
    pressed: new Set(),
    repeat: new Set(),
    modifiers: 0,
    mouseX: 0,
    mouseY: 0,
    mouseDown: false,
    wheelX: 0,
    wheelY: 0,
    touches: new Map(),
    gamepads: [],
  };
  if (!inp.pressed) inp.pressed = new Set();
  if (!inp.repeat) inp.repeat = new Set();
  if (typeof inp.modifiers !== "number") inp.modifiers = 0;
  if (!inp.touches) inp.touches = new Map();
  if (!inp.gamepads) inp.gamepads = [];
  if (typeof inp.mouseButtons !== "number") inp.mouseButtons = inp.mouseDown ? 1 : 0;
  const win = typeof window !== "undefined" ? window : null;
  const syncMods = (ev) => {
    inp.modifiers = (ev.shiftKey ? 1 : 0) | (ev.ctrlKey ? 2 : 0) | (ev.altKey ? 4 : 0) | (ev.metaKey ? 8 : 0);
  };
  const onKeyDown = (ev) => {
    syncMods(ev);
    if (!inp.keys.has(ev.code)) inp.pressed.add(ev.code);
    if (ev.repeat) inp.repeat.add(ev.code);
    inp.keys.add(ev.code);
  };
  const onKeyUp = (ev) => {
    syncMods(ev);
    inp.keys.delete(ev.code);
  };
  const onBlur = () => {
    inp.keys.clear();
    inp.pressed.clear();
    inp.repeat.clear();
    inp.modifiers = 0;
    inp.mouseButtons = 0;
    inp.mouseDown = false;
    inp.touches.clear();
  };
  let curCanvas = canvas;
  const onMouseMove = (ev) => {
    const r = curCanvas?.getBoundingClientRect ? curCanvas.getBoundingClientRect() : { left: 0, top: 0 };
    inp.mouseX = ev.clientX - r.left;
    inp.mouseY = ev.clientY - r.top;
    if (typeof ev.buttons === "number" && Number.isFinite(ev.buttons)) {
      inp.mouseButtons = ev.buttons & 31;
      inp.mouseDown = inp.mouseButtons !== 0;
    }
  };
  const onMouseDown = (ev) => {
    if (typeof ev?.buttons === "number" && Number.isFinite(ev.buttons)) {
      inp.mouseButtons = ev.buttons & 31;
    } else if (Number.isInteger(ev?.button) && ev.button >= 0 && ev.button < 5) {
      inp.mouseButtons |= DOM_BTN_TO_MASK[ev.button];
    }
    inp.mouseDown = inp.mouseButtons !== 0;
  };
  const onMouseUp = (ev) => {
    if (typeof ev?.buttons === "number" && Number.isFinite(ev.buttons)) {
      inp.mouseButtons = ev.buttons & 31;
    } else if (Number.isInteger(ev?.button) && ev.button >= 0 && ev.button < 5) {
      inp.mouseButtons &= ~DOM_BTN_TO_MASK[ev.button];
    }
    inp.mouseDown = inp.mouseButtons !== 0;
  };
  const onWheel = (ev) => {
    inp.wheelX = (inp.wheelX || 0) + (ev.deltaX || 0);
    inp.wheelY = (inp.wheelY || 0) + (ev.deltaY || 0);
  };
  const updateTouches = (ev, active) => {
    const r = curCanvas?.getBoundingClientRect ? curCanvas.getBoundingClientRect() : { left: 0, top: 0 };
    const list = ev.changedTouches || [];
    for (let i = 0; i < list.length; i++) {
      const t = list[i];
      if (!active) {
        inp.touches.delete(t.identifier);
      } else if (inp.touches.has(t.identifier) || inp.touches.size < 10) {
        const tx = t.clientX - r.left;
        const ty = t.clientY - r.top;
        inp.touches.set(t.identifier, { id: t.identifier | 0, x: Number.isFinite(tx) ? tx : 0, y: Number.isFinite(ty) ? ty : 0 });
      }
    }
    if (touchEmulatesMouse) {
      const first = inp.touches.values().next().value;
      if (first) {
        inp.mouseX = first.x;
        inp.mouseY = first.y;
      }
    }
  };
  const onTouchStart = (ev) => { if (ev.cancelable) ev.preventDefault(); updateTouches(ev, true); };
  const onTouchMove = (ev) => { if (ev.cancelable) ev.preventDefault(); updateTouches(ev, true); };
  const onTouchEnd = (ev) => { updateTouches(ev, false); };
  const onTouchCancel = (ev) => { updateTouches(ev, false); };
  win?.addEventListener?.("keydown", onKeyDown);
  win?.addEventListener?.("keyup", onKeyUp);
  const doc = typeof document !== "undefined" ? document : null;
  const onVis = () => { if (doc?.hidden) onBlur(); };
  win?.addEventListener?.("blur", onBlur);
  doc?.addEventListener?.("visibilitychange", onVis);
  win?.addEventListener?.("mouseup", onMouseUp);
  const bindC = (c, on) => {
    const f = on ? "addEventListener" : "removeEventListener";
    for (const [e, h, o] of [["mousemove", onMouseMove], ["mousedown", onMouseDown], ["wheel", onWheel, on && { passive: true }], ["touchstart", onTouchStart, on && { passive: false }], ["touchmove", onTouchMove, on && { passive: false }], ["touchend", onTouchEnd], ["touchcancel", onTouchCancel]]) c?.[f]?.(e, h, o || undefined);
  };
  bindC(curCanvas, true);
  let pktBuf = null, pktU32 = null, pktI32 = null, pktF32 = null;
  return {
    state: inp,
    pollGamepads() {
      const out = [null, null, null, null];
      if (typeof globalThis.navigator?.getGamepads === "function") {
        const pads = globalThis.navigator.getGamepads() || [];
        for (let i = 0; i < 4; i++) {
          out[i] = pads[i] && pads[i].connected !== false ? pads[i] : null;
        }
      }
      inp.gamepads = out;
      return out;
    },
    writePacketEx(memory, ptr, flags = 0, backingScale = 1) {
      if (memory.buffer !== pktBuf) {
        pktBuf = memory.buffer;
        pktU32 = new Uint32Array(pktBuf);
        pktI32 = new Int32Array(pktBuf);
        pktF32 = new Float32Array(pktBuf);
      }
      const p4 = ptr >>> 2, n4 = WEB_INPUT_PACKET_EX_BYTES >>> 2;
      const u32 = pktU32.subarray(p4, p4 + n4);
      const i32 = pktI32.subarray(p4, p4 + n4);
      const f32 = pktF32.subarray(p4, p4 + n4);
      u32.fill(0);
      for (const code of inp.keys) {
        const ki = domCodeToKeyIndex(code);
        if (ki >= 0 && ki < 82) u32[ki >>> 5] |= 1 << (ki & 31);
      }
      for (const code of inp.pressed) {
        const ki = domCodeToKeyIndex(code);
        if (ki >= 0 && ki < 82) u32[3 + (ki >>> 5)] |= 1 << (ki & 31);
      }
      for (const code of inp.repeat) {
        const ki = domCodeToKeyIndex(code);
        if (ki >= 0 && ki < 82) u32[6 + (ki >>> 5)] |= 1 << (ki & 31);
      }
      inp.pressed.clear();
      inp.repeat.clear();
      // By default (touchEmulatesMouse=true) active touches OR MouseButton.Left (bit 0) for single-pointer UI.
      u32[9] = ((inp.mouseButtons & 31) | (touchEmulatesMouse && inp.touches.size > 0 ? 1 : 0)) >>> 0;
      f32[10] = Number.isFinite(inp.mouseX) ? inp.mouseX : 0;
      f32[11] = Number.isFinite(inp.mouseY) ? inp.mouseY : 0;
      f32[12] = Number.isFinite(inp.wheelX) ? inp.wheelX : 0;
      f32[13] = Number.isFinite(inp.wheelY) ? inp.wheelY : 0;
      inp.wheelX = 0;
      inp.wheelY = 0;
      u32[14] = inp.modifiers >>> 0;
      f32[15] = Number.isFinite(backingScale) && backingScale > 0 ? backingScale : 1;
      let gpMask = 0;
      const pads = this.pollGamepads();
      for (let pi = 0; pi < 4; pi++) {
        const gp = pads[pi];
        if (!gp) continue;
        gpMask |= 1 << pi;
        let btns = 0;
        const gBtns = gp.buttons || [];
        const gAxes = gp.axes || [];
        const isStandard = gp.mapping === "standard";
        if (isStandard) {
          for (let fi = 0; fi < 16; fi++) {
            const bi = W3C_STD_BTN_FOR_FLETCH[fi];
            if (bi < gBtns.length && gBtns[bi]?.pressed) btns |= 1 << fi;
          }
        } else {
          const bl = Math.min(16, gBtns.length);
          for (let bi = 0; bi < bl; bi++) {
            if (gBtns[bi]?.pressed) btns |= 1 << bi;
          }
        }
        u32[18 + pi] = btns >>> 0;
        const stickCount = Math.min(4, gAxes.length);
        for (let ai = 0; ai < stickCount; ai++) {
          const av = gAxes[ai];
          f32[22 + pi * 6 + ai] = Number.isFinite(av) ? Math.max(-1, Math.min(1, av)) : 0;
        }
        const useBtnTriggers = isStandard;
        if (useBtnTriggers) {
          const ltRaw = gBtns[6] ? (typeof gBtns[6].value === "number" ? gBtns[6].value : (gBtns[6].pressed ? 1 : 0)) : 0;
          const rtRaw = gBtns[7] ? (typeof gBtns[7].value === "number" ? gBtns[7].value : (gBtns[7].pressed ? 1 : 0)) : 0;
          f32[22 + pi * 6 + 4] = Number.isFinite(ltRaw) ? Math.max(0, Math.min(1, ltRaw)) : 0;
          f32[22 + pi * 6 + 5] = Number.isFinite(rtRaw) ? Math.max(0, Math.min(1, rtRaw)) : 0;
        } else {
          for (let ai = 4; ai < Math.min(6, gAxes.length); ai++) {
            const av = gAxes[ai];
            f32[22 + pi * 6 + ai] = Number.isFinite(av) ? Math.max(-1, Math.min(1, av)) : 0;
          }
        }
      }
      u32[16] = (flags | ((gpMask & 1) !== 0 ? 8 : 0)) >>> 0;
      u32[17] = gpMask >>> 0;
      let ti = 0;
      for (const tp of inp.touches.values()) {
        if (ti >= 10) break;
        i32[47 + ti] = tp.id | 0;
        f32[57 + ti * 2] = Number.isFinite(tp.x) ? tp.x : 0;
        f32[57 + ti * 2 + 1] = Number.isFinite(tp.y) ? tp.y : 0;
        ti += 1;
      }
      u32[46] = ti >>> 0;
    },
    rebindCanvas(next) {
      if (!next || next === curCanvas) return;
      bindC(curCanvas, false);
      curCanvas = next;
      bindC(curCanvas, true);
    },
    dispose() {
      win?.removeEventListener?.("keydown", onKeyDown);
      win?.removeEventListener?.("keyup", onKeyUp);
      win?.removeEventListener?.("blur", onBlur);
      doc?.removeEventListener?.("visibilitychange", onVis);
      win?.removeEventListener?.("mouseup", onMouseUp);
      bindC(curCanvas, false);
    },
  };
}

export function createWebHostHelpers() {
  return {
    domCodeToKeyIndex(code) {
      return domCodeToKeyIndex(code);
    },
    setMouseCursor(element, cursor) {
      if (!element || !element.style) return false;
      const css = (typeof cursor === "number" && cursor >= 0 && cursor < WEB_MOUSE_CURSORS.length)
        ? WEB_MOUSE_CURSORS[cursor]
        : (WEB_MOUSE_CURSORS.includes(cursor) ? cursor : "default");
      element.style.cursor = css;
      return true;
    },
    backingScale() {
      const dpr = Number(globalThis.devicePixelRatio);
      return Number.isFinite(dpr) && dpr > 0 ? Math.min(8, Math.max(0.25, dpr)) : 1;
    },
    async fetchBytes(url) {
      const res = await fetch(url);
      if (!res.ok) throw new Error(`fetch ${url} failed (${res.status})`);
      return new Uint8Array(await res.arrayBuffer());
    },
    storageGet(key) {
      try { return globalThis.localStorage?.getItem(key) ?? null; } catch { return null; }
    },
    storageSet(key, value) {
      try {
        const ls = globalThis.localStorage;
        if (!ls) return false;
        ls.setItem(key, String(value));
        return true;
      } catch { return false; }
    },
    storageRemove(key) {
      try {
        const ls = globalThis.localStorage;
        if (!ls) return false;
        ls.removeItem(key);
        return true;
      } catch { return false; }
    },
    urlParams() {
      const merged = new URLSearchParams();
      const searchKeys = new Set();
      const sp = new URLSearchParams(globalThis.location?.search || "");
      for (const [k, v] of sp.entries()) {
        merged.append(k, v);
        searchKeys.add(k);
      }
      const hash = globalThis.location?.hash || "";
      const qIdx = hash.indexOf("?");
      const hashQuery = qIdx >= 0
        ? hash.slice(qIdx + 1)
        : (!hash.startsWith("#/") && hash.includes("=") ? hash.slice(1) : "");
      if (hashQuery) {
        const hp = new URLSearchParams(hashQuery);
        for (const [k, v] of hp.entries()) {
          if (!searchKeys.has(k)) merged.append(k, v);
        }
      }
      return merged;
    },
    urlHash() {
      return globalThis.location?.hash || "";
    },
    setUrlHash(hash) {
      if (!globalThis.location) return false;
      const s = typeof hash === "string" ? hash : String(hash ?? "");
      if (s.length > 2048) return false;
      const norm = s.length === 0 ? "" : (s.startsWith("#") ? s : `#${s}`);
      try {
        globalThis.location.hash = norm;
        return true;
      } catch {
        return false;
      }
    },
    replaceUrl(url) {
      if (typeof url !== "string" || url.length === 0 || url.length > 2048) return false;
      for (let i = 0; i < url.length; i++) {
        const c = url.charCodeAt(i);
        if (c <= 0x20 || c === 0x7F || c === 0x22 || c === 0x27 || c === 0x60) return false;
      }
      if (!globalThis.history || typeof globalThis.history.replaceState !== "function") return false;
      try {
        const loc = globalThis.location;
        const base = loc?.href || "http://localhost/";
        const baseUrl = new URL(base);
        const baseOrigin = (loc?.origin && loc.origin !== "null") ? loc.origin : baseUrl.origin;
        if (baseOrigin === "null") {
          if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(url) || url.startsWith("//") || url.startsWith("/\\") || url.startsWith("\\\\")) {
            return false;
          }
        } else {
          const parsed = new URL(url, base);
          if ((parsed.protocol !== "http:" && parsed.protocol !== "https:") || parsed.origin !== baseOrigin) {
            return false;
          }
        }
        globalThis.history.replaceState(null, "", url);
        return true;
      } catch {
        return false;
      }
    },
    playGamepadRumble(pad, leftMotor, rightMotor, durationSec) {
      if (!Number.isInteger(pad) || pad < 0 || pad >= 4) return false;
      if (typeof globalThis.navigator?.getGamepads !== "function") return false;
      const lm = Number.isFinite(leftMotor) ? Math.max(0, Math.min(1, leftMotor)) : 0;
      const rm = Number.isFinite(rightMotor) ? Math.max(0, Math.min(1, rightMotor)) : 0;
      const dur = Number.isFinite(durationSec) ? Math.max(0, Math.min(60, durationSec)) : 0;
      try {
        const pads = globalThis.navigator.getGamepads();
        const gp = pads ? pads[pad] : null;
        if (!gp || gp.connected === false) return false;
        const act = gp.vibrationActuator;
        if (!act || typeof act.playEffect !== "function") return false;
        const durMs = dur <= 0 ? 0 : Math.max(1, Math.round(dur * 1000));
        if (durMs <= 0 || (lm === 0 && rm === 0)) {
          if (typeof act.reset !== "function") return false;
          Promise.resolve(act.reset()).catch(() => {});
          return true;
        }
        Promise.resolve(act.playEffect("dual-rumble", {
          startDelay: 0,
          duration: durMs,
          strongMagnitude: lm,
          weakMagnitude: rm,
        })).catch(() => {});
        return true;
      } catch {
        return false;
      }
    },
    async clipboardReadText() {
      if (!globalThis.navigator?.clipboard?.readText) return null;
      try { return await globalThis.navigator.clipboard.readText(); } catch { return null; }
    },
    async clipboardWriteText(text) {
      if (!globalThis.navigator?.clipboard?.writeText) return false;
      try { await globalThis.navigator.clipboard.writeText(String(text)); return true; } catch { return false; }
    },
    openUrl(url) {
      if (typeof url !== "string" || url.length === 0 || url.length > 2048) return false;
      for (let i = 0; i < url.length; i++) {
        const c = url.charCodeAt(i);
        if (c <= 0x20 || c === 0x7F || c === 0x22 || c === 0x27 || c === 0x60) return false;
      }
      const lower = url.toLowerCase();
      if (!((lower.startsWith("http://") && url.length > 7) || (lower.startsWith("https://") && url.length > 8) || (lower.startsWith("mailto:") && url.length > 7))) {
        return false;
      }
      if (typeof globalThis.open !== "function") return false;
      try {
        globalThis.open(url, "_blank", "noopener,noreferrer");
        return true;
      } catch {
        return false;
      }
    },
    attachFileDrop(element, onFiles) {
      if (!element || typeof element.addEventListener !== "function" || typeof onFiles !== "function") {
        return () => {};
      }
      const onDragOver = (ev) => {
        ev.preventDefault();
        if (ev.dataTransfer) ev.dataTransfer.dropEffect = "copy";
      };
      const onDrop = (ev) => {
        ev.preventDefault();
        const files = ev.dataTransfer?.files ? Array.from(ev.dataTransfer.files) : [];
        if (files.length > 0) onFiles(files);
      };
      element.addEventListener("dragover", onDragOver);
      element.addEventListener("drop", onDrop);
      return () => {
        element.removeEventListener?.("dragover", onDragOver);
        element.removeEventListener?.("drop", onDrop);
      };
    },
    openFilePicker({ accept = "", multiple = false } = {}) {
      if (typeof document === "undefined" || !document.body) return Promise.resolve([]);
      return new Promise((resolve) => {
        const input = document.createElement("input");
        input.type = "file";
        if (accept) input.accept = String(accept);
        if (multiple) input.multiple = true;
        input.style.display = "none";
        let settled = false;
        const finish = (files) => {
          if (settled) return;
          settled = true;
          try { input.remove(); } catch {}
          resolve(files);
        };
        input.addEventListener("change", () => finish(input.files ? Array.from(input.files) : []), { once: true });
        input.addEventListener("cancel", () => finish([]), { once: true });
        document.body.appendChild(input);
        try {
          input.click();
        } catch {
          finish([]);
        }
      });
    },
    downloadBlob(filename, bytes, mime = "application/octet-stream") {
      if (typeof document === "undefined" || !document.body || typeof Blob === "undefined" || typeof URL?.createObjectURL !== "function") return false;
      const blob = bytes instanceof Blob ? bytes : new Blob([bytes], { type: mime });
      const url = URL.createObjectURL(blob);
      let removed = false;
      const a = document.createElement("a");
      try {
        a.href = url;
        a.download = filename;
        a.style.display = "none";
        document.body.appendChild(a);
        a.click();
      } catch {
        try { URL.revokeObjectURL(url); } catch {}
        return false;
      } finally {
        try { a.remove(); removed = true; } catch {}
      }
      if (removed) {
        setTimeout(() => { try { URL.revokeObjectURL(url); } catch {} }, 15000);
      }
      return true;
    },
  };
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
  let glMod = null;
  const handleContextRestored = (ev) => {
    if (!disposed && active && active.name === "webgl2" && glMod) {
      try { active.dispose(); } catch {}
      const rebuilt = glMod.createM15WebGl2Backend(activeCanvas, curW, curH, glOpts, GL2_SHARED);
      if (rebuilt) active = rebuilt;
    }
    if (!disposed && typeof onContextRestored === "function") onContextRestored(ev);
  };
  const glOpts = { onContextLost, onContextRestored: handleContextRestored, onDeviceLost };
  const handleGpuLost = async (info) => {
    if (!disposed && preferredBackend === "auto" && fallbackOnLost && active && active.name === "webgpu") {
      const prevCanvas = activeCanvas;
      try { active.dispose(); } catch {}
      glMod = await loadWebGl2();
      if (disposed) return;
      let glBackend = glMod.createM15WebGl2Backend(activeCanvas, curW, curH, glOpts, GL2_SHARED);
      if (!glBackend && activeCanvas.parentNode && typeof document !== "undefined" && typeof document.createElement === "function") {
        const nextCanvas = document.createElement("canvas");
        nextCanvas.id = activeCanvas.id;
        nextCanvas.className = activeCanvas.className;
        nextCanvas.style.cssText = activeCanvas.style.cssText;
        nextCanvas.width = curW;
        nextCanvas.height = curH;
        nextCanvas.tabIndex = activeCanvas.tabIndex;
        if (activeCanvas.ariaLabel) nextCanvas.ariaLabel = activeCanvas.ariaLabel;
        activeCanvas.parentNode.replaceChild(nextCanvas, activeCanvas);
        activeCanvas = nextCanvas;
        glBackend = glMod.createM15WebGl2Backend(activeCanvas, curW, curH, glOpts, GL2_SHARED);
      }
      if (glBackend) {
        active = glBackend;
        if (typeof onFallback === "function") {
          onFallback({ backend: "webgl2", canvas: activeCanvas, previousCanvas: prevCanvas, info });
        }
      }
    }
    if (!disposed && typeof onDeviceLost === "function") onDeviceLost(info);
  };
  if (preferredBackend === "auto" || preferredBackend === "webgpu") {
    active = await createM15WebGpuBackend(activeCanvas, curW, curH, { allowSoftwareAdapter, onDeviceLost: handleGpuLost, onUncapturedError });
    if (!active && preferredBackend === "webgpu") throw new Error("WebGPU requested but unavailable for M15");
  }
  if (!active && (preferredBackend === "auto" || preferredBackend === "webgl2")) {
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

export async function mountM15Web({
  wasmUrl,
  canvas,
  width = 640,
  height = 480,
  preferredBackend = "auto",
  allowSoftwareAdapter = false,
  fallbackOnLost = true,
  onFallback = null,
  onDeviceLost = null,
  onUncapturedError = null,
  onContextLost = null,
  onContextRestored = null,
  observeResize = false,
  limits = null,
  onBeforeRender = null,
  onFrame = null,
}) {
  const res = await fetch(wasmUrl);
  if (!res.ok) throw new Error(`fetch ${wasmUrl} failed (${res.status})`);
  const bytes = await res.arrayBuffer();
  const { instance } = await WebAssembly.instantiate(bytes, {});
  const e = instance.exports;
  if (typeof e.__wasm_call_ctors === "function") e.__wasm_call_ctors();

  const s = allocM15Scratch(e, limits);
  let ro = null;
  let backend = null;
  const wrappedOnFallback = (ev) => {
    if (ro && ev && ev.canvas) { ro.disconnect(); ro.observe(ev.canvas); }
    if (typeof onFallback === "function") onFallback(ev);
  };
  try {
    backend = await createM15WebRenderer({
      canvas, width, height, preferredBackend, allowSoftwareAdapter,
      fallbackOnLost, onFallback: wrappedOnFallback, onDeviceLost, onUncapturedError,
      onContextLost, onContextRestored,
    });
  } catch (err) {
    freeM15Scratch(e, s);
    throw err;
  }

  if (observeResize && typeof ResizeObserver === "function") {
    ro = new ResizeObserver((entries) => {
      const cr = entries && entries[0] && entries[0].contentRect;
      if (cr && cr.width > 0 && cr.height > 0) {
        backend.resize(cr.width, cr.height, (typeof window !== "undefined" && window.devicePixelRatio) || 1);
      }
    });
    ro.observe(backend.canvas);
  }

  let tick = 0;
  let rafId = 0;
  let disposed = false;
  function stepFrame() {
    if (disposed) return;
    if (onBeforeRender) onBeforeRender(e, s, backend, tick >>> 0);
    const out = backend.render(e, s, tick >>> 0);
    if (out && onFrame) onFrame(out);
    if (disposed) return;
    tick = (tick + 1) >>> 0;
    rafId = requestAnimationFrame(stepFrame);
  }
  const dispose = () => {
    if (disposed) return;
    disposed = true;
    cancelAnimationFrame(rafId);
    if (ro) { ro.disconnect(); ro = null; }
    backend.dispose();
    freeM15Scratch(e, s);
  };
  try {
    stepFrame();
  } catch (err) {
    dispose();
    throw err;
  }

  return {
    get backend() { return backend.backend; },
    get canvas() { return backend.canvas; },
    get compressedTexMask() { return backend.compressedTexMask; },
    isLost: () => backend.isLost(),
    resize: (newW, newH, dpr = 1) => backend.resize(newW, newH, dpr),
    syncMeshes: backend.syncMeshes,
    syncCompressedTextures: backend.syncCompressedTextures,
    syncShaders2D: backend.syncShaders2D,
    syncShaders3D: backend.syncShaders3D,
    setExt3D: backend.setExt3D,
    setExt3DPalette: backend.setExt3DPalette,
    syncTangents3D: backend.syncTangents3D,
    syncSkins3D: backend.syncSkins3D,
    dispose,
  };
}

