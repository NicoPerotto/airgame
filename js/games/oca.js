/* La Gran Carrera — tablero tipo oca con los minijuegos. 2 a 4 jugadores. Gana el primero en llegar a la meta. */
import { SLOTS, COLORS, activeSlots, sampleTaps, restartOnStart } from './common.js';
import { loadGameModule, getGameMeta } from '../registry.js';

const W = 960, H = 540;
const GOAL = 80;
const CW = 86, CH = 46, X0 = 50, Y0 = 92;
const RANK_IDS = ['memoria', 'punteria', 'ritmo', 'serpientes', 'oleadas'];
const SURPRISE_IDS = ['persecucion', 'bomba'];
const COOP_IDS = { ladrillos: 200, asteroides: 150, laberinto: 60 };
const DUEL_IDS = ['tresenraya', 'apila'];
const RANK_SIDES = [12, 8, 6, 4];
const SURPRISE_SPOTS = new Set([9, 18, 27, 36, 45, 54, 63, 72]);
const COOP_SPOTS = new Set([13, 26, 39, 52, 65, 78]);
const INTRO_T = 2.5, RESOLVE_T = 2.5, MAX_GAME_T = 120;
const ALL_IDS = [...RANK_IDS, ...SURPRISE_IDS, ...Object.keys(COOP_IDS), ...DUEL_IDS];

const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];
const roll = (sides) => 1 + Math.floor(Math.random() * sides);

