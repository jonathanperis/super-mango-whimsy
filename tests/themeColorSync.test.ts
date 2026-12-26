import { describe, expect, test } from 'bun:test';
import fs from 'node:fs';
import path from 'node:path';
import {
  computeEffectiveSkyTopHex,
  createThemeColorSync,
  normalizeHex6,
  type LinearRgbTuple,
} from '../src/ui/themeColorSync';

const ROOT = path.resolve(import.meta.dir, '..');

function hexToLinear(hex: string): LinearRgbTuple {
  const n = normalizeHex6(hex);
  if (!n) throw new Error(`Invalid hex: ${hex}`);
  const toLin = (byte: number): number => {
    const c = byte / 255;
    return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
  };
  return [
    toLin(parseInt(n.slice(1, 3), 16)),
    toLin(parseInt(n.slice(3, 5), 16)),
    toLin(parseInt(n.slice(5, 7), 16)),
  ];
}

function lerpRgb(a: LinearRgbTuple, b: LinearRgbTuple, t: number): LinearRgbTuple {
  return [
    a[0] + (b[0] - a[0]) * t,
    a[1] + (b[1] - a[1]) * t,
    a[2] + (b[2] - a[2]) * t,
  ];
}

function maxChannelDiff(a: string, b: string): number {
  const diff = (off: number) =>
    Math.abs(parseInt(a.slice(off, off + 2), 16) - parseInt(b.slice(off, off + 2), 16));
  return Math.max(diff(1), diff(3), diff(5));
}

interface MockMeta {
  tagName: string;
  attrs: Record<string, string>;
  setAttribute: (k: string, v: string) => void;
  getAttribute: (k: string) => string | null;
}

function createMockDoc(withMeta = true): {
  doc: Document;
  metaWrites: string[];
  getMetaContent: () => string | null;
  getRootBg: () => string;
  getBodyBg: () => string;
} {
  const metaWrites: string[] = [];
  let metaEl: MockMeta | null = withMeta
    ? {
        tagName: 'META',
        attrs: { id: 'meta-theme-color', name: 'theme-color', content: '#1c88eb' },
        setAttribute(k, v) {
          this.attrs[k] = v;
          if (k === 'content') metaWrites.push(v);
        },
        getAttribute(k) {
          return this.attrs[k] ?? null;
        },
      }
    : null;

  const docEl = { style: { backgroundColor: '' } };
  const bodyEl = { style: { backgroundColor: '' } };
  const headEl = {
    appendChild(node: MockMeta) {
      metaEl = node;
      return node;
    },
  };

  const doc = {
    documentElement: docEl,
    body: bodyEl,
    head: headEl,
    getElementById: (id: string) => (id === 'meta-theme-color' ? metaEl : null),
    querySelector: (sel: string) => (sel === 'meta[name="theme-color"]' ? metaEl : null),
    createElement: (tag: string): MockMeta => ({
      tagName: tag.toUpperCase(),
      attrs: {},
      setAttribute(k, v) {
        this.attrs[k] = v;
        if (k === 'content') metaWrites.push(v);
      },
      getAttribute(k) {
        return this.attrs[k] ?? null;
      },
    }),
  } as unknown as Document;

  return {
    doc,
    metaWrites,
    getMetaContent: () => metaEl?.getAttribute('content') ?? null,
    getRootBg: () => docEl.style.backgroundColor,
    getBodyBg: () => bodyEl.style.backgroundColor,
  };
}

describe('normalizeHex6', () => {
  test('accepts #rgb and #rrggbb case-insensitively and rejects malformed input', () => {
    expect(normalizeHex6('#2576D6')).toBe('#2576d6');
    expect(normalizeHex6('  #AbC  ')).toBe('#aabbcc');
    expect(normalizeHex6('#05081E')).toBe('#05081e');
    expect(normalizeHex6('2576d6')).toBeNull();
    expect(normalizeHex6('#12345')).toBeNull();
    expect(normalizeHex6('#gggggg')).toBeNull();
    expect(normalizeHex6('')).toBeNull();
  });
});

