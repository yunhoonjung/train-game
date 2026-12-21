// 판 자료(js/boards.js)를 실제 규칙(js/logic.js)에 올려 검산한다. 사용법: node tests/boards-test.mjs (의존성 없음)
// 항목: 자료 형식, 칸 이음과 열린 끝, 8자 교차, 주행(한 바퀴, 되돌아서지 않음, 두 역 통과, 첫 역 도착 시간), 끊긴 길 잇기
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const L = require('../js/logic.js');
const B = require('../js/boards.js');

let failed = 0;
function test(name, fn) {
  try { fn(); console.log('PASS ' + name); }
  catch (e) { failed++; console.log('FAIL ' + name + '\n' + e.stack); }
}

const TYPE_NAME = ['straight', 'curve', 'station', 'tunnel', 'cross'];
const DT = 0.02;           // 초
const SPEED = 1.5;         // 칸/초(거북이)
const NO_LIMIT = 1e9;

// 판 자료를 로직에 올린다. 칸 [x, y, 종류, r]을 하나씩 놓는다
function load(board) {
  const g = L.createGame({ w: board.w, h: board.h, speed: SPEED });
  for (let i = 0; i < board.p.length; i += 4) {
    assert.ok(g.place(board.p[i], board.p[i + 1], TYPE_NAME[board.p[i + 2]], board.p[i + 3]), 'place ' + board.p.slice(i, i + 4));
  }
  return g;
}
const cells = g => { const out = []; g.eachPiece((x, y, p, links) => out.push({ x, y, p, links })); return out; };
const key = (x, y) => x + ',' + y;
// 칸이 가진 변(교차는 4개)
const sidesOf = c => [...new Set(c.links.flat())];
// 이어지지 않은 변 목록 "x,y,변"
function openEnds(g) {
  const out = [];
  cells(g).forEach(c => sidesOf(c).forEach(d => { if (!g.connected(c.x, c.y, d)) out.push(c.x + ',' + c.y + ',' + d); }));
  return out.sort();
}
const rel = (x, y) => (x - 64) + ',' + (y - 64);

// 기차를 올리고 표에 적힌 들어오는 변이 다르면 맞춘다. 맞춘 일이 있었는지 돌려준다(logic이 from을 받지 않는 현재 상태 확인용)
function startAsSpec(g, spec) {
  assert.ok(g.startTrain(spec.x, spec.y, spec.from), 'startTrain');
  return false;
}

// 시간(초)까지 달리며 지난 칸 순서와 이벤트를 모은다
function run(g, seconds, spec) {
  const visits = [];     // {t, x, y}: 칸에 들어간 시각
  const reverses = [];
  const stationsAt = []; // 역 칸 가운데를 지난 시각 {t, x, y}
  let lastKey = null, t = 0;
  while (t < seconds) {
    g.update(DT); t += DT;
    const p = g.pose(0);
    const cx = Math.floor(p.x), cy = Math.floor(p.y);
    if (key(cx, cy) !== lastKey) { visits.push({ t, x: cx, y: cy }); lastKey = key(cx, cy); }
    g.takeEvents().forEach(e => { if (e.type === 'reverse') { reverses.push({ t, x: e.x, y: e.y }); }
      if (e.type === 'arrive') { stationsAt.push({ t, x: e.x, y: e.y }); } });
  }
  return { visits, reverses, stationsAt };
}

const boards = B.list();
const byId = Object.fromEntries(boards.map(b => [b.id, b]));

test('자료 형식: 4판, 순서, 복사본, 작품 7-2 항목', () => {
  assert.deepEqual(boards.map(b => b.id), ['eight', 'ring', 'scurve', 'empty']);
  assert.equal(B.get('nope'), null);
  const a = B.get('eight'); a.p[0] = 999; a.st[0].q.length = 0;
  assert.notEqual(B.get('eight').p[0], 999);
  assert.equal(B.get('eight').st[0].q.length, 1);
  boards.forEach(b => {
    assert.equal(b.w, 128); assert.equal(b.h, 128);
    assert.equal(b.p.length % 4, 0, b.id);
    assert.ok(b.cam.length === 3 && b.cam[2] >= 40 && b.cam[2] <= 96, b.id + ' cam');
    for (let i = 0; i < b.p.length; i += 4) {
      assert.ok(b.p[i] >= 0 && b.p[i] < 128 && b.p[i + 1] >= 0 && b.p[i + 1] < 128);
      assert.ok(b.p[i + 2] >= 0 && b.p[i + 2] <= 4 && b.p[i + 3] >= 0 && b.p[i + 3] <= 3);
    }
  });
});

