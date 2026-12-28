/* Apilá — duelo 1 contra 1. Cada uno tiene su tablero con dominós y piezas en ángulo: completá filas y no dejes que llegue arriba. */
import { SLOTS, COLORS, sampleTaps, restartOnStart } from './common.js';

const W = 960, H = 540;
const COLS = 8, ROWS = 14, CELL = 26;
const BOARD_Y = 96;
const BOARDS = { P1: 120, P2: 600 };
const FALL = 0.7;
const SHAPES = [
  [[0, 0], [1, 0]],            // dominó horizontal
  [[0, 0], [0, 1]],            // dominó vertical
  [[0, 0], [0, 1], [1, 1]],    // ángulo
  [[0, 0], [1, 0], [0, 1]],    // esquina
];
const PIECE_COLOR = ['#ff6fb5', '#ffc53d', '#3d8bfd', '#7ee787'];

function normalize(cells) {
  const mx = Math.min(...cells.map((c) => c[0]));
  const my = Math.min(...cells.map((c) => c[1]));
  return cells.map(([x, y]) => [x - mx, y - my]);
}

function rotate(cells) {
  return normalize(cells.map(([x, y]) => [-y, x]));
}

function emptyBoard() {
  return Array.from({ length: ROWS }, () => Array(COLS).fill(null));
}

function spawn(kind) {
  const k = Math.floor(Math.random() * SHAPES.length);
  return { cells: SHAPES[k], color: PIECE_COLOR[k], x: 3, y: -1, fall: FALL, kind };
}

function fits(board, cells, x, y) {
  return cells.every(([dx, dy]) => {
    const gx = x + dx, gy = y + dy;
    if (gx < 0 || gx >= COLS || gy >= ROWS) return false;
    return gy < 0 || !board[gy][gx];
  });
}

const apila = {
  id: 'apila',
  name: 'Apilá',
  blurb: 'Duelo: completá filas con dominós y piezas en ángulo. Quien llene su tablero primero pierde. 2 jugadores.',
  minPlayers: 2,
  maxPlayers: 2,
  seats: ['P1', 'P2'],
  width: W,
  height: H,

  create() {
    const players = {};
    for (const slot of ['P1', 'P2']) {
      players[slot] = { board: emptyBoard(), piece: null, lines: 0, alive: true, _pre: null };
      players[slot].piece = spawn(slot);
    }
    return { players, mode: 'play', winner: null, message: '¡A apilar!', _prev: {} };
  },

  reset() { this.state = this.create(); },

  lock(p) {
    const { cells, x, y, color } = p.piece;
    for (const [dx, dy] of cells) {
      const gy = y + dy;
      if (gy >= 0) p.board[gy][x + dx] = color;
    }
    let cleared = 0;
    for (let r = ROWS - 1; r >= 0; r--) {
      if (p.board[r].every(Boolean)) {
        p.board.splice(r, 1);
        p.board.unshift(Array(COLS).fill(null));
        cleared++;
        r++;
      }
    }
    p.lines += cleared;
    p.piece = spawn();
    if (!fits(p.board, p.piece.cells, p.piece.x, p.piece.y)) p.alive = false;
  },

  update(ctx) {
    const s = this.state;
    const taps = sampleTaps(s, ctx.inputs);
    if (restartOnStart(s, taps, this)) return;
    if (s.mode === 'over') return;

    for (const slot of ['P1', 'P2']) {
      const p = s.players[slot];
      if (!p.alive) continue;
      const t = taps[slot] || {};
      const pc = p.piece;

      if (t.left && fits(p.board, pc.cells, pc.x - 1, pc.y)) pc.x--;
      if (t.right && fits(p.board, pc.cells, pc.x + 1, pc.y)) pc.x++;
      if (t.up) {
        const r = rotate(pc.cells);
        if (fits(p.board, r, pc.x, pc.y)) pc.cells = r;
      }

      // Caída: suave con abajo, dura con A.
      if (t.actionA) {
        while (fits(p.board, pc.cells, pc.x, pc.y + 1)) pc.y++;
        this.lock(p);
        continue;
      }
      if (t.down && fits(p.board, pc.cells, pc.x, pc.y + 1)) pc.y++;

      pc.fall -= ctx.dt;
      if (pc.fall <= 0) {
        pc.fall = FALL;
        if (fits(p.board, pc.cells, pc.x, pc.y + 1)) pc.y++;
        else this.lock(p);
      }
    }

    const [a, b] = [s.players.P1, s.players.P2];
    if (!a.alive || !b.alive) {
      s.mode = 'over';
      if (a.alive !== b.alive) s.winner = a.alive ? 'P1' : 'P2';
      else s.winner = a.lines === b.lines ? null : (a.lines > b.lines ? 'P1' : 'P2');
      s.message = s.winner ? `¡Gana ${s.winner}!` : 'Empate';
      ctx.emit?.({ t: 'win', winner: s.winner });
    }
  },

  draw(ctx, R) {
    const s = this.state;
    R.clear('#0b0817');

    for (const slot of ['P1', 'P2']) {
      const p = s.players[slot];
      const x0 = BOARDS[slot];
      R.rect(x0 - 4, BOARD_Y - 4, COLS * CELL + 8, ROWS * CELL + 8, '#2a1f4d');
      for (let r = 0; r < ROWS; r++) {
        for (let c = 0; c < COLS; c++) {
          const v = p.board[r][c];
          R.rect(x0 + c * CELL + 1, BOARD_Y + r * CELL + 1, CELL - 2, CELL - 2, v || '#140f26');
        }
      }
      if (p.alive && s.mode === 'play') {
        for (const [dx, dy] of p.piece.cells) {
          const gx = p.piece.x + dx, gy = p.piece.y + dy;
          if (gy >= 0) R.rect(x0 + gx * CELL + 1, BOARD_Y + gy * CELL + 1, CELL - 2, CELL - 2, p.piece.color);
        }
      }
      R.text(`${slot}  ·  filas: ${p.lines}`, x0, BOARD_Y - 16, { size: 18, color: COLORS[slot], weight: 900 });
      if (!p.alive) R.text('¡Se llenó!', x0 + COLS * CELL / 2, BOARD_Y + ROWS * CELL / 2, {
        size: 26, color: '#ff4d6d', align: 'center', weight: 900,
      });
    }

    R.text(s.message, W / 2, 500, { size: 24, color: '#fff', align: 'center', weight: 900 });
    R.text('← → mover · ↑ girar · ↓ bajar · A caída', W / 2, 528, { size: 16, color: '#b9a8ff', align: 'center' });

    if (s.mode === 'over') {
      R.rect(0, 0, W, H, 'rgba(11,8,23,0.78)');
      R.text(s.message, W / 2, H / 2 - 10, { size: 52, color: '#ffc53d', align: 'center', weight: 900 });
      R.text('Pulsá START para revancha', W / 2, H / 2 + 40, { size: 20, color: '#d6d0f0', align: 'center' });
    }
  },
};
export { apila };
