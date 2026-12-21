/* 미션 화면 조각: 미션 목록 12칸(6살/8살 탭)과 별, 위쪽 목표 그림, 클리어 연출(SPEC 10-2). 글 없이 그림만 쓴다(번호 숫자 제외). DOM 전용, 규칙 판단은 하지 않는다.
   전역: window.TrainMissionUi (옛 이름 TrainMissionUI도 같은 객체). 의존: TrainMissions(list(age), get, count)
   단위: 시간은 ms. 저장은 하지 않고 콜백으로 알린다(저장 형식: 호출하는 쪽이 {미션 번호: 별 수}로 갖는다).

   공개 함수
     open(opt)            목록 열기. opt {age 6|8(기본 6, 위쪽 6 8 탭으로 바꿈), progress: {번호: 별 0~3}, onChoose(missionId), onAge(age) 탭을 눌렀을 때(알림용), onHome(), parent(기본 document.body)}
     close()              목록과 클리어 창 닫기.  isOpen() → 목록이 열려 있나
     showGoals(mission, done, parent, onHint)   위 가운데 목표 그림 놓기. done [bool] 이룬 목표. 이미 있으면 다시 만든다. onHint를 주면 목표 줄 오른쪽에 전구(힌트) 버튼을 붙인다
     setGoals(done)       체크 갱신(새로 이룬 목표는 통통 튄다). 모두 이루면 true 반환
     hideGoals()
     fingerSvg()          분기 톡 안내용 손가락 그림 SVG 문자열(play.js가 판 위 표시에 씀)
     showClear(opt)       opt {mission, stars 1~3, onSave(id, stars), onNext(), onRetry(), onList(), parent}
                          폭죽 2.5초 뒤 버튼 3개(초록 체크=다음, 다시, 목록). onSave는 즉시 한 번 부른다(별은 올라가기만 하도록 호출 쪽이 큰 값을 남긴다)
   상태: 열린 목록, 목표 줄, 클리어 창, 타이머 */
