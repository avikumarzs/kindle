const CACHE_NAME = "folioflip-v11";
const ASSETS = [
  "./",
  "./index.html",
  "./icon.svg",
  "./manifest.webmanifest",
  "./src/styles/main.css",
  "./src/styles/tokens.css",
  "./src/styles/layout.css",
  "./src/styles/components.css",
  "./src/styles/reader.css",
  "./src/core/utils.js",
  "./src/core/ePubParser.js",
  "./src/core/paginator.js",
  "./src/services/storageService.js",
  "./src/services/libraryService.js",
  "./src/ui/flipRenderer.js",
  "./src/ui/tocDrawer.js",
  "./src/ui/appearanceMenu.js",
  "./src/ui/bookshelfView.js",
  "./src/main.js",
  "https://cdn.jsdelivr.net/npm/jszip@3.10.1/dist/jszip.min.js",
  "https://cdn.jsdelivr.net/npm/page-flip@2.0.7/dist/js/page-flip.browser.min.js"
];

function fetchFresh(url) {
  const isSameOrigin = new URL(url, self.location.href).origin === self.location.origin;
  return isSameOrigin ? fetch(url, { cache: "no-cache" }) : fetch(url);
}

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) =>
        Promise.allSettled(
          ASSETS.map((url) =>
            fetchFresh(url).then((res) => {
              if (res && res.ok) return cache.put(url, res);
              throw new Error(`HTTP ${res?.status ?? "err"} for ${url}`);
            })
          )
        )
      )
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (event) => {
  if (event.request.method !== "GET") return;
  const url = new URL(event.request.url);

  if (url.origin === self.location.origin) {
    event.respondWith(
      fetch(event.request, { cache: "no-cache" })
        .then((res) => {
          if (res && res.ok) {
            const copy = res.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(event.request, copy));
          }
          return res;
        })
        .catch(() =>
          caches.match(event.request).then((cached) => cached || caches.match("./index.html"))
        )
    );
    return;
  }

  event.respondWith(
    caches.match(event.request).then((cached) => {
      if (cached) return cached;
      return fetch(event.request).then((res) => {
        if (res && res.ok) {
          const copy = res.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(event.request, copy));
        }
        return res;
      });
    })
  );
});