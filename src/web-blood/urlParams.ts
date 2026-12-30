/**
 * Pure URL query & hash parser for Blood Web (`/blood/`) and Studio carry-over link builder.
 * Zero DOM or Three.js dependencies so `/blood/` and unit tests share one canonical path.
 */

export interface ParsedBloodLaunchParams {
  stage: string | null;
  world: string | null;
  level: string | null;
  pack: string | null;
  editKey: string | null;
  shot: string | null;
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
  const world = rawWorld && /^[1-7]$/.test(rawWorld) ? rawWorld : null;

  return {
    stage: firstNonEmpty(q.get('stage'), h.get('stage')),
    world,
    level: firstNonEmpty(q.get('level'), h.get('level')),
    pack: firstNonEmpty(q.get('pack'), h.get('pack')),
    editKey: firstNonEmpty(h.get('editKey'), q.get('editKey')),
    shot: firstNonEmpty(q.get('shot'), h.get('shot')),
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
