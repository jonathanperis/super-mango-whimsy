/**
 * Dynamic browser chrome theme-color synchronization matching the active
 * diorama sky zenith across biomes, lighting presets, custom atmosphere
 * overrides, and Whimsy mode transitions.
 */

export type LinearRgbTuple = readonly [number, number, number];

export interface SkyTopColorInput {
  zenithLinear: LinearRgbTuple;
  biomeId?: string;
  biomeSkyMix: number;
  biomeZenithLinear: LinearRgbTuple;
  sunDiskStrength: number;
  wonderMix: number;
  hasCustomSkyTop?: boolean;
}

export interface ThemeColorSyncOptions {
  doc?: Document;
  minIntervalMs?: number;
  minChannelDelta?: number;
  initialHex?: string;
}

export interface ThemeColorSyncHandle {
  sync: (hex: string, options?: { force?: boolean; nowMs?: number }) => boolean;
  getLastAppliedHex: () => string | null;
  dispose: () => void;
}

function clamp01(v: number): number {
  if (!Number.isFinite(v)) return 0;
  return v <= 0 ? 0 : v >= 1 ? 1 : v;
}

function srgbChannelToLinear(c: number): number {
  const x = clamp01(c);
  return x <= 0.04045 ? x / 12.92 : Math.pow((x + 0.055) / 1.055, 2.4);
}

function linearChannelToSrgbByte(c: number): number {
  const x = clamp01(c);
  const s = x <= 0.0031308 ? x * 12.92 : 1.055 * Math.pow(x, 1 / 2.4) - 0.055;
  return Math.max(0, Math.min(255, Math.round(clamp01(s) * 255)));
}

function byteToHex2(n: number): string {
  return n.toString(16).padStart(2, '0');
}

function hex6ToBytes(hex: string): [number, number, number] {
  return [
    parseInt(hex.slice(1, 3), 16),
    parseInt(hex.slice(3, 5), 16),
    parseInt(hex.slice(5, 7), 16),
  ];
}

function maxChannelDiff(a: string, b: string): number {
  const [ar, ag, ab] = hex6ToBytes(a);
  const [br, bg, bb] = hex6ToBytes(b);
  return Math.max(Math.abs(ar - br), Math.abs(ag - bg), Math.abs(ab - bb));
}

// Mirrors wonderPalette.zenith ('#05081E') and Cloudspire skyTarget top (0.045, 0.25, 0.76) in linear RGB.
const WONDER_ZENITH_LINEAR: LinearRgbTuple = [
  srgbChannelToLinear(0x05 / 255),
  srgbChannelToLinear(0x08 / 255),
  srgbChannelToLinear(0x1e / 255),
];
const CLOUDSPIRE_CERULEAN_TOP_LINEAR: LinearRgbTuple = [0.045, 0.25, 0.76];

/**
 * Normalizes `#rgb` or `#rrggbb` into canonical lowercase `#rrggbb`, or null.
 */
export function normalizeHex6(color: string): string | null {
  if (typeof color !== 'string') return null;
  const trimmed = color.trim();
  const m6 = /^#([0-9a-fA-F]{6})$/.exec(trimmed);
  if (m6) return `#${m6[1].toLowerCase()}`;
  const m3 = /^#([0-9a-fA-F]{3})$/.exec(trimmed);
  if (m3) {
    const [r, g, b] = m3[1].toLowerCase();
    return `#${r}${r}${g}${g}${b}${b}`;
  }
  return null;
}

/**
 * Mirrors the zenith fragment blend in `src/render/dioramaScene.ts` (linear RGB
 * lerp followed by IEC 61966-2-1 sRGB encoding) to match the rendered sky top.
 */
export function computeEffectiveSkyTopHex(params: SkyTopColorInput): string {
  const w = clamp01(params.wonderMix);
  let r: number;
  let g: number;
  let b: number;

  if (params.biomeId === 'obsidian_keep' && !params.hasCustomSkyTop) {
    r = params.biomeZenithLinear[0] + (WONDER_ZENITH_LINEAR[0] - params.biomeZenithLinear[0]) * w;
    g = params.biomeZenithLinear[1] + (WONDER_ZENITH_LINEAR[1] - params.biomeZenithLinear[1]) * w;
    b = params.biomeZenithLinear[2] + (WONDER_ZENITH_LINEAR[2] - params.biomeZenithLinear[2]) * w;
  } else {
    r = params.zenithLinear[0];
    g = params.zenithLinear[1];
    b = params.zenithLinear[2];

    if (params.biomeSkyMix > 0.002) {
      const bm = clamp01(params.biomeSkyMix * (1.0 - w * 0.90));
      r += (params.biomeZenithLinear[0] - r) * bm;
      g += (params.biomeZenithLinear[1] - g) * bm;
      b += (params.biomeZenithLinear[2] - b) * bm;
    }

    if (params.sunDiskStrength > 0.002) {
      const cm = clamp01(params.sunDiskStrength * 0.94 * (1.0 - w * 0.94));
      r += (CLOUDSPIRE_CERULEAN_TOP_LINEAR[0] - r) * cm;
      g += (CLOUDSPIRE_CERULEAN_TOP_LINEAR[1] - g) * cm;
      b += (CLOUDSPIRE_CERULEAN_TOP_LINEAR[2] - b) * cm;
    }
  }

  return `#${byteToHex2(linearChannelToSrgbByte(r))}${byteToHex2(linearChannelToSrgbByte(g))}${byteToHex2(linearChannelToSrgbByte(b))}`;
}

