// 시작화면 제작자 줄/이름 입력칸 겹침 확인 + 스크린샷. 사용법: node tests/home-credit-shot.mjs [폴더]
import fs from 'node:fs';
import path from 'node:path';
import * as H from './_v4-head.mjs';
const { ROOT, sleep, tmpProfile, rmrf, makeServer, launch, mobile } = H;
const DIR = path.resolve(process.argv[2] || 'C:/Temp/train-game-shots');
fs.mkdirSync(DIR, { recursive: true });
const PORT = 8900 + Math.floor(Math.random() * 300);
const srv = await makeServer(PORT, { root: ROOT });
const prof = tmpProfile('credit');
const br = await launch(prof);
let fail = 0;
try {
  for (const [w, h] of [[1280, 800], [360, 640]]) {
    const t = await br.newTab();
    await mobile(t, w, h, 1);
    await t.send('Page.navigate', { url: `http://localhost:${PORT}/train-game/` });
    await sleep(1500);
    const r = JSON.parse(await t.eval(`JSON.stringify((function(){var a=document.querySelector('.hm-name input').getBoundingClientRect(),p=document.querySelector('.hm-bottom-pill').getBoundingClientRect(),f=document.querySelector('.hm-foot').getBoundingClientRect(),g=document.querySelector('.hm-green').getBoundingClientRect();return{inp:[a.width,a.height],pillB:p.bottom,footT:f.top,footB:f.bottom,H:innerHeight,inPill:document.querySelector('.hm-bottom-pill').contains(document.querySelector('.hm-foot')),txt:document.querySelector('.hm-foot').textContent,ph:document.querySelector('.hm-name input').placeholder,greenB:g.bottom,pillT:p.top}})())`));
    const ok = !r.inPill && r.footT >= r.pillB && r.footB <= r.H && r.inp[1] >= 32 && r.greenB <= r.pillT;
    if (!ok) fail++;
    console.log((ok ? 'PASS ' : 'FAIL ') + w + 'x' + h, JSON.stringify(r), 'errors=' + t.errors.length);
    const s = await t.send('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(path.join(DIR, `home-credit-${w}x${h}.png`), Buffer.from(s.data, 'base64'));
    await t.close();
  }
} finally { await br.kill(); await srv.close().catch(() => {}); rmrf(prof); }
process.exit(fail ? 1 : 0);
