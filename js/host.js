import { createLoop, sanitizeInput } from './core.js';
import { HostRoom, makeRoomCode, formatRoomCode } from './net/room.js';
import { renderQrToCanvas } from './net/qr.js';
import { GAME_LIST, GAME_CATEGORIES, categoryOf, imageOf, getGameMeta, loadGameModule } from './registry.js';
import { loadIceConfig, saveIceConfig, buildIceServers, validateIceConfig } from './net/ice-config.js';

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
  // slot -> info del jugador (local o remoto)
  players: new Map(),
  // ultimo input por slot
  inputs: new Map(),
  // teclado local
  keys: new Set(),
  justPressed: new Set(),
  // slot -> Link de cada mando conectado
  links: new Map(),
  // pid del mando -> slot, se conserva mientras dure la sala para que reconecte en su lugar
  slotByPid: new Map(),
  roomCode: null,
  roomStatus: '',
  lastStateAt: 0,
  lastRouteAt: 0,
  lastPingAt: 0,
};

// Hook de solo lectura para pruebas E2E (activo solo con ?debug=1).
if (params.has('debug')) window.__airgameHost = state;

let loop = null;
let selectToken = 0; // evita que una descarga vieja pise la elección nueva
let navPrev = {}; // estado anterior de la navegación para detectar pulsaciones nuevas
let menuFocus = 0; // opción resaltada en el menú in-game
let menuPausedGame = false; // true si el menú pausó la partida (y debe reanudarla al cerrar)
const menuHeld = new Set(); // botones Menú que siguen apretados (evita abrir/cerrar en bucle)
const NAV_KEYS = ['up', 'down', 'left', 'right', 'actionA', 'actionB', 'start']; // botones de navegación

const room = new HostRoom({
  onClosed: (pid) => onControllerClosed(pid),
  onMessage: (pid, msg, link) => onControllerMessage(pid, msg, link),
});

init();

function init() {
  bindUI();
  renderCatalog();
  setMode('browse');
  bindKeyboard();
  navLoop();
  selectGame(state.gameId);
  renderLobby();
  renderRoomCard();
  bindIcePanel();
  renderGame();
  openRoom();
  // Vigila a los mandos tambien en la lobby (durante la partida lo hace el bucle).
  setInterval(maybePingControllers, 1000);
}

function bindUI() {
  const select = $('#game-select');
  if (select) {
    select.innerHTML = '';
    for (const def of GAME_LIST) {
      const opt = document.createElement('option');
      opt.value = def.id;
      opt.textContent = `${def.name} (${def.minPlayers === def.maxPlayers ? def.minPlayers : `${def.minPlayers}-${def.maxPlayers}`})`;
      select.appendChild(opt);
    }
  }
  select.value = state.gameId;
  select.addEventListener('change', (e) => {
    state.gameId = e.target.value;
    selectGame(state.gameId);
    renderLobby();
    renderGame();
  });
  $('#btn-pause').addEventListener('click', () => togglePause());
  $('#btn-hero-play').addEventListener('click', () => playSelected());
  $('#btn-menu').addEventListener('click', () => openGameMenu());
  $('#game-menu').addEventListener('click', (e) => {
    const item = e.target.closest('[data-menu]');
    if (item) runMenuAction(item.dataset.menu);
    else if (e.target.id === 'game-menu') closeGameMenu(); // clic en el fondo
  });
  // Con la barra oculta durante la partida, Escape abre el menú desde el teclado del host.
  window.addEventListener('keydown', (e) => {
    if (e.code !== 'Escape' || e.repeat || shouldIgnoreKey(e)) return;
    if ($('#host-app')?.dataset.mode !== 'play') return;
    e.preventDefault();
    if (isGameMenuOpen()) closeGameMenu();
    else openGameMenu();
  });
  document.addEventListener('fullscreenchange', updateHostFullscreenButton);

  // Delegación: #pairing y #slots-grid se reescriben con innerHTML, el contenedor no.
  $('#pairing').addEventListener('click', (e) => {
    if (e.target.closest('#btn-local-add')) { toggleLocalMenu(); return; }
    const item = e.target.closest('[data-add]');
    if (!item || item.disabled || !canChangeLocalPlayers()) return;
    const ok = item.dataset.add === 'keyboard'
      ? addLocalPlayer('keyboard')
      : addLocalPlayer('pad', Number(item.dataset.pad));
    closeLocalMenu();
    if (!ok) { setStatus('No hay lugar libre para otro jugador.', true); return; }
    renderLobby();
  });
  $('#slots-grid').addEventListener('click', (e) => {
    const btn = e.target.closest('[data-remove-slot]');
    if (!btn || !canChangeLocalPlayers()) return;
    removeLocalPlayer(btn.dataset.removeSlot);
    renderLobby();
  });
  // El navegador avisa cuando se enchufa o saca un mando; refrescamos la lista de jugadores.
  window.addEventListener('gamepadconnected', () => renderSlots());
  window.addEventListener('gamepaddisconnected', () => renderSlots());
}

