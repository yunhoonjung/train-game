// v8 실행 시험(5b, 9): + 분기 3상태별 기차 길, 걸친 칸 예약, 지우고 되돌리기, 개수 표시 아이콘(미션 화면 400x780 스크린샷 1장). 사용법: node tests/v8-cross.mjs [출력폴더]
import * as H from './_v4-head.mjs';
const { ROOT, sleep, rec, results, tmpProfile, rmrf, makeServer, launch, mobile, tap, centerOf, tapHud, cellPx } = H;
const PORT = 8100 + Math.floor(Math.random() * 300), BASE = `http://localhost:${PORT}/train-game/`;
const srv = await makeServer(PORT, { root: ROOT }); const prof = tmpProfile('v8x'); const br = await launch(prof);
const J = async (t, e) => JSON.parse(await t.eval(`JSON.stringify(${e})`));
const waitFor = async (t, e, ms = 8000) => { for (let i = 0; i < ms / 100; i++) { if (await t.eval(e).catch(() => false)) return true; await sleep(100); } return false; };
try {
  const t = await br.newTab(); await t.eval('1'); await mobile(t, 1280, 800, 1);
  await t.send('Page.navigate', { url: BASE }); await waitFor(t, `!!document.querySelector('.hm-green')`); await sleep(700);
  await tap(t, await centerOf(t, '.hm-green')); await waitFor(t, `typeof TrainPlay!=='undefined'&&!!TrainPlay.game`); await sleep(900);
  const c = await J(t, `(function(){var c=TrainPlay.view.toCell(innerWidth/2,innerHeight/2);return {x:Math.floor(c.x),y:Math.floor(c.y)}})()`); const x = c.x, y = c.y;
  const build = `(function(){var g=TrainPlay.game;g.clear();g.setBudget(null);for(var i=-4;i<=4;i++){g.place(${x}+i,${y},'straight',0);g.place(${x},${y}+i,'straight',1)}g.place(${x},${y},'cross',0);window.__sw=function(s){var k=0;while(g.switchAt(${x},${y}).state!==s&&k++<4)g.toggleSwitch(${x},${y})}})()`;
  // 상태별 기차 길: 서쪽 끝에서 동쪽으로 출발, 10초 동안 방문한 영역
  const seen = {};
  for (const s of [0, 1, 2]) {
    await t.eval(build); await t.eval(`TrainPlay.game.hold(0,0);window.__sw(${s});TrainPlay.game.setSpeed(3);TrainPlay.game.startTrain(${x - 4},${y},3);TrainPlay.resume();window.__v={n:0,s:0,e:0,w:0};setInterval(function(){var p=TrainPlay.game.pose(0);if(!p)return;var v=window.__v;if(p.y<${y}-1.5)v.n=1;if(p.y>${y}+1.5)v.s=1;if(p.x>${x}+1.5)v.e=1;},100)`);
    await sleep(6500); seen[s] = await J(t, `window.__v`);
    await t.eval(`TrainPlay.game.trains.forEach(function(q){q.on=false})`);
  }
  rec('5 기차가 상태별 길로 감(서쪽에서 동쪽 향해 진입): 0 크로스=직진(동), 1/2는 위나 아래로 꺾임(서로 다름)',
    seen[0].e === 1 && seen[0].n === 0 && seen[0].s === 0 && ((seen[1].n ^ seen[1].s) === 1) && ((seen[2].n ^ seen[2].s) === 1) && seen[1].n !== seen[2].n && seen[1].e === 0 && seen[2].e === 0, JSON.stringify(seen) + ' (n 위쪽, s 아래쪽, e 동쪽 방문)');
  // 걸친 칸 예약
  await t.eval(build); await t.eval(`TrainPlay.game.hold(0,0);TrainPlay.game.setSpeed(2);TrainPlay.game.startTrain(${x - 4},${y},3);TrainPlay.resume();window.__r=null`);
  let res = null, waited = 0;
  for (let i = 0; i < 400 && !res; i++) { await sleep(50); const o = await J(t, `(function(){var w=TrainPlay.game.switchAt(${x},${y});if(w.locked){var r=TrainPlay.game.toggleSwitch(${x},${y});return {r:r,pend:TrainPlay.game.switchAt(${x},${y}).pending,s:w.state}}return null})()`); if (o) res = o; }
  await sleep(300); let st = null; for (let i = 0; i < 80; i++) { st = await J(t, `TrainPlay.game.switchAt(${x},${y})`); if (!st.locked && !st.pending) break; await sleep(100); }
  rec('5 기차가 걸친 + 분기 톡 = 예약(reserved, pending), 지나간 뒤 전환', res && res.r === 'reserved' && res.pend === true && res.s === 0 && st.state === 1 && !st.pending, `톡 결과=${JSON.stringify(res)} 지난 뒤=${JSON.stringify(st)}`);
  await t.eval(`TrainPlay.game.trains.forEach(function(q){q.on=false})`);
  // 지우고 되돌리기(상태 유지?)
  await t.eval(`window.__sw(2)`); const b4 = await J(t, `TrainPlay.game.switchAt(${x},${y})`);
  await t.eval(`TrainPlay.game.erase(${x},${y})`); const mid = await J(t, `TrainPlay.game.get(${x},${y})`); await t.eval(`TrainPlay.game.undo()`);
  const af = await J(t, `{p:TrainPlay.game.get(${x},${y}),s:TrainPlay.game.switchAt(${x},${y})}`);
  rec('5 지우고 되돌리기: 분기 복원, 상태 유지', mid === null && af.p && af.p.t === 'cross' && af.s.state === b4.state, `전 상태=${b4.state} 지운 뒤=${JSON.stringify(mid)} 복원=${JSON.stringify(af)}`);
  // 새 화면에서 사용자 지우개/되돌리기 버튼
  await t.eval(`TrainPlay.pause()`); await sleep(300); await t.send('Page.reload'); await waitFor(t, `!!document.querySelector('.hm-green')`); await sleep(700);
  await tap(t, await centerOf(t, '.hm-green')); await waitFor(t, `typeof TrainPlay!=='undefined'&&!!TrainPlay.game`); await sleep(900);
  const rl = await J(t, `{p:TrainPlay.game.get(${x},${y}),s:TrainPlay.game.switchAt(${x},${y})}`);
  rec('5 새로고침 뒤 분기 상태 유지(상태 2)', rl.p && rl.p.t === 'cross' && rl.s.state === 2, JSON.stringify(rl));
  // 개수 표시 아이콘: 미션 화면(400x780)에서 묶음 펼침 + 아이콘 크기/가림 확인
  await mobile(t, 400, 780, 1); await t.send('Page.reload'); await waitFor(t, `!!document.querySelector('.hm-green')`); await sleep(700);
  await tap(t, await centerOf(t, '.hm-green')); await waitFor(t, `typeof TrainPlay!=='undefined'&&!!TrainPlay.game`); await sleep(900);
  await t.eval(`TrainPlay.game.setBudget({rail:5,obj:2,railMax:12,objMax:4})`); await sleep(800);
  const cells = async () => J(t, `(function(){var o=[];document.querySelectorAll('.hud-cell').forEach(function(e){var r=e.getBoundingClientRect(),i=e.querySelector('.hud-cicon svg'),ir=i&&i.getBoundingClientRect(),m=document.elementFromPoint(r.left+r.width/2,r.top+r.height/2);o.push({k:e.className.match(/hud-c-(\\w+)/)[1],w:Math.round(r.width),h:Math.round(r.height),iw:ir?Math.round(ir.width):0,top:Math.round(r.top),on:m===e||e.contains(m),num:e.querySelector('.hud-cnum').textContent})});return o})()`);
  const c0 = await cells(); await tapHud(t, 'railBundle', 60); await sleep(700); const c1 = await cells();
  const cov = await J(t, `(function(){var bad=[];document.querySelectorAll('.hud-b[aria-label^="piece"]').forEach(function(b){var r=b.getBoundingClientRect(),m=document.elementFromPoint(r.left+r.width/2,r.top+r.height/2);if(m!==b&&!b.contains(m))bad.push(b.getAttribute('aria-label'))});return bad})()`);
  await t.shot('v8-cross-count-400x780.png');
  rec('9 400x780 개수 표시 2종(아이콘 svg 크기, 숫자)이 보임, 선로 묶음을 펼쳐도 카드가 안 가려짐(스크린샷 v8-cross-count-400x780.png)', c0.length === 2 && c0.every(q => q.on && q.iw >= 20 && q.h >= 40) && cov.length === 0, `닫힘=${JSON.stringify(c0)} 펼침=${JSON.stringify(c1)} 가려진 카드=${JSON.stringify(cov)} (알아볼 만한지는 육안 필요)`);
  rec('콘솔 오류 0', t.errors.length === 0, JSON.stringify(t.errors).slice(0, 300));
} catch (e) { rec('시험 실행 오류', false, e.stack); }
await br.kill(); await srv.close().catch(() => {}); rmrf(prof);
console.log(`\n${results.filter(r => r.ok).length}/${results.length} 통과`); process.exit(results.some(r => r.ok === false) ? 1 : 0);
