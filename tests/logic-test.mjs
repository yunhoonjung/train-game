// 선로와 기차 규칙 시험. 사용법: node tests/logic-test.mjs (브라우저, 의존성 필요 없음)
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { createRequire } from 'node:module';

const L = createRequire(import.meta.url)('../js/logic.js');
let failed = 0;
function test(name, fn) {
  try { fn(); console.log('PASS ' + name); }
  catch (e) { failed++; console.log('FAIL ' + name + '\n' + e.stack); }
}
const make = o => L.createGame(o || { w: 12, h: 7 });
// 칸 목록을 손가락 움직임으로 바꿔 긋는다
function draw(g, pts, mode) {
  g.strokeStart(pts[0][0] + 0.5, pts[0][1] + 0.5, mode);
  for (const p of pts.slice(1)) g.strokeTo(p[0] + 0.5, p[1] + 0.5);
  return g.strokeEnd();
}
function links(g) {
  const o = {};
  g.eachPiece((x, y, p, l) => { o[x + ',' + y] = l.map(v => v.slice().sort().join('')).join(); });
  return o;
}
const types = g => { const o = {}; g.eachPiece((x, y, p) => { o[x + ',' + y] = p.t; }); return o; };
const snap = g => JSON.stringify(links(g)) + JSON.stringify(types(g));
// dt 간격으로 sec초 달리며 지나간 칸과 최대 이동 거리를 모은다
function run(g, sec, dt = 1 / 60) {
  const seen = new Set(); let maxStep = 0, prev = g.pose(0);
  for (let i = 0; i < Math.round(sec / dt); i++) {
    g.update(dt);
    const p = g.pose(0);
    assert.ok(p && isFinite(p.x) && isFinite(p.y) && isFinite(p.angle));
    maxStep = Math.max(maxStep, Math.hypot(p.x - prev.x, p.y - prev.y));
    seen.add(Math.floor(p.x) + ',' + Math.floor(p.y)); prev = p;
  }
  return { seen, maxStep, types: g.takeEvents().map(e => e.type) };
}
const LOOP = [[1, 1], [2, 1], [3, 1], [3, 2], [3, 3], [2, 3], [1, 3], [1, 2], [1, 1]];

