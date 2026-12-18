# airgame

Cada celular funciona como un mando y una pantalla anfitriona (**host**) corre el juego.
El **host es la única autoridad**: simula a 60 Hz con paso fijo y publica snapshots.
Los mandos solo envían entradas y pintan lo que reciben. Cero simulación en el celular.

- **100% estático, sin servidor propio**: no hay Node, ni WebSocket, ni relay propio en la app.
  Todo `public/` se puede publicar en GitHub Pages (o cualquier hosting estático).
- **WebRTC `RTCDataChannel`** para entradas y estado; la señalización es **manual** (QR, enlace o
  texto pegado), sin *trickle ICE* y sin intermediarios.
- **Conexión por defecto LAN** (`iceServers: []`, sin STUN). STUN y TURN son opcionales y se
  configuran desde el panel **Conexión (ICE)** de host y mando.
- **Sin secretos en el repo**: las credenciales TURN viven solo en `localStorage` de cada
  navegador, nunca en el repositorio ni en la URL. La oferta solo lleva información pública.
- Juegos originales con canvas y WebAudio propios: **Pong**, **Bomber Arena** y **Duelo de Tanques**
  (2 a 4 jugadores según el juego).

## Arranque local

```bash
npm install          # solo para las pruebas (Playwright); la app no tiene dependencias
npm run serve        # http://localhost:8080 (sirve public/ con tools/serve.mjs)
```

`tools/serve.mjs` es un servidor estático mínimo **solo para desarrollo y pruebas**; no forma
parte de la app ni de producción. También sirve cualquier estático, por ejemplo:

```bash
python -m http.server 8080 -d public
```

Abrí `http://localhost:8080/` en la TV/PC (botón **Abrir pantalla** → `host.html`) y
`http://localhost:8080/` en los celulares (pegar enlace/oferta → `controller.html`).

## Cómo se juega

1. **Pantalla (host)**: elegí el juego, los jugadores locales de teclado (1-4) y pulsá
   **Iniciar / Reiniciar**. Para pruebas locales hay teclado: P1 flechas/WASD + Espacio (A) +
   Shift (B) + Enter (Start); P2 IJKL + U (A) + O (B) + P (Start).
2. **Sumar mandos**: en *Conectar mandos* pulsá **Agregar mando** (o **Generar oferta** en un
   slot). El host muestra un QR, un enlace `controller.html#o=...` y el texto de la oferta.
3. **En el celular**: abrí el enlace o escaneá el QR. El mando procesa la oferta y devuelve su
   **respuesta** (QR + texto). También se puede pegar la oferta a mano en la portada o en el mando.
4. **Volver al host**: pegá o escaneá la respuesta del mando y pulsá **Aplicar respuesta**.
   Cuando figure **conectado**, el mando ya controla su slot (`P1`-`P4`).
5. Repetí el paso 2 para el siguiente mando libre. Si la conexión falla o vence el tiempo límite
   (12 s), el panel sugiere el modo siguiente (STUN → TURN) y podés regenerar oferta/respuesta.

Controles del mando: D-pad o joystick táctil, botones A/B/Start y teclado en PC para depurar.
En el mando, **Regenerar respuesta** reutiliza la última oferta (útil tras cambiar ICE);
si el host regenera la oferta, pegá la nueva oferta o abrí su nuevo enlace.

## Conexión (ICE): LAN, STUN y TURN

- **LAN** (por defecto): `iceServers: []`. No se contacta ningún servidor externo; sirve en la
  misma red local cuando los dos dispositivos pueden alcanzarse directamente.
- **STUN**: para redes distintas o NAT no simétrico. Se indica una URL `stun:` / `stuns:`.
- **TURN**: STUN + servidor de relevo (`turn:` / `turns:`) con usuario y contraseña. Hace falta
  en NAT simétrico o redes muy restrictivas (móvil, corporativa, UDP bloqueado).

Configuralo en **Conexión (ICE)** en host y en mando. La configuración se guarda por navegador
en `localStorage` (`airgame_ice_config_v1`). La oferta viaja con metadatos públicos
(`ice: { mode, stun[], turn }`); **las credenciales TURN nunca viajan en la oferta/enlace/QR**.
Si una oferta pide TURN y el mando no tiene TURN configurado, el mando avisa y pide configurarlo
y regenerar la respuesta.

