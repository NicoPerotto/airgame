# Guía de TURN

Esta guía explica cuándo hace falta TURN, cómo configurarlo en **Airgame** y cómo montar un
servidor TURN propio (coturn) sin filtrar credenciales al repositorio.

## 1. Cuándo hace falta TURN

La app usa por defecto **LAN** (`iceServers: []`, sin STUN) y permite subir a **STUN** y **TURN**:

| Modo | Cuándo alcanza | Qué hace |
|---|---|---|
| **LAN** (por defecto) | Misma Wi-Fi/red local, dispositivos alcanzables | No contacta servidores externos |
| **STUN** | Redes distintas con NAT no simétrico | Descubre IP/puerto público para conexión directa |
| **TURN** | NAT simétrico, redes móviles/corporativas, UDP bloqueado | Releva todo el tráfico por un servidor intermedio |

Si la conexión directa falla (estado `failed`) o no se establece en **12 s**, el host y el mando
muestran un aviso guiado y sugieren el modo siguiente según el ICE actual:
LAN → STUN → TURN. En TURN el aviso pide revisar URL/credenciales y regenerar.

## 2. Configurar ICE en la app

Hay que configurar **ambos lados** (host y mando), cada uno en su propio navegador:

1. Abrí **Opciones → Conexión (ICE)**: en `host.html`, desplegable **Opciones** de la columna
   derecha; en `controller.html`, botón **Opciones** (diálogo).
2. Elegí **Modo**:
   - `LAN (sin STUN)`: no usa servidores ICE.
   - `STUN`: completá **STUN**, por ejemplo `stun:stun.example.org:3478` (o el de tu proveedor).
   - `TURN (STUN + relevo)`: completá **STUN**, **TURN URL** (`turn:host:3478` o
     `turns:host:5349`), **Usuario** y **Contraseña**.
3. Pulsá **Guardar conexión**. Se guarda solo en `localStorage` del navegador
   (`airgame_ice_config_v1`). El mensaje confirma y recuerda regenerar.
4. **Host**: si no hay asistente abierto, pulsá **Conectar mando**; si ya está abierto, pulsá
   **Regenerar oferta**. La oferta nueva usa la configuración ICE recién guardada.
5. **Mando**: si ya tenía una oferta, abrí **Opciones** y pulsá **Regenerar respuesta** para usar
   la nueva config con la misma oferta. Si el host regeneró la oferta, abrí el nuevo enlace o en
   **Opciones → Pegar oferta manualmente** pegá la oferta nueva y pulsá **Generar respuesta**.
6. Devolvé la respuesta al host (QR o texto) y pulsá **Conectar**.

Notas importantes:

- La oferta **solo lleva información pública**: `ice: { mode, stun: [...], turn: true/false }`.
  Nunca incluye usuario, contraseña ni URL del servidor TURN. Por eso TURN se configura en cada
  dispositivo por separado.
- Si un mando en modo LAN/STUN recibe una oferta que pide TURN, lo avisa y pide configurar TURN
  y regenerar la respuesta.
- El host muestra la **ruta real** detectada con `pc.getStats()` en las fichas de *Jugadores*:
  `local`, `STUN` o `relevo` (relay). El mando también muestra `Ruta: ...` en el pie.
  Para confirmar que TURN está funcionando, la ruta debe figurar como **relevo**.
- Para pruebas locales, `localhost` suele conectar por `local` aunque configures TURN; la ruta
  `relevo` se ve entre dispositivos en redes distintas o forzando `iceTransportPolicy: 'relay'`
  en pruebas externas.

## 3. Montar un servidor TURN con coturn

> Las credenciales son tuyas: no las subas al repo, no las pongas en capturas ni en URLs.
> En la app se cargan a mano en cada navegador y quedan solo en su `localStorage`.

### 3.1 Instalación

En Debian/Ubuntu:

```bash
sudo apt update
sudo apt install coturn
```

Habilitá el servicio (`/etc/default/coturn`):

```bash
TURNSERVER_ENABLED=1
```

