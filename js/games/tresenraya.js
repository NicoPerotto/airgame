/* Tres en Raya — 2 jugadores por turnos. Navegás con las flechas o el joystick y A marca. */
import { SLOTS, COLORS, sampleTaps, restartOnStart } from './common.js';

const W = 960, H = 540;
const CELL = 130, X0 = 330, Y0 = 60;
const LINES = [[0, 1, 2], [3, 4, 5], [6, 7, 8], [0, 3, 6], [1, 4, 7], [2, 5, 8], [0, 4, 8], [2, 4, 6]];
const MARK = { P1: 'X', P2: 'O' };

const tresenraya = {
  id: 'tresenraya',
  name: 'Tres en Raya',
  blurb: 'Turnos: poné tu marca en tres casillas en línea. 2 jugadores.',
  minPlayers: 2,
  maxPlayers: 2,
  seats: ['P1', 'P2'],
  width: W,
  height: H,

  create() {
    return {
      board: Array(9).fill(null),
      cursor: 4,
      turn: 'P1',
      mode: 'play',
      winner: null,
      line: null,
      message: 'Turno de P1 (X)',
      _prev: {},
    };
  },

  reset() { this.state = this.create(); },

  update(ctx) {
    const s = this.state;
    const taps = sampleTaps(s, ctx.inputs);
    if (restartOnStart(s, taps, this)) return;
    if (s.mode === 'over') return;

    const t = taps[s.turn] || {};
    let col = s.cursor % 3, row = Math.floor(s.cursor / 3);
    if (t.left) col = (col + 2) % 3;
    if (t.right) col = (col + 1) % 3;
    if (t.up) row = (row + 2) % 3;
    if (t.down) row = (row + 1) % 3;
    s.cursor = row * 3 + col;

    if (!t.actionA || s.board[s.cursor]) return;

    s.board[s.cursor] = s.turn;
    const hit = LINES.findIndex((l) => l.every((i) => s.board[i] === s.turn));
    if (hit >= 0) {
      s.mode = 'over';
      s.winner = s.turn;
      s.line = hit;
      s.message = `¡Gana ${s.turn}!`;
      ctx.emit?.({ t: 'win', winner: s.turn });
      return;
    }
    if (s.board.every(Boolean)) {
      s.mode = 'over';
      s.winner = null;
      s.message = 'Empate';
      return;
    }
    s.turn = s.turn === 'P1' ? 'P2' : 'P1';
    s.message = `Turno de ${s.turn} (${MARK[s.turn]})`;
  },

  draw(ctx, R) {
    const s = this.state;
    R.clear('#0b0817');

    for (let i = 1; i <= 2; i++) {
      R.rect(X0 + CELL * i - 2, Y0 + 10, 4, CELL * 3 - 20, '#3a2d66');
      R.rect(X0 + 10, Y0 + CELL * i - 2, CELL * 3 - 20, 4, '#3a2d66');
    }

    for (let i = 0; i < 9; i++) {
      const cx = X0 + (i % 3) * CELL + CELL / 2;
      const cy = Y0 + Math.floor(i / 3) * CELL + CELL / 2;
      if (i === s.cursor && s.mode === 'play') {
        R.rect(cx - 56, cy - 56, 112, 112, 'rgba(255,255,255,0.08)');
      }
      const owner = s.board[i];
      if (owner) {
        const hot = s.line !== null && LINES[s.line].includes(i);
        R.text(MARK[owner], cx, cy + 36, {
          size: 90, color: hot ? '#ffffff' : COLORS[owner], align: 'center', weight: 900,
        });
      }
    }

    R.text(s.message, W / 2, 500, { size: 28, color: '#fff', align: 'center', weight: 900 });
    R.text('P1 = X (rosa) · P2 = O (amarillo)', W / 2, 528, { size: 16, color: '#b9a8ff', align: 'center' });

    if (s.mode === 'over') {
      R.rect(0, 0, W, H, 'rgba(11,8,23,0.6)');
      R.text(s.message, W / 2, H / 2 - 10, { size: 56, color: '#ffc53d', align: 'center', weight: 900 });
      R.text('Pulsá START para revancha', W / 2, H / 2 + 40, { size: 20, color: '#d6d0f0', align: 'center' });
    }
  },
};
export { tresenraya };