test('조각 수: 8자 35 + 끊긴 길 3 (교차 1, 곡선 10, 세로 10, 가로 11+2, 역 2+1, 터널 1)', () => {
  const g = load(byId.eight);
  const count = {};
  cells(g).forEach(c => { count[c.p.t] = (count[c.p.t] || 0) + 1; });
  assert.equal(count.cross, 1);
  assert.equal(count.curve, 10);
  assert.equal(count.tunnel, 1);
  assert.equal(count.station, 3);
  assert.equal(count.straight, 23);
  assert.equal(cells(g).length, 38);
});

test('8자에 교차 조각이 가운데(0,0)에 있다', () => {
  const g = load(byId.eight);
  assert.equal(g.get(64, 64).t, 'cross');
  assert.ok(byId.eight.p.some((v, i) => i % 4 === 2 && v === 4));
});

test('열린 끝: 8자 4개(끊긴 길 A), 둥근 고리 0, S곡선 2, 빈 판 0', () => {
  assert.deepEqual(openEnds(load(byId.eight)).map(s => { const [x, y, d] = s.split(','); return rel(+x, +y) + ',' + d; }).sort(),
    ['10,0,3', '11,0,1', '7,0,1', '7,0,3']);
  assert.deepEqual(openEnds(load(byId.ring)), []);
  assert.deepEqual(openEnds(load(byId.scurve)).map(s => { const [x, y, d] = s.split(','); return rel(+x, +y) + ',' + d; }).sort(),
    ['-6,1,3', '6,1,1']);
  assert.deepEqual(openEnds(load(byId.empty)), []);
});

test('역, 손님, 기차 자료가 칸과 맞다', () => {
  boards.forEach(b => {
    const g = load(b);
    const stationCells = cells(g).filter(c => c.p.t === 'station').map(c => key(c.x, c.y)).sort();
    assert.deepEqual(b.st.map(s => key(s.x, s.y)).sort(), stationCells, b.id + ' 역 위치');
    b.st.forEach(s => {
      assert.ok(s.i >= 0 && s.i <= 11);
      s.q.forEach(r => {
        assert.ok(r.k === 'p' || r.k === 'c');
        assert.ok(stationCells.includes(key(r.to[0], r.to[1])), b.id + ' 목적지는 역');
        assert.notEqual(key(r.to[0], r.to[1]), key(s.x, s.y));
      });
    });
    assert.equal(new Set(b.st.map(s => s.i)).size, b.st.length, '그림표 중복');
    b.tr.forEach(t => {
      const c = cells(g).find(k => k.x === t.x && k.y === t.y);
      assert.ok(c && sidesOf(c).includes(t.from), b.id + ' 기차 자리');
    });
    b.gap.forEach(q => assert.equal(g.get(q[0], q[1]), null, '빈칸은 비어 있음'));
  });
});

test('끊긴 길: (8,0),(9,0)을 이으면 (7,0)부터 별 역까지 이어진다', () => {
  const g = load(byId.eight);
  g.place(72, 64, 'straight', 0); g.place(73, 64, 'straight', 0);
  [71, 72, 73].forEach(x => { assert.ok(g.connected(x, 64, 1)); assert.ok(g.connected(x + 1, 64, 3)); });
  assert.deepEqual(openEnds(g).map(s => { const [x, y, d] = s.split(','); return rel(+x, +y) + ',' + d; }).sort(), ['11,0,1', '7,0,3']);
});

