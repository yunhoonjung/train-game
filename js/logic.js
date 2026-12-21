/* 선로, 긋기, 되돌리기, 역, 기차 주행 규칙(SPEC 2-4, 2-5, 5-1~5-4, 7-2). 화면(DOM, 캔버스)을 쓰지 않는다.
   전역: window.TrainLogic (Node는 require)
   의존: TrainGrid(js/grid.js, 놓인 조각만 담는 판)

   단위: 칸(칸 1개 = 1, 칸 (x,y)의 가운데 = (x+0.5, y+0.5)), 시간은 초, 속도는 초당 칸. px와 ms는 없다.
   방향(4각): 0 위, 1 오른쪽, 2 아래, 3 왼쪽. 조각: {t: 종류 이름, r: 시계 방향 회전 수}(역은 i 그림표, n 이름도).
   조각 객체는 읽기만 한다(되돌리기가 옛 객체를 그대로 다시 넣는다).

   모듈 함수:
     createGame(opt)          opt {w, h 칸, speed 초당 칸(기본 1.5), shape 'square'} → game
     SHAPES, linkGeometry(shape, a, b), pointAt(geometry, f 0~1)   그리기용 길 모양
     makeRng(seed)            seed 정수 → function() 0 이상 1 미만(같은 seed = 같은 수열)
   game 공개 함수:
     선로 편집(되돌리기 한 번 = 이벤트 edit 하나)
       strokeStart(px, py, 'draw'|'erase')  px, py 칸(소수). 판 밖이거나 긋는 중이면 false
       strokeTo(px, py) → 판이 바뀌었으면 true.  strokeEnd() → 확정했으면 true.  strokeCancel() → 되돌렸으면 true
       stroking() → 긋는 중이면 true(이때는 저장하지 않는다)
       place(x, y, type, r?)    r 생략: 이웃과 가장 잘 이어지는 방향. tapPiece(x, y, type): 같으면 돌리고, 다르면 바꾸고, 비면 놓음(2-4)
       rotate(x, y), erase(x, y), clear(), undo(), canUndo(), setStation(x, y, {i 0~11, n 이름}) → 바뀌었으면 true
     읽기
       get(x, y) → 조각 또는 null. connected(x, y, d) → 변 d가 이웃과 이어졌나. geometry(a, b) → 칸 가운데 기준 길 모양
       eachPiece(fn(x, y, piece, links)), eachIn(x0, y0, x1, y1, fn)  칸 번호 오름차순. links: [[변, 변], ...]
       component(x, y) → 이어진 덩어리 번호(편집 뒤 처음 물을 때 다시 셈) 또는 -1. stations() → [{x, y, i, n}]
       version(선로가 바뀌면 커짐), dirty() → 지난번 이후 바뀐 칸 사각형 {x0, y0, x1, y1}(끝 포함) 또는 null
     기차
       startTrain(x?, y?, from?) → 선로가 없으면 false. 칸 (x,y)에 변 from으로 들어온 방향으로 올린다(from 생략: 이어진 쪽)
       stopTrain(). running(사용자가 누른 출발/멈춤 상태)
       update(dt 초) → 움직였거나 정차 시간이 흘렀으면 true. 한 번에 최대 0.1초만 진행한다
       pose(i) → {x, y, angle 달리는 방향 라디안, backward 미는 중} 또는 null. 기관차가 숨었으면 맨 앞 차량
       poses(i) → [{x, y, angle 기관차가 향한 쪽, kind 'engine'|'car1'|'car2', shown}] 또는 []
       setSpeed(v 초당 칸), reverse(i), hold(i, 초 남은 정차 시간, 0이면 바로 출발), setKind(i, 'steam'|'diesel'|'fast')
     이벤트와 저장
       takeEvents() → 이벤트 배열(최대 32, ARCHITECTURE 4-1: reverse, jump, enter, loop, arrive, depart, cars, lay, edit, joined, budget, short)
       dump() → {p, fx, st, sw, tr}(fx=fixed 칸 좌표 x,y 평평한 배열)(SPEC 7-2 형식). load(obj, opt?) → 버린 항목 수, obj가 이상하면 -1(판은 그대로)
         load로 들어온 칸은 fixed(지워도 개수를 돌려주지 않음). opt {fixed:false}이면 일반 칸(단 obj.fx에 적힌 칸은 계속 fixed). 개수는 dump/load에 없다
     분기(SPEC 8절. 조각 yl yr yt(Y분기), cross(교차)는 상태 0/1. 개수는 rail 1)
       toggleSwitch(x, y) → 'now' | 'reserved'(차량이 걸쳐 있어 예약) | 'cancelled' | false.  setAuto(x, y, on) → 자동 분기(Y만). 예약과 자동 전환은 마지막 차량이 나간 update에서
       switchAt(x, y) → {state, auto, pending, locked} 또는 null. 이벤트 {type:'switch', x, y, state}(바뀔 때마다. 가지로 들어와 열릴 때도)
     개수(EDU 1절. setBudget을 부르지 않으면 제한 없음, 동작 변화 없음)
       setBudget({rail, obj, railMax?, objMax?} | null)  남은 개수 정하기. null이면 제한 없음. 이벤트 budget
       getBudget() → {rail, obj} 또는 null.  short(kind 'rail'|'obj') → 남은 것이 0이면 true
       칸의 종류가 바뀐 만큼만 쓰고 돌려줌. 모자라면 판을 바꾸지 않고(긋기는 살 수 있는 앞부분까지만) 이벤트 short,
       되돌리기가 모자라면 막힘(기록 유지, 이벤트 short). 긋다 취소는 쓴 만큼 돌려줌. 이벤트 {type:'budget', rail, obj}, {type:'short', kind}
   상태: 판(grid), 되돌리기(바뀐 칸 목록 50개), 긋기(처음 건드린 칸의 원래 값), 기차, 덩어리 번호, 이벤트 대기열 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) { module.exports = factory(require('./grid.js')); }
  else { root.TrainLogic = factory(root.TrainGrid); }
})(this, function (TrainGrid) {
  'use strict';

  // ---- 기준값 ----
  var EPS = 1e-9;
  var MAX_DT = 0.1;          // 초. 앱이 멈췄다 돌아와도 기차가 튀지 않게 한 번에 이만큼만
  var MAX_UNDO = 50;
  var MAX_EVENTS = 32;
  var MAX_TRAINS = 3;
  var STROKE_MARGIN = 0.12;  // 칸 경계를 이만큼 넘어야 다음 칸으로 본다(손 떨림)
  var CAR_HALF = 0.38;       // 차량 중심에서 앞뒤 끝까지(칸). 분기 잠금 판단에 씀
  var CAR_GAP = 0.78;        // 차량 중심 사이(칸)
  var END_GAP = 0.42;        // 막다른 길: 맨 앞 차량 중심이 선로 끝에서 이만큼에 서면 되돌아섬(칸)
  var END_WAIT_S = 0.3;      // 막다른 길에서 서 있는 시간
  var STATION_WAIT_S = 0.8;  // 역 정차 기본(태울 것이 있으면 손님 모듈이 hold로 늘림)
  var RESTOP_DIST = 1;       // 출발 뒤 이만큼 가야 같은 역에 다시 선다(칸)
  var START_S = 0.5, BRAKE_S = 0.4, TURN_S = 0.3, SPEED_CHANGE_S = 0.5;  // 가속, 멈춤, 방향 전환 감속, 속도 바꿈(초)
  var CARS_BY_LEN = [[3.4, 2], [2.4, 1], [0, 0]];  // 이어진 길 길이(칸) 이상 → 보이는 객차 수
  var BOUNCE_LEN = 1.3;      // 이보다 짧은 길은 제자리에서 들썩임
  var SPEEDS = [1.5, 2.6];   // 저장 sp 0 거북이, 1 토끼(초당 칸)
  var KINDS = ['steam', 'diesel', 'fast'];
  var VEHICLES = ['engine', 'car1', 'car2'];
  var ICON_COUNT = 12, NAME_MAX = 12;

  /* 타일 모양과 조각 표. 조각을 더할 때는 pieces에 한 줄(links, 저장 번호 no)을 더한다.
     no는 저장 형식(SPEC 7-2)의 번호라 바꾸거나 다시 쓰지 않는다. onStraight: 직선 자리에만 놓는 조각(2-4). c: 개수 종류 'rail'|'obj'(없으면 세지 않음, EDU 1-1).
     6각은 같은 항목을 가진 자료를 SHAPES에 더하면 된다. */
  var SHAPES = {
    square: {
      n: 4,
      units: [[0, -1], [1, 0], [0, 1], [-1, 0]],
      pieces: {
        straight: { links: [[1, 3]], no: 0, c: 'rail' },
        curve: { links: [[0, 1]], no: 1, c: 'rail' },
        station: { links: [[1, 3]], no: 2, onStraight: true, station: true, c: 'obj' },
        tunnel: { links: [[1, 3]], no: 3, onStraight: true, c: 'obj' },
        cross: { links: [[1, 3], [0, 2]], no: 4, c: 'rail', sw: { states: [[[1, 3], [0, 2]], [[0, 1], [2, 3]]] } },
        // 분기: links는 이어짐(놓기, 덩어리)용 전부, sw.states[상태]는 그 상태에 열린 길, sw.stem은 줄기 변(r0)
        yl: { links: [[2, 0], [2, 3]], no: 5, c: 'rail', sw: { stem: 2, states: [[[2, 0]], [[2, 3]]] } },
        yr: { links: [[2, 0], [2, 1]], no: 6, c: 'rail', sw: { stem: 2, states: [[[2, 0]], [[2, 1]]] } },
        yt: { links: [[2, 3], [2, 1]], no: 7, c: 'rail', sw: { stem: 2, states: [[[2, 3]], [[2, 1]]] } }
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
  function isInt(v) { return isNum(v) && Math.floor(v) === v; }
  function isArray(v) { return Object.prototype.toString.call(v) === '[object Array]'; }
  function byNumber(a, b) { return a - b; }
  function sameCell(a, b) { return a.x === b.x && a.y === b.y; }
  function sameLink(l, a, b) { return (l[0] === a && l[1] === b) || (l[0] === b && l[1] === a); }
  function samePiece(a, b) {
    if (a === b) { return true; }
    return !!(a && b && a.t === b.t && a.r === b.r && a.i === b.i && a.n === b.n);
  }

  function pieceLinks(shape, piece) {
    return shape.pieces[piece.t].links.map(function (l) {
      return [(l[0] + piece.r) % shape.n, (l[1] + piece.r) % shape.n];
    });
  }

  // 모양 비교용 열쇠. Y분기는 상태별 길도 넣는다(교차는 돌려도 같은 조각으로 두어 r은 늘 0, 꺾기는 [0,1]+[2,3])
  function linkKey(shape, piece) {
    var def = shape.pieces[piece.t].sw, all = pieceLinks(shape, piece);
    if (def && def.stem !== undefined) {
      def.states.forEach(function (st, k) {
        all = all.concat(st.map(function (l) { return [(l[0] + piece.r) % shape.n, (l[1] + piece.r) % shape.n, k]; }));
      });
    }
    return all.map(function (l) {
      if (l.length > 2) { return 's' + l[2] + ':' + Math.min(l[0], l[1]) + '-' + Math.max(l[0], l[1]); }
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

  /* 변 a에서 변 b로 가는 길의 모양. 칸 가운데가 (0,0).
     반환: arc false면 (x0,y0)→(x1,y1) 직선, true면 원호(cx, cy, r, start, end, ccw). len 길이(칸), heading 시작 방향(라디안) */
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

  /* 길 위의 비율 f(0~1) 지점. 반환 {x, y 칸 가운데 기준, angle a→b 방향 라디안} */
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

  /* 시드 난수(Park-Miller). seed 정수 → function() 0 이상 1 미만. 왜: Math.random은 재현이 안 된다 */
  function makeRng(seed) {
    var M = 2147483647;
    var s = Math.floor(Math.abs(isNum(seed) ? seed : 1)) % M;
    if (s === 0) { s = 1; }
    return function () {
      s = (s * 16807) % M;
      return (s - 1) / (M - 1);
    };
  }

  /* 판 하나와 그 위의 기차. opt {w, h 칸, speed 초당 칸, shape}. 반환: game(맨 위 주석의 공개 함수) */
  function createGame(opts) {
    opts = opts || {};
    var shape = SHAPES[opts.shape || 'square'];
    if (!shape) { throw new Error('unknown shape'); }
    var n = shape.n;
    var w = opts.w || 12, h = opts.h || 7;
    var grid = TrainGrid.create(w, h);
    var history = [];         // [{kind, list: [[칸 번호, 전, 후], ...]}]
    var change = null;        // 편집 중: 칸 번호 → 처음 값
    var stroke = null;        // {mode, saved: 칸 번호 → 처음 값, path, last}
    var stationKeys = {};     // 역이 있는 칸 번호
    var sw = {}, swKept = {};              // 분기 칸 번호 → {s 열린 길 0/1, auto, pend 전환 예약, arm 자동 분기 차례 대기}. 조각 밖에 둔다(전환은 되돌리기 대상이 아님)
    var comp = {}, compNext = 0, compDirty = true;   // 칸 번호 → 덩어리 번호
    var dirtyBox = null;
    var events = [];
    var lastStart = null;     // 마지막으로 그은 선의 첫 칸
    var bud = null;           // 남은 개수 {rail, obj}. null이면 제한 없음. 칸이 바뀔 때만 고친다
    var budMax = { rail: Infinity, obj: Infinity };   // 돌려받아 넘는 몫은 버린다
    var geo = [];
    var byNo = {};
    var i, j, name;
    for (i = 0; i < n; i++) {
      geo.push([]);
      for (j = 0; j < n; j++) { geo[i].push(i === j ? null : linkGeometry(shape, i, j)); }
    }
    for (name in shape.pieces) { if (has(shape.pieces, name)) { byNo[shape.pieces[name].no] = name; } }

    var game = {
      shape: shape, w: w, h: h, version: 0, running: false, trains: [],
      speed: opts.speed || SPEEDS[0]
    };

    function emit(ev) {
      events.push(ev);
      if (events.length > MAX_EVENTS) { events.shift(); }
    }

    // ---- 판과 연결 ----
    function inside(x, y) { return grid.inside(x, y); }
    function get(x, y) { return grid.get(x, y); }
    function keyX(key) { return key % w; }
    function keyY(key) { return (key - key % w) / w; }
    function atKey(key) { return grid.get(keyX(key), keyY(key)); }
    function isStation(p) { return !!(p && shape.pieces[p.t].station); }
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
    // ---- 분기 ----
    function swDef(p) { return p ? shape.pieces[p.t].sw || null : null; }
    function rotLinks(list, r) {
      return list.map(function (l) { return [(l[0] + r) % n, (l[1] + r) % n]; });
    }
    function stemOf(p) { var def = swDef(p); return def && def.stem !== undefined ? (def.stem + p.r) % n : -1; }
    // 이 칸의 상태 s에서 열린 길들
    function openLinks(p, s) { return rotLinks(swDef(p).states[s], p.r); }
    function swAt(x, y) { return has(sw, y * w + x) ? sw[y * w + x] : null; }
    function otherEnd(links, from) {
      var k;
      for (k = 0; k < links.length; k++) {
        if (links[k][0] === from) { return links[k][1]; }
        if (links[k][1] === from) { return links[k][0]; }
      }
      return -1;
    }
    /* 변 from으로 들어가면 나가는 변(분기는 지금 상태 기준, 가지로 들어오면 줄기), 없으면 -1.
       분기가 아닌 조각은 exitFor와 같다. 왜: 이어짐(exitFor)은 상태와 무관하고 달리는 길만 상태를 따라야 한다 */
    function routeFor(x, y, from) {
      var p = get(x, y), st, stem;
      if (!swDef(p)) { return exitFor(x, y, from); }
      st = swAt(x, y);
      stem = stemOf(p);
      if (stem >= 0 && from !== stem) { return exitFor(x, y, from) >= 0 ? stem : -1; }
      return otherEnd(openLinks(p, st ? st.s : 0), from);
    }
    // 지나온 길 a→b가 이 칸에서 어느 상태로든 가능한가. 왜: 전환해도 이미 지나온 길이 깨지면 안 된다
    function hasRoute(x, y, a, b) {
      var p = get(x, y), def = swDef(p), s;
      if (!p) { return false; }
      if (exitFor(x, y, a) === b) { return true; }
      for (s = 0; def && s < def.states.length; s++) {
        if (otherEnd(openLinks(p, s), a) === b) { return true; }
      }
      return false;
    }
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
    function markDirty(x, y) {
      if (!dirtyBox) { dirtyBox = { x0: x, y0: y, x1: x, y1: y }; return; }
      dirtyBox.x0 = Math.min(dirtyBox.x0, x); dirtyBox.y0 = Math.min(dirtyBox.y0, y);
      dirtyBox.x1 = Math.max(dirtyBox.x1, x); dirtyBox.y1 = Math.max(dirtyBox.y1, y);
    }
    // 역에 처음 쓸 그림표: 가장 적게 쓰인 번호
    function freeIcon() {
      var used = [], k, best = 0, p;
      for (k = 0; k < ICON_COUNT; k++) { used.push(0); }
      for (k in stationKeys) {
        if (has(stationKeys, k)) { p = atKey(+k); used[p.i] = (used[p.i] || 0) + 1; }
      }
      for (k = 1; k < ICON_COUNT; k++) { if (used[k] < used[best]) { best = k; } }
      return best;
    }
    // 새 조각. 역이 역으로 바뀌면 그림표와 이름을 이어받는다
    function makePiece(type, r, old) {
      var p = { t: type, r: r };
      if (shape.pieces[type].station) {
        p.i = isStation(old) ? old.i : freeIcon();
        p.n = isStation(old) ? old.n : '';
      }
      if (old && old.fx && kindOf(old) === kindOf(p)) { markFixed(p); }  // 돌려서 개수를 모으는 일 방지
      return p;
    }

    // ---- 개수 ----
    function kindOf(p) { return p ? shape.pieces[p.t].c || null : null; }
    function markFixed(p) { Object.defineProperty(p, 'fx', { value: true }); return p; }  // 열거 안 됨: 조각 비교와 저장에 안 보임
    function heldKind(p) { return p && !p.fx ? kindOf(p) : null; }   // 개수를 쓴 조각의 종류
    // [[전, 후], ...] → 순 사용량 {rail, obj}(음수는 돌려받음)
    function needOf(pairs) {
      var need = { rail: 0, obj: 0 }, k, a, b;
      for (k = 0; k < pairs.length; k++) {
        a = heldKind(pairs[k][0]); b = heldKind(pairs[k][1]);
        if (a !== b) { if (b) { need[b]++; } if (a) { need[a]--; } }
      }
      return need;
    }
    function lacking(need, from) { return need.rail > from.rail ? 'rail' : (need.obj > from.obj ? 'obj' : null); }
    function limit(v, kind) { return Math.max(0, Math.min(budMax[kind], v)); }
    function setBud(rail, obj) {
      if (rail === bud.rail && obj === bud.obj) { return; }
      bud.rail = rail; bud.obj = obj;
      emit({ type: 'budget', rail: rail, obj: obj });
    }
    function applyNeed(base, need) { setBud(limit(base.rail - need.rail, 'rail'), limit(base.obj - need.obj, 'obj')); }
    function listPairs(list, back) {
      return list.map(function (e) { return back ? [e[2], e[1]] : [e[1], e[2]]; });
    }

    /* 모든 판 쓰기는 여기로. 왜: 되돌리기와 긋기가 "처음 건드린 칸의 원래 값"만 기억하게 하려고 */
    function put(x, y, piece) {
      var key = y * w + x, prev = grid.set(x, y, piece || null);
      if (change && !has(change, key)) { change[key] = prev; }
      if (stroke && !has(stroke.saved, key)) { stroke.saved[key] = prev; }
      if (isStation(piece)) { stationKeys[key] = true; } else { delete stationKeys[key]; }
      trackSwitch(key, prev, piece);
      markDirty(x, y);
    }
    // 분기 상태는 조각이 바뀔 때 따라간다. 같은 종류를 돌리면 유지, 지우면 잠깐 기억해 되돌리기 때 상태도 돌아옴
    function trackSwitch(key, prev, piece) {
      var had = has(sw, key) ? sw[key] : null;
      if (had && !(piece && prev && piece.t === prev.t)) { swKept[key] = { t: prev.t, st: had }; delete sw[key]; had = null; }
      if (!swDef(piece) || had) { return; }
      sw[key] = swKept[key] && swKept[key].t === piece.t ? swKept[key].st : { s: 0, auto: false, pend: false, arm: false };
      delete swKept[key];
    }
    function putAt(c, piece) { put(c.x, c.y, piece); }

    // ---- 변경 기록 ----
    // 처음 값 목록 → 실제로 달라진 칸만 [칸 번호, 전, 후]
    function diffList(saved) {
      var keys = [], list = [], k, now;
      for (k in saved) { if (has(saved, k)) { keys.push(+k); } }
      keys.sort(byNumber);
      for (k = 0; k < keys.length; k++) {
        now = atKey(keys[k]);
        if (!samePiece(saved[keys[k]], now)) { list.push([keys[k], saved[keys[k]], now]); }
      }
      return list;
    }
    function touched() {
      game.version++;
      compDirty = true;
      if (!stroke) { game.trains.forEach(syncTrain); }
    }
    function clearLoops() { game.trains.forEach(function (tr) { tr.loop = {}; }); }
    // 되돌리기 한 번 분량을 확정한다
    function commit(kind, list) {
      history.push({ kind: kind, list: list });
      if (history.length > MAX_UNDO) { history.shift(); }
      touched();
      clearLoops();
      emit({ type: 'edit', kind: kind, x: keyX(list[0][0]), y: keyY(list[0][0]) });
    }
    // 편집 한 번의 개수를 치른다. 모자라면 판을 원래대로 돌리고 false
    function payList(list) {
      var need = needOf(listPairs(list, false)), lack = lacking(need, bud), k;
      if (lack) {
        for (k = list.length - 1; k >= 0; k--) { put(keyX(list[k][0]), keyY(list[k][0]), list[k][1]); }
        emit({ type: 'short', kind: lack });
        return false;
      }
      applyNeed(bud, need);
      return true;
    }
    function edit(kind, fn) {
      var list;
      game.strokeEnd();
      swKept = {};   // 분기 상태 기억은 바로 다음 되돌리기 한 번만을 위한 것
      change = {};
      fn();
      list = diffList(change);
      change = null;
      if (!list.length) { return false; }
      if (bud && !payList(list)) { return false; }
      commit(kind, list);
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
        putAt(c, makePiece(shape.cross, 0, old));
        return;
      }
      for (k = 0; k < types.length; k++) {
        for (r = 0; r < n; r++) {
          links = pieceLinks(shape, { t: types[k], r: r });
          if (links.length === 1 && sameLink(links[0], a, b)) {
            putAt(c, makePiece(types[k], r, old));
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
    // 긋기 시작 전 그 칸의 값
    function origAt(c) {
      var key = c.y * w + c.x;
      return has(stroke.saved, key) ? stroke.saved[key] : get(c.x, c.y);
    }
    // 건드린 칸을 원래 값으로 되돌리고 경로 앞 len칸만 다시 깐다
    function layPrefix(len) {
      var saved = stroke.saved, path = stroke.path, k;
      for (k in saved) { if (has(saved, k)) { put(keyX(+k), keyY(+k), saved[k]); } }
      if (stroke.mode === 'erase') {
        path.forEach(function (c) { putAt(c, null); });
      } else {
        layPath(len < path.length ? path.slice(0, len) : path);
      }
    }
    function strokeNeed() {
      var pairs = [], k;
      for (k in stroke.saved) { if (has(stroke.saved, k)) { pairs.push([stroke.saved[k], atKey(+k)]); } }
      return needOf(pairs);
    }
    // 개수가 모자라면 살 수 있는 가장 긴 앞부분까지만 깐다(이진 탐색: 판 크기와 무관)
    function fitPrefix() {
      var total = stroke.path.length, lo = 1, hi = total - 1, mid, lack;
      layPrefix(total);
      lack = bud && stroke.mode === 'draw' ? lacking(strokeNeed(), stroke.base) : null;
      if (!lack) { return; }
      while (lo < hi) {
        mid = (lo + hi + 1) >> 1;
        layPrefix(mid);
        if (lacking(strokeNeed(), stroke.base)) { hi = mid - 1; } else { lo = mid; }
      }
      layPrefix(lo);
      if (stroke.shortAt !== total) { stroke.shortAt = total; emit({ type: 'short', kind: lack }); }
    }
    /* 건드린 칸을 원래 값으로 되돌리고 지금 길을 다시 깐다. 비용 = 건드린 칸 + 길 길이(판 크기와 무관) */
    function rebuild() {
      var saved = stroke.saved, before = {}, k, changed = false;
      for (k in saved) { if (has(saved, k)) { before[k] = atKey(+k); } }
      fitPrefix();
      for (k in saved) {
        if (has(saved, k) && !samePiece(has(before, k) ? before[k] : saved[k], atKey(+k))) { changed = true; break; }
      }
      if (bud) { applyNeed(stroke.base, strokeNeed()); }
      if (changed) { touched(); }
      return changed;
    }
    function lay(c, step) {
      if (stroke.mode === 'draw') { emit({ type: 'lay', x: c.x, y: c.y, step: step }); }
    }
    function pushCell(c) {
      var path = stroke.path;
      if (stroke.mode === 'draw' && path.length > 1 && sameCell(path[path.length - 2], c)) {
        path.pop();                     // 되짚으면 그은 만큼 물린다
        lay(c, -1);
      } else {
        path.push(c);
        lay(c, 1);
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
          if (sameCell(path[k], target)) { path.length = k + 1; lay(target, -1); return; }  // 빠르게 되짚음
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
      if (origAt(a) || origAt(b)) { return; }
      if (connectedEnds(b).length !== 1) { return; }
      if (connectedEnds(a).length !== 1) {
        // 교차점에서 시작한 8자: 시작 칸을 곧게 가로질러 닫을 수 있을 때만
        d0 = dirTo(a, path[1]);
        p = get(a.x, a.y);
        if (p.t !== shape.byTurn[n / 2] || exitFor(a.x, a.y, d0) >= 0 || dirTo(a, b) !== opp(d0)) { return; }
      }
      path.push(a);
      lay(a, 1);
      rebuild();
    }

    game.strokeStart = function (px, py, mode) {
      if (stroke || !isNum(px) || !isNum(py)) { return false; }
      var c = shape.cellAt(px, py);
      if (!inside(c.x, c.y)) { return false; }
      swKept = {};
      stroke = {
        mode: mode === 'erase' ? 'erase' : 'draw', saved: {}, path: [c], last: { x: px, y: py },
        base: bud ? { rail: bud.rail, obj: bud.obj } : null, shortAt: 0   // base: 긋기 전 개수(취소하면 이만큼으로)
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
      var s = stroke, list = diffList(s.saved);
      stroke = null;
      if (!list.length) { game.trains.forEach(syncTrain); return false; }
      if (s.mode === 'draw') { lastStart = s.path[0]; }
      commit(s.mode === 'erase' ? 'erase' : 'stroke', list);
      return true;
    };
    game.strokeCancel = function () {
      if (!stroke) { return false; }
      var saved = stroke.saved, changed = diffList(saved).length > 0, k;
      for (k in saved) { if (has(saved, k)) { put(keyX(+k), keyY(+k), saved[k]); } }
      if (bud && stroke.base) { setBud(stroke.base.rail, stroke.base.obj); }
      stroke = null;
      if (changed) { touched(); } else { game.trains.forEach(syncTrain); }
      return changed;
    };
    game.stroking = function () { return !!stroke; };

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
    function placeAs(kind, x, y, type, rot) {
      if (!inside(x, y) || !has(shape.pieces, type)) { return false; }
      return edit(kind, function () {
        var count = rotations(shape, type);
        var r = isNum(rot) ? ((Math.round(rot) % count) + count) % count : bestRotation(x, y, type);
        put(x, y, makePiece(type, r, get(x, y)));
      });
    }
    function isStraightLike(p) {
      var l = pieceLinks(shape, p);
      return l.length === 1 && l[0][1] === opp(l[0][0]);
    }
    game.place = function (x, y, type, rot) { return placeAs('place', x, y, type, rot); };
    game.rotate = function (x, y) {
      var p = get(x, y);
      if (!p || (swDef(p) && occupied(x, y))) { return false; }   // 차량이 걸친 분기는 돌리지 않는다
      return placeAs('turn', x, y, p.t, p.r + 1);
    };
    /* 조각 카드로 칸을 톡(SPEC 2-4). 같은 조각이면 돌리고, 다르면 바꾸고, 비면 놓는다.
       역, 터널은 양쪽이 이어진 곡선과 교차에는 놓지 않는다(false). 직선 자리에 놓으면 방향을 유지한다. */
    game.tapPiece = function (x, y, type) {
      var p = get(x, y);
      if (!inside(x, y) || !has(shape.pieces, type)) { return false; }
      if (p && p.t === type) { return game.rotate(x, y); }
      if (p && shape.pieces[type].onStraight) {
        if (pieceLinks(shape, p).length > 1) { return false; }
        if (isStraightLike(p)) { return placeAs('place', x, y, type, p.r); }
        if (connectedEnds({ x: x, y: y }).length > 1) { return false; }
      }
      return game.place(x, y, type);
    };
    game.erase = function (x, y) {
      if (!inside(x, y)) { return false; }
      return edit('erase', function () { put(x, y, null); });
    };
    game.clear = function () {
      return edit('clear', function () { grid.each(function (x, y) { put(x, y, null); }); });
    };
    /* 역의 그림표와 이름 바꾸기(되돌리기에 들어감). info {i 0~11 정수, n 문자열}. 반환: 바뀌었으면 true */
    game.setStation = function (x, y, info) {
      var p = get(x, y);
      if (!isStation(p) || !info) { return false; }
      return edit('label', function () {
        var q = makePiece(p.t, p.r, p);
        if (isInt(info.i) && info.i >= 0 && info.i < ICON_COUNT) { q.i = info.i; }
        if (typeof info.n === 'string') { q.n = info.n.slice(0, NAME_MAX); }
        put(x, y, q);
      });
    };
    /* 남은 개수 정하기. b {rail, obj 0 이상 정수, railMax?, objMax? 돌려받을 때 넘으면 버리는 최대치} 또는 null(제한 없음) */
    game.setBudget = function (b) {
      var need;
      if (!b || typeof b !== 'object') { bud = null; budMax = { rail: Infinity, obj: Infinity }; return; }
      budMax = {
        rail: isNum(b.railMax) && b.railMax >= 0 ? Math.floor(b.railMax) : Infinity,
        obj: isNum(b.objMax) && b.objMax >= 0 ? Math.floor(b.objMax) : Infinity
      };
      bud = { rail: limit(isNum(b.rail) ? Math.floor(b.rail) : 0, 'rail'), obj: limit(isNum(b.obj) ? Math.floor(b.obj) : 0, 'obj') };
      if (stroke) {   // 긋는 중에 바뀌면 긋기 전 값을 다시 계산
        need = strokeNeed();
        stroke.base = { rail: bud.rail + need.rail, obj: bud.obj + need.obj };
      }
      emit({ type: 'budget', rail: bud.rail, obj: bud.obj });
    };
    game.getBudget = function () { return bud ? { rail: bud.rail, obj: bud.obj } : null; };
    game.short = function (kind) { return !!bud && has(bud, kind) && bud[kind] < 1; };
    game.canUndo = function () { return history.length > 0; };
    game.undo = function () {
      var entry, k, need, lack;
      if (stroke && game.strokeCancel()) { return true; }  // 긋는 중이면 그 선만 없앤다
      if (!history.length) { return false; }
      entry = history[history.length - 1];
      if (bud) {
        need = needOf(listPairs(entry.list, true)); lack = lacking(need, bud);
        if (lack) { emit({ type: 'short', kind: lack }); return false; }   // 기록은 남긴다
        applyNeed(bud, need);
      }
      history.pop();
      for (k = entry.list.length - 1; k >= 0; k--) {
        put(keyX(entry.list[k][0]), keyY(entry.list[k][0]), entry.list[k][1]);
      }
      touched();
      clearLoops();
      emit({ type: 'edit', kind: 'undo', x: keyX(entry.list[0][0]), y: keyY(entry.list[0][0]) });
      return true;
    };

    // ---- 읽기 ----
    game.get = get;
    game.connected = connected;
    game.geometry = function (a, b) { return geo[a][b]; };
    game.eachPiece = function (fn) {
      grid.each(function (x, y, p) { fn(x, y, p, pieceLinks(shape, p)); });
    };
    game.eachIn = function (x0, y0, x1, y1, fn) {
      grid.eachIn(x0, y0, x1, y1, function (x, y, p) { fn(x, y, p, pieceLinks(shape, p)); });
    };
    game.stations = function () {
      var keys = [], k;
      for (k in stationKeys) { if (has(stationKeys, k)) { keys.push(+k); } }
      keys.sort(byNumber);
      return keys.map(function (key) {
        var p = atKey(key);
        return { x: keyX(key), y: keyY(key), i: p.i, n: p.n };
      });
    };
    game.dirty = function () { var box = dirtyBox; dirtyBox = null; return box; };

    // ---- 덩어리(이어진 선로) ----
    function flood(x0, y0, mark) {
      var stack = [x0, y0], members = [], x, y, d, c, key;
      mark[y0 * w + x0] = -1;
      while (stack.length) {
        y = stack.pop(); x = stack.pop();
        members.push(y * w + x);
        for (d = 0; d < n; d++) {
          if (!connected(x, y, d)) { continue; }
          c = shape.neighbor(x, y, d);
          key = c.y * w + c.x;
          if (!has(mark, key)) { mark[key] = -1; stack.push(c.x, c.y); }
        }
      }
      return members;
    }
    /* 편집 뒤 한 번만 다시 센다. 번호는 가능하면 예전 번호를 이어 쓴다(손님 모듈이 덜 헷갈리게).
       예전 덩어리 둘 이상이 하나가 되면 joined {a, b}(예전 번호 두 개) */
    function refreshComponents() {
      var old = comp, next = {}, taken = {};
      if (!compDirty) { return; }
      compDirty = false;
      grid.each(function (x, y) {
        var members, olds = [], id = -1, k, o;
        if (has(next, y * w + x)) { return; }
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
        if (olds.length > 1) { emit({ type: 'joined', a: olds[0], b: olds[1] }); }
      });
      comp = next;
    }
    game.component = function (x, y) {
      refreshComponents();
      return inside(x, y) && has(comp, y * w + x) ? comp[y * w + x] : -1;
    };

    // ---- 기차의 길 ----
    /* 기차 = 지나온 길(path: 칸 하나마다 {x, y, a, b, len}, 기관차가 향한 쪽으로 a→b)과 그 위의 위치.
       e: path 처음부터 기관차 중심까지 거리(칸). 차량 j(0 기관차, 1, 2 객차)는 e - j*CAR_GAP.
       dir +1이면 기관차가 끌고, -1이면 민다(맨 뒤 차량 lead가 맨 앞). 되돌아서도 차량 순서는 그대로다. */
    function seg(x, y, a, b) { return { x: x, y: y, a: a, b: b, len: geo[a][b].len }; }
    function validSeg(s) { return hasRoute(s.x, s.y, s.a, s.b); }
    function pathLen(tr) {
      var k, sum = 0;
      for (k = 0; k < tr.path.length; k++) { sum += tr.path[k].len; }
      return sum;
    }
    function carPos(tr, j) { return tr.e - j * CAR_GAP; }
    function leadPos(tr) { return carPos(tr, tr.lead); }
    // q가 있는 칸. 경계에서는 달리는 쪽(pref) 칸을 고른다. 반환 {i, start}
    function locate(tr, q, pref) {
      var path = tr.path, start = 0, k, found = null;
      for (k = 0; k < path.length; k++) {
        if (pref > 0 && q < start + path[k].len - EPS) { return { i: k, start: start }; }
        if (pref < 0 && q > start + EPS) { found = { i: k, start: start }; }
        start += path[k].len;
      }
      if (found) { return found; }
      return pref > 0 ? { i: path.length - 1, start: start - path[path.length - 1].len } : { i: 0, start: 0 };
    }
    function pointOn(tr, q) {
      var loc = locate(tr, q, 1), s = tr.path[loc.i];
      var f = Math.min(Math.max((q - loc.start) / s.len, 0), 1);
      var p = pointAt(geo[s.a][s.b], f), c = shape.center(s.x, s.y);
      return { x: c.x + p.x, y: c.y + p.y, angle: p.angle };
    }
    function startDead(tr) { var s = tr.path[0]; return !facing(s.x, s.y, s.a); }
    function endDead(tr) { var s = tr.path[tr.path.length - 1]; return !facing(s.x, s.y, s.b); }
    function onPath(tr, q) { return q >= -EPS && q <= pathLen(tr) + EPS; }
    function clearOfEnds(tr, q) {
      return q >= (startDead(tr) ? END_GAP : 0) - EPS && q <= pathLen(tr) - (endDead(tr) ? END_GAP : 0) + EPS;
    }
    function carShown(tr, j) {
      var q = carPos(tr, j);
      return j <= tr.cars && onPath(tr, q) && (j === tr.lead || clearOfEnds(tr, q));
    }
    // 달리는 쪽 맨 앞에 보일 수 있는 차량. 없으면 -1
    function pickLead(tr) {
      var pass, j, best = -1;
      for (pass = 0; pass < 2 && best < 0; pass++) {
        for (j = 0; j <= tr.cars; j++) {
          if (!onPath(tr, carPos(tr, j)) || (pass === 0 && !clearOfEnds(tr, carPos(tr, j)))) { continue; }
          if (best < 0 || (tr.dir > 0 ? j < best : j > best)) { best = j; }
        }
      }
      return best;
    }
    function extendEnd(tr) {
      var s = tr.path[tr.path.length - 1], c, a;
      if (!facing(s.x, s.y, s.b)) { return false; }
      c = shape.neighbor(s.x, s.y, s.b);
      a = opp(s.b);
      tr.path.push(seg(c.x, c.y, a, routeFor(c.x, c.y, a)));
      return true;
    }
    function extendStart(tr) {
      var s = tr.path[0], c, b, added;
      if (!facing(s.x, s.y, s.a)) { return false; }
      c = shape.neighbor(s.x, s.y, s.a);
      b = opp(s.a);
      added = seg(c.x, c.y, routeFor(c.x, c.y, b), b);
      tr.path.unshift(added);
      tr.e += added.len;
      return true;
    }
    // 세 차량이 놓일 만큼 길을 지금 선로를 따라 늘리고, 필요 없는 칸은 버린다(path는 몇 칸뿐)
    function cover(tr) {
      var path = tr.path, guard = 0;
      while (carPos(tr, 2) < -EPS && guard++ < 10 && extendStart(tr)) { /* 뒤쪽 */ }
      while (tr.e > pathLen(tr) + EPS && guard++ < 20 && extendEnd(tr)) { /* 앞쪽 */ }
      while (path.length > 1 && path[0].len <= carPos(tr, 2) - EPS) { tr.e -= path[0].len; path.shift(); }
      while (path.length > 1 && pathLen(tr) - path[path.length - 1].len >= tr.e + EPS) { path.pop(); }
    }
    // 칸 (x,y)에서 변 out으로 나가 따라간 길이(칸). 같은 칸에 변 homeA로 돌아오면 고리
    function trace(x, y, out, homeA, budget) {
      var cx = x, cy = y, d = out, len = 0, guard = 0, c, inEdge, ex;
      while (len < budget && guard++ < 64) {
        if (!facing(cx, cy, d)) { return { len: len, loop: false }; }
        c = shape.neighbor(cx, cy, d);
        inEdge = opp(d);
        if (homeA >= 0 && c.x === x && c.y === y && inEdge === homeA) { return { len: len, loop: true }; }
        ex = routeFor(c.x, c.y, inEdge);
        len += geo[inEdge][ex].len;
        cx = c.x; cy = c.y; d = ex;
      }
      return { len: len, loop: false };
    }
    // 이어진 길의 길이로 보이는 객차 수를 정한다(5-2 표). 바뀌면 이벤트 cars
    function measureCars(tr) {
      var s = tr.path[locate(tr, leadPos(tr), tr.dir).i], cap = CARS_BY_LEN[0][0];
      var f = trace(s.x, s.y, s.b, s.a, cap), len = s.len + f.len, k, cars = 0;
      if (!f.loop && len < cap) { len += trace(s.x, s.y, s.a, -1, cap - len).len; }
      if (f.loop) { len = Infinity; }
      for (k = CARS_BY_LEN.length - 1; k >= 0; k--) { if (len >= CARS_BY_LEN[k][0]) { cars = CARS_BY_LEN[k][1]; } }
      tr.bounce = len < BOUNCE_LEN;
      if (tr.cars >= 0 && cars !== tr.cars) { emit({ type: 'cars', train: game.trains.indexOf(tr), shown: cars }); }
      tr.cars = cars;
    }
    // 그리기와 시험이 보는 칸(tr.x, tr.y)과 달리는 쪽 변(tr.a → tr.b)을 맞춘다
    function publish(tr) {
      var j = carShown(tr, 0) ? 0 : tr.lead, q = carPos(tr, j), s = tr.path[locate(tr, q, 1).i];
      tr.x = s.x; tr.y = s.y;
      tr.a = tr.dir > 0 ? s.a : s.b;
      tr.b = tr.dir > 0 ? s.b : s.a;
      tr.last = pointOn(tr, q);
    }
    // 길이나 앞뒤가 바뀐 뒤 객차 수, 길, 맨 앞 차량을 다시 맞춘다
    function settle(tr) {
      var q = leadPos(tr), j;
      measureCars(tr);
      if (tr.lead > tr.cars) { tr.lead = tr.cars; }
      cover(tr);
      j = pickLead(tr);
      if (j < 0) { tr.e = q; tr.lead = 0; cover(tr); j = 0; }  // 아무 차량도 못 놓이면 맨 앞 자리에 기관차를
      tr.lead = j;
      publish(tr);
    }

    // ---- 기차 놓기와 선로 변경 ----
    function newTrain() {
      return {
        kind: KINDS[0], on: false, path: [], e: 0, dir: 1, lead: 0, cars: -1, bounce: false,
        v: 0, target: null, rate: 0, turning: false, wait: 0, waitKind: null, stopAt: -1,
        stopKey: -1, since: RESTOP_DIST, loop: {}, last: null, x: 0, y: 0, a: 0, b: 0
      };
    }
    // 칸 (x,y)의 길 a→b 위, 들어온 변에서 s(칸) 지점에 기관차를 앞세워 놓는다
    function resetPath(tr, x, y, a, b, s) {
      tr.path = [seg(x, y, a, b)];
      tr.e = s; tr.dir = 1; tr.lead = 0; tr.on = true; tr.turning = false;
      tr.wait = 0; tr.waitKind = null; tr.loop = {};
      tr.stopKey = y * w + x; tr.since = 0;   // 역 위에 올려도 그 자리에서 바로 서지 않게
      settle(tr);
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
    // 칸 가운데에 올린다. from(들어온 변)이 그 칸의 길에 있으면 그 방향, 아니면 이어진 쪽을 보게
    function putTrain(tr, c, from) {
      var links = pieceLinks(shape, get(c.x, c.y)), l = links[0], k, turn, ex = routeFor(c.x, c.y, from);
      if (isInt(from) && ex >= 0) { resetPath(tr, c.x, c.y, from, ex, geo[from][ex].len / 2); return; }
      for (k = 1; k < links.length && !connected(c.x, c.y, l[0]) && !connected(c.x, c.y, l[1]); k++) {
        l = links[k];                   // 교차는 이어진 길을 고른다
      }
      turn = !connected(c.x, c.y, l[0]) || connected(c.x, c.y, l[1]);
      resetPath(tr, c.x, c.y, turn ? l[0] : l[1], turn ? l[1] : l[0], geo[l[0]][l[1]].len / 2);
    }
    function trainEvent(type, tr, extra) {
      var s = tr.path[locate(tr, leadPos(tr), 1).i];   // 위치는 맨 앞 차량의 칸(부딪힌 곳)
      var ev = { type: type, train: game.trains.indexOf(tr), x: s.x, y: s.y }, k;
      for (k in extra) { if (has(extra, k)) { ev[k] = extra[k]; } }
      emit(ev);
    }
    function jumpNearest(tr, pt) {
      var c = nearestTrack(pt.x, pt.y);
      if (!c) { tr.on = false; tr.v = 0; tr.last = pt; return; }
      putTrain(tr, c);
      trainEvent('jump', tr);
    }
    // 맨 앞 차량이 있는 칸은 그대로인데 지나온 길 일부가 바뀜: 바뀐 칸부터 잘라 내고 지금 선로로 다시 잇는다
    function cutInvalid(tr, at) {
      var path = tr.path, k, m;
      for (k = at + 1; k < path.length; k++) { if (!validSeg(path[k])) { path.length = k; break; } }
      for (k = at - 1; k >= 0; k--) {
        if (!validSeg(path[k])) {
          for (m = 0; m <= k; m++) { tr.e -= path[0].len; path.shift(); }
          break;
        }
      }
    }
    // 맨 앞 차량의 칸 모양이 바뀜: 같은 칸의 새 길로 옮겨 탄다(가던 비율 유지)
    function reorient(tr, loc, q) {
      var s = tr.path[loc.i], p = get(s.x, s.y), ta = tr.dir > 0 ? s.a : s.b, tb = tr.dir > 0 ? s.b : s.a;
      var f = tr.dir > 0 ? (q - loc.start) / s.len : (loc.start + s.len - q) / s.len, ex, l, u, v, c, ns;
      ex = routeFor(s.x, s.y, ta);
      if (ex >= 0) { tb = ex; } else if (routeFor(s.x, s.y, tb) >= 0) { ta = routeFor(s.x, s.y, tb); } else {
        l = pieceLinks(shape, p)[0];
        u = shape.units[l[0]]; v = shape.units[tb];
        c = u[0] * v[0] + u[1] * v[1] > EPS;   // 가던 방향에 가까운 쪽으로
        ta = c ? l[1] : l[0]; tb = c ? l[0] : l[1];
      }
      ns = tr.dir > 0 ? seg(s.x, s.y, ta, tb) : seg(s.x, s.y, tb, ta);
      tr.path = [ns];
      tr.e = (tr.dir > 0 ? f : 1 - f) * ns.len + tr.lead * CAR_GAP;
      settle(tr);
    }
    /* 선로가 바뀐 뒤 기차를 맞춘다(SPEC 5-3). 긋는 중에는 부르지 않는다 */
    function syncTrain(tr) {
      var q, loc, s, ex, c;
      if (!tr.on) { if (tr.last) { jumpNearest(tr, tr.last); } return; }
      q = leadPos(tr); loc = locate(tr, q, tr.dir); s = tr.path[loc.i];
      if (validSeg(s)) { cutInvalid(tr, loc.i); settle(tr); return; }
      if (get(s.x, s.y)) { reorient(tr, loc, q); return; }
      ex = tr.dir > 0 ? s.b : s.a;
      if (facing(s.x, s.y, ex)) {        // 앞 칸이 이어져 있으면 거기로
        c = shape.neighbor(s.x, s.y, ex);
        resetPath(tr, c.x, c.y, opp(ex), routeFor(c.x, c.y, opp(ex)), 0);
        trainEvent('jump', tr);
        return;
      }
      jumpNearest(tr, pointOn(tr, q));
    }

    // ---- 기차 달리기 ----
    function deadAhead(tr, i) {
      return tr.dir > 0 ? i === tr.path.length - 1 && endDead(tr) : i === 0 && startDead(tr);
    }
    function setSwitch(x, y, state) {
      var st = swAt(x, y);
      st.s = state;
      markDirty(x, y); game.version++;
      emit({ type: 'switch', x: x, y: y, state: state });
    }
    // 분기 칸에 변 from으로 들어옴: 닫힌 가지면 그 길이 열리고(예약 취소), 자동 분기는 줄기로 들어오면 나갈 때 바꿀 차례를 잡는다
    function enterSwitch(s, from) {
      var p = get(s.x, s.y), st = swAt(s.x, s.y), k;
      if (!st || stemOf(p) < 0) { return; }
      if (from === stemOf(p)) { if (st.auto) { st.arm = true; } return; }
      for (k = 0; k < 2; k++) {
        if (otherEnd(openLinks(p, k), from) >= 0 && st.s !== k) { st.pend = false; setSwitch(s.x, s.y, k); }
      }
    }
    // 차량이 하나라도 칸에 걸쳐 있으면 true(잠금). 숨은 차량은 세지 않는다
    function occupied(x, y) {
      var k, j, pos, q, tr, t, s;
      for (t = 0; t < game.trains.length; t++) {
        tr = game.trains[t];
        if (!tr.on) { continue; }
        for (pos = 0, k = 0; k < tr.path.length; pos += tr.path[k].len, k++) {
          s = tr.path[k];
          if (s.x !== x || s.y !== y) { continue; }
          for (j = 0; j <= tr.cars; j++) {
            q = carPos(tr, j);
            if (carShown(tr, j) && q + CAR_HALF > pos + EPS && q - CAR_HALF < pos + s.len - EPS) { return true; }
          }
        }
      }
      return false;
    }
    // 잠금이 풀린 분기에서 예약된 전환과 자동 분기의 번갈아 바뀜을 한다
    function serviceSwitches() {
      var key, st, x, y;
      for (key in sw) {
        if (!has(sw, key)) { continue; }
        st = sw[key]; x = keyX(+key); y = keyY(+key);
        if (!(st.pend || st.arm) || occupied(x, y)) { continue; }
        if (st.arm) { st.arm = false; setSwitch(x, y, 1 - st.s); }
        if (st.pend) { st.pend = false; setSwitch(x, y, 1 - st.s); }
      }
    }
    /* 분기 톡(SPEC 8-3). 반환: 'now' 바로 바뀜, 'reserved' 차량이 걸쳐 있어 예약, 'cancelled' 예약 취소, false 분기가 아님 */
    game.toggleSwitch = function (x, y) {
      var st = inside(x, y) ? swAt(x, y) : null;
      if (!st) { return false; }
      if (occupied(x, y)) { st.pend = !st.pend; return st.pend ? 'reserved' : 'cancelled'; }
      setSwitch(x, y, 1 - st.s);
      return 'now';
    };
    /* 자동 분기 켜고 끄기(Y분기만). 반환: 바뀌었으면 true */
    game.setAuto = function (x, y, on) {
      var st = inside(x, y) ? swAt(x, y) : null;
      if (!st || stemOf(get(x, y)) < 0 || st.auto === !!on) { return false; }
      st.auto = !!on; st.arm = false;
      markDirty(x, y); game.version++;
      return true;
    };
    /* 분기 칸 정보 {state 0/1, auto, pending 예약됨, locked 차량이 걸침} 또는 null */
    game.switchAt = function (x, y) {
      var st = inside(x, y) ? swAt(x, y) : null;
      return st ? { state: st.s, auto: st.auto, pending: st.pend, locked: occupied(x, y) } : null;
    };
    // 맨 앞 차량이 새 칸에 들어감: enter, 같은 칸에 같은 변으로 다시 들어오면 loop
    function entered(tr, s) {
      var from = tr.dir > 0 ? s.a : s.b, key = (s.y * w + s.x) * n + from;
      emit({ type: 'enter', train: game.trains.indexOf(tr), x: s.x, y: s.y, from: from });
      enterSwitch(s, from);
      if (tr.loop[key]) {
        emit({ type: 'loop', train: game.trains.indexOf(tr), x: s.x, y: s.y });
        tr.loop = {};
      }
      tr.loop[key] = true;
    }
    // 경계에 선 맨 앞 차량을 다음 칸으로 넘긴다. 다음 칸이 없거나 바뀌었으면 지금 선로로 잇는다. 못 가면 false
    function stepInto(tr, i) {
      var k = i + tr.dir, path = tr.path, m;
      if (k >= 0 && k < path.length && !validSeg(path[k])) {
        if (tr.dir > 0) { path.length = k; } else {
          for (m = 0; m <= k; m++) { tr.e -= path[0].len; path.shift(); }
          i = 0;
        }
      }
      if (tr.dir > 0 && i === path.length - 1 && !extendEnd(tr)) { return false; }
      if (tr.dir < 0 && i === 0 && !extendStart(tr)) { return false; }
      entered(tr, path[tr.dir > 0 ? i + 1 : locate(tr, leadPos(tr), -1).i]);
      return true;
    }
    // 앞에 설 역이 있으면 그 역 가운데까지 거리, 없으면 Infinity
    function stationAhead(tr, s, loc, q) {
      var key = s.y * w + s.x, d;
      if (!isStation(get(s.x, s.y))) { return Infinity; }
      d = tr.dir > 0 ? loc.start + s.len / 2 - q : q - loc.start - s.len / 2;
      // 왜: 더해 온 거리의 반올림으로 가운데 바로 앞(1e-14)에 멈춰 있을 수 있어, 아주 조금 지난 것까지 도착으로 본다
      if (d < -1e-7 || (key === tr.stopKey && tr.since + d < RESTOP_DIST)) { return Infinity; }
      return Math.max(d, 0);
    }
    /* 맨 앞 차량을 길을 따라 dist(칸)까지 옮긴다. 막다른 길 끝이나 역 가운데에 닿으면 거기서 멈춘다.
       반환 {moved 실제로 간 거리, stop null|'end'|'station', key 역 칸 번호} */
    function moveLead(tr, dist) {
      var moved = 0, guard = 0, q, loc, s, toBound, toLimit, toStation, step;
      while (dist - moved > EPS && guard++ < 1000) {
        q = leadPos(tr); loc = locate(tr, q, tr.dir); s = tr.path[loc.i];
        toBound = tr.dir > 0 ? loc.start + s.len - q : q - loc.start;
        if (toBound <= EPS) {
          if (!stepInto(tr, loc.i)) { return { moved: moved, stop: 'end' }; }
          continue;
        }
        toLimit = deadAhead(tr, loc.i) ? toBound - END_GAP : Infinity;
        if (toLimit <= EPS) { return { moved: moved, stop: 'end' }; }
        toStation = stationAhead(tr, s, loc, q);
        step = Math.min(dist - moved, toBound, toLimit, toStation);
        tr.e += tr.dir * step; moved += step; tr.since += step;
        if (step === toLimit) { return { moved: moved, stop: 'end' }; }
        if (step === toStation) { return { moved: moved, stop: 'station', key: s.y * w + s.x }; }
      }
      return { moved: moved, stop: null };
    }
    function flip(tr, cause) {
      if (cause) { trainEvent('reverse', tr, { cause: cause }); }   // 돌아서기 전 맨 앞 칸에서
      tr.dir = -tr.dir;
      tr.turning = false;
      tr.target = null;
      tr.loop = {};
      tr.lead = Math.max(pickLead(tr), 0);
      publish(tr);
    }
    function arrive(tr, res) {
      tr.v = 0; tr.target = null;
      if (res.stop === 'end') {
        tr.wait = END_WAIT_S; tr.waitKind = 'end';
        publish(tr);
        trainEvent('reverse', tr, { cause: 'end' });
        return;
      }
      tr.wait = STATION_WAIT_S; tr.waitKind = 'station'; tr.stopAt = res.key;
      emit({ type: 'arrive', train: game.trains.indexOf(tr), x: keyX(res.key), y: keyY(res.key) });
    }
    function endWait(tr) {
      var kind = tr.waitKind, loc;
      tr.wait = 0; tr.waitKind = null; tr.target = null;
      if (kind === 'end') { flip(tr, null); return; }
      if (kind !== 'station') { return; }
      emit({ type: 'depart', train: game.trains.indexOf(tr), x: keyX(tr.stopAt), y: keyY(tr.stopAt) });
      tr.stopKey = tr.stopAt; tr.since = 0;
      loc = locate(tr, leadPos(tr), tr.dir);
      if (deadAhead(tr, loc.i)) { flip(tr, 'station'); }   // 막다른 끝의 역: 끝까지 가지 않고 돌아선다
    }
    function targetSpeed(tr) {
      return tr.bounce || !game.running || tr.turning ? 0 : game.speed;
    }
    function rampRate(tr, target) {
      var diff = Math.abs(target - tr.v), dur;
      if (tr.turning) { dur = TURN_S; } else if (target < tr.v) { dur = target === 0 ? BRAKE_S : SPEED_CHANGE_S; } else {
        dur = tr.v <= EPS ? START_S : SPEED_CHANGE_S;
      }
      return diff / dur;
    }
    // 처음 속도 v, 가속도 acc로 d(칸)를 가는 데 걸리는 시간(초). 등가속이라 시간 간격과 무관하게 같은 위치가 나온다
    function timeFor(d, v, acc, tMax) {
      var t, disc;
      if (Math.abs(acc) < EPS) { t = v > EPS ? d / v : 0; } else {
        disc = Math.max(v * v + 2 * acc * d, 0);
        t = (-v + Math.sqrt(disc)) / acc;
      }
      return Math.min(Math.max(t, 0), tMax);
    }
    /* 한 기차를 dt초 진행. 속도 변화, 정차, 막다른 길이 dt 중간에 일어나도 그 순간에서 나눠 계산한다 */
    function runTrain(tr, dt) {
      var rem = dt, moved = false, guard = 0, target, acc, tRamp, tau, res, t;
      if (stroke && !validSeg(tr.path[locate(tr, leadPos(tr), tr.dir).i])) { return false; }  // 긋는 중 발밑이 없어짐: 멈춰 기다림
      while (rem > EPS && guard++ < 200) {
        if (tr.wait > 0) {
          if (!game.running) { break; }        // 멈춤을 누르면 남은 정차 시간도 멈춘다
          t = Math.min(rem, tr.wait); tr.wait -= t; rem -= t; moved = true;
          if (tr.wait <= EPS) { endWait(tr); }
          continue;
        }
        target = targetSpeed(tr);
        if (tr.target !== target) { tr.target = target; tr.rate = rampRate(tr, target); }
        if (Math.abs(tr.v - target) <= EPS) {
          tr.v = target;
          if (target === 0) { if (tr.turning) { flip(tr, 'button'); continue; } break; }
          acc = 0; tRamp = Infinity;
        } else {
          acc = target > tr.v ? tr.rate : -tr.rate;
          tRamp = Math.abs(target - tr.v) / tr.rate;
        }
        tau = Math.min(rem, tRamp);
        res = moveLead(tr, tr.v * tau + acc * tau * tau / 2);
        if (res.moved > EPS) { moved = true; }
        if (res.stop) { rem -= timeFor(res.moved, tr.v, acc, tau); arrive(tr, res); continue; }
        tr.v = tau === tRamp ? target : tr.v + acc * tau;
        rem -= tau;
      }
      cover(tr);
      publish(tr);
      return moved;
    }

    game.startTrain = function (x, y, from) {
      var tr = game.trains[0], given = isNum(x) && isNum(y), at, c;
      if (given || !tr || !tr.on) {
        at = given ? { x: x, y: y } : (lastStart || { x: 0, y: 0 });
        at = shape.center(at.x, at.y);
        c = nearestTrack(at.x, at.y);
        if (!c) { return false; }
        if (!tr) { tr = newTrain(); game.trains.push(tr); }
        putTrain(tr, c, given && c.x === x && c.y === y ? from : undefined);
      }
      tr.loop = {};
      game.running = true;
      return true;
    };
    game.stopTrain = function () { game.running = false; };
    game.update = function (dt) {
      var moved = false;
      if (!(dt > 0)) { return false; }
      dt = Math.min(dt, MAX_DT);
      game.trains.forEach(function (tr) {
        if (tr.on && runTrain(tr, dt)) { moved = true; }
      });
      serviceSwitches();
      return moved;
    };
    function trainAt(index) { return game.trains[index || 0] || null; }
    game.pose = function (index) {
      var tr = trainAt(index), p;
      if (!tr || !tr.on) { return null; }
      p = pointOn(tr, carPos(tr, carShown(tr, 0) ? 0 : tr.lead));
      return { x: p.x, y: p.y, angle: p.angle + (tr.dir < 0 ? Math.PI : 0), backward: tr.dir < 0 };
    };
    game.poses = function (index) {
      var tr = trainAt(index);
      if (!tr || !tr.on) { return []; }
      return VEHICLES.map(function (kind, j) {
        var q = Math.min(Math.max(carPos(tr, j), 0), pathLen(tr)), p = pointOn(tr, q);
        return { x: p.x, y: p.y, angle: p.angle, kind: kind, shown: carShown(tr, j) };
      });
    };
    /* 속도(초당 칸). 달리는 중이면 0.5초에 걸쳐 바뀐다. 반환: 받아들였으면 true */
    game.setSpeed = function (v) {
      if (!isNum(v) || v <= 0) { return false; }
      game.speed = v;
      game.trains.forEach(function (tr) { tr.target = null; });
      return true;
    };
    /* 방향 바꾸기(방향 버튼). 달리는 중이면 0.3초 감속 뒤 반대로, 멈춤이면 바로 반대로 출발. 반환: 기차가 있으면 true */
    game.reverse = function (index) {
      var tr = trainAt(index);
      if (!tr || !tr.on) { return false; }
      if (game.running && tr.v > EPS) { tr.turning = true; tr.target = null; return true; }
      if (tr.waitKind === 'end') { tr.wait = 0; tr.waitKind = null; }
      flip(tr, 'button');
      game.running = true;
      return true;
    };
    /* 정차 시간 정하기. sec 초(0이면 다음 update에 바로 출발). 역에 서 있지 않으면 그 자리에서 sec초 선다 */
    game.hold = function (index, sec) {
      var tr = trainAt(index);
      if (!tr || !tr.on || !isNum(sec)) { return false; }
      if (!tr.waitKind) { if (sec <= 0) { return false; } tr.waitKind = 'hold'; tr.v = 0; tr.target = null; }
      tr.wait = Math.max(sec, EPS);
      return true;
    };
    game.setKind = function (index, kind) {
      var tr = trainAt(index);
      if (!tr || KINDS.indexOf(kind) < 0) { return false; }
      tr.kind = kind;
      return true;
    };
    game.takeEvents = function () {
      refreshComponents();
      var out = events;
      events = [];
      return out;
    };

    // ---- 저장(SPEC 7-2의 p, st, sw, tr 부분. 나머지는 TrainStore가 붙인다) ----
    function dumpTrain(tr) {
      var c = tr.on || !tr.last ? { x: tr.x, y: tr.y } : shape.cellAt(tr.last.x, tr.last.y);
      return {
        k: tr.kind, x: c.x, y: c.y, from: tr.a, run: game.running ? 1 : 0,
        sp: game.speed >= (SPEEDS[0] + SPEEDS[1]) / 2 ? 1 : 0
      };
    }
    function dumpSwitches() {
      var keys = Object.keys(sw).map(Number).sort(byNumber);
      return keys.map(function (key) {
        var e = [keyX(key), keyY(key), sw[key].s];
        if (sw[key].auto) { e.push(1); }
        return e;
      });
    }
    function loadSwitches(list) {
      var dropped = 0;
      if (!isArray(list)) { return 0; }
      list.forEach(function (e) {
        var p = isArray(e) && e.length >= 3 && inside(e[0], e[1]) ? get(e[0], e[1]) : null, st;
        if (!swDef(p) || (e[2] !== 0 && e[2] !== 1) || swAt(e[0], e[1]).touched) { dropped++; return; }
        st = swAt(e[0], e[1]);
        st.s = e[2]; st.touched = true;
        st.auto = e[3] === 1 && stemOf(p) >= 0;
      });
      Object.keys(sw).forEach(function (k) { delete sw[k].touched; });
      return dropped;
    }
    game.dump = function () {
      var p = [], fx = [];  // fx: 처음 판 칸(fixed) 좌표 x,y 평평한 배열
      grid.each(function (x, y, piece) { p.push(x, y, shape.pieces[piece.t].no, piece.r); if (piece.fx) { fx.push(x, y); } });
      return { p: p, fx: fx, st: game.stations(), sw: dumpSwitches(), tr: game.trains.map(dumpTrain) };
    };
    function loadPieces(list, fixed, fxList) {
      var dropped = list.length % 4, k, x, y, type, r, fxSet = {}, isFx;
      if (isArray(fxList)) { for (k = 0; k + 1 < fxList.length; k += 2) { fxSet[fxList[k] + ',' + fxList[k + 1]] = 1; } }
      for (k = 0; k + 3 < list.length; k += 4) {
        x = list[k]; y = list[k + 1]; type = byNo[list[k + 2]]; r = list[k + 3];
        if (!inside(x, y) || !isInt(list[k + 2]) || !type || !isInt(r) || r < 0 || r >= n || get(x, y)) { dropped++; continue; }
        isFx = fixed || fxSet[x + ',' + y] === 1;
        put(x, y, isFx ? markFixed(makePiece(type, r % rotations(shape, type), null)) : makePiece(type, r % rotations(shape, type), null));
      }
      return dropped;
    }
    function loadStations(list) {
      var dropped = 0;
      if (!isArray(list)) { return 0; }
      list.forEach(function (s) {
        var p = s && get(s.x, s.y), q;
        if (!isStation(p)) { dropped++; return; }
        q = makePiece(p.t, p.r, p);
        if (isInt(s.i) && s.i >= 0 && s.i < ICON_COUNT) { q.i = s.i; }
        if (typeof s.n === 'string') { q.n = s.n.slice(0, NAME_MAX); }
        put(s.x, s.y, q);
      });
      return dropped;
    }
    function loadTrains(list) {
      var dropped = 0;
      if (!isArray(list)) { return 0; }
      list.forEach(function (t) {
        var tr;
        if (!t || game.trains.length >= MAX_TRAINS || !get(t.x, t.y)) { dropped++; return; }
        tr = newTrain();
        tr.kind = KINDS.indexOf(t.k) >= 0 ? t.k : KINDS[0];
        game.trains.push(tr);
        putTrain(tr, { x: t.x, y: t.y }, t.from);
        if (t.run === 1) { game.running = true; }
        if (t.sp === 0 || t.sp === 1) { game.speed = SPEEDS[t.sp]; }
      });
      return dropped;
    }
    /* 저장된 판 열기. obj: dump 형식. 이상한 항목은 그것만 버린다(SPEC 7-4). 되돌리기 기록은 비운다.
       sw는 [x, y, 상태 0/1, 자동이면 1]. 분기가 아닌 칸, 상태가 이상한 것, 겹친 것은 버린 것으로 센다(분기는 trains보다 먼저 읽는다). 반환: 버린 항목 수, obj 자체가 이상하면 -1 */
    game.load = function (obj, opt) {
      var dropped;
      if (!obj || typeof obj !== 'object' || !isArray(obj.p)) { return -1; }
      if (stroke && bud && stroke.base) { setBud(stroke.base.rail, stroke.base.obj); }
      grid = TrainGrid.create(w, h);
      history = []; change = null; stroke = null; stationKeys = {}; events = []; sw = {}; swKept = {};
      comp = {}; compNext = 0; compDirty = true; lastStart = null;
      game.trains = []; game.running = false;
      dropped = loadPieces(obj.p, !(opt && opt.fixed === false), obj.fx) + loadStations(obj.st) + loadSwitches(obj.sw) + loadTrains(obj.tr);
      game.version++;
      dirtyBox = { x0: 0, y0: 0, x1: w - 1, y1: h - 1 };
      return dropped;
    };

    return game;
  }

  return { createGame: createGame, SHAPES: SHAPES, linkGeometry: linkGeometry, pointAt: pointAt, makeRng: makeRng };
});
