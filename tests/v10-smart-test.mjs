// M2(v10) 스마트 1탭 · 열린 끝점 자석 고리 끌어잇기 · 예산 부족 · 분기 다단 Undo/Redo · 손님 좌표 복원 · 12종 해상도 레이아웃 E2E 시험
// 사용법: node tests/v10-smart-test.mjs [스크린샷폴더]
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import * as H from './_v4-head.mjs';

const { ROOT, sleep, results, rec, tmpProfile, rmrf, makeServer, launch, tdo, mobile, drag, tap, centerOf, cellPx, SNAP, cnt } = H;
const SHOT_DIR = path.resolve(process.argv[2] || path.join(os.tmpdir(), 'train-game-v10-shots'));
fs.mkdirSync(SHOT_DIR, { recursive: true });

const PORT = 8500 + Math.floor(Math.random() * 400);
const BASE = `http://localhost:${PORT}/train-game/`;

const CASES = [
  { w: 360,  h: 640,  profile: 'phone-portrait',   wide: false, bezelX: 10 },
  { w: 390,  h: 844,  profile: 'phone-portrait',   wide: false, bezelX: 10 },
  { w: 412,  h: 780,  profile: 'phone-portrait',   wide: false, bezelX: 10 },
  { w: 640,  h: 360,  profile: 'phone-landscape',  wide: false, bezelX: 12 },
  { w: 844,  h: 390,  profile: 'phone-landscape',  wide: true,  bezelX: 44 },
  { w: 915,  h: 380,  profile: 'phone-landscape',  wide: true,  bezelX: 44 },
  { w: 768,  h: 1024, profile: 'tablet-portrait',  wide: false, bezelX: 28 },
  { w: 800,  h: 1280, profile: 'tablet-portrait',  wide: false, bezelX: 28 },
  { w: 1024, h: 600,  profile: 'tablet-landscape', wide: false, bezelX: 30 },
  { w: 1280, h: 800,  profile: 'tablet-landscape', wide: false, bezelX: 30 },
  { w: 740,  h: 820,  profile: 'tablet-portrait',  wide: false, bezelX: 28 },
  { w: 840,  h: 740,  profile: 'tablet-landscape', wide: false, bezelX: 30 },
];

const shot = async (t, name) => {
  const r = await t.send('Page.captureScreenshot', { format: 'png' });
  const p = path.join(SHOT_DIR, name);
  fs.writeFileSync(p, Buffer.from(r.data, 'base64'));
  return p;
};

const tapSel = async (t, sel, hold = 40) => {
  const c = await centerOf(t, sel);
  if (!c) throw new Error('요소 없음: ' + sel);
  await tap(t, c, hold);
};

const ensureBuild = async (t) => {
  if (await t.eval(`TrainPlay.game.running`)) {
    await tapSel(t, '.hud-dock-drive .hud-b[aria-label="go"]');
    await sleep(300);
  }
};

const openPlayClean = async (t, w, h, clearStorage = false) => {
  await mobile(t, w, h, 1);
  await t.send('Page.navigate', { url: BASE });
  await sleep(1400);
  if (clearStorage) {
    await t.eval(`localStorage.clear()`);
    await t.send('Page.reload');
    await sleep(1400);
  }
  await tapSel(t, '.hm-green');
  await sleep(900);
  await ensureBuild(t);
};

