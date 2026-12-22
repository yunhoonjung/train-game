/* 캔버스 그리기(묶음 B). 규칙, 입력, 저장을 모른다. 그림 기준은 docs/HMI_REDESIGN.md M3 (빛은 왼쪽 위, 그림자는 오른쪽 아래).

층 (M3 4레이어)
  L0 정적 층(오프스크린): 하늘, 판 테두리, 잔디 타일 패턴 + 은은한 격자점, 일반 정적 선로(tunnelBase 포함).
    오브젝트 터치 반응(xforms)이나 음표 점프(pulse)가 일어나도 정적 캐시를 다시 그리지 않는다.
  L1 동적 오브젝트: 역(station), 장식(house/tree/pond/덤불/꽃/바위 — xforms·바람 흔들림), 활성 mu 건반 점프(pulse), 분기(+ 화살표/손잡이).
  L2 주행·손님: 기차(TrainSprites.drawTrainCar + 스프링 바운스 + 24개 증기 연기 풀), 손님/짐(riders).
  L3 터널 상단: tunnelTop(기차 위를 덮는 터널 지붕).
  L4 오버레이: 자석 고리, 끝점 끌어잇기 프리뷰, 설치 탄성 팝/황금 스파크, 무지개 음표 파티클, 말풍선, 기차 막힘/대기 표정(drawThought).
  shadowBlur, filter는 쓰지 않는다. dpr 상한 1.5.

공개 함수 (전역 TrainDraw)
  init(canvas), resize(wPx, hPx, dpr), frame(scene, view, tMs), invalidate(), thumb(work, ctx, wPx, hPx), drawVehicle(ctx, kind, x, y, angle, z), drawTileGrid(ctx, cells, scale)
의존: TrainLogic(linkGeometry, pointAt, SHAPES), TrainSprites(선택적, 없으면 내장 도형 폴백). */
(function (root) {
  'use strict';

  // ---- 기준값 ----
  var DPR_MAX = 1.5;            // 화면 배율 상한
  var CACHE_MARGIN = 0.25;      // 정적 층이 화면보다 사방으로 더 넓은 비율
  var ZOOM_REUSE_MS = 120;      // 확대 중 이 시간 안에는 임시로 늘려 붙인 그림을 쓴다
  var ZOOM_REUSE_MIN = 0.6;     // 임시 그림을 써도 되는 확대 비율 범위
  var ZOOM_REUSE_MAX = 1.7;
  var GRID_MIN_Z = 20;          // 이보다 작게 보이면 칸 외곽선/격자점을 그리지 않는다(px/칸)
  var DETAIL_MIN_Z = 28;        // 이보다 작게 보이면 풀잎/자갈/작은 꽃·바위를 생략한다
  var SPRITE_Z = 160;           // 스프라이트를 그려 둘 때의 칸 크기(px)
  var VEHICLE_UNIT = 86;        // 차량 그림 좌표의 칸 크기(샘플과 같음)
  var CAR_LEN_LOCO = 68 / 86;   // 기관차 길이(칸 단위)
  var CAR_WID_LOCO = 36 / 86;   // 기관차 폭(칸 단위)
  var CAR_LEN_WAGON = 56 / 86;  // 객차 길이(칸 단위)
  var CAR_WID_WAGON = 34 / 86;  // 객차 폭(칸 단위)
  var SMOKE_CAP = 24;           // 증기 연기 파티클 풀 크기(고정 재사용)
  var SMOKE_MS = 900;           // 증기 연기 수명(ms)
  var SMOKE_STEAM_MS = 140;     // 증기기관차 연기 방출 간격(ms)
  var SMOKE_DIESEL_MS = 260;    // 디젤기관차 연기 방출 간격(ms)
  var NEAR_TRACK = 1;           // 이 칸 안에 선로가 있으면 나무가 줄어든다
  var DECOR_TREE = 0.14, DECOR_TREE_NEAR = 0.07, DECOR_BUSH = 0.06, DECOR_FLOWER = 0.05, DECOR_ROCK = 0.02;
  var DECOR_HOUSE = 0.015, DECOR_POND = 0.01;
  var SW_ANIM_MS = 180;         // 분기 전환 애니메이션
  var SW_CLOSED_ALPHA = 0.3;    // 닫힌 길 레일 투명도
  var SW_ARROW_LEN = 0.42, SW_ARROW_MIN = 24, SW_ARROW_POP = 0.2;   // 화살표 길이(칸), 최소 px, 튀는 크기
  var SW_KNOB_R = 0.14, SW_KNOB_MIN = 10;     // 손잡이 반지름(칸), 최소 px
  var SW_BLINK_MS = 400;        // 예약 대기 중 화살표 깜빡임
  var SW_POLY_N = 12;           // 분기 레일 한 길을 나누는 구간 수
  var RAIL_OFFSET = 0.16;       // 레일 중심선에서 옆으로(칸)
  var TAU = Math.PI * 2;
  var TYPE_NAMES = ['straight', 'curve', 'station', 'tunnel', 'cross', null, null, null, 'mu', 'grandStation'];   // 저장 번호 순서(logic.js PIECES와 같다). 5~7은 옛 Y분기라 그리지 않는다
  var TYPE_LINKS = { straight: [[1, 3]], curve: [[0, 1]], station: [[1, 3]], tunnel: [[1, 3]], cross: [[1, 3], [0, 2]], mu: [[1, 3]], grandStation: [[1, 3]] };

  // ---- 상태(캐시) ----
  var canvas = null, ctx = null, viewW = 0, viewH = 0, dpr = 1;
  var cache = null, cacheInfo = null;      // cacheInfo: {ccx, ccy, z, ver, cssW, cssH, at}
  var srcCache = null;                     // {ver, game, src}
  var sprites = {};
  var readyHooked = false, onReadyCb = null, lastScene = null, lastView = null;
  var smokePool = [], smokeIdx = 0, smokeLastEmit = [], smokeGame = null;
  var tunnelState = [], tunnelBeams = [], tunnelBeamCount = 0;
  var iPool;
  for (iPool = 0; iPool < SMOKE_CAP; iPool++) {
    smokePool.push({ active: false, x: 0, y: 0, vx: 0, vy: 0, t0: 0, ms: SMOKE_MS, r0: 0.06, kind: 'steam' });
  }
  for (iPool = 0; iPool < 4; iPool++) {
    tunnelState.push({ active: false, tx: 0, ty: 0, bx: 1, by: 0 });
    tunnelBeams.push({ x: 0, y: 0, bx: 1, by: 0, intensity: 0 });
  }
  function TS() { return root.TrainSprites || null; }
  function hookSprites() {
    var ts = TS();
    if (readyHooked || !ts || typeof ts.onReady !== 'function') { return; }
    readyHooked = true;
    ts.onReady(function () {
      invalidate();
      if (typeof onReadyCb === 'function') { onReadyCb(); }
      else if (lastScene && lastView && ctx) { frame(lastScene, lastView, Date.now()); }
    });
  }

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
    var pieces = root.TrainLogic.SHAPES.square.pieces, sws = [], src;
    game.eachPiece(function (x, y, piece, links) {
      var def = pieces[piece.t];
      var it = { x: x, y: y, t: piece.t, r: piece.r, i: piece.i || 0, links: links, sw: !!(def && def.sw) };
      items.push(it); if (it.sw) { sws.push(it); }
    });
    src = makeSource(game.w, game.h, 'square', items); src.sws = sws; src.game = game;
    return src;
  }
  function sourceFromWork(work) {          // 미리보기: 쓰는 칸만 잘라 왼쪽 위로 옮긴다
    var raw = [], i, p, t, minX = 1e9, minY = 1e9, maxX = -1, maxY = -1, items = [];
    if (work.pieces) { raw = work.pieces; }
    else if (work.p) { for (i = 0; i + 3 < work.p.length; i += 4) { raw.push({ x: work.p[i], y: work.p[i + 1], t: work.p[i + 2], r: work.p[i + 3] }); } }
    for (i = 0; i < raw.length; i++) {
      p = raw[i]; t = typeof p.t === 'number' ? TYPE_NAMES[p.t] : p.t;
      if (!t || !TYPE_LINKS[t]) { continue; }
      items.push({ x: p.x, y: p.y, t: t, r: p.r || 0, i: p.i || 0, links: rotLinks(TYPE_LINKS[t], p.r || 0) });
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
    c.fillStyle = lin(c, 0, 0, 0, H, [[0, '#dff0fa'], [1, '#c5e4d2']]);
    c.fillRect(0, 0, W, H);
  }
  function paintFrame(c, L) {
    var bw = L.cols * L.C, bh = L.rows * L.C;
    rr(c, L.ox - 12 + 4, L.oy - 12 + 7, bw + 24, bh + 24, 20); c.fillStyle = 'rgba(44,68,48,0.18)'; c.fill();
    rr(c, L.ox - 12, L.oy - 12, bw + 24, bh + 24, 20);
    c.fillStyle = lin(c, 0, L.oy - 12, 0, L.oy + bh + 12, [[0, '#fffcf5'], [1, '#efe6d4']]); c.fill();
  }
  function paintGrass(c, L, rg, detail, usePattern) {
    var C = L.C, bw = L.cols * C, bh = L.rows * C, x, y, px, py, r, sp0, sp1, ts = TS(), tile, pat;
    if (usePattern && ts && ts.getGrassTile) {
      tile = ts.getGrassTile(C);
      if (tile) {
        pat = c.createPattern(tile, 'repeat');
        if (pat) {
          c.save(); c.translate(L.ox, L.oy); c.fillStyle = pat; c.fillRect(-2, -2, bw + 4, bh + 4); c.restore();
          paintEdgeShadows(c, L, bw, bh);
          return true;
        }
      }
    }
    sp0 = splotchSprite(0); sp1 = splotchSprite(1);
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
    paintEdgeShadows(c, L, bw, bh);
    return false;
  }
  function paintEdgeShadows(c, L, bw, bh) {
    c.fillStyle = lin(c, 0, L.oy, 0, L.oy + 16, [[0, 'rgba(30,90,50,0.30)'], [1, 'rgba(30,90,50,0)']]);   // 테두리가 빛을 가림
    c.fillRect(L.ox, L.oy, bw, 16);
    c.fillStyle = lin(c, L.ox, 0, L.ox + 16, 0, [[0, 'rgba(30,90,50,0.26)'], [1, 'rgba(30,90,50,0)']]);
    c.fillRect(L.ox, L.oy, 16, bh);
    c.fillStyle = lin(c, 0, L.oy + bh, 0, L.oy + bh - 8, [[0, 'rgba(30,90,50,0.12)'], [1, 'rgba(30,90,50,0)']]);
    c.fillRect(L.ox, L.oy + bh - 8, bw, 8);
  }
  function paintGridDots(c, L, rg) {
    var C = L.C, x, y, px, py, r = Math.max(1.2, Math.min(2.2, C * 0.025));
    if (C >= 36) {
      c.strokeStyle = 'rgba(255, 252, 242, 0.14)';
      c.lineWidth = 1;
      c.beginPath();
      for (y = rg.y0; y <= rg.y1 + 1; y++) {
        py = L.oy + y * C;
        c.moveTo(L.ox + rg.x0 * C, py); c.lineTo(L.ox + (rg.x1 + 1) * C, py);
      }
      for (x = rg.x0; x <= rg.x1 + 1; x++) {
        px = L.ox + x * C;
        c.moveTo(px, L.oy + rg.y0 * C); c.lineTo(px, L.oy + (rg.y1 + 1) * C);
      }
      c.stroke();
    }
    c.fillStyle = 'rgba(255, 252, 242, 0.42)';
    for (y = rg.y0; y <= rg.y1 + 1; y++) {
      py = L.oy + y * C;
      for (x = rg.x0; x <= rg.x1 + 1; x++) {
        px = L.ox + x * C;
        c.beginPath(); c.arc(px, py, r, 0, TAU); c.fill();
      }
    }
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
    polyBatch(c, cells, 0.8 * k, 0.8 * k); c.strokeStyle = 'rgba(60,110,55,0.10)'; c.lineWidth = 1.4 * k; c.stroke();
    polyBatch(c, cells, -0.5 * k, -0.5 * k); c.strokeStyle = 'rgba(255,252,242,0.28)'; c.lineWidth = 1.1 * k; c.stroke();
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
  function paintTrack(c, src, L, items, detail, railItems) {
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
    items = railItems || items;      // 분기 칸의 레일은 매 프레임 따로 그린다
    if (!items.length) { return; }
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
  var fpBoxOut = { minX: 0, minY: 0, maxX: 0, maxY: 0, cx: 0, cy: 0, cols: 1, rows: 1 };
  function calcFootprintBox(game, x, y, t, r) {
    var fp = (game && game.footprint) ? game.footprint(x, y, t, r) : null;
    var minX = x, maxX = x, minY = y, maxY = y, k, vert;
    if (fp && fp.length) {
      minX = maxX = fp[0].x; minY = maxY = fp[0].y;
      for (k = 1; k < fp.length; k++) {
        if (fp[k].x < minX) { minX = fp[k].x; }
        if (fp[k].x > maxX) { maxX = fp[k].x; }
        if (fp[k].y < minY) { minY = fp[k].y; }
        if (fp[k].y > maxY) { maxY = fp[k].y; }
      }
    } else {
      vert = (Math.round(r || 0) % 2 + 2) % 2 === 1;
      if (t === 'station' || t === 'tunnel') {
        if (vert) { maxY = y + 1; } else { maxX = x + 1; }
      } else if (t === 'grandStation') {
        if (vert) { maxX = x + 1; maxY = y + 2; } else { maxX = x + 2; maxY = y + 1; }
      }
    }
    fpBoxOut.minX = minX; fpBoxOut.minY = minY;
    fpBoxOut.maxX = maxX; fpBoxOut.maxY = maxY;
    fpBoxOut.cols = maxX - minX + 1;
    fpBoxOut.rows = maxY - minY + 1;
    fpBoxOut.cx = (minX + maxX + 1) * 0.5;
    fpBoxOut.cy = (minY + maxY + 1) * 0.5;
    return fpBoxOut;
  }

  function paintStations(c, L, items) {
    var i, it, C = L.C, ts = TS(), box, cx, cy;
    for (i = 0; i < items.length; i++) {
      it = items[i]; if (it.t !== 'station' && it.t !== 'grandStation') { continue; }
      if (it.sub || it.aux || it.primary === false || it.occupiedBy) { continue; }
      box = calcFootprintBox(null, it.x, it.y, it.t, it.r);
      cx = L.ox + box.cx * C; cy = L.oy + box.cy * C;
      if (ts && ts.drawObject) {
        objOpt.colorIndex = it.i || 0; objOpt.sway = 0; objOpt.phase = 0; objOpt.rot = it.r || 0;
        objOpt.themeIdx = it.i != null ? (it.i % 4) : null;
        ts.drawObject(c, it.t, cx - C * 0.5, cy - C * 0.5, C, objOpt);
        continue;
      }
      c.save(); c.translate(cx, cy);
      if (isVertical(it)) { c.transform(0, 1, 1, 0, 0, 0); }
      paintStationLocal(c, C); c.restore();
    }
  }

  /* ---------- 터널: 기차 위에 덮는 2칸 언덕. 양쪽 돌 아치 입구가 있다 ---------- */
  function tunnelSprite() {
    return sprite('tunnel2', 360, 200, function (c) {
      var s = SPRITE_Z / 86, i, side;
      c.scale(s, s);
      rr(c, -85 + 5, -40 + 7, 170, 80, 22); c.fillStyle = 'rgba(25,60,35,0.30)'; c.fill();
      for (i = 0; i < 2; i++) {
        side = i ? -1 : 1; c.save(); c.scale(side, 1);
        rr(c, 58, -32, 26, 64, 7); c.fillStyle = '#8a8574'; c.fill();
        rr(c, 56, -33, 25, 63, 7); c.fillStyle = '#d3cdb9'; c.fill();
        rr(c, 66, -21, 16, 42, 6); c.fillStyle = lin(c, 66, 0, 82, 0, [[0, '#14171c'], [1, '#3d434c']]); c.fill();
        c.fillStyle = 'rgba(255,255,255,0.55)'; c.fillRect(60, -30, 18, 2);
        c.restore();
      }
      rr(c, -66, -40, 132, 80, 22); c.fillStyle = '#6f9a5a'; c.fill();
      c.save(); rr(c, -66, -40, 132, 80, 22); c.clip();
      c.fillStyle = rad(c, -24, -14, 92, [[0, '#c4ec96'], [0.55, '#8fcf72'], [1, '#5ba35a']]); c.fillRect(-75, -50, 150, 100);
      c.fillStyle = 'rgba(40,90,50,0.25)'; c.fillRect(-75, 26, 150, 30);
      c.restore();
      ell(c, -22, -20, 8, 5, '#a9aeb3'); ell(c, -24, -22, 4.5, 2.8, '#d9dde0');
      ell(c, 22, 16, 7, 4.5, '#a9aeb3'); ell(c, 20, 14, 3.8, 2.4, '#d9dde0');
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
  var carOpt = { colorIndex: undefined, style: 'steam', bounce: 0, wheelPhase: 0 };
  var defaultCarOpt = { colorIndex: undefined, style: 'steam', bounce: 0, wheelPhase: 0 };
  var objOpt = { colorIndex: 0, sway: 0, phase: 0, rot: 0, themeIdx: null };
  var trackOpt = { noteIndex: 0, pulse: 0, switchState: 0, alpha: 1 };
  var riderOpt = { destThemeIdx: null, phase: 0, lift: 0, scale: 1, bubbleSide: null };

  /* 차량 한 량. (x, y)는 중심 px, angle 라디안, z는 칸 크기 px. 그림자는 화면 기준 오른쪽 아래. */
  function drawVehicle(c, kind, x, y, angle, z, opt) {
    var ts = TS(), isCar = kind === 'car1' || kind === 'car2', v, hl, hw, s, i;
    if (ts && ts.drawTrainCar) {
      c.save(); c.translate(x, y); c.rotate(angle);
      ts.drawTrainCar(c, kind, (isCar ? CAR_LEN_WAGON : CAR_LEN_LOCO) * z, (isCar ? CAR_WID_WAGON : CAR_WID_LOCO) * z, opt || defaultCarOpt);
      c.restore();
      return;
    }
    v = KIND[kind]; hl = isCar ? 28 : 34; hw = isCar ? 17 : 18; s = z / VEHICLE_UNIT;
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

  /* 뭉게구름 증기 연기 풀(24개 고정 재사용) 및 고속 바람선 */
  function resetSmoke() {
    var i;
    for (i = 0; i < SMOKE_CAP; i++) { smokePool[i].active = false; }
    for (i = 0; i < tunnelState.length; i++) { tunnelState[i].active = false; }
    tunnelBeamCount = 0;
    smokeLastEmit.length = 0;
  }
  function emitTunnelBurst(wx, wy, bx, by, tMs) {
    var k, pf, spread;
    for (k = 0; k < 4; k++) {
      pf = smokePool[smokeIdx]; smokeIdx = (smokeIdx + 1) % SMOKE_CAP;
      spread = (k - 1.5) * 0.22;
      pf.active = true;
      pf.x = wx + bx * 0.04; pf.y = wy + by * 0.04;
      pf.vx = bx * (0.38 + k * 0.08) - by * spread;
      pf.vy = by * (0.38 + k * 0.08) + bx * spread - 0.30;
      pf.t0 = tMs; pf.ms = SMOKE_MS * 0.9;
      pf.r0 = 0.075 + (k % 2) * 0.025;
      pf.kind = 'steam';
    }
  }
  function emitSmoke(t, kind, car, tMs) {
    var gap = kind === 'steam' ? SMOKE_STEAM_MS : SMOKE_DIESEL_MS, last = smokeLastEmit[t] || -1e9, pf, fx, fy;
    if (tMs - last < gap) { return; }
    smokeLastEmit[t] = tMs;
    fx = Math.cos(car.angle); fy = Math.sin(car.angle);
    pf = smokePool[smokeIdx]; smokeIdx = (smokeIdx + 1) % SMOKE_CAP;
    pf.active = true;
    pf.x = car.x + fx * 0.24; pf.y = car.y + fy * 0.24;
    pf.vx = -fx * 0.28 + (Math.sin(tMs * 0.03 + t) * 0.08);
    pf.vy = -fy * 0.22 - 0.36;
    pf.t0 = tMs; pf.ms = SMOKE_MS;
    pf.r0 = kind === 'steam' ? 0.055 : 0.038;
    pf.kind = kind;
  }
  function drawFastWind(c, x, y, angle, z, tMs) {
    var s = z / VEHICLE_UNIT, i, ph, px, py, fx = Math.cos(angle), fy = Math.sin(angle);
    c.lineCap = 'round'; c.strokeStyle = 'rgba(150,215,255,0.7)'; c.lineWidth = Math.max(1.5, z * 0.03);
    c.beginPath();
    for (i = -1; i <= 1; i++) {
      ph = ((tMs / 260 + i * 0.37) % 1 + 1) % 1;
      px = x - fx * (38 + ph * 40) * s - fy * i * 12 * s; py = y - fy * (38 + ph * 40) * s + fx * i * 12 * s;
      c.moveTo(px, py); c.lineTo(px - fx * 20 * s, py - fy * 20 * s);
    }
    c.stroke();
  }
  function drawSmokePool(c, view, z, tMs) {
    var i, pf, age, p, r, a, s, px, py, any = false, col;
    for (i = 0; i < SMOKE_CAP; i++) {
      pf = smokePool[i];
      if (!pf.active) { continue; }
      age = tMs - pf.t0;
      if (age < 0 || age >= pf.ms) { pf.active = false; continue; }
      any = true;
      p = age / pf.ms;
      s = view.toScreen(pf.x + pf.vx * (age / 1000), pf.y + pf.vy * (age / 1000));
      px = s.x; py = s.y;
      if (px < -z || py < -z || px > viewW + z || py > viewH + z) { continue; }
      r = (pf.r0 + p * (pf.kind === 'steam' ? 0.11 : 0.06)) * z;
      a = (1 - p) * (pf.kind === 'steam' ? 0.85 : 0.55);
      col = pf.kind === 'steam' ? '#f7f9fc' : '#b8c0c8';
      c.globalAlpha = a * 0.28;
      circle(c, px + 0.03 * z, py + 0.04 * z, r * 0.95, 'rgba(35,55,40,1)');
      c.globalAlpha = a;
      circle(c, px - r * 0.35, py + r * 0.15, r * 0.72, col);
      circle(c, px + r * 0.35, py + r * 0.12, r * 0.68, col);
      circle(c, px, py, r, pf.kind === 'steam' ? '#ffffff' : '#cfd6dc');
    }
    c.globalAlpha = 1;
    return any;
  }

  /* ---------- 정적 층 한 번 그리기 ---------- */
  function isDecorPieceType(t) { return t === 'house' || t === 'tree' || t === 'pond'; }

  function drawFootprintStraightRails(c, src, L, ts, it, box) {
    var C = L.C, fx, fy, other;
    trackOpt.noteIndex = 0; trackOpt.pulse = 0; trackOpt.switchState = 0; trackOpt.alpha = 1;
    for (fy = box.minY; fy <= box.maxY; fy++) {
      for (fx = box.minX; fx <= box.maxX; fx++) {
        other = src ? src.at(fx, fy) : null;
        if (other && !(fx === it.x && fy === it.y) && other.t !== 'station' && other.t !== 'grandStation') { continue; }
        ts.drawTrack(c, 'straight', it.r || 0, L.ox + fx * C, L.oy + fy * C, C, trackOpt);
      }
    }
  }

  function drawStaticTrackCell(c, it, L, ts, src) {
    var C = L.C, px = L.ox + it.x * C, py = L.oy + it.y * C, box;
    if (isDecorPieceType(it.t)) { return; }
    if (it.t === 'station' || it.t === 'grandStation') {
      if (it.sub || it.aux || it.primary === false || it.occupiedBy) { return; }
      box = calcFootprintBox(src ? src.game : null, it.x, it.y, it.t, it.r);
      drawFootprintStraightRails(c, src, L, ts, it, box);
      return;
    }
    var trType = it.t === 'mu' ? 'straight' : it.t;
    trackOpt.noteIndex = 0; trackOpt.pulse = 0; trackOpt.switchState = 0; trackOpt.alpha = 1;
    ts.drawTrack(c, trType, it.r || 0, px, py, C, trackOpt);
    if (it.t === 'tunnel' && ts.drawObject) {
      objOpt.colorIndex = 0; objOpt.sway = 0; objOpt.phase = 0; objOpt.rot = it.r || 0; objOpt.themeIdx = null;
      ts.drawObject(c, 'tunnelBase', px, py, C, objOpt);
    }
  }
  function paintWorld(c, src, L, rg, opt) {
    var items = [], rails = [], i, it, cells, C = L.C, ts = TS(), usedPattern = false, useSpriteTracks;
    if (opt.sky) { paintSky(c, opt.sky[0], opt.sky[1]); }
    if (rg.x1 < rg.x0 || rg.y1 < rg.y0) { return; }
    if (opt.frame) { paintFrame(c, L); }
    c.save();
    rr(c, L.ox - 2, L.oy - 2, L.cols * C + 4, L.rows * C + 4, 8); c.clip();
    if (opt.grass) { usedPattern = paintGrass(c, L, rg, C >= DETAIL_MIN_Z, !!opt.staticOnly); }
    if (C >= GRID_MIN_Z) {
      if (opt.staticOnly && usedPattern) { paintGridDots(c, L, rg); }
      else { cells = squareCells(L, rg); drawTileGrid(c, cells, Math.max(0.6, Math.min(1.4, C / 72))); }
    }
    if (!opt.staticOnly) { paintDecor(c, src, L, rg); }
    useSpriteTracks = !!(opt.staticOnly && ts && ts.drawTrack);
    for (i = 0; i < src.items.length; i++) {
      it = src.items[i];
      if (it.x >= rg.x0 - 2 && it.x <= rg.x1 + 2 && it.y >= rg.y0 - 2 && it.y <= rg.y1 + 2) {
        if (useSpriteTracks) {
          if (!it.sw) { drawStaticTrackCell(c, it, L, ts, src); }
        } else {
          if (!isDecorPieceType(it.t)) { items.push(it); if (!it.sw) { rails.push(it); } }
        }
      }
    }
    if (!useSpriteTracks) {
      paintTrack(c, src, L, items, C >= DETAIL_MIN_Z, rails);
    }
    if (!opt.staticOnly) { paintStations(c, L, items); }
    c.restore();
  }

  /* ---------- 공개: 화면 ---------- */
  function init(cv) { canvas = cv; ctx = cv.getContext('2d'); cache = null; cacheInfo = null; resetSmoke(); hookSprites(); }
  function resize(wPx, hPx, ratio) {
    dpr = Math.min(ratio || 1, DPR_MAX); viewW = wPx; viewH = hPx;
    canvas.width = Math.round(wPx * dpr); canvas.height = Math.round(hPx * dpr);
    canvas.style.width = wPx + 'px'; canvas.style.height = hPx + 'px';
    cache = null; cacheInfo = null;
  }
  function invalidate() { cacheInfo = null; srcCache = null; endsCache = null; resetSmoke(); }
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
    paintWorld(c, src, L, rg, { sky: [cssW, cssH], frame: true, grass: true, staticOnly: true });
    cacheInfo = { ccx: ccx, ccy: ccy, z: z, ver: ver, cssW: cssW, cssH: cssH, at: Date.now() };
  }
  /* 정적 층이 지금 화면을 덮는지 보고, 아니면 다시 그린다. 반환: 임시(늘려 붙인) 그림을 쓰면 true. xforms/pulse로는 절대 재렌더링하지 않는다. */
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
    return p ? [{ kind: 'steam', state: p.state || 'idle', cars: [{ x: p.x, y: p.y, angle: p.angle + (p.backward ? Math.PI : 0) }] }] : [];
  }
  /* ---------- 반응: 동적 오브젝트, 효과(fx), 말풍선(bubbles). 정적 캐시는 건드리지 않는다 ---------- */
  var FX_DROP_CELLS = 0.7, FX_FLY_CELLS = 1.2, FX_BUBBLE_UP = 1.0;   // 떨어지는 높이, 나는 거리, 말풍선 높이(칸)
  var PASTEL_SPARKS = ['#FFB3C6', '#FFE066', '#8CE6B8', '#8AD8FF', '#D4B3FF', '#FFC285'];
  var ASSET_ICONS = { rabbit: 'rabbit', bear: 'bear', luggage: 'luggage', turtle: 'turtle', star: 'star', note: 'music', crate: 'crate' };
  var RIPPLE_COLOR = 'rgba(255,255,255,0.85)';
  var xfRef = null;        // 이번 프레임의 xforms 배열(찾기용)

  function frac(v) { return v - Math.floor(v); }
  function findXform(id) {
    var i, a = xfRef;
    if (!a) { return null; }
    for (i = 0; i < a.length; i++) { if (a[i].id === id) { return a[i]; } }
    return null;
  }
  /* 피벗(px)에서 xf 변형을 건다. 기준점은 바닥 가운데. 호출하는 쪽이 save/restore. */
  function applyXform(c, xf, px, py, z) {
    c.translate(px + (xf.dx || 0) * z, py + (xf.dy || 0) * z);
    if (xf.rot) { c.rotate(xf.rot * Math.PI / 180); }
    c.scale(xf.sx || 1, xf.sy || 1);
    c.translate(-px, -py);
  }
  function drawDynamicDecorCell(c, src, x, y, pxCenter, pyCenter, z, tMs, ts, xf) {
    var r = hash(x, y, 1), near = nearTrack(src, x, y), s = z / SPRITE_Z;
    var px = pxCenter + (hash(x, y, 2) - 0.5) * 0.3 * z, py = pyCenter + (hash(x, y, 3) - 0.5) * 0.3 * z;
    var pick = Math.floor(hash(x, y, 4) * 4), size = 0.8 + hash(x, y, 5) * 0.35, v = Math.floor(hash(x, y, 6) * 3), th = near ? DECOR_TREE_NEAR : DECOR_TREE, edge = th;
    var sway, sz;
    if (r < edge) {
      if (xf) { c.save(); applyXform(c, xf, pxCenter, pyCenter, z); }
      if (ts && ts.drawObject) {
        sz = z * size;
        sway = (tMs ? Math.sin(tMs * 0.0018 + x * 1.3 + y * 0.7) * 0.45 : 0) + (xf && xf.rot ? xf.rot * Math.PI / 180 * 4 : 0);
        objOpt.colorIndex = v; objOpt.sway = sway; objOpt.phase = hash(x, y, 4); objOpt.rot = 0;
        ts.drawObject(c, 'tree', px - sz * 0.5, py - sz * 0.5, sz, objOpt);
      } else { blit(c, treeSprite(pick, v), px, py, s * size); }
      if (xf) { c.restore(); }
      return;
    }
    edge += DECOR_BUSH;
    if (r < edge) {
      if (xf) { c.save(); applyXform(c, xf, pxCenter, pyCenter, z); }
      blit(c, bushSprite(Math.floor(hash(x, y, 7) * 4)), px, py, s * (0.8 + hash(x, y, 8) * 0.3));
      if (xf) { c.restore(); }
      return;
    }
    edge += DECOR_FLOWER;
    if (r < edge) { if (z >= DETAIL_MIN_Z) { drawFlower(c, px, py, ['#ff8fb1', '#ffffff', '#c9a7ff'][v], z); } return; }
    edge += DECOR_ROCK;
    if (r < edge) { if (z >= DETAIL_MIN_Z) { drawRock(c, px, py, z); } return; }
    if (near) { return; }
    edge += DECOR_HOUSE;
    if (r < edge) {
      if (xf) { c.save(); applyXform(c, xf, pxCenter, pyCenter, z); }
      if (ts && ts.drawObject) {
        objOpt.colorIndex = v; objOpt.sway = 0; objOpt.phase = hash(x, y, 4); objOpt.rot = 0;
        ts.drawObject(c, 'house', pxCenter - z * 0.5, pyCenter - z * 0.5, z, objOpt);
      } else { blit(c, houseSprite(v), pxCenter, pyCenter, s); }
      if (xf) { c.restore(); }
      return;
    }
    edge += DECOR_POND;
    if (r < edge) {
      if (xf) { c.save(); applyXform(c, xf, pxCenter, pyCenter, z); }
      if (ts && ts.drawObject) {
        objOpt.colorIndex = 0; objOpt.sway = 0; objOpt.phase = tMs ? (tMs * 0.002 + hash(x, y, 4) * TAU) : 0; objOpt.rot = 0;
        ts.drawObject(c, 'pond', pxCenter - z * 0.5, pyCenter - z * 0.5, z, objOpt);
      } else { blit(c, pondSprite(), pxCenter, pyCenter, s); }
      if (xf) { c.restore(); }
    }
  }
  var grandTopList = [], grandTopCount = 0;

  function drawStructRailsDynamic(c, game, src, view, z, it, box) {
    var ts = TS(), fx, fy, other, s;
    if (!ts || !ts.drawTrack) { return; }
    trackOpt.noteIndex = 0; trackOpt.pulse = 0; trackOpt.switchState = 0; trackOpt.alpha = 1;
    for (fy = box.minY; fy <= box.maxY; fy++) {
      for (fx = box.minX; fx <= box.maxX; fx++) {
        other = src.at(fx, fy);
        if (other && other.t !== 'station' && other.t !== 'grandStation' && other.t !== 'straight') { continue; }
        s = view.toScreen(fx + 0.5, fy + 0.5);
        ts.drawTrack(c, 'straight', it.r || 0, s.x - z * 0.5, s.y - z * 0.5, z, trackOpt);
      }
    }
  }

  function drawPlacedDecorItem(c, it, px, py, z, tMs, ts, xf) {
    var s = z / SPRITE_Z, ci = it.i || ((Math.abs(it.x) + Math.abs(it.y)) % 3), sway;
    if (xf) { c.save(); applyXform(c, xf, px, py, z); }
    if (it.t === 'tree') {
      sway = (tMs ? Math.sin(tMs * 0.0018 + it.x * 1.3 + it.y * 0.7) * 0.45 : 0) + (xf && xf.rot ? xf.rot * Math.PI / 180 * 4 : 0);
      if (ts && ts.drawObject) {
        objOpt.colorIndex = ci; objOpt.sway = sway; objOpt.phase = 0; objOpt.rot = 0; objOpt.themeIdx = null;
        ts.drawObject(c, 'tree', px - z * 0.5, py - z * 0.5, z, objOpt);
      } else { blit(c, treeSprite(Math.abs(it.x + it.y) % 4, ci % 3), px, py, s); }
    } else if (it.t === 'house') {
      if (ts && ts.drawObject) {
        objOpt.colorIndex = ci; objOpt.sway = 0; objOpt.phase = 0; objOpt.rot = 0; objOpt.themeIdx = null;
        ts.drawObject(c, 'house', px - z * 0.5, py - z * 0.5, z, objOpt);
      } else { blit(c, houseSprite(ci % 3), px, py, s); }
    } else if (it.t === 'pond') {
      if (ts && ts.drawObject) {
        objOpt.colorIndex = 0; objOpt.sway = 0; objOpt.phase = tMs ? (tMs * 0.002 + (it.x + it.y)) : 0; objOpt.rot = 0; objOpt.themeIdx = null;
        ts.drawObject(c, 'pond', px - z * 0.5, py - z * 0.5, z, objOpt);
      } else { blit(c, pondSprite(), px, py, s); }
    }
    if (xf) { c.restore(); }
  }

  function drawDynamicObjects(c, game, src, view, z, tMs) {
    var vis = view.visible(), x, y, x0, x1, y0, y1, dx0, dx1, dy0, dy1, it, s, px, py, xf, ts = TS(), th, box;
    grandTopCount = 0;
    dx0 = Math.max(0, Math.floor(vis.x0) - 2); dx1 = Math.min(src.cols - 1, Math.ceil(vis.x1) + 2);
    dy0 = Math.max(0, Math.floor(vis.y0) - 2); dy1 = Math.min(src.rows - 1, Math.ceil(vis.y1) + 2);
    x0 = Math.max(0, dx0 - 1); x1 = Math.min(src.cols - 1, dx1 + 1);
    y0 = Math.max(0, dy0 - 1); y1 = Math.min(src.rows - 1, dy1 + 1);
    for (y = y0; y <= y1; y++) {
      for (x = x0; x <= x1; x++) {
        it = src.at(x, y);
        if (it) {
          if (isDecorPieceType(it.t)) {
            s = view.toScreen(x + 0.5, y + 0.5);
            xf = xfRef ? (findXform('d' + x + ',' + y) || findXform(it.t + x + ',' + y)) : null;
            drawPlacedDecorItem(c, it, s.x, s.y, z, tMs, ts, xf);
            continue;
          }
          if (it.t !== 'station' && it.t !== 'grandStation') { continue; }
          if (it.sub || it.aux || it.primary === false || it.occupiedBy) { continue; }
          box = calcFootprintBox(game, x, y, it.t, it.r);
          s = view.toScreen(box.cx, box.cy); px = s.x; py = s.y;
          xf = xfRef ? findXform('st' + x + ',' + y) : null;
          th = (game && game.stationTheme) ? game.stationTheme(x, y) : (it.i != null ? (it.i % 4) : -1);
          if (it.t === 'grandStation') {
            if (xf) { c.save(); applyXform(c, xf, px, py, z); }
            if (ts && ts.drawObject) {
              objOpt.colorIndex = it.i || 0; objOpt.sway = 0; objOpt.phase = 0; objOpt.rot = it.r || 0;
              objOpt.themeIdx = th >= 0 ? th : null;
              ts.drawObject(c, 'grandStationBase', px - z * 0.5, py - z * 0.5, z, objOpt);
            } else {
              c.save(); c.translate(px, py);
              if (isVertical(it)) { c.transform(0, 1, 1, 0, 0, 0); }
              paintStationLocal(c, z); c.restore();
            }
            if (xf) { c.restore(); }
            drawStructRailsDynamic(c, game, src, view, z, it, box);
            grandTopList[grandTopCount++] = it;
          } else {
            if (xf) { c.save(); applyXform(c, xf, px, py, z); }
            if (ts && ts.drawObject) {
              objOpt.colorIndex = it.i || 0; objOpt.sway = 0; objOpt.phase = 0; objOpt.rot = it.r || 0;
              objOpt.themeIdx = th >= 0 ? th : null;
              ts.drawObject(c, 'station', px - z * 0.5, py - z * 0.5, z, objOpt);
            } else {
              c.save(); c.translate(px, py);
              if (isVertical(it)) { c.transform(0, 1, 1, 0, 0, 0); }
              paintStationLocal(c, z); c.restore();
            }
            if (xf) { c.restore(); }
            drawStructRailsDynamic(c, game, src, view, z, it, box);
          }
        } else if (x >= dx0 && x <= dx1 && y >= dy0 && y <= dy1) {
          s = view.toScreen(x + 0.5, y + 0.5); px = s.x; py = s.y;
          objOpt.themeIdx = null;
          drawDynamicDecorCell(c, src, x, y, px, py, z, tMs, ts, xfRef ? findXform('d' + x + ',' + y) : null);
        }
      }
    }
  }

  function drawGrandStationTops(c, game, view, z) {
    var i, it, box, s, xf, ts = TS(), th;
    if (!grandTopCount || !ts || !ts.drawObject) { return; }
    for (i = 0; i < grandTopCount; i++) {
      it = grandTopList[i];
      box = calcFootprintBox(game, it.x, it.y, it.t, it.r);
      s = view.toScreen(box.cx, box.cy);
      xf = xfRef ? findXform('st' + it.x + ',' + it.y) : null;
      th = (game && game.stationTheme) ? game.stationTheme(it.x, it.y) : (it.i != null ? (it.i % 4) : -1);
      if (xf) { c.save(); applyXform(c, xf, s.x, s.y, z); }
      objOpt.colorIndex = it.i || 0; objOpt.sway = 0; objOpt.phase = 0; objOpt.rot = it.r || 0;
      objOpt.themeIdx = th >= 0 ? th : null;
      ts.drawObject(c, 'grandStationTop', s.x - z * 0.5, s.y - z * 0.5, z, objOpt);
      if (xf) { c.restore(); }
    }
  }
  function drawTrackPops(c, src, view, z) {
    var a = xfRef, i, xf, id, parts, cx, cy, it, s, ts = TS();
    if (!a) { return; }
    for (i = 0; i < a.length; i++) {
      xf = a[i]; id = xf.id;
      if (typeof id !== 'string' || id.indexOf('rail') !== 0) { continue; }
      parts = id.slice(4).split(',');
      cx = parseInt(parts[0], 10); cy = parseInt(parts[1], 10);
      it = src.at(cx, cy);
      if (!it) { continue; }
      s = view.toScreen(cx + 0.5, cy + 0.5);
      c.save();
      c.globalAlpha = 0.45 * Math.max(0, 1 - Math.abs(xf.sx - 1) * 1.5);
      circle(c, s.x, s.y, z * 0.46 * (xf.sx || 1), '#fff3b0');
      c.globalAlpha = 1;
      if (ts && ts.drawTrack && !it.sw && it.t !== 'mu') {
        applyXform(c, xf, s.x, s.y, z);
        trackOpt.noteIndex = 0; trackOpt.pulse = 0; trackOpt.switchState = 0; trackOpt.alpha = 1;
        ts.drawTrack(c, it.t === 'station' ? 'straight' : it.t, it.r || 0, s.x - z * 0.5, s.y - z * 0.5, z, trackOpt);
      }
      c.restore();
    }
  }
  function drawStar(c, x, y, r, col) {
    var i, a, rx;
    c.beginPath();
    for (i = 0; i < 8; i++) {
      a = i * Math.PI / 4;
      rx = (i % 2 === 0) ? r : r * 0.4;
      if (i === 0) { c.moveTo(x + Math.cos(a) * rx, y + Math.sin(a) * rx); }
      else { c.lineTo(x + Math.cos(a) * rx, y + Math.sin(a) * rx); }
    }
    c.closePath();
    c.fillStyle = col; c.fill();
  }
  function drawFloatingNote(c, x, y, r, col, doubleNote) {
    c.strokeStyle = col; c.fillStyle = col;
    c.lineWidth = Math.max(1.5, r * 0.34); c.lineCap = 'round'; c.lineJoin = 'round';
    c.beginPath();
    c.moveTo(x + r * 0.5, y); c.lineTo(x + r * 0.5, y - r * 2.1);
    if (doubleNote) {
      c.lineTo(x + r * 1.8, y - r * 1.8); c.lineTo(x + r * 1.8, y + r * 0.2);
    } else {
      c.quadraticCurveTo(x + r * 1.6, y - r * 1.7, x + r * 1.3, y - r * 0.9);
    }
    c.stroke();
    ell(c, x, y + r * 0.15, r * 0.72, r * 0.52, col);
    if (doubleNote) { ell(c, x + r * 1.3, y + r * 0.35, r * 0.72, r * 0.52, col); }
  }
  function drawRichHeart(c, x, y, r, soft) {
    c.save();
    c.beginPath();
    c.moveTo(x, y + r * 0.92);
    c.bezierCurveTo(x - r * 1.55, y - r * 0.08, x - r * 0.85, y - r * 1.25, x, y - r * 0.36);
    c.bezierCurveTo(x + r * 0.85, y - r * 1.25, x + r * 1.55, y - r * 0.08, x, y + r * 0.92);
    c.closePath();
    c.fillStyle = rad(c, x - r * 0.28, y - r * 0.38, r * 1.35,
      soft ? [[0, '#FFE4EE'], [0.45, '#FF9FC2'], [1, '#F06A98']] : [[0, '#FF9FB5'], [0.45, '#FF5B84'], [1, '#D82E5C']]);
    c.fill();
    c.lineWidth = Math.max(1, r * 0.12);
    c.strokeStyle = 'rgba(255, 255, 255, 0.75)';
    c.stroke();
    ell(c, x - r * 0.36, y - r * 0.42, r * 0.22, r * 0.13, 'rgba(255, 255, 255, 0.75)');
    c.restore();
  }
  function drawRichLeaf(c, x, y, r) {
    c.save();
    c.translate(x, y);
    c.rotate(-0.45);
    c.beginPath();
    c.moveTo(-r * 1.05, 0);
    c.quadraticCurveTo(0, -r * 0.82, r * 1.10, 0);
    c.quadraticCurveTo(0, r * 0.82, -r * 1.05, 0);
    c.closePath();
    c.fillStyle = lin(c, -r, -r * 0.5, r, r * 0.5, [[0, '#B2ED7F'], [0.5, '#62C45B'], [1, '#3E9440']]);
    c.fill();
    c.strokeStyle = 'rgba(255, 255, 240, 0.65)';
    c.lineWidth = Math.max(1, r * 0.12);
    c.beginPath(); c.moveTo(-r * 0.85, 0); c.lineTo(r * 0.78, 0); c.stroke();
    c.restore();
  }
  function drawRichFish(c, x, y, r) {
    c.save();
    c.translate(x, y);
    // 꼬리 지느러미
    c.beginPath();
    c.moveTo(-r * 0.65, 0); c.lineTo(-r * 1.32, -r * 0.56); c.quadraticCurveTo(-r * 1.05, 0, -r * 1.32, r * 0.56);
    c.closePath();
    c.fillStyle = '#FF7E47'; c.fill();
    // 등 지느러미
    c.beginPath();
    c.moveTo(-r * 0.15, -r * 0.50); c.quadraticCurveTo(r * 0.20, -r * 0.92, r * 0.36, -r * 0.45);
    c.closePath();
    c.fillStyle = '#FFB366'; c.fill();
    // 통통한 몸통
    ell(c, 0, 0, r * 0.92, r * 0.60, rad(c, r * 0.2, -r * 0.2, r * 1.0, [[0, '#FFD480'], [0.45, '#FF9642'], [1, '#E56724']]));
    ell(c, r * 0.16, -r * 0.22, r * 0.42, r * 0.18, 'rgba(255, 255, 255, 0.48)');
    circle(c, r * 0.45, -r * 0.12, r * 0.17, '#FFFFFF');
    circle(c, r * 0.49, -r * 0.12, r * 0.09, '#2D3138');
    c.restore();
  }
  function drawRichBird(c, x, y, r) {
    c.save();
    c.translate(x, y);
    c.beginPath(); c.moveTo(-r * 0.72, 0); c.lineTo(-r * 1.30, -r * 0.34); c.lineTo(-r * 1.12, r * 0.22); c.closePath();
    c.fillStyle = '#3B8AD9'; c.fill();
    ell(c, 0, 0, r * 0.86, r * 0.62, rad(c, r * 0.15, -r * 0.2, r * 0.95, [[0, '#A5DCFF'], [0.55, '#59B0F2'], [1, '#2D7FCC']]));
    ell(c, -r * 0.10, r * 0.08, r * 0.46, r * 0.28, '#90D2FF');
    c.beginPath(); c.moveTo(r * 0.74, -r * 0.14); c.lineTo(r * 1.18, 0); c.lineTo(r * 0.74, r * 0.16); c.closePath();
    c.fillStyle = '#FFB732'; c.fill();
    circle(c, r * 0.42, -r * 0.18, r * 0.11, '#263238');
    c.restore();
  }
  function drawRichBell(c, x, y, r) {
    c.save();
    c.translate(x, y);
    circle(c, 0, r * 0.72, r * 0.24, '#D98A1A');
    c.beginPath();
    c.moveTo(-r * 0.62, -r * 0.10);
    c.quadraticCurveTo(-r * 0.56, -r * 0.86, 0, -r * 0.86);
    c.quadraticCurveTo(r * 0.56, -r * 0.86, r * 0.62, -r * 0.10);
    c.quadraticCurveTo(r * 0.78, r * 0.36, r * 0.86, r * 0.58);
    c.lineTo(-r * 0.86, r * 0.58);
    c.quadraticCurveTo(-r * 0.78, r * 0.36, -r * 0.62, -r * 0.10);
    c.closePath();
    c.fillStyle = lin(c, -r * 0.6, -r * 0.7, r * 0.6, r * 0.5, [[0, '#FFF3B0'], [0.45, '#FFD04D'], [1, '#DC9116']]);
    c.fill();
    c.strokeStyle = '#B56E0C'; c.lineWidth = Math.max(1, r * 0.10); c.stroke();
    ell(c, -r * 0.22, -r * 0.32, r * 0.14, r * 0.28, 'rgba(255, 255, 255, 0.65)');
    c.restore();
  }
  function drawRichCloudPuff(c, x, y, r, col) {
    var base = col || '#FFFFFF', shade = col ? 'rgba(220, 230, 240, 0.85)' : '#E4EBF2';
    circle(c, x + r * 0.06, y + r * 0.18, r * 0.66, shade);
    circle(c, x - r * 0.44, y + r * 0.14, r * 0.56, base);
    circle(c, x + r * 0.46, y + r * 0.10, r * 0.54, base);
    circle(c, x, y - r * 0.10, r * 0.72, base);
  }
  function drawIcon(c, name, x, y, z, scale, alpha) {
    var ts = TS(), assetKey = ASSET_ICONS[name], img = assetKey && ts && ts.getAsset ? ts.getAsset(assetKey) : null;
    var r = z * 0.16 * (scale || 1), i, a;
    c.save();
    c.globalAlpha *= (alpha != null ? alpha : 1);
    if (img) {
      var sz = z * 0.29 * (scale || 1);
      ell(c, x + sz * 0.05, y + sz * 0.36, sz * 0.36, sz * 0.12, 'rgba(30, 48, 34, 0.16)');
      c.drawImage(img, x - sz * 0.5, y - sz * 0.5, sz, sz);
      c.restore();
      return;
    }
    if (name === 'heart' || name === 'heart-smoke') { drawRichHeart(c, x, y, r * 0.96, name === 'heart-smoke'); }
    else if (name === 'leaf') { drawRichLeaf(c, x, y, r * 0.95); }
    else if (name === 'fish') { drawRichFish(c, x, y, r * 0.92); }
    else if (name === 'bird') { drawRichBird(c, x, y, r * 0.92); }
    else if (name === 'bell') { drawRichBell(c, x, y, r * 0.95); }
    else if (name === 'smoke') { drawRichCloudPuff(c, x, y, r * 0.95); }
    else if (name === 'note') { drawFloatingNote(c, x - r * 0.25, y + r * 0.35, r * 0.55, '#6C8EF5', false); }
    else if (name === 'star') {
      drawStar(c, x, y, r * 1.05, '#FFD54F');
      drawStar(c, x, y, r * 0.52, '#FFF9C4');
    } else if (name === 'apple') {
      circle(c, x, y + r * 0.08, r * 0.72, rad(c, x - r * 0.2, y - r * 0.2, r * 0.85, [[0, '#FF8A7A'], [0.5, '#E53935'], [1, '#B71C1C']]));
      c.strokeStyle = '#6D4C41'; c.lineWidth = Math.max(1.2, r * 0.16);
      c.beginPath(); c.moveTo(x, y - r * 0.54); c.lineTo(x + r * 0.12, y - r * 0.92); c.stroke();
      ell(c, x + r * 0.32, y - r * 0.74, r * 0.30, r * 0.16, '#66BB6A');
    } else if (name === 'lily') {
      circle(c, x, y + r * 0.10, r * 0.82, '#58B85A');
      for (i = 0; i < 5; i++) {
        a = -Math.PI * 0.5 + i * TAU / 5;
        ell(c, x + Math.cos(a) * r * 0.38, y + Math.sin(a) * r * 0.38, r * 0.34, r * 0.22, '#FFB8D2');
      }
      circle(c, x, y, r * 0.24, '#FFE066');
    } else if (name === 'window' || name === 'lamp') {
      circle(c, x, y, r * 1.25, rad(c, x, y, r * 1.25, [[0, 'rgba(255, 244, 168, 0.92)'], [0.55, 'rgba(255, 224, 102, 0.48)'], [1, 'rgba(255, 224, 102, 0)']]));
      drawStar(c, x, y, r * 0.72, '#FFFDF0');
    } else if (name === 'duck' || name === 'chick') {
      circle(c, x, y, r * 0.76, rad(c, x - r * 0.2, y - r * 0.2, r * 0.85, [[0, '#FFF59D'], [0.5, '#FFD54F'], [1, '#F9A825']]));
      c.beginPath(); c.moveTo(x + r * 0.65, y - r * 0.1); c.lineTo(x + r * 1.05, y + r * 0.08); c.lineTo(x + r * 0.65, y + r * 0.24); c.closePath();
      c.fillStyle = '#FF7043'; c.fill();
      circle(c, x + r * 0.32, y - r * 0.18, r * 0.12, '#263238');
    } else if (name === 'cat') {
      circle(c, x, y + r * 0.1, r * 0.68, '#B0BEC5');
      c.beginPath(); c.moveTo(x - r * 0.56, y - r * 0.2); c.lineTo(x - r * 0.66, y - r * 0.82); c.lineTo(x - r * 0.12, y - r * 0.50); c.closePath(); c.fill();
      c.beginPath(); c.moveTo(x + r * 0.56, y - r * 0.2); c.lineTo(x + r * 0.66, y - r * 0.82); c.lineTo(x + r * 0.12, y - r * 0.50); c.closePath(); c.fill();
      circle(c, x - r * 0.24, y + r * 0.02, r * 0.10, '#263238');
      circle(c, x + r * 0.24, y + r * 0.02, r * 0.10, '#263238');
    } else if (name === 'flag') {
      c.strokeStyle = '#8D6E63'; c.lineWidth = Math.max(1.4, r * 0.18); c.lineCap = 'round';
      c.beginPath(); c.moveTo(x - r * 0.48, y + r * 0.86); c.lineTo(x - r * 0.48, y - r * 0.82); c.stroke();
      c.beginPath(); c.moveTo(x - r * 0.44, y - r * 0.78); c.quadraticCurveTo(x + r * 0.15, y - r * 0.95, x + r * 0.78, y - r * 0.42);
      c.quadraticCurveTo(x + r * 0.15, y + r * 0.08, x - r * 0.44, y - r * 0.08); c.closePath();
      c.fillStyle = '#42A5F5'; c.fill();
    } else {
      drawRichCloudPuff(c, x, y, r * 0.9, '#FFE8A3');
      drawStar(c, x, y, r * 0.55, '#FFFDF5');
    }
    c.restore();
  }
  function drawOneFx(c, f, sx, sy, z) {
    var n = Math.min(f.n || 1, 6), p = f.p, i, r, ox, oy, a, q = 1 - p, ang, dist, col, rot;
    if (f.fx === 'pulse') { return; }
    if (f.fx === 'ripple') {
      c.lineCap = 'round';
      for (i = 0; i < n; i++) {
        var rp = frac(p + i / n);
        r = rp * z * 0.38;
        c.globalAlpha = (1 - rp) * 0.85;
        c.strokeStyle = i % 2 ? 'rgba(176, 236, 255, 0.9)' : RIPPLE_COLOR;
        c.lineWidth = Math.max(1.2, z * 0.022 * (1 - rp * 0.4));
        c.beginPath(); c.ellipse(sx, sy, r * 1.42, r * 0.82, 0, 0, TAU); c.stroke();
      }
      c.globalAlpha = 1; return;
    }
    if (f.fx === 'spark') {
      a = Math.max(0, 1 - p * p);
      c.globalAlpha = a;
      for (i = 0; i < n; i++) {
        ang = (i / n) * TAU + f.seed * 3.1;
        dist = (0.14 + p * 0.42) * z;
        ox = Math.cos(ang) * dist;
        oy = Math.sin(ang) * dist - Math.sin(Math.PI * p) * 0.14 * z;
        r = z * (0.095 - 0.042 * p);
        col = PASTEL_SPARKS[i % PASTEL_SPARKS.length];
        if (i % 3 === 2) { circle(c, sx + ox, sy + oy, r * 0.56, col); }
        else { drawStar(c, sx + ox, sy + oy, r, col); }
      }
      c.globalAlpha = 1; return;
    }
    if (f.fx === 'note') {
      col = NOTE_COLORS[(typeof f.note === 'number' ? f.note : Math.floor(f.seed * 7)) % NOTE_COLORS.length];
      for (i = 0; i < n; i++) {
        a = p < 0.15 ? p / 0.15 : (p > 0.7 ? (1 - p) / 0.3 : 1);
        ox = (i - (n - 1) / 2) * 0.24 * z + Math.sin(p * 6 + i * 2.1 + f.seed * 4) * 0.1 * z;
        oy = -z * (0.22 + p * 0.95 + i * 0.08);
        c.globalAlpha = Math.max(0, Math.min(1, a));
        drawFloatingNote(c, sx + ox, sy + oy, z * 0.085, col, i === 1);
      }
      c.globalAlpha = 1; return;
    }
    for (i = 0; i < n; i++) {
      ox = (frac(f.seed * (i + 3) * 7.13) - 0.5) * z * 0.5; oy = 0; a = 1; rot = 0;
      if (f.fx === 'drop') {
        oy = -FX_DROP_CELLS * z * q * q - z * 0.1 + p * z * 0.5;
        a = p > 0.8 ? (1 - p) * 5 : 1;
        ox += Math.sin(p * 8 + i) * z * 0.08;
        rot = Math.sin(p * 7 + i * 1.4) * 0.42;
      } else if (f.fx === 'fly') {
        ox = (p - 0.5) * FX_FLY_CELLS * z * (i % 2 ? -1 : 1);
        oy = -z * (0.45 + 0.55 * Math.sin(Math.PI * p));
        rot = (i % 2 ? -1 : 1) * (0.5 - p) * 0.5;
      } else if (f.fx === 'puff') {
        oy = -z * (0.38 + p * 0.84);
        ox += Math.sin(p * 5 + i) * z * 0.08;
        a = (1 - p) * 0.92;
      } else if (f.fx === 'peek') {
        oy = -z * 0.35 * Math.sin(Math.PI * p) - z * 0.1;
      } else if (f.fx === 'glow') {
        ox = 0; oy = -z * 0.38; a = Math.sin(Math.PI * p);
      }
      c.save();
      c.translate(sx + ox, sy + oy);
      if (rot) { c.rotate(rot); }
      drawIcon(c, f.img, 0, 0, z, f.fx === 'puff' ? 0.8 + p * 0.5 : 1, Math.max(0, Math.min(1, a)));
      c.restore();
    }
  }
  function drawFx(c, fxs, view, z) {
    var i, f, s;
    if (!fxs) { return; }
    for (i = 0; i < fxs.length; i++) { f = fxs[i]; s = view.toScreen(f.x, f.y); drawOneFx(c, f, s.x, s.y, z); }
  }
  function drawBubbleCloud(c, x, y, w, h, alpha) {
    var rx = w * 0.5, ry = h * 0.5;
    c.save();
    c.globalAlpha = alpha;
    // 부드러운 구름 그림자
    c.fillStyle = 'rgba(28, 52, 34, 0.16)';
    ell(c, x + 1.5, y + 2.8, rx * 1.02, ry * 0.86, 'rgba(28, 52, 34, 0.16)');
    circle(c, x - rx * 0.42 + 1.5, y + 2.5, ry * 0.62, 'rgba(28, 52, 34, 0.14)');
    circle(c, x + rx * 0.42 + 1.5, y + 2.5, ry * 0.62, 'rgba(28, 52, 34, 0.14)');
    circle(c, x + 1.5, y - ry * 0.24 + 2.5, ry * 0.72, 'rgba(28, 52, 34, 0.14)');

    // 바깥 파스텔 테두리 구름 실루엣
    var rim = '#E5D3B3';
    circle(c, x - rx * 0.45, y + ry * 0.06, ry * 0.66, rim);
    circle(c, x + rx * 0.45, y + ry * 0.06, ry * 0.66, rim);
    circle(c, x - rx * 0.20, y - ry * 0.30, ry * 0.68, rim);
    circle(c, x + rx * 0.22, y - ry * 0.26, ry * 0.66, rim);
    ell(c, x, y + ry * 0.12, rx * 0.92, ry * 0.74, rim);

    // 푹신한 크림 구름 본체
    var fill = '#FFFDF7';
    circle(c, x - rx * 0.45, y + ry * 0.06, ry * 0.60, fill);
    circle(c, x + rx * 0.45, y + ry * 0.06, ry * 0.60, fill);
    circle(c, x - rx * 0.20, y - ry * 0.30, ry * 0.62, fill);
    circle(c, x + rx * 0.22, y - ry * 0.26, ry * 0.60, fill);
    ell(c, x, y + ry * 0.12, rx * 0.86, ry * 0.68, fill);

    // 말풍선 아래 동글동글 구름 꼬리 방울 2개
    circle(c, x - rx * 0.08, y + ry * 0.96, ry * 0.21, rim);
    circle(c, x - rx * 0.08, y + ry * 0.96, ry * 0.16, fill);
    circle(c, x - rx * 0.20, y + ry * 1.28, ry * 0.12, rim);
    circle(c, x - rx * 0.20, y + ry * 1.28, ry * 0.09, fill);
    c.restore();
  }
  function drawBubbles(c, bs, view, z) {
    var i, b, s, w, h, x, y;
    if (!bs) { return; }
    for (i = 0; i < bs.length; i++) {
      b = bs[i]; s = view.toScreen(b.x, b.y);
      w = z * 0.56 * b.scale; h = z * 0.44 * b.scale; x = s.x; y = s.y - z * FX_BUBBLE_UP;
      drawBubbleCloud(c, x, y, w, h, b.alpha);
      drawIcon(c, b.img, x, y, z, b.scale * 1.08, b.alpha);
    }
  }

  /* ---------- 분기(+ 교차 3상태): 레일, 원목 스위치 버튼, 민트 발광 가이드 & 둥근 흰 쉐브론을 매 프레임 그린다 (SPEC 8-2) ----------
     자갈과 침목은 정적 층에 이미 있다. 여기서는 레일만 그리므로 분기가 바뀌어도 정적 층은 건드리지 않는다.
     상태가 바뀐 것은 switchAt의 state를 이전 프레임과 비교해 알아챈다(switch 이벤트를 따로 받지 않는다). */
  var RAIL_OPEN = [
    [16.0, 'rgba(56,224,160,0.34)', 0, 0],
    [9.5, 'rgba(34,197,118,0.78)', 0, 0],
    [6.4, 'rgba(0,0,0,0.28)', 1.6, 2.2],
    [6.0, '#4f5b67', 0, 0],
    [4.0, '#bcc8d1', -0.7, -0.8],
    [1.5, '#f6fbff', -1.1, -1.3]
  ];
  var RAIL_DIM = [[6.0, '#6f7780', 0, 0], [4.0, '#a3acb4', -0.7, -0.8]];   // [굵기(차량 단위), 색, 옮김x, 옮김y]
  var ARROW_STRAIGHT_A = 0.20, ARROW_STRAIGHT_B = 0.80, ARROW_CURVE_FRAC = 0.50;
  var CHEVRON_CROSS = 0.16, CHEVRON_MIN = 11;
  var polyCache = {};
  var swPt = { x: 0, y: 0, tx: 1, ty: 0 };          // ptOn 결과(재사용)
  var swRec = {}, swRecGame = null;                 // 칸별 {s: 마지막으로 본 상태, from: 그 전 상태, t0: 바뀐 시각(ms)}
  var lkA = 0, lkB = 0;                             // linkEnds 결과(재사용)

  function polyOf(a, b) {                           // 길 a->b를 같은 간격으로 나눈 점과 방향(한 번만 만든다)
    var key = a + '_' + b, poly, g, i, p;
    if (polyCache[key]) { return polyCache[key]; }
    g = geom('square', a, b); poly = { x: [], y: [], tx: [], ty: [] };
    for (i = 0; i <= SW_POLY_N; i++) {
      p = root.TrainLogic.pointAt(g, i / SW_POLY_N);
      poly.x.push(p.x); poly.y.push(p.y); poly.tx.push(Math.cos(p.angle)); poly.ty.push(Math.sin(p.angle));
    }
    polyCache[key] = poly; return poly;
  }
  /* 길 위 f(0~1) 지점을 옆으로 off칸 옮긴 px 좌표를 swPt에 넣는다. (cx,cy) 칸 가운데 px, C 칸 크기 px */
  function ptOn(poly, f, off, cx, cy, C) {
    var s = f * SW_POLY_N, i = Math.min(SW_POLY_N - 1, Math.floor(s)), t = s - i, tx, ty;
    tx = poly.tx[i] + (poly.tx[i + 1] - poly.tx[i]) * t; ty = poly.ty[i] + (poly.ty[i + 1] - poly.ty[i]) * t;
    swPt.tx = tx; swPt.ty = ty;
    swPt.x = cx + (poly.x[i] + (poly.x[i + 1] - poly.x[i]) * t - ty * off) * C;
    swPt.y = cy + (poly.y[i] + (poly.y[i + 1] - poly.y[i]) * t + tx * off) * C;
  }
  function linkEnds(link) { lkA = link[0]; lkB = link[1]; }
  /* 길의 f0~f1 구간 레일 두 줄을 styles 순서대로 긋는다 */
  function railRun(c, poly, cx, cy, C, f0, f1, styles) {
    var k = C / VEHICLE_UNIT, i, m, o, st, f;
    c.lineCap = 'butt'; c.lineJoin = 'round';
    for (i = 0; i < styles.length; i++) {
      st = styles[i]; c.beginPath();
      for (o = -1; o <= 1; o += 2) {
        for (m = 0; m <= 8; m++) {
          f = f0 + (f1 - f0) * m / 8; ptOn(poly, f, o * RAIL_OFFSET, cx, cy, C);
          if (m) { c.lineTo(swPt.x + st[2] * k, swPt.y + st[3] * k); } else { c.moveTo(swPt.x + st[2] * k, swPt.y + st[3] * k); }
        }
      }
      c.lineWidth = st[0] * k; c.strokeStyle = st[1]; c.stroke();
    }
  }
  /* 길 하나. pass 0은 닫힌 정도(1-open)만큼 흐린 레일, pass 1은 열린 정도(open)만큼 밝은 레일. 흐린 것을 모두 먼저 그려야 밝은 길이 덮이지 않는다 */
  function drawSwLink(c, poly, cx, cy, C, open, pass) {
    if (pass === 0 && open < 1) { c.globalAlpha = SW_CLOSED_ALPHA * (1 - open); railRun(c, poly, cx, cy, C, 0, 1, RAIL_DIM); }
    if (pass === 1 && open > 0) { c.globalAlpha = open; railRun(c, poly, cx, cy, C, 0, 1, RAIL_OPEN); }
    c.globalAlpha = 1;
  }
  /* 큼직하고 둥근 흰색 방향 쉐브론(›): 에메랄드 발광 후광 + 굵은 둥근 흰색 꺾쇠 */
  function drawSwitchChevron(c, x, y, tx, ty, size, alpha) {
    var h = size * 0.56, b = size * 0.36;
    c.save();
    c.translate(x, y);
    c.transform(tx, ty, -ty, tx, 0, 0);
    c.globalAlpha *= alpha;
    c.lineCap = 'round';
    c.lineJoin = 'round';

    // 부드러운 민트/에메랄드 발광 후광 (검정 테두리 없음)
    c.beginPath();
    c.moveTo(-b, -h); c.lineTo(b * 1.15, 0); c.lineTo(-b, h);
    c.strokeStyle = 'rgba(18, 128, 76, 0.72)';
    c.lineWidth = Math.max(4.5, size * 0.44);
    c.stroke();

    // 큼직하고 선명한 흰색 둥근 쉐브론(›)
    c.beginPath();
    c.moveTo(-b, -h); c.lineTo(b * 1.15, 0); c.lineTo(-b, h);
    c.strokeStyle = '#FFFFFF';
    c.lineWidth = Math.max(2.4, size * 0.24);
    c.stroke();
    c.restore();
  }
  function drawSwGuideCurve(c, poly, cx, cy, C, alpha) {
    var m, f, k = C / VEHICLE_UNIT;
    c.save();
    c.globalAlpha *= alpha;
    c.lineCap = 'round'; c.lineJoin = 'round';
    c.beginPath();
    for (m = 0; m <= 10; m++) {
      f = m / 10; ptOn(poly, f, 0, cx, cy, C);
      if (m) { c.lineTo(swPt.x, swPt.y); } else { c.moveTo(swPt.x, swPt.y); }
    }
    c.lineWidth = 18 * k; c.strokeStyle = 'rgba(56, 224, 160, 0.30)'; c.stroke();
    c.lineWidth = 9 * k; c.strokeStyle = 'rgba(34, 197, 118, 0.76)'; c.stroke();
    c.restore();
  }
  function drawKnob(c, x, y, R) {                   // 깔끔한 원목 스위치 버튼
    circle(c, x + R * 0.14, y + R * 0.22, R * 1.04, 'rgba(28, 44, 30, 0.30)');
    circle(c, x, y, R * 1.02, '#7D5128');
    circle(c, x, y, R * 0.88, rad(c, x - R * 0.28, y - R * 0.30, R * 1.15, [[0, '#F7E2BC'], [0.6, '#DFB377'], [1, '#B37D42']]));
    c.beginPath(); c.arc(x, y, R * 0.86, 0, TAU); c.lineWidth = Math.max(1.2, R * 0.14); c.strokeStyle = 'rgba(255, 250, 238, 0.80)'; c.stroke();
  }
  function swRecord(it, state, tMs) {               // 칸별 상태 기록. 처음 보는 칸은 애니메이션 없이 시작
    var key = it.y * 100000 + it.x, rec = swRec[key];
    if (!rec) { rec = swRec[key] = { s: state, from: state, t0: -1e9 }; }
    else if (rec.s !== state) { rec.from = rec.s; rec.s = state; rec.t0 = tMs; }
    return rec;
  }
  // 상태 s의 길이 지금 얼마나 열렸나(0~1). 바뀌는 중에는 새 상태는 열리고 옛 상태는 닫힌다
  function openOf(rec, s, ease) { return rec.s === s ? ease : (rec.from === s ? 1 - ease : 0); }
  function drawActiveChevrons(c, links, cx, cy, C, len, pop, alpha) {
    var j, pl, straight, n;
    for (j = 0; j < links.length; j++) {
      linkEnds(links[j]); pl = polyOf(lkA, lkB);
      straight = (lkA + 2) % 4 === lkB;
      if (straight) {
        ptOn(pl, ARROW_STRAIGHT_A, 0, cx, cy, C);
        n = Math.sqrt(swPt.tx * swPt.tx + swPt.ty * swPt.ty) || 1;
        drawSwitchChevron(c, swPt.x, swPt.y, -swPt.tx / n, -swPt.ty / n, len * pop * 0.88, alpha);
        ptOn(pl, ARROW_STRAIGHT_B, 0, cx, cy, C);
        n = Math.sqrt(swPt.tx * swPt.tx + swPt.ty * swPt.ty) || 1;
        drawSwitchChevron(c, swPt.x, swPt.y, swPt.tx / n, swPt.ty / n, len * pop * 0.88, alpha);
      } else {
        ptOn(pl, ARROW_CURVE_FRAC, 0, cx, cy, C);
        n = Math.sqrt(swPt.tx * swPt.tx + swPt.ty * swPt.ty) || 1;
        drawSwitchChevron(c, swPt.x, swPt.y, swPt.tx / n, swPt.ty / n, len * pop, alpha);
      }
    }
  }
  /* + 분기: 3상태 중 지금 열린 길 위에 민트/에메랄드 발광 가이드와 둥근 흰 쉐브론, 가운데 원목 스위치 버튼 */
  function drawCross(c, def, it, rec, ease, pop, blink, cx, cy, C) {
    var s, j, links, pass, len = Math.max(CHEVRON_CROSS * C, CHEVRON_MIN);
    for (pass = 0; pass < 2; pass++) {
      for (s = 0; s < def.states.length; s++) {
        links = def.states[s];
        for (j = 0; j < links.length; j++) { linkEnds(links[j]); drawSwLink(c, polyOf(lkA, lkB), cx, cy, C, openOf(rec, s, ease), pass); }
      }
    }
    drawKnob(c, cx, cy, Math.max(SW_KNOB_R * C * 0.85, SW_KNOB_MIN) * pop);
    drawActiveChevrons(c, def.states[rec.s], cx, cy, C, len, pop, blink ? 0.38 : 0.96);
  }
  /* 화면 안의 분기를 모두 그린다. 반환: 전환 중이거나 예약 대기 중이면 true(다음 프레임이 필요) */
  function drawSwitches(c, game, src, view, z, tMs) {
    var list = src.sws, i, it, info, rec, s, p, ease, pop, blink, need = false, def, cx, cy, pieces = root.TrainLogic.SHAPES.square.pieces, ts = TS();
    var j, links, len;
    if (swRecGame !== game) { swRec = {}; swRecGame = game; }
    if (!list) { return false; }
    for (i = 0; i < list.length; i++) {
      it = list[i]; s = view.toScreen(it.x + 0.5, it.y + 0.5); cx = s.x; cy = s.y;
      if (cx < -z || cy < -z || cx > viewW + z || cy > viewH + z) { continue; }
      info = game.switchAt(it.x, it.y); if (!info) { continue; }
      rec = swRecord(it, info.state, tMs); def = pieces[it.t].sw;
      p = Math.max(0, Math.min(1, (tMs - rec.t0) / SW_ANIM_MS)); ease = p * p * (3 - 2 * p);
      pop = 1 + SW_ARROW_POP * Math.sin(Math.PI * p);
      blink = info.pending && Math.floor(tMs / SW_BLINK_MS) % 2 === 1;
      if (p < 1 || info.pending) { need = true; }
      c.save();
      if (ts && ts.drawTrack) {
        trackOpt.noteIndex = 0; trackOpt.pulse = p < 1 ? Math.sin(Math.PI * p) : 0; trackOpt.switchState = rec.s; trackOpt.alpha = 1;
        ts.drawTrack(c, 'switch', it.r || 0, cx - z * 0.5, cy - z * 0.5, z, trackOpt);
        links = def.states[rec.s];
        if (p < 1 || info.pending) {
          for (j = 0; j < links.length; j++) {
            linkEnds(links[j]);
            drawSwGuideCurve(c, polyOf(lkA, lkB), cx, cy, z, blink ? 0.35 : 0.72);
          }
        }
        len = Math.max(CHEVRON_CROSS * z, CHEVRON_MIN);
        drawActiveChevrons(c, links, cx, cy, z, len, pop, blink ? 0.38 : 0.96);
      } else {
        drawCross(c, def, it, rec, ease, pop, blink, cx, cy, z);
      }
      c.restore();
    }
    return need;
  }

  var tunnelHit = { it: null, d: 0 };
  function tunnelNearCar(src, x, y) {
    var fx = Math.floor(x), fy = Math.floor(y), it = src.at(fx, fy), dx, dy, k, dirs = [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]];
    for (k = 0; k < dirs.length; k++) {
      it = src.at(fx + dirs[k][0], fy + dirs[k][1]);
      if (!it || it.t !== 'tunnel') { continue; }
      dx = Math.abs(x - (it.x + 0.5));
      dy = Math.abs(y - (it.y + 0.5));
      if ((it.r || 0) % 2 === 0) {
        if (dx < 1.04 && dy < 0.36) { tunnelHit.it = it; tunnelHit.d = dx; return tunnelHit; }
      } else {
        if (dy < 1.04 && dx < 0.36) { tunnelHit.it = it; tunnelHit.d = dy; return tunnelHit; }
      }
    }
    return null;
  }

  function drawTrains(c, scene, src, view, z, tMs) {
    var trains = posesOf(scene), t, i, car, s, xf, tr, trState, p0, moving, kind, bPh, bounce, sy, ts = TS();
    var tn, dark, tn0, bx, by, stRec, bm;
    if (smokeGame !== scene.game) { resetSmoke(); smokeGame = scene.game; }
    tunnelBeamCount = 0;
    for (t = 0; t < trains.length; t++) {
      tr = trains[t];
      trState = tr.state || (scene.game && scene.game.pose ? ((p0 = scene.game.pose(t)) ? p0.state : 'idle') : 'idle');
      moving = trState === 'run' || (scene.game && scene.game.running && trState !== 'station' && trState !== 'blocked' && trState !== 'wait');
      xf = findXform('train' + t);
      for (i = tr.cars.length - 1; i >= 0; i--) {     // 뒤 객차부터 그려 기관차가 위에 온다
        car = tr.cars[i]; s = view.toScreen(car.x, car.y);
        kind = i === 0 ? tr.kind : CAR_KINDS[i - 1] || 'car1';
        bPh = moving ? (tMs * 0.014 + i * 0.9 + t * 1.7) : 0;
        bounce = moving ? Math.abs(Math.sin(bPh)) : 0;
        tn = tunnelNearCar(src, car.x, car.y);
        dark = tn ? Math.max(0, Math.min(1, (0.98 - tn.d) / 0.36)) : 0;
        if (ts && ts.drawTrainCar) {
          c.save();
          if (dark > 0.01) { c.globalAlpha *= (1 - 0.68 * dark); }
          if (xf) { applyXform(c, xf, s.x, s.y, z); }
          carOpt.colorIndex = i === 0 ? undefined : (i - 1);
          carOpt.style = car.style || tr.style || 'steam';
          carOpt.bounce = bounce;
          carOpt.wheelPhase = moving ? ((tMs * 0.01) % TAU) : 0;
          drawVehicle(c, kind, s.x, s.y, car.angle, z, carOpt);
          c.restore();
        } else {
          c.save();
          if (dark > 0.01) { c.globalAlpha *= (1 - 0.68 * dark); }
          if (xf) { applyXform(c, xf, s.x, s.y, z); }
          if (moving) {
            sy = 1 + Math.sin(bPh) * 0.04;
            c.translate(s.x, s.y - bounce * 0.03 * z); c.scale(1 / sy, sy); c.translate(-s.x, -s.y);
          }
          drawVehicle(c, kind, s.x, s.y, car.angle, z);
          c.restore();
        }
      }
      car = tr.cars[0];
      if (car && t < tunnelState.length) {
        tn0 = tunnelNearCar(src, car.x, car.y);
        stRec = tunnelState[t];
        if (tn0 && tn0.d < 0.96) {
          if ((tn0.it.r || 0) % 2 === 0) { bx = Math.cos(car.angle) >= 0 ? 1 : -1; by = 0; }
          else { bx = 0; by = Math.sin(car.angle) >= 0 ? 1 : -1; }
          stRec.active = true; stRec.tx = tn0.it.x; stRec.ty = tn0.it.y; stRec.bx = bx; stRec.by = by;
          if (tunnelBeamCount < tunnelBeams.length) {
            bm = tunnelBeams[tunnelBeamCount++];
            bm.x = tn0.it.x + 0.5 + bx * 0.92;
            bm.y = tn0.it.y + 0.5 + by * 0.92;
            bm.bx = bx; bm.by = by;
            bm.intensity = Math.max(0.45, Math.min(1, 1.35 - tn0.d));
          }
        } else if (stRec.active) {
          emitTunnelBurst(stRec.tx + 0.5 + stRec.bx * 0.94, stRec.ty + 0.5 + stRec.by * 0.94, stRec.bx, stRec.by, tMs);
          stRec.active = false;
        }
      }
      if (car && moving) {
        if (tr.kind === 'fast') {
          s = view.toScreen(car.x, car.y);
          drawFastWind(c, s.x, s.y, car.angle, z, tMs);
        } else {
          emitSmoke(t, tr.kind, car, tMs);
        }
      }
    }
    return drawSmokePool(c, view, z, tMs);
  }

  function drawTunnelBeams(c, view, z) {
    var i, bm, s, sx, sy, len = 1.15 * z, spread = 0.40 * z, ex, ey, px, py;
    for (i = 0; i < tunnelBeamCount; i++) {
      bm = tunnelBeams[i];
      s = view.toScreen(bm.x, bm.y); sx = s.x; sy = s.y;
      if (sx < -z * 2 || sy < -z * 2 || sx > viewW + z * 2 || sy > viewH + z * 2) { continue; }
      ex = sx + bm.bx * len; ey = sy + bm.by * len;
      px = -bm.by; py = bm.bx;
      c.save();
      c.beginPath();
      c.moveTo(sx + px * z * 0.11, sy + py * z * 0.11);
      c.lineTo(ex + px * spread, ey + py * spread);
      c.lineTo(ex - px * spread, ey - py * spread);
      c.lineTo(sx - px * z * 0.11, sy - py * z * 0.11);
      c.closePath();
      c.fillStyle = lin(c, sx, sy, ex, ey, [
        [0, 'rgba(255, 240, 145, ' + (0.56 * bm.intensity).toFixed(3) + ')'],
        [0.45, 'rgba(255, 232, 115, ' + (0.28 * bm.intensity).toFixed(3) + ')'],
        [1, 'rgba(255, 232, 115, 0)']
      ]);
      c.fill();
      c.restore();
    }
  }
  /* ---------- 음악 선로: 무지개 7음 실로폰 건반. 칸 (x+y)%7 순서대로 색이 다르다 ---------- */
  var NOTE_COLORS = ['#E53935', '#FB8C00', '#FDD835', '#43A047', '#29B6F6', '#3949AB', '#8E24AA'];
  function drawNoteMark(c, cx, cy, C, n) {
    var col = NOTE_COLORS[n % NOTE_COLORS.length], r = C * 0.085;
    c.save(); c.translate(cx, cy);
    ell(c, 0, 0, C * 0.2, C * 0.2, 'rgba(255,255,255,0.92)');
    c.strokeStyle = col; c.lineWidth = Math.max(1.5, C * 0.036); c.lineCap = 'round'; c.lineJoin = 'round';
    c.beginPath(); c.moveTo(r * 0.9, r * 1.3 - r * 0.2); c.lineTo(r * 0.9, -r * 2.6); c.lineTo(r * 2.4, -r * 1.7); c.stroke();
    ell(c, 0, r * 1.3, r * 1.25, r * 0.95, col);
    c.restore();
  }
  function notePulseAt(fxs, x, y) {
    var i, f, best = 0, p;
    if (!fxs) { return 0; }
    for (i = 0; i < fxs.length; i++) {
      f = fxs[i];
      if (f.fx === 'pulse' && Math.floor(f.x) === x && Math.floor(f.y) === y) {
        p = Math.sin(Math.PI * f.p);
        if (p > best) { best = p; }
      }
    }
    return best;
  }
  function drawNotes(c, src, view, z, fxs) {
    var i, it, s, pulse, n, ts = TS();
    for (i = 0; i < src.items.length; i++) {
      it = src.items[i]; if (it.t !== 'mu') { continue; }
      s = view.toScreen(it.x + 0.5, it.y + 0.5);
      if (s.x < -z || s.y < -z || s.x > viewW + z || s.y > viewH + z) { continue; }
      pulse = notePulseAt(fxs, it.x, it.y);
      n = (it.x + it.y) % 7;
      if (ts && ts.drawTrack) {
        trackOpt.noteIndex = n; trackOpt.pulse = pulse; trackOpt.switchState = 0; trackOpt.alpha = 1;
        ts.drawTrack(c, 'mu', it.r || 0, s.x - z * 0.5, s.y - z * 0.5, z, trackOpt);
      } else {
        drawNoteMark(c, s.x, s.y, z * (1 + pulse * 0.22), n);
      }
    }
  }
  function drawTunnels(c, src, view, z) {
    var i, it, s, ts = TS();
    for (i = 0; i < src.items.length; i++) {
      it = src.items[i]; if (it.t !== 'tunnel') { continue; }
      s = view.toScreen(it.x + 0.5, it.y + 0.5);
      if (s.x < -z * 2 || s.y < -z * 2 || s.x > viewW + z * 2 || s.y > viewH + z * 2) { continue; }
      if (ts && ts.drawObject) {
        objOpt.colorIndex = 0; objOpt.sway = 0; objOpt.phase = 0; objOpt.rot = it.r || 0;
        ts.drawObject(c, 'tunnelTop', s.x - z * 0.5, s.y - z * 0.5, z, objOpt);
      } else {
        drawTunnel(c, s.x, s.y, z, isVertical(it));
      }
    }
  }
  function drawThoughtFallback(c, kind, sx, sy, z) {
    var w = z * 0.44, h = z * 0.36;
    c.save();
    rr(c, sx - w / 2 + 1, sy - h / 2 + 2, w, h, h * 0.4); c.fillStyle = 'rgba(25,50,35,0.22)'; c.fill();
    rr(c, sx - w / 2, sy - h / 2, w, h, h * 0.4); c.fillStyle = '#ffffff'; c.fill();
    circle(c, sx - w * 0.12, sy + h * 0.65, z * 0.04, '#ffffff');
    circle(c, sx - w * 0.2, sy + h * 0.85, z * 0.025, '#ffffff');
    if (kind === 'blocked') {
      c.strokeStyle = '#fb8c00'; c.lineWidth = Math.max(2, z * 0.045); c.lineCap = 'round';
      c.beginPath();
      c.arc(sx, sy - h * 0.1, h * 0.17, Math.PI * 1.1, Math.PI * 0.25);
      c.lineTo(sx, sy + h * 0.1); c.stroke();
      circle(c, sx, sy + h * 0.24, Math.max(1.5, z * 0.03), '#fb8c00');
    } else {
      c.fillStyle = '#29b6f6';
      c.beginPath();
      c.moveTo(sx, sy - h * 0.26);
      c.quadraticCurveTo(sx + h * 0.24, sy + h * 0.05, sx, sy + h * 0.24);
      c.quadraticCurveTo(sx - h * 0.24, sy + h * 0.05, sx, sy - h * 0.26);
      c.fill();
    }
    c.restore();
  }
  function drawThoughts(c, scene, view, z, tMs) {
    var trains = posesOf(scene), t, tr, trState, p0, car, s, ts = TS();
    for (t = 0; t < trains.length; t++) {
      tr = trains[t];
      trState = tr.state || (scene.game && scene.game.pose ? ((p0 = scene.game.pose(t)) ? p0.state : 'idle') : 'idle');
      if (trState !== 'blocked' && trState !== 'wait') { continue; }
      car = tr.cars && tr.cars[0];
      if (!car) { continue; }
      s = view.toScreen(car.x, car.y);
      if (ts && ts.drawThought) { ts.drawThought(c, trState, s.x, s.y, z, tMs * 0.005); }
      else { drawThoughtFallback(c, trState, s.x, s.y - z * 0.56, z); }
    }
  }
  /* ---------- 손님과 짐 (scene.riders = TrainRiders 객체. 그리기용 함수 waiting/leaving/floating/onboard만 읽는다) ---------- */
  var RIDER_MIN_Z = 18;                 // 이보다 작게 보이면 그리지 않는다(px/칸)
  var ONBOARD_SCALE = 0.64;             // 기차 객차 위 3D 손님/짐 배율
  var WAIT_Y = 0.44, WAIT_DX = 0.24, BOX_DX = 0.26;   // 역 칸 가운데에서 서는 자리(선로 아래쪽)
  var LEAVE_FADE_FROM = 1.5, LEAVE_TOTAL = 2, FLOAT_TOTAL = 1.5, FLOAT_RISE = 1.6;   // 초, 칸
  var stListGame = null, stListVer = -1, stList = [];     // 역 목록 캐시(선로 version이 같으면 재사용)

  function stationList(game) {
    if (stListGame !== game || stListVer !== game.version) { stList = game.stations(); stListGame = game; stListVer = game.version; }
    return stList;
  }
  function drawHeart(c, x, y, r) {
    circle(c, x - r * 0.5, y, r * 0.55, '#ff4f6d'); circle(c, x + r * 0.5, y, r * 0.55, '#ff4f6d');
    c.beginPath(); c.moveTo(x - r * 1.0, y + r * 0.2); c.lineTo(x + r * 1.0, y + r * 0.2); c.lineTo(x, y + r * 1.4); c.closePath(); c.fill();
  }
  function riderRole(r) {
    if (!r) { return 'bunny'; }
    if (r.role) { return r.role; }
    if (r.kind === 'c') { return 'luggage'; }
    return (r.look % 2 === 1 || r.look === 2) ? 'bear' : 'bunny';
  }
  function drawSpriteRider(c, ts, r, x, y, z, scale, destThemeIdx, phase, lift, bubbleSide) {
    var role = riderRole(r), rad;
    if (ts && ts.drawRider) {
      riderOpt.destThemeIdx = (destThemeIdx != null && destThemeIdx >= 0) ? destThemeIdx : null;
      riderOpt.phase = phase || 0;
      riderOpt.lift = lift || 0;
      riderOpt.scale = scale || 1;
      riderOpt.bubbleSide = bubbleSide || null;
      ts.drawRider(c, role, x, y, z, riderOpt);
      return;
    }
    rad = z * 0.16 * (scale || 1);
    circle(c, x, y - rad, rad, role === 'luggage' ? '#81d4fa' : (role === 'bear' ? '#c68b59' : '#fffdf5'));
  }
  function drawWaiting(c, list, sx, sy, z, tMs, isGrand, isVert, running) {
    var i, r, n = 0, m = 0, x, y, yOff = (isGrand ? 0.96 : WAIT_Y) * z, lift, phase, ts = TS(), bSide;
    for (i = 0; i < list.length; i++) {
      r = list[i];
      if (isVert) {
        x = sx + (isGrand ? 0.98 : 0.50) * z;
        y = sy + (-0.42 + i * 0.38) * z;
        lift = (r.kind !== 'c' && r.cheer) ? Math.abs(Math.sin(tMs / 160)) * 0.08 * z : 0;
        bSide = 'right';
      } else {
        if (r.kind === 'c') {
          x = sx + ((isGrand ? 0.44 : BOX_DX) + m++ * 0.28) * z;
          lift = 0;
        } else {
          x = sx + ((isGrand ? -0.68 : -BOX_DX) + n++ * (isGrand ? 0.32 : WAIT_DX)) * z;
          lift = r.cheer ? Math.abs(Math.sin(tMs / 160)) * 0.08 * z : 0;
        }
        y = sy + yOff;
        bSide = 'below';
      }
      phase = running ? (tMs * (TAU / 2600) + i * 1.15) : 0;
      drawSpriteRider(c, ts, r, x, y, z, 1, r.destThemeIdx, phase, lift, bSide);
    }
  }
  function drawLeaving(c, list, sx, sy, z, isVert, isGrand) {
    var i, o, a, lift, rx, ry, ts = TS();
    for (i = 0; i < list.length; i++) {
      o = list[i]; a = o.age > LEAVE_FADE_FROM ? (LEAVE_TOTAL - o.age) / (LEAVE_TOTAL - LEAVE_FADE_FROM) : 1;
      lift = Math.abs(Math.sin(o.age * 7)) * 0.1 * z * (1 - o.age / LEAVE_TOTAL);
      rx = isVert ? (sx + (isGrand ? 0.98 : 0.50) * z) : (sx + (i - (list.length - 1) / 2) * 0.24 * z);
      ry = isVert ? (sy + (i - (list.length - 1) / 2) * 0.30 * z) : (sy + (isGrand ? 0.96 : WAIT_Y) * z);
      c.globalAlpha = Math.max(0, Math.min(1, a));
      drawSpriteRider(c, ts, o, rx, ry, z, 1, null, 0, lift, null);
      drawHeart(c, rx, ry - 0.50 * z - o.age * 0.12 * z, z * 0.07);
      c.globalAlpha = 1;
    }
  }
  function drawFloating(c, list, view, z) {   // 역이 지워져 풍선을 타고 떠오른다
    var i, o, t, s, x, y, ts = TS();
    for (i = 0; i < list.length; i++) {
      o = list[i]; t = o.age / FLOAT_TOTAL; s = view.toScreen(o.x + 0.5, o.y + 0.5);
      x = s.x; y = s.y + WAIT_Y * z - t * FLOAT_RISE * z;
      c.globalAlpha = Math.max(0, 1 - t * t);
      c.strokeStyle = '#777'; c.lineWidth = 1; c.beginPath(); c.moveTo(x, y - z * 0.3); c.lineTo(x, y - z * 0.6); c.stroke();
      circle(c, x, y - z * 0.78, z * 0.18, '#ff6f91'); circle(c, x - z * 0.06, y - z * 0.85, z * 0.05, 'rgba(255,255,255,0.5)');
      drawSpriteRider(c, ts, o, x, y, z, 1, null, 0, 0, null);
      c.globalAlpha = 1;
    }
  }
  function drawOnboard(c, rd, trains, view, z) {   // 기차 위에 탄 토끼·곰·짐을 작게
    var t, list, car, s, i, n, x, y, ts = TS();
    for (t = 0; t < trains.length; t++) {
      list = rd.onboard(t); n = list.length;
      if (!n || !trains[t].cars.length) { continue; }
      car = trains[t].cars[Math.min(1, trains[t].cars.length - 1)]; s = view.toScreen(car.x, car.y);
      for (i = 0; i < n; i++) {
        x = s.x + (i - (n - 1) / 2) * 0.22 * z; y = s.y + 0.10 * z;
        drawSpriteRider(c, ts, list[i], x, y, z, ONBOARD_SCALE, null, 0, 0, null);
      }
    }
  }
  function drawRiders(c, scene, view, z, tMs) {
    var rd = scene.riders, sts, i, st, s, list, isGrand, isVert, p, running, box;
    if (!rd || z < RIDER_MIN_Z) { return; }
    sts = stationList(scene.game);
    running = !!(scene.game && scene.game.running);
    for (i = 0; i < sts.length; i++) {
      st = sts[i];
      isGrand = !!(st.grand || st.t === 'grandStation');
      p = (scene.game && scene.game.get) ? scene.game.get(st.x, st.y) : null;
      isVert = !!p && ((p.r || 0) % 2 === 1);
      box = calcFootprintBox(scene.game, st.x, st.y, p ? p.t : (isGrand ? 'grandStation' : 'station'), p ? p.r : 0);
      s = view.toScreen(box.cx, box.cy);
      if (s.x < -z * 3 || s.y < -z * 3 || s.x > viewW + z * 3 || s.y > viewH + z * 3) { continue; }
      list = rd.waiting(st.x, st.y); if (list.length) { drawWaiting(c, list, s.x, s.y, z, tMs, isGrand, isVert, running); }
      list = rd.leaving(st.x, st.y); if (list.length) { drawLeaving(c, list, s.x, s.y, z, isVert, isGrand); }
    }
    list = rd.floating(); if (list.length) { drawFloating(c, list, view, z); }
    drawOnboard(c, rd, scene.trains || [], view, z);
  }
  var RING_OFFSET = 0.78;
  var RING_MIN_R = 9, RING_MAX_R = 18;
  var endsCache = null;
  var previewItems = [], previewSrc = { shape: 'square' }, previewL = { C: 1, ox: 0, oy: 0, cols: 0, rows: 0 };

  function getOpenEnds(game) {
    if (!game || !game.openEnds) { return []; }
    if (!endsCache || endsCache.game !== game || endsCache.ver !== game.version) {
      endsCache = { game: game, ver: game.version, ends: game.openEnds() };
    }
    return endsCache.ends;
  }

  function isSameEnd(a, b) {
    return !!a && !!b && a.x === b.x && a.y === b.y && a.dir === b.dir;
  }

  function drawOpenEnds(c, game, view, z, endDrag) {
    var ends = getOpenEnds(game), i, e, p, px, py, rx, ry, active, r, sc, scR;
    if (!ends.length) { return; }
    r = Math.max(RING_MIN_R, Math.min(RING_MAX_R, z * 0.21));
    for (i = 0; i < ends.length; i++) {
      e = ends[i];
      p = view.toScreen(e.ringX, e.ringY); rx = p.x; ry = p.y;
      if (rx < -z || ry < -z || rx > viewW + z || ry > viewH + z) { continue; }
      p = view.toScreen(e.px, e.py); px = p.x; py = p.y;
      active = !!(endDrag && isSameEnd(endDrag.end, e));
      sc = active ? 1.18 : 1;
      scR = r * sc;

      // 선로 끝점과 고리를 잇는 작은 연결선
      c.beginPath(); c.moveTo(px, py); c.lineTo(rx, ry);
      c.strokeStyle = active ? 'rgba(255, 179, 0, 0.85)' : 'rgba(41, 182, 246, 0.65)';
      c.lineWidth = Math.max(2, r * 0.26); c.lineCap = 'round'; c.stroke();

      // 바깥 반짝임 후광 (shadowBlur 미사용)
      circle(c, rx, ry, scR * 1.42, active ? 'rgba(255, 213, 79, 0.36)' : 'rgba(79, 195, 247, 0.24)');
      circle(c, rx + 1.2, ry + 2, scR, 'rgba(20, 45, 70, 0.26)');
      circle(c, rx, ry, scR, '#ffffff');
      circle(c, rx, ry, scR * 0.82, active ? '#ffa000' : '#29b6f6');
      circle(c, rx, ry, scR * 0.44, active ? '#fff8e1' : '#e1f5fe');

      // 진행 방향 작은 화살표(글자 없이 방향 안내)
      c.save();
      c.translate(rx, ry);
      c.beginPath();
      c.moveTo(e.ux * scR * 0.26, e.uy * scR * 0.26);
      c.lineTo(-e.ux * scR * 0.16 - e.uy * scR * 0.22, -e.uy * scR * 0.16 + e.ux * scR * 0.22);
      c.lineTo(-e.ux * scR * 0.16 + e.uy * scR * 0.22, -e.uy * scR * 0.16 - e.ux * scR * 0.22);
      c.closePath();
      c.fillStyle = active ? '#e65100' : '#0277bd';
      c.fill();
      c.restore();

      // 상단 왼쪽 하이라이트
      c.beginPath();
      c.arc(rx, ry, scR * 0.72, Math.PI * 1.05, Math.PI * 1.65);
      c.strokeStyle = 'rgba(255, 255, 255, 0.75)';
      c.lineWidth = Math.max(1.5, scR * 0.14);
      c.lineCap = 'round';
      c.stroke();
    }
  }

  function drawEndPreview(c, endDrag, view, z, tMs) {
    var prev, cells, i, cell, item, p0, isShort, sp, sx, sy, pr, pulse, wr;
    if (!endDrag || !endDrag.end) { return; }
    prev = endDrag.preview;
    cells = prev && prev.cells ? prev.cells : null;
    isShort = !!(prev && prev.short);
    p0 = view.toScreen(0, 0);
    previewL.C = z; previewL.ox = p0.x; previewL.oy = p0.y;

    if (cells && cells.length) {
      previewItems.length = cells.length;
      for (i = 0; i < cells.length; i++) {
        cell = cells[i];
        item = previewItems[i] || (previewItems[i] = { x: 0, y: 0, links: null });
        item.x = cell.x; item.y = cell.y;
        item.links = rotLinks(TYPE_LINKS[cell.t] || TYPE_LINKS.straight, cell.r || 0);
      }
      c.save();
      c.globalAlpha = 0.85;
      strokeLinks(c, previewSrc, previewL, previewItems, 0, z * 0.48,
        isShort ? 'rgba(255, 112, 67, 0.36)' : 'rgba(79, 195, 247, 0.34)', 0, 0, z * 0.14);
      for (i = 0; i < 2; i++) {
        var off = i ? RAIL_OFFSET : -RAIL_OFFSET;
        strokeLinks(c, previewSrc, previewL, previewItems, off, Math.max(2.2, z * 0.068),
          isShort ? '#e64a19' : '#0288d1', 0, 0);
        strokeLinks(c, previewSrc, previewL, previewItems, off, Math.max(1.2, z * 0.03),
          isShort ? '#ffccbc' : '#e1f5fe', -0.5, -0.5);
      }
      c.restore();
    } else if (typeof endDrag.toX === 'number' && typeof endDrag.toY === 'number') {
      var ep = view.toScreen(endDrag.end.ringX, endDrag.end.ringY);
      var epX = ep.x, epY = ep.y;
      var tp = view.toScreen(endDrag.toX, endDrag.toY);
      c.save();
      c.setLineDash([6, 6]);
      c.beginPath(); c.moveTo(epX, epY); c.lineTo(tp.x, tp.y);
      c.strokeStyle = isShort ? 'rgba(230, 74, 25, 0.6)' : 'rgba(41, 182, 246, 0.6)';
      c.lineWidth = 3; c.lineCap = 'round'; c.stroke();
      c.restore();
    }

    if (prev && prev.snapped) {
      sp = prev.snapped;
      if (sp.kind === 'endpoint') {
        p0 = view.toScreen(sp.x + 0.5 + (sp.nx - sp.x) * RING_OFFSET, sp.y + 0.5 + (sp.ny - sp.y) * RING_OFFSET);
      } else {
        p0 = view.toScreen(sp.x + 0.5, sp.y + 0.5);
      }
      sx = p0.x; sy = p0.y;
      pulse = 1 + 0.12 * Math.sin(tMs * 0.012);
      pr = Math.max(14, z * 0.28) * pulse;
      c.save();
      c.beginPath(); c.arc(sx, sy, pr, 0, TAU);
      c.strokeStyle = '#66bb6a'; c.lineWidth = 4; c.stroke();
      c.beginPath(); c.arc(sx, sy, pr * 0.72, 0, TAU);
      c.strokeStyle = '#fff59d'; c.lineWidth = 2.5; c.stroke();
      c.restore();
    }

    if (isShort && typeof endDrag.toX === 'number' && typeof endDrag.toY === 'number') {
      p0 = cells && cells.length
        ? view.toScreen(cells[cells.length - 1].x + 0.5, cells[cells.length - 1].y + 0.5)
        : view.toScreen(endDrag.toX, endDrag.toY);
      wr = Math.max(11, Math.min(16, z * 0.2));
      circle(c, p0.x + 1, p0.y + 1.5, wr, 'rgba(60, 15, 0, 0.28)');
      circle(c, p0.x, p0.y, wr, '#ff5722');
      c.beginPath(); c.arc(p0.x, p0.y, wr, 0, TAU);
      c.strokeStyle = '#ffffff'; c.lineWidth = 2; c.stroke();
      c.fillStyle = '#ffffff';
      c.fillRect(p0.x - wr * 0.13, p0.y - wr * 0.48, wr * 0.26, wr * 0.54);
      circle(c, p0.x, p0.y + wr * 0.34, wr * 0.14, '#ffffff');
    }
  }

  function drawSelectedStruct(c, game, st, view, z, tMs, bad) {
    var box, p0, p1, pad, pulse, x0, y0, w, h, radC;
    if (!st) { return; }
    box = calcFootprintBox(game, st.x, st.y, st.t, st.r);
    p0 = view.toScreen(box.minX, box.minY);
    x0 = p0.x; y0 = p0.y;
    p1 = view.toScreen(box.maxX + 1, box.maxY + 1);
    pulse = 0.5 + 0.5 * Math.sin(tMs * 0.007);
    pad = Math.max(4, z * (0.06 + 0.03 * pulse));
    w = p1.x - x0; h = p1.y - y0;
    radC = Math.max(10, z * 0.22);
    c.save();
    rr(c, x0 - pad, y0 - pad, w + pad * 2, h + pad * 2, radC);
    c.fillStyle = (bad ? 'rgba(255, 120, 110, ' : 'rgba(255, 245, 190, ') + (0.14 + 0.10 * pulse).toFixed(3) + ')';
    c.fill();
    c.strokeStyle = (bad ? 'rgba(229, 57, 53, ' : 'rgba(255, 193, 7, ') + (0.42 + 0.22 * pulse).toFixed(3) + ')';
    c.lineWidth = Math.max(6, z * 0.11);
    c.stroke();
    rr(c, x0 - pad, y0 - pad, w + pad * 2, h + pad * 2, radC);
    c.strokeStyle = bad ? '#D32F2F' : '#FFB300';
    c.lineWidth = Math.max(2.5, z * 0.045);
    c.stroke();
    c.restore();
  }

  function frame(scene, view, tMs) {
    var cam = view.camera(), temp, ci, ratio, p, src, anim, smokeAlive;
    if (!ctx) { return false; }
    lastScene = scene; lastView = view;
    xfRef = scene.xforms || null;
    temp = ensureCache(scene.game, view, cam); ci = cacheInfo; ratio = cam[2] / ci.z;
    p = view.toScreen(ci.ccx, ci.ccy); src = getSource(scene.game);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.drawImage(cache, p.x - ci.cssW / 2 * ratio, p.y - ci.cssH / 2 * ratio, ci.cssW * ratio, ci.cssH * ratio);
    // L1: 동적 오브젝트(역/장식), 활성 음악 건반 점프, 분기 화살표, 설치 팝
    drawNotes(ctx, src, view, cam[2], scene.fx);
    anim = drawSwitches(ctx, scene.game, src, view, cam[2], tMs);
    drawTrackPops(ctx, src, view, cam[2]);
    drawDynamicObjects(ctx, scene.game, src, view, cam[2], tMs);
    // L2: 기차, 증기 연기 풀, 손님/화물
    smokeAlive = drawTrains(ctx, scene, src, view, cam[2], tMs);
    drawRiders(ctx, scene, view, cam[2], tMs);
    // L3: 터널 상단 아치 + 출구 전조등 빔 예고 + 복선 대형역 중앙 아치 지붕
    drawTunnels(ctx, src, view, cam[2]);
    drawTunnelBeams(ctx, view, cam[2]);
    drawGrandStationTops(ctx, scene.game, view, cam[2]);
    // L4: 선택 기물 하이라이트 링, 자석 고리, 끌어잇기 프리뷰, 효과 파티클, 말풍선, 막힘/대기 표정
    if (scene.selectedStruct) { drawSelectedStruct(ctx, scene.game, scene.selectedStruct, view, cam[2], tMs, !!scene.selectedBad); }
    if (scene.showOpenEnds) { drawOpenEnds(ctx, scene.game, view, cam[2], scene.endDrag); }
    if (scene.endDrag) { drawEndPreview(ctx, scene.endDrag, view, cam[2], tMs); }
    drawFx(ctx, scene.fx, view, cam[2]);
    drawBubbles(ctx, scene.bubbles, view, cam[2]);
    drawThoughts(ctx, scene, view, cam[2], tMs);
    xfRef = null;
    return temp || anim || smokeAlive || !!scene.endDrag || !!scene.selectedStruct;
  }

  /* ---------- 공개: 미리보기 ---------- */
  function thumb(work, c, wPx, hPx) {
    var src = sourceFromWork(work || {}), z = Math.min(wPx / src.cols, hPx / src.rows), L, rg, i, it, items, ts = TS();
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
      if (it.t === 'tunnel') {
        if (ts && ts.drawObject) {
          objOpt.colorIndex = 0; objOpt.sway = 0; objOpt.phase = 0; objOpt.rot = it.r || 0; objOpt.themeIdx = null;
          ts.drawObject(c, 'tunnelTop', it.x * z, it.y * z, z, objOpt);
        } else {
          drawTunnel(c, (it.x + 0.5) * z, (it.y + 0.5) * z, z, isVertical(it));
        }
      }
    }
    c.restore(); c.restore();
  }

  root.TrainDraw = {
    init: init, resize: resize, frame: frame, invalidate: invalidate, thumb: thumb,
    drawVehicle: drawVehicle, drawTileGrid: drawTileGrid,
    onReady: function (fn) { onReadyCb = fn; hookSprites(); }
  };
})(typeof self !== 'undefined' ? self : this);
