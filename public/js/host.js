import { createLoop, sanitizeInput } from './core.js';
import { ManualHostPeer } from './net/manual-peer.js';
import { renderQrToCanvas, startCamera, stopCamera, scanQrFromVideo } from './net/qr.js';
import { makeControllerUrl } from './net/codec.js';
import { getGame } from './registry.js';
import { loadIceConfig, saveIceConfig, buildIceServers, publicIceInfo, validateIceConfig } from './net/ice-config.js';

const $ = (s) => document.querySelector(s);

const SLOTS = ['P1', 'P2', 'P3', 'P4'];
const SLOT_COLORS = { P1: '#4dd0ff', P2: '#ff6b9d', P3: '#9d8bff', P4: '#7ee787' };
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
  ensureLocalPlayers(Number($('#local-players').value) || 2);
  renderLobby();
  renderPairing();
  bindIcePanel();
  renderGame();
  setStatus('Listo. Elige juego y pulsa "Iniciar / Reiniciar".');
}

function bindUI() {
  $('#game-select').value = state.gameId;
  $('#game-select').addEventListener('change', (e) => {
    state.gameId = e.target.value;
    loadGame(state.gameId);
    renderLobby();
    renderGame();
  });
  $('#local-players').addEventListener('change', (e) => {
    ensureLocalPlayers(Number(e.target.value) || 1);
    renderLobby();
  });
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
  // Add needed local players
  for (let i = 0; i < count && i < SLOTS.length; i++) {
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
}

function slotIndex(slot) { return SLOTS.indexOf(slot); }

function startGame() {
  const def = getGame(state.gameId);
  const min = def.minPlayers || 1;
  const connected = connectedSlots();
  if (connected.length < min) {
    // auto-ensure enough local players for convenience
    ensureLocalPlayers(Math.max(min, Number($('#local-players').value) || min));
  }
  const connected2 = connectedSlots();
  if (connected2.length < min) {
    setStatus(`Faltan jugadores: ${def.name} necesita al menos ${min}.`, true);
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
    p.connected = true;
    p.source = 'remote';
    if (Number.isFinite(s.rtt)) p.rtt = s.rtt;
    if (s.route) p.route = s.route;
    // send slot assignment
    const peer = state.peers.get(slot);
    peer?.send({ t: 'slot', slot });
    // send current state immediately
    sendStateToPeer(slot);
    setStatus(`${slot} conectado.`);
  } else if (s.state === 'disconnected' || s.state === 'failed' || s.state === 'closed') {
    p.connected = false;
    if (Number.isFinite(s.rtt)) p.rtt = s.rtt;
    if (s.route) p.route = s.route;
    if (s.state === 'failed') {
      const mode = loadIceConfig().mode;
      const tip = mode === 'lan'
        ? 'La conexion fallo o vencio el tiempo limite. Proba el modo STUN o TURN en "Conexion (ICE)" y regenera la oferta.'
        : mode === 'stun'
          ? 'La conexion fallo con STUN. Proba el modo TURN en "Conexion (ICE)" y regenera la oferta.'
          : 'La conexion fallo con TURN. Revisa URL y credenciales en "Conexion (ICE)" y regenera la oferta.';
      pairMsg(slot, tip, true);
      setStatus('Conexion WebRTC fallida o agotada. Revisa el modo de conexion (ICE).', true);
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
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const rect = canvas.getBoundingClientRect();
  const cssW = Math.max(1, Math.round(rect.width));
  const cssH = Math.max(1, Math.round(rect.height));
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
  ctx.fillStyle = '#060a12';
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
  renderPlayers();
}

function renderSlots() {
  const grid = $('#slots-grid');
  const connected = connectedSlots();
  grid.innerHTML = SLOTS.map((slot) => {
    const p = state.players.get(slot);
    const ok = p && p.connected;
    return `
      <div class="slot ${ok ? 'ok' : ''}">
        <span class="slot-name">${slot}</span>
        <span class="slot-name2">${ok ? esc(p.name) : 'vacio'}</span>
        <span class="slot-state">${ok ? (p.source === 'local' ? 'teclado local' : 'conectado') : '---'}</span>
      </div>`;
  }).join('');
}

function renderPlayers() {
  const box = $('#players');
  const list = [...state.players.values()];
  if (!list.length) {
    box.innerHTML = '<p class="muted">No hay jugadores.</p>';
    return;
  }
  box.innerHTML = list.map((p) => `
    <div class="player">
      <b style="color:${SLOT_COLORS[p.slot] || '#fff'}">${esc(p.slot)}</b>
      <span>${esc(p.name)}</span>
      <span class="dot ${p.connected ? 'on' : 'off'}"></span>
      <span class="muted small">${p.source}${p.rtt != null ? ' - ' + p.rtt + 'ms' : ''}${p.route ? ' - ' + (ROUTE_LABEL[p.route] || p.route) : ''}</span>
    </div>`).join('');
}

function renderPairing() {
  const box = $('#pairing');
  if (!box) return;
  box.innerHTML = `
    <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin-top:8px;">
      <button class="primary" id="btn-add-controller">Agregar mando</button>
      <span class="muted small">Toma el siguiente slot libre y genera su oferta.</span>
    </div>` + SLOTS.map((slot) => `
    <div class="pair-card" id="pair-${slot}" style="border:1px solid #26324a;border-radius:10px;padding:12px;margin-top:10px;">
      <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;">
        <b style="color:${SLOT_COLORS[slot]}">${slot}</b>
        <span class="muted small" id="pair-status-${slot}">sin oferta</span>
      </div>
      <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:8px;">
        <button class="ghost" data-pair-generate="${slot}">Generar oferta</button>
        <button class="ghost" data-pair-scan="${slot}">Escanear respuesta</button>
      </div>
      <div style="margin-top:8px;display:none;" id="pair-offer-wrap-${slot}">
        <canvas id="pair-qr-${slot}" style="max-width:220px;width:100%;height:auto;background:#fff;border-radius:8px;display:block;"></canvas>
        <p class="muted small" style="margin-top:6px;word-break:break-all;">Enlace: <a id="pair-link-${slot}" href="#" target="_blank" rel="noopener"></a></p>
        <details style="margin-top:6px;">
          <summary class="muted small">Ver texto de oferta</summary>
          <textarea id="pair-offer-text-${slot}" readonly style="width:100%;min-height:70px;margin-top:6px;font-size:11px;"></textarea>
        </details>
      </div>
      <div style="margin-top:8px;">
        <label class="muted small" style="display:block;margin-bottom:4px;">Respuesta del mando (pegar texto):</label>
        <textarea id="pair-answer-${slot}" placeholder="Pega aqui la respuesta del celular" style="width:100%;min-height:70px;font-size:11px;"></textarea>
        <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:6px;">
          <button class="primary" data-pair-apply="${slot}">Aplicar respuesta</button>
          <button class="ghost" data-pair-copy-offer="${slot}">Copiar oferta</button>
        </div>
      </div>
      <div id="pair-scan-wrap-${slot}" style="display:none;margin-top:8px;">
        <video id="pair-video-${slot}" autoplay playsinline muted style="width:100%;max-width:320px;border-radius:8px;background:#000;"></video>
        <div style="margin-top:6px;"><button class="ghost" data-pair-scan-stop="${slot}">Detener camara</button></div>
      </div>
      <p class="muted small" id="pair-msg-${slot}" style="margin-top:6px;"></p>
    </div>
  `).join('');

  document.getElementById('btn-add-controller')?.addEventListener('click', addNextController);
  box.querySelectorAll('[data-pair-generate]').forEach(btn => {
    btn.addEventListener('click', () => handleGenerateOffer(btn.getAttribute('data-pair-generate')));
  });
  box.querySelectorAll('[data-pair-apply]').forEach(btn => {
    btn.addEventListener('click', () => handleApplyAnswer(btn.getAttribute('data-pair-apply')));
  });
  box.querySelectorAll('[data-pair-copy-offer]').forEach(btn => {
    btn.addEventListener('click', () => handleCopyOffer(btn.getAttribute('data-pair-copy-offer')));
  });
  box.querySelectorAll('[data-pair-scan]').forEach(btn => {
    btn.addEventListener('click', () => handleScanAnswer(btn.getAttribute('data-pair-scan')));
  });
  box.querySelectorAll('[data-pair-scan-stop]').forEach(btn => {
    btn.addEventListener('click', () => stopScan());
  });
}

function renderPairingStatus(slot) {
  const el = document.getElementById(`pair-status-${slot}`);
  if (!el) return;
  const peer = state.peers.get(slot);
  const p = state.players.get(slot);
  if (p?.connected) {
    const route = p.route ? ' - ' + (ROUTE_LABEL[p.route] || p.route) : '';
    el.textContent = 'conectado' + (p.rtt != null ? ` (${p.rtt}ms)` : '') + route;
    return;
  }
  if (!peer) { el.textContent = 'sin oferta'; return; }
  el.textContent = peer.connected ? 'conectado' : 'esperando respuesta...';
}

function pairMsg(slot, msg, isErr = false) {
  const el = document.getElementById(`pair-msg-${slot}`);
  if (!el) return;
  el.textContent = msg;
  el.style.color = isErr ? '#ff9f9f' : '#9fb0cc';
}

async function handleGenerateOffer(slot) {
  try {
    pairMsg(slot, 'Generando oferta...');
    // mark slot as remote placeholder (takes over from local)
    const existing = state.players.get(slot);
    if (existing && existing.source === 'local') {
      // keep local until connected? better reserve slot as remote
    }
    ensureRemotePlayer(slot, null);
    renderLobby();

    const { payload, link } = await createOfferForSlot(slot);
    const wrap = document.getElementById(`pair-offer-wrap-${slot}`);
    const canvas = document.getElementById(`pair-qr-${slot}`);
    const linkEl = document.getElementById(`pair-link-${slot}`);
    const textEl = document.getElementById(`pair-offer-text-${slot}`);
    if (wrap) wrap.style.display = 'block';
    if (textEl) textEl.value = payload;
    if (linkEl) { linkEl.href = link; linkEl.textContent = link.length > 80 ? link.slice(0, 80) + '...' : link; }
    if (canvas) {
      try { await renderQrToCanvas(canvas, link, { scale: 4 }); }
      catch (e) { console.warn('QR render failed, trying payload only', e); try { await renderQrToCanvas(canvas, payload, { scale: 4 }); } catch {} }
    }
    renderPairingStatus(slot);
    pairMsg(slot, 'Oferta lista. Escanea el QR o abre el enlace en el celular, luego pega/escanea la respuesta.');
  } catch (err) {
    console.error(err);
    pairMsg(slot, 'Error al generar oferta: ' + (err?.message || err), true);
  }
}

async function handleApplyAnswer(slot) {
  const ta = document.getElementById(`pair-answer-${slot}`);
  const text = (ta?.value || '').trim();
  if (!text) { pairMsg(slot, 'Pega la respuesta del mando primero.', true); return; }
  try {
    pairMsg(slot, 'Aplicando respuesta...');
    await applyAnswerForSlot(slot, text);
    pairMsg(slot, 'Respuesta aplicada. Esperando conexion...');
    renderPairingStatus(slot);
  } catch (err) {
    console.error(err);
    pairMsg(slot, 'Error: ' + (err?.message || err), true);
  }
}

async function handleCopyOffer(slot) {
  const text = (document.getElementById(`pair-offer-text-${slot}`)?.value || '').trim();
  if (!text) { pairMsg(slot, 'No hay oferta generada.', true); return; }
  try { await navigator.clipboard.writeText(text); pairMsg(slot, 'Oferta copiada.'); }
  catch { pairMsg(slot, 'No se pudo copiar. Copiala manualmente.', true); }
}

async function handleScanAnswer(slot) {
  try {
    stopScan();
    const wrap = document.getElementById(`pair-scan-wrap-${slot}`);
    const video = document.getElementById(`pair-video-${slot}`);
    if (!wrap || !video) return;
    wrap.style.display = 'block';
    pairMsg(slot, 'Abriendo camara...');
    const stream = await startCamera(video);
    const abort = new AbortController();
    state.scan = { slot, stream, abort };
    pairMsg(slot, 'Escaneando QR de respuesta...');
    const value = await scanQrFromVideo(video, { signal: abort.signal });
    if (!value) { pairMsg(slot, 'Escaneo detenido.'); return; }
    const ta = document.getElementById(`pair-answer-${slot}`);
    if (ta) ta.value = value.trim();
    pairMsg(slot, 'Respuesta escaneada. Aplicando...');
    stopScan();
    await handleApplyAnswer(slot);
  } catch (err) {
    console.error(err);
    pairMsg(slot, 'No se pudo escanear: ' + (err?.message || err), true);
    stopScan();
  }
}

function stopScan() {
  if (state.scan?.abort) try { state.scan.abort.abort(); } catch {}
  if (state.scan?.stream) stopCamera(state.scan.stream);
  const slot = state.scan?.slot;
  state.scan = { slot: null, stream: null, abort: null };
  if (slot) {
    const wrap = document.getElementById(`pair-scan-wrap-${slot}`);
    if (wrap) wrap.style.display = 'none';
  }
}

function addNextController() {
  const free = SLOTS.find((slot) => !state.players.get(slot)?.connected);
  if (free) { handleGenerateOffer(free); return; }
  const local = SLOTS.find((slot) => state.players.get(slot)?.source === 'local');
  if (local) { handleGenerateOffer(local); return; }
  setStatus('Los 4 slots ya tienen mando remoto.', true);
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
    turnFields.style.display = mode.value === 'turn' ? 'block' : 'none';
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
    iceStatus('Guardado. Regenera la oferta de cada mando para aplicar el cambio.', false);
  });

  function iceStatus(msg, isError) {
    const el = $('#ice-status');
    if (!el) return;
    el.textContent = msg;
    el.style.color = isError ? '#ff9f9f' : '#9fb0cc';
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