function cellXY(i) {
  const row = Math.floor(i / 10), col = i % 10;
  const c = row % 2 === 0 ? col : 9 - col;
  return { x: X0 + c * CW, y: Y0 + (7 - row) * CH };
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

function finishGame(s, st) {
  const ev = s.ev;
  s.moved = [];
  if (ev.kind === 'ranking') {
    const scores = ev.gameId === 'memoria' ? st.scores : st.score;
    const order = s.slots.slice().sort((a, b) =>
      (scores[b] || 0) - (scores[a] || 0) || s.slots.indexOf(a) - s.slots.indexOf(b));
    order.forEach((sl, i) => {
      const sides = RANK_SIDES[i] || 4;
      const v = roll(sides);
      s.rolls[sl] = { sides, value: v };
      advance(s, sl, v);
    });
    s.message = `Puesto: ${order.join(' › ')}`;
  } else if (ev.kind === 'sorpresa') {
    const w = st.winner;
    if (w && s.slots.includes(w)) {
      const v = roll(8);
      s.rolls[w] = { sides: 8, value: v };
      advance(s, w, v);
      s.message = `${w} gana y avanza 1d8`;
    } else {
      s.message = 'Nadie gana la sorpresa';
    }
  } else if (ev.kind === 'coop') {
    const score = ev.gameId === 'laberinto' ? laberintoScore(st) : st.score;
    const need = COOP_IDS[ev.gameId];
    if (score > need) {
      for (const sl of s.slots) {
        const v = roll(4);
        s.rolls[sl] = { sides: 4, value: v };
        advance(s, sl, v);
      }
      s.message = `¡Equipo con ${score} puntos! Todos avanzan 1d4`;
    } else {
      s.message = `Equipo con ${score} puntos (hacía falta más de ${need})`;
    }
  } else {
    const w = st.winner === 'P1' ? ev.slots[0] : st.winner === 'P2' ? ev.slots[1] : null;
    if (w) {
      const l = ev.slots.find((x) => x !== w);
      const vw = roll(6), vl = roll(4);
      s.rolls[w] = { sides: 6, value: vw };
      s.rolls[l] = { sides: 4, value: vl };
      advance(s, w, vw);
      advance(s, l, -vl);
      s.message = `${w} gana el duelo: avanza 1d6 · ${l} retrocede 1d4`;
    } else {
      s.message = 'Empate en el duelo: nadie se mueve';
    }
  }
  s.phase = 'resolve';
  s.timer = RESOLVE_T;
}

// Devuelve true si alguien llegó a la meta (fin del juego).
function landings(s) {
  const reached = s.slots.filter((sl) => s.pos[sl] >= GOAL);
  if (reached.length) {
    reached.sort((a, b) => s.slots.indexOf(a) - s.slots.indexOf(b));
    s.winner = reached[0];
    s.mode = 'over';
    s.phase = 'over';
    s.message = `¡Llegó ${reached[0]} primero!`;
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

function drawBoard(game, s, R) {
  for (let i = 0; i < GOAL; i++) {
    const { x, y } = cellXY(i);
    const color = i === 0 ? '#3d8bfd' : SURPRISE_SPOTS.has(i) ? '#ff6fb5' : COOP_SPOTS.has(i) ? '#7ee787' : '#1d1638';
    R.rect(x + 2, y + 2, CW - 4, CH - 4, color);
    R.text(String(i), x + CW / 2, y + CH / 2 + 6, { size: 13, color: '#0b0817', align: 'center', weight: 800 });
  }

  s.slots.forEach((sl, idx) => {
    const c = cellXY(Math.min(s.pos[sl], GOAL - 1));
    const ox = (idx % 2) * 30 - 15, oy = idx < 2 ? -8 : 14;
    R.rect(c.x + CW / 2 + ox - 11, c.y + CH / 2 + oy - 8, 22, 16, COLORS[sl]);
    R.text(sl.slice(1), c.x + CW / 2 + ox, c.y + CH / 2 + oy + 5, { size: 12, color: '#0b0817', align: 'center', weight: 900 });
  });

  R.text(s.note || 'La Gran Carrera', W / 2, 42, { size: 22, color: '#ffc53d', align: 'center', weight: 900 });
  R.text(`Meta: ${GOAL}`, W - 20, 42, { size: 18, color: '#b9a8ff', align: 'right', weight: 800 });

  const rolls = Object.entries(s.rolls).map(([sl, r]) => `${sl} d${r.sides}→${r.value}`).join('   ');
  if (s.phase === 'resolve' && rolls) R.text(rolls, W / 2, 490, { size: 20, color: '#fff', align: 'center', weight: 900 });
  else if (s.message) R.text(s.message, W / 2, 490, { size: 18, color: '#fff', align: 'center', weight: 800 });
  if (!game._ready) R.text('Cargando minijuegos…', W / 2, 520, { size: 16, color: '#b9a8ff', align: 'center' });

  R.text(s.slots.map((sl) => `${sl}: ${s.pos[sl]}`).join('   ·   '), W / 2, 524, {
    size: 16, color: '#d6d0f0', align: 'center', weight: 800,
  });
  R.text('Azul: inicio · Rosa: sorpresa · Verde: cooperativa · Dos en una casilla: duelo', W / 2, 506, {
    size: 12, color: '#6d5ca8', align: 'center',
  });
}

const oca = {
  id: 'oca',
  name: 'La Gran Carrera',
  blurb: 'Tablero con todos los minijuegos: llegá primero a la meta. Dados según tu puesto, casillas sorpresa y duelos. 2-4 jugadores.',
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
    const pos = {};
    for (const sl of slots) pos[sl] = 0;
    return {
      slots, pos,
      round: 0,
      phase: 'idle',
      ev: null,
      timer: 0,
      subT: 0,
      queue: [],
      moved: [],
      rolls: {},
      note: '',
      message: '',
      winner: null,
      mode: 'play',
      _prev: {},
    };
  },

  reset() { this.state = this.create(); },

  update(ctx) {
    const s = this.state;
    const taps = sampleTaps(s, ctx.inputs);
    if (restartOnStart(s, taps, this)) return;
    if (s.mode === 'over' || !this._ready) return;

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
      R.text(s.message, W / 2, H / 2 - 10, { size: 48, color: '#ffc53d', align: 'center', weight: 900 });
      R.text('Pulsá START para revancha', W / 2, H / 2 + 40, { size: 20, color: '#d6d0f0', align: 'center' });
    }
  },
};
export { oca };
