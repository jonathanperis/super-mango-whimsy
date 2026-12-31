// Interactive Wasm32 demo mounts for Fletch (split out of bridge.mjs).
import {
  M15_DEFAULT_LIMITS,
  M15_EXT3D_BYTES,
  allocM15Scratch,
  attachWebInputListeners,
  createAudioStreamer,
  createM15WebRenderer,
  freeM15Scratch,
  makeMemViews,
  readM15Ext3D,
  readM15Shader2DDescs,
  readM15Shader2DDraws,
  readM15Shader3DDescs,
  readM15Shader3DDraws,
  readM15TangentMeshDescs,
} from "./bridge.mjs";

async function instantiateDemoWasm(wasmUrl) {
  if (typeof wasmUrl !== "string" || wasmUrl.length === 0) {
    throw new Error("invalid wasmUrl");
  }
  let fetchTarget = wasmUrl;
  if (typeof globalThis.location?.href === "string") {
    const u = new URL(wasmUrl, globalThis.location.href);
    if ((u.protocol !== "http:" && u.protocol !== "https:") || u.origin !== globalThis.location.origin || !u.pathname.endsWith(".wasm")) {
      throw new Error(`refused non-same-origin wasm URL: ${u.href}`);
    }
    fetchTarget = u.href;
  }
  const res = await fetch(fetchTarget);
  if (!res.ok) throw new Error(`fetch ${fetchTarget} failed (${res.status})`);
  const bytes = await res.arrayBuffer();
  const { instance } = await WebAssembly.instantiate(bytes, {});
  const e = instance.exports;
  if (typeof e.__wasm_call_ctors === "function") e.__wasm_call_ctors();
  return e;
}

function createDemoAudioHost(e, mixFn, getStatePtr, onAudioStop, { withSlice = false } = {}) {
  let audioCtx = null;
  const pcmScratch = makePcmScratch(e);
  let closed = false;
  const mix = (frames = 4096, sampleRate = 48000) =>
    closed ? null : pcmScratch.mix(mixFn, getStatePtr(), sampleRate, frames * 2);
  const ensureCtx = (sr) => {
    if (!audioCtx) audioCtx = new AudioContext({ sampleRate: sr });
    return audioCtx;
  };
  const playSlice = (frames = 24000, sampleRate = 48000) => {
    if (closed) return;
    const ctx = ensureCtx(sampleRate);
    const pcm = mix(frames, sampleRate);
    if (!pcm) return;
    const buf = ctx.createBuffer(2, frames, sampleRate);
    const l = buf.getChannelData(0), r = buf.getChannelData(1);
    for (let i = 0; i < frames; i++) { l[i] = pcm[i * 2]; r[i] = pcm[i * 2 + 1]; }
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.connect(ctx.destination);
    src.start();
  };
  const streamer = createAudioStreamer(
    ensureCtx,
    (frames, sr) => mix(frames, sr),
    withSlice ? (sr) => playSlice(24000, sr) : () => {},
    onAudioStop,
  );
  return {
    streamer,
    playSlice,
    dispose() {
      if (closed) return;
      closed = true;
      streamer.stop(true);
      pcmScratch.free();
      if (audioCtx) {
        try { Promise.resolve(audioCtx.close()).catch(() => {}); } catch {}
        audioCtx = null;
      }
    },
  };
}

function runDemoLoop(stepOnce, dispose, initialTs, isDisposed = () => false) {
  let rafId = 0;
  let stopped = false;
  const tick = (ts) => {
    if (stopped || isDisposed()) { stopped = true; return; }
    try {
      stepOnce(ts);
    } catch (err) {
      stopped = true;
      cancelAnimationFrame(rafId);
      dispose();
      throw err;
    }
    if (stopped || isDisposed()) { stopped = true; return; }
    rafId = requestAnimationFrame(tick);
  };
  try {
    tick(initialTs);
  } catch (err) {
    stopped = true;
    cancelAnimationFrame(rafId);
    dispose();
    throw err;
  }
  return () => {
    stopped = true;
    cancelAnimationFrame(rafId);
  };
}

function makePcmScratch(e) {
  let ptr = 0;
  let capBytes = 0;
  return {
    mix(fn, statePtr, sampleRate, floats) {
      const need = floats * 4;
      if (need > capBytes) {
        if (ptr) e.blood_free(ptr, capBytes);
        ptr = e.blood_alloc(need, 16) >>> 0;
        capBytes = ptr ? need : 0;
      }
      if (!ptr) return null;
      fn(statePtr, sampleRate, ptr, floats);
      return new Float32Array(e.memory.buffer, ptr, floats).slice();
    },
    free() {
      if (ptr) {
        e.blood_free(ptr, capBytes);
        ptr = 0;
        capBytes = 0;
      }
    },
  };
}

const NEB_INPUT_BYTES = 32;

const SHOWCASE_DEMO_LIMITS = {
  maxV3: 65536, maxI3: 196608, maxD3: 512, maxU3: 512,
  maxV2: 8192, maxI2: 24576, maxD2: 128,
  maxTd: 64, maxTp: 4194304,
  maxSd3: 256, maxD3x: 512, maxInst: 512,
  maxD2x: 128, maxRtd: 32, maxPfx: 24,
};

function allocNebulaScratch(e) {
  const allocated = [];
  const must = (bytes) => {
    const p = e.blood_alloc(bytes, 16) >>> 0;
    if (!p) throw new Error(`blood_alloc(${bytes}) failed`);
    allocated.push({ p, bytes });
    return { p, bytes };
  };
  try {
    const stateBytes = e.nebula_web_state_bytes() >>> 0;
    const state = must(stateBytes);
    const input = must(NEB_INPUT_BYTES);
    const ext3d = must(M15_EXT3D_BYTES);
    const m15 = allocM15Scratch(e, SHOWCASE_DEMO_LIMITS);
    return { state, input, ext3d, ...m15 };
  } catch (err) {
    for (const blk of allocated) e.blood_free(blk.p, blk.bytes);
    throw err;
  }
}

function freeNebulaScratch(e, s) {
  for (const k of Object.keys(s)) {
    if (s[k] && s[k].p) e.blood_free(s[k].p, s[k].bytes);
  }
}

function callNebulaFrame(e, s, dt, width, height, extraFlags = 0) {
  const lim = s.lim || M15_DEFAULT_LIMITS;
  if (typeof e.nebula_web_frame_v2 === "function") {
    return e.nebula_web_frame_v2(
      s.state.p, s.input.p, dt, width >>> 0, height >>> 0, extraFlags >>> 0,
      s.v3.p, lim.maxV3, s.i3.p, lim.maxI3, s.d3.p, lim.maxD3, s.u3.p, lim.maxU3,
      s.v2.p, lim.maxV2, s.i2.p, lim.maxI2, s.d2.p, lim.maxD2,
      s.td.p, lim.maxTd, s.tp.p, lim.maxTp, s.hdr.p,
      s.sd3.p, lim.maxSd3, s.d3x.p, lim.maxD3x, s.inst.p, lim.maxInst,
      s.d2x.p, lim.maxD2x, s.rtd.p, lim.maxRtd, s.pfx.p, lim.maxPfx,
      s.env.p, s.sky.p, s.ehdr.p, s.ext3d.p,
    ) >>> 0;
  }
  return e.nebula_web_frame(
    s.state.p, s.input.p, dt, width >>> 0, height >>> 0,
    s.v3.p, lim.maxV3, s.i3.p, lim.maxI3, s.d3.p, lim.maxD3, s.u3.p, lim.maxU3,
    s.v2.p, lim.maxV2, s.i2.p, lim.maxI2, s.d2.p, lim.maxD2,
    s.td.p, lim.maxTd, s.tp.p, lim.maxTp, s.hdr.p,
    s.sd3.p, lim.maxSd3, s.d3x.p, lim.maxD3x, s.inst.p, lim.maxInst,
    s.d2x.p, lim.maxD2x, s.rtd.p, lim.maxRtd, s.pfx.p, lim.maxPfx,
    s.env.p, s.sky.p, s.ehdr.p,
  ) >>> 0;
}

