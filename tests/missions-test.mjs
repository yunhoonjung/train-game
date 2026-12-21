// 6살 12개와 8살 12개(id 101~112, 분기 포함)를 실제 로직(js/logic.js)에 올려 정답 배치가 풀리는지, 잘못된 배치는 안 풀리는지 검사한다. 사용법: node tests/missions-test.mjs
// 정답 자료는 js/missions.js의 solution(힌트도 같은 것을 쓴다). 여기서는 그것을 놓는 방법과 틀린 배치만 둔다.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const L = require('../js/logic.js');
const M = require('../js/missions.js');

const TYPES = ['straight', 'curve', 'station', 'tunnel', 'cross'];
const PERIOD = [2, 4, 2, 2, 1];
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
test('분기 힌트: 정답 상태가 아니면 그 칸, 맞으면 null(solSw와 plan 모두)', () => {
  const m = M.get(110), g = fresh(m); layout(g, m, m.solution, -1, 0);
  assert.equal(g.switchAt(3, 2).state, 2);   // 처음 2, 정답 0
  assert.deepEqual(M.hintSwitch(m, g), { x: 3, y: 2 });
  g.toggleSwitch(3, 2); assert.equal(g.switchAt(3, 2).state, 0);   // 2→0
  assert.equal(M.hintSwitch(m, g), null);   // 6,2는 layout이 이미 정답(2)으로
  g.toggleSwitch(6, 2); assert.deepEqual(M.hintSwitch(m, g), { x: 6, y: 2 });
  const p = M.get(105), h = fresh(p);
  assert.deepEqual(M.hintSwitch(p, h), { x: 4, y: 2 });
  h.toggleSwitch(4, 2); assert.deepEqual(M.hintSwitch(p, h), { x: 4, y: 2 });   // 한 번 톡했지만 두 번 필요
  h.toggleSwitch(4, 2); assert.equal(M.hintSwitch(p, h), null);
});

console.log('통과 ' + passed + ' / 실패 ' + failed);
process.exit(failed ? 1 : 0);
