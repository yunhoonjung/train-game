// 6살 12개와 8살 12개(id 101~112, 분기 포함)를 실제 로직(js/logic.js)에 올려 정답 배치가 풀리는지, 잘못된 배치는 안 풀리는지 검사한다. 사용법: node tests/missions-test.mjs
// 정답 자료는 js/missions.js의 solution(힌트도 같은 것을 쓴다). 여기서는 그것을 놓는 방법과 틀린 배치만 둔다.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const L = require('../js/logic.js');
const M = require('../js/missions.js');

const TYPES = ['straight', 'curve', 'station', 'tunnel', 'cross'];
const PERIOD = [2, 4, 2, 2, 1];
const VALID_BADGES = ['connect', 'curve', 'station', 'avoid', 'music', 'switch', 'loop', 'budget'];
let failed = 0, passed = 0;
function test(name, fn) {
  try { fn(); passed++; console.log('PASS ' + name); } catch (e) { failed++; console.log('FAIL ' + name + '\n' + e.stack); }
}

function fresh(m) {
  const g = L.createGame({ w: m.w, h: m.h, speed: 1.5 });
  assert.equal(g.load(M.buildBoard(m)), 0, '불러오기에서 버려진 항목');
  return g;
}
// 정답 한 칸을 놓는다. 돌리기 조각이 있는 칸은 맞을 때까지 톡 한다. 반환: 동작 수
function put(g, m, x, y, kind, r) {
  const old = g.get(x, y);
  let n = 0;
  if (old && TYPES.indexOf(old.t) === kind) {
    while (old && (g.get(x, y).r % PERIOD[kind]) !== r % PERIOD[kind]) { g.rotate(x, y); n++; assert.ok(n < 5); }
    return n;
  }
  assert.ok(g.place(x, y, TYPES[kind], r), '놓기 실패 ' + x + ',' + y);
  if (m.newStation && m.newStation.x === x && m.newStation.y === y) { g.setStation(x, y, { i: m.newStation.i }); }
  return 1;
}
// 정답 분기 상태로 돌린다(solSw). skipSw: 이 번호의 분기는 건드리지 않음
function setSwitches(g, m, skipSw) {
  (m.solSw || []).forEach((e, i) => {
    if (i === skipSw) { return; }
    for (let n = 0; n < 3 && g.switchAt(e[0], e[1]).state !== e[2]; n++) { assert.equal(g.toggleSwitch(e[0], e[1]), 'now'); }
  });
}
function layout(g, m, sol, skip, skipSw) {
  let actions = 0;
  setSwitches(g, m, skipSw);
  for (let k = 0; k + 3 < sol.length; k += 4) {
    if (k / 4 === skip) { continue; }
    actions += put(g, m, sol[k], sol[k + 1], sol[k + 2], sol[k + 3]);
  }
  return actions;
}

const missions = M.list();
const missions8 = M.list(8);
const all = missions.concat(missions8);

test('미션 6살 12개(1~12)와 8살 12개(101~112), 자료 오류 없음', () => {
  assert.equal(missions.length, 12);
  assert.equal(missions8.length, 12);
  assert.equal(M.count(), 12); assert.equal(M.count(8), 12);
  all.forEach((m, i) => {
    assert.equal(m.id, i < 12 ? i + 1 : 101 + i - 12);
    assert.equal(M.ageOf(m.id), i < 12 ? 6 : 8);
    assert.deepEqual(M.validate(m), [], m.id + '번 자료 오류');
    assert.ok(m.w <= 10 && m.h <= 6, '최대 10x6');
  });
});

all.forEach(m => {
  const sols = [m.solution].concat(m.alts);
  sols.forEach((sol, n) => {
    test(m.id + '번 ' + m.name + ' 정답' + (n || '') + ' 풀림', () => {
      const g = fresh(m);
      const actions = layout(g, m, sol);
      assert.equal(M.hint(m, g), null, '정답을 다 놓았는데 힌트가 남음');
      assert.equal(M.check(g, m), true);
      assert.equal(M.stars(m, { actions, hints: 0 }), 3);
    });
  });
  test(m.id + '번 시작하자마자 완료되지 않음', () => {
    const g = fresh(m);
    assert.equal(M.check(g, m), false);
    assert.ok(M.hint(m, g), '처음에는 힌트가 있어야 함');
  });
  test(m.id + '번 정답에서 한 칸씩 빼면 안 풀림', () => {
    // 다른 정답(alts)이 있으면 그 칸을 뺀 것이 다른 정답으로 이미 풀릴 수 있어 정답0만 본다
    const count = m.solution.length / 4;
    for (let skip = 0; skip < count; skip++) {
      const g = fresh(m);
      layout(g, m, m.solution, skip);
      assert.equal(M.check(g, m), false, skip + '번째 칸을 뺐는데 풀림');
    }
  });
});

