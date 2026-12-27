/**
 * Agregador de juegos + snapshot con metadatos de presentacion.
 *
 * Cada juego exporta: create(), update(ctx), draw(R), id, name, minPlayers, maxPlayers, seats,
 * y opcionalmente width/height (logicos) para escalar en el mando.
 *
 * Snapshot: { t:'state', tick, v:{ game, logical:{w,h}, <state del juego> } }
 * El mando solo proyecta; el host es la autoridad.
 */
import { pong } from './games/pong.js';
import { bomberman } from './games/bomberman.js';
import { tanks } from './games/tanks.js';
import { reflejos } from './games/reflejos.js';
import { tortugas } from './games/tortugas.js';
import { sillas } from './games/sillas.js';
import { tiro } from './games/tiro.js';
import { voleibol } from './games/voleibol.js';
import { baliza } from './games/baliza.js';
import { esquiva } from './games/esquiva.js';
import { prisionero } from './games/prisionero.js';
import { hill } from './games/hill.js';
import { gusanos } from './games/gusanos.js';
import { simon } from './games/simon.js';
import { pato } from './games/pato.js';
import { saltarin } from './games/saltarin.js';

export const GAMES = {
  pong, bomberman, tanks,
  reflejos, tortugas, sillas,
  tiro, voleibol,
  baliza, esquiva, prisionero,
  hill, gusanos,
  simon, pato, saltarin,
};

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
