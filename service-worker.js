const CACHE_NAME = "my-notes-shell-v1";
const APP_SHELL = [
  "./",
  "./index.html",
  "./styles.css",
  "./manifest.json",
  "./icons/icon-192.png",
  "./icons/icon-512.png",
  "./js/main.js",
  "./js/config.js",
  "./js/offline-captures.js",
  "./js/ui.js",
  "./js/auth.js",
  "./js/notes.js",
  "./js/offline-captures.js",
  "./js/markdown.js",
  "./js/share.js",
];
const SHELL_PATHS = new Set(
  APP_SHELL.map((asset) => new URL(asset, self.location.href).pathname),
);
const SUPABASE_SDK_URL = "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2";

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) => cache.addAll(APP_SHELL))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((cacheNames) =>
        Promise.all(
          cacheNames
            .filter(
              (cacheName) =>
                cacheName.startsWith("my-notes-shell-") && cacheName !== CACHE_NAME,
            )
            .map((cacheName) => caches.delete(cacheName)),
        ),
      )
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;

  const requestUrl = new URL(request.url);
  if (requestUrl.href === SUPABASE_SDK_URL) {
    event.respondWith(networkFirst(request, SUPABASE_SDK_URL));
    return;
  }

  if (requestUrl.origin !== self.location.origin) return;

  if (request.mode === "navigate") {
    event.respondWith(networkFirst(request, "./index.html"));
    return;
  }

  if (!SHELL_PATHS.has(requestUrl.pathname)) return;

  event.respondWith(networkFirst(request, request));
});

async function networkFirst(request, cacheKey) {
  try {
    const response = await fetch(request);
    if (response.ok || response.type === "opaque") {
      const cache = await caches.open(CACHE_NAME);
      await cache.put(cacheKey, response.clone());
    }
    return response;
  } catch (error) {
    const cachedResponse = await caches.match(cacheKey, { ignoreSearch: true });
    if (cachedResponse) return cachedResponse;
    throw error;
  }
}
