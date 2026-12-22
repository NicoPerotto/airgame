import { createLoop, sanitizeInput } from './core.js';
import { ManualHostPeer } from './net/manual-peer.js';
import { renderQrToCanvas, startCamera, stopCamera, scanQrFromVideo } from './net/qr.js';
import { makeControllerUrl } from './net/codec.js';
import { GAMES, getGame } from './registry.js';
import { loadIceConfig, saveIceConfig, buildIceServers, publicIceInfo, validateIceConfig, PUBLIC_STUN_URL } from './net/ice-config.js';

const $ = (s) => document.querySelector(s);

const SLOTS = ['P1', 'P2', 'P3', 'P4'];
const SLOT_COLORS = { P1: '#ff6fb5', P2: '#ffc53d', P3: '#3d8bfd', P4: '#7ee787' };
const ROUTE_LABEL = { local: 'local', stun: 'STUN', relay: 'relevo', unknown: '?' };

const params = new URLSearchParams(location.search);
const state = {
  gameId: params.get('game') || 'pong',
  game: null,
  running: false,
  paused: false,
  tick: 0,
  // slots keyed by slot id -> player info
  players: new Map(),
  // latest input per slot
  inputs: new Map(),
  // keyboard state
  keys: new Set(),
  justPressed: new Set(),
  // remote peers by slot
  peers: new Map(),
  scan: { slot: null, stream: null, abort: null },
  ice: loadIceConfig(),
  // asistente de conexion: un solo slot a la vez
  pairSlot: null,
  pairOffer: '',
  pairLink: '',
  lastStateAt: 0,
  lastRouteAt: 0,
};

// Hook de solo lectura para pruebas E2E (activo solo con ?debug=1).
if (params.has('debug')) window.__airgameHost = state;

let loop = null;

init();

function init() {
  bindUI();
  bindKeyboard();
  loadGame(state.gameId);
  ensureLocalPlayers(Number($('#local-players').value) || 0);
  renderLobby();
  renderPairing();
  bindIcePanel();
  renderGame();
  setStatus('Listo. Conectá un mando o pulsá Iniciar.');
}

function bindUI() {
  const select = $('#game-select');
  if (select) {
    select.innerHTML = '';
    for (const def of Object.values(GAMES)) {
      const opt = document.createElement('option');
      opt.value = def.id;
      opt.textContent = `${def.name} (${def.minPlayers === def.maxPlayers ? def.minPlayers : `${def.minPlayers}-${def.maxPlayers}`})`;
      select.appendChild(opt);
    }
  }
  select.value = state.gameId;
  $('#game-select').addEventListener('change', (e) => {
    state.gameId = e.target.value;
    loadGame(state.gameId);
    renderLobby();
    renderGame();
  });
  $('#local-players').addEventListener('change', (e) => {
    ensureLocalPlayers(Number(e.target.value) || 0);
    renderLobby();
    renderPairing();
  });
  $('#btn-add-controller').addEventListener('click', addNextController);
  $('#btn-start').addEventListener('click', () => startGame());
  $('#btn-pause').addEventListener('click', () => togglePause());
}

function loadGame(id) {
  const def = getGame(id);
  def.activeSlots = null;
  state.game = def;
  state.game.state = def.create();
  state.tick = 0;
  state.running = false;
  state.paused = false;
  if (loop) { loop.stop(); loop = null; }
  $('#btn-pause').textContent = 'Pausa';
}

function ensureLocalPlayers(count) {
  // Remove extra local players
  for (const slot of SLOTS) {
    const p = state.players.get(slot);
    if (p && p.source === 'local' && slotIndex(slot) >= count) {
      state.players.delete(slot);
      state.inputs.delete(slot);
    }
  }
  // Add needed local players (solo P1/P2 tienen teclas asignadas)
  for (let i = 0; i < Math.min(count, 2); i++) {
    const slot = SLOTS[i];
    if (!state.players.has(slot)) {
      state.players.set(slot, {
        slot,
        playerId: `local-${slot}`,
        name: `Local ${slot}`,
        connected: true,
        source: 'local',
        rtt: null,
      });
      state.inputs.set(slot, emptyInput());
    } else {
      const p = state.players.get(slot);
      if (p && p.source === 'local') p.connected = true;
    }
  }
  const hint = $('#keyboard-hint');
  if (hint) hint.hidden = count === 0;
}

