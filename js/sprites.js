/* sprites.js - 원목 브리오(BRIO) 동화 디오라마 프리렌더 그래픽 모듈
 * 역할: 잔디 타일, 원목/금속 선로, 무지개 7음 실로폰 건반, 원목 장난감 기차, 역/집/나무/연못/터널, 말풍선 렌더링.
 * 제약: ES5 UMD/IIFE, dpr <= 1.5, blur/filter API 미사용(오프스크린 그라디언트·오프셋 도형으로 입체감 베이킹).
 *       셀 크기 버킷(24..96px) 기반 LRU 캐시로 줌 중 메모리 폭주 방지.
 * 전역: window.TrainSprites
 * 공개 API:
 *   getGrassTile(z)
 *   drawTrack(ctx, type, rot, px, py, z, opt)
 *   drawTrainCar(ctx, kind, len, wid, opt)
 *   drawObject(ctx, type, px, py, z, opt)
 *   drawThought(ctx, kind, sx, sy, z, phase)
 *   clearCache()
 */
(function (root) {
  'use strict';

  var TAU = Math.PI * 2;
  var DPR_MAX = 1.5;
  var CACHE_MAX = 96;
  var RAIL_OFF = 0.16;
  var PAD_RATIO = 0.16;

  // 무지개 7음 실로폰 색상표 (0도~6시)
  var NOTE_COLORS = [
    '#FF595E', // 0 도
    '#FF924C', // 1 레
    '#FFCA3A', // 2 미
    '#8AC926', // 3 파
    '#36C5F0', // 4 솔
    '#1982C4', // 5 라
    '#6A4C93'  // 6 시
  ];
  var NOTE_HIGHLIGHTS = [
    '#FFA5A8', '#FFC299', '#FFE48F', '#C1E685', '#93E2FA', '#7BBCE8', '#B199CF'
  ];
  var NOTE_SHADES = [
    '#C43035', '#C96322', '#C7960E', '#5E910F', '#188DB3', '#0F5382', '#472E69'
  ];

  // 기관차/객차/화물 색상 팔레트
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

  // ---- 1. 파스텔 초록 잔디 타일 (심리스 반복 타일) ----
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
    var key = 'grass:' + bz;
    var cached = cacheGet(key);
    if (cached) { return cached; }

    var size = Math.max(96, Math.min(256, bz * 2));
    var cv = makeCanvas(size, size);
    if (!cv) { return null; }
    var c = cv.getContext('2d');
    var i, wx, wy, ox, oy, r, petalCols = ['#FFFDF5', '#FFE57F', '#FFB5C8'];

    // 기본 파스텔 초록 잔디 바탕
    c.fillStyle = '#AEDB91';
    c.fillRect(0, 0, size, size);

    // 은은한 언덕 톤 패치(심리스 래핑)
    for (i = 0; i < 5; i++) {
      wx = hash(i, bz, 1) * size;
      wy = hash(i, bz, 2) * size;
      r = size * (0.24 + hash(i, bz, 3) * 0.16);
      var light = i % 2 === 0;
      for (ox = -size; ox <= size; ox += size) {
        for (oy = -size; oy <= size; oy += size) {
          c.fillStyle = rad(c, wx + ox, wy + oy, r, light
            ? [[0, 'rgba(202, 238, 168, 0.34)'], [1, 'rgba(202, 238, 168, 0)']]
            : [[0, 'rgba(136, 194, 108, 0.25)'], [1, 'rgba(136, 194, 108, 0)']]);
          c.fillRect(0, 0, size, size);
        }
      }
    }

    // 부드러운 등고선 언덕 결 2줄(심리스 사인 곡선)
    c.lineCap = 'round';
    c.lineWidth = Math.max(1.2, size * 0.015);
    c.strokeStyle = 'rgba(232, 249, 206, 0.32)';
    for (i = 0; i < 2; i++) {
      var baseY = size * (0.28 + i * 0.48);
      c.beginPath();
      for (wx = 0; wx <= size; wx += 4) {
        wy = baseY + Math.sin((wx / size) * TAU + i * 1.6) * (size * 0.045);
        if (wx === 0) { c.moveTo(wx, wy); } else { c.lineTo(wx, wy); }
      }
      c.stroke();
    }

    // 토끼풀(클로버) 무리 + 잔디결 점선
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

    // 작은 들꽃 점 디테일
    for (i = 0; i < 4; i++) {
      wx = (0.12 + hash(i, 33, bz) * 0.76) * size;
      wy = (0.12 + hash(i, 44, bz) * 0.76) * size;
      r = Math.max(1.4, size * 0.015);
      drawWildflower(c, wx, wy, r, petalCols[i % petalCols.length]);
    }

    // 미세한 잔디 잎 두 가닥씩
    c.strokeStyle = 'rgba(104, 162, 82, 0.35)';
    c.lineWidth = Math.max(1, size * 0.009);
    c.beginPath();
    for (i = 0; i < 10; i++) {
      wx = (0.06 + hash(i, 55, bz) * 0.88) * size;
      wy = (0.08 + hash(i, 66, bz) * 0.86) * size;
      c.moveTo(wx, wy);
      c.lineTo(wx - 1.8, wy - size * 0.025);
      c.moveTo(wx, wy);
      c.lineTo(wx + 1.6, wy - size * 0.02);
    }
    c.stroke();

    return cacheSet(key, cv);
  }

  // ---- 2. 원목 브리오 선로 + 무지개 실로폰 건반 ----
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
    // 부드러운 바닥 그림자 (블러/필터 미사용)
    strokeTrackSegments(c, S, baseSegs, S * 0.64, 'rgba(42, 64, 34, 0.22)', S * 0.035, S * 0.055);
    // 자작나무 원목 홈판 외곽 + 옆면 음영 + 밝은 상단
    strokeTrackSegments(c, S, baseSegs, S * 0.60, '#B8915E', S * 0.008, S * 0.014);
    strokeTrackSegments(c, S, baseSegs, S * 0.57, '#E3C899', 0, 0);
    strokeTrackSegments(c, S, baseSegs, S * 0.51, '#EED9B3', -S * 0.008, -S * 0.008);
    // 미세 나뭇결 홈선
    strokeTrackSegments(c, S, baseSegs, Math.max(1, S * 0.02), 'rgba(176, 134, 82, 0.34)', 0, 0);
    // 원목 침목(도톰한 입체감)
    strokeTrackSegments(c, S, baseSegs, S * 0.48, 'rgba(65, 38, 16, 0.26)', S * 0.014, S * 0.02, per);
    strokeTrackSegments(c, S, baseSegs, S * 0.48, '#9A6B42', 0, 0, per);
    strokeTrackSegments(c, S, baseSegs, S * 0.46, '#C49566', -S * 0.008, -S * 0.01, per);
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
      strokeTrackSegments(c, S, segs, 6.2 * k, 'rgba(20, 32, 40, 0.28)', 1.5 * k, 2.0 * k);
      strokeTrackSegments(c, S, segs, 5.8 * k, '#546E7A', 0, 0);
      strokeTrackSegments(c, S, segs, 3.8 * k, '#CFD8DC', -0.6 * k, -0.7 * k);
      strokeTrackSegments(c, S, segs, 1.5 * k, '#FFFFFF', -1.0 * k, -1.2 * k);
    }
    c.restore();
  }

  function segmentsForSwitch(state) {
    if (state === 1) { return [{ k: 'c', r: 3 }, { k: 'c', r: 1 }]; } // [0,3] + [1,2]
    if (state === 2) { return [{ k: 'c', r: 0 }, { k: 'c', r: 2 }]; } // [0,1] + [2,3]
    return [{ k: 's', r: 0 }, { k: 's', r: 1 }];                      // [1,3] + [0,2]
  }

  function drawSwitchKnob(c, S, state) {
    var kr = Math.max(4, S * 0.125);
    var ang = state === 1 ? -Math.PI * 0.25 : (state === 2 ? Math.PI * 0.25 : 0);
    circle(c, kr * 0.15, kr * 0.22, kr, 'rgba(24, 38, 48, 0.30)');
    circle(c, 0, 0, kr, '#4A8FE7');
    c.beginPath();
    c.arc(0, 0, kr * 0.86, 0, TAU);
    c.lineWidth = Math.max(1.2, kr * 0.18);
    c.strokeStyle = '#FFFDF5';
    c.stroke();
    c.save();
    c.rotate(ang);
    c.fillStyle = '#FFE082';
    rr(c, -kr * 0.55, -kr * 0.18, kr * 1.1, kr * 0.36, kr * 0.18);
    c.fill();
    c.restore();
    circle(c, -kr * 0.25, -kr * 0.28, kr * 0.24, 'rgba(255, 255, 255, 0.55)');
  }

  function drawXylophoneBar(c, S, rot, noteIdx, pulse) {
    var n = ((noteIdx || 0) % 7 + 7) % 7;
    var p = Math.max(0, Math.min(1, pulse || 0));
    var col = NOTE_COLORS[n];
    var hi = NOTE_HIGHLIGHTS[n];
    var sh = NOTE_SHADES[n];
    var bw = S * 0.24;
    var bh = S * 0.62;
    var sc = 1 + p * 0.22;

    c.save();
    if (rot % 2 === 1) { c.rotate(Math.PI * 0.5); }
    c.scale(sc, sc);

    // 박동(pulse) 시 밝은 빛 링 (블러 없이 반투명 그라디언트 링)
    if (p > 0.01) {
      rr(c, -bw * 0.72, -bh * 0.56, bw * 1.44, bh * 1.12, bw * 0.52);
      c.fillStyle = 'rgba(255, 250, 210, ' + (0.48 * p).toFixed(3) + ')';
      c.fill();
    }

    // 건반 바닥 그림자
    rr(c, -bw * 0.5 + S * 0.025, -bh * 0.5 + S * 0.035, bw, bh, bw * 0.45);
    c.fillStyle = 'rgba(30, 35, 45, 0.28)';
    c.fill();

    // 둥근 광택 실로폰 막대 본체
    rr(c, -bw * 0.5, -bh * 0.5, bw, bh, bw * 0.45);
    c.fillStyle = lin(c, -bw * 0.5, -bh * 0.5, bw * 0.5, bh * 0.5, [
      [0, hi], [0.35, col], [1, sh]
    ]);
    c.fill();
    c.lineWidth = Math.max(1, S * 0.018);
    c.strokeStyle = 'rgba(255, 255, 255, 0.65)';
    c.stroke();

    // 펄스 시 전체 밝기 덧칠
    if (p > 0.01) {
      rr(c, -bw * 0.5, -bh * 0.5, bw, bh, bw * 0.45);
      c.fillStyle = 'rgba(255, 255, 255, ' + (0.38 * p).toFixed(3) + ')';
      c.fill();
    }

    // 상단 광택 하이라이트 띠
    rr(c, -bw * 0.24, -bh * 0.4, bw * 0.22, bh * 0.8, bw * 0.11);
    c.fillStyle = 'rgba(255, 255, 255, 0.55)';
    c.fill();

    // 위아래 은색 나사핀 2개
    var pinY = bh * 0.34, pinR = Math.max(1.6, S * 0.038), j, py;
    for (j = -1; j <= 1; j += 2) {
      py = j * pinY;
      circle(c, S * 0.008, py + S * 0.01, pinR, 'rgba(20, 30, 40, 0.3)');
      circle(c, 0, py, pinR, '#CFD8DC');
      circle(c, -pinR * 0.22, py - pinR * 0.22, pinR * 0.55, '#FFFFFF');
      c.strokeStyle = '#607D8B';
      c.lineWidth = Math.max(0.8, pinR * 0.32);
      c.beginPath();
      c.moveTo(-pinR * 0.45, py - pinR * 0.2);
      c.lineTo(pinR * 0.45, py + pinR * 0.2);
      c.stroke();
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
          drawMetalRails(c, bz, segmentsForSwitch(i), 0.28);
        }
      }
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

    // pulse > 0 이면 기본 원목 레일만 캐시에서 찍고 건반은 동적으로 부드럽게 그려 캐시 남용 방지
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

  // ---- 3. 토이 원목/법랑 기차 (기관차/객차/화물차) ----
  function normalizeTrainKind(kind) {
    if (kind === 'coach' || kind === 'car1') { return 'coach'; }
    if (kind === 'cargo' || kind === 'car2') { return 'cargo'; }
    return 'engine';
  }

  function defaultColorForKind(kind, colorIndex) {
    if (typeof colorIndex === 'number') { return Math.abs(Math.floor(colorIndex)); }
    if (kind === 'diesel') { return 1; }
    if (kind === 'fast') { return 2; }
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
    // 둥근 원목/법랑 본체 그림자 & 베이스
    rr(c, -hl, -hw, hl * 2, hw * 2, 10);
    c.fillStyle = pal.side;
    c.fill();
    rr(c, -hl - 1, -hw - 1.5, hl * 2 - 1, hw * 2 - 2, 10);
    c.fillStyle = lin(c, 0, -hw, 0, hw, [[0, pal.bodyTop], [0.45, pal.bodyMid], [1, pal.bodyBot]]);
    c.fill();

    // 앞쪽 보일러(둥근 실린더 광택) + 금색 띠
    rr(c, -3, -hw * 0.78, hl + 1, hw * 1.56, hw * 0.72);
    c.fillStyle = lin(c, 0, -hw * 0.78, 0, hw * 0.78, [[0, pal.bodyTop], [0.45, pal.bodyMid], [1, pal.bodyBot]]);
    c.fill();
    c.fillStyle = pal.band;
    c.fillRect(6, -hw * 0.76, 3.2, hw * 1.52);
    c.fillRect(18, -hw * 0.72, 2.8, hw * 1.44);
    // 보일러 상단 하이라이트
    rr(c, 1, -hw * 0.56, hl - 7, 3.2, 1.6);
    c.fillStyle = 'rgba(255, 255, 255, 0.45)';
    c.fill();

    // 뒤쪽 크림색 운전실 지붕
    rr(c, -hl + 1, -hw * 0.94, hl * 0.86, hw * 1.88, 7);
    c.fillStyle = pal.side;
    c.fill();
    rr(c, -hl + 1, -hw * 0.98, hl * 0.82, hw * 1.8, 7);
    c.fillStyle = lin(c, 0, -hw, 0, hw, [[0, pal.cabTop], [1, pal.cabBot]]);
    c.fill();
    // 운전실 지붕 창문/결
    rr(c, -hl + 6, -hw * 0.65, hl * 0.52, hw * 1.3, 4);
    c.strokeStyle = 'rgba(130, 95, 55, 0.25)';
    c.lineWidth = 1.2;
    c.stroke();
    c.fillStyle = 'rgba(255, 255, 255, 0.72)';
    c.fillRect(-hl + 6, -hw * 0.82, hl * 0.54, 2.2);

    // 빨간/다크 굴뚝 + 금색 돔
    circle(c, hl * 0.58, 1.2, 6.6, 'rgba(20, 30, 40, 0.3)');
    circle(c, hl * 0.56, 0, 6.5, pal.chimney);
    circle(c, hl * 0.56, 0, 4.3, '#263238');
    circle(c, hl * 0.53, -1.2, 1.5, '#CFD8DC');

    circle(c, hl * 0.16, 0.8, 4.5, '#B8862C');
    circle(c, hl * 0.14, 0, 4.2, pal.band);
    circle(c, hl * 0.11, -1.0, 1.4, '#FFF8E1');

    // 앞쪽 따뜻한 헤드라이트
    circle(c, hl - 1, 0, 5.8, 'rgba(255, 232, 130, 0.45)');
    circle(c, hl - 1.5, 0, 3.6, '#FFE066');
    circle(c, hl - 2.2, -0.8, 1.3, '#FFFFFF');
  }

  function paintCoachBody(c, hl, hw, pal) {
    rr(c, -hl, -hw, hl * 2, hw * 2, 9);
    c.fillStyle = pal.side;
    c.fill();
    rr(c, -hl - 1, -hw - 1.5, hl * 2 - 1, hw * 2 - 2, 9);
    c.fillStyle = lin(c, 0, -hw, 0, hw, [[0, pal.top], [0.5, pal.mid], [1, pal.bot]]);
    c.fill();

    // 파스텔 줄무늬 & 창문 점
    c.fillStyle = pal.stripe;
    c.fillRect(-hl + 4, -hw * 0.8, hl * 2 - 8, hw * 1.6);

    // 둥근 크림색 지붕
    rr(c, -hl + 3, -hw * 0.72, hl * 2 - 6, hw * 1.44, 7);
    c.fillStyle = lin(c, 0, -hw * 0.72, 0, hw * 0.72, [[0, pal.roofTop], [1, pal.roofBot]]);
    c.fill();
    c.fillStyle = 'rgba(255, 255, 255, 0.7)';
    c.fillRect(-hl + 8, -hw * 0.56, hl * 2 - 16, 2);

    // 지붕 통풍구 2개
    circle(c, -hl * 0.4, 0, 3, 'rgba(80, 70, 50, 0.18)');
    circle(c, -hl * 0.4 - 0.5, -0.5, 2.5, '#FFFDF5');
    circle(c, hl * 0.4, 0, 3, 'rgba(80, 70, 50, 0.18)');
    circle(c, hl * 0.4 - 0.5, -0.5, 2.5, '#FFFDF5');
  }

  function paintCargoBody(c, hl, hw, ci) {
    // 원목 화물칸 프레임
    rr(c, -hl, -hw, hl * 2, hw * 2, 7);
    c.fillStyle = '#8D6138';
    c.fill();
    rr(c, -hl - 1, -hw - 1.5, hl * 2 - 1, hw * 2 - 2, 7);
    c.fillStyle = lin(c, 0, -hw, 0, hw, [[0, '#E9CFA0'], [1, '#C99E67']]);
    c.fill();

    // 오목한 안쪽 원목 바닥
    rr(c, -hl + 4, -hw + 4, hl * 2 - 8, hw * 2 - 8, 4);
    c.fillStyle = '#A67A4B';
    c.fill();

    // 나뭇결 판자선
    c.strokeStyle = 'rgba(90, 54, 24, 0.28)';
    c.lineWidth = 1;
    c.beginPath();
    c.moveTo(-hl + 5, 0);
    c.lineTo(hl - 5, 0);
    c.stroke();

    // 실린 브리오 장난감 짐(블록/통나무)
    var blockCols = [
      ['#FF7043', '#4FC3F7', '#FFD54F'],
      ['#81C784', '#FFB74D', '#BA68C8'],
      ['#E57373', '#64B5F6', '#AED581']
    ][ci % 3];
    if (ci % 2 === 0) {
      // 파스텔 원목 블록 3개
      rr(c, -hl + 7, -hw + 6, (hl * 2 - 18) * 0.48, hw - 7, 3);
      c.fillStyle = blockCols[0]; c.fill();
      rr(c, 2, -hw + 6, (hl * 2 - 18) * 0.48, hw - 7, 3);
      c.fillStyle = blockCols[1]; c.fill();
      rr(c, -hl * 0.42, 1, hl * 0.84, hw - 7, 3);
      c.fillStyle = blockCols[2]; c.fill();
      c.fillStyle = 'rgba(255, 255, 255, 0.42)';
      c.fillRect(-hl + 9, -hw + 7.5, (hl * 2 - 22) * 0.45, 2);
      c.fillRect(4, -hw + 7.5, (hl * 2 - 22) * 0.45, 2);
    } else {
      // 동글동글 통나무 3개 묶음
      var ly = [-hw * 0.42, 0, hw * 0.42], i;
      for (i = 0; i < 3; i++) {
        rr(c, -hl + 7, ly[i] - 3.6, hl * 2 - 14, 7.2, 3.6);
        c.fillStyle = lin(c, 0, ly[i] - 3.6, 0, ly[i] + 3.6, [[0, '#DFB37B'], [1, '#9E6B3B']]);
        c.fill();
        circle(c, hl - 8, ly[i], 3.2, '#F4DBB3');
      }
      c.fillStyle = '#E53935';
      c.fillRect(-2, -hw + 5, 4, hw * 2 - 10);
    }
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
    // 부드러운 바닥 그림자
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
      // 바퀴 테두리
      c.fillStyle = '#263238';
      for (i = 0; i < count; i++) {
        x = positions[i];
        rr(c, x - 5.2, y - 2.4, 10.4, 4.8, 2);
        c.fill();
        c.fillStyle = isEngine ? '#E53935' : '#546E7A';
        c.fillRect(x - 3.6, y - 1.3, 7.2, 2.6);
        c.fillStyle = '#263238';
      }
      // 기관차 움직이는 은색 연결봉
      if (isEngine) {
        c.strokeStyle = '#ECEFF1';
        c.lineWidth = 2.2;
        c.lineCap = 'round';
        c.beginPath();
        c.moveTo(positions[0] + rodOffX, y + side * (1.2 + rodOffY * 0.4));
        c.lineTo(positions[2] + rodOffX, y + side * (1.2 + rodOffY * 0.4));
        c.stroke();
        c.fillStyle = '#FFD54F';
        for (i = 0; i < count; i++) {
          circle(c, positions[i] + rodOffX, y + side * (1.2 + rodOffY * 0.4), 1.4, '#FFD54F');
        }
      }
    }
  }

  function drawTrainCar(ctx, kind, len, wid, opt) {
    if (!ctx || len <= 0 || wid <= 0) { return; }
    opt = opt || {};
    var normKind = normalizeTrainKind(kind);
    var ci = defaultColorForKind(kind, opt.colorIndex);
    var bounce = typeof opt.bounce === 'number' ? opt.bounce : 0;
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
    var bSy = 1 + bounce * 0.05;
    var bSx = 1 / bSy;

    ctx.save();
    ctx.translate(0, -Math.abs(bounce) * wid * 0.04);
    ctx.scale(sx * bSx, sy * bSy);
    drawAnimatedWheelsAndRods(ctx, entry.bw * 0.5, entry.bh * 0.5, wheelPhase, normKind === 'engine');
    ctx.drawImage(entry.cv, -entry.w * 0.5, -entry.h * 0.5, entry.w, entry.h);
    ctx.restore();
  }

  // ---- 4. 디오라마 오브젝트 (역, 집, 나무, 연못, 터널 베이스/탑) ----
  function renderStationCanvas(bz) {
    var dpr = getDpr(), pad = Math.ceil(bz * 0.34), w = bz + pad * 2, h = bz + pad * 2;
    var cv = makeCanvas(w * dpr, h * dpr);
    if (!cv) { return null; }
    var c = cv.getContext('2d'), k = bz / 86;
    c.setTransform(dpr, 0, 0, dpr, 0, 0);
    c.translate(w * 0.5, h * 0.5);

    var l = -bz * 0.5, t = -bz * 0.5;
    var roofTop = t - bz * 0.22, roofH = bz * 0.44;
    var platTop = roofTop + roofH - 4 * k, platH = bz * 0.18;

    // 역사 바닥 그림자 + 크림색 벽
    rr(c, l - 4 * k, roofTop + 5 * k, bz + 10 * k, roofH, 7 * k);
    c.fillStyle = 'rgba(25, 58, 34, 0.3)'; c.fill();
    rr(c, l - 5 * k, roofTop, bz + 10 * k, roofH, 7 * k);
    c.fillStyle = '#ECE2CE'; c.fill();

    // 빨간 박공 지붕 (위·아래 사면)
    rr(c, l - 5 * k, roofTop, bz + 10 * k, roofH * 0.52, 7 * k);
    c.fillStyle = lin(c, 0, roofTop, 0, roofTop + roofH * 0.52, [[0, '#FF7D6B'], [1, '#E5483A']]); c.fill();
    rr(c, l - 5 * k, roofTop + roofH * 0.48, bz + 10 * k, roofH * 0.52, 7 * k);
    c.fillStyle = lin(c, 0, roofTop + roofH * 0.48, 0, roofTop + roofH, [[0, '#CF3A2F'], [1, '#A4261F']]); c.fill();
    // 지붕 용마루 & 하이라이트
    c.fillStyle = 'rgba(255, 255, 255, 0.42)';
    c.fillRect(l - 1 * k, roofTop + 3 * k, bz + 2 * k, 2.2 * k);
    c.fillStyle = '#FFF5E1';
    c.fillRect(l - 4 * k, roofTop + roofH * 0.48, bz + 8 * k, 2 * k);

    // 나무 데크 승강장 + 안전 노란 띠 (지붕 앞쪽 선로변에 또렷이 배치)
    rr(c, l + 4 * k, platTop + 3.5 * k, bz - 6 * k, platH, 3.5 * k);
    c.fillStyle = 'rgba(28, 60, 35, 0.28)'; c.fill();
    rr(c, l + 2 * k, platTop, bz - 4 * k, platH, 3.5 * k);
    c.fillStyle = lin(c, 0, platTop, 0, platTop + platH, [[0, '#F0DCB8'], [1, '#CCA976']]); c.fill();
    c.strokeStyle = 'rgba(130, 90, 45, 0.34)';
    c.lineWidth = Math.max(0.8, 1 * k);
    c.beginPath();
    c.moveTo(l + 5 * k, platTop + platH * 0.45);
    c.lineTo(l + bz - 5 * k, platTop + platH * 0.45);
    c.stroke();
    c.fillStyle = '#F4C542';
    c.fillRect(l + 5 * k, platTop + platH - 3.2 * k, bz - 10 * k, 2.4 * k);

    // 박공 중앙 역 시계
    var clkY = roofTop + roofH * 0.49;
    circle(c, 1 * k, clkY + 1.5 * k, 9 * k, 'rgba(40, 20, 15, 0.28)');
    circle(c, 0, clkY, 8.8 * k, '#FFFDF7');
    circle(c, 0, clkY, 6.4 * k, '#EDE4CF');
    c.strokeStyle = '#3E464F';
    c.lineWidth = Math.max(1.2, 1.8 * k);
    c.lineCap = 'round';
    c.beginPath();
    c.moveTo(0, clkY); c.lineTo(0, clkY - 4 * k);
    c.moveTo(0, clkY); c.lineTo(3.2 * k, clkY + 1.3 * k);
    c.stroke();

    return { cv: cv, w: w, h: h, bz: bz };
  }

  function renderHouseCanvas(bz, ci) {
    var dpr = getDpr(), pad = Math.ceil(bz * 0.16), w = bz + pad * 2, h = bz + pad * 2;
    var cv = makeCanvas(w * dpr, h * dpr);
    if (!cv) { return null; }
    var c = cv.getContext('2d'), pal = HOUSE_PALETTES[ci % HOUSE_PALETTES.length];
    c.setTransform(dpr, 0, 0, dpr, 0, 0);
    c.translate(w * 0.5, h * 0.5);

    var hw = bz * 0.68, hh = bz * 0.56, l = -hw * 0.5, t = -hh * 0.5, i;
    rr(c, l + bz * 0.05, t + bz * 0.07, hw, hh, bz * 0.07);
    c.fillStyle = 'rgba(26, 62, 36, 0.28)'; c.fill();

    // 크림 & 따뜻한 벽돌 외벽
    rr(c, l - 2, t - 2, hw + 4, hh + 5, bz * 0.06);
    c.fillStyle = pal.wall; c.fill();
    rr(c, l - 2, t + hh * 0.68, hw + 4, hh * 0.34, bz * 0.05);
    c.fillStyle = pal.trim; c.fill();

    // 작은 창문(따뜻한 불빛)
    var winW = hw * 0.22, winH = hh * 0.16;
    rr(c, l + hw * 0.16, t + hh * 0.74, winW, winH, 2);
    c.fillStyle = '#FFE57F'; c.fill();
    rr(c, l + hw * 0.62, t + hh * 0.74, winW, winH, 2);
    c.fillStyle = '#FFE57F'; c.fill();

    // 지붕 앞/뒤 사면
    rr(c, l, t, hw, hh * 0.44, bz * 0.05);
    c.fillStyle = lin(c, 0, t, 0, t + hh * 0.44, [[0, pal.roofLight], [1, pal.roofMid]]); c.fill();
    rr(c, l, t + hh * 0.42, hw, hh * 0.42, bz * 0.05);
    c.fillStyle = lin(c, 0, t + hh * 0.42, 0, t + hh * 0.84, [[0, pal.roofMid], [1, pal.roofDark]]); c.fill();

    c.fillStyle = 'rgba(255, 255, 255, 0.4)';
    c.fillRect(l + 3, t + 2, hw - 6, 2);
    c.strokeStyle = 'rgba(60, 25, 15, 0.12)';
    c.lineWidth = 1;
    for (i = 1; i < 5; i++) {
      c.beginPath();
      c.moveTo(l + (i * hw) / 5, t + 3);
      c.lineTo(l + (i * hw) / 5, t + hh * 0.4);
      c.stroke();
    }

    // 굴뚝
    var chSize = Math.max(6, bz * 0.13);
    rr(c, l + hw * 0.68 + 2, t + 5, chSize, chSize, 2);
    c.fillStyle = 'rgba(25, 55, 35, 0.28)'; c.fill();
    rr(c, l + hw * 0.68, t + 3, chSize, chSize, 2);
    c.fillStyle = '#A65F4B'; c.fill();
    c.fillStyle = '#3B3633';
    c.fillRect(l + hw * 0.68 + chSize * 0.25, t + 3 + chSize * 0.25, chSize * 0.5, chSize * 0.5);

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
    // 바닥 그림자
    ell(c, r * 0.3, r * 0.52, r * 1.25, r * 1.05, 'rgba(28, 72, 36, 0.26)');
    // 작은 나무 기둥
    rr(c, -r * 0.16, r * 0.48, r * 0.32, r * 0.56, r * 0.12);
    c.fillStyle = '#8B5E3C'; c.fill();
    // 몽글몽글 꽃구름 실루엣 어두운 잎(바깥으로 뻗음)
    for (i = 0; i < n; i++) {
      a = (i * TAU) / n + ci * 0.45;
      px = Math.cos(a) * r * 0.62;
      py = Math.sin(a) * r * 0.56 - r * 0.05;
      lr = r * (0.56 + (i % 2) * 0.08);
      circle(c, px, py, lr, pal[0]);
    }
    circle(c, 0, -r * 0.05, r * 0.88, pal[0]);
    // 중간 겹 잎
    for (i = 0; i < n; i++) {
      a = (i * TAU) / n + ci * 0.45 + 0.3;
      px = Math.cos(a) * r * 0.50;
      py = Math.sin(a) * r * 0.45 - r * 0.1;
      lr = r * (0.48 + (i % 2) * 0.06);
      circle(c, px, py, lr, pal[1]);
    }
    // 밝은 상단 수관
    circle(c, -r * 0.16, -r * 0.24, r * 0.72, rad(c, -r * 0.28, -r * 0.36, r * 0.85, [[0, pal[2]], [1, pal[1]]]));
    circle(c, -r * 0.36, -r * 0.42, r * 0.16, 'rgba(255, 255, 255, 0.44)');
    circle(c, r * 0.2, -r * 0.12, r * 0.1, 'rgba(255, 255, 255, 0.28)');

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
    ell(c, -0.5, -0.5, rx + 2.5, ry + 2.5, '#F6ECC6');

    ell(c, 0, 0, rx, ry, '#4DA6DB');
    ell(c, 1.5, 2, rx * 0.88, ry * 0.86, '#79CDF2');
    ell(c, 3, 4, rx * 0.62, ry * 0.58, '#A9E5FB');

    // 귀여운 연잎 2개 + 작은 연꽃
    var lr = Math.max(3, bz * 0.08);
    ell(c, rx * 0.42, -ry * 0.12, lr, lr * 0.78, '#4CAF50');
    ell(c, rx * 0.42 - 1, -ry * 0.12 - 1, lr * 0.72, lr * 0.54, '#81C784');
    circle(c, rx * 0.42 - 1, -ry * 0.12 - 1.5, lr * 0.34, '#FFB3CF');

    ell(c, -rx * 0.48, ry * 0.3, lr * 0.78, lr * 0.6, '#4CAF50');
    ell(c, -rx * 0.48 - 0.8, ry * 0.3 - 0.8, lr * 0.55, lr * 0.42, '#81C784');

    return { cv: cv, w: w, h: h, bz: bz };
  }

  function renderTunnelBaseCanvas(bz, rot) {
    var dpr = getDpr(), pad = Math.ceil(bz * 0.16), w = bz + pad * 2, h = bz + pad * 2;
    var cv = makeCanvas(w * dpr, h * dpr);
    if (!cv) { return null; }
    var c = cv.getContext('2d');
    c.setTransform(dpr, 0, 0, dpr, 0, 0);
    c.translate(w * 0.5, h * 0.5);
    if (rot % 2 === 1) { c.rotate(Math.PI * 0.5); }

    var hw = bz * 0.48, hh = bz * 0.44;
    // 터널 아래 어두운 돌바닥 및 측벽 기초
    rr(c, -hw, -hh, hw * 2, hh * 2, bz * 0.14);
    c.fillStyle = 'rgba(30, 42, 34, 0.25)'; c.fill();
    rr(c, -hw * 0.96, -hh * 0.72, hw * 1.92, hh * 1.44, bz * 0.08);
    c.fillStyle = '#4A525A'; c.fill();
    // 안쪽 레일 자리 그림자
    c.fillStyle = '#2B3138';
    c.fillRect(-hw * 0.94, -hh * 0.48, hw * 1.88, hh * 0.96);

    return { cv: cv, w: w, h: h, bz: bz };
  }

  function renderTunnelTopCanvas(bz, rot) {
    var dpr = getDpr(), pad = Math.ceil(bz * 0.18), w = bz + pad * 2, h = bz + pad * 2;
    var cv = makeCanvas(w * dpr, h * dpr);
    if (!cv) { return null; }
    var c = cv.getContext('2d'), k = bz / 86, side, i;
    c.setTransform(dpr, 0, 0, dpr, 0, 0);
    c.translate(w * 0.5, h * 0.5);
    if (rot % 2 === 1) { c.rotate(Math.PI * 0.5); }
    c.scale(k, k);

    // 그림자 + 풀 덮인 언덕 돔
    rr(c, -43 + 4, -39 + 6, 86, 78, 20);
    c.fillStyle = 'rgba(25, 60, 35, 0.28)'; c.fill();
    rr(c, -43, -39, 86, 78, 20);
    c.fillStyle = '#6FA05B'; c.fill();
    c.save();
    rr(c, -43, -39, 86, 78, 20);
    c.clip();
    c.fillStyle = rad(c, -20, -14, 72, [[0, '#C4EC96'], [0.55, '#8FCF72'], [1, '#5BA35A']]);
    c.fillRect(-55, -50, 110, 100);
    c.fillStyle = 'rgba(38, 86, 48, 0.22)';
    c.fillRect(-55, 25, 110, 25);
    c.restore();

    // 언덕 위 작은 돌 & 꽃 디테일
    ell(c, -8, -21, 8.5, 5.5, '#A9AEB3'); ell(c, -10, -23, 4.5, 2.8, '#DCE0E3');
    ell(c, 8, 16, 7.5, 4.8, '#A9AEB3'); ell(c, 6, 14.5, 3.8, 2.2, '#DCE0E3');
    circle(c, 10, -18, 2.4, '#FFFDF5'); circle(c, -16, 14, 2.4, '#FFD95A');

    // 양쪽 돌 아치 입구
    for (i = 0; i < 2; i++) {
      side = i ? -1 : 1;
      c.save();
      c.scale(side, 1);
      rr(c, 20, -28, 20, 56, 6);
      c.fillStyle = '#8A8574'; c.fill();
      rr(c, 19, -29, 19, 55, 6);
      c.fillStyle = '#D7D1BE'; c.fill();
      rr(c, 25, -21, 15, 42, 5);
      c.fillStyle = lin(c, 25, 0, 40, 0, [[0, '#14181E'], [1, '#3E4550']]); c.fill();
      c.fillStyle = 'rgba(255, 255, 255, 0.55)';
      c.fillRect(22, -26, 14, 2);
      c.restore();
    }

    return { cv: cv, w: w, h: h, bz: bz };
  }

  function drawObject(ctx, type, px, py, z, opt) {
    if (!ctx || z <= 0) { return; }
    opt = opt || {};
    var bz = getBucketZ(z);
    var ci = typeof opt.colorIndex === 'number' ? Math.abs(Math.floor(opt.colorIndex)) : 0;
    var r = normRot(opt.rot);
    var sway = typeof opt.sway === 'number' ? opt.sway : 0;
    var phase = typeof opt.phase === 'number' ? opt.phase : 0;

    var key = 'obj:' + type + ':' + bz + ':' + (type === 'house' || type === 'tree' ? ci % 3 : (type === 'tunnelBase' || type === 'tunnelTop' ? r % 2 : 0));
    var entry = cacheGet(key);
    if (!entry) {
      if (type === 'station') { entry = renderStationCanvas(bz); }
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
    var cx = px + z * 0.5, cy = py + z * 0.5;

    ctx.save();
    if (type === 'tree' && sway) {
      ctx.translate(cx, py + z * 0.78);
      ctx.rotate(sway * 0.14);
      ctx.drawImage(entry.cv, -dw * 0.5, -dh * 0.5 - z * 0.28, dw, dh);
    } else if (type === 'station' && (r % 2 === 1)) {
      ctx.translate(cx, cy);
      ctx.transform(0, 1, 1, 0, 0, 0);
      ctx.drawImage(entry.cv, -dw * 0.5, -dh * 0.5, dw, dh);
    } else {
      ctx.drawImage(entry.cv, cx - dw * 0.5, cy - dh * 0.5, dw, dh);
    }

    // 연못 잔물결 반짝임(선택 phase 반영)
    if (type === 'pond') {
      var rx = z * 0.42, ry = z * 0.3, shift = Math.sin(phase) * z * 0.025, i;
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.72)';
      ctx.lineWidth = Math.max(1.2, z * 0.022);
      ctx.lineCap = 'round';
      for (i = 0; i < 3; i++) {
        ctx.beginPath();
        ctx.arc(cx - rx * 0.28 + i * rx * 0.32 + shift, cy - ry * 0.08 + i * z * 0.025, z * 0.085, Math.PI * 1.15, Math.PI * 1.85);
        ctx.stroke();
      }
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
    // 말풍선 바닥 그림자
    rr(ctx, bx - bw * 0.5 + 1.5, by - bh * 0.5 + 2.2, bw, bh, r);
    ctx.fillStyle = 'rgba(25, 45, 35, 0.22)';
    ctx.fill();

    // 둥근 흰 말풍선 본체 + 꼬리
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
      // 빨강/주황 물음표(?) + 끊긴 레일 표시
      var u = bh * 0.28;
      ctx.strokeStyle = '#FF5722';
      ctx.lineWidth = Math.max(2, bw * 0.095);
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.arc(bx - u * 0.05, by - u * 0.32, u * 0.42, Math.PI * 1.05, Math.PI * 0.3, false);
      ctx.lineTo(bx - u * 0.05, by + u * 0.28);
      ctx.stroke();
      circle(ctx, bx - u * 0.05, by + u * 0.68, Math.max(1.4, bw * 0.055), '#FF9800');
      // 작은 끊긴 레일 점선 2조각
      ctx.strokeStyle = '#90A4AE';
      ctx.lineWidth = Math.max(1.2, bw * 0.05);
      ctx.beginPath();
      ctx.moveTo(bx - bw * 0.32, by + bh * 0.25); ctx.lineTo(bx - bw * 0.18, by + bh * 0.25);
      ctx.moveTo(bx + bw * 0.18, by + bh * 0.25); ctx.lineTo(bx + bw * 0.32, by + bh * 0.25);
      ctx.stroke();
    } else {
      // 하늘색 물방울(땀) 아이콘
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

  root.TrainSprites = {
    NOTE_COLORS: NOTE_COLORS,
    getGrassTile: getGrassTile,
    drawTrack: drawTrack,
    drawTrainCar: drawTrainCar,
    drawObject: drawObject,
    drawThought: drawThought,
    clearCache: clearCache
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = root.TrainSprites;
  }
})(typeof self !== 'undefined' ? self : (typeof window !== 'undefined' ? window : this));
