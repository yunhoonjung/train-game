// + 분기와 회전 시험(2026-12-21 분기 단순화: Y 삭제, 돌려도 같은 모양). 사용법: node tests/rotate-switch-test.mjs
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const L = createRequire(import.meta.url)('../js/logic.js');
let failed = 0;
function test(name, fn) { try { fn(); console.log('PASS ' + name); } catch (e) { failed++; console.log('FAIL ' + name + '\n' + e.stack); } }
const make = () => L.createGame({ w: 12, h: 7 });

test('cross: 돌려도 같은 모양이라 회전은 false, r 0과 상태 유지, 저장 왕복', () => {
  const g = make(); g.place(3, 3, 'cross', 2); assert.equal(g.get(3, 3).r, 0);
  g.toggleSwitch(3, 3);
  for (let i = 0; i < 4; i++) { assert.equal(g.rotate(3, 3), false); assert.equal(g.get(3, 3).r, 0); assert.equal(g.switchAt(3, 3).state, 1); }
  const h = make(); assert.equal(h.load(JSON.parse(JSON.stringify(g.dump()))), 0);
  assert.equal(h.get(3, 3).r, 0); assert.equal(h.switchAt(3, 3).state, 1);
});
test('같은 조각 카드로 톡(tapPiece)해도 cross는 모양이 안 바뀐다(화면은 전환으로 처리)', () => {
  const g = make(); g.place(3, 3, 'cross', 0); const before = JSON.stringify(g.dump());
  g.tapPiece(3, 3, 'cross'); assert.equal(JSON.stringify(g.dump()), before);
});
test('다른 조각은 여전히 돌아간다(곧은 레일 2방향, 굽은 레일 4방향)', () => {
  const g = make(); g.place(1, 1, 'straight', 0); g.place(4, 1, 'curve', 0);
  g.rotate(1, 1); assert.equal(g.get(1, 1).r, 1); g.rotate(1, 1); assert.equal(g.get(1, 1).r, 0);
  for (let i = 1; i <= 4; i++) { g.rotate(4, 1); assert.equal(g.get(4, 1).r, i % 4); }
});
test('개수는 분기를 눌러도 그대로', () => {
  const g = make(); g.setBudget({ rail: 5, obj: 0 }); g.place(3, 3, 'cross', 0);
  const b = JSON.stringify(g.getBudget()); g.rotate(3, 3); g.toggleSwitch(3, 3); assert.equal(JSON.stringify(g.getBudget()), b);
});
test('미션 fixed 칸 분기는 fixed 유지, 톡 전환은 가능', () => {
  const M = createRequire(import.meta.url)('../js/missions.js');
  const m = M.get(104), g = L.createGame({ w: m.w, h: m.h });
  g.load(M.buildBoard(m));
  assert.equal(M.cellRule(m, 3, 2), 'fixed');
  assert.equal(g.toggleSwitch(3, 2), 'now'); assert.equal(g.switchAt(3, 2).state, 1);
});
console.log(failed ? failed + '개 실패' : '모두 통과'); process.exit(failed ? 1 : 0);
