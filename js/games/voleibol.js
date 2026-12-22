/* Voleibol de Cabezas — 2 a 4 jugadores (P1/P3 vs P2/P4). */
import { SLOTS, COLORS, activeSlots, sampleTaps, restartOnStart, direction, ring } from './common.js';

const W = 960, H = 540;
const GROUND = H - 40;
const NET_X = W / 2;
const HEAD_R = 20;
const BALL_R = 12;
const GRAVITY = 700;
const WIN_SCORE = 7;

const teamOf = (slot) => (slot === 'P1' || slot === 'P3') ? 'L' : 'R';

const voleibol = {
  id: 'voleibol',
  name: 'Voleibol de Cabezas',
  blurb: 'Mové tu cabeza y saltá con A para pasar la pelota. 2-4 jugadores.',
  minPlayers: 2,
  maxPlayers: 4,
  seats: SLOTS,
  width: W,
  height: H,

  create() {
    const slots = activeSlots(this);
    const players = {};
    for (const slot of SLOTS) {
      const left = teamOf(slot) === 'L';
      players[slot] = {
        active: slots.includes(slot),
        x: left ? 240 : 720,
        y: GROUND - HEAD_R,
        vy: 0,
      };
    }
    // en 2 o 3 jugadores, separar a los que comparten lado
    const leftSlots = slots.filter((s) => teamOf(s) === 'L');
    const rightSlots = slots.filter((s) => teamOf(s) === 'R');
    for (const [arr, base] of [[leftSlots, 240], [rightSlots, 720]]) {
      arr.forEach((slot, i) => { players[slot].x = base + (i - (arr.length - 1) / 2) * 95; });
    }
    return {
      mode: 'countdown',
      tick: 0,
      timer: 2,
      players,
      ball: { x: W / 2, y: 180, vx: 160, vy: 0 },
      score: { L: 0, R: 0 },
      lastTeam: null,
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

    // mover cabezas
    for (const slot of slots) {
      const p = s.players[slot];
      const d = direction(ctx.inputs[slot]);
      p.x += d.x * 280 * ctx.dt;
      const min = teamOf(slot) === 'L' ? HEAD_R + 10 : NET_X + HEAD_R + 10;
      const max = teamOf(slot) === 'L' ? NET_X - HEAD_R - 10 : W - HEAD_R - 10;
      p.x = Math.max(min, Math.min(max, p.x));
      if (taps[slot]?.actionA || taps[slot]?.actionB) {
        if (p.y >= GROUND - HEAD_R - 1) p.vy = -470;
      }
      p.vy += GRAVITY * ctx.dt;
      p.y += p.vy * ctx.dt;
      if (p.y > GROUND - HEAD_R) { p.y = GROUND - HEAD_R; p.vy = 0; }
    }

    // física de la pelota
    const b = s.ball;
    b.vy += GRAVITY * 0.75 * ctx.dt;
    b.x += b.vx * ctx.dt;
    b.y += b.vy * ctx.dt;

    // paredes laterales y techo
    if (b.x - BALL_R < 0) { b.x = BALL_R; b.vx = Math.abs(b.vx); }
    if (b.x + BALL_R > W) { b.x = W - BALL_R; b.vx = -Math.abs(b.vx); }
    if (b.y - BALL_R < 0) { b.y = BALL_R; b.vy = Math.abs(b.vy); }

    // red central: la pelota no la atraviesa, rebota
    if (Math.abs(b.x - NET_X) < BALL_R + 3 && b.y > 250) {
      b.x = b.x < NET_X ? NET_X - BALL_R - 3 : NET_X + BALL_R + 3;
      b.vx = -b.vx * 0.7;
    }

    // cabezazos
    for (const slot of slots) {
      const p = s.players[slot];
      const dx = b.x - p.x, dy = b.y - p.y;
      if (Math.hypot(dx, dy) < BALL_R + HEAD_R && b.vy > 0) {
        const dir = teamOf(slot) === 'L' ? 1 : -1;
        b.vx = dir * (230 + Math.random() * 120) + direction(ctx.inputs[slot]).x * 90;
        b.vy = -420 - Math.random() * 90;
        b.y = p.y - BALL_R - HEAD_R + 4;
        s.lastTeam = teamOf(slot);
        ctx.emit?.({ t: 'hit', slot });
        break;
      }
    }

    // punto: cae al suelo
    if (b.y + BALL_R >= GROUND) {
      const side = b.x < NET_X ? 'L' : 'R';
      const scorer = side === 'L' ? 'R' : 'L';
      s.score[scorer] += 1;
      s.message = `¡Punto para ${scorer === 'L' ? 'P1/P3' : 'P2/P4'}!`;
      if (s.score[scorer] >= WIN_SCORE) {
        s.mode = 'over';
        s.winner = scorer === 'L' ? (slots.find((sl) => teamOf(sl) === 'L') || 'P1') : (slots.find((sl) => teamOf(sl) === 'R') || 'P2');
        s.message = `¡Gana equipo ${scorer}!`;
        ctx.emit?.({ t: 'win', winner: s.winner });
      } else {
        b.x = W / 2; b.y = 170; b.vx = (scorer === 'L' ? -1 : 1) * 160; b.vy = 0;
      }
    }
  },

  draw(ctx, R) {
    const s = this.state;
    R.clear('#0b0817');

    // suelo y red
    R.rect(0, GROUND, W, H - GROUND, '#1b2440');
    R.line(NET_X, 250, NET_X, GROUND, 'rgba(255,255,255,0.4)', 5);
    for (let y = 260; y < GROUND; y += 24) R.line(NET_X - 8, y, NET_X + 8, y, 'rgba(255,255,255,0.15)', 1);

    // marcador
    R.text(`P1/P3  ${s.score.L}`, 120, 48, { size: 26, color: '#ff6fb5', weight: 900 });
    R.text(`${s.score.R}  P2/P4`, W - 120, 48, { size: 26, color: '#3d8bfd', align: 'right', weight: 900 });

    // jugadores
    for (const slot of SLOTS) {
      if (!s.players[slot]?.active) continue;
      const p = s.players[slot];
      R.circle(p.x, p.y, HEAD_R, COLORS[slot]);
      ring(R, p.x, p.y, HEAD_R, 'rgba(255,255,255,0.4)', 2);
      R.circle(p.x - 6, p.y - 4, 3, '#0b0817');
      R.circle(p.x + 6, p.y - 4, 3, '#0b0817');
      R.text(slot, p.x, p.y - HEAD_R - 8, { size: 13, color: COLORS[slot], align: 'center', weight: 800 });
    }

    // pelota
    R.circle(s.ball.x, s.ball.y, BALL_R, '#ffc53d');
    ring(R, s.ball.x, s.ball.y, BALL_R, '#fff', 2);

    if (s.message) R.text(s.message, W / 2, 100, { size: 30, color: '#fff', align: 'center', weight: 900 });
    if (s.mode === 'over') R.text('Pulsá START para revancha', W / 2, 150, { size: 20, color: '#d6d0f0', align: 'center' });
  },
};
export { voleibol };
