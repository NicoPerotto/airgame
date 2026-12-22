import { ManualControllerPeer } from './net/manual-peer.js';
import { readOfferFromLocation, decodePayload } from './net/codec.js';
import { renderQrToCanvas } from './net/qr.js';
import { InputLayer } from './input.js';
import { loadIceConfig, saveIceConfig, buildIceServers, validateIceConfig } from './net/ice-config.js';
import { getGame } from './registry.js';

const $ = (s) => document.querySelector(s);

const params = new URLSearchParams(location.search);
const playerId = getOrCreatePlayerId();
const name = (params.get('name') || 'Jugador').slice(0, 20);

const state = {
  playerId,
  name,
  slot: null,
  connected: false,
  lastRtt: null,
  lastState: null,
  route: null,
  logical: { w: 960, h: 540 },
  gameId: 'pong',
  peer: null,
  input: null,
  offerText: null,
  ice: loadIceConfig(),
};

const canvas = $('#game-canvas');
const ctx = canvas.getContext('2d');
const appEl = $('#app');
const pairPanel = $('#pair-panel');
const playArea = $('#play-area');
const optionsDialog = $('#options-dialog');
const offerDetails = $('#offer-details');
const offerInput = $('#offer-input');

init();

function getOrCreatePlayerId() {
  const fromUrl = params.get('pid');
  if (fromUrl) {
    try { localStorage.setItem('airgame_player_id', fromUrl); } catch {}
    return fromUrl;
  }
  try {
    const existing = localStorage.getItem('airgame_player_id');
    if (existing) return existing;
  } catch {}
  const id = 'p_' + Math.random().toString(36).slice(2, 10);
  try { localStorage.setItem('airgame_player_id', id); } catch {}
  return id;
}

async function init() {
  $('#player-name').textContent = name;
  setStatus('Esperando oferta del host...', false);
  showPairScreen();

  // Input
  state.input = new InputLayer({ mode: 'controller', playerId, rateHz: 60, enableMotion: false });
  state.input.on((snap) => {
    if (!state.connected || !state.peer) return;
    state.peer.sendInput(snap);
  });
  state.input.startSampling(() => {});
  const joy = $('#joystick');
  if (joy) state.input.createJoystick(joy, { deadzone: 0.18 });

  // Peer
  state.peer = new ManualControllerPeer({
    playerId,
    name,
    iceServers: buildIceServers(state.ice),
    onState: onPeerState,
    onMessage: onPeerMessage,
  });

  $('#btn-copy-answer')?.addEventListener('click', copyAnswer);
  $('#btn-options')?.addEventListener('click', () => openOptionsDialog(false));
  $('#btn-open-options')?.addEventListener('click', () => openOptionsDialog(true));
  $('#btn-close-options')?.addEventListener('click', closeOptionsDialog);
  optionsDialog?.addEventListener('click', (e) => {
    if (e.target === optionsDialog) closeOptionsDialog();
  });
  $('#btn-regen-answer')?.addEventListener('click', async () => {
    if (!state.offerText) { setDialogMsg('No hay oferta para regenerar. Pegá la oferta del host.', true); return; }
    await acceptOfferText(state.offerText);
  });
  $('#btn-accept-offer')?.addEventListener('click', async () => {
    const text = (offerInput?.value || '').trim();
    if (!text) { setDialogMsg('Pegá una oferta primero.', true); return; }
    await acceptOfferText(text);
  });
  bindIcePanel();

  // Auto-read offer from hash
  const offer = readOfferFromLocation();
  if (offer) {
    await acceptOfferText(offer);
  } else {
    setPairStatus('Abrí el enlace que te dio el host (incluye la oferta). O pegá la oferta manualmente.');
  }

  // periodic ping
  setInterval(() => { if (state.connected && state.peer) state.peer.ping(); }, 1500);
}

function openOptionsDialog(focusOffer = false) {
  if (!optionsDialog) return;
  if (!optionsDialog.open) {
    if (typeof optionsDialog.showModal === 'function') optionsDialog.showModal();
    else optionsDialog.setAttribute('open', '');
  }
  if (focusOffer && offerDetails) {
    offerDetails.open = true;
    requestAnimationFrame(() => offerInput?.focus());
  }
}

