/** Serve the versioned demo assets offline. */
self.addEventListener("install", (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    const requests = Object.entries(ASSETS).map(([name, integrity]) => new Request(
      new URL(name, self.registration.scope), { cache: "reload", integrity },
    ));
    await cache.addAll(requests);
    await self.skipWaiting();
  })());
});

self.addEventListener("activate", (event) => {
  event.waitUntil((async () => {
    const names = await caches.keys();
    await Promise.all(names.filter((name) => name.startsWith("ariadne-") && name !== CACHE).map((name) => caches.delete(name)));
    await self.clients.claim();
  })());
});

self.addEventListener("fetch", (event) => {
  const url = new URL(event.request.url);
  if (url.origin !== self.location.origin || event.request.method !== "GET") return;
  const scope = new URL(self.registration.scope);
  if (!url.pathname.startsWith(scope.pathname)) return;
  const relative = url.pathname.slice(scope.pathname.length) || "index.html";
  if (!Object.hasOwn(ASSETS, relative)) return;
  event.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const url = new URL(relative, self.registration.scope);
    return await cache.match(url) ?? fetch(url);
  })());
});
