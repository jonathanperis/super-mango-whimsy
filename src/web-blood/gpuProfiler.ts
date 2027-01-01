/**
 * Backend-agnostic GPU Pass Telemetry Profiler, Smooth DRS Controller,
 * and toggleable F3 performance overlay.
 *
 * - WebGL2: non-blocking ring-buffered `EXT_disjoint_timer_query_webgl2`
 *   sequential pass queries (never nested, zero `gl.getError()` stalls).
 * - WebGPU (Milestone 6 hook): `recordExternalPassMs(pass, ms)`.
 * - Unsupported GPUs / SwiftShader: safe CPU `performance.now()` fallback.
 */

export type GpuPassName =
  | 'shadow'
  | 'scene'
  | 'ao_sscs'
  | 'dof'
  | 'bloom'
  | 'grade_cas';

export type GpuTelemetrySource =
  | 'webgl2-timer-query'
  | 'webgpu-timestamp'
  | 'cpu-fallback';

export interface GpuFrameTelemetry {
  source: GpuTelemetrySource;
  supported: boolean;
  shadowMs: number;
  sceneMs: number;
  aoSscsMs: number;
  dofMs: number;
  bloomMs: number;
  gradeCasMs: number;
  totalGpuMs: number;
  frameCpuMs: number;
  fps: number;
  drsScale: number;
  casStrength: number;
  quality: string;
  msaaSamples: number;
  backendLabel?: string;
}

const PASS_NAMES: readonly GpuPassName[] = [
  'shadow',
  'scene',
  'ao_sscs',
  'dof',
  'bloom',
  'grade_cas',
];

interface DisjointTimerQueryExt {
  TIME_ELAPSED_EXT: number;
  GPU_DISJOINT_EXT: number;
}

interface PendingQueryEntry {
  pass: GpuPassName;
  query: WebGLQuery;
}

const MAX_PENDING_FRAMES = 6;
const EMA_ALPHA = 0.16;

function createZeroPassMap(): Record<GpuPassName, number> {
  return {
    shadow: 0,
    scene: 0,
    ao_sscs: 0,
    dof: 0,
    bloom: 0,
    grade_cas: 0,
  };
}

function nowMs(): number {
  return typeof performance !== 'undefined' ? performance.now() : Date.now();
}

export class GpuPassProfiler {
  private _gl: WebGL2RenderingContext | null = null;
  private _ext: DisjointTimerQueryExt | null = null;
  private _supported = false;
  private _source: GpuTelemetrySource = 'cpu-fallback';
  private _activePass: GpuPassName | null = null;
  private _activeQuery: WebGLQuery | null = null;
  private _activeCpuStartMs = 0;
  private _pendingFrames: PendingQueryEntry[][] = [];
  private _currentFrameQueries: PendingQueryEntry[] = [];
  private _smoothedMs: Record<GpuPassName, number> = createZeroPassMap();
  private _frameCpuStartMs = 0;
  private _frameCpuMs = 0;
  private _lastFrameEndMs = 0;
  private _fpsEma = 60;
  private _externalActive = false;
  private _webGpuTimestampSupported = false;
  private _backendLabel = 'WebGL2';

  constructor(gl: WebGLRenderingContext | WebGL2RenderingContext | null | undefined) {
    this._attachContext(gl ?? null);
  }

  private _attachContext(gl: WebGLRenderingContext | WebGL2RenderingContext | null): void {
    this._gl = null;
    this._ext = null;
    this._supported = false;
    this._source = 'cpu-fallback';
    if (!gl || typeof (gl as WebGL2RenderingContext).createQuery !== 'function') {
      return;
    }
    const gl2 = gl as WebGL2RenderingContext;
    try {
      const ext = gl2.getExtension('EXT_disjoint_timer_query_webgl2') as DisjointTimerQueryExt | null;
      if (ext && typeof ext.TIME_ELAPSED_EXT === 'number' && typeof ext.GPU_DISJOINT_EXT === 'number') {
        this._gl = gl2;
        this._ext = ext;
        this._supported = true;
        this._source = 'webgl2-timer-query';
      }
    } catch {
      this._gl = null;
      this._ext = null;
      this._supported = false;
      this._source = 'cpu-fallback';
    }
  }

