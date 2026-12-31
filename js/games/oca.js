/* La Gran Carrera — tablero en espiral con los minijuegos. 2 a 4 jugadores. Cada uno tira su dado con A. Gana el primero en llegar al centro. */
import { SLOTS, COLORS, activeSlots, sampleTaps, restartOnStart } from './common.js';
import { loadGameModule, getGameMeta } from '../registry.js';

const W = 960, H = 540;
const GOAL = 80;
const N = 11, CS = 33;                       // grilla 11x11
const BX = Math.round((W - N * CS) / 2), BY = 92;
const CENTER = { x0: 3, x1: 7 };             // bloque central (3..7) reservado para los dados
const RANK_IDS = ['memoria', 'punteria', 'ritmo', 'serpientes', 'oleadas'];
const SURPRISE_IDS = ['persecucion', 'bomba'];
const COOP_IDS = { ladrillos: 200, asteroides: 150, laberinto: 60 };
const DUEL_IDS = ['tresenraya', 'apila'];
const RANK_SIDES = [12, 8, 6, 4];
const SURPRISE_SPOTS = new Set([9, 18, 27, 36, 45, 54, 63, 72]);
const COOP_SPOTS = new Set([13, 26, 39, 52, 65, 78]);
const INTRO_T = 2.5, RESOLVE_T = 1.8, SPIN_T = 0.9, MOVE_SPEED = 6, MAX_GAME_T = 120, ROLL_WAIT = 12;
const ALL_IDS = [...RANK_IDS, ...SURPRISE_IDS, ...Object.keys(COOP_IDS), ...DUEL_IDS];
const DIE_POS = [[-30, -22], [30, -22], [-30, 24], [30, 24]];
const PIPS = {
  1: [[0, 0]],
  2: [[-1, -1], [1, 1]],
  3: [[-1, -1], [0, 0], [1, 1]],
  4: [[-1, -1], [1, -1], [-1, 1], [1, 1]],
  5: [[-1, -1], [1, -1], [0, 0], [-1, 1], [1, 1]],
  6: [[-1, -1], [1, -1], [-1, 0], [1, 0], [-1, 1], [1, 1]],
};

const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];
const roll = (sides) => 1 + Math.floor(Math.random() * sides);

// Espiral: anillos de afuera hacia adentro, de a un anillo por vez; se toman las primeras GOAL casillas.
function buildTrack() {
  const cells = [];
  for (let k = 0; k < 3; k++) {
    const lo = k, hi = N - 1 - k;
    for (let x = lo; x <= hi; x++) cells.push([x, lo]);
    for (let y = lo + 1; y <= hi; y++) cells.push([hi, y]);
    for (let x = hi - 1; x >= lo; x--) cells.push([x, hi]);
    for (let y = hi - 1; y > lo; y--) cells.push([lo, y]);
  }
  return cells.slice(0, GOAL);
}
const TRACK = buildTrack();

function cellXY(i) {
  const [gx, gy] = TRACK[Math.max(0, Math.min(GOAL - 1, i))];
  return { x: BX + gx * CS, y: BY + gy * CS };
}

// Posición en pantalla de una ficha con avance fraccionario (sigue la espiral).
function tokenXY(f) {
  const v = Math.max(0, Math.min(GOAL - 1, f));
  const i0 = Math.floor(v), frac = v - i0;
  const a = cellXY(i0), b = cellXY(Math.min(GOAL - 1, i0 + 1));
  return { x: a.x + (b.x - a.x) * frac + CS / 2, y: a.y + (b.y - a.y) * frac + CS / 2 };
}

function advance(s, sl, n) {
  s.pos[sl] = Math.max(0, Math.min(GOAL, s.pos[sl] + n));
  if (!s.moved.includes(sl)) s.moved.push(sl);
}

function laberintoScore(st) {
  const ok = Object.values(st.done).every(Boolean);
  return ok ? Math.round(st.timer) + 50 : 0;
}

function nextEvent(s) {
  let ev;
  if (s.queue.length) {
    ev = s.queue.shift();
  } else {
    s.round++;
    ev = { kind: 'ranking', gameId: pick(RANK_IDS), slots: s.slots.slice() };
  }
  const name = getGameMeta(ev.gameId).name;
  s.ev = ev;
  s.phase = 'intro';
  s.timer = INTRO_T;
  s.rolls = {};
  s.rollOrder = [];
  s.rolled = {};
  s.spin = {};
  s.moved = [];
  s.message = '';
  if (ev.kind === 'ranking') s.note = `Ronda ${s.round}: ${name}`;
  else if (ev.kind === 'sorpresa') s.note = `Casilla sorpresa: ${name} (gana uno, tira 1d8)`;
  else if (ev.kind === 'coop') s.note = `Casilla cooperativa: ${name}`;
  else s.note = `Duelo ${ev.slots.join(' vs ')}: ${name}`;
}

