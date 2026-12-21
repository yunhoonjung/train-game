/* 기차 주행, 등가속, 객차, +분기 3상태(잠금/예약), 음악 선로 통과, 막힘/대기 상태. DOM을 쓰지 않는다.
   전역: window.TrainSim (Node는 require)
   의존: 없음 (board 인스턴스와 emit 콜백을 인자로 받는다)

   공개 함수:
     create(board, emit, opt?)   opt {speed 초당 칸, onVersion(), isStroking()} → sim
     sim.trains                  기차 배열(읽기/호환용)
     sim.running, sim.speed      현재 출발/멈춤 상태와 목표 속도(초당 칸)
     sim.startTrain(x?, y?, from?) → 선로가 없으면 false
     sim.stopTrain()
     sim.update(dt)              한 번에 최대 0.1초 진행 → 움직였거나 정차 시간이 흘렀으면 true
     sim.pose(i)                 → {x, y, angle, backward, state} 또는 null
                                   state: 'idle'|'run'|'station'|'wait'|'blocked'|'turn'
     sim.poses(i)                → [{x, y, angle, kind, shown}] 또는 []
     sim.setSpeed(v), sim.reverse(i), sim.hold(i, sec), sim.setKind(i, kind)
     sim.toggleSwitch(x, y)      → 'now'|'reserved'|'cancelled'|false
     sim.switchAt(x, y)          → {state, pending, locked} 또는 null
     sim.snapshotSwitch(x, y)    → {s, pend} 또는 null (Undo/Redo 스냅샷)
     sim.syncSwitchForCell(x, y, prevPiece, nextPiece, restoreSnap?)
     sim.occupied(x, y)          차량이 칸에 걸쳐 있으면 true
     sim.routeFor(x, y, from)    현재 분기 상태 반영 출구 변
     sim.exportSw(), sim.loadSw(list), sim.resetSw()
     sim.dumpTrains(), sim.loadTrains(list), sim.resetTrains()
     sim.syncAll(), sim.clearLoops(), sim.setLastStart(c) */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) { module.exports = factory(); }
  else { root.TrainSim = factory(); }
})(this, function () {
  'use strict';

  var EPS = 1e-9;
  var MAX_DT = 0.1;          // 초. 긴 멈춤 뒤에도 상태가 튀지 않게
  var MAX_TRAINS = 3;
  var CAR_HALF = 0.38;       // 차량 중심에서 앞뒤 끝까지(칸)
  var CAR_GAP = 0.78;        // 차량 중심 사이(칸)
  var END_GAP = 0.42;        // 막다른 길: 선로 끝에서 멈춤 거리(칸)
  var END_WAIT_S = 0.3;      // 막다른 길 정지 시간(초)
  var STATION_WAIT_S = 0.8;  // 역 기본 정차 시간(초)
  var RESTOP_DIST = 1;       // 출발 뒤 같은 역 재정차 최소 거리(칸)
  var START_S = 0.5, BRAKE_S = 0.4, TURN_S = 0.3, SPEED_CHANGE_S = 0.5;
  var CARS_BY_LEN = [[3.4, 2], [2.4, 1], [0, 0]];
  var BOUNCE_LEN = 1.3;
  var SPEEDS = [1.5, 2.6];   // 저장 sp 0 거북이, 1 토끼
  var KINDS = ['steam', 'diesel', 'fast'];
  var VEHICLES = ['engine', 'car1', 'car2'];
  var SWITCH_STATES = 3;
  var NOTE_COUNT = 7;

  function has(obj, key) { return Object.prototype.hasOwnProperty.call(obj, key); }
  function isNum(v) { return typeof v === 'number' && isFinite(v); }
  function isInt(v) { return isNum(v) && Math.floor(v) === v; }
  function isArray(v) { return Object.prototype.toString.call(v) === '[object Array]'; }
  function byNumber(a, b) { return a - b; }

  function create(board, emit, opt) {
    opt = opt || {};
    var shape = board.shape;
    var n = shape.n;
    var onVersion = opt.onVersion || function () {};
    var isStroking = opt.isStroking || function () { return false; };
    var sw = {};               // 분기 칸 번호 → {s 0~2, pend bool}
    var lastStart = null;
    var sim = {
      trains: [],
      running: false,
      speed: opt.speed || SPEEDS[0]
    };

    function swAt(x, y) {
      var key = board.keyOf(x, y);
      return has(sw, key) ? sw[key] : null;
    }

    function otherEnd(links, from) {
      var k;
      for (k = 0; k < links.length; k++) {
        if (links[k][0] === from) { return links[k][1]; }
        if (links[k][1] === from) { return links[k][0]; }
      }
      return -1;
    }

    function routeFor(x, y, from) {
      var p = board.get(x, y), st;
      if (!board.swDef(p)) { return board.exitFor(x, y, from); }
      st = swAt(x, y);
      return otherEnd(board.openLinks(p, st ? st.s : 0), from);
    }

    function hasRoute(x, y, a, b) {
      var p = board.get(x, y), def = board.swDef(p), s;
      if (!p) { return false; }
      if (board.exitFor(x, y, a) === b) { return true; }
      for (s = 0; def && s < def.states.length; s++) {
        if (otherEnd(board.openLinks(p, s), a) === b) { return true; }
      }
      return false;
    }

    // board.openEnds()가 현재 분기 상태의 열린 길을 읽을 수 있게 등록
    board.setSwitchReader(function (x, y) {
      var p = board.get(x, y), st;
      if (!board.swDef(p)) { return null; }
      st = swAt(x, y);
      return board.openLinks(p, st ? st.s : 0);
    });

    function snapshotSwitch(x, y) {
      var st = board.inside(x, y) ? swAt(x, y) : null;
      return st ? { s: st.s, pend: !!st.pend } : null;
    }

    function syncSwitchForCell(x, y, prevPiece, nextPiece, restoreSnap) {
      var key = board.keyOf(x, y);
      if (restoreSnap !== undefined) {
        if (board.swDef(nextPiece) && restoreSnap) {
          sw[key] = { s: restoreSnap.s === 1 || restoreSnap.s === 2 ? restoreSnap.s : 0, pend: !!restoreSnap.pend };
        } else if (board.swDef(nextPiece)) {
          sw[key] = { s: 0, pend: false };
        } else {
          delete sw[key];
        }
        return;
      }
      if (!board.swDef(nextPiece)) { delete sw[key]; return; }
      if (has(sw, key) && prevPiece && prevPiece.t === nextPiece.t) { return; }
      sw[key] = { s: 0, pend: false };
    }

    // ---- 기차의 길 ----
    function seg(x, y, a, b) { return { x: x, y: y, a: a, b: b, len: board.geometry(a, b).len }; }
    function validSeg(s) { return hasRoute(s.x, s.y, s.a, s.b); }
    function pathLen(tr) {
      var k, sum = 0;
      for (k = 0; k < tr.path.length; k++) { sum += tr.path[k].len; }
      return sum;
    }
    function carPos(tr, j) { return tr.e - j * CAR_GAP; }
    function leadPos(tr) { return carPos(tr, tr.lead); }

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
      var p = opt.pointAt(board.geometry(s.a, s.b), f), c = shape.center(s.x, s.y);
      return { x: c.x + p.x, y: c.y + p.y, angle: p.angle };
    }

    function startDead(tr) { var s = tr.path[0]; return !board.facing(s.x, s.y, s.a); }
    function endDead(tr) { var s = tr.path[tr.path.length - 1]; return !board.facing(s.x, s.y, s.b); }
    function onPath(tr, q) { return q >= -EPS && q <= pathLen(tr) + EPS; }
    function clearOfEnds(tr, q) {
      return q >= (startDead(tr) ? END_GAP : 0) - EPS && q <= pathLen(tr) - (endDead(tr) ? END_GAP : 0) + EPS;
    }
    function carShown(tr, j) {
      var q = carPos(tr, j);
      return j <= tr.cars && onPath(tr, q) && (j === tr.lead || clearOfEnds(tr, q));
    }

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
      if (!board.facing(s.x, s.y, s.b)) { return false; }
      c = shape.neighbor(s.x, s.y, s.b);
      a = board.opp(s.b);
      tr.path.push(seg(c.x, c.y, a, routeFor(c.x, c.y, a)));
      return true;
    }

    function extendStart(tr) {
      var s = tr.path[0], c, b, added;
      if (!board.facing(s.x, s.y, s.a)) { return false; }
      c = shape.neighbor(s.x, s.y, s.a);
      b = board.opp(s.a);
      added = seg(c.x, c.y, routeFor(c.x, c.y, b), b);
      tr.path.unshift(added);
      tr.e += added.len;
      return true;
    }

    function cover(tr) {
      var path = tr.path, guard = 0;
      while (carPos(tr, 2) < -EPS && guard++ < 10 && extendStart(tr)) { /* 뒤쪽 */ }
      while (tr.e > pathLen(tr) + EPS && guard++ < 20 && extendEnd(tr)) { /* 앞쪽 */ }
      while (path.length > 1 && path[0].len <= carPos(tr, 2) - EPS) { tr.e -= path[0].len; path.shift(); }
      while (path.length > 1 && pathLen(tr) - path[path.length - 1].len >= tr.e + EPS) { path.pop(); }
    }

    function trace(x, y, out, homeA, budget) {
      var cx = x, cy = y, d = out, len = 0, guard = 0, c, inEdge, ex;
      while (len < budget && guard++ < 64) {
        if (!board.facing(cx, cy, d)) { return { len: len, loop: false }; }
        c = shape.neighbor(cx, cy, d);
        inEdge = board.opp(d);
        if (homeA >= 0 && c.x === x && c.y === y && inEdge === homeA) { return { len: len, loop: true }; }
        ex = routeFor(c.x, c.y, inEdge);
        len += board.geometry(inEdge, ex).len;
        cx = c.x; cy = c.y; d = ex;
      }
      return { len: len, loop: false };
    }

    function measureCars(tr) {
      var s = tr.path[locate(tr, leadPos(tr), tr.dir).i], cap = CARS_BY_LEN[0][0];
      var f = trace(s.x, s.y, s.b, s.a, cap), len = s.len + f.len, k, cars = 0;
      if (!f.loop && len < cap) { len += trace(s.x, s.y, s.a, -1, cap - len).len; }
      if (f.loop) { len = Infinity; }
      for (k = CARS_BY_LEN.length - 1; k >= 0; k--) { if (len >= CARS_BY_LEN[k][0]) { cars = CARS_BY_LEN[k][1]; } }
      tr.bounce = len < BOUNCE_LEN;
      if (tr.cars >= 0 && cars !== tr.cars) { emit({ type: 'cars', train: sim.trains.indexOf(tr), shown: cars }); }
      tr.cars = cars;
    }

    function publish(tr) {
      var j = carShown(tr, 0) ? 0 : tr.lead, q = carPos(tr, j), s = tr.path[locate(tr, q, 1).i];
      tr.x = s.x; tr.y = s.y;
      tr.a = tr.dir > 0 ? s.a : s.b;
      tr.b = tr.dir > 0 ? s.b : s.a;
      tr.last = pointOn(tr, q);
    }

    function settle(tr) {
      var q = leadPos(tr), j;
      measureCars(tr);
      if (tr.lead > tr.cars) { tr.lead = tr.cars; }
      cover(tr);
      j = pickLead(tr);
      if (j < 0) { tr.e = q; tr.lead = 0; cover(tr); j = 0; }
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

    function resetPath(tr, x, y, a, b, s) {
      tr.path = [seg(x, y, a, b)];
      tr.e = s; tr.dir = 1; tr.lead = 0; tr.on = true; tr.turning = false;
      tr.wait = 0; tr.waitKind = null; tr.loop = {};
      tr.stopKey = board.keyOf(x, y); tr.since = 0;
      settle(tr);
    }

    function putTrain(tr, c, from) {
      var links = board.pieceLinks(board.get(c.x, c.y)), l = links[0], k, turn, ex = routeFor(c.x, c.y, from);
      if (isInt(from) && ex >= 0) { resetPath(tr, c.x, c.y, from, ex, board.geometry(from, ex).len / 2); return; }
      for (k = 1; k < links.length && !board.connected(c.x, c.y, l[0]) && !board.connected(c.x, c.y, l[1]); k++) {
        l = links[k];
      }
      turn = !board.connected(c.x, c.y, l[0]) || board.connected(c.x, c.y, l[1]);
      resetPath(tr, c.x, c.y, turn ? l[0] : l[1], turn ? l[1] : l[0], board.geometry(l[0], l[1]).len / 2);
    }

    function trainEvent(type, tr, extra) {
      var s = tr.path[locate(tr, leadPos(tr), 1).i];
      var ev = { type: type, train: sim.trains.indexOf(tr), x: s.x, y: s.y }, k;
      for (k in extra) { if (has(extra, k)) { ev[k] = extra[k]; } }
      emit(ev);
    }

    function jumpNearest(tr, pt) {
      var c = board.nearestTrack(pt.x, pt.y);
      if (!c) { tr.on = false; tr.v = 0; tr.last = pt; return; }
      putTrain(tr, c);
      trainEvent('jump', tr);
    }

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

    function reorient(tr, loc, q) {
      var s = tr.path[loc.i], p = board.get(s.x, s.y);
      var ta = tr.dir > 0 ? s.a : s.b, tb = tr.dir > 0 ? s.b : s.a;
      var f = tr.dir > 0 ? (q - loc.start) / s.len : (loc.start + s.len - q) / s.len;
      var ex, l, u, v, c, ns;
      ex = routeFor(s.x, s.y, ta);
      if (ex >= 0) { tb = ex; } else if (routeFor(s.x, s.y, tb) >= 0) { ta = routeFor(s.x, s.y, tb); } else {
        l = board.pieceLinks(p)[0];
        u = shape.units[l[0]]; v = shape.units[tb];
        c = u[0] * v[0] + u[1] * v[1] > EPS;
        ta = c ? l[1] : l[0]; tb = c ? l[0] : l[1];
      }
      ns = tr.dir > 0 ? seg(s.x, s.y, ta, tb) : seg(s.x, s.y, tb, ta);
      tr.path = [ns];
      tr.e = (tr.dir > 0 ? f : 1 - f) * ns.len + tr.lead * CAR_GAP;
      settle(tr);
    }

    function syncTrain(tr) {
      var q, loc, s, ex, c;
      if (!tr.on) { if (tr.last) { jumpNearest(tr, tr.last); } return; }
      q = leadPos(tr); loc = locate(tr, q, tr.dir); s = tr.path[loc.i];
      if (validSeg(s)) { cutInvalid(tr, loc.i); settle(tr); return; }
      if (board.get(s.x, s.y)) { reorient(tr, loc, q); return; }
      ex = tr.dir > 0 ? s.b : s.a;
      if (board.facing(s.x, s.y, ex)) {
        c = shape.neighbor(s.x, s.y, ex);
        resetPath(tr, c.x, c.y, board.opp(ex), routeFor(c.x, c.y, board.opp(ex)), 0);
        trainEvent('jump', tr);
        return;
      }
      jumpNearest(tr, pointOn(tr, q));
    }

    // ---- 분기 ----
    function deadAhead(tr, i) {
      return tr.dir > 0 ? i === tr.path.length - 1 && endDead(tr) : i === 0 && startDead(tr);
    }
    function nextState(s) { return (s + 1) % SWITCH_STATES; }
    function setSwitch(x, y, state) {
      var st = swAt(x, y);
      st.s = state;
      board.markDirty(x, y);
      onVersion();
      emit({ type: 'switch', x: x, y: y, state: state });
    }

    function occupied(x, y) {
      var k, j, pos, q, tr, t, s;
      for (t = 0; t < sim.trains.length; t++) {
        tr = sim.trains[t];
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

    function serviceSwitches() {
      var key, st, x, y;
      for (key in sw) {
        if (!has(sw, key)) { continue; }
        st = sw[key]; x = board.keyX(+key); y = board.keyY(+key);
        if (!st.pend || occupied(x, y)) { continue; }
        st.pend = false;
        setSwitch(x, y, nextState(st.s));
      }
    }

    sim.toggleSwitch = function (x, y) {
      var st = board.inside(x, y) ? swAt(x, y) : null;
      if (!st) { return false; }
      if (occupied(x, y)) { st.pend = !st.pend; return st.pend ? 'reserved' : 'cancelled'; }
      setSwitch(x, y, nextState(st.s));
      return 'now';
    };

    sim.switchAt = function (x, y) {
      var st = board.inside(x, y) ? swAt(x, y) : null;
      return st ? { state: st.s, pending: st.pend, locked: occupied(x, y) } : null;
    };

    // ---- 주행 ----
    function entered(tr, s) {
      var from = tr.dir > 0 ? s.a : s.b, key = board.keyOf(s.x, s.y) * n + from;
      emit({ type: 'enter', train: sim.trains.indexOf(tr), x: s.x, y: s.y, from: from });
      if (shape.pieces[board.get(s.x, s.y).t].note) {
        emit({ type: 'note', x: s.x, y: s.y, n: (s.x + s.y) % NOTE_COUNT });
      }
      if (tr.loop[key]) {
        emit({ type: 'loop', train: sim.trains.indexOf(tr), x: s.x, y: s.y });
        tr.loop = {};
      }
      tr.loop[key] = true;
    }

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

    function stationAhead(tr, s, loc, q) {
      var key = board.keyOf(s.x, s.y), d;
      if (!board.isStation(board.get(s.x, s.y))) { return Infinity; }
      d = tr.dir > 0 ? loc.start + s.len / 2 - q : q - loc.start - s.len / 2;
      if (d < -1e-7 || (key === tr.stopKey && tr.since + d < RESTOP_DIST)) { return Infinity; }
      return Math.max(d, 0);
    }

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
        if (step === toStation) { return { moved: moved, stop: 'station', key: board.keyOf(s.x, s.y) }; }
      }
      return { moved: moved, stop: null };
    }

    function flip(tr, cause) {
      if (cause) { trainEvent('reverse', tr, { cause: cause }); }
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
      emit({ type: 'arrive', train: sim.trains.indexOf(tr), x: board.keyX(res.key), y: board.keyY(res.key) });
    }

    function endWait(tr) {
      var kind = tr.waitKind, loc;
      tr.wait = 0; tr.waitKind = null; tr.target = null;
      if (kind === 'end') { flip(tr, null); return; }
      if (kind !== 'station') { return; }
      emit({ type: 'depart', train: sim.trains.indexOf(tr), x: board.keyX(tr.stopAt), y: board.keyY(tr.stopAt) });
      tr.stopKey = tr.stopAt; tr.since = 0;
      loc = locate(tr, leadPos(tr), tr.dir);
      if (deadAhead(tr, loc.i)) { flip(tr, 'station'); }
    }

    function targetSpeed(tr) {
      return tr.bounce || !sim.running || tr.turning ? 0 : sim.speed;
    }

    function rampRate(tr, target) {
      var diff = Math.abs(target - tr.v), dur;
      if (tr.turning) { dur = TURN_S; } else if (target < tr.v) { dur = target === 0 ? BRAKE_S : SPEED_CHANGE_S; } else {
        dur = tr.v <= EPS ? START_S : SPEED_CHANGE_S;
      }
      return diff / dur;
    }

    function timeFor(d, v, acc, tMax) {
      var t, disc;
      if (Math.abs(acc) < EPS) { t = v > EPS ? d / v : 0; } else {
        disc = Math.max(v * v + 2 * acc * d, 0);
        t = (-v + Math.sqrt(disc)) / acc;
      }
      return Math.min(Math.max(t, 0), tMax);
    }

    function runTrain(tr, dt) {
      var rem = dt, moved = false, guard = 0, target, acc, tRamp, tau, res, t;
      if (isStroking() && !validSeg(tr.path[locate(tr, leadPos(tr), tr.dir).i])) { return false; }
      while (rem > EPS && guard++ < 200) {
        if (tr.wait > 0) {
          if (!sim.running) { break; }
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

    function trainState(tr) {
      if (tr.waitKind === 'end') { return 'blocked'; }
      if (tr.waitKind === 'station') { return 'station'; }
      if (tr.waitKind === 'hold') { return 'wait'; }
      if (tr.turning) { return 'turn'; }
      if (sim.running && tr.bounce) { return 'blocked'; }
      if (!sim.running && tr.v <= EPS) { return 'idle'; }
      return 'run';
    }

    function trainAt(index) { return sim.trains[index || 0] || null; }

    sim.startTrain = function (x, y, from) {
      var tr = sim.trains[0], given = isNum(x) && isNum(y), at, c;
      if (given || !tr || !tr.on) {
        at = given ? { x: x, y: y } : (lastStart || { x: 0, y: 0 });
        at = shape.center(at.x, at.y);
        c = board.nearestTrack(at.x, at.y);
        if (!c) { return false; }
        if (!tr) { tr = newTrain(); sim.trains.push(tr); }
        putTrain(tr, c, given && c.x === x && c.y === y ? from : undefined);
      }
      tr.loop = {};
      sim.running = true;
      return true;
    };

    sim.stopTrain = function () { sim.running = false; };

    sim.update = function (dt) {
      var moved = false;
      if (!(dt > 0)) { return false; }
      dt = Math.min(dt, MAX_DT);
      sim.trains.forEach(function (tr) {
        if (tr.on && runTrain(tr, dt)) { moved = true; }
      });
      serviceSwitches();
      return moved;
    };

    sim.pose = function (index) {
      var tr = trainAt(index), p;
      if (!tr || !tr.on) { return null; }
      p = pointOn(tr, carPos(tr, carShown(tr, 0) ? 0 : tr.lead));
      return {
        x: p.x, y: p.y,
        angle: p.angle + (tr.dir < 0 ? Math.PI : 0),
        backward: tr.dir < 0,
        state: trainState(tr)
      };
    };

    sim.poses = function (index) {
      var tr = trainAt(index);
      if (!tr || !tr.on) { return []; }
      return VEHICLES.map(function (kind, j) {
        var q = Math.min(Math.max(carPos(tr, j), 0), pathLen(tr)), p = pointOn(tr, q);
        return { x: p.x, y: p.y, angle: p.angle, kind: kind, shown: carShown(tr, j) };
      });
    };

    sim.setSpeed = function (v) {
      if (!isNum(v) || v <= 0) { return false; }
      sim.speed = v;
      sim.trains.forEach(function (tr) { tr.target = null; });
      return true;
    };

    sim.reverse = function (index) {
      var tr = trainAt(index);
      if (!tr || !tr.on) { return false; }
      if (sim.running && tr.v > EPS) { tr.turning = true; tr.target = null; return true; }
      if (tr.waitKind === 'end') { tr.wait = 0; tr.waitKind = null; }
      flip(tr, 'button');
      sim.running = true;
      return true;
    };

    sim.hold = function (index, sec) {
      var tr = trainAt(index);
      if (!tr || !tr.on || !isNum(sec)) { return false; }
      if (!tr.waitKind) { if (sec <= 0) { return false; } tr.waitKind = 'hold'; tr.v = 0; tr.target = null; }
      tr.wait = Math.max(sec, EPS);
      return true;
    };

    sim.setKind = function (index, kind) {
      var tr = trainAt(index);
      if (!tr || KINDS.indexOf(kind) < 0) { return false; }
      tr.kind = kind;
      return true;
    };

    sim.occupied = occupied;
    sim.routeFor = routeFor;
    sim.snapshotSwitch = snapshotSwitch;
    sim.syncSwitchForCell = syncSwitchForCell;
    sim.syncAll = function () { sim.trains.forEach(syncTrain); };
    sim.clearLoops = function () { sim.trains.forEach(function (tr) { tr.loop = {}; }); };
    sim.setLastStart = function (c) { lastStart = c; };

    // ---- 저장 보조 ----
    sim.exportSw = function () {
      var keys = Object.keys(sw).map(Number).sort(byNumber);
      return keys.map(function (key) {
        return [board.keyX(key), board.keyY(key), sw[key].s];
      });
    };

    sim.loadSw = function (list) {
      var dropped = 0;
      if (!isArray(list)) { return 0; }
      list.forEach(function (e) {
        var p = isArray(e) && e.length >= 3 && board.inside(e[0], e[1]) ? board.get(e[0], e[1]) : null, st;
        if (isArray(e) && board.inside(e[0], e[1]) && board.isLegacyY(e[0], e[1])) { return; }
        if (!board.swDef(p) || (swAt(e[0], e[1]) && swAt(e[0], e[1]).touched)) { dropped++; return; }
        st = swAt(e[0], e[1]);
        if (!st) { st = { s: 0, pend: false }; sw[board.keyOf(e[0], e[1])] = st; }
        st.s = e[2] === 1 || e[2] === 2 ? e[2] : 0;
        st.touched = true;
      });
      Object.keys(sw).forEach(function (k) { delete sw[k].touched; });
      return dropped;
    };

    sim.resetSw = function () { sw = {}; };

    sim.dumpTrains = function () {
      return sim.trains.map(function (tr) {
        var c = tr.on || !tr.last ? { x: tr.x, y: tr.y } : shape.cellAt(tr.last.x, tr.last.y);
        return {
          k: tr.kind, x: c.x, y: c.y, from: tr.a, run: sim.running ? 1 : 0,
          sp: sim.speed >= (SPEEDS[0] + SPEEDS[1]) / 2 ? 1 : 0
        };
      });
    };

    sim.loadTrains = function (list) {
      var dropped = 0;
      if (!isArray(list)) { return 0; }
      list.forEach(function (t) {
        var tr;
        if (!t || sim.trains.length >= MAX_TRAINS || !board.get(t.x, t.y)) { dropped++; return; }
        tr = newTrain();
        tr.kind = KINDS.indexOf(t.k) >= 0 ? t.k : KINDS[0];
        sim.trains.push(tr);
        putTrain(tr, { x: t.x, y: t.y }, t.from);
        if (t.run === 1) { sim.running = true; }
        if (t.sp === 0 || t.sp === 1) { sim.speed = SPEEDS[t.sp]; }
      });
      return dropped;
    };

    sim.resetTrains = function () {
      sim.trains.length = 0;
      sim.running = false;
      lastStart = null;
    };

    return sim;
  }

  return { create: create, SPEEDS: SPEEDS, KINDS: KINDS, SWITCH_STATES: SWITCH_STATES };
});
