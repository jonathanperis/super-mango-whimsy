/* Build-versioned offline PWA Service Worker for Super Mango Whimsy 3D Diorama. */
const CACHE_NAME = 'super-mango-whimsy-__BUILD_HASH__';
const BIOME_CACHE_NAME = 'super-mango-whimsy-biomes-__BUILD_HASH__';
const MAX_BIOME_CACHE_ENTRIES = 160;
const MAX_CACHE_URLS_PER_MSG = 64;
const CANONICAL_NAV_KEYS = new Set([
  './',
  './index.html',
  './editor/',
  './editor/index.html',
  './about/',
  './about/index.html',
  './blood/',
  './blood/index.html',
  './blood/editor/',
  './blood/editor/index.html',
]);

function offlineResponse() {
  return new Response('Offline', {
    status: 503,
    statusText: 'Offline',
    headers: { 'Content-Type': 'text/plain; charset=utf-8' },
  });
}

async function trimBiomeCache(cache) {
  try {
    const keys = await cache.keys();
    if (keys.length <= MAX_BIOME_CACHE_ENTRIES) return;
    const dropCount = keys.length - MAX_BIOME_CACHE_ENTRIES;
    for (let i = 0; i < dropCount; i++) {
      await cache.delete(keys[i]);
    }
  } catch {
    // Best-effort LRU eviction
  }
}

function isBiomeRuntimeAssetPath(pathname) {
  return (
    pathname.includes('/models/') ||
    pathname.includes('/textures/') ||
    pathname.includes('/audio/')
  );
}

const CORE_ASSETS = [
  './',
  './index.html',
  './editor/',
  './editor/index.html',
  './about/',
  './about/index.html',
  './blood/',
  './blood/index.html',
  './blood/editor/',
  './blood/editor/index.html',
  './manifest.webmanifest',
  './fonts/fredoka-latin.woff2',
  './ui/icon_heart.svg',
  './ui/super_mango_whimsy_logo.webp',
  './ui/icon_192.png',
];

