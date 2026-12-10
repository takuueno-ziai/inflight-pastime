// Klondike solitaire rules (draw 3). Pure logic, no DOM.
// Works as a browser global (window.Klondike) and as a CommonJS module (node tests).
(function (root) {
  'use strict';

  const SUITS = ['♠︎', '♥︎', '♦︎', '♣︎']; // text-style ♠♥♦♣
  const RANKS = ['', 'A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'];

  function mulberry32(seed) {
    let a = seed >>> 0;
    return function () {
      a = (a + 0x6d2b79f5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  const isRed = (c) => c.suit === 1 || c.suit === 2;
  const cardOf = (id) => ({ id, suit: Math.floor(id / 13), rank: (id % 13) + 1 });
  const clone = (s) => JSON.parse(JSON.stringify(s));

  function newGame(seed, drawCount) {
    const rng = mulberry32(seed);
    const deck = [];
    for (let id = 0; id < 52; id++) deck.push(Object.assign(cardOf(id), { up: false }));
    for (let i = deck.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      [deck[i], deck[j]] = [deck[j], deck[i]];
    }
    const tableau = [];
    for (let i = 0; i < 7; i++) {
      const col = [];
      for (let j = 0; j <= i; j++) {
        const c = deck.pop();
        c.up = j === i;
        col.push(c);
      }
      tableau.push(col);
    }
    return {
      seed: seed >>> 0,
      drawCount: drawCount || 3,
      stock: deck, // top = last element
      waste: [],
      foundations: [[], [], [], []],
      tableau,
      moves: 0,
    };
  }

  // loc: {type: 'tableau'|'waste'|'foundation'|'stock', i?: number}
  function pile(s, loc) {
    switch (loc.type) {
      case 'tableau': return s.tableau[loc.i];
      case 'foundation': return s.foundations[loc.i];
      case 'waste': return s.waste;
      case 'stock': return s.stock;
    }
    return null;
  }

  const sameLoc = (a, b) => a.type === b.type && (a.i || 0) === (b.i || 0);

  function canDropOnTableau(card, p) {
    if (p.length === 0) return card.rank === 13;
    const t = p[p.length - 1];
    return t.up && isRed(t) !== isRed(card) && t.rank === card.rank + 1;
  }

  function canDropOnFoundation(card, p) {
    if (p.length === 0) return card.rank === 1;
    const t = p[p.length - 1];
    return t.suit === card.suit && t.rank + 1 === card.rank;
  }

  function canPick(s, loc, idx) {
    const p = pile(s, loc);
    if (!p || idx < 0 || idx >= p.length) return false;
    if (loc.type === 'stock') return false;
    if (loc.type !== 'tableau') return idx === p.length - 1;
    for (let k = idx; k < p.length; k++) {
      if (!p[k].up) return false;
      if (k > idx) {
        const a = p[k - 1], b = p[k];
        if (isRed(a) === isRed(b) || a.rank !== b.rank + 1) return false;
      }
    }
    return true;
  }

  function canMove(s, from, idx, to) {
    if (sameLoc(from, to) || !canPick(s, from, idx)) return false;
    const cards = pile(s, from).slice(idx);
    const dest = pile(s, to);
    if (to.type === 'foundation') return cards.length === 1 && canDropOnFoundation(cards[0], dest);
    if (to.type === 'tableau') return canDropOnTableau(cards[0], dest);
    return false;
  }

  function flipTop(p) {
    if (p.length && !p[p.length - 1].up) p[p.length - 1].up = true;
  }

  // Returns a new state, or null when illegal.
  function move(s, from, idx, to) {
    if (!canMove(s, from, idx, to)) return null;
    const n = clone(s);
    const cards = pile(n, from).splice(idx);
    pile(n, to).push(...cards);
    if (from.type === 'tableau') flipTop(pile(n, from));
    n.moves++;
    return n;
  }

  // Draw from stock (drawCount cards), or recycle waste when stock is empty.
  function draw(s) {
    if (s.stock.length === 0 && s.waste.length === 0) return null;
    const n = clone(s);
    if (n.stock.length === 0) {
      n.stock = n.waste.reverse().map((c) => Object.assign(c, { up: false }));
      n.waste = [];
    } else {
      for (let k = 0; k < n.drawCount && n.stock.length; k++) {
        const c = n.stock.pop();
        c.up = true;
        n.waste.push(c);
      }
    }
    n.moves++;
    return n;
  }

  // Best destination for a tap on a card (foundation first, then tableau).
  function autoDestination(s, from, idx) {
    if (!canPick(s, from, idx)) return null;
    const cards = pile(s, from).slice(idx);
    if (cards.length === 1 && from.type !== 'foundation') {
      for (let i = 0; i < 4; i++) {
        const to = { type: 'foundation', i };
        if (canMove(s, from, idx, to)) return to;
      }
    }
    let empty = null;
    for (let i = 0; i < 7; i++) {
      const to = { type: 'tableau', i };
      if (!canMove(s, from, idx, to)) continue;
      if (s.tableau[i].length > 0) return to;
      // moving a king that already sits at the bottom of a column is pointless
      if (empty === null && !(from.type === 'tableau' && idx === 0)) empty = to;
    }
    return empty;
  }

  // Useful moves, best first. Each: {from, idx, to} or {draw: true}.
  function hints(s) {
    const out = [];
    const tops = [];
    if (s.waste.length) tops.push({ type: 'waste' });
    for (let i = 0; i < 7; i++) if (s.tableau[i].length) tops.push({ type: 'tableau', i });
    for (const from of tops) {
      const idx = pile(s, from).length - 1;
      for (let f = 0; f < 4; f++) {
        const to = { type: 'foundation', i: f };
        if (canMove(s, from, idx, to)) { out.push({ from, idx, to }); break; }
      }
    }
    for (let i = 0; i < 7; i++) {
      const col = s.tableau[i];
      const first = col.findIndex((c) => c.up);
      if (first < 0) continue;
      for (let j = 0; j < 7; j++) {
        if (j === i) continue;
        const to = { type: 'tableau', i: j };
        if (!canMove(s, { type: 'tableau', i }, first, to)) continue;
        // only useful if it uncovers something
        if (first > 0) out.push({ from: { type: 'tableau', i }, idx: first, to });
        break;
      }
    }
    if (s.waste.length) {
      const from = { type: 'waste' };
      const to = autoDestination(s, from, s.waste.length - 1);
      if (to && to.type === 'tableau') out.push({ from, idx: s.waste.length - 1, to });
    }
    if (s.stock.length || s.waste.length) out.push({ draw: true });
    return out;
  }

  const isWon = (s) => s.foundations.every((f) => f.length === 13);

  const canAutoComplete = (s) =>
    !isWon(s) && s.stock.length === 0 && s.waste.length === 0 &&
    s.tableau.every((col) => col.every((c) => c.up));

  // One automatic move to a foundation (lowest rank first), or null.
  function autoStep(s) {
    let best = null;
    const froms = [{ type: 'waste' }];
    for (let i = 0; i < 7; i++) froms.push({ type: 'tableau', i });
    for (const from of froms) {
      const p = pile(s, from);
      if (!p.length) continue;
      const card = p[p.length - 1];
      for (let f = 0; f < 4; f++) {
        const to = { type: 'foundation', i: f };
        if (canMove(s, from, p.length - 1, to) && (!best || card.rank < best.rank)) {
          best = { from, idx: p.length - 1, to, rank: card.rank };
        }
      }
    }
    return best ? move(s, best.from, best.idx, best.to) : null;
  }

  const api = {
    SUITS, RANKS, isRed, cardOf, newGame, pile, canPick, canMove, move, draw,
    autoDestination, hints, isWon, canAutoComplete, autoStep, mulberry32,
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Klondike = api;
})(typeof window !== 'undefined' ? window : globalThis);
