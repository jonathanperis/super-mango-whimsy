/**
 * World 4 — Cloudspire Skyway Extra Phases (4-2 through 4-5).
 */
import type { LevelData, LevelPhysicsOverrides } from '../types';

const DEFAULT_PHYSICS: LevelPhysicsOverrides = {
  walk_max_speed: -1.0,
  run_max_speed: -1.0,
  walk_ground_accel: -1.0,
  run_ground_accel: -1.0,
  ground_friction: -1.0,
  ground_counter_accel: -1.0,
  air_accel_walk: -1.0,
  air_accel_run: -1.0,
  air_friction: -1.0,
  cam_lookahead_vx_factor: -1.0,
  cam_lookahead_max: -1.0,
};

function makeSkyStage(spec: {
  id: string;
  phaseCode: string;
  difficulty: 3 | 4;
  lighting: LevelData['defaultLighting'];
  name: string;
  description: string;
  par_time: number;
  screen_count: number;
  gaps: number[];
  twist: 'tailwinds' | 'birds' | 'triggers' | 'gauntlet';
}): LevelData {
  const goalBase = (spec.screen_count - 1) * 384 + 144;
  const isGauntlet = spec.twist === 'gauntlet';
  const hasTriggers = spec.twist === 'triggers' || isGauntlet;
  const hasHazards = spec.twist === 'birds' || hasTriggers;

  return {
    id: spec.id,
    world: 4,
    phaseCode: spec.phaseCode,
    difficulty: spec.difficulty,
    defaultLighting: spec.lighting,
    biome: 'cloudspire_skyway',
    fluid: 'cloud_sea',
    name: spec.name,
    description: spec.description,
    par_time: spec.par_time,
    screen_count: spec.screen_count,
    player_start_x: 64,
    player_start_y: 252,
    initial_hearts: 3,
    initial_lives: 3,
    score_per_life: 1000,
    coin_score: 100,
    floor_gaps: spec.gaps,
    physics: { ...DEFAULT_PHYSICS },
    rails: spec.twist === 'tailwinds' || isGauntlet ? [{ layout: 'HORIZ', x: 1020, y: 168, w: 7, h: 1, end_cap: 1 }] : [],
    zones: [
      { kind: 'wind', x: spec.gaps[0] - 24, y: 96, w: 160, h: 132, force_x: 340, force_y: -90 },
      { kind: 'wind', x: spec.gaps[1] - 20, y: 88, w: 96, h: 160, force_x: 0, force_y: -640 },
    ],
    platforms: [
      { x: 128, tile_height: 1, tile_width: 2, surface: 'terrace', material: 'cloud' },
      { x: 400, tile_height: 1, tile_width: 2, surface: 'terrace', material: 'grass' },
      { x: 752, tile_height: 2, tile_width: 2, surface: 'terrace', material: 'cloud' },
      { x: 1328, tile_height: 2, tile_width: 2, surface: 'terrace', material: 'grass' },
      { x: goalBase - 48, tile_height: 1, tile_width: 1, surface: 'terrace', material: 'grass' },
      { x: goalBase, tile_height: 2, tile_width: 2, surface: 'terrace', material: 'cloud' },
      { x: goalBase + 96, tile_height: 1, tile_width: 1, surface: 'terrace', material: 'grass' },
    ],
    coins: [
      { x: 256, y: 132 },
      { x: 440, y: 160 },
      { x: 640, y: 120 },
      { x: 836, y: 118 },
      { x: 1052, y: 116 },
      { x: 1336, y: 124 },
      { x: 1620, y: 128 },
      ...(isGauntlet ? [{ x: 2040, y: 124 }, { x: 2300, y: 118 }] : []),
      ...(hasTriggers
        ? [
            { x: 760, y: 74, channel: 1 as const },
            { x: 796, y: 60, channel: 1 as const },
            { x: 832, y: 74, channel: 1 as const },
          ]
        : []),
    ],
    star_yellows: [{ x: 768, y: 126 }],
    star_greens: isGauntlet ? [{ x: 1412, y: 124 }] : [],
    star_reds: [],
    last_star: { x: goalBase + 36, y: 126 },
    spiders: [],
    jumping_spiders: [],
    birds: [{ x: 680, base_y: 108, vx: 44, patrol_x0: 560, patrol_x1: 790, frame_index: 0 }],
    faster_birds: hasHazards ? [{ x: 1520, base_y: 102, vx: -58, patrol_x0: 1380, patrol_x1: 1660, frame_index: 0 }] : [],
    fish: [],
    faster_fish: [],
    axe_traps: [],
    circular_saws: hasHazards ? [{ x: 1580, y: 220, patrol_x0: 1540, patrol_x1: 1640, direction: 1 }] : [],
    spike_rows: [{ x: 304, y: 236, tile_count: 2 }],
    spike_platforms: [],
    spike_blocks: [],
    blue_flames: [],
    fire_flames: [],
    float_platforms: [
      { mode: 'STATIC', x: spec.gaps[0] - 12, y: 174, tile_count: 3, rail_index: 0, t_offset: 0, speed: 0 },
      { mode: 'WONDER_WAVE', x: spec.gaps[1] - 12, y: 172, tile_count: 3, rail_index: 0, t_offset: 0, speed: 2.1 },
      ...(spec.twist === 'tailwinds' || isGauntlet
        ? [{ mode: 'RAIL' as const, x: 1020, y: 168, tile_count: 3, rail_index: 0, t_offset: 0, speed: 2.2 }]
        : [{ mode: 'CRUMBLE' as const, x: spec.gaps[2] - 12, y: 172, tile_count: 3, rail_index: 0, t_offset: 0, speed: 0 }]),
    ],
    bridges: [{ x: 1180, y: 220, brick_count: 5 }],
    bouncepads_small: [{ x: 688, launch_vy: -420, pad_type: 'WOOD' }],
    bouncepads_medium: [{ x: 1268, launch_vy: -520, pad_type: 'WOOD' }],
    bouncepads_high: isGauntlet ? [{ x: 1840, launch_vy: -610, pad_type: 'RED' }] : [],
    vines: [],
    ladders: [{ x: 726, y: 172, tile_count: 8 }],
    ropes: [],
    checkpoints: [
      { x: 888, y: 252 },
      { x: goalBase - 220, y: 252 },
    ],
    wonder_coins: [
      { id: 1, x: 444, y: 116 },
      { id: 2, x: 1044, y: 74 },
      { id: 3, x: 1368, y: 62 },
    ],
    wonder_buds: [
      { x: 28, y: 232, reward: 'coins' },
      { x: 928, y: 232, reward: 'sparkle' },
    ],
    wonder_flower: { x: 520, y: 216 },
    wonder_seed: { x: goalBase - 140, y: 148 },
    secret_stashes: [],
    ...(hasTriggers ? { keys: [{ x: 1372, y: 126 }], p_switches: [{ x: 816, y: 140, duration: 8 }] } : {}),
  };
}

