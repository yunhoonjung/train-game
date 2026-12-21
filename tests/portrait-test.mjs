// 핸드폰 세로/가로 배치 시험: 모든 버튼이 화면 안에 완전히 보이는지, 한 손가락 끌기 이동, 톡으로 조각 놓기, 안내문과 메뉴가 안 겹치는지.
// 사용법: node tests/portrait-test.mjs [출력폴더]   (연필 모드는 기본 꺼짐 상태로 연다)
import * as H from './_v4-head.mjs';
const { ROOT, sleep, rec, results, tmpProfile, rmrf, makeServer, launch, mobile, drag, tap, centerOf, tapHud, cellPx, SNAP, cnt, has } = H;
const PORT = 8200 + Math.floor(Math.random() * 300), BASE = `http://localhost:${PORT}/train-game/`;
const srv = await makeServer(PORT, { root: ROOT });
const prof = tmpProfile('pt'); const br = await launch(prof);
const SIZES = [[400, 780], [360, 640], [1280, 800], [700, 280]];
const MIN_TOUCH = 40;

const openPlain = async (t, w, h) => {   // draw=1 없이(기본 설정) 연다
  await mobile(t, w, h, 1);
  await t.send('Page.navigate', { url: BASE }); await sleep(1500);
  await tap(t, await centerOf(t, '.hm-green')); await sleep(900);
};
// 보이는 hud 버튼 목록과 화면 밖으로 나간 것
const AUDIT = `(()=>{var out=[],bad=[],W=innerWidth,H=innerHeight;[].forEach.call(document.querySelectorAll('.hud-b'),function(e){var cs=getComputedStyle(e);if(cs.display==='none'||cs.visibility==='hidden'||+cs.opacity<0.5)return;var r=e.getBoundingClientRect(),isCell=e.classList.contains('hud-cell');var n=e.getAttribute('aria-label');out.push(n);var tol=0.5;if(r.left<-tol||r.top<-tol||r.right>W+tol||r.bottom>H+tol)bad.push(n+'['+[r.left,r.top,r.right,r.bottom].map(Math.round)+']');if(!isCell&&(r.width<${MIN_TOUCH}-0.5||r.height<${MIN_TOUCH}-0.5))bad.push(n+' 작음 '+Math.round(r.width));});return JSON.stringify({n:out.length,names:out,bad:bad,sx:document.documentElement.scrollWidth-W,sy:document.documentElement.scrollHeight-H})})()`;
const audit = async t => JSON.parse(await t.eval(AUDIT));
// 겹침: 안내문 사각형과 보이는 버튼 사각형
const OVERLAP = `(()=>{var b=document.getElementById('ready');var was=b.hidden;b.hidden=false;var a=b.getBoundingClientRect(),hit=[];[].forEach.call(document.querySelectorAll('.hud-b'),function(e){var cs=getComputedStyle(e);if(cs.display==='none'||cs.visibility==='hidden'||+cs.opacity<0.5)return;var r=e.getBoundingClientRect();if(r.left<a.right&&r.right>a.left&&r.top<a.bottom&&r.bottom>a.top)hit.push(e.getAttribute('aria-label'))});b.hidden=was;return JSON.stringify({hit:hit,box:[a.left,a.top,a.right,a.bottom].map(Math.round),W:innerWidth})})()`;
// 펼친 묶음의 카드(보이는 것)마다 중심점의 맨 위 요소가 자기 자신인지(covered: 가려진 것), 뒤 카드(hud-back)가 보이는지
const OPEN_CHECK = name => `(()=>{var bb=document.querySelector('.hud-b[aria-label="${name}"]'),cov=[],n=0;[].forEach.call(document.querySelectorAll('.hud-b'),function(e){var cs=getComputedStyle(e);if(e===bb||e.classList.contains('hud-cell')||cs.display==='none'||cs.visibility==='hidden'||+cs.opacity<0.9||!e.hudOpen)return;n++;var r=e.getBoundingClientRect(),top=document.elementFromPoint(r.left+r.width/2,r.top+r.height/2);if(!top||!e.contains(top))cov.push(e.getAttribute('aria-label'))});var bk=bb.querySelector('.hud-back');return JSON.stringify({n:n,covered:cov,backs:+getComputedStyle(bk).opacity>0.5?'shown':'hidden'})})()`;
const cam = async t => JSON.parse(await t.eval(`JSON.stringify(TrainPlay.view.camera())`));

