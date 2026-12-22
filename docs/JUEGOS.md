# Catálogo de juegos propuestos para Airgame

Estado de cada juego. Leyenda: `[ ]` pendiente, `[~]` prototipo, `[x]` listo.

## Juegos de reflejos y reacción

- [ ] **Punto Relámpago** — 1 a 4 jugadores  
  Aparece un punto de colores en la tele. El primero en presionar su botón A anota un punto. Gana quien llegue primero a 5.

- [ ] **Carrera de Tortugas** — 2 a 4 jugadores  
  Cada jugador tiene una tortuga en su carril. Presionar A o B avanza; soltar frena. El primero en cruzar la meta gana.

- [ ] **Sillas Musicales** — 2 a 4 jugadores  
  Suena música y se muestra una pista de baile. Cuando para, hay que soltar todo y quedarse quieto. El que siga tocando queda eliminado. Último en pie gana.

## Juegos de duelo y competencia directa

- [ ] **Pelea de Dedos (Tiro de la Cuerda)** — 2 jugadores  
  Un indicador en el centro de la tele. Cada jugador presiona A rápido para tirar hacia su lado. Gana quien lo lleve al borde contrario.

- [ ] **Voleibol de Cabezas** — 2 a 4 jugadores  
  Cada jugador controla una cabeza en su lado de la red. Presionar A salta y golpea la pelota. Gana quien haga caer la pelota del lado contrario.

## Juegos de supervivencia y evasión

- [ ] **Supervivencia de la Baliza** — 1 a 4 jugadores  
  Una zona segura en la tele se encoge poco a poco. Controlá tu personaje con el joystick y quedate dentro. Último vivo gana.

- [ ] **Carrera de Obstáculos (Esquiva)** — 1 a 4 jugadores  
  Caen bloques del cielo. Usá el joystick para moverte y no te choques. El último en sobrevivir gana.

- [ ] **Balón Prisionero** — 2 a 4 jugadores  
  El host lanza pelotas hacia los jugadores. Movéte con el joystick para no ser tocado. Si te chocan, quedas congelado.

## Juegos de zona y puntuación

- [ ] **King of the Hill** — 2 a 4 jugadores  
  Aparece una zona dorada. Quien esté dentro acumula puntos. Los demás pueden empujarlo con el joystick para sacarla. Gana quien llegue a 100 puntos.

- [ ] **Aplastar Gusanos** — 1 a 4 jugadores  
  Gusanos aparecen aleatoriamente. Cada jugador toca su botón A para golpear el gusano más cercano a su lado. El que más aplaste en 30 segundos gana.

## Juegos de memoria y sorpresa

- [ ] **Simon Dice (Secuencia de Colores)** — 1 a 4 jugadores  
  La tele muestra una secuencia de colores. Cada jugador debe tocar los botones de su celular en el mismo orden. Se va complicando.

- [ ] **Pato, Pato, Ganso** — 3 a 4 jugadores  
  La tele recorre nombres diciendo “pato, pato, pato…”. De repente dice “¡Ganso!” sobre uno. Ese jugador debe presionar Start rápido antes de que termine la cuenta.

---

## Límite actual: 4 jugadores

Airgame está hardcodeado a **4 slots** (`P1`, `P2`, `P3`, `P4`). Para llegar a **8 jugadores** hay que expandir:

- `js/host.js`: `SLOTS`, `SLOT_COLORS`, `nextFreeSlot()`, `renderSlots()`, `renderLobby()`
- `public/css/host.css`: grid de fichas de slots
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

  create() { return { tick: 0, ... }; },
  reset() { this.state = this.create(); },
  update(ctx) { /* ctx: { dt, tick, inputs, emit } */ },
  draw(ctx, R) { /* dibujar con R.circle, R.text, etc. */ }
};
export { miJuego };
```

Luego se registra en `js/registry.js` en el array `GAMES` y aparece automáticamente en el selector del host.

---

## Notas

- Ningún juego de esta lista está implementado todavía.
- Todos los juegos propuestos son originales; no se copia código ni assets de terceros.
- Los juegos usan el joystick y/o los botones A/B/Start del mando celular.