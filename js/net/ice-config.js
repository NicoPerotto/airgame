/**
 * Configuracion ICE por modos (LAN / STUN / TURN).
 * - Por defecto LAN: iceServers = [] (no contacta ningun STUN).
 * - STUN: usa la URL configurada por el usuario (publica).
 * - TURN: STUN + servidor TURN con credenciales del usuario.
 * Las credenciales TURN solo viven en localStorage del navegador: nunca en el repo ni en la URL.
 */
const KEY = 'airgame_ice_config_v1';

/** Servidor STUN público de Google. Se usa como fallback automático cuando el usuario no configura nada. */
export const PUBLIC_STUN_URL = 'stun:stun.l.google.com:19302';

export function defaultIceConfig() {
  return { mode: 'lan', stunUrl: '', turnUrl: '', turnUser: '', turnPass: '' };
}

export function normalizeIceConfig(cfg) {
  const c = { ...defaultIceConfig(), ...(cfg || {}) };
  c.mode = ['lan', 'stun', 'turn'].includes(c.mode) ? c.mode : 'lan';
  c.stunUrl = String(c.stunUrl || '').trim();
  c.turnUrl = String(c.turnUrl || '').trim();
  c.turnUser = String(c.turnUser || '');
  c.turnPass = String(c.turnPass || '');
  return c;
}

/** Servidores ICE efectivos para una config dada.
 * - lan: [] (intento directo local, sin servidores externos).
 * - stun: STUN configurado o, si falta, el STUN público automático.
 * - turn: STUN (configurado o público automático) + TURN con credenciales del usuario.
 */
export function buildIceServers(cfg) {
  const c = normalizeIceConfig(cfg);
  if (c.mode === 'lan') return [];
  const stunUrl = c.stunUrl || PUBLIC_STUN_URL;
  const servers = [{ urls: stunUrl }];
  if (c.mode === 'turn' && c.turnUrl) {
    const turn = { urls: c.turnUrl };
    if (c.turnUser) turn.username = c.turnUser;
    if (c.turnPass) turn.credential = c.turnPass;
    servers.push(turn);
  }
  return servers;
}

export function loadIceConfig() {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) return normalizeIceConfig(JSON.parse(raw));
  } catch {}
  return defaultIceConfig();
}

export function saveIceConfig(cfg) {
  const c = normalizeIceConfig(cfg);
  try { localStorage.setItem(KEY, JSON.stringify(c)); } catch {}
  return c;
}

export function clearIceConfig() {
  try { localStorage.removeItem(KEY); } catch {}
}

export function validateIceConfig(cfg) {
  const c = normalizeIceConfig(cfg);
  // modo stun sin URL propia es valido: usamos el STUN public automatico.
  if (c.mode === 'turn') {
    if (!c.turnUrl) return 'Indica la URL TURN (ej: turn:tu-servidor:3478).';
    if (!/^turns?:/.test(c.turnUrl)) return 'La URL TURN debe empezar con turn: o turns:.';
    if (!c.turnUser || !c.turnPass) return 'Indica usuario y contraseña TURN.';
  }
  if (c.stunUrl && !/^stuns?:/.test(c.stunUrl)) return 'La URL STUN debe empezar con stun: o stuns:.';
  return null;
}

/** Datos publicos que viajan en la oferta (nunca credenciales TURN). */
export function publicIceInfo(cfg) {
  const c = normalizeIceConfig(cfg);
  return {
    mode: c.mode,
    stun: (c.mode === 'lan' || !c.stunUrl) ? [] : [c.stunUrl],
    turn: c.mode === 'turn',
  };
}

/** Servidores ICE inferidos de la info publica de la oferta (solo STUN; TURN no viaja). */
export function iceServersFromOffer(info) {
  if (!info) return [];
  const out = [];
  if (Array.isArray(info.stun)) for (const url of info.stun) if (url) out.push({ urls: url });
  return out;
}
