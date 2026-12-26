const worker = globalThis as any;
const CACHE = 'falchion-shell-v4';
const APP_SHELL = ['/', '/manifest.webmanifest', '/falchion-xeniaa-mark.svg'];

worker.addEventListener('install', (event: any) => {
  event.waitUntil(
    caches
      .open(CACHE)
      .then((cache: Cache) => cache.addAll(APP_SHELL))
      .then(() => worker.skipWaiting()),
  );
});

worker.addEventListener('activate', (event: any) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys: string[]) =>
        Promise.all(keys.filter((key) => key !== CACHE).map((key) => caches.delete(key))),
      )
      .then(() => worker.clients.claim()),
  );
});

worker.addEventListener('fetch', (event: any) => {
  const request = event.request as Request;
  const url = new URL(request.url);

  // Other sites (Google profile photos) load on their own; the page's rules block the worker from them.
  if (url.origin !== worker.location.origin) return;
  if (request.method !== 'GET' || url.pathname.startsWith('/api/')) return;

  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request)
        .then((response: Response) => {
          const copy = response.clone();
          caches.open(CACHE).then((cache: Cache) => cache.put(request, copy));
          return response;
        })
        .catch(() => caches.match(request).then((cached) => cached || caches.match('/'))),
    );
    return;
  }

  event.respondWith(
    caches.match(request).then((cached) => {
      const network = fetch(request)
        .then((response: Response) => {
          if (response.ok) {
            const copy = response.clone();
            caches.open(CACHE).then((cache: Cache) => cache.put(request, copy));
          }
          return response;
        })
        .catch(() => cached);
      return cached || network;
    }),
  );
});

// Phone alerts. The server sends only a short title, a line of text and the page to open.
worker.addEventListener('push', (event: any) => {
  let alert: any = {};
  try {
    alert = event.data?.json() || {};
  } catch {
    // Not one of ours: the general wording below still tells the person something is there.
  }
  event.waitUntil(
    worker.registration.showNotification(alert.title || 'You have a new notification', {
      body: alert.body || 'Open HRMS to see it.',
      icon: '/app-icon-192.png',
      data: { url: alert.url || '/notifications' },
    }),
  );
});

worker.addEventListener('notificationclick', (event: any) => {
  event.notification.close();
  let url = new URL(event.notification.data?.url || '/notifications', worker.location.origin);
  if (url.origin !== worker.location.origin)
    url = new URL('/notifications', worker.location.origin);
  // A page that is already open is brought forward; any other is left alone, with whatever is typed in it.
  event.waitUntil(
    worker.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((windows: any) => {
      const open = windows.find((client: any) => client.url === url.href);
      return open ? open.focus() : worker.clients.openWindow(url.href);
    }),
  );
});