- Detección de ruta real con `pc.getStats()`: `local`, `stun` o `relevo` (relay). El host la
  refresca cada 3 s y la muestra en *Jugadores* y en el estado de cada slot; el mando también
  muestra su ruta.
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
index.html                     redirección de respaldo a public/ (solo si Pages usa branch)
public/                        todo lo desplegable (estático, rutas relativas)
  index.html                   portada: abrir pantalla o pegar enlace/oferta como mando
  host.html                    pantalla anfitriona (autoridad)
  controller.html              mando (celular)
  .nojekyll                    evita procesado Jekyll en GitHub Pages
  css/                         landing.css, host.css, controller.css
  js/
    core.js                    loop fijo 60 Hz + renderer 2D + sanitize
    input.js                   entradas (tacto, joystick, teclado, gamepad); heartbeat 80 ms
    registry.js                catálogo de juegos
    host.js                    host: slots, emparejamiento, ICE, snapshots, teclado local
    controller.js              mando: oferta/respuesta, UI, proyección de snapshots
    landing.js                 portada: pegar enlace/oferta y entrar como mando
    games/                     pong.js, bomberman.js, tanks.js
    net/
      codec.js                 codec m1. (compresión + base64url) y URL del mando
      signaling.js             oferta/respuesta manual (WebRTC), ICE desde config
      manual-peer.js           ManualHostPeer / ManualControllerPeer: canales, RTT, ruta, timeout
      ice-config.js            modos LAN/STUN/TURN, validación y persistencia local
      qr.js                    generar/leer QR offline (vendor)
  vendor/                      qrcode.js, jsQR.js (sin CDN)
tools/serve.mjs                servidor estático mínimo solo para desarrollo/E2E
test/
  codec.test.mjs               codec m1.
  games.test.mjs               reset y victoria con slots activos (Pong, Bomber, Tanques)
  ice-config.test.mjs          LAN/STUN/TURN, validación y que TURN no viaje en la oferta
  e2e.mjs                      Playwright: flujo manual completo oferta→respuesta→input
.github/workflows/pages.yml    despliegue de public/ a GitHub Pages
docs/PLAN.md                   plan de trabajo
docs/REGISTRO.md               registro de puntos aplicados y bitácora
docs/GUIA-TURN.md              guía de TURN (coturn, credenciales, verificación)
```

## Pruebas

```bash
npm test             # unitarias (Node): codec, juegos, ICE
npm run test:e2e     # Playwright headless; levanta tools/serve.mjs en :8099 si no hay BASE
```

`test:e2e` usa `BASE=http://localhost:8080` si se define (servidor ya corriendo) y `E2E_PORT` para
elegir puerto propio. Cubre: portada sin código de sala ni contadores falsos; host en LAN por
defecto; **Agregar mando** → oferta QR/enlace con `#o=`; mando con nombre (sin etiqueta Sala) →
respuesta; aplicar respuesta → conexión y ruta local; snapshot dibujado; input táctil sostenido
y liberado llegan al host; inicio de partida; guardar ICE en el mando y **Regenerar respuesta**;
host regenera oferta, mando pega la nueva y reconecta sin quedar mudo; siguiente slot (P4);
metadata TURN pública sin credenciales; aviso de TURN faltante en el mando; portada rechaza
enlaces sin oferta y entra como mando con nombre; sin errores JS.

## Despliegue en GitHub Pages

El repo incluye `.github/workflows/pages.yml`: en cada push a `main` (o ejecución manual)
configura Pages, sube `public/` como artefacto y lo despliega con `actions/deploy-pages`.
En GitHub: **Settings → Pages → Source: GitHub Actions**. Ese paso es manual una sola vez: hasta
habilitarlo, el job falla en **Configurar Pages** con `Resource not accessible by integration`
(el `GITHUB_TOKEN` de Actions no puede crear el sitio por sí solo). Después re-ejecutá el workflow
(o hacé un push). No hay secretos ni build: las rutas del sitio son relativas (`js/...`, `css/...`,
`./`) para funcionar bajo `https://usuario.github.io/repo/`.

Si Pages quedó en **Deploy from a branch**, GitHub publica la raíz del repo (renderiza el README) y
compite con el workflow; el `index.html` de la raíz redirige a `public/` como respaldo para que la
app funcione igual, pero lo recomendado es **Source: GitHub Actions** para servir `public/` directo
en la raíz (`/airgame/`) y tener un solo deploy.
Si usás un proyecto con rama distinta a `main`, ajustá el trigger del workflow.

## Agregar un juego

1. Creá `public/js/games/miJuego.js` con el contrato actual (los juegos son singletons que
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

2. Registralo en `public/js/registry.js` (`GAMES` y así aparece en el selector del host).
3. Si el mando necesita dibujar algo propio, agregá la proyección en `public/js/controller.js`;
   los inputs ya se normalizan en `public/js/input.js`.

## Seguridad y privacidad

- El repo no contiene credenciales. STUN es público; TURN se carga a mano en cada navegador y se
  guarda en `localStorage` (`airgame_ice_config_v1`), nunca en la URL ni en la oferta.
- No hay servidor propio que reciba datos: la partida viaja directa (o por el TURN que elijas).
- El host envía el estado por WebRTC solo a los mandos conectados.
