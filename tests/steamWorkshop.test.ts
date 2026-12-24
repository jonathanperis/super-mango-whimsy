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
});