function startGame(game, s) {
  const ev = s.ev;
  const sub = game._mods[ev.gameId];
  sub.activeSlots = ev.kind === 'duel' ? ['P1', 'P2'] : ev.slots;
  sub.state = sub.create();
  s.phase = 'game';
  s.subT = 0;
}

// Al terminar el minijuego se define quién tira y con qué dado; los dados los tira cada jugador con A.
function finishGame(s, st) {
  const ev = s.ev;
  if (ev.kind === 'ranking') {
    const scores = ev.gameId === 'memoria' ? st.scores : st.score;
    const order = s.slots.slice().sort((a, b) =>
      (scores[b] || 0) - (scores[a] || 0) || s.slots.indexOf(a) - s.slots.indexOf(b));
    order.forEach((sl, i) => { s.rolls[sl] = { sides: RANK_SIDES[i] || 4, sign: 1, value: null }; });
    s.message = `Puesto: ${order.join(' › ')}`;
  } else if (ev.kind === 'sorpresa') {
    const w = st.winner;
    if (w && s.slots.includes(w)) {
      s.rolls[w] = { sides: 8, sign: 1, value: null };
      s.message = `${w} gana y avanza 1d8`;
    } else {
      s.message = 'Nadie gana la sorpresa';
    }
  } else if (ev.kind === 'coop') {
    const score = ev.gameId === 'laberinto' ? laberintoScore(st) : st.score;
    const need = COOP_IDS[ev.gameId];
    if (score > need) {
      for (const sl of s.slots) s.rolls[sl] = { sides: 4, sign: 1, value: null };
      s.message = `¡Equipo con ${score} puntos! Todos avanzan 1d4`;
    } else {
      s.message = `Equipo con ${score} puntos (hacía falta más de ${need})`;
    }
  } else {
    const w = st.winner === 'P1' ? ev.slots[0] : st.winner === 'P2' ? ev.slots[1] : null;
    if (w) {
      const l = ev.slots.find((x) => x !== w);
      s.rolls[w] = { sides: 6, sign: 1, value: null };
      s.rolls[l] = { sides: 4, sign: -1, value: null };
      s.message = `${w} gana el duelo: avanza 1d6 · ${l} retrocede 1d4`;
    } else {
      s.message = 'Empate en el duelo: nadie se mueve';
    }
  }
  s.rollOrder = Object.keys(s.rolls);
  s.rolled = {};
  s.spin = {};
  s.awaitT = 0;
  if (!s.rollOrder.length) {
    s.phase = 'resolve';
    s.timer = RESOLVE_T;
  } else {
    s.phase = 'await';
  }
}

function doRoll(s, sl) {
  const r = s.rolls[sl];
  r.value = roll(r.sides);
  s.rolled[sl] = true;
  s.spin[sl] = SPIN_T;
  advance(s, sl, r.sign * r.value);
}

// Devuelve true si alguien llegó a la meta (fin del juego).
function landings(s) {
  const reached = s.slots.filter((sl) => s.pos[sl] >= GOAL);
  if (reached.length) {
    reached.sort((a, b) => s.slots.indexOf(a) - s.slots.indexOf(b));
    s.winner = reached[0];
    s.mode = 'over';
    s.phase = 'over';
    s.message = `¡Llegó ${reached[0]} al centro primero!`;
    return true;
  }
  const events = [];
  const seenDuel = new Set();
  for (const sl of s.moved) {
    for (const other of s.slots) {
      if (other === sl || s.pos[other] !== s.pos[sl] || s.pos[sl] === 0) continue;
      const key = [sl, other].sort().join('|');
      if (seenDuel.has(key)) continue;
      seenDuel.add(key);
      events.push({ kind: 'duel', gameId: pick(DUEL_IDS), slots: [sl, other] });
    }
  }
  const seenSpot = new Set();
  for (const sl of s.moved) {
    const p = s.pos[sl];
    if (seenSpot.has(p)) continue;
    if (SURPRISE_SPOTS.has(p)) {
      seenSpot.add(p);
      events.push({ kind: 'sorpresa', gameId: pick(SURPRISE_IDS), slots: s.slots.slice() });
    } else if (COOP_SPOTS.has(p)) {
      seenSpot.add(p);
      events.push({ kind: 'coop', gameId: pick(Object.keys(COOP_IDS)), slots: s.slots.slice() });
    }
  }
  s.queue.push(...events);
  return false;
}

