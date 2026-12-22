// 기차 추가(시작역 고르기), 기차 길게 누르기 메뉴(종류, 따라가기) E2E(실제 브라우저). 사용법: node tests/train-pick-e2e.mjs [스크린샷폴더]
import fs from 'node:fs';
import path from 'node:path';
import * as H from './_v4-head.mjs';
const { ROOT, sleep, rec, tmpProfile, makeServer, launch, mobile, tap, tdo, centerOf } = H;
const SHOT = path.resolve(process.argv[2] || 'C:\\Temp\\train-game-pick-shots'); fs.mkdirSync(SHOT, { recursive: true });
const PORT = 9400 + Math.floor(Math.random() * 400), BASE = `http://localhost:${PORT}/train-game/`;
const shot = async (t, n) => fs.writeFileSync(path.join(SHOT, n), Buffer.from((await t.send('Page.captureScreenshot', { format: 'png' })).data, 'base64'));
const srv = await makeServer(PORT, { root: ROOT }); const br = await launch(tmpProfile('pick'));
try {
  const t = await br.newTab(); await mobile(t, 800, 1000, 1);
  await t.send('Page.navigate', { url: BASE + '?notut=1' }); await sleep(1400);
  await t.eval('localStorage.clear()'); await t.send('Page.reload'); await sleep(1400);
  await tap(t, await centerOf(t, '.hm-green'), 40); await sleep(1000);
  const count = () => t.eval('TrainPlay.game.trains.length');
  const rings = () => t.eval(`document.querySelectorAll('.tt-layer.tt-spot .tt-ring.tt-round').length`);
  const addBtn = H.HUD('addTrain');
  const openAdd = async () => { await tap(t, await centerOf(t, H.HUD('driveTrain')), 40); await sleep(300); await tap(t, await centerOf(t, addBtn), 40); };
  // P1 [기차 추가] -> 줌아웃 + 시작역 고리, 아직 추가 안 됨
  const cam0 = await t.eval('TrainPlay.view.goTo(67.5,64.5,0,96), TrainPlay.view.camera()'); await sleep(300);
  await openAdd(); await sleep(900);
  const z1 = await t.eval('TrainPlay.view.camera()[2]');
  rec('P1 기차 추가 -> 고리 3개, 줌아웃, 대수 그대로', (await rings()) === 3 && z1 < 96 && (await count()) === 1, `rings=${await rings()} z=${z1}`);
  await shot(t, 'pick.png');
  // P2 바깥 탭 -> 취소(추가 없음, 고리 사라짐)
  await tap(t, { x: 400, y: 500 }, 40); await sleep(700);
  rec('P2 바깥 탭 취소: 추가 없음, 고리 없음', (await rings()) === 0 && (await count()) === 1);
  // P3 다시 열고 취소 버튼
  await openAdd(); await sleep(900);
  await tap(t, await centerOf(t, '.tt-spot-cancel'), 40); await sleep(700);
  rec('P3 취소 버튼: 추가 없음', (await rings()) === 0 && (await count()) === 1);
  // P4 역 탭 -> 그 역에서 출발
  await openAdd(); await sleep(900);
  // 열린 고리 중 첫 번째(기차가 서 있는 역은 고리가 없다)를 톡
  const st = await t.eval(`(()=>{var r=document.querySelector('.tt-spot .tt-ring.tt-round').getBoundingClientRect(),c=TrainPlay.view.toCell(r.left+r.width/2,r.top+r.height/2);return {x:r.left+r.width/2,y:r.top+r.height/2,cx:Math.floor(c.x),cy:Math.floor(c.y)}})()`);
  await tap(t, st, 40); await sleep(900);
  const info = await t.eval(`JSON.stringify({n:TrainPlay.game.trains.length,p:TrainPlay.game.pose(1),run:TrainPlay.game.running,rings:document.querySelectorAll('.tt-layer.tt-spot .tt-ring.tt-round').length})`);
  const o = JSON.parse(info);
  rec('P4 역 탭 -> 2번째 기차가 그 역 가까이서 출발', o.n === 2 && o.run && o.rings === 0 && o.p && Math.abs(o.p.x - (st.cx + 0.5)) < 3 && Math.abs(o.p.y - (st.cy + 0.5)) < 3, info);
  await shot(t, 'added.png');
  // M1 기차 길게 누르기 -> 메뉴(따라가기 + 종류 3)
  await t.eval('TrainPlay.game.stopTrain(), TrainPlay.view.goTo(TrainPlay.game.pose(1).x-1,TrainPlay.game.pose(1).y,0,64)'); await sleep(500);
  const tp = await t.eval(`(()=>{var q=TrainPlay.game.pose(1),p=TrainPlay.view.toScreen(q.x,q.y);return {x:p.x,y:p.y}})()`);
  await tdo(t, 'touchStart', [{ ...tp, r: 4, id: 0 }]); await sleep(900); await tdo(t, 'touchEnd', []); await sleep(300);
  const btns = await t.eval(`Array.from(document.querySelectorAll('.pl-obj-btn')).length`);
  rec('M1 기차 길게 누르면 메뉴(따라가기+종류3)', btns === 4, String(btns));
  await shot(t, 'train-menu.png');
  // M2 종류 고르기 -> 그 기차만 바뀜
  const before = await t.eval(`TrainPlay.game.trains.map(function(x){return x.style}).join(',')`);
  await tap(t, await centerOf(t, '.pl-obj-kind:nth-of-type(3)'), 40); await sleep(300);
  const after = await t.eval(`TrainPlay.game.trains.map(function(x){return x.style}).join(',')`);
  rec('M2 종류 선택은 눌린 기차만 바꿈', before !== after && after.split(',')[0] === before.split(',')[0], before + ' -> ' + after);
  // M3 따라가기
  await tdo(t, 'touchStart', [{ ...tp, r: 4, id: 0 }]); await sleep(900); await tdo(t, 'touchEnd', []); await sleep(300);
  await tap(t, await centerOf(t, '.pl-obj-rot'), 40); await sleep(300);
  const fol = await t.eval(`TrainPlay.view.isFollowing()`);
  rec('M3 메뉴 [따라가기] -> 따라가기 켜짐', fol === true);
  // M4 따라가기 중 그 기차를 톡해도 따라가기 유지
  await sleep(600);
  const tp2 = await t.eval(`(()=>{var q=TrainPlay.game.pose(1),p=TrainPlay.view.toScreen(q.x,q.y);return {x:p.x,y:p.y}})()`);
  await tap(t, tp2, 40); await sleep(400);
  rec('M4 따라가기 중 기차를 톡해도 따라가기 유지', (await t.eval(`TrainPlay.view.isFollowing()`)) === true);
  rec('콘솔 오류 없음', t.errors.length === 0, t.errors.join(' | ').slice(0, 300));
} finally { await br.kill(); await srv.close(); }
const R = H.results; console.log(R.filter(r => r.ok).length + '/' + R.length); process.exit(0);
