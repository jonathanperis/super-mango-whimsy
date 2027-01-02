// Pure zero-Three.js mobile performance, DPR, VSync-snap, and DRS helpers for Blood Wasm32 web.

import type { GameSettings } from '../level/types';

export type BloodQualityTier = GameSettings['quality'];

export interface BloodGraphicsOptions {
  quality: BloodQualityTier;
  gtao: boolean;
  dof: boolean;
  bloom: boolean;
}

export interface MobileNavLike {
  userAgent?: string;
  maxTouchPoints?: number;
}

export interface MobileWinLike {
  innerWidth?: number;
  innerHeight?: number;
  matchMedia?: (query: string) => { matches: boolean };
}

export function isMobileDevice(nav?: MobileNavLike, win?: MobileWinLike): boolean {
  const n = nav ?? (typeof navigator !== 'undefined' ? navigator : undefined);
  const w = win ?? (typeof window !== 'undefined' ? window : undefined);
  const ua = n?.userAgent ?? '';
  if (/Android|iPhone|iPad|iPod|Mobile/i.test(ua)) return true;
  if (/Macintosh/i.test(ua) && (n?.maxTouchPoints ?? 0) > 1) return true;
  const coarse = Boolean(w?.matchMedia?.('(pointer: coarse)').matches);
  if (coarse) {
    const minDim = Math.min(w?.innerWidth ?? 0, w?.innerHeight ?? 0);
    if (minDim > 0 && minDim <= 900) return true;
  }
  return false;
}

export function resolveDefaultGraphicsOptions(
  mobile: boolean,
  shotMode: boolean,
  saved: Partial<BloodGraphicsOptions> = {},
): BloodGraphicsOptions {
  if (shotMode) {
    return { quality: 'ultra', gtao: true, dof: true, bloom: true };
  }
  const hasSavedQuality =
    saved.quality === 'balanced' ||
    saved.quality === 'high' ||
    saved.quality === 'ultra' ||
    saved.quality === 'cinematic';
  if (!mobile) {
    return {
      quality: hasSavedQuality ? (saved.quality as BloodQualityTier) : 'ultra',
      gtao: saved.gtao !== false,
      dof: saved.dof !== false,
      bloom: saved.bloom !== false,
    };
  }
  return {
    quality: hasSavedQuality ? (saved.quality as BloodQualityTier) : 'high',
    gtao: typeof saved.gtao === 'boolean' ? saved.gtao : false,
    dof: typeof saved.dof === 'boolean' ? saved.dof : false,
    bloom: typeof saved.bloom === 'boolean' ? saved.bloom : true,
  };
}

export function resolveMaxDpr(
  quality: BloodQualityTier | undefined,
  mobile: boolean,
  shotMode: boolean,
): number {
  if (shotMode || !mobile) return 2.0;
  if (quality === 'balanced') return 1.0;
  if (quality === 'high') return 1.25;
  return 1.5;
}

export function resolveMaxEdgeCap(
  quality: BloodQualityTier | undefined,
  mobile: boolean,
  shotMode: boolean,
  webgpuUnavailable: boolean,
): number {
  if (!mobile && !shotMode && !webgpuUnavailable && quality === 'cinematic') return 2560;
  return 1920;
}

export function computeScaledBackingSize(
  cssW: number,
  cssH: number,
  dpr: number,
  maxEdgeCap: number,
  drsScale: number,
): { w: number; h: number } {
  const safeW = Number.isFinite(cssW) && cssW > 0 ? cssW : 1280;
  const safeH = Number.isFinite(cssH) && cssH > 0 ? cssH : 720;
  const safeDpr = Number.isFinite(dpr) && dpr > 0 ? dpr : 1;
  const safeCap = Number.isFinite(maxEdgeCap) && maxEdgeCap > 0 ? maxEdgeCap : 1920;
  const safeScale = Number.isFinite(drsScale) ? Math.max(0.5, Math.min(1, drsScale)) : 1;
  const baseW = safeW * safeDpr;
  const baseH = safeH * safeDpr;
  const baseMaxEdge = Math.max(baseW, baseH);
  const fit = baseMaxEdge > safeCap ? safeCap / baseMaxEdge : 1;
  const w = Math.max(240, Math.round((baseW * fit * safeScale) / 2) * 2);
  const h = Math.max(160, Math.round((baseH * fit * safeScale) / 2) * 2);
  return { w, h };
}

export function snapFrameDeltaSec(rawDtSec: number): number {
  if (!Number.isFinite(rawDtSec) || rawDtSec <= 0) return 1 / 60;
  let dt = Math.max(0.001, Math.min(0.05, rawDtSec));
  if (Math.abs(dt - 1 / 60) < 0.0018) dt = 1 / 60;
  else if (Math.abs(dt - 1 / 120) < 0.0014) dt = 1 / 120;
  return dt;
}

export interface DrsUpdateResult {
  scale: number;
  changed: boolean;
  stepDownQuality: boolean;
}

export class BloodDrsGovernor {
  readonly minScale: number;
  readonly maxScale: number;
  readonly step: number;
  readonly minAdjustIntervalMs: number;
  readonly warmupFrames: number;
  readonly postResizeGraceFrames: number;
  private _scale: number;
  private _warmupLeft: number;
  private _graceLeft = 0;
  private _slowWindowStreak = 0;
  private _fastWorkWindowStreak = 0;
  private _lastAdjustMs = -Infinity;
  private _emaMs = 16.67;
  private _windowFrames = 0;
  private _windowSumMs = 0;
  private _windowWorkSumMs = 0;
  private _windowWorkCount = 0;
  private _slowPinnedFrames = 0;
  private _slowPinnedSumMs = 0;
  private readonly _result: DrsUpdateResult = { scale: 1.0, changed: false, stepDownQuality: false };

