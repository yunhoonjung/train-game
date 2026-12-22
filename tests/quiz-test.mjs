// 문제 규칙 시험. 사용법: node tests/quiz-test.mjs (시드 난수, 의존성 없음). 명세: docs/EDU.md 4-3, 5, 7, 9절
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const Q = require('../js/quiz.js');
const S = require('../js/store.js');
let failed = 0;
function test(name, fn) {
  try { fn(); console.log('PASS ' + name); }
  catch (e) { failed++; console.log('FAIL ' + name + '\n' + e.stack); }
}

const SPROUT = ['S1', 'S2', 'S3', 'S4'], TREE = ['T1', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'T8', 'T9'];
const ALL = SPROUT.concat(TREE);
const inR = (x, lo, hi) => Number.isInteger(x) && x >= lo && x <= hi;
// 문서(EDU 7-2)를 그대로 옮긴 독립 검사. 코드의 표를 쓰지 않는다
const DOC = {
  S1: p => p.op === '+' && inR(p.a, 1, 4) && inR(p.b, 1, 4) && p.ans <= 5,
  S2: p => p.op === '+' && inR(p.a, 1, 9) && inR(p.b, 1, 9) && p.ans <= 10,
  S3: p => p.op === '-' && inR(p.a, 1, 10) && inR(p.b, 1, p.a) && inR(p.ans, 0, 9),
  S4: p => DOC.S2(p) || DOC.S3(p),
  T1: p => p.op === '+' && inR(p.a, 2, 9) && inR(p.b, 2, 9) && inR(p.ans, 11, 18),
  T2: p => p.op === 'x' && [2, 5, 10].includes(p.a) && inR(p.b, 1, 5),
  T3: p => (p.op === 'x' && [2, 5, 10].includes(p.a) && inR(p.b, 1, 9)) ||
           (p.op === '-' && inR(p.a, 11, 18) && inR(p.b, 2, 9) && (p.a % 10) < p.b),
  T4: p => p.op === 'x' && [2, 3, 4, 5, 10].includes(p.a) && inR(p.b, 1, 9),
  T5: p => p.op === 'x' && inR(p.a, 2, 9) && inR(p.b, 2, 9),
  T6: p => p.op === '\u00f7' && inR(p.b, 2, 9) && inR(p.ans, 2, 9) && p.a === p.b * p.ans,
  T7: p => (p.op === '+' && inR(p.a, 10, 80) && inR(p.b, 10, 80) && p.ans <= 99) || (p.op === '-' && inR(p.a, 20, 99) && inR(p.b, 10, p.a) && p.ans >= 1),
  T8: p => (p.op === 'x' && inR(p.a, 10, 30) && inR(p.b, 2, 5)) || (p.op === '\u00f7' && inR(p.a, 10, 50) && inR(p.b, 2, 5) && p.a === p.b * p.ans),
  T9: p => (p.op === 'x' && inR(p.a, 10, 99) && inR(p.b, 2, 9)) || (p.op === '\u00f7' && inR(p.a, 10, 99) && inR(p.b, 2, 9) && p.a === p.b * p.ans)
};
const solve = p => p.op === '+' ? p.a + p.b : p.op === '-' ? p.a - p.b : p.op === '\u00f7' ? p.a / p.b : p.a * p.b;
const groupOf = lv => lv[0] === 'S' ? SPROUT : TREE;
function expectLv(tier, lv) {
  const g = groupOf(lv), i = g.indexOf(lv);
  if (tier === 'easy') return i === 0 ? [lv, 'floor'] : [g[i - 1], 'level'];
  if (tier === 'hard') return i === g.length - 1 ? [lv, 'ceil'] : [g[i + 1], 'level'];
  return [lv, 'level'];
}
function kidAt(lv) { return { lv, ok: 0, miss: 0, recent: [], pos: [] }; }

function checkCard(c) {
  const hi = c.lv[0] === 'S' ? 10 : 900;
  assert.equal(c.ans, solve(c), 'ans');
  assert.ok(DOC[c.lv](c), 'doc range ' + c.key + ' ' + c.lv);
  if (c.src === 'floor' && c.lv === 'S1') assert.ok(c.ans <= 3, 'S1 floor sum<=3');
  if (c.src === 'ceil' && c.lv === 'T9') assert.ok(c.b >= 6 && c.a >= 50, 'T9 ceil b 6~9, a 50~99');
  if (c.src === 'ceil') assert.equal(c.pic, 'none');
  if (c.lv[0] === 'S') assert.ok(inR(c.ans, 0, 10), 'sprout ans');
  assert.equal(c.choices.length, 3);
  assert.equal(new Set(c.choices).size, 3, 'distinct ' + c.choices);
  assert.ok(c.choices.includes(c.ans));
  c.choices.forEach(v => assert.ok(inR(v, 0, hi), 'choice range ' + v));
  assert.equal(c.gain, { easy: 5, mid: 7, hard: 10 }[c.tier]);
}

