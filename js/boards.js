/* 첫 판과 새 판 4종의 자료 표(SPEC 6). 상수 표뿐이라 상태가 없다. 브라우저는 window.TrainBoards, Node는 require.
   의존 모듈: 없음. 호출하는 쪽: store(첫 작품 만들기), home(새 판 카드), play(판 열기).

  TrainBoards.list()   // -> 판 배열 [{id, name, w, h, p, st, sw, tr, deco, gap, cam}] (순서: 8자, 둥근 고리, S곡선, 빈 판)
  TrainBoards.get(id)  // id는 'eight' | 'ring' | 'scurve' | 'empty'. 없으면 null
  둘 다 호출할 때마다 깊은 복사를 돌려주므로 받은 쪽이 고쳐도 표는 변하지 않는다.

  돌려주는 항목은 작품 7-2 형식과 같다(SPEC 7-2). 좌표는 128x128 판 기준 절대 칸(가운데 64를 더한 값).
    p     4개씩 x, y, 종류 번호, r (종류 번호: 0 직선, 1 곡선, 2 역, 3 터널, 4 교차. 번호는 바꾸지 않는다)
    st    역 [{x, y, i: 그림표 번호(0 사과, 1 곰, 2 별), n: '', c: 0, q: [{k: 'p'|'c', l: 그림 번호, to: [x, y]}]}]
          손님 그림 번호 l: 0 토끼, 1 곰, 2 고양이, 3 펭귄, 4 여우, 5 아이. 짐 그림 번호 l: 0 상자, 1 사과 바구니, 2 우편 가방, 3 선물, 4 통나무
    sw    분기(지금은 없음), tr 기차 [{k, x, y, from(들어오는 변 0 위 1 오른쪽 2 아래 3 왼쪽), run, sp, on}]
    deco  고정 장식 [[이름, x, y]], gap 끊긴 길 빈칸 [[x, y]], cam [가운데 x, 가운데 y, z]
  판을 더하려면 아래 BOARDS에 항목 하나만 더한다. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) { module.exports = factory(); }
  else { root.TrainBoards = factory(); }
})(this, function () {
  'use strict';

  var CENTER = 64;     // 판 한가운데 칸. 표의 상대 좌표(0,0)가 여기에 놓인다
  var BOARD_SIZE = 128; // 칸

  // 칸 글자 -> 종류 번호(SPEC 7-2). 글자 뒤의 숫자가 회전 수 r
  var KIND = { s: 0, c: 1, S: 2, T: 3, X: 4 };

  /* 판 표. rows는 위에서 아래로 한 줄씩, 칸은 공백으로 나눈 글자(. = 빈칸).
     x0, y0은 첫 글자 칸의 상대 좌표. 글자: s 직선, c 곡선, S 역, T 터널, X 교차 + 회전 수(SPEC 6 머리말) */
  var BOARDS = [
    {
      id: 'eight', name: '8자 이중 고리', x0: -5, y0: -2,
      rows: [
        'c1 s0 s0 s0 c2 c1 s0 T0 s0 s0 c2 . . . . . .',
        's1 . . . s1 s1 . . . . s1 . . . . . .',
        's1 . . . c0 X0 c2 . . . s1 . s0 . . s0 S0',
        's1 . . . . s1 s1 . . . s1 . . . . . .',
        'c0 s0 S0 s0 s0 c3 c0 s0 S0 s0 c3 . . . . . .'
      ],
      // 사과 역(-3,2), 곰 역(3,2), 별 역(11,0). 별 역은 끊긴 길 너머라 손님은 길이 이어져야 사과 역으로 갈 수 있다
      stations: [
        { at: [-3, 2], icon: 0, riders: [{ k: 'p', look: 0, to: [3, 2] }] },
        { at: [3, 2], icon: 1, riders: [{ k: 'c', look: 1, to: [-3, 2] }] },
        { at: [11, 0], icon: 2, riders: [{ k: 'p', look: 3, to: [-3, 2] }] }
      ],
      trains: [{ k: 'steam', at: [0, -1], from: 0, sp: 0 }],
      deco: [['pond', 3.5, -0.2], ['house_red', -4, -1], ['house_blue', -2, -1],
        ['tree', -7, -1], ['tree', -7, 2], ['tree', 7, -2], ['tree', 9, 2],
        ['tree', 12, -2], ['tree', 13, 1], ['tree', -3, -4], ['tree', 3, 4]],
      gap: [[8, 0], [9, 0]],
      cam: [3.5, 0.5, 68]
    },
    {
      id: 'ring', name: '둥근 고리', x0: -3, y0: -2,
      rows: [
        '. c1 s0 S0 s0 c2 .',
        'c1 c3 . . . c0 c2',
        's1 . . . . . T1',
        'c0 c2 . . . c1 c3',
        '. c0 s0 S0 s0 c3 .'
      ],
      stations: [
        { at: [0, 2], icon: 0, riders: [{ k: 'p', look: 1, to: [0, -2] }] },
        { at: [0, -2], icon: 1, riders: [{ k: 'c', look: 0, to: [0, 2] }] }
      ],
      trains: [{ k: 'steam', at: [3, 1], from: 0, sp: 0 }],
      deco: [],
      gap: [],
      cam: [0.5, 0.5, 80]
    },
    {
      id: 'scurve', name: 'S곡선 노선', x0: -6, y0: -1,
      rows: [
        '. . c1 s0 T0 c2 . c1 s0 c2 . . .',
        '. . s1 . . s1 . s1 . s1 . . .',
        'S0 s0 c3 . . c0 S0 c3 . c0 s0 s0 S0'
      ],
      stations: [
        { at: [-6, 1], icon: 0, riders: [{ k: 'p', look: 0, to: [0, 1] }] },
        { at: [0, 1], icon: 1, riders: [{ k: 'p', look: 2, to: [6, 1] }] },
        { at: [6, 1], icon: 2, riders: [{ k: 'c', look: 2, to: [-6, 1] }] }
      ],
      trains: [{ k: 'steam', at: [-3, -1], from: 3, sp: 0 }],
      deco: [],
      gap: [],
      cam: [0.5, 0.5, 80]
    },
    {
      id: 'empty', name: '빈 판', x0: 0, y0: 0,
      rows: [],
      stations: [],
      trains: [],
      deco: [],
      gap: [],
      cam: [0.5, 0.5, 68]
    }
  ];

  function absolute(v) { return v + CENTER; }

  // 판 표 한 개를 작품 형식으로 바꾼다(위 머리 주석의 항목)
  function build(def) {
    var p = [], y, x, tokens, tok;
    for (y = 0; y < def.rows.length; y++) {
      tokens = def.rows[y].split(' ');
      for (x = 0; x < tokens.length; x++) {
        tok = tokens[x];
        if (tok === '.') { continue; }
        p.push(absolute(def.x0 + x), absolute(def.y0 + y), KIND[tok.charAt(0)], Number(tok.charAt(1)));
      }
    }
    return {
      id: def.id, name: def.name, w: BOARD_SIZE, h: BOARD_SIZE, p: p,
      st: def.stations.map(function (s) {
        return {
          x: absolute(s.at[0]), y: absolute(s.at[1]), i: s.icon, n: '', c: 0,
          q: s.riders.map(function (r) {
            return { k: r.k, l: r.look, to: [absolute(r.to[0]), absolute(r.to[1])] };
          })
        };
      }),
      sw: [],
      tr: def.trains.map(function (t) {
        return { k: t.k, x: absolute(t.at[0]), y: absolute(t.at[1]), from: t.from, run: 1, sp: t.sp, on: [] };
      }),
      deco: def.deco.map(function (d) { return [d[0], absolute(d[1]), absolute(d[2])]; }),
      gap: def.gap.map(function (g) { return [absolute(g[0]), absolute(g[1])]; }),
      cam: [absolute(def.cam[0]), absolute(def.cam[1]), def.cam[2]]
    };
  }

  function list() { return BOARDS.map(build); }

  function get(id) {
    var k;
    for (k = 0; k < BOARDS.length; k++) {
      if (BOARDS[k].id === id) { return build(BOARDS[k]); }
    }
    return null;
  }

  return { list: list, get: get };
});
