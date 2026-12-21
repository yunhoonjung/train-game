// M3(v11) 원목 브리오 디오라마 그래픽 · 4레이어 렌더러 캐시 · 무지개 7음 실로폰 · 막힘 말풍선 · rAF 절전 · BGM/효과음 독립 토글 E2E 시험
// 사용법: node tests/v11-visual-audio-test.mjs [스크린샷폴더]
import fs from 'node:fs';
import path from 'node:path';
import * as H from './_v4-head.mjs';

const { ROOT, sleep, results, rec, tmpProfile, rmrf, makeServer, launch, mobile, tap, centerOf, cellPx } = H;
const SHOT_DIR = path.resolve(process.argv[2] || 'C:\\Temp\\train-game-v11-shots');
fs.mkdirSync(SHOT_DIR, { recursive: true });

const PORT = 8600 + Math.floor(Math.random() * 400);
const BASE = `http://localhost:${PORT}/train-game/`;

const shot = async (t, name) => {
  const r = await t.send('Page.captureScreenshot', { format: 'png' });
  const p = path.join(SHOT_DIR, name);
  fs.writeFileSync(p, Buffer.from(r.data, 'base64'));
  return p;
};

const tapSel = async (t, sel, hold = 40) => {
  const c = await centerOf(t, sel);
  if (!c) throw new Error('요소 없음: ' + sel);
  await tap(t, c, hold);
};

const ensureBuild = async (t) => {
  if (await t.eval(`TrainPlay.game.running`)) {
    await tapSel(t, '.hud-dock-drive .hud-b[aria-label="go"]');
    await sleep(300);
  }
};

const openPlayClean = async (t, w, h, dpr = 1, clearStorage = false) => {
  await mobile(t, w, h, dpr);
  await t.send('Page.navigate', { url: BASE });
  await sleep(1400);
  if (clearStorage) {
    await t.eval(`localStorage.clear()`);
    await t.send('Page.reload');
    await sleep(1400);
  }
  await tapSel(t, '.hm-green');
  await sleep(900);
  await ensureBuild(t);
};

const srv = await makeServer(PORT, { root: ROOT });
const prof = tmpProfile('v11visual');
const br = await launch(prof);
const shots = [];

