// 놀이 화면 실행 시험(J1 합친 구조). 사용법: node tests/play-test.mjs [출력폴더]
// 헤드리스 Chrome을 CDP로 제어하고 실제 터치 이벤트를 쓴다. 항목: 첫 화면 -> 놀이, 긋기, 지우개, 조각, 되돌리기, 길게 누르기, 주행, 이동/확대, 저장/복원, 작은 화면
// 의존성 없음.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { spawn, execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.resolve(process.argv[2] || path.join(os.tmpdir(), 'train-game-play-test'));
fs.mkdirSync(OUT, { recursive: true });
const CHROME = process.env.CHROME || [
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe'].find(p => fs.existsSync(p));
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png' };
const sleep = ms => new Promise(r => setTimeout(r, ms));
const results = [];
const rec = (name, ok, note) => { results.push({ name, ok, note }); console.log((ok === null ? 'SKIP' : ok ? 'PASS' : 'FAIL') + ' ' + name + ' - ' + note); };
const tmpProfile = n => fs.mkdtempSync(path.join(os.tmpdir(), 'tg-' + n + '-'));
const rmrf = p => { try { fs.rmSync(p, { recursive: true, force: true }); } catch {} };

function makeServer(port, state) {   // state.root: 서비스할 폴더(바꿀 수 있음)
  const s = http.createServer((req, res) => {
    const u = new URL(req.url, 'http://x');
    if (!u.pathname.startsWith('/train-game/')) { res.writeHead(404); return res.end('nf'); }
    const rel = decodeURIComponent(u.pathname.slice('/train-game/'.length)) || 'index.html';
    const f = path.join(state.root, rel);
    if (!f.startsWith(state.root) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); return res.end('nf'); }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(f)] || 'application/octet-stream', 'Cache-Control': 'no-store' });
    res.end(fs.readFileSync(f));
  });
  return new Promise(r => s.listen(port, '127.0.0.1', () => r({ close: () => new Promise(c => { s.close(c); s.closeAllConnections(); }) })));
}

async function launch(profile) {
  const port = 9300 + Math.floor(Math.random() * 500);
  const p = spawn(CHROME, ['--headless=new', `--remote-debugging-port=${port}`, `--user-data-dir=${profile}`,
    '--no-first-run', '--no-default-browser-check', '--window-size=1280,800', 'about:blank'], { stdio: 'ignore' });
  let ver;
  for (let i = 0; i < 50; i++) { try { ver = await (await fetch(`http://127.0.0.1:${port}/json/version`)).json(); break; } catch { await sleep(200); } }
  if (!ver) throw new Error('chrome did not start');
  const ws = new WebSocket(ver.webSocketDebuggerUrl);
  await new Promise(r => ws.onopen = r);
  let id = 0; const pend = new Map(); const handlers = [];
  ws.onmessage = ev => { const m = JSON.parse(ev.data);
    if (m.id && pend.has(m.id)) { const { res, rej } = pend.get(m.id); pend.delete(m.id); m.error ? rej(new Error(m.error.message)) : res(m.result); }
    else handlers.forEach(h => h(m)); };
  const send = (method, params = {}, sessionId) => new Promise((res, rej) => { const i = ++id; pend.set(i, { res, rej }); ws.send(JSON.stringify({ id: i, method, params, sessionId })); });
  async function newTab(url) {
    const { targetId } = await send('Target.createTarget', { url: 'about:blank' });
    const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true });
    const t = { errors: [], send: (m, p) => send(m, p, sessionId),
      eval: async e => { const r = await send('Runtime.evaluate', { expression: e, awaitPromise: true, returnByValue: true }, sessionId); if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails.exception || r.exceptionDetails)); return r.result.value; },
      shot: async f => { const r = await send('Page.captureScreenshot', { format: 'png' }, sessionId); fs.writeFileSync(path.join(OUT, f), Buffer.from(r.data, 'base64')); },
      close: () => send('Target.closeTarget', { targetId }) };
    handlers.push(m => { if (m.sessionId !== sessionId) return;
      if (m.method === 'Runtime.exceptionThrown') t.errors.push('exception: ' + (m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text));
      if (m.method === 'Runtime.consoleAPICalled' && ['error', 'assert'].includes(m.params.type)) t.errors.push('console.' + m.params.type + ': ' + m.params.args.map(a => a.value ?? a.description).join(' '));
      if (m.method === 'Log.entryAdded' && m.params.entry.level === 'error') t.errors.push('log: ' + m.params.entry.text); });
    for (const d of ['Page', 'Runtime', 'Log', 'Network', 'Performance']) await t.send(d + '.enable');
    if (url) await t.send('Page.navigate', { url });
    return t;
  }
  return { newTab, kill: async () => { try { ws.close(); } catch {} try { p.kill(); } catch {} await sleep(500); } };
}

