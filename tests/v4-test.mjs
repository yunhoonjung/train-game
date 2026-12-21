// v4 실행 시험(2~6): 크기별 열림, 개수, 문제 창, 손님, 오프라인, 이전 저장. 사용법: node tests/v4-test.mjs [출력폴더]
import * as H from './_v4-head.mjs';
const { ROOT, OUT, sleep, rec, results, tmpProfile, rmrf, makeServer, launch, tdo, mobile, drag, tap, HUD, centerOf, tapHud, cellPx, SNAP, cnt, has, openPlay } = H;
import fs from 'node:fs'; import path from 'node:path';
const PORT = 8800 + Math.floor(Math.random() * 300), BASE = `http://localhost:${PORT}/train-game/`;
const srv = await makeServer(PORT, { root: ROOT });
const prof = tmpProfile('v4'); const br = await launch(prof);
const safe = async (n, fn) => { try { await fn(); } catch (e) { rec(n, false, '시험 오류 ' + e.message.slice(0, 250)); } };
const bud = async t => JSON.parse(await t.eval(`JSON.stringify(TrainPlay.game.getBudget())`));
const meta = async t => JSON.parse(await t.eval(`localStorage.getItem('tg.meta')`) || 'null');
const P = (t, x, y) => cellPx(t, x, y);
const CELL = k => `.hud-cell[aria-label="quiz ${k}"]`;
const fitView = async t => { await t.eval(`TrainPlay.view.goTo(66,57,200,40)`); await sleep(900); };
const row = async (t, y, x0, x1) => drag(t, [await P(t, x0, y), await P(t, x1, y)], { step: 8, gap: 10 });
const open = async (t, w, h, url = BASE) => { await openPlay(t, url, w, h); };
const qOpen = t => t.eval(`document.querySelector('.tq').className.indexOf('tq-on')>=0`);
const cellTap = async (t, k) => tap(t, await centerOf(t, CELL(k)));
// 문제 창 안: 지금 문제의 답을 계산
const answerOf = t => t.eval(`(()=>{var e=document.querySelector('.tq-q .tq-expr');var n=[...e.querySelectorAll(':scope > .tq-col > span')].map(s=>Number(s.textContent));var op=e.querySelector(':scope > .tq-sym').textContent;return op==='+'?n[0]+n[1]:op==='-'?n[0]-n[1]:n[0]*n[1]})()`);
const choices = t => t.eval(`[...document.querySelectorAll('.tq-choice')].map(e=>Number(e.textContent))`);
const tapSel = async (t, sel, i = 0) => { const c = await t.eval(`(()=>{var e=document.querySelectorAll(${JSON.stringify(sel)})[${i}];if(!e)return null;var r=e.getBoundingClientRect();return {x:r.left+r.width/2,y:r.top+r.height/2}})()`); if (!c) throw new Error('없음 ' + sel); await tap(t, c, 60); };
const pickAns = async (t, right) => { const a = await answerOf(t), ch = await choices(t); const i = right ? ch.indexOf(a) : ch.findIndex(v => v !== a); await tapSel(t, '.tq-choice', i); return a; };
const reopen = async t => { await t.send("Page.reload"); for (let i=0;i<30;i++){ await sleep(300); if (await t.eval(`!!document.querySelector(".hm-green")`)) break; } await sleep(400); await tap(t, await centerOf(t, ".hm-green")); for (let i=0;i<20;i++){ await sleep(200); if (await t.eval(`typeof TrainPlay!=="undefined"&&!!TrainPlay.game&&TrainPlay.game.getBudget()!==undefined`).catch(()=>false)) break; } await sleep(300); };
const shot = (t, f) => t.shot(f);

