// Guarda la página en el celular para que abra al instante y sin señal, y muestra los avisos. Nunca guarda pedidos.
const V = "luto?v=0", ARCHIVOS = ["/", "/app.css?v=0", "/mapa.js?v=0", "/leer.js?v=0", "/app.js?v=0", "/mapa.json?v=0", "/letra.woff2?v=0", "/vaso.webp", "/icono-192.png", "/manifest.json"];
self.addEventListener("install", (e) => e.waitUntil(caches.open(V).then((c) => c.addAll(ARCHIVOS)).then(() => self.skipWaiting())));
self.addEventListener("activate", (e) => e.waitUntil(caches.keys().then((k) => Promise.all(k.filter((x) => x !== V).map((x) => caches.delete(x)))).then(() => self.clients.claim())));
self.addEventListener("fetch", (e) => {
  const u = new URL(e.request.url);
  if (e.request.method !== "GET" || u.origin !== location.origin || /^\/(api|p\/|seguir)/.test(u.pathname)) return;
  if (e.request.mode === "navigate") { // la versión nueva si llega rápido; si no, la guardada
    const guardada = () => caches.match("/"), red = fetch(e.request);
    e.respondWith(Promise.race([red, new Promise((_, no) => setTimeout(no, 2500))]).catch(async () => (await guardada()) || red));
  } else e.respondWith(caches.match(e.request).then((r) => r || fetch(e.request)));
});
self.addEventListener("push", (e) => e.waitUntil((async () => {
  const d = e.data ? e.data.json() : { t: "Luto Envíos", b: "" }, l = await clients.matchAll({ type: "window", includeUncontrolled: true });
  l.forEach((c) => c.postMessage("nuevo"));
  const apple = /iPhone|iPad|Macintosh/.test(navigator.userAgent) && !/Chrome|Firefox/.test(navigator.userAgent); // Safari exige mostrarlo siempre
  if (!apple && l.some((c) => c.visibilityState === "visible")) return;
  await self.registration.showNotification(d.t, { body: d.b, icon: "/icono-192.png", badge: "/icono-192.png", vibrate: [200, 100, 200], tag: d.t + d.b, renotify: true });
})()));
self.addEventListener("notificationclick", (e) => { e.notification.close(); e.waitUntil(clients.matchAll({ type: "window" }).then((l) => (l[0] ? l[0].focus() : clients.openWindow("/")))); });
