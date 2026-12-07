const cacheVersion = /* __PRECACHE_VERSION__ */ "dev";
const localePages = /* __PRECACHE_LOCALES__ */ [];
const astroAssets = /* __PRECACHE_ASSETS__ */ [];
const versionedManifest = /* __PRECACHE_MANIFEST__ */ "/manifest.webmanifest";
const cacheName = `p7m-reader-${cacheVersion}`;
const sharedFileKey = (token) => `/__shared-p7m/${token}`;
const sharedFileParam = "shared-p7m";

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(cacheName).then((cache) =>
      cache.addAll([...new Set([
        "/",
        "/manifest.webmanifest",
        versionedManifest,
        "/icon.svg",
        "/apple-touch-icon.png",
        "/icon-192.png",
        "/icon-512.png",
        "/icon-maskable-512.png",
        ...localePages,
        ...astroAssets,
      ])]),
    ),
  );
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((key) => key !== cacheName).map((key) => caches.delete(key))),
    ),
  );
  self.clients.claim();
});

self.addEventListener("fetch", (event) => {
  const url = new URL(event.request.url);
  if (
    event.request.method === "POST" &&
    event.request.mode === "navigate" &&
    url.origin === location.origin &&
    url.pathname === "/share-target"
  ) {
    event.respondWith((async () => {
      const file = (await event.request.formData()).get("p7m");
      if (!(file instanceof File)) return Response.redirect(new URL("/", url), 303);
      const token = crypto.randomUUID();
      const headers = new Headers({ "Content-Type": file.type, "X-P7M-Name": encodeURIComponent(file.name) });
      await (await caches.open(cacheName)).put(sharedFileKey(token), new Response(file, { headers }));
      const destination = new URL("/", url);
      destination.hash = new URLSearchParams([[sharedFileParam, token]]).toString();
      return Response.redirect(destination, 303);
    })());
    return;
  }
  if (event.request.method !== "GET" || url.origin !== location.origin) return;
  event.respondWith(
    fetch(event.request)
      .then((response) => {
        if (response.ok && response.type === "basic") {
          const copy = response.clone();
          event.waitUntil(caches.open(cacheName)
            .then((cache) => cache.put(event.request, copy))
            .catch(() => {}));
        }
        return response;
      })
      .catch(async () => (await caches.match(event.request)) ?? Response.error()),
  );
});

self.addEventListener("message", (event) => {
  if (event.data?.type !== "take-shared-p7m" || typeof event.data.token !== "string") return;
  event.waitUntil((async () => {
    const cache = await caches.open(cacheName);
    const response = await cache.match(sharedFileKey(event.data.token));
    if (!response || !event.source) return;
    const bytes = await response.arrayBuffer();
    event.source.postMessage({
      type: "shared-p7m",
      bytes,
      name: decodeURIComponent(response.headers.get("X-P7M-Name") || "document.p7m"),
      mime: response.headers.get("Content-Type") || "application/pkcs7-mime",
    }, [bytes]);
    await cache.delete(sharedFileKey(event.data.token));
  })());
});