function slotIndex(slot) { return SLOTS.indexOf(slot); }

function startGame() {
  const def = getGame(state.gameId);
  const min = def.minPlayers || 1;
  const connected2 = connectedSlots();
  if (connected2.length < min) {
    setStatus(`Faltan jugadores: ${def.name} necesita al menos ${min}. Conectá otro mando o activá teclado en Opciones.`, true);
    return;
  }

  state.game = def;
  def.activeSlots = connected2;
  state.game.state = def.create();
  state.tick = 0;
  state.running = true;
  state.paused = false;
  $('#btn-pause').textContent = 'Pausa';

  if (loop) loop.stop();
  loop = createLoop({
    update: (dt) => step(dt),
    draw: () => renderGame(),
  });
  loop.start();
  renderLobby();
  setStatus(`Jugando ${def.name}.`);
}

function togglePause() {
  if (!state.running) return;
  state.paused = !state.paused;
  $('#btn-pause').textContent = state.paused ? 'Reanudar' : 'Pausa';
  setStatus(state.paused ? 'Pausa.' : `Jugando ${state.game.name}.`);
}

function connectedSlots() {
  return SLOTS.filter((slot) => state.players.get(slot)?.connected);
}

function step(dt) {
  if (!state.running || state.paused || !state.game) return;

  // build inputs by slot (keyboard + any remote inputs stored)
  const inputsBySlot = {};
  for (const slot of SLOTS) {
    const p = state.players.get(slot);
    if (!p || !p.connected) continue;
    if (p.source === 'local') {
      inputsBySlot[slot] = readKeyboardForSlot(slot);
    } else {
      inputsBySlot[slot] = state.inputs.get(slot) || emptyInput();
    }
  }

  const ctx = {
    dt,
    tick: state.tick,
    inputs: inputsBySlot,
    emit: (evt) => handleEvent(evt),
  };
  state.game.update(ctx);
  state.tick++;
  state.justPressed.clear();

  broadcastState();
  maybePingPeers();

  // after update, keep lobby status in sync on game over
  if (state.game.state?.mode === 'over' && state.game.state?.message) {
    setStatus(state.game.state.message);
  }
}

function handleEvent(evt) {
  // placeholder for future: sound, network broadcast
  if (evt?.t === 'win') {
    setStatus(evt.winner ? `Gana ${evt.winner}` : 'Empate');
  }
}

/* ---------------- Remote peers (manual signaling) ---------------- */

function getOrCreatePeer(slot) {
  let peer = state.peers.get(slot);
  if (peer) return peer;
  const ice = loadIceConfig();
  peer = new ManualHostPeer({
    slot,
    iceServers: buildIceServers(ice),
    iceInfo: publicIceInfo(ice),
    onState: (s) => onPeerState(slot, s),
    onInput: (msg) => onRemoteInput(slot, msg),
    onMessage: (msg) => onPeerMessage(slot, msg),
  });
  state.peers.set(slot, peer);
  return peer;
}