  get supported(): boolean {
    return this._supported;
  }

  get source(): GpuTelemetrySource {
    return this._source;
  }

  private _updateEma(pass: GpuPassName, ms: number): void {
    if (!Number.isFinite(ms) || ms < 0) return;
    const prev = this._smoothedMs[pass];
    this._smoothedMs[pass] = prev <= 0.0001 ? ms : prev * (1 - EMA_ALPHA) + ms * EMA_ALPHA;
  }

  private _pollPending(): void {
    const gl = this._gl;
    const ext = this._ext;
    if (!gl || !ext || this._pendingFrames.length === 0) return;

    let disjoint = false;
    try {
      disjoint = Boolean(gl.getParameter(ext.GPU_DISJOINT_EXT));
    } catch {
      disjoint = true;
    }
    if (disjoint) {
      this._releasePendingQueries();
      return;
    }

    while (this._pendingFrames.length > 0) {
      const oldest = this._pendingFrames[0];
      if (!oldest || oldest.length === 0) {
        this._pendingFrames.shift();
        continue;
      }
      const lastEntry = oldest[oldest.length - 1];
      let available = false;
      try {
        available = Boolean(gl.getQueryParameter(lastEntry.query, gl.QUERY_RESULT_AVAILABLE));
      } catch {
        this._releasePendingQueries();
        return;
      }
      if (!available && this._pendingFrames.length <= MAX_PENDING_FRAMES) {
        break;
      }
      this._pendingFrames.shift();
      for (let i = 0; i < oldest.length; i++) {
        const entry = oldest[i];
        try {
          if (available) {
            const ns = Number(gl.getQueryParameter(entry.query, gl.QUERY_RESULT));
            if (Number.isFinite(ns) && ns >= 0) {
              this._updateEma(entry.pass, ns * 1e-6);
            }
          }
          gl.deleteQuery(entry.query);
        } catch {
          // ignore query errors on context loss/reset
        }
      }
    }
  }

  private _releasePendingQueries(): void {
    const gl = this._gl;
    if (gl) {
      if (this._activeQuery) {
        try {
          gl.deleteQuery(this._activeQuery);
        } catch {}
      }
      for (let i = 0; i < this._currentFrameQueries.length; i++) {
        try {
          gl.deleteQuery(this._currentFrameQueries[i].query);
        } catch {}
      }
      for (let i = 0; i < this._pendingFrames.length; i++) {
        const frame = this._pendingFrames[i];
        for (let j = 0; j < frame.length; j++) {
          try {
            gl.deleteQuery(frame[j].query);
          } catch {}
        }
      }
    }
    this._activePass = null;
    this._activeQuery = null;
    this._currentFrameQueries = [];
    this._pendingFrames = [];
  }

  beginFrame(): void {
    this._frameCpuStartMs = nowMs();
    if (this._supported && !this._externalActive) {
      this._pollPending();
    }
    this._currentFrameQueries = [];
  }

  beginPass(pass: GpuPassName): void {
    if (this._activePass !== null) {
      this.endPass(this._activePass);
    }
    this._activePass = pass;
    this._activeCpuStartMs = nowMs();
    this._activeQuery = null;

    if (this._supported && this._gl && this._ext && !this._externalActive) {
      try {
        const q = this._gl.createQuery();
        if (q) {
          this._gl.beginQuery(this._ext.TIME_ELAPSED_EXT, q);
          this._activeQuery = q;
        }
      } catch {
        this._activeQuery = null;
      }
    }
  }

  endPass(pass: GpuPassName): void {
    if (this._activePass !== pass) return;
    const cpuElapsed = Math.max(0, nowMs() - this._activeCpuStartMs);
    const gl = this._gl;
    const ext = this._ext;
    const q = this._activeQuery;
    this._activePass = null;
    this._activeQuery = null;

    if (q && gl && ext) {
      try {
        gl.endQuery(ext.TIME_ELAPSED_EXT);
        this._currentFrameQueries.push({ pass, query: q });
        return;
      } catch {
        try {
          gl.deleteQuery(q);
        } catch {}
      }
    }
    if (!this._externalActive) {
      this._updateEma(pass, cpuElapsed);
    }
  }

