/* Sillas Musicales — 2 a 4 jugadores. */
import { SLOTS, COLORS, activeSlots, sampleTaps, restartOnStart, ring } from './common.js';

const W = 960, H = 540;
const CX = W / 2, CY = H / 2 + 20;

const sillas = {
  id: 'sillas',
  name: 'Sillas Musicales',
  blurb: 'Bailá con la música y quedate quieto cuando pare. 2-4 jugadores.',
  minPlayers: 2,
  maxPlayers: 4,
  seats: SLOTS,
  width: W,
  height: H,

  create() {
    const slots = activeSlots(this);
    const pos = {
      P1: { x: 320, y: 190 }, P2: { x: 640, y: 190 },
      P3: { x: 320, y: 370 }, P4: { x: 640, y: 370 },
    };
    return {
      mode: 'play',
      tick: 0,
      timer: 3.5,
      dancing: true,
      round: 1,
      alive: Object.fromEntries(slots.map((s) => [s, true])),
      pos,
      winner: null,
      message: '¡Bailá!',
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

    const alive = slots.filter((slot) => s.alive[slot]);
    if (alive.length <= 1) {
      s.mode = 'over';
      s.winner = alive[0] || null;
      s.message = s.winner ? `¡Gana ${s.winner}!` : 'Empate';
      ctx.emit?.({ t: 'win', winner: s.winner });
      return;
    }

    s.timer -= ctx.dt;
    if (s.timer > 0) {
      // durante el baile, los jugadores "bailan" solos alrededor de la pista
      if (s.dancing) {
        for (let i = 0; i < alive.length; i++) {
          const slot = alive[i];
          const a = s.tick * 0.04 + (i * Math.PI * 2) / alive.length;
          s.pos[slot].x = CX + Math.cos(a) * 210;
          s.pos[slot].y = CY + Math.sin(a) * 130;
        }
      } else {
        // fase de quietud: cualquier toque o movimiento elimina
        for (const slot of alive) {
          const inp = ctx.inputs[slot] || {};
          const moved = Math.abs(inp.axisX || 0) > 0.3 || Math.abs(inp.axisY || 0) > 0.3
            || inp.up || inp.down || inp.left || inp.right;
          if (taps[slot]?.actionA || taps[slot]?.actionB || moved) {
            s.alive[slot] = false;
            s.message = `${slot} se movió y quedó afuera`;
          }
        }
      }
      return;
    }

    // cambiar de fase
    s.dancing = !s.dancing;
    s.round += s.dancing ? 1 : 0;
    s.timer = s.dancing ? Math.max(1.8, 3.8 - s.round * 0.35) : 2.2;
    s.message = s.dancing ? '¡Bailá!' : '¡QUIETO!';
  },

  draw(ctx, R) {
    const s = this.state;
    R.clear('#0b0817');

    // pista de baile
    R.circle(CX, CY, 220, 'rgba(163,113,247,0.10)');
    ring(R, CX, CY, 220, s.dancing ? 'rgba(255,111,181,0.45)' : 'rgba(232,80,91,0.65)', 4);
    ring(R, CX, CY, 140, 'rgba(163,113,247,0.18)', 2);

    R.text(s.message, CX, 62, { size: 42, color: s.dancing ? '#ff6fb5' : '#e8505b', align: 'center', weight: 900 });
    R.text(s.timer > 0 ? Math.ceil(s.timer) : '', CX, CY + 20, { size: 76, color: '#fff', align: 'center', weight: 900 });
    R.text(`Ronda ${s.round}`, 24, 36, { size: 18, color: '#b9a8ff', weight: 800 });

    for (const slot of SLOTS) {
      if (s.alive[slot] === undefined) continue;
      const p = s.pos[slot];
      if (s.alive[slot]) {
        R.circle(p.x, p.y, 24, COLORS[slot]);
        ring(R, p.x, p.y, 24, 'rgba(255,255,255,0.35)', 2);
        R.text(slot, p.x, p.y + 5, { size: 14, color: '#0b0817', align: 'center', weight: 900 });
      } else {
        R.text(`${slot} ✕`, p.x, p.y + 6, { size: 18, color: '#e8505b', align: 'center', weight: 900 });
      }
    }

    if (s.mode === 'over') {
      R.circle(CX, CY, 150, 'rgba(11,8,23,0.85)');
      R.text(s.message, CX, CY - 10, { size: 40, color: '#ffc53d', align: 'center', weight: 900 });
      R.text('Pulsá START para revancha', CX, CY + 35, { size: 18, color: '#d6d0f0', align: 'center' });
    }
  },
};
export { sillas };
