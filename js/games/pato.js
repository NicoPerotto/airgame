/* Pato, Pato, Ganso — 3 a 4 jugadores. */
import { SLOTS, COLORS, activeSlots, sampleTaps, restartOnStart, ring } from './common.js';

const W = 960, H = 540;
const WIN_SCORE = 3, MAX_LIVES = 3;

const pato = {
  id: 'pato',
  name: 'Pato, Pato, Ganso',
  blurb: 'Cuando digan tu nombre ¡GANSO!, tocá A antes de que se acabe el tiempo.',
  minPlayers: 3,
  maxPlayers: 4,
  seats: SLOTS,
  width: W,
  height: H,

  create() {
    const slots = activeSlots(this);
    const score = {}, lives = {};
    for (const slot of SLOTS) {
      score[slot] = 0;
      lives[slot] = slots.includes(slot) ? MAX_LIVES : 0;
    }
    return {
      mode: 'cycle',
      tick: 0,
      timer: 0.4,
      cycleIndex: 0,
      cycleCount: 4 + Math.floor(Math.random() * 5),
      goose: null,
      score,
      lives,
      winner: null,
      message: 'Pato... pato... pato...',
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

    s.timer -= ctx.dt;

    if (s.mode === 'cycle') {
      if (s.timer <= 0) {
        s.cycleCount--;
        if (s.cycleCount <= 0) {
          s.mode = 'goose';
          s.goose = alive[Math.floor(Math.random() * alive.length)];
          s.timer = 1.6;
          s.message = `¡${s.goose} es el GANSO!`;
        } else {
          s.cycleIndex = (s.cycleIndex + 1) % alive.length;
          s.timer = 0.35 + Math.random() * 0.25;
        }
      }
      return;
    }

    if (s.mode === 'goose') {
      const pressed = slots.filter((slot) => taps[slot]?.actionA || taps[slot]?.actionB || taps[slot]?.start);
      if (pressed.includes(s.goose)) {
        s.score[s.goose] = (s.score[s.goose] || 0) + 1;
        s.message = `¡${s.goose} reaccionó a tiempo!`;
        s.mode = 'result';
        s.timer = 0.9;
        if (s.score[s.goose] >= WIN_SCORE) {
          s.mode = 'over';
          s.winner = s.goose;
          s.message = `¡Gana ${s.goose}!`;
          ctx.emit?.({ t: 'win', winner: s.goose });
        }
        return;
      }
      if (s.timer <= 0) {
        s.lives[s.goose] = Math.max(0, s.lives[s.goose] - 1);
        s.message = `¡${s.goose} se quedó dormido!`;
        s.mode = 'result';
        s.timer = 0.9;
        return;
      }
      // si otro aprieta, pierde vida
      for (const slot of pressed) {
        if (slot !== s.goose) s.lives[slot] = Math.max(0, s.lives[slot] - 1);
      }
      return;
    }

    // result
    if (s.timer <= 0) {
      s.mode = 'cycle';
      s.timer = 0.4;
      s.cycleCount = 4 + Math.floor(Math.random() * 5);
      s.goose = null;
      s.message = 'Pato... pato... pato...';
    }
  },

  draw(ctx, R) {
    const s = this.state;
    R.clear('#0b0817');
    const slots = activeSlots(this);
    const alive = slots.filter((slot) => s.lives[slot] > 0);
    const named = s.mode === 'goose' ? s.goose : (alive[s.cycleIndex % alive.length] || '');

    // foco en el nombre actual
    const isGoose = s.mode === 'goose';
    R.circle(W / 2, 215, 110, isGoose ? 'rgba(255,197,61,0.18)' : 'rgba(163,113,247,0.12)');
    ring(R, W / 2, 215, 110, isGoose ? '#ffc53d' : 'rgba(163,113,247,0.5)', 4);
    R.text(isGoose ? '¡GANSO!' : 'pato...', W / 2, 120, { size: 26, color: isGoose ? '#ffc53d' : '#b9a8ff', align: 'center', weight: 900 });
    R.text(named, W / 2, 230, { size: 56, color: isGoose ? '#ffc53d' : '#fff', align: 'center', weight: 900 });

    if (isGoose) {
      R.text(`${Math.max(0, s.timer).toFixed(1)}s`, W / 2, 295, { size: 22, color: '#e8505b', align: 'center', weight: 900 });
    }

    let yy = 390;
    let xx = 100;
    for (const slot of slots) {
      R.text(`${slot}  ${s.score[slot] || 0} pts  ${'●'.repeat(s.lives[slot])}`, xx, yy, {
        size: 17, color: COLORS[slot], weight: 800,
      });
      xx += 220;
    }

    R.text(s.message, W / 2, 470, { size: 22, color: '#d6d0f0', align: 'center', weight: 800 });
    if (s.mode === 'over') {
      R.rect(0, 0, W, H, 'rgba(11,8,23,0.8)');
      R.text(s.message, W / 2, H / 2 - 10, { size: 44, color: '#ffc53d', align: 'center', weight: 900 });
      R.text('Pulsá START para revancha', W / 2, H / 2 + 40, { size: 20, color: '#d6d0f0', align: 'center' });
    }
  },
};
export { pato };
