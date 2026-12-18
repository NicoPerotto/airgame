# Plan de trabajo: mandos-multi sin servidor

## 1. Objetivo y restricciones

Ecosistema de juegos multijugador donde cada celular es un mando y una pantalla (PC/TV) es el host.

Restricciones **no negociables**:

1. **Cero servidor propio.** Todo es estático y se publica en GitHub Pages. No hay Node, ni WebSocket, ni relay propio.
2. **Uso normal en LAN/Wi-Fi de la casa.** Celular y pantalla están en la misma red.
3. **STUN y TURN solo si la conexión directa no es posible.** Por defecto la conexión usa únicamente candidatos locales.
4. **Sin secretos en el repo.** Las credenciales TURN las pega el usuario en la pantalla del host y quedan solo en su navegador.
5. **Host autoritativo**, `RTCDataChannel` de baja latencia para entradas (`ordered:false`, `maxRetransmits:0`).

## 2. Estado actual (resumen del análisis)

| Pieza | Estado | Decisión |
|---|---|---|
| `server/index.js`, dependencia `ws` | Servidor de señalización Node | **Eliminar** |
| `public/js/signal.js` | Cliente WebSocket | **Reemplazar** por señalización manual |
| `public/js/peer.js` | WebRTC, canales, reconexión | **Reutilizar y adaptar** |
| `public/js/input.js` | Capa de entrada agnóstica | **Reutilizar** (ajustes menores) |
| `public/js/host.js` | Slots, loop, lobby | **Reescribir parcialmente** (bloqueantes) |
| `public/js/controller.js` | Mando + render duplicado | **Refactorizar** |
| `public/js/games/*` | Pong, Bomberman, Tanques | **Corregir y unificar contrato** |
| `test/e2e.mjs` | Pruebas con tautologías | **Reescribir** |

Bloqueantes conocidos: las entradas no llegan al juego, el host no dibuja, `reset()` no existe, el RTT nunca se mide, "P2P vs relevo" es falso.

## 3. Arquitectura objetivo

### 3.1 Estructura de carpetas

```
public/
  index.html            portada: elegir Host o Mando
  host.html             pantalla anfitriona
  controller.html       mando
  css/
  js/
    core/               loop fijo 60 Hz, renderer, utilidades
    net/
      peer.js           RTCPeerConnection + canales por mando
      signaling.js      señalización manual (oferta/respuesta)
      codec.js          comprime/descomprime SDP a texto corto
      qr.js             generar y leer QR
      ice-config.js     modos LAN / STUN / TURN + persistencia local
      diagnostics.js    RTT, tipo de ruta (local/srflx/relay), estado
    input/              InputLayer, perfiles de controles
    games/              un archivo por juego + registry.js
    host.js  controller.js
  vendor/               librerías de QR copiadas (sin CDN)
docs/
  PLAN.md  GUIA-NUEVO-JUEGO.md  GUIA-TURN.md
test/
```

### 3.2 Señalización manual (sin servidor)

Se hace sin trickle ICE: se espera a que termine la recolección de candidatos y se intercambia **una oferta y una respuesta completas**.

Flujo por cada celular:

1. El host crea una `RTCPeerConnection` para el slot libre (P1, P2, …) y genera la **oferta**.
2. La oferta se comprime (`CompressionStream` deflate-raw + base64url) y se muestra como **QR** y como **enlace** `controller.html#o=<payload>`. El payload va en el hash, así nunca viaja a ningún servidor.
3. El celular abre el enlace (cámara nativa o pegándolo), genera la **respuesta** y la muestra como QR y texto.
4. El host lee la respuesta con la webcam (QR) o la recibe pegada como texto. Los canales abren y el slot queda conectado.
5. El `playerId` del celular (guardado en su `localStorage`) viaja dentro de la respuesta para recuperar su slot.

Tamaño esperado del payload con solo candidatos locales: unos cientos de bytes, que caben bien en un QR.

### 3.3 ICE escalonado

El host elige el **modo de conexión** antes de generar la oferta:

