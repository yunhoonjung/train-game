// 6단계 실행 시험: 미션 목록의 6살/8살 탭, 세 화면 크기에서 잘림, 8살 105번을 실제 앱으로 풀어 별 저장 확인. 사용법: node tests/v6-missions8.mjs
import * as H from './_v4-head.mjs';
const { ROOT, sleep, rec, results, tmpProfile, rmrf, makeServer, launch, mobile, tap, centerOf, cellPx } = H;
const PORT = 9100 + Math.floor(Math.random() * 300), BASE = `http://localhost:${PORT}/train-game/`;
const srv = await makeServer(PORT, { root: ROOT });
const prof = tmpProfile('v6m'); const br = await launch(prof);
const J = async (t, e) => JSON.parse(await t.eval(`JSON.stringify(${e})`));
const waitFor = async (t, expr, ms = 8000) => { for (let i = 0; i < ms / 100; i++) { if (await t.eval(expr).catch(() => false)) return true; await sleep(100); } return false; };
const KIND = ['straight', 'curve', 'station', 'tunnel', 'cross'];
const SIZES = [[400, 780], [700, 280], [1280, 800]];
const openList = async t => {
  await waitFor(t, `!!document.querySelector('.hm-btn[aria-label="미션"]')`);
  await tap(t, await centerOf(t, '.hm-btn[aria-label="미션"]'));
  await waitFor(t, `document.querySelectorAll('.ms-card').length===12`); await sleep(300);
};
// 목록의 모든 카드, 탭, 홈 버튼이 화면 안에 완전히 들어오는가
const inside = t => J(t, `(function(){var W=innerWidth,H=innerHeight,bad=[];document.querySelectorAll('.ms-card,.ms-tab,.ms-home').forEach(function(e){var r=e.getBoundingClientRect();if(r.left<-0.5||r.top<-0.5||r.right>W+0.5||r.bottom>H+0.5)bad.push(e.className+':'+Math.round(r.left)+','+Math.round(r.top)+','+Math.round(r.right)+','+Math.round(r.bottom))});return {bad:bad,W:W,H:H,n:document.querySelectorAll('.ms-card').length}})()`);
try {
  const t = await br.newTab(); await t.eval('1'); await mobile(t, 400, 780, 1);
  await t.send('Page.navigate', { url: BASE }); await waitFor(t, `!!document.querySelector('.hm-green')`); await sleep(800);
  for (const [w, h] of SIZES) {
    await mobile(t, w, h, 1); await t.send('Page.reload'); await waitFor(t, `!!document.querySelector('.hm-green')`); await sleep(800);
    await openList(t);
    for (const age of [6, 8]) {
      await tap(t, await centerOf(t, `.ms-tab:nth-child(${age === 6 ? 1 : 2})`)); await sleep(300);
      const r = await inside(t);
      const nums = await J(t, `[].map.call(document.querySelectorAll('.ms-num'),function(e){return e.textContent}).join(',')`);
      rec(`6 ${w}x${h} ${age}살 목록 안 잘림`, r.bad.length === 0 && r.n === 12 && nums === '1,2,3,4,5,6,7,8,9,10,11,12', JSON.stringify(r.bad) + ' 번호 ' + nums);
      if (w === 400 && age === 8) await t.shot('v6-list8-400x780.png');
    }
  }
  // 8살 105를 실제 앱으로 푼다: 선로를 놓고(game.place), 기차가 달리는 동안 + 분기를 실제 톡
  await mobile(t, 1280, 800, 1); await t.send('Page.reload'); await waitFor(t, `!!document.querySelector('.hm-green')`); await sleep(800);
  await openList(t); await tap(t, await centerOf(t, '.ms-tab:nth-child(2)')); await sleep(300);
  await tap(t, await centerOf(t, '.ms-card:nth-child(5)')); await waitFor(t, `!!TrainPlay.mission`); await sleep(1000);
  const id = await t.eval('TrainPlay.mission.m.id');
  rec('6 8살 목록의 5번 카드 = 미션 105', id === 105, 'id=' + id);
  const m = await J(t, `TrainPlay.mission.m`);
  for (let i = 0; i < m.solution.length; i += 4) { const [x, y, k, r] = m.solution.slice(i, i + 4); await t.eval(`TrainPlay.game.place(${x},${y},'${KIND[k]}',${r})`); }
  await t.eval(`TrainPlay.game.takeEvents && 0`);
  await sleep(500);
  await tap(t, await centerOf(t, '.ms-bulb')); await sleep(400);
  const fg = await J(t, `(function(){var e=document.querySelector('.pl-tap');return e?{n:document.querySelectorAll('.pl-tap').length,w:e.getBoundingClientRect().width}:null})()`);
  rec('6 8살 105 힌트: 분기 칸에 손가락 톡 안내(선로는 다 놓음)', !!fg && fg.n === 1 && fg.w > 20, JSON.stringify(fg));
  await t.shot('v6-mission105-hint.png');
  await sleep(3300);
  rec('6 8살 105 힌트 안내는 3초 뒤 사라짐', (await J(t, `document.querySelectorAll('.pl-tap').length`)) === 0);
  const [px, py] = m.plan[0].tap;
  const g0 = await waitFor(t, `TrainPlay.mission.run.goals[0]===true`, 40000);
  await sleep(m.plan[0].delay * 1000);
  const before = await J(t, `TrainPlay.game.switchAt(${px},${py}).state`);
  for (let k = 0; k < m.plan.length; k++) { await tap(t, await cellPx(t, px, py)); await sleep(300); }   // + 분기는 3상태라 105는 두 번 톡(크로스 → 좌상-우하 → 좌하-우상)
  const cleared = await waitFor(t, `!!document.querySelector('.ms-clear')`, 90000);
  await sleep(300);
  const mis = await J(t, `JSON.parse(localStorage.getItem('tg.meta')).mis`);
  rec('6 8살 105: 첫 목표 뒤 + 분기를 두 번 톡해 클리어, 별 저장(키 105, 6살 키와 별개)', g0 && cleared && mis['105'] >= 1 && !mis['5'], `goal0=${g0} 톡 전 분기=${before} 클리어=${cleared} mis=${JSON.stringify(mis)}`);
  rec('6 콘솔 오류 0', t.errors.length === 0, JSON.stringify(t.errors).slice(0, 400));
  await t.close();
} catch (e) { rec('시험 실행 오류', false, e.stack); }
await br.kill(); await srv.close().catch(() => {}); rmrf(prof);
console.log(`\n${results.filter(r => r.ok).length}/${results.length} 통과`);
process.exit(results.some(r => r.ok === false) ? 1 : 0);
