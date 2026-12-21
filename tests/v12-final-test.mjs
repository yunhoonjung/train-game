// M4(v12) 최종 전수 E2E 시험: 보급상자 퀴즈(6/8살 시각 교구, 2오답 강제 힌트, 충전/연출) + 기차 학교 노선도(6/8살 탭, 4챕터 12역 순서, .ms-next, 자유놀이, #1 5초 클리어, #8 mu, #111/#112 hintSwitch, 별 저장 호환) + 12해상도 레이아웃 + 대표 스크린샷 2장
// 사용법: node tests/v12-final-test.mjs [스크린샷폴더]
import fs from 'node:fs';
import path from 'node:path';
import * as H from './_v4-head.mjs';

const { ROOT, sleep, results, rec, tmpProfile, rmrf, makeServer, launch, mobile, tap, centerOf, cellPx } = H;
const SHOT_DIR = path.resolve(process.argv[2] || 'C:\\Temp');
fs.mkdirSync(SHOT_DIR, { recursive: true });

const PORT = 8700 + Math.floor(Math.random() * 200);
const BASE = `http://localhost:${PORT}/train-game/`;

const CASES = [
  { w: 360,  h: 640,  profile: 'phone-portrait' },
  { w: 390,  h: 844,  profile: 'phone-portrait' },
  { w: 412,  h: 780,  profile: 'phone-portrait' },
  { w: 640,  h: 360,  profile: 'phone-landscape' },
  { w: 844,  h: 390,  profile: 'phone-landscape' },
  { w: 915,  h: 380,  profile: 'phone-landscape' },
  { w: 768,  h: 1024, profile: 'tablet-portrait' },
  { w: 800,  h: 1280, profile: 'tablet-portrait' },
  { w: 1024, h: 600,  profile: 'tablet-landscape' },
  { w: 1280, h: 800,  profile: 'tablet-landscape' },
  { w: 740,  h: 820,  profile: 'tablet-portrait' },
  { w: 840,  h: 740,  profile: 'tablet-landscape' }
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

const waitFor = async (t, expr, timeoutMs = 5000, stepMs = 80) => {
  const end = Date.now() + timeoutMs;
  while (Date.now() < end) {
    const v = await t.eval(expr);
    if (v) return v;
    await sleep(stepMs);
  }
  return false;
};

const ensureBuild = async (t) => {
  if (await t.eval(`TrainPlay.game && TrainPlay.game.running`)) {
    await tapSel(t, '.hud-dock-drive .hud-b[aria-label="go"]');
    await sleep(300);
  }
};

const openPlayWithMeta = async (t, w, h, metaObj) => {
  await mobile(t, w, h, 1);
  await t.send('Page.navigate', { url: BASE });
  await sleep(1200);
  await t.eval(`(() => {
    localStorage.clear();
    if (${JSON.stringify(metaObj)} !== null) {
      localStorage.setItem('tg.meta', JSON.stringify(${JSON.stringify(metaObj)}));
    }
  })()`);
  await t.send('Page.reload');
  await sleep(1300);
  await tapSel(t, '.hm-green');
  await sleep(900);
  await ensureBuild(t);
};

const readQuizProb = (t) => t.eval(`(() => {
  var cols = document.querySelectorAll('.tq-prob .tq-col');
  var syms = document.querySelectorAll('.tq-prob .tq-sym');
  if (cols.length < 2 || syms.length < 1) return null;
  var a = Number(cols[0].querySelector(':scope > span').textContent);
  var b = Number(cols[1].querySelector(':scope > span').textContent);
  var op = syms[0].textContent.trim();
  var ans = op === '+' ? a + b : op === '-' ? a - b : a * b;
  var choices = Array.prototype.map.call(document.querySelectorAll('.tq-choice'), function (el, idx) {
    return {
      idx: idx,
      val: Number(el.textContent),
      wrong: el.classList.contains('tq-wrong'),
      off: el.classList.contains('tq-off'),
      glow: el.classList.contains('tq-glow'),
      ok: el.classList.contains('tq-ok')
    };
  });
  return {
    a: a, b: b, op: op, ans: ans,
    blks: document.querySelectorAll('.tq-prob .tq-blk').length,
    blksA: document.querySelectorAll('.tq-prob .tq-blk-a').length,
    blksB: document.querySelectorAll('.tq-prob .tq-blk-b').length,
    blksOut: document.querySelectorAll('.tq-prob .tq-blk.tq-out').length,
    tenBoxes: document.querySelectorAll('.tq-prob .tq-tenbox').length,
    crates: document.querySelectorAll('.tq-prob .tq-crate').length,
    dots: document.querySelectorAll('.tq-prob .tq-cargo-dot').length,
    choices: choices
  };
})()`);

const AUDIT_QUIZ_JS = `(() => {
  var W = innerWidth, H = innerHeight, tol = 0.5;
  var doc = document.documentElement;
  var panel = document.querySelector('.tq-panel');
  if (!panel) return JSON.stringify({ missing: true });
  var pr = panel.getBoundingClientRect();
  var bar = panel.querySelector('.tq-bar');
  var prob = panel.querySelector('.tq-prob');
  var ans = panel.querySelector('.tq-ans');
  var barR = bar ? bar.getBoundingClientRect() : null;
  var probR = prob ? prob.getBoundingClientRect() : null;
  var ansR = ans ? ans.getBoundingClientRect() : null;
  var clipped = [], small = [], overlap = [], internalClip = [];
  var items = panel.querySelectorAll('.tq-btn, .tq-card, .tq-choice');
  var boxes = [];
  for (var i = 0; i < items.length; i++) {
    var e = items[i], cs = getComputedStyle(e);
    if (cs.display === 'none' || cs.visibility === 'hidden') continue;
    var r = e.getBoundingClientRect();
    var lbl = (e.getAttribute('data-act') || e.className) + '#' + i;
    boxes.push({ lbl: lbl, r: r });
    if (r.left < -tol || r.top < -tol || r.right > W + tol || r.bottom > H + tol) {
      clipped.push(lbl + '[' + [r.left, r.top, r.right, r.bottom].map(Math.round).join(',') + ']');
    }
    if (r.left < pr.left - tol || r.top < pr.top - tol || r.right > pr.right + tol || r.bottom > pr.bottom + tol) {
      internalClip.push(lbl);
    }
    if (r.width < 43.5 || r.height < 43.5) {
      small.push(lbl + '(' + r.width.toFixed(1) + 'x' + r.height.toFixed(1) + ')');
    }
  }
  for (var a = 0; a < boxes.length; a++) {
    for (var b = a + 1; b < boxes.length; b++) {
      var A = boxes[a].r, B = boxes[b].r;
      if (A.left + 1 < B.right && A.right - 1 > B.left && A.top + 1 < B.bottom && A.bottom - 1 > B.top) {
        overlap.push(boxes[a].lbl + ' vs ' + boxes[b].lbl);
      }
    }
  }
  if (barR && probR && barR.bottom > probR.top + 1) overlap.push('bar vs prob');
  if (probR && ansR && probR.bottom > ansR.top + 1) overlap.push('prob vs ans');
  var probEl = prob ? prob.querySelector('.tq-expr') : null;
  var probOverflow = probEl ? (probEl.getBoundingClientRect().right > pr.right + tol || probEl.getBoundingClientRect().left < pr.left - tol || prob.scrollHeight > prob.clientHeight + 2) : false;
  return JSON.stringify({
    sx: doc.scrollWidth - W, sy: doc.scrollHeight - H,
    panelClipped: pr.left < -tol || pr.top < -tol || pr.right > W + tol || pr.bottom > H + tol,
    probOverflow: probOverflow,
    clipped: clipped, internalClip: internalClip, small: small, overlap: overlap,
    count: boxes.length,
    crates: panel.querySelectorAll('.tq-crate').length,
    blks: panel.querySelectorAll('.tq-blk').length
  });
})()`;

const AUDIT_SCHOOL_JS = `(() => {
  var W = innerWidth, H = innerHeight, tol = 0.5;
  var doc = document.documentElement;
  var root = document.querySelector('.ms-list');
  if (!root) return JSON.stringify({ missing: true });
  var rr = root.getBoundingClientRect();
  var items = root.querySelectorAll('.ms-top .ms-btn, .ms-card');
  var clipped = [], small = [], overlap = [];
  var boxes = [];
  for (var i = 0; i < items.length; i++) {
    var e = items[i], cs = getComputedStyle(e);
    if (cs.display === 'none' || cs.visibility === 'hidden') continue;
    var r = e.getBoundingClientRect();
    var lbl = (e.className.split(' ')[0] || e.tagName) + '#' + i;
    boxes.push({ lbl: lbl, r: r });
    if (r.left < -tol || r.top < -tol || r.right > W + tol || r.bottom > H + tol) {
      clipped.push(lbl + '[' + [r.left, r.top, r.right, r.bottom].map(Math.round).join(',') + ']');
    }
    if (r.width < 43.5 || r.height < 43.5) {
      small.push(lbl + '(' + r.width.toFixed(1) + 'x' + r.height.toFixed(1) + ')');
    }
  }
  for (var a = 0; a < boxes.length; a++) {
    for (var b = a + 1; b < boxes.length; b++) {
      var A = boxes[a].r, B = boxes[b].r;
      if (A.left + 1 < B.right && A.right - 1 > B.left && A.top + 1 < B.bottom && A.bottom - 1 > B.top) {
        overlap.push(boxes[a].lbl + ' vs ' + boxes[b].lbl);
      }
    }
  }
  return JSON.stringify({
    sx: doc.scrollWidth - W, sy: doc.scrollHeight - H,
    rootClipped: rr.left < -tol || rr.top < -tol || rr.right > W + tol || rr.bottom > H + tol,
    clipped: clipped, small: small, overlap: overlap,
    cards: root.querySelectorAll('.ms-card').length,
    nextCount: root.querySelectorAll('.ms-next').length
  });
})()`;

const srv = await makeServer(PORT, { root: ROOT });
const prof = tmpProfile('v12final');
const br = await launch(prof);
const shots = [];

try {
  // =========================================================================
  // 1. 기차 보급상자 퀴즈 E2E
  //    - 6살 블록 덧/뺄셈 시각 교구, 8살 화물 묶음 곱셈 시각 교구
  //    - 오답 1회(무벌점·흐려짐) -> 오답 2회(초기 pic 무관 시각 힌트 강제 노출)
  //    - 정답 시 레일/물건 충전, 축하 연출, 창 닫힘
  // =========================================================================
  {
    const t = await br.newTab();
    try {
      // S1(pic:always), S3(pic:always 빼기) & S4(hard=pic:none) / T4(mid,hard=pic:none 곱셈) 분리 검증
      await openPlayWithMeta(t, 1280, 800, {
        v: 2, cur: 0, snd: 0, name: '', seen: { quiz: 1, persist: 1 }, mis: {}, fun: {},
        edu: {
          v: 2, cur: 'sprout', rail: 12, obj: 4,
          kids: {
            sprout: { lv: 'S1', ok: 0, miss: 0, recent: [], pos: [] },
            tree: { lv: 'T4', ok: 0, miss: 0, recent: [], pos: [] }
          }
        }
      });

      // 1-1. 6살(S1) 덧셈 블록 시각 교구 렌더링 + 정답 충전(rail) + 축하 연출 + 창 닫힘
      await tapSel(t, '.hud-b[aria-label="quiz rail"]');
      await sleep(450);
      const open1 = await t.eval(`TrainQuizUi.isOpen() && document.querySelectorAll('.tq-card').length === 3`);
      await tapSel(t, '.tq-card[data-tier="mid"]');
      await sleep(250);
      const probS1 = await readQuizProb(t);
      const blkAddOk = probS1 && probS1.op === '+' && probS1.blksA === probS1.a && probS1.blksB === probS1.b;
      // 1회 오답: 무벌점 + 선택지 흐려짐(.tq-wrong.tq-off)
      const wIdx1 = probS1.choices.find(c => c.val !== probS1.ans).idx;
      await tapSel(t, `.tq-choice[data-i="${wIdx1}"]`);
      await sleep(200);
      const afterMiss1 = await readQuizProb(t);
      const miss1Ok = afterMiss1.choices[wIdx1].wrong && afterMiss1.choices[wIdx1].off &&
        (await t.eval(`TrainPlay.game.getBudget().rail`)) === 12;

      // 정답 선택 -> 축하 연출(.tq-ok, .tq-fx-tok, .tq-fxnum) -> 1100ms 후 자동 닫힘 & 레일 +7 충전(12->19)
      const okIdx1 = afterMiss1.choices.find(c => c.val === afterMiss1.ans).idx;
      await tapSel(t, `.tq-choice[data-i="${okIdx1}"]`);
      await sleep(250);
      const fxDuringWin = await t.eval(`({
        okCls: !!document.querySelector('.tq-choice.tq-ok'),
        panelWin: !!document.querySelector('.tq-panel-win'),
        toks: document.querySelectorAll('.tq-fx-tok').length,
        fxNum: document.querySelector('.tq-fxnum') ? document.querySelector('.tq-fxnum').textContent : '',
        meter: document.querySelector('.tq-meter-num') ? document.querySelector('.tq-meter-num').textContent : ''
      })`);
      await sleep(1100);
      const afterWin = await t.eval(`({
        isOpen: TrainQuizUi.isOpen(),
        rail: TrainPlay.game.getBudget().rail,
        hudNum: document.querySelector('.hud-c-rail .hud-cnum').textContent
      })`);
      rec('6살 덧셈 원목 블록 교구 & 1오답 무벌점 흐려짐 & 정답 축하 연출·레일 충전(12->19)·창 닫힘',
        open1 && blkAddOk && miss1Ok && fxDuringWin.okCls && fxDuringWin.panelWin && fxDuringWin.toks === 7 &&
        fxDuringWin.fxNum === '+7' && !afterWin.isOpen && afterWin.rail === 19 && afterWin.hudNum === '19',
        JSON.stringify({ probS1: { a: probS1.a, b: probS1.b, blksA: probS1.blksA, blksB: probS1.blksB }, fxDuringWin, afterWin }));

      // 1-2. 6살 뺄셈 블록 교구(S3) + 물건(obj) 충전(4->10)
      await openPlayWithMeta(t, 1280, 800, {
        v: 2, cur: 0, snd: 0, name: '', seen: { quiz: 1, persist: 1 }, mis: {}, fun: {},
        edu: {
          v: 2, cur: 'sprout', rail: 19, obj: 4,
          kids: {
            sprout: { lv: 'S3', ok: 0, miss: 0, recent: [], pos: [] },
            tree: { lv: 'T4', ok: 0, miss: 0, recent: [], pos: [] }
          }
        }
      });

      await tapSel(t, '.hud-b[aria-label="quiz obj"]');
      await sleep(450);
      await tapSel(t, '.tq-card[data-tier="mid"]');
      await sleep(250);
      const probS3 = await readQuizProb(t);
      const blkSubOk = probS3 && probS3.op === '-' && probS3.blksA === (probS3.a - probS3.b) && probS3.blksOut === probS3.b;
      const okSubIdx = probS3.choices.find(c => c.val === probS3.ans).idx;
      await tapSel(t, `.tq-choice[data-i="${okSubIdx}"]`);
      await sleep(1300);
      const afterObjWin = await t.eval(`({
        isOpen: TrainQuizUi.isOpen(),
        obj: TrainPlay.game.getBudget().obj,
        hudObj: document.querySelector('.hud-c-obj .hud-cnum').textContent
      })`);
      rec('6살 뺄셈 원목 블록(점선 빠짐) 교구 & 물건(obj) 충전(4->10 상한 적용)',
        blkSubOk && !afterObjWin.isOpen && afterObjWin.obj === 10 && afterObjWin.hudObj === '10',
        JSON.stringify({ probS3: { a: probS3.a, b: probS3.b, blksA: probS3.blksA, blksOut: probS3.blksOut }, afterObjWin }));

      // 1-3. 초기 pic='none'에서 2회 오답 시 시각 힌트 강제 노출 (6살 S4 hard & 8살 T4 hard 곱셈 화물 묶음)
      await openPlayWithMeta(t, 1280, 800, {
        v: 2, cur: 0, snd: 0, name: '', seen: { quiz: 1, persist: 1 }, mis: {}, fun: {},
        edu: {
          v: 2, cur: 'sprout', rail: 10, obj: 10,
          kids: {
            sprout: { lv: 'S4', ok: 0, miss: 0, recent: [], pos: [] },
            tree: { lv: 'T4', ok: 0, miss: 0, recent: [], pos: [] }
          }
        }
      });

      // 6살 S4 hard (pic === 'none')
      await tapSel(t, '.hud-b[aria-label="quiz rail"]');
      await sleep(450);
      await tapSel(t, '.tq-card[data-tier="hard"]');
      await sleep(250);
      const s4Init = await readQuizProb(t);
      const s4Wrongs = s4Init.choices.filter(c => c.val !== s4Init.ans).map(c => c.idx);
      await tapSel(t, `.tq-choice[data-i="${s4Wrongs[0]}"]`);
      await sleep(180);
      const s4Miss1 = await readQuizProb(t);
      await tapSel(t, `.tq-choice[data-i="${s4Wrongs[1]}"]`);
      await sleep(180);
      const s4Miss2 = await readQuizProb(t);
      const s4Forced = s4Init.blks === 0 && s4Miss1.blks === 0 && s4Miss2.blks > 0 && s4Miss2.choices.some(c => c.glow);
      rec('6살 S4(pic=none): 1오답 무힌트·흐려짐 -> 2오답 시각 블록 힌트 강제 자동 노출',
        s4Forced,
        JSON.stringify({ op: s4Init.op, initBlks: s4Init.blks, m1Blks: s4Miss1.blks, m2Blks: s4Miss2.blks }));
      await sleep(1650); // reissue 대기 후 뒤로가기
      await tapSel(t, '.tq-btn[data-act="back"]');
      await sleep(250);

      // 8살 탭(.tq-kid)으로 전환 -> T4 hard (곱셈, pic === 'none')
      await tapSel(t, '.tq-btn[data-act="kid"]');
      await sleep(250);
      await tapSel(t, '.tq-card[data-tier="hard"]');
      await sleep(250);
      const t4Init = await readQuizProb(t);
      const t4Wrongs = t4Init.choices.filter(c => c.val !== t4Init.ans).map(c => c.idx);
      await tapSel(t, `.tq-choice[data-i="${t4Wrongs[0]}"]`);
      await sleep(180);
      const t4Miss1 = await readQuizProb(t);
      await tapSel(t, `.tq-choice[data-i="${t4Wrongs[1]}"]`);
      await sleep(250);
      const t4Miss2 = await readQuizProb(t);
      const expectCrates = Math.min(t4Init.b, 9);
      const t4Forced = t4Init.op === 'x' && t4Init.crates === 0 && t4Miss1.crates === 0 &&
        t4Miss2.crates === expectCrates && t4Miss2.dots === t4Init.a * expectCrates;

      // 대표 스크린샷 1장: 보급상자 8살 곱셈 화물 묶음 시각 힌트 강제 노출 화면
      shots.push(await shot(t, 'v12-quiz-hint.png'));

      await sleep(1650);
      const reissued = await readQuizProb(t);
      const noPenalty = (await t.eval(`TrainPlay.game.getBudget().rail`)) === 10;
      rec('8살 T4 곱셈(pic=none): 1오답 무힌트 -> 2오답 화물 묶음(b상자×a점) 강제 노출 & 새 문제 재출제',
        t4Forced && reissued && reissued.choices.every(c => !c.wrong) && noPenalty && t.errors.length === 0,
        JSON.stringify({ a: t4Init.a, b: t4Init.b, initCrates: t4Init.crates, m1Crates: t4Miss1.crates, m2Crates: t4Miss2.crates, m2Dots: t4Miss2.dots, noPenalty }));

      await tapSel(t, '.tq-x');
      await sleep(250);
    } finally {
      await t.close();
    }
  }

  // =========================================================================
  // 2. 기차 학교(튜토리얼 노선도) E2E
  //    - 6/8살 탭 전환, 4챕터·12역 ordered 순서, .ms-next 강조, 자유놀이 전환
  //    - 미션 #1 스마트 1탭 -> 자동출발 -> 5초 내 클리어
  //    - 미션 #8 음악선로(mu) 노출·배치
  //    - 미션 #111·#112 주행 중 hintSwitch 안내
  //    - 기존 별 저장 & save-v1.json 하위 호환
  // =========================================================================
  {
    const t = await br.newTab();
    try {
      const v1Json = fs.readFileSync(path.join(ROOT, 'tests', 'save-v1.json'), 'utf8');
      await mobile(t, 1280, 800, 1);
      await t.send('Page.navigate', { url: BASE });
      await sleep(1200);
      // 기존 별 저장(1, 5, 101, 111) + save-v1.json 주입
      await t.eval(`(() => {
        localStorage.clear();
        localStorage.setItem('tg.w.0', ${JSON.stringify(v1Json)});
        localStorage.setItem('tg.meta', JSON.stringify({
          v: 1, cur: 0, snd: 0, name: '', seen: { quiz: 1, persist: 1 },
          mis: { 1: 3, 5: 2, 101: 1, 111: 2 },
          edu: { v: 1, cur: 'sprout', sprout: { lv: 1, ok: 0, no: 0 }, tree: { lv: 1, ok: 0, no: 0 }, rail: 20, obj: 6 }
        }));
      })()`);
      await t.send('Page.reload');
      await sleep(1300);

      // 기차 학교 노선도 열기
      await tapSel(t, '.hm-round');
      await sleep(450);

      const school6 = await t.eval(`(() => {
        var cards = document.querySelectorAll('.ms-list .ms-card');
        var chaps = Array.prototype.map.call(document.querySelectorAll('.ms-list .ms-chap'), function (e) { return Number(e.textContent); });
        var nums = Array.prototype.map.call(cards, function (c) { return Number(c.querySelector('.ms-num').textContent); });
        var stars = Array.prototype.map.call(cards, function (c) {
          return Array.prototype.filter.call(c.querySelectorAll('.ms-stars .ms-star path'), function (p) {
            return (p.getAttribute('fill') || '').toLowerCase() === '#fdd835';
          }).length;
        });
        var nextIdx = Array.prototype.findIndex.call(cards, function (c) { return c.classList.contains('ms-next'); });
        return {
          count: cards.length, chaps: chaps, nums: nums, stars: stars, nextIdx: nextIdx,
          sum: document.querySelector('.ms-sum-txt') ? document.querySelector('.ms-sum-txt').textContent : '',
          ordIds: TrainMissions.ordered(6).map(function (m) { return m.id; })
        };
      })()`);

      // 대표 스크린샷 2장: 기차 학교 6살 노선도 화면 (4챕터 12역, 별 유지, .ms-next 강조)
      shots.push(await shot(t, 'v12-school-map.png'));

      // 6살에서 card #6 (order 6 -> id 5)과 card #5 (order 5 -> id 6)가 ordered 순서인지 확인
      const sixCompatOk = school6.count === 12 &&
        JSON.stringify(school6.chaps) === '[1,2,3,4]' &&
        JSON.stringify(school6.nums) === '[1,2,3,4,5,6,7,8,9,10,11,12]' &&
        school6.stars[0] === 3 && school6.stars[5] === 2 &&
        school6.nextIdx === 1 && school6.sum === '5/36' &&
        JSON.stringify(school6.ordIds) === '[1,2,3,4,6,5,7,8,9,10,11,12]';
      rec('6살 기차 학교: 4챕터·12역 ordered 순서 · 기존 별 유지(1:3★, 5:2★) · 첫 미완료 역(#2) .ms-next 강조',
        sixCompatOk, JSON.stringify(school6));

      // 8살 탭 전환 확인
      await tapSel(t, '.ms-tabs .ms-tab:nth-child(2)');
      await sleep(300);
      const school8 = await t.eval(`(() => {
        var list = document.querySelector('.ms-list');
        var cards = list.querySelectorAll('.ms-card8');
        var chaps = Array.prototype.map.call(list.querySelectorAll('.ms-chap'), function (e) { return Number(e.textContent); });
        var stars = Array.prototype.map.call(cards, function (c) {
          return Array.prototype.filter.call(c.querySelectorAll('.ms-stars .ms-star path'), function (p) {
            return (p.getAttribute('fill') || '').toLowerCase() === '#fdd835';
          }).length;
        });
        var nextIdx = Array.prototype.findIndex.call(cards, function (c) { return c.classList.contains('ms-next'); });
        return {
          is8: list.classList.contains('ms-list8'),
          count: cards.length, chaps: chaps, stars: stars, nextIdx: nextIdx,
          sum: list.querySelector('.ms-sum-txt') ? list.querySelector('.ms-sum-txt').textContent : ''
        };
      })()`);
      rec('8살 기차 학교 탭 전환: 4챕터·12역 · 기존 별 유지(101:1★, 111:2★) · 첫 미완료(#2) .ms-next 강조',
        school8.is8 && school8.count === 12 && JSON.stringify(school8.chaps) === '[1,2,3,4]' &&
        school8.stars[0] === 1 && school8.stars[10] === 2 && school8.nextIdx === 1 && school8.sum === '3/36',
        JSON.stringify(school8));

      // 자유 놀이 바로가기 전환 & save-v1.json 호환 확인
      await tapSel(t, '.ms-free');
      await sleep(500);
      const backHome = await t.eval(`!TrainMissionUi.isOpen() && !document.querySelector('.hm-root').hidden`);
      await tapSel(t, '.hm-green');
      await sleep(900);
      const v1PlayOk = await t.eval(`(() => {
        var p69 = TrainPlay.game.get(69, 64);
        var p59 = TrainPlay.game.get(59, 62);
        return { p69: p69 && p69.t, p59: p59 && p59.t, st: TrainPlay.game.stations().length };
      })()`);
      rec('자유 놀이 바로가기 전환 & save-v1.json 구형식(Y->직선) 호환 열기',
        backHome && v1PlayOk.p69 === 'straight' && v1PlayOk.p59 === 'curve' && v1PlayOk.st === 1,
        JSON.stringify({ backHome, v1PlayOk }));

      // 홈 -> 기차 학교(6살 탭) -> 미션 #1 진입 -> 스마트 1탭 -> 자동 출발 -> 5초 내 클리어
      await tapSel(t, '.hud-b[aria-label="workMenu"]');
      await sleep(200);
      await tapSel(t, '.hud-b[aria-label="home"]');
      await sleep(500);
      await tapSel(t, '.hm-round');
      await sleep(400);
      await tapSel(t, '.ms-tabs .ms-tab:nth-child(1)');
      await sleep(300);
      await tapSel(t, '.ms-grid .ms-card:nth-child(1)');
      await sleep(700);

      const m1Init = await t.eval(`TrainPlay.mission && TrainPlay.mission.m.id`);
      const t0 = Date.now();
      await tap(t, await cellPx(t, 3, 1));
      await sleep(100);
      await tap(t, await cellPx(t, 4, 1));
      const m1Cleared = await waitFor(t, `TrainPlay.mission && TrainPlay.mission.cleared && !!document.querySelector('.ms-clear')`, 5000, 100);
      const elapsed = Date.now() - t0;
      const m1Stars = await t.eval(`Array.prototype.filter.call(document.querySelectorAll('.ms-clear .ms-bigstars .ms-star path'), function (p) { return (p.getAttribute('fill') || '').toLowerCase() === '#fdd835'; }).length`);
      rec('미션 #1 스마트 1탭 연결 -> 자동 출발 -> 5초 내 첫 성공 클리어(별 3개)',
        m1Init === 1 && m1Cleared && elapsed <= 5000 && m1Stars === 3,
        `id=${m1Init} cleared=${m1Cleared} elapsed=${elapsed}ms stars=${m1Stars}`);

      // 클리어 버튼이 콘페티 후(2.5s) 노출되면 목록으로 복귀
      await sleep(2600);
      await tapSel(t, '.ms-tolist');
      await sleep(400);

      // 기차 학교 5번째 카드 -> 미션 #6(역 세우기, order=5) 진입 및 레일 버튼 숨김 확인
      await tapSel(t, '.ms-grid .ms-card:nth-child(5)');
      await sleep(600);
      const m6Compat = await t.eval(`(() => {
        var r = document.querySelector('.hud-b[aria-label="railGroup"]');
        return {
          id: TrainPlay.mission && TrainPlay.mission.m.id,
          railGone: !r || getComputedStyle(r).display === 'none'
        };
      })()`);
      rec('기차 학교 5번째 역(order=5) -> 미션 #6(역 세우기) 진입 및 레일 버튼 숨김 정상',
        m6Compat.id === 6 && m6Compat.railGone, JSON.stringify(m6Compat));
      await tapSel(t, '.hud-b[aria-label="mode"]');
      await sleep(400);

      // 미션 #8 진입 -> 음악 선로(mu) 도구 노출·배치
      await tapSel(t, '.ms-grid .ms-card:nth-child(8)');
      await sleep(700);
      const m8ToolVis = await t.eval(`(() => {
        var b = document.querySelector('.hud-b[aria-label="specialGroup"]');
        return !!b && getComputedStyle(b).display !== 'none';
      })()`);
      await tapSel(t, '.hud-b[aria-label="specialGroup"]');
      await sleep(200);
      if (await t.eval(`!document.querySelector('.hud-pop-closed .hud-b[aria-label="piece mu"]') && !!document.querySelector('.hud-pop:not(.hud-pop-closed) .hud-b[aria-label="piece mu"]')`)) {
        await tapSel(t, '.hud-b[aria-label="piece mu"]');
        await sleep(150);
      }
      await tap(t, await cellPx(t, 2, 3));
      await sleep(200);
      const m8Placed = await t.eval(`(() => { var p = TrainPlay.game.get(2, 3); return p ? p.t : null; })()`);
      rec('미션 #8 음악 선로(mu) 도구 노출 및 배치 정상',
        m8ToolVis && m8Placed === 'mu',
        `m8ToolVis=${m8ToolVis} placed=${m8Placed}`);

      // 미션 #111·#112 주행 중 hintSwitch 안내 검증
      await tapSel(t, '.hud-b[aria-label="mode"]');
      await sleep(400);
      await tapSel(t, '.ms-tabs .ms-tab:nth-child(2)');
      await sleep(300);
      await tapSel(t, '.ms-grid .ms-card:nth-child(11)'); // #111
      await sleep(700);
      // #111 정답 칸 배치(2,2를 마지막에 두어 자동 출발 직후 조기 힌트 0 확인)
      for (const [cx, cy] of [[4, 0], [5, 0], [4, 2], [7, 2], [7, 4], [2, 2]]) {
        await tap(t, await cellPx(t, cx, cy));
        await sleep(90);
      }
      await sleep(250);
      // goal[1] 도달 전 전구 톡 -> 분기 손가락(.pl-tap) 조기 노출 0건 확인
      await tapSel(t, '.ms-bulb');
      await sleep(180);
      const m111Early = await t.eval(`({
        running: TrainPlay.game.running,
        goals: TrainPlay.mission.run.goals.slice(),
        tapMarks: document.querySelectorAll('.pl-mark.pl-tap').length
      })`);
      // goal[1] 도달 대기 후 전구 톡 -> 분기 (6,2)에 .pl-tap 노출 확인
      const m111Goal1 = await waitFor(t, `TrainPlay.mission && TrainPlay.mission.run.goals[1] === true`, 12000, 120);
      await tapSel(t, '.ms-bulb');
      await sleep(200);
      const m111AfterG1 = await t.eval(`({
        goal1: TrainPlay.mission.run.goals[1],
        tapMarks: document.querySelectorAll('.pl-mark.pl-tap').length,
        swHint: TrainMissions.hintSwitch(TrainPlay.mission.m, TrainPlay.game, TrainPlay.mission.run)
      })`);
      rec('미션 #111 주행 중 hintSwitch: 목표 전 조기 힌트 0건 -> goal[1] 후 (6,2) 손가락 안내',
        m111Early.running && !m111Early.goals[1] && m111Early.tapMarks === 0 &&
        m111Goal1 && m111AfterG1.tapMarks >= 1 && m111AfterG1.swHint && m111AfterG1.swHint.x === 6 && m111AfterG1.swHint.y === 2,
        JSON.stringify({ m111Early, m111AfterG1 }));

      // #112 진입 -> 조기 힌트 0건 -> goal[2](loop) 후 (5,1) 손가락 안내
      await tapSel(t, '.hud-b[aria-label="mode"]');
      await sleep(400);
      await tapSel(t, '.ms-tabs .ms-tab:nth-child(2)');
      await sleep(300);
      await tapSel(t, '.ms-grid .ms-card:nth-child(12)'); // #112
      await sleep(700);
      // turn(1,4) 2번 회전(c2->c0) + 나머지 배치(6,1을 마지막으로)
      await tap(t, await cellPx(t, 1, 4));
      await sleep(90);
      await tap(t, await cellPx(t, 1, 4));
      await sleep(90);
      for (const [cx, cy] of [[8, 2], [8, 1], [8, 4], [5, 4], [5, 2], [6, 1]]) {
        await tap(t, await cellPx(t, cx, cy));
        await sleep(90);
      }
      await sleep(250);
      await tapSel(t, '.ms-bulb');
      await sleep(180);
      const m112Early = await t.eval(`({
        running: TrainPlay.game.running,
        goal2: TrainPlay.mission.run.goals[2],
        tapMarks: document.querySelectorAll('.pl-mark.pl-tap').length
      })`);
      const m112Goal2 = await waitFor(t, `TrainPlay.mission && TrainPlay.mission.run.goals[2] === true`, 20000, 150);
      await tapSel(t, '.ms-bulb');
      await sleep(200);
      const m112AfterG2 = await t.eval(`({
        goal2: TrainPlay.mission.run.goals[2],
        tapMarks: document.querySelectorAll('.pl-mark.pl-tap').length,
        swHint: TrainMissions.hintSwitch(TrainPlay.mission.m, TrainPlay.game, TrainPlay.mission.run)
      })`);
      rec('미션 #112 주행 중 hintSwitch: loop 전 조기 힌트 0건 -> loop 후 (5,1) 손가락 안내 & 콘솔 에러 0건',
        m112Early.running && !m112Early.goal2 && m112Early.tapMarks === 0 &&
        m112Goal2 && m112AfterG2.tapMarks >= 1 && m112AfterG2.swHint && m112AfterG2.swHint.x === 5 && m112AfterG2.swHint.y === 1 &&
        t.errors.length === 0,
        JSON.stringify({ m112Early, m112AfterG2, errors: t.errors }));
    } finally {
      await t.close();
    }
  }

  // =========================================================================
  // 3. 12종 해상도 레이아웃 검증:
  //    - 보급상자 퀴즈 창 (카드 선택 + 시각 힌트 펼쳐진 상태 포함)
  //    - 기차 학교 노선도 창 (6살 + 8살)
  //    - 잘림 0 · 겹침 0 · 버튼 >=44px · 스크롤 오버플로 0 · 콘솔 에러 0
  // =========================================================================
  for (const c of CASES) {
    const tag = `${c.w}x${c.h}`;
    const t = await br.newTab();
    try {
      await openPlayWithMeta(t, c.w, c.h, {
        v: 2, cur: 0, snd: 0, name: '', seen: { quiz: 1, persist: 1 }, mis: {}, fun: {},
        edu: {
          v: 2, cur: 'tree', rail: 10, obj: 4,
          kids: {
            sprout: { lv: 'S1', ok: 0, miss: 0, recent: [], pos: [] },
            tree: { lv: 'T4', ok: 0, miss: 0, recent: [], pos: [] }
          }
        }
      });

      // 3-1. 보급상자 퀴즈 카드 선택 + 시각 힌트(8살 T4 곱셈 화물 상자) 펼침 상태 레이아웃 검증
      await tapSel(t, '.hud-b[aria-label="quiz rail"]');
      await sleep(450);
      const qCardsAudit = JSON.parse(await t.eval(AUDIT_QUIZ_JS));
      await tapSel(t, '.tq-card[data-tier="hard"]');
      await sleep(250);
      const qInfo = await readQuizProb(t);
      const qWrongs = qInfo.choices.filter(x => x.val !== qInfo.ans).map(x => x.idx);
      await tapSel(t, `.tq-choice[data-i="${qWrongs[0]}"]`);
      await sleep(160);
      await tapSel(t, `.tq-choice[data-i="${qWrongs[1]}"]`);
      await sleep(520);
      const qHintAudit = JSON.parse(await t.eval(AUDIT_QUIZ_JS));

      const quizOk = !qCardsAudit.missing && !qCardsAudit.panelClipped && qCardsAudit.sx <= 0 && qCardsAudit.sy <= 0 &&
        qCardsAudit.clipped.length === 0 && qCardsAudit.internalClip.length === 0 &&
        qCardsAudit.small.length === 0 && qCardsAudit.overlap.length === 0 &&
        !qHintAudit.missing && !qHintAudit.panelClipped && !qHintAudit.probOverflow &&
        qHintAudit.sx <= 0 && qHintAudit.sy <= 0 &&
        qHintAudit.clipped.length === 0 && qHintAudit.internalClip.length === 0 &&
        qHintAudit.small.length === 0 && qHintAudit.overlap.length === 0 && qHintAudit.crates > 0;
      rec(`${tag} 보급상자 퀴즈(카드+시각 힌트 펼침): 잘림 0 · 겹침 0 · 버튼>=44px`,
        quizOk,
        `cards=${JSON.stringify(qCardsAudit)} hint=${JSON.stringify(qHintAudit)}`);

      await tapSel(t, '.tq-x');
      await sleep(250);

      // 3-2. 기차 학교 노선도(6살 & 8살) 레이아웃 검증
      await tapSel(t, '.hud-b[aria-label="workMenu"]');
      await sleep(200);
      await tapSel(t, '.hud-b[aria-label="home"]');
      await sleep(450);
      await tapSel(t, '.hm-round');
      await sleep(450);
      const ms6Audit = JSON.parse(await t.eval(AUDIT_SCHOOL_JS));
      await tapSel(t, '.ms-tabs .ms-tab:nth-child(2)');
      await sleep(300);
      const ms8Audit = JSON.parse(await t.eval(AUDIT_SCHOOL_JS));

      const schoolOk = !ms6Audit.missing && !ms6Audit.rootClipped && ms6Audit.sx <= 0 && ms6Audit.sy <= 0 &&
        ms6Audit.clipped.length === 0 && ms6Audit.small.length === 0 && ms6Audit.overlap.length === 0 &&
        ms6Audit.cards === 12 && ms6Audit.nextCount === 1 &&
        !ms8Audit.missing && !ms8Audit.rootClipped && ms8Audit.sx <= 0 && ms8Audit.sy <= 0 &&
        ms8Audit.clipped.length === 0 && ms8Audit.small.length === 0 && ms8Audit.overlap.length === 0 &&
        ms8Audit.cards === 12 && ms8Audit.nextCount === 1;
      rec(`${tag} 기차 학교 노선도(6/8살): 잘림 0 · 겹침 0 · 버튼>=44px`,
        schoolOk,
        `ms6=${JSON.stringify(ms6Audit)} ms8=${JSON.stringify(ms8Audit)}`);

      rec(`${tag} 콘솔 에러 0건`, t.errors.length === 0, JSON.stringify(t.errors));
    } catch (e) {
      rec(`${tag} 12해상도 시험 예외`, false, e.message);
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
console.log('스크린샷(' + shots.length + '장): ' + shots.join(', '));
process.exit(fails ? 1 : 0);