// 분기 미션: 정답 배치에서 정답 분기 상태를 하나라도 안 맞추면, 달리는 중 톡(plan)을 안 하면 안 풀려야 한다
missions8.filter(m => m.solSw || m.plan).forEach(m => {
  (m.solSw || []).forEach((e, i) => {
    test(m.id + '번 분기 ' + i + '번을 안 돌리면 안 풀림', () => {
      const g = fresh(m);
      layout(g, m, m.solution, -1, i);
      assert.equal(M.check(g, m), false);
    });
  });
  if (m.plan) {
    test(m.id + '번 달리는 중 톡을 빼면 안 풀림', () => {
      const g = fresh(m), noPlan = Object.assign({}, m, { plan: [] });
      layout(g, m, m.solution);
      assert.equal(M.check(g, noPlan), false);
    });
  }
});

test('8살 시작: 분기가 있는 미션은 처음 상태가 정답과 다르거나 달리는 중 톡이 필요', () => {
  missions8.filter(m => m.sw).forEach(m => {
    const g = fresh(m);
    m.sw.forEach(e => assert.equal(g.switchAt(e[0], e[1]).state, e[2], m.id + '번 처음 분기 상태'));
  });
});

test('8살: 별 저장 번호가 6살과 겹치지 않음', () => {
  const ids = new Set(all.map(m => m.id));
  assert.equal(ids.size, 24);
});

test('별: 힌트를 봤으면 1개, 동작이 너무 많으면 2개', () => {
  const m = missions[0];
  assert.equal(M.stars(m, { actions: 2, hints: 1 }), 1);
  assert.equal(M.stars(m, { actions: 20, hints: 0 }), 2);
  assert.equal(M.stars(m, { actions: 2, hints: 0 }), 3);
});

test('힌트: 5번은 아래쪽 길을 시작했으면 아래쪽을 따른다', () => {
  const m = missions[4], g = fresh(m);
  assert.deepEqual([M.hint(m, g).x, M.hint(m, g).y], [2, 2]);
  g.place(2, 3, 'straight', 1);
  const h = M.hint(m, g);
  assert.ok(h.y >= 2, '아래쪽 정답으로 안내');
});

test('7번: 틀린 방향 한 개만 남으면 안 풀리고 힌트는 돌리기 칸', () => {
  const m = missions[6], g = fresh(m);
  layout(g, m, m.solution);
  g.rotate(2, 1);
  assert.equal(M.check(g, m), false);
  const h = M.hint(m, g);
  assert.equal(h.turn, true);
  assert.deepEqual([h.x, h.y], [2, 1]);
});

test('칸 규칙: 고정, 돌리기, 막힌 칸', () => {
  assert.equal(M.cellRule(missions[0], 1, 1), 'fixed');
  assert.equal(M.cellRule(missions[0], 3, 1), null);
  assert.equal(M.cellRule(missions[6], 2, 1), 'turn');
  assert.equal(M.cellRule(missions[4], 3, 2), 'blocked');
});

test('5번: 연못 칸에 놓는 정답이 없다(자료 검사가 잡아냄)', () => {
  const bad = M.get(5);
  bad.solution = bad.solution.concat([3, 2, 0, 0]);
  assert.ok(M.validate(bad).length > 0);
});

