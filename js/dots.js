// Dots and boxes. Pure logic, no DOM.
// R x C boxes. Horizontal line h[r*C+c] (r 0..R) is the top edge of box (r,c);
// vertical line v[r*(C+1)+c] (c 0..C) is the left edge of box (r,c). Value = player who drew it.
(function (root) {
  'use strict';

  function newGame(R, C) {
    return {
      R, C,
      h: new Array((R + 1) * C).fill(0),
      v: new Array(R * (C + 1)).fill(0),
      boxes: new Array(R * C).fill(0),
      turn: 1, score: [0, 0, 0], last: null, over: false,
    };
  }

  const done = (s, r, c) =>
    s.h[r * s.C + c] && s.h[(r + 1) * s.C + c] && s.v[r * (s.C + 1) + c] && s.v[r * (s.C + 1) + c + 1];

  // Boxes on either side of a line.
  function sides(s, t, i) {
    const out = [];
    if (t === 'h') {
      const r = Math.floor(i / s.C), c = i % s.C;
      if (r > 0) out.push([r - 1, c]);
      if (r < s.R) out.push([r, c]);
    } else {
      const r = Math.floor(i / (s.C + 1)), c = i % (s.C + 1);
      if (c > 0) out.push([r, c - 1]);
      if (c < s.C) out.push([r, c]);
    }
    return out;
  }

  // Draw a line. Completing a box scores it and the same player moves again.
  function play(s, t, i) {
    if (s.over || (t !== 'h' && t !== 'v') || i < 0 || i >= s[t].length || s[t][i]) return null;
    const n = JSON.parse(JSON.stringify(s));
    n[t][i] = s.turn;
    n.last = { t, i };
    let claimed = 0;
    for (const [r, c] of sides(n, t, i)) {
      if (!n.boxes[r * n.C + c] && done(n, r, c)) { n.boxes[r * n.C + c] = s.turn; n.score[s.turn]++; claimed++; }
    }
    if (!claimed) n.turn = 3 - s.turn;
    n.over = n.boxes.every((b) => b);
    return n;
  }

  // Nearest undrawn line to a point in box units (x right, y down; dot (r,c) is at (c, r)).
  function nearestLine(s, x, y, maxDist) {
    const cand = [];
    const hr = Math.round(y), hc = Math.floor(x);
    if (hr >= 0 && hr <= s.R && hc >= 0 && hc < s.C) cand.push({ t: 'h', i: hr * s.C + hc, d: Math.abs(y - hr) });
    const vc = Math.round(x), vr = Math.floor(y);
    if (vc >= 0 && vc <= s.C && vr >= 0 && vr < s.R) cand.push({ t: 'v', i: vr * (s.C + 1) + vc, d: Math.abs(x - vc) });
    cand.sort((a, b) => a.d - b.d);
    for (const c of cand) if (!s[c.t][c.i] && c.d <= (maxDist || 0.45)) return { t: c.t, i: c.i };
    return null;
  }

  const api = { newGame, play, sides, nearestLine };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Dots = api;
})(typeof window !== 'undefined' ? window : globalThis);
