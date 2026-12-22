/* global self, caches, fetch, URL, Response */
/*
 * Red Belt ERP service worker: offline attendance only (ATT-007, ATT-008).
 * - Caches the /offline page and the static files it needs, nothing else.
 * - Never caches API responses: register data lives in IndexedDB, written by the page itself.
 * - Every other page goes straight to the network, so finance, refunds, payroll and approvals are
 *   never available offline.
 */
const CACHE = "rb-offline-v1";
const PAGE = "/offline";

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

const isStatic = (url) =>
  url.pathname.startsWith("/_next/static/") ||
  url.pathname.startsWith("/fonts/") ||
  url.pathname === "/icons.svg";

self.addEventListener("fetch", (event) => {
  const req = event.request;
  const url = new URL(req.url);
  if (req.method !== "GET" || url.origin !== self.location.origin || url.pathname.startsWith("/api/")) return;

  if (req.mode === "navigate" && url.pathname === PAGE) {
    // Network first so a new release is picked up; the cached copy when there is no connection.
    event.respondWith(
      fetch(req)
        .then((res) => {
          if (res.ok) {
            const copy = res.clone();
            caches.open(CACHE).then((c) => c.put(PAGE, copy));
          }
          return res;
        })
        .catch(() => caches.match(PAGE).then((r) => r || Response.error())),
    );
    return;
  }

  if (isStatic(url)) {
    // Build files have content hashes in their names, so a cached copy is always right.
    event.respondWith(
      caches.match(req).then(
        (hit) =>
          hit ||
          fetch(req).then((res) => {
            if (res.ok && url.pathname.startsWith("/_next/static/")) {
              const copy = res.clone();
              caches.open(CACHE).then((c) => c.put(req, copy));
            }
            return res;
          }),
      ),
    );
  }
});
