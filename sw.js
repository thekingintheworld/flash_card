// Offline cache for when the app is served from a website (e.g. GitHub Pages).
// Online: always the newest files from the website, so an update shows up straight away.
// Offline (or the network takes more than 4 seconds): the saved copy.
// CACHE holds the app version: a new version throws the old saved copy away.
// Keep it the same as APP_VERSION in js/app.js and the ?v= numbers in index.html.
var CACHE = 'ielts-flashcards-v1.0.4';
var FILES = ['./', 'index.html', 'css/styles.css', 'js/logic.js', 'js/app.js', 'js/packs.js', 'icon.svg', 'manifest.webmanifest'];
var SLOW_MS = 4000;

// One saved copy per file: "css/styles.css?v=1.0.3" and "css/styles.css" are the same file,
// and "./" is index.html.
function keyFor(url) {
  var u = new URL(url, self.registration.scope);
  u.search = '';
  u.hash = '';
  if (u.pathname.slice(-1) === '/') u.pathname += 'index.html';
  return u.href;
}

// Always ask the website (no-cache: the browser checks with the server instead of
// reusing its own copy).
function fromNetwork(url) {
  return fetch(new Request(url, { cache: 'no-cache', credentials: 'same-origin' }));
}

self.addEventListener('install', function (e) {
  e.waitUntil(caches.open(CACHE).then(function (cache) {
    return Promise.all(FILES.map(function (f) {
      var url = new URL(f, self.registration.scope).href;
      return fromNetwork(url).then(function (res) {
        if (res.ok) return cache.put(keyFor(url), res);
      });
    }));
  }).then(function () { return self.skipWaiting(); }));
});

self.addEventListener('activate', function (e) {
  e.waitUntil(caches.keys().then(function (keys) {
    return Promise.all(keys.filter(function (k) { return k !== CACHE; }).map(function (k) { return caches.delete(k); }));
  }).then(function () { return self.clients.claim(); }));
});

self.addEventListener('fetch', function (e) {
  var req = e.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== location.origin) return;
  var key = keyFor(req.url);
  e.respondWith(caches.open(CACHE).then(function (cache) {
    return new Promise(function (resolve, reject) {
      var done = false;
      var finish = function (res) { if (!done) { done = true; resolve(res); } };
      var useSaved = function () {
        return cache.match(key).then(function (saved) { if (saved) finish(saved); return saved; });
      };
      // Slow network: show the saved copy (the download still finishes and is saved for next time).
      var timer = setTimeout(useSaved, SLOW_MS);
      fromNetwork(req.url).then(function (res) {
        clearTimeout(timer);
        if (res && res.ok) cache.put(key, res.clone());
        finish(res);
      }, function () {
        clearTimeout(timer);
        useSaved().then(function (saved) {
          if (!saved && !done) { done = true; reject(new Error('Offline and not saved')); }
        });
      });
    });
  }));
});
