// Pure WebAudio MP3 manager for the Blood Wasm32 web build (zero Three.js dependencies).
// Lazy-loads audio only after the first user gesture so initial World 1 payload stays ultra-lean.

const SFX_JUMP = 1;
const SFX_COIN = 2;
const SFX_STOMP = 4;
const SFX_BOUNCE = 8;
const SFX_HURT = 16;
const SFX_CHECKPOINT = 32;
const SFX_STAR = 64;
const SFX_GOAL_WIN = 128;
const SFX_GROUND_POUND = 256;
const SFX_GAME_OVER = 512;
const SFX_UI_CLICK = 1024;

const SFX_FILES: ReadonlyArray<readonly [number, string, number]> = [
  [SFX_JUMP, './audio/mango_jump.mp3', 0.55],
  [SFX_COIN, './audio/coin_pickup.mp3', 0.65],
  [SFX_STOMP, './audio/stomp_bounce.mp3', 0.75],
  [SFX_BOUNCE, './audio/bouncepad_medium.mp3', 0.7],
  [SFX_HURT, './audio/mango_hurt.mp3', 0.75],
  [SFX_CHECKPOINT, './audio/checkpoint_flag.mp3', 0.75],
  [SFX_STAR, './audio/star_pickup.mp3', 0.8],
  [SFX_GOAL_WIN, './audio/last_star_win.mp3', 0.85],
  [SFX_GROUND_POUND, './audio/ground_pound.mp3', 0.8],
  [SFX_GAME_OVER, './audio/game_over.mp3', 0.8],
  [SFX_UI_CLICK, './audio/ui_click.mp3', 0.45],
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

export class BloodWebAudio {
  private basePath: string;
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private musicGain: GainNode | null = null;
  private sfxGain: GainNode | null = null;
  private ambienceGain: GainNode | null = null;
  private sfxBuffers = new Map<number, AudioBuffer>();
  private musicCache = new Map<string, AudioBuffer>();
  private activeMusic: Array<{ src: AudioBufferSourceNode; gain: GainNode }> = [];
  private activeBiome = -1;
  private muted = false;
  private stageClearDucked = false;
  private volumes: Record<AudioVolumeChannel, number> = {
    master: 0.72,
    music: 1.0,
    sfx: 1.0,
    ambience: 1.0,
  };
  private unlocked = false;
  private loadingBiome = -1;
  private biomeRetryAt = new Map<number, number>();
  private sfxLoading = false;

  constructor(basePath = './') {
    this.basePath = basePath;
  }

  unlock(biomeIdx: number): void {
    if (this.unlocked) {
      if (this.ctx?.state === 'suspended') {
        void this.ctx.resume().catch(() => {});
      }
      return;
    }
    try {
      const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AC) return;
      this.ctx = new AC();
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = this.muted ? 0 : this.volumes.master;
      this.masterGain.connect(this.ctx.destination);
      this.musicGain = this.ctx.createGain();
      this.musicGain.gain.value = this.volumes.music;
      this.musicGain.connect(this.masterGain);
      this.sfxGain = this.ctx.createGain();
      this.sfxGain.gain.value = this.volumes.sfx;
      this.sfxGain.connect(this.masterGain);
      this.ambienceGain = this.ctx.createGain();
      this.ambienceGain.gain.value = this.volumes.ambience;
      this.ambienceGain.connect(this.masterGain);
      this.unlocked = true;
      void this.preloadSfx();
      void this.setBiome(biomeIdx);
    } catch {
      // Ignore autoplay errors until next gesture
    }
  }

  isMuted(): boolean {
    return this.muted;
  }

  toggleMute(): boolean {
    this.muted = !this.muted;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(this.muted ? 0 : this.volumes.master, this.ctx.currentTime, 0.03);
    }
    return this.muted;
  }

  getVolumes(): Record<AudioVolumeChannel, number> {
    return { ...this.volumes };
  }

  setChannelVolume(channel: AudioVolumeChannel, vol: number): void {
    const fallback = channel === 'master' ? 0.72 : 1.0;
    const clamped = Number.isFinite(vol) ? Math.max(0, Math.min(1, vol)) : fallback;
    this.volumes[channel] = clamped;
    if (!this.ctx) return;
    if (channel === 'master' && this.masterGain) {
      this.masterGain.gain.setTargetAtTime(this.muted ? 0 : clamped, this.ctx.currentTime, 0.03);
    } else if (channel === 'music' && this.musicGain) {
      const target = this.stageClearDucked ? clamped * 0.28 : clamped;
      this.musicGain.gain.setTargetAtTime(target, this.ctx.currentTime, 0.03);
    } else if (channel === 'sfx' && this.sfxGain) {
      this.sfxGain.gain.setTargetAtTime(clamped, this.ctx.currentTime, 0.03);
    } else if (channel === 'ambience' && this.ambienceGain) {
      this.ambienceGain.gain.setTargetAtTime(clamped, this.ctx.currentTime, 0.03);
    }
  }

  setMasterVolume(vol: number): void {
    this.setChannelVolume('master', vol);
  }

  setPaused(paused: boolean): void {
    if (!this.ctx) return;
    if (paused && this.ctx.state === 'running') {
      void this.ctx.suspend().catch(() => {});
    } else if (!paused && this.ctx.state === 'suspended') {
      void this.ctx.resume().catch(() => {});
    }
  }

  private async fetchBuffer(url: string): Promise<AudioBuffer | null> {
    if (!this.ctx) return null;
    const resolved = url.startsWith('./') ? `${this.basePath}${url.slice(2)}` : `${this.basePath}${url}`;
    const hit = this.musicCache.get(resolved);
    if (hit) return hit;
    try {
      const res = await fetch(resolved);
      if (!res.ok) return null;
      const arr = await res.arrayBuffer();
      const buf = await this.ctx.decodeAudioData(arr);
      this.musicCache.set(resolved, buf);
      return buf;
    } catch {
      return null;
    }
  }

  private async preloadSfx(): Promise<void> {
    if (this.sfxLoading || !this.ctx) return;
    this.sfxLoading = true;
    await Promise.all(
      SFX_FILES.map(async ([bit, url]) => {
        const buf = await this.fetchBuffer(url);
        if (buf) this.sfxBuffers.set(bit, buf);
      }),
    );
  }

  async setBiome(biomeIdx: number): Promise<void> {
    const idx = Math.max(0, Math.min(6, biomeIdx | 0));
    if (!this.unlocked || !this.ctx || !this.masterGain) return;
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
      this.stopMusic();
      const startAt = this.ctx.currentTime + 0.05;
      stemBufs.forEach((buf, si) => {
        if (!buf || !this.ctx || !this.musicGain) return;
        const src = this.ctx.createBufferSource();
        src.buffer = buf;
        src.loop = true;
        const g = this.ctx.createGain();
        g.gain.value = si === 0 ? 0.55 : si === 1 ? 0.42 : 0.34;
        src.connect(g);
        g.connect(this.musicGain);
        src.start(startAt);
        this.activeMusic.push({ src, gain: g });
      });
      if (ambBuf && this.ambienceGain) {
        const src = this.ctx.createBufferSource();
        src.buffer = ambBuf;
        src.loop = true;
        const g = this.ctx.createGain();
        g.gain.value = 0.25;
        src.connect(g);
        g.connect(this.ambienceGain);
        src.start(startAt);
        this.activeMusic.push({ src, gain: g });
      }
      this.biomeRetryAt.delete(idx);
      this.activeBiome = idx;
    } finally {
      if (this.loadingBiome === idx) this.loadingBiome = -1;
    }
  }

  setStageClearDucked(ducked: boolean): void {
    this.stageClearDucked = Boolean(ducked);
    if (!this.musicGain || !this.ctx) return;
    const target = this.stageClearDucked ? this.volumes.music * 0.28 : this.volumes.music;
    this.musicGain.gain.setTargetAtTime(target, this.ctx.currentTime, 0.22);
  }

  setWonderActive(wonder: boolean): void {
    const rate = wonder ? 1.12 : 1.0;
    for (const item of this.activeMusic) {
      try {
        item.src.playbackRate.setTargetAtTime(rate, this.ctx?.currentTime ?? 0, 0.08);
      } catch {
        // Ignore stopped sources
      }
    }
  }

  playSfxMask(mask: number): void {
    if (!mask || this.muted || !this.ctx || !this.sfxGain || this.ctx.state !== 'running') return;
    for (const [bit, , vol] of SFX_FILES) {
      if ((mask & bit) === 0) continue;
      const buf = this.sfxBuffers.get(bit);
      if (!buf) continue;
      const src = this.ctx.createBufferSource();
      src.buffer = buf;
      const g = this.ctx.createGain();
      g.gain.value = vol;
      src.connect(g);
      g.connect(this.sfxGain);
      src.start();
    }
  }

  private stopMusic(): void {
    for (const item of this.activeMusic) {
      try {
        item.src.stop();
        item.src.disconnect();
        item.gain.disconnect();
      } catch {
        // Ignore already-stopped nodes
      }
    }
    this.activeMusic = [];
  }

  dispose(): void {
    this.stopMusic();
    if (this.ctx) {
      void this.ctx.close().catch(() => {});
      this.ctx = null;
    }
    this.unlocked = false;
  }
}
