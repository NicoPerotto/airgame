/**
 * Juego 2: Bomber Arena (2-4 jugadores).
 * Arena en rejilla, bombas en cruz, bloques destructibles e indestructibles.
 * Host autoritativo; estado serializable.
 */
import { clamp, dist2 } from '../core.js';

const CW = 44, CH = 44;
const COLS = 16, ROWS = 11;
const W = COLS * CW, H = ROWS * CH;
const BOMB_TIMER = 2.2;
const FIRE_TIME = 0.45;
const POWER = 2;
const MOVE_SPEED = 170;
const PLAYER_R = 14;

const SLOTS = ['P1', 'P2', 'P3', 'P4'];
const SPAWNS = {
  P1: { cx: 1, cy: 1 },
  P2: { cx: COLS - 2, cy: 1 },
  P3: { cx: 1, cy: ROWS - 2 },
  P4: { cx: COLS - 2, cy: ROWS - 2 }
};
const COLORS = { P1: '#4dd0ff', P2: '#ff6b9d', P3: '#9d8bff', P4: '#7ee787' };

const bomberman = {
  id: 'bomberman',
  name: 'Bomber Arena',
  blurb: 'Bombas, bloques destructibles y ultima persona en pie. 2-4 jugadores.',
  minPlayers: 2,
  maxPlayers: 4,
  seats: SLOTS,
  width: W,
  height: H,

  create() {
    const active = Array.isArray(this.activeSlots) && this.activeSlots.length ? this.activeSlots : SLOTS;
    const grid = [];
    for (let y = 0; y < ROWS; y++) {
      const row = [];
      for (let x = 0; x < COLS; x++) {
        const border = x === 0 || y === 0 || x === COLS - 1 || y === ROWS - 1;
        const pillar = !border && x % 2 === 0 && y % 2 === 0;
        if (border || pillar) row.push('solid');
        else row.push(Math.random() < 0.72 ? 'brick' : 'floor');
      }
      grid.push(row);
    }
    // clear spawn areas
    for (const slot of SLOTS) {
      const { cx, cy } = SPAWNS[slot];
      for (const [dx, dy] of [[0,0],[1,0],[-1,0],[0,1],[0,-1]]) {
        const x = cx + dx, y = cy + dy;
        if (y >= 0 && y < ROWS && x >= 0 && x < COLS && grid[y][x] !== 'solid') grid[y][x] = 'floor';
      }
    }

    const players = {};
    for (const slot of SLOTS) {
      const sp = SPAWNS[slot];
      players[slot] = {
        slot,
        active: active.includes(slot),
        x: sp.cx * CW + CW / 2,
        y: sp.cy * CH + CH / 2,
        alive: active.includes(slot),
        bombCooldown: 0,
        power: 0,
        color: COLORS[slot],
      };
    }

    return {
      mode: 'countdown',
      tick: 0,
      grid,
      players,
      bombs: [],
      explosions: [],
      powerups: [],
      countdown: 3,
      winner: null,
      message: 'EMPIEZA EN 3...',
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

    for (const slot of SLOTS) {
      const p = s.players[slot];
      if (!p.active || !p.alive) continue;
      const inp = inputs[slot] || {};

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
        movePlayer(s, p, dx * MOVE_SPEED * dt, dy * MOVE_SPEED * dt);
      }

      p.bombCooldown = Math.max(0, p.bombCooldown - dt);
      if (inp.actionA && p.bombCooldown <= 0 && canPlace(s, p)) {
        const range = POWER + (p.power || 0);
        s.bombs.push({ owner: slot, x: Math.floor(p.x / CW), y: Math.floor(p.y / CH), timer: BOMB_TIMER, range });
        p.bombCooldown = 0.35;
        ctx.emit?.({ t: 'bomb', slot });
      }
    }

    // Bombs
    for (let i = s.bombs.length - 1; i >= 0; i--) {
      const b = s.bombs[i];
      b.timer -= dt;
      if (b.timer <= 0) { explode(s, b, ctx); s.bombs.splice(i, 1); }
    }

    // Explosions
    for (let i = s.explosions.length - 1; i >= 0; i--) {
      s.explosions[i].timer -= dt;
      if (s.explosions[i].timer <= 0) s.explosions.splice(i, 1);
    }

    // Damage: check all explosion cells
    const hazard = new Set();
    for (const e of s.explosions) {
      for (const cell of e.cells) hazard.add(`${cell.x},${cell.y}`);
    }
    for (const slot of SLOTS) {
      const p = s.players[slot];
      if (!p.active || !p.alive) continue;
      const cx = Math.floor(p.x / CW), cy = Math.floor(p.y / CH);
      if (hazard.has(`${cx},${cy}`)) {
        p.alive = false;
        ctx.emit?.({ t: 'kill', slot });
      }
    }

    // Powerups
    for (let i = s.powerups.length - 1; i >= 0; i--) {
      const pu = s.powerups[i];
      pu.life -= dt;
      if (pu.life <= 0) { s.powerups.splice(i, 1); continue; }
      for (const slot of SLOTS) {
        const p = s.players[slot];
        if (!p.active || !p.alive) continue;
        if (dist2(p.x, p.y, pu.x, pu.y) < (PLAYER_R + 12) ** 2) {
          p.power = Math.min(3, (p.power || 0) + 1);
          s.powerups.splice(i, 1);
          ctx.emit?.({ t: 'powerup', slot });
          break;
        }
      }
    }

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
    const { ctx: c } = R;

    c.fillStyle = '#0d0f1a';
    c.fillRect(0, 0, W, H);

    for (let y = 0; y < ROWS; y++) {
      for (let x = 0; x < COLS; x++) {
        const t = s.grid[y][x];
        const px = x * CW, py = y * CH;
        if (t === 'solid') {
          c.fillStyle = '#2a2f45'; c.fillRect(px + 2, py + 2, CW - 4, CH - 4);
          c.fillStyle = '#3b4261'; c.fillRect(px + 6, py + 6, CW - 12, CH - 12);
        } else if (t === 'brick') {
          c.fillStyle = '#6b3a2a'; c.fillRect(px + 2, py + 2, CW - 4, CH - 4);
          c.fillStyle = '#8a4a36'; c.fillRect(px + 4, py + 4, CW - 8, CH / 2 - 5);
          c.fillStyle = '#7a4030'; c.fillRect(px + 4, py + CH / 2 + 1, CW - 8, CH / 2 - 5);
        } else {
          c.fillStyle = '#151a2b'; c.fillRect(px + 1, py + 1, CW - 2, CH - 2);
        }
      }
    }

    for (const pu of s.powerups) {
      const alpha = 0.55 + 0.45 * Math.sin((pu.life || 1) * 8);
      R.circle(pu.x, pu.y, 10, `rgba(255,214,102,${alpha})`);
      R.text('+', pu.x, pu.y + 5, { size: 16, color: '#222', align: 'center', weight: 800 });
    }

    for (const b of s.bombs) {
      const cx = b.x * CW + CW / 2, cy = b.y * CH + CH / 2;
      const pulse = 1 + Math.sin((BOMB_TIMER - b.timer) * 10) * 0.08;
      R.circle(cx, cy, 14 * pulse, '#1b1f33');
      R.circle(cx, cy, 10 * pulse, '#2f3555');
      R.circle(cx, cy, 4, '#ffb347');
    }

    for (const e of s.explosions) {
      const a = clamp(e.timer / FIRE_TIME, 0, 1);
      for (const cell of e.cells) {
        const cx = cell.x * CW + CW / 2, cy = cell.y * CH + CH / 2;
        R.circle(cx, cy, 18 * (0.7 + 0.3 * a), `rgba(255,150,60,${0.55 * a})`);
        R.circle(cx, cy, 10 * (0.8 + 0.2 * a), `rgba(255,230,150,${0.8 * a})`);
      }
    }

    for (const slot of SLOTS) {
      const p = s.players[slot];
      if (!p.active) continue;
      if (!p.alive) {
        R.text('X', p.x, p.y + 7, { size: 24, color: 'rgba(255,90,90,0.8)', align: 'center', weight: 800 });
        continue;
      }
      R.circle(p.x, p.y, PLAYER_R, p.color);
      R.circle(p.x, p.y, PLAYER_R * 0.45, 'rgba(255,255,255,0.85)');
      R.text(slot, p.x, p.y - PLAYER_R - 8, { size: 14, color: p.color, align: 'center', weight: 800 });
      if ((p.power || 0) > 0) R.text(`+${p.power}`, p.x + PLAYER_R + 10, p.y - PLAYER_R, { size: 12, color: '#ffd666', weight: 700 });
    }

    const activeSlots = SLOTS.filter((sl) => s.players[sl].active);
    const alive = activeSlots.filter((sl) => s.players[sl].alive).length;
    R.text(`VIVOS: ${alive}/${activeSlots.length}`, 16, 30, { size: 18, color: 'rgba(255,255,255,0.8)' });
    if (s.mode === 'countdown') R.text(s.message, W / 2, H / 2, { size: 54, color: '#ffe66d', align: 'center', weight: 800 });
    if (s.mode === 'over') {
      R.text(s.message, W / 2, H / 2, { size: 44, color: '#ffe66d', align: 'center', weight: 800 });
      R.text('Pulsa START para reiniciar', W / 2, H / 2 + 50, { size: 20, color: 'rgba(255,255,255,0.8)', align: 'center' });
    }
  }
};