  constructor(opts?: {
    minScale?: number;
    maxScale?: number;
    step?: number;
    minAdjustIntervalMs?: number;
    warmupFrames?: number;
    postResizeGraceFrames?: number;
  }) {
    this.minScale = opts?.minScale ?? 0.75;
    this.maxScale = opts?.maxScale ?? 1.0;
    this.step = opts?.step ?? 0.05;
    this.minAdjustIntervalMs = opts?.minAdjustIntervalMs ?? 600;
    this.warmupFrames = Math.max(0, Math.floor(opts?.warmupFrames ?? 0));
    this.postResizeGraceFrames = Math.max(0, Math.floor(opts?.postResizeGraceFrames ?? 4));
    this._scale = this.maxScale;
    this._warmupLeft = this.warmupFrames;
  }

  get scale(): number {
    return this._scale;
  }

  reset(): void {
    this._scale = this.maxScale;
    this._warmupLeft = this.warmupFrames;
    this._graceLeft = 0;
    this._slowWindowStreak = 0;
    this._fastWorkWindowStreak = 0;
    this._lastAdjustMs = -Infinity;
    this._emaMs = 16.67;
    this._windowFrames = 0;
    this._windowSumMs = 0;
    this._windowWorkSumMs = 0;
    this._windowWorkCount = 0;
    this._slowPinnedFrames = 0;
    this._slowPinnedSumMs = 0;
  }

  private _ret(changed: boolean, stepDownQuality: boolean): DrsUpdateResult {
    this._result.scale = this._scale;
    this._result.changed = changed;
    this._result.stepDownQuality = stepDownQuality;
    return this._result;
  }

  update(rawDtMs: number, nowMs: number, qualityLocked: boolean, workMs?: number): DrsUpdateResult {
    if (!Number.isFinite(rawDtMs) || rawDtMs <= 0 || rawDtMs > 120) {
      return this._ret(false, false);
    }
    if (this._warmupLeft > 0) {
      this._warmupLeft -= 1;
      if (this._warmupLeft === 0) {
        this._lastAdjustMs = nowMs;
      }
      return this._ret(false, false);
    }
    if (this._graceLeft > 0) {
      this._graceLeft -= 1;
      return this._ret(false, false);
    }
    this._emaMs = this._emaMs * 0.88 + rawDtMs * 0.12;
    this._windowFrames += 1;
    this._windowSumMs += rawDtMs;
    if (workMs !== undefined && Number.isFinite(workMs) && workMs >= 0 && workMs <= 120) {
      this._windowWorkSumMs += workMs;
      this._windowWorkCount += 1;
    }

    let changed = false;
    if (this._windowFrames >= 12) {
      const avgMs = this._windowSumMs / this._windowFrames;
      const avgWorkMs = this._windowWorkCount > 0 ? this._windowWorkSumMs / this._windowWorkCount : Number.NaN;
      this._windowFrames = 0;
      this._windowSumMs = 0;
      this._windowWorkSumMs = 0;
      this._windowWorkCount = 0;
      if (avgMs > 18.0) {
        this._slowWindowStreak += 1;
        this._fastWorkWindowStreak = 0;
      } else {
        this._slowWindowStreak = 0;
        if (avgMs <= 16.95 && avgWorkMs < 11.5) {
          this._fastWorkWindowStreak += 1;
        } else {
          this._fastWorkWindowStreak = 0;
        }
      }
      if (nowMs - this._lastAdjustMs >= this.minAdjustIntervalMs) {
        if (this._slowWindowStreak >= 2 && this._scale > this.minScale + 1e-4) {
          const next = Math.max(this.minScale, Math.round((this._scale - this.step) * 100) / 100);
          if (Math.abs(next - this._scale) >= 1e-4) {
            this._scale = next;
            changed = true;
            this._lastAdjustMs = nowMs;
            this._graceLeft = this.postResizeGraceFrames;
            this._slowWindowStreak = 0;
            this._fastWorkWindowStreak = 0;
            this._emaMs = 16.67;
          }
        } else if (
          this._scale < this.maxScale - 1e-4 &&
          ((avgMs < 13.5 && this._emaMs < 14.5) || (avgMs <= 16.95 && this._fastWorkWindowStreak >= 3))
        ) {
          const next = Math.min(this.maxScale, Math.round((this._scale + this.step) * 100) / 100);
          if (Math.abs(next - this._scale) >= 1e-4) {
            this._scale = next;
            changed = true;
            this._lastAdjustMs = nowMs;
            this._graceLeft = this.postResizeGraceFrames;
            this._slowWindowStreak = 0;
            this._fastWorkWindowStreak = 0;
            this._emaMs = 16.67;
          }
        }
      }
    }

    let stepDownQuality = false;
    if (!qualityLocked && this._scale <= 0.78) {
      this._slowPinnedFrames += 1;
      this._slowPinnedSumMs += rawDtMs;
      if (this._slowPinnedFrames >= 90) {
        const avgPinnedMs = this._slowPinnedSumMs / this._slowPinnedFrames;
        this._slowPinnedFrames = 0;
        this._slowPinnedSumMs = 0;
        if (avgPinnedMs > 21.5) {
          stepDownQuality = true;
        }
      }
    } else {
      this._slowPinnedFrames = 0;
      this._slowPinnedSumMs = 0;
    }

    return this._ret(changed, stepDownQuality);
  }
}