| Modo | `iceServers` | Cuándo |
|---|---|---|
| LAN (por defecto) | `[]` | Misma red, sin aislamiento de clientes |
| STUN | STUN público configurable | Si LAN falla |
| TURN | STUN + TURN del usuario | Si STUN falla (NAT simétrico, red de invitados) |

Como la señalización es manual, escalar de modo **exige regenerar la oferta** (repetir el intercambio con ese celular). La app lo guía: si ICE llega a `failed` o expira el temporizador, muestra qué modo probar y regenera el QR con un clic.

Las credenciales TURN se ingresan en un panel del host, se guardan en `localStorage` y nunca se escriben en archivos del repo ni en la URL.

## 4. Fases de trabajo

### Fase 0: Limpieza del proyecto
- Borrar `server/`, la dependencia `ws` y `landing_tmp.css`.
- `package.json`: dejar solo scripts de servidor estático local (`npx serve public`) y de tests.
- Revisar que ninguna ruta sea absoluta (`/js/...`): GitHub Pages sirve el sitio bajo `/<repo>/`.
- Añadir `.nojekyll` en la raíz publicada.

**Criterio:** `npx serve public` sirve todo y el repo no contiene código de servidor.

### Fase 1: Bloqueantes del juego (independiente de la red)
- Host: indexar `slots` de forma consistente (un único `playerId` como clave) y corregir el `map` invertido de `tickLoop`.
- Implementar `submitInput` (o equivalente) y pasar `inputs` por slot a `game.update`.
- Agregar `<canvas>` al host y dibujar con `game.draw` en cada frame.
- Implementar `reset()` en los tres juegos.
- Incrementar `tick` correctamente en cada paso fijo.
- **Teclado local en el host** como jugador "local" (sin WebRTC) para probar los juegos en PC desde ya.

**Criterio:** en un solo navegador, con teclado, se puede jugar Pong, Bomberman y Tanques completos y reiniciar.

### Fase 2: Señalización manual y QR
- `codec.js`: comprimir y descomprimir SDP; pruebas unitarias de ida y vuelta.
- `signaling.js`: crear oferta, aplicar respuesta, esperar fin de recolección ICE con tiempo límite.
- `qr.js`: generar QR con una librería copiada en `vendor/` (sin CDN); leer QR con `BarcodeDetector` y, si no existe, un decodificador copiado en `vendor/`.
- UI del host: tarjetas por slot con QR, enlace, campo para pegar respuesta y botón "escanear".
- UI del mando: abre desde el enlace, muestra su QR/texto de respuesta y botón copiar.
- Quitar `signal.js` y todo uso de `SIGNAL_URL`.

**Criterio:** dos celulares reales se emparejan con el host en LAN sin ningún servidor, escaneando o pegando.

### Fase 3: ICE escalonado y configuración
- `ice-config.js`: modos LAN/STUN/TURN, STUN configurable, TURN en `localStorage`.
- Temporizador de fallo y mensaje guiado para subir de modo y regenerar la oferta.
- Quitar los STUN de Google fijos en `peer.js` y el parámetro `?turn=`.
- Documentar en `GUIA-TURN.md` cómo obtener TURN (propio con coturn o proveedor), cuotas y qué pasa si cae.

**Criterio:** por defecto no se contacta ningún STUN; al forzar un fallo, la app propone y aplica el modo siguiente.

### Fase 4: Diagnóstico real
- Bucle de `ping/pong` cada 1-2 s por mando (RTT medio y jitter).
- `getStats` sobre el par de candidatos seleccionado para etiquetar la ruta: **local (host)**, **STUN (srflx)** o **relevo (relay)**.
- Panel del host: slot, nombre, estado (conectado / reconectando / caído), RTT y ruta. En el mando: slot, RTT, ruta y estado.
- Corregir el canal "reliable" (que no use `maxRetransmits:0`) o renombrarlo según su semántica real.

**Criterio:** el panel muestra RTT en ms y la ruta correcta; si se fuerza TURN, dice "relevo".