/* ---------------- Dibujo ---------------- */

function roundRect(c, x, y, w, h, r) {
  c.beginPath();
  c.moveTo(x + r, y);
  c.lineTo(x + w - r, y);
  c.quadraticCurveTo(x + w, y, x + w, y + r);
  c.lineTo(x + w, y + h - r);
  c.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  c.lineTo(x + r, y + h);
  c.quadraticCurveTo(x, y + h, x, y + h - r);
  c.lineTo(x, y + r);
  c.quadraticCurveTo(x, y, x + r, y);
  c.closePath();
}

function polygon(c, x, y, r, n, fill) {
  c.beginPath();
  for (let i = 0; i < n; i++) {
    const a = -Math.PI / 2 + (i * Math.PI * 2) / n;
    const px = x + Math.cos(a) * r, py = y + Math.sin(a) * r;
    if (i === 0) c.moveTo(px, py); else c.lineTo(px, py);
  }
  c.closePath();
  c.fillStyle = fill;
  c.fill();
}

// Dado dibujado: d6 con puntos; el resto con su forma geométrica y el número. value null = todavía sin tirar.
function drawDie(R, x, y, size, sides, value, color) {
  const c = R.ctx, h = size / 2;
  c.save();
  c.shadowColor = 'rgba(0,0,0,0.55)';
  c.shadowBlur = 10;
  c.shadowOffsetY = 4;
  roundRect(c, x - h, y - h, size, size, 9);
  c.fillStyle = value === null ? '#3a2d66' : '#fbf7ff';
  c.fill();
  c.shadowBlur = 0;
  c.shadowOffsetY = 0;
  c.lineWidth = 3;
  c.strokeStyle = color;
  c.stroke();
  if (sides === 6 && value !== null) {
    c.fillStyle = '#0b0817';
    for (const [dx, dy] of PIPS[value] || []) {
      c.beginPath();
      c.arc(x + dx * size * 0.24, y + dy * size * 0.24, size * 0.075, 0, Math.PI * 2);
      c.fill();
    }
    c.restore();
    return;
  }
  if (value === null) {
    c.restore();
    R.text('?', x, y + size * 0.14, { size: size * 0.45, color: '#d6d0f0', align: 'center', weight: 900 });
    return;
  }
  const n = sides === 4 ? 3 : sides === 8 ? 4 : sides === 12 ? 5 : 4;
  polygon(c, x, y, size * 0.36, n, color);
  c.restore();
  R.text(String(value), x, y + size * 0.14, { size: size * 0.38, color: '#fff', align: 'center', weight: 900 });
}

