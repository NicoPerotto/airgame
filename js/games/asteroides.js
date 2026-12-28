/* Asteroides Cooperativo — 1 a 4 naves. Esquiven y disparan juntos; el equipo pierde vidas cuando pasa un asteroide. */
import { SLOTS, COLORS, activeSlots, sampleTaps, restartOnStart, direction } from './common.js';

const W = 960, H = 540;
const SHIP_Y = 480, SHIP_SPEED = 340;
const SHOT_COOLDOWN = 0.32, SHOT_SPEED = 520;
const MAX_LIVES = 8;

const asteroides = {
  id: 'asteroides',
  name: 'Asteroides Cooperativo',
  blurb: 'Naves juntas contra la lluvia de asteroides: disparen con A y no dejen pasar ninguno. 1-4 jugadores.',
  minPlayers: 1,
  maxPlayers: 4,
  seats: SLOTS,
  width: W,
  height: H,

  create() {
    const slots = activeSlots(this);
    const ships = {}, cool = {};
    slots.forEach((slot, i) => {
      ships[slot] = W * (i + 1) / (slots.length + 1);
      cool[slot] = 0;
    });
    return {
      slots,
      ships,
      cool,
      shots: [],
      rocks: [],
      spawn: 0.5,
      difficulty: 0,
      score: 0,
      lives: MAX_LIVES,
      mode: 'play',
      winner: null,
      message: '¡A defender la Tierra!',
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
    s.difficulty += dt;

    // Naves: se mueven con el joystick o con las flechas, y disparan con A.
    for (const slot of s.slots) {
      const d = direction(ctx.inputs[slot]);
      s.ships[slot] = Math.min(W - 24, Math.max(24, s.ships[slot] + d.x * SHIP_SPEED * dt));
      s.cool[slot] = Math.max(0, s.cool[slot] - dt);
      if (taps[slot]?.actionA && s.cool[slot] <= 0) {
        s.shots.push({ x: s.ships[slot], y: SHIP_Y - 24 });
        s.cool[slot] = SHOT_COOLDOWN;
      }
    }

    // Disparos.
    s.shots.forEach((b) => { b.y -= SHOT_SPEED * dt; });
    s.shots = s.shots.filter((b) => b.y > -10);

    // Asteroides: aparecen cada vez más seguido.
    s.spawn -= dt;
    if (s.spawn <= 0) {
      s.spawn = Math.max(0.35, 1.0 - s.difficulty * 0.01);
      const speed = 90 + Math.min(200, s.difficulty * 3) + Math.random() * 60;
      s.rocks.push({ x: 30 + Math.random() * (W - 60), y: -30, r: 18 + Math.random() * 16, vy: speed });
    }
    s.rocks.forEach((r) => { r.y += r.vy * dt; });

    // Impacto de disparos contra asteroides.
    for (let i = s.rocks.length - 1; i >= 0; i--) {
      const r = s.rocks[i];
      const hitIdx = s.shots.findIndex((b) => Math.hypot(b.x - r.x, b.y - r.y) <= r.r);
      if (hitIdx >= 0) {
        s.shots.splice(hitIdx, 1);
        s.rocks.splice(i, 1);
        s.score += 10;
        ctx.emit?.({ t: 'hit', slot: null });
      }
    }

    // Asteroides que llegan al fondo le quitan una vida al equipo.
    for (let i = s.rocks.length - 1; i >= 0; i--) {
      if (s.rocks[i].y - s.rocks[i].r > H) {
        s.rocks.splice(i, 1);
        s.lives--;
        s.message = '¡Pasó uno!';
        ctx.emit?.({ t: 'miss', slot: null });
      }
    }

    if (s.lives <= 0) {
      s.lives = 0;
      s.mode = 'over';
      s.winner = null;
      s.message = `Fin: ${s.score} puntos`;
      ctx.emit?.({ t: 'win', winner: null });
    }
  },

  draw(ctx, R) {
    const s = this.state;
    R.clear('#0b0817');

    for (const r of s.rocks) {
      R.rect(r.x - r.r, r.y - r.r, r.r * 2, r.r * 2, '#4a3d75');
      R.rect(r.x - r.r * 0.4, r.y - r.r * 0.4, r.r * 0.8, r.r * 0.8, '#2a1f4d');
    }
    for (const b of s.shots) R.rect(b.x - 2, b.y - 10, 4, 14, '#ffffff');

    s.slots.forEach((slot) => {
      const x = s.ships[slot];
      R.rect(x - 18, SHIP_Y - 12, 36, 24, COLORS[slot]);
      R.rect(x - 6, SHIP_Y - 24, 12, 12, COLORS[slot]);
      R.text(slot, x, SHIP_Y + 34, { size: 16, color: COLORS[slot], align: 'center', weight: 900 });
    });

    R.rect(0, H - 6, W, 6, '#3d8bfd');
    R.text(`Vidas: ${'♥'.repeat(s.lives)}${'♡'.repeat(MAX_LIVES - s.lives)}`, 20, 34, {
      size: 22, color: '#ff6fb5', weight: 900,
    });
    R.text(`Puntos: ${s.score}`, W - 20, 34, { size: 22, color: '#ffc53d', align: 'right', weight: 900 });
    if (s.mode === 'play') R.text(s.message, W / 2, 34, { size: 18, color: '#b9a8ff', align: 'center', weight: 800 });

    if (s.mode === 'over') {
      R.rect(0, 0, W, H, 'rgba(11,8,23,0.78)');
      R.text(s.message, W / 2, H / 2 - 10, { size: 52, color: '#ffc53d', align: 'center', weight: 900 });
      R.text('Pulsá START para revancha', W / 2, H / 2 + 40, { size: 20, color: '#d6d0f0', align: 'center' });
    }
  },
};
export { asteroides };