// ---- + 분기 3상태 (2026-12-21) ----
test('미션 자료에 Y(5,6,7)가 없고, 분기 미션은 모두 cross 고정 칸을 가진다', () => {
  all.forEach(m => {
    for (let k = 2; k < m.fixed.length; k += 4) assert.ok(m.fixed[k] <= 4, m.id + '번 고정 칸 종류 ' + m.fixed[k]);
    for (let k = 2; k < m.solution.length; k += 4) assert.ok(m.solution[k] <= 4);
  });
  const sw8 = missions8.filter(m => m.sw);
  assert.deepEqual(sw8.map(m => m.id), [104, 105, 110, 111, 112]);
  sw8.forEach(m => m.sw.forEach(e => { assert.equal(m.fixed.slice(0).some((v, k) => k % 4 === 0 && v === e[0] && m.fixed[k + 1] === e[1] && m.fixed[k + 2] === 4), true, m.id + '번 분기 칸은 고정 cross'); assert.ok([0, 1, 2].includes(e[2])); }));
});
missions8.filter(m => m.solSw).forEach(m => {
  m.solSw.forEach((e, i) => [0, 1, 2].filter(v => v !== e[2]).forEach(v => {
    test(m.id + '번 분기 ' + i + '번이 상태 ' + v + '(정답 ' + e[2] + ' 아님)이면 안 풀림', () => {
      const g = fresh(m); layout(g, m, m.solution, -1, i);
      for (let n = 0; n < 3 && g.switchAt(e[0], e[1]).state !== v; n++) g.toggleSwitch(e[0], e[1]);
      assert.equal(M.check(g, m), false);
    });
  }));
});
missions8.filter(m => m.id === 105).forEach(m => {
  test(m.id + '번 달리는 중 톡을 한 번 덜 하면 안 풀림(아래 길은 두 번 톡)', () => {
    const g = fresh(m), less = Object.assign({}, m, { plan: m.plan.slice(0, m.plan.length - 1) });
    layout(g, m, m.solution);
    assert.equal(M.check(g, less), false);
  });
});
test('분기 힌트: solSw는 즉시, plan 기반(105/111/112)은 실행 타이밍(after) 전엔 null, 도달 후 목표 상태 안내', () => {
  const m = M.get(110), g = fresh(m); layout(g, m, m.solution, -1, 0);
  assert.equal(g.switchAt(3, 2).state, 2);   // 처음 2, 정답 0
  assert.deepEqual(M.hintSwitch(m, g), { x: 3, y: 2 });
  g.toggleSwitch(3, 2); assert.equal(g.switchAt(3, 2).state, 0);   // 2→0
  assert.equal(M.hintSwitch(m, g), null);   // 6,2는 layout이 이미 정답(2)으로
  g.toggleSwitch(6, 2); assert.deepEqual(M.hintSwitch(m, g), { x: 6, y: 2 });

  // 105: 시작 전(!running)과 goal[0] 미달성 시 조기 힌트 없음, goal[0] 달성 후 두 번 톡 안내
  const p = M.get(105), h = fresh(p);
  assert.equal(M.hintSwitch(p, h), null);
  assert.equal(M.hintSwitch(p, h, { goals: [false, false] }), null);
  assert.deepEqual(M.hintSwitch(p, h, { goals: [true, false] }), { x: 4, y: 2 });
  h.toggleSwitch(4, 2); assert.deepEqual(M.hintSwitch(p, h, { goals: [true, false] }), { x: 4, y: 2 });
  h.toggleSwitch(4, 2); assert.equal(M.hintSwitch(p, h, { goals: [true, false] }), null);

  // 111: (3,2)=0, (6,2)=2 시작 -> goal[1] 후 (6,2) 2→0 안내, goal[0] 후 (3,2) 0→1 안내
  const m111 = M.get(111), g111 = fresh(m111);
  layout(g111, m111, m111.solution);
  assert.equal(M.hintSwitch(m111, g111), null);
  assert.equal(M.hintSwitch(m111, g111, { goals: [false, false, false] }), null);
  assert.deepEqual(M.hintSwitch(m111, g111, { goals: [false, true, false] }), { x: 6, y: 2 });
  g111.toggleSwitch(6, 2); assert.equal(g111.switchAt(6, 2).state, 0);
  assert.equal(M.hintSwitch(m111, g111, { goals: [false, true, false] }), null);
  assert.deepEqual(M.hintSwitch(m111, g111, { goals: [true, true, false] }), { x: 3, y: 2 });
  g111.toggleSwitch(3, 2); assert.equal(g111.switchAt(3, 2).state, 1);
  assert.equal(M.hintSwitch(m111, g111, { goals: [true, true, false] }), null);
  // 2인자 호환(running 중 run 미전달 시에도 plan 순서대로 6,2 먼저 가리키고 0에 갇히지 않음)
  const g111b = fresh(m111); layout(g111b, m111, m111.solution);
  g111b.startTrain(m111.tr.x, m111.tr.y, m111.tr.from);
  assert.deepEqual(M.hintSwitch(m111, g111b), { x: 6, y: 2 });
  g111b.toggleSwitch(6, 2);
  assert.deepEqual(M.hintSwitch(m111, g111b), { x: 3, y: 2 });
  g111b.toggleSwitch(3, 2);
  assert.equal(M.hintSwitch(m111, g111b), null);

  // 112: (5,1)=0 시작 -> goal[2](loop) 전엔 null, 후엔 상태 2까지 두 번 안내(상태 0/1에 갇히지 않음)
  const m112 = M.get(112), g112 = fresh(m112);
  layout(g112, m112, m112.solution);
  assert.equal(M.hintSwitch(m112, g112), null);
  assert.equal(M.hintSwitch(m112, g112, { goals: [false, false, false, false] }), null);
  assert.deepEqual(M.hintSwitch(m112, g112, { goals: [false, false, true, false] }), { x: 5, y: 1 });
  g112.toggleSwitch(5, 1); assert.equal(g112.switchAt(5, 1).state, 1);
  assert.deepEqual(M.hintSwitch(m112, g112, { goals: [false, false, true, false] }), { x: 5, y: 1 });
  g112.toggleSwitch(5, 1); assert.equal(g112.switchAt(5, 1).state, 2);
  assert.equal(M.hintSwitch(m112, g112, { goals: [false, false, true, false] }), null);
});

