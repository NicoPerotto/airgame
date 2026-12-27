# Registro de trabajo

Estado de cada punto del análisis. Leyenda: `[ ]` pendiente, `[~]` en curso, `[x]` hecho.

## Prioridad alta (jugabilidad y estabilidad)

- [x] 1. Botones pegados: reenviar el estado completo del mando cada ~80 ms (canal sin reintentos)
- [x] 2. Mando que reconecta queda mudo: reiniciar `seq` / entradas del slot al aplicar una respuesta nueva
- [x] 3. `reset()` faltante en Pong y Tanques
- [x] 4. Condición de victoria cuenta slots vacíos (Bomberman, Tanques): usar solo slots activos
- [x] 5. Snapshots por el canal sin reintentos, a 30 Hz, con control de saturación

## Portada, documentación y despliegue

- [x] 6. Portada: quitar el "código de sala" y los contadores falsos; flujo real por QR/enlace/oferta pegada
- [x] 7. Controller: quitar la etiqueta "Sala"
- [x] 8. README reescrito para la versión sin servidor
- [x] 9. Despliegue a GitHub Pages desde la rama `main` y carpeta raíz `/`
- [x] 10. Quitar `ws` de `node_modules`/dependencias residuales

## Red (Fases 3 y 4 del plan)

- [x] 11. Modos de conexión LAN / STUN / TURN (por defecto LAN, sin STUN)
- [x] 12. Aviso guiado si la conexión no se establece (tiempo límite) y sugerencia del modo siguiente
- [x] 13. Detección de ruta real (local / STUN / relevo) con `getStats` en el panel
- [x] 14. Guía de TURN (`docs/GUIA-TURN.md`)

## Pruebas

- [x] 15. Reescribir `test/e2e.mjs` para el flujo manual (oferta/respuesta)
- [x] 16. Tests unitarios de los juegos (reset, victoria con slots activos)
- [x] 17. Ejecutar la suite y registrar resultados

## Detalles menores

- [x] 18. Asignación automática del siguiente slot libre ("Agregar mando")
- [x] 19. Mostrar el nombre del jugador del mando
- [x] 20. Corregir `ensureLocalPlayers` (no marcar como conectado a un mando remoto)
- [x] 21. Typo "SIRIERE" en Pong

## Simplificación de UX

- [x] 22. Ventanas de conexión simples para novatos, sin scroll en host ni mando, con mínima interacción

## Rediseño visual

- [x] 23. Tema compartido, fuentes OFL locales, marca nueva y layouts compactos en host y mando
- [x] 24. El ping de los mandos ya no pisa el estado de la partida en el host
- [x] 25. Mover `public/` a la raíz y publicar Pages desde `main / (root)`

## Bitácora

### 2026-12-21 — Publica Pages desde la raíz

- Se movió todo el contenido de `public/` a la raíz del repo (`index.html`, `host.html`, `controller.html`, `css/`, `fonts/`, `js/`, `vendor/`, `.nojekyll`, `mark.svg`) y se eliminó la carpeta `public/`.
- `tools/serve.mjs` sirve desde `.` en lugar de `public/`.
- Pages queda en **Deploy from a branch → `main` / `(root)`**, sin workflow de Actions.
- `index.html` de la raíz es ahora la portada (ya no es un redirect).
- `npm test` → **17/17**; `npm run test:e2e` → **45/45** sin cambios (no tocan Pages ni la raíz).

### 2026-12-21 — Rediseño visual, fuentes locales y fix de estado

