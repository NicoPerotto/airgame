/* Laberinto Cooperativo — 2 a 4 jugadores. Todos tienen que llegar a la salida antes de que se acabe el tiempo. */
import { SLOTS, COLORS, activeSlots, sampleTaps, restartOnStart, direction } from './common.js';

const W = 960, H = 540;
const GW = 17, GH = 11;          // grilla con muros (índices impares = celdas)
const TILE = 42;
const X0 = Math.floor((W - GW * TILE) / 2), Y0 = 56;
const TIME = 120;
const STEP_COOLDOWN = 0.14;

function makeMaze() {
  // walls[y][x] = true si hay muro. DFS sobre celdas impares.
  const walls = Array.from({ length: GH }, () => Array(GW).fill(true));
  const stack = [[1, 1]];
  walls[1][1] = false;
  while (stack.length) {
    const [x, y] = stack[stack.length - 1];
    const dirs = [[2, 0], [-2, 0], [0, 2], [0, -2]].filter(([dx, dy]) => {
      const nx = x + dx, ny = y + dy;
      return nx > 0 && ny > 0 && nx < GW - 1 && ny < GH - 1 && walls[ny][nx];
    });
    if (!dirs.length) { stack.pop(); continue; }
    const [dx, dy] = dirs[Math.floor(Math.random() * dirs.length)];
    walls[y + dy / 2][x + dx / 2] = false;
    walls[y + dy][x + dx] = false;
    stack.push([x + dx, y + dy]);
  }
  return walls;
}

const EXIT = { x: GW - 2, y: GH - 2 };

const laberinto = {
  id: 'laberinto',
  name: 'Laberinto Cooperativo',
  blurb: 'Llegá todos juntos a la salida (cuadro dorado) antes de que se acabe el tiempo. 2-4 jugadores.',
  minPlayers: 2,
  maxPlayers: 4,
  seats: SLOTS,
  width: W,
  height: H,

  create() {
    const slots = activeSlots(this);
    const pos = {}, cool = {}, done = {};
    for (const slot of slots) { pos[slot] = { x: 1, y: 1 }; cool[slot] = 0; done[slot] = false; }
    return {
      walls: makeMaze(),
      slots,
      pos,
      cool,
      done,
      timer: TIME,
      mode: 'play',
      winner: null,
      message: '¡Salgan todos!',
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
      s.winner = null;
      s.message = 'Se acabó el tiempo';
      return;
    }

    for (const slot of s.slots) {
      if (s.done[slot]) continue;
      s.cool[slot] = Math.max(0, s.cool[slot] - ctx.dt);
      if (s.cool[slot] > 0) continue;

      const t = taps[slot] || {};
      const d = direction(ctx.inputs[slot]);
      let dx = 0, dy = 0;
      if (t.left || d.x < -0.5) dx = -1;
      else if (t.right || d.x > 0.5) dx = 1;
      else if (t.up || d.y < -0.5) dy = -1;
      else if (t.down || d.y > 0.5) dy = 1;
      if (!dx && !dy) continue;

      const p = s.pos[slot];
      const nx = p.x + dx, ny = p.y + dy;
      if (nx < 0 || ny < 0 || nx >= GW || ny >= GH || s.walls[ny][nx]) continue;
      p.x = nx;
      p.y = ny;
      s.cool[slot] = STEP_COOLDOWN;
      if (p.x === EXIT.x && p.y === EXIT.y) s.done[slot] = true;
    }

    if (s.slots.every((sl) => s.done[sl])) {
      s.mode = 'over';
      s.winner = null;
      s.message = '¡Lo lograron juntos!';
      ctx.emit?.({ t: 'win', winner: null });
    }
  },

  draw(ctx, R) {
    const s = this.state;
    R.clear('#0b0817');

    for (let y = 0; y < GH; y++) {
      for (let x = 0; x < GW; x++) {
        const px = X0 + x * TILE, py = Y0 + y * TILE;
        if (s.walls[y][x]) R.rect(px, py, TILE, TILE, '#3a2d66');
        else R.rect(px, py, TILE, TILE, '#140f26');
      }
    }
    R.rect(X0 + EXIT.x * TILE + 4, Y0 + EXIT.y * TILE + 4, TILE - 8, TILE - 8, '#ffc53d');

    s.slots.forEach((slot) => {
      const p = s.pos[slot];
      const cx = X0 + p.x * TILE + TILE / 2, cy = Y0 + p.y * TILE + TILE / 2;
      R.rect(cx - 13, cy - 13, 26, 26, COLORS[slot]);
      R.text(slot.slice(1), cx, cy + 7, { size: 16, color: '#0b0817', align: 'center', weight: 900 });
    });

    R.text(`Tiempo ${Math.ceil(s.timer)}`, W - 20, 36, { size: 22, color: '#b9a8ff', align: 'right', weight: 800 });
    R.text(s.message, W / 2, 36, { size: 22, color: '#fff', align: 'center', weight: 900 });
    R.text(`Llegaron: ${s.slots.filter((sl) => s.done[sl]).length}/${s.slots.length}`, 20, 36, {
      size: 20, color: '#7ee787', weight: 800,
    });

    if (s.mode === 'over') {
      R.rect(0, 0, W, H, 'rgba(11,8,23,0.78)');
      R.text(s.message, W / 2, H / 2 - 10, { size: 52, color: '#ffc53d', align: 'center', weight: 900 });
      R.text('Pulsá START para revancha', W / 2, H / 2 + 40, { size: 20, color: '#d6d0f0', align: 'center' });
    }
  },
};
export { laberinto };
