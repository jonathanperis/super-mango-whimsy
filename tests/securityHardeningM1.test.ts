import { afterEach, describe, expect, test } from 'bun:test';
import fs from 'node:fs';
import path from 'node:path';
import { escapeHtml } from '../src/core/htmlEscape';
import { loadCustomPrefabs } from '../src/editor/customPrefabs';
import { importCustomPrefabJson } from '../src/editor/customPrefabsUi';
import {
  createBlankLevel,
  decodeLevelShareCode,
  decodeLevelShareCodeSync,
  encodeLevelShareCodeSync,
  normalizeLevelData,
} from '../src/level/codec';
import {
  MAX_LEVEL_ENCODED_BYTES,
  MAX_LEVEL_INFLATED_BYTES,
  bytesToBase64Url,
  sanitizeSafeId,
  validateThumbnailDataUrl,
} from '../src/level/codecShared';
import { MAX_FLUID_GAPS } from '../src/level/coordinates';
import { generateCreatorKey } from '../src/level/creatorAuth';
import type { PlatformBridge } from '../src/platform/bridge';

const ROOT = path.resolve(import.meta.dir, '..');

function makeMemoryBridge(): { bridge: PlatformBridge; data: Map<string, string> } {
  const data = new Map<string, string>();
  const bridge = {
    kind: 'web',
    isSteamBuild: false,
    isDesktop: false,
    allowExternalLinks: true,
    allowServiceWorker: true,
    readStorageSync: (k: string) => data.get(k) ?? null,
    writeStorageSync: (k: string, v: string) => {
      data.set(k, v);
    },
    removeStorageSync: (k: string) => {
      data.delete(k);
    },
  } as unknown as PlatformBridge;
  return { bridge, data };
}

async function deflateBytes(raw: Uint8Array): Promise<Uint8Array> {
  const cs = new CompressionStream('deflate-raw');
  const writer = cs.writable.getWriter();
  const writeDone = writer.write(raw as unknown as BufferSource).then(() => writer.close());
  const [buf] = await Promise.all([new Response(cs.readable).arrayBuffer(), writeDone]);
  return new Uint8Array(buf);
}