- Tema compartido en host, mando y portada: fondo oscuro violeta, paneles de cristal, píldoras, botones grandes y acentos rosa/violeta/azul/ámbar (`--pk #ff6fb5`, `--vi #a371f7`, `--bl #3d8bfd`, `--am #ffc53d`, `--rd #e8505b`, `--bg #0b0817`, `--tx #d6d0f0`). Adaptación del lenguaje visual de fiesta de referencia, sin copiar código ni assets.
- `public/css/fonts.css` + `public/fonts/`: **Nunito** (variable 200-1000) y **Unbounded** 900 en woff2, con licencias `OFL-Nunito.txt` / `OFL-Unbounded.txt`; sin CDN. `public/mark.svg` rediseñado como marca original de Airgame (gradiente rosa-violeta-azul con "A" blanca) y usado como favicon y en las cabeceras.
- Host: cabecera con marca, selector de juego y píldoras; slots P1-P4 con color propio; asistente único de conexión en tarjeta de cristal. Modo compacto para pantallas bajas (`max-height: 700px` y ancho ≥761 px): slots en 4 columnas, QR/paddings reducidos y mensaje redundante oculto. El canvas llena el escenario, limita su resolución interna a 2400 px y se redibuja al redimensionar en reposo.
- Mando: tarjeta de conexión con QR y respuesta, HUD, juego y controles rediseñados. En juego y ancho ≤470 px se oculta el texto de marca para no cortar el nombre; hay modo compacto para horizontal ≤480 px de alto. El diálogo de Opciones conserva oferta manual, regenerar y Conexión (ICE).
- Portada: hero estilo fiesta con manos decorativas, tarjeta de invitado legible sobre el cristal (`.copy` por encima de `.scene`), secciones de juegos/cómo funciona y CTA a `host.html`.
- Fix real: los pings de los mandos (cada 1,5 s) reenvían `state: connected` y el host pisaba el estado con "P1 conectado." durante la partida. Ahora el estado solo se actualiza en la primera conexión y si no hay partida; `finishPairing()` tampoco lo pisa en juego. El host sigue reenviando slot y snapshot en cada evento `connected` porque pueden preceder a la apertura del datachannel.
- `test/e2e.mjs`: **45 checks**, con "El ping de los mandos no pisa el estado de la partida" y esperas `waitForFunction` para los ticks (sin `sleep` fijo).
- Verificación: `npm test` → **17/17**; `npm run test:e2e` → **45/45** en dos corridas consecutivas, sin errores JS. Capturas revisadas en portada (1280×960, 390×844), host (1280×960, 1280×720, 1024×768, 1920×1080, 960×600) y mando (390×844, 360×640, 320×568, 844×390), además de mediciones de encaje de 800×600 a 1920×1080.

### 2026-12-21 — Ventanas de conexión simplificadas (host y mando sin scroll)

- `public/host.html` + `public/css/host.css`: layout de una sola vista (`100dvh`, sin scroll, grid `1fr 360px`). Header con juego, **Iniciar / Reiniciar** y **Pausa**; panel **Jugadores** con chips P1-P4 (`#slots-grid`, se quitó `#players`); un único **Conectar mando** (`#btn-add-controller`) y un solo asistente activo (`state.pairSlot`) con QR, enlace, regenerar/cancelar, respuesta y escaneo. **Teclado en esta PC** (0/1/2, default 0) y **Conexión (ICE)** viven plegados en `<details id="options">`, que se superpone a la columna derecha al abrirse. Corregido desborde horizontal del enlace largo (`min-width:0` en side/paneles/flex).
- `public/js/host.js`: estado `pairSlot/pairOffer/pairLink`; `renderPairing` de un solo slot con IDs genéricos `#pair-*`; `finishPairing()` cierra el asistente al conectar; `cancelPairing()` libera el slot; `handleGenerateOffer(slot)`, `handleApplyAnswer`, `handleScanAnswer`, `copyPairLink`; `renderSlots` muestra nombre/RTT/ruta o `vinculando...`; `startGame` ya no autocrea jugadores locales (exige mínimo real o teclado activado en Opciones); `ensureLocalPlayers` limita teclado a P1/P2 y muestra ayuda; `bindIcePanel` usa `hidden` para campos TURN y mensajes acordes.
- `public/controller.html` + `public/css/controller.css` + `public/js/controller.js`: dos pantallas excluyentes: `#pair-panel` (título, estado, QR de respuesta con `#answer-wrap`/`#answer-qr`, **Copiar respuesta**) y `#play-area` (HUD compacto, canvas, D-pad/joystick, A/B/S, pie con ruta), con `[hidden]` y `overflow:hidden`. Botón **Opciones** y `#btn-open-options` abren `<dialog id="options-dialog">` con **Pegar oferta manualmente** (`#offer-details`), **Regenerar respuesta** y **Conexión (ICE)** (`#ice-details`, campos TURN plegados); el diálogo se cierra al aceptar oferta/regenerar y los errores se muestran en `#dialog-msg`. `onPeerState` alterna conexión/juego y vuelve a conexión ante fallo/pérdida; tamaños de controles adaptados con `clamp`/`dvh` para 390×844 y apaisado.
- `test/e2e.mjs`: reescrito al flujo nuevo (44 checks): default 0 locales, opciones plegadas, sin `#players`, asistente único P1→P2, checks de `scrollHeight`/encaje en host 1280×960 y mando 390×844 (conexión y juego), Pong bloqueado con 1 jugador, diálogo de opciones con ICE/regenerar/pegar oferta, reconexión P1, TURN en P3 con aviso, restauración LAN, portada y teclado local opcional 0/1/2.
- Docs actualizadas: `README.md`, `docs/GUIA-TURN.md` y tarjeta "Cómo funciona" de `public/index.html`.
- Verificación: `npm test` → **17/17**; `npm run test:e2e` → **44/44**, sin errores JS. Capturas revisadas de host (asistente P1), mando en conexión, juego y diálogo de opciones.