function onPeerState(slot, s) {
  const p = ensureRemotePlayer(slot, s.playerId);
  if (s.name) p.name = s.name;
  if (s.state === 'connected') {
    const firstConnect = !p.connected;
    p.connected = true;
    p.source = 'remote';
    if (Number.isFinite(s.rtt)) p.rtt = s.rtt;
    if (s.route) p.route = s.route;
    // Reenviar slot y estado es idempotente y cubre el caso en que el evento
    // "connected" llega antes de que el datachannel este abierto.
    const peer = state.peers.get(slot);
    peer?.send({ t: 'slot', slot });
    sendStateToPeer(slot);
    if (firstConnect && !state.running) setStatus(`${slot} conectado.`);
    if (state.pairSlot === slot) setTimeout(() => finishPairing(slot), 500);
  } else if (s.state === 'disconnected' || s.state === 'failed' || s.state === 'closed') {
    p.connected = false;
    if (Number.isFinite(s.rtt)) p.rtt = s.rtt;
    if (s.route) p.route = s.route;
    if (s.state === 'failed') {
      const mode = loadIceConfig().mode;
      const tip = mode === 'lan'
        ? 'No se pudo conectar directamente. Probá que el celular y la tele estén en la misma WiFi, o configurá STUN/TURN en Opciones y regenerá la oferta.'
        : mode === 'stun'
          ? 'No se pudo conectar con STUN. Probá que estén en la misma WiFi o configurá TURN en Opciones y regenerá la oferta.'
          : 'No se pudo conectar con TURN. Revisá URL y credenciales en Opciones y regenerá la oferta.';
      if (state.pairSlot === slot) pairMsg(tip, true);
      setStatus('Conexión fallida. Revisá Opciones > Conexión (ICE).', true);
    }
  } else if (s.state === 'waiting-answer') {
    p.connected = false;
  }
  renderLobby();
  renderPairingStatus(slot);
}

function onRemoteInput(slot, msg) {
  const p = ensureRemotePlayer(slot, msg.playerId || msg.from);
  if (msg.name) p.name = msg.name;
  submitInput(slot, msg);
}

function onPeerMessage(slot, msg) {
  if (msg?.t === 'hello' && msg.name) {
    const p = ensureRemotePlayer(slot, msg.playerId);
    p.name = msg.name;
    renderLobby();
  }
}

function ensureRemotePlayer(slot, playerId) {
  let p = state.players.get(slot);
  if (!p || p.source !== 'remote') {
    p = {
      slot,
      playerId: playerId || `remote-${slot}`,
      name: `Mando ${slot}`,
      connected: false,
      source: 'remote',
      rtt: null,
      route: null,
    };
    state.players.set(slot, p);
  }
  if (playerId) p.playerId = playerId;
  return p;
}

async function createOfferForSlot(slot) {
  const peer = getOrCreatePeer(slot);
  // Apply the current ICE config to this offer (LAN by default, no STUN).
  const ice = loadIceConfig();
  peer.iceServers = buildIceServers(ice);
  peer.iceInfo = publicIceInfo(ice);
  const payload = await peer.createOffer();
  // A new offer invalidates any previous inputs/sequence for this slot.
  state.inputs.delete(slot);
  const base = new URL('controller.html', location.href);
  const link = makeControllerUrl(base.toString(), payload);
  return { payload, link };
}

async function applyAnswerForSlot(slot, answerText) {
  const peer = state.peers.get(slot);
  if (!peer) throw new Error('Primero genera una oferta para este slot.');
  const { remoteName } = await peer.acceptAnswer(answerText);
  // Reconnected controller restarts its seq at 1: clear the dedupe state for the slot.
  state.inputs.delete(slot);
  const p = state.players.get(slot);
  if (p) {
    p.lastSeq = 0;
    if (remoteName) p.name = remoteName;
  }
  renderLobby();
}

function sendStateToPeer(slot) {
  const peer = state.peers.get(slot);
  if (!peer || !peer.connected || !state.game) return;
  const snap = {
    t: 'state',
    tick: state.tick,
    v: {
      game: state.game.id,
      logical: { w: state.game.width || 960, h: state.game.height || 540 },
      slots: slotsByPlayerId(),
      ...(state.game.state || {}),
    }
  };
  peer.sendSnapshot(snap);
}

function broadcastState() {
  // 30 Hz max: snapshots completos por canal sin reintentos, con backpressure en el peer.
  const t = performance.now();
  if (t - state.lastStateAt < 33) return;
  state.lastStateAt = t;
  for (const [slot, peer] of state.peers) {
    if (peer.connected) sendStateToPeer(slot);
  }
}