(function (root, factory) {
  var api = factory(root.TrainMissions || (typeof require === 'function' ? require('./missions.js') : null));
  root.TrainMissionUi = api; root.TrainMissionUI = api;
})(this, function (TrainMissions) {
  'use strict';

  // ---- 기준값 ----
  var CONFETTI_COUNT = 28;
  var CONFETTI_MS = 2500;       // 폭죽 뒤에 버튼이 나온다(SPEC 10-2)
  var TAP_MAX_MS = 700;         // 이보다 오래 누르면 톡이 아니다
  var CONFETTI_COLORS = ['#ef5350', '#ffca28', '#66bb6a', '#42a5f5', '#ab47bc', '#ff7043'];
  var NS = 'http://www.w3.org/2000/svg';

  var AGES = [6, 8];            // 목록 탭(나이). 8살 미션 번호는 101부터라 별 저장이 겹치지 않는다
  var AGE8_NUM_OFFSET = 100;    // 카드에 보이는 번호 = 미션 번호 - 이 값(8살만)
  // 8살 카드 특징 아이콘 표: 미션 번호 -> 아이콘 이름 1~2개(rider 손님, cargo 짐, tunnel, fork + 분기(3상태), cross 교차, loop 고리)
  var FEATURE_ICONS = {
    101: ['rider', 'cargo'], 102: ['rider'], 103: ['rider', 'cargo'], 104: ['fork', 'rider'], 105: ['fork', 'cargo'], 106: ['cross', 'rider'],
    107: ['tunnel', 'rider'], 108: ['rider', 'cargo'], 109: ['loop', 'cargo'], 110: ['fork', 'rider'], 111: ['fork', 'cargo'], 112: ['loop', 'fork']
  };
  var FEATURE_SVG = {
    rider: function () { return RIDER_ICON.p0; }, cargo: function () { return RIDER_ICON.c4; },
    tunnel: function () { return OTHER_ICON.tunnel; }, fork: function () { return OTHER_ICON.fork; },
    cross: function () { return OTHER_ICON.cross; }, loop: function () { return OTHER_ICON.loop; }
  };
  var listEl = null, goalsEl = null, clearEl = null, timer = 0, goalMark = [];

  // ---- 그림(SVG 문자열). 새 그림은 표에 한 줄 ----
  var STATION_ICON = {
    0: '<circle cx="24" cy="28" r="14" fill="#e53935"/><path d="M24 14 C24 8 28 6 31 6 C31 11 28 14 24 14Z" fill="#43a047"/>',
    1: '<circle cx="12" cy="14" r="6" fill="#8d6e63"/><circle cx="36" cy="14" r="6" fill="#8d6e63"/><circle cx="24" cy="26" r="15" fill="#a1887f"/>' +
      '<circle cx="19" cy="23" r="2" fill="#333"/><circle cx="29" cy="23" r="2" fill="#333"/><ellipse cx="24" cy="31" rx="5" ry="4" fill="#efebe9"/>',
    2: '<path d="M24 5 L29 18 L43 19 L32 28 L36 42 L24 34 L12 42 L16 28 L5 19 L19 18Z" fill="#fdd835" stroke="#f9a825" stroke-width="2"/>'
  };
  var RIDER_ICON = {
    p0: '<ellipse cx="17" cy="11" rx="4" ry="10" fill="#f5f5f5" stroke="#bdbdbd"/><ellipse cx="31" cy="11" rx="4" ry="10" fill="#f5f5f5" stroke="#bdbdbd"/>' +
      '<circle cx="24" cy="29" r="13" fill="#fafafa" stroke="#bdbdbd"/><circle cx="20" cy="27" r="2" fill="#333"/><circle cx="28" cy="27" r="2" fill="#333"/>',
    p2: '<path d="M10 20 L13 4 L22 14Z M38 20 L35 4 L26 14Z" fill="#ffb74d"/><circle cx="24" cy="28" r="14" fill="#ffa726"/>' +
      '<circle cx="19" cy="26" r="2" fill="#333"/><circle cx="29" cy="26" r="2" fill="#333"/><path d="M20 33 Q24 36 28 33" stroke="#333" fill="none"/>',
    c4: '<rect x="6" y="14" width="36" height="20" rx="4" fill="#8d6e63"/><ellipse cx="38" cy="24" rx="5" ry="10" fill="#bcaaa4" stroke="#6d4c41"/>' +
      '<path d="M10 20 H30 M10 28 H30" stroke="#6d4c41" stroke-width="2"/>'
  };
  var OTHER_ICON = {
    train: '<rect x="4" y="16" width="30" height="18" rx="4" fill="#e53935"/><rect x="26" y="8" width="14" height="26" rx="4" fill="#c62828"/>' +
      '<rect x="29" y="12" width="8" height="8" fill="#e3f2fd"/><circle cx="12" cy="37" r="5" fill="#37474f"/><circle cx="32" cy="37" r="5" fill="#37474f"/>',
    tunnel: '<path d="M4 42 V24 A20 20 0 0 1 44 24 V42Z" fill="#78909c"/><path d="M14 42 V27 A10 10 0 0 1 34 27 V42Z" fill="#263238"/>',
    loop: '<path d="M24 8 A16 16 0 1 1 8 24" fill="none" stroke="#1e88e5" stroke-width="6" stroke-linecap="round"/><path d="M2 20 L8 30 L16 20Z" fill="#1e88e5"/>',
    arrow: '<path d="M4 24 H34 M24 12 L38 24 L24 36" fill="none" stroke="#6d4c41" stroke-width="6" stroke-linecap="round" stroke-linejoin="round"/>',
    star: '<path d="M24 5 L29 18 L43 19 L32 28 L36 42 L24 34 L12 42 L16 28 L5 19 L19 18Z" stroke-width="2"/>',
    check: '<circle cx="24" cy="24" r="22" fill="#43a047"/><path d="M12 25 L21 34 L37 15" fill="none" stroke="#fff" stroke-width="7" stroke-linecap="round" stroke-linejoin="round"/>',
    retry: '<path d="M38 24 A14 14 0 1 1 30 11" fill="none" stroke="#fff" stroke-width="6" stroke-linecap="round"/><path d="M26 2 L38 10 L26 18Z" fill="#fff"/>',
    list: '<rect x="6" y="6" width="15" height="15" rx="3" fill="#fff"/><rect x="27" y="6" width="15" height="15" rx="3" fill="#fff"/>' +
      '<rect x="6" y="27" width="15" height="15" rx="3" fill="#fff"/><rect x="27" y="27" width="15" height="15" rx="3" fill="#fff"/>',
    bulb: '<path d="M24 4 A14 14 0 0 0 17 30 V35 H31 V30 A14 14 0 0 0 24 4Z" fill="#ffee58" stroke="#f9a825" stroke-width="2.5"/><rect x="17" y="37" width="14" height="4" rx="2" fill="#8d6e63"/><rect x="20" y="42" width="8" height="3" rx="1.5" fill="#6d4c41"/>',
    fork: '<path d="M24 5 V43 M5 24 H43" fill="none" stroke="#6d4c41" stroke-width="7" stroke-linecap="round"/><circle cx="24" cy="24" r="8" fill="#4a7fe8" stroke="#fff" stroke-width="3"/>',
    cross: '<path d="M6 6 L42 42 M42 6 L6 42" fill="none" stroke="#6d4c41" stroke-width="8" stroke-linecap="round"/>',
    finger: '<circle cx="24" cy="14" r="11" fill="rgba(255,152,0,.45)" stroke="#ff9800" stroke-width="3"/><rect x="19" y="12" width="10" height="26" rx="5" fill="#ffcc80" stroke="#8d6e63" stroke-width="2"/><ellipse cx="24" cy="38" rx="13" ry="8" fill="#ffcc80" stroke="#8d6e63" stroke-width="2"/>',
    home: '<path d="M6 24 L24 8 L42 24 V42 H6Z" fill="#fff"/><rect x="19" y="28" width="10" height="14" fill="#8d6e63"/>'
  };
  function svg(inner, cls) {
    return '<svg class="' + (cls || 'ms-ico') + '" viewBox="0 0 48 48" xmlns="' + NS + '">' + inner + '</svg>';
  }
  function stationSvg(i) { return svg(STATION_ICON[i] || STATION_ICON[0]); }
  function whoSvg(who) { return svg(RIDER_ICON[who.k + who.l] || RIDER_ICON.p0); }
  function starSvg(on) { return svg(OTHER_ICON.star.replace('<path ', '<path fill="' + (on ? '#fdd835' : '#d7ccc8') + '" stroke="' + (on ? '#f9a825' : '#bcaaa4') + '" '), 'ms-star'); }

  // 목표 하나의 그림: 기차(또는 손님) → 역. 고리는 도는 화살표 하나
  function goalHtml(g) {
    var from, to;
    if (g.k === 'loop') { return svg(OTHER_ICON.loop); }
    from = g.k === 'deliver' ? whoSvg(g.who) : svg(OTHER_ICON.train);
    to = g.k === 'pass' ? svg(OTHER_ICON.tunnel) : stationSvg(g.i);
    return from + svg(OTHER_ICON.arrow, 'ms-ico ms-arrow') + to;
  }

  // ---- 짧은 누름 ----
  function onTap(el, fn) {
    var downAt = 0, down = false;
    function reset() { down = false; el.className = el.className.replace(' ms-pressed', ''); }
    el.addEventListener('pointerdown', function (e) {
      down = true; downAt = Date.now();
      if (el.className.indexOf('ms-pressed') < 0) { el.className += ' ms-pressed'; }
      if (e.preventDefault) { e.preventDefault(); }
    });
    el.addEventListener('pointerup', function () {
      var ok = down && Date.now() - downAt <= TAP_MAX_MS;
      reset();
      if (ok) { fn(); }
    });
    el.addEventListener('pointercancel', reset);
    el.addEventListener('pointerleave', reset);
  }
  function make(cls, html, parent) {
    var el = document.createElement('div');
    el.className = cls;
    if (html) { el.innerHTML = html; }
    if (parent) { parent.appendChild(el); }
    return el;
  }
  function remove(el) { if (el && el.parentNode) { el.parentNode.removeChild(el); } }

  // ---- 목록 ----
  function nextRecommended(progress, age) {
    var all = TrainMissions.list(age), i;
    for (i = 0; i < all.length; i++) { if (!progress[all[i].id]) { return all[i].id; } }
    return 0;
  }
  function featuresHtml(id) {
    var names = FEATURE_ICONS[id] || [];
    if (!names.length) { return ''; }
    return '<div class="ms-feat">' + names.map(function (n) { return svg(FEATURE_SVG[n](), 'ms-fico'); }).join('') + '</div>';
  }
  function cardHtml(m, stars) {
    var s = '', i, g = m.goals[0];
    for (i = 1; i <= 3; i++) { s += starSvg(i <= stars); }
    return '<div class="ms-num">' + (m.id > AGE8_NUM_OFFSET ? m.id - AGE8_NUM_OFFSET : m.id) + '</div><div class="ms-pic">' + goalHtml(g) + '</div>' + featuresHtml(m.id) + '<div class="ms-stars">' + s + '</div>';
  }
  function fillGrid(grid, opt, age) {
    var progress = opt.progress || {}, recommend = nextRecommended(progress, age);
    grid.innerHTML = '';
    grid.parentNode.className = 'ms ms-list' + (age === 8 ? ' ms-list8' : '');
    TrainMissions.list(age).forEach(function (m) {
      var card = make('ms-card' + (age === 8 ? ' ms-card8' : '') + (m.id === recommend ? ' ms-next' : ''), cardHtml(m, progress[m.id] || 0), grid);
      onTap(card, function () { if (opt.onChoose) { opt.onChoose(m.id); } });
    });
  }
  // 나이 탭: 글 대신 큰 숫자 하나. 눌린 탭은 진하게
  function makeTabs(top, opt, grid) {
    var tabs = make('ms-tabs', '', top), els = {};
    AGES.forEach(function (age) {
      els[age] = make('ms-btn ms-tab', '<span>' + age + '</span>', tabs);
      onTap(els[age], function () {
        AGES.forEach(function (a) { els[a].className = 'ms-btn ms-tab' + (a === age ? ' ms-tab-on' : ''); });
        fillGrid(grid, opt, age);
        if (opt.onAge) { opt.onAge(age); }
      });
    });
    els[opt.age].className += ' ms-tab-on';
  }
  function open(opt) {
    var top, grid;
    opt.age = opt.age === 8 ? 8 : 6;
    close();
    listEl = make('ms ms-list', '', opt.parent || document.body);
    top = make('ms-top', '', listEl);
    make('ms-btn ms-home', svg(OTHER_ICON.home), top);
    onTap(top.firstChild, function () { if (opt.onHome) { opt.onHome(); } });
    grid = make('ms-grid', '', listEl);
    makeTabs(top, opt, grid);
    fillGrid(grid, opt, opt.age);
  }
  function close() {
    clearTimeout(timer);
    remove(listEl); remove(clearEl); listEl = null; clearEl = null;
  }

  // ---- 목표 줄 ----
  function showGoals(m, done, parent, onHint) {
    var bulb;
    hideGoals();
    goalsEl = make('ms-goals', '', parent || document.body);
    m.goals.forEach(function (g) { make('ms-goal', goalHtml(g) + '<div class="ms-tick">' + svg(OTHER_ICON.check) + '</div>', goalsEl); });
    goalMark = [];
    if (onHint) { bulb = make('ms-bulb', svg(OTHER_ICON.bulb), goalsEl); onTap(bulb, onHint); }
    setGoals(done || []);
  }
  function setGoals(done) {
    var all = true;
    if (!goalsEl) { return false; }
    Array.prototype.forEach.call(goalsEl.querySelectorAll('.ms-goal'), function (el, i) {
      var on = !!done[i];
      if (!on) { all = false; }
      if (on && !goalMark[i]) { el.className = 'ms-goal ms-done ms-pop'; } else if (!on) { el.className = 'ms-goal'; }
      goalMark[i] = on;
    });
    return all;
  }
  function hideGoals() { remove(goalsEl); goalsEl = null; goalMark = []; }

  // ---- 클리어 ----
  function confetti(parent) {
    var i, c;
    for (i = 0; i < CONFETTI_COUNT; i++) {
      c = make('ms-conf', '', parent);
      c.style.left = (i * 100 / CONFETTI_COUNT + (i % 3)) + '%';
      c.style.background = CONFETTI_COLORS[i % CONFETTI_COLORS.length];
      c.style.webkitAnimationDelay = c.style.animationDelay = ((i * 70) % 900) + 'ms';
    }
  }
  function showClear(opt) {
    var starsHtml = '', i, row;
    clearTimeout(timer); remove(clearEl);
    clearEl = make('ms ms-clear', '', opt.parent || document.body);
    confetti(clearEl);
    for (i = 1; i <= 3; i++) { starsHtml += starSvg(i <= opt.stars); }
    make('ms-bigstars', starsHtml, clearEl);
    row = make('ms-row ms-hidden', '', clearEl);
    [['ms-btn ms-ok', OTHER_ICON.check, 'onNext'], ['ms-btn ms-again', OTHER_ICON.retry, 'onRetry'], ['ms-btn ms-tolist', OTHER_ICON.list, 'onList']]
      .forEach(function (b) {
        var el = make(b[0], svg(b[1]), row);
        onTap(el, function () { remove(clearEl); clearEl = null; if (opt[b[2]]) { opt[b[2]](); } });
      });
    if (opt.onSave) { opt.onSave(opt.mission.id, opt.stars); }
    timer = setTimeout(function () { row.className = 'ms-row'; }, CONFETTI_MS);
  }

  return {
    open: open, close: close, isOpen: function () { return !!listEl; },
    fingerSvg: function () { return svg(OTHER_ICON.finger, 'ms-finger'); },
    showGoals: showGoals, setGoals: setGoals, hideGoals: hideGoals, showClear: showClear
  };
});