test('단계마다 1만 번 카드 3장: 범위, 정답, 보기, 단계 L-1/L/L+1, 3장 중복 0, 최근 6 중복 0, 정답 자리 3연속 0', () => {
  for (const lv of ALL) {
    const rng = Q.makeRng(1000 + ALL.indexOf(lv));
    let kid = kidAt(lv), posRun = [], recentHit = 0, floorHit = 0, floorSame = 0, ops = {};
    for (let n = 0; n < 10000; n++) {
      const before = kid.recent.slice();
      const r = Q.cards(kid, rng);
      assert.equal(r.cards.length, 3);
      assert.deepEqual(r.cards.map(c => c.tier), ['easy', 'mid', 'hard']);
      assert.equal(new Set(r.cards.map(c => c.key)).size, 3, 'window dup');
      r.cards.forEach(c => {
        checkCard(c);
        assert.deepEqual([c.lv, c.src], expectLv(c.tier, lv));
        // S1 맨 아래 쉬움(합<=3)은 문제가 3개뿐이라 최근 6을 다 피할 수 없다. 대신 따로 센다
        if (before.includes(c.key)) { if (c.src === 'floor' && c.lv === 'S1') floorHit++; else recentHit++; }
        if (c.src === 'floor' && c.lv === 'S1' && before.length >= 3 && before[before.length - 3] === c.key) floorSame++;
        if (c.tier === 'mid') ops[c.op] = (ops[c.op] || 0) + 1;
        posRun.push(c.choices.indexOf(c.ans));
        const k = posRun.length;
        if (k >= 3) assert.ok(!(posRun[k - 1] === posRun[k - 2] && posRun[k - 2] === posRun[k - 3]), 'pos run');
      });
      assert.deepEqual(kid.recent, before, '입력 불변');
      kid = r.kid;
      assert.ok(kid.recent.length <= 6);
    }
    assert.equal(recentHit, 0, lv + ' recent hit');
    if (lv === 'S1') console.log('  info: S1 맨 아래 쉬움 최근 6 겹침 ' + floorHit + '/10000, 직전 창 쉬움과 같음 ' + floorSame);
    if (lv === 'S4' || lv === 'T3') {   // 반반 섞기
      const v = Object.values(ops);
      assert.equal(v.length, 2); assert.ok(Math.min(...v) > 4000, lv + ' half ' + JSON.stringify(ops));
    }
  }
});

test('같은 seed = 같은 카드, 입력 상태 불변', () => {
  const k = kidAt('T2'), snap = JSON.stringify(k);
  const a = Q.cards(k, Q.makeRng(7)), b = Q.cards(k, Q.makeRng(7));
  assert.deepEqual(a, b);
  assert.equal(JSON.stringify(k), snap);
});

test('judge: 틀림 0/1/2번 -> 보상 n/n/0, 2번째 틀림은 fail', () => {
  const c = Q.cards(kidAt('S2'), Q.makeRng(3)).cards[1];
  const wrong = c.choices.find(v => v !== c.ans);
  assert.deepEqual([Q.judge(c, c.ans).result, Q.judge(c, c.ans).gain, Q.judge(c, c.ans).first], ['ok', 7, true]);
  const v1 = Q.judge(c, wrong);
  assert.deepEqual([v1.result, v1.gain, v1.first, v1.card.misses], ['retry', 0, true, 1]);
  const ok2 = Q.judge(v1.card, c.ans);
  assert.deepEqual([ok2.result, ok2.gain, ok2.first], ['ok', 7, false]);
  const v2 = Q.judge(v1.card, wrong);
  assert.deepEqual([v2.result, v2.gain, v2.first], ['fail', 0, false]);
  assert.equal(c.misses, 0, '원본 불변');
});

