/** Helpers compartidos para los juegos de Airgame. */
export const SLOTS = ['P1', 'P2', 'P3', 'P4'];

export const COLORS = {
  P1: '#ff6fb5',
  P2: '#ffc53d',
  P3: '#3d8bfd',
  P4: '#7ee787',
};

export const TEAM_COLORS = { L: '#ff6fb5', R: '#3d8bfd' };

/** Slots activos del juego (los conectados al iniciar), o todos si no se indicó. */
export function activeSlots(game, fallback = SLOTS) {
  const a = Array.isArray(game?.activeSlots) && game.activeSlots.length ? game.activeSlots : fallback;
  return SLOTS.filter((s) => a.includes(s));
}

/** Reinicia al pulsar START tras terminar la partida. */
export function restartOnStart(s, taps, game) {
  if (s.mode !== 'over') return false;
  if (SLOTS.some((slot) => taps[slot]?.start)) {
    game.reset();
    return true;
  }
  return false;
}

/**
 * Detecta pulsos (flanco ascendente) de actionA/actionB/start por slot.
 * Guarda el estado anterior en s._prev, que es serializable (solo booleanos).
 * Llamar al inicio de update() en cada tick, antes de cualquier fase.
 */
export function sampleTaps(s, inputs) {
  const prev = s._prev || (s._prev = {});
  const taps = {};
  for (const slot of SLOTS) {
    const inp = inputs[slot] || {};
    taps[slot] = {};
    for (const key of ['actionA', 'actionB', 'start', 'up', 'down', 'left', 'right']) {
      const k = `${slot}:${key}`;
      const now = !!inp[key];
      taps[slot][key] = now && !prev[k];
      prev[k] = now;
    }
  }
  return taps;
}

/** Dirección normalizada del joystick / teclas, en [-1, 1]. */
export function direction(inp) {
  const i = inp || {};
  let x = Number(i.axisX) || 0;
  let y = Number(i.axisY) || 0;
  if (i.left) x -= 1;
  if (i.right) x += 1;
  if (i.up) y -= 1;
  if (i.down) y += 1;
  const m = Math.hypot(x, y);
  if (m > 1) { x /= m; y /= m; }
  return { x, y };
}

/** Dibuja un anillo (R.circle solo rellena). */
export function ring(R, x, y, r, color, width = 3) {
  const c = R.ctx;
  c.strokeStyle = color;
  c.lineWidth = width;
  c.beginPath();
  c.arc(x, y, r, 0, Math.PI * 2);
  c.stroke();
}

/** Dibuja un rectángulo con borde (R.rect solo rellena). */
export function box(R, x, y, w, h, fill, stroke, width = 2) {
  if (fill) R.rect(x, y, w, h, fill);
  if (stroke) {
    const c = R.ctx;
    c.strokeStyle = stroke;
    c.lineWidth = width;
    c.strokeRect(x, y, w, h);
  }
}

/** Cuenta atrás simple en segundos (dt acumulado). */
export function tickCountdown(s, dt, seconds, onDone) {
  s.timer = (s.timer ?? seconds) - dt;
  if (s.timer <= 0) { s.timer = 0; onDone?.(); return true; }
  return false;
}