export async function mountNebulaWeb({
  wasmUrl,
  canvas,
  width = 640,
  height = 480,
  preferredBackend = "auto",
  onFrame = null,
  onAudioStop = null,
}) {
  const e = await instantiateDemoWasm(wasmUrl);

  canvas.width = width;
  canvas.height = height;
  const s = allocNebulaScratch(e);
  let backend = null;
  let texWarm = false;
  let curCanvas = canvas;
  let bindCanvas = () => {};
  try {
    e.nebula_web_init(42, s.state.p);
    backend = await createM15WebRenderer({
      canvas, width, height, preferredBackend,
      onContextRestored: () => { texWarm = false; },
      onFallback: (ev) => {
        texWarm = false;
        if (ev?.canvas && ev.canvas !== curCanvas) { bindCanvas(curCanvas, false); curCanvas = ev.canvas; bindCanvas(curCanvas, true); }
      },
      onDeviceLost: (info) => { texWarm = false; console.warn("[fletch] WebGPU device lost:", info?.message || info?.reason || info); },
    });
  } catch (err) {
    freeNebulaScratch(e, s);
    throw err;
  }
  curCanvas = backend.canvas || canvas;

  let keyMask = 0;
  let pressedMask = 0;
  let smoothWasmMs = 0;
  let nebExtraFlags = 0;
  const keyBit = (code) => {
    switch (code) {
      case "KeyA": case "ArrowLeft": return 1;
      case "KeyD": case "ArrowRight": return 2;
      case "KeyW": case "ArrowUp": return 4;
      case "KeyS": case "ArrowDown": return 8;
      case "Space": return 16;
      case "KeyC": return 32;
      case "KeyF": return 64;
      case "KeyR": return 128;
      default: return 0;
    }
  };
  const onKeyDown = (ev) => {
    if (ev.metaKey || ev.ctrlKey || ev.altKey) return;
    if (ev.code === "KeyV") { if (!ev.repeat) nebExtraFlags ^= 1; return; }
    const b = keyBit(ev.code);
    if (b) {
      if ((keyMask & b) === 0) pressedMask |= b;
      keyMask |= b;
      if (ev.code.startsWith("Arrow") || ev.code === "Space") ev.preventDefault();
    }
  };
  const onKeyUp = (ev) => {
    const b = keyBit(ev.code);
    if (b) keyMask &= ~b;
  };
  const onBlur = () => {
    keyMask = 0;
    pressedMask = 0;
    touchDown = false;
    touchSteerMask = 0;
  };
  let touchDown = false;
  let touchSteerMask = 0;
  let touchX = 0;
  let touchY = 0;
  const onNebTouch = (ev, active) => {
    if (ev.cancelable) ev.preventDefault();
    const r = curCanvas.getBoundingClientRect();
    const t = ev.touches && ev.touches.length > 0 ? ev.touches[0] : null;
    if (t && (active || ev.touches.length > 0)) {
      touchDown = true;
      const tx = t.clientX - r.left;
      const ty = t.clientY - r.top;
      touchX = Number.isFinite(tx) ? tx : 0;
      touchY = Number.isFinite(ty) ? ty : 0;
      const steer = Math.max(-1, Math.min(1, ((touchX / Math.max(r.width, 1)) * 2 - 1)));
      if (steer < -0.25) touchSteerMask = 1;
      else if (steer > 0.25) touchSteerMask = 2;
      else touchSteerMask = 0;
    } else {
      touchDown = false;
      touchSteerMask = 0;
    }
  };
  const onTouchStart = (ev) => onNebTouch(ev, true);
  const onTouchMove = (ev) => onNebTouch(ev, true);
  const onTouchEnd = (ev) => onNebTouch(ev, false);
  const onTouchCancel = (ev) => onNebTouch(ev, false);
  window.addEventListener("keydown", onKeyDown);
  window.addEventListener("keyup", onKeyUp);
  const onVis = () => { if (document.hidden) onBlur(); };
  window.addEventListener("blur", onBlur);
  document.addEventListener("visibilitychange", onVis);
  bindCanvas = (c, on) => {
    const fn = on ? "addEventListener" : "removeEventListener";
    c[fn]("touchstart", onTouchStart, on ? { passive: false } : undefined);
    c[fn]("touchmove", onTouchMove, on ? { passive: false } : undefined);
    c[fn]("touchend", onTouchEnd);
    c[fn]("touchcancel", onTouchCancel);
  };
  bindCanvas(curCanvas, true);

  let lastTs = performance.now();
  let getInputViews = null;
  let disposed = false;
  const audioHost = createDemoAudioHost(e, e.nebula_web_mix_audio, () => s.state.p, onAudioStop, { withSlice: true });

  function stepFrame(ts) {
    if (disposed) return;
    const dt = Math.min(Math.max((ts - lastTs) / 1000, 0.004), 0.05);
    lastTs = ts;
    let gpX = 0, gpY = 0, gpBtns = 0;
    if (typeof navigator.getGamepads === "function") {
      const pads = navigator.getGamepads();
      const pad = pads ? Array.from(pads).find((p) => p && p.connected !== false && p.mapping === "standard") : null;
      if (pad) {
        gpX = Math.abs(pad.axes[0] || 0) > 0.15 ? pad.axes[0] : 0;
        gpY = Math.abs(pad.axes[1] || 0) > 0.15 ? pad.axes[1] : 0;
        if (pad.buttons[0] && pad.buttons[0].pressed) gpBtns |= 1;
      }
    }
    if (!getInputViews) getInputViews = makeMemViews(e.memory);
    const mv = getInputViews();
    const io = s.input.p >>> 2;
    mv.u32[io + 0] = ((keyMask | touchSteerMask) | (texWarm ? 0x80000000 : 0)) >>> 0;
    mv.u32[io + 1] = pressedMask;
    mv.f32[io + 2] = touchX; mv.f32[io + 3] = touchY;
    mv.u32[io + 4] = touchDown ? 1 : 0;
    mv.f32[io + 5] = gpX; mv.f32[io + 6] = gpY;
    mv.u32[io + 7] = gpBtns;
    pressedMask = 0;

    const wt0 = performance.now();
    if (callNebulaFrame(e, s, dt, width, height, nebExtraFlags)) {
      const wt = performance.now() - wt0;
      smoothWasmMs = smoothWasmMs === 0 ? wt : smoothWasmMs * 0.8 + wt * 0.2;
      if (typeof e.nebula_web_frame_v2 === "function" && backend.setExt3D) {
        backend.setExt3D(readM15Ext3D(e.memory, s.ext3d.p));
      }
      const out = backend.renderPrepared(e, s);
      if (out) {
        texWarm = true;
        if (onFrame) onFrame({ ...out.d, wasmMs: smoothWasmMs });
      }
    }
  }

  let stopLoop = () => {};
  const dispose = () => {
    if (disposed) return;
    disposed = true;
    stopLoop();
    audioHost.dispose();
    window.removeEventListener("keydown", onKeyDown);
    window.removeEventListener("keyup", onKeyUp);
    window.removeEventListener("blur", onBlur);
    document.removeEventListener("visibilitychange", onVis);
    bindCanvas(curCanvas, false);
    backend.dispose();
    freeNebulaScratch(e, s);
  };
  stopLoop = runDemoLoop(stepFrame, dispose, lastTs, () => disposed);
  const sendAction = (action) => {
    if (action === "cam") pressedMask |= 32;
    else if (action === "dsp") pressedMask |= 64;
    else if (action === "reset") pressedMask |= 128;
    else if (action === "inspector") nebExtraFlags ^= 1;
    else if (action === "boost") pressedMask |= 16;
  };
  return {
    get backend() { return backend.name; },
    playMusicSlice: audioHost.playSlice,
    sendAction,
    startAudioStream: (sr = 48000) => audioHost.streamer.start(sr),
    stopAudioStream: () => audioHost.streamer.stop(),
    isAudioStreaming: () => audioHost.streamer.isStreaming(),
    dispose,
  };
}

