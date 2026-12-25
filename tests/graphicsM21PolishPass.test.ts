import { describe, expect, test } from 'bun:test';
import fs from 'node:fs';
import path from 'node:path';
import * as THREE from 'three';
import { buildThermalUpdraftMesh, disposeMagmaBasaltCaches } from '../src/render/biomes/magmaBasalt';
import { buildCastleColonnadeArchProto, disposeObsidianKeepCaches } from '../src/render/biomes/obsidianKeep';

const REPO_ROOT = path.resolve(import.meta.dir, '..');

describe('Graphics Milestone 21 — Mobile HUD, Thermal Updraft Fade, Flora Spike Clearance & Keep Seam', () => {
  test('style.css hides .controls-hint on narrow portrait viewports (max-width: 540px)', () => {
    const css = fs.readFileSync(path.join(REPO_ROOT, 'src/ui/style.css'), 'utf8');
    expect(css).toMatch(/@media\s*\(max-width:\s*540px\)\s*\{[^}]*\.controls-hint\s*\{[^}]*display:\s*none/);
  });

  test('buildThermalUpdraftMesh wraps vertically seamlessly and fades RGB to 0 at top & bottom rows', () => {
    const { mesh, texture } = buildThermalUpdraftMesh(2.0, 4.0);
    const geo = mesh.geometry as THREE.BufferGeometry;
    const pos = geo.attributes.position as THREE.BufferAttribute;
    const col = geo.attributes.color as THREE.BufferAttribute;
    expect(col).toBeDefined();
    expect((mesh.material as THREE.MeshBasicMaterial).vertexColors).toBe(true);
    expect((mesh.material as THREE.MeshBasicMaterial).blending).toBe(THREE.AdditiveBlending);

    let minY = Infinity;
    let maxY = -Infinity;
    for (let i = 0; i < pos.count; i++) {
      minY = Math.min(minY, pos.getY(i));
      maxY = Math.max(maxY, pos.getY(i));
    }
    let sawTop = false;
    let sawBot = false;
    let sawMid = false;
    for (let i = 0; i < pos.count; i++) {
      const y = pos.getY(i);
      const r = col.getX(i);
      if (Math.abs(y - minY) < 1e-4) {
        sawBot = true;
        expect(r).toBeCloseTo(0, 5);
      } else if (Math.abs(y - maxY) < 1e-4) {
        sawTop = true;
        expect(r).toBeCloseTo(0, 5);
      } else if (Math.abs(y) < 0.35) {
        sawMid = true;
        expect(r).toBeGreaterThan(0.95);
      }
    }
    expect(sawTop && sawBot && sawMid).toBe(true);

    const img = texture.image as { width: number; height: number; data: Uint8Array };
    const rowStride = img.width * 4;
    const lastOffset = (img.height - 1) * rowStride;
    for (let x = 0; x < img.width * 4; x++) {
      expect(Math.abs(img.data[x] - img.data[lastOffset + x])).toBeLessThanOrEqual(1);
    }

    geo.dispose();
    (mesh.material as THREE.Material).dispose();
    disposeMagmaBasaltCaches();
  });

  test('buildMeadowFloraCards excludes floor-seated spike_rows (>= FLOOR_Y - 20)', () => {
    const src = fs.readFileSync(path.join(REPO_ROOT, 'src/render/worldBuilder.ts'), 'utf8');
    const fnStart = src.indexOf('function buildMeadowFloraCards(');
    const fnEnd = src.indexOf('const isBlocked =', fnStart);
    expect(fnStart).toBeGreaterThan(-1);
    expect(fnEnd).toBeGreaterThan(fnStart);
    const body = src.slice(fnStart, fnEnd);
    expect(body).toContain('level?.spike_rows');
    expect(body).toContain('FLOOR_Y - 20');
  });

  test('buildCastleColonnadeArchProto has zero side-cap seam normals on upper wall/vault edges and stays under 3500 tris', () => {
    const proto = buildCastleColonnadeArchProto({
      castleBrickAlbedo: null,
      castleBrickNormal: null,
      castleBrickRough: null,
    });
    const triCount = proto.geometry.index
      ? proto.geometry.index.count / 3
      : proto.geometry.attributes.position.count / 3;
    expect(triCount).toBeLessThan(3500);
    const pos = proto.geometry.attributes.position as THREE.BufferAttribute;
    const norm = proto.geometry.attributes.normal as THREE.BufferAttribute;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const y = pos.getY(i);
      if (y > 4.5 && Math.abs(x) > 3.9) {
        expect(Math.abs(norm.getX(i))).toBeLessThanOrEqual(0.5);
      }
    }
    proto.geometry.dispose();
    (proto.material as THREE.Material).dispose();
    disposeObsidianKeepCaches();
  });
});
