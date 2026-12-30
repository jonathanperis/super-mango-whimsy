/**
 * Pure URL query & hash parser for Blood Web (`/blood/`) and Studio carry-over link builder.
 * Zero DOM or Three.js dependencies so `/blood/` and unit tests share one canonical path.
 */
import type { LightingPreset } from '../level/types';
import { CAMPAIGN_WORLDS } from '../level/worlds';

const VALID_LIGHTING_PRESETS: ReadonlySet<string> = new Set([
  'sunny',
  'misty_dawn',
  'golden_hour',
  'twilight_dusk',
  'alpenglow_sunset',
]);

function isValidWorldParam(raw: string | null): boolean {
  if (!raw) return false;
  const norm = raw.trim().toLowerCase();
  return CAMPAIGN_WORLDS.some(
    (w) =>
      String(w.number) === norm ||
      `w${w.number}` === norm ||
      w.id === norm ||
      `world-${w.number}` === norm ||
      w.biome === norm ||
      w.aliases.includes(norm),
  );
}

export interface ParsedBloodLaunchParams {
  stage: string | null;
  world: string | null;
  level: string | null;
  pack: string | null;
  editKey: string | null;
  shot: string | null;
  lighting: LightingPreset | null;
  clean: boolean;
  backend: 'auto' | 'webgpu' | 'webgl2';
}

export interface StudioCarryOverOptions {
  packCode?: string | null;
  levelCode?: string | null;
  editKey?: string | null;
  canEditInStudio?: boolean;
}

function parseHashParams(rawHash: string): URLSearchParams {
  const cleaned = (rawHash || '').replace(/^#/, '').replace(/^\?/, '');
  return new URLSearchParams(cleaned);
}

function firstNonEmpty(a: string | null, b: string | null): string | null {
  const av = (a ?? '').trim();
  if (av) return av;
  const bv = (b ?? '').trim();
  return bv || null;
}

export function parseBloodLaunchParams(search: string, hash: string): ParsedBloodLaunchParams {
  const q = new URLSearchParams(search || '');
  const h = parseHashParams(hash || '');
  const rawBackend = firstNonEmpty(q.get('backend'), h.get('backend'));
  const backend: 'auto' | 'webgpu' | 'webgl2' =
    rawBackend === 'webgpu' || rawBackend === 'webgl2' ? rawBackend : 'auto';
  const rawWorld = firstNonEmpty(q.get('world'), h.get('world'));
  const world = isValidWorldParam(rawWorld) ? rawWorld : null;
  const rawLighting = firstNonEmpty(q.get('lighting'), h.get('lighting'))?.toLowerCase() ?? null;
  const lighting: LightingPreset | null =
    rawLighting && VALID_LIGHTING_PRESETS.has(rawLighting) ? (rawLighting as LightingPreset) : null;
  const clean = firstNonEmpty(q.get('clean'), h.get('clean')) === '1';

  return {
    stage: firstNonEmpty(q.get('stage'), h.get('stage')),
    world,
    level: firstNonEmpty(q.get('level'), h.get('level')),
    pack: firstNonEmpty(q.get('pack'), h.get('pack')),
    editKey: firstNonEmpty(h.get('editKey'), q.get('editKey')),
    shot: firstNonEmpty(q.get('shot'), h.get('shot')),
    lighting,
    clean,
    backend,
  };
}

export function buildStudioCarryOverHref(opts: StudioCarryOverOptions): string {
  if (opts.canEditInStudio === false) return './editor/';
  const packCode = (opts.packCode ?? '').trim();
  const levelCode = (opts.levelCode ?? '').trim();
  const editKey = (opts.editKey ?? '').trim();
  const keyHash = editKey ? `#editKey=${encodeURIComponent(editKey)}` : '';
  if (packCode) return `./editor/?pack=${encodeURIComponent(packCode)}${keyHash}`;
  if (levelCode) return `./editor/?level=${encodeURIComponent(levelCode)}${keyHash}`;
  return './editor/';
}
