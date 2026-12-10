// Sudoku: solver, generator and difficulty grading. Pure logic, no DOM.
// Grid = array of 81 ints (0 = empty). Candidates = 9-bit masks (bit d-1 = digit d).
(function (root) {
  'use strict';

  const ALL = 0x1ff;
  const bit = (d) => 1 << (d - 1);
  const pop = (m) => { let n = 0; while (m) { m &= m - 1; n++; } return n; };
  const digitsOf = (m) => { const out = []; for (let d = 1; d <= 9; d++) if (m & bit(d)) out.push(d); return out; };
  const lowDigit = (m) => 32 - Math.clz32(m & -m);

  const ROW = [], COL = [], BOX = [];
  for (let i = 0; i < 81; i++) {
    ROW[i] = Math.floor(i / 9);
    COL[i] = i % 9;
    BOX[i] = Math.floor(ROW[i] / 3) * 3 + Math.floor(COL[i] / 3);
  }
  const ROWS = [], COLS = [], BOXES = [];
  for (let u = 0; u < 9; u++) { ROWS.push([]); COLS.push([]); BOXES.push([]); }
  for (let i = 0; i < 81; i++) { ROWS[ROW[i]].push(i); COLS[COL[i]].push(i); BOXES[BOX[i]].push(i); }
  const UNITS = [...ROWS, ...COLS, ...BOXES];
  const PEERS = [];
  for (let i = 0; i < 81; i++) {
    const s = new Set([...ROWS[ROW[i]], ...COLS[COL[i]], ...BOXES[BOX[i]]]);
    s.delete(i);
    PEERS.push([...s]);
  }
  const isPeer = (a, b) => a !== b && (ROW[a] === ROW[b] || COL[a] === COL[b] || BOX[a] === BOX[b]);

  function shuffle(a, rng) {
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  }

  // ---------------------------------------------------------------- brute-force solver

  // Counts solutions up to `limit`. With rng, candidate order is random (used to build full grids).
  function solve(grid, limit, rng) {
    const g = grid.slice();
    const rowU = new Array(9).fill(0), colU = new Array(9).fill(0), boxU = new Array(9).fill(0);
    for (let i = 0; i < 81; i++) {
      const d = g[i];
      if (!d) continue;
      const b = bit(d);
      if ((rowU[ROW[i]] | colU[COL[i]] | boxU[BOX[i]]) & b) return { count: 0, solution: null };
      rowU[ROW[i]] |= b; colU[COL[i]] |= b; boxU[BOX[i]] |= b;
    }
    let count = 0, solution = null;
    (function rec() {
      let best = -1, bestMask = 0, bestN = 10;
      for (let i = 0; i < 81; i++) {
        if (g[i]) continue;
        const m = ALL & ~(rowU[ROW[i]] | colU[COL[i]] | boxU[BOX[i]]);
        const n = pop(m);
        if (n < bestN) { best = i; bestMask = m; bestN = n; if (n <= 1) break; }
      }
      if (best < 0) { count++; if (!solution) solution = g.slice(); return; }
      if (bestN === 0) return;
      const ds = digitsOf(bestMask);
      if (rng) shuffle(ds, rng);
      for (const d of ds) {
        const b = bit(d), r = ROW[best], c = COL[best], x = BOX[best];
        g[best] = d; rowU[r] |= b; colU[c] |= b; boxU[x] |= b;
        rec();
        g[best] = 0; rowU[r] &= ~b; colU[c] &= ~b; boxU[x] &= ~b;
        if (count >= limit) return;
      }
    })();
    return { count, solution };
  }

  const countSolutions = (grid, limit) => solve(grid, limit || 2).count;

  // ---------------------------------------------------------------- human-style solver

  // Technique levels: 1 singles, 2 locked candidates / pairs, 3 triples / X-Wing / XY-Wing.
  const TECHNIQUES = [];

  function combos(arr, k, start, acc, out) {
    if (acc.length === k) { out.push(acc.slice()); return out; }
    for (let i = start; i < arr.length; i++) { acc.push(arr[i]); combos(arr, k, i + 1, acc, out); acc.pop(); }
    return out;
  }

  function makeState(grid) {
    const st = { grid: grid.slice(), cand: new Array(81).fill(0) };
    for (let i = 0; i < 81; i++) {
      if (st.grid[i]) continue;
      let m = ALL;
      for (const p of PEERS[i]) if (st.grid[p]) m &= ~bit(st.grid[p]);
      st.cand[i] = m;
    }
    return st;
  }

  function place(st, i, d) {
    st.grid[i] = d;
    st.cand[i] = 0;
    for (const p of PEERS[i]) st.cand[p] &= ~bit(d);
  }

  function eliminate(st, cells, mask) {
    let changed = false;
    for (const i of cells) {
      if (st.cand[i] & mask) { st.cand[i] &= ~mask; changed = true; }
    }
    return changed;
  }

  TECHNIQUES.push({ name: 'naked single', level: 1, run(st) {
    for (let i = 0; i < 81; i++) {
      if (!st.grid[i] && pop(st.cand[i]) === 1) { place(st, i, lowDigit(st.cand[i])); return { cell: i }; }
    }
    return null;
  } });

  TECHNIQUES.push({ name: 'hidden single', level: 1, run(st) {
    for (const u of UNITS) {
      for (let d = 1; d <= 9; d++) {
        let where = -1, n = 0;
        for (const i of u) if (st.cand[i] & bit(d)) { where = i; n++; }
        if (n === 1) { place(st, where, d); return { cell: where }; }
      }
    }
    return null;
  } });

  TECHNIQUES.push({ name: 'locked candidates', level: 2, run(st) {
    // pointing: digit confined to one row/col inside a box
    for (let b = 0; b < 9; b++) {
      for (let d = 1; d <= 9; d++) {
        const cells = BOXES[b].filter((i) => st.cand[i] & bit(d));
        if (cells.length < 2) continue;
        for (const [KEY, LINES] of [[ROW, ROWS], [COL, COLS]]) {
          if (cells.every((i) => KEY[i] === KEY[cells[0]])) {
            const others = LINES[KEY[cells[0]]].filter((i) => BOX[i] !== b);
            if (eliminate(st, others, bit(d))) return {};
          }
        }
      }
    }
    // claiming: digit in a row/col confined to one box
    for (const line of [...ROWS, ...COLS]) {
      for (let d = 1; d <= 9; d++) {
        const cells = line.filter((i) => st.cand[i] & bit(d));
        if (cells.length < 2 || !cells.every((i) => BOX[i] === BOX[cells[0]])) continue;
        const others = BOXES[BOX[cells[0]]].filter((i) => !line.includes(i));
        if (eliminate(st, others, bit(d))) return {};
      }
    }
    return null;
  } });

  function nakedSubset(st, n) {
    for (const u of UNITS) {
      const open = u.filter((i) => !st.grid[i] && pop(st.cand[i]) <= n);
      if (open.length < n) continue;
      for (const set of combos(open, n, 0, [], [])) {
        let mask = 0;
        for (const i of set) mask |= st.cand[i];
        if (pop(mask) !== n) continue;
        const others = u.filter((i) => !st.grid[i] && !set.includes(i));
        if (eliminate(st, others, mask)) return {};
      }
    }
    return null;
  }

  function hiddenSubset(st, n) {
    for (const u of UNITS) {
      const free = [];
      for (let d = 1; d <= 9; d++) {
        const c = u.filter((i) => st.cand[i] & bit(d)).length;
        if (c >= 2 && c <= n) free.push(d);
      }
      if (free.length < n) continue;
      for (const ds of combos(free, n, 0, [], [])) {
        let mask = 0;
        for (const d of ds) mask |= bit(d);
        const cells = u.filter((i) => st.cand[i] & mask);
        if (cells.length !== n) continue;
        if (eliminate(st, cells, ALL & ~mask)) return {};
      }
    }
    return null;
  }

  TECHNIQUES.push({ name: 'naked pair', level: 2, run: (st) => nakedSubset(st, 2) });
  TECHNIQUES.push({ name: 'hidden pair', level: 2, run: (st) => hiddenSubset(st, 2) });
  TECHNIQUES.push({ name: 'naked triple', level: 3, run: (st) => nakedSubset(st, 3) });
  TECHNIQUES.push({ name: 'hidden triple', level: 3, run: (st) => hiddenSubset(st, 3) });

  TECHNIQUES.push({ name: 'x-wing', level: 3, run(st) {
    for (const [BASE, COVER, KEY] of [[ROWS, COLS, COL], [COLS, ROWS, ROW]]) {
      for (let d = 1; d <= 9; d++) {
        const lines = [];
        BASE.forEach((line, li) => {
          const cells = line.filter((i) => st.cand[i] & bit(d));
          if (cells.length === 2) lines.push({ li, a: KEY[cells[0]], b: KEY[cells[1]] });
        });
        for (let x = 0; x < lines.length; x++) {
          for (let y = x + 1; y < lines.length; y++) {
            const p = lines[x], q = lines[y];
            if (p.a !== q.a || p.b !== q.b) continue;
            const others = [...COVER[p.a], ...COVER[p.b]].filter((i) => {
              const line = BASE === ROWS ? ROW[i] : COL[i];
              return line !== p.li && line !== q.li;
            });
            if (eliminate(st, others, bit(d))) return {};
          }
        }
      }
    }
    return null;
  } });

  TECHNIQUES.push({ name: 'xy-wing', level: 3, run(st) {
    const bivalue = [];
    for (let i = 0; i < 81; i++) if (!st.grid[i] && pop(st.cand[i]) === 2) bivalue.push(i);
    for (const pivot of bivalue) {
      const [a, b] = digitsOf(st.cand[pivot]);
      const wings = bivalue.filter((i) => isPeer(i, pivot) && st.cand[i] !== st.cand[pivot]);
      for (const p of wings) {
        if (!(st.cand[p] & bit(a)) || (st.cand[p] & bit(b))) continue;
        const c = lowDigit(st.cand[p] & ~bit(a));
        for (const q of wings) {
          if (q === p || st.cand[q] !== (bit(b) | bit(c))) continue;
          const targets = PEERS[p].filter((i) => i !== q && i !== pivot && isPeer(i, q));
          if (eliminate(st, targets, bit(c))) return {};
        }
      }
    }
    return null;
  } });

  // Solve with techniques only. Returns {solved, level, used: {name: count}}.
  function grade(grid) {
    const st = makeState(grid);
    let level = 0;
    const used = {};
    for (;;) {
      if (st.grid.every((v) => v)) return { solved: true, level, used, grid: st.grid };
      let progressed = false;
      for (const t of TECHNIQUES) {
        if (t.run(st)) {
          level = Math.max(level, t.level);
          used[t.name] = (used[t.name] || 0) + 1;
          progressed = true;
          break;
        }
      }
      if (!progressed) return { solved: false, level, used, grid: st.grid };
    }
  }

  // ---------------------------------------------------------------- generator

  function fullGrid(rng) {
    return solve(new Array(81).fill(0), 1, rng).solution;
  }

  // Remove clues in 180°-symmetric pairs while the solution stays unique.
  function dig(solution, rng) {
    const g = solution.slice();
    const order = shuffle([...Array(41).keys()], rng);
    for (const i of order) {
      const j = 80 - i;
      const a = g[i], b = g[j];
      g[i] = 0; g[j] = 0;
      if (countSolutions(g, 2) !== 1) { g[i] = a; g[j] = b; }
    }
    return g;
  }

  // Generator function: yields between attempts so a UI can stay responsive.
  // Returns {puzzle, solution, level, clues}. Accepts the first puzzle that needs level >= minLevel
  // and is solvable by technique alone; after maxAttempts, returns the hardest solvable one seen.
  function* generateSteps(rng, opts) {
    const minLevel = (opts && opts.minLevel) || 3;
    const maxAttempts = (opts && opts.maxAttempts) || 400;
    let best = null;
    for (let n = 0; n < maxAttempts; n++) {
      const solution = fullGrid(rng);
      yield;
      const puzzle = dig(solution, rng);
      yield;
      const g = grade(puzzle);
      const clues = puzzle.filter((v) => v).length;
      if (g.solved) {
        const cand = { puzzle, solution, level: g.level, clues, attempts: n + 1 };
        if (g.level >= minLevel) return cand;
        if (!best || g.level > best.level || (g.level === best.level && clues < best.clues)) best = cand;
      }
      yield;
    }
    return best;
  }

  function generate(rng, opts) {
    const it = generateSteps(rng, opts);
    for (;;) { const r = it.next(); if (r.done) return r.value; }
  }

  // ---------------------------------------------------------------- play helpers

  // Cells whose value clashes with a peer (rule conflict, not a solution check).
  function conflicts(values) {
    const out = new Set();
    for (let i = 0; i < 81; i++) {
      if (!values[i]) continue;
      for (const p of PEERS[i]) if (values[p] === values[i]) { out.add(i); out.add(p); }
    }
    return out;
  }

  const api = {
    ALL, bit, pop, digitsOf, ROW, COL, BOX, PEERS, UNITS,
    solve, countSolutions, grade, fullGrid, dig, generateSteps, generate, conflicts, TECHNIQUES,
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Sudoku = api;
})(typeof window !== 'undefined' ? window : globalThis);
