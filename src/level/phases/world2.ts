/**
 * World 2 — Canopy Glade Extra Phases (2-2 through 2-5).
 * Escalates from braided bark vines -> canopy saw & spike precision -> key/P-switch hollow -> Grand Canopy Gauntlet.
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

function makeCanopyStage(spec: {
  id: string;
  phaseCode: string;
  difficulty: 2 | 3;
  lighting: LevelData['defaultLighting'];
  name: string;
  description: string;
  par_time: number;
  screen_count: number;
  gaps: number[];
  twist: 'vines' | 'hazards' | 'triggers' | 'gauntlet';
}): LevelData {
  const goalBase = (spec.screen_count - 1) * 384 + 144;
  const maxX = spec.screen_count * 384;
  const isGauntlet = spec.twist === 'gauntlet';
  const hasTriggers = spec.twist === 'triggers' || isGauntlet;
  const hasHazards = spec.twist === 'hazards' || hasTriggers;

  return {
    id: spec.id,
    world: 2,
    phaseCode: spec.phaseCode,
    difficulty: spec.difficulty,
    defaultLighting: spec.lighting,
    biome: 'canopy_glade',
    fluid: 'water',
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
    rails: spec.twist === 'vines' || isGauntlet ? [{ layout: 'HORIZ', x: 760, y: 168, w: 6, h: 1, end_cap: 1 }] : [],
    platforms: [
      { x: 256, tile_height: 1, tile_width: 2, surface: 'terrace', material: 'leaf' },
      { x: 496, tile_height: 2, tile_width: 1, surface: 'pillar', material: 'leaf' },
      { x: 960, tile_height: 2, tile_width: 3, surface: 'terrace', material: 'leaf' },
      { x: 1408, tile_height: 1, tile_width: 2, surface: 'terrace', material: 'leaf' },
      ...(spec.screen_count >= 7 ? [{ x: 1760, tile_height: 2, tile_width: 2, surface: 'terrace' as const, material: 'leaf' as const }] : []),
      { x: goalBase - 48, tile_height: 1, tile_width: 1, surface: 'terrace', material: 'leaf' },
      { x: goalBase, tile_height: 2, tile_width: 2, surface: 'terrace', material: 'leaf' },
      { x: goalBase + 96, tile_height: 1, tile_width: 1, surface: 'terrace', material: 'leaf' },
    ],
    coins: [
      { x: 204, y: 172 },
      { x: 288, y: 164 },
      { x: 320, y: 152 },
      { x: 452, y: 136 },
      { x: 724, y: 138 },
      { x: 996, y: 128 },
      { x: 1044, y: 118 },
      { x: 1168, y: 148 },
      { x: 1448, y: 164 },
      { x: Math.min(maxX - 240, 1680), y: 136 },
      ...(isGauntlet ? [{ x: 1960, y: 124 }, { x: 2240, y: 132 }] : []),
      ...(hasTriggers
        ? [
            { x: 988, y: 78, channel: 1 as const },
            { x: 1028, y: 66, channel: 1 as const },
            { x: 1068, y: 78, channel: 1 as const },
          ]
        : []),
    ],
    star_yellows: [{ x: 1020, y: 122 }],
    star_greens: isGauntlet ? [{ x: 1808, y: 122 }] : [],
    star_reds: [],
    last_star: { x: goalBase + 36, y: 126 },
    spiders: [
      { x: 384, vx: 40, patrol_x0: 360, patrol_x1: 456, frame_index: 0 },
      { x: 1020, vx: 44, patrol_x0: 972, patrol_x1: 1084, frame_index: 0 },
    ],
    jumping_spiders: hasHazards ? [{ x: 1580, vx: 42, patrol_x0: 1548, patrol_x1: 1644, frame_index: 0 }] : [],
    birds: hasHazards ? [{ x: 1240, base_y: 108, vx: 46, patrol_x0: 1120, patrol_x1: 1380, frame_index: 0 }] : [],
    faster_birds: isGauntlet ? [{ x: 2040, base_y: 96, vx: -56, patrol_x0: 1880, patrol_x1: 2180, frame_index: 0 }] : [],
    fish: spec.gaps[0] ? [{ x: spec.gaps[0] + 16, vx: 38, patrol_x0: spec.gaps[0] + 4, patrol_x1: spec.gaps[0] + 28 }] : [],
    faster_fish: [],
    axe_traps: [],
    circular_saws: hasHazards ? [{ x: 1168, y: 220, patrol_x0: 1120, patrol_x1: 1236, direction: 1 }] : [],
    spike_rows: [
      { x: 164, y: 236, tile_count: 2 },
      ...(hasHazards ? [{ x: 1312, y: 236, tile_count: 2 }] : []),
    ],
    spike_platforms: [],
    spike_blocks: [],
    blue_flames: [],
    fire_flames: [],
    float_platforms: [
      ...(spec.twist === 'vines' || isGauntlet
        ? [{ mode: 'RAIL' as const, x: 760, y: 168, tile_count: 3, rail_index: 0, t_offset: 0, speed: 2.1 }]
        : [{ mode: 'STATIC' as const, x: spec.gaps[0] - 12, y: 182, tile_count: 3, rail_index: 0, t_offset: 0, speed: 0 }]),
      { mode: 'WONDER_WAVE', x: 1192, y: 174, tile_count: 3, rail_index: 0, t_offset: 0.4, speed: 2.0 },
      { mode: 'STATIC', x: spec.gaps[1] - 12, y: 180, tile_count: 3, rail_index: 0, t_offset: 0, speed: 0 },
    ],
    bridges: [{ x: 640, y: 220, brick_count: 5 }],
    bouncepads_small: [{ x: 196, launch_vy: -410, pad_type: 'GREEN' }],
    bouncepads_medium: spec.screen_count >= 7 ? [{ x: 1700, launch_vy: -510, pad_type: 'WOOD' }] : [],
    bouncepads_high: [],
    vines: [
      { x: 504, y: 172, tile_count: 3, vine_type: 'brown' },
      ...(spec.twist === 'vines' || isGauntlet ? [{ x: 1440, y: 172, tile_count: 3, vine_type: 'green' as const }] : []),
    ],
    ladders: [
      { x: 932, y: 172, tile_count: 8 },
      ...(spec.screen_count >= 7 ? [{ x: 1732, y: 172, tile_count: 8 }] : []),
    ],
    ropes: [],
    checkpoints: [
      { x: 868, y: 252 },
      { x: goalBase - 220, y: 252 },
    ],
    wonder_coins: [
      { id: 1, x: 520, y: 78 },
      { id: 2, x: 1236, y: 92 },
      { id: 3, x: 1444, y: 108 },
    ],
    wonder_buds: [
      { x: 108, y: 232, reward: 'coins' },
      { x: 908, y: 232, reward: 'sparkle' },
    ],
    wonder_flower: { x: 1120, y: 216 },
    wonder_seed: { x: goalBase - 140, y: 160 },
    secret_stashes: [],
    ...(hasTriggers ? { keys: [{ x: 1476, y: 132 }], p_switches: [{ x: 1068, y: 140, duration: 8 }] } : {}),
    ...(spec.twist === 'triggers' ? { clear_condition: 'reach_goal' as const } : {}),
  };
}

export const WORLD2_EXTRA_PHASES: readonly LevelData[] = [
  makeCanopyStage({
    id: 'w2_p2',
    phaseCode: '2-2',
    difficulty: 2,
    lighting: 'misty_dawn',
    name: 'Braided Vine Crossing',
    description: 'Swinging rail platforms and tangled canopy vines above mossy woodland streams.',
    par_time: 60,
    screen_count: 6,
    gaps: [592, 1280],
    twist: 'vines',
  }),
  makeCanopyStage({
    id: 'w2_p3',
    phaseCode: '2-3',
    difficulty: 2,
    lighting: 'golden_hour',
    name: 'Briar Saw Timberline',
    description: 'Sunlit timberline guarded by floor saws, hopping spiders, and woodland birds.',
    par_time: 64,
    screen_count: 6,
    gaps: [608, 1264, 1680],
    twist: 'hazards',
  }),
  makeCanopyStage({
    id: 'w2_p4',
    phaseCode: '2-4',
    difficulty: 3,
    lighting: 'twilight_dusk',
    name: 'Keyroot Shrine Hollow',
    description: 'Track down the Golden Key and trigger the blue P-Switch beneath ancient canopy roots.',
    par_time: 72,
    screen_count: 7,
    gaps: [608, 1264, 1648],
    twist: 'triggers',
  }),
  makeCanopyStage({
    id: 'w2_p5',
    phaseCode: '2-5',
    difficulty: 3,
    lighting: 'alpenglow_sunset',
    name: 'Grand Canopy Gauntlet',
    description: 'Eight-screen overstory finale uniting rails, vines, saws, birds, Key, and P-Switch.',
    par_time: 86,
    screen_count: 8,
    gaps: [608, 1264, 1648, 2240],
    twist: 'gauntlet',
  }),
];
