/* 선로와 기차 규칙. 화면(DOM, 캔버스)을 쓰지 않는다. 브라우저는 window.TrainLogic, Node는 require.

좌표: 칸 1개 = 1. 왼쪽 위가 (0,0), 칸 (x,y)의 가운데는 (x+0.5, y+0.5). 화면 쪽은 칸 크기만 곱하거나 나눈다.
방향(4각): 0 위, 1 오른쪽, 2 아래, 3 왼쪽. 조각: {t: 종류, r: 시계 방향 회전 수}. 읽기만 하고 직접 고치지 않는다.

  var g = TrainLogic.createGame({ w: 12, h: 7 });      // speed: 초당 칸 수(기본 1.5)
  // 선 긋기와 지우개: 손가락 위치를 그대로 넘긴다. 건너뛴 칸과 되짚기는 알아서 처리한다.
  g.strokeStart(px, py, 'draw');   // 또는 'erase'. 판 밖이거나 이미 긋는 중이면 false
  g.strokeTo(px, py);              // 바뀌었으면 true. 긋는 중에도 g에 바로 반영된다
  g.strokeEnd();                   // 되돌리기 한 번 분량으로 확정. 터치 취소는 g.strokeCancel()
  // 조각 놓기: 종류는 g.shape.pieces의 이름(straight, curve, station, tunnel, cross)
  g.place(x, y, 'curve');          // 회전 생략: 이웃과 가장 잘 이어지는 방향. 있던 조각은 바꾼다
  g.rotate(x, y);  g.erase(x, y);  g.clear();  g.undo();  g.canUndo();
  // 기차
  g.startTrain();                  // 달리기 시작. startTrain(x, y)면 그 칸에서 가까운 선로에 올린다. 선로가 없으면 false
  g.stopTrain();                   // 그 자리에 멈춤. 상태는 g.running
  g.update(dt);                    // dt는 초. 움직였으면 true
  g.pose(0);                       // {x, y, angle, backward} 또는 null(선로 없음)
                                   // angle: 달리는 방향(라디안, 0 = 오른쪽, 시계 방향). backward면 angle + PI로 그리면 후진처럼 보인다
  g.takeEvents();                  // [{type: 'reverse' 또는 'jump', train, x, y}] (소리, 효과용)
  // 그리기
  g.version;                       // 선로가 바뀔 때마다 커진다. 같으면 선로를 다시 그리지 않아도 된다
  g.eachPiece(function (x, y, piece, links) {  // links: [[변, 변], ...]
    // 보통 1개. 교차(piece.t가 'cross')만 2개: [[1, 3], [0, 2]] (가로, 세로). links를 모두 돌며 그린다
    var k = g.geometry(links[i][0], links[i][1]);  // 칸 가운데 기준 선 모양. 교차도 길마다 직선 하나
    // k.arc가 false: (k.x0,k.y0)에서 (k.x1,k.y1)까지 직선
    // k.arc가 true: ctx.arc(k.cx, k.cy, k.r, k.start, k.end, k.ccw)
  });
*/
(function (root, factory) {
  if (typeof module === 'object' && module.exports) { module.exports = factory(); }
  else { root.TrainLogic = factory(); }
})(this, function () {
  'use strict';

  var EPS = 1e-9;
  var MAX_DT = 0.1;       // 초. 앱이 멈췄다 돌아와도 기차가 튀지 않게 한다
  var MAX_UNDO = 50;
  var MAX_EVENTS = 32;
  var END_INSET = 0.25;   // 막다른 선로에서 끝보다 조금 앞에서 되돌아간다(칸)
  var STROKE_MARGIN = 0.12; // 칸 경계를 이만큼 넘어야 다음 칸으로 본다(손 떨림)

  /* 타일 모양. 6각은 여기에 같은 항목을 가진 자료를 더하면 된다.
     units: 방향별 단위 벡터(시계 방향 순서), byTurn: 두 변의 간격별 기본 조각 */
  var SHAPES = {
    square: {
      n: 4,
      units: [[0, -1], [1, 0], [0, 1], [-1, 0]],
      pieces: {
        straight: { links: [[1, 3]] },
        curve: { links: [[0, 1]] },
        station: { links: [[1, 3]] },
        tunnel: { links: [[1, 3]] },
        cross: { links: [[1, 3], [0, 2]] }
      },
      cross: 'cross',     // 직선끼리 가로지를 때 쓰는 조각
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
      // 판 밖의 점을 가장 가까운 판 안의 점으로 옮긴다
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
  function sameCell(a, b) { return a.x === b.x && a.y === b.y; }
  function sameLink(l, a, b) { return (l[0] === a && l[1] === b) || (l[0] === b && l[1] === a); }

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

  // 모양이 실제로 달라지는 회전 수(직선 2, 곡선 4)
  function rotations(shape, type) {
    var first = linkKey(shape, { t: type, r: 0 });
    var r = 1;
    while (r < shape.n && linkKey(shape, { t: type, r: r }) !== first) { r++; }
    return r;
  }

  // 변 a에서 변 b로 가는 길. 칸 가운데가 (0,0)
  function linkGeometry(shape, a, b) {
    var ua = shape.units[a], ub = shape.units[b];
    var g = {
      arc: false, len: 1, heading: Math.atan2(-ua[1], -ua[0]),
      x0: ua[0] / 2, y0: ua[1] / 2, x1: ub[0] / 2, y1: ub[1] / 2
    };
    if ((a + shape.n / 2) % shape.n === b) { return g; }
    var phi = Math.acos(ua[0] * ub[0] + ua[1] * ub[1]);  // 두 변 사이 각
    var far = 0.5 / (Math.cos(phi / 2) * Math.cos(phi / 2)) / 2;
    g.arc = true;
    g.sweep = Math.PI - phi;
    g.sign = (-ua[0] * ub[1] + ua[1] * ub[0]) > 0 ? 1 : -1;  // 1이면 시계 방향으로 돈다
    g.cx = (ua[0] + ub[0]) * far;
    g.cy = (ua[1] + ub[1]) * far;
    g.r = Math.tan(phi / 2) / 2;
    g.len = g.r * g.sweep;
    g.start = Math.atan2(g.y0 - g.cy, g.x0 - g.cx);
    g.end = g.start + g.sign * g.sweep;
    g.ccw = g.sign < 0;
    return g;
  }

  // 길 위의 비율 f(0~1) 지점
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

  function createGame(opts) {
    opts = opts || {};
    var shape = SHAPES[opts.shape || 'square'];
    if (!shape) { throw new Error('unknown shape'); }
    var n = shape.n;
    var w = opts.w || 12, h = opts.h || 7;
    var cells = [];
    var history = [];
    var events = [];
    var stroke = null;      // {mode, base, path, last}
    var lastStart = null;   // 마지막으로 그은 선의 첫 칸
    var geo = [];
    var i, j;
    for (i = 0; i < w * h; i++) { cells.push(null); }
    for (i = 0; i < n; i++) {
      geo.push([]);
      for (j = 0; j < n; j++) { geo[i].push(i === j ? null : linkGeometry(shape, i, j)); }
    }

    var game = {
      shape: shape, w: w, h: h, version: 0, running: false, trains: [],
      speed: opts.speed || 1.5
    };

    // ---- 판과 연결 ----
    function inside(x, y) {
      return x >= 0 && y >= 0 && x < w && y < h && Math.floor(x) === x && Math.floor(y) === y;
    }
    function get(x, y) { return inside(x, y) ? cells[y * w + x] : null; }
    function put(c, piece) { cells[c.y * w + c.x] = piece; }
    function opp(d) { return (d + n / 2) % n; }
    function exitFor(x, y, from) {      // 변 from으로 들어가면 나오는 변, 없으면 -1
      var p = get(x, y), k, links;
      if (!p) { return -1; }
      links = pieceLinks(shape, p);
      for (k = 0; k < links.length; k++) {
        if (links[k][0] === from) { return links[k][1]; }
        if (links[k][1] === from) { return links[k][0]; }
      }
      return -1;
    }
    function facing(x, y, d) {          // d쪽 이웃의 선로가 이 칸을 향하는가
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

    // ---- 변경 기록 ----
    function sameCells(a, b) {
      var k;
      for (k = 0; k < a.length; k++) {
        if (a[k] === b[k]) { continue; }
        if (!a[k] || !b[k] || a[k].t !== b[k].t || a[k].r !== b[k].r) { return false; }
      }
      return true;
    }
    function touched() { game.version++; game.trains.forEach(syncTrain); }
    function remember(before) {
      history.push(before);
      if (history.length > MAX_UNDO) { history.shift(); }
    }
    function edit(fn) {                 // 한 번에 되돌릴 변경 하나
      game.strokeEnd();
      var before = cells.slice();
      fn();
      if (sameCells(before, cells)) { return false; }
      remember(before);
      touched();
      return true;
    }

    // ---- 선 긋기 ----
    // 칸이 두 변을 잇게 한다. 모양이 맞으면 역과 터널은 그대로 둔다.
    // through: 지나가는 중. 직선을 곧게 가로지르면 교차로 바꿔 두 길을 모두 남긴다
    function setLink(c, a, b, through) {
      var old = get(c.x, c.y);
      var turn = Math.min((a - b + n) % n, (b - a + n) % n);
      var types = old ? [old.t, shape.byTurn[turn]] : [shape.byTurn[turn]];
      var k, r, links;
      if (exitFor(c.x, c.y, a) === b) { return; }
      if (through && old && old.t === shape.byTurn[n / 2] && turn === n / 2) {
        put(c, { t: shape.cross, r: 0 });
        return;
      }
      for (k = 0; k < types.length; k++) {
        for (r = 0; r < n; r++) {
          links = pieceLinks(shape, { t: types[k], r: r });
          if (links.length === 1 && sameLink(links[0], a, b)) {
            put(c, { t: types[k], r: r });
            return;
          }
        }
      }
    }
    // 선의 끝 칸: 남는 쪽은 이쪽을 향한 이웃 선로, 없으면 곧게
    function freeSide(c, d) {
      var k, e;
      if (facing(c.x, c.y, opp(d))) { return opp(d); }
      for (k = 1; k < n; k++) {
        e = (d + k) % n;
        if (facing(c.x, c.y, e)) { return e; }
      }
      return opp(d);
    }
    function joinEnd(c, d) {
      var ends;
      if (exitFor(c.x, c.y, d) >= 0) { return; }
      ends = connectedEnds(c);
      if (ends.length > 1) { return; }  // 양쪽이 이어진 선로는 끊지 않는다
      setLink(c, d, ends.length ? ends[0] : freeSide(c, d));
    }
    function layPath(path) {
      var last = path.length - 1, k, d0, d1;
      if (last < 1) { return; }
      for (k = 1; k < last; k++) {
        d0 = dirTo(path[k], path[k - 1]);
        d1 = dirTo(path[k], path[k + 1]);
        if (d0 !== d1) { setLink(path[k], d0, d1, true); }
      }
      d0 = dirTo(path[0], path[1]);
      d1 = dirTo(path[last], path[last - 1]);
      if (sameCell(path[0], path[last]) && d0 !== d1) { setLink(path[0], d0, d1, true); return; }
      joinEnd(path[0], d0);
      joinEnd(path[last], d1);
    }
    function rebuild() {
      var before = cells;
      cells = stroke.base.slice();
      if (stroke.mode === 'erase') {
        stroke.path.forEach(function (c) { put(c, null); });
      } else {
        layPath(stroke.path);
      }
      if (sameCells(before, cells)) { return false; }
      touched();
      return true;
    }
    function pushCell(c) {
      var path = stroke.path;
      if (stroke.mode === 'draw' && path.length > 1 && sameCell(path[path.length - 2], c)) {
        path.pop();                     // 되짚으면 그은 만큼 물린다
      } else {
        path.push(c);
      }
    }
    // 손가락이 지나간 선분에 가장 가까운 이웃 칸을 따라 target까지 채운다
    function walkTo(target, from, to) {
      var path = stroke.path;
      var cur = path[path.length - 1];
      var dx = to.x - from.x, dy = to.y - from.y;
      var dir = path.length > 1 ? dirTo(path[path.length - 2], cur) : -1;
      var k, d, c, m, off, best, bestOff, bestDir;
      if (stroke.mode === 'draw' && shape.distance(cur, target) > 1) {
        for (k = path.length - 2; k >= 0 && k >= path.length - 4; k--) {
          if (sameCell(path[k], target)) { path.length = k + 1; return; }  // 빠르게 되짚음
        }
      }
      while (!sameCell(cur, target)) {
        best = null;
        for (d = 0; d < n; d++) {
          c = shape.neighbor(cur.x, cur.y, d);
          if (!inside(c.x, c.y) || shape.distance(c, target) >= shape.distance(cur, target)) { continue; }
          m = shape.center(c.x, c.y);
          off = Math.abs((m.x - from.x) * dy - (m.y - from.y) * dx);
          if (!best || off < bestOff - EPS || (off < bestOff + EPS && d === dir)) {
            best = c; bestOff = off; bestDir = d;
          }
        }
        if (!best) { return; }
        pushCell(best);
        cur = best;
        dir = bestDir;
      }
    }
    // 손을 뗀 칸이 시작 칸 바로 옆이면 고리를 닫아 준다
    function closeLoop() {
      var path = stroke.path, a = path[0], b = path[path.length - 1], d0, p;
      if (path.length < 4 || dirTo(a, b) < 0) { return; }
      if (stroke.base[a.y * w + a.x] || stroke.base[b.y * w + b.x]) { return; }
      if (connectedEnds(b).length !== 1) { return; }
      if (connectedEnds(a).length !== 1) {
        // 교차점에서 시작한 8자: 시작 칸을 곧게 가로질러 닫을 수 있을 때만
        d0 = dirTo(a, path[1]);
        p = get(a.x, a.y);
        if (p.t !== shape.byTurn[n / 2] || exitFor(a.x, a.y, d0) >= 0 || dirTo(a, b) !== opp(d0)) { return; }
      }
      path.push(a);
      rebuild();
    }

    game.strokeStart = function (px, py, mode) {
      if (stroke || !isNum(px) || !isNum(py)) { return false; }
      var c = shape.cellAt(px, py);
      if (!inside(c.x, c.y)) { return false; }
      stroke = {
        mode: mode === 'erase' ? 'erase' : 'draw',
        base: cells.slice(), path: [c], last: { x: px, y: py }
      };
      rebuild();
      return true;
    };
    game.strokeTo = function (px, py) {
      if (!stroke || !isNum(px) || !isNum(py)) { return false; }
      var p = shape.clamp(px, py, w, h);
      var cur = stroke.path[stroke.path.length - 1];
      if (shape.near(cur, p.x, p.y, STROKE_MARGIN)) { stroke.last = p; return false; }
      walkTo(shape.cellAt(p.x, p.y), stroke.last, p);
      stroke.last = p;
      return rebuild();
    };
    game.strokeEnd = function () {
      if (!stroke) { return false; }
      if (stroke.mode === 'draw') { closeLoop(); }
      var s = stroke;
      stroke = null;
      if (sameCells(s.base, cells)) { return false; }
      if (s.mode === 'draw') { lastStart = s.path[0]; }
      remember(s.base);
      return true;
    };
    game.strokeCancel = function () {
      if (!stroke) { return false; }
      var changed = !sameCells(stroke.base, cells);
      cells = stroke.base;
      stroke = null;
      if (changed) { touched(); }
      return changed;
    };

    // ---- 조각 놓기, 지우기, 되돌리기 ----
    function bestRotation(x, y, type) {
      var count = rotations(shape, type), best = 0, bestScore = -1, r, score;
      function add(l) { score += (facing(x, y, l[0]) ? 1 : 0) + (facing(x, y, l[1]) ? 1 : 0); }
      for (r = 0; r < count; r++) {
        score = 0;
        pieceLinks(shape, { t: type, r: r }).forEach(add);
        if (score > bestScore) { best = r; bestScore = score; }
      }
      return best;
    }
    game.place = function (x, y, type, rot) {
      if (!inside(x, y) || !has(shape.pieces, type)) { return false; }
      return edit(function () {
        var count = rotations(shape, type);
        var r = isNum(rot) ? ((Math.round(rot) % count) + count) % count : bestRotation(x, y, type);
        put({ x: x, y: y }, { t: type, r: r });
      });
    };
    game.rotate = function (x, y) {
      var p = get(x, y);
      if (!p) { return false; }
      return game.place(x, y, p.t, p.r + 1);
    };
    game.erase = function (x, y) {
      if (!inside(x, y)) { return false; }
      return edit(function () { put({ x: x, y: y }, null); });
    };
    game.clear = function () {
      return edit(function () { cells = cells.map(function () { return null; }); });
    };
    game.canUndo = function () { return history.length > 0; };
    game.undo = function () {
      if (stroke && game.strokeCancel()) { return true; }  // 긋는 중이면 그 선만 없앤다
      if (!history.length) { return false; }
      cells = history.pop();
      touched();
      return true;
    };

    // ---- 읽기 ----
    game.get = get;
    game.connected = connected;
    game.geometry = function (a, b) { return geo[a][b]; };
    game.eachPiece = function (fn) {
      var k;
      for (k = 0; k < cells.length; k++) {
        if (cells[k]) { fn(k % w, Math.floor(k / w), cells[k], pieceLinks(shape, cells[k])); }
      }
    };

    // ---- 기차: 칸 (x,y)에 변 a로 들어와 변 b로 나간다. s는 칸 안에서 간 거리 ----
    function emit(type, tr) {
      events.push({ type: type, train: game.trains.indexOf(tr), x: tr.x, y: tr.y });
      if (events.length > MAX_EVENTS) { events.shift(); }
    }
    function poseOf(tr) {
      var g = geo[tr.a][tr.b];
      var p = pointAt(g, Math.min(tr.s / g.len, 1));
      var c = shape.center(tr.x, tr.y);
      return { x: c.x + p.x, y: c.y + p.y, angle: p.angle, backward: tr.backward };
    }
    function nearestTrack(px, py) {
      var best = null, bestD = 0;
      game.eachPiece(function (x, y) {
        var c = shape.center(x, y);
        var d = (c.x - px) * (c.x - px) + (c.y - py) * (c.y - py);
        if (!best || d < bestD - EPS) { best = { x: x, y: y }; bestD = d; }
      });
      return best;
    }
    function putTrain(tr, c) {          // 칸 가운데에, 이어진 쪽을 보게 올린다
      var links = pieceLinks(shape, get(c.x, c.y));
      var l = links[0], k, turn;
      for (k = 1; k < links.length && !connected(c.x, c.y, l[0]) && !connected(c.x, c.y, l[1]); k++) {
        l = links[k];                   // 교차는 이어진 길을 고른다
      }
      turn = !connected(c.x, c.y, l[0]) || connected(c.x, c.y, l[1]);
      tr.x = c.x; tr.y = c.y;
      tr.a = turn ? l[0] : l[1];
      tr.b = turn ? l[1] : l[0];
      tr.s = geo[tr.a][tr.b].len / 2;
      tr.on = true;
      tr.backward = false;
    }
    // 선로가 바뀐 뒤 기차를 맞춘다. 발밑이 바뀌면 새 모양을 타고, 없어지면 가까운 선로로 옮긴다
    function syncTrain(tr) {
      var p = get(tr.x, tr.y), f, exit, links, pos, c, u, v;
      if (tr.on && p) {
        f = tr.s / geo[tr.a][tr.b].len;
        exit = exitFor(tr.x, tr.y, tr.a);
        if (exit === tr.b) { return; }
        if (exit >= 0) {
          tr.b = exit;
        } else if (exitFor(tr.x, tr.y, tr.b) >= 0) {
          tr.a = exitFor(tr.x, tr.y, tr.b);
        } else {
          links = pieceLinks(shape, p)[0];
          u = shape.units[links[0]]; v = shape.units[tr.b];
          c = u[0] * v[0] + u[1] * v[1] > EPS;   // 가던 방향에 가까운 쪽으로
          tr.a = c ? links[1] : links[0];
          tr.b = c ? links[0] : links[1];
        }
        tr.s = f * geo[tr.a][tr.b].len;
        return;
      }
      if (tr.on && facing(tr.x, tr.y, tr.b)) {
        enterNext(tr);
        emit('jump', tr);
        return;
      }
      pos = poseOf(tr);
      c = nearestTrack(pos.x, pos.y);
      if (!c) { tr.on = false; return; }
      putTrain(tr, c);
      emit('jump', tr);
    }
    function enterNext(tr) {
      var c = shape.neighbor(tr.x, tr.y, tr.b);
      tr.x = c.x; tr.y = c.y;
      tr.a = opp(tr.b);
      tr.b = exitFor(c.x, c.y, tr.a);
      tr.s = 0;
    }
    function advance(tr, dist) {
      var guard = 0, len, open, limit, t;
      while (dist > EPS && guard++ < 1000) {
        len = geo[tr.a][tr.b].len;
        open = facing(tr.x, tr.y, tr.b);
        limit = open ? len : len - END_INSET;
        if (tr.s + dist < limit) { tr.s += dist; return; }
        dist -= Math.max(0, limit - tr.s);
        tr.s = Math.max(tr.s, limit);
        if (open) {
          enterNext(tr);
        } else {                        // 끝이나 끊긴 곳: 항상 되돌아간다
          t = tr.a; tr.a = tr.b; tr.b = t;
          tr.s = len - tr.s;
          tr.backward = !tr.backward;
          emit('reverse', tr);
        }
      }
    }

    game.startTrain = function (x, y) {
      var tr = game.trains[0], given = isNum(x) && isNum(y), from, c;
      if (given || !tr || !tr.on) {
        from = given ? { x: x, y: y } : (lastStart || { x: 0, y: 0 });
        from = shape.center(from.x, from.y);
        c = nearestTrack(from.x, from.y);
        if (!c) { return false; }
        if (!tr) { tr = {}; game.trains.push(tr); }
        putTrain(tr, c);
      }
      game.running = true;
      return true;
    };
    game.stopTrain = function () { game.running = false; };
    game.update = function (dt) {
      var moved = false;
      if (!game.running || !(dt > 0)) { return false; }
      dt = Math.min(dt, MAX_DT);
      game.trains.forEach(function (tr) {
        if (tr.on) { advance(tr, game.speed * dt); moved = true; }
      });
      return moved;
    };
    game.pose = function (index) {
      var tr = game.trains[index || 0];
      return tr && tr.on ? poseOf(tr) : null;
    };
    game.takeEvents = function () { var out = events; events = []; return out; };

    return game;
  }

  return { createGame: createGame, SHAPES: SHAPES, linkGeometry: linkGeometry, pointAt: pointAt };
});
