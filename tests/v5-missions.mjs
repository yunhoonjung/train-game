// v5 실행 시험(6): 미션 1~12를 화면 조작(카드 고르기, 칸 톡)으로 정답 배치해 클리어. 사용법: node tests/v5-missions.mjs [출력폴더]
import * as H from './_v4-head.mjs';
const { ROOT, sleep, rec, results, tmpProfile, rmrf, makeServer, launch, mobile, tap, centerOf, tapHud, cellPx } = H;
const PORT = 8800 + Math.floor(Math.random() * 300), BASE = `http://localhost:${PORT}/train-game/`;
const srv = await makeServer(PORT, { root: ROOT });
const prof = tmpProfile('v5m'); const br = await launch(prof);
const J = async (t, e) => JSON.parse(await t.eval(`JSON.stringify(${e})`));
const waitFor = async (t, expr, ms = 8000) => { for (let i = 0; i < ms / 100; i++) { if (await t.eval(expr).catch(() => false)) return true; await sleep(100); } return false; };
const KIND = ['straight', 'curve', 'station', 'tunnel', 'cross'], PERIOD = { 0: 2, 1: 4, 2: 2, 3: 2, 4: 1 };
const safe = async (n, fn) => { try { await fn(); } catch (e) { rec(n, false, '시험 오류 ' + e.message.slice(0, 300)); } };
const meta = t => J(t, `JSON.parse(localStorage.getItem('tg.meta')||'null')`);
let shots = 0;
try {
  const t = await br.newTab(); await t.eval('1'); await mobile(t, 1280, 800, 1);
  await t.send('Page.navigate', { url: BASE }); await waitFor(t, `!!document.querySelector('.hm-green')`); await sleep(800);
  // 일반 작품을 먼저 하나 만들어 저장(미션이 이것을 덮어쓰지 않는지 보려고)
  await tap(t, await centerOf(t, '.hm-green')); await waitFor(t, `typeof TrainPlay!=='undefined'&&!!TrainPlay.game`); await sleep(1200);
  await t.eval(`TrainPlay.pause()`); await sleep(300);
  const keys = await J(t, `Object.keys(localStorage).filter(function(k){return /^tg\\.w\\./.test(k)}).sort()`);
  const snap0 = await J(t, `(()=>{var o={};Object.keys(localStorage).forEach(function(k){if(/^tg\\.w\\./.test(k))o[k]=localStorage.getItem(k)});return o})()`);
  await t.eval(`TrainApp.goHome()`); await waitFor(t, `!!document.querySelector('.hm-btn[aria-label="미션"]')`); await sleep(500);

  const openList = async () => {
    if (!(await t.eval(`!!document.querySelector('.ms-card')`))) {
      await waitFor(t, `!!document.querySelector('.hm-btn[aria-label="미션"]')`);
      await tap(t, await centerOf(t, '.hm-btn[aria-label="미션"]'));
    }
    await waitFor(t, `document.querySelectorAll('.ms-card').length===12`); await sleep(300);
  };
  const choose = async id => { await openList(); await tap(t, await centerOf(t, `.ms-card:nth-child(${id})`)); await waitFor(t, `!!TrainPlay.mission`); await sleep(1000); };
  let curPiece = '';
  const selectPiece = async name => {
    if (curPiece === name) return;
    await tapHud(t, 'railBundle', 60); await sleep(600);
    await tapHud(t, 'piece ' + name, 60); await sleep(400); curPiece = name;
  };
  const cellOf = (x, y) => J(t, `TrainPlay.game.get(${x},${y})`);
  const same = (p, kind, r) => p && p.t === KIND[kind] && (p.r % PERIOD[kind]) === (r % PERIOD[kind]);
  const solve = async m => {
    let taps = 0; const ents = []; for (let i = 0; i < m.solution.length; i += 4) ents.push(m.solution.slice(i, i + 4));
    ents.sort((a, b) => (a[2] === 4) - (b[2] === 4));   // 교차는 마지막(이웃 칸을 먼저 채움: 교차 옆 칸 톡 오류 우회, 아래 5b 참고)
    for (const [x, y, kind, r] of ents) {
      let p = await cellOf(x, y); if (process.env.DBG) console.log("step", x, y, KIND[kind], r, "cur", curPiece, JSON.stringify(p));
      if (!p || p.t !== KIND[kind]) { await selectPiece(KIND[kind]); await tap(t, await cellPx(t, x, y)); taps++; await sleep(120); p = await cellOf(x, y); }
      for (let k = 0; k < 5 && !same(p, kind, r); k++) { await tap(t, await cellPx(t, x, y)); taps++; await sleep(120); p = await cellOf(x, y); }
      if (!same(p, kind, r)) { const dbg = await t.eval(`(function(){var q=TrainPlay.view.toScreen(${x}+0.5,${y}+0.5);var e=document.elementFromPoint(q.x,q.y);var pl=[TrainMissions.cellRule(TrainPlay.mission.m,${x},${y}),TrainPlay.mission.m.id];return JSON.stringify({pl:pl,at:TrainPlay.game.get(${x},${y}),run:TrainPlay.game.running,tr:TrainPlay.game.pose(0),b:TrainPlay.game.getBudget(),q:[q.x,q.y],el:e&&(e.className||e.tagName),cam:TrainPlay.view.camera()})})()`); throw new Error(`[piece=${curPiece} ${dbg}] 칸 ${x},${y} 정답 ${KIND[kind]}${r} 안 맞음: ${JSON.stringify(p)}`); }
    }
    return taps;
  };
  const stars = {}; const mlist = await J(t, `TrainMissions.list()`);
  const riderTotal = () => J(t, `TrainPlay.riders.dump().q.reduce(function(a,q){return a+q.length},0)`);

  for (const m of mlist.filter(m => !process.env.ONLY || process.env.ONLY.split(',').includes(String(m.id)))) await safe(`6 미션 ${m.id} ${m.name}`, async () => {
    curPiece = '';
    await choose(m.id);
    const extra = [];
    if (m.id === 1) {   // 힌트 전구, 칸 규칙(고정), 손님 자동 생성 없음
      const r0 = await riderTotal(); await sleep(8000); const r1 = await riderTotal();
      extra.push(`손님 자동 생성 없음 ${r0}->${r1}`); if (r1 !== r0) throw new Error('미션 중 손님 생김 ' + r0 + '->' + r1);
      const fx = await cellOf(2, 1);
      await selectPiece('curve'); await tap(t, await cellPx(t, 2, 1)); await sleep(200);
      const fx2 = await cellOf(2, 1); extra.push(`고정 칸 톡 후 ${JSON.stringify(fx)}->${JSON.stringify(fx2)}`);
      if (JSON.stringify(fx) !== JSON.stringify(fx2)) throw new Error('고정 칸이 바뀜');
      await tapHud(t, 'erase', 60).catch(() => {}); await sleep(200); await tap(t, await cellPx(t, 2, 1)); await sleep(200);
      const fx3 = await cellOf(2, 1); extra.push(`지우개 후 ${fx3 ? '남음' : '지워짐'}`); if (!fx3) throw new Error('고정 칸이 지워짐');
      await tapHud(t, 'piece ' + 'straight', 60).catch(() => {}); curPiece = '';
      await tap(t, await centerOf(t, '.ms-bulb')); await sleep(400);
      const mark = await t.eval(`!!document.querySelector('.pl-hint')`); extra.push(`힌트 표시=${mark} 힌트수=${await t.eval('TrainPlay.mission.hints')}`);
      if (!mark) throw new Error('힌트 반짝임 없음');
    }
    if (m.id === 4) { const r0 = await riderTotal(); await sleep(8000); const r1 = await riderTotal(); extra.push(`손님 ${r0}->${r1}`); if (r1 !== r0) throw new Error('미션 중 손님 수 변함'); }
    if (m.id === 5 && m.blocked.length) {
      const [bx, by] = m.blocked[0]; await selectPiece('straight'); await tap(t, await cellPx(t, bx, by)); await sleep(200);
      const bp = await cellOf(bx, by); extra.push(`막힌 칸 톡 -> ${bp ? '놓임' : '안 놓임'}`); if (bp) throw new Error('막힌 칸에 놓임');
    }
    if (m.id === 7) {
      const [tx, ty] = m.turn.slice(0, 2); const a = await cellOf(tx, ty);
      await tap(t, await cellPx(t, tx, ty)); await sleep(200); const b = await cellOf(tx, ty);
      extra.push(`돌리기 칸 톡 r ${a.r}->${b.r}`); if (b.r === a.r || b.t !== a.t) throw new Error('돌리기 칸이 안 돌아감');
    }
    await tapHud(t, 'trainBundle', 60).catch(() => {}); await sleep(600); await tapHud(t, 'speed', 60).catch(() => {}); await sleep(300);
    const taps = await solve(m);
    const cleared = await waitFor(t, `!!document.querySelector('.ms-clear')`, 170000);
    if (!cleared) { const g = await J(t, `{ready:TrainMissions.ready(TrainPlay.game,TrainPlay.mission.m),run:TrainPlay.game.running,goals:TrainPlay.mission.run.goals,cleared:TrainPlay.mission.cleared}`); throw new Error('클리어 창 안 뜸 ' + JSON.stringify(g)); }
    await sleep(300);
    const filled = await t.eval(`document.querySelectorAll('.ms-bigstars svg').length`);
    const mm = await meta(t); stars[m.id] = mm.mis[m.id];
    if (m.id === 12 && shots < 1) { await t.shot('v5-clear-12.png'); shots++; }
    rec(`6 미션 ${m.id} ${m.name}: 화면 조작으로 정답 배치, 클리어 창, 별 저장`, !!mm.mis[m.id], `톡 ${taps}번 별 meta.mis=${mm.mis[m.id]}${m.id === 1 ? '(힌트 썼음: 기대 1)' : ''} ${extra.join(' / ')}`);
    if (m.id === 1 && mm.mis[1] !== 1) rec('6 힌트를 쓰면 별 1개', false, 'meta.mis[1]=' + mm.mis[1]);
    else if (m.id === 1) rec('6 힌트를 쓰면 별 1개', true, 'meta.mis[1]=1');
    await waitFor(t, `!document.querySelector('.ms-row.ms-hidden')`, 6000);
    await tap(t, await centerOf(t, '.ms-tolist')); await sleep(600);
  });

  /* 저장 */
  await safe('6 새로고침 뒤 별 유지', async () => {
    const before = await meta(t);
    await t.send('Page.reload'); await waitFor(t, `!!document.querySelector('.hm-green')`); await sleep(800);
    const after = await meta(t);
    await openList();
    const shown = await t.eval(`[...document.querySelectorAll('.ms-card')].map(function(c){return c.querySelectorAll('.ms-stars svg').length+':'+(c.querySelector('.ms-stars').innerHTML.match(/#ffc|gold|ffd/gi)||[]).length}).join(' ')`);
    const ok = Object.keys(before.mis).length === 12 && JSON.stringify(before.mis) === JSON.stringify(after.mis);
    rec('6 새로고침 뒤 별 12개 유지', ok, `전=${JSON.stringify(before.mis)} 후=${JSON.stringify(after.mis)}`);
  });
  await safe('6 일반 작품 안 덮어씀', async () => {
    const snap1 = await J(t, `(()=>{var o={};Object.keys(localStorage).forEach(function(k){if(/^tg\\.w\\./.test(k))o[k]=localStorage.getItem(k)});return o})()`);
    const nt = v => { const o = JSON.parse(v); if (o.extra) delete o.extra.t; return JSON.stringify(o); };   // extra.t(저장 시각)은 홈으로 갈 때 다시 저장되며 바뀌는 것이 정상
    const same = JSON.stringify(Object.keys(snap0).sort()) === JSON.stringify(Object.keys(snap1).sort()) && Object.keys(snap0).every(k => nt(snap0[k]) === nt(snap1[k]));
    rec('6 미션 12개를 푸는 동안 일반 작품 저장(tg.w.*)이 그대로', same, `키 전=${Object.keys(snap0)} 후=${Object.keys(snap1)} 같음=${same}`);
  });
  rec('6 콘솔 오류 0', t.errors.length === 0, JSON.stringify(t.errors).slice(0, 400));
  await t.close();
} catch (e) { rec('시험 실행 오류', false, e.stack); }
await br.kill(); await srv.close().catch(() => {}); rmrf(prof);
console.log(`\n${results.filter(r => r.ok).length}/${results.length} 통과`);
process.exit(results.some(r => r.ok === false) ? 1 : 0);