// Cambia el juego seleccionado. El código del juego se descarga recién acá (carga bajo demanda).
async function selectGame(id) {
  const token = ++selectToken;
  if (loop) { loop.stop(); loop = null; }
  state.running = false;
  state.paused = false;
  state.game = null;
  $('#btn-pause').textContent = 'Pausa';
  const def = await loadGameModule(id);
  if (token !== selectToken) return; // el usuario ya eligió otro juego mientras se descargaba
  def.activeSlots = null;
  def.state = def.create();
  state.game = def;
  state.tick = 0;
  renderGame();
}

/* ---------------- Jugadores locales: teclado o joystick en esta PC ---------------- */

// El teclado tiene teclas fijas solo para P1 y P2.
const KEYBOARD_SLOTS = ['P1', 'P2'];
const PAD_DEADZONE = 0.35;

function freeSlot(candidates = SLOTS) {
  return candidates.find((s) => !state.players.has(s)) || null;
}

function localPlayers() {
  return SLOTS.map((s) => state.players.get(s)).filter((p) => p && p.source === 'local');
}

function padsInUse() {
  return new Set(localPlayers().filter((p) => p.device === 'pad').map((p) => p.padIndex));
}

function connectedPads() {
  const pads = navigator.getGamepads ? navigator.getGamepads() : [];
  return Array.from(pads).filter((p) => p && p.connected);
}

function addLocalPlayer(device, padIndex = null) {
  const slot = freeSlot(device === 'keyboard' ? KEYBOARD_SLOTS : SLOTS);
  if (!slot) return false;
  state.players.set(slot, {
    slot,
    playerId: `local-${slot}`,
    name: device === 'keyboard' ? `Teclado ${slot}` : `Joystick ${slot}`,
    connected: true,
    source: 'local',
    device,
    padIndex,
    rtt: null,
  });
  state.inputs.set(slot, emptyInput());
  return true;
}

function removeLocalPlayer(slot) {
  const p = state.players.get(slot);
  if (!p || p.source !== 'local') return;
  state.players.delete(slot);
  state.inputs.delete(slot);
}

function updateKeyboardHint() {
  const hint = $('#keyboard-hint');
  if (hint) hint.hidden = !localPlayers().some((p) => p.device === 'keyboard');
}

// Los jugadores se cambian en la lobby; sumar uno a mitad de partida no lo conoce el juego.
function canChangeLocalPlayers() {
  if (state.running) {
    setStatus('Los jugadores se cambian en la lobby, no durante la partida.', true);
    return false;
  }
  return true;
}

function localMenuHtml() {
  if (!freeSlot()) return '<p class="menu-note">Ya hay 4 jugadores.</p>';
  const kbFree = !!freeSlot(KEYBOARD_SLOTS);
  const used = padsInUse();
  const pads = connectedPads().filter((p) => !used.has(p.index));
  const padItems = pads.length
    ? pads.map((p) => `<button type="button" class="menu-item" data-add="pad" data-pad="${p.index}">Joystick: ${esc(p.id.slice(0, 40))}</button>`).join('')
    : '<p class="menu-note">No hay joystick nuevo. Apretá un botón del mando para que el navegador lo detecte.</p>';
  return `
    <button type="button" class="menu-item" data-add="keyboard" ${kbFree ? '' : 'disabled'}>Teclado (P1 o P2)</button>
    ${padItems}`;
}

