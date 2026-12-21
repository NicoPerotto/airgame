/**
 * Agregador de juegos + snapshot con metadatos de presentación.
 *
 * Cada juego exporta: create(), update(ctx), draw(R), id, name, minPlayers, maxPlayers, seats,
 * y opcionalmente width/height (lógicos) para escalar en el mando.
 *
 * Snapshot: { t:'state', tick, v:{ game, logical:{w,h}, <state del juego> } }
 * El mando solo proyecta; el host es la autoridad.
 */
import { pong } from './games/pong.js';
import { bomberman } from './games/bomberman.js';
import { tanks } from './games/tanks.js';

export const GAMES = { pong: pong, bomberman: bomberman, tanks: tanks };

export function getGame(id) { return GAMES[id] || pong; }

export function makeSnapshot(game, state, tick) {
  return {
    t: 'state',
    tick,
    v: {
      game: game.id,
      logical: { w: game.width || 960, h: game.height || 540 },
      ...state
    }
  };
}