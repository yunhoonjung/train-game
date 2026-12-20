// 놀이 화면(2단계) 실행 시험. 사용법: node tests/play-test.mjs [출력폴더]
// 헤드리스 Chrome을 CDP로 직접 제어한다. 실제 터치 이벤트(Input.dispatchTouchEvent)와 모바일 에뮬레이션을 쓴다. 의존성 없음.
// 항목: 터치 선 긋기, 조각 놓기/지우개/되돌리기/길게 누르기, 주행, 굵은 접촉, 쥔 손가락, 화면 크기, 성능, v1->v2 업데이트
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
const center = (t, sel) => t.eval(`(()=>{var r=document.querySelector(${JSON.stringify(sel)}).getBoundingClientRect();return {x:r.left+r.width/2,y:r.top+r.height/2}})()`);
const tapSel = async (t, sel, hold) => tap(t, await center(t, sel), hold);
const GEO = `(()=>{var r=document.getElementById('boardCanvas').getBoundingClientRect(),W=Math.floor(r.width),H=Math.floor(r.height),c=Math.max(8,Math.floor(Math.min((W-12)/12,(H-12)/7)));return {l:r.left,t:r.top,cell:c,ox:Math.floor((W-c*12)/2),oy:Math.floor((H-c*7)/2)}})()`;
async function geo(t) { const g = await t.eval(GEO); return { ...g, cp: (x, y) => ({ x: g.l + g.ox + (x + 0.5) * g.cell, y: g.t + g.oy + (y + 0.5) * g.cell }) }; }
const SNAP = `(()=>{var o=[];TrainPlay.game.eachPiece(function(x,y,p){o.push(x+','+y+':'+p.t+p.r)});return o.sort().join(' ')})()`;
const snap = t => t.eval(SNAP);
const cnt = async t => { const s = await snap(t); return s ? s.split(' ').length : 0; };
const has = (s, x, y) => s.split(' ').some(e => e.startsWith(x + ',' + y + ':'));
const clearAll = t => t.eval(`TrainPlay.game.stopTrain();TrainPlay.game.clear();1`);
const poseOf = t => t.eval(`JSON.stringify(TrainPlay.game.pose(0))`);
async function openPlay(t, url, w, h) {
  await mobile(t, w, h);
  await t.send('Page.navigate', { url }); await sleep(1500);
  await tapSel(t, '#start'); await sleep(500);
}
const path4 = pts => pts; // 읽기 쉽게

