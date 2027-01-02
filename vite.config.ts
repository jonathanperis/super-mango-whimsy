import { defineConfig, loadEnv, type Plugin } from 'vite';

const GA_ID_PATTERN = /^G-[A-Z0-9]+$/i;

export function shouldSuppressAnalyticsConsent(
  search: string,
  hash: string,
  isWebDriver: boolean,
  userAgent = '',
): boolean {
  if (isWebDriver || userAgent.includes('HeadlessChrome')) return true;
  const rawHash = (hash || '').startsWith('#') ? hash.slice(1) : (hash || '');
  const hashQuery = rawHash.startsWith('?') ? rawHash.slice(1) : rawHash;
  const q = new URLSearchParams(search || '');
  const h = new URLSearchParams(hashQuery);
  return q.has('shot') || h.has('shot') || q.get('clean') === '1' || h.get('clean') === '1';
}

export function googleAnalyticsPlugin(rawId: string): Plugin {
  return {
    name: 'super-mango-ga4',
    transformIndexHtml(html) {
      const trimmed = rawId.trim();
      if (!GA_ID_PATTERN.test(trimmed) || /^G-X+$/i.test(trimmed)) return html;
      const gaId = trimmed.toUpperCase();
      const styleSnippet = `    <style>
      .analytics-consent {
        position: fixed;
        right: max(1rem, env(safe-area-inset-right));
        bottom: max(1rem, env(safe-area-inset-bottom));
        z-index: 9999;
        box-sizing: border-box;
        width: min(23rem, calc(100vw - 2rem));
        padding: 1rem 1.1rem 1.1rem;
        border: 2px solid #f4f1ea;
        background: #16181f;
        color: #f4f1ea;
        box-shadow: 0 8px 24px rgb(0 0 0 / 0.45);
        font-family: system-ui, -apple-system, sans-serif;
      }
      .analytics-consent[hidden] { display: none; }
      .analytics-consent-title { margin: 0 0 0.35rem; font: 700 1.05rem/1.2 inherit; }
      .analytics-consent-text { margin: 0 0 0.9rem; font-size: 0.92rem; line-height: 1.45; }
      .analytics-consent-actions { display: flex; flex-wrap: wrap; gap: 0.6rem; }
      .analytics-consent-actions button {
        min-height: 44px;
        padding: 0.5rem 1rem;
        border: 2px solid #f4f1ea;
        border-radius: 4px;
        font: 700 0.95rem/1 inherit;
        cursor: pointer;
      }
      .analytics-consent-accept { background: #f5c542; color: #16181f; }
      .analytics-consent-decline { background: #16181f; color: #f4f1ea; }
      .analytics-settings-btn {
        background: none;
        border: 0;
        padding: 0;
        color: inherit;
        font: inherit;
        text-decoration: underline;
        cursor: pointer;
      }
    </style>`;
      const bodySnippet = `    <section id="analytics-consent" class="analytics-consent" aria-labelledby="analytics-consent-title" hidden>
      <p id="analytics-consent-title" class="analytics-consent-title">Analytics</p>
      <p class="analytics-consent-text">
        Can we count your visit with Google Analytics? It stays off, with no cookies, unless you accept.
      </p>
      <div class="analytics-consent-actions">
        <button type="button" class="analytics-consent-accept" data-consent="granted">Accept</button>
        <button type="button" class="analytics-consent-decline" data-consent="denied">Decline</button>
      </div>
    </section>
    <script data-ga-id="${gaId}">
      (() => {
        const scriptEl = document.currentScript;
        const id = scriptEl && scriptEl.dataset ? (scriptEl.dataset.gaId || '').trim() : '';
        if (!/^G-[A-Z0-9]+$/i.test(id)) return;
        const rawHash = (location.hash || '').startsWith('#') ? location.hash.slice(1) : (location.hash || '');
        const hashQuery = rawHash.startsWith('?') ? rawHash.slice(1) : rawHash;
        const q = new URLSearchParams(location.search || '');
        const h = new URLSearchParams(hashQuery);
        const isHeadless = (navigator.userAgent || '').indexOf('HeadlessChrome') !== -1;
        if (navigator.webdriver || isHeadless || q.has('shot') || h.has('shot') || q.get('clean') === '1' || h.get('clean') === '1') return;
        const STORAGE_KEY = 'jonathanperis.analytics-consent';
        window.dataLayer = window.dataLayer || [];
        function gtag() { window.dataLayer.push(arguments); }
        gtag('consent', 'default', {
          ad_storage: 'denied',
          ad_user_data: 'denied',
          ad_personalization: 'denied',
          analytics_storage: 'denied',
          functionality_storage: 'denied',
          personalization_storage: 'denied',
          security_storage: 'denied',
        });

        let loaded = false;
        const load = () => {
          if (loaded) return;
          loaded = true;
          window.gtag = gtag;
          gtag('js', new Date());
          gtag('config', id);
          const s = document.createElement('script');
          s.async = true;
          s.src = 'https://www.googletagmanager.com/gtag/js?id=' + encodeURIComponent(id);
          s.onload = () => { if (read() !== 'granted') clearCookies(); };
          document.head.appendChild(s);
        };
        const read = () => {
          try { return localStorage.getItem(STORAGE_KEY); } catch { return null; }
        };
        const write = (value) => {
          try { localStorage.setItem(STORAGE_KEY, value); } catch { /* Ask again next visit. */ }
        };
        const clearCookies = () => {
          for (const cookie of document.cookie.split(';')) {
            const name = cookie.split('=')[0].trim();
            if (name === '_ga' || name.startsWith('_ga_')) {
              for (const domain of ['', '; domain=' + location.hostname, '; domain=.' + location.hostname]) {
                document.cookie = name + '=; max-age=0; path=/' + domain;
              }
            }
          }
        };

        const banner = document.getElementById('analytics-consent');
        const apply = (choice) => {
          if (choice === 'granted') {
            window.gtag = gtag;
            gtag('consent', 'update', { analytics_storage: 'granted' });
            load();
          } else {
            if (loaded) {
              gtag('consent', 'update', { analytics_storage: 'denied' });
              delete window.gtag;
            }
            clearCookies();
          }
        };

        const saved = read();
        if (saved === 'granted' || saved === 'denied') apply(saved);
        else if (banner) banner.hidden = false;

        let opener = null;
        const closeBanner = () => {
          if (!banner) return;
          banner.hidden = true;
          if (opener instanceof HTMLElement && !opener.hidden) {
            opener.focus();
          } else if (document.activeElement instanceof HTMLElement && banner.contains(document.activeElement)) {
            document.activeElement.blur();
          }
          opener = null;
        };

        if (banner) {
          banner.addEventListener('click', (event) => {
            const target = event.target instanceof Element ? event.target.closest('[data-consent]') : null;
            const choice = target && target.getAttribute('data-consent');
            if (!choice) return;
            write(choice);
            apply(choice);
            closeBanner();
          });
          banner.addEventListener('keydown', (event) => {
            if (event.key === 'Escape') closeBanner();
          });
        }
        for (const button of document.querySelectorAll('[data-analytics-settings]')) {
          button.hidden = false;
          button.addEventListener('click', () => {
            if (!banner) return;
            opener = button;
            banner.hidden = false;
            const first = banner.querySelector('[data-consent]');
            if (first instanceof HTMLElement) first.focus();
          });
        }
      })();
    </script>`;
      return html
        .replace('</head>', () => `${styleSnippet}\n  </head>`)
        .replace('</body>', () => `${bodySnippet}\n  </body>`);
    },
  };
}

