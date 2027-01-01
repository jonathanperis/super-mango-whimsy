/**
 * Shared GPU frame telemetry types and toggleable F3 performance overlay
 * for the Blood + Fletch web runtime.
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

function nowMs(): number {
  return typeof performance !== 'undefined' ? performance.now() : Date.now();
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