const CACHEABLE_EXT = /\.(glb|webp|png|jpg|ogg|mp3|json|wasm|gz|js|css|svg|woff2|webmanifest)$/i;

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) => Promise.all(CORE_ASSETS.map((asset) => cache.add(asset).catch(() => {}))))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    Promise.all([
      caches.keys(),
      self.clients?.matchAll ? self.clients.matchAll({ type: 'window' }).catch(() => []) : Promise.resolve([]),
    ])
      .then(([keys, clients]) => {
        const keep = new Set([CACHE_NAME, BIOME_CACHE_NAME]);
        // Keep the most recent prior app cache while open tabs may still lazy-load its hashed chunks.
        if (Array.isArray(clients) && clients.length > 0) {
          const priorAppCaches = keys
            .filter((k) => k.startsWith('super-mango-whimsy-') && !k.startsWith('super-mango-whimsy-biomes-') && k !== CACHE_NAME)
            .sort();
          if (priorAppCaches.length > 0) {
            keep.add(priorAppCaches[priorAppCaches.length - 1]);
          }
        }
        return Promise.all(keys.filter((k) => !keep.has(k)).map((k) => caches.delete(k)));
      })
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('message', (event) => {
  const data = event?.data;
  if (!data || data.type !== 'CACHE_URLS' || !Array.isArray(data.urls)) return;

  const scopeBase = self.registration?.scope || self.location.href;
  const coreUrls = [];
  const biomeUrls = [];
  const seen = new Set();

  for (const raw of data.urls) {
    if (seen.size >= MAX_CACHE_URLS_PER_MSG) break;
    if (typeof raw !== 'string' || !raw.trim()) continue;
    try {
      const resolved = new URL(raw, scopeBase);
      if (resolved.origin !== self.location.origin) continue;
      if (resolved.protocol !== 'http:' && resolved.protocol !== 'https:') continue;
      if (resolved.searchParams.has('shot')) continue;
      if (!CACHEABLE_EXT.test(resolved.pathname) && !resolved.pathname.includes('/audio/')) continue;
      if (!seen.has(resolved.href)) {
        seen.add(resolved.href);
        if (isBiomeRuntimeAssetPath(resolved.pathname)) {
          biomeUrls.push(resolved.href);
        } else {
          coreUrls.push(resolved.href);
        }
      }
    } catch {
      // Ignore malformed URLs
    }
  }

  if (coreUrls.length === 0 && biomeUrls.length === 0) return;

  const tasks = [];
  if (coreUrls.length > 0) {
    tasks.push(
      caches.open(CACHE_NAME).then((cache) =>
        Promise.all(
          coreUrls.map((targetUrl) =>
            cache.match(targetUrl).then((existing) => {
              if (existing) return existing;
              return cache.addAll([targetUrl]).catch(() => {});
            }),
          ),
        ),
      ),
    );
  }
  if (biomeUrls.length > 0) {
    tasks.push(
      caches.open(BIOME_CACHE_NAME).then((cache) =>
        Promise.all(
          biomeUrls.map((targetUrl) =>
            cache.match(targetUrl).then((existing) => {
              if (existing) return existing;
              return cache.addAll([targetUrl]).catch(() => {});
            }),
          ),
        ).then(() => trimBiomeCache(cache)),
      ),
    );
  }

  event.waitUntil(Promise.all(tasks));
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  if (url.searchParams.has('shot')) return;

  // Navigations: network-first so new deploys never serve stale HTML pointing at deleted chunks,
  // keeping /editor/ cached separately from ./index.html with offline fallback.
  if (req.mode === 'navigate') {
    const isBloodEditorNav = /\/blood\/editor(?:\/(?:index\.html)?)?$/i.test(url.pathname);
    const isBloodNav = !isBloodEditorNav && /\/blood(?:\/(?:index\.html)?)?$/i.test(url.pathname);
    const isAboutNav = /\/about(?:\/(?:index\.html)?)?$/i.test(url.pathname);
    const isEditorNav = !isBloodEditorNav && /\/editor(?:\/(?:index\.html)?)?$/i.test(url.pathname);
    const navCacheKey = isEditorNav ? './editor/index.html' : './index.html';
    const navKey = isAboutNav ? './about/index.html' : navCacheKey;
    const resolvedNavKey = isBloodEditorNav
      ? './blood/editor/index.html'
      : isBloodNav
        ? './blood/index.html'
        : navKey;
    const scopeBase = self.registration?.scope || self.location.href;
    const scopePath = new URL(scopeBase).pathname;
    const relPath = url.pathname.startsWith(scopePath)
      ? `./${url.pathname.slice(scopePath.length)}`
      : '';
    const isCanonicalNav = CANONICAL_NAV_KEYS.has(relPath);
    const navCacheUrl = new URL(resolvedNavKey, scopeBase).href;
    event.respondWith(
      caches.open(CACHE_NAME).then((cache) =>
        fetch(req)
          .then((res) => {
            if (isCanonicalNav && res && res.ok && res.type === 'basic') {
              cache.put(navCacheUrl, res.clone()).catch(() => {});
            }
            return res;
          })
          .catch(() =>
            cache
              .match(navCacheUrl, { ignoreSearch: true })
              .then((fallback) => fallback || cache.match(req, { ignoreSearch: true }))
              .then((fallback) => fallback || offlineResponse()),
          ),
      ),
    );
    return;
  }

  // Immutable Vite hashed bundles under ./assets/*: cache-first across open caches
  // so an open tab's preserved prior-generation hashed chunks still resolve cleanly.
  if (url.pathname.includes('/assets/')) {
    event.respondWith(
      caches.match(req).then((cached) => {
        if (cached) return cached;
        return fetch(req)
          .then((res) => {
            if (res && res.ok && res.type === 'basic') {
              caches
                .open(CACHE_NAME)
                .then((cache) => cache.put(req, res.clone()))
                .catch(() => {});
            }
            return res;
          })
          .catch(() => offlineResponse());
      }),
    );
    return;
  }

  // Unhashed Wasm binaries and campaign manifests: network-first with cache fallback
  // so deploys never pair a stale cached .wasm.gz with a newer hashed JS shell.
  if (/\.wasm(?:\.gz)?$/i.test(url.pathname) || /\/data\/[^/]+\.json(?:\.gz)?$/i.test(url.pathname)) {
    event.respondWith(
      caches.open(CACHE_NAME).then((cache) =>
        fetch(req)
          .then((res) => {
            if (res && res.ok && res.type === 'basic') {
              cache.put(req, res.clone()).catch(() => {});
            }
            return res;
          })
          .catch(() => cache.match(req).then((cached) => cached || offlineResponse())),
      ),
    );
    return;
  }

  const isAsset = CACHEABLE_EXT.test(url.pathname) || url.pathname.includes('/audio/');
  if (!isAsset) return;

  // Non-hashed static assets: partition models/textures/audio into LRU-bounded BIOME_CACHE_NAME
  const targetCacheName = isBiomeRuntimeAssetPath(url.pathname) ? BIOME_CACHE_NAME : CACHE_NAME;
  event.respondWith(
    caches.open(targetCacheName).then((cache) =>
      cache.match(req).then((cached) => {
        const netPromise = fetch(req)
          .then((res) => {
            if (res && res.ok && res.type === 'basic') {
              cache
                .put(req, res.clone())
                .then(() => (targetCacheName === BIOME_CACHE_NAME ? trimBiomeCache(cache) : undefined))
                .catch(() => {});
            }
            return res;
          })
          .catch(() => cached || offlineResponse());

        return cached || netPromise;
      }),
    ),
  );
});
