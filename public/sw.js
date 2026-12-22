// Service worker do Athenys Pay: recebe notificações push e abre o painel ao tocar nelas.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));

self.addEventListener('push', (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch (e) {
    data = { body: event.data ? event.data.text() : '' };
  }
  const title = data.title || 'Athenys Pay';
  // Com o painel aberto, avisa a aba para tocar o som de venda (o navegador não toca som próprio em push).
  const tellTabs =
    data.sound === 'sale'
      ? self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((list) => list.forEach((c) => c.postMessage({ type: 'athenys:sale', tag: data.tag || '' })))
      : Promise.resolve();
  event.waitUntil(
    Promise.all([tellTabs, self.registration.showNotification(title, {
      body: data.body || '',
      icon: '/icon-192.png',
      badge: '/icon-192.png',
      tag: data.tag || undefined,
      renotify: Boolean(data.tag),
      vibrate: data.sound === 'sale' ? [80, 40, 80, 40, 160] : undefined,
      data: { url: data.url || '/dashboard' },
    })]),
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const url = (event.notification.data && event.notification.data.url) || '/dashboard';
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((list) => {
      for (const client of list) {
        if ('focus' in client) {
          if ('navigate' in client) client.navigate(url);
          return client.focus();
        }
      }
      return self.clients.openWindow(url);
    }),
  );
});
