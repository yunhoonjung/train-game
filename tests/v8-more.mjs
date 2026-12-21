// v8 실행 시험(3 오프라인 안내문, 8 오프라인과 v7 저장, 9 3분 주행(분기 포함)). 사용법: node tests/v8-more.mjs [출력폴더] [soak초]
import * as H from './_v4-head.mjs';
import fs from 'node:fs'; import path from 'node:path'; import os from 'node:os';
const { ROOT, sleep, rec, results, tmpProfile, rmrf, makeServer, launch, mobile, tap, centerOf } = H;
const SOAK_S = Number(process.argv[3] || 300);
const PORT = 9100 + Math.floor(Math.random() * 200), BASE = `http://localhost:${PORT}/train-game/`;
const J = async (t, e) => JSON.parse(await t.eval(`JSON.stringify(${e})`));
const waitFor = async (t, expr, ms = 8000) => { for (let i = 0; i < ms / 100; i++) { if (await t.eval(expr).catch(() => false)) return true; await sleep(100); } return false; };
const safe = async (n, fn) => { try { await fn(); } catch (e) { rec(n, false, '시험 오류 ' + e.message.slice(0, 300)); } };
const play = async t => { await waitFor(t, `!!document.querySelector('.hm-green')`); await sleep(500); await tap(t, await centerOf(t, '.hm-green')); await waitFor(t, `typeof TrainPlay!=='undefined'&&!!TrainPlay.game`); await sleep(900); };

// v7 모양 사본: sw.js 캐시 이름만 v7로(옛 서비스 워커 역할)
const OLD = fs.mkdtempSync(path.join(os.tmpdir(), 'tg-v7copy-'));
fs.cpSync(ROOT, OLD, { recursive: true, filter: s => !/[\\/](\.git|tests|docs|node_modules)([\\/]|$)/.test(s) });
fs.writeFileSync(path.join(OLD, 'sw.js'), fs.readFileSync(path.join(OLD, 'sw.js'), 'utf8').replace(/CACHE_VERSION = 'v8'/, "CACHE_VERSION = 'v7'"));
const state = { root: OLD };
const srv = await makeServer(PORT, state);
try {
  /* 8. v7 서비스 워커 설치 -> v8로 교체 -> 서버 끄고 재시작. 3. 안내문 3초 */
  await safe('8 오프라인', async () => {
    const p = tmpProfile('v8off'); const b = await launch(p);
    try {
      const t = await b.newTab(); await t.eval('1'); await mobile(t, 400, 780, 1);
      await t.send('Page.navigate', { url: BASE });
      // 안내문이 보이는 시간 재기
      let tShow = 0, tHide = 0;
      for (let i = 0; i < 300; i++) { const v = await t.eval(`(function(){var e=document.getElementById('ready');return e?!e.hidden:null})()`).catch(() => null); const now = Date.now(); if (v && !tShow) tShow = now; if (!v && tShow && !tHide) { tHide = now; break; } await sleep(50); }
      const keys1 = await t.eval(`caches.keys().then(function(k){return k.join()})`);
      rec('3 오프라인 안내문: 뜨고 약 3초 뒤 사라짐(v7 SW 설치 단계)', tShow > 0 && tHide > 0 && tHide - tShow >= 2700 && tHide - tShow <= 4500, `보인 시간=${tHide - tShow}ms 캐시=${keys1}`);
      // 저장: v7 모양(손님 있음, 분기 sw 없음, meta.edu rail 12)
      await play(t); await sleep(1000); await t.eval(`TrainPlay.pause()`); await sleep(300);
      const w = JSON.parse(await t.eval(`localStorage.getItem('tg.w.0')`)); delete w.sw;
      const m = JSON.parse(await t.eval(`localStorage.getItem('tg.meta')`)); m.edu = { v: 2, cur: 'sprout', rail: 12, obj: 4, kids: {} };
      await t.eval(`localStorage.setItem('tg.w.0',${JSON.stringify(JSON.stringify(w))});localStorage.setItem('tg.meta',${JSON.stringify(JSON.stringify(m))})`);
      const n0 = Object.keys(w).length;
      // v8 파일로 교체
      state.root = ROOT;
      await t.send('Page.reload'); await sleep(1500);
      let keys2 = ''; for (let i = 0; i < 60; i++) { keys2 = await t.eval(`caches.keys().then(function(k){return k.sort().join()})`).catch(() => ''); if (/v8/.test(keys2) && !/v7/.test(keys2)) break; await sleep(500); }
      await t.send('Page.reload'); await sleep(2500);
      const ctl = await t.eval(`navigator.serviceWorker.controller?navigator.serviceWorker.controller.scriptURL:''`);
      const sw5 = await t.eval(`fetch('sw.js').then(function(r){return r.text()}).then(function(s){return /CACHE_VERSION = 'v8'/.test(s)})`);
      rec('8 서비스 워커 v7 -> v8 교체(캐시 v8만 남음)', /v8/.test(keys2) && !/v7/.test(keys2), `캐시=${keys2} 제어 중=${ctl ? 'sw' : '없음'} sw.js v8=${sw5}`);
      await t.close();
      await srv.close();
      const t2 = await b.newTab(); await mobile(t2, 400, 780, 1);
      await t2.send('Page.navigate', { url: BASE }); await play(t2);
      const info = await J(t2, `{n:(function(){var c=0;TrainPlay.game.eachPiece(function(){c++});return c})(),b:TrainPlay.game.getBudget(),sw:TrainPlay.game.dump().sw}`);
      await t2.send('Page.reload'); await sleep(2000);
      const homeOk = await t2.eval(`!!document.querySelector('.hm-root')`);
      await t2.send('Page.navigate', { url: BASE + 'js/missions.js' }); await sleep(800);
      const jsOk = await t2.eval(`document.body.innerText.length>1000`);
      rec('8 서버를 끈 뒤 재시작: 놀기 열림, v7 저장(개수 rail 12, 분기 없음)이 v8에서 열림, 새로고침, 미션 파일 캐시', info.n > 10 && info.b && info.b.rail === 12 && homeOk && jsOk && t2.errors.filter(e => !/ERR_INTERNET|Failed to load|net::/.test(e)).length === 0, `칸=${info.n} 개수=${JSON.stringify(info.b)} 분기=${JSON.stringify(info.sw)} 첫화면=${homeOk} 캐시에서 missions.js=${jsOk} 오류=${JSON.stringify(t2.errors)}`);
      await t2.close();
    } finally { await b.kill(); rmrf(p); }
  });
} finally { await srv.close().catch(() => {}); }

