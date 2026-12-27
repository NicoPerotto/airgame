import { joinRoom, normalizeRoomCode, isValidRoomCode, formatRoomCode } from './net/room.js';
import { InputLayer } from './input.js';
import { loadIceConfig, saveIceConfig, buildIceServers, validateIceConfig } from './net/ice-config.js';
import { getGame } from './registry.js';

const $ = (s) => document.querySelector(s);

const params = new URLSearchParams(location.search);
const hash = new URLSearchParams(location.hash.replace(/^#/, ''));
const pid = getOrCreatePlayerId();
const roomCode = normalizeRoomCode(hash.get('r') || params.get('r') || '');

const state = {
  pid,
  name: '',
  slot: null,
  connected: false,
  route: null,
  logical: { w: 960, h: 540 },
  gameId: 'pong',
  lastState: null,
  session: null,   // { link, close } devuelto por joinRoom
  seq: 0,
  input: null,
  failTimer: null,
  ice: loadIceConfig(),
};

const canvas = $('#game-canvas');
const ctx = canvas.getContext('2d');
const appEl = $('#app');
const pairPanel = $('#pair-panel');
const playArea = $('#play-area');
const optionsDialog = $('#options-dialog');

init();

function getOrCreatePlayerId() {
  try {
    const existing = localStorage.getItem('airgame_player_id');
    if (existing) return existing;
  } catch {}
  const id = 'p_' + Math.random().toString(36).slice(2, 10);
  try { localStorage.setItem('airgame_player_id', id); } catch {}
  return id;
}

function cleanName(raw) {
  return String(raw || '').trim().slice(0, 14);
}

function init() {
  // Entradas: el mando envia su estado completo a 60 Hz (ver InputLayer).
  state.input = new InputLayer({ mode: 'controller', playerId: pid, rateHz: 60, enableMotion: false });
  state.input.on((snap) => {
    const link = state.session?.link;
    if (!state.connected || !link) return;
    link.send({ t: 'input', playerId: pid, name: state.name, seq: ++state.seq, at: Date.now(), ...snap });
  });
  state.input.startSampling(() => {});
  const joy = $('#joystick');
  if (joy) state.input.createJoystick(joy, { deadzone: 0.18 });

  // Aviso de despedida al cerrar o recargar: el host libera el slot sin esperar al timeout de WebRTC.
  window.addEventListener('pagehide', () => {
    state.session?.link.send({ t: 'bye' });
  });
  $('#btn-options')?.addEventListener('click', () => openOptionsDialog());
  $('#btn-close-options')?.addEventListener('click', closeOptionsDialog);
  optionsDialog?.addEventListener('click', (e) => {
    if (e.target === optionsDialog) closeOptionsDialog();
  });
  $('#btn-save-ice')?.addEventListener('click', saveIceAndReconnect);
  $('#btn-reconnect')?.addEventListener('click', () => { if (roomCode && state.name) connect(); });
  $('#name-form')?.addEventListener('submit', (e) => {
    e.preventDefault();
    const name = cleanName($('#name-input')?.value);
    if (!name) { setPairStatus('Escribí un nombre para entrar.', true); return; }
    try { localStorage.setItem('airgame_name', name); } catch {}
    state.name = name;
    $('#player-name').textContent = name;
    $('#name-form').hidden = true;
    connect();
  });
  bindIcePanel();

  // Ping periodico y RTT visible en el HUD.
  setInterval(() => {
    const link = state.session?.link;
    if (!state.connected || !link) return;
    link.ping();
    if (link.rtt != null) $('#rtt').textContent = link.rtt + ' ms';
  }, 1500);

  if (!roomCode) {
    setPairStatus('Falta el código de la sala. Escaneá el QR de la pantalla o abrí el enlace del host.', true);
    return;
  }

  const savedName = cleanName(params.get('name') || localStorage.getItem('airgame_name') || '');
  if (savedName) {
    state.name = savedName;
    $('#player-name').textContent = savedName;
    connect();
  } else {
    showNameForm();
  }
}

function showNameForm() {
  const form = $('#name-form');
  if (form) form.hidden = false;
  setPairStatus('Escribí tu nombre para entrar a la partida.');
  requestAnimationFrame(() => $('#name-input')?.focus());
}

function connect() {
  disconnect();
  state.ice = loadIceConfig();
  state.connected = false;
  $('#player-name').textContent = state.name;
  setStatus('Conectando con la pantalla...');
  setPairStatus(`Entrando a la sala ${formatRoomCode(roomCode)}...`);
  showReconnect(false);
  showPairScreen();

  state.session = joinRoom({
    code: roomCode,
    pid,
    name: state.name,
    iceServers: buildIceServers(state.ice),
    onOpen: onLinkOpen,
    onClose: onLinkClosed,
    onMessage: onHostMessage,
    onRoute: onRouteChanged,
    onError: onJoinError,
  });

  clearTimeout(state.failTimer);
  state.failTimer = setTimeout(() => {
    if (!state.connected) connectFailed('No se pudo conectar con la pantalla. ' + tipForMode());
  }, 15000);
}

function disconnect() {
  clearTimeout(state.failTimer);
  state.failTimer = null;
  if (state.session) {
    try { state.session.close(); } catch {}
    state.session = null;
  }
}

function onLinkOpen() {
  clearTimeout(state.failTimer);
  state.connected = true;
  $('#overlay')?.classList.add('hidden');
  $('#conn-dot').className = 'dot on';
  setStatus('Conectado. Esperando tu lugar en la pantalla...');
  state.session?.link.send({ t: 'hello', pid, name: state.name });
  showPlayScreen();
}

function onLinkClosed() {
  state.connected = false;
  $('#overlay')?.classList.remove('hidden');
  $('#conn-dot').className = 'dot off';
  const msg = 'Se perdió la conexión con la pantalla.';
  setStatus(msg, true);
  setPairStatus(msg + ' Tocá Reconectar.', true);
  showReconnect(true);
  showPairScreen();
}

function connectFailed(msg) {
  disconnect();
  state.connected = false;
  $('#conn-dot').className = 'dot off';
  setStatus(msg, true);
  setPairStatus(msg, true);
  showReconnect(true);
  showPairScreen();
}

function onJoinError(err) {
  if (err?.type === 'peer-unavailable') {
    connectFailed('No hay ninguna pantalla con esta sala abierta. Revisá el código o escaneá otra vez el QR de la TV.');
  } else {
    connectFailed('Error de conexión: ' + (err?.message || err?.type || 'desconocido') + '. ' + tipForMode());
  }
}

function tipForMode() {
  const mode = loadIceConfig().mode;
  if (mode === 'lan') return 'Probá que el celular y la pantalla estén en la misma WiFi, o configurá STUN/TURN en Opciones.';
  if (mode === 'stun') return 'Probá la misma WiFi o configurá TURN en Opciones.';
  return 'Revisá URL y credenciales TURN en Opciones.';
}

function onHostMessage(msg) {
  if (!msg) return;
  if (msg.t === 'slot') {
    state.slot = msg.slot;
    $('#my-slot').textContent = msg.slot || '--';
    setStatus(`Sos ${msg.slot}. ¡A jugar!`);
    return;
  }
  if (msg.t === 'full') {
    disconnect();
    setStatus('La sala ya tiene 4 mandos.', true);
    setPairStatus('La sala ya tiene 4 mandos conectados. Esperá a que se libere un lugar.', true);
    showReconnect(false);
    showPairScreen();
    return;
  }
  if (msg.t === 'state') {
    state.lastState = msg.v;
    state.gameId = msg.v?.game || state.gameId;
    if (msg.v?.logical) state.logical = msg.v.logical;
    if (msg.v?.slots && msg.v.slots[pid]) {
      state.slot = msg.v.slots[pid];
      $('#my-slot').textContent = state.slot;
    }
    draw(msg.v);
  }
}

function onRouteChanged(link) {
  state.route = link.route;
  const names = { local: 'local', stun: 'STUN', relay: 'relevo', unknown: '?' };
  const routeEl = $('#route-label');
  if (routeEl && state.route) routeEl.textContent = 'Ruta: ' + (names[state.route] || state.route);
  if (link.rtt != null) $('#rtt').textContent = link.rtt + ' ms';
}

function showReconnect(show) {
  const btn = $('#btn-reconnect');
  const wrap = $('#pair-actions');
  if (btn) btn.hidden = !show;
  if (wrap) wrap.hidden = !show;
}

function showPairScreen() {
  if (pairPanel) pairPanel.hidden = false;
  if (playArea) playArea.hidden = true;
  appEl?.classList.remove('playing');
}

function showPlayScreen() {
  if (pairPanel) pairPanel.hidden = true;
  if (playArea) playArea.hidden = false;
  appEl?.classList.add('playing');
  if (state.lastState) requestAnimationFrame(() => draw(state.lastState));
}

function setStatus(msg, isError = false) {
  const el = $('#status');
  if (!el) return;
  el.textContent = msg;
  el.className = 'status ' + (isError ? 'err' : 'ok');
}

function setPairStatus(msg, isError = false) {
  const el = $('#pair-status');
  if (!el) return;
  el.textContent = msg;
  el.style.color = isError ? '#ff8a95' : '#b9a8ff';
}

function setDialogMsg(msg, isError = false) {
  const el = $('#dialog-msg');
  if (!el) return;
  el.textContent = msg || '';
  el.style.color = isError ? '#ff8a95' : '#b9a8ff';
}

function openOptionsDialog() {
  if (!optionsDialog) return;
  if (!optionsDialog.open) {
    if (typeof optionsDialog.showModal === 'function') optionsDialog.showModal();
    else optionsDialog.setAttribute('open', '');
  }
}

function closeOptionsDialog() {
  if (!optionsDialog?.open) return;
  if (typeof optionsDialog.close === 'function') optionsDialog.close();
  else optionsDialog.removeAttribute('open');
}

/* ---------------- Conexion (ICE) ---------------- */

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
    if (turnFields) turnFields.hidden = mode.value !== 'turn';
    stun.disabled = mode.value === 'lan';
  };
  refresh();
  mode.addEventListener('change', refresh);
}

