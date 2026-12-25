import { describe, expect, test } from 'bun:test';
import fs from 'node:fs';
import path from 'node:path';

const REPO_ROOT = path.resolve(import.meta.dir, '..');

describe('Graphics Milestone 26 — /about/ Hero Stage Clearance & HD Craft Pack Integrity', () => {
  test('src/about/about.css reserves >= 300px bottom diorama stage clearance on desktop hero', () => {
    const css = fs.readFileSync(path.join(REPO_ROOT, 'src/about/about.css'), 'utf8');
    const heroMatch = css.match(/\.hero\s*\{[^}]*padding:\s*\d+px\s+\d+px\s+(\d+)px;/);
    expect(heroMatch).not.toBeNull();
    const bottomPad = Number(heroMatch![1]);
    expect(bottomPad).toBeGreaterThanOrEqual(300);
    expect(css).toContain('min-height: max(880px, 100svh);');
    // Mobile rule retains comfortable unobstructed terrace clearance
    expect(css).toMatch(/padding:\s*68px\s+14px\s+252px;/);
  });

  test('desktop/assets-hd/manifest.json has 100% existing files on disk and stays under 250 MB when generated locally', () => {
    const hdDir = path.join(REPO_ROOT, 'desktop/assets-hd');
    const manifestPath = path.join(hdDir, 'manifest.json');
    if (!fs.existsSync(manifestPath)) {
      // desktop/assets-hd/manifest.json and baked HD packs are gitignored on CI web-only checkouts.
      expect(fs.existsSync(path.join(hdDir, 'README.md'))).toBe(true);
      return;
    }
    const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
    expect(manifest.totalBytes).toBeLessThan(250 * 1024 * 1024);

    let count = 0;
    for (const bucket of ['textures', 'heights', 'craftMaps', 'models'] as const) {
      const entries = Object.entries(manifest[bucket] || {});
      expect(entries.length).toBeGreaterThan(0);
      for (const [, rawVal] of entries) {
        const val = rawVal as string | { file?: string; ktx2?: string; glb?: string; path?: string };
        const rel = String(typeof val === 'string' ? val : (val.file || val.ktx2 || val.glb || val.path || '')).replace(/^hd\//, '');
        expect(rel.length).toBeGreaterThan(0);
        expect(fs.existsSync(path.join(hdDir, rel))).toBe(true);
        count++;
      }
    }
    expect(Object.keys(manifest.textures).length).toBe(56);
    expect(Object.keys(manifest.models).length).toBe(48);
    expect(count).toBeGreaterThanOrEqual(120);
  });
});