test('reissue: 같은 난이도 새 문제, 다시 맞히면 n. 2번 실패 뒤 쉬움은 그림 세기(합<=5, 그림 항상)', () => {
  const rng = Q.makeRng(11);
  for (const lv of ALL) {
    let r = Q.cards(kidAt(lv), rng);
    for (const c of r.cards) {
      const n = Q.reissue(r.kid, c, rng, { fails: 1 });
      assert.notEqual(n.card.key, c.key);
      assert.deepEqual([n.card.tier, n.card.lv, n.card.src, n.card.misses], [c.tier, c.lv, c.src, 0]);
      checkCard(n.card);
      assert.equal(Q.judge(n.card, n.card.ans).gain, c.gain);
    }
    const easy = Q.reissue(r.kid, r.cards[0], rng, { fails: 2 }).card;
    assert.deepEqual([easy.src, easy.op, easy.pic, easy.gain], ['rescue', '+', 'always', 5]);
    assert.ok(easy.ans <= 5);
    const w = Q.cards(r.kid, rng, { fails: 2 }).cards[0];
    assert.deepEqual([w.src, w.pic], ['rescue', 'always']); assert.ok(w.ans <= 5 && w.op === '+');
    assert.equal(Q.cards(r.kid, rng, { fails: 1 }).cards[0].src, expectLv('easy', lv)[1]);
  }
});

function play(kid, tier, right, first) {
  const c = Q.cards(kid, Q.makeRng(5)).cards[{ easy: 0, mid: 1, hard: 2 }[tier]];
  const wrong = c.choices.find(v => v !== c.ans);
  let card = c;
  if (!first) card = Q.judge(c, wrong).card;
  return Q.after(kid, c, Q.judge(card, right ? c.ans : wrong));
}

test('오르내림: 보통 첫 고르기 3연속 +1, 2연속 -1, 경계 밖 안 나감, 쉬움 영향 0, 어려움 맞힘 +1 연속', () => {
  let k = kidAt('S1');
  k = play(k, 'mid', true, true); k = play(k, 'mid', true, true);
  assert.deepEqual([k.lv, k.ok], ['S1', 2]);
  k = play(k, 'mid', true, true); assert.deepEqual([k.lv, k.ok], ['S2', 0]);
  k = play(k, 'mid', false, true); k = play(k, 'mid', false, true); assert.deepEqual([k.lv, k.miss], ['S1', 0]);
  k = play(k, 'mid', false, true); k = play(k, 'mid', false, true); assert.equal(k.lv, 'S1', '아래 경계');
  let t = kidAt('T9');
  for (let i = 0; i < 6; i++) t = play(t, 'mid', true, true);
  assert.equal(t.lv, 'T9', '위 경계');
  let e = kidAt('S3');
  for (let i = 0; i < 5; i++) e = play(e, 'easy', i % 2 === 0, true);
  assert.deepEqual(e, kidAt('S3'), '쉬움 영향 0');
  let h = kidAt('T2');
  h = play(h, 'hard', true, true); h = play(h, 'mid', true, true); h = play(h, 'hard', true, true);
  assert.equal(h.lv, 'T3', '어려움 맞힘이 연속에 더해짐');
  let h2 = kidAt('T2');
  h2 = play(h2, 'hard', false, true); assert.deepEqual(h2, kidAt('T2'), '어려움 틀림 영향 0');
  let s = kidAt('S2');
  s = play(s, 'mid', true, false); assert.deepEqual(s, kidAt('S2'), '두 번째 고르기는 안 셈');
  const sw = Q.switchKid(Q.setKid(Q.normalize({ kids: { tree: { lv: 'T2' } } }), { lv: 'S3', ok: 1, miss: 0, recent: [], pos: [] }));
  assert.deepEqual([sw.cur, Q.kid(sw).lv, sw.kids.sprout.lv], ['tree', 'T2', 'S3']);
});

test('보상: 최대치(레일 30, 물건 10), 넘침 버림, 가득', () => {
  let e = Q.normalize(null);
  assert.deepEqual([e.rail, e.obj], [20, 6]);
  let r = Q.reward(e, 'rail', 7); assert.deepEqual([r.edu.rail, r.added, r.wasted], [27, 7, 0]);
  r = Q.reward(r.edu, 'rail', 10); assert.deepEqual([r.edu.rail, r.added, r.wasted], [30, 3, 7]);
  assert.ok(Q.isFull(r.edu, 'rail')); assert.ok(!Q.isFull(r.edu, 'obj'));
  r = Q.reward(r.edu, 'rail', 5); assert.deepEqual([r.edu.rail, r.added, r.wasted], [30, 0, 5]);
  r = Q.reward(e, 'obj', 10); assert.deepEqual([r.edu.obj, r.added, r.wasted, r.edu.rail], [10, 4, 6, 20]);
  assert.ok(Q.isFull(r.edu, 'obj'));
  assert.equal(e.rail, 20, '원본 불변');
  assert.equal(Q.reward(e, 'rail', -3).edu.rail, 20);
});

