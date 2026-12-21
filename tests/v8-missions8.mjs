// v8 실행 시험(3): 8살 미션 101~112를 화면 조작(카드 고르기, 칸 톡)으로 풀어 클리어 창과 별 저장, 새로고침 뒤 유지, 6살 별 불변. 사용법: node tests/v8-missions8.mjs [출력폴더]
import * as H from './_v4-head.mjs';
const { ROOT, sleep, rec, results, tmpProfile, rmrf, makeServer, launch, mobile, tap, centerOf, tapHud, cellPx } = H;
const PORT = 8300 + Math.floor(Math.random() * 300), BASE = `http://localhost:${PORT}/train-game/`;
const srv = await makeServer(PORT, { root: ROOT });
const prof = tmpProfile('v8m'); const br = await launch(prof);
const J = async (t, e) => JSON.parse(await t.eval(`JSON.stringify(${e})`));
const waitFor = async (t, expr, ms = 8000) => { for (let i = 0; i < ms / 100; i++) { if (await t.eval(expr).catch(() => false)) return true; await sleep(100); } return false; };
const KIND = ['straight', 'curve', 'station', 'tunnel', 'cross'], PERIOD = { 0: 2, 1: 4, 2: 2, 3: 2, 4: 1 };
const safe = async (n, fn) => { try { await fn(); } catch (e) { rec(n, false, '시험 오류 ' + e.message.slice(0, 400)); try { await t0.eval('TrainApp.goHome()'); await sleep(800); } catch {} } };
let t0;
const meta = t => J(t, `JSON.parse(localStorage.getItem('tg.meta')||'null')`);
try {
  const t = await br.newTab(); t0 = t; await t.eval('1'); await mobile(t, 1280, 800, 1);
  await t.send('Page.navigate', { url: BASE }); await waitFor(t, `!!document.querySelector('.hm-green')`); await sleep(800);
  // 6살 별을 미리 심는다(8살을 푸는 동안 안 바뀌어야 함)
  await t.eval(`(function(){var m=JSON.parse(localStorage.getItem('tg.meta')||'{}');m.mis={1:3,2:2,5:1};localStorage.setItem('tg.meta',JSON.stringify(m))})()`);
  await t.send('Page.reload'); await waitFor(t, `!!document.querySelector('.hm-green')`); await sleep(800);
  const openList = async () => {
    if (!(await t.eval(`!!document.querySelector('.ms-card')`))) { await waitFor(t, `!!document.querySelector('.hm-btn[aria-label="미션"]')`); await tap(t, await centerOf(t, '.hm-btn[aria-label="미션"]')); }
    await waitFor(t, `document.querySelectorAll('.ms-card').length===12`); await sleep(300);
    await tap(t, await centerOf(t, '.ms-tab:nth-child(2)')); await sleep(300);
  };
  let curPiece = '';
  const selectPiece = async name => { if (curPiece === name) return; await tapHud(t, 'railBundle', 60); await sleep(600); await tapHud(t, 'piece ' + name, 60); await sleep(400); curPiece = name; };
  const cellOf = (x, y) => J(t, `TrainPlay.game.get(${x},${y})`);
  const same = (p, kind, r) => p && p.t === KIND[kind] && (p.r % PERIOD[kind]) === (r % PERIOD[kind]);
  const solve = async m => {
    let taps = 0; const ents = []; for (let i = 0; i < m.solution.length; i += 4) ents.push(m.solution.slice(i, i + 4));
    ents.sort((a, b) => (a[2] === 4) - (b[2] === 4));
    for (const [x, y, kind, r] of ents) {
      let p = await cellOf(x, y);
      if (!p || p.t !== KIND[kind]) { await selectPiece(KIND[kind]); await tap(t, await cellPx(t, x, y)); taps++; await sleep(120); p = await cellOf(x, y); }
      for (let k = 0; k < 5 && !same(p, kind, r); k++) { await tap(t, await cellPx(t, x, y)); taps++; await sleep(120); p = await cellOf(x, y); }
      if (!same(p, kind, r)) throw new Error(`칸 ${x},${y} 정답 ${KIND[kind]}${r} 안 맞음: ${JSON.stringify(p)}`);
    }
    return taps;
  };
  const mlist = (await J(t, `TrainMissions.list(8)`)).filter(m => m.id > 100);
  rec('3 8살 미션 12개 목록(101~112)', mlist.length === 12, 'ids=' + mlist.map(m => m.id).join());
  const six0 = JSON.stringify((await meta(t)).mis);
  for (const m of mlist.filter(m => !process.env.ONLY || process.env.ONLY.split(',').includes(String(m.id)))) await safe(`3 미션 ${m.id} ${m.name}`, async () => {
    curPiece = ''; await openList();
    const idx = m.id - 100; await tap(t, await centerOf(t, `.ms-card:nth-child(${idx})`)); await waitFor(t, `!!TrainPlay.mission`); await sleep(1000);
    const id = await t.eval('TrainPlay.mission.m.id'); if (id !== m.id) throw new Error('카드 ' + idx + ' = 미션 ' + id);
    const plan = m.plan || [];
    if (process.env.DBG) await t.eval(`window.__L=[];window.__t0=Date.now();setInterval(function(){var g=TrainPlay.game,a=g.switchAt(3,2),b=g.switchAt(6,2),q=g.pose(0);window.__L.push(((Date.now()-window.__t0)/1000).toFixed(1)+' x'+q.x.toFixed(1)+',y'+q.y.toFixed(1)+' s32='+(a&&a.state)+(a&&a.pending?'p':'')+' s62='+(b&&b.state)+(b&&b.pending?'p':'')+' G'+TrainPlay.mission.run.goals.map(function(v){return v?1:0}).join(''))},500)`);
    if (!plan.length) { await tapHud(t, 'trainBundle', 60).catch(() => {}); await sleep(600); await tapHud(t, 'speed', 60).catch(() => {}); await sleep(300); }
    for (const [sx, sy, ss] of (m.solSw || [])) {   // 정답 분기 상태: 분기를 실제로 톡해 맞춘다
      for (let k = 0; k < 3 && (await J(t, `TrainPlay.game.switchAt(${sx},${sy}).state`)) !== ss; k++) { await tap(t, await cellPx(t, sx, sy)); await sleep(300); }
    }
    const taps = await solve(m);
    for (const st of plan) {
      const ok = await waitFor(t, `TrainPlay.mission.run.goals[${st.after}]===true`, 60000); if (!ok) throw new Error('목표 ' + st.after + ' 안 됨(plan)');
      await sleep((st.delay || 0) * 1000);
      await tap(t, await cellPx(t, st.tap[0], st.tap[1])); await sleep(300);
    }
    const cleared = await waitFor(t, `!!document.querySelector('.ms-clear')`, 150000);
    if (!cleared) { const g = await J(t, `{sw:(TrainPlay.mission.m.plan||[]).map(function(s){var w=TrainPlay.game.switchAt(s.tap[0],s.tap[1]);return s.tap+':'+(w&&w.state)}),pose:TrainPlay.game.pose(0),run:TrainPlay.game.running,goals:TrainPlay.mission.run.goals,cleared:TrainPlay.mission.cleared}`); if (process.env.DBG) console.log((await J(t, 'window.__L')).join('\n')); throw new Error('클리어 창 안 뜸 ' + JSON.stringify(g)); }
    await sleep(300); const mm = await meta(t);
    rec(`3 미션 ${m.id} ${m.name}: 화면 조작, 클리어 창, 별 저장`, !!mm.mis[m.id], `톡 ${taps}번${plan.length ? ' +plan톡' + plan.length : ''} meta.mis[${m.id}]=${mm.mis[m.id]}`);
    await waitFor(t, `!document.querySelector('.ms-row.ms-hidden')`, 6000);
    await tap(t, await centerOf(t, '.ms-tolist')); await sleep(600);
  });
  await safe('3 새로고침 뒤 별 유지 + 6살 별 불변', async () => {
    const before = (await meta(t)).mis; await t.send('Page.reload'); await waitFor(t, `!!document.querySelector('.hm-green')`); await sleep(800);
    const after = (await meta(t)).mis; const k8 = Object.keys(after).filter(k => k > 100);
    const six1 = JSON.stringify({ 1: after[1], 2: after[2], 5: after[5] });
    rec('3 별 키 101~112 저장, 새로고침 뒤 유지', k8.length === 12 && JSON.stringify(before) === JSON.stringify(after), `8살 별=${k8.map(k => k + ':' + after[k]).join(' ')}`);
    rec('3 6살 별 불변(1:3 2:2 5:1)', six1 === JSON.stringify({ 1: 3, 2: 2, 5: 1 }) && Object.keys(after).filter(k => k <= 100).length === 3, `전=${six0} 후=${six1}`);
    await openList(); const n = await t.eval(`document.querySelectorAll('.ms-card .ms-stars svg').length`);
    await t.shot('v8-list8-after.png'); rec('3 8살 목록에 별 표시(스크린샷 v8-list8-after.png)', n > 0, `별 svg ${n}`);
  });
  rec('3 콘솔 오류 0', t.errors.length === 0, JSON.stringify(t.errors).slice(0, 400));
  await t.close();
} catch (e) { rec('시험 실행 오류', false, e.stack); }
await br.kill(); await srv.close().catch(() => {}); rmrf(prof);
console.log(`\n${results.filter(r => r.ok).length}/${results.length} 통과`);
process.exit(results.some(r => r.ok === false) ? 1 : 0);
