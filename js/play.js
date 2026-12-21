/* 놀이 화면 조립(TrainPlay). 입력 -> 로직 -> 그리기를 잇고, 규칙은 각 부품에 맡긴다. 새 규칙은 아래 표에 한 줄씩 더한다.
   전역: window.TrainPlay
   공개 함수
     open(work, opt{store, slot, onHome, fresh})  저장된 작품(store.pack 형식, 이상하면 8자 판)을 열고 그리기를 시작한다. 화면 버튼(hud)은 처음 열 때 만든다.
                 fresh=true: 판 자료로 처음 만든 작품(칸이 fixed로 개수에 안 들고, 처음 손님 1명과 짐 1개). 아니면 저장된 작품 복원.
     close()     저장하고 그리기를 멈춘다(처음으로, 다른 작품 열기 전).
     pause()     화면이 숨겨질 때: 긋기를 확정하고 저장하고 멈춘다.   resume()  다시 보일 때: 다시 그린다.
     game        지금 판의 TrainLogic 객체(읽기용, 시험에서 씀).   view  지금 카메라 객체(시험용).   riders  지금 판의 TrainRiders 객체(시험용).
   의존: TrainStore, TrainBoards, TrainLogic, TrainView, TrainInput, TrainDraw, TrainHud, TrainSound, TrainReact, TrainQuiz, TrainQuizUi, TrainRiders (모두 공개 함수로만 부른다)
   개수: 남은 수의 살아 있는 상태는 logic 한 곳. S.edu는 그 저장본이라 budget 이벤트마다 맞추고, 저장 예약 때 meta.edu에 쓴다(문제를 맞히면 바로).
   문제 창이 열린 동안(TrainQuizUi.isOpen) 판 손짓과 버튼 명령은 버린다.
   흐름(ARCHITECTURE 3-1): rAF -> input.tick -> 손짓 -> logic.update -> 이벤트 나눠 주기 -> view/react 갱신 -> scheduler -> draw.
   움직임이 없으면 몇 프레임 뒤 rAF를 요청하지 않는다. 입력, 버튼, 크기 변경이 깨운다. */
