/* Carrera de Tortugas — 2 a 4 jugadores. */
import { SLOTS, COLORS, activeSlots, sampleTaps, restartOnStart, ring } from './common.js';

const W = 960, H = 540;
const START_X = 60, FINISH_X = 870;
const LANE_Y = { P1: 130, P2: 220, P3: 310, P4: 400 };

const tortugas = {
  id: 'tortugas',
  name: 'Carrera de Tortugas',
  blurb: 'Mantené A o B para avanzar, soltá para frenar. 2-4 jugadores.',
  minPlayers: 2,
  maxPlayers: 4,
  seats: SLOTS,
  width: W,
  height: H,

  create() {
    const active = activeSlots(this);
    const x = {}, speed = {};
    for (const slot of SLOTS) { x[slot] = START_X; speed[slot] = 0; }
    return {
      mode: 'countdown',
      tick: 0,
      timer: 2,
      active,
      x,
      speed,
      finishX: FINISH_X,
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
      if (s.timer <= 0) { s.mode = 'play'; s.message = '¡Ya! Mantén A o B'; }
      return;
    }

    for (const slot of s.active) {
      const inp = ctx.inputs[slot] || {};
      if (inp.actionA || inp.actionB) {
        s.speed[slot] = Math.min(260, s.speed[slot] + 900 * ctx.dt);
      } else {
        s.speed[slot] = Math.max(0, s.speed[slot] - 700 * ctx.dt);
      }
      s.x[slot] += s.speed[slot] * ctx.dt;
      if (s.x[slot] >= s.finishX) {
        s.x[slot] = s.finishX;
        s.mode = 'over';
        s.winner = slot;
        s.message = `¡Gana ${slot}!`;
        ctx.emit?.({ t: 'win', winner: slot });
        return;
      }
    }
  },

  draw(ctx, R) {
    const s = this.state;
    R.clear('#0d1b2a');

    // pistas
    for (const slot of s.active) {
      const y = LANE_Y[slot];
      R.rect(START_X, y - 24, s.finishX - START_X, 48, 'rgba(255,255,255,0.04)');
      R.line(START_X, y + 24, s.finishX, y + 24, 'rgba(255,255,255,0.10)', 1);
    }

    // meta a cuadros
    for (let y = 60; y < 460; y += 20) {
      R.rect(s.finishX, y, 14, 20, (Math.floor(y / 20) % 2) ? '#ffc53d' : '#fff');
    }
    R.text('META', s.finishX + 7, 48, { size: 18, color: '#ffc53d', align: 'center', weight: 900 });

    // tortugas
    for (const slot of s.active) {
      const x = s.x[slot], y = LANE_Y[slot];
      R.circle(x, y, 17, COLORS[slot]);
      ring(R, x, y, 17, 'rgba(255,255,255,0.35)', 2);
      R.circle(x + 10, y - 8, 5, COLORS[slot]); // cabeza
      R.text(slot, x, y + 5, { size: 13, color: '#0b0817', align: 'center', weight: 900 });
    }

    R.text(s.message, W / 2, 40, { size: 30, color: s.mode === 'over' ? '#ffc53d' : '#fff', align: 'center', weight: 900 });
    if (s.mode === 'over') {
      R.text('Pulsá START para revancha', W / 2, 500, { size: 20, color: '#d6d0f0', align: 'center' });
    }
  },
};
export { tortugas };
