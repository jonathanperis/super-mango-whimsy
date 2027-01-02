/**
 * Lightweight 7-world campaign header metadata (no stage geometry).
 * Keeps `/` from pulling the 174 kB `src/level/worlds.ts` + `phases/*` payload
 * when all 35 stages are already fetched via `data/campaign_stages.json.gz`.
 */
import { BIOME_THEMES, type BiomeId } from '../themes/registry';

export interface CampaignWorldHeader {
  number: 1 | 2 | 3 | 4 | 5 | 6 | 7;
  id: string;
  biome: BiomeId;
  name: string;
  shortName: string;
  subtitle: string;
  accentColor: string;
  aliases: readonly string[];
}

export const CAMPAIGN_WORLD_HEADERS: readonly CampaignWorldHeader[] = [
  {
    number: 1,
    id: 'world1',
    biome: 'sunpetal_meadow',
    name: 'Sunpetal Meadow',
    shortName: BIOME_THEMES.sunpetal_meadow.shortLabel,
    subtitle: '5 Escalating Phases',
    accentColor: BIOME_THEMES.sunpetal_meadow.accentSwatch,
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
    aliases: ['starlight_whimsy', 'starlight_dreamspire', 'custom_starlight_dreamspire', 'whimsy'],
  },
];

export function findCampaignWorldHeader(key?: number | string | null): CampaignWorldHeader | null {
  if (key === null || key === undefined) return null;
  if (typeof key === 'number') {
    return CAMPAIGN_WORLD_HEADERS.find((w) => w.number === key) ?? null;
  }
  const norm = key.trim().toLowerCase();
  if (!norm) return null;
  for (const w of CAMPAIGN_WORLD_HEADERS) {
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
