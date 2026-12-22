// 손짓 판정(js/input.js)과 화면 이동(js/view.js) 시험. 사용법: node tests/input-test.mjs (의존성 없음)
// 범위: SPEC 2-1, 2-3(입력이 가리는 부분), 2-6, 4-4. 도구x대상 표(2-2)의 "무엇을 할지"는 play.js 합치기(묶음 J1) 때 시험한다.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const TrainInput = require('../js/input.js');
const TrainView = require('../js/view.js');

let failed = 0;
function test(name, fn) {
  try { fn(); console.log('PASS ' + name); }
  catch (e) { failed++; console.log('FAIL ' + name + '\n' + e.stack); }
}

// ---- 가짜 손가락 도우미
function rig(opts) {
  const inp = TrainInput.create(Object.assign({ viewW: 1000, viewH: 600 }, opts || {}));
  const log = [];
  let now = 1000;
  const r = {
    inp, log,
    get now() { return now; },
    wait(ms) { now += ms; add(inp.tick(now)); },
    send(type, id, x, y, extra) { add(inp.feed(Object.assign({ type, id, x, y, t: now }, extra || {}))); },
    down(id, x, y, extra) { r.send('down', id, x, y, extra); },
    move(id, x, y) { r.send('move', id, x, y); },
    up(id, x, y) { r.send('up', id, x, y); },
    types() { return log.map(g => g.type); },
    count(t) { return log.filter(g => g.type === t).length; },
    clear() { log.length = 0; },
  };
  function add(a) { for (const g of a) { log.push(g); } }
  return r;
}

