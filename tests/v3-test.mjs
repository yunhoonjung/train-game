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

// v3 합친 판 실행 시험: 크기별 열림, 터치(쥔 손가락 포함), 저장, 오프라인. 사용법: node tests/v3-test.mjs [출력폴더]
const PORT = 8400 + Math.floor(Math.random() * 300);
const BASE = `http://localhost:${PORT}/train-game/`;
const state = { root: ROOT };
const srv = await makeServer(PORT, state);
const prof = tmpProfile('v3'); const br = await launch(prof);
const cam = async t => JSON.parse(await t.eval(`JSON.stringify(TrainPlay.view.camera())`));
const safe = async (name, fn) => { try { await fn(); } catch (e) { rec(name, false, '시험 오류 ' + e.message.slice(0, 200)); } };
// 여러 손가락: fingers = [{id,x,y,r}], 각 단계의 전체 접촉점을 한꺼번에 보낸다
async function multi(t, steps) { // steps: [{type, pts}]
  for (const s of steps) { await tdo(t, s.type, s.pts); if (s.wait) await sleep(s.wait); }
}
async function line(t, from, to, n, held, r, id = 1) { // held: 계속 누른 점들(고정)
  const pts = [];
  await tdo(t, 'touchStart', [...held, { ...from, id, r }]);
  for (let i = 1; i <= n; i++) { await tdo(t, 'touchMove', [...held, { x: from.x + (to.x - from.x) * i / n, y: from.y + (to.y - from.y) * i / n, id, r }]); await sleep(14); }
  await tdo(t, 'touchEnd', held.length ? held : []);
}
const rowOf = async (t, y, x0, x1) => { const a = await cellPx(t, x0, y), b = await cellPx(t, x1, y); return [a, b]; };
async function toPlay(t, w, h, url = BASE) { await openPlay(t, url, w, h); }
async function emptyBoard(t) { await t.eval(`TrainPlay.game.clear()`); if (await t.eval('TrainPlay.game.running')) await tapHud(t, 'go'); await sleep(200); }
async function reachable(t, name) { const b = name.startsWith('piece') ? 'railBundle' : 'trainBundle'; return t.eval('(()=>{function c(n){var e=document.querySelector(\'.hud-b[aria-label="\'+n+\'"]\');if(!e)return null;var r=e.getBoundingClientRect();return [r.left+r.width/2,r.top+r.height/2,+getComputedStyle(e).opacity]}var a=c(' + JSON.stringify(name) + '),b=c(' + JSON.stringify(b) + ');return !!(a&&b&&Math.hypot(a[0]-b[0],a[1]-b[1])>20&&a[2]>0.5)})()'); }

