/* hud.js - 버튼과 세 구획(SPEC 3-1~3-3). 역할: 버튼 DOM 생성, 묶음 펼침/모임, 크기별 배치, 짧은 누름 판정.
   전역 이름: TrainHud
   공개 함수
     init(rootEl, onCommand)  rootEl 안에 버튼 층을 만든다. onCommand(name, arg)는 버튼이 눌릴 때 부른다.
     setState(obj)            바뀐 값만 반영. 키: tool('draw'|'piece'|'erase'), piece(조각 이름), train(기차 종류),
                              running(bool), canUndo(bool), dir(1 앞|-1 뒤), speed('slow'|'fast'), sound(비트 1 효과음, 2 배경음악),
                              hand(bool), warn(bool 저장 실패), mission(bool 미션 중이면 보관함, 새 판, 휴지통 버튼을 숨김),
                              budget({rail,obj,railMax,objMax} 남은 개수와 최대, null이면 숨김), busy(bool 판을 만지는 중이면 0개 흔들림을 쉼), pieces(조각 이름 배열), trains(기차 종류 배열)
     shake(name, kind)        명령 이름의 버튼을 흔들어 "지금은 못 한다"를 알린다. name='budget'이면 kind('rail' 기본|'obj') 칸의 부족 움직임(3-3).
     hint('budget')           개수 표시 오른쪽 위를 톡톡 누르는 손가락 그림을 2회 보인다(안내 ①).
     flash(kind) / full(kind) kind 'rail'|'obj'. 번쩍임(3-2) / 가득 흔들림(3-4). 번쩍임은 남은 수가 줄어 5 이하가 되면 setState가 자동으로 부른다.
     defaultPieces()          기본 조각 이름 목록(복사본). 미션이 끝나 놀이로 돌아올 때 setState({pieces})에 쓴다.
     collapse()               펼친 묶음을 모은다(판을 만지면 부른다).
     config.drawMode          연필(선 긋기)·손바닥 버튼과 끌어서 긋기를 쓰는가. 기본 DRAW_MODE_ENABLED(false), 주소에 ?draw=1이면 시험용으로 켬. play.js가 읽는다.
     layout(wPx, hPx)         버튼 한 변을 가로에 맞춰 줄이고(최소 40) 위 구획 카드는 모자라면 아래 줄로 내린다. 배치를 다시 잡고 작업 영역 {top, bottom, big}(CSS px, 버튼에 안 가리는 높이)을 돌려준다.
   명령 이름(onCommand): home gallery new sound bgm clear(길게 600ms) goTrain goStation viewAll hand
                         draw piece(arg 조각) erase undo train(arg 종류) speed dir go
                         quiz(arg 'rail'|'obj'. 개수와 상관없이 눌림. 가득이면 hud가 full만 하고 명령을 안 냄)
   의존 모듈: 없음(css/hud.css). 버튼은 pointer 이벤트로 짧게 눌렀다 뗄 때만 인정하고, 600ms 넘게 닿은 손가락(쥔 손)은 무시한다. */
