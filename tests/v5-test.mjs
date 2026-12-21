// v5 실행 시험(2~5, 7): 크기별 열림, 손짓, 묶음 메뉴, 분기, 개수. 사용법: node tests/v5-test.mjs [출력폴더]
import * as H from './_v4-head.mjs';
const { ROOT, sleep, rec, results, tmpProfile, rmrf, makeServer, launch, tdo, mobile, drag, tap, centerOf, tapHud, cellPx, SNAP, cnt } = H;
const PORT = 8800 + Math.floor(Math.random() * 300), BASE = `http://localhost:${PORT}/train-game/`;
const srv = await makeServer(PORT, { root: ROOT });
const prof = tmpProfile('v5'); const br = await launch(prof);
const safe = async (n, fn) => { try { await fn(); } catch (e) { rec(n, false, '시험 오류 ' + e.message.slice(0, 300)); } };
const J = async (t, e) => JSON.parse(await t.eval(`JSON.stringify(${e})`));
const cam = t => J(t, 'TrainPlay.view.camera()');
const waitFor = async (t, expr, ms = 8000) => { for (let i = 0; i < ms / 100; i++) { if (await t.eval(expr).catch(() => false)) return true; await sleep(100); } return false; };
async function start(t, w, h, qs = '') {   // 첫 화면 -> 놀기
  await mobile(t, w, h, 1);
  await t.send('Page.navigate', { url: BASE + qs }); await waitFor(t, `!!document.querySelector('.hm-green')`); await sleep(1000);
  const info = await J(t, `(()=>{var o={};['미션','놀기'].forEach(function(l){var e=document.querySelector('.hm-btn[aria-label="'+l+'"]');if(!e){o[l]=null;return}var r=e.getBoundingClientRect();o[l]={v:getComputedStyle(e).display!=='none'&&r.width>0&&r.left>=0&&r.top>=0&&r.right<=innerWidth&&r.bottom<=innerHeight}});return o})()`);
  await tap(t, await centerOf(t, '.hm-green')); await waitFor(t, `typeof TrainPlay!=='undefined'&&!!TrainPlay.game`); await sleep(900);
  return info;
}
const fit = async (t, x, y, z) => { await t.eval(`TrainPlay.view.goTo(${x},${y},100,${z})`); await sleep(500); };
const sw = (t, x, y) => J(t, `TrainPlay.game.switchAt(${x},${y})`);
const cell = (t, x, y) => J(t, `TrainPlay.game.get(${x},${y})`);

