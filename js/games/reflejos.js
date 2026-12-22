/* Punto Relámpago — Reflejos. 1 a 4 jugadores. */
import { SLOTS, COLORS, activeSlots, sampleTaps, restartOnStart, ring } from './common.js';

const W = 960, H = 540;
const WIN_SCORE = 5;

const reflejos = {
  id: 'reflejos',
  name: 'Punto Relámpago',
  blurb: 'Tocá A apenas aparezca el punto. 1-4 jugadores.',
  minPlayers: 1,
  maxPlayers: 4,
  seats: SLOTS,
  width: W,
  height: H,

  create() {
    return {
      mode: 'countdown',
      tick: 0,
      timer: 1.5,
      score: { P1: 0, P2: 0, P3: 0, P4: 0 },
      target: null,      // {x, y, r}
      active: false,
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
      if (s.timer <= 0) {
        s.mode = 'play';
        // espera aleatoria de 1.2 a 3 s antes de mostrar el punto
        s.timer = 1.2 + Math.random() * 1.8;
        s.message = 'Esperá...';
      }
      return;
    }

    if (!s.active) {
      s.timer -= ctx.dt;
      // si alguien adelanta su botón, vuelve a esperar (falstart)
      if (slots.some((slot) => taps[slot]?.actionA || taps[slot]?.actionB)) {
        s.timer = 1.2 + Math.random() * 1.8;
        s.message = '¡Falso arranque! Esperá...';
        return;
      }
      if (s.timer <= 0) {
        s.active = true;
        s.target = { x: 140 + Math.random() * 680, y: 120 + Math.random() * 300, r: 20 };
        s.message = '¡Ahora!';
      }
      return;
    }

    const scorer = slots.find((slot) => taps[slot]?.actionA || taps[slot]?.actionB);
    if (scorer) {
      s.score[scorer] = (s.score[scorer] || 0) + 1;
      s.active = false;
      s.target = null;
      s.timer = 0.8 + Math.random() * 1.2;
      s.message = `${scorer} anotó (${s.score[scorer]})`;
      if (s.score[scorer] >= WIN_SCORE) {
        s.mode = 'over';
        s.winner = scorer;
        s.message = `¡Gana ${scorer}!`;
        ctx.emit?.({ t: 'win', winner: scorer });
      }
    }
  },

  draw(ctx, R) {
    const s = this.state;
    R.clear('#0b0817');

    // retícula sutil
    R.ctx.strokeStyle = 'rgba(163,113,247,0.08)';
    R.ctx.lineWidth = 2;
    for (let x = 0; x <= W; x += 60) { R.ctx.beginPath(); R.ctx.moveTo(x, 0); R.ctx.lineTo(x, H); R.ctx.stroke(); }
    for (let y = 0; y <= H; y += 60) { R.ctx.beginPath(); R.ctx.moveTo(0, y); R.ctx.lineTo(W, y); R.ctx.stroke(); }

    if (s.target) {
      ring(R, s.target.x, s.target.y, s.target.r + 12, 'rgba(255,111,181,0.55)', 4);
      R.circle(s.target.x, s.target.y, s.target.r, '#ff6fb5');
      R.circle(s.target.x - 5, s.target.y - 5, 5, 'rgba(255,255,255,0.7)');
    }

    R.text('PUNTOS', 24, 36, { size: 18, color: '#b9a8ff', weight: 800 });
    let yy = 68;
    for (const slot of SLOTS) {
      R.text(`${slot}: ${s.score[slot] ?? 0}`, 24, yy, { size: 20, color: COLORS[slot], weight: 800 });
      yy += 30;
    }

    R.text(s.message, W / 2, H / 2 + 120, { size: 34, color: s.active ? '#7ee787' : '#fff', align: 'center', weight: 900 });
    if (s.mode === 'over') {
      R.text('Pulsá START para revancha', W / 2, H / 2 + 165, { size: 20, color: '#d6d0f0', align: 'center' });
    }
  },
};
export { reflejos };