(function () {
  'use strict';

  // ---- 기준값 ----
  var MAX_DT_MS = 100;           // 긴 멈춤 뒤에도 튀지 않게
  var IDLE_FRAMES = 4;           // 움직임이 멈춘 뒤 더 그리는 프레임 수
  var SAVE_POLL_MS = 1000;       // rAF가 멈춰도 저장 시각을 보는 간격
  var MIN_DRAW_Z = 32;           // 이보다 축소하면 긋지 않고 확대한다(SPEC 2-3의 13번)
  var ZOOM_IN_Z = 48, ZOOM_IN_MS = 300;
  var TRAIN_HIT_MIN_PX = 28;     // 기차 닿는 범위 = max(0.5z, 28)
  var GO_TRAIN_FOLLOW_MS = 3000; // 기차로 가기를 이 안에 한 번 더 누르면 따라가기
  var SPEED_SLOW = 1.5, SPEED_FAST = 2.6;   // 초당 칸(저장 sp 0, 1)
  var DEFAULT_BOARD = 'eight';
  var SEED_MOD = 2147483647;     // 손님 난수 seed(시각 % 이 값)
  var RIDER_ANIM_MS = 2300;      // 내림/떠오름 그림이 끝날 때까지 프레임을 요청
  var BUDGET_HINT_GAP_MS = 10000; // 개수 0 안내 ②의 최소 간격
  var SHORT_GAP_MS = 600;        // short 이벤트를 한 번으로 묶는 간격
  var BUDGET_HINT_REMAIN = 5;    // 이 이하로 줄면 안내 ①을 한 번
  var QUIET_MS = 450;            // 열린 직후 버튼을 막는다(첫 화면에서 누른 손가락의 뒤따르는 click이 버튼을 누르지 않게)

  // ---- 표: 이벤트 -> 소리 (데이터로 더한다) ----
  var EVENT_SOUND = { reverse: 'bump', arrive: 'bell', joined: 'join' };
  var EDIT_SOUND = { place: 'place', turn: 'turn', erase: 'erase', undo: 'undo', clear: 'clear' };
  var RIDER_SOUND = { board: 'hop', alight: 'happy', cheer: 'happy', float: 'pop' };   // 손님 이벤트 -> 소리
  var RIDER_REACT = { alight: 'rider' };   // 손님 이벤트 -> react 물건 종류
  var WHISTLE = { steam: 'whistle', diesel: 'whistleD', fast: 'whistleF' };
  var $ = function (id) { return document.getElementById(id); };

  // ---- 상태 ----
  var S = {
    game: null, view: null, input: null, sched: null, store: null, slot: 0, onHome: null,
    opened: false, hudReady: false, rafId: 0, lastMs: 0, idle: 0, pollId: 0,
    tool: 'piece', piece: 'straight', hand: false, dir: 1, fast: false, soundBits: 1,
    big: true, w: 0, h: 0, cellsVer: -1, cells: [], riders: null, extra: null, edu: null, eduDirty: false, riderAnimUntil: 0,
    drag: { mode: 'none', x: 0, y: 0 }, strokeLays: 0, lastGoTrainMs: -1e9, stationIdx: 0, chugOn: false
  };
  var canvas = null;
  var sceneTrains = [];
  var scene = { game: null, trains: sceneTrains, riders: null, xforms: null, fx: null, bubbles: null };

  function nowMs() { return (window.performance && performance.now) ? performance.now() : Date.now(); }

  // ---- 판 자료 ----
  function cellSource() {
    if (S.cellsVer !== S.game.version) {
      S.cells = [];
      S.game.eachPiece(function (x, y) { S.cells.push(x, y); });
      S.cellsVer = S.game.version;
    }
    return S.cells;
  }

  function cellBounds() {     // 선로가 있는 칸 사각형 또는 null
    var c = cellSource(), i, b = null;
    for (i = 0; i < c.length; i += 2) {
      if (!b) { b = { x0: c[i], y0: c[i + 1], x1: c[i], y1: c[i + 1] }; continue; }
      b.x0 = Math.min(b.x0, c[i]); b.x1 = Math.max(b.x1, c[i]);
      b.y0 = Math.min(b.y0, c[i + 1]); b.y1 = Math.max(b.y1, c[i + 1]);
    }
    return b;
  }

  function firstBoardParts() {
    var b = TrainBoards.get(DEFAULT_BOARD);
    return TrainStore.unpack(TrainStore.pack({
      logic: b, riders: { q: b.st.map(function (s) { return s.q || []; }), c: b.st.map(function (s) { return s.c || 0; }), on: b.tr.map(function () { return []; }) },
      cam: b.cam, extra: { shape: 'square', w: b.w, h: b.h, deco: b.deco, gap: b.gap, t: 0 }
    }));
  }

  function loadParts(work) {
    var parts = work ? TrainStore.unpack(work) : null;
    return parts || firstBoardParts();
  }

  // ---- 저장 ----
    function saveNow() {
    var ex = S.extra, ok;
    if (S.eduDirty) { S.store.setMeta({ edu: S.edu }); S.eduDirty = false; }
    ok = S.store.write(S.slot, TrainStore.pack({
      logic: S.game.dump(), riders: S.riders.dump(), cam: S.view.camera(), fun: null,
      extra: { shape: ex.shape, w: ex.w, h: ex.h, deco: ex.deco, gap: ex.gap, t: Date.now() }
    }));
    TrainHud.setState({ warn: !ok });
    return ok;
  }

  // ---- 화면 크기와 카메라 ----
  function makeView(big, cam) {
    var v = TrainView.create({ layout: big ? 'big' : 'small', boardCells: S.game.w });
    v.setCellSource(cellSource);
    if (cam) { v.setCamera(cam); }
    return v;
  }

  function resize() {
    var lay, cam = S.view ? S.view.camera() : null;
    S.w = window.innerWidth; S.h = window.innerHeight;
    TrainDraw.resize(S.w, S.h, window.devicePixelRatio || 1);
    lay = TrainHud.layout(S.w, S.h);
    if (S.view && lay.big !== S.big) { S.view = makeView(lay.big, cam); }
    S.big = lay.big;
    S.view.setViewport(S.w, S.h, { top: lay.top, bottom: S.h - lay.bottom });
    S.input.setSize(S.w, S.h);
    wake();
  }

  // ---- 버튼 상태 ----
  function syncHud() {
    TrainHud.setState({ running: S.game.running, canUndo: S.game.canUndo(), tool: S.tool, hand: S.hand });
  }

  // ---- 이벤트 나눠 주기 ----
  function processEvents(tMs) {
    var ev = S.game.takeEvents(), i, e, edited = false, snd;
    var riderEv = S.riders.handle(ev);
    for (i = 0; i < ev.length; i++) {
      e = ev[i];
      if (e.type === 'lay') { S.strokeLays++; TrainSound.play('lay', { step: e.step }); }
      else if (e.type === 'edit') { edited = true; snd = EDIT_SOUND[e.kind]; if (snd) { TrainSound.play(snd); } }
      else if (e.type === 'depart') { TrainSound.play(WHISTLE[S.game.trains[e.train].kind] || 'whistle'); }
      else if (EVENT_SOUND[e.type]) { TrainSound.play(EVENT_SOUND[e.type]); }
      if (e.type === 'budget') { onBudget(e); }
      else if (e.type === 'short') { onShort(e, tMs); }
      if (e.type === 'arrive') { TrainReact.react('station', 'pass', { x: e.x + 0.5, y: e.y + 0.5 }, tMs, 'st' + e.x + ',' + e.y); }
    }
    if (edited) { S.sched.markTrack(); syncHud(); }
    handleRiderEvents(riderEv, tMs);
  }

  // 개수가 0인데 그으려 함: 흔들기와 소리는 600ms에 한 번, 손가락 안내 ②는 10초에 한 번
  function onShort(e, tMs) {
    if (S.shortAt !== undefined && tMs - S.shortAt < SHORT_GAP_MS) { return; }
    S.shortAt = tMs;
    TrainHud.shake('budget', e.kind); TrainSound.play('nope');
    if (S.hintAt === undefined || tMs - S.hintAt >= BUDGET_HINT_GAP_MS) { S.hintAt = tMs; TrainHud.hint('budget'); }
  }

  // ---- 개수(EDU) ----
  function budgetArg(edu) {
    return { rail: edu.rail, obj: edu.obj, railMax: TrainQuiz.PACE.railMax, objMax: TrainQuiz.PACE.objMax };
  }

  function showBudget() {
    var b = S.game.getBudget();
    TrainHud.setState({ budget: b ? { rail: b.rail, obj: b.obj, railMax: TrainQuiz.PACE.railMax, objMax: TrainQuiz.PACE.objMax } : null });
  }

  function onBudget(e) {      // logic의 남은 수가 바뀜: 표시와 저장본을 맞춘다
    var seen = S.store.meta().seen;
    S.edu.rail = e.rail; S.edu.obj = e.obj; S.eduDirty = true;
    showBudget();
    if (S.sched) { S.sched.markMinor(); }
    if (!seen.budget && (e.rail <= BUDGET_HINT_REMAIN || e.obj <= BUDGET_HINT_REMAIN)) {
      S.store.setMeta({ seen: { budget: 1 } }); TrainHud.hint('budget');
    }
  }

  // ---- 문제 창(EDU 4절) ----
  function onQuiz(ev) {
    if (ev.type === 'seen') { S.store.setMeta({ seen: { quiz: 1 } }); return; }
    S.edu = ev.edu;
    if (ev.type === 'reward') { S.game.setBudget(budgetArg(S.edu)); }
    S.store.setMeta({ edu: S.edu }); S.eduDirty = false;
    wake();
  }

  function openQuiz(kind) {
    if (TrainQuizUi.isOpen()) { return; }
    if (S.game.stroking()) { S.game.strokeCancel(); S.view.touchEnd(0, 0); }
    S.drag.mode = 'none'; S.input.cancelAll();
    TrainQuizUi.open(S.edu, kind, onQuiz, { seen: !!S.store.meta().seen.quiz });
  }

  // ---- 손님과 짐 ----
  function handleRiderEvents(list, tMs) {
    var i, e, snd, kind;
    for (i = 0; i < list.length; i++) {
      e = list[i]; snd = RIDER_SOUND[e.type]; kind = RIDER_REACT[e.type];
      if (snd) { TrainSound.play(snd); }
      if (kind) { TrainReact.react(kind, 'pass', { x: e.x + 0.5, y: e.y + 0.5 }, tMs, 'rd' + e.id); }
      if (e.type === 'alight' || e.type === 'float') { S.riderAnimUntil = tMs + RIDER_ANIM_MS; }
    }
    if (list.length) { S.sched.markMinor(); wake(); }
  }

  // ---- 손짓 해석(SPEC 2-1, 2-2). 순서: 기차 -> 역 -> 선로 -> 빈 칸 ----
  function trainAt(sx, sy) {      // 닿은 기차 번호 또는 -1
    var i, j, ps, s, r = Math.max(0.5 * S.view.camera()[2], TRAIN_HIT_MIN_PX), dx, dy;
    for (i = 0; i < S.game.trains.length; i++) {
      ps = S.game.poses(i);
      for (j = 0; j < ps.length; j++) {
        if (!ps[j].shown) { continue; }
        s = S.view.toScreen(ps[j].x, ps[j].y); dx = s.x - sx; dy = s.y - sy;
        if (dx * dx + dy * dy <= r * r) { return i; }
      }
    }
    return -1;
  }

  function tapTrain(i, tMs) {
    var p = S.game.pose(i);
    TrainSound.play(WHISTLE[S.game.trains[i].kind] || 'whistle');
    if (p) { TrainReact.react('train', 'tap', { x: p.x, y: p.y }, tMs, 'train' + i); }
  }

  function tapCell(x, y, tMs) {
    var g = S.game, p = g.get(x, y), isStation = !!p && p.t === 'station';
    if (isStation && S.tool !== 'erase') {
      TrainSound.play('bell'); TrainReact.react('station', 'tap', { x: x + 0.5, y: y + 0.5 }, tMs, 'st' + x + ',' + y);
    } else if (S.tool === 'erase') {
      if (p) { g.erase(x, y); } else { TrainSound.play('tap'); }
    } else if (S.tool === 'piece') {
      g.tapPiece(x, y, S.piece);
    } else {
      TrainSound.play('tap');
    }
  }

  function zoomInto(sx, sy) {
    var c = S.view.toCell(sx, sy);
    S.view.goTo(c.x, c.y, ZOOM_IN_MS, ZOOM_IN_Z);
  }

  function onTap(g, tMs) {
    var t = S.tool === 'erase' ? -1 : trainAt(g.x, g.y), c;
    if (!S.hand && S.view.camera()[2] < MIN_DRAW_Z) { zoomInto(g.x, g.y); return; }
    if (t >= 0) { tapTrain(t, tMs); return; }
    c = S.view.toCell(g.x, g.y);
    if (S.hand) { TrainSound.play('tap'); return; }
    tapCell(Math.floor(c.x), Math.floor(c.y), tMs);
  }

  function drawOn() { return !!TrainHud.config.drawMode; }   // 연필 모드(끌어 긋기)가 켜져 있는가. 꺼져 있으면 한 손가락 끌기는 모두 이동

  function strokeAt(sx, sy) { var c = S.view.toCell(sx, sy); return S.game.strokeTo(c.x, c.y); }

  function onDragStart(g) {
    var d = S.drag, c;
    d.mode = 'none';
    if (S.hand || !drawOn()) { S.view.touchStart(); S.view.pan(g.x - g.x0, g.y - g.y0); d.mode = 'pan'; d.x = g.x; d.y = g.y; return; }
    if (S.view.camera()[2] < MIN_DRAW_Z) { zoomInto(g.x0, g.y0); return; }
    c = S.view.toCell(g.x0, g.y0);
    S.strokeLays = 0;
    if (!S.game.strokeStart(c.x, c.y, S.tool === 'erase' ? 'erase' : 'draw')) { return; }
    S.view.touchStart(); d.mode = 'stroke';
    strokeAt(g.x, g.y);
  }

  function onDragMove(g) {
    var d = S.drag;
    if (d.mode === 'stroke') { strokeAt(g.x, g.y); }
    else if (d.mode === 'pan') { S.view.pan(g.x - d.x, g.y - d.y); d.x = g.x; d.y = g.y; }
  }

  function onDragEnd(g) {
    var d = S.drag;
    if (d.mode === 'stroke') { strokeAt(g.x, g.y); S.game.strokeEnd(); S.view.touchEnd(0, 0); }
    else if (d.mode === 'pan') { S.view.touchEnd(g.vx, g.vy); }
    d.mode = 'none';
  }

  function onDragCancel() {
    var d = S.drag;
    if (d.mode === 'stroke') { S.game.strokeCancel(); S.view.touchEnd(0, 0); }
    else if (d.mode === 'pan') { S.view.touchEnd(0, 0); }
    d.mode = 'none';
  }

  function onTwoMove(g) {
    S.view.pan(g.dx, g.dy);
    if (g.scale && g.scale !== 1) { S.view.zoomAt(g.x, g.y, g.scale); }
  }

  var GESTURES = {      // 손짓 이름 -> 처리(표)
    tap: onTap, dragStart: onDragStart, dragMove: onDragMove, dragEnd: onDragEnd, dragCancel: onDragCancel,
    twoStart: function () { S.view.touchStart(); }, twoMove: onTwoMove,
    twoEnd: function (g) { S.view.touchEnd(g.cancelled ? 0 : g.vx, g.cancelled ? 0 : g.vy); }
  };

  function handle(list, tMs) {
    var i, fn;
    if (TrainQuizUi.isOpen()) { return; }
    for (i = 0; i < list.length; i++) {
      fn = GESTURES[list[i].type];
      if (fn) { fn(list[i], tMs); }
    }
    if (list.length) { processEvents(tMs); wake(); }
  }

  // ---- 버튼 명령(TrainHud.onCommand) ----
  function goTrain(tMs) {
    var p = S.game.pose(0);
    if (!p) { TrainHud.shake('goTrain'); return; }
    if (S.view.isFollowing()) { S.view.setFollowing(false); return; }
    if (tMs - S.lastGoTrainMs < GO_TRAIN_FOLLOW_MS) { S.view.setFollowing(true); return; }
    S.lastGoTrainMs = tMs;
    S.view.goToTrain(p.x, p.y);
  }

  function goStation() {
    var list = S.game.stations(), s;
    if (!list.length) { TrainHud.shake('goStation'); return; }
    S.stationIdx = (S.stationIdx + 1) % list.length;
    s = list[S.stationIdx];
    S.view.goToStation(s.x + 0.5, s.y + 0.5);
  }

  function viewAll() {
    var b = cellBounds();
    if (!b) { TrainHud.shake('viewAll'); return; }
    S.view.toggleFit(b.x0, b.y0, b.x1, b.y1);
  }

  function toggleGo() {
    if (S.game.running) { S.game.stopTrain(); return; }
    if (!S.game.startTrain()) { TrainHud.shake('go'); }
  }

  function eachTrain(fn) { var i; for (i = 0; i < S.game.trains.length; i++) { fn(i); } }

  function setSound(bits) {
    S.soundBits = bits; TrainSound.setMode(bits); S.store.setMeta({ snd: bits });
  }

  function chooseTool(tool) { S.tool = (tool === 'draw' && !drawOn()) ? 'piece' : tool; S.hand = false; }

  var COMMANDS = {      // 명령 이름 -> 처리(표)
    home: function () { goHome(); }, gallery: function () { goHome('shelf'); }, new: function () { goHome('newboard'); },
    sound: function () { setSound(S.soundBits ^ 1); }, bgm: function () { setSound(S.soundBits ^ 2); },
    clear: function () { S.game.clear(); },
    goTrain: function (a, t) { goTrain(t); }, goStation: goStation, viewAll: viewAll,
    hand: function () { S.hand = !S.hand; },
    draw: function () { chooseTool('draw'); }, erase: function () { chooseTool('erase'); },
    piece: function (a) { chooseTool('piece'); if (a) { S.piece = a; } },
    undo: function () { if (!S.game.undo()) { TrainHud.shake('undo'); } },
    train: function (a) { eachTrain(function (i) { S.game.setKind(i, a); }); },
    speed: function () { S.fast = !S.fast; S.game.setSpeed(S.fast ? SPEED_FAST : SPEED_SLOW); },
    dir: function () { S.dir = -S.dir; eachTrain(function (i) { S.game.reverse(i); }); },
    go: toggleGo, quiz: openQuiz
  };

  function onCommand(name, arg) {
    var fn = COMMANDS[name];
    if (fn && S.opened && !TrainQuizUi.isOpen()) { fn(arg, nowMs()); processEvents(nowMs()); syncHud(); wake(); }
  }

  function goHome(start) {     // start: 홈이 처음 보여줄 화면 'shelf' | 'newboard'(생략하면 첫 화면)
    var cb = S.onHome;
    close();
    if (cb) { cb(start); }
  }

  // ---- 프레임 ----
  function followTrain() {
    var p;
    if (!S.view.isFollowing()) { return false; }
    p = S.game.pose(0);
    return S.view.follow(p ? { x: p.x, y: p.y, hx: Math.cos(p.angle), hy: Math.sin(p.angle) } : null);
  }

  function fillTrains() {      // 그릴 기차 자료를 만든다(객체는 재사용)
    var i, j, k, rec, ps, car, n = S.game.trains.length;
    sceneTrains.length = n;
    for (i = 0; i < n; i++) {
      rec = sceneTrains[i] || (sceneTrains[i] = { kind: 'steam', cars: [] });
      rec.kind = S.game.trains[i].kind;
      ps = S.game.poses(i); k = 0;
      for (j = 0; j < ps.length; j++) {
        if (!ps[j].shown) { continue; }
        car = rec.cars[k] || (rec.cars[k] = { x: 0, y: 0, angle: 0 });
        car.x = ps[j].x; car.y = ps[j].y; car.angle = ps[j].angle; k++;
      }
      rec.cars.length = k;
    }
  }

  function syncChug() {
    var on = S.game.running;
    if (on === S.chugOn) { return; }
    S.chugOn = on;
    TrainSound.chug(on ? (S.fast ? SPEED_FAST : SPEED_SLOW) : 0, S.game.trains[0] ? S.game.trains[0].kind : 'steam');
  }

  function frame(tMs) {
    var dtMs, moved, viewMoved, more, busy;
    S.rafId = 0;
    if (!S.opened || document.hidden) { return; }
    dtMs = Math.min(Math.max(tMs - S.lastMs, 0), MAX_DT_MS); S.lastMs = tMs;
    handle(S.input.tick(tMs), tMs);
    moved = S.game.update(dtMs / 1000);
    processEvents(tMs);
    handleRiderEvents(S.riders.update(dtMs / 1000), tMs);
    viewMoved = S.view.update(dtMs);
    viewMoved = followTrain() || viewMoved;
    TrainReact.update(tMs);
    if (moved || viewMoved) { S.sched.markMinor(); }
    fillTrains();
    busy = TrainReact.busy();
    if (busy) { var act = TrainReact.active(); scene.xforms = act.xforms; scene.fx = act.fx; scene.bubbles = act.bubbles; }
    else { scene.xforms = null; scene.fx = null; scene.bubbles = null; }
    more = TrainDraw.frame(scene, S.view, tMs);
    syncChug(); syncHud();
    TrainHud.setState({ busy: S.input.activeCount() > 0 });
    if (S.game.running || tMs < S.riderAnimUntil || moved || viewMoved || more || busy || S.view.isMoving()) { S.idle = 0; }
    else { S.idle++; }
    if (S.idle < IDLE_FRAMES) { S.rafId = requestAnimationFrame(frame); }
  }

  function wake() {
    S.idle = 0;
    if (S.opened && !S.rafId && !document.hidden) { S.lastMs = nowMs(); S.rafId = requestAnimationFrame(frame); }
  }

  // ---- 열고 닫기 ----
  function initOnce() {
    if (S.hudReady) { return; }
    canvas = $('stage');
    TrainDraw.init(canvas);
    S.input = TrainInput.create({ viewW: window.innerWidth, viewH: window.innerHeight, dragIsTiny: function () { return S.strokeLays <= 1; }, secondAnytime: function () { return S.hand || !drawOn(); } });
    S.input.attach(canvas, function (list) { handle(list, nowMs()); });
    TrainHud.init($('hudRoot'), onCommand);
    window.addEventListener('resize', function () { if (S.opened) { resize(); } });
    window.addEventListener('orientationchange', function () { setTimeout(function () { if (S.opened) { resize(); } }, 150); });
    document.addEventListener('contextmenu', function (e) { e.preventDefault(); });
    document.addEventListener('gesturestart', function (e) { e.preventDefault(); });
    S.hudReady = true;
  }

  function applyParts(parts, fresh) {
    var ex = parts.extra, tr0;
    S.extra = ex;
    S.game = TrainLogic.createGame({ w: ex.w, h: ex.h, shape: ex.shape });
    S.game.load(parts.logic, fresh ? undefined : { fixed: false });
    S.riders = TrainRiders.create(S.game, { seed: Date.now() % SEED_MOD });
    if (!fresh) { S.riders.load(parts.riders); }
    S.edu = TrainQuiz.normalize(S.store.meta().edu); S.eduDirty = false;
    S.game.setBudget(budgetArg(S.edu)); S.game.takeEvents();
    scene.game = S.game; scene.riders = S.riders; S.cellsVer = -1;
    tr0 = parts.logic.tr[0];
    S.fast = !!(tr0 && tr0.sp === 1);
    S.game.setSpeed(S.fast ? SPEED_FAST : SPEED_SLOW);
    S.view = makeView(S.big, parts.cam);
    TrainDraw.invalidate();
    TrainReact.reset();
  }

  function quietHud() {
    var root = $('hudRoot');
    root.className = 'quiet';
    setTimeout(function () { root.className = ''; }, QUIET_MS);
  }

  function open(work, opt) {
    var parts = loadParts(work);
    initOnce();
    S.store = opt.store; S.slot = opt.slot; S.onHome = opt.onHome || null;
    S.tool = drawOn() ? 'draw' : 'piece'; S.hand = false; S.dir = 1; S.chugOn = false; S.drag.mode = 'none'; S.stationIdx = -1;   // 도구 상태는 저장하지 않으니 옛 선 긋기 상태가 와도 조각 놓기로 시작
    S.riderAnimUntil = 0;
    applyParts(parts, !!opt.fresh);
    S.soundBits = TrainSound.mode();
    S.sched = TrainStore.scheduler({ save: saveNow, busy: function () { return S.game.stroking(); }, now: nowMs });
    S.opened = true;
    showBudget();
    TrainHud.setState({ sound: S.soundBits, speed: S.fast ? 'fast' : 'slow', dir: 1, train: S.game.trains[0] ? S.game.trains[0].kind : 'steam', warn: S.store.failed() });
    quietHud();
    resize();
    if (!parts.cam) { viewAll(); }
    syncHud();
    S.pollId = setInterval(function () { if (S.opened) { S.sched.tick(nowMs()); } }, SAVE_POLL_MS);
    wake();
  }

  function pause() {
    if (!S.opened) { return; }
    TrainQuizUi.close();
    if (S.game.stroking()) { S.game.strokeEnd(); S.sched.markTrack(); }
    S.drag.mode = 'none'; S.input.cancelAll();
    S.sched.flush();
  }

  function close() {
    if (!S.opened) { return; }
    pause();
    S.opened = false;
    if (S.chugOn) { TrainSound.chug(0); S.chugOn = false; }
    clearInterval(S.pollId); S.pollId = 0;
    if (S.rafId) { cancelAnimationFrame(S.rafId); S.rafId = 0; }
  }

  window.TrainPlay = {
    open: open, close: close, pause: pause, resume: function () { if (S.opened) { wake(); } },
    get game() { return S.game; }, get view() { return S.view; }, get riders() { return S.riders; }
  };
})();