function allocTerraScratch(e) {
  const allocated = [];
  const must = (bytes) => {
    const p = e.blood_alloc(bytes, 16) >>> 0;
    if (!p) throw new Error(`blood_alloc(${bytes}) failed`);
    allocated.push({ p, bytes });
    return { p, bytes };
  };
  try {
    const stateBytes = e.terra_web_state_bytes() >>> 0;
    const state = must(stateBytes);
    const input = must(NEB_INPUT_BYTES);
    const ext3d = must(M15_EXT3D_BYTES);
    const m15 = allocM15Scratch(e, SHOWCASE_DEMO_LIMITS);
    return { state, input, ext3d, ...m15 };
  } catch (err) {
    for (const blk of allocated) e.blood_free(blk.p, blk.bytes);
    throw err;
  }
}

function callTerraFrame(e, s, dt, width, height, yaw = 0, pitch = 0, zoom = 0, extraFlags = 0) {
  const lim = s.lim || M15_DEFAULT_LIMITS;
  if (typeof e.terra_web_frame_v2 === "function") {
    return e.terra_web_frame_v2(
      s.state.p, s.input.p, dt, width >>> 0, height >>> 0,
      yaw, pitch, zoom, extraFlags >>> 0,
      s.v3.p, lim.maxV3, s.i3.p, lim.maxI3, s.d3.p, lim.maxD3, s.u3.p, lim.maxU3,
      s.v2.p, lim.maxV2, s.i2.p, lim.maxI2, s.d2.p, lim.maxD2,
      s.td.p, lim.maxTd, s.tp.p, lim.maxTp, s.hdr.p,
      s.sd3.p, lim.maxSd3, s.d3x.p, lim.maxD3x, s.inst.p, lim.maxInst,
      s.d2x.p, lim.maxD2x, s.rtd.p, lim.maxRtd, s.pfx.p, lim.maxPfx,
      s.env.p, s.sky.p, s.ehdr.p, s.ext3d.p,
    ) >>> 0;
  }
  return e.terra_web_frame(
    s.state.p, s.input.p, dt, width >>> 0, height >>> 0,
    s.v3.p, lim.maxV3, s.i3.p, lim.maxI3, s.d3.p, lim.maxD3, s.u3.p, lim.maxU3,
    s.v2.p, lim.maxV2, s.i2.p, lim.maxI2, s.d2.p, lim.maxD2,
    s.td.p, lim.maxTd, s.tp.p, lim.maxTp, s.hdr.p,
    s.sd3.p, lim.maxSd3, s.d3x.p, lim.maxD3x, s.inst.p, lim.maxInst,
    s.d2x.p, lim.maxD2x, s.rtd.p, lim.maxRtd, s.pfx.p, lim.maxPfx,
    s.env.p, s.sky.p, s.ehdr.p,
  ) >>> 0;
}

