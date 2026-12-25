import { describe, expect, test } from 'bun:test';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dir, '..');
const aboutHtml = fs.readFileSync(path.join(ROOT, 'about/index.html'), 'utf8');
const aboutCss = fs.readFileSync(path.join(ROOT, 'src/about/about.css'), 'utf8');
const editorCss = fs.readFileSync(path.join(ROOT, 'src/editor/editor.css'), 'utf8');
const gameCss = fs.readFileSync(path.join(ROOT, 'src/ui/style.css'), 'utf8');

describe('M42 Cross-Surface Audit (/about/, Playtest 2D Overlay, Mobile Landscape 844x390)', () => {
  test('about/index.html accurately lists 7 Worlds and under 4 MB core payload', () => {
    expect(aboutHtml).toContain('data-count="7">7</strong><span>Worlds</span>');
    expect(aboutHtml).not.toContain('data-count="5">5</strong><span>Phases</span>');
    expect(aboutHtml).toContain('ships under 4 MB');
    expect(aboutHtml).not.toContain('ships under 3 MB');
  });

  test('about.css prevents OFFLINE READY dossier seal wrapping on narrow mobile headers', () => {
    const idx = aboutCss.indexOf('.dossier-seal {');
    expect(idx).toBeGreaterThan(-1);
    const slice = aboutCss.slice(idx, idx + 220);
    expect(slice).toContain('white-space: nowrap;');
    expect(slice).toContain('flex-shrink: 0;');
  });

  test('editor.css hides .smw-2d-overlay during Split playtest so it never peeks behind Playtest HUD', () => {
    expect(editorCss).toContain('.smw-split-stage.is-playing .smw-2d-overlay');
  });

  test('style.css clears title badge below progress ribbon and compacts controls hint on 844x390 landscape', () => {
    const mqIdx = gameCss.indexOf('@media (max-height: 500px)');
    expect(mqIdx).toBeGreaterThan(-1);
    const slice = gameCss.slice(mqIdx, mqIdx + 3600);
    expect(slice).toContain('+ 84px');
    expect(slice).toContain('.controls-hint {');
    expect(slice).toContain('white-space: nowrap;');
  });
});