const DOCK_AUDIT_JS = `(() => {
  var W = innerWidth, H = innerHeight, tol = 0.5;
  var doc = document.documentElement;
  var topEl = document.querySelector('.hud-top');
  var topR = topEl ? topEl.getBoundingClientRect() : null;
  var lay = window.TrainHud ? TrainHud.layout(W, H) : null;
  var vis = [], clipped = [], small = [], overlap = [], safeViol = [];
  var isVis = function (e) {
    var cur = e;
    while (cur && cur.nodeType === 1) {
      var cs = getComputedStyle(cur);
      if (cs.display === 'none' || cs.visibility === 'hidden' || parseFloat(cs.opacity) < 0.2) return false;
      cur = cur.parentElement;
    }
    return true;
  };
  var btns = document.querySelectorAll('#hudRoot .hud-b');
  for (var i = 0; i < btns.length; i++) {
    var e = btns[i];
    if (!isVis(e)) continue;
    var r = e.getBoundingClientRect();
    var lbl = e.getAttribute('aria-label') || e.className;
    vis.push({ lbl: lbl, box: r });
    if (r.left < -tol || r.top < -tol || r.right > W + tol || r.bottom > H + tol) {
      clipped.push(lbl + '[' + [r.left, r.top, r.right, r.bottom].map(Math.round).join(',') + ']');
    }
    if (r.width < 43.5 || r.height < 43.5) {
      small.push(lbl + '(' + r.width.toFixed(1) + 'x' + r.height.toFixed(1) + ')');
    }
    if (lay && (r.left < lay.bezelX - tol || r.right > W - lay.bezelX + tol)) {
      safeViol.push(lbl + '[l=' + Math.round(r.left) + ',r=' + Math.round(r.right) + ']');
    }
  }
  for (var a = 0; a < vis.length; a++) {
    for (var b = a + 1; b < vis.length; b++) {
      var A = vis[a].box, B = vis[b].box;
      if (A.left + 1 < B.right && A.right - 1 > B.left && A.top + 1 < B.bottom && A.bottom - 1 > B.top) {
        overlap.push(vis[a].lbl + ' vs ' + vis[b].lbl);
      }
    }
  }
  var redoEl = document.querySelector('.hud-dock-build .hud-b[aria-label="redo"]');
  var redoVis = redoEl ? isVis(redoEl) : false;
  var redoR = redoEl ? redoEl.getBoundingClientRect() : null;
  return JSON.stringify({
    sx: doc.scrollWidth - W, sy: doc.scrollHeight - H,
    topH: topR ? +topR.height.toFixed(1) : -1,
    freeH: lay ? (lay.bottom - lay.top) : -1,
    redoVis: redoVis,
    redoBox: redoR ? [Math.round(redoR.left), Math.round(redoR.top), Math.round(redoR.width), Math.round(redoR.height)] : null,
    clipped: clipped, small: small, overlap: overlap, safeViol: safeViol
  });
})()`;

const srv = await makeServer(PORT, { root: ROOT });
const prof = tmpProfile('v10smart');
const br = await launch(prof);
const shotsTaken = [];

