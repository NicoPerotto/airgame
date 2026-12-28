/* Memoria de cartas — 1 a 4 jugadores por turnos. Gana quien más pares encuentra. */
import { SLOTS, COLORS, activeSlots, sampleTaps, restartOnStart, box } from './common.js';

const W = 960, H = 540;
const COLS = 4, ROWS = 3, CW = 150, CH = 130, X0 = 120, Y0 = 60, GAP = 12;
const SYMBOLS = ['★', '♥', '♣', '◆', '▲', '●'];
const SYM_COLORS = ['#ff6fb5', '#ffc53d', '#3d8bfd', '#7ee787', '#ff8a4c', '#b9a8ff'];

function shuffled(n) {
  const a = Array.from({ length: n }, (_, i) => i);
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

const memoria = {
  id: 'memoria',
  name: 'Memoria de Cartas',
  blurb: 'Dá vuelta dos cartas por turno y encontrá los pares. Gana quien junte más. 1-4 jugadores.',
  minPlayers: 1,
  maxPlayers: 4,
  seats: SLOTS,
  width: W,
  height: H,

  create() {
    const slots = activeSlots(this);
    const order = shuffled(12);
    const cards = order.map((k) => ({ sym: Math.floor(k / 2), open: false, done: false }));
    const scores = {};
    for (const slot of SLOTS) scores[slot] = 0;
    return {
      cards,
      cursor: 0,
      turnIdx: 0,
      slots,
      scores,
      flipped: [],
      mode: 'play',
      waitTimer: 0,
      winner: null,
      message: `Turno de ${slots[0]}`,
      _prev: {},
    };
  },

  reset() { this.state = this.create(); },

  update(ctx) {
    const s = this.state;
    const taps = sampleTaps(s, ctx.inputs);
    if (restartOnStart(s, taps, this)) return;
    if (s.mode === 'over') return;

    if (s.mode === 'wait') {
      s.waitTimer -= ctx.dt;
      if (s.waitTimer > 0) return;
      const [a, b] = s.flipped;
      const match = s.cards[a].sym === s.cards[b].sym;
      if (match) {
        s.cards[a].done = s.cards[b].done = true;
        s.scores[s.slots[s.turnIdx]]++;
        s.message = '¡Par! Seguí jugando';
      } else {
        s.cards[a].open = s.cards[b].open = false;
        s.turnIdx = (s.turnIdx + 1) % s.slots.length;
        s.message = `Turno de ${s.slots[s.turnIdx]}`;
      }
      s.flipped = [];
      s.mode = 'play';
      if (s.cards.every((c) => c.done)) {
        const best = Math.max(...s.slots.map((sl) => s.scores[sl]));
        const leaders = s.slots.filter((sl) => s.scores[sl] === best);
        s.mode = 'over';
        s.winner = leaders.length === 1 ? leaders[0] : null;
        s.message = s.winner ? `¡Gana ${s.winner}!` : 'Empate';
        ctx.emit?.({ t: 'win', winner: s.winner });
      }
      return;
    }

    const cur = s.slots[s.turnIdx];
    const t = taps[cur] || {};
    if (!cur) return;
    let col = s.cursor % COLS, row = Math.floor(s.cursor / COLS);
    if (t.left) col = (col + COLS - 1) % COLS;
    if (t.right) col = (col + 1) % COLS;
    if (t.up) row = (row + ROWS - 1) % ROWS;
    if (t.down) row = (row + 1) % ROWS;
    s.cursor = row * COLS + col;

    const card = s.cards[s.cursor];
    if (t.actionA && !card.open && !card.done) {
      card.open = true;
      s.flipped.push(s.cursor);
      if (s.flipped.length === 2) {
        s.mode = 'wait';
        s.waitTimer = 1.0;
      }
    }
  },

  draw(ctx, R) {
    const s = this.state;
    R.clear('#0b0817');

    s.cards.forEach((c, i) => {
      const x = X0 + (i % COLS) * (CW + GAP);
      const y = Y0 + Math.floor(i / COLS) * (CH + GAP);
      const showing = c.open || c.done;
      if (showing) {
        R.rect(x, y, CW, CH, c.done ? 'rgba(255,255,255,0.06)' : 'rgba(255,255,255,0.12)');
        R.text(SYMBOLS[c.sym], x + CW / 2, y + CH / 2 + 22, {
          size: 64, color: c.done ? 'rgba(255,255,255,0.25)' : SYM_COLORS[c.sym], align: 'center', weight: 900,
        });
      } else {
        R.rect(x, y, CW, CH, '#2a1f4d');
        R.text('?', x + CW / 2, y + CH / 2 + 18, { size: 48, color: '#6d5ca8', align: 'center', weight: 900 });
      }
      if (i === s.cursor && s.mode === 'play') box(R, x - 4, y - 4, CW + 8, CH + 8, null, '#ffffff', 3);
    });

    s.slots.forEach((slot, i) => {
      R.text(`${slot}: ${s.scores[slot]}`, 24 + i * 0, 80 + i * 36, {
        size: 22, color: COLORS[slot], weight: 900,
        align: 'left',
      });
    });

    R.text(s.message, W / 2, 500, { size: 26, color: '#fff', align: 'center', weight: 900 });
    R.text('Flechas o joystick para moverte · A para dar vuelta', W / 2, 528, { size: 16, color: '#b9a8ff', align: 'center' });

    if (s.mode === 'over') {
      R.rect(0, 0, W, H, 'rgba(11,8,23,0.78)');
      R.text(s.message, W / 2, H / 2 - 10, { size: 52, color: '#ffc53d', align: 'center', weight: 900 });
      R.text('Pulsá START para revancha', W / 2, H / 2 + 40, { size: 20, color: '#d6d0f0', align: 'center' });
    }
  },
};
export { memoria };