  endFrame(): void {
    if (this._activePass !== null) {
      this.endPass(this._activePass);
    }
    const t = nowMs();
    const cpuMs = Math.max(0, t - this._frameCpuStartMs);
    this._frameCpuMs = this._frameCpuMs <= 0.0001 ? cpuMs : this._frameCpuMs * (1 - EMA_ALPHA) + cpuMs * EMA_ALPHA;
    if (this._lastFrameEndMs > 0) {
      const dtMs = t - this._lastFrameEndMs;
      if (dtMs > 0.5 && dtMs < 2000) {
        const instFps = 1000 / dtMs;
        this._fpsEma = this._fpsEma * 0.88 + instFps * 0.12;
      }
    }
    this._lastFrameEndMs = t;

    if (this._currentFrameQueries.length > 0) {
      this._pendingFrames.push(this._currentFrameQueries);
      this._currentFrameQueries = [];
    }
  }

  /**
   * Backend-agnostic hook for WebGPU timestamp queries (Milestone 6).
   */
  recordExternalPassMs(pass: GpuPassName, ms: number): void {
    this._externalActive = true;
    this._source = 'webgpu-timestamp';
    this._updateEma(pass, ms);
  }

  /**
   * Attach a WebGPU `GPUDevice` and detect native `timestamp-query` support.
   */
  attachWebGpuDevice(
    device: { features?: { has?: (feat: string) => boolean } } | null | undefined,
  ): boolean {
    const supported = Boolean(device?.features?.has?.('timestamp-query'));
    this._webGpuTimestampSupported = supported;
    if (device) {
      this._backendLabel = 'WebGPU (Dawn)';
      if (supported) {
        this._source = 'webgpu-timestamp';
      }
    } else {
      this._backendLabel = 'WebGL2';
    }
    return supported;
  }

  /**
   * Convert a resolved WebGPU timestamp pair (`startNs`, `endNs`) into milliseconds
   * and feed it directly into the pass EMA + DRS controller.
   */
  recordWebGpuTimestampPair(pass: GpuPassName, startNs: bigint | number, endNs: bigint | number): number {
    const deltaNs =
      typeof startNs === 'bigint' || typeof endNs === 'bigint'
        ? Number(BigInt(endNs) - BigInt(startNs))
        : Number(endNs) - Number(startNs);
    if (!Number.isFinite(deltaNs) || deltaNs < 0) return 0;
    const ms = deltaNs * 1e-6;
    this.recordExternalPassMs(pass, ms);
    return ms;
  }

  isWebGpuTimestampSupported(): boolean {
    return this._webGpuTimestampSupported;
  }

  getBackendLabel(): string {
    return this._backendLabel;
  }

  getTelemetry(meta: {
    drsScale?: number;
    casStrength?: number;
    quality?: string;
    msaaSamples?: number;
    backendLabel?: string;
  } = {}): GpuFrameTelemetry {
    const shadowMs = this._smoothedMs.shadow;
    const sceneMs = this._smoothedMs.scene;
    const aoSscsMs = this._smoothedMs.ao_sscs;
    const dofMs = this._smoothedMs.dof;
    const bloomMs = this._smoothedMs.bloom;
    const gradeCasMs = this._smoothedMs.grade_cas;
    const totalGpuMs = shadowMs + sceneMs + aoSscsMs + dofMs + bloomMs + gradeCasMs;
    return {
      source: this._source,
      supported: this._supported || this._externalActive,
      shadowMs,
      sceneMs,
      aoSscsMs,
      dofMs,
      bloomMs,
      gradeCasMs,
      totalGpuMs,
      frameCpuMs: this._frameCpuMs,
      fps: Math.max(0, Math.min(240, this._fpsEma)),
      drsScale: Number.isFinite(meta.drsScale) ? (meta.drsScale as number) : 1.0,
      casStrength: Number.isFinite(meta.casStrength) ? (meta.casStrength as number) : 0.26,
      quality: meta.quality || 'high',
      msaaSamples: Math.max(0, Math.floor(meta.msaaSamples ?? 0)),
      backendLabel: meta.backendLabel ?? this._backendLabel,
    };
  }

