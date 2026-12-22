/* tutorial.js - v13 크림 유리 5단계 인터랙티브 스포트라이트 튜토리얼 (window.TrainTutorial).
   역할: 자유 놀이 첫 진입/재시청 시 5단계(스마트 1탭 -> 끝점 끌어잇기 -> 출발 -> 경적 -> 보급상자) 스포트라이트 안내 및 6초 무입력 고스트 펄스.
   공개 함수: init, start, stop, hide, skip, next, notify, reposition, isActive, currentStep, isSeen, spotlight, spotlightOff.
   spotlight(rects, onCancel): 5단계와 따로, 여러 곳을 같은 고리(tt-ring)와 같은 어두운 막으로 강조하고 [취소] 버튼을 둔다(기차 추가 때 시작역 고르기). rects=[{left,top,width,height}] px. 칸 수가 같으면 다시 불러도 요소를 새로 만들지 않는다.
   의존 모듈: TrainHud(레이아웃), TrainSound(quizOk/tap 효과음, 방어 호출). ES5 문법.
   핵심 안전 설계: 오버레이 배경/SVG/손가락/말풍선 카드는 pointer-events: none 이고,
   내부 버튼([건너뛰기 ⏩], [다음]/[완료])만 pointer-events: auto 로 두어 게임 입력과 E2E 테스트를 차단하지 않는다. */
