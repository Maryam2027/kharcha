// Change the version number whenever you change or add files
const CACHE = "kharcha-v2";
const CHART_FILE = "chart.umd.min.js";
// All paths are relative, so the app works inside a GitHub Pages folder
const APP_FILES = [
  "./", "index.html", "style.css", "app.js", "manifest.json",
  "icons/icon-192.png", "icons/icon-512.png", "icons/icon-maskable-512.png", "icons/apple-touch-icon.png"
];

// Install: save the app's files on the phone
self.addEventListener("install", (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    // "reload" skips the browser's own cache, so we store the newest files
    await cache.addAll(APP_FILES.map((file) => new Request(file, { cache: "reload" })));
    // Added separately: a missing chart library must not break the whole app
    await cache.add(new Request(CHART_FILE, { cache: "reload" }))
      .catch(() => console.warn(CHART_FILE + " is missing"));
    await self.skipWaiting();
  })());
});

// Activate: remove this app's old caches
self.addEventListener("activate", (event) => {
  event.waitUntil((async () => {
    for (const name of await caches.keys()) {
      if (name.startsWith("kharcha-") && name !== CACHE) await caches.delete(name);
    }
    await self.clients.claim();
  })());
});

async function respond(request) {
  const cache = await caches.open(CACHE);
  // Try the internet first so updates arrive, and fall back to the saved copy when offline
  try {
    const fresh = await fetch(request.url, { cache: "no-cache" });
    if (fresh.ok) await cache.put(request, fresh.clone());
    return fresh;
  } catch (error) {
    const saved = await cache.match(request, { ignoreSearch: true });
    if (saved) return saved;
    throw error;
  }
}

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method === "GET" && request.url.startsWith(self.registration.scope)) {
    event.respondWith(respond(request));
  }
});