describe('Milestone 1 Security, Codec Caps, Cloud & Workshop Hardening', () => {
  const origCrypto = globalThis.crypto;

  afterEach(() => {
    if (origCrypto) {
      Object.defineProperty(globalThis, 'crypto', {
        value: origCrypto,
        configurable: true,
        writable: true,
      });
    }
  });

  test('escapeHtml escapes all five HTML-significant characters', () => {
    expect(escapeHtml(`<img src=x onerror="alert('x&y')">`)).toBe(
      '&lt;img src=x onerror=&quot;alert(&#39;x&amp;y&#39;)&quot;&gt;',
    );
  });

  test('customPrefabs sanitizes untrusted imports, blocks XSS fields, and rejects bad kinds', () => {
    const { bridge } = makeMemoryBridge();
    const evilJson = JSON.stringify({
      prefab: {
        id: '__proto__',
        name: `<img src=x onerror="alert(1)">`,
        widthPx: `<script>alert(1)</script>`,
        heightPx: '999999',
        accentColor: `red; background:url(javascript:1)`,
        thumbnailDataUrl: `javascript:alert(1)`,
        evilExtra: 'must-be-dropped',
        items: [
          { kind: 'not_a_real_entity', dx: 0, dy: 0, w: 16, h: 16, color: '#fff', data: {} },
          { kind: 'player_start', dx: 0, dy: 0, w: 16, h: 16, color: '#fff', data: {} },
          {
            kind: 'coin',
            dx: 12,
            dy: -24,
            w: 16,
            h: 16,
            color: 'url(evil)',
            data: { x: 12, y: -24, __proto__: { polluted: true } },
          },
        ],
      },
    });

    const imported = importCustomPrefabJson(evilJson, bridge);
    expect(imported).not.toBeNull();
    expect(imported!.widthPx).toBe(64);
    expect(imported!.heightPx).toBe(4000);
    expect(imported!.accentColor).toMatch(/^#[0-9a-fA-F]{3,8}$/);
    expect(imported!.entityCount).toBe(1);
    expect(imported!.items[0].kind).toBe('coin');
    expect(imported!.thumbnailDataUrl.startsWith('data:image/svg+xml;utf8,')).toBe(true);
    expect((imported as unknown as Record<string, unknown>).evilExtra).toBeUndefined();

    const loaded = loadCustomPrefabs(bridge);
    expect(loaded.length).toBe(1);
    expect(loaded[0].entityCount).toBe(1);
  });

  test('codec enforces zip-bomb stream abort, encoded caps, array caps, rail_index clamp, SMW1: URLs & safe IDs', async () => {
    // 1. Zip bomb exceeding MAX_LEVEL_INFLATED_BYTES (512 KB)
    const bombPlain = new Uint8Array(MAX_LEVEL_INFLATED_BYTES + 64 * 1024);
    bombPlain.fill(0x41);
    const bombCompressed = await deflateBytes(bombPlain);
    const bombCode = `smw1z.${bytesToBase64Url(bombCompressed)}`;
    expect(bombCompressed.byteLength).toBeLessThan(MAX_LEVEL_ENCODED_BYTES);
    await expect(decodeLevelShareCode(bombCode)).rejects.toThrow(/maximum uncompressed size/i);

    // 2. Oversized base64url encoded payload
    const tooBig = 'A'.repeat(Math.ceil((MAX_LEVEL_ENCODED_BYTES * 4) / 3) + 64);
    expect(() => decodeLevelShareCodeSync(`smw1.${tooBig}`)).toThrow(/maximum encoded size/i);

    // 3. Entity array caps + rail_index clamping + prototype-polluting ID
    const norm = normalizeLevelData({
      id: '__proto__',
      screen_count: 4,
      floor_gaps: Array.from({ length: 40 }, (_, i) => i * 40),
      coins: Array.from({ length: 800 }, (_, i) => ({ x: i % 1000, y: 120 })),
      rails: [{ layout: 'HORIZ', x: 100, y: 120, w: 4, h: 1 }],
      spike_blocks: [{ rail_index: 99, t_offset: 0, speed: 2 }],
      float_platforms: [{ mode: 'RAIL', x: 100, y: 120, tile_count: 3, rail_index: 77 }],
    });
    expect(norm.id).toBe('id___proto__');
    expect(norm.floor_gaps.length).toBe(MAX_FLUID_GAPS);
    expect(norm.coins.length).toBe(500);
    expect(norm.spike_blocks[0].rail_index).toBe(0);
    expect(norm.float_platforms[0].rail_index).toBe(0);
    expect(sanitizeSafeId('constructor', 'fallback', 80)).toBe('id_constructor');
    expect(sanitizeSafeId('prototype', 'fallback', 80)).toBe('id_prototype');

    // 4. SMW1: wrapped inside ?level= and #level=
    const stage = createBlankLevel({ id: 'smw_url_test', name: 'Wrapped' });
    const rawCode = encodeLevelShareCodeSync(stage);
    const decodedQ = decodeLevelShareCodeSync(`https://example.com/?level=${encodeURIComponent(`SMW1:${rawCode}`)}`);
    const decodedH = decodeLevelShareCodeSync(`https://example.com/#level=${encodeURIComponent(`SMW1:${rawCode}`)}`);
    expect(decodedQ.name).toBe('Wrapped');
    expect(decodedH.name).toBe('Wrapped');

    // 5. thumbnailDataUrl validation
    expect(validateThumbnailDataUrl('data:image/svg+xml;utf8,<svg/>')).toBeUndefined();
    expect(validateThumbnailDataUrl('javascript:alert(1)')).toBeUndefined();
    expect(validateThumbnailDataUrl('data:image/png;base64,iVBORw0KGgo=')).toBe('data:image/png;base64,iVBORw0KGgo=');
  });

  test('generateCreatorKey throws instead of falling back to Math.random when CSPRNG is absent', () => {
    Object.defineProperty(globalThis, 'crypto', {
      value: undefined,
      configurable: true,
      writable: true,
    });
    expect(() => generateCreatorKey()).toThrow(/crypto\.getRandomValues/i);
  });
});
