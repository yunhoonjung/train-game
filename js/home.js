/* 첫 화면, 작품 보관함, 새 판 고르기, 이름표(애플 아케이드 디오라마 스타일).
   전역: window.TrainHome. 스타일은 css/home.css(클래스 hm-).
   공개 함수
     open(store, onChoose, opt)  첫 화면을 띄운다.
     close()            화면을 숨기고 움직임을 멈춘다.   isOpen() -> 보이는가
     resize()           화면 크기가 바뀌었을 때 다시 배치한다.
   의존: TrainStore(인자로 받음), TrainBoards(list/get), TrainDraw(thumb, drawVehicle), TrainSprites(선택적) */
(function (root) {
  'use strict';

  var TIERS = [
    { minH: 620, title: 42, btnW: 168, btnH: 132, nameW: 360, nameH: 48, cardW: 280, cardH: 300, cardGap: 20, cardTop: 150, ok: 88, x: 64, okBottom: 34, slotW: 230, slotH: 250, slotGap: 16, close: 64 },
    { minH: 320, title: 26, btnW: 126, btnH: 92,  nameW: 310, nameH: 44, cardW: 183, cardH: 200, cardGap: 12, cardTop: 24,  ok: 64, x: 50, okBottom: 10, slotW: 145, slotH: 136, slotGap: 10, close: 50 },
    { minH: 0,   title: 22, btnW: 104, btnH: 78,  nameW: 270, nameH: 44, cardW: 158, cardH: 150, cardGap: 10, cardTop: 18,  ok: 56, x: 46, okBottom: 8,  slotW: 125, slotH: 100, slotGap: 8,  close: 46 }
  ];
  var PROFILE_SAFE = {
    'phone-portrait':   { l: 10, r: 10, t: 8, b: 16 },
    'phone-landscape':  { l: 12, r: 12, t: 8, b: 6 },
    'tablet-portrait':  { l: 28, r: 28, t: 8, b: 18 },
    'tablet-landscape': { l: 30, r: 30, t: 8, b: 16 }
  };
  var WIDE_PHONE_MIN_W = 740, WIDE_PHONE_BEZEL_X = 44;
  var DPR_MAX = 1.5;
  var TAP_MAX_MS = 450;
  var TAP_SLOP_PX = 22;
  var LONG_MS = 800;
  var UNDO_MS = 5000;
  var NAME_MAX = 8;
  var TITLE_DEFAULT = '기찻길 공작소', TITLE_SUFFIX = '의 기찻길', CREDIT = '효효아빠', CREDIT_H = 16;
  var SLOTS = 10, SLOT_COLS = 5, MAX_PLANKS = 5;
  var SLOT_BTN = 44;
  var CARD_TRAIN_CELLS = 1.6;
  var BOARD_CENTER = 64;

  var CARD_PATHS = {
    eight: { closed: true, pts: [[-5, -2], [-1, -2], [-1, 0], [0, 0], [0, -2], [5, -2], [5, 2], [0, 2], [0, 0], [-1, 0], [-1, 2], [-5, 2]] },
    ring: { closed: true, pts: [[-2, -2], [2, -2], [3, -1], [3, 1], [2, 2], [-2, 2], [-3, 1], [-3, -1]] },
    scurve: { closed: false, pts: [[-6, 1], [-4, 1], [-4, -1], [-1, -1], [-1, 1], [1, 1], [1, -1], [3, -1], [3, 1], [6, 1]] }
  };

  var ICONS = {
    play: '<svg viewBox="0 0 48 48"><path d="M15 10l24 14-24 14z" fill="#fff" stroke="#1e8449" stroke-width="2.5" stroke-linejoin="round"/></svg>',
    shelf: '<svg viewBox="0 0 48 48"><rect x="6" y="8" width="36" height="32" rx="6" fill="#d9a36a" stroke="#7a542e" stroke-width="2.5"/><rect x="10" y="12" width="28" height="10" rx="2" fill="#8b5e34"/><rect x="10" y="26" width="28" height="10" rx="2" fill="#8b5e34"/><rect x="12" y="14" width="6" height="8" rx="1" fill="#e5534b"/><rect x="20" y="13" width="6" height="9" rx="1" fill="#42a5f5"/><rect x="28" y="15" width="7" height="7" rx="1" fill="#fdd835"/><rect x="13" y="27" width="7" height="9" rx="1" fill="#66bb6a"/><rect x="23" y="28" width="7" height="8" rx="1" fill="#ffa726"/></svg>',
    flag: '<svg viewBox="0 0 48 48"><path d="M24 6l5.5 11.5 12.5 1.8-9 8.8 2.1 12.4L24 34.6l-11.1 5.9L15 28.1l-9-8.8 12.5-1.8z" fill="#ffd54f" stroke="#d48817" stroke-width="2.5" stroke-linejoin="round"/></svg>',
    pencil: '<svg viewBox="0 0 48 48"><path d="M33 6l9 9-24 24-12 3 3-12z" fill="#ffd54f" stroke="#8d6e4a" stroke-width="3" stroke-linejoin="round"/><path d="M6 42l3-12 9 9z" fill="#f5deb3"/></svg>',
    check: '<svg viewBox="0 0 48 48"><path d="M10 25l9 9 19-21" fill="none" stroke="#fff" stroke-width="7.5" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    close: '<svg viewBox="0 0 48 48"><path d="M13 13l22 22M35 13L13 35" stroke="#5d4e3e" stroke-width="7" stroke-linecap="round"/></svg>',
    plus: '<svg class="hm-ic" viewBox="0 0 48 48"><path d="M24 9v30M9 24h30" stroke="#9e8e7a" stroke-width="6.5" stroke-linecap="round"/></svg>',
    lock: '<svg class="hm-ic" viewBox="0 0 48 48"><path d="M15 22v-6a9 9 0 0118 0v6" fill="none" stroke="#6c7782" stroke-width="5"/><rect x="10" y="22" width="28" height="20" rx="4" fill="#ffb300" stroke="#b46a0b" stroke-width="3"/><circle cx="24" cy="32" r="3.5" fill="#6b4423"/></svg>',
    broken: '<svg class="hm-ic" viewBox="0 0 48 48"><rect x="7" y="9" width="34" height="30" rx="6" fill="#ede4d3" stroke="#a69a84" stroke-width="3"/><path d="M26 9l-6 11 8 4-7 15" fill="none" stroke="#e5534b" stroke-width="4" stroke-linejoin="round"/></svg>',
    copy: '<svg viewBox="0 0 48 48"><rect x="7" y="7" width="22" height="26" rx="4" fill="#fff" stroke="#6d5c49" stroke-width="3"/><rect x="19" y="15" width="22" height="26" rx="4" fill="#cfe9ff" stroke="#527799" stroke-width="3"/></svg>',
    trash: '<svg viewBox="0 0 48 48"><path d="M10 14h28l-3 28H13z" fill="#ef5350" stroke="#9c2720" stroke-width="3" stroke-linejoin="round"/><rect x="8" y="9" width="32" height="5" rx="2.5" fill="#9c2720"/><rect x="19" y="5" width="10" height="5" rx="2" fill="#9c2720"/><path d="M18 20v16M24 20v16M30 20v16" stroke="#fff" stroke-width="3" stroke-linecap="round"/></svg>',
    undo: '<svg viewBox="0 0 48 48"><path d="M16 12L6 22l10 10" fill="none" stroke="#2d72b8" stroke-width="6" stroke-linecap="round" stroke-linejoin="round"/><path d="M8 22h22a10 10 0 010 20H18" fill="none" stroke="#2d72b8" stroke-width="6" stroke-linecap="round"/></svg>'
  };

  var S = {
    store: null, onChoose: null, opt: null, open: false,
    screen: 'title',
    tier: TIERS[0], profile: 'tablet-landscape', safe: { l: 30, r: 30, t: 8, b: 16 }, w: 0, h: 0, dpr: 1,
    name: '', composing: false,
    rootEl: null, screens: {},
    title: null, shelf: null, nb: null,
    rafId: 0, lastMs: 0, spriteHooked: false
  };

  function clamp(v, lo, hi) { return v < lo ? lo : (v > hi ? hi : v); }
  function px(n) { return Math.round(n) + 'px'; }
  function make(tag, cls, parent) {
    var e = document.createElement(tag);
    if (cls) { e.className = cls; }
    if (parent) { parent.appendChild(e); }
    return e;
  }
  function place(e, x, y, w, h) {
    e.style.left = px(x); e.style.top = px(y); e.style.width = px(w); e.style.height = px(h);
  }
  function setClass(e, name, on) {
    var has = (' ' + e.className + ' ').indexOf(' ' + name + ' ') >= 0;
    if (on && !has) { e.className += ' ' + name; }
    if (!on && has) { e.className = (' ' + e.className + ' ').replace(' ' + name + ' ', ' ').replace(/^\s+|\s+$/g, ''); }
  }
  function detectProfile(w, h) {
    if (window.TrainHud && window.TrainHud.detectProfile) { return window.TrainHud.detectProfile(w, h); }
    if (w > h && h <= 540) { return 'phone-landscape'; }
    if (w <= 600 && h >= w) { return 'phone-portrait'; }
    if (w > h && h > 540) { return 'tablet-landscape'; }
    return 'tablet-portrait';
  }
  function syncProfile(w, h) {
    var p = detectProfile(w, h), wide = (p === 'phone-landscape' && w >= WIDE_PHONE_MIN_W), def = PROFILE_SAFE[p], cs;
    var docEl = document.documentElement;
    if (docEl) {
      docEl.setAttribute('data-profile', p);
      if (wide) { docEl.setAttribute('data-wide-phone', '1'); } else { docEl.removeAttribute('data-wide-phone'); }
    }
    S.profile = p;
    S.safe = { l: wide ? WIDE_PHONE_BEZEL_X : def.l, r: wide ? WIDE_PHONE_BEZEL_X : def.r, t: def.t, b: def.b };
    if (S.rootEl && window.getComputedStyle) {
      cs = window.getComputedStyle(S.rootEl);
      S.safe.l = Math.max(S.safe.l, parseFloat(cs.paddingLeft) || 0);
      S.safe.r = Math.max(S.safe.r, parseFloat(cs.paddingRight) || 0);
      S.safe.t = Math.max(S.safe.t, parseFloat(cs.paddingTop) || 0);
      S.safe.b = Math.max(S.safe.b, parseFloat(cs.paddingBottom) || 0);
    }
  }
  function pickTier(w, h, profile) {
    var i;
    if ((profile === 'phone-portrait' || profile === 'phone-landscape') && Math.min(w, h) < 580) {
      return h >= 320 ? TIERS[1] : TIERS[2];
    }
    for (i = 0; i < TIERS.length; i++) { if (h >= TIERS[i].minH) { return TIERS[i]; } }
    return TIERS[TIERS.length - 1];
  }
  function sizedCanvas(cssW, cssH) {
    var c = document.createElement('canvas'), g;
    c.width = Math.max(1, Math.round(cssW * S.dpr)); c.height = Math.max(1, Math.round(cssH * S.dpr));
    g = c.getContext('2d'); g.setTransform(S.dpr, 0, 0, S.dpr, 0, 0);
    return { canvas: c, ctx: g };
  }

  function bindPress(el, handlers) {
    var cur = null;
    function end() {
      if (!cur) { return; }
      if (cur.timer) { clearTimeout(cur.timer); }
      setClass(el, 'hm-down', false); setClass(el, 'hm-holding', false);
      cur = null;
    }
    el.addEventListener('pointerdown', function (e) {
      if (cur || !e.isPrimary || (e.pointerType === 'mouse' && e.button !== 0)) { return; }
      cur = { id: e.pointerId, t: Date.now(), x: e.clientX, y: e.clientY, timer: 0, fired: false };
      setClass(el, 'hm-down', true);
      try { el.setPointerCapture(e.pointerId); } catch (err) {}
      if (handlers.long) {
        setClass(el, 'hm-holding', true);
        cur.timer = setTimeout(function () { var f = handlers.long; end(); f(); }, LONG_MS);
      }
      e.preventDefault();
    });
    el.addEventListener('pointermove', function (e) {
      if (!cur || e.pointerId !== cur.id) { return; }
      if (Math.abs(e.clientX - cur.x) > TAP_SLOP_PX || Math.abs(e.clientY - cur.y) > TAP_SLOP_PX) { end(); }
    });
    el.addEventListener('pointerup', function (e) {
      var c = cur, ok;
      if (!c || e.pointerId !== c.id) { return; }
      ok = !c.fired && Date.now() - c.t <= TAP_MAX_MS;
      end();
      if (ok && handlers.tap) { handlers.tap(e); }
    });
    el.addEventListener('pointercancel', end);
    el.addEventListener('lostpointercapture', end);
  }
  function bindTap(el, fn) { bindPress(el, { tap: fn }); }

  function button(parent, cls, icon, label, fn) {
    var b = make('div', 'hm-btn ' + cls, parent);
    b.setAttribute('role', 'button'); b.setAttribute('aria-label', label);
    make('div', 'hm-face', b);
    b.insertAdjacentHTML('beforeend', icon);
    bindTap(b, fn);
    b.addEventListener('pointerdown', function (e) { e.stopPropagation(); });
    return b;
  }

  function toyIconHtml(imgSrc, fallbackSvg) {
    return '<div class="hm-ico-wrap">' +
      '<img class="hm-btn-img" src="' + imgSrc + '" alt="" onerror="this.style.display=\'none\';if(this.nextSibling)this.nextSibling.style.display=\'block\';">' +
      fallbackSvg.replace('<svg ', '<svg style="display:none" ') +
      '</div>';
  }

  function heroButton(parent, cls, imgSrc, fallbackSvg, labelText, ariaLabel, fn) {
    var b = make('div', 'hm-btn ' + cls, parent);
    b.setAttribute('role', 'button'); b.setAttribute('aria-label', ariaLabel);
    make('div', 'hm-face', b);
    var inner = make('div', 'hm-btn-inner', b);
    inner.insertAdjacentHTML('beforeend', toyIconHtml(imgSrc, fallbackSvg));
    var lbl = make('span', 'hm-btn-lbl', inner);
    lbl.textContent = labelText;
    b.lblEl = lbl;
    bindTap(b, fn);
    b.addEventListener('pointerdown', function (e) { e.stopPropagation(); });
    return b;
  }

  function emit(action) { if (S.onChoose) { S.onChoose(action); } }

  function hookSpritesReady() {
    if (S.spriteHooked || !root.TrainSprites || typeof root.TrainSprites.onReady !== 'function') { return; }
    S.spriteHooked = true;
    root.TrainSprites.onReady(function () {
      var i;
      if (!S.open) { return; }
      if (S.screen === 'shelf' && S.shelf) {
        S.shelf.thumbs = {};
        scheduleThumbs();
      } else if (S.screen === 'newboard' && S.nb) {
        for (i = 0; i < S.nb.cards.length; i++) { S.nb.cards[i].w = 0; }
        layoutNewBoard();
      }
    });
  }

  /* ---------- 화면 전환 ---------- */
  function showScreen(name) {
    var k;
    S.screen = name;
    for (k in S.screens) { if (S.screens.hasOwnProperty(k)) { S.screens[k].hidden = (k !== name); } }
    if (name === 'newboard' && S.nb.from === 'title') { S.screens.title.hidden = false; }
    stopLoop();
    layout();
    if (name === 'newboard') { startLoop(); }
  }

  function layout() {
    S.w = S.rootEl.clientWidth || window.innerWidth; S.h = S.rootEl.clientHeight || window.innerHeight;
    S.dpr = Math.min(window.devicePixelRatio || 1, DPR_MAX);
    syncProfile(S.w, S.h);
    S.tier = pickTier(S.w, S.h, S.profile);
    if (S.screen === 'title') { layoutTitle(); }
    else if (S.screen === 'shelf') { layoutShelf(); }
    else { layoutNewBoard(); }
  }

  /* ---------- 첫 화면 ---------- */
  function buildTitle() {
    var el = S.screens.title, t = {};
    make('div', 'hm-title-bg', el);
    make('div', 'hm-title-scrim', el);
    t.sign = make('div', 'hm-sign', el);

    t.play = heroButton(el, 'hm-play hm-green hm-pulse', './assets/train-engine.png', ICONS.play, '바로 놀기', '놀기', onPlay);
    t.missions = heroButton(el, 'hm-missions hm-round', './assets/ico-school.png', ICONS.flag, '기차 학교', '미션', function () { emit({ kind: 'missions' }); });
    t.shelf = heroButton(el, 'hm-shelf-btn hm-orange', './assets/ico-grid.png', ICONS.shelf, '내 작품', '보관함', function () { openShelf(false, null); });

    t.bottomPill = make('div', 'hm-bottom-pill', el);
    t.nameBox = make('div', 'hm-name', t.bottomPill);
    t.nameBox.insertAdjacentHTML('beforeend', ICONS.pencil);
    t.input = make('input', '', t.nameBox);
    t.input.type = 'text'; t.input.placeholder = '이름';
    t.input.setAttribute('autocomplete', 'off'); t.input.setAttribute('autocapitalize', 'off');
    t.input.setAttribute('spellcheck', 'false'); t.input.setAttribute('aria-label', '이름');
    t.input.addEventListener('compositionstart', function () { S.composing = true; });
    t.input.addEventListener('compositionend', function () { S.composing = false; commitName(); });
    t.input.addEventListener('input', function (e) { if (!S.composing && !e.isComposing) { commitName(); } });
    t.input.addEventListener('change', commitName);
    t.input.addEventListener('blur', commitName);
    t.input.addEventListener('keydown', function (e) { if (e.keyCode === 13) { t.input.blur(); } });

    t.foot = make('div', 'hm-foot', el);
    t.foot.textContent = '제작 · ' + CREDIT;
    S.title = t;
  }

  function commitName() {
    var t = S.title, v = t.input.value;
    if (S.composing) { return; }
    if (v.length > NAME_MAX) { v = v.slice(0, NAME_MAX); t.input.value = v; }
    v = v.replace(/^\s+|\s+$/g, '');
    if (v !== S.name) { S.name = v; S.store.setMeta({ name: v }); }
    layoutTitle();
  }
  function onPlay() {
    var st = S.store, m = st.meta(), list = st.list(), n;
    if (list[m.cur] && list[m.cur].state === 'ok') { emit({ kind: 'open', n: m.cur }); return; }
    n = newestOk(list);
    if (n >= 0) { emit({ kind: 'open', n: n }); return; }
    n = st.firstEmpty();
    emit({ kind: 'new', n: n < 0 ? 0 : n, boardId: 'eight' });
  }
  function newestOk(list) {
    var best = -1, bestT = -1, i;
    for (i = 0; i < list.length; i++) { if (list[i].state === 'ok' && list[i].t > bestT) { best = i; bestT = list[i].t; } }
    return best;
  }

  function layoutTitle() {
    var t = S.title, T = S.tier, W = S.w, H = S.h, sf = S.safe, availW = W - sf.l - sf.r, availH = H - sf.t - sf.b;
    var text, n, fs, signW, signH, hasM = !!S.opt.missions, nb = hasM ? 3 : 2;
    var bGap = availW < 420 ? 10 : (availW < 640 ? 14 : 22);
    var bw, btnH, lblFs, topY, btnY, pillW, pillH = Math.max(44, T.nameH), pillY;
    var skyReserve = Math.min(availH * 0.44, T.title * 1.55 + T.btnH + 44);

    text = S.name ? S.name + TITLE_SUFFIX : TITLE_DEFAULT;
    n = text.length;
    fs = clamp(Math.min(T.title, (availW * 0.86) / (n * 1.05 + 2.2)), 18, 40);
    signH = Math.max(44, Math.round(fs * 1.68));
    signW = Math.min(availW * 0.94, Math.max(190, Math.round(fs * (n * 1.08 + 2.6))));
    t.sign.textContent = text;
    t.sign.style.fontSize = px(fs);
    t.sign.style.lineHeight = px(signH);

    bw = Math.min(T.btnW, Math.floor((availW - bGap * (nb - 1)) / nb));
    bw = Math.max(82, bw);
    btnH = Math.min(T.btnH, Math.max(72, Math.round(bw * 0.82)));
    if (availH < 440) {
      btnH = Math.min(btnH, Math.max(66, availH - signH - pillH - 36));
    }

    topY = sf.t + clamp((availH - skyReserve) * 0.06, 6, 22);
    btnY = topY + signH + clamp((availH * 0.03), 10, 22);
    pillY = H - sf.b - pillH - CREDIT_H - (availH >= 520 ? 6 : 2);
    if (btnY + btnH + 10 > pillY) {
      btnY = Math.max(topY + signH + 8, pillY - btnH - 10);
    }

    place(t.sign, sf.l + (availW - signW) / 2, topY, signW, signH);

    var rowW = bw * nb + bGap * (nb - 1);
    var bx = sf.l + (availW - rowW) / 2;
    place(t.play, bx, btnY, bw, btnH); bx += bw + bGap;
    t.missions.style.display = hasM ? '' : 'none';
    if (hasM) { place(t.missions, bx, btnY, bw, btnH); bx += bw + bGap; }
    place(t.shelf, bx, btnY, bw, btnH);

    lblFs = clamp(Math.round(Math.min(bw * 0.145, btnH * 0.165)), 12, 19);
    t.play.lblEl.style.fontSize = px(lblFs);
    t.missions.lblEl.style.fontSize = px(lblFs);
    t.shelf.lblEl.style.fontSize = px(lblFs);

    pillW = Math.min(T.nameW, availW);
    place(t.bottomPill, sf.l + (availW - pillW) / 2, pillY, pillW, pillH);
    t.input.style.fontSize = px(clamp(pillH * 0.34, 13, 17));
    place(t.foot, sf.l, pillY + pillH + 2, availW, CREDIT_H);
    t.foot.style.lineHeight = px(CREDIT_H);
    t.foot.style.fontSize = px(12);
    if (t.input.value !== S.name && !S.composing && document.activeElement !== t.input) { t.input.value = S.name; }
  }

  /* ---------- 보관함 ---------- */
  function buildShelf() {
    var el = S.screens.shelf, r;
    S.shelf = { slots: [], planks: [], cols: SLOT_COLS, pick: null, undo: null, undoTimer: 0, thumbs: {}, queue: [], queueTimer: 0, bounce: -1, closeBtn: null, banner: null };
    for (r = 0; r < MAX_PLANKS; r++) { S.shelf.planks.push(make('div', 'hm-plank', el)); }
    S.shelf.closeBtn = button(el, 'hm-gray hm-round', ICONS.close, '닫기', closeShelf);
  }
  function openShelf(pickMode, pending) {
    S.shelf.pick = pickMode ? pending : null;
    S.shelf.undo = null;
    showScreen('shelf');
    rebuildSlots();
  }
  function closeShelf() {
    var sh = S.shelf, list, m, n;
    if (sh.undoTimer) { clearTimeout(sh.undoTimer); sh.undoTimer = 0; }
    sh.undo = null; sh.pick = null;
    list = S.store.list(); m = S.store.meta();
    if (list[m.cur] && list[m.cur].state !== 'empty') { showScreen('title'); return; }
    n = newestOk(list);
    if (n >= 0) { emit({ kind: 'open', n: n }); return; }
    if (isAllEmpty(list)) { openNewBoard(-1, 'title', true); return; }
    showScreen('title');
  }
  function isAllEmpty(list) {
    var i;
    for (i = 0; i < list.length; i++) { if (list[i].state !== 'empty') { return false; } }
    return true;
  }

  function layoutShelf() {
    var sh = S.shelf, T = S.tier, W = S.w, H = S.h, sf = S.safe, availW = W - sf.l - sf.r;
    var closeS = T.close, g = T.slotGap, cols = (S.profile === 'phone-portrait') ? 2 : SLOT_COLS, rows = SLOTS / cols;
    var topPad = sf.t + closeS + 6, cw, ch, gridW, x0, y0, r, i, pl;
    sh.cols = cols;
    cw = Math.min(cols === 2 ? 200 : T.slotW, (availW - g * (cols - 1)) / cols);
    ch = Math.min(T.slotH, cw * 1.15, (H - topPad - sf.b - g * (rows - 1) - 12) / rows);
    gridW = cw * cols + g * (cols - 1);
    x0 = sf.l + (availW - gridW) / 2;
    y0 = topPad + Math.max(2, (H - topPad - sf.b - (ch * rows + g * (rows - 1)) - 8) / 2);
    sh.cw = cw; sh.ch = ch; sh.x0 = x0; sh.y0 = y0; sh.g = g;
    for (r = 0; r < sh.planks.length; r++) {
      pl = sh.planks[r];
      pl.style.display = r < rows ? '' : 'none';
      if (r < rows) { place(pl, x0 - 6, y0 + r * (ch + g) + ch - 4, gridW + 12, 10); }
    }
    place(sh.closeBtn, W - sf.r - closeS, sf.t, closeS, closeS);
    for (i = 0; i < sh.slots.length; i++) { placeSlot(sh.slots[i], i); }
    if (sh.banner) { place(sh.banner, sf.l, sf.t, closeS, closeS); }
    scheduleThumbs();
  }
  function placeSlot(s, i) {
    var sh = S.shelf, cols = sh.cols || SLOT_COLS, col = i % cols, row = (i - col) / cols;
    place(s.el, sh.x0 + col * (sh.cw + sh.g), sh.y0 + row * (sh.ch + sh.g), sh.cw, sh.ch);
    if (s.copyBtn) { place(s.copyBtn, sh.cw - SLOT_BTN - 4, sh.ch - SLOT_BTN - 4, SLOT_BTN, SLOT_BTN); }
    if (s.aux) { var a = Math.min(48, sh.cw * 0.5); place(s.aux, (sh.cw - a) / 2, (sh.ch - a) / 2, a, a); }
  }

  function rebuildSlots() {
    var sh = S.shelf, el = S.screens.shelf, list = S.store.list(), m = S.store.meta(), i, k;
    for (i = 0; i < sh.slots.length; i++) { el.removeChild(sh.slots[i].el); }
    sh.slots = [];
    for (i = 0; i < SLOTS; i++) { sh.slots.push(makeSlot(el, i, list[i], m.cur)); }
    if (sh.banner) { el.removeChild(sh.banner); sh.banner = null; }
    if (sh.pick) {
      sh.banner = make('div', 'hm-btn hm-wiggle', el); make('div', 'hm-face', sh.banner); sh.banner.insertAdjacentHTML('beforeend', ICONS.trash);
    }
    k = sh.bounce; sh.bounce = -1;
    if (k >= 0 && sh.slots[k]) { setClass(sh.slots[k].el, 'hm-bounce', true); }
    layoutShelf();
  }

  function makeSlot(parent, n, info, cur) {
    var sh = S.shelf, s = { el: make('div', 'hm-slot', parent), copyBtn: null, aux: null, canvas: null, n: n, state: info.state, t: info.t };
    if (info.state === 'ok') {
      s.canvas = make('canvas', '', s.el);
      make('div', 'hm-fill', s.el);
      if (n === cur) { s.el.className += ' hm-cur'; }
      bindPress(s.el, { tap: function () { if (!sh.pick) { emit({ kind: 'open', n: n }); } }, long: function () { removeSlot(n); } });
      if (!sh.pick) { s.copyBtn = button(s.el, 'hm-round', ICONS.copy, '복사', function () { copySlot(n); }); }
    } else if (info.state === 'empty') {
      s.el.className += ' hm-empty';
      s.el.insertAdjacentHTML('beforeend', ICONS.plus);
      bindTap(s.el, function () { if (!sh.pick) { openNewBoard(n, 'shelf', false); } });
      if (sh.undo && sh.undo.n === n) { s.aux = button(s.el, 'hm-round hm-orange', '<img class="hm-btn-ic" src="./assets/ico-undo.png" alt="">', '되돌리기', undoRemove); }
    } else {
      s.el.className += ' hm-dead';
      s.el.insertAdjacentHTML('beforeend', info.state === 'newer' ? ICONS.lock : ICONS.broken);
      make('div', 'hm-fill', s.el);
      bindPress(s.el, { long: function () { removeSlot(n); } });
    }
    if (sh.pick && info.state !== 'empty') {
      s.aux = button(s.el, 'hm-round hm-wiggle', ICONS.trash, '비우기', function () { clearForPending(n); });
    }
    return s;
  }

  function removeSlot(n) {
    var sh = S.shelf;
    S.store.remove(n);
    sh.undo = { n: n };
    if (sh.undoTimer) { clearTimeout(sh.undoTimer); }
    sh.undoTimer = setTimeout(function () { sh.undoTimer = 0; sh.undo = null; if (S.open && S.screen === 'shelf') { rebuildSlots(); } }, UNDO_MS);
    rebuildSlots();
  }
  function undoRemove() {
    var sh = S.shelf;
    S.store.restore();
    sh.undo = null;
    if (sh.undoTimer) { clearTimeout(sh.undoTimer); sh.undoTimer = 0; }
    rebuildSlots();
  }
  function copySlot(n) {
    var sh = S.shelf, n2;
    if (S.store.firstEmpty() < 0) { sh.pick = { kind: 'copy', n: n }; rebuildSlots(); return; }
    n2 = S.store.copy(n);
    sh.bounce = n2; rebuildSlots();
  }
  function clearForPending(n) {
    var sh = S.shelf, p = sh.pick, n2;
    S.store.remove(n);
    sh.pick = null; sh.undo = null;
    if (p && p.kind === 'new') { emit({ kind: 'new', n: n, boardId: p.boardId }); return; }
    if (p && p.kind === 'copy') { n2 = S.store.copy(p.n); sh.bounce = n2; }
    rebuildSlots();
  }

  function scheduleThumbs() {
    var sh = S.shelf, i, s, key, c;
    sh.queue = [];
    for (i = 0; i < sh.slots.length; i++) {
      s = sh.slots[i];
      if (!s.canvas) { continue; }
      key = Math.round(sh.cw) + 'x' + Math.round(sh.ch) + '@' + s.t + '@' + S.dpr;
      c = sh.thumbs[s.n];
      if (c && c.key === key) { blit(s, c.canvas); } else { sh.queue.push({ slot: s, key: key }); }
    }
    if (sh.queue.length && !sh.queueTimer) { sh.queueTimer = setTimeout(drawNextThumb, 0); }
  }
  function blit(slot, src) {
    var c = slot.canvas, g;
    c.width = src.width; c.height = src.height;
    g = c.getContext('2d'); g.drawImage(src, 0, 0);
  }
  function drawNextThumb() {
    var sh = S.shelf, job, w, h, cv, r;
    sh.queueTimer = 0;
    if (!S.open || S.screen !== 'shelf') { return; }
    job = sh.queue.shift();
    if (!job) { return; }
    if (job.slot.el.parentNode) {
      w = Math.max(10, sh.cw - 8); h = Math.max(10, sh.ch - 8);
      cv = sizedCanvas(w, h);
      r = S.store.read(job.slot.n);
      if (r && r.state === 'ok' && r.work) { try { window.TrainDraw.thumb(r.work, cv.ctx, w, h); } catch (err) {} }
      sh.thumbs[job.slot.n] = { key: job.key, canvas: cv.canvas };
      blit(job.slot, cv.canvas);
    }
    if (sh.queue.length) { sh.queueTimer = setTimeout(drawNextThumb, 16); }
  }

  /* ---------- 새 판 고르기 ---------- */
  function buildNewBoard() {
    var el = S.screens.newboard, boards = window.TrainBoards.list(), nb = { cards: [], sel: 0, slot: -1, from: 'title', hideX: false, okBtn: null, xBtn: null }, i;
    for (i = 0; i < boards.length; i++) { nb.cards.push(makeCard(el, boards[i], i)); }
    nb.okBtn = button(el, 'hm-green hm-round hm-pulse', ICONS.check, '확인', confirmNewBoard);
    nb.xBtn = button(el, 'hm-gray hm-round', ICONS.close, '돌아가기', backFromNewBoard);
    S.nb = nb;
  }
  function makeCard(parent, board, i) {
    var c = { id: board.id, board: board, el: make('div', 'hm-card', parent), canvas: null, ctx: null, base: null, w: 0, h: 0, path: null };
    c.canvas = make('canvas', '', c.el);
    c.el.insertAdjacentHTML('beforeend', '<div class="hm-check">' + ICONS.check + '</div>');
    bindTap(c.el, function () { selectCard(i); });
    return c;
  }
  function openNewBoard(slot, from, hideX) {
    var nb = S.nb;
    nb.slot = slot; nb.from = from; nb.hideX = hideX; nb.sel = 0;
    S.screens.newboard.className = 'hm-screen hm-dim';
    showScreen('newboard');
  }
  function selectCard(i) {
    var nb = S.nb, k;
    nb.sel = i;
    for (k = 0; k < nb.cards.length; k++) { setClass(nb.cards[k].el, 'hm-sel', k === i); }
    for (k = 0; k < nb.cards.length; k++) { drawCard(nb.cards[k], 0); }
  }
  function backFromNewBoard() { showScreen(S.nb.from === 'shelf' ? 'shelf' : 'title'); if (S.screen === 'shelf') { rebuildSlots(); } }
  function confirmNewBoard() {
    var nb = S.nb, id = nb.cards[nb.sel].id, n = nb.slot;
    if (n < 0) { n = S.store.firstEmpty(); }
    if (n < 0) { openShelf(true, { kind: 'new', boardId: id }); return; }
    emit({ kind: 'new', n: n, boardId: id });
  }

  function layoutNewBoard() {
    var nb = S.nb, T = S.tier, W = S.w, H = S.h, sf = S.safe, availW = W - sf.l - sf.r;
    var g = T.cardGap, ok = T.ok, xs = T.x, cols = (S.profile === 'phone-portrait') ? 2 : 4, rows = Math.ceil(nb.cards.length / cols);
    var availGridH = H - sf.t - sf.b - ok - T.okBottom - 16, cw, ch, top, x0, i, col, row, c, inner, hasX;
    if (cols === 2) {
      cw = Math.min(200, (availW - g) / 2);
      ch = Math.min(cw * 1.05, (availGridH - g * (rows - 1)) / rows);
      top = sf.t + Math.max(8, (availGridH - (ch * rows + g * (rows - 1))) / 2);
    } else {
      var f = Math.min(1, (availW - (cols - 1) * g) / (cols * T.cardW), availGridH / T.cardH);
      cw = T.cardW * f; ch = T.cardH * f; top = Math.max(sf.t + 6, T.cardTop);
      if (top + ch + ok + T.okBottom + sf.b + 8 > H) { top = Math.max(sf.t + 6, H - sf.b - ch - ok - T.okBottom - 8); }
    }
    x0 = sf.l + (availW - (cw * cols + g * (cols - 1))) / 2;
    for (i = 0; i < nb.cards.length; i++) {
      c = nb.cards[i];
      col = i % cols; row = (i - col) / cols;
      place(c.el, x0 + col * (cw + g), top + row * (ch + g), cw, ch);
      setClass(c.el, 'hm-sel', i === nb.sel);
      inner = { w: Math.max(10, cw - 12), h: Math.max(10, ch - 12) };
      if (c.w !== inner.w || c.h !== inner.h || c.dpr !== S.dpr) { prepareCard(c, inner.w, inner.h); }
      drawCard(c, 0);
    }
    place(nb.okBtn, (W - ok) / 2, H - sf.b - ok - T.okBottom, ok, ok);
    hasX = !nb.hideX;
    nb.xBtn.style.display = hasX ? '' : 'none';
    place(nb.xBtn, sf.l + 4, H - sf.b - xs - T.okBottom, xs, xs);
  }
  function prepareCard(c, w, h) {
    var cv = sizedCanvas(w, h), p = c.board.p || [], minX = 1e9, maxX = -1e9, minY = 1e9, maxY = -1e9, i, cols, rows, z, ox, oy, def, pts, k;
    c.w = w; c.h = h; c.dpr = S.dpr;
    window.TrainDraw.thumb(c.board, cv.ctx, w, h);
    if (!p.length) { drawPlus(cv.ctx, w, h); }
    c.base = cv.canvas;
    c.canvas.width = Math.round(w * S.dpr); c.canvas.height = Math.round(h * S.dpr);
    c.ctx = c.canvas.getContext('2d');
    def = CARD_PATHS[c.id]; c.path = null;
    if (!def) { return; }
    for (i = 0; i + 3 < p.length; i += 4) { minX = Math.min(minX, p[i]); maxX = Math.max(maxX, p[i]); minY = Math.min(minY, p[i + 1]); maxY = Math.max(maxY, p[i + 1]); }
    cols = maxX - minX + 3; rows = maxY - minY + 3;
    z = Math.min(w / cols, h / rows); ox = (w - cols * z) / 2; oy = (h - rows * z) / 2;
    pts = [];
    for (k = 0; k < def.pts.length; k++) { pts.push({ x: ox + (def.pts[k][0] + BOARD_CENTER - minX + 1.5) * z, y: oy + (def.pts[k][1] + BOARD_CENTER - minY + 1.5) * z }); }
    c.path = buildPath(pts, def.closed, z);
  }
  function drawPlus(g, w, h) {
    var s = Math.min(w, h) * 0.42, x = (w - s) / 2, y = (h - s) / 2;
    g.save(); g.setLineDash && g.setLineDash([8, 6]); g.strokeStyle = 'rgba(255,255,255,0.85)'; g.lineWidth = 4; g.strokeRect(x, y, s, s); g.restore();
    g.strokeStyle = '#fff'; g.lineWidth = 7; g.lineCap = 'round'; g.beginPath(); g.moveTo(w / 2, y + s * 0.25); g.lineTo(w / 2, y + s * 0.75); g.moveTo(x + s * 0.25, h / 2); g.lineTo(x + s * 0.75, h / 2); g.stroke();
  }

  function buildPath(pts, closed, z) {
    var segs = [], total = 0, i, a, b, n = pts.length, last = closed ? n : n - 1, len;
    for (i = 0; i < last; i++) {
      a = pts[i]; b = pts[(i + 1) % n]; len = Math.sqrt((b.x - a.x) * (b.x - a.x) + (b.y - a.y) * (b.y - a.y));
      segs.push({ ax: a.x, ay: a.y, dx: (b.x - a.x) / (len || 1), dy: (b.y - a.y) / (len || 1), len: len, start: total });
      total += len;
    }
    return { segs: segs, total: total, closed: closed, z: z };
  }
  var tmpPt = { x: 0, y: 0, a: 0 };
  function pathAt(path, s) {
    var tot = path.total, segs = path.segs, i, g, dir = 1, m;
    if (path.closed) { s = ((s % tot) + tot) % tot; }
    else { m = ((s % (2 * tot)) + 2 * tot) % (2 * tot); if (m > tot) { m = 2 * tot - m; dir = -1; } s = m; }
    for (i = segs.length - 1; i > 0; i--) { if (segs[i].start <= s) { break; } }
    g = segs[i];
    tmpPt.x = g.ax + g.dx * (s - g.start); tmpPt.y = g.ay + g.dy * (s - g.start);
    tmpPt.a = Math.atan2(g.dy * dir, g.dx * dir);
    return tmpPt;
  }
  function drawCard(c, tSec) {
    var g = c.ctx, p, z, sel = S.nb.cards[S.nb.sel] === c, back = 0.8, dz;
    if (!g || !c.base) { return; }
    g.setTransform(1, 0, 0, 1, 0, 0); g.drawImage(c.base, 0, 0);
    if (!sel || !c.path) { return; }
    g.setTransform(S.dpr, 0, 0, S.dpr, 0, 0);
    z = c.path.z; dz = z * 1.1;
    p = pathAt(c.path, tSec * CARD_TRAIN_CELLS * z - z * back);
    window.TrainDraw.drawVehicle(g, 'car1', p.x, p.y, p.a, dz);
    p = pathAt(c.path, tSec * CARD_TRAIN_CELLS * z);
    window.TrainDraw.drawVehicle(g, 'steam', p.x, p.y, p.a, dz);
  }

  function startLoop() {
    if (S.rafId) { return; }
    S.lastMs = 0;
    S.rafId = requestAnimationFrame(tick);
  }
  function stopLoop() { if (S.rafId) { cancelAnimationFrame(S.rafId); S.rafId = 0; } }
  var elapsedSec = 0;
  function tick(ms) {
    var dt = S.lastMs ? Math.min(0.05, (ms - S.lastMs) / 1000) : 0;
    S.lastMs = ms; S.rafId = 0;
    if (!S.open) { return; }
    elapsedSec += dt;
    if (S.screen === 'newboard') { drawCard(S.nb.cards[S.nb.sel], elapsedSec); }
    S.rafId = requestAnimationFrame(tick);
  }

  function ensureBuilt() {
    var names = ['title', 'shelf', 'newboard'], i, e;
    if (S.rootEl) { return; }
    S.rootEl = make('div', 'hm-root', document.body);
    for (i = 0; i < names.length; i++) { e = make('div', 'hm-screen', S.rootEl); e.hidden = true; S.screens[names[i]] = e; }
    S.screens.newboard.className = 'hm-screen hm-dim';
    S.screens.shelf.className = 'hm-screen hm-shelf';
    buildTitle(); buildShelf(); buildNewBoard();
    hookSpritesReady();
    window.addEventListener('resize', onResize);
    window.addEventListener('orientationchange', onResize);
  }
  function onResize() { if (S.open) { layout(); } }

  function open(store, onChoose, opt) {
    S.store = store; S.onChoose = onChoose; S.opt = opt || {};
    ensureBuilt();
    hookSpritesReady();
    S.name = (store.meta().name || '').slice(0, NAME_MAX);
    S.title.input.value = S.name;
    S.rootEl.hidden = false; S.open = true;
    showScreen('title');
    if (S.opt.start === 'shelf') { openShelf(false, null); }
    else if (S.opt.start === 'newboard') { openNewBoard(-1, 'title', false); }
  }
  function close() {
    var sh = S.shelf;
    S.open = false;
    stopLoop();
    if (S.rootEl) { S.rootEl.hidden = true; }
    if (sh && sh.undoTimer) { clearTimeout(sh.undoTimer); sh.undoTimer = 0; }
    if (S.title && document.activeElement === S.title.input) { S.title.input.blur(); }
  }

  root.TrainHome = { open: open, close: close, resize: onResize, isOpen: function () { return S.open; } };
})(typeof self !== 'undefined' ? self : this);
