/**
 * Juego 3: Duelo de tanques 2D (2-4 jugadores), arena con obstáculos.
 *
 * Clon original. Tanques giran suavemente hacia la dirección de movimiento,
 * disparan con cooldown y coliden con bloques y otros tanques. Los muertos
 * respawn en su punto de inicio tras 2.2s. Termina cuando queda 1 vivo.
 *
 * Entradas: ejes/direcciones para mover+apuntar, actionA para disparar,
 * actionB para escudo temporal (reduce daño).
 */
import { clamp, dist2 } from '../core.js';

const W = 1000, H = 620;
const TANK_R = 18;
const BULLET_R = 5;
const MOVE_SPEED = 230;
const TURN_SPEED = 4.0;
const BULLET_SPEED = 640;
const BULLET_LIFE = 2.2;
const DAMAGE = 24;
const MAX_HP = 100;
const RESPAWN_TIME = 2.2;

const SLOTS = ['P1', 'P2', 'P3', 'P4'];
const STARTS = {
  P1: { x: 150, y: H / 2, a: 0 },
  P2: { x: W - 150, y: H / 2, a: Math.PI },
  P3: { x: W / 2, y: 140, a: Math.PI / 2 },
  P4: { x: W / 2, y: H - 140, a: -Math.PI / 2 }
};

const COLORS = { P1: '#4dd0ff', P2: '#ff6b9d', P3: '#9d8bff', P4: '#7ee787' };

