// 저장 시험. 사용법: node tests/store-test.mjs (가짜 저장소, 의존성 없음)
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';

const S = createRequire(import.meta.url)('../js/store.js');
let failed = 0;
function test(name, fn) {
  try { fn(); console.log('PASS ' + name); }
  catch (e) { failed++; console.log('FAIL ' + name + '\n' + e.stack); }
}
// 글자 수 한도(quota)와 예외 강제(throwAll)를 가진 가짜 localStorage
function fake(quota) {
  const d = {};
  const o = {
    d, throwAll: false,
    getItem: k => (k in d ? d[k] : null),
    removeItem: k => { delete d[k]; },
    setItem(k, v) {
      if (o.throwAll) throw new Error('quota');
      let total = String(v).length;
      for (const key in d) if (key !== k) total += d[key].length;
      if (quota && total > quota) throw new Error('quota');
      d[k] = String(v);
    }
  };
  return o;
}
function mulberry(a) { return () => { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
function parts(nPieces, rnd, size, t) {
  const w = size || 20, p = [], seen = {};
  while (p.length < nPieces * 4) {
    const x = Math.floor(rnd() * w), y = Math.floor(rnd() * w);
    if (seen[y * w + x]) continue;
    seen[y * w + x] = 1; p.push(x, y, Math.floor(rnd() * 12), Math.floor(rnd() * 4));
  }
  return { logic: { p, fx: [], st: [{ x: 1, y: 1, i: 2, n: 'a' }, { x: 2, y: 3, i: 0, n: '' }], sw: [[3, 3, 1]],
      tr: [{ k: 'steam', x: 1.5, y: 1.5, from: 0, run: 1, sp: 0 }] },
    riders: { q: [[{ k: 'p', l: 0, to: [5, 5] }], []], c: [4, 0], on: [[{ k: 'c', l: 1, to: null }]] },
    cam: [3.5, 4.5, 40], fun: { a: 1 }, extra: { shape: 'square', w, h: w, t: t || 1000, deco: [['pond', 1, 2]], gap: [[7, 7]] } };
}
const work = (n, t) => S.pack(parts(n || 5, mulberry(7), 20, t));
const roundtrip = pr => S.unpack(JSON.parse(JSON.stringify(S.pack(pr))));

test('무작위 작품 200개 저장-읽기 동일', () => {
  const rnd = mulberry(1);
  for (let i = 0; i < 200; i++) {
    const pr = parts(1 + Math.floor(rnd() * 60), rnd, 30);
    const back = roundtrip(pr);
    assert.deepEqual(back.logic, pr.logic); assert.deepEqual(back.riders, pr.riders);
    assert.deepEqual(back.cam, pr.cam); assert.equal(back.dropped, 0);
  }
});

test('10칸 가득: 새 판/복사는 -1, 기존 내용 그대로', () => {
  const s = S.open(fake());
  for (let i = 0; i < 10; i++) assert.equal(s.write(s.firstEmpty(), work(5 + i, 100 + i)), true);
  assert.equal(s.firstEmpty(), -1);
  const before = JSON.stringify([...Array(10).keys()].map(i => s.read(i).work));
  assert.equal(s.copy(3), -1);
  assert.equal(JSON.stringify([...Array(10).keys()].map(i => s.read(i).work)), before);
  assert.ok(s.list().every(e => e.state === 'ok'));
});

test('껐다 켜기: 새 store가 같은 내용과 메타를 읽음', () => {
  const f = fake(), a = S.open(f);
  a.write(2, work(9, 500)); a.setMeta({ snd: 2, name: '아이', cur: 2, seen: { draw: 1 }, edu: { v: 1, cur: 'sprout' } });
  const b = S.open(f), m = b.meta();
  assert.deepEqual(b.read(2).work, a.read(2).work);
  assert.equal(m.snd, 2); assert.equal(m.cur, 2); assert.equal(m.seen.draw, 1); assert.equal(m.edu.cur, 'sprout');
  assert.equal(b.list()[0].state, 'empty'); assert.equal(b.list()[2].t, 500);
});

test('큰 작품 128x128 가득', () => {
  const pr = parts(0, mulberry(1), 128), p = [];
  for (let y = 0; y < 128; y++) for (let x = 0; x < 128; x++) p.push(x, y, (x + y) % 12, (x * y) % 4);
  pr.logic.p = p; pr.extra.w = pr.extra.h = 128;
  const s = S.open(fake()); assert.equal(s.write(0, S.pack(pr)), true);
  const back = S.unpack(s.read(0).work);
  assert.deepEqual(back.logic.p, p); assert.equal(back.dropped, 0);
  assert.ok(JSON.stringify(S.pack(pr)).length < 400000);
});

test('손상: 사본으로 열기, 사본도 없으면 broken이고 덮어쓰지 않음', () => {
  const f = fake(), s = S.open(f);
  s.write(0, work(5, 10)); s.read(0);                   // 사본 생성
  f.d['tg.w.0'] = '{"v":1,"shape"';
  const s2 = S.open(f);
  assert.equal(s2.list()[0].state, 'ok');
  const r = s2.read(0); assert.equal(r.recovered, true); assert.equal(r.state, 'ok');
  f.d['tg.w.1'] = 'garbage';
  const s3 = S.open(f);
  assert.equal(s3.list()[1].state, 'broken'); assert.equal(s3.read(1).state, 'broken');
  assert.equal(s3.write(1, work(3)), false); assert.equal(f.d['tg.w.1'], 'garbage');
  assert.equal(s3.firstEmpty(), 2);                     // 깨진 칸도 찬 칸
  assert.equal(s3.remove(1), true); assert.equal(s3.firstEmpty(), 1);
});

test('손상: 필수 항목 누락, 일부 조각만 이상, 새 버전', () => {
  const f = fake();
  f.d['tg.w.0'] = JSON.stringify({ v: 1, shape: 'square', w: 10, h: 10 });          // p 없음
  f.d['tg.w.1'] = JSON.stringify({ v: 1, shape: 'square', w: 4, h: 4, t: 5,
    p: [0, 0, 0, 0, 0, 0, 1, 0, 9, 9, 0, 0, 1, 1, 99, 0, 2, 2, 0, 7, 3, 3, 1, 3], st: 'bad', sw: [[1, 1, 0], 'x'], tr: [{ bad: 1 }] });
  f.d['tg.w.2'] = JSON.stringify({ v: S.VERSION + 1, t: 77 });
  const s = S.open(f), l = s.list();
  assert.equal(l[0].state, 'broken'); assert.equal(l[1].state, 'ok'); assert.equal(l[2].state, 'newer');
  const pr = S.unpack(s.read(1).work);
  assert.deepEqual(pr.logic.p, [0, 0, 0, 0, 3, 3, 1, 3]);   // 겹침, 판 밖, 모르는 종류, r 범위 밖 제거
  assert.deepEqual(pr.logic.st, []); assert.equal(pr.logic.sw.length, 1); assert.equal(pr.logic.tr.length, 0);
  assert.equal(s.read(2).state, 'newer'); assert.equal(s.write(2, work()), false);
  assert.equal(S.unpack({ v: S.VERSION + 1 }), null); assert.equal(S.unpack(null), null);
});

test('손상된 메타: 기본값, cur는 가장 최근 칸', () => {
  const f = fake(), a = S.open(f);
  a.write(1, work(3, 100)); a.write(4, work(3, 900)); a.write(6, work(3, 300));
  f.d['tg.meta'] = '{"v":1,"snd"';
  const m = S.open(f).meta();
  assert.equal(m.cur, 4); assert.equal(m.snd, 1); assert.equal(m.name, ''); assert.equal(m.edu, null);
  f.d['tg.meta'] = JSON.stringify({ v: 1, cur: 99, snd: 9, name: 'x'.repeat(50), edu: 'oops' });
  const m2 = S.open(f).meta();
  assert.equal(m2.cur, 0); assert.equal(m2.snd, 1); assert.equal(m2.name.length, 20); assert.equal(m2.edu, null);
});

test('용량 초과: 이전 저장 유지, 사본을 비워 재시도, 끝내 실패하면 failed', () => {
  const small = work(5, 1), big = work(40, 2);
  const size = JSON.stringify(small).length;
  const f = fake(size * 2 + 50), s = S.open(f);
  assert.equal(s.write(0, small), true); s.read(0);          // w.0 + b.0
  s.write(1, small); s.read(1);                               // 한도 부근
  const prev = f.d['tg.w.0'];
  assert.equal(s.write(0, big), false);                       // 사본을 지워도 모자람
  assert.equal(f.d['tg.w.0'], prev); assert.equal(s.failed(), true);
  assert.deepEqual(s.read(0).work.p.length, big.p.length);    // 이번 내용은 메모리에 있음
  assert.equal(s.write(0, small), true); assert.equal(s.failed(), false);
  const g = fake(); g.throwAll = true;                        // 아예 못 씀
  const s2 = S.open(g);
  assert.equal(s2.write(0, small), false); assert.equal(s2.failed(), true);
  assert.equal(s2.read(0).state, 'ok'); assert.equal(s2.setMeta({ snd: 2 }), false); assert.equal(s2.meta().snd, 2);
  const s3 = S.open(null); assert.equal(s3.write(0, small), false); assert.equal(s3.read(0).state, 'ok');
});

test('사본 비우기는 지금 칸이 아닌 오래된 사본부터', () => {
  const w1 = work(5, 1), w2 = work(5, 2), size = JSON.stringify(w1).length;
  const f = fake(size * 3 + 4), s = S.open(f);
  s.write(0, w1); s.read(0); s.write(1, w2); s.read(1);        // w0 b0 w1 (b1은 못 들어감)
  const bigger = work(5, 3); bigger.p.push(30, 30, 0, 0);
  assert.ok(f.d['tg.b.0'] !== undefined);
  assert.equal(s.write(1, bigger), true);
  assert.equal(f.d['tg.b.0'], undefined);
  assert.ok(f.d['tg.w.0']);
});

test('새 판, 복사, 지우기, 되돌리기', () => {
  const s = S.open(fake()); s.write(0, work(5, 10));
  const c = s.copy(0); assert.equal(c, 1);
  assert.deepEqual(s.read(1).work.p, s.read(0).work.p); assert.ok(s.list()[1].t >= 0);
  assert.equal(s.remove(0), true); assert.equal(s.list()[0].state, 'empty'); assert.equal(s.firstEmpty(), 0);
  assert.equal(s.restore(), 0); assert.equal(s.read(0).state, 'ok'); assert.equal(s.restore(), -1);
  s.remove(0); s.write(0, work(2)); assert.equal(s.restore(), 2);   // 자리가 찼으면 다른 빈 칸
});

test('fx(처음 판 칸)는 저장에 실리고, 없으면 빈 배열, 이상한 쌍은 빠진다', () => {
  const pt = parts(3, mulberry(7)); pt.logic.fx = [1, 1, 2, 2];
  const w = S.pack(pt); assert.deepEqual(S.unpack(w).logic.fx, [1, 1, 2, 2]);
  const old = JSON.parse(JSON.stringify(w)); delete old.fx; assert.deepEqual(S.unpack(old).logic.fx, []);
  const bad = JSON.parse(JSON.stringify(w)); bad.fx = [1, 1, 'x', 2, 999, 0, 5]; assert.deepEqual(S.unpack(bad).logic.fx, [1, 1]);
  bad.fx = 'zz'; assert.deepEqual(S.unpack(bad).logic.fx, []);
});
test('이전 형식(tests/save-v1.json) 불러오기', () => {
  const w = JSON.parse(fs.readFileSync(new URL('./save-v1.json', import.meta.url), 'utf8'));
  const f = fake(); f.d['tg.w.3'] = JSON.stringify(w);
  const s = S.open(f); assert.equal(s.list()[3].state, 'ok');
  const pr = S.unpack(s.read(3).work);
  assert.equal(pr.dropped, 0); assert.equal(pr.logic.p.length, 24); assert.equal(pr.logic.st[0].n, '');
  assert.deepEqual(pr.riders.q[0], w.st[0].q); assert.deepEqual(pr.riders.on[0], []); assert.deepEqual(pr.cam, [67.5, 64.5, 68]);
  assert.deepEqual(pr.extra.gap, [[72, 64], [73, 64]]);
  assert.deepEqual(S.pack(pr).p, w.p);
  // 항목이 빠진 v1은 기본값으로 열림
  const min = S.unpack({ v: 1, shape: 'square', w: 5, h: 5, p: [] });
  assert.deepEqual(min.logic.st, []); assert.equal(min.cam, null); assert.deepEqual(min.extra.deco, []);
});

test('이전 형식 변환 사슬(UPGRADE)은 unpack 한 곳에서', () => {
  S.UPGRADE[0] = null;
  const old = { v: 1, shape: 'square', w: 3, h: 3, p: [1, 1, 0, 0] };
  assert.ok(S.unpack(old));
  assert.equal(S.unpack({ v: 0, shape: 'square', w: 3, h: 3, p: [] }), null);   // 변환 없는 옛 번호는 broken
  delete S.UPGRADE[0];
});

test('메타: 소리 비트, 부분 갱신', () => {
  const s = S.open(fake()), m = s.meta();
  assert.equal(m.snd, 1); assert.equal(m.name, ''); assert.deepEqual(m.seen, {});
  s.setMeta({ seen: { rotate: 1 } }); s.setMeta({ seen: { draw: 1 }, snd: 3 });
  assert.deepEqual(s.meta().seen, { rotate: 1, draw: 1 }); assert.equal(s.meta().snd, 3);
  s.setMeta({ snd: 77 }); assert.equal(s.meta().snd, 1);
});

test('scheduler: 1.5초 조용하면, 5초 상한, 30초 가벼운 변화, 긋는 중 미룸, 실패 재시도, flush', () => {
  let saves = 0, ok = true, busy = false, nowMs = 0;
  const sc = S.scheduler({ save: () => { saves++; return ok; }, busy: () => busy, now: () => nowMs });
  nowMs = 0; sc.markTrack(); sc.tick(1000); assert.equal(saves, 0); sc.tick(1500); assert.equal(saves, 1);
  sc.tick(9000); assert.equal(saves, 1);                       // 바뀐 게 없으면 저장 안 함
  for (let t = 10000; t <= 14900; t += 500) { nowMs = t; sc.markTrack(); sc.tick(t); }
  assert.equal(saves, 1);
  nowMs = 15000; sc.markTrack(); sc.tick(15000); assert.equal(saves, 2);   // 최대 5초
  nowMs = 20000; busy = true; sc.markTrack(); sc.tick(25000); assert.equal(saves, 2); busy = false;
  sc.tick(25001); assert.equal(saves, 3);
  nowMs = 30000; sc.markMinor(); sc.tick(59000); assert.equal(saves, 3); sc.tick(60000); assert.equal(saves, 4);
  ok = false; nowMs = 70000; sc.markTrack(); sc.tick(72000); assert.equal(saves, 5);
  sc.tick(80000); assert.equal(saves, 5); ok = true; sc.tick(82000); assert.equal(saves, 6);
  sc.tick(99000); assert.equal(saves, 6);
  nowMs = 100000; sc.markMinor(); assert.equal(sc.flush(), true); assert.equal(saves, 7);
  assert.equal(sc.flush(), true); assert.equal(saves, 7);
});

// 다중 칸 구조물(대형역, 역)의 보조 점유 aux와 기물 밑 레일 under가 저장 -> 읽기 -> load 뒤에도 남는다
test('aux/under 저장-읽기-load 왕복', () => {
  const L = createRequire(import.meta.url)('../js/logic.js');
  const g = L.createGame({ w: 30, h: 30 });
  for (let i = 0; i < 8; i++) g.place(5 + i, 5, 'straight', 0);
  assert.ok(g.place(7, 5, 'grandStation', 0));
  assert.ok(g.place(5, 12, 'station', 0));
  const d = g.dump();
  assert.ok(d.aux && d.aux.length && d.under && d.under.length);
  const work = JSON.parse(JSON.stringify(S.pack({ logic: d, riders: { q: [], c: [], on: [] }, cam: [0, 0, 1],
    extra: { shape: 'square', w: 30, h: 30, t: 1 } })));
  const g2 = L.createGame({ w: 30, h: 30 });
  assert.equal(g2.load(S.unpack(work).logic, { fixed: false }), 0);
  assert.deepEqual(g2.dump().aux, d.aux);
  assert.deepEqual(g2.dump().under, d.under);
  assert.deepEqual(g2.structureAt(9, 6), g.structureAt(9, 6));
  // 형이 틀린 aux/under는 빼고 나머지는 그대로 연다
  const bad = Object.assign({}, work, { aux: [1, 2, 'x', 4, 5], under: 7 });
  const lg = S.unpack(bad).logic;
  assert.ok(!('aux' in lg) && !('under' in lg) && lg.p.length === work.p.length);
});

// ---- 기차별 종류(v22): 저장 형식은 기차 항목의 선택 항목 style. 없으면 k(옛 전체 종류)로 채운다 ----
test('기차별 종류: 기차마다 다른 종류가 저장-읽기 뒤에도 남는다', () => {
  const L = createRequire(import.meta.url)('../js/logic.js');
  const g = L.createGame({ w: 30, h: 30 });
  for (let i = 0; i < 8; i++) g.place(5 + i, 5, 'straight', 0);
  g.addTrain({ x: 6, y: 5, style: 'steam' }); g.addTrain({ x: 10, y: 5, style: 'express' }); g.addTrain({ x: 8, y: 5, style: 'diesel' });
  const d = g.dump();
  const back = S.unpack(JSON.parse(JSON.stringify(S.pack({ logic: d, riders: { q: [], c: [], on: [[], [], []] }, cam: [0, 0, 1], extra: { shape: 'square', w: 30, h: 30, t: 1 } })))).logic;
  const g2 = L.createGame({ w: 30, h: 30 }); g2.load(back, { fixed: false });
  assert.deepEqual(g2.trains.map(t => t.style), ['steam', 'express', 'diesel']);
});
test('기차별 종류: style 없는 예전 저장은 k로 채우고 기차마다 따로 읽는다', () => {
  const L = createRequire(import.meta.url)('../js/logic.js');
  const old = S.unpack(JSON.parse(JSON.stringify(S.pack({ logic: { p: [3, 3, 0, 0, 4, 3, 0, 0, 5, 3, 0, 0], fx: [], st: [], sw: [],
    tr: [{ k: 'diesel', x: 3, y: 3, from: 0, run: 0, sp: 0 }, { k: 'fast', x: 5, y: 3, from: 0, run: 0, sp: 0 }, { k: 'steam', x: 4, y: 3, from: 0, run: 0, sp: 0 }] },
    riders: { q: [], c: [], on: [[], [], []] }, cam: null, extra: { shape: 'square', w: 20, h: 20, t: 1 } })))).logic;
  assert.ok(old.tr.every(t => !('style' in t)));
  const g = L.createGame({ w: 20, h: 20 }); g.load(old, { fixed: false });
  assert.deepEqual(g.trains.map(t => t.style), ['diesel', 'express', 'steam']);
  assert.deepEqual(g.trains.map(t => t.kind), ['diesel', 'fast', 'steam']);
});
test('기차별 종류: 한 기차만 바꾸면 다른 기차는 그대로, 인자 없으면 전체', () => {
  const L = createRequire(import.meta.url)('../js/logic.js');
  const g = L.createGame({ w: 30, h: 30 });
  for (let i = 0; i < 8; i++) g.place(5 + i, 5, 'straight', 0);
  g.addTrain({ x: 6, y: 5 }); g.addTrain({ x: 10, y: 5 });
  assert.equal(g.setTrainStyle('express', 1), true);
  assert.deepEqual(g.trains.map(t => t.style), [g.trains[0].style, 'express']);
  assert.notEqual(g.trains[0].style, 'express');
  g.setTrainStyle('diesel');
  assert.deepEqual(g.trains.map(t => t.style), ['diesel', 'diesel']);
});

if (failed) { console.log(failed + '개 실패'); process.exit(1); }
console.log('모두 통과');
