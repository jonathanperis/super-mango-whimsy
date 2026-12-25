import { describe, expect, test } from 'bun:test';
import fs from 'node:fs';
import path from 'node:path';

const REPO_ROOT = path.resolve(import.meta.dir, '..');

describe('Graphics Milestone 24 — Micro-Geometry Shadow-Call Pruning', () => {
  test('Wonder Bud micro petals, plinth trim ring/cap, bridge handrail ropes, and jspider horn crest skip redundant shadow draws', () => {
    const wonderSrc = fs.readFileSync(path.join(REPO_ROOT, 'src/gameplay/entities/wonder.ts'), 'utf8');
    expect(wonderSrc).toContain('petalMesh.castShadow = false;');
    expect(wonderSrc).toContain('capMesh.castShadow = false;');
    expect(wonderSrc).toContain('mossRing.castShadow = false;');
    // Plinth base keeps grounded shadow intact
    expect(wonderSrc).toContain('baseMesh.castShadow = true;');

    const platSrc = fs.readFileSync(path.join(REPO_ROOT, 'src/gameplay/entities/platforms.ts'), 'utf8');
    expect(platSrc).toContain('ropeMesh.castShadow = false;');
    // Bridge planks and posts keep grounded shadows intact
    expect(platSrc).toContain('postInst.castShadow = true;');
    expect(platSrc).toContain('plankInst.castShadow = true;');

    const enemySrc = fs.readFileSync(path.join(REPO_ROOT, 'src/gameplay/entities/enemies.ts'), 'utf8');
    expect(enemySrc).toContain('crest.castShadow = false;');
  });
});
