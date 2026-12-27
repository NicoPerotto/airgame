/**
 * Emparejamiento por sala con PeerJS.
 * - La pantalla (host) abre una sala con un codigo corto: su peer id es "airgame-<CODIGO>".
 * - El celular se conecta a ese peer id (lo lee del QR o del codigo escrito). No hay oferta ni respuesta que copiar.
 * - La señalizacion pasa por el servidor publico de PeerJS; despues de conectar, el juego va directo
 *   entre dispositivos por RTCDataChannel (o por el relevo TURN si la red lo exige).
 *
 * Cada mando usa dos conexiones PeerJS:
 *   - "ctrl" (fiable y ordenada): hello, slot, estado, ping/pong.
 *   - "ll" (sin orden): inputs y snapshots, para que un paquete perdido no frene al siguiente.
 *     PeerJS solo permite `ordered: false`; no fija `maxRetransmits: 0`, asi que sigue reintentando.
 */

const PEER_NAMESPACE = 'airgame-';
const CTRL_LABEL = 'ctrl';
const LL_LABEL = 'll';
// Sin 0/O ni 1/I/L para que el codigo se lea bien desde el sofa.
const CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const CODE_LENGTH = 6;

const now = () => Date.now();

export function makeRoomCode() {
  const bytes = new Uint32Array(CODE_LENGTH);
  crypto.getRandomValues(bytes);
  let out = '';
  for (const b of bytes) out += CODE_ALPHABET[b % CODE_ALPHABET.length];
  return out;
}