### 2026-12-18 — Renombre a airgame

- Marca y títulos: "Mandos Multi" → **Airgame** (`index.html`, `host.html`, `controller.html`, logo `air<span class="p">game</span>`), `package.json` → `airgame`, README y docs.
- Claves internas: `mm_ice_config_v1` → `airgame_ice_config_v1`, `mm_player_id` → `airgame_player_id`, hook E2E `window.__mmHost` → `window.__airgameHost` (host, mando y `test/e2e.mjs`).
- Repo remoto `NicoPerotto/airgame`; en GitHub Pages el sitio queda bajo `/airgame/` y las rutas relativas siguen funcionando sin cambios.

### 2026-12-17 — Cierre de los 21 puntos

**Jugabilidad y estabilidad (1-5)**
- `public/js/input.js`: `startSampling` fuerza un `emit(true)` completo cada ~80 ms además del envío por cambio (canal sin reintentos).
- `public/js/host.js`: al generar oferta nueva o aplicar respuesta se limpia `state.inputs` del slot y `p.lastSeq = 0`, así el mando que reconecta (seq desde 1) no queda mudo. Añadido hook `?debug=1` (`window.__airgameHost`) solo para E2E.
- `public/js/games/pong.js` y `tanks.js`: agregado `reset()` (faltaba en ambos); Pong además limpia `winner`/`score` vía `create()`.
- `public/js/games/bomberman.js` y `tanks.js`: `activeSlots` marca jugadores activos; update, daño, power-ups, balas, dibujo, HUD y condición de victoria ignoran slots inactivos. `host.js` fija `def.activeSlots = connected2` al iniciar.
- `public/js/net/manual-peer.js`: `sendSnapshot()` por `ctrl-ll` con corte por `bufferedAmount`; `host.js` limita `broadcastState()` a 30 Hz.

**Portada, documentación y despliegue (6-10)**
- `public/index.html`, `public/js/landing.js`, `public/css/landing.css`: portada reescrita sin código de sala, sin modal y sin contadores falsos. Flujo real: CTA "Abrir pantalla" a `host.html` y panel para pegar enlace (`controller.html#o=...`) u oferta cruda + nombre → `controller.html`; enlace inválido muestra error. Sección "Cómo funciona".
- `public/controller.html` / `controller.js`: quitada la etiqueta "Sala" y el uso de `r`; el HUD muestra el nombre del jugador (`#player-name`).
- `README.md` reescrito para la versión 100% estática (sin servidor/WS): arranque local, flujo manual, ICE LAN/STUN/TURN, protocolo, estructura, pruebas, Pages, cómo agregar juegos y notas de seguridad.
- `.github/workflows/pages.yml`: workflow que configura Pages, sube `public/` y despliega con `actions/deploy-pages` (push a `main` o manual).
- Eliminados `node_modules/ws`, su entrada en `node_modules/.package-lock.json` y referencias residuales; `package.json` sin `ws`. `tools/serve.mjs`: servidor estático mínimo solo para desarrollo/E2E (evita redirecciones de `npx serve` que perdían query).

