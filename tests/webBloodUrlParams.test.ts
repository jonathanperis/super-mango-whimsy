import { describe, expect, test } from 'bun:test';
import fs from 'node:fs';
import path from 'node:path';
import { buildStudioCarryOverHref, parseBloodLaunchParams } from '../src/web-blood/urlParams';
import { googleAnalyticsPlugin, shouldSuppressAnalyticsConsent } from '../vite.config';

const REPO_ROOT = path.resolve(import.meta.dir, '..');

describe('Wave 17 Blood Web URL params & PWA/isolation invariants', () => {
  test('parses query and hash params for stage, world, level, pack, editKey, shot, and backend', () => {
    const q = parseBloodLaunchParams('?pack=smwp1z.abc&backend=webgpu&shot=spawn', '#editKey=k123');
    expect(q.pack).toBe('smwp1z.abc');
    expect(q.level).toBeNull();
    expect(q.editKey).toBe('k123');
    expect(q.backend).toBe('webgpu');
    expect(q.shot).toBe('spawn');

    const h = parseBloodLaunchParams('', '#level=smw1z.xyz&stage=3-2&world=3&backend=webgl2');
    expect(h.level).toBe('smw1z.xyz');
    expect(h.stage).toBe('3-2');
    expect(h.world).toBe('3');
    expect(h.backend).toBe('webgl2');

    const hq = parseBloodLaunchParams('', '#?pack=smwp1z.hashpack&editKey=hk');
    expect(hq.pack).toBe('smwp1z.hashpack');
    expect(hq.editKey).toBe('hk');

    const invalid = parseBloodLaunchParams('?world=9&backend=vulkan', '');
    expect(invalid.world).toBeNull();
    expect(invalid.backend).toBe('auto');
  });

  test('builds Studio carry-over hrefs respecting creator lock and pack precedence', () => {
    expect(buildStudioCarryOverHref({})).toBe('./editor/');
    expect(buildStudioCarryOverHref({ levelCode: 'smw1z.a b', editKey: 'k+1' })).toBe(
      './editor/?level=smw1z.a%20b#editKey=k%2B1',
    );
    expect(buildStudioCarryOverHref({ packCode: 'smwp1z.p', levelCode: 'smw1z.l' })).toBe(
      './editor/?pack=smwp1z.p',
    );
    expect(
      buildStudioCarryOverHref({ packCode: 'smwp1z.p', editKey: 'secret', canEditInStudio: false }),
    ).toBe('./editor/');
  });

  test('legacy /blood/ preview routes are removed and package.json has zero three deps', () => {
    expect(fs.existsSync(path.join(REPO_ROOT, 'blood/index.html'))).toBe(false);
    expect(fs.existsSync(path.join(REPO_ROOT, 'blood/editor/index.html'))).toBe(false);
    const pkg = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, 'package.json'), 'utf8'));
    for (const sect of ['dependencies', 'devDependencies', 'optionalDependencies', 'peerDependencies']) {
      const deps = pkg[sect] ?? {};
      expect('three' in deps).toBe(false);
      expect('@types/three' in deps).toBe(false);
    }
  });

  test('src/web-blood/** has zero runtime three imports', () => {
    const dir = path.join(REPO_ROOT, 'src/web-blood');
    const files: string[] = [];
    const walk = (d: string) => {
      for (const ent of fs.readdirSync(d, { withFileTypes: true })) {
        const full = path.join(d, ent.name);
        if (ent.isDirectory()) walk(full);
        else if (/\.(ts|js|mjs)$/.test(ent.name)) files.push(full);
      }
    };
    walk(dir);
    expect(files.length).toBeGreaterThan(0);
    for (const f of files) {
      const txt = fs.readFileSync(f, 'utf8');
      expect(txt).not.toMatch(/from\s+['"]three(\/[^'"]*)?['"]/);
      expect(txt).not.toMatch(/import\s+['"]three(\/[^'"]*)?['"]/);
    }
  });

  test('production / and /editor/ mount Blood + Fletch Wasm32 with dynamic getAssetRoot()', () => {
    const rootHtml = fs.readFileSync(path.join(REPO_ROOT, 'index.html'), 'utf8');
    const editorHtml = fs.readFileSync(path.join(REPO_ROOT, 'editor/index.html'), 'utf8');
    const bloodMainTs = fs.readFileSync(path.join(REPO_ROOT, 'src/web-blood/main.ts'), 'utf8');
    const studioShellTs = fs.readFileSync(path.join(REPO_ROOT, 'src/web-blood/studioShell.ts'), 'utf8');

    expect(rootHtml).toContain('src="/src/web-blood/main.ts"');
    expect(rootHtml).not.toContain('src="/src/main.ts"');
    expect(rootHtml).toContain('rel="canonical" href="https://jonathanperis.dev/super-mango-whimsy/"');
    expect(rootHtml).toContain('rel="manifest" href="./manifest.webmanifest"');
    expect(rootHtml).toContain('http-equiv="Content-Security-Policy"');

    expect(editorHtml).toContain('src="/src/web-blood/editor.ts"');
    expect(editorHtml).not.toContain('src="/src/editor/main.ts"');
    expect(editorHtml).toContain('rel="manifest" href="../manifest.webmanifest"');
    expect(editorHtml).toContain('http-equiv="Content-Security-Policy"');

    expect(bloodMainTs).toContain('getAssetRoot()');
    expect(studioShellTs).toContain('getAssetRoot()');
    expect(studioShellTs).not.toContain("'../../'");
  });

  test('suppresses analytics consent banner on webdriver, shot, and clean routes only', () => {
    expect(shouldSuppressAnalyticsConsent('', '', false)).toBe(false);
    expect(shouldSuppressAnalyticsConsent('?stage=1-1', '', false)).toBe(false);
    expect(shouldSuppressAnalyticsConsent('?clean=0', '', false)).toBe(false);
    expect(
      shouldSuppressAnalyticsConsent('', '', false, 'Mozilla/5.0 AppleWebKit/537.36 Chrome/159.0.0.0 Safari/537.36'),
    ).toBe(false);

    expect(shouldSuppressAnalyticsConsent('', '', true)).toBe(true);
    expect(
      shouldSuppressAnalyticsConsent('', '', false, 'Mozilla/5.0 AppleWebKit/537.36 HeadlessChrome/159.0.0.0 Safari/537.36'),
    ).toBe(true);
    expect(shouldSuppressAnalyticsConsent('?shot=spawn', '', false)).toBe(true);
    expect(shouldSuppressAnalyticsConsent('?shot', '', false)).toBe(true);
    expect(shouldSuppressAnalyticsConsent('', '#shot=1', false)).toBe(true);
    expect(shouldSuppressAnalyticsConsent('', '#?shot=goal', false)).toBe(true);
    expect(shouldSuppressAnalyticsConsent('?clean=1', '', false)).toBe(true);
    expect(shouldSuppressAnalyticsConsent('', '#clean=1', false)).toBe(true);

    const plugin = googleAnalyticsPlugin('G-TEST123456');
    const transform = plugin.transformIndexHtml as (html: string) => string;
    const out = transform('<!doctype html><html><head></head><body></body></html>');
    const scriptMatch = out.match(/<script data-ga-id="[^"]+">([\s\S]*?)<\/script>/);
    expect(scriptMatch).not.toBeNull();
    expect(() => new Function(scriptMatch![1])).not.toThrow();
    expect(out).toContain('id="analytics-consent"');
    expect(out).toContain('navigator.webdriver');
    expect(out).toContain('HeadlessChrome');
    expect(out).toContain("q.has('shot')");
    expect(out).toContain("h.has('shot')");
    expect(out).toContain("q.get('clean') === '1'");
    expect(out).toContain("h.get('clean') === '1'");
    expect(out).toContain("gtag('consent', 'default'");
    expect(out).not.toContain("location.search.includes('shot=')");
  });
});