function isBlocked(grid, x, y) {
  if (x < 0 || y < 0 || x >= COLS || y >= ROWS) return true;
  const t = grid[y][x];
  return t === 'solid' || t === 'brick';
}

function canPlace(s, p) {
  const cx = Math.floor(p.x / CW), cy = Math.floor(p.y / CH);
  if (cx < 0 || cy < 0 || cx >= COLS || cy >= ROWS) return false;
  if (s.grid[cy][cx] !== 'floor') return false;
  return !s.bombs.some((b) => b.x === cx && b.y === cy);
}

function movePlayer(s, p, dx, dy) {
  const tryMove = (nx, ny) => {
    // check the cell the player's center would be in and also corners
    const r = PLAYER_R - 2;
    const points = [[nx - r, ny - r], [nx + r, ny - r], [nx - r, ny + r], [nx + r, ny + r]];
    for (const [px, py] of points) {
      const cx = Math.floor(px / CW), cy = Math.floor(py / CH);
      if (isBlocked(s.grid, cx, cy)) return false;
    }
    return true;
  };
  const nx = clamp(p.x + dx, CW / 2, W - CW / 2);
  const ny = clamp(p.y + dy, CH / 2, H - CH / 2);
  if (tryMove(nx, p.y)) p.x = nx;
  if (tryMove(p.x, ny)) p.y = ny;
}

