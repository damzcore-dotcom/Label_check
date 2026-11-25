/*
 * Service worker pembersih cache otomatis:
 * Menghapus seluruh cache lama (v1..v4) agar browser selalu memuat kode & data terbaru dari server.
 * Foto bukti dan data pemeriksaan TIDAK pernah disimpan di cache perangkat (MB-05, MB-11).
 */
self.addEventListener('install', function (e) {
  self.skipWaiting();
});

self.addEventListener('activate', function (e) {
  e.waitUntil(
    caches.keys().then(function (keys) {
      return Promise.all(keys.map(function (k) { return caches.delete(k); }));
    }).then(function () {
      return self.registration.unregister();
    }).then(function () {
      return self.clients.matchAll({ type: 'window' });
    }).then(function (clients) {
      clients.forEach(function (client) {
        if (client.url && 'navigate' in client) {
          client.navigate(client.url);
        }
      });
    })
  );
});
