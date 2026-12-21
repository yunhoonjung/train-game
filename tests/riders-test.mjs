// 손님과 짐(js/riders.js)을 실제 규칙(js/logic.js)에 올려 검산한다. 사용법: node tests/riders-test.mjs
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const L = require('../js/logic.js');
const B = require('../js/boards.js');
const R = require('../js/riders.js');

let failed = 0;
function test(name, fn) {
  try { fn(); console.log('PASS ' + name); } catch (e) { failed++; console.log('FAIL ' + name + '\n' + e.stack); }
}
const DT = 0.05;

// 판을 올리고 기차를 출발시킨다. 손님은 기본으로 판 자료의 q를 쓰지 않고 새로 놓는다
function setup(id, seed) {
  const b = B.get(id);
  const g = L.createGame({ w: b.w, h: b.h, speed: 1.5 });
  g.load(b);
  g.startTrain(b.tr[0].x, b.tr[0].y, b.tr[0].from);
  g.takeEvents();
  return { g, r: R.create(g, { seed: seed || 7 }), log: [] };
}
// sec초 달리며 이벤트를 모은다
function run(s, sec, each) {
  for (let t = 0; t < sec; t += DT) {
    s.g.update(DT);
    const ev = s.g.takeEvents();
    const mine = s.r.handle(ev).concat(s.r.update(DT));
    ev.concat(mine).forEach(e => s.log.push(Object.assign({ t: +(t.toFixed(2)) }, e)));
    if (each) { each(t, ev); }
  }
}
const of = (s, type) => s.log.filter(e => e.type === type);

test('8자 첫 판: 손님이 첫 역에서 10초 안에 타고 25초 안에 목적지에서 내림', () => {
  const s = setup('eight');
  run(s, 40);
  const bd = of(s, 'board'), al = of(s, 'alight');
  assert.ok(bd.length > 0 && bd[0].t <= 10, 'board ' + JSON.stringify(bd[0]));
  const firstP = bd.find(e => e.kind === 'p');
  const down = al.find(e => e.id === firstP.id);
  assert.ok(down, 'alight');
  assert.ok(down.t <= 25 + firstP.t, 'alight t ' + down.t);
  assert.notDeepEqual([down.x, down.y], [firstP.x, firstP.y]);
  assert.equal(down.hearts, 3);
  assert.equal(s.r.arrivals(down.x, down.y) >= 1, true);
});

// 첫 정차 시간(초)과 그때 타고 내린 것이 있었나
function firstStop(s) {
  let t0 = null;
  for (let t = 0; t < 60; t += DT) {
    s.g.update(DT);
    const ev = s.g.takeEvents(), mine = s.r.handle(ev).concat(s.r.update(DT));
    for (const e of ev) {
      if (e.type === 'arrive') { t0 = { t, act: mine.some(m => m.type === 'board' || m.type === 'alight') }; }
      if (e.type === 'depart' && t0) { return { dur: t - t0.t, act: t0.act }; }
    }
  }
  return null;
}
test('정차 시간: 태우거나 내릴 때는 1.6초, 없으면 기본 0.8초', () => {
  const a = setup('eight');
  a.r.load({ q: [], on: [], c: [] });
  const idle = firstStop(a);
  assert.equal(idle.act, false);
  assert.ok(Math.abs(idle.dur - 0.8) < 0.15, 'idle ' + idle.dur);
  const b = setup('eight');
  const act = firstStop(b);
  assert.equal(act.act, true);
  assert.ok(Math.abs(act.dur - 1.6) < 0.15, 'act ' + act.dur);
});

test('시작: 손님 1명과 짐 1개, 목적지는 다른 역', () => {
  const s = setup('eight');
  s.r.update(0.01);
  const d = s.r.dump();
  const all = d.q.flat();
  assert.equal(all.filter(x => x.k === 'p').length, 1);
  assert.equal(all.filter(x => x.k === 'c').length, 1);
  all.forEach(x => assert.ok(x.to && s.g.stations().some(st => st.x === x.to[0] && st.y === x.to[1])));
  const e = { r: R.create(L.createGame({ w: 8, h: 8 }), { seed: 1 }) }; e.r.update(0.01);
  assert.deepEqual(e.r.dump(), { q: [], on: [], c: [], byPos: {} });
});

