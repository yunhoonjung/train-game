/* 격자, 조각 표, 기하, 연결/덩어리, 스마트 자동연결, 열린 끝점, 경로 미리보기. DOM을 쓰지 않는다.
   전역: window.TrainBoard (Node는 require)
   의존: TrainGrid(js/grid.js)

   단위: 칸(칸 1개 = 1, 칸 (x,y)의 가운데 = (x+0.5, y+0.5)). 방향(4각): 0 위, 1 오른쪽, 2 아래, 3 왼쪽.
   fixed(fx) 상태는 조각 객체의 비열거 속성이 아니라 board 내부 fixedKeys 표로 명시적으로 관리한다.

   모듈 함수:
     create(opt)                     opt {w, h, shape} → board
     SHAPES, ICON_COUNT, NAME_MAX, NOTE_COUNT, LEGACY_Y
     linkGeometry(shape, a, b), pointAt(geometry, f)
     pieceLinks(shape, piece), rotations(shape, type), samePiece(a, b)
     footprint(x, y, t, r)           다중 칸 발자국 [{x, y}, ...] (station/tunnel 2칸, grandStation 3×2/2×3 6칸, r%2 가로/세로)
     specFromMask(mask, opt?)        4방향 비트마스크(N1,E2,S4,W8) → {t, r} (16케이스 진리표)
     makeRng(seed)                   seed 정수 → function() 0 이상 1 미만

   board 공개 함수:
     inside(x, y), get(x, y), setCell(x, y, piece, isFx), isFixed(x, y)
     footprint(x, y, t, r), footprintOf(x, y), isMulti(typeOrPiece), canPlaceFootprint(x, y, type, r, ignoreOwnerKey?, blockedFn?)
     auxAt(x, y), ownerOf(x, y), setAux(ax, ay, px, py, owned), clearAux(ax, ay), auxCellsOf(px, py)
     underAt(x, y), setUnder(x, y, info), clearUnder(x, y), structureAt(x, y)
     eachPiece(fn), eachIn(x0, y0, x1, y1, fn), stations(), nearestTrack(px, py)
     opp(d), exitFor(x, y, from), facing(x, y, d), connected(x, y, d), connectedEnds(c)
     dirTo(a, b), swDef(p), openLinks(p, s), isStraightLike(p), kindOf(p), isStation(p)
     makePiece(type, r, old), bestRotation(x, y, type, blockedFn?), geometry(a, b)
     component(x, y), refreshComponents(onJoined), dirty(), markDirty(x, y), markAllDirty(), touchComp()
     setSwitchReader(fn)             fn(x, y) → 열린 길 배열 또는 null (분기 상태 반영)
     smartSpec(x, y, opt?)           빈 칸(x,y) 스마트 자동연결 결과 {t, r, mask}
     cycleSpecs(x, y, opt?)          인접 연결 가능한 straight/curve/cross 후보 목록 [{t, r}, ...]
     openEnds()                      열린 끝점 배열 [{x, y, dir, ux, uy, px, py, ringX, ringY, nx, ny}]
     previewPath(startEnd, toX, toY, opt?)  직교 최단(회피) 경로 및 스냅/예산 계산
     isGrandStation(p), pieceCost(p), stationTheme(x, y), stationZone(x, y), stationAtTrack(x, y), stationComponents(x, y)
     loadPieces(list, fixed, fxList), loadStations(list), loadAux(list), loadUnder(list), dumpPiecesAndFixed(), dumpAux(), dumpUnder(), isLegacyY(x, y), reset(w, h) */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) { module.exports = factory(require('./grid.js')); }
  else { root.TrainBoard = factory(root.TrainGrid); }
})(this, function (TrainGrid) {
  'use strict';

  var EPS = 1e-9;
  var ICON_COUNT = 12, NAME_MAX = 12;
  var NOTE_COUNT = 7;            // 음악 선로의 음 수(도레미파솔라시)
  var LEGACY_Y = { 5: 1, 6: 1, 7: 0 };   // 옛 Y분기 저장 번호 → 곧은 레일 회전 보정
  var PATH_MAX_LEN = 20;         // 끝점 끌어잇기 한 번의 최대 길이(칸)
  var SNAP_RADIUS = 0.65;        // 끝점 자석 스냅 반경(칸)
  var RING_OFFSET = 0.78;        // 칸 중심에서 자석 고리 중심까지(경계 0.5 + 바깥쪽 0.28)
  var BFS_MARGIN = 3;            // 장애물 우회 탐색 여유(칸)
  var BFS_MAX_NODES = 600;       // 탐색 상한

  /* 4방향 비트마스크 → 조각과 회전 (N=1, E=2, S=4, W=8). curve.links=[[0,1]] 기준. */
  var MASK_SPEC = {
    0: null,                        // 이웃 없음: lastDir 기준 straight
    1: { t: 'straight', r: 1 },     // N
    2: { t: 'straight', r: 0 },     // E
    3: { t: 'curve', r: 0 },        // N+E
    4: { t: 'straight', r: 1 },     // S
    5: { t: 'straight', r: 1 },     // N+S
    6: { t: 'curve', r: 1 },        // E+S
    7: { t: 'cross', r: 0 },        // N+E+S
    8: { t: 'straight', r: 0 },     // W
    9: { t: 'curve', r: 3 },        // W+N
    10: { t: 'straight', r: 0 },    // E+W
    11: { t: 'cross', r: 0 },       // N+E+W
    12: { t: 'curve', r: 2 },       // S+W
    13: { t: 'cross', r: 0 },       // N+S+W
    14: { t: 'cross', r: 0 },       // E+S+W
    15: { t: 'cross', r: 0 }        // N+E+S+W
  };

  /* 타일 모양과 조각 표. no는 저장 형식 번호라 바꾸거나 재사용하지 않는다. */
  var SHAPES = {
    square: {
      n: 4,
      units: [[0, -1], [1, 0], [0, 1], [-1, 0]],
      pieces: {
        straight: { links: [[1, 3]], no: 0, c: 'rail' },
        curve: { links: [[0, 1]], no: 1, c: 'rail' },
        station: { links: [[1, 3]], no: 2, onStraight: true, station: true, c: 'obj', fp: [[0, 0], [1, 0]] },
        tunnel: { links: [[1, 3]], no: 3, onStraight: true, c: 'obj', fp: [[0, 0], [1, 0]] },
        cross: { links: [[1, 3], [0, 2]], no: 4, c: 'rail', sw: { states: [[[1, 3], [0, 2]], [[0, 3], [1, 2]], [[0, 1], [2, 3]]] } },
        mu: { links: [[1, 3]], no: 8, onStraight: true, c: 'rail', note: true },
        grandStation: { links: [[1, 3]], no: 9, station: true, grand: true, c: 'obj', budgetCost: 2, fp: [[0, 0], [1, 0], [2, 0], [0, 1], [1, 1], [2, 1]] }
      },
      cross: 'cross',
      byTurn: { 1: 'curve', 2: 'straight' },
      neighbor: function (x, y, d) {
        return { x: x + this.units[d][0], y: y + this.units[d][1] };
      },
      center: function (x, y) { return { x: x + 0.5, y: y + 0.5 }; },
      cellAt: function (px, py) { return { x: Math.floor(px), y: Math.floor(py) }; },
      distance: function (a, b) { return Math.abs(a.x - b.x) + Math.abs(a.y - b.y); },
      near: function (cell, px, py, margin) {
        return Math.max(Math.abs(px - cell.x - 0.5), Math.abs(py - cell.y - 0.5)) <= 0.5 + margin;
      },
      clamp: function (px, py, w, h) {
        return {
          x: Math.min(Math.max(px, 0), w - 1e-6),
          y: Math.min(Math.max(py, 0), h - 1e-6)
        };
      }
    }
  };

  function has(obj, key) { return Object.prototype.hasOwnProperty.call(obj, key); }
  function isNum(v) { return typeof v === 'number' && isFinite(v); }
  function isInt(v) { return isNum(v) && Math.floor(v) === v; }
  function isArray(v) { return Object.prototype.toString.call(v) === '[object Array]'; }
  function byNumber(a, b) { return a - b; }
  function sameCell(a, b) { return a.x === b.x && a.y === b.y; }
  function sameLink(l, a, b) { return (l[0] === a && l[1] === b) || (l[0] === b && l[1] === a); }
  function samePiece(a, b) {
    if (a === b) { return true; }
    return !!(a && b && a.t === b.t && a.r === b.r && a.i === b.i && a.n === b.n);
  }
  function popCount(mask) {
    var m = mask, c = 0;
    while (m) { c += m & 1; m >>= 1; }
    return c;
  }

  function pieceLinks(shape, piece) {
    return shape.pieces[piece.t].links.map(function (l) {
      return [(l[0] + piece.r) % shape.n, (l[1] + piece.r) % shape.n];
    });
  }

  function linkKey(shape, piece) {
    return pieceLinks(shape, piece).map(function (l) {
      return Math.min(l[0], l[1]) + '-' + Math.max(l[0], l[1]);
    }).sort().join();
  }

  function rotations(shape, type) {
    var first = linkKey(shape, { t: type, r: 0 });
    var r = 1;
    while (r < shape.n && linkKey(shape, { t: type, r: r }) !== first) { r++; }
    return r;
  }

  function normVert(r) {
    var ri = isNum(r) ? Math.round(r) : 0;
    return (((ri % 2) + 2) % 2) === 1;
  }

  var STRUCTURE_TYPES = { station: 1, grandStation: 1, tunnel: 1, house: 1, tree: 1, pond: 1 };
  var ROTATABLE_TYPES = { station: 1, grandStation: 1, tunnel: 1 };

  /* 다중 칸 발자국 [{x, y}, ...]. station/tunnel은 가로/세로 2칸, grandStation은 가로 3×2 / 세로 2×3(6칸). */
  function footprint(x, y, t, r, shapeOpt) {
    var shape = shapeOpt || SHAPES.square;
    var def = t && has(shape.pieces, t) ? shape.pieces[t] : null;
    var fp = def && def.fp, vert, out = [], k;
    if (!fp) { return [{ x: x, y: y }]; }
    vert = normVert(r);
    for (k = 0; k < fp.length; k++) {
      out.push(vert ? { x: x + fp[k][1], y: y + fp[k][0] } : { x: x + fp[k][0], y: y + fp[k][1] });
    }
    return out;
  }

  /* 변 a에서 변 b로 가는 길의 모양(칸 가운데가 0,0). */
  function linkGeometry(shape, a, b) {
    var ua = shape.units[a], ub = shape.units[b];
    var g = {
      arc: false, len: 1, heading: Math.atan2(-ua[1], -ua[0]),
      x0: ua[0] / 2, y0: ua[1] / 2, x1: ub[0] / 2, y1: ub[1] / 2
    };
    if ((a + shape.n / 2) % shape.n === b) { return g; }
    var phi = Math.acos(ua[0] * ub[0] + ua[1] * ub[1]);
    var far = 0.5 / (Math.cos(phi / 2) * Math.cos(phi / 2)) / 2;
    g.arc = true;
    g.sweep = Math.PI - phi;
    g.sign = (-ua[0] * ub[1] + ua[1] * ub[0]) > 0 ? 1 : -1;
    g.cx = (ua[0] + ub[0]) * far;
    g.cy = (ua[1] + ub[1]) * far;
    g.r = Math.tan(phi / 2) / 2;
    g.len = g.r * g.sweep;
    g.start = Math.atan2(g.y0 - g.cy, g.x0 - g.cx);
    g.end = g.start + g.sign * g.sweep;
    g.ccw = g.sign < 0;
    return g;
  }

  /* 길 위의 비율 f(0~1) 지점. 반환 {x, y, angle} */
  function pointAt(g, f) {
    if (!g.arc) {
      return { x: g.x0 + (g.x1 - g.x0) * f, y: g.y0 + (g.y1 - g.y0) * f, angle: g.heading };
    }
    var t = g.start + g.sign * g.sweep * f;
    return {
      x: g.cx + Math.cos(t) * g.r, y: g.cy + Math.sin(t) * g.r,
      angle: g.heading + g.sign * g.sweep * f
    };
  }

  /* 시드 난수(Park-Miller). */
  function makeRng(seed) {
    var M = 2147483647;
    var s = Math.floor(Math.abs(isNum(seed) ? seed : 1)) % M;
    if (s === 0) { s = 1; }
    return function () {
      s = (s * 16807) % M;
      return (s - 1) / (M - 1);
    };
  }

  // allowed 배열이 주어지면 포함 여부 확인, 생략 시 모두 허용('switch'는 'cross' 별칭)
  function isAllowed(opt, type) {
    if (!opt) { return true; }
    if (type === 'cross') {
      if (isArray(opt.allowed)) {
        if (opt.allowed.indexOf('switch') >= 0) { return true; }
        if (opt.allowCross === false) { return false; }
        return opt.allowed.indexOf('cross') >= 0;
      }
      return opt.allowCross !== false;
    }
    if (!isArray(opt.allowed)) { return true; }
    return opt.allowed.indexOf(type) >= 0;
  }

  // 두 방향(0~3)을 잇는 straight 또는 curve 반환
  function specForPair(d0, d1) {
    var mask = (1 << d0) | (1 << d1);
    var sp = MASK_SPEC[mask];
    return sp ? { t: sp.t, r: sp.r } : { t: 'straight', r: 0 };
  }

  /* 4방향 비트마스크(0~15)를 조각 {t, r}로 변환한다.
     opt {lastDir 0|1, allowCross bool, allowed string[], priorityDirs number[]} */
  function specFromMask(mask, opt) {
    var m = mask & 15;
    var lastDir = opt && opt.lastDir === 1 ? 1 : 0;
    var allowCross = opt ? isAllowed(opt, 'cross') : true;
    var allowStraight = opt ? isAllowed(opt, 'straight') : true;
    var allowCurve = opt ? isAllowed(opt, 'curve') : true;
    var base = MASK_SPEC[m], dirs, d, prio, k, pair;

    if (m === 0) {
      return allowStraight ? { t: 'straight', r: lastDir } : (allowCurve ? { t: 'curve', r: 0 } : { t: 'cross', r: 0 });
    }
    if (popCount(m) >= 3) {
      if (allowCross) { return { t: 'cross', r: 0 }; }
      dirs = [];
      prio = opt && isArray(opt.priorityDirs) ? opt.priorityDirs : [];
      for (k = 0; k < prio.length && dirs.length < 2; k++) {
        d = prio[k];
        if ((m & (1 << d)) && dirs.indexOf(d) < 0) { dirs.push(d); }
      }
      for (d = 0; d < 4 && dirs.length < 2; d++) {
        if ((m & (1 << d)) && dirs.indexOf(d) < 0) { dirs.push(d); }
      }
      pair = specForPair(dirs[0], dirs[1]);
      if ((pair.t === 'straight' && allowStraight) || (pair.t === 'curve' && allowCurve)) { return pair; }
      return allowStraight ? { t: 'straight', r: lastDir } : { t: 'curve', r: 0 };
    }
    if (base.t === 'straight' && !allowStraight) {
      for (d = 0; d < 4; d++) {
        if (m & (1 << d)) { return { t: 'curve', r: d }; }
      }
    }
    if (base.t === 'curve' && !allowCurve) {
      return { t: 'straight', r: (m & 1) || (m & 4) ? 1 : 0 };
    }
    return { t: base.t, r: base.r };
  }

  function create(opts) {
    opts = opts || {};
    var shape = SHAPES[opts.shape || 'square'];
    if (!shape) { throw new Error('unknown shape'); }
    var n = shape.n;
    var w = opts.w || 12, h = opts.h || 7;
    var grid = TrainGrid.create(w, h);
    var stationKeys = {};
    var fixedKeys = {};            // 명시적 fixed 칸 맵 (key → true)
    var aux = {};                  // 보조 점유 맵 (secKey → {owner: primKey, owned: bool})
    var under = {};                // 기물 아래 오버랩된 원본 직선 레일 (key → {t, r, fx})
    var legacyY = {};              // 불러오다 곧은 레일로 바꾼 옛 Y분기 칸 번호
    var comp = {}, compNext = 0, compDirty = true;
    var dirtyBox = null;
    var switchReader = null;       // sim이 등록하는 열린 길 조회 함수(x, y) → [[a,b],...] | null
    var geo = [];
    var byNo = {};
    var i, j, name;

    for (i = 0; i < n; i++) {
      geo.push([]);
      for (j = 0; j < n; j++) { geo[i].push(i === j ? null : linkGeometry(shape, i, j)); }
    }
    for (name in shape.pieces) { if (has(shape.pieces, name)) { byNo[shape.pieces[name].no] = name; } }

    var board = { shape: shape, w: w, h: h, n: n, geo: geo, byNo: byNo };

    function keyOf(x, y) { return y * w + x; }
    function keyX(key) { return key % w; }
    function keyY(key) { return (key - key % w) / w; }
    function inside(x, y) { return grid.inside(x, y); }
    function get(x, y) { return grid.get(x, y); }
    function atKey(key) { return grid.get(keyX(key), keyY(key)); }
    function isStation(p) { return !!(p && shape.pieces[p.t].station); }
    function isGrandStation(p) { return !!(p && shape.pieces[p.t].grand); }
    function isMulti(tOrP) {
      var t = typeof tOrP === 'string' ? tOrP : (tOrP ? tOrP.t : null);
      return !!(t && has(shape.pieces, t) && shape.pieces[t].fp);
    }
    function boardFootprint(x, y, t, r) { return footprint(x, y, t, r, shape); }
    function auxAt(x, y) {
      var key = keyOf(x, y), entry;
      if (!inside(x, y) || !has(aux, key)) { return null; }
      entry = aux[key];
      return { px: keyX(entry.owner), py: keyY(entry.owner), ownerKey: entry.owner, owned: entry.owned };
    }
    function ownerOf(x, y) {
      var key = keyOf(x, y);
      if (!inside(x, y)) { return null; }
      if (has(aux, key)) { return { x: keyX(aux[key].owner), y: keyY(aux[key].owner) }; }
      return get(x, y) ? { x: x, y: y } : null;
    }
    function footprintOf(x, y) {
      var own = ownerOf(x, y), p;
      if (!own) { return inside(x, y) ? [{ x: x, y: y }] : []; }
      p = get(own.x, own.y);
      return p ? boardFootprint(own.x, own.y, p.t, p.r) : [{ x: x, y: y }];
    }
    function setAux(ax, ay, px, py, owned) {
      if (!inside(ax, ay) || !inside(px, py)) { return; }
      aux[keyOf(ax, ay)] = { owner: keyOf(px, py), owned: !!owned };
      markDirty(ax, ay);
    }
    function clearAux(ax, ay) {
      var key = keyOf(ax, ay);
      if (!inside(ax, ay) || !has(aux, key)) { return; }
      delete aux[key];
      markDirty(ax, ay);
    }
    function auxCellsOf(px, py) {
      var primKey = keyOf(px, py), out = [], k;
      for (k in aux) {
        if (has(aux, k) && aux[k].owner === primKey) {
          out.push({ x: keyX(+k), y: keyY(+k), owned: aux[k].owned });
        }
      }
      out.sort(function (a, b) { return keyOf(a.x, a.y) - keyOf(b.x, b.y); });
      return out;
    }
    function underAt(x, y) {
      var key = keyOf(x, y), entry;
      if (!inside(x, y) || !has(under, key)) { return null; }
      entry = under[key];
      return { t: entry.t, r: entry.r, fx: !!entry.fx };
    }
    function setUnder(x, y, info) {
      if (!inside(x, y) || !info) { return; }
      under[keyOf(x, y)] = { t: info.t, r: normVert(info.r) ? 1 : 0, fx: !!info.fx };
    }
    function clearUnder(x, y) {
      var key = keyOf(x, y);
      if (!inside(x, y) || !has(under, key)) { return; }
      delete under[key];
    }
    function structureAt(x, y) {
      var own, p;
      if (!inside(x, y)) { return null; }
      own = ownerOf(x, y);
      if (!own) { return null; }
      p = get(own.x, own.y);
      if (!p || !has(STRUCTURE_TYPES, p.t)) { return null; }
      return { x: own.x, y: own.y, t: p.t, r: p.r, rotatable: has(ROTATABLE_TYPES, p.t) };
    }
    function isAlignedStraight(p, r) {
      return !!(p && (p.t === 'straight' || p.t === 'mu') && normVert(p.r) === normVert(r));
    }
    function isOwnedBy(x, y, px, py) {
      var key = keyOf(x, y);
      return has(aux, key) && aux[key].owner === keyOf(px, py);
    }
    function hasAxisPort(x, y, vert) {
      return vert ? (exitFor(x, y, 0) >= 0 || exitFor(x, y, 2) >= 0) : (exitFor(x, y, 1) >= 0 || exitFor(x, y, 3) >= 0);
    }
    function canPlaceFootprint(x, y, type, r, ignoreOwnerKey, blockedFn) {
      var fp, ign = isInt(ignoreOwnerKey) ? ignoreOwnerKey : -1, k, c, cKey, sec, ep;
      if (!has(shape.pieces, type)) { return false; }
      fp = boardFootprint(x, y, type, r);
      for (k = 0; k < fp.length; k++) {
        c = fp[k];
        if (!inside(c.x, c.y)) { return false; }
        if (blockedFn && blockedFn(c.x, c.y)) { return false; }
        cKey = keyOf(c.x, c.y);
        sec = has(aux, cKey) ? aux[cKey] : null;
        if (sec && sec.owner !== ign) { return false; }
        if (c.x === x && c.y === y) { continue; }
        ep = get(c.x, c.y);
        if (!ep) { continue; }
        if (sec && sec.owner === ign && ign >= 0 && sec.owned) { continue; }
        if (isMulti(ep)) { return false; }
        if (!isAlignedStraight(ep, r)) { return false; }
      }
      return true;
    }
    function pieceCost(p) {
      var def = p ? shape.pieces[p.t] : null;
      return def && isNum(def.budgetCost) ? def.budgetCost : 1;
    }
    function stationTheme(x, y) {
      var p = get(x, y);
      return isStation(p) && isInt(p.i) && p.i >= 0 ? (p.i % 4) : -1;
    }
    function stationZone(x, y) {
      var p = get(x, y), tracks = [], d, vert, fp;
      if (!isStation(p)) { return null; }
      vert = normVert(p.r);
      fp = boardFootprint(x, y, p.t, p.r);
      if (isGrandStation(p)) {
        if (vert) {
          for (d = 0; d < 3; d++) { tracks.push({ x: x, y: y + d, track: 'left' }); }
          for (d = 0; d < 3; d++) { tracks.push({ x: x + 1, y: y + d, track: 'right' }); }
          return { x: x, y: y, width: 2, height: 3, vertical: true, grand: true, cols: [x, x + 1], tracks: tracks, footprint: fp };
        }
        for (d = 0; d < 3; d++) { tracks.push({ x: x + d, y: y, track: 'upper' }); }
        for (d = 0; d < 3; d++) { tracks.push({ x: x + d, y: y + 1, track: 'lower' }); }
        return { x: x, y: y, width: 3, height: 2, vertical: false, grand: true, rows: [y, y + 1], tracks: tracks, footprint: fp };
      }
      if (vert) {
        return {
          x: x, y: y, width: 1, height: 2, vertical: true, grand: false,
          tracks: [{ x: x, y: y, track: 'main' }, { x: x, y: y + 1, track: 'main' }], footprint: fp
        };
      }
      return {
        x: x, y: y, width: 2, height: 1, vertical: false, grand: false,
        tracks: [{ x: x, y: y, track: 'main' }, { x: x + 1, y: y, track: 'main' }], footprint: fp
      };
    }
    function stationAtTrack(x, y) {
      var p, cur, sec, ox, oy, ownerP, midX, midY, dx, dy;
      if (!inside(x, y)) { return null; }
      cur = get(x, y);
      // 대형역(3×2 / 2×3) 평행 복선 보조 칸: 가운데 칸(dx===1 또는 dy===1)에서 각 선로 정차
      sec = has(aux, keyOf(x, y)) ? aux[keyOf(x, y)] : null;
      if (sec) {
        ox = keyX(sec.owner); oy = keyY(sec.owner);
        ownerP = get(ox, oy);
        if (isGrandStation(ownerP)) {
          dx = x - ox; dy = y - oy;
          if (normVert(ownerP.r)) {
            return {
              x: ox, y: oy, key: sec.owner, grand: true, primary: false,
              stopCell: dy === 1, track: dx === 0 ? 'left' : 'right'
            };
          }
          return {
            x: ox, y: oy, key: sec.owner, grand: true, primary: false,
            stopCell: dx === 1, track: dy === 0 ? 'upper' : 'lower'
          };
        }
      }
      if (isStation(cur)) {
        if (isGrandStation(cur)) {
          midX = normVert(cur.r) ? x : x + 1;
          midY = normVert(cur.r) ? y + 1 : y;
          return {
            x: x, y: y, key: keyOf(x, y), grand: true, primary: true,
            stopCell: !isOwnedBy(midX, midY, x, y), track: normVert(cur.r) ? 'left' : 'upper'
          };
        }
        return {
          x: x, y: y, key: keyOf(x, y), grand: false, primary: true, stopCell: true,
          track: 'main'
        };
      }
      // 가로 일반역(r%2===0): 우측 보조 칸 (x+1, y)
      if (inside(x - 1, y)) {
        p = get(x - 1, y);
        if (p && p.t === 'station' && !normVert(p.r) && (!cur || isOwnedBy(x, y, x - 1, y) || hasAxisPort(x, y, false))) {
          return {
            x: x - 1, y: y, key: keyOf(x - 1, y), grand: false, primary: false,
            stopCell: !connected(x - 1, y, 1), track: 'main'
          };
        }
      }
      // 세로 일반역(r%2===1): 하단 보조 칸 (x, y+1). 직교 선로(미션 112 등)는 오정차 방지
      if (inside(x, y - 1)) {
        p = get(x, y - 1);
        if (p && p.t === 'station' && normVert(p.r) && (!cur || isOwnedBy(x, y, x, y - 1) || hasAxisPort(x, y, true))) {
          return {
            x: x, y: y - 1, key: keyOf(x, y - 1), grand: false, primary: false,
            stopCell: !connected(x, y - 1, 2), track: 'main'
          };
        }
      }
      return null;
    }
    function stationComponents(x, y, onJoined) {
      var p = get(x, y), out = [], zone, k, t, cid, vert, nx, ny, dir;
      if (!isStation(p)) { return out; }
      refreshComponents(onJoined);
      zone = stationZone(x, y);
      cid = has(comp, keyOf(x, y)) ? comp[keyOf(x, y)] : -1;
      if (cid >= 0) { out.push(cid); }
      if (isGrandStation(p)) {
        for (k = 0; k < zone.tracks.length; k++) {
          t = zone.tracks[k];
          if (!inside(t.x, t.y) || !get(t.x, t.y)) { continue; }
          cid = has(comp, keyOf(t.x, t.y)) ? comp[keyOf(t.x, t.y)] : -1;
          if (cid >= 0 && out.indexOf(cid) < 0) { out.push(cid); }
        }
      } else {
        vert = normVert(p.r);
        nx = vert ? x : x + 1;
        ny = vert ? y + 1 : y;
        dir = vert ? 2 : 1;
        if (inside(nx, ny) && get(nx, ny) && !connected(x, y, dir) && (isOwnedBy(nx, ny, x, y) || hasAxisPort(nx, ny, vert))) {
          cid = has(comp, keyOf(nx, ny)) ? comp[keyOf(nx, ny)] : -1;
          if (cid >= 0 && out.indexOf(cid) < 0) { out.push(cid); }
        }
      }
      return out;
    }
    function kindOf(p) { return p ? shape.pieces[p.t].c || null : null; }
    function swDef(p) { return p ? shape.pieces[p.t].sw || null : null; }
    function opp(d) { return (d + n / 2) % n; }
    function isFixed(x, y) { return inside(x, y) && has(fixedKeys, keyOf(x, y)); }

    function rotLinks(list, r) {
      return list.map(function (l) { return [(l[0] + r) % n, (l[1] + r) % n]; });
    }
    function openLinks(p, s) { return rotLinks(swDef(p).states[s], p.r); }

    function exitFor(x, y, from) {
      var p = get(x, y), k, links;
      if (!p) { return -1; }
      links = pieceLinks(shape, p);
      for (k = 0; k < links.length; k++) {
        if (links[k][0] === from) { return links[k][1]; }
        if (links[k][1] === from) { return links[k][0]; }
      }
      return -1;
    }
    function facing(x, y, d) {
      var c = shape.neighbor(x, y, d);
      return exitFor(c.x, c.y, opp(d)) >= 0;
    }
    function connected(x, y, d) { return exitFor(x, y, d) >= 0 && facing(x, y, d); }
    function connectedEnds(c) {
      var out = [], d;
      for (d = 0; d < n; d++) { if (connected(c.x, c.y, d)) { out.push(d); } }
      return out;
    }
    function dirTo(a, b) {
      var d;
      for (d = 0; d < n; d++) { if (sameCell(shape.neighbor(a.x, a.y, d), b)) { return d; } }
      return -1;
    }
    function isStraightLike(p) {
      var l = pieceLinks(shape, p);
      return l.length === 1 && l[0][1] === opp(l[0][0]);
    }
    function markDirty(x, y) {
      if (!dirtyBox) { dirtyBox = { x0: x, y0: y, x1: x, y1: y }; return; }
      dirtyBox.x0 = Math.min(dirtyBox.x0, x); dirtyBox.y0 = Math.min(dirtyBox.y0, y);
      dirtyBox.x1 = Math.max(dirtyBox.x1, x); dirtyBox.y1 = Math.max(dirtyBox.y1, y);
    }
    function markAllDirty() {
      dirtyBox = { x0: 0, y0: 0, x1: w - 1, y1: h - 1 };
    }

    function setCell(x, y, piece, fxFlag) {
      var key = keyOf(x, y), prev = grid.set(x, y, piece || null);
      if (isStation(piece)) { stationKeys[key] = true; } else { delete stationKeys[key]; }
      if (piece && fxFlag) { fixedKeys[key] = true; } else { delete fixedKeys[key]; }
      markDirty(x, y);
      return prev;
    }

    function freeIcon() {
      var used = [], k, best = 0, p;
      for (k = 0; k < ICON_COUNT; k++) { used.push(0); }
      for (k in stationKeys) {
        if (has(stationKeys, k)) { p = atKey(+k); used[p.i] = (used[p.i] || 0) + 1; }
      }
      for (k = 1; k < ICON_COUNT; k++) { if (used[k] < used[best]) { best = k; } }
      return best;
    }

    function makePiece(type, r, old) {
      var p = { t: type, r: r };
      if (shape.pieces[type].station) {
        p.i = isStation(old) ? old.i : freeIcon();
        p.n = isStation(old) ? old.n : '';
      }
      return p;
    }

    function bestRotation(x, y, type, blockedFn) {
      var count = rotations(shape, type), best = 0, bestScore = -1, bestValid = false;
      var r, score, valid, p0, ign, fp, k, c, ep, links, d;
      p0 = get(x, y);
      ign = p0 && isMulti(p0) ? keyOf(x, y) : -1;
      for (r = 0; r < count; r++) {
        score = 0;
        if (isMulti(type)) {
          if (p0 && (p0.t === 'straight' || p0.t === 'mu') && normVert(r) === normVert(p0.r)) {
            score += 100;
          }
          fp = boardFootprint(x, y, type, r);
          links = pieceLinks(shape, { t: 'straight', r: r % 2 });
          for (k = 0; k < fp.length; k++) {
            c = fp[k];
            if (!inside(c.x, c.y)) { continue; }
            ep = get(c.x, c.y);
            if (ep && isAlignedStraight(ep, r) && !(c.x === x && c.y === y)) { score += 10; }
            for (d = 0; d < links[0].length; d++) {
              if (facing(c.x, c.y, links[0][d])) { score += 1; }
            }
          }
        } else {
          pieceLinks(shape, { t: type, r: r }).forEach(function (l) {
            score += (facing(x, y, l[0]) ? 1 : 0) + (facing(x, y, l[1]) ? 1 : 0);
          });
        }
        valid = !isMulti(type) || canPlaceFootprint(x, y, type, r, ign, blockedFn);
        if ((valid && !bestValid) || (valid === bestValid && score > bestScore)) {
          best = r; bestScore = score; bestValid = valid;
        }
      }
      return best;
    }

    function nearestTrack(px, py) {
      var best = null, bestD = 0;
      grid.each(function (x, y) {
        var c = shape.center(x, y);
        var d = (c.x - px) * (c.x - px) + (c.y - py) * (c.y - py);
        if (!best || d < bestD - EPS) { best = { x: x, y: y }; bestD = d; }
      });
      return best;
    }

    // ---- 덩어리(이어진 선로) ----
    function flood(x0, y0, mark) {
      var stack = [x0, y0], members = [], x, y, d, c, key;
      mark[keyOf(x0, y0)] = -1;
      while (stack.length) {
        y = stack.pop(); x = stack.pop();
        members.push(keyOf(x, y));
        for (d = 0; d < n; d++) {
          if (!connected(x, y, d)) { continue; }
          c = shape.neighbor(x, y, d);
          key = keyOf(c.x, c.y);
          if (!has(mark, key)) { mark[key] = -1; stack.push(c.x, c.y); }
        }
      }
      return members;
    }

    function refreshComponents(onJoined) {
      var old = comp, next = {}, taken = {};
      if (!compDirty) { return; }
      compDirty = false;
      grid.each(function (x, y) {
        var members, olds = [], id = -1, k, o;
        if (has(next, keyOf(x, y))) { return; }
        members = flood(x, y, next);
        for (k = 0; k < members.length; k++) {
          o = has(old, members[k]) ? old[members[k]] : -1;
          if (o >= 0 && olds.indexOf(o) < 0) { olds.push(o); }
        }
        olds.sort(byNumber);
        for (k = 0; k < olds.length && id < 0; k++) { if (!taken[olds[k]]) { id = olds[k]; } }
        if (id < 0) { id = compNext++; }
        taken[id] = true;
        for (k = 0; k < members.length; k++) { next[members[k]] = id; }
        if (olds.length > 1 && onJoined) { onJoined(olds[0], olds[1]); }
      });
      comp = next;
    }

    // ---- 스마트 자동연결 (HMI_REDESIGN 2-3 B) ----
    function neighborProfile(x, y) {
      var facingMask = 0, trackMask = 0, openDirs = [], connDirs = [], otherDirs = [];
      var d, c, np;
      for (d = 0; d < n; d++) {
        c = shape.neighbor(x, y, d);
        if (!inside(c.x, c.y)) { continue; }
        np = get(c.x, c.y);
        if (!np) { continue; }
        trackMask |= (1 << d);
        if (exitFor(c.x, c.y, opp(d)) >= 0) {
          facingMask |= (1 << d);
          if (!connected(c.x, c.y, opp(d))) { openDirs.push(d); } else { connDirs.push(d); }
        } else {
          otherDirs.push(d);
        }
      }
      return {
        mask: facingMask !== 0 ? facingMask : trackMask,
        facingMask: facingMask,
        trackMask: trackMask,
        priorityDirs: openDirs.concat(connDirs, otherDirs)
      };
    }

    function smartSpec(x, y, opt) {
      var prof = neighborProfile(x, y);
      var spec = specFromMask(prof.mask, {
        lastDir: opt && opt.lastDir,
        allowCross: opt && opt.allowCross,
        allowed: opt && opt.allowed,
        priorityDirs: prof.priorityDirs
      });
      return { t: spec.t, r: spec.r, mask: prof.mask };
    }

    function cycleSpecs(x, y, opt) {
      var prof = neighborProfile(x, y);
      var dirs = [], d, a, b, sp, seen = {}, list = [], straights = [], curves = [];
      var allowStraight = opt ? isAllowed(opt, 'straight') : true;
      var allowCurve = opt ? isAllowed(opt, 'curve') : true;
      var allowCross = opt ? isAllowed(opt, 'cross') : true;
      var trackHasHoriz = !!(prof.trackMask & 10);
      var trackHasVert = !!(prof.trackMask & 5);
      for (d = 0; d < n; d++) {
        if (prof.mask & (1 << d)) { dirs.push(d); }
      }
      for (a = 0; a < dirs.length; a++) {
        for (b = a + 1; b < dirs.length; b++) {
          sp = specForPair(dirs[a], dirs[b]);
          if ((sp.t === 'straight' && !allowStraight) || (sp.t === 'curve' && !allowCurve)) { continue; }
          if (!seen[sp.t + ':' + sp.r]) {
            seen[sp.t + ':' + sp.r] = true;
            if (sp.t === 'straight') { straights.push(sp); } else { curves.push(sp); }
          }
        }
      }
      list = straights.concat(curves);
      if (allowCross && (dirs.length >= 2 || (trackHasHoriz && trackHasVert))) {
        if (!list.length && allowStraight) {
          list.push({ t: 'straight', r: trackHasHoriz ? 0 : 1 });
        }
        list.push({ t: 'cross', r: 0 });
      }
      return list;
    }

    // ---- 열린 끝점 탐색 (HMI_REDESIGN 2-3 C) ----
    function portDirsOf(x, y, p) {
      var links = switchReader && swDef(p) ? (switchReader(x, y) || pieceLinks(shape, p)) : pieceLinks(shape, p);
      var seen = {}, out = [], k, d0, d1;
      for (k = 0; k < links.length; k++) {
        d0 = links[k][0]; d1 = links[k][1];
        if (!seen[d0]) { seen[d0] = true; out.push(d0); }
        if (!seen[d1]) { seen[d1] = true; out.push(d1); }
      }
      out.sort(byNumber);
      return out;
    }

    function openEnds() {
      var out = [];
      grid.each(function (x, y, p) {
        var myKey = keyOf(x, y);
        var myOwn = has(aux, myKey) ? aux[myKey].owner : (isMulti(p) ? myKey : -1);
        var dirs = portDirsOf(x, y, p), k, dir, u, nx, ny, nKey, np, nOwn;
        for (k = 0; k < dirs.length; k++) {
          dir = dirs[k];
          u = shape.units[dir];
          nx = x + u[0]; ny = y + u[1];
          if (!inside(nx, ny)) { continue; }
          nKey = keyOf(nx, ny);
          np = get(nx, ny);
          nOwn = np ? (has(aux, nKey) ? aux[nKey].owner : (isMulti(np) ? nKey : -1)) : -2;
          if (myOwn >= 0 && myOwn === nOwn) { continue; }
          if (exitFor(nx, ny, opp(dir)) >= 0) { continue; }
          out.push({
            x: x, y: y, dir: dir,
            ux: u[0], uy: u[1],
            px: x + 0.5 + u[0] * 0.5,
            py: y + 0.5 + u[1] * 0.5,
            ringX: x + 0.5 + u[0] * RING_OFFSET,
            ringY: y + 0.5 + u[1] * RING_OFFSET,
            nx: nx, ny: ny
          });
        }
      });
      return out;
    }

    // ---- 끝점 끌어잇기 경로 미리보기 (HMI_REDESIGN 2-3 C) ----
    function emptyPreview(snapped) {
      return { cells: [], snapped: snapped || null, length: 0, cost: 0, short: false, valid: false };
    }

    /* 포인터가 다중 칸 기물(역·터널·대형역)의 발자국 칸 안이면, 그 기물의 가장 가까운 입구(열린 끝점)를 돌려준다.
       기물 칸은 선로로 이어지는 대상이 아니라 입구 후보로만 쓴다. 해당 없으면 null. */
    function structureEntranceAt(startEnd, tx, ty, toX, toY, ends) {
      var own, fp, k, e, d, best = null, bestD = 1e9, j, inFp;
      if (!inside(tx, ty)) { return null; }
      own = ownerOf(tx, ty);
      if (!own || !isMulti(get(own.x, own.y))) { return null; }
      j = ownerOf(startEnd.x, startEnd.y);
      if (j && j.x === own.x && j.y === own.y) { return null; }   // 자기 기물 안으로 되돌아 잇지 않는다
      fp = footprintOf(tx, ty);
      for (k = 0; k < ends.length; k++) {
        e = ends[k]; inFp = false;
        for (j = 0; j < fp.length; j++) { if (fp[j].x === e.x && fp[j].y === e.y) { inFp = true; break; } }
        if (!inFp || (e.x === startEnd.x && e.y === startEnd.y && e.dir === startEnd.dir)) { continue; }
        d = (toX - (e.x + 0.5)) * (toX - (e.x + 0.5)) + (toY - (e.y + 0.5)) * (toY - (e.y + 0.5));
        if (d < bestD) { bestD = d; best = { kind: 'endpoint', x: e.x, y: e.y, dir: e.dir, nx: e.nx, ny: e.ny }; }
      }
      return best;
    }

    function findSnap(startEnd, toX, toY, snapRadius) {
      var ends = openEnds(), best = null, bestD = snapRadius * snapRadius;
      var k, e, d1, d2, d, tx, ty, tp;
      for (k = 0; k < ends.length; k++) {
        e = ends[k];
        if (e.x === startEnd.x && e.y === startEnd.y && e.dir === startEnd.dir) { continue; }
        d1 = (toX - (e.x + 0.5)) * (toX - (e.x + 0.5)) + (toY - (e.y + 0.5)) * (toY - (e.y + 0.5));
        d2 = (toX - e.ringX) * (toX - e.ringX) + (toY - e.ringY) * (toY - e.ringY);
        d = Math.min(d1, d2);
        if (d <= bestD + EPS) { bestD = d; best = { kind: 'endpoint', x: e.x, y: e.y, dir: e.dir, nx: e.nx, ny: e.ny }; }
      }
      if (best) { return best; }
      tx = Math.floor(toX); ty = Math.floor(toY);
      best = structureEntranceAt(startEnd, tx, ty, toX, toY, ends);
      if (best) { return best; }
      if (inside(tx, ty) && !(tx === startEnd.x && ty === startEnd.y)) {
        tp = get(tx, ty);
        if (tp) { return { kind: 'track', x: tx, y: ty }; }
      }
      return null;
    }

    function cellPassable(x, y, enterDir, exitDir, opt, goalX, goalY) {
      var p, blockedFn = opt && opt.blockedFn;
      var allowCross = opt ? isAllowed(opt, 'cross') : true;
      if (!inside(x, y)) { return -1; }
      if (blockedFn && blockedFn(x, y)) { return -1; }
      if (has(aux, keyOf(x, y))) { return -1; }
      p = get(x, y);
      if (!p) { return 10; }
      if (x === goalX && y === goalY && exitFor(x, y, enterDir) >= 0) { return 5; }
      if (isFixed(x, y) || shape.pieces[p.t].station || shape.pieces[p.t].no === 3) { return -1; }
      if (allowCross && p.t === 'straight' && exitDir === opp(enterDir) && isStraightLike(p) && exitFor(x, y, enterDir) < 0) {
        return 25;
      }
      return -1;
    }

    function findRoute(sx, sy, enterDir, gx, gy, goalExitDir, opt) {
      var minX = Math.max(0, Math.min(sx, gx) - BFS_MARGIN);
      var maxX = Math.min(w - 1, Math.max(sx, gx) + BFS_MARGIN);
      var minY = Math.max(0, Math.min(sy, gy) - BFS_MARGIN);
      var maxY = Math.min(h - 1, Math.max(sy, gy) + BFS_MARGIN);
      var queue = [], dist = {}, prev = {}, expanded = 0;
      var startKey, bestGoal = null, bestCost = Infinity;
      var cur, cIdx, k, d, nx, ny, nd, stepCost, nCost, nKey, p, nodes;

      if (sx === gx && sy === gy) { return [{ x: sx, y: sy, a: enterDir, b: goalExitDir >= 0 ? goalExitDir : opp(enterDir) }]; }
      startKey = sx + ',' + sy + ',' + enterDir;
      dist[startKey] = 0;
      queue.push({ x: sx, y: sy, a: enterDir, cost: 0, len: 1 });

      while (queue.length && expanded++ < BFS_MAX_NODES) {
        cIdx = 0;
        for (k = 1; k < queue.length; k++) {
          if (queue[k].cost < queue[cIdx].cost) { cIdx = k; }
        }
        cur = queue.splice(cIdx, 1)[0];
        if (cur.cost > dist[cur.x + ',' + cur.y + ',' + cur.a] + EPS) { continue; }
        if (cur.cost >= bestCost) { continue; }
        if (cur.x === gx && cur.y === gy) {
          bestCost = cur.cost;
          bestGoal = cur;
          continue;
        }
        if (cur.len >= PATH_MAX_LEN) { continue; }
        for (d = 0; d < n; d++) {
          if (d === cur.a) { continue; }   // 180도 역주행 금지
          stepCost = cellPassable(cur.x, cur.y, cur.a, d, opt, gx, gy);
          if (stepCost < 0) { continue; }
          nx = cur.x + shape.units[d][0]; ny = cur.y + shape.units[d][1];
          if (nx < minX || nx > maxX || ny < minY || ny > maxY) { continue; }
          if (nx === startCellGuardX && ny === startCellGuardY) { continue; }
          nd = opp(d);
          if (cellPassable(nx, ny, nd, opp(nd), opt, gx, gy) < 0 && !(nx === gx && ny === gy && get(nx, ny) && exitFor(nx, ny, nd) >= 0)) {
            continue;
          }
          nCost = cur.cost + stepCost + (d === opp(cur.a) ? 0 : 2);
          nKey = nx + ',' + ny + ',' + nd;
          if (!has(dist, nKey) || nCost < dist[nKey]) {
            dist[nKey] = nCost;
            prev[nKey] = { x: cur.x, y: cur.y, a: cur.a, b: d };
            queue.push({ x: nx, y: ny, a: nd, cost: nCost, len: cur.len + 1 });
          }
        }
      }
      if (!bestGoal) { return null; }
      nodes = [];
      k = bestGoal.x + ',' + bestGoal.y + ',' + bestGoal.a;
      p = prev[k];
      nodes.unshift({
        x: bestGoal.x, y: bestGoal.y, a: bestGoal.a,
        b: goalExitDir >= 0 && goalExitDir !== bestGoal.a ? goalExitDir : opp(bestGoal.a)
      });
      while (p) {
        nodes.unshift({ x: p.x, y: p.y, a: p.a, b: p.b });
        p = prev[p.x + ',' + p.y + ',' + p.a];
      }
      return nodes;
    }

    var startCellGuardX = -1, startCellGuardY = -1;

    function nodeToPiece(node, opt) {
      var allowCross = opt ? isAllowed(opt, 'cross') : true;
      var old = get(node.x, node.y);
      var sp, straight;
      if (old && old.t === 'straight' && isStraightLike(old) && exitFor(node.x, node.y, node.a) < 0) {
        straight = node.b === opp(node.a);
        if (allowCross && straight) {
          return { x: node.x, y: node.y, t: 'cross', r: 0, cost: 0 };
        }
      }
      if (old) { return null; }
      sp = specForPair(node.a, node.b);
      return { x: node.x, y: node.y, t: sp.t, r: sp.r, cost: 1 };
    }

    function previewPath(startEnd, toX, toY, opt) {
      var maxLen, snapRadius, snapped, gx, gy, goalExit = -1;
      var sx, sy, nodes, cells = [], totalCost = 0, truncated = false, k, item, piece;
      if (!startEnd || !isInt(startEnd.x) || !isInt(startEnd.y) || !isInt(startEnd.dir) || !isNum(toX) || !isNum(toY)) {
        return emptyPreview(null);
      }
      sx = startEnd.x + shape.units[startEnd.dir][0];
      sy = startEnd.y + shape.units[startEnd.dir][1];
      if (!inside(sx, sy)) { return emptyPreview(null); }
      maxLen = opt && isNum(opt.maxLen) ? Math.max(0, Math.min(PATH_MAX_LEN, Math.floor(opt.maxLen))) : PATH_MAX_LEN;
      snapRadius = opt && isNum(opt.snapRadius) ? opt.snapRadius : SNAP_RADIUS;
      snapped = findSnap(startEnd, toX, toY, snapRadius);
      if (snapped && snapped.kind === 'endpoint') {
        if (snapped.x === sx && snapped.y === sy) { return emptyPreview(snapped); }
        gx = snapped.nx; gy = snapped.ny; goalExit = opp(snapped.dir);
      } else if (snapped && snapped.kind === 'track') {
        gx = snapped.x; gy = snapped.y;
      } else {
        gx = Math.min(Math.max(Math.floor(toX), 0), w - 1);
        gy = Math.min(Math.max(Math.floor(toY), 0), h - 1);
      }
      if (gx === startEnd.x && gy === startEnd.y) { return emptyPreview(null); }
      if (cellPassable(sx, sy, opp(startEnd.dir), startEnd.dir, opt, gx, gy) < 0) {
        return emptyPreview(snapped);
      }
      startCellGuardX = startEnd.x; startCellGuardY = startEnd.y;
      nodes = findRoute(sx, sy, opp(startEnd.dir), gx, gy, goalExit, opt);
      startCellGuardX = -1; startCellGuardY = -1;
      if (!nodes || !nodes.length) { return emptyPreview(snapped); }
      // 목표가 기존 선로 조각이면 그 칸 자체는 새로 깔지 않는다
      for (k = 0; k < nodes.length; k++) {
        item = nodes[k];
        if (snapped && snapped.kind === 'track' && item.x === snapped.x && item.y === snapped.y && get(item.x, item.y)) {
          continue;
        }
        piece = nodeToPiece(item, opt);
        if (!piece) { continue; }
        if (totalCost + piece.cost > maxLen) { truncated = true; break; }
        if (cells.length >= PATH_MAX_LEN) { break; }
        totalCost += piece.cost;
        cells.push(piece);
      }
      return {
        cells: cells,
        snapped: snapped,
        length: cells.length,
        cost: totalCost,
        short: truncated,
        valid: cells.length > 0
      };
    }

    // ---- 저장/불러오기 보조 ----
    function loadPieces(list, fixed, fxList, putFn) {
      var dropped = list.length % 4, k, x, y, type, r, fxSet = {}, isFx;
      if (isArray(fxList)) {
        for (k = 0; k + 1 < fxList.length; k += 2) { fxSet[fxList[k] + ',' + fxList[k + 1]] = 1; }
      }
      for (k = 0; k + 3 < list.length; k += 4) {
        x = list[k]; y = list[k + 1]; type = byNo[list[k + 2]]; r = list[k + 3];
        if (!type && has(LEGACY_Y, list[k + 2]) && isInt(r) && r >= 0 && r < n && inside(x, y)) {
          type = 'straight'; r = (r + LEGACY_Y[list[k + 2]]) % 2; legacyY[keyOf(x, y)] = true;
        }
        if (!inside(x, y) || !isInt(list[k + 2]) || !type || !isInt(r) || r < 0 || r >= n || get(x, y)) { dropped++; continue; }
        isFx = fixed || fxSet[x + ',' + y] === 1;
        putFn(x, y, makePiece(type, r % rotations(shape, type), null), isFx);
      }
      return dropped;
    }

    function loadStations(list, putFn) {
      var dropped = 0;
      if (!isArray(list)) { return 0; }
      list.forEach(function (s) {
        var p = s && get(s.x, s.y), q;
        if (!isStation(p)) { dropped++; return; }
        q = makePiece(p.t, p.r, p);
        if (isInt(s.i) && s.i >= 0 && s.i < ICON_COUNT) { q.i = s.i; }
        if (typeof s.n === 'string') { q.n = s.n.slice(0, NAME_MAX); }
        putFn(s.x, s.y, q, isFixed(s.x, s.y));
      });
      return dropped;
    }

    function dumpPiecesAndFixed() {
      var p = [], fx = [];
      grid.each(function (x, y, piece) {
        p.push(x, y, shape.pieces[piece.t].no, piece.r);
        if (isFixed(x, y)) { fx.push(x, y); }
      });
      return { p: p, fx: fx };
    }

    function dumpAux() {
      var keys = [], out = [], k, key, e;
      for (k in aux) { if (has(aux, k)) { keys.push(+k); } }
      keys.sort(byNumber);
      for (k = 0; k < keys.length; k++) {
        key = keys[k]; e = aux[key];
        out.push(keyX(key), keyY(key), keyX(e.owner), keyY(e.owner), e.owned ? 1 : 0);
      }
      return out;
    }

    function loadAux(list) {
      var dropped, k, ax, ay, px, py, owned, ownerP, fp, hit, j;
      if (!isArray(list)) { return 0; }
      dropped = list.length % 5;
      for (k = 0; k + 4 < list.length; k += 5) {
        ax = list[k]; ay = list[k + 1]; px = list[k + 2]; py = list[k + 3]; owned = list[k + 4];
        if (!inside(ax, ay) || !inside(px, py) || (ax === px && ay === py) || has(aux, keyOf(ax, ay))) {
          dropped++; continue;
        }
        ownerP = get(px, py);
        if (!isMulti(ownerP)) { dropped++; continue; }
        fp = boardFootprint(px, py, ownerP.t, ownerP.r);
        hit = false;
        for (j = 0; j < fp.length; j++) {
          if (fp[j].x === ax && fp[j].y === ay) { hit = true; break; }
        }
        if (!hit) { dropped++; continue; }
        setAux(ax, ay, px, py, owned === 1 || owned === true);
      }
      return dropped;
    }

    function dumpUnder() {
      var keys = [], out = [], k, key, e;
      for (k in under) { if (has(under, k)) { keys.push(+k); } }
      keys.sort(byNumber);
      for (k = 0; k < keys.length; k++) {
        key = keys[k]; e = under[key];
        if (!has(shape.pieces, e.t)) { continue; }
        out.push(keyX(key), keyY(key), shape.pieces[e.t].no, e.r, e.fx ? 1 : 0);
      }
      return out;
    }

    function loadUnder(list) {
      var dropped, k, x, y, type, r, fxFlag;
      if (!isArray(list)) { return 0; }
      dropped = list.length % 5;
      for (k = 0; k + 4 < list.length; k += 5) {
        x = list[k]; y = list[k + 1]; type = byNo[list[k + 2]]; r = list[k + 3]; fxFlag = list[k + 4];
        if (!inside(x, y) || (type !== 'straight' && type !== 'mu') || !isInt(r) || r < 0 || r >= n || !isMulti(get(x, y))) {
          dropped++; continue;
        }
        setUnder(x, y, { t: type, r: r % 2, fx: fxFlag === 1 || fxFlag === true });
      }
      return dropped;
    }

    function reset(nw, nh) {
      w = nw || w; h = nh || h;
      board.w = w; board.h = h;
      grid = TrainGrid.create(w, h);
      stationKeys = {}; fixedKeys = {}; aux = {}; under = {}; legacyY = {};
      comp = {}; compNext = 0; compDirty = true;
      markAllDirty();
    }

    board.inside = inside;
    board.get = get;
    board.atKey = atKey;
    board.keyOf = keyOf;
    board.keyX = keyX;
    board.keyY = keyY;
    board.setCell = setCell;
    board.isFixed = isFixed;
    board.isStation = isStation;
    board.isGrandStation = isGrandStation;
    board.isMulti = isMulti;
    board.footprint = boardFootprint;
    board.footprintOf = footprintOf;
    board.auxAt = auxAt;
    board.ownerOf = ownerOf;
    board.setAux = setAux;
    board.clearAux = clearAux;
    board.auxCellsOf = auxCellsOf;
    board.underAt = underAt;
    board.setUnder = setUnder;
    board.clearUnder = clearUnder;
    board.structureAt = structureAt;
    board.isAlignedStraight = isAlignedStraight;
    board.canPlaceFootprint = canPlaceFootprint;
    board.pieceCost = pieceCost;
    board.stationTheme = stationTheme;
    board.stationZone = stationZone;
    board.stationAtTrack = stationAtTrack;
    board.stationComponents = stationComponents;
    board.kindOf = kindOf;
    board.swDef = swDef;
    board.openLinks = openLinks;
    board.opp = opp;
    board.exitFor = exitFor;
    board.facing = facing;
    board.connected = connected;
    board.connectedEnds = connectedEnds;
    board.dirTo = dirTo;
    board.isStraightLike = isStraightLike;
    board.makePiece = makePiece;
    board.bestRotation = bestRotation;
    board.nearestTrack = nearestTrack;
    board.geometry = function (a, b) { return geo[a][b]; };
    board.eachPiece = function (fn) { grid.each(function (x, y, p) { fn(x, y, p, pieceLinks(shape, p)); }); };
    board.eachIn = function (x0, y0, x1, y1, fn) { grid.eachIn(x0, y0, x1, y1, function (x, y, p) { fn(x, y, p, pieceLinks(shape, p)); }); };
    board.eachRaw = function (fn) { grid.each(fn); };
    board.stations = function () {
      var keys = [], k;
      for (k in stationKeys) { if (has(stationKeys, k)) { keys.push(+k); } }
      keys.sort(byNumber);
      return keys.map(function (key) {
        var p = atKey(key);
        var o = { x: keyX(key), y: keyY(key), i: p.i, n: p.n };
        if (isGrandStation(p)) { o.t = p.t; o.grand = true; }
        return o;
      });
    };
    board.dirty = function () { var box = dirtyBox; dirtyBox = null; return box; };
    board.markDirty = markDirty;
    board.markAllDirty = markAllDirty;
    board.touchComp = function () { compDirty = true; };
    board.refreshComponents = refreshComponents;
    board.component = function (x, y, onJoined) {
      refreshComponents(onJoined);
      return inside(x, y) && has(comp, keyOf(x, y)) ? comp[keyOf(x, y)] : -1;
    };
    board.setSwitchReader = function (fn) { switchReader = fn; };
    board.smartSpec = smartSpec;
    board.cycleSpecs = cycleSpecs;
    board.openEnds = openEnds;
    board.previewPath = previewPath;
    board.loadPieces = loadPieces;
    board.loadStations = loadStations;
    board.loadAux = loadAux;
    board.loadUnder = loadUnder;
    board.dumpPiecesAndFixed = dumpPiecesAndFixed;
    board.dumpAux = dumpAux;
    board.dumpUnder = dumpUnder;
    board.isLegacyY = function (x, y) { return has(legacyY, keyOf(x, y)); };
    board.reset = reset;
    board.pieceLinks = function (piece) { return pieceLinks(shape, piece); };
    board.rotations = function (type) { return rotations(shape, type); };

    return board;
  }

  return {
    create: create,
    SHAPES: SHAPES,
    ICON_COUNT: ICON_COUNT,
    NAME_MAX: NAME_MAX,
    NOTE_COUNT: NOTE_COUNT,
    LEGACY_Y: LEGACY_Y,
    linkGeometry: linkGeometry,
    pointAt: pointAt,
    pieceLinks: pieceLinks,
    rotations: rotations,
    footprint: footprint,
    samePiece: samePiece,
    sameCell: sameCell,
    sameLink: sameLink,
    specFromMask: specFromMask,
    makeRng: makeRng
  };
});
