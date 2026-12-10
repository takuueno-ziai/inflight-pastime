// Daifugo (大富豪) for 4 players: rules, round flow, card exchange and a CPU player. Pure logic, no DOM.
// Cards: ids 0..51 as in klondike.js (suit = floor(id/13): ♠♥♦♣, rank = id%13+1), 52 = joker.
// House rules: singles and same-rank sets (pair, three, four), one joker (wild in a set, strongest single),
// 革命 (playing 4+ cards reverses the order), 8切り (8s clear the table), スペ3返し (♠3 beats a lone joker),
// 都落ち (last round's 大富豪 who fails to finish first drops straight to 大貧民). No sequences (階段).
(function (root) {
  'use strict';

  const JOKER = 52;
  const SPADE3 = 2;          // ♠3
  const DIA3 = 2 * 13 + 2;   // ♦3: leads the first round
  const TITLES = ['大富豪', '富豪', '貧民', '大貧民'];
  const POINTS = [3, 2, 1, 0];

  const rankOf = (id) => (id === JOKER ? 0 : (id % 13) + 1);
  // Strength 0 (3) .. 12 (2), joker 13.
  const str = (id) => { if (id === JOKER) return 13; const r = rankOf(id); return r >= 3 ? r - 3 : r + 10; };
  const STR8 = 5;

  const clone = (s) => JSON.parse(JSON.stringify(s));

  function shuffle(a, rng) {
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  }

  function sortHand(h, rev) {
    return h.slice().sort((a, b) => {
      if (a === JOKER || b === JOKER) return a === JOKER ? 1 : -1;
      const d = rev ? str(b) - str(a) : str(a) - str(b);
      return d || a - b;
    });
  }

  // {count, str, onlyJoker, spade3} for a legal set, else null.
  function analyze(ids) {
    if (!ids || !ids.length) return null;
    const plain = ids.filter((i) => i !== JOKER);
    if (!plain.length) return ids.length === 1 ? { count: 1, str: 13, onlyJoker: true, spade3: false } : null;
    if (ids.length - plain.length > 1) return null;
    const s0 = str(plain[0]);
    if (plain.some((i) => str(i) !== s0)) return null;
    return { count: ids.length, str: s0, onlyJoker: false, spade3: ids.length === 1 && ids[0] === SPADE3 };
  }

  function beats(play, field, rev) {
    if (!field) return true;
    if (play.count !== field.count) return false;
    if (field.onlyJoker) return play.spade3;
    if (play.onlyJoker) return true;
    return rev ? play.str < field.str : play.str > field.str;
  }

  const active = (s, p) => s.hands[p].length > 0 && !s.out.includes(p) && s.ochi !== p;

  function nextActive(s, p) {
    for (let k = 1; k <= 4; k++) { const q = (p + k) % 4; if (active(s, q)) return q; }
    return -1;
  }
  function nextTurn(s, p) {
    for (let k = 1; k <= 3; k++) { const q = (p + k) % 4; if (active(s, q) && !s.passed[q]) return q; }
    return -1;
  }
  function clearField(s, leader) {
    s.field = null;
    s.passed = [false, false, false, false];
    s.turn = leader;
  }

  // prevOrder: finishing order of the last round (players, 大富豪 first), or null for the first round.
  function newRound(rng, prevOrder) {
    const deck = shuffle([...Array(53).keys()], rng);
    const hands = [[], [], [], []];
    const first = Math.floor(rng() * 4);
    deck.forEach((c, k) => hands[(first + k) % 4].push(c));
    const s = {
      hands, field: null, lastPlayer: -1, turn: 0, passed: [false, false, false, false],
      out: [], ochi: -1, revolution: false, prevOrder: prevOrder || null, over: false, order: null,
      pendingGive: [], events: [], log: [],
    };
    if (prevOrder) {
      const [rich1, rich2, poor2, poor1] = prevOrder;
      takeStrongest(s, poor1, rich1, 2);
      takeStrongest(s, poor2, rich2, 1);
      s.pendingGive = [{ from: rich1, to: poor1, count: 2 }, { from: rich2, to: poor2, count: 1 }];
      s.turn = poor1;
    } else {
      s.turn = hands.findIndex((h) => h.includes(DIA3));
    }
    return s;
  }

  function takeStrongest(s, from, to, n) {
    const pick = s.hands[from].slice().sort((a, b) => str(b) - str(a)).slice(0, n);
    s.hands[from] = s.hands[from].filter((c) => !pick.includes(c));
    s.hands[to].push(...pick);
    s.events.push({ type: 'tribute', from, to, cards: pick });
  }

  // A rich player hands back cards they choose. Returns new state or null.
  function give(s, from, ids) {
    const k = s.pendingGive.findIndex((g) => g.from === from);
    if (k < 0) return null;
    const g = s.pendingGive[k];
    if (ids.length !== g.count || ids.some((c) => !s.hands[from].includes(c)) || new Set(ids).size !== ids.length) return null;
    const n = clone(s);
    n.hands[from] = n.hands[from].filter((c) => !ids.includes(c));
    n.hands[g.to].push(...ids);
    n.pendingGive.splice(k, 1);
    n.events = [{ type: 'give', from, to: g.to, cards: ids }];
    return n;
  }

  // The weakest cards (never the joker): what the CPU gives back.
  const weakest = (h, n) => h.filter((c) => c !== JOKER).sort((a, b) => str(a) - str(b)).slice(0, n);

  function canPlay(s, p, ids) {
    if (s.over || s.pendingGive.length || s.turn !== p) return false;
    if (new Set(ids).size !== ids.length || ids.some((c) => !s.hands[p].includes(c))) return false;
    const a = analyze(ids);
    return !!a && beats(a, s.field, s.revolution);
  }

  function finishPlayer(n, p) {
    n.out.push(p);
    n.events.push({ type: 'finish', p, place: n.out.length });
    if (n.out.length === 1 && n.prevOrder && n.prevOrder[0] !== p && active(n, n.prevOrder[0])) {
      n.ochi = n.prevOrder[0];
      n.hands[n.ochi] = [];
      n.events.push({ type: 'ochi', p: n.ochi });
    }
    const rest = [0, 1, 2, 3].filter((q) => active(n, q));
    if (rest.length <= 1) {
      n.order = [...n.out, ...rest, ...(n.ochi >= 0 ? [n.ochi] : [])];
      n.over = true;
    }
  }

  function play(s, p, ids) {
    if (!canPlay(s, p, ids)) return null;
    const a = analyze(ids);
    const n = clone(s);
    n.events = [];
    const cut = (!a.onlyJoker && a.str === STR8) || (a.spade3 && s.field && s.field.onlyJoker);
    n.hands[p] = n.hands[p].filter((c) => !ids.includes(c));
    n.field = { cards: ids.slice(), count: a.count, str: a.str, onlyJoker: a.onlyJoker, player: p };
    n.lastPlayer = p;
    n.log.push({ p, cards: ids.slice() });
    if (a.count >= 4) { n.revolution = !n.revolution; n.events.push({ type: 'revolution', on: n.revolution }); }
    if (cut) n.events.push({ type: a.spade3 ? 'spade3' : 'eight', p });
    if (!n.hands[p].length) finishPlayer(n, p);
    if (n.over) return n;
    if (cut) { clearField(n, active(n, p) ? p : nextActive(n, p)); return n; }
    const q = nextTurn(n, p);
    if (q === -1) clearField(n, active(n, p) ? p : nextActive(n, p));
    else n.turn = q;
    return n;
  }

  function pass(s, p) {
    if (s.over || s.pendingGive.length || s.turn !== p || !s.field) return null; // the leader cannot pass
    const n = clone(s);
    n.events = [];
    n.passed[p] = true;
    n.log.push({ p, pass: true });
    const q = nextTurn(n, p);
    if (q === -1 || q === n.lastPlayer) {
      const L = n.lastPlayer;
      clearField(n, active(n, L) ? L : nextActive(n, L));
      n.events.push({ type: 'clear' });
    } else {
      n.turn = q;
    }
    return n;
  }

  // ---------------------------------------------------------------- CPU

  function groupsOf(h, rev) {
    const m = new Map();
    for (const c of h) if (c !== JOKER) { const k = str(c); if (!m.has(k)) m.set(k, []); m.get(k).push(c); }
    const weak = (x) => (rev ? 12 - x : x);
    return [...m.entries()].map(([k, ids]) => ({ str: k, ids, weak: weak(k) })).sort((a, b) => a.weak - b.weak);
  }

  // Returns the cards to play, or null to pass.
  function cpuChoose(s, p) {
    const h = s.hands[p];
    const rev = s.revolution;
    const hasJ = h.includes(JOKER);
    const groups = groupsOf(h, rev);
    const whole = analyze(h);
    if (whole && beats(whole, s.field, rev)) return h.slice(); // go out now

    const oppMin = Math.min(...[0, 1, 2, 3].filter((q) => q !== p && active(s, q)).map((q) => s.hands[q].length));

    if (!s.field) {
      const quad = groups.find((g) => g.ids.length >= 4);
      if (quad && !rev) {
        const avg = groups.reduce((t, g) => t + g.str * g.ids.length, 0) / Math.max(1, h.length - (hasJ ? 1 : 0));
        if (avg < 6) return quad.ids.slice(); // weak hand: start a revolution
      }
      if (!groups.length) return [JOKER];
      // lead the weakest set; if only strong cards and the joker remain, the joker can wait
      return groups[0].ids.slice();
    }

    if (s.field.onlyJoker) return h.includes(SPADE3) ? [SPADE3] : null;
    const need = s.field.count;
    const options = [];
    for (const g of groups) {
      const a = { count: need, str: g.str, onlyJoker: false, spade3: need === 1 && g.ids[0] === SPADE3 };
      if (!beats(a, s.field, rev)) continue;
      if (g.ids.length >= need) options.push({ ids: g.ids.slice(0, need), weak: g.weak, breaks: g.ids.length > need, joker: false, eight: g.str === STR8 });
      else if (hasJ && g.ids.length === need - 1) options.push({ ids: [...g.ids, JOKER], weak: g.weak, breaks: false, joker: true, eight: g.str === STR8 });
    }
    if (need === 1 && hasJ) options.push({ ids: [JOKER], weak: 13, breaks: false, joker: true, eight: false });
    if (!options.length) return null;
    options.sort((x, y) => (x.joker - y.joker) || (x.breaks - y.breaks) || (x.weak - y.weak));
    const best = options[0];
    const left = h.length - best.ids.length;
    const precious = best.joker || best.weak >= 11; // aces and 2s (or 3s and 4s during a revolution)
    // keep the 2s / aces / joker for later unless the hand is nearly empty or someone is about to win
    if (precious && left > 3 && oppMin > 2) return null;
    return best.ids;
  }

  const api = {
    JOKER, SPADE3, DIA3, TITLES, POINTS, rankOf, str, sortHand, analyze, beats, newRound, give, weakest,
    canPlay, play, pass, cpuChoose, active,
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Daifugo = api;
})(typeof window !== 'undefined' ? window : globalThis);
