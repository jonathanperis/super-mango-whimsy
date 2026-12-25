/**
 * Backend-agnostic Compute Particle Simulator wrapper (up to 50,000 particles).
 *
 * Dynamically lazy-loads `../render/tsl/particlesCompute` ONLY when WebGPU is active,
 * falling back cleanly to a deterministic CPU/WebGL2 heightfield-colliding simulator.
 * Zero static imports of `three/webgpu` or `three/tsl`.
 */
export const MAX_COMPUTE_PARTICLES = 50_000;

export type ComputeParticleMode = 'webgpu-compute' | 'cpu-fallback';

export interface ComputeParticleSimulatorOptions {
  count?: number;
  floorY?: number;
  gravity?: number;
  bounce?: number;
  wrapHalfX?: number;
  preferWebGpu?: boolean;
}

export class ComputeParticleSimulator {
  readonly count: number;
  mode: ComputeParticleMode = 'cpu-fallback';
  private _gravity: number;
  private _bounce: number;
  private _floorY: number;
  private _wrapHalfX: number;
  private _timeSec = 0;

  // Compact CPU fallback arrays (capped smoothly when caller asks for huge WebGPU counts on CPU)
  private _cpuCount: number;
  private _pos: Float32Array;
  private _vel: Float32Array;
  private _life: Float32Array;
  private _heightfield: Float32Array | null = null;
  private _hfMinX = 0;
  private _hfMaxX = 40;
  private _gpuHandle: {
    updateParams: (dt: number, timeSec: number, windX: number, focusX: number) => void;
    dispose: () => void;
    computeNode: unknown;
  } | null = null;

  constructor(opts: ComputeParticleSimulatorOptions = {}) {
    this.count = Math.max(64, Math.min(MAX_COMPUTE_PARTICLES, Math.floor(opts.count ?? 4096)));
    this._gravity = opts.gravity ?? -1.8;
    this._bounce = Math.max(0, Math.min(0.95, opts.bounce ?? 0.42));
    this._floorY = opts.floorY ?? 0.96;
    this._wrapHalfX = Math.max(4, opts.wrapHalfX ?? 16.0);
    // Keep CPU fallback super lean even when configured for 50k WebGPU particles
    this._cpuCount = Math.min(this.count, 2048);
    this._pos = new Float32Array(this._cpuCount * 3);
    this._vel = new Float32Array(this._cpuCount * 3);
    this._life = new Float32Array(this._cpuCount);
    this._seedCpu();
  }

  private _seedCpu(): void {
    const span = this._wrapHalfX * 2;
    for (let i = 0; i < this._cpuCount; i++) {
      const h1 = Math.sin(i * 12.9898 + 1.1) * 43758.5453;
      const r1 = h1 - Math.floor(h1);
      const h2 = Math.sin(i * 78.233 + 2.3) * 43758.5453;
      const r2 = h2 - Math.floor(h2);
      const h3 = Math.sin(i * 39.425 + 3.7) * 43758.5453;
      const r3 = h3 - Math.floor(h3);
      this._pos[i * 3] = (r1 - 0.5) * span;
      this._pos[i * 3 + 1] = this._floorY + 0.5 + r2 * 6.5;
      this._pos[i * 3 + 2] = (r3 - 0.5) * 5.0;
      this._vel[i * 3] = (r2 - 0.5) * 0.4;
      this._vel[i * 3 + 1] = -0.35 - r3 * 0.4;
      this._vel[i * 3 + 2] = 0;
      this._life[i] = 1.5 + r1 * 6.5;
    }
  }

  async enableWebGpuCompute(): Promise<boolean> {
    if (this._gpuHandle) return true;
    try {
      const mod = await import('../render/tsl/particlesCompute');
      this._gpuHandle = mod.createComputeParticleSystem({
        count: this.count,
        gravity: this._gravity,
        bounce: this._bounce,
        floorY: this._floorY,
        wrapHalfX: this._wrapHalfX,
      });
      this.mode = 'webgpu-compute';
      return true;
    } catch {
      this.mode = 'cpu-fallback';
      return false;
    }
  }

  setHeightfield(samples: Float32Array, minX: number, maxX: number): void {
    if (!samples || samples.length === 0 || !(maxX > minX)) {
      this._heightfield = null;
      return;
    }
    this._heightfield = samples;
    this._hfMinX = minX;
    this._hfMaxX = maxX;
  }

  sampleGroundY(worldX: number): number {
    const hf = this._heightfield;
    if (!hf || hf.length === 0) return this._floorY;
    const t = Math.max(0, Math.min(1, (worldX - this._hfMinX) / (this._hfMaxX - this._hfMinX)));
    const idx = Math.min(hf.length - 1, Math.floor(t * (hf.length - 1)));
    return hf[idx];
  }

  step(dt: number, windX = 0.25, focusX = 0.0): number {
    const safeDt = Math.max(0.001, Math.min(0.05, Number.isFinite(dt) ? dt : 1 / 60));
    this._timeSec += safeDt;
    if (this._gpuHandle && this.mode === 'webgpu-compute') {
      this._gpuHandle.updateParams(safeDt, this._timeSec, windX, focusX);
      return this.count;
    }

    const span = this._wrapHalfX * 2;
    let bounces = 0;
    for (let i = 0; i < this._cpuCount; i++) {
      const i3 = i * 3;
      let px = this._pos[i3];
      let py = this._pos[i3 + 1];
      let vx = this._vel[i3];
      let vy = this._vel[i3 + 1];
      const curlX = Math.sin(py * 1.3 + this._timeSec * 1.4 + i * 0.17) * 0.45;
      vx = (vx + (windX + curlX) * safeDt) * 0.99;
      vy += this._gravity * safeDt;
      px += vx * safeDt;
      py += vy * safeDt;

      const groundY = this.sampleGroundY(px);
      if (py < groundY) {
        py = groundY + 0.01;
        vy = Math.abs(vy) * this._bounce;
        bounces++;
      }

      const rel = px - focusX + this._wrapHalfX;
      px = rel - span * Math.floor(rel / span) - this._wrapHalfX + focusX;

      let life = this._life[i] - safeDt;
      if (life <= 0) {
        life = 4.0 + (i % 7) * 0.6;
        py = this._floorY + 6.0 + (i % 5) * 0.4;
        vy = -0.35;
      }
      this._pos[i3] = px;
      this._pos[i3 + 1] = py;
      this._vel[i3] = vx;
      this._vel[i3 + 1] = vy;
      this._life[i] = life;
    }
    return bounces;
  }

  getSamplePositions(maxOut = 64): Float32Array {
    const n = Math.min(this._cpuCount, Math.max(1, maxOut));
    return this._pos.subarray(0, n * 3);
  }

  getComputeNode(): unknown {
    return this._gpuHandle?.computeNode ?? null;
  }

  dispose(): void {
    this._gpuHandle?.dispose();
    this._gpuHandle = null;
    this._heightfield = null;
  }
}
