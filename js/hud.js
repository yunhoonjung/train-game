/* hud.js - 애플 아케이드 디오라마 원-도크(One-Dock) HMI (CSS Grid/Flex, 4프로필, 안전마진).
   전역 이름: TrainHud
   공개 함수: init, setState, shake, hint, flash, full, collapse, layout, detectProfile, defaultPieces, config.
   의존 모듈: 없음(css/hud.css, css/style.css). ES5 문법. */
var TrainHud = (function () {
  'use strict';

  var DRAW_MODE_ENABLED = false;
  var config = { drawMode: DRAW_MODE_ENABLED || /[?&]draw=1(&|$)/.test((window.location && window.location.search) || '') };
  var PRESS_MAX_MS = 600;
  var HOLD_CLEAR_MS = 600;
  var CAM_HOLD_MS = 350;
  var SLOP_PX = 12;
  var SHAKE_MS = 280;
  var BUDGET_SCALE = [1.22, 1.18, 1.15, 1.12, 1.09, 1.06];
  var BUDGET_FLASH_MAX_REMAIN = 5;
  var FLASH_ADD = 0.08, FLASH_MAX = 1.30, FLASH_UP_MS = 150, FLASH_DOWN_MS = 250, FLASH_TOTAL_MS = 400;
  var BUDGET_SHORT_MS = 300, BUDGET_SHORT_GAP_MS = 600, BUDGET_FULL_MS = 250, HINT_MS = 3400;
  var DEFAULT_PIECES = ['smart', 'straight', 'curve', 'cross', 'station', 'grandStation', 'tunnel', 'mu'];
  var DEFAULT_TRAINS = ['steam', 'express', 'diesel'];
  var RAIL_GROUP = { smart: 1, straight: 1, curve: 1, cross: 1 };
  var SPECIAL_GROUP = { mu: 1, tunnel: 1 };
  var DECO_GROUP = { station: 1, grandStation: 1 };
  var MAX_TRAINS = 4;
  var PROFILE_META = {
    'phone-portrait':   { bezelX: 10, bezelBottom: 16, edgeX: 8,  edgeY: 8 },
    'phone-landscape':  { bezelX: 12, bezelBottom: 6,  edgeX: 8,  edgeY: 8 },
    'tablet-portrait':  { bezelX: 28, bezelBottom: 18, edgeX: 30, edgeY: 20 },
    'tablet-landscape': { bezelX: 30, bezelBottom: 16, edgeX: 30, edgeY: 20 }
  };
  var WIDE_PHONE_MIN_W = 740, WIDE_PHONE_BEZEL_X = 44;
  var BIG_MIN_W = 900, BIG_MIN_H = 500;
  var SAFE_TOP_MIN = 8, TOP_BAR_H = 44;

  // ---- 3D 토이 PNG 매핑 (실패 시 아래 SVG 폴백 자동 노출) ----
  var PNG_ICONS = {
    home: './assets/ico-home.png',
    gallery: './assets/ico-grid.png',
    school: './assets/ico-school.png',
    bgm: './assets/ico-music.png',
    sound: './assets/ico-speaker.png',
    horn: './assets/ico-speaker.png',
    speedSlow: './assets/ico-turtle.png',
    speedFast: './assets/ico-rabbit.png',
    hand: './assets/ico-hand.png',
    free: './assets/ico-rail.png',
    smart: './assets/ico-rail.png',
    rails: './assets/ico-rail.png',
    special: './assets/ico-special.png',
    mu: './assets/ico-music.png',
    station: './assets/obj-station.png',
    grandStation: './assets/obj-station-grand.png',
    objs: './assets/ico-deco.png',
    tunnel: './assets/obj-tunnel.png',
    erase: './assets/ico-erase.png',
    undo: './assets/ico-undo.png',
    redo: './assets/ico-undo.png',
    steam: './assets/train-engine.png',
    express: './assets/train-express.png',
    diesel: './assets/train-diesel.png',
    fast: './assets/train-express.png',
    goTrain: './assets/train-engine.png',
    goStation: './assets/obj-station.png'
  };

  function trk(d) {
    return '<path d="' + d + '" fill="none" stroke="#8d623b" stroke-width="10" stroke-linecap="round"/>' +
      '<path d="' + d + '" fill="none" stroke="#c89a6c" stroke-width="7" stroke-linecap="round"/>' +
      '<path d="' + d + '" fill="none" stroke="#dfe6ec" stroke-width="2.5" stroke-linecap="round"/>';
  }
  function tile(inner) {
    return '<rect x="3" y="3" width="42" height="42" rx="10" fill="#82c96e"/><rect x="3" y="3" width="40" height="40" rx="10" fill="#a8e090"/>' + inner;
  }
  var ST = 'M3 24H45';
  var ICONS = {
    home: '<path d="M6 24L24 8l18 16" fill="none" stroke="#5d4e3e" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/><path d="M11 21v17h10V28h6v10h10V21L24 10z" fill="#e5534b"/><rect x="21" y="28" width="6" height="10" fill="#8d6e4a"/>',
    gallery: '<rect x="5" y="7" width="38" height="33" rx="6" fill="#fff4d6" stroke="#b0895a" stroke-width="2.5"/><rect x="10" y="12" width="28" height="21" rx="3" fill="#cbeaff"/><path d="M10 33l8-10 6 6 5-5 9 9z" fill="#7cc36b"/><circle cx="31" cy="18" r="3" fill="#ffd54f"/>',
    'new': '<path d="M10 6h18l10 10v26H10z" fill="#fff" stroke="#8c7b68" stroke-width="2.5" stroke-linejoin="round"/><path d="M28 6v10h10" fill="#efe6d5" stroke="#8c7b68" stroke-width="2.5"/><circle cx="24" cy="30" r="9" fill="#28b463"/><path d="M24 25v10M19 30h10" stroke="#fff" stroke-width="3.5" stroke-linecap="round"/>',
    clear: '<path d="M13 15h22l-2 24H15z" fill="#cfd8dc" stroke="#546e7a" stroke-width="2.5" stroke-linejoin="round"/><path d="M9 15h30M19 15v-4h10v4" fill="none" stroke="#546e7a" stroke-width="3" stroke-linecap="round"/><path d="M19 21v12M24 21v12M29 21v12" stroke="#fff" stroke-width="2.5" stroke-linecap="round"/>',
    sound: '<path d="M7 18h8l10-8v28l-10-8H7z" fill="#42a5f5" stroke="#1e6bb8" stroke-width="2" stroke-linejoin="round"/><path d="M30 17c3 4 3 10 0 14M35 12c6 7 6 17 0 24" fill="none" stroke="#1e6bb8" stroke-width="3.5" stroke-linecap="round"/>',
    bgm: '<path d="M19 10l20-4v26" fill="none" stroke="#8e44ad" stroke-width="4" stroke-linejoin="round"/><path d="M19 10v26" stroke="#8e44ad" stroke-width="4"/><ellipse cx="13" cy="36" rx="6" ry="4.5" fill="#ab47bc"/><ellipse cx="33" cy="32" rx="6" ry="4.5" fill="#ab47bc"/>',
    goTrain: '<path d="M5 15V5h10M43 15V5H33M5 33v10h10M43 33v10H33" fill="none" stroke="#5d4e3e" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round"/><rect x="12" y="17" width="24" height="14" rx="4" fill="#e5534b"/><rect x="15" y="12" width="10" height="6" rx="2" fill="#455a64"/><circle cx="17" cy="33" r="3.5" fill="#37474f"/><circle cx="30" cy="33" r="3.5" fill="#37474f"/>',
    goStation: '<path d="M5 15V5h10M43 15V5H33M5 33v10h10M43 33v10H33" fill="none" stroke="#5d4e3e" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round"/><rect x="12" y="21" width="24" height="13" rx="2" fill="#fff0cc"/><path d="M9 22l15-11 15 11z" fill="#e5534b"/><rect x="21" y="26" width="6" height="8" fill="#8d6e4a"/>',
    viewAll: '<path d="M6 17V6h11M42 17V6H31M6 31v11h11M42 31v11H31" fill="none" stroke="#5d4e3e" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/><rect x="14" y="15" width="20" height="18" rx="4" fill="#88cf76" stroke="#2e7d32" stroke-width="2.5"/><path d="M17 28l5-6 4 4 3-3 4 5z" fill="#d7f2c2"/>',
    hand: '<path d="M14 24V12a3 3 0 016 0v9M20 21V8a3 3 0 016 0v13M26 21V10a3 3 0 016 0v14M32 24v-8a3 3 0 016 0v14c0 8-5 14-13 14-6 0-10-3-13-8l-6-9a3 3 0 015-3l4 5" fill="#ffd9b3" stroke="#a1662f" stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round"/>',
    draw: '<path d="M5 36C14 36 14 16 24 16S34 36 43 36" fill="none" stroke="#8d6e4a" stroke-width="10" stroke-linecap="round"/><path d="M5 36C14 36 14 16 24 16S34 36 43 36" fill="none" stroke="#dfe6ec" stroke-width="3" stroke-linecap="round"/><path d="M33 4l10 10-14 14-11 2 2-11z" fill="#ffd54f" stroke="#5d4e3e" stroke-width="2.5" stroke-linejoin="round"/>',
    erase: '<path d="M8 31L26 10l14 12-14 17H14z" fill="#f48fb1" stroke="#c2185b" stroke-width="2.5" stroke-linejoin="round"/><path d="M18 16l15 13" stroke="#c2185b" stroke-width="2.5"/><rect x="11" y="40" width="28" height="4" rx="2" fill="#b0bec5"/>',
    undo: '<path d="M16 9L7 18l9 9" fill="none" stroke="#2d72b8" stroke-width="6" stroke-linecap="round" stroke-linejoin="round"/><path d="M8 18h20a10 10 0 010 20h-8" fill="none" stroke="#2d72b8" stroke-width="6" stroke-linecap="round"/>',
    redo: '<path d="M32 9l9 9-9 9" fill="none" stroke="#2d72b8" stroke-width="6" stroke-linecap="round" stroke-linejoin="round"/><path d="M40 18H20a10 10 0 000 20h8" fill="none" stroke="#2d72b8" stroke-width="6" stroke-linecap="round"/>',
    dir: '<path d="M6 24h30M27 13l13 11-13 11z" fill="#e67e22" stroke="#e67e22" stroke-width="3.5" stroke-linejoin="round" stroke-linecap="round"/>',
    go: '<path d="M17 11l20 13-20 13z" fill="#ffffff" stroke="#ffffff" stroke-width="3" stroke-linejoin="round"/>',
    stop: '<rect x="14" y="14" width="20" height="20" rx="4" fill="#ffffff"/>',
    speedSlow: '<ellipse cx="21" cy="27" rx="16" ry="11" fill="#66bb6a" stroke="#2e7d32" stroke-width="2.5"/><path d="M13 24l5-4 5 4-3 5h-6z" fill="none" stroke="#2e7d32" stroke-width="2"/><circle cx="40" cy="25" r="5" fill="#9ccc65" stroke="#2e7d32" stroke-width="2"/><circle cx="42" cy="24" r="1.2" fill="#000"/>',
    speedFast: '<ellipse cx="21" cy="30" rx="14" ry="9" fill="#fff8ef" stroke="#8d6e63" stroke-width="2.5"/><path d="M30 24l7-17a3 3 0 015 2l-3 16M34 25l10-12a3 3 0 014 3l-8 13" fill="#fff8ef" stroke="#8d6e63" stroke-width="2.5" stroke-linejoin="round"/><circle cx="35" cy="31" r="1.6" fill="#000"/><path d="M2 20h6M0 26h5" stroke="#90a4ae" stroke-width="2.5" stroke-linecap="round"/>',
    horn: '<path d="M6 25c0-3 3-5 6-5h11l14-9v26l-14-9H12c-3 0-6-2-6-5z" fill="#ffb300" stroke="#9a5c00" stroke-width="2.5" stroke-linejoin="round"/><path d="M39 16c4 4 4 12 0 16M43 12c5 6 5 18 0 24" fill="none" stroke="#e65100" stroke-width="3" stroke-linecap="round"/>',
    follow: '<circle cx="22" cy="24" r="14" fill="#e3f2fd" stroke="#1e6bb8" stroke-width="3"/><path d="M22 4v6M22 38v6M2 24h6M36 24h6" stroke="#1e6bb8" stroke-width="3.5" stroke-linecap="round"/><rect x="15" y="19" width="14" height="9" rx="2.5" fill="#e5534b"/><circle cx="18" cy="29" r="2" fill="#263238"/><circle cx="26" cy="29" r="2" fill="#263238"/>',
    steam: '<rect x="3" y="20" width="26" height="14" rx="4" fill="#e5534b"/><rect x="28" y="12" width="13" height="22" rx="3" fill="#fff5e0" stroke="#c62828" stroke-width="2"/><rect x="7" y="11" width="7" height="10" rx="2" fill="#455a64"/><circle cx="12" cy="36" r="5" fill="#c62828" stroke="#37474f" stroke-width="2"/><circle cx="31" cy="36" r="5" fill="#c62828" stroke="#37474f" stroke-width="2"/>',
    diesel: '<rect x="3" y="15" width="42" height="19" rx="5" fill="#1e88e5"/><rect x="7" y="19" width="8" height="8" rx="1.5" fill="#e3f2fd"/><rect x="18" y="19" width="8" height="8" rx="1.5" fill="#e3f2fd"/><rect x="29" y="19" width="10" height="10" rx="1.5" fill="#fff59d"/><rect x="3" y="29" width="42" height="3" fill="#ffca28"/><circle cx="12" cy="36" r="4.5" fill="#37474f"/><circle cx="34" cy="36" r="4.5" fill="#37474f"/>',
    fast: '<path d="M2 33V23C2 15 9 11 21 11h14c6 0 10 10 11 22z" fill="#fafafa" stroke="#90a4ae" stroke-width="2" stroke-linejoin="round"/><path d="M33 13c5 0 8 7 9 14H29V13z" fill="#455a64"/><rect x="2" y="27" width="44" height="4" fill="#e5534b"/><circle cx="13" cy="36" r="4" fill="#37474f"/><circle cx="35" cy="36" r="4" fill="#37474f"/>',
    smart: tile(trk('M3 31H21A14 14 0 0 0 35 17V3') + '<path d="M14 7l2 5 5 2-5 2-2 5-2-5-5-2 5-2z" fill="#ffd54f" stroke="#b8741a" stroke-width="1.5" stroke-linejoin="round"/>'),
    straight: tile(trk(ST)),
    curve: tile(trk('M3 24A21 21 0 0 1 24 45')),
    cross: tile(trk(ST) + trk('M24 3V45')),
    station: tile(trk(ST) + '<rect x="12" y="6" width="24" height="11" rx="2" fill="#ffe0a3" stroke="#8d6e4a" stroke-width="1.5"/><path d="M9 7l15-5 15 5z" fill="#e5534b"/>'),
    grandStation: tile(trk('M3 14H45') + trk('M3 34H45') + '<rect x="9" y="17" width="30" height="14" rx="3" fill="#fff2d6" stroke="#8d6e4a" stroke-width="1.5"/><rect x="15" y="19" width="18" height="10" rx="2" fill="#e5534b"/>'),
    addTrain: '<circle cx="24" cy="24" r="17" fill="#5ce086" stroke="#28b463" stroke-width="2.5"/><path d="M24 15v18M15 24h18" stroke="#fff" stroke-width="5" stroke-linecap="round"/>',
    removeTrain: '<circle cx="24" cy="24" r="17" fill="#ff9b85" stroke="#e5534b" stroke-width="2.5"/><path d="M15 24h18" stroke="#fff" stroke-width="5" stroke-linecap="round"/>',
    express: '<path d="M2 33V23C2 15 9 11 21 11h14c6 0 10 10 11 22z" fill="#1e88e5" stroke="#0d47a1" stroke-width="2" stroke-linejoin="round"/><rect x="6" y="25" width="36" height="4" fill="#fff"/><circle cx="13" cy="36" r="4" fill="#37474f"/><circle cx="35" cy="36" r="4" fill="#37474f"/>',
    tunnel: tile(trk(ST) + '<path d="M8 33V20a16 14 0 0132 0v13z" fill="#8fa3ad" stroke="#455a64" stroke-width="2"/><path d="M16 33V22a8 8 0 0116 0v11z" fill="#263238"/>'),
    objs: '<rect x="3" y="22" width="24" height="20" rx="3" fill="#ffe5b4" stroke="#8d6e4a" stroke-width="2"/><path d="M1 24L15 7l14 17z" fill="#e5534b"/><rect x="11" y="30" width="7" height="12" fill="#8d6e4a"/><path d="M30 42V30a8 8 0 0116 0v12z" fill="#88c973" stroke="#4d8f44" stroke-width="2"/>',
    rails: trk('M2 36H24') + trk('M24 36A17 17 0 0 0 41 19'),
    special: tile(trk(ST) + '<rect x="10" y="13" width="5" height="22" rx="2" fill="#ff595e"/><rect x="18" y="14" width="5" height="20" rx="2" fill="#ffca3a"/><rect x="26" y="15" width="5" height="18" rx="2" fill="#8ac926"/><rect x="34" y="16" width="5" height="16" rx="2" fill="#36c5f0"/>'),
    music: tile(trk(ST) + '<path d="M20 20V7l12-3v12" fill="none" stroke="#8e24aa" stroke-width="3"/><ellipse cx="17" cy="21" rx="4.5" ry="3.5" fill="#8e24aa"/><ellipse cx="29" cy="17" rx="4.5" ry="3.5" fill="#8e24aa"/>'),
    free: '<path d="M8 32c6-12 26-12 32 0" fill="none" stroke="#558b2f" stroke-width="5" stroke-linecap="round"/><circle cx="24" cy="18" r="10" fill="#8bc34a" stroke="#33691e" stroke-width="2.5"/><path d="M19 18l4 4 7-7" fill="none" stroke="#fff" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>',
    school: '<path d="M24 6l5 11 12 2-9 8 2 12-10-6-10 6 2-12-9-8 12-2z" fill="#ffd54f" stroke="#d48817" stroke-width="2.5" stroke-linejoin="round"/>',
    tutorial: '<circle cx="24" cy="24" r="16" fill="#fff3c4" stroke="#d48817" stroke-width="2.5"/><path d="M19 18.5a5.5 5.5 0 0110.5 2c0 3.2-4.5 4-4.5 7" fill="none" stroke="#8d5514" stroke-width="3.6" stroke-linecap="round"/><circle cx="24.5" cy="33.5" r="2.2" fill="#8d5514"/>'
  };
  ICONS.mu = ICONS.music;

  function iconHtml(key) {
    var png = PNG_ICONS[key];
    var svgEl = '<svg viewBox="0 0 48 48"' + (png ? ' style="display:none"' : '') + '>' + (ICONS[key] || ICONS.straight) + '</svg>';
    if (png) {
      return '<img class="hud-img" src="' + png + '" alt="" onerror="this.style.display=\'none\';if(this.nextSibling)this.nextSibling.style.display=\'block\';">' + svgEl;
    }
    return svgEl;
  }

  // ---- 상태 ----
  var root = null, layer = null, onCommand = null;
  var topEl = null, topLEl = null, topREl = null, botEl = null, supplyEl = null;
  var buildDock = null, buildRow1 = null, buildRow2 = null, driveDock = null, driveRow1 = null, driveRow2 = null;
  var workPop = null, camPop = null, railPop = null, specialPop = null, decoPop = null, trainPop = null, trainSep = null, trainCntEl = null;
  var st = {
    tool: config.drawMode ? 'draw' : 'piece', piece: 'smart', train: 'steam', trainCount: 1,
    running: false, canUndo: false, canRedo: false, canErase: true, railWarn: false,
    dir: 1, speed: 'slow', sound: 3, hand: false, following: false, warn: false,
    mission: false, missionId: 0, missionAge: 0, busy: false
  };
  var lastRailPiece = 'smart', lastSpecialPiece = 'special', lastDecoPiece = 'station';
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

  function detectProfile(vw, vh) {
    if (vw > vh && vh <= 540) { return 'phone-landscape'; }
    if (vw <= 600 && vh >= vw) { return 'phone-portrait'; }
    if (vw > hSafe(vh) && vh > 540) { return 'tablet-landscape'; }
    return 'tablet-portrait';
  }
  function hSafe(vh) { return vh; }

  function makeBtn(name, iconKey, arg, parent, extraCls) {
    var b = { name: name, arg: arg, el: mk('div', 'hud-b' + (extraCls ? ' ' + extraCls : ''), parent), face: null, icon: null, iconKey: '' };
    b.face = mk('div', 'hud-face', b.el);
    b.icon = mk('div', 'hud-icon', b.face);
    b.el.setAttribute('role', 'button');
    b.el.setAttribute('aria-label', name + (arg ? ' ' + arg : ''));
    setIcon(b, iconKey);
    return b;
  }
  function setIcon(b, key) { if (b && b.icon && b.iconKey !== key) { b.iconKey = key; b.icon.innerHTML = iconHtml(key); } }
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
    c.icon.innerHTML = iconHtml(iconKey); c.star.innerHTML = '&#9733;'; c.ask.innerHTML = '?';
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
    if (!hintEl) { hintEl = mk('div', 'hud-finger', supplyEl); hintEl.innerHTML = iconHtml('hand'); }
    restart(hintEl, 'hud-tap2', HINT_MS);
  }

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
    if (specialCards.length === 1) { lastSpecialPiece = specialCards[0].arg; }
    else if (!SPECIAL_GROUP[lastSpecialPiece] || !hasCard(specialCards, lastSpecialPiece)) { lastSpecialPiece = 'special'; }
    if (!DECO_GROUP[lastDecoPiece] || !hasCard(decoCards, lastDecoPiece)) { lastDecoPiece = decoCards.length ? decoCards[0].arg : 'station'; }
  }
  function addTrainBadge(b) { b.badge = mk('span', 'hud-train-badge', b.el); b.badge.textContent = '1'; }

  function refreshTrains() {
    var i, name, b, host = trainPop || workPop;
    clearList(trainCards);
    if (!host) { return; }
    for (i = 0; i < trainNames.length; i++) {
      name = trainNames[i];
      b = makeBtn('train', name, name, host);
      (function (n) {
        bindPress(b, function () {
          st.train = n; openKey = ''; syncPops(); syncView(); emit('train', n);
        });
      }(name));
      trainCards.push(b);
    }
    if (trainSep && trainSep.parentNode === host) { host.appendChild(trainSep); }
    if (btns.removeTrain && btns.removeTrain.el.parentNode === host) { host.appendChild(btns.removeTrain.el); }
    if (trainCntEl && trainCntEl.parentNode === host) { host.appendChild(trainCntEl); }
    if (btns.addTrain && btns.addTrain.el.parentNode === host) { host.appendChild(btns.addTrain.el); }
  }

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

    setCls(btns.workBtn, 'hud-on', openKey === 'work');
    setCls(btns.workBtn, 'hud-warn', !!st.warn);
    setCls(btns.gallery, 'hud-warn', !!st.warn);
    setCls(btns.gallery, 'hud-gone', isMis);
    setCls(btns['new'], 'hud-gone', isMis);
    setCls(btns.clear, 'hud-gone', isMis);
    for (i = 0; i < trainCards.length; i++) {
      c = trainCards[i];
      setCls(c, 'hud-gone', isMis);
      setCls(c, 'hud-on', c.arg === st.train);
    }
    var cnt = Math.max(0, Math.min(MAX_TRAINS, st.trainCount || 1));
    if (trainCntEl) { trainCntEl.textContent = cnt + '/' + MAX_TRAINS; }
    setCls(btns.removeTrain, 'hud-dim', cnt <= 1);
    setCls(btns.addTrain, 'hud-dim', cnt >= MAX_TRAINS);
    setCls(btns.trainBtn, 'hud-gone', isMis);
    setCls(btns.trainBtn, 'hud-on', openKey === 'train');
    setIcon(btns.trainBtn, st.train || 'steam');
    if (btns.trainBtn && btns.trainBtn.badge) {
      btns.trainBtn.badge.textContent = String(cnt);
      btns.trainBtn.badge.style.display = cnt > 1 ? '' : 'none';
    }
    setCls(btns.driveTrainBtn, 'hud-gone', isMis);
    setCls(btns.driveTrainBtn, 'hud-on', openKey === 'train');
    setIcon(btns.driveTrainBtn, st.train || 'steam');
    if (btns.driveTrainBtn && btns.driveTrainBtn.badge) {
      btns.driveTrainBtn.badge.textContent = String(cnt);
      btns.driveTrainBtn.badge.style.display = cnt > 1 ? '' : 'none';
    }
    setCls(btns.modeChip, 'hud-mode-mission', isMis);
    var nextIco = isMis ? 'school' : 'free';
    var num = st.missionId > 100 ? (st.missionId - 100) : st.missionId;
    var nextTxt = isMis ? ((st.missionAge || 6) + '-' + (num || 1)) : '자유';
    if (modeIcoKey !== nextIco) { modeIcoKey = nextIco; btns.modeIco.innerHTML = iconHtml(nextIco); }
    if (modeTxtVal !== nextTxt) { modeTxtVal = nextTxt; btns.modeTxt.textContent = nextTxt; }

    setCls(btns.camBtn, 'hud-on', openKey === 'cam' || st.hand);
    setIcon(btns.camBtn, st.hand ? 'hand' : 'viewAll');
    setCls(btns.hand, 'hud-gone', !config.drawMode);
    setCls(btns.hand, 'hud-on', !!st.hand);
    setCls(btns.bgm, 'hud-off', (st.sound & 2) === 0);
    setCls(btns.sound, 'hud-off', (st.sound & 1) === 0);
    setCls(cells.rail, 'hud-rail-warn', !!st.railWarn);

    setCls(btns.draw, 'hud-gone', !config.drawMode);
    setCls(btns.draw, 'hud-on', st.tool === 'draw' && !st.hand);
    if (config.drawMode) { anyRow1 = true; }
    var hasRail = syncGroupBtn(btns.railBtn, railCards, lastRailPiece, RAIL_GROUP);
    if (hasRail) { anyRow1 = true; }
    if (syncGroupBtn(btns.specialBtn, specialCards, lastSpecialPiece, SPECIAL_GROUP)) { anyRow1 = true; }
    if (syncGroupBtn(btns.decoBtn, decoCards, lastDecoPiece, DECO_GROUP)) { anyRow1 = true; }
    if (!isMis) { anyRow1 = true; }
    setCls(btns.erase, 'hud-gone', !st.canErase);
    setCls(btns.erase, 'hud-on', st.tool === 'erase' && !st.hand);
    if (st.canErase) { anyRow1 = true; }
    setCls(buildRow1, 'hud-row-empty', !anyRow1);

    syncGroupBtn(btns.driveRailBtn, railCards, lastRailPiece, RAIL_GROUP);
    setCls(btns.driveErase, 'hud-gone', !st.canErase);
    setCls(btns.driveErase, 'hud-on', st.tool === 'erase' && !st.hand);
    setCls(btns.driveUndo, 'hud-dim', !st.canUndo);

    for (i = 0; i < railCards.length; i++) { setCls(railCards[i], 'hud-on', st.piece === railCards[i].arg && st.tool === 'piece'); }
    for (i = 0; i < specialCards.length; i++) { setCls(specialCards[i], 'hud-on', st.piece === specialCards[i].arg && st.tool === 'piece'); }
    for (i = 0; i < decoCards.length; i++) { setCls(decoCards[i], 'hud-on', st.piece === decoCards[i].arg && st.tool === 'piece'); }

    setCls(btns.undo, 'hud-dim', !st.canUndo);
    setCls(btns.redo, 'hud-dim', !st.canRedo);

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
    else if (name === 'undo' && st.running) { b = btns.driveUndo; }
    else if (name === 'viewAll' || name === 'goTrain' || name === 'goStation') { b = (openKey === 'cam' && btns[name]) ? btns[name] : btns.camBtn; }
    else if (name === 'clear' && openKey !== 'work') { b = btns.workBtn; }
    if (!b || !b.el) { return; }
    setCls(b, 'hud-shake', false);
    void b.el.offsetWidth;
    setCls(b, 'hud-shake', true);
    setTimeout(function () { setCls(b, 'hud-shake', false); }, SHAKE_MS);
  }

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
    var fallbackDockH = profile === 'phone-portrait' ? 114 : 68;
    var bottom = (dockRect && dockRect.height > 0) ? Math.floor(dockRect.top) : (vh - bezelBottom - fallbackDockH);
    var big = vw >= BIG_MIN_W && vh >= BIG_MIN_H;
    return {
      top: top, bottom: bottom, big: big, profile: profile,
      bezelX: bezelX, bezelBottom: bezelBottom, edgeX: meta.edgeX, edgeY: meta.edgeY
    };
  }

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
    btns.tutorial = makeBtn('tutorial', 'tutorial', '', topREl, 'hud-top-btn');
    btns.tutorial.el.id = 'btn-tutorial-replay';
    btns.tutorial.el.setAttribute('aria-label', '튜토리얼');
    bindPress(btns.tutorial, function () { collapse(); emit('tutorial'); });

    mk('div', 'hud-mid', layer);

    botEl = mk('div', 'hud-bot', layer);

    railPop = mk('div', 'hud-pop hud-pop-dock hud-pop-closed', botEl);
    specialPop = mk('div', 'hud-pop hud-pop-dock hud-pop-closed', botEl);
    decoPop = mk('div', 'hud-pop hud-pop-dock hud-pop-closed', botEl);
    trainPop = mk('div', 'hud-pop hud-pop-dock hud-pop-closed', botEl);
    pops.rail = railPop; pops.special = specialPop; pops.deco = decoPop; pops.train = trainPop;

    trainSep = mk('div', 'hud-pop-sep', trainPop);
    btns.removeTrain = makeBtn('removeTrain', 'removeTrain', '', trainPop);
    bindPress(btns.removeTrain, function () { emit('removeTrain'); });
    trainCntEl = mk('div', 'hud-train-cnt', trainPop);
    trainCntEl.textContent = '1/' + MAX_TRAINS;
    btns.addTrain = makeBtn('addTrain', 'addTrain', '', trainPop);
    bindPress(btns.addTrain, function () { emit('addTrain'); });
    refreshTrains();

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
    btns.specialBtn = makeBtn('specialGroup', 'special', '', buildRow1);
    btns.specialBtn.popKey = 'special'; addPopDot(btns.specialBtn);
    bindPress(btns.specialBtn, function () { openGroupPop('special', specialCards); });
    btns.decoBtn = makeBtn('decoGroup', 'station', '', buildRow1);
    btns.decoBtn.popKey = 'deco'; addPopDot(btns.decoBtn);
    bindPress(btns.decoBtn, function () { openGroupPop('deco', decoCards); });
    btns.trainBtn = makeBtn('trainGroup', 'steam', '', buildRow1);
    btns.trainBtn.popKey = 'train'; addPopDot(btns.trainBtn); addTrainBadge(btns.trainBtn);
    bindPress(btns.trainBtn, function () { togglePop('train'); });
    btns.erase = makeBtn('erase', 'erase', '', buildRow1);
    bindPress(btns.erase, function () { st.tool = 'erase'; st.hand = false; collapse(); syncView(); emit('erase'); });

    btns.undo = makeBtn('undo', 'undo', '', buildRow2);
    bindPress(btns.undo, function () { collapse(); emit('undo'); });
    btns.redo = makeBtn('redo', 'redo', '', buildRow2, 'hud-flip');
    bindPress(btns.redo, function () { collapse(); emit('redo'); });
    btns.go = makeBtn('go', 'go', '', buildRow2, 'hud-go');
    bindPress(btns.go, function () { collapse(); emit('go'); });

    driveDock = mk('div', 'hud-dock hud-dock-drive hud-dock-hidden', botEl);
    driveRow1 = mk('div', 'hud-dock-row1', driveDock);
    driveRow2 = mk('div', 'hud-dock-row2', driveDock);

    btns.driveRailBtn = makeBtn('driveRail', 'smart', '', driveRow1);
    btns.driveRailBtn.popKey = 'rail'; addPopDot(btns.driveRailBtn);
    bindPress(btns.driveRailBtn, function () {
      var railActive = st.tool === 'piece' && !st.hand && !!RAIL_GROUP[st.piece];
      if (!railActive && hasCard(railCards, 'smart')) { pickPiece('smart'); return; }
      openGroupPop('rail', railCards);
    });
    btns.driveErase = makeBtn('driveErase', 'erase', '', driveRow1);
    bindPress(btns.driveErase, function () { st.tool = 'erase'; st.hand = false; collapse(); syncView(); emit('erase'); });
    btns.driveUndo = makeBtn('driveUndo', 'undo', '', driveRow1);
    bindPress(btns.driveUndo, function () { collapse(); emit('undo'); });
    btns.driveTrainBtn = makeBtn('driveTrain', 'steam', '', driveRow1);
    btns.driveTrainBtn.popKey = 'train'; addPopDot(btns.driveTrainBtn); addTrainBadge(btns.driveTrainBtn);
    bindPress(btns.driveTrainBtn, function () { togglePop('train'); });

    btns.dir = makeBtn('dir', 'dir', '', driveRow2);
    bindPress(btns.dir, function () { st.dir = -st.dir; collapse(); syncView(); emit('dir'); });
    btns.speed = makeBtn('speed', 'speedSlow', '', driveRow2);
    bindPress(btns.speed, function () { st.speed = st.speed === 'slow' ? 'fast' : 'slow'; syncView(); emit('speed'); });
    btns.horn = makeBtn('horn', 'horn', '', driveRow2);
    bindPress(btns.horn, function () { collapse(); emit('horn'); });
    btns.follow = makeBtn('follow', 'follow', '', driveRow2);
    bindPress(btns.follow, function () { collapse(); emit('follow'); });
    btns.stop = makeBtn('go', 'stop', '', driveRow2, 'hud-go hud-run');
    bindPress(btns.stop, function () { collapse(); emit('go'); });

    refreshPieces();

    document.addEventListener('pointerdown', function (e) {
      if (openKey !== '' && !layer.contains(e.target)) { collapse(); }
      else if (openKey !== '') {
        var t = e.target, inPop = false, p;
        for (p in pops) { if (pops[p].contains(t)) { inPop = true; break; } }
        if (!inPop && !btns.workBtn.el.contains(t) && !btns.modeChip.contains(t) && !btns.camBtn.el.contains(t) &&
            !btns.railBtn.el.contains(t) && !btns.specialBtn.el.contains(t) && !btns.decoBtn.el.contains(t) &&
            !btns.trainBtn.el.contains(t) && !btns.driveRailBtn.el.contains(t) && !btns.driveTrainBtn.el.contains(t)) {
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
