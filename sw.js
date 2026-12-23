// İlaç Saati service worker: çevrimdışı kabuk + bildirimler
const CACHE = "ilac-v3";
const API = "https://bebeknicat.duckdns.org/ilac/api";
const SHELL = ["./", "index.html", "style.css?v=3", "app.js?v=3", "manifest.webmanifest", "icon.svg", "icon-192.png"];

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});
self.addEventListener("activate", (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener("fetch", (e) => {
  const u = new URL(e.request.url);
  if (e.request.method !== "GET" || u.origin !== location.origin) return;
  // önce ağ, olmazsa önbellek (güncellemeler hemen gelsin)
  e.respondWith(
    fetch(e.request.url, { cache: "no-cache" }).then((r) => {
      const copy = r.clone();
      caches.open(CACHE).then((c) => c.put(e.request, copy));
      return r;
    }).catch(() => caches.match(e.request, { ignoreSearch: u.pathname.endsWith("/") }).then((r) => r || caches.match("index.html")))
  );
});

self.addEventListener("push", (e) => {
  let d = {};
  try { d = e.data.json(); } catch { d = { title: "İlaç Saati", body: e.data?.text() || "" }; }
  const actions = d.tok ? [{ action: "take", title: "✓ İçtim" }, { action: "snooze", title: "10 dk ertele" }] : [];
  e.waitUntil(self.registration.showNotification(d.title || "İlaç Saati", {
    body: d.body,
    tag: d.tag,
    renotify: true,
    requireInteraction: !!d.tok,
    icon: "icon-192.png",
    badge: "badge-96.png",
    vibrate: [200, 100, 200, 100, 400],
    data: d,
    actions,
  }));
});

self.addEventListener("notificationclick", (e) => {
  const d = e.notification.data || {};
  e.notification.close();
  if (e.action === "take" || e.action === "snooze") {
    e.waitUntil(
      fetch(API + "/act", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ tok: d.tok, action: e.action, minutes: 10 }),
      }).then(async (r) => {
        if (!r.ok) throw new Error();
        const cs = await self.clients.matchAll({ type: "window" });
        cs.forEach((c) => c.postMessage({ type: "refresh" }));
      }).catch(() => self.registration.showNotification("Kaydedilemedi", { body: "Uygulamayı açıp işaretle.", tag: "ilac-err" }))
    );
    return;
  }
  const target = new URL(d.time ? `./?d=${d.date}&t=${d.time}` : "./", self.registration.scope).href;
  e.waitUntil((async () => {
    const cs = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    for (const c of cs) {
      if (c.url.startsWith(self.registration.scope)) {
        await c.focus();
        c.postMessage({ type: "refresh" });
        return c.navigate ? c.navigate(target).catch(() => {}) : undefined;
      }
    }
    return self.clients.openWindow(target);
  })());
});
