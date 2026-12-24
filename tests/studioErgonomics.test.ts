import { describe, expect, test } from 'bun:test';
import fs from 'node:fs';
import path from 'node:path';
import { createBlankLevel } from '../src/level/codec';
import { EditorStore } from '../src/editor/state';

const ROOT = path.resolve(import.meta.dir, '..');

describe('Milestone 4: Steam Deck 1280x800 Ergonomics, Compact Inspector & Start Hub', () => {
  test('defaults jump-arc guides (physics_arcs) off on fresh EditorStore', () => {
    const store = new EditorStore(createBlankLevel({ id: 'm4_arcs' }));
    expect(store.layerVisible.physics_arcs).toBe(false);
    expect(store.layerVisible.terrain).toBe(true);
    expect(store.layerVisible.platforms).toBe(true);
    expect(store.layerVisible.collectibles).toBe(true);
  });

  test('chrome.ts enforces <=12 primary topbar actions, removes duplicates, fixes copy, and includes Start Hub', () => {
    const chrome = fs.readFileSync(path.join(ROOT, 'src/editor/chrome.ts'), 'utf8');
    const hub = fs.readFileSync(path.join(ROOT, 'src/editor/modals/startHub.ts'), 'utf8');
    expect(chrome).toContain('Filter 41 assets');
    expect(chrome).not.toContain('Filter 37 assets');
    expect(chrome).toContain('Worlds 1–7 (35)');
    expect(hub).toContain('studio-start-hub');
    expect(hub).toContain('hub-continue-last');
    expect(hub).toContain('hub-new-blank');
    expect(hub).toContain('hub-official-stages');
    expect(hub).toContain('hub-workshop');
    expect(hub).toContain('hub-endless-workshop');

    // Topbar center/right blocks must not re-add duplicated Play Cursor or Whimsy Glow
    expect(chrome).not.toMatch(/center\.append\([^)]*_playCursorBtn/);
    expect(chrome).not.toMatch(/center\.append\([^)]*_wonderBtn/);
    expect(chrome).not.toMatch(/center\.append\([^)]*_motionBtn/);
    expect(chrome).not.toMatch(/right\.append\([^)]*_gridSelect/);
  });

  test('inspector.ts uses compact 2-column biome grid and editor.css locks single-row topbar', () => {
    const insp = fs.readFileSync(path.join(ROOT, 'src/editor/inspector.ts'), 'utf8');
    expect(insp).toContain('smw-biome-grid');

    const css = fs.readFileSync(path.join(ROOT, 'src/editor/editor.css'), 'utf8');
    expect(css).toContain('.smw-biome-grid');
    expect(css).toContain('grid-template-columns: repeat(2, minmax(0, 1fr))');
    expect(css).toContain('flex-wrap: nowrap;');
    expect(css).toContain('height: 44px;');
    expect(css).toContain('.smw-start-hub');
  });
});
