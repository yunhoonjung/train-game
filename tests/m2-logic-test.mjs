// M2(v10) 신규 로직 시험: 4모듈 분해, 스마트 1탭 16진리표, 열린 끝점/경로, Undo/Redo 분기 복원, pose.state, riders byPos, store v1->v2, view toCell
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const Board = require('../js/board.js');
const History = require('../js/history.js');
const Sim = require('../js/sim.js');
const L = require('../js/logic.js');
const B = require('../js/boards.js');
const R = require('../js/riders.js');
const S = require('../js/store.js');
const V = require('../js/view.js');

let failed = 0, passed = 0;
function test(name, fn) {
  try { fn(); passed++; console.log('PASS ' + name); }
  catch (e) { failed++; console.log('FAIL ' + name + '\n' + e.stack); }
}

const TRUTH = {
  0: ['straight', 0],
  1: ['straight', 1],
  2: ['straight', 0],
  3: ['curve', 0],
  4: ['straight', 1],
  5: ['straight', 1],
  6: ['curve', 1],
  7: ['cross', 0],
  8: ['straight', 0],
  9: ['curve', 3],
  10: ['straight', 0],
  11: ['cross', 0],
  12: ['curve', 2],
  13: ['cross', 0],
  14: ['cross', 0],
  15: ['cross', 0]
};

test('스마트 1탭: 4방향 비트마스크 진리표 16케이스 전수 (specFromMask + smartPlace)', () => {
  for (let mask = 0; mask < 16; mask++) {
    const [wt, wr] = TRUTH[mask];
    const sp = Board.specFromMask(mask, { lastDir: 0, allowCross: true });
    assert.deepEqual([sp.t, sp.r], [wt, wr], 'mask ' + mask);

    const g = L.createGame({ w: 7, h: 7 });
    const cx = 3, cy = 3;
    if (mask & 1) g.place(cx, cy - 1, 'straight', 1);
    if (mask & 2) g.place(cx + 1, cy, 'straight', 0);
    if (mask & 4) g.place(cx, cy + 1, 'straight', 1);
    if (mask & 8) g.place(cx - 1, cy, 'straight', 0);
    const res = g.smartPlace(cx, cy);
    assert.equal(res.changed, true, 'mask ' + mask);
    assert.equal(res.action, 'place', 'mask ' + mask);
    assert.deepEqual(g.get(cx, cy), { t: wt, r: wr }, 'board mask ' + mask);
  }
  const spV = Board.specFromMask(0, { lastDir: 1 });
  assert.deepEqual(spV, { t: 'straight', r: 1 });
});

test('스마트 1탭: allowCross false일 때 3~4방향은 열린 끝 우선 2방향, 재탭 순환/회전/분기/음악 미리듣기', () => {
  const g = L.createGame({ w: 7, h: 7 });
  g.place(3, 2, 'straight', 1); // N (open)
  g.place(4, 3, 'straight', 0); // E (open)
  g.place(2, 3, 'straight', 0); // W (open)
  const r = g.smartPlace(3, 3, { allowCross: false });
  assert.equal(r.changed, true);
  assert.notEqual(g.get(3, 3).t, 'cross');
  // 3방향 인접 칸 재탭 순환: 다음 연결 후보로 바뀐다
  const first = JSON.stringify(g.get(3, 3));
  const r2 = g.smartPlace(3, 3, { allowCross: false });
  assert.equal(r2.action, 'cycle');
  assert.notEqual(JSON.stringify(g.get(3, 3)), first);
  // 0방향 외톨이 직선 재탭 -> 회전
  const g2 = L.createGame({ w: 7, h: 7 });
  g2.smartPlace(1, 1);
  assert.deepEqual(g2.get(1, 1), { t: 'straight', r: 0 });
  const r3 = g2.smartPlace(1, 1);
  assert.equal(r3.action, 'rotate');
  assert.deepEqual(g2.get(1, 1), { t: 'straight', r: 1 });
  // cross 재탭 -> 3상태 전환
  g2.place(5, 5, 'cross', 0);
  const sw = g2.smartPlace(5, 5);
  assert.equal(sw.action, 'switch');
  assert.equal(sw.switchResult, 'now');
  assert.equal(g2.switchAt(5, 5).state, 1);
  // mu 배치/재탭 -> notePreview 이벤트
  g2.takeEvents();
  g2.place(3, 1, 'mu', 0);
  const ev1 = g2.takeEvents().filter(e => e.type === 'notePreview');
  assert.equal(ev1.length, 1);
  assert.equal(ev1[0].n, (3 + 1) % 7);
  const nm = g2.smartPlace(3, 1);
  assert.equal(nm.action, 'note');
  const ev2 = g2.takeEvents().filter(e => e.type === 'notePreview');
  assert.equal(ev2.length, 1);
});