try {
  /* 2. 크기별 */
  for (const [w, h] of [[1280, 800], [800, 360], [700, 280]]) await safe(`2 ${w}x${h}`, async () => {
    const t = await br.newTab(); await t.eval('1'); await open(t, w, h);
    const info = await t.eval(`JSON.stringify({b:TrainPlay.game.getBudget(),cells:[...document.querySelectorAll('.hud-cell')].map(e=>{var r=e.getBoundingClientRect();return {txt:e.textContent,d:e.style.display,in:r.left>=0&&r.top>=0&&r.right<=innerWidth&&r.bottom<=innerHeight}}),sx:document.documentElement.scrollWidth>innerWidth})`);
    const o = JSON.parse(info); const ok = o.b.rail === 20 && o.cells.length === 2 && o.cells.every(c => c.d !== 'none' && c.in) && o.cells.some(c => /20/.test(c.txt)) && !o.sx && t.errors.length === 0;
    rec(`2 ${w}x${h} 첫 화면->놀기->개수 20 보임, 오류 0`, ok, info + ' 오류=' + JSON.stringify(t.errors));
    if (w === 700) await shot(t, 'v4-play-700x280.png');
    await t.close();
  });

  /* 3. 개수 */
  const t = await br.newTab(); await t.eval('1'); await open(t, 1280, 800);
  await sleep(3000); await t.eval(`localStorage.clear()`); await reopen(t);
  await fitView(t); await sleep(200);
  const fixedCells = (await t.eval(SNAP)).split(' ');
  const n0 = fixedCells.length;
  await t.eval(`(()=>{window.__g=[];var c=document.querySelector('${CELL('rail')} .hud-cglow');new MutationObserver(function(){if(c.classList.contains('hud-glowing')){window.__g.push(document.querySelector('${CELL('rail')}').textContent)}}).observe(c,{attributes:true,attributeFilter:['class']})})()`);
  await safe('3 선 20칸', async () => {
    await row(t, 55, 58, 78); await sleep(300);
    const n1 = await cnt(t), b = await bud(t);
    rec('3 20칸 그으면 0, 더 안 그어짐', b.rail === 0 && n1 - n0 === 20, `rail=${b.rail} 늘어난 칸=${n1 - n0}`);
    await row(t, 56, 58, 70); await sleep(300);
    rec('3 0개에서 더 긋기 무시', await cnt(t) === n1 && (await bud(t)).rail === 0, `칸 ${n1}->${await cnt(t)}`);
  });
  await safe('3 되돌리기', async () => {
    await tapHud(t, 'undo'); await sleep(300);
    const b = await bud(t), n = await cnt(t);
    rec('3 되돌리기로 개수 반환(긋기 한 번 되돌림)', b.rail === 20 && n === n0, `rail=${b.rail} 칸=${n}(기대 ${n0})`);
  });
  await safe('3 번쩍임', async () => {
    await row(t, 55, 58, 72); await sleep(300);     // 15칸 -> 남은 5
    const b1 = await bud(t); const g1 = await t.eval('window.__g.slice()');
    await row(t, 57, 58, 60); await sleep(400);     // 3칸 -> 남은 2
    const g2 = await t.eval('window.__g.slice()'); const b2 = await bud(t);
    const low = await t.eval(`document.querySelector('${CELL('rail')}').classList.contains('hud-low')`);
    rec('3 남은 5개 이하부터 번쩍임(그 전엔 없음)', b1.rail === 5 && g1.length >= 1 && g1[0].indexOf('5') >= 0 && g2.length > g1.length && low, `남은 ${b1.rail}->${b2.rail} 번쩍임 시점 표시=${JSON.stringify(g2)} low=${low}`);
    await row(t, 58, 58, 68); await sleep(300);
    rec('3 0개 도달', (await bud(t)).rail === 0, JSON.stringify(await bud(t)));
  });
  await safe('3 지우기', async () => {
    // 사용자 칸: (50,50) 처음 판 칸: fixedCells 중 직선 하나
    const fx = fixedCells.map(s => s.split(/[,:]/)).find(a => Number(a[1]) === 62) || fixedCells.map(s => s.split(/[,:]/))[3]; 
    await tapHud(t, 'erase'); await sleep(200);
    await tap(t, await P(t, Number(fx[0]), Number(fx[1]))); await sleep(300);
    const gone = !has(await t.eval(SNAP), fx[0], fx[1]); const b1 = (await bud(t)).rail;
    await tap(t, await P(t, 60, 55)); await sleep(300);
    const b2 = (await bud(t)).rail; const gone2 = !has(await t.eval(SNAP), 60, 55);
    rec('3 지우기: 처음 판 칸은 안 돌려받고 사용자 칸은 +1', gone && b1 === 0 && gone2 && b2 === 1, `처음칸(${fx[0]},${fx[1]}) 지워짐=${gone} rail ${b1}; 사용자칸 지워짐=${gone2} rail ${b2}`);
    await tapHud(t, 'draw').catch(() => {});
  });
  await safe('3 저장 후 새로고침', async () => {
    await sleep(2500);
    const sv = await t.eval(`localStorage.getItem('tg.meta')`); const m = JSON.parse(sv);
    await reopen(t);
    const b = await bud(t);
    rec('3 저장 후 새로고침: 개수 유지(meta.edu)', b.rail === 1 && m.edu && m.edu.rail === 1, `reload rail=${b.rail} meta.edu.rail=${m.edu && m.edu.rail}`);
    await fitView(t); await sleep(200);
    const s0 = (await t.eval(SNAP)).split(' ');
    const fix = s0.map(s => s.split(/[,:]/)).find(a => Number(a[1]) >= 60 && Number(a[1]) <= 68);
    await tapHud(t, 'erase'); await sleep(200);
    await tap(t, await P(t, Number(fix[0]), Number(fix[1]))); await sleep(300);
    const r1 = (await bud(t)).rail;
    await tap(t, await P(t, 61, 55)); await sleep(300);
    const r2 = (await bud(t)).rail;
    rec('3 새로고침 뒤 fixed 유지(처음 칸 +0, 사용자 칸 +1)', r1 === 1 && r2 === 2, `처음칸 지운 뒤=${r1} 사용자칸 지운 뒤=${r2}`);
    await tapHud(t, 'draw').catch(() => {});
    // 0개로 만들고 표시 누르기
    await row(t, 54, 58, 76); await sleep(300);
    const b0 = (await bud(t)).rail;
    await cellTap(t, 'rail'); await sleep(900);
    rec('3 0개에서 표시 누르면 문제 창', b0 === 0 && await qOpen(t), `rail=${b0} 창=${await qOpen(t)}`);
  });

  /* 4. 문제 창 */
  await safe('4 문제 창', async () => {
    const pre = await t.eval(`document.querySelectorAll('.tq-card').length`);
    // 손가락 안내(처음에만)
    let fing = false; for (let i = 0; i < 40 && !fing; i++) { fing = await t.eval(`document.querySelector('.tq-finger').className.indexOf('tq-on')>=0`); if (!fing) await sleep(200); }
    const seenA = (await meta(t)).seen;
    rec('4 카드 3장', pre === 3, `카드=${pre}`);
    // 창이 열린 동안 판 입력 무시
    const nA = await cnt(t); await row(t, 53, 58, 70); const nB = await cnt(t);
    rec('4 창이 열린 동안 판 입력 무시', nA === nB, `칸 ${nA}->${nB}`);
    await sleep(600);
    await tapSel(t, '.tq-card', 0); await sleep(700);
    // 오답 1
    const q1 = await t.eval(`document.querySelector('.tq-q .tq-expr').textContent`);
    await pickAns(t, false); await sleep(500);
    const wrong1 = await t.eval(`document.querySelectorAll('.tq-choice.tq-off').length`), still = await qOpen(t);
    rec('4 오답 1번: 흐림, 창 유지', wrong1 === 1 && still, `흐린 보기=${wrong1}`);
    // 오답 2 -> 새 문제
    const ch = await choices(t), a = await answerOf(t);
    const offs = await t.eval(`[...document.querySelectorAll('.tq-choice')].map(e=>e.className.indexOf('tq-off')>=0)`);
    const i2 = ch.findIndex((v, i) => v !== a && !offs[i]); await tapSel(t, '.tq-choice', i2); await sleep(3500);
    const q2 = await t.eval(`document.querySelector('.tq-q .tq-expr')?document.querySelector('.tq-q .tq-expr').textContent:'(질문 아님)'`);
    const offs2 = await t.eval(`document.querySelectorAll('.tq-choice.tq-off').length`);
    rec('4 오답 2번: 새 문제(흐림 초기화)', q2 !== q1 && offs2 === 0, `전=${q1} 후=${q2} 흐림=${offs2}`);
    // 정답 +5
    const before = (await bud(t)).rail; await pickAns(t, true); await sleep(2500);
    const after = (await bud(t)).rail, closed = !(await qOpen(t));
    const m = await meta(t);
    rec('4 정답: 쉬움 +5, 창 닫힘, meta.edu 저장', after - before === 5 && closed && m.edu.rail === after, `${before}->${after} 닫힘=${closed} meta.edu.rail=${m.edu.rail}`);
    rec('4 손가락 안내: 처음 나옴, meta.seen.quiz 저장', fing && m.seen.quiz === 1, `안내 나옴=${fing} seen.quiz=${m.seen.quiz}`);
    // 두번째 열기: 안내 없음 + X로 닫기
    await row(t, 54, 58, 76); await sleep(300);   // 다시 0으로 (사용 가능 몫만)
    await cellTap(t, 'rail'); await sleep(900);
    let fing2 = false; for (let i = 0; i < 12; i++) { if (await t.eval(`document.querySelector('.tq-finger').className.indexOf('tq-on')>=0`)) fing2 = true; await sleep(200); }
    await tapSel(t, '.tq-x', 0); await sleep(500);
    rec('4 두 번째 열기: 안내 없음, X로 닫기', !fing2 && !(await qOpen(t)), `안내=${fing2} 열림=${await qOpen(t)}`);
  });
  await safe('4 최대 30', async () => {
    await t.eval(`(()=>{var m=JSON.parse(localStorage.getItem('tg.meta'));m.edu.rail=28;localStorage.setItem('tg.meta',JSON.stringify(m))})()`);
    await reopen(t);
    const b0 = (await bud(t)).rail;
    await cellTap(t, 'rail'); await sleep(900);
    await tapSel(t, '.tq-card', 2); await sleep(700);
    await pickAns(t, true); await sleep(2500);
    const b = await bud(t), m = await meta(t);
    const full = await t.eval(`document.querySelector('${CELL('rail')}').classList.contains('hud-full')`);
    rec('4 최대 30: 넘침 버림, 가득 표시, 저장', b0 === 28 && b.rail === 30 && m.edu.rail === 30 && full, `${b0}->${b.rail} meta=${m.edu.rail} 가득표시=${full}`);
    await cellTap(t, 'rail'); await sleep(600);
    rec('4 가득에서 표시 누르면 문제 창 안 열림', !(await qOpen(t)), `열림=${await qOpen(t)}`);
  });
  await safe('4 레시피 +7/+10', async () => {
    await t.eval(`TrainPlay.game.setBudget({rail:2,obj:6,railMax:30,objMax:10})`); await sleep(500);
    const out = [];
    for (const [ci, exp] of [[1, 7], [2, 10]]) {
      const b0 = (await bud(t)).rail; await cellTap(t, 'rail'); await sleep(900);
      await tapSel(t, '.tq-card', ci); await sleep(700); await pickAns(t, true); await sleep(2500);
      out.push([exp, (await bud(t)).rail - b0]);
    }
    rec('4 보통 +7, 어려움 +10', out.every(([e, g]) => e === g), JSON.stringify(out));
  });
  await t.close();
  await safe('4 700x280', async () => {
    const t2 = await br.newTab(); await t2.eval('1'); await open(t2, 700, 280);
    await t2.eval(`(()=>{var m=JSON.parse(localStorage.getItem('tg.meta')||'{"v":1,"cur":0,"snd":1,"name":"","seen":{},"mis":{},"fun":{}}');m.edu=TrainQuiz.normalize(m.edu);m.edu.rail=5;localStorage.setItem('tg.meta',JSON.stringify(m))})()`);
    await reopen(t2);
    await cellTap(t2, 'rail'); await sleep(900); await tapSel(t2, '.tq-card', 0); await sleep(700);
    const info = await t2.eval(`JSON.stringify({ch:[...document.querySelectorAll('.tq-choice')].map(e=>{var r=e.getBoundingClientRect();return r.left>=0&&r.right<=innerWidth&&r.top>=0&&r.bottom<=innerHeight&&r.width>20}),x:(function(){var r=document.querySelector('.tq-x').getBoundingClientRect();return r.left>=0&&r.right<=innerWidth&&r.top>=0&&r.bottom<=innerHeight})()})`);
    const o = JSON.parse(info);
    rec('4 700x280: 답 3개와 X 보임', o.ch.length === 3 && o.ch.every(Boolean) && o.x, info);
    await shot(t2, 'v4-quiz-700x280.png'); await t2.close();
  });

  /* 5. 손님 */
  await safe('5 손님', async () => {
    const t3 = await br.newTab(); await t3.eval('1'); await open(t3, 1280, 800);
    await t3.eval(`localStorage.clear()`); await reopen(t3);
    await t3.eval(`(()=>{window.__ev=[];var r=TrainPlay.riders,h=r.handle;r.handle=function(ev){var o=h.apply(r,arguments);o.forEach(function(e){window.__ev.push([Math.round(performance.now()/100)/10,e.type])});return o}})()`);
    if (!(await t3.eval('TrainPlay.game.running'))) await tapHud(t3, 'go');
    const log = []; let maxOn = 0, boarded = false, alighted = false, waitSeen = 0;
    for (let i = 0; i < 160; i++) {
      await sleep(250);
      const s = JSON.parse(await t3.eval(`JSON.stringify({on:TrainPlay.riders.onboard(0).length, dump:TrainPlay.riders.dump()})`));
      const w = s.dump.q.reduce((a, q) => a + q.length, 0); waitSeen = Math.max(waitSeen, w); maxOn = Math.max(maxOn, s.on);
      if (s.on > 0) boarded = true;
      const evs = JSON.parse(await t3.eval('JSON.stringify(window.__ev)')).map(e => e[1]); if (evs.includes('board') && evs.includes('alight')) { alighted = true; if (i > 30) break; }
    }
    const ev = await t3.eval('JSON.stringify(window.__ev)'); const types = new Set(JSON.parse(ev).map(e => e[1]));
    rec('5 손님이 타고(board) 다음 역에서 내림(alight)', types.has('board') && types.has('alight') && boarded && alighted, `이벤트=${[...types]} 최대탑승=${maxOn} 대기최대=${waitSeen}`);
    rec('5 콘솔 오류 0', t3.errors.length === 0, JSON.stringify(t3.errors));
    await sleep(500);
    // 대기 손님 저장 유지
    const w0 = JSON.parse(await t3.eval(`JSON.stringify(TrainPlay.riders.dump())`));
    await t3.eval(`TrainPlay.pause()`); await sleep(400);
    await reopen(t3);
    const w1 = JSON.parse(await t3.eval(`JSON.stringify(TrainPlay.riders.dump())`));
    const cnt0 = d => d.q.reduce((a, q) => a + q.length, 0), onN = d => d.on.reduce((a, q) => a + q.length, 0);
    rec('5 저장 후 새로고침: 대기 손님 유지(pause 후)', cnt0(w0) === cnt0(w1) && onN(w0) === onN(w1) && cnt0(w1) >= 0, `대기 ${cnt0(w0)}->${cnt0(w1)} 탑승 ${onN(w0)}->${onN(w1)}`);
    await t3.close();
  });
} catch (e) { rec('시험 실행 오류', false, e.stack); }
await br.kill(); await srv.close().catch(() => {}); rmrf(prof);
const fails = results.filter(r => r.ok === false).length;
console.log(`\n${results.length - fails}/${results.length} 통과, 스크린샷: ${OUT}`);
process.exit(fails ? 1 : 0);