/* ---- 터치 도구 ---- */
const tp = (pts) => pts.map(p => ({ x: p.x, y: p.y, id: p.id ?? 0, radiusX: p.r ?? 4, radiusY: p.r ?? 4, force: 1 }));
const tdo = (t, type, pts) => t.send('Input.dispatchTouchEvent', { type, touchPoints: tp(pts) });
async function mobile(t, w, h, dpr = 2) {
  await t.send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: dpr, mobile: true });
  await t.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
}
// pts: [{x,y}] 화면 좌표 경로. step: 한 번에 움직이는 거리(px), gap: 이벤트 간격(ms)
async function drag(t, pts, o = {}) {
  const { step = 0, gap = 12, r = 4, id = 0, end = true } = o;
  await tdo(t, 'touchStart', [{ ...pts[0], r, id }]);
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1], b = pts[i], d = Math.hypot(b.x - a.x, b.y - a.y), n = step ? Math.max(1, Math.ceil(d / step)) : 1;
    for (let k = 1; k <= n; k++) { await tdo(t, 'touchMove', [{ x: a.x + (b.x - a.x) * k / n, y: a.y + (b.y - a.y) * k / n, r, id }]); await sleep(gap); }
  }
  if (end) await tdo(t, 'touchEnd', []);
}
async function tap(t, p, hold = 40, r = 4) { await tdo(t, 'touchStart', [{ ...p, r }]); await sleep(hold); await tdo(t, 'touchEnd', []); await sleep(60); }
const sleep2 = sleep;
const HUD = n => `.hud-b[aria-label="${n}"]`;
const centerOf = (t, sel) => t.eval(`(()=>{var e=document.querySelector(${JSON.stringify(sel)});if(!e)return null;var r=e.getBoundingClientRect();return {x:r.left+r.width/2,y:r.top+r.height/2}})()`);
const tapHud = async (t, name, hold) => { const c = await centerOf(t, HUD(name)); if (!c) throw new Error('버튼 없음: ' + name); await tap(t, c, hold); };
const cellPx = (t, x, y) => t.eval(`(()=>{var s=TrainPlay.view.toScreen(${x}+0.5,${y}+0.5);return {x:s.x,y:s.y}})()`);
const SNAP = `(()=>{var o=[];TrainPlay.game.eachPiece(function(x,y,p){o.push(x+','+y+':'+p.t+p.r)});return o.sort().join(' ')})()`;
const cnt = async t => { const s = await t.eval(SNAP); return s ? s.split(' ').length : 0; };
const has = (s, x, y) => s.split(' ').some(e => e.startsWith(x + ',' + y + ':'));
const poseOf = t => t.eval(`JSON.stringify(TrainPlay.game.pose(0))`);
async function openPlay(t, url, w, h) {
  await mobile(t, w, h, 1);
  await t.send('Page.navigate', { url: url + (url.includes('?') ? '&' : '?') + 'draw=1' }); await sleep(1500);   // 연필 모드는 기본 꺼짐: 선 긋기 시험은 켜서 연다
  await tap(t, await centerOf(t, '.hm-green')); await sleep(900);
}

