/* hud.js - M1(v9) 원-도크(One-Dock) HMI (CSS Grid/Flex, 4프로필, 안전마진).
   전역 이름: TrainHud
   공개 함수
     init(rootEl, onCommand)  rootEl 안에 원-도크 버튼 층을 만든다. onCommand(name, arg)는 버튼이 눌릴 때 부른다.
     setState(obj)            바뀐 값만 반영. 키: tool('draw'|'piece'|'erase'), piece, train, running(bool),
                              canUndo(bool), canRedo(bool), canErase(bool), dir(1|-1), speed('slow'|'fast'),
                              sound(비트 1 효과음, 2 배경음), hand(bool), following(bool), warn(bool),
                              mission(bool), missionId(번호), missionAge(6|8),
                              budget({rail,obj,railMax,objMax}|null), busy(bool), pieces([]), trains([])
     shake(name, kind)        명령 이름의 버튼을 흔들어 "지금은 못 한다"를 알린다.
     hint('budget')           보급 버튼 위를 톡톡 누르는 손가락 그림을 2회 보인다.
     flash(kind) / full(kind) kind 'rail'|'obj'. 번쩍임 / 가득 흔들림.
     defaultPieces()          기본 조각 이름 목록(복사본).
     collapse()               펼친 팝오버를 모두 닫는다.
     detectProfile(vw, vh)    4프로필('phone-landscape'|'phone-portrait'|'tablet-landscape'|'tablet-portrait') 판별.
     layout(wPx, hPx)         프로필과 와이드폰 마진을 동기화하고 { top, bottom, big, profile, bezelX, bezelBottom, edgeX, edgeY } 반환.
     config.drawMode          연필/손바닥 모드 여부(?draw=1 시험용).
   의존 모듈: 없음(css/hud.css, css/style.css). ES5 문법. */
