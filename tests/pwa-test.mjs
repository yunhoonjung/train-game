// PWA 실행 시험. 사용법: node tests/pwa-test.mjs [출력폴더]
// 하위 경로 /train-game/ 로 서버를 띄우고 헤드리스 Chrome을 CDP로 직접 제어한다. 의존성 없음.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.resolve(process.argv[2] || path.join(os.tmpdir(), 'train-game-test'));
fs.mkdirSync(OUT, { recursive: true });
const CHROME = process.env.CHROME || [
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe'].find(p => fs.existsSync(p));
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png' };
const sleep = ms => new Promise(r => setTimeout(r, ms));
const results = [];
const rec = (name, ok, note) => { results.push({ name, ok, note }); console.log((ok === null ? 'SKIP' : ok ? 'PASS' : 'FAIL') + ' ' + name + ' - ' + note); };

function makeServer(port, opts) {
  const log = [];
  const s = http.createServer((req, res) => {
    const u = new URL(req.url, 'http://x');
    log.push(u.pathname);
    if (!u.pathname.startsWith('/train-game/')) { res.writeHead(404); return res.end('nf'); }
    let rel = decodeURIComponent(u.pathname.slice('/train-game/'.length)) || 'index.html';
    if (opts.missing.has(rel)) { res.writeHead(404); return res.end('nf'); }
    const f = path.join(ROOT, rel);
    if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); return res.end('nf'); }
    let body = fs.readFileSync(f);
    if (rel === 'sw.js' && opts.swVersion) body = Buffer.from(body.toString().replace(/(CACHE_VERSION\s*=\s*)'v\d+'/, `$1'${opts.swVersion}'`));
    res.writeHead(200, { 'Content-Type': MIME[path.extname(f)] || 'application/octet-stream', 'Cache-Control': 'no-store' });
    res.end(body);
  });
  return new Promise(r => s.listen(port, '127.0.0.1', () => r({ s, log, opts, close: () => new Promise(c => { s.close(c); s.closeAllConnections(); }) })));
}

async function launch(profile, w = 1280, h = 800) {
  const port = 9300 + Math.floor(Math.random() * 500);
  const p = spawn(CHROME, ['--headless=new', `--remote-debugging-port=${port}`, `--user-data-dir=${profile}`,
    '--no-first-run', '--no-default-browser-check', `--window-size=${w},${h}`, 'about:blank'], { stdio: 'ignore' });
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
    const t = { sessionId, errors: [], bad: [], reqs: [], send: (m, p) => send(m, p, sessionId),
      eval: async e => { const r = await send('Runtime.evaluate', { expression: e, awaitPromise: true, returnByValue: true }, sessionId); if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails.exception || r.exceptionDetails)); return r.result.value; },
      shot: async f => { const r = await send('Page.captureScreenshot', { format: 'png' }, sessionId); const b = Buffer.from(r.data, 'base64'); if (f) fs.writeFileSync(path.join(OUT, f), b); return r.data; },
      close: () => send('Target.closeTarget', { targetId }) };
    handlers.push(m => { if (m.sessionId !== sessionId) return;
      if (m.method === 'Runtime.exceptionThrown') t.errors.push('exception: ' + (m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text));
      if (m.method === 'Runtime.consoleAPICalled' && ['error', 'assert'].includes(m.params.type)) t.errors.push('console.' + m.params.type + ': ' + m.params.args.map(a => a.value ?? a.description).join(' '));
      if (m.method === 'Log.entryAdded' && m.params.entry.level === 'error') t.errors.push('log: ' + m.params.entry.text + ' ' + (m.params.entry.url || ''));
      if (m.method === 'Network.requestWillBeSent') t.reqs.push(m.params.request.url);
      if (m.method === 'Network.responseReceived' && m.params.response.status >= 400) t.bad.push(m.params.response.status + ' ' + m.params.response.url);
      if (m.method === 'Network.loadingFailed' && !m.params.canceled) t.bad.push('failed ' + m.params.errorText); });
    for (const d of ['Page', 'Runtime', 'Log', 'Network']) await t.send(d + '.enable');
    if (url) { await t.send('Page.navigate', { url }); }
    return t;
  }
  return { newTab, send, kill: async () => { try { ws.close(); } catch {} p.kill(); await sleep(500); } };
}
const readyShown = t => t.eval(`(()=>{var e=document.getElementById('ready');return !!e&&!e.hidden&&getComputedStyle(e).display!=='none'})()`);
async function waitReady(t, ms = 8000) { const end = Date.now() + ms; while (Date.now() < end) { if (await readyShown(t).catch(() => false)) return true; await sleep(250); } return false; }
const cacheInfo = t => t.eval(`(async()=>{var o={};for(var k of await caches.keys()){o[k]=(await (await caches.open(k)).keys()).map(r=>new URL(r.url).pathname)}return o})()`);
async function animated(t, tag) { const a = []; for (let i = 0; i < 3; i++) { a.push(await t.shot(`${tag}-${i}.png`)); await sleep(600); } return new Set(a).size; }
const tmpProfile = n => fs.mkdtempSync(path.join(os.tmpdir(), 'tg-' + n + '-'));
const rmrf = p => { try { fs.rmSync(p, { recursive: true, force: true }); } catch {} };

