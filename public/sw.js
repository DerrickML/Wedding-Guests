/* Only public, data-free application shells and versioned assets are cached.
   Guest data is account-scoped in IndexedDB. Authenticated APIs are never cached. */
const CACHE = 'ever-after-shell-v3';
const SHELL = '/usher/search';
self.addEventListener('install', event => {
  event.waitUntil(caches.open(CACHE).then(cache => cache.addAll([SHELL, '/login', '/offline.html', '/icon.svg', '/manifest.webmanifest', '/icons/icon-192.png', '/icons/icon-512.png'])));
});
self.addEventListener('activate', event => {
  event.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(key => key.startsWith('ever-after-shell-') && key !== CACHE).map(key => caches.delete(key)))).then(() => self.clients.claim()));
});
self.addEventListener('message', event => {
  if (event.data?.type === 'SKIP_WAITING') self.skipWaiting();
  if (event.data?.type === 'CACHE_ASSETS' && Array.isArray(event.data.urls)) {
    const urls = event.data.urls.filter(value => {
      try { const url = new URL(value); return url.origin === self.location.origin && url.pathname.startsWith('/_next/static/'); } catch { return false; }
    });
    event.waitUntil(caches.open(CACHE).then(cache => Promise.all(urls.map(url => cache.add(url).catch(() => {})))));
  }
});
self.addEventListener('fetch', event => {
  const url = new URL(event.request.url);
  if (event.request.method !== 'GET' || url.origin !== self.location.origin || url.pathname.startsWith('/api/') || url.pathname.startsWith('/admin')) return;
  if (event.request.mode === 'navigate') {
    event.respondWith(fetch(event.request).then(response => {
      if (response.ok && (url.pathname.startsWith('/usher') || url.pathname === '/login')) {
        const copy = response.clone(); event.waitUntil(caches.open(CACHE).then(cache => cache.put(event.request, copy)));
      }
      return response;
    }).catch(async () => (await caches.match(event.request)) || (await caches.match(url.pathname.startsWith('/usher') ? SHELL : '/offline.html'))));
  } else if (url.pathname.startsWith('/_next/static/') || url.pathname.startsWith('/icons/') || url.pathname === '/icon.svg') {
    event.respondWith(caches.match(event.request).then(cached => cached || fetch(event.request).then(response => {
      if (response.ok) { const copy = response.clone(); event.waitUntil(caches.open(CACHE).then(cache => cache.put(event.request, copy))); }
      return response;
    })));
  }
});
