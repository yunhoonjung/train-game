/* mission-ui.js - 기차 학교(크림 유리 파스텔 노선도) UI, 목표 줄, 클리어 연출(M4 v12 + 디오라마 리디자인).
   글 없이 그림과 번호/별만 사용. DOM 전용, 규칙 판단은 TrainMissions에 맡긴다.
   전역: window.TrainMissionUi (TrainMissionUI 별칭 포함). 의존: TrainMissions(list(age), get, count)
   공개 함수: open, close, isOpen, fingerSvg, showGoals, setGoals, hideGoals, showClear */
(function (root, factory) {
  var api = factory(root.TrainMissions || (typeof require === 'function' ? require('./missions.js') : null));
  root.TrainMissionUi = api; root.TrainMissionUI = api;
})(this, function (TrainMissions) {
  'use strict';

  var CONFETTI_COUNT = 28;
  var CONFETTI_MS = 2500;
  var TAP_MAX_MS = 700;
  var CONFETTI_COLORS = ['#ff9eb5', '#ffd670', '#8ce99a', '#74c0fc', '#d0bfff', '#ffa94d'];
  var NS = 'http://www.w3.org/2000/svg';

  var AGES = [6, 8];
  var AGE8_NUM_OFFSET = 100;
  var FEATURE_ICONS = {
    101: ['rider', 'cargo'], 102: ['rider'], 103: ['rider', 'cargo'], 104: ['fork', 'rider'], 105: ['fork', 'cargo'], 106: ['cross', 'rider'],
    107: ['tunnel', 'rider'], 108: ['rider', 'cargo'], 109: ['loop', 'cargo'], 110: ['fork', 'rider'], 111: ['fork', 'cargo'], 112: ['loop', 'fork']
  };
  var CHAPTER_COLORS = ['#52c47c', '#5ca9e6', '#f5a642', '#a572db', '#eb6b97', '#3fb8af'];
  var STATION_THEMES = [
    { idx: 0, bg: '#e53935', rim: '#b71c1c', fg: '#fffdf0' }, // 0 빨강 별
    { idx: 1, bg: '#1e88e5', rim: '#0d47a1', fg: '#fffdf0' }, // 1 파랑 달
    { idx: 2, bg: '#fbc02d', rim: '#f57f17', fg: '#fffdf5' }, // 2 노랑 꽃
    { idx: 3, bg: '#43a047', rim: '#1b5e20', fg: '#fffdf5' }  // 3 초록 나무
  ];
  var listEl = null, goalsEl = null, clearEl = null, timer = 0, goalMark = [];

  var PNG_MAP = {
    train: './assets/train-engine.png',
    p0: './assets/ico-rabbit.png',
    p2: './assets/ico-bear.png',
    c4: './assets/ico-luggage.png',
    rider: './assets/ico-rabbit.png',
    cargo: './assets/ico-luggage.png',
    two: './assets/ico-luggage.png',
    tunnel: './assets/obj-tunnel.png',
    station: './assets/obj-station.png',
    stops: './assets/obj-station.png',
    pond: './assets/obj-pond.png',
    mu: './assets/ico-music.png',
    straight: './assets/ico-rail.png',
    drag: './assets/ico-rail.png',
    fork: './assets/ico-special.png',
    cross: './assets/ico-special.png',
    tree: './assets/obj-tree.png',
    finger: './assets/ico-hand.png',
    free: './assets/ico-rail.png',
    home: './assets/ico-home.png',
    ok: './assets/ico-next.png',
    retry: './assets/ico-replay.png',
    list: './assets/ico-grid.png',
    school: './assets/ico-school.png'
  };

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
    arrow: '<path d="M4 24 H34 M24 12 L38 24 L24 36" fill="none" stroke="#7d6b57" stroke-width="6" stroke-linecap="round" stroke-linejoin="round"/>',
    star: '<path d="M24 5 L29 18 L43 19 L32 28 L36 42 L24 34 L12 42 L16 28 L5 19 L19 18Z" stroke-width="2"/>',
    check: '<circle cx="24" cy="24" r="22" fill="#43a047"/><path d="M12 25 L21 34 L37 15" fill="none" stroke="#fff" stroke-width="7" stroke-linecap="round" stroke-linejoin="round"/>',
    retry: '<path d="M38 24 A14 14 0 1 1 30 11" fill="none" stroke="#fff" stroke-width="6" stroke-linecap="round"/><path d="M26 2 L38 10 L26 18Z" fill="#fff"/>',
    list: '<rect x="6" y="6" width="15" height="15" rx="3" fill="#fff"/><rect x="27" y="6" width="15" height="15" rx="3" fill="#fff"/>' +
      '<rect x="6" y="27" width="15" height="15" rx="3" fill="#fff"/><rect x="27" y="27" width="15" height="15" rx="3" fill="#fff"/>',
    bulb: '<path d="M24 4 A14 14 0 0 0 17 30 V35 H31 V30 A14 14 0 0 0 24 4Z" fill="#ffee58" stroke="#f9a825" stroke-width="2.5"/><rect x="17" y="37" width="14" height="4" rx="2" fill="#8d6e63"/><rect x="20" y="42" width="8" height="3" rx="1.5" fill="#6d4c41"/>',
    fork: '<path d="M24 5 V43 M5 24 H43" fill="none" stroke="#6d4c41" stroke-width="7" stroke-linecap="round"/><circle cx="24" cy="24" r="8" fill="#4a7fe8" stroke="#fff" stroke-width="3"/>',
    cross: '<path d="M6 6 L42 42 M42 6 L6 42" fill="none" stroke="#6d4c41" stroke-width="8" stroke-linecap="round"/>',
    finger: '<circle cx="24" cy="14" r="11" fill="rgba(255,152,0,.45)" stroke="#ff9800" stroke-width="3"/><rect x="19" y="12" width="10" height="26" rx="5" fill="#ffcc80" stroke="#8d6e63" stroke-width="2"/><ellipse cx="24" cy="38" rx="13" ry="8" fill="#ffcc80" stroke="#8d6e63" stroke-width="2"/>',
    home: '<path d="M6 24 L24 8 L42 24 V42 H6Z" fill="#e5534b"/><rect x="19" y="28" width="10" height="14" fill="#fff3e0"/>',
    free: '<path d="M6 34H42" stroke="#8d6e4a" stroke-width="6" stroke-linecap="round"/><path d="M6 34H42" stroke="#cfd8dc" stroke-width="2"/><circle cx="24" cy="20" r="13" fill="#43a047" stroke="#fff" stroke-width="2.5"/><path d="M20 14l10 6-10 6z" fill="#fff"/>',
    sprout: '<path d="M24 42V24" stroke="#558b2f" stroke-width="5" stroke-linecap="round"/><path d="M24 26C10 28 8 16 8 12c12 0 17 5 16 14z" fill="#8bc34a"/><path d="M24 22c0-10 8-14 18-14 0 10-6 15-18 14z" fill="#aed581"/>',
    tree: '<rect x="21" y="30" width="6" height="14" fill="#8d6e4a"/><circle cx="24" cy="20" r="14" fill="#43a047"/><circle cx="19" cy="16" r="6" fill="#81c784"/><circle cx="30" cy="22" r="3" fill="#e53935"/>',
    straight: '<path d="M4 24H44" stroke="#8d6e4a" stroke-width="10" stroke-linecap="round"/><path d="M4 24H44" stroke="#cfd8dc" stroke-width="3"/>',
    curve: '<path d="M6 24A18 18 0 0 1 24 42" fill="none" stroke="#8d6e4a" stroke-width="10" stroke-linecap="round"/><path d="M6 24A18 18 0 0 1 24 42" fill="none" stroke="#cfd8dc" stroke-width="3"/>',
    station: '<rect x="10" y="20" width="28" height="18" rx="3" fill="#ffe0a3" stroke="#8d6e4a" stroke-width="2.5"/><path d="M6 22L24 8l18 14z" fill="#e53935"/>',
    pond: '<ellipse cx="24" cy="26" rx="18" ry="12" fill="#4fc3f7" stroke="#0288d1" stroke-width="2.5"/><path d="M16 24q4-4 8 0t8 0" fill="none" stroke="#e1f5fe" stroke-width="2.5" stroke-linecap="round"/>',
    turn: '<path d="M12 24a12 12 0 1 1 6 10" fill="none" stroke="#fb8c00" stroke-width="6" stroke-linecap="round"/><path d="M18 39l-8-5 9-6z" fill="#fb8c00"/>',
    mu: '<path d="M20 34V12l16-4v22" fill="none" stroke="#8e24aa" stroke-width="4" stroke-linejoin="round"/><circle cx="16" cy="35" r="5" fill="#e53935"/><circle cx="32" cy="31" r="5" fill="#43a047"/>'
  };
  var FEATURE_SVG = {
    rider: function () { return RIDER_ICON.p0; },
    cargo: function () { return RIDER_ICON.c4; },
    tunnel: function () { return OTHER_ICON.tunnel; },
    fork: function () { return OTHER_ICON.fork; },
    'switch': function () { return OTHER_ICON.fork; },
    cross: function () { return OTHER_ICON.cross; },
    loop: function () { return OTHER_ICON.loop; },
    ring: function () { return OTHER_ICON.loop; },
    straight: function () { return OTHER_ICON.straight; },
    drag: function () { return OTHER_ICON.straight; },
    curve: function () { return OTHER_ICON.curve; },
    bend: function () { return OTHER_ICON.curve; },
    station: function () { return OTHER_ICON.station; },
    pond: function () { return OTHER_ICON.pond; },
    turn: function () { return OTHER_ICON.turn; },
    mu: function () { return OTHER_ICON.mu; },
    stops: function () { return OTHER_ICON.station; },
    two: function () { return RIDER_ICON.c4; }
  };

  function svg(inner, cls) {
    return '<svg class="' + (cls || 'ms-ico') + '" viewBox="0 0 48 48" xmlns="' + NS + '">' + inner + '</svg>';
  }
  function imgOrSvg(src, fallbackInner, cls) {
    var c = cls || 'ms-ico';
    return '<img class="' + c + ' ms-png" src="' + src + '" alt="" onerror="this.style.display=\'none\';if(this.nextSibling)this.nextSibling.style.display=\'block\';">' +
      '<svg class="' + c + '" style="display:none" viewBox="0 0 48 48" xmlns="' + NS + '">' + fallbackInner + '</svg>';
  }
  function iconMarkup(key, fallbackInner, cls) {
    var src = PNG_MAP[key];
    return src ? imgOrSvg(src, fallbackInner, cls) : svg(fallbackInner, cls);
  }
  function themeSymbolInner(idx, fg) {
    var i, a, x, y;
    if (idx === 0) {
      return '<path d="M12 3.2 L14.6 8.6 L20.6 9.4 L16.2 13.6 L17.3 19.6 L12 16.7 L6.7 19.6 L7.8 13.6 L3.4 9.4 L9.4 8.6Z" fill="' + fg + '"/>';
    }
    if (idx === 1) {
      return '<path d="M14.5 4.2 A8 8 0 1 0 19.8 16.4 A6.2 6.2 0 1 1 14.5 4.2Z" fill="' + fg + '"/>';
    }
    if (idx === 2) {
      var petals = '';
      for (i = 0; i < 5; i++) {
        a = -Math.PI * 0.5 + (i * Math.PI * 2) / 5;
        x = (12 + Math.cos(a) * 4.4).toFixed(1);
        y = (12 + Math.sin(a) * 4.4).toFixed(1);
        petals += '<circle cx="' + x + '" cy="' + y + '" r="3.4" fill="' + fg + '"/>';
      }
      return petals + '<circle cx="12" cy="12" r="2.8" fill="#ff7043"/>';
    }
    return '<rect x="10.4" y="14.2" width="3.2" height="5.4" rx="1" fill="#ffe0b2"/>' +
      '<circle cx="9.2" cy="12.2" r="3.8" fill="' + fg + '"/>' +
      '<circle cx="14.8" cy="12.2" r="3.8" fill="' + fg + '"/>' +
      '<circle cx="12" cy="8.8" r="4.6" fill="' + fg + '"/>';
  }
  function themeBadgeSvg(idx) {
    var n = ((idx || 0) % 4 + 4) % 4, th = STATION_THEMES[n];
    return '<span class="ms-st-badge"><svg viewBox="0 0 24 24" xmlns="' + NS + '">' +
      '<circle cx="12" cy="12" r="11" fill="' + th.bg + '" stroke="' + th.rim + '" stroke-width="1.2"/>' +
      themeSymbolInner(n, th.fg) + '</svg></span>';
  }
  function stationSvg(i) {
    var idx = ((i || 0) % 4 + 4) % 4;
    return '<span class="ms-st-wrap ms-ico">' +
      imgOrSvg('./assets/obj-station.png', STATION_ICON[idx] || STATION_ICON[0], 'ms-st-img') +
      themeBadgeSvg(idx) + '</span>';
  }
  function whoSvg(who) {
    var k = who.k === 'c' ? 'c4' : (who.l % 2 === 1 || who.l === 2 ? 'p2' : 'p0');
    return iconMarkup(k, RIDER_ICON[who.k + who.l] || RIDER_ICON.p0, 'ms-ico');
  }
  function goalThemeIdx(g, m, game) {
    var th = -1;
    if (game && typeof game.stationTheme === 'function' && g.at) {
      th = game.stationTheme(g.at[0], g.at[1]);
    }
    if (th < 0 && m && m.newStation && g.at &&
        m.newStation.x === g.at[0] && m.newStation.y === g.at[1]) {
      th = m.newStation.i;
    }
    if (th < 0) { th = g.i || 0; }
    return ((th % 4) + 4) % 4;
  }
  function goalHtml(g, m, game) {
    var from, to;
    if (g.k === 'loop') { return svg(OTHER_ICON.loop); }
    from = g.k === 'deliver' ? whoSvg(g.who) : iconMarkup('train', OTHER_ICON.train, 'ms-ico');
    to = g.k === 'pass' ? iconMarkup('tunnel', OTHER_ICON.tunnel, 'ms-ico') : stationSvg(goalThemeIdx(g, m, game));
    return from + svg(OTHER_ICON.arrow, 'ms-ico ms-arrow') + to;
  }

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

  function sortMissions(list) {
    return list.map(function (m, idx) { return { m: m, idx: idx }; })
      .sort(function (a, b) {
        var oa = typeof a.m.order === 'number' ? a.m.order : a.idx;
        var ob = typeof b.m.order === 'number' ? b.m.order : b.idx;
        return oa !== ob ? oa - ob : a.idx - b.idx;
      })
      .map(function (x) { return x.m; });
  }

  function chapterNo(m, pos, age) {
    var n;
    if (typeof m.chapter === 'number' && isFinite(m.chapter)) { return m.chapter; }
    if (typeof m.chapter === 'string') {
      n = parseInt(m.chapter, 10);
      if (isFinite(n) && n > 0) { return n; }
    }
    return age === 8 ? Math.floor(pos / 3) + 1 : Math.floor(pos / 2) + 1;
  }

  var ALIAS = { 'switch': 'fork', ring: 'loop', drag: 'straight', bend: 'curve' };

  function badgeKey(m) {
    var b = m.badge || m.badgeIcon || '';
    if (b && FEATURE_SVG[b]) { return ALIAS[b] || b; }
    return '';
  }

  function nextRecommended(sorted, progress) {
    var i;
    for (i = 0; i < sorted.length; i++) {
      if (!progress[sorted[i].id]) { return sorted[i].id; }
    }
    return 0;
  }

  function featuresHtml(m) {
    var raw = FEATURE_ICONS[m.id] ? FEATURE_ICONS[m.id].slice() : [];
    var b = badgeKey(m), names = [], i, k;
    if (b) { names.push(b); }
    for (i = 0; i < raw.length; i++) {
      k = ALIAS[raw[i]] || raw[i];
      if (names.indexOf(k) < 0) { names.push(k); }
    }
    if (!names.length && m.hint && FEATURE_SVG[m.hint]) { names.push(ALIAS[m.hint] || m.hint); }
    names = names.slice(0, 2);
    if (!names.length) { return ''; }
    return '<div class="ms-feat">' + names.map(function (n) {
      return iconMarkup(n, (FEATURE_SVG[n] || FEATURE_SVG.straight)(), 'ms-fico');
    }).join('') + '</div>';
  }

  function displayNum(m) {
    if (typeof m.order === 'number' && isFinite(m.order)) { return m.order; }
    return m.id > AGE8_NUM_OFFSET ? m.id - AGE8_NUM_OFFSET : m.id;
  }

  function cardHtml(m, stars, chap, isNext, showChap) {
    var g = m.goals[0], chapCol = CHAPTER_COLORS[(chap - 1) % CHAPTER_COLORS.length];
    var chapBadge = showChap ? '<span class="ms-chap" style="background:' + chapCol + '">' + chap + '</span>' : '';
    var locoPin = isNext ? '<span class="ms-loco-pin">' + imgOrSvg('./assets/ico-school.png', OTHER_ICON.train, 'ms-loco-ico') + '</span>' : '';
    var done = stars > 0;
    var rewardHtml = done
      ? '<div class="ms-rail-badge ms-rail-done"><span class="ms-rail-chk">' + svg(OTHER_ICON.check, 'ms-rail-chk-ico') + '</span>' +
        iconMarkup('free', OTHER_ICON.straight, 'ms-rail-ico') + '<span class="ms-rail-txt">+10</span></div>'
      : '<div class="ms-rail-badge">' + iconMarkup('free', OTHER_ICON.straight, 'ms-rail-ico') + '<span class="ms-rail-txt">+10</span></div>';
    return '<div class="ms-card-roof" style="background:' + chapCol + '"></div>' +
      chapBadge + locoPin +
      '<div class="ms-num">' + displayNum(m) + '</div>' +
      '<div class="ms-pic">' + goalHtml(g, m, null) + '</div>' +
      featuresHtml(m) +
      rewardHtml;
  }

  function updateSummary(top, sorted, progress) {
    var sumEl = top.querySelector('.ms-summary'), doneCount = 0, i;
    if (!sumEl) { return; }
    for (i = 0; i < sorted.length; i++) { if (progress[sorted[i].id]) { doneCount++; } }
    sumEl.innerHTML = svg(OTHER_ICON.check, 'ms-sum-chk') + '<span class="ms-sum-txt">' + doneCount + '/' + sorted.length + '</span>';
  }

  function fillGrid(grid, opt, age) {
    var progress = opt.progress || {};
    var sorted = sortMissions(TrainMissions.list(age));
    var recommend = nextRecommended(sorted, progress);
    var prevChap = -1, i, m, stars, chap, showChap, isNext, cls, card;
    grid.innerHTML = '';
    grid.parentNode.className = 'ms ms-list' + (age === 8 ? ' ms-list8' : '');
    for (i = 0; i < sorted.length; i++) {
      m = sorted[i];
      stars = progress[m.id] || 0;
      chap = chapterNo(m, i, age);
      showChap = (m.chapter !== undefined && m.chapter !== null) && chap !== prevChap;
      prevChap = chap;
      isNext = m.id === recommend;
      cls = 'ms-card' + (age === 8 ? ' ms-card8' : '') + (isNext ? ' ms-next' : '') + (stars > 0 ? ' ms-card-done' : '');
      card = make(cls, cardHtml(m, stars, chap, isNext, showChap), grid);
      (function (mid) {
        onTap(card, function () { if (opt.onChoose) { opt.onChoose(mid); } });
      }(m.id));
    }
    if (grid.parentNode.firstChild) { updateSummary(grid.parentNode.firstChild, sorted, progress); }
  }

  function makeTabs(top, opt, grid) {
    var tabs = make('ms-tabs', '', top), els = {};
    AGES.forEach(function (age) {
      var ico = age === 8 ? iconMarkup('tree', OTHER_ICON.tree, 'ms-tab-ico') : svg(OTHER_ICON.sprout, 'ms-tab-ico');
      els[age] = make('ms-btn ms-tab', ico + '<span>' + age + '</span>', tabs);
      onTap(els[age], function () {
        AGES.forEach(function (a) { els[a].className = 'ms-btn ms-tab' + (a === age ? ' ms-tab-on' : ''); });
        fillGrid(grid, opt, age);
        if (opt.onAge) { opt.onAge(age); }
      });
    });
    els[opt.age].className += ' ms-tab-on';
  }

  function open(opt) {
    var top, grid, rightBox, homeBtn, freeBtn;
    opt.age = opt.age === 8 ? 8 : 6;
    close();
    listEl = make('ms ms-list', '', opt.parent || document.body);
    top = make('ms-top', '', listEl);
    homeBtn = make('ms-btn ms-home', imgOrSvg('./assets/ico-home.png', OTHER_ICON.home, 'ms-ico'), top);
    homeBtn.setAttribute('aria-label', 'home');
    onTap(homeBtn, function () { if (opt.onHome) { opt.onHome(); } });

    grid = make('ms-grid', '', listEl);
    makeTabs(top, opt, grid);

    rightBox = make('ms-top-r', '', top);
    make('ms-summary', '', rightBox);
    freeBtn = make('ms-btn ms-free', imgOrSvg('./assets/ico-rail.png', OTHER_ICON.free, 'ms-ico'), rightBox);
    freeBtn.setAttribute('aria-label', 'freePlay');
    onTap(freeBtn, function () {
      if (opt.onFree) { opt.onFree(); }
      else if (opt.onHome) { opt.onHome(); }
    });

    fillGrid(grid, opt, opt.age);
  }

  function close() {
    clearTimeout(timer);
    remove(listEl); remove(clearEl); listEl = null; clearEl = null;
  }

  function showGoals(m, done, parent, onHint, game) {
    var bulb;
    hideGoals();
    goalsEl = make('ms-goals', '', parent || document.body);
    m.goals.forEach(function (g) { make('ms-goal', goalHtml(g, m, game) + '<div class="ms-tick">' + svg(OTHER_ICON.check) + '</div>', goalsEl); });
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

  function confetti(parent) {
    var i, c, sz;
    for (i = 0; i < CONFETTI_COUNT; i++) {
      c = make('ms-conf', '', parent);
      sz = 10 + (i % 3) * 3;
      c.style.left = (i * 100 / CONFETTI_COUNT + (i % 3)) + '%';
      c.style.width = sz + 'px';
      c.style.height = (i % 2 === 0 ? sz : Math.round(sz * 1.35)) + 'px';
      c.style.background = CONFETTI_COLORS[i % CONFETTI_COLORS.length];
      c.style.webkitAnimationDelay = c.style.animationDelay = ((i * 70) % 900) + 'ms';
    }
  }
  function showClear(opt) {
    var bonus = typeof opt.railBonus === 'number' ? opt.railBonus : (opt.firstClear === false ? 5 : 10), row, card;
    clearTimeout(timer); remove(clearEl);
    clearEl = make('ms ms-clear', '', opt.parent || document.body);
    confetti(clearEl);
    card = make('ms-clear-card', '', clearEl);
    make('ms-clear-crest', iconMarkup('school', OTHER_ICON.train, 'ms-clear-crest-ico'), card);
    make('ms-reward-card',
      '<div class="ms-reward-ico-wrap">' + iconMarkup('free', OTHER_ICON.straight, 'ms-reward-ico') + '</div>' +
      '<div class="ms-reward-plus">+' + bonus + '</div>',
      card);
    row = make('ms-row ms-hidden', '', card);
    [
      ['ms-btn ms-ok', 'ok', OTHER_ICON.check, 'onNext'],
      ['ms-btn ms-again', 'retry', OTHER_ICON.retry, 'onRetry'],
      ['ms-btn ms-tolist', 'list', OTHER_ICON.list, 'onList']
    ].forEach(function (b) {
      var el = make(b[0], iconMarkup(b[1], b[2], 'ms-clear-btn-ico'), row);
      onTap(el, function () { remove(clearEl); clearEl = null; if (opt[b[3]]) { opt[b[3]](); } });
    });
    if (opt.onSave) { opt.onSave(opt.mission.id, opt.stars); }
    timer = setTimeout(function () { row.className = 'ms-row'; }, CONFETTI_MS);
  }

  return {
    open: open, close: close, isOpen: function () { return !!listEl; },
    fingerSvg: function () { return iconMarkup('finger', OTHER_ICON.finger, 'ms-finger'); },
    showGoals: showGoals, setGoals: setGoals, hideGoals: hideGoals, showClear: showClear
  };
});