function toggleLocalMenu() {
  const menu = $('#local-menu');
  if (!menu) return;
  menu.hidden = !menu.hidden;
  if (!menu.hidden) menu.innerHTML = localMenuHtml();
  $('#btn-local-add')?.setAttribute('aria-expanded', String(!menu.hidden));
}

function closeLocalMenu() {
  const menu = $('#local-menu');
  if (menu) menu.hidden = true;
  $('#btn-local-add')?.setAttribute('aria-expanded', 'false');
}

// Lee un joystick (Gamepad API) con el mismo formato que el teclado.
function readPadForSlot(index) {
  const inp = emptyInput();
  const pad = navigator.getGamepads ? navigator.getGamepads()[index] : null;
  if (!pad || !pad.connected) return inp;
  const b = (i) => !!(pad.buttons[i] && pad.buttons[i].pressed);
  const x = pad.axes[0] || 0;
  const y = pad.axes[1] || 0;
  inp.axisX = Math.abs(x) < PAD_DEADZONE ? 0 : x;
  inp.axisY = Math.abs(y) < PAD_DEADZONE ? 0 : y;
  inp.left = b(14) || inp.axisX < 0;
  inp.right = b(15) || inp.axisX > 0;
  inp.up = b(12) || inp.axisY < 0;
  inp.down = b(13) || inp.axisY > 0;
  inp.actionA = b(0);
  inp.actionB = b(1);
  inp.start = b(9);
  return inp;
}

function slotIndex(slot) { return SLOTS.indexOf(slot); }

