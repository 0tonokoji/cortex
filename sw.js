// Service worker : l'interface fonctionne hors ligne, les appels API (ListenBrainz) passent toujours par le réseau.
const CACHE = 'cortex-v50';
const SHELL = ['./', 'index.html', 'style.css', 'lock.js', 'app.js', 'player.js', 'compta.js', 'chronos.js', 'reports.js', 'planning.js', 'messages.js', 'kanade.js', 'board.js', 'music.js', 'data.js', 'manifest.json', 'icons/icon-64.png', 'icons/icon-192.png', 'icons/icon-512.png', 'sounds/discord.mp3', 'sounds/instagram.mp3', 'sounds/whatsapp.mp3'];
self.addEventListener('install', e => { e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL))); self.skipWaiting(); });
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(k => Promise.all(k.filter(x => x !== CACHE).map(x => caches.delete(x)))).then(() => self.clients.claim())));
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (u.origin !== location.origin) return; // API et pochettes : réseau direct
  e.respondWith(fetch(e.request).then(r => { const copy = r.clone(); caches.open(CACHE).then(c => c.put(e.request, copy)); return r; }).catch(() => caches.match(e.request)));
});