function fnv1aHex(input: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(8, '0');
}

function fnv1aHexBytes(input: Uint8Array): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    h ^= input[i];
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(8, '0');
}

function serviceWorkerVersionPlugin(): Plugin {
  let rootDir = '.';
  let outDir = 'dist';
  let bundleParts: string[] = [];
  let buildStamp = '';
  return {
    name: 'super-mango-sw-version',
    apply: 'build',
    configResolved(config) {
      rootDir = config.root;
      outDir = config.build.outDir;
    },
    generateBundle(_options, bundle) {
      bundleParts = [];
      for (const fileName of Object.keys(bundle).sort()) {
        const item = bundle[fileName];
        const contentHash =
          item.type === 'chunk'
            ? fnv1aHex(item.code)
            : typeof item.source === 'string'
              ? fnv1aHex(item.source)
              : fnv1aHexBytes(item.source);
        const size =
          item.type === 'chunk'
            ? item.code.length
            : typeof item.source === 'string'
              ? item.source.length
              : item.source.byteLength;
        bundleParts.push(`${fileName}:${size}:${contentHash}`);
      }
      buildStamp = fnv1aHex(bundleParts.join('|'));
    },
    async closeBundle() {
      const fsMod = 'node:' + 'fs';
      const pathMod = 'node:' + 'path';
      const fs = (await import(/* @vite-ignore */ fsMod)) as {
        existsSync(p: string): boolean;
        readdirSync(p: string): string[];
        statSync(p: string): { isDirectory(): boolean; size: number };
        readFileSync(p: string): Uint8Array;
        readFileSync(p: string, enc: string): string;
        writeFileSync(p: string, data: string, enc: string): void;
      };
      const path = (await import(/* @vite-ignore */ pathMod)) as {
        resolve(...segs: string[]): string;
        join(...segs: string[]): string;
      };
      const publicDir = path.resolve(rootDir, 'public');
      const allParts = [...bundleParts];
      const pushFileHash = (relPath: string) => {
        const abs = path.join(publicDir, relPath);
        if (!fs.existsSync(abs)) return;
        const st = fs.statSync(abs);
        if (st.isDirectory()) return;
        const bytes = fs.readFileSync(abs);
        allParts.push(`public/${relPath}:${bytes.byteLength}:${fnv1aHexBytes(bytes)}`);
      };
      const walkPublicDir = (relDir: string) => {
        const absDir = path.join(publicDir, relDir);
        if (!fs.existsSync(absDir)) return;
        const entries = [...fs.readdirSync(absDir)].sort();
        for (const entry of entries) {
          const rel = relDir ? `${relDir}/${entry}` : entry;
          const abs = path.join(publicDir, rel);
          const st = fs.statSync(abs);
          if (st.isDirectory()) {
            walkPublicDir(rel);
          } else {
            pushFileHash(rel);
          }
        }
      };
      pushFileHash('wasm/mango_web.wasm.gz');
      if (fs.existsSync(path.join(publicDir, 'data'))) {
        for (const entry of [...fs.readdirSync(path.join(publicDir, 'data'))].sort()) {
          if (entry.startsWith('campaign_stages.json')) pushFileHash(`data/${entry}`);
        }
      }
      walkPublicDir('models');
      walkPublicDir('textures');
      walkPublicDir('audio');
      const swPath = path.join(path.resolve(rootDir, outDir), 'sw.js');
      if (!fs.existsSync(swPath)) return;
      const stamp = allParts.length > 0 ? fnv1aHex(allParts.sort().join('|')) : (buildStamp || 'static00');
      const src = fs.readFileSync(swPath, 'utf8');
      fs.writeFileSync(swPath, src.replaceAll('__BUILD_HASH__', stamp), 'utf8');
    },
  };
}

