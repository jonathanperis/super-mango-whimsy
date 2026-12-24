import { describe, expect, test } from 'bun:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { createBlankLevel } from '../src/level/codec';
import { computeCreatorSeal } from '../src/level/creatorAuth';
import { normalizeCoursePack } from '../src/level/packCodec';
import {
  buildRemixFromWorkshopContent,
  buildWorkshopTags,
  parseWorkshopContent,
} from '../src/editor/workshop';

const ROOT = path.resolve(import.meta.dir, '..');

describe('Phase 2 Steam Workshop Helpers & Offline End-to-End Flow', () => {
  test('builds biome/difficulty/kind tags and preserves attribution on remix', () => {
    const validSeal = computeCreatorSeal('smwk_workshop_test_key');
    const stage = createBlankLevel({
      id: 'sky_stage_1',
      name: 'Cloud Sprint',
      biome: 'cloudspire_skyway',
      difficulty: 4,
      creatorSeal: validSeal,
      description: 'Fast cloud jump course.',
    });
    expect(buildWorkshopTags(stage, 'stage')).toEqual([
      'cloudspire_skyway',
      'difficulty-4',
      'stage',
    ]);

    const parsed = parseWorkshopContent(JSON.stringify(stage));
    expect(parsed.kind).toBe('stage');
    if (parsed.kind === 'stage') {
      expect(parsed.level.creatorSeal).toBe(validSeal);
    }

    const remixed = buildRemixFromWorkshopContent(JSON.stringify(stage), 'MangoChef');
    expect(remixed.kind).toBe('stage');
    if (remixed.kind === 'stage') {
      expect(remixed.level.id).toBe('remix_sky_stage_1');
      expect(remixed.level.name).toBe('Cloud Sprint (Remix)');
      expect(remixed.level.creatorSeal).toBeUndefined();
      expect(remixed.level.description).toContain('Remixed from MangoChef.');
    }

    const pack = normalizeCoursePack({
      id: 'p_duo',
      name: 'Sky Duo',
      description: 'Two stages',
      creatorSeal: validSeal,
      stages: [stage],
    });
    const remixedPack = buildRemixFromWorkshopContent(JSON.stringify(pack), 'MangoChef');
    expect(remixedPack.kind).toBe('pack');
    if (remixedPack.kind === 'pack') {
      expect(remixedPack.pack.creatorSeal).toBeUndefined();
      expect(remixedPack.pack.stages[0].creatorSeal).toBeUndefined();
      expect(remixedPack.pack.description).toContain('Remixed from MangoChef.');
    }
  });

  test('executes full publish -> query -> subscribe -> vote -> load -> remix cycle via workshopBridge', async () => {
    const require = createRequire(import.meta.url);
    const { createWorkshopBridge } = require(path.join(ROOT, 'desktop/src/workshopBridge.cjs')) as {
      createWorkshopBridge: (opts: { baseDir: string }) => Record<string, any>;
    };
    const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'smw-ws-e2e-'));
    try {
      const ws = createWorkshopBridge({ baseDir: tmpRoot });
      const stage = createBlankLevel({
        id: 'ws_obsidian',
        name: 'Keep Gauntlet',
        biome: 'obsidian_keep',
        difficulty: 5,
      });
      const tags = buildWorkshopTags(stage, 'stage');
      const pub = await ws.publishItem({
        title: stage.name,
        description: 'Hard keep run',
        tags,
        contentJson: JSON.stringify(stage),
        previewPngBase64: 'data:image/png;base64,iVBORw0KGgo=',
        visibility: 'public',
      });
      expect(pub.ok).toBe(true);

      const queried = await ws.queryItems({ sort: 'trending', biome: 'obsidian_keep', search: 'Keep' });
      expect(queried.length).toBe(1);
      expect(queried[0].previewUrl?.startsWith('data:image/png;base64,')).toBe(true);
      expect(await ws.voteItem(pub.publishedFileId, true)).toBe(true);
      expect((await ws.queryItems({ sort: 'top_rated' }))[0].votesUp).toBe(2);

      const loadedRaw = await ws.loadItemContent(pub.publishedFileId);
      expect(loadedRaw).not.toBeNull();
      const remixed = buildRemixFromWorkshopContent(loadedRaw!, queried[0].authorName);
      expect(remixed.kind).toBe('stage');
    } finally {
      fs.rmSync(tmpRoot, { recursive: true, force: true });
    }
  });

  test('auto-downloads remote items, resolves readable authorName, falls back to overlay voting, and paginates/filters', async () => {
    const require = createRequire(import.meta.url);
    const { createWorkshopBridge } = require(path.join(ROOT, 'desktop/src/workshopBridge.cjs')) as {
      createWorkshopBridge: (opts: Record<string, unknown>) => Record<string, any>;
    };
    const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'smw-ws-live-'));
    const remoteDir = path.join(tmpRoot, 'remote_999001');
    try {
      const subscribed: bigint[] = [];
      let downloaded = false;
      let overlayCalled = '';
      let lastPage = 0;
      let lastRequiredTags: string[] = [];

      const mockSteamBridge = {
        appId: 480,
        getUserProfile: () => ({ steamId: '76561198000004821', accountId: 4821, displayName: 'JonathanDev' }),
        openSteamOverlay: (target: string, arg?: string) => {
          overlayCalled = `${target}:${arg ?? ''}`;
          return true;
        },
        getClient: () => ({
          workshop: {
            getSubscribedItems: () => subscribed,
            subscribe: async (id: bigint) => {
              subscribed.push(id);
            },
            download: (_id: bigint) => {
              setTimeout(() => {
                fs.mkdirSync(remoteDir, { recursive: true });
                fs.writeFileSync(
                  path.join(remoteDir, 'content.json'),
                  JSON.stringify({ id: 'remote_stage', name: 'Sky Tower', creatorName: 'AliceClay' }),
                  'utf8',
                );
                downloaded = true;
              }, 10);
              return true;
            },
            downloadInfo: () => ({ current: downloaded ? 100n : 50n, total: 100n }),
            state: () => (downloaded ? 5 : 17),
            installInfo: () => (downloaded ? { folder: remoteDir } : null),
            getAllItems: async (
              page: number,
              _qt: number,
              _it: number,
              _c: number,
              _con: number,
              cfg: { requiredTags?: string[] },
            ) => {
              lastPage = page;
              lastRequiredTags = cfg?.requiredTags ?? [];
              return {
                items: [
                  {
                    publishedFileId: 999001n,
                    title: 'Sky Tower',
                    description: 'Remote item',
                    owner: { steamId64: 76561198000004821n },
                    tags: ['cloudspire_skyway', 'course-pack', 'difficulty-4'],
                    numUpvotes: 9,
                    timeUpdated: 1700000000,
                  },
                ],
              };
            },
          },
        }),
      };

      const ws = createWorkshopBridge({
        baseDir: path.join(tmpRoot, 'cache'),
        steamBridge: mockSteamBridge,
        downloadPollMs: 5,
        downloadTimeoutMs: 500,
      });

      const page2 = await ws.queryItems({
        sort: 'trending',
        biome: 'cloudspire_skyway',
        kind: 'course-pack',
        difficulty: 4,
        page: 2,
      });
      expect(lastPage).toBe(2);
      expect(lastRequiredTags).toEqual(['cloudspire_skyway', 'course-pack', 'difficulty-4']);
      expect(page2[0].authorName).toBe('JonathanDev');
      expect(page2[0].authorName).not.toContain('Steam 4821');

      const raw = await ws.loadItemContent('999001');
      expect(raw).toContain('Sky Tower');
      expect(subscribed.length).toBe(1);

      const postItems = await ws.queryItems({ sort: 'trending', page: 1 });
      expect(postItems[0].authorName).toBe('AliceClay');

      expect(await ws.voteItem('999001', true)).toBe(true);
      expect(overlayCalled).toBe('workshop_item:999001');

      // Verify offline pagination & kind/difficulty filters
      const offlineWs = createWorkshopBridge({ baseDir: path.join(tmpRoot, 'offline') });
      for (let i = 0; i < 4; i++) {
        await offlineWs.publishItem({
          title: `Stage ${i}`,
          tags: ['sunpetal_meadow', i % 2 === 0 ? 'stage' : 'course-pack', i < 2 ? 'difficulty-2' : 'difficulty-5'],
          contentJson: JSON.stringify({ id: `s_${i}`, name: `Stage ${i}` }),
        });
      }
      expect((await offlineWs.queryItems({ page: 1, pageSize: 2 })).length).toBe(2);
      expect((await offlineWs.queryItems({ page: 2, pageSize: 2 })).length).toBe(2);
      expect((await offlineWs.queryItems({ kind: 'course-pack', difficulty: 5 })).length).toBe(1);
    } finally {
      fs.rmSync(tmpRoot, { recursive: true, force: true });
    }
  });
});
