// M1(v9) 반응형 HMI 개편본 전수 시험 (12종 해상도 레이아웃/안전마진 + 실제 UI 인터랙션 + 오버레이 + 대표 스크린샷 2장)
// 사용법: node tests/v9-hmi-test.mjs [스크린샷폴더]
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import * as H from './_v4-head.mjs';

const { ROOT, sleep, results, rec, tmpProfile, rmrf, makeServer, launch, mobile, tap, centerOf, cellPx, SNAP, cnt } = H;
const SHOT_DIR = path.resolve(process.argv[2] || path.join(os.tmpdir(), 'train-game-v9-shots'));
fs.mkdirSync(SHOT_DIR, { recursive: true });

const PORT = 8400 + Math.floor(Math.random() * 400);
const BASE = `http://localhost:${PORT}/train-game/`;

// 12종 대상 해상도 및 M1 명세 기대값
const CASES = [
  { w: 360,  h: 640,  profile: 'phone-portrait',   wide: false, bezelX: 10, bezelBottom: 16, edgeX: 8,  edgeY: 8 },
  { w: 390,  h: 844,  profile: 'phone-portrait',   wide: false, bezelX: 10, bezelBottom: 16, edgeX: 8,  edgeY: 8 },
  { w: 412,  h: 780,  profile: 'phone-portrait',   wide: false, bezelX: 10, bezelBottom: 16, edgeX: 8,  edgeY: 8 },
  { w: 640,  h: 360,  profile: 'phone-landscape',  wide: false, bezelX: 12, bezelBottom: 6,  edgeX: 8,  edgeY: 8 },
  { w: 844,  h: 390,  profile: 'phone-landscape',  wide: true,  bezelX: 44, bezelBottom: 6,  edgeX: 8,  edgeY: 8 },
  { w: 915,  h: 380,  profile: 'phone-landscape',  wide: true,  bezelX: 44, bezelBottom: 6,  edgeX: 8,  edgeY: 8 },
  { w: 768,  h: 1024, profile: 'tablet-portrait',  wide: false, bezelX: 28, bezelBottom: 18, edgeX: 30, edgeY: 20 },
  { w: 800,  h: 1280, profile: 'tablet-portrait',  wide: false, bezelX: 28, bezelBottom: 18, edgeX: 30, edgeY: 20 },
  { w: 1024, h: 600,  profile: 'tablet-landscape', wide: false, bezelX: 30, bezelBottom: 16, edgeX: 30, edgeY: 20 },
  { w: 1280, h: 800,  profile: 'tablet-landscape', wide: false, bezelX: 30, bezelBottom: 16, edgeX: 30, edgeY: 20 },
  { w: 740,  h: 820,  profile: 'tablet-portrait',  wide: false, bezelX: 28, bezelBottom: 18, edgeX: 30, edgeY: 20 },
  { w: 840,  h: 740,  profile: 'tablet-landscape', wide: false, bezelX: 30, bezelBottom: 16, edgeX: 30, edgeY: 20 },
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

const openPlayClean = async (t, w, h) => {
  await mobile(t, w, h, 1);
  await t.send('Page.navigate', { url: BASE });
  await sleep(1400);
  await tapSel(t, '.hm-green');
  await sleep(900);
};

const AUDIT_JS = `(() => {
  var W = innerWidth, H = innerHeight, tol = 0.5;
  var doc = document.documentElement;
  var hud = document.querySelector('#hudRoot .hud');
  var topEl = document.querySelector('.hud-top');
  var topR = topEl ? topEl.getBoundingClientRect() : null;
  var hudCs = hud ? getComputedStyle(hud) : null;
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
    vis.push({ lbl: lbl, l: Math.round(r.left), t: Math.round(r.top), r: Math.round(r.right), b: Math.round(r.bottom), w: Math.round(r.width), h: Math.round(r.height), box: r });
    if (r.left < -tol || r.top < -tol || r.right > W + tol || r.bottom > H + tol) {
      clipped.push(lbl + '[' + [r.left, r.top, r.right, r.bottom].map(Math.round).join(',') + ']');
    }
    if (r.width < 43.5 || r.height < 43.5) {
      small.push(lbl + '(' + r.width.toFixed(1) + 'x' + r.height.toFixed(1) + ')');
    }
    if (lay && (r.left < lay.bezelX - tol || r.right > W - lay.bezelX + tol)) {
      safeViol.push(lbl + '[l=' + Math.round(r.left) + ',r=' + Math.round(r.right) + ',bezel=' + lay.bezelX + ']');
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
  return JSON.stringify({
    W: W, H: H,
    sx: doc.scrollWidth - W,
    sy: doc.scrollHeight - H,
    docProfile: doc.getAttribute('data-profile'),
    hudProfile: document.getElementById('hudRoot').getAttribute('data-profile'),
    wideAttr: doc.getAttribute('data-wide-phone'),
    hudWideAttr: document.getElementById('hudRoot').getAttribute('data-wide-phone'),
    mode: hud ? hud.getAttribute('data-mode') : null,
    padL: hudCs ? parseFloat(hudCs.paddingLeft) : 0,
    padR: hudCs ? parseFloat(hudCs.paddingRight) : 0,
    padT: hudCs ? parseFloat(hudCs.paddingTop) : 0,
    padB: hudCs ? parseFloat(hudCs.paddingBottom) : 0,
    topH: topR ? +topR.height.toFixed(1) : -1,
    lay: lay,
    freeH: lay ? (lay.bottom - lay.top) : -1,
    visCount: vis.length,
    visNames: vis.map(function (v) { return v.lbl; }),
    clipped: clipped,
    small: small,
    overlap: overlap,
    safeViol: safeViol
  });
})()`;

const OVERLAY_AUDIT_JS = `(rootSel, itemSel) => {
  var W = innerWidth, H = innerHeight, tol = 0.5;
  var doc = document.documentElement;
  var root = document.querySelector(rootSel);
  if (!root) return JSON.stringify({ missing: rootSel });
  var rr = root.getBoundingClientRect();
  var items = document.querySelectorAll(itemSel);
  var clipped = [], small = [];
  for (var i = 0; i < items.length; i++) {
    var e = items[i], cs = getComputedStyle(e);
    if (cs.display === 'none' || cs.visibility === 'hidden') continue;
    var r = e.getBoundingClientRect();
    if (r.left < -tol || r.top < -tol || r.right > W + tol || r.bottom > H + tol) {
      clipped.push((e.className || e.tagName) + '[' + [r.left, r.top, r.right, r.bottom].map(Math.round).join(',') + ']');
    }
    if (r.width < 43.5 || r.height < 43.5) {
      small.push((e.className || e.tagName) + '(' + Math.round(r.width) + 'x' + Math.round(r.height) + ')');
    }
  }
  return JSON.stringify({
    sx: doc.scrollWidth - W, sy: doc.scrollHeight - H,
    rootBox: [rr.left, rr.top, rr.right, rr.bottom].map(Math.round),
    rootClipped: rr.left < -tol || rr.top < -tol || rr.right > W + tol || rr.bottom > H + tol,
    count: items.length, clipped: clipped, small: small
  });
}`;

const srv = await makeServer(PORT, { root: ROOT });
const prof = tmpProfile('v9hmi');
const br = await launch(prof);
const shotsTaken = [];

try {
  // ==== 1. 12종 대상 해상도 전수 검증 ====
  for (const c of CASES) {
    const tag = `${c.w}x${c.h}`;
    const t = await br.newTab();
    try {
      await openPlayClean(t, c.w, c.h);

      // 홈에서 넘어온 첫 상태 (eight는 running=true -> drive 모드일 수 있음)
      const firstMode = await t.eval(`TrainPlay.game.running ? 'drive' : 'build'`);
      const aDriveOrInit = JSON.parse(await t.eval(AUDIT_JS));

      // build 모드로 전환해 build 도크 검증
      if (firstMode === 'drive') {
        await tapSel(t, '.hud-dock-drive .hud-b[aria-label="go"]');
        await sleep(300);
      }
      const aBuild = JSON.parse(await t.eval(AUDIT_JS));

      // 대표 스크린샷 2장: 1280x800, 390x844 (build 상태)
      if ((c.w === 1280 && c.h === 800) || (c.w === 390 && c.h === 844)) {
        const p = await shot(t, `v9-${tag}.png`);
        shotsTaken.push(p);
      }

      // build -> drive 전환 후 drive 도크도 전수 검사
      await tapSel(t, '.hud-dock-build .hud-b[aria-label="go"]');
      await sleep(300);
      const aDrive = JSON.parse(await t.eval(AUDIT_JS));

      const profOk =
        aBuild.docProfile === c.profile &&
        aBuild.hudProfile === c.profile &&
        aBuild.lay &&
        aBuild.lay.profile === c.profile &&
        aBuild.lay.bezelX === c.bezelX &&
        aBuild.lay.bezelBottom === c.bezelBottom &&
        aBuild.lay.edgeX === c.edgeX &&
        aBuild.lay.edgeY === c.edgeY &&
        (c.wide ? (aBuild.wideAttr === '1' && aBuild.hudWideAttr === '1') : (!aBuild.wideAttr && !aBuild.hudWideAttr));
      rec(`${tag} 4프로필·안전마진·파지가드 정확`, profOk,
        `prof=${aBuild.docProfile}/${aBuild.hudProfile} wide=${aBuild.wideAttr} bezel=${aBuild.lay?.bezelX}/${aBuild.lay?.bezelBottom} edge=${aBuild.lay?.edgeX}/${aBuild.lay?.edgeY}`);

      const safePadOk = aBuild.padL >= c.bezelX - 0.5 && aBuild.padR >= c.bezelX - 0.5 && aBuild.safeViol.length === 0 && aDrive.safeViol.length === 0;
      rec(`${tag} 좌우 안전마진(${c.bezelX}px) 적용 및 버튼 침범 0`, safePadOk,
        `pad=${aBuild.padL}/${aBuild.padR} violB=${JSON.stringify(aBuild.safeViol)} violD=${JSON.stringify(aDrive.safeViol)}`);

      const overflowOk = aBuild.sx <= 0 && aBuild.sy <= 0 && aDrive.sx <= 0 && aDrive.sy <= 0;
      rec(`${tag} 가로/세로 스크롤 오버플로 0`, overflowOk,
        `build(${aBuild.sx},${aBuild.sy}) drive(${aDrive.sx},${aDrive.sy})`);

      const topOk = aBuild.topH > 0 && aBuild.topH <= 44.5 && aDrive.topH > 0 && aDrive.topH <= 44.5;
      rec(`${tag} 상단 바 높이 <= 44px`, topOk, `topH build=${aBuild.topH} drive=${aDrive.topH}`);

      const btnOk =
        aBuild.clipped.length === 0 && aDrive.clipped.length === 0 &&
        aBuild.small.length === 0 && aDrive.small.length === 0 &&
        aBuild.overlap.length === 0 && aDrive.overlap.length === 0 &&
        aBuild.freeH >= 200 && aDrive.freeH >= 200;
      rec(`${tag} 버튼 >=44x44 · 잘림 0 · 겹침 0 · 캔버스>=200px`, btnOk,
        `freeH=${aBuild.freeH}/${aDrive.freeH} clip=${JSON.stringify(aBuild.clipped.concat(aDrive.clipped))} small=${JSON.stringify(aBuild.small.concat(aDrive.small))} ov=${JSON.stringify(aBuild.overlap.concat(aDrive.overlap))}`);

      rec(`${tag} 콘솔 에러 0건`, t.errors.length === 0, JSON.stringify(t.errors));
    } catch (e) {
      rec(`${tag} 해상도 시험 예외`, false, e.message);
    } finally {
      await t.close();
    }
  }

  // ==== 2. 실제 UI 인터랙션 & 오버레이 검증 (1280x800 및 390x844) ====
  for (const [w, h] of [[1280, 800], [390, 844]]) {
    const tag = `UI(${w}x${h})`;
    const t = await br.newTab();
    try {
      await openPlayClean(t, w, h);

      // 만들기 모드로 맞추기
      if (await t.eval(`TrainPlay.game.running`)) {
        await tapSel(t, '.hud-dock-drive .hud-b[aria-label="go"]');
        await sleep(300);
      }
      rec(`${tag} 만들기 모드 시작 확인`, await t.eval(`document.querySelector('.hud').getAttribute('data-mode')==='build'`), '');

      // 2-1. 레일 선택 -> 탭 배치
      await tapSel(t, '.hud-b[aria-label="railGroup"]');
      await sleep(250);
      const popShown = await t.eval(`!document.querySelector('.hud-pop-dock').classList.contains('hud-pop-closed')`);
      await tapSel(t, '.hud-b[aria-label="piece curve"]');
      await sleep(200);
      // 빈 칸 찾기
      const emptyCell = await t.eval(`(() => {
        var cam = TrainPlay.view.camera(), cx = Math.round(cam[0]), cy = Math.round(cam[1]);
        for (var dy = -2; dy <= 2; dy++) {
          for (var dx = -2; dx <= 2; dx++) {
            if (!TrainPlay.game.get(cx + dx, cy + dy)) return { x: cx + dx, y: cy + dy };
          }
        }
        return null;
      })()`);
      const pt = await cellPx(t, emptyCell.x, emptyCell.y);
      await tap(t, pt);
      await sleep(200);
      const placed = await t.eval(`(()=>{var p=TrainPlay.game.get(${emptyCell.x},${emptyCell.y});return p?p.t:null})()`);
      rec(`${tag} 레일 선택(curve) -> 빈 칸 탭 배치`, popShown && placed === 'curve', `pop=${popShown} cell=(${emptyCell.x},${emptyCell.y}) placed=${placed}`);

      // 2-2. 출발 -> 기관사 운전대 전환 확인 (속도/후진/경적/정지 버튼 노출)
      await tapSel(t, '.hud-dock-build .hud-b[aria-label="go"]');
      await sleep(300);
      const driveAudit = JSON.parse(await t.eval(`(() => {
        var hud = document.querySelector('.hud');
        var dock = document.querySelector('.hud-dock-drive');
        var isVis = function (sel) {
          var e = dock.querySelector(sel);
          if (!e) return false;
          var cs = getComputedStyle(e);
          var r = e.getBoundingClientRect();
          return cs.display !== 'none' && cs.visibility !== 'hidden' && r.width >= 43.5 && r.height >= 43.5;
        };
        return JSON.stringify({
          running: TrainPlay.game.running,
          mode: hud.getAttribute('data-mode'),
          dir: isVis('.hud-b[aria-label="dir"]'),
          stop: isVis('.hud-b[aria-label="go"]'),
          speed: isVis('.hud-b[aria-label="speed"]'),
          horn: isVis('.hud-b[aria-label="horn"]'),
          follow: isVis('.hud-b[aria-label="follow"]')
        });
      })()`));
      rec(`${tag} 출발 -> 기관사 운전대 전환(후진/정지/속도/경적/따라가기 노출)`,
        driveAudit.running && driveAudit.mode === 'drive' && driveAudit.dir && driveAudit.stop && driveAudit.speed && driveAudit.horn && driveAudit.follow,
        JSON.stringify(driveAudit));

      // 운전대 버튼 실제 동작: 속도/후진/경적/따라가기
      await tapSel(t, '.hud-dock-drive .hud-b[aria-label="speed"]');
      await tapSel(t, '.hud-dock-drive .hud-b[aria-label="dir"]');
      await tapSel(t, '.hud-dock-drive .hud-b[aria-label="horn"]');
      await tapSel(t, '.hud-dock-drive .hud-b[aria-label="follow"]');
      await sleep(200);
      const driveOps = JSON.parse(await t.eval(`JSON.stringify({
        flip: document.querySelector('.hud-dock-drive .hud-b[aria-label="dir"]').classList.contains('hud-flip'),
        follow: TrainPlay.view.isFollowing(),
        followCls: document.querySelector('.hud-dock-drive .hud-b[aria-label="follow"]').classList.contains('hud-follow-on')
      })`));
      rec(`${tag} 운전대 버튼(속도/후진/경적/따라가기) 동작`, driveOps.flip && driveOps.follow && driveOps.followCls, JSON.stringify(driveOps));

      // 2-3. 정지 -> 만들기 도크 복귀
      await tapSel(t, '.hud-dock-drive .hud-b[aria-label="go"]');
      await sleep(300);
      const backBuild = JSON.parse(await t.eval(`JSON.stringify({
        running: TrainPlay.game.running,
        mode: document.querySelector('.hud').getAttribute('data-mode'),
        buildVis: !document.querySelector('.hud-dock-build').classList.contains('hud-dock-hidden'),
        driveHid: document.querySelector('.hud-dock-drive').classList.contains('hud-dock-hidden')
      })`));
      rec(`${tag} 정지 -> 만들기 도크 복귀`, !backBuild.running && backBuild.mode === 'build' && backBuild.buildVis && backBuild.driveHid, JSON.stringify(backBuild));

      // 2-4. 되돌리기
      await tapSel(t, '.hud-dock-build .hud-b[aria-label="undo"]');
      await sleep(200);
      const afterUndo = await t.eval(`TrainPlay.game.get(${emptyCell.x},${emptyCell.y})`);
      rec(`${tag} 되돌리기 -> 배치한 레일 제거`, afterUndo === null, `cell=${JSON.stringify(afterUndo)}`);

      // 2-5. 좌상단 메뉴 600ms 롱프레스 clear (짧은 탭 무시 / 롱프레스 동작)
      const countBefore = await cnt(t);
      await tapSel(t, '.hud-b[aria-label="workMenu"]');
      await sleep(250);
      await tapSel(t, '.hud-b[aria-label="clear"]', 150);
      await sleep(200);
      const countShort = await cnt(t);
      await tapSel(t, '.hud-b[aria-label="clear"]', 750);
      await sleep(250);
      const countLong = await cnt(t);
      rec(`${tag} 좌상단 메뉴 clear: 짧은 탭 무효 / 600ms 롱프레스 동작`, countBefore > 0 && countShort === countBefore && countLong === 0,
        `before=${countBefore} short=${countShort} long=${countLong}`);
      // 되돌리기로 복구
      await tapSel(t, '.hud-dock-build .hud-b[aria-label="undo"]');
      await sleep(200);

      // 2-6. 퀴즈 오버레이 열기/닫기
      await tapSel(t, '.hud-b[aria-label="quiz rail"]');
      await sleep(500);
      const qOpen = await t.eval(`TrainQuizUi.isOpen()`);
      const qAudit = JSON.parse(await t.eval(`(${OVERLAY_AUDIT_JS})('.tq-panel', '.tq-card, .tq-btn')`));
      await tapSel(t, '.tq-x');
      await sleep(300);
      const qClosed = !(await t.eval(`TrainQuizUi.isOpen()`));
      rec(`${tag} 퀴즈 오버레이 열기/닫기 잘림 0`,
        qOpen && qClosed && !qAudit.rootClipped && qAudit.clipped.length === 0 && qAudit.sx <= 0 && qAudit.sy <= 0,
        JSON.stringify({ qOpen, qClosed, qAudit }));

      // 2-7. 홈/보관함 오버레이 열기/닫기
      await tapSel(t, '.hud-b[aria-label="workMenu"]');
      await sleep(250);
      await tapSel(t, '.hud-b[aria-label="gallery"]');
      await sleep(500);
      const shAudit = JSON.parse(await t.eval(`(${OVERLAY_AUDIT_JS})('.hm-shelf', '.hm-slot, .hm-shelf .hm-btn')`));
      const shOpen = await t.eval(`!document.querySelector('.hm-root').hidden && !document.querySelector('.hm-shelf').hidden`);
      await tapSel(t, '.hm-shelf .hm-btn[aria-label="닫기"]');
      await sleep(400);
      const atTitle = await t.eval(`!document.querySelector('.hm-root').hidden`);
      rec(`${tag} 홈/보관함 열기/닫기 잘림 0`,
        shOpen && atTitle && !shAudit.rootClipped && shAudit.clipped.length === 0 && shAudit.sx <= 0 && shAudit.sy <= 0,
        JSON.stringify({ shOpen, atTitle, shAudit }));

      // 2-8. 미션 목록(6살/8살) 열기/닫기 + 미션 7 빈 도구 버튼 0건
      await tapSel(t, '.hm-round');
      await sleep(500);
      const ms6Audit = JSON.parse(await t.eval(`(${OVERLAY_AUDIT_JS})('.ms-list', '.ms-card, .ms-top .ms-btn')`));
      const ms6Cards = await t.eval(`document.querySelectorAll('.ms-list .ms-card').length`);
      // 8살 탭 전환
      await tapSel(t, '.ms-tabs .ms-tab:nth-child(2)');
      await sleep(300);
      const ms8Audit = JSON.parse(await t.eval(`(${OVERLAY_AUDIT_JS})('.ms-list', '.ms-card, .ms-top .ms-btn')`));
      const ms8Cards = await t.eval(`document.querySelectorAll('.ms-list .ms-card8').length`);
      // 6살 탭 복귀 후 7번 미션(돌려 맞추기) 열기
      await tapSel(t, '.ms-tabs .ms-tab:nth-child(1)');
      await sleep(300);
      await tapSel(t, '.ms-grid .ms-card:nth-child(7)');
      await sleep(700);
      const m7 = JSON.parse(await t.eval(`(() => {
        var gone = ['railGroup','specialGroup','decoGroup','erase'].every(function (lbl) {
          var e = document.querySelector('.hud-b[aria-label="' + lbl + '"]');
          return !e || getComputedStyle(e).display === 'none';
        });
        var undo = document.querySelector('.hud-dock-build .hud-b[aria-label="undo"]');
        var go = document.querySelector('.hud-dock-build .hud-b[aria-label="go"]');
        var ur = undo.getBoundingClientRect(), gr = go.getBoundingClientRect();
        var bulb = document.querySelector('.ms-bulb').getBoundingClientRect();
        return JSON.stringify({
          gone: gone,
          undoOk: ur.width >= 43.5 && ur.height >= 43.5 && ur.left >= 0 && ur.right <= innerWidth && ur.bottom <= innerHeight,
          goOk: gr.width >= 43.5 && gr.height >= 43.5 && gr.left >= 0 && gr.right <= innerWidth && gr.bottom <= innerHeight,
          bulbOk: bulb.right <= innerWidth + 0.5 && bulb.top >= 44
        });
      })()`));
      rec(`${tag} 미션 목록(6/8살) 잘림 0 & 미션7 빈 도구 버튼 숨김`,
        ms6Cards === 12 && ms6Audit.clipped.length === 0 && ms6Audit.sx <= 0 &&
        ms8Cards === 12 && ms8Audit.clipped.length === 0 && ms8Audit.sx <= 0 &&
        m7.gone && m7.undoOk && m7.goOk && m7.bulbOk,
        JSON.stringify({ ms6Cards, ms8Cards, ms6: ms6Audit.clipped, ms8: ms8Audit.clipped, m7 }));

      // 미션 모드 칩 눌러 미션 목록으로 -> 홈 버튼으로 닫기
      await tapSel(t, '.hud-b[aria-label="mode"]');
      await sleep(400);
      const msBack = await t.eval(`!!document.querySelector('.ms-list')`);
      if (msBack) {
        await tapSel(t, '.ms-home');
        await sleep(300);
      }
      rec(`${tag} 미션 오버레이 닫기 및 콘솔 에러 0`, t.errors.length === 0, JSON.stringify(t.errors));
    } catch (e) {
      rec(`${tag} 인터랙션 시험 예외`, false, e.message);
    } finally {
      await t.close();
    }
  }

  // ==== 3. 저장 후 다시 열기 & 이전 형식(save-v1.json) 불러오기 ====
  {
    const t = await br.newTab();
    try {
      await openPlayClean(t, 1280, 800);
      if (await t.eval(`TrainPlay.game.running`)) {
        await tapSel(t, '.hud-dock-drive .hud-b[aria-label="go"]');
        await sleep(300);
      }
      // 빈 칸에 curve 놓기 -> 홈 복귀(close 시 자동 저장) -> 새로고침 후 다시 열기
      const cell = await t.eval(`(() => {
        var cam = TrainPlay.view.camera(), cx = Math.round(cam[0]), cy = Math.round(cam[1]);
        for (var dy = -2; dy <= 2; dy++) {
          for (var dx = -2; dx <= 2; dx++) {
            if (!TrainPlay.game.get(cx + dx, cy + dy)) return { x: cx + dx, y: cy + dy };
          }
        }
        return null;
      })()`);
      await tapSel(t, '.hud-b[aria-label="railGroup"]');
      await sleep(200);
      await tapSel(t, '.hud-b[aria-label="piece curve"]');
      await sleep(200);
      await tap(t, await cellPx(t, cell.x, cell.y));
      await sleep(200);
      // 홈으로 가면 close() -> flush() -> localStorage 저장
      await tapSel(t, '.hud-b[aria-label="workMenu"]');
      await sleep(200);
      await tapSel(t, '.hud-b[aria-label="home"]');
      await sleep(500);
      await t.send('Page.reload');
      await sleep(1400);
      await tapSel(t, '.hm-green');
      await sleep(900);
      const persisted = await t.eval(`(()=>{var p=TrainPlay.game.get(${cell.x},${cell.y});return p?p.t:null})()`);
      rec('저장 후 새로고침 다시 열기: 배치한 curve 유지 & 콘솔 에러 0', persisted === 'curve' && t.errors.length === 0, `cell=(${cell.x},${cell.y}) persisted=${persisted} err=${JSON.stringify(t.errors)}`);

      // 이전 형식(save-v1.json) 주입 후 열기 (옛 Y분기 69,64:5 -> straight 변환 포함)
      const v1Json = fs.readFileSync(path.join(ROOT, 'tests', 'save-v1.json'), 'utf8');
      await t.eval(`(() => {
        localStorage.setItem('tg.w.0', ${JSON.stringify(v1Json)});
        localStorage.removeItem('tg.b.0');
        localStorage.setItem('tg.meta', JSON.stringify({ v: 1, cur: 0, snd: 1, name: '', seen: {}, mis: {}, fun: {}, edu: { v: 2, cur: 'sprout', sprout: { lv: 1, ok: 0, no: 0 }, tree: { lv: 1, ok: 0, no: 0 }, rail: 20, obj: 6 } }));
      })()`);
      await t.send('Page.reload');
      await sleep(1400);
      await tapSel(t, '.hm-green');
      await sleep(900);
      const v1Check = await t.eval(`(() => {
        var p59 = TrainPlay.game.get(59, 62);
        var p69 = TrainPlay.game.get(69, 64);
        return { p59: p59 && p59.t, p69: p69 && p69.t, st: TrainPlay.game.stations().length };
      })()`);
      rec('이전 형식(save-v1.json) 불러오기: 정상 복원 & 콘솔 에러 0',
        v1Check.p59 === 'curve' && v1Check.p69 === 'straight' && v1Check.st === 1 && t.errors.length === 0,
        JSON.stringify({ v1Check, errors: t.errors }));
    } catch (e) {
      rec('저장/이전형식 시험 예외', false, e.message);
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
