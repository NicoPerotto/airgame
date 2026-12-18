import test from 'node:test';
import assert from 'node:assert/strict';
import { pong } from '../public/js/games/pong.js';
import { bomberman } from '../public/js/games/bomberman.js';
import { tanks } from '../public/js/games/tanks.js';

const DT = 1 / 60;
const ctx = (inputs = {}, emit = () => {}) => ({ dt: DT, tick: 0, inputs, emit });

/* ---------------- Pong ---------------- */

test('Pong: reset() restaura el estado inicial', () => {
  pong.state = pong.create();
  pong.state.mode = 'over';
  pong.state.score.P1 = 7;
  pong.state.score.P2 = 4;
  pong.state.ball.x = 123;
  pong.reset();
  assert.deepEqual(pong.state, pong.create());
  assert.equal(pong.state.mode, 'serve');
  assert.equal(pong.state.score.P1, 0);
  assert.equal(pong.state.winner, null);
});

test('Pong: START en modo over reinicia sin errores', () => {
  pong.state = pong.create();
  pong.state.mode = 'over';
  pong.state.score.P1 = 7;
  pong.state.winner = 'P1';
  pong.update(ctx({ P1: { start: true } }));
  assert.equal(pong.state.mode, 'serve');
  assert.equal(pong.state.score.P1, 0);
  assert.equal(pong.state.winner, null);
});

test('Pong: START en servicio lanza la bola', () => {
  pong.state = pong.create();
  pong.update(ctx({ P1: { start: true } }));
  assert.equal(pong.state.mode, 'play');
  assert.ok(Math.hypot(pong.state.ball.vx, pong.state.ball.vy) > 100);
});

/* ---------------- Bomber Arena ---------------- */

test('Bomber Arena: victoria ignora slots inactivos aunque figuren vivos', () => {
  bomberman.activeSlots = ['P1', 'P2'];
  bomberman.state = bomberman.create();
  assert.equal(bomberman.state.players.P1.active, true);
  assert.equal(bomberman.state.players.P2.alive, true);
  assert.equal(bomberman.state.players.P3.active, false);
  assert.equal(bomberman.state.players.P3.alive, false);

  // Forzamos P3/P4 "vivos": no deben impedir la victoria porque no estan activos.
  bomberman.state.players.P3.alive = true;
  bomberman.state.players.P4.alive = true;
  bomberman.state.mode = 'playing';
  bomberman.state.players.P2.alive = false;

  const events = [];
  bomberman.update(ctx({}, (e) => events.push(e)));
  assert.equal(bomberman.state.mode, 'over');
  assert.equal(bomberman.state.winner, 'P1');
  assert.ok(events.some((e) => e.t === 'win' && e.winner === 'P1'));
});

test('Bomber Arena: con 2 activos sigue jugando mientras ambos vivan', () => {
  bomberman.activeSlots = ['P1', 'P2'];
  bomberman.state = bomberman.create();
  bomberman.state.mode = 'playing';
  bomberman.update(ctx());
  assert.equal(bomberman.state.mode, 'playing');
});

test('Bomber Arena: reset() conserva los slots activos', () => {
  bomberman.activeSlots = ['P1', 'P2'];
  bomberman.state = bomberman.create();
  bomberman.state.mode = 'over';
  bomberman.reset();
  assert.equal(bomberman.state.mode, 'countdown');
  assert.equal(bomberman.state.players.P1.active, true);
  assert.equal(bomberman.state.players.P3.active, false);
});

/* ---------------- Duelo de Tanques ---------------- */

test('Tanques: victoria usa solo slots activos', () => {
  tanks.activeSlots = ['P1', 'P2'];
  tanks.state = tanks.create();
  assert.equal(tanks.state.players.P1.active, true);
  assert.equal(tanks.state.players.P3.active, false);
  assert.equal(tanks.state.players.P3.alive, false);

  tanks.state.players.P3.alive = true;
  tanks.state.players.P4.alive = true;
  tanks.state.mode = 'playing';
  tanks.state.players.P2.alive = false;
  tanks.state.players.P2.respawn = 2.2;

  const events = [];
  tanks.update(ctx({}, (e) => events.push(e)));
  assert.equal(tanks.state.mode, 'over');
  assert.equal(tanks.state.winner, 'P1');
  assert.ok(events.some((e) => e.t === 'win' && e.winner === 'P1'));
});

test('Tanques: con 3 activos y uno caido no termina la partida', () => {
  tanks.activeSlots = ['P1', 'P2', 'P3'];
  tanks.state = tanks.create();
  tanks.state.mode = 'playing';
  tanks.state.players.P2.alive = false;
  tanks.state.players.P2.respawn = 2.2;
  tanks.update(ctx());
  assert.equal(tanks.state.mode, 'playing');
});

test('Tanques: reset() restaura estado y conserva slots activos', () => {
  tanks.activeSlots = ['P1', 'P2'];
  tanks.state = tanks.create();
  tanks.state.mode = 'over';
  tanks.state.players.P1.hp = 10;
  tanks.state.players.P1.alive = false;

  tanks.reset();
  assert.equal(tanks.state.mode, 'countdown');
  assert.equal(tanks.state.tick, 0);
  assert.equal(tanks.state.players.P1.hp, 100);
  assert.equal(tanks.state.players.P1.alive, true);
  assert.equal(tanks.state.players.P3.active, false);
  assert.equal(tanks.state.players.P4.alive, false);
});

test('Tanques: START en modo over reinicia la partida', () => {
  tanks.activeSlots = ['P1', 'P2'];
  tanks.state = tanks.create();
  tanks.state.mode = 'over';
  tanks.state.winner = 'P2';
  tanks.update(ctx({ P1: { start: true } }));
  assert.equal(tanks.state.mode, 'countdown');
  assert.equal(tanks.state.winner, null);
});
