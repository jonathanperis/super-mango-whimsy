import { describe, expect, test } from 'bun:test';
import fs from 'node:fs';
import path from 'node:path';
import * as THREE from 'three';
import { _makeSpiderShadow, placeShadow } from '../src/gameplay/entities/enemies';

const ROOT = path.resolve(import.meta.dir, '..');
const platformsSrc = fs.readFileSync(path.join(ROOT, 'src/gameplay/entities/platforms.ts'), 'utf8');
const entitiesIdxSrc = fs.readFileSync(path.join(ROOT, 'src/gameplay/entities/index.ts'), 'utf8');

describe('Graphics Milestone 45 — Batched Enemy Contact Shadows & Biome Rail Yokes', () => {
  test('_makeSpiderShadow batches slots into one InstancedMesh, supports hide/show/place, and grows dynamically', () => {
    const group = new THREE.Group();
    const shadowGeo = new THREE.CircleGeometry(0.4, 16);
    const shadowMat = new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.7 });
    const ctx: any = {
      group,
      _shadowGeo: shadowGeo,
      _shadowMat: shadowMat,
      _shadowInst: null,
      _shadowCount: 0,
    };

    const s0 = _makeSpiderShadow(ctx);
    const s1 = _makeSpiderShadow(ctx);
    expect(group.children.length).toBe(1);
    expect(ctx._shadowInst.name).toBe('Inst_EnemyContactShadows');
    expect(ctx._shadowInst.count).toBe(2);

    placeShadow(s0, 4.5, 1.0, 0.0, 0);
    const m = new THREE.Matrix4();
    const pos = new THREE.Vector3();
    const quat = new THREE.Quaternion();
    const scl = new THREE.Vector3();
    ctx._shadowInst.getMatrixAt(0, m);
    m.decompose(pos, quat, scl);
    expect(pos.x).toBeCloseTo(4.5, 4);
    expect(scl.x).toBeCloseTo(1.0, 4);

    s0.visible = false;
    ctx._shadowInst.getMatrixAt(0, m);
    m.decompose(pos, quat, scl);
    expect(scl.x).toBeCloseTo(0, 5);

    s0.visible = true;
    ctx._shadowInst.getMatrixAt(0, m);
    m.decompose(pos, quat, scl);
    expect(scl.x).toBeCloseTo(1.0, 4);

    // Grow dynamically beyond initial 32-slot capacity with zero stale proxy references
    for (let i = 2; i < 36; i++) _makeSpiderShadow(ctx);
    expect(group.children.length).toBe(1);
    expect(ctx._shadowInst.count).toBe(36);
    expect(ctx._shadowInst.instanceMatrix.count).toBeGreaterThanOrEqual(64);
    placeShadow(s1, 9.25, 2.0, 0.0, 60);
    ctx._shadowInst.getMatrixAt(1, m);
    m.decompose(pos, quat, scl);
    expect(pos.x).toBeCloseTo(9.25, 4);

    ctx._shadowInst.dispose();
    shadowGeo.dispose();
    shadowMat.dispose();
  });

  test('entities/index.ts resets _shadowInst cleanly and platforms.ts merges biome rail yokes', () => {
    expect(entitiesIdxSrc).toContain('this._shadowInst.dispose();');
    expect(entitiesIdxSrc).toContain('this._shadowInst = null;');
    expect(entitiesIdxSrc).toContain('this._shadowCount = 0;');
    expect(platformsSrc).toContain('const mergedSkirt = mergeGeometries(normPair, false);');
    expect(platformsSrc).toContain("if (attr === 'color' && allHaveColor) continue;");
  });
});
