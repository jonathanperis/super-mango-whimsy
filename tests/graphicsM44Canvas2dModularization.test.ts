import { describe, expect, test } from 'bun:test';
import fs from 'node:fs';
import path from 'node:path';
import {
  evalSimRailPositionPx,
  pingPong,
  resolveSpiderGroundY,
} from '../src/editor/canvas/entitySprites';
import { FLOOR_Y, platformTopY } from '../src/level/coordinates';
import type { LevelData } from '../src/level/types';

const ROOT = path.resolve(import.meta.dir, '..');
const canvas2dSrc = fs.readFileSync(path.join(ROOT, 'src/editor/canvas2d.ts'), 'utf8');
const spritesSrc = fs.readFileSync(path.join(ROOT, 'src/editor/canvas/entitySprites.ts'), 'utf8');

describe('M44 Canvas2D Entity Sprites Modularization', () => {
  test('canvas2d.ts stays well under 4,150 LOC after extracting entitySprites.ts', () => {
    const loc = canvas2dSrc.split('\n').length;
    expect(loc).toBeLessThan(4150);
    expect(canvas2dSrc).toContain("from './canvas/entitySprites'");
  });

  test('entitySprites.ts exports all 16 sprite renderers with zero emoji/tofu codepoints', () => {
    const emojiRe = /\p{Extended_Pictographic}|\p{Emoji_Presentation}|\uFE0F/u;
    expect(emojiRe.test(spritesSrc)).toBe(false);
    for (const fn of [
      'drawStarPolygon',
      'drawPatrolTrack',
      'drawSpider',
      'drawBird',
      'drawFish',
      'drawAxeTrap',
      'drawCircularSaw',
      'drawSpikeRow',
      'drawSpikePlatform',
      'drawSpikeBlock',
      'drawFlame',
      'drawCoin',
      'drawCollectibleStar',
      'drawWonderCoin',
      'drawWonderBud',
      'drawWonderFlower',
      'drawWonderSeed',
    ]) {
      expect(spritesSrc).toContain(`export function ${fn}(`);
    }
  });

  test('extracted pingPong, evalSimRailPositionPx, and resolveSpiderGroundY compute accurately', () => {
    expect(pingPong(3, 0, 10)).toEqual({ pos: 3, dir: 1 });
    expect(pingPong(13, 0, 10)).toEqual({ pos: 7, dir: -1 });
    expect(pingPong(20, 0, 10)).toEqual({ pos: 0, dir: 1 });

    const pt = evalSimRailPositionPx(
      { x: 100, y: 120, layout: 'HORIZ', w: 4, h: 1 },
      0,
      1.0,
      0.5,
    );
    expect(Number.isFinite(pt.x) && Number.isFinite(pt.y)).toBe(true);
    expect(pt.x).toBeGreaterThan(100);

    const mockLevel = {
      platforms: [{ x: 144, tile_width: 3, tile_height: 2, surface: 'terrace' }],
    } as unknown as LevelData;
    expect(resolveSpiderGroundY(160, mockLevel)).toBe(platformTopY(2));
    expect(resolveSpiderGroundY(40, mockLevel)).toBe(FLOOR_Y);
  });
});
