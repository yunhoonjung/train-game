/* 되돌리기와 다시 하기 기록(Undo/Redo, 최대 50단). DOM과 타이머를 쓰지 않는다.
   전역: window.TrainHistory (Node는 require)
   의존: 없음

   엔트리 형식:
     {
       kind: 'place'|'turn'|'erase'|'stroke'|'clear'|'path'|'label',
       cells: [{ x, y, before, after, fxBefore, fxAfter, swBefore, swAfter }],
       budgetDelta: { rail, obj }  // after 기준 순 변화량(소모 음수, 반환 양수)
     }
     before/after: null 또는 조각 객체 {t, r, i?, n?}
     swBefore/swAfter: null 또는 {s: 0|1|2, pend: bool} (복사본으로 저장해 이후 분기 전환이 기록을 오염시키지 않게 함)

   공개 함수:
     create(max?)        max 최대 기록 수(기본 50) → history
     push(entry)         새 편집 기록 추가. redo 스택을 비우고 max 초과 시 가장 오래된 항목 제거
     canUndo()           되돌릴 항목이 있으면 true
     canRedo()           다시 할 항목이 있으면 true
     undo(applyFn)       applyFn(entry, 'undo')가 false면 스택을 바꾸지 않고 false, 아니면 redo로 옮기고 true
     redo(applyFn)       applyFn(entry, 'redo')가 false면 스택을 바꾸지 않고 false, 아니면 undo로 옮기고 true
     clear()             undo/redo 스택 비우기
     size()              → {undo, redo}
     cloneSwitch(st)     분기 상태 복사본 {s, pend} 또는 null */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) { module.exports = factory(); }
  else { root.TrainHistory = factory(); }
})(this, function () {
  'use strict';

  var DEFAULT_MAX = 50;

  function cloneSwitch(st) {
    if (!st) { return null; }
    return { s: st.s === 1 || st.s === 2 ? st.s : 0, pend: !!st.pend };
  }

  function cloneCell(c) {
    return {
      x: c.x, y: c.y,
      before: c.before || null,
      after: c.after || null,
      fxBefore: !!c.fxBefore,
      fxAfter: !!c.fxAfter,
      swBefore: cloneSwitch(c.swBefore),
      swAfter: cloneSwitch(c.swAfter)
    };
  }

  function cloneEntry(entry) {
    var delta = entry.budgetDelta || { rail: 0, obj: 0 };
    var cells = [], k;
    for (k = 0; k < entry.cells.length; k++) { cells.push(cloneCell(entry.cells[k])); }
    return {
      kind: entry.kind,
      cells: cells,
      budgetDelta: { rail: delta.rail || 0, obj: delta.obj || 0 }
    };
  }

  function create(max) {
    var limit = typeof max === 'number' && max > 0 ? Math.floor(max) : DEFAULT_MAX;
    var undoStack = [];
    var redoStack = [];
    var api = {};

    api.push = function (entry) {
      if (!entry || !entry.cells || !entry.cells.length) { return false; }
      undoStack.push(cloneEntry(entry));
      if (undoStack.length > limit) { undoStack.shift(); }
      redoStack.length = 0;
      return true;
    };

    api.canUndo = function () { return undoStack.length > 0; };
    api.canRedo = function () { return redoStack.length > 0; };

    api.undo = function (applyFn) {
      var entry;
      if (!undoStack.length) { return false; }
      entry = undoStack[undoStack.length - 1];
      if (applyFn && applyFn(entry, 'undo') === false) { return false; }
      undoStack.pop();
      redoStack.push(entry);
      return true;
    };

    api.redo = function (applyFn) {
      var entry;
      if (!redoStack.length) { return false; }
      entry = redoStack[redoStack.length - 1];
      if (applyFn && applyFn(entry, 'redo') === false) { return false; }
      redoStack.pop();
      undoStack.push(entry);
      return true;
    };

    api.clear = function () {
      undoStack.length = 0;
      redoStack.length = 0;
    };

    api.size = function () {
      return { undo: undoStack.length, redo: redoStack.length };
    };

    return api;
  }

  return { create: create, cloneSwitch: cloneSwitch };
});