function slotsByPlayerId() {
  const out = {};
  for (const [slot, p] of state.players) {
    if (p && p.playerId) out[p.playerId] = slot;
  }
  return out;
}

let lastPingAt = 0;
function maybePingPeers() {
  const t = Date.now();
  if (t - lastPingAt >= 1500) {
    lastPingAt = t;
    for (const peer of state.peers.values()) {
      if (peer.connected) peer.ping();
    }
  }
  if (t - state.lastRouteAt >= 3000) {
    state.lastRouteAt = t;
    for (const peer of state.peers.values()) {
      if (peer.connected) peer.refreshRoute();
    }
  }
}

function renderGame() {
  if (!state.game) return;
  const game = state.game;
  const logicalW = game.width || 960;
  const logicalH = game.height || 540;

  const canvas = $('#game-canvas');
  const rect = canvas.getBoundingClientRect();
  const cssW = Math.max(1, Math.round(rect.width));
  const cssH = Math.max(1, Math.round(rect.height));
  // El canvas ocupa todo el escenario; limitamos la resolucion interna para no gastar de mas en 4K.
  const dpr = Math.min(2, window.devicePixelRatio || 1, 2400 / cssW);
  const pxW = Math.round(cssW * dpr);
  const pxH = Math.round(cssH * dpr);
  if (canvas.width !== pxW || canvas.height !== pxH) {
    canvas.width = pxW;
    canvas.height = pxH;
  }
  const ctx = canvas.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, cssW, cssH);

  // letterbox scale to logical size
  const scale = Math.min(cssW / logicalW, cssH / logicalH);
  const ox = (cssW - logicalW * scale) / 2;
  const oy = (cssH - logicalH * scale) / 2;
  ctx.save();
  ctx.translate(ox, oy);
  ctx.scale(scale, scale);

  // fake renderer in logical coordinates
  const R = {
    ctx,
    W: logicalW,
    H: logicalH,
    clear(fill = '#0b0f14') { ctx.fillStyle = fill; ctx.fillRect(0, 0, logicalW, logicalH); },
    rect(x, y, w, h, fill) { ctx.fillStyle = fill; ctx.fillRect(x, y, w, h); },
    circle(x, y, r, fill) { ctx.fillStyle = fill; ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill(); },
    text(str, x, y, { size = 16, color = '#fff', align = 'left', baseline = 'alphabetic', weight = 600, font = 'system-ui, sans-serif' } = {}) {
      ctx.fillStyle = color; ctx.font = `${weight} ${size}px ${font}`;
      ctx.textAlign = align; ctx.textBaseline = baseline; ctx.fillText(String(str), x, y);
    },
    line(x1, y1, x2, y2, color, width = 2) { ctx.strokeStyle = color; ctx.lineWidth = width; ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke(); },
  };

  try {
    game.draw(ctx, R);
  } catch (err) {
    R.clear('#1a0f14');
    R.text('Error en render: ' + (err?.message || err), 20, 40, { size: 18, color: '#ff8a8a' });
    console.error(err);
  }

  ctx.restore();

  // letterbox bars
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.fillStyle = '#06050c';
  if (ox > 0) { ctx.fillRect(0, 0, ox, cssH); ctx.fillRect(cssW - ox, 0, ox, cssH); }
  if (oy > 0) { ctx.fillRect(0, 0, cssW, oy); ctx.fillRect(0, cssH - oy, cssW, oy); }
}

/* ---------------- Keyboard ---------------- */

function bindKeyboard() {
  window.addEventListener('keydown', (e) => {
    if (shouldIgnoreKey(e)) return;
    if (!e.repeat) state.justPressed.add(e.code);
    state.keys.add(e.code);
    // prevent page scroll for game keys
    if (isGameKey(e.code)) e.preventDefault();
  });
  window.addEventListener('keyup', (e) => {
    state.keys.delete(e.code);
  });
  window.addEventListener('blur', () => state.keys.clear());
  window.addEventListener('resize', () => { if (!state.running) renderGame(); });
}

