/* BandSprint Web Push handler — imported into the Workbox service worker
   via vite-plugin-pwa `workbox.importScripts`. Shows real push payloads
   sent by the server (only when VAPID is configured) and routes clicks. */
self.addEventListener('push', (event) => {
  let payload = {};
  try {
    payload = event.data ? event.data.json() : {};
  } catch (e) {
    payload = { body: event.data ? event.data.text() : '' };
  }
  const title = payload.title || 'BandSprint reminder';
  const options = {
    body: payload.body || 'Barnaby has a quick IELTS sprint ready for you.',
    icon: '/icon-192.png',
    badge: '/daily-sprint-icon.svg',
    tag: payload.tag || 'bandsprint-push',
    data: { url: payload.url || '/learn/daily-sprint' }
  };
  event.waitUntil(self.registration.showNotification(title, options));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const target = (event.notification.data && event.notification.data.url) || '/learn/daily-sprint';
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clients) => {
      for (const client of clients) {
        if ('focus' in client) {
          client.postMessage({ type: 'BANDSPRINT_NAVIGATE', path: target });
          return client.focus();
        }
      }
      return self.clients.openWindow(target);
    })
  );
});