function getOrCreateMetaThemeEl(doc: Document): HTMLMetaElement | null {
  const byId = doc.getElementById('meta-theme-color');
  if (byId && byId.tagName.toUpperCase() === 'META') {
    return byId as HTMLMetaElement;
  }
  const byQuery = doc.querySelector?.('meta[name="theme-color"]');
  if (byQuery) {
    return byQuery as HTMLMetaElement;
  }
  if (!doc.head || typeof doc.createElement !== 'function') {
    return null;
  }
  const meta = doc.createElement('meta');
  meta.setAttribute('name', 'theme-color');
  meta.setAttribute('id', 'meta-theme-color');
  doc.head.appendChild(meta);
  return meta;
}

/**
 * Throttled DOM writer for `<meta name="theme-color">` and safe-area root
 * backgrounds. Ensures smooth 800ms Whimsy transitions never hammer iOS
 * browser chrome while guaranteeing the final resting color always flushes.
 */
export function createThemeColorSync(opts: ThemeColorSyncOptions = {}): ThemeColorSyncHandle {
  const doc = opts.doc ?? (typeof document !== 'undefined' ? document : undefined);
  const minIntervalMs = opts.minIntervalMs ?? 120;
  const minChannelDelta = opts.minChannelDelta ?? 6;
  const metaEl = doc ? getOrCreateMetaThemeEl(doc) : null;

  let lastAppliedHex: string | null = opts.initialHex ? normalizeHex6(opts.initialHex) : null;
  let lastWriteMs = -Infinity;
  let pendingHex: string | null = null;
  let trailingTimer: ReturnType<typeof setTimeout> | null = null;
  let disposed = false;

  const clearPendingTimer = (): void => {
    if (trailingTimer !== null) {
      clearTimeout(trailingTimer);
      trailingTimer = null;
    }
  };

  const nowFallback = (): number =>
    typeof performance !== 'undefined' && typeof performance.now === 'function'
      ? performance.now()
      : Date.now();

  const applyHex = (hex: string, now: number): boolean => {
    clearPendingTimer();
    pendingHex = null;
    if (disposed || !doc) return false;
    metaEl?.setAttribute('content', hex);
    if (doc.documentElement?.style) {
      doc.documentElement.style.backgroundColor = hex;
    }
    if (doc.body?.style) {
      doc.body.style.backgroundColor = hex;
    }
    lastAppliedHex = hex;
    lastWriteMs = now;
    return true;
  };

  const scheduleTrailing = (delayMs: number): void => {
    if (trailingTimer !== null || disposed) return;
    trailingTimer = setTimeout(() => {
      trailingTimer = null;
      if (disposed || !pendingHex || pendingHex === lastAppliedHex) {
        pendingHex = null;
        return;
      }
      applyHex(pendingHex, nowFallback());
    }, Math.max(0, Math.ceil(delayMs)));
  };

  let lastRawHex: string | null = null;
  const sync = (hex: string, options?: { force?: boolean; nowMs?: number }): boolean => {
    if (disposed || !doc) return false;
    const force = Boolean(options?.force);
    if (!force && hex === lastRawHex) return false;
    const norm = normalizeHex6(hex);
    if (!norm) return false;
    const now =
      options && typeof options.nowMs === 'number' && Number.isFinite(options.nowMs)
        ? options.nowMs
        : nowFallback();

    if (norm === lastAppliedHex) {
      lastRawHex = hex;
      pendingHex = null;
      clearPendingTimer();
      return false;
    }

    if (force) {
      const applied = applyHex(norm, now);
      if (applied) lastRawHex = hex;
      return applied;
    }

    const elapsed = now - lastWriteMs;
    if (lastWriteMs !== -Infinity && elapsed >= 0 && elapsed < minIntervalMs) {
      pendingHex = norm;
      scheduleTrailing(minIntervalMs - elapsed);
      return false;
    }

    if (
      lastAppliedHex !== null &&
      lastWriteMs !== -Infinity &&
      elapsed >= 0 &&
      elapsed < minIntervalMs * 2.5 &&
      maxChannelDiff(norm, lastAppliedHex) < minChannelDelta
    ) {
      pendingHex = norm;
      scheduleTrailing(minIntervalMs);
      return false;
    }

    const applied = applyHex(norm, now);
    if (applied) lastRawHex = hex;
    return applied;
  };

  const dispose = (): void => {
    disposed = true;
    pendingHex = null;
    clearPendingTimer();
  };

  return {
    sync,
    getLastAppliedHex: () => lastAppliedHex,
    dispose,
  };
}