export async function mountTerraWeb({
  wasmUrl,
  canvas,
  width = 640,
  height = 480,
  preferredBackend = "auto",
  onFrame = null,
  onAudioStop = null,
}) {
  const e = await instantiateDemoWasm(wasmUrl);

  canvas.width = width;
  canvas.height = height;
  const s = allocTerraScratch(e);
  const hasSession = typeof e.terra_web_session_create === "function"
    && typeof e.terra_web_session_frame_v2 === "function"
    && typeof e.terra_web_session_destroy === "function";
  let sessionH = 0n;
  let backend = null;
  let texWarm = false;
  let curCanvas = canvas;
  let bindCanvas = () => {};
  try {
    e.terra_web_init(42, s.state.p);
    if (hasSession) {
      sessionH = BigInt(e.terra_web_session_create(42, width >>> 0, height >>> 0));
      if (!sessionH) throw new Error("terra_web_session_create failed");
    }
    backend = await createM15WebRenderer({
      canvas, width, height, preferredBackend,
      onContextRestored: () => { texWarm = false; },
      onFallback: (ev) => {
        texWarm = false;
        if (ev?.canvas && ev.canvas !== curCanvas) { bindCanvas(curCanvas, false); curCanvas = ev.canvas; bindCanvas(curCanvas, true); }
      },
      onDeviceLost: (info) => { texWarm = false; console.warn("[fletch] WebGPU device lost:", info?.message || info?.reason || info); },
    });
  } catch (err) {
    if (sessionH) { e.terra_web_session_destroy(sessionH); sessionH = 0n; }
    freeNebulaScratch(e, s);
    throw err;
  }
  curCanvas = backend.canvas || canvas;

  let keyMask = 0;
  let pressedMask = 0;
  let smoothWasmMs = 0;
  let terraInspector = 0;
  let terraShockwave = 0;
  let terraYaw = 0.45;
  let terraPitch = 0.44;
  let terraZoom = 0;
  let tDragging = false;
  let tDragX = 0;
  let tDragY = 0;
  let prevGpCam = false;
  let prevGpShd = false;
  const keyBit = (code) => {
    switch (code) {
      case "KeyA": case "ArrowLeft": return 1;
      case "KeyD": case "ArrowRight": return 2;
      case "KeyW": case "ArrowUp": return 4;
      case "KeyS": case "ArrowDown": return 8;
      case "KeyQ": return 16;
      case "KeyE": return 32;
      case "KeyC": return 64;
      case "KeyH": return 128;
      case "KeyR": return 256;
      default: return 0;
    }
  };
  const onKeyDown = (ev) => {
    if (ev.metaKey || ev.ctrlKey || ev.altKey) return;
    if (ev.code === "KeyV") { if (!ev.repeat) terraInspector ^= 1; return; }
    if (ev.code === "Space") { if (!ev.repeat) terraShockwave = 2; ev.preventDefault(); return; }
    const b = keyBit(ev.code);
    if (b) {
      if ((keyMask & b) === 0) pressedMask |= b;
      keyMask |= b;
      if (ev.code.startsWith("Arrow")) ev.preventDefault();
    }
  };
  const onTDown = (ev) => { if (ev.button === 0) { tDragging = true; tDragX = ev.clientX; tDragY = ev.clientY; if (terraZoom <= 0) terraZoom = 11.2; } };
  const onTMove = (ev) => { if (!tDragging) return; terraYaw -= (ev.clientX - tDragX) * 0.008; terraPitch = Math.max(0.18, Math.min(1.22, terraPitch + (ev.clientY - tDragY) * 0.006)); tDragX = ev.clientX; tDragY = ev.clientY; };
  const onTUp = () => { tDragging = false; };
  const onTWheel = (ev) => { ev.preventDefault(); if (terraZoom <= 0) terraZoom = 11.2; terraZoom = Math.max(6.0, Math.min(20.0, terraZoom + ev.deltaY * 0.01)); };
  window.addEventListener("pointermove", onTMove);
  window.addEventListener("pointerup", onTUp);
  window.addEventListener("pointercancel", onTUp);
  const onKeyUp = (ev) => {
    const b = keyBit(ev.code);
    if (b) keyMask &= ~b;
  };
  const onBlur = () => {
    keyMask = 0;
    pressedMask = 0;
    tDragging = false;
    tTouchDown = false;
  };
  let tTouchDown = false;
  let tTouchX = 0;
  let tTouchY = 0;
  const onTerraTouch = (ev, active) => {
    if (ev.cancelable) ev.preventDefault();
    const r = curCanvas.getBoundingClientRect();
    const t = ev.touches && ev.touches.length > 0 ? ev.touches[0] : null;
    if (t && (active || ev.touches.length > 0)) {
      tTouchDown = true;
      const tx = t.clientX - r.left;
      const ty = t.clientY - r.top;
      tTouchX = Number.isFinite(tx) ? tx : 0;
      tTouchY = Number.isFinite(ty) ? ty : 0;
    } else {
      tTouchDown = false;
    }
  };
  const onTTouchStart = (ev) => onTerraTouch(ev, true);
  const onTTouchMove = (ev) => onTerraTouch(ev, true);
  const onTTouchEnd = (ev) => onTerraTouch(ev, false);
  const onTTouchCancel = (ev) => onTerraTouch(ev, false);
  window.addEventListener("keydown", onKeyDown);
  window.addEventListener("keyup", onKeyUp);
  const onVis = () => { if (document.hidden) onBlur(); };
  window.addEventListener("blur", onBlur);
  document.addEventListener("visibilitychange", onVis);
  bindCanvas = (c, on) => {
    const fn = on ? "addEventListener" : "removeEventListener";
    c[fn]("pointerdown", onTDown);
    c[fn]("wheel", onTWheel, on ? { passive: false } : undefined);
    c[fn]("touchstart", onTTouchStart, on ? { passive: false } : undefined);
    c[fn]("touchmove", onTTouchMove, on ? { passive: false } : undefined);
    c[fn]("touchend", onTTouchEnd);
    c[fn]("touchcancel", onTTouchCancel);
  };
  bindCanvas(curCanvas, true);

  let lastTs = performance.now();
  let getInputViews = null;
  let disposed = false;
  const audioHost = createDemoAudioHost(e, e.terra_web_mix_audio, () => s.state.p, onAudioStop, { withSlice: true });

  function stepFrame(ts) {
    if (disposed) return;
    const dt = Math.min(Math.max((ts - lastTs) / 1000, 0.004), 0.05);
    lastTs = ts;
    let gpX = 0, gpY = 0, gpBtns = 0;
    let frameKeyMask = keyMask;
    let framePressedMask = pressedMask;
    if (typeof navigator.getGamepads === "function") {
      const pads = navigator.getGamepads();
      const pad = pads ? Array.from(pads).find((p) => p && p.connected !== false && p.mapping === "standard") : null;
      if (pad) {
        gpX = Math.abs(pad.axes[0] || 0) > 0.15 ? pad.axes[0] : 0;
        gpY = Math.abs(pad.axes[1] || 0) > 0.15 ? pad.axes[1] : 0;
        const rx = pad.axes[2] || 0;
        if (rx < -0.15) frameKeyMask |= 16;
        else if (rx > 0.15) frameKeyMask |= 32;
        const camDown = Boolean(pad.buttons[3] && pad.buttons[3].pressed);
        const shdDown = Boolean(pad.buttons[1] && pad.buttons[1].pressed);
        if (camDown && !prevGpCam) framePressedMask |= 64;
        if (shdDown && !prevGpShd) framePressedMask |= 128;
        prevGpCam = camDown;
        prevGpShd = shdDown;
      } else {
        prevGpCam = false;
        prevGpShd = false;
      }
    }
    if (!getInputViews) getInputViews = makeMemViews(e.memory);
    const mv = getInputViews();
    const io = s.input.p >>> 2;
    mv.u32[io + 0] = (frameKeyMask | (texWarm ? 0x80000000 : 0)) >>> 0;
    mv.u32[io + 1] = framePressedMask;
    mv.f32[io + 2] = tTouchX; mv.f32[io + 3] = tTouchY;
    mv.u32[io + 4] = tTouchDown ? 1 : 0;
    mv.f32[io + 5] = gpX; mv.f32[io + 6] = gpY;
    mv.u32[io + 7] = gpBtns;
    pressedMask = 0;

    const tFlags = terraInspector | terraShockwave;
    terraShockwave = 0;
    const wt0 = performance.now();
    const lim = s.lim || M15_DEFAULT_LIMITS;
    const okTerra = sessionH
      ? (e.terra_web_session_frame_v2(
        sessionH, s.state.p, s.input.p, dt, width >>> 0, height >>> 0,
        terraYaw, terraPitch, terraZoom, tFlags >>> 0,
        s.v3.p, lim.maxV3, s.i3.p, lim.maxI3, s.d3.p, lim.maxD3, s.u3.p, lim.maxU3,
        s.v2.p, lim.maxV2, s.i2.p, lim.maxI2, s.d2.p, lim.maxD2,
        s.td.p, lim.maxTd, s.tp.p, lim.maxTp, s.hdr.p,
        s.sd3.p, lim.maxSd3, s.d3x.p, lim.maxD3x, s.inst.p, lim.maxInst,
        s.d2x.p, lim.maxD2x, s.rtd.p, lim.maxRtd, s.pfx.p, lim.maxPfx,
        s.env.p, s.sky.p, s.ehdr.p, s.ext3d.p,
      ) >>> 0)
      : callTerraFrame(e, s, dt, width, height, terraYaw, terraPitch, terraZoom, tFlags);
    if (okTerra) {
      const wt = performance.now() - wt0;
      smoothWasmMs = smoothWasmMs === 0 ? wt : smoothWasmMs * 0.8 + wt * 0.2;
      if ((sessionH || typeof e.terra_web_frame_v2 === "function") && backend.setExt3D) {
        backend.setExt3D(readM15Ext3D(e.memory, s.ext3d.p));
      }
      const out = backend.renderPrepared(e, s);
      if (out) {
        texWarm = true;
        if (onFrame) onFrame({ ...out.d, wasmMs: smoothWasmMs });
      }
    }
  }

  let stopLoop = () => {};
  const dispose = () => {
    if (disposed) return;
    disposed = true;
    stopLoop();
    audioHost.dispose();
    window.removeEventListener("keydown", onKeyDown);
    window.removeEventListener("keyup", onKeyUp);
    window.removeEventListener("blur", onBlur);
    document.removeEventListener("visibilitychange", onVis);
    window.removeEventListener("pointermove", onTMove);
    window.removeEventListener("pointerup", onTUp);
    window.removeEventListener("pointercancel", onTUp);
    bindCanvas(curCanvas, false);
    backend.dispose();
    if (sessionH) { e.terra_web_session_destroy(sessionH); sessionH = 0n; }
    freeNebulaScratch(e, s);
  };
  stopLoop = runDemoLoop(stepFrame, dispose, lastTs, () => disposed);
  const sendAction = (action) => {
    if (action === "cam") { pressedMask |= 64; terraZoom = 0; }
    else if (action === "shadows") pressedMask |= 128;
    else if (action === "reset") { pressedMask |= 256; terraZoom = 0; }
    else if (action === "inspector") terraInspector ^= 1;
    else if (action === "shockwave") terraShockwave = 2;
  };
  return {
    get backend() { return backend.name; },
    playMusicSlice: audioHost.playSlice,
    sendAction,
    startAudioStream: (sr = 48000) => audioHost.streamer.start(sr),
    stopAudioStream: () => audioHost.streamer.stop(),
    isAudioStreaming: () => audioHost.streamer.isStreaming(),
    dispose,
  };
}