describe('computeEffectiveSkyTopHex', () => {
  const zero: LinearRgbTuple = [0, 0, 0];
  const wonderZenith = hexToLinear('#05081E');

  test('matches exact zenith hex across all 5 lighting presets', () => {
    const presets: Array<[string, string]> = [
      ['sunny', '#2576d6'],
      ['misty_dawn', '#36529a'],
      ['golden_hour', '#1c3b78'],
      ['twilight_dusk', '#18205c'],
      ['alpenglow_sunset', '#16164a'],
    ];
    for (const [, hex] of presets) {
      expect(
        computeEffectiveSkyTopHex({
          zenithLinear: hexToLinear(hex),
          biomeId: 'sunpetal_meadow',
          biomeSkyMix: 0,
          biomeZenithLinear: zero,
          sunDiskStrength: 0,
          wonderMix: 0,
        }),
      ).toBe(hex);
    }
  });

  test('produces distinct sky-top colors across all 7 biomes', () => {
    const sunnyLin = hexToLinear('#2576D6');
    const biomes: Record<string, string> = {
      sunpetal_meadow: computeEffectiveSkyTopHex({
        zenithLinear: sunnyLin,
        biomeId: 'sunpetal_meadow',
        biomeSkyMix: 0,
        biomeZenithLinear: zero,
        sunDiskStrength: 0,
        wonderMix: 0,
      }),
      canopy_glade: computeEffectiveSkyTopHex({
        zenithLinear: hexToLinear('#36529A'),
        biomeId: 'canopy_glade',
        biomeSkyMix: 0,
        biomeZenithLinear: zero,
        sunDiskStrength: 0,
        wonderMix: 0,
      }),
      magma_basalt: computeEffectiveSkyTopHex({
        zenithLinear: hexToLinear('#16164A'),
        biomeId: 'magma_basalt',
        biomeSkyMix: 0.58,
        biomeZenithLinear: hexToLinear('#2C1928'),
        sunDiskStrength: 0,
        wonderMix: 0,
      }),
      cloudspire_skyway: computeEffectiveSkyTopHex({
        zenithLinear: sunnyLin,
        biomeId: 'cloudspire_skyway',
        biomeSkyMix: 0,
        biomeZenithLinear: zero,
        sunDiskStrength: 1.0,
        wonderMix: 0,
      }),
      obsidian_keep: computeEffectiveSkyTopHex({
        zenithLinear: sunnyLin,
        biomeId: 'obsidian_keep',
        biomeSkyMix: 0.62,
        biomeZenithLinear: hexToLinear('#13163A'),
        sunDiskStrength: 0,
        wonderMix: 0,
      }),
      frostbite_glacier: computeEffectiveSkyTopHex({
        zenithLinear: sunnyLin,
        biomeId: 'frostbite_glacier',
        biomeSkyMix: 0.46,
        biomeZenithLinear: hexToLinear('#1A4E98'),
        sunDiskStrength: 0,
        wonderMix: 0,
      }),
      starlight_whimsy: computeEffectiveSkyTopHex({
        zenithLinear: hexToLinear('#18205C'),
        biomeId: 'starlight_whimsy',
        biomeSkyMix: 0.98,
        biomeZenithLinear: hexToLinear('#070926'),
        sunDiskStrength: 0,
        wonderMix: 0,
      }),
    };

    expect(biomes.sunpetal_meadow).toBe('#2576d6');
    expect(biomes.obsidian_keep).toBe('#13163a');
    expect(maxChannelDiff(biomes.starlight_whimsy, '#070926')).toBeLessThanOrEqual(4);
    expect(biomes.magma_basalt).not.toBe(biomes.sunpetal_meadow);
    expect(biomes.cloudspire_skyway).not.toBe(biomes.sunpetal_meadow);
    expect(new Set(Object.values(biomes)).size).toBe(7);
  });

  test('shifts Sunny, Cloudspire, and Obsidian Keep cleanly to Whimsy midnight (#05081e)', () => {
    const sunnyLin = hexToLinear('#2576D6');
    const mid = computeEffectiveSkyTopHex({
      zenithLinear: lerpRgb(sunnyLin, wonderZenith, 0.5),
      biomeId: 'sunpetal_meadow',
      biomeSkyMix: 0,
      biomeZenithLinear: zero,
      sunDiskStrength: 0,
      wonderMix: 0.5,
    });
    expect(mid).not.toBe('#2576d6');
    expect(mid).not.toBe('#05081e');

    expect(
      computeEffectiveSkyTopHex({
        zenithLinear: lerpRgb(sunnyLin, wonderZenith, 1.0),
        biomeId: 'sunpetal_meadow',
        biomeSkyMix: 0,
        biomeZenithLinear: zero,
        sunDiskStrength: 0,
        wonderMix: 1.0,
      }),
    ).toBe('#05081e');

    const cloudFull = computeEffectiveSkyTopHex({
      zenithLinear: lerpRgb(sunnyLin, wonderZenith, 1.0),
      biomeId: 'cloudspire_skyway',
      biomeSkyMix: 0,
      biomeZenithLinear: zero,
      sunDiskStrength: 1.0,
      wonderMix: 1.0,
    });
    // Cloudspire GLSL keeps 0.94 * (1 - 0.94) = 5.64% cerulean sky mix even at wonderMix = 1.0
    // (0.01298 -> 0.0551 linear blue = 0x42 vs 0x1e, max channel diff 36)
    expect(maxChannelDiff(cloudFull, '#05081e')).toBe(36);

    expect(
      computeEffectiveSkyTopHex({
        zenithLinear: lerpRgb(sunnyLin, wonderZenith, 1.0),
        biomeId: 'obsidian_keep',
        biomeSkyMix: 0.62,
        biomeZenithLinear: hexToLinear('#13163A'),
        sunDiskStrength: 0,
        wonderMix: 1.0,
      }),
    ).toBe('#05081e');
  });

  test('honors custom skyTop override even on obsidian_keep', () => {
    expect(
      computeEffectiveSkyTopHex({
        zenithLinear: hexToLinear('#442266'),
        biomeId: 'obsidian_keep',
        biomeSkyMix: 0,
        biomeZenithLinear: hexToLinear('#13163A'),
        sunDiskStrength: 0,
        wonderMix: 0,
        hasCustomSkyTop: true,
      }),
    ).toBe('#442266');
  });
});

