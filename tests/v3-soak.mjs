// v3 시험 공용 도구(play-test.mjs 앞부분 사본)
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

// 5분 연속 주행: 선로 많은 판에서 프레임 시간과 힙 증가. 사용법: node tests/v3-soak.mjs [분=5]
const MIN = Number(process.argv[3] || 5);
const PORT = 8700 + Math.floor(Math.random() * 300);
const BASE = `http://localhost:${PORT}/train-game/`;
const srv = await makeServer(PORT, { root: ROOT });
const prof = tmpProfile('soak'); const br = await launch(prof);
const rows = [];
try {
  const t = await br.newTab();
  await openPlay(t, BASE, 1280, 800);
  const cells = await t.eval(`(()=>{var g=TrainPlay.game; g.clear();
    var cx=Math.floor(g.w/2), cy=Math.floor(g.h/2), n=0;
    for (var r=4;r<=56;r+=4){ var x0=cx-r,x1=cx+r,y0=cy-r,y1=cy+r;
      var path=[[x0,y0],[x1,y0],[x1,y1],[x0,y1],[x0,y0]];
      g.strokeStart(x0,y0,'draw'); for(var s=1;s<path.length;s++){var a=path[s-1],b=path[s],d=Math.max(Math.abs(b[0]-a[0]),Math.abs(b[1]-a[1]));for(var k=1;k<=d;k++)g.strokeTo(a[0]+(b[0]-a[0])*k/d+0.5,a[1]+(b[1]-a[1])*k/d+0.5);} g.strokeEnd(); }
    var c=0; g.eachPiece(function(){c++}); 
    var ok=g.startTrain(cx-56,cy-56); return JSON.stringify({c:c,ok:ok,run:g.running,trains:g.trains.length});})()`);
  console.log('판', cells); await tapHud(t, 'viewAll'); await sleep(900); console.log('cam', await t.eval('JSON.stringify(TrainPlay.view.camera())'));

  console.log('run', await t.eval('TrainPlay.game.running'));
  await t.eval(`window.__ft=[];(function f(p){requestAnimationFrame(function(n){if(p)window.__ft.push(n-p);f(n)})})(0)`);
  await t.send('HeapProfiler.enable');
  for (let m = 0; m <= MIN; m++) {
    await t.send('HeapProfiler.collectGarbage');
    const pm = (await t.send('Performance.getMetrics')).metrics; const g = n => pm.find(x => x.name === n)?.value;
    const ft = await t.eval(`(()=>{var a=window.__ft.splice(0).sort((x,y)=>x-y);var n=a.length;return JSON.stringify({n:n,p50:a[n>>1],p95:a[Math.floor(n*.95)],max:a[n-1],over50:a.filter(x=>x>50).length})})()`);
    const pose = await t.eval(`JSON.stringify(TrainPlay.game.pose(0))`);
    const row = { min: m, heapMB: +(g('JSHeapUsedSize') / 1048576).toFixed(2), nodes: g('Nodes'), listeners: g('JSEventListeners'), ft: JSON.parse(ft), run: await t.eval('TrainPlay.game.running'), pose: pose.slice(0, 60) };
    rows.push(row); console.log(JSON.stringify(row));
    if (m < MIN) await sleep(60000);
  }
  console.log('errors', JSON.stringify(t.errors));
  fs.writeFileSync(path.join(OUT, 'soak.json'), JSON.stringify({ rows, errors: t.errors }, null, 1));
} catch (e) { console.log('FAIL', e.stack); }
await br.kill(); await srv.close().catch(() => {}); rmrf(prof);
