import { describe, expect, test } from 'bun:test';
import fs from 'node:fs';
import path from 'node:path';

const REPO_ROOT = path.resolve(import.meta.dir, '..');
const ALLOC_RE = /new\s+THREE\.(?:Vector[234]|Color|Matrix[34]|Euler|Quaternion)\b/;

function sliceMethod(src: string, startMarker: string, endMarker: string): string {
  const norm = src.replace(/\r\n/g, '\n');
  const s = norm.indexOf(startMarker);
  expect(s).toBeGreaterThan(-1);
  const e = norm.indexOf(endMarker, s + startMarker.length);
  expect(e).toBeGreaterThan(s);
  return norm.slice(s, e);
}

describe('Graphics Milestone 12 — Studio 3D viewport parity & zero-alloc hot loops', () => {
  test('Studio viewport3d preserves render targets on quality change and decays interaction field in preview', () => {
    const vpSrc = fs.readFileSync(path.join(REPO_ROOT, 'src/editor/viewport3d.ts'), 'utf8');
    expect(vpSrc).toContain('this._composer?.setQuality(next, { preserveRenderTargets: true })');
    expect(vpSrc).toContain('sharedInteractionField.stepDecay(dt)');
  });

  test('chrome.ts stays well under 4,500 LOC cap', () => {
    const chromeSrc = fs.readFileSync(path.join(REPO_ROOT, 'src/editor/chrome.ts'), 'utf8');
    const lines = chromeSrc.split('\n').length;
    expect(lines).toBeLessThan(4500);
  });

  test('hot-loop render and update methods allocate zero temporary THREE math objects', () => {
    const postSrc = fs.readFileSync(path.join(REPO_ROOT, 'src/render/postProcess.ts'), 'utf8');
    expect(postSrc).toContain('renderer.getSize(_tmpComposerSize)');
    const gradeRenderBody = sliceMethod(postSrc, 'class FusedOutputGradePass', 'export function createDioramaComposer');
    expect(ALLOC_RE.test(gradeRenderBody)).toBe(false);

    const fieldSrc = fs.readFileSync(path.join(REPO_ROOT, 'src/render/interactionField.ts'), 'utf8');
    const decayBody = sliceMethod(fieldSrc, 'stepDecay(dt: number)', '/**\n   * Stamp Mango');
    const stampBody = sliceMethod(fieldSrc, 'stampPlayer(', '/**\n   * Stamp a radial');
    expect(ALLOC_RE.test(decayBody)).toBe(false);
    expect(ALLOC_RE.test(stampBody)).toBe(false);

    const lightSrc = fs.readFileSync(path.join(REPO_ROOT, 'src/render/localLights.ts'), 'utf8');
    const lightUpdateBody = sliceMethod(lightSrc, 'private _refreshHeroLights(', 'reset(): void');
    expect(ALLOC_RE.test(lightUpdateBody)).toBe(false);
    expect(lightUpdateBody).not.toContain('.push({');
  });
});
