/* sprites.js - 원목 브리오(BRIO) 동화 디오라마 그래픽 모듈
 * 역할: 오프라인 일러스트 에셋(잔디 타일, 디오라마 오브젝트, 톱다운 기차) 사전 로드/렌더링 및
 *       자작나무 원목 선로, 파스텔 무지개 7음 실로폰 건반, 말풍선 렌더링, 미로드 시 프로시저럴 폴백 제공.
 * 제약: ES5 UMD/IIFE, dpr <= 1.5, shadowBlur/filter API 미사용.
 *       셀 크기 버킷(24..96px) 기반 LRU 캐시로 줌 중 메모리 폭주 방지.
 * 전역: window.TrainSprites
 * 공개 API:
 *   NOTE_COLORS
 *   onReady(fn)
 *   getGrassTile(z)
 *   drawTrack(ctx, type, rot, px, py, z, opt)
 *   drawTrainCar(ctx, kind, len, wid, opt)
 *   drawObject(ctx, type, px, py, z, opt)
 *   drawThought(ctx, kind, sx, sy, z, phase)
 *   drawRider(ctx, kind, sx, sy, z, opt)
 *   clearCache()
 */
(function (root) {
  'use strict';

  var TAU = Math.PI * 2;
  var DPR_MAX = 1.5;
  var CACHE_MAX = 96;
  var RAIL_OFF = 0.16;
  var PAD_RATIO = 0.16;

  // 파스텔 무지개 7음 실로폰 색상표 (시안 2 브리오 원목 톤 조화)
  var NOTE_COLORS = [
    '#FF7B7B', // 0 도 (파스텔 코랄)
    '#FFA96B', // 1 레 (파스텔 살구)
    '#FFE066', // 2 미 (파스텔 옐로우)
    '#9CE06A', // 3 파 (파스텔 연두)
    '#6DD5FA', // 4 솔 (파스텔 스카이)
    '#6AA9FF', // 5 라 (파스텔 블루)
    '#B589F5'  // 6 시 (파스텔 라벤더)
  ];
  var NOTE_HIGHLIGHTS = [
    '#FFB8B8', '#FFD0AD', '#FFF0AD', '#C8F0A8', '#B5EAFC', '#AED0FF', '#D6BEFA'
  ];
  var NOTE_SHADES = [
    '#D95353', '#D97E3E', '#D4AE33', '#70B042', '#3FA6CE', '#447FD1', '#895DCA'
  ];

  // 폴백용 팔레트 (에셋 로딩 전 1프레임 대비)
  var ENGINE_PALETTES = [
    { bodyTop: '#FF7066', bodyMid: '#E53935', bodyBot: '#B71C1C', side: '#8E1414', cabTop: '#FFFDF5', cabBot: '#E8D5B0', band: '#FFD54F', chimney: '#D32F2F' },
    { bodyTop: '#64B5F6', bodyMid: '#1E88E5', bodyBot: '#1565C0', side: '#0D47A1', cabTop: '#FFFDF5', cabBot: '#E3D9C6', band: '#FFE082', chimney: '#37474F' },
    { bodyTop: '#FFFFFF', bodyMid: '#EEF3F7', bodyBot: '#C5D3DF', side: '#78909C', cabTop: '#FFFFFF', cabBot: '#DCE6EE', band: '#E53935', chimney: '#455A64' }
  ];
  var COACH_PALETTES = [
    { top: '#81D4FA', mid: '#4FC3F7', bot: '#29B6F6', side: '#0288D1', roofTop: '#FFFDF7', roofBot: '#E5DEC9', stripe: '#FFF59D' },
    { top: '#A5D6A7', mid: '#66BB6A', bot: '#43A047', side: '#2E7D32', roofTop: '#FFFDF7', roofBot: '#E5DEC9', stripe: '#FFE082' },
    { top: '#FFE082', mid: '#FFCA28', bot: '#FFA000', side: '#E65100', roofTop: '#FFFDF7', roofBot: '#E5DEC9', stripe: '#FFFFFF' },
    { top: '#FFAB91', mid: '#FF7043', bot: '#E64A19', side: '#BF360C', roofTop: '#FFFDF7', roofBot: '#E5DEC9', stripe: '#FFF9C4' }
  ];
  var HOUSE_PALETTES = [
    { roofLight: '#FF8A73', roofMid: '#E5483A', roofDark: '#B32E24', wall: '#F8ECD4', trim: '#D97A54' },
    { roofLight: '#7FC2F5', roofMid: '#3F86CF', roofDark: '#265B96', wall: '#FFF5DE', trim: '#C88D6B' },
    { roofLight: '#FFD573', roofMid: '#F0A930', roofDark: '#BF7B14', wall: '#F7EAD2', trim: '#B97A56' }
  ];
  var TREE_PALETTES = [
    ['#3F9A48', '#58B85A', '#A8E47E'],
    ['#3D8F6A', '#58B184', '#A6E8C0'],
    ['#5F9A3C', '#86C04E', '#D4EE8C']
  ];
  // 역/목적지 테마 4종: 0 빨강별, 1 파랑달, 2 노랑꽃, 3 초록나무
  var STATION_THEMES = [
    { name: 'star',   bg: '#E53935', hi: '#FF8A80', rim: '#B71C1C', fg: '#FFFDF0' },
    { name: 'moon',   bg: '#1E88E5', hi: '#81D4FA', rim: '#0D47A1', fg: '#FFFDF0' },
    { name: 'flower', bg: '#FBC02D', hi: '#FFF59D', rim: '#F57F17', fg: '#FFFDF5' },
    { name: 'tree',   bg: '#43A047', hi: '#A5D6A7', rim: '#1B5E20', fg: '#FFFDF5' }
  ];

  // ---- 오프라인 이미지 에셋 로더 & onReady ----
  var ASSET_SOURCES = {
    grass: 'assets/grass-tile.jpg',
    station: 'assets/obj-station.png',
    grandStation: 'assets/obj-station-grand.png',
    house: 'assets/obj-house.png',
    tree: 'assets/obj-tree.png',
    pond: 'assets/obj-pond.png',
    tunnel: 'assets/obj-tunnel.png',
    crate: 'assets/obj-crate.png',
    engine: 'assets/train-engine.png',
    express: 'assets/train-express.png',
    diesel: 'assets/train-diesel.png',
    coach: 'assets/train-coach.png',
    cargo: 'assets/train-cargo.png',
    rabbit: 'assets/ico-rabbit.png',
    bear: 'assets/ico-bear.png',
    luggage: 'assets/ico-luggage.png',
    turtle: 'assets/ico-turtle.png',
    star: 'assets/ico-star.png',
    music: 'assets/ico-music.png'
  };

  var assetImages = {};
  var assetReady = {};
  var readyCallbacks = [];
  var loadedCount = 0;

  function notifyReady(key) {
    var i;
    clearCache();
    for (i = 0; i < readyCallbacks.length; i++) {
      try {
        readyCallbacks[i](key);
      } catch (err) {
        // 콜백 오류가 다른 리스너 호출을 막지 않게 보호
      }
    }
  }

  function preloadAssets() {
    var keys, i, key;
    if (typeof Image === 'undefined' || typeof document === 'undefined') { return; }
    keys = Object.keys(ASSET_SOURCES);
    for (i = 0; i < keys.length; i++) {
      key = keys[i];
      (function (k, src) {
        var img = new Image();
        assetImages[k] = img;
        assetReady[k] = false;
        img.onload = function () {
          if (img.naturalWidth > 0 && img.naturalHeight > 0) {
            assetReady[k] = true;
            loadedCount++;
            notifyReady(k);
          }
        };
        img.onerror = function () {
          assetReady[k] = false;
        };
        img.src = src;
      })(key, ASSET_SOURCES[key]);
    }
  }

  function getLoadedAsset(key) {
    var img = assetImages[key];
    if (img && assetReady[key] && img.complete && img.naturalWidth > 0) {
      return img;
    }
    return null;
  }

  function onReady(fn) {
    if (typeof fn !== 'function') { return; }
    if (readyCallbacks.indexOf(fn) < 0) {
      readyCallbacks.push(fn);
    }
    if (loadedCount > 0) {
      try { fn('cached'); } catch (err) {}
    }
  }

  // ---- LRU 캐시 ----
  var cacheMap = {};
  var cacheOrder = [];

  function getDpr() {
    var r = (typeof window !== 'undefined' && window.devicePixelRatio) ? window.devicePixelRatio : 1;
    return Math.min(r || 1, DPR_MAX);
  }

  function getBucketZ(z) {
    var v = Math.round((z || 64) / 8) * 8;
    if (v < 24) { v = 24; }
    if (v > 96) { v = 96; }
    return v;
  }

  function cacheGet(key) {
    var val = cacheMap[key], idx;
    if (!val) { return null; }
    idx = cacheOrder.indexOf(key);
    if (idx >= 0 && idx < cacheOrder.length - 1) {
      cacheOrder.splice(idx, 1);
      cacheOrder.push(key);
    }
    return val;
  }

  function cacheSet(key, val) {
    var old;
    if (cacheMap[key]) {
      cacheMap[key] = val;
      cacheGet(key);
      return val;
    }
    while (cacheOrder.length >= CACHE_MAX) {
      old = cacheOrder.shift();
      delete cacheMap[old];
    }
    cacheMap[key] = val;
    cacheOrder.push(key);
    return val;
  }

  function clearCache() {
    cacheMap = {};
    cacheOrder = [];
  }

  function makeCanvas(w, h) {
    if (typeof document === 'undefined' || !document.createElement) { return null; }
    var c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(w));
    c.height = Math.max(1, Math.round(h));
    return c;
  }

  // ---- 도형/그라디언트 도우미 ----
  function rr(c, x, y, w, h, r) {
    var rad = Math.min(r, Math.abs(w) * 0.5, Math.abs(h) * 0.5);
    c.beginPath();
    c.moveTo(x + rad, y);
    c.lineTo(x + w - rad, y);
    c.arcTo(x + w, y, x + w, y + rad, rad);
    c.lineTo(x + w, y + h - rad);
    c.arcTo(x + w, y + h, x + w - rad, y + h, rad);
    c.lineTo(x + rad, y + h);
    c.arcTo(x, y + h, x, y + h - rad, rad);
    c.lineTo(x, y + rad);
    c.arcTo(x, y, x + rad, y, rad);
    c.closePath();
  }

  function circle(c, x, y, r, fill) {
    c.beginPath();
    c.arc(x, y, r, 0, TAU);
    c.fillStyle = fill;
    c.fill();
  }

  function ell(c, x, y, rx, ry, fill) {
    if (rx <= 0 || ry <= 0) { return; }
    c.save();
    c.translate(x, y);
    c.scale(1, ry / rx);
    c.beginPath();
    c.arc(0, 0, rx, 0, TAU);
    c.restore();
    c.fillStyle = fill;
    c.fill();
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

  function hash(a, b, s) {
    var h = (a * 374761393 + b * 668265263 + s * 2147483647) | 0;
    h = ((h ^ (h >>> 13)) * 1274126177) | 0;
    h = h ^ (h >>> 16);
    return (h >>> 0) / 4294967296;
  }

  function normRot(rot) {
    var r = Math.round(rot || 0) % 4;
    return r < 0 ? r + 4 : r;
  }

  // ---- 1. 잔디 타일 (grass-tile.jpg 우선, 미로드 시 파스텔 잔디 폴백) ----
  function drawClover(c, x, y, r, col) {
    var a, lx, ly;
    c.fillStyle = col;
    for (a = 0; a < 3; a++) {
      lx = x + Math.cos(a * TAU / 3 - 0.5) * r * 0.85;
      ly = y + Math.sin(a * TAU / 3 - 0.5) * r * 0.85;
      c.beginPath();
      c.arc(lx, ly, r * 0.72, 0, TAU);
      c.fill();
    }
  }

  function drawWildflower(c, x, y, r, petalCol) {
    var i;
    c.fillStyle = petalCol;
    for (i = 0; i < 5; i++) {
      c.beginPath();
      c.arc(x + Math.cos(i * TAU / 5) * r, y + Math.sin(i * TAU / 5) * r, r * 0.65, 0, TAU);
      c.fill();
    }
    circle(c, x, y, r * 0.6, '#FFD95A');
  }

  function getGrassTile(z) {
    var bz = getBucketZ(z);
    var grassImg = getLoadedAsset('grass');
    var key = 'grass:' + bz + ':' + (grassImg ? 'img' : 'fb');
    var cached = cacheGet(key);
    if (cached) { return cached; }

    var size = grassImg ? Math.max(160, Math.min(320, Math.round(bz * 3.2))) : Math.max(96, Math.min(256, bz * 2));
    var cv = makeCanvas(size, size);
    if (!cv) { return null; }
    var c = cv.getContext('2d');

    if (grassImg) {
      c.imageSmoothingEnabled = true;
      c.drawImage(grassImg, 0, 0, size, size);
      // 수채화 잔디 위에 살짝 따뜻한 햇살 톤 보정
      c.fillStyle = 'rgba(248, 252, 232, 0.06)';
      c.fillRect(0, 0, size, size);
      return cacheSet(key, cv);
    }

    var i, wx, wy, ox, oy, r, petalCols = ['#FFFDF5', '#FFE57F', '#FFB5C8'];
    c.fillStyle = '#B7DE9A';
    c.fillRect(0, 0, size, size);

    for (i = 0; i < 5; i++) {
      wx = hash(i, bz, 1) * size;
      wy = hash(i, bz, 2) * size;
      r = size * (0.24 + hash(i, bz, 3) * 0.16);
      var light = i % 2 === 0;
      for (ox = -size; ox <= size; ox += size) {
        for (oy = -size; oy <= size; oy += size) {
          c.fillStyle = rad(c, wx + ox, wy + oy, r, light
            ? [[0, 'rgba(216, 242, 184, 0.34)'], [1, 'rgba(216, 242, 184, 0)']]
            : [[0, 'rgba(146, 200, 118, 0.25)'], [1, 'rgba(146, 200, 118, 0)']]);
          c.fillRect(0, 0, size, size);
        }
      }
    }

    for (i = 0; i < 8; i++) {
      wx = hash(i, 11, bz) * size;
      wy = hash(i, 22, bz) * size;
      r = Math.max(1.8, size * 0.02);
      for (ox = -size; ox <= size; ox += size) {
        for (oy = -size; oy <= size; oy += size) {
          if (wx + ox > -10 && wx + ox < size + 10 && wy + oy > -10 && wy + oy < size + 10) {
            drawClover(c, wx + ox, wy + oy, r, i % 2 ? 'rgba(122, 182, 96, 0.45)' : 'rgba(195, 235, 160, 0.5)');
          }
        }
      }
    }

    for (i = 0; i < 4; i++) {
      wx = (0.12 + hash(i, 33, bz) * 0.76) * size;
      wy = (0.12 + hash(i, 44, bz) * 0.76) * size;
      r = Math.max(1.4, size * 0.015);
      drawWildflower(c, wx, wy, r, petalCols[i % petalCols.length]);
    }

    return cacheSet(key, cv);
  }

  // ---- 2. 따뜻한 자작나무 원목 선로 + 파스텔 무지개 실로폰 건반 ----
  function traceStraightPath(c, S, rot, off) {
    if (rot % 2 === 0) {
      c.moveTo(-S * 0.52, off * S);
      c.lineTo(S * 0.52, off * S);
    } else {
      c.moveTo(-off * S, -S * 0.52);
      c.lineTo(-off * S, S * 0.52);
    }
  }

  function curveParams(S, rot) {
    if (rot === 0) { return { cx: S * 0.5, cy: -S * 0.5, a0: Math.PI * 0.5, a1: Math.PI }; }
    if (rot === 1) { return { cx: S * 0.5, cy: S * 0.5, a0: Math.PI, a1: Math.PI * 1.5 }; }
    if (rot === 2) { return { cx: -S * 0.5, cy: S * 0.5, a0: Math.PI * 1.5, a1: TAU }; }
    return { cx: -S * 0.5, cy: -S * 0.5, a0: 0, a1: Math.PI * 0.5 };
  }

  function traceCurvePath(c, S, rot, off) {
    var p = curveParams(S, rot);
    var r = S * 0.5 + off * S;
    if (r <= 1) { return; }
    c.arc(p.cx, p.cy, r, p.a0, p.a1, false);
  }

  function strokeTrackSegments(c, S, segs, width, color, dx, dy, dash) {
    var i, seg;
    c.save();
    c.translate(dx || 0, dy || 0);
    c.lineWidth = width;
    c.strokeStyle = color;
    c.lineCap = 'butt';
    c.lineJoin = 'round';
    if (dash) {
      c.setLineDash([dash * 0.44, dash * 0.56]);
      c.lineDashOffset = -dash * 0.22;
    }
    c.beginPath();
    for (i = 0; i < segs.length; i++) {
      seg = segs[i];
      if (seg.k === 's') { traceStraightPath(c, S, seg.r, seg.off || 0); }
      else { traceCurvePath(c, S, seg.r, seg.off || 0); }
    }
    c.stroke();
    c.restore();
  }

  function drawWoodBed(c, S, baseSegs) {
    var per = S * 0.145;
    // 부드러운 펠트 잔디 접지 그림자 (이중 소프트 레이어, blur 미사용)
    strokeTrackSegments(c, S, baseSegs, S * 0.67, 'rgba(34, 62, 32, 0.13)', S * 0.038, S * 0.056);
    strokeTrackSegments(c, S, baseSegs, S * 0.62, 'rgba(34, 62, 32, 0.19)', S * 0.022, S * 0.036);
    // 따뜻한 자작나무 원목 홈판 측면 음영 + 기본면 + 밝은 상면 (#E2C194 ~ #F3DEC0)
    strokeTrackSegments(c, S, baseSegs, S * 0.60, '#C49A64', S * 0.010, S * 0.016);
    strokeTrackSegments(c, S, baseSegs, S * 0.57, '#E2C194', 0, 0);
    strokeTrackSegments(c, S, baseSegs, S * 0.51, '#F3DEC0', -S * 0.008, -S * 0.009);
    // 미세 나뭇결 홈선 및 상단 은은한 림 하이라이트
    strokeTrackSegments(c, S, baseSegs, Math.max(1, S * 0.022), 'rgba(186, 142, 88, 0.24)', 0, 0);
    strokeTrackSegments(c, S, baseSegs, Math.max(1, S * 0.014), 'rgba(255, 250, 240, 0.44)', -S * 0.012, -S * 0.012);
    // 도톰한 자작나무 침목
    strokeTrackSegments(c, S, baseSegs, S * 0.48, 'rgba(72, 46, 20, 0.20)', S * 0.014, S * 0.02, per);
    strokeTrackSegments(c, S, baseSegs, S * 0.48, '#BA8E5A', 0, 0, per);
    strokeTrackSegments(c, S, baseSegs, S * 0.46, '#E4C496', -S * 0.008, -S * 0.01, per);
    strokeTrackSegments(c, S, baseSegs, S * 0.40, '#F1DAB6', -S * 0.011, -S * 0.013, per);
  }

  function drawMetalRails(c, S, baseSegs, alpha) {
    var i, o, segs = [], k = S / 86;
    c.save();
    if (typeof alpha === 'number' && alpha < 1) { c.globalAlpha *= alpha; }
    for (o = -1; o <= 1; o += 2) {
      segs.length = 0;
      for (i = 0; i < baseSegs.length; i++) {
        segs.push({ k: baseSegs[i].k, r: baseSegs[i].r, off: o * RAIL_OFF });
      }
      // 원목 홈에 박힌 은은한 광택 금속 레일
      strokeTrackSegments(c, S, segs, 6.4 * k, 'rgba(40, 54, 64, 0.24)', 1.3 * k, 1.8 * k);
      strokeTrackSegments(c, S, segs, 5.6 * k, '#78909C', 0, 0);
      strokeTrackSegments(c, S, segs, 3.8 * k, '#CFD8DC', -0.5 * k, -0.6 * k);
      strokeTrackSegments(c, S, segs, 1.6 * k, '#F8FBFD', -0.9 * k, -1.1 * k);
    }
    c.restore();
  }

  function segmentsForSwitch(state) {
    if (state === 1) { return [{ k: 'c', r: 3 }, { k: 'c', r: 1 }]; }
    if (state === 2) { return [{ k: 'c', r: 0 }, { k: 'c', r: 2 }]; }
    return [{ k: 's', r: 0 }, { k: 's', r: 1 }];
  }

  function drawSwitchGuideGlow(c, S, baseSegs) {
    strokeTrackSegments(c, S, baseSegs, S * 0.28, 'rgba(56, 224, 160, 0.30)', 0, 0);
    strokeTrackSegments(c, S, baseSegs, S * 0.14, 'rgba(34, 197, 118, 0.78)', 0, 0);
    strokeTrackSegments(c, S, baseSegs, S * 0.055, 'rgba(220, 255, 240, 0.88)', 0, 0);
  }

  function drawSwitchKnob(c, S, state) {
    var kr = Math.max(4, S * 0.115);
    var ang = state === 1 ? -Math.PI * 0.25 : (state === 2 ? Math.PI * 0.25 : 0);
    circle(c, kr * 0.14, kr * 0.22, kr * 1.04, 'rgba(28, 44, 30, 0.30)');
    circle(c, 0, 0, kr * 1.02, '#7D5128');
    circle(c, 0, 0, kr * 0.88, rad(c, -kr * 0.28, -kr * 0.30, kr * 1.15, [[0, '#F7E2BC'], [0.6, '#DFB377'], [1, '#B37D42']]));
    c.beginPath();
    c.arc(0, 0, kr * 0.86, 0, TAU);
    c.lineWidth = Math.max(1.1, kr * 0.14);
    c.strokeStyle = 'rgba(255, 250, 238, 0.78)';
    c.stroke();
    c.save();
    c.rotate(ang);
    c.fillStyle = '#1E9E63';
    rr(c, -kr * 0.50, -kr * 0.17, kr * 1.0, kr * 0.34, kr * 0.17);
    c.fill();
    c.fillStyle = '#E8FFF3';
    rr(c, -kr * 0.38, -kr * 0.08, kr * 0.76, kr * 0.16, kr * 0.08);
    c.fill();
    c.restore();
  }

  function drawXylophoneBar(c, S, rot, noteIdx, pulse) {
    var n = ((noteIdx || 0) % 7 + 7) % 7;
    var p = Math.max(0, Math.min(1, pulse || 0));
    var col = NOTE_COLORS[n];
    var hi = NOTE_HIGHLIGHTS[n];
    var sh = NOTE_SHADES[n];
    var bw = S * 0.245;
    var bh = S * 0.63;
    var sc = 1 + p * 0.22;

    c.save();
    if (rot % 2 === 1) { c.rotate(Math.PI * 0.5); }
    c.scale(sc, sc);

    if (p > 0.01) {
      rr(c, -bw * 0.72, -bh * 0.56, bw * 1.44, bh * 1.12, bw * 0.52);
      c.fillStyle = 'rgba(255, 250, 210, ' + (0.48 * p).toFixed(3) + ')';
      c.fill();
    }

    // 건반 바닥 접지 그림자
    rr(c, -bw * 0.5 + S * 0.025, -bh * 0.5 + S * 0.035, bw, bh, bw * 0.45);
    c.fillStyle = 'rgba(42, 34, 24, 0.24)';
    c.fill();

    // 파스텔 무지개 둥근 원목 건반
    rr(c, -bw * 0.5, -bh * 0.5, bw, bh, bw * 0.45);
    c.fillStyle = lin(c, -bw * 0.5, -bh * 0.5, bw * 0.5, bh * 0.5, [
      [0, hi], [0.42, col], [1, sh]
    ]);
    c.fill();
    c.lineWidth = Math.max(1, S * 0.018);
    c.strokeStyle = 'rgba(255, 255, 255, 0.72)';
    c.stroke();

    if (p > 0.01) {
      rr(c, -bw * 0.5, -bh * 0.5, bw, bh, bw * 0.45);
      c.fillStyle = 'rgba(255, 255, 255, ' + (0.38 * p).toFixed(3) + ')';
      c.fill();
    }

    // 상단 광택 하이라이트 띠
    rr(c, -bw * 0.24, -bh * 0.4, bw * 0.22, bh * 0.8, bw * 0.11);
    c.fillStyle = 'rgba(255, 255, 255, 0.52)';
    c.fill();

    // 위아래 둥근 황동/은색 리벳 핀 2개
    var pinY = bh * 0.34, pinR = Math.max(1.6, S * 0.038), j, py;
    for (j = -1; j <= 1; j += 2) {
      py = j * pinY;
      circle(c, S * 0.008, py + S * 0.01, pinR, 'rgba(30, 35, 40, 0.26)');
      circle(c, 0, py, pinR, '#E6D6B8');
      circle(c, -pinR * 0.22, py - pinR * 0.22, pinR * 0.55, '#FFFDF7');
    }
    c.restore();
  }

  function renderTrackCanvas(type, rot, bz, swState, noteIdx) {
    var dpr = getDpr();
    var pad = Math.ceil(bz * PAD_RATIO);
    var cssSize = bz + pad * 2;
    var cv = makeCanvas(cssSize * dpr, cssSize * dpr);
    if (!cv) { return null; }
    var c = cv.getContext('2d');
    var cx = cssSize * 0.5;
    c.setTransform(dpr, 0, 0, dpr, 0, 0);
    c.translate(cx, cx);

    var baseSegs, i;
    if (type === 'straight' || type === 'mu' || type === 'tunnel') {
      baseSegs = [{ k: 's', r: rot }];
      drawWoodBed(c, bz, baseSegs);
      drawMetalRails(c, bz, baseSegs, 1);
      if (type === 'mu' && noteIdx >= 0) {
        drawXylophoneBar(c, bz, rot, noteIdx, 0);
      }
    } else if (type === 'curve') {
      baseSegs = [{ k: 'c', r: rot }];
      drawWoodBed(c, bz, baseSegs);
      drawMetalRails(c, bz, baseSegs, 1);
    } else if (type === 'cross') {
      baseSegs = [{ k: 's', r: 0 }, { k: 's', r: 1 }];
      drawWoodBed(c, bz, baseSegs);
      drawMetalRails(c, bz, baseSegs, 1);
    } else if (type === 'switch') {
      baseSegs = [{ k: 's', r: 0 }, { k: 's', r: 1 }];
      drawWoodBed(c, bz, baseSegs);
      for (i = 0; i < 3; i++) {
        if (i !== swState) {
          drawMetalRails(c, bz, segmentsForSwitch(i), 0.24);
        }
      }
      drawSwitchGuideGlow(c, bz, segmentsForSwitch(swState));
      drawMetalRails(c, bz, segmentsForSwitch(swState), 1);
      drawSwitchKnob(c, bz, swState);
    }
    return { cv: cv, pad: pad, bz: bz };
  }

  function drawTrack(ctx, type, rot, px, py, z, opt) {
    if (!ctx || z <= 0) { return; }
    opt = opt || {};
    var r = normRot(rot);
    var bz = getBucketZ(z);
    var swState = type === 'switch' ? (((opt.switchState || 0) % 3 + 3) % 3) : 0;
    var noteIdx = typeof opt.noteIndex === 'number' ? ((opt.noteIndex % 7) + 7) % 7 : 0;
    var pulse = typeof opt.pulse === 'number' ? opt.pulse : 0;
    var alpha = typeof opt.alpha === 'number' ? opt.alpha : 1;

    var cacheNote = type === 'mu' ? (pulse > 0.01 ? -1 : noteIdx) : 0;
    var key = 'trk:' + type + ':' + r + ':' + bz + ':' + swState + ':' + cacheNote;
    var entry = cacheGet(key);
    if (!entry) {
      entry = renderTrackCanvas(type, r, bz, swState, cacheNote);
      if (entry) { cacheSet(key, entry); }
    }
    if (!entry) { return; }

    var scale = z / entry.bz;
    var padPx = entry.pad * scale;
    ctx.save();
    if (alpha < 1) { ctx.globalAlpha *= Math.max(0, alpha); }
    ctx.drawImage(entry.cv, px - padPx, py - padPx, z + padPx * 2, z + padPx * 2);
    if (type === 'mu' && pulse > 0.01) {
      ctx.translate(px + z * 0.5, py + z * 0.5);
      drawXylophoneBar(ctx, z, r, noteIdx, pulse);
    }
    ctx.restore();
  }

  // ---- 3. 톱다운 원목 기차 (train-*.png 우선 + 스프링 바운스, 미로드 시 폴백) ----
  function normalizeTrainKind(kind) {
    if (kind === 'coach' || kind === 'car1') { return 'coach'; }
    if (kind === 'cargo' || kind === 'car2') { return 'cargo'; }
    return 'engine';
  }

  function resolveEngineAssetKey(kind, opt) {
    var st = (opt && opt.style) ? opt.style : kind;
    if (st === 'express' || st === 'fast') { return 'express'; }
    if (st === 'diesel') { return 'diesel'; }
    return 'engine';
  }

  function defaultColorForKind(kind, colorIndex, opt) {
    if (typeof colorIndex === 'number') { return Math.abs(Math.floor(colorIndex)); }
    var st = (opt && opt.style) ? opt.style : kind;
    if (st === 'diesel') { return 2; }
    if (st === 'express' || st === 'fast') { return 1; }
    if (kind === 'car2') { return 2; }
    return 0;
  }

  function drawCouplers(c, hl) {
    var r = 3.2;
    c.fillStyle = '#455A64';
    c.fillRect(-hl - 5, -2, 6, 4);
    c.fillRect(hl - 1, -2, 6, 4);
    circle(c, -hl - 5, 0, r, '#78909C');
    circle(c, hl + 5, 0, r, '#78909C');
    circle(c, -hl - 5.5, -0.8, r * 0.45, '#ECEFF1');
    circle(c, hl + 4.5, -0.8, r * 0.45, '#ECEFF1');
  }

  function paintEngineBody(c, hl, hw, pal) {
    rr(c, -hl, -hw, hl * 2, hw * 2, 10);
    c.fillStyle = pal.side;
    c.fill();
    rr(c, -hl - 1, -hw - 1.5, hl * 2 - 1, hw * 2 - 2, 10);
    c.fillStyle = lin(c, 0, -hw, 0, hw, [[0, pal.bodyTop], [0.45, pal.bodyMid], [1, pal.bodyBot]]);
    c.fill();

    rr(c, -3, -hw * 0.78, hl + 1, hw * 1.56, hw * 0.72);
    c.fillStyle = lin(c, 0, -hw * 0.78, 0, hw * 0.78, [[0, pal.bodyTop], [0.45, pal.bodyMid], [1, pal.bodyBot]]);
    c.fill();
    c.fillStyle = pal.band;
    c.fillRect(6, -hw * 0.76, 3.2, hw * 1.52);
    c.fillRect(18, -hw * 0.72, 2.8, hw * 1.44);

    rr(c, -hl + 1, -hw * 0.94, hl * 0.86, hw * 1.88, 7);
    c.fillStyle = pal.side;
    c.fill();
    rr(c, -hl + 1, -hw * 0.98, hl * 0.82, hw * 1.8, 7);
    c.fillStyle = lin(c, 0, -hw, 0, hw, [[0, pal.cabTop], [1, pal.cabBot]]);
    c.fill();

    circle(c, hl * 0.58, 1.2, 6.6, 'rgba(20, 30, 40, 0.3)');
    circle(c, hl * 0.56, 0, 6.5, pal.chimney);
    circle(c, hl * 0.56, 0, 4.3, '#263238');
    circle(c, hl * 0.14, 0, 4.2, pal.band);
    circle(c, hl - 1.5, 0, 3.6, '#FFE066');
  }

  function paintCoachBody(c, hl, hw, pal) {
    rr(c, -hl, -hw, hl * 2, hw * 2, 9);
    c.fillStyle = pal.side;
    c.fill();
    rr(c, -hl - 1, -hw - 1.5, hl * 2 - 1, hw * 2 - 2, 9);
    c.fillStyle = lin(c, 0, -hw, 0, hw, [[0, pal.top], [0.5, pal.mid], [1, pal.bot]]);
    c.fill();

    c.fillStyle = pal.stripe;
    c.fillRect(-hl + 4, -hw * 0.8, hl * 2 - 8, hw * 1.6);

    rr(c, -hl + 3, -hw * 0.72, hl * 2 - 6, hw * 1.44, 7);
    c.fillStyle = lin(c, 0, -hw * 0.72, 0, hw * 0.72, [[0, pal.roofTop], [1, pal.roofBot]]);
    c.fill();
  }

  function paintCargoBody(c, hl, hw, ci) {
    rr(c, -hl, -hw, hl * 2, hw * 2, 7);
    c.fillStyle = '#8D6138';
    c.fill();
    rr(c, -hl - 1, -hw - 1.5, hl * 2 - 1, hw * 2 - 2, 7);
    c.fillStyle = lin(c, 0, -hw, 0, hw, [[0, '#E9CFA0'], [1, '#C99E67']]);
    c.fill();

    rr(c, -hl + 4, -hw + 4, hl * 2 - 8, hw * 2 - 8, 4);
    c.fillStyle = '#A67A4B';
    c.fill();

    var blockCols = [
      ['#FF7043', '#4FC3F7', '#FFD54F'],
      ['#81C784', '#FFB74D', '#BA68C8'],
      ['#E57373', '#64B5F6', '#AED581']
    ][ci % 3];
    rr(c, -hl + 7, -hw + 6, (hl * 2 - 18) * 0.48, hw - 7, 3);
    c.fillStyle = blockCols[0]; c.fill();
    rr(c, 2, -hw + 6, (hl * 2 - 18) * 0.48, hw - 7, 3);
    c.fillStyle = blockCols[1]; c.fill();
    rr(c, -hl * 0.42, 1, hl * 0.84, hw - 7, 3);
    c.fillStyle = blockCols[2]; c.fill();
  }

  function renderTrainBodyCanvas(normKind, ci, bw, bh) {
    var dpr = getDpr();
    var pad = 12;
    var w = bw + pad * 2, h = bh + pad * 2;
    var cv = makeCanvas(w * dpr, h * dpr);
    if (!cv) { return null; }
    var c = cv.getContext('2d');
    c.setTransform(dpr, 0, 0, dpr, 0, 0);
    c.translate(w * 0.5, h * 0.5);

    var hl = bw * 0.5, hw = bh * 0.5;
    rr(c, -hl + 2.5, -hw + 3.5, bw, bh, 10);
    c.fillStyle = 'rgba(24, 48, 30, 0.28)';
    c.fill();

    drawCouplers(c, hl);

    if (normKind === 'engine') {
      paintEngineBody(c, hl, hw, ENGINE_PALETTES[ci % ENGINE_PALETTES.length]);
    } else if (normKind === 'coach') {
      paintCoachBody(c, hl, hw, COACH_PALETTES[ci % COACH_PALETTES.length]);
    } else {
      paintCargoBody(c, hl, hw, ci);
    }
    return { cv: cv, w: w, h: h, bw: bw, bh: bh };
  }

  function drawAnimatedWheelsAndRods(c, hl, hw, wheelPhase, isEngine) {
    var wx = [-hl * 0.58, 0, hl * 0.55];
    var count = isEngine ? 3 : 2;
    var positions = isEngine ? wx : [-hl * 0.55, hl * 0.55];
    var rodOffX = Math.cos(wheelPhase) * 2.4;
    var rodOffY = Math.sin(wheelPhase) * 1.1;
    var side, i, x, y;

    for (side = -1; side <= 1; side += 2) {
      y = side * (hw + 0.5);
      c.fillStyle = '#263238';
      for (i = 0; i < count; i++) {
        x = positions[i];
        rr(c, x - 5.2, y - 2.4, 10.4, 4.8, 2);
        c.fill();
      }
      if (isEngine) {
        c.strokeStyle = '#ECEFF1';
        c.lineWidth = 2.2;
        c.lineCap = 'round';
        c.beginPath();
        c.moveTo(positions[0] + rodOffX, y + side * (1.2 + rodOffY * 0.4));
        c.lineTo(positions[2] + rodOffX, y + side * (1.2 + rodOffY * 0.4));
        c.stroke();
      }
    }
  }

  function drawTrainCar(ctx, kind, len, wid, opt) {
    if (!ctx || len <= 0 || wid <= 0) { return; }
    opt = opt || {};
    var normKind = normalizeTrainKind(kind);
    var assetKey = normKind === 'engine' ? resolveEngineAssetKey(kind, opt) : normKind;
    var bounce = typeof opt.bounce === 'number' ? opt.bounce : 0;
    var bSy = 1 + bounce * 0.05;
    var bSx = 1 / bSy;

    var img = getLoadedAsset(assetKey);
    if (img) {
      var aspect = img.naturalWidth / img.naturalHeight;
      var dw = len * (normKind === 'engine' ? 1.22 : 1.20);
      var dh = dw / aspect;
      if (dh > wid * 1.32) {
        dh = wid * 1.32;
        dw = dh * aspect;
      }

      ctx.save();
      // 선로 위 부드러운 접촉 그림자
      rr(ctx, -dw * 0.44 + wid * 0.06, -dh * 0.36 + wid * 0.11, dw * 0.88, dh * 0.74, dh * 0.24);
      ctx.fillStyle = 'rgba(22, 46, 28, 0.26)';
      ctx.fill();

      // 스프링 바운스 적용 후 고해상도 원목 기차 이미지 렌더
      ctx.translate(0, -Math.abs(bounce) * wid * 0.04);
      ctx.scale(bSx, bSy);
      ctx.drawImage(img, -dw * 0.5, -dh * 0.5, dw, dh);
      ctx.restore();
      return;
    }

    // 미로드 시 폴백 렌더링
    var ci = defaultColorForKind(kind, opt.colorIndex, opt);
    var wheelPhase = typeof opt.wheelPhase === 'number' ? opt.wheelPhase : 0;
    var bw = Math.max(24, Math.min(96, Math.round(len / 8) * 8));
    var bh = Math.max(16, Math.min(72, Math.round(wid / 4) * 4));
    var key = 'car:' + normKind + ':' + ci + ':' + bw + ':' + bh;
    var entry = cacheGet(key);
    if (!entry) {
      entry = renderTrainBodyCanvas(normKind, ci, bw, bh);
      if (entry) { cacheSet(key, entry); }
    }
    if (!entry) { return; }

    var sx = len / entry.bw;
    var sy = wid / entry.bh;
    ctx.save();
    ctx.translate(0, -Math.abs(bounce) * wid * 0.04);
    ctx.scale(sx * bSx, sy * bSy);
    drawAnimatedWheelsAndRods(ctx, entry.bw * 0.5, entry.bh * 0.5, wheelPhase, normKind === 'engine');
    ctx.drawImage(entry.cv, -entry.w * 0.5, -entry.h * 0.5, entry.w, entry.h);
    ctx.restore();
  }

  // ---- 역 테마 심볼 / 배지 (0 빨강별, 1 파랑달, 2 노랑꽃, 3 초록나무) ----
  function getStationTheme(themeIdx) {
    var idx = ((Math.floor(themeIdx || 0) % 4) + 4) % 4;
    return STATION_THEMES[idx];
  }

  function drawThemeSymbol(c, themeIdx, cx, cy, r) {
    var idx = ((Math.floor(themeIdx || 0) % 4) + 4) % 4;
    var th = STATION_THEMES[idx];
    var i, a, rad, px, py;
    c.save();
    if (idx === 0) {
      // 빨강별 (크림/골드 별 심볼)
      c.beginPath();
      for (i = 0; i < 10; i++) {
        a = -Math.PI * 0.5 + (i * Math.PI) / 5;
        rad = (i % 2 === 0) ? r * 0.88 : r * 0.42;
        px = cx + Math.cos(a) * rad;
        py = cy + Math.sin(a) * rad;
        if (i === 0) { c.moveTo(px, py); } else { c.lineTo(px, py); }
      }
      c.closePath();
      c.fillStyle = th.fg;
      c.fill();
    } else if (idx === 1) {
      // 파랑달 (선명한 초승달 심볼 — destination-out 없이 두 원호로 안전하게 그림)
      var a0 = -Math.PI * 0.42, a1 = Math.PI * 0.56;
      c.beginPath();
      c.arc(cx - r * 0.04, cy, r * 0.78, a0, a1, true);
      c.quadraticCurveTo(cx - r * 0.24, cy + r * 0.14, cx + Math.cos(a0) * r * 0.78 - r * 0.04, cy + Math.sin(a0) * r * 0.78);
      c.closePath();
      c.fillStyle = th.fg;
      c.fill();
    } else if (idx === 2) {
      // 노랑꽃 (5잎 꽃 + 주황 꽃술)
      c.fillStyle = th.fg;
      for (i = 0; i < 5; i++) {
        a = -Math.PI * 0.5 + (i * TAU) / 5;
        c.beginPath();
        c.arc(cx + Math.cos(a) * r * 0.42, cy + Math.sin(a) * r * 0.42, r * 0.34, 0, TAU);
        c.fill();
      }
      circle(c, cx, cy, r * 0.28, '#FF7043');
    } else {
      // 초록나무 (둥근 수관 + 작은 기둥)
      c.fillStyle = '#FFE0B2';
      c.fillRect(cx - r * 0.14, cy + r * 0.22, r * 0.28, r * 0.50);
      circle(c, cx - r * 0.26, cy + r * 0.06, r * 0.36, th.fg);
      circle(c, cx + r * 0.26, cy + r * 0.06, r * 0.36, th.fg);
      circle(c, cx, cy - r * 0.22, r * 0.44, th.fg);
    }
    c.restore();
  }

  function drawStationRoofSign(ctx, type, cx, cy, dw, dh, z, isVert, opt) {
    if (!opt || opt.themeIdx == null) { return; }
    var th = getStationTheme(opt.themeIdx);
    var isGrand = type === 'grandStation' || type === 'grandStationTop';
    var sw = isVert ? dw * (isGrand ? 0.52 : 0.76) : dw * (isGrand ? 0.36 : 0.40);
    var sh = isVert ? dh * (isGrand ? 0.22 : 0.23) : dh * (isGrand ? 0.30 : 0.40);
    var bx = cx;
    var by = isGrand ? cy : (isVert ? cy : (cy - dh * 0.08));
    var pad = Math.max(2, Math.min(sw, sh) * 0.12);
    var radOut = Math.max(4, sh * 0.26);
    var radIn = Math.max(3, radOut - pad * 0.5);
    var pinR = Math.max(1.4, pad * 0.36);

    ctx.save();
    // 지붕 위 원목 간판 접지 그림자
    rr(ctx, bx - sw * 0.5 + z * 0.02, by - sh * 0.5 + z * 0.035, sw, sh, radOut);
    ctx.fillStyle = 'rgba(28, 22, 16, 0.34)';
    ctx.fill();

    // 원목 나무 테두리 액자
    rr(ctx, bx - sw * 0.5, by - sh * 0.5, sw, sh, radOut);
    ctx.fillStyle = lin(ctx, bx, by - sh * 0.5, bx, by + sh * 0.5, [[0, '#E8C58E'], [0.5, '#C48F52'], [1, '#8D5B2B']]);
    ctx.fill();
    ctx.lineWidth = Math.max(1.2, z * 0.018);
    ctx.strokeStyle = '#6E441F';
    ctx.stroke();

    // 에나멜 역 테마 색상판
    rr(ctx, bx - sw * 0.5 + pad, by - sh * 0.5 + pad, sw - pad * 2, sh - pad * 2, radIn);
    ctx.fillStyle = lin(ctx, bx, by - sh * 0.5 + pad, bx, by + sh * 0.5 - pad, [[0, th.hi], [0.38, th.bg], [1, th.rim]]);
    ctx.fill();
    ctx.lineWidth = Math.max(1, z * 0.014);
    ctx.strokeStyle = '#FFFDF5';
    ctx.stroke();

    // 상단 에나멜 광택 하이라이트
    rr(ctx, bx - sw * 0.5 + pad * 1.4, by - sh * 0.5 + pad * 1.25, sw - pad * 2.8, (sh - pad * 2) * 0.28, radIn * 0.5);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.30)';
    ctx.fill();

    // 양옆 작은 황동 못 디테일
    circle(ctx, bx - sw * 0.5 + pad * 0.55, by, pinR, '#FFE082');
    circle(ctx, bx + sw * 0.5 - pad * 0.55, by, pinR, '#FFE082');

    // 큼직한 흰 역 심볼 (★/☾/✿/♣)
    drawThemeSymbol(ctx, opt.themeIdx, bx, by, Math.min(sw * 0.33, sh * 0.44));
    ctx.restore();
  }

  // ---- 4. 디오라마 오브젝트 (obj-*.png 우선, 세로역/복선대형역/터널은 전용 프로시저럴 렌더링) ----
  function renderStationCanvas(bz, rot) {
    var isVert = (normRot(rot) % 2) === 1;
    var dpr = getDpr(), dw = bz * (isVert ? 0.90 : 1.96), dh = bz * (isVert ? 1.96 : 0.88), pad = Math.ceil(bz * 0.20);
    var w = dw + pad * 2, h = dh + pad * 2;
    var cv = makeCanvas(w * dpr, h * dpr);
    if (!cv) { return null; }
    var c = cv.getContext('2d'), k = bz / 86;
    c.setTransform(dpr, 0, 0, dpr, 0, 0);
    c.translate(w * 0.5, h * 0.5);

    if (isVert) {
      var pw = dw * 0.92, ph = dh * 0.94, pl = -pw * 0.5, pt = -ph * 0.5;
      var rw = pw * 0.72, rh = ph * 0.68, rl = -rw * 0.5 + 1 * k, rt = -rh * 0.5;
      // 접지 그림자
      rr(c, pl + 4 * k, pt + 5 * k, pw, ph, 10 * k);
      c.fillStyle = 'rgba(25, 58, 34, 0.26)'; c.fill();
      // 세로 원목 승강장 바닥
      rr(c, pl, pt, pw, ph, 9 * k);
      c.fillStyle = lin(c, pl, 0, pl + pw, 0, [[0, '#F5E4C3'], [0.6, '#E5C694'], [1, '#C99F65']]); c.fill();
      c.strokeStyle = '#9D7342'; c.lineWidth = 1.4 * k; c.stroke();
      // 승강장 노란 안전선 (오른쪽 선로 쪽)
      c.fillStyle = '#F4C542';
      c.fillRect(pl + pw - 7 * k, pt + 10 * k, 3 * k, ph - 20 * k);
      // 위·아래 벤치 & 가로등
      rr(c, -12 * k, pt + 10 * k, 24 * k, 7 * k, 2 * k); c.fillStyle = '#D85A4A'; c.fill();
      rr(c, -12 * k, pt + ph - 17 * k, 24 * k, 7 * k, 2 * k); c.fillStyle = '#4B8ED4'; c.fill();
      circle(c, pl + 10 * k, pt + 12 * k, 4 * k, '#FFF3B0');
      circle(c, pl + 10 * k, pt + ph - 12 * k, 4 * k, '#FFF3B0');
      // 세로 박공 지붕 그림자 & 본체
      rr(c, rl + 4 * k, rt + 5 * k, rw, rh, 8 * k);
      c.fillStyle = 'rgba(32, 42, 28, 0.28)'; c.fill();
      rr(c, rl, rt, rw * 0.52, rh, 7 * k);
      c.fillStyle = lin(c, rl, 0, rl + rw * 0.52, 0, [[0, '#FF8A76'], [1, '#E5483A']]); c.fill();
      rr(c, rl + rw * 0.48, rt, rw * 0.52, rh, 7 * k);
      c.fillStyle = lin(c, rl + rw * 0.48, 0, rl + rw, 0, [[0, '#D43B2E'], [1, '#A4261D']]); c.fill();
      c.fillStyle = 'rgba(255, 255, 255, 0.35)';
      c.fillRect(rl + rw * 0.46, rt + 4 * k, 3 * k, rh - 8 * k);
      // 상단 작은 정면 시계탑
      rr(c, -11 * k, rt - 11 * k, 22 * k, 18 * k, 5 * k);
      c.fillStyle = '#C64134'; c.fill();
      circle(c, 0, rt - 2 * k, 6.5 * k, '#FFFDF7');
      circle(c, 0, rt - 2 * k, 4.5 * k, '#EDE4CF');
      return { cv: cv, w: w, h: h, bz: bz, dw: dw, dh: dh };
    }

    var l = -dw * 0.47, rwH = dw * 0.94;
    var roofTop = -dh * 0.38, roofH = dh * 0.46;
    var platTop = roofTop + roofH - 4 * k, platH = dh * 0.28;

    rr(c, l + 2 * k, roofTop + 6 * k, rwH, roofH + platH, 8 * k);
    c.fillStyle = 'rgba(25, 58, 34, 0.28)'; c.fill();
    rr(c, l, platTop, rwH, platH, 5 * k);
    c.fillStyle = lin(c, 0, platTop, 0, platTop + platH, [[0, '#F0DCB8'], [1, '#CCA976']]); c.fill();
    c.fillStyle = '#F4C542';
    c.fillRect(l + 10 * k, platTop + platH - 4.5 * k, rwH - 20 * k, 2.5 * k);
    rr(c, l + 4 * k, roofTop, rwH - 8 * k, roofH, 7 * k);
    c.fillStyle = lin(c, 0, roofTop, 0, roofTop + roofH, [[0, '#FF7D6B'], [0.5, '#E5483A'], [1, '#B72D24']]); c.fill();
    circle(c, 0, roofTop - 2 * k, 9 * k, '#FFFDF7');
    circle(c, 0, roofTop - 2 * k, 6.5 * k, '#EDE4CF');
    return { cv: cv, w: w, h: h, bz: bz, dw: dw, dh: dh };
  }

  function renderGrandStationBaseCanvas(bz, rot) {
    var isVert = (normRot(rot) % 2) === 1;
    var dpr = getDpr(), dw = bz * (isVert ? 1.94 : 2.94), dh = bz * (isVert ? 2.94 : 1.94), pad = Math.ceil(bz * 0.16);
    var w = dw + pad * 2, h = dh + pad * 2;
    var cv = makeCanvas(w * dpr, h * dpr);
    if (!cv) { return null; }
    var c = cv.getContext('2d'), k = bz / 86, i;
    c.setTransform(dpr, 0, 0, dpr, 0, 0);
    c.translate(w * 0.5, h * 0.5);

    var pl = -dw * 0.48, pt = -dh * 0.48, pw = dw * 0.96, ph = dh * 0.96;
    // 전체 원목 바닥 접지 그림자
    rr(c, pl + 4 * k, pt + 6 * k, pw, ph, 14 * k);
    c.fillStyle = 'rgba(24, 54, 30, 0.25)'; c.fill();
    // 따뜻한 자작나무 대형역 원목 데크
    rr(c, pl, pt, pw, ph, 13 * k);
    c.fillStyle = lin(c, pl, pt, pl + pw, pt + ph, [[0, '#F7EAD0'], [0.55, '#E6CA98'], [1, '#CCA064']]); c.fill();
    c.strokeStyle = '#9E7340'; c.lineWidth = 1.6 * k; c.stroke();
    // 바깥 테두리 밝은 베벨 라인
    rr(c, pl + 3 * k, pt + 3 * k, pw - 6 * k, ph - 6 * k, 11 * k);
    c.strokeStyle = 'rgba(255, 252, 242, 0.52)'; c.lineWidth = 1.2 * k; c.stroke();

    if (isVert) {
      // 2x3 세로 대형역: 좌(-0.5z)·우(+0.5z) 평행 세로 레일 사이 중앙 섬 승강장
      var iw = bz * 0.42, ih = dh * 0.86, ix = -iw * 0.5, iy = -ih * 0.5;
      rr(c, ix + 2 * k, iy + 3 * k, iw, ih, 7 * k);
      c.fillStyle = 'rgba(40, 30, 16, 0.18)'; c.fill();
      rr(c, ix, iy, iw, ih, 7 * k);
      c.fillStyle = lin(c, ix, 0, ix + iw, 0, [[0, '#FFF7E4'], [0.5, '#F0DAB0'], [1, '#D6B47B']]); c.fill();
      c.strokeStyle = '#A87D48'; c.lineWidth = 1.3 * k; c.stroke();
      // 좌우 노란 안전선
      c.fillStyle = '#F4C542';
      c.fillRect(ix + 2.5 * k, iy + 8 * k, 2.5 * k, ih - 16 * k);
      c.fillRect(ix + iw - 5 * k, iy + 8 * k, 2.5 * k, ih - 16 * k);
      // 중앙 벤치 & 가로등
      rr(c, -8 * k, -52 * k, 16 * k, 10 * k, 2.5 * k); c.fillStyle = '#E05A47'; c.fill();
      rr(c, -8 * k, 10 * k, 16 * k, 10 * k, 2.5 * k); c.fillStyle = '#4B8ED4'; c.fill();
      circle(c, 0, -78 * k, 4.5 * k, '#FFF3B0');
      circle(c, 0, 56 * k, 4.5 * k, '#FFF3B0');
      // 하단 육교 계단
      rr(c, -16 * k, iy + ih - 22 * k, 32 * k, 16 * k, 4 * k);
      c.fillStyle = '#D5AC72'; c.fill();
      c.strokeStyle = '#9D713B'; c.lineWidth = 1.2 * k; c.stroke();
      // 좌우 아치 기둥 주춧돌
      for (i = -1; i <= 1; i++) {
        rr(c, pl + 4 * k, i * bz * 0.78 - 6 * k, 9 * k, 12 * k, 2.5 * k); c.fillStyle = '#E6DEC8'; c.fill();
        rr(c, pl + pw - 13 * k, i * bz * 0.78 - 6 * k, 9 * k, 12 * k, 2.5 * k); c.fillStyle = '#E6DEC8'; c.fill();
      }
      return { cv: cv, w: w, h: h, bz: bz, dw: dw, dh: dh };
    }

    // 3x2 가로 대형역: 상(-0.5z)·하(+0.5z) 평행 가로 레일 사이 중앙 섬 승강장
    var cw = dw * 0.86, ch = bz * 0.42, cx0 = -cw * 0.5, cy0 = -ch * 0.5;
    rr(c, cx0 + 2 * k, cy0 + 3 * k, cw, ch, 7 * k);
    c.fillStyle = 'rgba(40, 30, 16, 0.18)'; c.fill();
    rr(c, cx0, cy0, cw, ch, 7 * k);
    c.fillStyle = lin(c, 0, cy0, 0, cy0 + ch, [[0, '#FFF7E4'], [0.5, '#F0DAB0'], [1, '#D6B47B']]); c.fill();
    c.strokeStyle = '#A87D48'; c.lineWidth = 1.3 * k; c.stroke();
    // 상하 노란 안전선
    c.fillStyle = '#F4C542';
    c.fillRect(cx0 + 8 * k, cy0 + 2.5 * k, cw - 16 * k, 2.5 * k);
    c.fillRect(cx0 + 8 * k, cy0 + ch - 5 * k, cw - 16 * k, 2.5 * k);
    // 벤치 & 가로등
    rr(c, -68 * k, -6 * k, 18 * k, 12 * k, 2.5 * k); c.fillStyle = '#E05A47'; c.fill();
    rr(c, 24 * k, -6 * k, 18 * k, 12 * k, 2.5 * k); c.fillStyle = '#4B8ED4'; c.fill();
    circle(c, -94 * k, 0, 4.5 * k, '#FFF3B0');
    circle(c, 68 * k, 0, 4.5 * k, '#FFF3B0');
    // 우측 육교 계단
    rr(c, cx0 + cw - 24 * k, -16 * k, 18 * k, 32 * k, 4 * k);
    c.fillStyle = '#D5AC72'; c.fill();
    c.strokeStyle = '#9D713B'; c.lineWidth = 1.2 * k; c.stroke();
    // 상하 아치 기둥 주춧돌
    for (i = -1; i <= 1; i++) {
      rr(c, i * bz * 0.78 - 6 * k, pt + 4 * k, 12 * k, 9 * k, 2.5 * k); c.fillStyle = '#E6DEC8'; c.fill();
      rr(c, i * bz * 0.78 - 6 * k, pt + ph - 13 * k, 12 * k, 9 * k, 2.5 * k); c.fillStyle = '#E6DEC8'; c.fill();
    }
    return { cv: cv, w: w, h: h, bz: bz, dw: dw, dh: dh };
  }

  function renderGrandStationTopCanvas(bz, rot) {
    var isVert = (normRot(rot) % 2) === 1;
    var dpr = getDpr(), dw = bz * (isVert ? 1.76 : 2.12), dh = bz * (isVert ? 2.12 : 1.76), pad = Math.ceil(bz * 0.18);
    var w = dw + pad * 2, h = dh + pad * 2;
    var cv = makeCanvas(w * dpr, h * dpr);
    if (!cv) { return null; }
    var c = cv.getContext('2d'), k = bz / 86, i;
    c.setTransform(dpr, 0, 0, dpr, 0, 0);
    c.translate(w * 0.5, h * 0.5);

    var rw = dw * 0.94, rh = dh * 0.92, rl = -rw * 0.5, rt = -rh * 0.5;
    // 아치 지붕의 바닥 투영 그림자 (부드럽고 기차가 아래에서 보이도록 테두리만)
    rr(c, rl + 5 * k, rt + 7 * k, rw, rh, 16 * k);
    c.strokeStyle = 'rgba(24, 42, 30, 0.22)';
    c.lineWidth = 7 * k;
    c.stroke();

    // 반투명 아치형 유리 캐노피 (아래로 지나가는 기차가 은은히 비쳐 보임)
    rr(c, rl, rt, rw, rh, 16 * k);
    c.fillStyle = lin(c, rl, rt, rl + rw, rt + rh, [
      [0, 'rgba(255, 253, 248, 0.72)'],
      [0.45, 'rgba(222, 241, 249, 0.58)'],
      [1, 'rgba(195, 218, 228, 0.68)']
    ]);
    c.fill();
    c.strokeStyle = '#E0D6C0';
    c.lineWidth = 3.2 * k;
    c.stroke();

    // 유리 아치 안쪽 햇살 광택 띠
    rr(c, rl + 8 * k, rt + 8 * k, rw - 16 * k, rh - 16 * k, 12 * k);
    c.strokeStyle = 'rgba(255, 255, 255, 0.68)';
    c.lineWidth = 1.6 * k;
    c.stroke();

    if (isVert) {
      // 세로 대형역: 가로 아치 갈빗대 4개 + 중앙 세로 용마루 보
      c.strokeStyle = 'rgba(228, 216, 194, 0.92)';
      c.lineWidth = 3.0 * k;
      for (i = -1.5; i <= 1.5; i += 1) {
        c.beginPath();
        c.moveTo(rl + 3 * k, i * rh * 0.26);
        c.lineTo(rl + rw - 3 * k, i * rh * 0.26);
        c.stroke();
      }
      c.fillStyle = '#D9CCB2';
      rr(c, -5 * k, rt + 3 * k, 10 * k, rh - 6 * k, 4 * k); c.fill();
      // 상단 황금 돔 시계탑
      circle(c, 0, rt - 3 * k, 12 * k, '#C89B2B');
      circle(c, 0, rt - 4 * k, 10.5 * k, '#FFD54F');
      circle(c, 0, rt - 4 * k, 6.8 * k, '#FFFDF7');
      return { cv: cv, w: w, h: h, bz: bz, dw: dw, dh: dh };
    }

    // 가로 대형역: 세로 아치 갈빗대 4개 + 중앙 가로 용마루 보
    c.strokeStyle = 'rgba(228, 216, 194, 0.92)';
    c.lineWidth = 3.0 * k;
    for (i = -1.5; i <= 1.5; i += 1) {
      c.beginPath();
      c.moveTo(i * rw * 0.26, rt + 3 * k);
      c.lineTo(i * rw * 0.26, rt + rh - 3 * k);
      c.stroke();
    }
    c.fillStyle = '#D9CCB2';
    rr(c, rl + 3 * k, -5 * k, rw - 6 * k, 10 * k, 4 * k); c.fill();
    // 상단 중앙 황금 돔 시계탑
    circle(c, 0, rt - 3 * k, 12 * k, '#C89B2B');
    circle(c, 0, rt - 4 * k, 10.5 * k, '#FFD54F');
    circle(c, 0, rt - 4 * k, 6.8 * k, '#FFFDF7');
    return { cv: cv, w: w, h: h, bz: bz, dw: dw, dh: dh };
  }

  function renderGrandStationCanvas(bz, rot) {
    return renderGrandStationBaseCanvas(bz, rot);
  }

  function renderHouseCanvas(bz, ci) {
    var dpr = getDpr(), pad = Math.ceil(bz * 0.16), w = bz + pad * 2, h = bz + pad * 2;
    var cv = makeCanvas(w * dpr, h * dpr);
    if (!cv) { return null; }
    var c = cv.getContext('2d'), pal = HOUSE_PALETTES[ci % HOUSE_PALETTES.length];
    c.setTransform(dpr, 0, 0, dpr, 0, 0);
    c.translate(w * 0.5, h * 0.5);

    var hw = bz * 0.68, hh = bz * 0.56, l = -hw * 0.5, t = -hh * 0.5;
    rr(c, l + bz * 0.05, t + bz * 0.07, hw, hh, bz * 0.07);
    c.fillStyle = 'rgba(26, 62, 36, 0.28)'; c.fill();
    rr(c, l - 2, t - 2, hw + 4, hh + 5, bz * 0.06);
    c.fillStyle = pal.wall; c.fill();
    rr(c, l, t, hw, hh * 0.44, bz * 0.05);
    c.fillStyle = lin(c, 0, t, 0, t + hh * 0.44, [[0, pal.roofLight], [1, pal.roofMid]]); c.fill();
    rr(c, l, t + hh * 0.42, hw, hh * 0.42, bz * 0.05);
    c.fillStyle = lin(c, 0, t + hh * 0.42, 0, t + hh * 0.84, [[0, pal.roofMid], [1, pal.roofDark]]); c.fill();
    return { cv: cv, w: w, h: h, bz: bz };
  }

  function renderTreeCanvas(bz, ci) {
    var dpr = getDpr(), pad = Math.ceil(bz * 0.22), w = bz + pad * 2, h = bz + pad * 2;
    var cv = makeCanvas(w * dpr, h * dpr);
    if (!cv) { return null; }
    var c = cv.getContext('2d'), pal = TREE_PALETTES[ci % TREE_PALETTES.length];
    c.setTransform(dpr, 0, 0, dpr, 0, 0);
    c.translate(w * 0.5, h * 0.5);

    var r = bz * 0.28, n = 6, i, a, px, py, lr;
    ell(c, r * 0.3, r * 0.52, r * 1.25, r * 1.05, 'rgba(28, 72, 36, 0.26)');
    rr(c, -r * 0.16, r * 0.48, r * 0.32, r * 0.56, r * 0.12);
    c.fillStyle = '#8B5E3C'; c.fill();
    for (i = 0; i < n; i++) {
      a = (i * TAU) / n + ci * 0.45;
      px = Math.cos(a) * r * 0.62;
      py = Math.sin(a) * r * 0.56 - r * 0.05;
      lr = r * (0.56 + (i % 2) * 0.08);
      circle(c, px, py, lr, pal[0]);
    }
    circle(c, 0, -r * 0.05, r * 0.88, pal[1]);
    circle(c, -r * 0.16, -r * 0.24, r * 0.72, rad(c, -r * 0.28, -r * 0.36, r * 0.85, [[0, pal[2]], [1, pal[1]]]));
    return { cv: cv, w: w, h: h, bz: bz };
  }

  function renderPondCanvas(bz) {
    var dpr = getDpr(), pad = Math.ceil(bz * 0.16), w = bz + pad * 2, h = bz + pad * 2;
    var cv = makeCanvas(w * dpr, h * dpr);
    if (!cv) { return null; }
    var c = cv.getContext('2d');
    c.setTransform(dpr, 0, 0, dpr, 0, 0);
    c.translate(w * 0.5, h * 0.5);

    var rx = bz * 0.42, ry = bz * 0.3;
    ell(c, 2, 3, rx + 4, ry + 4, 'rgba(25, 68, 35, 0.22)');
    ell(c, 0, 0, rx + 4, ry + 4, '#EADBA9');
    ell(c, 0, 0, rx, ry, '#4DA6DB');
    ell(c, 1.5, 2, rx * 0.88, ry * 0.86, '#79CDF2');
    return { cv: cv, w: w, h: h, bz: bz };
  }

  function renderTunnelBaseCanvas(bz, rot) {
    var dpr = getDpr(), pad = Math.ceil(bz * 0.16), w = bz + pad * 2, h = bz + pad * 2;
    var cv = makeCanvas(w * dpr, h * dpr);
    if (!cv) { return null; }
    var c = cv.getContext('2d'), hw = bz * 0.48, hh = bz * 0.36;
    c.setTransform(dpr, 0, 0, dpr, 0, 0);
    c.translate(w * 0.5, h * 0.5);
    if (rot % 2 === 1) { c.rotate(Math.PI * 0.5); }

    // 양방향 터널 바닥: 진입구/진출구 턱 그림자 + 어두운 내부 석재 바닥
    rr(c, -hw, -hh, hw * 2, hh * 2, bz * 0.10);
    c.fillStyle = 'rgba(22, 34, 24, 0.24)'; c.fill();
    rr(c, -hw * 0.94, -hh * 0.80, hw * 1.88, hh * 1.60, bz * 0.08);
    c.fillStyle = '#4B5259'; c.fill();
    c.fillStyle = '#252B32';
    c.fillRect(-hw * 0.94, -hh * 0.58, hw * 1.88, hh * 1.16);
    c.fillStyle = 'rgba(12, 16, 20, 0.55)';
    c.fillRect(-hw * 0.72, -hh * 0.52, hw * 1.44, hh * 1.04);
    return { cv: cv, w: w, h: h, bz: bz };
  }

  function renderTunnelTopCanvas(bz, rot) {
    var isVert = (normRot(rot) % 2) === 1;
    var dpr = getDpr(), pad = Math.ceil(bz * 0.20);
    var dw = bz * (isVert ? 1.04 : 1.98), dh = bz * (isVert ? 1.98 : 1.04);
    var w = dw + pad * 2, h = dh + pad * 2;
    var cv = makeCanvas(w * dpr, h * dpr);
    if (!cv) { return null; }
    var c = cv.getContext('2d'), k = bz / 86, side, i, j;
    c.setTransform(dpr, 0, 0, dpr, 0, 0);
    c.translate(w * 0.5, h * 0.5);
    c.save();
    if (isVert) { c.rotate(Math.PI * 0.5); }
    c.scale(k, k);

    // 1. 2칸 언덕 바닥 접지 그림자
    rr(c, -86 + 3, -42 + 5, 172, 84, 24);
    c.fillStyle = 'rgba(22, 54, 30, 0.28)'; c.fill();

    // 2. 양방향 입체 돌 아치 (2칸 양끝 ±64..±86)
    for (i = 0; i < 2; i++) {
      side = i ? -1 : 1;
      c.save();
      c.scale(side, 1);
      // 날개 석재 옹벽 그림자 & 본체
      rr(c, 60, -34, 26, 68, 8);
      c.fillStyle = '#9D9582'; c.fill();
      rr(c, 58, -34, 26, 66, 8);
      c.fillStyle = lin(c, 58, -32, 84, 32, [[0, '#EFE9D8'], [0.55, '#D7CEB8'], [1, '#B3A992']]);
      c.fill();
      // 둥근 아치 석재 마디
      c.strokeStyle = 'rgba(110, 100, 82, 0.35)';
      c.lineWidth = 1.6;
      for (j = -18; j <= 18; j += 12) {
        c.beginPath(); c.moveTo(61, j); c.lineTo(82, j); c.stroke();
      }
      // 상단 하이라이트 석재 테두리
      c.fillStyle = 'rgba(255, 253, 246, 0.65)';
      rr(c, 60, -32, 20, 3, 1.5); c.fill();
      // 어두운 아치 터널 구멍
      rr(c, 68, -22, 17, 44, 7);
      c.fillStyle = lin(c, 68, 0, 85, 0, [[0, '#0E1217'], [0.6, '#1D242C'], [1, '#343D48']]);
      c.fill();
      // 아치 안쪽 돌 림
      c.strokeStyle = '#EDE6D5';
      c.lineWidth = 2.4;
      c.beginPath();
      c.moveTo(83, -23); c.lineTo(74, -23);
      c.arcTo(67, -23, 67, 0, 7);
      c.arcTo(67, 23, 74, 23, 7);
      c.lineTo(83, 23);
      c.stroke();
      c.restore();
    }

    // 3. 중앙 2칸 푸른 잔디 언덕 지붕 (내부 차량 완전 차폐)
    rr(c, -67, -41, 134, 82, 24);
    c.fillStyle = '#4B8E44'; c.fill();
    rr(c, -67, -42, 134, 79, 24);
    c.fillStyle = rad(c, -22, -16, 95, [[0, '#CCF0A0'], [0.5, '#89CF6E'], [1, '#55A052']]);
    c.fill();
    // 언덕 능선 하이라이트
    ell(c, -18, -12, 34, 20, 'rgba(235, 255, 198, 0.28)');

    // 4. 언덕 위 작은 조약돌 & 잔디·꽃 디테일
    ell(c, -36, 18, 7.5, 5.0, '#9DA6AC');
    ell(c, -37, 17, 4.5, 2.8, '#D4DCE0');
    ell(c, 34, -20, 6.5, 4.2, '#9DA6AC');
    ell(c, 33, -21, 3.8, 2.4, '#D4DCE0');
    ell(c, 8, 21, 5.5, 3.6, '#9DA6AC');
    drawClover(c, 26, 15, 4.5, 'rgba(72, 142, 66, 0.45)');
    drawClover(c, -28, -19, 4.2, 'rgba(210, 248, 172, 0.55)');
    drawClover(c, -2, -23, 3.8, 'rgba(210, 248, 172, 0.48)');
    drawWildflower(c, -42, -15, 3.4, '#FFFDF5');
    drawWildflower(c, -12, -18, 3.6, '#FFE066');
    drawWildflower(c, 16, -6, 3.8, '#FFA8C5');
    drawWildflower(c, -16, 12, 3.4, '#FFFDF5');
    drawWildflower(c, 40, 17, 3.2, '#FFE066');
    c.restore();
    return { cv: cv, w: w, h: h, bz: bz };
  }

  function drawPondRipples(ctx, cx, cy, z, phase) {
    var rx = z * 0.40, ry = z * 0.28, shift = Math.sin(phase) * z * 0.022, i;
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.65)';
    ctx.lineWidth = Math.max(1.1, z * 0.02);
    ctx.lineCap = 'round';
    for (i = 0; i < 3; i++) {
      ctx.beginPath();
      ctx.arc(cx - rx * 0.26 + i * rx * 0.30 + shift, cy - ry * 0.08 + i * z * 0.022, z * 0.075, Math.PI * 1.15, Math.PI * 1.85);
      ctx.stroke();
    }
  }

  function drawDioramaImage(ctx, img, type, cx, cy, z, opt) {
    var sway = typeof opt.sway === 'number' ? opt.sway : 0;
    var phase = typeof opt.phase === 'number' ? opt.phase : 0;
    var dw, dh, shRx, shRy, shY, shAlpha, dy;

    if (type === 'station') {
      dw = 1.96 * z; dh = 0.88 * z;
      shRx = dw * 0.45; shRy = dh * 0.24; shY = -z * 0.08; shAlpha = 0.22; dy = -0.34;
    } else if (type === 'grandStation') {
      dw = 3.00 * z; dh = 1.18 * z;
      shRx = dw * 0.47; shRy = dh * 0.26; shY = z * 0.24; shAlpha = 0.24; dy = -0.04;
    } else if (type === 'house') {
      dw = z * 1.12; dh = dw; shRx = z * 0.45; shRy = z * 0.27; shY = z * 0.23; shAlpha = 0.24; dy = -0.06;
    } else if (type === 'tree') {
      dw = z * 1.16; dh = dw; shRx = z * 0.43; shRy = z * 0.25; shY = z * 0.27; shAlpha = 0.22; dy = -0.07;
    } else if (type === 'pond') {
      dw = z * 1.10; dh = dw; shRx = z * 0.47; shRy = z * 0.28; shY = z * 0.14; shAlpha = 0.14; dy = 0;
    } else {
      dw = z * 1.08; dh = dw; shRx = z * 0.44; shRy = z * 0.26; shY = z * 0.22; shAlpha = 0.22; dy = -0.04;
    }

    ctx.save();
    ell(ctx, cx + z * 0.04, cy + shY, shRx, shRy, 'rgba(24, 52, 28, ' + shAlpha + ')');

    if (type === 'tree' && sway) {
      ctx.translate(cx, cy + z * 0.28);
      ctx.rotate(sway * 0.12);
      ctx.drawImage(img, -dw * 0.5, -dh * 0.5 + z * (dy - 0.28), dw, dh);
    } else {
      ctx.drawImage(img, cx - dw * 0.5, cy - dh * 0.5 + z * dy, dw, dh);
    }

    if (type === 'station' || type === 'grandStation') {
      drawStationRoofSign(ctx, type, cx, cy + z * dy, dw, dh, z, false, opt);
    } else if (type === 'pond') {
      drawPondRipples(ctx, cx, cy, z, phase);
    }
    ctx.restore();
  }

  function drawObject(ctx, type, px, py, z, opt) {
    if (!ctx || z <= 0) { return; }
    opt = opt || {};
    var cx = px + z * 0.5, cy = py + z * 0.5;
    var r = normRot(opt.rot);
    var isVert = (r % 2) === 1;
    if (type === 'grandStation') {
      drawObject(ctx, 'grandStationBase', px, py, z, opt);
      drawObject(ctx, 'grandStationTop', px, py, z, opt);
      return;
    }
    // 세로 역(r%2===1), 복선 대형역(grandStationBase/Top), 터널은 전용 프로시저럴 캐시 사용
    var isCustom = type === 'tunnelBase' || type === 'tunnelTop' || type === 'grandStationBase' || type === 'grandStationTop';
    var usePng = !isCustom && !(type === 'station' && isVert);
    var img = usePng ? getLoadedAsset(type) : null;

    if (img) {
      drawDioramaImage(ctx, img, type, cx, cy, z, opt);
      return;
    }

    // 미로드, 세로 기차역, 복선 대형역, 터널 프로시저럴 렌더링
    var bz = getBucketZ(z);
    var ci = typeof opt.colorIndex === 'number' ? Math.abs(Math.floor(opt.colorIndex)) : 0;
    var sway = typeof opt.sway === 'number' ? opt.sway : 0;
    var phase = typeof opt.phase === 'number' ? opt.phase : 0;
    var variant = (type === 'house' || type === 'tree') ? (ci % 3)
      : ((isCustom || type === 'station') ? (r % 2) : 0);

    var key = 'obj:' + type + ':' + bz + ':' + variant;
    var entry = cacheGet(key);
    if (!entry) {
      if (type === 'station') { entry = renderStationCanvas(bz, r); }
      else if (type === 'grandStationBase') { entry = renderGrandStationBaseCanvas(bz, r); }
      else if (type === 'grandStationTop') { entry = renderGrandStationTopCanvas(bz, r); }
      else if (type === 'house') { entry = renderHouseCanvas(bz, ci); }
      else if (type === 'tree') { entry = renderTreeCanvas(bz, ci); }
      else if (type === 'pond') { entry = renderPondCanvas(bz); }
      else if (type === 'tunnelBase') { entry = renderTunnelBaseCanvas(bz, r); }
      else if (type === 'tunnelTop') { entry = renderTunnelTopCanvas(bz, r); }
      if (entry) { cacheSet(key, entry); }
    }
    if (!entry) { return; }

    var scale = z / entry.bz;
    var dw = entry.w * scale, dh = entry.h * scale;
    var drawCx = cx, drawCy = cy;
    if (type === 'station') {
      if (isVert) { drawCx -= z * 0.34; } else { drawCy -= z * 0.34; }
    }

    ctx.save();
    if (type === 'tree' && sway) {
      ctx.translate(drawCx, py + z * 0.78);
      ctx.rotate(sway * 0.14);
      ctx.drawImage(entry.cv, -dw * 0.5, -dh * 0.5 - z * 0.28, dw, dh);
    } else {
      ctx.drawImage(entry.cv, drawCx - dw * 0.5, drawCy - dh * 0.5, dw, dh);
    }

    if (type === 'station' || type === 'grandStationTop') {
      var stW = entry.dw ? entry.dw * scale : (type === 'grandStationTop' ? (isVert ? 1.76 : 2.12) : (isVert ? 0.90 : 1.96)) * z;
      var stH = entry.dh ? entry.dh * scale : (type === 'grandStationTop' ? (isVert ? 2.12 : 1.76) : (isVert ? 1.96 : 0.88)) * z;
      drawStationRoofSign(ctx, type, drawCx, drawCy, stW, stH, z, isVert, opt);
    } else if (type === 'pond') {
      drawPondRipples(ctx, drawCx, drawCy, z, phase);
    }
    ctx.restore();
  }

  // ---- 5. 기차 위 귀여운 말풍선 (막힘 '?' / 대기 물방울) ----
  function drawThought(ctx, kind, sx, sy, z, phase) {
    if (!ctx || z <= 0) { return; }
    var ph = typeof phase === 'number' ? phase : 0;
    var bob = Math.sin(ph) * Math.max(1.8, z * 0.045);
    var bw = Math.max(26, z * 0.52);
    var bh = Math.max(22, z * 0.44);
    var bx = sx;
    var by = sy - z * 0.55 + bob;
    var r = bh * 0.36;

    ctx.save();
    rr(ctx, bx - bw * 0.5 + 1.5, by - bh * 0.5 + 2.2, bw, bh, r);
    ctx.fillStyle = 'rgba(25, 45, 35, 0.22)';
    ctx.fill();

    rr(ctx, bx - bw * 0.5, by - bh * 0.5, bw, bh, r);
    ctx.fillStyle = '#FFFFFF';
    ctx.fill();
    ctx.lineWidth = Math.max(1.2, z * 0.022);
    ctx.strokeStyle = kind === 'blocked' ? '#FFAB91' : '#81D4FA';
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(bx - bw * 0.14, by + bh * 0.5 - 1);
    ctx.lineTo(bx, by + bh * 0.5 + bh * 0.24);
    ctx.lineTo(bx + bw * 0.14, by + bh * 0.5 - 1);
    ctx.closePath();
    ctx.fillStyle = '#FFFFFF';
    ctx.fill();

    if (kind === 'blocked') {
      var u = bh * 0.28;
      ctx.strokeStyle = '#FF5722';
      ctx.lineWidth = Math.max(2, bw * 0.095);
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.arc(bx - u * 0.05, by - u * 0.32, u * 0.42, Math.PI * 1.05, Math.PI * 0.3, false);
      ctx.lineTo(bx - u * 0.05, by + u * 0.28);
      ctx.stroke();
      circle(ctx, bx - u * 0.05, by + u * 0.68, Math.max(1.4, bw * 0.055), '#FF9800');
      ctx.strokeStyle = '#90A4AE';
      ctx.lineWidth = Math.max(1.2, bw * 0.05);
      ctx.beginPath();
      ctx.moveTo(bx - bw * 0.32, by + bh * 0.25); ctx.lineTo(bx - bw * 0.18, by + bh * 0.25);
      ctx.moveTo(bx + bw * 0.18, by + bh * 0.25); ctx.lineTo(bx + bw * 0.32, by + bh * 0.25);
      ctx.stroke();
    } else {
      var dr = bh * 0.28;
      ctx.beginPath();
      ctx.moveTo(bx, by - dr * 1.05);
      ctx.bezierCurveTo(bx + dr * 0.95, by - dr * 0.05, bx + dr * 0.85, by + dr * 0.95, bx, by + dr * 0.95);
      ctx.bezierCurveTo(bx - dr * 0.85, by + dr * 0.95, bx - dr * 0.95, by - dr * 0.05, bx, by - dr * 1.05);
      ctx.closePath();
      ctx.fillStyle = lin(ctx, bx - dr * 0.4, by - dr, bx + dr * 0.5, by + dr, [
        [0, '#81D4FA'], [0.5, '#29B6F6'], [1, '#0288D1']
      ]);
      ctx.fill();
      circle(ctx, bx - dr * 0.26, by + dr * 0.22, dr * 0.2, 'rgba(255, 255, 255, 0.8)');
    }
    ctx.restore();
  }

  // ---- 6. 브리오 손님/짐 (bunny/bear/luggage) + 목적지 테마 말풍선 ----
  function resolveRiderAssetKey(kind) {
    if (kind === 'bear') { return 'bear'; }
    if (kind === 'luggage' || kind === 'bag' || kind === 'c') { return 'luggage'; }
    if (kind === 'turtle') { return 'turtle'; }
    return 'rabbit';
  }

  function drawRiderFallback(ctx, assetKey, sx, sy, size) {
    var r = size * 0.34;
    if (assetKey === 'luggage') {
      rr(ctx, sx - r, sy - r * 1.45, r * 2, r * 1.45, r * 0.25);
      ctx.fillStyle = '#81D4FA';
      ctx.fill();
      ctx.lineWidth = Math.max(1.2, size * 0.04);
      ctx.strokeStyle = '#8D6E63';
      ctx.stroke();
      return;
    }
    var bodyCol = assetKey === 'bear' ? '#C68B59' : (assetKey === 'turtle' ? '#8BC34A' : '#FFFDF5');
    circle(ctx, sx, sy - r * 0.85, r, bodyCol);
    if (assetKey === 'rabbit') {
      ell(ctx, sx - r * 0.35, sy - r * 2.0, r * 0.22, r * 0.55, bodyCol);
      ell(ctx, sx + r * 0.35, sy - r * 2.0, r * 0.22, r * 0.55, bodyCol);
    } else if (assetKey === 'bear') {
      circle(ctx, sx - r * 0.65, sy - r * 1.55, r * 0.32, bodyCol);
      circle(ctx, sx + r * 0.65, sy - r * 1.55, r * 0.32, bodyCol);
    }
    circle(ctx, sx - r * 0.3, sy - r * 0.95, r * 0.13, '#3E2723');
    circle(ctx, sx + r * 0.3, sy - r * 0.95, r * 0.13, '#3E2723');
  }

  function drawDestThemeBubble(ctx, themeIdx, sx, sy, size, z, ph, bubbleSide) {
    var th = getStationTheme(themeIdx);
    var pulseWave = 0.5 + 0.5 * Math.cos(ph);
    var alpha = 0.25 + 0.75 * pulseWave;
    var bob = Math.sin(ph * 1.15) * Math.max(1.4, z * 0.032);
    var elastic = 0.94 + 0.08 * pulseWave;
    var br = Math.max(9.5, z * 0.20) * elastic;
    var bw = br * 2.45;
    var bh = br * 2.25;
    var isRight = bubbleSide === 'right';
    var bx = isRight ? (sx + size * 0.46 + bw * 0.52) : sx;
    var by = isRight ? (sy - size * 0.42 + bob) : (sy + size * 0.14 + bh * 0.58 + bob);
    var radCorner = bh * 0.42;

    ctx.save();
    ctx.globalAlpha *= alpha;
    rr(ctx, bx - bw * 0.5 + 1.2, by - bh * 0.5 + 2, bw, bh, radCorner);
    ctx.fillStyle = 'rgba(20, 40, 28, 0.22)';
    ctx.fill();

    rr(ctx, bx - bw * 0.5, by - bh * 0.5, bw, bh, radCorner);
    ctx.fillStyle = '#FFFDF9';
    ctx.fill();
    ctx.lineWidth = Math.max(1.4, z * 0.024);
    ctx.strokeStyle = th.bg;
    ctx.stroke();

    ctx.beginPath();
    if (isRight) {
      ctx.moveTo(bx - bw * 0.5 + 1, by - bh * 0.15);
      ctx.lineTo(bx - bw * 0.5 - bw * 0.18, by);
      ctx.lineTo(bx - bw * 0.5 + 1, by + bh * 0.15);
    } else {
      ctx.moveTo(bx - bw * 0.16, by - bh * 0.5 + 1);
      ctx.lineTo(bx, by - bh * 0.5 - bh * 0.22);
      ctx.lineTo(bx + bw * 0.16, by - bh * 0.5 + 1);
    }
    ctx.closePath();
    ctx.fillStyle = '#FFFDF9';
    ctx.fill();

    circle(ctx, bx, by, br * 0.84, rad(ctx, bx - br * 0.24, by - br * 0.24, br * 0.9, [[0, th.hi], [0.45, th.bg], [1, th.rim]]));
    drawThemeSymbol(ctx, themeIdx, bx, by, br * 0.70);
    ctx.restore();
  }

  function drawRider(ctx, kind, sx, sy, z, opt) {
    if (!ctx || z <= 0) { return; }
    opt = opt || {};
    var assetKey = resolveRiderAssetKey(kind);
    var sc = typeof opt.scale === 'number' ? opt.scale : 1;
    var size = z * 0.50 * sc;
    var ph = typeof opt.phase === 'number' ? opt.phase : 0;
    var lift = typeof opt.lift === 'number' ? opt.lift : (opt.phase != null ? Math.abs(Math.sin(ph)) * z * 0.04 : 0);
    var img = getLoadedAsset(assetKey);

    ctx.save();
    ell(ctx, sx, sy + size * 0.04, size * 0.34, size * 0.13, 'rgba(20, 44, 24, 0.24)');

    if (img) {
      ctx.save();
      ctx.translate(sx, sy - lift);
      if (opt.flip) { ctx.scale(-1, 1); }
      ctx.drawImage(img, -size * 0.5, -size * 0.88, size, size);
      ctx.restore();
    } else {
      drawRiderFallback(ctx, assetKey, sx, sy - lift, size);
    }

    if (opt.destThemeIdx != null) {
      drawDestThemeBubble(ctx, opt.destThemeIdx, sx, sy - lift, size, z, ph, opt.bubbleSide);
    }
    ctx.restore();
  }

  preloadAssets();

  root.TrainSprites = {
    NOTE_COLORS: NOTE_COLORS,
    onReady: onReady,
    getAsset: getLoadedAsset,
    getGrassTile: getGrassTile,
    drawTrack: drawTrack,
    drawTrainCar: drawTrainCar,
    drawObject: drawObject,
    drawThought: drawThought,
    drawRider: drawRider,
    clearCache: clearCache
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = root.TrainSprites;
  }
})(typeof self !== 'undefined' ? self : (typeof window !== 'undefined' ? window : this));
