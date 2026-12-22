/* King of the Hill — 2 a 4 jugadores. */
import { SLOTS, COLORS, activeSlots, sampleTaps, restartOnStart, direction, ring } from './common.js';

const W = 960, H = 540;
const HILL_X = W / 2, HILL_Y = H / 2, HILL_R = 105;
const SPAWN = {
  P1: { x: 200, y: 270 }, P2: { x: 760, y: 270 },
  P3: { x: 480, y: 110 }, P4: { x: 480, y: 430 },
};
const R_PLAYER = 16, SPEED = 200, GOAL = 100;

const hill = {
  id: 'hill',
  name: 'King of the Hill',
  blurb: 'Quedate en la zona dorada y empujá a los demás. 2-4 jugadores.',
  minPlayers: 2,
  maxPlayers: 4,
  seats: SLOTS,
  width: W,
  height: H,

  create() {
    const slots = activeSlots(this);
    const pos = {}, vel = {}, score = {}, dash = {};
    for (const slot of SLOTS) {
      pos[slot] = { ...SPAWN[slot] };
      vel[slot] = { x: 0, y: 0 };
      score[slot] = 0;
      dash[slot] = 0;
    }
    return {
      mode: 'countdown',
      tick: 0,
      timer: 2,
      pos, vel, score, dash,
      winner: null,
      message: 'Preparate...',
      _prev: {},
    };
  },

  reset() { this.state = this.create(); },

  update(ctx) {
    const s = this.state;
    const taps = sampleTaps(s, ctx.inputs);
    const slots = activeSlots(this);
    s.tick++;

    if (restartOnStart(s, taps, this)) return;
    if (s.mode === 'over') return;

    if (s.mode === 'countdown') {
      s.timer -= ctx.dt;
      if (s.timer <= 0) { s.mode = 'play'; s.message = ''; }
      return;
    }

    for (const slot of slots) {
      const d = direction(ctx.inputs[slot]);
      s.dash[slot] = Math.max(0, s.dash[slot] - ctx.dt);
      if ((taps[slot]?.actionA || taps[slot]?.actionB) && s.dash[slot] <= 0) {
        s.dash[slot] = 0.7;
      }
      const boost = s.dash[slot] > 0.45 ? 1.9 : 1;
      s.vel[slot].x = d.x * SPEED * boost;
      s.vel[slot].y = d.y * SPEED * boost;
      const p = s.pos[slot];
      p.x = Math.max(R_PLAYER, Math.min(W - R_PLAYER, p.x + s.vel[slot].x * ctx.dt));
      p.y = Math.max(R_PLAYER, Math.min(H - R_PLAYER, p.y + s.vel[slot].y * ctx.dt));
    }

    // empujón entre jugadores
    for (let i = 0; i < slots.length; i++) {
      for (let j = i + 1; j < slots.length; j++) {
        const a = slots[i], b = slots[j];
        const pa = s.pos[a], pb = s.pos[b];
        const dx = pb.x - pa.x, dy = pb.y - pa.y;
        const dist = Math.hypot(dx, dy) || 0.01;
        const min = R_PLAYER * 2;
        if (dist < min) {
          const push = (min - dist) / 2 + (s.dash[a] > 0.45 ? 8 : 0);
          const nx = dx / dist, ny = dy / dist;
          if (s.dash[a] > 0.45 && s.dash[b] <= 0.45) {
            pb.x = Math.min(W - R_PLAYER, pb.x + nx * push * 2);
            pb.y = Math.min(H - R_PLAYER, pb.y + ny * push * 2);
          } else if (s.dash[b] > 0.45 && s.dash[a] <= 0.45) {
            pa.x = Math.max(R_PLAYER, pa.x - nx * push * 2);
            pa.y = Math.max(R_PLAYER, pa.y - ny * push * 2);
          } else {
            pa.x -= nx * push; pa.y -= ny * push;
            pb.x += nx * push; pb.y += ny * push;
          }
        }
      }
    }

    // sumar puntos a quien está en la colina
    for (const slot of slots) {
      const p = s.pos[slot];
      if (Math.hypot(p.x - HILL_X, p.y - HILL_Y) <= HILL_R) {
        s.score[slot] += 12 * ctx.dt;
        if (s.score[slot] >= GOAL) {
          s.score[slot] = GOAL;
          s.mode = 'over';
          s.winner = slot;
          s.message = `¡Gana ${slot}!`;
          ctx.emit?.({ t: 'win', winner: slot });
          return;
        }
      }
    }
  },

  draw(ctx, R) {
    const s = this.state;
    R.clear('#0b0817');

    // colina dorada
    R.circle(HILL_X, HILL_Y, HILL_R, 'rgba(255,197,61,0.16)');
    ring(R, HILL_X, HILL_Y, HILL_R, '#ffc53d', 4);
    ring(R, HILL_X, HILL_Y, HILL_R * 0.6, 'rgba(255,197,61,0.25)', 2);
    R.text('REY', HILL_X, HILL_Y + 8, { size: 26, color: 'rgba(255,197,61,0.35)', align: 'center', weight: 900 });

    // marcador
    R.text('PUNTOS', 24, 36, { size: 18, color: '#b9a8ff', weight: 800 });
    let yy = 66;
    for (const slot of SLOTS) {
      if (s.score[slot] === undefined) continue;
      R.text(`${slot}: ${Math.floor(s.score[slot])}/${GOAL}`, 24, yy, { size: 19, color: COLORS[slot], weight: 800 });
      yy += 30;
    }

    for (const slot of SLOTS) {
      if (s.pos[slot] === undefined) continue;
      const p = s.pos[slot];
      R.circle(p.x, p.y, R_PLAYER, COLORS[slot]);
      ring(R, p.x, p.y, R_PLAYER, s.dash[slot] > 0.45 ? '#fff' : 'rgba(255,255,255,0.35)', s.dash[slot] > 0.45 ? 4 : 2);
      R.text(slot, p.x, p.y + 5, { size: 13, color: '#0b0817', align: 'center', weight: 900 });
    }

    R.text('Joystick: mover · A: empujón', W / 2, 505, { size: 16, color: '#b9a8ff', align: 'center' });
    if (s.mode === 'over') {
      R.circle(W / 2, H / 2, 160, 'rgba(11,8,23,0.88)');
      R.text(s.message, W / 2, H / 2 - 10, { size: 42, color: '#ffc53d', align: 'center', weight: 900 });
      R.text('Pulsá START para revancha', W / 2, H / 2 + 36, { size: 18, color: '#d6d0f0', align: 'center' });
    }
  },
};
export { hill };
