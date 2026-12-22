# airgame

Cada celular funciona como un mando y una pantalla anfitriona (**host**) corre el juego.
El **host es la única autoridad**: simula a 60 Hz con paso fijo y publica snapshots.
Los mandos solo envían entradas y pintan lo que reciben. Cero simulación en el celular.

- **100% estático, sin servidor propio**: no hay Node, ni WebSocket, ni relay propio en la app.
  La raíz del repo se publica directo en GitHub Pages (o cualquier hosting estático).
- **WebRTC `RTCDataChannel`** para entradas y estado; la señalización es **manual** (QR, enlace o
  texto pegado), sin *trickle ICE* y sin intermediarios.
- **Conexión por defecto LAN** (`iceServers: []`, sin STUN). Si falla, el host ofrece **Reintentar
  con STUN automático** (`stun:stun.l.google.com:19302`) y avisa de conectar ambos a la misma WiFi.
  STUN y TURN también se configuran en **Opciones → Conexión (ICE)** del host y del mando.
- **Sin secretos en el repo**: las credenciales TURN viven solo en `localStorage` de cada
  navegador, nunca en el repositorio ni en la URL. La oferta solo lleva información pública.
- **15 juegos originales** (canvas propio, 1 a 4 jugadores según el juego): Pong, Bomber Arena y
  Duelo de Tanques, más los 12 del catálogo en `docs/JUEGOS.md` (Punto Relámpago, Carrera de
  Tortugas, Sillas Musicales, Pelea de Dedos, Voleibol de Cabezas, Supervivencia de la Baliza,
  Carrera de Obstáculos, Balón Prisionero, King of the Hill, Aplastar Gusanos, Simon Dice y
  Pato, Pato, Ganso).

La interfaz usa un tema oscuro violeta con paneles de cristal, píldoras y botones grandes.
Las fuentes **Nunito** y **Unbounded** se sirven localmente desde `fonts/` con sus
licencias OFL: no hay CDN ni peticiones externas para renderizar la app.

## Arranque local

```bash
npm install          # solo para las pruebas (Playwright); la app no tiene dependencias
npm run serve        # http://localhost:8080 (sirve la raíz con tools/serve.mjs)
```

`tools/serve.mjs` es un servidor estático mínimo **solo para desarrollo y pruebas**; no forma
parte de la app ni de producción. También sirve cualquier estático, por ejemplo:

```bash
python -m http.server 8080
```

Abrí `http://localhost:8080/` en la TV/PC (botón **Abrir pantalla** → `host.html`) y
`http://localhost:8080/` en los celulares (pegar enlace/oferta → `controller.html`).

## Cómo se juega

1. **Pantalla (host)**: elegí el juego y pulsá **Iniciar / Reiniciar**. Por defecto no hay
   jugadores locales: Pong necesita 2 mandos y Bomber Arena / Duelo de Tanques de 2 a 4.
   El teclado en la PC es opcional y se activa en **Opciones → Teclado en esta PC** (0, 1 o 2
   jugadores locales). Teclas: P1 flechas/WASD + Espacio (A) + Shift (B) + Enter (Start);
   P2 IJKL + U (A) + O (B) + P (Start).
2. **Sumar un mando**: pulsá **Conectar mando**. Se abre un único asistente para el siguiente
   slot libre (`P1`, `P2`, ...) con QR, enlace `controller.html#o=...` y texto de la oferta.
   El asistente reemplaza al anterior: se conecta un mando por vez.
3. **En el celular**: abrí el enlace o escaneá el QR. El mando pasa a la pantalla **Conectar con
   la pantalla**, que muestra su **respuesta** en QR y el botón **Copiar respuesta**. La oferta
   manual, **Regenerar respuesta** y la configuración ICE están en **Opciones**.
4. **Volver al host**: pegá la respuesta o escaneá su QR y pulsá **Conectar**. Cuando conecta,
   el asistente se cierra solo y la ficha del slot muestra el nombre, RTT y ruta.
5. Repetí el paso 2 para el siguiente mando libre. Si la conexión falla o vence el tiempo límite
   (12 s), abrí **Opciones → Conexión (ICE)**, probá el modo siguiente (STUN → TURN) y regenerá
   la oferta o la respuesta. Si el host regenera la oferta, en el mando usá **Opciones → Pegar
   oferta manualmente**.

Al conectar, el mando oculta la pantalla de conexión y muestra el HUD (jugador, slot, RTT),
el canvas del juego, los controles (D-pad o joystick, A/B/Start) y la ruta. Ambas pantallas
del host y del mando están pensadas para entrar sin scroll en una sola vista (host 1280×960,
mando 390×844).

## Conexión (ICE): LAN, STUN y TURN

- **LAN** (por defecto): `iceServers: []`. No se contacta ningún servidor externo; sirve en la
  misma red local cuando los dos dispositivos pueden alcanzarse directamente.