test('normalize: 없음, 깨짐, 범위 밖, 모르는 lv, v:1, 원본 불변, 두 번 해도 같음', () => {
  const def = { v: 2, cur: 'sprout', rail: 20, obj: 6, kids: { sprout: kidAt('S1'), tree: kidAt('T1') } };
  for (const bad of [undefined, null, 'x', 5, [], { v: 'q' }, { kids: 'z' }]) assert.deepEqual(Q.normalize(bad), def);
  let n = Q.normalize({ rail: 'x', obj: 999, cur: 'cat', kids: { sprout: { lv: 'Z9', ok: 'a', miss: -1, recent: 'q' }, tree: { lv: 'S2' } } });
  assert.deepEqual([n.rail, n.obj, n.cur, n.kids.sprout.lv, n.kids.tree.lv, n.kids.sprout.ok, n.kids.sprout.miss], [20, 10, 'sprout', 'S1', 'T1', 0, 0]);
  n = Q.normalize({ v: 2, rail: 999, obj: -4 }); assert.deepEqual([n.rail, n.obj], [30, 0]);
  n = Q.normalize({ v: 2, rail: NaN, obj: Infinity }); assert.deepEqual([n.rail, n.obj], [20, 6]);
  n = Q.normalize({ v: 2, rail: 12.7, cur: 'tree', kids: { tree: { lv: 'T3', ok: 2, miss: 1, recent: ['2x3', 7, '1+1', '<b>', '3-1'], pos: [1, 5, 2] } } });
  assert.deepEqual([n.rail, n.cur, n.kids.tree.lv, n.kids.tree.ok, n.kids.tree.miss], [12, 'tree', 'T3', 2, 1]);
  assert.deepEqual(n.kids.tree.recent, ['2x3', '1+1', '3-1']); assert.deepEqual(n.kids.tree.pos, [1, 2]);
  assert.equal(Q.normalize({ kids: { tree: { ok: 3 } } }).kids.tree.ok, 0, '연속은 문턱 미만');
  const long = { kids: { sprout: { recent: ['1+1', '1+2', '1+3', '1+4', '2+1', '2+2', '2+3', '3+1'] } } };
  assert.deepEqual(Q.normalize(long).kids.sprout.recent, ['1+3', '1+4', '2+1', '2+2', '2+3', '3+1']);
  const v1 = { v: 1, rail: 3, obj: 1, stars: 9, kids: { sprout: { lv: 'S3', ok: 1 }, tree: { lv: 'T2' } } }, snap = JSON.stringify(v1);
  n = Q.normalize(v1);
  assert.deepEqual([n.v, n.rail, n.obj, n.kids.sprout.lv, n.kids.sprout.ok, n.kids.tree.lv, 'stars' in n], [2, 20, 6, 'S3', 1, 'T2', false]);
  assert.equal(JSON.stringify(v1), snap);
  const any = { v: 2, rail: 4, kids: { sprout: { lv: 'S4', recent: ['5-2'] } } };
  assert.deepEqual(Q.normalize(Q.normalize(any)), Q.normalize(any));
  assert.deepEqual(Q.normalize(JSON.parse(JSON.stringify(Q.normalize(any)))), Q.normalize(any));
  // 정리된 상태로 카드가 바로 만들어진다
  checkCard(Q.cards(Q.kid(Q.normalize({ kids: { sprout: { lv: 'S4' } } })), Q.makeRng(2)).cards[2]);
});

test('store.js: meta.edu 보존 확인(코드는 고치지 않음). 모르는 다른 키도 기록', () => {
  const d = {};
  const fake = { getItem: k => (k in d ? d[k] : null), setItem: (k, v) => { d[k] = String(v); }, removeItem: k => { delete d[k]; } };
  const edu = Q.normalize({ rail: 13, kids: { tree: { lv: 'T3' } } });
  assert.equal(S.open(fake).setMeta({ edu, foo: 1 }), true);
  const m1 = S.open(fake).meta();   // 새로 열어 저장소에서 읽음
  assert.deepEqual(m1.edu, edu);
  const s2 = S.open(fake); s2.setMeta({ name: 'x' });          // 다른 키를 고쳐도 edu는 남는다
  assert.deepEqual(S.open(fake).meta().edu, edu);
  console.log('  info: 모르는 키 foo 보존 = ' + ('foo' in S.open(fake).meta()));
});

if (failed) { console.log(failed + ' FAILED'); process.exit(1); }
console.log('ALL PASS');
