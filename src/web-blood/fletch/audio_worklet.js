// Stereo ring-buffer AudioWorkletProcessor for streaming Blood Wasm32 mixer output.
const RING_FRAMES = 16384;
const RING_MASK = RING_FRAMES - 1;
const LOW_WATER_FRAMES = 1024;

class FletchAudioProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.left = new Float32Array(RING_FRAMES);
    this.right = new Float32Array(RING_FRAMES);
    this.readPos = 0;
    this.writePos = 0;
    this.queued = 0;
    this.droppedFrames = 0;
    this.needPending = false;
    this.stopped = false;
    this.port.onmessage = (ev) => {
      const msg = ev.data;
      if (!msg || typeof msg !== "object") return;
      if (msg.type === "stop") {
        this.readPos = 0;
        this.writePos = 0;
        this.queued = 0;
        this.needPending = false;
        this.stopped = true;
        this.left = null;
        this.right = null;
        this.port.onmessage = null;
        try { this.port.close(); } catch {}
        return;
      }
      if (msg.type === "clear") {
        this.readPos = 0;
        this.writePos = 0;
        this.queued = 0;
        this.droppedFrames = 0;
        this.needPending = false;
        return;
      }
      if (msg.type === "nack") {
        this.needPending = false;
        return;
      }
      if (msg.type === "push" && !this.stopped && this.left && this.right) {
        const l = msg.left;
        const r = msg.right;
        if (!(l instanceof Float32Array) || !(r instanceof Float32Array)) {
          this.needPending = false;
          return;
        }
        const req = Math.min(l.length | 0, r.length | 0);
        if (req <= 0) { this.needPending = false; return; }
        const space = RING_FRAMES - this.queued;
        const count = Math.min(req, space);
        if (count < req) {
          this.droppedFrames += req - count;
        }
        if (count > 0) {
          const first = Math.min(count, RING_FRAMES - this.writePos);
          this.left.set(l.subarray(0, first), this.writePos);
          this.right.set(r.subarray(0, first), this.writePos);
          const second = count - first;
          if (second > 0) {
            this.left.set(l.subarray(first, count), 0);
            this.right.set(r.subarray(first, count), 0);
          }
          this.writePos = (this.writePos + count) & RING_MASK;
          this.queued += count;
        }
        this.needPending = false;
        if (msg.ack) {
          this.port.postMessage({ type: "ack", queued: this.queued, dropped: this.droppedFrames });
        }
      }
    };
  }

  process(_inputs, outputs) {
    if (this.stopped || !this.left || !this.right) return false;
    const out = outputs[0];
    if (!out || out.length === 0) return true;
    const outL = out[0];
    const outR = out.length > 1 ? out[1] : null;
    const n = outL.length;
    const take = Math.min(n, this.queued);
    if (take > 0) {
      const first = Math.min(take, RING_FRAMES - this.readPos);
      outL.set(this.left.subarray(this.readPos, this.readPos + first), 0);
      if (outR) outR.set(this.right.subarray(this.readPos, this.readPos + first), 0);
      else for (let i = 0; i < first; i++) outL[i] = 0.5 * (outL[i] + this.right[this.readPos + i]);
      const second = take - first;
      if (second > 0) {
        outL.set(this.left.subarray(0, second), first);
        if (outR) outR.set(this.right.subarray(0, second), first);
        else for (let i = 0; i < second; i++) outL[first + i] = 0.5 * (outL[first + i] + this.right[i]);
      }
      this.readPos = (this.readPos + take) & RING_MASK;
      this.queued -= take;
    }
    if (take < n) {
      outL.fill(0, take);
      if (outR) outR.fill(0, take);
    }
    if (this.queued < LOW_WATER_FRAMES && !this.needPending) {
      this.needPending = true;
      this.port.postMessage({ type: "need", queued: this.queued });
    }
    return true;
  }
}

registerProcessor("fletch-audio-processor", FletchAudioProcessor);
