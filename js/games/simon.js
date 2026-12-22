/* Simon Dice (Secuencia de Colores) — 1 a 4 jugadores. */
import { SLOTS, COLORS, activeSlots, sampleTaps, restartOnStart, box } from './common.js';

const W = 960, H = 540;
const KEYS = ['A', 'B', 'UP', 'DOWN'];
const KEY_COLORS = { A: '#ff6fb5', B: '#ffc53d', UP: '#3d8bfd', DOWN: '#7ee787' };
const PADS = {
  A: { x: 330, y: 210 },
  B: { x: 510, y: 210 },
  UP: { x: 330, y: 340 },
  DOWN: { x: 510, y: 340 },
};
const MAX_LIVES = 3;

function readKey(taps) {
  if (taps?.actionA) return 'A';
  if (taps?.actionB) return 'B';
  if (taps?.up) return 'UP';
  if (taps?.down) return 'DOWN';
  return null;
}

const simon = {
  id: 'simon',
  name: 'Simon Dice',
  blurb: 'Repetí la secuencia: A rosa, B amarillo, arriba azul, abajo verde.',
  minPlayers: 1,
  maxPlayers: 4,
  seats: SLOTS,
  width: W,
  height: H,

  create() {
    const slots = activeSlots(this);
    const progress = {}, lives = {};
    for (const slot of SLOTS) { progress[slot] = 0; lives[slot] = slots.includes(slot) ? MAX_LIVES : 0; }
    return {
      mode: 'show',
      tick: 0,
      phaseTimer: 0.6,
      seq: [KEYS[Math.floor(Math.random() * KEYS.length)]],
      showIndex: -1,
      showOn: false,
      progress,
      lives,
      winner: null,
      message: 'Mirá la secuencia',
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

    const alive = slots.filter((slot) => s.lives[slot] > 0);
    if (alive.length <= 1) {
      s.mode = 'over';
      s.winner = alive[0] || null;
      s.message = s.winner ? `¡Gana ${s.winner}!` : 'Empate';
      ctx.emit?.({ t: 'win', winner: s.winner });
      return;
    }

    if (s.mode === 'show') {
      s.phaseTimer -= ctx.dt;
      if (s.phaseTimer <= 0) {
        if (s.showIndex < s.seq.length - 1) {
          s.showIndex++;
          s.showOn = true;
          s.phaseTimer = 0.5;
        } else if (s.showOn) {
          s.showOn = false;
          s.phaseTimer = 0.25;
        } else {
          s.mode = 'input';
          s.message = '¡Repetí!';
          for (const slot of slots) s.progress[slot] = 0;
        }
      }
      return;
    }

    // fase de input: todos juegan al mismo tiempo
    for (const slot of alive) {
      const key = readKey(taps[slot]);
      if (!key) continue;
      if (key === s.seq[s.progress[slot]]) {
        s.progress[slot]++;
        if (s.progress[slot] >= s.seq.length) {
          s.seq.push(KEYS[Math.floor(Math.random() * KEYS.length)]);
          if (s.seq.length <= 12) {
            s.mode = 'show';
            s.showIndex = -1;
            s.showOn = false;
            s.phaseTimer = 0.6;
            s.message = '¡Bien! Nueva ronda';
            return;
          }
          // secuencia máxima: gana quien más lejos llegó
          s.mode = 'over';
          s.winner = alive[0];
          s.message = `¡Gana ${s.winner}!`;
          ctx.emit?.({ t: 'win', winner: s.winner });
          return;
        }
      } else {
        s.lives[slot] = Math.max(0, s.lives[slot] - 1);
        s.progress[slot] = 0;
        s.message = `${slot} se equivocó`;
        if (s.lives[slot] === 0) s.message = `${slot} quedó afuera`;
        ctx.emit?.({ t: 'miss', slot });
      }
    }
  },

  draw(ctx, R) {
    const s = this.state;
    R.clear('#0b0817');
    const slots = activeSlots(this);

    // 4 pads
    const lit = s.mode === 'show' && s.showOn ? s.seq[s.showIndex] : null;
    for (const key of KEYS) {
      const p = PADS[key];
      R.rect(p.x, p.y, 150, 100, lit === key ? KEY_COLORS[key] : 'rgba(255,255,255,0.08)');
      box(R, p.x, p.y, 150, 100, null, KEY_COLORS[key], 3);
      R.text(key === 'UP' ? '↑' : key === 'DOWN' ? '↓' : key, p.x + 75, p.y + 62, {
        size: 36, color: lit === key ? '#0b0817' : KEY_COLORS[key], align: 'center', weight: 900,
      });
    }

    R.text(`Ronda ${Math.max(1, s.seq.length)}`, W - 24, 40, { size: 20, color: '#b9a8ff', align: 'right', weight: 800 });
    R.text(s.message, 800, 245, { size: 24, color: '#fff', align: 'center', weight: 900 });

    let yy = 100;
    for (const slot of slots) {
      R.text(`${slot}: ${'●'.repeat(s.lives[slot])}${'○'.repeat(MAX_LIVES - s.lives[slot])}`, 740, yy, {
        size: 18, color: COLORS[slot], weight: 800,
      });
      yy += 32;
    }

    R.text('A rosa · B amarillo · ↑ azul · ↓ verde', W / 2, 500, { size: 17, color: '#b9a8ff', align: 'center' });
    if (s.mode === 'over') {
      R.rect(0, 0, W, H, 'rgba(11,8,23,0.78)');
      R.text(s.message, W / 2, H / 2 - 10, { size: 44, color: '#ffc53d', align: 'center', weight: 900 });
      R.text('Pulsá START para revancha', W / 2, H / 2 + 40, { size: 20, color: '#d6d0f0', align: 'center' });
    }
  },
};
export { simon };
