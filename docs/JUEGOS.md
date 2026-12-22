# Catálogo de juegos de Airgame

Estado de cada juego. Leyenda: `[ ]` pendiente, `[~]` prototipo, `[x]` listo.

Los 12 juegos de este catálogo están implementados y registrados en `js/registry.js`.
Junto con Pong, Bomber Arena y Duelo de Tanques, el host ofrece **15 juegos**; el selector
se llena automáticamente desde `GAMES`.

**Controles comunes:** joystick / D-pad para moverse, **A** y **B** según cada juego,
**START** para empezar la revancha al terminar. Los juegos usan `this.activeSlots` para
incluir solo a los mandos conectados y detectan pulsos con flanco (`sampleTaps` en
`js/games/common.js`), porque los inputs del mando son booleanos sostenidos.

## Juegos de reflejos y reacción

- [x] **Punto Relámpago** — 1 a 4 jugadores (`reflejos.js`)  
  Aparece un punto de colores en la tele. El primero en presionar A anota un punto; adelantarse cuenta como falso arranque. Gana quien llegue primero a 5.

- [x] **Carrera de Tortugas** — 2 a 4 jugadores (`tortugas.js`)  
  Cada jugador tiene una tortuga en su carril. Mantener A o B avanza; soltar frena. El primero en cruzar la meta gana.

- [x] **Sillas Musicales** — 2 a 4 jugadores (`sillas.js`)  
  Mientras suena música los jugadores bailan en la pista. Cuando para, hay que soltar todo y no tocar ningún botón ni mover el joystick durante 2,2 s. Quien se mueve queda eliminado; último en pie gana.

## Juegos de duelo y competencia directa

- [x] **Pelea de Dedos (Tiro de la Cuerda)** — 2 jugadores (`tiro.js`)  
  Un indicador en el centro de la tele. Cada jugador pulsa A rápido para tirar hacia su lado; si nadie aprieta, la cuerda vuelve al centro. Gana quien lo lleve al borde contrario.

- [x] **Voleibol de Cabezas** — 2 a 4 jugadores (`voleibol.js`)  
  Equipos P1/P3 contra P2/P4. Cada jugador mueve su cabeza con el joystick y salta con A para golpear la pelota por encima de la red. Gana el primer equipo en llegar a 7 puntos.

## Juegos de supervivencia y evasión

- [x] **Supervivencia de la Baliza** — 1 a 4 jugadores (`baliza.js`)  
  Una zona segura en la tele se encoge poco a poco. Controlá tu personaje con el joystick y quedate dentro. Último vivo gana.

- [x] **Carrera de Obstáculos (Esquiva)** — 1 a 4 jugadores (`esquiva.js`)  
  Caen bloques del cielo cada vez más rápido. Usá el joystick para moverte y no choques. El último en sobrevivir gana.

- [x] **Balón Prisionero** — 2 a 4 jugadores (`prisionero.js`)  
  El host lanza pelotas hacia los jugadores. Movéte con el joystick para esquivarlas; cada impacto congela 1,4 s y al tercer impacto quedás afuera. Último vivo gana.

## Juegos de zona y puntuación

- [x] **King of the Hill** — 2 a 4 jugadores (`hill.js`)  
  Aparece una zona dorada. Quien esté dentro acumula puntos; los demás pueden empujarlo con A (empujón) y el joystick para sacarlo. Gana quien llegue a 100 puntos.

- [x] **Aplastar Gusanos** — 1 a 4 jugadores (`gusanos.js`)  
  Gusanos aparecen aleatoriamente durante 30 s. Cada jugador toca A para aplastar el gusano que esté en su cuadrante (P1 arriba-izq., P2 arriba-der., P3 abajo-izq., P4 abajo-der.). Quién más aplaste gana.

## Juegos de memoria y sorpresa

- [x] **Simon Dice (Secuencia de Colores)** — 1 a 4 jugadores (`simon.js`)  
  La tele muestra una secuencia de 4 colores. Todos repiten a la vez: **A** rosa, **B** amarillo, **↑** azul, **↓** verde. Cada error quita una vida (3 vidas); la secuencia crece cada ronda.

- [x] **Pato, Pato, Ganso** — 3 a 4 jugadores (`pato.js`)  
  La tele recorre los nombres diciendo “pato, pato, pato…”. De repente dice “¡GANSO!” sobre uno; ese jugador debe pulsar A antes de 1,6 s. Acertar suma un punto, fallar quita una vida; primero en 3 puntos o último con vida gana.

---

## Límite actual: 4 jugadores

Airgame soporta hasta **4 slots** (`P1`, `P2`, `P3`, `P4`). Para llegar a **8 jugadores** habría que expandir:

- `js/host.js`: `SLOTS`, `SLOT_COLORS`, `nextFreeSlot()`, `renderSlots()`, `renderLobby()`
- `css/host.css`: grid de fichas de slots
- `js/registry.js`: `maxPlayers: 8` en los juegos que lo soporten

---

## Cómo agregar un juego

Cada juego es un módulo en `js/games/` que sigue este contrato:

```js
const miJuego = {
  id: 'mijuego',
  name: 'Mi Juego',
  blurb: 'Una línea',
  minPlayers: 1,
  maxPlayers: 4,
  seats: ['P1', 'P2', 'P3', 'P4'],
  width: 960,
  height: 540,

  create() { return { mode: 'countdown', tick: 0, ... }; },
  reset() { this.state = this.create(); },
  update(ctx) { /* ctx: { dt, tick, inputs, emit } */ },
  draw(ctx, R) { /* dibujar con R.circle, R.text, R.ctx, etc. */ }
};
export { miJuego };
```

Luego se registra en `js/registry.js` en el objeto `GAMES` y aparece automáticamente en el selector del host y en la proyección del mando.

---

## Notas

- Todos los juegos del catálogo están implementados y verificados (`npm test` y `npm run test:e2e`).
- Todos son originales; no se copia código ni assets de terceros.
- Los juegos usan el joystick y/o los botones A/B/Start del mando celular.
