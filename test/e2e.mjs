import { chromium } from 'playwright';
import { spawn } from 'node:child_process';
import { decodePayload } from '../public/js/net/codec.js';

/* ------------------------------------------------------------------ */
/* Servidor estatico de desarrollo (solo si no se pasa BASE externa)  */
/* ------------------------------------------------------------------ */
const EXTERNAL_BASE = process.env.BASE || '';
const PORT = Number(process.env.E2E_PORT || 8099);
const BASE = EXTERNAL_BASE || `http://localhost:${PORT}`;
let serverProc = null;

if (!EXTERNAL_BASE) {
  serverProc = spawn(process.execPath, ['tools/serve.mjs', 'public', String(PORT)], {
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('El servidor estatico no arranco a tiempo.')), 8000);
    serverProc.stdout.on('data', (chunk) => {
      if (String(chunk).includes('Estatico en')) { clearTimeout(timer); resolve(); }
    });
    serverProc.on('exit', (code) => { clearTimeout(timer); reject(new Error('Servidor estatico salio con codigo ' + code)); });
  });
}

/* ------------------------------------------------------------------ */
/* Helpers                                                             */
/* ------------------------------------------------------------------ */
const results = [];
const ok = (name, cond, extra = '') => {
  results.push({ name, pass: !!cond, extra });
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${extra ? '  - ' + extra : ''}`);
};

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const errors = [];
function watch(page, label) {
  page.on('pageerror', (e) => errors.push(`${label} pageerror: ${e.message}`));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(`${label} console: ${m.text()}`);
  });
  return page;
}

const browser = await chromium.launch({
  headless: true,
  args: ['--use-fake-ui-for-media-stream', '--autoplay-policy=no-user-gesture-required'],
});

let exitCode = 0;
try {
  const hostCtx = await browser.newContext({ viewport: { width: 1280, height: 960 } });
  const ctlCtx = await browser.newContext({ viewport: { width: 390, height: 844 } });

  const decode = async (text) => {
    const payload = await decodePayload(text);
    return payload;
  };
  const namedLink = (link, name) => {
    const u = new URL(link);
    u.searchParams.set('name', name);
    return u.toString();
  };
  const getLink = (page, slot) => page.evaluate((s) => document.querySelector(`#pair-link-${s}`)?.href || '', slot);
  const waitOffer = (page, slot, prev = '') => page.waitForFunction(
    ({ s, p }) => {
      const v = document.querySelector(`#pair-offer-text-${s}`)?.value || '';
      return v.length > 50 && v !== p;
    },
    { s: slot, p: prev },
    { timeout: 15000 },
  );
  const applyAnswer = async (slot, answer) => {
    await host.fill(`#pair-answer-${slot}`, answer);
    await host.click(`[data-pair-apply="${slot}"]`);
    await host.waitForFunction(
      (s) => /conectado/i.test(document.querySelector(`#pair-status-${s}`)?.textContent || ''),
      slot,
      { timeout: 15000 },
    );
  };
  const holdAction = async (page, action) => {
    const btn = page.locator(`[data-action="${action}"]`);
    await btn.scrollIntoViewIfNeeded();
    const box = await btn.boundingBox();
    if (!box) throw new Error('No se encontro el boton ' + action);
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
  };
  const releaseAction = async (page) => { await page.mouse.up(); };

  /* ---------------- 1) Portada ---------------- */
  const landing = watch(await hostCtx.newPage(), 'landing');
  await landing.goto(`${BASE}/index.html`, { waitUntil: 'networkidle' });
  await sleep(300);
  const landingInfo = await landing.evaluate(() => ({
    modal: document.querySelectorAll('#modal').length,
    live: document.querySelectorAll('.live').length,
    cells: document.querySelectorAll('.cells input').length,
    ctaHref: document.querySelector('a.cta')?.getAttribute('href'),
    joinExists: !!document.querySelector('#join-form #offer'),
    h1: document.querySelector('h1')?.innerText.replace(/\s+/g, ' ').trim(),
  }));
  ok('Portada sin modal ni codigo de sala', landingInfo.modal === 0 && landingInfo.cells === 0, JSON.stringify(landingInfo));
  ok('Portada sin contadores falsos (.live)', landingInfo.live === 0);
  ok('Portada con CTA a host y panel de oferta', landingInfo.ctaHref === 'host.html' && landingInfo.joinExists, landingInfo.h1);

  /* ---------------- 2) Host: carga y panel ICE ---------------- */
  const host = watch(await hostCtx.newPage(), 'host');
  await host.goto(`${BASE}/host.html?debug=1`, { waitUntil: 'domcontentloaded' });
  await host.waitForSelector('#btn-add-controller', { timeout: 10000 });
  const hostInit = await host.evaluate(() => ({
    iceMode: document.querySelector('#ice-mode')?.value,
    stunDisabled: document.querySelector('#ice-stun')?.disabled,
    status: document.querySelector('#status')?.textContent,
  }));
  ok('Host carga con ICE por defecto en LAN (sin STUN)', hostInit.iceMode === 'lan' && hostInit.stunDisabled === true, hostInit.status);

  /* ---------------- 3) Oferta manual P3 ---------------- */
  await host.click('#btn-add-controller');
  await waitOffer(host, 'P3');
  const offer1 = await host.locator('#pair-offer-text-P3').inputValue();
  const link1 = await getLink(host, 'P3');
  const offer1Data = await decode(offer1);
  const qrReady = await host.evaluate(() => (document.querySelector('#pair-qr-P3')?.width || 0) > 0);
  ok('Agregar mando genera oferta para el siguiente slot libre (P3)', offer1Data.kind === 'offer' && offer1Data.type === 'offer' && offer1Data.sdp.includes('v=0'), `offer=${offer1.length} chars`);
  ok('Oferta incluye enlace con #o= y QR dibujado', link1.includes('#o=') && qrReady);
  ok('Oferta LAN no lleva servidores STUN/TURN', offer1Data.ice?.mode === 'lan' && offer1Data.ice?.turn === false && (offer1Data.ice?.stun || []).length === 0, JSON.stringify(offer1Data.ice));

  /* ---------------- 4) Mando: respuesta manual ---------------- */
  const ctl = watch(await ctlCtx.newPage(), 'ctl');
  await ctl.goto(namedLink(link1, 'Ana'), { waitUntil: 'domcontentloaded' });
  await ctl.waitForFunction(() => (document.querySelector('#answer-text')?.value || '').length > 50, null, { timeout: 15000 });
  const answer1 = await ctl.locator('#answer-text').inputValue();
  const answer1Data = await decode(answer1);
  const ctlInit = await ctl.evaluate(() => ({
    name: document.querySelector('#player-name')?.textContent,
    hasSala: /\bSala\b/.test(document.body.innerText),
    iceMode: document.querySelector('#ice-mode')?.value,
    qrW: document.querySelector('#answer-qr')?.width || 0,
    regen: !!document.querySelector('#btn-regen-answer'),
  }));
  ok('Mando muestra nombre del jugador y quita etiqueta Sala', ctlInit.name === 'Ana' && ctlInit.hasSala === false, ctlInit.name);
  ok('Mando genera respuesta con su nombre y QR', answer1Data.kind === 'answer' && answer1Data.name === 'Ana' && ctlInit.qrW > 0 && ctlInit.regen, `answer=${answer1.length} chars`);
  ok('Mando con ICE en LAN por defecto', ctlInit.iceMode === 'lan');

  /* ---------------- 5) Host aplica respuesta y conecta ---------------- */
  await applyAnswer('P3', answer1);
  await ctl.waitForFunction(() => document.querySelector('#my-slot')?.textContent === 'P3', null, { timeout: 10000 });
  await host.waitForFunction(() => /Ana/.test(document.querySelector('#players')?.innerText || '') && /P3/.test(document.querySelector('#players')?.innerText || ''), null, { timeout: 5000 });
  const hostConn = await host.evaluate(() => {
    const p = window.__airgameHost.players.get('P3');
    return { name: p?.name, connected: p?.connected, source: p?.source, slot: document.querySelector('#pair-status-P3')?.textContent };
  });
  ok('Host conecta P3, muestra nombre y ruta local', hostConn.connected && hostConn.source === 'remote' && hostConn.name === 'Ana' && /conectado/i.test(hostConn.slot || '') && /local/i.test(hostConn.slot || ''), JSON.stringify(hostConn));
  const ctlConn = await ctl.evaluate(() => ({
    slot: document.querySelector('#my-slot')?.textContent,
    status: document.querySelector('#status')?.textContent,
    route: document.querySelector('#route-label')?.textContent,
    routeColor: document.querySelector('#conn-dot')?.className,
  }));
  ok('Mando muestra slot P3 y estado conectado', ctlConn.slot === 'P3' && /Conectado/i.test(ctlConn.status || '') && ctlConn.route.includes('local'), JSON.stringify(ctlConn));

  const canvasOk = await ctl.evaluate(() => {
    const c = document.querySelector('#game-canvas');
    if (!c || !c.width || !c.height) return { ok: false };
    const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
    let lit = 0;
    for (let i = 3; i < d.length; i += 4 * 53) if (d[i] > 0) lit++;
    return { ok: lit > 0, w: c.width, h: c.height, lit };
  });
  ok('Mando recibe snapshot y dibuja el canvas', canvasOk.ok, `${canvasOk.w}x${canvasOk.h}`);

  /* ---------------- 6) Input táctil llega al host ---------------- */
  await ctl.evaluate(() => { window.scrollTo(0, document.body.scrollHeight); });
  await holdAction(ctl, 'right');
  let pressed = null;
  try {
    await host.waitForFunction(() => window.__airgameHost.inputs.get('P3')?.right === true, null, { timeout: 3000 });
    pressed = await host.evaluate(() => window.__airgameHost.inputs.get('P3'));
  } catch {}
  ok('Boton derecho del mando llega al host (pulsado)', !!pressed?.right, JSON.stringify(pressed && { right: pressed.right, axisX: pressed.axisX, seq: pressed.seq }));
  await releaseAction(ctl);
  let released = null;
  try {
    await host.waitForFunction(() => window.__airgameHost.inputs.get('P3')?.right === false, null, { timeout: 3000 });
    released = await host.evaluate(() => window.__airgameHost.inputs.get('P3'));
  } catch {}
  ok('Boton derecho se libera en el host', released && released.right === false && released.axisX === 0, JSON.stringify(released && { right: released.right, axisX: released.axisX }));

  /* ---------------- 7) Iniciar juego ---------------- */
  await host.click('#btn-start');
  await host.waitForFunction(() => /Jugando/i.test(document.querySelector('#status')?.textContent || ''), null, { timeout: 5000 });
  await sleep(400);
  const tick = await host.evaluate(() => window.__airgameHost.tick);
  ok('Host inicia la partida y simula ticks', tick > 0, `tick=${tick}`);

  /* ---------------- 8) Mando: guardar ICE y regenerar respuesta ---------------- */
  await ctl.evaluate(() => { document.querySelector('#ice-mode').closest('details').open = true; window.scrollTo(0, 0); });
  await ctl.selectOption('#ice-mode', 'stun');
  await ctl.fill('#ice-stun', 'stun:stun.example.org:3478');
  await ctl.click('#btn-save-ice');
  await ctl.waitForFunction(() => /Guardado/i.test(document.querySelector('#ice-status')?.textContent || ''), null, { timeout: 3000 });
  const ctlIceSaved = await ctl.evaluate(() => JSON.parse(localStorage.getItem('airgame_ice_config_v1') || '{}'));
  ok('Mando guarda configuracion ICE en localStorage', ctlIceSaved.mode === 'stun' && ctlIceSaved.stunUrl === 'stun:stun.example.org:3478', JSON.stringify({ mode: ctlIceSaved.mode }));

  await ctl.click('#btn-regen-answer');
  await ctl.waitForFunction((prev) => {
    const v = document.querySelector('#answer-text')?.value || '';
    return v.length > 50 && v !== prev;
  }, answer1, { timeout: 15000 });
  const answer2 = await ctl.locator('#answer-text').inputValue();
  ok('Regenerar respuesta reutiliza la oferta original y produce una respuesta nueva', answer2 !== answer1 && (await decode(answer2)).kind === 'answer');

  /* ---------------- 9) Host regenera oferta; mando pega la nueva y reconecta ---------------- */
  await host.click('[data-pair-generate="P3"]');
  await host.waitForFunction((prev) => {
    const v = document.querySelector('#pair-offer-text-P3')?.value || '';
    return v.length > 50 && v !== prev;
  }, offer1, { timeout: 15000 });
  const offer2 = await host.locator('#pair-offer-text-P3').inputValue();
  ok('Host regenera oferta para P3', offer2 !== offer1);

  await ctl.evaluate(() => { document.querySelector('#offer-input').closest('details').open = true; });
  await ctl.fill('#offer-input', offer2);
  await ctl.click('#btn-accept-offer');
  await ctl.waitForFunction((prev) => {
    const v = document.querySelector('#answer-text')?.value || '';
    return v.length > 50 && v !== prev;
  }, answer2, { timeout: 15000 });
  const answer3 = await ctl.locator('#answer-text').inputValue();
  ok('Mando pega nueva oferta y genera nueva respuesta', answer3 !== answer2 && (await decode(answer3)).kind === 'answer');

  await applyAnswer('P3', answer3);
  await ctl.waitForFunction(() => /Conectado/i.test(document.querySelector('#status')?.textContent || ''), null, { timeout: 10000 });
  ok('Reconexion con nueva respuesta se completa', true);

  // El mando que reconecta debe volver a mover al jugador (seq reiniciado en host al aplicar respuesta).
  await ctl.evaluate(() => { window.scrollTo(0, document.body.scrollHeight); });
  await holdAction(ctl, 'right');
  let pressed2 = null;
  try {
    await host.waitForFunction(() => window.__airgameHost.inputs.get('P3')?.right === true, null, { timeout: 3000 });
    pressed2 = await host.evaluate(() => window.__airgameHost.inputs.get('P3'));
  } catch {}
  await releaseAction(ctl);
  ok('Input del mando reconectado vuelve a llegar al host', !!pressed2?.right, JSON.stringify(pressed2 && { right: pressed2.right, seq: pressed2.seq }));

  /* ---------------- 10) Siguiente mando: P4 ---------------- */
  await host.click('#btn-add-controller');
  await waitOffer(host, 'P4');
  const offerP4 = await host.locator('#pair-offer-text-P4').inputValue();
  ok('Agregar mando toma el siguiente slot libre (P4)', (await decode(offerP4)).kind === 'offer');

  /* ---------------- 11) ICE TURN: metadata publica sin credenciales ---------------- */
  await host.evaluate(() => { window.scrollTo(0, 0); });
  await host.selectOption('#ice-mode', 'turn');
  await sleep(100);
  await host.fill('#ice-stun', 'stun:stun.example.org:3478');
  await host.fill('#ice-turn-url', 'turn:turn.example.org:3478');
  await host.fill('#ice-turn-user', 'usuario-secreto');
  await host.fill('#ice-turn-pass', 'clave-super-secreta');
  await host.click('#btn-save-ice');
  await host.waitForFunction(() => /Guardado/i.test(document.querySelector('#ice-status')?.textContent || ''), null, { timeout: 3000 });
  const turnOfferPrev = await host.locator('#pair-offer-text-P4').inputValue();
  await host.click('[data-pair-generate="P4"]');
  await host.waitForFunction(({ prev }) => {
    const v = document.querySelector('#pair-offer-text-P4')?.value || '';
    return v.length > 50 && v !== prev;
  }, { prev: turnOfferPrev }, { timeout: 15000 });
  const turnOffer = await host.locator('#pair-offer-text-P4').inputValue();
  const turnInfo = await decode(turnOffer);
  ok('Oferta en modo TURN anuncia modo y STUN publico', turnInfo.ice?.mode === 'turn' && turnInfo.ice?.turn === true && turnInfo.ice?.stun?.includes('stun:stun.example.org:3478'), JSON.stringify(turnInfo.ice));
  ok('Oferta TURN nunca incluye usuario/contrasena', !turnOffer.includes('usuario-secreto') && !turnOffer.includes('clave-super-secreta') && !turnOffer.includes('turn.example.org'));

  // Un mando con ICE en LAN que recibe oferta TURN debe avisar antes de regenerar.
  const warnCtx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const warnCtl = watch(await warnCtx.newPage(), 'warn-ctl');
  await warnCtl.goto(namedLink(await getLink(host, 'P4'), 'Tito'), { waitUntil: 'domcontentloaded' });
  await warnCtl.waitForFunction(() => (document.querySelector('#answer-text')?.value || '').length > 50, null, { timeout: 15000 });
  const warnText = await warnCtl.locator('#pair-status').innerText();
  ok('Mando sin TURN configurado avisa que la oferta pide TURN', /TURN/i.test(warnText), warnText);
  await warnCtx.close();

  // Restaurar host a LAN y regenerar oferta limpia para el flujo de portada.
  await host.selectOption('#ice-mode', 'lan');
  await host.click('#btn-save-ice');
  await host.waitForFunction(() => /Guardado/i.test(document.querySelector('#ice-status')?.textContent || ''), null, { timeout: 3000 });
  const lanOfferPrev = await host.locator('#pair-offer-text-P4').inputValue();
  await host.click('[data-pair-generate="P4"]');
  await host.waitForFunction(({ prev }) => {
    const v = document.querySelector('#pair-offer-text-P4')?.value || '';
    return v.length > 50 && v !== prev;
  }, { prev: lanOfferPrev }, { timeout: 15000 });
  const linkP4 = await getLink(host, 'P4');
  const hostStored = await host.evaluate(() => JSON.parse(localStorage.getItem('airgame_ice_config_v1') || '{}'));
  ok('Host restaura ICE a LAN', hostStored.mode === 'lan' && (await decode(await host.locator('#pair-offer-text-P4').inputValue())).ice?.mode === 'lan');

  /* ---------------- 12) Portada: pegar enlace del host y entrar como mando ---------------- */
  const landingCtlCtx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const landing2 = watch(await landingCtlCtx.newPage(), 'landing2');
  await landing2.goto(`${BASE}/index.html`, { waitUntil: 'networkidle' });

  // Enlace invalido -> error visible
  await landing2.fill('#offer', 'https://example.com/juego');
  await landing2.fill('#name', 'Luis');
  await landing2.click('#join-form button[type=submit]');
  await sleep(200);
  const joinErr = await landing2.evaluate(() => ({
    hidden: document.querySelector('#join-err')?.hidden,
    text: document.querySelector('#join-err')?.textContent,
    path: location.pathname,
  }));
  ok('Portada rechaza enlace sin oferta', joinErr.hidden === false && /oferta/i.test(joinErr.text || '') && joinErr.path.endsWith('index.html'), joinErr.text);

  // Enlace valido -> controller con nombre y oferta en hash
  await landing2.fill('#offer', linkP4);
  await landing2.fill('#name', 'Luis');
  await landing2.click('#join-form button[type=submit]');
  await landing2.waitForFunction(() => location.pathname.endsWith('controller.html'), null, { timeout: 10000 });
  await landing2.waitForFunction(() => (document.querySelector('#answer-text')?.value || '').length > 50, null, { timeout: 15000 });
  const landingNav = await landing2.evaluate(() => ({
    name: document.querySelector('#player-name')?.textContent,
    hashOk: location.hash.startsWith('#o=m1.'),
    answerLen: (document.querySelector('#answer-text')?.value || '').length,
  }));
  ok('Portada lleva al mando con nombre y oferta en #o=', landingNav.name === 'Luis' && landingNav.hashOk && landingNav.answerLen > 50, JSON.stringify(landingNav));
  await landingCtlCtx.close();

  /* ---------------- Errores JS ---------------- */
  const realErrors = errors.filter((e) => !/favicon\.ico/i.test(e));
  ok('Sin errores JS en host, mando y portada', realErrors.length === 0, realErrors.slice(0, 3).join(' | '));

  await hostCtx.close();
  await ctlCtx.close();

  const failed = results.filter((r) => !r.pass);
  console.log(`\n${results.length - failed.length}/${results.length} checks OK`);
  exitCode = failed.length ? 1 : 0;
} catch (err) {
  console.error('E2E abortado:', err);
  console.error('Errores de pagina capturados:', errors.slice(0, 5));
  exitCode = 1;
} finally {
  await browser.close().catch(() => {});
  if (serverProc) {
    try { serverProc.kill(); } catch {}
  }
}
process.exit(exitCode);
