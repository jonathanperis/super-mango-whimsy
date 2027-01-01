import { describe, expect, test } from 'bun:test';
import fs from 'node:fs';
import path from 'node:path';
import {
  M15_EXT3D_BYTES,
  WEB_INPUT_PACKET_EX_BYTES,
  allocM15Scratch,
  freeM15Scratch,
} from '../src/web-blood/fletch/bridge.mjs';
import * as wgsl from '../src/web-blood/fletch/wgsl.mjs';

interface RawMangoWasmExports extends WebAssembly.Exports {
  memory: WebAssembly.Memory;
  __wasm_call_ctors?: () => void;
  blood_alloc: (bytes: number, align: number) => number;
  blood_free: (ptr: number, bytes: number) => void;
  mango_web_create: (w: number, h: number, flags: number, compTexMask: number) => bigint;
  mango_web_destroy: (handle: bigint) => number;
  mango_web_load_campaign_json: (handle: bigint, ptr: number, len: number) => number;
  mango_web_get_hud_state: (
    handle: bigint,
    outF32Ptr: number,
    outF32Cap: number,
    outU32Ptr: number,
    outU32Cap: number,
  ) => number;
  mango_web_step_and_render: (...args: Array<number | bigint>) => number;
}

describe('Wave 49e Web Blood Wasm32 runtime smoke & WGSL helper contracts', () => {
  test('instantiates mango_web.wasm.gz (0 imports, 43 exports), loads 35 stages, steps a frame, reads HUD, and destroys cleanly', async () => {
    const root = path.resolve(import.meta.dir, '..');
    const wasmGzPath = path.join(root, 'public', 'wasm', 'mango_web.wasm.gz');
    const campPath = path.join(root, 'public', 'data', 'campaign_stages.json');
    const wasmExists = fs.existsSync(wasmGzPath);
    if (process.env.REQUIRE_WASM_RUNTIME_TEST === '1') {
      expect(wasmExists).toBe(true);
    }
    if (!wasmExists) {
      return;
    }
    const wasmBytes = new Uint8Array(Bun.gunzipSync(new Uint8Array(fs.readFileSync(wasmGzPath))));
    const mod = await WebAssembly.compile(wasmBytes);

    expect(WebAssembly.Module.imports(mod).length).toBe(0);
    expect(WebAssembly.Module.exports(mod).length).toBe(43);

    const instance = await WebAssembly.instantiate(mod, {});
    const e = instance.exports as RawMangoWasmExports;
    if (typeof e.__wasm_call_ctors === 'function') e.__wasm_call_ctors();

    const blocks: Array<{ p: number; bytes: number }> = [];
    const alloc = (bytes: number) => {
      const p = e.blood_alloc(bytes, 16) >>> 0;
      expect(p).toBeGreaterThan(0);
      blocks.push({ p, bytes });
      return p;
    };

    const scratch = allocM15Scratch(e as unknown as Record<string, unknown>);
    const lim = scratch.lim;
    let handle = 0n;
    try {
      handle = e.mango_web_create(320, 180, 0, 3);
      expect(handle).not.toBe(0n);

      const campBytes = fs.readFileSync(campPath);
      const campPtr = e.blood_alloc(campBytes.byteLength, 16) >>> 0;
      expect(campPtr).toBeGreaterThan(0);
      let stageCount = 0;
      try {
        new Uint8Array(e.memory.buffer, campPtr, campBytes.byteLength).set(campBytes);
        stageCount = e.mango_web_load_campaign_json(handle, campPtr, campBytes.byteLength);
      } finally {
        e.blood_free(campPtr, campBytes.byteLength);
      }
      expect(stageCount).toBe(35);

      const MAX_C3D_DESCS = 16;
      const MAX_C3D_DRAWS = 512;
      const MAX_C3D_SRC = 1048576;
      const MAX_C2D_DESCS = 8;
      const MAX_C2D_DRAWS = 16;
      const MAX_C2D_SRC = 524288;
      const MAX_TANG_DESCS = 256;
      const MAX_TANG_FLOATS = 524288;

      const inpP = alloc(WEB_INPUT_PACKET_EX_BYTES);
      const ext3P = alloc(M15_EXT3D_BYTES);
      const c3dDescP = alloc(MAX_C3D_DESCS * 40);
      const c3dDrawP = alloc(MAX_C3D_DRAWS * 1552);
      const c3dSrcP = alloc(MAX_C3D_SRC);
      const c2dDescP = alloc(MAX_C2D_DESCS * 32);
      const c2dDrawP = alloc(MAX_C2D_DRAWS * 368);
      const c2dSrcP = alloc(MAX_C2D_SRC);
      const v3tP = alloc(lim.maxV3 * 16);
      const tmdP = alloc(MAX_TANG_DESCS * 16);
      const tmtP = alloc(MAX_TANG_FLOATS * 4);
      const tcP = alloc(16);
      const stP = alloc(64);
      const hudF32P = alloc(112);
      const hudU32P = alloc(112);

      new Uint8Array(e.memory.buffer, inpP, WEB_INPUT_PACKET_EX_BYTES).fill(0);
      const okStep = e.mango_web_step_and_render(
        handle,
        inpP,
        1 / 60,
        scratch.v3.p, lim.maxV3, scratch.i3.p, lim.maxI3, scratch.d3.p, lim.maxD3, scratch.u3.p, lim.maxU3,
        scratch.v2.p, lim.maxV2, scratch.i2.p, lim.maxI2, scratch.d2.p, lim.maxD2,
        scratch.td.p, lim.maxTd, scratch.tp.p, lim.maxTp, scratch.hdr.p,
        scratch.sd3.p, lim.maxSd3, scratch.d3x.p, lim.maxD3x, scratch.inst.p, lim.maxInst,
        scratch.d2x.p, lim.maxD2x, scratch.rtd.p, lim.maxRtd, scratch.pfx.p, lim.maxPfx,
        scratch.env.p, scratch.sky.p, scratch.ehdr.p,
        ext3P,
        c3dDescP, MAX_C3D_DESCS, c3dDrawP, MAX_C3D_DRAWS, c3dSrcP, MAX_C3D_SRC,
        c2dDescP, MAX_C2D_DESCS, c2dDrawP, MAX_C2D_DRAWS, c2dSrcP, MAX_C2D_SRC,
        v3tP, lim.maxV3 * 4, tmdP, MAX_TANG_DESCS * 4, tmtP, MAX_TANG_FLOATS, tcP, 4,
        stP, 16,
      );
      expect(okStep).toBe(1);

      const st = new Uint32Array(e.memory.buffer, stP, 16);
      expect(st[0]).toBe(0); // World 1 Sunpetal Meadow
      expect(st[11]).toBe(1); // c3dOk
      expect(st[12]).toBe(1); // c2dOk

      const okHud = e.mango_web_get_hud_state(handle, hudF32P, 28, hudU32P, 28);
      expect(okHud).toBe(1);
      const hudF = new Float32Array(e.memory.buffer, hudF32P, 28);
      expect(Number.isFinite(hudF[0])).toBe(true); // timerSec
      expect(Number.isFinite(hudF[2])).toBe(true); // playerXPx
      expect(Number.isFinite(hudF[3])).toBe(true); // playerYPx
      expect(hudF[2]).toBeGreaterThanOrEqual(0);
    } finally {
      if (handle !== 0n) {
        expect(e.mango_web_destroy(handle)).toBe(1);
      }
      for (const blk of blocks) {
        e.blood_free(blk.p, blk.bytes);
      }
      freeM15Scratch(e as unknown as Record<string, unknown>, scratch);
    }
  });

  test('exercises real exported pure helpers from wgsl.mjs', () => {
    const wgslMod = wgsl as {
      WGSL_M15_3D: string;
      shaderCacheKey: (slot: number, gen: number) => number | string;
      webgpuColorTarget2d: (fmt: string, blendIdx: number, stMode: number) => { format: string; writeMask?: number; blend?: unknown };
      webgpuDepthStencil2d: (stMode: number) => { format: string; stencilFront: { compare: string; passOp: string } };
      buildMipLevelRgba: (prev: Uint8Array, pw: number, ph: number, srgb: boolean) => { data: Uint8Array; w: number; h: number };
    };

    expect(wgslMod.WGSL_M15_3D).toContain('@vertex');
    expect(wgslMod.WGSL_M15_3D).toContain('@fragment');

    expect(wgslMod.shaderCacheKey(5, 2)).toBe(2 * 65536 + 5);
    expect(wgslMod.shaderCacheKey(70000, 3)).toBe('70000:3');

    const masked = wgslMod.webgpuColorTarget2d('rgba8unorm', 0, 1);
    expect(masked.writeMask).toBe(0);
    const blended = wgslMod.webgpuColorTarget2d('bgra8unorm', 0, 0);
    expect(blended.format).toBe('bgra8unorm');
    expect(blended.blend).toBeDefined();

    const dsWrite = wgslMod.webgpuDepthStencil2d(1);
    expect(dsWrite.format).toBe('stencil8');
    expect(dsWrite.stencilFront.passOp).toBe('replace');
    const dsEq = wgslMod.webgpuDepthStencil2d(2);
    expect(dsEq.stencilFront.compare).toBe('equal');

    const src = new Uint8Array([
      255, 0, 0, 255, 255, 0, 0, 255,
      0, 0, 0, 0, 0, 0, 0, 0,
    ]);
    const mipLin = wgslMod.buildMipLevelRgba(src, 2, 2, false);
    expect(mipLin.w).toBe(1);
    expect(mipLin.h).toBe(1);
    expect(mipLin.data[0]).toBe(128);
    expect(mipLin.data[3]).toBe(128);

    // sRGB alpha-weighted mip avoids dark fringing against transparent pixels
    const mipSrgb = wgslMod.buildMipLevelRgba(src, 2, 2, true);
    expect(mipSrgb.data[0]).toBe(255);
    expect(mipSrgb.data[3]).toBe(128);
  });
});