function closeOptionsDialog() {
  if (!optionsDialog?.open) return;
  if (typeof optionsDialog.close === 'function') optionsDialog.close();
  else optionsDialog.removeAttribute('open');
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

async function acceptOfferText(offerText) {
  try {
    setDialogMsg('');
    setPairStatus('Procesando oferta...');
    state.offerText = offerText;
    state.ice = loadIceConfig();
    state.peer.iceServers = buildIceServers(state.ice);
    // La oferta solo trae info publica: si pide TURN y no hay credenciales locales, avisar.
    let needsTurn = false;
    try {
      const offer = await decodePayload(offerText);
      needsTurn = !!(offer?.ice?.turn && state.ice.mode !== 'turn');
    } catch {}
    const answerPayload = await state.peer.acceptOffer(offerText);
    await showAnswer(answerPayload);
    closeOptionsDialog();
    if (needsTurn) {
      setPairStatus('La oferta pide TURN y no hay credenciales configuradas en este mando. Abrí Opciones > Conexión (ICE), configurá TURN y pulsá "Regenerar respuesta".', true);
    } else {
      setPairStatus('Respuesta lista. Mostrala en el host (QR o copiar). Luego esperá la conexión.');
    }
    setStatus('Respuesta generada. Esperando que el host la aplique...', false);
    showPairScreen();
    return true;
  } catch (err) {
    console.error(err);
    const msg = 'Error: ' + (err?.message || err);
    setPairStatus(msg, true);
    setDialogMsg(msg, true);
    setStatus('No se pudo procesar la oferta.', true);
    return false;
  }
}

async function showAnswer(answerPayload) {
  const wrap = $('#answer-wrap');
  const ta = $('#answer-text');
  const qr = $('#answer-qr');
  const empty = $('#pair-empty-actions');
  if (wrap) wrap.hidden = false;
  if (empty) empty.hidden = true;
  if (ta) ta.value = answerPayload;
  if (qr) {
    try {
      await renderQrToCanvas(qr, answerPayload, { scale: 4 });
    } catch (err) {
      console.warn('No se pudo renderizar QR:', err);
    }
  }
}

async function copyAnswer() {
  const text = ($('#answer-text').value || '').trim();
  if (!text) return;
  try {
    await navigator.clipboard.writeText(text);
    setPairStatus('Respuesta copiada. Pegala en el host.');
  } catch {
    setPairStatus('No se pudo copiar automáticamente. Mostrá el QR en la pantalla del host.', true);
  }
}

function onPeerState(s) {
  if (s.route) state.route = s.route;
  const routeName = ({ local: 'local', stun: 'STUN', relay: 'relevo', unknown: '?' }[state.route] || state.route);
  const routeEl = $('#route-label');
  if (routeEl && state.route) routeEl.textContent = 'Ruta: ' + routeName;
  if (s.state === 'connected') {
    state.connected = true;
    $('#overlay')?.classList.add('hidden');
    $('#conn-dot').className = 'dot on';
    setStatus('Conectado al host.', false);
    setPairStatus('Conectado.' + (state.route ? ` Ruta: ${routeName}` : ''));
    showPlayScreen();
  } else if (s.state === 'connecting') {
    state.connected = false;
    $('#conn-dot').className = 'dot warn';
    setStatus('Conectando...', false);
    setPairStatus('Esperando que el host aplique la respuesta...');
    showPairScreen();
  } else if (s.state === 'failed') {
    state.connected = false;
    $('#overlay')?.classList.remove('hidden');
    $('#conn-dot').className = 'dot off';
    const mode = state.ice?.mode || 'lan';
    const tip = mode === 'lan'
      ? 'No se estableció la conexión. Probá que el celular y la tele estén en la misma WiFi, o configurá STUN/TURN en Opciones y regenerá la respuesta.'
      : mode === 'stun'
        ? 'La conexión con STUN falló. Probá que estén en la misma WiFi o configurá TURN en Opciones y regenerá la respuesta.'
        : 'La conexión con TURN falló. Revisá URL y credenciales en Opciones > Conexión (ICE) y regenerá la respuesta.';
    setStatus(tip, true);
    setPairStatus(tip, true);
    showPairScreen();
  } else if (s.state === 'disconnected' || s.state === 'closed') {
    state.connected = false;
    $('#overlay')?.classList.remove('hidden');
    $('#conn-dot').className = 'dot off';
    const msg = 'Conexión perdida. Abrí Opciones para pegar una oferta nueva o regenerar la respuesta.';
    setStatus(msg, true);
    setPairStatus(msg, true);
    showPairScreen();
  }
  if (Number.isFinite(s.rtt)) {
    state.lastRtt = s.rtt;
    const rttEl = $('#rtt');
    if (rttEl) rttEl.textContent = s.rtt + ' ms';
  }
}

function onPeerMessage(msg) {
  if (!msg) return;
  if (msg.t === 'slot') {
    state.slot = msg.slot;
    $('#my-slot').textContent = msg.slot || '--';
  }
  if (msg.t === 'state') {
    state.lastState = msg.v;
    state.gameId = msg.v?.game || state.gameId;
    if (msg.v?.logical) state.logical = msg.v.logical;
    if (msg.v?.slots && msg.v.slots[playerId]) {
      state.slot = msg.v.slots[playerId];
      $('#my-slot').textContent = state.slot;
    }
    draw(msg.v);
  }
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
    if (turnFields) turnFields.hidden = mode.value !== 'turn';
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
    state.peer.iceServers = buildIceServers(state.ice);
    iceStatus('Guardado. Pulsá "Regenerar respuesta" para aplicar el cambio.', false);
  });

  function iceStatus(msg, isError) {
    const el = $('#ice-status');
    if (!el) return;
    el.textContent = msg;
    el.style.color = isError ? '#ff8a95' : '#b9a8ff';
  }
}

/* ---------------- Render (projection of host state) ---------------- */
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
