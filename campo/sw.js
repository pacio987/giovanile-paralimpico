// Tiene sul telefono i file dell'app, così si apre anche senza rete.
// A ogni modifica dei file si cambia il numero di versione.
const VERSIONE = "test-raduni-1";
const FILE = ["./", "index.html", "app.css", "config.js", "app.js", "manifest.webmanifest", "icona-192.png", "icona-180.png"];

self.addEventListener("install", e => {
  e.waitUntil(caches.open(VERSIONE).then(c => c.addAll(FILE)).then(() => self.skipWaiting()));
});
self.addEventListener("activate", e => {
  e.waitUntil(caches.keys().then(k => Promise.all(k.filter(n => n.startsWith("test-raduni-") && n !== VERSIONE).map(n => caches.delete(n)))).then(() => self.clients.claim()));
});
self.addEventListener("fetch", e => {
  const u = new URL(e.request.url);
  if (e.request.method !== "GET" || !(u.origin === location.origin || /fonts\.(googleapis|gstatic)\.com$/.test(u.hostname))) return;
  // prima la rete (per avere subito gli aggiornamenti), poi la copia sul telefono
  e.respondWith((async () => {
    const c = await caches.open(VERSIONE);
    const salvata = await c.match(e.request, { ignoreSearch: true });
    const rete = fetch(e.request).then(r => { if (r.ok || r.type === "opaque") c.put(e.request, r.clone()); return r; });
    if (!salvata) return rete;
    return Promise.race([rete.catch(() => salvata), new Promise(ok => setTimeout(() => ok(salvata), 2500))]);
  })());
});
