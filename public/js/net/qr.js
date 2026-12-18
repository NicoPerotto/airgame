/**
 * QR helpers (offline, no CDN).
 * Generation uses vendored qrcode-generator (global `qrcode`).
 * Scanning uses BarcodeDetector when available, else jsQR (vendored).
 */

let qrLibReady = null;
let jsQrReady = null;

function loadScript(src) {
  return new Promise((resolve, reject) => {
    const existing = [...document.scripts].find(s => s.src && s.src.endsWith(src.replace(/^\.\//,'')));
    if (existing) { resolve(); return; }
    const s = document.createElement('script');
    s.src = src;
    s.async = true;
    s.onload = () => resolve();
    s.onerror = () => reject(new Error('No se pudo cargar ' + src));
    document.head.appendChild(s);
  });
}

export async function ensureQrLib() {
  if (typeof window.qrcode === 'function') return;
  if (!qrLibReady) qrLibReady = loadScript(new URL('../../vendor/qrcode.js', import.meta.url).href);
  await qrLibReady;
}

export async function ensureJsQr() {
  if (typeof window.jsQR === 'function') return;
  if (!jsQrReady) jsQrReady = loadScript(new URL('../../vendor/jsQR.js', import.meta.url).href);
  await jsQrReady;
}

export async function renderQrToCanvas(canvas, text, { margin = 4, scale = 4 } = {}) {
  await ensureQrLib();
  const qr = window.qrcode(0, 'L');
  qr.addData(text);
  qr.make();
  const count = qr.getModuleCount();
  const size = (count + margin * 2) * scale;
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, size, size);
  ctx.fillStyle = '#000000';
  for (let r = 0; r < count; r++) {
    for (let c = 0; c < count; c++) {
      if (qr.isDark(r, c)) {
        ctx.fillRect((c + margin) * scale, (r + margin) * scale, scale, scale);
      }
    }
  }
  return { size, count };
}

export async function scanQrFromVideo(video, { signal } = {}) {
  // Returns decoded string or null. Runs until signal aborted or a value found.
  if ('BarcodeDetector' in window) {
    try {
      const detector = new BarcodeDetector({ formats: ['qr_code'] });
      return await scanLoop(async () => {
        if (video.readyState < 2) return null;
        const barcodes = await detector.detect(video);
        return barcodes[0]?.rawValue || null;
      }, signal);
    } catch (err) {
      console.warn('BarcodeDetector fallo, usando jsQR:', err);
    }
  }
  await ensureJsQr();
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  return await scanLoop(async () => {
    if (video.readyState < 2) return null;
    const w = video.videoWidth || 640;
    const h = video.videoHeight || 480;
    canvas.width = w; canvas.height = h;
    ctx.drawImage(video, 0, 0, w, h);
    const img = ctx.getImageData(0, 0, w, h);
    const result = window.jsQR(img.data, w, h, { inversionAttempts: 'dontInvert' });
    return result?.data || null;
  }, signal);
}

async function scanLoop(readOnce, signal) {
  return new Promise((resolve) => {
    let stopped = false;
    const stop = () => { stopped = true; resolve(null); };
    if (signal) {
      if (signal.aborted) return stop();
      signal.addEventListener('abort', stop, { once: true });
    }
    const tick = async () => {
      if (stopped) return;
      try {
        const value = await readOnce();
        if (value) { stopped = true; resolve(value); return; }
      } catch { /* keep trying */ }
      if (!stopped) setTimeout(tick, 200);
    };
    tick();
  });
}

export async function startCamera(video) {
  const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' }, audio: false });
  video.srcObject = stream;
  await video.play();
  return stream;
}

export function stopCamera(stream) {
  if (!stream) return;
  for (const t of stream.getTracks()) try { t.stop(); } catch {}
}