function allocArenaScratch(e) {
  const allocated = [];
  const must = (bytes) => {
    const p = e.blood_alloc(bytes, 16) >>> 0;
    if (!p) throw new Error(`blood_alloc(${bytes}) failed`);
    allocated.push({ p, bytes });
    return { p, bytes };
  };
  try {
    const stateBytes = e.arena_web_state_bytes() >>> 0;
    const state = must(stateBytes);
    const input = must(NEB_INPUT_BYTES);
    const ext3d = must(M15_EXT3D_BYTES);
    const m15 = allocM15Scratch(e, SHOWCASE_DEMO_LIMITS);
    return { state, input, ext3d, ...m15 };
  } catch (err) {
    for (const blk of allocated) e.blood_free(blk.p, blk.bytes);
    throw err;
  }
}

export async function mountCollisionArenaWeb({
  wasmUrl,
  canvas,
  width = 800,
  height = 600,
  preferredBackend = "auto",
  onFrame = null,
  onAudioStop = null,
}) {
  const e = await instantiateDemoWasm(wasmUrl);

  canvas.width = width;
  canvas.height = height;
  const s = allocArenaScratch(e);
  let backend = null;
  let texWarm = false;
  let curCanvas = canvas;
  let bindCanvas = () => {};
  try {
    e.arena_web_init(42, s.state.p);
    backend = await createM15WebRenderer({
      canvas, width, height, preferredBackend,
      onContextRestored: () => { texWarm = false; },
      onFallback: (ev) => {
        texWarm = false;
        if (ev?.canvas && ev.canvas !== curCanvas) { bindCanvas(curCanvas, false); curCanvas = ev.canvas; bindCanvas(curCanvas, true); }
      },
      onDeviceLost: (info) => { texWarm = false; console.warn("[fletch] WebGPU device lost:", info?.message || info?.reason || info); },
    });
  } catch (err) {
    freeNebulaScratch(e, s);
    throw err;
  }
  curCanvas = backend.canvas || canvas;

  let pressedMask = 0;
  let smoothWasmMs = 0;
  let orbitYaw = 0.48;
  let orbitPitch = 0.20;
  let orbitZoom = 0;
  let dragging = false;
  let lastX = 0;
  let lastY = 0;
  const onKeyDown = (ev) => {
    if (ev.metaKey || ev.ctrlKey || ev.altKey || ev.repeat) return;
    switch (ev.code) {
      case "Digit1": pressedMask |= 1; break;
      case "Digit2": pressedMask |= 2; break;
      case "Digit3": pressedMask |= 4; break;
      case "Digit4": pressedMask |= 8; break;
      case "Space": pressedMask |= 16; ev.preventDefault(); break;
      case "KeyV": pressedMask |= 32; break;
      case "KeyR": pressedMask |= 64; orbitZoom = 0; break;
      case "KeyP": pressedMask |= 128; break;
      case "KeyT": pressedMask |= 256; break;
      default: break;
    }
  };
  const onDown = (ev) => { if (ev.button === 0) { dragging = true; lastX = ev.clientX; lastY = ev.clientY; if (orbitZoom <= 0) orbitZoom = 9.4; } };
  const onMove = (ev) => { if (!dragging) return; orbitYaw -= (ev.clientX - lastX) * 0.008; orbitPitch = Math.max(0.16, Math.min(1.22, orbitPitch + (ev.clientY - lastY) * 0.006)); lastX = ev.clientX; lastY = ev.clientY; };
  const onUp = () => { dragging = false; };
  const onWheel = (ev) => { ev.preventDefault(); if (orbitZoom <= 0) orbitZoom = 9.4; orbitZoom = Math.max(5.4, Math.min(16.0, orbitZoom + ev.deltaY * 0.01)); };
  const onVis = () => { if (document.hidden) { pressedMask = 0; dragging = false; } };
  const onBlur = () => { pressedMask = 0; dragging = false; };
  window.addEventListener("keydown", onKeyDown);
  window.addEventListener("blur", onBlur);
  document.addEventListener("visibilitychange", onVis);
  window.addEventListener("pointermove", onMove);
  window.addEventListener("pointerup", onUp);
  window.addEventListener("pointercancel", onUp);
  bindCanvas = (c, on) => {
    const fn = on ? "addEventListener" : "removeEventListener";
    c[fn]("pointerdown", onDown);
    c[fn]("wheel", onWheel, on ? { passive: false } : undefined);
  };
  bindCanvas(curCanvas, true);

  let lastTs = performance.now();
  let getInputViews = null;
  let disposed = false;
  const audioHost = createDemoAudioHost(e, e.arena_web_mix_audio, () => s.state.p, onAudioStop);

  function stepFrame(ts) {
    if (disposed) return;
    const dt = Math.min(Math.max((ts - lastTs) / 1000, 0.004), 0.05);
    lastTs = ts;
    if (!getInputViews) getInputViews = makeMemViews(e.memory);
    const mv = getInputViews();
    const io = s.input.p >>> 2;
    mv.u32[io + 0] = (texWarm ? 0x80000000 : 0) >>> 0;
    mv.u32[io + 1] = pressedMask >>> 0;
    mv.f32[io + 2] = 0; mv.f32[io + 3] = 0; mv.u32[io + 4] = 0;
    mv.f32[io + 5] = 0; mv.f32[io + 6] = 0; mv.u32[io + 7] = 0;
    pressedMask = 0;
    const lim = s.lim || M15_DEFAULT_LIMITS;
    const wt0 = performance.now();
    const ok = e.arena_web_frame(
      s.state.p, s.input.p, dt, width >>> 0, height >>> 0, orbitYaw, orbitPitch, orbitZoom,
      s.v3.p, lim.maxV3, s.i3.p, lim.maxI3, s.d3.p, lim.maxD3, s.u3.p, lim.maxU3,
      s.v2.p, lim.maxV2, s.i2.p, lim.maxI2, s.d2.p, lim.maxD2,
      s.td.p, lim.maxTd, s.tp.p, lim.maxTp, s.hdr.p,
      s.sd3.p, lim.maxSd3, s.d3x.p, lim.maxD3x, s.inst.p, lim.maxInst,
      s.d2x.p, lim.maxD2x, s.rtd.p, lim.maxRtd, s.pfx.p, lim.maxPfx,
      s.env.p, s.sky.p, s.ehdr.p, s.ext3d.p,
    ) >>> 0;
    if (ok) {
      const wt = performance.now() - wt0;
      smoothWasmMs = smoothWasmMs === 0 ? wt : smoothWasmMs * 0.8 + wt * 0.2;
      if (backend.setExt3D) backend.setExt3D(readM15Ext3D(e.memory, s.ext3d.p));
      const out = backend.renderPrepared(e, s);
      if (out) {
        texWarm = true;
        if (onFrame) onFrame({ ...out.d, wasmMs: smoothWasmMs });
      }
    }
  }

  let stopLoop = () => {};
  const dispose = () => {
    if (disposed) return;
    disposed = true;
    stopLoop();
    audioHost.dispose();
    window.removeEventListener("keydown", onKeyDown);
    window.removeEventListener("blur", onBlur);
    document.removeEventListener("visibilitychange", onVis);
    window.removeEventListener("pointermove", onMove);
    window.removeEventListener("pointerup", onUp);
    window.removeEventListener("pointercancel", onUp);
    bindCanvas(curCanvas, false);
    backend.dispose();
    freeNebulaScratch(e, s);
  };

  stopLoop = runDemoLoop(stepFrame, dispose, lastTs, () => disposed);

  const sendAction = (action) => {
    switch (action) {
      case "scenario0": pressedMask |= 1; break;
      case "scenario1": pressedMask |= 2; break;
      case "scenario2": pressedMask |= 4; break;
      case "scenario3": pressedMask |= 8; break;
      case "fire": pressedMask |= 16; break;
      case "inspector": pressedMask |= 32; break;
      case "reset": pressedMask |= 64; orbitZoom = 0; break;
      case "pause": pressedMask |= 128; break;
      case "slowmo": pressedMask |= 256; break;
      default: break;
    }
  };
  return {
    get backend() { return backend.name; },
    sendAction,
    startAudioStream: (sr = 48000) => audioHost.streamer.start(sr),
    stopAudioStream: () => audioHost.streamer.stop(),
    isAudioStreaming: () => audioHost.streamer.isStreaming(),
    dispose,
  };
}

