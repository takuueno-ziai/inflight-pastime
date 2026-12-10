// Reversi screen: two players on one phone, or you (black) against the CPU (white).
(window.InflightViews = window.InflightViews || []).push({
  name: 'reversi',
  create(ctx) {
    'use strict';
    const R = window.Reversi;
    const { $, store, dialog } = ctx;
    const main = $('#rv-main');
    const boardEl = $('#rv-board');
    const msg = $('#rv-msg');
    const bar = ctx.playersBar($('#rv-bar'));
    const cells = [];
    const CPU = 2;
    let s = null, mode = '2p', history = [], counted = false, fresh = false;
    let thinking = false, cpuTimer = null;

    const names = () => (mode === 'cpu' ? ['あなた', 'CPU'] : ['黒', '白']);
    const nameOf = (p) => names()[p - 1];
    const cpuTurn = () => mode === 'cpu' && !s.over && s.turn === CPU;

    function build() {
      for (let i = 0; i < 64; i++) {
        const el = document.createElement('div');
        el.className = 'rc';
        el.dataset.i = i;
        el.appendChild(document.createElement('span'));
        boardEl.appendChild(el);
        cells.push(el);
      }
    }

    function size() {
      const W = main.clientWidth, H = main.clientHeight;
      const bs = Math.max(200, Math.floor(Math.min(W, H) / 8) * 8);
      boardEl.style.setProperty('--bs', bs + 'px');
    }

    function render(animate) {
      if (ctx.current() === 'reversi') ctx.setHeader('リバーシ', mode === 'cpu' ? 'CPU 対戦' : 'ふたりで', '');
      const legal = new Set(s.over || cpuTurn() || thinking ? [] : R.legal(s.board, s.turn));
      const flipped = new Set(animate ? s.flipped : []);
      for (let i = 0; i < 64; i++) {
        const v = s.board[i];
        const cls = 'rc' + (legal.has(i) ? ' can' : '') + (i === s.last ? ' last' : '');
        if (cells[i].className !== cls) cells[i].className = cls;
        const disc = 'disc' + (v === 1 ? ' b' : v === 2 ? ' w' : '') + (flipped.has(i) ? ' flip' : '');
        cells[i].firstChild.className = disc;
      }
      const n = R.count(s.board);
      bar({ name: names()[0], score: n[1], color: '#151515' }, { name: names()[1], score: n[2], color: '#f3efe6' }, s.over ? 0 : s.turn);
      let text;
      if (s.over) {
        const w = R.winner(s);
        text = w ? `${nameOf(w)}の勝ち（${n[1]} 対 ${n[2]}）` : `引き分け（${n[1]} 対 ${n[2]}）`;
      } else if (thinking) {
        text = 'CPU が考えています…';
      } else {
        text = (s.passed ? `${nameOf(s.passed)}は置ける場所がないのでパス。` : '') + `${nameOf(s.turn)}の番です`;
      }
      msg.textContent = text;
      $('#rv-undo').disabled = thinking || history.length === 0 || s.over;
    }

    function save() {
      store.set('rv', { s, mode, history: history.slice(-80), counted });
    }

    function afterMove() {
      if (!counted && mode === 'cpu') { counted = true; ctx.recordPlayed('rv'); }
      render(true);
      save();
      if (s.over) return finish();
      if (cpuTurn()) cpuMove();
    }

    function move(i) {
      if (!s || s.over || thinking || cpuTurn()) return;
      const n = R.play(s, i);
      if (!n) return;
      history.push(s); // in CPU mode only your moves are recorded, so "待った" returns to your turn
      s = n;
      afterMove();
    }

    function cpuMove() {
      thinking = true;
      render(true);
      cpuTimer = setTimeout(() => {
        cpuTimer = null;
        const m = R.bestMove(s, 700, Math.random);
        thinking = false;
        const n = R.play(s, m);
        if (!n) { render(); return; }
        s = n;
        afterMove();
      }, 450);
    }

    function stopCpu() {
      if (cpuTimer) { clearTimeout(cpuTimer); cpuTimer = null; }
      thinking = false;
    }

    function finish() {
      const n = R.count(s.board);
      const w = R.winner(s);
      let title;
      if (mode === 'cpu') {
        if (w === 1) ctx.recordWin('rv', 0, false);
        title = w === 1 ? '🎉 あなたの勝ち！' : w === 2 ? 'CPU の勝ち' : '引き分け';
      } else {
        title = w ? `🎉 ${nameOf(w)}の勝ち！` : '引き分け';
      }
      setTimeout(() => dialog(title, `黒 ${n[1]} 対 白 ${n[2]}`, [
        { label: 'ホーム', action: () => ctx.show('home') },
        { label: 'もう一度', primary: true, action: () => start(mode) },
      ]), 700);
    }

    function undo() {
      if (!history.length || thinking || s.over) return;
      s = history.pop();
      render();
      save();
    }

    function start(m) {
      stopCpu();
      mode = m;
      s = R.newGame();
      history = [];
      counted = false;
      fresh = false;
      render();
      save();
    }

    function askNew() {
      const choose = () => dialog('新しい対局', '対戦相手を選んでください。\nCPU 戦ではあなたが黒（先手）です。', [
        { label: 'ふたりで', action: () => start('2p') },
        { label: 'CPU と', primary: true, action: () => start('cpu') },
      ]);
      if (!fresh && s && s.moves > 0 && !s.over) {
        dialog('新しい対局', '今の対局をやめて、新しく始めますか？', [{ label: 'やめる' }, { label: '始める', primary: true, action: choose }]);
      } else choose();
    }

    function init() {
      build();
      const saved = store.get('rv', null);
      if (saved && saved.s && saved.s.board && saved.s.board.length === 64) {
        s = saved.s; mode = saved.mode === 'cpu' ? 'cpu' : '2p'; history = saved.history || []; counted = !!saved.counted;
      } else {
        s = R.newGame();
        fresh = true;
      }
      boardEl.addEventListener('pointerdown', (e) => {
        const el = e.target.closest('.rc');
        if (el) move(+el.dataset.i);
      });
      $('#rv-new').onclick = askNew;
      $('#rv-undo').onclick = undo;
    }

    return {
      init,
      enter() { size(); render(); if (fresh) askNew(); else if (cpuTurn()) cpuMove(); },
      leave() { stopCpu(); save(); },
      pause() { stopCpu(); save(); },
      resume() { if (ctx.current() === 'reversi' && cpuTurn() && !cpuTimer) cpuMove(); },
      resize() { size(); },
      inProgress: () => !!s && s.moves > 0 && !s.over,
      homeLine: () => `CPU 戦 勝利 ${ctx.stats.rv.won} / ${ctx.stats.rv.played}`,
    };
  },
});
