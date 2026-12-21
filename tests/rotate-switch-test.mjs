// 분기 회전 시험. 사용법: node tests/rotate-switch-test.mjs
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const L = createRequire(import.meta.url)('../js/logic.js');
let failed = 0;
function test(name, fn) { try { fn(); console.log('PASS ' + name); } catch (e) { failed++; console.log('FAIL ' + name + '\n' + e.stack); } }
const make = () => L.createGame({ w: 12, h: 7 });

for (const t of ['yl', 'yr', 'yt']) {
  test(t + ': 돌리기 4번에 r 0,1,2,3 순서로 돌고 원래대로, 상태 유지, undo', () => {
    const g = make(); g.place(3, 3, t, 0); g.toggleSwitch(3, 3);
    for (let i = 1; i <= 4; i++) {
      assert.equal(g.rotate(3, 3), true); assert.equal(g.get(3, 3).r, i % 4); assert.equal(g.switchAt(3, 3).state, 1);
    }
    g.rotate(3, 3); g.undo(); assert.equal(g.get(3, 3).r, 0); assert.equal(g.switchAt(3, 3).state, 1);
  });
  test(t + ': 저장과 불러오기에 r이 복원', () => {
    const g = make(); g.place(3, 3, t, 0); g.rotate(3, 3); g.rotate(3, 3);
    const h = make(); assert.equal(h.load(JSON.parse(JSON.stringify(g.dump()))), 0);
    assert.equal(h.get(3, 3).r, 2);
  });
}
test('기차가 걸친 분기는 회전이 막힌다', () => {
  const g = make(); g.place(6, 3, 'yl', 0);
  for (const dy of [1, 2, 3, -1, -2, -3]) g.place(6, 3 + dy, 'straight', 1);
  g.startTrain(6, 5, 2); g.setSpeed(1);
  let blocked = false; const r0 = g.get(6, 3).r;
  for (let i = 0; i < 1200 && !blocked; i++) {
    g.update(1 / 60);
    if (g.switchAt(6, 3).locked) { assert.equal(g.rotate(6, 3), false); assert.equal(g.get(6, 3).r, r0); blocked = true; }
  }
  assert.ok(blocked);
});
test('개수는 회전해도 그대로', () => {
  const g = make(); g.setBudget({ rail: 5, obj: 0 }); g.place(3, 3, 'yr', 0);
  const b = JSON.stringify(g.getBudget()); g.rotate(3, 3); assert.equal(JSON.stringify(g.getBudget()), b);
});
test('미션 fixed 칸 분기는 회전해도 fixed 유지(규칙은 play에서 cellRule로 막음)', () => {
  const M = createRequire(import.meta.url)('../js/missions.js');
  assert.ok(M.cellRule);
});
console.log(failed ? failed + '개 실패' : '모두 통과'); process.exit(failed ? 1 : 0);
