/* 화면 이동과 확대(카메라). 그리기, 입력 판정, 선로 규칙을 모른다. (SPEC 4절)

역할: 칸 좌표 <-> 화면 px 변환 한 쌍, 이동, 확대, 관성, 판 끝 저항, 마지막 타일 보이기,
      가기(애니메이션), 전체 보기, 따라가기. 카메라는 여기에만 있다(같은 상태를 두 곳에 두지 않는다).
좌표: 칸 1개 = 1, 칸 (x,y)의 가운데는 (x+0.5,y+0.5). z = 칸 하나의 화면 px. 카메라 (cx,cy) = 작업 영역 가운데에 오는 칸 좌표.
작업 영역: 화면에서 위 inset.top, 아래 inset.bottom을 뺀 부분.

  var v = TrainView.create({ layout: 'big' });         // 'big' | 'small'(SPEC 3-1). 판 크기(칸) boardCells 기본 128
  v.setViewport(wPx, hPx, {top: px, bottom: px});       // 화면 크기가 바뀔 때
  v.setCellSource(fn)      // fn() -> [x0,y0,x1,y1,...] 선로가 있는 칸 목록(평평한 숫자 배열). 마지막 타일 규칙용
  v.toScreen(cx, cy) -> {x,y}(px, 재사용 객체)    v.toCell(sx, sy, out?) -> {x,y}(칸, 기본 새 객체 / out 지정 시 재사용)
  손으로: v.touchStart() -> v.pan(dxPx,dyPx) / v.zoomAt(sxPx,syPx,factor) ... -> v.touchEnd(vxPx/s, vyPx/s)
  v.goTo(cx,cy,ms[,z])  v.goToTrain(cx,cy)  v.goToStation(cx,cy)  v.fit(x0,y0,x1,y1)  v.toggleFit(x0,y0,x1,y1)
  v.setFollowing(bool)  v.isFollowing()  v.follow(pose{x,y,hx,hy}|null) -> 움직였으면 true
  v.update(dtMs) -> 움직였으면 true      v.isMoving()
  v.camera() -> [cx,cy,z](새 배열)   v.setCamera([cx,cy,z])   v.visible() -> {x0,y0,x1,y1}(칸, 재사용 객체)
  v.defaultZ() -> 새로 놓기 시작할 때 z
의존: 없음. 브라우저는 window.TrainView, Node는 require. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) { module.exports = factory(); }
  else { root.TrainView = factory(); }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  // ---- 기준값 (SPEC 4절). 배치별 표: [축소 한도, 확대 한도, 기본 z, 전체 보기 최소, 전체 보기 최대]
  var LAYOUT_Z = {
    big:   { zMin: 40, zMax: 120, zDefault: 72, fitMin: 12, fitMax: 96 },
    small: { zMin: 32, zMax: 88,  zDefault: 44, fitMin: 12, fitMax: 72 }
  };
  var BOARD_CELLS = 128;            // 판 한 변(칸)
  var EDGE_RESIST = 0.35;           // 한도를 넘길 때 움직임 배율
  var EDGE_OVERSHOOT_CELLS = 1;     // 판 끝을 넘어갈 수 있는 최대(칸)
  var ZOOM_OVERSHOOT_LOG = 0.25;    // 확대 한도를 넘어갈 수 있는 최대(ln z 기준)
  var ZOOM_RETURN_MS = 200;         // 한도로 복귀
  var EDGE_RETURN_MS = 250;         // 판 끝 복귀
  var LAST_TILE_MS = 300;           // 마지막 타일 보이기 되돌아옴
  var LAST_TILE_INSET_CELLS = 2;    // 선로 칸이 안쪽으로 들어와 있어야 하는 칸 수
  var FIT_MS = 400;                 // 전체 보기
  var FIT_MARGIN_CELLS = 1;         // 전체 보기의 사방 여유
  var GO_MS = 400;                  // 가기
  var GO_FAR_MS = 600;              // 2화면보다 멀 때
  var GO_FAR_SCREENS = 2;
  var GO_TRAIN_MIN_Z = 32;          // 기차로 갈 때 이보다 작으면 기본 z로
  var INERTIA_MIN_SPEED = 150;      // px/s 미만이면 관성 없음
  var INERTIA_MAX_SPEED = 1800;     // px/s
  var INERTIA_HALF_MS = 120;        // 속도가 절반이 되는 시간
  var INERTIA_MAX_MS = 500;
  var INERTIA_MAX_WIDTH_RATIO = 0.5;// 합계 이동 한도(화면 폭 비율)
  var FOLLOW_TAU_MS = 350;          // 따라가기 시간 상수
  var FOLLOW_DEAD_RATIO = 0.3;      // 기차가 작업 영역 가운데 이 비율 안이면 안 움직임
  var FOLLOW_LEAD_CELLS = 1;        // 기차 앞쪽 목표 거리
  var FOLLOW_REST_AFTER_TOUCH_MS = 2000;
  var Z_ABS_MIN = 12, Z_ABS_MAX = 120;
  var EPS = 1e-6;

  function clamp(v, lo, hi) { return v < lo ? lo : (v > hi ? hi : v); }
  function allFinite() { for (var i = 0; i < arguments.length; i++) { if (typeof arguments[i] !== 'number' || !isFinite(arguments[i])) { return false; } } return true; }
  function smooth(t) { return t * t * (3 - 2 * t); }

  /* 한도 [lo,hi] 밖으로 나가려는 움직임만 k배로 줄이고, 안쪽으로 돌아오는 움직임은 그대로 둔다.
     pos: 현재, delta: 원래 움직임, over: 한도 밖 허용 최대. 새 위치를 돌려준다. */
  function resist(pos, delta, lo, hi, k, over) {
    var free, np;
    if (delta > 0) { free = pos >= hi ? 0 : Math.min(delta, hi - pos); np = pos + free + (delta - free) * k; }
    else if (delta < 0) { free = pos <= lo ? 0 : Math.min(-delta, pos - lo); np = pos - free + (delta + free) * k; }
    else { np = pos; }
    return clamp(np, lo - over, hi + over);
  }

  function create(opts) {
    opts = opts || {};
    var lim = LAYOUT_Z[opts.layout === 'small' ? 'small' : 'big'];
    var boardCells = opts.boardCells || BOARD_CELLS;

    // ---- 상태 (카메라와 애니메이션)
    var camX = boardCells / 2, camY = boardCells / 2, zoom = lim.zDefault;
    var viewW = 1000, viewH = 600, insetTop = 0, insetBottom = 0;
    var cellSource = null;
    var handDown = false, zoomedByHand = false, followOn = false, followPose = null;
    var clockMs = 0, lastTouchEndMs = -1e9, lastDtMs = 16;
    var fitCam = null, beforeFitCam = null;            // 전체 보기 토글용
    var tween = { on: false, t: 0, ms: 1, fx: 0, fy: 0, fz: 0, tx: 0, ty: 0, tz: 0 };
    var inertia = { on: false, t: 0, vx: 0, vy: 0, doneX: 0, doneY: 0 };
    var outPt = { x: 0, y: 0 }, outVis = { x0: 0, y0: 0, x1: 0, y1: 0 };
    var outShift = { x: 0, y: 0 };

    // ---- 작업 영역 (화면 px)
    function workH() { return Math.max(1, viewH - insetTop - insetBottom); }
    function workCenterY() { return insetTop + workH() / 2; }
    function workCenterX() { return viewW / 2; }

    var api = {};

    /** 화면 크기와 위·아래 가려지는 높이(px)를 정한다. */
    api.setViewport = function (wPx, hPx, inset) {
      viewW = wPx; viewH = hPx;
      insetTop = (inset && inset.top) || 0;
      insetBottom = (inset && inset.bottom) || 0;
    };
    /** 마지막 타일 규칙용 선로 칸 목록 함수. fn() -> [x0,y0,x1,y1,...] */
    api.setCellSource = function (fn) { cellSource = fn; };
    /** 새로 놓기 시작할 때 기본 z. */
    api.defaultZ = function () { return lim.zDefault; };

    // ---- 변환 한 쌍 (SPEC 4-4 완료 조건 1)
    /** 칸 좌표 -> 화면 px. 반환 객체는 다음 호출 때 덮어쓴다. */
    api.toScreen = function (cx, cy) {
      outPt.x = workCenterX() + (cx - camX) * zoom;
      outPt.y = workCenterY() + (cy - camY) * zoom;
      return outPt;
    };
    /** 화면 px -> 칸 좌표(소수). 기본은 새 객체 반환(out을 주면 거기에 쓴다). */
    api.toCell = function (sx, sy, out) {
      var pt = out || { x: 0, y: 0 };
      pt.x = camX + (sx - workCenterX()) / zoom;
      pt.y = camY + (sy - workCenterY()) / zoom;
      return pt;
    };
    /** 화면 전체에 보이는 칸 사각형. */
    api.visible = function () {
      outVis.x0 = camX - workCenterX() / zoom;
      outVis.x1 = camX + (viewW - workCenterX()) / zoom;
      outVis.y0 = camY - workCenterY() / zoom;
      outVis.y1 = camY + (viewH - workCenterY()) / zoom;
      return outVis;
    };
    api.camera = function () { return [camX, camY, zoom]; };
    /** 저장된 카메라를 복원(손 한도와 상관없이 12~120 안으로만 자른다). */
    api.setCamera = function (cam) {
      stopMotion();
      camX = clamp(+cam[0], -EDGE_OVERSHOOT_CELLS, boardCells + EDGE_OVERSHOOT_CELLS);
      camY = clamp(+cam[1], -EDGE_OVERSHOOT_CELLS, boardCells + EDGE_OVERSHOOT_CELLS);
      zoom = clamp(+cam[2], Z_ABS_MIN, Z_ABS_MAX);
      zoomedByHand = false;
    };
    api.isMoving = function () { return tween.on || inertia.on; };

    function stopMotion() { tween.on = false; inertia.on = false; }

    // ---- 손으로 이동과 확대
    /** 손이 판에 닿기 시작. 가기와 관성을 멈춘다. */
    api.touchStart = function () { handDown = true; stopMotion(); };

    /** 화면을 dx,dy px만큼 손으로 옮긴다(손가락이 간 방향). 따라가기를 끈다. */
    api.pan = function (dxPx, dyPx) {
      followOn = false;
      movePx(dxPx, dyPx);
    };

    function movePx(dxPx, dyPx) {
      camX = resist(camX, -dxPx / zoom, 0, boardCells, EDGE_RESIST, EDGE_OVERSHOOT_CELLS);
      camY = resist(camY, -dyPx / zoom, 0, boardCells, EDGE_RESIST, EDGE_OVERSHOOT_CELLS);
    }

    /** (sx,sy) 아래 칸을 고정한 채 z를 factor배로. 한도를 넘기면 0.35배 저항. */
    api.zoomAt = function (sxPx, syPx, factor) {
      followOn = false;
      zoomedByHand = true;
      var cell = api.toCell(sxPx, syPx, outPt), ax = cell.x, ay = cell.y;
      var lo = Math.log(Math.min(zoom, lim.zMin)), hi = Math.log(Math.max(zoom, lim.zMax));
      // 전체 보기처럼 이미 한도 밖이면 그쪽은 막지 않고, 한도 안으로 들어올 때만 한도를 적용
      var lz = resist(Math.log(zoom), Math.log(factor), lo, hi, EDGE_RESIST, ZOOM_OVERSHOOT_LOG);
      zoom = clamp(Math.exp(lz), Z_ABS_MIN, Z_ABS_MAX);
      camX = ax - (sxPx - workCenterX()) / zoom;
      camY = ay - (syPx - workCenterY()) / zoom;
    };

    /** 손을 뗐다. 속도(px/s, 손가락이 가는 방향)가 150 이상이면 관성. 아니면 바로 한도 복귀 검사. */
    api.touchEnd = function (vxPx, vyPx) {
      handDown = false;
      lastTouchEndMs = clockMs;
      var sp = Math.sqrt((vxPx || 0) * (vxPx || 0) + (vyPx || 0) * (vyPx || 0));
      if (sp >= INERTIA_MIN_SPEED) {
        var scale = Math.min(1, INERTIA_MAX_SPEED / sp);
        inertia.vx = vxPx * scale; inertia.vy = vyPx * scale;
        capInertiaDistance();
        inertia.t = 0; inertia.doneX = 0; inertia.doneY = 0; inertia.on = true;
      } else {
        settle();
      }
    };

    // 속도 v로 던졌을 때 INERTIA_MAX_MS 동안 가는 거리: v * tau / ln2 * (1 - 0.5^(T/tau)). 합계가 폭의 절반을 넘지 않게 속도를 줄인다.
    function inertiaDistFactor(tMs) {
      return (INERTIA_HALF_MS / 1000) / Math.LN2 * (1 - Math.pow(0.5, tMs / INERTIA_HALF_MS));
    }
    function capInertiaDistance() {
      var sp = Math.sqrt(inertia.vx * inertia.vx + inertia.vy * inertia.vy);
      var dist = sp * inertiaDistFactor(INERTIA_MAX_MS), maxD = viewW * INERTIA_MAX_WIDTH_RATIO;
      if (dist > maxD) { inertia.vx *= maxD / dist; inertia.vy *= maxD / dist; }
    }

    // ---- 손을 뗀 뒤 정리: 확대 한도, 판 끝, 마지막 타일 (한 번만 검사)
    function settle() {
      var tz = zoom, tx = camX, ty = camY, ms = 0;
      if (zoomedByHand) {
        tz = clamp(zoom, lim.zMin, lim.zMax);
        if (Math.abs(tz - zoom) > EPS) { ms = ZOOM_RETURN_MS; }
        zoomedByHand = false;
      }
      var bx = clamp(tx, 0, boardCells), by = clamp(ty, 0, boardCells);
      if (Math.abs(bx - tx) > EPS || Math.abs(by - ty) > EPS) { ms = Math.max(ms, EDGE_RETURN_MS); }
      tx = bx; ty = by;
      var s = lastTileShift(tx, ty, tz);
      if (s) { tx += s.x; ty += s.y; ms = Math.max(ms, LAST_TILE_MS); }
      if (ms > 0) { startTween(tx, ty, tz, ms); }
    }

    /* 선로 칸 중 작업 영역 안쪽 2칸 이상에 있는 것이 하나도 없으면, 가장 가까운 칸을 그 선까지 들이는 카메라 이동량.
       이미 있거나(또는 칸이 하나도 없고 가운데가 보이면) null. 반환 객체는 재사용. */
    function lastTileShift(camx, camy, z) {
      var hw = workCenterX() / z, hh = workH() / 2 / z;
      var mx = Math.min(LAST_TILE_INSET_CELLS, hw * 0.4), my = Math.min(LAST_TILE_INSET_CELLS, hh * 0.4);
      var cells = cellSource ? cellSource() : null;
      var best = -1, bdx = 0, bdy = 0, i, px, py, dx, dy, d;
      if (!cells || cells.length < 2) { cells = [boardCells / 2 - 0.5, boardCells / 2 - 0.5]; }
      for (i = 0; i + 1 < cells.length; i += 2) {
        px = cells[i] + 0.5; py = cells[i + 1] + 0.5;
        dx = px - clamp(px, camx - hw + mx, camx + hw - mx);
        dy = py - clamp(py, camy - hh + my, camy + hh - my);
        if (dx === 0 && dy === 0) { return null; }
        d = dx * dx + dy * dy;
        if (best < 0 || d < best) { best = d; bdx = dx; bdy = dy; }
      }
      outShift.x = bdx; outShift.y = bdy;
      return outShift;
    }

    // ---- 애니메이션 (경과 시간 기준)
    function startTween(tx, ty, tz, ms) {
      tween.fx = camX; tween.fy = camY; tween.fz = zoom;
      tween.tx = tx; tween.ty = ty; tween.tz = tz;
      tween.t = 0; tween.ms = Math.max(1, ms); tween.on = true; inertia.on = false;
    }

    /** (cx,cy)칸을 작업 영역 가운데로 ms 동안 옮긴다. z를 주면 함께 바꾼다. 따라가기를 끈다. */
    api.goTo = function (cx, cy, ms, z) {
      followOn = false;
      goInternal(cx, cy, ms, z);
    };
    function goInternal(cx, cy, ms, z) {
      var tz = z === undefined ? zoom : clamp(z, Z_ABS_MIN, Z_ABS_MAX);
      zoomedByHand = false;
      if (!(ms > 0)) { stopMotion(); camX = cx; camY = cy; zoom = tz; return; }
      startTween(cx, cy, tz, ms);
    }
    function goDuration(cx, cy) {
      var dpx = Math.sqrt(Math.pow((cx - camX) * zoom, 2) + Math.pow((cy - camY) * zoom, 2));
      var screen = Math.max(viewW, workH());
      return dpx > GO_FAR_SCREENS * screen ? GO_FAR_MS : GO_MS;
    }
    /** 기차로 가기(SPEC 4-3). 따라가기 상태는 건드리지 않는다(켜고 끄기는 호출하는 쪽). z가 32 미만이면 기본 z로. */
    api.goToTrain = function (cx, cy) {
      if (!allFinite(cx, cy)) { return; }
      goInternal(cx, cy, goDuration(cx, cy), zoom < GO_TRAIN_MIN_Z ? lim.zDefault : zoom);
    };
    /** 역으로 가기 400ms. 따라가기를 끈다. */
    api.goToStation = function (cx, cy) { if (!allFinite(cx, cy)) { return; } followOn = false; goInternal(cx, cy, GO_MS); };

    // 선로 범위 + 사방 1칸이 작업 영역에 들어오는 z와 가운데
    function fitTarget(x0, y0, x1, y1) {
      var w = (x1 - x0 + 1) + 2 * FIT_MARGIN_CELLS, h = (y1 - y0 + 1) + 2 * FIT_MARGIN_CELLS;
      var z = Math.min(viewW / w, workH() / h);
      return [(x0 + x1 + 1) / 2, (y0 + y1 + 1) / 2, clamp(z, lim.fitMin, lim.fitMax)];
    }
    /** 전체 보기. 칸 사각형 [x0..x1]x[y0..y1](칸 번호, 끝 포함). 400ms. 따라가기를 끈다. */
    api.fit = function (x0, y0, x1, y1) {
      if (!allFinite(x0, y0, x1, y1)) { return; }     // 인자 없음/NaN은 무시(카메라가 NaN이면 그리기가 멈춘다)
      followOn = false;
      var t = fitTarget(x0, y0, x1, y1);
      fitCam = t; goInternal(t[0], t[1], FIT_MS, t[2]);
    };
    /** 전체 보기 토글: 전체 보기가 아니면 지금 위치를 기억하고 전체 보기, 전체 보기 상태 그대로면 기억한 위치로. 전체 보기가 되면 true. */
    api.toggleFit = function (x0, y0, x1, y1) {
      if (!allFinite(x0, y0, x1, y1)) { return false; }
      var cur = tween.on ? [tween.tx, tween.ty, tween.tz] : [camX, camY, zoom];
      var inFit = fitCam && beforeFitCam && Math.abs(cur[0] - fitCam[0]) < 0.01 &&
        Math.abs(cur[1] - fitCam[1]) < 0.01 && Math.abs(cur[2] - fitCam[2]) < 0.01;
      followOn = false;
      if (inFit) {
        goInternal(beforeFitCam[0], beforeFitCam[1], FIT_MS, beforeFitCam[2]);
        beforeFitCam = null;
        return false;
      }
      beforeFitCam = [camX, camY, zoom];
      api.fit(x0, y0, x1, y1);
      return true;
    };

    // ---- 따라가기
    api.setFollowing = function (on) { followOn = !!on; };
    api.isFollowing = function () { return followOn; };
    /** 따라갈 기차 자세 {x,y,hx,hy}(칸, 진행 방향 단위 벡터). null이면 없음. 켜져 있고 손이 쉬는 중이면 카메라를 옮기고 true. */
    api.follow = function (pose) {
      followPose = pose || null;
      if (!followOn || !followPose || handDown || tween.on || inertia.on) { return false; }
      if (clockMs - lastTouchEndMs < FOLLOW_REST_AFTER_TOUCH_MS) { return false; }
      var tx = followPose.x + (followPose.hx || 0) * FOLLOW_LEAD_CELLS;
      var ty = followPose.y + (followPose.hy || 0) * FOLLOW_LEAD_CELLS;
      var deadX = workCenterX() * FOLLOW_DEAD_RATIO / zoom, deadY = workH() / 2 * FOLLOW_DEAD_RATIO / zoom;
      if (Math.abs(followPose.x - camX) <= deadX && Math.abs(followPose.y - camY) <= deadY) { return false; }
      var f = 1 - Math.exp(-lastDtMs / FOLLOW_TAU_MS);
      camX += (tx - camX) * f; camY += (ty - camY) * f;
      return true;
    };

    /** 한 프레임. dtMs = 지난 프레임부터의 ms(호출하는 쪽에서 100 이하로 자른다). 움직였으면 true. */
    api.update = function (dtMs) {
      var moved = false, t;
      lastDtMs = dtMs; clockMs += dtMs;
      if (tween.on) {
        tween.t += dtMs;
        t = Math.min(1, tween.t / tween.ms);
        var e = smooth(t);
        camX = tween.fx + (tween.tx - tween.fx) * e;
        camY = tween.fy + (tween.ty - tween.fy) * e;
        zoom = tween.fz + (tween.tz - tween.fz) * e;
        if (t >= 1) { tween.on = false; }
        moved = true;
      }
      if (inertia.on) { stepInertia(dtMs); moved = true; }
      return moved;
    };

    function stepInertia(dtMs) {
      var t0 = inertia.t, t1 = Math.min(INERTIA_MAX_MS, t0 + dtMs);
      var d = inertiaDistFactor(t1) - inertiaDistFactor(t0);
      inertia.t = t1;
      movePx(inertia.vx * d, inertia.vy * d);
      var v = Math.pow(0.5, t1 / INERTIA_HALF_MS) * Math.sqrt(inertia.vx * inertia.vx + inertia.vy * inertia.vy);
      if (t1 >= INERTIA_MAX_MS || v < INERTIA_MIN_SPEED * 0.2) { inertia.on = false; settle(); }
    }

    return api;
  }

  return { create: create, LAYOUT_Z: LAYOUT_Z };
});