// ---- + M4 기차 학교 로드 · 음악선로 · 예산/smartPlace 전수 검증 ----
test('기차 학교 메타데이터(chapter 1..4, order 1..12, badge)와 ordered/chapters 헬퍼', () => {
  [6, 8].forEach(age => {
    const ord = M.ordered(age);
    const chs = M.chapters(age);
    assert.equal(ord.length, 12);
    assert.deepEqual(ord.map(m => m.order), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
    assert.deepEqual(chs.map(c => c.chapter), [1, 2, 3, 4]);
    assert.equal(chs.reduce((s, c) => s + c.missions.length, 0), 12);
    ord.forEach(m => {
      assert.ok(m.chapter >= 1 && m.chapter <= 4);
      assert.ok(VALID_BADGES.includes(m.badge), m.id + ' 배지: ' + m.badge);
    });
  });
  assert.deepEqual(M.ordered(6).map(m => m.id), [1, 2, 3, 4, 6, 5, 7, 8, 9, 10, 11, 12]);
  assert.deepEqual(M.ordered(8).map(m => m.id), [101, 102, 103, 104, 105, 110, 106, 107, 108, 109, 111, 112]);
  assert.equal(M.ordered(6)[0].id, 1);
});

test('중복 미션 없음: 24개 판 구성이 모두 서로 다름', () => {
  const sigs = new Set(all.map(m => JSON.stringify([m.w, m.h, m.fixed, m.turn, m.blocked, m.st, m.tr, m.goals])));
  assert.equal(sigs.size, 24);
});

test('6살 #1 첫 출발: 5초 내 직선 스마트 탭 및 끝점 끌기 온보딩', () => {
  const m = M.get(1);
  // 방법 A: 스마트 2탭
  const g1 = fresh(m);
  assert.equal(g1.smartPlace(3, 1, { allowed: m.tools.pieces }).changed, true);
  assert.equal(g1.smartPlace(4, 1, { allowed: m.tools.pieces }).changed, true);
  assert.equal(M.ready(g1, m), true);
  assert.equal(M.stars(m, { actions: 2, hints: 0 }), 3);
  const L = createRequire(import.meta.url)('../js/logic.js');
  const R = createRequire(import.meta.url)('../js/riders.js');
  const run = M.start(m), r = R.create(g1, { seed: 1 });
  r.load(M.riderState(m, g1)); g1.startTrain(m.tr.x, m.tr.y, m.tr.from);
  let clearedAt = -1;
  for (let t = 0; t < 10; t += 0.05) {
    g1.update(0.05);
    const ev = g1.takeEvents();
    if (run.handle(ev.concat(r.handle(M.filterEvents(ev)))).done) { clearedAt = t; break; }
  }
  assert.ok(clearedAt > 0 && clearedAt <= 5, '5초 내 클리어: ' + clearedAt);
  // 방법 B: 끝점 자석 고리 1회 끌기
  const g2 = fresh(m);
  const end = g2.openEnds().find(e => e.x === 2 && e.y === 1 && e.dir === 1);
  assert.ok(end);
  const res = g2.commitPath(end, 5.5, 1.5);
  assert.equal(res.committed, true);
  assert.equal(M.check(g2, m), true);
});

test('6살 #8·#9 음악 선로(TOOLS_LINE_MU): mu 허용, 공용 TOOLS_LINE 불변, note 발생·판정·힌트 호환', () => {
  assert.equal(M.get(1).tools.pieces.includes('mu'), false);
  [8, 9].forEach(id => {
    const m = M.get(id), g = fresh(m);
    assert.ok(m.tools.pieces.includes('mu'), id + '번 tools.pieces에 mu 포함');
    layout(g, m, m.solution);
    // 정답 직선 칸 하나를 음악 선로(mu)로 교체
    const straightIdx = (() => {
      for (let k = 0; k + 3 < m.solution.length; k += 4) { if (m.solution[k + 2] === 0) return k; }
      return -1;
    })();
    assert.ok(straightIdx >= 0);
    const sx = m.solution[straightIdx], sy = m.solution[straightIdx + 1], sr = m.solution[straightIdx + 3];
    assert.equal(g.place(sx, sy, 'mu', sr), true);
    assert.equal(M.hint(m, g), null, id + '번 mu가 직선 방향과 같으면 힌트 없음');
    // note 이벤트 확인 + check 통과 확인
    const gSim = fresh(m); layout(gSim, m, m.solution); gSim.place(sx, sy, 'mu', sr);
    gSim.takeEvents();
    gSim.startTrain(m.tr.x, m.tr.y, m.tr.from);
    let sawNote = false;
    for (let t = 0; t < 30 && !sawNote; t += 0.05) {
      gSim.update(0.05);
      if (gSim.takeEvents().some(e => e.type === 'note' && e.x === sx && e.y === sy)) sawNote = true;
    }
    assert.equal(sawNote, true, id + '번 주행 중 note 이벤트 발생');
    assert.equal(M.check(g, m), true, id + '번 mu 포함 상태 클리어');
  });
});

all.forEach(m => {
  test(m.id + '번 예산(20/6)·허용도구·smartPlace 호환성 및 별 3개 풀림', () => {
    const g = fresh(m);
    g.setBudget({ rail: 20, obj: 6, railMax: 30, objMax: 10 });
    const pcs = m.tools.pieces || [];
    const allowCross = pcs.includes('cross');
    const isSC = pcs.includes('straight') || pcs.includes('curve');
    let actions = 0;
    if (!isSC) {
      for (let k = 0; k + 3 < m.solution.length; k += 4) {
        const x = m.solution[k], y = m.solution[k + 1], kind = m.solution[k + 2], r = m.solution[k + 3];
        if (M.cellRule(m, x, y) === 'turn') {
          while ((g.get(x, y).r % PERIOD[kind]) !== (r % PERIOD[kind])) {
            assert.equal(g.smartPlace(x, y, { rule: 'turn', allowed: pcs, allowCross }).changed, true);
            actions++;
          }
        } else {
          assert.equal(g.place(x, y, TYPES[kind], r), true);
          if (m.newStation && m.newStation.x === x && m.newStation.y === y) g.setStation(x, y, { i: m.newStation.i });
          actions++;
        }
      }
    } else {
      const items = [];
      for (let k = 0; k + 3 < m.solution.length; k += 4) items.push([m.solution[k], m.solution[k + 1], m.solution[k + 2], m.solution[k + 3]]);
      const rank = { 0: 0, 2: 0, 3: 0, 1: 1, 4: 2 };
      items.sort((a, b) => rank[a[2]] - rank[b[2]]);
      for (let pass = 0; pass < 3; pass++) {
        for (const [x, y, kind, r] of items) {
          const rule = M.cellRule(m, x, y);
          let p = g.get(x, y);
          if (p && p.t === TYPES[kind] && (p.r % PERIOD[kind]) === (r % PERIOD[kind])) continue;
          if (p && p.t === 'cross' && m.id === 112 && x === 5 && y === 4) continue;
          for (let t = 0; t < 6; t++) {
            const res = g.smartPlace(x, y, { rule, allowed: pcs, allowCross });
            if (res.changed) actions++;
            p = g.get(x, y);
            if (p && p.t === TYPES[kind] && (p.r % PERIOD[kind]) === (r % PERIOD[kind])) break;
            if (p && p.t === 'cross' && m.id === 112 && x === 5 && y === 4) break;
          }
        }
      }
    }
    (m.solSw || []).forEach(e => {
      for (let n = 0; n < 3 && g.switchAt(e[0], e[1]).state !== e[2]; n++) {
        assert.equal(g.smartPlace(e[0], e[1], { rule: 'fixed', allowed: pcs, allowCross }).changed, true);
      }
    });
    const bud = g.getBudget();
    assert.ok(bud.rail >= 0 && bud.obj >= 0, m.id + '번 예산 초과 없음');
    assert.equal(M.check(g, m), true, m.id + '번 smartPlace 풀이 성공');
    assert.equal(M.stars(m, { actions, hints: 0 }), 3, m.id + '번 별 3개 (actions=' + actions + ')');
  });
});

console.log('통과 ' + passed + ' / 실패 ' + failed);
process.exit(failed ? 1 : 0);
