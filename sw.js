// Crew Job Board: keeps a copy of the app on the phone so it opens with no signal.
// The schedule itself comes fresh from the server each time; the app shows the last copy if there's no signal.
const CACHE = 'crewboard-v48';
const CORE = ['./', 'index.html', 'manifest.webmanifest', 'ra-icon-192.png', 'ra-icon-512.png'];
self.addEventListener('install', e => { e.waitUntil(caches.open(CACHE).then(c => c.addAll(CORE.map(u => new Request(u, { cache: 'reload' })))).then(() => self.skipWaiting())); });
self.addEventListener('activate', e => { e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k.startsWith('crewboard-') && k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return; // schedule data always goes to the network
  const saved = () => caches.match(e.request).then(m => m || (e.request.mode === 'navigate' ? caches.match('index.html') : undefined));
  const fresh = fetch(e.request, { cache: 'no-cache' }).then(r => {
    if (r.ok && r.status === 200 && !url.search) { const copy = r.clone(); caches.open(CACHE).then(c => c.put(e.request, copy)).catch(() => {}); }   // never keep an error page
    return r;
  });
  // weak signal: after 4 seconds open the copy on the phone instead of a white screen
  const slow = new Promise(ok => setTimeout(ok, 4000)).then(saved);
  e.respondWith(Promise.race([fresh.catch(() => null), slow]).then(r => r && (r.ok || r.type === 'opaqueredirect') ? r : saved().then(m => m || fresh)));
});

// Push notifications sent by Matt from the board (manager)
self.addEventListener('push', e => {
  let d = {}; try { d = e.data ? e.data.json() : {}; } catch (x) { d = { body: e.data ? e.data.text() : '' }; }
  e.waitUntil(self.registration.showNotification(d.title || 'Crew Board', { body: d.body || 'New update on the board', icon: 'icon-192.png', badge: 'icon-192.png', data: { url: d.url || './' } }));
});
self.addEventListener('notificationclick', e => {
  e.notification.close();
  e.waitUntil(clients.matchAll({ type: 'window', includeUncontrolled: true }).then(list => {
    for (const c of list) { if ('focus' in c) { c.navigate && c.navigate(e.notification.data && e.notification.data.url || './'); return c.focus(); } }
    return clients.openWindow(e.notification.data && e.notification.data.url || './');
  }));
});
