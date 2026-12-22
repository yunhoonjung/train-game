/* 선로, 긋기, 스마트 배치, 끝점 끌어잇기, 되돌리기/다시하기, 역, 기차 주행 규칙 파사드.
   DOM과 캔버스를 쓰지 않는다.
   전역: window.TrainLogic (Node는 require)
   의존: TrainBoard(js/board.js), TrainHistory(js/history.js), TrainSim(js/sim.js)

   모듈 함수:
     createGame(opt)                 opt {w, h, speed, shape} → game
     SHAPES, linkGeometry(shape, a, b), pointAt(geometry, f), makeRng(seed)

   game 공개 함수(기존 100% 하위 호환 + M2 신규):
     선로 편집: strokeStart/strokeTo/strokeEnd/strokeCancel/stroking, place, tapPiece, rotate, erase, clear, setStation
     기물 편집: structureAt(x, y), rotateStructure(x, y), moveStructure(fromX, fromY, toX, toY), canMoveStructure(같은 인자, 판을 안 바꿈), moveStructureRotation(같은 인자, 이동 뒤 방향 0/1, 불가 -1), snapStructureMove(같은 인자 -> {x,y,r,ok,snapped} 발자국 전체 기준 선로 스냅), snapPlacePiece(x, y, type, 새 기물 자리 스냅, tapPiece가 사용), removeStructure(x, y)
     되돌리기/다시하기: undo(), canUndo(), redo(), canRedo()
     스마트 배치/끝점: smartPlace(x, y, opt?), openEnds(), previewPath(end, toX, toY, opt?), commitPath(end, toX, toY, opt?)
     읽기: get, connected, geometry, eachPiece, eachIn, component, stations, stationZone, stationAtTrack, stationComponents, stationTheme, occupied, footprint, footprintOf, ownerOf, auxAt, underAt, version, dirty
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
  var SNAP_MARGIN_CELLS = 2;   // 기물을 끌어 놓을 때 기찻길로 끌려가는 여유(칸)
  var SNAP_OFFSETS = (function () {   // 가까운 순(거리, 그다음 위쪽/왼쪽 우선)
    var list = [], dx, dy;
    for (dy = -SNAP_MARGIN_CELLS; dy <= SNAP_MARGIN_CELLS; dy++) {
      for (dx = -SNAP_MARGIN_CELLS; dx <= SNAP_MARGIN_CELLS; dx++) { if (dx || dy) { list.push([dx, dy]); } }
    }
    list.sort(function (a, b) { return (a[0] * a[0] + a[1] * a[1]) - (b[0] * b[0] + b[1] * b[1]) || a[1] - b[1] || a[0] - b[0]; });
    return list;
  })();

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
    var metaUndo = [], metaRedo = []; // history 스택과 1:1 동기화되는 {aux, under} diff 스택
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
    function sameAux(a, b) {
      if (a === b) { return true; }
      if (!a || !b) { return false; }
      return a.ownerKey === b.ownerKey && a.owned === b.owned;
    }
    function sameUnder(a, b) {
      if (a === b) { return true; }
      if (!a || !b) { return false; }
      return a.t === b.t && a.r === b.r && !!a.fx === !!b.fx;
    }
    function isOwnedAuxRail(piece, auxInfo) {
      return !!(piece && auxInfo && auxInfo.owned && piece.t === 'straight');
    }
    function heldKind(piece, isFx, auxInfo) {
      return piece && !isFx && !isOwnedAuxRail(piece, auxInfo) ? board.kindOf(piece) : null;
    }
    function addHeldCost(need, sign, piece, isFx, auxInfo) {
      var kind = heldKind(piece, isFx, auxInfo);
      if (kind) { need[kind] += sign * board.pieceCost(piece); }
    }
    function needOf(pairs) {
      var need = { rail: 0, obj: 0 }, k, pair;
      for (k = 0; k < pairs.length; k++) {
        pair = pairs[k];
        addHeldCost(need, -1, pair.p0, pair.fx0, pair.aux0);
        if (pair.u0) { addHeldCost(need, -1, pair.u0, pair.u0.fx, null); }
        addHeldCost(need, 1, pair.p1, pair.fx1, pair.aux1);
        if (pair.u1) { addHeldCost(need, 1, pair.u1, pair.u1.fx, null); }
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
    function auxMapFromDiff(auxDiff) {
      var map = {}, k, a;
      if (!auxDiff) { return map; }
      for (k = 0; k < auxDiff.length; k++) {
        a = auxDiff[k];
        map[board.keyOf(a.x, a.y)] = a;
      }
      return map;
    }
    function pairsFromCells(cells, back, metaDiff) {
      var aMap = auxMapFromDiff(metaDiff && metaDiff.aux);
      var uMap = auxMapFromDiff(metaDiff && metaDiff.under);
      return cells.map(function (c) {
        var key = board.keyOf(c.x, c.y);
        var ae = aMap[key], ue = uMap[key];
        var ab = ae ? ae.before : null, aa = ae ? ae.after : null;
        var ub = ue ? ue.before : board.underAt(c.x, c.y);
        var ua = ue ? ue.after : board.underAt(c.x, c.y);
        return back
          ? { p0: c.after, fx0: c.fxAfter, aux0: aa, u0: ua, p1: c.before, fx1: c.fxBefore, aux1: ab, u1: ub }
          : { p0: c.before, fx0: c.fxBefore, aux0: ab, u0: ub, p1: c.after, fx1: c.fxAfter, aux1: aa, u1: ua };
      });
    }

    // ---- 판 쓰기와 스냅샷 기록 ----
    function snapCell(x, y) {
      return {
        piece: board.get(x, y),
        fx: board.isFixed(x, y),
        sw: sim.snapshotSwitch(x, y),
        aux: board.auxAt(x, y),
        under: board.underAt(x, y)
      };
    }

    function recordSnap(x, y) {
      var key = board.keyOf(x, y);
      if (!board.inside(x, y)) { return; }
      if (change && !has(change, key)) { change[key] = snapCell(x, y); }
      if (stroke && !has(stroke.saved, key)) { stroke.saved[key] = snapCell(x, y); }
    }

    function setAuxCell(ax, ay, px, py, owned) {
      if (!board.inside(ax, ay)) { return; }
      recordSnap(ax, ay);
      board.setAux(ax, ay, px, py, owned);
    }

    function clearAuxCell(ax, ay) {
      if (!board.inside(ax, ay)) { return; }
      recordSnap(ax, ay);
      board.clearAux(ax, ay);
    }

    function setUnderCell(x, y, info) {
      if (!board.inside(x, y)) { return; }
      recordSnap(x, y);
      board.setUnder(x, y, info);
    }

    function clearUnderCell(x, y) {
      if (!board.inside(x, y)) { return; }
      recordSnap(x, y);
      board.clearUnder(x, y);
    }

    function put(x, y, piece, fxFlag, restoreSw) {
      var prev, prevFx;
      if (!board.inside(x, y)) { return; }
      recordSnap(x, y);
      prev = board.get(x, y);
      prevFx = board.isFixed(x, y);
      if (fxFlag === undefined) {
        fxFlag = !!(piece && prev && prevFx && board.kindOf(prev) === board.kindOf(piece));
      }
      board.setCell(x, y, piece || null, !!fxFlag);
      sim.syncSwitchForCell(x, y, prev, piece || null, restoreSw);
    }

    function putAt(c, piece, fxFlag, restoreSw) { put(c.x, c.y, piece, fxFlag, restoreSw); }

    function releaseOwnedAux(px, py) {
      var list = board.auxCellsOf(px, py), k, item;
      for (k = 0; k < list.length; k++) {
        item = list[k];
        if (item.owned && board.get(item.x, item.y)) {
          put(item.x, item.y, null, false, null);
        }
        clearAuxCell(item.x, item.y);
      }
    }

    function claimMultiAux(x, y, type, r) {
      var fp = board.footprint(x, y, type, r), k, c, ep;
      for (k = 0; k < fp.length; k++) {
        c = fp[k];
        if (c.x === x && c.y === y) { continue; }
        ep = board.get(c.x, c.y);
        if (!ep) {
          put(c.x, c.y, board.makePiece('straight', r % 2, null), false, null);
          setAuxCell(c.x, c.y, x, y, true);
        } else {
          setAuxCell(c.x, c.y, x, y, false);
        }
      }
    }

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

    function diffAux(saved) {
      var keys = [], list = [], k, key, x, y, before, now;
      for (k in saved) { if (has(saved, k)) { keys.push(+k); } }
      keys.sort(byNumber);
      for (k = 0; k < keys.length; k++) {
        key = keys[k]; x = board.keyX(key); y = board.keyY(key);
        before = saved[key].aux || null; now = board.auxAt(x, y);
        if (!sameAux(before, now)) {
          list.push({ x: x, y: y, before: before, after: now });
        }
      }
      return list;
    }

    function diffUnder(saved) {
      var keys = [], list = [], k, key, x, y, before, now;
      for (k in saved) { if (has(saved, k)) { keys.push(+k); } }
      keys.sort(byNumber);
      for (k = 0; k < keys.length; k++) {
        key = keys[k]; x = board.keyX(key); y = board.keyY(key);
        before = saved[key].under || null; now = board.underAt(x, y);
        if (!sameUnder(before, now)) {
          list.push({ x: x, y: y, before: before, after: now });
        }
      }
      return list;
    }

    function restoreAux(auxDiff, mode) {
      var k, a, info;
      if (!auxDiff) { return; }
      for (k = 0; k < auxDiff.length; k++) {
        a = auxDiff[k];
        info = mode === 'undo' ? a.before : a.after;
        if (info) { board.setAux(a.x, a.y, info.px, info.py, info.owned); }
        else { board.clearAux(a.x, a.y); }
      }
    }

    function restoreUnder(underDiff, mode) {
      var k, u, info;
      if (!underDiff) { return; }
      for (k = 0; k < underDiff.length; k++) {
        u = underDiff[k];
        info = mode === 'undo' ? u.before : u.after;
        if (info) { board.setUnder(u.x, u.y, info); }
        else { board.clearUnder(u.x, u.y); }
      }
    }

    function restoreMeta(metaDiff, mode) {
      if (!metaDiff) { return; }
      restoreAux(metaDiff.aux, mode);
      restoreUnder(metaDiff.under, mode);
    }

    function restoreSaved(saved) {
      var k, key, snap, x, y;
      for (k in saved) {
        if (has(saved, k)) {
          key = +k; snap = saved[key];
          x = board.keyX(key); y = board.keyY(key);
          put(x, y, snap.piece, snap.fx, snap.sw);
          if (snap.aux) { board.setAux(x, y, snap.aux.px, snap.aux.py, snap.aux.owned); }
          else { board.clearAux(x, y); }
          if (snap.under) { board.setUnder(x, y, snap.under); }
          else { board.clearUnder(x, y); }
        }
      }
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

    function commit(kind, cells, need, metaDiff) {
      var delta = need ? { rail: -need.rail, obj: -need.obj } : { rail: 0, obj: 0 };
      history.push({ kind: kind, cells: cells, budgetDelta: delta });
      metaUndo.push(metaDiff || { aux: [], under: [] });
      if (metaUndo.length > MAX_UNDO) { metaUndo.shift(); }
      metaRedo.length = 0;
      touched();
      sim.clearLoops();
      emit({ type: 'edit', kind: kind, x: cells[0].x, y: cells[0].y });
      if (kind === 'place' || kind === 'turn') { emitNotePreviews(cells); }
    }

    function restoreCells(cells, mode, metaDiff) {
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
      restoreMeta(metaDiff, mode);
    }

    function edit(kind, fn) {
      var cells, metaDiff, need, lack;
      game.strokeEnd();
      change = {};
      fn();
      cells = diffCells(change);
      metaDiff = { aux: diffAux(change), under: diffUnder(change) };
      change = null;
      if (!cells.length) { restoreMeta(metaDiff, 'undo'); return false; }
      need = needOf(pairsFromCells(cells, false, metaDiff));
      if (bud) {
        lack = lacking(need, bud);
        if (lack) {
          restoreCells(cells, 'undo', metaDiff);
          emit({ type: 'short', kind: lack });
          return false;
        }
        applyNeed(bud, need);
      }
      commit(kind, cells, need, metaDiff);
      return true;
    }

    // ---- 선 긋기 ----
    function setLink(c, a, b, through) {
      var old = board.get(c.x, c.y);
      var turn = Math.min((a - b + n) % n, (b - a + n) % n);
      var types = old ? [old.t, shape.byTurn[turn]] : [shape.byTurn[turn]];
      var sec = board.auxAt(c.x, c.y), ownerP, k, r, links, nextType, nr;
      if (board.exitFor(c.x, c.y, a) === b) { return; }
      if (sec) {
        ownerP = board.get(sec.px, sec.py);
        if (!ownerP || ownerP.t === 'grandStation') { return; }
        if (turn !== n / 2 || (through && old && old.t === shape.byTurn[n / 2])) { return; }
        nr = (a % 2 === 0) ? 1 : 0;
        if (!board.isAlignedStraight({ t: 'straight', r: nr }, ownerP.r)) { return; }
        if (!old && ownerP.t === 'station') {
          putAt(c, board.makePiece('straight', nr, null));
          setAuxCell(c.x, c.y, sec.px, sec.py, false);
        }
        return;
      }
      if (through && old && old.t === shape.byTurn[n / 2] && turn === n / 2) {
        putAt(c, board.makePiece(shape.cross, 0, old));
        return;
      }
      for (k = 0; k < types.length; k++) {
        nextType = types[k];
        for (r = 0; r < n; r++) {
          links = TrainBoard.pieceLinks(shape, { t: nextType, r: r });
          if (links.length === 1 && TrainBoard.sameLink(links[0], a, b)) {
            if (old && board.isMulti(old) && nextType === old.t) {
              nr = r % 2;
              if (!board.canPlaceFootprint(c.x, c.y, old.t, nr, board.keyOf(c.x, c.y))) { return; }
              releaseOwnedAux(c.x, c.y);
              putAt(c, board.makePiece(nextType, nr, old));
              claimMultiAux(c.x, c.y, old.t, nr);
              return;
            }
            if (old && board.isMulti(old)) { releaseOwnedAux(c.x, c.y); }
            putAt(c, board.makePiece(nextType, r, old));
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
      var saved = stroke.saved, path = stroke.path;
      restoreSaved(saved);
      if (stroke.mode === 'erase') {
        path.forEach(function (c) {
          var owner = board.ownerOf(c.x, c.y);
          if (owner) {
            releaseOwnedAux(owner.x, owner.y);
            clearUnderCell(owner.x, owner.y);
            putAt(owner, null, false, null);
          } else {
            clearUnderCell(c.x, c.y);
            putAt(c, null, false, null);
          }
        });
      } else {
        layPath(len < path.length ? path.slice(0, len) : path);
      }
    }
    function strokeNeed() {
      var pairs = [], k, key, snap, x, y;
      for (k in stroke.saved) {
        if (has(stroke.saved, k)) {
          key = +k; snap = stroke.saved[key];
          x = board.keyX(key); y = board.keyY(key);
          pairs.push({
            p0: snap.piece, fx0: snap.fx, aux0: snap.aux || null, u0: snap.under || null,
            p1: board.get(x, y), fx1: board.isFixed(x, y), aux1: board.auxAt(x, y), u1: board.underAt(x, y)
          });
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
      var saved = stroke.saved, before = {}, beforeAux = {}, k, key, changed = false;
      for (k in saved) {
        if (has(saved, k)) {
          key = +k;
          before[key] = board.atKey(key);
          beforeAux[key] = board.auxAt(board.keyX(key), board.keyY(key));
        }
      }
      fitPrefix();
      for (k in saved) {
        if (has(saved, k)) {
          key = +k;
          if (!TrainBoard.samePiece(has(before, key) ? before[key] : saved[key].piece, board.atKey(key)) ||
              !sameAux(beforeAux[key], board.auxAt(board.keyX(key), board.keyY(key)))) {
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
      var s = stroke, cells = diffCells(s.saved);
      var metaDiff = { aux: diffAux(s.saved), under: diffUnder(s.saved) };
      var need = needOf(pairsFromCells(cells, false, metaDiff));
      stroke = null;
      if (!cells.length) { restoreMeta(metaDiff, 'undo'); sim.syncAll(); return false; }
      if (s.mode === 'draw') { sim.setLastStart(s.path[0]); }
      commit(s.mode === 'erase' ? 'erase' : 'stroke', cells, need, metaDiff);
      return true;
    };
    game.strokeCancel = function () {
      if (!stroke) { return false; }
      var saved = stroke.saved, changed = diffCells(saved).length > 0 || diffAux(saved).length > 0;
      restoreSaved(saved);
      if (bud && stroke.base) { setBud(stroke.base.rail, stroke.base.obj); }
      stroke = null;
      if (changed) { touched(); } else { sim.syncAll(); }
      return changed;
    };
    game.stroking = function () { return !!stroke; };

    // ---- 조각 놓기, 돌리기, 지우기, 스마트 배치 ----
    function placeAs(kind, x, y, type, rot, opt) {
      var count, r, old, oldFx, sec, ownerP, ign;
      if (!board.inside(x, y) || !has(shape.pieces, type)) { return false; }
      count = board.rotations(type);
      old = board.get(x, y);
      oldFx = board.isFixed(x, y);
      if (board.isMulti(type)) {
        if (isNum(rot)) {
          r = ((Math.round(rot) % count) + count) % count;
        } else if (old && (old.t === 'straight' || old.t === 'mu')) {
          r = old.r % 2;
        } else {
          r = board.bestRotation(x, y, type, opt && opt.blockedFn);
        }
        ign = old && board.isMulti(old) ? board.keyOf(x, y) : -1;
        if (!board.canPlaceFootprint(x, y, type, r, ign, opt && opt.blockedFn)) { return false; }
        return edit(kind, function () {
          if (old && (old.t === 'straight' || old.t === 'mu')) {
            setUnderCell(x, y, { t: old.t, r: old.r % 2, fx: oldFx });
          } else if (old && board.isMulti(old)) {
            releaseOwnedAux(x, y);
          } else {
            clearUnderCell(x, y);
          }
          put(x, y, board.makePiece(type, r, old));
          claimMultiAux(x, y, type, r);
        });
      }
      r = isNum(rot) ? ((Math.round(rot) % count) + count) % count : board.bestRotation(x, y, type, opt && opt.blockedFn);
      sec = board.auxAt(x, y);
      if (sec) {
        ownerP = board.get(sec.px, sec.py);
        if (!ownerP || ownerP.t === 'grandStation') { return false; }
        if ((type !== 'straight' && type !== 'mu') || !board.isAlignedStraight({ t: type, r: r }, ownerP.r)) {
          return false;
        }
        return edit(kind, function () {
          if (type === 'straight') { lastDir = r % 2; }
          put(x, y, board.makePiece(type, r, old));
          setAuxCell(x, y, sec.px, sec.py, false);
        });
      }
      return edit(kind, function () {
        if (board.isMulti(old)) { releaseOwnedAux(x, y); clearUnderCell(x, y); }
        if (type === 'straight') { lastDir = r % 2; }
        put(x, y, board.makePiece(type, r, old));
      });
    }

    game.place = function (x, y, type, rot) { return placeAs('place', x, y, type, rot); };

    game.rotate = function (x, y) {
      var target = board.ownerOf(x, y), tx, ty, p;
      if (!target) { return false; }
      tx = target.x; ty = target.y;
      p = board.get(tx, ty);
      if (!p || (board.swDef(p) && sim.occupied(tx, ty))) { return false; }
      if (board.isMulti(p) && sim.running && sim.footprintOccupied(tx, ty)) { return false; }
      return placeAs('turn', tx, ty, p.t, p.r + 1);
    };

    game.tapPiece = function (x, y, type) {
      var p, sec, ownerP, sn;
      if (!board.inside(x, y) || !has(shape.pieces, type)) { return false; }
      sec = board.auxAt(x, y);
      if (sec) {
        ownerP = board.get(sec.px, sec.py);
        if (ownerP && ownerP.t === type) { return game.rotate(sec.px, sec.py); }
        if (board.isMulti(type)) { return false; }
        return game.place(x, y, type);
      }
      p = board.get(x, y);
      if (p && p.t === type) { return game.rotate(x, y); }
      if (p && (shape.pieces[type].onStraight || type === 'grandStation')) {
        if (board.pieceLinks(p).length > 1) { return false; }
        if (board.isStraightLike(p)) { return placeAs('place', x, y, type, p.r % 2); }
        if (board.connectedEnds({ x: x, y: y }).length > 1) { return false; }
      }
      if (!p && board.isMulti(type)) {
        sn = game.snapPlacePiece(x, y, type);
        if (sn.ok) { return game.place(sn.x, sn.y, type, sn.r); }
      }
      return game.place(x, y, type);
    };

    /* 새로 놓을 다중 칸 기물(역·터널·대형역)의 자리를 발자국 전체 기준으로 기찻길에 붙인다. snapStructureMove와 같은 규칙(railTouches, SNAP_OFFSETS).
       (x,y)가 빈 땅이고 주변(여유 SNAP_MARGIN_CELLS칸)에 닿는 자리가 있을 때만 {snapped:true}, 아니면 그 자리 그대로({x,y,snapped:false}).
       반환 {x, y, r(놓을 방향, 모르면 -1), ok, snapped}. 판은 바꾸지 않는다. */
    game.snapPlacePiece = function (x, y, type) {
      var k, o, cx, cy, r, p, none = { x: x, y: y, r: -1, ok: false, snapped: false };
      if (!board.inside(x, y) || !has(shape.pieces, type) || !board.isMulti(type)) { return none; }
      if (board.get(x, y) || board.auxAt(x, y)) { return none; }
      for (k = -1; k < SNAP_OFFSETS.length; k++) {
        o = k < 0 ? [0, 0] : SNAP_OFFSETS[k]; cx = x + o[0]; cy = y + o[1];
        if (!board.inside(cx, cy) || board.auxAt(cx, cy)) { continue; }
        p = board.get(cx, cy);
        for (r = 0; r < 2; r++) {
          if (p && !((p.t === 'straight' || p.t === 'mu') && p.r % 2 === r)) { continue; }
          if (board.canPlaceFootprint(cx, cy, type, r, -1) && railTouches(type, cx, cy, r)) {
            return { x: cx, y: cy, r: r, ok: true, snapped: k >= 0 };
          }
        }
      }
      return none;
    };

    /* 스마트 1탭 자동연결 (HMI_REDESIGN 2-3 B).
       opt {allowed?, allowCross?, rule?: 'fixed'|'turn'|'blocked'|null, lastDir?}
       반환: {changed, action, x, y, piece?, switchResult?, note?} */
    game.smartPlace = function (x, y, opt) {
      var p, sec, ox, oy, ownerP, rule, spec, ok, cands, idx, next, swRes, noteVal;
      if (!board.inside(x, y)) { return { changed: false, action: 'none', x: x, y: y }; }
      rule = opt && opt.rule;
      if (rule === 'blocked') { return { changed: false, action: 'blocked', x: x, y: y }; }
      sec = board.auxAt(x, y);
      if (sec) {
        ox = sec.px; oy = sec.py; ownerP = board.get(ox, oy);
        if (ownerP && board.isStation(ownerP)) {
          return { changed: false, action: 'station', x: ox, y: oy, piece: ownerP };
        }
        if (ownerP && ownerP.t === 'tunnel') {
          if (rule === 'fixed' || (sim.running && sim.footprintOccupied(ox, oy))) {
            return { changed: false, action: 'blocked', x: ox, y: oy, piece: ownerP };
          }
          ok = game.rotate(ox, oy);
          return { changed: ok, action: 'rotate', x: ox, y: oy, piece: board.get(ox, oy) };
        }
      }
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
      if (sim.running && (p.t === 'tunnel' ? sim.footprintOccupied(x, y) : sim.occupied(x, y))) {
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

    game.structureAt = board.structureAt;

    game.rotateStructure = function (x, y) {
      var st = board.structureAt(x, y);
      if (!st || !st.rotatable) { return false; }
      if (sim.running && sim.footprintOccupied(st.x, st.y)) { return false; }
      return placeAs('turn', st.x, st.y, st.t, (st.r + 1) % 2);
    };

    game.removeStructure = function (x, y) {
      var st = board.structureAt(x, y), u;
      if (!st) { return false; }
      if (sim.running && sim.footprintOccupied(st.x, st.y)) { return false; }
      return edit('erase', function () {
        u = board.underAt(st.x, st.y);
        releaseOwnedAux(st.x, st.y);
        if (u) {
          put(st.x, st.y, board.makePiece(u.t, u.r, null), u.fx, null);
          clearUnderCell(st.x, st.y);
        } else {
          clearUnderCell(st.x, st.y);
          put(st.x, st.y, null, false, null);
        }
      });
    };

    /* 기물 한 개를 (toX,toY)로 옮기는 변경을 change에 기록하며 적용한다. 놓을 수 없으면 되돌리고 true(중단)를 돌려준다. */
    /* 도착 자리의 기찻길 축(0 가로, 1 세로)을 찾는다. 앞쪽 칸(닻 칸)의 직선이 우선, 없으면 두 방향 발자국과
       방향 끝 이웃 칸의 직선 축이 모두 같을 때만 그 축. 없거나 엇갈리면 -1. 옮기는 기물은 이미 판에서 빠진 상태여야 한다. */
    function railAxisAtDest(st, toX, toY) {
      var dp = board.get(toX, toY), seen = -1, r, k, c, fp, p, nb, minX, maxX, minY, maxY;
      if (dp && (dp.t === 'straight' || dp.t === 'mu')) { return dp.r % 2; }
      for (r = 0; r < 2; r++) {
        fp = board.footprint(toX, toY, st.t, r); minX = 1e9; maxX = -1e9; minY = 1e9; maxY = -1e9;
        for (k = 0; k < fp.length; k++) {
          c = fp[k]; minX = Math.min(minX, c.x); maxX = Math.max(maxX, c.x); minY = Math.min(minY, c.y); maxY = Math.max(maxY, c.y);
        }
        nb = r === 1 ? [[toX, minY - 1], [toX, maxY + 1]] : [[minX - 1, toY], [maxX + 1, toY]];
        for (k = 0; k < fp.length + 2; k++) {
          c = k < fp.length ? fp[k] : { x: nb[k - fp.length][0], y: nb[k - fp.length][1] };
          if (!board.inside(c.x, c.y)) { continue; }
          p = board.get(c.x, c.y);
          if (!p || (p.t !== 'straight' && p.t !== 'mu')) { continue; }
          if (k >= fp.length && p.r % 2 !== r) { continue; }   // 끝 이웃 칸은 이어지는 방향일 때만
          if (seen >= 0 && seen !== p.r % 2) { return -1; }
          seen = p.r % 2;
        }
      }
      return seen;
    }

    /* 최종 방향 r로 놓은 발자국(board.js fp 기준, 종류 무관)의 어느 칸이든 같은 축 직선 선로 위이거나 방향 끝 이웃 칸이 같은 축 선로인가. */
    function railTouches(t, x, y, r) {
      var fp = board.footprint(x, y, t, r), cells = fp.slice(), k, c, p, minX = 1e9, maxX = -1e9, minY = 1e9, maxY = -1e9;
      for (k = 0; k < fp.length; k++) {
        minX = Math.min(minX, fp[k].x); maxX = Math.max(maxX, fp[k].x); minY = Math.min(minY, fp[k].y); maxY = Math.max(maxY, fp[k].y);
      }
      if (r % 2 === 1) { cells.push({ x: x, y: minY - 1 }, { x: x, y: maxY + 1 }); } else { cells.push({ x: minX - 1, y: y }, { x: maxX + 1, y: y }); }
      for (k = 0; k < cells.length; k++) {
        c = cells[k];
        p = board.inside(c.x, c.y) ? board.get(c.x, c.y) : null;
        if (p && (p.t === 'straight' || p.t === 'mu') && p.r % 2 === r % 2 && !board.structureAt(c.x, c.y)) { return true; }
      }
      return false;
    }

    var lastMoveAxis = -1;   // 직전 applyStructureMove가 발자국 전체에서 찾은 기찻길 축(0/1), 없으면 -1. 스냅 판정용

    function applyStructureMove(st, toX, toY) {
      var p = board.get(st.x, st.y), oldFx = board.isFixed(st.x, st.y), oldUnder = board.underAt(st.x, st.y);
      var destP, destFx, targetR, axis;
      lastMoveAxis = -1;
      releaseOwnedAux(st.x, st.y);
      if (oldUnder) {
        put(st.x, st.y, board.makePiece(oldUnder.t, oldUnder.r, null), oldUnder.fx, null);
        clearUnderCell(st.x, st.y);
      } else {
        put(st.x, st.y, null, false, null);
      }
      destP = board.get(toX, toY);
      destFx = board.isFixed(toX, toY);
      if (board.isMulti(st.t)) {
        if (destP && destP.t !== 'straight' && destP.t !== 'mu') { restoreSaved(change); return true; }
        axis = st.rotatable ? railAxisAtDest(st, toX, toY) : -1;
        targetR = axis >= 0 ? axis : (destP ? (destP.r % 2) : st.r);
        if (!board.canPlaceFootprint(toX, toY, st.t, targetR, -1)) { restoreSaved(change); return true; }
        lastMoveAxis = railTouches(st.t, toX, toY, targetR) ? targetR : -1;
        if (destP) { setUnderCell(toX, toY, { t: destP.t, r: destP.r % 2, fx: destFx }); }
        put(toX, toY, board.makePiece(st.t, targetR, p), oldFx, null);
        claimMultiAux(toX, toY, st.t, targetR);
      } else {
        if (destP || board.auxAt(toX, toY)) { restoreSaved(change); return true; }
        put(toX, toY, board.makePiece(st.t, st.r, p), oldFx, null);
      }
      return false;
    }

    function movableStructure(fromX, fromY, toX, toY) {
      var st;
      if (!board.inside(toX, toY)) { return null; }
      st = board.structureAt(fromX, fromY);
      if (!st || (st.x === toX && st.y === toY)) { return null; }
      if (sim.running && sim.footprintOccupied(st.x, st.y)) { return null; }
      return st;
    }

    game.moveStructure = function (fromX, fromY, toX, toY) {
      var st = movableStructure(fromX, fromY, toX, toY), aborted = false, ok;
      if (!st) { return false; }
      ok = edit('move', function () { aborted = applyStructureMove(st, toX, toY); });
      return !aborted && ok;
    };

    /* 기물이 (toX,toY)로 옮겨질 수 있나. 판은 바꾸지 않는다(적용해 보고 되돌림, version도 복원). 개수 부족은 보지 않는다. */
    /* 적용해 보고 되돌린다. 놓을 수 있으면 놓였을 방향(0 가로, 1 세로), 아니면 -1. */
    function trialMove(fromX, fromY, toX, toY) {
      var st = movableStructure(fromX, fromY, toX, toY), aborted, ver = game.version, r = -1, p;
      if (!st) { return -1; }
      game.strokeEnd();
      change = {};
      aborted = applyStructureMove(st, toX, toY);
      if (!aborted) { p = board.get(toX, toY); r = p ? p.r % 2 : st.r % 2; restoreSaved(change); }
      change = null;
      game.version = ver;
      return r;
    }

    /* 스냅 후보 한 곳을 시험한다. {r: 놓일 방향 또는 -1, touch: 발자국 어느 칸이든 기찻길에 닿았나}. 판은 안 바꾼다. */
    function probeMove(fromX, fromY, toX, toY) {
      var r = trialMove(fromX, fromY, toX, toY);
      return { r: r, touch: r >= 0 && lastMoveAxis >= 0 };
    }

    /* 끌어 놓을 자리를 발자국 전체 기준으로 기찻길에 붙인다(미리보기와 놓기가 같이 쓰는 유일한 판정).
       (toX,toY)가 이미 닿아 있으면 그대로, 아니면 SNAP_MARGIN_CELLS 안에서 가장 가까운 "놓을 수 있고 닿는" 자리로 옮긴다.
       반환 {x, y, r(놓일 방향, 불가 -1), ok, snapped}. 판은 바꾸지 않는다. */
    game.snapStructureMove = function (fromX, fromY, toX, toY) {
      var raw = probeMove(fromX, fromY, toX, toY), st = board.structureAt(fromX, fromY), k, o, c;
      if (raw.touch) { return { x: toX, y: toY, r: raw.r, ok: true, snapped: false }; }
      if (st && st.rotatable) {
        for (k = 0; k < SNAP_OFFSETS.length; k++) {
          o = SNAP_OFFSETS[k];
          c = probeMove(fromX, fromY, toX + o[0], toY + o[1]);
          if (c.touch) { return { x: toX + o[0], y: toY + o[1], r: c.r, ok: true, snapped: true }; }
        }
      }
      return { x: toX, y: toY, r: raw.r, ok: raw.r >= 0, snapped: false };
    };

    game.canMoveStructure = function (fromX, fromY, toX, toY) {
      return trialMove(fromX, fromY, toX, toY) >= 0;
    };

    /* 이동 뒤 기물 방향: 도착 자리 기찻길이 가로면 0, 세로면 1, 기찻길이 없으면 현재 방향 유지.
       놓을 수 없거나 옮길 기물이 없으면 -1. 판은 바꾸지 않는다. canMoveStructure/moveStructure와 같은 결과를 쓴다. */
    game.moveStructureRotation = function (fromX, fromY, toX, toY) {
      return trialMove(fromX, fromY, toX, toY);
    };

    /* 기물 아래나 둘레(방향 끝 이웃 칸)에 선로가 있어 방향이 이미 정해졌나. */
    function structureOnRail(st) {
      var fp = board.footprint(st.x, st.y, st.t, st.r), k, c, minX = 1e9, maxX = -1e9, minY = 1e9, maxY = -1e9, nb, vert = st.r % 2 === 1;
      for (k = 0; k < fp.length; k++) {
        c = fp[k];
        if (board.underAt(c.x, c.y)) { return true; }
        if ((c.x !== st.x || c.y !== st.y) && board.get(c.x, c.y) && !board.structureAt(c.x, c.y)) { return true; }
        minX = Math.min(minX, c.x); maxX = Math.max(maxX, c.x); minY = Math.min(minY, c.y); maxY = Math.max(maxY, c.y);
      }
      nb = vert ? [[st.x, minY - 1], [st.x, maxY + 1]] : [[minX - 1, st.y], [maxX + 1, st.y]];
      for (k = 0; k < 2; k++) {
        if (board.inside(nb[k][0], nb[k][1]) && board.get(nb[k][0], nb[k][1]) && !board.structureAt(nb[k][0], nb[k][1])) { return true; }
      }
      return false;
    }

    /* 길게 눌러 뜨는 메뉴 버튼 목록: ['rotate','erase'](공백 땅의 회전 가능 기물) 또는 ['erase']. 기물이 없으면 []. */
    game.structureMenu = function (x, y) {
      var st = board.structureAt(x, y);
      if (!st) { return []; }
      return (st.rotatable && !structureOnRail(st)) ? ['rotate', 'erase'] : ['erase'];
    };

    game.erase = function (x, y) {
      var owner;
      if (!board.inside(x, y)) { return false; }
      owner = board.ownerOf(x, y);
      if (!owner) { return false; }
      return edit('erase', function () {
        releaseOwnedAux(owner.x, owner.y);
        clearUnderCell(owner.x, owner.y);
        put(owner.x, owner.y, null, false, null);
      });
    };

    game.clear = function () {
      return edit('clear', function () {
        board.eachRaw(function (x, y) {
          releaseOwnedAux(x, y);
          clearUnderCell(x, y);
          put(x, y, null, false, null);
        });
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
      var done, metaDiff;
      if (stroke && game.strokeCancel()) { return true; }
      metaDiff = metaUndo.length ? metaUndo[metaUndo.length - 1] : null;
      done = history.undo(function (entry) {
        var need, lack;
        if (bud) {
          need = needOf(pairsFromCells(entry.cells, true, metaDiff));
          lack = lacking(need, bud);
          if (lack) { emit({ type: 'short', kind: lack }); return false; }
          applyNeed(bud, need);
        }
        restoreCells(entry.cells, 'undo', metaDiff);
        touched();
        sim.clearLoops();
        emit({ type: 'edit', kind: 'undo', x: entry.cells[0].x, y: entry.cells[0].y });
        return true;
      });
      if (done && metaUndo.length) { metaRedo.push(metaUndo.pop()); }
      return done;
    };

    game.redo = function () {
      var done, metaDiff;
      if (stroke) { return false; }
      metaDiff = metaRedo.length ? metaRedo[metaRedo.length - 1] : null;
      done = history.redo(function (entry) {
        var need, lack;
        if (bud) {
          need = needOf(pairsFromCells(entry.cells, false, metaDiff));
          lack = lacking(need, bud);
          if (lack) { emit({ type: 'short', kind: lack }); return false; }
          applyNeed(bud, need);
        }
        restoreCells(entry.cells, 'redo', metaDiff);
        touched();
        sim.clearLoops();
        emit({ type: 'edit', kind: 'redo', x: entry.cells[0].x, y: entry.cells[0].y });
        return true;
      });
      if (done && metaRedo.length) { metaUndo.push(metaRedo.pop()); }
      return done;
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
    game.footprint = board.footprint;
    game.footprintOf = board.footprintOf;
    game.ownerOf = board.ownerOf;
    game.auxAt = board.auxAt;
    game.underAt = board.underAt;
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
      var pf = board.dumpPiecesAndFixed(), ax = board.dumpAux(), un = board.dumpUnder();
      var out = { p: pf.p, fx: pf.fx, st: board.stations(), sw: sim.exportSw(), tr: sim.dumpTrains() };
      if (ax.length) { out.aux = ax; }
      if (un.length) { out.under = un; }
      return out;
    };

    game.load = function (obj, opt) {
      var dropped, isFxDefault = !(opt && opt.fixed === false);
      if (!obj || typeof obj !== 'object' || Object.prototype.toString.call(obj.p) !== '[object Array]') { return -1; }
      if (stroke && bud && stroke.base) { setBud(stroke.base.rail, stroke.base.obj); }
      board.reset(board.w, board.h);
      history.clear();
      metaUndo.length = 0; metaRedo.length = 0;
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
      dropped += board.loadAux(obj.aux);
      dropped += board.loadUnder(obj.under);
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
