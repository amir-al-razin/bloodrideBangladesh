// BloodRide service worker. Two jobs, and it keeps them apart:
//   1. web push  - shows a donor alert and opens it when tapped (this was here before;
//                  do not lose it when touching the file)
//   2. installable app - caches the shell so /donor opens from a home screen and survives a lost
//                  connection. It deliberately never caches /api: a cached alert is stale data,
//                  and on a shared phone that is someone else's request.
const CACHE = "bloodride-v1";
const SHELL = ["/donor", "/icon.svg", "/manifest.webmanifest"];

self.addEventListener("push", (event) => {
  let data = { title: "BloodRide", body: "A patient near you needs blood.", url: "/donor" };
  try { data = { ...data, ...event.data.json() }; } catch (e) { /* keep the default text */ }
  event.waitUntil(self.registration.showNotification(data.title, {
    body: data.body,
    data: { url: data.url },
    tag: data.url,              // one notification per alert, even if sent twice
    requireInteraction: true,
    vibrate: [200, 100, 200],
  }));
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const url = event.notification.data && event.notification.data.url ? event.notification.data.url : "/donor";
  event.waitUntil((async () => {
    const tabs = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    for (const tab of tabs) {
      if (tab.url === url && "focus" in tab) return tab.focus();
    }
    return self.clients.openWindow(url);
  })());
});

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).catch(() => {}));
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
  );
  self.clients.claim();
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  const url = new URL(req.url);
  if (req.method !== "GET" || url.origin !== self.location.origin) return;
  if (url.pathname.startsWith("/api/")) return;      // never cached: live data only
  if (!req.mode || (req.mode !== "navigate" && !/\.(js|css|svg|png|jpg|webp|woff2?)$/.test(url.pathname))) return;

  event.respondWith(
    fetch(req)
      .then((res) => {
        if (res.ok) {
          const copy = res.clone();
          caches.open(CACHE).then((c) => c.put(req, copy)).catch(() => {});
        }
        return res;
      })
      .catch(() => caches.match(req).then((hit) => hit || caches.match("/donor")))
  );
});