function editorTrailingSlashPlugin(): Plugin {
  const attach = (middlewares: {
    use: (fn: (req: any, res: any, next: (err?: unknown) => void) => void) => void;
  }) => {
    middlewares.use((req, res, next) => {
      const url = typeof req?.url === 'string' ? req.url : '';
      const qIdx = url.indexOf('?');
      const pathname = qIdx >= 0 ? url.slice(0, qIdx) : url;
      const search = qIdx >= 0 ? url.slice(qIdx) : '';
      if (pathname === '/editor' || pathname === '/about') {
        res.statusCode = 302;
        res.setHeader('Location', `${pathname}/${search}`);
        res.end();
        return;
      }
      next();
    });
  };
  return {
    name: 'super-mango-editor-trailing-slash',
    configureServer(server) {
      attach(server.middlewares);
    },
    configurePreviewServer(server) {
      attach(server.middlewares);
    },
  };
}

const NON_HTML_ASSET_EXT =
  /\.(?:js|mjs|cjs|css|map|json|webmanifest|png|jpe?g|webp|gif|svg|ico|avif|woff2?|ttf|otf|eot|glb|gltf|wasm|mp3|wav|mp4|webm|txt|xml|pdf)$/i;

function notFoundPreviewFallbackPlugin(): Plugin {
  let rootDir = '.';
  let outDir = 'dist';
  return {
    name: 'super-mango-404-preview-fallback',
    configResolved(config) {
      rootDir = config.root;
      outDir = config.build.outDir;
    },
    configurePreviewServer(server) {
      return () => {
        server.middlewares.use(async (req: any, res: any, next: (err?: unknown) => void) => {
          const method = (req?.method || 'GET').toUpperCase();
          if (method !== 'GET' && method !== 'HEAD') {
            next();
            return;
          }
          const rawUrl = typeof req?.url === 'string' ? req.url : '';
          const qIdx = rawUrl.indexOf('?');
          const pathname = qIdx >= 0 ? rawUrl.slice(0, qIdx) : rawUrl;
          let decodedPath = pathname;
          try {
            decodedPath = decodeURIComponent(pathname);
          } catch {
            // Keep raw pathname if percent-encoding is malformed
          }

          const fsMod = 'node:' + 'fs';
          const pathMod = 'node:' + 'path';
          const fs = (await import(/* @vite-ignore */ fsMod)) as {
            existsSync(p: string): boolean;
            statSync(p: string): { isFile(): boolean };
            readFileSync(p: string, enc: string): string;
          };
          const path = (await import(/* @vite-ignore */ pathMod)) as {
            resolve(...segs: string[]): string;
            join(...segs: string[]): string;
            sep: string;
          };

          const distRoot = path.resolve(rootDir, outDir);
          const relPath = decodedPath.replace(/^\/+/, '');
          if (relPath) {
            const candidate = path.resolve(distRoot, relPath);
            const insideDist = candidate === distRoot || candidate.startsWith(distRoot + path.sep);
            if (insideDist && fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
              next();
              return;
            }
          }

          const lastSegment = decodedPath.slice(decodedPath.lastIndexOf('/') + 1);
          const accept = typeof req.headers?.accept === 'string' ? req.headers.accept : '';
          const isMissingAsset = NON_HTML_ASSET_EXT.test(lastSegment);
          const hasExt = /\.[a-z0-9]+$/i.test(lastSegment);
          const wantsHtml =
            !isMissingAsset && (accept.includes('text/html') || !hasExt || /\.html?$/i.test(lastSegment));
          if (!wantsHtml) {
            next();
            return;
          }

          const notFoundPath = path.join(distRoot, '404.html');
          if (!fs.existsSync(notFoundPath)) {
            next();
            return;
          }

          const html = fs.readFileSync(notFoundPath, 'utf8');
          res.statusCode = 404;
          res.setHeader('Content-Type', 'text/html; charset=utf-8');
          res.end(method === 'HEAD' ? undefined : html);
        });
      };
    },
  };
}

