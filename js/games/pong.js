/**
 * Juego 1: Pong (2 jugadores). Clon original, arte/sonido propios (canvas + WebAudio).
 *
 * Entradas: up/down por jugador. El host es la autoridad; cada tick aplica velocidad
 * limitada y rebotes con "spin" según dónde impacta la paleta.
 */
import { clamp, rand } from '../core.js';

const W = 960, H = 540;
const PADDLE_W = 14, PADDLE_H = 96, PADDLE_MARGIN = 34;
const BALL_R = 9;
const BASE_SPEED = 380;
const MAX_SPEED = 900;
const WIN_SCORE = 7;

const pong = {
  id: 'pong',
  name: 'Pong',
  blurb: 'Clasico: dos paletas, una bola. 2 jugadores.',
  minPlayers: 2,
  maxPlayers: 2,
  seats: ['P1', 'P2'],
  width: W,
  height: H,

  create() {
    return {
      mode: 'serve', // serve | play | over
      tick: 0,
      score: { P1: 0, P2: 0 },
      paddles: { P1: { y: H / 2 - PADDLE_H / 2 }, P2: { y: H / 2 - PADDLE_H / 2 } },
      ball: { x: W / 2, y: H / 2, vx: 0, vy: 0, r: BALL_R },
      serveTo: 'P2',
      message: 'PRESIONA START EN CUALQUIER MANDO',
      winner: null
    };
  },

  reset() { this.state = this.create(); },

  /** @param {object} ctx {dt, inputs:{[slot]:input}, tick, emit} */
  update(ctx) {
    const s = this.state;
    const { dt, inputs } = ctx;
    s.tick++;

    if (s.mode === 'over') {
      if (inputs.P1?.start || inputs.P2?.start) {
        this.reset();
        s.message = 'NUEVO JUEGO';
      }
      return;
    }

    // Movimiento de paletas (velocidad constante, acotada)
    const speed = 520;
    for (const slot of ['P1', 'P2']) {
      const inp = inputs[slot];
      if (!inp) continue;
      let dir = 0;
      if (inp.up) dir -= 1;
      if (inp.down) dir += 1;
      const p = s.paddles[slot];
      p.y = clamp(p.y + dir * speed * dt, 0, H - PADDLE_H);
    }

    // Servicio inicial
    if (s.mode === 'serve') {
      if (inputs.P1?.start || inputs.P2?.start) {
        s.mode = 'play';
        s.message = '';
        launch(s, s.serveTo === 'P1' ? 1 : -1);
      }
      return;
    }

    // Física de bola
    const b = s.ball;
    b.x += b.vx * dt;
    b.y += b.vy * dt;

    // Rebote superior/inferior
    if (b.y - b.r < 0) { b.y = b.r; b.vy = Math.abs(b.vy); bounceSpike(b, 0); }
    if (b.y + b.r > H) { b.y = H - b.r; b.vy = -Math.abs(b.vy); bounceSpike(b, 1); }

    // Colisión con paletas (AABB simple)
    for (const slot of ['P1', 'P2']) {
      const p = s.paddles[slot];
      const px = slot === 'P1' ? PADDLE_MARGIN : W - PADDLE_MARGIN - PADDLE_W;
      const py = p.y;
      const hittingLeft = slot === 'P1' && b.vx < 0 && b.x - b.r < px + PADDLE_W && b.x + b.r > px && b.y > py - b.r && b.y < py + PADDLE_H + b.r;
      const hittingRight = slot === 'P2' && b.vx > 0 && b.x + b.r > W - PADDLE_MARGIN && b.x - b.r < W - PADDLE_MARGIN + PADDLE_W && b.y > py - b.r && b.y < py + PADDLE_H + b.r;
      if (hittingLeft || hittingRight) {
        const dir = slot === 'P1' ? 1 : -1;
        b.x = slot === 'P1' ? px + PADDLE_W + b.r : W - PADDLE_MARGIN - b.r;
        // Impacto relativo a la centro de la paleta: -1 arriba, +1 abajo
        const center = py + PADDLE_H / 2;
        const offset = clamp((b.y - center) / (PADDLE_H / 2), -1, 1);
        const speedNow = Math.min(MAX_SPEED, Math.hypot(b.vx, b.vy) * 1.03);
        const angle = offset * (Math.PI / 3); // ±60°
        b.vx = dir * Math.cos(angle) * speedNow;
        b.vy = Math.sin(angle) * speedNow;
        // Pequeña aleatoriedad para que no sea perfectamente predecible
        if (Math.abs(b.vy) < 80) b.vy = (Math.random() < 0.5 ? -1 : 1) * 90;
        ctx.emit?.({ t: 'hit', slot, at: s.tick });
      }
    }

    // Punto
    if (b.x + b.r < 0) {
      s.score.P2++;
      afterPoint(s, ctx, 'P2');
    } else if (b.x - b.r > W) {
      s.score.P1++;
      afterPoint(s, ctx, 'P1');
    }

    if (s.score.P1 >= WIN_SCORE || s.score.P2 >= WIN_SCORE) {
      s.mode = 'over';
      s.winner = s.score.P1 >= WIN_SCORE ? 'P1' : 'P2';
      s.message = `JUGADOR ${s.winner} GANA ${s.score.P1}-${s.score.P2}`;
      ctx.emit?.({ t: 'win', winner: s.winner, score: s.score });
    }
  },

  draw(ctx, R) {
    const s = this.state;
    const { ctx: c, W: w, H: h } = R;
    // Fondo "salón" con retícula
    c.fillStyle = '#0b1020';
    c.fillRect(0, 0, w, h);
    c.strokeStyle = 'rgba(120,170,255,0.10)';
    c.lineWidth = 2;
    for (let x = 0; x <= w; x += 48) { c.beginPath(); c.moveTo(x, 0); c.lineTo(x, h); c.stroke(); }
    for (let y = 0; y <= h; y += 48) { c.beginPath(); c.moveTo(0, y); c.lineTo(w, y); c.stroke(); }

    // Red central
    c.setLineDash([12, 16]);
    c.strokeStyle = 'rgba(255,255,255,0.18)';
    c.lineWidth = 4;
    c.beginPath(); c.moveTo(w / 2, 0); c.lineTo(w / 2, h); c.stroke();
    c.setLineDash([]);

    // Paletas
    drawPaddle(c, s.paddles.P1.y, '#4dd0ff', 'P1');
    drawPaddle(c, s.paddles.P2.y, '#ff6b9d', 'P2');

    // Bola
    const b = s.ball;
    const g = c.createRadialGradient(b.x, b.y, 1, b.x, b.y, b.r * 3);
    g.addColorStop(0, '#ffffff'); g.addColorStop(0.4, '#ffe66d'); g.addColorStop(1, 'rgba(255,120,60,0)');
    c.fillStyle = g; c.beginPath(); c.arc(b.x, b.y, b.r * 3, 0, Math.PI * 2); c.fill();
    c.fillStyle = '#fff'; c.beginPath(); c.arc(b.x, b.y, b.r, 0, Math.PI * 2); c.fill();

    // HUD
    R.text(String(s.score.P1), w / 2 - 90, 84, { size: 64, color: '#4dd0ff', align: 'right', weight: 800 });
    R.text(String(s.score.P2), w / 2 + 90, 84, { size: 64, color: '#ff6b9d', align: 'left', weight: 800 });

    if (s.mode === 'serve') {
      R.text(s.message, w / 2, h / 2 + 60, { size: 22, color: 'rgba(255,255,255,0.75)', align: 'center' });
    }
    if (s.mode === 'over') {
      R.text(s.message, w / 2, h / 2, { size: 44, color: '#ffe66d', align: 'center', weight: 800 });
      R.text('Pulsa START para reiniciar', w / 2, h / 2 + 50, { size: 20, color: 'rgba(255,255,255,0.8)', align: 'center' });
    }

    // Indicador de quién sirve
    R.text('SIRVE: ' + s.serveTo, 24, h - 24, { size: 16, color: 'rgba(255,255,255,0.55)' });
  }
};

