/* sound.js - 소리 (Web Audio 합성. 녹음 파일, 음성, 외부 주소 없음)
 * 역할: 효과음과 배경 멜로디를 만들어 낸다. 규칙/화면 상태는 모른다(이름만 받는다).
 * 전역: TrainSound      의존: 없음 (브라우저 AudioContext만. 없으면 조용히 아무것도 안 함)
 *
 * 공개 함수
 *   unlock()                 첫 터치 때 부름. AudioContext를 열고 재개. 여러 번 불러도 됨.
 *   play(name, opt)          효과음 1회. name: SOUNDS 표의 이름. opt {step: 긋기 방향 +1/-1(lay만),
 *                            vol: 0~1 곱(기본 1)}. 효과음 꺼짐/모르는 이름/너무 잦음이면 무시.
 *   chug(speedOr0, kind)     달리는 소리 칙칙. speed 칸/초(0이면 멈춤), kind 'steam'|'diesel'|'fast'.
 *   setMode(bits)            1 효과음, 2 배경 멜로디(3 모두, 1 효과음만, 0 끔). 기본 1.
 *   mode()                   → 현재 bits
 *   suspend() / resume()     화면 숨김 / 보임. 숨기면 모든 소리와 예약을 멈춘다.
 *   names()                  → 소리 이름 배열 (시험용)
 *   duration(name)           → 그 소리의 길이(초) (시험용)
 *   render(ctx, name, opt)   시험용: 주어진 (Offline)AudioContext 0초 지점에 소리를 만든다.
 *   renderBgm(ctx, bars)     시험용: 배경 멜로디 앞 bars마디를 0초부터 만든다.
 * 소리를 더하려면 아래 SOUNDS 표에 한 줄을 더한다(코드 분기 없음).
 */
