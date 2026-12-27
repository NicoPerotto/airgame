/* Saltarín — plataformas original: recogé monedas antes de que se acabe el tiempo. 1 a 4 jugadores.
 * Personaje y escenario propios (no usa personajes de terceros). */
import { SLOTS, COLORS, activeSlots, sampleTaps, restartOnStart, direction } from './common.js';

const W = 960, H = 540;
const GRAVITY = 1800;
const JUMP_V = -760;
const MOVE_V = 300;
const SIZE = 36;          // lado del personaje
const COIN_R = 12;
const COIN_RESPAWN = 3;   // segundos hasta que vuelve una moneda
const ROUND_SECONDS = 60;
const COUNTDOWN_SECONDS = 3;

const PLATFORMS = [
  { x: 0, y: 500, w: W, h: 40 },   // suelo
  { x: 120, y: 390, w: 220, h: 18 },
  { x: 620, y: 390, w: 220, h: 18 },
  { x: 370, y: 270, w: 220, h: 18 },
  { x: 60, y: 170, w: 180, h: 18 },
  { x: 720, y: 170, w: 180, h: 18 },
];
const COIN_SPOTS = [
  { x: 180, y: 355 }, { x: 700, y: 355 }, { x: 480, y: 235 }, { x: 150, y: 135 },
  { x: 810, y: 135 }, { x: 480, y: 465 }, { x: 260, y: 465 }, { x: 640, y: 465 },
];
const SPAWNS = [
  { x: 100, y: 440 }, { x: 820, y: 440 }, { x: 440, y: 220 }, { x: 440, y: 440 },
];

function spawnOf(slot) {
  return SPAWNS[SLOTS.indexOf(slot)] || SPAWNS[0];
}

function freshPlayer(slot) {
  const sp = spawnOf(slot);
  return { x: sp.x, y: sp.y, vx: 0, vy: 0, ground: false, score: 0 };
}

