// v8 6항: 옛 Y 번호(5 6 7) 칸과 분기 상태가 든 저장이 v8에서 오류 없이 열림. 사용법: node tests/v8-legacyy.mjs [출력폴더]
import * as H from './_v4-head.mjs';
const { ROOT, sleep, rec, results, tmpProfile, rmrf, makeServer, launch, mobile, tap, centerOf } = H;
const PORT = 8450 + Math.floor(Math.random() * 100), BASE = `http://localhost:${PORT}/train-game/`;
const srv = await makeServer(PORT, { root: ROOT }); const prof = tmpProfile('v8y'); const br = await launch(prof);
const waitFor = async (t, e, ms = 8000) => { for (let i = 0; i < ms / 100; i++) { if (await t.eval(e).catch(() => false)) return true; await sleep(100); } return false; };
try {
  const t = await br.newTab(); await t.eval('1'); await mobile(t, 1280, 800, 1);
  await t.send('Page.navigate', { url: BASE }); await waitFor(t, `!!document.querySelector('.hm-green')`); await sleep(700);
  await tap(t, await centerOf(t, '.hm-green')); await waitFor(t, `typeof TrainPlay!=='undefined'&&!!TrainPlay.game`); await sleep(900);
  await t.eval(`TrainPlay.game.clear();for(var i=0;i<5;i++)TrainPlay.game.place(60+i,60,'straight',0);TrainPlay.pause()`); await sleep(400);
  const w = JSON.parse(await t.eval(`localStorage.getItem('tg.w.0')`));
  const keys = Object.keys(w); const shape = JSON.stringify(w).slice(0, 300);
  // 옛 Y: 번호 5 6 7(yl yr yt)을 p에 넣고 sw에 상태 1을 준다
  const a = JSON.parse(JSON.stringify(w)); const base = a.p || a.cells; let put = 'none';
  if (Array.isArray(base)) { base.push(70, 60, 5, 1, 71, 60, 6, 0, 72, 60, 7, 2); put = 'p flat'; a.sw = (a.sw || []).concat([[70, 60, 1], [71, 60, 2], [72, 60, 0]]); }
  await t.eval(`localStorage.setItem('tg.w.0',${JSON.stringify(JSON.stringify(a))})`);
  await t.send('Page.navigate',{url:BASE+'index.html?z=1'}); await waitFor(t, `!!document.querySelector('.hm-green')`); await sleep(700); await t.eval(`TrainApp.goHome&&0`); await t.eval(`localStorage.setItem('tg.w.0',${JSON.stringify(JSON.stringify(a))})`);
  const e0 = t.errors.length; await t.send('Page.reload'); await waitFor(t, `!!document.querySelector('.hm-green')`); await sleep(700);
  await tap(t, await centerOf(t, '.hm-green')); await waitFor(t, `typeof TrainPlay!=='undefined'&&!!TrainPlay.game`); await sleep(1200);
  const got = JSON.parse(await t.eval(`JSON.stringify([60,61,70,71,72,73].map(function(x){return [x,TrainPlay.game.get(x,60),TrainPlay.game.switchAt(x,60)]}))`));
  await t.eval(`TrainPlay.game.startTrain(60,60,3);TrainPlay.resume()`); await sleep(3000);
  const ok = !!(put !== 'none' && got[0][1] && got[2][1] && t.errors.length === e0);
  rec('6 옛 Y 번호 5 6 7 칸 + 분기 상태가 든 저장이 v8에서 열림(오류 0, 주행 3초)', ok, `키=${keys} 형식=${shape.slice(0, 120)} 넣은 방식=${put} 칸=${JSON.stringify(got)} 새오류=${JSON.stringify(t.errors.slice(e0))}`);
} catch (e) { rec('시험 실행 오류', false, e.stack); }
await br.kill(); await srv.close().catch(() => {}); rmrf(prof);
process.exit(results.some(r => r.ok === false) ? 1 : 0);