const PORT = 8100 + Math.floor(Math.random() * 500);
const BASE = `http://localhost:${PORT}/train-game/`;
const EXPECT = ['/train-game/', '/train-game/index.html', '/train-game/manifest.json', '/train-game/css/style.css', '/train-game/js/pwa.js', '/train-game/js/logic.js', '/train-game/js/play.js', '/train-game/js/home.js', '/train-game/js/hud.js', '/train-game/css/quiz.css', '/train-game/js/quiz.js', '/train-game/js/riders.js', '/train-game/js/quiz-ui.js', '/train-game/js/main.js', '/train-game/css/mission.css', '/train-game/js/missions.js', '/train-game/js/mission-ui.js', '/train-game/icons/icon-192.png', '/train-game/icons/icon-512.png', '/train-game/icons/icon-maskable-512.png'];

// 시험 1, 2, 6
{
  const prof = tmpProfile('a'); let srv = await makeServer(PORT, { missing: new Set() }); const br = await launch(prof);
  try {
    const t = await br.newTab(BASE);
    const ready = await waitReady(t);
    const sw = await t.eval(`navigator.serviceWorker.getRegistration().then(r=>r&&r.active&&r.active.state)`);
    const ci = await cacheInfo(t); const keys = Object.keys(ci); const paths = ci[keys[0]] || [];
    const missing = EXPECT.filter(e => !paths.includes(e));
    rec('1 첫 접속: 콘솔 오류/404 없음', t.errors.length === 0 && t.bad.length === 0, `errors=${JSON.stringify(t.errors)} bad=${JSON.stringify(t.bad)}`);
    rec('1 SW 활성 + 캐시 전체 + 준비 완료 표시', ready && sw === 'activated' && missing.length === 0, `ready=${ready} sw=${sw} caches=${keys} missing=${JSON.stringify(missing)}`);
    await t.shot('first-load.png');
    const m = await t.send('Page.getInstallabilityErrors');
    rec('6 manifest 설치 조건', (m.installabilityErrors || []).length === 0, `installabilityErrors=${JSON.stringify(m.installabilityErrors)}`);
    // 외부 출처
    const ext = t.reqs.filter(u => !u.startsWith(`http://localhost:${PORT}/`) && !u.startsWith('data:') && !u.startsWith('blob:'));
    rec('6 외부 출처 요청 없음(첫 접속)', ext.length === 0, `외부=${JSON.stringify(ext)} 총 ${t.reqs.length}건`);
    await t.close();
    // 서버 끄기
    await srv.close();
    let down = false; try { await fetch(BASE, { signal: AbortSignal.timeout(1500) }); } catch { down = true; }
    const t2 = await br.newTab(BASE); await sleep(2000);
    const r2 = await waitReady(t2, 4000);
    const d2 = await animated(t2, 'offline-reload');
    rec('2 오프라인 새 탭(/train-game/) 열림+움직임', down && d2 > 1 && t2.errors.length === 0, `서버종료확인=${down} 서로 다른 프레임=${d2}/3 ready=${r2} errors=${JSON.stringify(t2.errors)}`);
    await t2.send('Page.reload'); await sleep(2000);
    const d3 = await animated(t2, 'offline-reload2');
    rec('2 오프라인 새로 고침', d3 > 1, `서로 다른 프레임=${d3}/3 title=${await t2.eval('document.title')}`);
    await t2.close();
    const t3 = await br.newTab(BASE + 'index.html'); await sleep(2000);
    const d4 = await animated(t3, 'offline-starturl');
    rec('2 오프라인 새 탭 start_url(index.html)', d4 > 1 && t3.errors.length === 0, `서로 다른 프레임=${d4}/3 errors=${JSON.stringify(t3.errors)}`);
    await t3.close();
    // 5 화면
    const t4 = await br.newTab(BASE); await sleep(1500);
    for (const [w, h, dm] of [[1280, 800, false], [1024, 600, false], [800, 360, true], [800, 1280, true]]) {
      await t4.send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile: dm }); await sleep(800);
      const sz = await t4.eval(`[innerWidth,innerHeight,document.documentElement.scrollWidth,document.documentElement.scrollHeight]`);
      await t4.shot(`view-${w}x${h}.png`); console.log('  viewport', w, h, sz);
    }
    rec('5 화면 스크린샷 저장', true, `${OUT} (육안 확인 필요)`);
    await t4.close();
  } catch (e) { rec('시험 1/2/5/6 실행 오류', false, e.stack); }
  await br.kill(); await srv.close().catch(() => {}); rmrf(prof);
}
// 시험 3
{
  const prof = tmpProfile('b'); const srv = await makeServer(PORT, { missing: new Set(['icons/icon-512.png']) }); const br = await launch(prof);
  try {
    const t = await br.newTab(BASE); const ready = await waitReady(t, 8000);
    const sw = await t.eval(`navigator.serviceWorker.getRegistration().then(r=>r?(r.active&&r.active.state)||'none-active':'noreg')`);
    rec('3 파일 404면 준비 완료 미표시', !ready, `ready=${ready} swActive=${sw} (실패 시 SW 미설치가 기대)`);
    await t.shot('save-fail.png'); await t.close();
  } catch (e) { rec('시험 3 실행 오류', false, e.stack); }
  await br.kill(); await srv.close(); rmrf(prof);
}
// 시험 4
{
  const mVer = fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8').match(/CACHE_VERSION\s*=\s*'(v(\d+))'/);
  if (!mVer) throw new Error('CACHE_VERSION not found in sw.js');
  const curVer = mVer[1], nextVer = 'v' + (Number(mVer[2]) + 1);
  const prof = tmpProfile('c'); const opts = { missing: new Set() }; const srv = await makeServer(PORT, opts); const br = await launch(prof);
  try {
    const t = await br.newTab(BASE); await waitReady(t);
    const before = Object.keys(await cacheInfo(t));
    opts.swVersion = nextVer;
    await t.eval(`navigator.serviceWorker.getRegistration().then(r=>r.update())`);
    let after = []; for (let i = 0; i < 20; i++) { await sleep(500); after = Object.keys(await cacheInfo(t)); if (after.length === 1 && after[0].endsWith(nextVer)) break; }
    const ctl = await t.eval(`navigator.serviceWorker.getRegistration().then(r=>r.active.state)`);
    rec('4 캐시 버전 교체', before.join() === 'train-game-' + curVer && after.join() === 'train-game-' + nextVer, `전=${before} 후=${after} sw=${ctl}`);
    await t.close();
  } catch (e) { rec('시험 4 실행 오류', false, e.stack); }
  await br.kill(); await srv.close(); rmrf(prof);
}
fs.writeFileSync(path.join(OUT, 'results.json'), JSON.stringify(results, null, 1));
process.exit(results.some(r => r.ok === false) ? 1 : 0);