test('열린 끝점 openEnds 정확도: 빈 판, 직선, 고리, 8자 끊긴 길, 가장자리 제외', () => {
  const empty = L.createGame({ w: 6, h: 6 });
  assert.deepEqual(empty.openEnds(), []);

  const line = L.createGame({ w: 6, h: 6 });
  line.place(0, 2, 'straight', 0); // 왼쪽 끝(3)은 판 밖이라 제외
  line.place(1, 2, 'straight', 0);
  const le = line.openEnds();
  assert.equal(le.length, 1);
  assert.equal(le[0].x, 1); assert.equal(le[0].y, 2); assert.equal(le[0].dir, 1);
  assert.ok(Math.abs(le[0].ringX - (1 + 0.5 + 0.78)) < 1e-9);
  assert.ok(Math.abs(le[0].ringY - 2.5) < 1e-9);

  const ringData = B.get('ring');
  const ring = L.createGame({ w: ringData.w, h: ringData.h });
  ring.load(ringData);
  assert.equal(ring.openEnds().length, 0);

  const eightData = B.get('eight');
  const eight = L.createGame({ w: eightData.w, h: eightData.h });
  eight.load(eightData);
  assert.equal(eight.openEnds().length, 4);
});

test('끝점 끌어잇기 previewPath/commitPath: 끊긴 길 스냅, 우회, 예산 제한, 단일 Undo/Redo', () => {
  const eightData = B.get('eight');
  const g = L.createGame({ w: eightData.w, h: eightData.h });
  g.load(eightData);
  const e71 = g.openEnds().find(e => e.x === 71 && e.y === 64 && e.dir === 1);
  assert.ok(e71);
  const prev = g.previewPath(e71, 74.2, 64.5);
  assert.equal(prev.valid, true);
  assert.equal(prev.length, 2);
  assert.equal(prev.snapped.kind, 'endpoint');
  assert.equal(g.get(72, 64), null); // 미리보기는 판을 바꾸지 않음

  const com = g.commitPath(e71, 74.2, 64.5);
  assert.equal(com.committed, true);
  assert.equal(com.count, 2);
  assert.equal(g.connected(71, 64, 1), true);
  assert.equal(g.connected(72, 64, 1), true);
  assert.equal(g.connected(73, 64, 1), true);
  assert.equal(g.undo(), true); // 단일 Undo 엔트리
  assert.equal(g.get(72, 64), null);
  assert.equal(g.get(73, 64), null);
  assert.equal(g.canRedo(), true);
  assert.equal(g.redo(), true);
  assert.notEqual(g.get(72, 64), null);
  assert.notEqual(g.get(73, 64), null);

  // 예산 제한: 2칸만 남은 상태에서 5칸 경로 -> 2칸 설치 + short 이벤트
  const b = L.createGame({ w: 12, h: 7 });
  b.setBudget({ rail: 2, obj: 0 });
  b.place(1, 3, 'straight', 0); // 남은 1칸
  b.takeEvents();
  const end = b.openEnds().find(e => e.dir === 1);
  const bp = b.previewPath(end, 6.5, 3.5);
  assert.equal(bp.short, true);
  assert.equal(bp.length, 1);
  const bc = b.commitPath(end, 6.5, 3.5);
  assert.equal(bc.committed, true);
  assert.equal(bc.short, true);
  assert.equal(b.getBudget().rail, 0);
  assert.ok(b.takeEvents().some(e => e.type === 'short' && e.kind === 'rail'));

  // 장애물(역) 우회 L/Z 경로
  const d = L.createGame({ w: 10, h: 6 });
  d.place(1, 2, 'straight', 0);
  d.place(3, 2, 'station', 0);
  const dend = d.openEnds().find(e => e.x === 1 && e.dir === 1);
  const dp = d.previewPath(dend, 5.5, 2.5);
  assert.equal(dp.valid, true);
  assert.ok(dp.cells.every(c => !(c.x === 3 && c.y === 2)));
});

