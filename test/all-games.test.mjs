import test from 'node:test';
import assert from 'node:assert/strict';
import { GAMES, getGame } from '../js/registry.js';

const NEW_IDS = [
  'reflejos', 'tortugas', 'sillas', 'tiro', 'voleibol',
  'baliza', 'esquiva', 'prisionero', 'hill', 'gusanos', 'simon', 'pato',
];

function fakeRenderer() {
  const noop = () => {};
  const c = {
    fillStyle: '', strokeStyle: '', lineWidth: 1, font: '', textAlign: '', textBaseline: '',
    fillRect: noop, strokeRect: noop, beginPath: noop, arc: noop, fill: noop, stroke: noop,
    moveTo: noop, lineTo: noop, save: noop, restore: noop, translate: noop, rotate: noop,
    scale: noop, fillText: noop, setLineDash: noop, arcTo: noop, closePath: noop,
  };
  return {
    ctx: c, W: 960, H: 540,
    clear: noop, rect: noop, circle: noop, text: noop, line: noop,
  };
}

function run(game, slots, ticks, inputFor) {
  game.activeSlots = slots;
  game.state = game.create();
  const R = fakeRenderer();
  const events = [];
  for (let t = 0; t < ticks; t++) {
    const inputs = {};
    for (const slot of slots) inputs[slot] = inputFor(slot, t, game.state);
    game.update({ dt: 1 / 60, tick: t, inputs, emit: (e) => events.push(e) });
    // el estado viaja por RTCDataChannel: debe ser siempre JSON-serializable
    JSON.stringify(game.state);
    game.draw(game.state && R.ctx, R);
  }
  return { state: game.state, events, R };
}

test('los 12 juegos nuevos están registrados con metadatos válidos', () => {
  for (const id of NEW_IDS) {
    const g = GAMES[id];
    assert.ok(g, `falta registrar ${id}`);
    assert.equal(g.id, id);
    assert.ok(g.name && g.blurb, `${id} sin nombre o descripción`);
    assert.ok(g.minPlayers >= 1 && g.maxPlayers <= 4 && g.minPlayers <= g.maxPlayers);
    assert.ok(g.seats.length === g.maxPlayers);
    assert.equal(typeof g.create, 'function');
    assert.equal(typeof g.update, 'function');
    assert.equal(typeof g.draw, 'function');
    assert.equal(getGame(id), g);
  }
  assert.equal(Object.keys(GAMES).length, 16);
});

test('los 12 juegos simulan y dibujan sin errores con entradas variadas', () => {
  for (const id of NEW_IDS) {
    const g = getGame(id);
    const slots = ['P1', 'P2', 'P3', 'P4'].slice(0, g.maxPlayers);
    const { state } = run(g, slots, 420, (slot, t) => ({
      axisX: Math.sin(t / 30 + slot.length) * 0.8,
      axisY: Math.cos(t / 40 + slot.length) * 0.5,
      actionA: t % 17 === 0,
      actionB: t % 23 === 0,
      start: t === 300,
      up: t % 40 < 5,
      down: t % 50 < 5,
    }));
    assert.equal(typeof state.tick, 'number', `${id} no incrementa tick`);
    assert.ok(state.tick > 0, `${id} no simuló ningún tick`);
    assert.ok(typeof state.message === 'string', `${id} sin mensaje de estado`);
    g.reset();
    assert.equal(g.state.tick, 0, `${id} reset() no reinicia`);
  }
});

test('Punto Relámpago: solo suma tras aparecer el objetivo y emite victoria', () => {
  const g = getGame('reflejos');
  g.activeSlots = ['P1', 'P2'];
  g.state = g.create();
  const emit = [];
  let ticks = 0;
  // avanzar hasta que aparezca el blanco
  while (!g.state.target && ticks++ < 600) {
    g.update({ dt: 1 / 60, tick: ticks, inputs: { P1: {}, P2: {} }, emit: (e) => emit.push(e) });
  }
  assert.ok(g.state.target, 'no apareció el objetivo');
  for (let i = 0; i < 5; i++) {
    while (!g.state.target && ticks++ < 2000) {
      g.update({ dt: 1 / 60, tick: ticks, inputs: { P1: {}, P2: {} }, emit: (e) => emit.push(e) });
    }
    g.update({ dt: 1 / 60, tick: ticks++, inputs: { P1: { actionA: true }, P2: {} }, emit: (e) => emit.push(e) });
    g.update({ dt: 1 / 60, tick: ticks++, inputs: { P1: {}, P2: {} }, emit: (e) => emit.push(e) });
  }
  assert.equal(g.state.score.P1, 5);
  assert.equal(g.state.winner, 'P1');
  assert.equal(g.state.mode, 'over');
  assert.ok(emit.some((e) => e.t === 'win' && e.winner === 'P1'));
});