var TrainSound = (function () {
  'use strict';

  // ---- 기준값 ----
  var MASTER_GAIN = 0.35;      // 전체 크기(SPEC 10-1)
  var BGM_GAIN = 0.11;         // 배경 멜로디 크기 (장시간 비행기 편안한 수준)
  var MAX_VOICES = 8;          // 동시에 울리는 효과음 수
  var DEFAULT_GAP_MS = 40;     // 같은 소리 최소 간격
  var LOWPASS_HZ = 2800;       // 과자극 고주파 배제, 따뜻하게 감쇠
  var LAY_RESET_MS = 700;      // 이 시간 쉬면 lay 음높이가 처음으로
  var BGM_BPM = 96;            // 96~104 BPM 포근한 오르골/마림바 템포
  var BGM_AHEAD_S = 0.7;       // 미리 예약하는 시간
  var BGM_TICK_MS = 200;
  var BGM_FADE_S = 1.4;

  // 반음 → 배율, C4 = 261.63Hz
  var C4 = 261.63;
  function semi(n) { return C4 * Math.pow(2, n / 12); }
  var PENT = [0, 2, 4, 7, 9, 12, 14, 16];   // lay용 도레미솔라...
  var NOTE_SEMI = [12, 14, 16, 17, 19, 21, 23, 24]; // note0~7: 도레미파솔라시도(C5~C6)

  // ---- 소리 표 ----
  // 목소리 하나: k 't' 음(w 파형, f Hz, f2 끝 Hz) | 'n' 잡음(bp 중심 Hz, bp2 끝, q)
  //             t 시작(초), d 길이(초), g 크기, a 올라오는 시간(초, 기본 0.004)
  // 소리: v 목소리 배열, vol 전체 곱, gap 같은 소리 최소 간격(ms)
  function T(w, f, t, d, g, f2, a) { return { k: 't', w: w, f: f, f2: f2, t: t, d: d, g: g, a: a }; }
  function N(bp, t, d, g, q, bp2, a) { return { k: 'n', bp: bp, bp2: bp2, q: q || 1, t: t, d: d, g: g, a: a }; }
  function bellNote(f, t, d, g) {
    return [T('sine', f, t, d, g), T('sine', f * 2, t, d * 0.4, g * 0.25)];
  }
  function cat(list) { return Array.prototype.concat.apply([], list); }

  var SOUNDS = {
    // 레일 놓기(원목 "톡!"): 자작나무 타격음 + 따뜻한 저음 공명
    lay:    { gap: 75, pitch: 'lay', v: [T('sine', C4 * 1.12, 0, 0.08, 0.45, C4), T('triangle', C4 * 1.5, 0, 0.045, 0.16), N(1100, 0, 0.018, 0.14, 3)] },
    // 자석 연결("착!"): 나무 클릭 + 맑은 자석 결합음
    place:  { v: [T('sine', 290, 0, 0.06, 0.38, 360), N(1400, 0, 0.018, 0.16, 3), T('triangle', 440, 0.055, 0.11, 0.42), T('sine', 660, 0.055, 0.09, 0.16)] },
    snap:   { gap: 35, v: [T('sine', 330, 0, 0.055, 0.38, 494), N(1650, 0, 0.015, 0.18, 3.5), T('triangle', 587, 0.035, 0.085, 0.32)] },
    turn:   { v: [N(1800, 0, 0.03, 0.85, 4), T('triangle', 300, 0, 0.04, 0.55), N(1500, 0.055, 0.03, 0.75, 4)] },
    erase:  { v: [N(900, 0, 0.22, 0.75, 1, 400, 0.05)] },
    undo:   { v: [T('triangle', 440, 0, 0.1, 0.38), T('triangle', 587, 0.09, 0.14, 0.38)] },
    clear:  { v: [T('sine', 700, 0, 0.5, 0.28, 200, 0.02), T('triangle', 350, 0, 0.5, 0.14, 100, 0.02)] },
    tap:    { gap: 30, v: [T('triangle', 520, 0, 0.06, 0.65), N(1400, 0, 0.015, 0.18, 2)] },
    nope:   { v: [T('triangle', 196, 0, 0.1, 0.42), N(500, 0, 0.02, 0.14, 2), T('triangle', 175, 0.14, 0.13, 0.38)] },
    bump:   { v: [N(220, 0, 0.12, 0.5, 1), T('sine', 110, 0, 0.15, 0.55, 70)] },
    fan:    { v: [N(2200, 0, 0.07, 0.55, 1, 3000, 0.01), N(2000, 0.07, 0.08, 0.55, 1, 2800, 0.01)] },
    chug:   { gap: 0, vol: 0.35, v: [N(500, 0, 0.09, 0.9, 1.2, 300, 0.01), T('sine', 80, 0, 0.07, 0.5, 60)] },
    chugD:  { gap: 0, vol: 0.35, v: [N(260, 0, 0.1, 0.9, 1, 180, 0.01), T('sine', 65, 0, 0.09, 0.6, 50)] },
    chugF:  { gap: 0, vol: 0.35, v: [N(900, 0, 0.06, 0.8, 1.5, 600, 0.008), T('sine', 95, 0, 0.05, 0.4, 75)] },
    // 출발 기적("뿌우~"): 부드러운 어택과 다중 화음의 포근한 기적
    whistle:  { v: [T('triangle', 392, 0, 0.28, 0.28, 392, 0.025), T('triangle', 494, 0, 0.28, 0.22, 494, 0.025), T('sine', 587, 0, 0.26, 0.12, 587, 0.025),
                    T('triangle', 392, 0.31, 0.48, 0.28, 386, 0.025), T('triangle', 494, 0.31, 0.48, 0.22, 488, 0.025), T('sine', 587, 0.31, 0.45, 0.12, 580, 0.025), N(1900, 0, 0.18, 0.035, 1.2)] },
    whistleD: { v: [T('triangle', 196, 0, 0.3, 0.38, 196, 0.025), T('triangle', 262, 0, 0.3, 0.28, 262, 0.025),
                    T('triangle', 175, 0.32, 0.46, 0.38, 172, 0.025), T('triangle', 233, 0.32, 0.46, 0.28, 230, 0.025)] },
    whistleF: { v: [T('triangle', 523, 0, 0.16, 0.26, 523, 0.015), T('triangle', 659, 0.18, 0.16, 0.26, 659, 0.015), T('triangle', 784, 0.36, 0.42, 0.26, 784, 0.015)] },
    bell:   { v: cat([bellNote(784, 0, 0.5, 0.35), bellNote(659, 0.28, 0.75, 0.35)]) },
    hop:    { v: [T('triangle', 392, 0, 0.13, 0.4, 587)] },
    happy:  { v: [T('triangle', 523, 0, 0.35, 0.3), T('triangle', 659, 0.07, 0.35, 0.3), T('triangle', 784, 0.14, 0.4, 0.3)] },
    'switch': { v: [N(1500, 0, 0.02, 0.4, 3), T('sine', 220, 0, 0.05, 0.4), N(1100, 0.06, 0.03, 0.4, 3), T('sine', 180, 0.06, 0.06, 0.4)] },
    cross:  { v: [N(400, 0, 0.07, 0.4, 1), T('sine', 90, 0, 0.09, 0.45), N(400, 0.12, 0.07, 0.4, 1), T('sine', 90, 0.12, 0.09, 0.45),
                  N(400, 0.26, 0.07, 0.4, 1), T('sine', 90, 0.26, 0.09, 0.45), N(400, 0.38, 0.07, 0.4, 1), T('sine', 90, 0.38, 0.09, 0.45)] },
    tree:   { v: [N(2200, 0, 0.18, 0.25, 0.8, 1800, 0.05), N(2000, 0.12, 0.2, 0.22, 0.8, 1600, 0.04)] },
    animal:      { v: [T('triangle', 150, 0, 0.45, 0.45, 110, 0.08), T('sine', 300, 0, 0.45, 0.12, 220, 0.08)] },
    animalChick: { v: [T('sine', 880, 0, 0.06, 0.3, 1000), T('sine', 990, 0.09, 0.06, 0.3, 880), T('sine', 880, 0.18, 0.06, 0.3, 1000)] },
    animalDog:   { v: [T('triangle', 320, 0, 0.1, 0.45, 220), N(700, 0, 0.06, 0.2, 1), T('triangle', 300, 0.17, 0.1, 0.45, 210), N(700, 0.17, 0.06, 0.2, 1)] },
    animalCat:   { v: [T('triangle', 500, 0, 0.35, 0.35, 750, 0.06), T('triangle', 750, 0.3, 0.25, 0.3, 450, 0.02)] },
    join:   { v: cat([bellNote(semi(12), 0, 0.5, 0.3), bellNote(semi(16), 0.25, 0.5, 0.3), bellNote(semi(19), 0.5, 0.5, 0.3), bellNote(semi(24), 0.75, 0.3, 0.3)]) },
    win:    { v: cat([bellNote(semi(12), 0, 0.5, 0.28), bellNote(semi(16), 0.28, 0.5, 0.28), bellNote(semi(19), 0.56, 0.5, 0.28),
                      bellNote(semi(16), 0.84, 0.5, 0.28), bellNote(semi(19), 1.12, 0.5, 0.28), bellNote(semi(24), 1.4, 0.55, 0.28),
                      bellNote(semi(21), 1.8, 0.5, 0.28),
                      [T('triangle', semi(12), 2.1, 0.4, 0.22), T('triangle', semi(16), 2.1, 0.4, 0.22), T('triangle', semi(19), 2.1, 0.4, 0.22), T('triangle', semi(24), 2.1, 0.4, 0.22)]]) },
    // react.js 반응 표 및 보급/퀴즈 효과음
    rustle:  { v: [N(2400, 0, 0.16, 0.25, 0.8, 1800, 0.04), N(2000, 0.09, 0.16, 0.22, 0.8, 1500, 0.04)] },
    rustle2: { v: [N(1800, 0, 0.14, 0.28, 0.8, 1400, 0.04), N(2300, 0.07, 0.12, 0.2, 0.8, 1700, 0.04)] },
    knock:   { v: [T('triangle', 180, 0, 0.06, 0.6, 130), N(700, 0, 0.02, 0.25, 2), T('triangle', 180, 0.12, 0.06, 0.6, 130), N(700, 0.12, 0.02, 0.25, 2)] },
    splash:  { v: [N(1200, 0, 0.2, 0.5, 0.8, 2400, 0.02), T('sine', 400, 0.05, 0.12, 0.3, 700)] },
    pop:     { v: [T('sine', 300, 0, 0.08, 0.5, 700), N(1600, 0, 0.012, 0.2, 2)] },
    clunk:   { v: [T('triangle', 140, 0, 0.1, 0.6, 90), N(400, 0, 0.04, 0.4, 1)] },
    horn:    { v: [T('triangle', 262, 0, 0.38, 0.28, 260, 0.02), T('triangle', 330, 0, 0.38, 0.24, 328, 0.02), T('sine', 524, 0, 0.3, 0.08, 520, 0.02)] },
    tick:    { gap: 30, v: [T('triangle', 700, 0, 0.03, 0.5), N(2000, 0, 0.01, 0.2, 2)] },
    supplyOpen: { v: [N(800, 0, 0.08, 0.25, 1.4, 1400, 0.02), T('sine', 392, 0.03, 0.14, 0.35, 523), T('sine', 523, 0.1, 0.18, 0.32)] },
    supplyDrop: { gap: 45, v: [T('sine', 587, 0, 0.12, 0.34, 784), T('sine', 1174, 0, 0.06, 0.08)] },
    quizOk:  { v: cat([bellNote(semi(12), 0, 0.36, 0.26), bellNote(semi(16), 0.1, 0.38, 0.26), bellNote(semi(19), 0.2, 0.48, 0.28)]) },
    quizTry: { v: [T('sine', 330, 0, 0.11, 0.28, 294, 0.01), T('sine', 294, 0.11, 0.14, 0.24, 330, 0.01)] }
    // 아래에서 note0~7을 채운다
  };
  (function addNotes() {
    var i;
    for (i = 0; i < 8; i++) {
      var f = semi(NOTE_SEMI[i]);
      // 맑은 나무/글로켄슈필 배음 + 부드러운 감쇠
      SOUNDS['note' + i] = {
        gap: 30,
        v: [
          T('sine', f, 0, 0.58, 0.48, null, 0.005),
          T('sine', f * 2, 0, 0.20, 0.12, null, 0.004),
          T('sine', f * 3, 0, 0.08, 0.045, null, 0.003),
          N(1600, 0, 0.012, 0.055, 2.5, null, 0.002)
        ]
      };
    }
  })();

  // ---- 배경 멜로디 (오르골/우드 마림바 풍 따뜻한 동화 루프, C 장조 5음 음계) ----
  // 한 마디 = 8분음표 8칸. 숫자는 BGM_SCALE의 위치, -1은 쉼.
  var BGM_SCALE = [0, 2, 4, 7, 9, 12, 14, 16, 19];
  var BGM_BARS = [
    [0, 2, 4, 2, 4, -1, 2, -1], [4, 5, 4, 3, 2, -1, 0, -1], [3, 4, 3, 2, 0, 2, 3, -1], [2, -1, 0, -1, -1, -1, -1, -1],
    [4, 5, 6, 5, 4, 3, 4, -1], [5, 7, 6, 5, 4, -1, 3, -1], [2, 3, 4, 3, 2, 0, 2, -1], [3, -1, 2, -1, 0, -1, -1, -1],
    [0, 2, 4, 5, 4, 2, 4, -1], [5, 6, 7, 6, 5, 4, 5, -1], [7, 6, 5, 4, 3, 4, 5, -1], [4, -1, 2, -1, 3, -1, -1, -1],
    [5, 4, 3, 2, 3, 4, 2, -1], [0, 2, 3, 4, 3, 2, 0, -1], [2, 4, 5, 4, 3, 2, 1, -1], [0, -1, -1, -1, -1, -1, -1, -1]
  ];
  // 마디별 밑음(C=-12, F=-7, G=-5 반음, C4 기준)
  var BGM_ROOTS = [-12, -12, -7, -12, -12, -7, -5, -12, -12, -12, -7, -5, -7, -12, -5, -12];

  // ---- 상태 ----
  var ctx = null;            // AudioContext (unlock 뒤)
  var bus = null;            // {fx: 효과음 입구, master}
  var modeBits = 1;
  var hidden = false;
  var voices = [];           // 울리는 효과음 [{grp, end}]
  var lastPlayMs = {};       // 이름 → 마지막 재생 시각(ms)
  var layIdx = 0, layMs = 0;
  var chugSpeed = 0, chugKind = 'steam', chugTimer = 0;
  var bgm = null;            // 켜져 있으면 {gain, timer, next, bar}
  var noiseCache = null;     // 잡음 버퍼 (ctx별로 만들어 쓴다)

  function nowMs() { return (typeof performance !== 'undefined' && performance.now) ? performance.now() : new Date().getTime(); }

  // ---- 만들기 ----
  function makeNoise(c) {
    var len = Math.floor(c.sampleRate * 0.6), buf = c.createBuffer(1, len, c.sampleRate), d = buf.getChannelData(0);
    var s = 12345, i;
    for (i = 0; i < len; i++) { s = (s * 1664525 + 1013904223) % 4294967296; d[i] = (s / 2147483648) - 1; }
    return buf;
  }

  // 모든 소리가 지나는 길: 입구 → 압축기(터짐 방지) → 고음 깎기 → 전체 크기 → 출력
  function buildBus(c) {
    var master = c.createGain(); master.gain.value = MASTER_GAIN;
    var lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = LOWPASS_HZ;
    var comp = null;
    if (c.createDynamicsCompressor) { comp = c.createDynamicsCompressor(); comp.threshold.value = -12; comp.ratio.value = 6; }
    var fx = c.createGain(); fx.gain.value = 1;
    if (comp) { fx.connect(comp); comp.connect(lp); } else { fx.connect(lp); }
    lp.connect(master); master.connect(c.destination);
    return { fx: fx, master: master };
  }

  function addTone(c, dest, t0, v, mul) {
    var o = c.createOscillator(), e = c.createGain(), f = v.f * mul, t = t0 + v.t, a = v.a || 0.004;
    o.type = v.w; o.frequency.setValueAtTime(f, t);
    if (v.f2) o.frequency.exponentialRampToValueAtTime(v.f2 * mul, t + v.d);
    e.gain.setValueAtTime(0.0001, t);
    e.gain.linearRampToValueAtTime(v.g, t + a);
    e.gain.exponentialRampToValueAtTime(0.0001, t + v.d);
    o.connect(e); e.connect(dest);
    o.start(t); o.stop(t + v.d + 0.03);
  }

  function addNoise(c, dest, t0, v) {
    var s = c.createBufferSource(), bp = c.createBiquadFilter(), e = c.createGain(), t = t0 + v.t, a = v.a || 0.004;
    if (!c._trainNoise) c._trainNoise = makeNoise(c);
    s.buffer = c._trainNoise; s.loop = true;
    bp.type = 'bandpass'; bp.Q.value = v.q; bp.frequency.setValueAtTime(v.bp, t);
    if (v.bp2) bp.frequency.exponentialRampToValueAtTime(v.bp2, t + v.d);
    e.gain.setValueAtTime(0.0001, t);
    e.gain.linearRampToValueAtTime(v.g, t + a);
    e.gain.exponentialRampToValueAtTime(0.0001, t + v.d);
    s.connect(bp); bp.connect(e); e.connect(dest);
    s.start(t); s.stop(t + v.d + 0.03);
  }

  // 소리 하나를 dest에 예약. 반환: 끝나는 시각
  function schedule(c, dest, name, t0, mul) {
    var def = SOUNDS[name], i, v, end = t0;
    for (i = 0; i < def.v.length; i++) {
      v = def.v[i];
      if (v.k === 't') addTone(c, dest, t0, v, mul); else addNoise(c, dest, t0, v);
      if (t0 + v.t + v.d > end) end = t0 + v.t + v.d;
    }
    return end + 0.03;
  }

  // ---- 효과음 ----
  function pruneVoices(t) {
    var keep = [], i;
    for (i = 0; i < voices.length; i++) if (voices[i].end > t) keep.push(voices[i]);
    voices = keep;
  }

  function layMul(step) {
    var t = nowMs();
    if (t - layMs > LAY_RESET_MS) layIdx = 0;
    layMs = t;
    if (step < 0) layIdx = layIdx > 0 ? layIdx - 1 : 0; else layIdx = (layIdx + 1) % PENT.length;
    return Math.pow(2, PENT[layIdx] / 12);
  }

  function play(name, opt) {
    var def = SOUNDS[name], t, now, grp, mul = 1, vol, end;
    if (!def || !ctx || hidden || !(modeBits & 1)) return;
    t = nowMs();
    if (t - (lastPlayMs[name] || -1e9) < (def.gap === undefined ? DEFAULT_GAP_MS : def.gap)) return;
    lastPlayMs[name] = t;
    opt = opt || {};
    vol = (typeof opt.vol === 'number' ? Math.max(0, Math.min(1, opt.vol)) : 1) * (def.vol || 1);
    if (def.pitch === 'lay') mul = layMul(opt.step || 1);
    now = ctx.currentTime;
    pruneVoices(now);
    while (voices.length >= MAX_VOICES) {            // 넘치면 오래된 것부터 끈다
      voices.shift().grp.gain.setTargetAtTime(0, now, 0.02);
    }
    grp = ctx.createGain(); grp.gain.value = vol; grp.connect(bus.fx);
    end = schedule(ctx, grp, name, now + 0.005, mul);
    voices.push({ grp: grp, end: end });
  }

  // ---- 칙칙 ----
  function chugKey() { return chugKind === 'diesel' ? 'chugD' : (chugKind === 'fast' ? 'chugF' : 'chug'); }
  function stopChugTimer() { if (chugTimer) { clearTimeout(chugTimer); chugTimer = 0; } }
  function chugTick() {
    chugTimer = 0;
    if (!chugSpeed || hidden || !ctx || !(modeBits & 1)) return;
    play(chugKey());
    // 빠를수록 잦게. 한 칸 지날 때 2번 정도, 0.15~0.6초 사이
    chugTimer = setTimeout(chugTick, Math.max(150, Math.min(600, 500 / chugSpeed)));
  }
  function chug(speedOr0, kind) {
    chugSpeed = speedOr0 > 0 ? speedOr0 : 0;
    if (kind) chugKind = kind;
    stopChugTimer();
    if (chugSpeed) chugTick();
  }

  // ---- 배경 멜로디 ----
  function barSeconds() { return 4 * 60 / BGM_BPM; }

  function scheduleBar(c, dest, bar, t0) {
    var slots = BGM_BARS[bar], eighth = barSeconds() / 8, i, f, d, rootSemi;
    for (i = 0; i < 8; i++) {
      if (slots[i] < 0) continue;
      f = semi(BGM_SCALE[slots[i]]);
      d = eighth * 1.95;
      // 우드 마림바 + 오르골 기본음과 부드러운 배음(과자극 고주파 배제)
      addTone(c, dest, t0 + i * eighth, { w: 'sine', f: f, t: 0, d: d, g: 0.44, a: 0.012 }, 1);
      addTone(c, dest, t0 + i * eighth, { w: 'sine', f: f * 2, t: 0, d: d * 0.32, g: 0.075, a: 0.01 }, 1);
      addTone(c, dest, t0 + i * eighth, { w: 'sine', f: f * 3, t: 0, d: d * 0.14, g: 0.022, a: 0.008 }, 1);
    }
    rootSemi = BGM_ROOTS[bar];
    // 1박: 따뜻한 밑음, 3박: 부드러운 5도 화음
    addTone(c, dest, t0, { w: 'sine', f: semi(rootSemi), t: 0, d: eighth * 3.5, g: 0.34, a: 0.025 }, 1);
    addTone(c, dest, t0 + 4 * eighth, { w: 'sine', f: semi(rootSemi + 7), t: 0, d: eighth * 3.2, g: 0.24, a: 0.025 }, 1);
  }

  function bgmTick() {
    if (!bgm || !ctx) return;
    while (bgm.next < ctx.currentTime + BGM_AHEAD_S) {
      scheduleBar(ctx, bgm.gain, bgm.bar, bgm.next);
      bgm.next += barSeconds();
      bgm.bar = (bgm.bar + 1) % BGM_BARS.length;
    }
  }

  function bgmStart() {
    var g;
    if (bgm || !ctx || hidden) return;
    g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, ctx.currentTime);
    g.gain.linearRampToValueAtTime(BGM_GAIN, ctx.currentTime + BGM_FADE_S);
    g.connect(bus.fx);
    bgm = { gain: g, timer: 0, next: ctx.currentTime + 0.1, bar: 0 };
    bgmTick();
    bgm.timer = setInterval(bgmTick, BGM_TICK_MS);
  }

  function bgmStop() {
    var old = bgm, c = ctx;
    if (!old) return;
    bgm = null;
    clearInterval(old.timer);
    try {
      old.gain.gain.cancelScheduledValues(c.currentTime);
      old.gain.gain.setTargetAtTime(0, c.currentTime, 0.05);
      setTimeout(function () { try { old.gain.disconnect(); } catch (e) { } }, 600);
    } catch (e2) { }
  }

  function syncBgm() { if ((modeBits & 2) && !hidden) bgmStart(); else bgmStop(); }

  // ---- 공개 ----
  function unlock() {
    var C;
    if (!ctx) {
      C = (typeof window !== 'undefined') && (window.AudioContext || window.webkitAudioContext);
      if (!C) return;
      try { ctx = new C(); bus = buildBus(ctx); } catch (e) { ctx = null; return; }
    }
    try { if (ctx.state === 'suspended' && !hidden) ctx.resume(); } catch (e2) { }
    syncBgm();
    if (chugSpeed && !chugTimer) chugTick();
  }

  function setMode(bits) {
    modeBits = bits & 3;
    if (!(modeBits & 1)) stopChugTimer();
    else if (chugSpeed && !chugTimer) chugTick();
    syncBgm();
  }

  function suspend() {
    hidden = true;
    stopChugTimer();
    bgmStop();
    try { if (ctx && ctx.suspend) ctx.suspend(); } catch (e) { }
  }

  function resume() {
    hidden = false;
    try { if (ctx && ctx.resume) ctx.resume(); } catch (e) { }
    syncBgm();
    if (chugSpeed && !chugTimer) chugTick();
  }

  function names() { var r = [], k; for (k in SOUNDS) if (SOUNDS.hasOwnProperty(k)) r.push(k); return r; }

  function duration(name) {
    var def = SOUNDS[name], i, m = 0, e;
    if (!def) return 0;
    for (i = 0; i < def.v.length; i++) { e = def.v[i].t + def.v[i].d; if (e > m) m = e; }
    return m;
  }

  function render(c, name, opt) {
    var b = buildBus(c), def = SOUNDS[name], g, mul = 1;
    if (!def) return 0;
    opt = opt || {};
    g = c.createGain(); g.gain.value = (typeof opt.vol === 'number' ? opt.vol : 1) * (def.vol || 1); g.connect(b.fx);
    if (def.pitch === 'lay') mul = Math.pow(2, (opt.semi || 0) / 12);
    return schedule(c, g, name, 0, mul);
  }

  function renderBgm(c, bars) {
    var b = buildBus(c), g = c.createGain(), i;
    g.gain.value = BGM_GAIN; g.connect(b.fx);
    for (i = 0; i < bars; i++) scheduleBar(c, g, i % BGM_BARS.length, i * barSeconds());
    return bars * barSeconds();
  }

  return {
    unlock: unlock, play: play, chug: chug, setMode: setMode, mode: function () { return modeBits; },
    suspend: suspend, resume: resume, names: names, duration: duration, render: render, renderBgm: renderBgm
  };
})();
