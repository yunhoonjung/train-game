/* 포인터 입력 -> 손짓 판정(SPEC 2-1, 2-3). 판정 결과만 내보내고 무엇을 할지(긋기, 이동, 버튼)는 모른다.
DOM은 attach()에서만 쓴다. feed()는 가짜 이벤트로 Node에서 시험한다.

  var inp = TrainInput.create({ viewW: 1000, viewH: 600, dragIsTiny: fn });
  inp.setSize(wPx, hPx, guard)      // 화면 크기와 파지 가드({edgeX, edgeY}, 생략 시 8/8px). 회전, 크기 변경 때
  inp.feed({type:'down'|'move'|'up'|'cancel', id, x, y, t(ms), width(px, 없으면 생략), height(px, 없으면 생략)}) -> 손짓 배열
  inp.tick(tMs) -> 손짓 배열         // 길게 누르기. 프레임마다
  inp.cancelAll() -> 손짓 배열       // 화면이 숨겨질 때 등. 진행 중인 손짓을 취소로 끝낸다
  inp.attach(el, onGestures)         // 브라우저 전용. 포인터 이벤트를 feed에 넘기고 결과를 onGestures(배열)로 준다
  inp.activeCount() -> 판에 닿아 있고 무시되지 않는 손가락 수
옵션 secondAnytime(): 이동 전용 모드에서 true. 쥔 손가락이 아닌 둘째 손가락이 닿는 즉시 두 손가락(확대/이동)으로 넘어간다(끌기 중 150ms 뒤에 닿아도). 기본 false.
옵션 dragIsTiny(): 긋기를 시작한 직후 바뀐 칸이 1개 이하이면 true(SPEC 2-3 6번). 기본은 항상 true.

손짓(배열 원소, 좌표 px, 시각 ms):
  {type:'tap', id, x, y}                      톡(뗄 때)
  {type:'long', id, x, y}                     길게(누른 채로)
  {type:'longEnd', id, x, y, cancelled}       길게 누른 뒤 끌지 않고 뗌(또는 취소). 끌었으면 이것 대신 dragStart(afterLong:true)와 dragEnd가 나온다
  {type:'dragStart', id, x, y, x0, y0, afterLong}  끌기 시작. (x0,y0)=누른 자리, (x,y)=지금 자리, afterLong=길게(long)가 먼저 나간 손가락
  {type:'dragMove', id, x, y}   {type:'dragEnd', id, x, y, vx, vy(px/s, 마지막 80ms)}
  {type:'dragCancel', id, reason:'cancel'|'second'}   취소(포인터 취소, 둘째 손가락이 바로 닿음)
  {type:'twoStart', x, y}   {type:'twoMove', x, y, dx, dy, scale}   두 손가락(x,y 가운데, dx,dy 이번 이동 px, scale 이번 거리 비율)
  {type:'twoEnd', vx, vy, cancelled}          가운데 이동 속도(px/s)
돌려주는 배열은 호출마다 새 배열이다(없으면 같은 빈 배열을 돌려주니 고치지 않는다).
의존: 없음. 브라우저는 window.TrainInput, Node는 require. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) { module.exports = factory(); }
  else { root.TrainInput = factory(); }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  // ---- 기준값 (SPEC 2-1, 2-3). px는 CSS px
  var TAP_MAX_MS = 350;          // 톡: 누른 지 이 안에 뗌
  var MOVE_PX = 10;              // 이만큼 움직이면 톡/길게가 아니라 끌기
  var LONG_MS = 600;             // 길게
  var DEFAULT_EDGE_X = 8;          // 기본 외곽 파지 가드(모바일 8px, 태블릿은 setSize guard로 30/20px)
  var DEFAULT_EDGE_Y = 8;
  var EDGE_INWARD_PX = 26;       // 외곽에서 시작한 끌기: 안쪽으로 이만큼
  var EDGE_ANY_PX = 40;          // 또는 아무 방향 이만큼
  var TWO_MOVE_PX = 12;          // 두 손가락: 둘 다 이만큼
  var STILL_PX = 6;              // 가만히 있는 손가락 기준(2-3의 5번)
  var STILL_DRAG_PX = 24;        // 다른 손가락이 이만큼 움직이면 긋기(2-3의 5번)
  var SECOND_CANCEL_MS = 150;    // 긋기 시작 뒤 이 안에 둘째 손가락이 닿으면 두 손가락으로 다시 판정(2-3의 6번)
  var PALM_WIDTH_PX = 42;        // 접촉 폭/높이가 이 이상이면 손바닥(즉시 무시)
  var MAX_FINGERS = 2;           // 셋째부터 무시
  var VELOCITY_WINDOW_MS = 80;   // 속도 평균 구간
  var SAMPLES = 12;              // 속도용 최근 위치 개수

  var EMPTY = [];

  function dist(ax, ay, bx, by) { var dx = ax - bx, dy = ay - by; return Math.sqrt(dx * dx + dy * dy); }

  /* 최근 위치 기록 -> 속도. 객체를 새로 만들지 않도록 고정 크기 배열을 돌려 쓴다. */
  function makeTrack() { return { t: [], x: [], y: [], n: 0, i: 0 }; }
  function trackPush(tr, t, x, y) { tr.t[tr.i] = t; tr.x[tr.i] = x; tr.y[tr.i] = y; tr.i = (tr.i + 1) % SAMPLES; if (tr.n < SAMPLES) { tr.n++; } }
  function trackVelocity(tr, out) {
    out.vx = 0; out.vy = 0;
    if (tr.n < 2) { return out; }
    var last = (tr.i + SAMPLES - 1) % SAMPLES, k = last, j, oldest = last;
    for (j = 1; j < tr.n; j++) {
      k = (k + SAMPLES - 1) % SAMPLES;
      if (tr.t[last] - tr.t[k] > VELOCITY_WINDOW_MS) { break; }
      oldest = k;
    }
    var dt = tr.t[last] - tr.t[oldest];
    if (dt > 0) { out.vx = (tr.x[last] - tr.x[oldest]) / dt * 1000; out.vy = (tr.y[last] - tr.y[oldest]) / dt * 1000; }
    return out;
  }

  function create(opts) {
    opts = opts || {};
    var viewW = opts.viewW || 1000, viewH = opts.viewH || 600;
    var edgeX = typeof opts.edgeX === 'number' ? opts.edgeX : DEFAULT_EDGE_X;
    var edgeY = typeof opts.edgeY === 'number' ? opts.edgeY : DEFAULT_EDGE_Y;
    var dragIsTiny = opts.dragIsTiny || function () { return true; };
    var secondAnytime = opts.secondAnytime || function () { return false; };   // true면 끌기(이동) 중 둘째 손가락이 언제 닿아도 두 손가락으로 넘어간다

    // ---- 상태: 손가락 목록(id -> finger)과 두 손가락 상태
    // finger = {id, x0, y0 (움직임 기준 자리), x, y, t0, edge, state, maxMove, longFired, noTap, dragT, track}
    // state: 'pending' 대기(톡/길게/끌기 전. edge가 true면 쥔 손가락), 'drag', 'two', 'ignored'
    var fingers = {};
    var twoLock = false;        // 두 손가락이 시작된 뒤 쥔 손가락을 뺀 모든 손가락이 떨어질 때까지 true(2-3의 7번)
    var two = { a: null, b: null, cx: 0, cy: 0, d: 1, track: makeTrack() };
    var vel = { vx: 0, vy: 0 };
    var out = null;             // 이번 호출에서 나온 손짓

    function emit(g) { if (!out) { out = []; } out.push(g); }
    function flush() { var r = out || EMPTY; out = null; return r; }

    function isEdge(x, y) { return x < edgeX || x > viewW - edgeX || y < edgeY || y > viewH - edgeY; }

    // 외곽에서 시작한 손가락이 시작 자리에서 가장 가까운 가장자리 쪽으로 안쪽 몇 px 갔는지
    function inwardPx(f) {
      var d = 0;
      if (f.x0 < edgeX) { d = Math.max(d, f.x - f.x0); }
      if (f.x0 > viewW - edgeX) { d = Math.max(d, f.x0 - f.x); }
      if (f.y0 < edgeY) { d = Math.max(d, f.y - f.y0); }
      if (f.y0 > viewH - edgeY) { d = Math.max(d, f.y0 - f.y); }
      return d;
    }

    function each(fn) { var id; for (id in fingers) { if (fingers.hasOwnProperty(id)) { fn(fingers[id]); } } }

    function countActive() { var n = 0; each(function (f) { if (f.state !== 'ignored') { n++; } }); return n; }

    // f가 아닌, 두 손가락 후보(대기 중이고 쥔 손가락이 아님)
    function otherCandidate(f) {
      var found = null;
      each(function (g) { if (g !== f && g.state === 'pending' && !g.edge) { found = g; } });
      return found;
    }
    function otherActive(f) {
      var found = null;
      each(function (g) { if (g !== f && g.state !== 'ignored') { found = g; } });
      return found;
    }

    function newFinger(ev, state) {
      var f = { id: ev.id, x0: ev.x, y0: ev.y, x: ev.x, y: ev.y, t0: ev.t, edge: isEdge(ev.x, ev.y),
        state: state, maxMove: 0, longFired: false, noTap: false, dragT: 0, track: makeTrack() };
      trackPush(f.track, ev.t, ev.x, ev.y);
      fingers[ev.id] = f;
      return f;
    }

    // ---- 손가락이 닿음
    function onDown(ev) {
      if (fingers[ev.id]) { onCancel(ev); }               // 떼는 이벤트를 놓친 경우
      if ((ev.width !== undefined && ev.width >= PALM_WIDTH_PX) || (ev.height !== undefined && ev.height >= PALM_WIDTH_PX)) {
        newFinger(ev, 'ignored');
        return;
      }
      var other = otherActive(null);
      var n = countActive();
      if (twoLock || n >= MAX_FINGERS) { newFinger(ev, 'ignored'); return; }
      if (n === 1 && other.state === 'drag') {
        if ((ev.t - other.dragT <= SECOND_CANCEL_MS || secondAnytime()) && dragIsTiny()) {   // 2-3의 6번: 긋기를 취소하고 두 손가락으로 판정
          emit({ type: 'dragCancel', id: other.id, reason: 'second' });
          other.state = 'pending'; other.x0 = other.x; other.y0 = other.y; other.t0 = ev.t;
          other.maxMove = 0; other.noTap = true; other.edge = false;
          startTwoNowIfFirst(other, newFinger(ev, 'pending'), ev.t);
        } else { newFinger(ev, 'ignored'); }
        return;
      }
      var f = newFinger(ev, 'pending');
      if (n === 1 && other.state === 'pending') { startTwoNowIfFirst(other, f, ev.t); }
    }

    // 이동 전용 모드(secondAnytime)에서는 쥔 손가락이 아닌 둘째 손가락이 닿는 순간 두 손가락으로 정한다.
    // 2-3의 5번(한쪽 가만히 + 다른 쪽 긋기)을 기다리면 한 손가락을 고정한 확대가 끌기로 빠지기 때문이다.
    // 기준 자리를 지금 자리로 옮겨 닿기 전 흔들림이 화면을 움직이지 않게 하고, 길게/톡은 일어나지 않는다(state가 two).
    function startTwoNowIfFirst(a, b, t) {
      if (a.edge || b.edge || !secondAnytime()) { return; }
      a.x0 = a.x; a.y0 = a.y; b.x0 = b.x; b.y0 = b.y;
      startTwo(a, b, t);
    }

    // ---- 손가락이 움직임
    function onMove(ev) {
      var f = fingers[ev.id];
      if (!f) { return; }
      f.x = ev.x; f.y = ev.y;
      trackPush(f.track, ev.t, ev.x, ev.y);
      if (f.state === 'drag') { emit({ type: 'dragMove', id: f.id, x: f.x, y: f.y }); }
      else if (f.state === 'two') { moveTwo(ev.t); }
      else if (f.state === 'pending') { judgePending(f, ev.t); }
    }

    function judgePending(f, t) {
      var d = dist(f.x, f.y, f.x0, f.y0);
      if (d > f.maxMove) { f.maxMove = d; }
      if (d < MOVE_PX) { return; }
      var other = f.edge ? null : otherCandidate(f);
      if (other) {                                          // 후보가 둘: 두 손가락인지 긋기인지 가린다
        var od = dist(other.x, other.y, other.x0, other.y0);
        if (d >= TWO_MOVE_PX && od >= TWO_MOVE_PX) { startTwo(f, other, t); }
        else if (d >= STILL_DRAG_PX && od < STILL_PX) { startDrag(f, t); }
        return;
      }
      if (f.edge) {                                         // 쥔 손가락 후보: 더 많이 움직여야 끌기
        if (inwardPx(f) >= EDGE_INWARD_PX || d >= EDGE_ANY_PX) { f.edge = false; startDrag(f, t); }
        return;
      }
      startDrag(f, t);
    }

    function startDrag(f, t) {
      f.state = 'drag'; f.dragT = t;
      emit({ type: 'dragStart', id: f.id, x: f.x, y: f.y, x0: f.x0, y0: f.y0, afterLong: f.longFired });
    }

    // ---- 두 손가락
    function startTwo(a, b, t) {
      a.state = 'two'; b.state = 'two'; twoLock = true;
      two.a = a; two.b = b; two.track = makeTrack();
      two.cx = (a.x0 + b.x0) / 2; two.cy = (a.y0 + b.y0) / 2;     // 시작 자리 기준이라 처음 12px도 잃지 않는다
      two.d = Math.max(1, dist(a.x0, a.y0, b.x0, b.y0));
      emit({ type: 'twoStart', x: two.cx, y: two.cy });
      moveTwo(t);
    }
    function moveTwo(t) {
      var a = two.a, b = two.b;
      var cx = (a.x + b.x) / 2, cy = (a.y + b.y) / 2, d = Math.max(1, dist(a.x, a.y, b.x, b.y));
      trackPush(two.track, t, cx, cy);
      emit({ type: 'twoMove', x: cx, y: cy, dx: cx - two.cx, dy: cy - two.cy, scale: d / two.d });
      two.cx = cx; two.cy = cy; two.d = d;
    }
    function endTwo(cancelled) {
      trackVelocity(two.track, vel);
      emit({ type: 'twoEnd', vx: cancelled ? 0 : vel.vx, vy: cancelled ? 0 : vel.vy, cancelled: !!cancelled });
      if (two.a) { two.a.state = 'ignored'; }               // 남은 손가락은 다 뗄 때까지 긋지 않는다
      if (two.b) { two.b.state = 'ignored'; }
      two.a = null; two.b = null;
    }

    // ---- 손가락이 떨어짐 / 취소
    function onUp(ev) {
      var f = fingers[ev.id];
      if (!f) { return; }
      f.x = ev.x; f.y = ev.y;
      trackPush(f.track, ev.t, ev.x, ev.y);
      if (f.state === 'drag') {
        trackVelocity(f.track, vel);
        emit({ type: 'dragEnd', id: f.id, x: f.x, y: f.y, vx: vel.vx, vy: vel.vy });
      } else if (f.state === 'two') { moveTwo(ev.t); endTwo(false); }
      else if (f.state === 'pending') {
        var d = dist(f.x, f.y, f.x0, f.y0);
        if (f.longFired) { emit({ type: 'longEnd', id: f.id, x: f.x, y: f.y, cancelled: false }); }
        else if (!f.noTap && Math.max(f.maxMove, d) < MOVE_PX && ev.t - f.t0 <= TAP_MAX_MS) {
          emit({ type: 'tap', id: f.id, x: f.x, y: f.y });
        }
      }
      remove(f);
    }
    function onCancel(ev) {
      var f = fingers[ev.id];
      if (!f) { return; }
      if (f.state === 'drag') { emit({ type: 'dragCancel', id: f.id, reason: 'cancel' }); }
      else if (f.state === 'two') { endTwo(true); }
      else if (f.state === 'pending' && f.longFired) { emit({ type: 'longEnd', id: f.id, x: f.x, y: f.y, cancelled: true }); }
      remove(f);
    }
    function remove(f) {
      delete fingers[f.id];
      var blocking = false;
      each(function (g) { if (!(g.state === 'pending' && g.edge)) { blocking = true; } });
      if (!blocking) { twoLock = false; }
    }

    var api = {};

    /** 화면 크기(px)와 외곽 파지 가드({edgeX, edgeY}, 생략 시 8/8)를 정한다. */
    api.setSize = function (wPx, hPx, guard) {
      viewW = wPx; viewH = hPx;
      if (guard) {
        edgeX = typeof guard.edgeX === 'number' ? guard.edgeX : DEFAULT_EDGE_X;
        edgeY = typeof guard.edgeY === 'number' ? guard.edgeY : DEFAULT_EDGE_Y;
      } else {
        edgeX = DEFAULT_EDGE_X;
        edgeY = DEFAULT_EDGE_Y;
      }
    };

    /** 포인터 이벤트 하나를 넣는다. 나온 손짓 배열을 돌려준다. ev = {type, id, x, y, t, width}. */
    api.feed = function (ev) {
      if (ev.type === 'down') { onDown(ev); }
      else if (ev.type === 'move') { onMove(ev); }
      else if (ev.type === 'up') { onUp(ev); }
      else if (ev.type === 'cancel') { onCancel(ev); }
      return flush();
    };

    /** 시계(ms)를 알린다. 600ms 넘게 제자리인 손가락에서 길게(long)가 나온다. 외곽에서 시작했거나 두 번째 후보가 움직이는 중이면 안 나온다. */
    api.tick = function (tMs) {
      each(function (f) {
        if (f.state === 'pending' && !f.edge && !f.longFired && !f.noTap && f.maxMove < MOVE_PX && tMs - f.t0 >= LONG_MS) {
          f.longFired = true;
          emit({ type: 'long', id: f.id, x: f.x, y: f.y });
        }
      });
      return flush();
    };

    /** 모든 손가락의 진행 중 손짓을 취소로 끝내고 기록을 비운다. */
    api.cancelAll = function () {
      each(function (f) {
        if (f.state === 'drag') { emit({ type: 'dragCancel', id: f.id, reason: 'cancel' }); }
      });
      if (two.a) { endTwo(true); }
      fingers = {}; twoLock = false;
      return flush();
    };

    /** 닿아 있고 무시되지 않는 손가락 수. */
    api.activeCount = countActive;

    /** 브라우저 전용. el의 포인터 이벤트를 feed에 넘기고, 손짓이 있으면 onGestures(배열)를 부른다. */
    api.attach = function (el, onGestures) {
      function send(type, e) {
        if (e.preventDefault) { e.preventDefault(); }
        var r = api.feed({ type: type, id: e.pointerId, x: e.clientX, y: e.clientY, t: e.timeStamp, width: e.width, height: e.height });
        if (r.length) { onGestures(r); }
      }
      el.addEventListener('pointerdown', function (e) {
        if (el.setPointerCapture) { try { el.setPointerCapture(e.pointerId); } catch (err) { /* 무시 */ } }
        send('down', e);
      });
      el.addEventListener('pointermove', function (e) { send('move', e); });
      el.addEventListener('pointerup', function (e) { send('up', e); });
      el.addEventListener('pointercancel', function (e) { send('cancel', e); });
    };

    return api;
  }

  return { create: create };
});
