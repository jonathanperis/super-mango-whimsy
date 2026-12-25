import { describe, expect, test } from 'bun:test';
import fs from 'node:fs';
import path from 'node:path';

const REPO_ROOT = path.resolve(import.meta.dir, '..');

describe('Graphics Milestone 34 — Pause Drawer Responsive Layout & Tab Switching', () => {
  test('style.css clamps .setting-select, stacks select rows on <=480px, and adds divider on .drawer-footer-links', () => {
    const css = fs.readFileSync(path.join(REPO_ROOT, 'src/ui/style.css'), 'utf8');

    const footerStart = css.indexOf('.drawer-footer-links {');
    expect(footerStart).toBeGreaterThan(0);
    const footerBlock = css.slice(footerStart, css.indexOf('}', footerStart));
    expect(footerBlock).toContain('border-top:');

    const selStart = css.indexOf('.setting-select {');
    expect(selStart).toBeGreaterThan(0);
    const selBlock = css.slice(selStart, css.indexOf('}', selStart));
    expect(selBlock).toContain('min-width: 0;');
    expect(selBlock).toContain('max-width: 100%;');

    const mobStart = css.indexOf('@media (max-width: 480px)');
    expect(mobStart).toBeGreaterThan(0);
    const mobBlock = css.slice(mobStart, mobStart + 350);
    expect(mobBlock).toContain('.setting-row:has(.setting-select)');
    expect(mobBlock).toContain('flex-direction: column;');
    expect(mobBlock).toContain('align-items: stretch;');
    expect(mobBlock).toContain('width: 100%;');
  });

  test('main.ts setPaused switches active drawer tab when already paused and drawer is open', () => {
    const src = fs.readFileSync(path.join(REPO_ROOT, 'src/main.ts'), 'utf8');
    const fnStart = src.indexOf('function setPaused(');
    expect(fnStart).toBeGreaterThan(0);
    const body = src.slice(fnStart, fnStart + 420);
    expect(body).toContain('if (next && hud.isDrawerOpen()) hud.openDrawer(tab);');
  });
});
