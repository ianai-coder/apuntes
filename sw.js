// Guarda la app en la tablet para que abra sin internet.
// Con internet baja la versión nueva; sin internet usa la guardada.
const CACHE = 'apuntes-u';
const ARCHIVOS = ['./', 'index.html', 'estilo.css', 'app.js', 'manifest.json', 'icono-192.png', 'icono-512.png'];
self.addEventListener('install', e => {
  self.skipWaiting();
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(ARCHIVOS)));
});
self.addEventListener('activate', e => e.waitUntil(clients.claim()));
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET') return;
  const red = fetch(e.request, { cache: 'no-cache' }).then(r => {
    if (r.ok) { const copia = r.clone(); caches.open(CACHE).then(c => c.put(e.request, copia)); }
    return r;
  });
  const limite = new Promise((_, mal) => setTimeout(mal, 2500));
  e.respondWith(Promise.race([red, limite]).catch(() => caches.match(e.request, { ignoreSearch: true }).then(r => r || red)));
});
