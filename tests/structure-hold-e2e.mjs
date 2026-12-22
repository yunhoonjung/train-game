// 길게 누르기 -> 끌어 이동 / 떼면 메뉴 E2E(실제 브라우저). 사용법: node tests/structure-hold-e2e.mjs [스크린샷폴더]
import fs from 'node:fs';
import path from 'node:path';
import * as H from './_v4-head.mjs';
const { ROOT, sleep, rec, tmpProfile, makeServer, launch, mobile, tap, tdo, centerOf, cellPx } = H;
const SHOT = path.resolve(process.argv[2] || 'C:\\Temp\\train-game-hold-shots'); fs.mkdirSync(SHOT, { recursive: true });
const PORT = 9400 + Math.floor(Math.random() * 400), BASE = `http://localhost:${PORT}/train-game/`;
const shot = async (t, n) => fs.writeFileSync(path.join(SHOT, n), Buffer.from((await t.send('Page.captureScreenshot', { format: 'png' })).data, 'base64'));
const srv = await makeServer(PORT, { root: ROOT }); const br = await launch(tmpProfile('hold'));
try {
  const t = await br.newTab(); await mobile(t, 800, 1000, 1);
  await t.send('Page.navigate', { url: BASE + '?notut=1' }); await sleep(1400);
  await t.eval('localStorage.clear()'); await t.send('Page.reload'); await sleep(1400);
  await tap(t, await centerOf(t, '.hm-green'), 40); await sleep(1000);
  const err = []; 
  await t.eval(`(()=>{var g=TrainPlay.game; g.place(24,24,'grandStation',0); g.place(20,20,'station',0); TrainPlay.view.goTo(26,26,0,64); return 1})()`); await sleep(600);
  const st0 = await t.eval(`JSON.stringify(TrainPlay.game.structureAt(24,24))`);
  const p = await cellPx(t, 24, 24), q = await cellPx(t, 20, 20);
  // 1) 길게 누르고 끌기: 3칸 오른쪽 아래 빈 곳
  const z = await t.eval('TrainPlay.view.camera()[2]');
  await tdo(t, 'touchStart', [{ ...p, r: 4, id: 0 }]); await sleep(900);
  await tdo(t, 'touchMove', [{ x: p.x + z * 3, y: p.y + z * 2, r: 4, id: 0 }]); await sleep(200);
  await tdo(t, 'touchMove', [{ x: p.x + z * 3.2, y: p.y + z * 2.1, r: 4, id: 0 }]); await sleep(200);
  await shot(t, 'drag-ok.png');
  await tdo(t, 'touchEnd', []); await sleep(300);
  const moved = await t.eval(`JSON.stringify(TrainPlay.game.structureAt(27,26))`);
  rec('E1 길게 누르고 끌면 대형역 이동', moved !== 'null' && JSON.parse(moved).t === 'grandStation', moved);
  // 2) 불가 자리(역 위)에 놓기 -> 원위치
  const a = await cellPx(t, 27, 26), b = await cellPx(t, 20, 20);
  await tdo(t, 'touchStart', [{ ...a, r: 4, id: 0 }]); await sleep(900);
  await tdo(t, 'touchMove', [{ x: b.x, y: b.y, r: 4, id: 0 }]); await sleep(250); await tdo(t, 'touchMove', [{ x: b.x + 2, y: b.y, r: 4, id: 0 }]); await sleep(250);
  await shot(t, 'drag-bad.png');
  await tdo(t, 'touchEnd', []); await sleep(300);
  rec('E2 놓을 수 없는 자리는 원위치', (await t.eval(`TrainPlay.game.structureAt(27,26)!=null`)) === true);
  const q2 = await cellPx(t, 20, 20);
  // 3) 길게 누르고 떼면 메뉴
  await tdo(t, 'touchStart', [{ ...q2, r: 4, id: 0 }]); await sleep(900); await tdo(t, 'touchEnd', []); await sleep(300);
  const btns = await t.eval(`Array.from(document.querySelectorAll('.pl-obj-btn')).map(function(b){return b.getAttribute('aria-label')}).join(',')`);
  rec('E3 떼면 [회전][지우기] 메뉴(이동 없음)', btns === '회전,지우기', btns);
  await shot(t, 'menu.png');
  // 4) 바깥 탭 -> 닫힘
  await tap(t, { x: 40, y: 400 }, 40); await sleep(200);
  rec('E4 바깥 탭하면 닫힘', (await t.eval(`document.querySelectorAll('.pl-obj-menu').length`)) === 0);
  // 5) 지우기
  await tdo(t, 'touchStart', [{ ...q2, r: 4, id: 0 }]); await sleep(900); await tdo(t, 'touchEnd', []); await sleep(300);
  await tap(t, await centerOf(t, '.pl-obj-del'), 40); await sleep(300);
  rec('E5 지우기 삭제', (await t.eval(`TrainPlay.game.structureAt(20,20)`)) === null);
  // 6~8) 이동 후 자동 회전: 가로 레일 -> 가로, 세로 레일 -> 세로, 빈 자리 -> 유지
  await t.eval(`(()=>{var g=TrainPlay.game; for(var i=0;i<6;i++){g.place(10+i,32,'straight',0); g.place(18,26+i,'straight',1);} g.place(16,22,'station',1); TrainPlay.view.goTo(16,29,0,48); return 1})()`); await sleep(500);
  const dragTo = async (fx, fy, tx, ty) => {
    const a = await cellPx(t, fx, fy), b = await cellPx(t, tx, ty);
    await tdo(t, 'touchStart', [{ ...a, r: 4, id: 0 }]); await sleep(900);
    await tdo(t, 'touchMove', [{ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, r: 4, id: 0 }]); await sleep(150);
    await tdo(t, 'touchMove', [{ x: b.x, y: b.y, r: 4, id: 0 }]); await sleep(250);
    await tdo(t, 'touchMove', [{ x: b.x + 1, y: b.y, r: 4, id: 0 }]); await sleep(250);
    await tdo(t, 'touchEnd', []); await sleep(300);
  };
  const rotAt = (x, y) => t.eval(`(()=>{var s=TrainPlay.game.structureAt(${x},${y}); return s?s.r%2:-1})()`);
  await dragTo(16, 22, 11, 32);
  rec('E6 가로 레일 자리로 옮기면 가로(0)', (await rotAt(11, 32)) === 0, String(await rotAt(11, 32)));
  await shot(t, 'auto-rot-h.png');
  await dragTo(11, 32, 18, 28);
  rec('E7 세로 레일 자리로 옮기면 세로(1)', (await rotAt(18, 28)) === 1, String(await rotAt(18, 28)));
  await shot(t, 'auto-rot-v.png');
  await dragTo(18, 28, 14, 24);
  rec('E8 빈 자리는 방향 유지(1)', (await rotAt(14, 24)) === 1, String(await rotAt(14, 24)));
  // 9) 스냅: 선로에서 1~2칸 떨어진 곳에 놓아도 선로 칸으로 붙는다
  await t.eval(`(()=>{var g=TrainPlay.game; for(var i=0;i<6;i++){g.place(32,40+i,'straight',1);} g.place(26,40,'station',0); TrainPlay.view.goTo(30,42,0,48); return 1})()`); await sleep(500);
  await dragTo(26, 40, 30, 41);
  const sn = await t.eval(`(()=>{var s=TrainPlay.game.structureAt(32,41)||TrainPlay.game.structureAt(32,40); return s?s.x+','+s.y+','+s.r%2:'null'})()`);
  rec('E9 선로 2칸 옆에 놓아도 선로 칸으로 스냅(세로)', /^32,4[01],1$/.test(sn), sn);
} finally { try { br.kill && br.kill(); } catch (e) {} try { srv.close && srv.close(); } catch (e) {} }
const R = H.results; console.log(R.filter(r => r.ok).length + '/' + R.length); process.exit(0);