describe('createThemeColorSync', () => {
  test('updates meta tag and document backgrounds, deduplicating identical hexes', () => {
    const mock = createMockDoc(true);
    const syncer = createThemeColorSync({ doc: mock.doc, initialHex: '#1c88eb' });

    expect(syncer.sync('#1C88EB', { force: true })).toBe(false);
    expect(mock.metaWrites).toHaveLength(0);

    expect(syncer.sync('#2576D6', { force: true, nowMs: 100 })).toBe(true);
    expect(mock.getMetaContent()).toBe('#2576d6');
    expect(mock.getRootBg()).toBe('#2576d6');
    expect(mock.getBodyBg()).toBe('#2576d6');
    expect(syncer.getLastAppliedHex()).toBe('#2576d6');

    expect(syncer.sync('#2576d6', { force: false, nowMs: 500 })).toBe(false);
    expect(mock.metaWrites).toHaveLength(1);
    syncer.dispose();
  });

  test('creates meta tag when absent and ignores invalid hex strings', () => {
    const mock = createMockDoc(false);
    const syncer = createThemeColorSync({ doc: mock.doc });
    expect(syncer.sync('not-a-color', { force: true })).toBe(false);
    expect(syncer.sync('#13163a', { force: true, nowMs: 0 })).toBe(true);
    expect(mock.getMetaContent()).toBe('#13163a');
    syncer.dispose();
  });

  test('throttles rapid updates and flushes final resting color via trailing timer', async () => {
    const mock = createMockDoc(true);
    const syncer = createThemeColorSync({
      doc: mock.doc,
      minIntervalMs: 30,
      minChannelDelta: 6,
      initialHex: '#2576d6',
    });

    expect(syncer.sync('#1c55a8', { force: false, nowMs: 0 })).toBe(true);
    expect(syncer.sync('#143c7a', { force: false, nowMs: 10 })).toBe(false);
    expect(syncer.sync('#05081e', { force: false, nowMs: 20 })).toBe(false);
    expect(mock.metaWrites).toEqual(['#1c55a8']);

    await new Promise((r) => setTimeout(r, 50));
    expect(mock.getMetaContent()).toBe('#05081e');
    expect(mock.metaWrites).toEqual(['#1c55a8', '#05081e']);
    syncer.dispose();
  });

  test('force cancels pending trailing write and dispose prevents late writes', async () => {
    const mock = createMockDoc(true);
    const syncer = createThemeColorSync({ doc: mock.doc, minIntervalMs: 40 });

    expect(syncer.sync('#2576d6', { force: false, nowMs: 0 })).toBe(true);
    expect(syncer.sync('#111122', { force: false, nowMs: 10 })).toBe(false);
    expect(syncer.sync('#13163a', { force: true, nowMs: 15 })).toBe(true);

    await new Promise((r) => setTimeout(r, 60));
    expect(mock.getMetaContent()).toBe('#13163a');

    expect(syncer.sync('#05081e', { force: false, nowMs: 25 })).toBe(false);
    syncer.dispose();
    await new Promise((r) => setTimeout(r, 60));
    expect(mock.getMetaContent()).toBe('#13163a');
  });
});

describe('static HTML theme-color contract', () => {
  test('main index.html exposes id="meta-theme-color" while editor and about stay dark', () => {
    const gameHtml = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
    const editorHtml = fs.readFileSync(path.join(ROOT, 'editor/index.html'), 'utf8');
    const aboutHtml = fs.readFileSync(path.join(ROOT, 'about/index.html'), 'utf8');

    expect(gameHtml).toContain('<meta name="theme-color" content="#1c88eb" id="meta-theme-color" />');
    expect(editorHtml).toContain('<meta name="theme-color" content="#0d131f" />');
    expect(aboutHtml).toContain('<meta name="theme-color" content="#0d131f" />');
  });
});