function drawBoard(game, s, R) {
  const c = R.ctx;
  const grad = c.createLinearGradient(0, 0, 0, H);
  grad.addColorStop(0, '#24134f');
  grad.addColorStop(1, '#0b0817');
  c.fillStyle = grad;
  c.fillRect(0, 0, W, H);

  // Zona central donde aparecen los dados.
  const cx0 = BX + CENTER.x0 * CS, cy0 = BY + CENTER.x0 * CS;
  const cw = (CENTER.x1 - CENTER.x0 + 1) * CS;
  roundRect(c, cx0 + 2, cy0 + 2, cw - 4, cw - 4, 14);
  c.fillStyle = 'rgba(255,197,61,0.07)';
  c.fill();
  c.lineWidth = 2;
  c.strokeStyle = 'rgba(255,197,61,0.35)';
  c.stroke();

  for (let i = 0; i < GOAL; i++) {
    const { x, y } = cellXY(i);
    const special = SURPRISE_SPOTS.has(i) || COOP_SPOTS.has(i);
    const base = i === 0 ? '#3d8bfd' : SURPRISE_SPOTS.has(i) ? '#ff6fb5' : COOP_SPOTS.has(i) ? '#7ee787' : '#1d1638';
    roundRect(c, x + 2, y + 2, CS - 4, CS - 4, 6);
    c.fillStyle = base;
    c.globalAlpha = special ? 0.6 + 0.3 * Math.sin(s.t * 3 + i) : 1;
    c.fill();
    c.globalAlpha = 1;
    if (i === GOAL - 1) { c.lineWidth = 3; c.strokeStyle = '#ffc53d'; c.stroke(); }
    const icon = SURPRISE_SPOTS.has(i) ? '⚡' : COOP_SPOTS.has(i) ? '★' : '';
    R.text(String(i), x + CS / 2, y + CS / 2 + 4, { size: 10, color: icon ? '#0b0817' : '#8f80c9', align: 'center', weight: 800 });
    if (icon) R.text(icon, x + 6, y + 12, { size: 9, color: '#0b0817', align: 'left', weight: 900 });
  }

  R.text('🏁 CENTRO', BX + 5.5 * CS, cy0 + 22, { size: 13, color: '#ffc53d', align: 'center', weight: 900 });

  // Fichas: se mueven casilla por casilla por la espiral.
  s.slots.forEach((sl, idx) => {
    const p = tokenXY(s.mv[sl]);
    const ox = (idx % 2) * 18 - 9, oy = idx < 2 ? -6 : 6;
    const x = p.x + ox, y = p.y + oy;
    c.save();
    c.shadowColor = COLORS[sl];
    c.shadowBlur = 14;
    c.beginPath();
    c.arc(x, y, 9, 0, Math.PI * 2);
    c.fillStyle = COLORS[sl];
    c.fill();
    c.shadowBlur = 0;
    c.lineWidth = 2;
    c.strokeStyle = '#fff';
    c.stroke();
    c.restore();
    R.text(sl.slice(1), x, y + 4, { size: 10, color: '#0b0817', align: 'center', weight: 900 });
  });

  // Dados en el centro: uno por jugador que tira.
  const mid = BX + 5.5 * CS;
  const midY = BY + 5.5 * CS;
  s.rollOrder.forEach((sl, i) => {
    const r = s.rolls[sl];
    const [ox, oy] = DIE_POS[i] || [0, 0];
    const dx = mid + ox, dy = midY + oy;
    let shown = r.value;
    if (s.rolled[sl] && s.spin[sl] > 0) shown = 1 + (Math.floor(s.t * 18 + i * 3) % r.sides);
    drawDie(R, dx, dy, 38, r.sides, shown, COLORS[sl]);
    R.text(`${sl} d${r.sides}`, dx, dy - 25, { size: 11, color: COLORS[sl], align: 'center', weight: 900 });
  });
  if (s.phase === 'await' && s.rollOrder.some((sl) => !s.rolled[sl])) {
    R.text('¡Pulsá A para tirar!', mid, midY + 58, { size: 13, color: '#fff', align: 'center', weight: 900 });
  }

  R.text(s.note || 'La Gran Carrera', W / 2, 36, { size: 21, color: '#ffc53d', align: 'center', weight: 900 });
  R.text('LA GRAN CARRERA', 20, 36, { size: 15, color: '#b9a8ff', align: 'left', weight: 900 });
  if (s.message) R.text(s.message, W / 2, 64, { size: 15, color: '#fff', align: 'center', weight: 800 });
  if (!game._ready) R.text('Cargando minijuegos…', 20, 62, { size: 14, color: '#b9a8ff', align: 'left' });

  // Panel izquierdo: posición de cada jugador.
  s.slots.forEach((sl, i) => {
    const y = 130 + i * 74;
    R.text(sl, 24, y + 16, { size: 18, color: COLORS[sl], align: 'left', weight: 900 });
    R.text(`Casilla ${s.pos[sl]} / ${GOAL}`, 24, y + 38, { size: 14, color: '#d6d0f0', align: 'left', weight: 800 });
    roundRect(c, 24, y + 46, 220, 10, 5);
    c.fillStyle = 'rgba(255,255,255,0.1)';
    c.fill();
    roundRect(c, 24, y + 46, Math.max(4, 220 * (s.pos[sl] / GOAL)), 10, 5);
    c.fillStyle = COLORS[sl];
    c.fill();
  });

  // Panel derecho: referencias del tablero.
  const legend = [
    ['#3d8bfd', 'Inicio (casilla 0)'],
    ['#ff6fb5', '⚡ Sorpresa: gana uno, 1d8'],
    ['#7ee787', '★ Cooperativa: si pasan X, 1d4'],
    ['#6d5ca8', 'Dos en una casilla: duelo'],
  ];
  legend.forEach(([col, txt], i) => {
    const y = 140 + i * 40;
    roundRect(c, 700, y, 18, 18, 4);
    c.fillStyle = col;
    c.fill();
    R.text(txt, 728, y + 14, { size: 13, color: '#d6d0f0', align: 'left', weight: 800 });
  });
}

function drawConfetti(R, t) {
  const c = R.ctx;
  for (let i = 0; i < 60; i++) {
    const x = (i * 97 + t * 120 * (1 + (i % 3))) % W;
    const y = (i * 53 + t * 90) % H;
    c.fillStyle = ['#ff6fb5', '#ffc53d', '#3d8bfd', '#7ee787'][i % 4];
    c.fillRect(x, y, 6, 10);
  }
}

