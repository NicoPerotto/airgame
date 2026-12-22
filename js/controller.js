import { ManualControllerPeer } from './net/manual-peer.js';
import { readOfferFromLocation, decodePayload } from './net/codec.js';
import { renderQrToCanvas } from './net/qr.js';
import { InputLayer } from './input.js';
import { loadIceConfig, saveIceConfig, buildIceServers, validateIceConfig } from './net/ice-config.js';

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
  if (id === 'bomberman') drawBomberman(ctx, v, logical.w, logical.h);
  else if (id === 'tanks') drawTanks(ctx, v, logical.w, logical.h);
  else drawPong(ctx, v, logical.w, logical.h);
  ctx.restore();
}

function drawPong(ctx, v, W, H) {
  ctx.fillStyle = '#0b1020'; ctx.fillRect(0, 0, W, H);
  ctx.strokeStyle = 'rgba(120,170,255,0.10)'; ctx.lineWidth = 2;
  for (let x = 0; x <= W; x += 48) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, H); ctx.stroke(); }
  for (let y = 0; y <= H; y += 48) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(W, y); ctx.stroke(); }
  ctx.setLineDash([12, 16]); ctx.strokeStyle = 'rgba(255,255,255,0.18)'; ctx.lineWidth = 4;
  ctx.beginPath(); ctx.moveTo(W / 2, 0); ctx.lineTo(W / 2, H); ctx.stroke(); ctx.setLineDash([]);
  const p1 = v.paddles?.P1, p2 = v.paddles?.P2;
  if (p1) fillPaddle(ctx, 34, p1.y, '#4dd0ff');
  if (p2) fillPaddle(ctx, W - 34 - 14, p2.y, '#ff6b9d');
  const b = v.ball;
  if (b) { ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(b.x, b.y, b.r, 0, Math.PI * 2); ctx.fill(); }
  ctx.fillStyle = '#4dd0ff'; ctx.font = 'bold 64px system-ui'; ctx.textAlign = 'right';
  ctx.fillText(String(v.score?.P1 ?? 0), W / 2 - 90, 84);
  ctx.fillStyle = '#ff6b9d'; ctx.textAlign = 'left';
  ctx.fillText(String(v.score?.P2 ?? 0), W / 2 + 90, 84);
  if (v.mode === 'serve') { ctx.fillStyle = 'rgba(255,255,255,0.8)'; ctx.font = '22px system-ui'; ctx.textAlign = 'center'; ctx.fillText(v.message || '', W / 2, H / 2 + 60); }
  if (v.mode === 'over') { ctx.fillStyle = '#ffe66d'; ctx.font = 'bold 44px system-ui'; ctx.textAlign = 'center'; ctx.fillText(v.message || '', W / 2, H / 2); }
}

function fillPaddle(ctx, x, y, color) {
  const h = 96, w = 14, r = 8;
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath(); ctx.fill();
}

