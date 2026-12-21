/* 캔버스 그리기(묶음 B). 규칙, 입력, 저장을 모른다. 그림 기준은 docs/samples/style-sample.js (빛은 왼쪽 위, 그림자는 오른쪽 아래).

층
  1 정적 층(오프스크린): 하늘, 판 테두리, 잔디, 칸 외곽선, 장식, 선로, 역. 화면보다 25%씩 넓게 한 번 그려 두고,
    이동은 그 그림을 옮겨 붙이기만 한다. 선로가 바뀌거나(version) 확대가 바뀌거나 넓힌 밖으로 나가면 다시 그린다.
  2 움직이는 층(매 프레임): 기차, 연기/바람선, 터널(기차 위를 덮음). shadowBlur, filter는 쓰지 않는다.

공개 함수 (전역 TrainDraw)
  init(canvas)                   그릴 캔버스를 정한다.
  resize(wPx, hPx, dpr)          화면 크기(CSS px)와 기기 배율. 배율은 1.5로 자른다. 정적 층도 버린다.
  frame(scene, view, tMs)        한 프레임을 그린다. 반환: 곧 한 프레임 더 필요하면 true(확대 중 임시 그림을 쓴 경우).
      scene = { game,            TrainLogic.createGame 결과(w, h, version, eachPiece, geometry)
                trains: [{ kind: 'steam'|'diesel'|'fast', cars: [{x, y, angle}, ...] }] 생략 가능
                  cars는 칸 좌표, 맨 앞(기관차)이 0번째, 그 뒤 객차(최대 2). angle은 라디안(0 = 오른쪽).
                  trains를 생략하면 game.pose(0)의 기관차 1량(증기)만 그린다. }
      view = TrainView 객체에서 camera() -> [cx, cy, z], toScreen(cx, cy) -> {x, y}만 쓴다.
  invalidate()                   정적 층을 버린다(장식 모양이나 판이 통째로 바뀔 때).
  thumb(work, ctx, wPx, hPx)     작은 미리보기를 ctx의 (0,0)에서 wPx x hPx로 그린다. 매번 그리므로 한 번 그려 캐시해서 쓴다.
      work = { pieces: [{x, y, t, r}] } 또는 { p: [x, y, 종류번호, r, ...] }(저장 형식). 종류번호 0 직선 1 곡선 2 역 3 터널 4 교차.
  drawVehicle(ctx, kind, x, y, angle, z)   기차 한 량을 px 좌표에 그린다(첫 화면과 묶음 버튼용). kind: steam diesel fast car1 car2
  drawTileGrid(ctx, cells)       칸 외곽선. cells = [[[x,y], ...], ...] 칸마다 꼭짓점 px. 4각과 6각이 같다.
의존: TrainLogic(linkGeometry, pointAt, SHAPES). 6각은 꼭짓점 목록과 기하만 있으면 되도록 칸 모양에 독립이다(역 방향은 4각만). */
(function (root) {
  'use strict';

  // ---- 기준값 ----
  var DPR_MAX = 1.5;            // 화면 배율 상한
  var CACHE_MARGIN = 0.25;      // 정적 층이 화면보다 사방으로 더 넓은 비율
  var ZOOM_REUSE_MS = 120;      // 확대 중 이 시간 안에는 임시로 늘려 붙인 그림을 쓴다
  var ZOOM_REUSE_MIN = 0.6;     // 임시 그림을 써도 되는 확대 비율 범위
  var ZOOM_REUSE_MAX = 1.7;
  var GRID_MIN_Z = 20;          // 이보다 작게 보이면 칸 외곽선을 그리지 않는다(px/칸)
  var DETAIL_MIN_Z = 28;        // 이보다 작게 보이면 풀잎과 자갈 알갱이를 생략한다
  var SPRITE_Z = 160;           // 스프라이트를 그려 둘 때의 칸 크기(px)
  var VEHICLE_UNIT = 86;        // 차량 그림 좌표의 칸 크기(샘플과 같음)
  var NEAR_TRACK = 1;           // 이 칸 안에 선로가 있으면 나무가 줄어든다
  var DECOR_TREE = 0.14, DECOR_TREE_NEAR = 0.07, DECOR_BUSH = 0.06, DECOR_FLOWER = 0.05, DECOR_ROCK = 0.02;
  var DECOR_HOUSE = 0.015, DECOR_POND = 0.01;
  var RAIL_OFFSET = 0.16;       // 레일 중심선에서 옆으로(칸)
  var TAU = Math.PI * 2;
  var TYPE_NAMES = ['straight', 'curve', 'station', 'tunnel', 'cross'];   // 저장 번호 순서(logic.js PIECES와 같다)
  var TYPE_LINKS = { straight: [[1, 3]], curve: [[0, 1]], station: [[1, 3]], tunnel: [[1, 3]], cross: [[1, 3], [0, 2]] };

  // ---- 상태(캐시) ----
  var canvas = null, ctx = null, viewW = 0, viewH = 0, dpr = 1;
  var cache = null, cacheInfo = null;      // cacheInfo: {ccx, ccy, z, ver, cssW, cssH, at}
  var srcCache = null;                     // {ver, game, src}
  var sprites = {};

  /* ---------- 작은 도구 ---------- */
  function hash(x, y, salt) {            // 칸 좌표로 정해지는 0~1 값(저장 불필요)
    var h = (x * 374761393 + y * 668265263 + salt * 2147483647) | 0;
    h = ((h ^ (h >>> 13)) * 1274126177) | 0;
    h = h ^ (h >>> 16);
    return (h >>> 0) / 4294967296;
  }
  function rr(c, x, y, w, h, r) {
    c.beginPath();
    c.moveTo(x + r, y); c.lineTo(x + w - r, y); c.arcTo(x + w, y, x + w, y + r, r);
    c.lineTo(x + w, y + h - r); c.arcTo(x + w, y + h, x + w - r, y + h, r);
    c.lineTo(x + r, y + h); c.arcTo(x, y + h, x, y + h - r, r);
    c.lineTo(x, y + r); c.arcTo(x, y, x + r, y, r); c.closePath();
  }
  function circle(c, x, y, r, fill) { c.beginPath(); c.arc(x, y, r, 0, TAU); c.fillStyle = fill; c.fill(); }
  function ell(c, x, y, rx, ry, fill) {
    c.save(); c.translate(x, y); c.scale(1, ry / rx); c.beginPath(); c.arc(0, 0, rx, 0, TAU); c.restore();
    c.fillStyle = fill; c.fill();
  }
  function ellPath(c, x, y, rx, ry) {
    c.save(); c.translate(x, y); c.scale(1, ry / rx); c.beginPath(); c.arc(0, 0, rx, 0, TAU); c.restore();
  }
  function lin(c, x0, y0, x1, y1, stops) {
    var g = c.createLinearGradient(x0, y0, x1, y1), i;
    for (i = 0; i < stops.length; i++) { g.addColorStop(stops[i][0], stops[i][1]); }
    return g;
  }
  function rad(c, x, y, r, stops) {
    var g = c.createRadialGradient(x, y, 0, x, y, r), i;
    for (i = 0; i < stops.length; i++) { g.addColorStop(stops[i][0], stops[i][1]); }
    return g;
  }
  function newCanvas(w, h) { var c = document.createElement('canvas'); c.width = w; c.height = h; return c; }

  /* 스프라이트: 한 번 그려 두고 크기만 바꿔 붙인다. fn은 (0,0)이 가운데인 좌표로 SPRITE_Z 기준으로 그린다. */
  function sprite(key, w, h, fn) {
    var c, x;
    if (!sprites[key]) {
      c = newCanvas(w, h); x = c.getContext('2d'); x.translate(w / 2, h / 2); fn(x); sprites[key] = c;
    }
    return sprites[key];
  }
  function blit(c, spr, x, y, scale) {
    var w = spr.width * scale, h = spr.height * scale;
    c.drawImage(spr, x - w / 2, y - h / 2, w, h);
  }

  /* ---------- 선로 자료 ---------- */
  var geoCache = {};
  function geom(shapeName, a, b) {          // 칸 가운데 기준 선 모양(칸 단위). logic.js와 같은 값
    var key = shapeName + a + '_' + b;
    if (!geoCache[key]) { geoCache[key] = root.TrainLogic.linkGeometry(root.TrainLogic.SHAPES[shapeName], a, b); }
    return geoCache[key];
  }
  function rotLinks(links, r) {
    var out = [], i;
    for (i = 0; i < links.length; i++) { out.push([(links[i][0] + r) % 4, (links[i][1] + r) % 4]); }
    return out;
  }

  /* 선로 원본 src = { cols, rows, shape, items: [{x, y, t, links}], at(x,y) -> item|null }. game 또는 work에서 만든다. */
  function makeSource(cols, rows, shape, items) {
    var map = {}, i;
    for (i = 0; i < items.length; i++) { map[items[i].y * 100000 + items[i].x] = items[i]; }
    return {
      cols: cols, rows: rows, shape: shape, items: items,
      at: function (x, y) { return map[y * 100000 + x] || null; }
    };
  }
  function sourceFromGame(game) {
    var items = [];
    game.eachPiece(function (x, y, piece, links) { items.push({ x: x, y: y, t: piece.t, links: links }); });
    return makeSource(game.w, game.h, 'square', items);
  }
  function sourceFromWork(work) {          // 미리보기: 쓰는 칸만 잘라 왼쪽 위로 옮긴다
    var raw = [], i, p, t, minX = 1e9, minY = 1e9, maxX = -1, maxY = -1, items = [];
    if (work.pieces) { raw = work.pieces; }
    else if (work.p) { for (i = 0; i + 3 < work.p.length; i += 4) { raw.push({ x: work.p[i], y: work.p[i + 1], t: work.p[i + 2], r: work.p[i + 3] }); } }
    for (i = 0; i < raw.length; i++) {
      p = raw[i]; t = typeof p.t === 'number' ? TYPE_NAMES[p.t] : p.t;
      if (!TYPE_LINKS[t]) { continue; }
      items.push({ x: p.x, y: p.y, t: t, links: rotLinks(TYPE_LINKS[t], p.r || 0) });
      minX = Math.min(minX, p.x); maxX = Math.max(maxX, p.x); minY = Math.min(minY, p.y); maxY = Math.max(maxY, p.y);
    }
    if (!items.length) { return makeSource(5, 3, 'square', []); }
    minX -= 1; minY -= 1; maxX += 1; maxY += 1;
    for (i = 0; i < items.length; i++) { items[i].x -= minX; items[i].y -= minY; }
    return makeSource(maxX - minX + 1, maxY - minY + 1, 'square', items);
  }
  function nearTrack(src, x, y) {
    var dx, dy;
    for (dy = -NEAR_TRACK; dy <= NEAR_TRACK; dy++) {
      for (dx = -NEAR_TRACK; dx <= NEAR_TRACK; dx++) { if (src.at(x + dx, y + dy)) { return true; } }
    }
    return false;
  }
  function isVertical(item) { return item.links[0][0] % 2 === 0; }   // 4각 전용: 위/아래로 이어진 직선

  /* ---------- 배경 ---------- */
  function splotchSprite(light) {
    return sprite('splotch' + light, 64, 64, function (c) {
      c.fillStyle = rad(c, 0, 0, 32, light ?
        [[0, 'rgba(190,240,150,0.30)'], [1, 'rgba(190,240,150,0)']] : [[0, 'rgba(80,160,80,0.22)'], [1, 'rgba(80,160,80,0)']]);
      c.fillRect(-32, -32, 64, 64);
    });
  }
  function paintSky(c, W, H) {
    c.fillStyle = lin(c, 0, 0, 0, H, [[0, '#9bd7f4'], [1, '#6fbbe8']]);
    c.fillRect(0, 0, W, H);
  }
  function paintFrame(c, L) {
    var bw = L.cols * L.C, bh = L.rows * L.C;
    rr(c, L.ox - 12 + 5, L.oy - 12 + 8, bw + 24, bh + 24, 16); c.fillStyle = 'rgba(20,60,100,0.28)'; c.fill();
    rr(c, L.ox - 12, L.oy - 12, bw + 24, bh + 24, 16);
    c.fillStyle = lin(c, 0, L.oy - 12, 0, L.oy + bh + 12, [[0, '#fff7e3'], [1, '#e9d6ae']]); c.fill();
  }
  function paintGrass(c, L, rg, detail) {
    var C = L.C, bw = L.cols * C, bh = L.rows * C, x, y, px, py, r, sp0 = splotchSprite(0), sp1 = splotchSprite(1);
    c.fillStyle = lin(c, L.ox, L.oy, L.ox + bw * 0.3, L.oy + bh, [[0, '#9bd985'], [1, '#86cb73']]);
    c.fillRect(L.ox - 2, L.oy - 2, bw + 4, bh + 4);
    for (y = rg.y0; y <= rg.y1; y++) {
      for (x = rg.x0; x <= rg.x1; x++) {
        if ((x + y) % 2) { c.fillStyle = 'rgba(255,255,255,0.06)'; c.fillRect(L.ox + x * C, L.oy + y * C, C, C); }
        if (hash(x, y, 11) < 0.6) {
          r = (0.35 + hash(x, y, 12) * 0.6) * C; px = L.ox + (x + hash(x, y, 13)) * C; py = L.oy + (y + hash(x, y, 14)) * C;
          blit(c, hash(x, y, 15) < 0.5 ? sp0 : sp1, px, py, r / 32 * 0.5 * 1.0);
        }
      }
    }
    if (detail) { paintBlades(c, L, rg); }
    c.fillStyle = lin(c, 0, L.oy, 0, L.oy + 16, [[0, 'rgba(30,90,50,0.30)'], [1, 'rgba(30,90,50,0)']]);   // 테두리가 빛을 가림
    c.fillRect(L.ox, L.oy, bw, 16);
    c.fillStyle = lin(c, L.ox, 0, L.ox + 16, 0, [[0, 'rgba(30,90,50,0.26)'], [1, 'rgba(30,90,50,0)']]);
    c.fillRect(L.ox, L.oy, 16, bh);
    c.fillStyle = lin(c, 0, L.oy + bh, 0, L.oy + bh - 8, [[0, 'rgba(30,90,50,0.12)'], [1, 'rgba(30,90,50,0)']]);
    c.fillRect(L.ox, L.oy + bh - 8, bw, 8);
  }
  function paintBlades(c, L, rg) {            // 풀잎: 어두운 선과 밝은 선을 각각 한 번에 긋는다
    var C = L.C, x, y, k, tx, ty, pass;
    c.lineCap = 'round';
    for (pass = 0; pass < 2; pass++) {
      c.strokeStyle = pass ? 'rgba(210,250,180,0.35)' : 'rgba(60,140,70,0.35)'; c.lineWidth = pass ? 1 : 1.6;
      c.beginPath();
      for (y = rg.y0; y <= rg.y1; y++) {
        for (x = rg.x0; x <= rg.x1; x++) {
          for (k = 0; k < 2; k++) {
            tx = L.ox + (x + hash(x, y, 20 + k)) * C; ty = L.oy + (y + hash(x, y, 30 + k)) * C;
            if (pass) { c.moveTo(tx - 1, ty - 1); c.lineTo(tx - 3, ty - 5); }
            else { c.moveTo(tx, ty); c.lineTo(tx - 2, ty - 5); c.moveTo(tx, ty); c.lineTo(tx + 2, ty - 4); }
          }
        }
      }
      c.stroke();
    }
  }

  /* ---------- 칸 외곽선: 살짝 파인 느낌. 선로보다 약하게 ---------- */
  function polyBatch(c, cells, dx, dy) {
    var i, j, p;
    c.beginPath();
    for (i = 0; i < cells.length; i++) {
      p = cells[i]; c.moveTo(p[0][0] + dx, p[0][1] + dy);
      for (j = 1; j < p.length; j++) { c.lineTo(p[j][0] + dx, p[j][1] + dy); }
      c.closePath();
    }
  }
  function drawTileGrid(c, cells, scale) {
    var k = scale || 1;
    c.save(); c.lineJoin = 'round';
    polyBatch(c, cells, 1.2 * k, 1.2 * k); c.strokeStyle = 'rgba(30,100,50,0.22)'; c.lineWidth = 2 * k; c.stroke();
    polyBatch(c, cells, -0.8 * k, -0.8 * k); c.strokeStyle = 'rgba(255,255,255,0.38)'; c.lineWidth = 1.5 * k; c.stroke();
    c.restore();
  }
  function squareCells(L, rg) {
    var out = [], x, y, C = L.C, x0, y0;
    for (y = rg.y0; y <= rg.y1; y++) {
      for (x = rg.x0; x <= rg.x1; x++) {
        x0 = L.ox + x * C; y0 = L.oy + y * C;
        out.push([[x0, y0], [x0 + C, y0], [x0 + C, y0 + C], [x0, y0 + C]]);
      }
    }
    return out;
  }

  /* ---------- 장식: 칸 좌표 해시로 정해진다. 선로 칸에는 놓지 않고 가까운 칸은 나무가 절반 ---------- */
  var TREE_TONES = [['#3f9a48', '#58b85a', '#a8e47e'], ['#3d8f6a', '#58b184', '#a6e8c0'], ['#5f9a3c', '#86c04e', '#d4ee8c']];
  function treeSprite(shape, tone) {
    return sprite('tree' + shape + tone, 150, 150, function (c) {
      var r = SPRITE_Z * 0.30, n = [5, 6, 7, 6][shape], pal = TREE_TONES[tone], i, a;
      ell(c, r * 0.35, r * 0.45, r * 1.05, r * 0.95, 'rgba(25,70,35,0.28)');
      circle(c, 0, 0, r, pal[0]);
      for (i = 0; i < n; i++) {
        a = i * TAU / n + shape * 0.7;
        circle(c, Math.cos(a) * r * 0.5, Math.sin(a) * r * 0.5, r * (0.5 + 0.05 * shape), pal[1]);
      }
      circle(c, -r * 0.18, -r * 0.22, r * 0.68, rad(c, -r * 0.3, -r * 0.35, r * 0.8, [[0, pal[2]], [1, pal[1]]]));
      circle(c, -r * 0.38, -r * 0.42, r * 0.14, 'rgba(255,255,255,0.45)');
      circle(c, r * 0.15, -r * 0.05, r * 0.09, 'rgba(255,255,255,0.25)');
    });
  }
  var FLOWERS = ['#ff8fb1', '#ffd44a', '#ffffff', null];
  function bushSprite(v) {
    return sprite('bush' + v, 150, 110, function (c) {
      var r = SPRITE_Z * 0.2, i;
      ell(c, r * 0.4, r * 0.5, r * 1.3, r * 0.8, 'rgba(25,70,35,0.26)');
      circle(c, -r * 0.55, r * 0.1, r * 0.7, '#4aa552'); circle(c, r * 0.5, r * 0.1, r * 0.7, '#46a04f');
      circle(c, 0, -r * 0.2, r * 0.85, rad(c, -r * 0.3, -r * 0.5, r, [[0, '#a2e27c'], [1, '#4ea956']]));
      if (FLOWERS[v]) { for (i = 0; i < 4; i++) { circle(c, -r * 0.5 + i * r * 0.35, -r * 0.1 + (i % 2) * r * 0.3, r * 0.14, FLOWERS[v]); } }
    });
  }
  var ROOFS = [[['#ff8a73', '#e5483a'], ['#cf3a2f', '#a82a24']], [['#6fb4f0', '#3f86cf'], ['#2f6fb8', '#215591']], [['#ffd06a', '#f0a930'], ['#d88f1c', '#b3720f']]];
  function houseSprite(v) {
    return sprite('house' + v, 140, 120, function (c) {
      var w = SPRITE_Z * 0.62, h = SPRITE_Z * 0.46, l = -w / 2, t = -h / 2, i, roof = ROOFS[v][0], dark = ROOFS[v][1];
      rr(c, l + 6, t + 8, w, h, 6); c.fillStyle = 'rgba(25,60,35,0.30)'; c.fill();
      rr(c, l - 2, t - 2, w + 4, h + 5, 5); c.fillStyle = '#f3e6c8'; c.fill();
      rr(c, l - 2, t + h * 0.72, w + 4, h * 0.3 + 1, 4); c.fillStyle = '#d4c19b'; c.fill();
      rr(c, l, t, w, h * 0.5, 4); c.fillStyle = lin(c, 0, t, 0, t + h * 0.5, [[0, roof[0]], [1, roof[1]]]); c.fill();
      rr(c, l, t + h * 0.5, w, h * 0.46, 4); c.fillStyle = lin(c, 0, t + h * 0.5, 0, t + h * 0.96, [[0, dark[0]], [1, dark[1]]]); c.fill();
      c.fillStyle = 'rgba(255,255,255,0.35)'; c.fillRect(l + 3, t + 2, w - 6, 2);
      c.fillStyle = 'rgba(80,30,20,0.35)'; c.fillRect(l + 2, t + h * 0.5 - 1, w - 4, 2);
      c.strokeStyle = 'rgba(0,0,0,0.10)'; c.lineWidth = 1;
      for (i = 1; i < 6; i++) { c.beginPath(); c.moveTo(l + i * w / 6, t + 3); c.lineTo(l + i * w / 6, t + h * 0.46); c.stroke(); }
      rr(c, l + w * 0.68 + 3, t + 7, 12, 12, 2); c.fillStyle = 'rgba(25,60,35,0.3)'; c.fill();
      rr(c, l + w * 0.68, t + 4, 12, 12, 2); c.fillStyle = '#a65f4b'; c.fill();
      c.fillStyle = '#d98d72'; c.fillRect(l + w * 0.68, t + 4, 12, 3);
      c.fillStyle = '#3b3633'; c.fillRect(l + w * 0.68 + 3, t + 8, 6, 5);
    });
  }
  function pondSprite() {
    return sprite('pond', 190, 140, function (c) {
      var rx = SPRITE_Z * 0.34, ry = SPRITE_Z * 0.22, i;
      ell(c, 3, 4, rx + 6, ry + 6, 'rgba(25,70,35,0.22)');
      ell(c, 0, 0, rx + 6, ry + 6, '#eadba9'); ell(c, -1, -1, rx + 4, ry + 4, '#f6ecc6');
      ell(c, 0, 0, rx, ry, '#4a9fd6'); ell(c, 3, 4, rx - 4, ry - 4, '#79cdf2'); ell(c, 6, 8, rx - 14, ry - 12, '#a6e2fa');
      c.save(); ellPath(c, 0, 0, rx, ry); c.clip();
      c.strokeStyle = 'rgba(20,80,140,0.35)'; c.lineWidth = 8; ellPath(c, 3, 3, rx, ry); c.stroke();
      c.restore();
      c.strokeStyle = 'rgba(255,255,255,0.7)'; c.lineWidth = 2; c.lineCap = 'round';
      for (i = 0; i < 3; i++) { c.beginPath(); c.arc(-rx * 0.3 + i * rx * 0.35, -ry * 0.1 + i * 3, 9, Math.PI * 1.15, Math.PI * 1.85); c.stroke(); }
      ell(c, rx * 0.45, -ry * 0.1, 11, 8, '#3fa65a'); ell(c, rx * 0.45 - 2, -ry * 0.1 - 2, 8, 5, '#7fd27c');
      circle(c, rx * 0.45 - 2, -ry * 0.1 - 3, 3, '#ffb3cf');
      ell(c, -rx * 0.55, ry * 0.35, 8, 6, '#3fa65a'); ell(c, -rx * 0.55 - 1, ry * 0.35 - 1, 6, 4, '#7fd27c');
    });
  }
  function drawRock(c, x, y, C) {
    var r = C * 0.1;
    ell(c, x + r * 0.5, y + r * 0.6, r * 1.3, r * 0.8, 'rgba(25,70,35,0.25)');
    ell(c, x, y, r * 1.1, r * 0.85, '#a9aeb3'); ell(c, x - r * 0.25, y - r * 0.25, r * 0.6, r * 0.4, '#d9dde0');
  }
  function drawFlower(c, x, y, col, C) {
    var i, k = C / 86;
    for (i = 0; i < 5; i++) { circle(c, x + Math.cos(i * 1.2566) * 3 * k, y + Math.sin(i * 1.2566) * 3 * k, 2.2 * k, col); }
    circle(c, x, y, 2 * k, '#ffd44a');
  }
  function drawDecorCell(c, src, L, x, y) {
    var C = L.C, r = hash(x, y, 1), near = nearTrack(src, x, y), s = C / SPRITE_Z;
    var px = L.ox + (x + 0.5 + (hash(x, y, 2) - 0.5) * 0.3) * C, py = L.oy + (y + 0.5 + (hash(x, y, 3) - 0.5) * 0.3) * C;
    var pick = Math.floor(hash(x, y, 4) * 4), size = 0.8 + hash(x, y, 5) * 0.35, v = Math.floor(hash(x, y, 6) * 3), th = near ? DECOR_TREE_NEAR : DECOR_TREE, edge = th;
    if (r < edge) { blit(c, treeSprite(pick, v), px, py, s * size); return; }
    edge += DECOR_BUSH; if (r < edge) { blit(c, bushSprite(Math.floor(hash(x, y, 7) * 4)), px, py, s * (0.8 + hash(x, y, 8) * 0.3)); return; }
    edge += DECOR_FLOWER; if (r < edge) { drawFlower(c, px, py, ['#ff8fb1', '#ffffff', '#c9a7ff'][v], C); return; }
    edge += DECOR_ROCK; if (r < edge) { drawRock(c, px, py, C); return; }
    if (near) { return; }
    edge += DECOR_HOUSE; if (r < edge) { blit(c, houseSprite(v), L.ox + (x + 0.5) * C, L.oy + (y + 0.5) * C, s); return; }
    edge += DECOR_POND; if (r < edge) { blit(c, pondSprite(), L.ox + (x + 0.5) * C, L.oy + (y + 0.5) * C, s); }
  }
  function paintDecor(c, src, L, rg) {
    var x, y;
    for (y = rg.y0; y <= rg.y1; y++) {
      for (x = rg.x0; x <= rg.x1; x++) { if (!src.at(x, y)) { drawDecorCell(c, src, L, x, y); } }
    }
  }

  /* ---------- 선로: 자갈 둑, 침목, 레일. 모두 geometry 위에 그린다 ---------- */
  function addLinks(c, src, L, items, off) {     // 모든 길을 한 경로에 모은다(획 한 번)
    var C = L.C, i, j, it, lk, g, cx, cy, dx, dy, len;
    c.beginPath();
    for (i = 0; i < items.length; i++) {
      it = items[i]; cx = L.ox + (it.x + 0.5) * C; cy = L.oy + (it.y + 0.5) * C;
      for (j = 0; j < it.links.length; j++) {
        lk = it.links[j]; g = geom(src.shape, lk[0], lk[1]);
        if (g.arc) {
          c.moveTo(cx + (g.cx + Math.cos(g.start) * (g.r + off)) * C, cy + (g.cy + Math.sin(g.start) * (g.r + off)) * C);
          c.arc(cx + g.cx * C, cy + g.cy * C, (g.r + off) * C, g.start, g.end, g.ccw);
        } else {
          dx = g.x1 - g.x0; dy = g.y1 - g.y0; len = Math.sqrt(dx * dx + dy * dy); dx /= len; dy /= len;
          c.moveTo(cx + (g.x0 - dy * off) * C, cy + (g.y0 + dx * off) * C);
          c.lineTo(cx + (g.x1 - dy * off) * C, cy + (g.y1 + dx * off) * C);
        }
      }
    }
  }
  function strokeLinks(c, src, L, items, off, width, style, dx, dy, dash) {
    c.save(); c.translate(dx, dy);
    c.lineWidth = width; c.strokeStyle = style; c.lineCap = 'butt'; c.lineJoin = 'round';
    if (dash) { c.setLineDash([dash * 0.42, dash * 0.58]); c.lineDashOffset = -dash * 0.29; }
    addLinks(c, src, L, items, off); c.stroke();
    c.restore();
  }
  function paintGravel(c, src, L, items) {       // 자갈 알갱이: 색별로 모아 그린다
    var C = L.C, pass, i, j, k, it, g, f, o, p, cx, cy, n = 10, sz = Math.max(1.2, C / 40);
    for (pass = 0; pass < 2; pass++) {
      c.fillStyle = pass ? 'rgba(110,90,60,0.35)' : 'rgba(255,248,225,0.55)';
      for (i = 0; i < items.length; i++) {
        it = items[i]; cx = L.ox + (it.x + 0.5) * C; cy = L.oy + (it.y + 0.5) * C;
        for (j = 0; j < it.links.length; j++) {
          g = geom(src.shape, it.links[j][0], it.links[j][1]);
          for (k = pass; k < n; k += 2) {
            f = hash(it.x * 4 + j, it.y, 40 + k); o = (hash(it.x * 4 + j, it.y, 70 + k) - 0.5) * 0.56;
            p = root.TrainLogic.pointAt(g, f);
            c.fillRect(cx + (p.x - Math.sin(p.angle) * o) * C, cy + (p.y + Math.cos(p.angle) * o) * C, sz, sz);
          }
        }
      }
    }
  }
  function paintTrack(c, src, L, items, detail) {
    var C = L.C, k = C / VEHICLE_UNIT, per = C * 0.125, i, o;
    if (!items.length) { return; }
    strokeLinks(c, src, L, items, 0, C * 0.66, 'rgba(30,50,20,0.30)', C * 0.06, C * 0.08);
    strokeLinks(c, src, L, items, 0, C * 0.64, '#a08c6a', 0, 0);
    strokeLinks(c, src, L, items, 0, C * 0.60, '#cdbd9a', -0.01 * C, -0.01 * C);
    strokeLinks(c, src, L, items, 0, C * 0.50, '#d8caa8', -0.015 * C, -0.015 * C);
    if (detail) { paintGravel(c, src, L, items); }
    strokeLinks(c, src, L, items, 0, C * 0.50, 'rgba(40,25,10,0.35)', 0.02 * C, 0.026 * C, per);
    strokeLinks(c, src, L, items, 0, C * 0.50, '#7a4a2a', 0, 0, per);
    strokeLinks(c, src, L, items, 0, C * 0.50, '#b4814f', -0.012 * C, -0.014 * C, per);
    for (i = 0; i < 2; i++) {
      o = i ? RAIL_OFFSET : -RAIL_OFFSET;
      strokeLinks(c, src, L, items, o, 6.4 * k, 'rgba(0,0,0,0.32)', 1.8 * k, 2.4 * k);
      strokeLinks(c, src, L, items, o, 6.0 * k, '#4f5b67', 0, 0);
      strokeLinks(c, src, L, items, o, 4.0 * k, '#bcc8d1', -0.7 * k, -0.8 * k);
      strokeLinks(c, src, L, items, o, 1.5 * k, '#f6fbff', -1.1 * k, -1.3 * k);
    }
  }

  /* ---------- 역: 승강장과 역사(4각: 가로가 기본, 세로는 x와 y를 맞바꾼 좌표로 그려 빛 방향을 지킨다) ---------- */
  function paintStationLocal(c, C) {
    var l = -C / 2, t = -C / 2, rt = t - C * 0.58, rh = C * 0.58, cx = 0, cy = rt + rh * 0.5, sx = 0.06 * C, sy = 0.07 * C, k = C / 86;
    rr(c, l + 8 * k, t + C * 0.02 + sy, C - 8 * k, C * 0.19, 4 * k); c.fillStyle = 'rgba(25,60,35,0.3)'; c.fill();
    rr(c, l + 4 * k, t + C * 0.02, C - 8 * k, C * 0.19, 4 * k); c.fillStyle = lin(c, 0, t + C * 0.02, 0, t + C * 0.21, [[0, '#f1e6cf'], [1, '#c9b894']]); c.fill();
    c.fillStyle = '#f4c542'; c.fillRect(l + 8 * k, t + C * 0.18, C - 16 * k, 2 * k);
    rr(c, l - 8 * k + sx, rt + sy, C + 16 * k, rh, 8 * k); c.fillStyle = 'rgba(25,60,35,0.3)'; c.fill();
    rr(c, l - 8 * k, rt, C + 16 * k, rh, 8 * k); c.fillStyle = '#d9d2c0'; c.fill();
    rr(c, l - 8 * k, rt, C + 16 * k, rh * 0.5, 8 * k); c.fillStyle = lin(c, 0, rt, 0, rt + rh * 0.5, [[0, '#ff7e6b'], [1, '#e5483a']]); c.fill();
    rr(c, l - 8 * k, rt + rh * 0.5, C + 16 * k, rh * 0.5, 8 * k); c.fillStyle = lin(c, 0, rt + rh * 0.5, 0, rt + rh, [[0, '#cf3a2f'], [1, '#a82a24']]); c.fill();
    c.fillStyle = 'rgba(255,255,255,0.4)'; c.fillRect(l - 3 * k, rt + 3 * k, C + 6 * k, 2 * k);
    circle(c, cx, cy, 9 * k, '#fff8e8'); circle(c, cx, cy, 6 * k, '#e9e2cf');
    c.strokeStyle = '#4a4f57'; c.lineWidth = 2 * k; c.beginPath(); c.moveTo(cx, cy); c.lineTo(cx, cy - 4 * k); c.moveTo(cx, cy); c.lineTo(cx + 3 * k, cy + 1 * k); c.stroke();
  }
  function paintStations(c, L, items) {
    var i, it, C = L.C;
    for (i = 0; i < items.length; i++) {
      it = items[i]; if (it.t !== 'station') { continue; }
      c.save(); c.translate(L.ox + (it.x + 0.5) * C, L.oy + (it.y + 0.5) * C);
      if (isVertical(it)) { c.transform(0, 1, 1, 0, 0, 0); }
      paintStationLocal(c, C); c.restore();
    }
  }

  /* ---------- 터널: 기차 위에 덮는 언덕. 양쪽 입구가 있다(스프라이트 한 장을 가로/세로로 붙인다) ---------- */
  function tunnelSprite() {
    return sprite('tunnel', 200, 200, function (c) {
      var s = SPRITE_Z / 86, i, side;
      c.scale(s, s);
      rr(c, -43 + 5, -39.5 + 7, 86, 79, 20); c.fillStyle = 'rgba(25,60,35,0.30)'; c.fill();
      rr(c, -43, -39.5, 86, 79, 20); c.fillStyle = '#6f9a5a'; c.fill();
      c.save(); rr(c, -43, -39.5, 86, 79, 20); c.clip();
      c.fillStyle = rad(c, -22, -14, 70, [[0, '#c4ec96'], [0.55, '#8fcf72'], [1, '#5ba35a']]); c.fillRect(-60, -50, 120, 100);
      c.fillStyle = 'rgba(40,90,50,0.25)'; c.fillRect(-60, 26, 120, 30);
      c.restore();
      ell(c, -8, -22, 9, 6, '#a9aeb3'); ell(c, -10, -24, 5, 3, '#d9dde0');
      ell(c, 6, 16, 8, 5, '#a9aeb3'); ell(c, 4, 14, 4, 2.5, '#d9dde0');
      for (i = 0; i < 2; i++) {                  // 양쪽 입구(석재 테두리와 어두운 구멍)
        side = i ? -1 : 1; c.save(); c.scale(side, 1);
        rr(c, 20, -28, 20, 56, 6); c.fillStyle = '#8a8574'; c.fill();
        rr(c, 19, -29, 19, 55, 6); c.fillStyle = '#d3cdb9'; c.fill();
        rr(c, 25, -21, 15, 42, 5); c.fillStyle = lin(c, 25, 0, 40, 0, [[0, '#14171c'], [1, '#3d434c']]); c.fill();
        c.fillStyle = 'rgba(255,255,255,0.55)'; c.fillRect(22, -26, 14, 2);
        c.restore();
      }
    });
  }
  function drawTunnel(c, cxPx, cyPx, C, vertical) {
    var spr = tunnelSprite(), s = C / SPRITE_Z;
    c.save(); c.translate(cxPx, cyPx);
    if (vertical) { c.transform(0, 1, 1, 0, 0, 0); }
    blit(c, spr, 0, 0, s); c.restore();
  }

  /* ---------- 기차 ---------- */
  var KIND = {
    steam: { side: '#a82820', topLight: '#ff9a86', top: '#ec4336', top2: '#cf3329' },
    diesel: { side: '#2e5d54', topLight: '#8fe0c4', top: '#3fae92', top2: '#2f8f78' },
    fast: { side: '#8a9aa8', topLight: '#ffffff', top: '#f4f8fb', top2: '#cfdbe5' },
    car1: { side: '#2a62a8', topLight: '#7cc0f8', top: '#4ea2ea', top2: '#3a86cf', roofLight: '#e4f3ff', roof: '#b5d8f5' },
    car2: { side: '#c27d14', topLight: '#ffd277', top: '#ffb938', top2: '#f09c1c', roofLight: '#fff1c8', roof: '#fbd990' }
  };
  var CAR_KINDS = ['car1', 'car2'];
  function paintSteam(c, v) {
    rr(c, -2, -13, 34, 24, 12); c.fillStyle = lin(c, 0, -13, 0, 11, [[0, v.topLight], [0.45, v.top], [1, v.top2]]); c.fill();
    c.fillStyle = 'rgba(255,255,255,0.35)'; rr(c, 4, -10, 24, 4, 2); c.fill();
    rr(c, -33, -16, 29, 29, 7); c.fillStyle = v.side; c.fill();
    rr(c, -33.5, -17, 28, 27, 7); c.fillStyle = lin(c, 0, -17, 0, 10, [[0, '#fffaf0'], [1, '#f2dcb4']]); c.fill();
    c.fillStyle = 'rgba(120,80,40,0.25)'; c.fillRect(-28, -2, 18, 2);
    c.fillStyle = 'rgba(255,255,255,0.8)'; c.fillRect(-29, -13, 18, 2);
    circle(c, 22, 1.5, 7, 'rgba(0,0,0,0.3)'); circle(c, 21, 0, 7, '#30353c'); circle(c, 20.5, -0.5, 4.5, '#5a626b'); circle(c, 19, -2, 1.6, '#c8d0d6');
    circle(c, 6, 1, 5, '#b8862c'); circle(c, 5, 0, 4.5, '#f2c14e'); circle(c, 3.8, -1.2, 1.4, '#fff3b8');
    circle(c, 33, 0, 7, 'rgba(255,230,120,0.4)'); circle(c, 32, 0, 4, '#ffd84a'); circle(c, 31, -1, 1.4, '#fffbe0');
  }
  function paintDiesel(c, v) {                    // 네모난 후드와 높은 운전실, 노란 줄무늬
    rr(c, -8, -14, 41, 27, 7); c.fillStyle = lin(c, 0, -14, 0, 13, [[0, v.topLight], [0.45, v.top], [1, v.top2]]); c.fill();
    c.fillStyle = '#f4c542'; c.fillRect(-6, 4, 37, 3);
    c.strokeStyle = 'rgba(0,0,0,0.18)'; c.lineWidth = 1.2; c.beginPath();
    c.moveTo(6, -9); c.lineTo(6, 1); c.moveTo(12, -9); c.lineTo(12, 1); c.moveTo(18, -9); c.lineTo(18, 1); c.stroke();
    c.fillStyle = 'rgba(255,255,255,0.4)'; rr(c, -2, -12, 28, 3, 1.5); c.fill();
    rr(c, -33, -16, 27, 30, 6); c.fillStyle = v.side; c.fill();
    rr(c, -33.5, -17, 26, 28, 6); c.fillStyle = lin(c, 0, -17, 0, 11, [[0, '#fff8d8'], [1, '#f1d98a']]); c.fill();
    rr(c, -29, -13, 18, 8, 3); c.fillStyle = lin(c, 0, -13, 0, -5, [[0, '#3a5266'], [1, '#1d2b38']]); c.fill();
    c.fillStyle = 'rgba(255,255,255,0.6)'; c.fillRect(-27, -12, 8, 2);
    circle(c, 20, 1, 4, 'rgba(0,0,0,0.3)'); circle(c, 19.5, 0.5, 3.4, '#4a525a'); circle(c, 19, 0, 1.6, '#12151a');
    circle(c, 33, 0, 7, 'rgba(255,240,170,0.4)'); circle(c, 32, 0, 4, '#fff3a8'); circle(c, 31, -1, 1.4, '#ffffff');
  }
  function paintFast(c, v) {                      // 앞이 뾰족한 유선형. 하늘색 줄무늬
    c.beginPath(); c.moveTo(-31, -15); c.lineTo(8, -17); c.quadraticCurveTo(30, -15, 39, 0);
    c.quadraticCurveTo(30, 15, 8, 17); c.lineTo(-31, 15); c.quadraticCurveTo(-36, 0, -31, -15); c.closePath();
    c.fillStyle = lin(c, 0, -17, 0, 15, [[0, v.topLight], [0.5, v.top], [1, v.top2]]); c.fill();
    c.fillStyle = '#35b6e8'; c.fillRect(-30, 4, 52, 4);
    c.fillStyle = 'rgba(255,255,255,0.8)'; c.fillRect(-28, -12, 40, 2);
    c.beginPath(); c.moveTo(12, -11); c.quadraticCurveTo(26, -10, 31, 0); c.quadraticCurveTo(26, 10, 12, 11); c.closePath();
    c.fillStyle = lin(c, 12, 0, 31, 0, [[0, '#1d3a52'], [1, '#4f86ad']]); c.fill();
    c.fillStyle = 'rgba(255,255,255,0.55)'; c.fillRect(14, -9, 10, 2);
    circle(c, 38, 0, 5, 'rgba(255,240,170,0.45)'); circle(c, 37, 0, 2.8, '#fff7b8');
    circle(c, -22, -6, 2.4, 'rgba(0,0,0,0.15)'); circle(c, -22.5, -6.5, 1.8, '#35b6e8');
  }
  function paintCar(c, v, hl, hw) {
    rr(c, -hl + 4, -hw + 3, hl * 2 - 8, hw * 2 - 8, 7); c.fillStyle = lin(c, 0, -hw, 0, hw, [[0, v.roofLight], [1, v.roof]]); c.fill();
    c.fillStyle = 'rgba(0,0,0,0.12)'; c.fillRect(-hl + 8, -1, hl * 2 - 16, 2);
    c.fillStyle = 'rgba(255,255,255,0.7)'; c.fillRect(-hl + 8, -3, hl * 2 - 16, 1.5);
    circle(c, -12, -8, 3, 'rgba(0,0,0,0.18)'); circle(c, 12, -8, 3, 'rgba(0,0,0,0.18)');
    circle(c, -12.5, -8.5, 2.2, '#ffffff'); circle(c, 11.5, -8.5, 2.2, '#ffffff');
    circle(c, -12, 7, 3, 'rgba(0,0,0,0.18)'); circle(c, 12, 7, 3, 'rgba(0,0,0,0.18)');
  }
  /* 차량 한 량. (x, y)는 중심 px, angle 라디안, z는 칸 크기 px. 그림자는 화면 기준 오른쪽 아래. */
  function drawVehicle(c, kind, x, y, angle, z) {
    var v = KIND[kind], isCar = kind === 'car1' || kind === 'car2', hl = isCar ? 28 : 34, hw = isCar ? 17 : 18, s = z / VEHICLE_UNIT, i;
    c.save(); c.translate(x + 0.06 * z, y + 0.07 * z); c.rotate(angle); c.scale(s, s);
    rr(c, -hl, -hw, hl * 2, hw * 2, 11); c.fillStyle = 'rgba(25,50,30,0.32)'; c.fill();
    c.restore();
    c.save(); c.translate(x, y); c.rotate(angle); c.scale(s, s);
    c.fillStyle = '#3c4148'; c.fillRect(-hl - 6, -2, 8, 4); c.fillRect(hl - 2, -2, 6, 4);
    for (i = -1; i <= 1; i += 2) {
      c.fillStyle = '#2c3036';
      rr(c, -hl + 6, i * (hw - 1) + (i > 0 ? 0 : -5), 14, 6, 2); c.fill();
      rr(c, hl - 20, i * (hw - 1) + (i > 0 ? 0 : -5), 14, 6, 2); c.fill();
    }
    if (kind === 'fast') { paintFast(c, v); }
    else {
      rr(c, -hl, -hw, hl * 2, hw * 2, 11); c.fillStyle = v.side; c.fill();
      rr(c, -hl - 1.5, -hw - 2.5, hl * 2 - 2, hw * 2 - 3, 11);
      c.fillStyle = lin(c, 0, -hw, 0, hw - 4, [[0, v.topLight], [0.5, v.top], [1, v.top2]]); c.fill();
      c.strokeStyle = 'rgba(255,255,255,0.55)'; c.lineWidth = 1.5;
      c.beginPath(); c.moveTo(-hl + 8, -hw - 1); c.lineTo(hl - 10, -hw - 1); c.stroke();
      if (kind === 'steam') { paintSteam(c, v); } else if (kind === 'diesel') { paintDiesel(c, v); } else { paintCar(c, v, hl, hw); }
    }
    c.restore();
  }

  /* 연기와 바람선: 시간만으로 위치를 정한다(기록 없음, 원 몇 개와 선 몇 개). */
  function drawExhaust(c, kind, x, y, angle, z, tMs) {
    var s = z / VEHICLE_UNIT, i, ph, n, px, py, r, a, fx = Math.cos(angle), fy = Math.sin(angle);
    if (kind === 'fast') {
      c.lineCap = 'round'; c.strokeStyle = 'rgba(150,215,255,0.7)'; c.lineWidth = Math.max(1.5, z * 0.03);
      c.beginPath();
      for (i = -1; i <= 1; i++) {
        ph = ((tMs / 260 + i * 0.37) % 1 + 1) % 1;
        px = x - fx * (38 + ph * 40) * s - fy * i * 12 * s; py = y - fy * (38 + ph * 40) * s + fx * i * 12 * s;
        c.moveTo(px, py); c.lineTo(px - fx * 20 * s, py - fy * 20 * s);
      }
      c.stroke(); return;
    }
    n = kind === 'steam' ? 4 : 2;
    px = x + fx * 21 * s; py = y + fy * 21 * s;          // 굴뚝 위치
    for (i = 0; i < n; i++) {
      ph = ((tMs / (kind === 'steam' ? 1400 : 1900) + i / n) % 1 + 1) % 1;
      r = (kind === 'steam' ? 0.05 + 0.09 * ph : 0.03 + 0.04 * ph) * z; a = (1 - ph) * (kind === 'steam' ? 0.85 : 0.5);
      c.globalAlpha = a * 0.35; circle(c, px - ph * 0.30 * z + 0.05 * z, py - ph * 0.5 * z + 0.07 * z, r, 'rgba(25,50,30,1)');
      c.globalAlpha = a; circle(c, px - ph * 0.30 * z, py - ph * 0.5 * z, r, kind === 'steam' ? '#f1f4f7' : '#aeb4ba');
    }
    c.globalAlpha = 1;
  }

  /* ---------- 정적 층 한 번 그리기 ---------- */
  function paintWorld(c, src, L, rg, opt) {
    var items = [], i, it, cells, C = L.C;
    if (opt.sky) { paintSky(c, opt.sky[0], opt.sky[1]); }
    if (rg.x1 < rg.x0 || rg.y1 < rg.y0) { return; }
    if (opt.frame) { paintFrame(c, L); }
    c.save();
    rr(c, L.ox - 2, L.oy - 2, L.cols * C + 4, L.rows * C + 4, 8); c.clip();
    if (opt.grass) { paintGrass(c, L, rg, C >= DETAIL_MIN_Z); }
    if (C >= GRID_MIN_Z) { cells = squareCells(L, rg); drawTileGrid(c, cells, Math.max(0.6, Math.min(1.4, C / 72))); }
    paintDecor(c, src, L, rg);
    for (i = 0; i < src.items.length; i++) {
      it = src.items[i];
      if (it.x >= rg.x0 - 1 && it.x <= rg.x1 + 1 && it.y >= rg.y0 - 1 && it.y <= rg.y1 + 1) { items.push(it); }
    }
    paintTrack(c, src, L, items, C >= DETAIL_MIN_Z);
    paintStations(c, L, items);
    c.restore();
  }

  /* ---------- 공개: 화면 ---------- */
  function init(cv) { canvas = cv; ctx = cv.getContext('2d'); cache = null; cacheInfo = null; }
  function resize(wPx, hPx, ratio) {
    dpr = Math.min(ratio || 1, DPR_MAX); viewW = wPx; viewH = hPx;
    canvas.width = Math.round(wPx * dpr); canvas.height = Math.round(hPx * dpr);
    canvas.style.width = wPx + 'px'; canvas.style.height = hPx + 'px';
    cache = null; cacheInfo = null;
  }
  function invalidate() { cacheInfo = null; srcCache = null; }
  function getSource(game) {
    if (!srcCache || srcCache.game !== game || srcCache.ver !== game.version) {
      srcCache = { game: game, ver: game.version, src: sourceFromGame(game) };
    }
    return srcCache.src;
  }
  function renderCache(src, ccx, ccy, z, ver) {
    var cssW = Math.round(viewW * (1 + CACHE_MARGIN * 2)), cssH = Math.round(viewH * (1 + CACHE_MARGIN * 2)), c, L, rg;
    if (!cache || cache.width !== Math.round(cssW * dpr) || cache.height !== Math.round(cssH * dpr)) {
      cache = newCanvas(Math.round(cssW * dpr), Math.round(cssH * dpr));
    }
    c = cache.getContext('2d'); c.setTransform(dpr, 0, 0, dpr, 0, 0); c.clearRect(0, 0, cssW, cssH);
    L = { C: z, ox: cssW / 2 - ccx * z, oy: cssH / 2 - ccy * z, cols: src.cols, rows: src.rows };
    rg = {
      x0: Math.max(0, Math.floor(ccx - cssW / 2 / z)), x1: Math.min(src.cols - 1, Math.ceil(ccx + cssW / 2 / z)),
      y0: Math.max(0, Math.floor(ccy - cssH / 2 / z)), y1: Math.min(src.rows - 1, Math.ceil(ccy + cssH / 2 / z))
    };
    paintWorld(c, src, L, rg, { sky: [cssW, cssH], frame: true, grass: true });
    cacheInfo = { ccx: ccx, ccy: ccy, z: z, ver: ver, cssW: cssW, cssH: cssH, at: Date.now() };
  }
  /* 정적 층이 지금 화면을 덮는지 보고, 아니면 다시 그린다. 반환: 임시(늘려 붙인) 그림을 쓰면 true */
  function ensureCache(game, view, cam) {
    var ci = cacheInfo, ratio, p, left, top, w, h, temp = false;
    if (ci && ci.ver === game.version) {
      ratio = cam[2] / ci.z;
      p = view.toScreen(ci.ccx, ci.ccy); left = p.x - ci.cssW / 2 * ratio; top = p.y - ci.cssH / 2 * ratio;
      w = ci.cssW * ratio; h = ci.cssH * ratio;
      if (left <= 0 && top <= 0 && left + w >= viewW && top + h >= viewH) {
        if (Math.abs(ratio - 1) < 1e-4) { return false; }
        if (ratio > ZOOM_REUSE_MIN && ratio < ZOOM_REUSE_MAX && Date.now() - ci.at < ZOOM_REUSE_MS) { return true; }
      }
    }
    renderCache(getSource(game), cam[0], cam[1], cam[2], game.version);
    return temp;
  }
  function posesOf(scene) {
    var p;
    if (scene.trains) { return scene.trains; }
    p = scene.game.pose ? scene.game.pose(0) : null;
    return p ? [{ kind: 'steam', cars: [{ x: p.x, y: p.y, angle: p.angle + (p.backward ? Math.PI : 0) }] }] : [];
  }
  function drawTrains(c, scene, view, z, tMs) {
    var trains = posesOf(scene), t, i, car, s;
    for (t = 0; t < trains.length; t++) {
      for (i = trains[t].cars.length - 1; i >= 0; i--) {     // 뒤 객차부터 그려 기관차가 위에 온다
        car = trains[t].cars[i]; s = view.toScreen(car.x, car.y);
        drawVehicle(c, i === 0 ? trains[t].kind : CAR_KINDS[i - 1] || 'car1', s.x, s.y, car.angle, z);
      }
      car = trains[t].cars[0];
      if (car) { s = view.toScreen(car.x, car.y); drawExhaust(c, trains[t].kind, s.x, s.y, car.angle, z, tMs); }
    }
  }
  function drawTunnels(c, src, view, z) {
    var i, it, s;
    for (i = 0; i < src.items.length; i++) {
      it = src.items[i]; if (it.t !== 'tunnel') { continue; }
      s = view.toScreen(it.x + 0.5, it.y + 0.5);
      if (s.x < -z || s.y < -z || s.x > viewW + z || s.y > viewH + z) { continue; }
      drawTunnel(c, s.x, s.y, z, isVertical(it));
    }
  }
  function frame(scene, view, tMs) {
    var cam = view.camera(), temp, ci, ratio, p, src;
    if (!ctx) { return false; }
    temp = ensureCache(scene.game, view, cam); ci = cacheInfo; ratio = cam[2] / ci.z;
    p = view.toScreen(ci.ccx, ci.ccy); src = getSource(scene.game);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.drawImage(cache, p.x - ci.cssW / 2 * ratio, p.y - ci.cssH / 2 * ratio, ci.cssW * ratio, ci.cssH * ratio);
    drawTrains(ctx, scene, view, cam[2], tMs);
    drawTunnels(ctx, src, view, cam[2]);
    return temp;
  }

  /* ---------- 공개: 미리보기 ---------- */
  function thumb(work, c, wPx, hPx) {
    var src = sourceFromWork(work || {}), z = Math.min(wPx / src.cols, hPx / src.rows), L, rg, i, it, items;
    L = { C: z, ox: (wPx - src.cols * z) / 2, oy: (hPx - src.rows * z) / 2, cols: src.cols, rows: src.rows };
    rg = { x0: 0, x1: src.cols - 1, y0: 0, y1: src.rows - 1 };
    c.save();
    rr(c, 0, 0, wPx, hPx, Math.min(wPx, hPx) * 0.08); c.clip();
    c.fillStyle = lin(c, 0, 0, wPx * 0.3, hPx, [[0, '#9bd985'], [1, '#86cb73']]); c.fillRect(0, 0, wPx, hPx);
    c.save(); c.translate(L.ox, L.oy);
    L.ox = 0; L.oy = 0;
    paintWorld(c, src, L, rg, { grass: true });
    items = src.items;
    for (i = 0; i < items.length; i++) {
      it = items[i];
      if (it.t === 'tunnel') { drawTunnel(c, (it.x + 0.5) * z, (it.y + 0.5) * z, z, isVertical(it)); }
    }
    c.restore(); c.restore();
  }

  root.TrainDraw = {
    init: init, resize: resize, frame: frame, invalidate: invalidate, thumb: thumb,
    drawVehicle: drawVehicle, drawTileGrid: drawTileGrid
  };
})(typeof self !== 'undefined' ? self : this);
