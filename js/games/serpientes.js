/* Serpientes Glotonas — 1 a 4 serpientes en el mismo tablero. Comen comida, crecen y mueren al chocar. Gana el que más junte. */
import { SLOTS, COLORS, activeSlots, sampleTaps, restartOnStart, direction } from './common.js';

const W = 960, H = 540;
const GW = 32, GH = 18, CELL = 26;
const X0 = Math.floor((W - GW * CELL) / 2), Y0 = 40;
const STEP = 0.12;
const FOOD_COUNT = 5;
const DIRS = { up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0] };

function freeTile(s) {
  const taken = new Set();
  for (const sl of s.slots) for (const [x, y] of s.bodies[sl]) taken.add(`${x},${y}`);
  for (const [x, y] of s.food) taken.add(`${x},${y}`);
  for (let tries = 0; tries < 500; tries++) {
    const x = Math.floor(Math.random() * GW), y = Math.floor(Math.random() * GH);
    if (!taken.has(`${x},${y}`)) return [x, y];
  }
  return null;
}

const serpientes = {
  id: 'serpientes',
  name: 'Serpientes Glotonas',
  blurb: 'Cada uno con su serpiente en el mismo tablero: comé, crecé y no choques. 1-4 jugadores.',
  minPlayers: 1,
  maxPlayers: 4,
  seats: SLOTS,
  width: W,
  height: H,

  create() {
    const slots = activeSlots(this);
    const bodies = {}, dir = {}, nd = {}, alive = {}, score = {};
    for (const sl of SLOTS) { bodies[sl] = []; dir[sl] = 'right'; nd[sl] = 'right'; alive[sl] = false; score[sl] = 0; }
    slots.forEach((sl, i) => {
      const y = 3 + i * 4;
      bodies[sl] = [[6, y], [5, y], [4, y]];
      alive[sl] = true;
    });
    const s = { slots, bodies, dir, nd, alive, score, food: [], stepT: 0, mode: 'play', winner: null, message: '¡A comer!', _prev: {} };
    while (s.food.length < FOOD_COUNT) s.food.push(freeTile(s));
    return s;
  },

  reset() { this.state = this.create(); },

  update(ctx) {
    const s = this.state;
    const taps = sampleTaps(s, ctx.inputs);
    if (restartOnStart(s, taps, this)) return;
    if (s.mode === 'over') return;

    // Giro: se puede cambiar de dirección, pero no dar la vuelta sobre sí misma.
    for (const sl of s.slots) {
      if (!s.alive[sl]) continue;
      const t = taps[sl] || {};
      const d = direction(ctx.inputs[sl]);
      let want = null;
      if (t.left || d.x < -0.5) want = 'left';
      else if (t.right || d.x > 0.5) want = 'right';
      else if (t.up || d.y < -0.5) want = 'up';
      else if (t.down || d.y > 0.5) want = 'down';
      if (want && !this.opposite(s.dir[sl], want)) s.nd[sl] = want;
    }

    s.stepT += ctx.dt;
    if (s.stepT < STEP) return;
    s.stepT = 0;

    const heads = {};
    for (const sl of s.slots) {
      if (!s.alive[sl]) continue;
      s.dir[sl] = s.nd[sl];
      const [hx, hy] = s.bodies[sl][0];
      const [dx, dy] = DIRS[s.dir[sl]];
      heads[sl] = [hx + dx, hy + dy];
    }

    // Choques: contra paredes, contra cualquier cuerpo, o dos cabezas en el mismo lugar.
    const dead = new Set();
    for (const sl of Object.keys(heads)) {
      const [x, y] = heads[sl];
      if (x < 0 || y < 0 || x >= GW || y >= GH) { dead.add(sl); continue; }
      for (const other of s.slots) {
        if (!s.alive[other]) continue;
        if (s.bodies[other].some(([bx, by]) => bx === x && by === y)) { dead.add(sl); break; }
      }
    }
    const keys = Object.keys(heads);
    for (let i = 0; i < keys.length; i++) {
      for (let j = i + 1; j < keys.length; j++) {
        const a = heads[keys[i]], b = heads[keys[j]];
        if (a[0] === b[0] && a[1] === b[1]) { dead.add(keys[i]); dead.add(keys[j]); }
      }
    }

    for (const sl of Object.keys(heads)) {
      if (dead.has(sl)) {
        s.alive[sl] = false;
        s.bodies[sl] = [];
        ctx.emit?.({ t: 'miss', slot: sl });
        continue;
      }
      const [x, y] = heads[sl];
      s.bodies[sl].unshift([x, y]);
      const fi = s.food.findIndex((f) => f && f[0] === x && f[1] === y);
      if (fi >= 0) {
        s.food[fi] = freeTile(s);
        s.score[sl] += 1;
        ctx.emit?.({ t: 'hit', slot: sl });
      } else {
        s.bodies[sl].pop();
      }
    }

    if (!s.slots.some((sl) => s.alive[sl])) {
      s.mode = 'over';
      const best = Math.max(...s.slots.map((sl) => s.score[sl]));
      const leaders = s.slots.filter((sl) => s.score[sl] === best);
      s.winner = leaders.length === 1 ? leaders[0] : null;
      s.message = s.winner ? `¡Gana ${s.winner}!` : 'Empate';
      ctx.emit?.({ t: 'win', winner: s.winner });
    }
  },

  opposite(a, b) {
    return (a === 'left' && b === 'right') || (a === 'right' && b === 'left') ||
      (a === 'up' && b === 'down') || (a === 'down' && b === 'up');
  },

  draw(ctx, R) {
    const s = this.state;
    R.clear('#0b0817');
    R.rect(X0 - 4, Y0 - 4, GW * CELL + 8, GH * CELL + 8, '#2a1f4d');
    R.rect(X0, Y0, GW * CELL, GH * CELL, '#100b1f');

    for (const f of s.food) {
      if (!f) continue;
      R.rect(X0 + f[0] * CELL + 7, Y0 + f[1] * CELL + 7, CELL - 14, CELL - 14, '#ffc53d');
    }

    for (const sl of s.slots) {
      const color = s.alive[sl] ? COLORS[sl] : '#555';
      s.bodies[sl].forEach(([x, y], i) => {
        R.rect(X0 + x * CELL + 2, Y0 + y * CELL + 2, CELL - 4, CELL - 4, i === 0 ? color : color + 'cc');
      });
    }

    s.slots.forEach((sl, i) => {
      R.text(`${sl}  ${s.score[sl]}${s.alive[sl] ? '' : ' (afuera)'}`, 20 + i * 220, 30, {
        size: 20, color: COLORS[sl], weight: 900,
      });
    });

    R.text(s.message, W / 2, H - 14, { size: 20, color: '#b9a8ff', align: 'center', weight: 900 });

    if (s.mode === 'over') {
      R.rect(0, 0, W, H, 'rgba(11,8,23,0.78)');
      R.text(s.message, W / 2, H / 2 - 10, { size: 52, color: '#ffc53d', align: 'center', weight: 900 });
      R.text('Pulsá START para revancha', W / 2, H / 2 + 40, { size: 20, color: '#d6d0f0', align: 'center' });
    }
  },
};
export { serpientes };