try {
  // ==== 1. 열린 끝점 자석 고리 끌어잇기 + 고리 바깥 팬 100% + 단일 Undo/Redo ====
  {
    const t = await br.newTab();
    try {
      await openPlayClean(t, 1280, 800, true);

      // 1-1. 고리 바깥 드래그 -> 설치 0개, 카메라 이동(팬)만 발생
      const farPt = await t.eval(`(() => {
        var W = innerWidth, H = innerHeight;
        var lay = TrainHud.layout(W, H);
        var ends = TrainPlay.game.openEnds();
        var cam = TrainPlay.view.camera();
        var rHit = Math.max(24, 0.36 * cam[2]);
        var rings = ends.map(function (e) { return TrainPlay.view.toScreen(e.ringX, e.ringY); });
        for (var y = lay.top + 80; y <= lay.bottom - 80; y += 40) {
          for (var x = 180; x <= W - 300; x += 40) {
            var ok = rings.every(function (p) {
              var dx = p.x - x, dy = p.y - y;
              var dx2 = p.x - (x + 120), dy2 = p.y - y;
              return Math.hypot(dx, dy) > rHit + 50 && Math.hypot(dx2, dy2) > rHit + 50;
            });
            if (ok) return { x: x, y: y };
          }
        }
        return null;
      })()`);
      if (!farPt) throw new Error('고리 바깥 좌표를 찾지 못함');
      const snapBeforePan = await t.eval(SNAP);
      const cntBeforePan = await cnt(t);
      const camBeforePan = await t.eval(`TrainPlay.view.camera().slice()`);
      await drag(t, [farPt, { x: farPt.x + 120, y: farPt.y + 15 }], { step: 15, gap: 16 });
      await sleep(250);
      const snapAfterPan = await t.eval(SNAP);
      const cntAfterPan = await cnt(t);
      const camAfterPan = await t.eval(`TrainPlay.view.camera().slice()`);
      const panDist = Math.hypot(camAfterPan[0] - camBeforePan[0], camAfterPan[1] - camBeforePan[1]);
      rec('고리 바깥 드래그: 선로 설치 0개 & 화면 팬만 발생',
        cntBeforePan === cntAfterPan && snapBeforePan === snapAfterPan && panDist > 0.5 && t.errors.length === 0,
        `cnt=${cntBeforePan}->${cntAfterPan} panDist=${panDist.toFixed(2)}`);

      // 카메라 복원 (전체 보기)
      await tapSel(t, '.hud-b[aria-label="viewAll"]');
      await sleep(500);
      if (await t.eval(`TrainPlay.view.camera()[2] < 40`)) {
        await tapSel(t, '.hud-b[aria-label="viewAll"]');
        await sleep(400);
      }

      // 대표 스크린샷 1장: v10 build 모드 (열린 끝점 고리 + 하단 도크 redo 버튼)
      shotsTaken.push(await shot(t, 'v10-1280x800.png'));

      // 1-2. 열린 끝점(71,64 dir=1) 고리 히트박스 오프셋(~20px) 드래그 -> (74,64)까지 연속 2칸 설치 + 단일 Undo + 단일 Redo
      const dragInfo = await t.eval(`(() => {
        var ends = TrainPlay.game.openEnds();
        var e71 = ends.find(function (e) { return e.x === 71 && e.y === 64 && e.dir === 1; });
        var z = TrainPlay.view.camera()[2];
        var rHit = Math.max(24, 0.36 * z);
        var a = TrainPlay.view.toScreen(e71.ringX, e71.ringY);
        var rp = { x: a.x, y: a.y };
        var b = TrainPlay.view.toScreen(74.3, 64.5);
        var dst = { x: b.x, y: b.y };
        return { rp: rp, dst: dst, z: z, rHit: rHit };
      })()`);
      // 반경 18~22px 오프셋: (14, 14) -> 거리 19.8px
      const startOff = { x: dragInfo.rp.x + 14, y: dragInfo.rp.y + 14 };
      await drag(t, [startOff, dragInfo.dst], { step: 14, gap: 16 });
      await sleep(250);
      const afterRingDrag = await t.eval(`(() => {
        var g = TrainPlay.game;
        return {
          p72: g.get(72, 64), p73: g.get(73, 64),
          c71: g.connected(71, 64, 1), c72: g.connected(72, 64, 1), c73: g.connected(73, 64, 1),
          canUndo: g.canUndo(), canRedo: g.canRedo()
        };
      })()`);
      rec('자석 고리(오프셋 19.8px) 드래그: 연속 선로 2칸 설치 & 연결',
        !!afterRingDrag.p72 && !!afterRingDrag.p73 && afterRingDrag.c71 && afterRingDrag.c72 && afterRingDrag.c73 && afterRingDrag.canUndo,
        JSON.stringify({ ...afterRingDrag, z: +dragInfo.z.toFixed(1), rHit: +dragInfo.rHit.toFixed(1) }));

      // 단일 Undo
      await tapSel(t, '.hud-dock-build .hud-b[aria-label="undo"]');
      await sleep(250);
      const afterSingleUndo = await t.eval(`({ p72: TrainPlay.game.get(72, 64), p73: TrainPlay.game.get(73, 64), canRedo: TrainPlay.game.canRedo() })`);
      rec('고리 드래그 단일 Undo: 2칸 한 번에 취소 & Redo 활성',
        afterSingleUndo.p72 === null && afterSingleUndo.p73 === null && afterSingleUndo.canRedo === true,
        JSON.stringify(afterSingleUndo));

      // 단일 Redo
      await tapSel(t, '.hud-dock-build .hud-b[aria-label="redo"]');
      await sleep(250);
      const afterSingleRedo = await t.eval(`({ p72: TrainPlay.game.get(72, 64), p73: TrainPlay.game.get(73, 64), c73: TrainPlay.game.connected(73, 64, 1) })`);
      rec('고리 드래그 단일 Redo: 2칸 한 번에 복원',
        !!afterSingleRedo.p72 && !!afterSingleRedo.p73 && afterSingleRedo.c73,
        JSON.stringify(afterSingleRedo));

      rec('끝점 고리 섹션 콘솔 에러 0건', t.errors.length === 0, JSON.stringify(t.errors));
    } catch (e) {
      rec('끝점 고리 섹션 예외', false, e.message);
    } finally {
      await t.close();
    }
  }

  // ==== 2. 스마트 1탭 자동연결(빈 칸 직선/곡선/교차, 재탭 순환) & + 분기 3상태 다단 Undo/Redo ====
  {
    const t = await br.newTab();
    try {
      await openPlayClean(t, 1280, 800, true);

      // 깨끗한 편집 영역 확보: 좌상단 메뉴 -> clear (600ms 롱프레스)
      await tapSel(t, '.hud-b[aria-label="workMenu"]');
      await sleep(250);
      await tapSel(t, '.hud-b[aria-label="clear"]', 750);
      await sleep(300);

      // 기차를 멀리 (59, 66)에 1칸 놓아 고정해 두어 테스트 칸 재탭 시 기차 터치와 겹치지 않게 함
      await tap(t, await cellPx(t, 59, 66));
      await sleep(180);

      // 화면 중앙 칸 기준
      const cx = 64, cy = 64;
      // 2-1. 고립 빈 칸 -> 직선(r=0) -> 재탭 회전(r=1)
      await tap(t, await cellPx(t, cx - 3, cy - 1));
      await sleep(180);
      const iso1 = await t.eval(`TrainPlay.game.get(${cx - 3}, ${cy - 1})`);
      await tap(t, await cellPx(t, cx - 3, cy - 1));
      await sleep(180);
      const iso2 = await t.eval(`TrainPlay.game.get(${cx - 3}, ${cy - 1})`);
      rec('스마트 1탭: 고립 빈 칸 직선 배치 & 재탭 회전',
        iso1 && iso1.t === 'straight' && iso1.r === 0 && iso2 && iso2.t === 'straight' && iso2.r === 1,
        JSON.stringify({ iso1, iso2 }));

      // 2-2. 2방향 직각 이웃(N+E) -> curve(r=0) 자동 배치 & 재탭 순환
      // (cx, cy-1)은 세로(r=1)로, (cx+1, cy)는 가로(r=0)로 맞춤
      await tap(t, await cellPx(t, cx, cy - 1)); await sleep(150);
      if (await t.eval(`TrainPlay.game.get(${cx}, ${cy - 1}).r !== 1`)) {
        await tap(t, await cellPx(t, cx, cy - 1)); await sleep(150);
      }
      await tap(t, await cellPx(t, cx + 1, cy)); await sleep(150);
      if (await t.eval(`TrainPlay.game.get(${cx + 1}, ${cy}).r !== 0`)) {
        await tap(t, await cellPx(t, cx + 1, cy)); await sleep(150);
      }
      await tap(t, await cellPx(t, cx, cy)); await sleep(180);
      const curve1 = await t.eval(`TrainPlay.game.get(${cx}, ${cy})`);
      await tap(t, await cellPx(t, cx, cy)); await sleep(180);
      const curve2 = await t.eval(`TrainPlay.game.get(${cx}, ${cy})`);
      rec('스마트 1탭: 2방향 직각 이웃 자동 curve(r=0) & 재탭 회전/순환',
        curve1 && curve1.t === 'curve' && curve1.r === 0 && curve2 && (curve2.t !== curve1.t || curve2.r !== curve1.r),
        JSON.stringify({ curve1, curve2 }));

      // 2-3. 3방향 이웃(N, E, W) -> 자유 놀이에서 cross(r=0) 자동 판단
      // 중심 (cx, cy+2): N=(cx, cy+1) 세로, E=(cx+1, cy+2) 가로, W=(cx-1, cy+2) 가로
      await tap(t, await cellPx(t, cx, cy + 1)); await sleep(150);
      if (await t.eval(`TrainPlay.game.get(${cx}, ${cy + 1}).r !== 1`)) {
        await tap(t, await cellPx(t, cx, cy + 1)); await sleep(150);
      }
      await tap(t, await cellPx(t, cx + 1, cy + 2)); await sleep(150);
      if (await t.eval(`TrainPlay.game.get(${cx + 1}, ${cy + 2}).r !== 0`)) {
        await tap(t, await cellPx(t, cx + 1, cy + 2)); await sleep(150);
      }
      await tap(t, await cellPx(t, cx - 1, cy + 2)); await sleep(150);
      if (await t.eval(`TrainPlay.game.get(${cx - 1}, ${cy + 2}).r !== 0`)) {
        await tap(t, await cellPx(t, cx - 1, cy + 2)); await sleep(150);
      }
      await tap(t, await cellPx(t, cx, cy + 2)); await sleep(180);
      const autoCross = await t.eval(`TrainPlay.game.get(${cx}, ${cy + 2})`);
      rec('스마트 1탭: 3방향 이웃 자동 cross(r=0) 판단',
        autoCross && autoCross.t === 'cross' && autoCross.r === 0,
        JSON.stringify(autoCross));

      // 2-4. + 분기 3상태 설정(0->1->2) -> 삭제 -> 다른 칸 2개 편집 -> 다단 Undo 3회 복원 -> Redo -> Undo
      const sx = cx + 3, sy = cy;
      await tapSel(t, '.hud-b[aria-label="specialGroup"]');
      await sleep(220);
      await tapSel(t, '.hud-b[aria-label="piece cross"]');
      await sleep(180);
      await tap(t, await cellPx(t, sx, sy)); await sleep(180); // place cross (state 0)
      await tap(t, await cellPx(t, sx, sy)); await sleep(150); // state 1
      await tap(t, await cellPx(t, sx, sy)); await sleep(150); // state 2
      const swBefore = await t.eval(`TrainPlay.game.switchAt(${sx}, ${sy})`);

      // 삭제
      await tapSel(t, '.hud-b[aria-label="erase"]');
      await sleep(180);
      await tap(t, await cellPx(t, sx, sy)); await sleep(180);
      const afterErase = await t.eval(`TrainPlay.game.get(${sx}, ${sy})`);

      // 다른 칸 2개 편집 (smart 레일 복귀)
      await tapSel(t, '.hud-b[aria-label="railGroup"]');
      await sleep(180);
      await tap(t, await cellPx(t, sx, sy - 2)); await sleep(150);
      await tap(t, await cellPx(t, sx, sy + 2)); await sleep(150);

      // 다단 Undo 3회
      await tapSel(t, '.hud-dock-build .hud-b[aria-label="undo"]'); await sleep(160);
      await tapSel(t, '.hud-dock-build .hud-b[aria-label="undo"]'); await sleep(160);
      await tapSel(t, '.hud-dock-build .hud-b[aria-label="undo"]'); await sleep(200);
      const afterMultiUndo = await t.eval(`({
        p: TrainPlay.game.get(${sx}, ${sy}),
        sw: TrainPlay.game.switchAt(${sx}, ${sy}),
        o1: TrainPlay.game.get(${sx}, ${sy - 2}),
        o2: TrainPlay.game.get(${sx}, ${sy + 2})
      })`);
      rec('+ 분기 3상태(2) 설정->삭제->2칸 편집->3회 다단 Undo 시 상태 2 완벽 복원',
        swBefore && swBefore.state === 2 && afterErase === null &&
        afterMultiUndo.o1 === null && afterMultiUndo.o2 === null &&
        afterMultiUndo.p && afterMultiUndo.p.t === 'cross' && afterMultiUndo.sw && afterMultiUndo.sw.state === 2,
        JSON.stringify({ swBefore, afterErase, afterMultiUndo }));

      // Redo -> Undo 재검증
      await tapSel(t, '.hud-dock-build .hud-b[aria-label="redo"]'); await sleep(160);
      const afterRedoErase = await t.eval(`TrainPlay.game.get(${sx}, ${sy})`);
      await tapSel(t, '.hud-dock-build .hud-b[aria-label="undo"]'); await sleep(160);
      const afterReUndo = await t.eval(`TrainPlay.game.switchAt(${sx}, ${sy})`);
      rec('+ 분기 다단 Redo/Undo 왕복 상태 유지',
        afterRedoErase === null && afterReUndo && afterReUndo.state === 2,
        JSON.stringify({ afterRedoErase, afterReUndo }));

      rec('스마트 1탭 & 분기 Undo 섹션 콘솔 에러 0건', t.errors.length === 0, JSON.stringify(t.errors));
    } catch (e) {
      rec('스마트 1탭 & 분기 섹션 예외', false, e.message);
    } finally {
      await t.close();
    }
  }

  // ==== 3. 미션 허용 조각 제한 준수 (미션 #4 cross 불가, 미션 #6 끝점 드래그 비활성) ====
  {
    const t = await br.newTab();
    try {
      await mobile(t, 1280, 800, 1);
      await t.send('Page.navigate', { url: BASE });
      await sleep(1400);
      await tapSel(t, '.hm-round'); // 미션 목록
      await sleep(500);
      await tapSel(t, '.ms-grid .ms-card:nth-child(4)'); // 6살 미션 #4 (첫 손님: straight/curve만 허용)
      await sleep(800);
      await ensureBuild(t);

      // (3,1) 세로, (4,2) 가로, (2,2) 가로 놓고 -> (3,2) 3방향 빈 칸 스마트 탭
      await tap(t, await cellPx(t, 3, 1)); await sleep(150);
      if (await t.eval(`TrainPlay.game.get(3, 1).r === 0`)) {
        await tap(t, await cellPx(t, 3, 1)); await sleep(150);
      }
      await tap(t, await cellPx(t, 4, 2)); await sleep(150);
      if (await t.eval(`TrainPlay.game.get(4, 2).r !== 0`)) {
        await tap(t, await cellPx(t, 4, 2)); await sleep(150);
      }
      await tap(t, await cellPx(t, 2, 2)); await sleep(150);
      if (await t.eval(`TrainPlay.game.get(2, 2).r !== 0`)) {
        await tap(t, await cellPx(t, 2, 2)); await sleep(150);
      }
      await tap(t, await cellPx(t, 3, 2)); await sleep(180);
      const m4Cell = await t.eval(`TrainPlay.game.get(3, 2)`);
      rec('미션 허용 조각 제한(미션 #4 cross 미허용): 3방향 빈 칸에도 straight/curve 배치',
        m4Cell && (m4Cell.t === 'straight' || m4Cell.t === 'curve') && m4Cell.t !== 'cross',
        JSON.stringify(m4Cell));

      // 미션 #6 (station만 허용 -> 끝점 드래그 비활성 확인)
      await tapSel(t, '.hud-b[aria-label="mode"]');
      await sleep(400);
      await tapSel(t, '.ms-grid .ms-card:nth-child(6)');
      await sleep(800);
      const m6Info = await t.eval(`(() => {
        var r = document.querySelector('.hud-b[aria-label="railGroup"]');
        return {
          railGone: !r || getComputedStyle(r).display === 'none',
          endsShown: (function(){ var e = TrainPlay.game.openEnds(); return e.length; })()
        };
      })()`);
      // 미션 #6에서 열린 끝점 고리 좌표를 충분히 길게(100px) 드래그하면 팬만 되고 레일이 설치되지 않아야 함
      const m6End = await t.eval(`(() => {
        var e = TrainPlay.game.openEnds()[0];
        if (!e) return null;
        var a = TrainPlay.view.toScreen(e.ringX, e.ringY);
        return { rp: { x: a.x, y: a.y }, dst: { x: a.x + 100, y: a.y } };
      })()`);
      const m6Before = await cnt(t);
      if (m6End) {
        await drag(t, [m6End.rp, m6End.dst], { step: 10, gap: 15 });
        await sleep(200);
      }
      const m6After = await cnt(t);
      rec('미션 #6(station 전용): 레일 버튼 숨김 & 끝점 고리 끌어잇기 비활성',
        m6Info.railGone && m6Before === m6After && t.errors.length === 0,
        JSON.stringify({ m6Info, m6Before, m6After }));
    } catch (e) {
      rec('미션 제한 섹션 예외', false, e.message);
    } finally {
      await t.close();
    }
  }

  // ==== 4. 예산 부족(short) 시 경고 표시 및 초과 설치 차단 ====
  {
    const t = await br.newTab();
    try {
      await mobile(t, 1280, 800, 1);
      await t.send('Page.navigate', { url: BASE });
      await sleep(1400);
      // 레일 예산 = 2로 설정 후 새 판 열기
      await t.eval(`(() => {
        localStorage.removeItem('tg.w.0');
        localStorage.removeItem('tg.b.0');
        localStorage.setItem('tg.meta', JSON.stringify({
          v: 2, cur: 0, snd: 1, name: '', seen: { budget: 1, quiz: 1 }, mis: {}, fun: {},
          edu: { v: 2, cur: 'sprout', sprout: { lv: 1, ok: 0, no: 0 }, tree: { lv: 1, ok: 0, no: 0 }, rail: 2, obj: 6 }
        }));
      })()`);
      await t.send('Page.reload');
      await sleep(1400);
      await tapSel(t, '.hm-green');
      await sleep(900);
      await ensureBuild(t);

      // (71,64 dir=1)에서 열린 빈 칸 5칸 거리 (72,60)까지 끌어잇기 (end:false로 미리보기 경고 먼저 확인)
      const shortPts = await t.eval(`(() => {
        var e = TrainPlay.game.openEnds().find(function (x) { return x.x === 71 && x.y === 64 && x.dir === 1; });
        var a = TrainPlay.view.toScreen(e.ringX, e.ringY);
        var rp = { x: a.x, y: a.y };
        var b = TrainPlay.view.toScreen(72.5, 60.5);
        var dst = { x: b.x, y: b.y };
        return {
          rp: rp,
          dst: dst,
          rail: TrainPlay.game.getBudget().rail
        };
      })()`);
      await drag(t, [shortPts.rp, shortPts.dst], { step: 14, gap: 16, end: false });
      await sleep(160);
      const warnDuringDrag = await t.eval(`(() => {
        var cell = document.querySelector('.hud-c-rail');
        return {
          hasWarn: !!cell && cell.classList.contains('hud-rail-warn'),
          railRemain: TrainPlay.game.getBudget().rail
        };
      })()`);
      await tdo(t, 'touchEnd', []);
      await sleep(250);
      const afterShortCommit = await t.eval(`(() => {
        var g = TrainPlay.game;
        var cell = document.querySelector('.hud-c-rail');
        var fx = cell ? cell.querySelector('.hud-cfx') : null;
        return {
          railRemain: g.getBudget().rail,
          p72_64: !!g.get(72, 64), p72_63: !!g.get(72, 63),
          p72_62: g.get(72, 62), p72_61: g.get(72, 61), p72_60: g.get(72, 60),
          zeroCls: !!cell && cell.classList.contains('hud-zero'),
          shortShakeOrAsk: !!cell && (cell.classList.contains('hud-zero') || (fx && fx.classList.contains('hud-bshort')))
        };
      })()`);
      rec('예산 부족(short): 드래그 중 경고 표시(.hud-rail-warn) & 2칸만 설치·초과 차단',
        shortPts.rail === 2 && warnDuringDrag.hasWarn && warnDuringDrag.railRemain === 2 &&
        afterShortCommit.railRemain === 0 && afterShortCommit.p72_64 && afterShortCommit.p72_63 &&
        afterShortCommit.p72_62 === null && afterShortCommit.p72_61 === null && afterShortCommit.p72_60 === null &&
        afterShortCommit.zeroCls && t.errors.length === 0,
        JSON.stringify({ warnDuringDrag, afterShortCommit }));
    } catch (e) {
      rec('예산 부족 섹션 예외', false, e.message);
    } finally {
      await t.close();
    }
  }

  // ==== 5. 손님 대기 중 새로고침(저장 후 재로드) 시 대기 손님 위치·수 불일치 0건 ====
  {
    const t = await br.newTab();
    try {
      await openPlayClean(t, 1280, 800, true);
      // 2.5초 주행시켜 손님/도착 변화를 만든 뒤 정지
      await tapSel(t, '.hud-dock-build .hud-b[aria-label="go"]');
      await sleep(2500);
      await ensureBuild(t);

      // 대기 손님 최소 1명 보장(없으면 추가 대기)
      let totalWait = await t.eval(`TrainPlay.game.stations().reduce(function (acc, s) { return acc + TrainPlay.riders.waiting(s.x, s.y).length; }, 0)`);
      if (totalWait === 0) {
        await tapSel(t, '.hud-dock-build .hud-b[aria-label="go"]');
        await sleep(3000);
        await ensureBuild(t);
        totalWait = await t.eval(`TrainPlay.game.stations().reduce(function (acc, s) { return acc + TrainPlay.riders.waiting(s.x, s.y).length; }, 0)`);
      }

      const beforeReload = await t.eval(`(() => {
        var st = TrainPlay.game.stations(), byPos = {};
        for (var i = 0; i < st.length; i++) {
          var s = st[i], k = s.x + ',' + s.y;
          byPos[k] = {
            w: TrainPlay.riders.waiting(s.x, s.y).map(function (r) { return { k: r.kind, l: r.look, to: r.to }; }),
            c: TrainPlay.riders.arrivals(s.x, s.y)
          };
        }
        return {
          totalWait: st.reduce(function (a, s) { return a + TrainPlay.riders.waiting(s.x, s.y).length; }, 0),
          byPos: byPos,
          on0: TrainPlay.riders.onboard(0).map(function (r) { return { k: r.kind, l: r.look, to: r.to }; })
        };
      })()`);

      // 홈 이동(자동 저장 flush) -> 새로고침 -> 재진입
      await tapSel(t, '.hud-b[aria-label="workMenu"]');
      await sleep(220);
      await tapSel(t, '.hud-b[aria-label="home"]');
      await sleep(500);
      await t.send('Page.reload');
      await sleep(1400);
      await tapSel(t, '.hm-green');
      await sleep(900);
      await ensureBuild(t);

      const afterReload = await t.eval(`(() => {
        var st = TrainPlay.game.stations(), byPos = {};
        for (var i = 0; i < st.length; i++) {
          var s = st[i], k = s.x + ',' + s.y;
          byPos[k] = {
            w: TrainPlay.riders.waiting(s.x, s.y).map(function (r) { return { k: r.kind, l: r.look, to: r.to }; }),
            c: TrainPlay.riders.arrivals(s.x, s.y)
          };
        }
        return {
          totalWait: st.reduce(function (a, s) { return a + TrainPlay.riders.waiting(s.x, s.y).length; }, 0),
          byPos: byPos,
          on0: TrainPlay.riders.onboard(0).map(function (r) { return { k: r.kind, l: r.look, to: r.to }; })
        };
      })()`);

      const matchExact = beforeReload.totalWait > 0 && JSON.stringify(beforeReload) === JSON.stringify(afterReload);
      rec('손님 대기 중 새로고침: 대기 손님 위치·수·도착·탑승 불일치 0건',
        matchExact && t.errors.length === 0,
        `wait=${beforeReload.totalWait}->${afterReload.totalWait} match=${matchExact}`);
    } catch (e) {
      rec('손님 새로고침 섹션 예외', false, e.message);
    } finally {
      await t.close();
    }
  }

  // ==== 6. 12종 해상도 레이아웃 검증 (redo 버튼 포함 잘림·겹침·오버플로 0건) + 스크린샷 2장째 ====
  for (const c of CASES) {
    const tag = `${c.w}x${c.h}`;
    const t = await br.newTab();
    try {
      await openPlayClean(t, c.w, c.h, false);
      const aBuild = JSON.parse(await t.eval(DOCK_AUDIT_JS));

      if (c.w === 390 && c.h === 844) {
        shotsTaken.push(await shot(t, 'v10-390x844.png'));
      }

      await tapSel(t, '.hud-dock-build .hud-b[aria-label="go"]');
      await sleep(300);
      const aDrive = JSON.parse(await t.eval(DOCK_AUDIT_JS));

      const ok =
        aBuild.redoVis === true &&
        aBuild.sx <= 0 && aBuild.sy <= 0 && aDrive.sx <= 0 && aDrive.sy <= 0 &&
        aBuild.topH > 0 && aBuild.topH <= 44.5 && aDrive.topH > 0 && aDrive.topH <= 44.5 &&
        aBuild.freeH >= 200 && aDrive.freeH >= 200 &&
        aBuild.clipped.length === 0 && aDrive.clipped.length === 0 &&
        aBuild.small.length === 0 && aDrive.small.length === 0 &&
        aBuild.overlap.length === 0 && aDrive.overlap.length === 0 &&
        aBuild.safeViol.length === 0 && aDrive.safeViol.length === 0 &&
        t.errors.length === 0;
      rec(`${tag} redo 포함 하단 도크 잘림·겹침·오버플로 0건`, ok,
        `redo=${JSON.stringify(aBuild.redoBox)} clip=${aBuild.clipped.length + aDrive.clipped.length} ov=${aBuild.overlap.length + aDrive.overlap.length} sx=${aBuild.sx}/${aDrive.sx}`);
    } catch (e) {
      rec(`${tag} 해상도 레이아웃 예외`, false, e.message);
    } finally {
      await t.close();
    }
  }
} finally {
  await br.kill();
  await srv.close().catch(() => {});
  rmrf(prof);
}

const fails = results.filter(r => !r.ok).length;
console.log(`\n총 ${results.length}건 중 통과 ${results.length - fails}건, 실패 ${fails}건`);
console.log('스크린샷(' + shotsTaken.length + '장): ' + shotsTaken.join(', '));
process.exit(fails ? 1 : 0);
