# airgame

Cada celular funciona como un mando y una pantalla anfitriona (**host**, por ejemplo una TV) corre el juego.
El **host es la única autoridad**: simula a 60 Hz con paso fijo y publica snapshots.
Los mandos solo envían entradas y pintan lo que reciben. Cero simulación en el celular.

- **Sin servidor propio**: el sitio es estático y se publica en GitHub Pages (o cualquier hosting estático).
- **Emparejamiento por sala**: la pantalla muestra un **QR** y un **código de 6 caracteres**. El celular escanea el QR
  (o escribe el código) y se conecta solo. No hay que copiar ni pegar nada.
- **PeerJS** para señalizar: el host registra la sala y el mando se conecta a ella a través del servidor público de PeerJS.
  Después de conectar, el juego viaja directo por **WebRTC `RTCDataChannel`**.
- **Conexión por defecto LAN** (`iceServers: []`, sin STUN). Si la red lo impide, en **Opciones → Conexión (ICE)**
  se puede activar STUN o TURN, en el host y en el mando.
- **Sin secretos en el repo**: las credenciales TURN viven solo en `localStorage` de cada navegador.
- **15 juegos originales** (canvas propio, 1 a 4 jugadores según el juego): Pong, Bomber Arena, Duelo de Tanques
  y los 12 del catálogo en `docs/JUEGOS.md`.
- Vendor: PeerJS 1.5.5 (MIT) viene copiado en `vendor/peerjs.min.js`, así que la app no carga nada de un CDN.
  Las fuentes **Nunito** y **Unbounded** se sirven localmente desde `fonts/` con sus licencias OFL.

## Arranque local

```bash
npm install          # PeerJS (runtime) y Playwright (solo pruebas)
npm run serve        # http://localhost:8080 (sirve la raíz con tools/serve.mjs)
```

`tools/serve.mjs` es un servidor estático mínimo **solo para desarrollo y pruebas**; no forma parte de la app.
Para probar en la red de casa, abrí `http://<IP-de-tu-PC>:8080/host.html` en la TV o PC, y en los celulares
escaneá el QR que muestra la pantalla.

**Nota:** la señalización usa el servidor público de PeerJS, así que la pantalla y los celulares necesitan
salida a internet. El juego en sí no necesita internet: viaja entre dispositivos.

## Cómo se juega

1. **Pantalla (host)**: abrí `host.html`, elegí el juego y esperá a que aparezca el QR y el código de sala.
2. **Sumar mandos**: cada celular escanea el QR (o abre `index.html`, escribe el código y su nombre).
   El mando se conecta solo y el host le asigna P1, P2, P3 o P4 en orden. Si el celular se cae, al volver
   recupera el mismo slot.
3. **Iniciar**: pulsá **Iniciar / Reiniciar** en el host. Pong necesita 2 mandos; Bomber Arena y Duelo de Tanques de 2 a 4;
   Pato, Pato, Ganso necesita 3. Con teclado en la PC, en **Opciones → Teclado en esta PC** se puede jugar sin celulares.
   Teclas: P1 flechas/WASD + Espacio (A) + Shift (B) + Enter (Start); P2 IJKL + U (A) + O (B) + P (Start).
4. **Nueva sala**: si querés un código nuevo, pulsá **Nueva sala** en el host. Los mandos deben escanear el nuevo QR.

## Conexión (ICE): LAN, STUN y TURN

- **LAN** (por defecto): `iceServers: []`. Sirve cuando los dispositivos están en la misma red y se alcanzan directo.
- **STUN**: para redes distintas o NAT no simétrico. Se indica una URL `stun:` / `stuns:`.
- **TURN**: STUN + servidor de relevo (`turn:` / `turns:`) con usuario y contraseña. Hace falta en NAT simétrico
  o redes muy restrictivas (móvil, corporativa, UDP bloqueado).

Configuralo en **Opciones → Conexión (ICE)** en host y en mando. Se guarda por navegador en `localStorage`
(`airgame_ice_config_v1`). Al guardar en el host, la sala se reabre y los mandos deben reconectar.
Las credenciales TURN nunca viajan por la señalización. Guía completa de TURN (coturn, puertos, credenciales):
[`docs/GUIA-TURN.md`](docs/GUIA-TURN.md).

## Señalización y protocolo