function saveIceAndReconnect() {
  const next = {
    mode: $('#ice-mode').value,
    stunUrl: $('#ice-stun').value,
    turnUrl: $('#ice-turn-url').value,
    turnUser: $('#ice-turn-user').value,
    turnPass: $('#ice-turn-pass').value,
  };
  const err = validateIceConfig(next);
  if (err) { setDialogMsg(err, true); $('#ice-status').textContent = ''; return; }
  state.ice = saveIceConfig(next);
  $('#ice-status').textContent = '';
  setDialogMsg('Guardado. Reconectando con la nueva conexión...');
  closeOptionsDialog();
  if (roomCode && state.name) connect();
}

/* ---------------- Render (proyeccion del estado del host) ---------------- */

function draw(v) {
  if (!v) return;
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const rect = canvas.getBoundingClientRect();
  const W = Math.max(1, Math.round(rect.width));
  const H = Math.max(1, Math.round(rect.height));
  if (canvas.width !== Math.round(W * dpr) || canvas.height !== Math.round(H * dpr)) {
    canvas.width = Math.round(W * dpr);
    canvas.height = Math.round(H * dpr);
  }
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, W, H);

  const logical = v.logical || state.logical || { w: 960, h: 540 };
  const scale = Math.min(W / logical.w, H / logical.h);
  const ox = (W - logical.w * scale) / 2;
  const oy = (H - logical.h * scale) / 2;
  ctx.save();
  ctx.translate(ox, oy);
  ctx.scale(scale, scale);

  const id = v.game || state.gameId;
  // Proyeccion generica: usamos el mismo draw() del juego con coordenadas logicas.
  const def = getGame(id);
  const logicalW = logical.w, logicalH = logical.h;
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
    def.draw.call({ state: v }, ctx, R);
  } catch {
    R.clear('#0b0817');
    R.text(id, logicalW / 2, logicalH / 2, { size: 32, color: '#d6d0f0', align: 'center', weight: 900 });
  }
  ctx.restore();
}
