const C = 'radar-v2', SHELL = ['./', 'index.html', 'app.js', 'manifest.webmanifest', 'icon.svg'];
self.addEventListener('install', e => { e.waitUntil(caches.open(C).then(c => c.addAll(SHELL))); self.skipWaiting(); });
self.addEventListener('activate', e => e.waitUntil(
  caches.keys().then(ks => Promise.all(ks.filter(k => k !== C).map(k => caches.delete(k)))).then(() => self.clients.claim())));
// Network-first: sempre la versione più recente, copia in cache per l'uso offline.
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (u.origin !== location.origin || e.request.method !== 'GET') return;
  const key = u.origin + u.pathname;
  e.respondWith(fetch(e.request)
    .then(r => { if (r.ok) { const cp = r.clone(); caches.open(C).then(c => c.put(key, cp)); } return r; })
    .catch(() => caches.match(key)));
});
self.addEventListener('push', e => {
  const d = e.data ? e.data.json() : { title: 'Defense Radar', body: '' };
  e.waitUntil(self.registration.showNotification(d.title, { body: d.body, icon: 'icon.svg', data: d.url }));
});
self.addEventListener('notificationclick', e => { e.notification.close(); e.waitUntil(clients.openWindow(e.notification.data || './')); });
