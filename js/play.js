/* 놀이 화면: 선 긋기, 조각 놓기, 지우개, 되돌리기, 기차 출발. 규칙은 TrainLogic이 맡는다.
   window.TrainPlay.open() / close(). 열려 있고 움직임이 있을 때만 그린다. */
(function () {
  var MAX_SCALE = 1.5;
  var COLS = 12, ROWS = 7;
  var HOLD_MS = 800;           // 모두 지우기: 길게 누르는 시간
  var TAP_SLOP = 14;           // 이만큼 안 움직이면 탭(px)
  var TAP_MS = 350;            // 이보다 짧게 눌렀다 뗄 때만 탭
  var BTN_MS = 600;            // 단추도 이보다 짧게
  var EDGE = 56;               // 화면 외곽(쥐는 자리) 폭
  var EDGE_SLOP = 18;          // 외곽에서 흔들려도 탭으로 보는 범위
  var EDGE_MOVE = 26, EDGE_IN = 16, EDGE_FAR = 40;   // 외곽에서 긋기로 인정하는 움직임
  var STALE_MS = 5000;
  var ORDER = ['straight', 'curve', 'cross', 'station', 'tunnel'];

  var $ = function (id) { return document.getElementById(id); };
  var canvas = $('boardCanvas');
  var ctx = canvas.getContext('2d');
  var layer = document.createElement('canvas');   // 배경 + 선로(version이 바뀔 때만 다시 그림)
  var lctx = layer.getContext('2d');
  var boardEl = $('board');
  var btn = { draw: $('bDraw'), piece: $('bPiece'), erase: $('bErase'), undo: $('bUndo'), clear: $('bClear'), go: $('bGo'), home: $('bHome') };
  var palette = $('barPiece');

  var game = TrainLogic.createGame({ w: COLS, h: ROWS });
  var opened = false;
  var mode = 'draw';           // 'draw' | 'piece'
  var eraser = false;
  var selected = 'straight';
  var scale = 1, W = 0, H = 0, cell = 1, ox = 0, oy = 0;
  var layerVersion = -1, layerDirty = true;
  var rafId = 0, last = 0;
  var havePose = false;
  var userUndo = 0;            // 사용자가 만든 되돌리기 칸 수(시작 고리는 되돌리지 않는다)
  var starterMade = false;
  var visAngle = 0, angleInit = false, settling = false;
  var shownUndo = null, shownRun = null;

  // 입력 상태
  var activeId = null, stroking = false, downX = 0, downY = 0, moved = false, downCell = null;

  /* ---------- 선로 그리기 ---------- */
  function trace(c, k, s) {
    c.beginPath();
    if (k.arc) { c.arc(k.cx * s, k.cy * s, k.r * s, k.start, k.end, k.ccw); }
    else { c.moveTo(k.x0 * s, k.y0 * s); c.lineTo(k.x1 * s, k.y1 * s); }
  }

  // 한 조각의 선로. c는 칸 가운데로 옮겨진 상태, s는 칸 크기
  function drawLinks(c, links, s) {
    var i, k, ks = [];
    for (i = 0; i < links.length; i++) { ks.push(game.geometry(links[i][0], links[i][1])); }
    c.lineCap = 'butt';
    c.setLineDash([]);
    c.strokeStyle = '#a89070'; c.lineWidth = s * 0.4;
    for (i = 0; i < ks.length; i++) { trace(c, ks[i], s); c.stroke(); }
    c.strokeStyle = '#6d4c2c'; c.lineWidth = s * 0.34;
    c.setLineDash([s * 0.07, s * 0.1]);
    for (i = 0; i < ks.length; i++) { trace(c, ks[i], s); c.stroke(); }
    c.setLineDash([]);
    c.strokeStyle = '#5a5f66'; c.lineWidth = s * 0.22;
    for (i = 0; i < ks.length; i++) { trace(c, ks[i], s); c.stroke(); }
    c.strokeStyle = '#b9a07a'; c.lineWidth = s * 0.11;
    for (i = 0; i < ks.length; i++) { trace(c, ks[i], s); c.stroke(); }
  }

  // 역과 터널의 장식 (선로 위에 얹는다)
  function drawDecor(c, type, links, s) {
    var k, a;
    if (type !== 'station' && type !== 'tunnel') { return; }
    k = game.geometry(links[0][0], links[0][1]);
    a = k.heading;
    c.save();
    c.rotate(a);
    if (type === 'station') {
      c.fillStyle = '#ffe0b2'; c.fillRect(-0.3 * s, -0.47 * s, 0.6 * s, 0.17 * s);
      c.fillStyle = '#e53935'; c.fillRect(-0.34 * s, -0.5 * s, 0.68 * s, 0.07 * s);
      c.fillStyle = '#fff'; c.fillRect(-0.26 * s, 0.31 * s, 0.52 * s, 0.1 * s);
    } else {
      c.fillStyle = '#78909c';
      c.beginPath();
      c.moveTo(-0.2 * s, -0.46 * s); c.lineTo(0.2 * s, -0.46 * s);
      c.lineTo(0.2 * s, 0.46 * s); c.lineTo(-0.2 * s, 0.46 * s);
      c.closePath(); c.fill();
      c.fillStyle = '#546e7a'; c.fillRect(-0.2 * s, -0.46 * s, 0.05 * s, 0.92 * s); c.fillRect(0.15 * s, -0.46 * s, 0.05 * s, 0.92 * s);
      c.fillStyle = '#263238';
      c.beginPath(); c.arc(-0.2 * s, 0, 0.13 * s, 0, Math.PI * 2); c.fill();
      c.beginPath(); c.arc(0.2 * s, 0, 0.13 * s, 0, Math.PI * 2); c.fill();
    }
    c.restore();
  }

  function drawPiece(c, type, links, s) {
    drawLinks(c, links, s);
    drawDecor(c, type, links, s);
  }

  function renderLayer() {
    var x, y, c = lctx;
    if (layer.width !== canvas.width) { layer.width = canvas.width; }
    if (layer.height !== canvas.height) { layer.height = canvas.height; }
    c.setTransform(scale, 0, 0, scale, 0, 0);
    c.fillStyle = '#7ec8f0'; c.fillRect(0, 0, W, H);
    c.fillStyle = '#ffffff';
    c.fillRect(ox - 4, oy - 4, cell * COLS + 8, cell * ROWS + 8);
    for (y = 0; y < ROWS; y++) {
      for (x = 0; x < COLS; x++) {
        c.fillStyle = ((x + y) % 2) ? '#8fd17f' : '#82c872';
        c.fillRect(ox + x * cell, oy + y * cell, cell, cell);
      }
    }
    game.eachPiece(function (px, py, piece, links) {
      c.save();
      c.translate(ox + (px + 0.5) * cell, oy + (py + 0.5) * cell);
      drawPiece(c, piece.t, links, cell);
      c.restore();
    });
    layerVersion = game.version;
    layerDirty = false;
  }

  /* ---------- 기차 ---------- */
  function drawTrain(p, angle) {
    var s = cell, c = ctx;
    c.save();
    c.translate(ox + p.x * s, oy + p.y * s);
    c.rotate(angle);
    // 몸통(앞이 +x)
    c.fillStyle = '#c62828'; c.fillRect(-0.42 * s, -0.2 * s, 0.34 * s, 0.4 * s);   // 운전실
    c.fillStyle = '#9e1f1f'; c.fillRect(-0.45 * s, -0.23 * s, 0.4 * s, 0.05 * s); c.fillRect(-0.45 * s, 0.18 * s, 0.4 * s, 0.05 * s);
    c.fillStyle = '#e53935';
    c.beginPath(); c.moveTo(-0.1 * s, -0.17 * s); c.lineTo(0.28 * s, -0.17 * s); c.arc(0.28 * s, 0, 0.17 * s, -Math.PI / 2, Math.PI / 2); c.lineTo(-0.1 * s, 0.17 * s); c.closePath(); c.fill();
    c.fillStyle = '#323744'; c.beginPath(); c.arc(0.12 * s, 0, 0.07 * s, 0, Math.PI * 2); c.fill();   // 굴뚝
    c.fillStyle = '#fff3d6'; c.fillRect(-0.34 * s, -0.1 * s, 0.14 * s, 0.2 * s);
    c.fillStyle = '#ffd740'; c.beginPath(); c.arc(0.42 * s, 0, 0.06 * s, 0, Math.PI * 2); c.fill();   // 전조등
    c.restore();
  }

  function shortest(d) {
    while (d > Math.PI) { d -= Math.PI * 2; }
    while (d < -Math.PI) { d += Math.PI * 2; }
    return d;
  }

  function draw(dt) {
    var p, d, step;
    if (layerDirty || layerVersion !== game.version) { renderLayer(); }
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.drawImage(layer, 0, 0);
    ctx.setTransform(scale, 0, 0, scale, 0, 0);
    settling = false;
    p = game.pose(0);
    havePose = !!p;
    if (p) {
      if (!angleInit) { visAngle = p.angle; angleInit = true; }
      d = shortest(p.angle - visAngle);
      if (Math.abs(d) > 0.01) {
        step = Math.min(1, dt * 14);   // 방향이 바뀔 때 부드럽게 돈다
        visAngle += d * step;
        settling = true;
      } else { visAngle = p.angle; }
      drawTrain(p, visAngle);
    } else { angleInit = false; }
  }

  /* ---------- 반복 ---------- */
  function frame(now) {
    rafId = 0;
    if (!opened || document.hidden) { return; }
    var dt = (now - last) / 1000;
    last = now;
    if (dt > 0.1) { dt = 0.1; }
    if (dt < 0) { dt = 0; }
    game.update(dt);
    game.takeEvents();      // 소리는 이번에 만들지 않는다. 쌓이지 않게 비운다
    draw(dt);
    syncButtons();
    // 선로가 없어 기차가 없으면 주행 중이어도 그리기를 멈춘다(선로를 다시 깔면 redraw가 되살린다)
    if ((game.running && havePose) || settling) { rafId = requestAnimationFrame(frame); }
  }

  function wake() {
    if (rafId || !opened || document.hidden) { return; }
    last = performance.now();
    rafId = requestAnimationFrame(frame);
  }

  function redraw() {   // 움직임이 없을 때 한 번만 그린다
    wake();
  }

  /* ---------- 버튼 ---------- */
  function setOn(el, on) { if (on) { el.classList.add('on'); } else { el.classList.remove('on'); } }

  function syncButtons() {
    var canUndo = userUndo > 0, running = game.running, k, pb;
    if (shownUndo !== canUndo) { shownUndo = canUndo; if (canUndo) { btn.undo.classList.remove('off'); } else { btn.undo.classList.add('off'); } }
    if (shownRun !== running) { shownRun = running; if (running) { btn.go.classList.add('running'); } else { btn.go.classList.remove('running'); } }
    setOn(btn.draw, mode === 'draw' && !eraser);
    setOn(btn.piece, mode === 'piece' && !eraser);
    setOn(btn.erase, eraser);
    palette.hidden = mode !== 'piece';
    pb = palette.children;
    for (k = 0; k < pb.length; k++) { setOn(pb[k], pb[k].getAttribute('data-t') === selected && !eraser); }
  }

  function shake(el) {
    el.classList.remove('shake');
    void el.offsetWidth;
    el.classList.add('shake');
  }

  function buildPalette() {
    var names = [], k, name, b, cv, c, size, px;
    for (k = 0; k < ORDER.length; k++) { if (game.shape.pieces[ORDER[k]]) { names.push(ORDER[k]); } }
    for (name in game.shape.pieces) {   // 모르는 조각도 목록에 넣는다
      if (Object.prototype.hasOwnProperty.call(game.shape.pieces, name) && names.indexOf(name) < 0) { names.push(name); }
    }
    palette.innerHTML = '';
    px = 48;
    size = Math.round(px * Math.min(window.devicePixelRatio || 1, MAX_SCALE));
    names.forEach(function (n) {
      b = document.createElement('button');
      b.type = 'button'; b.className = 'btn'; b.setAttribute('data-t', n); b.setAttribute('aria-label', n);
      cv = document.createElement('canvas'); cv.width = size; cv.height = size;
      c = cv.getContext('2d');
      c.fillStyle = '#8fd17f'; c.fillRect(0, 0, size, size);
      c.translate(size / 2, size / 2);
      drawPiece(c, n, game.shape.pieces[n].links, size);
      b.appendChild(cv);
      pressable(b, function () { selected = n; eraser = false; syncButtons(); });
      palette.appendChild(b);
    });
    if (names.indexOf(selected) < 0) { selected = names[0]; }
  }

  // 크기 맞추기
  function resize() {
    if (!opened) { return; }
    var r = boardEl.getBoundingClientRect();
    scale = Math.min(window.devicePixelRatio || 1, MAX_SCALE);
    W = Math.max(1, Math.floor(r.width)); H = Math.max(1, Math.floor(r.height));
    canvas.width = Math.round(W * scale); canvas.height = Math.round(H * scale);
    cell = Math.max(8, Math.floor(Math.min((W - 12) / COLS, (H - 12) / ROWS)));
    ox = Math.floor((W - cell * COLS) / 2); oy = Math.floor((H - cell * ROWS) / 2);
    layerDirty = true;
    redraw();
  }

  /* ---------- 터치 ----------
     포인터를 각각 따로 추적한다. 쥐고 있는 손가락(오래 닿음, 외곽, 흔들림)은 조작으로 치지 않고,
     실제로 움직인 손가락이 긋기를 시작한다. 한 번에 한 손가락만 긋는다. */
  var ptrs = {};          // pointerId -> {sx, sy, t0, tl, edge, moved, failed}
  var owner = null;       // 지금 긋는 포인터

  function nowMs() { return (window.performance && performance.now) ? performance.now() : Date.now(); }

  function edgeOf(x, y) {
    return { l: x < EDGE, r: x > window.innerWidth - EDGE, t: y < EDGE, b: y > window.innerHeight - EDGE };
  }

  function toCell(x, y) {
    var r = canvas.getBoundingClientRect();
    return { px: (x - r.left - ox) / cell, py: (y - r.top - oy) / cell };
  }

  function counted(changed) {   // 되돌릴 수 있는 변경이 생겼으면 센다
    if (changed) { userUndo = Math.min(userUndo + 1, 49); }
    return changed;
  }

  function finishOwner(cancel) {
    if (owner !== null) {
      if (cancel) { game.strokeCancel(); } else { counted(game.strokeEnd()); }
      owner = null;
    }
  }

  function resetAll() {
    finishOwner(true);
    ptrs = {};
    holdStop();
    redraw();
  }

  function prune(now) {
    var id, p;
    if (owner !== null && ptrs[owner] && now - ptrs[owner].tl > STALE_MS) { finishOwner(false); }
    for (id in ptrs) {
      p = ptrs[id];
      if (p && now - p.tl > 60000) { delete ptrs[id]; }
    }
  }

  function strokeTool() { return eraser ? 'erase' : (mode === 'draw' ? 'draw' : null); }

  // 처음 닿은 자리에서 충분히 움직였는가
  function qualifies(p, x, y) {
    var dx = x - p.sx, dy = y - p.sy, dist = Math.sqrt(dx * dx + dy * dy), inward = 0;
    var e = p.edge;
    if (!(e.l || e.r || e.t || e.b)) { return dist >= TAP_SLOP; }
    if (dist >= EDGE_FAR) { return true; }
    if (dist < EDGE_MOVE) { return false; }
    if (e.l) { inward = Math.max(inward, dx); }
    if (e.r) { inward = Math.max(inward, -dx); }
    if (e.t) { inward = Math.max(inward, dy); }
    if (e.b) { inward = Math.max(inward, -dy); }
    return inward >= EDGE_IN;
  }

  function onDown(e) {
    if (e.pointerType === 'mouse' && e.button !== 0) { return; }
    e.preventDefault();
    var now = nowMs();
    prune(now);
    ptrs[e.pointerId] = { sx: e.clientX, sy: e.clientY, t0: now, tl: now, edge: edgeOf(e.clientX, e.clientY), moved: false, failed: false };
    try { canvas.setPointerCapture(e.pointerId); } catch (err) { /* 무시 */ }
  }

  function onMove(e) {
    var p = ptrs[e.pointerId], now, c, dx, dy, slop;
    if (!p) { return; }
    e.preventDefault();
    now = nowMs();
    p.tl = now;
    if (owner === e.pointerId) {
      c = toCell(e.clientX, e.clientY);
      if (game.strokeTo(c.px, c.py)) { redraw(); }
      return;
    }
    dx = e.clientX - p.sx; dy = e.clientY - p.sy;
    slop = (p.edge.l || p.edge.r || p.edge.t || p.edge.b) ? EDGE_SLOP : TAP_SLOP;
    if (dx * dx + dy * dy > slop * slop) { p.moved = true; }
    if (owner !== null) { prune(now); }
    if (owner !== null || p.failed || !strokeTool() || !qualifies(p, e.clientX, e.clientY)) { return; }
    c = toCell(p.sx, p.sy);                       // 처음 닿은 점부터 이어서 긋는다
    if (!game.strokeStart(c.px, c.py, strokeTool())) {
      c = toCell(e.clientX, e.clientY);
      if (!game.strokeStart(c.px, c.py, strokeTool())) { p.failed = true; return; }
    }
    owner = e.pointerId;
    c = toCell(e.clientX, e.clientY);
    game.strokeTo(c.px, c.py);
    redraw();
  }

  function onEnd(e, cancel) {
    var p = ptrs[e.pointerId], now = nowMs(), c, x, y;
    if (!p) { return; }
    delete ptrs[e.pointerId];
    if (owner === e.pointerId) {
      if (!cancel) { onEndMove(e); }
      finishOwner(cancel);
      redraw();
      return;
    }
    if (cancel || p.moved || now - p.t0 > TAP_MS || owner !== null) { return; }   // 짧은 탭만 인정
    c = toCell(p.sx, p.sy);
    x = Math.floor(c.px); y = Math.floor(c.py);
    if (x < 0 || y < 0 || x >= COLS || y >= ROWS) { return; }
    if (eraser) { counted(game.erase(x, y)); }
    else if (mode === 'piece') { tapPiece(x, y); }
    else if (game.strokeStart(c.px, c.py, 'draw')) { counted(game.strokeEnd()); }
    redraw();
  }

  function onEndMove(e) {
    var c = toCell(e.clientX, e.clientY);
    game.strokeTo(c.px, c.py);
  }

  // 조각 놓기: 같은 종류가 있으면 돌리고, 다른 종류면 바꾸고, 비었으면 놓는다
  function tapPiece(x, y) {
    var p = game.get(x, y);
    if (p && p.t === selected) { counted(game.rotate(x, y)); }
    else { counted(game.place(x, y, selected)); }
  }

  /* ---------- 단추 연결 ---------- */
  // 단추는 포인터 이벤트로 처리한다(다른 손가락이 닿아 있어도 눌린다). 짧게 눌렀다 뗄 때만 인정한다.
  var lastBtnPtr = 0;
  function pressable(el, action) {
    var down = {};
    el.addEventListener('pointerdown', function (e) {
      if (e.pointerType === 'mouse' && e.button !== 0) { return; }
      e.preventDefault();
      var t = nowMs(), k;
      for (k in down) { if (t - down[k] > STALE_MS) { delete down[k]; } }
      down[e.pointerId] = t; lastBtnPtr = t;
    });
    el.addEventListener('pointerup', function (e) {
      var t0 = down[e.pointerId], t = nowMs(), r;
      delete down[e.pointerId];
      lastBtnPtr = t;
      if (t0 === undefined || t - t0 > BTN_MS) { return; }
      r = el.getBoundingClientRect();
      if (e.clientX < r.left - 10 || e.clientX > r.right + 10 || e.clientY < r.top - 10 || e.clientY > r.bottom + 10) { return; }
      lastBtnPtr = t;
      e.preventDefault();
      action();
    });
    el.addEventListener('pointercancel', function (e) { delete down[e.pointerId]; });
    el.addEventListener('click', function () {   // 키보드 등 포인터 없이 온 클릭만
      if (nowMs() - lastBtnPtr > 800) { action(); }
    });
  }

  var holdTimer = 0, holdId = null;
  function holdStop() {
    if (holdTimer) { clearTimeout(holdTimer); holdTimer = 0; }
    btn.clear.classList.remove('holding');
    holdId = null;
  }

  function bind() {
    canvas.addEventListener('pointerdown', onDown);
    canvas.addEventListener('pointermove', onMove);
    canvas.addEventListener('pointerup', function (e) { onEnd(e, false); });
    canvas.addEventListener('pointercancel', function (e) { onEnd(e, true); });
    canvas.addEventListener('lostpointercapture', function (e) { onEnd(e, false); });
    document.addEventListener('contextmenu', function (e) { e.preventDefault(); });
    document.addEventListener('gesturestart', function (e) { e.preventDefault(); });
    document.addEventListener('touchmove', function (e) { e.preventDefault(); }, { passive: false });

    pressable(btn.draw, function () { mode = 'draw'; eraser = false; syncButtons(); resize(); });
    pressable(btn.piece, function () { mode = 'piece'; eraser = false; syncButtons(); resize(); });
    pressable(btn.erase, function () { eraser = !eraser; syncButtons(); });
    pressable(btn.undo, function () {
      if (owner === null && userUndo > 0 && game.undo()) { userUndo--; } else { shake(btn.undo); }
      redraw();
    });
    pressable(btn.go, function () {
      if (game.running) { game.stopTrain(); }
      else if (!game.startTrain()) { shake(btn.go); }
      redraw();
    });
    pressable(btn.home, function () { if (window.TrainApp) { window.TrainApp.goHome(); } });

    // 모두 지우기는 길게 눌러야 한다
    btn.clear.addEventListener('pointerdown', function (e) {
      if (e.pointerType === 'mouse' && e.button !== 0) { return; }
      e.preventDefault();
      holdStop();
      holdId = e.pointerId;
      btn.clear.classList.add('holding');
      holdTimer = setTimeout(function () {
        holdTimer = 0;
        holdStop();
        counted(game.clear());
        redraw();
      }, HOLD_MS);
    });
    ['pointerup', 'pointercancel', 'pointerleave'].forEach(function (n) {
      btn.clear.addEventListener(n, function (e) {
        if (holdId === null || e.pointerId !== holdId) { return; }
        if (holdTimer) { shake(btn.clear); }   // 너무 일찍 뗌: 흔들어 알려 준다
        holdStop();
      });
    });

    window.addEventListener('resize', resize);
    window.addEventListener('orientationchange', function () { setTimeout(resize, 150); });
    document.addEventListener('visibilitychange', function () {
      if (document.hidden) { resetAll(); } else { redraw(); }
    });
    window.addEventListener('blur', resetAll);
  }

  // 처음 여는 자유 놀이: 판 가운데에 작은 고리(4x3칸)를 놓고 기차를 달리게 한다.
  // 저장이 생기면 저장이 없을 때만 부르도록 바꾼다. 되돌리기 칸에는 세지 않는다.
  function seedStarter() {
    var x0 = Math.floor((COLS - 4) / 2), y0 = Math.floor((ROWS - 3) / 2), x1 = x0 + 3, y1 = y0 + 2, i;
    for (i = x0 + 1; i < x1; i++) { game.place(i, y0, 'straight', 0); game.place(i, y1, 'straight', 0); }
    game.place(x0, y0 + 1, 'straight', 1); game.place(x1, y0 + 1, 'straight', 1);
    game.place(x0, y0, 'curve', 1); game.place(x1, y0, 'curve', 2);
    game.place(x1, y1, 'curve', 3); game.place(x0, y1, 'curve', 0);
    return game.startTrain(x0 + 1, y0);
  }

  buildPalette();
  bind();

  window.TrainPlay = {
    open: function () {
      if (!starterMade) { starterMade = true; seedStarter(); }
      opened = true;
      syncButtons();
      resize();
      redraw();
    },
    close: function () {
      resetAll();
      game.stopTrain();
      opened = false;
      if (rafId) { cancelAnimationFrame(rafId); rafId = 0; }
    },
    game: game
  };
})();
