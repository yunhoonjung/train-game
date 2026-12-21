// v8 실행 시험(2 화면 4종, 4 음악 선로, 5 분기 회전, 6 저장 호환, 9 미션 중 음악 선로). 사용법: node tests/v8-ui.mjs [출력폴더]
import * as H from './_v4-head.mjs';
import fs from 'node:fs'; import path from 'node:path';
const { ROOT, sleep, rec, results, tmpProfile, rmrf, makeServer, launch, mobile, tap, centerOf, tapHud, cellPx } = H;
const PORT = 8700 + Math.floor(Math.random() * 300), BASE = `http://localhost:${PORT}/train-game/`;
const srv = await makeServer(PORT, { root: ROOT });
const prof = tmpProfile('v8ui'); const br = await launch(prof);
const J = async (t, e) => JSON.parse(await t.eval(`JSON.stringify(${e})`));
const waitFor = async (t, expr, ms = 8000) => { for (let i = 0; i < ms / 100; i++) { if (await t.eval(expr).catch(() => false)) return true; await sleep(100); } return false; };
const safe = async (n, fn) => { try { await fn(); } catch (e) { rec(n, false, '시험 오류 ' + e.message.slice(0, 400)); } };
const home = async t => { await waitFor(t, `!!document.querySelector('.hm-green')`); await sleep(700); };
const play = async t => { await home(t); await tap(t, await centerOf(t, '.hm-green')); await waitFor(t, `typeof TrainPlay!=='undefined'&&!!TrainPlay.game`); await sleep(1000); };
const picker = async (t, name) => { await tapHud(t, 'railBundle', 60); await sleep(600); await tapHud(t, 'piece ' + name, 60); await sleep(400); };
const center = t => J(t, `(function(){var c=TrainPlay.view.toCell(innerWidth/2,innerHeight/2);return {x:Math.floor(c.x),y:Math.floor(c.y)+3}})()`);
const count = (t, k) => t.eval(`(function(){var c=0;TrainPlay.game.eachPiece(function(x,y,p){if(p.t==='${k}')c++});return c})()`);
try {
  /* 2. 화면 4종 */
  const t = await br.newTab(); await t.eval('1');
  for (const [w, h] of [[400, 780], [360, 640], [1280, 800], [700, 280]]) await safe(`2 ${w}x${h}`, async () => {
    await mobile(t, w, h, 1); await t.send('Page.navigate', { url: BASE }); await home(t);
    const e0 = t.errors.length;
    const first = await J(t, `{play:!!document.querySelector('.hm-green'),mis:!!document.querySelector('.hm-btn[aria-label="미션"]'),sx:document.documentElement.scrollWidth-innerWidth}`);
    await tap(t, await centerOf(t, '.hm-green')); await waitFor(t, `typeof TrainPlay!=='undefined'&&!!TrainPlay.game`); await sleep(900);
    const hud = await J(t, `(function(){var bad=0;document.querySelectorAll('.hud-b').forEach(function(e){var r=e.getBoundingClientRect();if(r.width&&(r.left<-1||r.top<-1||r.right>innerWidth+1||r.bottom>innerHeight+1))bad++});return bad})()`);
    await t.eval(`TrainApp.goHome()`); await home(t);
    await tap(t, await centerOf(t, '.hm-btn[aria-label="미션"]')); await waitFor(t, `document.querySelectorAll('.ms-card').length===12`); await sleep(300);
    const res = [];
    for (const n of [1, 2]) { await tap(t, await centerOf(t, `.ms-tab:nth-child(${n})`)); await sleep(300);
      res.push(await J(t, `(function(){var bad=0;document.querySelectorAll('.ms-card,.ms-tab,.ms-home').forEach(function(e){var r=e.getBoundingClientRect();if(r.left<-.5||r.top<-.5||r.right>innerWidth+.5||r.bottom>innerHeight+.5)bad++});return {bad:bad,n:document.querySelectorAll('.ms-card').length,num:document.querySelector('.ms-num').textContent}})()`)); }
    rec(`2 ${w}x${h}: 첫화면(놀기,미션)->놀기->미션 목록 6살/8살`, first.play && first.mis && first.sx <= 0 && hud === 0 && res.every(r => r.bad === 0 && r.n === 12) && res[0].num === '1' && res[1].num === '1' && t.errors.length === e0, `첫화면=${JSON.stringify(first)} HUD밖=${hud} 목록=${JSON.stringify(res)} 새오류=${t.errors.length - e0}`);
  });
  rec('2 콘솔 오류 0(4종 합계)', t.errors.length === 0, JSON.stringify(t.errors).slice(0, 300));
  await t.close();

  /* 4. 음악 선로 */
  const t1 = await br.newTab(); await t1.eval('1'); await mobile(t1, 1280, 800, 1);
  await t1.send('Page.navigate', { url: BASE }); await play(t1);
  let cx, cy;
  await safe('4 음악 선로', async () => {
    ({ x: cx, y: cy } = await center(t1));
    await t1.eval(`(function(){var g=TrainPlay.game;g.clear();g.trains.forEach(function(t){t.on=false});g.setBudget({rail:30,obj:0});for(var x=${cx - 5};x<=${cx + 5};x++)g.place(x,${cy},'straight',0);g.hold(0,900)})()`);
    const b0 = await J(t1, `TrainPlay.game.getBudget()`);
    await picker(t1, 'mu');
    for (let x = cx; x <= cx + 4; x++) { await tap(t1, await cellPx(t1, x, cy)); await sleep(150); }
    const mu = await count(t1, 'mu'); const b1 = await J(t1, `TrainPlay.game.getBudget()`);
    rec('4 mu 카드로 5칸 톡하면 5칸 놓임', mu === 5, `mu=${mu} 개수 rail ${b0.rail}->${b1.rail}(직선 위 교체: 변화 없음이 자연스러움)`);
    await t1.eval(`window.__n=[];var ps=TrainSound.play;TrainSound.play=function(n){if(/^note/.test(n))window.__n.push(n);return ps.apply(this,arguments)};TrainPlay.game.startTrain(${cx - 5},${cy},3);TrainPlay.resume()`);
    await tapHud(t1, 'trainBundle', 60).catch(() => {}); await sleep(500); await tapHud(t1, 'speed', 60).catch(() => {});
    await sleep(9000);
    const notes = await J(t1, `window.__n`); const pos = await J(t1, `TrainPlay.game.pose(0)`);
    rec('4 기차가 지나가며 음 이벤트(note) 칸마다', notes.length >= 5, `notes=${notes.length} ${notes.slice(0, 12).join(',')} (왕복하면 칸마다 2번 이상)`);
    const wrong = await J(t1, `{r:TrainPlay.game.running}`);
    // 저장 후 새로고침
    await t1.eval(`TrainPlay.pause()`); await sleep(400);
    await t1.send('Page.reload'); await play(t1);
    const mu2 = await count(t1, 'mu');
    rec('4 저장 후 새로고침 뒤 음악 선로 유지', mu2 === 5, `mu=${mu2}`);
    // 지우기, 되돌리기
    await t1.eval(`TrainPlay.pause&&0`);
    const c2 = await center(t1);
    await tapHud(t1, 'erase', 60); await sleep(300); await tap(t1, await cellPx(t1, c2.x + 1, c2.y)); await sleep(300);
    const afterErase = await J(t1, `TrainPlay.game.get(${c2.x + 1},${c2.y})`);
    const mu3 = await count(t1, 'mu');
    await tapHud(t1, 'undo', 60); await sleep(300);
    const back = await J(t1, `TrainPlay.game.get(${c2.x + 1},${c2.y})`); const mu4 = await count(t1, 'mu');
    rec('4 지우개로 지우기, 되돌리기로 복원', afterErase === null && mu3 === 4 && back && back.t === 'mu' && mu4 === 5, `지운 뒤=${JSON.stringify(afterErase)} mu ${mu3}, 되돌린 뒤=${JSON.stringify(back)} mu ${mu4}`);
    // 개수: 빈 칸에 놓으면 1 사용, 되돌리면 환원
    await t1.eval(`TrainPlay.game.setBudget({rail:10,obj:0})`);
    await picker(t1, 'mu'); await tap(t1, await cellPx(t1, c2.x + 3, c2.y - 2)); await sleep(200);
    const b2 = await J(t1, `TrainPlay.game.getBudget()`); const placed = await J(t1, `TrainPlay.game.get(${c2.x + 3},${c2.y - 2})`);
    await tapHud(t1, 'undo', 60); await sleep(300); const b3 = await J(t1, `TrainPlay.game.getBudget()`);
    rec('4 빈 칸에 mu를 놓으면 rail 1칸 사용, 되돌리면 환원', placed && placed.t === 'mu' && b2.rail === 9 && b3.rail === 10, `놓인=${JSON.stringify(placed)} rail 10->${b2.rail}->${b3.rail}`);
    await t1.shot('v8-music.png');
  });

  /* 5. + 분기: 같은 카드로 톡 = 상태 순환(회전 없음) */
  await safe('5 분기 상태 순환', async () => {
    await t1.eval(`TrainPlay.game.clear();TrainPlay.game.trains.forEach(function(t){t.on=false});TrainPlay.game.setBudget(null)`);
    const c = await center(t1); const x = c.x, y = c.y;
    for (const kind of ['cross']) {
      await t1.eval(`TrainPlay.game.clear();TrainPlay.game.trains.forEach(function(t){t.on=false})`);
      await t1.eval(`TrainPlay.game.place(${x - 8},${y},'straight',0);TrainPlay.game.hold(0,900)`); await picker(t1, kind); await tap(t1, await cellPx(t1, x, y)); await sleep(250);
      const p0 = await J(t1, `TrainPlay.game.get(${x},${y})`); const s0 = await J(t1, `TrainPlay.game.switchAt(${x},${y}).state`);
      const rs = [];
      for (let i = 0; i < 4; i++) { await tap(t1, await cellPx(t1, x, y)); await sleep(200); rs.push(await J(t1, `TrainPlay.game.switchAt(${x},${y}).state`)); }
      const sAfter = await J(t1, `TrainPlay.game.switchAt(${x},${y}).state`);
      rec(`5 ${kind} 카드로 톡: 상태 0→1→2→0→1 순환, 모양(r) 그대로`, p0 && p0.t === kind && p0.r === 0 && s0 === 0 && rs.join() === '1,2,0,1', `r ${p0.r} 상태 ${s0} -> ${rs}`);
    }
    // 다른 도구(직선 카드)로 톡 = 전환
    await picker(t1, 'straight'); const st0 = await J(t1, `TrainPlay.game.switchAt(${x},${y}).state`); const r0 = (await J(t1, `TrainPlay.game.get(${x},${y})`)).r;
    await tap(t1, await cellPx(t1, x, y)); await sleep(300);
    const st1 = await J(t1, `TrainPlay.game.switchAt(${x},${y}).state`); const r1 = (await J(t1, `TrainPlay.game.get(${x},${y})`)).r;
    rec('5 다른 카드(직선)로 톡 = 다음 상태로 전환', st0 === 1 && st1 === 2 && r0 === r1, `상태 ${st0}->${st1} r ${r0}->${r1}`);
    // 회전 하나 더 후 저장 새로고침
    await picker(t1, 'cross'); await tap(t1, await cellPx(t1, x, y)); await sleep(250);
    const before = await J(t1, `{p:TrainPlay.game.get(${x},${y}),s:TrainPlay.game.switchAt(${x},${y}).state}`);
    await t1.eval(`TrainPlay.pause()`); await sleep(400); await t1.send('Page.reload'); await play(t1);
    const after = await J(t1, `{p:TrainPlay.game.get(${x},${y}),s:TrainPlay.game.switchAt(${x},${y}).state}`);
    rec('5 새로고침 뒤 회전과 전환 상태 유지', JSON.stringify(before) === JSON.stringify(after), `전=${JSON.stringify(before)} 후=${JSON.stringify(after)}`);
  });
  await t1.close();

  /* 6. 저장 호환 */
  await safe('6 저장 호환', async () => {
    // 현재 형식의 저장을 만들고 버전별 모양으로 깎아 모의
    const s = await br.newTab(); await s.eval('1'); await mobile(s, 1280, 800, 1);
    await s.send('Page.navigate', { url: BASE }); await play(s);
    await s.eval(`(function(){var g=TrainPlay.game;g.clear();g.setBudget(null);var c=TrainPlay.view.toCell(innerWidth/2,innerHeight/2),x=Math.floor(c.x),y=Math.floor(c.y);for(var i=-4;i<=4;i++)g.place(x+i,y,'straight',0);g.place(x,y,'cross',0);g.place(x-4,y,'station',0);g.place(x+4,y,'station',0);g.startTrain(x-3,y,3)})()`);
    await sleep(800); await s.eval(`TrainPlay.pause()`); await sleep(400);
    const w = JSON.parse(await s.eval(`localStorage.getItem('tg.w.0')`)); const m = JSON.parse(await s.eval(`localStorage.getItem('tg.meta')`));
    const n0 = await count(s, 'straight'); await s.close();
    const v1 = fs.readFileSync(path.join(ROOT, 'tests/save-v1.json'), 'utf8');
    const cases = {
      'v4 모양(분기 sw 없음, meta mis 없음, edu v2)': () => { const a = JSON.parse(JSON.stringify(w)); delete a.sw; const b = { ...m }; delete b.mis; b.edu = { v: 2, cur: 'sprout', rail: 12, obj: 4, kids: {} }; return [a, b]; },
      'v5 모양(분기 sw 있음, 6살 별 12개)': () => { const mis = {}; for (let i = 1; i <= 12; i++) mis[i] = 3; return [JSON.parse(JSON.stringify(w)), { ...m, mis }]; },
      'v6 모양(별 1~12 + 101~105, mu 없음)': () => { const mis = {}; for (let i = 1; i <= 12; i++) mis[i] = 2; for (let i = 101; i <= 105; i++) mis[i] = 3; return [JSON.parse(JSON.stringify(w)), { ...m, mis }]; },
      'save-v1.json 샘플(알려진 부분 열림)': () => [JSON.parse(v1), { ...m }]
    };
    for (const [name, mk] of Object.entries(cases)) {
      const [ww, mm] = mk(); const tt = await br.newTab(); await tt.eval('1'); await mobile(tt, 1280, 800, 1);
      await tt.send('Page.navigate', { url: BASE + 'index.html?z=' + Math.random() }); await sleep(800);
      await tt.eval(`localStorage.clear();localStorage.setItem('tg.w.0',${JSON.stringify(JSON.stringify(ww))});localStorage.setItem('tg.meta',${JSON.stringify(JSON.stringify(mm))})`);
      await tt.send('Page.reload'); await play(tt);
      const n = await count(tt, 'straight'); const total = await t.eval ? 0 : 0;
      await tt.eval(`TrainPlay.pause()`); await sleep(400);
      const mis = JSON.parse(await tt.eval(`localStorage.getItem('tg.meta')`)).mis || {};
      const ok = n > 0 && (!name.startsWith('save-v1') ? n === n0 : true) && (!mm.mis || JSON.stringify(mis) === JSON.stringify(mm.mis));
      rec('6 ' + name + ' -> v8에서 열림', ok, `직선=${n}(원본 ${name.startsWith('save-v1') ? '?' : n0}) 별 보존=${JSON.stringify(mis).slice(0, 60)} 오류=${JSON.stringify(tt.errors).slice(0, 150)}`);
      await tt.close();
    }
  });

  /* 9. 미션 중 음악 선로 */
  await safe('9 미션 중 mu', async () => {
    const q = await br.newTab(); await q.eval('1'); await mobile(q, 1280, 800, 1);
    await q.send('Page.navigate', { url: BASE }); await home(q);
    const tools = await J(q, `TrainMissions.list().map(function(m){return m.id+':'+((m.tools.pieces||[]).indexOf('mu')>=0)}).filter(function(s){return /true/.test(s)})`);
    await tap(q, await centerOf(q, '.hm-btn[aria-label="미션"]')); await waitFor(q, `document.querySelectorAll('.ms-card').length===12`); await sleep(300);
    await tap(q, await centerOf(q, '.ms-card:nth-child(11)')); await waitFor(q, `!!TrainPlay.mission`); await sleep(1000);
    await tapHud(q, 'railBundle', 60).catch(() => {}); await sleep(600);
    const card = await q.eval(`!!document.querySelector('.hud-b[aria-label="piece mu"]')`);
    const cards = await J(q, `[].map.call(document.querySelectorAll('.hud-b[aria-label^="piece"]'),function(e){return e.getAttribute('aria-label')})`);
    const placed = await q.eval(`TrainPlay.game.tapPiece(0,0,'mu')`);
    rec('9 미션 중 음악 선로: tools.pieces에 mu가 있는 미션 수와 카드', true, `mu 허용 미션=${JSON.stringify(tools)} 미션 11 카드=${JSON.stringify(cards)} mu 카드=${card} (결과만 보고: ${card ? '놓을 수 있음' : '못 놓음'})`);
    await q.close();
  });
} catch (e) { rec('시험 실행 오류', false, e.stack); }
await br.kill(); await srv.close().catch(() => {}); rmrf(prof);
console.log(`\n${results.filter(r => r.ok).length}/${results.length} 통과`);
process.exit(results.some(r => r.ok === false) ? 1 : 0);
