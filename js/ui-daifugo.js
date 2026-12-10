// Daifugo screen: you (bottom) against three CPU players (top). Rounds continue with card exchange.
(window.InflightViews = window.InflightViews || []).push({
  name: 'daifugo',
  create(ctx) {
    'use strict';
    const D = window.Daifugo;
    const K = window.Klondike;
    const { $, store, dialog } = ctx;
    const view = $('#view-daifugo');
    const oppsEl = $('#df-opps');
    const fieldEl = $('#df-field');
    const whoEl = $('#df-who');
    const tableEl = $('#df-table');
    const msgEl = $('#df-msg');
    const meEl = $('#df-me');
    const handEl = $('#df-hand');
    const NAMES = ['あなた', 'ハル', 'ソラ', 'リク'];
    const ME = 0;
    let s = null, scores = [0, 0, 0, 0], round = 1, sel = new Set(), cpuTimer = null, reported = false;
    let lastAction = ['', '', '', ''];
    let L = { cw: 52, ch: 74 };

    const titleOf = (p) => (s && s.prevOrder ? D.TITLES[s.prevOrder.indexOf(p)] : '');
    const placeOf = (p) => (s.out.includes(p) ? s.out.indexOf(p) + 1 : 0);
    const giving = () => !!s && s.pendingGive.find((g) => g.from === ME);

    function cardHtml(id) {
      if (id === D.JOKER) return '<div class="face"><span class="r">JK</span><span class="s">★</span><span class="big">★</span></div>';
      const c = K.cardOf(id);
      const suit = K.SUITS[c.suit];
      return `<div class="face"><span class="r">${K.RANKS[c.rank]}</span><span class="s">${suit}</span><span class="big">${suit}</span></div>`;
    }
    function cardEl(id) {
      const el = document.createElement('div');
      const red = id !== D.JOKER && K.isRed(K.cardOf(id));
      el.className = 'card up' + (red ? ' red' : '') + (id === D.JOKER ? ' joker' : '');
      el.dataset.id = id;
      el.innerHTML = cardHtml(id);
      return el;
    }

    function size() {
      const W = handEl.clientWidth || 380;
      const cw = Math.min(58, Math.floor(W / 7));
      L = { cw, ch: Math.round(cw * 1.42) };
      view.style.setProperty('--cw', L.cw + 'px');
      view.style.setProperty('--ch', L.ch + 'px');
      view.style.setProperty('--fs', Math.round(L.cw * 0.36) + 'px');
    }

    // Cards that could be part of a legal play right now (others are dimmed).
    function playableSet() {
      const out = new Set();
      if (!s || s.over || s.turn !== ME || s.pendingGive.length) return out;
      const h = s.hands[ME];
      if (!s.field) { h.forEach((c) => out.add(c)); return out; }
      const need = s.field.count, jokers = h.filter((c) => c === D.JOKER).length;
      if (s.field.onlyJoker) { if (h.includes(D.SPADE3)) out.add(D.SPADE3); return out; }
      const by = new Map();
      for (const c of h) if (c !== D.JOKER) { const k = D.str(c); if (!by.has(k)) by.set(k, []); by.get(k).push(c); }
      let any = false;
      for (const [k, ids] of by) {
        if (ids.length + jokers < need) continue;
        if (!D.beats({ count: need, str: k, onlyJoker: false, spade3: false }, s.field, s.revolution)) continue;
        ids.forEach((c) => out.add(c));
        if (ids.length < need) any = true;
      }
      if (jokers && (need === 1 || any || out.size)) out.add(D.JOKER);
      return out;
    }

    function render() {
      if (!s) return;
      if (ctx.current() === 'daifugo') ctx.setHeader('大富豪', `第 ${round} ラウンド`, s.revolution ? '革命中' : '');
      // opponents
      oppsEl.innerHTML = '';
      for (const p of [1, 2, 3]) {
        const el = document.createElement('div');
        el.className = 'op' + (s.turn === p && !s.over && !s.pendingGive.length ? ' on' : '');
        const place = placeOf(p);
        const status = s.ochi === p ? '都落ち' : place ? `${place} 位で上がり` : s.passed[p] ? 'パス' : s.turn === p && !s.over ? '考え中…' : lastAction[p];
        el.innerHTML = `<span class="nm"></span><span class="ti"></span><span class="ct"></span><span class="st"></span>`;
        el.querySelector('.nm').textContent = NAMES[p];
        el.querySelector('.ti').textContent = titleOf(p) || '　';
        el.querySelector('.ct').textContent = `残り ${s.hands[p].length} 枚`;
        el.querySelector('.st').textContent = status || '　';
        oppsEl.appendChild(el);
      }
      // table
      fieldEl.innerHTML = '';
      if (s.field) {
        const n = s.field.cards.length, step = Math.round(L.cw * 0.55);
        const x0 = (fieldEl.clientWidth - (L.cw + step * (n - 1))) / 2;
        s.field.cards.forEach((id, k) => {
          const el = cardEl(id);
          el.style.transform = `translate(${x0 + k * step}px, 0)`;
          fieldEl.appendChild(el);
        });
        whoEl.textContent = `${NAMES[s.field.player]}が出しました`;
      } else {
        whoEl.textContent = s.over ? '' : '場は空です（好きな組で出せます）';
      }
      tableEl.classList.toggle('rev', s.revolution);
      // me
      const myPlace = placeOf(ME);
      meEl.className = 'op me' + (s.turn === ME && !s.over && !s.pendingGive.length ? ' on' : '');
      meEl.innerHTML = '<span class="nm"></span><span class="ti"></span><span class="st"></span>';
      meEl.querySelector('.nm').textContent = NAMES[ME];
      meEl.querySelector('.ti').textContent = titleOf(ME);
      meEl.querySelector('.st').textContent = s.ochi === ME ? '都落ち' : myPlace ? `${myPlace} 位で上がり` : s.passed[ME] ? 'パス中' : '';
      // hand
      const hand = D.sortHand(s.hands[ME], s.revolution);
      const ok = playableSet();
      const W = handEl.clientWidth;
      const step = hand.length > 1 ? Math.min(L.cw + 4, (W - L.cw) / (hand.length - 1)) : 0;
      const x0 = (W - (L.cw + step * Math.max(0, hand.length - 1))) / 2;
      handEl.innerHTML = '';
      hand.forEach((id, k) => {
        const el = cardEl(id);
        const up = sel.has(id);
        if (up) el.classList.add('sel');
        if (!giving() && s.turn === ME && !ok.has(id)) el.classList.add('dim');
        el.style.transform = `translate(${x0 + k * step}px, ${up ? 0 : 16}px)`;
        el.style.zIndex = k + 1;
        handEl.appendChild(el);
      });
      // buttons + message
      const g = giving();
      const ids = [...sel];
      const playBtn = $('#df-play');
      playBtn.querySelector('b').textContent = g ? '渡す' : '出す';
      playBtn.disabled = g ? ids.length !== g.count : !D.canPlay(s, ME, ids);
      $('#df-pass').disabled = !!g || s.over || s.turn !== ME || !s.field || s.pendingGive.length > 0;
      let m;
      if (s.over) m = 'ラウンド終了';
      else if (g) m = `${NAMES[g.to]}（${D.TITLES[s.prevOrder.indexOf(g.to)]}）に渡すカードを ${g.count} 枚選んでください`;
      else if (s.pendingGive.length) m = 'カードを交換しています…';
      else if (myPlace || s.ochi === ME) m = '残りの 3 人が対戦中です…';
      else if (s.turn === ME) m = s.field ? `あなたの番です。${s.field.count} 枚組で、より強いカードを出すかパス` : 'あなたの番です。好きな組を出してください';
      else m = `${NAMES[s.turn]}の番です`;
      msgEl.textContent = m;
    }

    function banner(text) {
      const el = document.createElement('div');
      el.className = 'df-banner';
      el.textContent = text;
      tableEl.appendChild(el);
      setTimeout(() => el.remove(), 1400);
    }

    function showEvents(events) {
      for (const e of events || []) {
        if (e.type === 'revolution') banner(e.on ? '革命！' : '革命返し！');
        else if (e.type === 'eight') banner('8 切り！');
        else if (e.type === 'spade3') banner('スペ 3 返し！');
        else if (e.type === 'ochi') banner(`${NAMES[e.p]} 都落ち！`);
        else if (e.type === 'finish') banner(`${NAMES[e.p]} ${e.place} 位！`);
        else if (e.type === 'clear') { lastAction = ['', '', '', '']; }
      }
    }

    function save() { store.set('df', { s, scores, round, reported }); }

    function apply(n, p, what) {
      if (!n) return false;
      s = n;
      if (p !== undefined) lastAction[p] = what;
      showEvents(s.events);
      if (!s.field) lastAction = ['', '', '', ''];
      sel.clear();
      render();
      save();
      schedule();
      return true;
    }

    function stopCpu() { if (cpuTimer) { clearTimeout(cpuTimer); cpuTimer = null; } }

    function schedule() {
      stopCpu();
      if (!s || ctx.current() !== 'daifugo') return;
      if (s.over) return roundOver();
      const cpuGive = s.pendingGive.find((g) => g.from !== ME);
      if (cpuGive) {
        cpuTimer = setTimeout(() => apply(D.give(s, cpuGive.from, D.weakest(s.hands[cpuGive.from], cpuGive.count))), 300);
        return;
      }
      if (s.pendingGive.length) return; // waiting for you to choose
      if (s.turn === ME) return;
      const fast = placeOf(ME) || s.ochi === ME;
      cpuTimer = setTimeout(() => {
        cpuTimer = null;
        const p = s.turn;
        const c = D.cpuChoose(s, p);
        apply(c ? D.play(s, p, c) : D.pass(s, p), p, c ? '' : 'パス');
      }, fast ? 380 : 750);
    }

    function roundOver() {
      const order = s.order;
      if (!reported) { // points are added once, even if the result is shown again after reopening the app
        reported = true;
        order.forEach((p, k) => { scores[p] += D.POINTS[k]; });
        ctx.recordPlayed('df');
        if (order[0] === ME) ctx.recordWin('df', 0, false);
        save();
      }
      const lines = order.map((p, k) => `${D.TITLES[k]}　${NAMES[p]}（+${D.POINTS[k]}）`).join('\n');
      const total = [0, 1, 2, 3].map((p) => `${NAMES[p]} ${scores[p]}`).join(' / ');
      setTimeout(() => dialog(`第 ${round} ラウンド結果`, `${lines}\n\n合計: ${total}`, [
        { label: 'ホーム', action: () => ctx.show('home') },
        { label: '次のラウンド', primary: true, action: nextRound },
      ]), 900);
    }

    function startRound(prevOrder) {
      stopCpu();
      s = D.newRound(Math.random, prevOrder);
      reported = false;
      sel.clear();
      lastAction = ['', '', '', ''];
      render();
      save();
      const tribute = s.events.filter((e) => e.type === 'tribute' && (e.from === ME || e.to === ME));
      if (tribute.length) {
        const t = tribute[0];
        const names = t.cards.map((c) => (c === D.JOKER ? 'ジョーカー' : K.RANKS[K.cardOf(c).rank])).join('・');
        dialog('カード交換', t.from === ME
          ? `${NAMES[t.to]}に強いカード（${names}）を渡しました。`
          : `${NAMES[t.from]}から ${names} を受け取りました。\nお返しに渡すカードを選んでください。`, [{ label: 'OK', primary: true, action: schedule }]);
      } else schedule();
    }

    function nextRound() { round++; startRound(s.order); }

    function newGame() {
      scores = [0, 0, 0, 0];
      round = 1;
      startRound(null);
    }

    function onTapCard(e) {
      const el = e.target.closest('.card');
      if (!el || !s || s.over) return;
      const id = +el.dataset.id;
      const g = giving();
      if (!g && s.turn !== ME) return;
      if (sel.has(id)) sel.delete(id);
      else {
        // following a set: tapping one card picks the needed number of that rank at once
        if (!g && s.field && s.field.count > 1 && !sel.size && id !== D.JOKER) {
          const same = s.hands[ME].filter((c) => c !== D.JOKER && D.str(c) === D.str(id));
          same.slice(0, s.field.count).forEach((c) => sel.add(c));
          if (same.length < s.field.count && s.hands[ME].includes(D.JOKER)) sel.add(D.JOKER);
        } else sel.add(id);
      }
      render();
    }

    function onPlay() {
      const ids = [...sel];
      if (giving()) apply(D.give(s, ME, ids));
      else apply(D.play(s, ME, ids), ME, '');
    }

    function init() {
      const saved = store.get('df', null);
      if (saved && saved.s && saved.s.hands && saved.s.hands.length === 4) {
        s = saved.s; scores = saved.scores || scores; round = saved.round || 1; reported = !!saved.reported;
      }
      handEl.addEventListener('click', onTapCard);
      $('#df-play').onclick = onPlay;
      $('#df-pass').onclick = () => apply(D.pass(s, ME), ME, 'パス');
      $('#df-new').onclick = () => {
        if (s && !s.over && (round > 1 || s.log.length)) {
          dialog('新しいゲーム', '合計点をリセットして、第 1 ラウンドから始めますか？', [{ label: 'やめる' }, { label: '始める', primary: true, action: newGame }]);
        } else newGame();
      };
    }

    return {
      init,
      enter() { size(); if (!s) newGame(); else { render(); schedule(); } },
      leave() { stopCpu(); if (s) save(); },
      pause() { stopCpu(); if (s) save(); },
      resume() { if (ctx.current() === 'daifugo') schedule(); },
      resize() { size(); render(); },
      inProgress: () => !!s && !s.over && (round > 1 || s.log.length > 0),
      homeLine: () => `大富豪になった回数 ${ctx.stats.df.won} / ${ctx.stats.df.played} ラウンド`,
    };
  },
});
