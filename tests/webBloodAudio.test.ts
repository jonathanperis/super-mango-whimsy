import { describe, expect, test } from 'bun:test';
import {
  BloodWebAudio,
  COIN_COMBO_SEMITONES,
  SFX_BACKFLIP,
  SFX_BOUNCE,
  SFX_BOUNCE_HIGH,
  SFX_BOUNCE_SMALL,
  SFX_BRIDGE_CRUMBLE,
  SFX_CHECKPOINT,
  SFX_CLIMB,
  SFX_COIN,
  SFX_EXTRA_LIFE,
  SFX_FAST_FALL,
  SFX_GAME_OVER,
  SFX_GOAL_WIN,
  SFX_GROUND_POUND,
  SFX_HURT,
  SFX_JUMP,
  SFX_KEY_SWITCH,
  MICRO_CRUMBLE_SHAKE,
  MICRO_DROWN_HURT,
  MICRO_FISH_DIVE,
  MICRO_GOAL_LOCKED,
  MICRO_KEY_PICKUP,
  MICRO_LAVA_SEAR,
  MICRO_LEDGE_VAULT,
  MICRO_P_SWITCH_PRESS,
  MICRO_P_SWITCH_WARN,
  MICRO_SECRET_STASH,
  MICRO_TWIRL,
  MICRO_VINE_MANTLE,
  SURFACE_AUDIO_PROFILES,
  SFX_LAND_GRASS,
  SFX_LAND_WOOD,
  SFX_ROLL_JUMP,
  SFX_SIDE_FLIP,
  SFX_SKID,
  SFX_STAR,
  SFX_STEP_GRASS,
  SFX_STEP_WOOD,
  SFX_STOMP,
  SFX_SUPER_BOOST,
  SFX_UI_CLICK,
  SFX_WALL_JUMP,
  SFX_WATER_SKIM,
  SFX_WATER_SPLASH,
  SFX_WONDER_BLOOM,
  SFX_WONDER_COIN,
  computeCoinComboSemitones,
  computeStereoPan,
  evalWorld1StemGains,
  isNonActivatingKeyEvent,
} from '../src/web-blood/audio';

interface ParamMock {
  value: number;
  targets: Array<[number, number, number]>;
  setTargetAtTime: (target: number, startTime: number, timeConst: number) => void;
  setValueAtTime: (value: number, time: number) => void;
  cancelScheduledValues: (time: number) => void;
  linearRampToValueAtTime: (value: number, time: number) => void;
  exponentialRampToValueAtTime: (value: number, time: number) => void;
}

function makeParam(initial: number): ParamMock {
  const p: ParamMock = {
    value: initial,
    targets: [],
    setTargetAtTime(target, startTime, timeConst) {
      p.value = target;
      p.targets.push([target, startTime, timeConst]);
    },
    setValueAtTime(value) {
      p.value = value;
    },
    cancelScheduledValues() {},
    linearRampToValueAtTime(value) {
      p.value = value;
    },
    exponentialRampToValueAtTime(value) {
      p.value = value;
    },
  };
  return p;
}

function createMockAudioEnv() {
  const gains: Array<{ gain: ParamMock }> = [];
  const filters: Array<{ type: string; frequency: ParamMock; Q: ParamMock; gain: ParamMock }> = [];
  let suspendCalls = 0;
  let resumeCalls = 0;
  let fetchCalls = 0;
  let oscCalls = 0;
  const createdSources: Array<{ loopStart?: number; loopEnd?: number; loop: boolean }> = [];

  class MockAudioContext {
    state: AudioContextState = 'running';
    currentTime = 1.0;
    sampleRate = 48000;
    destination = { connect() {} };
    createGain() {
      const g = { gain: makeParam(1), connect() {}, disconnect() {} };
      gains.push(g);
      return g;
    }
    createBiquadFilter() {
      const f = { type: 'lowpass', frequency: makeParam(18000), Q: makeParam(0.7), gain: makeParam(0), connect() {}, disconnect() {} };
      filters.push(f);
      return f;
    }
    createDynamicsCompressor() {
      return {
        threshold: makeParam(-3),
        knee: makeParam(12),
        ratio: makeParam(10),
        attack: makeParam(0.004),
        release: makeParam(0.14),
        connect() {},
        disconnect() {},
      };
    }
    createBuffer(_ch: number, len: number, _sr: number) {
      const arr = new Float32Array(len);
      return { getChannelData: () => arr };
    }
    createBufferSource() {
      const s = {
        buffer: null,
        loop: false,
        loopStart: 0,
        loopEnd: 0,
        playbackRate: makeParam(1),
        connect() {},
        disconnect() {},
        start() {},
        stop() {},
      };
      createdSources.push(s);
      return s;
    }
    createStereoPanner() {
      return { pan: makeParam(0), connect() {}, disconnect() {} };
    }
    createOscillator() {
      oscCalls += 1;
      return {
        type: 'sine',
        frequency: makeParam(440),
        connect() {},
        disconnect() {},
        start() {},
        stop() {},
      };
    }
    async decodeAudioData() {
      return { duration: 4.0 };
    }
    async suspend() {
      suspendCalls += 1;
      this.state = 'suspended';
    }
    async resume() {
      resumeCalls += 1;
      this.state = 'running';
    }
    async close() {
      this.state = 'closed';
    }
  }

  return {
    MockAudioContext,
    gains,
    filters,
    createdSources,
    getOscCalls: () => oscCalls,
    getSuspendCalls: () => suspendCalls,
    getResumeCalls: () => resumeCalls,
    getFetchCalls: () => fetchCalls,
    mockFetch: async () => {
      fetchCalls += 1;
      return new Response(new Uint8Array([0]), { status: 404 });
    },
  };
}