function drawPaddle(c, y, color, label) {
  const x = label === 'P1' ? PADDLE_MARGIN : W - PADDLE_MARGIN - PADDLE_W;
  const g = c.createLinearGradient(x, 0, x + PADDLE_W, 0);
  g.addColorStop(0, 'rgba(255,255,255,0.25)'); g.addColorStop(0.4, color); g.addColorStop(1, 'rgba(0,0,0,0.35)');
  c.fillStyle = g;
  c.beginPath();
  const r = 8;
  c.moveTo(x + r, y); c.arcTo(x + PADDLE_W, y, x + PADDLE_W, y + PADDLE_H, r); c.arcTo(x + PADDLE_W, y + PADDLE_H, x, y + PADDLE_H, r); c.arcTo(x, y + PADDLE_H, x, y, r); c.arcTo(x, y, x + PADDLE_W, y, r);
  c.closePath(); c.fill();
}

function bounceSpike(b, side) {
  // Solo cambia la dirección vertical; el spin ya se aplicó en la paleta.
  if (!Number.isFinite(b.vy)) b.vy = rand(-200, 200);
}

function launch(s, dir) {
  const b = s.ball;
  b.x = W / 2; b.y = H / 2;
  const speed = BASE_SPEED * (0.9 + Math.random() * 0.25);
  const angle = rand(-0.5, 0.5);
  b.vx = Math.cos(angle) * speed * dir;
  b.vy = Math.sin(angle) * speed;
}

function afterPoint(s, ctx, scorer) {
  s.serveTo = scorer;
  s.mode = 'serve';
  s.message = `PUNTO PARA ${scorer} — PRESIONA START`;
  s.ball.vx = 0; s.ball.vy = 0;
  s.paddles.P1.y = H / 2 - PADDLE_H / 2;
  s.paddles.P2.y = H / 2 - PADDLE_H / 2;
  ctx.emit?.({ t: 'point', scorer });
}
export { pong };
