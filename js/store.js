/* 저장: 작품 10칸, 메타(소리/이름/시범/교육), 자동 저장 시각. 형식은 docs/SPEC.md 7절.
   전역: window.TrainStore (Node는 require). DOM과 localStorage를 직접 쓰지 않는다(open에 주입).
   공개 함수
     open(storage, opt{now: ()=>ms}) -> store   storage: getItem/setItem/removeItem을 가진 객체 또는 null(메모리만)
       store.list()       -> 10개 {state:'empty'|'ok'|'broken'|'newer', t(ms)}
       store.read(n)      -> {state, work, recovered}  work는 unpack 대상. 정상으로 열면 사본(tg.b.n)을 1번 씀
       store.write(n, w)  -> 성공 여부. 실패해도 이전 저장은 남고, 이번 내용은 메모리에 둔다
       store.copy(n)      -> 새 칸 번호 또는 -1(빈 칸 없음, 원본 깨짐)
       store.remove(n) / store.restore() -> 지우기 / 마지막 삭제 1개 되돌리기(칸 번호 또는 -1)
       store.firstEmpty() -> 빈 칸 번호 또는 -1      store.failed() -> 마지막 쓰기가 실패했는가(주황 느낌표)
       store.meta() -> 사본   store.setMeta(부분) -> 성공 여부
     pack(parts) -> work     unpack(work) -> parts 또는 null(깨짐/새 버전)    scheduler(opt) -> 저장 예약
   parts = {logic:{p,fx,st,sw,tr,aux,under},riders:{q,on,c}, cam:[x,y,z], fun, extra:{shape,w,h,deco,gap,t}}
     riders의 q, c는 logic.st와 같은 순서의 배열, on은 logic.tr과 같은 순서의 배열.
   형식 판단(v, 필수 항목, 판 밖 조각, 이전 형식 변환)은 inspect/upgrade 한 곳에서만 한다.
   의존: 없음 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) { module.exports = factory(); }
  else { root.TrainStore = factory(); }
}(typeof self !== 'undefined' ? self : this, function () {
  var VERSION = 2;                 // 작품 형식 번호. 뜻이 바뀔 때만 올리고 UPGRADE에 변환을 더한다
  var SLOTS = 10;                  // 작품 칸 수
  var PREFIX = 'tg.';
  var MAX_SIDE = 256;              // 판 한 변의 한도(칸)
  var PIECE_KINDS = 12;            // 조각 종류 번호 0~11 (뒤에만 늘린다)
  var MAX_TRAINS = 4;
  var NAME_MAX = 20;               // 아이 이름 최대 글자 수
  var TRACK_QUIET_MS = 1500;       // 선로가 바뀐 뒤 조용해지면 저장
  var TRACK_MAX_MS = 5000;         // 계속 바뀌어도 이 간격마다 저장
  var MINOR_MS = 30000;            // 기차 위치 등은 이 간격마다
  var RETRY_MS = 10000;            // 저장 실패 후 재시도
  var SOUND_ALL = 3;               // 소리 비트: 1 효과음, 2 배경 멜로디

  // 이전 형식 -> 다음 형식 변환. UPGRADE[v](work)가 v 형식을 v+1로 바꿔 돌려준다
  var UPGRADE = {
    // v1 -> v2: 역(st[i])과 기차(tr[i]) 구조를 검증하고 stCoords 기반 매칭 메타를 보존해 승격한다
    1: function (work) {
      var out = copyJson(work);
      var stList = Array.isArray(out.st) ? out.st : [];
      var trList = Array.isArray(out.tr) ? out.tr : [];
      var stCoords = [], i, s;
      for (i = 0; i < stList.length; i++) {
        s = stList[i];
        if (isObj(s) && isInt(s.x) && isInt(s.y)) { stCoords.push([s.x, s.y]); }
      }
      out.st = stList;
      out.tr = trList;
      out.stCoords = stCoords;
      out.byPos = 1;
      out.v = 2;
      return out;
    }
  };

  function isInt(x) { return typeof x === 'number' && isFinite(x) && Math.floor(x) === x; }
  function isNum(x) { return typeof x === 'number' && isFinite(x); }
  function isObj(x) { return x !== null && typeof x === 'object' && !Array.isArray(x); }
  function copyJson(x) { return JSON.parse(JSON.stringify(x)); }

  /* ---------- 형식: pack / inspect / unpack ---------- */

  // parts를 저장용 작품 객체로 합친다. 손님 자료(riders)는 byPos가 있으면 좌표로, 없으면 인덱스로 역 안에 들어간다
  function pack(parts) {
    var lg = parts.logic || {}, rd = parts.riders || {}, ex = parts.extra || {};
    var hasByPos = isObj(rd.byPos);
    var st = (lg.st || []).map(function (s, i) {
      var o = copyJson(s);
      var entry = hasByPos && isInt(s.x) && isInt(s.y) ? rd.byPos[s.x + ',' + s.y] : null;
      if (isObj(entry)) {
        o.c = isInt(entry.c) && entry.c >= 0 ? entry.c : 0;
        o.q = Array.isArray(entry.q) ? copyJson(entry.q) : [];
      } else if (hasByPos) {
        o.c = 0;
        o.q = [];
      } else {
        o.c = rd.c && isInt(rd.c[i]) ? rd.c[i] : 0;
        o.q = rd.q && rd.q[i] ? copyJson(rd.q[i]) : [];
      }
      return o;
    });
    var tr = (lg.tr || []).map(function (t, i) {
      var o = copyJson(t);
      o.on = rd.on && rd.on[i] ? copyJson(rd.on[i]) : [];
      return o;
    });
    var work = { v: VERSION, shape: ex.shape || 'square', w: ex.w || lg.w, h: ex.h || lg.h, t: ex.t || 0,
      p: (lg.p || []).slice(), fx: (lg.fx || []).slice(), st: st, sw: copyJson(lg.sw || []), tr: tr,
      cam: parts.cam ? parts.cam.slice() : null, deco: copyJson(ex.deco || []), gap: copyJson(ex.gap || []) };
    if (hasByPos) {
      work.stCoords = st.filter(function (s) { return isInt(s.x) && isInt(s.y); }).map(function (s) { return [s.x, s.y]; });
      work.byPos = 1;
    }
    if (Array.isArray(lg.aux) && lg.aux.length) { work.aux = lg.aux.slice(); }
    if (Array.isArray(lg.under) && lg.under.length) { work.under = lg.under.slice(); }
    if (parts.fun !== undefined && parts.fun !== null) { work.fun = copyJson(parts.fun); }
    return work;
  }

  // p(4개씩 x,y,종류,r)에서 판 밖, 모르는 종류, 겹친 칸을 뺀다. 뺀 수는 counter.n에 더한다
  function cleanPieces(p, w, h, hex, counter) {
    var out = [], seen = {}, i, x, y, k, r, key, maxR = hex ? 5 : 3;
    for (i = 0; i + 3 < p.length; i += 4) {
      x = p[i]; y = p[i + 1]; k = p[i + 2]; r = p[i + 3]; key = y * w + x;
      if (!isInt(x) || !isInt(y) || !isInt(k) || !isInt(r) || x < 0 || y < 0 || x >= w || y >= h ||
          k < 0 || k >= PIECE_KINDS || r < 0 || r > maxR || seen[key]) { counter.n++; continue; }
      seen[key] = 1; out.push(x, y, k, r);
    }
    return out;
  }

  // fx: 처음 판 칸 좌표 x,y 쌍. 선택 항목이라 없으면 빈 배열(이전 저장 그대로 열림). 이상한 쌍은 뺀다
  function cleanFx(fx, w, h) {
    var out = [], i;
    if (!Array.isArray(fx)) { return out; }
    for (i = 0; i + 1 < fx.length; i += 2) { if (inBoard(fx[i], fx[i + 1], w, h)) { out.push(fx[i], fx[i + 1]); } }
    return out;
  }

  // aux, under: 5개씩 정수 묶음(뜻 검사는 board.loadAux/loadUnder가 한다).
  // 선택 항목이라 없거나 형이 이상하면 넣지 않는다(이전 저장 그대로 열림)
  function addQuint(logic, key, list) {
    if (!Array.isArray(list) || !list.length || list.length % 5 !== 0 || !list.every(isInt)) { return; }
    logic[key] = list.slice();
  }

  function inBoard(x, y, w, h) { return isInt(x) && isInt(y) && x >= 0 && y >= 0 && x < w && y < h; }

  // 역 하나가 쓸 만한가
  function stationOk(s, w, h) { return isObj(s) && inBoard(s.x, s.y, w, h) && isInt(s.i) && s.i >= 0 && s.i < 12; }
  function trainOk(t, w, h) { return isObj(t) && typeof t.k === 'string' && isNum(t.x) && isNum(t.y) && t.x >= 0 && t.y >= 0 && t.x <= w && t.y <= h; }

  // 역 배열을 걸러 logic용 st와 riders용 q, c, byPos로 나눈다
  function splitStations(arr, w, h, counter) {
    var st = [], q = [], c = [], byPos = {};
    (Array.isArray(arr) ? arr : []).forEach(function (s) {
      var ql, cv, so;
      if (!stationOk(s, w, h)) { counter.n++; return; }
      ql = Array.isArray(s.q) ? s.q.filter(isObj) : [];
      cv = isInt(s.c) && s.c >= 0 ? s.c : 0;
      so = { x: s.x, y: s.y, i: s.i, n: typeof s.n === 'string' ? s.n : '' };
      if (s.t === 'grandStation' || s.grand === true) { so.t = 'grandStation'; so.grand = true; }
      st.push(so);
      q.push(ql);
      c.push(cv);
      byPos[s.x + ',' + s.y] = { q: copyJson(ql), c: cv };
    });
    return { st: st, q: q, c: c, byPos: byPos };
  }

  function splitTrains(arr, w, h, counter) {
    var tr = [], on = [];
    (Array.isArray(arr) ? arr : []).forEach(function (t) {
      if (!trainOk(t, w, h) || tr.length >= MAX_TRAINS) { counter.n++; return; }
      var o = copyJson(t); delete o.on;
      tr.push(o); on.push(Array.isArray(t.on) ? t.on : []);
    });
    return { tr: tr, on: on };
  }

  function cleanSwitches(arr, w, h, counter) {
    return (Array.isArray(arr) ? arr : []).filter(function (s) {
      var ok = Array.isArray(s) && s.length >= 3 && inBoard(s[0], s[1], w, h) && isInt(s[2]);
      if (!ok) { counter.n++; }
      return ok;
    });
  }

  // 작품 객체를 판단한다 -> {state:'ok'|'broken'|'newer', parts, t}. 형식 판단은 여기서만 한다
  function inspect(work) {
    var ver, hex, w, h, n = { n: 0 }, s, t, parts;
    if (!isObj(work) || !isInt(work.v) || work.v < 1) { return { state: 'broken' }; }
    if (work.v > VERSION) { return { state: 'newer', t: isNum(work.t) ? work.t : 0 }; }
    for (ver = work.v; ver < VERSION; ver++) {
      if (typeof UPGRADE[ver] !== 'function') { return { state: 'broken' }; }
      work = UPGRADE[ver](work);
    }
    w = work.w; h = work.h;
    if (typeof work.shape !== 'string' || !isInt(w) || !isInt(h) || w < 1 || h < 1 || w > MAX_SIDE || h > MAX_SIDE ||
        !Array.isArray(work.p) || work.p.length % 4 !== 0) { return { state: 'broken' }; }
    hex = work.shape === 'hex';
    s = splitStations(work.st, w, h, n); t = splitTrains(work.tr, w, h, n);
    var ridersOut = { q: s.q, on: t.on, c: s.c };
    if (work.byPos === 1) {
      ridersOut.byPos = s.byPos;
    } else if (isObj(work.byPos)) {
      ridersOut.byPos = copyJson(work.byPos);
    }
    parts = {
      logic: { p: cleanPieces(work.p, w, h, hex, n), fx: cleanFx(work.fx, w, h), st: s.st, sw: cleanSwitches(work.sw, w, h, n), tr: t.tr },
      riders: ridersOut,
      cam: Array.isArray(work.cam) && work.cam.length >= 3 && work.cam.slice(0, 3).every(isNum) ? work.cam.slice(0, 3) : null,
      fun: isObj(work.fun) ? work.fun : null,
      extra: { shape: work.shape, w: w, h: h, t: isNum(work.t) ? work.t : 0,
        deco: Array.isArray(work.deco) ? work.deco : [], gap: Array.isArray(work.gap) ? work.gap : [] }
    };
    addQuint(parts.logic, 'aux', work.aux);
    addQuint(parts.logic, 'under', work.under);
    parts.dropped = n.n +(work.p.length / 4 - parts.logic.p.length / 4);
    return { state: 'ok', parts: parts, t: parts.extra.t };
  }

  function unpack(work) {
    var r = inspect(work);
    return r.state === 'ok' ? r.parts : null;
  }

  /* ---------- 메타 ---------- */

  function defaultMeta() { return { v: 1, cur: 0, snd: 1, name: '', seen: {}, mis: {}, fun: {}, edu: null }; }

  // 읽은 메타를 기본값 위에 얹는다. 항목마다 형이 틀리면 그 항목만 기본값
  function cleanMeta(raw) {
    var m = defaultMeta();
    if (!isObj(raw)) { return m; }
    if (isInt(raw.cur) && raw.cur >= 0 && raw.cur < SLOTS) { m.cur = raw.cur; }
    if (isInt(raw.snd) && raw.snd >= 0 && raw.snd <= SOUND_ALL) { m.snd = raw.snd; }
    if (typeof raw.name === 'string') { m.name = raw.name.slice(0, NAME_MAX); }
    if (isObj(raw.seen)) { m.seen = raw.seen; }
    if (isObj(raw.mis)) { m.mis = raw.mis; }
    if (isObj(raw.fun)) { m.fun = raw.fun; }
    if (isObj(raw.edu)) { m.edu = raw.edu; }
    return m;
  }

  /* ---------- 저장소 ---------- */

  function open(storage, opt) {
    var now = (opt && opt.now) || function () { return Date.now(); };
    var mem = {};                  // 저장소에 못 쓴 값과 저장소가 없을 때의 값
    var info = {};                 // 칸 판단 캐시 {raw, res}
    var writable = {};             // 깨진 원본이어도 사본으로 열어 덮어써도 되는 칸
    var backedUp = {};             // 이번 실행에서 사본을 쓴 칸
    var trash = null;              // 마지막 삭제 {n, w, b}
    var failedFlag = false;
    var metaCache = null;

    function get(key) {
      if (mem.hasOwnProperty(key)) { return mem[key]; }
      try { var v = storage ? storage.getItem(key) : null; return v === undefined ? null : v; } catch (e) { return null; }
    }
    function set(key, str) {       // 실패하면 false. 실패 때 저장소의 이전 값은 그대로 남는다
      try { storage.setItem(key, str); delete mem[key]; return true; } catch (e) { return false; }
    }
    function del(key) {
      delete mem[key];
      try { if (storage) { storage.removeItem(key); } } catch (e) { /* 지우기 실패는 무시 */ }
    }
    function parse(raw) { try { return JSON.parse(raw); } catch (e) { return null; } }
    function wKey(n) { return PREFIX + 'w.' + n; }
    function bKey(n) { return PREFIX + 'b.' + n; }
    function validSlot(n) { return isInt(n) && n >= 0 && n < SLOTS; }

    // 칸 n의 판단 -> {state, raw, work, parts, t, recovered}
    function slotInfo(n) {
      var raw = get(wKey(n)), res, braw, bres;
      if (raw === null) { return { state: 'empty', t: 0 }; }
      if (info[n] && info[n].raw === raw) { return info[n].res; }
      res = inspect(parse(raw)); res.raw = raw;
      if (res.state === 'ok') { res.work = parse(raw); }
      if (res.state === 'broken') {
        braw = get(bKey(n)); bres = braw === null ? null : inspect(parse(braw));
        if (bres && bres.state === 'ok') { res = { state: 'ok', raw: braw, work: parse(braw), t: bres.t, recovered: true }; }
      }
      res.t = res.t || 0;
      info[n] = { raw: raw, res: res };
      return res;
    }

    function list() {
      var out = [], i, r;
      for (i = 0; i < SLOTS; i++) { r = slotInfo(i); out.push({ state: r.state, t: r.t }); }
      return out;
    }

    function firstEmpty() {
      for (var i = 0; i < SLOTS; i++) { if (get(wKey(i)) === null) { return i; } }
      return -1;
    }

    function read(n) {
      if (!validSlot(n)) { return { state: 'empty', work: null, recovered: false }; }
      var r = slotInfo(n);
      if (r.state !== 'ok') { return { state: r.state, work: null, recovered: false }; }
      if (r.recovered) { writable[n] = true; }
      if (!backedUp[n]) { backedUp[n] = true; if (get(bKey(n)) !== r.raw) { set(bKey(n), r.raw); } }   // 열 때 1번만
      return { state: 'ok', work: copyJson(r.work), recovered: !!r.recovered };
    }

    // 저장 공간이 모자랄 때 지금 칸이 아닌 사본을 오래된 순서로 하나 지운다. 지울 게 없으면 false
    function freeOneBackup(keepN) {
      var best = -1, bestT = Infinity, i, raw, t;
      for (i = 0; i < SLOTS; i++) {
        raw = i === keepN ? null : get(bKey(i));
        if (raw === null) { continue; }
        t = (parse(raw) || {}).t; t = isNum(t) ? t : 0;
        if (t < bestT) { bestT = t; best = i; }
      }
      if (best < 0) { return false; }
      del(bKey(best)); delete backedUp[best];
      return true;
    }

    function write(n, work) {
      if (!validSlot(n) || !work) { return false; }
      var cur = get(wKey(n)), str = JSON.stringify(work);
      if (cur !== null && !writable[n] && slotInfo(n).state !== 'ok') { return false; }   // 깨진/새 버전 원본은 덮어쓰지 않음
      while (!storage || !set(wKey(n), str)) {
        if (!storage || !freeOneBackup(n)) { mem[wKey(n)] = str; failedFlag = true; return false; }
      }
      failedFlag = false; writable[n] = true;
      return true;
    }

    function copy(n) {
      var r = validSlot(n) ? slotInfo(n) : { state: 'empty' }, to, w;
      if (r.state !== 'ok' && r.state !== 'newer') { return -1; }
      to = firstEmpty();
      if (to < 0) { return -1; }
      w = r.state === 'ok' ? r.work : parse(r.raw);
      w.t = now();
      return write(to, w) ? to : -1;
    }

    function remove(n) {
      if (!validSlot(n) || get(wKey(n)) === null) { return false; }
      trash = { n: n, w: get(wKey(n)), b: get(bKey(n)) };
      del(wKey(n)); del(bKey(n)); delete backedUp[n]; delete writable[n]; delete info[n];
      return true;
    }

    function restore() {
      var to;
      if (!trash) { return -1; }
      to = get(wKey(trash.n)) === null ? trash.n : firstEmpty();
      if (to < 0) { return -1; }
      if (!set(wKey(to), trash.w)) { mem[wKey(to)] = trash.w; }
      if (trash.b !== null) { set(bKey(to), trash.b); }
      trash = null;
      return to;
    }

    // 메타가 없거나 깨졌을 때 cur는 t가 가장 큰 칸
    function newestSlot() {
      var best = 0, bestT = -1;
      list().forEach(function (e, i) { if (e.state !== 'empty' && e.t > bestT) { bestT = e.t; best = i; } });
      return best;
    }

    function meta() {
      var raw, parsed;
      if (!metaCache) {
        raw = get(PREFIX + 'meta'); parsed = raw === null ? null : parse(raw);
        metaCache = cleanMeta(parsed);
        if (!isObj(parsed) || !isInt(parsed.cur)) { metaCache.cur = newestSlot(); }
      }
      return copyJson(metaCache);
    }

    function setMeta(part) {
      var m = meta(), str, k;
      for (k in part) {
        if (!part.hasOwnProperty(k)) { continue; }
        if ((k === 'seen' || k === 'mis') && isObj(part[k])) { m[k] = Object.keys(part[k]).reduce(function (o, key) { o[key] = part[k][key]; return o; }, m[k]); }
        else { m[k] = part[k]; }
      }
      m = cleanMeta(m); str = JSON.stringify(m);
      metaCache = m;
      if (storage && set(PREFIX + 'meta', str)) { return true; }
      mem[PREFIX + 'meta'] = str; failedFlag = true;
      return false;
    }

    return { list: list, read: read, write: write, copy: copy, remove: remove, restore: restore,
      firstEmpty: firstEmpty, meta: meta, setMeta: setMeta, failed: function () { return failedFlag; } };
  }

  /* ---------- 자동 저장 시각 ---------- */

  // opt.save() -> 성공 여부, opt.busy() -> 긋는 중인가(생략 가능), opt.now() -> ms(생략하면 마지막 tick 시각)
  // markTrack(): 선로/역/분기/기차 종류가 바뀜. markMinor(): 기차 위치, 화면, 손님만 바뀜
  function scheduler(opt) {
    var lastTick = 0, trackSince = -1, trackLast = -1, minorSince = -1, retryAt = -1, lastSave = 0;
    function t() { return opt.now ? opt.now() : lastTick; }

    function doSave(at) {
      var ok = opt.save();
      trackSince = trackLast = minorSince = -1;
      if (ok) { retryAt = -1; lastSave = at; } else { retryAt = at + RETRY_MS; }
      return ok;
    }
    function markTrack() { var at = t(); if (trackSince < 0) { trackSince = at; } trackLast = at; }
    function markMinor() { if (minorSince < 0) { minorSince = t(); } }

    function tick(tMs) {
      lastTick = tMs;
      if (opt.busy && opt.busy()) { return false; }
      var due = (trackSince >= 0 && (tMs - trackLast >= TRACK_QUIET_MS || tMs - trackSince >= TRACK_MAX_MS)) ||
        (minorSince >= 0 && tMs - Math.max(minorSince, lastSave) >= MINOR_MS) ||
        (retryAt >= 0 && tMs >= retryAt);
      return due ? doSave(tMs) : false;
    }

    // 숨김, 처음으로, 다른 작품 열기 전: 바꾼 게 있거나 실패 중이면 바로 저장
    function flush() {
      if (trackSince < 0 && minorSince < 0 && retryAt < 0) { return true; }
      return doSave(t());
    }
    return { markTrack: markTrack, markMinor: markMinor, tick: tick, flush: flush };
  }

  return { VERSION: VERSION, SLOTS: SLOTS, open: open, pack: pack, unpack: unpack, scheduler: scheduler, UPGRADE: UPGRADE };
}));
