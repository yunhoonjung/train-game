/* 첫 화면, 작품 보관함, 새 판 고르기, 이름표(묶음 I, SPEC 3-4, 3-5). 화면을 만들고 고르는 일만 하고, 놀이 화면을 직접 열지 않는다.
   전역: window.TrainHome. 스타일은 css/home.css(클래스 hm-).
   공개 함수
     open(store, onChoose, opt)  첫 화면을 띄운다. store: TrainStore.open 결과(list, read, write 말고 remove, restore, copy, firstEmpty, meta, setMeta를 씀)
        onChoose(action): 사용자가 고른 일을 알린다. 이어서 TrainHome.close()는 받는 쪽이 부른다
          {kind:'open', n}               n번 칸 작품을 연다(놀기로 마지막 작품, 보관함에서 한 칸)
          {kind:'new', n, boardId}       n번 빈 칸에 boardId('eight'|'ring'|'scurve'|'empty') 판을 새로 만들어 연다
          {kind:'missions'}              미션 버튼(opt.missions가 true일 때만 보임)
        opt = {missions: false, start: 'shelf'|'newboard'(생략하면 첫 화면)}
     close()            화면을 숨기고 움직임을 멈춘다.   isOpen() -> 보이는가
     resize()           화면 크기가 바뀌었을 때 다시 배치한다(열려 있는 동안 window resize도 스스로 듣는다)
   화면: 'title' 첫 화면, 'shelf' 보관함, 'newboard' 새 판 고르기. 한 번에 하나만 보인다.
   누름: pointer 이벤트. 짧게 눌렀다 뗄 때만 동작(TAP_MAX_MS). 둘째 손가락과 오래 닿은 손가락은 무시. 접촉 폭으로 거르지 않는다.
   그리기 순서: 첫 화면 배경은 크기가 바뀔 때만 한 번 그려 두고, 매 프레임은 기차만 얹는다. 새 판 카드도 그림은 한 번, 선택 카드만 움직인다.
   의존: TrainStore(인자로 받음), TrainBoards(list/get), TrainDraw(thumb, drawVehicle) */