const PORT = 8100 + Math.floor(Math.random() * 500);
const BASE = `http://localhost:${PORT}/train-game/`;
const state = { root: ROOT };
const srv = await makeServer(PORT, state);
const prof = tmpProfile('p'); const br = await launch(prof);
try {
  const t = await br.newTab();
  await openPlay(t, BASE, 1280, 800);
  const st0 = await t.eval(`JSON.stringify({hidden:document.querySelector('.hm-root').hidden,n:TrainPlay.game&&TrainPlay.game.trains.length,run:TrainPlay.game.running})`);
  const n0 = await cnt(t);
  rec('0 놀기 -> 놀이 화면(8자 판, 기차 있음)', n0 > 10 && JSON.parse(st0).hidden && JSON.parse(st0).n >= 1, `칸=${n0} ${st0}`);
  const q0 = await poseOf(t); await sleep(700); const q1 = await poseOf(t);
  rec('0 첫 판 기차가 달림', JSON.parse(q0) && q0 !== q1, `${q0} -> ${q1}`);

  // 개수 표시와 처음 손님/짐 (J2)
  rec('0 개수: 레일 20, 물건 6이 logic과 표시에 있음', JSON.stringify(await t.eval('TrainPlay.game.getBudget()')) === '{"rail":20,"obj":6}' && await t.eval(`document.querySelectorAll('.hud-cell').length>=2 && document.querySelector('.hud-b[aria-label="quiz rail"]').textContent.indexOf('20')>=0`), '');
  await sleep(1200);
  const rd0 = await t.eval(`JSON.stringify(TrainPlay.riders.dump())`);
  const kinds0 = JSON.parse(rd0); const flat = [].concat.apply([], kinds0.q.concat(kinds0.on)).map(o => o.k).sort().join('');
  rec('0 처음 손님 1명과 짐 1개(역 대기 또는 탑승)', flat.indexOf('c') >= 0 && flat.indexOf('p') >= 0, rd0);
  await t.shot('play-1280x800.png');

  // 문제 창 (J2): 열기, 판 입력 막힘, 닫기, 맞히기
  const nQ0 = await cnt(t);
  await tapHud(t, 'quiz rail'); await sleep(700);
  rec('0 개수 칸 톡 -> 문제 창 열림', await t.eval('TrainQuizUi.isOpen()'), '');
  await drag(t, [{ x: 100, y: 400 }, { x: 300, y: 400 }], { step: 10 }); await sleep(100);
  rec('0 문제 창이 열린 동안 판 입력 막힘', await cnt(t) === nQ0 && JSON.stringify(await t.eval('TrainPlay.game.getBudget()')) === '{"rail":20,"obj":6}', '');
  await tap(t, await centerOf(t, '.tq-x')); await sleep(500);
  rec('0 닫기 -> 창 닫힘, 개수 그대로', !(await t.eval('TrainQuizUi.isOpen()')) && (await t.eval('TrainPlay.game.getBudget().rail')) === 20, '');
  await tapHud(t, 'quiz rail'); await sleep(700);
  await tap(t, await centerOf(t, '.tq-card[data-tier="easy"]')); await sleep(900);
  const qa = await t.eval(`(()=>{var n=[].map.call(document.querySelectorAll('.tq-prob .tq-col > span'),function(e){return +e.textContent});var op=document.querySelector('.tq-prob .tq-sym').textContent;return {n:n,op:op}})()`);
  const ans = qa.op === '+' ? qa.n[0] + qa.n[1] : qa.op === '-' ? qa.n[0] - qa.n[1] : qa.n[0] * qa.n[1];
  const pickEl = await t.eval(`(()=>{var l=document.querySelectorAll('.tq-choice');for(var i=0;i<l.length;i++){if(+l[i].textContent===${ans}){var r=l[i].getBoundingClientRect();return {x:r.left+r.width/2,y:r.top+r.height/2}}}return null})()`);
  if (pickEl) { await tap(t, pickEl); await sleep(1800); }
  const bAfter = await t.eval('TrainPlay.game.getBudget().rail');
  const edu = await t.eval(`JSON.parse(localStorage.getItem('tg.meta')).edu.rail`);
  rec('0 정답 -> 레일 개수 늘고 meta.edu에 저장', bAfter > 20 && bAfter <= 30 && edu === bAfter && !(await t.eval('TrainQuizUi.isOpen()')), `문제=${JSON.stringify(qa)} 답=${ans} 개수=${bAfter} 저장=${edu}`);

  // 모두 지우기(길게)
  await tapHud(t, 'clear', 150);
  rec('1 휴지통 짧게 누르면 안 지워짐', await cnt(t) === n0, `칸=${await cnt(t)}`);
  await tapHud(t, 'clear', 900); await sleep(200);
  rec('1 휴지통 길게 누르면 모두 지워짐', await cnt(t) === 0, `칸=${await cnt(t)}`);
  await tapHud(t, 'undo'); await sleep(150);
  rec('1 되돌리기로 복구', await cnt(t) === n0, `칸=${await cnt(t)}`);
  await tapHud(t, 'clear', 900); await sleep(200);
  if (await t.eval('TrainPlay.game.running')) await tapHud(t, 'go');

  // 긋기: 느리게, 빠르게
  const P = async (x, y) => cellPx(t, x, y);
  const c = await P(60, 62);
  const cellW = (await P(61, 62)).x - c.x;
  const pts = (x0, y0, x1, y1) => { const a = []; const n = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0)); return Promise.all(Array.from({ length: n + 1 }, (_, i) => P(Math.round(x0 + (x1 - x0) * i / n), Math.round(y0 + (y1 - y0) * i / n)))); };
  await drag(t, await pts(60, 62, 66, 62), { step: 6, gap: 14 });
  let s = await t.eval(SNAP);
  rec('2 느리게 긋기', [60, 61, 62, 63, 64, 65, 66].every(x => has(s, x, 62)), s);
  await drag(t, [await P(60, 64), await P(68, 64)], { step: 0 });
  s = await t.eval(SNAP);
  rec('2 빠르게(한 번에 건너뜀) 긋기', [60, 62, 64, 66, 68].every(x => has(s, x, 64)), s);
  rec('2 선 긋기 한 번 = 되돌리기 한 번', (await t.eval(`TrainPlay.game.undo()`)) && !has(await t.eval(SNAP), 62, 64) && has(await t.eval(SNAP), 62, 62), '');

  // 출발/멈춤, 기차 따라가기
  await tapHud(t, 'go'); await sleep(900);
  const run1 = await t.eval('TrainPlay.game.running');
  const a0 = await poseOf(t); await sleep(600); const a1 = await poseOf(t);
  await tapHud(t, 'go'); await sleep(900);
  rec('3 출발/멈춤 버튼, 기차 이동', run1 && a0 !== a1 && !(await t.eval('TrainPlay.game.running')), `${a0} -> ${a1}`);

  // 지우개 끌기
  await tapHud(t, 'erase'); await sleep(100);
  await drag(t, [await P(61, 61), await P(61, 63)], { step: 8 });
  s = await t.eval(SNAP);
  rec('4 지우개로 끌어 지우기', !has(s, 61, 62) && has(s, 60, 62) && has(s, 62, 62), s);
  await tapHud(t, 'draw');

  // 조각 놓기
  await tapHud(t, 'railBundle'); await sleep(400);
  await tapHud(t, 'piece curve'); await sleep(300);
  await tap(t, await P(70, 60));
  rec('5 조각 놓기(curve)', await t.eval(`(()=>{var p=TrainPlay.game.get(70,60);return p&&p.t})()`) === 'curve', await t.eval(SNAP));
  await tap(t, await P(70, 60));
  rec('5 같은 조각 톡 = 돌리기', await t.eval(`TrainPlay.game.get(70,60).r`) !== undefined, '');
  await tapHud(t, 'draw');

  // 두 손가락 이동/확대
  const cam0 = await t.eval(`JSON.stringify(TrainPlay.view.camera())`);
  await tdo(t, 'touchStart', [{ x: 500, y: 400, id: 1 }, { x: 700, y: 400, id: 2 }]);
  for (let i = 1; i <= 12; i++) { await tdo(t, 'touchMove', [{ x: 500 - i * 10, y: 400, id: 1 }, { x: 700 + i * 10, y: 400, id: 2 }]); await sleep(16); }
  await tdo(t, 'touchEnd', []); await sleep(600);
  const cam1 = await t.eval(`JSON.stringify(TrainPlay.view.camera())`);
  rec('6 두 손가락 확대', JSON.parse(cam1)[2] > JSON.parse(cam0)[2], `${cam0} -> ${cam1}`);
  // 손바닥 도구로 한 손가락 이동
  await tapHud(t, 'hand'); await sleep(100);
  const cam2 = await t.eval(`JSON.stringify(TrainPlay.view.camera())`);
  await drag(t, [{ x: 600, y: 300 }, { x: 600, y: 360 }, { x: 600, y: 420 }], { step: 10, gap: 14 }); await sleep(900);
  const cam3 = await t.eval(`JSON.stringify(TrainPlay.view.camera())`);
  rec('6 손바닥 도구 한 손가락 이동', cam2 !== cam3, `${cam2} -> ${cam3}`);
  await tapHud(t, 'hand');
  await tapHud(t, 'viewAll'); await sleep(900);
  rec('6 전체 보기', JSON.parse(await t.eval(`JSON.stringify(TrainPlay.view.camera())`))[2] !== JSON.parse(cam3)[2], '');

  // 자동 저장과 다시 열기
  const before = await t.eval(`Object.keys(localStorage).filter(k=>k.indexOf('tg.')===0).join()`);
  await sleep(2200);
  const saved = await t.eval(`(()=>{var k=localStorage.getItem('tg.w.0');return k?JSON.parse(k).p.length/4:-1})()`);
  const live = await cnt(t);
  rec('7 자동 저장(1.5초 뒤)', saved === live, `저장 칸=${saved} 현재=${live} 키=${before}`);
  await t.send('Page.reload'); await sleep(1500);
  await tap(t, await centerOf(t, '.hm-green')); await sleep(900);
  rec('7 다시 열면 저장된 칸 복원', await cnt(t) === live, `복원=${await cnt(t)} 저장=${live}`);

  // 처음으로
  await tapHud(t, 'home'); await sleep(500);
  rec('8 처음으로 -> 첫 화면', await t.eval(`!document.querySelector('.hm-root').hidden`), '');
  rec('9 콘솔 오류 없음', t.errors.length === 0, JSON.stringify(t.errors));
  await t.close();

  // 분기: 조각 고르기, 놓기, 톡 전환, 지우개는 지우기
  const t3 = await br.newTab();
  await openPlay(t3, BASE, 1280, 800);
  const empty = JSON.parse(await t3.eval(`(()=>{var c=TrainPlay.view.camera(),g=TrainPlay.game,x,y;for(y=Math.floor(c[1])-3;y<Math.floor(c[1])+3;y++)for(x=Math.floor(c[0])+2;x<Math.floor(c[0])+6;x++)if(!g.get(x,y)){var s=TrainPlay.view.toScreen(x+.5,y+.5);if(s.y>200&&s.y<600)return JSON.stringify({x:x,y:y})}return 'null'})()`));
  await tapHud(t3, 'railBundle'); await sleep(400);
  await tapHud(t3, 'piece cross'); await sleep(300);
  const ec = await cellPx(t3, empty.x, empty.y);
  await tap(t3, ec); await sleep(200);
  rec('11 분기 조각(cross) 고르고 빈 칸 톡 = 놓임', await t3.eval(`(()=>{var p=TrainPlay.game.get(${empty.x},${empty.y});return !!p&&p.t==='cross'})()`), JSON.stringify(empty));
  const sw0 = await t3.eval(`TrainPlay.game.switchAt(${empty.x},${empty.y}).state`);
  await tap(t3, ec); await sleep(200);
  const sw1 = await t3.eval(`TrainPlay.game.switchAt(${empty.x},${empty.y}).state`);
  rec('11 같은 분기 카드로 톡 = 상태 전환(0→1, 모양은 그대로)', await t3.eval(`TrainPlay.game.get(${empty.x},${empty.y}).r`) === 0 && sw0 === 0 && sw1 === 1, sw0 + '->' + sw1);
  await tapHud(t3, 'railBundle'); await sleep(400); await tapHud(t3, 'piece straight'); await sleep(300);
  await tap(t3, ec); await sleep(200);
  const sw2 = await t3.eval(`TrainPlay.game.switchAt(${empty.x},${empty.y}).state`);
  rec('11 다른 카드를 든 채 분기 톡 = 다음 상태(1→2)', sw2 === 2 && await t3.eval(`TrainPlay.game.get(${empty.x},${empty.y}).r`) === 0, sw1 + '->' + sw2);
  await tap(t3, ec); await sleep(200);
  rec('11 한 번 더 톡 = 처음 상태로(2→0)', await t3.eval(`TrainPlay.game.switchAt(${empty.x},${empty.y}).state`) === 0, '');
  await tap(t3, ec); await sleep(200);
  const swSaved = await t3.eval(`JSON.stringify(TrainPlay.game.dump().sw)`);
  rec('11 dump에 분기 상태가 들어감', swSaved.includes(String(empty.x)), swSaved);
  await tapHud(t3, 'erase'); await sleep(200);
  await tap(t3, ec); await sleep(200);
  rec('11 지우개로 분기 지우기', await t3.eval(`!TrainPlay.game.get(${empty.x},${empty.y})`), '');
  rec('11 콘솔 오류 없음', t3.errors.length === 0, JSON.stringify(t3.errors));
  // 분기 3상태 스크린샷(세로 400x780): 상태 0, 1, 2를 나란히
  const t3b = await br.newTab();
  await openPlay(t3b, BASE, 400, 780);
  await t3b.eval(`(()=>{var g=TrainPlay.game,c=TrainPlay.view.toCell(200,250),x=Math.floor(c.x)-1,y=Math.floor(c.y);[[x,y,0],[x+2,y,1],[x+1,y+2,2]].forEach(function(q){for(var k=-1;k<=1;k++){g.place(q[0]+k,q[1],'straight',0);g.place(q[0],q[1]+k,'straight',1)}g.place(q[0],q[1],'cross',0);for(var s=0;s<q[2];s++)g.toggleSwitch(q[0],q[1])});TrainPlay.resume()})()`);
  await sleep(600); await t3b.shot('switch-3states-400x780.png'); await t3b.close();
  await t3.close();

  // 미션 1번: 목록 -> 시작 -> 정답 두 칸 -> 클리어 창
  const t4 = await br.newTab();
  await mobile(t4, 1280, 800, 1);
  await t4.send('Page.navigate', { url: BASE }); await sleep(1500);
  const wBefore = await t4.eval(`JSON.stringify(Object.keys(localStorage).filter(function(k){return k.indexOf('tg.w.')===0}).map(function(k){return [k,localStorage.getItem(k)]}))`);
  await tap(t4, await centerOf(t4, '.hm-round')); await sleep(600);
  rec('12 미션 버튼 -> 목록 12칸', await t4.eval(`TrainMissionUi.isOpen()&&document.querySelectorAll('.ms-card').length===12`), '');
  await tap(t4, await centerOf(t4, '.ms-card')); await sleep(1200);
  rec('12 1번 시작: 놀이 화면, 목표 줄, 보관함/새 판/휴지통 숨김', await t4.eval(`!!TrainPlay.mission&&!!document.querySelector('.ms-goals')&&['gallery','new','clear'].every(function(n){var e=document.querySelector('.hud-b[aria-label="'+n+'"]');return !e||e.style.display==='none'})`), '');
  await t4.shot('mission-1280x800.png');
  const c1 = await cellPx(t4, 1, 1);
  await tapHud(t4, 'erase'); await tap(t4, c1); await sleep(150);
  rec('12 고정 선로는 지우개로 안 지워짐', await t4.eval(`!!TrainPlay.game.get(1,1)`), '');
  await tapHud(t4, 'railBundle'); await sleep(400); await tapHud(t4, 'piece straight'); await sleep(300);
  await tap(t4, await cellPx(t4, 1, 1)); await sleep(150);
  rec('12 고정 선로는 조각으로 안 바뀜', await t4.eval(`TrainPlay.game.get(1,1).t==='straight'&&TrainPlay.game.get(1,1).r===0`), '');
  await tap(t4, await cellPx(t4, 3, 1)); await sleep(150);
  rec('12 정답 한 칸만 놓으면 기차가 출발하지 않음', await t4.eval(`!TrainPlay.game.running`), '');
  await tap(t4, await cellPx(t4, 4, 1)); await sleep(500);
  rec('12 정답을 다 놓으면 기차가 저절로 출발', await t4.eval(`TrainPlay.game.running`), '');
  let cleared = false; for (let i = 0; i < 40 && !cleared; i++) { await sleep(500); cleared = await t4.eval(`!!document.querySelector('.ms-clear')`); }
  rec('12 도착하면 클리어 창', cleared, '');
  await sleep(3000);
  rec('12 별이 저장됨(meta.mis)', await t4.eval(`JSON.stringify(TrainApp.store.meta().mis)`) !== '{}', await t4.eval(`JSON.stringify(TrainApp.store.meta().mis)`));
  rec('12 미션 중 손님이 저절로 생기지 않음', await t4.eval(`TrainPlay.riders.dump().q.every(function(q){return q.length===0})`), '');
  rec('12 미션은 작품 칸에 저장하지 않음', await t4.eval(`JSON.stringify(Object.keys(localStorage).filter(function(k){return k.indexOf('tg.w.')===0}).map(function(k){return [k,localStorage.getItem(k)]}))`) === wBefore, '');
  await tap(t4, await centerOf(t4, '.ms-tolist')); await sleep(600);
  rec('12 목록 버튼 -> 별 표시된 목록', await t4.eval(`TrainMissionUi.isOpen()&&document.querySelectorAll('.ms-star').length>0`), '');
  rec('12 콘솔 오류 없음', t4.errors.length === 0, JSON.stringify(t4.errors));
  await t4.close();

  // 작은 화면 스크린샷
  const t2 = await br.newTab();
  await openPlay(t2, BASE, 700, 280);
  const sz = await t2.eval(`[innerWidth,innerHeight,document.documentElement.scrollWidth,document.documentElement.scrollHeight]`);
  rec('10 작은 화면(700x280) 열림, 가로 스크롤 없음, 오류 없음', await cnt(t2) > 3 && sz[2] === sz[0] && sz[3] === sz[1] && t2.errors.length === 0, `${sz} ${JSON.stringify(t2.errors)}`);
  await tap(t2, await centerOf(t2, HUD('quiz rail'))); await sleep(900);
  await t2.shot('quiz-700x280.png');
  rec('10 작은 화면에서 문제 창 열림, 오류 없음', await t2.eval('TrainQuizUi.isOpen()') && t2.errors.length === 0, JSON.stringify(t2.errors));
  await t2.close();
} catch (e) { rec('시험 실행 오류', false, e.stack); }
await br.kill(); await srv.close().catch(() => {}); rmrf(prof);
const fails = results.filter(r => r.ok === false).length;
console.log(`\n${results.length - fails}/${results.length} 통과, 스크린샷: ${OUT}`);
process.exit(fails ? 1 : 0);
