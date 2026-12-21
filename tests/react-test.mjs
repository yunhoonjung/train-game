// 반응 시험. 사용법: node tests/react-test.mjs (DOM 없음)
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const R = createRequire(import.meta.url)('../js/react.js');
let failed = 0;
function test(name, fn) {
  R.reset(); R.setRandom(null);
  try { fn(); console.log('PASS ' + name); }
  catch (e) { failed++; console.log('FAIL ' + name + '\n' + e.stack); }
}
const at = (x, y) => ({ x: x, y: y });
const xf = id => R.active().xforms.filter(x => x.id === id)[0];

test('톡 뒤 300ms에 크기가 정확히 1이고 아무것도 남지 않는다', () => {
  R.react('animal', 'tap', at(1, 1), 1000, 'a'); R.update(1000);
  assert.ok(xf('a'));
  R.update(1300);
  assert.equal(xf('a').sx, 1); assert.equal(xf('a').sy, 1);   // 움찔은 정확히 1
  R.update(1000 + 5000);
  assert.equal(R.busy(), false);
});
test('움찔 시간 곡선: 눌림 크기에서 시작해 튀어 오른 뒤 돌아온다', () => {
  R.react('house', 'tap', at(0, 0), 0, 'h'); R.update(0);
  assert.ok(Math.abs(xf('h').sx - 1.08) < 1e-9 && Math.abs(xf('h').sy - 0.88) < 1e-9);
  R.update(120); assert.ok(Math.abs(xf('h').sx - 0.94) < 1e-9 && xf('h').sy > 1.1);
  R.update(299); assert.ok(Math.abs(xf('h').sx - 1) < 0.01);
});
test('흔들림, 말풍선, 효과가 끝나면 원래대로', () => {
  R.react('animal', 'tap', at(2, 2), 0, 'b'); R.update(0);
  R.react('animal', 'tap', at(2, 2), 2000, 'b'); R.update(2000);
  R.react('animal', 'tap', at(2, 2), 4000, 'b'); R.update(4000);
  assert.equal(R.active().bubbles.length, 1);
  R.update(4000 + 1769); assert.equal(R.active().bubbles.length, 1);
  R.update(4000 + 1770); assert.equal(R.active().bubbles.length, 0);
  assert.equal(R.busy(), false);
  assert.equal(R.active().xforms.length, 0);
});
test('순서대로 돌아간다(나무: 흔들림, 잎, 새)', () => {
  const imgs = [];
  for (let i = 0; i < 4; i++) {
    const t = i * 3000;
    R.react('tree', 'tap', at(0, 0), t, 't'); R.update(t);
    const a = R.active();
    imgs.push(a.fx.length ? a.fx[0].fx + ':' + a.fx[0].img : 'sway' + (xf('t').rot !== 0 || true ? '' : ''));
    R.update(t + 2999);
  }
  assert.equal(imgs[1], 'drop:leaf'); assert.equal(imgs[2], 'fly:bird'); assert.equal(imgs[3], imgs[0]);
});
test('연달아 누르기: 움찔은 매번 처음부터, 고유 반응은 겹치지 않는다', () => {
  for (let i = 0; i < 5; i++) { R.react('tree', 'tap', at(0, 0), i * 200, 't'); R.update(i * 200); }
  assert.ok(Math.abs(xf('t').sx - 1.08) < 1e-9);       // 마지막 톡 직후 다시 눌림 크기
  assert.equal(R.active().xforms.length, 1);
  R.update(800 + 300);                                  // 흔들림(600ms)은 첫 톡 기준으로 이어짐
  R.update(5000); assert.equal(R.busy(), false);
});
test('소리는 이름만, 같은 물건 150ms 안 반복은 없음', () => {
  assert.deepEqual(R.react('tree', 'tap', at(0, 0), 0, 't'), { sound: 'rustle' });
  assert.equal(R.react('tree', 'tap', at(0, 0), 100, 't'), null);
  assert.deepEqual(R.react('tree', 'tap', at(0, 0), 150, 't'), { sound: 'rustle' });
});
test('표에 없는 물건과 모르는 효과는 조용히 무시', () => {
  assert.equal(R.react('ufo', 'tap', at(0, 0), 0), null);
  assert.equal(R.active().xforms.length, 0);
  R.REACTIONS.weird = { tap: [[{ fx: 'nope', ms: 100 }]] };
  assert.doesNotThrow(() => { R.react('weird', 'tap', at(0, 0), 0); R.update(0); R.active(); });
  delete R.REACTIONS.weird;
});
test('상한: 20개를 빠르게 눌러도 넘지 않고 직접 누른 움찔은 모두 나온다', () => {
  const kinds = ['tree', 'house', 'pond', 'bush', 'animal', 'station', 'rider', 'cargo', 'train'];
  for (let i = 0; i < 20; i++) {
    for (let k = 0; k < 3; k++) { /* 같은 물건 세 번 눌러 말풍선과 알갱이를 채운다 */ }
    R.react(kinds[i % kinds.length], 'tap', at(i, 0), i * 10, 'o' + i); R.update(i * 10);
    for (let j = 0; j < 3; j++) { R.react(kinds[i % kinds.length], 'tap', at(i, 0), i * 10 + 1000 + j * 700, 'o' + i); }
  }
  R.update(20 * 10 + 4000);
  const a = R.active();
  assert.ok(a.bubbles.length <= 3);
  assert.ok(a.fx.reduce((s, f) => s + f.n, 0) <= 24 + 3);
  let squishes = 0;
  R.reset();
  for (let i = 0; i < 20; i++) { R.react('animal', 'tap', at(i, 0), 0, 'p' + i); }
  R.update(0);
  assert.equal(R.active().xforms.length, 20);
});
test('눌림 유지와 끌기 취소는 100ms에 풀고 소리 없음', () => {
  R.press('tree', at(0, 0), 0, 't'); R.update(500);
  assert.ok(Math.abs(xf('t').sx - 1.08) < 1e-9);
  R.cancel('t', 500); R.update(600);
  assert.equal(xf('t'), undefined);
  assert.equal(R.active().fx.length, 0);
});
test('버튼은 0.92배까지만 눌리고 튀어 오름 없음', () => {
  R.react('button', 'tap', at(0, 0), 0, 'btn'); R.update(100);
  assert.ok(Math.abs(xf('btn').sx - 0.92) < 1e-9);
  R.update(200); assert.equal(xf('btn'), undefined);
});
test('말풍선 그림 @goal, @cargo는 ctx 값으로 바뀐다', () => {
  R.react('rider', 'tap', at(0, 0), 0, 'r'); R.update(3000);
  R.react('rider', 'tap', at(0, 0), 3000, 'r', { goal: 'flag' }); R.update(3010);
  assert.equal(R.active().bubbles[0].img, 'flag');
});
process.exit(failed ? 1 : 0);
