// 음악 선로(조각 mu) 시험. 사용법: node tests/music-track-test.mjs
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const L = createRequire(import.meta.url)('../js/logic.js');
let failed = 0;
function test(name, fn) { try { fn(); console.log('PASS ' + name); } catch (e) { failed++; console.log('FAIL ' + name + '\n' + e.stack); } }
const row = (n, type) => { const g = L.createGame({ w: 12, h: 5 }); for (let x = 0; x < n; x++) g.place(x, 2, x >= 2 && x < n - 1 && type ? type : 'straight', 0); return g; };
function run(g, sec) { const notes = [], all = []; for (let t = 0; t < sec; t += 0.05) { g.update(0.05); for (const e of g.takeEvents()) { all.push(e); if (e.type === 'note') notes.push(e); } } return { notes, all }; }

test('연결: 곧은 레일과 같음, 회전', () => {
  const g = L.createGame({ w: 6, h: 5 });
  assert.ok(g.place(2, 2, 'mu', 0));
  assert.deepEqual(g.get(2, 2), { t: 'mu', r: 0 });
  g.rotate(2, 2); const links = []; g.eachPiece((x, y, p, l) => links.push(l));
  assert.deepEqual(links[0].map(v => v.slice().sort()), [[0, 2]]);
});
test('역/터널처럼 곡선에는 못 놓음, 직선에는 방향 유지', () => {
  const g = L.createGame({ w: 6, h: 5 });
  g.place(1, 1, 'straight', 0); g.place(2, 1, 'curve', 3); g.place(2, 0, 'straight', 1);
  assert.equal(g.tapPiece(2, 1, 'mu'), false);
  assert.ok(g.tapPiece(1, 1, 'mu')); assert.equal(g.get(1, 1).r, 0);
});
test('개수: rail 1칸 사용, 되돌리기로 돌려줌', () => {
  const g = L.createGame({ w: 6, h: 5 }); g.setBudget({ rail: 3, obj: 0 });
  g.place(1, 1, 'mu', 1); assert.equal(g.getBudget().rail, 2);
  g.undo(); assert.equal(g.getBudget().rail, 3);
});
test('저장/불러오기: 번호 8로 유지', () => {
  const g = row(6, 'mu'); const d = JSON.parse(JSON.stringify(g.dump()));
  assert.ok(d.p.includes(8));
  const h = L.createGame({ w: 12, h: 5 }); assert.equal(h.load(d), 0);
  assert.equal(h.get(3, 2).t, 'mu');
});
test('이벤트: 앞 객차가 칸에 들어설 때마다 note, 음은 (x+y)%7', () => {
  const g = row(8, 'mu'); g.startTrain(0, 2);
  const { notes } = run(g, 6);
  assert.ok(notes.length >= 5, 'notes ' + notes.length);
  for (const e of notes) assert.equal(e.n, (e.x + e.y) % 7);
  assert.deepEqual(notes.slice(0, 5).map(e => e.x), [2, 3, 4, 5, 6]);
});
test('왕복하면 같은 칸에서 두 번 소리', () => {
  const g = row(6, 'mu'); g.startTrain(0, 2);
  const { notes } = run(g, 12);
  assert.ok(notes.filter(e => e.x === 3).length >= 2);
});
test('음악 선로가 없으면 note 없음', () => {
  const g = row(6, null); g.startTrain(0, 2);
  assert.equal(run(g, 6).notes.length, 0);
});
test('같은 입력, 같은 결과', () => {
  const a = run((() => { const g = row(8, 'mu'); g.startTrain(0, 2); return g; })(), 8).notes;
  const b = run((() => { const g = row(8, 'mu'); g.startTrain(0, 2); return g; })(), 8).notes;
  assert.deepEqual(a, b);
});
console.log(failed ? failed + ' 실패' : '모두 통과'); process.exit(failed ? 1 : 0);