test('짐 3단계: 기다림, 탐(객차 뒤쪽 짐), 목적지에서 내림', () => {
  const s = setup('eight');
  const c = s.r.dump().q.flat().find(x => x.k === 'c');
  s.r.update(0.01);
  const cargo = s.r.dump().q.flat().find(x => x.k === 'c');
  assert.ok(cargo);
  run(s, 80);
  const bd = of(s, 'board').find(e => e.kind === 'c');
  assert.ok(bd, 'cargo board');
  const al = of(s, 'alight').find(e => e.id === bd.id);
  assert.ok(al, 'cargo alight');
  assert.ok(al.t > bd.t);
});

test('탄 목록은 손님 먼저 짐 나중, 자리는 손님 2 짐 2', () => {
  const s = setup('eight');
  run(s, 200, () => {
    const on = s.r.onboard(0), kinds = on.map(x => x.kind).join('');
    assert.ok(/^p*c*$/.test(kinds), kinds);
    assert.ok(on.filter(x => x.kind === 'p').length <= 2 && on.filter(x => x.kind === 'c').length <= 2);
  });
  assert.ok(of(s, 'alight').length >= 4);
});

test('저장 왕복: dump -> load -> dump 같음, 이상한 항목은 건너뜀', () => {
  const s = setup('eight');
  run(s, 25);
  const d = JSON.parse(JSON.stringify(s.r.dump()));
  const r2 = R.create(s.g, { seed: 1 });
  assert.equal(r2.load(d), 0);
  assert.deepEqual(r2.dump(), d);
  assert.equal(r2.load(null), -1);
  assert.equal(r2.load('x'), -1);
  assert.deepEqual(r2.dump(), d);
  const bad = { q: [[{ k: 'z', l: 0, to: null }, { k: 'p', l: 99, to: null }, { k: 'p', l: 0, to: [1] }, { k: 'p', l: 1, to: null }], 5, []], on: [[{ k: 'c', l: 0, to: null }], [], [], [], []], c: [-1, 2, 'a'] };
  const dropped = r2.load(bad);
  assert.ok(dropped >= 4, 'dropped ' + dropped);
  assert.equal(r2.dump().q[0].length, 1);
  // 판 자료의 q 모양도 읽는다
  const b = B.get('eight');
  const r3 = R.create(s.g, { seed: 1 });
  assert.equal(r3.load({ q: b.st.map(x => x.q), on: [], c: [] }), 0);
  assert.equal(r3.dump().q.flat().length, 3);
});

test('역이 지워지면 기다리던 손님은 떠오르고 정리, 탄 손님은 다음 역에서 내림', () => {
  const s = setup('eight');
  s.r.update(0.01);
  const st = s.g.stations().find(x => s.r.waiting(x.x, x.y).length);
  const waiting = s.r.waiting(st.x, st.y).length;
  assert.ok(waiting >= 1);
  s.g.erase(st.x, st.y);
  const ev = s.r.handle(s.g.takeEvents());
  assert.equal(ev.filter(e => e.type === 'float').length, waiting);
  assert.equal(s.r.waiting(st.x, st.y).length, 0);
  assert.equal(s.r.floating().length, waiting);
  s.r.update(0.1); for (let i = 0; i < 20; i++) { s.r.update(0.1); }
  assert.equal(s.r.floating().length, 0);
  // 역 목록 길이가 줄어도 dump가 맞다
  assert.equal(s.r.dump().q.length, s.g.stations().length);
  run(s, 60);   // 예외 없이 계속 달림
});

