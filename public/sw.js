// 最小的 service worker：讓 PWA 可以安裝；資料都要即時，不做離線快取
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => e.waitUntil(self.clients.claim()));
self.addEventListener("fetch", () => {});
