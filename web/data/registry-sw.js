const CACHE = "ariadne-42361255562631c1";
const ASSETS = {"app.js":"sha256-v28oWvB30mde8fs1T4rRvmHUtAuLKanpEk5KhH43wtI=","ariadne.worker.js":"sha256-ZONKbrX7cxJAsNcs4SQ7FsAGv1ZXK6okT9F2N/+pFtQ=","style.css":"sha256-HCqyrp9RCZF8GJEtwTqox8UCF+pDgTLu6dYkT6s4Tqo=","data/demo.json":"sha256-BR9ZIOmt8cMmUvTpOSejMe77kPc/CVDp/Ndy7CH+74I=","fonts/Inter.ttf":"sha256-KRYKgP9J3cqyyXcRJH4IsfqyekhKMpzouBPYINxVkDE=","fonts/JetBrainsMono.ttf":"sha256-SHFaQuwkLCHp8CaSiR4UfQIimaUuSNXkE+GpQhk//to=","licenses/NOTICE.txt":"sha256-aM6/CNMJ0rtE3UBa1i4EMKmvr034Ivb+8Fayn1giR/M=","licenses/Apache-2.0.txt":"sha256-tAkwu8+AdEyGxGoSvJ2gVmQdcicWw3j1ZZueVV74M+E=","relate_bg.wasm":"sha256-b4++xqDSy9Ryyn0DUmMFWTG+0hsFTF8munfmXIBI4j8=","licenses/Zod.txt":"sha256-PxGJso44ZuDZeZaNRmt4+BP3aCfP3KH7sSTMClyIQfg=","index.html":"sha256-xWCNxTXYc1U07Y0rwuyL3oIxl2cjX708drMBC/BBGxs="};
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
