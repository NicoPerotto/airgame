/* Pelea de Dedos (Tiro de la Cuerda) — 2 jugadores. */
import { sampleTaps, restartOnStart, ring } from './common.js';

const W = 960, H = 540;
const LEFT = 90, RIGHT = 870, MID = W / 2;

const tiro = {
  id: 'tiro',
  name: 'Pelea de Dedos',
  blurb: 'Apretá A rápido para tirar la cuerda a tu lado. 2 jugadores.',
  minPlayers: 2,
  maxPlayers: 2,
  seats: ['P1', 'P2'],
  width: W,
  height: H,

  create() {
    return {
      mode: 'countdown',
      tick: 0,
      timer: 2,
      pos: MID,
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
      if (s.timer <= 0) { s.mode = 'play'; s.message = '¡Apretá A sin parar!'; }
      return;
    }

    if (taps.P1?.actionA || taps.P1?.actionB) s.pos -= 20;
    if (taps.P2?.actionA || taps.P2?.actionB) s.pos += 20;

    // si nadie aprieta, la cuerda vuelve lentamente al centro
    if (!taps.P1?.actionA && !taps.P1?.actionB && !taps.P2?.actionA && !taps.P2?.actionB) {
      s.pos += (MID - s.pos) * 0.012;
    }
    s.pos = Math.max(LEFT, Math.min(RIGHT, s.pos));

    if (s.pos <= LEFT) {
      s.mode = 'over'; s.winner = 'P1'; s.message = '¡Gana P1!';
      ctx.emit?.({ t: 'win', winner: 'P1' });
    } else if (s.pos >= RIGHT) {
      s.mode = 'over'; s.winner = 'P2'; s.message = '¡Gana P2!';
      ctx.emit?.({ t: 'win', winner: 'P2' });
    }
  },

  draw(ctx, R) {
    const s = this.state;
    R.clear('#0b0817');

    // zonas de victoria
    R.rect(0, 200, LEFT, 140, 'rgba(255,111,181,0.25)');
    R.rect(RIGHT, 200, W - RIGHT, 140, 'rgba(255,197,61,0.25)');

    // cuerda
    R.line(LEFT, 270, RIGHT, 270, 'rgba(255,255,255,0.25)', 10);
    R.line(MID, 220, MID, 320, 'rgba(255,255,255,0.15)', 3);

    // marcador central
    R.circle(s.pos, 270, 26, '#fff');
    ring(R, s.pos, 270, 26, s.pos < MID ? '#ff6fb5' : '#ffc53d', 5);
    R.text('P1', LEFT / 2, 278, { size: 28, color: '#ff6fb5', align: 'center', weight: 900 });
    R.text('P2', RIGHT + (W - RIGHT) / 2, 278, { size: 28, color: '#ffc53d', align: 'center', weight: 900 });

    R.text(s.message, MID, 90, { size: 34, color: s.mode === 'over' ? '#ffc53d' : '#fff', align: 'center', weight: 900 });
    if (s.mode === 'countdown') R.text(Math.ceil(s.timer), MID, 150, { size: 60, color: '#b9a8ff', align: 'center', weight: 900 });
    if (s.mode === 'over') R.text('Pulsá START para revancha', MID, 140, { size: 20, color: '#d6d0f0', align: 'center' });
  },
};
export { tiro };
