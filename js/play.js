/* 놀이 화면 조립(TrainPlay). 입력 -> 로직 -> 그리기를 잇고, 규칙은 각 부품에 맡긴다. 새 규칙은 아래 표에 한 줄씩 더한다.
   전역: window.TrainPlay
   공개 함수
     open(work, opt{store, slot, onHome, fresh})  저장된 작품(store.pack 형식, 이상하면 8자 판)을 열고 그리기를 시작한다. 화면 버튼(hud)은 처음 열 때 만든다.
                 fresh=true: 판 자료로 처음 만든 작품(칸이 fixed로 개수에 안 들고, 처음 손님 1명과 짐 1개). 아니면 저장된 작품 복원.
     open(null, {store, onHome, mission:{m, onSave(id,stars), onNext, onRetry, onList}})  미션 판을 연다(작품 보관함과 분리: 저장하지 않고 손님이 저절로 생기지 않음).
                 미션 중 칸 규칙은 TrainMissions.cellRule(막힘 무시, 고정 칸 지우기와 바꾸기 금지, 돌리기 칸은 톡하면 회전). 완료하면 TrainMissionUi.showClear.
     close()     저장하고 그리기를 멈춘다(처음으로, 다른 작품 열기 전).
     pause()     화면이 숨겨질 때: 긋기를 확정하고 저장하고 멈춘다.   resume()  다시 보일 때: 다시 그린다.
     game        지금 판의 TrainLogic 객체(읽기용, 시험에서 씀).   view  지금 카메라 객체(시험용).   riders  지금 판의 TrainRiders 객체(시험용).
   의존: TrainStore, TrainBoards, TrainLogic, TrainView, TrainInput, TrainDraw, TrainHud, TrainSound, TrainReact, TrainQuiz, TrainQuizUi, TrainRiders, TrainMissions, TrainMissionUi, TrainTutorial (모두 공개 함수로만 부른다)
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
  var MARK_HINT_MS = 3000, MARK_WAIT_MS = 1500;   // 판 위 표시(힌트 반짝임, 분기 예약)가 보이는 시간
  var MARK_WAIT_MIN_PX = 18;     // 예약 표시 지름 최소
  var MISSION_CLEAR_DELAY_MS = 900;   // 목표를 이루고 클리어 창이 뜨기까지(도착 연출을 볼 시간)
  var EDU_RAIL_CAP = 50;              // 기차 학교 레일 보상 포함 보유 상한
  var MISSION_FIRST_RAIL = 10;        // 미션 초회 클리어 레일 보상
  var MISSION_REPEAT_RAIL = 5;        // 미션 재클리어 레일 보상
  var SWITCH_HIT_MIN_PX = 28;    // 분기 닿는 범위 = max(0.5z, 28)
  var RING_HIT_MIN_PX = 24;      // 끝점 자석 고리 닿는 반경 >= 24px (지름 >= 48px)
  var QUIET_MS = 450;            // 열린 직후 버튼을 막는다(첫 화면에서 누른 손가락의 뒤따르는 click이 버튼을 누르지 않게)
  var TUTORIAL_AUTO_MS = 700;    // 자유 놀이 첫 진입 후 스포트라이트 튜토리얼 자동 시작 대기(ms)
  var LONG_PRESS_MS = 500;       // 지형 기물 롱클릭 미니 메뉴 기준(ms)
  var LONG_MOVE_PX = 10;         // 롱클릭 중 허용 이동 한계(px)
  var PALM_WIDTH_PX = 42;        // 손바닥 접촉 폭/높이 무시 기준(px)
  var ROTATE_TOOL_TYPES = { station: 1, grandStation: 1, tunnel: 1 };
  var STRUCT_TYPES = { station: 1, grandStation: 1, tunnel: 1, house: 1, tree: 1, pond: 1 };

  // ---- 표: 이벤트 -> 소리 (데이터로 더한다) ----
  var EVENT_SOUND = { reverse: 'bump', arrive: 'bell', joined: 'join', switch: 'clunk' };
  var EDIT_SOUND = { place: 'place', turn: 'turn', erase: 'erase', undo: 'undo', redo: 'undo', clear: 'clear', path: 'place' };
  var RIDER_SOUND = { board: 'hop', alight: 'happy', cheer: 'happy', float: 'pop' };   // 손님 이벤트 -> 소리
  var RIDER_REACT = { alight: 'rider' };   // 손님 이벤트 -> react 물건 종류
  var WHISTLE = { steam: 'whistle', diesel: 'whistleD', fast: 'whistleF' };
  var $ = function (id) { return document.getElementById(id); };

  // ---- 상태 ----
  var S = {
    game: null, view: null, input: null, sched: null, store: null, slot: 0, onHome: null,
    opened: false, hudReady: false, rafId: 0, lastMs: 0, idle: 0, pollId: 0,
    tool: 'piece', piece: 'smart', hand: false, dir: 1, fast: false, soundBits: 1,
    big: true, w: 0, h: 0, cellsVer: -1, cells: [], riders: null, extra: null, edu: null, eduDirty: false, riderAnimUntil: 0,
    drag: { mode: 'none', x: 0, y: 0, end: null, preview: null, toX: 0, toY: 0, railWarn: false },
    strokeLays: 0, lastGoTrainMs: -1e9, stationIdx: 0, chugOn: false,
    mis: null, marks: [], tutTimer: 0,      // mis: 미션 중이면 {m, run, cb, started, seenVer, actions, hints, cleared, timer}. marks: 판 위 표시 [{el,x,y,until,kind}]
    tutCamX: NaN, tutCamY: NaN, tutCamZ: NaN,
    hudState: { running: null, canUndo: null, canRedo: null, tool: '', piece: '', hand: null, following: null, train: '', trainCount: 0 },
    hudBusyObj: { busy: false }, lastHudBusy: false,
    followTarget: { x: 0, y: 0, hx: 0, hy: 0 },
    lp: { id: null, x: 0, y: 0, timer: 0, pointers: {}, count: 0 },
    objMenu: null, moveTarget: null, moveToast: null, menuDismissedOnDown: false, lastEditAt: -1e9
  };
  var canvas = null;
  var sceneTrains = [];
  var scene = { game: null, trains: sceneTrains, riders: null, xforms: null, fx: null, bubbles: null, showOpenEnds: false, endDrag: null, selectedStruct: null };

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
    if (S.mis) { return true; }     // 미션은 작품 보관함에 저장하지 않는다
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
    var v = TrainView.create({ layout: big ? 'big' : 'small', boardCells: Math.max(S.game.w, S.game.h) });
    v.setCellSource(cellSource);
    if (cam) { v.setCamera(cam); }
    return v;
  }

  function repositionTutorial() {
    var cam;
    if (window.TrainTutorial && TrainTutorial.isActive && TrainTutorial.isActive()) {
      if (S.view) {
        cam = S.view.camera();
        S.tutCamX = cam[0]; S.tutCamY = cam[1]; S.tutCamZ = cam[2];
      }
      TrainTutorial.reposition();
    }
  }

  function resize() {
    var lay, cam = S.view ? S.view.camera() : null;
    S.w = window.innerWidth; S.h = window.innerHeight;
    TrainDraw.resize(S.w, S.h, window.devicePixelRatio || 1);
    lay = TrainHud.layout(S.w, S.h);
    if (S.view && lay.big !== S.big) { S.view = makeView(lay.big, cam); }
    S.big = lay.big;
    S.view.setViewport(S.w, S.h, { top: lay.top, bottom: S.h - lay.bottom });
    S.input.setSize(S.w, S.h, { edgeX: lay.edgeX, edgeY: lay.edgeY });
    closeObjMenu();
    wake();
    repositionTutorial();
  }

  // ---- 버튼 상태 ----
  function syncHud() {
    var h = S.hudState, run = !!S.game.running, undo = !!S.game.canUndo(), redo = !!(S.game.canRedo && S.game.canRedo());
    var fol = !!(S.view && S.view.isFollowing()), lay;
    var trStyle = (S.game.trains[0] && S.game.trains[0].style) || 'steam';
    var trCount = S.game.trainCount ? S.game.trainCount() : S.game.trains.length;
    if (h.running === run && h.canUndo === undo && h.canRedo === redo && h.tool === S.tool && h.piece === S.piece &&
        h.hand === S.hand && h.following === fol && h.train === trStyle && h.trainCount === trCount) { return; }
    var runChanged = h.running !== null && h.running !== run;
    h.running = run; h.canUndo = undo; h.canRedo = redo; h.tool = S.tool; h.piece = S.piece;
    h.hand = S.hand; h.following = fol; h.train = trStyle; h.trainCount = trCount;
    TrainHud.setState(h);
    if (runChanged && S.view && S.w) {
      lay = TrainHud.layout(S.w, S.h);
      S.view.setViewport(S.w, S.h, { top: lay.top, bottom: S.h - lay.bottom });
      repositionTutorial();
    }
  }

  // ---- 이벤트 나눠 주기 ----
  function processEvents(tMs) {
    var ev = S.game.takeEvents(), i, e, edited = false, snd, placed, tr0;
    var riderEv = S.riders.handle(S.mis ? TrainMissions.filterEvents(ev) : ev);
    for (i = 0; i < ev.length; i++) {
      e = ev[i];
      if (e.type === 'lay') { S.strokeLays++; TrainSound.play('lay', { step: e.step }); }
      else if (e.type === 'edit') {
        edited = true; S.lastEditAt = tMs; snd = EDIT_SOUND[e.kind]; if (snd) { TrainSound.play(snd); }
        if (e.kind === 'place' || e.kind === 'path' || e.kind === 'turn') {
          placed = S.game.get(e.x, e.y);
          if (placed && (placed.t === 'station' || placed.t === 'grandStation')) {
            TrainReact.react('station', 'tap', { x: e.x + 0.5, y: e.y + 0.5 }, tMs, 'st' + e.x + ',' + e.y);
          }
          if (placed && placed.t !== 'mu') {
            TrainReact.react('rail', 'tap', { x: e.x + 0.5, y: e.y + 0.5 }, tMs, 'rail' + e.x + ',' + e.y);
          }
          if ((e.kind === 'place' || e.kind === 'path') && window.TrainTutorial) {
            TrainTutorial.notify('place', e);
          }
        }
      }
      else if (e.type === 'style' || e.type === 'trainAdd' || e.type === 'trainRemove') {
        edited = true;
      }
      else if (e.type === 'depart') {
        tr0 = S.game.trains[e.train];
        TrainSound.play(WHISTLE[(tr0 && tr0.kind) || 'steam'] || 'whistle');
        if (window.TrainTutorial) { TrainTutorial.notify('depart', e); }
      }
      else if (e.type === 'note' || e.type === 'notePreview') {
        TrainSound.play('note' + e.n);
        TrainReact.react('mu', 'tap', { x: e.x + 0.5, y: e.y + 0.5 }, tMs, 'mu' + e.x + ',' + e.y, { note: e.n });
      }
      else if (EVENT_SOUND[e.type]) { TrainSound.play(EVENT_SOUND[e.type]); }
      if (e.type === 'switch' && S.sched) { S.sched.markTrack(); }  // 분기만 바꿔도 자동 저장 예약
      if (e.type === 'budget') { onBudget(e); }
      else if (e.type === 'short') { onShort(e, tMs); }
      if (e.type === 'arrive') { TrainReact.react('station', 'pass', { x: e.x + 0.5, y: e.y + 0.5 }, tMs, 'st' + e.x + ',' + e.y); }
    }
    if (edited) { if (S.sched) { S.sched.markTrack(); } syncHud(); }
    handleRiderEvents(riderEv, tMs);
    if (S.mis && (ev.length || riderEv.length)) { missionStep(ev, riderEv); }
  }

  // 개수가 0인데 그으려 함: 흔들기와 소리는 600ms에 한 번, 손가락 안내 ②는 10초에 한 번
  function onShort(e, tMs) {
    if (S.shortAt !== undefined && tMs - S.shortAt < SHORT_GAP_MS) { return; }
    S.shortAt = tMs;
    TrainHud.shake('budget', e.kind); TrainSound.play('nope');
    if (S.hintAt === undefined || tMs - S.hintAt >= BUDGET_HINT_GAP_MS) { S.hintAt = tMs; TrainHud.hint('budget'); }
  }

  // ---- 개수(EDU) ----
  function normalizePlayEdu(rawEdu) {
    var edu = TrainQuiz.normalize(rawEdu);
    if (rawEdu && rawEdu.v !== 1 && typeof rawEdu.rail === 'number' && isFinite(rawEdu.rail)) {
      edu.rail = Math.max(0, Math.min(EDU_RAIL_CAP, Math.floor(rawEdu.rail)));
    }
    return edu;
  }

  function budgetArg(edu) {
    return { rail: edu.rail, obj: edu.obj, railMax: Math.max(TrainQuiz.PACE.railMax, EDU_RAIL_CAP), objMax: TrainQuiz.PACE.objMax };
  }

  function showBudget() {
    var b = S.game.getBudget();
    TrainHud.setState({ budget: b ? { rail: b.rail, obj: b.obj, railMax: Math.max(TrainQuiz.PACE.railMax, EDU_RAIL_CAP), objMax: TrainQuiz.PACE.objMax } : null });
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
    var prevRail = S.edu ? S.edu.rail : 0;
    if (ev.type === 'seen') { S.store.setMeta({ seen: { quiz: 1 } }); return; }
    S.edu = ev.edu;
    if (prevRail > TrainQuiz.PACE.railMax && S.edu.rail === TrainQuiz.PACE.railMax) {
      S.edu.rail = prevRail;
    }
    if (ev.type === 'reward') { S.game.setBudget(budgetArg(S.edu)); }
    S.store.setMeta({ edu: S.edu }); S.eduDirty = false;
    wake();
  }

  function openQuiz(kind) {
    if (TrainQuizUi.isOpen()) { return; }
    if (window.TrainTutorial) { TrainTutorial.notify('quiz', { kind: kind }); TrainTutorial.stop(); }
    closeObjMenu(); exitMoveMode(); cancelLongPress();
    if (S.game.stroking()) { S.game.strokeCancel(); S.view.touchEnd(0, 0); }
    clearEndDrag(); S.input.cancelAll();
    TrainQuizUi.open(S.edu, kind, onQuiz, { seen: !!S.store.meta().seen.quiz });
  }

  // ---- 손님과 짐 ----
  function onRiderDelivered(ev) {
    var t = nowMs();
    if (!ev) { return; }
    TrainSound.play('quizOk');
    TrainReact.react('delivered', 'tap', { x: ev.x + 0.5, y: ev.y + 0.5 }, t, 'deliv' + ev.id + '_' + ev.x + '_' + ev.y, { themeIdx: ev.themeIdx });
    S.riderAnimUntil = Math.max(S.riderAnimUntil, t + RIDER_ANIM_MS);
    wake();
  }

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

  // + 분기 톡 = 3상태 순환 전환(크로스, 좌상-우하, 좌하-우상). 같은 카드를 든 채 톡해도 전환(돌려도 같은 모양이라 회전 없음). 지우개일 때는 부르지 않는다. 분기가 아니면 false
  function tapSwitch(x, y, tMs) {
    var r = S.game.toggleSwitch(x, y);
    if (!r) { return false; }
    if (r === 'reserved') { addMark(x, y, 'wait', MARK_WAIT_MS, tMs); }
    if (r !== 'now') { TrainSound.play('tap'); }      // 바로 바뀌면 switch 이벤트가 소리를 낸다
    return true;
  }

  // 미션의 고정, 돌리기 칸을 톡(막힌 칸은 아무 일 없음)
  function tapLocked(x, y, rule) {
    if (rule === 'turn' && S.tool !== 'erase') { S.game.rotate(x, y); } else { TrainSound.play(rule === 'blocked' ? 'nope' : 'tap'); }
  }

  function missionAllowed() {
    return S.mis ? (S.mis.m.tools && S.mis.m.tools.pieces ? S.mis.m.tools.pieces : []) : null;
  }

  function smartOpt(rule) {
    var allowed = missionAllowed();
    return {
      allowed: allowed,
      allowCross: allowed ? allowed.indexOf('cross') >= 0 : true,
      rule: rule || null
    };
  }

  function pathBlocked(x, y) {
    if (S.game && S.game.running && S.game.occupied && S.game.occupied(x, y)) { return true; }
    return S.mis ? TrainMissions.cellRule(S.mis.m, x, y) === 'blocked' : false;
  }

  function pathOpt() {
    var allowed = missionAllowed();
    return {
      allowCross: allowed ? allowed.indexOf('cross') >= 0 : true,
      blockedFn: (S.game && S.game.running) || (S.mis && S.mis.m.blocked && S.mis.m.blocked.length) ? pathBlocked : null
    };
  }

  function canDragEnds() {
    var pcs;
    if (!S.game || S.hand || S.tool === 'erase') { return false; }
    if (S.mis) {
      pcs = S.mis.m.tools && S.mis.m.tools.pieces;
      return !!pcs && (pcs.indexOf('straight') >= 0 || pcs.indexOf('curve') >= 0);
    }
    return true;
  }

  function openEndNear(sx, sy) {
    var ends, z, tutOn, r, best, bestD, i, e, pt, dx, dy, d;
    if (!canDragEnds()) { return null; }
    ends = S.game.openEnds();
    if (!ends.length) { return null; }
    z = S.view.camera()[2];
    tutOn = !!(window.TrainTutorial && TrainTutorial.isActive && TrainTutorial.isActive());
    r = tutOn ? Math.max(36, z * 0.52) : Math.max(RING_HIT_MIN_PX, 0.36 * z);
    best = null; bestD = r * r;
    for (i = 0; i < ends.length; i++) {
      e = ends[i];
      pt = S.view.toScreen(e.ringX, e.ringY);
      dx = pt.x - sx; dy = pt.y - sy;
      d = dx * dx + dy * dy;
      if (d <= bestD) { bestD = d; best = e; }
    }
    return best;
  }

  function syncRailWarn(on) {
    if (S.drag.railWarn === on) { return; }
    S.drag.railWarn = on;
    TrainHud.setState({ railWarn: on });
  }

  function updateEndPreview(sx, sy) {
    var d = S.drag, c = S.view.toCell(sx, sy);
    d.toX = c.x; d.toY = c.y;
    d.preview = S.game.previewPath(d.end, c.x, c.y, pathOpt());
    syncRailWarn(!!(d.preview && d.preview.short));
  }

  function clearEndDrag() {
    var d = S.drag;
    d.mode = 'none'; d.end = null; d.preview = null;
    scene.endDrag = null;
    syncRailWarn(false);
  }

  // ---- 지형 기물 롱클릭(500ms) [회전/이동/삭제] 플로팅 메뉴 ----
  function structBox(game, st) {
    var fp = (game && game.footprint) ? game.footprint(st.x, st.y, st.t, st.r) : null;
    var minX = st.x, maxX = st.x, minY = st.y, maxY = st.y, k, vert;
    if (fp && fp.length) {
      minX = maxX = fp[0].x; minY = maxY = fp[0].y;
      for (k = 1; k < fp.length; k++) {
        if (fp[k].x < minX) { minX = fp[k].x; }
        if (fp[k].x > maxX) { maxX = fp[k].x; }
        if (fp[k].y < minY) { minY = fp[k].y; }
        if (fp[k].y > maxY) { maxY = fp[k].y; }
      }
    } else {
      vert = (Math.round(st.r || 0) % 2 + 2) % 2 === 1;
      if (st.t === 'station' || st.t === 'tunnel') {
        if (vert) { maxY = st.y + 1; } else { maxX = st.x + 1; }
      } else if (st.t === 'grandStation') {
        if (vert) { maxX = st.x + 1; maxY = st.y + 2; } else { maxX = st.x + 2; maxY = st.y + 1; }
      }
    }
    return {
      minX: minX, minY: minY, maxX: maxX, maxY: maxY,
      cx: (minX + maxX + 1) * 0.5, cy: (minY + maxY + 1) * 0.5
    };
  }

  function countLpPointers() {
    var n = 0, k;
    for (k in S.lp.pointers) { if (S.lp.pointers.hasOwnProperty(k)) { n++; } }
    return n;
  }

  function cancelLongPress() {
    if (S.lp.timer) { clearTimeout(S.lp.timer); S.lp.timer = 0; }
    S.lp.id = null;
  }

  function closeObjMenu() {
    if (!S.objMenu) { return; }
    if (S.objMenu.el && S.objMenu.el.parentNode) { S.objMenu.el.parentNode.removeChild(S.objMenu.el); }
    S.objMenu = null;
    wake();
  }

  function showMoveToast() {
    var host, el;
    if (S.moveToast) { return; }
    host = $('hudRoot') || document.body;
    el = document.createElement('div');
    el.className = 'pl-move-toast';
    el.setAttribute('role', 'status');
    el.textContent = '\uc62e\uae38 \uacf3\uc744 \ud1a1!';
    host.appendChild(el);
    S.moveToast = el;
  }

  function exitMoveMode() {
    if (S.moveToast && S.moveToast.parentNode) { S.moveToast.parentNode.removeChild(S.moveToast); }
    S.moveToast = null;
    if (S.moveTarget) { S.moveTarget = null; wake(); }
  }

  function enterMoveMode(st) {
    exitMoveMode();
    S.moveTarget = { x: st.x, y: st.y, t: st.t, r: st.r };
    showMoveToast();
    wake();
  }

  function bindMenuBtn(btn, fn) {
    var activeId = null;
    btn.addEventListener('pointerdown', function (e) {
      e.preventDefault(); e.stopPropagation();
      activeId = e.pointerId;
      btn.classList.add('hud-down');
      if (btn.setPointerCapture) { try { btn.setPointerCapture(e.pointerId); } catch (err) {} }
    });
    btn.addEventListener('pointerup', function (e) {
      e.preventDefault(); e.stopPropagation();
      btn.classList.remove('hud-down');
      if (activeId === e.pointerId) { activeId = null; fn(); }
    });
    btn.addEventListener('pointercancel', function (e) {
      e.stopPropagation();
      btn.classList.remove('hud-down');
      activeId = null;
    });
  }

  function makeMenuBtn(cls, label, icoHtml, fn) {
    var b = document.createElement('button');
    b.type = 'button';
    b.className = 'pl-obj-btn ' + cls;
    b.setAttribute('aria-label', label);
    b.innerHTML = '<span class="pl-obj-ico">' + icoHtml + '</span><span class="pl-obj-lbl">' + label + '</span>';
    bindMenuBtn(b, fn);
    return b;
  }

  function openObjMenu(st) {
    var host = $('hudRoot') || document.body;
    var menu = document.createElement('div');
    var box = structBox(S.game, st);
    var pCenter = S.view.toScreen(box.cx, box.cy), cxPx = pCenter.x;
    var pTop = S.view.toScreen(box.cx, box.minY), topPx = pTop.y;
    var pBot = S.view.toScreen(box.cx, box.maxY + 1), botPx = pBot.y;
    var lay = TrainHud.layout(S.w, S.h);
    var mw, mh, minL, maxL, minT, maxT, left, top;
    var rule = S.mis ? TrainMissions.cellRule(S.mis.m, st.x, st.y) : null;
    var rotSvg = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M17.65 6.35A7.95 7.95 0 0012 4a8 8 0 108 8h-2a6 6 0 11-1.76-4.24L14 10h6V4l-2.35 2.35z" fill="currentColor"/></svg>';
    var moveSvg = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2l3 3h-2v5h5V8l3 3-3 3v-2h-5v5h2l-3 3-3-3h2v-5H6v2l-3-3 3-3v2h5V5H9l3-3z" fill="currentColor"/></svg>';
    var delSvg = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 7h12l-1 13a2 2 0 01-2 1.8H9A2 2 0 017 20L6 7zm3-4h6l1 2h4v2H4V5h4l1-2z" fill="currentColor"/></svg>';

    closeObjMenu();
    exitMoveMode();
    menu.className = 'pl-obj-menu';
    menu.setAttribute('role', 'toolbar');
    menu.addEventListener('pointerdown', function (e) { e.stopPropagation(); });

    if (st.rotatable) {
      menu.appendChild(makeMenuBtn('pl-obj-rot', '\ud68c\uc804', rotSvg, function () {
        var tMs = nowMs(), prevEdit = S.lastEditAt;
        var ok = S.game.rotateStructure ? S.game.rotateStructure(st.x, st.y) : false;
        closeObjMenu();
        if (ok) {
          if (st.t === 'station' || st.t === 'grandStation') {
            TrainReact.react('station', 'tap', { x: st.x + 0.5, y: st.y + 0.5 }, tMs, 'st' + st.x + ',' + st.y);
          }
          processEvents(tMs);
          if (S.lastEditAt === prevEdit) { TrainSound.play('turn'); if (S.sched) { S.sched.markTrack(); } }
          syncHud();
        } else {
          TrainSound.play('nope'); addMark(st.x, st.y, 'wait', MARK_WAIT_MS, tMs);
        }
        wake();
      }));
    }

    if (rule !== 'turn') {
      menu.appendChild(makeMenuBtn('pl-obj-move', '\uc774\ub3d9', moveSvg, function () {
        closeObjMenu();
        enterMoveMode(st);
        TrainSound.play('tap');
        wake();
      }));
      menu.appendChild(makeMenuBtn('pl-obj-del', '\uc0ad\uc81c', delSvg, function () {
        var tMs = nowMs(), prevEdit = S.lastEditAt;
        var ok = S.game.removeStructure ? S.game.removeStructure(st.x, st.y) : false;
        closeObjMenu();
        if (ok) {
          processEvents(tMs);
          if (S.lastEditAt === prevEdit) { TrainSound.play('erase'); if (S.sched) { S.sched.markTrack(); } }
          syncHud();
        } else {
          TrainSound.play('nope'); addMark(st.x, st.y, 'wait', MARK_WAIT_MS, tMs);
        }
        wake();
      }));
    }

    host.appendChild(menu);
    mw = menu.offsetWidth || 168;
    mh = menu.offsetHeight || 60;
    minL = Math.max(8, lay.bezelX || 8);
    maxL = Math.max(minL, S.w - minL - mw);
    minT = Math.max(8, (lay.top || 44) + 6);
    maxT = Math.max(minT, (lay.bottom || S.h) - mh - 8);
    left = Math.max(minL, Math.min(maxL, Math.round(cxPx - mw * 0.5)));
    top = Math.round(topPx - mh - 12);
    if (top < minT) { top = Math.round(botPx + 12); }
    top = Math.max(minT, Math.min(maxT, top));
    menu.style.left = left + 'px';
    menu.style.top = top + 'px';
    S.objMenu = { el: menu, st: st };
    wake();
  }

  function onLongPressFire() {
    var c, cx, cy, st, rule;
    S.lp.timer = 0;
    if (!S.opened || TrainQuizUi.isOpen() || !S.game || S.game.stroking() || S.drag.mode !== 'none' || S.moveTarget) { return; }
    c = S.view.toCell(S.lp.x, S.lp.y); cx = Math.floor(c.x); cy = Math.floor(c.y);
    st = (S.game.structureAt && S.game.structureAt(cx, cy)) || null;
    if (!st || !STRUCT_TYPES[st.t]) { return; }
    if (S.mis) {
      rule = TrainMissions.cellRule(S.mis.m, st.x, st.y);
      if (rule === 'fixed' || rule === 'blocked') { return; }
      if (rule === 'turn' && !st.rotatable) { return; }
    }
    S.input.cancelAll();
    clearEndDrag();
    S.view.touchEnd(0, 0);
    openObjMenu(st);
    TrainSound.play('tap');
  }

  function tapCell(x, y, tMs) {
    var g = S.game, p = g.get(x, y), isStation = !!p && (p.t === 'station' || p.t === 'grandStation');
    var st = (g.structureAt && g.structureAt(x, y)) || null;
    var rule = S.mis ? TrainMissions.cellRule(S.mis.m, x, y) : null;
    var isOccupied = !!(g.running && g.occupied && g.occupied(x, y));
    var res, stRule, rotOk, prevEdit;
    if (rule === 'blocked') { tapLocked(x, y, rule); return; }
    if (S.tool === 'erase') {
      if (isOccupied) { TrainSound.play('nope'); addMark(x, y, 'wait', MARK_WAIT_MS, tMs); return; }
      if (rule) { tapLocked(x, y, rule); }
      else if (st && g.removeStructure) { g.removeStructure(st.x, st.y); }
      else if (p) { g.erase(x, y); }
      else { TrainSound.play('tap'); }
      return;
    }
    if (S.tool === 'piece' && ROTATE_TOOL_TYPES[S.piece] && st && st.t === S.piece) {
      stRule = S.mis ? TrainMissions.cellRule(S.mis.m, st.x, st.y) : null;
      if (stRule === 'fixed' || stRule === 'blocked') {
        if (st.t === 'station' || st.t === 'grandStation') {
          TrainSound.play('bell'); TrainReact.react('station', 'tap', { x: st.x + 0.5, y: st.y + 0.5 }, tMs, 'st' + st.x + ',' + st.y);
        } else {
          TrainSound.play('nope');
        }
        return;
      }
      prevEdit = S.lastEditAt;
      rotOk = g.rotateStructure ? g.rotateStructure(st.x, st.y) : g.rotate(st.x, st.y);
      if (rotOk) {
        if (st.t === 'station' || st.t === 'grandStation') {
          TrainReact.react('station', 'tap', { x: st.x + 0.5, y: st.y + 0.5 }, tMs, 'st' + st.x + ',' + st.y);
        }
        labelNewStation();
        if (S.lastEditAt === prevEdit && !g.takeEvents) { TrainSound.play('turn'); }
      } else {
        TrainSound.play('nope'); addMark(x, y, 'wait', MARK_WAIT_MS, tMs);
      }
      return;
    }
    if (S.tool === 'piece' && S.piece === 'smart') {
      res = g.smartPlace(x, y, smartOpt(rule));
      if (res.action === 'switch') {
        if (res.switchResult === 'reserved') { addMark(x, y, 'wait', MARK_WAIT_MS, tMs); }
        if (res.switchResult !== 'now') { TrainSound.play('tap'); }
      } else if (res.action === 'station') {
        TrainSound.play('bell'); TrainReact.react('station', 'tap', { x: x + 0.5, y: y + 0.5 }, tMs, 'st' + x + ',' + y);
      } else if (res.action === 'blocked' || res.action === 'none') {
        TrainSound.play(rule === 'blocked' || isOccupied ? 'nope' : 'tap');
        if (isOccupied) { addMark(x, y, 'wait', MARK_WAIT_MS, tMs); }
      }
      labelNewStation();
      return;
    }
    if (tapSwitch(x, y, tMs)) { return; }
    if (isStation || (st && (st.t === 'station' || st.t === 'grandStation'))) {
      TrainSound.play('bell'); TrainReact.react('station', 'tap', { x: (st ? st.x : x) + 0.5, y: (st ? st.y : y) + 0.5 }, tMs, 'st' + (st ? st.x : x) + ',' + (st ? st.y : y));
    } else if (isOccupied) {
      TrainSound.play('nope'); addMark(x, y, 'wait', MARK_WAIT_MS, tMs);
    } else if (rule) {
      if (rule === 'fixed' && p && p.t === 'mu') { TrainSound.play('note' + ((x + y) % 7)); }
      else { tapLocked(x, y, rule); }
    } else if (S.tool === 'piece' && S.piece) {
      g.tapPiece(x, y, S.piece); labelNewStation();
    } else {
      TrainSound.play('tap');
    }
  }

  function zoomInto(sx, sy) {
    var c = S.view.toCell(sx, sy);
    S.view.goTo(c.x, c.y, ZOOM_IN_MS, ZOOM_IN_Z);
    repositionTutorial();
  }

  // 칸 가운데 반지름 max(0.5z, 28)px 원은 분기로 잡는다(작게 줄여도 누르기 쉽게). 없으면 null
  function switchNear(sx, sy) {
    var c = S.view.toCell(sx, sy), cx = Math.floor(c.x), cy = Math.floor(c.y), r = Math.max(0.5 * S.view.camera()[2], SWITCH_HIT_MIN_PX), best = null, bestD = r * r, dx, dy, pt, d;
    for (dy = -1; dy <= 1; dy++) {
      for (dx = -1; dx <= 1; dx++) {
        if (!S.game.switchAt(cx + dx, cy + dy)) { continue; }
        pt = S.view.toScreen(cx + dx + 0.5, cy + dy + 0.5); d = (pt.x - sx) * (pt.x - sx) + (pt.y - sy) * (pt.y - sy);
        if (d <= bestD) { bestD = d; best = { x: cx + dx, y: cy + dy }; }
      }
    }
    return best;
  }

  function onTap(g, tMs) {
    var t = S.tool === 'erase' ? -1 : trainAt(g.x, g.y), c, cx, cy, sw, st2, mvOk, mvTarget, prevEdit;
    if (S.menuDismissedOnDown) { S.menuDismissedOnDown = false; return; }
    if (S.moveTarget) {
      c = S.view.toCell(g.x, g.y); cx = Math.floor(c.x); cy = Math.floor(c.y);
      st2 = (S.game.structureAt && S.game.structureAt(cx, cy)) || null;
      if (st2 && st2.x === S.moveTarget.x && st2.y === S.moveTarget.y) {
        exitMoveMode(); TrainSound.play('tap'); return;
      }
      if (S.mis && TrainMissions.cellRule(S.mis.m, cx, cy) === 'blocked') {
        TrainSound.play('nope'); addMark(cx, cy, 'wait', MARK_WAIT_MS, tMs); return;
      }
      mvTarget = S.moveTarget;
      prevEdit = S.lastEditAt;
      mvOk = S.game.moveStructure ? S.game.moveStructure(mvTarget.x, mvTarget.y, cx, cy) : false;
      if (mvOk) {
        exitMoveMode();
        if (mvTarget.t === 'station' || mvTarget.t === 'grandStation') {
          TrainReact.react('station', 'tap', { x: cx + 0.5, y: cy + 0.5 }, tMs, 'st' + cx + ',' + cy);
        }
        processEvents(tMs);
        if (S.lastEditAt === prevEdit) { TrainSound.play('place'); if (S.sched) { S.sched.markTrack(); } }
      } else {
        TrainSound.play('nope'); addMark(cx, cy, 'wait', MARK_WAIT_MS, tMs);
      }
      return;
    }
    if (!S.hand && S.view.camera()[2] < MIN_DRAW_Z) { zoomInto(g.x, g.y); return; }
    if (t >= 0) { tapTrain(t, tMs); return; }
    c = S.view.toCell(g.x, g.y); cx = Math.floor(c.x); cy = Math.floor(c.y);   // toCell은 재사용 객체라 switchNear가 덮어쓰기 전에 정수로 꺼낸다
    if (S.hand) { TrainSound.play('tap'); return; }
    sw = S.tool !== 'erase' ? switchNear(g.x, g.y) : null;
    if (sw) { tapCell(sw.x, sw.y, tMs); } else { tapCell(cx, cy, tMs); }
  }

  function drawOn() { return !S.mis && !!TrainHud.config.drawMode; }   // 연필 모드(끌어 긋기)가 켜져 있는가. 꺼져 있으면 한 손가락 끌기는 모두 이동

  function strokeAt(sx, sy) { var c = S.view.toCell(sx, sy); return S.game.strokeTo(c.x, c.y); }

  function onDragStart(g) {
    var d = S.drag, c, hitEnd;
    S.menuDismissedOnDown = false;
    closeObjMenu();
    cancelLongPress();
    clearEndDrag();
    hitEnd = openEndNear(g.x0, g.y0);
    if (hitEnd) {
      S.view.touchStart();
      d.mode = 'endpoint';
      d.end = hitEnd;
      scene.endDrag = d;
      updateEndPreview(g.x, g.y);
      return;
    }
    if (S.hand || !drawOn()) { S.view.touchStart(); S.view.pan(g.x - g.x0, g.y - g.y0); d.mode = 'pan'; d.x = g.x; d.y = g.y; repositionTutorial(); return; }
    if (S.view.camera()[2] < MIN_DRAW_Z) { zoomInto(g.x0, g.y0); return; }
    c = S.view.toCell(g.x0, g.y0);
    S.strokeLays = 0;
    if (!S.game.strokeStart(c.x, c.y, S.tool === 'erase' ? 'erase' : 'draw')) { return; }
    S.view.touchStart(); d.mode = 'stroke';
    strokeAt(g.x, g.y);
  }

  function onDragMove(g) {
    var d = S.drag;
    if (d.mode === 'endpoint') { updateEndPreview(g.x, g.y); }
    else if (d.mode === 'stroke') { strokeAt(g.x, g.y); }
    else if (d.mode === 'pan') { S.view.pan(g.x - d.x, g.y - d.y); d.x = g.x; d.y = g.y; repositionTutorial(); }
  }

  function onDragEnd(g) {
    var d = S.drag, c, res, lastCell;
    if (d.mode === 'endpoint') {
      c = S.view.toCell(g.x, g.y);
      lastCell = d.preview && d.preview.cells && d.preview.cells.length ? d.preview.cells[d.preview.cells.length - 1] : null;
      res = S.game.commitPath(d.end, c.x, c.y, pathOpt());
      clearEndDrag();
      S.view.touchEnd(0, 0);
      if (res.committed) {
        labelNewStation();
        if (lastCell) { TrainReact.react('rail', 'tap', { x: lastCell.x + 0.5, y: lastCell.y + 0.5 }, nowMs(), 'rail' + lastCell.x + ',' + lastCell.y); }
        if (window.TrainTutorial) { TrainTutorial.notify('dragEnd', res); }
      }
      return;
    }
    if (d.mode === 'stroke') { strokeAt(g.x, g.y); S.game.strokeEnd(); S.view.touchEnd(0, 0); }
    else if (d.mode === 'pan') { S.view.touchEnd(g.vx, g.vy); }
    d.mode = 'none';
  }

  function onDragCancel() {
    var d = S.drag;
    if (d.mode === 'endpoint') { clearEndDrag(); S.view.touchEnd(0, 0); return; }
    if (d.mode === 'stroke') { S.game.strokeCancel(); S.view.touchEnd(0, 0); }
    else if (d.mode === 'pan') { S.view.touchEnd(0, 0); }
    d.mode = 'none';
  }

  function onTwoMove(g) {
    S.view.pan(g.dx, g.dy);
    if (g.scale && g.scale !== 1) { S.view.zoomAt(g.x, g.y, g.scale); }
    repositionTutorial();
  }

  var GESTURES = {      // 손짓 이름 -> 처리(표)
    tap: onTap, dragStart: onDragStart, dragMove: onDragMove, dragEnd: onDragEnd, dragCancel: onDragCancel,
    twoStart: function () { S.menuDismissedOnDown = false; closeObjMenu(); cancelLongPress(); S.view.touchStart(); }, twoMove: onTwoMove,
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
    clearEndDrag();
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
    clear: function () { if (!S.mis) { S.game.clear(); } },
    goTrain: function (a, t) { goTrain(t); }, goStation: goStation, viewAll: viewAll,
    hand: function () { S.hand = !S.hand; },
    draw: function () { chooseTool('draw'); }, erase: function () { chooseTool('erase'); },
    piece: function (a) { chooseTool('piece'); if (a) { S.piece = a; } },
    undo: function () { if (!S.game.undo()) { TrainHud.shake('undo'); } },
    redo: function () { if (!S.game.redo || !S.game.redo()) { TrainHud.shake('redo'); } },
    deco: function (a) { if (a) { chooseTool('piece'); S.piece = a; } },
    train: function (a) {
      var style = a === 'fast' ? 'express' : (a || 'steam');
      if (S.game.setTrainStyle) { S.game.setTrainStyle(style); }
      else { eachTrain(function (i) { S.game.setKind(i, a); }); }
      TrainSound.play('tap');
    },
    addTrain: function () {
      var curStyle = (S.game.trains[0] && S.game.trains[0].style) || 'steam';
      var idx = S.game.addTrain ? S.game.addTrain({ style: curStyle, run: !!S.game.running }) : -1;
      if (idx < 0) { TrainHud.shake('addTrain'); TrainSound.play('nope'); return; }
      TrainSound.play(WHISTLE[(S.game.trains[idx] && S.game.trains[idx].kind) || 'steam'] || 'whistle');
    },
    removeTrain: function () {
      if (!S.game.removeTrain || S.game.trainCount() <= 1 || !S.game.removeTrain()) {
        TrainHud.shake('removeTrain'); TrainSound.play('nope'); return;
      }
      TrainSound.play('pop');
    },
    speed: function () { S.fast = !S.fast; S.game.setSpeed(S.fast ? SPEED_FAST : SPEED_SLOW); },
    dir: function () { S.dir = -S.dir; eachTrain(function (i) { S.game.reverse(i); }); },
    horn: function () {
      var tr = S.game.trains[0], kind = tr ? tr.kind : 'steam', p = S.game.pose(0);
      TrainSound.play(WHISTLE[kind] || 'whistle');
      if (p) { TrainReact.react('train', 'tap', { x: p.x, y: p.y }, nowMs(), 'train0'); }
      if (window.TrainTutorial) { TrainTutorial.notify('horn'); }
    },
    follow: function () {
      var on = !S.view.isFollowing();
      if (on && !S.game.pose(0)) { TrainHud.shake('follow'); return; }
      S.view.setFollowing(on);
    },
    go: function () {
      toggleGo();
      if (S.game.running && window.TrainTutorial) { TrainTutorial.notify('go', { running: true }); }
    },
    quiz: openQuiz,
    tutorial: function () { if (window.TrainTutorial) { TrainTutorial.start(true); } }
  };

  function onCommand(name, arg) {
    var fn = COMMANDS[name];
    closeObjMenu(); exitMoveMode();
    if (fn && S.opened && !TrainQuizUi.isOpen()) { fn(arg, nowMs()); processEvents(nowMs()); syncHud(); wake(); }
  }

  function goHome(start) {     // start: 홈이 처음 보여줄 화면 'shelf' | 'newboard'(생략하면 첫 화면)
    var cb = S.onHome;
    close();
    if (cb) { cb(start); }
  }

  // ---- 프레임 ----
  function followTrain() {
    var p, ft = S.followTarget;
    if (!S.view.isFollowing()) { return false; }
    p = S.game.pose(0);
    if (!p) { return S.view.follow(null); }
    ft.x = p.x; ft.y = p.y; ft.hx = Math.cos(p.angle); ft.hy = Math.sin(p.angle);
    return S.view.follow(ft);
  }

  function fillTrains() {      // 그릴 기차 자료를 만든다(객체는 재사용)
    var i, j, k, rec, ps, car, p0, n = S.game.trainCount ? S.game.trainCount() : S.game.trains.length;
    sceneTrains.length = n;
    for (i = 0; i < n; i++) {
      rec = sceneTrains[i] || (sceneTrains[i] = { kind: 'steam', style: 'steam', state: 'idle', cars: [] });
      rec.kind = S.game.trains[i].kind;
      p0 = S.game.pose(i);
      rec.style = (p0 && p0.style) || S.game.trains[i].style || 'steam';
      rec.state = p0 ? p0.state : 'idle';
      ps = S.game.poses(i); k = 0;
      for (j = 0; j < ps.length; j++) {
        if (!ps[j].shown) { continue; }
        car = rec.cars[k] || (rec.cars[k] = { x: 0, y: 0, angle: 0, style: 'steam' });
        car.x = ps[j].x; car.y = ps[j].y; car.angle = ps[j].angle;
        car.style = ps[j].style || rec.style;
        k++;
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
    var dtMs, moved, viewMoved, more, busy, cam;
    S.rafId = 0;
    if (!S.opened || document.hidden) { return; }
    dtMs = Math.min(Math.max(tMs - S.lastMs, 0), MAX_DT_MS); S.lastMs = tMs;
    handle(S.input.tick(tMs), tMs);
    if (S.mis) { missionAutoStart(); }
    moved = S.game.update(dtMs / 1000);
    processEvents(tMs);
    if (!S.mis) { handleRiderEvents(S.riders.update(dtMs / 1000), tMs); }     // 미션에서는 손님이 저절로 생기지 않는다
    updateMarks(tMs);
    viewMoved = S.view.update(dtMs);
    viewMoved = followTrain() || viewMoved;
    if (window.TrainTutorial && TrainTutorial.isActive && TrainTutorial.isActive()) {
      cam = S.view.camera();
      if (viewMoved || S.view.isMoving() || cam[0] !== S.tutCamX || cam[1] !== S.tutCamY || cam[2] !== S.tutCamZ) {
        S.tutCamX = cam[0]; S.tutCamY = cam[1]; S.tutCamZ = cam[2];
        TrainTutorial.reposition();
      }
    }
    TrainReact.update(tMs);
    if (moved || viewMoved) { S.sched.markMinor(); }
    fillTrains();
    busy = TrainReact.busy();
    if (busy) { var act = TrainReact.active(); scene.xforms = act.xforms; scene.fx = act.fx; scene.bubbles = act.bubbles; }
    else { scene.xforms = null; scene.fx = null; scene.bubbles = null; }
    scene.showOpenEnds = canDragEnds();
    scene.selectedStruct = S.moveTarget || (S.objMenu ? S.objMenu.st : null);
    more = TrainDraw.frame(scene, S.view, tMs);
    syncChug(); syncHud();
    var hudBusy = S.input.activeCount() > 0;
    if (hudBusy !== S.lastHudBusy) {
      S.lastHudBusy = hudBusy;
      S.hudBusyObj.busy = hudBusy;
      TrainHud.setState(S.hudBusyObj);
    }
    if (S.game.running || tMs < S.riderAnimUntil || moved || viewMoved || more || busy || S.marks.length || S.view.isMoving() || S.drag.mode === 'endpoint' || S.moveTarget || S.objMenu) { S.idle = 0; }
    else { S.idle++; }
    if (S.idle < IDLE_FRAMES) { S.rafId = requestAnimationFrame(frame); }
  }

  function wake() {
    S.idle = 0;
    if (S.opened && !S.rafId && !document.hidden) { S.lastMs = nowMs(); S.rafId = requestAnimationFrame(frame); }
  }

  // ---- 판 위 표시(칸에 얹는 둥근 점/테두리). 카메라가 움직여도 칸을 따라간다 ----
  function addMark(x, y, kind, ms, tMs) {
    var el = document.createElement('div');
    el.className = 'pl-mark pl-' + kind;
    document.body.appendChild(el);
    if (kind === 'tap') { el.innerHTML = TrainMissionUi.fingerSvg(); }
    S.marks.push({ el: el, x: x, y: y, kind: kind, until: tMs + ms });
    wake();
  }

  function updateMarks(tMs) {
    var i, m, c, cam = S.view.camera(), z = cam[2], pt, d;
    for (i = S.marks.length - 1; i >= 0; i--) {
      m = S.marks[i];
      if (tMs > m.until) { m.el.parentNode.removeChild(m.el); S.marks.splice(i, 1); continue; }
      if (m.cx === cam[0] && m.cy === cam[1] && m.z === z) { continue; }
      m.cx = cam[0]; m.cy = cam[1]; m.z = z;
      d = m.kind === 'wait' ? Math.max(MARK_WAIT_MIN_PX, 0.3 * z) : 0.9 * z;
      pt = m.kind === 'wait' ? S.view.toScreen(m.x + 0.8, m.y + 0.2) : S.view.toScreen(m.x + 0.5, m.y + 0.5);
      c = m.el.style;
      c.width = d + 'px'; c.height = d + 'px'; c.left = (pt.x - d / 2) + 'px'; c.top = (pt.y - d / 2) + 'px';
    }
  }

  function clearMarks() {
    S.marks.forEach(function (m) { if (m.el.parentNode) { m.el.parentNode.removeChild(m.el); } });
    S.marks.length = 0;
  }

  // ---- 미션(SPEC 10-2). 규칙 판정은 TrainMissions, 그림은 TrainMissionUi가 맡고 여기서는 잇기만 한다 ----
  function labelNewStation() {      // 아이가 세운 역(6번)에 미션이 정한 그림표를 준다
    var ns = S.mis && S.mis.m.newStation, p;
    if (!ns) { return; }
    p = S.game.get(ns.x, ns.y);
    if (p && p.t === 'station' && p.i !== ns.i) { S.game.setStation(ns.x, ns.y, { i: ns.i }); }
  }

  function missionAutoStart() {     // go 칸이 모두 이어지면 기차가 저절로 출발(한 번)
    var M = S.mis, tr = M.m.tr;
    if (M.started || M.seenVer === S.game.version) { return; }
    M.seenVer = S.game.version;
    if (TrainMissions.ready(S.game, M.m) && S.game.startTrain(tr.x, tr.y, tr.from)) { M.started = true; }
  }

  function showMissionClear() {
    var M = S.mis, meta, misMap, firstClear, bonus, edu;
    if (!M || !S.opened) { return; }
    meta = S.store ? S.store.meta() : {};
    misMap = meta.mis || {};
    firstClear = !misMap[M.m.id];
    bonus = firstClear ? MISSION_FIRST_RAIL : MISSION_REPEAT_RAIL;
    edu = normalizePlayEdu(meta.edu);
    edu.rail = Math.min(EDU_RAIL_CAP, edu.rail + bonus);
    S.edu = edu;
    if (S.store) { S.store.setMeta({ edu: edu }); }
    TrainSound.play('win');
    setTimeout(function () { if (S.opened) { TrainSound.play('supplyDrop'); } }, 280);
    TrainMissionUi.showClear({
      mission: M.m,
      stars: TrainMissions.stars(M.m, { actions: M.actions, hints: M.hints }),
      railBonus: bonus,
      railTotal: edu.rail,
      firstClear: firstClear,
      onSave: M.cb.onSave, onNext: M.cb.onNext, onRetry: M.cb.onRetry, onList: M.cb.onList
    });
  }

  function missionStep(ev, riderEv) {      // 이벤트로 목표 판정과 동작 수 세기
    var M = S.mis, i, res, k;
    for (i = 0; i < ev.length; i++) {
      k = ev[i].kind;
      if (ev[i].type === 'edit' && (k === 'place' || k === 'turn' || k === 'path')) { M.actions++; }
    }
    if (M.cleared) { return; }
    res = M.run.handle(ev.concat(riderEv));
    TrainMissionUi.setGoals(res.goals);
    if (res.done) { M.cleared = true; M.timer = setTimeout(showMissionClear, MISSION_CLEAR_DELAY_MS); }
  }

  function missionHint() {          // 전구: 아직 안 맞는 정답 칸을 반짝이게
    var live = S.mis && !S.mis.cleared, h = live ? TrainMissions.hint(S.mis.m, S.game) : null;
    var sw = live ? TrainMissions.hintSwitch(S.mis.m, S.game, S.mis.run) : null;     // 분기를 톡해야 하면 그 칸에 손가락
    if (!h && !sw) { TrainSound.play('nope'); return; }
    S.mis.hints++;
    TrainSound.play('tap');
    if (h) { addMark(h.x, h.y, 'hint', MARK_HINT_MS, nowMs()); }
    if (sw) { addMark(sw.x, sw.y, 'tap', MARK_HINT_MS, nowMs()); }
  }

  function startMission(cfg) {
    var m = cfg.m, ex = { shape: 'square', w: m.w, h: m.h, t: 0 }, planned;
    S.extra = ex;
    S.game = TrainLogic.createGame({ w: m.w, h: m.h, shape: 'square' });
    S.game.load(TrainMissions.buildBoard(m));
    S.riders = TrainRiders.create(S.game, { seed: Date.now() % SEED_MOD });
    if (m.newStation && S.riders.setPlannedThemes) {
      planned = {};
      planned[m.newStation.x + ',' + m.newStation.y] = ((m.newStation.i || 0) % 4 + 4) % 4;
      S.riders.setPlannedThemes(planned);
    }
    S.riders.load(TrainMissions.riderState(m, S.game));
    if (S.riders.onDelivered) { S.riders.onDelivered(onRiderDelivered); }
    S.game.setBudget(null); S.game.takeEvents();
    S.edu = normalizePlayEdu(S.store.meta().edu); S.eduDirty = false;
    S.mis = { m: m, cb: cfg, run: TrainMissions.start(m), started: false, seenVer: -1, actions: 0, hints: 0, cleared: false, timer: 0 };
    scene.game = S.game; scene.riders = S.riders; S.cellsVer = -1;
    S.fast = false; S.game.setSpeed(SPEED_SLOW);
    S.view = makeView(S.big, null);
    TrainDraw.invalidate(); TrainReact.reset();
    var pcs = m.tools.pieces || [];
    S.piece = (pcs.indexOf('straight') >= 0 || pcs.indexOf('curve') >= 0) ? 'smart' : (pcs[0] || '');
    S.tool = 'piece';
    TrainHud.setState({
      mission: true, missionId: m.id, missionAge: TrainMissions.ageOf(m.id),
      canErase: m.tools.erase !== false, pieces: pcs.slice(), piece: S.piece, tool: 'piece'
    });
    TrainMissionUi.showGoals(m, S.mis.run.goals, document.body, missionHint, S.game);
  }

  function endMission() {
    if (!S.mis) { return; }
    clearTimeout(S.mis.timer);
    TrainMissionUi.hideGoals(); TrainMissionUi.close();
    S.mis = null; S.piece = 'smart';
    TrainHud.setState({ mission: false, missionId: 0, missionAge: 0, canErase: true, pieces: TrainHud.defaultPieces(), piece: S.piece });
  }

  // ---- 열고 닫기 ----
  function initOnce() {
    if (S.hudReady) { return; }
    canvas = $('stage');
    TrainDraw.init(canvas);
    if (TrainDraw.onReady) { TrainDraw.onReady(function () { if (S.opened) { wake(); } }); }
    S.input = TrainInput.create({
      viewW: window.innerWidth, viewH: window.innerHeight,
      dragIsTiny: function () { return S.drag.mode === 'endpoint' || S.strokeLays <= 1; },
      secondAnytime: function () { return S.hand || !drawOn() || S.drag.mode === 'endpoint'; }
    });
    S.input.attach(canvas, function (list) { handle(list, nowMs()); });
    canvas.addEventListener('pointerdown', function (e) {
      var lay;
      S.lp.pointers[e.pointerId] = true;
      S.lp.count = countLpPointers();
      if (S.objMenu) { S.menuDismissedOnDown = true; closeObjMenu(); }
      else { S.menuDismissedOnDown = false; }
      if (S.lp.count > 1 || S.moveTarget || !S.opened || TrainQuizUi.isOpen()) {
        cancelLongPress(); return;
      }
      if ((e.width !== undefined && e.width >= PALM_WIDTH_PX) || (e.height !== undefined && e.height >= PALM_WIDTH_PX)) {
        cancelLongPress(); return;
      }
      lay = TrainHud.layout(S.w, S.h);
      if (e.clientX < lay.edgeX || e.clientX > S.w - lay.edgeX || e.clientY < lay.edgeY || e.clientY > S.h - lay.edgeY) {
        cancelLongPress(); return;
      }
      cancelLongPress();
      S.lp.id = e.pointerId; S.lp.x = e.clientX; S.lp.y = e.clientY;
      S.lp.timer = setTimeout(onLongPressFire, LONG_PRESS_MS);
    });
    canvas.addEventListener('pointermove', function (e) {
      var dx, dy;
      if (S.lp.timer && S.lp.id === e.pointerId) {
        dx = e.clientX - S.lp.x; dy = e.clientY - S.lp.y;
        if (dx * dx + dy * dy >= LONG_MOVE_PX * LONG_MOVE_PX) { cancelLongPress(); }
      }
    });
    canvas.addEventListener('pointerup', function (e) {
      delete S.lp.pointers[e.pointerId];
      S.lp.count = countLpPointers();
      if (S.lp.id === e.pointerId) { cancelLongPress(); }
    });
    canvas.addEventListener('pointercancel', function (e) {
      delete S.lp.pointers[e.pointerId];
      S.lp.count = countLpPointers();
      if (S.lp.id === e.pointerId) { cancelLongPress(); }
    });
    TrainHud.init($('hudRoot'), onCommand);
    if (window.TrainTutorial && TrainTutorial.init) {
      TrainTutorial.init({
        getGame: function () { return S.game; },
        getView: function () { return S.view; },
        getExtra: function () { return S.extra; },
        isMission: function () { return !!S.mis; },
        isOpen: function () { return S.opened; },
        onWake: wake,
        onStartTrain: function () {
          if (S.game && !S.game.running) { toggleGo(); syncHud(); wake(); }
        },
        onStopTrain: function () {
          if (S.game && S.game.running) { S.game.stopTrain(); syncHud(); wake(); }
        },
        onSelectSmart: function () {
          chooseTool('piece');
          S.piece = 'smart';
          syncHud();
        }
      });
    }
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
    if (S.riders.onDelivered) { S.riders.onDelivered(onRiderDelivered); }
    S.edu = normalizePlayEdu(S.store.meta().edu); S.eduDirty = false;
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
    var parts = opt.mission ? null : loadParts(work);
    var skipTut = /[?&]notut=1(&|$)/.test((window.location && window.location.search) || '');
    initOnce();
    if (S.tutTimer) { clearTimeout(S.tutTimer); S.tutTimer = 0; }
    if (window.TrainTutorial) { TrainTutorial.stop(); }
    endMission(); clearMarks(); closeObjMenu(); exitMoveMode(); cancelLongPress(); S.lp.pointers = {}; S.lp.count = 0; S.menuDismissedOnDown = false;
    S.store = opt.store; S.slot = opt.slot; S.onHome = opt.onHome || null;
    S.tool = drawOn() ? 'draw' : 'piece'; S.piece = 'smart'; S.hand = false; S.dir = 1; S.chugOn = false; clearEndDrag(); S.stationIdx = -1;   // 도구 상태는 저장하지 않으니 옛 선 긋기 상태가 와도 스마트 조각 놓기로 시작
    S.riderAnimUntil = 0;
    if (opt.mission) { startMission(opt.mission); } else { applyParts(parts, !!opt.fresh); }
    S.soundBits = TrainSound.mode();
    S.sched = TrainStore.scheduler({ save: saveNow, busy: function () { return S.game.stroking(); }, now: nowMs });
    S.opened = true;
    S.hudState.running = null; S.hudState.canUndo = null; S.hudState.canRedo = null; S.hudState.train = ''; S.hudState.trainCount = 0; S.lastHudBusy = false;
    showBudget();
    TrainHud.setState({
      sound: S.soundBits, speed: S.fast ? 'fast' : 'slow', dir: 1,
      train: (S.game.trains[0] && S.game.trains[0].style) || 'steam',
      trainCount: S.game.trainCount ? S.game.trainCount() : S.game.trains.length,
      warn: S.store.failed(), following: false, busy: false, piece: S.piece
    });
    quietHud();
    resize();
    if (opt.mission) { S.view.fit(0, 0, opt.mission.m.w - 1, opt.mission.m.h - 1); } else if (!parts.cam) { viewAll(); }
    syncHud();
    S.pollId = setInterval(function () { if (S.opened) { S.sched.tick(nowMs()); } }, SAVE_POLL_MS);
    wake();
    if (!opt.mission && !skipTut && window.TrainTutorial && !TrainTutorial.isSeen()) {
      S.tutTimer = setTimeout(function () {
        S.tutTimer = 0;
        if (S.opened && !S.mis && window.TrainTutorial && !TrainQuizUi.isOpen() &&
            !(window.TrainHome && TrainHome.isOpen && TrainHome.isOpen()) &&
            !(window.TrainMissionUi && TrainMissionUi.isOpen && TrainMissionUi.isOpen())) {
          TrainTutorial.start(false);
        }
      }, TUTORIAL_AUTO_MS);
    }
  }

  function pause() {
    if (!S.opened) { return; }
    TrainQuizUi.close();
    closeObjMenu(); exitMoveMode(); cancelLongPress(); S.lp.pointers = {}; S.lp.count = 0;
    if (S.game.stroking()) { S.game.strokeEnd(); S.sched.markTrack(); }
    clearEndDrag(); S.input.cancelAll();
    S.sched.flush();
  }

  function close() {
    if (!S.opened) { return; }
    if (S.tutTimer) { clearTimeout(S.tutTimer); S.tutTimer = 0; }
    if (window.TrainTutorial) { TrainTutorial.stop(); }
    pause();
    S.opened = false;
    if (S.chugOn) { TrainSound.chug(0); S.chugOn = false; }
    clearInterval(S.pollId); S.pollId = 0;
    if (S.rafId) { cancelAnimationFrame(S.rafId); S.rafId = 0; }
    endMission(); clearMarks(); closeObjMenu(); exitMoveMode(); cancelLongPress(); S.lp.pointers = {}; S.lp.count = 0; S.menuDismissedOnDown = false;
  }

  window.TrainPlay = {
    open: open, close: close, pause: pause, resume: function () { if (S.opened) { wake(); } },
    get game() { return S.game; }, get view() { return S.view; }, get riders() { return S.riders; }, get mission() { return S.mis; }
  };
})();
