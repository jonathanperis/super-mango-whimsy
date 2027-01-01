/**
 * Pure Steam Workshop helpers: tag building, content parsing, and unlocked remix attribution.
 * Zero DOM or desktop dependencies so Web & Desktop builds share identical logic.
 */
import { normalizeLevelData } from '../level/codec';
import { normalizeCoursePack, type CoursePack } from '../level/packCodec';
import type { LevelData } from '../level/types';
import { resolveLevelBiomeId } from '../themes/registry';

export type ParsedWorkshopContent =
  | { kind: 'stage'; level: LevelData }
  | { kind: 'pack'; pack: CoursePack };

export function buildWorkshopTags(
  level: LevelData,
  kind: 'stage' | 'course-pack',
): string[] {
  const tags: string[] = [];
  const biome = resolveLevelBiomeId(level);
  tags.push(biome);
  const diff = Math.max(1, Math.min(5, Math.round(Number(level.difficulty ?? 2))));
  tags.push(`difficulty-${diff}`);
  const clearCond = (level as LevelData & { clear_condition?: string }).clear_condition;
  if (clearCond && clearCond !== 'reach_goal') {
    tags.push(clearCond);
  }
  tags.push(kind);
  return Array.from(new Set(tags));
}

const MAX_WORKSHOP_JSON_BYTES = 4 * 1024 * 1024;

export function parseWorkshopContent(rawJson: string): ParsedWorkshopContent {
  const src = String(rawJson || '');
  if (new TextEncoder().encode(src).byteLength > MAX_WORKSHOP_JSON_BYTES) {
    throw new Error(`Workshop JSON exceeds maximum allowed size (${MAX_WORKSHOP_JSON_BYTES} bytes).`);
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(src);
  } catch (err) {
    throw new Error(`Invalid Workshop JSON: ${err instanceof Error ? err.message : 'parse error'}`);
  }
  if (parsed && typeof parsed === 'object' && Array.isArray((parsed as Record<string, unknown>).stages)) {
    return { kind: 'pack', pack: normalizeCoursePack(parsed) };
  }
  return { kind: 'stage', level: normalizeLevelData(parsed) };
}

export function buildRemixFromWorkshopContent(
  rawJson: string,
  originalAuthor: string,
): ParsedWorkshopContent {
  const author = (originalAuthor || 'Unknown Creator').trim();
  const parsed = parseWorkshopContent(rawJson);
  if (parsed.kind === 'pack') {
    const pack = parsed.pack;
    const baseName = pack.name.replace(/\s*\(Remix\)$/i, '').trim() || 'Workshop Pack';
    const remixed: CoursePack = {
      ...pack,
      id: `remix_${pack.id}`,
      name: `${baseName} (Remix)`,
      description: appendRemixAttribution(pack.description, author),
      creatorSeal: undefined,
      stages: pack.stages.map((s) => ({
        ...s,
        creatorSeal: undefined,
      })),
    };
    return { kind: 'pack', pack: remixed };
  }
  const lvl = parsed.level;
  const baseName = lvl.name.replace(/\s*\(Remix\)$/i, '').trim() || 'Workshop Stage';
  const remixed: LevelData = {
    ...lvl,
    id: `remix_${lvl.id}`,
    name: `${baseName} (Remix)`,
    description: appendRemixAttribution(lvl.description, author),
    creatorSeal: undefined,
  };
  return { kind: 'stage', level: remixed };
}

function appendRemixAttribution(desc: string, author: string): string {
  const note = `Remixed from ${author}.`;
  const trimmed = (desc || '').trim();
  if (!trimmed) return note;
  if (trimmed.includes(note)) return trimmed;
  return `${trimmed} ${note}`.slice(0, 2000);
}