  handleContextRestored(gl: WebGLRenderingContext | WebGL2RenderingContext | null | undefined): void {
    this._releasePendingQueries();
    this._smoothedMs = createZeroPassMap();
    this._externalActive = false;
    this._attachContext(gl ?? null);
  }

  dispose(): void {
    this._releasePendingQueries();
    this._gl = null;
    this._ext = null;
    this._supported = false;
    for (let i = 0; i < PASS_NAMES.length; i++) {
      this._smoothedMs[PASS_NAMES[i]] = 0;
    }
  }
}

export interface DrsOptions {
  minScale?: number;
  maxScale?: number;
  step?: number;
  targetFps?: number;
  minAdjustIntervalMs?: number;
}

export interface DrsUpdateResult {
  scale: number;
  changed: boolean;
  casBoost: number;
}

/**
 * Smooth hysteresis-guarded Dynamic Resolution Scaling (DRS) controller
 * with paired FidelityFX CAS sharpening boost as internal scale drops.
 */
export class DrsController {
  readonly minScale: number;
  readonly maxScale: number;
  readonly step: number;
  private _targetMs: number;
  private _minAdjustIntervalMs: number;
  private _scale: number;
  private _emaMs: number;
  private _lastAdjustMs = -1e9;
  private _sampleCount = 0;

  constructor(opts: DrsOptions = {}) {
    this.minScale = Math.max(0.5, Math.min(1.0, opts.minScale ?? 0.75));
    this.maxScale = Math.max(this.minScale, Math.min(1.0, opts.maxScale ?? 1.0));
    this.step = Math.max(0.01, Math.min(0.1, opts.step ?? 0.025));
    const fps = Math.max(30, Math.min(240, opts.targetFps ?? 60));
    this._targetMs = 1000 / fps;
    this._minAdjustIntervalMs = Math.max(100, opts.minAdjustIntervalMs ?? 350);
    this._scale = this.maxScale;
    this._emaMs = this._targetMs;
  }

  get scale(): number {
    return this._scale;
  }

  get targetFps(): number {
    return 1000 / this._targetMs;
  }

  setTargetFps(fps: number): void {
    const clamped = Math.max(30, Math.min(240, Number.isFinite(fps) ? fps : 60));
    this._targetMs = 1000 / clamped;
  }

  computeCasBoost(scale = this._scale): number {
    const delta = Math.max(0, 1.0 - scale);
    return Math.min(0.34, delta * 1.15);
  }

  update(frameMs: number, currentTimeMs = nowMs()): DrsUpdateResult {
    if (!Number.isFinite(frameMs) || frameMs <= 0 || frameMs > 180) {
      return { scale: this._scale, changed: false, casBoost: this.computeCasBoost() };
    }
    this._sampleCount++;
    const alpha = this._sampleCount < 10 ? 0.25 : 0.14;
    this._emaMs = this._emaMs * (1 - alpha) + frameMs * alpha;

    if (currentTimeMs - this._lastAdjustMs < this._minAdjustIntervalMs) {
      return { scale: this._scale, changed: false, casBoost: this.computeCasBoost() };
    }

    const highThreshold = this._targetMs * 1.08;
    const lowThreshold = this._targetMs * 0.84;
    let next = this._scale;
    if (this._emaMs > highThreshold && this._scale > this.minScale + 1e-4) {
      next = Math.max(this.minScale, Math.round((this._scale - this.step) * 1000) / 1000);
    } else if (this._emaMs < lowThreshold && this._scale < this.maxScale - 1e-4) {
      next = Math.min(this.maxScale, Math.round((this._scale + this.step) * 1000) / 1000);
    }

    const changed = Math.abs(next - this._scale) >= 1e-4;
    if (changed) {
      this._scale = next;
      this._lastAdjustMs = currentTimeMs;
    }
    return { scale: this._scale, changed, casBoost: this.computeCasBoost() };
  }

