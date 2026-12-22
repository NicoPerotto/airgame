/* Aplastar Gusanos — 1 a 4 jugadores. */
import { SLOTS, COLORS, activeSlots, sampleTaps, restartOnStart, ring } from './common.js';

const W = 960, H = 540;
const DURATION = 30; // segundos
const QUADRANTS = {
  P1: { x: 0, y: 0, w: W / 2, h: H / 2 },
  P2: { x: W / 2, y: 0, w: W / 2, h: H / 2 },
  P3: { x: 0, y: H / 2, w: W / 2, h: H / 2 },
  P4: { x: W / 2, y: H / 2, w: W / 2, h: H / 2 },
};

const gusanos = {
  id: 'gusanos',
  name: 'Aplastar Gusanos',
  blurb: 'Aplastá los gusanos de tu zona antes de que se escapen. 1-4 jugadores.',
  minPlayers: 1,
  maxPlayers: 4,
  seats: SLOTS,
  width: W,
  height: H,

  create() {
    return {
      mode: 'countdown',
      tick: 0,
      timer: 2,
      remaining: DURATION,
      score: { P1: 0, P2: 0, P3: 0, P4: 0 },
      worm: null,      // {x, y, life}
      spawnTimer: 0.5,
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

    if (restartOnStart(s, taps, this)) return;
    if (s.mode === 'over') return;

    if (s.mode === 'countdown') {
      s.timer -= ctx.dt;
      if (s.timer <= 0) { s.mode = 'play'; s.message = ''; }
      return;
    }

    s.remaining -= ctx.dt;
    if (s.remaining <= 0) {
      s.remaining = 0;
      let best = null, bestScore = -1, tie = false;
      for (const slot of slots) {
        const v = s.score[slot] || 0;
        if (v > bestScore) { bestScore = v; best = slot; tie = false; }
        else if (v === bestScore) tie = true;
      }
      s.mode = 'over';
      s.winner = tie ? null : best;
      s.message = tie ? '¡Empate!' : `¡Gana ${best}!`;
      ctx.emit?.({ t: 'win', winner: s.winner });
      return;
    }

    if (s.worm) {
      s.worm.life -= ctx.dt;
      if (s.worm.life <= 0) s.worm = null;
    }
    s.spawnTimer -= ctx.dt;
    if (!s.worm && s.spawnTimer <= 0) {
      s.worm = {
        x: 70 + Math.random() * (W - 140),
        y: 90 + Math.random() * (H - 180),
        life: 2.2,
      };
      s.spawnTimer = 0.35;
    }

    if (s.worm) {
      for (const slot of slots) {
        if (!taps[slot]?.actionA && !taps[slot]?.actionB) continue;
        const q = QUADRANTS[slot];
        const inZone = s.worm.x >= q.x && s.worm.x < q.x + q.w && s.worm.y >= q.y && s.worm.y < q.y + q.h;
        if (inZone) {
          s.score[slot] = (s.score[slot] || 0) + 1;
          s.worm = null;
          s.spawnTimer = 0.25;
          s.message = `${slot} aplastó un gusano`;
          ctx.emit?.({ t: 'hit', slot });
          break; // el gusano ya fue aplastado
        } else {
          s.message = `${slot} falló`;
        }
      }
    }
  },

  draw(ctx, R) {
    const s = this.state;
    R.clear('#0b0817');
    const slots = activeSlots(this);

    // zonas de cada jugador
    for (const slot of slots) {
      const q = QUADRANTS[slot];
      R.rect(q.x + 4, q.y + 4, q.w - 8, q.h - 8, 'rgba(255,255,255,0.02)');
      const c = R.ctx;
      c.strokeStyle = COLORS[slot] + '55';
      c.lineWidth = 2;
      c.strokeRect(q.x + 4, q.y + 4, q.w - 8, q.h - 8);
      R.text(slot, q.x + 18, q.y + 30, { size: 24, color: COLORS[slot], weight: 900 });
      R.text(`${s.score[slot] ?? 0}`, q.x + 18, q.y + 60, { size: 20, color: '#fff', weight: 800 });
    }

    // gusano
    if (s.worm) {
      const w = s.worm;
      const pulse = 1 + Math.sin(s.tick * 0.25) * 0.08;
      R.circle(w.x, w.y, 26 * pulse, 'rgba(163,113,247,0.25)');
      R.circle(w.x, w.y, 16 * pulse, '#a371f7');
      R.circle(w.x - 6, w.y - 4, 3, '#fff');
      R.circle(w.x + 6, w.y - 4, 3, '#fff');
      ring(R, w.x, w.y, 26, 'rgba(255,197,61,0.7)', 2);
    }

    R.text(`${Math.ceil(s.remaining)}s`, W - 24, 40, { size: 24, color: '#ffc53d', align: 'right', weight: 900 });
    if (s.message) R.text(s.message, W / 2, 40, { size: 22, color: '#fff', align: 'center', weight: 800 });
    if (s.mode === 'over') {
      R.rect(0, 0, W, H, 'rgba(11,8,23,0.75)');
      R.text(s.message, W / 2, H / 2 - 10, { size: 44, color: '#ffc53d', align: 'center', weight: 900 });
      R.text('Pulsá START para revancha', W / 2, H / 2 + 40, { size: 20, color: '#d6d0f0', align: 'center' });
    }
  },
};
export { gusanos };