function webPrunePlugin(): Plugin {
  let rootDir = '.';
  let outDir = 'dist';
  const MAX_WEB_BYTES = 12_000_000;
  return {
    name: 'super-mango-web-prune',
    apply: 'build',
    configResolved(config) {
      rootDir = config.root;
      outDir = config.build.outDir;
    },
    async closeBundle() {
      const fsMod = 'node:' + 'fs';
      const pathMod = 'node:' + 'path';
      const fs = (await import(/* @vite-ignore */ fsMod)) as {
        existsSync(p: string): boolean;
        readdirSync(p: string): string[];
        statSync(p: string): { isDirectory(): boolean; size: number };
        unlinkSync(p: string): void;
        rmdirSync(p: string): void;
      };
      const path = (await import(/* @vite-ignore */ pathMod)) as {
        resolve(...segs: string[]): string;
        join(...segs: string[]): string;
      };
      const outRoot = path.resolve(rootDir, outDir);
      if (!fs.existsSync(outRoot)) return;

      // Remove raw campaign_stages.json (Blood Wasm32 web fetches compressed .json.gz).
      const rawStages = path.join(outRoot, 'data/campaign_stages.json');
      if (fs.existsSync(rawStages)) fs.unlinkSync(rawStages);

      // Remove 12 unreferenced WebP textures (kept in public/textures/ for desktop HD KTX2 baking only).
      // Keep textures/terracotta_clay_albedo.webp because about/index.html displays it as a PBR swatch.
      const unusedWebTextures = [
        'textures/grass_turf_rough.webp',
        'textures/river_boulders_albedo.webp',
        'textures/terracotta_clay_normal.webp',
        'textures/organic_earth_rough.webp',
        'textures/felt_wool_normal.webp',
        'textures/terracotta_clay_rough.webp',
        'textures/canopy_leaf_rough.webp',
        'textures/whimsy_cap_rough.webp',
        'textures/glacier_snow_rough.webp',
        'textures/basalt_cap_rough.webp',
        'textures/castle_brick_rough.webp',
        'textures/cloud_turf_rough.webp',
      ];
      for (const rel of unusedWebTextures) {
        const p = path.join(outRoot, rel);
        if (fs.existsSync(p)) fs.unlinkSync(p);
      }

      // When gzipped binary model packs exist, prune redundant raw .glb files from dist/models/.
      const w1Pack = path.join(outRoot, 'models/w1_models.pack.gz');
      const extraPack = path.join(outRoot, 'models/extra_models.pack.gz');
      if (fs.existsSync(w1Pack) && fs.existsSync(extraPack)) {
        for (const sub of ['models/world', 'models/characters']) {
          const dir = path.join(outRoot, sub);
          if (!fs.existsSync(dir)) continue;
          for (const name of fs.readdirSync(dir)) {
            if (name.endsWith('.glb')) fs.unlinkSync(path.join(dir, name));
          }
          if (fs.readdirSync(dir).length === 0) fs.rmdirSync(dir);
        }
      }

      let totalBytes = 0;
      let fileCount = 0;
      const walk = (dir: string) => {
        for (const name of fs.readdirSync(dir)) {
          const full = path.join(dir, name);
          const st = fs.statSync(full);
          if (st.isDirectory()) walk(full);
          else {
            totalBytes += st.size;
            fileCount += 1;
          }
        }
      };
      walk(outRoot);
      const mb = (totalBytes / 1_000_000).toFixed(2);
      console.log(`[web-build] ${outDir}: ${totalBytes} bytes (${mb} MB, ${fileCount} files)`);
      if (totalBytes > MAX_WEB_BYTES) {
        throw new Error(
          `[web-build] ${outDir} exceeded 12.0 MB budget (${mb} MB > 12.00 MB)`,
        );
      }
    },
  };
}

