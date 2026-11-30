// 회찡 사무실 PWA Service Worker (네트워크 우선 · 민감 API 캐시 금지)
const CACHE_NAME = "hoejjing-office-static-v1";
const STATIC_ASSETS = [
  "/icons/icon.svg",
  "/icons/icon-192.png",
  "/icons/icon-512.png",
  "/fonts/Pretendard-Regular.subset.woff2",
  "/fonts/Pretendard-SemiBold.subset.woff2",
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(STATIC_ASSETS)).catch(() => {})
  );
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
    )
  );
  self.clients.claim();
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  // API·방 데이터·HTML 문서는 절대 캐시하지 않고 네트워크 직통
  if (
    url.pathname.startsWith("/r/") ||
    url.pathname.startsWith("/s/") ||
    url.pathname.startsWith("/api/") ||
    req.mode === "navigate"
  ) {
    return;
  }

  if (STATIC_ASSETS.includes(url.pathname)) {
    event.respondWith(
      caches.match(req).then((cached) => cached || fetch(req))
    );
  }
});
