import { describe, expect, test } from 'bun:test';
import fs from 'node:fs';
import path from 'node:path';
import { CAMPAIGN_WORLD_HEADERS, findCampaignWorldHeader } from '../src/level/worldMeta';
import { CAMPAIGN_WORLDS } from '../src/level/worlds';
import { EXTRA_BIOME_MODELS, WORLD1_MODELS, unpackModelPack } from '../src/web-blood/assets';

const ROOT = path.resolve(import.meta.dir, '..');

describe('Wave 50a Cold-Start, Model Pack & Bundle Hygiene', () => {
  test('CAMPAIGN_WORLD_HEADERS matches CAMPAIGN_WORLDS 7/7 with zero drift', () => {
    expect(CAMPAIGN_WORLD_HEADERS.length).toBe(7);
    expect(CAMPAIGN_WORLDS.length).toBe(7);
    for (let i = 0; i < 7; i += 1) {
      const h = CAMPAIGN_WORLD_HEADERS[i];
      const w = CAMPAIGN_WORLDS[i];
      expect(h.number).toBe(w.number);
      expect(h.id).toBe(w.id);
      expect(h.biome).toBe(w.biome);
      expect(h.name).toBe(w.name);
      expect(h.shortName).toBe(w.shortName);
      expect(h.subtitle).toBe(w.subtitle);
      expect(h.accentColor).toBe(w.accentColor);
      expect([...h.aliases]).toEqual([...w.aliases]);
    }
    expect(findCampaignWorldHeader('w5')?.number).toBe(5);
    expect(findCampaignWorldHeader('whimsy')?.number).toBe(7);
    expect(findCampaignWorldHeader('unknown')).toBeNull();
  });

  test('unpackModelPack validates SMWP binary archive and round-trips entries cleanly', () => {
    const k1 = new TextEncoder().encode('mango');
    const p1 = new Uint8Array([1, 2, 3, 4, 5]);
    const k2 = new TextEncoder().encode('coin');
    const p2 = new Uint8Array([9, 8, 7]);
    const total = 8 + 8 + k1.length + p1.length + 8 + k2.length + p2.length;
    const buf = new ArrayBuffer(total);
    const u8 = new Uint8Array(buf);
    const dv = new DataView(buf);
    u8.set([0x53, 0x4d, 0x57, 0x50], 0);
    dv.setUint32(4, 2, true);
    let off = 8;
    dv.setUint16(off, k1.length, true);
    u8[off + 2] = 1;
    dv.setUint32(off + 4, p1.length, true);
    off += 8;
    u8.set(k1, off); off += k1.length;
    u8.set(p1, off); off += p1.length;
    dv.setUint16(off, k2.length, true);
    u8[off + 2] = 0;
    dv.setUint32(off + 4, p2.length, true);
    off += 8;
    u8.set(k2, off); off += k2.length;
    u8.set(p2, off);

    const parsed = unpackModelPack(buf);
    expect(parsed.length).toBe(2);
    expect(parsed[0].key).toBe('mango');
    expect(parsed[0].animated).toBe(true);
    expect([...parsed[0].bytes]).toEqual([1, 2, 3, 4, 5]);
    expect(parsed[1].key).toBe('coin');
    expect(parsed[1].animated).toBe(false);
    expect([...parsed[1].bytes]).toEqual([9, 8, 7]);

    expect(() => unpackModelPack(new ArrayBuffer(4))).toThrow();
  });

  test('shell.ts and about/main.ts stay decoupled from worlds.ts, runtime codecs, and bridge.ts', () => {
    const shellSrc = fs.readFileSync(path.join(ROOT, 'src/web-blood/shell.ts'), 'utf8');
    expect(shellSrc).not.toMatch(/^import\s+.*from\s+['"]\.\.\/level\/worlds['"]/m);
    expect(shellSrc).not.toMatch(/^import\s+.*from\s+['"]\.\.\/level\/creatorsPlayground['"]/m);
    expect(shellSrc).not.toMatch(/^import\s+(?!type\b).*from\s+['"]\.\.\/level\/codec['"]/m);
    expect(shellSrc).not.toMatch(/^import\s+(?!type\b).*from\s+['"]\.\.\/level\/packCodec['"]/m);
    expect(shellSrc).not.toMatch(/^import\s+(?!type\b).*from\s+['"]\.\.\/level\/creatorAuth['"]/m);
    expect(shellSrc).toContain('WebAssembly.instantiateStreaming');

    const aboutSrc = fs.readFileSync(path.join(ROOT, 'src/about/main.ts'), 'utf8');
    expect(aboutSrc).not.toContain('../platform/bridge');
    expect(aboutSrc).toContain('../core/swPolicy');

    const assetsSrc = fs.readFileSync(path.join(ROOT, 'src/web-blood/assets.ts'), 'utf8');
    expect(assetsSrc).toContain('willReadFrequently: true');
  });

  test('index.html and editor/index.html preload Wasm, stages, and W1 model pack with SVG icon first', () => {
    const idx = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
    expect(idx).toContain('rel="preload" href="./wasm/mango_web.wasm.gz" as="fetch"');
    expect(idx).toContain('rel="preload" href="./data/campaign_stages.json.gz" as="fetch"');
    expect(idx).toContain('rel="preload" href="./models/w1_models.pack.gz" as="fetch"');
    expect(idx.indexOf('icon_mango.svg')).toBeLessThan(idx.indexOf('icon_192.png'));

    const ed = fs.readFileSync(path.join(ROOT, 'editor/index.html'), 'utf8');
    expect(ed).toContain('rel="preload" href="../wasm/mango_web.wasm.gz" as="fetch"');
    expect(ed).toContain('rel="preload" href="../data/campaign_stages.json.gz" as="fetch"');
    expect(ed).toContain('rel="preload" href="../models/w1_models.pack.gz" as="fetch"');
    expect(ed.indexOf('icon_mango.svg')).toBeLessThan(ed.indexOf('icon_192.png'));

    const iconSize = fs.statSync(path.join(ROOT, 'public/ui/icon_192.png')).size;
    expect(iconSize).toBeLessThan(16384);
  });

  test('packed model archives isolate World 1 from Extra Biome models and dist prunes redundant raw assets', () => {
    const w1PackPath = path.join(ROOT, 'public/models/w1_models.pack.gz');
    const extraPackPath = path.join(ROOT, 'public/models/extra_models.pack.gz');
    const requireBuilt = process.env.REQUIRE_WASM_RUNTIME_TEST === '1';
    if (requireBuilt) {
      expect(fs.existsSync(w1PackPath)).toBe(true);
      expect(fs.existsSync(extraPackPath)).toBe(true);
    }
    if (fs.existsSync(w1PackPath) && fs.existsSync(extraPackPath)) {
      const w1Raw = new Uint8Array(Bun.gunzipSync(new Uint8Array(fs.readFileSync(w1PackPath))));
      const extraRaw = new Uint8Array(Bun.gunzipSync(new Uint8Array(fs.readFileSync(extraPackPath))));
      const w1Entries = unpackModelPack(w1Raw.buffer);
      const extraEntries = unpackModelPack(extraRaw.buffer);
      expect(w1Entries.map((e) => e.key)).toEqual(WORLD1_MODELS.map((m) => m.key));
      expect(extraEntries.map((e) => e.key)).toEqual(EXTRA_BIOME_MODELS.map((m) => m.key));
      const extraKeySet = new Set(EXTRA_BIOME_MODELS.map((m) => m.key));
      for (const e of w1Entries) {
        expect(extraKeySet.has(e.key)).toBe(false);
        expect(e.bytes.byteLength).toBeGreaterThan(100);
      }
    }

    const distAbout = path.join(ROOT, 'dist/about/index.html');
    if (fs.existsSync(distAbout)) {
      const aboutHtml = fs.readFileSync(distAbout, 'utf8');
      expect(aboutHtml).not.toContain('engine-core');
      expect(fs.existsSync(path.join(ROOT, 'dist/textures/grass_turf_rough.webp'))).toBe(false);
      expect(fs.existsSync(path.join(ROOT, 'dist/models/w1_models.pack.gz'))).toBe(true);
      expect(fs.existsSync(path.join(ROOT, 'dist/models/world/pine_tree.glb'))).toBe(false);
      const assetsDir = path.join(ROOT, 'dist/assets');
      const shellChunk = fs.readdirSync(assetsDir).find((f) => /^shell-.*\.js$/.test(f));
      expect(shellChunk).toBeDefined();
      const shellCode = fs.readFileSync(path.join(assetsDir, shellChunk!), 'utf8');
      expect(shellCode).not.toContain('Canopy Glade Hollow');
      expect(shellCode).not.toContain('Sun-dappled forest canopy with overlapping leaf turf');
    }
  });
});