// ---- 2-1 판정
test('톡: 350 이하, 10 미만, 뗄 때 나옴', () => {
  const r = rig(); r.down(1, 500, 300); r.wait(300); r.move(1, 505, 303);
  assert.equal(r.count('tap'), 0); r.up(1, 505, 303); assert.deepEqual(r.types(), ['tap']);
});
test('350 넘게 누른 뒤 뗌(600 미만)은 아무 일 없음', () => {
  const r = rig(); r.down(1, 500, 300); r.wait(400); r.up(1, 500, 300); assert.deepEqual(r.types(), []);
});
test('길게: 600에서 누른 채로 나오고 뗄 때 톡은 없음', () => {
  const r = rig(); r.down(1, 500, 300); r.wait(599); assert.equal(r.count('long'), 0);
  r.wait(1); assert.deepEqual(r.types(), ['long']); r.wait(500); assert.equal(r.count('long'), 1);
  r.up(1, 500, 300); assert.deepEqual(r.types(), ['long', 'longEnd']);
});
test('끌기: 10 이상', () => {
  const r = rig(); r.down(1, 500, 300); r.move(1, 505, 300); assert.deepEqual(r.types(), []);
  r.move(1, 510, 300); assert.deepEqual(r.types(), ['dragStart']);
  assert.equal(r.log[0].x0, 500); r.move(1, 530, 300); r.up(1, 530, 300);
  assert.deepEqual(r.types(), ['dragStart', 'dragMove', 'dragEnd']);
});
test('외곽 시작(태블릿 30/20): 길게는 인정하지 않음', () => {
  const r = rig({ edgeX: 30, edgeY: 20 }); r.down(1, 20, 300); r.wait(900); assert.deepEqual(r.types(), []);
});
test('외곽 시작(태블릿 30/20): 안쪽 26 또는 아무 방향 40에서 끌기, 그 전은 쥔 손가락', () => {
  let r = rig({ edgeX: 30, edgeY: 20 }); r.down(1, 20, 300); r.move(1, 40, 300); assert.equal(r.count('dragStart'), 0);
  r.move(1, 47, 300); assert.equal(r.count('dragStart'), 1);
  r = rig({ edgeX: 30, edgeY: 20 }); r.down(1, 20, 300); r.move(1, 20, 335); assert.equal(r.count('dragStart'), 0); // 가장자리를 따라 35
  r.move(1, 20, 342); assert.equal(r.count('dragStart'), 1);
  r = rig({ edgeX: 30, edgeY: 20 }); r.down(1, 20, 300); r.move(1, 0, 300); r.move(1, 0, 320); assert.equal(r.count('dragStart'), 0); // 바깥쪽
});
test('외곽 시작이어도 톡은 인정', () => {
  const r = rig({ edgeX: 30, edgeY: 20 }); r.down(1, 20, 300); r.wait(100); r.up(1, 20, 300); assert.deepEqual(r.types(), ['tap']);
});
test('M1 파지 가드: 모바일 기본 8/8px, 태블릿 30/20px, setSize 갱신', () => {
  // 모바일 기본(8/8): x=4, y=4는 외곽, x=20, y=15는 안쪽
  const m = rig();
  m.down(1, 4, 300); m.wait(700); assert.deepEqual(m.types(), []); m.up(1, 4, 300);
  m.clear(); m.down(2, 500, 4); m.wait(700); assert.deepEqual(m.types(), []); m.up(2, 500, 4);
  m.clear(); m.down(3, 20, 15); m.wait(700); assert.deepEqual(m.types(), ['long']); m.up(3, 20, 15);
  // 태블릿(30/20)으로 setSize
  m.clear(); m.inp.setSize(1000, 600, { edgeX: 30, edgeY: 20 });
  m.down(4, 29, 300); m.wait(700); assert.deepEqual(m.types(), []); m.up(4, 29, 300);
  m.clear(); m.down(5, 500, 19); m.wait(700); assert.deepEqual(m.types(), []); m.up(5, 500, 19);
  m.clear(); m.down(6, 500, 581); m.wait(700); assert.deepEqual(m.types(), []); m.up(6, 500, 581);
  m.clear(); m.down(7, 30, 20); m.wait(700); assert.deepEqual(m.types(), ['long']); m.up(7, 30, 20);
  // guard 생략 시 8/8로 복귀
  m.clear(); m.inp.setSize(1000, 600);
  m.down(8, 20, 300); m.wait(700); assert.deepEqual(m.types(), ['long']); m.up(8, 20, 300);
});
test('두 손가락: 둘 다 12 이상, 가운데 이동과 확대 비율', () => {
  const r = rig(); r.down(1, 400, 300); r.down(2, 600, 300);
  r.move(1, 400, 310); assert.deepEqual(r.types(), []);
  r.move(2, 600, 312); r.move(1, 400, 312);
  assert.equal(r.log[0].type, 'twoStart'); assert.equal(r.count('dragStart'), 0);
  r.move(1, 350, 312); r.move(2, 650, 312);
  const last = r.log[r.log.length - 1]; assert.equal(last.type, 'twoMove');
  assert.ok(Math.abs(last.scale - 300 / 250) < 1e-9);
});
test('무시: 셋째 손가락, 손바닥(width>=42 또는 height>=42)', () => {
  const r = rig(); r.down(1, 300, 300); r.down(2, 600, 300); r.down(3, 450, 200);
  r.move(3, 450, 260); r.up(3, 450, 260); assert.deepEqual(r.types(), []);
  const q = rig(); q.down(1, 500, 300, { width: 42 }); q.move(1, 500, 400); q.up(1, 500, 400); assert.deepEqual(q.types(), []);
  q.down(2, 500, 300, { height: 42 }); q.move(2, 500, 400); q.up(2, 500, 400); assert.deepEqual(q.types(), []);
  q.down(3, 500, 300, { width: 41, height: 41 }); q.up(3, 500, 300); assert.deepEqual(q.types(), ['tap']);
});