function shouldIgnoreKey(e) {
  const tag = (e.target?.tagName || '').toLowerCase();
  return tag === 'input' || tag === 'select' || tag === 'textarea' || e.target?.isContentEditable;
}

function isGameKey(code) {
  return [
    'ArrowUp','ArrowDown','ArrowLeft','ArrowRight','Space','Enter','ShiftLeft','ShiftRight',
    'KeyW','KeyA','KeyS','KeyD','KeyI','KeyJ','KeyK','KeyL','KeyU','KeyO','KeyP'
  ].includes(code);
}

function readKeyboardForSlot(slot) {
  const k = state.keys;
  const jp = state.justPressed;
  const inp = emptyInput();
  if (slot === 'P1') {
    inp.up = k.has('ArrowUp') || k.has('KeyW');
    inp.down = k.has('ArrowDown') || k.has('KeyS');
    inp.left = k.has('ArrowLeft') || k.has('KeyA');
    inp.right = k.has('ArrowRight') || k.has('KeyD');
    inp.actionA = k.has('Space') || jp.has('Space');
    inp.actionB = k.has('ShiftLeft') || k.has('ShiftRight');
    inp.start = k.has('Enter') || jp.has('Enter');
  } else if (slot === 'P2') {
    inp.up = k.has('KeyI');
    inp.down = k.has('KeyK');
    inp.left = k.has('KeyJ');
    inp.right = k.has('KeyL');
    inp.actionA = k.has('KeyU') || jp.has('KeyU');
    inp.actionB = k.has('KeyO') || jp.has('KeyO');
    inp.start = k.has('KeyP') || jp.has('KeyP');
  }
  // P3/P4: no local keyboard (reserved for future controllers)
  return inp;
}

function emptyInput() {
  return { up:false, down:false, left:false, right:false, axisX:0, axisY:0, actionA:false, actionB:false, start:false, seq:0, at:0 };
}

// For remote controllers (Phase 2): store latest input per slot.
function submitInput(slot, input) {
  const p = state.players.get(slot);
  if (!p) return false;
  const clean = sanitizeInput(input);
  const prev = state.inputs.get(slot);
  if (prev && clean.seq && clean.seq <= (prev.seq || 0)) return false;
  state.inputs.set(slot, clean);
  p.lastSeq = clean.seq;
  p.lastInputAt = Date.now();
  return true;
}

/* ---------------- UI ---------------- */

function renderLobby() {
  $('#game-select').value = state.gameId;
  renderSlots();
}

function slotSummary(p) {
  if (!p?.connected) return '—';
  if (p.source === 'local') return 'teclado';
  const parts = [];
  if (p.rtt != null) parts.push(p.rtt + 'ms');
  if (p.route) parts.push(ROUTE_LABEL[p.route] || p.route);
  return parts.length ? parts.join(' · ') : 'conectado';
}

function renderSlots() {
  const grid = $('#slots-grid');
  if (!grid) return;
  grid.innerHTML = SLOTS.map((slot) => {
    const p = state.players.get(slot);
    const ok = !!(p && p.connected);
    const pairing = state.pairSlot === slot && !ok;
    const name = ok ? esc(p.name) : (pairing ? 'vinculando...' : 'libre');
    const detail = ok ? slotSummary(p) : (pairing ? 'esperando mando' : '—');
    return `
      <div class="slot ${ok ? 'ok' : ''} ${pairing ? 'pairing' : ''}" style="--slot:${SLOT_COLORS[slot]}">
        <span class="slot-name">${slot}</span>
        <span class="slot-name2">${name}</span>
        <span class="slot-state">${detail}</span>
      </div>`;
  }).join('');
}

function nextFreeSlot() {
  return SLOTS.find((slot) => !state.players.get(slot)?.connected) || null;
}

