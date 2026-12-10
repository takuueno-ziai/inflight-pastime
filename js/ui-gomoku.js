// Gomoku screen: two players on one phone. First tap places a ghost stone, second tap confirms.
(window.InflightViews = window.InflightViews || []).push({
  name: 'gomoku',
  create(ctx) {
    'use strict';
    const G = window.Gomoku;
    const N = G.N;
    const { $, store, dialog } = ctx;
    const main = $('#gm-main');
    const svg = $('#gm-board');
    const msg = $('#gm-msg');
    const bar = ctx.playersBar($('#gm-bar'));
    const VB = { min: -0.6, size: N + 0.2 };
    let s = null, history = [], ghost = -1, stonesG = null;

    function build() {
      svg.setAttribute('viewBox', `${VB.min} ${VB.min} ${VB.size} ${VB.size}`);
      let grid = '';
      for (let k = 0; k < N; k++) {
        grid += `<line x1="0" y1="${k}" x2="${N - 1}" y2="${k}"/><line x1="${k}" y1="0" x2="${k}" y2="${N - 1}"/>`;
      }
      const stars = [[3, 3], [3, 11], [11, 3], [11, 11], [7, 7]]
        .map(([x, y]) => `<circle class="star" cx="${x}" cy="${y}" r="0.13"/>`).join('');
      svg.innerHTML = `<rect class="wood" x="${VB.min}" y="${VB.min}" width="${VB.size}" height="${VB.size}" rx="0.25"/>` +
        `<g class="grid">${grid}</g>${stars}<g class="stones"></g>`;
      stonesG = svg.querySelector('.stones');
    }

    function size() {
      const bs = Math.max(200, Math.floor(Math.min(main.clientWidth, main.clientHeight)));
      svg.style.width = bs + 'px';
      svg.style.height = bs + 'px';
    }

    const xy = (i) => [i % N, Math.floor(i / N)];
    const stoneSvg = (i, p, cls) => {
      const [x, y] = xy(i);
      return `<circle class="st ${p === 1 ? 'b' : 'w'} ${cls || ''}" cx="${x}" cy="${y}" r="0.45"/>`;
    };

    function render() {
      if (ctx.current() === 'gomoku') ctx.setHeader('五目並べ', '手数 ' + s.moves.length, '');
      const win = new Set(s.line || []);
      let out = '';
      for (let i = 0; i < N * N; i++) if (s.board[i]) out += stoneSvg(i, s.board[i], win.has(i) ? 'win' : '');
      const last = s.moves[s.moves.length - 1];
      if (last !== undefined && !s.over) {
        const [x, y] = xy(last);
        out += `<circle class="lastmark" cx="${x}" cy="${y}" r="0.12"/>`;
      }
      if (ghost >= 0 && !s.over) out += stoneSvg(ghost, s.turn, 'ghost');
      stonesG.innerHTML = out;
      bar({ name: '黒（先手）', score: '', color: '#151515' }, { name: '白', score: '', color: '#f3efe6' }, s.over ? 0 : s.turn);
      const who = s.turn === 1 ? '黒' : '白';
      msg.textContent = s.over
        ? (s.winner ? `${s.winner === 1 ? '黒' : '白'}の勝ち（5 つ並びました）` : '引き分け（盤が埋まりました）')
        : ghost >= 0 ? `同じ場所をもう一度タップで${who}を置きます` : `${who}の番です。置きたい場所をタップ`;
      $('#gm-undo').disabled = !history.length || s.over;
    }

    function save() { store.set('gm', { s, history: history.slice(-120) }); }

    function tap(e) {
      if (!s || s.over) return;
      const r = svg.getBoundingClientRect();
      const x = Math.round(((e.clientX - r.left) / r.width) * VB.size + VB.min);
      const y = Math.round(((e.clientY - r.top) / r.height) * VB.size + VB.min);
      if (x < 0 || x >= N || y < 0 || y >= N) return;
      const i = y * N + x;
      if (s.board[i]) return;
      if (ghost !== i) { ghost = i; render(); return; }
      const n = G.play(s, i);
      ghost = -1;
      if (!n) return render();
      history.push(s);
      s = n;
      render();
      save();
      if (s.over) {
        setTimeout(() => dialog(s.winner ? `🎉 ${s.winner === 1 ? '黒' : '白'}の勝ち！` : '引き分け', `${s.moves.length} 手で決着しました。`, [
          { label: 'ホーム', action: () => ctx.show('home') },
          { label: 'もう一度', primary: true, action: start },
        ]), 700);
      }
    }

    function undo() {
      if (!history.length || s.over) return;
      s = history.pop();
      ghost = -1;
      render();
      save();
    }

    function start() {
      s = G.newGame();
      history = [];
      ghost = -1;
      render();
      save();
    }

    function init() {
      build();
      const saved = store.get('gm', null);
      if (saved && saved.s && saved.s.board && saved.s.board.length === N * N) { s = saved.s; history = saved.history || []; }
      else s = G.newGame();
      svg.addEventListener('pointerup', tap);
      $('#gm-new').onclick = () => {
        if (s.moves.length && !s.over) {
          dialog('新しい対局', '今の対局をやめて、新しく始めますか？', [{ label: 'やめる' }, { label: '始める', primary: true, action: start }]);
        } else start();
      };
      $('#gm-undo').onclick = undo;
    }

    return {
      init,
      enter() { size(); ghost = -1; render(); },
      leave() { save(); },
      pause() { save(); },
      resize() { size(); },
      inProgress: () => !!s && s.moves.length > 0 && !s.over,
    };
  },
});
