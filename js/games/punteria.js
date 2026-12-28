/* Puntería — 1 a 4 jugadores, cada uno en su cuadrante. Mové la mira y A para disparar a los blancos. */
import { SLOTS, COLORS, activeSlots, sampleTaps, restartOnStart, direction, ring } from './common.js';

const W = 960, H = 540;
const QW = 480, QH = 250;
const SPEED = 380;
const GAME_TIME = 45;
const SPAWN_EVERY = 1.1;
const LIFE = 2.4;
const MAX_R = 46, MIN_R = 14;

function quadrant(i) {
  return { x: (i % 2) * QW, y: 30 + Math.floor(i / 2) * QH };
}

const punteria = {
  id: 'punteria',
  name: 'Puntería Relámpago',
  blurb: 'Cada uno en su cuadrante: apuntá con el joystick y A para disparar. 45 segundos. 1-4 jugadores.',
  minPlayers: 1,
  maxPlayers: 4,
  seats: SLOTS,
  width: W,
  height: H,

  create() {
    const slots = activeSlots(this);
    const aim = {}, score = {}, targets = [], spawn = {};
    for (const slot of SLOTS) {
      aim[slot] = { x: 0.5, y: 0.5 };
      score[slot] = 0;
      spawn[slot] = 0.4;
    }
    return {
      slots,
      aim,
      score,
      targets,
      spawn,
      timer: GAME_TIME,
      mode: 'play',
      winner: null,
      message: '¡Disparen!',
      _prev: {},
    };
  },

  reset() { this.state = this.create(); },

  update(ctx) {
    const s = this.state;
    const taps = sampleTaps(s, ctx.inputs);
    if (restartOnStart(s, taps, this)) return;
    if (s.mode === 'over') return;

    s.timer -= ctx.dt;
    if (s.timer <= 0) {
      s.timer = 0;
      s.mode = 'over';
      const best = Math.max(...s.slots.map((sl) => s.score[sl]));
      const leaders = s.slots.filter((sl) => s.score[sl] === best);
      s.winner = leaders.length === 1 ? leaders[0] : null;
      s.message = s.winner ? `¡Gana ${s.winner}!` : 'Empate';
      ctx.emit?.({ t: 'win', winner: s.winner });
      return;
    }

    // Blancos: nacen en cada cuadrante y se achican hasta desaparecer.
    s.targets.forEach((t) => { t.age += ctx.dt; });
    for (let i = s.targets.length - 1; i >= 0; i--) {
      if (s.targets[i].age >= LIFE) s.targets.splice(i, 1);
    }
    for (const slot of s.slots) {
      s.spawn[slot] -= ctx.dt;
      if (s.spawn[slot] <= 0) {
        s.spawn[slot] = SPAWN_EVERY;
        const q = quadrant(s.slots.indexOf(slot));
        s.targets.push({
          slot,
          x: q.x + 60 + Math.random() * (QW - 120),
          y: q.y + 50 + Math.random() * (QH - 100),
          age: 0,
          id: Math.random().toString(36).slice(2),
        });
      }
    }

    // Mira y disparo por jugador.
    for (const slot of s.slots) {
      const q = quadrant(s.slots.indexOf(slot));
      const d = direction(ctx.inputs[slot]);
      const a = s.aim[slot];
      a.x += (d.x * SPEED * ctx.dt) / QW;
      a.y += (d.y * SPEED * ctx.dt) / QH;
      a.x = Math.min(1, Math.max(0, a.x));
      a.y = Math.min(1, Math.max(0, a.y));
      if (!taps[slot]?.actionA) continue;
      const px = q.x + a.x * QW, py = q.y + 30 + a.y * (QH - 40);
      const idx = s.targets.findIndex((t) => t.slot === slot && Math.hypot(t.x - px, t.y - py) <= this.radiusOf(t));
      if (idx >= 0) {
        const t = s.targets[idx];
        s.score[slot] += Math.round(10 + (MAX_R - this.radiusOf(t)));
        s.targets.splice(idx, 1);
        ctx.emit?.({ t: 'hit', slot });
      }
    }
  },

  radiusOf(t) {
    const k = Math.min(1, t.age / LIFE);
    return MAX_R - (MAX_R - MIN_R) * k;
  },

  draw(ctx, R) {
    const s = this.state;
    R.clear('#0b0817');

    s.slots.forEach((slot, i) => {
      const q = quadrant(i);
      R.rect(q.x + 4, q.y + 4, QW - 8, QH - 8, 'rgba(255,255,255,0.03)');
      R.text(`${slot}: ${s.score[slot]}`, q.x + 16, q.y + 40, { size: 22, color: COLORS[slot], weight: 900 });
    });

    for (const t of s.targets) {
      const r = this.radiusOf(t);
      ring(R, t.x, t.y, r, COLORS[t.slot], 4);
      ring(R, t.x, t.y, r * 0.4, COLORS[t.slot], 3);
    }

    s.slots.forEach((slot, i) => {
      const q = quadrant(i);
      const a = s.aim[slot];
      const px = q.x + a.x * QW, py = q.y + 30 + a.y * (QH - 40);
      R.rect(px - 1, py - 14, 2, 28, COLORS[slot]);
      R.rect(px - 14, py - 1, 28, 2, COLORS[slot]);
    });

    R.text(`Tiempo ${Math.ceil(s.timer)}`, W - 20, 24, { size: 20, color: '#b9a8ff', align: 'right', weight: 800 });
    if (s.mode === 'play') R.text(s.message, W / 2, 24, { size: 18, color: '#fff', align: 'center', weight: 900 });

    if (s.mode === 'over') {
      R.rect(0, 0, W, H, 'rgba(11,8,23,0.78)');
      R.text(s.message, W / 2, H / 2 - 10, { size: 52, color: '#ffc53d', align: 'center', weight: 900 });
      R.text('Pulsá START para revancha', W / 2, H / 2 + 40, { size: 20, color: '#d6d0f0', align: 'center' });
    }
  },
};
export { punteria };