test('직선과 곡선', () => {
  const g = make(); assert.equal(draw(g, [[1, 1], [2, 1], [3, 1], [3, 2]]), true);
  assert.deepEqual(links(g), { '1,1': '13', '2,1': '13', '3,1': '23', '3,2': '02' });
  assert.equal(types(g)['3,1'], 'curve');
});
test('건너뛴 칸을 채운다(직선, 대각선)', () => {
  const g = make(); draw(g, [[1, 1], [8, 1]]); assert.equal(Object.keys(links(g)).length, 8);
  const d = make(); draw(d, [[0, 0], [11, 6]]); assert.equal(Object.keys(links(d)).length, 18);
  for (let y = 0; y < 7; y++) for (let x = 0; x < 12; x++) if (d.get(x, y) && (x || y) && (x < 11 || y < 6)) {
    assert.equal([0, 1, 2, 3].filter(k => d.connected(x, y, k)).length, 2);
  }
});
test('되짚으면 물리고 밑에 있던 선로가 돌아온다', () => {
  const g = make(); draw(g, [[3, 0], [3, 4]]); const before = snap(g);
  g.strokeStart(1.5, 2.5); g.strokeTo(6.5, 2.5); assert.notEqual(snap(g), before);
  g.strokeTo(1.5, 2.5); assert.equal(g.strokeEnd(), false); assert.equal(snap(g), before);
  const c = make(); c.strokeStart(1.5, 1.5); c.strokeTo(2.5, 1.5); c.strokeTo(2.5, 2.5); c.strokeTo(1.5, 1.5);
  assert.equal(c.strokeEnd(), false);
});
test('한 번 누르기와 손 떨림은 선로를 만들지 않는다', () => {
  const g = make(); g.strokeStart(1.5, 1.5); assert.equal(g.strokeTo(2.05, 1.5), false);
  assert.equal(g.strokeEnd(), false); assert.equal(g.canUndo(), false);
});
test('고리: 시작 칸까지 긋기, 바로 옆에서 떼기, 한 칸 더 긋기', () => {
  for (const p of [LOOP, LOOP.slice(0, -1), LOOP.concat([[2, 1]])]) {
    const g = make(); draw(g, p); assert.equal(Object.keys(links(g)).length, 8);
    g.startTrain(); const r = run(g, 20); assert.equal(r.seen.size, 8); assert.deepEqual(r.types, []);
  }
});
test('기존 선로의 끝에서 이어 긋기와 꺾기', () => {
  const g = make(); draw(g, [[1, 1], [4, 1]]); draw(g, [[4, 1], [4, 4]]);
  assert.equal(links(g)['4,1'], '23'); g.startTrain(); assert.equal(run(g, 20).seen.size, 7);
  const e = make(); draw(e, [[5, 1], [8, 1]]); draw(e, [[1, 1], [5, 1]]);
  e.startTrain(); assert.equal(run(e, 20).seen.size, 8);
});
test('이어진 선로 옆구리에 닿아도 그 선로는 끊기지 않는다', () => {
  const g = make(); draw(g, [[1, 3], [6, 3]]); draw(g, [[3, 0], [3, 3]]);
  assert.equal(links(g)['3,3'], '13'); draw(g, [[4, 3], [4, 6]]); assert.equal(links(g)['4,3'], '13');
});
test('선 끝은 가까이 향한 선로와 자동으로 이어진다', () => {
  const g = make(); g.place(3, 1, 'straight', 1); draw(g, [[1, 2], [3, 2]]);
  assert.equal(links(g)['3,1'], '02'); assert.equal(g.connected(3, 2, 0), true);
});
test('역은 곧게 지나가면 남는다', () => {
  const g = make(); g.place(3, 1, 'station'); draw(g, [[1, 1], [5, 1]]); assert.equal(types(g)['3,1'], 'station');
  draw(g, [[3, 0], [3, 3]]); assert.equal(types(g)['3,1'], 'station'); assert.equal(links(g)['3,1'], '02');
});
test('판 밖: 시작은 거절, 긋는 중이면 가장자리로', () => {
  const g = make(); assert.equal(g.strokeStart(-0.1, 1), false); assert.equal(g.strokeStart(12, 1), false);
  g.strokeStart(10.5, 1.5); assert.equal(g.strokeStart(3, 3), false);
  g.strokeTo(30, 1.5); g.strokeTo(NaN, 1); g.strokeEnd(); assert.deepEqual(Object.keys(links(g)), ['10,1', '11,1']);
});
test('놓기, 돌리기, 바꾸기', () => {
  const g = make(); assert.equal(g.place(2, 2, 'straight'), true);
  g.rotate(2, 2); assert.equal(links(g)['2,2'], '02'); g.rotate(2, 2); assert.equal(links(g)['2,2'], '13');
  g.place(2, 2, 'curve', 0); const seen = new Set();
  for (let i = 0; i < 4; i++) { seen.add(links(g)['2,2']); g.rotate(2, 2); }
  assert.equal(seen.size, 4); assert.equal(links(g)['2,2'], '01');
  assert.equal(g.place(2, 2, 'curve', 4), false);
  assert.equal(g.place(12, 0, 'curve'), false); assert.equal(g.place(0, 0, 'toString'), false);
  assert.equal(g.rotate(0, 0), false); assert.equal(g.erase(0, 0), false);
  const a = make(); a.place(1, 1, 'straight', 0); a.place(2, 2, 'straight', 1); a.place(2, 1, 'curve');
  assert.equal(links(a)['2,1'], '23');
});
test('되돌리기: 긋기, 지우개 문지르기, 전체 지우기가 각각 한 번', () => {
  const g = make(); const s = [snap(g)];
  draw(g, LOOP); s.push(snap(g)); draw(g, [[1, 1], [3, 1]], 'erase'); s.push(snap(g));
  assert.equal(Object.keys(links(g)).length, 5); g.clear(); assert.deepEqual(links(g), {});
  assert.equal(g.clear(), false);
  while (s.length) { assert.equal(g.undo(), true); assert.equal(snap(g), s.pop()); }
  assert.equal(g.undo(), false);
  draw(g, LOOP); g.strokeStart(5.5, 5.5); g.strokeTo(8.5, 5.5); g.undo(); assert.equal(Object.keys(links(g)).length, 8);
  g.strokeStart(5.5, 5.5); g.strokeTo(8.5, 5.5); assert.equal(g.strokeCancel(), true); assert.equal(Object.keys(links(g)).length, 8);
});
test('교차: 직선을 곧게 가로지르면 두 길이 남고 기차는 곧게 지난다', () => {
  const g = make(); draw(g, [[1, 3], [6, 3]]); const before = snap(g); draw(g, [[3, 1], [3, 5]]);
  assert.equal(types(g)['3,3'], 'cross'); assert.equal(links(g)['3,3'], '13,02');
  g.startTrain(1, 3); assert.equal(run(g, 20).seen.size, 6); g.startTrain(3, 1); assert.equal(run(g, 20).seen.size, 5);
  const after = snap(g); draw(g, [[1, 3], [6, 3]]); assert.equal(snap(g), after);
  g.undo(); assert.equal(snap(g), before);
  g.strokeStart(3.5, 1.5); g.strokeTo(3.5, 5.5); assert.equal(snap(g), after);
  g.strokeTo(3.5, 1.5); assert.equal(g.strokeEnd(), false); assert.equal(snap(g), before);
});
test('8자를 한 번에 긋고 돈다(시작 위치 3가지, 교차점 옆에서 떼기)', () => {
  const F = [[3, 3], [4, 3], [5, 3], [5, 4], [5, 5], [4, 5], [3, 5], [3, 4], [3, 3], [3, 2], [3, 1], [2, 1], [1, 1], [1, 2], [1, 3], [2, 3]];
  for (const s of [0, 2, 10]) for (const close of [true, false]) {
    const p = F.slice(s).concat(F.slice(0, s)); if (close) p.push(p[0]);
    const g = make(); draw(g, p); const at = s + ' ' + close;
    assert.equal(Object.keys(links(g)).length, 15, at); assert.equal(types(g)['3,3'], 'cross', at);
    g.startTrain(); const r = run(g, 20); assert.equal(r.seen.size, 15, at); assert.deepEqual(r.types, [], at); assert.ok(r.maxStep < 0.03);
  }
});
test('교차 놓기, 돌리기, 지우기, 되돌리기', () => {
  const g = make(); assert.equal(g.place(3, 3, 'cross'), true); assert.equal(g.rotate(3, 3), false);
  assert.equal(links(g)['3,3'], '13,02'); draw(g, [[3, 4], [3, 6]]);
  g.startTrain(3, 3); assert.equal(run(g, 10).seen.size, 4);
  g.erase(3, 3); assert.equal(g.get(3, 3), null); g.undo(); assert.equal(types(g)['3,3'], 'cross');
  g.undo(); g.undo(); assert.deepEqual(links(g), {}); assert.equal(g.canUndo(), false);
});
test('곡선, 역, 터널을 가로지르면 교차가 되지 않는다', () => {
  for (const t of ['curve', 'station', 'tunnel']) {
    const g = make(); g.place(3, 3, t, 0); draw(g, [[3, 1], [3, 5]]);
    assert.notEqual(types(g)['3,3'], 'cross'); assert.equal(links(g)['3,3'], '02');
  }
});
test('교차점을 지나는 중에 조각이 바뀌어도 달린다', () => {
  for (const t of ['straight', 'curve', 'station', null]) for (const r of [0, 1]) {
    const g = make(); draw(g, [[1, 3], [6, 3]]); draw(g, [[3, 1], [3, 5]]); g.startTrain(3, 3); g.update(0.05);
    if (t) g.place(3, 3, t, r); else g.erase(3, 3);
    run(g, 5); g.undo(); assert.equal(types(g)['3,3'], 'cross'); run(g, 5);
  }
});
test('곡선 길: 끝점, 길이, 각도', () => {
  for (const a of [0, 1, 2, 3]) for (const b of [0, 1, 2, 3]) if (a !== b) {
    const k = L.linkGeometry(L.SHAPES.square, a, b), p = L.pointAt(k, 0), q = L.pointAt(k, 1), u = L.SHAPES.square.units;
    const near = (m, v) => assert.ok(Math.abs(m - v) < 1e-9);
    near(p.x, u[a][0] / 2); near(p.y, u[a][1] / 2); near(q.x, u[b][0] / 2); near(q.y, u[b][1] / 2);
    near(Math.cos(p.angle), -u[a][0]); near(Math.sin(p.angle), -u[a][1]);
    near(Math.cos(q.angle), u[b][0]); near(Math.sin(q.angle), u[b][1]);
    near(k.len, k.arc ? Math.PI / 4 : 1);
  }
});
test('막다른 길에서 되돌아가고 판을 벗어나지 않는다', () => {
  const g = make(); draw(g, [[0, 0], [2, 0]]); assert.equal(g.startTrain(), true);
  const r = run(g, 20); assert.equal(r.seen.size, 3); assert.ok(r.types.length > 5 && r.types.every(t => t === 'reverse'));
  for (const t of ['straight', 'curve']) { const o = make(); o.place(5, 5, t); o.startTrain(); assert.equal(run(o, 5).seen.size, 1); }
});
test('프레임 수와 관계없이 같은 위치, 긴 멈춤에도 튀지 않음', () => {
  const at = dt => { const g = make(); draw(g, LOOP.slice(0, 6).concat([[2, 5]])); g.startTrain(); run(g, 12, dt); return g.pose(0); };
  const a = at(1 / 60), b = at(1 / 20);
  assert.ok(Math.hypot(a.x - b.x, a.y - b.y) < 1e-6);
  const g = make(); draw(g, LOOP); g.startTrain(); const p = g.pose(0); g.update(3600); const q = g.pose(0);
  assert.ok(Math.hypot(p.x - q.x, p.y - q.y) <= 0.151);
  for (const bad of [0, -1, NaN, undefined]) assert.equal(g.update(bad), false);
  g.stopTrain(); assert.equal(g.update(0.016), false);
});
test('한 프레임에 여러 칸을 가도 안전', () => {
  const g = make({ w: 12, h: 7, speed: 500 }); draw(g, LOOP); g.startTrain(); run(g, 2);
  const o = make({ w: 3, h: 3, speed: 500 }); o.place(1, 1, 'curve'); o.startTrain(); run(o, 2);
});
test('빈 판, 1x1 판', () => {
  const g = make(); assert.equal(g.startTrain(), false); assert.equal(g.pose(0), null); assert.equal(g.update(0.016), false); assert.equal(g.undo(), false);
  const o = make({ w: 1, h: 1 }); draw(o, [[0, 0], [5, 5]]); o.place(0, 0, 'curve'); o.startTrain(); run(o, 3);
});
test('주행 중 발밑을 지우거나 돌려도 계속 달린다', () => {
  const g = make(); draw(g, LOOP); g.startTrain(1, 1); run(g, 0.5);
  let p = g.pose(0); g.erase(Math.floor(p.x), Math.floor(p.y));
  p = g.pose(0); assert.ok(g.get(Math.floor(p.x), Math.floor(p.y))); run(g, 5);
  p = g.pose(0); g.rotate(Math.floor(p.x), Math.floor(p.y)); run(g, 5);
  g.clear(); assert.equal(g.pose(0), null); assert.equal(g.running, true); g.update(0.016);
  draw(g, [[8, 4], [10, 4]]); assert.ok(g.pose(0)); assert.ok(run(g, 5).maxStep < 0.05);
});
test('멈춘 채 지웠다 다시 깔아도 기차가 선로 위에 있다', () => {
  const g = make(); draw(g, LOOP); g.startTrain(); g.stopTrain(); g.clear(); g.undo();
  const p = g.pose(0); assert.ok(p && g.get(Math.floor(p.x), Math.floor(p.y))); assert.equal(g.running, false);
});
test('무작위 조작 20000번: 오류 없음, 기차는 늘 선로 위, 결과 재현', () => {
  const play = seed => {
    let s = seed; const rnd = m => { s = (Math.imul(s, 1103515245) + 12345) >>> 0; return (s >>> 8) % m; };
    const g = make(), t = Object.keys(g.shape.pieces);
    for (let i = 0; i < 20000; i++) {
      const x = rnd(12), y = rnd(7), k = rnd(40);
      if (k < 6) g.strokeStart(x + 0.5, y + 0.5, rnd(4) ? 'draw' : 'erase');
      else if (k < 20) g.strokeTo(rnd(1400) / 100 - 1, rnd(900) / 100 - 1);
      else if (k < 24) g.strokeEnd(); else if (k < 25) g.strokeCancel();
      else if (k < 28) g.place(x, y, t[rnd(t.length)], rnd(3) ? undefined : rnd(4));
      else if (k < 30) g.rotate(x, y); else if (k < 32) g.erase(x, y); else if (k < 34) g.undo();
      else if (k === 34 && !rnd(10)) g.clear(); else if (k === 35) g.startTrain(); else g.update(rnd(200) / 1000);
      const tr = g.trains[0], n = Object.keys(links(g)).length;
      if (tr) {
        assert.equal(tr.on, n > 0);
        if (tr.on) {
          const pc = g.get(tr.x, tr.y); assert.ok(pc);
          assert.ok(links(g)[tr.x + ',' + tr.y].split(',').includes([tr.a, tr.b].sort().join('')));
          const p = g.pose(0); assert.ok(p.x >= 0 && p.x <= 12 && p.y >= 0 && p.y <= 7 && isFinite(p.angle));
        }
      }
    }
    return snap(g) + JSON.stringify(g.pose(0));
  };
  for (const seed of [1, 2, 3]) assert.equal(play(seed), play(seed));
});
test('브라우저 방식으로도 불러온다, 최신 전용 문법 없음', () => {
  const src = fs.readFileSync(new URL('../js/logic.js', import.meta.url), 'utf8');
  const ctx = {}; vm.runInNewContext(src, ctx); assert.equal(typeof ctx.TrainLogic.createGame, 'function');
  const code = src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
  assert.doesNotMatch(code, /\?\.[^\d]|\?\?|=>|`|\b(let|const|class|async|document|window|Date|Math\.random)\b/);
});

console.log(failed ? failed + '개 실패' : '모두 통과');
process.exit(failed ? 1 : 0);
