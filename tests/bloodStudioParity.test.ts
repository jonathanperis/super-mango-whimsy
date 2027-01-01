import { describe, expect, test } from 'bun:test';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dir, '..');
const read = (rel: string) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

describe('Wave 4 Blood Studio Runtime, Security, Snapshots & PWA Parity', () => {
  test('editor/index.html ships full PWA metadata, relative manifest, strict CSP, and zero Three.js refs', () => {
    const html = read('editor/index.html');
    expect(html).toContain('rel="manifest" href="../manifest.webmanifest"');
    expect(html).toContain('name="mobile-web-app-capable" content="yes"');
    expect(html).toContain('name="apple-mobile-web-app-capable" content="yes"');
    expect(html).toContain('name="apple-mobile-web-app-title" content="Mango Studio"');
    expect(html).toContain('rel="apple-touch-icon"');
    expect(html).toContain('sizes="512x512"');
    expect(html).toContain('http-equiv="Content-Security-Policy"');
    expect(html).toContain('src="/src/web-blood/editor.ts"');
    expect(html).not.toMatch(/vendor-three|three\.module|src\/editor\/main\.ts/i);
    expect(fs.existsSync(path.join(ROOT, 'blood/index.html'))).toBe(false);
    expect(fs.existsSync(path.join(ROOT, 'blood/editor/index.html'))).toBe(false);
  });

  test('public/sw.js precaches /, /editor/, and /about/ with zero /blood/, ./draco/, or .ogg entries', () => {
    const sw = read('public/sw.js');
    expect(sw).toContain("'./'");
    expect(sw).toContain("'./editor/'");
    expect(sw).toContain("'./about/'");
    expect(sw).not.toMatch(/\.\/blood\//i);
    expect(sw).not.toMatch(/\.\/draco\//i);
    expect(sw).not.toMatch(/\|ogg\|/i);
  });

  test('studioShell.ts keeps zero Three.js imports and wires full runtime parity hooks', () => {
    const src = read('src/web-blood/studioShell.ts');
    expect(src).not.toMatch(/from\s+['"]three(?:\/|['"])/);
    expect(src).not.toContain('gameCanvas.toDataURL');
    expect(src).toContain('stripEditKeyFromWindowUrl()');
    expect(src).toContain('stripShareParamsFromWindowUrl()');
    expect(src).toContain('loadAutosaveDraft()');
    expect(src).toContain('saveAutosaveDraft(store.level)');
    expect(src).toContain('s.levelVersion === lastLevelVersion && !suppressSealViewportSync');
    expect(src).toContain('captureCanvasSnapshot');
    expect(src).toContain('registerStudioServiceWorker(assetBase)');
    expect(src).toContain('registeredSwScope');
    expect(src).toContain('chrome.openStartHub()');
    expect(src).toContain('syncDocumentTitle()');
    expect(src).toContain('isDigestPersistedVerified');
    expect(src).toContain('computeClearCheckDigest');
    expect(src).toContain('window.innerWidth >= 1100');
    expect(src).toContain("onKeyDown");
    expect(src).toContain("onDrop");
    expect(src).toContain("clearConditionLabel");
    expect(src).toContain("keysCollected: s.keysCollected");
    expect(src).toContain("onGround: s.grounded");
    expect(src).toContain('1600');
    expect(src).toContain('startPlaytestAt(fromCursor ? fromCursor.x : -1, fromCursor ? fromCursor.y : -1, debugOverlay)');
  });

  test('shell.ts isolates Studio typing, skips double URL load, exposes live stats & sync snapshot', () => {
    const src = read('src/web-blood/shell.ts');
    expect(src).toContain('if (!opts.startInStudio)');
    expect(src).toContain('isTypingElement');
    expect(src).toContain('studioPlaytestActive');
    expect(src).toContain('captureCanvasSnapshot:');
    expect(src).toContain('getRenderStats:');
    expect(src).toContain("if (!opts.startInStudio && !shotParam && shouldRegisterServiceWorker() && location.protocol !== 'file:')");
    expect(src).toContain('latestHud.playtestDeaths = u[16]');
    expect(src).toContain('latestHud.grounded = u[18] !== 0');
    expect(src).toContain('latestHud.keysCollected = u[19] & 0xFFFF');
  });

  test('editor.ts reports fatal boot errors to window.__EDITOR_ERROR__', () => {
    const src = read('src/web-blood/editor.ts');
    expect(src).toContain('window.__EDITOR_ERROR__');
  });
});