var TrainHud = (function () {
  'use strict';

  // ---- 기준값 (SPEC 3-1, 3-2) ----
  var DRAW_MODE_ENABLED = false;   // 연필(선 긋기)과 손바닥 버튼, 끌어서 긋기. false면 숨기고 한 손가락 끌기는 모두 화면 이동. 켜고 끄는 곳은 여기 한 곳
  var config = { drawMode: DRAW_MODE_ENABLED || /[?&]draw=1(&|$)/.test((window.location && window.location.search) || '') };   // ?draw=1은 시험용
  var MIN_U = 40;                  // 버튼 한 변 최소(터치 크기, css px)
  var BIG_MIN_W = 900, BIG_MIN_H = 500;
  var SIZES = {
    big:   { u: 72, gap: 12, margin: 12, go: 88, offX: 3, offY: 6, top: 96 },
    small: { u: 56, gap: 8,  margin: 8,  go: 68, offX: 2, offY: 5, top: 0 }
  };
  var PRESS_MAX_MS = 600;     // 이보다 오래 닿았다 떼면 누름이 아니다
  var HOLD_CLEAR_MS = 600;    // 모두 지우기 길게 누르기
  var SLOP_PX = 10;           // 떼는 자리가 버튼에서 이만큼까지 벗어나도 인정
  var OPEN_MS = 200, OPEN_STAGGER_MS = 20, CLOSE_MS = 150, SHAKE_MS = 280;
  var BUDGET_SCALE = [1.30, 1.25, 1.20, 1.16, 1.12, 1.08];   // 남은 0~5개의 칸 배율(EDU 3-1). 6개 이상은 1.00
  var BUDGET_FLASH_MAX_REMAIN = 5, FLASH_ADD = 0.10, FLASH_MAX = 1.40, FLASH_UP_MS = 150, FLASH_DOWN_MS = 250, FLASH_TOTAL_MS = 400;
  var BUDGET_SHORT_MS = 300, BUDGET_SHORT_GAP_MS = 600, BUDGET_FULL_MS = 250, BUDGET_IDLE_SHAKE_MS = 2000, HINT_MS = 3400;
  var BUDGET_CELL = { big: { w: 112, h: 64, gap: 8, y: 96 }, small: { w: 88, h: 56, gap: 4, yGap: 8 } };
  var PICK_SHIFT_PX = 10, PICK_SCALE = 1.1;   // 펼친 묶음 버튼: 위쪽 줄이면 아래로, 아래쪽 줄이면 위로 이만큼 움직이고 이만큼 커진다
  var Z_CLOSED = 2, Z_OPEN = 30;              // 펼친 카드는 다른 모든 버튼과 개수 칸 위에
  var DEFAULT_PIECES = ['straight', 'curve', 'cross', 'station', 'tunnel', 'yl', 'yr', 'yt'];
  var MISSION_HIDDEN = { gallery: 1, 'new': 1, clear: 1 };   // 미션 중 숨기는 작품 구획 버튼(작품 보관함과 분리)
  var DEFAULT_TRAINS = ['steam', 'diesel', 'fast'];

  // ---- 그림 (48x48, 빛은 왼쪽 위: 어두운 아래/오른쪽 밑그림 + 밝은 면) ----
  function trk(d) {   // 침목(갈색) + 레일(회색)
    return '<path d="' + d + '" fill="none" stroke="#6d4c2f" stroke-width="10"/>' +
      '<path d="' + d + '" fill="none" stroke="#a9795a" stroke-width="7"/>' +
      '<path d="' + d + '" fill="none" stroke="#cfd8dc" stroke-width="2.5"/>';
  }
  function tile(inner) {
    return '<rect x="3" y="3" width="42" height="42" rx="7" fill="#6aae5b"/><rect x="3" y="3" width="40" height="40" rx="7" fill="#9bdc86"/>' + inner;
  }
  var ST = 'M3 24H45';
  var ICONS = {
    home: '<path d="M6 24L24 8l18 16" fill="none" stroke="#546e7a" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/><path d="M12 22v18h24V22L24 11z" fill="#8d6e4a"/><path d="M11 21v17h10V28h4v10h10V21L24 10z" fill="#ffc76b"/><rect x="21" y="28" width="6" height="10" fill="#8d6e4a"/>',
    gallery: '<rect x="5" y="9" width="38" height="31" rx="4" fill="#8d6e4a"/><rect x="5" y="7" width="38" height="31" rx="4" fill="#ffc76b"/><rect x="10" y="12" width="28" height="21" rx="2" fill="#bfe6ff"/><path d="M10 33l8-10 6 6 5-5 9 9z" fill="#7cc36b"/><circle cx="31" cy="18" r="3" fill="#ffd740"/>',
    'new': '<path d="M11 6h18l9 9v28H11z" fill="#90a4ae"/><path d="M10 5h18l9 9v28H10z" fill="#fff" stroke="#78909c" stroke-width="2" stroke-linejoin="round"/><path d="M28 5v9h9" fill="#e3edf4" stroke="#78909c" stroke-width="2"/><circle cx="24" cy="30" r="9" fill="#2e7d32"/><circle cx="23" cy="29" r="9" fill="#66bb6a"/><path d="M23 24v10M18 29h10" stroke="#fff" stroke-width="3.5" stroke-linecap="round"/>',
    sound: '<path d="M7 19h8l10-8v26l-10-8H7z" fill="#546e7a"/><path d="M6 18h8l10-8v26l-10-8H6z" fill="#42a5f5" stroke="#1565c0" stroke-width="2" stroke-linejoin="round"/><path d="M30 17c3 4 3 10 0 14M35 12c6 7 6 17 0 24" fill="none" stroke="#1565c0" stroke-width="3.5" stroke-linecap="round"/>',
    bgm: '<path d="M19 10l20-4v26" fill="none" stroke="#6a1b9a" stroke-width="4" stroke-linejoin="round"/><path d="M19 10v26" stroke="#6a1b9a" stroke-width="4"/><ellipse cx="14" cy="37" rx="7" ry="5.5" fill="#6a1b9a"/><ellipse cx="34" cy="33" rx="7" ry="5.5" fill="#6a1b9a"/><ellipse cx="13" cy="36" rx="6" ry="4.5" fill="#ba68c8"/><ellipse cx="33" cy="32" rx="6" ry="4.5" fill="#ba68c8"/>',
    clear: '<path d="M13 17h22l-2 23H15z" fill="#607d8b"/><path d="M12 15h22l-2 23H14z" fill="#b0bec5" stroke="#455a64" stroke-width="2.5" stroke-linejoin="round"/><path d="M9 15h28M19 15v-4h10v4" fill="none" stroke="#455a64" stroke-width="3" stroke-linecap="round"/><path d="M19 20v13M26 20v13" stroke="#eceff1" stroke-width="3" stroke-linecap="round"/>',
    goTrain: '<path d="M4 15V4h11M44 15V4H33M4 33v11h11M44 33v11H33" fill="none" stroke="#546e7a" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round"/><rect x="12" y="17" width="24" height="15" rx="3" fill="#b71c1c"/><rect x="11" y="16" width="24" height="15" rx="3" fill="#ef5350"/><rect x="15" y="12" width="10" height="5" fill="#455a64"/><circle cx="17" cy="33" r="3.5" fill="#37474f"/><circle cx="30" cy="33" r="3.5" fill="#37474f"/>',
    goStation: '<path d="M4 15V4h11M44 15V4H33M4 33v11h11M44 33v11H33" fill="none" stroke="#546e7a" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round"/><rect x="12" y="20" width="24" height="14" fill="#ffe0a3"/><path d="M9 21l15-10 15 10z" fill="#e53935"/><path d="M9 21l15-10 5 3.5-14 9.5z" fill="#ff8a80"/><rect x="21" y="26" width="6" height="8" fill="#8d6e4a"/>',
    viewAll: '<path d="M6 17V6h11M42 17V6H31M6 31v11h11M42 31v11H31" fill="none" stroke="#546e7a" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/><rect x="14" y="15" width="20" height="18" rx="3" fill="#7cc36b" stroke="#2e7d32" stroke-width="2.5"/><path d="M17 28l5-6 4 4 3-3 4 5z" fill="#c8e6a0"/>',
    hand: '<path d="M14 24V12a3 3 0 016 0v9M20 21V8a3 3 0 016 0v13M26 21V10a3 3 0 016 0v14M32 24v-8a3 3 0 016 0v14c0 8-5 14-13 14-6 0-10-3-13-8l-6-9a3 3 0 015-3l4 5" fill="#ffcc99" stroke="#a1662f" stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round"/>',
    draw: '<path d="M5 36C14 36 14 16 24 16S34 36 43 36" fill="none" stroke="#6d4c2f" stroke-width="10" stroke-linecap="round"/><path d="M5 36C14 36 14 16 24 16S34 36 43 36" fill="none" stroke="#cfd8dc" stroke-width="3" stroke-linecap="round"/><path d="M33 4l10 10-14 14-11 2 2-11z" fill="#ffd740" stroke="#455a64" stroke-width="2.5" stroke-linejoin="round"/><path d="M33 8l5 5" stroke="#fff6c4" stroke-width="2.5"/>',
    erase: '<path d="M8 32L26 11l14 12-14 17H14z" fill="#ad1457"/><path d="M7 30L25 9l14 12-14 17H13z" fill="#f48fb1" stroke="#ad1457" stroke-width="2.5" stroke-linejoin="round"/><path d="M18 16l15 13" stroke="#ad1457" stroke-width="2.5"/><rect x="11" y="41" width="28" height="4" rx="2" fill="#90a4ae"/>',
    undo: '<path d="M16 8L7 17l9 9" fill="none" stroke="#0d47a1" stroke-width="7" stroke-linecap="round" stroke-linejoin="round"/><path d="M8 17h20a10 10 0 010 20h-8" fill="none" stroke="#0d47a1" stroke-width="7" stroke-linecap="round"/><path d="M16 8L7 17l9 9" fill="none" stroke="#42a5f5" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/><path d="M8 17h20a10 10 0 010 20h-8" fill="none" stroke="#42a5f5" stroke-width="4" stroke-linecap="round"/>',
    dir: '<path d="M4 24h32M28 12l14 12-14 12z" fill="#e65100" stroke="#e65100" stroke-width="3" stroke-linejoin="round"/><path d="M4 22h30M27 13l12 11" fill="none" stroke="#ffcc80" stroke-width="2.5" stroke-linecap="round"/>',
    go: '<circle cx="25" cy="26" r="21" fill="#1b5e20"/><circle cx="24" cy="24" r="21" fill="#43a047"/><path d="M5 20A20 20 0 0129 4" fill="none" stroke="#a5d6a7" stroke-width="3" stroke-linecap="round"/><path d="M19 12l17 12-17 12z" fill="#fff"/>',
    stop: '<circle cx="25" cy="26" r="21" fill="#7f0000"/><circle cx="24" cy="24" r="21" fill="#e53935"/><path d="M5 20A20 20 0 0129 4" fill="none" stroke="#ff8a80" stroke-width="3" stroke-linecap="round"/><rect x="14" y="14" width="20" height="20" rx="3" fill="#fff"/>',
    book: '<path d="M6 12c6-4 12-4 18 1 6-5 12-5 18-1v30c-6-4-12-4-18 1-6-5-12-5-18-1z" fill="#1565c0"/><path d="M5 10c6-4 12-4 19 1 7-5 13-5 19-1v30c-6-4-13-4-19 1-7-5-13-5-19-1z" fill="#fff" stroke="#1565c0" stroke-width="2.5" stroke-linejoin="round"/><path d="M24 11v30M10 18c4-1 9-1 10 1M10 25c4-1 9-1 10 1M28 19c1-2 6-2 10-1M28 26c1-2 6-2 10-1" fill="none" stroke="#90caf9" stroke-width="2.5" stroke-linecap="round"/>',
    eye: '<path d="M3 25C10 12 38 12 45 25 38 38 10 38 3 25z" fill="#78909c"/><path d="M3 23C10 10 38 10 45 23 38 36 10 36 3 23z" fill="#fff" stroke="#455a64" stroke-width="2.5" stroke-linejoin="round"/><circle cx="24" cy="23" r="9" fill="#1e88e5"/><circle cx="24" cy="23" r="4.5" fill="#0d1b2a"/><circle cx="21" cy="20" r="2.2" fill="#fff"/>',
    speedSlow: '<ellipse cx="22" cy="28" rx="16" ry="12" fill="#2e7d32"/><ellipse cx="21" cy="26" rx="16" ry="12" fill="#66bb6a" stroke="#2e7d32" stroke-width="2.5"/><path d="M13 24l5-4 5 4-3 5h-6zM24 24l5-4 4 4M19 29l-5 5M29 29l3 4" fill="none" stroke="#2e7d32" stroke-width="2"/><circle cx="41" cy="25" r="5" fill="#9ccc65" stroke="#2e7d32" stroke-width="2"/><circle cx="43" cy="24" r="1.2" fill="#000"/><rect x="10" y="36" width="6" height="7" rx="2" fill="#9ccc65"/><rect x="27" y="36" width="6" height="7" rx="2" fill="#9ccc65"/>',
    speedFast: '<ellipse cx="22" cy="31" rx="14" ry="9" fill="#a1887f"/><ellipse cx="21" cy="30" rx="14" ry="9" fill="#efebe9" stroke="#8d6e63" stroke-width="2.5"/><path d="M30 24l7-18a3 3 0 015 2l-3 17M34 25l10-12a3 3 0 014 3l-8 13" fill="#efebe9" stroke="#8d6e63" stroke-width="2.5" stroke-linejoin="round"/><circle cx="35" cy="31" r="1.6" fill="#000"/><circle cx="8" cy="30" r="3.5" fill="#fff" stroke="#8d6e63" stroke-width="2"/><path d="M2 20h6M0 26h5" stroke="#90a4ae" stroke-width="2.5" stroke-linecap="round"/>',
    steam: '<rect x="4" y="21" width="36" height="14" rx="3" fill="#212121"/><rect x="3" y="20" width="26" height="14" rx="3" fill="#455a64"/><rect x="29" y="12" width="12" height="22" rx="2" fill="#e53935"/><rect x="31" y="15" width="7" height="7" fill="#bbdefb"/><rect x="7" y="11" width="7" height="10" fill="#37474f"/><path d="M4 11h13l-2-3H6z" fill="#37474f"/><circle cx="12" cy="37" r="5.5" fill="#b71c1c" stroke="#212121" stroke-width="2"/><circle cx="31" cy="37" r="5.5" fill="#b71c1c" stroke="#212121" stroke-width="2"/><path d="M5 5c3-3 5 0 3 2" fill="none" stroke="#b0bec5" stroke-width="3" stroke-linecap="round"/>',
    diesel: '<rect x="4" y="17" width="40" height="19" rx="4" fill="#0d47a1"/><rect x="3" y="15" width="40" height="19" rx="4" fill="#1e88e5"/><rect x="7" y="19" width="8" height="8" rx="1" fill="#e3f2fd"/><rect x="18" y="19" width="8" height="8" rx="1" fill="#e3f2fd"/><rect x="29" y="19" width="10" height="10" rx="1" fill="#fff59d"/><rect x="3" y="29" width="40" height="3" fill="#ffca28"/><circle cx="12" cy="37" r="4.5" fill="#37474f"/><circle cx="34" cy="37" r="4.5" fill="#37474f"/>',
    fast: '<path d="M3 34V24C3 16 10 12 22 12h14c6 0 10 10 11 22z" fill="#9e9e9e"/><path d="M2 33V23C2 15 9 11 21 11h14c6 0 10 10 11 22z" fill="#fafafa" stroke="#9e9e9e" stroke-width="2" stroke-linejoin="round"/><path d="M33 13c5 0 8 7 9 14H29V13z" fill="#455a64"/><rect x="2" y="27" width="44" height="4" fill="#e53935"/><circle cx="13" cy="36" r="4" fill="#37474f"/><circle cx="35" cy="36" r="4" fill="#37474f"/>',
    straight: tile(trk(ST)),
    curve: tile(trk('M3 24A21 21 0 0 1 24 45')),
    cross: tile(trk(ST) + trk('M24 3V45')),
    station: tile(trk(ST) + '<rect x="12" y="6" width="24" height="11" fill="#ffe0a3" stroke="#8d6e4a" stroke-width="1.5"/><path d="M9 7l15-5 15 5z" fill="#e53935"/>'),
    tunnel: tile(trk(ST) + '<path d="M8 33V20a16 14 0 0132 0v13z" fill="#78909c" stroke="#455a64" stroke-width="2"/><path d="M16 33V22a8 8 0 0116 0v11z" fill="#263238"/>'),
    y: tile(trk(ST) + trk('M18 24Q34 24 45 6')),
    yl: tile(trk('M24 45V3') + trk('M24 45Q24 24 3 24')),
    yr: tile(trk('M24 45V3') + trk('M24 45Q24 24 45 24')),
    yt: tile(trk('M24 45Q24 24 3 24') + trk('M24 45Q24 24 45 24')),
    objs: '<rect x="2" y="23" width="25" height="20" rx="2" fill="#ffe0a3" stroke="#8d6e4a" stroke-width="2"/><path d="M0 25L14.5 6 29 25z" fill="#d32f2f" stroke="#8e1b1b" stroke-width="2" stroke-linejoin="round"/><path d="M5 23L14 11 17 15z" fill="#ff8a80"/><rect x="11" y="31" width="7" height="12" fill="#8d6e4a"/><rect x="4" y="28" width="5" height="5" fill="#bbdefb"/><rect x="20" y="28" width="5" height="5" fill="#bbdefb"/><path d="M30 43V30a8.5 8.5 0 0117 0v13z" fill="#78909c" stroke="#37474f" stroke-width="2"/><path d="M34 43V31a4.5 4.5 0 019 0v12z" fill="#263238"/>',
    rails: trk('M2 36H24') + trk('M24 36A17 17 0 0 0 41 19'),
    auto: tile(trk(ST) + '<circle cx="24" cy="14" r="8" fill="#ff9800" stroke="#e65100" stroke-width="2"/><path d="M19 14a5 5 0 019-2M29 14a5 5 0 01-9 2" fill="none" stroke="#fff" stroke-width="2.2"/>'),
    music: tile(trk(ST) + '<path d="M20 20V7l12-3v12" fill="none" stroke="#6a1b9a" stroke-width="3"/><ellipse cx="17" cy="21" rx="4.5" ry="3.5" fill="#8e24aa"/><ellipse cx="29" cy="17" rx="4.5" ry="3.5" fill="#8e24aa"/>')
  };
  function svg(key) { return '<svg viewBox="0 0 48 48">' + (ICONS[key] || ICONS.straight) + '</svg>'; }

  // ---- 버튼 표 (데이터): [명령 이름, 그림]. 새 버튼은 여기에 한 줄 추가 ----
  var WORK_ITEMS = [['home', 'home'], ['gallery', 'gallery'], ['new', 'new'], ['sound', 'sound'], ['bgm', 'bgm'], ['clear', 'clear']];
  var VIEW_ITEMS = [['goTrain', 'goTrain'], ['goStation', 'goStation'], ['viewAll', 'viewAll'], ['hand', 'hand']];

  // ---- 상태 (이 모듈이 그리는 상태만 둔다) ----
  var layer = null, onCommand = null;
  var st = { tool: config.drawMode ? 'draw' : 'piece', piece: 'straight', train: 'steam', running: false, canUndo: false, dir: 1, speed: 'slow', sound: 3, hand: false, warn: false };
  var btns = {};            // 명령 이름 -> 버튼 {name, el, face, icon, x, y, s, ...}
  var pieceCards = [], trainCards = [];
  var bundles = {};         // 'work' | 'view' | 'rail' | 'train' -> {btn, cards, active}
  var openKey = '';         // 지금 펼친 묶음 이름, 없으면 ''
  var cur = { big: true, w: 0, h: 0 };
  var pieceNames = DEFAULT_PIECES.slice(), trainNames = DEFAULT_TRAINS.slice();
  var lastTapMs = 0;
  var cells = {};           // 'rail' | 'obj' -> 개수 칸 {el, body, fx, num, base, remain, max, ...}
  var hintEl = null;

  function nowMs() { return (window.performance && performance.now) ? performance.now() : Date.now(); }
  function mk(tag, cls) { var e = document.createElement(tag); if (cls) { e.className = cls; } return e; }
  function emit(name, arg) { if (onCommand) { onCommand(name, arg); } }

  // ---- 버튼 만들기 ----
  function makeBtn(name, iconKey, arg) {
    var b = { name: name, arg: arg, el: mk('div', 'hud-b'), face: mk('div', 'hud-face'), icon: mk('div', 'hud-icon'), iconKey: '', x: 0, y: 0, s: 0, closedX: 0, closedY: 0, closedHidden: true, backs: [] };
    b.el.setAttribute('role', 'button');
    b.el.setAttribute('aria-label', name + (arg ? ' ' + arg : ''));
    b.face.appendChild(b.icon); b.el.appendChild(b.face);
    setIcon(b, iconKey);
    b.el.style.zIndex = String(Z_CLOSED);   // 펼친 카드가 개수 칸(z 1) 위에 보이게
    layer.appendChild(b.el);
    return b;
  }
  function setIcon(b, key) { if (b.iconKey !== key) { b.iconKey = key; b.icon.innerHTML = svg(key); } }
  function setCls(b, cls, on) { var has = b.el.classList.contains(cls); if (has !== !!on) { if (on) { b.el.classList.add(cls); } else { b.el.classList.remove(cls); } } }
  function makeBundleBtn(name, iconKey) {   // 카드 두 장이 어긋나 뒤에 겹친 모습
    var b = makeBtn(name, iconKey), k;
    b.el.classList.add('hud-bundle');
    for (k = 0; k < 2; k++) { var back = mk('div', 'hud-back'); b.el.insertBefore(back, b.face); b.backs.push(back); }
    return b;
  }

  // ---- 누름 판정: 짧게 눌렀다 뗄 때만. downFn/upFn은 길게 누르기 같은 특수 버튼용 ----
  function bindPress(b, action, downFn, upFn) {
    var downs = {}, e0 = b.el;
    e0.addEventListener('pointerdown', function (e) {
      var t = nowMs(), k;
      if (e.pointerType === 'mouse' && e.button !== 0) { return; }
      e.preventDefault();
      for (k in downs) { if (t - downs[k] > PRESS_MAX_MS * 4) { delete downs[k]; } }   // 못 받은 뗌 정리
      downs[e.pointerId] = t; lastTapMs = t;
      setCls(b, 'hud-down', true);
      if (downFn) { downFn(); }
    });
    function up(e, cancel) {
      var t0 = downs[e.pointerId], t = nowMs(), r;
      if (t0 === undefined) { return; }
      delete downs[e.pointerId];
      setCls(b, 'hud-down', false);
      lastTapMs = t;
      if (upFn) { upFn(); }
      if (cancel || t - t0 > PRESS_MAX_MS) { return; }
      r = e0.getBoundingClientRect();
      if (e.clientX < r.left - SLOP_PX || e.clientX > r.right + SLOP_PX || e.clientY < r.top - SLOP_PX || e.clientY > r.bottom + SLOP_PX) { return; }
      e.preventDefault();
      action();
    }
    e0.addEventListener('pointerup', function (e) { up(e, false); });
    e0.addEventListener('pointercancel', function (e) { up(e, true); });
    e0.addEventListener('click', function () { if (nowMs() - lastTapMs > 800) { action(); } });   // 키보드 등 포인터 없는 클릭만
  }

  // 모두 지우기: 600ms 길게 눌러야 실행. 일찍 떼면 흔들기.
  function bindHold(b) {
    var timer = 0, ring = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    ring.setAttribute('viewBox', '0 0 48 48'); ring.setAttribute('class', 'hud-ring');
    ring.innerHTML = '<circle cx="24" cy="24" r="21" transform="rotate(-90 24 24)"/>';
    b.el.appendChild(ring);
    bindPress(b, function () {},
      function () {
        setCls(b, 'hud-holding', true);
        timer = setTimeout(function () { timer = 0; setCls(b, 'hud-holding', false); emit('clear'); }, HOLD_CLEAR_MS);
      },
      function () {
        setCls(b, 'hud-holding', false);
        if (timer) { clearTimeout(timer); timer = 0; shake('clear'); }
      });
  }

  // ---- 묶음 ----
  function toggleBundle(key) { openKey = (openKey === key) ? '' : key; applyAll(); syncView(); }
  function collapse() { if (openKey !== '') { openKey = ''; applyAll(); syncView(); } }

  // 카드 하나를 열림/닫힘 모양으로. 닫힘: 묶음 버튼 자리로 모여 작아짐(숨김 카드는 투명), 열림: 제자리.
  function applyCard(b, open, index) {
    var ms = open ? OPEN_MS : CLOSE_MS, delay = open ? index * OPEN_STAGGER_MS : 0, hide = !open && b.closedHidden;
    var t = open ? 'none' : 'translate(' + (b.closedX - b.x) + 'px,' + (b.closedY - b.y) + 'px) scale(' + (b.closedHidden ? 0.5 : 1) + ')';
    b.el.style.webkitTransition = '-webkit-transform ' + ms + 'ms ease-out ' + delay + 'ms, opacity ' + ms + 'ms ease-out ' + delay + 'ms, visibility 0s linear ' + (hide ? ms : 0) + 'ms';
    b.el.style.transition = 'transform ' + ms + 'ms ease-out ' + delay + 'ms, opacity ' + ms + 'ms ease-out ' + delay + 'ms, visibility 0s linear ' + (hide ? ms : 0) + 'ms';
    b.el.style.webkitTransform = t; b.el.style.transform = t;
    b.el.style.opacity = hide ? '0' : '1';
    b.el.style.visibility = hide ? 'hidden' : 'visible';
  }
  // 묶음 버튼: 펼치면 겹침(뒤 카드)이 풀리고, 버튼은 화면 가운데 쪽(위 줄은 아래, 아래 줄은 위)으로 통통 움직여 "골랐다"를 보인다
  function applyBundleBtn(bd, open) {
    var b = bd.btn, dy = (b.y < cur.h / 2) ? PICK_SHIFT_PX : -PICK_SHIFT_PX, t = open ? 'translateY(' + dy + 'px) scale(' + PICK_SCALE + ')' : 'none', i;
    b.el.style.webkitTransform = t; b.el.style.transform = t;
    for (i = 0; i < b.backs.length; i++) { setBack(b.backs[i], b.backs.length - i, cur.sz, open); }
  }
  // 펼친 묶음만 맨 위(z)로 올리고, 나머지 버튼과 개수 칸은 흐리게
  function applyLayering() {
    var k, i, bd, open, z, kids = layer.children, e;
    for (k in bundles) {
      bd = bundles[k]; open = openKey === k; z = String(open ? Z_OPEN : Z_CLOSED);
      bd.btn.el.hudOpen = open; bd.btn.el.style.zIndex = open ? String(Z_OPEN + 1) : z;
      for (i = 0; i < bd.cards.length; i++) { bd.cards[i].el.hudOpen = open; bd.cards[i].el.style.zIndex = z; }
    }
    for (i = 0; i < kids.length; i++) {
      e = kids[i];
      if (!e.classList.contains('hud-b')) { continue; }
      if (openKey !== '' && !e.hudOpen) { e.classList.add('hud-faded'); } else { e.classList.remove('hud-faded'); }
    }
  }
  function applyAll() {
    var k, i, bd;
    for (k in bundles) {
      bd = bundles[k];
      if (!bd.active) { continue; }
      for (i = 0; i < bd.cards.length; i++) { applyCard(bd.cards[i], openKey === k, i); }
      applyBundleBtn(bd, openKey === k);
    }
    applyLayering();
  }

  function place(b, x, y, s) {
    b.x = x; b.y = y; b.s = s;
    b.el.style.left = x + 'px'; b.el.style.top = y + 'px'; b.el.style.width = s + 'px'; b.el.style.height = s + 'px';
  }
  function showBtn(b, on) { b.el.style.display = on ? 'block' : 'none'; }
  function plain(b) {   // 묶음 소속이 아닌 보통 버튼: 카드 효과를 지운다
    var s = b.el.style;
    s.webkitTransform = ''; s.transform = ''; s.opacity = ''; s.visibility = ''; s.webkitTransition = ''; s.transition = '';
  }
  function asCard(b, closedX, closedY, closedHidden) { b.closedX = closedX; b.closedY = closedY; b.closedHidden = closedHidden; }

  // 묶음 카드를 묶음 버튼 위쪽에 한 줄(안 들어가면 여러 줄)로 놓는다. 화면 밖이면 여백 안으로 민다.
  function rowAbove(bd, sz, w) {
    var n = bd.cards.length, per = Math.max(1, Math.floor((w - 2 * sz.margin + sz.gap) / (sz.u + sz.gap))), i, r, c, inRow, rowW, x0, bx = bd.btn.x + sz.u / 2;
    for (i = 0; i < n; i++) {
      r = Math.floor(i / per); c = i % per;
      inRow = Math.min(per, n - r * per); rowW = inRow * sz.u + (inRow - 1) * sz.gap;
      x0 = Math.max(sz.margin, Math.min(w - sz.margin - rowW, bx - rowW / 2));
      place(bd.cards[i], x0 + c * (sz.u + sz.gap), bd.btn.y - sz.gap - sz.u - r * (sz.u + sz.gap), sz.u);
      asCard(bd.cards[i], bd.btn.x, bd.btn.y, true);
    }
  }
  function setBack(back, k, sz, open) {   // k장째 뒤 카드: 오른쪽 offX, 위 offY씩 삐져나옴. 펼치면 앞 카드 뒤로 모여 사라진다
    back.style.left = open ? '0px' : (sz.offX * k) + 'px'; back.style.top = open ? '0px' : (-sz.offY * k) + 'px';
    back.style.opacity = open ? '0' : (k === 1 ? '1' : '0.85');
  }
  function setBacks(b, sz) { var i; for (i = 0; i < b.backs.length; i++) { setBack(b.backs[i], b.backs.length - i, sz); } }

  // ---- 개수 표시 (EDU 2~3절): 보기 구획 아래 오른쪽 두 칸. 레일이 오른쪽 모서리, 물건이 그 왼쪽 ----
  function budgetBase(remain) { return remain >= 6 ? 1 : BUDGET_SCALE[Math.max(0, remain)]; }
  function setScale(c, scale, ms) {
    var t = 'scale(' + scale + ')', tr = ms + 'ms ease-out';
    c.body.style.webkitTransition = '-webkit-transform ' + tr; c.body.style.transition = 'transform ' + tr;
    c.body.style.webkitTransform = t; c.body.style.transform = t;
  }
  function restart(el, cls, ms) {   // 같은 CSS 애니메이션을 처음부터 다시
    if (el.hudT) { clearTimeout(el.hudT); }
    el.classList.remove(cls); void el.offsetWidth; el.classList.add(cls);
    el.hudT = setTimeout(function () { el.classList.remove(cls); el.hudT = 0; }, ms);
  }
  function makeCell(kind, iconKey) {
    var c = { kind: kind, name: 'quiz', arg: kind, el: mk('div', 'hud-b hud-cell hud-c-' + kind), body: mk('div', 'hud-cbody'), fx: mk('div', 'hud-cfx'),
      glow: mk('div', 'hud-cglow'), icon: mk('div', 'hud-cicon'), num: mk('div', 'hud-cnum'), star: mk('div', 'hud-cstar'), ask: mk('div', 'hud-cask'),
      base: 1, remain: -1, max: 0, flashT: 0, lastShortMs: -9999 };
    c.el.setAttribute('role', 'button'); c.el.setAttribute('aria-label', 'quiz ' + kind);
    c.icon.innerHTML = svg(iconKey); c.star.innerHTML = '&#9733;'; c.ask.innerHTML = '?';
    c.fx.appendChild(c.glow); c.fx.appendChild(c.icon); c.fx.appendChild(c.ask); c.fx.appendChild(c.num); c.fx.appendChild(c.star);
    c.body.appendChild(c.fx); c.el.appendChild(c.body); layer.appendChild(c.el);
    bindPress(c, function () {
      if (c.max > 0 && c.remain >= c.max) { full(kind); return; }
      emit('quiz', kind);
    });
    return c;
  }
  function renderCell(c, remain, max) {
    var base = budgetBase(remain);
    c.remain = remain; c.max = max; c.base = base;
    c.num.textContent = String(remain);
    setCls(c, 'hud-low', remain <= 5 && remain > 0);
    setCls(c, 'hud-zero', remain <= 0);
    setCls(c, 'hud-full', max > 0 && remain >= max);
    setScale(c, base, 200);
  }
  function flash(kind) {
    var c = cells[kind], peak;
    if (!c || !c.max) { return; }
    peak = Math.min(FLASH_MAX, c.base + FLASH_ADD);
    if (c.flashT) { clearTimeout(c.flashT); }
    setScale(c, peak, FLASH_UP_MS);
    restart(c.glow, 'hud-glowing', FLASH_TOTAL_MS);
    c.flashT = setTimeout(function () { c.flashT = 0; setScale(c, c.base, FLASH_DOWN_MS); }, FLASH_UP_MS);
  }
  function full(kind) {
    var c = cells[kind];
    if (!c) { return; }
    restart(c.fx, 'hud-bfull', BUDGET_FULL_MS + 50);
    if (c.flashT) { clearTimeout(c.flashT); }
    setScale(c, 1.1, 80);
    c.flashT = setTimeout(function () { c.flashT = 0; setScale(c, c.base, 170); }, BUDGET_FULL_MS - 170);
  }
  function budgetShort(kind) {   // 부족: 1.40배 + 좌우 3번 흔들림, 600ms에 한 번까지
    var c = cells[kind || 'rail'], t = nowMs();
    if (!c || t - c.lastShortMs < BUDGET_SHORT_GAP_MS) { return; }
    c.lastShortMs = t;
    if (c.flashT) { clearTimeout(c.flashT); }
    setScale(c, FLASH_MAX, 100);
    restart(c.fx, 'hud-bshort', BUDGET_SHORT_MS + 50);
    restart(c.ask, 'hud-hop', BUDGET_SHORT_MS + 50);
    c.flashT = setTimeout(function () { c.flashT = 0; setScale(c, c.base, 200); }, BUDGET_SHORT_MS + 100);
  }
  function applyBudget(b) {
    var on = !!b, k, c, remain, max, prev;
    for (k in cells) {
      c = cells[k];
      c.el.style.display = on ? 'block' : 'none';
      if (!on) { continue; }
      remain = Math.max(0, Math.floor(b[k]) || 0); max = Math.max(remain, Math.floor(b[k + 'Max']) || 0);
      prev = c.remain;
      if (remain !== prev || max !== c.max) {
        renderCell(c, remain, max);
        if (prev > remain && remain <= BUDGET_FLASH_MAX_REMAIN) { flash(k); }
      }
    }
  }
  function placeBudget(sz, big, wPx, topRowBottom) {
    var d = big ? BUDGET_CELL.big : BUDGET_CELL.small, y = big ? d.y : topRowBottom + d.yGap, right = wPx - sz.margin, k, c;
    for (k = 0; k < 2; k++) {   // 0 레일(오른쪽), 1 물건
      c = cells[k === 0 ? 'rail' : 'obj'];
      c.el.style.left = (right - d.w - k * (d.w + d.gap)) + 'px'; c.el.style.top = y + 'px';
      c.el.style.width = d.w + 'px'; c.el.style.height = d.h + 'px';
    }
    setCls({ el: layer }, 'hud-bsmall', !big);
    cur.budgetRight = right; cur.budgetY = y;
    if (hintEl) { hintEl.style.left = (right - 44) + 'px'; hintEl.style.top = (y + 46) + 'px'; }
  }
  function hint(kind) {   // 안내 ①: 오른쪽 위 표시를 톡톡 누르는 손가락(2회)
    if (kind !== 'budget' || !layer || !cells.rail || cells.rail.el.style.display === 'none') { return; }
    if (!hintEl) {
      hintEl = mk('div', 'hud-finger'); hintEl.innerHTML = svg('hand'); layer.appendChild(hintEl);
      hintEl.style.left = (cur.budgetRight - 44) + 'px'; hintEl.style.top = (cur.budgetY + 46) + 'px';
    }
    restart(hintEl, 'hud-tap2', HINT_MS);
  }
  function idleShake() {   // 0개 칸이 2초마다 살짝 흔들림. 판을 만지는 동안(busy)과 번쩍임 중에는 쉰다
    var k, c;
    if (st.busy) { return; }
    for (k in cells) { c = cells[k]; if (c.remain === 0 && !c.flashT && c.el.style.display !== 'none') { restart(c.fx, 'hud-bidle', 340); restart(c.ask, 'hud-hop', 340); } }
  }

  // ---- 배치 ----
  function sizeFor(wPx, base, k) {   // 아래 줄 버튼 k개 + 출발이 가로에 들어가게 버튼 한 변을 줄인다(MIN_U 이상, base 이하)
    var ratio = base.go / base.u, u = Math.max(MIN_U, Math.min(base.u, Math.floor((wPx - 2 * base.margin - k * base.gap) / (k + ratio)))), r = u / base.u;
    return { u: u, gap: base.gap, margin: base.margin, go: Math.round(base.go * r), offX: base.offX, offY: base.offY, top: base.top };
  }
  // 위 구획 카드: 첫 줄은 묶음 버튼 둘 사이, 모자라면 아래 줄(전체 폭)로 내려온다. side 1: 왼쪽 묶음, -1: 오른쪽 묶음
  function fanTop(cards, side, wPx, sz, ty, closedX, hideFn) {
    var n = cards.length, step = sz.u + sz.gap, slots = Math.max(1, Math.floor((wPx - 2 * sz.margin + sz.gap) / step)), first = Math.max(1, slots - 2), i, j, q, r, c;
    for (i = 0; i < n; i++) {
      j = side > 0 ? i : n - 1 - i;      // 묶음 버튼에서 몇 번째 카드인가
      if (j < first) { r = 0; c = j + 1; } else { q = j - first; r = 1 + Math.floor(q / slots); c = q % slots; }
      place(cards[i], side > 0 ? sz.margin + c * step : wPx - sz.margin - sz.u - c * step, ty + r * step, sz.u);
      asCard(cards[i], closedX, ty, hideFn(i));
    }
  }
  function workCards() {   // 미션 중에는 보관함, 새 판, 휴지통을 숨긴다
    var out = [], i, c, hide;
    for (i = 0; i < bundles.work.cards.length; i++) {
      c = bundles.work.cards[i]; hide = st.mission && MISSION_HIDDEN[c.name];
      showBtn(c, !hide);
      if (!hide) { out.push(c); }
    }
    return out;
  }
  function viewCards() {   // 손바닥 버튼은 연필 모드가 꺼져 있으면 숨긴다
    var out = [], i, c;
    for (i = 0; i < bundles.view.cards.length; i++) {
      c = bundles.view.cards[i];
      if (c.name === 'hand' && !config.drawMode) { showBtn(c, false); } else { showBtn(c, true); out.push(c); }
    }
    return out;
  }
  function layout(wPx, hPx) {
    var big = wPx >= BIG_MIN_W && hPx >= BIG_MIN_H, k = config.drawMode ? 6 : 5, sz = sizeFor(wPx, big ? SIZES.big : SIZES.small, k);
    var u = sz.u, g = sz.gap, m = sz.margin, i, x, b, bd, cards, barW, by, goY, ty = big ? m : 2 * sz.offY;   // ty: 위쪽 줄 y(작은 배치는 뒤 카드가 안 잘리게 내림)
    cur.big = big; cur.w = wPx; cur.h = hPx; cur.sz = sz;
    bundles.work.active = !big; bundles.view.active = !big;
    if (big && (openKey === 'work' || openKey === 'view')) { openKey = ''; }
    // 위 왼쪽: 작품
    place(btns.workBundle, m, ty, u); showBtn(btns.workBundle, !big);
    cards = workCards();
    if (big) { for (i = 0; i < cards.length; i++) { place(cards[i], m + i * (u + g), ty, u); plain(cards[i]); } }
    else { fanTop(cards, 1, wPx, sz, ty, m, function () { return true; }); }
    // 위 오른쪽: 보기
    place(btns.viewBundle, wPx - m - u, ty, u); showBtn(btns.viewBundle, !big);
    cards = viewCards();
    if (big) { for (i = 0; i < cards.length; i++) { place(cards[i], wPx - m - (cards.length - i) * u - (cards.length - i - 1) * g, ty, u); plain(cards[i]); } }
    else { fanTop(cards, -1, wPx, sz, ty, wPx - m - u - (u + g), function (n) { return n !== 0; }); }   // 기차로 가기는 접혀도 보임
    // 아래 가운데: 만들기(버튼 5~6개 + 출발)
    barW = k * u + sz.go + k * g; by = hPx - m - u; goY = hPx - m - sz.go; x = Math.round((wPx - barW) / 2);
    showBtn(btns.draw, config.drawMode);
    if (config.drawMode) { place(btns.draw, x, by, u); x += u + g; }
    place(btns.railBundle, x, by, u); x += u + g;
    place(btns.erase, x, by, u); x += u + g;
    place(btns.undo, x, by, u); x += u + g;
    place(btns.trainBundle, x, by, u); x += u + g;
    place(btns.dir, x, by, u); x += u + g;
    place(btns.go, x, goY, sz.go);
    setBacks(btns.railBundle, sz); setBacks(btns.trainBundle, sz); setBacks(btns.workBundle, sz); setBacks(btns.viewBundle, sz);
    rowAbove(bundles.rail, sz, wPx); rowAbove(bundles.train, sz, wPx);
    placeBudget(sz, big, wPx, ty + u);
    applyAll();
    return { top: sz.top, bottom: goY, big: big };
  }

  // ---- 상태 반영 ----
  function removeAll(list) { var i; for (i = 0; i < list.length; i++) { list[i].el.parentNode.removeChild(list[i].el); } }
  function bindCard(c, closes) {
    bindPress(c, function () {
      if (c.name === 'piece') { st.piece = c.arg; st.tool = 'piece'; st.hand = false; }
      if (c.name === 'train') { st.train = c.arg; }
      if (c.name === 'speed') { st.speed = st.speed === 'slow' ? 'fast' : 'slow'; }
      if (closes) { openKey = ''; applyAll(); }
      syncView();
      emit(c.name, c.arg);
    });
  }
  function refreshRail() {
    var i, c;
    removeAll(pieceCards); pieceCards = [];
    for (i = 0; i < pieceNames.length; i++) { c = makeBtn('piece', pieceNames[i], pieceNames[i]); bindCard(c, true); pieceCards.push(c); }
    bundles.rail.cards = pieceCards;
  }
  function refreshTrains() {
    var i, c;
    removeAll(trainCards); trainCards = [];
    for (i = 0; i < trainNames.length; i++) { c = makeBtn('train', trainNames[i], trainNames[i]); bindCard(c, true); trainCards.push(c); }
    c = makeBtn('speed', 'speedSlow'); btns.speed = c; bindCard(c, false); trainCards.push(c);   // 속도는 묶음이 닫히지 않는다
    bundles.train.cards = trainCards;
  }

  function syncView() {
    var i, c;
    setCls(btns.draw, 'hud-on', st.tool === 'draw' && !st.hand);
    setCls(btns.erase, 'hud-on', st.tool === 'erase' && !st.hand);
    setCls(btns.hand, 'hud-on', st.hand);
    setIcon(btns.railBundle, st.piece);
    setIcon(btns.trainBundle, st.train);
    setIcon(btns.viewBundle, st.hand ? 'hand' : 'eye');
    setCls(btns.railBundle, 'hud-on', (st.tool === 'piece' && !st.hand) || openKey === 'rail');
    setCls(btns.trainBundle, 'hud-on', openKey === 'train');
    setCls(btns.viewBundle, 'hud-on', st.hand || openKey === 'view');
    setCls(btns.workBundle, 'hud-on', openKey === 'work');
    for (i = 0; i < pieceCards.length; i++) { c = pieceCards[i]; setCls(c, 'hud-on', c.arg === st.piece); }
    for (i = 0; i < trainCards.length; i++) {
      c = trainCards[i];
      if (c.name === 'train') { setCls(c, 'hud-on', c.arg === st.train); } else { setIcon(c, st.speed === 'fast' ? 'speedFast' : 'speedSlow'); }
    }
    setCls(btns.undo, 'hud-dim', !st.canUndo);
    setCls(btns.go, 'hud-run', st.running);
    setIcon(btns.go, st.running ? 'stop' : 'go');
    setCls(btns.dir, 'hud-flip', st.dir < 0);
    setCls(btns.sound, 'hud-off', (st.sound & 1) === 0);
    setCls(btns.bgm, 'hud-off', (st.sound & 2) === 0);
    setCls(btns.gallery, 'hud-warn', !!st.warn);
    setCls(btns.workBundle, 'hud-warn', !!st.warn);
  }

  function setState(obj) {
    var k, changed = false, relayout = false;
    if (!obj || !layer) { return; }
    for (k in obj) {
      if (!Object.prototype.hasOwnProperty.call(obj, k)) { continue; }
      if (k === 'pieces') { if (obj.pieces && obj.pieces.join('|') !== pieceNames.join('|')) { pieceNames = obj.pieces.slice(); refreshRail(); relayout = true; } continue; }
      if (k === 'trains') { if (obj.trains && obj.trains.join('|') !== trainNames.join('|')) { trainNames = obj.trains.slice(); refreshTrains(); relayout = true; } continue; }
      if (k === 'budget') { applyBudget(obj.budget); continue; }
      if (k === 'mission' && !!obj.mission !== !!st.mission) { relayout = true; }
      if (st[k] !== obj[k]) { st[k] = obj[k]; changed = true; }
    }
    if (relayout && cur.w) { layout(cur.w, cur.h); }
    if (changed || relayout) { syncView(); }
  }

  function shake(name, kind) {
    var b = btns[name];
    if (name === 'budget') { budgetShort(kind); return; }
    if (!b) { return; }
    setCls(b, 'hud-shake', false);
    void b.el.offsetWidth;   // 같은 애니메이션을 다시 시작
    setCls(b, 'hud-shake', true);
    setTimeout(function () { setCls(b, 'hud-shake', false); }, SHAKE_MS);
  }

  // 위쪽 구획 버튼. 작은 배치에서는 묶음 카드라서 고르면 모인다(소리, 손바닥은 켜고 끄는 것이라 그대로).
  function wireItem(b) {
    if (b.name === 'clear') { bindHold(b); return; }
    bindPress(b, function () {
      if (b.name === 'hand') { st.hand = !st.hand; }
      if (b.name === 'sound') { st.sound = st.sound ^ 1; }
      if (b.name === 'bgm') { st.sound = st.sound ^ 2; }
      if (!cur.big && b.name !== 'sound' && b.name !== 'bgm' && b.name !== 'hand') { openKey = ''; applyAll(); }
      syncView();
      emit(b.name);
    });
  }

  function init(rootEl, commandFn) {
    var i, item, b;
    onCommand = commandFn;
    layer = mk('div', 'hud');
    rootEl.appendChild(layer);
    btns.workBundle = makeBundleBtn('workBundle', 'book'); bindPress(btns.workBundle, function () { toggleBundle('work'); });
    btns.viewBundle = makeBundleBtn('viewBundle', 'eye'); bindPress(btns.viewBundle, function () { toggleBundle('view'); });
    bundles.work = { btn: btns.workBundle, cards: [], active: false };
    bundles.view = { btn: btns.viewBundle, cards: [], active: false };
    for (i = 0; i < WORK_ITEMS.length; i++) { item = WORK_ITEMS[i]; b = makeBtn(item[0], item[1]); btns[item[0]] = b; bundles.work.cards.push(b); wireItem(b); }
    for (i = 0; i < VIEW_ITEMS.length; i++) { item = VIEW_ITEMS[i]; b = makeBtn(item[0], item[1]); btns[item[0]] = b; bundles.view.cards.push(b); wireItem(b); }
    btns.draw = makeBtn('draw', 'draw'); bindPress(btns.draw, function () { st.tool = 'draw'; st.hand = false; collapse(); syncView(); emit('draw'); });
    btns.railBundle = makeBundleBtn('railBundle', st.piece); bindPress(btns.railBundle, function () { toggleBundle('rail'); });
    btns.erase = makeBtn('erase', 'erase'); bindPress(btns.erase, function () { st.tool = 'erase'; st.hand = false; collapse(); syncView(); emit('erase'); });
    btns.undo = makeBtn('undo', 'undo'); bindPress(btns.undo, function () { collapse(); emit('undo'); });
    btns.trainBundle = makeBundleBtn('trainBundle', st.train); bindPress(btns.trainBundle, function () { toggleBundle('train'); });
    btns.dir = makeBtn('dir', 'dir'); bindPress(btns.dir, function () { st.dir = -st.dir; collapse(); syncView(); emit('dir'); });
    btns.go = makeBtn('go', 'go'); setCls(btns.go, 'hud-go', true); bindPress(btns.go, function () { collapse(); emit('go'); });
    bundles.rail = { btn: btns.railBundle, cards: [], active: true };
    bundles.train = { btn: btns.trainBundle, cards: [], active: true };
    refreshRail(); refreshTrains();
    cells.obj = makeCell('obj', 'objs'); cells.rail = makeCell('rail', 'rails');   // 레일이 나중이라 위에 그려진다
    cells.obj.el.style.display = 'none'; cells.rail.el.style.display = 'none';
    setInterval(idleShake, BUDGET_IDLE_SHAKE_MS);
    // 버튼 밖(판)을 누르면 모인다
    document.addEventListener('pointerdown', function (e) { if (openKey !== '' && !layer.contains(e.target)) { collapse(); } }, true);
    layout(rootEl.clientWidth || window.innerWidth, rootEl.clientHeight || window.innerHeight);
    syncView();
  }

  return { config: config, init: init, setState: setState, shake: shake, hint: hint, flash: flash, full: full, collapse: collapse, layout: layout, defaultPieces: function () { return DEFAULT_PIECES.slice(); } };
}());
