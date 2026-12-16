// 离线缓存：页面外壳缓存优先，data.json 网络优先（离线时用上次的数据）
const VERSION = "v1";
const SHELL = ["./", "index.html", "style.css", "app.js", "manifest.webmanifest", "icons/icon-192.png", "icons/icon-512.png"];

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open("shell-" + VERSION).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(
    keys.filter((k) => k.startsWith("shell-") && k !== "shell-" + VERSION).map((k) => caches.delete(k))
  )).then(() => self.clients.claim()));
});

self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== "GET") return;
  if (url.origin === location.origin && url.pathname.endsWith("data.json")) {
    e.respondWith(fetch(e.request).then((r) => {
      const copy = r.clone();
      caches.open("data").then((c) => c.put("data.json", copy));
      return r;
    }).catch(() => caches.match("data.json")));
    return;
  }
  if (url.origin === location.origin) {
    e.respondWith(caches.match(e.request).then((hit) => hit || fetch(e.request).then((r) => {
      const copy = r.clone();
      caches.open("shell-" + VERSION).then((c) => c.put(e.request, copy));
      return r;
    })));
    return;
  }
  // 缩略图：缓存后离线可看
  if (url.hostname === "i.ytimg.com") {
    e.respondWith(caches.open("img").then((c) => c.match(e.request).then((hit) => hit || fetch(e.request).then((r) => {
      c.put(e.request, r.clone()); return r;
    }))));
  }
});
