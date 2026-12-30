/**
 * Catálogo de juegos + carga bajo demanda.
 *
 * - GAME_LIST: metadatos de presentación (nombre, descripción, cantidad de jugadores).
 *   Se listan sin descargar el código de ningún juego.
 * - loadGameModule(id): baja el módulo del juego recién cuando se elige o se juega.
 *   Queda en caché: la segunda vez es instantánea.
 *
 * Para sumar un juego grande (por ejemplo, uno de miles de KB): agregar una entrada en GAME_LIST
 * y su import() en LOADERS. Nada más se descarga hasta que alguien lo elige.
 *
 * Cada juego exporta: create(), update(ctx), draw(ctx, R), reset(), id, name, minPlayers,
 * maxPlayers, seats, y opcionalmente width/height (logicos) para escalar en el mando.
 *
 * Snapshot: { t:'state', tick, v:{ game, logical:{w,h}, <state del juego> } }
 * El mando solo proyecta; el host es la autoridad.
 */

export const GAME_LIST = [
  { id: 'pong', name: 'Pong', blurb: 'Clasico: dos paletas, una bola. 2 jugadores.', minPlayers: 2, maxPlayers: 2 },
  { id: 'bomberman', name: 'Bomber Arena', blurb: 'Bombas, bloques destructibles y ultima persona en pie. 2-4 jugadores.', minPlayers: 2, maxPlayers: 4 },
  { id: 'tanks', name: 'Duelo de Tanques', blurb: 'Tanques, balas y obstáculos. 2-4 jugadores, último en pie.', minPlayers: 2, maxPlayers: 4 },
  { id: 'reflejos', name: 'Punto Relámpago', blurb: 'Tocá A apenas aparezca el punto. 1-4 jugadores.', minPlayers: 1, maxPlayers: 4 },
  { id: 'tortugas', name: 'Carrera de Tortugas', blurb: 'Mantené A o B para avanzar, soltá para frenar. 2-4 jugadores.', minPlayers: 2, maxPlayers: 4 },
  { id: 'sillas', name: 'Sillas Musicales', blurb: 'Bailá con la música y quedate quieto cuando pare. 2-4 jugadores.', minPlayers: 2, maxPlayers: 4 },
  { id: 'tiro', name: 'Pelea de Dedos', blurb: 'Apretá A rápido para tirar la cuerda a tu lado. 2 jugadores.', minPlayers: 2, maxPlayers: 2 },
  { id: 'voleibol', name: 'Voleibol de Cabezas', blurb: 'Mové tu cabeza y saltá con A para pasar la pelota. 2-4 jugadores.', minPlayers: 2, maxPlayers: 4 },
  { id: 'baliza', name: 'Supervivencia de la Baliza', blurb: 'Quedate dentro del círculo que se encoge. 1-4 jugadores.', minPlayers: 1, maxPlayers: 4 },
  { id: 'esquiva', name: 'Carrera de Obstáculos', blurb: 'Esquivá los bloques que caen con el joystick. 1-4 jugadores.', minPlayers: 1, maxPlayers: 4 },
  { id: 'prisionero', name: 'Balón Prisionero', blurb: 'Esquivá las pelotas: 3 impactos y quedás afuera. 2-4 jugadores.', minPlayers: 2, maxPlayers: 4 },
  { id: 'hill', name: 'King of the Hill', blurb: 'Quedate en la zona dorada y empujá a los demás. 2-4 jugadores.', minPlayers: 2, maxPlayers: 4 },
  { id: 'gusanos', name: 'Aplastar Gusanos', blurb: 'Aplastá los gusanos de tu zona antes de que se escapen. 1-4 jugadores.', minPlayers: 1, maxPlayers: 4 },
  { id: 'simon', name: 'Simon Dice', blurb: 'Repetí la secuencia: A rosa, B amarillo, arriba azul, abajo verde.', minPlayers: 1, maxPlayers: 4 },
  { id: 'pato', name: 'Pato, Pato, Ganso', blurb: 'Cuando digan tu nombre ¡GANSO!, tocá A antes de que se acabe el tiempo.', minPlayers: 3, maxPlayers: 4 },
  { id: 'saltarin', name: 'Saltarín', blurb: 'Corré y saltá para juntar monedas en 60 segundos. 1-4 jugadores.', minPlayers: 1, maxPlayers: 4 },
  { id: 'tresenraya', name: 'Tres en Raya', blurb: 'Turnos: poné tu marca en tres casillas en línea. 2 jugadores.', minPlayers: 2, maxPlayers: 2 },
  { id: 'apila', name: 'Apilá', blurb: 'Duelo: completá filas con dominós y piezas en ángulo. 2 jugadores.', minPlayers: 2, maxPlayers: 2 },
  { id: 'memoria', name: 'Memoria de Cartas', blurb: 'Dá vuelta dos cartas por turno y encontrá los pares. 1-4 jugadores.', minPlayers: 1, maxPlayers: 4 },
  { id: 'punteria', name: 'Puntería Relámpago', blurb: 'Cada uno en su cuadrante: apuntá y disparale a los blancos. 1-4 jugadores.', minPlayers: 1, maxPlayers: 4 },
  { id: 'ritmo', name: 'Ritmo', blurb: 'Notas que caen por cuatro carriles: pulsá justo al llegar a la línea. 1-4 jugadores.', minPlayers: 1, maxPlayers: 4 },
  { id: 'bomba', name: 'Bomba Caliente', blurb: 'Pasá la bomba con A antes de que explote en tus manos. 2-4 jugadores.', minPlayers: 2, maxPlayers: 4 },
  { id: 'laberinto', name: 'Laberinto Cooperativo', blurb: 'Llegá todos juntos a la salida antes de que se acabe el tiempo. 2-4 jugadores.', minPlayers: 2, maxPlayers: 4 },
  { id: 'asteroides', name: 'Asteroides Cooperativo', blurb: 'Naves juntas contra la lluvia de asteroides. 1-4 jugadores.', minPlayers: 1, maxPlayers: 4 },
  { id: 'ladrillos', name: 'Ladrillos en Equipo', blurb: 'Una pelota, una paleta por jugador: rompan todos los ladrillos juntos. 1-4 jugadores.', minPlayers: 1, maxPlayers: 4 },
  { id: 'persecucion', name: 'Fuga del Laberinto', blurb: 'P1 come todos los puntos; los demás lo persiguen. 2-4 jugadores.', minPlayers: 2, maxPlayers: 4 },
  { id: 'serpientes', name: 'Serpientes Glotonas', blurb: 'Cada uno con su serpiente: comé, crecé y no choques. 1-4 jugadores.', minPlayers: 1, maxPlayers: 4 },
  { id: 'oleadas', name: 'Oleadas Espaciales', blurb: 'Naves contra una formación que baja. 1-4 jugadores.', minPlayers: 1, maxPlayers: 4 },
  { id: 'oca', name: 'La Gran Carrera', blurb: 'Tablero con todos los minijuegos: llegá primero a la meta. 2-4 jugadores.', minPlayers: 2, maxPlayers: 4 },
];

