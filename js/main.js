/* 앱 시작과 화면 전환(TrainApp): 첫 화면(home) <-> 놀이(play). 저장소 열기, 소리 첫 터치, 숨김/닫힘 처리.
   전역: window.TrainApp  공개: goHome()  store(시험용)
   의존: TrainStore, TrainBoards, TrainHome, TrainPlay, TrainSound, TrainMissions, TrainMissionUi
   미션: 첫 화면 미션 버튼 -> 목록(TrainMissionUi.open) -> 미션 놀이(TrainPlay.open의 mission). 별은 meta.mis {번호: 별}에 큰 값만 남긴다(6살 1~12, 8살 101~112).
   저장 칸 읽기 결과가 ok가 아니면(깨짐, 새 버전) 열지 않고 첫 화면에 남는다. 빈 칸이면 8자 판으로 새로 만든다. */
(function () {
  'use strict';

  var DEFAULT_BOARD = 'eight';
  var store = null;
  var missionAge = 6;     // 목록에서 마지막으로 고른 나이 탭(6 또는 8)

  function openStorage() {
    try { return window.localStorage; } catch (e) { return null; }
  }

  // 판 자료(boards.js) -> 저장 칸에 쓸 작품
  function boardWork(id) {
    var b = TrainBoards.get(id);
    if (!b) { return null; }
    return TrainStore.pack({
      logic: b,
      riders: { q: b.st.map(function (s) { return s.q || []; }), c: b.st.map(function (s) { return s.c || 0; }), on: b.tr.map(function () { return []; }) },
      cam: b.cam, extra: { shape: 'square', w: b.w, h: b.h, deco: b.deco, gap: b.gap, t: Date.now() }
    });
  }

  function enterPlay(n, work, fresh) {     // fresh: 판 자료로 처음 만든 작품(칸이 fixed, 처음 손님)
    store.setMeta({ cur: n });
    TrainHome.close();
    TrainPlay.open(work, { store: store, slot: n, onHome: goHome, fresh: !!fresh });
  }

  function openSlot(n) {
    var r = store.read(n), work;
    if (r.state === 'ok') { enterPlay(n, r.work); return; }
    if (r.state !== 'empty') { return; }
    work = boardWork(DEFAULT_BOARD);
    store.write(n, work);
    enterPlay(n, work, true);
  }

  function newBoard(n, boardId) {
    var work = boardWork(boardId);
    if (!work) { return; }
    store.write(n, work);
    enterPlay(n, work, true);
  }

  // ---- 미션 ----
  function saveStars(id, stars) {
    var mis = store.meta().mis || {}, one = {};
    if ((mis[id] || 0) >= stars) { return; }
    one[id] = stars;
    store.setMeta({ mis: one });
  }

  function openMissionList() {
    TrainPlay.close();
    TrainHome.close();
    TrainMissionUi.open({ age: missionAge, progress: store.meta().mis || {}, onChoose: startMission, onHome: goHome,
      onAge: function (age) { missionAge = age; } });
  }

  function startMission(id) {
    var m = TrainMissions.get(id), next = TrainMissions.get(id + 1) ? id + 1 : 0;
    if (!m) { return; }
    missionAge = TrainMissions.ageOf(id);
    TrainPlay.close();
    TrainMissionUi.close();
    TrainPlay.open(null, { store: store, slot: store.meta().cur, onHome: openMissionList, mission: {
      m: m, onSave: saveStars, onNext: function () { if (next) { startMission(next); } else { openMissionList(); } },
      onRetry: function () { startMission(id); }, onList: openMissionList
    } });
  }

  function onChoose(a) {
    if (a.kind === 'missions') { openMissionList(); }
    else if (a.kind === 'open') { openSlot(a.n); }
    else if (a.kind === 'new') { newBoard(a.n, a.boardId); }
  }

  function goHome(start) {     // start: 'shelf' | 'newboard' | 생략(첫 화면)
    TrainPlay.close();
    TrainMissionUi.close();
    TrainHome.open(store, onChoose, { missions: true, start: typeof start === 'string' ? start : '' });
  }

  function askPersist() {     // 처음 한 번만 부른다. 거절돼도 계속한다
    var seen = store.meta().seen;
    if (seen.persist || !navigator.storage || !navigator.storage.persist) { return; }
    seen.persist = 1;
    store.setMeta({ seen: seen });
    try { navigator.storage.persist(); } catch (e) { /* 무시 */ }
  }

  function bindLifecycle() {
    // 소리는 첫 터치 뒤에 시작한다
    document.addEventListener('pointerdown', function () { TrainSound.unlock(); }, true);
    document.addEventListener('visibilitychange', function () {
      if (document.hidden) { TrainPlay.pause(); TrainSound.suspend(); }
      else { TrainSound.resume(); TrainPlay.resume(); }
    });
    window.addEventListener('pagehide', function () { TrainPlay.pause(); });
    window.addEventListener('blur', function () { TrainPlay.pause(); });
  }

  store = TrainStore.open(openStorage());
  window.TrainApp = { goHome: goHome, store: store };
  TrainSound.setMode(store.meta().snd);
  askPersist();
  bindLifecycle();
  goHome();
})();
