// Keeps the app's own files so the page opens with no network. The match data is not
// cached here: the app saves the last score it saw in localStorage (see src/snapshot.js).
// /api and /ws always go to the network.
const CACHE = 'krikbuzz-v2';
const SHELL = ['/', '/favicon.svg', '/logo-on-dark.svg', '/mark-on-dark.svg', '/manifest.webmanifest', '/icon-192.png', '/icon-512.png', '/badge-96.png'];

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(SHELL)));
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((key) => key !== CACHE).map((key) => caches.delete(key))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== self.location.origin) return;
  if (url.pathname.startsWith('/api/') || url.pathname === '/ws') return;

  // The page itself: the newest from the network, the saved copy when offline.
  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request)
        .then((response) => {
          const copy = response.clone();
          caches.open(CACHE).then((cache) => cache.put('/', copy));
          return response;
        })
        .catch(() => caches.match('/')),
    );
    return;
  }

  // Built files have a hash in their name, so a saved copy is never out of date.
  // Anything else (such as the dev server's unhashed files) always comes from the network.
  if (!url.pathname.startsWith('/assets/') && !SHELL.includes(url.pathname)) return;
  event.respondWith(
    caches.match(request).then(
      (saved) =>
        saved ??
        fetch(request).then((response) => {
          if (response.ok) {
            const copy = response.clone();
            caches.open(CACHE).then((cache) => cache.put(request, copy));
          }
          return response;
        }),
    ),
  );
});

// Wicket alerts. The worker sends { title, body, tag, url } through the browser's push service.
self.addEventListener('push', (event) => {
  let alert = {};
  try {
    alert = event.data?.json() ?? {};
  } catch {}
  event.waitUntil(
    self.registration.showNotification(alert.title ?? 'Krikbuzz Live', {
      body: alert.body ?? 'Something happened in the match.',
      tag: alert.tag, // a newer wicket replaces the older one
      renotify: Boolean(alert.tag),
      icon: '/icon-192.png',
      badge: '/badge-96.png',
      data: { url: alert.url ?? '/' },
    }),
  );
});

// Tapping the alert opens the match: an open tab if there is one, otherwise a new one.
self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const url = new URL(event.notification.data?.url ?? '/', self.location.origin).href;
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((windows) => {
      const open = windows.find((client) => new URL(client.url).origin === self.location.origin);
      return open ? open.focus() : self.clients.openWindow(url);
    }),
  );
});
