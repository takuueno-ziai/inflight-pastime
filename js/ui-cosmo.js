// Cosmo Drop screen: aim with your finger, lift to drop. Canvas rendering of js/cosmo.js.
(window.InflightViews = window.InflightViews || []).push({
  name: 'cosmo',
  create(ctx) {
    'use strict';
    const C = window.Cosmo;
    const { $, store, dialog } = ctx;
    const stage = $('#cm-stage');
    const canvas = $('#cm-canvas');
    const g = canvas.getContext('2d');
    const nextCanvas = $('#cm-next');
    const ng = nextCanvas.getContext('2d');
    const H = 160; // world height (width is 100): a tall jar that fills the phone screen
    const COOLDOWN = 0.55;
    // [light, dark] for each tier
    const COLORS = [
      ['#fff8c8', '#f2c14a'], ['#b3a594', '#5d5248'], ['#f4f4f4', '#8e8e8e'], ['#d4c4b2', '#6f6156'],
      ['#f39466', '#9c3b1d'], ['#fde7ae', '#c99a3e'], ['#74b7ff', '#1f4fa8'], ['#8aa6ff', '#2c3fa8'],
      ['#f5e0a8', '#b98d4e'], ['#f3c995', '#a8683a'], ['#fff4a8', '#ff9418'],
    ];
    let s = null, best = 0, scale = 1, dpr = 1, aimX = 50, aiming = false, cool = 0, raf = 0, last = 0;
    let effects = [], saveClock = 0, ended = false;
    const starRng = window.Klondike.mulberry32(20261210);
    const stars = Array.from({ length: 80 }, () => ({ x: starRng() * 100, y: starRng() * H, r: 0.12 + starRng() * 0.3 }));

    function size() {
      const w = stage.clientWidth, h = stage.clientHeight;
      const cssW = Math.max(160, Math.min(w, h / (H / 100)));
      const cssH = cssW * (H / 100);
      dpr = window.devicePixelRatio || 1;
      canvas.style.width = cssW + 'px';
      canvas.style.height = cssH + 'px';
      canvas.width = Math.round(cssW * dpr);
      canvas.height = Math.round(cssH * dpr);
      scale = cssW / 100;
      nextCanvas.width = 40 * dpr;
      nextCanvas.height = 40 * dpr;
      draw();
    }

    // ---------------------------------------------------------------- drawing
    function body(c, t, x, y, r, angle) {
      const [light, dark] = COLORS[t];
      c.save();
      if (t === 0 || t === C.TIERS.length - 1) { c.shadowColor = light; c.shadowBlur = r * (t === 0 ? 1.2 : 0.9); }
      const grad = c.createRadialGradient(x - r * 0.35, y - r * 0.4, r * 0.1, x, y, r);
      grad.addColorStop(0, light);
      grad.addColorStop(1, dark);
      c.fillStyle = grad;
      c.beginPath(); c.arc(x, y, r, 0, Math.PI * 2); c.fill();
      c.shadowBlur = 0;
      c.save();
      c.beginPath(); c.arc(x, y, r, 0, Math.PI * 2); c.clip();
      if (angle) { c.translate(x, y); c.rotate(angle); c.translate(-x, -y); } // surface rolls; light stays put
      const spot = (dx, dy, rr, col) => { c.fillStyle = col; c.beginPath(); c.arc(x + dx * r, y + dy * r, rr * r, 0, Math.PI * 2); c.fill(); };
      if (t === 1 || t === 2 || t === 3) { spot(0.3, 0.2, 0.22, '#00000026'); spot(-0.35, -0.1, 0.15, '#00000020'); spot(0.05, 0.55, 0.12, '#0000001c'); }
      if (t === 4) { spot(0.2, -0.3, 0.3, '#ffffff18'); spot(-0.3, 0.35, 0.2, '#00000022'); }
      if (t === 6) { spot(-0.3, -0.15, 0.35, '#3ea65a'); spot(0.35, 0.3, 0.28, '#3ea65a'); spot(0.1, -0.55, 0.18, '#ffffff90'); }
      if (t === 7) { c.fillStyle = '#ffffff22'; c.fillRect(x - r, y - r * 0.2, r * 2, r * 0.18); }
      if (t === 9) {
        c.fillStyle = '#8a4b2655';
        for (const k of [-0.55, -0.2, 0.15, 0.5]) c.fillRect(x - r, y + k * r, r * 2, r * 0.14);
        spot(0.35, 0.25, 0.16, '#c0502e88');
      }
      if (t === 10) { spot(-0.25, 0.2, 0.12, '#ff7a0044'); spot(0.3, -0.25, 0.09, '#ff7a0044'); }
      c.restore();
      if (t === 8) { // ring
        c.strokeStyle = '#e8d3a0cc';
        c.lineWidth = r * 0.16;
        c.beginPath(); c.ellipse(x, y, r * 1.18, r * 0.32, -0.35, 0, Math.PI * 2); c.stroke();
      }
      c.restore();
    }

    function draw() {
      if (!s) return;
      g.setTransform(dpr * scale, 0, 0, dpr * scale, 0, 0);
      const bg = g.createLinearGradient(0, 0, 0, H);
      bg.addColorStop(0, '#0b1024'); bg.addColorStop(1, '#1b1240');
      g.fillStyle = bg;
      g.fillRect(0, 0, 100, H);
      g.fillStyle = '#ffffff55';
      for (const st of stars) { g.beginPath(); g.arc(st.x, st.y, st.r, 0, Math.PI * 2); g.fill(); }
      // danger line
      g.save();
      g.setLineDash([2, 1.6]);
      g.lineWidth = 0.4;
      g.strokeStyle = s.overTimer > 0 ? '#ff5a5a' : `rgba(255,120,120,${0.25 + 0.5 * s.danger})`;
      g.beginPath(); g.moveTo(0, C.LINE_Y); g.lineTo(100, C.LINE_Y); g.stroke();
      g.restore();
      // aim + current piece
      if (!s.over) {
        const r = C.TIERS[s.cur].r;
        const x = Math.min(100 - r, Math.max(r, aimX));
        if (cool <= 0) {
          g.strokeStyle = '#ffffff30'; g.lineWidth = 0.35; g.setLineDash([1.2, 1.2]);
          g.beginPath(); g.moveTo(x, C.DROP_Y + r); g.lineTo(x, H); g.stroke(); g.setLineDash([]);
          body(g, s.cur, x, C.DROP_Y, r);
        }
      }
      for (const b of s.bodies) body(g, b.t, b.x, b.y, C.TIERS[b.t].r, b.a);
      // merge effects
      const now = performance.now();
      effects = effects.filter((e) => now - e.t0 < 450);
      for (const e of effects) {
        const k = (now - e.t0) / 450;
        g.strokeStyle = e.big ? `rgba(255,220,120,${1 - k})` : `rgba(255,255,255,${0.8 * (1 - k)})`;
        g.lineWidth = e.big ? 1.2 : 0.6;
        g.beginPath(); g.arc(e.x, e.y, e.r * (1 + k * (e.big ? 2.5 : 0.6)), 0, Math.PI * 2); g.stroke();
      }
      // jar edges
      g.strokeStyle = '#ffffff40'; g.lineWidth = 0.6;
      g.strokeRect(0.3, 0.3, 99.4, H - 0.6);
      // next preview
      ng.setTransform(dpr, 0, 0, dpr, 0, 0);
      ng.clearRect(0, 0, 40, 40);
      const nr = C.TIERS[s.next].r;
      body(ng, s.next, 20, 20, Math.min(17, 5 + nr * 0.9));
    }

    function header() {
      if (ctx.current() === 'cosmo') ctx.setHeader('コスモドロップ', 'スコア ' + s.score, 'ベスト ' + best);
      $('#cm-next-name').textContent = C.TIERS[s.next].name;
    }

    // ---------------------------------------------------------------- loop
    function frame(t) {
      raf = 0;
      if (ctx.current() !== 'cosmo' || !s) return;
      const dt = Math.min(0.05, last ? (t - last) / 1000 : 1 / 60);
      last = t;
      if (!s.over) {
        const before = s.score;
        C.step(s, dt);
        cool -= dt;
        for (const e of s.events) {
          effects.push({ x: e.x, y: e.y, r: C.TIERS[Math.min(e.t, C.TIERS.length - 1)].r, t0: performance.now(), big: e.type === 'supernova' || e.t >= 8 });
        }
        s.events = [];
        if (s.score !== before) header();
        saveClock += dt;
        if (saveClock > 2) { saveClock = 0; save(); }
        if (s.over) gameOver();
      }
      draw();
      raf = requestAnimationFrame(frame);
    }
    function startLoop() { if (!raf) { last = 0; raf = requestAnimationFrame(frame); } }
    function stopLoop() { if (raf) cancelAnimationFrame(raf); raf = 0; }

    function gameOver() {
      if (ended) return;
      ended = true;
      const isBest = s.score > best;
      if (isBest) { best = s.score; store.set('cmbest', best); }
      ctx.recordPlayed('cm');
      save();
      header();
      setTimeout(() => dialog('ゲームオーバー', `スコア ${s.score}\nいちばん大きく育ったもの: ${C.TIERS[s.maxTier].name}` + (isBest ? '\nベスト記録更新！' : `\nベスト ${best}`), [
        { label: 'ホーム', action: () => ctx.show('home') },
        { label: 'もう一度', primary: true, action: start },
      ]), 500);
    }

    // ---------------------------------------------------------------- input
    const worldX = (e) => (e.clientX - canvas.getBoundingClientRect().left) / scale;
    canvas.addEventListener('pointerdown', (e) => {
      if (!s || s.over) return;
      aiming = true;
      try { canvas.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
      aimX = worldX(e);
    });
    canvas.addEventListener('pointermove', (e) => { if (aiming) aimX = worldX(e); });
    canvas.addEventListener('pointerup', (e) => {
      if (!aiming) return;
      aiming = false;
      aimX = worldX(e);
      if (s && !s.over && cool <= 0) {
        C.drop(s, aimX, Math.random);
        cool = COOLDOWN;
        header();
      }
    });
    canvas.addEventListener('pointercancel', () => { aiming = false; });

    function save() { if (s) store.set('cm', { s }); }

    function start() {
      s = C.create(H, Math.random);
      ended = false;
      effects = [];
      cool = 0;
      aimX = 50;
      header();
      save();
      draw();
    }

    function init() {
      best = store.get('cmbest', 0);
      const saved = store.get('cm', null);
      if (saved && saved.s && saved.s.H === H && Array.isArray(saved.s.bodies)) { s = saved.s; ended = !!s.over; }
      else s = C.create(H, Math.random);
      $('#cm-new').onclick = () => {
        if (s.bodies.length && !s.over) {
          dialog('新しいゲーム', '今のゲームをやめて、新しく始めますか？', [{ label: 'やめる' }, { label: '始める', primary: true, action: start }]);
        } else start();
      };
    }

    return {
      init,
      enter() { size(); header(); startLoop(); if (s.over) gameOver(); },
      leave() { stopLoop(); save(); },
      pause() { stopLoop(); save(); },
      resume() { if (ctx.current() === 'cosmo') startLoop(); },
      resize() { size(); },
      inProgress: () => !!s && s.bodies.length > 0 && !s.over,
      homeLine: () => (best ? `ベスト ${best}` : ''),
    };
  },
});
