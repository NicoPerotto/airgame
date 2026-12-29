/* Oleadas Espaciales — 1 a 4 naves contra una formación que baja. Cada nave tiene 3 vidas. Gana el que más puntos junte. */
import { SLOTS, COLORS, activeSlots, sampleTaps, restartOnStart, direction } from './common.js';

const W = 960, H = 540;
const COLS = 8, ROWS = 3, EW = 44, EH = 30, SX = 64, SY = 48;
const SHIP_Y = 486, SHIP_W = 36, SHIP_H = 20, SHIP_SPEED = 320;
const PSHOT_SPEED = 460, PSHOT_COOL = 0.35;
const ESHOT_SPEED = 220;
const LIVES = 3, INVULN = 1.5;
const ROW_COLORS = ['#ff6fb5', '#ffc53d', '#3d8bfd'];

function freshFormation(wave) {
  const alive = Array.from({ length: ROWS }, () => Array(COLS).fill(true));
  return { alive, fx: 60, fy: 70, dir: 1, speed: 30 + wave * 8 };
}

function edges(f) {
  let minC = COLS, maxC = -1, minR = ROWS, maxR = -1;
  for (let r = 0; r < ROWS; r++) {
    for (let c = 0; c < COLS; c++) {
      if (!f.alive[r][c]) continue;
      minC = Math.min(minC, c); maxC = Math.max(maxC, c);
      minR = Math.min(minR, r); maxR = Math.max(maxR, r);
    }
  }
  return { minC, maxC, minR, maxR };
}

