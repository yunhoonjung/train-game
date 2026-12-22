/* quiz-ui.js - 크림 유리 보급상자 퀴즈(M4 v12 + 디오라마 리디자인).
   규칙은 TrainQuiz가 정하고 이 파일은 원목 교구 시각화, 보급상자 연출, 무벌점/2오답 힌트 표시만 담당한다.
   전역: TrainQuizUi (TrainQuizUI 별칭 포함)
   공개 함수: open, close, isOpen
   의존 모듈: TrainQuiz(js/quiz.js), css/quiz.css, TrainSound(js/sound.js, 방어 호출). */
var TrainQuizUi = (function () {
  'use strict';

  var INPUT_BLOCK_MS = 300;
  var PRESS_MAX_MS = 600;
  var REWARD_MS = 1100;
  var FAIL_REVEAL_MS = 1500;
  var DROP_SOUND_MS = 180;
  var DEMO_START_MS = 500, DEMO_CARD_MS = 1200, DEMO_STEP_MS = 300, DEMO_END_MS = 1500;
  var WAGONS = { easy: 1, mid: 2, hard: 3 };
  var MAX_WAGON_PICS = 9;
  var TEN_SIZE = 10;

  var ICON_RAIL = '<svg viewBox="0 0 48 48"><rect x="6" y="6" width="9" height="36" rx="2" fill="#8d6e4a"/><rect x="20" y="6" width="9" height="36" rx="2" fill="#8d6e4a"/><rect x="34" y="6" width="9" height="36" rx="2" fill="#8d6e4a"/><rect x="2" y="13" width="44" height="5" fill="#90a4ae"/><rect x="2" y="30" width="44" height="5" fill="#cfd8dc"/></svg>';
  var ICON_OBJ = '<svg viewBox="0 0 48 48"><path d="M24 3l6 14 15 1-11 10 4 15-14-8-14 8 4-15L3 18l15-1z" fill="#ffca28" stroke="#f57f17" stroke-width="3" stroke-linejoin="round"/></svg>';
  var ICON_X = '<svg viewBox="0 0 48 48"><path d="M12 12L36 36M36 12L12 36" stroke="#fff" stroke-width="8" stroke-linecap="round"/></svg>';
  var ICON_BACK = '<svg viewBox="0 0 48 48"><path d="M30 8L14 24l16 16" fill="none" stroke="#5d4e3e" stroke-width="7.5" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  var ICON_SPROUT = '<svg viewBox="0 0 48 48"><path d="M24 42V24" stroke="#558b2f" stroke-width="5" stroke-linecap="round"/><path d="M24 26C10 28 8 16 8 12c12 0 17 5 16 14z" fill="#8bc34a"/><path d="M24 22c0-10 8-14 18-14 0 10-6 15-18 14z" fill="#aed581"/></svg>';
  var ICON_TREE = '<svg viewBox="0 0 48 48"><rect x="21" y="30" width="6" height="14" fill="#8d6e4a"/><circle cx="24" cy="20" r="14" fill="#43a047"/><circle cx="19" cy="16" r="6" fill="#81c784"/><circle cx="30" cy="22" r="3" fill="#e53935"/></svg>';
  var ICON_FINGER = '<img src="./assets/ico-hand.png" alt="">';
  var ICON_SPARK = '<svg viewBox="0 0 48 48"><path d="M24 4l4 14 14 4-14 4-4 14-4-14-14-4 14-4z" fill="#ffe082" stroke="#ffb300" stroke-width="2" stroke-linejoin="round"/></svg>';

  var rootEl = null, panelEl = null, mainEl = null, fingerEl = null;
  var state = null;
  var press = null;

  function playSound(name) {
    if (typeof TrainSound !== 'undefined' && TrainSound && typeof TrainSound.play === 'function') {
      TrainSound.play(name);
    }
  }

  function woodBlocks(n, cls, startIdx) {
    var s = '', i, d, base = startIdx || 0;
    for (i = 0; i < n; i++) {
      d = (base + i) * 55;
      s += '<span class="tq-blk ' + (cls || '') + '" style="-webkit-animation-delay:' + d + 'ms;animation-delay:' + d + 'ms">' +
        '<span class="tq-blk-stud"></span><span class="tq-blk-w"></span></span>';
    }
    return s;
  }

  function borrowBlocks(a, b) {
    var keep = Math.max(0, a - b), tenHtml = '', looseHtml = '', i, outCls, d;
    for (i = 0; i < TEN_SIZE; i++) {
      outCls = i >= keep ? ' tq-out' : '';
      d = i * 45;
      tenHtml += '<span class="tq-blk tq-blk-sm' + outCls + '" style="-webkit-animation-delay:' + d + 'ms;animation-delay:' + d + 'ms">' +
        '<span class="tq-blk-stud"></span></span>';
    }
    for (i = TEN_SIZE; i < a; i++) {
      outCls = i >= keep ? ' tq-out' : ' tq-blk-b';
      d = i * 45;
      looseHtml += '<span class="tq-blk tq-blk-sm' + outCls + '" style="-webkit-animation-delay:' + d + 'ms;animation-delay:' + d + 'ms">' +
        '<span class="tq-blk-stud"></span></span>';
    }
    return '<div class="tq-tenbox"><span class="tq-ten-tag">10</span><div class="tq-ten-grid">' + tenHtml + '</div></div>' +
      (looseHtml ? '<div class="tq-loose">' + looseHtml + '</div>' : '');
  }

  function cargoCrates(a, b) {
    var w = '', i, j, n = Math.min(b, MAX_WAGON_PICS), dotsHtml, d, denseCls = a > 5 ? ' tq-crate-ten' : '';
    var bigMode = a > HINT_MAX_A, tens = Math.floor(a / TEN_SIZE), ones = a % TEN_SIZE;
    if (bigMode) { denseCls = ' tq-crate-big'; }
    for (i = 0; i < n; i++) {
      dotsHtml = '';
      if (bigMode) {   // 큰 수는 10개 묶음 막대 + 낱개 점으로 줄여 그린다
        for (j = 0; j < tens; j++) { dotsHtml += '<span class="tq-cargo-bar"></span>'; }
        for (j = 0; j < ones; j++) { dotsHtml += '<span class="tq-cargo-dot"></span>'; }
      } else {
        for (j = 0; j < a; j++) { dotsHtml += '<span class="tq-cargo-dot"></span>'; }
      }
      d = i * 70;
      w += '<span class="tq-crate' + denseCls + '" style="-webkit-animation-delay:' + d + 'ms;animation-delay:' + d + 'ms">' +
        '<span class="tq-crate-dots">' + dotsHtml + '</span></span>';
    }
    return w;
  }

  var HINT_MAX_A = 30;   // 이보다 큰 수는 점 대신 10개 묶음 막대로 줄여 그린다(점이 화면을 넘음)

  function picsOf(card) {
    if (card.op === '+') {
      return { left: woodBlocks(card.a, 'tq-blk-a', 0), right: woodBlocks(card.b, 'tq-blk-b', card.a) };
    }
    if (card.op === '-') {
      if (card.a > TEN_SIZE) { return { left: borrowBlocks(card.a, card.b), right: '' }; }
      return {
        left: woodBlocks(card.a - card.b, 'tq-blk-a', 0) + woodBlocks(card.b, 'tq-out', card.a - card.b),
        right: ''
      };
    }
    // 나눗셈: 몫 개수의 상자에 나누는 수만큼 점. 큰 수(두 자리 x 한 자리 등)는 그림이 너무 커서 그리지 않는다
    // 큰 수(a>HINT_MAX_A)는 막대 묶음으로 줄여 그린다: 나눗셈은 나누는 수만큼 상자에 몫씩, 곱셈은 b개 상자에 a씩
    if (card.op === '\u00f7') {
      return { left: card.a <= HINT_MAX_A ? cargoCrates(card.b, card.ans) : cargoCrates(card.ans, card.b), right: '' };
    }
    return { left: '', right: cargoCrates(card.a, card.b) };
  }

  function picVisible(card) {
    if (typeof TrainQuiz !== 'undefined' && typeof TrainQuiz.showPic === 'function') {
      return TrainQuiz.showPic(card, state && state.win);
    }
    return card.pic === 'always' || (card.pic === 'miss' && card.misses >= 1) ||
      card.misses >= 2 || (state && state.win && (state.win.misses >= 2 || state.win.fails >= 2));
  }

  function column(picHtml, num, extraCls) {
    var emptyCls = picHtml ? '' : ' tq-pics-empty';
    return '<div class="tq-col ' + (extraCls || '') + '"><div class="tq-pics' + emptyCls + '">' + picHtml + '</div><span>' + num + '</span></div>';
  }

  function wagonsHtml(tier) {
    var s = '<span class="tq-loco"></span>', i;
    for (i = 0; i < WAGONS[tier]; i++) { s += '<span class="tq-wagon"></span>'; }
    return '<div class="tq-wagons">' + s + '</div>';
  }

  function gainHtml(card, kind) {
    var s = '', i, src = kind === 'obj' ? './assets/ico-deco.png' : './assets/ico-rail.png';
    for (i = 0; i < card.gain; i++) { s += '<img class="tq-gain-ico" src="' + src + '" alt="">'; }
    return '<div class="tq-gain">' + s + '</div><div class="tq-plus">+' + card.gain + '</div>';
  }

  /* ---------- 상단 보급상자 일러스트 + 게이지 ---------- */
  function crateHeroHtml() {
    return '<div class="tq-crate-hero">' +
      '<img src="./assets/obj-crate.png" alt="" onerror="this.parentNode.style.display=\'none\';">' +
      '</div>';
  }

  function meterIconHtml(kind) {
    var src = kind === 'obj' ? './assets/ico-deco.png' : './assets/ico-rail.png';
    var svg = kind === 'obj' ? ICON_OBJ : ICON_RAIL;
    return '<img src="' + src + '" alt="" onerror="this.style.display=\'none\';if(this.nextSibling)this.nextSibling.style.display=\'block\';">' +
      svg.replace('<svg ', '<svg style="display:none" ');
  }

  function supplyMeterHtml(addPreview) {
    var kind = state.kind, max = kind === 'obj' ? TrainQuiz.PACE.objMax : TrainQuiz.PACE.railMax;
    var cur = state.edu[kind], pct = Math.max(0, Math.min(100, Math.round(cur / max * 100)));
    var txt = addPreview ? (cur + ' +' + addPreview) : (cur + '/' + max);
    return '<div class="tq-bar-mid">' + crateHeroHtml() +
      '<div class="tq-meter tq-meter-' + kind + '">' +
      '<div class="tq-meter-ico">' + meterIconHtml(kind) + '</div>' +
      '<div class="tq-meter-track"><div class="tq-meter-fill" style="width:' + pct + '%"></div></div>' +
      '<div class="tq-meter-num">' + txt + '</div></div></div>';
  }

  /* ---------- 화면 만들기 ---------- */
  function btnHtml(act, icon, cls) { return '<div class="tq-btn ' + (cls || '') + '" data-act="' + act + '">' + icon + '</div>'; }
  function kidIcon() {
    return state.edu.cur === 'tree'
      ? '<img class="tq-kid-img" src="./assets/obj-tree.png" alt="">'
      : ICON_SPROUT;
  }

  function renderCards() {
    var s = '<div class="tq-bar">' + btnHtml('kid', kidIcon(), 'tq-kid') + supplyMeterHtml(0) + btnHtml('x', ICON_X, 'tq-x') +
      '</div><div class="tq-body"><div class="tq-cards">', i, c;
    for (i = 0; i < state.cards.length; i++) {
      c = state.cards[i];
      s += '<div class="tq-card" data-act="card" data-i="' + i + '" data-tier="' + c.tier + '">' + wagonsHtml(c.tier) +
        '<div class="tq-expr"><span>' + c.a + '</span><span class="tq-sym">' + c.op + '</span><span>' + c.b + '</span><span class="tq-sym">=</span><span class="tq-qmark">?</span></div>' +
        gainHtml(c, state.kind) + '</div>';
    }
    panelEl.className = 'tq-panel tq-crate-open';
    mainEl.innerHTML = s + '</div></div>';
    state.view = 'cards';
  }

  function questionProbHtml(forcePic) {
    var card = state.card, show = forcePic || picVisible(card);
    var p = show ? picsOf(card) : { left: '', right: '' };
    var mulCls = card.op === 'x' ? ' tq-col-mul' : '';
    return '<div class="tq-expr">' + column(p.left, card.a, '') + '<span class="tq-sym">' + card.op + '</span>' +
      column(p.right, card.b, mulCls) + '<span class="tq-sym">=</span><span class="tq-qmark">?</span></div>';
  }

  function questionHtml(card) {
    var s = '', i;
    for (i = 0; i < card.choices.length; i++) {
      s += '<div class="tq-choice" data-act="pick" data-i="' + i + '">' + card.choices[i] + '</div>';
    }
    return '<div class="tq-bar">' + btnHtml('back', ICON_BACK) + supplyMeterHtml(0) + btnHtml('x', ICON_X, 'tq-x') +
      '</div><div class="tq-q"><div class="tq-prob">' + questionProbHtml(false) +
      '</div><div class="tq-ans">' + s + '</div><div class="tq-fx"></div></div>';
  }

  function renderQuestion() {
    panelEl.className = 'tq-panel';
    mainEl.innerHTML = questionHtml(state.card);
    state.view = 'q';
    state.locked = false;
  }

  function find(sel) { return mainEl.querySelector(sel); }

  function clearTimers() { var i; for (i = 0; i < state.timers.length; i++) { clearTimeout(state.timers[i]); } state.timers = []; }
  function later(fn, ms) { state.timers.push(setTimeout(fn, ms)); }

  function fingerAt(el, tap) {
    var pr = panelEl.getBoundingClientRect(), r = el.getBoundingClientRect();
    fingerEl.style.left = Math.round(r.left - pr.left + r.width * 0.5) + 'px';
    fingerEl.style.top = Math.round(r.top - pr.top + r.height * 0.55) + 'px';
    fingerEl.className = 'tq-finger tq-on' + (tap ? ' tq-tap' : '');
  }

  function demoDone(step) {
    fingerEl.className = 'tq-finger';
    state.demo = step === 2 ? 'wait3' : 'done';
    if (step === 3) { state.cb({ type: 'seen', key: 'quiz' }); }
  }

  function demoCard() {
    var el = mainEl.querySelector('.tq-card[data-tier="mid"]');
    if (!el || state.view !== 'cards') { return; }
    state.demo = 'run2';
    fingerAt(el, true);
    el.className += ' tq-pressed';
    later(function () { el.className = el.className.replace(' tq-pressed', ''); demoDone(2); }, DEMO_CARD_MS);
  }

  function demoAnswers() {
    var list = mainEl.querySelectorAll('.tq-choice'), q = find('.tq-qmark'), i;
    state.demo = 'run3';
    for (i = 0; i < list.length; i++) { (function (el, k) { later(function () { fingerAt(el, false); }, k * DEMO_STEP_MS); }(list[i], i)); }
    later(function () { if (q) { fingerAt(q, true); } }, list.length * DEMO_STEP_MS);
    later(function () { demoDone(3); }, DEMO_END_MS);
  }

  function demoInterrupt() {
    if (state.demo === 'run2') { clearTimers(); clearPressed(); demoDone(2); }
    else if (state.demo === 'run3') { clearTimers(); demoDone(3); }
  }

  function clearPressed() {
    var list = mainEl.querySelectorAll('.tq-pressed'), i;
    for (i = 0; i < list.length; i++) { list[i].className = list[i].className.replace(' tq-pressed', ''); }
  }

  function finish(ev) { var cb = state.cb; hide(); cb(ev); }

  function deal() {
    var res = TrainQuiz.cards(TrainQuiz.kid(state.edu), state.rng, state.win);
    state.edu = TrainQuiz.setKid(state.edu, res.kid);
    state.cards = res.cards;
    clearTimers();
    renderCards();
  }

  function chooseCard(i) {
    var rescue;
    state.idx = i;
    state.card = state.cards[i];
    renderQuestion();
    rescue = state.demo === 'wait3';
    if (rescue) { later(demoAnswers, DEMO_START_MS); }
  }

  function backToCards() {
    var res;
    if (state.win.fails >= 2 && state.cards[0].src !== 'rescue') {
      res = TrainQuiz.reissue(TrainQuiz.kid(state.edu), state.cards[0], state.rng, state.win);
      state.edu = TrainQuiz.setKid(state.edu, res.kid);
      state.cards[0] = res.card;
    }
    clearTimers();
    renderCards();
  }

  function switchKid() {
    state.edu = TrainQuiz.switchKid(state.edu);
    state.win = { fails: 0, misses: 0 };
    deal();
  }

  function showCount(on) {
    var pics = mainEl.querySelectorAll('.tq-pics'), i;
    for (i = 0; i < pics.length; i++) {
      if (on) {
        if (pics[i].className.indexOf('tq-count') < 0) { pics[i].className += ' tq-count'; }
      } else {
        pics[i].className = pics[i].className.replace(' tq-count', '');
      }
    }
  }

  function fxHtml(gain, kind) {
    var s = '', i, src = kind === 'obj' ? './assets/ico-deco.png' : './assets/ico-rail.png', xPct, delay;
    for (i = 0; i < gain; i++) {
      xPct = Math.round(14 + (i + 0.5) / gain * 72);
      delay = i * 45;
      s += '<img class="tq-fx-tok" src="' + src + '" alt="" style="left:' + xPct + '%;-webkit-animation-delay:' + delay + 'ms;animation-delay:' + delay + 'ms">';
    }
    for (i = 0; i < 4; i++) {
      xPct = 20 + i * 20;
      delay = 100 + i * 70;
      s += '<img class="tq-fx-spk" src="./assets/ico-star.png" alt="" style="left:' + xPct + '%;-webkit-animation-delay:' + delay + 'ms;animation-delay:' + delay + 'ms">';
    }
    return s + '<div class="tq-fxnum">+' + gain + '</div>';
  }

  function updateMeter(gain) {
    var kind = state.kind, max = kind === 'obj' ? TrainQuiz.PACE.objMax : TrainQuiz.PACE.railMax;
    var numEl = find('.tq-meter-num'), fillEl = find('.tq-meter-fill'), meterEl = find('.tq-meter');
    var cur = state.edu[kind], pct = Math.max(0, Math.min(100, Math.round(cur / max * 100)));
    if (fillEl) { fillEl.style.width = pct + '%'; }
    if (numEl) { numEl.textContent = cur + '/' + max + ' (+' + gain + ')'; }
    if (meterEl && meterEl.className.indexOf('tq-meter-pop') < 0) { meterEl.className += ' tq-meter-pop'; }
  }

  function onCorrect(verdict, el) {
    var card = state.card, r;
    state.edu = TrainQuiz.setKid(state.edu, TrainQuiz.after(TrainQuiz.kid(state.edu), card, verdict));
    r = TrainQuiz.reward(state.edu, state.kind, verdict.gain);
    state.edu = r.edu;
    state.locked = true;
    el.className += ' tq-ok';
    panelEl.className = 'tq-panel tq-panel-win';
    updateMeter(verdict.gain);
    playSound('quizOk');
    later(function () { if (state) { playSound('supplyDrop'); } }, DROP_SOUND_MS);
    find('.tq-fx').innerHTML = fxHtml(verdict.gain, state.kind);
    later(function () { finish({ type: 'reward', edu: state.edu, gain: verdict.gain, added: r.added, wasted: r.wasted }); }, REWARD_MS);
  }

  function onRetry(verdict, el) {
    state.card = verdict.card;
    state.win.misses += 1;
    state.edu = TrainQuiz.setKid(state.edu, TrainQuiz.after(TrainQuiz.kid(state.edu), state.cards[state.idx], verdict));
    el.className += ' tq-wrong tq-shake tq-off';
    playSound('quizTry');
    if (picVisible(state.card)) {
      find('.tq-prob').innerHTML = questionProbHtml(true);
      showCount(true);
    }
  }

  function onFail(verdict, el) {
    var list = mainEl.querySelectorAll('.tq-choice'), i, res, oldCard = state.card;
    state.locked = true;
    state.win.misses += 1;
    state.win.fails += 1;
    state.edu = TrainQuiz.setKid(state.edu, TrainQuiz.after(TrainQuiz.kid(state.edu), state.cards[state.idx], verdict));
    el.className += ' tq-wrong tq-shake tq-off';
    playSound('quizTry');
    for (i = 0; i < list.length; i++) {
      if (Number(list[i].textContent) === oldCard.ans) { list[i].className += ' tq-glow'; }
    }
    find('.tq-prob').innerHTML = questionProbHtml(true);
    showCount(true);
    later(function () {
      res = TrainQuiz.reissue(TrainQuiz.kid(state.edu), oldCard, state.rng, state.win);
      state.edu = TrainQuiz.setKid(state.edu, res.kid);
      state.cards[state.idx] = res.card;
      state.card = res.card;
      renderQuestion();
    }, FAIL_REVEAL_MS);
  }

  function pickChoice(i, el) {
    var v;
    if (state.locked) { return; }
    v = TrainQuiz.judge(state.card, state.card.choices[i]);
    state.card = v.card;
    if (v.result === 'ok') { onCorrect(v, el); }
    else if (v.result === 'retry') { onRetry(v, el); }
    else { onFail(v, el); }
  }

  function act(el) {
    var name = el.getAttribute('data-act'), i = Number(el.getAttribute('data-i'));
    if (name === 'x') { finish({ type: 'close', edu: state.edu }); }
    else if (name === 'kid') { switchKid(); }
    else if (name === 'back') { if (!state.locked) { backToCards(); } }
    else if (name === 'card') { chooseCard(i); }
    else if (name === 'pick') { pickChoice(i, el); }
  }

  function actEl(node) {
    while (node && node !== panelEl) {
      if (node.getAttribute && node.getAttribute('data-act')) { return node; }
      node = node.parentNode;
    }
    return null;
  }

  function onDown(e) {
    if (!state) { return; }
    e.preventDefault();
    if (press || !e.isPrimary) { return; }
    if (Date.now() - state.openAt < INPUT_BLOCK_MS) { return; }
    demoInterrupt();
    var el = actEl(e.target);
    if (el) { press = { id: e.pointerId, el: el, at: Date.now() }; el.className += ' tq-pressed'; }
  }

  function endPress(e, doAct) {
    var p = press, under;
    if (!p || p.id !== e.pointerId) { return; }
    press = null;
    p.el.className = p.el.className.replace(' tq-pressed', '');
    if (!doAct || !state || Date.now() - p.at > PRESS_MAX_MS) { return; }
    under = actEl(document.elementFromPoint(e.clientX, e.clientY));
    if (under === p.el) { act(p.el); }
  }

  function build() {
    rootEl = document.createElement('div');
    rootEl.className = 'tq';
    panelEl = document.createElement('div');
    panelEl.className = 'tq-panel';
    fingerEl = document.createElement('div');
    fingerEl.className = 'tq-finger';
    fingerEl.innerHTML = ICON_FINGER;
    mainEl = document.createElement('div');
    mainEl.className = 'tq-main';
    panelEl.appendChild(mainEl);
    panelEl.appendChild(fingerEl);
    rootEl.appendChild(panelEl);
    rootEl.addEventListener('pointerdown', onDown);
    rootEl.addEventListener('pointerup', function (e) { endPress(e, true); });
    rootEl.addEventListener('pointercancel', function (e) { endPress(e, false); });
    document.body.appendChild(rootEl);
  }

  function hide() {
    if (!state) { return; }
    clearTimers();
    state = null;
    press = null;
    rootEl.className = 'tq';
  }

  function open(edu, kind, cb, opts) {
    var o = opts || {};
    if (state) { return; }
    if (!rootEl) { build(); }
    state = {
      edu: TrainQuiz.normalize(edu), kind: kind === 'obj' ? 'obj' : 'rail', cb: cb || function () {},
      rng: TrainQuiz.makeRng(typeof o.seed === 'number' ? o.seed : (Date.now() % 2147483646) + 1),
      cards: [], win: { fails: 0, misses: 0 }, view: 'cards', idx: 0, card: null, openAt: Date.now(), locked: false, timers: [],
      demo: o.seen ? 'done' : 'idle'
    };
    rootEl.className = 'tq tq-on';
    playSound('supplyOpen');
    deal();
    if (state.demo === 'idle') { later(demoCard, DEMO_START_MS); }
  }

  function close() { hide(); }
  function isOpen() { return !!state; }

  return { open: open, close: close, isOpen: isOpen };
}());
var TrainQuizUI = TrainQuizUi;
