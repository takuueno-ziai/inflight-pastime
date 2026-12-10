// UI layer: views, touch input, persistence. Rules live in klondike.js / minesweeper.js.
(function () {
  'use strict';
  const K = window.Klondike;
  const M = window.Minesweeper;
  const $ = (s) => document.querySelector(s);

  // ---------------------------------------------------------------- utils
  const store = {
    get(k, d) {
      try { const v = localStorage.getItem('inflight.' + k); return v ? JSON.parse(v) : d; } catch (e) { return d; }
    },
    set(k, v) {
      try { localStorage.setItem('inflight.' + k, JSON.stringify(v)); } catch (e) { /* private mode etc. */ }
    },
  };

  function fmt(sec) {
    sec = Math.floor(sec);
    const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = sec % 60;
    const mm = String(m).padStart(h ? 2 : 1, '0'), ss = String(s).padStart(2, '0');
    return h ? `${h}:${mm}:${ss}` : `${mm}:${ss}`;
  }

  const randomSeed = () => (Math.random() * 4294967296) >>> 0;

  function makeTimer(onTick) {
    let base = 0, startAt = null, id = null;
    const t = {
      get: () => base + (startAt ? (Date.now() - startAt) / 1000 : 0),
      running: () => startAt !== null,
      start() {
        if (startAt !== null) return;
        startAt = Date.now();
        id = setInterval(onTick, 500);
        onTick();
      },
      stop() {
        if (startAt === null) return;
        base = t.get(); startAt = null; clearInterval(id);
      },
      reset(v) { t.stop(); base = v || 0; },
    };
    return t;
  }

  const stats = store.get('stats', { k: { played: 0, won: 0, best: null }, m: { played: 0, won: 0, best: null } });
  stats.s = stats.s || { played: 0, won: 0, best: null }; // added with sudoku: older saves lack it
  stats.rv = stats.rv || { played: 0, won: 0, best: null }; // reversi vs CPU
  stats.df = stats.df || { played: 0, won: 0, best: null }; // daifugo: rounds / times as 大富豪
  stats.cm = stats.cm || { played: 0, won: 0, best: null }; // cosmo drop: games played
  function recordWin(key, sec, bestAllowed) {
    const st = stats[key];
    st.won++;
    const isBest = bestAllowed !== false && (st.best === null || sec < st.best);
    if (isBest) st.best = Math.floor(sec);
    store.set('stats', stats);
    return isBest;
  }
  function recordPlayed(key) { stats[key].played++; store.set('stats', stats); }

  // ---------------------------------------------------------------- dialog
  function dialog(title, body, buttons) {
    $('#dlg-title').textContent = title;
    $('#dlg-body').textContent = body;
    const box = $('#dlg-buttons');
    box.innerHTML = '';
    for (const b of buttons) {
      const el = document.createElement('button');
      el.textContent = b.label;
      if (b.primary) el.className = 'primary';
      el.onclick = () => { $('#overlay').hidden = true; if (b.action) b.action(); };
      box.appendChild(el);
    }
    $('#overlay').hidden = false;
  }
  const confirmNew = (inProgress, start) => {
    if (!inProgress) return start();
    dialog('新しいゲーム', '今のゲームは負けとして記録されます。\n新しく始めますか？', [
      { label: 'やめる' },
      { label: '始める', primary: true, action: start },
    ]);
  };

  // ---------------------------------------------------------------- views
  let view = 'home';
  const views = {};
  function show(v) {
    if (views[view] && views[view].leave) views[view].leave();
    view = v;
    document.body.dataset.view = v;
    if (views[v] && views[v].enter) views[v].enter();
    store.set('view', v);
  }
  function setHeader(title, a, b) {
    $('#title').textContent = title;
    $('#stat-a').textContent = a || '';
    $('#stat-b').textContent = b || '';
  }

  // ================================================================ Klondike
  const Kui = (() => {
    const board = $('#k-board');
    const cardEls = [];
    const slots = {};
    const locOf = new Map(); // card id -> {loc, idx}
    const posOf = new Map(); // card id -> {x, y}
    let g, history = [], finished = false, counted = false, L = null;
    let drag = null, autoTimer = null, hintIdx = 0;
    const timer = makeTimer(header);

    function header() {
      if (view !== 'klondike') return;
      setHeader('ソリティア', '⏱ ' + fmt(timer.get()), '手数 ' + (g ? g.moves : 0));
    }

    function build() {
      const mk = (name, cls, label) => {
        const el = document.createElement('div');
        el.className = 'slot ' + cls;
        el.dataset.slot = name;
        el.textContent = label || '';
        board.appendChild(el);
        slots[name] = el;
      };
      mk('stock', 'stock', '');
      mk('waste', 'waste', '');
      for (let i = 0; i < 4; i++) mk('f' + i, 'foundation', 'A');
      for (let i = 0; i < 7; i++) mk('t' + i, 'tableau', 'K');
      for (let id = 0; id < 52; id++) {
        const c = K.cardOf(id);
        const el = document.createElement('div');
        el.className = 'card' + (K.isRed(c) ? ' red' : '');
        el.dataset.id = id;
        const suit = K.SUITS[c.suit];
        el.innerHTML =
          `<div class="face"><span class="r">${K.RANKS[c.rank]}</span><span class="s">${suit}</span>` +
          `<span class="big">${suit}</span></div><div class="back"></div>`;
        board.appendChild(el);
        cardEls.push(el);
      }
    }

    function layout() {
      const W = board.clientWidth, H = board.clientHeight;
      const pad = 5, gap = 4;
      const cw = Math.floor((W - pad * 2 - gap * 6) / 7);
      const ch = Math.round(cw * 1.42);
      const colX = (i) => pad + i * (cw + gap);
      const topY = 8;
      const tabY = topY + ch + 14;
      return { W, H, pad, gap, cw, ch, colX, topY, tabY, fs: Math.round(cw * 0.36) };
    }

    function place(id, x, y, up, z, loc, idx) {
      const el = cardEls[id];
      el.classList.toggle('up', up);
      el.style.transform = `translate(${x}px, ${y}px)`;
      el.style.zIndex = z;
      locOf.set(id, { loc, idx });
      posOf.set(id, { x, y });
    }

    function render(instant) {
      if (instant) board.classList.add('instant');
      L = layout();
      board.style.setProperty('--cw', L.cw + 'px');
      board.style.setProperty('--ch', L.ch + 'px');
      board.style.setProperty('--fs', L.fs + 'px');
      const setSlot = (name, x, y) => { slots[name].style.transform = `translate(${x}px, ${y}px)`; };

      // top row: foundations (cols 0-3), waste (col 4-5), stock (col 6, right thumb side)
      const stockX = L.colX(6), wasteX = L.colX(4);
      setSlot('stock', stockX, L.topY);
      slots.stock.textContent = g.stock.length === 0 && g.waste.length ? '↻' : '';
      setSlot('waste', wasteX, L.topY);
      g.stock.forEach((c, k) => place(c.id, stockX, L.topY, false, 1 + k, { type: 'stock' }, k));

      const fan = Math.round(L.cw * 0.4);
      const wl = g.waste.length;
      g.waste.forEach((c, k) => {
        const vis = Math.max(0, k - (wl - 3)); // 0..2 for the last three cards
        place(c.id, wasteX + vis * fan, L.topY, true, 100 + k, { type: 'waste' }, k);
      });

      for (let i = 0; i < 4; i++) {
        setSlot('f' + i, L.colX(i), L.topY);
        g.foundations[i].forEach((c, k) => place(c.id, L.colX(i), L.topY, true, 200 + k, { type: 'foundation', i }, k));
      }

      const maxH = L.H - L.tabY - 6;
      for (let i = 0; i < 7; i++) {
        const col = g.tableau[i];
        setSlot('t' + i, L.colX(i), L.tabY);
        const nDown = col.filter((c) => !c.up).length;
        const nUp = col.length - nDown;
        let down = Math.round(L.ch * 0.13);
        let up = Math.round(L.ch * 0.31);
        if (nUp > 1) {
          const need = L.ch + nDown * down + (nUp - 1) * up;
          if (need > maxH) up = Math.max(Math.round(L.ch * 0.16), Math.floor((maxH - L.ch - nDown * down) / (nUp - 1)));
          const need2 = L.ch + nDown * down + (nUp - 1) * up;
          if (need2 > maxH && nDown) down = Math.max(3, Math.floor((maxH - L.ch - (nUp - 1) * up) / nDown));
        }
        let y = L.tabY;
        col.forEach((c, k) => {
          place(c.id, L.colX(i), y, c.up, 300 + k, { type: 'tableau', i }, k);
          y += c.up ? up : down;
        });
      }

      const autoBtn = $('#k-auto');
      const canAuto = !finished && K.canAutoComplete(g);
      autoBtn.disabled = !canAuto;
      autoBtn.classList.toggle('ready', canAuto);
      $('#k-undo').disabled = finished || history.length === 0;
      header();
      if (instant) { void board.offsetWidth; board.classList.remove('instant'); }
    }

    function save() {
      store.set('k', { g, history: history.slice(-150), elapsed: timer.get(), finished, counted });
    }

    function newGame() {
      stopAuto();
      g = K.newGame(randomSeed(), 3);
      history = [];
      finished = false;
      counted = false;
      timer.reset(0);
      clearHint();
      render(true);
      save();
    }

    function commit(n) {
      history.push(g);
      if (history.length > 300) history.shift();
      g = n;
      hintIdx = 0;
      clearHint();
      if (!counted) { counted = true; recordPlayed('k'); }
      if (!finished && view === 'klondike') timer.start();
      render();
      if (K.isWon(g)) win();
      save();
    }

    function win() {
      finished = true;
      stopAuto();
      timer.stop();
      const sec = timer.get();
      const best = recordWin('k', sec);
      render();
      setTimeout(() => dialog('🎉 クリア！',
        `タイム ${fmt(sec)}　手数 ${g.moves}` + (best ? '\nベスト記録更新！' : `\nベスト ${fmt(stats.k.best)}`),
        [{ label: 'ホーム', action: () => show('home') }, { label: 'もう一度', primary: true, action: newGame }]), 500);
    }

    function tryMove(from, idx, to) {
      const n = K.move(g, from, idx, to);
      if (!n) return false;
      commit(n);
      return true;
    }

    function doDraw() {
      const n = K.draw(g);
      if (n) commit(n);
    }

    function undo() {
      if (finished || !history.length) return;
      stopAuto();
      g = history.pop();
      clearHint();
      render();
      save();
    }

    function stopAuto() { if (autoTimer) { clearInterval(autoTimer); autoTimer = null; } }
    function autoComplete() {
      if (!K.canAutoComplete(g) || autoTimer) return;
      autoTimer = setInterval(() => {
        const n = K.autoStep(g);
        if (!n) return stopAuto();
        commit(n);
      }, 110);
    }

    function clearHint() {
      board.querySelectorAll('.hint').forEach((el) => el.classList.remove('hint'));
    }
    function hint() {
      if (finished) return;
      clearHint();
      const hs = K.hints(g);
      if (!hs.length) {
        dialog('ヒント', '動かせる手が見つかりません。\n戻すか、新しいゲームを始めましょう。', [{ label: 'OK', primary: true }]);
        return;
      }
      const h = hs[hintIdx % hs.length];
      hintIdx++;
      if (h.draw) {
        const top = g.stock[g.stock.length - 1];
        (top ? cardEls[top.id] : slots.stock).classList.add('hint');
      } else {
        K.pile(g, h.from).slice(h.idx).forEach((c) => cardEls[c.id].classList.add('hint'));
        const dest = K.pile(g, h.to);
        if (dest.length) cardEls[dest[dest.length - 1].id].classList.add('hint');
        else slots[(h.to.type === 'foundation' ? 'f' : 't') + h.to.i].classList.add('hint');
      }
      setTimeout(clearHint, 1600);
    }

    function shake(ids) {
      for (const id of ids) {
        const el = cardEls[id];
        el.classList.remove('shake');
        void el.offsetWidth;
        el.classList.add('shake');
      }
    }

    // ----- input: tap = auto move, drag = manual move
    function onDown(e) {
      if (finished || autoTimer || drag || !$('#overlay').hidden) return;
      // A tap inside the stock area always draws, even while drawn cards are still flying over it.
      const sr = slots.stock.getBoundingClientRect();
      if (e.clientX >= sr.left && e.clientX <= sr.right && e.clientY >= sr.top && e.clientY <= sr.bottom) return doDraw();
      const cardEl = e.target.closest('.card');
      const slotEl = e.target.closest('.slot');
      if (cardEl) {
        const id = +cardEl.dataset.id;
        const { loc, idx } = locOf.get(id);
        if (loc.type === 'stock') return doDraw();
        if (!K.canPick(g, loc, idx)) return;
        const ids = K.pile(g, loc).slice(idx).map((c) => c.id);
        drag = { loc, idx, ids, x0: e.clientX, y0: e.clientY, moved: false, pid: e.pointerId, dx: 0, dy: 0 };
        try { board.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
      } else if (slotEl && slotEl.dataset.slot === 'stock') {
        doDraw();
      }
    }

    function onMove(e) {
      if (!drag || e.pointerId !== drag.pid) return;
      const dx = e.clientX - drag.x0, dy = e.clientY - drag.y0;
      if (!drag.moved && Math.hypot(dx, dy) < 7) return;
      if (!drag.moved) {
        drag.moved = true;
        drag.ids.forEach((id, k) => {
          cardEls[id].classList.add('dragging');
          cardEls[id].style.zIndex = 1000 + k;
        });
      }
      drag.dx = dx; drag.dy = dy;
      for (const id of drag.ids) {
        const p = posOf.get(id);
        cardEls[id].style.transform = `translate(${p.x + dx}px, ${p.y + dy}px)`;
      }
    }

    function dropTargets(d) {
      const p = posOf.get(d.ids[0]);
      const cx = p.x + d.dx + L.cw / 2;
      const cy = p.y + d.dy + L.ch / 2;
      const inTop = cy < L.tabY - L.gap;
      const out = [];
      for (let i = 0; i < 7; i++) {
        const dist = Math.abs(cx - (L.colX(i) + L.cw / 2));
        if (dist > L.cw * 0.95) continue;
        if (inTop) { if (i < 4) out.push({ to: { type: 'foundation', i }, dist }); }
        else out.push({ to: { type: 'tableau', i }, dist });
      }
      return out.sort((a, b) => a.dist - b.dist).map((t) => t.to);
    }

    function onUp(e) {
      if (!drag || e.pointerId !== drag.pid) return;
      const d = drag;
      drag = null;
      d.ids.forEach((id) => cardEls[id].classList.remove('dragging'));
      if (d.moved) {
        for (const to of dropTargets(d)) if (tryMove(d.loc, d.idx, to)) return;
        render(); // snap back
      } else {
        const to = K.autoDestination(g, d.loc, d.idx);
        if (!(to && tryMove(d.loc, d.idx, to))) shake(d.ids);
      }
    }

    function onCancel() {
      if (!drag) return;
      drag.ids.forEach((id) => cardEls[id].classList.remove('dragging'));
      drag = null;
      render();
    }

    function init() {
      build();
      const saved = store.get('k', null);
      if (saved && saved.g) {
        g = saved.g; history = saved.history || []; finished = !!saved.finished; counted = !!saved.counted;
        timer.reset(saved.elapsed || 0);
      } else {
        g = K.newGame(randomSeed(), 3);
      }
      board.addEventListener('pointerdown', onDown);
      board.addEventListener('pointermove', onMove);
      board.addEventListener('pointerup', onUp);
      board.addEventListener('pointercancel', onCancel);
      $('#k-new').onclick = () => confirmNew(counted && !finished, newGame);
      $('#k-undo').onclick = undo;
      $('#k-hint').onclick = hint;
      $('#k-auto').onclick = autoComplete;
    }

    return {
      init,
      enter() { render(true); if (counted && !finished) timer.start(); header(); },
      leave() { stopAuto(); onCancel(); timer.stop(); save(); },
      pause() { timer.stop(); save(); },
      resume() { if (counted && !finished) timer.start(); },
      resize() { render(true); },
      inProgress: () => counted && !finished,
    };
  })();

  // ================================================================ Minesweeper
  const Mui = (() => {
    const ROWS = 30, COLS = 16, MINES = 99; // expert (30x16 rotated to portrait)
    const scroll = $('#m-scroll');
    const grid = $('#m-grid');
    const cellEls = [];
    const cache = [];
    let s, mode = 'dig', zoomed = false, counted = false, press = null;
    const timer = makeTimer(header);

    function header() {
      if (view !== 'mines') return;
      setHeader('マインスイーパー', '💣 ' + (s ? s.mines - s.flags : MINES), '⏱ ' + fmt(timer.get()));
    }

    function build() {
      grid.style.setProperty('--cols', COLS);
      const frag = document.createDocumentFragment();
      for (let i = 0; i < ROWS * COLS; i++) {
        const el = document.createElement('div');
        el.className = 'c';
        el.dataset.i = i;
        frag.appendChild(el);
        cellEls.push(el);
        cache.push('');
      }
      grid.appendChild(frag);
    }

    function size() {
      const W = scroll.clientWidth - 8, H = scroll.clientHeight - 8;
      const fit = Math.max(10, Math.floor(Math.min((W - COLS - 1) / COLS, (H - ROWS - 1) / ROWS)));
      const cs = zoomed ? Math.max(38, Math.round(fit * 1.6)) : fit;
      grid.style.setProperty('--cs', cs + 'px');
      scroll.classList.toggle('zoomed', zoomed);
      $('#m-zoom').innerHTML = zoomed ? '<span>🔍</span>全体' : '<span>🔍</span>拡大';
    }

    function render() {
      const over = s.status === 'lost';
      for (let i = 0; i < s.cells.length; i++) {
        const c = s.cells[i];
        let cls = 'c', txt = '';
        if (c.open && !c.mine) {
          cls += ' o n' + c.adj;
          if (c.adj) txt = String(c.adj);
        } else if (c.exploded) {
          cls += ' o x m'; txt = '💥';
        } else if (c.flag) {
          if (over && !c.mine) { cls += ' wrong f'; txt = '✕'; } else { cls += ' f'; txt = '🚩'; }
        } else if (over && c.mine) {
          cls += ' o m'; txt = '💣';
        }
        const key = cls + '|' + txt;
        if (cache[i] !== key) {
          cache[i] = key;
          cellEls[i].className = cls;
          cellEls[i].textContent = txt;
        }
      }
      header();
    }

    function setMode(m) {
      mode = m;
      const btn = $('#m-mode');
      btn.dataset.mode = m;
      $('#m-mode-icon').textContent = m === 'dig' ? '⛏' : '🚩';
      $('#m-mode-label').textContent = m === 'dig' ? '掘る' : '旗';
      store.set('mmode', m);
    }

    function save() {
      store.set('m', { s, elapsed: timer.get(), counted });
    }

    function newGame() {
      s = M.create(ROWS, COLS, MINES);
      counted = false;
      timer.reset(0);
      render();
      save();
    }

    function after(changed) {
      if (!changed) return;
      if (s.status !== 'ready' && !counted) { counted = true; recordPlayed('m'); }
      if (s.status === 'playing') timer.start();
      render();
      if (s.status === 'won' || s.status === 'lost') {
        timer.stop();
        const sec = timer.get();
        const won = s.status === 'won';
        const best = won && recordWin('m', sec);
        render();
        setTimeout(() => dialog(won ? '🎉 クリア！' : '💥 ドカン…',
          won ? `タイム ${fmt(sec)}` + (best ? '\nベスト記録更新！' : `\nベスト ${fmt(stats.m.best)}`)
              : `残り ${s.cells.length - s.mines - s.opened} マスでした。`,
          [{ label: won ? 'ホーム' : '盤面を見る', action: won ? () => show('home') : null },
           { label: 'もう一度', primary: true, action: newGame }]), won ? 400 : 700);
      }
      save();
    }

    function primary(i) {
      const c = s.cells[i];
      if (c.open) return after(M.chord(s, i));
      if (mode === 'dig') after(M.reveal(s, i));
      else after(M.toggleFlag(s, i));
    }
    function secondary(i) {
      const c = s.cells[i];
      if (c.open) return after(M.chord(s, i));
      if (mode === 'dig') after(M.toggleFlag(s, i));
      else after(M.reveal(s, i));
    }

    // ----- input: tap = mode action, long-press = the other action
    const LONG_MS = 330;
    function cancelPress() {
      if (!press) return;
      clearTimeout(press.t);
      press.el.classList.remove('pressed');
      press = null;
    }
    function onDown(e) {
      const el = e.target.closest('.c');
      if (!el || press || s.status === 'won' || s.status === 'lost') return;
      const i = +el.dataset.i;
      press = { i, el, x: e.clientX, y: e.clientY, pid: e.pointerId, fired: false };
      if (!s.cells[i].open) el.classList.add('pressed');
      press.t = setTimeout(() => {
        if (!press) return;
        press.fired = true;
        el.classList.remove('pressed');
        secondary(i);
      }, LONG_MS);
    }
    function onMove(e) {
      if (press && e.pointerId === press.pid && Math.hypot(e.clientX - press.x, e.clientY - press.y) > 10) cancelPress();
    }
    function onUp(e) {
      if (!press || e.pointerId !== press.pid) return;
      const p = press;
      clearTimeout(p.t);
      p.el.classList.remove('pressed');
      press = null;
      if (!p.fired) primary(p.i);
    }

    function init() {
      build();
      const saved = store.get('m', null);
      if (saved && saved.s && saved.s.cells && saved.s.cells.length === ROWS * COLS) {
        s = saved.s; counted = !!saved.counted; timer.reset(saved.elapsed || 0);
      } else {
        s = M.create(ROWS, COLS, MINES);
      }
      setMode(store.get('mmode', 'dig'));
      grid.addEventListener('pointerdown', onDown);
      grid.addEventListener('pointermove', onMove);
      grid.addEventListener('pointerup', onUp);
      grid.addEventListener('pointercancel', cancelPress);
      grid.addEventListener('contextmenu', (e) => e.preventDefault());
      $('#m-new').onclick = () => confirmNew(s.status === 'playing', newGame);
      $('#m-mode').onclick = () => setMode(mode === 'dig' ? 'flag' : 'dig');
      $('#m-zoom').onclick = () => {
        zoomed = !zoomed;
        size();
        if (zoomed) {
          scroll.scrollLeft = (scroll.scrollWidth - scroll.clientWidth) / 2;
          scroll.scrollTop = (scroll.scrollHeight - scroll.clientHeight) / 2;
        }
      };
    }

    const playing = () => s.status === 'playing';
    return {
      init,
      enter() { size(); render(); if (playing()) timer.start(); },
      leave() { cancelPress(); timer.stop(); save(); },
      pause() { timer.stop(); save(); },
      resume() { if (playing()) timer.start(); },
      resize() { size(); },
      inProgress: playing,
    };
  })();

  // ================================================================ Sudoku
  const Sui = (() => {
    const S = window.Sudoku;
    const wrap = $('#s-wrap');
    const board = $('#s-board');
    const pad = $('#s-pad');
    const cells = new Array(81);
    const padBtns = [];
    // g: {puzzle, solution, values, notes, level, wrong}
    let g = null, history = [], sel = -1, memo = false, finished = false, counted = false, hints = 0;
    let generating = false;
    const timer = makeTimer(header);

    function header() {
      if (view !== 'sudoku') return;
      setHeader('数独', '⏱ ' + fmt(timer.get()), 'ヒント ' + hints);
    }

    function build() {
      for (let b = 0; b < 9; b++) {
        const box = document.createElement('div');
        box.className = 'box';
        for (let k = 0; k < 9; k++) {
          const i = (Math.floor(b / 3) * 3 + Math.floor(k / 3)) * 9 + (b % 3) * 3 + (k % 3);
          const el = document.createElement('div');
          el.className = 'sc';
          el.dataset.i = i;
          const v = document.createElement('span');
          v.className = 'v';
          const notes = document.createElement('div');
          notes.className = 'notes';
          const ns = [];
          for (let d = 1; d <= 9; d++) {
            const n = document.createElement('span');
            n.textContent = d;
            notes.appendChild(n);
            ns.push(n);
          }
          el.append(v, notes);
          box.appendChild(el);
          cells[i] = { el, v, ns };
        }
        board.appendChild(box);
      }
      for (let d = 1; d <= 9; d++) {
        const btn = document.createElement('button');
        btn.className = 'pd';
        btn.innerHTML = `<b>${d}</b><small></small>`;
        btn.onclick = () => input(d);
        pad.appendChild(btn);
        padBtns[d] = btn;
      }
    }

    function size() {
      const W = wrap.clientWidth - 16, H = wrap.clientHeight - 16 - 62 - 16;
      const bs = Math.max(180, Math.floor(Math.min(W, H) / 9) * 9);
      wrap.style.setProperty('--bs', bs + 'px');
      wrap.style.setProperty('--sc', bs / 9 + 'px');
    }

    function render() {
      header();
      if (!g) return;
      const conf = S.conflicts(g.values);
      const selVal = sel >= 0 ? g.values[sel] : 0;
      const peers = new Set(sel >= 0 ? S.PEERS[sel] : []);
      const wrong = new Set(g.wrong || []);
      const placed = new Array(10).fill(0);
      for (let i = 0; i < 81; i++) {
        const c = cells[i], v = g.values[i], given = g.puzzle[i] !== 0;
        if (v) placed[v]++;
        let cls = 'sc' + (given ? ' given' : v ? ' user' : '');
        if (i === sel) cls += ' sel';
        else if (selVal && v === selVal) cls += ' same';
        else if (peers.has(i)) cls += ' peer';
        if (!given && conf.has(i)) cls += ' bad';
        if (wrong.has(i)) cls += ' wrong';
        if (c.el.className !== cls) c.el.className = cls;
        const txt = v ? String(v) : '';
        if (c.v.textContent !== txt) c.v.textContent = txt;
        for (let d = 1; d <= 9; d++) {
          const on = !v && (g.notes[i] & S.bit(d));
          const ncls = on ? (selVal === d ? 'on hl' : 'on') : '';
          if (c.ns[d - 1].className !== ncls) c.ns[d - 1].className = ncls;
        }
      }
      for (let d = 1; d <= 9; d++) {
        const left = 9 - placed[d];
        padBtns[d].classList.toggle('done', left <= 0);
        padBtns[d].querySelector('small').textContent = left > 0 ? left : '';
      }
      pad.classList.toggle('memo', memo);
      $('#s-memo').classList.toggle('on', memo);
      $('#s-memo').setAttribute('aria-pressed', String(memo));
      $('#s-undo').disabled = finished || history.length === 0;
    }

    function save() {
      store.set('su', { g, history: history.slice(-200), elapsed: timer.get(), finished, counted, hints, memo });
    }

    function snapshot() {
      history.push({ values: g.values.slice(), notes: g.notes.slice() });
      if (history.length > 500) history.shift();
    }

    function afterChange() {
      g.wrong = null;
      if (!counted) { counted = true; recordPlayed('s'); }
      if (!finished && view === 'sudoku') timer.start();
      if (g.values.every((v, i) => v === g.solution[i])) win();
      render();
      save();
    }

    function input(d) {
      if (!g || finished || sel < 0 || g.puzzle[sel]) return;
      if (memo) {
        if (g.values[sel]) return;
        snapshot();
        g.notes[sel] ^= S.bit(d);
      } else {
        snapshot();
        if (g.values[sel] === d) {
          g.values[sel] = 0;
        } else {
          g.values[sel] = d;
          g.notes[sel] = 0;
          for (const p of S.PEERS[sel]) g.notes[p] &= ~S.bit(d); // auto-clear notes around
        }
      }
      afterChange();
    }

    function erase() {
      if (!g || finished || sel < 0 || g.puzzle[sel]) return;
      if (!g.values[sel] && !g.notes[sel]) return;
      snapshot();
      g.values[sel] = 0;
      g.notes[sel] = 0;
      afterChange();
    }

    function undo() {
      if (!g || finished || !history.length) return;
      const h = history.pop();
      g.values = h.values;
      g.notes = h.notes;
      g.wrong = null;
      render();
      save();
    }

    // Hint: first point out wrong numbers; otherwise fill one cell (the selected one, or the most constrained).
    function hint() {
      if (!g || finished) return;
      const wrong = [];
      for (let i = 0; i < 81; i++) if (g.values[i] && g.values[i] !== g.solution[i]) wrong.push(i);
      hints++;
      if (wrong.length) {
        g.wrong = wrong;
        render();
        save();
        dialog('ヒント', `間違っている数字が ${wrong.length} 個あります（赤枠のマス）。`, [{ label: 'OK', primary: true }]);
        return;
      }
      let target = sel >= 0 && !g.values[sel] ? sel : -1;
      if (target < 0) {
        let bestN = 10;
        for (let i = 0; i < 81; i++) {
          if (g.values[i]) continue;
          let m = S.ALL;
          for (const p of S.PEERS[i]) if (g.values[p]) m &= ~S.bit(g.values[p]);
          const n = S.pop(m);
          if (n < bestN) { bestN = n; target = i; }
        }
      }
      if (target < 0) return;
      snapshot();
      const d = g.solution[target];
      g.values[target] = d;
      g.notes[target] = 0;
      for (const p of S.PEERS[target]) g.notes[p] &= ~S.bit(d);
      sel = target;
      afterChange();
    }

    function win() {
      finished = true;
      sel = -1;
      timer.stop();
      const sec = timer.get();
      const best = recordWin('s', sec, hints === 0);
      const note = hints ? `\nヒント ${hints} 回（ベスト記録の対象外）` : best ? '\nベスト記録更新！' : `\nベスト ${fmt(stats.s.best)}`;
      setTimeout(() => dialog('🎉 クリア！', `タイム ${fmt(sec)}` + note,
        [{ label: 'ホーム', action: () => show('home') }, { label: 'もう一度', primary: true, action: newGame }]), 400);
    }

    // Generates in small slices so the screen never freezes; shows a notice only if it takes a while.
    function newGame() {
      if (generating) return;
      generating = true;
      const it = S.generateSteps(Math.random, { minLevel: 3 });
      const t0 = performance.now();
      let shown = false;
      const tick = () => {
        const s = performance.now();
        let r;
        do { r = it.next(); } while (!r.done && performance.now() - s < 25);
        if (!r.done) {
          if (!shown && performance.now() - t0 > 200) {
            shown = true;
            dialog('問題を作成中…', '上級の解き方が必要な難問を探しています。', []);
          }
          setTimeout(tick, 0);
          return;
        }
        if (!r.value) { generating = false; return newGame(); } // nothing usable: try again
        if (shown) $('#overlay').hidden = true;
        const p = r.value;
        g = { puzzle: p.puzzle, solution: p.solution, values: p.puzzle.slice(), notes: new Array(81).fill(0), level: p.level, wrong: null };
        history = [];
        sel = -1;
        finished = false;
        counted = false;
        hints = 0;
        timer.reset(0);
        generating = false;
        render();
        save();
      };
      tick();
    }

    function init() {
      build();
      const saved = store.get('su', null);
      if (saved && saved.g && saved.g.values && saved.g.values.length === 81) {
        g = saved.g;
        history = saved.history || [];
        finished = !!saved.finished;
        counted = !!saved.counted;
        hints = saved.hints || 0;
        memo = !!saved.memo;
        timer.reset(saved.elapsed || 0);
      }
      board.addEventListener('pointerdown', (e) => {
        const el = e.target.closest('.sc');
        if (!el || !g || finished) return;
        const i = +el.dataset.i;
        sel = sel === i ? -1 : i;
        render();
      });
      $('#s-new').onclick = () => confirmNew(counted && !finished, newGame);
      $('#s-undo').onclick = undo;
      $('#s-erase').onclick = erase;
      $('#s-hint').onclick = hint;
      $('#s-memo').onclick = () => { memo = !memo; render(); save(); };
    }

    const playing = () => !!g && counted && !finished;
    return {
      init,
      enter() { size(); if (!g) newGame(); render(); if (playing()) timer.start(); },
      leave() { timer.stop(); if (g) save(); },
      pause() { timer.stop(); if (g) save(); },
      resume() { if (playing()) timer.start(); },
      resize() { size(); },
      inProgress: playing,
    };
  })();

  // ================================================================ screens in js/ui-*.js
  // Two-player style "players bar": two pills with a colour swatch, name and score; the active one is lit.
  function playersBar(el) {
    el.innerHTML = '<div class="pl"><i></i><span class="nm"></span><b></b></div><div class="pl"><i></i><span class="nm"></span><b></b></div>';
    const pills = [...el.children];
    return (p1, p2, turn) => {
      [p1, p2].forEach((p, k) => {
        const pill = pills[k];
        pill.classList.toggle('on', turn === k + 1);
        pill.querySelector('i').style.background = p.color;
        pill.querySelector('.nm').textContent = p.name;
        pill.querySelector('b').textContent = p.score === '' || p.score === undefined ? '' : String(p.score);
      });
    };
  }
  const ctx = { $, store, fmt, dialog, setHeader, recordWin, recordPlayed, stats, playersBar, show: (v) => show(v), current: () => view };
  const extraViews = (window.InflightViews || []).map((def) => {
    views[def.name] = def.create(ctx);
    return def.name;
  });

  // ================================================================ home
  function homeEnter() {
    setHeader('機内ひまつぶし');
    const line = (st) => `勝利 ${st.won} / ${st.played}` + (st.best !== null ? `　ベスト ${fmt(st.best)}` : '');
    $('#home-k-stats').textContent = line(stats.k);
    $('#home-m-stats').textContent = line(stats.m);
    $('#home-k-badge').hidden = !Kui.inProgress();
    $('#home-m-badge').hidden = !Mui.inProgress();
    $('#home-s-stats').textContent = line(stats.s);
    $('#home-s-badge').hidden = !Sui.inProgress();
    for (const name of extraViews) {
      const v = views[name];
      const st = $('#home-' + name + '-stats');
      if (st) st.textContent = v.homeLine ? v.homeLine() : '';
      const badge = $('#home-' + name + '-badge');
      if (badge) badge.hidden = !v.inProgress();
    }
  }

  views.home = { enter: homeEnter };
  views.klondike = Kui;
  views.mines = Mui;
  views.sudoku = Sui;

  Kui.init();
  Mui.init();
  Sui.init();
  for (const name of extraViews) {
    views[name].init();
    const go = $('#go-' + name);
    if (go) go.onclick = () => show(name);
  }
  $('#btn-back').onclick = () => show('home');
  $('#go-klondike').onclick = () => show('klondike');
  $('#go-mines').onclick = () => show('mines');
  $('#go-sudoku').onclick = () => show('sudoku');

  document.addEventListener('visibilitychange', () => {
    const v = views[view];
    if (document.hidden) { if (v.pause) v.pause(); } else if (v.resume) v.resume();
  });
  window.addEventListener('pagehide', () => { const v = views[view]; if (v.pause) v.pause(); });
  let rt = null;
  window.addEventListener('resize', () => {
    clearTimeout(rt);
    rt = setTimeout(() => { const v = views[view]; if (v.resize) v.resize(); }, 80);
  });
  // block iOS pinch / double-tap zoom gestures (Safari ignores user-scalable=no)
  document.addEventListener('gesturestart', (e) => e.preventDefault());
  document.addEventListener('dblclick', (e) => e.preventDefault());

  const q = new URLSearchParams(location.search).get('view'); // e.g. ?view=mines (screenshots)
  const last = q || store.get('view', 'home');
  show(views[last] ? last : 'home');

  // offline support (service worker needs https or localhost)
  // When a new version takes over (sw.js VERSION bumped), offer a reload; the game state is saved first.
  if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) {
    const hadController = !!navigator.serviceWorker.controller; // false on the very first install
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (hadController) $('#update').hidden = false;
    });
    $('#update-reload').onclick = () => {
      const v = views[view];
      if (v.pause) v.pause();
      location.reload();
    };
    $('#update-later').onclick = () => { $('#update').hidden = true; };
    navigator.serviceWorker.register('sw.js').then((reg) => {
      // A home-screen app resumed from the background does not navigate, so check on every return.
      document.addEventListener('visibilitychange', () => {
        if (!document.hidden && navigator.onLine) reg.update().catch(() => {});
      });
    }).catch(() => {});
  }
})();
