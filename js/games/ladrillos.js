/* Ladrillos en Equipo — 1 a 4 jugadores. Cada uno tiene su paleta abajo; rompen los ladrillos juntos con una sola pelota. */
import { SLOTS, COLORS, activeSlots, sampleTaps, restartOnStart, direction } from './common.js';

const W = 960, H = 540;
const ROWS = 6, COLS = 12, BW = 72, BH = 22, BX0 = 48, BY0 = 70;
const PW = 110, PH = 14, PY = 470, PSPEED = 440;
const RB = 8, SPEED = 340, LIVES = 3, TOP = 40;
const ROW_COLORS = ['#ff6fb5', '#ffc53d', '#3d8bfd', '#7ee787', '#ff8a4c', '#b9a8ff'];

function freshBricks() {
  const bricks = [];
  for (let r = 0; r < ROWS; r++) {
    for (let c = 0; c < COLS; c++) {
      bricks.push({ x: BX0 + c * BW, y: BY0 + r * BH, color: ROW_COLORS[r], alive: true });
    }
  }
  return bricks;
}

function servedBall(dirSign) {
  const vx = 120 * dirSign;
  return { x: W / 2, y: PY - 80, vx, vy: -Math.sqrt(SPEED * SPEED - vx * vx) };
}

const ladrillos = {
  id: 'ladrillos',
  name: 'Ladrillos en Equipo',
  blurb: 'Una pelota, una paleta por jugador: rompan todos los ladrillos juntos. 3 vidas para el equipo. 1-4 jugadores.',
  minPlayers: 1,
  maxPlayers: 4,
  seats: SLOTS,
  width: W,
  height: H,

  create() {
    const slots = activeSlots(this);
    const paddles = {};
    slots.forEach((slot, i) => { paddles[slot] = (W * (i + 1)) / (slots.length + 1) - PW / 2; });
    return {
      slots,
      paddles,
      bricks: freshBricks(),
      ball: servedBall(1),
      serveTimer: 1.0,
      lives: LIVES,
      score: 0,
      mode: 'play',
      winner: null,
      message: '¡A romper ladrillos!',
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

    for (const slot of s.slots) {
      const t = taps[slot] || {};
      const d = direction(ctx.inputs[slot]).x;
      const move = (d + (t.right ? 1 : 0) - (t.left ? 1 : 0)) * PSPEED * dt;
      s.paddles[slot] = Math.min(W - PW, Math.max(0, s.paddles[slot] + move));
    }

    if (s.serveTimer > 0) {
      s.serveTimer -= dt;
      if (s.serveTimer <= 0) s.ball = servedBall(Math.random() < 0.5 ? -1 : 1);
      return;
    }

    const b = s.ball;
    b.x += b.vx * dt;
    b.y += b.vy * dt;
    if (b.x < RB) { b.x = RB; b.vx = Math.abs(b.vx); }
    if (b.x > W - RB) { b.x = W - RB; b.vx = -Math.abs(b.vx); }
    if (b.y < TOP + RB) { b.y = TOP + RB; b.vy = Math.abs(b.vy); }

    if (b.vy > 0 && b.y + RB >= PY && b.y + RB <= PY + PH + 12) {
      for (const slot of s.slots) {
        const px = s.paddles[slot];
        if (b.x >= px - RB && b.x <= px + PW + RB) {
          const off = Math.max(-1, Math.min(1, (b.x - (px + PW / 2)) / (PW / 2)));
          b.vx = off * 260;
          b.vy = -Math.sqrt(Math.max(1, SPEED * SPEED - b.vx * b.vx));
          b.y = PY - RB;
          break;
        }
      }
    }

    for (const br of s.bricks) {
      if (!br.alive) continue;
      if (b.x + RB > br.x && b.x - RB < br.x + BW - 4 && b.y + RB > br.y && b.y - RB < br.y + BH - 4) {
        br.alive = false;
        s.score += 10;
        b.vy = -b.vy;
        ctx.emit?.({ t: 'hit', slot: null });
        break;
      }
    }

    if (s.bricks.every((br) => !br.alive)) {
      s.mode = 'over';
      s.winner = null;
      s.message = '¡Lo rompieron todo juntos!';
      ctx.emit?.({ t: 'win', winner: null });
      return;
    }

    if (b.y > H + 10) {
      s.lives--;
      if (s.lives <= 0) {
        s.mode = 'over';
        s.winner = null;
        s.message = `Se perdió la pelota: ${s.score} puntos`;
        ctx.emit?.({ t: 'win', winner: null });
        return;
      }
      s.serveTimer = 1.0;
      s.ball = servedBall(1);
      s.message = '¡Se cayó! Otra pelota';
      ctx.emit?.({ t: 'miss', slot: null });
    }
  },

  draw(ctx, R) {
    const s = this.state;
    R.clear('#0b0817');

    for (const br of s.bricks) {
      if (br.alive) R.rect(br.x + 1, br.y + 1, BW - 4, BH - 4, br.color);
    }

    s.slots.forEach((slot) => {
      const px = s.paddles[slot];
      R.rect(px, PY, PW, PH, COLORS[slot]);
      R.text(slot, px + PW / 2, PY + 36, { size: 16, color: COLORS[slot], align: 'center', weight: 900 });
    });

    if (s.mode === 'play' && s.serveTimer <= 0) R.rect(s.ball.x - RB, s.ball.y - RB, RB * 2, RB * 2, '#ffffff');

    R.text(`Vidas: ${'♥'.repeat(s.lives)}${'♡'.repeat(LIVES - s.lives)}`, 20, 26, { size: 20, color: '#ff6fb5', weight: 900 });
    R.text(`Puntos: ${s.score}`, W - 20, 26, { size: 20, color: '#ffc53d', align: 'right', weight: 900 });
    if (s.mode === 'play') R.text(s.message, W / 2, 26, { size: 16, color: '#b9a8ff', align: 'center', weight: 800 });

    if (s.mode === 'over') {
      R.rect(0, 0, W, H, 'rgba(11,8,23,0.78)');
      R.text(s.message, W / 2, H / 2 - 10, { size: 44, color: '#ffc53d', align: 'center', weight: 900 });
      R.text('Pulsá START para revancha', W / 2, H / 2 + 40, { size: 20, color: '#d6d0f0', align: 'center' });
    }
  },
};
export { ladrillos };
