// 보급상자 난이도(정답률 반영) 시험. 사용법: node tests/quiz-difficulty-test.mjs (시드 난수, 의존성 없음)
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const Q = require('../js/quiz.js');
const DIV = '\u00f7';
let failed = 0;
function test(name, fn) {
  try { fn(); console.log('PASS ' + name); } catch (e) { failed++; console.log('FAIL ' + name + '\n' + e.stack); }
}
const kidAt = (lv, extra) => Object.assign({ lv, ok: 0, miss: 0, recent: [], pos: [] }, extra || {});
const digits = n => String(Math.abs(n)).length;
const TREE = Q.GROUPS.tree.levels, TOP = TREE[TREE.length - 1], BOTTOM = Q.GROUPS.sprout.levels[0];

// 보통 카드 첫 고르기 한 번. right 맞힘/틀림
function answer(kid, right, tier) {
  const c = Q.cards(kid, Q.makeRng(9)).cards[{ easy: 0, mid: 1, hard: 2 }[tier || 'mid']];
  const pick = right ? c.ans : c.choices.find(v => v !== c.ans);
  return Q.after(kid, c, Q.judge(c, pick));
}

test('상수: 창 10, 올림 0.9, 내림 0.4', () => {
  assert.deepEqual([Q.ACC.window, Q.ACC.up, Q.ACC.down], [10, 0.9, 0.4]);
});

test('최소 단계 아래로 안 내려감(S1, T1 계속 틀림 100번)', () => {
  for (const lv of ['S1', 'T1']) {
    let k = kidAt(lv);
    for (let i = 0; i < 100; i++) k = answer(k, false);
    assert.equal(k.lv, lv);
  }
  let k = kidAt(BOTTOM);
  for (let i = 0; i < 100; i++) k = answer(k, false);
  const cs = Q.cards(k, Q.makeRng(3)).cards;
  cs.forEach(c => assert.ok(['+', '-'].includes(c.op) && c.a <= 10 && c.b <= 10, '최소는 한 자리 덧뺄셈 ' + c.key));
});

test('최대 단계 위로 안 올라감, 연속 정답 3번이면 한 단계 상승', () => {
  let k = kidAt(TOP);
  for (let i = 0; i < 100; i++) k = answer(k, true);
  assert.equal(k.lv, TOP);
  k = kidAt('T6');
  k = answer(k, true); k = answer(k, true);
  assert.equal(k.lv, 'T6');
  k = answer(k, true);
  assert.equal(k.lv, 'T7');
  assert.deepEqual([k.ok, k.hist], [0, []], '단계가 바뀌면 기록을 비움');
});

test('연속 오답 2번이면 하강', () => {
  let k = kidAt('T8');
  k = answer(k, false); assert.equal(k.lv, 'T8');
  k = answer(k, false); assert.equal(k.lv, 'T7');
});

test('번갈아 틀려도 최근 10문제 정답률 40% 이하면 하강, 50%는 유지, 90%는 상승', () => {
  const run = (pattern, lv) => { let k = kidAt(lv); for (const r of pattern) k = answer(k, r === 1); return k; };
  let k = run([0, 1, 1, 0, 1, 0, 1, 0, 1, 0], 'T5');   // 5/10 = 50%, 연속 규칙 없음
  assert.equal(k.lv, 'T5'); assert.equal(k.hist.length, 10);
  k = run([0, 1, 0, 1, 0, 1, 0, 1, 0, 0].map(x => x), 'T5');   // 끝이 연속 오답 2: 연속 규칙으로 하강
  assert.equal(k.lv, 'T4');
  k = run([1, 0, 1, 0, 0, 1, 0, 1, 0, 1], 'T5');   // 4/10 = 40%, 연속 규칙 없음
  assert.equal(k.lv, 'T4', '정답률 창 하강');
  k = run([1, 1, 0, 1, 1, 1, 1, 1, 1, 1], 'T2');   // 연속 3이 먼저 단계를 올려 창은 비워진다
  assert.ok(TREE.indexOf(k.lv) > TREE.indexOf('T2'));
  k = run([1, 0, 1, 0, 1, 0, 1, 0, 1, 0], 'T5'); assert.equal(k.lv, 'T5', '5/10 유지');
  // 창이 덜 찼으면(9개) 정답률만으로는 안 움직임
  k = run([1, 0, 1, 0, 1, 0, 1, 0, 1], 'T5'); assert.equal(k.lv, 'T5');
});

test('쉬움 카드와 어려움 오답은 기록에 안 들어감', () => {
  let k = kidAt('T4');
  k = answer(k, false, 'easy'); assert.equal(k.hist, undefined);
  k = answer(k, false, 'hard'); assert.equal(k.hist, undefined);
  k = answer(k, true, 'hard'); assert.deepEqual(k.hist, [1]);
});

