// Zero-import browser host helpers (AudioWorklet streamer, DOM input, Web host APIs).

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
  const freePairs = [];
  const maxFreePairs = 8;
  const pushRecycled = (l, r) => {
    if (
      freePairs.length < maxFreePairs &&
      l instanceof Float32Array &&
      r instanceof Float32Array &&
      l.buffer !== r.buffer &&
      l.length === chunkFrames &&
      r.length === chunkFrames &&
      l.byteLength > 0 &&
      r.byteLength > 0 &&
      l.byteOffset === 0 &&
      r.byteOffset === 0
    ) {
      freePairs.push({ left: l, right: r });
    }
  };
  const takePair = () => {
    while (freePairs.length > 0) {
      const pair = freePairs.pop();
      if (
        pair.left.length === chunkFrames &&
        pair.right.length === chunkFrames &&
        pair.left.buffer.byteLength > 0 &&
        pair.right.buffer.byteLength > 0
      ) {
        return pair;
      }
    }
    return { left: new Float32Array(chunkFrames), right: new Float32Array(chunkFrames) };
  };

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
        const pCtx = stateListenerCtx;
        const p = pCtx.resume();
        if (p && typeof p.then === "function") {
          p.then(() => { if (stateListenerCtx === pCtx && pCtx.state === "running") stateResumeAttempts = 0; }, () => {}).finally(() => { if (stateListenerCtx === pCtx) stateResuming = false; });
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
      freePairs.length = 0;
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
    const pair = takePair();
    const left = pair.left;
    const right = pair.right;
    for (let i = 0; i < chunkFrames; i++) {
      left[i] = interleaved[i * 2];
      right[i] = interleaved[i * 2 + 1];
    }
    try {
      node.port.postMessage({ type: "push", left, right, recycle: true }, [left.buffer, right.buffer]);
      return true;
    } catch {
      // Reset worklet latch via stop+fallback.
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
            const msg = ev.data;
            if (!msg) return;
            if (Array.isArray(msg.recycle)) {
              for (let i = 0; i < msg.recycle.length; i++) {
                const pair = msg.recycle[i];
                if (Array.isArray(pair) && pair.length >= 2) pushRecycled(pair[0], pair[1]);
              }
            } else if (msg.recycleLeft && msg.recycleRight) {
              pushRecycled(msg.recycleLeft, msg.recycleRight);
            }
            if (msg.type === "need" && active && !disposed) {
              pushChunk(activeRate);
            }
          };
          try {
            node.connect(ctx.destination);
            let primed = true;
            for (let i = 0; i < 2 && primed && active; i++) primed = pushChunk(activeRate);
            if (!primed || !active) {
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
      // Active touches OR MouseButton.Left when touchEmulatesMouse.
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
      if (typeof url !== "string" || url.length === 0 || url.length > 2048) throw new Error("invalid fetch URL");
      let target = url;
      if (typeof globalThis.location?.href === "string") {
        const u = new URL(url, globalThis.location.href);
        if ((u.protocol !== "http:" && u.protocol !== "https:") || u.origin !== globalThis.location.origin) throw new Error(`refused URL: ${u.href}`);
        target = u.href;
      } else if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(url) && !/^https?:/i.test(url)) {
        throw new Error(`refused URL scheme: ${url}`);
      }
      const res = await fetch(target);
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
      for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i); if (c < 0x20 || c === 0x7F) return false; }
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
          if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(url) || url.startsWith("//") || url.startsWith("/\\") || url.startsWith("\\\\") || url.startsWith("\\/")) {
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
        let focusTimer = 0;
        const onFocusFallback = () => {
          focusTimer = setTimeout(() => finish([]), 500);
        };
        const finish = (files) => {
          if (settled) return;
          settled = true;
          if (focusTimer) { clearTimeout(focusTimer); focusTimer = 0; }
          if (typeof window !== "undefined") window.removeEventListener("focus", onFocusFallback);
          try { input.remove(); } catch {}
          resolve(files);
        };
        input.addEventListener("change", () => finish(input.files ? Array.from(input.files) : []), { once: true });
        input.addEventListener("cancel", () => finish([]), { once: true });
        if (typeof window !== "undefined") window.addEventListener("focus", onFocusFallback, { once: true });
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
