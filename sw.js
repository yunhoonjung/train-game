/* 서비스 워커: 사전 저장 + 캐시 우선. 파일을 바꾸면 CACHE_VERSION을 올린다. */
var CACHE_PREFIX = 'train-game-';
var CACHE_VERSION = 'v18';
var CACHE_NAME = CACHE_PREFIX + CACHE_VERSION;

var PRECACHE = [
  './',
  './index.html',
  './manifest.json',
  './css/style.css',
  './css/hud.css',
  './css/quiz.css',
  './css/home.css',
  './css/mission.css',
  './css/tutorial.css',
  './js/pwa.js',
  './js/store.js',
  './js/boards.js',
  './js/grid.js',
  './js/board.js',
  './js/history.js',
  './js/sim.js',
  './js/logic.js',
  './js/missions.js',
  './js/quiz.js',
  './js/riders.js',
  './js/view.js',
  './js/input.js',
  './js/sprites.js',
  './js/draw.js',
  './js/hud.js',
  './js/mission-ui.js',
  './js/quiz-ui.js',
  './js/sound.js',
  './js/react.js',
  './js/home.js',
  './js/tutorial.js',
  './js/play.js',
  './js/main.js',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/icon-maskable-512.png',
  './assets/home-bg.jpg',
  './assets/grass-tile.jpg',
  './assets/obj-station.png',
  './assets/obj-station-grand.png',
  './assets/obj-house.png',
  './assets/obj-tree.png',
  './assets/obj-pond.png',
  './assets/obj-tunnel.png',
  './assets/obj-crate.png',
  './assets/train-engine.png',
  './assets/train-express.png',
  './assets/train-diesel.png',
  './assets/train-coach.png',
  './assets/train-cargo.png',
  './assets/ico-rail.png',
  './assets/ico-special.png',
  './assets/ico-deco.png',
  './assets/ico-erase.png',
  './assets/ico-undo.png',
  './assets/ico-home.png',
  './assets/ico-school.png',
  './assets/ico-music.png',
  './assets/ico-turtle.png',
  './assets/ico-rabbit.png',
  './assets/ico-bear.png',
  './assets/ico-luggage.png',
  './assets/ico-star.png',
  './assets/ico-hand.png',
  './assets/ico-next.png',
  './assets/ico-replay.png',
  './assets/ico-grid.png',
  './assets/ico-speaker.png'
];

self.addEventListener('install', function (e) {
  e.waitUntil(
    caches.open(CACHE_NAME).then(function (cache) {
      return cache.addAll(PRECACHE);
    }).then(function () {
      return self.skipWaiting();
    })
  );
});

self.addEventListener('activate', function (e) {
  e.waitUntil(
    caches.keys().then(function (keys) {
      return Promise.all(keys.map(function (k) {
        if (k.indexOf(CACHE_PREFIX) === 0 && k !== CACHE_NAME) {
          return caches.delete(k);
        }
        return null;
      }));
    }).then(function () {
      return self.clients.claim();
    })
  );
});

self.addEventListener('fetch', function (e) {
  var req = e.request;
  if (req.method !== 'GET') { return; }
  if (new URL(req.url).origin !== self.location.origin) { return; }
  e.respondWith(
    caches.open(CACHE_NAME).then(function (cache) {
      return cache.match(req, { ignoreSearch: true }).then(function (hit) {
        if (hit) { return hit; }
        return fetch(req).catch(function () {
          if (req.mode === 'navigate') { return cache.match('./index.html'); }
          return Response.error();
        });
      });
    })
  );
});

/* 페이지의 확인 요청: 사전 저장 목록이 모두 캐시에 있는지 답한다. */
self.addEventListener('message', function (e) {
  if (!e.data || e.data.type !== 'check-cache' || !e.ports || !e.ports[0]) { return; }
  var port = e.ports[0];
  caches.open(CACHE_NAME).then(function (cache) {
    return Promise.all(PRECACHE.map(function (u) { return cache.match(u); }));
  }).then(function (res) {
    var ok = true;
    for (var i = 0; i < res.length; i++) { if (!res[i]) { ok = false; } }
    port.postMessage({ ok: ok, version: CACHE_NAME });
  }).catch(function () {
    port.postMessage({ ok: false });
  });
});