function renderPairing() {
  const box = $('#pairing');
  const addBtn = $('#btn-add-controller');
  if (!box) return;
  const slot = state.pairSlot;
  const free = nextFreeSlot();
  const peer = state.peers.get(slot);
  const cfg = loadIceConfig();
  const showAutoRetry = slot && peer?.state === 'failed' && cfg.mode === 'lan';
  if (addBtn) {
    addBtn.style.display = slot ? 'none' : '';
    addBtn.disabled = !free;
    addBtn.textContent = free ? 'Conectar mando' : '4 mandos conectados';
  }
  if (!slot) {
    box.innerHTML = `<p class="empty">${free ? 'Pulsá "Conectar mando" para sumar un celular.' : 'Todos los mandos ya están conectados.'}</p>`;
    return;
  }
  box.innerHTML = `
    <div class="pair-card" id="pair-card">
      <div class="pair-head">
        <b class="pair-slot" style="--slot:${SLOT_COLORS[slot]}">${slot}</b>
        <span class="pair-state" id="pair-status">Generando oferta...</span>
      </div>
      <div class="qr-shell"><canvas id="pair-qr" class="pair-qr"></canvas></div>
      <p class="pair-link">Enlace: <a id="pair-link" href="#" target="_blank" rel="noopener"></a></p>
      <div class="pair-actions">
        <button class="ghost small" id="btn-copy-link">Copiar enlace</button>
        <button class="ghost small" id="btn-regen-offer">Regenerar oferta</button>
        <button class="ghost small" id="btn-cancel-pair">Cancelar</button>
      </div>
      <details class="offer-text">
        <summary>Ver texto de oferta</summary>
        <textarea id="pair-offer-text" readonly></textarea>
      </details>
      <label class="field">
        <span>Respuesta del celular (pegá el texto o escaneá su QR)</span>
        <textarea id="pair-answer" class="pair-answer" placeholder="Pegá acá la respuesta (m1...)"></textarea>
      </label>
      <div class="pair-actions">
        <button class="primary" id="btn-apply-answer">Conectar</button>
        <button class="ghost" id="btn-scan-answer">Escanear QR</button>
      </div>
      <div id="pair-scan-wrap" class="pair-scan" hidden>
        <video id="pair-video" autoplay playsinline muted></video>
        <div><button class="ghost small" id="btn-scan-stop">Detener cámara</button></div>
      </div>
      <p class="pair-msg" id="pair-msg"></p>
      ${showAutoRetry ? `
      <div class="pair-actions auto-retry">
        <button class="primary small" id="btn-auto-retry-stun">Reintentar con STUN automático</button>
      </div>
      ` : ''}
    </div>`;;
  const on = (id, fn) => document.getElementById(id)?.addEventListener('click', fn);
  on('btn-copy-link', copyPairLink);
  on('btn-regen-offer', () => handleGenerateOffer(slot));
  on('btn-cancel-pair', cancelPairing);
  on('btn-apply-answer', () => handleApplyAnswer(slot));
  on('btn-scan-answer', () => handleScanAnswer(slot));
  on('btn-scan-stop', stopScan);
  if (showAutoRetry) {
    document.getElementById('btn-auto-retry-stun')?.addEventListener('click', () => handleAutoRetryWithStun(slot));
  }
}

function renderPairingStatus(slot) {
  if (state.pairSlot !== slot) return;
  const el = document.getElementById('pair-status');
  if (!el) return;
  const peer = state.peers.get(slot);
  const p = state.players.get(slot);
  if (p?.connected) {
    const route = p.route ? ' - ' + (ROUTE_LABEL[p.route] || p.route) : '';
    el.textContent = 'conectado' + (p.rtt != null ? ` (${p.rtt}ms)` : '') + route;
    return;
  }
  if (!peer) { el.textContent = 'sin oferta'; return; }
  if (peer.connected) { el.textContent = 'conectado'; return; }
  if (peer.state === 'connecting' || peer.state === 'connected') { el.textContent = 'conectando...'; return; }
  if (peer.state === 'failed' || peer.state === 'disconnected' || peer.state === 'closed') { el.textContent = 'sin conexión'; return; }
  el.textContent = 'esperando respuesta...';
}