function drawBomberman(ctx, v, W, H) {
  const CW = 44, COLS = 16, ROWS = 11;
  ctx.fillStyle = '#0d0f1a'; ctx.fillRect(0, 0, COLS * CW, ROWS * CW);
  for (let y = 0; y < ROWS; y++) for (let x = 0; x < COLS; x++) {
    const t = v.grid?.[y]?.[x] || 'floor';
    const px = x * CW, py = y * CW;
    if (t === 'solid') { ctx.fillStyle = '#2a2f45'; ctx.fillRect(px + 2, py + 2, CW - 4, CW - 4); ctx.fillStyle = '#3b4261'; ctx.fillRect(px + 6, py + 6, CW - 12, CW - 12); }
    else if (t === 'brick') { ctx.fillStyle = '#6b3a2a'; ctx.fillRect(px + 2, py + 2, CW - 4, CW - 4); ctx.fillStyle = '#8a4a36'; ctx.fillRect(px + 4, py + 4, CW - 8, CW / 2 - 5); }
    else { ctx.fillStyle = '#151a2b'; ctx.fillRect(px + 1, py + 1, CW - 2, CW - 2); }
  }
  for (const b of v.bombs || []) { const cx=b.x*CW+CW/2, cy=b.y*CW+CW/2; ctx.fillStyle='#2b2f45'; ctx.beginPath(); ctx.arc(cx,cy,12,0,Math.PI*2); ctx.fill(); ctx.fillStyle='#ffb347'; ctx.beginPath(); ctx.arc(cx,cy,4,0,Math.PI*2); ctx.fill(); }
  for (const e of v.explosions || []) for (const cell of (e.cells||[])) { const cx=cell.x*CW+CW/2, cy=cell.y*CW+CW/2; ctx.fillStyle='rgba(255,150,60,0.6)'; ctx.beginPath(); ctx.arc(cx,cy,16,0,Math.PI*2); ctx.fill(); }
  for (const pu of v.powerups || []) { ctx.fillStyle='#ffd666'; ctx.beginPath(); ctx.arc(pu.x,pu.y,9,0,Math.PI*2); ctx.fill(); }
  for (const slot of ['P1','P2','P3','P4']) {
    const p = v.players?.[slot]; if (!p) continue;
    if (!p.alive) { ctx.fillStyle='#ff6b6b'; ctx.font='bold 22px system-ui'; ctx.textAlign='center'; ctx.fillText('X', p.x, p.y+7); continue; }
    ctx.fillStyle = p.color || '#4dd0ff'; ctx.beginPath(); ctx.arc(p.x,p.y,14,0,Math.PI*2); ctx.fill();
    ctx.fillStyle='#fff'; ctx.beginPath(); ctx.arc(p.x,p.y,6,0,Math.PI*2); ctx.fill();
    ctx.fillStyle=p.color||'#4dd0ff'; ctx.font='bold 13px system-ui'; ctx.textAlign='center'; ctx.fillText(slot, p.x, p.y-22);
  }
  if (v.mode === 'countdown') { ctx.fillStyle='#ffe66d'; ctx.font='bold 54px system-ui'; ctx.textAlign='center'; ctx.fillText(v.message||'', (COLS*CW)/2, (ROWS*CW)/2); }
  if (v.mode === 'over') { ctx.fillStyle='#ffe66d'; ctx.font='bold 42px system-ui'; ctx.textAlign='center'; ctx.fillText(v.message||'', (COLS*CW)/2, (ROWS*CW)/2); }
}

function drawTanks(ctx, v, W, H) {
  const LW = v.logical?.w || 1000, LH = v.logical?.h || 620;
  ctx.fillStyle = '#0e1118'; ctx.fillRect(0,0,LW,LH);
  ctx.strokeStyle = 'rgba(120,170,255,0.06)'; ctx.lineWidth = 2;
  for (let x=0;x<=LW;x+=50){ctx.beginPath();ctx.moveTo(x,0);ctx.lineTo(x,LH);ctx.stroke();}
  for (let y=0;y<=LH;y+=50){ctx.beginPath();ctx.moveTo(0,y);ctx.lineTo(LW,y);ctx.stroke();}
  for (const o of v.obstacles||[]) { ctx.fillStyle='#3a3f55'; ctx.fillRect(o.x,o.y,o.w,o.h); }
  for (const b of v.bullets||[]) { ctx.fillStyle='#ffd166'; ctx.beginPath(); ctx.arc(b.x,b.y,5,0,Math.PI*2); ctx.fill(); }
  for (const slot of ['P1','P2','P3','P4']) {
    const p = v.players?.[slot]; if(!p) continue;
    if (!p.alive) { ctx.fillStyle='rgba(255,255,255,0.5)'; ctx.font='18px system-ui'; ctx.textAlign='center'; ctx.fillText('X', p.x, p.y+6); continue; }
    ctx.fillStyle=p.color||'#4dd0ff'; ctx.beginPath(); ctx.arc(p.x,p.y,18,0,Math.PI*2); ctx.fill();
    ctx.save(); ctx.translate(p.x,p.y); ctx.rotate(p.a||0); ctx.fillStyle=p.color||'#4dd0ff'; ctx.fillRect(0,-4,32,8); ctx.restore();
    ctx.fillStyle='#fff'; ctx.font='14px system-ui'; ctx.textAlign='center'; ctx.fillText(String(Math.round(p.hp)), p.x, p.y-30);
  }
  if (v.mode === 'countdown') { ctx.fillStyle='#ffe66d'; ctx.font='bold 54px system-ui'; ctx.textAlign='center'; ctx.fillText(v.message||'', LW/2, LH/2); }
  if (v.mode === 'over') { ctx.fillStyle='#ffe66d'; ctx.font='bold 42px system-ui'; ctx.textAlign='center'; ctx.fillText(v.message||'', LW/2, LH/2); }
}
