import { describe, expect, test } from 'bun:test';
import fs from 'node:fs';
import path from 'node:path';

const REPO_ROOT = path.resolve(import.meta.dir, '..');

describe('Graphics Milestone 29 — Main-Pass Draw Batching & Mobile /about/ Scrim', () => {
  test('platforms.ts merges all 4 bridge rope tubes into one deformed mesh per bridge', () => {
    const src = fs.readFileSync(path.join(REPO_ROOT, 'src/gameplay/entities/platforms.ts'), 'utf8');
    expect(src).toContain('const mergedRopeGeo = mergeGeometries(ropeGeos, false);');
    expect(src).toContain('ropeMesh.name = `BridgeRopes_${ctx._bridges.length}`;');
    expect(src).toContain('const w = weights ? weights[vi] : weight;');
    expect(src).not.toContain('const lowTube = new THREE.Mesh(lowGeo, ropeMat);');
  });

  test('wonder.ts batches Wonder Bud crown petals via InstancedMesh and merges Wonder Flower shrine plinth stone', () => {
    const src = fs.readFileSync(path.join(REPO_ROOT, 'src/gameplay/entities/wonder.ts'), 'utf8');
    expect(src).toContain("new THREE.InstancedMesh(ctx._budCrownPetalGeo, crownPetalMat, 5)");
    expect(src).toContain("crownPetalInst.name = 'WonderBudCrownPetalsInst';");
    expect(src).toContain('_syncBudPetalInstances(crownPetalInst, 0.44);');
    expect(src).toContain('const mergedStoneGeo = mergeGeometries([baseGeo, capGeo], false);');
    expect(src).toContain("stoneMesh.name = 'WonderFlowerShrineStone';");
  });

  test('about.css enriches mobile hero-scrim contrast behind .hero-lede without darkening lower diorama', () => {
    const css = fs.readFileSync(path.join(REPO_ROOT, 'src/about/about.css'), 'utf8');
    const mobStart = css.indexOf('@media (max-width: 640px)');
    expect(mobStart).toBeGreaterThan(0);
    const mobBody = css.slice(mobStart, mobStart + 900);
    expect(mobBody).toContain('.hero-scrim');
    expect(mobBody).toContain('transparent 72%');
  });
});
