/*
 * MonKpa service worker.
 * 1. Web push notifications (REQ-NOT-001).
 * 2. Offline cache of recent searches (feature.offline_cache; off at launch). While the switch is
 *    off nothing is cached and no request is touched. When on, the page tells this worker; the
 *    app shell, the last 20 searches and the last 50 listings opened are kept, newest first, and
 *    shown when the phone has no connection. Fresh data always wins while online.
 */
const OFFLINE_CACHE = 'monkpa-offline-v1';
const CONFIG_CACHE = 'monkpa-config';
// Logo and icons, kept with the app shell so the header and home-screen icon show offline.
const BRAND_FILES = new Set(['/icon.svg', '/favicon.ico', '/icon-192.png', '/manifest.webmanifest']);
const LIMITS = { search: 20, listing: 50, shell: 80, config: 1 };
let offlineOn = null; // null until read back from CONFIG_CACHE after a restart

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => event.waitUntil(Promise.all([self.clients.claim(), readFlag()])));

async function readFlag() {
  const cache = await caches.open(CONFIG_CACHE);
  const hit = await cache.match('/__offline_cache');
  offlineOn = hit ? (await hit.text()) === 'on' : false;
  return offlineOn;
}

async function setFlag(on) {
  offlineOn = on;
  const cache = await caches.open(CONFIG_CACHE);
  await cache.put('/__offline_cache', new Response(on ? 'on' : 'off'));
  if (!on) await caches.delete(OFFLINE_CACHE);
}

/** What a request is, for the offline cache; null means leave it alone. */
function kindOf(request) {
  if (request.method !== 'GET') return null;
  const url = new URL(request.url);
  if (/\/api\/v1\/config$/.test(url.pathname)) return 'config';
  if (/\/api\/v1\/listings$/.test(url.pathname)) return url.searchParams.has('cursor') ? null : 'search';
  if (/\/api\/v1\/listings\/[0-9a-f-]{36}$/i.test(url.pathname)) return 'listing';
  if (url.origin === self.location.origin && (request.mode === 'navigate' || url.pathname.startsWith('/assets/') || BRAND_FILES.has(url.pathname))) return 'shell';
  return null;
}

const keyOf = (request, kind) => (kind === 'shell' && request.mode === 'navigate' ? new Request('/index.html') : request);

async function remember(request, response, kind) {
  const cache = await caches.open(OFFLINE_CACHE);
  const headers = new Headers(response.headers);
  headers.set('x-monkpa-kind', kind);
  headers.set('x-monkpa-saved-at', new Date().toISOString());
  await cache.put(keyOf(request, kind), new Response(await response.clone().blob(), { status: response.status, statusText: response.statusText, headers }));
  // Keep only the newest entries of each kind.
  const keys = await cache.keys();
  const mine = [];
  for (const key of keys) {
    const hit = await cache.match(key);
    if (hit && hit.headers.get('x-monkpa-kind') === kind) mine.push({ key, at: hit.headers.get('x-monkpa-saved-at') || '' });
  }
  mine.sort((a, b) => (a.at < b.at ? 1 : -1));
  for (const old of mine.slice(LIMITS[kind])) await cache.delete(old.key);
}

async function networkFirst(request, kind) {
  try {
    const response = await fetch(request);
    if (response.ok && (await (offlineOn ?? readFlag()))) await remember(request, response, kind).catch(() => undefined);
    return response;
  } catch (error) {
    const cache = await caches.open(OFFLINE_CACHE);
    const hit = await cache.match(keyOf(request, kind), { ignoreVary: true });
    if (hit) return hit;
    throw error;
  }
}

self.addEventListener('fetch', (event) => {
  if (offlineOn === false) return;
  const kind = kindOf(event.request);
  if (!kind) return;
  event.respondWith(
    (async () => {
      if (!(await (offlineOn ?? readFlag()))) return fetch(event.request);
      return networkFirst(event.request, kind);
    })(),
  );
});

self.addEventListener('message', (event) => {
  const data = event.data || {};
  if (data.type !== 'offline-cache') return;
  event.waitUntil(
    (async () => {
      await setFlag(Boolean(data.on));
      // The page sends the files it already loaded, so the app opens offline next time.
      if (data.on && Array.isArray(data.urls)) {
        const cache = await caches.open(OFFLINE_CACHE);
        for (const url of data.urls.slice(0, LIMITS.shell)) {
          try {
            const request = new Request(url);
            const response = await fetch(request);
            if (response.ok) {
              const headers = new Headers(response.headers);
              headers.set('x-monkpa-kind', 'shell');
              headers.set('x-monkpa-saved-at', new Date().toISOString());
              await cache.put(url === '/' ? '/index.html' : url, new Response(await response.blob(), { status: 200, headers }));
            }
          } catch {
            /* offline now: try again next visit */
          }
        }
      }
      event.source?.postMessage({ type: 'offline-cache-ready', on: Boolean(data.on) });
    })(),
  );
});

self.addEventListener('push', (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch {
    data = { title: 'MonKpa', body: event.data ? event.data.text() : '' };
  }
  event.waitUntil(
    self.registration.showNotification(data.title || 'MonKpa', {
      body: data.body || '',
      // PNG: phones do not show SVG notification icons. The badge is the white symbol alone.
      icon: '/icon-192.png',
      badge: '/badge-96.png',
      data: { url: data.url || '/' },
    }),
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const url = new URL(event.notification.data?.url || '/', self.location.origin).href;
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((windows) => {
      const open = windows.find((client) => client.url === url);
      return open ? open.focus() : self.clients.openWindow(url);
    }),
  );
});
