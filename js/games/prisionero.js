/* Balón Prisionero — 2 a 4 jugadores. */
import { SLOTS, COLORS, activeSlots, sampleTaps, restartOnStart, direction, ring } from './common.js';

const W = 960, H = 540;
const SPAWN = {
  P1: { x: 240, y: 270 }, P2: { x: 720, y: 270 },
  P3: { x: 380, y: 390 }, P4: { x: 580, y: 390 },
};
const R_PLAYER = 14, R_BALL = 12;
const SPEED = 230, MAX_HITS = 3;

const prisionero = {
  id: 'prisionero',
  name: 'Balón Prisionero',
  blurb: 'Esquivá las pelotas: 3 impactos y quedás afuera. 2-4 jugadores.',
  minPlayers: 2,
  maxPlayers: 4,
  seats: SLOTS,
  width: W,
  height: H,

  create() {
    const slots = activeSlots(this);
    const pos = {}, alive = {}, hits = {}, freeze = {};
    for (const slot of SLOTS) {
      pos[slot] = { ...SPAWN[slot] };
      alive[slot] = slots.includes(slot);
      hits[slot] = 0;
      freeze[slot] = 0;
    }
    return {
      mode: 'countdown',
      tick: 0,
      timer: 2,
      pos, alive, hits, freeze,
      balls: [],
      spawnTimer: 0.8,
      elapsed: 0,
      winner: null,
      message: 'Preparate...',
      _prev: {},
    };
  },

  reset() { this.state = this.create(); },

  update(ctx) {
    const s = this.state;
    const taps = sampleTaps(s, ctx.inputs);
    s.tick++;

    if (restartOnStart(s, taps, this)) return;
    if (s.mode === 'over') return;

    if (s.mode === 'countdown') {
      s.timer -= ctx.dt;
      if (s.timer <= 0) { s.mode = 'play'; s.message = '¡A esquivar!'; }
      return;
    }

    s.elapsed += ctx.dt;
    const slots = activeSlots(this);

    for (const slot of slots) {
      if (!s.alive[slot]) continue;
      s.freeze[slot] = Math.max(0, s.freeze[slot] - ctx.dt);
      if (s.freeze[slot] > 0) continue;
      const d = direction(ctx.inputs[slot]);
      const p = s.pos[slot];
      p.x = Math.max(R_PLAYER, Math.min(W - R_PLAYER, p.x + d.x * SPEED * ctx.dt));
      p.y = Math.max(R_PLAYER, Math.min(H - R_PLAYER, p.y + d.y * SPEED * ctx.dt));
    }

    // el host lanza pelotas desde los bordes hacia un jugador vivo
    s.spawnTimer -= ctx.dt;
    if (s.spawnTimer <= 0) {
      const targets = slots.filter((slot) => s.alive[slot]);
      const target = targets[Math.floor(Math.random() * targets.length)];
      if (target) {
        const p = s.pos[target];
        const fromTop = Math.random() < 0.5;
        const x = fromTop ? 40 + Math.random() * (W - 80) : (Math.random() < 0.5 ? -R_BALL : W + R_BALL);
        const y = fromTop ? -R_BALL : 40 + Math.random() * (H - 80);
        const dx = p.x - x, dy = p.y - y;
        const m = Math.hypot(dx, dy) || 1;
        const speed = 240 + Math.min(180, s.elapsed * 5);
        s.balls.push({ x, y, vx: (dx / m) * speed, vy: (dy / m) * speed });
      }
      s.spawnTimer = Math.max(0.4, 1.1 - s.elapsed * 0.015);
    }

    for (const b of s.balls) { b.x += b.vx * ctx.dt; b.y += b.vy * ctx.dt; }
    s.balls = s.balls.filter((b) => b.x > -40 && b.x < W + 40 && b.y > -40 && b.y < H + 40);

    for (const b of s.balls) {
      for (const slot of slots) {
        if (!s.alive[slot] || s.freeze[slot] > 0) continue;
        const p = s.pos[slot];
        if (Math.hypot(p.x - b.x, p.y - b.y) < R_PLAYER + R_BALL) {
          s.hits[slot] += 1;
          s.freeze[slot] = 1.4;
          b.x = -999; // consumir pelota
          if (s.hits[slot] >= MAX_HITS) s.alive[slot] = false;
          break;
        }
      }
    }
    s.balls = s.balls.filter((b) => b.x > -100);

    const alive = slots.filter((slot) => s.alive[slot]);
    if (alive.length <= 1) {
      s.mode = 'over';
      s.winner = alive[0] || null;
      s.message = s.winner ? `¡Gana ${s.winner}!` : 'Empate';
      ctx.emit?.({ t: 'win', winner: s.winner });
    }
  },

  draw(ctx, R) {
    const s = this.state;
    R.clear('#0b0817');

    for (const b of s.balls) {
      R.circle(b.x, b.y, R_BALL + 5, 'rgba(232,80,91,0.25)');
      R.circle(b.x, b.y, R_BALL, '#e8505b');
      R.circle(b.x - 3, b.y - 3, 3, 'rgba(255,255,255,0.7)');
    }

    for (const slot of SLOTS) {
      if (s.alive[slot] === undefined) continue;
      const p = s.pos[slot];
      if (!s.alive[slot]) {
        R.text(`${slot} ✕`, p.x, p.y + 6, { size: 18, color: '#e8505b', align: 'center', weight: 900 });
        continue;
      }
      R.circle(p.x, p.y, R_PLAYER, s.freeze[slot] > 0 ? '#a371f7' : COLORS[slot]);
      ring(R, p.x, p.y, R_PLAYER, s.freeze[slot] > 0 ? '#fff' : 'rgba(255,255,255,0.4)', 2);
      R.text(slot, p.x, p.y - 22, { size: 13, color: COLORS[slot], align: 'center', weight: 800 });
      // vidas / impactos
      for (let i = 0; i < MAX_HITS; i++) {
        R.circle(p.x - 14 + i * 14, p.y + 24, 4, i < MAX_HITS - s.hits[slot] ? COLORS[slot] : 'rgba(255,255,255,0.15)');
      }
    }

    R.text(s.message, W / 2, 44, { size: 28, color: s.mode === 'over' ? '#ffc53d' : '#fff', align: 'center', weight: 900 });
    R.text(`${Math.floor(s.elapsed)}s`, W - 24, 36, { size: 18, color: '#b9a8ff', align: 'right', weight: 800 });
    if (s.mode === 'over') R.text('Pulsá START para revancha', W / 2, 505, { size: 18, color: '#d6d0f0', align: 'center' });
  },
};
export { prisionero };
