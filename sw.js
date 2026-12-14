const CACHE = 'mahami-v9';
const ASSETS = [
  './', './index.html', './styles.css', './app.js', './install.js', './sync.js',
  './manifest.webmanifest', './icon.svg',
  './mahami-icon-32.png', './mahami-icon-180.png', './mahami-icon-192.png',
  './mahami-icon-512.png', './mahami-icon-512-maskable.png'
];
self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(ASSETS)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
      .then(() => self.clients.matchAll({ type: 'window' }))
      .then(list => Promise.all(list.map(c => c.navigate(c.url).catch(() => {}))))
  );
});
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET') return;
  let url;
  try { url = new URL(e.request.url); } catch (err) { return; }
  /* قاعدة البيانات: شبكة مباشرة، مش كاش. مكتبة سوبابيز من CDN بتتكاش عشان التطبيق يفتح أوفلاين. */
  const cacheable = url.origin === location.origin || url.hostname === 'cdn.jsdelivr.net';
  if (!cacheable) return;
  e.respondWith(
    caches.match(e.request).then(hit => hit || fetch(e.request).then(res => {
      const copy = res.clone();
      caches.open(CACHE).then(c => c.put(e.request, copy)).catch(() => {});
      return res;
    }).catch(() => caches.match('./index.html')))
  );
});
self.addEventListener('notificationclick', e => {
  e.notification.close();
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(list => {
    for (const c of list) { if ('focus' in c) return c.focus(); }
    return self.clients.openWindow('./#/review');
  }));
});