function pairMsg(msg, isErr = false) {
  const el = document.getElementById('pair-msg');
  if (!el) return;
  el.textContent = msg;
  el.style.color = isErr ? '#ff8a95' : '#b9a8ff';
}

async function handleGenerateOffer(slot) {
  if (!slot) return;
  if (state.pairSlot !== slot) {
    state.pairSlot = slot;
    state.pairOffer = '';
    state.pairLink = '';
    renderLobby();
    renderPairing();
  }
  try {
    pairMsg('Generando oferta...');
    ensureRemotePlayer(slot, null);
    renderLobby();

    const { payload, link } = await createOfferForSlot(slot);
    state.pairOffer = payload;
    state.pairLink = link;
    const canvas = document.getElementById('pair-qr');
    const linkEl = document.getElementById('pair-link');
    const textEl = document.getElementById('pair-offer-text');
    if (textEl) textEl.value = payload;
    if (linkEl) { linkEl.href = link; linkEl.textContent = link; }
    if (canvas) {
      try { await renderQrToCanvas(canvas, link, { scale: 4 }); }
      catch (e) { console.warn('QR render failed, trying payload only', e); try { await renderQrToCanvas(canvas, payload, { scale: 4 }); } catch {} }
    }
    renderPairingStatus(slot);
    pairMsg('Oferta lista. Mostrá el QR o abrí el enlace en el celular; luego pegá o escaneá su respuesta.');
  } catch (err) {
    console.error(err);
    pairMsg('Error al generar oferta: ' + (err?.message || err), true);
  }
}

async function handleApplyAnswer(slot) {
  const ta = document.getElementById('pair-answer');
  const text = (ta?.value || '').trim();
  if (!text) { pairMsg('Pegá la respuesta del mando primero.', true); return; }
  try {
    pairMsg('Aplicando respuesta...');
    await applyAnswerForSlot(slot, text);
    pairMsg('Respuesta aplicada. Esperando conexión...');
    renderPairingStatus(slot);
  } catch (err) {
    console.error(err);
    pairMsg('Error: ' + (err?.message || err), true);
  }
}

async function copyPairLink() {
  if (!state.pairLink) { pairMsg('No hay enlace para copiar.', true); return; }
  try { await navigator.clipboard.writeText(state.pairLink); pairMsg('Enlace copiado.'); }
  catch { pairMsg('No se pudo copiar. Usá "Ver texto de oferta".', true); }
}

async function handleScanAnswer(slot) {
  try {
    stopScan();
    const wrap = document.getElementById('pair-scan-wrap');
    const video = document.getElementById('pair-video');
    if (!wrap || !video) return;
    wrap.hidden = false;
    document.getElementById('pair-card')?.classList.add('scanning');
    pairMsg('Abriendo cámara...');
    const stream = await startCamera(video);
    const abort = new AbortController();
    state.scan = { slot, stream, abort };
    pairMsg('Escaneando QR de respuesta...');
    const value = await scanQrFromVideo(video, { signal: abort.signal });
    if (!value) { stopScan(); pairMsg('Escaneo detenido.'); return; }
    const ta = document.getElementById('pair-answer');
    if (ta) ta.value = value.trim();
    pairMsg('Respuesta escaneada. Conectando...');
    stopScan();
    await handleApplyAnswer(slot);
  } catch (err) {
    console.error(err);
    pairMsg('No se pudo escanear: ' + (err?.message || err), true);
    stopScan();
  }
}

function stopScan() {
  if (state.scan?.abort) try { state.scan.abort.abort(); } catch {}
  if (state.scan?.stream) stopCamera(state.scan.stream);
  state.scan = { slot: null, stream: null, abort: null };
  document.getElementById('pair-card')?.classList.remove('scanning');
  const wrap = document.getElementById('pair-scan-wrap');
  if (wrap) wrap.hidden = true;
}