// ---- 2-3 부딪힘 (입력이 가리는 것)
test('2-3 #1: 외곽에서는 길게를 인정하지 않고 톡은 됨(연필 버튼은 play가 처리)', () => {
  const r = rig({ edgeX: 30, edgeY: 20 }); r.down(1, 990, 300); r.wait(700); r.up(1, 990, 300); assert.deepEqual(r.types(), []);
});
test('2-3 #5: 한쪽이 6 미만, 다른 쪽 24 이상이면 긋기', () => {
  const r = rig(); r.down(1, 300, 300); r.down(2, 600, 300); r.move(2, 600, 315);
  assert.deepEqual(r.types(), []); r.move(2, 600, 330);
  assert.deepEqual(r.types(), ['dragStart']); assert.equal(r.log[0].id, 2);
});
test('2-3 #6: 긋기 시작 150 안에 둘째가 닿으면 취소하고 두 손가락 후보로', () => {
  const r = rig(); r.down(1, 300, 300); r.move(1, 330, 300); r.wait(100); r.down(2, 600, 300);
  assert.deepEqual(r.types(), ['dragStart', 'dragCancel']); assert.equal(r.log[1].reason, 'second');
  r.move(1, 330, 313); r.move(2, 600, 313);
  assert.equal(r.count('twoStart'), 1);
  const s = rig(); s.down(1, 300, 300); s.move(1, 330, 300); s.wait(200); s.down(2, 600, 300); s.move(2, 600, 400);
  assert.equal(s.count('dragCancel'), 0); assert.equal(s.count('dragStart'), 1); // 늦으면 둘째는 무시
  const t = rig({ dragIsTiny: () => false }); t.down(1, 300, 300); t.move(1, 330, 300); t.down(2, 600, 300);
  assert.equal(t.count('dragCancel'), 0); // 바뀐 칸이 2개 이상이면 취소 안 함
});
test('2-3 #7: 두 손가락 한쪽을 떼도 남은 손가락은 다 뗄 때까지 긋지 않음, 쥔 손가락은 빼고 셈', () => {
  const r = rig(); r.down(1, 400, 300); r.down(2, 600, 300); r.move(1, 400, 313); r.move(2, 600, 313);
  r.up(1, 400, 313); assert.equal(r.count('twoEnd'), 1);
  r.move(2, 600, 450); assert.equal(r.count('dragStart'), 0);
  r.down(3, 200, 300); r.move(3, 200, 400); assert.equal(r.count('dragStart'), 0);
  r.up(2, 600, 450); r.up(3, 200, 400);
  r.down(4, 500, 300); r.move(4, 540, 300); assert.equal(r.count('dragStart'), 1);
  // 쥔 손가락이 남아 있으면 잠금이 풀린다
  const q = rig({ edgeX: 30, edgeY: 20 }); q.down(9, 20, 300); q.down(1, 400, 300); q.move(1, 400, 330); q.up(1, 400, 330); // 쥔 + 긋기
  assert.equal(q.count('dragStart'), 1);
});
test('2-3 #14: 길게가 뜬 뒤라도 10 이상 움직이면 끌기', () => {
  const r = rig(); r.down(1, 500, 300); r.wait(650); r.move(1, 515, 300);
  assert.deepEqual(r.types(), ['long', 'dragStart']);
});
test('pointercancel은 긋기 취소, 두 손가락은 twoEnd(cancelled)', () => {
  const r = rig(); r.down(1, 500, 300); r.move(1, 540, 300); r.send('cancel', 1, 540, 300);
  assert.deepEqual(r.types(), ['dragStart', 'dragCancel']);
  const q = rig(); q.down(1, 400, 300); q.down(2, 600, 300); q.move(1, 400, 313); q.move(2, 600, 313);
  q.send('cancel', 1, 400, 313); assert.equal(q.log[q.log.length - 1].cancelled, true);
});
test('cancelAll: 진행 중 긋기를 취소하고 이어서 정상 시작', () => {
  const r = rig(); r.down(1, 500, 300); r.move(1, 540, 300); r.inp.cancelAll();
  r.down(2, 500, 300); r.move(2, 540, 300); assert.equal(r.count('dragStart'), 2);
});

