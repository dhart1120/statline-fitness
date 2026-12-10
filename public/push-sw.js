// Push reminders (docs/SPEC-reminders.md). Imported into the generated service worker via
// workbox.importScripts in vite.config.ts.

self.addEventListener('push', (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch {
    data = { title: 'Statline', body: event.data ? event.data.text() : '' };
  }
  const title = data.title || 'Statline';
  const work = [
    self.registration.showNotification(title, {
      body: data.body || '',
      tag: 'statline-today', // a newer reminder replaces the last one instead of stacking
      icon: '/pwa-192x192.png',
      data: { url: '/' },
    }),
  ];
  if (typeof data.badge === 'number' && self.navigator.setAppBadge) {
    work.push(
      (data.badge > 0 ? self.navigator.setAppBadge(data.badge) : self.navigator.clearAppBadge()).catch(() => {}),
    );
  }
  event.waitUntil(Promise.all(work));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((wins) => {
      const open = wins.find((w) => new URL(w.url).origin === self.location.origin);
      return open ? open.focus() : self.clients.openWindow('/');
    }),
  );
});