test('단계별 문제 범위(명세): 두 자리 x 한 자리, 나눗셈 나누어떨어짐', () => {
  const stat = {};
  for (const lv of TREE) {
    const rng = Q.makeRng(500 + TREE.indexOf(lv));
    let kid = kidAt(lv);
    for (let n = 0; n < 3000; n++) {
      const r = Q.cards(kid, rng);
      kid = r.kid;
      for (const c of r.cards) {
        const s = stat[c.lv] = stat[c.lv] || { x: 0, d: 0, maxA: 0, minA: 999 };
        if (c.op === DIV) {
          assert.equal(c.a % c.b, 0, '나누어떨어짐 ' + c.key);
          assert.equal(c.a / c.b, c.ans);
          assert.ok(digits(c.b) === 1 && c.b >= 2 && c.ans >= 2 && c.a <= 99, '한 자리로 나눔, 두 자리 이내 ' + c.key);
          s.d++;
        }
        if (c.op === 'x') { assert.ok(digits(c.b) === 1 && c.a <= 99, '한 자리 곱 ' + c.key); s.x++; }
        if (['+', '-'].includes(c.op)) assert.ok(c.a <= 99 && c.b <= 99 && c.ans >= 0);
        assert.ok(c.ans >= 0 && c.ans <= 891);
        assert.equal(c.choices.length, 3); assert.equal(new Set(c.choices).size, 3);
        assert.ok(c.choices.includes(c.ans));
        assert.ok(c.choices.every(v => Number.isInteger(v) && v >= 0 && v <= 900));
      }
    }
  }
  // 최대 단계 T9 보통 카드는 두 자리 x 한 자리와 두 자리 ÷ 한 자리를 모두 낸다
  assert.ok(stat.T9.x > 500 && stat.T9.d > 500, JSON.stringify(stat.T9));
  assert.ok(stat.T6.d > 3000 && stat.T6.x === 0);
  const t9 = Q.LEVELS.T9.forms;
  assert.deepEqual(t9.map(f => f.op).sort(), ['x', DIV].sort());
  // 두 자리 곱 실제 출현
  const rng = Q.makeRng(77); let two = 0, kid = kidAt('T9');
  for (let n = 0; n < 500; n++) { const r = Q.cards(kid, rng); kid = r.kid; r.cards.forEach(c => { if (c.op === 'x' && c.a >= 10 && c.a * c.b >= 100) two++; }); }
  assert.ok(two > 100, '두 자리 x 한 자리 출현 ' + two);
  console.log('  info: T9 x/' + DIV + ' = ' + stat.T9.x + '/' + stat.T9.d + ', 두 자리 곱 ' + two + '/1500');
});

test('이전 저장 호환: hist 없음/깨짐 -> 정상, 있으면 보존, 두 번 정리해도 같음', () => {
  let n = Q.normalize({ v: 2, rail: 5, kids: { tree: { lv: 'T4', ok: 1, miss: 0, recent: ['2x3'] } } });
  assert.equal('hist' in n.kids.tree, false);
  assert.equal(Q.cards(Q.kid(n), Q.makeRng(1)).cards.length, 3);
  n = Q.normalize({ kids: { tree: { lv: 'T9', hist: [1, 0, 2, 'a', null, 1] } } });
  assert.deepEqual(n.kids.tree.hist, [1, 0, 1]); assert.equal(n.kids.tree.lv, 'T9');
  n = Q.normalize({ kids: { tree: { hist: 'zz' } } }); assert.equal('hist' in n.kids.tree, false);
  n = Q.normalize({ kids: { tree: { hist: new Array(30).fill(1) } } }); assert.equal(n.kids.tree.hist.length, 10);
  assert.deepEqual(Q.normalize(Q.normalize(n)), n);
  const m = Q.normalize({ kids: { tree: { recent: ['12' + DIV + '3', '45x6', '9-3', 'x'] } } });
  assert.deepEqual(m.kids.tree.recent, ['12' + DIV + '3', '45x6', '9-3']);
  assert.equal(Q.normalize({ kids: { tree: { lv: 'T10' } } }).kids.tree.lv, 'T1');
});

test('같은 시드 = 같은 카드(나눗셈 포함)', () => {
  const a = Q.cards(kidAt('T9'), Q.makeRng(42)), b = Q.cards(kidAt('T9'), Q.makeRng(42));
  assert.deepEqual(a, b);
});

if (failed) { console.log(failed + ' FAILED'); process.exit(1); }
console.log('ALL PASS');
