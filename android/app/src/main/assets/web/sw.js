// Service Worker para Rally Copilot
const CACHE_NAME = 'rally-copilot-v2';

self.addEventListener('install', (e) => {
  self.skipWaiting();
});

self.addEventListener('activate', (e) => {
  // Clear any old broken cache
  e.waitUntil(
    caches.keys().then(keys => Promise.all(
      keys.map(k => caches.delete(k))
    )).then(() => self.clients.claim())
  );
});

// Do not intercept or choke tile requests - let browser HTTP cache handle them at full speed!
self.addEventListener('fetch', (e) => {
  return;
});
