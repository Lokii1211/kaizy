// ══════════════════════════════════════
// Kaizy Service Worker — Offline + Caching
// v2: Better caching strategies for 100K+ DAU
// ══════════════════════════════════════
const CACHE_NAME = 'kaizy-v6';
const OFFLINE_URL = '/offline.html';

// Critical assets to precache on install
const PRECACHE = [
  '/offline.html',
  '/kaizy-logo.png',
  '/icon-192.png',
  '/icon-512.png',
  '/manifest.json',
  '/oor.svg',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(PRECACHE))
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k.startsWith('kaizy-') && k !== CACHE_NAME).map((k) => caches.delete(k)))
    )
  );
  self.clients.claim();
});

// No account pages, API responses or server component payloads in Cache Storage.
self.addEventListener('fetch', event => {
  const {request} = event;
  const url = new URL(request.url);
  if(request.method !== 'GET' || url.origin !== self.location.origin) return;
  if(PRECACHE.includes(url.pathname) && !url.search && request.mode !== 'navigate') {
    event.respondWith(caches.match(request).then(hit=>hit || fetch(request)));
  } else if(request.mode === 'navigate') {
    event.respondWith(fetch(request).catch(()=>caches.match(OFFLINE_URL)));
  } else if(url.pathname.startsWith('/_next/static/')) {
    event.respondWith((async()=>{
      const cache=await caches.open(CACHE_NAME);
      const hit=await cache.match(request);
      if(hit) return hit;
      const response=await fetch(request);
      if(response.ok && !response.redirected) await cache.put(request,response.clone()).catch(()=>{});
      return response;
    })());
  }
});

self.addEventListener('push', (event) => {
  if (!event.data) return;

  let payload = {};
  try {
    payload = event.data.json();
  } catch {
    payload = { title: 'Kaizy', body: event.data.text() };
  }

  const { title, body, icon, url, tag } = payload;

  event.waitUntil(
    Promise.all([self.registration.showNotification(title || 'Kaizy', {
      body: body || '',
      icon: icon || '/icon-192.png',
      badge: '/icon-192.png',
      tag,
      data: { url: safeTarget(url) },
    }),self.clients.matchAll({type:'window',includeUncontrolled:true}).then(windows=>windows.forEach(client=>client.postMessage({type:'KAIZY_PUSH'})))])
  );
});

function safeTarget(value){
  try{const url=new URL(typeof value==='string'?value:'/',self.location.origin);return url.origin===self.location.origin?url.href:self.location.origin+'/';}catch{return self.location.origin+'/';}
}

self.addEventListener('notificationclick', (event) => {
  event.notification.close();

  const targetUrl = safeTarget(event.notification.data?.url);

  event.waitUntil(
    clients.matchAll({ type: 'window', includeUncontrolled: true }).then(async (windowClients) => {
      // Focus an existing Kaizy window if one is already open
      for (const client of windowClients) {
        const clientUrl = new URL(client.url);
        if (clientUrl.origin === self.location.origin && 'focus' in client) {
          const navigated=await client.navigate(targetUrl).catch(()=>null);
          if(navigated)return navigated.focus();
        }
      }
      // Otherwise open a new window
      if (clients.openWindow) {
        return clients.openWindow(targetUrl);
      }
    })
  );
});
