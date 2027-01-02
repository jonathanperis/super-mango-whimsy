import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { BloodDrsGovernor } from '../src/web-blood/mobilePerf';
import { attachWebInputListeners, WEB_INPUT_PACKET_EX_BYTES } from '../src/web-blood/fletch/host.mjs';
import { readM15Ext3D, readM15Shader2DDraws, readM15Shader3DDraws } from '../src/web-blood/fletch/bridge.mjs';
import { EditorStore } from '../src/editor/state';

const ROOT = resolve(import.meta.dir, '..');

describe('Wave 50b — 60Hz DRS recovery, zero-copy bridge, input & Studio speed hardening', () => {
  test('BloodDrsGovernor recovers back to 1.0 on 60Hz VSync displays when workMs has headroom', () => {
    const gov = new BloodDrsGovernor({
      minScale: 0.75,
      maxScale: 1.0,
      step: 0.05,
      minAdjustIntervalMs: 600,
      postResizeGraceFrames: 2,
    });
    let t = 0;
    // Drive two slow windows (24ms) to drop scale from 1.0 -> 0.95 -> 0.90
    for (let i = 0; i < 80; i += 1) {
      t += 24;
      gov.update(24, t, true, 16.0);
    }
    expect(gov.scale).toBeLessThan(1.0);

    // Without workMs (legacy 60Hz caller), 16.67ms VSync does not falsely scale up
    const dippedScale = gov.scale;
    for (let i = 0; i < 120; i += 1) {
      t += 16.67;
      gov.update(16.67, t, true);
    }
    expect(gov.scale).toBe(dippedScale);

    // With workMs = 4.2ms (< 11.5ms headroom) on steady 16.67ms VSync, DRS climbs back to 1.0
    for (let i = 0; i < 240; i += 1) {
      t += 16.67;
      gov.update(16.67, t, true, 4.2);
    }
    expect(gov.scale).toBe(1.0);
  });

  test('BloodDrsGovernor reuses result object across frames (zero per-frame allocation)', () => {
    const gov = new BloodDrsGovernor();
    const r1 = gov.update(16.67, 100, true, 3.0);
    const r2 = gov.update(16.67, 116.67, true, 3.0);
    expect(r1).toBe(r2);
  });

  test('writePacketEx respects skipGamepads without polling navigator.getGamepads()', () => {
    const origNav = globalThis.navigator;
    let pollCalls = 0;
    Object.defineProperty(globalThis, 'navigator', {
      configurable: true,
      value: {
        getGamepads: () => {
          pollCalls += 1;
          return [{ connected: true, mapping: 'standard', buttons: [{ pressed: true, value: 1 }], axes: [0, 0, 0, 0] }];
        },
      },
    });
    try {
      const mem = new WebAssembly.Memory({ initial: 1 });
      const ctrl = attachWebInputListeners(null);
      ctrl.writePacketEx(mem, 64, 0, 1, true);
      expect(pollCalls).toBe(0);
      const u32 = new Uint32Array(mem.buffer, 64, WEB_INPUT_PACKET_EX_BYTES >>> 2);
      expect(u32[16] & 8).toBe(0);
      expect(u32[17]).toBe(0);

      ctrl.writePacketEx(mem, 64, 0, 1, false);
      expect(pollCalls).toBe(1);
      expect(u32[17]).toBe(1);
      ctrl.dispose();
    } finally {
      Object.defineProperty(globalThis, 'navigator', { configurable: true, value: origNav });
    }
  });

  test('readM15Ext3D / readM15Shader3DDraws / readM15Shader2DDraws copy into reusable dst buffers without reallocating', () => {
    const mem = new WebAssembly.Memory({ initial: 1 });
    const u8 = new Uint8Array(mem.buffer);
    u8[128] = 0x5a;
    u8[128 + 959] = 0xa5;
    const extDst = new Uint8Array(960);
    const extOut = readM15Ext3D(mem, 128, extDst);
    expect(extOut).toBe(extDst);
    expect(extOut[0]).toBe(0x5a);
    expect(extOut[959]).toBe(0xa5);

    u8[2048] = 0x77;
    const c3dDst = new Uint8Array(1552 * 2);
    const c3dOut = readM15Shader3DDraws(mem, 2048, 1, c3dDst);
    expect(c3dOut.buffer).toBe(c3dDst.buffer);
    expect(c3dOut.byteLength).toBe(1552);
    expect(c3dOut[0]).toBe(0x77);

    u8[8192] = 0x33;
    const c2dDst = new Uint8Array(368 * 2);
    const c2dOut = readM15Shader2DDraws(mem, 8192, 1, c2dDst);
    expect(c2dOut.buffer).toBe(c2dDst.buffer);
    expect(c2dOut.byteLength).toBe(368);
    expect(c2dOut[0]).toBe(0x33);
  });

  test('EditorStore exposes isInTransaction and defers analytics/validation until commitTransaction', () => {
    const store = new EditorStore();
    expect(store.isInTransaction).toBe(false);
    const initialAnalytics = store.analytics;
    store.beginTransaction();
    expect(store.isInTransaction).toBe(true);
    store.addEntity('coin', 400, 220);
    // During an active drag transaction, analytics object is not recomputed per mousemove
    expect(store.analytics).toBe(initialAnalytics);
    store.commitTransaction('Drag coin');
    expect(store.isInTransaction).toBe(false);
    expect(store.analytics).not.toBe(initialAnalytics);
  });

  test('WebGPU/WebGL2 bridges use integer pipeline keys, compact Ext3D slices, and lazy Studio biomes', () => {
    const wgslSrc = readFileSync(resolve(ROOT, 'src/web-blood/fletch/wgsl.mjs'), 'utf8');
    expect(wgslSrc).not.toContain('`${fmt}:${depthFmt}:${hasInst');
    expect(wgslSrc).not.toContain('`${skey}:${fmt}:${depthFmt}:${hasInst');
    expect(wgslSrc).not.toContain('`${fmt}:${bi}:${sm}:');

    const bridgeSrc = readFileSync(resolve(ROOT, 'src/web-blood/fletch/bridge.mjs'), 'utf8');
    expect(bridgeSrc).toContain('physToExtSlice');
    expect(bridgeSrc).toContain('getDummyC3dShBg');
    expect(bridgeSrc).toContain('invalidateStaticTex');
    expect(bridgeSrc).toContain('invalidateRt');

    const glSrc = readFileSync(resolve(ROOT, 'src/web-blood/fletch/webgl2.mjs'), 'utf8');
    expect(glSrc).toContain('physToExtSlice');
    expect(glSrc).toContain('c3dLastExtOff');
    expect(glSrc).toContain('gl.uniformMatrix4fv(loc.vp, false, c3dDrawsF32, sOff, 16)');

    const shellSrc = readFileSync(resolve(ROOT, 'src/web-blood/shell.ts'), 'utf8');
    expect(shellSrc).toContain("await import('../ui/hud')");
    expect(shellSrc).not.toContain('[1, 2, 3, 4, 5, 6].map((bi) => ensureBiomeTextures(bi))');
    expect(shellSrc).toContain('const INIT_COMP_TEX_BYTES = 2 * 1024 * 1024;');
    expect(shellSrc).toContain('const MAX_MESH_VERTS = 65536;');
  });

  test('vite.config.ts unusedWebTextures never prunes any texture swatch referenced by about/index.html', () => {
    const aboutHtml = readFileSync(resolve(ROOT, 'about/index.html'), 'utf8');
    const viteSrc = readFileSync(resolve(ROOT, 'vite.config.ts'), 'utf8');
    const pruneMatch = viteSrc.match(/const unusedWebTextures = \[([\s\S]*?)\];/);
    expect(pruneMatch).toBeTruthy();
    const prunedBlock = pruneMatch![1]!;
    const refs = [...aboutHtml.matchAll(/src="\.\.\/(textures\/[^"]+)"/g)].map((m) => m[1]!);
    expect(refs.length).toBeGreaterThanOrEqual(5);
    for (const rel of refs) {
      expect(prunedBlock).not.toContain(`'${rel}'`);
      expect(readFileSync(resolve(ROOT, 'public', rel)).byteLength).toBeGreaterThan(0);
    }
  });
});