export async function mountShowcaseWeb({
  wasmUrl,
  canvas,
  width = 800,
  height = 600,
  preferredBackend = "auto",
  onFrame = null,
}) {
  const e = await instantiateDemoWasm(wasmUrl);

  canvas.width = width;
  canvas.height = height;
  const lim = SHOWCASE_DEMO_LIMITS;
  const s = allocM15Scratch(e, lim);
  const extras = [];
  const must = (n) => {
    const p = e.blood_alloc(n, 16) >>> 0;
    if (!p) throw new Error(`blood_alloc(${n}) failed`);
    const b = { p, n };
    extras.push(b);
    return b;
  };
  let texWarm = false;
  const hasSession = typeof e.fletch_web_showcase_session_create === "function"
    && typeof e.fletch_web_showcase_session_frame === "function"
    && typeof e.fletch_web_showcase_session_destroy === "function";
  let sessionH = 0n;
  let ext3, cdesc, cdraw, csrc, c2desc, c2draw, c2src, v3t, tmd, tmt, tc;
  let backend = null;
  let curCanvas = canvas;
  let bindCanvas = () => {};
  try {
    ext3 = must(960);
    cdesc = must(16 * 40); cdraw = must(32 * 1552); csrc = must(262144);
    c2desc = must(8 * 32); c2draw = must(8 * 368); c2src = must(65536);
    v3t = must(lim.maxV3 * 16); tmd = must(8 * 16); tmt = must(lim.maxV3 * 16); tc = must(16);
    if (hasSession) {
      sessionH = BigInt(e.fletch_web_showcase_session_create(width >>> 0, height >>> 0));
      if (!sessionH) throw new Error("fletch_web_showcase_session_create failed");
    }
    backend = await createM15WebRenderer({
      canvas, width, height, preferredBackend,
      onContextRestored: () => { texWarm = false; },
      onFallback: (ev) => {
        texWarm = false;
        if (ev?.canvas && ev.canvas !== curCanvas) { bindCanvas(curCanvas, false); curCanvas = ev.canvas; bindCanvas(curCanvas, true); }
      },
      onDeviceLost: (info) => { texWarm = false; console.warn("[fletch] WebGPU device lost:", info?.message || info?.reason || info); },
    });
  } catch (err) {
    if (sessionH) { e.fletch_web_showcase_session_destroy(sessionH); sessionH = 0n; }
    for (const b of extras) e.blood_free(b.p, b.n);
    freeM15Scratch(e, s);
    throw err;
  }
  curCanvas = backend.canvas || canvas;

  let flags = 0;
  let yaw = 0.45;
  let pitch = 0.21;
  let zoom = 9.4;
  let autoOrbit = true;
  let dragging = false;
  let lastX = 0;
  let lastY = 0;
  let simTime = 0;
  let lastTs = performance.now();
  let disposed = false;
  let lastEnvMode = -1;
  let smoothWasmMs = 0;

  const onKeyDown = (ev) => {
    if (ev.metaKey || ev.ctrlKey || ev.altKey || ev.repeat) return;
    if (ev.code === "KeyL") { flags ^= 1; if (!sessionH) texWarm = false; }
    else if (ev.code === "KeyV") flags ^= 2;
    else if (ev.code === "KeyR") { yaw = 0.45; pitch = 0.21; zoom = 9.4; autoOrbit = true; }
  };
  const onDown = (ev) => { if (ev.button === 0) { dragging = true; autoOrbit = false; lastX = ev.clientX; lastY = ev.clientY; } };
  const onMove = (ev) => { if (!dragging) return; yaw -= (ev.clientX - lastX) * 0.008; pitch = Math.max(0.14, Math.min(1.20, pitch + (ev.clientY - lastY) * 0.006)); lastX = ev.clientX; lastY = ev.clientY; };
  const onUp = () => { dragging = false; };
  const onWheel = (ev) => { ev.preventDefault(); zoom = Math.max(5.5, Math.min(18.0, zoom + ev.deltaY * 0.01)); };
  const onVis = () => { if (document.hidden) dragging = false; };
  const onBlur = () => { dragging = false; };
  window.addEventListener("keydown", onKeyDown);
  window.addEventListener("blur", onBlur);
  document.addEventListener("visibilitychange", onVis);
  window.addEventListener("pointermove", onMove);
  window.addEventListener("pointerup", onUp);
  window.addEventListener("pointercancel", onUp);
  bindCanvas = (c, on) => {
    const fn = on ? "addEventListener" : "removeEventListener";
    c[fn]("pointerdown", onDown);
    c[fn]("wheel", onWheel, on ? { passive: false } : undefined);
  };
  bindCanvas(curCanvas, true);

  function stepFrame(ts) {
    if (disposed) return;
    const dt = Math.min(Math.max((ts - lastTs) / 1000, 0.004), 0.05);
    lastTs = ts;
    simTime += dt;
    if (autoOrbit) yaw += dt * 0.16;
    const envMode = flags & 1;
    if (!sessionH && envMode !== lastEnvMode) texWarm = false;
    const callFlags = ((flags & 0x7FFFFFFF) | (texWarm ? 0x80000000 : 0)) >>> 0;
    const wt0 = performance.now();
    const ok = sessionH
      ? (e.fletch_web_showcase_session_frame(
        sessionH, width >>> 0, height >>> 0, simTime, yaw, pitch, zoom, callFlags,
        s.v3.p, lim.maxV3, s.i3.p, lim.maxI3, s.d3.p, lim.maxD3, s.u3.p, lim.maxU3,
        s.v2.p, lim.maxV2, s.i2.p, lim.maxI2, s.d2.p, lim.maxD2,
        s.td.p, lim.maxTd, s.tp.p, lim.maxTp, s.hdr.p,
        s.sd3.p, lim.maxSd3, s.d3x.p, lim.maxD3x, s.inst.p, lim.maxInst,
        s.d2x.p, lim.maxD2x, s.rtd.p, lim.maxRtd, s.pfx.p, lim.maxPfx,
        s.env.p, s.sky.p, s.ehdr.p,
        ext3.p, cdesc.p, 16, cdraw.p, 32, csrc.p, 262144,
        c2desc.p, 8, c2draw.p, 8, c2src.p, 65536,
        v3t.p, lim.maxV3 * 4, tmd.p, 8 * 4, tmt.p, lim.maxV3 * 4, tc.p, 4,
      ) >>> 0)
      : (e.fletch_web_build_showcase_frame(
        width >>> 0, height >>> 0, simTime, yaw, pitch, zoom, callFlags,
        s.v3.p, lim.maxV3, s.i3.p, lim.maxI3, s.d3.p, lim.maxD3, s.u3.p, lim.maxU3,
        s.v2.p, lim.maxV2, s.i2.p, lim.maxI2, s.d2.p, lim.maxD2,
        s.td.p, lim.maxTd, s.tp.p, lim.maxTp, s.hdr.p,
        s.sd3.p, lim.maxSd3, s.d3x.p, lim.maxD3x, s.inst.p, lim.maxInst,
        s.d2x.p, lim.maxD2x, s.rtd.p, lim.maxRtd, s.pfx.p, lim.maxPfx,
        s.env.p, s.sky.p, s.ehdr.p,
        ext3.p, cdesc.p, 16, cdraw.p, 32, csrc.p, 262144,
        c2desc.p, 8, c2draw.p, 8, c2src.p, 65536,
        v3t.p, lim.maxV3 * 4, tmd.p, 8 * 4, tmt.p, lim.maxV3 * 4, tc.p, 4,
      ) >>> 0);
    const wasmBuildMs = performance.now() - wt0;
    if (ok) {
      const eh = new Uint32Array(e.memory.buffer, s.ehdr.p, 16);
      const tCounts = new Uint32Array(e.memory.buffer, tc.p, 4);
      const extBytes = readM15Ext3D(e.memory, ext3.p);
      const descs = readM15Shader3DDescs(e.memory, cdesc.p, Math.min(eh[10], 16));
      const draws = readM15Shader3DDraws(e.memory, cdraw.p, Math.min(eh[11], 32));
      const src = new Uint8Array(e.memory.buffer, csrc.p, Math.min(eh[12], 262144)).slice();
      const c2dDescC = Math.min(eh[14] & 0xFFFF, 8);
      const c2dDrawC = Math.min(eh[14] >>> 16, 8);
      const c2dSrcB = Math.min(eh[15], 65536);
      const descs2 = c2dDescC > 0 ? readM15Shader2DDescs(e.memory, c2desc.p, c2dDescC) : [];
      const draws2 = c2dDrawC > 0 ? readM15Shader2DDraws(e.memory, c2draw.p, c2dDrawC) : new Uint8Array(0);
      const src2 = c2dSrcB > 0 ? new Uint8Array(e.memory.buffer, c2src.p, c2dSrcB).slice() : new Uint8Array(0);
      const v3Tangs = tCounts[0] > 0 ? new Float32Array(e.memory.buffer, v3t.p, Math.min(tCounts[0], lim.maxV3 * 4)).slice() : new Float32Array(0);
      const mDescs = tCounts[1] > 0 ? readM15TangentMeshDescs(e.memory, tmd.p, Math.min(tCounts[1], 8)) : [];
      const mTangs = tCounts[2] > 0 ? new Float32Array(e.memory.buffer, tmt.p, Math.min(tCounts[2], lim.maxV3 * 4)).slice() : new Float32Array(0);
      backend.setExt3D(extBytes);
      backend.syncShaders3D(descs, src, draws);
      backend.syncShaders2D(descs2, src2, draws2);
      backend.syncTangents3D(v3Tangs, mDescs, mTangs);
      const out = backend.renderPrepared(e, s);
      if (out) {
        smoothWasmMs = smoothWasmMs === 0 ? wasmBuildMs : smoothWasmMs * 0.8 + wasmBuildMs * 0.2;
        texWarm = true;
        lastEnvMode = envMode;
        if (onFrame) onFrame({ ...out.d, wasmMs: smoothWasmMs });
      }
    }
  }

  let stopLoop = () => {};
  const dispose = () => {
    if (disposed) return;
    disposed = true;
    stopLoop();
    window.removeEventListener("keydown", onKeyDown);
    window.removeEventListener("blur", onBlur);
    document.removeEventListener("visibilitychange", onVis);
    window.removeEventListener("pointermove", onMove);
    window.removeEventListener("pointerup", onUp);
    window.removeEventListener("pointercancel", onUp);
    bindCanvas(curCanvas, false);
    backend.dispose();
    if (sessionH) { e.fletch_web_showcase_session_destroy(sessionH); sessionH = 0n; }
    for (const b of extras) e.blood_free(b.p, b.n);
    freeM15Scratch(e, s);
  };
  stopLoop = runDemoLoop(stepFrame, dispose, lastTs, () => disposed);
  const sendAction = (action) => {
    if (action === "lighting") { flags ^= 1; if (!sessionH) texWarm = false; }
    else if (action === "colliders") flags ^= 2;
    else if (action === "reset") { yaw = 0.45; pitch = 0.21; zoom = 9.4; autoOrbit = true; }
  };
  return { get backend() { return backend.name; }, sendAction, dispose };
}