  reset(): void {
    this._scale = this.maxScale;
    this._emaMs = this._targetMs;
    this._sampleCount = 0;
    this._lastAdjustMs = -1e9;
  }
}

/**
 * Toggleable F3 floating telemetry readout (zero DOM mutations while hidden,
 * throttled to 4 Hz when visible, pure ASCII text).
 */
export class GpuPerfOverlay {
  private _el: HTMLDivElement | null = null;
  private _visible = false;
  private _lastPaintMs = -1e9;

  constructor(host: HTMLElement | null, opts: { topPx?: number; leftPx?: number } = {}) {
    if (!host || typeof document === 'undefined') return;
    const el = document.createElement('div');
    el.setAttribute('data-testid', 'gpu-perf-overlay');
    el.setAttribute('aria-live', 'off');
    el.style.position = 'absolute';
    el.style.top = `${opts.topPx ?? 64}px`;
    el.style.left = `${opts.leftPx ?? 12}px`;
    el.style.zIndex = '90';
    el.style.pointerEvents = 'none';
    el.style.display = 'none';
    el.style.padding = '8px 10px';
    el.style.borderRadius = '8px';
    el.style.border = '1px solid rgba(148, 163, 184, 0.35)';
    el.style.background = 'rgba(10, 15, 28, 0.84)';
    el.style.color = '#e2e8f0';
    el.style.fontFamily = 'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace';
    el.style.fontSize = '11px';
    el.style.lineHeight = '1.45';
    el.style.whiteSpace = 'pre';
    el.style.boxShadow = '0 4px 18px rgba(0, 0, 0, 0.35)';
    host.appendChild(el);
    this._el = el;
  }

  isVisible(): boolean {
    return this._visible;
  }

  setVisible(visible: boolean): boolean {
    this._visible = Boolean(visible);
    if (this._el) {
      this._el.style.display = this._visible ? 'block' : 'none';
    }
    this._lastPaintMs = -1e9;
    return this._visible;
  }

  toggle(): boolean {
    return this.setVisible(!this._visible);
  }

  update(telemetry: GpuFrameTelemetry, currentTimeMs = nowMs()): void {
    if (!this._visible || !this._el) return;
    if (currentTimeMs - this._lastPaintMs < 250) return;
    this._lastPaintMs = currentTimeMs;

    const srcTag =
      telemetry.source === 'webgl2-timer-query'
        ? 'GPU-GL2'
        : telemetry.source === 'webgpu-timestamp'
          ? 'GPU-WGPU'
          : 'CPU-EST';
    const pct = Math.round(telemetry.drsScale * 100);
    const shadowSceneLines =
      telemetry.shadowMs > 0.0001
        ? [
            `Shadow    ${telemetry.shadowMs.toFixed(2)} ms`,
            `Scene     ${telemetry.sceneMs.toFixed(2)} ms`,
          ]
        : [`Scene+CSM ${telemetry.sceneMs.toFixed(2)} ms`];
    const backendTag = telemetry.backendLabel ? `  ${telemetry.backendLabel}` : '';
    const lines = [
      `PERF [${srcTag}]  ${telemetry.fps.toFixed(1)} FPS  ${telemetry.quality.toUpperCase()}${backendTag}`,
      `MSAA ${telemetry.msaaSamples}x  DRS ${pct}%  CAS ${telemetry.casStrength.toFixed(2)}`,
      ...shadowSceneLines,
      `AO/SSCS   ${telemetry.aoSscsMs.toFixed(2)} ms`,
      `DoF       ${telemetry.dofMs.toFixed(2)} ms`,
      `Bloom     ${telemetry.bloomMs.toFixed(2)} ms`,
      `Grade/CAS ${telemetry.gradeCasMs.toFixed(2)} ms`,
      `Total     ${telemetry.totalGpuMs.toFixed(2)} ms (CPU ${telemetry.frameCpuMs.toFixed(2)})`,
    ];
    this._el.textContent = lines.join('\n');
  }

  dispose(): void {
    if (this._el?.parentNode) {
      this._el.parentNode.removeChild(this._el);
    }
    this._el = null;
  }
}