const PORT = 8100 + Math.floor(Math.random() * 500);
const BASE = `http://localhost:${PORT}/train-game/`;
const state = { root: ROOT };
const srv = await makeServer(PORT, state);
const prof = tmpProfile('p'); const br = await launch(prof);
try {
  const t = await br.newTab();
  await openPlay(t, BASE, 1280, 800);
  await t.shot('p-start.png');
  let g = await geo(t);
  rec('0 놀이 화면 열림', await t.eval(`document.body.className`) === 'play' && g.cell > 20, `cell=${g.cell} errors=${t.errors.length}`);
  {
    const n0 = await cnt(t), st = await t.eval(`TrainPlay.game.running`);
    const q0 = await poseOf(t); await sleep(600); const q1 = await poseOf(t);
    await tapSel(t, '#bUndo'); await sleep(150);
    const n1 = await cnt(t);
    rec('0 처음 열면 시작 고리(10칸)가 있고 기차가 달리며, 되돌리기로 사라지지 않음', n0 === 10 && st && q0 !== 'null' && q0 !== q1 && n1 === 10, `칸=${n0} 달림=${st} 되돌린 뒤 칸=${n1}`);
  }
  await clearAll(t);
  const R = (x, y) => g.cp(x, y);
  const row = (y, x0, x1) => { const a = []; for (let x = x0; x <= x1; x++) a.push(R(x, y)); return a; };

  /* ===== 2 터치 선 긋기 ===== */
  await clearAll(t);
  await drag(t, [R(1, 3), R(6, 3)], { step: 5, gap: 16 });
  let s = await snap(t);
  rec('2 느리게 긋기', [1, 2, 3, 4, 5, 6].every(x => has(s, x, 3)), s);

  await clearAll(t);
  await drag(t, [R(1, 1), R(9, 1)], { step: 0 });
  s = await snap(t);
  rec('2 빠르게(한 번에 8칸 건너뜀) 긋기', [1, 2, 3, 4, 5, 6, 7, 8].every(x => has(s, x, 1)), s);
  await clearAll(t);
  await drag(t, [R(1, 1), R(6, 5)], { step: 0 });
  s = await snap(t);
  rec('2 빠르게 대각선 건너뜀: 이어진 선로', await t.eval(`(()=>{var g=TrainPlay.game,n=0;g.eachPiece(function(){n++});return n>=9&&g.startTrain()})()`), s);

  await clearAll(t);
  const fig8 = [[1,3],[5,3],[5,5],[3,5],[3,1],[1,1],[1,3]].map(([x, y]) => R(x, y));
  await drag(t, fig8, { step: 14, gap: 6 });
  s = await snap(t);
  rec('2 8자(교차) 긋기: (3,3)이 교차 조각', /3,3:cross/.test(s), s);
  await t.eval(`TrainPlay.game.startTrain()`);
  await sleep(300);
  const p0 = await poseOf(t); await sleep(1200); const p1 = await poseOf(t);
  rec('2 8자 위에서 기차 주행', p0 !== 'null' && p1 !== 'null' && p0 !== p1, `${p0} -> ${p1}`);
  await clearAll(t);

  const loop = [[2,2],[6,2],[6,5],[2,5],[2,2]].map(([x, y]) => R(x, y));
  await drag(t, loop, { step: 14, gap: 6 });
  s = await snap(t);
  const closed = await t.eval(`(()=>{var g=TrainPlay.game,ok=true,n=0;g.eachPiece(function(x,y,p,l){n++});return n})()`);
  rec('2 고리 닫기: 둘레 14칸, 오류 없음', closed === 14 && t.errors.length === 0, `칸=${closed} ${s}`);
  await t.eval(`TrainPlay.game.startTrain()`); await sleep(2500);
  const lp = await t.eval(`(()=>{var g=TrainPlay.game,p=g.pose(0);var c=g.get(Math.floor(p.x),Math.floor(p.y));return !!c})()`);
  rec('4 고리 주행(2.5초 뒤에도 선로 위)', lp, await poseOf(t));
  await clearAll(t);

  // 판 밖으로 나갔다 돌아오기
  await drag(t, [R(8, 3), { x: g.l + g.ox + 12 * g.cell + 4, y: R(8, 3).y }, { x: 1275, y: R(8, 3).y }, { x: 1275, y: R(8, 3).y + 200 }, R(8, 5), R(5, 5)], { step: 12, gap: 8 });
  s = await snap(t);
  const conn = await t.eval(`(()=>{var cs=[];TrainPlay.game.eachPiece(function(x,y){cs.push([x,y])});var seen={},q=[cs[0]];seen[cs[0]]=1;var k=0;while(q.length){var c=q.pop();k++;cs.forEach(function(d){if(!seen[d]&&Math.abs(d[0]-c[0])+Math.abs(d[1]-c[1])===1){seen[d]=1;q.push(d)}})}return k===cs.length})()`);
  rec('2 판 밖으로 나갔다 돌아오기: 이어진 선, 오류 없음', conn && t.errors.length === 0, s);
  await clearAll(t);

  // touchcancel
  await drag(t, [R(1, 3), R(2, 3), R(3, 3)], { step: 8, end: false });
  const mid = await cnt(t);
  await tdo(t, 'touchCancel', []);
  await sleep(100);
  const afterC = await cnt(t);
  rec('2 touchcancel: 긋던 선 버림, 이후 새로 긋기 가능', mid > 0 && afterC === 0 && (await drag(t, [R(1, 4), R(4, 4)], { step: 8 }), await cnt(t)) >= 4, `중간=${mid} 취소후=${afterC} 오류=${t.errors.length}`);
  await clearAll(t);

  // 두 번째 손가락
  await t.eval(`window.__pe=[];['pointerdown','pointerup','pointercancel','lostpointercapture','gotpointercapture'].forEach(function(n){document.getElementById('boardCanvas').addEventListener(n,function(e){__pe.push(n+':'+e.pointerId+(e.isPrimary?'P':''))},true)})`);
  await tdo(t, 'touchStart', [{ ...R(1, 2), id: 0 }]);
  for (let i = 1; i <= 20; i++) await tdo(t, 'touchMove', [{ x: R(1, 2).x + i * 8, y: R(1, 2).y, id: 0 }]);
  const f0 = { x: R(1, 2).x + 160, y: R(1, 2).y };
  await tdo(t, 'touchStart', [f0, { ...R(8, 5), id: 1 }]);
  for (let i = 1; i <= 15; i++) await tdo(t, 'touchMove', [f0, { x: R(8, 5).x - i * 20, y: R(8, 5).y, id: 1 }]);
  await tdo(t, 'touchEnd', [{ x: R(8, 5).x - 300, y: R(8, 5).y, id: 1 }]);
  const row5 = (await snap(t)).split(' ').filter(e => e.split(',')[1].startsWith('5')).length;
  for (let i = 1; i <= 20; i++) await tdo(t, 'touchMove', [{ x: f0.x + i * 8, y: f0.y, id: 0 }]);
  await tdo(t, 'touchEnd', []);
  s = await snap(t);
  rec('2 긋는 중 두 번째 손가락: 무시, 첫 손가락 계속', row5 === 0 && has(s, 1, 2) && has(s, 4, 2), `둘째 손가락이 그은 칸=${row5} ${s} 이벤트=${await t.eval('__pe.join()')}`);
  await clearAll(t);

  /* ===== 3 조각 놓기 등 ===== */
  await tapSel(t, '#bPiece'); await sleep(200);
  const names = await t.eval(`[...document.querySelectorAll('#barPiece .btn')].map(b=>b.getAttribute('data-t'))`);
  let ok5 = names.length === 5;
  const placed = [];
  for (let i = 0; i < names.length; i++) {
    await g.cp; g = await geo(t);
    await tapSel(t, `#barPiece .btn[data-t="${names[i]}"]`);
    await tap(t, g.cp(1 + i * 2, 1));
    placed.push(await t.eval(`(()=>{var p=TrainPlay.game.get(${1 + i * 2},1);return p&&p.t})()`));
  }
  rec('3 조각 5종 놓기', ok5 && placed.join() === names.join(), `팔레트=${names} 놓인 것=${placed}`);
  g = await geo(t);
  await tapSel(t, `#barPiece .btn[data-t="curve"]`);
  const cx = 1 + names.indexOf('curve') * 2;
  const r0 = await t.eval(`TrainPlay.game.get(${cx},1).r`);
  await tap(t, g.cp(cx, 1));
  const r1 = await t.eval(`TrainPlay.game.get(${cx},1).r`);
  rec('3 같은 조각 탭=돌리기', r1 !== r0, `r ${r0}->${r1}`);
  await tapSel(t, `#barPiece .btn[data-t="tunnel"]`);
  await tap(t, g.cp(cx, 1));
  rec('3 다른 조각 탭=바꾸기', await t.eval(`TrainPlay.game.get(${cx},1).t`) === 'tunnel', '');
  // 조각 모드에서 끌기는 그리지 않는다
  const before = await cnt(t);
  await drag(t, [g.cp(1, 5), g.cp(6, 5)], { step: 10 });
  rec('3 조각 모드에서 끌기: 놓지 않음', await cnt(t) === before, `전=${before} 후=${await cnt(t)}`);
  // 지우개
  await tapSel(t, '#bErase'); await sleep(100);
  await drag(t, [g.cp(0, 1), g.cp(6, 1)], { step: 10 });
  s = await snap(t);
  rec('3 지우개로 끌어 지우기', !has(s, 1, 1) && !has(s, 3, 1) && !has(s, 5, 1) && has(s, 7, 1), s);
  rec('3 지우개 한 번 끌기 = 되돌리기 한 번', (await t.eval(`TrainPlay.game.undo()`)) && has(await snap(t), 3, 1), '');
  await tapSel(t, '#bErase');   // 지우개 해제
  // 되돌리기 버튼
  const c0 = await snap(t);
  await tapSel(t, '#bUndo'); await sleep(100);
  rec('3 되돌리기 버튼', await snap(t) !== c0, `${c0} -> ${await snap(t)}`);
  // 휴지통
  const bc = await center(t, '#bClear'); const c1 = await cnt(t);
  await tap(t, bc, 250);
  const shortOk = await cnt(t) === c1 && c1 > 0;
  await tap(t, bc, 1200);
  rec('3 휴지통: 짧게 누르면 안 지워지고 길게(1.2초) 누르면 지워짐', shortOk && await cnt(t) === 0, `짧게후=${c1} 길게후=${await cnt(t)}`);
  rec('3 지운 뒤 되돌리기로 복구', (await t.eval(`TrainPlay.game.undo()`)) && await cnt(t) > 0, '');
  await clearAll(t);
  await tapSel(t, '#bDraw');

  /* ===== 4 주행 중 편집 ===== */
  await drag(t, loop, { step: 14, gap: 6 });
  await tapSel(t, '#bGo'); await sleep(800);
  const e0 = t.errors.length;
  const run1 = await t.eval(`TrainPlay.game.running`);
  await drag(t, [R(8, 1), R(10, 1), R(10, 3)], { step: 10 }); await sleep(300);
  await tapSel(t, '#bErase'); await drag(t, [R(4, 2), R(4, 5)], { step: 10 }); await tapSel(t, '#bErase'); await sleep(300);
  const midRun = await t.eval(`TrainPlay.game.running`);
  await tap(t, bc, 1200); await sleep(500);
  const afterClear = await t.eval(`JSON.stringify({run:TrainPlay.game.running,pose:TrainPlay.game.pose(0)})`);
  await drag(t, [R(2, 3), R(7, 3)], { step: 10 }); await sleep(300);
  const a1 = await t.eval(`JSON.stringify({run:TrainPlay.game.running,pose:TrainPlay.game.pose(0)})`);
  await sleep(1000);
  const a2 = await t.eval(`JSON.stringify({run:TrainPlay.game.running,pose:TrainPlay.game.pose(0)})`);
  rec('4 주행 중 긋기/지우기/모두 지우기/다시 긋기: 오류 없음', t.errors.length === e0 && run1 && midRun, `오류=${JSON.stringify(t.errors.slice(e0))} 지운뒤=${afterClear}`);
  rec('4 모두 지운 뒤 다시 그으면 기차가 계속 달림', JSON.parse(a2).pose && JSON.parse(a1).pose && a1 !== a2 && JSON.parse(a2).run, `직후=${a1} 1초뒤=${a2}`);
  // 막다른 곳
  await t.eval(`TrainPlay.game.stopTrain()`); await clearAll(t);
  await drag(t, [R(2, 3), R(6, 3)], { step: 10 });
  await tapSel(t, '#bGo');
  const xs = []; for (let i = 0; i < 80; i++) { xs.push(await t.eval(`(()=>{var p=TrainPlay.game.pose(0);return p?[p.x,p.angle,p.backward]:null})()`)); await sleep(100); }
  const flips = xs.filter((v, i) => i && v && xs[i - 1] && v[2] !== xs[i - 1][2]).length;
  const minx = Math.min(...xs.map(v => v[0])), maxx = Math.max(...xs.map(v => v[0]));
  rec('4 막다른 곳에서 되돌아감(8초)', flips >= 1 && minx >= 2 && maxx <= 7 && t.errors.length === e0, `방향전환=${flips} x범위=${minx.toFixed(2)}~${maxx.toFixed(2)}`);
  await t.eval(`TrainPlay.game.stopTrain()`); await clearAll(t);

  /* ===== 5 손바닥 판정 ===== */
  await t.eval(`window.__pw=[];document.getElementById('boardCanvas').addEventListener('pointerdown',function(e){__pw.push([e.pointerType,e.width,e.height])},true)`);
  for (const r of [4, 10, 20, 24, 25, 30, 40]) {
    await clearAll(t);
    await drag(t, [R(1, 3), R(5, 3)], { step: 10, r });
    const n = await cnt(t);
    const pw = await t.eval(`JSON.stringify(__pw.pop())`);
    rec(`5 접촉 반지름 ${r}px (보고 크기 ${pw}) 에서 선 긋기`, n >= 4, `그려진 칸=${n}`);
  }
  await clearAll(t);

  /* ===== 9 쥔 손가락(외곽에 닿은 채 흔들림)과 다른 손가락 조작 ===== */
  {
    const HELD = { x: 640, y: 6, id: 7, r: 12 };                 // 위쪽 외곽(쥐는 자리)
    const wob = k => ({ ...HELD, x: HELD.x + (k % 2 ? 10 : -10), y: HELD.y + (k % 3 === 0 ? 10 : 0) });   // 약 ±10px 흔들림
    let wk = 0;
    const holdStart = async () => { await tdo(t, 'touchStart', [wob(wk++)]); };
    const holdWobble = async n => { for (let i = 0; i < n; i++) { await tdo(t, 'touchMove', [wob(wk++)]); await sleep(40); } };
    const holdEnd = async () => { await tdo(t, 'touchEnd', []); await sleep(100); };
    // 쥔 손가락이 닿은 채로 다른 손가락(id 1)을 움직이거나 누른다
    const finger = async (pts, o = {}) => {
      const { step = 10, gap = 12, hold = 0, r = 4 } = o;
      await tdo(t, 'touchStart', [wob(wk++), { ...pts[0], id: 1, r }]);
      for (let i = 1; i < pts.length; i++) {
        const a = pts[i - 1], b = pts[i], n = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / step));
        for (let k = 1; k <= n; k++) { await tdo(t, 'touchMove', [wob(wk++), { x: a.x + (b.x - a.x) * k / n, y: a.y + (b.y - a.y) * k / n, id: 1, r }]); await sleep(gap); }
      }
      if (hold) await sleep(hold);
      const last = pts[pts.length - 1];
      await tdo(t, 'touchEnd', [{ ...last, id: 1, r }]);
      await sleep(60);
    };
    await tapSel(t, '#bDraw'); await clearAll(t); g = await geo(t);
    const R9 = (x, y) => g.cp(x, y);
    // 그리기
    await holdStart();
    await finger([R9(1, 3), R9(6, 3)]);
    await holdWobble(5);
    s = await snap(t);
    rec('9 쥔 손가락이 닿은 채 다른 손가락으로 긋기', [1, 2, 3, 4, 5, 6].every(x => has(s, x, 3)) && s.split(' ').length === 6, s);
    await holdEnd();
    // 쥔 손가락만
    for (const [nm, sel] of [['선 긋기', '#bDraw'], ['조각 놓기', '#bPiece'], ['지우개', '#bErase']]) {
      await tapSel(t, sel); await sleep(100);
      const c0 = await snap(t);
      await holdStart(); await holdWobble(40);   // 약 1.6초
      await holdEnd();
      rec(`9 쥔 손가락만 닿고 흔들림(${nm}): 아무 변화 없음`, (await snap(t)) === c0 && t.errors.length === 0, `전=${c0} 후=${await snap(t)}`);
      if (sel === '#bErase') await tapSel(t, '#bErase');
    }
    await clearAll(t);
    // 쥔 손가락이 오래 닿은 채 다른 손가락 두 개 순서: 외곽 손가락이 먼저, 안쪽에서 그리기도 먼저 닿아 흔들리는 경우
    await tapSel(t, '#bDraw');
    await tdo(t, 'touchStart', [{ ...R9(2, 2), id: 3, r: 10 }]);
    for (let i = 0; i < 10; i++) { await tdo(t, 'touchMove', [{ x: R9(2, 2).x + (i % 2 ? 6 : -6), y: R9(2, 2).y, id: 3, r: 10 }]); await sleep(30); }
    const cStill = await cnt(t);
    await tdo(t, 'touchStart', [{ x: R9(2, 2).x, y: R9(2, 2).y, id: 3, r: 10 }, { ...R9(1, 5), id: 1 }]);
    for (let i = 1; i <= 25; i++) await tdo(t, 'touchMove', [{ x: R9(2, 2).x, y: R9(2, 2).y, id: 3, r: 10 }, { x: R9(1, 5).x + i * 8, y: R9(1, 5).y, id: 1 }]);
    await tdo(t, 'touchEnd', []); await sleep(100);
    s = await snap(t);
    rec('9 안쪽에 쥔 손가락이 먼저 닿아 있어도 움직인 손가락이 그음', cStill === 0 && has(s, 1, 5) && has(s, 3, 5) && !has(s, 2, 2), s);
    await clearAll(t);
    // 조각 놓기
    await tapSel(t, '#bPiece'); await sleep(100);
    await tapSel(t, `#barPiece .btn[data-t="curve"]`);
    g = await geo(t);
    await holdStart();
    await finger([g.cp(4, 3)], { hold: 80 });
    await holdWobble(3);
    rec('9 쥔 손가락이 닿은 채 다른 손가락으로 조각 놓기', has(await snap(t), 4, 3), await snap(t));
    await finger([g.cp(4, 3)], { hold: 80 });   // 같은 종류를 다시 탭: 돌리기
    const rr = await t.eval(`TrainPlay.game.get(4,3).r`);
    rec('9 쥔 손가락 + 조각 탭으로 돌리기', rr === 1, `r=${rr}`);
    await finger([g.cp(7, 3)], { hold: 700 });   // 오래 누름: 인정 안 함
    rec('9 조각 놓기: 오래(0.7초) 대고 있는 손가락은 무시', !has(await snap(t), 7, 3), await snap(t));
    await holdEnd();
    // 지우개
    await tapSel(t, '#bDraw'); await clearAll(t); g = await geo(t);
    await drag(t, [g.cp(1, 4), g.cp(8, 4)], { step: 10 });
    await tapSel(t, '#bErase');
    await holdStart();
    await finger([g.cp(3, 4)], { hold: 80 });      // 톡: 한 칸 지움
    let s2 = await snap(t);
    const tapErased = !has(s2, 3, 4) && has(s2, 2, 4) && has(s2, 4, 4);
    await finger([g.cp(5, 3), g.cp(5, 5)], { step: 10 });   // 끌기: 5열을 가로질러 지움
    s2 = await snap(t);
    rec('9 쥔 손가락이 닿은 채 지우개 톡/끌기', tapErased && !has(s2, 5, 4) && has(s2, 6, 4), s2);
    await holdEnd(); await tapSel(t, '#bErase');
    // 버튼
    await clearAll(t);
    await drag(t, [g.cp(1, 4), g.cp(6, 4)], { step: 10 });
    await holdStart();
    const c2 = await cnt(t);
    await finger([await center(t, '#bUndo')], { hold: 80 });
    const undone = await cnt(t) < c2;
    await finger([g.cp(1, 4), g.cp(6, 4)]);   // 다시 긋고 출발을 시험한다
    await finger([await center(t, '#bGo')], { hold: 80 });
    const goOn = await t.eval(`TrainPlay.game.running`);
    await finger([await center(t, '#bGo')], { hold: 80 });
    const goOff = !(await t.eval(`TrainPlay.game.running`));
    await finger([await center(t, '#bPiece')], { hold: 80 });
    const pm = await t.eval(`document.getElementById('bPiece').classList.contains('on')`);
    await finger([await center(t, '#bDraw')], { hold: 80 });
    rec('9 쥔 손가락이 닿은 채 버튼 누르기(되돌리기/출발/멈춤/모드), 중복 실행 없음', undone && goOn && goOff && pm, `되돌림=${undone} 출발=${goOn} 멈춤=${goOff} 조각모드=${pm} 칸 ${c2}->${await cnt(t)}`);
    await holdEnd();
    // 단추를 오래 누르고 있으면(쥔 손가락) 누름으로 치지 않는다
    await tdo(t, 'touchStart', [{ ...(await center(t, '#bGo')), id: 2 }]); await sleep(900); await tdo(t, 'touchEnd', []); await sleep(100);
    rec('9 단추를 오래(0.9초) 대고 있다 떼면 누름 아님', !(await t.eval(`TrainPlay.game.running`)), '');
    // 포인터 취소와 해제 누락 뒤에도 조작 가능
    await clearAll(t); await tapSel(t, '#bDraw'); g = await geo(t);
    await tdo(t, 'touchStart', [{ ...R9(1, 2), id: 5 }]);
    for (let i = 1; i <= 8; i++) await tdo(t, 'touchMove', [{ x: R9(1, 2).x + i * 10, y: R9(1, 2).y, id: 5 }]);
    await tdo(t, 'touchCancel', []); await sleep(100);
    await drag(t, [R9(1, 5), R9(5, 5)], { step: 10 });
    s = await snap(t);
    rec('9 취소 뒤 바로 다시 긋기 가능', [1, 3, 5].every(x => has(s, x, 5)) && !has(s, 2, 2), s);
    // 화면 숨김 이벤트로 추적 상태 초기화
    await tdo(t, 'touchStart', [{ ...R9(1, 1), id: 6 }]);
    for (let i = 1; i <= 8; i++) await tdo(t, 'touchMove', [{ x: R9(1, 1).x + i * 10, y: R9(1, 1).y, id: 6 }]);
    await t.eval(`window.dispatchEvent(new Event('blur'))`);
    await tdo(t, 'touchEnd', []); await sleep(100);
    await clearAll(t);
    await drag(t, [R9(1, 6), R9(5, 6)], { step: 10 });
    rec('9 창 포커스 잃음(blur) 뒤에도 조작 가능', (await cnt(t)) >= 4 && t.errors.length === 0, await snap(t));
    await clearAll(t);
    // 가장자리 칸에서 시작한 긋기 (가로 800x360: 위쪽 줄이 화면 외곽 56px 안)
    await mobile(t, 800, 360); await sleep(700);
    g = await geo(t);
    await drag(t, [g.cp(2, 0), g.cp(8, 0)], { step: 10 });
    s = await snap(t);
    rec('9 외곽 가장자리 칸(위쪽 줄)에서 시작한 긋기', [2, 3, 4, 5, 6, 7, 8].every(x => has(s, x, 0)), `y=${g.cp(2, 0).y.toFixed(0)} ${s}`);
    await clearAll(t);
    await drag(t, [g.cp(11, 3), g.cp(8, 3)], { step: 10 });   // 오른쪽 끝 칸에서 안쪽으로
    s = await snap(t);
    rec('9 오른쪽 가장자리 칸에서 안쪽으로 긋기', [8, 9, 10, 11].every(x => has(s, x, 3)), s);
    await clearAll(t);
    // 외곽에서 시작해 흔들기만 하면 긋지 않는다, 안쪽으로 분명히 움직이면 긋는다
    const e0p = g.cp(5, 0);
    await tdo(t, 'touchStart', [{ x: e0p.x, y: 8, r: 12 }]);
    for (let i = 0; i < 20; i++) { await tdo(t, 'touchMove', [{ x: e0p.x + (i % 2 ? 10 : -10), y: 8 + (i % 3 ? 8 : 0), r: 12 }]); await sleep(20); }
    await tdo(t, 'touchEnd', []); await sleep(80);
    const wobN = await cnt(t);
    await drag(t, [{ x: e0p.x, y: 8 }, { x: e0p.x, y: g.cp(5, 3).y }], { step: 10 });
    s = await snap(t);
    rec('9 외곽 흔들림만으로는 긋지 않고, 안쪽으로 움직이면 긋는다', wobN === 0 && has(s, 5, 1) && has(s, 5, 3), `흔들림후=${wobN} ${s}`);
    await clearAll(t);
    await mobile(t, 1280, 800); await sleep(700);
    g = await geo(t);
  }

  if (process.env.QUICK) { await br.kill(); rmrf(prof); await srv.close(); process.exit(0); }
  /* ===== 6 화면 ===== */
  await drag(t, loop, { step: 14, gap: 6 });
  await tapSel(t, '#bPiece');
  const LAY = `(()=>{var bs=[...document.querySelectorAll('.app .btn')].filter(b=>b.offsetParent).map(b=>{var r=b.getBoundingClientRect();return {id:b.id||b.dataset.t,l:r.left,t:r.top,w:r.width,h:r.height}});var bd=document.getElementById('boardCanvas').getBoundingClientRect();var o=[];for(var i=0;i<bs.length;i++){var a=bs[i];if(a.w<56||a.h<56)o.push('작음 '+a.id+' '+a.w+'x'+a.h);if(a.l<0||a.t<0||a.l+a.w>innerWidth||a.t+a.h>innerHeight)o.push('잘림 '+a.id);if(a.l<bd.right&&a.l+a.w>bd.left&&a.t<bd.bottom&&a.t+a.h>bd.top)o.push('판과 겹침 '+a.id);for(var j=i+1;j<bs.length;j++){var b=bs[j];if(a.l<b.l+b.w&&a.l+a.w>b.l&&a.t<b.t+b.h&&a.t+a.h>b.t)o.push('겹침 '+a.id+'/'+b.id)}}return {n:bs.length,issues:o,sw:document.documentElement.scrollWidth,sh:document.documentElement.scrollHeight,iw:innerWidth,ih:innerHeight,bd:[Math.round(bd.width),Math.round(bd.height)]}})()`;
  const keep = await snap(t);
  for (const [w, h] of [[1280, 800], [1024, 600], [800, 360], [740, 360], [800, 1280]]) {
    await t.send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 2, mobile: true }); await sleep(600);
    const L = await t.eval(LAY); const gg = await t.eval(GEO);
    await t.shot(`p-${w}x${h}.png`);
    rec(`6 화면 ${w}x${h}: 버튼 56px 이상, 잘림/겹침 없음, 판 안 넘침`, L.issues.length === 0 && L.sw <= L.iw && L.sh <= L.ih && gg.cell >= 30 && (await snap(t)) === keep, `칸=${gg.cell}px 판=${L.bd} 버튼=${L.n} ${L.issues.join('; ')}`);
  }
  // 놀이 도중 회전
  await t.send('Emulation.setDeviceMetricsOverride', { width: 800, height: 360, deviceScaleFactor: 2, mobile: true });
  await t.eval(`TrainPlay.game.startTrain()`); await sleep(300);
  await t.send('Emulation.setDeviceMetricsOverride', { width: 360, height: 800, deviceScaleFactor: 2, mobile: true }); await sleep(600);
  await t.shot('p-rotated-360x800.png');
  const rot = await t.eval(`JSON.stringify({run:TrainPlay.game.running,pose:TrainPlay.game.pose(0)})`);
  rec('6 놀이 도중 회전: 선로 유지, 주행 계속', (await snap(t)) === keep && JSON.parse(rot).run && t.errors.length === e0, rot);
  await t.eval(`TrainPlay.game.stopTrain()`);
  await t.send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 800, deviceScaleFactor: 2, mobile: true }); await sleep(500);
  g = await geo(t);

  /* ===== 7 성능 ===== */
  await clearAll(t);
  await drag(t, loop, { step: 14, gap: 6 });
  await tapSel(t, '#bDraw');
  await tapSel(t, '#bGo');
  const FT = `(()=>{window.__ft=[];window.__fstop=false;var l=performance.now();(function f(n){if(window.__fstop)return;window.__ft.push(n-l);l=n;requestAnimationFrame(f)})(performance.now());1})()`;
  for (const rate of [1, 4, 6]) {
    await t.send('Emulation.setCPUThrottlingRate', { rate });
    await t.eval(FT);
    // 주행 중 선 긋기도 섞는다
    for (let i = 0; i < 4; i++) { await drag(t, [R(8, 1), R(11, 1), R(11, 4)], { step: 10, gap: 10 }); await sleep(300); await tapSel(t, '#bUndo'); await sleep(300); }
    await sleep(2000);
    const ft = await t.eval(`(window.__fstop=true,JSON.stringify(window.__ft.slice(2)))`);
    const a = JSON.parse(ft).sort((x, y) => x - y);
    const avg = a.reduce((x, y) => x + y, 0) / a.length, p95 = a[Math.floor(a.length * 0.95)], mx = a[a.length - 1];
    rec(`7 CPU ${rate}배 감속, 주행+편집 중 프레임 시간`, avg < 34 && p95 < 50, `프레임 ${a.length}개 평균 ${avg.toFixed(1)}ms p95 ${p95.toFixed(1)}ms 최대 ${mx.toFixed(1)}ms`);
  }
  await t.send('Emulation.setCPUThrottlingRate', { rate: 1 });
  await t.eval(`TrainPlay.game.stopTrain()`);
  await sleep(500);
  await t.eval(`window.__di=0;window.__rf=0;var d=CanvasRenderingContext2D.prototype.drawImage;CanvasRenderingContext2D.prototype.drawImage=function(){__di++;return d.apply(this,arguments)};var r=window.requestAnimationFrame;window.requestAnimationFrame=function(f){__rf++;return r.call(window,f)};1`);
  await sleep(3000);
  const idle = await t.eval(`[__di,__rf]`);
  rec('7 멈춘 상태(기차 정지, 손 뗌)에서 그리기 정지', idle[0] === 0 && idle[1] === 0, `3초 동안 drawImage ${idle[0]}회, rAF 요청 ${idle[1]}회`);
  // 메모리
  const heap = async () => { await t.send('HeapProfiler.collectGarbage'); await t.send('HeapProfiler.collectGarbage'); const h = await t.send('Runtime.getHeapUsage'); const m = (await t.send('Performance.getMetrics')).metrics; const f = n => m.find(x => x.name === n)?.value; return { heap: h.usedSize, nodes: f('Nodes'), lis: f('JSEventListeners') }; };
  await t.eval(`TrainPlay.game.stopTrain()`); await clearAll(t);
  await drag(t, loop, { step: 14, gap: 6 }); await tapSel(t, '#bGo');
  const h0 = await heap(); const hs = [h0];
  for (let round = 0; round < 4; round++) {   // 한 바퀴 = 5분 분량(주행 18000프레임, 편집 수십 번)
    await t.eval(`(()=>{var g=TrainPlay.game;for(var i=0;i<18000;i++){g.update(1/60);g.takeEvents()}return 1})()`);
    for (let i = 0; i < 12; i++) {
      await drag(t, [R(8, 1), R(11, 1), R(11, 4)], { step: 12, gap: 4 });
      await tapSel(t, '#bErase'); await drag(t, [R(9, 0), R(9, 6)], { step: 12, gap: 4 }); await tapSel(t, '#bErase');
      await tapSel(t, '#bUndo'); await tapSel(t, '#bUndo');
      await tapSel(t, '#bPiece'); await tap(t, R(6 + (i % 3), 6)); await tapSel(t, '#bDraw');
    }
    await sleep(2000);
    hs.push(await heap());
  }
  const grow = hs[hs.length - 1].heap - hs[1].heap;
  rec('7 5분 분량 주행+편집 4회 반복 뒤 메모리', grow < 2e6 && hs[hs.length - 1].nodes - hs[0].nodes < 50 && hs[hs.length - 1].lis - hs[0].lis < 10 && t.errors.length === e0, `힙(MB) ${hs.map(h => (h.heap / 1e6).toFixed(2)).join(' -> ')}; 노드 ${hs[0].nodes}->${hs[hs.length - 1].nodes}; 리스너 ${hs[0].lis}->${hs[hs.length - 1].lis}; 오류 ${JSON.stringify(t.errors.slice(e0))}`);
  await t.close();
} catch (e) { rec('시험 실행 오류', false, e.stack); }
await br.kill(); rmrf(prof);

