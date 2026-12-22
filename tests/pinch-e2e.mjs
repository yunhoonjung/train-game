// 두 손가락 확대/축소 우선 E2E(실제 브라우저, CDP 터치). 사용법: node tests/pinch-e2e.mjs
// 두 번째 손가락이 닿으면 확대/이동이 이기고, 한 손가락 이동과 길게 눌러 끌기는 그대로인지 본다.
import * as H from './_v4-head.mjs';
const { ROOT, sleep, rec, tmpProfile, makeServer, launch, mobile, tdo, centerOf, cellPx } = H;
const PORT = 9400 + Math.floor(Math.random() * 400), BASE = `http://localhost:${PORT}/train-game/`;
const srv = await makeServer(PORT, { root: ROOT }); const br = await launch(tmpProfile('pinch'));
const pt = (x, y, id) => ({ x, y, r: 4, id });
try {
  const t = await br.newTab(); await mobile(t, 800, 1000, 1);
  await t.send('Page.navigate', { url: BASE + '?notut=1' }); await sleep(1400);
  await t.eval('localStorage.clear()'); await t.send('Page.reload'); await sleep(1400);
  const c0 = await centerOf(t, '.hm-green');
  await tdo(t, 'touchStart', [pt(c0.x, c0.y, 0)]); await sleep(40); await tdo(t, 'touchEnd', []); await sleep(1000);
  const cam = async () => JSON.parse(await t.eval('JSON.stringify(TrainPlay.view.camera())'));
  const reset = async () => { await t.eval('(()=>{TrainPlay.view.goTo(26,26,0,48);return 1})()'); await sleep(500); };
  const menuOpen = async () => (await t.eval(`document.querySelectorAll('.pl-obj-menu').length`)) > 0;
  // a, b: 시작 자리. da, db: 끝까지 움직일 거리(x축). preMs: 둘째 손가락 전에 첫 손가락만 누르고 있는 시간
  async function pinch(a, b, da, db, o = {}) {
    const { preMs = 30, steps = 12, gap = 16 } = o;
    await tdo(t, 'touchStart', [pt(a.x, a.y, 0)]); await sleep(preMs);
    await tdo(t, 'touchStart', [pt(a.x, a.y, 0), pt(b.x, b.y, 1)]); await sleep(gap);
    for (let s = 1; s <= steps; s++) {
      await tdo(t, 'touchMove', [pt(a.x + da * s / steps, a.y, 0), pt(b.x + db * s / steps, b.y, 1)]); await sleep(gap);
    }
    await tdo(t, 'touchEnd', [pt(a.x + da, a.y, 0)]); await sleep(30);
    await tdo(t, 'touchEnd', []); await sleep(400);
  }
  const A = { x: 300, y: 500 }, B = { x: 500, y: 500 };
  await reset(); let z0 = (await cam())[2];
  await pinch(A, B, -60, 60); let z1 = (await cam())[2];
  rec('P1 양쪽 벌리기 -> 확대', z1 > z0 * 1.2, `${z0} -> ${z1}`);
  await reset(); z0 = (await cam())[2];
  await pinch(A, B, 0, 160); z1 = (await cam())[2];
  rec('P2 한 손가락 고정 + 다른 손가락 벌리기 -> 확대', z1 > z0 * 1.2, `${z0} -> ${z1}`);
  await reset(); z0 = (await cam())[2];
  await pinch(A, B, -8, 160); z1 = (await cam())[2];
  rec('P3 고정 손가락이 8px 흔들림 -> 확대', z1 > z0 * 1.2, `${z0} -> ${z1}`);
  await reset(); z0 = (await cam())[2];
  await pinch({ x: 200, y: 500 }, { x: 600, y: 500 }, 0, -200); z1 = (await cam())[2];
  rec('P4 한 손가락 고정 + 오므리기 -> 축소', z1 < z0 * 0.85, `${z0} -> ${z1}`);
  // 시설 위에서 길게 누른 뒤 둘째 손가락: 확대가 이기고 시설은 그대로, 메뉴도 안 뜬다
  await t.eval(`(()=>{var g=TrainPlay.game; g.place(24,24,'station',0); TrainPlay.view.goTo(26,26,0,64); return 1})()`); await sleep(500);
  const s = await cellPx(t, 24, 24); z0 = (await cam())[2];
  await pinch(s, { x: s.x + 180, y: s.y }, 0, 150, { preMs: 800 }); z1 = (await cam())[2];
  const st = await t.eval(`JSON.stringify(TrainPlay.game.structureAt(24,24))`);
  rec('P5 시설 길게 누른 뒤 둘째 손가락 -> 확대, 시설 그대로', z1 > z0 * 1.2 && st !== 'null', `${z0} -> ${z1} st=${st}`);
  rec('P6 P5 뒤 메뉴 안 뜸', !(await menuOpen()));
  // 시설 위에서 곧바로 두 손가락: 시설이 끌려가지 않는다
  await t.eval('(()=>{TrainPlay.view.goTo(26,26,0,64);return 1})()'); await sleep(500);
  const s2 = await cellPx(t, 24, 24);
  await pinch(s2, { x: s2.x + 150, y: s2.y + 40 }, 120, 120, { preMs: 20 });
  rec('P7 시설에서 두 손가락 이동 -> 시설 안 움직임', (await t.eval(`TrainPlay.game.structureAt(24,24)!=null`)) === true);
  // 회귀: 한 손가락 끌기 = 화면 이동(확대 그대로)
  await reset(); const k0 = await cam();
  await tdo(t, 'touchStart', [pt(400, 600, 0)]); await sleep(20);
  for (let i = 1; i <= 10; i++) { await tdo(t, 'touchMove', [pt(400 + i * 12, 600, 0)]); await sleep(16); }
  await tdo(t, 'touchEnd', []); await sleep(500); const k1 = await cam();
  rec('P8 한 손가락 끌기 -> 이동, 확대 그대로', Math.abs(k1[0] - k0[0]) > 1 && k1[2] === k0[2], `${JSON.stringify(k0)} -> ${JSON.stringify(k1)}`);
  // 회귀: 길게 눌러 끌기 = 시설 이동
  await t.eval('(()=>{TrainPlay.view.goTo(26,26,0,64);return 1})()'); await sleep(500);
  const p = await cellPx(t, 24, 24), z = (await cam())[2];
  await tdo(t, 'touchStart', [pt(p.x, p.y, 0)]); await sleep(900);
  await tdo(t, 'touchMove', [pt(p.x + z * 3, p.y + z * 2, 0)]); await sleep(200);
  await tdo(t, 'touchMove', [pt(p.x + z * 3.2, p.y + z * 2.1, 0)]); await sleep(200);
  await tdo(t, 'touchEnd', []); await sleep(300);
  rec('P9 한 손가락 길게 눌러 끌기 -> 시설 이동', (await t.eval(`TrainPlay.game.structureAt(27,26)!=null`)) === true);
  rec('P10 페이지 오류 없음', t.errors.length === 0, t.errors.slice(0, 3).join(' | '));
} finally { try { br.kill && await br.kill(); } catch (e) {} try { srv.close && srv.close(); } catch (e) {} }
const R = H.results; console.log(R.filter(r => r.ok).length + '/' + R.length); process.exit(0);