(function (root) {
  'use strict';

  // ---- 기준값(SPEC 3-4, 3-5의 크기표. 화면 높이로 층을 고르고 폭이 모자라면 줄인다) ----
  var TIERS = [
    { minH: 620, title: 72, btnW: 280, btnH: 220, nameW: 360, nameH: 64, cardW: 280, cardH: 300, cardGap: 20, cardTop: 180, ok: 96, x: 72, okBottom: 40, slotW: 230, slotH: 250, slotGap: 16, close: 72 },
    { minH: 320, title: 40, btnW: 180, btnH: 130, nameW: 280, nameH: 48, cardW: 183, cardH: 200, cardGap: 12, cardTop: 24, ok: 68, x: 52, okBottom: 10, slotW: 145, slotH: 136, slotGap: 10, close: 50 },
    { minH: 0, title: 32, btnW: 160, btnH: 104, nameW: 260, nameH: 48, cardW: 158, cardH: 150, cardGap: 12, cardTop: 20, ok: 60, x: 48, okBottom: 8, slotW: 125, slotH: 100, slotGap: 8, close: 46 }
  ];
  var PROFILE_SAFE = {
    'phone-portrait':   { l: 10, r: 10, t: 8, b: 16 },
    'phone-landscape':  { l: 12, r: 12, t: 8, b: 6 },
    'tablet-portrait':  { l: 28, r: 28, t: 8, b: 18 },
    'tablet-landscape': { l: 30, r: 30, t: 8, b: 16 }
  };
  var WIDE_PHONE_MIN_W = 740, WIDE_PHONE_BEZEL_X = 44;
  var DPR_MAX = 1.5;               // 화면 배율 상한
  var TAP_MAX_MS = 450;            // 이보다 오래 누르면 톡으로 치지 않음
  var TAP_SLOP_PX = 22;            // 누른 자리에서 이만큼 넘게 움직이면 톡 아님
  var LONG_MS = 800;               // 슬롯 길게 누르기(지우기). css .hm-holding의 800ms와 같아야 함
  var UNDO_MS = 5000;              // 지운 뒤 되돌리기 버튼이 보이는 시간
  var NAME_MAX = 8;                // 이름 최대 글자
  var TITLE_DEFAULT = '기찻길 공작소', TITLE_SUFFIX = '의 기찻길', CREDIT = '© 2026 효효아빠';
  var SLOTS = 10, SLOT_COLS = 5, MAX_PLANKS = 5;
  var SLOT_BTN = 44;               // 복사 버튼 크기(보관함만 44)
  var TRAIN_SPEED = 0.16;          // 첫 화면 기차 속도(화면 폭/초)
  var CARD_TRAIN_CELLS = 1.6;      // 카드 기차 속도(칸/초)
  var BOARD_CENTER = 64;           // boards.js의 가운데 칸. 아래 CARD_PATHS 좌표는 가운데 기준 상대 칸
  var TAU = Math.PI * 2;

  // 새 판 카드 안 기차가 다니는 길(칸 중심, 가운데 기준 상대 칸). closed=false면 끝에서 되돌아옴. 판을 더하면 한 줄 더한다
  var CARD_PATHS = {
    eight: { closed: true, pts: [[-5, -2], [-1, -2], [-1, 0], [0, 0], [0, -2], [5, -2], [5, 2], [0, 2], [0, 0], [-1, 0], [-1, 2], [-5, 2]] },
    ring: { closed: true, pts: [[-2, -2], [2, -2], [3, -1], [3, 1], [2, 2], [-2, 2], [-3, 1], [-3, -1]] },
    scurve: { closed: false, pts: [[-6, 1], [-4, 1], [-4, -1], [-1, -1], [-1, 1], [1, 1], [1, -1], [3, -1], [3, 1], [6, 1]] }
  };

  // 그림 조각(그림 글 없이 알 수 있게). viewBox는 모두 48
  var ICONS = {
    play: '<svg viewBox="0 0 48 48"><path d="M14 8l28 16-28 16z" fill="#fff" stroke="#1f6b2a" stroke-width="3" stroke-linejoin="round"/></svg>',
    shelf: '<svg viewBox="0 0 48 48"><rect x="4" y="6" width="40" height="36" rx="3" fill="#a87238" stroke="#5e3d1b" stroke-width="2.5"/><rect x="8" y="10" width="32" height="12" fill="#6e4a2a"/><rect x="8" y="26" width="32" height="12" fill="#6e4a2a"/><rect x="10" y="12" width="5" height="10" fill="#e53935"/><rect x="16" y="14" width="5" height="8" fill="#1e88e5"/><rect x="22" y="11" width="5" height="11" fill="#fdd835"/><rect x="28" y="13" width="5" height="9" fill="#43a047"/><rect x="11" y="28" width="6" height="10" fill="#ab47bc"/><rect x="18" y="30" width="5" height="8" fill="#ff9800"/><rect x="25" y="27" width="6" height="11" fill="#26c6da"/></svg>',
    flag: '<svg viewBox="0 0 48 48"><rect x="9" y="5" width="4" height="38" rx="2" fill="#6b4423"/><path d="M13 7h26l-7 8 7 8H13z" fill="#e53935" stroke="#8e1b19" stroke-width="2" stroke-linejoin="round"/></svg>',
    pencil: '<svg viewBox="0 0 48 48"><path d="M33 6l9 9-24 24-12 3 3-12z" fill="#ffd740" stroke="#8d6e4a" stroke-width="3" stroke-linejoin="round"/><path d="M6 42l3-12 9 9z" fill="#f5deb3"/></svg>',
    check: '<svg viewBox="0 0 48 48"><path d="M10 25l9 9 19-21" fill="none" stroke="#fff" stroke-width="8" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    close: '<svg viewBox="0 0 48 48"><path d="M12 12l24 24M36 12L12 36" stroke="#4a5560" stroke-width="8" stroke-linecap="round"/></svg>',
    plus: '<svg class="hm-ic" viewBox="0 0 48 48"><path d="M24 8v32M8 24h32" stroke="#fff" stroke-width="7" stroke-linecap="round"/></svg>',
    lock: '<svg class="hm-ic" viewBox="0 0 48 48"><path d="M15 22v-6a9 9 0 0118 0v6" fill="none" stroke="#6c7782" stroke-width="5"/><rect x="10" y="22" width="28" height="20" rx="4" fill="#ffb300" stroke="#b46a0b" stroke-width="3"/><circle cx="24" cy="32" r="3.5" fill="#6b4423"/></svg>',
    broken: '<svg class="hm-ic" viewBox="0 0 48 48"><rect x="7" y="9" width="34" height="30" rx="4" fill="#e8e0cc" stroke="#9c927a" stroke-width="3"/><path d="M26 9l-6 11 8 4-7 15" fill="none" stroke="#e53935" stroke-width="4" stroke-linejoin="round"/></svg>',
    copy: '<svg viewBox="0 0 48 48"><rect x="6" y="6" width="24" height="28" rx="3" fill="#fff" stroke="#546e7a" stroke-width="3"/><rect x="18" y="14" width="24" height="28" rx="3" fill="#bbdefb" stroke="#546e7a" stroke-width="3"/></svg>',
    trash: '<svg viewBox="0 0 48 48"><path d="M10 14h28l-3 28H13z" fill="#ef5350" stroke="#8e1b19" stroke-width="3" stroke-linejoin="round"/><rect x="8" y="9" width="32" height="5" rx="2" fill="#8e1b19"/><rect x="19" y="5" width="10" height="5" rx="2" fill="#8e1b19"/><path d="M18 20v16M24 20v16M30 20v16" stroke="#fff" stroke-width="3" stroke-linecap="round"/></svg>',
    undo: '<svg viewBox="0 0 48 48"><path d="M16 12L6 22l10 10" fill="none" stroke="#1565c0" stroke-width="6" stroke-linecap="round" stroke-linejoin="round"/><path d="M8 22h22a10 10 0 010 20H18" fill="none" stroke="#1565c0" stroke-width="6" stroke-linecap="round"/></svg>',
    sparkle: '<svg class="hm-ic" viewBox="0 0 48 48"><path d="M24 6l4 14 14 4-14 4-4 14-4-14-14-4 14-4z" fill="#ffd740" stroke="#b8741a" stroke-width="2" stroke-linejoin="round"/></svg>'
  };

  // ---- 상태(한 곳에만 둔다) ----
  var S = {
    store: null, onChoose: null, opt: null, open: false,
    screen: 'title',                    // 'title' | 'shelf' | 'newboard'
    tier: TIERS[0], profile: 'tablet-landscape', safe: { l: 30, r: 30, t: 8, b: 16 }, w: 0, h: 0, dpr: 1,
    name: '',                           // 저장된 이름(최대 8자)
    composing: false,
    rootEl: null, screens: {},          // screens.title/shelf/newboard = 화면 div
    title: null,                        // 첫 화면 요소와 배경 캐시
    shelf: null,                        // 보관함 상태 {slots[], pick, undo, thumbs}
    nb: null,                           // 새 판 상태 {cards[], sel, slot, from, hideX}
    rafId: 0, lastMs: 0, trainX: 0
  };

  /* ---------- 작은 도구 ---------- */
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
  function sizedCanvas(cssW, cssH) {      // 화면 배율을 곱한 캔버스와 CSS px 좌표로 그리는 ctx
    var c = document.createElement('canvas'), g;
    c.width = Math.max(1, Math.round(cssW * S.dpr)); c.height = Math.max(1, Math.round(cssH * S.dpr));
    g = c.getContext('2d'); g.setTransform(S.dpr, 0, 0, S.dpr, 0, 0);
    return { canvas: c, ctx: g };
  }

  /* 짧게 눌렀다 뗄 때만 handlers.tap, 오래 누르면 handlers.long(있을 때). 첫 손가락(isPrimary)만 본다.
     한 요소에서 한 번에 한 손가락만 추적하므로 손바닥이나 둘째 손가락은 자연히 무시된다 */
  function bindPress(el, handlers) {
    var cur = null;                      // {id, t, x, y, timer, fired}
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
      try { el.setPointerCapture(e.pointerId); } catch (err) { /* 캡처 실패는 무시 */ }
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

  function button(parent, cls, icon, label, fn) {   // 입체 버튼 하나(.hm-btn > .hm-face + svg)
    var b = make('div', 'hm-btn ' + cls, parent);
    b.setAttribute('role', 'button'); b.setAttribute('aria-label', label);
    make('div', 'hm-face', b);
    b.insertAdjacentHTML('beforeend', icon);
    bindTap(b, fn);
    b.addEventListener('pointerdown', function (e) { e.stopPropagation(); });   // 칸 안의 버튼이 칸의 길게 누르기를 시작하지 않게
    return b;
  }
  function emit(action) { if (S.onChoose) { S.onChoose(action); } }

  /* ---------- 화면 전환 ---------- */
  function showScreen(name) {
    var k;
    S.screen = name;
    for (k in S.screens) { if (S.screens.hasOwnProperty(k)) { S.screens[k].hidden = (k !== name); } }
    if (name === 'newboard' && S.nb.from === 'title') { S.screens.title.hidden = false; }   // 어둡게 깔린 뒤로 첫 화면이 비침
    stopLoop();
    layout();
    if (name === 'title' || name === 'newboard') { startLoop(); }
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
    t.bg = make('canvas', 'hm-bg', el);
    t.sign = make('div', 'hm-sign', el);
    t.postL = make('div', 'hm-post', el); t.postR = make('div', 'hm-post', el);
    t.nameBox = make('div', 'hm-name', el);
    t.nameBox.insertAdjacentHTML('beforeend', ICONS.pencil);
    t.input = make('input', '', t.nameBox);
    t.input.type = 'text'; t.input.setAttribute('autocomplete', 'off'); t.input.setAttribute('autocapitalize', 'off');
    t.input.setAttribute('spellcheck', 'false'); t.input.setAttribute('aria-label', '이름');
    t.input.addEventListener('compositionstart', function () { S.composing = true; });
    t.input.addEventListener('compositionend', function () { S.composing = false; commitName(); });
    t.input.addEventListener('input', function (e) { if (!S.composing && !e.isComposing) { commitName(); } });
    t.input.addEventListener('change', commitName);
    t.input.addEventListener('blur', commitName);
    t.input.addEventListener('keydown', function (e) { if (e.keyCode === 13) { t.input.blur(); } });
    t.play = button(el, 'hm-green hm-pulse', ICONS.play, '놀기', onPlay);
    t.shelf = button(el, 'hm-orange', ICONS.shelf, '보관함', function () { openShelf(false, null); });
    t.missions = button(el, 'hm-round', ICONS.flag, '미션', function () { emit({ kind: 'missions' }); });
    t.foot = make('div', 'hm-foot', el); t.foot.textContent = CREDIT;
    t.cache = null;               // {w, h, dpr, canvas}: 크기가 바뀔 때만 다시 그리는 배경
    S.title = t;
  }

  function commitName() {              // 입력 칸 -> 이름 저장, 제목 갱신. 조합 중에는 자르지 않는다
    var t = S.title, v = t.input.value;
    if (S.composing) { return; }
    if (v.length > NAME_MAX) { v = v.slice(0, NAME_MAX); t.input.value = v; }
    v = v.replace(/^\s+|\s+$/g, '');
    if (v !== S.name) { S.name = v; S.store.setMeta({ name: v }); }
    layoutTitle(true);
  }
  function onPlay() {                  // 마지막 작품, 없으면 8자 판을 첫 빈 칸에
    var st = S.store, m = st.meta(), list = st.list(), n;
    if (list[m.cur] && list[m.cur].state === 'ok') { emit({ kind: 'open', n: m.cur }); return; }
    n = newestOk(list);
    if (n >= 0) { emit({ kind: 'open', n: n }); return; }
    n = st.firstEmpty();
    emit({ kind: 'new', n: n < 0 ? 0 : n, boardId: 'eight' });
  }
  function newestOk(list) {            // 가장 최근에 저장한 정상 작품 칸, 없으면 -1
    var best = -1, bestT = -1, i;
    for (i = 0; i < list.length; i++) { if (list[i].state === 'ok' && list[i].t > bestT) { best = i; bestT = list[i].t; } }
    return best;
  }

  function layoutTitle(keepBg) {
    var t = S.title, T = S.tier, W = S.w, H = S.h, sf = S.safe, availW = W - sf.l - sf.r, availH = H - sf.t - sf.b;
    var text, n, fs, signW, signH, nameH = T.nameH, btnH = T.btnH, footH = 16, total, gap, y, bw, bx, pw, hasM = !!S.opt.missions, nb = hasM ? 3 : 2, bGap = availW < 420 ? 12 : 24;
    text = S.name ? S.name + TITLE_SUFFIX : TITLE_DEFAULT;
    n = text.length;
    fs = Math.min(T.title, (availW * 0.94) / (n * 1.05 + 1.6));
    signH = fs * 1.5; signW = fs * (n * 1.05 + 1.6);
    t.sign.textContent = text; t.sign.style.fontSize = px(fs); t.sign.style.lineHeight = px(signH - 8);
    bw = Math.min(T.btnW, (availW - bGap * (nb - 1)) / nb);
    btnH = Math.min(T.btnH, Math.max(88, bw * 1.15));
    total = signH + nameH + btnH;
    gap = clamp((availH - total - footH - 12) / 4, 4, 40);
    y = sf.t + gap;
    place(t.sign, sf.l + (availW - signW) / 2, y, signW, signH);
    place(t.postL, W / 2 - signW * 0.3, y + signH, 10, gap * 0.5 + 4); place(t.postR, W / 2 + signW * 0.3 - 10, y + signH, 10, gap * 0.5 + 4);
    y += signH + gap;
    pw = Math.min(T.nameW, availW);
    place(t.nameBox, sf.l + (availW - pw) / 2, y, pw, nameH);
    t.input.style.fontSize = px(nameH * 0.45);
    if (t.input.value !== S.name && !S.composing && document.activeElement !== t.input) { t.input.value = S.name; }
    y += nameH + gap;
    bx = sf.l + (availW - (bw * nb + bGap * (nb - 1))) / 2;
    place(t.play, bx, y, bw, btnH); bx += bw + bGap;
    place(t.shelf, bx, y, bw, btnH); bx += bw + bGap;
    t.missions.style.display = hasM ? '' : 'none';
    place(t.missions, bx, y, bw, btnH);
    t.foot.style.top = px(H - sf.b - footH - 2); t.foot.style.fontSize = px(Math.max(11, Math.min(15, H * 0.02)));
    if (!keepBg) { sizeTitleBg(); }
  }

  /* 배경은 크기가 바뀔 때만 오프스크린에 그려 두고 프레임마다 복사한다 */
  function sizeTitleBg() {
    var t = S.title, W = S.w, H = S.h, c = t.bg;
    c.width = Math.round(W * S.dpr); c.height = Math.round(H * S.dpr);
    t.cache = sizedCanvas(W, H);
    paintTitleBg(t.cache.ctx, W, H);
    if (S.trainX < 0) { S.trainX = W * 0.62; }
    t.tz = Math.max(40, H * 0.17);            // 기차 칸 크기(px)
    t.ty = H * 0.87;                          // 선로 높이(px)
    paintTrack(t.cache.ctx, W, t.ty, t.tz);
    drawTitleFrame();
  }
  function paintTitleBg(c, W, H) {
    var g, hy = H * 0.5, i, x, r;
    g = c.createLinearGradient(0, 0, 0, hy); g.addColorStop(0, '#5fb4ec'); g.addColorStop(1, '#bfe6fb');
    c.fillStyle = g; c.fillRect(0, 0, W, hy + 2);
    g = c.createRadialGradient(W * 0.12, H * 0.14, 2, W * 0.12, H * 0.14, H * 0.1);   // 해(왼쪽 위 빛)
    g.addColorStop(0, '#fffbe0'); g.addColorStop(0.5, '#ffe680'); g.addColorStop(1, 'rgba(255,230,128,0)');
    c.fillStyle = g; c.fillRect(0, 0, W * 0.4, H * 0.4);
    for (i = 0; i < 4; i++) { cloud(c, W * (0.2 + i * 0.24) + (i % 2) * 30, H * (0.1 + (i % 3) * 0.07), H * 0.045); }
    hill(c, W, hy, H * 0.14, 0.0021, '#7fc27a', '#5aa55a');
    hill(c, W, hy + H * 0.03, H * 0.09, 0.0033, '#93d37f', '#6dba63');
    g = c.createLinearGradient(0, hy, 0, H); g.addColorStop(0, '#9bd985'); g.addColorStop(1, '#6db75e');
    c.fillStyle = g; c.fillRect(0, hy + H * 0.07, W, H);
    for (i = 0; i < 14; i++) {       // 나무와 집(위치는 고정 규칙으로 흩뿌림)
      x = (i * 0.0713 + 0.03) % 1 * W; r = H * (0.045 + (i % 3) * 0.012);
      if (i % 5 === 4) { house(c, x, hy + H * (0.11 + (i % 2) * 0.03), r * 1.6); } else { tree(c, x, hy + H * (0.1 + (i % 4) * 0.035), r); }
    }
  }
  function cloud(c, x, y, r) {
    var i, o = [[0, 0, 1], [1.0, 0.2, 0.8], [-1.0, 0.25, 0.75], [0.4, -0.5, 0.7]];
    c.fillStyle = 'rgba(0,40,90,0.12)';
    for (i = 0; i < o.length; i++) { c.beginPath(); c.arc(x + o[i][0] * r + 4, y + o[i][1] * r + 6, o[i][2] * r, 0, TAU); c.fill(); }
    c.fillStyle = '#fff';
    for (i = 0; i < o.length; i++) { c.beginPath(); c.arc(x + o[i][0] * r, y + o[i][1] * r, o[i][2] * r, 0, TAU); c.fill(); }
  }
  function hill(c, W, y, amp, freq, c1, c2) {
    var x, g = c.createLinearGradient(0, y - amp, 0, y + amp);
    g.addColorStop(0, c1); g.addColorStop(1, c2);
    c.fillStyle = g; c.beginPath(); c.moveTo(0, y + amp * 2);
    for (x = 0; x <= W; x += 8) { c.lineTo(x, y - amp * (0.5 + 0.5 * Math.sin(x * freq * 2 + 1.3 * freq * 300))); }
    c.lineTo(W, y + amp * 2); c.closePath(); c.fill();
  }
  function tree(c, x, y, r) {
    c.fillStyle = 'rgba(20,60,30,0.25)'; c.beginPath(); c.ellipse ? c.ellipse(x + r * 0.5, y + r * 0.9, r * 0.9, r * 0.3, 0, 0, TAU) : c.arc(x + r * 0.5, y + r * 0.9, r * 0.6, 0, TAU); c.fill();
    c.fillStyle = '#8d6e4a'; c.fillRect(x - r * 0.12, y, r * 0.24, r * 0.9);
    c.fillStyle = '#2e8b4e'; c.beginPath(); c.arc(x, y - r * 0.1, r * 0.75, 0, TAU); c.fill();
    c.fillStyle = '#4cb96a'; c.beginPath(); c.arc(x - r * 0.2, y - r * 0.3, r * 0.5, 0, TAU); c.fill();
    c.fillStyle = 'rgba(255,255,255,0.28)'; c.beginPath(); c.arc(x - r * 0.35, y - r * 0.45, r * 0.2, 0, TAU); c.fill();
  }
  function house(c, x, y, s) {
    c.fillStyle = 'rgba(20,60,30,0.25)'; c.fillRect(x - s * 0.4 + 5, y + s * 0.4, s * 0.9, s * 0.18);
    c.fillStyle = '#f2e3c4'; c.fillRect(x - s * 0.4, y - s * 0.1, s * 0.8, s * 0.5);
    c.fillStyle = '#c9b48a'; c.fillRect(x + s * 0.25, y - s * 0.1, s * 0.15, s * 0.5);
    c.fillStyle = '#e0533d'; c.beginPath(); c.moveTo(x - s * 0.5, y - s * 0.1); c.lineTo(x, y - s * 0.55); c.lineTo(x + s * 0.5, y - s * 0.1); c.closePath(); c.fill();
    c.fillStyle = 'rgba(255,255,255,0.3)'; c.beginPath(); c.moveTo(x - s * 0.5, y - s * 0.1); c.lineTo(x, y - s * 0.55); c.lineTo(x - s * 0.1, y - s * 0.1); c.closePath(); c.fill();
    c.fillStyle = '#7a4e2a'; c.fillRect(x - s * 0.08, y + s * 0.15, s * 0.16, s * 0.25);
  }
  function paintTrack(c, W, ty, z) {   // 가로 선로: 자갈, 침목, 레일 두 줄(윗면 밝게, 아래 그림자)
    var x, bed = z * 0.62;
    c.fillStyle = 'rgba(30,40,30,0.25)'; c.fillRect(0, ty - bed / 2 + z * 0.09, W, bed);
    c.fillStyle = '#b5ada0'; c.fillRect(0, ty - bed / 2, W, bed);
    c.fillStyle = '#d3ccbf'; c.fillRect(0, ty - bed / 2, W, bed * 0.18);
    c.fillStyle = '#7a5a38';
    for (x = 0; x < W; x += z * 0.24) { c.fillRect(x, ty - bed * 0.46, z * 0.09, bed * 0.92); }
    c.fillStyle = '#4b4f55'; c.fillRect(0, ty - z * 0.16 + z * 0.03, W, z * 0.045); c.fillRect(0, ty + z * 0.16 + z * 0.03, W, z * 0.045);
    c.fillStyle = '#dfe5ea'; c.fillRect(0, ty - z * 0.16, W, z * 0.04); c.fillRect(0, ty + z * 0.16, W, z * 0.04);
  }
  function drawTitleFrame() {          // 배경 복사 + 기차
    var t = S.title, c = t.bg.getContext('2d'), z = t.tz, x = S.trainX, ty = t.ty, D = window.TrainDraw, gapPx = z * 0.82;
    if (!t.cache) { return; }
    c.setTransform(1, 0, 0, 1, 0, 0); c.drawImage(t.cache.canvas, 0, 0);
    c.setTransform(S.dpr, 0, 0, S.dpr, 0, 0);
    D.drawVehicle(c, 'car2', x - gapPx * 2, ty, 0, z);
    D.drawVehicle(c, 'car1', x - gapPx, ty, 0, z);
    D.drawVehicle(c, 'steam', x, ty, 0, z);
  }
  function stepTitle(dt) {
    S.trainX += dt * TRAIN_SPEED * S.w;
    if (S.trainX > S.w + S.title.tz) { S.trainX = -S.title.tz * 2.2; }
    drawTitleFrame();
  }

  /* ---------- 보관함 ---------- */
  function buildShelf() {
    var el = S.screens.shelf, r;
    S.shelf = { slots: [], planks: [], cols: SLOT_COLS, pick: null, undo: null, undoTimer: 0, thumbs: {}, queue: [], queueTimer: 0, bounce: -1, closeBtn: null, banner: null };
    for (r = 0; r < MAX_PLANKS; r++) { S.shelf.planks.push(make('div', 'hm-plank', el)); }
    S.shelf.closeBtn = button(el, 'hm-gray hm-round', ICONS.close, '닫기', closeShelf);
  }
  function openShelf(pickMode, pending) {      // pending: 비울 칸 고르기 뒤 이어서 할 일 {kind:'new', boardId, slotHint} 또는 {kind:'copy', n}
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
    if (n >= 0) { emit({ kind: 'open', n: n }); return; }                 // 지금 작품을 지웠으면 가장 최근 작품
    if (isAllEmpty(list)) { openNewBoard(-1, 'title', true); return; }    // 하나도 없으면 새 판 화면(X 숨김)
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
      if (r < rows) { place(pl, x0 - 6, y0 + r * (ch + g) + ch - 4, gridW + 12, 12); }
    }
    place(sh.closeBtn, W - sf.r - closeS, sf.t, closeS, closeS);
    for (i = 0; i < sh.slots.length; i++) { placeSlot(sh.slots[i], i); }
    if (sh.banner) { place(sh.banner, sf.l, sf.t, closeS, closeS); }
    scheduleThumbs();
  }
  function placeSlot(s, i) {
    var sh = S.shelf, cols = sh.cols || SLOT_COLS, col = i % cols, row = (i - col) / cols;
    place(s.el, sh.x0 + col * (sh.cw + sh.g), sh.y0 + row * (sh.ch + sh.g), sh.cw, sh.ch);
    if (s.copyBtn) { place(s.copyBtn, sh.cw - SLOT_BTN - 2, sh.ch - SLOT_BTN - 2, SLOT_BTN, SLOT_BTN); }
    if (s.aux) { var a = Math.min(48, sh.cw * 0.5); place(s.aux, (sh.cw - a) / 2, (sh.ch - a) / 2, a, a); }
  }

  function rebuildSlots() {            // 칸 10개를 store 상태대로 다시 만든다(바뀔 때마다 불림, 10개뿐이라 싸다)
    var sh = S.shelf, el = S.screens.shelf, list = S.store.list(), m = S.store.meta(), i, k;
    for (i = 0; i < sh.slots.length; i++) { el.removeChild(sh.slots[i].el); }
    sh.slots = [];
    for (i = 0; i < SLOTS; i++) { sh.slots.push(makeSlot(el, i, list[i], m.cur)); }
    if (sh.banner) { el.removeChild(sh.banner); sh.banner = null; }
    if (sh.pick) {                      // 비울 칸 고르기 안내: 흔들리는 휴지통 그림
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
      if (!sh.pick) { s.copyBtn = button(s.el, '', ICONS.copy, '복사', function () { copySlot(n); }); }
    } else if (info.state === 'empty') {
      s.el.className += ' hm-empty';
      s.el.insertAdjacentHTML('beforeend', ICONS.plus);
      bindTap(s.el, function () { if (!sh.pick) { openNewBoard(n, 'shelf', false); } });
      if (sh.undo && sh.undo.n === n) { s.aux = button(s.el, 'hm-round hm-orange', ICONS.undo, '되돌리기', undoRemove); }
    } else {                            // broken, newer: 열지 않고 원본을 그대로 둔다. 지우기는 길게 눌러서 가능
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
  function clearForPending(n) {        // 가득 찼을 때 비울 칸을 고른 뒤 하려던 일을 이어 한다
    var sh = S.shelf, p = sh.pick, n2;
    S.store.remove(n);
    sh.pick = null; sh.undo = null;
    if (p && p.kind === 'new') { emit({ kind: 'new', n: n, boardId: p.boardId }); return; }
    if (p && p.kind === 'copy') { n2 = S.store.copy(p.n); sh.bounce = n2; }
    rebuildSlots();
  }

  /* 작은 모형 그림: 칸마다 한 번 그려 두고(키 = 크기와 저장 시각) 한 프레임에 하나씩만 그려 화면이 멈추지 않게 한다 */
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
      w = Math.max(10, sh.cw - 10); h = Math.max(10, sh.ch - 10);   // 테두리 5px씩 안쪽
      cv = sizedCanvas(w, h);
      r = S.store.read(job.slot.n);
      if (r && r.state === 'ok' && r.work) { try { window.TrainDraw.thumb(r.work, cv.ctx, w, h); } catch (err) { /* 그림 실패는 빈 칸으로 둔다 */ } }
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
    if (n < 0) { openShelf(true, { kind: 'new', boardId: id }); return; }     // 가득 참: 비울 칸 고르기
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
  function prepareCard(c, w, h) {      // 카드 그림을 한 번 그려 base에 둔다. 판 자료의 길은 칸 좌표로 px 변환해 둔다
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
    cols = maxX - minX + 3; rows = maxY - minY + 3;         // draw.thumb과 같은 배치: 사방 1칸 여백, 가운데 맞춤
    z = Math.min(w / cols, h / rows); ox = (w - cols * z) / 2; oy = (h - rows * z) / 2;
    pts = [];
    for (k = 0; k < def.pts.length; k++) { pts.push({ x: ox + (def.pts[k][0] + BOARD_CENTER - minX + 1.5) * z, y: oy + (def.pts[k][1] + BOARD_CENTER - minY + 1.5) * z }); }
    c.path = buildPath(pts, def.closed, z);
  }
  function drawPlus(g, w, h) {         // 빈 판: 풀밭 위의 큰 점선 칸과 플러스
    var s = Math.min(w, h) * 0.42, x = (w - s) / 2, y = (h - s) / 2;
    g.save(); g.setLineDash && g.setLineDash([8, 6]); g.strokeStyle = 'rgba(255,255,255,0.85)'; g.lineWidth = 4; g.strokeRect(x, y, s, s); g.restore();
    g.strokeStyle = '#fff'; g.lineWidth = 7; g.lineCap = 'round'; g.beginPath(); g.moveTo(w / 2, y + s * 0.25); g.lineTo(w / 2, y + s * 0.75); g.moveTo(x + s * 0.25, h / 2); g.lineTo(x + s * 0.75, h / 2); g.stroke();
  }

  /* 길(꺾은선) 위의 점 찾기. 구간 길이를 미리 재 둬서 프레임마다 객체를 만들지 않는다 */
  function buildPath(pts, closed, z) {
    var segs = [], total = 0, i, a, b, n = pts.length, last = closed ? n : n - 1, len;
    for (i = 0; i < last; i++) {
      a = pts[i]; b = pts[(i + 1) % n]; len = Math.sqrt((b.x - a.x) * (b.x - a.x) + (b.y - a.y) * (b.y - a.y));
      segs.push({ ax: a.x, ay: a.y, dx: (b.x - a.x) / (len || 1), dy: (b.y - a.y) / (len || 1), len: len, start: total });
      total += len;
    }
    return { segs: segs, total: total, closed: closed, z: z };
  }
  var tmpPt = { x: 0, y: 0, a: 0 };    // pathAt이 채워서 돌려주는 재사용 객체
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
  function drawCard(c, tSec) {         // 정지 그림, 선택된 카드는 기차를 얹는다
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

  /* ---------- 움직임 루프(첫 화면과 새 판에서만 돈다) ---------- */
  function startLoop() {
    if (S.rafId) { return; }
    S.lastMs = 0;
    S.rafId = requestAnimationFrame(tick);
  }
  function stopLoop() { if (S.rafId) { cancelAnimationFrame(S.rafId); S.rafId = 0; } }
  var elapsedSec = 0;
  function tick(ms) {
    var dt = S.lastMs ? Math.min(0.05, (ms - S.lastMs) / 1000) : 0;   // 경과 시간 기준, 탭이 멈췄다 와도 튀지 않게 상한
    S.lastMs = ms; S.rafId = 0;
    if (!S.open) { return; }
    elapsedSec += dt;
    if (S.screen === 'title') { stepTitle(dt); }
    else if (S.screen === 'newboard') { drawCard(S.nb.cards[S.nb.sel], elapsedSec); }
    S.rafId = requestAnimationFrame(tick);
  }

  /* ---------- 공개 ---------- */
  function ensureBuilt() {
    var names = ['title', 'shelf', 'newboard'], i, e;
    if (S.rootEl) { return; }
    S.rootEl = make('div', 'hm-root', document.body);
    for (i = 0; i < names.length; i++) { e = make('div', 'hm-screen', S.rootEl); e.hidden = true; S.screens[names[i]] = e; }
    S.screens.newboard.className = 'hm-screen hm-dim';
    S.screens.shelf.className = 'hm-screen hm-shelf';
    buildTitle(); buildShelf(); buildNewBoard();
    window.addEventListener('resize', onResize);
    window.addEventListener('orientationchange', onResize);
  }
  function onResize() { if (S.open) { layout(); } }

  function open(store, onChoose, opt) {
    S.store = store; S.onChoose = onChoose; S.opt = opt || {};
    ensureBuilt();
    S.name = (store.meta().name || '').slice(0, NAME_MAX);
    S.title.input.value = S.name;
    S.rootEl.hidden = false; S.open = true;
    S.trainX = -1;      // 첫 그리기 때 화면 안 적당한 자리로 정함
    showScreen('title');
    if (S.opt.start === 'shelf') { openShelf(false, null); }          // 놀이 화면의 보관함 버튼: 바로 보관함
    else if (S.opt.start === 'newboard') { openNewBoard(-1, 'title', false); }   // 새 판 버튼: 바로 새 판 고르기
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