- **STUN**: para redes distintas o NAT no simétrico. Se indica una URL `stun:` / `stuns:`.
- **TURN**: STUN + servidor de relevo (`turn:` / `turns:`) con usuario y contraseña. Hace falta
  en NAT simétrico o redes muy restrictivas (móvil, corporativa, UDP bloqueado).

Configuralo en **Opciones → Conexión (ICE)** en host y en mando. La configuración se guarda por
navegador en `localStorage` (`airgame_ice_config_v1`). La oferta viaja con metadatos públicos
(`ice: { mode, stun[], turn }`); **las credenciales TURN nunca viajan en la oferta/enlace/QR**.
Si una oferta pide TURN y el mando no tiene TURN configurado, el mando avisa y pide configurarlo
y regenerar la respuesta.

- Detección de ruta real con `pc.getStats()`: `local`, `stun` o `relevo` (relay). El host la
  refresca cada 3 s y la muestra en las fichas de *Jugadores*; el mando también muestra su ruta
  en el pie de la pantalla de juego.
- Tiempo límite de establecimiento: 12 s; al agotarse pasa a `failed` con aviso guiado y
  sugerencia del modo siguiente según el ICE actual.

Guía completa de TURN (coturn, puertos, credenciales y verificación): [`docs/GUIA-TURN.md`](docs/GUIA-TURN.md).

## Señalización manual y protocolo

La señalización no usa servidor: el host crea la oferta WebRTC (espera a que termine de reunir
candidatos ICE), la codifica con el codec `m1.` y la comparte por QR/enlace/texto. El mando genera
la respuesta y la devuelve por el camino inverso. Formato del codec: `m1.` + base64url de JSON
comprimido con `deflate-raw` (`CompressionStream`) si ayuda; si no, JSON plano.

Canales por par (el host crea la conexión):

| Canal | Semántica | Uso |
|---|---|---|
| `ctrl-ll` | `ordered:false`, `maxRetransmits:0` | inputs, ping/pong y snapshots de estado (descartable) |
| `ctrl-reliable` | ordenado y confiable | hello/slot/eventos y respaldo de envío |

- **Inputs**: el mando reenvía su estado completo cada ~80 ms además de en cada cambio (así un
  botón sostenido no se "pega" si se pierde un datagrama). El host aplica solo el `seq` mayor por
  slot y descarta reintentos/retrasos. Al aplicar una respuesta nueva se limpian las entradas y
  el `lastSeq` del slot, de modo que un mando que reconecta arranca su `seq` en 1 y no queda mudo.
- **Snapshots**: `{ t:'state', tick, v:{ game, logical:{w,h}, slots:{playerId:slot}, ...estado } }`
  a 30 Hz máximo, por el canal `ctrl-ll`, con control de saturación (`bufferedAmount`).
- **Hello**: el mando envía `{ t:'hello', playerId, name }`; el host actualiza el nombre del
  jugador y asigna el slot.
- **Respuesta/Reconexión**: si un mando se cae, su slot queda libre para una nueva oferta/respuesta
  con el mismo `playerId`; el host reenvía `{t:'slot'}` y el snapshot vigente al conectar.

## Estructura

```
index.html                   portada: abrir pantalla o pegar enlace/oferta como mando
host.html                    pantalla anfitriona (autoridad)
controller.html              mando (celular)
.nojekyll                    evita procesado Jekyll en GitHub Pages
mark.svg                     marca de Airgame (favicon y cabeceras)
css/                         fonts.css, landing.css, host.css, controller.css
fonts/                       Nunito.woff2, Unbounded.woff2 y licencias OFL
js/
  core.js                    loop fijo 60 Hz + renderer 2D + sanitize
  input.js                   entradas (tacto, joystick, teclado, gamepad); heartbeat 80 ms
  registry.js                catálogo de juegos
  host.js                    host: fichas de slots, asistente de conexión único, ICE, snapshots, teclado local
  controller.js              mando: conexión/juego, oferta/respuesta, opciones, proyección de snapshots
  landing.js                 portada: pegar enlace/oferta y entrar como mando
  games/                     15 juegos + common.js (helpers de inputs y dibujo)
  net/
    codec.js                 codec m1. (compresión + base64url) y URL del mando
    signaling.js             oferta/respuesta manual (WebRTC), ICE desde config
    manual-peer.js           ManualHostPeer / ManualControllerPeer: canales, RTT, ruta, timeout
    ice-config.js            modos LAN/STUN/TURN, validación y persistencia local
    qr.js                    generar/leer QR offline (vendor)
  vendor/                    qrcode.js, jsQR.js (sin CDN)
tools/serve.mjs              servidor estático mínimo solo para desarrollo/E2E
test/
  codec.test.mjs             codec m1.
  games.test.mjs             reset y victoria con slots activos (Pong, Bomber, Tanques)
  all-games.test.mjs         los 12 juegos nuevos: simulación, serialización, dibujo y reglas
  ice-config.test.mjs        LAN/STUN/TURN, validación y que TURN no viaje en la oferta
  e2e.mjs                    Playwright: flujo manual completo oferta→respuesta→input
docs/PLAN.md                 plan de trabajo
docs/REGISTRO.md             registro de puntos aplicados y bitácora
docs/GUIA-TURN.md            guía de TURN (coturn, credenciales, verificación)
```

