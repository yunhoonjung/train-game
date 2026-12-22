/* 문제 규칙: 암산 문제 만들기, 카드 3장, 답 확인, 단계 오르내림, 레일·물건 보상과 최대치, meta.edu 정리.
   명세: docs/EDU.md 4-3, 5, 6, 7, 8-3, 9절. DOM, 저장소, 시계를 쓰지 않는다. 난수는 rng(0 이상 1 미만 함수)로 받는다.
   전역: window.TrainQuiz (Node는 require)
   공개 함수
     PACE, ACC, LEVELS, GROUPS             기준값 표와 단계표(읽기만). ACC = 정답률 창 기준
     makeRng(seed)                         seed 정수 -> rng. 같은 seed = 같은 수열
     normalize(edu)                        -> 정리된 새 meta.edu(v:2). 없음, 깨짐, 범위 밖, 이전 형식(v:1) 처리
     kid(edu) / setKid(edu, kidState)      -> 지금 아이 상태 사본 / 그 아이 상태를 넣은 새 edu
     switchKid(edu)                        -> cur를 다른 아이로 바꾼 새 edu
     cards(kidState, rng, win)             -> {cards:[쉬움, 보통, 어려움], kid:새 상태(recent, pos 갱신)}
                                              win = {fails: 이 창에서 2번째 틀림이 난 수}(생략 가능). 막힘 방지에 씀
     judge(card, pick)                     pick = 고른 보기 값(숫자) -> {result:'ok'|'retry'|'fail', first, gain, card:틀림 수 반영한 사본}
     after(kidState, card, verdict)        verdict = judge 결과 -> 단계 오르내림을 반영한 새 아이 상태
     reissue(kidState, card, rng, win)     2번째 틀림 뒤 같은 난이도 새 문제 -> {card, kid}
     showPic(card, win)                    시각 힌트 표시 여부(2회 오답 누적 시 초기 pic 무관하게 true)
     isFull(edu, kind) / reward(edu, kind, gain)
                                           kind 'rail'|'obj'. reward -> {edu:새 edu, added:실제로 더한 수, wasted:버린 수}
   card = {tier:'easy'|'mid'|'hard', lv, a, op:'+'|'-'|'x'|'\u00f7', b, ans, choices:[3개], pic:'always'|'miss'|'none',
           hint:'group'|'walk'|'ten'|'car', gain, key:'a+b' 꼴, src:'level'|'floor'|'ceil'|'rescue', misses}
   의존: 없음 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) { module.exports = factory(); }
  else { root.TrainQuiz = factory(); }
}(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var FORMAT = 2;   // meta.edu 형식 번호. 1은 이전판(구현 전) 형식
  var PACE = { railStart: 20, objStart: 6, railMax: 30, objMax: 10,
    gain: { easy: 5, mid: 7, hard: 10 }, upAfter: 3, downAfter: 2, noRepeat: 6, rescueAfter: 2 };
  // 정답률 창: 최근 ACC_WINDOW번 첫 고르기 중 맞힌 비율이 ACC_UP 이상이면 한 단계 위, ACC_DOWN 이하면 한 단계 아래(연속 규칙과 함께 쓴다).
  // 왜: 번갈아 틀리면 연속 2틀림이 안 와서 내려가지 않는다. 단계가 바뀌면 기록을 비운다
  var ACC_WINDOW = 10, ACC_UP = 0.9, ACC_DOWN = 0.4;
  var OP_DIV = '\u00f7';   // 나눗셈 기호. card.op에 그대로 들어가 화면이 그대로 찍는다
  var TIERS = ['easy', 'mid', 'hard'];
  var POS_RUN_MAX = 2;   // 정답 자리가 같은 곳에 연속으로 올 수 있는 최대 횟수

  // 그룹: 단계 순서와 답 범위(보기도 이 안에서만 만든다)
  var GROUPS = {
    sprout: { levels: ['S1', 'S2', 'S3', 'S4'], ansMin: 0, ansMax: 10 },
    tree: { levels: ['T1', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'T8', 'T9'], ansMin: 0, ansMax: 900 }
  };

  // 문제 틀: op, a/b 범위 [최소, 최대] 또는 aSet(고를 수 목록), bUpToA(b 최대 = a), ans 범위
  var ADD_SMALL = { op: '+', a: [1, 4], b: [1, 4], ans: [2, 5] };
  var ADD_TEN = { op: '+', a: [1, 9], b: [1, 9], ans: [2, 10] };
  var SUB_TEN = { op: '-', a: [1, 10], b: [1, 10], bUpToA: true, ans: [0, 9] };
  var ADD_CARRY = { op: '+', a: [2, 9], b: [2, 9], ans: [11, 18] };
  var MUL_EASY = { op: 'x', aSet: [2, 5, 10], b: [1, 5] };
  var MUL_EASY9 = { op: 'x', aSet: [2, 5, 10], b: [1, 9] };
  var SUB_BORROW = { op: '-', a: [11, 18], b: [2, 9], ans: [0, 9] };   // 답 9 이하 = 반드시 받아내림
  var MUL_MIX = { op: 'x', aSet: [2, 3, 4, 5, 10], b: [1, 9] };

  // 8살 위쪽 단계(T5~T9). 위 끝 T9 = 두 자리 x 한 자리, 두 자리 ÷ 한 자리(나누어떨어짐). 나눗셈 틀: b 나누는 수, q 몫 범위, a 나뉘는 수 범위
  var MUL_FULL = { op: 'x', a: [2, 9], b: [2, 9] };
  var DIV_ONE = { op: OP_DIV, a: [4, 81], b: [2, 9], q: [2, 9] };
  var ADD_TWO = { op: '+', a: [10, 80], b: [10, 80], ans: [20, 99] };
  var SUB_TWO = { op: '-', a: [20, 99], b: [10, 90], bUpToA: true, ans: [1, 89] };
  var MUL_TWO_S = { op: 'x', a: [10, 30], b: [2, 5] };
  var DIV_TWO_S = { op: OP_DIV, a: [10, 50], b: [2, 5], q: [2, 25] };
  var MUL_TWO = { op: 'x', a: [10, 99], b: [2, 9] };
  var DIV_TWO = { op: OP_DIV, a: [10, 99], b: [2, 9], q: [2, 49] };

  // 단계표(EDU 7-2). forms 여럿이면 반반으로 고른다
  var LEVELS = {
    S1: { group: 'sprout', pic: 'always', forms: [ADD_SMALL] },
    S2: { group: 'sprout', pic: 'always', forms: [ADD_TEN] },
    S3: { group: 'sprout', pic: 'always', forms: [SUB_TEN] },
    S4: { group: 'sprout', pic: 'miss', forms: [ADD_TEN, SUB_TEN] },
    T1: { group: 'tree', pic: 'miss', forms: [ADD_CARRY] },
    T2: { group: 'tree', pic: 'miss', forms: [MUL_EASY] },
    T3: { group: 'tree', pic: 'none', forms: [MUL_EASY9, SUB_BORROW] },
    T4: { group: 'tree', pic: 'none', forms: [MUL_MIX] },
    T5: { group: 'tree', pic: 'none', forms: [MUL_FULL] },
    T6: { group: 'tree', pic: 'none', forms: [DIV_ONE] },
    T7: { group: 'tree', pic: 'none', forms: [ADD_TWO, SUB_TWO] },
    T8: { group: 'tree', pic: 'none', forms: [MUL_TWO_S, DIV_TWO_S] },
    T9: { group: 'tree', pic: 'none', forms: [MUL_TWO, DIV_TWO] }
  };
  // 맨 아래 단계의 쉬움 카드(같은 연산, 수 범위 절반)와 맨 위 단계의 어려움 카드(그림 없음, 큰 수 쪽)
  var FLOOR = {
    S1: { pic: 'always', forms: [{ op: '+', a: [1, 2], b: [1, 2], ans: [2, 3] }] },
    T1: { pic: 'miss', forms: [{ op: '+', a: [2, 9], b: [2, 9], ans: [11, 14] }] }
  };
  var CEIL = {
    S4: { pic: 'none', forms: [{ op: '+', a: [1, 9], b: [1, 9], ans: [6, 10] },
      { op: '-', a: [6, 10], b: [1, 10], bUpToA: true, ans: [0, 9] }] },
    T9: { pic: 'none', forms: [{ op: 'x', a: [50, 99], b: [6, 9] }, { op: OP_DIV, a: [50, 99], b: [6, 9], q: [6, 16] }] }
  };
  // 막힘 방지: 그림을 세면 풀리는 문제(EDU 5절)
  var RESCUE = { pic: 'always', forms: [{ op: '+', a: [1, 4], b: [1, 4], ans: [2, 5] }] };

  function isInt(x) { return typeof x === 'number' && isFinite(x) && Math.floor(x) === x; }
  function isObj(x) { return x !== null && typeof x === 'object' && !Array.isArray(x); }
  function copyJson(x) { return JSON.parse(JSON.stringify(x)); }
  function pickIndex(rng, n) { return Math.min(n - 1, Math.floor(rng() * n)); }

  /* 시드 난수(Park-Miller). seed 정수 -> function() 0 이상 1 미만. 왜: Math.random은 시험에서 재현이 안 된다.
     Math.imul 없이 ES5 연산만 쓴다(곱이 2^53 안이라 정확) */
  function makeRng(seed) {
    var M = 2147483647, s = Math.floor(Math.abs(isInt(seed) ? seed : 1)) % M;
    if (s === 0) { s = 1; }
    return function () { s = (s * 48271) % M; return (s - 1) / (M - 1); };
  }

  /* ---------- 문제 하나 ---------- */

  function solve(a, op, b) { return op === '+' ? a + b : op === '-' ? a - b : op === OP_DIV ? a / b : a * b; }
  function keyOf(a, op, b) { return a + op + b; }

  // 나눗셈 틀: 나누는 수 b와 몫 q를 돌며 a = b * q가 a 범위 안인 것만(항상 나누어떨어짐)
  function expandDiv(form) {
    var out = [], b, q, a;
    for (b = form.b[0]; b <= form.b[1]; b++) {
      for (q = form.q[0]; q <= form.q[1]; q++) {
        a = b * q;
        if (a >= form.a[0] && a <= form.a[1]) { out.push({ a: a, op: OP_DIV, b: b, ans: q }); }
      }
    }
    return out;
  }

  // 틀 하나가 낼 수 있는 모든 문제 {a, op, b, ans}. 왜 다 펼치나: 가장 큰 틀도 50개 안팎이라 거절 표본보다 단순하고 끝이 보장된다
  function expand(form) {
    var out = [], as = form.aSet || [], a, b, i, bMax, ans;
    if (form.op === OP_DIV) { return expandDiv(form); }
    if (!form.aSet) { for (a = form.a[0]; a <= form.a[1]; a++) { as.push(a); } }
    for (i = 0; i < as.length; i++) {
      a = as[i]; bMax = form.bUpToA ? Math.min(form.b[1], a) : form.b[1];
      for (b = form.b[0]; b <= bMax; b++) {
        ans = solve(a, form.op, b);
        if (form.ans && (ans < form.ans[0] || ans > form.ans[1])) { continue; }
        out.push({ a: a, op: form.op, b: b, ans: ans });
      }
    }
    return out;
  }

  // 오답 후보: 흔한 실수 먼저, 그다음 ±1, ±2(방향은 무작위). 범위 밖, 정답, 중복은 버린다
  function distractors(p, group, rng) {
    var g = GROUPS[group], sign = rng() < 0.5 ? 1 : -1, list = [], out = [], i, v;
    if (p.op === '+') { list.push(Math.abs(p.a - p.b)); }
    if (p.op === '-') { list.push(p.a + p.b); }
    if (p.op === 'x') { list.push(p.a + p.b, p.a * (p.b + sign), p.a * (p.b - sign)); }
    if (p.op === OP_DIV) { list.push(p.a - p.b, p.b); }
    if ((p.op === '+' || p.op === '-') && p.a > 10) { list.push(p.ans + 10 * sign, p.ans - 10 * sign); }
    list.push(p.ans + sign, p.ans - sign, p.ans + 2 * sign, p.ans - 2 * sign);
    for (i = 0; i < list.length && out.length < 2; i++) {
      v = list[i];
      if (v < g.ansMin || v > g.ansMax || v === p.ans || out.indexOf(v) >= 0) { continue; }
      out.push(v);
    }
    return out;
  }

  // 정답 자리: 같은 자리가 POS_RUN_MAX번 이어졌으면 그 자리는 뺀다
  function choosePos(pos, rng) {
    var n = pos.length, banned = -1, free = [0, 1, 2], i;
    if (n >= POS_RUN_MAX) {
      banned = pos[n - 1];
      for (i = n - POS_RUN_MAX; i < n; i++) { if (pos[i] !== banned) { banned = -1; } }
    }
    if (banned >= 0) { free.splice(banned, 1); }
    return free[pickIndex(rng, free.length)];
  }

  function hintOf(p) {
    if (p.op === 'x' || p.op === OP_DIV) { return 'car'; }
    if (p.op === '-') { return 'walk'; }
    return p.ans > 10 ? 'ten' : 'group';
  }

  // 후보 문제 중 이 창과 최근 6문제를 피해 하나 고른다. 틀이 너무 작아 다 막히면(S1 맨 아래 쉬움, 3문제뿐)
  // 이 창에 없는 것 중 가장 오래전에 낸 것을 고른다
  function pickProblem(spec, rng, windowKeys, recent) {
    var order = spec.forms.length > 1 ? (rng() < 0.5 ? [0, 1] : [1, 0]) : [0];
    var j, pool, all = [], best = null, bestAge = -1, age;
    for (j = 0; j < order.length; j++) {
      pool = expand(spec.forms[order[j]]).filter(function (p) {
        var k = keyOf(p.a, p.op, p.b);
        return windowKeys.indexOf(k) < 0 && recent.indexOf(k) < 0;
      });
      if (pool.length) { return pool[pickIndex(rng, pool.length)]; }
      all = all.concat(expand(spec.forms[order[j]]));
    }
    for (j = 0; j < all.length; j++) {
      age = recent.length - recent.lastIndexOf(keyOf(all[j].a, all[j].op, all[j].b));
      if (windowKeys.indexOf(keyOf(all[j].a, all[j].op, all[j].b)) < 0 && age > bestAge) { best = all[j]; bestAge = age; }
    }
    return best || all[0];
  }

  // 카드 하나를 만든다. kid는 이 함수가 recent와 pos를 고친 사본이다.
  // seen = 창을 열 때의 recent. 왜 따로: 창 안에서 recent에 더하며 오래된 것이 잘려 나가도 그 6개는 피해야 한다
  function makeCard(tier, lv, src, kid, rng, windowKeys, seen) {
    var spec = specOf(lv, src), p = pickProblem(spec, rng, windowKeys, seen);
    var group = LEVELS[lv].group, wrong = distractors(p, group, rng), at = choosePos(kid.pos, rng);
    var choices = wrong.slice(0, 2), key = keyOf(p.a, p.op, p.b);
    choices.splice(at, 0, p.ans);
    kid.pos = kid.pos.concat([at]).slice(-POS_RUN_MAX);
    kid.recent = kid.recent.concat([key]).slice(-PACE.noRepeat);
    windowKeys.push(key);
    return { tier: tier, lv: lv, a: p.a, op: p.op, b: p.b, ans: p.ans, choices: choices, pic: spec.pic,
      hint: hintOf(p), gain: PACE.gain[tier], key: key, src: src, misses: 0 };
  }

  /* ---------- 카드 3장 ---------- */

  // 카드의 단계와 틀(EDU 4-3 표). 맨 아래 쉬움 = FLOOR, 맨 위 어려움 = CEIL
  function tierSpec(tier, lv, win) {
    var levels = GROUPS[LEVELS[lv].group].levels, i = levels.indexOf(lv);
    if (tier === 'easy' && win && win.fails >= PACE.rescueAfter) { return { lv: levels[0], src: 'rescue' }; }
    if (tier === 'easy') { return i === 0 ? { lv: lv, src: 'floor' } : { lv: levels[i - 1], src: 'level' }; }
    if (tier === 'hard') { return i === levels.length - 1 ? { lv: lv, src: 'ceil' } : { lv: levels[i + 1], src: 'level' }; }
    return { lv: lv, src: 'level' };
  }

  function specOf(lv, src) {
    return src === 'rescue' ? RESCUE : src === 'floor' ? FLOOR[lv] : src === 'ceil' ? CEIL[lv] : LEVELS[lv];
  }

  /* 카드 3장(쉬움, 보통, 어려움). kidState는 바꾸지 않는다.
     kidState {lv, ok, miss, recent, pos}, rng, win {fails}(생략 가능) -> {cards, kid: recent와 pos를 갱신한 새 상태} */
  function cards(kidState, rng, win) {
    var kid = copyJson(kidState), seen = kid.recent.slice(), windowKeys = [], out = [], i, ts;
    for (i = 0; i < TIERS.length; i++) {
      ts = tierSpec(TIERS[i], kid.lv, win);
      out.push(makeCard(TIERS[i], ts.lv, ts.src, kid, rng, windowKeys, seen));
    }
    return { cards: out, kid: kid };
  }

  /* 2번째 틀림 뒤 같은 난이도(같은 카드 자리, 같은 단계와 틀)의 새 문제. 막힘 방지 조건이면 쉬움은 그림 세기 문제.
     kidState, card(틀린 카드), rng, win {fails} -> {card: 새 카드, kid: 새 상태}. 지금 문제와 같은 것은 내지 않는다 */
  function reissue(kidState, card, rng, win) {
    var kid = copyJson(kidState), lv = card.lv, src = card.src;
    if (card.tier === 'easy' && win && win.fails >= PACE.rescueAfter) {
      lv = GROUPS[LEVELS[card.lv].group].levels[0]; src = 'rescue';
    }
    return { card: makeCard(card.tier, lv, src, kid, rng, [card.key], kid.recent.slice()), kid: kid };
  }

  /* ---------- 답 확인과 단계 ---------- */

  /* 답 확인. card, pick 보기 값 -> {result, first: 이 문제의 첫 고르기인가, gain: 받을 수(맞힘만), card: misses 반영 사본}
     1번째 틀림 = 'retry'(다시 고름), 2번째 틀림 = 'fail'(보상 없음, reissue로 새 문제) */
  function judge(card, pick) {
    var c = copyJson(card), first = card.misses === 0;
    if (pick === card.ans) { return { result: 'ok', first: first, gain: card.gain, card: c }; }
    c.misses = card.misses + 1;
    return { result: c.misses >= 2 ? 'fail' : 'retry', first: first, gain: 0, card: c };
  }

  // 단계 하나 위/아래. 경계 밖으로는 안 나간다
  function stepLevel(lv, dir) {
    var levels = GROUPS[LEVELS[lv].group].levels, i = levels.indexOf(lv) + dir;
    return levels[Math.max(0, Math.min(levels.length - 1, i))];
  }

  /* 단계 오르내림(EDU 4-3). 보통 카드의 첫 고르기만 센다. 어려움 첫 고르기 맞힘은 연속 맞힘 +1. 쉬움은 영향 없음.
     kidState, card(판정한 카드), verdict(judge 결과) -> 새 아이 상태 */
  function after(kidState, card, verdict) {
    var kid = copyJson(kidState), ok = verdict.result === 'ok';
    if (!verdict.first || card.tier === 'easy' || (card.tier === 'hard' && !ok)) { return kid; }
    var dir;
    if (ok) { kid.ok += 1; kid.miss = 0; } else { kid.miss += 1; kid.ok = 0; }
    kid.hist = (kid.hist || []).concat([ok ? 1 : 0]).slice(-ACC_WINDOW);
    dir = kid.ok >= PACE.upAfter ? 1 : kid.miss >= PACE.downAfter ? -1 : windowDir(kid.hist);
    if (dir !== 0) { kid.lv = stepLevel(kid.lv, dir); kid.ok = 0; kid.miss = 0; kid.hist = []; }
    return kid;
  }

  // 정답률 창이 가득 찼을 때만 판단: 1 위, -1 아래, 0 그대로. hist = 최근 첫 고르기 결과(1 맞힘, 0 틀림)
  function windowDir(hist) {
    var sum = 0, i, rate;
    if (hist.length < ACC_WINDOW) { return 0; }
    for (i = 0; i < hist.length; i++) { sum += hist[i]; }
    rate = sum / hist.length;
    return rate >= ACC_UP ? 1 : rate <= ACC_DOWN ? -1 : 0;
  }

  /* 시각 힌트(블록/묶음) 표시 여부. 2회 오답 누적 시 초기 pic 플래그와 무관하게 강제 표시 */
  function showPic(card, win) {
    if (!card) { return false; }
    if (card.pic === 'always') { return true; }
    if (card.misses >= PACE.rescueAfter) { return true; }
    if (win && (win.misses >= PACE.rescueAfter || win.fails >= PACE.rescueAfter)) { return true; }
    return card.pic === 'miss' && card.misses >= 1;
  }

  /* ---------- 개수와 보상 ---------- */

  function maxOf(kind) { return kind === 'obj' ? PACE.objMax : PACE.railMax; }

  // 최대치인가. 최대면 창 대신 "가득"
  function isFull(edu, kind) { return edu[kind] >= maxOf(kind); }

  /* 보상 적용. edu(정리된 것), kind 'rail'|'obj', gain 수 -> {edu: 새 edu, added, wasted}. 넘치는 몫은 버린다 */
  function reward(edu, kind, gain) {
    var e = copyJson(edu), before = e[kind], n = isInt(gain) && gain > 0 ? gain : 0;
    e[kind] = Math.min(maxOf(kind), before + n);
    return { edu: e, added: e[kind] - before, wasted: n - (e[kind] - before) };
  }

  /* ---------- meta.edu 정리 ---------- */

  function defaultKid(group) { return { lv: GROUPS[group].levels[0], ok: 0, miss: 0, recent: [], pos: [] }; }

  function cleanCount(x, max, start) {
    if (typeof x !== 'number' || !isFinite(x)) { return start; }
    return Math.max(0, Math.min(max, Math.floor(x)));
  }
  function cleanStreak(x, limit) { return isInt(x) && x >= 0 && x < limit ? x : 0; }

  function cleanKid(raw, group) {
    var k = defaultKid(group);
    if (!isObj(raw)) { return k; }
    if (GROUPS[group].levels.indexOf(raw.lv) >= 0) { k.lv = raw.lv; }
    k.ok = cleanStreak(raw.ok, PACE.upAfter);
    k.miss = cleanStreak(raw.miss, PACE.downAfter);
    if (Array.isArray(raw.hist)) {   // 선택 항목. 없는 이전 저장은 그대로 두고 기록은 비어 있는 것으로 본다
      k.hist = raw.hist.filter(function (v) { return v === 0 || v === 1; }).slice(-ACC_WINDOW);
    }
    if (Array.isArray(raw.recent)) {
      k.recent = raw.recent.filter(function (s) { return typeof s === 'string' && /^\d{1,2}[+\-x\u00f7]\d{1,2}$/.test(s); }).slice(-PACE.noRepeat);
    }
    if (Array.isArray(raw.pos)) {
      k.pos = raw.pos.filter(function (p) { return p === 0 || p === 1 || p === 2; }).slice(-POS_RUN_MAX);
    }
    return k;
  }

  /* meta.edu 정리. 무엇이 와도 v:2 새 객체를 돌려준다(원본은 바꾸지 않음).
     없음/깨짐 -> 기본값. 숫자 아님 -> 처음 값, 범위 밖 -> 최대치/0, 모르는 lv -> 그 그룹 1단계. v:1 -> kids만 살림 */
  function normalize(edu) {
    var raw = isObj(edu) ? edu : {}, old = raw.v === 1, kids = isObj(raw.kids) ? raw.kids : {};
    return {
      v: FORMAT,
      cur: raw.cur === 'tree' ? 'tree' : 'sprout',
      rail: old ? PACE.railStart : cleanCount(raw.rail, PACE.railMax, PACE.railStart),
      obj: old ? PACE.objStart : cleanCount(raw.obj, PACE.objMax, PACE.objStart),
      kids: { sprout: cleanKid(kids.sprout, 'sprout'), tree: cleanKid(kids.tree, 'tree') }
    };
  }

  function kid(edu) { return copyJson(edu.kids[edu.cur]); }
  function setKid(edu, kidState) { var e = copyJson(edu); e.kids[e.cur] = copyJson(kidState); return e; }
  function switchKid(edu) { var e = copyJson(edu); e.cur = e.cur === 'tree' ? 'sprout' : 'tree'; return e; }

  return { PACE: PACE, ACC: { window: ACC_WINDOW, up: ACC_UP, down: ACC_DOWN }, LEVELS: LEVELS, GROUPS: GROUPS, makeRng: makeRng, normalize: normalize,
    kid: kid, setKid: setKid, switchKid: switchKid, cards: cards, judge: judge, after: after,
    reissue: reissue, showPic: showPic, isFull: isFull, reward: reward };
}));
