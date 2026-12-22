// 길게 누르기 -> 기물 이동/메뉴 시험. 사용법: node tests/structure-hold-test.mjs
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const req = createRequire(import.meta.url);
const L = req('../js/logic.js'), I = req('../js/input.js');
let failed = 0, passed = 0;
function test(name, fn) { try { fn(); passed++; console.log('PASS ' + name); } catch (e) { failed++; console.log('FAIL ' + name + '\n' + e.stack); } }
const make = () => L.createGame({ w: 40, h: 40 });
const snap = (g) => JSON.stringify(g.dump());

test('입력: 길게 누르고 끌면 dragStart(afterLong), longEnd 없음', () => {
  const inp = I.create({ viewW: 1000, viewH: 600 }); let t = 0, out = [];
  out = out.concat(inp.feed({ type: 'down', id: 1, x: 500, y: 300, t }));
  t = 650; out = out.concat(inp.tick(t));
  out = out.concat(inp.feed({ type: 'move', id: 1, x: 530, y: 300, t: t + 10 }));
  out = out.concat(inp.feed({ type: 'up', id: 1, x: 530, y: 300, t: t + 20 }));
  assert.deepEqual(out.map(g => g.type), ['long', 'dragStart', 'dragEnd']);
  assert.equal(out[1].afterLong, true);
});
test('입력: 길게 누르고 떼면 longEnd, 취소는 cancelled', () => {
  const inp = I.create({ viewW: 1000, viewH: 600 });
  inp.feed({ type: 'down', id: 1, x: 500, y: 300, t: 0 }); inp.tick(700);
  assert.deepEqual(inp.feed({ type: 'up', id: 1, x: 500, y: 300, t: 710 }).map(g => g.type), ['longEnd']);
  inp.feed({ type: 'down', id: 2, x: 500, y: 300, t: 0 }); inp.tick(700);
  assert.equal(inp.feed({ type: 'cancel', id: 2, x: 500, y: 300, t: 710 })[0].cancelled, true);
});
test('canMoveStructure: 판을 바꾸지 않고(저장본, version 동일) 판정', () => {
  const g = make(); g.place(10, 10, 'station', 0);
  const st = g.structureAt(10, 10), before = snap(g), v = g.version;
  assert.equal(g.canMoveStructure(10, 10, 20, 20), true);
  assert.equal(g.canMoveStructure(10, 10, 11, 10), true, '겹치게 한 칸 이동');
  assert.equal(g.canMoveStructure(10, 10, 10, 10), false);
  assert.equal(g.canMoveStructure(10, 10, 99, 99), false);
  assert.equal(snap(g), before); assert.equal(g.version, v); assert.deepEqual(g.structureAt(10, 10), st);
});
test('canMoveStructure: 대형역 발자국이 막히면 false, 판정과 실제 이동이 일치', () => {
  const g = make(); g.place(10, 10, 'grandStation', 0); g.place(20, 10, 'station', 0);
  const before = snap(g);
  assert.equal(g.canMoveStructure(10, 10, 19, 10), false);
  assert.equal(g.canMoveStructure(10, 10, 38, 10), false, '판 밖');
  assert.equal(snap(g), before);
  assert.equal(g.moveStructure(10, 10, 19, 10), false);
  assert.equal(g.canMoveStructure(10, 10, 12, 20), true);
  assert.equal(g.moveStructure(10, 10, 12, 20), true);
  assert.equal(g.structureAt(12, 20).t, 'grandStation');
});
test('canMoveStructure: 같은 기물이 놓인 칸 위 이동 불가(단일 칸 기물)', () => {
  const g = make(); g.place(5, 5, 'tunnel', 0); g.place(5, 12, 'house', 0);
  const ok = g.canMoveStructure(5, 5, 5, 12); assert.equal(ok, g.moveStructure(5, 5, 5, 12));
});
test('structureMenu: 빈 땅 역은 회전+지우기, 기찻길 위는 지우기만, 빈 땅 터널은 회전+지우기', () => {
  const g = make();
  g.place(5, 5, 'station', 0);
  assert.deepEqual(g.structureMenu(5, 5), ['rotate', 'erase']);
  for (let i = 8; i < 14; i++) { g.place(i, 20, 'straight', 0); }
  g.place(9, 20, 'station', 0);
  assert.deepEqual(g.structureMenu(9, 20), ['erase']);
  g.place(20, 5, 'grandStation', 0);
  assert.deepEqual(g.structureMenu(20, 5), ['rotate', 'erase']);
  for (let i = 28; i < 34; i++) { g.place(i, 8, 'straight', 0); }
  g.place(30, 8, 'grandStation', 0);
  assert.deepEqual(g.structureMenu(30, 8), ['erase']);
  g.place(3, 30, 'tunnel', 0);
  assert.deepEqual(g.structureMenu(3, 30), ['rotate', 'erase']);

  assert.deepEqual(g.structureMenu(0, 0), []);
});
test('structureMenu: 옆 칸 선로가 이어지면(둘레) 회전 없음', () => {
  const g = make(); g.place(5, 5, 'station', 0);
  const a = g.structureMenu(5, 5).slice(); g.place(7, 5, 'straight', 0);
  assert.deepEqual(a, ['rotate', 'erase']); assert.deepEqual(g.structureMenu(5, 5), ['erase']);
});
const rails = (g, x, y, r, n) => { for (let i = 0; i < n; i++) { g.place(r ? x : x + i, r ? y + i : y, 'straight', r); } };
test('자동 회전: 가로 레일 자리로 옮기면 가로(세로 역도 대형역도)', () => {
  const g = make(); rails(g, 20, 20, 0, 6); g.place(5, 5, 'station', 1); g.place(5, 12, 'grandStation', 1);
  assert.equal(g.moveStructureRotation(5, 12, 20, 20), 0);
  assert.equal(g.moveStructureRotation(5, 5, 21, 20), 0);
  assert.equal(g.canMoveStructure(5, 5, 21, 20), true);
  assert.equal(g.moveStructure(5, 5, 21, 20), true); assert.equal(g.structureAt(21, 20).r % 2, 0);
});
test('자동 회전: 세로 레일 자리로 옮기면 세로', () => {
  const g = make(); rails(g, 30, 10, 1, 6); g.place(5, 5, 'station', 0);
  assert.equal(g.moveStructureRotation(5, 5, 30, 11), 1);
  assert.equal(g.moveStructure(5, 5, 30, 11), true); assert.equal(g.structureAt(30, 11).r % 2, 1);
  assert.equal(g.structureAt(30, 12).t, 'station');
});
test('자동 회전: 앞 칸이 비고 둘째 칸만 레일이어도 따라간다', () => {
  const g = make(); rails(g, 30, 10, 1, 6); g.place(5, 5, 'station', 0);
  assert.equal(g.moveStructureRotation(5, 5, 29, 11), 1, '옆 칸에 세로 레일(발자국 안은 아님) -> 현재 유지 또는 세로');
});
test('자동 회전: 빈 자리는 현재 방향 유지, 불가능하면 -1, 판 불변', () => {
  const g = make(); g.place(5, 5, 'station', 0); g.place(8, 8, 'station', 1);
  assert.equal(g.moveStructureRotation(5, 5, 15, 15), 0);
  assert.equal(g.moveStructureRotation(8, 8, 15, 15), 1);
  const before = snap(g), v = g.version;
  assert.equal(g.moveStructureRotation(5, 5, 99, 99), -1); assert.equal(g.moveStructureRotation(1, 1, 3, 3), -1);
  assert.equal(snap(g), before); assert.equal(g.version, v);
});
console.log(failed ? '실패 ' + failed : '모두 통과', '(통과 ' + passed + ')');
process.exit(failed ? 1 : 0);
