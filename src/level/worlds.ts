/**
 * Canonical Multi-World Campaign Registry (Worlds 1–6).
 *
 * Single source of truth for playable campaign stages, short URL routing
 * (`?stage=1-1..6-1`, `?world=1..6`), and Level Studio starter templates.
 * World 1 stays in `src/level/world1.ts` unchanged for full backward compatibility.
 */
import { BIOME_THEMES, resolveLevelBiomeId, type BiomeId } from '../themes/registry';
import type { LevelData } from './types';
import { WORLD1_PHASE_1, WORLD_1_META, WORLD_1_PHASES } from './world1';
import {
  DEFAULT_CAMPAIGN_PHYSICS,
  WORLD2_PHASE_1,
  WORLD3_PHASE_1,
  WORLD4_PHASE_1,
  WORLD5_PHASE_1,
  WORLD6_PHASE_1,
  WORLD7_PHASE_1,
} from './worldOpeners';
import { WORLD2_EXTRA_PHASES } from './phases/world2';
import { WORLD3_EXTRA_PHASES } from './phases/world3';
import { WORLD4_EXTRA_PHASES } from './phases/world4';
import { WORLD5_EXTRA_PHASES } from './phases/world5';
import { WORLD6_EXTRA_PHASES } from './phases/world6';
import { WORLD7_EXTRA_PHASES } from './phases/world7';

export {
  DEFAULT_CAMPAIGN_PHYSICS,
  WORLD2_PHASE_1,
  WORLD3_PHASE_1,
  WORLD4_PHASE_1,
  WORLD5_PHASE_1,
  WORLD6_PHASE_1,
  WORLD7_PHASE_1,
};

export interface CampaignWorldMeta {
  number: number;
  id: string;
  biome: BiomeId;
  name: string;
  shortName: string;
  subtitle: string;
  accentColor: string;
  phases: readonly LevelData[];
  aliases: readonly string[];
}

export const CAMPAIGN_WORLDS: readonly CampaignWorldMeta[] = [
  {
    number: WORLD_1_META.number,
    id: WORLD_1_META.id,
    biome: 'sunpetal_meadow',
    name: WORLD_1_META.name,
    shortName: BIOME_THEMES.sunpetal_meadow.shortLabel,
    subtitle: WORLD_1_META.subtitle,
    accentColor: BIOME_THEMES.sunpetal_meadow.accentSwatch,
    phases: WORLD_1_PHASES,
    aliases: ['sunpetal_meadow', 'meadow'],
  },
  {
    number: 2,
    id: 'world2',
    biome: 'canopy_glade',
    name: 'Canopy Glade',
    shortName: BIOME_THEMES.canopy_glade.shortLabel,
    subtitle: '5 Phases · Sun-Dappled Overstory',
    accentColor: BIOME_THEMES.canopy_glade.accentSwatch,
    phases: [WORLD2_PHASE_1, ...WORLD2_EXTRA_PHASES],
    aliases: ['canopy_glade', 'canopy_glade_hollow', 'custom_canopy_glade_hollow'],
  },
  {
    number: 3,
    id: 'world3',
    biome: 'magma_basalt',
    name: 'Magma Basalt Depths',
    shortName: BIOME_THEMES.magma_basalt.shortLabel,
    subtitle: '5 Phases · Molten Basalt Caldera',
    accentColor: BIOME_THEMES.magma_basalt.accentSwatch,
    phases: [WORLD3_PHASE_1, ...WORLD3_EXTRA_PHASES],
    aliases: ['magma_basalt', 'magma_basalt_caldera', 'custom_magma_basalt_caldera'],
  },
  {
    number: 4,
    id: 'world4',
    biome: 'cloudspire_skyway',
    name: 'Cloudspire Skyway',
    shortName: BIOME_THEMES.cloudspire_skyway.shortLabel,
    subtitle: '5 Phases · Cumulus Sky Islands',
    accentColor: BIOME_THEMES.cloudspire_skyway.accentSwatch,
    phases: [WORLD4_PHASE_1, ...WORLD4_EXTRA_PHASES],
    aliases: ['cloudspire_skyway', 'cloudspire_skyway_heights', 'custom_cloudspire_skyway_heights'],
  },
  {
    number: 5,
    id: 'world5',
    biome: 'obsidian_keep',
    name: 'Obsidian Keep',
    shortName: BIOME_THEMES.obsidian_keep.shortLabel,
    subtitle: '5 Phases · Vaulted Gothic Fortress',
    accentColor: BIOME_THEMES.obsidian_keep.accentSwatch,
    phases: [WORLD5_PHASE_1, ...WORLD5_EXTRA_PHASES],
    aliases: ['obsidian_keep', 'obsidian_keep_citadel', 'custom_obsidian_keep_citadel'],
  },
  {
    number: 6,
    id: 'world6',
    biome: 'frostbite_glacier',
    name: 'Frostbite Glacier',
    shortName: BIOME_THEMES.frostbite_glacier.shortLabel,
    subtitle: '5 Phases · Aurora Ice Peaks',
    accentColor: BIOME_THEMES.frostbite_glacier.accentSwatch,
    phases: [WORLD6_PHASE_1, ...WORLD6_EXTRA_PHASES],
    aliases: ['frostbite_glacier', 'frostbite_glacier_peaks', 'custom_frostbite_glacier_peaks'],
  },
  {
    number: 7,
    id: 'world7',
    biome: 'starlight_whimsy',
    name: 'Starlight Whimsy',
    shortName: BIOME_THEMES.starlight_whimsy.shortLabel,
    subtitle: '5 Phases · Celestial Dreamspire',
    accentColor: BIOME_THEMES.starlight_whimsy.accentSwatch,
    phases: [WORLD7_PHASE_1, ...WORLD7_EXTRA_PHASES],
    aliases: ['starlight_whimsy', 'starlight_dreamspire', 'custom_starlight_dreamspire', 'whimsy'],
  },
];