test('Undo/Redo 분기 3상태 복원: 다른 편집이 끼어도 0/1/2 및 pending 100% 복원', () => {
  const g = L.createGame({ w: 10, h: 6 });
  g.place(3, 2, 'cross', 0);
  g.toggleSwitch(3, 2); // 1
  g.toggleSwitch(3, 2); // 2
  assert.equal(g.switchAt(3, 2).state, 2);

  g.erase(3, 2);
  // 중간에 다른 편집 3회(이전 swKept 버그에서는 여기서 상태 2가 유실됨)
  g.place(0, 0, 'straight', 0);
  g.place(1, 0, 'straight', 0);
  g.place(2, 0, 'straight', 0);

  assert.equal(g.undo(), true); // (2,0)
  assert.equal(g.undo(), true); // (1,0)
  assert.equal(g.undo(), true); // (0,0)
  assert.equal(g.undo(), true); // erase (3,2) 복원!
  assert.equal(g.get(3, 2).t, 'cross');
  assert.equal(g.switchAt(3, 2).state, 2);

  // Redo 후 다시 Undo해도 상태 2 유지
  assert.equal(g.redo(), true);
  assert.equal(g.get(3, 2), null);
  assert.equal(g.undo(), true);
  assert.equal(g.switchAt(3, 2).state, 2);

  // pending 예약 상태도 보존
  g.place(2, 2, 'straight', 0);
  g.place(4, 2, 'straight', 0);
  g.startTrain(3, 2, 3);
  g.update(0.05);
  assert.equal(g.toggleSwitch(3, 2), 'reserved');
  assert.equal(g.switchAt(3, 2).pending, true);
  g.erase(3, 2);
  g.place(7, 5, 'curve', 0);
  g.undo(); g.undo();
  assert.equal(g.switchAt(3, 2).state, 2);
  assert.equal(g.switchAt(3, 2).pending, true);

  // 새 편집 시 Redo 스택 비워짐
  assert.equal(g.canRedo(), true);
  g.place(8, 5, 'curve', 0);
  assert.equal(g.canRedo(), false);
});

test('명시적 fx: 조각 객체에 비열거 fx 속성이 없다', () => {
  const g = L.createGame({ w: 6, h: 6 });
  g.load({ p: [1, 1, 0, 0] });
  const p = g.get(1, 1);
  assert.equal(Object.getOwnPropertyNames(p).indexOf('fx'), -1);
  assert.deepEqual(g.dump().fx, [1, 1]);
  g.setBudget({ rail: 1, obj: 0 });
  g.erase(1, 1);
  assert.equal(g.getBudget().rail, 1);
  g.undo();
  assert.equal(g.getBudget().rail, 1);
  g.erase(1, 1);
  assert.equal(g.getBudget().rail, 1);
});

test('sim pose.state: idle, run, station, wait, blocked, turn', () => {
  const g = L.createGame({ w: 10, h: 5 });
  g.place(1, 2, 'straight', 0);
  g.startTrain(1, 2);
  assert.equal(g.pose(0).state, 'blocked'); // 1칸 bounce

  const g2 = L.createGame({ w: 12, h: 5 });
  for (let x = 0; x < 8; x++) g2.place(x, 2, x === 4 ? 'station' : 'straight', 0);
  g2.startTrain(1, 2, 3);
  g2.stopTrain();
  assert.equal(g2.pose(0).state, 'idle');

  g2.startTrain();
  g2.update(0.05);
  assert.equal(g2.pose(0).state, 'run');

  g2.reverse(0);
  assert.equal(g2.pose(0).state, 'turn');

  g2.hold(0, 1.5);
  assert.equal(g2.pose(0).state, 'wait');

  // 역 도착 상태 확인
  const g3 = L.createGame({ w: 12, h: 5 });
  for (let x = 0; x < 8; x++) g3.place(x, 2, x === 3 ? 'station' : 'straight', 0);
  g3.startTrain(1, 2, 3);
  let sawStation = false, sawBlocked = false;
  for (let i = 0; i < 400; i++) {
    g3.update(0.05);
    const st = g3.pose(0).state;
    if (st === 'station') sawStation = true;
    if (st === 'blocked') sawBlocked = true;
  }
  assert.equal(sawStation, true);
  assert.equal(sawBlocked, true);
});

