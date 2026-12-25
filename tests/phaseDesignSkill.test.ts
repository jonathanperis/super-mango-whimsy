import { describe, expect, test } from 'bun:test';
import fs from 'node:fs';
import path from 'node:path';
import {
  auditCampaignProgression,
  auditStageCraft,
  computeCompositeDifficultyIndex,
} from '../.agents/skills/phase-design-craft/scripts/audit_campaign.mjs';
import { createBlankLevel } from '../src/level/codec';
import type { LevelData } from '../src/level/types';

const ROOT = path.resolve(import.meta.dir, '..');
const SKILL_DIR = path.join(ROOT, '.agents/skills/phase-design-craft');

function makeValidStage(overrides: Partial<LevelData> = {}): LevelData {
  const base = createBlankLevel({
    id: 'synth_ok',
    world: 1,
    phaseCode: '1-1',
    difficulty: 1,
    biome: 'sunpetal_meadow',
    fluid: 'water',
    name: 'Synthetic Valid Stage',
    description: 'Clean 4-act stage for auditor unit verification.',
    par_time: 40,
    screen_count: 5,
    player_start_x: 64,
    player_start_y: 252,
    floor_gaps: [0, 560, 1120],
    platforms: [
      { x: 192, tile_height: 1, tile_width: 3, surface: 'terrace', material: 'grass' },
      { x: 640, tile_height: 1, tile_width: 3, surface: 'terrace', material: 'grass' },
      { x: 1000, tile_height: 1, tile_width: 2, surface: 'terrace', material: 'grass' },
      { x: 1360, tile_height: 1, tile_width: 2, surface: 'terrace', material: 'grass' },
      { x: 1744, tile_height: 1, tile_width: 1, surface: 'terrace', material: 'grass' },
      { x: 1792, tile_height: 2, tile_width: 2, surface: 'terrace', material: 'grass' },
      { x: 1888, tile_height: 1, tile_width: 1, surface: 'terrace', material: 'grass' },
    ],
    float_platforms: [
      { mode: 'STATIC', x: 548, y: 180, tile_count: 3, rail_index: 0, t_offset: 0, speed: 0 },
      { mode: 'WONDER_WAVE', x: 1108, y: 180, tile_count: 4, rail_index: 0, t_offset: 0, speed: 2.0 },
      { mode: 'WONDER_WAVE', x: 1200, y: 168, tile_count: 4, rail_index: 0, t_offset: 1.2, speed: 2.0 },
    ],
    bouncepads_small: [{ x: 344, launch_vy: -410, pad_type: 'GREEN' }],
    coins: [
      { x: 160, y: 180 }, { x: 204, y: 160 }, { x: 248, y: 160 }, { x: 292, y: 180 },
      { x: 520, y: 140 }, { x: 572, y: 126 }, { x: 680, y: 158 }, { x: 720, y: 158 },
      { x: 1120, y: 130 }, { x: 1212, y: 118 }, { x: 1368, y: 148 }, { x: 1680, y: 158 },
    ],
    star_yellows: [{ x: 760, y: 186 }],
    wonder_coins: [
      { id: 1, x: 460, y: 160 },
      { id: 2, x: 1168, y: 100 },
      { id: 3, x: 1580, y: 160 },
    ],
    wonder_buds: [
      { x: 112, y: 232, reward: 'coins' },
      { x: 1500, y: 232, reward: 'sparkle' },
    ],
    wonder_flower: { x: 900, y: 216 },
    wonder_seed: { x: 1420, y: 156 },
    checkpoints: [{ x: 840, y: 252 }],
    spiders: [
      { x: 680, vx: 38, patrol_x0: 644, patrol_x1: 772 },
    ],
    fish: [{ x: 576, vx: 36, patrol_x0: 564, patrol_x1: 588 }],
    last_star: { x: 1832, y: 126 },
  });
  return { ...base, ...overrides };
}

