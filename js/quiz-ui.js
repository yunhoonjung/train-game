/* quiz-ui.js - 문제 창 화면(EDU 4~6절). 역할: 카드 3장, 문제 화면, 맞힘/틀림 연출, 손가락 안내 ②③, 아이 바꾸기, 닫기.
   규칙은 TrainQuiz가 정하고 이 파일은 그리고 입력만 받는다. 저장은 하지 않는다(결과를 cb로 알림).
   전역: TrainQuizUi
   공개 함수
     open(edu, kind, cb, opts)  edu = 정리된 meta.edu, kind 'rail'|'obj', cb(ev), opts = {seen: bool(meta.seen.quiz), seed: 정수(시험용)}
                                창을 열고 카드 3장을 낸다. 이미 열려 있으면 무시.
     close()                    알림 없이 창만 닫는다(앱이 숨을 때. 받을 것 없음)
     isOpen()                   -> bool
   cb(ev) 형식(ev.type)
     {type:'reward', edu, gain, added, wasted}  맞힘. edu = 단계와 개수가 반영된 새 meta.edu. wasted > 0이면 넘친 몫(흩어짐 표시는 호출 쪽)
     {type:'close', edu}                        닫기(X). edu = 단계나 아이가 바뀌었을 수 있는 새 meta.edu. 받는 것 없음
     {type:'seen', key:'quiz'}                  손가락 안내 ②③이 끝났다(meta.seen.quiz = 1로 저장)
   의존 모듈: TrainQuiz(js/quiz.js), css/quiz.css. 버튼은 pointer 이벤트로 짧게 눌렀다 뗄 때만 인정(첫 손가락만, 접촉 폭은 보지 않음). */
