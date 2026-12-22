/* 손님과 짐: 역에서 생기고, 기차에 타고, 목적지에서 내린다(SPEC 5-5, 5-6). DOM을 쓰지 않는다.
   전역: window.TrainRiders (Node는 require)
   성능: waiting/leaving/floating/onboard는 매 호출 새 배열을 만들지 않고 안의 캐시 배열을 그대로 돌려준다.
         ★ 돌려준 배열과 그 안의 객체를 고치지 말 것(읽기 전용). 비었으면 공용 빈 배열(얼려 있음). handle/update 뒤에는 다시 호출해서 읽는다.
   의존: TrainLogic의 game 객체(공개 함수만: stations, component, pose, hold, trains 개수). 이벤트는 인자로 받는다.
   단위: 시간은 초, 좌표는 칸. 난수는 seed로 정해진다(같은 seed + 같은 이벤트 = 같은 결과).

   공개 함수:
     create(game, opt)     opt {seed 정수(기본 1), onDelivered?(ev)} → riders
     riders.handle(ev)     ev: game.takeEvents() 배열 → 새 이벤트 배열
                           처리: arrive(내리기, 타기, game.hold로 정차 1.6초), depart(새 손님), edit(지워진 역 정리), joined(기뻐함), trainRemove(탑승 목록 정리)
     riders.update(dt)     dt 초(한 번에 최대 0.1초만 진행) → 새 이벤트 배열. 달린 시간 10초마다 새 손님, 처음 1명과 짐 1개
     riders.waiting(x, y)  역 칸의 기다리는 사람 [{id, kind 'p'|'c', role 'bunny'|'bear'|'luggage', look, to 그림표 번호 또는 -1, destKey, destThemeIdx, wave, cheer}]
     riders.leaving(x, y)  막 내려 기뻐하는 사람 [{id, kind, look, age 초}] (2초 뒤 사라짐)
     riders.floating()     역이 지워져 떠오르는 사람 [{id, kind, look, x, y, age 초}] (1.5초 뒤 사라짐)
     riders.onboard(i)     기차 i의 탄 사람 [{id, kind, role, look, to, destKey, destThemeIdx}] (손님 먼저, 짐 나중)
     riders.arrivals(x, y) 그 역에 내린 수(도착 수)
     riders.stationTheme(x, y) 역 테마 번호 0~3(역이 아니면 -1)
     riders.onDelivered(fn) 배달 완료 콜백 등록({x, y, kind, role, themeIdx, destKey, id, train, look})
     riders.dump()         → {q, on, c, byPos} 저장용. q[역], c[역]은 game.stations() 순서, on 길이는 기차 수로 clamp
                             byPos: {"x,y": {q:[...], c:n}} 좌표 기반 역별 대기/도착 맵
                             q/on 항목 {k 'p'|'c', l 그림 번호, to [x, y] 또는 null, s 정차 수}
     riders.load(obj)      dump 결과(또는 boards의 st.q 모양). byPos가 있으면 좌표 우선 매칭, 없으면 v1 인덱스 폴백 → 버린 수, obj가 이상하면 -1(상태 그대로)
   모듈 상수: THEMES (0 빨강 별, 1 파랑 달, 2 노랑 꽃, 3 초록 나무), KINDS
   이벤트(반환): spawn {id,x,y,kind}, wave {id,x,y}, cheer {id,x,y}, float {id,x,y}, board/alight {id,train,x,y,kind,look}, delivered {id,train,x,y,kind,role,look,destKey,themeIdx}
   상태: 역별 기다리는 사람, 기차별 탄 사람, 역별 도착 수, 난수 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) { module.exports = factory(); }
  else { root.TrainRiders = factory(); }
})(this, function () {
  'use strict';

  // ---- 기준값 ----
  var MAX_DT = 0.1;            // 초. 긴 멈춤 뒤에도 튀지 않게
  var SPAWN_EVERY_S = 10;      // 달린 시간 이만큼마다 1개
  var MAX_PER_BOARD = 24;      // 판 전체 손님과 짐
  var STOP_HOLD_S = 1.6;       // 태우거나 내릴 것이 있을 때 정차 시간
  var MAX_STOPS = 6;           // 이만큼 정차해도 못 내리면 다음 역에서 내림
  var LEAVE_S = 2;             // 내린 뒤 역 안으로 사라지기까지
  var FLOAT_S = 1.5;           // 지워진 역의 손님이 떠오르는 시간
  var HEARTS = 3;

  /* 종류 표. 새 종류는 한 줄 더한다. looks: 그림 종류 수, seats: 기차 한 대 자리, perStation: 역마다 기다릴 수 있는 수,
     rate: 새로 생길 확률 */
  var KINDS = {
    p: { looks: 6, seats: 2, perStation: 2, rate: 0.7 },
    c: { looks: 5, seats: 2, perStation: 1, rate: 0.3 }
  };
  var KIND_ORDER = ['p', 'c'];   // 탈 때와 보여 줄 때의 순서(손님 먼저)
  var THEMES = [
    { idx: 0, id: 'red_star', color: '#e53935', icon: 'star' },
    { idx: 1, id: 'blue_moon', color: '#1e88e5', icon: 'moon' },
    { idx: 2, id: 'yellow_flower', color: '#fbc02d', icon: 'flower' },
    { idx: 3, id: 'green_tree', color: '#43a047', icon: 'tree' }
  ];

  function themeOfStation(st) { return st && isInt(st.i) && st.i >= 0 ? (st.i % THEMES.length) : -1; }
  function riderRole(r) { return r.kind === 'c' ? 'luggage' : ((r.look % 2 === 1 || r.look === 2) ? 'bear' : 'bunny'); }
  function perStationCap(st, kind) {
    var base = KINDS[kind].perStation;
    return st && (st.grand || st.t === 'grandStation') ? base * 2 : base;
  }

  function isNum(v) { return typeof v === 'number' && isFinite(v); }
  function isInt(v) { return isNum(v) && Math.floor(v) === v; }
  function isArray(v) { return Object.prototype.toString.call(v) === '[object Array]'; }
  var EMPTY = Object.freeze ? Object.freeze([]) : [];   // 빈 결과 공용(고치지 말 것)
  function keyOf(x, y) { return x + ',' + y; }

  // ES5에는 Math.imul이 없어 32비트 곱을 직접 한다
  function imul(a, b) {
    var ah = (a >>> 16) & 0xffff, al = a & 0xffff, bh = (b >>> 16) & 0xffff, bl = b & 0xffff;
    return ((al * bl) + (((ah * bl + al * bh) << 16) >>> 0)) | 0;
  }

  // seed로 정해지는 난수(0 이상 1 미만)
  function makeRng(seed) {
    var s = (isInt(seed) ? seed : 1) >>> 0;
    return function () {
      var t;
      s = (s + 0x6D2B79F5) >>> 0;
      t = s;
      t = imul(t ^ (t >>> 15), t | 1);
      t ^= t + imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function create(game, opt) {
    var rng = makeRng(opt && opt.seed);
    var nextId = 1;
    var waitingBy = {};      // 역 key -> [rider]
    var arrivals = {};       // 역 key -> 도착 수
    var onboard = [];        // 기차 번호 -> [rider]
    var leaving = [];        // [{rider, key, age}]
    var floating = [];       // [{rider, x, y, age}]
    var runTime = 0;         // 마지막 새 손님 뒤 달린 시간
    var started = false;     // 처음 손님과 짐을 놓았나
    var out;                 // 지금 모으는 이벤트
    var stamp = 0;           // 손님 상태나 역이 바뀔 때마다 커짐(표시 캐시 무효화)
    var leaveStamp = 0;      // 내리는 사람 목록 구성이 바뀔 때 커짐
    var mapCache = null, mapVer = -1;   // 역 표 캐시(선로 version이 같으면 재사용)
    var waitViews = {}, boardViews = [], leaveViews = {}, leaveViewsStamp = -1;
    var plannedThemes = (opt && opt.plannedThemes) || null;
    var deliveredCb = opt && typeof opt.onDelivered === 'function' ? opt.onDelivered : null;

    function emit(e) { out.push(e); }
    function riderEvent(type, r, train, x, y) {
      var e = { type: type, id: r.id, x: x, y: y, kind: r.kind, look: r.look };
      if (train !== null) { e.train = train; }
      if (type === 'alight') { e.hearts = HEARTS; }
      emit(e);
    }
    // 왜: 손님마다 역 표를 다시 만들면 프레임당 수백 번. game.version이 같으면 그대로 쓴다(version이 없으면 매번)
    function stationMap() {
      var v = game.version, map;
      if (mapCache && v !== undefined && v === mapVer) { return mapCache; }
      map = {};
      game.stations().forEach(function (s) { map[keyOf(s.x, s.y)] = s; });
      mapCache = map; mapVer = v; stamp++;
      return map;
    }
    function trainCount() { return game.trains ? game.trains.length : onboard.length; }
    function toKey(to) { return to ? keyOf(to[0], to[1]) : null; }
    function ofKind(list, kind) { return list.filter(function (r) { return r.kind === kind; }); }
    function countAll() {
      var n = 0, k, i;
      for (k in waitingBy) { if (waitingBy.hasOwnProperty(k)) { n += waitingBy[k].length; } }
      for (i = 0; i < onboard.length; i++) { n += (onboard[i] || []).length; }
      return n;
    }
    function pick(list) { return list[Math.floor(rng() * list.length) % list.length]; }

    // 열차가 있는 덩어리 번호 집합. 왜: 기차 없는 덩어리의 역은 손님 1명만(5-6)
    function trainComponents() {
      var set = {}, i, p, c;
      for (i = 0; i < trainCount(); i++) {
        p = game.pose(i);
        if (p) { c = game.component(Math.floor(p.x), Math.floor(p.y)); if (c >= 0) { set[c] = true; } }
      }
      return set;
    }
    function onTrainDests() {
      var set = {};
      onboard.forEach(function (list) { (list || []).forEach(function (r) { if (r.to) { set[r.to] = true; } }); });
      return set;
    }

    function stationComps(st) {
      var c;
      if (typeof game.stationComponents === 'function') { return game.stationComponents(st.x, st.y); }
      c = game.component(st.x, st.y);
      return c >= 0 ? [c] : [];
    }
    function stationHasTrain(st, comps) {
      var list = stationComps(st), i;
      for (i = 0; i < list.length; i++) {
        if (comps[list[i]]) { return true; }
      }
      return false;
    }
    function compsOverlap(a, b) {
      var i, j;
      for (i = 0; i < a.length; i++) {
        for (j = 0; j < b.length; j++) {
          if (a[i] === b[j]) { return true; }
        }
      }
      return false;
    }

    /* 목적지: 같은 덩어리(대형역은 양쪽 복선 덩어리 포함)의 다른 역 무작위(지금 기차에 같은 목적지가 있으면 2배). 없으면 null(구경) */
    function chooseDest(st) {
      var myComps = stationComps(st), cands = [], total = 0, dests = onTrainDests(), r, i;
      game.stations().forEach(function (o) {
        var k = keyOf(o.x, o.y), w;
        if ((o.x === st.x && o.y === st.y) || !myComps.length || !compsOverlap(myComps, stationComps(o))) { return; }
        w = dests[k] ? 2 : 1;
        cands.push({ key: k, w: w }); total += w;
      });
      if (!cands.length) { return null; }
      r = rng() * total;
      for (i = 0; i < cands.length; i++) { r -= cands[i].w; if (r < 0) { return cands[i].key; } }
      return cands[cands.length - 1].key;
    }

    function makeRider(kind, st) {
      return { id: nextId++, kind: kind, look: Math.floor(rng() * KINDS[kind].looks) % KINDS[kind].looks,
        to: chooseDest(st), stops: 0, wave: false, cheer: false };
    }
    function addWaiting(st, r) {
      var k = keyOf(st.x, st.y);
      if (!waitingBy[k]) { waitingBy[k] = []; }
      waitingBy[k].push(r); stamp++;
    }

    /* 새로 생길 역 고르기: 종류별 자리가 있고, 기차 없는 덩어리면 비어 있는 역 */
    function spawnOne(kindFirst) {
      var comps = trainComponents(), kinds = kindFirst ? [kindFirst] : (rng() < KINDS.p.rate ? ['p', 'c'] : ['c', 'p']);
      var i, kind, cands, st, r;
      if (countAll() >= MAX_PER_BOARD) { return; }
      for (i = 0; i < kinds.length; i++) {
        kind = kinds[i];
        cands = game.stations().filter(function (s) {      // eslint-disable-line no-loop-func
          var list = waitingBy[keyOf(s.x, s.y)] || [], noTrain = !stationHasTrain(s, comps);
          if (noTrain && list.length >= 1) { return false; }
          return ofKind(list, kind).length < perStationCap(s, kind);
        });
        if (cands.length) { break; }
      }
      if (!cands.length) { return; }
      st = pick(cands);
      r = makeRider(kind, st);
      r.wave = !stationHasTrain(st, comps);
      addWaiting(st, r);
      emit({ type: 'spawn', id: r.id, x: st.x, y: st.y, kind: kind });
      if (r.wave) { emit({ type: 'wave', id: r.id, x: st.x, y: st.y }); }
    }

    // 처음 열었을 때 손님 1명과 짐 1개. 기차가 닿는 역을 먼저 고른다(첫 판에서 바로 타게). 역이 하나뿐이면 둘 다 거기에서 구경
    function placeFirst() {
      var list = game.stations(), comps = trainComponents(), reach = list.filter(function (s) { return stationHasTrain(s, comps); }), a, b, p, c;
      if (!list.length) { return; }
      if (reach.length) { list = reach; }
      a = list[0]; b = list[list.length > 1 ? 1 : 0];
      p = makeRider('p', a); c = makeRider('c', b);
      p.wave = !stationHasTrain(a, comps); c.wave = !stationHasTrain(b, comps);
      addWaiting(a, p); addWaiting(b, c);
      started = true;
    }

    function mustAlight(r, key, stMap) {
      return r.to === key || !r.to || !stMap[r.to] || r.stops > MAX_STOPS;
    }

    function alightAll(train, key, x, y, stMap) {
      var rest = [], n = 0, st = stMap[key], dev;
      (onboard[train] || []).forEach(function (r) {
        r.stops++;
        if (mustAlight(r, key, stMap)) {
          n++;
          arrivals[key] = (arrivals[key] || 0) + 1;
          leaving.push({ id: r.id, kind: r.kind, role: riderRole(r), look: r.look, key: key, age: 0 }); leaveStamp++;
          riderEvent('alight', r, train, x, y);
          if (r.to === key && st) {
            dev = {
              type: 'delivered', id: r.id, train: train, x: x, y: y,
              kind: r.kind, role: riderRole(r), look: r.look,
              destKey: key, themeIdx: themeOfStation(st)
            };
            emit(dev);
            if (deliveredCb) { deliveredCb(dev); }
          }
        } else { rest.push(r); }
      });
      onboard[train] = rest; stamp++;
      return n;
    }
    function boardAll(train, key, x, y) {
      var list = waitingBy[key] || [], rest = [], n = 0;
      onboard[train] = onboard[train] || [];
      list.forEach(function (r) {      // 먼저 온 순서
        if (ofKind(onboard[train], r.kind).length < KINDS[r.kind].seats) {
          onboard[train].push(r); r.stops = 0; r.wave = false; n++;
          riderEvent('board', r, train, x, y);
        } else { rest.push(r); }
      });
      waitingBy[key] = rest; stamp++;
      return n;
    }
    function onArrive(e) {
      var key = keyOf(e.x, e.y), stMap = stationMap(), moved;
      if (!stMap[key] || !isInt(e.train)) { return; }
      moved = alightAll(e.train, key, e.x, e.y, stMap);
      moved += boardAll(e.train, key, e.x, e.y);
      if (moved > 0) { game.hold(e.train, STOP_HOLD_S); }
    }

    // 지워진 역에서 기다리던 사람은 풍선을 타고 떠오른다
    function cleanupStations() {
      var stMap = stationMap(), k, xy;
      for (k in waitingBy) {
        if (waitingBy.hasOwnProperty(k) && !stMap[k]) {
          xy = k.split(',');
          waitingBy[k].forEach(function (r) {
            floating.push({ id: r.id, kind: r.kind, role: riderRole(r), look: r.look, x: +xy[0], y: +xy[1], age: 0 });
            emit({ type: 'float', id: r.id, x: +xy[0], y: +xy[1] });
          });
          delete waitingBy[k]; stamp++;
        }
      }
    }
    // 길이 이어지면 기다리던 사람이 기뻐하고, 구경이던 사람은 목적지를 새로 고른다
    function onJoined() {
      var comps = trainComponents();
      stamp++;
      game.stations().forEach(function (s) {
        (waitingBy[keyOf(s.x, s.y)] || []).forEach(function (r) {
          if (!stationHasTrain(s, comps)) { return; }
          if (!r.to) { r.to = chooseDest(s); }
          r.wave = false; r.cheer = true;
          emit({ type: 'cheer', id: r.id, x: s.x, y: s.y });
        });
      });
    }

    function onTrainRemove(e) {
      if (isInt(e.train) && e.train >= 0 && e.train < onboard.length) {
        onboard.splice(e.train, 1);
        stamp++;
      }
    }

    var riders = {};
    // 이벤트 종류별 처리 표
    var HANDLERS = {
      arrive: onArrive,
      depart: function () { spawnOne(null); },
      edit: cleanupStations,
      joined: onJoined,
      trainRemove: onTrainRemove
    };

    riders.handle = function (ev) {
      out = []; stamp++;
      if (isArray(ev)) {
        ev.forEach(function (e) { if (e && HANDLERS.hasOwnProperty(e.type)) { HANDLERS[e.type](e); } });
      }
      return out;
    };

    // 제자리에서 나이를 먹이고 기한이 지난 것을 지운다(새 배열을 만들지 않는다). 지웠으면 true
    function ageInPlace(list, step, limit) {
      var i, n = 0, o;
      for (i = 0; i < list.length; i++) {
        o = list[i]; o.age += step;
        if (o.age < limit) { list[n++] = o; }
      }
      if (n === list.length) { return false; }
      list.length = n;
      return true;
    }
    riders.update = function (dt) {
      var step = isNum(dt) ? Math.min(Math.max(dt, 0), MAX_DT) : 0;
      out = [];
      if (!started) { placeFirst(); }
      if (leaving.length && ageInPlace(leaving, step, LEAVE_S)) { leaveStamp++; }
      if (floating.length) { ageInPlace(floating, step, FLOAT_S); }
      if (game.running && trainCount() > 0) { runTime += step; }
      if (runTime >= SPAWN_EVERY_S) { runTime -= SPAWN_EVERY_S; spawnOne(null); }
      return out;
    };

    function iconAt(key) { var s = key ? stationMap()[key] : null; return s ? s.i : -1; }
    function themeAt(key) {
      var s = key ? stationMap()[key] : null, th;
      if (s) {
        if (typeof game.stationTheme === 'function') {
          th = game.stationTheme(s.x, s.y);
          if (th >= 0) { return th; }
        }
        return themeOfStation(s);
      }
      if (key && plannedThemes && plannedThemes.hasOwnProperty(key)) { return plannedThemes[key]; }
      return -1;
    }
    function view(r) {
      return {
        id: r.id, kind: r.kind, role: riderRole(r), look: r.look,
        to: iconAt(r.to), destKey: r.to, destThemeIdx: themeAt(r.to),
        wave: r.wave, cheer: r.cheer
      };
    }

    riders.stationTheme = function (x, y) { return themeAt(keyOf(x, y)); };
    riders.setPlannedThemes = function (map) { plannedThemes = map || null; stamp++; };
    riders.onDelivered = function (fn) { deliveredCb = typeof fn === 'function' ? fn : null; };

    // 손님 상태(stamp)나 역(version)이 같으면 같은 배열을 다시 돌려준다
    riders.waiting = function (x, y) {
      var k = keyOf(x, y), list = waitingBy[k], c;
      if (!list || !list.length) { return EMPTY; }
      stationMap();
      c = waitViews[k];
      if (!c || c.stamp !== stamp) { c = waitViews[k] = { stamp: stamp, list: list.map(view) }; }
      return c.list;
    };
    riders.leaving = function (x, y) {
      var i, o;
      if (!leaving.length) { return EMPTY; }
      if (leaveViewsStamp !== leaveStamp) {
        leaveViews = {};
        for (i = 0; i < leaving.length; i++) { o = leaving[i]; (leaveViews[o.key] = leaveViews[o.key] || []).push(o); }
        leaveViewsStamp = leaveStamp;
      }
      return leaveViews[keyOf(x, y)] || EMPTY;
    };
    riders.floating = function () { return floating.length ? floating : EMPTY; };
    riders.onboard = function (i) {
      var list = onboard[i], c, res;
      if (!list || !list.length) { return EMPTY; }
      stationMap();
      c = boardViews[i];
      if (!c || c.stamp !== stamp) {
        res = [];
        KIND_ORDER.forEach(function (k) {
          ofKind(list, k).forEach(function (r) {
            res.push({
              id: r.id, kind: r.kind, role: riderRole(r), look: r.look,
              to: iconAt(r.to), destKey: r.to, destThemeIdx: themeAt(r.to)
            });
          });
        });
        c = boardViews[i] = { stamp: stamp, list: res };
      }
      return c.list;
    };
    riders.arrivals = function (x, y) { return arrivals[keyOf(x, y)] || 0; };

    function dumpRider(r) { return { k: r.kind, l: r.look, to: r.to ? r.to.split(',').map(Number) : null, s: r.stops }; }
    riders.dump = function () {
      var sts = game.stations(), n = trainCount(), on = [], byPos = {}, i, k, qList, cVal;
      for (i = 0; i < n; i++) { on.push((onboard[i] || []).map(dumpRider)); }
      return {
        q: sts.map(function (s) {
          k = keyOf(s.x, s.y);
          qList = (waitingBy[k] || []).map(dumpRider);
          cVal = arrivals[k] || 0;
          byPos[k] = { q: qList, c: cVal };
          return qList;
        }),
        on: on,
        c: sts.map(function (s) { return arrivals[keyOf(s.x, s.y)] || 0; }),
        byPos: byPos
      };
    };

    // 저장 항목 하나를 검사해 rider로. 이상하면 null
    function readRider(o) {
      var spec = o && typeof o === 'object' ? KINDS[o.k] : null, to = null;
      if (!spec || !isInt(o.l) || o.l < 0 || o.l >= spec.looks) { return null; }
      if (o.to !== null && o.to !== undefined) {
        if (!isArray(o.to) || o.to.length !== 2 || !isInt(o.to[0]) || !isInt(o.to[1])) { return null; }
        to = keyOf(o.to[0], o.to[1]);
      }
      return { id: nextId++, kind: o.k, look: o.l, to: to, stops: isInt(o.s) && o.s >= 0 ? Math.min(o.s, 99) : 0, wave: false, cheer: false };
    }
    function loadGroup(src, room, discarded, add) {
      (isArray(src) ? src : []).forEach(function (o) {
        var r = readRider(o);
        if (r && room(r)) { add(r); } else { discarded.n++; }
      });
    }
    riders.load = function (obj) {
      var sts, stMap = {}, counts = { n: 0 }, w = {}, ar = {}, on = [], q, c, i, key, entry;
      if (!obj || typeof obj !== 'object') { return -1; }
      sts = game.stations();
      for (i = 0; i < sts.length; i++) { stMap[keyOf(sts[i].x, sts[i].y)] = sts[i]; }
      if (obj.byPos && typeof obj.byPos === 'object' && !isArray(obj.byPos)) {
        for (key in obj.byPos) {
          if (!obj.byPos.hasOwnProperty(key)) { continue; }
          entry = obj.byPos[key];
          if (!stMap[key]) {
            if (entry && isArray(entry.q)) { counts.n += entry.q.length; }
            else if (entry !== null && entry !== undefined) { counts.n++; }
            continue;
          }
          if (!entry || typeof entry !== 'object') { counts.n++; continue; }
          w[key] = [];
          loadGroup(entry.q, function (r) { return ofKind(w[key], r.kind).length < perStationCap(stMap[key], r.kind); }, counts,
            function (r) { w[key].push(r); });
          if (entry.c !== undefined) {
            if (isInt(entry.c) && entry.c >= 0) { ar[key] = entry.c; } else { counts.n++; }
          }
        }
      } else {
        // byPos가 없는 v1 저장본은 기존 인덱스 폴백으로 복원한다
        q = isArray(obj.q) ? obj.q : []; c = isArray(obj.c) ? obj.c : [];
        for (i = 0; i < q.length; i++) {
          if (!sts[i]) { counts.n += isArray(q[i]) ? q[i].length : 1; continue; }
          key = keyOf(sts[i].x, sts[i].y); w[key] = [];
          loadGroup(q[i], function (r) { return ofKind(w[key], r.kind).length < perStationCap(sts[i], r.kind); }, counts,
            function (r) { w[key].push(r); });
        }
        for (i = 0; i < c.length; i++) {
          if (sts[i] && isInt(c[i]) && c[i] >= 0) { ar[keyOf(sts[i].x, sts[i].y)] = c[i]; } else { counts.n++; }
        }
      }
      q = isArray(obj.on) ? obj.on : [];
      for (i = 0; i < q.length; i++) {
        if (i >= trainCount()) { counts.n += isArray(q[i]) ? q[i].length : 1; continue; }
        on[i] = [];
        loadGroup(q[i], function (r) { return ofKind(on[i], r.kind).length < KINDS[r.kind].seats; }, counts,
          function (r) { on[i].push(r); });
      }
      stamp++; leaveStamp++;
      waitingBy = w; arrivals = ar; onboard = on; leaving = []; floating = []; runTime = 0; started = true;
      return counts.n;
    };

    return riders;
  }

  return { create: create, KINDS: KINDS, THEMES: THEMES };
});
