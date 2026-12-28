/* Bomba Caliente — 2 a 4 jugadores. La bomba pasa de mano en mano; explota en quien la tiene. */
import { SLOTS, COLORS, activeSlots, sampleTaps, restartOnStart, ring } from './common.js';

const W = 960, H = 540;
const CX = W / 2, CY = 270, RING_R = 180;

function fuseTime() { return 6 + Math.random() * 4; }

const bomba = {
  id: 'bomba',
  name: 'Bomba Caliente',
  blurb: 'Pasá la bomba con A antes de que explote en tus manos. Último en pie gana. 2-4 jugadores.',
  minPlayers: 2,
  maxPlayers: 4,
  seats: SLOTS,
  width: W,
  height: H,

  create() {
    const slots = activeSlots(this);
    const alive = {};
    for (const slot of SLOTS) alive[slot] = slots.includes(slot);
    return {
      slots,
      alive,
      holder: slots[0],
      fuse: fuseTime(),
      boom: 0,
      mode: 'play',
      winner: null,
      message: `${slots[0]} tiene la bomba`,
      _prev: {},
    };
  },

  reset() { this.state = this.create(); },

  nextAlive(s, from) {
    const list = s.slots.filter((sl) => s.alive[sl]);
    const i = list.indexOf(from);
    return list[(i + 1) % list.length];
  },

  update(ctx) {
    const s = this.state;
    const taps = sampleTaps(s, ctx.inputs);
    if (restartOnStart(s, taps, this)) return;
    if (s.mode === 'over') return;

    if (s.boom > 0) s.boom = Math.max(0, s.boom - ctx.dt);

    // Pasar la bomba: el que la tiene pulsa A.
    if (taps[s.holder]?.actionA) {
      s.holder = this.nextAlive(s, s.holder);
      s.message = `${s.holder} recibe la bomba`;
    }

    s.fuse -= ctx.dt;
    if (s.fuse > 0) return;

    // Explosión: el que la tiene queda afuera.
    const victim = s.holder;
    s.alive[victim] = false;
    s.boom = 1.2;
    ctx.emit?.({ t: 'miss', slot: victim });
    const left = s.slots.filter((sl) => s.alive[sl]);
    if (left.length <= 1) {
      s.mode = 'over';
      s.winner = left[0] || null;
      s.message = s.winner ? `¡Gana ${s.winner}!` : 'Empate';
      ctx.emit?.({ t: 'win', winner: s.winner });
      return;
    }
    s.holder = this.nextAlive(s, victim);
    s.fuse = fuseTime();
    s.message = `¡Boom! ${victim} quedó afuera`;
  },

  draw(ctx, R) {
    const s = this.state;
    R.clear(s.boom > 0 ? '#3a0f1f' : '#0b0817');

    const n = s.slots.length;
    s.slots.forEach((slot, i) => {
      const a = -Math.PI / 2 + (i / n) * Math.PI * 2;
      const x = CX + Math.cos(a) * RING_R;
      const y = CY + Math.sin(a) * RING_R;
      const out = !s.alive[slot];
      R.rect(x - 56, y - 40, 112, 80, out ? 'rgba(255,255,255,0.04)' : 'rgba(255,255,255,0.1)');
      if (slot === s.holder && s.mode === 'play') ring(R, x, y, 60, '#ff8a4c', 4);
      R.text(slot, x, y - 4, { size: 30, color: out ? '#555' : COLORS[slot], align: 'center', weight: 900 });
      R.text(out ? 'afuera' : (slot === s.holder ? 'BOMBA' : ''), x, y + 28, {
        size: 16, color: out ? '#777' : '#ff8a4c', align: 'center', weight: 800,
      });
    });

    const pct = Math.max(0, s.fuse / 10);
    R.text('💣', CX, CY + 16, { size: 90, color: '#ffc53d', align: 'center' });
    R.rect(CX - 120, CY + 60, 240 * pct, 10, pct < 0.3 ? '#ff4d6d' : '#ffc53d');

    R.text(s.message, CX, 500, { size: 26, color: '#fff', align: 'center', weight: 900 });
    R.text('Pasá con A · el que tiene la bomba cuando explota queda afuera', CX, 528, {
      size: 16, color: '#b9a8ff', align: 'center',
    });

    if (s.mode === 'over') {
      R.rect(0, 0, W, H, 'rgba(11,8,23,0.78)');
      R.text(s.message, CX, H / 2 - 10, { size: 52, color: '#ffc53d', align: 'center', weight: 900 });
      R.text('Pulsá START para revancha', CX, H / 2 + 40, { size: 20, color: '#d6d0f0', align: 'center' });
    }
  },
};
export { bomba };