**Red (11-14)**
- `public/js/net/ice-config.js`: modos `lan` (por defecto, `iceServers: []`), `stun` y `turn`; validación, `buildIceServers`, `publicIceInfo` (solo modo/STUN público/flag TURN) e `iceServersFromOffer` (solo STUN). Credenciales TURN solo en `localStorage` (`airgame_ice_config_v1`); nunca viajan en la oferta/enlace/QR.
- Paneles "Conexión (ICE)" en `host.html` y `controller.html` con guardado/validación; en el mando botón **Regenerar respuesta** (reutiliza la última oferta) y aviso si la oferta pide TURN y el mando no lo tiene configurado.
- `public/js/net/manual-peer.js`: temporizador de 12 s (`_armFailTimer`/`_clearFailTimer`) que pasa a `failed` si no conecta; guardas contra eventos de conexiones viejas al regenerar oferta. `host.js`/`controller.js` muestran aviso guiado según el modo ICE actual (LAN→STUN/TURN, STUN→TURN, TURN→revisar URL/credenciales).
- Ruta real con `pc.getStats()` (`local`/`stun`/`relay`): el host refresca cada 3 s y la muestra en *Jugadores* y estado del slot; el mando la muestra en `#route-label` y en `#pair-status`. `refreshRoute()` en ambos peers.
- `docs/GUIA-TURN.md`: cuándo hace falta TURN, configuración en la app, coturn (config mínima, puertos, TLS, secreto compartido/credenciales temporales), proveedores gestionados, verificación de ruta y seguridad.

**Detalles menores (18-21)**
- `host.js`: botón "Agregar mando" (`addNextController`) elige el siguiente slot libre (o uno local si no quedan libres) y genera la oferta; también corregido `ensureLocalPlayers` para marcar conectado solo a jugadores locales.
- Nombre del mando recibido en `hello`/inputs y en la respuesta; se muestra en host (`#players`, slots) y en el mando.
- `pong.js`: corregido `SIRIERE` → `SIRVE`.

**Pruebas y resultados (15-17)**
- `test/games.test.mjs`: 10 tests de Pong, Bomber Arena y Duelo de Tanques (reset, START en `over`, victoria con slots activos ignorando inactivos, partida en curso con activos vivos).
- `test/ice-config.test.mjs`: 4 tests de modos LAN/STUN/TURN, validaciones y comprobación de que las credenciales TURN no aparecen en la info pública.
- `test/e2e.mjs` reescrito para el flujo manual (Playwright, se autosirve con `tools/serve.mjs` en :8099 o usa `BASE`): 30 checks.
- Ejecución final 2026-12-17:
  - `npm test` → **17/17** tests OK (codec 3, juegos 10, ICE 4), 0 fallos.
  - `npm run test:e2e` → **30/30** checks OK, sin errores JS. Cubre portada sin código/contadores, host en LAN, "Agregar mando" (P3 y luego P4), oferta QR/enlace, respuesta del mando con nombre, conexión y ruta local, canvas dibujado, input táctil sostenido/liberado, inicio de partida, guardado ICE en mando, regenerar respuesta, regenerar oferta + pegar oferta nueva + reconexión con input funcional, metadata TURN sin credenciales, aviso TURN faltante, restauración a LAN y flujo de portada (rechazo de enlace inválido y entrada como mando).

---

# Registro 26 — Catálogo de 12 juegos nuevos (2026-12-22)

- `docs/JUEGOS.md`: catálogo de los 12 juegos propuestos, todos marcados `[x]` con archivo, reglas y controles.
- `js/games/common.js`: helpers compartidos (`SLOTS`, `COLORS`, `activeSlots`, `sampleTaps` con detección de flanco para pulsos, `direction`, `ring`, `box`, `restartOnStart`). Los inputs del mando son booleanos sostenidos: sin flanco, un botón mantenido activaría acciones cada tick.
- 12 juegos nuevos en `js/games/`, con `create/reset/update/draw`, estado JSON-serializable, `this.activeSlots`, cuenta atrás, `mode: 'over'` y revancha con START:
  - `reflejos.js` (Punto Relámpago), `tortugas.js` (Carrera de Tortugas), `sillas.js` (Sillas Musicales)
  - `tiro.js` (Pelea de Dedos), `voleibol.js` (Voleibol de Cabezas)
  - `baliza.js` (Supervivencia de la Baliza), `esquiva.js` (Carrera de Obstáculos), `prisionero.js` (Balón Prisionero)
  - `hill.js` (King of the Hill), `gusanos.js` (Aplastar Gusanos)
  - `simon.js` (Simon Dice), `pato.js` (Pato, Pato, Ganso)