export const ALL_CAMPAIGN_STAGES: readonly LevelData[] = CAMPAIGN_WORLDS.flatMap((w) => w.phases);

function findCampaignWorldByKey(key?: number | string | null): CampaignWorldMeta | null {
  if (key === null || key === undefined) return null;
  if (typeof key === 'number') {
    return CAMPAIGN_WORLDS.find((w) => w.number === key) ?? null;
  }
  const norm = key.trim().toLowerCase();
  if (!norm) return null;
  for (const w of CAMPAIGN_WORLDS) {
    if (
      String(w.number) === norm ||
      `w${w.number}` === norm ||
      w.id === norm ||
      `world-${w.number}` === norm ||
      w.biome === norm ||
      w.aliases.includes(norm)
    ) {
      return w;
    }
  }
  return null;
}

/** Look up campaign world metadata by world number, alias (`w5`, `world5`), or biome ID. Defaults to World 1. */
export function getCampaignWorld(key?: number | string | null): CampaignWorldMeta {
  return findCampaignWorldByKey(key) ?? CAMPAIGN_WORLDS[0];
}

/** Resolve any campaign stage by id (`w1_p1`..`w7_p1`), phaseCode (`1-1`..`7-1`), legacy World 1 index (`1`..`5`), or world/biome alias. */
export function findCampaignStage(key?: string | null): LevelData | null {
  if (!key) return null;
  const norm = key.trim().toLowerCase();
  if (!norm) return null;

  for (const lvl of ALL_CAMPAIGN_STAGES) {
    if (lvl.id.toLowerCase() === norm || (lvl.phaseCode && lvl.phaseCode.toLowerCase() === norm)) {
      return lvl;
    }
  }
  if (norm === 'w1_p5') {
    return WORLD_1_PHASES[4] ?? null;
  }
  for (let i = 0; i < WORLD_1_PHASES.length; i++) {
    if (String(i + 1) === norm) {
      return WORLD_1_PHASES[i];
    }
  }
  // Allow world/biome/template aliases (avoid overriding bare `'1'..'5'` handled above as legacy World 1 phase index)
  if (!/^[1-5]$/.test(norm)) {
    const world = findCampaignWorldByKey(norm);
    if (world && world.phases.length > 0) {
      return world.phases[0];
    }
  }
  return null;
}

export function getCampaignStage(key?: string | null): LevelData {
  return findCampaignStage(key) ?? WORLD1_PHASE_1;
}

/** Resolve boot stage from `?stage=` and `?world=` query params (`stage` takes precedence over `world`). */
export function resolveCampaignBootStage(
  stageParam?: string | null,
  worldParam?: string | null,
): { level: LevelData; matched: boolean } {
  const cleanStage = (stageParam ?? '').trim();
  if (cleanStage) {
    const found = findCampaignStage(cleanStage);
    if (found) return { level: found, matched: true };
    return { level: WORLD1_PHASE_1, matched: false };
  }
  const cleanWorld = (worldParam ?? '').trim();
  if (cleanWorld) {
    const world = findCampaignWorldByKey(cleanWorld);
    if (world && world.phases.length > 0) {
      return { level: world.phases[0], matched: true };
    }
    return { level: WORLD1_PHASE_1, matched: false };
  }
  return { level: WORLD1_PHASE_1, matched: false };
}

/** Return the next stage across the canonical 1–7 (35-stage) campaign chain, or `null` after `7-5`. */
export function getNextCampaignStage(currentId: string): LevelData | null {
  const idx = ALL_CAMPAIGN_STAGES.findIndex((p) => p.id === currentId || p.phaseCode === currentId);
  if (idx < 0 || idx + 1 >= ALL_CAMPAIGN_STAGES.length) return null;
  return ALL_CAMPAIGN_STAGES[idx + 1];
}

/** Resolve canonical world number (`1..7`) for any campaign or custom stage. */
export function getWorldNumberForLevel(level: LevelData): number {
  if (typeof level.world === 'number' && level.world >= 1 && level.world <= 7) {
    return level.world;
  }
  return BIOME_THEMES[resolveLevelBiomeId(level)].worldNumber;
}
