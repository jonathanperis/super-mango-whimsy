/**
 * World 7 — Starlight Whimsy Extra Phases (7-2 through 7-5).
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

function makeWhimsyStage(spec: {
  id: string;
  phaseCode: string;
  difficulty: 4 | 5;
  lighting: LevelData['defaultLighting'];
  name: string;
  description: string;
  par_time: number;
  screen_count: number;
  gaps: number[];
  twist: 'nebula' | 'clockwork' | 'triggers' | 'finale';
}): LevelData {
  const goalBase = (spec.screen_count - 1) * 384 + 144;
  const isFinale = spec.twist === 'finale';
  const hasTriggers = spec.twist === 'triggers' || isFinale;
  const hasClockwork = spec.twist === 'clockwork' || hasTriggers;

  return {
    id: spec.id,
    world: 7,
    phaseCode: spec.phaseCode,
    difficulty: spec.difficulty,
    defaultLighting: spec.lighting,
    biome: 'starlight_whimsy',
    fluid: 'starlight_nebula',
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
    rails: [
      { layout: 'HORIZ', x: 960, y: 172, w: 7, h: 1, end_cap: 1 },
      ...(hasClockwork ? [{ layout: 'RECT' as const, x: 1720, y: 88, w: 6, h: 3, end_cap: 1 }] : []),
    ],
    zones: [
      { kind: 'wind', x: 760, y: 64, w: 140, h: 168, force_x: 100, force_y: -40 },
      { kind: 'wind', x: 1560, y: 72, w: 84, h: 180, force_x: 0, force_y: -380 },
    ],
    platforms: [
      { x: 128, tile_height: 1, tile_width: 3, surface: 'terrace', material: 'starlight' },
      { x: 400, tile_height: 2, tile_width: 3, surface: 'terrace', material: 'starlight' },
      { x: 1184, tile_height: 2, tile_width: 3, surface: 'terrace', material: 'starlight' },
      { x: 1488, tile_height: 1, tile_width: 2, surface: 'terrace', material: 'starlight' },
      { x: goalBase - 48, tile_height: 1, tile_width: 1, surface: 'terrace', material: 'starlight' },
      { x: goalBase, tile_height: 2, tile_width: 2, surface: 'terrace', material: 'starlight' },
      { x: goalBase + 96, tile_height: 1, tile_width: 1, surface: 'terrace', material: 'starlight' },
    ],
    coins: [
      { x: 152, y: 184 },
      { x: 192, y: 168 },
      { x: 444, y: 120 },
      { x: 640, y: 138 },
      { x: 1020, y: 122 },
      { x: 1244, y: 122 },
      { x: 1288, y: 122 },
      { x: 1504, y: 162 },
      ...(isFinale ? [{ x: 2040, y: 124 }, { x: 2380, y: 116 }] : []),
      ...(hasTriggers
        ? [
            { x: 1344, y: 104, channel: 1 as const },
            { x: 1378, y: 90, channel: 1 as const },
            { x: 1412, y: 104, channel: 1 as const },
          ]
        : []),
    ],
    star_yellows: [{ x: 1196, y: 126 }],
    star_greens: isFinale ? [{ x: 1524, y: 112 }] : [],
    star_reds: [],
    last_star: { x: goalBase + 36, y: 126 },
    spiders: [{ x: 1380, vx: 48, patrol_x0: 1344, patrol_x1: 1456 }],
    jumping_spiders: [{ x: 620, vx: 42, patrol_x0: 590, patrol_x1: 688 }],
    birds: [{ x: 1420, base_y: 96, vx: -58, patrol_x0: 1240, patrol_x1: 1580, frame_index: 0 }],
    faster_birds: isFinale ? [{ x: 2120, base_y: 82, vx: -72, patrol_x0: 1920, patrol_x1: 2280, frame_index: 0 }] : [],
    fish: [],
    faster_fish: spec.gaps[0] ? [{ x: spec.gaps[0] + 16, vx: 46, patrol_x0: spec.gaps[0] + 4, patrol_x1: spec.gaps[0] + 28 }] : [],
    axe_traps: hasClockwork ? [{ pillar_x: 1620, y: 104, mode: 'SPIN' }] : [],
    circular_saws: [{ x: 1248, y: 140, patrol_x0: 1196, patrol_x1: 1316, direction: 1 }],
    spike_rows: [{ x: 560, y: 236, tile_count: 2 }],
    spike_platforms: hasClockwork ? [{ x: 432, y: 96, tile_count: 2 }] : [],
    spike_blocks: hasClockwork ? [{ rail_index: 1, t_offset: 0, speed: 3.1 }] : [],
    blue_flames: spec.gaps.slice(0, 2).map((x) => ({ x })),
    fire_flames: spec.gaps.slice(2, 3).map((x) => ({ x })),
    float_platforms: [
      { mode: 'STATIC', x: spec.gaps[0] - 12, y: 186, tile_count: 3, rail_index: 0, t_offset: 0, speed: 0 },
      { mode: 'RAIL', x: 960, y: 172, tile_count: 3, rail_index: 0, t_offset: 0, speed: 2.3 },
      { mode: 'WONDER_WAVE', x: spec.gaps[1] - 12, y: 182, tile_count: 3, rail_index: 0, t_offset: 0, speed: 2.3 },
    ],
    bridges: [{ x: 268, y: 220, brick_count: 5 }],
    bouncepads_small: [{ x: 700, launch_vy: -430, pad_type: 'GREEN' }],
    bouncepads_medium: [{ x: 840, launch_vy: -530, pad_type: 'WOOD' }],
    bouncepads_high: isFinale ? [{ x: 1960, launch_vy: -620, pad_type: 'RED' }] : [],
    vines: [],
    ladders: [],
    ropes: [],
    checkpoints: [
      { x: 784, y: 252 },
      { x: goalBase - 220, y: 252 },
    ],
    wonder_coins: [
      { id: 1, x: 452, y: 68 },
      { id: 2, x: 1244, y: 58 },
      { id: 3, x: 1524, y: 74 },
    ],
    wonder_buds: [
      { x: 28, y: 232, reward: 'coins' },
      { x: goalBase - 180, y: 232, reward: 'sparkle' },
    ],
    wonder_flower: { x: 1692, y: 216 },
    wonder_seed: { x: goalBase - 140, y: 132 },
    secret_stashes: [],
    ...(hasTriggers ? { keys: [{ x: 1552, y: 148 }], p_switches: [{ x: 1264, y: 140, duration: 8 }] } : {}),
    ...(isFinale ? { clear_condition: 'reach_goal' as const } : {}),
  };
}

export const WORLD7_EXTRA_PHASES: readonly LevelData[] = [
  makeWhimsyStage({
    id: 'w7_p2',
    phaseCode: '7-2',
    difficulty: 4,
    lighting: 'twilight_dusk',
    name: 'Nebula Rail Carousel',
    description: 'Glide through starfall wind tunnels linking velvet rails and shimmering waves.',
    par_time: 78,
    screen_count: 7,
    gaps: [272, 1080, 1800],
    twist: 'nebula',
  }),
  makeWhimsyStage({
    id: 'w7_p3',
    phaseCode: '7-3',
    difficulty: 5,
    lighting: 'alpenglow_sunset',
    name: 'Clockwork Starfall Belfry',
    description: 'Orbiting spike blocks and spinning celestial axes over dual flame chasms.',
    par_time: 86,
    screen_count: 7,
    gaps: [272, 1080, 1800],
    twist: 'clockwork',
  }),
  makeWhimsyStage({
    id: 'w7_p4',
    phaseCode: '7-4',
    difficulty: 5,
    lighting: 'twilight_dusk',
    name: 'Astral Key Observatory',
    description: 'Claim the Golden Key and trigger the P-Switch amid orbiting starlight hazards.',
    par_time: 90,
    screen_count: 7,
    gaps: [272, 1080, 1800],
    twist: 'triggers',
  }),
  makeWhimsyStage({
    id: 'w7_p5',
    phaseCode: '7-5',
    difficulty: 5,
    lighting: 'alpenglow_sunset',
    name: 'Celestial Grand Finale',
    description: 'The ultimate 35th reference stage — every biome mechanic, trigger, rail, and hazard combined.',
    par_time: 108,
    screen_count: 8,
    gaps: [272, 1080, 1800, 2320],
    twist: 'finale',
  }),
];