/* 9. 3분 주행(분기 포함): 8자 판에 Y를 놓고 자동 분기를 켠 채 달림 */
state.root = ROOT;
const srv2 = await makeServer(PORT + 1, state); const B2 = `http://localhost:${PORT + 1}/train-game/`;
const prof = tmpProfile('v8soak'); const br = await launch(prof);
if (!process.env.SKIP_SOAK) await safe('9 3분 주행', async () => {
  const t = await br.newTab(); await t.eval('1'); await mobile(t, 1280, 800, 1);
  await t.send('Page.navigate', { url: B2 }); await play(t); await sleep(500);
  await t.eval(`(()=>{var g=TrainPlay.game;g.clear();g.setBudget(null);
    for(var x=56;x<=70;x++)g.place(x,58,'straight',0);
    g.place(56,58,'station',0);g.place(70,58,'station',0);g.place(63,58,'cross',0);g.place(63,57,'straight',1);g.place(63,56,'station',1);[59,60,61,65,66,67].forEach(function(x){g.tapPiece(x,58,'mu')});window.__notes=0;var ps=TrainSound.play;TrainSound.play=function(n){if(/^note/.test(n))window.__notes++;return ps.apply(this,arguments)};window.__heap=[];setInterval(function(){window.__heap.push(performance.memory.usedJSHeapSize)},30000);
    g.startTrain(57,58,3);TrainPlay.resume();
    var r=TrainPlay.riders;var d={q:[[],[],[]],on:[[]],c:[0,0,0]};var st=g.stations();for(var i=0;i<st.length;i++){d.q[i]=[];for(var k=0;k<6;k++)d.q[i].push({k:k%2?'c':'p',l:k%4,to:[st[(i+1)%st.length].x,st[(i+1)%st.length].y],s:0});}r.load(d);
    window.__dt=[];var last=performance.now();(function loop(){var n=performance.now();window.__dt.push(n-last);last=n;requestAnimationFrame(loop)})();
    window.__sw=0;setInterval(function(){if(g.toggleSwitch(63,58)==='now')window.__sw++},4000);})()`);
  await t.eval('TrainPlay.view.goTo(63,57,200,60)'); await sleep(600);
  const placed = await J(t, `{y:TrainPlay.game.get(63,58),st:TrainPlay.game.stations().length,run:TrainPlay.game.running}`);
  const heap0 = await t.eval(`performance.memory?performance.memory.usedJSHeapSize:0`);
  for (let s = 0; s < SOAK_S; s += 5) await sleep(5000);
  const r = await J(t, `{dt:window.__dt,heap:performance.memory?performance.memory.usedJSHeapSize:0,run:TrainPlay.game.running,sw:window.__sw,notes:window.__notes,hh:window.__heap,mu:(function(){var c=0;TrainPlay.game.eachPiece(function(x,y,p){if(p.t==='mu')c++});return c})()}`);
  const dt = r.dt.slice(30).sort((a, b) => a - b); const pc = p => dt[Math.min(dt.length - 1, Math.floor(dt.length * p))];
  rec('9 3분 연속 주행(분기 1개를 4초마다 전환, 손님 18)', dt.length > 100 && pc(0.95) < 34 && t.errors.length === 0, `프레임=${r.dt.length} p50=${pc(0.5).toFixed(1)}ms p95=${pc(0.95).toFixed(1)}ms p99=${pc(0.99).toFixed(1)}ms 최대=${dt[dt.length - 1].toFixed(1)}ms 50ms초과=${dt.filter(v => v > 50).length}회 기차달림=${r.run} 전환 ${r.sw}회 판=${JSON.stringify(placed)} 힙 ${(heap0 / 1e6).toFixed(2)}->${(r.heap / 1e6).toFixed(2)}MB 오류=${JSON.stringify(t.errors)} 음악선로=${r.mu}칸 음이벤트=${r.notes} 힙추이(30초마다 MB)=${(r.hh||[]).map(v=>(v/1e6).toFixed(1)).join(",")}`);
  await t.close();
});
await br.kill(); await srv2.close().catch(() => {}); rmrf(prof); rmrf(OLD);
console.log(`\n${results.filter(r => r.ok).length}/${results.length} 통과`);
process.exit(results.some(r => r.ok === false) ? 1 : 0);
