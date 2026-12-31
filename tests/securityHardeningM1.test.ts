import { afterEach, describe, expect, test } from 'bun:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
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

  test('cloudStore merges per-key timestamps across PC/Deck, recovers corrupt local JSON without wiping Cloud, and caps file size', async () => {
    const require = createRequire(import.meta.url);
    const { createCloudStore, MAX_PROJECT_FILE_BYTES } = require(path.join(ROOT, 'desktop/src/cloudStore.cjs'));
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'smw-m1-cloud-'));
    try {
      const storePath = path.join(tmpDir, 'storage.json');
      // Case A: local has older value for k1 and newer value for k2 vs remote
      fs.writeFileSync(
        storePath,
        JSON.stringify({
          _meta: { version: 2, updatedAt: 200, keys: { k1: 100, k2: 300 } },
          k1: 'local_old',
          k2: 'local_new',
        }),
        'utf8',
      );
      let remoteRaw = JSON.stringify({
        _meta: { version: 2, updatedAt: 250, keys: { k1: 250, k2: 150, k3: 180 } },
        k1: 'remote_new',
        k2: 'remote_old',
        k3: 'remote_only',
      });
      const written: string[] = [];
      const mockSteam = {
        isSteamActive: () => true,
        cloudRead: () => remoteRaw,
        cloudWrite: (_n: string, content: string) => {
          written.push(content);
          remoteRaw = content;
          return true;
        },
        cloudDelete: () => true,
        cloudListFiles: () => [],
        getSteamEnvironment: () => ({ cloudEnabledForAccount: true, cloudEnabledForApp: true }),
      };

      const store = createCloudStore({ baseDir: tmpDir, steamBridge: mockSteam, localDebounceMs: 500, cloudDebounceMs: 500 });
      const merged = store.loadAllSync();
      expect(merged.k1).toBe('remote_new');
      expect(merged.k2).toBe('local_new');
      expect(merged.k3).toBe('remote_only');
      expect('_meta' in merged).toBe(false);

      // Write is debounced (not flushed synchronously)
      store.writeKey('k4', 'pending');
      expect(written.length).toBe(0);
      expect(await store.flushCloud()).toBe(true);
      expect(written.length).toBe(1);
      expect(JSON.parse(written[0]).k4).toBe('pending');

      // Case B: corrupt local JSON backs up and recovers from Cloud
      const corruptDir = path.join(tmpDir, 'corrupt');
      fs.mkdirSync(corruptDir, { recursive: true });
      fs.writeFileSync(path.join(corruptDir, 'storage.json'), '{not-valid-json', 'utf8');
      const corruptStore = createCloudStore({ baseDir: corruptDir, steamBridge: mockSteam });
      const recovered = corruptStore.loadAllSync();
      expect(recovered.k4).toBe('pending');
      expect(fs.readdirSync(corruptDir).some((f) => f.includes('storage.json.corrupt.'))).toBe(true);

      // Case C: corrupt local JSON with empty Cloud must NOT wipe Cloud with {}
      const emptyWrites: string[] = [];
      const emptyCorruptDir = path.join(tmpDir, 'corrupt-empty');
      fs.mkdirSync(emptyCorruptDir, { recursive: true });
      fs.writeFileSync(path.join(emptyCorruptDir, 'storage.json'), '{broken', 'utf8');
      const emptyStore = createCloudStore({
        baseDir: emptyCorruptDir,
        steamBridge: {
          ...mockSteam,
          cloudRead: () => null,
          cloudWrite: (_n: string, content: string) => {
            emptyWrites.push(content);
            return true;
          },
        },
      });
      expect(emptyStore.loadAllSync()).toEqual({});
      expect(await emptyStore.flushCloud()).toBe(false);
      expect(emptyWrites.length).toBe(0);

      // Case D: exportProjectFile & importProjectFile cap > 5 MB
      const bigBuf = Buffer.alloc(MAX_PROJECT_FILE_BYTES + 10, 65);
      const fakeSaveDialog = {
        showSaveDialog: async () => ({ canceled: false, filePath: path.join(tmpDir, 'huge.smwlevel') }),
      };
      expect(await store.exportProjectFile(null, 'huge.smwlevel', bigBuf, fakeSaveDialog)).toBe(false);

      const bigFile = path.join(tmpDir, 'too-big.smwlevel');
      fs.writeFileSync(bigFile, bigBuf);
      const fakeOpenDialog = {
        showOpenDialog: async () => ({ canceled: false, filePaths: [bigFile] }),
      };
      expect(await store.importProjectFile(null, fakeOpenDialog)).toBeNull();
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  test('workshopBridge, steamBridge, and pruneForeignSteamworksBinaries enforce live integrity and cleanup', async () => {
    const require = createRequire(import.meta.url);
    const { createWorkshopBridge, MAX_WORKSHOP_CONTENT_BYTES } = require(
      path.join(ROOT, 'desktop/src/workshopBridge.cjs'),
    );
    const { createSteamBridge } = require(path.join(ROOT, 'desktop/src/steamBridge.cjs'));
    const { pruneForeignSteamworksBinaries } = require(path.join(ROOT, 'desktop/scripts/prune-locales.cjs'));

    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'smw-m1-ws-'));
    try {
      // 1. Live empty page-1 returns [], does NOT fall back to local cache
      const staleDir = path.join(tmpDir, 'ws');
      const wsOffline = createWorkshopBridge({ baseDir: staleDir });
      await wsOffline.publishItem({
        title: 'Local Stale',
        tags: ['sunpetal_meadow'],
        contentJson: JSON.stringify({ id: 'stale' }),
      });

      const remoteDir = path.join(tmpDir, 'remote_555');
      fs.mkdirSync(remoteDir, { recursive: true });
      fs.writeFileSync(path.join(remoteDir, 'content.json'), JSON.stringify({ id: 'old' }), 'utf8');

      let stateFlags = 4 | 8; // Installed | NeedsUpdate
      let downloadCalls = 0;
      const lobbyLeft: string[] = [];
      const ticketCancelled: string[] = [];
      const clearedRp: string[] = [];

      const mockSteam = createSteamBridge({
        appId: 999999,
        steamworks: {
          init: () => ({
            apps: {},
            cloud: {},
            localplayer: {
              getSteamId: () => ({ steamId64: 1n, steamId32: '0', accountId: 1 }),
              getName: () => 'Dev',
              setRichPresence: (k: string, v: unknown) => {
                if (v === undefined) clearedRp.push(k);
              },
            },
            overlay: {
              activateToWebPage: () => true,
            },
            matchmaking: {
              joinLobby: async (id: bigint) => ({
                id,
                getFullData: () => ({ stageName: 'Lobby Stage' }),
                leave: () => lobbyLeft.push(String(id)),
              }),
            },
            auth: {
              getAuthTicketForWebApi: async () => ({
                getBytes: () => Buffer.from([1, 2, 3]),
                cancel: () => ticketCancelled.push('cancelled'),
              }),
            },
            workshop: {
              getSubscribedItems: () => [555n],
              getAllItems: async () => ({ items: [] }),
              state: () => stateFlags,
              installInfo: () => ({ folder: remoteDir }),
              download: () => {
                downloadCalls += 1;
                setTimeout(() => {
                  fs.writeFileSync(path.join(remoteDir, 'content.json'), JSON.stringify({ id: 'fresh' }), 'utf8');
                  stateFlags = 4; // clear NeedsUpdate
                }, 10);
                return true;
              },
            },
          }),
        },
      });
      mockSteam.initSteam();

      const wsLive = createWorkshopBridge({
        baseDir: staleDir,
        steamBridge: mockSteam,
        downloadPollMs: 5,
        downloadTimeoutMs: 400,
      });

      const emptyPage1 = await wsLive.queryItems({ sort: 'trending', page: 1 });
      expect(emptyPage1).toEqual([]);

      // 2. NeedsUpdate triggers re-download before serving cached content
      const content = await wsLive.loadItemContent('555');
      expect(downloadCalls).toBe(1);
      expect(content).toContain('"fresh"');

      // 3. Oversized content.json (> 2 MB) is rejected
      fs.writeFileSync(path.join(remoteDir, 'content.json'), Buffer.alloc(MAX_WORKSHOP_CONTENT_BYTES + 16, 65));
      expect(await wsLive.loadItemContent('555')).toBeNull();

      // 4. voteItem on live numeric ID without vote API opens overlay without mutating local votesUp
      const localIndexPath = path.join(staleDir, 'index.json');
      fs.writeFileSync(
        localIndexPath,
        JSON.stringify([{ publishedFileId: '555', title: 'Test', votesUp: 3, subscribed: true, tags: [] }]),
        'utf8',
      );
      expect(await wsLive.voteItem('555', true)).toBe(true);
      const afterIndex = JSON.parse(fs.readFileSync(localIndexPath, 'utf8'));
      expect(afterIndex[0].votesUp).toBe(3);

      // 5. readLobbyStage leaves lobby in finally
      expect(await mockSteam.readLobbyStage('777')).toMatchObject({ lobbyId: '777', stageName: 'Lobby Stage' });
      expect(lobbyLeft).toEqual(['777']);

      // 6. clearRichPresence clears all metadata keys
      expect(mockSteam.clearRichPresence()).toBe(true);
      expect(clearedRp).toContain('phase_code');
      expect(clearedRp).toContain('stage_name');
      expect(clearedRp).toContain('biome_name');
      expect(clearedRp).toContain('streak');

      // 7. shutdown cancels active auth tickets
      expect(await mockSteam.getAuthTicketHex('svc')).toBe('010203');
      mockSteam.shutdown();
      expect(ticketCancelled).toEqual(['cancelled']);

      // 8. pruneForeignSteamworksBinaries strips foreign OS folders
      const appOut = path.join(tmpDir, 'out');
      const swDist = path.join(appOut, 'resources', 'app.asar.unpacked', 'node_modules', 'steamworks.js', 'dist');
      for (const osDir of ['linux64', 'win64', 'osx']) {
        fs.mkdirSync(path.join(swDist, osDir), { recursive: true });
        fs.writeFileSync(path.join(swDist, osDir, 'bin'), osDir.repeat(100));
      }
      const res = pruneForeignSteamworksBinaries(appOut, 'linux');
      expect(res.removedDirs.length).toBe(2);
      expect(fs.existsSync(path.join(swDist, 'linux64'))).toBe(true);
      expect(fs.existsSync(path.join(swDist, 'win64'))).toBe(false);
      expect(fs.existsSync(path.join(swDist, 'osx'))).toBe(false);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
