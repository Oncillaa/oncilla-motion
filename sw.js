// One cache per installation path. Never remove another local app's cache.
const base = new URL("./", self.location.href).href,
  prefix = "oncilla-motion:" + base + ":",
  cacheName = prefix + "v1.1.0-night-lab";
const shell = [
  "./",
  "./index.html",
  "./studio.css","./assets/rainline-hero.jpg","./assets/rainline-loop.webp",
  "./icon.svg",
  "./src/model.mjs",
  "./src/render.mjs",
  "./src/templates.mjs",
  "./src/app.mjs",
  "./src/export.mjs",
  "./src/raster.mjs",
];
self.addEventListener("install", (event) =>
  event.waitUntil(
    caches
      .open(cacheName)
      .then((cache) => cache.addAll(shell.map((x) => new URL(x, base).href)))
      .then(() => self.skipWaiting()),
  ),
);
self.addEventListener("activate", (event) =>
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((k) => k.startsWith(prefix) && k !== cacheName)
            .map((k) => caches.delete(k)),
        ),
      )
      .then(() => self.clients.claim()),
  ),
);
self.addEventListener("fetch", (event) => {
  const r = event.request,
    u = new URL(r.url);
  if (
    r.method !== "GET" ||
    u.origin !== self.location.origin ||
    !u.href.startsWith(base)
  )
    return;
  const allowed = shell.some((x) => new URL(x, base).pathname === u.pathname);
  if (!allowed) return;
  event.respondWith(
    caches
      .open(cacheName)
      .then(
        async (c) =>
          (await c.match(new URL(u.pathname, u.origin).href)) || fetch(r),
      ),
  );
});
