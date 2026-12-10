// Minesweeper rules. Pure logic, no DOM. State is mutated in place.
(function (root) {
  'use strict';

  function create(rows, cols, mines) {
    const cells = [];
    for (let i = 0; i < rows * cols; i++) {
      cells.push({ mine: false, adj: 0, open: false, flag: false, exploded: false });
    }
    return { rows, cols, mines, cells, status: 'ready', opened: 0, flags: 0 };
  }

  function neighbors(s, i) {
    const r = Math.floor(i / s.cols), c = i % s.cols, out = [];
    for (let dr = -1; dr <= 1; dr++) {
      for (let dc = -1; dc <= 1; dc++) {
        if (!dr && !dc) continue;
        const rr = r + dr, cc = c + dc;
        if (rr >= 0 && rr < s.rows && cc >= 0 && cc < s.cols) out.push(rr * s.cols + cc);
      }
    }
    return out;
  }

  // First tap is always safe and opens an area (tapped cell + neighbours are mine-free).
  function placeMines(s, safe, rng) {
    const banned = new Set([safe, ...neighbors(s, safe)]);
    const pool = [];
    for (let i = 0; i < s.cells.length; i++) if (!banned.has(i)) pool.push(i);
    for (let k = 0; k < s.mines; k++) {
      const j = k + Math.floor(rng() * (pool.length - k));
      [pool[k], pool[j]] = [pool[j], pool[k]];
      s.cells[pool[k]].mine = true;
    }
    for (let i = 0; i < s.cells.length; i++) {
      s.cells[i].adj = neighbors(s, i).filter((n) => s.cells[n].mine).length;
    }
    s.status = 'playing';
  }

  function finish(s, won) {
    s.status = won ? 'won' : 'lost';
    if (won) {
      for (const c of s.cells) if (c.mine && !c.flag) { c.flag = true; s.flags++; }
    }
  }

  function openArea(s, start) {
    const stack = [start];
    while (stack.length) {
      const i = stack.pop();
      const c = s.cells[i];
      if (c.open || c.flag) continue;
      c.open = true;
      s.opened++;
      if (c.adj === 0 && !c.mine) for (const n of neighbors(s, i)) stack.push(n);
    }
  }

  function checkWin(s) {
    if (s.status === 'playing' && s.opened === s.cells.length - s.mines) finish(s, true);
  }

  // Returns true when something changed.
  function reveal(s, i, rng) {
    if (s.status === 'won' || s.status === 'lost') return false;
    const c = s.cells[i];
    if (c.open || c.flag) return false;
    if (s.status === 'ready') placeMines(s, i, rng || Math.random);
    if (c.mine) {
      c.open = true;
      c.exploded = true;
      finish(s, false);
      return true;
    }
    openArea(s, i);
    checkWin(s);
    return true;
  }

  // Tap on an opened number whose flags are all placed: open the rest of its neighbours.
  function chord(s, i) {
    if (s.status !== 'playing') return false;
    const c = s.cells[i];
    if (!c.open || c.adj === 0) return false;
    const ns = neighbors(s, i);
    if (ns.filter((n) => s.cells[n].flag).length !== c.adj) return false;
    let changed = false;
    for (const n of ns) {
      const nc = s.cells[n];
      if (nc.open || nc.flag) continue;
      changed = true;
      if (nc.mine) {
        nc.open = true;
        nc.exploded = true;
      } else {
        openArea(s, n);
      }
    }
    if (ns.some((n) => s.cells[n].exploded)) finish(s, false);
    else checkWin(s);
    return changed;
  }

  function toggleFlag(s, i) {
    if (s.status === 'won' || s.status === 'lost') return false;
    const c = s.cells[i];
    if (c.open) return false;
    c.flag = !c.flag;
    s.flags += c.flag ? 1 : -1;
    return true;
  }

  const api = { create, neighbors, placeMines, reveal, chord, toggleFlag };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Minesweeper = api;
})(typeof window !== 'undefined' ? window : globalThis);
