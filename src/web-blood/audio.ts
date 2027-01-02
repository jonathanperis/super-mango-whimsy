// Pure WebAudio MP3 manager for the Blood Wasm32 web build (zero Three.js dependencies).
// Mirrors `src/audio/audioManager.ts` 1:1 while lazy-loading audio only after the first user
// gesture so the initial World 1 network payload stays strictly under budget (0 audio bytes).

export const SFX_JUMP = 1;
export const SFX_COIN = 2;
export const SFX_STOMP = 4;
export const SFX_BOUNCE = 8;
export const SFX_HURT = 16;
export const SFX_CHECKPOINT = 32;
export const SFX_STAR = 64;
export const SFX_GOAL_WIN = 128;
export const SFX_GROUND_POUND = 256;
export const SFX_GAME_OVER = 512;
export const SFX_UI_CLICK = 1024;
export const SFX_BOUNCE_SMALL = 2048;
export const SFX_BOUNCE_HIGH = 4096;
export const SFX_SUPER_BOOST = 8192;
export const SFX_LAND_GRASS = 16384;
export const SFX_LAND_WOOD = 32768;
export const SFX_STEP_GRASS = 65536;
export const SFX_STEP_WOOD = 131072;
export const SFX_SKID = 262144;
export const SFX_CLIMB = 524288;
export const SFX_ROLL_JUMP = 1048576;
export const SFX_BACKFLIP = 2097152;
export const SFX_SIDE_FLIP = 4194304;
export const SFX_FAST_FALL = 8388608;
export const SFX_WALL_JUMP = 16777216;
export const SFX_WATER_SPLASH = 33554432;
export const SFX_WATER_SKIM = 67108864;
export const SFX_WONDER_COIN = 134217728;
export const SFX_WONDER_BLOOM = 268435456;
export const SFX_BRIDGE_CRUMBLE = 536870912;
export const SFX_EXTRA_LIFE = 1073741824;
export const SFX_KEY_SWITCH = 2147483648; // Bit 31 (0x80000000): always test with `!== 0`, never `> 0`.

export const MICRO_LEDGE_VAULT = 1;
export const MICRO_VINE_MANTLE = 2;
export const MICRO_LAVA_SEAR = 4;
export const MICRO_FISH_DIVE = 8;
export const MICRO_P_SWITCH_WARN = 16;
export const MICRO_GOAL_LOCKED = 32;
export const MICRO_DROWN_HURT = 64;
export const MICRO_KEY_PICKUP = 128;
export const MICRO_P_SWITCH_PRESS = 256;
export const MICRO_SECRET_STASH = 512;
export const MICRO_CRUMBLE_SHAKE = 1024;
export const MICRO_TWIRL = 2048;
export const MICRO_GUARDIAN_DEFEATED = 4096;
export const MICRO_GUARDIAN_HIT = 8192;
export const MICRO_ARMOR_CRACK = 16384;
export const MICRO_ENEMY_HP_SHIFT = 16;
export const MICRO_ENEMY_HP_MASK = 0x0f;

export interface SurfaceAudioProfile {
  readonly step: 'mango_step_grass' | 'mango_step_wood';
  readonly land: 'mango_land_grass' | 'mango_land_wood';
  readonly rateMul: number;
  readonly gainMul: number;
}

/** Matches `mango_core.SurfaceMaterialId` enum order (0..9) and `src/audio/audioManager.ts`. */
export const SURFACE_AUDIO_PROFILES: readonly SurfaceAudioProfile[] = [
  { step: 'mango_step_grass', land: 'mango_land_grass', rateMul: 1.0, gainMul: 1.0 },   // 0 Grass
  { step: 'mango_step_wood', land: 'mango_land_wood', rateMul: 1.0, gainMul: 1.0 },     // 1 Wood
  { step: 'mango_step_grass', land: 'mango_land_grass', rateMul: 1.06, gainMul: 0.92 }, // 2 Leaf
  { step: 'mango_step_wood', land: 'mango_land_wood', rateMul: 1.18, gainMul: 1.04 },   // 3 Stone
  { step: 'mango_step_wood', land: 'mango_land_wood', rateMul: 1.24, gainMul: 1.06 },   // 4 Brick
  { step: 'mango_step_grass', land: 'mango_land_grass', rateMul: 0.78, gainMul: 0.76 }, // 5 Cloud
  { step: 'mango_step_wood', land: 'mango_land_wood', rateMul: 1.38, gainMul: 0.94 },   // 6 Ice
  { step: 'mango_step_grass', land: 'mango_land_grass', rateMul: 0.86, gainMul: 0.88 }, // 7 Snow
  { step: 'mango_step_wood', land: 'mango_land_wood', rateMul: 0.92, gainMul: 1.06 },   // 8 LavaCrust
  { step: 'mango_step_grass', land: 'mango_land_grass', rateMul: 1.12, gainMul: 0.90 }, // 9 Starlight
];

export const COIN_COMBO_SEMITONES: readonly number[] = [0, 2, 4, 7, 9, 12, 14, 16, 19];
const COIN_COMBO_RESET_MS = 1400;
const AUDIO_STORAGE_KEY = 'super_mango_audio_v1';
const LEGACY_VOLUMES_KEY = 'smw_audio_volumes_v1';
export const DEFAULT_AUDIO_VOLUMES: Record<AudioVolumeChannel, number> = {
  master: 0.78,
  music: 0.36,
  sfx: 0.9,
  ambience: 0.24,
};

export const SFX_ASSET_FILES: ReadonlyArray<readonly [string, string]> = [
  ['mango_jump', './audio/mango_jump.mp3'],
  ['coin_pickup', './audio/coin_pickup.mp3'],
  ['mango_step_grass', './audio/mango_step_grass.mp3'],
  ['mango_land_grass', './audio/mango_land_grass.mp3'],
  ['stomp_bounce', './audio/stomp_bounce.mp3'],
  ['bouncepad_small', './audio/bouncepad_small.mp3'],
  ['bouncepad_medium', './audio/bouncepad_medium.mp3'],
  ['bouncepad_high', './audio/bouncepad_high.mp3'],
  ['mango_land_wood', './audio/mango_land_wood.mp3'],
  ['mango_step_wood', './audio/mango_step_wood.mp3'],
  ['mango_skid', './audio/mango_skid.mp3'],
  ['mango_climb', './audio/mango_climb.mp3'],
  ['mango_hurt', './audio/mango_hurt.mp3'],
  ['mango_voice_hop', './audio/mango_voice_hop.mp3'],
  ['mango_voice_ouch', './audio/mango_voice_ouch.mp3'],
  ['mango_voice_yay', './audio/mango_voice_yay.mp3'],
  ['ground_pound', './audio/ground_pound.mp3'],
  ['checkpoint_flag', './audio/checkpoint_flag.mp3'],
  ['star_pickup', './audio/star_pickup.mp3'],
  ['last_star_win', './audio/last_star_win.mp3'],
  ['extra_life', './audio/extra_life.mp3'],
  ['game_over', './audio/game_over.mp3'],
  ['water_splash', './audio/water_splash.mp3'],
  ['bridge_creak', './audio/bridge_creak.mp3'],
  ['bridge_crumble', './audio/bridge_crumble.mp3'],
  ['float_crumble', './audio/float_crumble.mp3'],
  ['pause_open', './audio/pause_open.mp3'],
  ['ui_click', './audio/ui_click.mp3'],
  ['axe_whoosh', './audio/axe_whoosh.mp3'],
  ['bird_chirp', './audio/bird_chirp.mp3'],
  ['fish_breach', './audio/fish_breach.mp3'],
  ['flame_erupt', './audio/flame_erupt.mp3'],
  ['saw_whir', './audio/saw_whir.mp3'],
  ['spider_hop', './audio/spider_hop.mp3'],
];

const BIOME_TRACKS: ReadonlyArray<readonly [readonly string[], string]> = [
  [['./audio/bgm_rhythm_bass.mp3', './audio/bgm_melody_flute.mp3', './audio/bgm_sparkle_perc.mp3'], './audio/amb_meadow_breeze.mp3'],
  [['./audio/bgm_canopy_glade.mp3'], './audio/amb_canopy_rustle.mp3'],
  [['./audio/bgm_volcanic_forge.mp3'], './audio/amb_volcanic_lava.mp3'],
  [['./audio/bgm_cloudspire_skyway.mp3'], './audio/amb_cloudspire_winds.mp3'],
  [['./audio/bgm_obsidian_keep.mp3'], './audio/amb_obsidian_echo.mp3'],
  [['./audio/bgm_frostbite_glacier.mp3'], './audio/amb_frostbite_wind.mp3'],
  [['./audio/bgm_whimsy_dreamscape.mp3'], './audio/amb_whimsy_chimes.mp3'],
];

export type AudioVolumeChannel = 'master' | 'music' | 'sfx' | 'ambience';

export interface SfxMaskContext {
  pan?: number;
  eventPan?: number;
  surfaceIdx?: number;
  microCueMask?: number;
  stompCombo?: number;
  bridgeCreak?: boolean;
  floatCrumble?: boolean;
  axeWhoosh?: boolean;
  flameErupt?: boolean;
  fishBreach?: boolean;
  birdChirp?: boolean;
  spiderHop?: boolean;
  sawNear?: boolean;
  wonderCoins?: number;
  totalWonderCoins?: number;
}

const NON_ACTIVATING_KEYS = new Set<string>([
  'Escape',
  'Tab',
  'Shift',
  'Control',
  'Alt',
  'AltGraph',
  'Meta',
  'CapsLock',
  'ContextMenu',
  'NumLock',
  'ScrollLock',
  'Pause',
  'PrintScreen',
  'Unidentified',
  'Dead',
]);

const NON_ACTIVATING_CODES = new Set<string>([
  'Escape',
  'Tab',
  'ShiftLeft',
  'ShiftRight',
  'ControlLeft',
  'ControlRight',
  'AltLeft',
  'AltRight',
  'MetaLeft',
  'MetaRight',
  'CapsLock',
  'ContextMenu',
  'NumLock',
  'ScrollLock',
  'Pause',
  'PrintScreen',
]);

export function isNonActivatingKeyEvent(
  ev: { key?: string; code?: string; isComposing?: boolean } | null | undefined,
): boolean {
  if (!ev) return true;
  if (ev.isComposing) return true;
  const key = typeof ev.key === 'string' ? ev.key : '';
  const code = typeof ev.code === 'string' ? ev.code : '';
  if (NON_ACTIVATING_KEYS.has(key) || NON_ACTIVATING_CODES.has(code)) return true;
  if (/^F\d+$/.test(key) || /^F\d+$/.test(code)) return true;
  return false;
}

export interface BloodWebAudioDiagnostics {
  unlocked: boolean;
  state: string;
  muted: boolean;
  activeBiome: number;
  activeStemCount: number;
  hasAmbience: boolean;
  sfxLoadedCount: number;
  volumes: Record<AudioVolumeChannel, number>;
}

