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
  const seen = new Set(), types = []; let maxStep = 0, prev = g.pose(0);
  for (let i = 0; i < Math.round(sec / dt); i++) {
    g.update(dt);
    const p = g.pose(0);
    assert.ok(p && isFinite(p.x) && isFinite(p.y) && isFinite(p.angle));
    maxStep = Math.max(maxStep, Math.hypot(p.x - prev.x, p.y - prev.y));
    seen.add(Math.floor(p.x) + ',' + Math.floor(p.y)); prev = p;
    for (const v of g.poses(0)) if (v.shown) seen.add(Math.floor(v.x) + ',' + Math.floor(v.y));  // 맨 앞 차량이 지난 칸도
    for (const e of g.takeEvents()) if (e.type === 'reverse' || e.type === 'jump') types.push(e.type);
  }
  return { seen, maxStep, types };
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
  // 멈춤은 0.4초 감속(SPEC 5-1): 감속이 끝나면 더 움직이지 않는다
  g.stopTrain(); assert.equal(g.update(0.016), true); for (let i = 0; i < 10; i++) g.update(0.1);
  assert.equal(g.update(0.016), false);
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
      if (tr && !g.stroking()) {   // 긋는 중에는 기차를 옮기지 않는다(SPEC 5-3)
        assert.equal(tr.on, n > 0);
        if (tr.on) {
          const pc = g.get(tr.x, tr.y); assert.ok(pc);
          const sw = g.shape.pieces[pc.t].sw, own = links(g)[tr.x + ',' + tr.y].split(',');   // 분기는 어느 상태의 길이든 가능
          if (sw) for (const st of sw.states) for (const l of st) own.push(l.map(d => (d + pc.r) % 4).sort().join(''));
          assert.ok(own.includes([tr.a, tr.b].sort().join('')));
          const p = g.pose(0); assert.ok(p.x >= 0 && p.x <= 12 && p.y >= 0 && p.y <= 7 && isFinite(p.angle));
        }
      }
    }
    return snap(g) + JSON.stringify(g.pose(0));
  };
  for (const seed of [1, 2, 3]) assert.equal(play(seed), play(seed));
});
test('브라우저 방식으로도 불러온다, 최신 전용 문법 없음', () => {
  // index.html 순서대로 grid.js를 먼저 같은 context에서 돌린다
  const ctx = {};
  for (const f of ['grid.js', 'logic.js']) {
    const src = fs.readFileSync(new URL('../js/' + f, import.meta.url), 'utf8');
    vm.runInNewContext(src, ctx);
    const code = src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
    assert.doesNotMatch(code, /\?\.[^\d]|\?\?|=>|`|\b(let|const|class|async|document|window|Date|Math\.random|Map|Set|Object\.assign|Math\.imul)\b/, f);
  }
  const g = ctx.TrainLogic.createGame({ w: 5, h: 5 }); assert.equal(g.place(1, 1, 'straight'), true);
  assert.equal(typeof ctx.TrainGrid.create, 'function');
});

// ---- 묶음 A: 판 저장소, 변경 기록, 이벤트, 주행 규칙, 저장 ----
const G = createRequire(import.meta.url)('../js/grid.js');
const evs = (g, type) => g.takeEvents().filter(e => !type || e.type === type);
const line = (g, x0, x1, y) => { for (let x = x0; x <= x1; x++) g.place(x, y, 'straight', 0); };
// 칸 (px,py)가 그 근처 선로 위에 있는지: 길 모양을 촘촘히 짚어 가장 가까운 거리
function offTrack(g, px, py) {
  let best = Infinity; const cx = Math.floor(px), cy = Math.floor(py);
  for (let y = cy - 1; y <= cy + 1; y++) for (let x = cx - 1; x <= cx + 1; x++) {
    const p = g.get(x, y); if (!p) continue;
    g.eachIn(x, y, x, y, (qx, qy, piece, ls) => ls.forEach(l => {
      const k = g.geometry(l[0], l[1]);
      for (let i = 0; i <= 200; i++) { const q = L.pointAt(k, i / 200); best = Math.min(best, Math.hypot(x + 0.5 + q.x - px, y + 0.5 + q.y - py)); }
    }));
  }
  return best;
}

test('grid: 놓인 것만 담고, 칸 번호 순서로 돈다', () => {
  const gr = G.create(128, 128);
  assert.equal(gr.set(5, 3, { t: 'a' }), null); gr.set(1, 0, { t: 'b' }); gr.set(127, 127, { t: 'c' }); gr.set(0, 3, { t: 'd' });
  assert.equal(gr.count(), 4); assert.equal(gr.get(5, 3).t, 'a'); assert.equal(gr.get(6, 3), null);
  const order = []; gr.each((x, y, p) => order.push(p.t)); assert.deepEqual(order, ['b', 'd', 'a', 'c']);
  const box = []; gr.eachIn(0, 0, 10, 10, (x, y, p) => box.push(p.t)); assert.deepEqual(box, ['b', 'd', 'a']);
  const big = []; gr.eachIn(-5, -5, 500, 500, (x, y, p) => big.push(p.t)); assert.deepEqual(big, order);
  assert.equal(gr.set(128, 0, { t: 'x' }), null); assert.equal(gr.set(-1, 0, { t: 'x' }), null); assert.equal(gr.set(1.5, 0, { t: 'x' }), null);
  assert.equal(gr.count(), 4); assert.equal(gr.set(5, 3, null).t, 'a'); assert.equal(gr.count(), 3); assert.equal(gr.set(5, 3, null), null);
  assert.equal(gr.inside(127, 127), true); assert.equal(gr.inside(128, 0), false);
  gr.each((x, y) => gr.set(x, y, null)); assert.equal(gr.count(), 0);   // 도는 중에 지워도 안전
});
test('시간: 128x128에서 긋기 1000번 + 되돌리기 50번이 16x16과 비슷하다', () => {
  const work = (size, off) => {
    const g = make({ w: size, h: size }), rnd = L.makeRng(7), t0 = performance.now();
    for (let i = 0; i < 1000; i++) {
      g.strokeStart(off + rnd() * 16, off + rnd() * 16, i % 9 ? 'draw' : 'erase');
      for (let k = 0; k < 3; k++) g.strokeTo(off + rnd() * 16, off + rnd() * 16);
      g.strokeEnd();
    }
    for (let i = 0; i < 50; i++) g.undo();
    const ms = performance.now() - t0; let n = 0; g.eachPiece(() => n++);
    return { ms, n };
  };
  work(16, 0); work(128, 56);           // 데우기(JIT)
  const small = work(16, 0), large = work(128, 56);
  console.log(`   16x16 ${small.ms.toFixed(1)}ms, 128x128 ${large.ms.toFixed(1)}ms (놓인 조각 ${small.n}/${large.n})`);
  assert.equal(small.n, large.n);
  assert.ok(large.ms < small.ms * 3 + 30, '판 크기에 따라 느려짐');
  assert.ok(large.ms < 1500);
});
test('되돌리기 50번까지, 128x128 전체 지우기도 한 번에 되돌림', () => {
  const g = make({ w: 128, h: 128 });
  for (let i = 0; i < 60; i++) g.place(i, 0, 'straight', 0);
  let n = 0; while (g.undo()) n++; assert.equal(n, 50); assert.equal(Object.keys(links(g)).length, 10);
  line(g, 0, 127, 64); const before = snap(g); g.clear(); assert.deepEqual(links(g), {}); g.undo(); assert.equal(snap(g), before);
});
test('이벤트: lay(늘면 +1, 되짚으면 -1)와 edit 종류', () => {
  const g = make(); g.strokeStart(1.5, 1.5); g.strokeTo(4.5, 1.5);
  assert.deepEqual(evs(g, 'lay').map(e => [e.x, e.step]), [[2, 1], [3, 1], [4, 1]]);
  g.strokeTo(2.5, 1.5); assert.deepEqual(evs(g, 'lay').map(e => e.step), [-1]);
  g.strokeEnd(); assert.deepEqual(evs(g, 'edit').map(e => e.kind), ['stroke']);
  g.place(6, 6, 'curve'); g.rotate(6, 6); g.erase(6, 6); g.clear(); g.undo();
  g.strokeStart(1.5, 1.5, 'erase'); g.strokeTo(2.5, 1.5); g.strokeEnd();
  assert.deepEqual(evs(g, 'edit').map(e => e.kind), ['place', 'turn', 'erase', 'clear', 'undo', 'erase']);
  assert.equal(g.place(6, 6, 'curve', 0), true); assert.equal(g.place(6, 6, 'curve', 0), false); // 같은 조각: 변경 없음, 기록 없음
  assert.deepEqual(evs(g, 'edit').map(e => [e.kind, e.x, e.y]), [['place', 6, 6]]);
});
test('이벤트: enter와 loop(같은 칸에 같은 변으로 다시 들어옴)', () => {
  const g = make(); draw(g, LOOP); g.startTrain(1, 1); evs(g); const all = [];
  for (let i = 0; i < 1200; i++) { g.update(1 / 60); all.push(...g.takeEvents()); }
  const enters = all.filter(e => e.type === 'enter'), loops = all.filter(e => e.type === 'loop');
  assert.ok(enters.length >= 24 && enters.every(e => e.train === 0 && e.from >= 0 && e.from < 4));
  assert.ok(loops.length >= 2, 'loop ' + loops.length);
  const d = make(); draw(d, [[1, 1], [6, 1]]); d.startTrain(1, 1); evs(d);
  for (let i = 0; i < 1200; i++) d.update(1 / 60);
  assert.equal(evs(d, 'loop').length, 0);                      // 왕복은 고리가 아니다
});
test('객차 수: 이어진 길 길이(1칸 들썩임, 2칸 0량, 3칸 1량, 4칸 2량), 늘이면 cars 이벤트', () => {
  for (const [len, shown] of [[1, 1], [2, 1], [3, 2], [4, 3]]) {
    const g = make(); line(g, 1, len, 1); g.startTrain(1, 1); evs(g);
    let most = 0; for (let i = 0; i < 600; i++) { g.update(1 / 30); most = Math.max(most, g.poses(0).filter(v => v.shown).length); }
    assert.equal(most, shown, len + '칸');
    if (len === 1) { assert.equal(evs(g, 'reverse').length, 0); assert.equal(g.update(0.1), false); }
  }
  const g = make(); line(g, 1, 2, 1); g.startTrain(1, 1); evs(g); g.place(3, 1, 'straight', 0); g.place(4, 1, 'straight', 0);
  assert.deepEqual(evs(g, 'cars').map(e => e.shown), [1, 2]);
});
test('10분 주행: 3, 5, 21칸 막다른 선로와 4칸 고리에서 선로 위, 간격 0.78', () => {
  const boards = [];
  for (const n of [3, 5, 21]) { const g = make({ w: 24, h: 5 }); line(g, 1, n, 2); g.startTrain(2, 2); boards.push([n + '칸', g]); }
  const r = make(); r.place(1, 1, 'curve', 1); r.place(2, 1, 'curve', 2); r.place(2, 2, 'curve', 3); r.place(1, 2, 'curve', 0); r.startTrain(1, 1);
  boards.push(['4칸 고리', r]);
  for (const [name, g] of boards) {
    let worst = 0, gapMin = 9, gapMax = 0, ends = 0;
    for (let i = 0; i < 600 * 30; i++) {
      g.update(1 / 30);
      const v = g.poses(0).filter(c => c.shown);
      v.forEach(c => { worst = Math.max(worst, offTrack(g, c.x, c.y)); });
      for (let k = 1; k < v.length; k++) { const d = Math.hypot(v[k].x - v[k - 1].x, v[k].y - v[k - 1].y); gapMin = Math.min(gapMin, d); gapMax = Math.max(gapMax, d); }
      ends += evs(g, 'reverse').length;
      if (i % 3000 === 0 && i) { /* 속도 */ }
    }
    assert.ok(worst < 0.02, name + ' 벗어남 ' + worst);
    // 곧은 길은 0.78, 곡선 위에서는 같은 길이(0.78)의 현이라 0.70까지 짧아 보인다
    if (gapMax > 0) assert.ok(gapMax <= 0.78 + 0.02 && gapMin >= 0.69, name + ' 간격 ' + gapMin + '~' + gapMax);
    if (name !== '4칸 고리') assert.ok(ends > 20, name + ' 되돌아섬 ' + ends); else assert.equal(ends, 0);
  }
});
test('역: 맨 앞 차량이 역 가운데에 서고, 막다른 끝의 역은 양쪽 모두 선다', () => {
  const g = make(); line(g, 0, 9, 1); g.place(0, 1, 'station', 0); g.place(9, 1, 'station', 0); g.place(5, 1, 'station', 0);
  g.startTrain(2, 1, 3); const all = [];
  for (let i = 0; i < 60 * 60; i++) { g.update(1 / 60); all.push(...g.takeEvents()); }
  const at = t => all.filter(e => e.type === t).map(e => e.x);
  for (const x of [0, 5, 9]) assert.ok(at('arrive').includes(x), '역 ' + x);
  assert.ok(at("arrive").length - at("depart").length <= 1 && at("arrive").length >= 6);
  assert.ok(all.some(e => e.type === 'reverse' && e.cause === 'station'));
  // 서 있는 동안 멈추면 남은 시간도 멈추고, hold로 정차 시간을 바꾼다
  const s = make(); line(s, 0, 9, 1); s.place(5, 1, 'station', 0); s.startTrain(2, 1, 3); evs(s);
  let t = 0; while (!evs(s, 'arrive').length && t < 10) { s.update(0.02); t += 0.02; }
  assert.ok(t < 10); const p = s.poses(0)[0]; assert.ok(Math.abs(p.x - 5.5) < 1e-6, '역 가운데 ' + p.x);
  s.stopTrain(); for (let i = 0; i < 100; i++) s.update(0.05); s.startTrain(); assert.ok(s.hold(0, 2));
  let left = 0; while (!evs(s, 'depart').length && left < 10) { s.update(0.02); left += 0.02; }
  assert.ok(Math.abs(left - 2) < 0.05, '정차 ' + left);
  assert.equal(s.hold(0, 0), false);   // 서 있지 않을 때 0초는 할 일 없음
});
test('출발 방향: startTrain(x, y, from)은 변 from으로 들어온 쪽으로 달린다', () => {
  for (const [from, sign] of [[1, -1], [3, 1]]) {
    const g = make(); line(g, 0, 11, 3); assert.ok(g.startTrain(6, 3, from));
    const x0 = g.pose(0).x; for (let i = 0; i < 60; i++) g.update(1 / 60);
    assert.ok(Math.sign(g.pose(0).x - x0) === sign, 'from ' + from);
    assert.equal(g.trains[0].a, from);
  }
  const c = make(); draw(c, LOOP); assert.ok(c.startTrain(3, 2, 0)); assert.equal(c.trains[0].a, 0);
  assert.ok(c.startTrain(3, 2, 2)); assert.equal(c.trains[0].a, 2);
  assert.ok(c.startTrain(3, 2, 1)); assert.ok([0, 2].includes(c.trains[0].a));   // 없는 변은 기본 방향
});
test('속도와 방향: setSpeed는 0.5초에 바뀌고, reverse는 감속 뒤 반대로, 멈춤이면 바로 출발', () => {
  const g = make({ w: 80, h: 3 }); line(g, 0, 79, 1); g.startTrain(10, 1, 3);
  const go = s => { const a = g.pose(0).x; for (let i = 0; i < s * 60; i++) g.update(1 / 60); return g.pose(0).x - a; };
  go(1); assert.ok(Math.abs(go(1) - 1.5) < 1e-6);
  assert.equal(g.setSpeed(2.6), true); assert.equal(g.setSpeed(-1), false); go(1); assert.ok(Math.abs(go(1) - 2.6) < 1e-6);
  evs(g); g.reverse(0); go(0.2); assert.equal(g.pose(0).backward, false);
  go(1); assert.equal(g.pose(0).backward, true); assert.ok(evs(g, 'reverse').some(e => e.cause === 'button'));
  assert.ok(go(1) < -2);
  g.stopTrain(); go(1); assert.equal(go(1), 0); g.reverse(0); assert.equal(g.running, true); assert.ok(go(2) > 0);
});
test('5-3: 밟은 칸이 바뀌거나 지워질 때, 모두 없어질 때, 긋는 중일 때', () => {
  const g = make(); draw(g, LOOP); g.startTrain(1, 1); run(g, 1); evs(g);
  const p0 = g.pose(0); g.place(10, 6, 'curve'); assert.deepEqual(g.pose(0), p0); assert.equal(evs(g, 'jump').length, 0);  // 밟지 않은 칸
  const c = g.trains[0]; g.erase(c.x, c.y); assert.equal(evs(g, 'jump').length, 1); assert.ok(g.get(g.trains[0].x, g.trains[0].y));
  g.undo(); run(g, 1); g.clear(); assert.equal(g.pose(0), null); assert.equal(g.running, true); assert.deepEqual(g.poses(0), []);
  g.undo(); assert.ok(g.pose(0)); assert.ok(run(g, 3).seen.size > 2);
  // 긋는 중: 발밑을 지워도 손을 뗄 때까지 그 자리에 멈춰 있다
  const t = g.trains[0], at = g.pose(0); g.strokeStart(t.x + 0.5, t.y + 0.5, 'erase');
  for (let i = 0; i < 30; i++) g.update(1 / 30); assert.deepEqual(g.pose(0), at);
  g.strokeEnd(); const p = g.pose(0); assert.ok(p && g.get(Math.floor(p.x), Math.floor(p.y)));
});
test('시간 간격과 무관: 가속, 역 정차, 막다른 길이 dt 중간에 와도 같은 위치', () => {
  const at = dt => {
    const g = make(); line(g, 0, 9, 1); g.place(4, 1, 'station', 0); g.place(0, 1, 'station', 0); g.startTrain(6, 1, 1);
    let t = 0; while (t < 30 - 1e-9) { const s = Math.min(dt, 30 - t); g.update(s); t += s; if (Math.abs(t - 12) < dt / 2) g.reverse(0); }
    return g.poses(0).map(v => [v.x, v.y, v.shown]);
  };
  const a = at(1 / 60), b = at(1 / 60);
  assert.deepEqual(a, b);
  const c = at(0.1), d = at(0.05);
  c.forEach((v, i) => { assert.ok(Math.hypot(v[0] - d[i][0], v[1] - d[i][1]) < 1e-6, i + ' ' + v + ' / ' + d[i]); });
});
test('덩어리: component와 joined', () => {
  const g = make(); line(g, 1, 3, 1); line(g, 5, 7, 1); g.place(9, 5, 'curve');
  const a = g.component(1, 1), b = g.component(7, 1);
  assert.ok(a >= 0 && b >= 0 && a !== b); assert.equal(g.component(3, 1), a); assert.equal(g.component(0, 0), -1); assert.equal(g.component(-1, 0), -1);
  evs(g); g.place(4, 1, 'straight', 0); const j = evs(g, 'joined');
  assert.equal(j.length, 1); assert.deepEqual([j[0].a, j[0].b].sort(), [a, b].sort());
  assert.equal(g.component(1, 1), g.component(7, 1)); assert.equal(g.component(1, 1), Math.min(a, b));
  g.erase(4, 1); assert.notEqual(g.component(1, 1), g.component(7, 1)); assert.equal(evs(g, 'joined').length, 0);
});
test('역 정보: 그림표가 겹치지 않게 정해지고, 지웠다 되돌리면 이름도 돌아온다', () => {
  const g = make(); line(g, 0, 9, 1); g.place(2, 1, 'station', 0); g.place(5, 1, 'station', 0);
  let st = g.stations(); assert.deepEqual(st.map(s => [s.x, s.y]), [[2, 1], [5, 1]]); assert.notEqual(st[0].i, st[1].i);
  assert.ok(g.setStation(5, 1, { i: 7, n: '아주아주아주아주긴이름입니다' })); st = g.stations();
  assert.equal(st[1].i, 7); assert.equal(st[1].n.length, 12);
  g.erase(5, 1); assert.equal(g.stations().length, 1); g.undo(); assert.equal(g.stations()[1].i, 7);
  draw(g, [[5, 0], [5, 3]]); assert.equal(g.get(5, 1).t, 'station'); assert.equal(g.get(5, 1).i, 7);   // 긋기로 돌아도 그대로
  g.undo(); g.undo(); assert.equal(g.stations()[1].n, '');
  assert.equal(g.setStation(0, 1, { i: 1 }), false);
});
test('tapPiece: 같으면 돌리고, 다르면 바꾸고, 비면 놓고, 이어진 곡선과 교차에는 역을 놓지 않음', () => {
  const g = make(); draw(g, LOOP); draw(g, [[6, 3], [10, 3]]); draw(g, [[8, 1], [8, 5]]);
  assert.equal(g.tapPiece(1, 1, 'station'), false); assert.equal(g.get(1, 1).t, 'curve');   // 양쪽 이어진 곡선
  assert.equal(g.tapPiece(8, 3, 'station'), false);                                         // 교차
  assert.equal(g.tapPiece(2, 3, 'station'), true); assert.equal(g.get(2, 3).t, 'station'); assert.equal(links(g)['2,3'], '13');
  assert.equal(g.tapPiece(1, 2, 'tunnel'), true); assert.equal(links(g)['1,2'], '02');     // 직선 자리: 방향 유지
  assert.equal(g.tapPiece(2, 3, 'station'), true); assert.equal(links(g)['2,3'], '02');    // 같은 조각: 돌림
  assert.equal(g.tapPiece(10, 6, 'curve'), true); assert.equal(g.tapPiece(10, 6, 'station'), true);  // 외톨이 곡선은 바뀜
  assert.equal(g.tapPiece(20, 0, 'curve'), false); assert.equal(g.tapPiece(0, 0, 'nope'), false);
});
test('저장: dump → load가 같고, 이상한 항목만 버린다', () => {
  const g = make({ w: 128, h: 128 }); draw(g, LOOP.map(([x, y]) => [x + 60, y + 60])); g.place(62, 61, 'station', 0);
  g.setStation(62, 61, { i: 3, n: '곰' }); g.place(70, 70, 'cross'); g.startTrain(61, 61); g.setSpeed(2.6); g.setKind(0, 'diesel');
  for (let i = 0; i < 30; i++) g.update(0.05);
  const d = JSON.parse(JSON.stringify(g.dump()));
  assert.equal(d.p.length, 9 * 4); assert.deepEqual(d.st, [{ x: 62, y: 61, i: 3, n: '곰' }]);
  assert.equal(d.tr[0].k, 'diesel'); assert.equal(d.tr[0].sp, 1); assert.equal(d.tr[0].run, 1);
  const h = make({ w: 128, h: 128 }); assert.equal(h.load(d), 0);
  const e = h.dump(); assert.deepEqual(e.p, d.p); assert.deepEqual(e.st, d.st); assert.deepEqual(e.tr, d.tr);
  assert.equal(h.running, true); assert.equal(h.canUndo(), false); assert.ok(h.pose(0));
  const bad = { p: [1, 1, 0, 0, 999, 1, 0, 0, 2, 1, 77, 0, 1, 1, 1, 0, 3, 1, 0, 'x', 4, 1, 0, 1.5, 5], st: [{ x: 1, y: 1 }, null], sw: [[1, 1, 0]], tr: [{ x: 50, y: 50 }, { x: 1, y: 1, from: 3, k: '??' }] };
  assert.equal(h.load(bad), 6 + 2 + 1 + 1);   // p: 판 밖, 모르는 종류, 겹침, r 이상 2개, 남는 값 1 / st 2 / sw 1 / tr 1
  assert.deepEqual(h.dump().p, [1, 1, 0, 0]); assert.equal(h.trains[0].kind, 'steam'); assert.equal(h.trains[0].a, 3);
  const keep = JSON.stringify(h.dump());
  for (const junk of [null, 5, 'x', {}, { p: 'x' }]) assert.equal(h.load(junk), -1);
  assert.equal(JSON.stringify(h.dump()), keep);
  assert.equal(make().load({ p: [] }), 0);
});
test('makeRng: 같은 seed는 같은 수열, 0 이상 1 미만', () => {
  const a = L.makeRng(42), b = L.makeRng(42), c = L.makeRng(43);
  const xs = Array.from({ length: 1000 }, () => a());
  assert.deepEqual(xs.slice(0, 5), Array.from({ length: 5 }, () => b()));
  assert.notEqual(xs[0], c()); assert.ok(xs.every(v => v >= 0 && v < 1));
  for (const s of [0, -3, 2147483647, NaN, undefined, 1e15]) { const r = L.makeRng(s)(); assert.ok(r >= 0 && r < 1, String(s)); }
});
test('dirty와 eachIn: 바뀐 칸 사각형, 사각형 안만 돌기', () => {
  const g = make({ w: 128, h: 128 }); g.dirty(); draw(g, [[10, 20], [14, 20]]); g.place(12, 25, 'curve');
  assert.deepEqual(g.dirty(), { x0: 10, y0: 20, x1: 14, y1: 25 }); assert.equal(g.dirty(), null);
  const seen = []; g.eachIn(11, 19, 13, 30, (x, y, p, l) => seen.push([x, y, l.length])); assert.deepEqual(seen, [[11, 20, 1], [12, 20, 1], [13, 20, 1], [12, 25, 1]]);
});
test('여러 대: load로 기차 2대가 각자 달린다', () => {
  const g = make(); line(g, 0, 11, 1); line(g, 0, 11, 5);
  assert.equal(g.load(Object.assign(g.dump(), { tr: [{ x: 2, y: 1, from: 3, run: 1 }, { x: 9, y: 5, from: 1, run: 1 }, { x: 3, y: 5 }, { x: 4, y: 5 }] })), 1);
  assert.equal(g.trains.length, 3);
  for (let i = 0; i < 600; i++) g.update(1 / 30);
  [0, 1, 2].forEach(k => { const p = g.pose(k); assert.ok(p && offTrack(g, p.x, p.y) < 0.02); });
  assert.equal(g.pose(5), null); assert.equal(g.reverse(5), false); assert.equal(g.hold(5, 1), false);
});

// ---- 개수(EDU 1절) ----
const bud = g => g.getBudget();
const qev = g => g.takeEvents().filter(e => e.type === 'short' || e.type === 'budget');
test('개수: setBudget 없으면 제한 없음, null이면 해제, getBudget 복사본', () => {
  const g = make(); assert.equal(bud(g), null); assert.equal(g.short('rail'), false);
  draw(g, [[0, 0], [5, 0]]); assert.equal(bud(g), null);
  g.setBudget({ rail: 3, obj: 1 }); const b = bud(g); b.rail = 99; assert.deepEqual(bud(g), { rail: 3, obj: 1 });
  g.setBudget(null); assert.equal(bud(g), null); draw(g, [[0, 2], [9, 2]]); assert.equal(Object.keys(links(g)).length, 16);
  g.setBudget({ rail: 'x', obj: -4 }); assert.deepEqual(bud(g), { rail: 0, obj: 0 });
});
test('개수: 긋기는 새 칸 하나당 1, 이미 있는 칸 위는 0, 지우기는 돌려줌, 되돌리기는 반대', () => {
  const g = make(); g.setBudget({ rail: 20, obj: 5 });
  assert.equal(draw(g, [[0, 0], [5, 0]]), true); assert.equal(bud(g).rail, 14);
  draw(g, [[2, 0], [5, 0]]); assert.equal(bud(g).rail, 14);                 // 위로 덧긋기: 0
  draw(g, [[3, 0], [3, 3]]); assert.equal(bud(g).rail, 11);                 // 교차점 칸은 이미 있음, 새 칸 3개
  draw(g, [[0, 0], [5, 0]], 'erase'); assert.equal(bud(g).rail, 17);
  g.undo(); assert.equal(bud(g).rail, 11); g.undo(); assert.equal(bud(g).rail, 14);
  g.undo(); assert.equal(bud(g).rail, 20); assert.equal(Object.keys(links(g)).length, 0);
});
test('개수: 놓기, 돌리기 0, 같은 종류 바꾸기 0, 레일와 역 바꾸기는 한쪽 반환 한쪽 사용', () => {
  const g = make(); g.setBudget({ rail: 5, obj: 1 });
  g.place(1, 1, 'straight', 0); assert.deepEqual(bud(g), { rail: 4, obj: 1 });
  g.rotate(1, 1); g.place(1, 1, 'curve', 0); assert.deepEqual(bud(g), { rail: 4, obj: 1 });
  g.place(1, 1, 'station', 0); assert.deepEqual(bud(g), { rail: 5, obj: 0 });
  g.place(1, 1, 'tunnel', 0); assert.deepEqual(bud(g), { rail: 5, obj: 0 });   // 물건끼리 0
  g.place(2, 1, 'station', 0); assert.equal(g.get(2, 1), null); assert.equal(g.short('obj'), true);
  assert.ok(qev(g).some(e => e.type === 'short' && e.kind === 'obj'));
  g.place(1, 1, 'straight', 0); assert.deepEqual(bud(g), { rail: 4, obj: 1 });   // 역 -> 레일
  g.undo(); assert.deepEqual(bud(g), { rail: 5, obj: 0 }); g.undo(); g.undo();
  assert.deepEqual(bud(g), { rail: 4, obj: 1 }); g.undo(); g.undo(); g.undo(); assert.deepEqual(bud(g), { rail: 5, obj: 1 });
});
test('개수: 0개이면 긋기, 놓기, 레일 바꾸기가 판을 만들지 않고 short를 냄', () => {
  const g = make(); g.setBudget({ rail: 0, obj: 3 }); g.takeEvents();
  assert.equal(draw(g, [[0, 0], [4, 0]]), false); assert.equal(g.get(0, 0), null);
  assert.ok(qev(g).some(e => e.type === 'short' && e.kind === 'rail'));
  assert.equal(g.place(3, 3, 'straight', 0), false); assert.equal(g.get(3, 3), null); assert.equal(g.canUndo(), false);
  g.place(3, 3, 'station', 0); g.place(3, 3, 'curve', 0);                  // 역 -> 레일: 레일 -1 인데 0개
  assert.equal(g.get(3, 3).t, 'station'); assert.deepEqual(bud(g), { rail: 0, obj: 2 });
  g.erase(3, 3); assert.deepEqual(bud(g), { rail: 0, obj: 3 });            // 0이어도 지우기는 된다
});
test('개수: 긋는 도중 모자라면 살 수 있는 앞부분까지, 되짚으면 다시 이어짐, 취소하면 전부 반환', () => {
  const g = make(); g.setBudget({ rail: 4, obj: 0 }); g.takeEvents();
  g.strokeStart(0.5, 0.5, 'draw'); g.strokeTo(8.5, 0.5);
  assert.equal(Object.keys(links(g)).length, 4); assert.equal(bud(g).rail, 0);
  assert.equal(g.get(3, 0).t, 'straight'); assert.equal(g.get(4, 0), null);
  assert.equal(g.takeEvents().filter(e => e.type === 'short').length, 1);
  g.strokeTo(2.5, 0.5); assert.equal(bud(g).rail, 1);                      // 되짚음: 돌려받음
  g.strokeTo(6.5, 0.5); assert.equal(bud(g).rail, 0);
  assert.equal(g.strokeCancel(), true); assert.deepEqual(bud(g), { rail: 4, obj: 0 }); assert.equal(g.canUndo(), false);
  g.strokeStart(0.5, 0.5, 'draw'); g.strokeTo(8.5, 0.5); assert.equal(g.strokeEnd(), true);
  assert.equal(bud(g).rail, 0); g.undo(); assert.equal(bud(g).rail, 4);
  draw(g, [[0, 0], [3, 0]]); draw(g, [[0, 0], [3, 0]], 'erase'); assert.equal(bud(g).rail, 4);
  g.strokeStart(0.5, 0.5, 'erase'); g.strokeTo(0.5, 2.5); g.strokeCancel(); assert.equal(bud(g).rail, 4);
});
test('개수: 지우기를 되돌릴 때 모자라면 막히고 기록은 남음', () => {
  const g = make(); g.setBudget({ rail: 3, obj: 0 }); draw(g, [[0, 0], [3, 0]]); assert.equal(bud(g).rail, 0);
  g.erase(1, 0); assert.equal(bud(g).rail, 1); g.setBudget({ rail: 0, obj: 0 }); g.takeEvents();
  assert.equal(g.undo(), false); assert.ok(g.canUndo()); assert.equal(g.get(1, 0), null);
  assert.ok(qev(g).some(e => e.type === 'short'));
  g.setBudget({ rail: 1, obj: 0 }); assert.equal(g.undo(), true); assert.notEqual(g.get(1, 0), null); assert.equal(bud(g).rail, 0);
});
test('개수: 처음부터 있던(fixed) 칸은 지워도 반환 0, 되돌리면 0, 다시 긋는 것은 일반 칸', () => {
  const src = make(); draw(src, [[0, 0], [4, 0]]); const data = src.dump();
  const g = make(); g.load(data); g.setBudget({ rail: 2, obj: 0 });
  g.erase(1, 0); assert.equal(bud(g).rail, 2); g.undo(); assert.equal(bud(g).rail, 2);
  g.rotate(2, 0); g.erase(2, 0); assert.equal(bud(g).rail, 2);              // 돌려도 fixed 유지
  g.place(2, 0, 'straight', 1); assert.equal(bud(g).rail, 1); g.erase(2, 0); assert.equal(bud(g).rail, 2);
  g.place(3, 0, 'station', 1); assert.deepEqual(bud(g), { rail: 2, obj: -0 + 0 });  // obj 0개: 막힘
  g.setBudget({ rail: 2, obj: 1 }); g.place(3, 0, 'station', 1); assert.deepEqual(bud(g), { rail: 2, obj: 0 });
  g.erase(3, 0); assert.deepEqual(bud(g), { rail: 2, obj: 1 });             // 역 칸은 새로 쓴 것이라 돌려줌
  g.clear(); assert.deepEqual(bud(g), { rail: 2, obj: 1 });
  const h = make(); h.load(data, { fixed: false }); h.setBudget({ rail: 0, obj: 0 }); h.erase(1, 0); assert.equal(bud(h).rail, 1);
  assert.deepEqual(JSON.parse(JSON.stringify(g.dump())), { p: [], fx: [], st: [], sw: [], tr: [] });   // 저장에 개수 없음, fixed는 fx 좌표만
  assert.equal(JSON.stringify(make().dump()).includes('rail'), false);
  assert.deepEqual(g.get(0, 0), null); assert.deepEqual(Object.keys(src.get(0, 0)).sort(), ['r', 't']);
});
test('개수: 저장 후 열어도(fixed:false) 처음 판 칸은 fixed, 사용자가 놓은 칸은 일반', () => {
  const src = make(); draw(src, [[0, 0], [4, 0]]);
  const g = make(); g.load(src.dump()); g.setBudget({ rail: 0, obj: 0 });
  g.setBudget({ rail: 1, obj: 0 }); g.place(6, 3, 'straight', 0);   // 사용자 칸
  const d = JSON.parse(JSON.stringify(g.dump()));
  assert.ok(d.fx.length === 2 * 5 && !d.fx.join().includes('6,3'));
  const h = make(); h.load(d, { fixed: false }); h.setBudget({ rail: 0, obj: 0 });
  h.erase(1, 0); assert.equal(bud(h).rail, 0);                       // 처음 판: 개수 변화 없음
  h.erase(6, 3); assert.equal(bud(h).rail, 1);                       // 사용자 칸: 돌려줌
  const o = make(); o.load({ p: d.p }, { fixed: false }); o.setBudget({ rail: 0, obj: 0 }); o.erase(1, 0); assert.equal(bud(o).rail, 1);  // 이전 저장(fx 없음)
});
test('개수: 최대치를 넘는 몫은 버리고, 모두 지우기는 지운 만큼', () => {
  const g = make(); g.setBudget({ rail: 10, obj: 0, railMax: 12 }); draw(g, [[0, 0], [5, 0]]); assert.equal(bud(g).rail, 4);
  g.clear(); assert.equal(bud(g).rail, 10); g.setBudget({ rail: 11, obj: 0, railMax: 12 }); draw(g, [[0, 0], [5, 0]]);
  g.setBudget({ rail: 12, obj: 0, railMax: 12 }); g.erase(0, 0); assert.equal(bud(g).rail, 12);
  g.setBudget({ rail: 99, obj: 99, railMax: 30, objMax: 10 }); assert.deepEqual(bud(g), { rail: 30, obj: 10 });
});
test('개수: 판 크기 128x128에서도 긋기가 느려지지 않음', () => {
  const g = make({ w: 128, h: 128 }); g.setBudget({ rail: 30, obj: 0 }); const t0 = Date.now();
  for (let i = 0; i < 200; i++) { draw(g, [[0, i % 100], [60, i % 100]]); g.undo(); }
  assert.ok(Date.now() - t0 < 1500, String(Date.now() - t0)); assert.equal(bud(g).rail, 30);
  draw(g, [[0, 0], [127, 0]]); assert.equal(bud(g).rail, 0); assert.equal(Object.keys(links(g)).length, 30);
});

// ---- 분기(묶음 K, SPEC 8) ----
const UNIT = [[0, -1], [1, 0], [0, 1], [-1, 0]];
// 가운데 (6,3)에 분기 조각, 네 변마다 길이 3의 직선 팔(조각이 쓰는 변만). 팔 끝은 막다른 길
function swBoard(type, r, opt = {}) {
  const g = make(), sd = L.SHAPES.square.pieces[type];
  g.place(6, 3, type, r);
  const sides = new Set(); for (const l of sd.links) for (const d of l) sides.add((d + r) % 4);
  for (const d of sides) for (let k = 1; k <= 3; k++) g.place(6 + UNIT[d][0] * k, 3 + UNIT[d][1] * k, 'straight', d % 2 ? 0 : 1);
  return { g, sides: [...sides] };
}
// SPEC 8-1 표(손으로 옮김): 상태별 열린 길(r0). 규칙 구현과 따로 쓴 기댓값
const SPEC81 = { yl: [[[2, 0]], [[2, 3]]], yr: [[[2, 0]], [[2, 1]]], yt: [[[2, 3]], [[2, 1]]], cross: [[[1, 3], [0, 2]], [[0, 1], [2, 3]]] };
const STEM = { yl: 2, yr: 2, yt: 2 };
// 변 e로 들어오면 나갈 변과 그 뒤 상태(SPEC 8-3)
function expectExit(type, r, state, e) {
  const rot = d => (d + r) % 4, open = SPEC81[type][state].map(l => l.map(rot));
  const find = (ls, f) => { for (const l of ls) { if (l[0] === f) return l[1]; if (l[1] === f) return l[0]; } return -1; };
  if (type === 'cross') return { out: find(open, e), state };
  if (e === rot(STEM[type])) return { out: find(open, e), state };
  const wantState = SPEC81[type].findIndex(ls => find(ls.map(l => l.map(rot)), e) >= 0);
  return { out: rot(STEM[type]), state: wantState };
}
// 변 e 쪽 팔의 둘째 칸에서 가운데로 달려, 처음 막다른 길에서 돌아선 팔(변 번호)과 이벤트를 돌려준다
function shoot(g, e) {
  g.takeEvents(); g.startTrain(6 + UNIT[e][0] * 2, 3 + UNIT[e][1] * 2, e);
  let out = -1; const evs = [];
  for (let i = 0; i < 1200 && out < 0; i++) {
    g.update(1 / 60);
    for (const ev of g.takeEvents()) { evs.push(ev); if (ev.type === 'reverse' && ev.cause === 'end') out = UNIT.findIndex(u => u[0] === Math.sign(ev.x - 6) && u[1] === Math.sign(ev.y - 3)); }
  }
  return { out, evs };
}
test('분기 4종 x 회전 4 x 상태 2 x 들어오는 변: 8-3 표와 같은 길로 간다(양쪽 방향)', () => {
  for (const type of ['yl', 'yr', 'yt', 'cross']) for (let r = 0; r < 4; r++) {
    const rr = type === 'cross' ? 0 : r;
    for (let state = 0; state < 2; state++) {
      const { g, sides } = swBoard(type, rr);
      if (state) assert.equal(g.toggleSwitch(6, 3), 'now');
      assert.equal(g.switchAt(6, 3).state, state);
      for (const e of sides) {
        const g2 = swBoard(type, rr).g; if (state) g2.toggleSwitch(6, 3);
        const want = expectExit(type, rr, state, e), res = shoot(g2, e);
        assert.equal(res.out, want.out, `${type} r${rr} 상태${state} 들어옴${e}`);
        assert.equal(g2.switchAt(6, 3).state, want.state, `${type} r${rr} 상태${state} 들어옴${e} 뒤 상태`);
      }
    }
  }
});
test('분기: 닫힌 가지로 들어오면 멈추지 않고 열리며 switch 이벤트 {x,y,state}', () => {
  const { g } = swBoard('yr', 0);   // 줄기 아래, 열린 길 위, 닫힌 가지 오른쪽(1)
  const res = shoot(g, 1);
  assert.equal(res.out, 2);
  const ev = res.evs.find(e => e.type === 'switch'); assert.deepEqual({ x: ev.x, y: ev.y, state: ev.state }, { x: 6, y: 3, state: 1 });
  assert.equal(res.evs.filter(e => e.type === 'reverse').length >= 1, true);
});
test('분기: 차량이 걸친 동안 톡은 예약, 다시 톡은 취소, 나가면 바뀜. 지나온 길은 안 바뀐다', () => {
  const { g } = swBoard('yr', 0); g.takeEvents(); g.startTrain(6, 5, 2 ^ 2); // 줄기 쪽 팔에서 가운데로(변 2로 들어옴: 아래쪽 이웃에서 옴)
  g.startTrain(6, 5, 2);
  let t = 0; while (!g.switchAt(6, 3).locked && t++ < 600) g.update(1 / 60);
  assert.ok(g.switchAt(6, 3).locked);
  assert.equal(g.toggleSwitch(6, 3), 'reserved'); assert.equal(g.switchAt(6, 3).state, 0); assert.equal(g.switchAt(6, 3).pending, true);
  assert.equal(g.toggleSwitch(6, 3), 'cancelled'); assert.equal(g.toggleSwitch(6, 3), 'reserved');
  let sawSwitch = null;
  for (let i = 0; i < 300 && !sawSwitch; i++) { g.update(1 / 60); sawSwitch = g.takeEvents().find(e => e.type === 'switch'); if (!sawSwitch) assert.ok(g.switchAt(6, 3).locked || g.switchAt(6, 3).state === 1); }
  assert.ok(sawSwitch && sawSwitch.state === 1); assert.equal(g.switchAt(6, 3).locked, false);
  assert.equal(g.toggleSwitch(0, 0), false);
});
test('분기: 무작위 전환 1000번 중에도 차량이 선로에서 안 벗어나고 튀지 않는다(여러 대 포함)', () => {
  for (const type of ['yl', 'yr', 'yt', 'cross']) {
    const { g } = swBoard(type, 0); let s = 7; const rnd = m => { s = (Math.imul(s, 1103515245) + 12345) >>> 0; return (s >>> 8) % m; };
    g.setSpeed(2.6); g.startTrain(6, 5, 2); if (type !== 'cross') g.startTrain(6, 1, 0); else g.startTrain(3, 3, 3);
    let jumps = 0, prev = [0, 1].map(i => g.pose(i));
    for (let i = 0; i < 1000; i++) {
      if (i % 3 === 0) g.toggleSwitch(6, 3);
      g.update(1 / 60); jumps += g.takeEvents().filter(e => e.type === 'jump').length;
      g.trains.forEach((tr, k) => {
        for (const v of g.poses(k)) if (v.shown) assert.ok(g.get(Math.floor(v.x), Math.floor(v.y)), `${type} 차량이 선로 밖 ${v.x},${v.y}`);
        const p = g.pose(k); assert.ok(Math.hypot(p.x - prev[k].x, p.y - prev[k].y) < 0.1); prev[k] = p;
      });
    }
    assert.equal(jumps, 0, type);
  }
});
test('자동 분기: 줄기로 들어온 기차가 나가면 번갈아 바뀌고, 가지로 들어온 기차는 번갈아 바꾸지 않는다', () => {
  const { g } = swBoard('yr', 0); assert.equal(g.setAuto(6, 3, true), true); assert.equal(g.setAuto(6, 3, true), false);
  const r1 = shoot(g, 2); assert.equal(r1.out, 0);   // 처음 열린 길(위)로 나감
  assert.equal(g.switchAt(6, 3).state, 1, '줄기로 들어온 기차가 나간 뒤 다음 길로');
  const g2 = swBoard('yr', 0).g; g2.setAuto(6, 3, true); const r2 = shoot(g2, 0);   // 열린 가지(위)로 들어옴 → 줄기로 나감
  assert.equal(r2.out, 2); assert.equal(g2.switchAt(6, 3).state, 0);
  assert.equal(r2.evs.some(e => e.type === 'switch'), false);
  assert.equal(g2.setAuto(0, 0, true), false); assert.equal(swBoard('cross', 0).g.setAuto(6, 3, true), false);
  g.toggleSwitch(6, 3); assert.equal(g.switchAt(6, 3).state, 0);   // 톡으로 다음 길 바꾸기
});
test('분기: dump/load 왕복, 이상한 sw는 그것만 버린다', () => {
  const { g } = swBoard('yt', 1); g.toggleSwitch(6, 3); g.setAuto(6, 3, true);
  g.place(1, 1, 'cross', 0); g.toggleSwitch(1, 1);
  const d = JSON.parse(JSON.stringify(g.dump())); assert.deepEqual(d.sw, [[1, 1, 1], [6, 3, 1, 1]]);
  const h = make(); assert.equal(h.load(d, { fixed: false }), 0);
  assert.deepEqual(h.dump(), g.dump()); assert.deepEqual(h.switchAt(6, 3), { state: 1, auto: true, pending: false, locked: false });
  const bad = JSON.parse(JSON.stringify(d)); bad.sw.push([6, 3, 0], [0, 0, 1], [1, 1, 5], 'x', [1, 1]);
  assert.equal(make().load(bad), 5); assert.equal(make().load({ p: d.p, sw: 7 }), 0);
  const old = make(); assert.equal(old.load({ p: d.p, st: [], tr: [] }), 0); assert.equal(old.switchAt(6, 3).state, 0);   // sw 없는 옛 저장
  const cr = make(); cr.load({ p: [1, 1, 4, 0], sw: [[1, 1, 1, 1]] }); assert.equal(cr.switchAt(1, 1).auto, false);
});
test('분기: 개수 rail 1을 쓰고 되돌리면 돌려준다, 지웠다 되돌리면 상태도 돌아온다, 전환은 되돌리기에 안 들어감', () => {
  const g = make(); g.setBudget({ rail: 5, obj: 0 });
  assert.equal(g.place(3, 3, 'yl', 0), true); assert.equal(bud(g).rail, 4);
  g.toggleSwitch(3, 3); assert.equal(bud(g).rail, 4); assert.equal(g.canUndo(), true);
  g.erase(3, 3); assert.equal(bud(g).rail, 5); g.undo(); assert.equal(bud(g).rail, 4); assert.equal(g.switchAt(3, 3).state, 1);
  g.undo(); assert.equal(bud(g).rail, 5); assert.equal(g.switchAt(3, 3), null);
  g.place(3, 3, 'yl', 0); g.rotate(3, 3); assert.equal(g.switchAt(3, 3).state, 0);
  g.toggleSwitch(3, 3); g.rotate(3, 3); assert.equal(g.switchAt(3, 3).state, 1);   // 돌려도 상태 유지
});
test('분기: 128x128에서 분기 500개 전환과 주행이 느려지지 않는다', () => {
  const g = make({ w: 128, h: 128 }); let n = 0;
  for (let i = 0; i < 500; i++) g.place((i % 25) * 5, Math.floor(i / 25) * 5, ['yl', 'yr', 'yt', 'cross'][i % 4], i % 4);
  g.startTrain(0, 0); g.setSpeed(2.6); const t0 = Date.now();
  for (let i = 0; i < 1000; i++) { g.toggleSwitch((i % 25) * 5, (Math.floor(i / 25) % 20) * 5); g.update(1 / 60); g.takeEvents(); n++; }
  assert.ok(Date.now() - t0 < 1000, String(Date.now() - t0));
  assert.equal(g.dump().sw.length, 500);
});

console.log(failed ? failed + '개 실패' : '모두 통과');
process.exit(failed ? 1 : 0);