// 8자와 둥근 고리를 표의 방향대로, 그리고 logic이 정한 기본 방향대로 달린다
[['eight', 35, 22, 23.5], ['ring', 20, 11, 12.2]].forEach(([id, loopCells, minLap, maxLap]) => {
  [true, false].forEach(asSpec => {
    test(id + ' 주행(' + (asSpec ? '표의 방향' : 'logic 기본 방향') + '): 한 바퀴, 되돌아서지 않음, 두 역 통과', () => {
      const board = byId[id], g = load(board), spec = board.tr[0];
      if (asSpec) { startAsSpec(g, spec); } else { assert.ok(g.startTrain(spec.x, spec.y)); }
      const r = run(g, 60, spec);
      assert.equal(r.reverses.length, 0, '되돌아섬 ' + JSON.stringify(r.reverses[0]));
      const seen = new Set(r.visits.map(v => key(v.x, v.y)));
      const loopSet = new Set(cells(g).filter(c => !(id === 'eight' && c.y === 64 && c.x >= 70)).map(c => key(c.x, c.y)));
      assert.equal(loopSet.size, loopCells);
      loopSet.forEach(k => assert.ok(seen.has(k), '지나지 않은 칸 ' + k));
      assert.equal([...seen].filter(k => !loopSet.has(k)).length, 0, '고리 밖으로 나감');
      board.st.filter(s => loopSet.has(key(s.x, s.y))).forEach(s => {
        assert.ok(r.stationsAt.some(a => a.x === s.x && a.y === s.y), '역을 지나지 않음 ' + key(s.x, s.y));
      });
      // 한 바퀴 시간: 같은 칸에 두 번 들어간 시각의 차(시작 칸)
      const first = r.visits[0];
      const again = r.visits.slice(1).filter(v => v.x === first.x && v.y === first.y);
      assert.ok(again.length >= 1);
      const lap = again[0].t - 0; // 시작 칸 가운데에서 출발했으므로 처음 돌아올 때까지의 시간은 한 바퀴 - 반 칸
      const rawLap = again[1] ? again[1].t - again[0].t : lap;
      // 역 정차(0.8초)는 한 바퀴 시간에서 뺀다
      const stops = r.stationsAt.filter(a => a.t > (again[1] ? again[0].t : 0) && a.t <= (again[1] ? again[1].t : lap)).length;
      const lapTime = rawLap - stops * 0.8;
      assert.ok(lapTime >= minLap && lapTime <= maxLap, '한 바퀴 ' + lapTime.toFixed(2) + '초');
      console.log('   ' + id + ' 한 바퀴 ' + lapTime.toFixed(2) + '초' + (asSpec ? '' : ', 기본 방향 첫 역 ' + r.stationsAt[0].t.toFixed(1) + '초'));
    });
  });
});

test('첫 역 도착 시간이 SPEC 계산과 가깝다(8자 4.1초, 둥근 고리 2.6초, S곡선 3.3초)', () => {
  [['eight', 4.1], ['ring', 2.6], ['scurve', 3.3]].forEach(([id, expect]) => {
    const board = byId[id], g = load(board);
    const adjusted = startAsSpec(g, board.tr[0]);
    const r = run(g, 15, board.tr[0]);
    const t = r.stationsAt[0].t;
    console.log('   ' + id + ' 첫 역 ' + t.toFixed(2) + '초(SPEC ' + expect + ', 방향 맞춤 ' + adjusted + ')');
    assert.ok(Math.abs(t - expect) <= 0.5, id + ' ' + t);
  });
});

test('S곡선: 세 역을 모두 지나고 되돌아서기는 양 끝에서만', () => {
  const board = byId.scurve, g = load(board);
  startAsSpec(g, board.tr[0]);
  const r = run(g, 60, board.tr[0]);
  board.st.forEach(s => assert.ok(r.stationsAt.some(a => a.x === s.x && a.y === s.y), '역 ' + key(s.x, s.y)));
  assert.ok(r.reverses.length >= 2);
  r.reverses.forEach(e => assert.ok(e.x === 58 || e.x === 70, '끝이 아닌 곳에서 되돌아섬 ' + e.x));
});

test('빈 판: 선로 없음, 기차는 출발하지 못한다', () => {
  const g = load(byId.empty);
  assert.equal(cells(g).length, 0);
  assert.equal(g.startTrain(), false);
  assert.equal(byId.empty.tr.length, 0);
});

console.log(failed ? failed + ' failed' : 'all passed');
process.exit(failed ? 1 : 0);
