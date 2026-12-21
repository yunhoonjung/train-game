/* 판 저장소: 놓인 조각만 담는다. 빈 칸은 키가 없어 128x128 판도 놓인 수만큼만 메모리를 쓴다. DOM을 쓰지 않는다.
   전역: window.TrainGrid (Node는 require)
   의존: 없음
   공개 함수:
     create(w, h)                 w, h 칸 수(정수) → grid
     grid.w, grid.h               판 크기(칸)
     grid.inside(x, y)            정수 칸이 판 안이면 true
     grid.get(x, y)               → 조각 또는 null(빈 칸, 판 밖)
     grid.set(x, y, piece)        piece가 null이면 비움. 판 밖은 무시 → 이전 값(없으면 null)
     grid.count()                 → 놓인 조각 수
     grid.each(fn)                fn(x, y, piece). 칸 번호(y*w+x) 오름차순
     grid.eachIn(x0, y0, x1, y1, fn)  사각형(칸, 끝 포함) 안만. 순서는 each와 같음
   상태: 칸 번호 → 조각 객체. 조각 객체는 읽기만 하고 바꾸지 않는다(되돌리기가 옛 객체를 그대로 쓴다). */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) { module.exports = factory(); }
  else { root.TrainGrid = factory(); }
})(this, function () {
  'use strict';

  function hasOwn(obj, key) { return Object.prototype.hasOwnProperty.call(obj, key); }
  function byNumber(a, b) { return a - b; }

  function create(w, h) {
    var cells = {};          // 칸 번호 → 조각
    var total = 0;           // 놓인 수
    var order = null;        // 칸 번호 오름차순 목록. 키가 생기거나 없어지면 버리고 필요할 때 다시 만든다
    var grid = { w: w, h: h };

    function inside(x, y) {
      return typeof x === 'number' && typeof y === 'number' &&
        x >= 0 && y >= 0 && x < w && y < h && Math.floor(x) === x && Math.floor(y) === y;
    }
    function sortedKeys() {
      var k;
      if (order) { return order; }
      order = [];
      for (k in cells) { if (hasOwn(cells, k)) { order.push(+k); } }
      order.sort(byNumber);
      return order;
    }

    grid.inside = inside;
    grid.get = function (x, y) {
      var key;
      if (!inside(x, y)) { return null; }
      key = y * w + x;
      return hasOwn(cells, key) ? cells[key] : null;
    };
    grid.set = function (x, y, piece) {
      var key, prev;
      if (!inside(x, y)) { return null; }
      key = y * w + x;
      prev = hasOwn(cells, key) ? cells[key] : null;
      if (piece) {
        if (!prev) { total++; order = null; }
        cells[key] = piece;
      } else if (prev) {
        delete cells[key];
        total--;
        order = null;
      }
      return prev;
    };
    grid.count = function () { return total; };
    grid.each = function (fn) {
      var keys = sortedKeys().slice(), k, key;   // 복사: fn 안에서 set을 불러도 안전하게
      for (k = 0; k < keys.length; k++) {
        key = keys[k];
        if (hasOwn(cells, key)) { fn(key % w, (key - key % w) / w, cells[key]); }
      }
    };
    grid.eachIn = function (x0, y0, x1, y1, fn) {
      var ax = Math.max(0, Math.min(x0, x1)), bx = Math.min(w - 1, Math.max(x0, x1));
      var ay = Math.max(0, Math.min(y0, y1)), by = Math.min(h - 1, Math.max(y0, y1));
      var x, y, key;
      ax = Math.ceil(ax); ay = Math.ceil(ay); bx = Math.floor(bx); by = Math.floor(by);
      if (ax > bx || ay > by) { return; }
      // 왜: 사각형이 놓인 수보다 넓으면 놓인 것만 훑는 편이 빠르다
      if ((bx - ax + 1) * (by - ay + 1) > total) {
        grid.each(function (cx, cy, p) {
          if (cx >= ax && cx <= bx && cy >= ay && cy <= by) { fn(cx, cy, p); }
        });
        return;
      }
      for (y = ay; y <= by; y++) {
        for (x = ax; x <= bx; x++) {
          key = y * w + x;
          if (hasOwn(cells, key)) { fn(x, y, cells[key]); }
        }
      }
    };
    return grid;
  }

  return { create: create };
});