const oca = {
  id: 'oca',
  name: 'La Gran Carrera',
  blurb: 'Tablero en espiral con todos los minijuegos: llegá primero al centro. Cada uno tira su dado con A. 2-4 jugadores.',
  minPlayers: 2,
  maxPlayers: 4,
  seats: SLOTS,
  width: W,
  height: H,

  create() {
    const slots = activeSlots(this);
    if (!this._loading) {
      this._mods = {};
      this._loading = Promise.all(ALL_IDS.map((id) => loadGameModule(id).then((m) => { this._mods[id] = m; })))
        .then(() => { this._ready = true; });
    }
    const pos = {}, mv = {};
    for (const sl of slots) { pos[sl] = 0; mv[sl] = 0; }
    return {
      slots, pos, mv,
      round: 0,
      phase: 'idle',
      ev: null,
      timer: 0,
      subT: 0,
      awaitT: 0,
      queue: [],
      moved: [],
      rolls: {},
      rollOrder: [],
      rolled: {},
      spin: {},
      note: '',
      message: '',
      winner: null,
      mode: 'play',
      t: 0,
      _prev: {},
    };
  },

  reset() { this.state = this.create(); },

  update(ctx) {
    const s = this.state;
    const taps = sampleTaps(s, ctx.inputs);
    if (restartOnStart(s, taps, this)) return;
    if (s.mode === 'over' || !this._ready) return;
    s.t += ctx.dt;

    if (s.phase === 'idle') { nextEvent(s); return; }
    if (s.phase === 'intro') {
      s.timer -= ctx.dt;
      if (s.timer <= 0) startGame(this, s);
      return;
    }
    if (s.phase === 'game') {
      const ev = s.ev;
      const sub = this._mods[ev.gameId];
      const inputs = ev.kind === 'duel'
        ? { P1: ctx.inputs[ev.slots[0]] || {}, P2: ctx.inputs[ev.slots[1]] || {} }
        : ctx.inputs;
      sub.update({ dt: ctx.dt, tick: ctx.tick, inputs, emit() {} });
      s.subT += ctx.dt;
      const st = sub.state;
      if (st.mode !== 'over' && s.subT < MAX_GAME_T) return;
      st.mode = 'over';
      finishGame(s, st);
      return;
    }
    if (s.phase === 'await') {
      s.awaitT += ctx.dt;
      for (const sl of s.rollOrder) {
        if (s.rolled[sl]) continue;
        if (taps[sl]?.actionA || s.awaitT >= ROLL_WAIT) doRoll(s, sl);
      }
      for (const sl of s.rollOrder) if (s.spin[sl] > 0) s.spin[sl] = Math.max(0, s.spin[sl] - ctx.dt);
      if (s.rollOrder.every((sl) => s.rolled[sl] && s.spin[sl] <= 0)) s.phase = 'move';
      return;
    }
    if (s.phase === 'move') {
      let moving = false;
      for (const sl of s.slots) {
        const d = s.pos[sl] - s.mv[sl];
        if (Math.abs(d) < 0.01) { s.mv[sl] = s.pos[sl]; continue; }
        moving = true;
        s.mv[sl] += Math.sign(d) * Math.min(Math.abs(d), MOVE_SPEED * ctx.dt);
      }
      if (!moving) { s.phase = 'resolve'; s.timer = RESOLVE_T; }
      return;
    }
    if (s.phase === 'resolve') {
      s.timer -= ctx.dt;
      if (s.timer > 0) return;
      if (landings(s)) {
        ctx.emit?.({ t: 'win', winner: s.winner });
        return;
      }
      nextEvent(s);
    }
  },

  draw(ctx, R) {
    const s = this.state;
    R.clear('#0b0817');
    if (s.phase === 'game' && this._ready) {
      this._mods[s.ev.gameId].draw(ctx, R);
      return;
    }
    drawBoard(this, s, R);
    if (s.mode === 'over') {
      R.rect(0, 0, W, H, 'rgba(11,8,23,0.78)');
      drawConfetti(R, s.t);
      R.text('🏆', W / 2, H / 2 - 70, { size: 70, color: '#ffc53d', align: 'center' });
      R.text(s.message, W / 2, H / 2 + 4, { size: 40, color: '#ffc53d', align: 'center', weight: 900 });
      R.text('Pulsá START para revancha', W / 2, H / 2 + 50, { size: 20, color: '#d6d0f0', align: 'center' });
    }
  },
};
export { oca };