/** Deja solo letras y digitos en mayusculas (acepta "abc-def", "abc def", etc.). */
export function normalizeRoomCode(raw) {
  return String(raw || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
}

export function isValidRoomCode(code) {
  if (typeof code !== 'string' || code.length !== CODE_LENGTH) return false;
  for (const ch of code) if (!CODE_ALPHABET.includes(ch)) return false;
  return true;
}

export function formatRoomCode(code) {
  const c = String(code || '');
  return c.length > 3 ? `${c.slice(0, 3)}-${c.slice(3)}` : c;
}

function peerOptions(iceServers) {
  // iceServers vacio = LAN directa, sin STUN ni TURN.
  return { config: { iceServers: Array.isArray(iceServers) ? iceServers : [] } };
}

function safeSend(conn, msg) {
  if (!conn || !conn.open) return false;
  try { conn.send(msg); return true; } catch { return false; }
}

function classifyRoute(local, remote) {
  const type = (c) => c && c.candidateType;
  if (!local && !remote) return 'unknown';
  if (type(local) === 'relay' || type(remote) === 'relay') return 'relay';
  if (['srflx', 'prflx'].includes(type(local)) || ['srflx', 'prflx'].includes(type(remote))) return 'stun';
  return 'local';
}

async function readRoute(pc) {
  if (!pc || typeof pc.getStats !== 'function') return null;
  let pair = null;
  let stats = null;
  try { stats = await pc.getStats(); } catch { return null; }
  stats.forEach((r) => {
    if (r.type === 'candidate-pair' && (r.selected || r.nominated) && r.state === 'succeeded') pair = r;
  });
  if (!pair) return { route: 'unknown', rtt: null };
  const local = stats.get(pair.localCandidateId);
  const remote = stats.get(pair.remoteCandidateId);
  return {
    route: classifyRoute(local, remote),
    rtt: Number.isFinite(pair.currentRoundTripTime) ? Math.round(pair.currentRoundTripTime * 1000) : null,
  };
}

/**
 * Un mando conectado: dos conexiones PeerJS (ctrl + ll) con ping, RTT y ruta.
 * Sirve igual para el host (recibe) y para el mando (envia).
 */
export class Link {
  constructor({ onOpen, onClose, onMessage, onRoute } = {}) {
    this.ctrl = null;
    this.ll = null;
    this.connected = false;
    this.rtt = null;
    this.route = null;
    this.handlers = {
      onOpen: onOpen || (() => {}),
      onClose: onClose || (() => {}),
      onMessage: onMessage || (() => {}),
      onRoute: onRoute || (() => {}),
    };
    this._samples = [];
    this._closed = false;
    this.lastSeen = now();
    this.pid = null;
  }

  /** true si no llegó ningun mensaje en `ms` (los mandos hacen ping cada 1,5 s). */
  isStale(ms) {
    return now() - this.lastSeen > ms;
  }

  attach(conn) {
    this._closed = false;
    if (conn.label === LL_LABEL) this.ll = conn;
    else this.ctrl = conn;
    conn.on('data', (msg) => this._onMessage(msg));
    conn.on('open', () => { if (conn === this.ctrl) this._markOpen(); });
    conn.on('close', () => this._onConnClosed(conn));
    conn.on('error', (err) => console.warn('[airgame link]', err));
    if (conn === this.ctrl && conn.open) this._markOpen();
  }

  _markOpen() {
    if (this.connected || this._closed) return;
    this.connected = true;
    this.handlers.onOpen(this);
  }

  _onConnClosed(conn) {
    if (conn === this.ll) this.ll = null;
    if (conn === this.ctrl) this.ctrl = null;
    if (!this.ctrl && this.connected && !this._closed) {
      this.connected = false;
      this.handlers.onClose(this);
    }
  }

  _onMessage(msg) {
    if (!msg || typeof msg !== 'object') return;
    this.lastSeen = now();
    if (msg.t === 'ping') { this.send({ t: 'pong', at: msg.at }); return; }
    if (msg.t === 'pong') {
      if (Number.isFinite(msg.at)) {
        const rtt = Math.max(0, now() - msg.at);
        this._samples.push(rtt);
        if (this._samples.length > 20) this._samples.shift();
        this.rtt = Math.round(this._samples.reduce((a, b) => a + b, 0) / this._samples.length);
      }
      return;
    }
    this.handlers.onMessage(msg, this);
  }

  /** Mensajes de control y entradas: entradas y pings por el canal sin orden; el resto por el fiable. */
  send(msg) {
    const lowLatency = msg && (msg.t === 'input' || msg.t === 'ping' || msg.t === 'pong');
    if (lowLatency) return safeSend(this.ll, msg) || safeSend(this.ctrl, msg);
    return safeSend(this.ctrl, msg) || safeSend(this.ll, msg);
  }

  /** Snapshots de estado: canal sin orden con control de saturacion. */
  sendSnapshot(msg) {
    const dc = this.ll;
    if (!dc || !dc.open) return this.send(msg);
    const buffered = dc.dataChannel?.bufferedAmount ?? 0;
    if (buffered > 64 * 1024) return false;
    return safeSend(dc, msg);
  }

  ping() { return this.send({ t: 'ping', at: now() }); }

  async refreshRoute() {
    const info = await readRoute(this.ctrl?.peerConnection);
    if (info) {
      this.route = info.route;
      if (Number.isFinite(info.rtt)) this.rtt = info.rtt;
      this.handlers.onRoute(this);
    }
    return info;
  }

  close(notify = true) {
    this._closed = true;
    const wasConnected = this.connected;
    this.connected = false;
    for (const conn of [this.ctrl, this.ll]) {
      if (conn) try { conn.close(); } catch {}
    }
    this.ctrl = null;
    this.ll = null;
    if (notify && wasConnected) this.handlers.onClose(this);
  }
}

/** Host (pantalla): abre la sala y recibe mandos. */
export class HostRoom {
  constructor({ onConnected, onClosed, onMessage } = {}) {
    this.onConnected = onConnected || (() => {});
    this.onClosed = onClosed || (() => {});
    this.onMessage = onMessage || (() => {});
    this.peer = null;
    this.code = null;
    this.iceServers = [];
    this.links = new Map(); // pid -> Link
  }

  /** Abre la sala. Si el codigo ya esta en uso en el servidor publico, prueba otro. */
  async open({ code = null, iceServers = [] } = {}) {
    this.close();
    this.iceServers = iceServers;
    let candidate = code || makeRoomCode();
    for (let attempt = 0; attempt < 5; attempt++) {
      try {
        await this._createPeer(candidate);
        return this.code;
      } catch (err) {
        if (err?.type !== 'unavailable-id') throw err;
        candidate = makeRoomCode();
      }
    }
    throw new Error('No se pudo crear una sala libre. Reintentá.');
  }

  _createPeer(code) {
    return new Promise((resolve, reject) => {
      const peer = new window.Peer(PEER_NAMESPACE + code, peerOptions(this.iceServers));
      this.peer = peer;
      let opened = false;
      peer.on('open', () => {
        opened = true;
        this.code = code;
        peer.on('connection', (conn) => this._onConnection(conn));
        resolve(code);
      });
      peer.on('error', (err) => {
        if (!opened) {
          try { peer.destroy(); } catch {}
          if (this.peer === peer) this.peer = null;
          reject(err);
        } else {
          console.warn('[airgame host]', err);
        }
      });
      peer.on('disconnected', () => {
        if (!peer.destroyed) { try { peer.reconnect(); } catch {} }
      });
    });
  }

  _onConnection(conn) {
    const meta = conn.metadata || {};
    const pid = typeof meta.pid === 'string' && meta.pid.length <= 40 ? meta.pid : null;
    if (!pid) { try { conn.close(); } catch {} return; }
    let link = this.links.get(pid);
    if (!link) {
      link = new Link({
        onOpen: (l) => this.onConnected(pid, l),
        onClose: (l) => this.onClosed(pid, l),
        onMessage: (msg, l) => this.onMessage(pid, msg, l),
      });
      link.pid = pid;
      this.links.set(pid, link);
    }
    link.attach(conn);
  }

  /** Corta los mandos sin cerrar la sala (por ejemplo, al cambiar la configuracion de red). */
  dropLinks() {
    for (const link of this.links.values()) link.close(false);
    this.links.clear();
  }

  close() {
    this.dropLinks();
    if (this.peer) { try { this.peer.destroy(); } catch {} }
    this.peer = null;
    this.code = null;
  }
}

/**
 * Mando (celular): se conecta a la sala y devuelve un handle para cerrar.
 * onError recibe el error de PeerJS (por ejemplo "peer-unavailable" si la sala no existe).
 */
export function joinRoom({ code, pid, name, iceServers = [], onOpen, onClose, onMessage, onRoute, onError }) {
  const peer = new window.Peer(undefined, peerOptions(iceServers));
  const link = new Link({ onOpen, onClose, onMessage, onRoute });
  let closed = false;
  peer.on('open', () => {
    if (closed) return;
    const target = PEER_NAMESPACE + code;
    const meta = { pid, name };
    link.attach(peer.connect(target, { label: CTRL_LABEL, reliable: true, metadata: meta }));
    link.attach(peer.connect(target, { label: LL_LABEL, reliable: false, metadata: meta }));
  });
  peer.on('error', (err) => { if (!closed) onError?.(err); });
  return {
    link,
    close() {
      closed = true;
      link.close(false);
      try { peer.destroy(); } catch {}
    },
  };
}
