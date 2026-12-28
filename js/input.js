/**
 * Capa de entrada agnóstica y reutilizable.
 *
 * Una sola fuente de verdad para "estado de botones": input state normalizado
 * {up,down,left,right,axisX,axisY,actionA,actionB,start,meta}.
 *
 * Fuentes:
 *  - Teclado (depuración en PC, espejo del mando).
 *  - Táctil: botones HTML (pointerdown/up/cancel), joystick analógico con deadzone y muestreo,
 *    acelerómetro/giroscopio opcional (DeviceOrientation/ DeviceMotion) para "tilt".
 *  - Mando físico (Gamepad API) si el navegador lo tiene.
 *
 * El objeto devuelto tiene un hash/seq que el host puede usar para deduplicar y detectar
 * "sticky" (inputs que no se liberan). Los paquetes se envían en ráfagas con máximo ~60 Hz.
 */
export const DEFAULT_BUTTONS = ['up', 'down', 'left', 'right', 'actionA', 'actionB', 'start', 'menu'];

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

/**
 * @param {object} opts
 * @param {'controller'|'host'} opts.mode
 * @param {string} [opts.playerId]
 * @param {object} [opts.keys]  mapa tecla->acción (sobrescribible)
 * @param {boolean} [opts.enableMotion] true para tilt con acelerómetro
 */
export class InputLayer {
  constructor(opts = {}) {
    this.mode = opts.mode || 'controller';
    this.playerId = opts.playerId || null;
    this.keys = opts.keys || defaultKeyMap();
    this.enableMotion = !!opts.enableMotion;

    /** @type {Record<string,boolean>} */
    this.buttons = {};
    this.axisX = 0; this.axisY = 0;
    this.joystick = { active: false, x: 0, y: 0, id: null };
    this.motionX = 0; this.motionY = 0;
    this.gamepadIndex = null;

    this._handlers = new Set();
    this._stateSeq = 0;
    this._lastSent = null;
    this._lastSendAt = 0;
    this._rateHz = opts.rateHz || 60;

    this._bindKeyboard();
    this._bindTouch();
    if (this.enableMotion) this._bindMotion();
    this._bindGamepad();
    this._bindVisibility();
  }

  on(fn) { this._handlers.add(fn); return () => this._handlers.delete(fn); }

  /** Estado actual normalizado (sin secuencia). */
  getState() {
    const st = {
      up: !!this.buttons.up, down: !!this.buttons.down,
      left: !!this.buttons.left, right: !!this.buttons.right,
      axisX: round3(this.axisX), axisY: round3(this.axisY),
      actionA: !!this.buttons.actionA, actionB: !!this.buttons.actionB,
      start: !!this.buttons.start,
      menu: !!this.buttons.menu,
      meta: { source: this._source(), ts: Date.now() }
    };
    // Combinación analógica + digital: el joystick manda sobre direcciones digitales si hay exceso
    if (this.joystick.active) {
      st.axisX = round3(clamp(this.joystick.x + this.motionX, -1, 1));
      st.axisY = round3(clamp(this.joystick.y + this.motionY, -1, 1));
      // Si hay ejes significativos, deriva las direcciones digitales (útil para clones discretos)
      st.left = st.axisX < -0.35; st.right = st.axisX > 0.35;
      st.up = st.axisY < -0.35; st.down = st.axisY > 0.35;
    } else {
      st.axisX = round3(clamp((this.buttons.right ? 1 : 0) - (this.buttons.left ? 1 : 0) + this.motionX, -1, 1));
      st.axisY = round3(clamp((this.buttons.down ? 1 : 0) - (this.buttons.up ? 1 : 0) + this.motionY, -1, 1));
    }
    return st;
  }

  _source() {
    if (this.joystick.active) return 'joystick';
    if (this.enableMotion && (this.motionX || this.motionY)) return 'motion';
    if (this.gamepadIndex !== null) return 'gamepad';
    if (Object.values(this.buttons).some(Boolean)) return 'touch';
    return 'none';
  }

  /** Snapshot listo para enviar por DataChannel. */
  snapshot() {
    const st = this.getState();
    return { ...st, playerId: this.playerId, seq: ++this._stateSeq, sentAt: Date.now() };
  }

  /** Devuelve true si hubo cambio relevante (para no saturar la red). */
  update() {
    const st = this.getState();
    const prev = this._lastSent;
    const changed = !prev || !sameButtons(prev, st);
    this._lastSent = st;
    if (changed) this._stateSeq++;
    return changed;
  }

