// Zero-import browser host helpers (DOM input, Web host APIs).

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
  let cachedLeft = 0;
  let cachedTop = 0;
  let rectDirty = true;
  const markRectDirty = () => { rectDirty = true; };
  const readCanvasOrigin = () => {
    if (rectDirty) {
      const r = curCanvas?.getBoundingClientRect ? curCanvas.getBoundingClientRect() : null;
      cachedLeft = r ? r.left : 0;
      cachedTop = r ? r.top : 0;
      rectDirty = false;
    }
  };
  const onMouseMove = (ev) => {
    readCanvasOrigin();
    inp.mouseX = ev.clientX - cachedLeft;
    inp.mouseY = ev.clientY - cachedTop;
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
  const updateTouches = (ev, active, refreshRect) => {
    if (refreshRect) rectDirty = true;
    readCanvasOrigin();
    const list = ev.changedTouches || [];
    for (let i = 0; i < list.length; i++) {
      const t = list[i];
      if (!active) {
        inp.touches.delete(t.identifier);
      } else {
        const existing = inp.touches.get(t.identifier);
        if (existing || inp.touches.size < 10) {
          const tx = t.clientX - cachedLeft;
          const ty = t.clientY - cachedTop;
          const nx = Number.isFinite(tx) ? tx : 0;
          const ny = Number.isFinite(ty) ? ty : 0;
          if (existing) {
            existing.x = nx;
            existing.y = ny;
          } else {
            inp.touches.set(t.identifier, { id: t.identifier | 0, x: nx, y: ny });
          }
        }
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
  const onTouchStart = (ev) => { if (ev.cancelable) ev.preventDefault(); updateTouches(ev, true, true); };
  const onTouchMove = (ev) => { if (ev.cancelable) ev.preventDefault(); updateTouches(ev, true, false); };
  const onTouchEnd = (ev) => { updateTouches(ev, false, false); };
  const onTouchCancel = (ev) => { updateTouches(ev, false, false); };
  win?.addEventListener?.("resize", markRectDirty);
  win?.addEventListener?.("orientationchange", markRectDirty);
  win?.addEventListener?.("scroll", markRectDirty, { passive: true });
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
  const padScratch = [null, null, null, null];
  return {
    state: inp,
    pollGamepads() {
      padScratch[0] = null; padScratch[1] = null; padScratch[2] = null; padScratch[3] = null;
      if (typeof globalThis.navigator?.getGamepads === "function") {
        const pads = globalThis.navigator.getGamepads() || [];
        for (let i = 0; i < 4; i++) {
          padScratch[i] = pads[i] && pads[i].connected !== false ? pads[i] : null;
        }
      }
      inp.gamepads = padScratch;
      return padScratch;
    },
    writePacketEx(memory, ptr, flags = 0, backingScale = 1, skipGamepads = false) {
      if (memory.buffer !== pktBuf) {
        pktBuf = memory.buffer;
        pktU32 = new Uint32Array(pktBuf);
        pktI32 = new Int32Array(pktBuf);
        pktF32 = new Float32Array(pktBuf);
      }
      const p4 = ptr >>> 2, n4 = WEB_INPUT_PACKET_EX_BYTES >>> 2;
      pktU32.fill(0, p4, p4 + n4);
      for (const code of inp.keys) {
        const ki = domCodeToKeyIndex(code);
        if (ki >= 0 && ki < 82) pktU32[p4 + (ki >>> 5)] |= 1 << (ki & 31);
      }
      for (const code of inp.pressed) {
        const ki = domCodeToKeyIndex(code);
        if (ki >= 0 && ki < 82) pktU32[p4 + 3 + (ki >>> 5)] |= 1 << (ki & 31);
      }
      for (const code of inp.repeat) {
        const ki = domCodeToKeyIndex(code);
        if (ki >= 0 && ki < 82) pktU32[p4 + 6 + (ki >>> 5)] |= 1 << (ki & 31);
      }
      inp.pressed.clear();
      inp.repeat.clear();
      // Active touches OR MouseButton.Left when touchEmulatesMouse.
      pktU32[p4 + 9] = ((inp.mouseButtons & 31) | (touchEmulatesMouse && inp.touches.size > 0 ? 1 : 0)) >>> 0;
      pktF32[p4 + 10] = Number.isFinite(inp.mouseX) ? inp.mouseX : 0;
      pktF32[p4 + 11] = Number.isFinite(inp.mouseY) ? inp.mouseY : 0;
      pktF32[p4 + 12] = Number.isFinite(inp.wheelX) ? inp.wheelX : 0;
      pktF32[p4 + 13] = Number.isFinite(inp.wheelY) ? inp.wheelY : 0;
      inp.wheelX = 0;
      inp.wheelY = 0;
      pktU32[p4 + 14] = inp.modifiers >>> 0;
      pktF32[p4 + 15] = Number.isFinite(backingScale) && backingScale > 0 ? backingScale : 1;
      let gpMask = 0;
      if (!skipGamepads) {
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
          pktU32[p4 + 18 + pi] = btns >>> 0;
          const stickCount = Math.min(4, gAxes.length);
          for (let ai = 0; ai < stickCount; ai++) {
            const av = gAxes[ai];
            pktF32[p4 + 22 + pi * 6 + ai] = Number.isFinite(av) ? Math.max(-1, Math.min(1, av)) : 0;
          }
          const useBtnTriggers = isStandard;
          if (useBtnTriggers) {
            const ltRaw = gBtns[6] ? (typeof gBtns[6].value === "number" ? gBtns[6].value : (gBtns[6].pressed ? 1 : 0)) : 0;
            const rtRaw = gBtns[7] ? (typeof gBtns[7].value === "number" ? gBtns[7].value : (gBtns[7].pressed ? 1 : 0)) : 0;
            pktF32[p4 + 22 + pi * 6 + 4] = Number.isFinite(ltRaw) ? Math.max(0, Math.min(1, ltRaw)) : 0;
            pktF32[p4 + 22 + pi * 6 + 5] = Number.isFinite(rtRaw) ? Math.max(0, Math.min(1, rtRaw)) : 0;
          } else {
            for (let ai = 4; ai < Math.min(6, gAxes.length); ai++) {
              const av = gAxes[ai];
              pktF32[p4 + 22 + pi * 6 + ai] = Number.isFinite(av) ? Math.max(-1, Math.min(1, av)) : 0;
            }
          }
        }
      }
      pktU32[p4 + 16] = (flags | ((gpMask & 1) !== 0 ? 8 : 0)) >>> 0;
      pktU32[p4 + 17] = gpMask >>> 0;
      let ti = 0;
      for (const tp of inp.touches.values()) {
        if (ti >= 10) break;
        pktI32[p4 + 47 + ti] = tp.id | 0;
        pktF32[p4 + 57 + ti * 2] = Number.isFinite(tp.x) ? tp.x : 0;
        pktF32[p4 + 57 + ti * 2 + 1] = Number.isFinite(tp.y) ? tp.y : 0;
        ti += 1;
      }
      pktU32[p4 + 46] = ti >>> 0;
    },
    rebindCanvas(next) {
      if (!next || next === curCanvas) return;
      bindC(curCanvas, false);
      curCanvas = next;
      rectDirty = true;
      bindC(curCanvas, true);
    },
    dispose() {
      win?.removeEventListener?.("resize", markRectDirty);
      win?.removeEventListener?.("orientationchange", markRectDirty);
      win?.removeEventListener?.("scroll", markRectDirty);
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
