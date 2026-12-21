const CACHE = "haruflow-shell-v7";
const routes = [
  "/today",
  "/todos",
  "/upcoming",
  "/completed",
  "/trash",
  "/goals",
  "/week",
  "/tasks",
  "/settings",
  "/settings/favorites",
  "/settings/recurring",
];
self.addEventListener("install", (event) =>
  event.waitUntil(
    (async () => {
      const cache = await caches.open(CACHE);
      await cache.addAll([
        ...routes,
        "/manifest.json",
        "/icon-192.png",
        "/icon-512.png",
        "/loading-calendar.webp",
      ]);
      const html = await (await cache.match("/today")).text();
      const assets = [
        ...new Set(
          [...html.matchAll(/(?:src|href)="(\/_next\/static\/[^"]+)"/g)].map(
            (m) => m[1].replaceAll("&amp;", "&"),
          ),
        ),
      ];
      await cache.addAll(assets);
      for (const path of assets.filter((p) => p.includes(".css"))) {
        const css = await (await cache.match(path)).text();
        const urls = [
          ...css.matchAll(/url\(["']?([^"')]+\.woff2[^"')]*)["']?\)/g),
        ].map((m) => new URL(m[1], new URL(path, self.location.origin)).href);
        await cache.addAll(
          [...new Set(urls)].filter(
            (u) => new URL(u).origin === self.location.origin,
          ),
        );
      }
      await self.skipWaiting();
    })(),
  ),
);
self.addEventListener("activate", (event) =>
  event.waitUntil(
    (async () => {
      for (const key of await caches.keys())
        if (key.startsWith("haruflow-shell-") && key !== CACHE)
          await caches.delete(key);
      await self.clients.claim();
    })(),
  ),
);
self.addEventListener("fetch", (event) => {
  const req = event.request,
    url = new URL(req.url);
  if (
    req.method !== "GET" ||
    url.origin !== self.location.origin ||
    url.pathname.startsWith("/api/") ||
    req.headers.get("RSC") === "1"
  )
    return;
  if (req.mode === "navigate") {
    event.respondWith(
      (async () => {
        const cache = await caches.open(CACHE);
        try {
          const res = await fetch(req);
          if (res.ok && routes.includes(url.pathname))
            await cache.put(url.pathname, res.clone());
          return res;
        } catch {
          return (
            (await cache.match(url.pathname)) ||
            (await cache.match("/today")) ||
            Response.error()
          );
        }
      })(),
    );
    return;
  }
  if (
    url.pathname.startsWith("/_next/static/") ||
    url.pathname.startsWith("/icon-")
  )
    event.respondWith(
      (async () => {
        const c = await caches.open(CACHE),
          hit = await c.match(req);
        if (hit) return hit;
        const res = await fetch(req);
        if (res.ok) await c.put(req, res.clone());
        return res;
      })(),
    );
});
self.addEventListener("push", (event) => {
  let msg = {};
  try {
    msg = event.data?.json() || {};
  } catch {}
  event.waitUntil(
    (async () => {
      await self.registration.showNotification(msg.title || "하루비서", {
        body: msg.body || "",
        icon: "/icon-192.png",
        tag: msg.tag,
        data: { url: msg.url || "/today" },
      });
      if (typeof msg.tag === "string" && msg.tag.startsWith("test-")) {
        const clients = await self.clients.matchAll({
          type: "window",
          includeUncontrolled: true,
        });
        for (const client of clients)
          client.postMessage({ type: "push-test", tag: msg.tag });
      }
    })(),
  );
});
self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const path = event.notification.data?.url || "/today";
  const target =
    /^\/timer\/[a-f0-9-]{36}$/.test(path) ||
    path === "/today?modal=evening" ||
    path === "/settings"
      ? path
      : "/today";
  event.waitUntil(
    (async () => {
      const clients = await self.clients.matchAll({
        type: "window",
        includeUncontrolled: true,
      });
      if (clients.length) {
        const client = await clients[0].navigate(target);
        if (client) await client.focus();
      } else await self.clients.openWindow(target);
    })(),
  );
});