### Fase 5: Reconexión sin servidor
- El celular guarda `playerId` y el slot en `localStorage`.
- Si se cae el canal, el mando muestra "Reconectar" y vuelve a generar su respuesta; el host regenera la oferta de ese slot.
- El host mantiene el slot reservado por `playerId` durante un tiempo de gracia configurable.
- Detectar cambio de red del celular (`online`/`offline`) y avisar.

**Criterio:** un celular que pierde Wi-Fi y vuelve recupera su puesto repitiendo solo el intercambio de ese mando.

### Fase 6: Contrato de juegos y mando adaptable
- Contrato único: `id`, `name`, `minPlayers`, `maxPlayers`, `controls` (perfil de controles), `create()`, `update(ctx)`, `render(ctx, state, w, h)`, `reset()`.
- `registry.js` como única fuente: selector del host y botones del mando se generan de ahí.
- El mando dibuja con la misma `render` del juego (se elimina el código duplicado de `controller.js`) y muestra solo los controles del perfil (cruceta, joystick, A/B, tilt).
- Corregir Bomberman: la bomba no mata a quien la pone, la explosión en cruz daña de verdad, bloques destructibles reales y bordes indestructibles.
- Revisar Pong y Tanques tras el nuevo contrato.

**Criterio:** agregar un juego nuevo requiere un solo archivo y una línea en el registry.

### Fase 7: Pruebas
- Unitarias: `codec`, lógica de cada juego, saneo de entradas, deduplicación por `seq`.
- E2E con Playwright (servidor estático local): host + 2 mandos en contextos distintos, intercambio de oferta/respuesta leyendo y pegando el texto, movimiento comprobado en el estado del juego, desconexión y reconexión.
- Quitar los `ok(..., true)` incondicionales; cada check debe poder fallar.
- Prueba manual con dispositivos reales (checklist en el repo).

**Criterio:** `npm test` verde y los asserts fallan si se rompe cualquier flujo clave.

### Fase 8: Publicación y documentación
- Publicar en GitHub Pages (rama o acción) y verificar rutas relativas bajo `/<repo>/`.
- Verificar HTTPS (necesario para cámara/QR y sensores de movimiento en iOS).
- Reescribir `README.md` (arranque, flujo de emparejamiento, limitaciones).
- `GUIA-NUEVO-JUEGO.md` con ejemplo mínimo real y probado.

**Criterio:** alguien clona el repo, lo publica en Pages y juega con 2 celulares siguiendo solo el README.

## 5. Orden recomendado y dependencias

```
Fase 0 -> Fase 1 -> Fase 2 -> Fase 3 -> Fase 4 -> Fase 5
                      |
                      +--------> Fase 6 (puede avanzar en paralelo tras la 1)
Fase 7 acompaña a cada fase; Fase 8 al final.
```

Primer hito jugable: Fases 0, 1 y 2 (juegos funcionando y emparejamiento sin servidor).

## 6. Riesgos y mitigaciones

| Riesgo | Mitigación |
|---|---|
| Router con aislamiento de clientes o red de invitados | Diagnóstico claro y modo TURN guiado |
| Candidatos mDNS (`.local`) no resuelven en algún navegador | Probar en Chrome/Safari reales; fallback a STUN |
| Pantalla sin cámara para leer la respuesta | Alternativa de pegar texto; opción de que el host muestre y el mando escanee en ambos sentidos |
| QR demasiado denso | Comprimir SDP, quitar líneas no necesarias, solo candidatos locales |
| iOS exige permiso explícito para el giroscopio | Botón de activación con gesto del usuario |
| Cada escalado de modo repite el intercambio manual | Regeneración con un clic y mensaje claro |
| Credenciales TURN expuestas | Solo `localStorage`, nunca en repo ni URL |

## 7. Definición de terminado

- No existe código de servidor y todo funciona servido como estático.
- Dos o más celulares reales juegan los 3 juegos conectados por LAN desde GitHub Pages.
- STUN/TURN se usan únicamente tras un fallo de la conexión directa, y el panel indica la ruta real.
- Las pruebas pasan y pueden fallar de verdad.
- La documentación coincide con el código.
