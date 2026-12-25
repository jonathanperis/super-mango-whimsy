import { describe, expect, test } from 'bun:test';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dir, '..');
const chromeSrc = fs.readFileSync(path.join(ROOT, 'src/editor/chrome.ts'), 'utf8');
const cssSrc = fs.readFileSync(path.join(ROOT, 'src/editor/editor.css'), 'utf8');

describe('M41 Studio Outline Multi-Select & 1280x800 Playtest / 2D Toolbar Layout', () => {
  test('chrome.ts supports Shift/Ctrl/Cmd toggleSelection multi-select in Outline list', () => {
    const idx = chromeSrc.indexOf('outline-item-${item.kind}-${item.ref.index}');
    expect(idx).toBeGreaterThan(-1);
    const slice = chromeSrc.slice(idx, idx + 850);
    expect(slice).toContain('if (ev.shiftKey || ev.metaKey || ev.ctrlKey)');
    expect(slice).toContain('this._store.toggleSelection(item.ref);');
    expect(slice).toContain('this._store.setSelection([item.ref]);');
  });

  test('editor.css prevents 2D toolbar right-edge clipping and keeps playtest HUD compact at 1280x800', () => {
    expect(cssSrc).toContain('border-radius: 14px;');
    const mqStart = cssSrc.indexOf('@media (max-width: 1360px) and (min-width: 769px)');
    expect(mqStart).toBeGreaterThan(-1);
    const mqSlice = cssSrc.slice(mqStart, mqStart + 1400);
    expect(mqSlice).toContain('flex-wrap: wrap;');
    expect(mqSlice).toContain('.smw-2d-overlay .smw-grid-select');

    // Playtest HUD 1280x800 override must appear AFTER base .smw-playtest-hud to win CSS cascade
    const basePtIdx = cssSrc.indexOf('\n.smw-playtest-hud {');
    const ptMqIdx = cssSrc.lastIndexOf('@media (max-width: 1360px) and (min-width: 769px)');
    expect(basePtIdx).toBeGreaterThan(-1);
    expect(ptMqIdx).toBeGreaterThan(basePtIdx);
    const ptMqSlice = cssSrc.slice(ptMqIdx, ptMqIdx + 1200);
    expect(ptMqSlice).toContain('.smw-playtest-hud');
    expect(ptMqSlice).toContain('flex-wrap: nowrap;');
    expect(ptMqSlice).toContain('border-radius: 12px;');
    expect(ptMqSlice).toContain('.smw-playtest-hud .smw-btn-xs');
  });
});