/* ===== 8 v1 -> v2 업데이트 ===== */
{
  const v1 = fs.mkdtempSync(path.join(os.tmpdir(), 'tg-v1-')); const prof2 = tmpProfile('u');
  let br2;
  try {
    const V1 = process.env.V1_COMMIT || 'a2bdc43';
    const files = ['index.html', 'manifest.json', 'sw.js', 'css/style.css', 'js/pwa.js', 'js/main.js', 'icons/icon-192.png', 'icons/icon-512.png', 'icons/icon-maskable-512.png'];
    for (const f of files) { const b = execFileSync('git', ['-C', ROOT, 'show', `${V1}:${f}`], { maxBuffer: 1 << 24 }); fs.mkdirSync(path.dirname(path.join(v1, f)), { recursive: true }); fs.writeFileSync(path.join(v1, f), b); }
    state.root = v1;
    br2 = await launch(prof2);
    const info = t => t.eval(`(async()=>({v2:!!document.getElementById('app'),caches:await caches.keys(),sw:(await navigator.serviceWorker.getRegistration()).active.scriptURL.slice(-5)}))()`);
    let t = await br2.newTab(BASE); await sleep(3000);
    const first = await info(t); await t.close();
    state.root = ROOT;   // 새 판 배포
    const seq = [];
    for (let i = 1; i <= 4; i++) {
      t = await br2.newTab(BASE); await sleep(3000);
      seq.push(await info(t)); await t.close();
    }
    const firstNew = seq.findIndex(x => x.v2) + 1;
    const cacheNow = seq.map(x => x.caches.join('+'));
    rec('8 v1 -> v2: 두 번째 다시 열기부터 새 화면(첫 번째는 이전 화면이 정상)', firstNew === 2, `v1 설치 직후 v2화면=${first.v2} ${first.caches}; 이후 열기별 새 화면=${seq.map(x => x.v2)} 캐시=${cacheNow} -> 새 화면은 ${firstNew || '4회 안에 안 나옴'}번째 다시 열기`);
  } catch (e) { rec('8 실행 오류', false, e.stack); }
  if (br2) await br2.kill();
  rmrf(prof2); rmrf(v1);
}
await srv.close();
fs.writeFileSync(path.join(OUT, 'play-results.json'), JSON.stringify(results, null, 1));
process.exit(results.some(r => r.ok === false) ? 1 : 0);