export default defineConfig(async ({ mode }) => {
  const env = loadEnv(mode, '.', ['PUBLIC_', 'VITE_']);
  const pathMod = 'node:' + 'path';
  const urlMod = 'node:' + 'url';
  const { resolve, dirname } = (await import(/* @vite-ignore */ pathMod)) as {
    resolve(...segs: string[]): string;
    dirname(p: string): string;
  };
  const { fileURLToPath } = (await import(/* @vite-ignore */ urlMod)) as {
    fileURLToPath(u: string): string;
  };
  const __dirname = dirname(fileURLToPath(import.meta.url));
  const inputs: Record<string, string> = {
    main: resolve(__dirname, 'index.html'),
    editor: resolve(__dirname, 'editor/index.html'),
    about: resolve(__dirname, 'about/index.html'),
  };
  return {
    appType: 'mpa' as const,
    base: './',
    plugins: [
      editorTrailingSlashPlugin(),
      notFoundPreviewFallbackPlugin(),
      webPrunePlugin(),
      googleAnalyticsPlugin(env.PUBLIC_GA_ID ?? ''),
      serviceWorkerVersionPlugin(),
    ],
    assetsInclude: ['**/*.glb', '**/*.wasm'],
    server: {
      port: 5173,
      strictPort: false,
    },
    preview: {
      port: 4173,
      strictPort: false,
    },
    build: {
      outDir: 'dist',
      target: 'es2022',
      sourcemap: false,
      chunkSizeWarningLimit: 760,
      rollupOptions: {
        input: inputs,
        output: {
          manualChunks(id: string) {
            if (id.includes('vite/preload-helper')) {
              return 'vite-preload';
            }
            if (id.includes('/src/themes/')) {
              return 'engine-themes';
            }
            if (
              (id.includes('/src/core/') && !id.includes('/src/core/swPolicy.')) ||
              id.includes('/src/level/coordinates.') ||
              id.includes('/src/level/clearConditions.') ||
              id.includes('/src/level/worldMeta.') ||
              id.includes('/src/web-blood/gpuProfiler.') ||
              id.includes('/src/ui/themeColorSync.')
            ) {
              return 'engine-core';
            }
            if (id.includes('/src/physics/')) {
              return 'engine-physics';
            }
          },
        },
      },
    },
  };
});