- El host abre la sala con PeerJS usando el peer id `airgame-<CODIGO>`. El código tiene 6 caracteres de un alfabeto
  sin 0/O ni 1/I/L para que se lea bien desde el sofá.
- El mando se conecta a ese peer id con **dos conexiones**: `ctrl` (fiable y ordenada: hello, slot, estado, ping/pong)
  y `ll` (sin orden: inputs y snapshots). PeerJS solo permite `ordered: false`; no fija `maxRetransmits: 0`,
  así que el canal `ll` sigue reintentando los paquetes perdidos.
- Snapshots de estado a 30 Hz máximo por `ll`, con control de saturación (`bufferedAmount`).
- Un mando que no envía nada durante 8 s se da por caído y libera su slot. El mando avisa con `bye` al cerrarse.
- Ruta real con `getStats()` (`local`, `stun` o `relevo`), que se muestra en el panel del host y en el mando.

## Estructura

```
index.html                   portada: entrar como mando con el código de sala
host.html                    pantalla anfitriona (autoridad y QR de la sala)
controller.html              mando (celular)
.nojekyll                    evita procesado Jekyll en GitHub Pages
mark.svg                     marca de Airgame (favicon y cabeceras)
css/                         fonts.css, landing.css, host.css, controller.css
fonts/                       Nunito.woff2, Unbounded.woff2 y licencias OFL
vendor/                      peerjs.min.js (PeerJS 1.5.5, MIT), qrcode.js, jsQR.js
js/
  core.js                    loop fijo 60 Hz + renderer 2D + sanitize
  input.js                   entradas (tacto, joystick, teclado, gamepad); heartbeat 80 ms
  registry.js                catálogo de juegos
  host.js                    host: sala, slots, teclado local, ICE, snapshots
  controller.js              mando: conexión, nombre, HUD, proyección de snapshots
  landing.js                 portada: código o enlace de la sala
  games/                     15 juegos + common.js (helpers de inputs y dibujo)
  net/
    room.js                  sala PeerJS: HostRoom, joinRoom y Link (ctrl + ll, ping, ruta)
    ice-config.js            modos LAN/STUN/TURN, validación y persistencia local
    qr.js                    generar QR offline (vendor)
tools/serve.mjs              servidor estático mínimo solo para desarrollo/E2E
test/
  games.test.mjs             reset y victoria con slots activos (Pong, Bomber, Tanques)
  all-games.test.mjs         los 12 juegos nuevos: simulación, serialización, dibujo y reglas
  ice-config.test.mjs        LAN/STUN/TURN y validaciones
  e2e.mjs                    Playwright: sala, dos mandos, 15 juegos, reconexión y portada
docs/PLAN.md, docs/REGISTRO.md, docs/GUIA-TURN.md, docs/JUEGOS.md, docs/debate.md
```

## Pruebas

```bash
npm test             # unitarias (Node): juegos y configuración ICE
npm run test:e2e     # Playwright headless; levanta tools/serve.mjs en :8099 si no hay BASE
```

`test:e2e` necesita internet para la señalización de PeerJS. Usa `BASE=http://localhost:8080` si ya tenés un
servidor corriendo, y `E2E_PORT` para elegir otro puerto.

## Despliegue en GitHub Pages

El sitio se publica directo desde la raíz con **Deploy from a branch**. En GitHub, una sola vez:
**Settings → Pages → Build and deployment → Source: Deploy from a branch → Branch: `main` /
carpeta `/ (root)` → Save**. No hay workflow, secretos ni build. Cada push a `main` republica la raíz
(`https://usuario.github.io/airgame/`) y las rutas relativas funcionan tal cual.

## Agregar un juego

1. Creá `js/games/miJuego.js` con el contrato actual (los juegos guardan su estado en `this.state`):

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
3. No hace falta tocar `js/controller.js`: el mando proyecta el estado con el mismo `draw()` del juego.

## Seguridad y privacidad

- El repo no contiene credenciales. STUN es público; TURN se carga a mano en cada navegador y se guarda en
  `localStorage`, nunca en el repo ni en la URL.
- La señalización pasa por el servidor público de PeerJS solo para que los dispositivos se encuentren. Después,
  el juego viaja directo entre ellos (o por el relevo TURN que hayas elegido).
- Quien conoce el código de la sala puede entrar como mando. El código cambia con **Nueva sala**.
- El host envía el estado por WebRTC solo a los mandos conectados.
