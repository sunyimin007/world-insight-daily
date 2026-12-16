// 离线缓存：所有同源请求网络优先（保证拿到最新版本），断网时用缓存；缩略图缓存优先
const VERSION = "v2";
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
  if (url.origin === location.origin) {
    const key = url.pathname.endsWith("data.json") ? "data.json" : e.request;
    const bucket = url.pathname.endsWith("data.json") ? "data" : "shell-" + VERSION;
    e.respondWith(fetch(e.request).then((r) => {
      if (r.ok) { const copy = r.clone(); caches.open(bucket).then((c) => c.put(key, copy)); }
      return r;
    }).catch(() => caches.match(key, { ignoreSearch: true })));
    return;
  }
  if (url.hostname === "i.ytimg.com") {
    e.respondWith(caches.open("img").then((c) => c.match(e.request).then((hit) => hit || fetch(e.request).then((r) => {
      c.put(e.request, r.clone()); return r;
    }))));
  }
});
