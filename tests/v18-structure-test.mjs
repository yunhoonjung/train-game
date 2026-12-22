// v18 복선 대형역(3x2/2x3) 오버랩·회전·이동·삭제 E2E 시험
// 사용법: node tests/v18-structure-test.mjs [스크린샷폴더]
import fs from 'node:fs';
import path from 'node:path';
import * as H from './_v4-head.mjs';

const { ROOT, sleep, results, rec, tmpProfile, makeServer, launch, mobile, tap, centerOf } = H;
const SHOT_DIR = path.resolve(process.argv[2] || 'C:\\Temp\\train-game-v18-shots');
fs.mkdirSync(SHOT_DIR, { recursive: true });
const PORT = 9000 + Math.floor(Math.random() * 400);
const BASE = `http://localhost:${PORT}/train-game/`;

const shot = async (t, name) => {
  const r = await t.send('Page.captureScreenshot', { format: 'png' });
  fs.writeFileSync(path.join(SHOT_DIR, name), Buffer.from(r.data, 'base64'));
};

const srv = await makeServer(PORT, { root: ROOT });
const br = await launch(tmpProfile('v18struct'));
try {
  const t = await br.newTab();
  await mobile(t, 390, 844, 2);
  await t.send('Page.navigate', { url: BASE + '?notut=1' });
  await sleep(1400);
  await t.eval(`localStorage.clear()`);
  await t.send('Page.reload');
  await sleep(1400);
  await tap(t, await centerOf(t, '.hm-green'), 40);
  await sleep(1000);

  // 첫 판(8자 고리)과 겹치지 않는 빈 구역(30,30 부근)에서 시험
  const out = await t.eval(`(() => {
    var g = TrainPlay.game, r = {}, i;
    for (i = 0; i < 8; i++) g.place(30 + i, 30, 'straight', 0);
    r.placeOk = g.place(32, 30, 'grandStation', 0);
    r.st = g.structureAt(32, 30);
    r.auxCell = g.structureAt(34, 31);
    r.row2 = [32, 33, 34].map(function (x) { var p = g.get(x, 31); return p ? p.t : null; });
    r.row1 = [32, 33, 34].map(function (x) { var p = g.get(x, 30); return p ? p.t : null; });
    r.ends = g.openEnds().filter(function (e) { return e.x >= 32 && e.x <= 34 && e.y >= 30 && e.y <= 31 && e.x !== 32 && e.x !== 34; }).length; g.place(40, 40, 'grandStation', 0);
    r.rotOk = g.rotateStructure(40, 40);
    r.stRot = g.structureAt(40, 40); r.vAux = g.structureAt(41, 42);
    r.rotBack = g.rotateStructure(40, 40);
    r.stBack = g.structureAt(40, 40);
    r.moveOk = g.moveStructure(32, 30, 32, 38);
    r.stMoved = g.structureAt(32, 38);
    r.oldGone = g.structureAt(32, 30);
    r.removeOk = g.removeStructure(32, 38);
    r.afterRemove = g.structureAt(32, 38);
    r.railKept = !!g.get(33, 30);
    return r;
  })()`);
  const has = (v) => v !== null && v !== undefined;
  rec('G1 레일 위 복선 대형역 오버랩 설치', !!out.placeOk && !!out.st && out.st.t === 'grandStation', JSON.stringify(out.st));
  rec('G2 보조 칸에서도 본체 조회', !!out.auxCell && out.auxCell.t === 'grandStation', JSON.stringify(out.auxCell));
  rec('G3 평행 2줄 복선(아래 줄 직선 자동 연결)', out.row2.every(has) && out.row1.every(has), JSON.stringify(out.row2) + ' / 윗줄 ' + JSON.stringify(out.row1));
  rec('G4 대형역 내부 칸에 파란 고리 없음', out.ends === 0, '내부 고리=' + out.ends);
  rec('G5 가로->세로 회전(2x3 보조칸 포함)', out.rotOk === true && !!out.stRot && out.stRot.r % 2 === 1 && !!out.vAux, JSON.stringify(out.stRot));
  rec('G6 세로->가로 복귀', out.rotBack === true && !!out.stBack && out.stBack.r % 2 === 0, JSON.stringify(out.stBack));
  rec('G7 이동', out.moveOk === true && !!out.stMoved && !out.oldGone, JSON.stringify(out.stMoved));
  rec('G8 삭제(기물만, 레일 보존)', out.removeOk === true && !out.afterRemove && out.railKept, 'railKept=' + out.railKept);

  await t.eval(`TrainPlay.game.place(32, 30, 'grandStation', 0)`);
  await sleep(500);
  await shot(t, 'v18-grand-390x844.png');
  await mobile(t, 1280, 800, 1.5);
  await sleep(600);
  await shot(t, 'v18-grand-1280x800.png');
} catch (e) {
  rec('G0 시험 실행', false, String((e && e.stack) || e));
} finally {
  try { await br.close(); } catch (e) {}
  try { srv.close(); } catch (e) {}
}
const fail = results.filter((r) => !r.ok);
console.log('\n총 ' + results.length + '건 중 통과 ' + (results.length - fail.length) + '건, 실패 ' + fail.length + '건');
process.exit(fail.length ? 1 : 0);