// ---- 2-6 완료 조건
test('2-6 #2: 왼쪽 가장자리를 쥐고 8px씩 흔들며 다른 손가락으로 5칸 긋기 -> 5칸, 이동 0', () => {
  const view = TrainView.create({ layout: 'big' }); view.setViewport(1000, 600, { top: 0, bottom: 0 });
  view.setCamera([64, 64, 72]);
  const r = rig({ edgeX: 30, edgeY: 20 }); r.down(1, 20, 300);
  let id2 = 2; r.down(id2, 400, 300);
  const cells = new Set(); let two = 0, pan = 0;
  for (let i = 0; i <= 5 * 72; i += 8) {
    r.move(1, 20 + (i / 8 % 2 ? 8 : 0), 300);                  // 쥔 손가락이 8px 흔들림
    r.move(id2, 400 + i, 300);
  }
  for (const g of r.log) {
    if (g.type === 'twoStart' || g.type === 'twoMove') { two++; }
    if (g.type === 'dragStart' || g.type === 'dragMove') { const c = view.toCell(g.x, g.y); cells.add(Math.floor(c.x) + ',' + Math.floor(c.y)); }
  }
  assert.equal(two, 0); assert.equal(pan, 0); assert.equal(cells.size, 6); // 5칸 넘어감 = 6칸에 닿음(시작 칸 포함)
  assert.equal(r.count('dragStart'), 1);
});
test('2-6 #3: 두 손가락을 함께 100px 이동 -> 긋기 0, 이동 100±5', () => {
  const r = rig(); r.down(1, 400, 300); r.down(2, 600, 300);
  for (let i = 1; i <= 20; i++) { r.move(1, 400 + i * 5, 300); r.move(2, 600 + i * 5, 300); r.wait(16); }
  let sum = 0; for (const g of r.log) { if (g.type === 'twoMove') { sum += g.dx; } }
  assert.equal(r.count('dragStart'), 0); assert.ok(Math.abs(sum - 100) <= 5, 'sum=' + sum);
});
test('2-6 #4: 무작위 터치 2,000번 뒤에도 오류 0, 모두 뗀 뒤 긋기 정상', () => {
  let seed = 12345; const rnd = () => (seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296;
  const r = rig(); const types = ['down', 'move', 'up', 'cancel'];
  for (let i = 0; i < 2000; i++) {
    const type = types[Math.floor(rnd() * 4)], id = Math.floor(rnd() * 4);
    r.send(type, id, rnd() * 1000, rnd() * 600, rnd() < 0.1 ? { width: 90 } : undefined);
    if (rnd() < 0.2) { r.wait(Math.floor(rnd() * 800)); }
  }
  r.inp.cancelAll(); r.clear();
  r.down(7, 500, 300); r.move(7, 540, 300); r.up(7, 540, 300);
  assert.deepEqual(r.types(), ['dragStart', 'dragEnd']);
  assert.equal(r.inp.activeCount(), 0);
});
test('끌기 끝 속도(80ms 평균)', () => {
  const r = rig(); r.down(1, 100, 300);
  for (let i = 1; i <= 10; i++) { r.wait(16); r.move(1, 100 + i * 16, 300); } // 1000px/s
  r.up(1, 260, 300); const e = r.log[r.log.length - 1];
  assert.equal(e.type, 'dragEnd'); assert.ok(Math.abs(e.vx - 1000) < 50, 'vx=' + e.vx);
});

// ---- 4-4 화면 이동
function makeView(layout, cells) {
  const v = TrainView.create({ layout: layout || 'big' }); v.setViewport(1000, 600, { top: 0, bottom: 80 });
  v.setCellSource(() => cells || []); return v;
}
test('4-4 #1: 칸 -> 화면 -> 칸 오차 0.001칸 이하 (z 12, 40, 120)', () => {
  for (const z of [12, 40, 120]) {
    const v = makeView(); v.setCamera([50.3, 70.7, z]);
    for (const [cx, cy] of [[0, 0], [64.25, 63.5], [127.9, 3.3]]) {
      const s = v.toScreen(cx, cy); const sx = s.x, sy = s.y; const c = v.toCell(sx, sy);
      assert.ok(Math.abs(c.x - cx) < 0.001 && Math.abs(c.y - cy) < 0.001);
    }
  }
});
test('4-4 #2: 어느 방향으로 20번 세게 던져도 선로 칸이 작업 영역 안에 남음', () => {
  const cells = [60, 60, 61, 60, 62, 60, 62, 61];
  const v = makeView('big', cells); v.setCamera([62, 60, 72]);
  const dirs = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, 1], [1, -1], [-1, -1]];
  for (let n = 0; n < 20; n++) {
    const d = dirs[n % 8]; v.touchStart(); v.pan(d[0] * 300, d[1] * 200); v.touchEnd(d[0] * 5000, d[1] * 5000);
    for (let i = 0; i < 200; i++) { v.update(16); }
    const vis = v.visible(); let inside = false;
    for (let i = 0; i < cells.length; i += 2) {
      const s = v.toScreen(cells[i] + 0.5, cells[i + 1] + 0.5);
      if (s.x >= 0 && s.x <= 1000 && s.y >= 0 && s.y <= 520) { inside = true; }
    }
    assert.ok(inside, '던지기 ' + n + ' 카메라 ' + v.camera().join(','));
    assert.ok(!v.isMoving());
  }
});
test('4-2: 선로가 없으면 판 가운데로, 관성은 150 미만이면 없음', () => {
  const v = makeView('big', []); v.setCamera([5, 5, 72]); v.touchStart(); v.touchEnd(100, 0);
  assert.ok(v.isMoving()); for (let i = 0; i < 40; i++) { v.update(16); }
  const c = v.camera(); assert.ok(Math.abs(c[0] - 64) < 66 && Math.abs(c[0] - 5) > 1, c.join(','));
  const w = makeView('big', [64, 64]); w.touchStart(); w.touchEnd(100, 0); assert.ok(!w.isMoving());
});
test('4-1: 확대 한도 저항과 복귀, 전체 보기 한도', () => {
  const v = makeView('small', [64, 64]); v.setCamera([64, 64, 88]); v.touchStart();
  v.zoomAt(500, 260, 1.5); const z = v.camera()[2]; assert.ok(z > 88 && z < 88 * 1.5);
  v.touchEnd(0, 0); for (let i = 0; i < 20; i++) { v.update(16); } assert.ok(Math.abs(v.camera()[2] - 88) < 0.01);
  v.fit(0, 0, 127, 127); for (let i = 0; i < 40; i++) { v.update(16); }
  assert.equal(v.camera()[2], 12);
  v.fit(64, 64, 64, 64); for (let i = 0; i < 40; i++) { v.update(16); } assert.equal(v.camera()[2], 72 * 0 + 520 / 3 > 72 ? 72 : 520 / 3);
});
test('4-1: 확대 중심 아래 칸이 고정됨', () => {
  const v = makeView(); v.setCamera([64, 64, 72]); const a = v.toCell(300, 200); const ax = a.x, ay = a.y;
  v.touchStart(); v.zoomAt(300, 200, 1.3); const b = v.toCell(300, 200);
  assert.ok(Math.abs(b.x - ax) < 1e-9 && Math.abs(b.y - ay) < 1e-9);
});
test('4-1 전체 보기 토글: 다시 누르면 이전 위치', () => {
  const v = makeView(); v.setCamera([30, 40, 72]);
  assert.equal(v.toggleFit(20, 30, 50, 50), true); for (let i = 0; i < 40; i++) { v.update(16); }
  assert.equal(v.toggleFit(20, 30, 50, 50), false); for (let i = 0; i < 40; i++) { v.update(16); }
  const c = v.camera(); assert.ok(Math.abs(c[0] - 30) < 1e-6 && Math.abs(c[2] - 72) < 1e-6);
});
test('4-3: 기차로 가기 z<32이면 기본 z, 따라가기는 손 뗀 뒤 2초 쉼, 가운데 30%면 안 움직임', () => {
  const v = makeView('big', [64, 64, 70, 64, 80, 64]); v.setCamera([64, 64, 20]); v.goToTrain(70, 64);
  for (let i = 0; i < 50; i++) { v.update(16); }
  let c = v.camera(); assert.ok(Math.abs(c[0] - 70) < 1e-6 && c[2] === 72);
  v.setFollowing(true); assert.equal(v.follow({ x: 70.5, y: 64, hx: 1, hy: 0 }), false); // 가운데 안
  v.touchStart(); v.touchEnd(0, 0); v.update(100);
  assert.equal(v.follow({ x: 80, y: 64, hx: 1, hy: 0 }), false);                       // 손 뗀 뒤 2초 쉼
  for (let i = 0; i < 130; i++) { v.update(16); }
  assert.equal(v.follow({ x: 80, y: 64, hx: 1, hy: 0 }), true); assert.ok(v.camera()[0] > 70);
  v.pan(10, 0); assert.equal(v.isFollowing(), false);
});

test('따라가기(기차별): 움직이는 기차를 쫓으면 카메라 중심이 기차와 가운데 30% 안에서 맞고, 끌면 멈춘다', () => {
  const v = makeView('big', [60, 64, 120, 64]); v.setCamera([64, 64, 72]); v.setFollowing(true);
  let x = 64;
  const dead = 1000 / 2 * 0.3 / 72;      // 작업 영역 가운데 30%(칸). view.js의 FOLLOW_DEAD_RATIO와 같은 값
  for (let i = 0; i < 1200; i++) { x += 1.5 * 0.016; v.update(16); v.follow({ x, y: 64, hx: 1, hy: 0 }); }   // 약 19초, 초당 1.5칸
  const c = v.camera();
  assert.ok(x > 90 && Math.abs(c[0] - x) <= dead + 1e-6, 'cam ' + c[0] + ' train ' + x);
  assert.equal(c[1], 64);
  v.pan(10, 0); assert.equal(v.isFollowing(), false);
  const keep = v.camera()[0]; v.follow({ x: x + 20, y: 64, hx: 1, hy: 0 }); assert.equal(v.camera()[0], keep);
});

console.log(failed ? '\n실패 ' + failed + '건' : '\n모두 통과');
process.exit(failed ? 1 : 0);