  /** Emite el estado si cambió o si se fuerza (útil para heartbeat de "suelto"). */
  emit(force = false) {
    const st = this.getState();
    const prev = this._lastSent;
    if (!force && prev && sameButtons(prev, st) && Math.abs(st.axisX - (prev.axisX||0)) < 0.01 && Math.abs(st.axisY - (prev.axisY||0)) < 0.01) {
      return false;
    }
    this._lastSent = st;
    this._stateSeq++;
    const payload = { ...st, playerId: this.playerId, seq: this._stateSeq, sentAt: Date.now() };
    for (const fn of this._handlers) fn(payload);
    return true;
  }

  /**
   * Loop de muestreo recomendado: llamar desde requestAnimationFrame o setInterval 16ms.
   * Reenvia el estado completo al menos cada 80 ms aunque no cambie: el canal de inputs
   * no reintenta paquetes, asi un boton mantenido no se "pega" si se pierde un datagrama.
   */
  startSampling(onFrame) {
    let last = 0;
    let lastForce = 0;
    const loop = (now) => {
      // 60 Hz de emision, pero actualiza estado cada frame
      if (now - last >= 1000 / this._rateHz) {
        last = now;
        if (now - lastForce >= 80) { lastForce = now; this.emit(true); }
        else this.emit();
      }
      onFrame?.(this.getState());
      requestAnimationFrame(loop);
    };
    requestAnimationFrame(loop);
  }

  _bindKeyboard() {
    const map = this.keys;
    const onDown = (e) => {
      const action = map[e.code];
      if (!action) return;
      e.preventDefault();
      this.buttons[action] = true;
      this.emit();
    };
    const onUp = (e) => {
      const action = map[e.code];
      if (!action) return;
      e.preventDefault();
      this.buttons[action] = false;
      this.emit();
    };
    window.addEventListener('keydown', onDown);
    window.addEventListener('keyup', onUp);
    window.addEventListener('blur', () => { this.releaseAll(); });
    this._keyCleanup = () => {
      window.removeEventListener('keydown', onDown);
      window.removeEventListener('keyup', onUp);
      window.removeEventListener('blur', () => this.releaseAll());
    };
  }

  _bindTouch() {
    // Delegación por data-action; los botones usan pointer events para soporte multi-touch real.
    const press = (btn, e) => {
      e.preventDefault();
      try { btn.setPointerCapture?.(e.pointerId); } catch {}
      this.buttons[btn.dataset.action] = true;
      this.emit();
    };
    const release = (btn, e) => {
      if (e) e.preventDefault();
      this.buttons[btn.dataset.action] = false;
      this.emit();
    };
    this._touchCleanup = () => {
      // Se removen al desconectar; los listeners están en document con capture y comprobación de origen
      document.removeEventListener('pointerdown', this._onPointerDown, true);
      document.removeEventListener('pointerup', this._onPointerUp, true);
      document.removeEventListener('pointercancel', this._onPointerCancel, true);
    };
    this._onPointerDown = (e) => {
      const btn = e.target.closest('[data-action]');
      if (!btn) return;
      press(btn, e);
    };
    this._onPointerUp = (e) => {
      const btn = e.target.closest('[data-action]');
      if (!btn) return;
      release(btn, e);
    };
    this._onPointerCancel = (e) => {
      const btn = e.target.closest('[data-action]');
      if (!btn) return;
      release(btn, e);
    };
    document.addEventListener('pointerdown', this._onPointerDown, true);
    document.addEventListener('pointerup', this._onPointerUp, true);
    document.addEventListener('pointercancel', this._onPointerCancel, true);
  }

