// Gomoku (free style: five or more in a row wins, no forbidden moves). Pure logic, no DOM.
(function (root) {
  'use strict';

  const N = 15;

  function newGame() {
    return { board: new Array(N * N).fill(0), turn: 1, moves: [], winner: 0, line: null, over: false };
  }

  // Cells of a 5+ line through i for the stone at i, or null.
  function winLine(b, i) {
    const p = b[i];
    if (!p) return null;
    const r0 = Math.floor(i / N), c0 = i % N;
    for (const [dr, dc] of [[0, 1], [1, 0], [1, 1], [1, -1]]) {
      const cells = [i];
      for (const s of [1, -1]) {
        let r = r0 + dr * s, c = c0 + dc * s;
        while (r >= 0 && r < N && c >= 0 && c < N && b[r * N + c] === p) { cells.push(r * N + c); r += dr * s; c += dc * s; }
      }
      if (cells.length >= 5) return cells.sort((a, b2) => a - b2);
    }
    return null;
  }

  function play(s, i) {
    if (s.over || i < 0 || i >= N * N || s.board[i]) return null;
    const board = s.board.slice();
    board[i] = s.turn;
    const n = { board, turn: 3 - s.turn, moves: [...s.moves, i], winner: 0, line: null, over: false };
    const line = winLine(board, i);
    if (line) { n.winner = s.turn; n.line = line; n.over = true; n.turn = s.turn; }
    else if (n.moves.length === N * N) n.over = true; // board full: draw
    return n;
  }

  const api = { N, newGame, play, winLine };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Gomoku = api;
})(typeof window !== 'undefined' ? window : globalThis);