const saltarin = {
  id: 'saltarin',
  name: 'Saltarín',
  blurb: 'Corré y saltá para juntar monedas en 60 segundos. 1-4 jugadores.',
  minPlayers: 1,
  maxPlayers: 4,
  seats: SLOTS,
  width: W,
  height: H,

  create() {
    const players = {};
    for (const slot of SLOTS) players[slot] = freshPlayer(slot);
    return {
      mode: 'countdown',
      tick: 0,
      timer: COUNTDOWN_SECONDS,
      players,
      coins: COIN_SPOTS.map((c) => ({ x: c.x, y: c.y, on: true, left: 0 })),
      slots: null,
      winner: null,
      message: 'Preparate...',
      _prev: {},
    };
  },

  reset() { this.state = this.create(); },

  update(ctx) {
    const s = this.state;
    const taps = sampleTaps(s, ctx.inputs);
    const slots = activeSlots(this);
    s.tick++;
    s.slots = slots;

    if (restartOnStart(s, taps, this)) return;
    if (s.mode === 'over') return;

    if (s.mode === 'countdown') {
      s.timer -= ctx.dt;
      if (s.timer <= 0) {
        s.mode = 'play';
        s.timer = ROUND_SECONDS;
        s.message = '';
      }
      return;
    }

    const dt = Math.min(ctx.dt, 1 / 30);
    s.timer -= dt;

    for (const slot of slots) {
      const p = s.players[slot];
      if (!p) continue;
      const inp = ctx.inputs[slot] || {};
      const d = direction(inp);
      p.vx = d.x * MOVE_V;
      if ((taps[slot]?.actionA || taps[slot]?.up) && p.ground) {
        p.vy = JUMP_V;
        p.ground = false;
      }
      p.vy += GRAVITY * dt;

      // horizontal, dentro del escenario
      p.x = Math.max(0, Math.min(W - SIZE, p.x + p.vx * dt));

      // vertical: aterriza solo al caer sobre una plataforma
      const prevBottom = p.y + SIZE;
      p.y += p.vy * dt;
      p.ground = false;
      if (p.vy >= 0) {
        for (const pl of PLATFORMS) {
          const overlapX = p.x + SIZE > pl.x && p.x < pl.x + pl.w;
          if (overlapX && prevBottom <= pl.y + 1 && p.y + SIZE >= pl.y) {
            p.y = pl.y - SIZE;
            p.vy = 0;
            p.ground = true;
          }
        }
      }

      // si se cae de la pantalla, vuelve a su punto de salida
      if (p.y > H + 60) Object.assign(p, freshPlayer(slot), { score: p.score });
    }

    // monedas: se juntan al tocarlas y reaparecen tras unos segundos
    for (const c of s.coins) {
      if (!c.on) {
        c.left -= dt;
        if (c.left <= 0) c.on = true;
        continue;
      }
      for (const slot of slots) {
        const p = s.players[slot];
        if (!p) continue;
        const near = Math.abs(p.x + SIZE / 2 - c.x) < SIZE / 2 + COIN_R
          && Math.abs(p.y + SIZE / 2 - c.y) < SIZE / 2 + COIN_R;
        if (near) {
          c.on = false;
          c.left = COIN_RESPAWN;
          p.score++;
          break;
        }
      }
    }

    if (s.timer <= 0) {
      s.timer = 0;
      s.mode = 'over';
      const best = Math.max(...slots.map((slot) => s.players[slot]?.score ?? 0));
      const leaders = slots.filter((slot) => (s.players[slot]?.score ?? 0) === best);
      if (leaders.length === 1) {
        s.winner = leaders[0];
        s.message = `¡Gana ${leaders[0]}!`;
        ctx.emit?.({ t: 'win', winner: leaders[0] });
      } else {
        s.winner = null;
        s.message = 'Empate';
        ctx.emit?.({ t: 'win', winner: null });
      }
    }
  },

  draw(ctx, R) {
    const s = this.state;
    R.clear('#0b0817');

    for (const pl of PLATFORMS) R.rect(pl.x, pl.y, pl.w, pl.h, pl.y >= 500 ? '#2a1d4a' : '#5b3fa8');

    for (const c of s.coins || []) {
      if (!c.on) continue;
      R.circle(c.x, c.y, COIN_R, '#ffc53d');
      R.circle(c.x - 3, c.y - 3, 3, 'rgba(255,255,255,0.7)');
    }

    for (const slot of s.slots || []) {
      const p = s.players?.[slot];
      if (!p) continue;
      R.rect(p.x, p.y, SIZE, SIZE, COLORS[slot]);
      R.text(slot, p.x + SIZE / 2, p.y - 8, { size: 14, color: COLORS[slot], align: 'center', weight: 800 });
    }

    // marcador
    R.text('MONEDAS', 24, 36, { size: 18, color: '#b9a8ff', weight: 800 });
    let yy = 68;
    for (const slot of s.slots || []) {
      R.text(`${slot}: ${s.players?.[slot]?.score ?? 0}`, 24, yy, { size: 20, color: COLORS[slot], weight: 800 });
      yy += 30;
    }
    if (s.mode === 'play') {
      R.text(`${Math.ceil(s.timer)} s`, W - 24, 40, { size: 26, color: '#fff', align: 'right', weight: 900 });
    }

    if (s.mode === 'countdown') {
      R.text(`Empieza en ${Math.ceil(s.timer)}`, W / 2, H / 2 - 40, { size: 40, color: '#fff', align: 'center', weight: 900 });
    }
    if (s.message) {
      R.text(s.message, W / 2, H / 2, { size: 34, color: '#7ee787', align: 'center', weight: 900 });
    }
    if (s.mode === 'over') {
      R.text('Pulsá START para revancha', W / 2, H / 2 + 45, { size: 20, color: '#d6d0f0', align: 'center' });
    }
  },
};
export { saltarin };
