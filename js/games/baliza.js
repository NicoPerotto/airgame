/* Supervivencia de la Baliza — 1 a 4 jugadores. */
import { SLOTS, COLORS, activeSlots, sampleTaps, restartOnStart, direction, ring } from './common.js';

const W = 960, H = 540;
const CX = W / 2, CY = H / 2;
const SPAWN = {
  P1: { x: 330, y: 200 }, P2: { x: 630, y: 200 },
  P3: { x: 330, y: 340 }, P4: { x: 630, y: 340 },
};
const SPEED = 250;

const baliza = {
  id: 'baliza',
  name: 'Supervivencia de la Baliza',
  blurb: 'Quedate dentro del círculo que se encoge. 1-4 jugadores.',
  minPlayers: 1,
  maxPlayers: 4,
  seats: SLOTS,
  width: W,
  height: H,

  create() {
    const slots = activeSlots(this);
    const pos = {}, vel = {}, alive = {};
    for (const slot of SLOTS) {
      pos[slot] = { ...SPAWN[slot] };
      vel[slot] = { x: 0, y: 0 };
      alive[slot] = slots.includes(slot);
    }
    return {
      mode: 'countdown',
      tick: 0,
      timer: 2,
      cx: CX, cy: CY,
      radius: 300,
      pos, vel, alive,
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
      if (s.timer <= 0) { s.mode = 'play'; s.message = '¡Quedate adentro!'; }
      return;
    }

    const slots = activeSlots(this);
    for (const slot of slots) {
      if (!s.alive[slot]) continue;
      const d = direction(ctx.inputs[slot]);
      s.vel[slot].x = d.x * SPEED;
      s.vel[slot].y = d.y * SPEED;
      s.pos[slot].x += s.vel[slot].x * ctx.dt;
      s.pos[slot].y += s.vel[slot].y * ctx.dt;
    }

    // la zona segura se encoge
    s.radius = Math.max(35, s.radius - 12 * ctx.dt);

    const alive = [];
    for (const slot of slots) {
      if (!s.alive[slot]) continue;
      const p = s.pos[slot];
      if (Math.hypot(p.x - s.cx, p.y - s.cy) > s.radius) {
        s.alive[slot] = false;
      } else alive.push(slot);
    }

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

    // zona segura
    R.circle(s.cx, s.cy, s.radius, 'rgba(255,111,181,0.14)');
    ring(R, s.cx, s.cy, s.radius, '#ff6fb5', 4);
    ring(R, s.cx, s.cy, Math.max(4, s.radius - 8), 'rgba(255,111,181,0.25)', 1);

    for (const slot of SLOTS) {
      if (s.alive[slot] === undefined) continue;
      const p = s.pos[slot];
      if (s.alive[slot]) {
        R.circle(p.x, p.y, 13, COLORS[slot]);
        ring(R, p.x, p.y, 13, 'rgba(255,255,255,0.45)', 2);
        R.text(slot, p.x, p.y - 20, { size: 13, color: COLORS[slot], align: 'center', weight: 800 });
      } else {
        R.text(`${slot} ✕`, p.x, p.y, { size: 18, color: '#e8505b', align: 'center', weight: 900 });
      }
    }

    R.text(s.message, W / 2, 44, { size: 28, color: s.mode === 'over' ? '#ffc53d' : '#fff', align: 'center', weight: 900 });
    R.text(`Radio ${Math.round(s.radius)}`, 24, 36, { size: 16, color: '#b9a8ff', weight: 700 });
    if (s.mode === 'over') R.text('Pulsá START para revancha', W / 2, 505, { size: 18, color: '#d6d0f0', align: 'center' });
  },
};
export { baliza };
