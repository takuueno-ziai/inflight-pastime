// Reversi rules and CPU player. Pure logic, no DOM.
// Board = 64 cells (0 empty, 1 black, 2 white). Black moves first.
(function (root) {
  'use strict';

  const DIRS = [[-1, -1], [-1, 0], [-1, 1], [0, -1], [0, 1], [1, -1], [1, 0], [1, 1]];

  function newGame() {
    const board = new Array(64).fill(0);
    board[27] = 2; board[36] = 2; board[28] = 1; board[35] = 1;
    return { board, turn: 1, last: -1, flipped: [], passed: 0, over: false, moves: 0 };
  }

  // Discs flipped if player p plays at i (empty list = illegal).
  function flips(b, i, p) {
    if (b[i]) return [];
    const o = 3 - p, r0 = i >> 3, c0 = i & 7, out = [];
    for (const [dr, dc] of DIRS) {
      let r = r0 + dr, c = c0 + dc;
      const line = [];
      while (r >= 0 && r < 8 && c >= 0 && c < 8 && b[r * 8 + c] === o) { line.push(r * 8 + c); r += dr; c += dc; }
      if (line.length && r >= 0 && r < 8 && c >= 0 && c < 8 && b[r * 8 + c] === p) out.push(...line);
    }
    return out;
  }

  function legal(b, p) {
    const out = [];
    for (let i = 0; i < 64; i++) if (!b[i] && flips(b, i, p).length) out.push(i);
    return out;
  }

  function count(b) {
    const n = [0, 0, 0];
    for (const v of b) n[v]++;
    return n;
  }

  // Returns the next state, or null if illegal. Handles passes and game end.
  function play(s, i) {
    if (s.over) return null;
    const p = s.turn;
    const fl = flips(s.board, i, p);
    if (!fl.length) return null;
    const board = s.board.slice();
    board[i] = p;
    for (const f of fl) board[f] = p;
    const n = { board, turn: 3 - p, last: i, flipped: fl, passed: 0, over: false, moves: s.moves + 1 };
    if (!legal(board, n.turn).length) {
      if (legal(board, p).length) { n.passed = n.turn; n.turn = p; } // opponent must pass
      else n.over = true;
    }
    return n;
  }

  function winner(s) {
    const n = count(s.board);
    return n[1] > n[2] ? 1 : n[2] > n[1] ? 2 : 0;
  }

  // ---------------------------------------------------------------- CPU

  const W = [
    100, -25, 10, 5, 5, 10, -25, 100,
    -25, -50, -2, -2, -2, -2, -50, -25,
    10, -2, 2, 1, 1, 2, -2, 10,
    5, -2, 1, 0, 0, 1, -2, 5,
    5, -2, 1, 0, 0, 1, -2, 5,
    10, -2, 2, 1, 1, 2, -2, 10,
    -25, -50, -2, -2, -2, -2, -50, -25,
    100, -25, 10, 5, 5, 10, -25, 100,
  ];
  // X / C squares next to each corner: no longer dangerous once the corner is taken.
  const NEAR = { 0: [1, 8, 9], 7: [6, 14, 15], 56: [48, 57, 49], 63: [55, 62, 54] };
  const ORDER = [...Array(64).keys()].sort((a, b) => W[b] - W[a]);

  function evaluate(b, p) {
    const o = 3 - p;
    let pos = 0;
    for (let i = 0; i < 64; i++) {
      if (!b[i]) continue;
      let w = W[i];
      for (const c in NEAR) if (b[c] && NEAR[c].includes(i)) w = 4;
      pos += b[i] === p ? w : -w;
    }
    const mob = legal(b, p).length - legal(b, o).length;
    return pos + 6 * mob;
  }

  class Timeout extends Error {}

  // Picks a move for s.turn. Iterative deepening alpha-beta within timeMs; exact near the end.
  function bestMove(s, timeMs, rng) {
    const moves = legal(s.board, s.turn);
    if (!moves.length) return -1;
    if (moves.length === 1) return moves[0];
    const deadline = Date.now() + (timeMs || 700);
    const b = s.board.slice();
    const empties = count(b)[0];
    let nodes = 0;

    function negamax(p, depth, alpha, beta) {
      if ((++nodes & 1023) === 0 && Date.now() > deadline) throw new Timeout();
      const o = 3 - p;
      const my = [];
      for (const i of ORDER) if (!b[i]) { const fl = flips(b, i, p); if (fl.length) my.push([i, fl]); }
      if (!my.length) {
        if (!legal(b, o).length) {
          const n = count(b);
          return (n[p] - n[o]) * 1000; // game over: exact disc difference
        }
        return -negamax(o, depth, -beta, -alpha); // pass
      }
      if (depth <= 0) return evaluate(b, p);
      let best = -Infinity;
      for (const [i, fl] of my) {
        b[i] = p; for (const f of fl) b[f] = p;
        const v = -negamax(o, depth - 1, -beta, -alpha);
        b[i] = 0; for (const f of fl) b[f] = o;
        if (v > best) best = v;
        if (v > alpha) alpha = v;
        if (alpha >= beta) break;
      }
      return best;
    }

    let order = moves.slice().sort((x, y) => W[y] - W[x]);
    if (rng) order = order.map((m) => [m, W[m] + rng()]).sort((x, y) => y[1] - x[1]).map((x) => x[0]);
    let chosen = order[0];
    const p = s.turn, o = 3 - p;
    try {
      for (let depth = 1; depth <= empties; depth++) {
        let bestV = -Infinity, bestM = order[0];
        const scored = [];
        for (const m of order) {
          const fl = flips(b, m, p);
          b[m] = p; for (const f of fl) b[f] = p;
          let v;
          try { v = -negamax(o, depth - 1, -Infinity, -bestV + 1); }
          finally { b[m] = 0; for (const f of fl) b[f] = o; }
          scored.push([m, v]);
          if (v > bestV) { bestV = v; bestM = m; }
        }
        chosen = bestM;
        order = scored.sort((x, y) => y[1] - x[1]).map((x) => x[0]); // best first next round
      }
    } catch (e) {
      if (!(e instanceof Timeout)) throw e;
    }
    return chosen;
  }

  const api = { newGame, flips, legal, count, play, winner, evaluate, bestMove };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Reversi = api;
})(typeof window !== 'undefined' ? window : globalThis);