try {
  /* 2. 크기별 */
  for (const [w, h] of [[400, 780], [360, 640], [1280, 800], [700, 280]]) await safe(`2 ${w}x${h}`, async () => {
    const t = await br.newTab(); await t.eval('1');
    const info = await start(t, w, h);
    const inP = await J(t, `(()=>{var bad=[];document.querySelectorAll('.hud-b').forEach(function(e){if(e.style.display==='none'||e.style.visibility==='hidden')return;var r=e.getBoundingClientRect();if(r.width&&(r.left<-1||r.top<-1||r.right>innerWidth+1||r.bottom>innerHeight+1))bad.push(e.getAttribute('aria-label'))});return {bad:bad,sx:document.documentElement.scrollWidth>innerWidth,play:!!TrainPlay.game}})()`);
    const ok = info['미션'] && info['미션'].v && info['놀기'] && info['놀기'].v && inP.play && inP.bad.length === 0 && !inP.sx && t.errors.length === 0;
    rec(`2 ${w}x${h} 첫 화면(미션 버튼 보임)->놀기, 버튼 화면 안, 콘솔 오류 0`, ok, `버튼=${JSON.stringify(info)} 밖으로 나간 HUD=${JSON.stringify(inP.bad)} 가로스크롤=${inP.sx} 오류=${JSON.stringify(t.errors)}`);
    await t.close();
  });

  /* 3. 손짓(400x780, 연필 모드 꺼짐 = 기본) */
  const t = await br.newTab(); await t.eval('1'); await start(t, 400, 780);
  await safe('3 한 손가락 끌기 이동', async () => {
    await t.eval(`TrainPlay.game.clear()`); await fit(t, 66, 57, 48);
    const c0 = await cam(t), n0 = await cnt(t);
    await drag(t, [{ x: 220, y: 420 }, { x: 120, y: 330 }], { step: 8, gap: 14 }); await sleep(900);
    const c1 = await cam(t), n1 = await cnt(t);
    rec('3 한 손가락 끌기 = 판 이동(선 안 그어짐)', Math.hypot(c1[0] - c0[0], c1[1] - c0[1]) > 0.5 && n1 === n0 && c1[2] === c0[2], `카메라 ${JSON.stringify(c0.map(v => +v.toFixed(2)))} -> ${JSON.stringify(c1.map(v => +v.toFixed(2)))} 칸 ${n0}->${n1}`);
  });
  await safe('3 톡 조각 놓기', async () => {
    await fit(t, 66, 57, 48); const n0 = await cnt(t); const p = await cellPx(t, 66, 57); await tap(t, p); await sleep(300);
    const n1 = await cnt(t), c = await cell(t, 66, 57);
    rec('3 톡 = 조각 놓기', n1 === n0 + 1 && !!c, `칸 ${n0}->${n1} 칸(66,57)=${JSON.stringify(c)}`);
  });
  await safe('3 핀치 확대', async () => {
    await fit(t, 66, 57, 40); const z0 = (await cam(t))[2];
    const A = { x: 160, y: 390 }, B = { x: 240, y: 390 };
    await tdo(t, 'touchStart', [{ ...A, id: 0 }, { ...B, id: 1 }]);
    for (let k = 1; k <= 12; k++) { await tdo(t, 'touchMove', [{ x: A.x - k * 6, y: A.y, id: 0 }, { x: B.x + k * 6, y: B.y, id: 1 }]); await sleep(16); }
    await tdo(t, 'touchEnd', []); await sleep(600);
    const z1 = (await cam(t))[2];
    rec('3 두 손가락 핀치 = 확대', z1 > z0 * 1.2, `z ${z0.toFixed(1)} -> ${z1.toFixed(1)}`);
  });
  await safe('3 쥔 손가락', async () => {
    await fit(t, 66, 57, 48); const c0 = await cam(t), n0 = await cnt(t);
    await tdo(t, 'touchStart', [{ x: 60, y: 600, id: 0 }]); await sleep(200);
    await tdo(t, 'touchStart', [{ x: 60, y: 600, id: 0 }, { x: 250, y: 400, id: 1 }]);
    for (let k = 1; k <= 12; k++) { await tdo(t, 'touchMove', [{ x: 60, y: 600, id: 0 }, { x: 250 - k * 10, y: 400 - k * 5, id: 1 }]); await sleep(16); }
    await tdo(t, 'touchEnd', []); await sleep(800);
    const c1 = await cam(t), n1 = await cnt(t);
    rec('3 쥔 손가락(한 점 누른 채 다른 손가락 끌기) = 이동, 선 안 그어짐', Math.hypot(c1[0] - c0[0], c1[1] - c0[1]) > 0.3 && n1 === n0, `카메라 ${JSON.stringify(c0.map(v => +v.toFixed(2)))} -> ${JSON.stringify(c1.map(v => +v.toFixed(2)))} 칸 ${n0}->${n1}`);
  });
  rec('3 (앞 항목들) 콘솔 오류 0', t.errors.length === 0, JSON.stringify(t.errors));

  /* 4. 묶음 메뉴 (400x780) */
  await safe('4 묶음', async () => {
    await t.eval(`TrainPlay.game.clear()`);
    for (const key of ['workBundle', 'viewBundle', 'railBundle', 'trainBundle']) {
      const before = await J(t, `(()=>{var e=document.querySelector('.hud-b[aria-label="${key}"]');var b=e.getBoundingClientRect();return {y:b.top,tf:e.style.transform}})()`);
      await tapHud(t, key, 60); await sleep(700);
      const o = await J(t, `(()=>{var e=document.querySelector('.hud-b[aria-label="${key}"]');var b=e.getBoundingClientRect();var cards=[...document.querySelectorAll('.hud-b')].filter(function(c){return c.hudOpen&&c.style.display!=='none'&&!c.classList.contains('hud-bundle')});
        var bad=[];cards.forEach(function(c){var r=c.getBoundingClientRect();var x=r.left+r.width/2,y=r.top+r.height/2;var top=document.elementFromPoint(x,y);var inside=r.left>=-1&&r.top>=-1&&r.right<=innerWidth+1&&r.bottom<=innerHeight+1;if(!(top&&(top===c||c.contains(top)))||!inside)bad.push(c.getAttribute('aria-label')+(inside?'':'(밖)'))});
        var backs=[...e.querySelectorAll('.hud-back')].map(function(x){return x.style.opacity});
        var bTop=document.elementFromPoint(b.left+b.width/2,b.top+b.height/2);
        return {n:cards.length,bad:bad,y:b.top,tf:e.style.transform,backs:backs,selfOnTop:bTop===e||e.contains(bTop)}})()`);
      const moved = Math.abs(o.y - before.y) >= 5 && /translateY/.test(o.tf);
      rec(`4 ${key} 펼침: 카드 ${o.n}장이 화면 안이고 다른 버튼에 안 가려짐, 묶음 버튼이 움직임(선택 티)`, o.n > 0 && o.bad.length === 0 && moved && o.selfOnTop, `가려지거나 밖=${JSON.stringify(o.bad)} 버튼 y ${before.y.toFixed(0)}->${o.y.toFixed(0)} transform=${o.tf} 뒤카드 투명도=${o.backs} 버튼 위=${o.selfOnTop}`);
      if (key === 'workBundle') await t.shot('v5-bundle-400x780.png');
      await tapHud(t, key, 60); await sleep(700);
      const a = await J(t, `(()=>{var e=document.querySelector('.hud-b[aria-label="${key}"]');var b=e.getBoundingClientRect();var open=[...document.querySelectorAll('.hud-b')].filter(function(c){return c.hudOpen&&!c.classList.contains('hud-bundle')&&c.style.visibility!=='hidden'}).length;
        return {y:b.top,tf:e.style.transform,backs:[...e.querySelectorAll('.hud-back')].map(function(x){return x.style.opacity}),open:open,faded:document.querySelectorAll('.hud-faded').length}})()`);
      rec(`4 ${key} 접기: 원래 위치와 겹침 표시 복귀`, Math.abs(a.y - before.y) < 1 && (a.tf === 'none' || a.tf === '') && a.open === 0 && a.faded === 0 && a.backs.every(v => +v > 0), `y ${before.y.toFixed(0)}->${a.y.toFixed(0)} transform=${a.tf} 뒤카드 투명도=${a.backs} 보이는 카드=${a.open} 흐림=${a.faded}`);
    }
  });
  rec('4 (묶음) 콘솔 오류 0', t.errors.length === 0, JSON.stringify(t.errors));
  await t.close();

  /* 5. 분기 (1280x800) */
  const tb = await br.newTab(); await tb.eval('1'); await start(tb, 1280, 800);
  const YS = [{ k: 'yl', x: 60, br: { up: 1, left: 1 } }, { k: 'yr', x: 66, br: { up: 1, right: 1 } }, { k: 'yt', x: 72, br: { left: 1, right: 1 } }];
  await safe('5 분기 설치', async () => {
    await tb.eval(`(()=>{var g=TrainPlay.game;g.clear();g.setBudget(null);` + YS.map(Y => {
      let s = `g.place(${Y.x},57,'straight',1);g.place(${Y.x},58,'straight',1);`;
      if (Y.br.up) s += `g.place(${Y.x},55,'straight',1);g.place(${Y.x},54,'straight',1);`;
      if (Y.br.left) s += `g.place(${Y.x - 1},56,'straight',0);g.place(${Y.x - 2},56,'straight',0);`;
      if (Y.br.right) s += `g.place(${Y.x + 1},56,'straight',0);g.place(${Y.x + 2},56,'straight',0);`;
      return s;
    }).join('') + `})()`);
    await fit(tb, 66, 56, 60);
    for (const Y of YS) {
      await tapHud(tb, 'railBundle', 60); await sleep(600);
      await tapHud(tb, 'piece ' + Y.k, 60); await sleep(300);
      await tap(tb, await cellPx(tb, Y.x, 56)); await sleep(300);
    }
    const info = await J(tb, `[60,66,72].map(function(x){var p=TrainPlay.game.get(x,56);return p&&p.t+p.r+JSON.stringify(TrainPlay.game.switchAt(x,56))})`);
    rec('5 Y 3종(yl yr yt)을 카드로 골라 톡해 놓음', info.every(s => s && /^y[lrt]/.test(s)), JSON.stringify(info));
  });
  const TRAIN_JS = (x, state) => `new Promise(function(res){var g=TrainPlay.game;g.stopTrain();g.startTrain(${x},58,2);TrainPlay.resume();var seen={};var id=setInterval(function(){var p=g.pose(0);if(p){var cx=Math.floor(p.x),cy=Math.floor(p.y);seen[cx+','+cy]=1}},30);setTimeout(function(){clearInterval(id);res(Object.keys(seen))},3300)})`;
  const side = (Y, seen) => ['up:' + Y.x + ',55', 'left:' + (Y.x - 1) + ',56', 'right:' + (Y.x + 1) + ',56'].filter(s => seen.includes(s.split(':')[1])).map(s => s.split(':')[0]);
  const sideOf = {};
  for (const Y of YS) await safe(`5 ${Y.k} 전환과 주행`, async () => {
    await fit(tb, Y.x, 56, 70);
    const s0 = (await sw(tb, Y.x, 56)).state;
    const seenA = await tb.eval(TRAIN_JS(Y.x)); const sa = side(Y, seenA);
    await tb.eval(`(()=>{var g=TrainPlay.game,d=g.dump();d.tr=[];g.load(d,{fixed:false});})()`); await sleep(200);
    await tap(tb, await cellPx(tb, Y.x, 56)); await sleep(300);
    const s1 = (await sw(tb, Y.x, 56)).state;
    const seenB = await tb.eval(TRAIN_JS(Y.x)); const sb = side(Y, seenB);
    await tb.eval(`TrainPlay.game.stopTrain()`);
    sideOf[Y.k] = [s0, sa, s1, sb];
    rec(`5 ${Y.k}: 톡하면 상태 전환, 기차는 열린 길로만`, s1 === 1 - s0 && sa.length === 1 && sb.length === 1 && sa[0] !== sb[0], `상태 ${s0}->${s1} 갈린 쪽 ${JSON.stringify(sa)} -> ${JSON.stringify(sb)} 지난 칸A=${seenA} B=${seenB}`);
  });
  await safe('5 예약', async () => {
    const Y = YS[0]; await fit(tb, Y.x, 56, 70);
    const before = (await sw(tb, Y.x, 56)).state;
    await tb.eval(`(()=>{var g=TrainPlay.game;g.stopTrain();g.setSpeed(0.4);g.startTrain(${Y.x},58,2);TrainPlay.resume();})()`);
    let locked = false; for (let i = 0; i < 100 && !locked; i++) { locked = (await sw(tb, Y.x, 56)).locked; if (!locked) await sleep(30); }
    const scanPt = () => J(tb, `(()=>{var g=TrainPlay.game,v=TrainPlay.view,z=v.camera()[2],rs=Math.max(0.5*z,28),rt=Math.max(0.5*z,28),c=(function(q){return {x:q.x,y:q.y}})(v.toScreen(${Y.x}+0.5,56.5)),ps=g.poses(0).filter(function(p){return p.shown}).map(function(p){var q=v.toScreen(p.x,p.y);return {x:q.x,y:q.y}}),best=null;for(var r=0;r<=rs-3;r+=3){for(var a=0;a<6.28;a+=0.2){var x=c.x+r*Math.cos(a),y=c.y+r*Math.sin(a);var ok=ps.every(function(q){return Math.hypot(q.x-x,q.y-y)>rt+2});if(ok&&(!best||r<best.r))best={x:x,y:y,r:r}}}return {pt:best,cars:ps.length}})()`);
    let pt = { pt: null, cars: 0 }, tapped = false;
    for (let i = 0; i < 400 && !tapped; i++) { const l = (await sw(tb, Y.x, 56)).locked; if (!l && i > 5) break; pt = await scanPt(); if (l && pt.pt) { await tap(tb, pt.pt, 20); tapped = true; } else await sleep(30); }
    const mid = await sw(tb, Y.x, 56); const mark = await tb.eval(`!!document.querySelector('.pl-wait')`);
    for (let i = 0; i < 150 && (await sw(tb, Y.x, 56)).locked; i++) await sleep(100); await sleep(300);
    const aft = await sw(tb, Y.x, 56);
    await tb.eval(`TrainPlay.game.stopTrain()`);
    rec('5 기차가 걸친 분기 톡 = 예약(바로 안 바뀜), 지나간 뒤 전환', locked && mid.pending && mid.state === before && aft.state === 1 - before && !aft.pending, `걸침=${locked} 차 안 닿는 톡 지점=${JSON.stringify(pt)} 톡 직후=${JSON.stringify(mid)} 표시=${mark} 지나간 뒤=${JSON.stringify(aft)}`);
  });
  await safe('5 저장 새로고침', async () => {
    // yr만 한 번 더 전환해 세 개 상태를 섞은 뒤 저장
    await fit(tb, 66, 56, 70); await tap(tb, await cellPx(tb, 66, 56)); await sleep(300);
    const s = [await sw(tb, 60, 56), await sw(tb, 66, 56), await sw(tb, 72, 56)].map(o => o.state);
    await tb.eval(`TrainPlay.pause()`); await sleep(400);
    await tb.send('Page.reload'); await waitFor(tb, `!!document.querySelector('.hm-green')`); await sleep(500);
    await tap(tb, await centerOf(tb, '.hm-green')); await waitFor(tb, `typeof TrainPlay!=='undefined'&&!!TrainPlay.game&&!!TrainPlay.game.get(60,56)`); await sleep(500);
    const s2 = [await sw(tb, 60, 56), await sw(tb, 66, 56), await sw(tb, 72, 56)].map(o => o && o.state);
    rec('5 저장 후 새로고침해도 분기 3개 상태 유지', JSON.stringify(s) === JSON.stringify(s2), `전 ${JSON.stringify(s)} 후 ${JSON.stringify(s2)}`);
  });
  await safe('5 지우고 되돌리기', async () => {
    await fit(tb, 72, 56, 70);
    const st0 = (await sw(tb, 72, 56)).state;
    await tapHud(tb, 'erase', 60); await sleep(200);
    await tap(tb, await cellPx(tb, 72, 56)); await sleep(300);
    const gone = await cell(tb, 72, 56);
    await tapHud(tb, 'undo', 60); await sleep(300);
    const back = await cell(tb, 72, 56), st1 = await sw(tb, 72, 56);
    rec('5 분기를 지우개로 지우고 되돌리기하면 돌아오고 상태 복원', gone === null && back && st1 && st1.state === st0, `지운 뒤=${JSON.stringify(gone)} 되돌린 뒤=${JSON.stringify(back && back.t)} 상태 ${st0}->${st1 && st1.state}`);
  });
  await safe('5b 교차 옆 칸 톡', async () => {
    await tb.eval(`(()=>{var g=TrainPlay.game;g.clear();g.setBudget(null)})()`); await fit(tb, 66, 56, 70);
    await tapHud(tb, 'railBundle', 60); await sleep(600); await tapHud(tb, 'piece cross', 60); await sleep(300);
    await tap(tb, await cellPx(tb, 66, 56)); await sleep(250);
    await tapHud(tb, 'railBundle', 60); await sleep(600); await tapHud(tb, 'piece straight', 60); await sleep(300);
    const far = await cellPx(tb, 70, 56); await tap(tb, far); await sleep(250);
    const cr = await cell(tb, 66, 56), p2 = await cellPx(tb, 66, 57); await tap(tb, p2); await sleep(250);
    const adj = await cell(tb, 66, 57); await tap(tb, await cellPx(tb, 67, 57)); await sleep(250); const diag = await cell(tb, 67, 57);
    rec('5b 교차(분기) 옆 칸(위아래좌우, 대각선)을 톡하면 조각이 놓임', !!adj && !!diag, `교차=${JSON.stringify(cr && cr.t)} 옆 칸(66,57)=${JSON.stringify(adj)} 대각선(67,57)=${JSON.stringify(diag)} (없으면 null: 안 놓임)`);
  });
  rec('5 (분기) 콘솔 오류 0', tb.errors.length === 0, JSON.stringify(tb.errors));
  await tb.close();

  /* 7. 개수 (연필 모드를 켜서 긋기) */
  const tc = await br.newTab(); await tc.eval('1'); await mobile(tc, 400, 780, 1);
  await tc.send('Page.navigate', { url: BASE + '?draw=1' }); await waitFor(tc, `!!document.querySelector('.hm-green')`); await sleep(500);
  await tc.eval(`localStorage.clear()`); await tc.send('Page.reload'); await waitFor(tc, `!!document.querySelector('.hm-green')`); await sleep(500);
  await tap(tc, await centerOf(tc, '.hm-green')); await waitFor(tc, `typeof TrainPlay!=='undefined'&&!!TrainPlay.game`); await sleep(900);
  await safe('7 개수', async () => {
    await fit(tc, 66, 57, 48);
    const b0 = await J(tc, 'TrainPlay.game.getBudget()');
    const a = await cellPx(tc, 64, 55), b = await cellPx(tc, 68, 55);
    await drag(tc, [a, b], { step: 8, gap: 10 }); await sleep(300);
    const b1 = await J(tc, 'TrainPlay.game.getBudget()');
    rec('7 선을 그으면 선로 개수 감소', b1.rail < b0.rail, `rail ${b0.rail}->${b1.rail}`);
    const ic = await J(tc, `(()=>{var o={};['rail','obj'].forEach(function(k){var e=document.querySelector('.hud-cell[aria-label="quiz '+k+'"]');if(!e){o[k]=null;return}var r=e.getBoundingClientRect();var vis=e.querySelector('svg,canvas,img')||getComputedStyle(e.querySelector('.hud-cbody')||e).backgroundImage!=='none';o[k]={w:r.width,h:r.height,icon:!!vis,html:e.innerHTML.slice(0,160).replace(/\\s+/g,' ')}});return o})()`);
    rec('7 개수 표시 2종(물건=역 건물, 선로=레일) 아이콘이 보임', ic.rail && ic.obj && ic.rail.w > 20 && ic.obj.w > 20 && ic.rail.icon && ic.obj.icon, JSON.stringify(ic));
    await tap(tc, await centerOf(tc, '.hud-cell[aria-label="quiz rail"]')); await sleep(600);
    const open = await tc.eval(`document.querySelector('.tq')&&document.querySelector('.tq').className.indexOf('tq-on')>=0`);
    const r0 = await J(tc, 'TrainPlay.game.getBudget()');
    rec('7 개수 표시를 누르면 문제 창 열림(남은 개수가 있어도)', !!open, `열림=${open}, rail=${r0.rail}`);
  });
  rec('7 콘솔 오류 0', tc.errors.length === 0, JSON.stringify(tc.errors));
  await tc.close();
} catch (e) { rec('시험 실행 오류', false, e.stack); }
await br.kill(); await srv.close().catch(() => {}); rmrf(prof);
console.log(`\n${results.filter(r => r.ok).length}/${results.length} 통과`);
process.exit(results.some(r => r.ok === false) ? 1 : 0);
