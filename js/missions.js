/* 미션 자료 표(6살 12개 id 1~12, 8살 12개 id 101~112)와 목표 판정, 정답 검사(SPEC 10-2, 10-3, docs/MISSIONS.md). DOM을 쓰지 않는다.
   전역: window.TrainMissions (Node는 require). 의존: TrainRiders(js/riders.js, check에서만 씀). 호출은 TrainLogic game 공개 함수로만 한다.
   단위: 칸 좌표는 미션 판의 왼쪽 위 (0,0), x 오른쪽, y 아래(64를 더하지 않음). 시간은 초. 변 번호 0 위 1 오른쪽 2 아래 3 왼쪽.

   미션 자료 형식 (MISSIONS 표의 한 줄, 아래 get/list는 깊은 복사를 돌려준다)
     id, name(개발용), w, h
     fixed   처음부터 놓인 고정 선로 [x,y,종류,r, ...] (종류 0 직 1 곡 2 역 3 굴 4 교(+분기, 3상태), 회전 수 r). 지우기와 바꾸기 안 됨
     turn    톡 하면 시계 방향 90도 돌기만 하는 조각(같은 형식). 처음 r을 적고 맞는 r은 solution에 적는다
     blocked [[x,y],...] 놓을 수 없는 칸(연못). 없으면 []
     st      역 [{x, y, i 그림표(0 사과 1 곰 2 별), q: [{k 'p'|'c', l 그림 번호, to [x,y]}]}], tr 기차 {x, y, from 들어오는 변}
     tools   {pieces: 쓸 수 있는 조각 이름 [straight, curve, station, tunnel, cross], draw: 긋기 켜짐, erase: 지우개 보임}
             (연필 모드는 비활성이라 draw는 "긋기 조각을 카드로 고르는 방식"이 켜졌다는 뜻. 개수 제한 없음)
     go      [[x,y],...] 이 칸들이 한 덩어리로 이어지면 기차가 저절로 출발(ready)
     goals   [{k:'visit', at:[x,y], i}, {k:'deliver', who:{k,l}, at, i}, {k:'pass', at}, {k:'loop'}]  i는 역 그림표(그림용)
     sw      (8살) 처음 분기(+) 상태 [[x,y,0|1|2],...](0 크로스, 1 좌상-우하, 2 좌하-우상).  solSw 정답 분기 상태.  plan 달리는 중 분기 톡 순서 [{after 목표 번호, delay 초, tap [x,y]}] (그 목표가 이루어지고 delay초 뒤 톡. 기차가 분기를 지나간 뒤에 눌러야 해서)
     solution 정답 [x,y,종류,r, ...]. alts 다른 정답 목록. newStation {x,y,i}: 아이가 세우는 역의 그림표(6번)
     hint    힌트 그림 종류(UI가 해석): 'drag' 'bend' 'ring' 'rider' 'pond' 'station' 'turn' 'tunnel' 'stops' 'cross' 'two'. par 별 3개 기준 동작 수

   공개 함수
     ordered(age)              age 6(기본) 또는 8의 미션 12개(기차 학교 학습 순서 order 오름차순) 깊은 복사
     chapters(age)             기차 학교 챕터 1..4 묶음 [{chapter, badge, missions:[...]}] 깊은 복사
     list(age)                 age 6(기본) 또는 8의 미션 12개(번호순) 깊은 복사.  get(id) → 미션 또는 null(전체에서 찾음).  count(age)
     ageOf(id)                 → 6 또는 8
     buildBoard(mission)       → TrainLogic.load에 넣는 {p, fx, st, sw, tr}(고정+돌리기 조각, 역, 기차)
     riderState(mission, game) → riders.load에 넣는 {q, on, c}(game.stations() 순서에 맞춤). 역이 아직 없으면 그 손님은 버려짐
     filterEvents(events)      → riders.handle 앞에서 depart를 뺀 이벤트(미션에서는 손님이 저절로 생기지 않게)
     ready(game, mission)      → go 칸이 모두 이어졌으면 true(그때 game.startTrain(tr.x, tr.y, tr.from))
     start(mission) → run      run.handle(events) → {done, goals:[bool]}(game 이벤트와 riders 이벤트를 함께 넣는다), run.goals, run.done
     hint(mission, game)       → {x, y, kind 종류 번호, r, turn} 아직 맞지 않은 정답의 첫 칸, 다 맞으면 null
     hintSwitch(mission, game, run?) → {x, y} 현재 시점(run.goals 또는 !game.running)에서 목표와 다른 첫 분기 칸, 없으면 null
     cellRule(mission, x, y)   → 'fixed' | 'turn' | 'blocked' | null
     stars(mission, {actions 놓거나 돌린 횟수, hints 힌트 본 횟수}) → 1~3(완료했을 때)
     check(game, mission)      → 풀렸는지. 기차를 출발시켜 최대 180초 모의 주행(game은 새로 load한 것, 안에서 바뀜)
     validate(mission)         → 자료 오류 문자열 목록(고정과 정답 겹침, 막힌 칸 위 정답 등)
   상태: 없음(run 객체만 가진다) */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) { module.exports = factory(require('./riders.js')); }
  else { root.TrainMissions = factory(root.TrainRiders); }
})(this, function (TrainRiders) {
  'use strict';

  // ---- 기준값 ----
  var SIM_LIMIT_S = 180;       // 정답 검사 모의 시간(SPEC 10-2)
  var SIM_STEP_S = 0.05;
  var SWITCH_STATES = 3;       // + 분기 상태 수(logic.js와 같다)
  var STAR2_SLACK = 3;         // 별 3개: 동작 수가 par + 이만큼 안
  var KIND_NO = { s: 0, c: 1, S: 2, T: 3, X: 4 };
  var KIND_TYPE = ['straight', 'curve', 'station', 'tunnel', 'cross'];
  var PERIOD = { 0: 2, 1: 4, 2: 2, 3: 2, 4: 1 };
  var AGE8_FIRST_ID = 101;     // 8살 미션 번호는 101부터(별 저장 meta.mis에서 6살과 겹치지 않게)   // 종류별로 같은 모양이 되풀이되는 회전 수(직선 r 0과 2는 같다)

  // 'x,y,s0 x,y,c2 ...' → [x,y,종류,r,...]. 왜: 손으로 숫자 4개씩 쓰면 틀리기 쉽다
  function P(text) {
    var out = [], kind;
    text.split(/\s+/).forEach(function (tok) {
      var a;
      if (!tok) { return; }
      a = tok.split(',');
      kind = a[2].charAt(0);
      out.push(+a[0], +a[1], KIND_NO[kind], +a[2].slice(kind.length));
    });
    return out;
  }
  var TOOLS_LINE = { pieces: ['straight', 'curve'], draw: true, erase: true };
  var TOOLS_LINE_MU = { pieces: ['straight', 'curve', 'mu'], draw: true, erase: true };
  var TOOLS_ALL = { pieces: ['straight', 'curve', 'tunnel', 'cross'], draw: true, erase: true };
  var VALID_BADGES = ['connect', 'curve', 'station', 'avoid', 'music', 'switch', 'loop', 'budget'];
  var CHAPTER_META = {
    6: { 1: 'connect', 2: 'station', 3: 'music', 4: 'switch' },
    8: { 1: 'station', 2: 'switch', 3: 'avoid', 4: 'loop' }
  };

  /* 미션 표. 새 미션은 한 줄(객체) 더하면 된다. 8살 미션은 sw(분기)를 더 가진다(묶음 O).
     chapter(1..4), order(1..12), badge는 기차 학교 로드용이며 id/별 저장(meta.mis)은 100% 보존한다. */
  var MISSIONS = [
    { id: 1, name: '빈 두 칸', chapter: 1, order: 1, badge: 'connect', w: 7, h: 3, fixed: P('0,1,S0 1,1,s0 2,1,s0 5,1,s0 6,1,S0'), turn: [], blocked: [],
      st: [{ x: 0, y: 1, i: 0, q: [] }, { x: 6, y: 1, i: 2, q: [] }], tr: { x: 1, y: 1, from: 3 },
      tools: TOOLS_LINE, go: [[0, 1], [6, 1]], goals: [{ k: 'visit', at: [6, 1], i: 2 }],
      solution: P('3,1,s0 4,1,s0'), alts: [], par: 2, hint: 'drag' },
    { id: 2, name: '모퉁이', chapter: 1, order: 2, badge: 'curve', w: 6, h: 4, fixed: P('0,1,S0 1,1,s0 4,3,S1'), turn: [], blocked: [],
      st: [{ x: 0, y: 1, i: 0, q: [] }, { x: 4, y: 3, i: 2, q: [] }], tr: { x: 1, y: 1, from: 3 },
      tools: TOOLS_LINE, go: [[0, 1], [4, 3]], goals: [{ k: 'visit', at: [4, 3], i: 2 }],
      solution: P('2,1,s0 3,1,s0 4,1,c2 4,2,s1'), alts: [], hint: 'bend' },
    { id: 3, name: '고리 닫기', chapter: 1, order: 3, badge: 'loop', w: 7, h: 4, fixed: P('1,0,c1 2,0,s0 3,0,s0 4,0,s0 1,1,s1 1,2,s1 1,3,c0 2,3,s0 3,3,S0 4,3,s0'), turn: [], blocked: [],
      st: [{ x: 3, y: 3, i: 0, q: [] }], tr: { x: 2, y: 0, from: 3 },
      tools: TOOLS_LINE, go: [[2, 0], [5, 0], [5, 1], [5, 2], [5, 3]], goals: [{ k: 'loop' }],
      solution: P('5,0,c2 5,1,s1 5,2,s1 5,3,c3'), alts: [], hint: 'ring' },
    { id: 4, name: '첫 손님', chapter: 2, order: 4, badge: 'station', w: 8, h: 4, fixed: P('0,3,s0 1,3,S0 6,1,S0 7,1,s0'), turn: [], blocked: [],
      st: [{ x: 1, y: 3, i: 0, q: [{ k: 'p', l: 0, to: [6, 1] }] }, { x: 6, y: 1, i: 1, q: [] }], tr: { x: 0, y: 3, from: 3 },
      tools: TOOLS_LINE, go: [[1, 3], [6, 1]], goals: [{ k: 'deliver', who: { k: 'p', l: 0 }, at: [6, 1], i: 1 }],
      solution: P('2,3,s0 3,3,c3 3,2,s1 3,1,c1 4,1,s0 5,1,s0'), alts: [], hint: 'rider' },
    { id: 5, name: '연못 돌아가기', chapter: 2, order: 6, badge: 'avoid', w: 8, h: 5, fixed: P('0,2,S0 1,2,s0 6,2,s0 7,2,S0'), turn: [],
      blocked: [[3, 1], [4, 1], [3, 2], [4, 2], [3, 3], [4, 3]],
      st: [{ x: 0, y: 2, i: 0, q: [] }, { x: 7, y: 2, i: 2, q: [] }], tr: { x: 1, y: 2, from: 3 },
      tools: TOOLS_LINE, go: [[0, 2], [7, 2]], goals: [{ k: 'visit', at: [7, 2], i: 2 }],
      solution: P('2,2,c3 2,1,s1 2,0,c1 3,0,s0 4,0,s0 5,0,c2 5,1,s1 5,2,c0'),
      alts: [P('2,2,c2 2,3,s1 2,4,c0 3,4,s0 4,4,s0 5,4,c3 5,3,s1 5,2,c1')], hint: 'pond' },
    { id: 6, name: '역 세우기', chapter: 2, order: 5, badge: 'station', w: 8, h: 4, turn: [], blocked: [],
      fixed: P('1,0,c1 2,0,s0 3,0,s0 4,0,s0 5,0,s0 6,0,c2 1,1,S1 1,2,s1 1,3,c0 6,1,s1 6,2,s1 6,3,c3 2,3,s0 3,3,s0 5,3,s0'),
      st: [{ x: 1, y: 1, i: 0, q: [{ k: 'p', l: 0, to: [4, 3] }] }], tr: { x: 3, y: 3, from: 1 },
      tools: { pieces: ['station'], draw: false, erase: true }, go: [[1, 1], [4, 3]],
      goals: [{ k: 'deliver', who: { k: 'p', l: 0 }, at: [4, 3], i: 1 }],
      solution: P('4,3,S0'), alts: [], newStation: { x: 4, y: 3, i: 1 }, hint: 'station' },
    { id: 7, name: '돌려 맞추기', chapter: 3, order: 7, badge: 'curve', w: 7, h: 5, fixed: P('0,1,S0 1,1,s0 2,2,s1 3,3,s0 4,3,s0 5,0,s1 5,1,S1 5,2,s1'),
      turn: P('2,1,c1 2,3,c2 5,3,c0'), blocked: [],
      st: [{ x: 0, y: 1, i: 0, q: [] }, { x: 5, y: 1, i: 2, q: [] }], tr: { x: 1, y: 1, from: 3 },
      tools: { pieces: [], draw: false, erase: false }, go: [[0, 1], [5, 1]], goals: [{ k: 'visit', at: [5, 1], i: 2 }],
      solution: P('2,1,c2 2,3,c0 5,3,c3'), alts: [], par: 6, hint: 'turn' },
    { id: 8, name: '굴 지나기', chapter: 3, order: 8, badge: 'music', w: 9, h: 5, fixed: P('0,3,S0 1,3,s0 3,1,T0 5,3,T0 7,1,s0 8,1,S0'), turn: [], blocked: [],
      st: [{ x: 0, y: 3, i: 0, q: [] }, { x: 8, y: 1, i: 2, q: [] }], tr: { x: 1, y: 3, from: 3 },
      tools: TOOLS_LINE_MU, go: [[0, 3], [8, 1]],
      goals: [{ k: 'pass', at: [3, 1] }, { k: 'pass', at: [5, 3] }, { k: 'visit', at: [8, 1], i: 2 }],
      solution: P('2,3,c3 2,2,s1 2,1,c1 4,1,c2 4,2,s1 4,3,c0 6,3,c3 6,2,s1 6,1,c1'), alts: [], hint: 'tunnel' },
    { id: 9, name: '세 역', chapter: 3, order: 9, badge: 'music', w: 9, h: 5, fixed: P('0,3,S0 4,1,S0 8,4,S0'), turn: [], blocked: [],
      st: [{ x: 0, y: 3, i: 0, q: [] }, { x: 4, y: 1, i: 1, q: [] }, { x: 8, y: 4, i: 2, q: [] }], tr: { x: 0, y: 3, from: 3 },
      tools: TOOLS_LINE_MU, go: [[0, 3], [4, 1], [8, 4]],
      goals: [{ k: 'visit', at: [4, 1], i: 1 }, { k: 'visit', at: [8, 4], i: 2 }],
      solution: P('1,3,s0 2,3,c3 2,2,s1 2,1,c1 3,1,s0 5,1,s0 6,1,c2 6,2,s1 6,3,s1 6,4,c0 7,4,s0'), alts: [], hint: 'stops' },
    { id: 10, name: '열십자', chapter: 4, order: 10, badge: 'switch', w: 9, h: 6, turn: [], blocked: [],
      fixed: P('0,3,S0 1,3,s0 2,3,s0 3,3,s0 5,3,s0 6,3,s0 5,0,s0 6,0,s0 7,0,c2 7,1,s1 7,2,S1 7,3,c3 4,5,S1'),
      st: [{ x: 0, y: 3, i: 0, q: [] }, { x: 7, y: 2, i: 1, q: [] }, { x: 4, y: 5, i: 2, q: [] }], tr: { x: 1, y: 3, from: 3 },
      tools: TOOLS_ALL, go: [[0, 3], [7, 2], [4, 5]],
      goals: [{ k: 'visit', at: [7, 2], i: 1 }, { k: 'visit', at: [4, 5], i: 2 }],
      solution: P('4,3,X0 4,0,c1 4,1,s1 4,2,s1 4,4,s1'), alts: [], hint: 'cross' },
    { id: 11, name: '손님과 짐', chapter: 4, order: 11, badge: 'budget', w: 10, h: 6, fixed: P('0,4,s0 1,4,S0 5,1,S0 9,5,S0'), turn: [], blocked: [],
      st: [{ x: 1, y: 4, i: 0, q: [{ k: 'p', l: 0, to: [5, 1] }, { k: 'c', l: 4, to: [9, 5] }] },
        { x: 5, y: 1, i: 1, q: [] }, { x: 9, y: 5, i: 2, q: [] }], tr: { x: 0, y: 4, from: 3 },
      tools: TOOLS_ALL, go: [[1, 4], [5, 1], [9, 5]],
      goals: [{ k: 'deliver', who: { k: 'p', l: 0 }, at: [5, 1], i: 1 }, { k: 'deliver', who: { k: 'c', l: 4 }, at: [9, 5], i: 2 }],
      solution: P('2,4,s0 3,4,c3 3,3,s1 3,2,s1 3,1,c1 4,1,s0 6,1,s0 7,1,c2 7,2,s1 7,3,s1 7,4,s1 7,5,c0 8,5,s0'), alts: [], hint: 'two' },
    { id: 12, name: '8자 만들기', chapter: 4, order: 12, badge: 'loop', w: 10, h: 6, turn: [], blocked: [],
      fixed: P('0,3,c1 1,3,s0 0,4,s1 0,5,c0 1,5,S0 2,5,s0 5,0,s0 6,0,s0 7,0,s0 8,0,c2 8,1,S1 8,2,s1 8,3,c3'),
      st: [{ x: 1, y: 5, i: 0, q: [{ k: 'p', l: 0, to: [8, 1] }] }, { x: 8, y: 1, i: 1, q: [{ k: 'p', l: 2, to: [1, 5] }] }],
      tr: { x: 2, y: 5, from: 1 },
      tools: TOOLS_ALL, go: [[1, 5], [8, 1]],
      goals: [{ k: 'deliver', who: { k: 'p', l: 0 }, at: [8, 1], i: 1 }, { k: 'deliver', who: { k: 'p', l: 2 }, at: [1, 5], i: 0 },
        { k: 'loop' }],
      solution: P('2,3,s0 3,3,s0 4,3,X0 5,3,s0 6,3,s0 7,3,s0 4,0,c1 4,1,s1 4,2,s1 4,4,s1 4,5,c3 3,5,s0'), alts: [], hint: 'ring' },
    // ---- 8살 12개(id 101~112). 분기(+, 3상태)는 고정 칸이지만 톡하면 크로스→좌상-우하→좌하-우상 순서로 전환된다 ----
    { id: 101, name: '두 손님', chapter: 1, order: 1, badge: 'connect', w: 8, h: 4, fixed: P('0,0,s0 1,0,S0 2,0,s0 5,1,S1 7,2,S0'),
      turn: P(''), blocked: [],
      st: [{ x: 1, y: 0, i: 0, q: [{k: 'p', l: 0, to: [5, 1]}, {k: 'c', l: 4, to: [7, 2]}] }, { x: 5, y: 1, i: 1, q: [] }, { x: 7, y: 2, i: 2, q: [] }], tr: { x: 0, y: 0, from: 3 },
      tools: TOOLS_LINE, go: [[1, 0], [5, 1], [7, 2]],
      goals: [{k: 'deliver', who: {k: 'p', l: 0}, at: [5, 1], i: 1}, {k: 'deliver', who: {k: 'c', l: 4}, at: [7, 2], i: 2}],
      solution: P('3,0,s0 4,0,s0 5,0,c2 5,2,c0 6,2,s0'), alts: [], hint: 'rider' },
    { id: 102, name: '마중 나가기', chapter: 1, order: 2, badge: 'station', w: 9, h: 5, fixed: P('0,4,s0 1,4,S0 2,4,s0 4,2,S1 7,1,S0 8,1,s0'),
      turn: P(''), blocked: [],
      st: [{ x: 1, y: 4, i: 0, q: [{k: 'p', l: 0, to: [4, 2]}] }, { x: 4, y: 2, i: 1, q: [{k: 'p', l: 2, to: [7, 1]}] }, { x: 7, y: 1, i: 2, q: [] }], tr: { x: 0, y: 4, from: 3 },
      tools: TOOLS_LINE, go: [[1, 4], [4, 2], [7, 1]],
      goals: [{k: 'deliver', who: {k: 'p', l: 0}, at: [4, 2], i: 1}, {k: 'deliver', who: {k: 'p', l: 2}, at: [7, 1], i: 2}],
      solution: P('3,4,s0 4,4,c3 4,3,s1 4,1,c1 5,1,s0 6,1,s0'), alts: [], hint: 'stops' },
    { id: 103, name: '세 역 배달', chapter: 1, order: 3, badge: 'budget', w: 9, h: 5, fixed: P('0,0,s0 1,0,S0 4,0,S0 5,0,s0 5,2,S0 4,2,s0 3,2,s0 2,2,s0'),
      turn: P(''), blocked: [],
      st: [{ x: 1, y: 0, i: 0, q: [{k: 'p', l: 0, to: [4, 0]}, {k: 'c', l: 4, to: [5, 2]}] }, { x: 4, y: 0, i: 1, q: [{k: 'p', l: 2, to: [5, 2]}] }, { x: 5, y: 2, i: 2, q: [] }], tr: { x: 0, y: 0, from: 3 },
      tools: TOOLS_LINE, go: [[1, 0], [4, 0], [5, 2]],
      goals: [{k: 'deliver', who: {k: 'p', l: 0}, at: [4, 0], i: 1}, {k: 'deliver', who: {k: 'p', l: 2}, at: [5, 2], i: 2}, {k: 'deliver', who: {k: 'c', l: 4}, at: [5, 2], i: 2}],
      solution: P('2,0,s0 3,0,s0 6,0,s0 7,0,c2 7,1,s1 7,2,c3 6,2,s0'), alts: [], hint: 'stops' },
    { id: 104, name: '갈림길', chapter: 2, order: 4, badge: 'switch', w: 8, h: 5, fixed: P('0,2,s0 1,2,S0 3,2,X0 4,2,s0 5,2,s0 6,2,s0 7,2,S0 3,1,s1 3,0,c1 4,0,s0 5,0,s0 6,0,s0 7,0,S0'),
      turn: P(''), blocked: [],
      st: [{ x: 1, y: 2, i: 0, q: [{k: 'p', l: 0, to: [7, 0]}] }, { x: 7, y: 2, i: 1, q: [] }, { x: 7, y: 0, i: 2, q: [] }], tr: { x: 0, y: 2, from: 3 },
      tools: TOOLS_LINE, go: [[1, 2], [7, 2], [7, 0]],
      goals: [{k: 'deliver', who: {k: 'p', l: 0}, at: [7, 0], i: 2}],
      sw: [[3, 2, 0]],
      solSw: [[3, 2, 1]],
      solution: P('2,2,s0'), alts: [], hint: 'switch' },
    { id: 105, name: '두 집 배달', chapter: 2, order: 5, badge: 'switch', w: 9, h: 5, fixed: P('0,2,s0 1,2,S0 4,2,X0 5,2,s0 6,2,s0 7,2,s0 8,2,S0 4,3,s1 4,4,c0 5,4,s0 7,4,s0 8,4,S0'),
      turn: P(''), blocked: [],
      st: [{ x: 1, y: 2, i: 0, q: [{k: 'p', l: 0, to: [8, 2]}, {k: 'c', l: 4, to: [8, 4]}] }, { x: 8, y: 2, i: 1, q: [] }, { x: 8, y: 4, i: 2, q: [] }], tr: { x: 0, y: 2, from: 3 },
      tools: TOOLS_LINE, go: [[1, 2], [8, 2], [8, 4]],
      goals: [{k: 'deliver', who: {k: 'p', l: 0}, at: [8, 2], i: 1}, {k: 'deliver', who: {k: 'c', l: 4}, at: [8, 4], i: 2}],
      sw: [[4, 2, 0]],
      plan: [{after: 0, delay: 5, tap: [4, 2]}, {after: 0, delay: 5.6, tap: [4, 2]}],
      solution: P('2,2,s0 3,2,s0 6,4,s0'), alts: [], hint: 'switch' },
    { id: 106, name: '건널목 배달', chapter: 3, order: 7, badge: 'switch', w: 10, h: 6, fixed: P('0,3,s0 1,3,S0 2,3,s0 3,3,s0 5,3,s0 6,3,s0 7,3,c3 7,2,S1 7,1,s1 7,0,c2 6,0,s0 5,0,s0 4,2,s1 4,5,S1'),
      turn: P(''), blocked: [],
      st: [{ x: 1, y: 3, i: 0, q: [{k: 'p', l: 0, to: [7, 2]}, {k: 'p', l: 2, to: [4, 5]}] }, { x: 7, y: 2, i: 1, q: [] }, { x: 4, y: 5, i: 2, q: [] }], tr: { x: 0, y: 3, from: 3 },
      tools: TOOLS_ALL, go: [[1, 3], [7, 2], [4, 5]],
      goals: [{k: 'deliver', who: {k: 'p', l: 0}, at: [7, 2], i: 1}, {k: 'deliver', who: {k: 'p', l: 2}, at: [4, 5], i: 2}],
      solution: P('4,3,X0 4,0,c1 4,1,s1 4,4,s1'), alts: [], hint: 'cross' },
    { id: 107, name: '굴 두 개', chapter: 3, order: 8, badge: 'avoid', w: 10, h: 6, fixed: P('0,4,s0 1,4,S0 2,4,T0 4,2,s0 5,2,T0 7,4,S1 7,5,s1'),
      turn: P(''), blocked: [],
      st: [{ x: 1, y: 4, i: 0, q: [{k: 'p', l: 0, to: [7, 4]}] }, { x: 7, y: 4, i: 1, q: [] }], tr: { x: 0, y: 4, from: 3 },
      tools: TOOLS_LINE, go: [[1, 4], [7, 4]],
      goals: [{k: 'pass', at: [2, 4]}, {k: 'pass', at: [5, 2]}, {k: 'deliver', who: {k: 'p', l: 0}, at: [7, 4], i: 1}],
      solution: P('3,4,c3 3,3,s1 3,2,c1 6,2,s0 7,2,c2 7,3,s1'), alts: [], hint: 'tunnel' },
    { id: 108, name: '연못 돌아가기', chapter: 3, order: 9, badge: 'avoid', w: 9, h: 6, fixed: P('0,0,s0 1,0,S0 2,0,s0 3,1,s1 6,1,S1 6,0,s1'),
      turn: P('3,0,c0 3,3,c2 6,3,c1'), blocked: [[4, 0], [5, 0], [4, 1], [5, 1], [4, 2], [5, 2]],
      st: [{ x: 1, y: 0, i: 0, q: [{k: 'p', l: 0, to: [6, 1]}, {k: 'c', l: 4, to: [6, 1]}] }, { x: 6, y: 1, i: 1, q: [] }], tr: { x: 0, y: 0, from: 3 },
      tools: TOOLS_LINE, go: [[1, 0], [6, 1]],
      goals: [{k: 'deliver', who: {k: 'p', l: 0}, at: [6, 1], i: 1}, {k: 'deliver', who: {k: 'c', l: 4}, at: [6, 1], i: 1}],
      solution: P('3,0,c2 3,2,s1 3,3,c0 4,3,s0 5,3,s0 6,3,c3 6,2,s1'), alts: [], hint: 'turn' },
    { id: 109, name: '긴 고리', chapter: 3, order: 10, badge: 'loop', w: 10, h: 6, fixed: P('1,1,c1 2,1,s0 3,1,S0 4,1,s0 5,1,s0 7,1,s0 8,3,S1 7,4,s0 6,4,s0 4,4,S0 3,4,s0 2,4,s0 1,4,c0 1,3,s1 1,2,s1'),
      turn: P(''), blocked: [],
      st: [{ x: 3, y: 1, i: 0, q: [{k: 'p', l: 0, to: [8, 3]}, {k: 'c', l: 4, to: [4, 4]}] }, { x: 8, y: 3, i: 1, q: [] }, { x: 4, y: 4, i: 2, q: [] }], tr: { x: 2, y: 1, from: 3 },
      tools: TOOLS_LINE, go: [[2, 1], [8, 3], [4, 4]],
      goals: [{k: 'deliver', who: {k: 'p', l: 0}, at: [8, 3], i: 1}, {k: 'deliver', who: {k: 'c', l: 4}, at: [4, 4], i: 2}, {k: 'loop'}],
      solution: P('6,1,s0 8,1,c2 8,2,s1 8,4,c3 5,4,s0'), alts: [], hint: 'ring' },
    { id: 110, name: '두 번 고르기', chapter: 2, order: 6, badge: 'switch', w: 10, h: 6, fixed: P('0,2,s0 1,2,S0 3,2,X0 3,1,s1 3,0,c1 4,0,s0 5,0,s0 6,0,s0 7,0,S0 4,2,s0 6,2,X0 7,2,s0 8,2,S0 9,2,s0 6,3,s1 6,4,c0 8,4,S0 9,4,s0'),
      turn: P(''), blocked: [],
      st: [{ x: 1, y: 2, i: 0, q: [{k: 'p', l: 0, to: [8, 4]}] }, { x: 7, y: 0, i: 1, q: [] }, { x: 8, y: 2, i: 1, q: [] }, { x: 8, y: 4, i: 2, q: [] }], tr: { x: 0, y: 2, from: 3 },
      tools: TOOLS_LINE, go: [[1, 2], [7, 0], [8, 2], [8, 4]],
      goals: [{k: 'deliver', who: {k: 'p', l: 0}, at: [8, 4], i: 2}],
      sw: [[3, 2, 2], [6, 2, 0]],
      solSw: [[3, 2, 0], [6, 2, 2]],
      solution: P('2,2,s0 5,2,s0 7,4,s0'), alts: [], hint: 'switch' },
    { id: 111, name: '차례대로 내리기', chapter: 4, order: 11, badge: 'switch', w: 10, h: 6, fixed: P('0,2,s0 1,2,S0 3,2,X0 3,1,s1 3,0,c1 6,0,S0 7,0,s0 5,2,s0 6,2,X0 8,2,S0 9,2,s0 6,3,s1 6,4,c0 8,4,S0 9,4,s0'),
      turn: P(''), blocked: [],
      st: [{ x: 1, y: 2, i: 0, q: [{k: 'p', l: 0, to: [8, 2]}, {k: 'p', l: 2, to: [8, 4]}, {k: 'c', l: 4, to: [6, 0]}] }, { x: 8, y: 2, i: 1, q: [] }, { x: 8, y: 4, i: 2, q: [] }, { x: 6, y: 0, i: 1, q: [] }], tr: { x: 0, y: 2, from: 3 },
      tools: TOOLS_LINE, go: [[1, 2], [8, 2], [8, 4], [6, 0]],
      goals: [{k: 'deliver', who: {k: 'p', l: 0}, at: [8, 2], i: 1}, {k: 'deliver', who: {k: 'p', l: 2}, at: [8, 4], i: 2}, {k: 'deliver', who: {k: 'c', l: 4}, at: [6, 0], i: 1}],
      sw: [[3, 2, 0], [6, 2, 2]],
      plan: [{after: 1, delay: 8.8, tap: [6, 2]}, {after: 0, delay: 8.6, tap: [3, 2]}],
      solution: P('2,2,s0 4,0,s0 5,0,s0 4,2,s0 7,2,s0 7,4,s0'), alts: [], hint: 'switch' },
    { id: 112, name: '큰 철도', chapter: 4, order: 12, badge: 'loop', w: 10, h: 6, fixed: P('1,1,c1 2,1,s0 3,1,S0 4,1,s0 5,1,X0 7,1,s0 8,3,S1 7,4,s0 6,4,s0 4,4,s0 3,4,S0 2,4,s0 1,3,s1 1,2,s1 5,3,S1'),
      turn: P('1,4,c2'), blocked: [[6, 2], [7, 2], [6, 3], [7, 3]],
      st: [{ x: 3, y: 1, i: 0, q: [{k: 'p', l: 0, to: [8, 3]}, {k: 'c', l: 4, to: [5, 3]}] }, { x: 8, y: 3, i: 1, q: [{k: 'p', l: 2, to: [3, 4]}] }, { x: 3, y: 4, i: 0, q: [] }, { x: 5, y: 3, i: 2, q: [] }], tr: { x: 2, y: 1, from: 3 },
      tools: TOOLS_ALL, go: [[2, 1], [8, 3], [3, 4], [5, 3]],
      goals: [{k: 'deliver', who: {k: 'p', l: 0}, at: [8, 3], i: 1}, {k: 'deliver', who: {k: 'p', l: 2}, at: [3, 4], i: 0}, {k: 'loop'}, {k: 'deliver', who: {k: 'c', l: 4}, at: [5, 3], i: 2}],
      sw: [[5, 1, 0]],
      plan: [{after: 2, tap: [5, 1]}, {after: 2, delay: 0.6, tap: [5, 1]}],
      solution: P('6,1,s0 8,1,c2 8,2,s1 8,4,c3 5,4,s0 1,4,c0 5,2,s1'), alts: [], hint: 'ring' }
  ];

  function clone(o) { return JSON.parse(JSON.stringify(o)); }
  function find(id) {
    var i;
    for (i = 0; i < MISSIONS.length; i++) { if (MISSIONS[i].id === id) { return MISSIONS[i]; } }
    return null;
  }

  var api = {};
  api.ageOf = function (id) { return id >= AGE8_FIRST_ID ? 8 : 6; };
  function ofAge(age) { return MISSIONS.filter(function (m) { return api.ageOf(m.id) === (age === 8 ? 8 : 6); }); }
  function byOrder(a, b) { return (a.order || a.id) - (b.order || b.id); }
  api.list = function (age) { return clone(ofAge(age)); };
  api.ordered = function (age) { return clone(ofAge(age)).sort(byOrder); };
  api.chapters = function (age) {
    var a = age === 8 ? 8 : 6, list = api.ordered(a), map = {}, out = [], i, m, ch;
    for (i = 0; i < list.length; i++) {
      m = list[i]; ch = m.chapter || 1;
      if (!map[ch]) {
        map[ch] = { chapter: ch, badge: CHAPTER_META[a][ch] || m.badge || 'connect', missions: [] };
        out.push(map[ch]);
      }
      map[ch].missions.push(m);
    }
    return out;
  };
  api.get = function (id) { var m = find(id); return m ? clone(m) : null; };
  api.count = function (age) { return ofAge(age).length; };

  api.buildBoard = function (m) {
    var tr = m.tr;
    return {
      p: m.fixed.concat(m.turn), fx: [], sw: clone(m.sw || []),
      st: m.st.map(function (s) { return { x: s.x, y: s.y, i: s.i, n: '' }; }),
      tr: [{ k: 'steam', x: tr.x, y: tr.y, from: tr.from, run: 0, sp: 0 }]
    };
  };

  api.riderState = function (m, game) {
    var queues = {};
    m.st.forEach(function (s) { queues[s.x + ',' + s.y] = s.q; });
    return {
      q: game.stations().map(function (s) { return clone(queues[s.x + ',' + s.y] || []); }),
      on: [], c: game.stations().map(function () { return 0; })
    };
  };

  api.filterEvents = function (events) {
    return events.filter(function (e) { return e.type !== 'depart'; });
  };

  api.ready = function (game, m) {
    var first = -1;
    return m.go.every(function (c) {
      var comp = game.component(c[0], c[1]);
      if (comp < 0) { return false; }
      if (first < 0) { first = comp; }
      return comp === first;
    });
  };

  // ---- 목표 판정: 목표 종류마다 이벤트 한 가지만 본다(표로 추가) ----
  var GOAL_RULES = {
    visit: function (g, e) { return e.type === 'arrive' && e.x === g.at[0] && e.y === g.at[1]; },
    pass: function (g, e) { return e.type === 'enter' && e.x === g.at[0] && e.y === g.at[1]; },
    deliver: function (g, e) {
      return e.type === 'alight' && e.x === g.at[0] && e.y === g.at[1] && e.kind === g.who.k && e.look === g.who.l;
    },
    loop: function (g, e) { return e.type === 'loop'; }
  };
  api.start = function (m) {
    var run = { goals: m.goals.map(function () { return false; }), done: false };
    run.handle = function (events) {
      events.forEach(function (e) {
        m.goals.forEach(function (g, i) { if (!run.goals[i] && GOAL_RULES[g.k](g, e)) { run.goals[i] = true; } });
      });
      run.done = run.goals.every(function (v) { return v; });
      return { done: run.done, goals: run.goals.slice() };
    };
    return run;
  };

  // ---- 힌트와 칸 규칙 ----
  function sameShape(kind, a, b) { return a % PERIOD[kind] === b % PERIOD[kind]; }
  function kindOfPiece(piece) { return KIND_TYPE.indexOf(piece.t); }
  function allowsMu(m) { return !!(m && m.tools && m.tools.pieces && m.tools.pieces.indexOf('mu') >= 0); }
  function isMuMatch(m, piece, kind) { return kind === 0 && allowsMu(m) && piece && piece.t === 'mu'; }
  function listMismatches(m, game, sol) {
    var out = [], k, piece, x, y, kind, r, okKind;
    for (k = 0; k + 3 < sol.length; k += 4) {
      x = sol[k]; y = sol[k + 1]; kind = sol[k + 2]; r = sol[k + 3];
      piece = game.get(x, y);
      okKind = !!piece && (kindOfPiece(piece) === kind || isMuMatch(m, piece, kind));
      if (!okKind || !sameShape(kind, piece.r, r)) {
        out.push({ x: x, y: y, kind: kind, r: r, turn: okKind });
      }
    }
    return out;
  }
  api.hint = function (m, game) {
    var best = null;
    [m.solution].concat(m.alts).forEach(function (sol) {
      var miss = listMismatches(m, game, sol);
      if (!best || miss.length < best.length) { best = miss; }
    });
    return best && best.length ? best[0] : null;
  };
  // 분기 힌트: solSw가 있으면 정적 목표, plan 기반이면 run.goals(없으면 !running일 때 초기 상태) 기준으로 현재 목표와 다른 첫 분기
  function swState(now, x, y) {
    var j;
    for (j = 0; j < now.length; j++) { if (now[j][0] === x && now[j][1] === y) { return now[j][2]; } }
    return -1;
  }
  function goalsOf(m, game, run) {
    var i, out;
    if (run) { return run.goals ? run.goals : run; }
    if (!game.running) { return m.goals.map(function () { return false; }); }
    out = [];
    for (i = 0; i < m.goals.length; i++) { out.push(true); }
    return out;
  }
  function targetSwitches(m, game, run) {
    var out = [], goals, init = {}, taps = {}, seen = {}, order = [], i, e, step, k;
    if (m.solSw) { return m.solSw; }
    goals = goalsOf(m, game, run);
    (m.sw || []).forEach(function (sw) {
      var key = sw[0] + ',' + sw[1];
      init[key] = sw[2]; taps[key] = 0;
    });
    for (i = 0; i < (m.plan || []).length; i++) {
      step = m.plan[i]; k = step.tap[0] + ',' + step.tap[1];
      if (!seen[k]) { seen[k] = true; order.push(step.tap); }
      if (goals[step.after]) { taps[k] = (taps[k] || 0) + 1; }
    }
    (m.sw || []).forEach(function (sw) {
      var key = sw[0] + ',' + sw[1];
      if (!seen[key]) { seen[key] = true; order.push([sw[0], sw[1]]); }
    });
    for (i = 0; i < order.length; i++) {
      e = order[i]; k = e[0] + ',' + e[1];
      if (init[k] !== undefined) { out.push([e[0], e[1], (init[k] + taps[k]) % SWITCH_STATES]); }
    }
    return out;
  }
  api.hintSwitch = function (m, game, run) {
    var now = game.dump().sw || [], list = targetSwitches(m, game, run), i;
    for (i = 0; i < list.length; i++) {
      if (swState(now, list[i][0], list[i][1]) !== list[i][2]) { return { x: list[i][0], y: list[i][1] }; }
    }
    return null;
  };
  function inFlat(list, x, y) {
    var k;
    for (k = 0; k + 3 < list.length; k += 4) { if (list[k] === x && list[k + 1] === y) { return true; } }
    return false;
  }
  api.cellRule = function (m, x, y) {
    var i;
    for (i = 0; i < m.blocked.length; i++) { if (m.blocked[i][0] === x && m.blocked[i][1] === y) { return 'blocked'; } }
    if (inFlat(m.turn, x, y)) { return 'turn'; }
    return inFlat(m.fixed, x, y) ? 'fixed' : null;
  };

  api.stars = function (m, info) {
    var par = m.par || m.solution.length / 4;
    if (!info || info.hints > 0) { return 1; }
    return info.actions <= par + STAR2_SLACK ? 3 : 2;
  };

  // ---- 정답 검사 ----
  // 달리는 중 분기 톡: plan 항목은 after 번째 목표가 이루어지고 delay초 뒤 한 번 톡(아이가 하는 일을 모의). planAt[i]는 톡할 시각, true면 이미 함
  function runPlan(game, m, goals, planAt, nowS) {
    (m.plan || []).forEach(function (step, i) {
      if (planAt[i] === undefined && goals[step.after]) { planAt[i] = nowS + (step.delay || 0); }
      if (planAt[i] !== undefined && planAt[i] !== true && nowS >= planAt[i]) { planAt[i] = true; game.toggleSwitch(step.tap[0], step.tap[1]); }
    });
  }

  api.check = function (game, m) {
    var riders = TrainRiders.create(game, { seed: 1 }), run = api.start(m), t, ev, started = false, res, planAt = [];
    game.takeEvents();
    riders.load(api.riderState(m, game));
    for (t = 0; t < SIM_LIMIT_S; t += SIM_STEP_S) {
      if (!started) {
        if (!api.ready(game, m)) { return false; }
        game.startTrain(m.tr.x, m.tr.y, m.tr.from);
        started = true;
      }
      game.update(SIM_STEP_S);
      ev = game.takeEvents();
      res = run.handle(ev.concat(riders.handle(api.filterEvents(ev))));
      if (res.done) { return true; }
      runPlan(game, m, res.goals, planAt, t);
    }
    return false;
  };

  api.validate = function (m) {
    var errors = [], sols = [m.solution].concat(m.alts), pcs = (m.tools && m.tools.pieces) || [];
    if (!(m.chapter >= 1 && m.chapter <= 4)) { errors.push('잘못된 챕터 ' + m.chapter); }
    if (!(m.order >= 1 && m.order <= 12)) { errors.push('잘못된 순서 ' + m.order); }
    if (VALID_BADGES.indexOf(m.badge) < 0) { errors.push('잘못된 배지 ' + m.badge); }
    sols.forEach(function (sol, n) {
      var k, x, y, tname;
      for (k = 0; k + 3 < sol.length; k += 4) {
        x = sol[k]; y = sol[k + 1]; tname = KIND_TYPE[sol[k + 2]];
        if (x < 0 || y < 0 || x >= m.w || y >= m.h) { errors.push('정답' + n + ' 판 밖 ' + x + ',' + y); }
        if (api.cellRule(m, x, y) === 'blocked') { errors.push('정답' + n + ' 막힌 칸 위 ' + x + ',' + y); }
        if (api.cellRule(m, x, y) === 'fixed') { errors.push('정답' + n + ' 고정 선로와 겹침 ' + x + ',' + y); }
        if (api.cellRule(m, x, y) !== 'turn' && pcs.indexOf(tname) < 0) { errors.push('정답' + n + ' 미허용 도구 ' + tname); }
      }
    });
    return errors;
  };

  return api;
});