test('Pelea de Dedos: P1 gana tirando la cuerda y START reinicia', () => {
  const g = getGame('tiro');
  g.activeSlots = ['P1', 'P2'];
  g.state = g.create();
  const emit = [];
  let t = 0;
  while (g.state.mode !== 'over' && t++ < 600) {
    const tap = t % 4 === 0;
    g.update({ dt: 1 / 60, tick: t, inputs: { P1: { actionA: tap }, P2: {} }, emit: (e) => emit.push(e) });
  }
  assert.equal(g.state.winner, 'P1');
  assert.ok(emit.some((e) => e.t === 'win'));
  g.update({ dt: 1 / 60, tick: t++, inputs: { P1: { start: true }, P2: {} }, emit: () => {} });
  assert.equal(g.state.mode, 'countdown');
  assert.equal(g.state.winner, null);
});

test('King of the Hill y Aplastar Gusanos: respetan zonas y suman puntos', () => {
  const hill = getGame('hill');
  hill.activeSlots = ['P1', 'P2'];
  hill.state = hill.create();
  hill.state.pos.P1 = { x: 480, y: 270 }; // dentro de la colina
  hill.state.pos.P2 = { x: 50, y: 50 };
  for (let t = 0; t < 180; t++) {
    hill.update({ dt: 1 / 60, tick: t, inputs: { P1: {}, P2: {} }, emit: () => {} });
  }
  assert.ok(hill.state.score.P1 > 0 && hill.state.score.P2 === 0);

  const gus = getGame('gusanos');
  gus.activeSlots = ['P1', 'P2'];
  gus.state = gus.create();
  gus.state.mode = 'play';
  gus.state.timer = 0;
  gus.state.worm = { x: 100, y: 100, life: 2 }; // cuadrante P1
  gus.update({ dt: 1 / 60, tick: 1, inputs: { P1: { actionA: true }, P2: { actionA: true } }, emit: () => {} });
  assert.equal(gus.state.score.P1, 1);
  assert.equal(gus.state.score.P2, 0);
});

test('Simon Dice y Pato Pato Ganso: progresan con la entrada correcta', () => {
  const simon = getGame('simon');
  const slots = ['P1', 'P2', 'P3'];
  simon.activeSlots = slots;
  simon.state = simon.create();
  const keyInput = { A: 'actionA', B: 'actionB', UP: 'up', DOWN: 'down' };
  let t = 0;
  while (simon.state.mode !== 'input' && t++ < 300) {
    simon.update({ dt: 1 / 60, tick: t, inputs: {}, emit: () => {} });
  }
  assert.equal(simon.state.mode, 'input');
  const key = keyInput[simon.state.seq[0]];
  simon.update({ dt: 1 / 60, tick: t++, inputs: { P1: { [key]: true } }, emit: () => {} });
  assert.equal(simon.state.progress.P1, 1);
  assert.equal(simon.state.mode, 'show'); // completó la secuencia y pasó a la siguiente ronda

  const pato = getGame('pato');
  pato.activeSlots = slots;
  pato.state = pato.create();
  t = 0;
  while (pato.state.mode !== 'goose' && t++ < 600) {
    pato.update({ dt: 1 / 60, tick: t, inputs: {}, emit: () => {} });
  }
  assert.equal(pato.state.mode, 'goose');
  const goose = pato.state.goose;
  pato.update({ dt: 1 / 60, tick: t++, inputs: { [goose]: { actionA: true } }, emit: () => {} });
  assert.equal(pato.state.score[goose], 1);
});

test('Saltarín: junta monedas, termina con ganador y reinicia con START', () => {
  const g = getGame('saltarin');
  g.activeSlots = ['P1', 'P2'];
  g.state = g.create();
  const events = [];
  let t = 0;
  // cuenta atras y luego 60 s de juego (dt 1/60)
  while (g.state.mode !== 'over' && t++ < 60 * 80) {
    const inputs = { P1: { axisX: Math.sin(t / 20), actionA: t % 45 === 0 }, P2: { axisX: -1, actionA: t % 60 === 0 } };
    g.update({ dt: 1 / 60, tick: t, inputs, emit: (e) => events.push(e) });
    JSON.stringify(g.state);
  }
  assert.equal(g.state.mode, 'over');
  assert.ok(events.some((e) => e.t === 'win'));
  assert.ok(g.state.players.P1.score + g.state.players.P2.score > 0, 'nadie junto monedas');
  g.update({ dt: 1 / 60, tick: t++, inputs: { P1: { start: true }, P2: {} }, emit: () => {} });
  assert.equal(g.state.mode, 'countdown');
});