### 3.2 Configuración mínima (`/etc/turnserver.conf`)

Usuario fijo (lo más simple para uso casero; usá una contraseña larga y única):

```ini
listening-port=3478
tls-listening-port=5349
fingerprint
lt-cred-mech
realm=turn.tudominio.example
user=mando:CONTRASENA_LARGA_Y_UNICA
external-ip=IP_PUBLICA_DEL_SERVIDOR
min-port=49160
max-port=49200
no-multicast-peers
no-cli
```

- `external-ip`: obligatorio si el servidor está detrás de NAT (cloud); poné la IP pública.
- `min-port`/`max-port`: abrí ese rango UDP en el firewall/router.
- Puertos a permitir: `3478` UDP y TCP, rango `49160-49200` UDP; si usás `turns:`, también
  `5349` TCP con certificado TLS (`cert=`/`pkey=`, por ejemplo con Let's Encrypt). TURN sobre
  TLS en el puerto 443 (`turns:tu-dominio:443`) ayuda en redes que bloquean otros puertos.
- Si el proveedor ofrece IPs IPv4/IPv6, podés agregar `listening-ip` o dejar los valores por
  defecto. Para redes IPv6 puede hacer falta `--no-cli` y reglas de firewall específicas.

Reiniciá y verificá:

```bash
sudo systemctl restart coturn
sudo systemctl status coturn
sudo ss -lunpt | grep -E '3478|49160|5349'
```

### 3.3 Alternativa: secreto compartido con credenciales temporales

Para producción se recomienda `use-auth-secret` + `static-auth-secret` y generar credenciales
efímeras (usuario `timestamp:etiqueta` y contraseña `base64(hmac-sha1(secreto, usuario))`). En
esta app, como las credenciales se cargan manualmente en cada navegador, alcanza con usar esas
credenciales temporales hasta su vencimiento. Si usás `use-auth-secret`, reemplazá `user=` por:

```ini
use-auth-secret
static-auth-secret=SECRETO_LARGO
```

y reiniciá coturn.

### 3.4 Proveedores gestionados

Si no querés administrar coturn, servicios como Metered, Twilio (Network Traversal), Cloudflare
(Calls/TURN) o similares entregan URL `turn:`/`turns:`, usuario y contraseña. Copiá esos datos
en **Opciones → Conexión (ICE)** en modo TURN. Revisá cuotas, expiración de credenciales y consumo
de ancho de banda: todo el tráfico de la partida pasa por el TURN cuando la ruta es `relevo`.

## 4. Verificación y diagnóstico

1. Host y mando con modo TURN + STUN configurados y guardados; regenerá oferta y respuesta.
2. Al conectar, mirá la ruta:
   - Host: ficha del slot en *Jugadores* (por ejemplo `Ana` / `1ms · relevo`).
   - Mando: pie de página `Ruta: relevo`.
3. Si queda `Sin conexión` o `failed`:
   - Revisá que la URL TURN empiece con `turn:` o `turns:` y el puerto/rango UDP esté abierto.
   - Confirmá usuario/contraseña y `external-ip` en coturn.
   - Mirá el aviso del asistente o del mando: si estás en LAN sugiere STUN/TURN; en STUN sugiere
     TURN; en TURN pide revisar URL y credenciales.
   - El tiempo límite de conexión es de 12 s: al agotarse, se muestra el aviso y se puede
     regenerar oferta/respuesta sin recargar la página.
4. Para limpiar credenciales de un dispositivo: cambiá el modo a **LAN** y guardá, o borrá los
   datos del sitio (se elimina `airgame_ice_config_v1` de `localStorage`).

## 5. Seguridad

- **Nunca** subas credenciales TURN al repositorio, a `public/`, a `README` ni a URLs de enlaces.
- La oferta/respuesta que viaja por QR, enlace o texto no contiene usuario/contraseña TURN.
- Usá contraseñas largas y únicas o credenciales temporales; rotalas si se filtraron.
- TURN consume ancho de banda del servidor: limitá puertos, usuarios y cuotas según tu uso.
