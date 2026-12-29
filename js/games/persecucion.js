/* Fuga del Laberinto — P1 come los puntos; el resto son perseguidores. Si lo atrapan, ganan ellos. */
import { SLOTS, COLORS, activeSlots, sampleTaps, restartOnStart, direction } from './common.js';

const W = 960, H = 540;
const GW = 17, GH = 11, TILE = 42;
const X0 = Math.floor((W - GW * TILE) / 2), Y0 = 56;
const TIME = 90;
const RUNNER_COOL = 0.13, CHASER_COOL = 0.19;

function makeMaze() {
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

const START = [{ x: 1, y: 1 }, { x: GW - 2, y: 1 }, { x: 1, y: GH - 2 }, { x: GW - 2, y: GH - 2 }];

const persecucion = {
  id: 'persecucion',
  name: 'Fuga del Laberinto',
  blurb: 'P1 come todos los puntos; los demás lo persiguen. Si lo atrapan, ganan ellos. 2-4 jugadores.',
  minPlayers: 2,
  maxPlayers: 4,
  seats: SLOTS,
  width: W,
  height: H,

  create() {
    const slots = activeSlots(this);
    const walls = makeMaze();
    const dots = walls.map((row, y) => row.map((w, x) => !w && !(x === 1 && y === 1)));
    let dotsLeft = 0;
    dots.forEach((row) => row.forEach((d) => { if (d) dotsLeft++; }));
    const pos = {}, cool = {};
    slots.forEach((slot, i) => { pos[slot] = { ...START[i] }; cool[slot] = 0; });
    return {
      walls,
      dots,
      dotsLeft,
      runner: slots[0],
      slots,
      pos,
      cool,
      score: 0,
      timer: TIME,
      mode: 'play',
      winner: null,
      message: 'Comé todo sin que te atrapen',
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
      s.mode = 'over';
      s.winner = s.runner;
      s.message = '¡Se escapó con vida!';
      ctx.emit?.({ t: 'win', winner: s.winner });
      return;
    }

    for (const slot of s.slots) {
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
      s.cool[slot] = slot === s.runner ? RUNNER_COOL : CHASER_COOL;
      if (slot === s.runner && s.dots[ny][nx]) {
        s.dots[ny][nx] = false;
        s.dotsLeft--;
        s.score += 10;
      }
    }

    const rp = s.pos[s.runner];
    const catcher = s.slots.slice(1).find((sl) => s.pos[sl].x === rp.x && s.pos[sl].y === rp.y);
    if (catcher) {
      s.mode = 'over';
      s.winner = catcher;
      s.message = `¡${catcher} lo atrapó!`;
      ctx.emit?.({ t: 'win', winner: catcher });
      return;
    }
    if (s.dotsLeft <= 0) {
      s.mode = 'over';
      s.winner = s.runner;
      s.message = '¡Comió todos los puntos!';
      ctx.emit?.({ t: 'win', winner: s.runner });
    }
  },

  draw(ctx, R) {
    const s = this.state;
    R.clear('#0b0817');

    for (let y = 0; y < GH; y++) {
      for (let x = 0; x < GW; x++) {
        const px = X0 + x * TILE, py = Y0 + y * TILE;
        if (s.walls[y][x]) {
          R.rect(px, py, TILE, TILE, '#3a2d66');
        } else {
          R.rect(px, py, TILE, TILE, '#140f26');
          if (s.dots[y][x]) R.rect(px + TILE / 2 - 3, py + TILE / 2 - 3, 6, 6, '#ffc53d');
        }
      }
    }

    s.slots.forEach((slot) => {
      const p = s.pos[slot];
      const cx = X0 + p.x * TILE + TILE / 2, cy = Y0 + p.y * TILE + TILE / 2;
      if (slot === s.runner) {
        R.rect(cx - 14, cy - 14, 28, 28, COLORS[slot]);
      } else {
        R.rect(cx - 13, cy - 13, 26, 26, COLORS[slot]);
        R.rect(cx - 13, cy + 4, 26, 9, COLORS[slot]);
      }
      R.text(slot.slice(1), cx, cy + 6, { size: 14, color: '#0b0817', align: 'center', weight: 900 });
    });

    R.text(`Tiempo ${Math.ceil(s.timer)}`, W - 20, 36, { size: 20, color: '#b9a8ff', align: 'right', weight: 800 });
    R.text(`Puntos: ${s.score}`, 20, 36, { size: 20, color: '#ffc53d', weight: 900 });
    R.text(s.mode === 'play' ? s.message : '', W / 2, 36, { size: 18, color: '#fff', align: 'center', weight: 900 });

    if (s.mode === 'over') {
      R.rect(0, 0, W, H, 'rgba(11,8,23,0.78)');
      R.text(s.message, W / 2, H / 2 - 10, { size: 44, color: '#ffc53d', align: 'center', weight: 900 });
      R.text('Pulsá START para revancha', W / 2, H / 2 + 40, { size: 20, color: '#d6d0f0', align: 'center' });
    }
  },
};
export { persecucion };