try {
  // -----------------------------------------------------------------------
  // 1. window.TrainSprites 로드 · 전 메서드 예외 0건 · 실제 컬러 렌더링 · dpr<=1.5
  // -----------------------------------------------------------------------
  {
    const t = await br.newTab();
    await openPlayClean(t, 1280, 800, 2, true);

    const spriteCheck = await t.eval(`(() => {
      var ts = window.TrainSprites;
      if (!ts) return { ok: false, err: 'TrainSprites missing' };
      var methods = ['getGrassTile', 'drawTrack', 'drawTrainCar', 'drawObject', 'drawThought', 'clearCache'];
      var missing = methods.filter(function (m) { return typeof ts[m] !== 'function'; });
      var stage = document.getElementById('stage');
      var dprOk = stage && stage.width === Math.round(1280 * 1.5) && stage.height === Math.round(800 * 1.5);

      var errs = [];
      var cv = document.createElement('canvas');
      cv.width = 440; cv.height = 360;
      var c = cv.getContext('2d');
      var grass = null, grassColors = 0;
      try {
        grass = ts.getGrassTile(64);
        if (grass && grass.width > 0 && grass.height > 0) {
          var gc = grass.getContext('2d').getImageData(0, 0, Math.min(64, grass.width), Math.min(64, grass.height)).data;
          var gSet = new Set();
          for (var i = 0; i < gc.length; i += 16) {
            if (gc[i + 3] > 0) gSet.add((gc[i] >> 4) + ',' + (gc[i + 1] >> 4) + ',' + (gc[i + 2] >> 4));
          }
          grassColors = gSet.size;
        }
      } catch (e) { errs.push('getGrassTile:' + e.message); }

      try {
        if (grass) {
          var pat = c.createPattern(grass, 'repeat');
          c.fillStyle = pat; c.fillRect(0, 0, cv.width, cv.height);
        }
      } catch (e) { errs.push('grassFill:' + e.message); }

      var tracks = [
        ['straight', 0, {}], ['straight', 1, {}], ['curve', 0, {}], ['curve', 2, {}],
        ['cross', 0, {}], ['switch', 0, { switchState: 0 }], ['switch', 0, { switchState: 1 }],
        ['switch', 0, { switchState: 2 }], ['tunnel', 0, {}]
      ];
      for (var n = 0; n < 7; n++) {
        tracks.push(['mu', n % 2, { noteIndex: n, pulse: n % 2 ? 0.5 : 0 }]);
      }
      tracks.forEach(function (tr, idx) {
        try {
          ts.drawTrack(c, tr[0], tr[1], 16 + (idx % 6) * 68, 16 + Math.floor(idx / 6) * 68, 64, tr[2]);
        } catch (e) { errs.push('drawTrack(' + tr[0] + '):' + e.message); }
      });

      var cars = [
        ['steam', 52, 28, { bounce: 0.4, wheelPhase: 1.1 }],
        ['diesel', 52, 28, { bounce: 0.2, wheelPhase: 2.0 }],
        ['fast', 52, 28, { bounce: 0.6, wheelPhase: 0.5 }],
        ['car1', 44, 26, { colorIndex: 0, bounce: 0.3, wheelPhase: 1.5 }],
        ['car2', 44, 26, { colorIndex: 2, bounce: 0.3, wheelPhase: 1.5 }]
      ];
      cars.forEach(function (car, idx) {
        try {
          c.save(); c.translate(55 + idx * 78, 240);
          ts.drawTrainCar(c, car[0], car[1], car[2], car[3]);
          c.restore();
        } catch (e) { errs.push('drawTrainCar(' + car[0] + '):' + e.message); }
      });

      var objs = [
        ['station', { rot: 0 }], ['house', { colorIndex: 0 }], ['tree', { colorIndex: 1, sway: 0.3 }],
        ['pond', { phase: 1.0 }], ['tunnelBase', { rot: 0 }], ['tunnelTop', { rot: 0 }]
      ];
      objs.forEach(function (ob, idx) {
        try {
          ts.drawObject(c, ob[0], 16 + idx * 68, 280, 60, ob[1]);
        } catch (e) { errs.push('drawObject(' + ob[0] + '):' + e.message); }
      });

      ['blocked', 'wait'].forEach(function (th, idx) {
        try {
          ts.drawThought(c, th, 80 + idx * 140, 210, 64, 0.7);
        } catch (e) { errs.push('drawThought(' + th + '):' + e.message); }
      });

      var d = c.getImageData(0, 0, cv.width, cv.height).data;
      var nonZero = 0, buckets = new Set();
      for (var p = 0; p < d.length; p += 16) {
        if (d[p + 3] > 0) {
          nonZero++;
          buckets.add((d[p] >> 4) + ',' + (d[p + 1] >> 4) + ',' + (d[p + 2] >> 4));
        }
      }

      // 실제 게임 #stage 캔버스 픽셀 샘플링(빈 화면 아님 + 컬러 다양성 확인)
      var sc = stage.getContext('2d');
      var sd = sc.getImageData(0, 0, stage.width, stage.height).data;
      var sNonZero = 0, sBuckets = new Set(), greenPx = 0, warmPx = 0;
      for (var q = 0; q < sd.length; q += 64) {
        var r = sd[q], g = sd[q + 1], b = sd[q + 2], a = sd[q + 3];
        if (a > 0) {
          sNonZero++;
          sBuckets.add((r >> 4) + ',' + (g >> 4) + ',' + (b >> 4));
          if (g > r + 15 && g > b + 10) greenPx++;
          if (r > b + 20 && g > 80) warmPx++;
        }
      }

      return {
        ok: true,
        missing: missing,
        noteColors: ts.NOTE_COLORS ? ts.NOTE_COLORS.length : 0,
        dprOk: dprOk,
        stageSize: [stage.width, stage.height],
        errs: errs,
        grassOk: !!(grass && grass.width > 0 && grassColors >= 5),
        grassColors: grassColors,
        scratchColors: buckets.size,
        scratchNonZero: nonZero,
        stageColors: sBuckets.size,
        stageNonZero: sNonZero,
        greenPx: greenPx,
        warmPx: warmPx
      };
    })()`);

    rec('TrainSprites 로드 · 5종 메서드 예외 0건 · 컬러 렌더링 · dpr<=1.5',
      spriteCheck.ok && spriteCheck.missing.length === 0 && spriteCheck.noteColors === 7 &&
      spriteCheck.dprOk && spriteCheck.errs.length === 0 && spriteCheck.grassOk &&
      spriteCheck.scratchColors >= 40 && spriteCheck.stageColors >= 25 && spriteCheck.greenPx > 50 && spriteCheck.warmPx > 20,
      JSON.stringify(spriteCheck));
    rec('TrainSprites 섹션 콘솔 에러 0건', t.errors.length === 0, JSON.stringify(t.errors));
    await t.close();
  }

  // -----------------------------------------------------------------------
  // 2. 오브젝트(역/나무/집) 연속 터치 반응(xforms) 중 정적 오프스크린 캐시 재빌드 0회
  // -----------------------------------------------------------------------
  {
    const t = await br.newTab();
    await openPlayClean(t, 1280, 800, 1, true);
    await t.eval(`TrainPlay.view.setCamera([63.5, 64.5, 72])`);
    await sleep(350);

    // 정적 캐시 재빌드 감시(paintGrass -> getGrassTile + createPattern은 renderCache에서만 호출됨)
    await t.eval(`(() => {
      window.__cacheRebuilds = 0;
      window.__patternCalls = 0;
      window.__framesSeen = 0;
      window.__xformFrames = 0;
      window.__seenKinds = {};
      var origGrass = TrainSprites.getGrassTile;
      TrainSprites.getGrassTile = function (z) {
        window.__cacheRebuilds++;
        return origGrass.apply(this, arguments);
      };
      var origPat = CanvasRenderingContext2D.prototype.createPattern;
      CanvasRenderingContext2D.prototype.createPattern = function (img) {
        if (img && img.width >= 64) window.__patternCalls++;
        return origPat.apply(this, arguments);
      };
      var origFrame = TrainDraw.frame;
      TrainDraw.frame = function (scene, view, tMs) {
        window.__framesSeen++;
        if (scene && scene.xforms && scene.xforms.length) {
          window.__xformFrames++;
          scene.xforms.forEach(function (x) { window.__seenKinds[x.kind] = (window.__seenKinds[x.kind] || 0) + 1; });
        }
        return origFrame.apply(this, arguments);
      };
    })()`);

    // 1) 대조군: invalidate() 시 캐시 재빌드가 1회 감지되는지 확인
    await t.eval(`TrainDraw.invalidate(); TrainPlay.resume();`);
    await sleep(200);
    const controlRebuilds = await t.eval(`({ r: window.__cacheRebuilds, p: window.__patternCalls })`);

    // 카운터 리셋 후 역 실제 터치 + 나무/집 연속 반응(xforms) 유발
    await t.eval(`window.__cacheRebuilds = 0; window.__patternCalls = 0; window.__framesSeen = 0; window.__xformFrames = 0; window.__seenKinds = {};`);
    const stPx = await cellPx(t, 61, 66);
    for (let i = 0; i < 4; i++) {
      await tap(t, stPx, 30);
      await sleep(80);
    }
    // 화면 내 나무/집 좌표에서도 xforms 반응(tree, house) 연속 실행
    await t.eval(`(() => {
      var t0 = performance.now();
      TrainReact.react('tree', 'tap', { x: 57.5, y: 63.5 }, t0, 'd57,63');
      TrainReact.react('house', 'tap', { x: 60.5, y: 63.5 }, t0, 'd60,63');
      TrainReact.react('station', 'tap', { x: 67.5, y: 66.5 }, t0, 'st67,66');
      TrainPlay.resume();
    })()`);
    await sleep(450);

    const duringXform = await t.eval(`({
      rebuilds: window.__cacheRebuilds,
      patterns: window.__patternCalls,
      frames: window.__framesSeen,
      xformFrames: window.__xformFrames,
      kinds: window.__seenKinds
    })`);

    // 2) 대조군: 선로 1칸 배치(version 변경) 시 캐시 재빌드가 발생해야 함
    const emptyPx = await cellPx(t, 61, 63);
    await tap(t, emptyPx, 40);
    await sleep(220);
    const afterPlace = await t.eval(`({ rebuilds: window.__cacheRebuilds, patterns: window.__patternCalls })`);

    rec('대조군(invalidate & 선로 배치) 시 정적 캐시 재빌드 감지 정상',
      controlRebuilds.r >= 1 && controlRebuilds.p >= 1 && afterPlace.rebuilds >= 1 && afterPlace.patterns >= 1,
      JSON.stringify({ controlRebuilds, afterPlace }));
    rec('오브젝트(역/나무/집) 연속 터치 반응(xforms) 중 정적 오프스크린 캐시 재빌드 0회',
      duringXform.frames >= 4 && duringXform.xformFrames >= 3 &&
      duringXform.kinds.station > 0 && duringXform.kinds.tree > 0 && duringXform.kinds.house > 0 &&
      duringXform.rebuilds === 0 && duringXform.patterns === 0,
      JSON.stringify(duringXform));
    rec('캐시 히트 섹션 콘솔 에러 0건', t.errors.length === 0, JSON.stringify(t.errors));
    await t.close();
  }

  // -----------------------------------------------------------------------
  // 3. 음악 선로(mu) 7음 배치 미리듣기 + 기차 통과 note0~6 재생 & 파티클/pulse
  // -----------------------------------------------------------------------
  {
    const t = await br.newTab();
    await openPlayClean(t, 1280, 800, 1, true);

    // 빈 판으로 지우고 기차를 멀리 (59,66) 1칸에 둔 뒤 x=60..68, y=64 직선 선로 9칸 설치
    await tapSel(t, '.hud-b[aria-label="workMenu"]');
    await sleep(200);
    await tapSel(t, '.hud-b[aria-label="clear"]', 750);
    await sleep(300);
    await t.eval(`TrainPlay.view.setCamera([64.5, 64.5, 72])`);
    await sleep(200);

    await tapSel(t, '.hud-b[aria-label="railGroup"]');
    await sleep(150);
    await tap(t, await cellPx(t, 59, 66), 35);
    await sleep(100);
    for (let x = 60; x <= 68; x++) {
      await tap(t, await cellPx(t, x, 64), 35);
      await sleep(70);
    }

    // 사운드 호출 & TrainDraw.frame 내 pulse/note 파티클 감시 설치
    await t.eval(`(() => {
      window.__sndCalls = [];
      window.__fxLog = [];
      var origPlay = TrainSound.play;
      TrainSound.play = function (name, opt) {
        window.__sndCalls.push(name);
        return origPlay.apply(this, arguments);
      };
      var origFrame = TrainDraw.frame;
      TrainDraw.frame = function (scene, view, tMs) {
        if (scene && scene.fx) {
          for (var i = 0; i < scene.fx.length; i++) {
            var f = scene.fx[i];
            if (f.fx === 'pulse' || f.fx === 'note') {
              window.__fxLog.push({ fx: f.fx, note: f.note, n: f.n, x: Math.floor(f.x) });
            }
          }
        }
        return origFrame.apply(this, arguments);
      };
    })()`);

    // 특수 -> 음악 선로(mu) 선택 후 x=61..67 (7칸: (x+64)%7 -> 6,0,1,2,3,4,5 전 7음) 배치
    await tapSel(t, '.hud-b[aria-label="specialGroup"]');
    await sleep(200);
    await tapSel(t, '.hud-b[aria-label="piece mu"]');
    await sleep(150);
    for (let x = 61; x <= 67; x++) {
      await tap(t, await cellPx(t, x, 64), 35);
      await sleep(90);
    }
    const previewRes = await t.eval(`({
      snd: window.__sndCalls.slice(),
      fx: window.__fxLog.slice(),
      types: [61,62,63,64,65,66,67].map(function (x) { return TrainPlay.game.get(x, 64).t; })
    })`);
    const previewNotes = [0, 1, 2, 3, 4, 5, 6].filter(n => previewRes.snd.includes('note' + n));

    rec('음악 선로(mu) 7음 배치 시 미리듣기 사운드(note0~6) 전부 호출',
      previewNotes.length === 7 && previewRes.types.every(v => v === 'mu'),
      JSON.stringify({ previewNotes, types: previewRes.types, sndCount: previewRes.snd.length }));

    // 더미 (59,66) 지워 기차를 x=60..68 직선 위로 옮긴 뒤 출발(2x 속도)
    await tapSel(t, '.hud-b[aria-label="erase"]');
    await sleep(120);
    await tap(t, await cellPx(t, 59, 66), 35);
    await sleep(150);
    await t.eval(`window.__sndCalls = []; window.__fxLog = [];`);
    await tapSel(t, '.hud-dock-build .hud-b[aria-label="go"]');
    await sleep(180);
    await tapSel(t, '.hud-dock-drive .hud-b[aria-label="speed"]');
    await sleep(4600);

    const passRes = await t.eval(`({
      snd: window.__sndCalls.slice(),
      pulses: window.__fxLog.filter(function (f) { return f.fx === 'pulse'; }).length,
      notes: window.__fxLog.filter(function (f) { return f.fx === 'note'; }).length,
      noteNums: Array.from(new Set(window.__fxLog.filter(function (f) { return typeof f.note === 'number'; }).map(function (f) { return f.note; }))).sort()
    })`);
    const playedNotes = [0, 1, 2, 3, 4, 5, 6].filter(n => passRes.snd.includes('note' + n));

    rec('기차 통과 시 note0~6 재생 + 건반 pulse & 음표(note) 파티클 생성',
      playedNotes.length === 7 && passRes.pulses > 0 && passRes.notes > 0 && passRes.noteNums.length === 7,
      JSON.stringify({ playedNotes, pulses: passRes.pulses, notes: passRes.notes, noteNums: passRes.noteNums }));

    // -------------------------------------------------------------------
    // 4. 끊긴 선로 주행 시 기차 blocked 상태 전환 & 막힘 말풍선 렌더링 예외 0건
    // -------------------------------------------------------------------
    await ensureBuild(t);
    await tapSel(t, '.hud-b[aria-label="workMenu"]');
    await sleep(200);
    await tapSel(t, '.hud-b[aria-label="clear"]', 750);
    await sleep(300);
    await t.eval(`TrainPlay.view.setCamera([61.5, 64.5, 72])`);
    await sleep(200);

    await tapSel(t, '.hud-b[aria-label="railGroup"]');
    await sleep(150);
    await tap(t, await cellPx(t, 60, 64), 35);
    await sleep(90);
    await tap(t, await cellPx(t, 61, 64), 35);
    await sleep(90);
    await tap(t, await cellPx(t, 62, 64), 35);
    await sleep(120);
    // (61,64) 또는 (62,64)가 기차에 가렸을 경우 대비해 실제 판 구성 확인
    const trackSnap = await t.eval(`[60,61,62].map(function(x){return TrainPlay.game.get(x,64);})`);

    await t.eval(`(() => {
      window.__states = [];
      window.__thoughtCalls = [];
      window.__thoughtErrs = [];
      var origThought = TrainSprites.drawThought;
      TrainSprites.drawThought = function (ctx, kind) {
        window.__thoughtCalls.push(kind);
        try { return origThought.apply(this, arguments); }
        catch (e) { window.__thoughtErrs.push(e.message); throw e; }
      };
      var origFrame = TrainDraw.frame;
      TrainDraw.frame = function (scene) {
        var p = scene && scene.game && scene.game.pose ? scene.game.pose(0) : null;
        if (p) window.__states.push({ state: p.state, backward: p.backward });
        return origFrame.apply(this, arguments);
      };
    })()`);

    await tapSel(t, '.hud-dock-build .hud-b[aria-label="go"]');
    await sleep(2200);

    const blockedRes = await t.eval(`(() => {
      var st = window.__states.map(function (s) { return s.state; });
      var bw = window.__states.map(function (s) { return s.backward; });
      return {
        trackSnap: ${JSON.stringify(trackSnap)},
        hasBlocked: st.indexOf('blocked') >= 0,
        blockedFrames: st.filter(function (s) { return s === 'blocked'; }).length,
        reversedAfter: bw.indexOf(true) >= 0 && bw.indexOf(false) >= 0,
        thoughtBlocked: window.__thoughtCalls.filter(function (k) { return k === 'blocked'; }).length,
        thoughtErrs: window.__thoughtErrs
      };
    })()`);

    rec('끊긴 선로 주행 시 blocked 상태 전환 & 막힘 말풍선 렌더링 예외 0건',
      blockedRes.hasBlocked && blockedRes.blockedFrames >= 1 && blockedRes.thoughtBlocked >= 1 &&
      blockedRes.thoughtErrs.length === 0 && blockedRes.reversedAfter,
      JSON.stringify(blockedRes));

    // -------------------------------------------------------------------
    // 5. 정지·파티클 소멸 후 rAF 유휴 절전 정상 정지 확인
    // -------------------------------------------------------------------
    await ensureBuild(t);
    await sleep(1500); // 제동(0.4s) + 연기(0.9s) + 파티클(0.85s) + IDLE_FRAMES(4) 소멸 대기
    await t.eval(`(() => {
      window.__idleFrames = 0;
      var origFrame = TrainDraw.frame;
      TrainDraw.frame = function () {
        window.__idleFrames++;
        return origFrame.apply(this, arguments);
      };
    })()`);
    await sleep(1000);
    const idleCount = await t.eval(`window.__idleFrames`);
    await t.eval(`TrainPlay.resume()`);
    await sleep(300);
    const wakeCount = await t.eval(`window.__idleFrames`);

    rec('정지·파티클 소멸 후 rAF 유휴 절전 정지 & 재개 정상',
      idleCount === 0 && wakeCount > 0,
      JSON.stringify({ idleCount1000ms: idleCount, wakeCount }));
    rec('음악·막힘·절전 섹션 콘솔 에러 0건', t.errors.length === 0, JSON.stringify(t.errors));
    await t.close();
  }

  // -----------------------------------------------------------------------
  // 6. BGM 켜기/끄기 및 효과음 켜기/끄기 독립 토글 정상 동작 확인
  // -----------------------------------------------------------------------
  {
    const t = await br.newTab();
    await openPlayClean(t, 1280, 800, 1, true);

    await t.eval(`(() => {
      window.__oscCount = 0;
      var AC = window.AudioContext || window.webkitAudioContext;
      if (AC && AC.prototype && AC.prototype.createOscillator) {
        var origOsc = AC.prototype.createOscillator;
        AC.prototype.createOscillator = function () {
          window.__oscCount++;
          return origOsc.apply(this, arguments);
        };
      }
    })()`);

    const readToggles = async () => t.eval(`({
      mode: TrainSound.mode(),
      bgmOff: document.querySelector('.hud-b[aria-label="bgm"]').classList.contains('hud-off'),
      sndOff: document.querySelector('.hud-b[aria-label="sound"]').classList.contains('hud-off')
    })`);

    const m1 = await readToggles(); // 초기: sound ON(1), bgm OFF
    await tapSel(t, '.hud-b[aria-label="bgm"]');
    await sleep(250);
    const m3 = await readToggles(); // bgm ON, sound ON (3)

    // sound OFF로 전환 후 BGM만 유지되는지 확인
    await tapSel(t, '.hud-b[aria-label="sound"]');
    await sleep(200);
    const m2 = await readToggles(); // bgm ON, sound OFF (2)

    const oscDuringSoundOff = await t.eval(`(() => {
      var before = window.__oscCount;
      TrainSound.play('tap');
      return { before: before, afterPlayTap: window.__oscCount };
    })()`);

    // BGM 1마디(96 BPM = 2.5s, ahead = 0.7s) 이후 다음 마디가 계속 스케줄되는지 대기 확인
    await sleep(2300);
    const bgmStillTicks = await t.eval(`window.__oscCount > ${oscDuringSoundOff.afterPlayTap}`);

    await tapSel(t, '.hud-b[aria-label="bgm"]');
    await sleep(200);
    const m0 = await readToggles(); // 모두 OFF (0)

    await tapSel(t, '.hud-b[aria-label="sound"]');
    await sleep(200);
    const m1Back = await readToggles(); // sound ON, bgm OFF (1)

    // OfflineAudioContext로 M3 신규 음(note0~6, supplyOpen, supplyDrop, quizOk, quizTry, BGM) 합성 검증
    const offlineCheck = await t.eval(`(async () => {
      var OAC = window.OfflineAudioContext || window.webkitOfflineAudioContext;
      if (!OAC) return { ok: false, reason: 'no OfflineAudioContext' };
      var names = ['note0','note1','note2','note3','note4','note5','note6','supplyOpen','supplyDrop','quizOk','quizTry'];
      var peaks = {};
      for (var i = 0; i < names.length; i++) {
        var c = new OAC(1, 22050, 22050);
        TrainSound.render(c, names[i]);
        var buf = await c.startRendering();
        var d = buf.getChannelData(0), mx = 0;
        for (var k = 0; k < d.length; k += 8) { var v = Math.abs(d[k]); if (v > mx) mx = v; }
        peaks[names[i]] = +mx.toFixed(4);
      }
      var bc = new OAC(1, 44100 * 2, 44100);
      TrainSound.renderBgm(bc, 2);
      var bbuf = await bc.startRendering();
      var bd = bbuf.getChannelData(0), bmx = 0;
      for (var m = 0; m < bd.length; m += 16) { var bv = Math.abs(bd[m]); if (bv > bmx) bmx = bv; }
      return { ok: true, peaks: peaks, bgmPeak: +bmx.toFixed(4) };
    })()`);

    const allPeaksOk = offlineCheck.ok && Object.values(offlineCheck.peaks).every(v => v > 0.005) && offlineCheck.bgmPeak > 0.005;

    rec('BGM & 효과음 독립 토글 4조합(1→3→2→0→1) 및 실제 오디오 출력/차단',
      m1.mode === 1 && !m1.sndOff && m1.bgmOff &&
      m3.mode === 3 && !m3.sndOff && !m3.bgmOff &&
      m2.mode === 2 && m2.sndOff && !m2.bgmOff &&
      oscDuringSoundOff.afterPlayTap === oscDuringSoundOff.before && bgmStillTicks &&
      m0.mode === 0 && m0.sndOff && m0.bgmOff &&
      m1Back.mode === 1 && !m1Back.sndOff && m1Back.bgmOff && allPeaksOk,
      JSON.stringify({ m1, m3, m2, oscDuringSoundOff, bgmStillTicks, m0, m1Back, bgmPeak: offlineCheck.bgmPeak }));
    rec('오디오 토글 섹션 콘솔 에러 0건', t.errors.length === 0, JSON.stringify(t.errors));
    await t.close();
  }

  // -----------------------------------------------------------------------
  // 7. 대표 스크린샷 2장(1280x800, 390x844) — 원목 레일·무지개 실로폰·기차·역·장식
  // -----------------------------------------------------------------------
  {
    const t = await br.newTab();
    // 1280x800 태블릿 가로
    await openPlayClean(t, 1280, 800, 1, true);
    await t.eval(`(() => {
      var g = TrainPlay.game;
      // 8자 기본 판의 직선 구간에 무지개 7음 실로폰(note 0~6)을 고루 배치
      var muCells = [
        [60, 62], [61, 62], [62, 62], [65, 62],
        [60, 66], [62, 66], [63, 66], [66, 66]
      ];
      muCells.forEach(function (xy) { g.tapPiece(xy[0], xy[1], 'mu'); });
      TrainPlay.view.setCamera([63.5, 64.2, 74]);
      TrainPlay.resume();
    })()`);
    // 잠깐 주행시켜 기차와 연기/음표가 잘 보이게 한 뒤 정지해 선명한 프레임 확보
    await tapSel(t, '.hud-dock-build .hud-b[aria-label="go"]');
    await sleep(900);
    shots.push(await shot(t, 'v11-1280x800.png'));
    await ensureBuild(t);

    // 390x844 폰 세로
    await mobile(t, 390, 844, 1);
    await t.eval(`TrainPlay.view.setCamera([63.5, 64.2, 56]); TrainPlay.resume();`);
    await sleep(450);
    shots.push(await shot(t, 'v11-390x844.png'));
    rec('대표 스크린샷 2장 저장(1280x800, 390x844) 및 콘솔 에러 0건',
      shots.length === 2 && t.errors.length === 0,
      shots.join(', '));
    await t.close();
  }
} finally {
  await br.kill();
  await srv.close();
  rmrf(prof);
}

const passN = results.filter(r => r.ok === true).length;
const failN = results.filter(r => r.ok === false).length;
console.log(`\n총 ${results.length}건 중 통과 ${passN}건, 실패 ${failN}건`);
console.log('스크린샷(2장): ' + shots.join(', '));
process.exit(failN ? 1 : 0);