function explode(s, b, ctx) {
  const cells = [];
  const seen = new Set();
  const add = (x, y) => {
    const k = `${x},${y}`;
    if (seen.has(k)) return 'stop';
    if (x < 0 || y < 0 || x >= COLS || y >= ROWS) return 'stop';
    const t = s.grid[y][x];
    if (t === 'solid') return 'stop';
    seen.add(k);
    cells.push({ x, y });
    if (t === 'brick') {
      s.grid[y][x] = 'floor';
      if (Math.random() < 0.2) s.powerups.push({ x: x * CW + CW / 2, y: y * CH + CH / 2, life: 18 });
      return 'stop'; // explosion stops after breaking brick
    }
    return 'continue';
  };

  add(b.x, b.y);
  const dirs = [[1,0],[-1,0],[0,1],[0,-1]];
  for (const [dx, dy] of dirs) {
    for (let i = 1; i <= b.range; i++) {
      const res = add(b.x + dx * i, b.y + dy * i);
      if (res === 'stop') break;
    }
  }

  s.explosions.push({ x: b.x * CW + CW / 2, y: b.y * CH + CH / 2, timer: FIRE_TIME, cells });
  // chain reaction: detonate other bombs hit
  for (const other of s.bombs) {
    if (other === b || other.timer <= 0) continue;
    if (cells.some(c => c.x === other.x && c.y === other.y)) other.timer = 0.01;
  }
  ctx.emit?.({ t: 'explode', x: b.x, y: b.y });
}

export { bomberman };