var TrainQuizUi = (function () {
  'use strict';

  var INPUT_BLOCK_MS = 300;     // 열린 뒤 입력 무시
  var PRESS_MAX_MS = 600;       // 이보다 오래 닿았다 떼면 누름이 아니다
  var REWARD_MS = 1100;         // 맞힌 뒤 연출을 보여 주고 닫기까지
  var FAIL_REVEAL_MS = 1500;    // 2번째 틀림 뒤 새 문제로 뒤집기까지
  var DEMO_START_MS = 500, DEMO_CARD_MS = 1200, DEMO_STEP_MS = 300, DEMO_END_MS = 1500;
  var NS = 'http://www.w3.org/2000/svg';
  var TIER_ORDER = ['easy', 'mid', 'hard'];
  var WAGONS = { easy: 1, mid: 2, hard: 3 };
  var MAX_WAGON_PICS = 9;

  var ICON_RAIL = '<svg viewBox="0 0 48 48"><rect x="6" y="6" width="9" height="36" rx="2" fill="#8d6e4a"/><rect x="20" y="6" width="9" height="36" rx="2" fill="#8d6e4a"/><rect x="34" y="6" width="9" height="36" rx="2" fill="#8d6e4a"/><rect x="2" y="13" width="44" height="5" fill="#90a4ae"/><rect x="2" y="30" width="44" height="5" fill="#cfd8dc"/></svg>';
  var ICON_OBJ = '<svg viewBox="0 0 48 48"><path d="M24 3l6 14 15 1-11 10 4 15-14-8-14 8 4-15L3 18l15-1z" fill="#ffca28" stroke="#f57f17" stroke-width="3" stroke-linejoin="round"/></svg>';
  var ICON_X = '<svg viewBox="0 0 48 48"><path d="M12 12L36 36M36 12L12 36" stroke="#fff" stroke-width="8" stroke-linecap="round"/></svg>';
  var ICON_BACK = '<svg viewBox="0 0 48 48"><path d="M30 8L14 24l16 16" fill="none" stroke="#6d4c2f" stroke-width="8" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  var ICON_SPROUT = '<svg viewBox="0 0 48 48"><path d="M24 42V24" stroke="#558b2f" stroke-width="5" stroke-linecap="round"/><path d="M24 26C10 28 8 16 8 12c12 0 17 5 16 14z" fill="#8bc34a"/><path d="M24 22c0-10 8-14 18-14 0 10-6 15-18 14z" fill="#aed581"/></svg>';
  var ICON_TREE = '<svg viewBox="0 0 48 48"><rect x="21" y="30" width="6" height="14" fill="#8d6e4a"/><circle cx="24" cy="20" r="14" fill="#43a047"/><circle cx="19" cy="16" r="6" fill="#81c784"/><circle cx="30" cy="22" r="3" fill="#e53935"/></svg>';
  var ICON_FINGER = '<svg viewBox="0 0 48 48"><path d="M16 22V9a4 4 0 018 0v13l9 2c4 1 6 4 5 8l-2 9c-1 3-3 4-6 4H21c-3 0-5-1-6-3L8 31a3 3 0 015-3l3 3z" fill="#ffcc99" stroke="#a1662f" stroke-width="2.5" stroke-linejoin="round"/></svg>';

  // 상태: 창 하나에 한 번에 하나만(열려 있는 동안만 의미가 있다)
  var rootEl = null, panelEl = null, mainEl = null, fingerEl = null;
  var state = null;   // {edu, kind, cb, rng, cards, win, view:'cards'|'q', idx, card, openAt, locked, timers, demo}
  var press = null;   // {id, el, at} 지금 누르는 첫 손가락


  /* ---------- 그림 조각 ---------- */

  function dots(n, cls) {
    var s = '', i;
    for (i = 0; i < n; i++) { s += '<span class="tq-dot ' + (cls || '') + '"></span>'; }
    return s;
  }

  // 문제의 왼쪽/오른쪽 칸에 올릴 그림. {left, right} HTML. 연산별 그림 보조(EDU 5절)
  function picsOf(card) {
    if (card.op === '+') { return { left: dots(card.a, ''), right: dots(card.b, 'tq-b') }; }
    if (card.op === '-') { return { left: dots(card.a - card.b, '') + dots(card.b, 'tq-out'), right: '' }; }
    var w = '', i, n = Math.min(card.b, MAX_WAGON_PICS);
    for (i = 0; i < n; i++) { w += '<span class="tq-wagon">' + card.a + '</span>'; }
    return { left: '', right: w };
  }

  function picVisible(card) { return card.pic === 'always' || (card.pic === 'miss' && card.misses >= 1); }

  function column(picHtml, num) {
    return '<div class="tq-col"><div class="tq-pics">' + picHtml + '</div><span>' + num + '</span></div>';
  }

  function wagonsHtml(tier) {
    var s = '', i;
    for (i = 0; i < WAGONS[tier]; i++) { s += '<span class="tq-wagon"></span>'; }
    return '<div class="tq-wagons">' + s + '</div>';
  }

  function gainHtml(card, kind) {
    var s = '', i;
    for (i = 0; i < card.gain; i++) { s += kind === 'obj' ? ICON_OBJ : ICON_RAIL; }
    return '<div class="tq-gain">' + s + '</div><div class="tq-plus">+' + card.gain + '</div>';
  }

  /* ---------- 화면 만들기 ---------- */

  function btnHtml(act, icon, cls) { return '<div class="tq-btn ' + (cls || '') + '" data-act="' + act + '">' + icon + '</div>'; }

  function kidIcon() { return state.edu.cur === 'tree' ? ICON_TREE : ICON_SPROUT; }

  function renderCards() {
    var s = '<div class="tq-bar">' + btnHtml('kid', kidIcon()) + btnHtml('x', ICON_X, 'tq-x') + '</div><div class="tq-body"><div class="tq-cards">', i, c;
    for (i = 0; i < state.cards.length; i++) {
      c = state.cards[i];
      s += '<div class="tq-card" data-act="card" data-i="' + i + '" data-tier="' + c.tier + '">' + wagonsHtml(c.tier) +
        '<div class="tq-expr"><span>' + c.a + '</span><span class="tq-sym">' + c.op + '</span><span>' + c.b + '</span><span class="tq-sym">=</span><span class="tq-qmark">?</span></div>' +
        gainHtml(c, state.kind) + '</div>';
    }
    mainEl.innerHTML = s + '</div></div>';
    state.view = 'cards';
  }

  function questionHtml(card) {
    var p = picVisible(card) ? picsOf(card) : { left: '', right: '' }, s = '', i;
    for (i = 0; i < card.choices.length; i++) {
      s += '<div class="tq-choice" data-act="pick" data-i="' + i + '">' + card.choices[i] + '</div>';
    }
    return '<div class="tq-bar">' + btnHtml('back', ICON_BACK) + btnHtml('x', ICON_X, 'tq-x') + '</div><div class="tq-q"><div class="tq-prob"><div class="tq-expr">' +
      column(p.left, card.a) + '<span class="tq-sym">' + card.op + '</span>' + column(p.right, card.b) +
      '<span class="tq-sym">=</span><span class="tq-qmark">?</span></div></div><div class="tq-ans">' + s + '</div><div class="tq-fx"></div></div>';
  }

  function renderQuestion() {
    mainEl.innerHTML = questionHtml(state.card);
    state.view = 'q';
    state.locked = false;
  }

  function find(sel) { return mainEl.querySelector(sel); }

  /* ---------- 손가락 안내 ②③ ---------- */

  function clearTimers() { var i; for (i = 0; i < state.timers.length; i++) { clearTimeout(state.timers[i]); } state.timers = []; }
  function later(fn, ms) { state.timers.push(setTimeout(fn, ms)); }

  function fingerAt(el, tap) {
    var pr = panelEl.getBoundingClientRect(), r = el.getBoundingClientRect();
    fingerEl.style.left = Math.round(r.left - pr.left + r.width * 0.5) + 'px';
    fingerEl.style.top = Math.round(r.top - pr.top + r.height * 0.55) + 'px';
    fingerEl.className = 'tq-finger tq-on' + (tap ? ' tq-tap' : '');
  }

  function demoDone(step) {   // step 2 또는 3이 끝남. 3까지 끝나면 seen 알림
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
    later(function () { fingerAt(q, true); }, list.length * DEMO_STEP_MS);
    later(function () { demoDone(3); }, DEMO_END_MS);
  }

  // 아이가 만지면 지금 시범만 끝내고 본 것으로 친다
  function demoInterrupt() {
    if (state.demo === 'run2') { clearTimers(); clearPressed(); demoDone(2); }
    else if (state.demo === 'run3') { clearTimers(); demoDone(3); }
  }

  function clearPressed() {
    var list = mainEl.querySelectorAll('.tq-pressed'), i;
    for (i = 0; i < list.length; i++) { list[i].className = list[i].className.replace(' tq-pressed', ''); }
  }

  /* ---------- 동작 ---------- */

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
    if (state.win.fails >= 2 && state.cards[0].src !== 'rescue') {   // 막힘 방지: 쉬움 카드를 그림 세기 문제로
      res = TrainQuiz.reissue(TrainQuiz.kid(state.edu), state.cards[0], state.rng, state.win);
      state.edu = TrainQuiz.setKid(state.edu, res.kid);
      state.cards[0] = res.card;
    }
    clearTimers();
    renderCards();
  }

  function switchKid() {
    state.edu = TrainQuiz.switchKid(state.edu);
    state.win = { fails: 0 };
    deal();
  }

  function showCount(on) {
    var pics = mainEl.querySelectorAll('.tq-pics'), i;
    for (i = 0; i < pics.length; i++) { pics[i].className = 'tq-pics' + (on ? ' tq-count' : ''); }
  }

  function fxHtml(gain, kind) {
    var s = '', i, icon = kind === 'obj' ? ICON_OBJ : ICON_RAIL;
    for (i = 0; i < gain; i++) {
      s += icon.replace('<svg ', '<svg style="left:' + Math.round((i + 0.5) / gain * 100) + '%;-webkit-animation-delay:' + (i * 40) + 'ms;animation-delay:' + (i * 40) + 'ms" ');
    }
    return s + '<div class="tq-fxnum">+' + gain + '</div>';
  }

  function onCorrect(verdict, el) {
    var card = state.card, r;
    state.edu = TrainQuiz.setKid(state.edu, TrainQuiz.after(TrainQuiz.kid(state.edu), card, verdict));
    r = TrainQuiz.reward(state.edu, state.kind, verdict.gain);
    state.edu = r.edu;
    state.locked = true;
    el.className += ' tq-ok';
    find('.tq-fx').innerHTML = fxHtml(verdict.gain, state.kind);
    later(function () { finish({ type: 'reward', edu: state.edu, gain: verdict.gain, added: r.added, wasted: r.wasted }); }, REWARD_MS);
  }

  function onRetry(verdict, el) {
    state.card = verdict.card;
    state.edu = TrainQuiz.setKid(state.edu, TrainQuiz.after(TrainQuiz.kid(state.edu), state.cards[state.idx], verdict));
    el.className += ' tq-wrong tq-shake tq-off';
    // 그림 보조가 없던 문제는 틀린 뒤 그림이 나온다(pic 'miss')
    if (state.card.pic === 'miss') { mainEl.querySelector('.tq-prob').innerHTML = questionProbHtml(); }
    showCount(true);
  }

  function questionProbHtml() {
    var card = state.card, p = picsOf(card);
    return '<div class="tq-expr">' + column(p.left, card.a) + '<span class="tq-sym">' + card.op + '</span>' + column(p.right, card.b) +
      '<span class="tq-sym">=</span><span class="tq-qmark">?</span></div>';
  }

  function onFail(verdict, el) {
    var list = mainEl.querySelectorAll('.tq-choice'), i, res, oldCard = state.card;
    state.locked = true;
    state.win.fails += 1;
    state.edu = TrainQuiz.setKid(state.edu, TrainQuiz.after(TrainQuiz.kid(state.edu), state.cards[state.idx], verdict));
    el.className += ' tq-wrong tq-off';
    for (i = 0; i < list.length; i++) {
      if (Number(list[i].textContent) === oldCard.ans) { list[i].className += ' tq-glow'; }
    }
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
    state.card = v.card;   // 아래 onXxx가 쓸 수 있게 먼저 반영(misses)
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

  /* ---------- 입력: 첫 손가락의 짧은 누름만 ---------- */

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
    if (press || !e.isPrimary) { return; }   // 손바닥과 추가 손가락 무시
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

  /* ---------- 공개 ---------- */

  function open(edu, kind, cb, opts) {
    var o = opts || {};
    if (state) { return; }
    if (!rootEl) { build(); }
    state = { edu: TrainQuiz.normalize(edu), kind: kind === 'obj' ? 'obj' : 'rail', cb: cb || function () {},
      rng: TrainQuiz.makeRng(typeof o.seed === 'number' ? o.seed : (Date.now() % 2147483646) + 1),
      cards: [], win: { fails: 0 }, view: 'cards', idx: 0, card: null, openAt: Date.now(), locked: false, timers: [],
      demo: o.seen ? 'done' : 'idle' };
    rootEl.className = 'tq tq-on';
    deal();
    if (state.demo === 'idle') { later(demoCard, DEMO_START_MS); }
  }

  function close() { hide(); }
  function isOpen() { return !!state; }

  return { open: open, close: close, isOpen: isOpen };
}());
