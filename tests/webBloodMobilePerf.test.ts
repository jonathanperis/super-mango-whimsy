import { describe, expect, test } from 'bun:test';
import {
  BloodDrsGovernor,
  computeScaledBackingSize,
  isMobileDevice,
  resolveDefaultGraphicsOptions,
  resolveMaxDpr,
  resolveMaxEdgeCap,
  snapFrameDeltaSec,
} from '../src/web-blood/mobilePerf';

describe('mobilePerf helpers', () => {
  test('isMobileDevice detects phones, iPadOS touch Macs, and coarse small viewports', () => {
    expect(isMobileDevice({ userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)' }, { innerWidth: 390, innerHeight: 844 })).toBe(true);
    expect(isMobileDevice({ userAgent: 'Mozilla/5.0 (Linux; Android 15; Pixel 9)' }, { innerWidth: 412, innerHeight: 915 })).toBe(true);
    expect(isMobileDevice({ userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', maxTouchPoints: 5 }, { innerWidth: 1024, innerHeight: 768 })).toBe(true);
    expect(
      isMobileDevice(
        { userAgent: 'Mozilla/5.0 (X11; Linux x86_64)', maxTouchPoints: 2 },
        { innerWidth: 400, innerHeight: 800, matchMedia: () => ({ matches: true }) },
      ),
    ).toBe(true);
    expect(
      isMobileDevice(
        { userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', maxTouchPoints: 0 },
        { innerWidth: 1440, innerHeight: 900, matchMedia: () => ({ matches: false }) },
      ),
    ).toBe(false);
    expect(
      isMobileDevice(
        { userAgent: 'Mozilla/5.0 (X11; Linux x86_64)', maxTouchPoints: 1 },
        { innerWidth: 1280, innerHeight: 1000, matchMedia: () => ({ matches: true }) },
      ),
    ).toBe(false);
  });

  test('resolveDefaultGraphicsOptions defaults mobile to high/no-gtao/no-dof/bloom while preserving desktop & shotMode', () => {
    expect(resolveDefaultGraphicsOptions(true, false)).toEqual({
      quality: 'high',
      gtao: false,
      dof: false,
      bloom: true,
    });
    expect(resolveDefaultGraphicsOptions(true, false, { quality: 'balanced', gtao: true, dof: false, bloom: false })).toEqual({
      quality: 'balanced',
      gtao: true,
      dof: false,
      bloom: false,
    });
    expect(resolveDefaultGraphicsOptions(false, false)).toEqual({
      quality: 'ultra',
      gtao: true,
      dof: true,
      bloom: true,
    });
    expect(resolveDefaultGraphicsOptions(true, true, { quality: 'balanced', gtao: false, dof: false, bloom: false })).toEqual({
      quality: 'ultra',
      gtao: true,
      dof: true,
      bloom: true,
    });
  });

  test('resolveMaxDpr caps mobile DPR by tier and keeps desktop/shotMode at 2.0', () => {
    expect(resolveMaxDpr('balanced', true, false)).toBe(1.0);
    expect(resolveMaxDpr('high', true, false)).toBe(1.25);
    expect(resolveMaxDpr('ultra', true, false)).toBe(1.5);
    expect(resolveMaxDpr('cinematic', true, false)).toBe(1.5);
    expect(resolveMaxDpr('balanced', false, false)).toBe(2.0);
    expect(resolveMaxDpr('high', true, true)).toBe(2.0);
  });

  test('resolveMaxEdgeCap keeps 2560 exclusively for desktop WebGPU cinematic mode', () => {
    expect(resolveMaxEdgeCap('cinematic', false, false, false)).toBe(2560);
    expect(resolveMaxEdgeCap('cinematic', false, false, true)).toBe(1920);
    expect(resolveMaxEdgeCap('ultra', false, false, false)).toBe(1920);
    expect(resolveMaxEdgeCap('high', false, false, false)).toBe(1920);
    expect(resolveMaxEdgeCap('balanced', false, false, false)).toBe(1920);
    expect(resolveMaxEdgeCap('cinematic', true, false, false)).toBe(1920);
    expect(resolveMaxEdgeCap('cinematic', false, true, false)).toBe(1920);
  });

  test('snapFrameDeltaSec snaps near 60Hz/120Hz and clamps outliers', () => {
    expect(snapFrameDeltaSec(0.0161)).toBeCloseTo(1 / 60, 6);
    expect(snapFrameDeltaSec(0.0085)).toBeCloseTo(1 / 120, 6);
    expect(snapFrameDeltaSec(0.024)).toBeCloseTo(0.024, 6);
    expect(snapFrameDeltaSec(0.25)).toBe(0.05);
    expect(snapFrameDeltaSec(-1)).toBeCloseTo(1 / 60, 6);
    expect(snapFrameDeltaSec(Number.NaN)).toBeCloseTo(1 / 60, 6);
  });

  test('BloodDrsGovernor steps down smoothly with cooldown, climbs back on fast frames, and emits stepDownQuality when pinned slow', () => {
    const gov = new BloodDrsGovernor({ minScale: 0.75, maxScale: 1.0, step: 0.05, minAdjustIntervalMs: 600 });
    expect(gov.scale).toBe(1.0);

    // Ignoring outlier spikes > 120ms
    expect(gov.update(200, 100, false)).toEqual({ scale: 1.0, changed: false, stepDownQuality: false });

    // Drive sustained 28ms frames -> should step down after 12 frames, respecting 600ms cooldown
    let t = 0;
    let changedCount = 0;
    let sawStepDown = false;
    for (let i = 0; i < 240; i++) {
      t += 28;
      const r = gov.update(28, t, false);
      if (r.changed) changedCount += 1;
      if (r.stepDownQuality) sawStepDown = true;
    }
    expect(gov.scale).toBe(0.75);
    expect(changedCount).toBe(5); // 1.00 -> 0.95 -> 0.90 -> 0.85 -> 0.80 -> 0.75
    expect(sawStepDown).toBe(true);

    // Quality locked suppresses stepDownQuality
    let lockedStepDown = false;
    for (let i = 0; i < 120; i++) {
      t += 30;
      if (gov.update(30, t, true).stepDownQuality) lockedStepDown = true;
    }
    expect(lockedStepDown).toBe(false);

    // Sustained 10ms frames climb back toward 1.0
    for (let i = 0; i < 400; i++) {
      t += 10;
      gov.update(10, t, false);
    }
    expect(gov.scale).toBe(1.0);

    // reset restores maxScale and clears history
    gov.update(30, t + 1000, false);
    gov.reset();
    expect(gov.scale).toBe(1.0);
  });

  test('BloodDrsGovernor reacts to sustained 18.8ms (~53 FPS) frames while holding 16.67ms (60 FPS) steady', () => {
    const gov = new BloodDrsGovernor({ minScale: 0.75, maxScale: 1.0, step: 0.05, minAdjustIntervalMs: 600 });
    let t = 0;
    for (let i = 0; i < 120; i++) {
      t += 16.67;
      gov.update(16.67, t, false);
    }
    expect(gov.scale).toBe(1.0);

    let steppedDown = false;
    for (let i = 0; i < 80; i++) {
      t += 18.8;
      if (gov.update(18.8, t, false).changed) steppedDown = true;
    }
    expect(steppedDown).toBe(true);
    expect(gov.scale).toBeLessThan(1.0);
  });

  test('computeScaledBackingSize clamps to maxEdgeCap before applying drsScale', () => {
    expect(computeScaledBackingSize(1440, 900, 2, 1920, 1.0)).toEqual({ w: 1920, h: 1200 });
    expect(computeScaledBackingSize(1440, 900, 2, 1920, 0.85)).toEqual({ w: 1632, h: 1020 });
    expect(computeScaledBackingSize(1440, 900, 2, 1920, 0.72)).toEqual({ w: 1382, h: 864 });

    expect(computeScaledBackingSize(1440, 900, 2, 2560, 1.0)).toEqual({ w: 2560, h: 1600 });
    expect(computeScaledBackingSize(1440, 900, 2, 2560, 0.85)).toEqual({ w: 2176, h: 1360 });

    expect(computeScaledBackingSize(390, 844, 1.25, 1920, 1.0)).toEqual({ w: 488, h: 1056 });
    expect(computeScaledBackingSize(390, 844, 1.25, 1920, 0.8)).toEqual({ w: 390, h: 844 });

    expect(computeScaledBackingSize(100, 80, 1, 1920, 0.5)).toEqual({ w: 240, h: 160 });
    expect(computeScaledBackingSize(Number.NaN, -10, Number.NaN, 0, Number.NaN)).toEqual({ w: 1280, h: 720 });
  });

  test('BloodDrsGovernor respects warmupFrames, waits a full cooldown after warmup, and resets cleanly', () => {
    const gov = new BloodDrsGovernor({
      minScale: 0.72,
      maxScale: 1.0,
      step: 0.05,
      minAdjustIntervalMs: 900,
      warmupFrames: 30,
    });
    let t = 0;
    for (let i = 0; i < 30; i++) {
      t += 45;
      const r = gov.update(45, t, true);
      expect(r).toEqual({ scale: 1.0, changed: false, stepDownQuality: false });
    }
    const afterWarmupMs = t;
    // Fast 16.67ms frames during cooldown must stay at 1.0 (boot spikes didn't pollute EMA)
    for (let i = 0; i < 70; i++) {
      t += 16.67;
      const r = gov.update(16.67, t, true);
      expect(r.scale).toBe(1.0);
    }
    // Sustained 25ms frames inside cooldown must wait until minAdjustIntervalMs after warmup
    const gov2 = new BloodDrsGovernor({
      minScale: 0.72,
      maxScale: 1.0,
      step: 0.05,
      minAdjustIntervalMs: 900,
      warmupFrames: 10,
    });
    let t2 = 0;
    for (let i = 0; i < 10; i++) {
      t2 += 45;
      expect(gov2.update(45, t2, true).scale).toBe(1.0);
    }
    const wEnd = t2;
    for (let i = 0; i < 20; i++) {
      t2 += 25; // 500ms < 900ms cooldown
      expect(gov2.update(25, t2, true).scale).toBe(1.0);
    }
    expect(t2 - wEnd).toBeLessThan(900);
    for (let i = 0; i < 25; i++) {
      t2 += 25; // crosses 900ms cooldown
      gov2.update(25, t2, true);
    }
    expect(gov2.scale).toBeLessThan(1.0);
    gov2.reset();
    expect(gov2.scale).toBe(1.0);
    for (let i = 0; i < 10; i++) {
      t2 += 45;
      expect(gov2.update(45, t2, true).scale).toBe(1.0);
    }
    expect(afterWarmupMs).toBe(1350);
  });

  test('BloodDrsGovernor ignores isolated 33.3ms vsync spikes and absorbs post-resize 66.7ms stalls', () => {
    const gov = new BloodDrsGovernor({
      minScale: 0.72,
      maxScale: 1.0,
      step: 0.05,
      minAdjustIntervalMs: 900,
      postResizeGraceFrames: 4,
    });
    let t = 0;
    let changes = 0;
    for (let i = 0; i < 240; i++) {
      const dt = i > 0 && i % 60 === 0 ? 33.3 : 16.67;
      t += dt;
      if (gov.update(dt, t, false).changed) changes += 1;
    }
    expect(gov.scale).toBe(1.0);
    expect(changes).toBe(0);

    // Trigger one genuine downscale (1.0 -> 0.95) via sustained 24ms frames
    let downscaledAt = -1;
    for (let i = 0; i < 60; i++) {
      t += 24;
      const r = gov.update(24, t, false);
      if (r.changed) {
        downscaledAt = i;
        break;
      }
    }
    expect(downscaledAt).toBeGreaterThanOrEqual(0);
    expect(gov.scale).toBe(0.95);

    // Immediate 66.7ms RT-reallocation stall followed by 16.67ms steady frames must not cascade
    t += 66.7;
    expect(gov.update(66.7, t, false)).toEqual({ scale: 0.95, changed: false, stepDownQuality: false });
    let cascadeChanges = 0;
    for (let i = 0; i < 120; i++) {
      t += 16.67;
      if (gov.update(16.67, t, false).changed) cascadeChanges += 1;
    }
    expect(cascadeChanges).toBe(0);
    expect(gov.scale).toBe(0.95);
  });
});
