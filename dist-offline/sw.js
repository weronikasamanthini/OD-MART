// OD MART POS - Enterprise Service Worker
// Version-stamped and network-aware caching engine

const APP_VERSION = '__APP_VERSION__';
const EFFECTIVE_VERSION = APP_VERSION === '__APP_VERSION__' ? '2.9.23' : APP_VERSION;
const CACHE_NAME = `sahanya-pos-v${EFFECTIVE_VERSION}`;

// Static shell assets precached for offline capability
const CORE_ASSETS = [
  '/',
  '/index.html',
  '/manifest.webmanifest',
  '/manifest.json',
  '/assets/aistudio/image_10ea051__1__2926d5ad.jpg',
  '/sahanya-pwa-192x192.png',
  '/sahanya-pwa-512x512.png',
  '/favicon.ico',
  '/apple-touch-icon.png',
  '/pwa-192x192.png',
  '/pwa-512x512.png',
  '/pwa-maskable-512x512.png',
];

// 1. Install Event: Skip waiting immediately & precache core shell
self.addEventListener('install', (event) => {
  self.skipWaiting();
  event.waitUntil(
    caches.open(CACHE_NAME).then(async (cache) => {
      // Precache critical shell files gracefully without failing on minor asset miss
      for (const asset of CORE_ASSETS) {
        try {
          const response = await fetch(asset, { cache: 'no-cache' });
          if (response && response.ok) {
            await cache.put(asset, response);
          }
        } catch {
          // Ignore individual static asset errors in dev
        }
      }
    })
  );
});

// 2. Activate Event: Claim clients immediately & delete stale caches
self.addEventListener('activate', (event) => {
  event.waitUntil(
    Promise.all([
      self.clients.claim(),
      caches.keys().then((keys) =>
        Promise.all(
          keys
            .filter((key) => key.startsWith('sahanya-pos-') && key !== CACHE_NAME)
            .map((staleKey) => {
              console.log(`[SW] Deleting stale application cache: ${staleKey}`);
              return caches.delete(staleKey);
            })
        )
      ),
    ]).then(() => {
      // Broadcast activation to all open tabs/windows
      return self.clients.matchAll({ type: 'window' }).then((clients) => {
        clients.forEach((client) => {
          client.postMessage({
            type: 'SW_ACTIVATED',
            version: EFFECTIVE_VERSION,
            cacheName: CACHE_NAME,
          });
        });
      });
    })
  );
});

// Helper to determine if request is an API or data sync request
function isApiOrDataRequest(url) {
  return (
    url.pathname.startsWith('/api/') ||
    url.pathname.includes('/sync/') ||
    url.pathname.includes('/stream') ||
    url.searchParams.has('nocache')
  );
}

// Helper to determine if request is an unhashed Vite dev/source module request
function isViteDevOrModuleRequest(url) {
  return (
    url.pathname.startsWith('/src/') ||
    url.pathname.startsWith('/@vite/') ||
    url.pathname.startsWith('/@react-refresh') ||
    url.pathname.startsWith('/@id/') ||
    url.pathname.startsWith('/@fs/') ||
    url.pathname.startsWith('/node_modules/') ||
    /\.(ts|tsx|jsx|mjs)$/i.test(url.pathname)
  );
}

// Helper to determine if request is HTML navigation
function isNavigationRequest(request, url) {
  return (
    request.mode === 'navigate' ||
    (request.headers.get('accept') && request.headers.get('accept').includes('text/html')) ||
    url.pathname === '/' ||
    url.pathname.endsWith('.html')
  );
}

// Helper to determine if request is a hashed immutable static asset
function isHashedAsset(url) {
  return url.pathname.startsWith('/assets/') && /\.[a-f0-9]{8,}\./i.test(url.pathname);
}

// Helper to determine if request is a web app manifest
function isManifestRequest(url) {
  return (
    url.pathname === '/online-manifest.webmanifest' ||
    url.pathname === '/manifest.webmanifest' ||
    url.pathname === '/manifest.json'
  );
}

