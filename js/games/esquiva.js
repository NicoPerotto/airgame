/* Carrera de Obstáculos (Esquiva) — 1 a 4 jugadores. */
import { SLOTS, COLORS, activeSlots, sampleTaps, restartOnStart, direction, ring, box } from './common.js';

const W = 960, H = 540;
const SPAWN = {
  P1: { x: 200, y: 420 }, P2: { x: 420, y: 420 },
  P3: { x: 560, y: 420 }, P4: { x: 780, y: 420 },
};
const R_PLAYER = 13;
const SPEED = 260;

const esquiva = {
  id: 'esquiva',
  name: 'Carrera de Obstáculos',
  blurb: 'Esquivá los bloques que caen con el joystick. 1-4 jugadores.',
  minPlayers: 1,
  maxPlayers: 4,
  seats: SLOTS,
  width: W,
  height: H,

  create() {
    const slots = activeSlots(this);
    const pos = {}, alive = {};
    for (const slot of SLOTS) {
      pos[slot] = { ...SPAWN[slot] };
      alive[slot] = slots.includes(slot);
    }
    return {
      mode: 'countdown',
      tick: 0,
      timer: 2,
      pos, alive,
      blocks: [],
      spawnTimer: 0.5,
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
      if (s.timer <= 0) { s.mode = 'play'; s.message = '¡Esquivá!'; }
      return;
    }

    s.elapsed += ctx.dt;
    const slots = activeSlots(this);

    for (const slot of slots) {
      if (!s.alive[slot]) continue;
      const d = direction(ctx.inputs[slot]);
      const p = s.pos[slot];
      p.x = Math.max(R_PLAYER, Math.min(W - R_PLAYER, p.x + d.x * SPEED * ctx.dt));
      p.y = Math.max(R_PLAYER, Math.min(H - R_PLAYER, p.y + d.y * SPEED * ctx.dt));
    }

    // generar bloques, cada vez un poco más rápido
    s.spawnTimer -= ctx.dt;
    if (s.spawnTimer <= 0) {
      const b = {
        x: 30 + Math.random() * (W - 130),
        y: -40,
        w: 40 + Math.random() * 70,
        h: 26,
        vy: 180 + Math.min(240, s.elapsed * 8) + Math.random() * 90,
      };
      s.blocks.push(b);
      s.spawnTimer = Math.max(0.22, 0.65 - s.elapsed * 0.012);
    }

    for (const b of s.blocks) b.y += b.vy * ctx.dt;
    s.blocks = s.blocks.filter((b) => b.y < H + 40);

    for (const slot of slots) {
      if (!s.alive[slot]) continue;
      const p = s.pos[slot];
      if (s.blocks.some((b) => p.x + R_PLAYER > b.x && p.x - R_PLAYER < b.x + b.w
        && p.y + R_PLAYER > b.y && p.y - R_PLAYER < b.y + b.h)) {
        s.alive[slot] = false;
      }
    }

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

    for (const b of s.blocks) {
      box(R, b.x, b.y, b.w, b.h, '#e8505b', '#ff9aa2', 2);
      R.rect(b.x + 4, b.y + 4, b.w - 8, 5, 'rgba(255,255,255,0.25)');
    }

    for (const slot of SLOTS) {
      if (s.alive[slot] === undefined) continue;
      const p = s.pos[slot];
      if (s.alive[slot]) {
        R.circle(p.x, p.y, R_PLAYER, COLORS[slot]);
        ring(R, p.x, p.y, R_PLAYER, 'rgba(255,255,255,0.5)', 2);
        R.text(slot, p.x, p.y - 20, { size: 13, color: COLORS[slot], align: 'center', weight: 800 });
      } else {
        R.text(`${slot} ✕`, p.x, p.y + 6, { size: 18, color: '#e8505b', align: 'center', weight: 900 });
      }
    }

    R.text(s.message, W / 2, 44, { size: 28, color: s.mode === 'over' ? '#ffc53d' : '#fff', align: 'center', weight: 900 });
    R.text(`${Math.floor(s.elapsed)}s`, W - 24, 36, { size: 18, color: '#b9a8ff', align: 'right', weight: 800 });
    if (s.mode === 'over') R.text('Pulsá START para revancha', W / 2, 505, { size: 18, color: '#d6d0f0', align: 'center' });
  },
};
export { esquiva };