try {
  for (const [w, h] of SIZES) {
    const t = await br.newTab(); await t.eval('1');
    try {
      await openPlain(t, w, h);
      const a0 = await audit(t);
      rec(`${w}x${h} 닫힌 상태: 모든 버튼이 화면 안, 터치 40 이상, 가로 스크롤 없음`, a0.n > 5 && a0.bad.length === 0 && a0.sx <= 0 && a0.sy <= 0, JSON.stringify({ n: a0.n, bad: a0.bad, sx: a0.sx }));
      rec(`${w}x${h} 연필과 손바닥 버튼 숨김`, !a0.names.includes('draw') && !a0.names.includes('hand'), a0.names.join());
      for (const b of ['workBundle', 'viewBundle', 'railBundle', 'trainBundle']) {
        const c = await centerOf(t, `.hud-b[aria-label="${b}"]`);
        if (!c || (await t.eval(`getComputedStyle(document.querySelector('.hud-b[aria-label="${b}"]')).display`)) === 'none') continue;   // 큰 화면은 위 묶음이 없음
        await tapHud(t, b); await sleep(700);
        const a = await audit(t);
        rec(`${w}x${h} ${b} 펼침: 카드가 모두 화면 안`, a.bad.length === 0 && a.sx <= 0, JSON.stringify({ n: a.n, bad: a.bad }));
        const op = JSON.parse(await t.eval(OPEN_CHECK(b)));
        const c1 = await centerOf(t, `.hud-b[aria-label="${b}"]`), dy = c1.y - c.y, want = c.y < h / 2 ? 1 : -1;
        rec(`${w}x${h} ${b} 펼침: 펼친 카드가 다른 버튼과 개수 칸 위, 눌린 묶음이 ${want > 0 ? '아래' : '위'}로 8~12px 이동`, op.covered.length === 0 && op.n > 0 && dy * want >= 8 && dy * want <= 12 && Math.abs(c1.x - c.x) < 1, JSON.stringify({ n: op.n, covered: op.covered, dy, backs: op.backs }));
        await tapHud(t, b); await sleep(500);
        const c2 = await centerOf(t, `.hud-b[aria-label="${b}"]`);
        rec(`${w}x${h} ${b} 접힘: 원래 자리와 겹침 표시로 복귀`, Math.abs(c2.y - c.y) < 1 && JSON.parse(await t.eval(OPEN_CHECK(b))).backs === 'shown', `dy=${c2.y - c.y}`);
      }
      const ov = JSON.parse(await t.eval(OVERLAP));
      rec(`${w}x${h} 안내문이 메뉴와 겹치지 않음`, ov.hit.length === 0 && ov.box[0] >= 0 && ov.box[2] <= w, JSON.stringify(ov));
      if (w === 400 || w === 360) {
        // 한 손가락 끌기 = 이동 (선로가 생기지 않음)
        await t.eval(`TrainPlay.view.goTo(66,57,10,40)`); await sleep(500);
        const n0 = await cnt(t), c0 = await cam(t);
        await drag(t, [{ x: Math.round(w / 2), y: Math.round(h * 0.4) }, { x: Math.round(w / 2) - 40, y: Math.round(h * 0.4) + 20 }, { x: Math.round(w / 2) - 100, y: Math.round(h * 0.4) + 60 }], { step: 8, gap: 14 }); await sleep(900);
        const c1 = await cam(t);
        rec(`${w}x${h} 한 손가락 끌기로 카메라 이동, 선로 안 생김`, (Math.abs(c1[0] - c0[0]) + Math.abs(c1[1] - c0[1])) > 0.3 && await cnt(t) === n0, `${c0.map(v => +v.toFixed(2))} -> ${c1.map(v => +v.toFixed(2))} 칸 ${n0}->${await cnt(t)}`);
        // 톡 = 조각 놓기
        const cc = await cam(t), ex = Math.round(cc[0]) + 2;
        let ey = Math.round(cc[1]) - 2; while (await t.eval(`!!TrainPlay.game.get(${ex},${ey})`)) ey++;
        const cell = await cellPx(t, ex, ey);
        await tap(t, cell); await sleep(200);
        rec(`${w}x${h} 톡으로 조각 놓기(기본 straight)`, await t.eval(`(()=>{var p=TrainPlay.game.get(${ex},${ey});return p&&p.t})()`) === 'straight', await t.eval(SNAP).then(s => s.slice(-60)));
        // 지우개도 톡, 끌기는 이동
        await tapHud(t, 'erase'); await sleep(100);
        await tap(t, cell); await sleep(200);
        const gone = await t.eval(`!TrainPlay.game.get(${ex},${ey})`);
        const n1 = await cnt(t), c2 = await cam(t);
        await drag(t, [{ x: 300, y: 400 }, { x: 250, y: 400 }, { x: 200, y: 400 }], { step: 8, gap: 14 }); await sleep(700);
        const c3 = await cam(t);
        rec(`${w}x${h} 지우개 톡으로 지우기, 끌기는 이동`, gone && await cnt(t) === n1 && (Math.abs(c3[0] - c2[0]) + Math.abs(c3[1] - c2[1])) > 0.3, `지워짐=${gone}`);
        // 두 손가락 확대는 그대로
        const z0 = (await cam(t))[2];
        await H.tdo(t, 'touchStart', [{ x: 150, y: 400, id: 1 }, { x: 250, y: 400, id: 2 }]);
        for (let i = 1; i <= 12; i++) { await H.tdo(t, 'touchMove', [{ x: 150 - i * 6, y: 400, id: 1 }, { x: 250 + i * 6, y: 400, id: 2 }]); await sleep(16); }
        await H.tdo(t, 'touchEnd', []); await sleep(500);
        rec(`${w}x${h} 두 손가락 확대 유지`, (await cam(t))[2] > z0, `z ${z0.toFixed(1)} -> ${(await cam(t))[2].toFixed(1)}`);
      }
      if ((w === 400 && h === 780) || (w === 1280 && h === 800)) { await t.send('Page.reload').catch(() => {}); await sleep(1500); await tap(t, await centerOf(t, '.hm-green')); await sleep(1200); await t.shot(`portrait-${w}x${h}.png`); }
      // 미션 목록과 미션 화면(1번)
      if (w < 900 || h < 500) { await tapHud(t, 'workBundle'); await sleep(500); }
      await tapHud(t, 'home'); await sleep(500);
      await tap(t, await centerOf(t, '.hm-round')); await sleep(600);
      const lst = JSON.parse(await t.eval(`(()=>{var W=innerWidth,H=innerHeight,bad=[];[].forEach.call(document.querySelectorAll('.ms-card,.ms-home'),function(e){var r=e.getBoundingClientRect();if(r.left<-0.5||r.top<-0.5||r.right>W+0.5||r.bottom>H+0.5)bad.push(e.className+'['+[r.left,r.top,r.right,r.bottom].map(Math.round)+']')});return JSON.stringify({n:document.querySelectorAll('.ms-card').length,bad:bad,sx:document.documentElement.scrollWidth-W,sy:document.documentElement.scrollHeight-H})})()`));
      rec(`${w}x${h} 미션 목록: 12칸이 모두 화면 안, 스크롤 없음`, lst.n === 12 && lst.bad.length === 0 && lst.sx <= 0 && lst.sy <= 0, JSON.stringify(lst));
      await tap(t, await centerOf(t, '.ms-card')); await sleep(1200);
      const ma = await audit(t);
      const gl = JSON.parse(await t.eval(`(()=>{var g=document.querySelector('.ms-goals .ms-goal'),b=document.querySelector('.ms-bulb'),W=innerWidth,hit=[];[g,b].forEach(function(q){var a=q.getBoundingClientRect();[].forEach.call(document.querySelectorAll('.hud-b'),function(e){var cs=getComputedStyle(e);if(cs.display==='none'||cs.visibility==='hidden'||+cs.opacity<0.5)return;var r=e.getBoundingClientRect();if(r.left<a.right&&r.right>a.left&&r.top<a.bottom&&r.bottom>a.top)hit.push(e.getAttribute('aria-label'))})});var a=b.getBoundingClientRect();return JSON.stringify({hit:hit,right:Math.round(a.right),W:W})})()`));
      rec(`${w}x${h} 미션 화면: 버튼이 화면 안, 목표 줄과 전구가 버튼을 가리지 않음`, ma.bad.length === 0 && ma.sx <= 0 && gl.hit.length === 0 && gl.right <= w, JSON.stringify({ bad: ma.bad, gl }));
      rec(`${w}x${h} 콘솔 오류 없음`, t.errors.length === 0, JSON.stringify(t.errors));
    } catch (e) { rec(`${w}x${h} 시험 오류`, false, e.stack.slice(0, 300)); }
    await t.close();
  }
} catch (e) { rec('시험 실행 오류', false, e.stack); }
await br.kill(); await srv.close().catch(() => {}); rmrf(prof);
const fails = results.filter(r => r.ok === false).length;
console.log(`\n${results.length - fails}/${results.length} 통과`);
process.exit(fails ? 1 : 0);