(function (global) {
  'use strict';

  var SEEN_KEY = 'train_tutorial_seen';
  var GHOST_DELAY_MS = 6000;
  var DOCK_TRANSITION_MS = 210;
  var SLOP_PX = 14;
  var PRESS_MAX_MS = 700;
  var BUBBLE_MAX_W = 460;
  var BUBBLE_MIN_W = 240;
  var STEP_COUNT = 5;
  var DIR_UX = [0, 1, 0, -1];
  var DIR_UY = [-1, 0, 1, 0];

  var STEPS = [
    { id: 'smart_tap',   ico: '🛤️', msg: '빈 칸을 톡 눌러 이어봐!', mode: 'tap',  round: false },
    { id: 'drag_end',    ico: '🧲', msg: '고리를 쭉 끌어봐!',     mode: 'drag', round: true  },
    { id: 'start_train', ico: '🚂', msg: '초록 버튼 눌러 출발!',   mode: 'tap',  round: true  },
    { id: 'horn',        ico: '📣', msg: '뿌우~ 경적을 눌러봐!',   mode: 'tap',  round: true  },
    { id: 'supply',      ico: '📦', msg: '모자라면 여기서 충전!', mode: 'tap',  round: false }
  ];

  var hooks = {};
  var initialized = false;
  var active = false;
  var stepIdx = -1;
  var targetCell = null;
  var targetEnd = null;
  var ghostTimer = 0;
  var settleTimer = 0;
  var skipTimer = 0;
  var pannedStep = -1;

  var dom = {
    layer: null,
    hole: null,
    arrow: null,
    arrowBg: null,
    arrowLine: null,
    arrowHead: null,
    ring: null,
    hand: null,
    handImg: null,
    ghostHand: null,
    bubble: null,
    ico: null,
    msg: null,
    dots: [],
    btnSkip: null,
    btnNext: null
  };

  function getStorage() {
    try { return global.localStorage; } catch (e) { return null; }
  }

  function isSeen() {
    var st = getStorage();
    if (!st) { return false; }
    try { return st.getItem(SEEN_KEY) === '1'; } catch (e) { return false; }
  }

  function markSeen() {
    var st = getStorage();
    if (!st) { return; }
    try { st.setItem(SEEN_KEY, '1'); } catch (e) {}
  }

  function playSound(name) {
    if (global.TrainSound && typeof global.TrainSound.play === 'function') {
      global.TrainSound.play(name);
    }
  }

  function nowMs() {
    return (global.performance && global.performance.now) ? global.performance.now() : Date.now();
  }

  function clayHandMarkup() {
    return (
      '<span class="tt-tap-ring" aria-hidden="true"></span>' +
      '<img class="tt-hand-img" src="./assets/ico-hand.png" alt="" aria-hidden="true">'
    );
  }

  function bindBtn(el, action) {
    var downId = null, downAt = 0, downX = 0, downY = 0, lastActMs = -1e9;
    function fire() {
      var t = nowMs();
      if (t - lastActMs < 350) { return; }
      lastActMs = t;
      action();
    }
    el.addEventListener('pointerdown', function (e) {
      if (e.pointerType === 'mouse' && e.button !== 0) { return; }
      e.preventDefault();
      e.stopPropagation();
      downId = e.pointerId;
      downAt = nowMs();
      downX = e.clientX;
      downY = e.clientY;
    });
    el.addEventListener('pointerup', function (e) {
      if (downId === null || e.pointerId !== downId) { return; }
      var dt = nowMs() - downAt;
      var moved = Math.abs(e.clientX - downX) > SLOP_PX || Math.abs(e.clientY - downY) > SLOP_PX;
      downId = null;
      e.preventDefault();
      e.stopPropagation();
      if (!moved && dt <= PRESS_MAX_MS) { fire(); }
    });
    el.addEventListener('pointercancel', function () { downId = null; });
    el.addEventListener('click', function (e) {
      e.preventDefault();
      e.stopPropagation();
      fire();
    });
  }

  function ensureDom() {
    var doc = global.document, layer, dotsHtml = '', i;
    if (!doc || dom.layer) { return; }
    layer = doc.createElement('div');
    layer.id = 'tutorial-layer';
    layer.className = 'tt-layer tt-hidden';
    for (i = 0; i < STEP_COUNT; i++) {
      dotsHtml += '<span class="tt-dot"></span>';
    }
    layer.innerHTML =
      '<svg class="tt-mask-svg" width="100%" height="100%" aria-hidden="true">' +
        '<defs>' +
          '<mask id="tt-cutout-mask">' +
            '<rect x="0" y="0" width="100%" height="100%" fill="white"/>' +
            '<rect id="tt-mask-hole" x="0" y="0" width="0" height="0" rx="18" ry="18" fill="black"/>' +
          '</mask>' +
        '</defs>' +
        '<rect x="0" y="0" width="100%" height="100%" fill="rgba(28, 22, 16, 0.28)" mask="url(#tt-cutout-mask)"/>' +
        '<g id="tt-arrow" class="tt-arrow" style="display:none">' +
          '<line id="tt-arrow-bg" class="tt-arrow-bg" x1="0" y1="0" x2="0" y2="0"/>' +
          '<line id="tt-arrow-line" class="tt-arrow-line" x1="0" y1="0" x2="0" y2="0"/>' +
          '<polygon id="tt-arrow-head" class="tt-arrow-head" points="0,0 0,0 0,0"/>' +
        '</g>' +
      '</svg>' +
      '<div id="tt-ring" class="tt-ring" aria-hidden="true"></div>' +
      '<div id="tt-ghost-hand" class="tt-ghost-hand" aria-hidden="true">' + clayHandMarkup() + '</div>' +
      '<div id="tt-hand" class="tt-hand" aria-hidden="true">' + clayHandMarkup() + '</div>' +
      '<div id="tt-bubble" class="tt-bubble" role="status" aria-live="polite">' +
        '<span id="tt-ico" class="tt-ico" aria-hidden="true"></span>' +
        '<span id="tt-msg" class="tt-msg"></span>' +
        '<div class="tt-dots">' + dotsHtml + '</div>' +
        '<div class="tt-acts">' +
          '<button type="button" id="btn-tutorial-skip" class="tt-btn tt-btn-skip">건너뛰기 ⏩</button>' +
          '<button type="button" id="btn-tutorial-next" class="tt-btn tt-btn-next">다음</button>' +
        '</div>' +
      '</div>';

    doc.body.appendChild(layer);
    dom.layer = layer;
    dom.hole = doc.getElementById('tt-mask-hole');
    dom.arrow = doc.getElementById('tt-arrow');
    dom.arrowBg = doc.getElementById('tt-arrow-bg');
    dom.arrowLine = doc.getElementById('tt-arrow-line');
    dom.arrowHead = doc.getElementById('tt-arrow-head');
    dom.ring = doc.getElementById('tt-ring');
    dom.hand = doc.getElementById('tt-hand');
    dom.handImg = dom.hand ? dom.hand.querySelector('.tt-hand-img') : null;
    dom.ghostHand = doc.getElementById('tt-ghost-hand');
    dom.bubble = doc.getElementById('tt-bubble');
    dom.ico = doc.getElementById('tt-ico');
    dom.msg = doc.getElementById('tt-msg');
    dom.dots = layer.querySelectorAll('.tt-dot');
    dom.btnSkip = doc.getElementById('btn-tutorial-skip');
    dom.btnNext = doc.getElementById('btn-tutorial-next');

    bindBtn(dom.btnSkip, skip);
    bindBtn(dom.btnNext, next);
  }

  function clearTimers() {
    if (ghostTimer) { clearTimeout(ghostTimer); ghostTimer = 0; }
    if (settleTimer) { clearTimeout(settleTimer); settleTimer = 0; }
    if (skipTimer) { clearTimeout(skipTimer); skipTimer = 0; }
  }

  function setGhostOn(on) {
    if (!dom.layer) { return; }
    if (on) { dom.layer.classList.add('tt-ghost-on'); }
    else { dom.layer.classList.remove('tt-ghost-on'); }
  }

  function resetGhostTimer() {
    if (ghostTimer) { clearTimeout(ghostTimer); ghostTimer = 0; }
    setGhostOn(false);
    if (!active) { return; }
    ghostTimer = setTimeout(function () {
      ghostTimer = 0;
      if (active) { setGhostOn(true); }
    }, GHOST_DELAY_MS);
  }

  function getLayoutMetrics(vw, vh) {
    if (global.TrainHud && typeof global.TrainHud.layout === 'function') {
      return global.TrainHud.layout(vw, vh);
    }
    return { top: 52, bottom: vh - 80, bezelX: 10, bezelBottom: 16 };
  }

  function pickStep1Cell(game, view, extra) {
    var gap = extra && extra.gap, i, gx, gy, ends, cam, cx, cy, dx, dy;
    if (gap && gap.length) {
      for (i = 0; i < gap.length; i++) {
        gx = gap[i][0]; gy = gap[i][1];
        if (!game.get(gx, gy)) { return { x: gx, y: gy }; }
      }
    }
    ends = game.openEnds ? game.openEnds() : [];
    for (i = 0; i < ends.length; i++) {
      if (!game.get(ends[i].nx, ends[i].ny)) { return { x: ends[i].nx, y: ends[i].ny }; }
    }
    cam = view.camera();
    cx = Math.floor(cam[0]); cy = Math.floor(cam[1]);
    for (dy = -2; dy <= 2; dy++) {
      for (dx = -2; dx <= 2; dx++) {
        if (!game.get(cx + dx, cy + dy)) { return { x: cx + dx, y: cy + dy }; }
      }
    }
    return { x: cx, y: cy };
  }

  function ensureWorldVisible(wx, wy, vw, vh, lay) {
    var view = hooks.getView ? hooks.getView() : null;
    if (!view) { return; }
    var pt = view.toScreen(wx, wy);
    var z = view.camera()[2];
    var margin = 28;
    var safeL = lay.bezelX + margin;
    var safeR = vw - lay.bezelX - margin;
    var safeT = lay.top + margin;
    var safeB = lay.bottom - margin;
    if (pt.x < safeL || pt.x > safeR || pt.y < safeT || pt.y > safeB || z < 36) {
      view.goTo(wx, wy, 240, Math.max(z, 48));
      if (hooks.onWake) { hooks.onWake(); }
    }
  }

  function resolveStepRect(idx) {
    var doc = global.document;
    var game = hooks.getGame ? hooks.getGame() : null;
    var view = hooks.getView ? hooks.getView() : null;
    var extra = hooks.getExtra ? hooks.getExtra() : null;
    var pt, z, r, el, box, ends, ux, uy, dIdx;

    if (idx === 0) {
      if (!game || !view) { return null; }
      if (!targetCell || game.get(targetCell.x, targetCell.y)) {
        targetCell = pickStep1Cell(game, view, extra);
      }
      pt = view.toScreen(targetCell.x, targetCell.y);
      z = view.camera()[2];
      return { left: pt.x, top: pt.y, width: z, height: z, right: pt.x + z, bottom: pt.y + z, round: false, cellSize: z };
    }

    if (idx === 1) {
      if (!game || !view) { return null; }
      ends = game.openEnds ? game.openEnds() : [];
      if (!ends.length) { return { skip: true }; }
      targetEnd = ends[0];
      pt = view.toScreen(targetEnd.ringX, targetEnd.ringY);
      z = view.camera()[2];
      r = Math.max(24, 0.38 * z);
      dIdx = targetEnd.dir & 3;
      ux = typeof targetEnd.ux === 'number' ? targetEnd.ux : DIR_UX[dIdx];
      uy = typeof targetEnd.uy === 'number' ? targetEnd.uy : DIR_UY[dIdx];
      return {
        left: pt.x - r, top: pt.y - r, width: r * 2, height: r * 2,
        right: pt.x + r, bottom: pt.y + r, round: true, dragDir: targetEnd.dir,
        cellSize: z, cx: pt.x, cy: pt.y, ux: ux, uy: uy, arrow: true
      };
    }

    if (idx === 2) {
      el = doc.querySelector('.hud-dock-build .hud-b[aria-label="go"]');
      if (!el) { return null; }
      box = el.getBoundingClientRect();
      if (box.width <= 0 || box.height <= 0) { return null; }
      return { left: box.left, top: box.top, width: box.width, height: box.height, right: box.right, bottom: box.bottom, round: true };
    }

    if (idx === 3) {
      if (game && !game.running) { return { skip: true }; }
      el = doc.querySelector('.hud-dock-drive .hud-b[aria-label="horn"]');
      if (!el) { return { skip: true }; }
      box = el.getBoundingClientRect();
      if (box.width <= 0 || box.height <= 0) { return { skip: true }; }
      return { left: box.left, top: box.top, width: box.width, height: box.height, right: box.right, bottom: box.bottom, round: true };
    }

    if (idx === 4) {
      el = doc.querySelector('.hud-c-rail');
      if (!el || (el.parentNode && el.parentNode.classList.contains('hud-gone'))) { return { done: true }; }
      box = el.getBoundingClientRect();
      if (box.width <= 0 || box.height <= 0) { return { done: true }; }
      return { left: box.left, top: box.top, width: box.width, height: box.height, right: box.right, bottom: box.bottom, round: false };
    }

    return null;
  }

  function updateBubbleContent(step) {
    var i, isLast = stepIdx === STEP_COUNT - 1;
    dom.ico.textContent = step.ico;
    dom.msg.textContent = step.msg;
    for (i = 0; i < dom.dots.length; i++) {
      dom.dots[i].classList.remove('is-active');
      dom.dots[i].classList.remove('is-done');
      if (i < stepIdx) { dom.dots[i].classList.add('is-done'); }
      else if (i === stepIdx) { dom.dots[i].classList.add('is-active'); }
    }
    dom.btnNext.textContent = isLast ? '완료' : '다음';
    if (isLast) { dom.btnNext.classList.add('is-finish'); }
    else { dom.btnNext.classList.remove('is-finish'); }
  }

  function positionBubble(hx, hy, hw, hh, vw, vh, lay) {
    var safeL = lay.bezelX || 10;
    var safeR = lay.bezelX || 10;
    var maxW = Math.max(BUBBLE_MIN_W, Math.min(BUBBLE_MAX_W, vw - safeL - safeR));
    var bw, bh, targetCy, dockBottom, topY, bottomY, bx, by;

    dom.bubble.style.maxWidth = maxW + 'px';
    bw = Math.min(maxW, dom.bubble.offsetWidth || maxW);
    bh = Math.min(56, dom.bubble.offsetHeight || 52);

    targetCy = hy + hh * 0.5;
    dockBottom = targetCy < vh * 0.52;
    topY = Math.max(lay.top + 6, 56);
    bottomY = Math.min(lay.bottom - bh - 6, vh - bh - 70);

    if (stepIdx === 4) {
      topY = Math.max(topY, hy + hh + 8);
    }
    if (stepIdx === 2 || stepIdx === 3) {
      bottomY = Math.min(bottomY, hy - bh - 8);
    }
    if (bottomY < topY) {
      topY = Math.max(8, lay.top + 4);
      bottomY = Math.max(topY, vh - bh - Math.max(8, lay.bezelBottom || 12));
    }

    bx = Math.round((vw - bw) * 0.5);
    bx = Math.max(safeL, Math.min(vw - safeR - bw, bx));
    by = dockBottom ? bottomY : topY;
    by = Math.max(8, Math.min(vh - bh - 8, by));

    dom.bubble.style.left = Math.round(bx) + 'px';
    dom.bubble.style.top = Math.round(by) + 'px';
  }

  function renderArrow(rect) {
    var len, startOff, headLen, headHalf, x1, y1, tipX, tipY, x2, y2, baseX, baseY, px, py;
    if (!dom.arrow) { return; }
    if (!rect.arrow || !rect.cellSize) {
      dom.arrow.style.display = 'none';
      return;
    }
    len = Math.max(56, rect.cellSize * 1.45);
    startOff = Math.min(14, rect.cellSize * 0.2);
    headLen = 15;
    headHalf = 10;
    x1 = rect.cx + rect.ux * startOff;
    y1 = rect.cy + rect.uy * startOff;
    tipX = rect.cx + rect.ux * len;
    tipY = rect.cy + rect.uy * len;
    x2 = tipX - rect.ux * (headLen - 3);
    y2 = tipY - rect.uy * (headLen - 3);
    baseX = tipX - rect.ux * headLen;
    baseY = tipY - rect.uy * headLen;
    px = -rect.uy * headHalf;
    py = rect.ux * headHalf;

    dom.arrowBg.setAttribute('x1', String(Math.round(x1)));
    dom.arrowBg.setAttribute('y1', String(Math.round(y1)));
    dom.arrowBg.setAttribute('x2', String(Math.round(x2)));
    dom.arrowBg.setAttribute('y2', String(Math.round(y2)));
    dom.arrowLine.setAttribute('x1', String(Math.round(x1)));
    dom.arrowLine.setAttribute('y1', String(Math.round(y1)));
    dom.arrowLine.setAttribute('x2', String(Math.round(x2)));
    dom.arrowLine.setAttribute('y2', String(Math.round(y2)));
    dom.arrowHead.setAttribute('points',
      Math.round(tipX) + ',' + Math.round(tipY) + ' ' +
      Math.round(baseX + px) + ',' + Math.round(baseY + py) + ' ' +
      Math.round(baseX - px) + ',' + Math.round(baseY - py)
    );
    dom.arrow.style.display = '';
  }

  function renderStep() {
    var vw, vh, lay, rect, step, pad, hx, hy, hw, hh, rx, cutX, cutY, cutW, cutH, cutRx, shiftX, shiftY, rawX, rawY, handX, handY, i;
    if (!active || stepIdx < 0 || stepIdx >= STEP_COUNT || !dom.layer) { return; }
    step = STEPS[stepIdx];
    vw = global.innerWidth || 360;
    vh = global.innerHeight || 640;
    lay = getLayoutMetrics(vw, vh);
    rect = resolveStepRect(stepIdx);

    if (!rect) { return; }
    if (rect.skip) {
      if (!skipTimer) {
        skipTimer = setTimeout(function () {
          skipTimer = 0;
          if (active) { enterStep(stepIdx + 1); }
        }, 0);
      }
      return;
    }
    if (rect.done) {
      complete();
      return;
    }

    pad = step.round ? 6 : 7;
    hx = Math.max(4, Math.min(vw - 8, rect.left - pad));
    hy = Math.max(4, Math.min(vh - 8, rect.top - pad));
    hw = Math.max(24, Math.min(vw - hx - 4, rect.width + pad * 2));
    hh = Math.max(24, Math.min(vh - hy - 4, rect.height + pad * 2));
    rx = step.round ? Math.round(Math.max(hw, hh) * 0.5) : 18;

    cutX = hx;
    cutY = hy;
    cutW = hw;
    cutH = hh;
    cutRx = rx;
    if (rect.cellSize) {
      cutW = Math.max(hw, Math.round(rect.cellSize * 2.8));
      cutH = Math.max(hh, Math.round(rect.cellSize * 2.8));
      shiftX = (rect.ux || 0) * rect.cellSize * 0.35;
      shiftY = (rect.uy || 0) * rect.cellSize * 0.35;
      rawX = Math.round(rect.left + rect.width * 0.5 + shiftX - cutW * 0.5);
      rawY = Math.round(rect.top + rect.height * 0.5 + shiftY - cutH * 0.5);
      cutX = Math.max(4, rawX);
      cutY = Math.max(4, rawY);
      cutW = Math.max(24, Math.min(vw - cutX - 4, rawX + cutW - cutX));
      cutH = Math.max(24, Math.min(vh - cutY - 4, rawY + cutH - cutY));
      cutRx = Math.round(Math.min(cutW, cutH) * 0.28);
    }

    dom.hole.setAttribute('x', String(Math.round(cutX)));
    dom.hole.setAttribute('y', String(Math.round(cutY)));
    dom.hole.setAttribute('width', String(Math.round(cutW)));
    dom.hole.setAttribute('height', String(Math.round(cutH)));
    dom.hole.setAttribute('rx', String(cutRx));
    dom.hole.setAttribute('ry', String(cutRx));
    renderArrow(rect);

    dom.ring.style.left = Math.round(hx) + 'px';
    dom.ring.style.top = Math.round(hy) + 'px';
    dom.ring.style.width = Math.round(hw) + 'px';
    dom.ring.style.height = Math.round(hh) + 'px';
    if (step.round) { dom.ring.classList.add('tt-round'); }
    else { dom.ring.classList.remove('tt-round'); }

    dom.layer.classList.remove('tt-mode-tap');
    dom.layer.classList.remove('tt-mode-drag');
    dom.layer.classList.add(step.mode === 'drag' ? 'tt-mode-drag' : 'tt-mode-tap');

    if (dom.handImg) {
      for (i = 0; i < 4; i++) { dom.handImg.classList.remove('tt-drag-' + i); }
      if (step.mode === 'drag' && rect.dragDir !== undefined) {
        dom.handImg.classList.add('tt-drag-' + (rect.dragDir & 3));
      }
    }

    handX = Math.round(rect.left + rect.width * 0.5 - 20);
    handY = Math.round(rect.top + rect.height * 0.5 - 10);
    handX = Math.max(2, Math.min(vw - 58, handX));
    handY = Math.max(2, Math.min(vh - 58, handY));
    dom.hand.style.left = handX + 'px';
    dom.hand.style.top = handY + 'px';
    dom.ghostHand.style.left = handX + 'px';
    dom.ghostHand.style.top = handY + 'px';

    updateBubbleContent(step);
    positionBubble(hx, hy, hw, hh, vw, vh, lay);
  }

  function enterStep(idx) {
    var game = hooks.getGame ? hooks.getGame() : null;
    var view = hooks.getView ? hooks.getView() : null;
    var extra = hooks.getExtra ? hooks.getExtra() : null;
    var vw = global.innerWidth || 360, vh = global.innerHeight || 640, lay = getLayoutMetrics(vw, vh), ends;
    if (!active) { return; }
    if (idx >= STEP_COUNT) {
      complete();
      return;
    }
    clearTimers();
    stepIdx = idx;
    pannedStep = idx;
    if (idx === 0) {
      targetCell = null;
      if (game && game.running && hooks.onStopTrain) { hooks.onStopTrain(); }
      if (hooks.onSelectSmart) { hooks.onSelectSmart(); }
      if (game && view) {
        targetCell = pickStep1Cell(game, view, extra);
        ensureWorldVisible(targetCell.x + 0.5, targetCell.y + 0.5, vw, vh, lay);
      }
    } else if (idx === 1) {
      targetEnd = null;
      if (game && game.running && hooks.onStopTrain) { hooks.onStopTrain(); }
      if (game && view && game.openEnds) {
        ends = game.openEnds();
        if (ends && ends.length) {
          targetEnd = ends[0];
          ensureWorldVisible(targetEnd.ringX, targetEnd.ringY, vw, vh, lay);
        }
      }
    } else if (idx === 2) {
      if (game && game.running && hooks.onStopTrain) { hooks.onStopTrain(); }
    } else if (idx === 3) {
      if (game && !game.running && hooks.onStartTrain) { hooks.onStartTrain(); }
    }
    resetGhostTimer();
    renderStep();
    if (idx === 2 || idx === 3) {
      settleTimer = setTimeout(function () {
        settleTimer = 0;
        if (active) { renderStep(); }
      }, DOCK_TRANSITION_MS);
    }
  }

  // ---- 여러 곳 강조(시작역 고르기 등). 5단계 안내와 같은 고리와 막을 쓴다 ----
  var spot = { on: false, rings: [], holes: [], btn: null, onCancel: null };
  var SPOT_MIN_PX = 48;      // 고리 최소 지름(아이 손가락)
  var SPOT_PAD_PX = 6;
  var SVG_NS = 'http://www.w3.org/2000/svg';

  function spotTrim(n) {
    var doc = global.document, mask = doc.getElementById('tt-cutout-mask'), ring, hole;
    while (spot.rings.length > n) {
      dom.layer.removeChild(spot.rings.pop());
      mask.removeChild(spot.holes.pop());
    }
    while (spot.rings.length < n) {
      ring = doc.createElement('div'); hole = doc.createElementNS(SVG_NS, 'rect');
      ring.className = 'tt-ring tt-round'; ring.setAttribute('aria-hidden', 'true');
      hole.setAttribute('fill', 'black');
      dom.layer.appendChild(ring); mask.appendChild(hole);
      spot.rings.push(ring); spot.holes.push(hole);
    }
  }

  function spotPlace(rects) {
    var i, r, w, h, x, y, rad;
    for (i = 0; i < rects.length; i++) {
      r = rects[i];
      w = Math.round(Math.max(SPOT_MIN_PX, r.width + SPOT_PAD_PX * 2)); h = Math.round(Math.max(SPOT_MIN_PX, r.height + SPOT_PAD_PX * 2));
      x = Math.round(r.left + r.width * 0.5 - w * 0.5); y = Math.round(r.top + r.height * 0.5 - h * 0.5);
      rad = String(Math.round(Math.min(w, h) * 0.5));
      spot.rings[i].style.left = x + 'px'; spot.rings[i].style.top = y + 'px';
      spot.rings[i].style.width = w + 'px'; spot.rings[i].style.height = h + 'px';
      spot.holes[i].setAttribute('x', String(x)); spot.holes[i].setAttribute('y', String(y));
      spot.holes[i].setAttribute('width', String(w)); spot.holes[i].setAttribute('height', String(h));
      spot.holes[i].setAttribute('rx', rad); spot.holes[i].setAttribute('ry', rad);
    }
  }

  function spotlight(rects, onCancel) {
    if (!dom.layer || !rects) { return false; }
    if (active) { closeLayer(); }
    if (!spot.on) {
      dom.hole.setAttribute('width', '0'); dom.hole.setAttribute('height', '0');
      dom.layer.classList.remove('tt-hidden'); dom.layer.classList.add('tt-spot');
      spot.btn = global.document.createElement('button');
      spot.btn.type = 'button'; spot.btn.className = 'tt-btn tt-btn-skip tt-spot-cancel';
      spot.btn.setAttribute('aria-label', 'cancel'); spot.btn.textContent = '\u2715';
      dom.layer.appendChild(spot.btn);
      bindBtn(spot.btn, function () { var f = spot.onCancel; spotlightOff(); if (f) { f(); } });
      spot.on = true;
    }
    spot.onCancel = onCancel || null;
    spotTrim(rects.length); spotPlace(rects);
    return true;
  }

  function spotlightOff() {
    if (!spot.on) { return; }
    spotTrim(0);
    if (spot.btn && spot.btn.parentNode) { spot.btn.parentNode.removeChild(spot.btn); }
    spot.btn = null; spot.on = false; spot.onCancel = null;
    dom.layer.classList.remove('tt-spot'); dom.layer.classList.add('tt-hidden');
  }

  function closeLayer() {
    active = false;
    stepIdx = -1;
    targetCell = null;
    targetEnd = null;
    pannedStep = -1;
    clearTimers();
    setGhostOn(false);
    if (dom.layer) { dom.layer.classList.add('tt-hidden'); }
  }

  function complete() {
    if (!active) { return; }
    playSound('quizOk');
    markSeen();
    closeLayer();
  }

  function skip() {
    if (!active) { return; }
    playSound('tap');
    markSeen();
    closeLayer();
  }

  function next() {
    if (!active) { return; }
    if (stepIdx >= STEP_COUNT - 1) {
      complete();
      return;
    }
    playSound('tap');
    enterStep(stepIdx + 1);
  }

  function start(isReplay) {
    if (!isReplay && isSeen()) { return false; }
    if (hooks.isOpen && !hooks.isOpen()) { return false; }
    if (!isReplay && hooks.isMission && hooks.isMission()) { return false; }
    if (global.TrainQuizUi && global.TrainQuizUi.isOpen && global.TrainQuizUi.isOpen()) { return false; }
    if (global.TrainHome && global.TrainHome.isOpen && global.TrainHome.isOpen()) { return false; }
    if (global.TrainMissionUi && global.TrainMissionUi.isOpen && global.TrainMissionUi.isOpen()) { return false; }
    ensureDom();
    if (!dom.layer) { return false; }
    spotlightOff();
    active = true;
    dom.layer.classList.remove('tt-hidden');
    enterStep(0);
    return true;
  }

  function stop() {
    spotlightOff();
    if (!active) { return; }
    closeLayer();
  }

  function notify(eventName, payload) {
    if (!active) { return; }
    resetGhostTimer();
    if (stepIdx === 0) {
      if (eventName === 'place' || eventName === 'path') {
        enterStep(1);
      }
    } else if (stepIdx === 1) {
      if (eventName === 'dragEnd' || eventName === 'place' || eventName === 'path') {
        enterStep(2);
      }
    } else if (stepIdx === 2) {
      if (eventName === 'depart' || (eventName === 'go' && payload && payload.running)) {
        enterStep(3);
      }
    } else if (stepIdx === 3) {
      if (eventName === 'horn') {
        enterStep(4);
      }
    } else if (stepIdx === 4) {
      if (eventName === 'quiz') {
        complete();
      }
    }
  }

  function reposition() {
    if (!active) { return; }
    renderStep();
  }

  function init(hostHooks) {
    hooks = hostHooks || {};
    ensureDom();
    if (initialized) { return; }
    initialized = true;
    global.addEventListener('resize', reposition);
    if (global.document) {
      global.document.addEventListener('pointerdown', function () {
        if (active) { resetGhostTimer(); }
      }, true);
    }
  }

  global.TrainTutorial = {
    init: init,
    start: start,
    stop: stop,
    hide: stop,
    skip: skip,
    next: next,
    notify: notify,
    reposition: reposition,
    isActive: function () { return active; },
    currentStep: function () { return active ? (stepIdx + 1) : 0; },
    isSeen: isSeen,
    spotlight: spotlight,
    spotlightOff: spotlightOff
  };
})(window);