export async function mountLanternHollowWeb({
  wasmUrl,
  canvas,
  width = 800,
  height = 600,
  preferredBackend = "auto",
  onFrame = null,
  onAudioStop = null,
}) {
  const e = await instantiateDemoWasm(wasmUrl);

  canvas.width = width;
  canvas.height = height;
  const lim = SHOWCASE_DEMO_LIMITS;
  const s = allocM15Scratch(e, lim);
  const extras = [];
  const must = (n) => {
    const p = e.blood_alloc(n, 16) >>> 0;
    if (!p) throw new Error(`blood_alloc(${n}) failed`);
    const b = { p, bytes: n };
    extras.push(b);
    return b;
  };
  let texWarm = false;
  const hasSession = typeof e.lantern_web_session_create === "function"
    && typeof e.lantern_web_session_frame === "function"
    && typeof e.lantern_web_session_destroy === "function";
  let sessionH = 0n;
  let state, input, c2desc, c2draw, c2src;
  let backend = null;
  let curCanvas = canvas;
  let bindCanvas = () => {};
  try {
    const stateBytes = e.lantern_web_state_bytes() >>> 0;
    state = must(stateBytes);
    input = must(NEB_INPUT_BYTES);
    c2desc = must(16 * 32);
    c2draw = must(32 * 368);
    c2src = must(131072);
    e.lantern_web_init(42, state.p);
    if (hasSession) {
      sessionH = BigInt(e.lantern_web_session_create(42, width >>> 0, height >>> 0));
      if (!sessionH) throw new Error("lantern_web_session_create failed");
    }
    backend = await createM15WebRenderer({
      canvas, width, height, preferredBackend,
      onContextRestored: () => { texWarm = false; },
      onFallback: (ev) => {
        texWarm = false;
        if (ev?.canvas && ev.canvas !== curCanvas) { bindCanvas(curCanvas, false); curCanvas = ev.canvas; bindCanvas(curCanvas, true); }
      },
      onDeviceLost: (info) => { texWarm = false; console.warn("[fletch] WebGPU device lost:", info?.message || info?.reason || info); },
    });
  } catch (err) {
    if (sessionH) { e.lantern_web_session_destroy(sessionH); sessionH = 0n; }
    for (const b of extras) e.blood_free(b.p, b.bytes);
    freeM15Scratch(e, s);
    throw err;
  }
  curCanvas = backend.canvas || canvas;

  let heldMask = 0;
  let pressedMask = 0;
  let smoothWasmMs = 0;
  let lastTs = performance.now();
  let getInputViews = null;
  let disposed = false;
  const audioHost = createDemoAudioHost(e, e.lantern_web_mix_audio, () => state.p, onAudioStop);

  const keyBit = (code) => {
    switch (code) {
      case "KeyA": case "ArrowLeft": return 1;
      case "KeyD": case "ArrowRight": return 2;
      case "KeyW": case "ArrowUp": case "KeyZ": return 4;
      case "KeyS": case "ArrowDown": return 8;
      case "KeyJ": case "KeyX": return 16;
      case "Space": case "KeyK": return 32;
      case "KeyV": return 64;
      case "KeyR": return 128;
      default: return 0;
    }
  };
  const onKeyDown = (ev) => {
    if (ev.metaKey || ev.ctrlKey || ev.altKey) return;
    const bit = keyBit(ev.code);
    if (!bit) return;
    if (ev.code === "Space" || ev.code.startsWith("Arrow")) ev.preventDefault();
    if (!ev.repeat && (heldMask & bit) === 0) pressedMask |= bit;
    if (bit <= 16) heldMask |= bit;
  };
  const onKeyUp = (ev) => {
    const bit = keyBit(ev.code);
    if (bit && bit <= 16) heldMask &= ~bit;
  };
  const onDown = (ev) => { if (ev.button === 0) pressedMask |= 16; };
  const onVis = () => { if (document.hidden) { heldMask = 0; pressedMask = 0; } };
  const onBlur = () => { heldMask = 0; pressedMask = 0; };
  window.addEventListener("keydown", onKeyDown);
  window.addEventListener("keyup", onKeyUp);
  window.addEventListener("blur", onBlur);
  document.addEventListener("visibilitychange", onVis);
  bindCanvas = (c, on) => { c[on ? "addEventListener" : "removeEventListener"]("pointerdown", onDown); };
  bindCanvas(curCanvas, true);

  function stepFrame(ts) {
    if (disposed) return;
    const dt = Math.min(Math.max((ts - lastTs) / 1000, 0.004), 0.05);
    lastTs = ts;
    if (!getInputViews) getInputViews = makeMemViews(e.memory);
    const mv = getInputViews();
    const io = input.p >>> 2;
    mv.u32[io + 0] = ((heldMask & 0x7FFFFFFF) | (texWarm ? 0x80000000 : 0)) >>> 0;
    mv.u32[io + 1] = pressedMask >>> 0;
    mv.f32[io + 2] = 0; mv.f32[io + 3] = 0; mv.u32[io + 4] = 0;
    mv.f32[io + 5] = 0; mv.f32[io + 6] = 0; mv.u32[io + 7] = 0;
    pressedMask = 0;
    const wt0 = performance.now();
    const ok = sessionH
      ? (e.lantern_web_session_frame(
        sessionH, state.p, input.p, dt, width >>> 0, height >>> 0,
        s.v3.p, lim.maxV3, s.i3.p, lim.maxI3, s.d3.p, lim.maxD3, s.u3.p, lim.maxU3,
        s.v2.p, lim.maxV2, s.i2.p, lim.maxI2, s.d2.p, lim.maxD2,
        s.td.p, lim.maxTd, s.tp.p, lim.maxTp, s.hdr.p,
        s.sd3.p, lim.maxSd3, s.d3x.p, lim.maxD3x, s.inst.p, lim.maxInst,
        s.d2x.p, lim.maxD2x, s.rtd.p, lim.maxRtd, s.pfx.p, lim.maxPfx,
        s.env.p, s.sky.p, s.ehdr.p,
        c2desc.p, 16, c2draw.p, 32, c2src.p, 131072,
      ) >>> 0)
      : (e.lantern_web_frame(
        state.p, input.p, dt, width >>> 0, height >>> 0,
        s.v3.p, lim.maxV3, s.i3.p, lim.maxI3, s.d3.p, lim.maxD3, s.u3.p, lim.maxU3,
        s.v2.p, lim.maxV2, s.i2.p, lim.maxI2, s.d2.p, lim.maxD2,
        s.td.p, lim.maxTd, s.tp.p, lim.maxTp, s.hdr.p,
        s.sd3.p, lim.maxSd3, s.d3x.p, lim.maxD3x, s.inst.p, lim.maxInst,
        s.d2x.p, lim.maxD2x, s.rtd.p, lim.maxRtd, s.pfx.p, lim.maxPfx,
        s.env.p, s.sky.p, s.ehdr.p,
        c2desc.p, 16, c2draw.p, 32, c2src.p, 131072,
      ) >>> 0);
    const wasmBuildMs = performance.now() - wt0;
    if (ok) {
      const eh = new Uint32Array(e.memory.buffer, s.ehdr.p, 16);
      const c2dDescC = Math.min(eh[14] & 0xFFFF, 16);
      const c2dDrawC = Math.min(eh[14] >>> 16, 32);
      const c2dSrcB = Math.min(eh[15], 131072);
      const descs2 = c2dDescC > 0 ? readM15Shader2DDescs(e.memory, c2desc.p, c2dDescC) : [];
      const draws2 = c2dDrawC > 0 ? readM15Shader2DDraws(e.memory, c2draw.p, c2dDrawC) : new Uint8Array(0);
      const src2 = c2dSrcB > 0 ? new Uint8Array(e.memory.buffer, c2src.p, c2dSrcB).slice() : new Uint8Array(0);
      if (backend.syncShaders2D) backend.syncShaders2D(descs2, src2, draws2);
      const out = backend.renderPrepared(e, s);
      if (out) {
        smoothWasmMs = smoothWasmMs === 0 ? wasmBuildMs : smoothWasmMs * 0.8 + wasmBuildMs * 0.2;
        texWarm = true;
        if (onFrame) onFrame({ ...out.d, wasmMs: smoothWasmMs });
      }
    }
  }

  let stopLoop = () => {};
  const dispose = () => {
    if (disposed) return;
    disposed = true;
    stopLoop();
    audioHost.dispose();
    window.removeEventListener("keydown", onKeyDown);
    window.removeEventListener("keyup", onKeyUp);
    window.removeEventListener("blur", onBlur);
    document.removeEventListener("visibilitychange", onVis);
    bindCanvas(curCanvas, false);
    backend.dispose();
    if (sessionH) { e.lantern_web_session_destroy(sessionH); sessionH = 0n; }
    for (const b of extras) e.blood_free(b.p, b.bytes);
    freeM15Scratch(e, s);
  };

  stopLoop = runDemoLoop(stepFrame, dispose, lastTs, () => disposed);

  const sendAction = (action) => {
    switch (action) {
      case "swing": pressedMask |= 16; break;
      case "pulse": pressedMask |= 32; break;
      case "inspector": pressedMask |= 64; break;
      case "reset": pressedMask |= 128; break;
      default: break;
    }
  };
  return {
    get backend() { return backend.name; },
    sendAction,
    startAudioStream: (sr = 48000) => audioHost.streamer.start(sr),
    stopAudioStream: () => audioHost.streamer.stop(),
    isAudioStreaming: () => audioHost.streamer.isStreaming(),
    dispose,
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

export async function mountFletchWeb({
  wasmUrl,
  canvas,
  width = 320,
  height = 240,
  preferredBackend = "auto",
  onFrame = null,
  onAudioStop = null,
}) {
  const e = await instantiateDemoWasm(wasmUrl);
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
    try {
      inputCtl.pollGamepads();
      if (m15Scratch) backend.render(e, m15Scratch, tick >>> 0);
      else backend.render(e, null, tick >>> 0);
      if (disposed) return;
      if (onFrame) onFrame(tick >>> 0);
      if (disposed) return;
    } catch (err) {
      dispose();
      throw err;
    }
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
    get backend() { return backend.name; },
    input: inputCtl.state,
    playTestTone,
    startAudioStream: (sr = 48000) => audioStreamer.start(sr),
    stopAudioStream: () => { tonePhase = 0; audioStreamer.stop(); },
    isAudioStreaming: () => audioStreamer.isStreaming(),
    dispose,
  };
}