export const WORLD4_EXTRA_PHASES: readonly LevelData[] = [
  makeSkyStage({
    id: 'w4_p2',
    phaseCode: '4-2',
    difficulty: 3,
    lighting: 'misty_dawn',
    name: 'Tailwind Rail Drift',
    description: 'High-altitude horizontal rails carried by cumulus tailwind corridors.',
    par_time: 64,
    screen_count: 6,
    gaps: [224, 576, 976],
    twist: 'tailwinds',
  }),
  makeSkyStage({
    id: 'w4_p3',
    phaseCode: '4-3',
    difficulty: 3,
    lighting: 'golden_hour',
    name: 'Galebird Cloudbridge',
    description: 'Swooping gale birds patrol golden bridges and sky-island saw tracks.',
    par_time: 68,
    screen_count: 6,
    gaps: [224, 576, 976],
    twist: 'birds',
  }),
  makeSkyStage({
    id: 'w4_p4',
    phaseCode: '4-4',
    difficulty: 4,
    lighting: 'twilight_dusk',
    name: 'Lantern Key Spire',
    description: 'Collect the suspended Golden Key and P-Switch across dusk cumulus decks.',
    par_time: 74,
    screen_count: 7,
    gaps: [224, 576, 976, 1740],
    twist: 'triggers',
  }),
  makeSkyStage({
    id: 'w4_p5',
    phaseCode: '4-5',
    difficulty: 4,
    lighting: 'alpenglow_sunset',
    name: 'Cloudspire Summit Trial',
    description: 'Eight-screen skyway finale linking rails, updrafts, red bouncepad, and fast birds.',
    par_time: 90,
    screen_count: 8,
    gaps: [224, 576, 976, 1740, 2240],
    twist: 'gauntlet',
  }),
];
