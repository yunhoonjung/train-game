/* 선로, 긋기, 스마트 배치, 끝점 끌어잇기, 되돌리기/다시하기, 역, 기차 주행 규칙 파사드.
   DOM과 캔버스를 쓰지 않는다.
   전역: window.TrainLogic (Node는 require)
   의존: TrainBoard(js/board.js), TrainHistory(js/history.js), TrainSim(js/sim.js)

   모듈 함수:
     createGame(opt)                 opt {w, h, speed, shape} → game
     SHAPES, linkGeometry(shape, a, b), pointAt(geometry, f), makeRng(seed)

   game 공개 함수(기존 100% 하위 호환 + M2 신규):
     선로 편집: strokeStart/strokeTo/strokeEnd/strokeCancel/stroking, place, tapPiece, rotate, erase, clear, setStation
     되돌리기/다시하기: undo(), canUndo(), redo(), canRedo()
     스마트 배치/끝점: smartPlace(x, y, opt?), openEnds(), previewPath(end, toX, toY, opt?), commitPath(end, toX, toY, opt?)
     읽기: get, connected, geometry, eachPiece, eachIn, component, stations, stationZone, stationAtTrack, stationComponents, stationTheme, occupied, version, dirty
     기차: startTrain, stopTrain, addTrain, removeTrain, trainCount, setTrainStyle, update, pose(i)->{x,y,angle,backward,state,style}, poses, setSpeed, reverse, hold, setKind
     분기: toggleSwitch, switchAt, exportSw
     개수: setBudget, getBudget, short
     이벤트/저장: takeEvents, dump, load

   fixed(fx) 상태는 조각의 비열거 속성이 아니라 TrainBoard 내부 fixedKeys와 History의 fxBefore/fxAfter로 명시 관리한다. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory(require('./board.js'), require('./history.js'), require('./sim.js'));
  } else {
    root.TrainLogic = factory(root.TrainBoard, root.TrainHistory, root.TrainSim);
  }
})(this, function (TrainBoard, TrainHistory, TrainSim) {
  'use strict';

  var MAX_UNDO = 50;
  var MAX_EVENTS = 32;
  var STROKE_MARGIN = 0.12;
  var EPS = 1e-9;

  var SHAPES = TrainBoard.SHAPES;
  var linkGeometry = TrainBoard.linkGeometry;
  var pointAt = TrainBoard.pointAt;
  var makeRng = TrainBoard.makeRng;
  var ICON_COUNT = TrainBoard.ICON_COUNT;
  var NAME_MAX = TrainBoard.NAME_MAX;
  var NOTE_COUNT = TrainBoard.NOTE_COUNT;

  function has(obj, key) { return Object.prototype.hasOwnProperty.call(obj, key); }
  function isNum(v) { return typeof v === 'number' && isFinite(v); }
  function isInt(v) { return isNum(v) && Math.floor(v) === v; }
  function byNumber(a, b) { return a - b; }

  function createGame(opts) {
    opts = opts || {};
    var board = TrainBoard.create(opts);
    var shape = board.shape;
    var n = board.n;
    var history = TrainHistory.create(MAX_UNDO);
    var events = [];
    var change = null;       // 편집 중: key → {piece, fx, sw}
    var stroke = null;       // {mode, saved, path, last, base, shortAt}
    var bud = null;
    var budMax = { rail: Infinity, obj: Infinity };
    var lastDir = 0;         // 직전 직선 방향(0 가로, 1 세로) — 스마트 1탭 빈 공간 기본값

    var game = {
      shape: shape, w: board.w, h: board.h, version: 0, running: false, trains: [],
      speed: opts.speed || TrainSim.SPEEDS[0]
    };

    function emit(ev) {
      events.push(ev);
      if (events.length > MAX_EVENTS) { events.shift(); }
    }

    var sim = TrainSim.create(board, emit, {
      speed: opts.speed,
      pointAt: pointAt,
      onVersion: function () { game.version++; },
      isStroking: function () { return !!stroke; }
    });
    game.trains = sim.trains;

    function syncSimProps() {
      game.running = sim.running;
      game.speed = sim.speed;
    }

    // ---- 개수(예산) ----
    function heldKind(piece, isFx) {
      return piece && !isFx ? board.kindOf(piece) : null;
    }
    function needOf(pairs) {
      var need = { rail: 0, obj: 0 }, k, a, b, ca, cb;
      for (k = 0; k < pairs.length; k++) {
        a = heldKind(pairs[k].p0, pairs[k].fx0);
        b = heldKind(pairs[k].p1, pairs[k].fx1);
        ca = a ? board.pieceCost(pairs[k].p0) : 0;
        cb = b ? board.pieceCost(pairs[k].p1) : 0;
        if (a) { need[a] -= ca; }
        if (b) { need[b] += cb; }
      }
      return need;
    }
    function lacking(need, from) {
      return need.rail > from.rail ? 'rail' : (need.obj > from.obj ? 'obj' : null);
    }
    function limitBud(v, kind) { return Math.max(0, Math.min(budMax[kind], v)); }
    function setBud(rail, obj) {
      if (rail === bud.rail && obj === bud.obj) { return; }
      bud.rail = rail; bud.obj = obj;
      emit({ type: 'budget', rail: rail, obj: obj });
    }
    function applyNeed(base, need) {
      setBud(limitBud(base.rail - need.rail, 'rail'), limitBud(base.obj - need.obj, 'obj'));
    }
    function pairsFromCells(cells, back) {
      return cells.map(function (c) {
        return back ? { p0: c.after, fx0: c.fxAfter, p1: c.before, fx1: c.fxBefore }
          : { p0: c.before, fx0: c.fxBefore, p1: c.after, fx1: c.fxAfter };
      });
    }

    // ---- 판 쓰기와 스냅샷 기록 ----
    function snapCell(x, y) {
      return {
        piece: board.get(x, y),
        fx: board.isFixed(x, y),
        sw: sim.snapshotSwitch(x, y)
      };
    }

    function put(x, y, piece, fxFlag, restoreSw) {
      var key = board.keyOf(x, y), prev, prevFx;
      if (!board.inside(x, y)) { return; }
      if (change && !has(change, key)) { change[key] = snapCell(x, y); }
      if (stroke && !has(stroke.saved, key)) { stroke.saved[key] = snapCell(x, y); }
      prev = board.get(x, y);
      prevFx = board.isFixed(x, y);
      if (fxFlag === undefined) {
        fxFlag = !!(piece && prev && prevFx && board.kindOf(prev) === board.kindOf(piece));
      }
      board.setCell(x, y, piece || null, !!fxFlag);
      sim.syncSwitchForCell(x, y, prev, piece || null, restoreSw);
    }

    function putAt(c, piece, fxFlag, restoreSw) { put(c.x, c.y, piece, fxFlag, restoreSw); }

    function diffCells(saved) {
      var keys = [], list = [], k, key, x, y, before, now, nowFx;
      for (k in saved) { if (has(saved, k)) { keys.push(+k); } }
      keys.sort(byNumber);
      for (k = 0; k < keys.length; k++) {
        key = keys[k]; x = board.keyX(key); y = board.keyY(key);
        before = saved[key]; now = board.get(x, y); nowFx = board.isFixed(x, y);
        if (!TrainBoard.samePiece(before.piece, now)) {
          list.push({
            x: x, y: y,
            before: before.piece, after: now,
            fxBefore: before.fx, fxAfter: nowFx,
            swBefore: before.sw, swAfter: sim.snapshotSwitch(x, y)
          });
        }
      }
      return list;
    }

    function touched() {
      game.version++;
      board.touchComp();
      if (!stroke) { sim.syncAll(); }
    }

    function emitNotePreviews(cells) {
      var k, c;
      for (k = 0; k < cells.length; k++) {
        c = cells[k];
        if (c.after && shape.pieces[c.after.t].note && (!c.before || c.before.t !== c.after.t || c.before.r !== c.after.r)) {
          emit({ type: 'notePreview', x: c.x, y: c.y, n: (c.x + c.y) % NOTE_COUNT });
        }
      }
    }

    function commit(kind, cells, need) {
      var delta = need ? { rail: -need.rail, obj: -need.obj } : { rail: 0, obj: 0 };
      history.push({ kind: kind, cells: cells, budgetDelta: delta });
      touched();
      sim.clearLoops();
      emit({ type: 'edit', kind: kind, x: cells[0].x, y: cells[0].y });
      if (kind === 'place' || kind === 'turn') { emitNotePreviews(cells); }
    }

    function restoreCells(cells, mode) {
      var k, c;
      if (mode === 'undo') {
        for (k = cells.length - 1; k >= 0; k--) {
          c = cells[k];
          put(c.x, c.y, c.before, c.fxBefore, c.swBefore);
        }
      } else {
        for (k = 0; k < cells.length; k++) {
          c = cells[k];
          put(c.x, c.y, c.after, c.fxAfter, c.swAfter);
        }
      }
    }

    function edit(kind, fn) {
      var cells, need, lack;
      game.strokeEnd();
      change = {};
      fn();
      cells = diffCells(change);
      change = null;
      if (!cells.length) { return false; }
      need = needOf(pairsFromCells(cells, false));
      if (bud) {
        lack = lacking(need, bud);
        if (lack) {
          restoreCells(cells, 'undo');
          emit({ type: 'short', kind: lack });
          return false;
        }
        applyNeed(bud, need);
      }
      commit(kind, cells, need);
      return true;
    }

    // ---- 선 긋기 ----
    function setLink(c, a, b, through) {
      var old = board.get(c.x, c.y);
      var turn = Math.min((a - b + n) % n, (b - a + n) % n);
      var types = old ? [old.t, shape.byTurn[turn]] : [shape.byTurn[turn]];
      var k, r, links;
      if (board.exitFor(c.x, c.y, a) === b) { return; }
      if (through && old && old.t === shape.byTurn[n / 2] && turn === n / 2) {
        putAt(c, board.makePiece(shape.cross, 0, old));
        return;
      }
      for (k = 0; k < types.length; k++) {
        for (r = 0; r < n; r++) {
          links = TrainBoard.pieceLinks(shape, { t: types[k], r: r });
          if (links.length === 1 && TrainBoard.sameLink(links[0], a, b)) {
            putAt(c, board.makePiece(types[k], r, old));
            return;
          }
        }
      }
    }
    function freeSide(c, d) {
      var k, e;
      if (board.facing(c.x, c.y, board.opp(d))) { return board.opp(d); }
      for (k = 1; k < n; k++) {
        e = (d + k) % n;
        if (board.facing(c.x, c.y, e)) { return e; }
      }
      return board.opp(d);
    }
    function joinEnd(c, d) {
      var ends;
      if (board.exitFor(c.x, c.y, d) >= 0) { return; }
      ends = board.connectedEnds(c);
      if (ends.length > 1) { return; }
      setLink(c, d, ends.length ? ends[0] : freeSide(c, d));
    }
    function layPath(path) {
      var last = path.length - 1, k, d0, d1;
      if (last < 1) { return; }
      for (k = 1; k < last; k++) {
        d0 = board.dirTo(path[k], path[k - 1]);
        d1 = board.dirTo(path[k], path[k + 1]);
        if (d0 !== d1) { setLink(path[k], d0, d1, true); }
      }
      d0 = board.dirTo(path[0], path[1]);
      d1 = board.dirTo(path[last], path[last - 1]);
      if (TrainBoard.sameCell(path[0], path[last]) && d0 !== d1) { setLink(path[0], d0, d1, true); return; }
      joinEnd(path[0], d0);
      joinEnd(path[last], d1);
    }
    function origAt(c) {
      var key = board.keyOf(c.x, c.y);
      return has(stroke.saved, key) ? stroke.saved[key].piece : board.get(c.x, c.y);
    }
    function layPrefix(len) {
      var saved = stroke.saved, path = stroke.path, k, key, snap;
      for (k in saved) {
        if (has(saved, k)) {
          key = +k; snap = saved[key];
          put(board.keyX(key), board.keyY(key), snap.piece, snap.fx, snap.sw);
        }
      }
      if (stroke.mode === 'erase') {
        path.forEach(function (c) { putAt(c, null, false, null); });
      } else {
        layPath(len < path.length ? path.slice(0, len) : path);
      }
    }
    function strokeNeed() {
      var pairs = [], k, key, snap;
      for (k in stroke.saved) {
        if (has(stroke.saved, k)) {
          key = +k; snap = stroke.saved[key];
          pairs.push({ p0: snap.piece, fx0: snap.fx, p1: board.get(board.keyX(key), board.keyY(key)), fx1: board.isFixed(board.keyX(key), board.keyY(key)) });
        }
      }
      return needOf(pairs);
    }
    function fitPrefix() {
      var total = stroke.path.length, lo = 1, hi = total - 1, mid, lack;
      layPrefix(total);
      lack = bud && stroke.mode === 'draw' ? lacking(strokeNeed(), stroke.base) : null;
      if (!lack) { return; }
      while (lo < hi) {
        mid = (lo + hi + 1) >> 1;
        layPrefix(mid);
        if (lacking(strokeNeed(), stroke.base)) { hi = mid - 1; } else { lo = mid; }
      }
      layPrefix(lo);
      if (stroke.shortAt !== total) { stroke.shortAt = total; emit({ type: 'short', kind: lack }); }
    }
    function rebuild() {
      var saved = stroke.saved, before = {}, k, key, changed = false;
      for (k in saved) { if (has(saved, k)) { key = +k; before[key] = board.atKey(key); } }
      fitPrefix();
      for (k in saved) {
        if (has(saved, k)) {
          key = +k;
          if (!TrainBoard.samePiece(has(before, key) ? before[key] : saved[key].piece, board.atKey(key))) {
            changed = true; break;
          }
        }
      }
      if (bud) { applyNeed(stroke.base, strokeNeed()); }
      if (changed) { touched(); }
      return changed;
    }
    function lay(c, step) {
      if (stroke.mode === 'draw') { emit({ type: 'lay', x: c.x, y: c.y, step: step }); }
    }
    function pushCell(c) {
      var path = stroke.path;
      if (stroke.mode === 'draw' && path.length > 1 && TrainBoard.sameCell(path[path.length - 2], c)) {
        path.pop();
        lay(c, -1);
      } else {
        path.push(c);
        lay(c, 1);
      }
    }
    function walkTo(target, from, to) {
      var path = stroke.path, cur = path[path.length - 1];
      var dx = to.x - from.x, dy = to.y - from.y;
      var dir = path.length > 1 ? board.dirTo(path[path.length - 2], cur) : -1;
      var k, d, c, m, off, best, bestOff, bestDir;
      if (stroke.mode === 'draw' && shape.distance(cur, target) > 1) {
        for (k = path.length - 2; k >= 0 && k >= path.length - 4; k--) {
          if (TrainBoard.sameCell(path[k], target)) { path.length = k + 1; lay(target, -1); return; }
        }
      }
      while (!TrainBoard.sameCell(cur, target)) {
        best = null;
        for (d = 0; d < n; d++) {
          c = shape.neighbor(cur.x, cur.y, d);
          if (!board.inside(c.x, c.y) || shape.distance(c, target) >= shape.distance(cur, target)) { continue; }
          m = shape.center(c.x, c.y);
          off = Math.abs((m.x - from.x) * dy - (m.y - from.y) * dx);
          if (!best || off < bestOff - EPS || (off < bestOff + EPS && d === dir)) {
            best = c; bestOff = off; bestDir = d;
          }
        }
        if (!best) { return; }
        pushCell(best);
        cur = best;
        dir = bestDir;
      }
    }
    function closeLoop() {
      var path = stroke.path, a = path[0], b = path[path.length - 1], d0, p;
      if (path.length < 4 || board.dirTo(a, b) < 0) { return; }
      if (origAt(a) || origAt(b)) { return; }
      if (board.connectedEnds(b).length !== 1) { return; }
      if (board.connectedEnds(a).length !== 1) {
        d0 = board.dirTo(a, path[1]);
        p = board.get(a.x, a.y);
        if (p.t !== shape.byTurn[n / 2] || board.exitFor(a.x, a.y, d0) >= 0 || board.dirTo(a, b) !== board.opp(d0)) { return; }
      }
      path.push(a);
      lay(a, 1);
      rebuild();
    }

    game.strokeStart = function (px, py, mode) {
      if (stroke || !isNum(px) || !isNum(py)) { return false; }
      var c = shape.cellAt(px, py);
      if (!board.inside(c.x, c.y)) { return false; }
      stroke = {
        mode: mode === 'erase' ? 'erase' : 'draw', saved: {}, path: [c], last: { x: px, y: py },
        base: bud ? { rail: bud.rail, obj: bud.obj } : null, shortAt: 0
      };
      rebuild();
      return true;
    };
    game.strokeTo = function (px, py) {
      if (!stroke || !isNum(px) || !isNum(py)) { return false; }
      var p = shape.clamp(px, py, board.w, board.h);
      var cur = stroke.path[stroke.path.length - 1];
      if (shape.near(cur, p.x, p.y, STROKE_MARGIN)) { stroke.last = p; return false; }
      walkTo(shape.cellAt(p.x, p.y), stroke.last, p);
      stroke.last = p;
      return rebuild();
    };
    game.strokeEnd = function () {
      if (!stroke) { return false; }
      if (stroke.mode === 'draw') { closeLoop(); }
      var s = stroke, cells = diffCells(s.saved), need = needOf(pairsFromCells(cells, false));
      stroke = null;
      if (!cells.length) { sim.syncAll(); return false; }
      if (s.mode === 'draw') { sim.setLastStart(s.path[0]); }
      commit(s.mode === 'erase' ? 'erase' : 'stroke', cells, need);
      return true;
    };
    game.strokeCancel = function () {
      if (!stroke) { return false; }
      var saved = stroke.saved, changed = diffCells(saved).length > 0, k, key, snap;
      for (k in saved) {
        if (has(saved, k)) {
          key = +k; snap = saved[key];
          put(board.keyX(key), board.keyY(key), snap.piece, snap.fx, snap.sw);
        }
      }
      if (bud && stroke.base) { setBud(stroke.base.rail, stroke.base.obj); }
      stroke = null;
      if (changed) { touched(); } else { sim.syncAll(); }
      return changed;
    };
    game.stroking = function () { return !!stroke; };

    // ---- 조각 놓기, 돌리기, 지우기, 스마트 배치 ----
    function placeAs(kind, x, y, type, rot) {
      if (!board.inside(x, y) || !has(shape.pieces, type)) { return false; }
      return edit(kind, function () {
        var count = board.rotations(type);
        var r = isNum(rot) ? ((Math.round(rot) % count) + count) % count : board.bestRotation(x, y, type);
        if (type === 'straight') { lastDir = r % 2; }
        put(x, y, board.makePiece(type, r, board.get(x, y)));
      });
    }

    game.place = function (x, y, type, rot) { return placeAs('place', x, y, type, rot); };

    game.rotate = function (x, y) {
      var p = board.get(x, y);
      if (!p || (board.swDef(p) && sim.occupied(x, y))) { return false; }
      return placeAs('turn', x, y, p.t, p.r + 1);
    };

    game.tapPiece = function (x, y, type) {
      var p = board.get(x, y);
      if (!board.inside(x, y) || !has(shape.pieces, type)) { return false; }
      if (p && p.t === type) { return game.rotate(x, y); }
      if (p && shape.pieces[type].onStraight) {
        if (board.pieceLinks(p).length > 1) { return false; }
        if (board.isStraightLike(p)) { return placeAs('place', x, y, type, p.r); }
        if (board.connectedEnds({ x: x, y: y }).length > 1) { return false; }
      }
      return game.place(x, y, type);
    };

    /* 스마트 1탭 자동연결 (HMI_REDESIGN 2-3 B).
       opt {allowed?, allowCross?, rule?: 'fixed'|'turn'|'blocked'|null, lastDir?}
       반환: {changed, action, x, y, piece?, switchResult?, note?} */
    game.smartPlace = function (x, y, opt) {
      var p, rule, spec, ok, cands, idx, next, swRes, noteVal;
      if (!board.inside(x, y)) { return { changed: false, action: 'none', x: x, y: y }; }
      rule = opt && opt.rule;
      if (rule === 'blocked') { return { changed: false, action: 'blocked', x: x, y: y }; }
      p = board.get(x, y);
      if (!p) {
        if (rule === 'fixed' || rule === 'turn') { return { changed: false, action: 'blocked', x: x, y: y }; }
        spec = board.smartSpec(x, y, {
          lastDir: opt && opt.lastDir !== undefined ? opt.lastDir : lastDir,
          allowCross: opt && opt.allowCross,
          allowed: opt && opt.allowed
        });
        ok = placeAs('place', x, y, spec.t, spec.r);
        if (!ok) { return { changed: false, action: 'short', x: x, y: y, piece: spec }; }
        return { changed: true, action: 'place', x: x, y: y, piece: board.get(x, y) };
      }
      if (p.t === 'cross') {
        swRes = game.toggleSwitch(x, y);
        return { changed: swRes === 'now', action: 'switch', x: x, y: y, switchResult: swRes, piece: p };
      }
      if (board.isStation(p)) {
        return { changed: false, action: 'station', x: x, y: y, piece: p };
      }
      if (p.t === 'mu') {
        noteVal = (x + y) % NOTE_COUNT;
        if (rule === 'fixed' || (sim.running && sim.occupied(x, y))) {
          emit({ type: 'notePreview', x: x, y: y, n: noteVal });
          return { changed: false, action: 'note', x: x, y: y, note: noteVal, piece: p };
        }
        ok = game.rotate(x, y);
        if (!ok) { emit({ type: 'notePreview', x: x, y: y, n: noteVal }); }
        return { changed: ok, action: 'note', x: x, y: y, note: noteVal, piece: board.get(x, y) };
      }
      if (sim.running && sim.occupied(x, y)) {
        return { changed: false, action: 'blocked', x: x, y: y, piece: p };
      }
      if (p.t === 'tunnel') {
        if (rule === 'fixed') { return { changed: false, action: 'blocked', x: x, y: y, piece: p }; }
        ok = game.rotate(x, y);
        return { changed: ok, action: 'rotate', x: x, y: y, piece: board.get(x, y) };
      }
      if (rule === 'fixed') { return { changed: false, action: 'blocked', x: x, y: y, piece: p }; }
      if (rule === 'turn') {
        ok = game.rotate(x, y);
        return { changed: ok, action: 'rotate', x: x, y: y, piece: board.get(x, y) };
      }
      cands = board.cycleSpecs(x, y, {
        allowCross: opt && opt.allowCross,
        allowed: opt && opt.allowed
      });
      if (cands.length > 1) {
        idx = -1;
        for (var k = 0; k < cands.length; k++) {
          if (cands[k].t === p.t && cands[k].r === p.r) { idx = k; break; }
        }
        next = cands[(idx + 1) % cands.length];
        ok = placeAs('turn', x, y, next.t, next.r);
        return { changed: ok, action: 'cycle', x: x, y: y, piece: board.get(x, y) };
      }
      ok = game.rotate(x, y);
      return { changed: ok, action: 'rotate', x: x, y: y, piece: board.get(x, y) };
    };

    /* 열린 끝점 배열 반환 */
    game.openEnds = function () { return board.openEnds(); };

    /* 끝점 끌어잇기 경로 미리보기. 예산 남음 시 maxLen을 자동 제한한다. */
    game.previewPath = function (startEnd, toX, toY, opt) {
      var merged = {}, k;
      if (opt) { for (k in opt) { if (has(opt, k)) { merged[k] = opt[k]; } } }
      if (bud) {
        merged.maxLen = merged.maxLen !== undefined ? Math.min(merged.maxLen, bud.rail) : bud.rail;
      }
      return board.previewPath(startEnd, toX, toY, merged);
    };

    /* 끝점 끌어잇기 경로 확정(단 1회 Undo 엔트리 kind:'path'). */
    game.commitPath = function (startEnd, toX, toY, opt) {
      var prev = game.previewPath(startEnd, toX, toY, opt), ok;
      if (!prev.cells.length) {
        if (prev.short) { emit({ type: 'short', kind: 'rail' }); }
        return { committed: false, count: 0, short: prev.short, snapped: prev.snapped };
      }
      ok = edit('path', function () {
        var k, item;
        for (k = 0; k < prev.cells.length; k++) {
          item = prev.cells[k];
          if (item.t === 'straight') { lastDir = item.r % 2; }
          put(item.x, item.y, board.makePiece(item.t, item.r, board.get(item.x, item.y)));
        }
      });
      if (prev.short) { emit({ type: 'short', kind: 'rail' }); }
      return { committed: ok, count: ok ? prev.cells.length : 0, short: prev.short, snapped: prev.snapped };
    };

    game.erase = function (x, y) {
      if (!board.inside(x, y)) { return false; }
      return edit('erase', function () { put(x, y, null, false, null); });
    };

    game.clear = function () {
      return edit('clear', function () {
        board.eachRaw(function (x, y) { put(x, y, null, false, null); });
      });
    };

    game.setStation = function (x, y, info) {
      var p = board.get(x, y);
      if (!board.isStation(p) || !info) { return false; }
      return edit('label', function () {
        var q = board.makePiece(p.t, p.r, p);
        if (isInt(info.i) && info.i >= 0 && info.i < ICON_COUNT) { q.i = info.i; }
        if (typeof info.n === 'string') { q.n = info.n.slice(0, NAME_MAX); }
        put(x, y, q);
      });
    };

    // ---- 개수 ----
    game.setBudget = function (b) {
      var need;
      if (!b || typeof b !== 'object') { bud = null; budMax = { rail: Infinity, obj: Infinity }; return; }
      budMax = {
        rail: isNum(b.railMax) && b.railMax >= 0 ? Math.floor(b.railMax) : Infinity,
        obj: isNum(b.objMax) && b.objMax >= 0 ? Math.floor(b.objMax) : Infinity
      };
      bud = { rail: limitBud(isNum(b.rail) ? Math.floor(b.rail) : 0, 'rail'), obj: limitBud(isNum(b.obj) ? Math.floor(b.obj) : 0, 'obj') };
      if (stroke) {
        need = strokeNeed();
        stroke.base = { rail: bud.rail + need.rail, obj: bud.obj + need.obj };
      }
      emit({ type: 'budget', rail: bud.rail, obj: bud.obj });
    };
    game.getBudget = function () { return bud ? { rail: bud.rail, obj: bud.obj } : null; };
    game.short = function (kind) { return !!bud && has(bud, kind) && bud[kind] < 1; };

    // ---- Undo / Redo ----
    game.canUndo = function () { return history.canUndo(); };
    game.canRedo = function () { return history.canRedo(); };

    game.undo = function () {
      var done;
      if (stroke && game.strokeCancel()) { return true; }
      done = history.undo(function (entry) {
        var need, lack;
        if (bud) {
          need = needOf(pairsFromCells(entry.cells, true));
          lack = lacking(need, bud);
          if (lack) { emit({ type: 'short', kind: lack }); return false; }
          applyNeed(bud, need);
        }
        restoreCells(entry.cells, 'undo');
        touched();
        sim.clearLoops();
        emit({ type: 'edit', kind: 'undo', x: entry.cells[0].x, y: entry.cells[0].y });
        return true;
      });
      return done;
    };

    game.redo = function () {
      if (stroke) { return false; }
      return history.redo(function (entry) {
        var need, lack;
        if (bud) {
          need = needOf(pairsFromCells(entry.cells, false));
          lack = lacking(need, bud);
          if (lack) { emit({ type: 'short', kind: lack }); return false; }
          applyNeed(bud, need);
        }
        restoreCells(entry.cells, 'redo');
        touched();
        sim.clearLoops();
        emit({ type: 'edit', kind: 'redo', x: entry.cells[0].x, y: entry.cells[0].y });
        return true;
      });
    };

    // ---- 읽기 ----
    function emitJoined(a, b) { emit({ type: 'joined', a: a, b: b }); }
    game.get = board.get;
    game.connected = board.connected;
    game.geometry = board.geometry;
    game.eachPiece = board.eachPiece;
    game.eachIn = board.eachIn;
    game.stations = board.stations;
    game.stationZone = board.stationZone;
    game.stationAtTrack = board.stationAtTrack;
    game.stationComponents = function (x, y) { return board.stationComponents(x, y, emitJoined); };
    game.stationTheme = board.stationTheme;
    game.dirty = board.dirty;
    game.component = function (x, y) { return board.component(x, y, emitJoined); };

    // ---- 기차/분기 위임 ----
    game.occupied = sim.occupied;
    game.toggleSwitch = sim.toggleSwitch;
    game.switchAt = sim.switchAt;
    game.exportSw = sim.exportSw;
    game.startTrain = function (x, y, from) { var ok = sim.startTrain(x, y, from); syncSimProps(); return ok; };
    game.stopTrain = function () { sim.stopTrain(); syncSimProps(); };
    game.addTrain = function (trainOpt) { var idx = sim.addTrain(trainOpt); syncSimProps(); return idx; };
    game.removeTrain = function (idx) { var ok = sim.removeTrain(idx); syncSimProps(); return ok; };
    game.trainCount = sim.trainCount;
    game.setTrainStyle = function (style, trainIdx) { return sim.setTrainStyle(style, trainIdx); };
    game.update = function (dt) { return sim.update(dt); };
    game.pose = sim.pose;
    game.poses = sim.poses;
    game.setSpeed = function (v) { var ok = sim.setSpeed(v); syncSimProps(); return ok; };
    game.reverse = function (i) { var ok = sim.reverse(i); syncSimProps(); return ok; };
    game.hold = sim.hold;
    game.setKind = sim.setKind;

    game.takeEvents = function () {
      board.refreshComponents(emitJoined);
      var out = events;
      events = [];
      return out;
    };

    // ---- 저장/불러오기 ----
    game.dump = function () {
      var pf = board.dumpPiecesAndFixed();
      return { p: pf.p, fx: pf.fx, st: board.stations(), sw: sim.exportSw(), tr: sim.dumpTrains() };
    };

    game.load = function (obj, opt) {
      var dropped, isFxDefault = !(opt && opt.fixed === false);
      if (!obj || typeof obj !== 'object' || Object.prototype.toString.call(obj.p) !== '[object Array]') { return -1; }
      if (stroke && bud && stroke.base) { setBud(stroke.base.rail, stroke.base.obj); }
      board.reset(board.w, board.h);
      history.clear();
      change = null; stroke = null; events = [];
      sim.resetSw();
      sim.resetTrains();
      dropped = board.loadPieces(obj.p, isFxDefault, obj.fx, function (x, y, piece, fxFlag) {
        board.setCell(x, y, piece, fxFlag);
        sim.syncSwitchForCell(x, y, null, piece);
      });
      dropped += board.loadStations(obj.st, function (x, y, piece, fxFlag) {
        board.setCell(x, y, piece, fxFlag);
      });
      dropped += sim.loadSw(obj.sw);
      dropped += sim.loadTrains(obj.tr);
      syncSimProps();
      game.version++;
      board.markAllDirty();
      return dropped;
    };

    return game;
  }

  return { createGame: createGame, SHAPES: SHAPES, linkGeometry: linkGeometry, pointAt: pointAt, makeRng: makeRng };
});
