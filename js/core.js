/**
 * Nucleo compartido: loop fijo 60 Hz, renderer 2D y utilidades.
 * El host es la autoridad: solo el host ejecuta la simulacion.
 */
export const FIXED_DT = 1 / 60;

export function createLoop({ update, draw, fps = 60 }) {
  let running = false;
  let raf = 0;
  let acc = 0;
  let last = 0;
  const dtFixed = 1 / fps;

  function frame(now) {
    if (!running) return;
    raf = requestAnimationFrame(frame);
    let dt = (now - last) / 1000;
    last = now;
    if (dt > 0.25) dt = 0.25;
    acc += dt;
    let guard = 0;
    while (acc >= dtFixed && guard++ < 5) {
      acc -= dtFixed;
      update(dtFixed);
    }
    draw();
  }

  return {
    start() {
      if (running) return;
      running = true;
      last = performance.now();
      raf = requestAnimationFrame(frame);
    },
    stop() { running = false; cancelAnimationFrame(raf); },
    get running() { return running; }
  };
}

export function snapshot(state, tick) {
  return { t: 'state', tick, v: state };
}

export const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
export const rand = (a = 0, b = 1) => a + Math.random() * (b - a);
export const dist2 = (ax, ay, bx, by) => { const dx = ax - bx, dy = ay - by; return dx * dx + dy * dy; };

export function createRenderer(canvas) {
  const ctx = canvas.getContext('2d');
  let W = 0, H = 0, DPR = 1;
  function resize() {
    const r = canvas.getBoundingClientRect();
    DPR = Math.min(2, window.devicePixelRatio || 1);
    W = Math.max(1, Math.round(r.width));
    H = Math.max(1, Math.round(r.height));
    canvas.width = Math.round(W * DPR);
    canvas.height = Math.round(H * DPR);
    ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
  }
  window.addEventListener('resize', resize);
  resize();

  return {
    get W() { return W; },
    get H() { return H; },
    ctx,
    resize,
    clear(fill = '#0b0f14') { ctx.fillStyle = fill; ctx.fillRect(0, 0, W, H); },
    rect(x, y, w, h, fill, radius = 0) {
      ctx.fillStyle = fill;
      if (radius > 0) { roundRect(ctx, x, y, w, h, radius); ctx.fill(); }
      else ctx.fillRect(x, y, w, h);
    },
    circle(x, y, r, fill) { ctx.fillStyle = fill; ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill(); },
    text(str, x, y, { size = 16, color = '#fff', align = 'left', baseline = 'alphabetic', weight = 600, font = 'system-ui, sans-serif' } = {}) {
      ctx.fillStyle = color; ctx.font = `${weight} ${size}px ${font}`;
      ctx.textAlign = align; ctx.textBaseline = baseline; ctx.fillText(String(str), x, y);
    },
    line(x1, y1, x2, y2, color, width = 2) { ctx.strokeStyle = color; ctx.lineWidth = width; ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke(); },
  };
}

function roundRect(ctx, x, y, w, h, r) {
  r = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

export function sanitizeInput(input) {
  const b = input || {};
  const num = (v, d = 0) => (Number.isFinite(Number(v)) ? Math.round(Number(v) * 1000) / 1000 : d);
  return {
    up: !!b.up, down: !!b.down, left: !!b.left, right: !!b.right,
    axisX: clamp(num(b.axisX), -1, 1), axisY: clamp(num(b.axisY), -1, 1),
    actionA: !!b.actionA, actionB: !!b.actionB, start: !!b.start, menu: !!b.menu,
    seq: Number.isFinite(Number(b.seq)) ? Number(b.seq) : 0,
    at: Number.isFinite(Number(b.at)) ? Number(b.at) : 0,
  };
}