const oleadas = {
  id: 'oleadas',
  name: 'Oleadas Espaciales',
  blurb: 'Naves contra una formación que baja: disparen, esquiven y no dejen llegar a nadie. 1-4 jugadores.',
  minPlayers: 1,
  maxPlayers: 4,
  seats: SLOTS,
  width: W,
  height: H,

  create() {
    const slots = activeSlots(this);
    const ships = {}, lives = {}, cool = {}, inv = {}, score = {};
    slots.forEach((sl, i) => {
      ships[sl] = (W * (i + 1)) / (slots.length + 1);
      lives[sl] = LIVES; cool[sl] = 0; inv[sl] = 0; score[sl] = 0;
    });
    return {
      slots, ships, lives, cool, inv, score,
      formation: freshFormation(1),
      wave: 1,
      pshots: [],
      eshots: [],
      shootT: 0.8,
      mode: 'play',
      winner: null,
      message: 'Oleada 1',
      _prev: {},
    };
  },

  reset() { this.state = this.create(); },

  update(ctx) {
    const s = this.state;
    const taps = sampleTaps(s, ctx.inputs);
    if (restartOnStart(s, taps, this)) return;
    if (s.mode === 'over') return;
    const dt = ctx.dt;

    // Naves: mover, disparar, contar invulnerabilidad.
    for (const sl of s.slots) {
      if (s.lives[sl] <= 0) continue;
      const t = taps[sl] || {};
      const d = direction(ctx.inputs[sl]).x;
      const move = (d + (t.right ? 1 : 0) - (t.left ? 1 : 0)) * SHIP_SPEED * dt;
      s.ships[sl] = Math.min(W - SHIP_W / 2, Math.max(SHIP_W / 2, s.ships[sl] + move));
      s.cool[sl] = Math.max(0, s.cool[sl] - dt);
      s.inv[sl] = Math.max(0, s.inv[sl] - dt);
      if (t.actionA && s.cool[sl] <= 0) {
        s.pshots.push({ x: s.ships[sl], y: SHIP_Y - 16, owner: sl });
        s.cool[sl] = PSHOT_COOL;
      }
    }

    // Disparos de las naves contra la formación.
    const f = s.formation;
    s.pshots.forEach((b) => { b.y -= PSHOT_SPEED * dt; });
    for (let i = s.pshots.length - 1; i >= 0; i--) {
      const b = s.pshots[i];
      let hit = false;
      for (let r = 0; r < ROWS && !hit; r++) {
        for (let c = 0; c < COLS && !hit; c++) {
          if (!f.alive[r][c]) continue;
          const ex = f.fx + c * SX, ey = f.fy + r * SY;
          if (b.x >= ex && b.x <= ex + EW && b.y >= ey && b.y <= ey + EH) {
            f.alive[r][c] = false;
            s.score[b.owner] += 10 + (ROWS - 1 - r) * 5;
            hit = true;
          }
        }
      }
      if (hit || b.y < -10) s.pshots.splice(i, 1);
    }

    // Formación: se mueve de lado y baja al tocar un borde.
    const e = edges(f);
    if (e.maxC >= 0) {
      f.fx += f.dir * f.speed * dt;
      const left = f.fx + e.minC * SX, right = f.fx + e.maxC * SX + EW;
      if (right > W - 20 || left < 20) {
        f.dir *= -1;
        f.fy += 22;
        f.fx = Math.min(W - 20 - (e.maxC * SX + EW), Math.max(20 - e.minC * SX, f.fx));
      }
    }

    // Disparos enemigos: cae uno al azar cada cierto tiempo.
    s.shootT -= dt;
    if (s.shootT <= 0 && e.maxC >= 0) {
      s.shootT = Math.max(0.35, 1.1 - s.wave * 0.08);
      const cols = [];
      for (let c = e.minC; c <= e.maxC; c++) {
        for (let r = ROWS - 1; r >= 0; r--) {
          if (f.alive[r][c]) { cols.push([r, c]); break; }
        }
      }
      if (cols.length) {
        const [r, c] = cols[Math.floor(Math.random() * cols.length)];
        s.eshots.push({ x: f.fx + c * SX + EW / 2, y: f.fy + r * SY + EH });
      }
    }
    s.eshots.forEach((b) => { b.y += ESHOT_SPEED * dt; });
    s.eshots = s.eshots.filter((b) => b.y < H + 10);

    // Impacto en naves.
    for (let i = s.eshots.length - 1; i >= 0; i--) {
      const b = s.eshots[i];
      for (const sl of s.slots) {
        if (s.lives[sl] <= 0 || s.inv[sl] > 0) continue;
        if (Math.abs(b.x - s.ships[sl]) <= SHIP_W / 2 && Math.abs(b.y - SHIP_Y) <= SHIP_H / 2 + 4) {
          s.lives[sl]--;
          s.inv[sl] = INVULN;
          s.eshots.splice(i, 1);
          ctx.emit?.({ t: 'miss', slot: sl });
          break;
        }
      }
    }

    // La formación llegó al fondo: cada nave pierde una vida y empieza de nuevo.
    const reached = e.maxR >= 0 && f.fy + e.maxR * SY + EH >= SHIP_Y - 40;
    if (reached) {
      for (const sl of s.slots) if (s.lives[sl] > 0) s.lives[sl]--;
      s.formation = freshFormation(s.wave);
      s.eshots = [];
      s.message = '¡Llegaron! Se perdió una vida';
    }

    // Oleada limpia: sube la dificultad.
    if (e.maxC < 0) {
      s.wave++;
      s.formation = freshFormation(s.wave);
      s.eshots = [];
      s.message = `Oleada ${s.wave}`;
    }

    if (!s.slots.some((sl) => s.lives[sl] > 0)) {
      s.mode = 'over';
      const best = Math.max(...s.slots.map((sl) => s.score[sl]));
      const leaders = s.slots.filter((sl) => s.score[sl] === best);
      s.winner = leaders.length === 1 ? leaders[0] : null;
      s.message = s.winner ? `¡Gana ${s.winner}!` : 'Empate';
      ctx.emit?.({ t: 'win', winner: s.winner });
    }
  },

  draw(ctx, R) {
    const s = this.state;
    R.clear('#0b0817');
    const f = s.formation;

    for (let r = 0; r < ROWS; r++) {
      for (let c = 0; c < COLS; c++) {
        if (!f.alive[r][c]) continue;
        const x = f.fx + c * SX, y = f.fy + r * SY;
        R.rect(x, y, EW, EH, ROW_COLORS[r]);
        R.rect(x + 10, y + 9, 24, 6, '#0b0817');
      }
    }

    for (const b of s.pshots) R.rect(b.x - 2, b.y - 8, 4, 14, COLORS[b.owner]);
    for (const b of s.eshots) R.rect(b.x - 3, b.y - 6, 6, 12, '#ff4d6d');

    s.slots.forEach((sl) => {
      if (s.lives[sl] <= 0) return;
      if (s.inv[sl] > 0 && Math.floor(s.inv[sl] * 10) % 2 === 0) return;
      const x = s.ships[sl];
      R.rect(x - SHIP_W / 2, SHIP_Y - SHIP_H / 2, SHIP_W, SHIP_H, COLORS[sl]);
      R.rect(x - 4, SHIP_Y - SHIP_H / 2 - 8, 8, 8, COLORS[sl]);
    });

    s.slots.forEach((sl, i) => {
      const out = s.lives[sl] <= 0 ? ' (afuera)' : '';
      R.text(`${sl}  ${'♥'.repeat(Math.max(0, s.lives[sl]))}  ${s.score[sl]}${out}`, 20 + i * 220, 28, {
        size: 18, color: COLORS[sl], weight: 900,
      });
    });

    if (s.mode === 'play') R.text(s.message, W - 20, 28, { size: 18, color: '#b9a8ff', align: 'right', weight: 800 });

    if (s.mode === 'over') {
      R.rect(0, 0, W, H, 'rgba(11,8,23,0.78)');
      R.text(s.message, W / 2, H / 2 - 10, { size: 52, color: '#ffc53d', align: 'center', weight: 900 });
      R.text('Pulsá START para revancha', W / 2, H / 2 + 40, { size: 20, color: '#d6d0f0', align: 'center' });
    }
  },
};
export { oleadas };
