/* 만지면 반응(묶음 R, docs/INTERACT.md 1·2·5절). 규칙, 저장, 소리 재생, 그리기를 모른다.
   "지금 물건마다 얼마나 움직여 보일지"와 "그릴 효과 목록"만 계산해 돌려준다. 소리는 이름만 돌려준다.
   진행 상태는 화면용 메모리에만 두고 저장하지 않는다.

공개 함수 (전역 TrainReact). 시각 tMs는 rAF 시각(ms), 위치 at은 칸 좌표 {x, y}(물건 바닥 가운데).
  react(kind, cause, at, tMs, id, ctx) 톡이 확정된 순간 부른다. 움찔은 항상 시작, 고유 반응은 표 순서대로.
      cause 'tap' | 'pass' | 'combo'. id는 같은 물건을 알아보는 열쇠(생략하면 kind+칸 좌표).
      ctx = {goal, cargo}: 말풍선 그림 '@goal', '@cargo'를 바꿀 이름. 반환: {sound} 소리 이름(150ms 안 반복이면 null) 또는
      표에 없는 물건, 쓰지 않는 원인이면 null(움찔만 함).
  press(kind, at, tMs, id)       손이 닿은 즉시 눌림(1.08 x 0.88)을 시작하고 유지한다. 소리와 고유 반응 없음.
  release(id, tMs)               뗐다. 튀어 오름으로 넘어간다. 끌기로 바뀌면 cancel을 쓴다.
  cancel(id, tMs)                눌림만 100ms에 푼다(고유 반응과 소리 없음).
  update(tMs)                    끝난 효과를 치우고 상한을 지킨다. 매 프레임 한 번.
  active()                       -> {xforms, fx, bubbles}  (draw가 읽는다. 매번 같은 배열 객체를 재사용하지 않으니 한 프레임에 한 번만 부른다.)
      xforms: [{id, kind, x, y, dx, dy, rot, sx, sy}]  dx, dy 칸(위쪽이 -), rot 도, sx, sy 배율. 기준점은 바닥 가운데.
      fx: [{fx, kind, x, y, p(0~1 진행), img, n, deg, ms, seed}]  알갱이/새/물결 등. 그리는 쪽이 fx 이름으로 모양을 정한다.
      bubbles: [{x, y, img, scale, alpha}]  물건 위쪽에 띄울 그림 말풍선(위치 보정은 draw).
  busy()                         true면 아직 움직이는 것이 있어 다음 프레임이 필요하다.
  setRandom(fn)                  시험용 난수(0~1 반환 함수) 교체.
  reset()                        모든 진행 상태를 버린다.
의존: 없음. */
(function (root) {
  'use strict';

  // ---- 기준값 (INTERACT 1절) ----
  var PRESS_X = 1.08, PRESS_Y = 0.88;      // 눌림 크기
  var PRESS_MS = 80;                       // 눌림에 도달하는 시간
  var BOUNCE_X = 0.94, BOUNCE_Y = 1.12;    // 튀어 오름 크기
  var BOUNCE_LIFT = 0.06;                  // 튀어 오를 때 위로 올라가는 칸 수
  var BOUNCE_MS = 120;                     // 뗀 뒤 튀어 오름까지
  var SETTLE_MID_MS = 210;                 // 되돌아옴 중간점(1.03 x 0.97)
  var SETTLE_END_MS = 300;                 // 뗀 뒤 이 시간에 정확히 1 x 1
  var SETTLE_MID_X = 1.03, SETTLE_MID_Y = 0.97;
  var CANCEL_MS = 100;                     // 끌기로 바뀌었을 때 눌림 풀기
  var BUBBLE_MS = 1770;                    // 커짐 120 + 머묾 1500 + 사라짐 150
  var BUBBLE_GROW_MS = 120, BUBBLE_FADE_MS = 150, BUBBLE_POP_MS = 80;
  var BUBBLE_START = 0.6, BUBBLE_PEAK = 1.05;
  var SOUND_GAP_MS = 150;                  // 같은 물건 소리 간격
  var CAP_OWN = 8, CAP_BUBBLE = 3, CAP_PARTICLE = 24, CAP_AMBIENT = 4;   // 동시 상한
  var RARE_FROM_TAP = 3;                   // 셋째 톡부터 깜짝 반응 후보
  var RARE_CHANCE = 1 / 12, RARE_PITY = 12;
  var RARE_ENABLED = false;                // 첫 배포 밖: 표에 자리만 있다
  var PASS_ENABLED = false;                // 첫 배포 밖: 기차가 지나갈 때
  var IDLE_FORGET_MS = 30000;              // 이만큼 가만히 있던 물건 기록은 잊는다
  var HOP_LIFT = 0.18;                     // 폴짝 높이(칸)

  // ---- 효과 분류 ----
  var TRANSFORM_FX = { sway: 1, hop: 1, lean: 1, spin: 1, press: 1, pop: 1 };   // 물건 자체를 움직이는 효과
  var PARTICLE_FX = { drop: 1, fly: 1, puff: 1, ripple: 1, peek: 1, glow: 1, spark: 1, note: 1, pulse: 1 };   // 따로 그릴 효과

  // ---- 반응 표 (INTERACT 5-2 형식). 줄을 더하면 새 물건이 반응한다 ----
  var REACTIONS = {
    tree: { sound: 'rustle',
      tap: [[{ fx: 'sway', deg: 6, times: 3, ms: 600 }, { fx: 'spark', img: 'star', n: 3, ms: 650 }],
            [{ fx: 'drop', img: 'leaf', n: 4, ms: 950 }, { fx: 'spark', img: 'leaf', n: 3, ms: 700 }],
            [{ fx: 'fly', img: 'bird', n: 1, ms: 1200 }, { fx: 'note', img: 'note', n: 2, ms: 900 }]],
      rare: [{ fx: 'drop', img: 'apple', n: 2, ms: 1000 }],
      pass: [{ fx: 'lean', deg: 5, ms: 500 }] },
    house: { sound: 'knock',
      tap: [[{ fx: 'glow', img: 'window', n: 1, ms: 1000 }, { fx: 'spark', img: 'star', n: 4, ms: 700 }],
            [{ fx: 'puff', img: 'heart-smoke', n: 3, ms: 1050 }],
            [{ fx: 'hop', times: 2, ms: 600 }, { fx: 'bubble', img: 'heart', ms: BUBBLE_MS }]],
      rare: [{ fx: 'peek', img: 'cat', n: 1, ms: 1200 }] },
    pond: { sound: 'splash',
      tap: [[{ fx: 'ripple', n: 3, ms: 950 }, { fx: 'spark', img: 'star', n: 3, ms: 700 }],
            [{ fx: 'fly', img: 'fish', n: 1, ms: 950 }, { fx: 'ripple', n: 2, ms: 900 }],
            [{ fx: 'spin', img: 'lily', deg: 360, ms: 800 }, { fx: 'bubble', img: 'fish', ms: BUBBLE_MS }]],
      rare: [{ fx: 'fly', img: 'duck', n: 1, ms: 1200 }] },
    bush: { sound: 'rustle2',
      tap: [[{ fx: 'sway', deg: 4, times: 5, ms: 500 }],
            [{ fx: 'peek', img: 'rabbit-ears', n: 1, ms: 900 }],
            [{ fx: 'peek', img: 'rabbit', n: 1, ms: 1200 }, { fx: 'hop', times: 1, ms: 600 }]],
      rare: [{ fx: 'peek', img: 'rabbit', n: 3, ms: 1200 }] },
    animal: { sound: 'animal',
      tap: [[{ fx: 'hop', times: 1, ms: 500 }],
            [{ fx: 'sway', deg: 8, times: 1, ms: 700 }],
            [{ fx: 'bubble', img: 'heart', ms: BUBBLE_MS }]],
      rare: [{ fx: 'spin', deg: 360, ms: 800 }] },
    station: { sound: 'bell',
      tap: [[{ fx: 'hop', times: 1, ms: 500 }, { fx: 'note', img: 'note', n: 3, ms: 850 }],
            [{ fx: 'sway', deg: 6, times: 2, ms: 700 }, { fx: 'bubble', img: 'bell', ms: BUBBLE_MS }, { fx: 'spark', img: 'star', n: 4, ms: 700 }],
            [{ fx: 'sway', deg: 4, times: 3, ms: 800 }, { fx: 'bubble', img: 'heart', ms: BUBBLE_MS }, { fx: 'note', img: 'note', n: 2, ms: 850 }]],
      rare: [{ fx: 'fly', img: 'bird', n: 1, ms: 1200 }] },
    rider: { sound: 'pop',
      tap: [[{ fx: 'hop', times: 1, ms: 500 }, { fx: 'note', img: 'note', n: 2, ms: 800 }],
            [{ fx: 'bubble', img: '@goal', ms: BUBBLE_MS }],
            [{ fx: 'bubble', img: 'heart', ms: BUBBLE_MS }]],
      rare: [{ fx: 'drop', img: 'hat', n: 1, ms: 1000 }] },
    cargo: { sound: 'clunk',
      tap: [[{ fx: 'sway', deg: 4, times: 3, ms: 500 }, { fx: 'spark', img: 'star', n: 3, ms: 600 }],
            [{ fx: 'hop', times: 2, ms: 500 }],
            [{ fx: 'bubble', img: '@cargo', ms: BUBBLE_MS }]],
      rare: [{ fx: 'peek', img: 'chick', n: 1, ms: 1000 }] },
    train: { sound: 'horn', noSquish: false,
      tap: [[{ fx: 'puff', img: 'smoke', n: 2, ms: 1000 }, { fx: 'note', img: 'note', n: 2, ms: 850 }],
            [{ fx: 'puff', img: 'heart-smoke', n: 3, ms: 1100 }],
            [{ fx: 'glow', img: 'lamp', n: 1, ms: 900 }, { fx: 'puff', img: 'smoke', n: 2, ms: 1000 }, { fx: 'spark', img: 'star', n: 4, ms: 750 }]],
      rare: [{ fx: 'puff', img: 'heart-smoke', n: 1, ms: 1200 }] },
    button: { sound: 'tick', noSquish: true,
      tap: [[{ fx: 'press', ms: 200 }]] },
    rail: { sound: null, noSquish: true, retrigger: true,
      tap: [[{ fx: 'pop', ms: 220 }, { fx: 'spark', img: 'star', n: 6, ms: 520 }]] },
    mu: { sound: null, noSquish: true, retrigger: true,
      tap: [[{ fx: 'pulse', ms: 260 }, { fx: 'note', img: 'note', n: 3, ms: 850 }]] },
    delivered: { sound: 'quizOk', noSquish: true, retrigger: true,
      tap: [[{ fx: 'spark', img: 'star', n: 6, ms: 700 }, { fx: 'puff', img: 'heart-smoke', n: 4, ms: 900 }]] }
  };

  // ---- 상태 ----
  var objs = {};          // id -> {kind, x, y, taps, seq, sinceRare, lastSoundT, lastT, sq}
  var effects = [];       // {id, kind, fx, x, y, t0, ms, img, n, deg, times, rid, own, seed}
  var nowMs = 0, ridCounter = 0;
  var rng = Math.random;

  /* ---------- 작은 도구 ---------- */
  function lerp(a, b, u) { return a + (b - a) * u; }
  function smooth(u) { return u * u * (3 - 2 * u); }
  function keyOf(kind, at) { return kind + ':' + at.x + ',' + at.y; }
  function getObj(id, kind, at) {
    var o = objs[id];
    if (!o) { o = objs[id] = { kind: kind, x: at.x, y: at.y, taps: 0, seq: 0, sinceRare: 0, lastSoundT: -1e9, lastT: 0, sq: null }; }
    o.x = at.x; o.y = at.y; o.kind = kind;
    return o;
  }

  /* ---------- 움찔(눌림, 튀어 오름, 되돌아옴) ---------- */
  // 움찔 한 시점의 {sx, sy, dy}. 끝나면 null. sq = {from 'press'|'release'|'cancel', t0, rel, fromX, fromY}
  function squishAt(sq, t) {
    var e, a;
    if (sq.mode === 'held') {
      e = t - sq.t0;
      a = smooth(Math.min(1, e / PRESS_MS));
      return { sx: lerp(1, PRESS_X, a), sy: lerp(1, PRESS_Y, a), dy: 0 };
    }
    if (sq.mode === 'cancel') {
      e = t - sq.t0;
      if (e >= CANCEL_MS) { return null; }
      a = e / CANCEL_MS;
      return { sx: lerp(sq.fx0, 1, a), sy: lerp(sq.fy0, 1, a), dy: 0 };
    }
    e = t - sq.t0;    // 뗀 뒤 경과
    if (e >= SETTLE_END_MS) { return null; }
    if (e < BOUNCE_MS) {
      a = e / BOUNCE_MS;
      return { sx: lerp(sq.fx0, BOUNCE_X, a), sy: lerp(sq.fy0, BOUNCE_Y, a), dy: -BOUNCE_LIFT * Math.sin(Math.PI * a) };
    }
    if (e < SETTLE_MID_MS) {
      a = (e - BOUNCE_MS) / (SETTLE_MID_MS - BOUNCE_MS);
      return { sx: lerp(BOUNCE_X, SETTLE_MID_X, a), sy: lerp(BOUNCE_Y, SETTLE_MID_Y, a), dy: 0 };
    }
    a = (e - SETTLE_MID_MS) / (SETTLE_END_MS - SETTLE_MID_MS);
    return { sx: lerp(SETTLE_MID_X, 1, a), sy: lerp(SETTLE_MID_Y, 1, a), dy: 0 };
  }

  function startRelease(o, t) {     // 지금 크기에서 튀어 오름으로 넘어간다
    var cur = o.sq ? squishAt(o.sq, t) : null;
    o.sq = { mode: 'release', t0: t, fx0: cur ? cur.sx : PRESS_X, fy0: cur ? cur.sy : PRESS_Y };
  }

  function press(kind, at, tMs, id) {
    if (!REACTIONS[kind]) { return; }
    var o = getObj(id || keyOf(kind, at), kind, at);
    o.lastT = tMs;
    if (REACTIONS[kind].noSquish) { o.sq = { mode: 'held', t0: tMs, button: true }; return; }
    o.sq = { mode: 'held', t0: tMs };
  }
  function release(id, tMs) {
    var o = objs[id];
    if (!o || !o.sq) { return; }
    o.lastT = tMs;
    if (o.sq.button) { o.sq = null; return; }
    startRelease(o, tMs);
  }
  function cancel(id, tMs) {
    var o = objs[id];
    if (!o || !o.sq) { return; }
    var cur = squishAt(o.sq, tMs);
    o.sq = cur ? { mode: 'cancel', t0: tMs, fx0: cur.sx, fy0: cur.sy } : null;
  }

  /* ---------- 고유 반응 시작과 상한 ---------- */
  function endOf(e) { return e.t0 + e.ms; }
  function removeWhere(pred) {
    var i, out = [];
    for (i = 0; i < effects.length; i++) { if (!pred(effects[i])) { out.push(effects[i]); } }
    effects = out;
  }
  function oldestRid(pred) {      // 조건에 맞는 효과 중 가장 먼저 시작한 반응 번호
    var i, best = null;
    for (i = 0; i < effects.length; i++) {
      if (pred(effects[i]) && (best === null || effects[i].rid < best)) { best = effects[i].rid; }
    }
    return best;
  }
  function countRids(pred) {
    var i, seen = {}, n = 0;
    for (i = 0; i < effects.length; i++) { if (pred(effects[i]) && !seen[effects[i].rid]) { seen[effects[i].rid] = 1; n++; } }
    return n;
  }
  function particleLoad() {
    var i, n = 0;
    for (i = 0; i < effects.length; i++) { if (PARTICLE_FX[effects[i].fx]) { n += effects[i].n || 1; } }
    return n;
  }
  // 넘치면: 주변 반응 -> 오래된 알갱이 -> 오래된 일반 말풍선 -> 오래된 고유 반응 순으로 끝낸다
  function enforceCaps() {
    var rid, guard = 64;
    function isAmb(e) { return !e.own; }
    function isOwn(e) { return e.own; }
    function isBub(e) { return e.fx === 'bubble'; }
    function isPart(e) { return !!PARTICLE_FX[e.fx]; }
    function dropRid(r) { removeWhere(function (e) { return e.rid === r; }); }
    while (guard-- > 0 && countRids(isAmb) > CAP_AMBIENT) { dropRid(oldestRid(isAmb)); }
    while (guard-- > 0 && particleLoad() > CAP_PARTICLE) {
      rid = oldestRid(isPart);
      if (rid === null) { break; }
      removeWhere(function (e) { return e.rid === rid && isPart(e); });
    }
    while (guard-- > 0 && countBubbles() > CAP_BUBBLE) {
      rid = oldestBubbleIndex();
      effects.splice(rid, 1);
    }
    while (guard-- > 0 && countRids(isOwn) > CAP_OWN) { dropRid(oldestRid(isOwn)); }
  }
  function countBubbles() { var i, n = 0; for (i = 0; i < effects.length; i++) { if (effects[i].fx === 'bubble') { n++; } } return n; }
  function oldestBubbleIndex() {
    var i, best = -1;
    for (i = 0; i < effects.length; i++) {
      if (effects[i].fx === 'bubble' && (best < 0 || effects[i].t0 < effects[best].t0)) { best = i; }
    }
    return best;
  }

  function resolveImg(img, ctx) {
    if (img === '@goal') { return (ctx && ctx.goal) || 'heart'; }
    if (img === '@cargo') { return (ctx && ctx.cargo) || 'heart'; }
    return img;
  }
  function startEffects(o, id, list, t, own, ctx) {
    var i, d, rid = ++ridCounter;
    for (i = 0; i < list.length; i++) {
      d = list[i];
      if (!TRANSFORM_FX[d.fx] && !PARTICLE_FX[d.fx] && d.fx !== 'bubble') { continue; }   // 모르는 효과는 건너뜀
      effects.push({ id: id, kind: o.kind, fx: d.fx, x: o.x, y: o.y, t0: t + (d.delay || 0), ms: d.ms || 600,
        img: resolveImg(d.img, ctx), n: d.n || 1, deg: d.deg || 0, times: d.times || 1, rid: rid, own: own,
        seed: rng(), note: ctx && typeof ctx.note === 'number' ? ctx.note : undefined });
    }
    return rid;
  }
  function ownBusy(id, t) {     // 이 물건의 고유 반응이 아직 진행 중인가
    var i;
    for (i = 0; i < effects.length; i++) { if (effects[i].id === id && effects[i].own && endOf(effects[i]) > t) { return true; } }
    return false;
  }

  /* ---------- 톡 ---------- */
  // 이번에 낼 효과 목록을 고른다. 깜짝 반응이 나오면 순서를 넘기지 않는다.
  function pickList(def, o, cause) {
    if (cause === 'pass') { return PASS_ENABLED ? def.pass : null; }
    if (cause !== 'tap' || !def.tap) { return null; }
    o.taps++;
    if (RARE_ENABLED && def.rare) {
      o.sinceRare++;
      if (o.taps >= RARE_FROM_TAP && (o.sinceRare > RARE_PITY || rng() < RARE_CHANCE)) { o.sinceRare = 0; return def.rare; }
    }
    var list = def.tap[o.seq % def.tap.length];
    o.seq++;
    return list;
  }

  function react(kind, cause, at, tMs, id, ctx) {
    var def = REACTIONS[kind];
    if (!def || !at) { return null; }          // 표에 없는 물건은 조용히 무시
    nowMs = tMs;
    id = id || keyOf(kind, at);
    var o = getObj(id, kind, at), list, sound = null;
    o.lastT = tMs;
    if (cause === 'tap' && !def.noSquish) { o.sq = null; startRelease(o, tMs); }    // 누를 때마다 눌림 크기에서 처음부터
    if (cause === 'tap' && def.noSquish) { o.sq = null; }
    if (def.retrigger && cause === 'tap') {
      removeWhere(function (e) { return e.id === id && e.own; });
    }
    if (!ownBusy(id, tMs)) {                   // 진행 중이면 끝까지 두고 새로 겹치지 않는다
      list = pickList(def, o, cause);
      if (list) { startEffects(o, id, list, tMs, cause === 'tap', ctx); }
    }
    enforceCaps();
    if (cause === 'tap' && def.sound && tMs - o.lastSoundT >= SOUND_GAP_MS) { o.lastSoundT = tMs; sound = def.sound; }
    return sound ? { sound: sound } : null;
  }

  /* ---------- 매 프레임 ---------- */
  function update(tMs) {
    var id, o;
    nowMs = tMs;
    removeWhere(function (e) { return endOf(e) <= tMs; });
    for (id in objs) {
      if (!objs.hasOwnProperty(id)) { continue; }
      o = objs[id];
      if (o.sq && o.sq.mode !== 'held' && !squishAt(o.sq, tMs)) { o.sq = null; }
      if (!o.sq && tMs - o.lastT > IDLE_FORGET_MS && !ownBusy(id, tMs)) { delete objs[id]; }
    }
  }

  function addTransform(x, e, t) {      // 효과 하나의 변형을 x에 더한다(진행 p는 0~1)
    var p = (t - e.t0) / e.ms;
    if (e.fx === 'sway') { x.rot += e.deg * Math.sin(2 * Math.PI * e.times * p) * (1 - p); }
    else if (e.fx === 'lean') { x.rot += e.deg * Math.sin(Math.PI * p); }
    else if (e.fx === 'hop') { x.dy -= HOP_LIFT * Math.abs(Math.sin(Math.PI * e.times * p)); }
    else if (e.fx === 'spin') { x.rot += (e.deg || 360) * smooth(p); }
    else if (e.fx === 'press') { x.sx *= 1 - 0.08 * Math.sin(Math.PI * p); x.sy *= 1 - 0.08 * Math.sin(Math.PI * p); }
    else if (e.fx === 'pop') {
      var s = p < 0.55 ? lerp(0.6, 1.12, smooth(p / 0.55)) : lerp(1.12, 1.0, smooth((p - 0.55) / 0.45));
      x.sx *= s; x.sy *= s;
    }
  }
  function bubbleOf(e, t) {
    var age = t - e.t0, s;
    if (age < BUBBLE_POP_MS) { s = lerp(BUBBLE_START, BUBBLE_PEAK, age / BUBBLE_POP_MS); }
    else if (age < BUBBLE_GROW_MS) { s = lerp(BUBBLE_PEAK, 1, (age - BUBBLE_POP_MS) / (BUBBLE_GROW_MS - BUBBLE_POP_MS)); }
    else { s = 1; }
    return { x: e.x, y: e.y, img: e.img, scale: s, alpha: age > e.ms - BUBBLE_FADE_MS ? Math.max(0, (e.ms - age) / BUBBLE_FADE_MS) : 1 };
  }

  function active() {
    var t = nowMs, xf = {}, xforms = [], fx = [], bubbles = [], i, e, x, id, sq;
    function slot(id, kind, px, py) {
      if (!xf[id]) { xf[id] = { id: id, kind: kind, x: px, y: py, dx: 0, dy: 0, rot: 0, sx: 1, sy: 1 }; xforms.push(xf[id]); }
      return xf[id];
    }
    for (id in objs) {
      if (!objs.hasOwnProperty(id) || !objs[id].sq) { continue; }
      sq = squishAt(objs[id].sq, t);
      if (!sq) { continue; }
      x = slot(id, objs[id].kind, objs[id].x, objs[id].y);
      x.sx = sq.sx; x.sy = sq.sy; x.dy = sq.dy;
    }
    for (i = 0; i < effects.length; i++) {
      e = effects[i];
      if (e.t0 > t || endOf(e) <= t) { continue; }
      if (e.fx === 'bubble') { bubbles.push(bubbleOf(e, t)); }
      else if (TRANSFORM_FX[e.fx]) { addTransform(slot(e.id, e.kind, e.x, e.y), e, t); }
      if (PARTICLE_FX[e.fx] || (e.img && e.fx !== 'bubble')) {
        fx.push({ fx: e.fx, kind: e.kind, x: e.x, y: e.y, p: (t - e.t0) / e.ms, img: e.img, n: e.n, deg: e.deg, ms: e.ms, seed: e.seed, note: e.note });
      }
    }
    return { xforms: xforms, fx: fx, bubbles: bubbles };
  }

  function busy() {
    var id;
    if (effects.length > 0) { return true; }
    for (id in objs) { if (objs.hasOwnProperty(id) && objs[id].sq) { return true; } }
    return false;
  }
  function setRandom(fn) { rng = fn || Math.random; }
  function reset() { objs = {}; effects = []; ridCounter = 0; nowMs = 0; }

  root.TrainReact = { react: react, press: press, release: release, cancel: cancel, update: update, active: active,
    busy: busy, setRandom: setRandom, reset: reset, REACTIONS: REACTIONS,
    LIMITS: { own: CAP_OWN, bubble: CAP_BUBBLE, particle: CAP_PARTICLE, ambient: CAP_AMBIENT } };
  if (typeof module !== 'undefined' && module.exports) { module.exports = root.TrainReact; }
}(typeof window !== 'undefined' ? window : (typeof globalThis !== 'undefined' ? globalThis : this)));
