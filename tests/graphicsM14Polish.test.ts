import { describe, expect, test } from 'bun:test';
import fs from 'node:fs';
import path from 'node:path';
import { computeFloorPropExclusions } from '../src/render/worldBuilder';
import { FLOOR_Y, TILE_SIZE } from '../src/level/coordinates';

const REPO_ROOT = path.resolve(import.meta.dir, '..');

describe('Graphics Milestone 14 — Spike-row flora clearance & Steam Deck single-row overlays', () => {
  test('computeFloorPropExclusions excludes floor-level spike_rows and skips elevated rows', () => {
    const floorSpikeX = 480;
    const floorTiles = 3;
    const elevSpikeX = 960;
    const ex = computeFloorPropExclusions({
      spike_rows: [
        { x: floorSpikeX, y: FLOOR_Y - 8, tile_count: floorTiles },
        { x: elevSpikeX, y: FLOOR_Y - 120, tile_count: 2 },
      ],
    } as any);

    const fStart = floorSpikeX / TILE_SIZE;
    const fEnd = fStart + floorTiles;
    const covered = ex.some((iv) => iv.x0 <= fStart - 0.1 && iv.x1 >= fEnd + 0.1);
    expect(covered).toBe(true);

    const eStart = elevSpikeX / TILE_SIZE;
    const elevCovered = ex.some((iv) => iv.x0 <= eStart && iv.x1 >= eStart + 2);
    expect(elevCovered).toBe(false);
  });

  test('editor.css locks 2D and 3D overlays to single horizontal rows on Steam Deck 1280x800 Split view', () => {
    const css = fs.readFileSync(path.join(REPO_ROOT, 'src/editor/editor.css'), 'utf8');
    expect(css).toContain('@media (max-width: 1360px) and (min-width: 769px)');
    expect(css).toContain('flex-wrap: nowrap;');
    expect(css).toContain('max-width: 82px;');
  });
});