const tanks = {
  id: 'tanks',
  name: 'Duelo de Tanques',
  blurb: 'Tanques, balas y obstáculos. 2-4 jugadores, último en pie.',
  minPlayers: 2,
  maxPlayers: 4,
  seats: SLOTS,
  width: W,
  height: H,

  create() {
    const active = Array.isArray(this.activeSlots) && this.activeSlots.length ? this.activeSlots : SLOTS;
    const obstacles = buildObstacles();
    const players = {};
    for (const slot of SLOTS) {
      const s = STARTS[slot];
      players[slot] = {
        slot, active: active.includes(slot), x: s.x, y: s.y, a: s.a,
        hp: MAX_HP, alive: active.includes(slot), cooldown: 0, respawn: 0, shield: 0,
        color: COLORS[slot], shots: 0
      };
    }
    return {
      mode: 'countdown',
      tick: 0,
      players,
      bullets: [],
      obstacles,
      countdown: 3,
      winner: null,
      message: 'EMPIEZA EN 3...',
      score: { P1: 0, P2: 0, P3: 0, P4: 0 }
    };
  },

  reset() { this.state = this.create(); },

  update(ctx) {
    const s = this.state;
    const { dt, inputs } = ctx;
    s.tick++;

    if (s.mode === 'over') {
      if (SLOTS.some((sl) => inputs[sl]?.start)) this.reset();
      return;
    }
    if (s.mode === 'countdown') {
      s.countdown -= dt;
      if (s.countdown <= 0) { s.mode = 'playing'; s.message = ''; }
      else s.message = `EMPIEZA EN ${Math.ceil(s.countdown)}`;
    }

    // Jugadores
    for (const slot of SLOTS) {
      const p = s.players[slot];
      if (!p.active) continue;
      const inp = inputs[slot];
      if (!inp) continue;

      if (!p.alive) {
        p.respawn -= dt;
        if (p.respawn <= 0) respawn(s, p, slot);
        continue;
      }

      // Movimiento + orientación
      let dx = 0, dy = 0;
      const ax = inp.axisX || 0, ay = inp.axisY || 0;
      const mag = Math.hypot(ax, ay);
      if (mag > 0.35) { dx = ax / mag; dy = ay / mag; }
      else {
        if (inp.left) dx -= 1;
        if (inp.right) dx += 1;
        if (inp.up) dy -= 1;
        if (inp.down) dy += 1;
      }
      if (dx || dy) {
        if (dx && dy) { dx *= Math.SQRT1_2; dy *= Math.SQRT1_2; }
        const desired = Math.atan2(dy, dx);
        let da = desired - p.a;
        while (da > Math.PI) da -= Math.PI * 2;
        while (da < -Math.PI) da += Math.PI * 2;
        p.a += clamp(da, -TURN_SPEED * dt, TURN_SPEED * dt);
        p.x += Math.cos(p.a) * MOVE_SPEED * dt;
        p.y += Math.sin(p.a) * MOVE_SPEED * dt;
        resolveObstacle(s, p);
        p.x = clamp(p.x, TANK_R, W - TANK_R);
        p.y = clamp(p.y, TANK_R, H - TANK_R);
      }

      // Disparo
      p.cooldown -= dt;
      if (inp.actionA && p.cooldown <= 0) {
        p.cooldown = 0.3;
        const nx = Math.cos(p.a), ny = Math.sin(p.a);
        s.bullets.push({
          x: p.x + nx * (TANK_R + 8),
          y: p.y + ny * (TANK_R + 8),
          vx: nx * BULLET_SPEED,
          vy: ny * BULLET_SPEED,
          life: BULLET_LIFE,
          by: slot,
          r: BULLET_R
        });
        p.shots++;
        ctx.emit?.({ t: 'shoot', slot, x: p.x, y: p.y, a: p.a });
      }

      // Escudo
      if (inp.actionB && !p.shield) { p.shield = 4; ctx.emit?.({ t: 'shield', slot }); }
      if (p.shield > 0) p.shield -= dt;
    }

    // Balas
    for (let i = s.bullets.length - 1; i >= 0; i--) {
      const b = s.bullets[i];
      b.x += b.vx * dt;
      b.y += b.vy * dt;
      b.life -= dt;

      let dead = b.life <= 0 || b.x < 0 || b.x > W || b.y < 0 || b.y > H;
      if (!dead && collidesObstacle(s, b.x, b.y, b.r)) dead = true;

      if (!dead) {
        for (const slot of SLOTS) {
          const p = s.players[slot];
          if (!p.active || !p.alive || p.slot === b.by) continue;
          if (dist2(b.x, b.y, p.x, p.y) < (TANK_R + b.r) ** 2) {
            const dmg = p.shield > 0 ? DAMAGE * 0.4 : DAMAGE;
            p.hp = Math.max(0, p.hp - dmg);
            ctx.emit?.({ t: 'hit', by: b.by, slot, hp: p.hp });
            if (p.hp <= 0) {
              p.alive = false;
              p.respawn = RESPAWN_TIME;
              s.score[b.by] = (s.score[b.by] || 0) + 1;
              ctx.emit?.({ t: 'kill', slot, by: b.by });
            }
            dead = true;
            break;
          }
        }
      }
      if (dead) s.bullets.splice(i, 1);
    }

    // Fin
    const alive = SLOTS.filter((sl) => s.players[sl].active && s.players[sl].alive);
    if (alive.length <= 1 && s.mode === 'playing') {
      s.mode = 'over';
      s.winner = alive[0] || null;
      s.message = s.winner ? `JUGADOR ${s.winner} GANA` : 'EMPATE';
      ctx.emit?.({ t: 'win', winner: s.winner });
    }
  },

  draw(ctx, R) {
    const s = this.state;
    const { ctx: c, W: w, H: h } = R;

    c.fillStyle = '#0e1118';
    c.fillRect(0, 0, w, h);
    c.strokeStyle = 'rgba(120,170,255,0.06)';
    c.lineWidth = 2;
    for (let x = 0; x <= w; x += 50) { c.beginPath(); c.moveTo(x, 0); c.lineTo(x, h); c.stroke(); }
    for (let y = 0; y <= h; y += 50) { c.beginPath(); c.moveTo(0, y); c.lineTo(w, y); c.stroke(); }

    // Obstáculos
    for (const o of s.obstacles) {
      c.fillStyle = '#3a3f55';
      c.fillRect(o.x, o.y, o.w, o.h);
      c.fillStyle = 'rgba(255,255,255,0.10)';
      c.fillRect(o.x + 6, o.y + 6, o.w - 12, 6);
      c.fillStyle = '#262a3b';
      c.fillRect(o.x, o.y + o.h - 8, o.w, 8);
    }

    // Balas
    for (const b of s.bullets) {
      R.circle(b.x, b.y, b.r + 4, 'rgba(255,200,80,0.25)');
      R.circle(b.x, b.y, b.r, '#ffd166');
    }

    // Tanques
    for (const slot of SLOTS) {
      const p = s.players[slot];
      if (!p.active) continue;
      if (p.alive) {
        R.circle(p.x, p.y, TANK_R, p.color);
        c.save();
        c.translate(p.x, p.y);
        c.rotate(p.a);
        c.fillStyle = p.color;
        c.fillRect(0, -4, TANK_R + 16, 8);
        c.restore();
        c.fillStyle = 'rgba(0,0,0,0.25)';
        c.beginPath(); c.arc(p.x, p.y, TANK_R * 0.5, 0, Math.PI * 2); c.fill();

        // Barra de vida
        const bw = 46;
        c.fillStyle = 'rgba(0,0,0,0.55)';
        c.fillRect(p.x - bw / 2, p.y - TANK_R - 24, bw, 7);
        c.fillStyle = p.hp > 50 ? '#7ee787' : p.hp > 25 ? '#ffd166' : '#ff6b6b';
        c.fillRect(p.x - bw / 2, p.y - TANK_R - 24, bw * (p.hp / MAX_HP), 7);
        R.text(String(Math.round(p.hp)), p.x, p.y - TANK_R - 34, { size: 14, color: '#fff', align: 'center', weight: 700 });

        if (p.shield > 0) {
          c.strokeStyle = 'rgba(140,220,255,0.85)';
          c.lineWidth = 2.5;
          c.beginPath(); c.arc(p.x, p.y, TANK_R + 9, 0, Math.PI * 2); c.stroke();
        }
      } else {
        R.text('💤', p.x, p.y + 8, { size: 24, align: 'center' });
        R.text(Math.ceil(p.respawn), p.x, p.y - TANK_R - 14, { size: 16, color: 'rgba(255,255,255,0.7)', align: 'center' });
      }
      R.text(slot, p.x, p.y - TANK_R - 44, { size: 14, color: p.color, align: 'center', weight: 800 });
    }

    // HUD
    const activeSlots = SLOTS.filter((sl) => s.players[sl].active);
    R.text(`BALAS: ${s.bullets.length}    VIVOS: ${activeSlots.filter((sl) => s.players[sl].alive).length}/${activeSlots.length}`, 20, 34, { size: 18, color: 'rgba(255,255,255,0.8)' });
    if (s.mode === 'countdown') R.text(s.message, w / 2, h / 2, { size: 54, color: '#ffe66d', align: 'center', weight: 800 });
    if (s.mode === 'over') {
      R.text(s.message, w / 2, h / 2, { size: 46, color: '#ffe66d', align: 'center', weight: 800 });
      R.text('Pulsa START para reiniciar', w / 2, h / 2 + 54, { size: 20, color: 'rgba(255,255,255,0.8)', align: 'center' });
    }
  }
};