describe('phase-design-craft skill & automated campaign auditor', () => {
  test('SKILL.md frontmatter, linked references, and executable auditor exist', () => {
    const skillPath = path.join(SKILL_DIR, 'SKILL.md');
    expect(fs.existsSync(skillPath)).toBe(true);
    const md = fs.readFileSync(skillPath, 'utf8');
    expect(md).toContain('name: phase-design-craft');
    expect(md).toContain('description:');

    for (const rel of [
      'references/physics-and-geometry-envelope.md',
      'references/kishotenketsu-and-progression.md',
      'references/anti-patterns-and-qa-rubric.md',
      'scripts/audit_campaign.mjs',
    ]) {
      expect(fs.existsSync(path.join(SKILL_DIR, rel))).toBe(true);
      expect(md).toContain(`./${rel}`);
    }
  });

  test('auditStageCraft accepts a clean 4-act stage with 0 errors', () => {
    const good = makeValidStage();
    const res = auditStageCraft(good);
    expect(res.errors).toEqual([]);
    expect(res.cdi).toBeGreaterThan(5);
  });

  test('auditStageCraft catches WAVE<WF, cosmetic P-Switch, spawn hazard, cross-biome leakage, and unreachable key', () => {
    // 1. WONDER_WAVE before wonder_flower
    const badWave = makeValidStage({
      wonder_flower: { x: 1280, y: 216 },
      wonder_seed: { x: 1520, y: 156 },
    });
    expect(auditStageCraft(badWave).errors.some((e) => e.includes('G4 WONDER_WAVE'))).toBe(true);

    // 2. Cosmetic P-Switch with zero channeled platforms
    const badPSwitch = makeValidStage({
      p_switches: [{ x: 420, y: 232, duration: 8, channel: 1 }],
    });
    expect(auditStageCraft(badPSwitch).errors.some((e) => e.includes('G4 p_switches[0]'))).toBe(true);

    // 3. Front-loaded spawn hazard
    const spawnHaz = makeValidStage({
      spiders: [{ x: 96, vx: 38, patrol_x0: 80, patrol_x1: 160 }],
    });
    expect(auditStageCraft(spawnHaz).errors.some((e) => e.includes('G6 spawn hazard'))).toBe(true);

    // 4. Cross-biome leakage (fire_flames in canopy_glade)
    const leak = makeValidStage({
      biome: 'canopy_glade',
      platforms: makeValidStage().platforms.map((p) => ({ ...p, material: 'leaf' as const })),
      fire_flames: [{ x: 560 }],
    });
    expect(auditStageCraft(leak).errors.some((e) => e.includes("G5 biome 'canopy_glade' forbids 'fire_flames'"))).toBe(true);

    // 5. Unreachable high Key with no step/bouncepad/climbable
    const badKey = makeValidStage({
      keys: [{ x: 960, y: 16 }],
    });
    expect(auditStageCraft(badKey).errors.some((e) => e.includes('G3 keys[0]'))).toBe(true);

    // 6. Impossible unassisted wide pit gap
    const wideGap = makeValidStage({
      floor_gaps: [0, 320, 352, 384, 416, 448, 480, 512, 544, 576, 608],
      float_platforms: [],
      bouncepads_small: [],
    });
    expect(auditStageCraft(wideGap).errors.some((e) => e.includes('G2 reachability'))).toBe(true);
  });

  test('auditCampaignProgression catches clone similarity and inverted difficulty', () => {
    const a = makeValidStage({ phaseCode: '2-1', world: 2, difficulty: 2, par_time: 50, biome: 'canopy_glade' });
    const b = makeValidStage({
      phaseCode: '2-2',
      world: 2,
      difficulty: 1,
      par_time: 48,
      biome: 'canopy_glade',
    });
    const res = auditCampaignProgression([a, b]);
    expect(res.errors.some((e) => e.includes('G7 clone similarity'))).toBe(true);
    expect(res.errors.some((e) => e.includes('G8 W2 CDI step'))).toBe(true);
    expect(res.errors.some((e) => e.includes('G8 W2 par_time'))).toBe(true);
    expect(res.errors.some((e) => e.includes('G8 W2 difficulty stars'))).toBe(true);
    expect(computeCompositeDifficultyIndex(a)).toBe(computeCompositeDifficultyIndex(b));
  });
});