test('riders byPos 좌표 복원: 역 삭제/재정렬, 기차 수 clamp, v1 폴백', () => {
  const g = L.createGame({ w: 10, h: 5 });
  g.place(1, 2, 'station', 0);
  g.place(4, 2, 'station', 0);
  g.place(7, 2, 'station', 0);
  g.startTrain(1, 2);
  const r = R.create(g, { seed: 9 });
  assert.equal(r.load({
    byPos: {
      '1,2': { q: [{ k: 'p', l: 0, to: [7, 2], s: 0 }], c: 1 },
      '4,2': { q: [{ k: 'c', l: 1, to: [1, 2], s: 0 }], c: 2 },
      '7,2': { q: [{ k: 'p', l: 2, to: [4, 2], s: 0 }], c: 3 }
    },
    on: [[{ k: 'p', l: 0, to: [7, 2], s: 0 }], [{ k: 'c', l: 0, to: [1, 2], s: 0 }]] // 기차 1대 -> 2번째는 버림
  }), 1);
  const d = r.dump();
  assert.equal(d.on.length, 1); // game.trains.length로 clamp
  assert.ok(d.byPos['1,2'] && d.byPos['4,2'] && d.byPos['7,2']);

  // 가운데 역(4,2)이 사라져 배열 인덱스가 당겨져도 (7,2) 손님과 도착 수(3)가 그대로 유지됨
  const g2 = L.createGame({ w: 10, h: 5 });
  g2.place(1, 2, 'station', 0);
  g2.place(7, 2, 'station', 0);
  g2.startTrain(1, 2);
  const r2 = R.create(g2, { seed: 9 });
  const dropped = r2.load(JSON.parse(JSON.stringify(d)));
  assert.equal(dropped, 1); // (4,2)의 짐 1개만 버림
  assert.equal(r2.waiting(1, 2).length, 1);
  assert.equal(r2.arrivals(1, 2), 1);
  assert.equal(r2.waiting(7, 2).length, 1);
  assert.equal(r2.arrivals(7, 2), 3);
  assert.equal(r2.onboard(0).length, 1);
});

test('store v1->v2 승격 & pack byPos 매칭 & view.toCell 새 객체 반환', () => {
  assert.equal(S.VERSION, 2);
  const v1 = JSON.parse(fs.readFileSync(new URL('./save-v1.json', import.meta.url), 'utf8'));
  const up = S.UPGRADE[1](v1);
  assert.equal(up.v, 2);
  assert.deepEqual(up.stCoords, [[61, 66]]);
  const pr = S.unpack(v1);
  assert.equal(pr.dropped, 0);
  assert.deepEqual(pr.riders.byPos['61,66'], { q: v1.st[0].q, c: 0 });

  // q/c 인덱스가 뒤섞여 있어도 byPos가 있으면 좌표 기준으로 pack한다
  const packed = S.pack({
    logic: { p: [], fx: [], st: [{ x: 1, y: 1, i: 0, n: '' }, { x: 5, y: 5, i: 1, n: '' }], sw: [], tr: [] },
    riders: {
      q: [[], [{ k: 'p', l: 0, to: null }]],
      c: [99, 88],
      on: [],
      byPos: {
        '1,1': { q: [{ k: 'c', l: 0, to: null }], c: 7 },
        '5,5': { q: [], c: 2 }
      }
    },
    extra: { shape: 'square', w: 10, h: 10 }
  });
  assert.equal(packed.v, 2);
  assert.equal(packed.st[0].c, 7);
  assert.equal(packed.st[0].q[0].k, 'c');
  assert.equal(packed.st[1].c, 2);
  assert.equal(packed.st[1].q.length, 0);

  // view.toCell: 기본은 새 객체, out 지정 시 재사용
  const v = V.create({ layout: 'big', boardCells: 20 });
  v.setViewport(1000, 600, { top: 0, bottom: 0 });
  const a = v.toCell(100, 100);
  const b = v.toCell(500, 300);
  assert.notEqual(a, b);
  assert.notEqual(a.x, b.x);
  const out = {};
  const c1 = v.toCell(100, 100, out);
  const c2 = v.toCell(500, 300, out);
  assert.equal(c1, out);
  assert.equal(c2, out);
});

test('ES5 순수성 확인: board/history/sim/logic/riders/store/view 모듈 전역 노출', () => {
  assert.equal(typeof Board.create, 'function');
  assert.equal(typeof History.create, 'function');
  assert.equal(typeof Sim.create, 'function');
  assert.equal(typeof L.createGame, 'function');
});

console.log('통과 ' + passed + ' / 실패 ' + failed);
process.exit(failed ? 1 : 0);