function finishPairing(slot) {
  if (state.pairSlot !== slot) return;
  const p = state.players.get(slot);
  if (!p?.connected) return;
  state.pairSlot = null;
  state.pairOffer = '';
  state.pairLink = '';
  renderLobby();
  renderPairing();
  if (!state.running) setStatus(`${slot} conectado.`);
}

function cancelPairing() {
  const slot = state.pairSlot;
  stopScan();
  state.pairSlot = null;
  state.pairOffer = '';
  state.pairLink = '';
  if (slot) {
    const p = state.players.get(slot);
    if (p && p.source === 'remote' && !p.connected) {
      state.players.delete(slot);
      state.inputs.delete(slot);
      const peer = state.peers.get(slot);
      if (peer) { try { peer.close(false); } catch {} state.peers.delete(slot); }
      ensureLocalPlayers(Number($('#local-players').value) || 0);
    }
  }
  renderLobby();
  renderPairing();
  setStatus('Listo. Conectá un mando o pulsá Iniciar.');
}

async function handleAutoRetryWithStun(slot) {
  // Cambiar a modo STUN con el servidor público automático (sin que el usuario tenga que escribir nada).
  const next = {
    mode: 'stun',
    stunUrl: PUBLIC_STUN_URL,
    turnUrl: '',
    turnUser: '',
    turnPass: '',
  };
  state.ice = saveIceConfig(next);
  // Reflejar el cambio en el panel ICE si está abierto.
  const modeEl = $('#ice-mode');
  const stunEl = $('#ice-stun');
  const turnFields = $('#ice-turn-fields');
  if (modeEl) modeEl.value = 'stun';
  if (stunEl) stunEl.value = PUBLIC_STUN_URL;
  if (turnFields) turnFields.hidden = true;
  // Regenerar oferta con STUN.
  pairMsg('Regenerando oferta con STUN automático...');
  await handleGenerateOffer(slot);
  pairMsg('Oferta lista con STUN automático. Volvé a escanear el QR o copiar el enlace en el celular.');
}

function addNextController() {
  if (state.pairSlot) return;
  const free = nextFreeSlot();
  if (!free) { setStatus('Los 4 slots ya tienen mando.', true); return; }
  state.pairSlot = free;
  state.pairOffer = '';
  state.pairLink = '';
  renderLobby();
  renderPairing();
  handleGenerateOffer(free);
}

/* ---------------- ICE config ---------------- */

function bindIcePanel() {
  const mode = $('#ice-mode');
  const stun = $('#ice-stun');
  const turnUrl = $('#ice-turn-url');
  const turnUser = $('#ice-turn-user');
  const turnPass = $('#ice-turn-pass');
  const turnFields = $('#ice-turn-fields');
  if (!mode) return;

  const cfg = loadIceConfig();
  mode.value = cfg.mode;
  stun.value = cfg.stunUrl;
  turnUrl.value = cfg.turnUrl;
  turnUser.value = cfg.turnUser;
  turnPass.value = cfg.turnPass;

  const refresh = () => {
    turnFields.hidden = mode.value !== 'turn';
    stun.disabled = mode.value === 'lan';
  };
  refresh();
  mode.addEventListener('change', refresh);

  $('#btn-save-ice')?.addEventListener('click', () => {
    const next = {
      mode: mode.value,
      stunUrl: stun.value,
      turnUrl: turnUrl.value,
      turnUser: turnUser.value,
      turnPass: turnPass.value,
    };
    const err = validateIceConfig(next);
    if (err) { iceStatus(err, true); return; }
    state.ice = saveIceConfig(next);
    iceStatus('Guardado. Regenerá la oferta del mando que estés conectando.', false);
  });

  function iceStatus(msg, isError) {
    const el = $('#ice-status');
    if (!el) return;
    el.textContent = msg;
    el.style.color = isError ? '#ff8a95' : '#b9a8ff';
  }
}

function setStatus(msg, isError = false) {
  const el = $('#status');
  if (!el) return;
  el.textContent = msg;
  el.className = 'status ' + (isError ? 'err' : 'ok');
}

function esc(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

// debug
window.__host = { state, startGame, submitInput, renderGame };
