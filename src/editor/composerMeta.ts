/**
 * Lightweight metadata for Studio Kishotenketsu Composer segments and Full-Course recipes.
 * Keeps the heavy procedural generators in `composer.ts` behind dynamic `import()`.
 */
import type { LevelData, LightingPreset } from '../level/types';

export type ComposerSegmentId =
  | 'meadow_intro'
  | 'twin_pier_gorge'
  | 'timber_saw_mill'
  | 'pendulum_spire'
  | 'whimsy_canyon'
  | 'skyforge_finale'
  | 'canopy_glade_boughs'
  | 'volcanic_lava_forge';

export type CourseRecipeId = 'sprint_4' | 'classic_6' | 'gauntlet_10';

export interface ComposerSegmentMeta {
  id: ComposerSegmentId;
  name: string;
  subtitle: string;
  actTag: string;
  screens: number;
  difficulty: 1 | 2 | 3 | 4 | 5;
  accentColor: string;
}

export interface AppendSegmentResult {
  level: LevelData;
  addedCount: number;
  skippedGaps: number;
  startX: number;
  endX: number;
}

export interface CourseRecipeSpec {
  id: CourseRecipeId;
  name: string;
  subtitle: string;
  segments: readonly ComposerSegmentId[];
  parTime: number;
  difficulty: 1 | 2 | 3 | 4 | 5;
  defaultLighting: LightingPreset;
}

export const COMPOSER_SEGMENTS_META: readonly ComposerSegmentMeta[] = [
  {
    id: 'meadow_intro',
    name: 'Sunlit Meadow Intro',
    subtitle: 'Low welcoming clay terraces, parabolic coin arcs, Teal Beetle patrol, Green Bouncepad & Whimsy Bud.',
    actTag: 'ACT I · INTRO',
    screens: 2,
    difficulty: 1,
    accentColor: '#58C446',
  },
  {
    id: 'twin_pier_gorge',
    name: 'Twin-Pier Waterfall Gorge',
    subtitle: 'Waterfall river gap with Leaping Fish & Cyan Geyser beside a Twin-Pier Suspension Bridge.',
    actTag: 'ACT II · GORGE',
    screens: 2,
    difficulty: 2,
    accentColor: '#2EC8FF',
  },
  {
    id: 'timber_saw_mill',
    name: 'Timber Saw Mill',
    subtitle: 'Stepped saw terrace, Circular Saw patrol, horizontal steel rail trolley over hazard canyon & Heal Star.',
    actTag: 'ACT III · SAWMILL',
    screens: 2,
    difficulty: 3,
    accentColor: '#94A3B8',
  },
  {
    id: 'pendulum_spire',
    name: 'Pendulum Grand Spire',
    subtitle: '3-tile tall Spire with floor-to-top vine climb, orbiting RECT Spike Block & crumble stone chain.',
    actTag: 'ACT IV · SPIRE',
    screens: 2,
    difficulty: 4,
    accentColor: '#C8A252',
  },
  {
    id: 'whimsy_canyon',
    name: 'Whimsy Bloom Canyon',
    subtitle: 'Whimsy Flower awakening a rainbow WONDER_WAVE island surge leading to a Whimsy Seed shrine.',
    actTag: 'ACT V · WHIMSY',
    screens: 2,
    difficulty: 4,
    accentColor: '#3EF0FF',
  },
  {
    id: 'skyforge_finale',
    name: 'Skyforge Viaduct Finale',
    subtitle: 'Ember geyser elevator, double spring crescendo, Twin-Pier Goal Viaduct & Stepped Goal Stairs.',
    actTag: 'ACT VI · FINALE',
    screens: 2,
    difficulty: 5,
    accentColor: '#FF6B1A',
  },
  {
    id: 'canopy_glade_boughs',
    name: 'Canopy Bough Crossing',
    subtitle: 'Scalloped leaf terraces, wood-base spike bed clear-over, hanging vine pillar & green spring arc.',
    actTag: 'CANOPY · GLADE',
    screens: 2,
    difficulty: 2,
    accentColor: '#33984B',
  },
  {
    id: 'volcanic_lava_forge',
    name: 'Volcanic Lava Forge',
    subtitle: 'Basalt magma crossings, thermal updraft vent, forged circular saw & pendulum axe pillar.',
    actTag: 'VOLCANIC · FORGE',
    screens: 2,
    difficulty: 4,
    accentColor: '#FF6B14',
  },
];

export const COURSE_RECIPES: readonly CourseRecipeSpec[] = [
  {
    id: 'sprint_4',
    name: 'Sunpetal Sprint · 4 Screens',
    subtitle: 'Breezy 4-screen dash from Sunlit Meadow terraces into the Skyforge Viaduct finale.',
    segments: ['meadow_intro', 'skyforge_finale'],
    parTime: 42,
    difficulty: 2,
    defaultLighting: 'sunny',
  },
  {
    id: 'classic_6',
    name: 'Whimsy Meadowland · 6 Screens',
    subtitle: 'Classic 6-screen Kishotenketsu arc: Meadow Intro -> Twin-Pier Gorge -> Skyforge Finale.',
    segments: ['meadow_intro', 'twin_pier_gorge', 'skyforge_finale'],
    parTime: 58,
    difficulty: 3,
    defaultLighting: 'golden_hour',
  },
  {
    id: 'gauntlet_10',
    name: 'Grand Alpine Odyssey · 10 Screens',
    subtitle: 'Full 10-screen 5-Act alpine odyssey linking Intro, Gorge, Sawmill, Whimsy Canyon & Skyforge.',
    segments: ['meadow_intro', 'twin_pier_gorge', 'timber_saw_mill', 'whimsy_canyon', 'skyforge_finale'],
    parTime: 90,
    difficulty: 5,
    defaultLighting: 'alpenglow_sunset',
  },
];