- `js/registry.js`: los 15 juegos registrados en `GAMES`.
- `js/host.js`: el selector `#game-select` se llena automáticamente desde `GAMES` (nombre y rango de jugadores).
- `js/controller.js`: reemplazadas las proyecciones hardcodeadas (Pong/Bomber/Tanks) por una proyección genérica que llama al `draw()` del juego con el snapshot recibido (`def.draw.call({ state: v }, ctx, R)`): el celular muestra correctamente los 15 juegos sin duplicar código de dibujo.
- `package.json`: `npm run serve` corrige la ruta de `public` a la raíz y `npm test` incluye `test/all-games.test.mjs`.
- `test/all-games.test.mjs`: 6 tests que comprueban metadatos, simulación + dibujo + serialización de los 12 juegos y reglas concretas (reflejos, tiro, hill/gusanos, simon/pato).
- `test/e2e.mjs`: +2 checks (selector de 15 juegos y los 15 juegos iniciando y simulando en el host) → **47 checks**.
- Correcciones detectadas por los tests durante la implementación: `simon.js` arrancaba con secuencia vacía y usaba direcciones sostenidas; `voleibol.js` referenciaba `d` fuera de ámbito; `gusanos.js` permitía aplastar el mismo gusano dos veces en un tick; `tiro.js` tenían un decaimiento demasiado fuerte que impedía ganar pulsando rápido.
- Resultado 2026-12-22: `npm test` → **23/23**, `npm run test:e2e` → **47/47**, sin errores JS.

### Emparejamiento por sala con PeerJS (reemplaza la señalización manual)

- Decisión: la TV no puede leer QR, así que la respuesta del celular no podía volver a la pantalla sin un intermediario.
  Se usa PeerJS 1.5.5 (MIT) con su servidor público, sin cuenta ni claves. Supabase (`docs/debate.md`) queda descartado.
- La pantalla abre una sala con un código de 6 caracteres (peer id `airgame-<CODIGO>`) y muestra un QR de `controller.html#r=CODIGO`.
  El celular se conecta al código; no hay oferta ni respuesta que copiar.
- Cada mando abre dos conexiones PeerJS: `ctrl` (fiable: hello, slot, estado, ping/pong) y `ll` (sin orden: inputs y snapshots).
  PeerJS solo permite `ordered: false`, no `maxRetransmits: 0`; el canal `ll` sigue reintentando paquetes perdidos.
- Nuevo módulo `js/net/room.js` (`HostRoom`, `joinRoom`, `Link`). Se eliminan `manual-peer.js`, `signaling.js` y `codec.js`.
- Host: asignación automática de P1 a P4; el mando que vuelve recupera su slot durante la sala. Se libera un slot por
  mensaje `bye` o tras 8 s sin mensajes (ping de 1,5 s). La configuración ICE reabre la sala.
- Mando: entra con el código de la URL o con la portada (`index.html`), pide nombre si no lo tiene guardado,
  y muestra un botón Reconectar. El panel de respuesta, el escaneo y "Pegar oferta" desaparecen.
- Portada: el formulario pide código o enlace y nombre.
- `vendor/peerjs.min.js` copiado desde `node_modules/peerjs/dist`; `peerjs` agregado a `dependencies`.
- Tests: `npm test` → **20/20** (`codec.test.mjs` eliminado). `npm run test:e2e` → **12/12** (sala, dos mandos, P1/P2,
  15 juegos con 2 mandos —pato se niega por pedir 3—, reconexión a P1, portada y errores de JS). Requiere internet.
- Pendiente: revisar visualmente el host y el mando con la nueva tarjeta de sala y el campo de código en la portada;
  no se hizo en esta entrada. `npm audit --omit=dev` → 0 vulnerabilidades (la alerta alta es de Playwright, solo dev).
