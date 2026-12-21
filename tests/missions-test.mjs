// 6살 미션 12개를 실제 로직(js/logic.js)에 올려 정답 배치가 풀리는지, 잘못된 배치는 안 풀리는지 검사한다. 사용법: node tests/missions-test.mjs
// 정답 자료는 js/missions.js의 solution(힌트도 같은 것을 쓴다). 여기서는 그것을 놓는 방법과 틀린 배치만 둔다.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const L = require('../js/logic.js');
const M = require('../js/missions.js');

const TYPES = ['straight', 'curve', 'station', 'tunnel', 'cross'];
const BRANCH_MISSIONS = [];   // 분기가 필요한 6살 미션은 없다. 분기 미션은 8살(묶음 O)에서 "분기 구현 뒤"로 표시한다.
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
    while (old && (g.get(x, y).r % (kind === 1 ? 4 : kind === 4 ? 1 : 2)) !== r % (kind === 1 ? 4 : kind === 4 ? 1 : 2)) { g.rotate(x, y); n++; assert.ok(n < 5); }
    return n;
  }
  assert.ok(g.place(x, y, TYPES[kind], r), '놓기 실패 ' + x + ',' + y);
  if (m.newStation && m.newStation.x === x && m.newStation.y === y) { g.setStation(x, y, { i: m.newStation.i }); }
  return 1;
}
function layout(g, m, sol, skip) {
  let actions = 0;
  for (let k = 0; k + 3 < sol.length; k += 4) {
    if (k / 4 === skip) { continue; }
    actions += put(g, m, sol[k], sol[k + 1], sol[k + 2], sol[k + 3]);
  }
  return actions;
}

const missions = M.list();

test('미션 12개, 번호 1~12, 자료 오류 없음', () => {
  assert.equal(missions.length, 12);
  missions.forEach((m, i) => {
    assert.equal(m.id, i + 1);
    assert.deepEqual(M.validate(m), [], m.id + '번 자료 오류');
    assert.ok(m.w <= 10 && m.h <= 6, '최대 10x6');
  });
});

missions.forEach(m => {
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

console.log('분기 의존 미션: ' + (BRANCH_MISSIONS.length ? BRANCH_MISSIONS.join(',') : '없음(6살 12개 모두 분기 없이 검증됨)'));
console.log('통과 ' + passed + ' / 실패 ' + failed);
process.exit(failed ? 1 : 0);