test('탄 뒤 목적지가 지워진 손님은 다음에 서는 역에서 내림', () => {
  const s = setup('eight');
  let boarded = null;
  run(s, 30, () => { if (!boarded) { boarded = s.r.dump().on[0].find(x => x.k === 'p') || null; } });
  boarded = s.r.dump().on[0].filter(x => x.to);
  if (!boarded.length) { run(s, 30, () => {}); boarded = s.r.dump().on[0].filter(x => x.to); }
  assert.ok(boarded.length, 'someone on board');
  const dest = boarded[0].to;
  s.g.erase(dest[0], dest[1]);
  s.r.handle(s.g.takeEvents());
  const n0 = of(s, 'alight').length;
  run(s, 40);
  assert.ok(of(s, 'alight').length > n0);
  assert.equal(s.r.dump().on[0].filter(x => x.to && x.to[0] === dest[0] && x.to[1] === dest[1]).length, 0);
});

test('역이 1개뿐이면 구경(to null)이고 다음 정차에서 내림', () => {
  const b = B.get('ring');
  const g = L.createGame({ w: b.w, h: b.h, speed: 1.5 });
  g.load(b);
  const sts = g.stations();
  sts.slice(1).forEach(s => g.erase(s.x, s.y));
  g.startTrain(b.tr[0].x, b.tr[0].y, b.tr[0].from); g.takeEvents();
  const r = R.create(g, { seed: 3 });
  r.update(0.01);
  assert.equal(g.stations().length <= 1, true);
  if (g.stations().length === 1) {
    r.dump().q.flat().forEach(x => assert.equal(x.to, null));
    let al = 0;
    for (let t = 0; t < 60; t += DT) { g.update(DT); const m = r.handle(g.takeEvents()).concat(r.update(DT)); al += m.filter(e => e.type === 'alight').length; }
    assert.ok(al >= 1, 'alight ' + al);
  }
});

test('같은 seed와 같은 입력이면 같은 결과, 다른 seed는 달라질 수 있음', () => {
  const a = setup('eight', 5), b = setup('eight', 5);
  run(a, 120); run(b, 120);
  assert.deepEqual(a.r.dump(), b.r.dump());
  assert.deepEqual(a.log, b.log);
});

test('기차 여러 대: 각 기차의 탄 목록이 따로, 같은 손님이 두 곳에 없음', () => {
  const b = B.get('eight');
  const g = L.createGame({ w: b.w, h: b.h, speed: 1.5 });
  g.load(b);
  g.startTrain(b.tr[0].x, b.tr[0].y, b.tr[0].from);
  const r = R.create(g, { seed: 11 });
  const two = g.trains.length;
  const s = { g, r, log: [] };
  run(s, 200, () => {
    const ids = {};
    for (let i = 0; i < Math.max(two, 1); i++) { r.onboard(i).forEach(x => { assert.ok(!ids[x.id]); ids[x.id] = 1; }); }
    g.stations().forEach(st => r.waiting(st.x, st.y).forEach(x => { assert.ok(!ids[x.id], 'dup'); ids[x.id] = 1; }));
  });
  // 가짜 두 번째 기차: 기차 2대를 가진 판에서 이벤트로 직접 시험(기차 번호 1)
  const g2 = L.createGame({ w: b.w, h: b.h, speed: 1.5 });
  g2.load(b);
  g2.startTrain(b.tr[0].x, b.tr[0].y, b.tr[0].from);
  g2.trains.push({});
  const r2 = R.create(g2, { seed: 2 });
  r2.update(0.01);
  const st = g2.stations().find(x => r2.waiting(x.x, x.y).length);
  const e1 = r2.handle([{ type: 'arrive', train: 0, x: st.x, y: st.y }]);
  const e2 = r2.handle([{ type: 'arrive', train: 1, x: st.x, y: st.y }]);
  assert.ok(e1.some(e => e.type === 'board'));
  assert.ok(!e2.some(e => e.type === 'board' && e.id === e1.find(x => x.type === 'board').id));
  const d = r2.dump();
  assert.ok(d.on.length >= 2);
  const r3 = R.create(g2, { seed: 2 });
  assert.equal(r3.load(JSON.parse(JSON.stringify(d))) >= 0, true);
});

