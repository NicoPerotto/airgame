/* Ritmo — 1 a 4 jugadores. Las notas caen por cuatro carriles: pulsá el botón justo cuando lleguen a la línea. */
import { SLOTS, COLORS, activeSlots, sampleTaps, restartOnStart } from './common.js';

const W = 960, H = 540;
const LANES = ['actionA', 'actionB', 'up', 'down'];
const LANE_LABEL = { actionA: 'A', actionB: 'B', up: '↑', down: '↓' };
const LANE_COLOR = { actionA: '#ff6fb5', actionB: '#ffc53d', up: '#3d8bfd', down: '#7ee787' };
const LANE_X = { actionA: 300, actionB: 420, up: 540, down: 660 };
const HIT_Y = 430, SPEED = 220, LOOK = 2.2;
const WINDOW = 0.16, PERFECT = 0.06;
const NOTE_COUNT = 56, NOTE_GAP = 0.5;

function makeChart() {
  const notes = [];
  let t = 2.0;
  for (let i = 0; i < NOTE_COUNT; i++) {
    notes.push({ lane: LANES[Math.floor(Math.random() * LANES.length)], t, hitBy: {} });
    t += NOTE_GAP * (Math.random() < 0.25 ? 0.5 : 1);
  }
  return notes;
}

const ritmo = {
  id: 'ritmo',
  name: 'Ritmo',
  blurb: 'Notas que caen por cuatro carriles: pulsá el botón justo al llegar a la línea. 1-4 jugadores.',
  minPlayers: 1,
  maxPlayers: 4,
  seats: SLOTS,
  width: W,
  height: H,

  create() {
    const slots = activeSlots(this);
    const score = {};
    for (const slot of SLOTS) score[slot] = 0;
    return {
      slots,
      notes: makeChart(),
      time: 0,
      score,
      mode: 'play',
      winner: null,
      message: '¡Arranca!',
      _prev: {},
    };
  },

  reset() { this.state = this.create(); },

  update(ctx) {
    const s = this.state;
    const taps = sampleTaps(s, ctx.inputs);
    if (restartOnStart(s, taps, this)) return;
    if (s.mode === 'over') return;

    s.time += ctx.dt;

    for (const slot of s.slots) {
      for (const lane of LANES) {
        if (!taps[slot]?.[lane]) continue;
        // Nota más cercana en ese carril que todavía no fue golpeada por este jugador.
        let best = null;
        for (const n of s.notes) {
          if (n.lane !== lane || n.hitBy[slot]) continue;
          const dt = Math.abs(n.t - s.time);
          if (dt <= WINDOW && (!best || dt < best.dt)) best = { n, dt };
        }
        if (!best) continue;
        best.n.hitBy[slot] = true;
        s.score[slot] += best.dt <= PERFECT ? 3 : 1;
        ctx.emit?.({ t: 'hit', slot });
      }
    }

    const last = s.notes[s.notes.length - 1].t;
    if (s.time > last + 1.5) {
      s.mode = 'over';
      const best = Math.max(...s.slots.map((sl) => s.score[sl]));
      const leaders = s.slots.filter((sl) => s.score[sl] === best);
      s.winner = leaders.length === 1 ? leaders[0] : null;
      s.message = s.winner ? `¡Gana ${s.winner}!` : 'Empate';
      ctx.emit?.({ t: 'win', winner: s.winner });
    }
  },

  draw(ctx, R) {
    const s = this.state;
    R.clear('#0b0817');

    for (const lane of LANES) {
      R.rect(LANE_X[lane] - 40, 60, 80, HIT_Y - 60 + 40, 'rgba(255,255,255,0.03)');
      R.rect(LANE_X[lane] - 40, HIT_Y - 4, 80, 8, LANE_COLOR[lane]);
    }

    for (const n of s.notes) {
      const ahead = n.t - s.time;
      if (ahead < -0.3 || ahead > LOOK) continue;
      const y = HIT_Y - ahead * SPEED;
      R.rect(LANE_X[n.lane] - 30, y - 10, 60, 20, LANE_COLOR[n.lane]);
    }

    LANES.forEach((lane) => {
      R.text(LANE_LABEL[lane], LANE_X[lane], HIT_Y + 60, { size: 30, color: LANE_COLOR[lane], align: 'center', weight: 900 });
    });

    s.slots.forEach((slot, i) => {
      R.text(`${slot}  ${s.score[slot]}`, 40, 110 + i * 40, { size: 26, color: COLORS[slot], weight: 900 });
    });

    R.text(s.message, W / 2, 40, { size: 24, color: '#fff', align: 'center', weight: 900 });
    R.text('A · B · ↑ · ↓ en el momento justo', W / 2, 520, { size: 16, color: '#b9a8ff', align: 'center' });

    if (s.mode === 'over') {
      R.rect(0, 0, W, H, 'rgba(11,8,23,0.78)');
      R.text(s.message, W / 2, H / 2 - 10, { size: 52, color: '#ffc53d', align: 'center', weight: 900 });
      R.text('Pulsá START para revancha', W / 2, H / 2 + 40, { size: 20, color: '#d6d0f0', align: 'center' });
    }
  },
};
export { ritmo };
