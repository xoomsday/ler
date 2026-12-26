const CACHE_SERIAL = '84';
const CACHE_BASE = 'ler-cache-';
const CACHE_NAME = CACHE_BASE + CACHE_SERIAL;

const assetsToCache = [
  './',
  './LocalEbookReader.html',
  './ler.css',
  './ler-dark.css',
  './ler.js',
  './jszip.min.js',
  './foliate-js/view.js',
  './foliate-js/epub.js',
  './foliate-js/epubcfi.js',
  './foliate-js/paginator.js',
  './foliate-js/fixed-layout.js',
  './foliate-js/progress.js',
  './foliate-js/overlayer.js',
  './foliate-js/text-walker.js',
  './foliate-js/vendor/zip.js',
  './LER.svg',
  './LER-192.png',
  './LER-512.png',
  './manifest.json'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then((cache) => {
        console.log('Opened cache');
        return cache.addAll(assetsToCache);
      })
  );
});

self.addEventListener('fetch', (event) => {
  event.respondWith(
    caches.match(event.request)
      .then((response) => {
        // Cache hit - return response
        if (response) {
          return response;
        }

        // Clone the request because it's a stream and can only be consumed once
        const fetchRequest = event.request.clone();

        return fetch(fetchRequest).then(
          (response) => {
            // Check if we received a valid response
            if (!response || response.status !== 200 || response.type !== 'basic') {
              return response;
            }

            // Clone the response because it's a stream and can only be consumed once
            const responseToCache = response.clone();

            caches.open(CACHE_NAME)
              .then((cache) => {
                cache.put(event.request, responseToCache);
              });

            return response;
          }
        );
      })
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((cacheNames) => {
      return Promise.all(
        cacheNames.map((cacheName) => {
          if (cacheName.startsWith(CACHE_BASE) &&
              cacheName != CACHE_NAME) {
            return caches.delete(cacheName);
          }
        })
      );
    })
  );
});