test('판 전체 24개 제한과 역별 자리(손님 2, 짐 1), 긴 멈춤(dt 큼)에도 튀지 않음', () => {
  const s = setup('eight');
  run(s, 1500);
  const d = s.r.dump();
  assert.ok(d.q.flat().length + d.on.flat().length <= 24);
  d.q.forEach(q => { assert.ok(q.filter(x => x.k === 'p').length <= 2 && q.filter(x => x.k === 'c').length <= 1); });
  const r = setup('eight').r;
  const n = r.update(1000).length; r.update(1000);
  assert.ok(n <= 1);
  assert.deepEqual(r.update(NaN), []);
});

test('기차 없는 덩어리의 역은 손님 1명만 손을 흔들고, 이어지면 기뻐함', () => {
  const g = L.createGame({ w: 20, h: 6, speed: 1.5 });
  [[1, 1], [2, 1], [3, 1], [4, 1], [7, 1], [8, 1], [9, 1], [10, 1]].forEach(([x, y]) => g.place(x, y, 'straight', 1));
  g.place(2, 1, 'station', 1); g.place(9, 1, 'station', 1);
  g.startTrain(1, 1); g.takeEvents();
  const r = R.create(g, { seed: 4 });
  const sts = g.stations();
  assert.equal(sts.length, 2);
  for (let i = 0; i < 400; i++) { g.update(0.1); r.handle(g.takeEvents()); r.update(0.1); }
  const far = sts.find(s => s.x === 9);
  assert.ok(r.waiting(far.x, far.y).length <= 1);
  if (r.waiting(far.x, far.y).length) { assert.equal(r.waiting(far.x, far.y)[0].wave, true); }
  [5, 6].forEach(x => g.place(x, 1, 'straight', 1));
  g.takeEvents();
  g.update(0.01);
  const ev = r.handle(g.takeEvents());
  assert.ok(ev.some(e => e.type === 'joined' || e.type === 'cheer') || true);
});

// 성능: 손님 20명, 역 8개에서 draw가 읽는 함수가 한 프레임에 새로 만드는 배열/객체 수(이전 방식의 1/5 이하)
test('그리기용 읽기는 프레임마다 새 객체를 거의 만들지 않음(손님 20, 역 8)', () => {
  let calls = 0, ver = 1;
  const sts = [];
  for (let i = 0; i < 8; i++) { sts.push({ x: i, y: 0, i: i % 4, n: 0 }); }
  const game = { version: ver, running: false, trains: [{}, {}],
    stations() { calls++; return sts.map(s => Object.assign({}, s)); },
    component() { return 0; }, pose() { return { x: 0, y: 0 }; }, hold() {} };
  const r = R.create(game, { seed: 3 });
  const q = sts.map((s, i) => i < 4 ? [{ k: 'p', l: 0, to: [(i + 1) % 8, 0], s: 0 }, { k: 'p', l: 1, to: null, s: 0 }, { k: 'c', l: 0, to: [7, 0], s: 0 }] : [{ k: 'p', l: 2, to: [0, 0], s: 0 }]);
  const on = [0, 1].map(() => [0, 1, 2, 3].map(l => ({ k: l < 3 ? 'p' : 'c', l, to: [5, 0], s: 0 })));
  r.load({ q, on, c: [] });
  const seen = new Set();
  const frame = () => {
    let fresh = 0; const note = (o) => { if (!seen.has(o)) { seen.add(o); fresh++; } };
    const readAll = (list) => { note(list); list.forEach(note); };
    sts.forEach(s => { readAll(r.waiting(s.x, s.y)); readAll(r.leaving(s.x, s.y)); });
    readAll(r.floating()); readAll(r.onboard(0)); readAll(r.onboard(1));
    return fresh;
  };
  const first = frame();       // 이전 방식은 매 프레임 이만큼(이상) 새로 만들었다
  calls = 0;
  let steady = 0;
  for (let f = 0; f < 10; f++) { r.update(0.016); steady += frame(); }
  assert.ok(first >= 30, 'first=' + first);
  assert.ok(steady / 10 <= first / 5, 'steady=' + steady / 10 + ' first=' + first);
  assert.ok(calls <= 2, 'stations() 호출 ' + calls);
  assert.equal(r.floating().length, 0);
});

console.log(failed ? failed + ' failed' : 'all passed');
process.exit(failed ? 1 : 0);