function getUserActivation(): { isActive?: boolean; hasBeenActive?: boolean } | undefined {
  if (typeof navigator === 'undefined') return undefined;
  return (
    navigator as Navigator & {
      userActivation?: { isActive?: boolean; hasBeenActive?: boolean };
    }
  ).userActivation;
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

function jitterRate(amount: number): number {
  return 1 + (Math.random() * 2 - 1) * amount;
}

export function computeCoinComboSemitones(step: number): number {
  const idx = clamp(Math.round(Number.isFinite(step) ? step : 0), 0, COIN_COMBO_SEMITONES.length - 1);
  return COIN_COMBO_SEMITONES[idx];
}

export function computeStereoPan(playerWorldX: number, camWorldX: number): number {
  if (!Number.isFinite(playerWorldX) || !Number.isFinite(camWorldX)) return 0;
  return clamp((playerWorldX - camWorldX) / 5.5, -0.75, 0.75);
}

/** Matches `mango_core.eval_world1_intensity_curve` for World 1's 3 phase-locked stems. */
export function evalWorld1StemGains(intensity: number, wonderActive: boolean): [number, number, number] {
  const x = clamp(Number.isFinite(intensity) ? intensity : 0.35, 0, 1);
  const whimsyBoost = wonderActive ? 0.18 : 0.0;
  const bass = 0.78 + 0.16 * x;
  const fm = Math.min(1.0, x * 1.45);
  const flute = 0.45 + 0.55 * fm;
  const sparkle = clamp(0.06 + 0.9 * Math.pow(x, 1.25) + whimsyBoost, 0.06, 1.02);
  return [bass, flute, sparkle];
}

export class BloodWebAudio {
  private basePath: string;
  private ctx: AudioContext | null = null;
  private limiter: DynamicsCompressorNode | null = null;
  private compressor: DynamicsCompressorNode | null = null;
  private masterGain: GainNode | null = null;
  private musicFilter: BiquadFilterNode | null = null;
  private musicShimmer: BiquadFilterNode | null = null;
  private musicDuck: GainNode | null = null;
  private musicGain: GainNode | null = null;
  private sfxGain: GainNode | null = null;
  private ambienceGain: GainNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private wfLoop: { src: AudioBufferSourceNode; filter: BiquadFilterNode | null; lowpass: BiquadFilterNode | null; gain: GainNode; panner: StereoPannerNode | null; lastActiveAt: number; lastInten: number; lastPan: number; fadingOut: boolean } | null = null;
  private sawLoop: { src: AudioBufferSourceNode; filter: BiquadFilterNode | null; lowpass: BiquadFilterNode | null; gain: GainNode; panner: StereoPannerNode | null; lastActiveAt: number; lastInten: number; lastPan: number; fadingOut: boolean } | null = null;
  private pannerBank: Array<StereoPannerNode | null> = [];
  private sfxBuffers = new Map<string, AudioBuffer>();
  private musicCache = new Map<string, AudioBuffer>();
  private musicBiomeLru: number[] = [];
  private activeStems: Array<{ src: AudioBufferSourceNode; gain: GainNode }> = [];
  private activeAmbience: { src: AudioBufferSourceNode; gain: GainNode } | null = null;
  private activeBiome = -1;
  private muted = false;
  private paused = false;
  private underwater = false;
  private wonderActive = false;
  private stageClearDucked = false;
  private volumes: Record<AudioVolumeChannel, number> = { ...DEFAULT_AUDIO_VOLUMES };
  private unlocked = false;
  private resumeInFlight = false;
  private loadingBiome = -1;
  private biomeRetryAt = new Map<number, number>();
  private sfxLoading = false;
  private lastTriggerMs = new Map<string, number>();
  private coinComboStep = 0;
  private lastCoinPickupMs = 0;
  private hopVoiceCounter = 0;
  private lastMixIntensity = 0.35;
  private lastMixWonder = false;
  private duckRestoreAt = 0;
  private pendingAutoBiome = -1;
  private handleVisibility: (() => void) | null = null;
  private handleStateChange: (() => void) | null = null;
  private handleStorage: ((ev: StorageEvent) => void) | null = null;
  private onMuteChange: ((muted: boolean) => void) | null = null;
  private disposed = false;

  constructor(basePath = './') {
    this.basePath = basePath;
    this.loadPersistedState();
    this.handleStateChange = () => {
      const ctx = this.ctx;
      if (!ctx || this.disposed || !this.unlocked || this.muted) return;
      if (ctx.state === 'running') {
        this.kickoffPendingAudio();
      }
    };
    if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
      this.handleStorage = (ev: StorageEvent) => {
        if (this.disposed || (ev.key !== AUDIO_STORAGE_KEY && ev.key !== null)) return;
        const prevMuted = this.muted;
        this.loadPersistedState();
        if (this.ctx && this.ctx.state !== 'closed') {
          const now = this.ctx.currentTime;
          if (this.masterGain) this.masterGain.gain.setTargetAtTime(this.muted ? 0 : this.volumes.master, now, 0.03);
          if (this.musicGain) {
            const target = this.stageClearDucked ? this.volumes.music * 0.28 : this.volumes.music;
            this.musicGain.gain.setTargetAtTime(target, now, 0.03);
          }
          if (this.sfxGain) this.sfxGain.gain.setTargetAtTime(this.volumes.sfx, now, 0.03);
          if (this.ambienceGain) this.ambienceGain.gain.setTargetAtTime(this.effectiveAmbienceGain(), now, 0.03);
        }
        if (!this.muted && this.unlocked && this.ctx) {
          if (this.isContextResumable(this.ctx)) {
            this.resumeAndKickoff(this.ctx);
          } else if (this.ctx.state === 'running') {
            this.kickoffPendingAudio();
          }
        }
        if (this.muted !== prevMuted) {
          this.onMuteChange?.(this.muted);
        }
      };
      window.addEventListener('storage', this.handleStorage);
    }
    if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
      this.handleVisibility = () => {
        const ctx = this.ctx;
        if (!ctx || ctx.state === 'closed') return;
        if (document.hidden) {
          if (ctx.state === 'running' && typeof ctx.suspend === 'function') {
            void ctx.suspend().catch(() => {});
          }
        } else if (this.unlocked && !this.muted && this.isContextResumable(ctx) && typeof ctx.resume === 'function') {
          void ctx.resume()
            .then(() => {
              if (!this.disposed && this.ctx?.state === 'running') {
                this.kickoffPendingAudio();
              }
            })
            .catch(() => {});
        }
      };
      document.addEventListener('visibilitychange', this.handleVisibility);
    }
  }

  private loadPersistedState(): void {
    try {
      if (typeof localStorage === 'undefined') return;
      const raw = localStorage.getItem(AUDIO_STORAGE_KEY) ?? localStorage.getItem(LEGACY_VOLUMES_KEY);
      if (!raw) return;
      const parsed = JSON.parse(raw) as Partial<Record<AudioVolumeChannel, number> & { muted?: boolean }>;
      for (const ch of ['master', 'music', 'sfx', 'ambience'] as const) {
        const v = parsed[ch];
        if (typeof v === 'number' && Number.isFinite(v)) this.volumes[ch] = clamp(v, 0, 1);
      }
      if (typeof parsed.muted === 'boolean') this.muted = parsed.muted;
    } catch {
      // Ignore storage errors in private/test environments
    }
  }

  private persistState(): void {
    try {
      if (typeof localStorage === 'undefined') return;
      localStorage.setItem(AUDIO_STORAGE_KEY, JSON.stringify({ ...this.volumes, muted: this.muted }));
    } catch {
      // Ignore storage errors in private/test environments
    }
  }

  private ensureContext(): AudioContext | null {
    if (this.ctx) return this.ctx;
    const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AC) return null;
    const ctx = new AC();
    this.ctx = ctx;
    if (this.handleStateChange && typeof ctx.addEventListener === 'function') {
      ctx.addEventListener('statechange', this.handleStateChange);
    }

    // Transparent master-bus safety limiter + bus compressor matching `src/audio/audioManager.ts`
    let dest: AudioNode = ctx.destination;
    let busCompDest: AudioNode | null = null;
    if (typeof ctx.createDynamicsCompressor === 'function') {
      const lim = ctx.createDynamicsCompressor();
      lim.threshold.value = -4;
      lim.knee.value = 8;
      lim.ratio.value = 10;
      lim.attack.value = 0.002;
      lim.release.value = 0.12;
      lim.connect(ctx.destination);
      this.limiter = lim;
      dest = lim;
    }

    this.masterGain = ctx.createGain();
    this.masterGain.gain.value = this.muted ? 0 : this.volumes.master;
    this.masterGain.connect(dest);

    busCompDest = this.masterGain;
    if (typeof ctx.createDynamicsCompressor === 'function') {
      const comp = ctx.createDynamicsCompressor();
      comp.threshold.value = -14;
      comp.knee.value = 18;
      comp.ratio.value = 3.5;
      comp.attack.value = 0.005;
      comp.release.value = 0.18;
      comp.connect(this.masterGain);
      this.compressor = comp;
      busCompDest = comp;
    }

    let busDest: AudioNode = busCompDest;
    if (typeof ctx.createBiquadFilter === 'function') {
      const warmth = ctx.createBiquadFilter();
      warmth.type = 'lowshelf';
      warmth.frequency.value = 175;
      warmth.gain.value = 1.8;
      warmth.connect(busCompDest);
      busDest = warmth;
    }

    this.musicGain = ctx.createGain();
    this.musicGain.gain.value = this.stageClearDucked ? this.volumes.music * 0.28 : this.volumes.music;
    this.musicGain.connect(busDest);

    this.musicDuck = ctx.createGain();
    this.musicDuck.gain.value = this.paused ? 0.34 : 1.0;
    this.musicDuck.connect(this.musicGain);

    if (typeof ctx.createBiquadFilter === 'function') {
      const shimmer = ctx.createBiquadFilter();
      shimmer.type = 'highshelf';
      shimmer.frequency.value = 2600;
      shimmer.gain.value = this.wonderActive ? 3.2 : 0.0;
      shimmer.connect(this.musicDuck);
      this.musicShimmer = shimmer;

      const flt = ctx.createBiquadFilter();
      flt.type = 'lowpass';
      flt.frequency.value = this.effectiveMusicCutoff();
      flt.Q.value = this.effectiveMusicQ();
      flt.connect(shimmer);
      this.musicFilter = flt;
    }

    this.sfxGain = ctx.createGain();
    this.sfxGain.gain.value = this.volumes.sfx;
    this.sfxGain.connect(busDest);

    // Pre-allocate a 9-bucket quantized stereo panner bank (-0.8..+0.8 in 0.2 steps)
    // so per-SFX playback creates zero transient StereoPannerNode instances.
    this.pannerBank = [];
    if (typeof ctx.createStereoPanner === 'function') {
      for (let i = 0; i < 9; i += 1) {
        if (i === 4) {
          this.pannerBank.push(null);
          continue;
        }
        const p = ctx.createStereoPanner();
        p.pan.value = (i - 4) * 0.2;
        p.connect(this.sfxGain);
        this.pannerBank.push(p);
      }
    }

    this.ambienceGain = ctx.createGain();
    this.ambienceGain.gain.value = this.effectiveAmbienceGain();
    this.ambienceGain.connect(busDest);

    if (typeof ctx.createBuffer === 'function') {
      const sr = ctx.sampleRate || 48000;
      // 1.2s pink-tinted noise loop with 256-sample crossfade matching `src/audio/audioManager.ts`
      const len = Math.max(1024, Math.floor(sr * 1.2));
      const nb = ctx.createBuffer(1, len, sr);
      const ch = nb.getChannelData(0);
      let b0 = 0;
      let b1 = 0;
      let b2 = 0;
      for (let i = 0; i < len; i += 1) {
        const white = Math.random() * 2 - 1;
        b0 = 0.99765 * b0 + white * 0.099046;
        b1 = 0.963 * b1 + white * 0.2965164;
        b2 = 0.57 * b2 + white * 1.0526913;
        ch[i] = clamp((b0 + b1 + b2 + white * 0.1848) * 0.18, -0.95, 0.95);
      }
      const fade = Math.min(256, Math.floor(len / 8));
      for (let i = 0; i < fade; i += 1) {
        const w = i / fade;
        ch[i] = ch[i] * w + ch[len - fade + i] * (1 - w);
      }
      this.noiseBuffer = nb;
    }

    return ctx;
  }

  /** Pre-creates AudioContext & DSP graph during loading so first key gesture never stalls ~175 ms. */
  prewarm(): void {
    try {
      this.ensureContext();
    } catch {
      // Ignore autoplay/environment errors; unlock() will retry on gesture
    }
  }

  private isContextResumable(ctx: AudioContext): boolean {
    const st = String(ctx.state);
    return st === 'suspended' || st === 'interrupted';
  }

  private kickoffPendingAudio(): void {
    if (this.disposed || !this.unlocked || this.muted) return;
    if (this.activeStems.length === 0 && !this.activeAmbience && this.loadingBiome < 0) {
      this.activeBiome = -1;
    }
    const willLoadBiome = this.pendingAutoBiome >= 0 && this.activeBiome < 0 && this.loadingBiome < 0;
    if (willLoadBiome) {
      void this.setBiome(this.pendingAutoBiome);
    }
    if (!this.sfxLoading && this.sfxBuffers.size === 0) {
      void this.preloadSfx(willLoadBiome);
    }
  }

  setOnMuteChange(cb: ((muted: boolean) => void) | null): void {
    this.onMuteChange = cb;
  }

  private resumeAndKickoff(ctx: AudioContext): void {
    if (this.muted || !this.isContextResumable(ctx) || typeof ctx.resume !== 'function') return;
    if (this.resumeInFlight) return;
    this.resumeInFlight = true;
    let p: Promise<void>;
    try {
      p = ctx.resume();
    } catch {
      this.resumeInFlight = false;
      return;
    }
    void p.then(
      () => {
        this.resumeInFlight = false;
        if (!this.disposed && this.ctx?.state === 'running') {
          this.kickoffPendingAudio();
        }
      },
      () => {
        this.resumeInFlight = false;
      },
    );
    if (ctx.state === 'running') {
      this.resumeInFlight = false;
      this.kickoffPendingAudio();
    }
  }

  getDiagnostics(): BloodWebAudioDiagnostics {
    return {
      unlocked: this.unlocked,
      state: this.ctx?.state ?? (this.muted ? 'muted' : 'uninitialized'),
      muted: this.muted,
      activeBiome: this.activeBiome,
      activeStemCount: this.activeStems.length,
      hasAmbience: Boolean(this.activeAmbience),
      sfxLoadedCount: this.sfxBuffers.size,
      volumes: this.getVolumes(),
    };
  }

  unlock(biomeIdx: number, autoMusic = true): void {
    const clampedIdx = clamp(biomeIdx | 0, 0, 6);
    if (!this.unlocked) {
      const userAct = getUserActivation();
      if (userAct && !userAct.isActive && !userAct.hasBeenActive) return;
    }
    this.biomeRetryAt.delete(clampedIdx);
    if (autoMusic) {
      this.pendingAutoBiome = clampedIdx;
    }
    try {
      const ctx = this.ensureContext();
      if (!ctx) return;
      this.unlocked = true;
      if (this.isContextResumable(ctx) && !this.muted) {
        this.resumeAndKickoff(ctx);
      } else if (ctx.state === 'running') {
        this.kickoffPendingAudio();
      }
    } catch {
      // Ignore autoplay errors until next gesture
    }
  }

  private effectiveMusicCutoff(): number {
    if (this.paused) return 950;
    if (this.underwater) return 620;
    return this.wonderActive ? 18500 : 18000;
  }

  private effectiveMusicQ(): number {
    if (this.paused) return 0.65;
    if (this.underwater) return 1.2;
    return this.wonderActive ? 0.85 : 0.7;
  }

  private effectiveAmbienceGain(): number {
    if (this.paused) return this.volumes.ambience * 0.35;
    if (this.underwater) return this.volumes.ambience * 0.55;
    return this.volumes.ambience;
  }

  private applyFilterAndAmbience(timeConst = 0.09): void {
    const ctx = this.ctx;
    if (!ctx || ctx.state === 'closed') return;
    const now = ctx.currentTime;
    if (this.musicFilter) {
      try {
        const f = this.musicFilter.frequency;
        const q = this.musicFilter.Q;
        f.cancelScheduledValues(now);
        q.cancelScheduledValues(now);
        f.setValueAtTime(clamp(f.value || 18000, 320, 20000), now);
        q.setValueAtTime(clamp(q.value || 0.7, 0.5, 4.0), now);
        f.setTargetAtTime(this.effectiveMusicCutoff(), now, timeConst);
        q.setTargetAtTime(this.effectiveMusicQ(), now, timeConst + 0.02);
      } catch {}
    }
    if (this.ambienceGain) {
      try {
        const ag = this.ambienceGain.gain;
        ag.cancelScheduledValues(now);
        ag.setValueAtTime(clamp(ag.value, 0.0001, 1.5), now);
        ag.setTargetAtTime(this.effectiveAmbienceGain(), now, timeConst);
      } catch {}
    }
  }

  isMuted(): boolean {
    return this.muted;
  }

  isPaused(): boolean {
    return this.paused;
  }

  isUnderwater(): boolean {
    return this.underwater;
  }

  toggleMute(): boolean {
    this.muted = !this.muted;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(this.muted ? 0 : this.volumes.master, this.ctx.currentTime, 0.03);
    }
    if (!this.muted && this.unlocked && this.ctx) {
      if (this.isContextResumable(this.ctx)) {
        this.resumeAndKickoff(this.ctx);
      } else if (this.ctx.state === 'running') {
        this.kickoffPendingAudio();
      }
    }
    this.persistState();
    this.onMuteChange?.(this.muted);
    return this.muted;
  }

  getVolumes(): Record<AudioVolumeChannel, number> {
    return { ...this.volumes };
  }

  setChannelVolume(channel: AudioVolumeChannel, vol: number): void {
    const fallback = DEFAULT_AUDIO_VOLUMES[channel];
    const clamped = Number.isFinite(vol) ? clamp(vol, 0, 1) : fallback;
    this.volumes[channel] = clamped;
    this.persistState();
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    if (channel === 'master' && this.masterGain) {
      this.masterGain.gain.setTargetAtTime(this.muted ? 0 : clamped, now, 0.03);
    } else if (channel === 'music' && this.musicGain) {
      const target = this.stageClearDucked ? clamped * 0.28 : clamped;
      this.musicGain.gain.setTargetAtTime(target, now, 0.03);
    } else if (channel === 'sfx' && this.sfxGain) {
      this.sfxGain.gain.setTargetAtTime(clamped, now, 0.03);
    } else if (channel === 'ambience' && this.ambienceGain) {
      this.ambienceGain.gain.setTargetAtTime(this.effectiveAmbienceGain(), now, 0.03);
    }
  }

  setMasterVolume(vol: number): void {
    this.setChannelVolume('master', vol);
  }

  /**
   * Gentle Pause drawer low-pass (950 Hz, Q 0.65) + gain ducking (0.34).
   * Never calls `ctx.suspend()` so Pause/UI SFX stay crisp and resume never pops.
   */
  setPaused(paused: boolean): void {
    const next = Boolean(paused);
    if (this.paused === next) return;
    this.paused = next;
    const ctx = this.ctx;
    if (!ctx || ctx.state === 'closed') return;
    const now = ctx.currentTime;
    if (this.musicDuck) {
      try {
        const g = this.musicDuck.gain;
        g.cancelScheduledValues(now);
        g.setValueAtTime(clamp(g.value, 0.0001, 1.5), now);
        g.setTargetAtTime(next ? 0.34 : 1.0, now, next ? 0.08 : 0.14);
      } catch {}
    }
    this.applyFilterAndAmbience(next ? 0.09 : 0.15);
  }

  /**
   * Underwater low-pass (620 Hz, Q 1.2) on music + softer ambience; Pause takes precedence.
   */
  setUnderwater(underwater: boolean): void {
    const next = Boolean(underwater);
    if (this.underwater === next) return;
    this.underwater = next;
    this.applyFilterAndAmbience(0.08);
  }

  duckMusic(targetGain: number, holdSec: number, releaseSec: number, attackSec = 0.04): void {
    const ctx = this.ctx;
    if (!ctx || !this.musicDuck || ctx.state === 'closed') return;
    const now = ctx.currentTime;
    const g = this.musicDuck.gain;
    const safeTarget = clamp(targetGain, 0.02, 1.0);
    const restore = this.paused ? 0.34 : 1.0;
    try {
      g.cancelScheduledValues(now);
      g.setValueAtTime(clamp(g.value || 1.0, 0.0001, 1.5), now);
      g.linearRampToValueAtTime(safeTarget, now + Math.max(0.01, attackSec));
      g.setValueAtTime(safeTarget, now + Math.max(0.01, attackSec) + Math.max(0.05, holdSec));
      g.linearRampToValueAtTime(restore, now + Math.max(0.01, attackSec) + Math.max(0.05, holdSec) + Math.max(0.08, releaseSec));
      this.duckRestoreAt = now + attackSec + holdSec + releaseSec;
    } catch {}
  }

  private allowTrigger(key: string, minGapMs: number): boolean {
    const nowMs = typeof performance !== 'undefined' ? performance.now() : Date.now();
    const prev = this.lastTriggerMs.get(key) ?? -1e9;
    if (nowMs - prev < minGapMs) return false;
    this.lastTriggerMs.set(key, nowMs);
    return true;
  }

  private resolveAssetUrl(url: string): string {
    return url.startsWith('./') ? `${this.basePath}${url.slice(2)}` : `${this.basePath}${url}`;
  }

  private evictMusicCacheLru(keepBiome: number): void {
    const idx = this.musicBiomeLru.indexOf(keepBiome);
    if (idx !== -1) this.musicBiomeLru.splice(idx, 1);
    this.musicBiomeLru.push(keepBiome);
    // Keep at most 2 decoded biomes in PCM RAM (current + 1 recent biome) to cap memory at ~35 MB.
    while (this.musicBiomeLru.length > 2) {
      const oldest = this.musicBiomeLru.shift();
      if (oldest === undefined || oldest === keepBiome || oldest === this.activeBiome) continue;
      const track = BIOME_TRACKS[oldest];
      if (!track) continue;
      const [stems, ambUrl] = track;
      for (let i = 0; i < stems.length; i += 1) {
        this.musicCache.delete(this.resolveAssetUrl(stems[i]));
      }
      this.musicCache.delete(this.resolveAssetUrl(ambUrl));
    }
  }

  private async fetchBuffer(url: string, cacheInMusic = true): Promise<AudioBuffer | null> {
    if (!this.ctx) return null;
    const resolved = this.resolveAssetUrl(url);
    if (cacheInMusic) {
      const hit = this.musicCache.get(resolved);
      if (hit) return hit;
    }
    try {
      const res = await fetch(resolved);
      if (!res.ok) return null;
      const arr = await res.arrayBuffer();
      const buf = await this.ctx.decodeAudioData(arr);
      if (cacheInMusic) this.musicCache.set(resolved, buf);
      return buf;
    } catch {
      return null;
    }
  }

  private sfxDeferredScheduled = false;

  private async preloadSfx(coreOnly = false): Promise<void> {
    if (this.sfxLoading || !this.ctx) return;
    this.sfxLoading = true;
    try {
      const batchSize = 4;
      const limit = coreOnly ? Math.min(8, SFX_ASSET_FILES.length) : SFX_ASSET_FILES.length;
      for (let i = 0; i < limit; i += batchSize) {
        if (!this.ctx || !this.unlocked) return;
        const batch = SFX_ASSET_FILES.slice(i, Math.min(limit, i + batchSize));
        await Promise.all(
          batch.map(async ([key, url]) => {
            if (this.sfxBuffers.has(key)) return;
            const buf = await this.fetchBuffer(url, false);
            if (buf) this.sfxBuffers.set(key, buf);
          }),
        );
        if (i + batchSize < limit && this.unlocked) {
          await new Promise<void>((resolve) => {
            setTimeout(resolve, 20);
          });
        }
      }
    } finally {
      this.sfxLoading = false;
      if (!coreOnly) this.sfxDeferredScheduled = false;
    }
  }

  needsBiomeSync(biomeIdx: number): boolean {
    const idx = clamp(biomeIdx | 0, 0, 6);
    if (!this.unlocked || !this.ctx || !this.masterGain || this.muted || this.ctx.state !== 'running') {
      return !this.disposed && this.pendingAutoBiome !== idx;
    }
    return this.activeBiome !== idx && this.loadingBiome !== idx;
  }

  async setBiome(biomeIdx: number): Promise<void> {
    const idx = clamp(biomeIdx | 0, 0, 6);
    if (!this.unlocked || !this.ctx || !this.masterGain || this.muted || this.ctx.state !== 'running') {
      if (!this.disposed) this.pendingAutoBiome = idx;
      return;
    }
    if (this.activeBiome === idx || this.loadingBiome === idx) return;
    if (performance.now() < (this.biomeRetryAt.get(idx) ?? 0)) return;
    this.loadingBiome = idx;
    try {
      const [stems, ambUrl] = BIOME_TRACKS[idx];
      const [stemBufs, ambBuf] = await Promise.all([
        Promise.all(stems.map((u) => this.fetchBuffer(u))),
        this.fetchBuffer(ambUrl),
      ]);
      if (this.loadingBiome !== idx || !this.ctx || !this.masterGain) return;
      const hasAny = stemBufs.some(Boolean) || Boolean(ambBuf);
      if (!hasAny) {
        this.biomeRetryAt.set(idx, performance.now() + 5000);
        return;
      }
      const hadMusic = this.activeStems.length > 0 || Boolean(this.activeAmbience);
      const fadeSec = hadMusic ? 0.65 : 0.08;
      if (hadMusic) this.fadeOutAndClearMusic(fadeSec);
      const startAt = this.ctx.currentTime + 0.04;
      const musicDest: AudioNode = this.musicFilter ?? this.musicShimmer ?? this.musicDuck ?? this.musicGain ?? this.masterGain;
      const w1Gains = evalWorld1StemGains(this.lastMixIntensity, this.lastMixWonder);
      stemBufs.forEach((buf, si) => {
        if (!buf || !this.ctx) return;
        const src = this.ctx.createBufferSource();
        src.buffer = buf;
        src.loop = true;
        if (buf.duration > 0.12) {
          src.loopStart = 0.026;
          src.loopEnd = Math.max(0.05, buf.duration - 0.026);
        }
        src.playbackRate.value = this.wonderActive ? 1.12 : 1.0;
        const g = this.ctx.createGain();
        const target =
          idx === 0 && si < 3
            ? w1Gains[si]
            : clamp(0.92 + 0.14 * this.lastMixIntensity + (this.lastMixWonder ? 0.08 : 0.0), 0.88, 1.14);
        if (hadMusic) {
          g.gain.setValueAtTime(0.0001, startAt);
          g.gain.linearRampToValueAtTime(target, startAt + fadeSec);
        } else {
          g.gain.value = target;
        }
        src.connect(g);
        g.connect(musicDest);
        src.start(startAt);
        this.activeStems.push({ src, gain: g });
      });
      if (ambBuf && this.ambienceGain) {
        const src = this.ctx.createBufferSource();
        src.buffer = ambBuf;
        src.loop = true;
        if (ambBuf.duration > 0.12) {
          src.loopStart = 0.026;
          src.loopEnd = Math.max(0.05, ambBuf.duration - 0.026);
        }
        const g = this.ctx.createGain();
        if (hadMusic) {
          g.gain.setValueAtTime(0.0001, startAt);
          g.gain.linearRampToValueAtTime(0.28, startAt + fadeSec);
        } else {
          g.gain.value = 0.28;
        }
        src.connect(g);
        g.connect(this.ambienceGain);
        src.start(startAt);
        this.activeAmbience = { src, gain: g };
      }
      this.biomeRetryAt.delete(idx);
      this.activeBiome = idx;
      this.evictMusicCacheLru(idx);
    } finally {
      if (this.loadingBiome === idx) this.loadingBiome = -1;
      if (!this.disposed && this.unlocked && this.sfxBuffers.size < SFX_ASSET_FILES.length && !this.sfxDeferredScheduled) {
        this.sfxDeferredScheduled = true;
        setTimeout(() => {
          this.sfxDeferredScheduled = false;
          if (!this.disposed && this.unlocked && this.sfxBuffers.size < SFX_ASSET_FILES.length) {
            void this.preloadSfx(false);
          }
        }, 60);
      }
    }
  }

  setStageClearDucked(ducked: boolean): void {
    this.stageClearDucked = Boolean(ducked);
    if (!this.musicGain || !this.ctx) return;
    const target = this.stageClearDucked ? this.volumes.music * 0.28 : this.volumes.music;
    this.musicGain.gain.setTargetAtTime(target, this.ctx.currentTime, 0.22);
  }

  resetPlaybackState(): void {
    this.coinComboStep = 0;
    this.lastCoinPickupMs = 0;
    this.paused = false;
    this.wonderActive = false;
    this.stageClearDucked = false;
    this.lastMixIntensity = 0.35;
    this.lastMixWonder = false;
    this.stopProximityLoops();
    const ctx = this.ctx;
    if (!ctx || ctx.state === 'closed') return;
    const now = ctx.currentTime;
    for (const item of this.activeStems) {
      try {
        item.src.playbackRate.cancelScheduledValues(now);
        item.src.playbackRate.setValueAtTime(item.src.playbackRate.value, now);
        item.src.playbackRate.setTargetAtTime(1.0, now, 0.06);
      } catch {}
    }
    if (this.musicGain) {
      try {
        this.musicGain.gain.setTargetAtTime(this.volumes.music, now, 0.06);
      } catch {}
    }
    if (this.musicDuck) {
      try {
        this.musicDuck.gain.cancelScheduledValues(now);
        this.musicDuck.gain.setValueAtTime(clamp(this.musicDuck.gain.value, 0.0001, 1.5), now);
        this.musicDuck.gain.setTargetAtTime(1.0, now, 0.06);
      } catch {}
    }
    if (this.musicFilter) {
      try {
        const f = this.musicFilter.frequency;
        const q = this.musicFilter.Q;
        f.cancelScheduledValues(now);
        q.cancelScheduledValues(now);
        f.setValueAtTime(clamp(f.value || 18000, 400, 20000), now);
        q.setValueAtTime(clamp(q.value || 0.7, 0.5, 4.0), now);
        f.setTargetAtTime(this.underwater ? 620 : 18000, now, 0.06);
        q.setTargetAtTime(this.underwater ? 1.2 : 0.7, now, 0.06);
      } catch {}
    }
    if (this.musicShimmer) {
      try {
        this.musicShimmer.gain.cancelScheduledValues(now);
        this.musicShimmer.gain.setValueAtTime(this.musicShimmer.gain.value, now);
        this.musicShimmer.gain.setTargetAtTime(0.0, now, 0.06);
      } catch {}
    }
    if (this.ambienceGain) {
      try {
        this.ambienceGain.gain.setTargetAtTime(this.effectiveAmbienceGain(), now, 0.06);
      } catch {}
    }
  }

  setWonderActive(wonder: boolean): void {
    const next = Boolean(wonder);
    if (this.wonderActive === next) return;
    this.wonderActive = next;
    const rate = next ? 1.12 : 1.0;
    const ctx = this.ctx;
    const now = ctx?.currentTime ?? 0;
    for (const item of this.activeStems) {
      try {
        item.src.playbackRate.cancelScheduledValues(now);
        item.src.playbackRate.setValueAtTime(item.src.playbackRate.value, now);
        item.src.playbackRate.setTargetAtTime(rate, now, next ? 0.28 : 0.34);
      } catch {}
    }
    if (this.musicFilter && ctx && !this.paused && !this.underwater) {
      try {
        const f = this.musicFilter.frequency;
        const q = this.musicFilter.Q;
        f.cancelScheduledValues(now);
        q.cancelScheduledValues(now);
        f.setValueAtTime(clamp(f.value || 18000, 800, 20000), now);
        q.setValueAtTime(clamp(q.value || 0.7, 0.5, 4.0), now);
        if (next) {
          f.exponentialRampToValueAtTime(2600, now + 0.08);
          f.exponentialRampToValueAtTime(18500, now + 0.62);
          q.linearRampToValueAtTime(1.85, now + 0.14);
          q.setTargetAtTime(0.85, now + 0.24, 0.24);
        } else {
          f.exponentialRampToValueAtTime(4200, now + 0.09);
          f.exponentialRampToValueAtTime(18000, now + 0.56);
          q.setTargetAtTime(0.7, now + 0.1, 0.22);
        }
      } catch {}
    }
    if (this.musicShimmer && ctx) {
      try {
        const sg = this.musicShimmer.gain;
        sg.cancelScheduledValues(now);
        sg.setValueAtTime(sg.value, now);
        sg.setTargetAtTime(next ? 3.2 : 0.0, now, next ? 0.28 : 0.32);
      } catch {}
    }
    if (ctx && ctx.state === 'running' && !this.muted) {
      if (next) {
        this.playBuffer('star_pickup', { gain: 0.68, rate: 1.15 });
        this.playToneBurst([523.25, 659.25, 783.99, 987.77, 1174.66], 0.045, 0.24, 0.09, 'sine', 0);
      } else {
        this.playBuffer('checkpoint_flag', { gain: 0.64, rate: 1.08 });
        this.playToneBurst([1046.5, 783.99, 659.25, 523.25], 0.052, 0.24, 0.08, 'triangle', 0);
      }
    }
    if (this.ambienceGain && ctx && ctx.state !== 'closed') {
      try {
        this.ambienceGain.gain.setTargetAtTime(this.effectiveAmbienceGain(), now, 0.08);
      } catch {}
    }
  }

  setDynamicMix(speed01: number, actionBoost: boolean, wonderActive: boolean): void {
    const boost = actionBoost || wonderActive ? 0.35 : 0;
    const intensity = clamp(0.32 + clamp(speed01, 0, 1) * 0.45 + boost, 0.25, 1.0);
    const wonderChanged = wonderActive !== this.lastMixWonder;
    if (!wonderChanged && Math.abs(intensity - this.lastMixIntensity) < 0.06) return;
    this.lastMixIntensity = intensity;
    this.lastMixWonder = wonderActive;
    if (wonderChanged) this.setWonderActive(wonderActive);
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    if (this.activeBiome === 0 && this.activeStems.length >= 3) {
      const gains = evalWorld1StemGains(intensity, wonderActive);
      for (let i = 0; i < 3; i += 1) {
        try {
          this.activeStems[i].gain.gain.setTargetAtTime(gains[i], now, 0.14);
        } catch {}
      }
    } else if (this.activeBiome > 0 && this.activeStems.length >= 1) {
      const gTarget = clamp(0.92 + intensity * 0.14 + (wonderActive ? 0.08 : 0.0), 0.88, 1.14);
      try {
        this.activeStems[0].gain.gain.setTargetAtTime(gTarget, now, 0.18);
      } catch {}
      if (!this.paused && !this.underwater && !this.wonderActive) {
        try {
          this.musicFilter?.frequency.setTargetAtTime(14500 + 4000 * intensity, now, 0.18);
          this.musicShimmer?.gain.setTargetAtTime(1.6 * intensity, now, 0.18);
        } catch {}
      }
    }
  }

  private getDestNode(pan: number): { dest: AudioNode; panner: StereoPannerNode | null } {
    const base = this.sfxGain;
    if (!base) return { dest: base as unknown as AudioNode, panner: null };
    if (Math.abs(pan) > 0.05 && this.pannerBank.length === 9) {
      const bucket = clamp(Math.round(clamp(pan, -0.8, 0.8) * 5) + 4, 0, 8);
      const p = this.pannerBank[bucket];
      if (p) return { dest: p, panner: p };
    }
    return { dest: base, panner: null };
  }

  private playSynthFallback(key: string, pan = 0): void {
    if (key === 'coin_pickup') this.playToneBurst([987.77, 1318.51], 0.032, 0.12, 0.055, 'sine', pan);
    else if (key === 'mango_jump') this.playToneBurst([330, 520], 0.028, 0.11, 0.06, 'triangle', pan);
    else if (key === 'stomp_bounce') this.playToneBurst([240, 420], 0.022, 0.1, 0.075, 'triangle', pan);
    else if (key === 'mango_hurt') this.playToneBurst([220, 150], 0.04, 0.16, 0.075, 'sawtooth', pan);
    else if (key === 'bouncepad_small' || key === 'bouncepad_medium' || key === 'bouncepad_high') this.playToneBurst([280, 560, 840], 0.025, 0.14, 0.06, 'sine', pan);
    else if (key === 'ui_click') this.playToneBurst([740], 0.01, 0.05, 0.04, 'triangle', pan);
    else if (key === 'pause_open') this.playToneBurst([523.25, 392], 0.03, 0.09, 0.045, 'sine', pan);
    else if (key === 'star_pickup' || key === 'checkpoint_flag' || key === 'extra_life') this.playToneBurst([523.25, 659.25, 783.99, 1046.5], 0.04, 0.2, 0.06, 'triangle', pan);
    else if (key === 'last_star_win') this.playToneBurst([523.25, 659.25, 783.99, 1046.5, 1318.51], 0.06, 0.28, 0.07, 'triangle', pan);
    else if (key === 'game_over') this.playToneBurst([392, 311.13, 246.94], 0.08, 0.24, 0.065, 'triangle', pan);
  }

  private playBuffer(key: string, opts: { gain?: number; rate?: number; pan?: number; delay?: number } = {}): boolean {
    const ctx = this.ctx;
    if (this.muted || !ctx || !this.sfxGain) return false;
    if (ctx.state !== 'running') {
      if (this.unlocked && this.isContextResumable(ctx)) {
        void ctx.resume().catch(() => {});
      }
      return false;
    }
    const buf = this.sfxBuffers.get(key);
    if (!buf) {
      this.playSynthFallback(key, opts.pan ?? 0);
      return false;
    }
    const { dest } = this.getDestNode(opts.pan ?? 0);
    const src = ctx.createBufferSource();
    src.buffer = buf;
    if (opts.rate && Number.isFinite(opts.rate)) src.playbackRate.value = opts.rate;
    const g = ctx.createGain();
    g.gain.value = opts.gain ?? 0.65;
    src.connect(g);
    g.connect(dest);
    src.onended = () => {
      try { src.disconnect(); } catch {}
      try { g.disconnect(); } catch {}
    };
    const startAt = opts.delay && opts.delay > 0 ? ctx.currentTime + opts.delay : ctx.currentTime;
    src.start(startAt);
    return true;
  }

  private playToneBurst(freqs: readonly number[], spacingSec: number, durSec: number, peakGain: number, type: OscillatorType, pan = 0): void {
    const ctx = this.ctx;
    if (this.muted || !ctx || !this.sfxGain || ctx.state !== 'running') return;
    const now = ctx.currentTime;
    const { dest } = this.getDestNode(pan);
    for (let i = 0; i < freqs.length; i += 1) {
      const t = now + i * spacingSec;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freqs[i], t);
      gain.gain.setValueAtTime(0.0001, t);
      gain.gain.linearRampToValueAtTime(peakGain, t + 0.009);
      gain.gain.exponentialRampToValueAtTime(0.0006, t + durSec);
      osc.connect(gain);
      gain.connect(dest);
      osc.onended = () => {
        try { osc.disconnect(); } catch {}
        try { gain.disconnect(); } catch {}
      };
      osc.start(t);
      osc.stop(t + durSec + 0.02);
    }
  }

  private disconnectOnEnd(src: AudioScheduledSourceNode, ...nodes: AudioNode[]): void {
    src.onended = () => {
      try { src.disconnect(); } catch {}
      for (let i = 0; i < nodes.length; i += 1) {
        try { nodes[i].disconnect(); } catch {}
      }
    };
  }

  private playFlourish(
    kind:
      | 'super_boost'
      | 'roll_jump'
      | 'vine_mantle'
      | 'backflip'
      | 'side_flip'
      | 'fast_fall'
      | 'crumble_shake'
      | 'wall_jump'
      | 'twirl'
      | 'water_skim'
      | 'wonder_bloom'
      | 'key_switch'
      | 'secret_stash',
    pan = 0,
  ): void {
    const ctx = this.ctx;
    if (this.muted || !ctx || !this.sfxGain || ctx.state !== 'running') return;
    if (!this.allowTrigger(`flourish_${kind}`, 75)) return;
    const now = ctx.currentTime;
    const { dest } = this.getDestNode(pan);
    try {
      if (kind === 'super_boost') {
        this.playToneBurst([659.25, 987.77, 1318.51], 0.032, 0.16, 0.068, 'triangle', pan);
      } else if (kind === 'roll_jump') {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(420, now);
        osc.frequency.exponentialRampToValueAtTime(810, now + 0.11);
        gain.gain.setValueAtTime(0.0001, now);
        gain.gain.linearRampToValueAtTime(0.072, now + 0.01);
        gain.gain.exponentialRampToValueAtTime(0.0006, now + 0.13);
        osc.connect(gain);
        gain.connect(dest);
        this.disconnectOnEnd(osc, gain);
        osc.start(now);
        osc.stop(now + 0.15);
      } else if (kind === 'side_flip') {
        this.playToneBurst([587.33, 880.0, 1174.66], 0.028, 0.14, 0.065, 'sine', pan);
      } else if (kind === 'backflip') {
        this.playToneBurst([523.25, 659.25, 880.0, 1046.5], 0.026, 0.15, 0.064, 'triangle', pan);
      } else if (kind === 'fast_fall') {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(640, now);
        osc.frequency.exponentialRampToValueAtTime(215, now + 0.12);
        gain.gain.setValueAtTime(0.0001, now);
        gain.gain.linearRampToValueAtTime(0.068, now + 0.01);
        gain.gain.exponentialRampToValueAtTime(0.0006, now + 0.14);
        osc.connect(gain);
        gain.connect(dest);
        this.disconnectOnEnd(osc, gain);
        osc.start(now);
        osc.stop(now + 0.16);
        if (this.noiseBuffer && typeof ctx.createBiquadFilter === 'function') {
          const ns = ctx.createBufferSource();
          ns.buffer = this.noiseBuffer;
          ns.loop = true;
          const bp = ctx.createBiquadFilter();
          bp.type = 'bandpass';
          bp.frequency.setValueAtTime(2100, now);
          bp.frequency.exponentialRampToValueAtTime(740, now + 0.12);
          bp.Q.value = 1.4;
          const ng = ctx.createGain();
          ng.gain.setValueAtTime(0.0001, now);
          ng.gain.linearRampToValueAtTime(0.065, now + 0.014);
          ng.gain.exponentialRampToValueAtTime(0.0006, now + 0.13);
          ns.connect(bp);
          bp.connect(ng);
          ng.connect(dest);
          this.disconnectOnEnd(ns, bp, ng);
          ns.start(now, Math.random() * 0.2, 0.15);
        }
      } else if (kind === 'wall_jump') {
        const kick = ctx.createOscillator();
        const kg = ctx.createGain();
        kick.type = 'sine';
        kick.frequency.setValueAtTime(245, now);
        kick.frequency.exponentialRampToValueAtTime(112, now + 0.045);
        kg.gain.setValueAtTime(0.0001, now);
        kg.gain.linearRampToValueAtTime(0.09, now + 0.005);
        kg.gain.exponentialRampToValueAtTime(0.0006, now + 0.055);
        kick.connect(kg);
        kg.connect(dest);
        this.disconnectOnEnd(kick, kg);
        kick.start(now);
        kick.stop(now + 0.065);
        this.playToneBurst([493.88, 739.99], 0.028, 0.12, 0.068, 'triangle', pan);
      } else if (kind === 'water_skim') {
        const bub = ctx.createOscillator();
        const bg = ctx.createGain();
        bub.type = 'sine';
        bub.frequency.setValueAtTime(320, now);
        bub.frequency.exponentialRampToValueAtTime(820, now + 0.11);
        bg.gain.setValueAtTime(0.0001, now);
        bg.gain.linearRampToValueAtTime(0.095, now + 0.008);
        bg.gain.exponentialRampToValueAtTime(0.0006, now + 0.14);
        bub.connect(bg);
        bg.connect(dest);
        this.disconnectOnEnd(bub, bg);
        bub.start(now);
        bub.stop(now + 0.16);
        if (this.noiseBuffer && typeof ctx.createBiquadFilter === 'function') {
          const ns = ctx.createBufferSource();
          ns.buffer = this.noiseBuffer;
          ns.loop = true;
          const bp = ctx.createBiquadFilter();
          bp.type = 'bandpass';
          bp.frequency.setValueAtTime(2350, now);
          bp.Q.value = 1.1;
          const ng = ctx.createGain();
          ng.gain.setValueAtTime(0.0001, now);
          ng.gain.linearRampToValueAtTime(0.088, now + 0.012);
          ng.gain.exponentialRampToValueAtTime(0.0006, now + 0.16);
          ns.connect(bp);
          bp.connect(ng);
          ng.connect(dest);
          this.disconnectOnEnd(ns, bp, ng);
          ns.start(now, Math.random() * 0.2, 0.18);
        }
      } else if (kind === 'vine_mantle') {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(520, now);
        osc.frequency.exponentialRampToValueAtTime(790, now + 0.09);
        gain.gain.setValueAtTime(0.0001, now);
        gain.gain.linearRampToValueAtTime(0.064, now + 0.008);
        gain.gain.exponentialRampToValueAtTime(0.0006, now + 0.115);
        osc.connect(gain);
        gain.connect(dest);
        this.disconnectOnEnd(osc, gain);
        osc.start(now);
        osc.stop(now + 0.13);
        if (this.noiseBuffer && typeof ctx.createBiquadFilter === 'function') {
          const ns = ctx.createBufferSource();
          ns.buffer = this.noiseBuffer;
          const bp = ctx.createBiquadFilter();
          bp.type = 'bandpass';
          bp.frequency.setValueAtTime(2400, now);
          bp.Q.value = 1.8;
          const ng = ctx.createGain();
          ng.gain.setValueAtTime(0.0001, now);
          ng.gain.linearRampToValueAtTime(0.055, now + 0.012);
          ng.gain.exponentialRampToValueAtTime(0.0006, now + 0.085);
          ns.connect(bp);
          bp.connect(ng);
          ng.connect(dest);
          this.disconnectOnEnd(ns, bp, ng);
          ns.start(now, Math.random() * 0.4, 0.1);
        }
      } else if (kind === 'crumble_shake') {
        const taps = [620, 790, 540];
        for (let i = 0; i < taps.length; i += 1) {
          const t = now + i * 0.032;
          const osc = ctx.createOscillator();
          const gain = ctx.createGain();
          osc.type = 'triangle';
          osc.frequency.setValueAtTime(taps[i], t);
          osc.frequency.exponentialRampToValueAtTime(taps[i] * 0.62, t + 0.026);
          gain.gain.setValueAtTime(0.0001, t);
          gain.gain.linearRampToValueAtTime(0.052 - i * 0.006, t + 0.003);
          gain.gain.exponentialRampToValueAtTime(0.0006, t + 0.032);
          osc.connect(gain);
          gain.connect(dest);
          this.disconnectOnEnd(osc, gain);
          osc.start(t);
          osc.stop(t + 0.04);
        }
      } else if (kind === 'twirl') {
        this.playToneBurst([659.25, 880.0, 1318.51], 0.024, 0.11, 0.056, 'sine', pan);
        if (this.noiseBuffer && typeof ctx.createBiquadFilter === 'function') {
          const ns = ctx.createBufferSource();
          ns.buffer = this.noiseBuffer;
          const bp = ctx.createBiquadFilter();
          bp.type = 'bandpass';
          bp.frequency.setValueAtTime(1550, now);
          bp.frequency.exponentialRampToValueAtTime(2900, now + 0.11);
          bp.Q.value = 1.6;
          const ng = ctx.createGain();
          ng.gain.setValueAtTime(0.0001, now);
          ng.gain.linearRampToValueAtTime(0.058, now + 0.014);
          ng.gain.exponentialRampToValueAtTime(0.0006, now + 0.13);
          ns.connect(bp);
          bp.connect(ng);
          ng.connect(dest);
          this.disconnectOnEnd(ns, bp, ng);
          ns.start(now, Math.random() * 0.4, 0.15);
        }
      } else if (kind === 'secret_stash') {
        this.playToneBurst([587.33, 739.99, 880.0, 1174.66, 1479.98], 0.036, 0.24, 0.082, 'triangle', pan);
      } else if (kind === 'wonder_bloom') {
        this.playToneBurst([523.25, 659.25, 783.99, 1046.5, 1318.51], 0.04, 0.3, 0.072, 'triangle', pan);
      } else if (kind === 'key_switch') {
        this.playToneBurst([587.33, 739.99, 880.0, 1174.66, 1479.98], 0.036, 0.28, 0.076, 'triangle', pan);
      }
    } catch {}
  }

  playUiClick(): void {
    if (!this.allowTrigger('ui_click', 35)) return;
    this.playBuffer('ui_click', { gain: 0.5, rate: jitterRate(0.03) });
  }

  playPauseOpen(): void {
    if (!this.allowTrigger('pause_open', 100)) return;
    this.playBuffer('pause_open', { gain: 0.56, rate: 1.0 });
  }

  playStudioCue(kind: 'place' | 'erase' | 'undo' | 'redo' | 'clear' | 'paint' | 'prefab' | 'assist'): void {
    if (!this.allowTrigger(`studio_${kind}`, 40)) return;
    if (kind === 'place') this.playToneBurst([587.33, 783.99], 0.02, 0.08, 0.045, 'triangle');
    else if (kind === 'paint') this.playToneBurst([659.25], 0.015, 0.055, 0.036, 'triangle');
    else if (kind === 'prefab') this.playToneBurst([523.25, 659.25, 783.99], 0.024, 0.11, 0.05, 'triangle');
    else if (kind === 'assist') this.playToneBurst([659.25, 987.77], 0.022, 0.09, 0.044, 'sine');
    else if (kind === 'erase') this.playToneBurst([392, 261.63], 0.02, 0.08, 0.042, 'sine');
    else if (kind === 'undo') this.playToneBurst([493.88, 369.99], 0.022, 0.08, 0.04, 'triangle');
    else if (kind === 'redo') this.playToneBurst([369.99, 493.88], 0.022, 0.08, 0.04, 'triangle');
    else this.playToneBurst([523.25, 659.25, 783.99, 1046.5], 0.036, 0.18, 0.055, 'triangle');
  }

  private synthGroundPoundSub(pan = 0): void {
    const ctx = this.ctx;
    if (this.muted || !ctx || !this.sfxGain || ctx.state !== 'running') return;
    const now = ctx.currentTime;
    try {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(125, now);
      osc.frequency.exponentialRampToValueAtTime(42, now + 0.16);
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.linearRampToValueAtTime(0.16, now + 0.008);
      gain.gain.exponentialRampToValueAtTime(0.0008, now + 0.19);
      const { dest } = this.getDestNode(pan);
      osc.connect(gain);
      gain.connect(dest);
      this.disconnectOnEnd(osc, gain);
      osc.start(now);
      osc.stop(now + 0.21);
    } catch {}
  }

  private synthWinFanfareShimmer(): void {
    const ctx = this.ctx;
    if (this.muted || !ctx || !this.sfxGain || ctx.state !== 'running') return;
    const now = ctx.currentTime + 0.14;
    const notes = [
      { f: 523.25, t: 0.0, d: 0.16, peak: 0.032 },
      { f: 659.25, t: 0.08, d: 0.16, peak: 0.036 },
      { f: 783.99, t: 0.16, d: 0.18, peak: 0.038 },
      { f: 987.77, t: 0.24, d: 0.22, peak: 0.042 },
      { f: 1046.5, t: 0.32, d: 0.48, peak: 0.048 },
      { f: 1318.51, t: 0.38, d: 0.52, peak: 0.04 },
    ];
    for (const n of notes) {
      const t = now + n.t;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(n.f, t);
      gain.gain.setValueAtTime(0.0001, t);
      gain.gain.linearRampToValueAtTime(n.peak, t + 0.016);
      gain.gain.exponentialRampToValueAtTime(0.0006, t + n.d);
      osc.connect(gain);
      gain.connect(this.sfxGain);
      this.disconnectOnEnd(osc, gain);
      osc.start(t);
      osc.stop(t + n.d + 0.025);
    }
  }

  private updateProximityLoop(kind: 'waterfall' | 'saw', intensity: number, pan: number): void {
    const ctx = this.ctx;
    const inten = Number.isFinite(intensity) ? clamp(intensity, 0, 1) : 0;
    const clampedPan = clamp(Number.isFinite(pan) ? pan : 0, -1, 1);
    const cur = kind === 'waterfall' ? this.wfLoop : this.sawLoop;
    const bus = kind === 'waterfall' ? this.ambienceGain : this.sfxGain;
    if (!ctx || ctx.state === 'closed' || this.disposed) return;
    const now = ctx.currentTime;
    if (this.muted || ctx.state !== 'running' || !bus || inten <= 0.01) {
      if (cur) {
        if (!cur.fadingOut) {
          cur.fadingOut = true;
          cur.lastInten = 0;
          try {
            cur.gain.gain.setTargetAtTime(0.0001, now, 0.09);
          } catch {}
        }
        if (now - cur.lastActiveAt > 2.2) {
          this.stopSingleLoop(cur);
          if (kind === 'waterfall') this.wfLoop = null;
          else this.sawLoop = null;
        }
      }
      return;
    }
    let loop = cur;
    if (!loop) {
      const buf = kind === 'waterfall' ? this.noiseBuffer : this.sfxBuffers.get('saw_whir') ?? null;
      if (!buf) return;
      const src = ctx.createBufferSource();
      src.buffer = buf;
      src.loop = true;
      if (kind === 'saw' && buf.duration > 0.12) {
        src.loopStart = 0.026;
        src.loopEnd = Math.max(0.05, buf.duration - 0.026);
      }
      let filter: BiquadFilterNode | null = null;
      let lowpass: BiquadFilterNode | null = null;
      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.0001, now);
      let panner: StereoPannerNode | null = null;
      if (typeof ctx.createStereoPanner === 'function') {
        panner = ctx.createStereoPanner();
        panner.pan.value = clampedPan;
      }
      if (kind === 'waterfall' && typeof ctx.createBiquadFilter === 'function') {
        filter = ctx.createBiquadFilter();
        filter.type = 'bandpass';
        filter.frequency.value = 560 + inten * 460;
        filter.Q.value = 0.65;
        lowpass = ctx.createBiquadFilter();
        lowpass.type = 'lowpass';
        lowpass.frequency.value = 1600 + inten * 1500;
        lowpass.Q.value = 0.7;
        src.connect(filter);
        filter.connect(lowpass);
        lowpass.connect(gain);
      } else {
        src.connect(gain);
      }
      if (panner) {
        gain.connect(panner);
        panner.connect(bus);
      } else {
        gain.connect(bus);
      }
      src.start(now);
      loop = { src, filter, lowpass, gain, panner, lastActiveAt: now, lastInten: -1, lastPan: 99, fadingOut: false };
      if (kind === 'waterfall') this.wfLoop = loop;
      else this.sawLoop = loop;
    }
    loop.lastActiveAt = now;
    const intenDelta = Math.abs(inten - loop.lastInten);
    const panDelta = Math.abs(clampedPan - loop.lastPan);
    if (!loop.fadingOut && intenDelta <= 0.005 && panDelta <= 0.005) return;
    loop.fadingOut = false;
    const peak = kind === 'waterfall' ? 0.22 : 0.34;
    try {
      if (intenDelta > 0.005 || loop.lastInten < 0) {
        loop.lastInten = inten;
        loop.gain.gain.setTargetAtTime(inten * inten * peak, now, kind === 'waterfall' ? 0.09 : 0.05);
        if (loop.filter) loop.filter.frequency.setTargetAtTime(560 + inten * 460, now, 0.11);
        if (loop.lowpass) loop.lowpass.frequency.setTargetAtTime(1600 + inten * 1500, now, 0.11);
      }
      if (loop.panner && panDelta > 0.005) {
        loop.lastPan = clampedPan;
        loop.panner.pan.setTargetAtTime(clampedPan, now, 0.05);
      }
    } catch {}
  }

  private stopSingleLoop(loop: { src: AudioBufferSourceNode; filter: BiquadFilterNode | null; lowpass: BiquadFilterNode | null; gain: GainNode; panner: StereoPannerNode | null }): void {
    try { loop.src.stop(); } catch {}
    try { loop.src.disconnect(); } catch {}
    try { loop.filter?.disconnect(); } catch {}
    try { loop.lowpass?.disconnect(); } catch {}
    try { loop.gain.disconnect(); } catch {}
    try { loop.panner?.disconnect(); } catch {}
  }

  private stopProximityLoops(): void {
    if (this.wfLoop) {
      this.stopSingleLoop(this.wfLoop);
      this.wfLoop = null;
    }
    if (this.sawLoop) {
      this.stopSingleLoop(this.sawLoop);
      this.sawLoop = null;
    }
  }

  setWaterfallProximity(intensity: number, pan = 0): void {
    this.updateProximityLoop('waterfall', intensity, pan);
  }

  setSawProximity(intensity: number, pan = 0): void {
    this.updateProximityLoop('saw', intensity, pan);
  }

  playSfxMask(mask: number, sfxCtx: SfxMaskContext = {}): void {
    const micro = sfxCtx.microCueMask ?? 0;
    const hasAux = Boolean(
      micro ||
        sfxCtx.bridgeCreak ||
        sfxCtx.floatCrumble ||
        sfxCtx.axeWhoosh ||
        sfxCtx.flameErupt ||
        sfxCtx.fishBreach ||
        sfxCtx.birdChirp ||
        sfxCtx.spiderHop ||
        sfxCtx.sawNear,
    );
    if ((!mask && !hasAux) || this.muted || !this.ctx || !this.sfxGain) return;
    if (this.ctx.state !== 'running') {
      if (this.unlocked && this.isContextResumable(this.ctx)) {
        void this.ctx.resume().catch(() => {});
      }
      return;
    }
    const pan = clamp(Number.isFinite(sfxCtx.pan) ? sfxCtx.pan! : 0, -0.85, 0.85);
    const evPan = clamp(Number.isFinite(sfxCtx.eventPan) ? sfxCtx.eventPan! : pan, -0.85, 0.85);
    const surfIdx = clamp(Math.round(Number.isFinite(sfxCtx.surfaceIdx) ? sfxCtx.surfaceIdx! : 0), 0, SURFACE_AUDIO_PROFILES.length - 1);
    const surfProf = SURFACE_AUDIO_PROFILES[surfIdx];

    if ((mask & SFX_UI_CLICK) !== 0) this.playUiClick();

    if ((mask & SFX_JUMP) !== 0 && this.allowTrigger('jump', 45)) {
      this.playBuffer('mango_jump', { gain: 0.68, rate: jitterRate(0.05), pan });
      this.hopVoiceCounter += 1;
      if (this.hopVoiceCounter % 3 === 1 && this.allowTrigger('hop_voice', 420)) {
        this.playBuffer('mango_voice_hop', { gain: 0.3, rate: jitterRate(0.05), pan, delay: 0.014 });
      }
    }
    if ((mask & SFX_WALL_JUMP) !== 0) this.playFlourish('wall_jump', pan);
    if ((mask & SFX_ROLL_JUMP) !== 0) this.playFlourish('roll_jump', pan);
    if ((mask & SFX_BACKFLIP) !== 0) this.playFlourish('backflip', pan);
    if ((mask & SFX_SIDE_FLIP) !== 0) this.playFlourish('side_flip', pan);
    if ((mask & SFX_FAST_FALL) !== 0) this.playFlourish('fast_fall', pan);

    if ((mask & SFX_LAND_WOOD) !== 0 && this.allowTrigger('land', 55)) {
      this.playBuffer('mango_land_wood', { gain: 0.62 * surfProf.gainMul, rate: surfProf.rateMul * jitterRate(0.06), pan });
    } else if ((mask & SFX_LAND_GRASS) !== 0 && this.allowTrigger('land', 55)) {
      this.playBuffer(surfProf.land, { gain: 0.56 * surfProf.gainMul, rate: surfProf.rateMul * jitterRate(0.06), pan });
    }

    if ((mask & SFX_STEP_WOOD) !== 0 && this.allowTrigger('step', 55)) {
      this.playBuffer('mango_step_wood', { gain: 0.42 * surfProf.gainMul, rate: surfProf.rateMul * jitterRate(0.07), pan });
    } else if ((mask & SFX_STEP_GRASS) !== 0 && this.allowTrigger('step', 55)) {
      this.playBuffer(surfProf.step, { gain: 0.36 * surfProf.gainMul, rate: surfProf.rateMul * jitterRate(0.07), pan });
    }

    if ((mask & SFX_SKID) !== 0 && this.allowTrigger('skid', 110)) {
      this.playBuffer('mango_skid', { gain: 0.52, rate: jitterRate(0.06), pan });
    }
    if ((mask & SFX_CLIMB) !== 0 && this.allowTrigger('climb', 95)) {
      this.playBuffer('mango_climb', { gain: 0.46, rate: jitterRate(0.06), pan });
    }

    if ((mask & SFX_WATER_SKIM) !== 0) {
      this.playFlourish('water_skim', pan);
    } else if ((mask & SFX_WATER_SPLASH) !== 0 && this.allowTrigger('splash', 90)) {
      this.playBuffer('water_splash', { gain: 0.62, rate: jitterRate(0.05), pan });
    }

    if (sfxCtx.bridgeCreak && this.allowTrigger('bridge_creak', 90)) {
      this.playBuffer('bridge_creak', { gain: 0.56, rate: jitterRate(0.06), pan });
    }
    if (sfxCtx.floatCrumble && this.allowTrigger('float_crumble', 90)) {
      this.playBuffer('float_crumble', { gain: 0.60, rate: jitterRate(0.05), pan });
    }
    if (sfxCtx.axeWhoosh && this.allowTrigger('axe_whoosh', 240)) {
      this.playBuffer('axe_whoosh', { gain: 0.54, rate: jitterRate(0.05), pan: evPan });
    }
    if (sfxCtx.flameErupt && this.allowTrigger('flame_erupt', 300)) {
      this.playBuffer('flame_erupt', { gain: 0.58, rate: jitterRate(0.05), pan: evPan });
    }
    if (sfxCtx.fishBreach && this.allowTrigger('fish_breach', 280)) {
      this.playBuffer('fish_breach', { gain: 0.52, rate: jitterRate(0.06), pan: evPan });
    }
    if ((micro & MICRO_FISH_DIVE) !== 0 && this.allowTrigger('fish_dive', 260)) {
      this.playBuffer('water_splash', { gain: 0.44, rate: 0.84 * jitterRate(0.04), pan: evPan });
    }
    if (sfxCtx.birdChirp && this.allowTrigger('bird_chirp', 900)) {
      this.playBuffer('bird_chirp', { gain: 0.42, rate: jitterRate(0.08), pan: evPan });
    }
    if (sfxCtx.spiderHop && this.allowTrigger('spider_hop', 260)) {
      this.playBuffer('spider_hop', { gain: 0.44, rate: jitterRate(0.06), pan: evPan });
    }
    if (sfxCtx.sawNear && !this.sawLoop && this.allowTrigger('saw_whir', 420)) {
      this.playBuffer('saw_whir', { gain: 0.30, rate: jitterRate(0.03), pan: evPan });
    }
    if ((micro & MICRO_LEDGE_VAULT) !== 0 && this.allowTrigger('ledge_vault', 140)) {
      this.playBuffer('mango_jump', { gain: 0.42, rate: 1.22, pan });
    }
    if ((micro & MICRO_VINE_MANTLE) !== 0) {
      this.playFlourish('vine_mantle', pan);
    }
    if ((micro & MICRO_CRUMBLE_SHAKE) !== 0) {
      this.playFlourish('crumble_shake', pan);
    }
    if ((micro & MICRO_TWIRL) !== 0) {
      this.playFlourish('twirl', pan);
    }
    if ((micro & MICRO_SECRET_STASH) !== 0) {
      this.playFlourish('secret_stash', evPan);
    }
    if ((micro & MICRO_LAVA_SEAR) !== 0 && this.allowTrigger('lava_sear', 280)) {
      this.playBuffer('flame_erupt', { gain: 0.68, rate: 0.85, pan });
    }
    if ((micro & MICRO_P_SWITCH_WARN) !== 0 && this.allowTrigger('p_switch_warn', 350)) {
      this.playBuffer('ui_click', { gain: 0.58, rate: 1.38, pan });
    }
    if ((micro & MICRO_GOAL_LOCKED) !== 0 && this.allowTrigger('goal_locked', 850)) {
      this.playBuffer('ui_click', { gain: 0.52, rate: 0.72, pan });
    }
    if ((micro & MICRO_DROWN_HURT) !== 0 && this.allowTrigger('drown_hurt', 450)) {
      this.playBuffer('water_splash', { gain: 0.72, rate: 0.78, pan });
    }
    if ((mask & SFX_BRIDGE_CRUMBLE) !== 0 && this.allowTrigger('bridge_crumble', 80)) {
      this.playBuffer('bridge_crumble', { gain: 0.64, rate: jitterRate(0.06), pan });
    }

    if ((mask & SFX_COIN) !== 0) {
      const nowMs = typeof performance !== 'undefined' ? performance.now() : Date.now();
      if (nowMs - this.lastCoinPickupMs > COIN_COMBO_RESET_MS) this.coinComboStep = 0;
      const step = this.coinComboStep;
      const semis = computeCoinComboSemitones(step);
      this.coinComboStep = Math.min(COIN_COMBO_SEMITONES.length - 1, step + 1);
      this.lastCoinPickupMs = nowMs;
      const rate = Math.pow(2, semis / 12) * jitterRate(0.01);
      const gain = clamp(0.62 + step * 0.012, 0.62, 0.72);
      this.playBuffer('coin_pickup', { gain, rate, pan });
      if (step >= 5) {
        const baseHz = 880 * Math.pow(2, (semis + 3) / 12);
        this.playToneBurst([baseHz, baseHz * 1.5], 0.025, 0.16, 0.052, 'sine', pan);
      }
    }

    if ((mask & SFX_STOMP) !== 0 && this.allowTrigger('stomp', 45)) {
      const step = clamp((sfxCtx.stompCombo ?? 1) - 1, 0, 7);
      this.playBuffer('stomp_bounce', { gain: 0.76, rate: Math.pow(2, step / 12) * jitterRate(0.02), pan });
      if (step >= 1) {
        this.playBuffer('mango_voice_hop', { gain: 0.46, rate: 1.02 + step * 0.05, pan, delay: 0.02 });
      }
    }

    if ((mask & SFX_BOUNCE_HIGH) !== 0) {
      this.playBuffer('bouncepad_high', { gain: 0.68, rate: jitterRate(0.04), pan });
      this.playBuffer('mango_voice_hop', { gain: 0.44, rate: 1.16, pan, delay: 0.04 });
    } else if ((mask & SFX_BOUNCE_SMALL) !== 0) {
      this.playBuffer('bouncepad_small', { gain: 0.64, rate: jitterRate(0.04), pan });
    } else if ((mask & SFX_BOUNCE) !== 0) {
      this.playBuffer('bouncepad_medium', { gain: 0.68, rate: jitterRate(0.04), pan });
      this.playBuffer('mango_voice_hop', { gain: 0.44, rate: 1.1, pan, delay: 0.04 });
    }
    if ((mask & SFX_SUPER_BOOST) !== 0) this.playFlourish('super_boost', pan);

    if ((mask & SFX_GROUND_POUND) !== 0 && this.allowTrigger('ground_pound', 90)) {
      this.playBuffer('ground_pound', { gain: 0.82, rate: jitterRate(0.04), pan });
      this.synthGroundPoundSub(pan);
    }
    if ((mask & SFX_HURT) !== 0 && this.allowTrigger('hurt', 120)) {
      this.playBuffer('mango_hurt', { gain: 0.78, rate: jitterRate(0.04), pan });
      this.playBuffer('mango_voice_ouch', { gain: 0.58, rate: jitterRate(0.05), pan, delay: 0.025 });
    }
    if ((mask & SFX_CHECKPOINT) !== 0 && this.allowTrigger('checkpoint', 250)) {
      this.playBuffer('checkpoint_flag', { gain: 0.78, rate: 1.0, pan });
      this.playBuffer('mango_voice_yay', { gain: 0.48, rate: 1.03, pan, delay: 0.08 });
    }
    if ((mask & SFX_STAR) !== 0) {
      this.playBuffer('star_pickup', { gain: 0.76, rate: jitterRate(0.02), pan });
      this.playBuffer('mango_voice_yay', { gain: 0.44, rate: jitterRate(0.04), pan, delay: 0.06 });
    }
    if ((mask & SFX_WONDER_COIN) !== 0) {
      const maxTier = Math.max(1, Math.min(3, Math.round(sfxCtx.totalWonderCoins || 3)));
      const tier = clamp(Math.round(sfxCtx.wonderCoins || 1), 1, maxTier);
      const rates = [1.04, 1.12, 1.22];
      const chords: readonly (readonly number[])[] = [
        [523.25, 659.25, 783.99, 1046.5],
        [587.33, 739.99, 880.0, 1174.66, 1318.51],
        [659.25, 830.61, 987.77, 1318.51, 1479.98, 1661.22],
      ];
      if (tier >= maxTier) this.duckMusic(0.58, 0.58, 0.45);
      this.playBuffer('star_pickup', { gain: 0.42, rate: rates[tier - 1] ?? 1.04, pan, delay: 0.04 });
      this.playToneBurst(chords[tier - 1] ?? chords[0], 0.042, 0.24, 0.09, 'sine', pan);
    }
    if ((mask & SFX_WONDER_BLOOM) !== 0) {
      this.playFlourish('wonder_bloom', pan);
    }
    if ((micro & MICRO_KEY_PICKUP) !== 0 && this.allowTrigger('key_pickup', 120)) {
      this.playBuffer('star_pickup', { gain: 0.74, rate: 1.18, pan });
    }
    if ((micro & MICRO_P_SWITCH_PRESS) !== 0 && this.allowTrigger('p_switch_press', 120)) {
      this.playBuffer('checkpoint_flag', { gain: 0.72, rate: 1.10, pan });
    }
    if ((mask & SFX_KEY_SWITCH) !== 0 && (micro & (MICRO_KEY_PICKUP | MICRO_P_SWITCH_PRESS)) === 0) {
      this.playFlourish('key_switch', pan);
    }
    if ((mask & SFX_EXTRA_LIFE) !== 0) {
      this.duckMusic(0.32, 1.05, 0.5);
      this.playBuffer('extra_life', { gain: 0.64, rate: 1.0 });
      this.playBuffer('mango_voice_yay', { gain: 0.42, rate: 1.06, delay: 0.16 });
    }
    if ((mask & SFX_GOAL_WIN) !== 0 && this.allowTrigger('win', 400)) {
      this.duckMusic(0.06, 2.7, 1.1, 0.025);
      this.playBuffer('last_star_win', { gain: 0.78, rate: 1.0 });
      this.synthWinFanfareShimmer();
      this.playBuffer('mango_voice_yay', { gain: 0.4, rate: 1.04, delay: 0.44 });
    }
    if ((mask & SFX_GAME_OVER) !== 0) {
      this.duckMusic(0.08, 2.2, 0.9);
      this.playBuffer('game_over', { gain: 0.78, rate: 1.0 });
    }
  }

  private fadeOutAndClearMusic(fadeSec: number): void {
    const oldStems = this.activeStems;
    const oldAmb = this.activeAmbience;
    this.activeStems = [];
    this.activeAmbience = null;
    const ctx = this.ctx;
    if (!ctx || ctx.state === 'closed') return;
    const now = ctx.currentTime;
    const stopAt = now + Math.max(0.05, fadeSec) + 0.04;
    const stopItem = (item: { src: AudioBufferSourceNode; gain: GainNode }) => {
      try {
        item.gain.gain.cancelScheduledValues(now);
        item.gain.gain.setValueAtTime(Math.max(0.0001, item.gain.gain.value || 0.5), now);
        item.gain.gain.linearRampToValueAtTime(0.0001, now + Math.max(0.04, fadeSec));
        item.src.stop(stopAt);
      } catch {}
    };
    for (const item of oldStems) stopItem(item);
    if (oldAmb) stopItem(oldAmb);
    setTimeout(() => {
      for (const item of oldStems) {
        try { item.src.disconnect(); item.gain.disconnect(); } catch {}
      }
      if (oldAmb) {
        try { oldAmb.src.disconnect(); oldAmb.gain.disconnect(); } catch {}
      }
    }, Math.round((Math.max(0.05, fadeSec) + 0.08) * 1000));
  }

  stopMusicForEdit(fadeSec = 0.25): void {
    this.fadeOutAndClearMusic(fadeSec);
    this.stopProximityLoops();
    this.activeBiome = -1;
    this.loadingBiome = -1;
  }

  private stopMusic(): void {
    for (const item of this.activeStems) {
      try {
        item.src.stop();
        item.src.disconnect();
        item.gain.disconnect();
      } catch {}
    }
    this.activeStems = [];
    if (this.activeAmbience) {
      try {
        this.activeAmbience.src.stop();
        this.activeAmbience.src.disconnect();
        this.activeAmbience.gain.disconnect();
      } catch {}
      this.activeAmbience = null;
    }
  }

  dispose(): void {
    this.disposed = true;
    if (this.handleVisibility && typeof document !== 'undefined' && typeof document.removeEventListener === 'function') {
      document.removeEventListener('visibilitychange', this.handleVisibility);
      this.handleVisibility = null;
    }
    if (this.handleStorage && typeof window !== 'undefined' && typeof window.removeEventListener === 'function') {
      window.removeEventListener('storage', this.handleStorage);
      this.handleStorage = null;
    }
    this.onMuteChange = null;
    this.stopMusic();
    this.stopProximityLoops();
    for (let i = 0; i < this.pannerBank.length; i += 1) {
      try { this.pannerBank[i]?.disconnect(); } catch {}
    }
    this.pannerBank = [];
    this.musicCache.clear();
    this.musicBiomeLru.length = 0;
    this.sfxBuffers.clear();
    void this.duckRestoreAt;
    void this.limiter;
    void this.compressor;
    this.limiter = null;
    this.compressor = null;
    this.masterGain = null;
    this.musicFilter = null;
    this.musicShimmer = null;
    this.musicDuck = null;
    this.musicGain = null;
    this.sfxGain = null;
    this.ambienceGain = null;
    this.noiseBuffer = null;
    if (this.ctx) {
      if (this.handleStateChange && typeof this.ctx.removeEventListener === 'function') {
        this.ctx.removeEventListener('statechange', this.handleStateChange);
      }
      void this.ctx.close().catch(() => {});
      this.ctx = null;
    }
    this.handleStateChange = null;
    this.pendingAutoBiome = -1;
    this.resumeInFlight = false;
    this.unlocked = false;
  }
}