function buildObstacles() {
  const blocks = [];
  const add = (x, y, w, h) => blocks.push({ x, y, w, h });
  add(W / 2 - 14, 0, 28, 170);
  add(W / 2 - 14, H - 170, 28, 170);
  add(0, H / 2 - 14, W / 2, 28);
  add(W / 2, H / 2 - 14, W / 2, 28);
  add(120, 120, 130, 24);
  add(750, 120, 130, 24);
  add(120, H - 144, 130, 24);
  add(750, H - 144, 130, 24);
  add(W / 2 - 65, H / 2 - 65, 130, 130);
  return blocks;
}

function collidesObstacle(s, x, y, r = 0) {
  for (const o of s.obstacles) {
    if (x + r > o.x && x - r < o.x + o.w && y + r > o.y && y - r < o.y + o.h) return true;
  }
  return false;
}

function resolveObstacle(s, p) {
  for (const o of s.obstacles) {
    const cx = clamp(p.x, o.x, o.x + o.w);
    const cy = clamp(p.y, o.y, o.y + o.h);
    const dx = p.x - cx, dy = p.y - cy;
    const d = Math.hypot(dx, dy);
    if (d < TANK_R) {
      if (d === 0) {
        const left = p.x - o.x, right = o.x + o.w - p.x;
        const top = p.y - o.y, bottom = o.y + o.h - p.y;
        const m = Math.min(left, right, top, bottom);
        if (m === left) p.x = o.x - TANK_R;
        else if (m === right) p.x = o.x + o.w + TANK_R;
        else if (m === top) p.y = o.y - TANK_R;
        else p.y = o.y + o.h + TANK_R;
      } else {
        p.x = cx + (dx / d) * TANK_R;
        p.y = cy + (dy / d) * TANK_R;
      }
    }
  }
}

function respawn(s, p, slot) {
  const st = STARTS[slot];
  p.x = st.x; p.y = st.y; p.a = st.a;
  p.hp = MAX_HP; p.alive = true; p.respawn = 0; p.shield = 0;
}
export { tanks };
