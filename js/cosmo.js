// Cosmo Drop: drop celestial bodies into a jar; two of the same kind merge into the next larger one.
// Pure logic + a small circle physics engine (no DOM). World: width 100, height H, y grows downward.
(function (root) {
  'use strict';

  const TIERS = [
    { name: '星くず', r: 3.4 },
    { name: '小惑星', r: 4.6 },
    { name: '月', r: 6.0 },
    { name: '水星', r: 7.4 },
    { name: '火星', r: 8.9 },
    { name: '金星', r: 10.5 },
    { name: '地球', r: 12.3 },
    { name: '海王星', r: 14.2 },
    { name: '土星', r: 16.3 },
    { name: '木星', r: 18.6 },
    { name: '太陽', r: 21.2 },
  ];
  const SCORE = TIERS.map((_, t) => ((t + 1) * (t + 2)) / 2); // points for creating tier t
  const SUPERNOVA = 120;                                       // two suns merge and vanish
  const W = 100;
  const LINE_Y = 22;   // pieces resting above this line for too long end the game
  const DROP_Y = 11;
  const GRAVITY = 320;
  const SUB_DT = 1 / 240;
  const ITER = 6;
  const RESTITUTION = 0.12;
  // Friction is low so pieces slide and roll off each other. Floor: share of sideways speed kept per second.
  const FLOOR_KEEP_PER_SEC = 0.45;
  const FLOOR_KEEP = Math.pow(FLOOR_KEEP_PER_SEC, SUB_DT);
  const CONTACT_FRICTION = 0.02; // applied once per sub-step, not per solver iteration
  const OVER_SECONDS = 2.2;
  const DROP_TIERS = [0, 0, 0, 1, 1, 1, 2, 2, 3, 4]; // weighted: small ones are common

  function spawn(rng) { return DROP_TIERS[Math.floor(rng() * DROP_TIERS.length)]; }

  function create(H, rng) {
    return {
      W, H, bodies: [], score: 0, cur: spawn(rng), next: spawn(rng), nextId: 1,
      overTimer: 0, over: false, danger: 0, events: [], merges: 0, maxTier: 0,
    };
  }

  // Drop the current piece at x (clamped inside the jar).
  function drop(s, x, rng) {
    if (s.over) return false;
    const r = TIERS[s.cur].r;
    const cx = Math.min(W - r, Math.max(r, x));
    s.bodies.push({ id: s.nextId++, t: s.cur, x: cx, y: DROP_Y, vx: 0, vy: 0, age: 0 });
    s.cur = s.next;
    s.next = spawn(rng);
    return true;
  }

  function substep(s, dt) {
    const B = s.bodies;
    for (const b of B) {
      b.vy += GRAVITY * dt;
      b.vx *= 0.9998;
      b.x += b.vx * dt;
      b.y += b.vy * dt;
      b.age += dt;
      b.a = ((b.a || 0) + (b.vx / TIERS[b.t].r) * dt) % (Math.PI * 2); // rolling angle (drawing only)
    }
    const merges = [];
    for (let it = 0; it < ITER; it++) {
      for (let i = 0; i < B.length; i++) {
        const a = B[i], ra = TIERS[a.t].r;
        for (let j = i + 1; j < B.length; j++) {
          const b = B[j], rb = TIERS[b.t].r;
          const dx = b.x - a.x, dy = b.y - a.y, rr = ra + rb;
          if (dx > rr || dx < -rr || dy > rr || dy < -rr) continue;
          const d2 = dx * dx + dy * dy;
          if (d2 >= rr * rr) continue;
          if (a.t === b.t && it === 0) merges.push([a, b]);
          const d = Math.sqrt(d2) || 0.0001;
          const nx = dx / d, ny = dy / d;
          const overlap = rr - d;
          const ma = ra * ra, mb = rb * rb, inv = 1 / ma + 1 / mb;
          const corr = (overlap * 0.8) / inv;
          a.x -= nx * corr / ma; a.y -= ny * corr / ma;
          b.x += nx * corr / mb; b.y += ny * corr / mb;
          const rvx = b.vx - a.vx, rvy = b.vy - a.vy;
          const vn = rvx * nx + rvy * ny;
          if (vn < 0) {
            const jn = (-(1 + RESTITUTION) * vn) / inv;
            a.vx -= (jn * nx) / ma; a.vy -= (jn * ny) / ma;
            b.vx += (jn * nx) / mb; b.vy += (jn * ny) / mb;
            if (it === 0) { // slight friction along the contact so piles still come to rest
              const tx = -ny, ty = nx, vt = rvx * tx + rvy * ty;
              const jt = (-vt * CONTACT_FRICTION) / inv;
              a.vx -= (jt * tx) / ma; a.vy -= (jt * ty) / ma;
              b.vx += (jt * tx) / mb; b.vy += (jt * ty) / mb;
            }
          }
        }
      }
      for (const b of B) {
        const r = TIERS[b.t].r;
        if (b.x < r) { b.x = r; if (b.vx < 0) b.vx *= -RESTITUTION; }
        if (b.x > W - r) { b.x = W - r; if (b.vx > 0) b.vx *= -RESTITUTION; }
        if (b.y > s.H - r) { b.y = s.H - r; if (b.vy > 0) b.vy *= -RESTITUTION; b.onFloor = true; }
      }
    }
    for (const b of B) {
      if (b.onFloor) b.vx *= FLOOR_KEEP;
      b.onFloor = false;
    }
    if (merges.length) doMerges(s, merges);
  }

  function doMerges(s, pairs) {
    const used = new Set();
    for (const [a, b] of pairs) {
      if (used.has(a.id) || used.has(b.id)) continue;
      used.add(a.id); used.add(b.id);
      const x = (a.x + b.x) / 2, y = (a.y + b.y) / 2;
      s.bodies = s.bodies.filter((o) => o !== a && o !== b);
      s.merges++;
      if (a.t === TIERS.length - 1) {
        s.score += SUPERNOVA;
        s.events.push({ type: 'supernova', x, y, t: a.t });
        continue;
      }
      const t = a.t + 1;
      s.score += SCORE[t];
      s.maxTier = Math.max(s.maxTier, t);
      s.bodies.push({ id: s.nextId++, t, x, y, vx: (a.vx + b.vx) / 2, vy: Math.min(0, (a.vy + b.vy) / 2) - 20, age: 0 });
      s.events.push({ type: 'merge', x, y, t });
    }
  }

  // Advance the simulation by dt seconds.
  function step(s, dt) {
    if (s.over) return;
    const n = Math.max(1, Math.min(16, Math.round(dt / SUB_DT)));
    for (let k = 0; k < n; k++) substep(s, SUB_DT);
    // game over: something that has had time to settle is still poking above the line
    let above = false, danger = 0;
    for (const b of s.bodies) {
      const top = b.y - TIERS[b.t].r;
      if (b.age > 1.2 && top < LINE_Y) above = true;
      if (b.age > 1.2) danger = Math.max(danger, Math.min(1, (LINE_Y + 18 - top) / 18));
    }
    s.danger = danger;
    s.overTimer = above ? s.overTimer + dt : 0;
    if (s.overTimer > OVER_SECONDS) s.over = true;
  }

  const api = { TIERS, SCORE, SUPERNOVA, W, LINE_Y, DROP_Y, create, drop, step, spawn, OVER_SECONDS };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Cosmo = api;
})(typeof window !== 'undefined' ? window : globalThis);