## Pruebas

```bash
npm test             # unitarias (Node): codec, juegos, ICE
npm run test:e2e     # Playwright headless; levanta tools/serve.mjs en :8099 si no hay BASE
```

`test:e2e` usa `BASE=http://localhost:8080` si se define (servidor ya corriendo) y `E2E_PORT` para
elegir puerto propio. Son **47 checks** y cubren: portada sin código de sala ni contadores falsos;
host en LAN por defecto y sin jugadores locales (0); opciones plegadas y sin panel `#players`;
**Conectar mando** abre un único asistente (P1 → oferta QR/enlace con `#o=`); mando con nombre
(sin etiqueta Sala) en pantalla de conexión → respuesta; aplicar respuesta → conexión, ruta local
y pantalla de juego; checks de que host (1280×960) y mando (390×844) entran sin scroll; snapshot
dibujado; input táctil sostenido y liberado llegan al host; Pong no inicia con un solo jugador;
segundo mando toma P2 y la partida inicia; **el ping periódico de los mandos no pisa el estado
de la partida**; **Opciones** abre el diálogo con oferta manual, regenerar e ICE; guardar ICE en
el mando y regenerar respuesta cierra el diálogo y vuelve a conexión; host regenera oferta, mando
pega la nueva en Opciones y reconecta sin quedar mudo; P3 en modo TURN con metadata pública sin
credenciales; aviso de TURN faltante; restauración a LAN; portada rechaza enlaces sin oferta y
entra como mando; teclado local opcional (0/1/2) permite jugar sin celulares; los 15 juegos
inician y simulan en el host sin errores; sin errores JS.

Además del E2E, la revisión visual con Playwright comprobó el host de 800×600 a 1920×1080 (sin
scroll ni recortes en el asistente, incluidos 960×600 y 900×540) y el mando de 320×568 a
844×390 (conexión, juego y opciones).

## Despliegue en GitHub Pages

El sitio se publica directo desde la raíz con **Deploy from a branch**. En GitHub, una sola vez:
**Settings → Pages → Build and deployment → Source: Deploy from a branch → Branch: `main` /
carpeta `/ (root)` → Save**. No hay workflow, secretos ni build: cada push a `main` republica
la raíz del sitio (`https://usuario.github.io/airgame/`) y las rutas relativas
(`js/...`, `css/...`, `./`) funcionan tal cual. `.nojekyll` evita el procesado de Jekyll.

Si Pages quedó en **GitHub Actions**, cambiá la fuente a **Deploy from a branch** y eliminá
cualquier workflow de Pages para evitar despliegues duplicados.

## Agregar un juego

1. Creá `js/games/miJuego.js` con el contrato actual (los juegos son singletons que
   guardan su estado en `this.state`):

```js
const miJuego = {
  id: 'mijuego',
  name: 'Mi Juego',
  blurb: 'Una línea',
  minPlayers: 2,
  maxPlayers: 4,
  seats: ['P1', 'P2', 'P3', 'P4'],
  width: 960,
  height: 540,

  create() {
    // si aplica, usá this.activeSlots para marcar jugadores activos
    return { mode: 'countdown', tick: 0, players: {}, winner: null, message: '' };
  },
  reset() { this.state = this.create(); },
  update(ctx) {
    const s = this.state;
    const { dt, inputs, emit } = ctx; // inputs por slot: { up,down,left,right,axisX,axisY,actionA,actionB,start }
    s.tick++;
    // simulacion autoritativa; emit({t:'win', winner}) al terminar
  },
  draw(ctx, R) {
    const s = this.state;
    // dibujar con R.circle/R.text o ctx; coordenadas logicas W/H
  }
};
export { miJuego };
```

2. Registralo en `js/registry.js` (`GAMES`): aparece automáticamente en el selector del host.
3. No hace falta tocar `js/controller.js`: el mando proyecta el estado usando el mismo `draw()`
   del juego con el snapshot recibido. Los inputs ya se normalizan en `js/input.js`.

## Seguridad y privacidad

- El repo no contiene credenciales. STUN es público; TURN se carga a mano en cada navegador y se
  guarda en `localStorage` (`airgame_ice_config_v1`), nunca en la URL ni en la oferta.
- No hay servidor propio que reciba datos: la partida viaja directa (o por el TURN que elijas).
- El host envía el estado por WebRTC solo a los mandos conectados.
