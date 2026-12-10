// Dots and boxes screen: two players on one phone.
// Touch shows the nearest line under the finger; sliding changes it; lifting the finger draws it.
(window.InflightViews = window.InflightViews || []).push({
  name: 'dots',
  create(ctx) {
    'use strict';
    const D = window.Dots;
    const R = 5, C = 5;
    const { $, store, dialog } = ctx;
    const main = $('#dt-main');
    const svg = $('#dt-board');
    const msg = $('#dt-msg');
    const bar = ctx.playersBar($('#dt-bar'));
    const COLORS = ['', '#4da3ff', '#ff6b6b'];
    const NAMES = ['', '青', '赤'];
    const PAD = 0.35;
    let s = null, history = [], preview = null, pid = null, info = '';

    function size() {
      const bs = Math.max(200, Math.floor(Math.min(main.clientWidth, main.clientHeight)));
      svg.style.width = bs + 'px';
      svg.style.height = bs + 'px';
    }

    const lineXY = (t, i) => {
      if (t === 'h') { const r = Math.floor(i / C), c = i % C; return [c, r, c + 1, r]; }
      const r = Math.floor(i / (C + 1)), c = i % (C + 1);
      return [c, r, c, r + 1];
    };

    function render() {
      if (ctx.current() === 'dots') ctx.setHeader('点つなぎ', `${R}×${C} マス`, '');
      svg.setAttribute('viewBox', `${-PAD} ${-PAD} ${C + PAD * 2} ${R + PAD * 2}`);
      let out = '';
      for (let r = 0; r < R; r++) {
        for (let c = 0; c < C; c++) {
          const o = s.boxes[r * C + c];
          if (o) {
            out += `<rect class="box" x="${c + 0.06}" y="${r + 0.06}" width="0.88" height="0.88" rx="0.08" fill="${COLORS[o]}"/>` +
              `<text class="boxlabel" x="${c + 0.5}" y="${r + 0.5}">${NAMES[o]}</text>`;
          }
        }
      }
      for (const t of ['h', 'v']) {
        s[t].forEach((p, i) => {
          const [x1, y1, x2, y2] = lineXY(t, i);
          const last = s.last && s.last.t === t && s.last.i === i;
          out += `<line class="ln${p ? ' on' : ''}${last ? ' last' : ''}" x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}"${p ? ` style="stroke:${COLORS[p]}"` : ''}/>`;
        });
      }
      if (preview) {
        const [x1, y1, x2, y2] = lineXY(preview.t, preview.i);
        out += `<line class="ln preview" x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" style="stroke:${COLORS[s.turn]}"/>`;
      }
      for (let r = 0; r <= R; r++) for (let c = 0; c <= C; c++) out += `<circle class="dot" cx="${c}" cy="${r}" r="0.09"/>`;
      svg.innerHTML = out;
      bar({ name: NAMES[1], score: s.score[1], color: COLORS[1] }, { name: NAMES[2], score: s.score[2], color: COLORS[2] }, s.over ? 0 : s.turn);
      if (s.over) {
        const w = s.score[1] > s.score[2] ? 1 : 2;
        msg.textContent = `${NAMES[w]}の勝ち（${s.score[1]} 対 ${s.score[2]}）`;
      } else {
        msg.textContent = (info ? info + ' ' : '') + `${NAMES[s.turn]}の番です。線をなぞって指を離すと引けます`;
      }
      $('#dt-undo').disabled = !history.length || s.over;
    }

    function save() { store.set('dt', { s, history: history.slice(-120) }); }

    function pointAt(e) {
      const r = svg.getBoundingClientRect();
      const w = C + PAD * 2, h = R + PAD * 2;
      return [((e.clientX - r.left) / r.width) * w - PAD, ((e.clientY - r.top) / r.height) * h - PAD];
    }

    function track(e) {
      const [x, y] = pointAt(e);
      const l = D.nearestLine(s, x, y, 0.45);
      const same = (l && preview && l.t === preview.t && l.i === preview.i) || (!l && !preview);
      if (!same) { preview = l; render(); }
    }

    function onDown(e) {
      if (!s || s.over || pid !== null) return;
      pid = e.pointerId;
      try { svg.setPointerCapture(pid); } catch (err) { /* ignore */ }
      track(e);
    }
    function onMove(e) { if (e.pointerId === pid) track(e); }
    function onUp(e) {
      if (e.pointerId !== pid) return;
      pid = null;
      const l = preview;
      preview = null;
      if (!l) return render();
      const before = s.turn;
      const n = D.play(s, l.t, l.i);
      if (!n) return render();
      history.push(s);
      s = n;
      info = !s.over && s.turn === before ? `${NAMES[before]}が箱を取りました。続けてどうぞ。` : '';
      render();
      save();
      if (s.over) {
        const w = s.score[1] > s.score[2] ? 1 : 2;
        setTimeout(() => dialog(`🎉 ${NAMES[w]}の勝ち！`, `青 ${s.score[1]} 対 赤 ${s.score[2]}`, [
          { label: 'ホーム', action: () => ctx.show('home') },
          { label: 'もう一度', primary: true, action: start },
        ]), 600);
      }
    }
    function onCancel() { pid = null; preview = null; render(); }

    function undo() {
      if (!history.length || s.over) return;
      s = history.pop();
      info = '';
      render();
      save();
    }

    function start() {
      s = D.newGame(R, C);
      history = [];
      info = '';
      render();
      save();
    }

    function init() {
      const saved = store.get('dt', null);
      if (saved && saved.s && saved.s.R === R && saved.s.C === C) { s = saved.s; history = saved.history || []; }
      else s = D.newGame(R, C);
      svg.addEventListener('pointerdown', onDown);
      svg.addEventListener('pointermove', onMove);
      svg.addEventListener('pointerup', onUp);
      svg.addEventListener('pointercancel', onCancel);
      $('#dt-new').onclick = () => {
        const started = s.h.some((v) => v) || s.v.some((v) => v);
        if (started && !s.over) {
          dialog('新しい対局', '今の対局をやめて、新しく始めますか？', [{ label: 'やめる' }, { label: '始める', primary: true, action: start }]);
        } else start();
      };
      $('#dt-undo').onclick = undo;
    }

    return {
      init,
      enter() { size(); render(); },
      leave() { onCancel(); save(); },
      pause() { save(); },
      resize() { size(); },
      inProgress: () => !!s && !s.over && (s.h.some((v) => v) || s.v.some((v) => v)),
    };
  },
});