describe('BloodWebAudio PR #30 parity', () => {
  test('all 32 SFX bit constants are unique powers of two covering bits 0..31', () => {
    const bits = [
      SFX_JUMP, SFX_COIN, SFX_STOMP, SFX_BOUNCE, SFX_HURT, SFX_CHECKPOINT, SFX_STAR, SFX_GOAL_WIN,
      SFX_GROUND_POUND, SFX_GAME_OVER, SFX_UI_CLICK, SFX_BOUNCE_SMALL, SFX_BOUNCE_HIGH, SFX_SUPER_BOOST,
      SFX_LAND_GRASS, SFX_LAND_WOOD, SFX_STEP_GRASS, SFX_STEP_WOOD, SFX_SKID, SFX_CLIMB,
      SFX_ROLL_JUMP, SFX_BACKFLIP, SFX_SIDE_FLIP, SFX_FAST_FALL, SFX_WALL_JUMP, SFX_WATER_SPLASH,
      SFX_WATER_SKIM, SFX_WONDER_COIN, SFX_WONDER_BLOOM, SFX_BRIDGE_CRUMBLE, SFX_EXTRA_LIFE, SFX_KEY_SWITCH,
    ];
    expect(bits.length).toBe(32);
    const seen = new Set<number>();
    for (let i = 0; i < 32; i += 1) {
      expect(bits[i]).toBe(2 ** i);
      expect(seen.has(bits[i])).toBe(false);
      seen.add(bits[i]);
    }
    // Bit 31 is signed negative under JS bitwise `&`; verify `!== 0` matches cleanly
    expect((SFX_KEY_SWITCH & SFX_KEY_SWITCH) !== 0).toBe(true);
    expect((SFX_KEY_SWITCH & SFX_KEY_SWITCH) > 0).toBe(false);
  });

  test('pure helpers match coin escalation, stereo pan clamping, and stem curve', () => {
    expect(COIN_COMBO_SEMITONES.length).toBe(9);
    expect(COIN_COMBO_SEMITONES).toEqual([0, 2, 4, 7, 9, 12, 14, 16, 19]);
    expect(computeCoinComboSemitones(-3)).toBe(0);
    expect(computeCoinComboSemitones(0)).toBe(0);
    expect(computeCoinComboSemitones(4)).toBe(9);
    expect(computeCoinComboSemitones(99)).toBe(19);

    expect(computeStereoPan(4.35, 4.35)).toBe(0);
    expect(computeStereoPan(100, 4.35)).toBe(0.75);
    expect(computeStereoPan(-100, 4.35)).toBe(-0.75);

    const low = evalWorld1StemGains(0.2, false);
    const high = evalWorld1StemGains(1.0, true);
    expect(high[0]).toBeGreaterThan(low[0]);
    expect(high[1]).toBeGreaterThan(low[1]);
    expect(high[2]).toBeGreaterThan(low[2]);
    // Exact parity with `mango_core.eval_world1_intensity_curve`
    const zero = evalWorld1StemGains(0.0, false);
    expect(zero[0]).toBeCloseTo(0.78, 5);
    expect(zero[1]).toBeCloseTo(0.45, 5);
    expect(zero[2]).toBeCloseTo(0.06, 5);
    expect(high[0]).toBeCloseTo(0.94, 5);
    expect(high[1]).toBeCloseTo(1.0, 5);
    expect(high[2]).toBeCloseTo(1.02, 5);
    expect(SURFACE_AUDIO_PROFILES.length).toBe(10);
    expect(SURFACE_AUDIO_PROFILES[6].rateMul).toBeCloseTo(1.38, 5); // Ice
    expect(SURFACE_AUDIO_PROFILES[5].rateMul).toBeCloseTo(0.78, 5); // Cloud
  });

  test('pre-gesture isolation: zero network fetches before unlock()', async () => {
    const env = createMockAudioEnv();
    const prevFetch = globalThis.fetch;
    globalThis.fetch = env.mockFetch as unknown as typeof fetch;
    try {
      const audio = new BloodWebAudio('./');
      audio.setPaused(true);
      audio.setUnderwater(true);
      audio.setDynamicMix(1.0, true, true);
      audio.playSfxMask(SFX_COIN | SFX_KEY_SWITCH);
      await audio.setBiome(0);
      expect(env.getFetchCalls()).toBe(0);
      audio.dispose();
    } finally {
      globalThis.fetch = prevFetch;
    }
  });

  test('pause uses low-pass filter + gain duck (never suspend) and takes precedence over underwater', () => {
    const env = createMockAudioEnv();
    const prevWindow = (globalThis as { window?: unknown }).window;
    const prevFetch = globalThis.fetch;
    (globalThis as { window?: unknown }).window = { AudioContext: env.MockAudioContext };
    globalThis.fetch = env.mockFetch as unknown as typeof fetch;
    try {
      const audio = new BloodWebAudio('./');
      audio.unlock(0);
      expect(env.filters.length).toBeGreaterThanOrEqual(3);
      const flt = env.filters[2];
      expect(env.filters[0].type).toBe('lowshelf');
      expect(env.filters[1].type).toBe('highshelf');
      expect(flt.frequency.value).toBe(18000);

      audio.setUnderwater(true);
      expect(flt.frequency.value).toBe(620);
      expect(flt.Q.value).toBe(1.2);

      // Pause overrides underwater cutoff & ducks music gain without suspending AudioContext
      audio.setPaused(true);
      expect(env.getSuspendCalls()).toBe(0);
      expect(flt.frequency.value).toBe(950);
      expect(flt.Q.value).toBe(0.65);

      // Unpausing while still submerged returns to underwater cutoff
      audio.setPaused(false);
      expect(flt.frequency.value).toBe(620);

      // Exiting water restores full bright bandwidth
      audio.setUnderwater(false);
      expect(flt.frequency.value).toBe(18000);

      // Channel volume, mute toggle, and stage-clear ducking remain functional
      audio.setChannelVolume('music', 0.8);
      audio.setStageClearDucked(true);
      expect(audio.getVolumes().music).toBe(0.8);
      expect(env.gains[1].gain.value).toBeCloseTo(0.8 * 0.28, 4);

      expect(audio.toggleMute()).toBe(true);
      expect(env.gains[0].gain.value).toBe(0);
      expect(audio.toggleMute()).toBe(false);
      expect(env.gains[0].gain.value).toBe(0.78);

      audio.dispose();
    } finally {
      (globalThis as { window?: unknown }).window = prevWindow;
      globalThis.fetch = prevFetch;
    }
  });

  test('distinct bridge/crumble cues and stomp combo pitch + hop voice escalation', () => {
    const env = createMockAudioEnv();
    const prevWindow = (globalThis as { window?: unknown }).window;
    const prevFetch = globalThis.fetch;
    (globalThis as { window?: unknown }).window = { AudioContext: env.MockAudioContext };
    globalThis.fetch = env.mockFetch as unknown as typeof fetch;
    try {
      const audio = new BloodWebAudio('./');
      audio.unlock(0);
      const played: Array<{ key: string; rate?: number }> = [];
      (audio as unknown as { playBuffer: (k: string, opts?: { rate?: number }) => void }).playBuffer = (k, opts) => {
        played.push({ key: k, rate: opts?.rate });
      };

      // Distinct bridge creak, floating platform crumble, and bridge collapse cues
      audio.playSfxMask(0, { bridgeCreak: true });
      audio.playSfxMask(0, { floatCrumble: true });
      audio.playSfxMask(SFX_BRIDGE_CRUMBLE);
      expect(played.map((p) => p.key)).toEqual(['bridge_creak', 'float_crumble', 'bridge_crumble']);

      // Chained stomp combo (step 2 = +2 semitones + hop voice layer)
      played.length = 0;
      audio.playSfxMask(SFX_STOMP, { stompCombo: 3 });
      expect(played.map((p) => p.key)).toEqual(['stomp_bounce', 'mango_voice_hop']);
      const baseRate = Math.pow(2, 2 / 12);
      expect(played[0].rate).toBeGreaterThan(baseRate * 0.97);
      expect(played[0].rate).toBeLessThan(baseRate * 1.03);

      audio.dispose();
    } finally {
      (globalThis as { window?: unknown }).window = prevWindow;
      globalThis.fetch = prevFetch;
    }
  });

  test('prewarm constructs AudioContext once with zero fetches and unlock reuses + resumes it', async () => {
    const env = createMockAudioEnv();
    let ctorCount = 0;
    class CountingAudioContext extends env.MockAudioContext {
      constructor() {
        super();
        this.state = 'suspended';
        ctorCount += 1;
      }
    }
    const prevWindow = (globalThis as { window?: unknown }).window;
    const prevFetch = globalThis.fetch;
    (globalThis as { window?: unknown }).window = { AudioContext: CountingAudioContext };
    globalThis.fetch = env.mockFetch as unknown as typeof fetch;
    try {
      const audio = new BloodWebAudio('./');
      audio.prewarm();
      expect(ctorCount).toBe(1);
      expect(env.getFetchCalls()).toBe(0);
      expect(env.getResumeCalls()).toBe(0);

      await audio.setBiome(0);
      expect(env.getFetchCalls()).toBe(0);

      audio.unlock(0);
      expect(ctorCount).toBe(1);
      expect(env.getResumeCalls()).toBe(1);

      audio.dispose();
    } finally {
      (globalThis as { window?: unknown }).window = prevWindow;
      globalThis.fetch = prevFetch;
    }
  });

  test('defaults match Three.js (0.78/0.36/0.90/0.24), autoMusic=false skips BGM, synth fallback fires, loop trims 0.026s, visibilitychange suspends/resumes', async () => {
    const env = createMockAudioEnv();
    const listeners = new Map<string, Set<() => void>>();
    const docMock = {
      hidden: false,
      addEventListener(name: string, fn: () => void) {
        if (!listeners.has(name)) listeners.set(name, new Set());
        listeners.get(name)!.add(fn);
      },
      removeEventListener(name: string, fn: () => void) {
        listeners.get(name)?.delete(fn);
      },
    };
    const prevWindow = (globalThis as { window?: unknown }).window;
    const prevDoc = (globalThis as { document?: unknown }).document;
    const prevFetch = globalThis.fetch;
    (globalThis as { window?: unknown }).window = { AudioContext: env.MockAudioContext };
    (globalThis as { document?: unknown }).document = docMock;
    globalThis.fetch = (async () => new Response(new Uint8Array([1, 2, 3]), { status: 200 })) as unknown as typeof fetch;
    try {
      const audio = new BloodWebAudio('./');
      expect(audio.getVolumes()).toEqual({ master: 0.78, music: 0.36, sfx: 0.9, ambience: 0.24 });

      // Studio edit unlock(0, false) must NOT fetch/start BGM stems
      audio.unlock(0, false);
      // Synth fallback plays oscillator tones when SFX MP3s are not yet decoded
      audio.playSfxMask(SFX_COIN);
      expect(env.getOscCalls()).toBeGreaterThan(0);

      await new Promise((r) => setTimeout(r, 20));
      expect(env.createdSources.length).toBe(0);

      // BGM decode trims 0.026s at both ends for seamless MP3 loops
      await audio.setBiome(1);
      expect(env.createdSources.length).toBeGreaterThanOrEqual(2);
      expect(env.createdSources[0].loopStart).toBeCloseTo(0.026, 4);
      expect(env.createdSources[0].loopEnd).toBeCloseTo(3.974, 4);

      // visibilitychange suspends while hidden and resumes when visible again
      docMock.hidden = true;
      for (const fn of listeners.get('visibilitychange') ?? []) fn();
      expect(env.getSuspendCalls()).toBe(1);
      docMock.hidden = false;
      for (const fn of listeners.get('visibilitychange') ?? []) fn();
      expect(env.getResumeCalls()).toBe(1);

      audio.dispose();
      expect(listeners.get('visibilitychange')?.size ?? 0).toBe(0);
    } finally {
      (globalThis as { window?: unknown }).window = prevWindow;
      (globalThis as { document?: unknown }).document = prevDoc;
      globalThis.fetch = prevFetch;
    }
  });

  test('Wave 9: 10-surface scaling, distinct Key vs P-Switch, micro-cues, eventPan, compressor & proximity loops', () => {
    const env = createMockAudioEnv();
    const comps: Array<{ threshold: ParamMock; knee: ParamMock; ratio: ParamMock; attack: ParamMock; release: ParamMock }> = [];
    class CompMockCtx extends env.MockAudioContext {
      override createDynamicsCompressor() {
        const c = {
          threshold: makeParam(0),
          knee: makeParam(0),
          ratio: makeParam(1),
          attack: makeParam(0.003),
          release: makeParam(0.25),
          connect() {},
          disconnect() {},
        };
        comps.push(c);
        return c;
      }
    }
    const prevWindow = (globalThis as { window?: unknown }).window;
    const prevFetch = globalThis.fetch;
    (globalThis as { window?: unknown }).window = { AudioContext: CompMockCtx };
    globalThis.fetch = env.mockFetch as unknown as typeof fetch;
    try {
      const audio = new BloodWebAudio('./');
      audio.unlock(0, false);
      // Limiter (-4/8/10/0.002/0.12) + Compressor (-14/18/3.5/0.005/0.18)
      expect(comps.length).toBe(2);
      expect(comps[0].threshold.value).toBe(-4);
      expect(comps[0].knee.value).toBe(8);
      expect(comps[0].ratio.value).toBe(10);
      expect(comps[1].threshold.value).toBe(-14);
      expect(comps[1].knee.value).toBe(18);
      expect(comps[1].ratio.value).toBe(3.5);

      const played: Array<{ key: string; rate?: number; gain?: number; pan?: number }> = [];
      (audio as unknown as { playBuffer: (k: string, opts?: { rate?: number; gain?: number; pan?: number }) => boolean }).playBuffer = (k, opts) => {
        played.push({ key: k, rate: opts?.rate, gain: opts?.gain, pan: opts?.pan });
        return true;
      };

      // Surface index 6 = Ice (rate 1.38, gain 0.94, wood stem)
      audio.playSfxMask(SFX_STEP_GRASS, { surfaceIdx: 6, pan: -0.2 });
      expect(played[0].key).toBe('mango_step_wood');
      expect(played[0].gain).toBeCloseTo(0.36 * 0.94, 4);
      expect(played[0].rate!).toBeGreaterThan(1.38 * 0.92);
      expect(played[0].rate!).toBeLessThan(1.38 * 1.08);

      // Key vs P-Switch distinct cues + eventPan applied to enemy/hazard SFX
      played.length = 0;
      audio.playSfxMask(SFX_KEY_SWITCH, {
        microCueMask:
          MICRO_KEY_PICKUP |
          MICRO_P_SWITCH_PRESS |
          MICRO_LEDGE_VAULT |
          MICRO_VINE_MANTLE |
          MICRO_LAVA_SEAR |
          MICRO_FISH_DIVE |
          MICRO_P_SWITCH_WARN |
          MICRO_GOAL_LOCKED |
          MICRO_DROWN_HURT,
        pan: 0.0,
        eventPan: 0.65,
      });
      expect(played.find((p) => p.key === 'star_pickup')?.rate).toBeCloseTo(1.18, 4);
      expect(played.find((p) => p.key === 'checkpoint_flag')?.rate).toBeCloseTo(1.10, 4);
      expect(played.find((p) => p.key === 'water_splash' && p.rate! > 0.8 && p.rate! < 0.9)?.pan).toBeCloseTo(0.65, 4);
      expect(played.find((p) => p.key === 'mango_jump')?.rate).toBeCloseTo(1.22, 4);
      expect(played.find((p) => p.key === 'flame_erupt')?.rate).toBeCloseTo(0.85, 4);
      expect(played.find((p) => p.key === 'ui_click' && p.rate === 1.38)).toBeTruthy();
      expect(played.find((p) => p.key === 'ui_click' && p.rate === 0.72)).toBeTruthy();
      expect(played.find((p) => p.key === 'water_splash' && p.rate === 0.78)).toBeTruthy();

      // Wave 13a: vine_mantle, crumble_shake, twirl, secret_stash, ground_pound sub, win shimmer, C/D/E wonder coin chords
      const oscBeforeWave13 = env.getOscCalls();
      audio.playSfxMask(SFX_GROUND_POUND | SFX_GOAL_WIN | SFX_WONDER_COIN, {
        microCueMask: MICRO_CRUMBLE_SHAKE | MICRO_TWIRL | MICRO_SECRET_STASH,
        wonderCoins: 1,
        totalWonderCoins: 3,
      });
      expect(env.getOscCalls()).toBeGreaterThan(oscBeforeWave13 + 12);

      // Continuous waterfall loop uses 1.2s pink noise routed to ambienceGain (bandpass + lowpass)
      const srcBefore = env.createdSources.length;
      const fltBefore = env.filters.length;
      audio.setWaterfallProximity(0.8, 0.9);
      expect(env.createdSources.length).toBe(srcBefore + 1);
      expect(env.createdSources[env.createdSources.length - 1].loop).toBe(true);
      expect(env.filters.length).toBe(fltBefore + 2);
      expect(env.filters[fltBefore].type).toBe('bandpass');
      expect(env.filters[fltBefore + 1].type).toBe('lowpass');
      audio.resetPlaybackState();
      audio.setWaterfallProximity(0.6, -0.3);
      expect(env.createdSources.length).toBe(srcBefore + 2);

      // Wave 13a: Wonder transition DSP updates shimmer to 3.2 dB
      audio.setWonderActive(true);
      expect(env.filters[1].gain.value).toBeCloseTo(3.2, 4);
      audio.resetPlaybackState();
      expect(env.filters[1].gain.value).toBeCloseTo(0.0, 4);

      // Wave 12: extended Studio cues (`paint`, `prefab`, `assist`) trigger cleanly without error
      const oscBefore = env.getOscCalls();
      audio.playStudioCue('paint');
      audio.playStudioCue('prefab');
      audio.playStudioCue('assist');
      expect(env.getOscCalls()).toBe(oscBefore + 1 + 3 + 2);
      audio.dispose();
    } finally {
      (globalThis as { window?: unknown }).window = prevWindow;
      globalThis.fetch = prevFetch;
    }
  });

  test('Wave 31 F7: non-activating keys, suspended resume recovery, statechange auto-start, unmute resume, and diagnostics', async () => {
    expect(isNonActivatingKeyEvent({ key: 'Escape', code: 'Escape' })).toBe(true);
    expect(isNonActivatingKeyEvent({ key: 'Tab', code: 'Tab' })).toBe(true);
    expect(isNonActivatingKeyEvent({ key: 'Shift', code: 'ShiftLeft' })).toBe(true);
    expect(isNonActivatingKeyEvent({ key: 'F12', code: 'F12' })).toBe(true);
    expect(isNonActivatingKeyEvent({ key: ' ', code: 'Space' })).toBe(false);
    expect(isNonActivatingKeyEvent({ key: 'ArrowRight', code: 'ArrowRight' })).toBe(false);
    expect(isNonActivatingKeyEvent({ key: 'd', code: 'KeyD' })).toBe(false);
    expect(isNonActivatingKeyEvent({ key: 'Enter', code: 'Enter' })).toBe(false);

    const env = createMockAudioEnv();
    const stateListeners = new Set<() => void>();
    let allowResume = false;
    class DeferredResumeAudioContext extends env.MockAudioContext {
      constructor() {
        super();
        this.state = 'suspended';
      }
      addEventListener(name: string, fn: () => void) {
        if (name === 'statechange') stateListeners.add(fn);
      }
      removeEventListener(name: string, fn: () => void) {
        if (name === 'statechange') stateListeners.delete(fn);
      }
      override async resume() {
        if (allowResume) {
          this.state = 'running';
          for (const fn of stateListeners) fn();
        }
      }
    }

    const prevWindow = (globalThis as { window?: unknown }).window;
    const prevFetch = globalThis.fetch;
    (globalThis as { window?: unknown }).window = { AudioContext: DeferredResumeAudioContext };
    globalThis.fetch = (async () => new Response(new Uint8Array([1, 2, 3]), { status: 200 })) as unknown as typeof fetch;
    try {
      const audio = new BloodWebAudio('./');
      expect(audio.getDiagnostics()).toEqual({
        unlocked: false,
        state: 'uninitialized',
        muted: false,
        activeBiome: -1,
        activeStemCount: 0,
        hasAmbience: false,
        sfxLoadedCount: 0,
        volumes: { master: 0.78, music: 0.36, sfx: 0.9, ambience: 0.24 },
      });

      // First gesture while resume stays suspended must NOT poison audio permanently or fire fetches yet
      audio.unlock(0, true);
      await new Promise((r) => setTimeout(r, 10));
      expect(audio.getDiagnostics().unlocked).toBe(true);
      expect(audio.getDiagnostics().state).toBe('suspended');
      expect(audio.getDiagnostics().activeStemCount).toBe(0);

      // Next gesture once resume succeeds immediately starts 3 World 1 stems + ambience + SFX preload (no 450ms delay)
      allowResume = true;
      audio.unlock(0, true);
      await new Promise((r) => setTimeout(r, 80));
      const diag = audio.getDiagnostics();
      expect(diag.unlocked).toBe(true);
      expect(diag.state).toBe('running');
      expect(diag.activeBiome).toBe(0);
      expect(diag.activeStemCount).toBe(3);
      expect(diag.hasAmbience).toBe(true);
      expect(diag.sfxLoadedCount).toBeGreaterThan(0);

      // Muting then unmuting recovers cleanly and keeps diagnostics accurate
      expect(audio.toggleMute()).toBe(true);
      expect(audio.getDiagnostics().muted).toBe(true);
      expect(audio.toggleMute()).toBe(false);
      expect(audio.getDiagnostics().muted).toBe(false);

      audio.dispose();
      expect(stateListeners.size).toBe(0);
    } finally {
      (globalThis as { window?: unknown }).window = prevWindow;
      globalThis.fetch = prevFetch;
    }
  });

  test('Wave 43a F12: setBiome while suspended never poisons activeBiome and storage event syncs mute', async () => {
    const env = createMockAudioEnv();
    const stateListeners = new Set<() => void>();
    const storageListeners = new Set<(ev: StorageEvent) => void>();
    let allowResume = false;
    class DeferredResumeAudioContext extends env.MockAudioContext {
      constructor() {
        super();
        this.state = 'suspended';
      }
      addEventListener(name: string, fn: () => void) {
        if (name === 'statechange') stateListeners.add(fn);
      }
      removeEventListener(name: string, fn: () => void) {
        if (name === 'statechange') stateListeners.delete(fn);
      }
      override async resume() {
        if (allowResume) {
          this.state = 'running';
          for (const fn of stateListeners) fn();
        }
      }
    }

    const storageMap = new Map<string, string>();
    const prevWindow = (globalThis as { window?: unknown }).window;
    const prevFetch = globalThis.fetch;
    const prevLS = (globalThis as { localStorage?: unknown }).localStorage;
    (globalThis as { localStorage?: unknown }).localStorage = {
      getItem: (k: string) => storageMap.get(k) ?? null,
      setItem: (k: string, v: string) => { storageMap.set(k, v); },
      removeItem: (k: string) => { storageMap.delete(k); },
    };
    (globalThis as { window?: unknown }).window = {
      AudioContext: DeferredResumeAudioContext,
      addEventListener: (name: string, fn: (ev: StorageEvent) => void) => {
        if (name === 'storage') storageListeners.add(fn);
      },
      removeEventListener: (name: string, fn: (ev: StorageEvent) => void) => {
        if (name === 'storage') storageListeners.delete(fn);
      },
    };
    globalThis.fetch = (async () => new Response(new Uint8Array([1, 2, 3]), { status: 200 })) as unknown as typeof fetch;
    try {
      const audio = new BloodWebAudio('./');
      const muteEvents: boolean[] = [];
      audio.setOnMuteChange((m) => muteEvents.push(m));

      // Calling setBiome while context is still suspended must defer cleanly and leave activeBiome=-1
      audio.unlock(0, true);
      await audio.setBiome(0);
      expect(audio.getDiagnostics().state).toBe('suspended');
      expect(audio.getDiagnostics().activeBiome).toBe(-1);
      expect(audio.getDiagnostics().activeStemCount).toBe(0);

      // Once resume succeeds, deferred World 1 stems + ambience + SFX start cleanly
      allowResume = true;
      audio.unlock(0, true);
      await new Promise((r) => setTimeout(r, 80));
      const diag = audio.getDiagnostics();
      expect(diag.state).toBe('running');
      expect(diag.activeBiome).toBe(0);
      expect(diag.activeStemCount).toBe(3);
      expect(diag.hasAmbience).toBe(true);
      expect(diag.sfxLoadedCount).toBeGreaterThan(0);

      // Cross-tab storage event muting then unmuting updates muted state and notifies listener
      storageMap.set('super_mango_audio_v1', JSON.stringify({ master: 0.78, music: 0.36, sfx: 0.9, ambience: 0.24, muted: true }));
      for (const fn of storageListeners) fn({ key: 'super_mango_audio_v1' } as StorageEvent);
      expect(audio.isMuted()).toBe(true);
      storageMap.set('super_mango_audio_v1', JSON.stringify({ master: 0.78, music: 0.36, sfx: 0.9, ambience: 0.24, muted: false }));
      for (const fn of storageListeners) fn({ key: 'super_mango_audio_v1' } as StorageEvent);
      expect(audio.isMuted()).toBe(false);
      expect(muteEvents).toEqual([true, false]);

      audio.dispose();
      expect(storageListeners.size).toBe(0);
    } finally {
      (globalThis as { window?: unknown }).window = prevWindow;
      (globalThis as { localStorage?: unknown }).localStorage = prevLS;
      globalThis.fetch = prevFetch;
    }
  });

  test('Wave 46: prewarm builds AudioContext once with zero fetches/resumes and duplicate unlock dedupes resume()', async () => {
    const env = createMockAudioEnv();
    const stateListeners = new Set<() => void>();
    let ctorCount = 0;
    let resumeCalls = 0;
    let resolveResume!: () => void;
    class PrewarmDedupeAudioContext extends env.MockAudioContext {
      constructor() {
        super();
        this.state = 'suspended';
        ctorCount += 1;
      }
      addEventListener(name: string, fn: () => void) {
        if (name === 'statechange') stateListeners.add(fn);
      }
      removeEventListener(name: string, fn: () => void) {
        if (name === 'statechange') stateListeners.delete(fn);
      }
      override resume(): Promise<void> {
        resumeCalls += 1;
        return new Promise<void>((resolve) => {
          resolveResume = () => {
            this.state = 'running';
            for (const fn of stateListeners) fn();
            resolve();
          };
        });
      }
    }

    const prevWindow = (globalThis as { window?: unknown }).window;
    const prevFetch = globalThis.fetch;
    (globalThis as { window?: unknown }).window = { AudioContext: PrewarmDedupeAudioContext };
    globalThis.fetch = (async () => new Response(new Uint8Array([1, 2, 3]), { status: 200 })) as unknown as typeof fetch;
    try {
      const audio = new BloodWebAudio('./');
      audio.prewarm();
      expect(ctorCount).toBe(1);
      expect(resumeCalls).toBe(0);
      expect(env.getFetchCalls()).toBe(0);
      expect(audio.getDiagnostics().unlocked).toBe(false);
      expect(audio.getDiagnostics().state).toBe('suspended');
      expect(audio.getDiagnostics().activeStemCount).toBe(0);
      expect(audio.getDiagnostics().sfxLoadedCount).toBe(0);

      // Simulate capture-phase + bubble-phase keydown firing unlock() twice synchronously
      audio.unlock(0, true);
      audio.unlock(0, true);
      expect(ctorCount).toBe(1);
      expect(resumeCalls).toBe(1);

      resolveResume();
      await new Promise((r) => setTimeout(r, 80));
      const diag = audio.getDiagnostics();
      expect(diag.unlocked).toBe(true);
      expect(diag.state).toBe('running');
      expect(diag.activeBiome).toBe(0);
      expect(diag.activeStemCount).toBe(3);
      expect(diag.hasAmbience).toBe(true);
      expect(diag.sfxLoadedCount).toBeGreaterThan(0);

      audio.dispose();
      expect(stateListeners.size).toBe(0);
    } finally {
      (globalThis as { window?: unknown }).window = prevWindow;
      globalThis.fetch = prevFetch;
    }
  });

  test('visibilitychange resumes iOS Safari interrupted AudioContext after unlock', async () => {
    const env = createMockAudioEnv();
    let visHandler: (() => void) | null = null;
    const prevWindow = (globalThis as { window?: unknown }).window;
    const prevDocument = (globalThis as { document?: unknown }).document;
    const prevFetch = globalThis.fetch;
    (globalThis as { window?: unknown }).window = { AudioContext: env.MockAudioContext };
    (globalThis as { document?: unknown }).document = {
      hidden: false,
      addEventListener: (ev: string, fn: () => void) => {
        if (ev === 'visibilitychange') visHandler = fn;
      },
      removeEventListener: (ev: string, fn: () => void) => {
        if (ev === 'visibilitychange' && visHandler === fn) visHandler = null;
      },
    };
    globalThis.fetch = env.mockFetch as unknown as typeof fetch;
    try {
      const audio = new BloodWebAudio('./');
      audio.unlock(0, false);
      await new Promise((r) => setTimeout(r, 20));
      const ctx = (audio as unknown as { ctx: { state: string } }).ctx;
      expect(ctx.state).toBe('running');
      ctx.state = 'interrupted';
      const before = env.getResumeCalls();
      expect(visHandler).toBeTruthy();
      visHandler!();
      await new Promise((r) => setTimeout(r, 20));
      expect(env.getResumeCalls()).toBe(before + 1);
      expect(ctx.state).toBe('running');
      audio.dispose();
    } finally {
      (globalThis as { window?: unknown }).window = prevWindow;
      (globalThis as { document?: unknown }).document = prevDocument;
      globalThis.fetch = prevFetch;
    }
  });
});
