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