var TrainHud = (function () {
  'use strict';

  // ---- 기준값 ----
  var DRAW_MODE_ENABLED = false;
  var config = { drawMode: DRAW_MODE_ENABLED || /[?&]draw=1(&|$)/.test((window.location && window.location.search) || '') };
  var PRESS_MAX_MS = 600;
  var HOLD_CLEAR_MS = 600;
  var CAM_HOLD_MS = 350;
  var SLOP_PX = 12;
  var SHAKE_MS = 280;
  var BUDGET_SCALE = [1.28, 1.24, 1.20, 1.16, 1.12, 1.08];
  var BUDGET_FLASH_MAX_REMAIN = 5;
  var FLASH_ADD = 0.08, FLASH_MAX = 1.35, FLASH_UP_MS = 150, FLASH_DOWN_MS = 250, FLASH_TOTAL_MS = 400;
  var BUDGET_SHORT_MS = 300, BUDGET_SHORT_GAP_MS = 600, BUDGET_FULL_MS = 250, HINT_MS = 3400;
  var DEFAULT_PIECES = ['smart', 'straight', 'curve', 'cross', 'station', 'tunnel', 'mu'];
  var DEFAULT_TRAINS = ['steam', 'diesel', 'fast'];
  var RAIL_GROUP = { smart: 1, straight: 1, curve: 1 };
  var SPECIAL_GROUP = { cross: 1, mu: 1, tunnel: 1 };
  var DECO_GROUP = { station: 1 };
  var PROFILE_META = {
    'phone-portrait':   { bezelX: 10, bezelBottom: 16, edgeX: 8,  edgeY: 8 },
    'phone-landscape':  { bezelX: 12, bezelBottom: 6,  edgeX: 8,  edgeY: 8 },
    'tablet-portrait':  { bezelX: 28, bezelBottom: 18, edgeX: 30, edgeY: 20 },
    'tablet-landscape': { bezelX: 30, bezelBottom: 16, edgeX: 30, edgeY: 20 }
  };
  var WIDE_PHONE_MIN_W = 740, WIDE_PHONE_BEZEL_X = 44;
  var BIG_MIN_W = 900, BIG_MIN_H = 500;
  var SAFE_TOP_MIN = 8, TOP_BAR_H = 44;

  // ---- SVG 아이콘 (48x48) ----
  function trk(d) {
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
    clear: '<path d="M13 17h22l-2 23H15z" fill="#607d8b"/><path d="M12 15h22l-2 23H14z" fill="#b0bec5" stroke="#455a64" stroke-width="2.5" stroke-linejoin="round"/><path d="M9 15h28M19 15v-4h10v4" fill="none" stroke="#455a64" stroke-width="3" stroke-linecap="round"/><path d="M19 20v13M26 20v13" stroke="#eceff1" stroke-width="3" stroke-linecap="round"/>',
    sound: '<path d="M7 19h8l10-8v26l-10-8H7z" fill="#546e7a"/><path d="M6 18h8l10-8v26l-10-8H6z" fill="#42a5f5" stroke="#1565c0" stroke-width="2" stroke-linejoin="round"/><path d="M30 17c3 4 3 10 0 14M35 12c6 7 6 17 0 24" fill="none" stroke="#1565c0" stroke-width="3.5" stroke-linecap="round"/>',
    bgm: '<path d="M19 10l20-4v26" fill="none" stroke="#6a1b9a" stroke-width="4" stroke-linejoin="round"/><path d="M19 10v26" stroke="#6a1b9a" stroke-width="4"/><ellipse cx="14" cy="37" rx="7" ry="5.5" fill="#6a1b9a"/><ellipse cx="34" cy="33" rx="7" ry="5.5" fill="#6a1b9a"/><ellipse cx="13" cy="36" rx="6" ry="4.5" fill="#ba68c8"/><ellipse cx="33" cy="32" rx="6" ry="4.5" fill="#ba68c8"/>',
    goTrain: '<path d="M4 15V4h11M44 15V4H33M4 33v11h11M44 33v11H33" fill="none" stroke="#546e7a" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round"/><rect x="12" y="17" width="24" height="15" rx="3" fill="#b71c1c"/><rect x="11" y="16" width="24" height="15" rx="3" fill="#ef5350"/><rect x="15" y="12" width="10" height="5" fill="#455a64"/><circle cx="17" cy="33" r="3.5" fill="#37474f"/><circle cx="30" cy="33" r="3.5" fill="#37474f"/>',
    goStation: '<path d="M4 15V4h11M44 15V4H33M4 33v11h11M44 33v11H33" fill="none" stroke="#546e7a" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round"/><rect x="12" y="20" width="24" height="14" fill="#ffe0a3"/><path d="M9 21l15-10 15 10z" fill="#e53935"/><path d="M9 21l15-10 5 3.5-14 9.5z" fill="#ff8a80"/><rect x="21" y="26" width="6" height="8" fill="#8d6e4a"/>',
    viewAll: '<path d="M6 17V6h11M42 17V6H31M6 31v11h11M42 31v11H31" fill="none" stroke="#546e7a" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/><rect x="14" y="15" width="20" height="18" rx="3" fill="#7cc36b" stroke="#2e7d32" stroke-width="2.5"/><path d="M17 28l5-6 4 4 3-3 4 5z" fill="#c8e6a0"/>',
    hand: '<path d="M14 24V12a3 3 0 016 0v9M20 21V8a3 3 0 016 0v13M26 21V10a3 3 0 016 0v14M32 24v-8a3 3 0 016 0v14c0 8-5 14-13 14-6 0-10-3-13-8l-6-9a3 3 0 015-3l4 5" fill="#ffcc99" stroke="#a1662f" stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round"/>',
    draw: '<path d="M5 36C14 36 14 16 24 16S34 36 43 36" fill="none" stroke="#6d4c2f" stroke-width="10" stroke-linecap="round"/><path d="M5 36C14 36 14 16 24 16S34 36 43 36" fill="none" stroke="#cfd8dc" stroke-width="3" stroke-linecap="round"/><path d="M33 4l10 10-14 14-11 2 2-11z" fill="#ffd740" stroke="#455a64" stroke-width="2.5" stroke-linejoin="round"/><path d="M33 8l5 5" stroke="#fff6c4" stroke-width="2.5"/>',
    erase: '<path d="M8 32L26 11l14 12-14 17H14z" fill="#ad1457"/><path d="M7 30L25 9l14 12-14 17H13z" fill="#f48fb1" stroke="#ad1457" stroke-width="2.5" stroke-linejoin="round"/><path d="M18 16l15 13" stroke="#ad1457" stroke-width="2.5"/><rect x="11" y="41" width="28" height="4" rx="2" fill="#90a4ae"/>',
    undo: '<path d="M16 8L7 17l9 9" fill="none" stroke="#0d47a1" stroke-width="7" stroke-linecap="round" stroke-linejoin="round"/><path d="M8 17h20a10 10 0 010 20h-8" fill="none" stroke="#0d47a1" stroke-width="7" stroke-linecap="round"/><path d="M16 8L7 17l9 9" fill="none" stroke="#42a5f5" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/><path d="M8 17h20a10 10 0 010 20h-8" fill="none" stroke="#42a5f5" stroke-width="4" stroke-linecap="round"/>',
    redo: '<path d="M32 8l9 9-9 9" fill="none" stroke="#0d47a1" stroke-width="7" stroke-linecap="round" stroke-linejoin="round"/><path d="M40 17H20a10 10 0 000 20h8" fill="none" stroke="#0d47a1" stroke-width="7" stroke-linecap="round"/><path d="M32 8l9 9-9 9" fill="none" stroke="#42a5f5" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/><path d="M40 17H20a10 10 0 000 20h8" fill="none" stroke="#42a5f5" stroke-width="4" stroke-linecap="round"/>',
    dir: '<path d="M4 24h32M28 12l14 12-14 12z" fill="#e65100" stroke="#e65100" stroke-width="3" stroke-linejoin="round"/><path d="M4 22h30M27 13l12 11" fill="none" stroke="#ffcc80" stroke-width="2.5" stroke-linecap="round"/>',
    go: '<circle cx="25" cy="26" r="21" fill="#1b5e20"/><circle cx="24" cy="24" r="21" fill="#43a047"/><path d="M5 20A20 20 0 0129 4" fill="none" stroke="#a5d6a7" stroke-width="3" stroke-linecap="round"/><path d="M19 12l17 12-17 12z" fill="#fff"/>',
    stop: '<circle cx="25" cy="26" r="21" fill="#7f0000"/><circle cx="24" cy="24" r="21" fill="#e53935"/><path d="M5 20A20 20 0 0129 4" fill="none" stroke="#ff8a80" stroke-width="3" stroke-linecap="round"/><rect x="14" y="14" width="20" height="20" rx="3" fill="#fff"/>',
    speedSlow: '<ellipse cx="22" cy="28" rx="16" ry="12" fill="#2e7d32"/><ellipse cx="21" cy="26" rx="16" ry="12" fill="#66bb6a" stroke="#2e7d32" stroke-width="2.5"/><path d="M13 24l5-4 5 4-3 5h-6zM24 24l5-4 4 4M19 29l-5 5M29 29l3 4" fill="none" stroke="#2e7d32" stroke-width="2"/><circle cx="41" cy="25" r="5" fill="#9ccc65" stroke="#2e7d32" stroke-width="2"/><circle cx="43" cy="24" r="1.2" fill="#000"/><rect x="10" y="36" width="6" height="7" rx="2" fill="#9ccc65"/><rect x="27" y="36" width="6" height="7" rx="2" fill="#9ccc65"/>',
    speedFast: '<ellipse cx="22" cy="31" rx="14" ry="9" fill="#a1887f"/><ellipse cx="21" cy="30" rx="14" ry="9" fill="#efebe9" stroke="#8d6e63" stroke-width="2.5"/><path d="M30 24l7-18a3 3 0 015 2l-3 17M34 25l10-12a3 3 0 014 3l-8 13" fill="#efebe9" stroke="#8d6e63" stroke-width="2.5" stroke-linejoin="round"/><circle cx="35" cy="31" r="1.6" fill="#000"/><circle cx="8" cy="30" r="3.5" fill="#fff" stroke="#8d6e63" stroke-width="2"/><path d="M2 20h6M0 26h5" stroke="#90a4ae" stroke-width="2.5" stroke-linecap="round"/>',
    horn: '<path d="M6 25c0-3 3-5 6-5h11l14-9v26l-14-9H12c-3 0-6-2-6-5z" fill="#ffb300" stroke="#8d5200" stroke-width="2.5" stroke-linejoin="round"/><path d="M39 16c4 4 4 12 0 16M43 12c5 6 5 18 0 24" fill="none" stroke="#e65100" stroke-width="3" stroke-linecap="round"/><circle cx="11" cy="24" r="2.5" fill="#fff8e1"/>',
    follow: '<circle cx="22" cy="24" r="14" fill="#e3f2fd" stroke="#1565c0" stroke-width="3"/><circle cx="22" cy="24" r="5" fill="#1e88e5"/><path d="M22 4v6M22 38v6M2 24h6M36 24h6" stroke="#1565c0" stroke-width="3.5" stroke-linecap="round"/><rect x="15" y="19" width="14" height="9" rx="2" fill="#e53935"/><circle cx="18" cy="29" r="2" fill="#263238"/><circle cx="26" cy="29" r="2" fill="#263238"/>',
    steam: '<rect x="4" y="21" width="36" height="14" rx="3" fill="#212121"/><rect x="3" y="20" width="26" height="14" rx="3" fill="#455a64"/><rect x="29" y="12" width="12" height="22" rx="2" fill="#e53935"/><rect x="31" y="15" width="7" height="7" fill="#bbdefb"/><rect x="7" y="11" width="7" height="10" fill="#37474f"/><path d="M4 11h13l-2-3H6z" fill="#37474f"/><circle cx="12" cy="37" r="5.5" fill="#b71c1c" stroke="#212121" stroke-width="2"/><circle cx="31" cy="37" r="5.5" fill="#b71c1c" stroke="#212121" stroke-width="2"/><path d="M5 5c3-3 5 0 3 2" fill="none" stroke="#b0bec5" stroke-width="3" stroke-linecap="round"/>',
    diesel: '<rect x="4" y="17" width="40" height="19" rx="4" fill="#0d47a1"/><rect x="3" y="15" width="40" height="19" rx="4" fill="#1e88e5"/><rect x="7" y="19" width="8" height="8" rx="1" fill="#e3f2fd"/><rect x="18" y="19" width="8" height="8" rx="1" fill="#e3f2fd"/><rect x="29" y="19" width="10" height="10" rx="1" fill="#fff59d"/><rect x="3" y="29" width="40" height="3" fill="#ffca28"/><circle cx="12" cy="37" r="4.5" fill="#37474f"/><circle cx="34" cy="37" r="4.5" fill="#37474f"/>',
    fast: '<path d="M3 34V24C3 16 10 12 22 12h14c6 0 10 10 11 22z" fill="#9e9e9e"/><path d="M2 33V23C2 15 9 11 21 11h14c6 0 10 10 11 22z" fill="#fafafa" stroke="#9e9e9e" stroke-width="2" stroke-linejoin="round"/><path d="M33 13c5 0 8 7 9 14H29V13z" fill="#455a64"/><rect x="2" y="27" width="44" height="4" fill="#e53935"/><circle cx="13" cy="36" r="4" fill="#37474f"/><circle cx="35" cy="36" r="4" fill="#37474f"/>',
    smart: tile(trk('M3 31H21A14 14 0 0 0 35 17V3') + '<path d="M14 7l2 5 5 2-5 2-2 5-2-5-5-2 5-2z" fill="#ffd54f" stroke="#b8741a" stroke-width="1.5" stroke-linejoin="round"/>'),
    straight: tile(trk(ST)),
    curve: tile(trk('M3 24A21 21 0 0 1 24 45')),
    cross: tile(trk(ST) + trk('M24 3V45')),
    station: tile(trk(ST) + '<rect x="12" y="6" width="24" height="11" fill="#ffe0a3" stroke="#8d6e4a" stroke-width="1.5"/><path d="M9 7l15-5 15 5z" fill="#e53935"/>'),
    tunnel: tile(trk(ST) + '<path d="M8 33V20a16 14 0 0132 0v13z" fill="#78909c" stroke="#455a64" stroke-width="2"/><path d="M16 33V22a8 8 0 0116 0v11z" fill="#263238"/>'),
    objs: '<rect x="2" y="23" width="25" height="20" rx="2" fill="#ffe0a3" stroke="#8d6e4a" stroke-width="2"/><path d="M0 25L14.5 6 29 25z" fill="#d32f2f" stroke="#8e1b1b" stroke-width="2" stroke-linejoin="round"/><path d="M5 23L14 11 17 15z" fill="#ff8a80"/><rect x="11" y="31" width="7" height="12" fill="#8d6e4a"/><rect x="4" y="28" width="5" height="5" fill="#bbdefb"/><rect x="20" y="28" width="5" height="5" fill="#bbdefb"/><path d="M30 43V30a8.5 8.5 0 0117 0v13z" fill="#78909c" stroke="#37474f" stroke-width="2"/><path d="M34 43V31a4.5 4.5 0 019 0v12z" fill="#263238"/>',
    rails: trk('M2 36H24') + trk('M24 36A17 17 0 0 0 41 19'),
    music: tile(trk(ST) + '<path d="M20 20V7l12-3v12" fill="none" stroke="#6a1b9a" stroke-width="3"/><ellipse cx="17" cy="21" rx="4.5" ry="3.5" fill="#8e24aa"/><ellipse cx="29" cy="17" rx="4.5" ry="3.5" fill="#8e24aa"/>'),
    free: '<path d="M8 32c6-12 26-12 32 0" fill="none" stroke="#558b2f" stroke-width="5" stroke-linecap="round"/><circle cx="24" cy="18" r="10" fill="#8bc34a" stroke="#33691e" stroke-width="2.5"/><path d="M19 18l4 4 7-7" fill="none" stroke="#fff" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>',
    school: '<path d="M24 6l5 11 12 2-9 8 2 12-10-6-10 6 2-12-9-8 12-2z" fill="#fdd835" stroke="#b8741a" stroke-width="2.5" stroke-linejoin="round"/>'
  };
  ICONS.mu = ICONS.music;
  function svg(key) { return '<svg viewBox="0 0 48 48">' + (ICONS[key] || ICONS.straight) + '</svg>'; }

  // ---- 상태 ----
  var root = null, layer = null, onCommand = null;
  var topEl = null, topLEl = null, topREl = null, botEl = null, supplyEl = null;
  var buildDock = null, buildRow1 = null, buildRow2 = null, driveDock = null, driveRow1 = null, driveRow2 = null;
  var workPop = null, camPop = null, railPop = null, specialPop = null, decoPop = null, trainSep = null;
  var st = {
    tool: config.drawMode ? 'draw' : 'piece', piece: 'smart', train: 'steam',
    running: false, canUndo: false, canRedo: false, canErase: true, railWarn: false,
    dir: 1, speed: 'slow', sound: 3, hand: false, following: false, warn: false,
    mission: false, missionId: 0, missionAge: 0, busy: false
  };
  var lastRailPiece = 'smart', lastSpecialPiece = 'cross', lastDecoPiece = 'station';
  var pieceNames = DEFAULT_PIECES.slice(), trainNames = DEFAULT_TRAINS.slice();
  var railCards = [], specialCards = [], decoCards = [], trainCards = [];
  var btns = {}, pops = {}, cells = {}, hintEl = null;
  var openKey = '', modeIcoKey = '', modeTxtVal = '';
  var lastTapMs = 0;

  function nowMs() { return (window.performance && performance.now) ? performance.now() : Date.now(); }
  function mk(tag, cls, parent) { var e = document.createElement(tag); if (cls) { e.className = cls; } if (parent) { parent.appendChild(e); } return e; }
  function emit(name, arg) { if (onCommand) { onCommand(name, arg); } }
  function setCls(elOrBtn, cls, on) {
    var el = elOrBtn.el || elOrBtn;
    if (!el) { return; }
    var has = el.classList.contains(cls);
    if (has !== !!on) { if (on) { el.classList.add(cls); } else { el.classList.remove(cls); } }
  }

  // ---- 프로필 판별 ----
  function detectProfile(vw, vh) {
    if (vw > vh && vh <= 540) { return 'phone-landscape'; }
    if (vw <= 600 && vh >= vw) { return 'phone-portrait'; }
    if (vw > vh && vh > 540) { return 'tablet-landscape'; }
    return 'tablet-portrait';
  }

  // ---- 버튼 생성 및 입력 ----
  function makeBtn(name, iconKey, arg, parent, extraCls) {
    var b = { name: name, arg: arg, el: mk('div', 'hud-b' + (extraCls ? ' ' + extraCls : ''), parent), face: null, icon: null, iconKey: '' };
    b.face = mk('div', 'hud-face', b.el);
    b.icon = mk('div', 'hud-icon', b.face);
    b.el.setAttribute('role', 'button');
    b.el.setAttribute('aria-label', name + (arg ? ' ' + arg : ''));
    setIcon(b, iconKey);
    return b;
  }
  function setIcon(b, key) { if (b && b.icon && b.iconKey !== key) { b.iconKey = key; b.icon.innerHTML = svg(key); } }
  function addPopDot(b) { b.dot = mk('span', 'hud-pop-dot', b.el); }

  function inSlop(el, x, y) {
    var r = el.getBoundingClientRect();
    return x >= r.left - SLOP_PX && x <= r.right + SLOP_PX && y >= r.top - SLOP_PX && y <= r.bottom + SLOP_PX;
  }

  function bindPress(b, action, downFn, upFn) {
    var downs = {}, e0 = b.el;
    e0.addEventListener('pointerdown', function (e) {
      var t = nowMs(), k;
      if (e.pointerType === 'mouse' && e.button !== 0) { return; }
      e.preventDefault();
      e.stopPropagation();
      if (e0.setPointerCapture && e.pointerId !== undefined) {
        try { e0.setPointerCapture(e.pointerId); } catch (err) {}
      }
      for (k in downs) { if (t - downs[k] > PRESS_MAX_MS * 4) { delete downs[k]; } }
      downs[e.pointerId] = t; lastTapMs = t;
      setCls(b, 'hud-down', true);
      if (downFn) { downFn(); }
    });
    function up(e, cancel) {
      var t0 = downs[e.pointerId], t = nowMs();
      if (t0 === undefined) { return; }
      delete downs[e.pointerId];
      if (e0.releasePointerCapture && e0.hasPointerCapture && e.pointerId !== undefined) {
        try { if (e0.hasPointerCapture(e.pointerId)) { e0.releasePointerCapture(e.pointerId); } } catch (err) {}
      }
      setCls(b, 'hud-down', false);
      lastTapMs = t;
      var skipTap = upFn ? upFn(cancel, t - t0) : false;
      if (cancel || skipTap || t - t0 > PRESS_MAX_MS) { return; }
      if (!inSlop(e0, e.clientX, e.clientY)) { return; }
      e.preventDefault();
      action();
    }
    e0.addEventListener('pointermove', function (e) {
      if (downs[e.pointerId] === undefined) { return; }
      if (!inSlop(e0, e.clientX, e.clientY)) { up(e, true); }
    });
    e0.addEventListener('pointerup', function (e) { up(e, false); });
    e0.addEventListener('pointercancel', function (e) { up(e, true); });
    e0.addEventListener('lostpointercapture', function (e) { up(e, true); });
    e0.addEventListener('click', function () { if (nowMs() - lastTapMs > 800) { action(); } });
  }

  function bindHold(b, holdMs, onHold, onShort, withRing) {
    var timer = 0, fired = false;
    if (withRing) {
      var ring = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      ring.setAttribute('viewBox', '0 0 48 48'); ring.setAttribute('class', 'hud-ring');
      ring.innerHTML = '<circle cx="24" cy="24" r="21" transform="rotate(-90 24 24)"/>';
      b.el.appendChild(ring);
    }
    bindPress(b, function () {},
      function () {
        fired = false;
        if (withRing) { setCls(b, 'hud-holding', true); }
        timer = setTimeout(function () {
          timer = 0; fired = true;
          if (withRing) { setCls(b, 'hud-holding', false); }
          onHold();
        }, holdMs);
      },
      function (cancel) {
        if (withRing) { setCls(b, 'hud-holding', false); }
        if (timer) {
          clearTimeout(timer); timer = 0;
          if (!cancel && !fired && onShort) { onShort(); }
        }
        return true;
      });
  }

  // ---- 팝오버 열기/닫기 ----
  function syncPops() {
    var k;
    for (k in pops) {
      if (Object.prototype.hasOwnProperty.call(pops, k)) {
        setCls(pops[k], 'hud-pop-closed', openKey !== k);
      }
    }
  }
  function togglePop(key) { openKey = (openKey === key) ? '' : key; syncPops(); syncView(); }
  function collapse() { if (openKey !== '') { openKey = ''; syncPops(); syncView(); } }

  // ---- 보급 필 (레일 / 물건) ----
  function budgetBase(remain) { return remain >= 6 ? 1 : BUDGET_SCALE[Math.max(0, remain)]; }
  function setScale(c, scale, ms) {
    var t = 'scale(' + scale + ')', tr = ms + 'ms ease-out';
    c.body.style.webkitTransition = '-webkit-transform ' + tr; c.body.style.transition = 'transform ' + tr;
    c.body.style.webkitTransform = t; c.body.style.transform = t;
  }
  function restart(el, cls, ms) {
    if (el.hudT) { clearTimeout(el.hudT); }
    el.classList.remove(cls); void el.offsetWidth; el.classList.add(cls);
    el.hudT = setTimeout(function () { el.classList.remove(cls); el.hudT = 0; }, ms);
  }
  function makeCell(kind, iconKey) {
    var c = {
      kind: kind, name: 'quiz', arg: kind,
      el: mk('div', 'hud-b hud-cell hud-c-' + kind, supplyEl),
      body: null, fx: null, glow: null, icon: null, num: null, star: null, ask: null,
      base: 1, remain: -1, max: 0, flashT: 0, lastShortMs: -9999
    };
    c.body = mk('div', 'hud-cbody', c.el);
    c.fx = mk('div', 'hud-cfx', c.body);
    c.glow = mk('div', 'hud-cglow', c.fx);
    c.icon = mk('div', 'hud-cicon', c.fx);
    c.ask = mk('div', 'hud-cask', c.fx);
    c.num = mk('div', 'hud-cnum', c.fx);
    c.star = mk('div', 'hud-cstar', c.fx);
    c.el.setAttribute('role', 'button'); c.el.setAttribute('aria-label', 'quiz ' + kind);
    c.icon.innerHTML = svg(iconKey); c.star.innerHTML = '&#9733;'; c.ask.innerHTML = '?';
    bindPress(c, function () {
      collapse();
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
  function budgetShort(kind) {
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
    setCls(supplyEl, 'hud-gone', !on);
    if (!on) { return; }
    for (k in cells) {
      if (!Object.prototype.hasOwnProperty.call(cells, k)) { continue; }
      c = cells[k];
      remain = Math.max(0, Math.floor(b[k]) || 0); max = Math.max(remain, Math.floor(b[k + 'Max']) || 0);
      prev = c.remain;
      if (remain !== prev || max !== c.max) {
        renderCell(c, remain, max);
        if (prev > remain && remain <= BUDGET_FLASH_MAX_REMAIN) { flash(k); }
      }
    }
  }
  function hint(kind) {
    if (kind !== 'budget' || !supplyEl || supplyEl.classList.contains('hud-gone')) { return; }
    if (!hintEl) { hintEl = mk('div', 'hud-finger', supplyEl); hintEl.innerHTML = svg('hand'); }
    restart(hintEl, 'hud-tap2', HINT_MS);
  }

  // ---- 동적 조각/기차 카드 갱신 ----
  function clearList(list) {
    var i;
    for (i = 0; i < list.length; i++) {
      if (list[i].el.parentNode) { list[i].el.parentNode.removeChild(list[i].el); }
    }
    list.length = 0;
  }
  function pickPiece(name) {
    st.piece = name; st.tool = 'piece'; st.hand = false;
    if (RAIL_GROUP[name]) { lastRailPiece = name; }
    else if (SPECIAL_GROUP[name]) { lastSpecialPiece = name; }
    else if (DECO_GROUP[name]) { lastDecoPiece = name; }
    openKey = ''; syncPops(); syncView();
    emit('piece', name);
  }
  function hasCard(list, name) {
    var i;
    for (i = 0; i < list.length; i++) { if (list[i].arg === name) { return true; } }
    return false;
  }
  function refreshPieces() {
    var i, name, b, hasRail = false, hasSmart = false;
    clearList(railCards); clearList(specialCards); clearList(decoCards);
    for (i = 0; i < pieceNames.length; i++) {
      name = pieceNames[i];
      if (name === 'smart') { hasSmart = true; }
      if (name === 'straight' || name === 'curve') { hasRail = true; }
    }
    if (hasRail && !hasSmart) {
      b = makeBtn('piece', 'smart', 'smart', railPop);
      bindPress(b, function () { pickPiece('smart'); });
      railCards.push(b);
    }
    for (i = 0; i < pieceNames.length; i++) {
      name = pieceNames[i];
      if (RAIL_GROUP[name]) {
        b = makeBtn('piece', name, name, railPop);
        (function (n) { bindPress(b, function () { pickPiece(n); }); }(name));
        railCards.push(b);
      } else if (SPECIAL_GROUP[name]) {
        b = makeBtn('piece', name, name, specialPop);
        (function (n) { bindPress(b, function () { pickPiece(n); }); }(name));
        specialCards.push(b);
      } else if (DECO_GROUP[name]) {
        b = makeBtn('piece', name, name, decoPop);
        (function (n) { bindPress(b, function () { pickPiece(n); }); }(name));
        decoCards.push(b);
      }
    }
    if (!RAIL_GROUP[lastRailPiece] || !hasCard(railCards, lastRailPiece)) { lastRailPiece = railCards.length ? railCards[0].arg : 'smart'; }
    if (!SPECIAL_GROUP[lastSpecialPiece] || !hasCard(specialCards, lastSpecialPiece)) { lastSpecialPiece = specialCards.length ? specialCards[0].arg : 'cross'; }
    if (!DECO_GROUP[lastDecoPiece] || !hasCard(decoCards, lastDecoPiece)) { lastDecoPiece = decoCards.length ? decoCards[0].arg : 'station'; }
  }
  function refreshTrains() {
    var i, name, b;
    clearList(trainCards);
    for (i = 0; i < trainNames.length; i++) {
      name = trainNames[i];
      b = makeBtn('train', name, name, workPop);
      (function (n) {
        bindPress(b, function () {
          st.train = n; openKey = ''; syncPops(); syncView(); emit('train', n);
        });
      }(name));
      trainCards.push(b);
    }
  }

  // ---- 상태 -> DOM 동기화 ----
  function syncGroupBtn(btn, cards, fallbackKey, groupMap) {
    var has = cards.length > 0;
    setCls(btn, 'hud-gone', !has);
    if (!has) { return false; }
    var active = st.tool === 'piece' && !st.hand && !!groupMap[st.piece];
    setIcon(btn, active ? st.piece : fallbackKey);
    setCls(btn, 'hud-on', active || openKey === btn.popKey);
    if (btn.dot) { btn.dot.style.display = cards.length > 1 ? '' : 'none'; }
    return true;
  }

  function syncView() {
    var i, c, anyRow1 = false, isMis = !!st.mission;
    layer.setAttribute('data-mode', st.running ? 'drive' : 'build');
    setCls(layer, 'hud-busy', !!st.busy);
    setCls(buildDock, 'hud-dock-hidden', !!st.running);
    setCls(driveDock, 'hud-dock-hidden', !st.running);

    // 상단 좌: 메뉴 팝오버 & 모드 칩
    setCls(btns.workBtn, 'hud-on', openKey === 'work');
    setCls(btns.workBtn, 'hud-warn', !!st.warn);
    setCls(btns.gallery, 'hud-warn', !!st.warn);
    setCls(btns.gallery, 'hud-gone', isMis);
    setCls(btns['new'], 'hud-gone', isMis);
    setCls(btns.clear, 'hud-gone', isMis);
    setCls(trainSep, 'hud-gone', isMis || trainCards.length <= 1);
    for (i = 0; i < trainCards.length; i++) {
      c = trainCards[i];
      setCls(c, 'hud-gone', isMis || trainCards.length <= 1);
      setCls(c, 'hud-on', c.arg === st.train);
    }
    setCls(btns.modeChip, 'hud-mode-mission', isMis);
    var nextIco = isMis ? 'school' : 'free';
    var num = st.missionId > 100 ? (st.missionId - 100) : st.missionId;
    var nextTxt = isMis ? ((st.missionAge || 6) + '-' + (num || 1)) : '자유';
    if (modeIcoKey !== nextIco) { modeIcoKey = nextIco; btns.modeIco.innerHTML = svg(nextIco); }
    if (modeTxtVal !== nextTxt) { modeTxtVal = nextTxt; btns.modeTxt.textContent = nextTxt; }

    // 상단 우: 카메라 / BGM / 효과음
    setCls(btns.camBtn, 'hud-on', openKey === 'cam' || st.hand);
    setIcon(btns.camBtn, st.hand ? 'hand' : 'viewAll');
    setCls(btns.hand, 'hud-gone', !config.drawMode);
    setCls(btns.hand, 'hud-on', !!st.hand);
    setCls(btns.bgm, 'hud-off', (st.sound & 2) === 0);
    setCls(btns.sound, 'hud-off', (st.sound & 1) === 0);
    setCls(cells.rail, 'hud-rail-warn', !!st.railWarn);

    // 만들기 도크
    setCls(btns.draw, 'hud-gone', !config.drawMode);
    setCls(btns.draw, 'hud-on', st.tool === 'draw' && !st.hand);
    if (config.drawMode) { anyRow1 = true; }
    if (syncGroupBtn(btns.railBtn, railCards, lastRailPiece, RAIL_GROUP)) { anyRow1 = true; }
    if (syncGroupBtn(btns.specialBtn, specialCards, lastSpecialPiece, SPECIAL_GROUP)) { anyRow1 = true; }
    if (syncGroupBtn(btns.decoBtn, decoCards, lastDecoPiece, DECO_GROUP)) { anyRow1 = true; }
    setCls(btns.erase, 'hud-gone', !st.canErase);
    setCls(btns.erase, 'hud-on', st.tool === 'erase' && !st.hand);
    if (st.canErase) { anyRow1 = true; }
    setCls(buildRow1, 'hud-row-empty', !anyRow1);

    for (i = 0; i < railCards.length; i++) { setCls(railCards[i], 'hud-on', st.piece === railCards[i].arg && st.tool === 'piece'); }
    for (i = 0; i < specialCards.length; i++) { setCls(specialCards[i], 'hud-on', st.piece === specialCards[i].arg && st.tool === 'piece'); }
    for (i = 0; i < decoCards.length; i++) { setCls(decoCards[i], 'hud-on', st.piece === decoCards[i].arg && st.tool === 'piece'); }

    setCls(btns.undo, 'hud-dim', !st.canUndo);
    setCls(btns.redo, 'hud-dim', !st.canRedo);

    // 운전대 도크
    setCls(btns.dir, 'hud-flip', st.dir < 0);
    setIcon(btns.speed, st.speed === 'fast' ? 'speedFast' : 'speedSlow');
    setCls(btns.follow, 'hud-follow-on', !!st.following);
  }

  function setState(obj) {
    var k, changed = false, piecesChanged = false, trainsChanged = false;
    if (!obj || !layer) { return; }
    for (k in obj) {
      if (!Object.prototype.hasOwnProperty.call(obj, k)) { continue; }
      if (k === 'pieces') {
        if (obj.pieces && obj.pieces.join('|') !== pieceNames.join('|')) { pieceNames = obj.pieces.slice(); piecesChanged = true; }
        continue;
      }
      if (k === 'trains') {
        if (obj.trains && obj.trains.join('|') !== trainNames.join('|')) { trainNames = obj.trains.slice(); trainsChanged = true; }
        continue;
      }
      if (k === 'budget') { applyBudget(obj.budget); continue; }
      if (st[k] !== obj[k]) { st[k] = obj[k]; changed = true; }
    }
    if (piecesChanged) { refreshPieces(); }
    if (trainsChanged) { refreshTrains(); }
    if (changed || piecesChanged || trainsChanged) { syncView(); }
  }

  function shake(name, kind) {
    if (name === 'budget') { budgetShort(kind); return; }
    var b = btns[name];
    if (name === 'go') { b = st.running ? btns.stop : btns.go; }
    else if (name === 'viewAll' || name === 'goTrain' || name === 'goStation') { b = (openKey === 'cam' && btns[name]) ? btns[name] : btns.camBtn; }
    else if (name === 'clear' && openKey !== 'work') { b = btns.workBtn; }
    if (!b || !b.el) { return; }
    setCls(b, 'hud-shake', false);
    void b.el.offsetWidth;
    setCls(b, 'hud-shake', true);
    setTimeout(function () { setCls(b, 'hud-shake', false); }, SHAKE_MS);
  }

  // ---- 레이아웃 측정 & 프로필 반영 ----
  function layout(wPx, hPx) {
    var vw = wPx || (root && root.clientWidth) || window.innerWidth;
    var vh = hPx || (root && root.clientHeight) || window.innerHeight;
    var profile = detectProfile(vw, vh);
    var meta = PROFILE_META[profile];
    var widePhone = (profile === 'phone-landscape' && vw >= WIDE_PHONE_MIN_W);
    var bezelX = widePhone ? WIDE_PHONE_BEZEL_X : meta.bezelX;
    var bezelBottom = meta.bezelBottom;
    var docEl = document.documentElement;
    if (docEl) {
      docEl.setAttribute('data-profile', profile);
      if (widePhone) { docEl.setAttribute('data-wide-phone', '1'); } else { docEl.removeAttribute('data-wide-phone'); }
    }
    if (root) {
      root.setAttribute('data-profile', profile);
      if (widePhone) { root.setAttribute('data-wide-phone', '1'); } else { root.removeAttribute('data-wide-phone'); }
    }
    var topRect = topEl ? topEl.getBoundingClientRect() : null;
    var activeDock = st.running ? driveDock : buildDock;
    var dockRect = activeDock ? activeDock.getBoundingClientRect() : null;
    var top = (topRect && topRect.height > 0) ? Math.ceil(topRect.bottom) : (SAFE_TOP_MIN + TOP_BAR_H);
    var fallbackDockH = profile === 'phone-portrait' ? 108 : 56;
    var bottom = (dockRect && dockRect.height > 0) ? Math.floor(dockRect.top) : (vh - bezelBottom - fallbackDockH);
    var big = vw >= BIG_MIN_W && vh >= BIG_MIN_H;
    return {
      top: top, bottom: bottom, big: big, profile: profile,
      bezelX: bezelX, bezelBottom: bezelBottom, edgeX: meta.edgeX, edgeY: meta.edgeY
    };
  }

  // ---- 초기화 ----
  function openGroupPop(popKey, cards) {
    if (cards.length === 1) {
      pickPiece(cards[0].arg);
      return;
    }
    togglePop(popKey);
  }

  function init(rootEl, commandFn) {
    root = rootEl;
    onCommand = commandFn;
    layer = mk('div', 'hud', rootEl);
    layer.setAttribute('data-mode', 'build');

    // 상단 슬림 필 바
    topEl = mk('div', 'hud-top', layer);
    topLEl = mk('div', 'hud-top-l', topEl);
    topREl = mk('div', 'hud-top-r', topEl);

    btns.workBtn = makeBtn('workMenu', 'home', '', topLEl, 'hud-top-btn');
    bindPress(btns.workBtn, function () { togglePop('work'); });

    btns.modeChip = mk('div', 'hud-b hud-mode-chip', topLEl);
    btns.modeChip.setAttribute('role', 'button'); btns.modeChip.setAttribute('aria-label', 'mode');
    var chipFace = mk('div', 'hud-face', btns.modeChip);
    btns.modeIco = mk('div', 'hud-chip-ico', chipFace);
    btns.modeTxt = mk('span', 'hud-chip-txt', chipFace);
    bindPress({ el: btns.modeChip }, function () {
      if (st.mission) { collapse(); emit('home'); }
      else { togglePop('work'); }
    });

    workPop = mk('div', 'hud-pop hud-pop-top-l hud-pop-closed', topLEl);
    pops.work = workPop;
    btns.home = makeBtn('home', 'home', '', workPop);
    bindPress(btns.home, function () { collapse(); emit('home'); });
    btns.gallery = makeBtn('gallery', 'gallery', '', workPop);
    bindPress(btns.gallery, function () { collapse(); emit('gallery'); });
    btns['new'] = makeBtn('new', 'new', '', workPop);
    bindPress(btns['new'], function () { collapse(); emit('new'); });
    btns.clear = makeBtn('clear', 'clear', '', workPop);
    bindHold(btns.clear, HOLD_CLEAR_MS,
      function () { collapse(); emit('clear'); },
      function () { shake('clear'); }, true);
    trainSep = mk('div', 'hud-pop-sep', workPop);
    refreshTrains();

    // 상단 오른쪽: 보급 + 카메라 + BGM + 효과음
    supplyEl = mk('div', 'hud-supply hud-gone', topREl);
    cells.obj = makeCell('obj', 'objs');
    cells.rail = makeCell('rail', 'rails');

    btns.camBtn = makeBtn('viewAll', 'viewAll', '', topREl, 'hud-top-btn');
    mk('span', 'hud-cam-more', btns.camBtn.el).textContent = '+';
    bindHold(btns.camBtn, CAM_HOLD_MS,
      function () { togglePop('cam'); },
      function () { collapse(); emit('viewAll'); }, false);

    camPop = mk('div', 'hud-pop hud-pop-top-r hud-pop-closed', topREl);
    pops.cam = camPop;
    btns.viewAll = makeBtn('viewAllBtn', 'viewAll', '', camPop);
    btns.viewAll.el.setAttribute('aria-label', 'viewAllPop');
    bindPress(btns.viewAll, function () { collapse(); emit('viewAll'); });
    btns.goTrain = makeBtn('goTrain', 'goTrain', '', camPop);
    bindPress(btns.goTrain, function () { collapse(); emit('goTrain'); });
    btns.goStation = makeBtn('goStation', 'goStation', '', camPop);
    bindPress(btns.goStation, function () { collapse(); emit('goStation'); });
    btns.hand = makeBtn('hand', 'hand', '', camPop);
    bindPress(btns.hand, function () { st.hand = !st.hand; syncView(); emit('hand'); });

    btns.bgm = makeBtn('bgm', 'bgm', '', topREl, 'hud-top-btn');
    bindPress(btns.bgm, function () { st.sound = st.sound ^ 2; syncView(); emit('bgm'); });
    btns.sound = makeBtn('sound', 'sound', '', topREl, 'hud-top-btn');
    bindPress(btns.sound, function () { st.sound = st.sound ^ 1; syncView(); emit('sound'); });

    // 중앙
    mk('div', 'hud-mid', layer);

    // 하단 원-도크
    botEl = mk('div', 'hud-bot', layer);

    railPop = mk('div', 'hud-pop hud-pop-dock hud-pop-closed', botEl);
    specialPop = mk('div', 'hud-pop hud-pop-dock hud-pop-closed', botEl);
    decoPop = mk('div', 'hud-pop hud-pop-dock hud-pop-closed', botEl);
    pops.rail = railPop; pops.special = specialPop; pops.deco = decoPop;

    // 만들기 도크
    buildDock = mk('div', 'hud-dock hud-dock-build', botEl);
    buildRow1 = mk('div', 'hud-dock-row1', buildDock);
    buildRow2 = mk('div', 'hud-dock-row2', buildDock);

    btns.draw = makeBtn('draw', 'draw', '', buildRow1);
    bindPress(btns.draw, function () { st.tool = 'draw'; st.hand = false; collapse(); syncView(); emit('draw'); });
    btns.railBtn = makeBtn('railGroup', 'smart', '', buildRow1);
    btns.railBtn.popKey = 'rail'; addPopDot(btns.railBtn);
    bindPress(btns.railBtn, function () {
      var railActive = st.tool === 'piece' && !st.hand && !!RAIL_GROUP[st.piece];
      if (!railActive && hasCard(railCards, 'smart')) { pickPiece('smart'); return; }
      openGroupPop('rail', railCards);
    });
    btns.specialBtn = makeBtn('specialGroup', 'cross', '', buildRow1);
    btns.specialBtn.popKey = 'special'; addPopDot(btns.specialBtn);
    bindPress(btns.specialBtn, function () { openGroupPop('special', specialCards); });
    btns.decoBtn = makeBtn('decoGroup', 'station', '', buildRow1);
    btns.decoBtn.popKey = 'deco'; addPopDot(btns.decoBtn);
    bindPress(btns.decoBtn, function () { openGroupPop('deco', decoCards); });
    btns.erase = makeBtn('erase', 'erase', '', buildRow1);
    bindPress(btns.erase, function () { st.tool = 'erase'; st.hand = false; collapse(); syncView(); emit('erase'); });

    btns.undo = makeBtn('undo', 'undo', '', buildRow2);
    bindPress(btns.undo, function () { collapse(); emit('undo'); });
    btns.redo = makeBtn('redo', 'redo', '', buildRow2);
    bindPress(btns.redo, function () { collapse(); emit('redo'); });
    btns.go = makeBtn('go', 'go', '', buildRow2, 'hud-go hud-flex1');
    bindPress(btns.go, function () { collapse(); emit('go'); });

    // 운전대 도크
    driveDock = mk('div', 'hud-dock hud-dock-drive hud-dock-hidden', botEl);
    driveRow1 = mk('div', 'hud-dock-row1', driveDock);
    driveRow2 = mk('div', 'hud-dock-row2', driveDock);

    btns.dir = makeBtn('dir', 'dir', '', driveRow1);
    bindPress(btns.dir, function () { st.dir = -st.dir; collapse(); syncView(); emit('dir'); });
    btns.stop = makeBtn('go', 'stop', '', driveRow1, 'hud-go hud-run hud-flex1');
    bindPress(btns.stop, function () { collapse(); emit('go'); });
    btns.speed = makeBtn('speed', 'speedSlow', '', driveRow1);
    bindPress(btns.speed, function () { st.speed = st.speed === 'slow' ? 'fast' : 'slow'; syncView(); emit('speed'); });

    btns.horn = makeBtn('horn', 'horn', '', driveRow2, 'hud-flex1');
    bindPress(btns.horn, function () { collapse(); emit('horn'); });
    btns.follow = makeBtn('follow', 'follow', '', driveRow2, 'hud-flex1');
    bindPress(btns.follow, function () { collapse(); emit('follow'); });

    refreshPieces();

    // 팝오버 밖을 누르면 닫기
    document.addEventListener('pointerdown', function (e) {
      if (openKey !== '' && !layer.contains(e.target)) { collapse(); }
      else if (openKey !== '') {
        var t = e.target, inPop = false, p;
        for (p in pops) { if (pops[p].contains(t)) { inPop = true; break; } }
        if (!inPop && !btns.workBtn.el.contains(t) && !btns.modeChip.contains(t) && !btns.camBtn.el.contains(t) &&
            !btns.railBtn.el.contains(t) && !btns.specialBtn.el.contains(t) && !btns.decoBtn.el.contains(t)) {
          collapse();
        }
      }
    }, true);

    layout(rootEl.clientWidth || window.innerWidth, rootEl.clientHeight || window.innerHeight);
    syncView();
  }

  return {
    config: config, init: init, setState: setState, shake: shake, hint: hint,
    flash: flash, full: full, collapse: collapse, layout: layout,
    detectProfile: detectProfile,
    defaultPieces: function () { return DEFAULT_PIECES.slice(); }
  };
}());
