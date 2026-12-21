// v4 실행 시험(6~7): 이전(v3) 저장 열기, 3분 연속 주행(손님 많음) 프레임 시간과 draw 배열 수. 사용법: node tests/v4-more.mjs [출력폴더] [soak초]
import * as H from './_v4-head.mjs';
const { ROOT, sleep, rec, results, tmpProfile, rmrf, makeServer, launch, mobile, tap, centerOf, tapHud, openPlay, SNAP, cnt } = H;
const SOAK_S = Number(process.argv[3] || 180);
const PORT = 9100 + Math.floor(Math.random() * 200), BASE = `http://localhost:${PORT}/train-game/`;
const srv = await makeServer(PORT, { root: ROOT });
const prof = tmpProfile('v4m'); const br = await launch(prof);
let saved;
try {
  /* v4에서 만든 저장을 v3 모양(손님 q/c/on 없음, meta.edu 없음)으로 바꿔 새 프로필에 넣고 연다 */
  const t = await br.newTab(); await openPlay(t, BASE, 1280, 800); await sleep(2500);
  await t.eval(`TrainPlay.pause()`);
  saved = await t.eval(`JSON.stringify({w:localStorage.getItem('tg.w.0'),m:localStorage.getItem('tg.meta')})`);
  const n38 = await cnt(t); await t.close();
  const w = JSON.parse(JSON.parse(saved).w); w.st.forEach(s => { delete s.q; delete s.c; }); w.tr.forEach(r => { delete r.on; });
  const m = { v: 1, cur: 0, snd: 1, name: '', seen: {}, mis: {}, fun: {} };
  const p2 = tmpProfile('v3sv'); const b2 = await launch(p2);
  try {
    const t2 = await b2.newTab(); await t2.eval('1'); await mobile(t2, 1280, 800, 1);
    await t2.send('Page.navigate', { url: BASE }); await sleep(2500);
    await t2.eval(`localStorage.clear();localStorage.setItem('tg.w.0',${JSON.stringify(JSON.stringify(w))});localStorage.setItem('tg.meta',${JSON.stringify(JSON.stringify(m))})`);
    await t2.send('Page.reload'); await sleep(2000);
    const slot = await t2.eval(`document.querySelectorAll('.hm-slot').length`);
    await tap(t2, await centerOf(t2, '.hm-green')); await sleep(1200);
    const n = await cnt(t2); const b = JSON.parse(await t2.eval(`JSON.stringify(TrainPlay.game.getBudget())`));
    const dump = JSON.parse(await t2.eval(`JSON.stringify(TrainPlay.riders.dump())`));
    await tapHud(t2, 'go').catch(() => {}); await sleep(3000);
    rec('6 v3 모양 저장(손님/edu 없음)이 v4에서 열림', n === n38 && b && b.rail === 20 && b.obj === 6 && t2.errors.length === 0, `칸=${n}(기대 ${n38}) 개수=${JSON.stringify(b)} 손님덤프=${JSON.stringify(dump).slice(0, 80)} 오류=${JSON.stringify(t2.errors)}`);
    await t2.eval(`TrainPlay.pause()`); await sleep(300);
    const mm = JSON.parse(await t2.eval(`localStorage.getItem('tg.meta')`));
    rec('6 v3 저장을 연 뒤 다시 저장해도 meta 형식 유지', mm.v === 1 && (mm.edu === null || mm.edu.rail === 20), `meta.v=${mm.v} edu=${mm.edu ? 'v' + mm.edu.v + ' rail ' + mm.edu.rail : null}`);
    await t2.close();
  } finally { await b2.kill(); rmrf(p2); }

  /* 7. 연속 주행 */
  const t3 = await br.newTab(); await t3.eval('1'); await openPlay(t3, BASE, 1280, 800); await sleep(1000);
  await t3.eval(`(()=>{var r=TrainPlay.riders;var d={q:[[],[],[]],on:[[]],c:[0,0,0]};var st=TrainPlay.game.stations();for(var i=0;i<3;i++)for(var k=0;k<8;k++)d.q[i].push({k:k%2?'c':'p',l:k%4,to:[st[(i+1)%3].x,st[(i+1)%3].y],s:0});r.load(d);
    window.__calls={waiting:0,leaving:0,floating:0,onboard:0,arrivals:0,elems:0};['waiting','leaving','floating','onboard','arrivals'].forEach(function(n){var f=r[n];r[n]=function(){var o=f.apply(r,arguments);window.__calls[n]++;if(o&&o.length!==undefined)window.__calls.elems+=o.length;return o}});
    window.__dt=[];var last=performance.now();(function loop(){var n=performance.now();window.__dt.push(n-last);last=n;requestAnimationFrame(loop)})();})()`);
  const q0 = await t3.eval(`TrainPlay.riders.dump().q.reduce((a,q)=>a+q.length,0)`);
  if (!(await t3.eval('TrainPlay.game.running'))) await tapHud(t3, 'go');
  const heap0 = await t3.eval(`performance.memory?performance.memory.usedJSHeapSize:0`); let maxWait = 0, maxOn = 0;
  for (let s = 0; s < SOAK_S; s += 5) { await sleep(5000); const o = JSON.parse(await t3.eval(`JSON.stringify({w:TrainPlay.riders.dump().q.reduce((a,q)=>a+q.length,0),on:TrainPlay.riders.onboard(0).length})`)); maxWait = Math.max(maxWait, o.w); maxOn = Math.max(maxOn, o.on); }
  const r = JSON.parse(await t3.eval(`JSON.stringify({dt:window.__dt,c:window.__calls,heap:performance.memory?performance.memory.usedJSHeapSize:0,run:TrainPlay.game.running})`));
  const dt = r.dt.slice(30).sort((a, b) => a - b); const pc = p => dt[Math.min(dt.length - 1, Math.floor(dt.length * p))];
  const frames = r.dt.length;
  rec('7 3분 연속 주행: 프레임 시간', dt.length > 100 && pc(0.95) < 34 && t3.errors.length === 0, `프레임=${frames} p50=${pc(0.5).toFixed(1)}ms p95=${pc(0.95).toFixed(1)}ms p99=${pc(0.99).toFixed(1)}ms 최대=${dt[dt.length - 1].toFixed(1)}ms 50ms초과=${dt.filter(v => v > 50).length}회 기차달림=${r.run} 오류=${JSON.stringify(t3.errors)}`);
  rec('7 힙', true, `${(heap0 / 1e6).toFixed(2)} -> ${(r.heap / 1e6).toFixed(2)} MB (GC 시점에 따라 흔들림), 시작 대기 손님 ${q0}, 최대 대기 ${maxWait}, 최대 탑승 ${maxOn}`);
  const c = r.c; rec('7 draw가 프레임마다 만드는 배열(손님 접근자 호출)', true, `프레임 ${frames}회 동안 호출: ${JSON.stringify(c)} -> 프레임당 호출 ${((c.waiting + c.leaving + c.floating + c.onboard + c.arrivals) / frames).toFixed(2)}회, 반환 원소 ${(c.elems / frames).toFixed(2)}개`);
  await t3.close();
} catch (e) { rec('시험 실행 오류', false, e.stack); }
await br.kill(); await srv.close().catch(() => {}); rmrf(prof);
process.exit(results.some(r => r.ok === false) ? 1 : 0);