const LOADERS = {
  pong: () => import('./games/pong.js').then((m) => m.pong),
  bomberman: () => import('./games/bomberman.js').then((m) => m.bomberman),
  tanks: () => import('./games/tanks.js').then((m) => m.tanks),
  reflejos: () => import('./games/reflejos.js').then((m) => m.reflejos),
  tortugas: () => import('./games/tortugas.js').then((m) => m.tortugas),
  sillas: () => import('./games/sillas.js').then((m) => m.sillas),
  tiro: () => import('./games/tiro.js').then((m) => m.tiro),
  voleibol: () => import('./games/voleibol.js').then((m) => m.voleibol),
  baliza: () => import('./games/baliza.js').then((m) => m.baliza),
  esquiva: () => import('./games/esquiva.js').then((m) => m.esquiva),
  prisionero: () => import('./games/prisionero.js').then((m) => m.prisionero),
  hill: () => import('./games/hill.js').then((m) => m.hill),
  gusanos: () => import('./games/gusanos.js').then((m) => m.gusanos),
  simon: () => import('./games/simon.js').then((m) => m.simon),
  pato: () => import('./games/pato.js').then((m) => m.pato),
  saltarin: () => import('./games/saltarin.js').then((m) => m.saltarin),
  tresenraya: () => import('./games/tresenraya.js').then((m) => m.tresenraya),
  apila: () => import('./games/apila.js').then((m) => m.apila),
  memoria: () => import('./games/memoria.js').then((m) => m.memoria),
  punteria: () => import('./games/punteria.js').then((m) => m.punteria),
  ritmo: () => import('./games/ritmo.js').then((m) => m.ritmo),
  bomba: () => import('./games/bomba.js').then((m) => m.bomba),
  laberinto: () => import('./games/laberinto.js').then((m) => m.laberinto),
  asteroides: () => import('./games/asteroides.js').then((m) => m.asteroides),
  ladrillos: () => import('./games/ladrillos.js').then((m) => m.ladrillos),
  persecucion: () => import('./games/persecucion.js').then((m) => m.persecucion),
  serpientes: () => import('./games/serpientes.js').then((m) => m.serpientes),
  oleadas: () => import('./games/oleadas.js').then((m) => m.oleadas),
  oca: () => import('./games/oca.js').then((m) => m.oca),
};

/* ---------------- Categorías y capturas ---------------- */

export const GAME_CATEGORIES = [
  { id: 'party', name: 'Party' },
  { id: 'duelos', name: 'Duelos' },
  { id: 'reflejos', name: 'Reflejos y ritmo' },
  { id: 'todos', name: 'Todos juntos' },
];

const CATEGORY_OF = {
  pong: 'duelos', bomberman: 'duelos', tanks: 'duelos', tiro: 'duelos', tortugas: 'duelos', voleibol: 'duelos',
  reflejos: 'reflejos', simon: 'reflejos', pato: 'reflejos', gusanos: 'reflejos', esquiva: 'reflejos',
  sillas: 'todos', prisionero: 'todos', hill: 'todos', baliza: 'todos', saltarin: 'todos',
  tresenraya: 'duelos', apila: 'duelos',
  memoria: 'reflejos', punteria: 'reflejos', ritmo: 'reflejos',
  bomba: 'todos', laberinto: 'todos', asteroides: 'todos',
  ladrillos: 'todos', persecucion: 'duelos', serpientes: 'todos', oleadas: 'reflejos',
  oca: 'party',
};

export function categoryOf(id) { return CATEGORY_OF[id] || 'todos'; }

/** Captura del juego (la genera tools/make-screens.mjs). */
export function imageOf(id) { return `img/games/${id}.jpg`; }

const loaded = new Map();

/** Metadatos de un juego (sin cargar su código). Si el id no existe, devuelve el primero. */
export function getGameMeta(id) {
  return GAME_LIST.find((g) => g.id === id) || GAME_LIST[0];
}

/** Carga el módulo del juego la primera vez; después devuelve el mismo objeto desde caché. */
export function loadGameModule(id) {
  const key = LOADERS[id] ? id : GAME_LIST[0].id;
  if (!loaded.has(key)) {
    const p = LOADERS[key]().catch((err) => {
      loaded.delete(key); // permite reintentar si falló la descarga
      throw err;
    });
    loaded.set(key, p);
  }
  return loaded.get(key);
}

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