try {
  /* 2. 크기별 열림 */
  for (const [w, h] of [[1280, 800], [800, 360], [700, 280]]) {
    await safe(`2 ${w}x${h} 첫 화면->놀기->8자`, async () => {
      const t = await br.newTab(); await mobile(t, w, h, 1);
      await t.send('Page.navigate', { url: BASE }); await sleep(1500);
      const title = await t.eval(`!document.querySelector('.hm-root').hidden && !!document.querySelector('.hm-green')`);
      const btn = await centerOf(t, '.hm-green'); const inView = btn && btn.x > 0 && btn.y > 0 && btn.x < w && btn.y < h;
      if (w === 1280) await t.shot('v3-home-1280x800.png');
      await tap(t, btn); await sleep(900);
      const n = await cnt(t), run = await t.eval('TrainPlay.game.trains.length');
      const sz = await t.eval(`[innerWidth,innerHeight,document.documentElement.scrollWidth,document.documentElement.scrollHeight]`);
      const btns = await t.eval(`[...document.querySelectorAll('.hud-b')].filter(e=>e.offsetParent).map(e=>e.getBoundingClientRect()).filter(r=>r.left<0||r.top<0||r.right>innerWidth||r.bottom>innerHeight).length`);
      if (w === 700) await t.shot('v3-play-700x280.png');
      rec(`2 ${w}x${h} 첫 화면->놀기->8자 첫 판, 콘솔 오류 0`, title && inView && n > 10 && run >= 1 && sz[2] === sz[0] && btns === 0 && t.errors.length === 0, `첫화면=${title} 놀기버튼화면안=${inView} 칸=${n} 기차=${run} 스크롤=${sz} 화면밖버튼=${btns} 오류=${JSON.stringify(t.errors)}`);
      await t.close();
    });
  }

  /* 3. 터치 */
  const t = await br.newTab(); await toPlay(t, 1280, 800);
  await safe('3 버튼 눌림', async () => {
    const m0 = await t.eval(`localStorage.getItem('tg.meta')`);
    await tapHud(t, 'sound'); await sleep(2200);
    const m1 = await t.eval(`localStorage.getItem('tg.meta')`);
    await tapHud(t, 'sound');
    const lv = await t.eval(`[...document.querySelectorAll('.hud-b')].filter(e=>e.offsetParent).length`);
    rec('3 버튼 눌림(소리 버튼 토글이 meta.snd에 반영)', m0 !== m1 || m1 === null, `snd전=${m0 && JSON.parse(m0).snd} 후=${m1 && JSON.parse(m1).snd} 보이는버튼=${lv}`);
  });
  await emptyBoard(t);
  const P = (x, y) => cellPx(t, x, y);
  await safe('3 한 손가락 긋기', async () => {
    await drag(t, [await P(60, 62), await P(66, 62)], { step: 6, gap: 14 });
    const s = await t.eval(SNAP); rec('3 한 손가락 긋기', [60, 63, 66].every(x => has(s, x, 62)), s);
  });
  await safe('3 쥔 손가락(가장자리)', async () => {
    const [a, b] = await rowOf(t, 64, 60, 66);
    const held = [{ x: 14, y: 400, id: 5, r: 8 }];
    await tdo(t, 'touchStart', held); await sleep(800);   // 600ms 넘게 누름
    await line(t, a, b, 20, held, 4);
    await tdo(t, 'touchEnd', []); const s = await t.eval(SNAP);
    rec('3 쥔 손가락(가장자리 800ms 누른 채) + 다른 손가락 긋기', [60, 63, 66].every(x => has(s, x, 64)), s.split(' ').filter(e => e.includes(',64:')).join(' '));
  });
  await safe('3 쥔 손가락(판 한가운데)', async () => {
    const [a, b] = await rowOf(t, 66, 60, 66);
    const held = [{ x: 640, y: 150, id: 5, r: 8 }];
    await tdo(t, 'touchStart', held); await sleep(900);
    await line(t, a, b, 20, held, 4);
    await tdo(t, 'touchEnd', []); const s = await t.eval(SNAP); const c1 = await cam(t);
    rec('3 쥔 손가락(판 한가운데 900ms) + 다른 손가락 긋기', [60, 63, 66].every(x => has(s, x, 66)), s.split(' ').filter(e => e.includes(',66:')).join(' ') + ' cam=' + c1.map(v => +v.toFixed(1)));
  });
  await safe('3 접촉 폭 50px 이상', async () => {
    const [a, b] = await rowOf(t, 68, 60, 66);
    const held = [{ x: 14, y: 400, id: 5, r: 8 }];
    await tdo(t, 'touchStart', held); await sleep(800);
    await line(t, a, b, 20, held, 26);      // 반지름 26 = 폭 52
    await tdo(t, 'touchEnd', []); const s = await t.eval(SNAP);
    rec('3 쥔 손가락 + 접촉 폭 52px 손가락으로 긋기(폭 60 이하는 허용)', [60, 63, 66].every(x => has(s, x, 68)), s.split(' ').filter(e => e.includes(',68:')).join(' '));
    const [a2, b2] = await rowOf(t, 70, 60, 66); const n0 = await cnt(t);
    await drag(t, [a2, b2], { step: 6, gap: 14, r: 35 });   // 폭 70 = 손바닥
    rec('3 접촉 폭 70px(손바닥)은 무시', await cnt(t) === n0, `칸 ${n0} -> ${await cnt(t)}`);
  });
  await safe('3 되돌리기', async () => {
    const n0 = await cnt(t); await tapHud(t, 'undo'); await sleep(200); const n1 = await cnt(t);
    await tapHud(t, 'undo'); await sleep(200);
    rec('3 되돌리기 버튼', n1 < n0 && await cnt(t) < n1, `${n0} -> ${n1} -> ${await cnt(t)}`);
  });
  await safe('3 묶음 버튼 펼침과 고르기', async () => {
    const before = await reachable(t, 'piece curve');
    await tapHud(t, 'railBundle'); await sleep(450);
    const open = await centerOf(t, HUD('piece curve')); const pickable = open != null;
    await tapHud(t, 'piece curve'); await sleep(300);
    const cell = await P(72, 60); await tap(t, cell);
    const g = await t.eval(`(()=>{var p=TrainPlay.game.get(72,60);return p&&p.t})()`);
    const collapsed = !(await reachable(t, 'piece curve'));
    rec('3 묶음 펼침(처음 접힘)/조각 고르기/놓기', !before && pickable && g === 'curve', `접힘시작=${!before} 펼침=${pickable} 놓인것=${g} 놓은뒤접힘=${collapsed}`);
    await tapHud(t, 'draw');
    // 판을 누르면 펼친 묶음이 모임
    await tapHud(t, 'trainBundle'); await sleep(400); const o2 = await reachable(t, 'train diesel');
    await tap(t, await P(75, 70)); await sleep(400);
    rec('3 묶음: 판을 누르면 모임', o2 && !(await reachable(t, 'train diesel')), `펼침=${o2} 판 누른 뒤 보임=${await reachable(t, 'train diesel')}`);
  });
  await safe('3 휴지통 길게', async () => {
    const n0 = await cnt(t);
    await tapHud(t, 'clear', 300); const a = await cnt(t);
    await tapHud(t, 'clear', 1000); await sleep(200); const b = await cnt(t);
    await tapHud(t, 'undo'); await sleep(200); const c = await cnt(t);
    rec('3 휴지통 짧게=유지, 길게=모두 지움, 되돌리기로 복구', a === n0 && b === 0 && c === n0, `${n0}/${a}/${b}/${c}`);
  });
  await safe('3 두 손가락 이동/확대', async () => {
    await tapHud(t, 'undo').catch(() => {});
    const c0 = await cam(t);
    await tdo(t, 'touchStart', [{ x: 500, y: 400, id: 1 }, { x: 700, y: 400, id: 2 }]);
    for (let i = 1; i <= 12; i++) { await tdo(t, 'touchMove', [{ x: 500 - i * 10, y: 400, id: 1 }, { x: 700 + i * 10, y: 400, id: 2 }]); await sleep(16); }
    await tdo(t, 'touchEnd', []); await sleep(600);
    const c1 = await cam(t);
    await tdo(t, 'touchStart', [{ x: 500, y: 400, id: 1 }, { x: 600, y: 400, id: 2 }]);
    for (let i = 1; i <= 12; i++) { await tdo(t, 'touchMove', [{ x: 500 + i * 8, y: 400 + i * 5, id: 1 }, { x: 600 + i * 8, y: 400 + i * 5, id: 2 }]); await sleep(16); }
    await tdo(t, 'touchEnd', []); await sleep(600);
    const c2 = await cam(t);
    rec('3 두 손가락 확대, 이동', c1[2] > c0[2] && (Math.abs(c2[0] - c1[0]) > 0.5 || Math.abs(c2[1] - c1[1]) > 0.5), `z ${c0[2].toFixed(1)}->${c1[2].toFixed(1)}  중심 ${c1.slice(0, 2).map(v => v.toFixed(1))}->${c2.slice(0, 2).map(v => v.toFixed(1))}`);
  });
  await safe('3 손바닥 버튼', async () => {
    await tapHud(t, 'hand'); await sleep(100);
    const n0 = await cnt(t), c0 = await cam(t);
    await drag(t, [{ x: 600, y: 300 }, { x: 600, y: 360 }, { x: 600, y: 420 }], { step: 10, gap: 14 }); await sleep(900);
    const c1 = await cam(t);
    rec('3 손바닥 도구: 한 손가락 이동, 선로 안 그림', c0.join() !== c1.join() && await cnt(t) === n0, `${c0.map(v => +v.toFixed(1))}->${c1.map(v => +v.toFixed(1))} 칸 ${n0}->${await cnt(t)}`);
    await tapHud(t, 'hand'); await sleep(100);
    const n1 = await cnt(t); const cc = await cam(t); const ay = Math.round(cc[1]) + 1; await drag(t, [await P(Math.round(cc[0]) - 2, ay), await P(Math.round(cc[0]) + 2, ay)], { step: 6, gap: 14 });
    rec('3 손바닥 한 번 더 누르면 긋기로 복귀', await cnt(t) > n1, `칸 ${n1}->${await cnt(t)}`);
  });
  await safe('3 기차 출발/정지', async () => {
    await t.eval(`TrainPlay.game.clear()`); await sleep(100);
    await t.eval(`(()=>{var g=TrainPlay.game;g.strokeStart(60.5,62.5,'draw');for(var x=61;x<=70;x++)g.strokeTo(x+0.5,62.5);g.strokeTo(70.5,63.5);g.strokeTo(70.5,64.5);for(var x=69;x>=60;x--)g.strokeTo(x+0.5,64.5);g.strokeTo(60.5,63.5);g.strokeTo(60.5,62.5);g.strokeEnd()})()`);
    if (await t.eval('TrainPlay.game.running')) await tapHud(t, 'go');
    await tapHud(t, 'go'); await sleep(800); const r1 = await t.eval('TrainPlay.game.running');
    const a = await poseOf(t); await sleep(600); const b = await poseOf(t);
    await tapHud(t, 'go'); await sleep(700); const r2 = await t.eval('TrainPlay.game.running');
    const c = await poseOf(t); await sleep(500); const d = await poseOf(t);
    rec('3 기차 출발/정지 버튼', r1 && a !== b && !r2 && c === d, `run ${r1}/${r2} 달림=${a !== b} 정지뒤 움직임=${c !== d}`);
  });
  rec('3 콘솔 오류 0', t.errors.length === 0, JSON.stringify(t.errors));
  await t.shot('v3-touch-1280x800.png');

  /* 4. 저장 */
  await safe('4 저장', async () => {
    await t.eval(`TrainPlay.game.clear()`); await sleep(100);
    await drag(t, [await P(60, 62), await P(66, 62)], { step: 6, gap: 14 });
    await sleep(2300);
    const live = await cnt(t);
    const sv = await t.eval(`(()=>{var k=localStorage.getItem('tg.w.0');return k?JSON.parse(k).p.length/4:-1})()`);
    await t.send('Page.reload'); await sleep(1500);
    const keys = await t.eval(`Object.keys(localStorage).filter(k=>k.indexOf('tg.')===0).join()`);
    await tap(t, await centerOf(t, '.hm-green')); await sleep(900);
    rec('4 긋고 새로고침하면 남음(자동 저장)', sv === live && await cnt(t) === live, `저장=${sv} 현재=${live} 복원=${await cnt(t)} 키=${keys}`);
    // 가득 찬 보관함
    await t.eval(`(()=>{var w=localStorage.getItem('tg.w.0');for(var i=1;i<10;i++)localStorage.setItem('tg.w.'+i,w)})()`);
    await t.send('Page.reload'); await sleep(1500);
    const info = await t.eval(`Object.keys(localStorage).filter(k=>/^tg\\.w\\./.test(k)).length`);
    const names = await t.eval(`[...document.querySelectorAll('.hm-root button, .hm-root [class*=hm-]')].filter(e=>e.offsetParent&&e.children.length===0).map(e=>e.className+':'+(e.textContent||'').trim().slice(0,10)).slice(0,12).join(' | ')`);
    console.log('  보관함 가득 첫 화면 요소:', names);
    await t.shot('v3-full-shelf-probe.png').catch(() => {});
    rec('4 보관함 10칸 가득 상태에서 첫 화면 열림', info === 10 && t.errors.length === 0, `칸=${info} 오류=${JSON.stringify(t.errors)}`);
  });
  await safe('4 가득 찬 상태에서 새 판', async () => {
    // 첫 화면의 새 판 버튼 찾기
    const sels = await t.eval(`[...document.querySelectorAll('.hm-root *')].filter(e=>e.offsetParent&&(e.tagName==='BUTTON'||e.onclick||/hm-(btn|green|blue|orange|big)/.test(e.className))).map(e=>e.tagName+'.'+e.className+'@'+Math.round(e.getBoundingClientRect().left)+','+Math.round(e.getBoundingClientRect().top)).join(' | ')`);
    console.log('  첫 화면 버튼:', sels);
  });
  await t.close();
  /* 이전 형식 저장 */
  await safe('4 이전 형식', async () => {
    const t2 = await br.newTab(); await mobile(t2, 1280, 800, 1);
    const v1 = fs.readFileSync(path.join(ROOT, 'tests/save-v1.json'), 'utf8');
    await t2.send('Page.navigate', { url: BASE + 'manifest.json' }); await sleep(500);
    await t2.eval(`localStorage.clear();localStorage.setItem('tg.w.0',${JSON.stringify(v1)});localStorage.setItem('tg.meta',JSON.stringify({v:1,cur:0,snd:1,name:'',seen:{},mis:{},fun:{}}))`);
    await t2.send('Page.navigate', { url: BASE }); await sleep(1500);
    await tap(t2, await centerOf(t2, '.hm-green')); await sleep(900);
    const n = await cnt(t2), tr = await t2.eval('TrainPlay.game.trains.length'), st = await t2.eval('TrainPlay.game.stations().length').catch(() => '?');
    const raw = await t2.eval(`!!localStorage.getItem('tg.w.0')`);
    rec('4 save-v1.json(v:1, 128x128)이 열림', n === 6 && tr === 1 && t2.errors.length === 0, `칸=${n}(기대 6) 기차=${tr} 역=${st} 오류=${JSON.stringify(t2.errors)}`);
    // 깨진 저장
    await t2.eval(`localStorage.setItem('tg.w.0','{broken')`);
    await t2.send('Page.reload'); await sleep(1500);
    const ok = await t2.eval(`!!document.querySelector('.hm-root')&&!document.querySelector('.hm-root').hidden`);
    rec('4 깨진 저장이어도 첫 화면이 열림', ok, `오류=${JSON.stringify(t2.errors)}`);
    await t2.close();
  });

  /* 5. 오프라인 */
  await safe('5 오프라인', async () => {
    const p2 = tmpProfile('off'); const b2 = await launch(p2);
    try {
      const t3 = await b2.newTab(); await mobile(t3, 1280, 800, 1);
      await t3.send('Page.navigate', { url: BASE }); await sleep(2500);
      let act = false; for (let i = 0; i < 20 && !act; i++) { act = await t3.eval(`navigator.serviceWorker.getRegistration().then(r=>!!(r&&r.active))`); if (!act) await sleep(500); }
      await sleep(1500);
      const ready = await t3.eval(`!document.getElementById('ready').hidden`);
      const caches = await t3.eval(`caches.keys().then(k=>k.join())`);
      await t3.close();
      await srv.close();
      const t4 = await b2.newTab(); await mobile(t4, 1280, 800, 1);
      await t4.send('Page.navigate', { url: BASE }); await sleep(2500);
      await tap(t4, await centerOf(t4, '.hm-green')); await sleep(900);
      const n = await cnt(t4);
      await t4.send('Page.reload'); await sleep(2000);
      const t5ok = await t4.eval(`!!document.querySelector('.hm-root')`);
      rec('5 서비스 워커 설치 후 서버 끄고 다시 열기, 놀기까지', act && n > 10 && t5ok && t4.errors.filter(e => !/ERR_INTERNET|Failed to load|net::/.test(e)).length === 0, `SW활성=${act} 준비표시=${ready} 캐시=${caches} 오프라인 칸=${n} 오류=${JSON.stringify(t4.errors)}`);
      await t4.close();
    } finally { await b2.kill(); rmrf(p2); }
  });
} catch (e) { rec('시험 실행 오류', false, e.stack); }
await br.kill(); await srv.close().catch(() => {}); rmrf(prof);
const fails = results.filter(r => r.ok === false).length;
console.log(`\n${results.length - fails}/${results.length} 통과, 스크린샷: ${OUT}`);
process.exit(fails ? 1 : 0);