  /** Joystick analógico: un dedo, deriva ejes con deadzone. */
  createJoystick(el, { deadzone = 0.18, id = 'joy' } = {}) {
    const state = { active: false, x: 0, y: 0, id: null, pointerId: null, cx: 0, cy: 0, r: 1 };
    const knob = el.querySelector('.knob') || el;
    const radius = () => Math.max(24, el.clientWidth / 2 - knob.offsetWidth / 2 - 6);

    const update = (clientX, clientY) => {
      const rect = el.getBoundingClientRect();
      const cx = rect.left + rect.width / 2, cy = rect.top + rect.height / 2;
      let dx = clientX - cx, dy = clientY - cy;
      const max = radius() || 1;
      const len = Math.hypot(dx, dy);
      if (len > max) { dx = (dx / len) * max; dy = (dy / len) * max; }
      let nx = dx / max, ny = dy / max;
      const mag = Math.hypot(nx, ny);
      if (mag < deadzone) { nx = 0; ny = 0; }
      else {
        const scaled = ((mag - deadzone) / (1 - deadzone)) * (mag / mag);
        nx = nx / mag * scaled; ny = ny / mag * scaled;
      }
      state.x = round3(nx); state.y = round3(ny);
      knob.style.transform = `translate(${dx}px, ${dy}px)`;
    };

    const down = (e) => {
      e.preventDefault();
      state.active = true; state.id = e.pointerId; state.pointerId = e.pointerId;
      try { el.setPointerCapture(e.pointerId); } catch {}
      update(e.clientX, e.clientY);
      this.joystick = { active: true, x: state.x, y: state.y, id };
      this.emit();
    };
    const move = (e) => {
      if (!state.active || e.pointerId !== state.pointerId) return;
      e.preventDefault();
      update(e.clientX, e.clientY);
      this.joystick = { active: true, x: state.x, y: state.y, id };
      this.emit();
    };
    const up = (e) => {
      if (e.pointerId !== state.pointerId) return;
      state.active = false; state.x = 0; state.y = 0;
      knob.style.transform = 'translate(0,0)';
      this.joystick = { active: false, x: 0, y: 0, id };
      this.emit();
    };

    el.addEventListener('pointerdown', down);
    el.addEventListener('pointermove', move);
    el.addEventListener('pointerup', up);
    el.addEventListener('pointercancel', up);
    el.addEventListener('lostpointercapture', up);
    this._joyCleanup = () => {
      el.removeEventListener('pointerdown', down);
      el.removeEventListener('pointermove', move);
      el.removeEventListener('pointerup', up);
      el.removeEventListener('pointercancel', up);
      el.removeEventListener('lostpointercapture', up);
    };
    return state;
  }

  /** Tilt opcional: usa DeviceOrientation (beta/gamma) -> ejes suavizados. */
  _bindMotion() {
    const on = (e) => {
      if (e.beta == null && e.gamma == null) return;
      // beta: inclinación lateral (adelato/atrás), gamma: giro (izq/dcha)
      const y = clamp((e.beta || 0) * 0.6, -90, 90) / 90;
      const x = clamp((e.gamma || 0) * 0.6, -90, 90) / 90;
      this.motionX = round3(x * 0.8);
      this.motionY = round3(y * 0.8);
      this.emit();
    };
    window.addEventListener('deviceorientation', on, true);
    this._motionCleanup = () => window.removeEventListener('deviceorientation', on, true);
  }

  _bindGamepad() {
    const poll = () => {
      const pads = navigator.getGamepads ? navigator.getGamepads() : [];
      const pad = pads.find((p) => p && p.connected);
      if (!pad) { this.gamepadIndex = null; return; }
      this.gamepadIndex = pad.index;
      const b = (i) => !!(pad.buttons[i] && pad.buttons[i].pressed);
      // mapeo típico: 0 A, 1 B, 2 X, 3 Y, 12-15 dpad, 6/7 triggers
      this.buttons.actionA = this.buttons.actionA || b(0);
      this.buttons.actionB = this.buttons.actionB || b(1);
      if (b(12)) this.buttons.up = true;
      if (b(13)) this.buttons.down = true;
      if (b(14)) this.buttons.left = true;
      if (b(15)) this.buttons.right = true;
      if (pad.axes[0] !== undefined) this.axisX = round3(clamp(pad.axes[0], -1, 1));
      if (pad.axes[1] !== undefined) this.axisY = round3(clamp(pad.axes[1], -1, 1));
      this.emit();
      requestAnimationFrame(poll);
    };
    requestAnimationFrame(poll);
  }

  _bindVisibility() {
    this._visCleanup = () => {
      document.removeEventListener('visibilitychange', this._vis);
    };
    this._vis = () => { if (document.hidden) this.releaseAll(); };
    document.addEventListener('visibilitychange', this._vis);
  }

  releaseAll() {
    for (const k of Object.keys(this.buttons)) this.buttons[k] = false;
    this.joystick.active = false;
    this.axisX = 0; this.axisY = 0; this.motionX = 0; this.motionY = 0;
    this.emit(true);
  }

  destroy() {
    this._keyCleanup?.(); this._touchCleanup?.(); this._joyCleanup?.(); this._motionCleanup?.(); this._visCleanup?.();
    this._handlers.clear();
  }
}

function defaultKeyMap() {
  return {
    ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right',
    KeyW: 'up', KeyS: 'down', KeyA: 'left', KeyD: 'right',
    KeyK: 'actionA', KeyL: 'actionB', Enter: 'start', Space: 'start',
    KeyJ: 'actionB', KeyF: 'actionB'
  };
}

const round3 = (v) => Math.round(v * 1000) / 1000;

function sameButtons(a, b) {
  return ['up','down','left','right','actionA','actionB','start','menu']
    .every((k) => !!a[k] === !!b[k]);
}