// 3. Fetch Event: Strict routing strategies
self.addEventListener('fetch', (event) => {
  const request = event.request;

  // Never intercept non-GET requests (e.g. POST, PUT, DELETE for POS database)
  if (request.method !== 'GET') {
    return;
  }

  const url = new URL(request.url);

  // Strategy A: API & Data requests -> Strict Network-Only (NEVER CACHE POS DATA)
  if (isApiOrDataRequest(url)) {
    event.respondWith(
      fetch(request).catch(() => {
        return new Response(
          JSON.stringify({
            success: false,
            offline: true,
            message: 'Network offline. Using local device POS storage.',
          }),
          {
            status: 503,
            headers: { 'Content-Type': 'application/json' },
          }
        );
      })
    );
    return;
  }

  // Strategy A2: Unhashed Vite dev modules / source TypeScript files -> Strict Network-Only
  if (isViteDevOrModuleRequest(url)) {
    event.respondWith(fetch(request, { cache: 'no-store' }));
    return;
  }

  // Strategy B: HTML / Navigation -> Network-First (with quick fallback to cached index.html)
  // Ensures Chrome and Home Screen Shortcuts always get latest server version when online
  if (isNavigationRequest(request, url)) {
    event.respondWith(
      (async () => {
        try {
          // Attempt network fetch with strict no-cache directive
          const networkResponse = await fetch(request, {
            cache: 'no-cache',
            headers: { 'Cache-Control': 'no-cache, must-revalidate' },
          });

          if (networkResponse && networkResponse.ok) {
            const cache = await caches.open(CACHE_NAME);
            const isOnlineRoute =
              url.pathname.startsWith('/online-store') ||
              url.searchParams.has('onlineStore') ||
              url.searchParams.has('online');
            if (isOnlineRoute) {
              cache.put(request, networkResponse.clone());
            } else {
              cache.put('/index.html', networkResponse.clone());
              cache.put('/', networkResponse.clone());
            }
            return networkResponse;
          }
          throw new Error('Network response not ok');
        } catch {
          // Offline fallback: serve cached matching page or index.html
          const cached =
            (await caches.match(request)) ||
            (await caches.match('/index.html')) ||
            (await caches.match('/'));

          if (cached) return cached;

          return new Response(
            `<!DOCTYPE html><html><head><meta charset="utf-8"><title>OD MART POS - Offline</title></head><body style="background:#0f172a;color:#fff;font-family:sans-serif;padding:2rem;text-align:center;"><h2>නොබැඳි මාදිලිය (Offline Mode)</h2><p>අන්තර්ජාල සම්බන්ධතාවය පරීක්ෂා කර නැවත උත්සාහ කරන්න.</p><button onclick="location.reload()" style="background:#059669;color:#fff;border:none;padding:10px 20px;border-radius:8px;cursor:pointer;">නැවත පූරණය කරන්න (Reload)</button></body></html>`,
            { headers: { 'Content-Type': 'text/html; charset=utf-8' } }
          );
        }
      })()
    );
    return;
  }

  // Strategy C: Hashed Assets (/assets/*.js, /assets/*.css) -> Cache-First with Network Fallback
  if (isHashedAsset(url)) {
    event.respondWith(
      caches.match(request).then((cached) => {
        if (cached) return cached;
        return fetch(request).then((networkResponse) => {
          if (networkResponse && networkResponse.ok) {
            const clone = networkResponse.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(request, clone));
          }
          return networkResponse;
        });
      })
    );
    return;
  }

  // Strategy C2: Manifests -> Network-First with cache fallback
  if (isManifestRequest(url)) {
    event.respondWith(
      fetch(request, { cache: 'no-cache' })
        .then((networkResponse) => {
          if (networkResponse && networkResponse.ok) {
            const clone = networkResponse.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(request, clone));
          }
          return networkResponse;
        })
        .catch(() => caches.match(request))
    );
    return;
  }

  // Strategy D: Other static assets (icons, fonts, logos) -> Stale-While-Revalidate
  event.respondWith(
    caches.match(request).then((cached) => {
      const fetchPromise = fetch(request, { cache: 'no-cache' })
        .then((networkResponse) => {
          if (networkResponse && networkResponse.ok) {
            const clone = networkResponse.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(request, clone));
          }
          return networkResponse;
        })
        .catch(() => cached);

      return cached || fetchPromise;
    })
  );
});

// 4. Message Event: Command handling
self.addEventListener('message', (event) => {
  if (!event.data) return;

  if (event.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }

  if (event.data.type === 'GET_VERSION' && event.ports && event.ports[0]) {
    event.ports[0].postMessage({
      version: EFFECTIVE_VERSION,
      cacheName: CACHE_NAME,
    });
  }

  if (event.data.type === 'PURGE_OLD_CACHES') {
    caches.keys().then((keys) =>
      Promise.all(
        keys
          .filter((k) => k !== CACHE_NAME)
          .map((k) => caches.delete(k))
      )
    );
  }
});
