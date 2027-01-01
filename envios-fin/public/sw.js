// Fin del servicio: borra la app guardada en el celular y lleva las pantallas abiertas al aviso. No guarda nada.
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => e.waitUntil((async () => {
  await Promise.all((await caches.keys()).map((k) => caches.delete(k)));
  await self.clients.claim();
  for (const c of await self.clients.matchAll({ type: "window" })) c.navigate("/").catch(() => {});
})()));