async function startGame() {
  const meta = getGameMeta(state.gameId);
  const min = meta.minPlayers || 1;
  const connected = connectedSlots();
  if (connected.length < min) {
    setStatus(`Faltan jugadores: ${meta.name} necesita al menos ${min}. Escaneá el QR con otro celular o sumá un mando local.`, true);
    return false;
  }

  setStatus(`Cargando ${meta.name}...`);
  const def = await loadGameModule(state.gameId);
  if (state.gameId !== def.id) return false; // cambió de juego mientras se descargaba

  state.game = def;
  def.activeSlots = connected;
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
  return true;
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

  // Entradas por slot: teclado para locales, ultimo input recibido para remotos
  const inputsBySlot = {};
  for (const slot of SLOTS) {
    const p = state.players.get(slot);
    if (!p || !p.connected) continue;
    if (p.source === 'local') {
      inputsBySlot[slot] = p.device === 'pad' ? readPadForSlot(p.padIndex) : readKeyboardForSlot(slot);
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
  maybePingControllers();

  if (state.game.state?.mode === 'over' && state.game.state?.message) {
    setStatus(state.game.state.message);
  }
}

function handleEvent(evt) {
  if (evt?.t === 'win') {
    setStatus(evt.winner ? `Gana ${evt.winner}` : 'Empate');
  }
}

/* ---------------- Sala y mandos (PeerJS) ---------------- */

function roomLink(code) {
  const url = new URL('controller.html', location.href);
  url.hash = 'r=' + code;
  return url.toString();
}

async function openRoom(code = state.roomCode) {
  // Al abrir (o reabrir) la sala, los mandos anteriores quedan desconectados.
  dropRemotePlayers();
  setRoomStatus('Creando sala...');
  try {
    const cfg = loadIceConfig();
    const opened = await room.open({ code: code || makeRoomCode(), iceServers: buildIceServers(cfg) });
    state.roomCode = opened;
    setRoomStatus('');
    renderRoomCard();
    } catch (err) {
    console.error(err);
    setRoomStatus('No se pudo abrir la sala: ' + (err?.message || err?.type || err), true);
  }
}

function dropRemotePlayers() {
  room.dropLinks();
  for (const slot of SLOTS) {
    const p = state.players.get(slot);
    if (p && p.source === 'remote') p.connected = false;
  }
  state.links.clear();
  state.inputs.forEach((_, slot) => {
    const p = state.players.get(slot);
    if (p && p.source === 'remote') state.inputs.delete(slot);
  });
  renderLobby();
}

function onControllerMessage(pid, msg, link) {
  if (msg.t === 'hello') {
    assignSlot(pid, msg.name, link);
    return;
  }
  if (msg.t === 'bye') {
    link.close(false);
    onControllerClosed(pid);
    return;
  }
  if (msg.t === 'input') {
    const slot = state.slotByPid.get(pid);
    if (slot && state.links.get(slot) === link) submitInput(slot, msg);
  }
}

function assignSlot(pid, rawName, link) {
  let slot = state.slotByPid.get(pid);
  if (!slot) {
    slot = SLOTS.find((s) => !state.players.get(s)?.connected) || null;
  }
  if (!slot) {
    link.send({ t: 'full' });
    return;
  }
  state.slotByPid.set(pid, slot);
  state.links.set(slot, link);
  const name = String(rawName || '').trim().slice(0, 14) || `Mando ${slot}`;
  state.players.set(slot, {
    slot,
    playerId: pid,
    name,
    connected: true,
    source: 'remote',
    rtt: null,
    route: null,
    lastSeq: 0,
  });
  state.inputs.delete(slot);
  link.send({ t: 'slot', slot });
  sendStateToPeer(slot);
  renderLobby();
  if (!state.running) setStatus(`${slot} conectado: ${name}.`);
}

function onControllerClosed(pid) {
  const slot = state.slotByPid.get(pid);
  if (!slot) return;
  const p = state.players.get(slot);
  if (p && p.source === 'remote') {
    p.connected = false;
    p.rtt = null;
    p.route = null;
  }
  state.links.delete(slot);
  state.inputs.delete(slot);
  renderLobby();
  if (state.running) setStatus(`${p?.name || slot} se desconectó.`, true);
  else setStatus(`${slot} desconectado. Puede volver a escanear el QR.`);
}

function sendStateToPeer(slot) {
  const link = state.links.get(slot);
  if (!link || !link.connected || !state.game) return;
  const snap = {
    t: 'state',
    tick: state.tick,
    v: {
      game: state.game.id,
      logical: { w: state.game.width || 960, h: state.game.height || 540 },
      slots: slotsByPlayerId(),
      ...(state.game.state || {}),
    },
  };
  link.sendSnapshot(snap);
}

function broadcastState() {
  // 30 Hz como maximo; el control de saturacion vive en Link.sendSnapshot.
  const t = performance.now();
  if (t - state.lastStateAt < 33) return;
  state.lastStateAt = t;
  for (const slot of state.links.keys()) sendStateToPeer(slot);
}

function slotsByPlayerId() {
  const out = {};
  for (const [slot, p] of state.players) {
    if (p && p.playerId) out[p.playerId] = slot;
  }
  return out;
}

function maybePingControllers() {
  const t = Date.now();
  if (t - state.lastPingAt >= 1500) {
    state.lastPingAt = t;
    for (const [slot, link] of [...state.links]) {
      if (!link.connected) continue;
      // Sin mensajes durante 8 s: el celular se fue sin avisar (pantalla apagada, Wi-Fi caida).
      if (link.isStale(8000)) { link.close(false); onControllerClosed(link.pid); continue; }
      link.ping();
      const p = state.players.get(slot);
      if (p) { p.rtt = link.rtt; p.route = link.route; }
    }
    renderSlots();
  }
  if (t - state.lastRouteAt >= 3000) {
    state.lastRouteAt = t;
    for (const link of state.links.values()) {
      if (link.connected) link.refreshRoute();
    }
  }
}

/* ---------------- Tarjeta de la sala (QR + codigo) ---------------- */

function renderRoomCard() {
  const box = $('#pairing');
  if (!box) return;
  const code = state.roomCode;
  box.innerHTML = `
    <div class="pair-card">
      <div class="pair-head">
        <b class="room-code">${code ? esc(formatRoomCode(code)) : '···-···'}</b>
        <span class="pair-state" id="room-status">${esc(state.roomStatus || '')}</span>
      </div>
      <div class="qr-shell"><canvas id="room-qr" class="pair-qr"></canvas></div>
      <div class="pair-actions">
        <div class="local-add">
          <button type="button" class="ghost small" id="btn-local-add" aria-expanded="false" aria-controls="local-menu">Mando local</button>
          <div class="local-menu" id="local-menu" hidden></div>
        </div>
      </div>
      <p class="pair-msg" id="room-msg"></p>
    </div>`;
  drawRoomQr();
}

async function drawRoomQr() {
  if (!state.roomCode) return;
  const link = roomLink(state.roomCode);
  const anchor = document.getElementById('room-link');
  if (anchor) { anchor.href = link; anchor.textContent = 'abrir'; }
  const canvas = document.getElementById('room-qr');
  if (canvas) {
    try { await renderQrToCanvas(canvas, link, { scale: 6 }); }
    catch (err) { console.warn('No se pudo dibujar el QR', err); }
  }
}

function setRoomStatus(msg, isError = false) {
  state.roomStatus = msg;
  const el = document.getElementById('room-status');
  if (el) {
    el.textContent = msg;
    el.style.color = isError ? '#ff8a95' : '';
  }
}

/* ---------------- Render del juego ---------------- */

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

  // letterbox a tamaño logico
  const scale = Math.min(cssW / logicalW, cssH / logicalH);
  const ox = (cssW - logicalW * scale) / 2;
  const oy = (cssH - logicalH * scale) / 2;
  ctx.save();
  ctx.translate(ox, oy);
  ctx.scale(scale, scale);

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

  // barras del letterbox
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.fillStyle = '#06050c';
  if (ox > 0) { ctx.fillRect(0, 0, ox, cssH); ctx.fillRect(cssW - ox, 0, ox, cssH); }
  if (oy > 0) { ctx.fillRect(0, 0, cssW, oy); ctx.fillRect(0, cssH - oy, cssW, oy); }
}

/* ---------------- Teclado ---------------- */

function bindKeyboard() {
  window.addEventListener('keydown', (e) => {
    if (shouldIgnoreKey(e)) return;
    if (!e.repeat) state.justPressed.add(e.code);
    state.keys.add(e.code);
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
  return inp;
}

function emptyInput() {
  return { up:false, down:false, left:false, right:false, axisX:0, axisY:0, actionA:false, actionB:false, start:false, seq:0, at:0 };
}

// Guarda el ultimo input de cada mando, descartando los que llegan fuera de orden.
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

/* ---------------- Catálogo de juegos (estilo streaming) ---------------- */

function renderCatalog() {
  const box = $('#catalog');
  if (!box) return;
  box.innerHTML = GAME_CATEGORIES.map((cat) => {
    const games = GAME_LIST.filter((g) => categoryOf(g.id) === cat.id);
    if (!games.length) return '';
    const cards = games.map((g) => `
      <button type="button" class="game-card" data-id="${esc(g.id)}" aria-label="${esc(g.name)}">
        <img src="${esc(imageOf(g.id))}" alt="" loading="lazy">
        <span class="game-card-meta"><b>${esc(g.name)}</b><span>${esc(playersLabel(g))}</span></span>
      </button>`).join('');
    return `<div class="catalog-row"><h3>${esc(cat.name)}</h3><div class="catalog-track">${cards}</div></div>`;
  }).join('');
  box.querySelectorAll('.game-card').forEach((btn) => {
    btn.addEventListener('click', () => chooseGame(btn.dataset.id));
  });
  markCatalogSelection();
}

function playersLabel(g) {
  return g.minPlayers === g.maxPlayers ? `${g.minPlayers} jugadores` : `${g.minPlayers}-${g.maxPlayers} jugadores`;
}

function chooseGame(id) {
  if (id === state.gameId && state.game) return;
  state.gameId = id;
  selectGame(id);
  renderLobby();
}

function markCatalogSelection() {
  document.querySelectorAll('.game-card').forEach((btn) => {
    const on = btn.dataset.id === state.gameId;
    btn.classList.toggle('selected', on);
    btn.setAttribute('aria-pressed', on ? 'true' : 'false');
  });
}

/* ---------------- Modos: explorar / jugar ---------------- */

// "browse": banner + catálogo. "play": el escenario ocupa todo y la barra muestra acciones de partida.
function setMode(mode) {
  const app = $('#host-app');
  if (app) app.dataset.mode = mode;
  const inPlay = mode === 'play';
  for (const sel of ['#btn-pause', '#btn-menu']) {
    const el = $(sel);
    if (el) el.hidden = !inPlay;
  }
  closeGameMenu();
  updateHostFullscreenButton();
}

async function playSelected() {
  const ok = await startGame();
  if (ok) setMode('play');
}

function exitToCatalog() {
  if (loop) { loop.stop(); loop = null; }
  state.running = false;
  state.paused = false;
  state.justPressed.clear();
  selectGame(state.gameId); // vuelve a la vista previa del juego, sin partida
  setMode('browse');
  renderLobby();
  setStatus('Elegí otro juego o volvé a jugar.');
}

/* ---------------- Menú in-game (formulario) ----------------
   Se abre con el botón Menú de la barra o con el botón MENÚ del mando de celular. */

function isGameMenuOpen() {
  const menu = $('#game-menu');
  return !!menu && !menu.hidden;
}

function menuItems() {
  return Array.from(document.querySelectorAll('#game-menu [data-menu]'));
}

function paintMenuFocus() {
  menuItems().forEach((el, i) => el.classList.toggle('focus', i === menuFocus));
}

function moveMenuFocus(delta) {
  const n = menuItems().length;
  if (!n) return;
  menuFocus = (menuFocus + delta + n) % n;
  paintMenuFocus();
}

function openGameMenu() {
  const menu = $('#game-menu');
  if (!menu || !menu.hidden) return;
  if (state.running && !state.paused) { state.paused = true; menuPausedGame = true; }
  menu.hidden = false;
  $('#btn-menu')?.setAttribute('aria-expanded', 'true');
  $('#btn-pause').textContent = state.paused ? 'Reanudar' : 'Pausa';
  menuFocus = 0;
  paintMenuFocus();
}

function closeGameMenu() {
  const menu = $('#game-menu');
  if (!menu || menu.hidden) return;
  menu.hidden = true;
  $('#btn-menu')?.setAttribute('aria-expanded', 'false');
  if (menuPausedGame) {
    menuPausedGame = false;
    if (state.running) state.paused = false;
  }
  $('#btn-pause').textContent = state.paused ? 'Reanudar' : 'Pausa';
}

function runMenuAction(action) {
  if (action === 'resume') return closeGameMenu();
  if (action === 'catalog') { closeGameMenu(); return exitToCatalog(); }
  if (action === 'restart') { closeGameMenu(); return startGame(); }
  if (action === 'fullscreen') { closeGameMenu(); return toggleHostFullscreen(); }
}

// Botón Menú del mando de celular (campo menu) o botón 8 de un joystick (Back/Select).
function checkControllerMenu() {
  const pressed = new Set();
  for (const slot of SLOTS) {
    const p = state.players.get(slot);
    if (p && p.connected && p.source === 'remote' && state.inputs.get(slot)?.menu) pressed.add('slot:' + slot);
  }
  for (const pad of connectedPads()) {
    if (pad.buttons[8]?.pressed) pressed.add('pad:' + pad.index);
  }
  const newPress = [...pressed].some((k) => !menuHeld.has(k));
  menuHeld.clear();
  for (const k of pressed) menuHeld.add(k);
  if (!newPress) return;
  if (isGameMenuOpen()) closeGameMenu();
  else if ($('#host-app')?.dataset.mode === 'play') openGameMenu();
}

function toggleHostFullscreen() {
  if (document.fullscreenElement) document.exitFullscreen?.().catch(() => {});
  else document.documentElement.requestFullscreen?.().catch(() => {});
}

function updateHostFullscreenButton() {
  const btn = $('#menu-fullscreen');
  if (!btn) return;
  btn.hidden = !document.fullscreenEnabled;
  btn.textContent = document.fullscreenElement ? 'Salir de pantalla completa' : 'Pantalla completa';
}

/* ---------------- Navegación del catálogo con P1 (teclado o joystick) ----------------
   Flechas / stick mueven entre juegos; A o Enter / Start juega el elegido. */

// Entrada para navegar: teclado P1, joysticks conectados y mandos de celular.
function readNavInput() {
  const kb = readKeyboardForSlot('P1');
  const merged = {};
  for (const k of NAV_KEYS) merged[k] = !!kb[k];
  const sources = connectedPads().map((pad) => readPadForSlot(pad.index));
  for (const slot of SLOTS) {
    const p = state.players.get(slot);
    if (p && p.connected && p.source === 'remote' && state.inputs.get(slot)) sources.push(state.inputs.get(slot));
  }
  for (const src of sources) for (const k of NAV_KEYS) merged[k] = merged[k] || !!src[k];
  return merged;
}

function cardCenter(el) {
  const r = el.getBoundingClientRect();
  return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
}

// Elige la tarjeta más cercana en la dirección pedida (dx, dy de -1 a 1).
function moveCatalogFocus(dx, dy) {
  const cards = Array.from(document.querySelectorAll('.game-card'));
  const cur = cards.find((c) => c.dataset.id === state.gameId) || cards[0];
  if (!cur) return;
  const c0 = cardCenter(cur);
  let best = null;
  let bestScore = Infinity;
  for (const card of cards) {
    if (card === cur) continue;
    const c = cardCenter(card);
    const vx = c.x - c0.x;
    const vy = c.y - c0.y;
    const along = vx * dx + vy * dy;
    if (along <= 0) continue;
    const across = Math.abs(vx * dy) + Math.abs(vy * dx);
    const score = along + across * 2;
    if (score < bestScore) { bestScore = score; best = card; }
  }
  if (!best) return;
  chooseGame(best.dataset.id);
  best.scrollIntoView({ block: 'nearest', inline: 'nearest' });
}

function navTick() {
  const inp = readNavInput();
  const prev = navPrev;
  navPrev = { ...inp };
  state.justPressed.clear();
  const rise = (k) => inp[k] && !prev[k]; // solo el momento en que se aprieta

  // Con el menú abierto, la navegación recorre sus opciones.
  if (isGameMenuOpen()) {
    if (rise('up')) moveMenuFocus(-1);
    else if (rise('down')) moveMenuFocus(1);
    if (rise('actionA') || rise('start')) menuItems()[menuFocus]?.click();
    else if (rise('actionB')) closeGameMenu();
    return;
  }

  if ($('#host-app')?.dataset.mode !== 'browse') return;
  if (rise('left')) moveCatalogFocus(-1, 0);
  else if (rise('right')) moveCatalogFocus(1, 0);
  else if (rise('up')) moveCatalogFocus(0, -1);
  else if (rise('down')) moveCatalogFocus(0, 1);
  if (rise('actionA') || rise('start')) playSelected();
}

function navLoop() {
  navTick();
  checkControllerMenu();
  requestAnimationFrame(navLoop);
}

/* ---------------- Botón Jugar y estado de listo ---------------- */

function renderPlayButton() {
  const meta = getGameMeta(state.gameId);

  const have = connectedSlots().length;
  const missing = meta.minPlayers - have;
  const ready = missing <= 0;
  const readyEl = $('#hero-ready');
  if (readyEl) {
    readyEl.textContent = ready
      ? `Listo: ${have} conectado${have === 1 ? '' : 's'}`
      : `Faltan ${missing} jugador${missing === 1 ? '' : 'es'}: escaneá el QR`;
    readyEl.className = 'hero-chip ' + (ready ? 'ok' : 'warn');
  }
  const play = $('#btn-hero-play');
  if (play) play.disabled = !ready;
}

/* ---------------- UI del lobby ---------------- */

function renderLobby() {
  $('#game-select').value = state.gameId;
  markCatalogSelection();
  renderPlayButton();
  renderSlots();
}

function slotSummary(p) {
  if (!p?.connected) return '—';
  if (p.source === 'local') {
    if (p.device === 'keyboard') return 'teclado';
    return navigator.getGamepads?.()[p.padIndex]?.connected ? 'joystick' : 'joystick desconectado';
  }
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
    const name = ok ? esc(p.name) : 'libre';
    const detail = ok ? slotSummary(p) : 'esperando mando';
    return `
      <div class="slot ${ok ? 'ok' : ''}" style="--slot:${SLOT_COLORS[slot]}">
        <span class="slot-name">${slot}</span>
        <span class="slot-name2">${name}</span>
        <span class="slot-state">${detail}</span>
        ${p && p.source === 'local' ? `<button type="button" class="slot-remove" data-remove-slot="${slot}" title="Quitar jugador" aria-label="Quitar ${slot}">×</button>` : ''}
      </div>`;
  }).join('');
  updateKeyboardHint();
}

/* ---------------- Opciones de red ---------------- */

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
    saveIceConfig(next);
    iceStatus('Guardado. La sala se reabre con la nueva conexión; los mandos deben reconectar.', false);
    openRoom(state.roomCode);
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
