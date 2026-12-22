import { chromium } from 'playwright';
import { spawn } from 'node:child_process';
import { decodePayload } from '../js/net/codec.js';

/* ------------------------------------------------------------------ */
/* Servidor estatico de desarrollo (solo si no se pasa BASE externa)  */
/* ------------------------------------------------------------------ */
const EXTERNAL_BASE = process.env.BASE || '';
const PORT = Number(process.env.E2E_PORT || 8099);
const BASE = EXTERNAL_BASE || `http://localhost:${PORT}`;
let serverProc = null;

if (!EXTERNAL_BASE) {
  serverProc = spawn(process.execPath, ['tools/serve.mjs', '.', String(PORT)], {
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

  const decode = async (text) => decodePayload(text);
  const namedLink = (link, name) => {
    const u = new URL(link);
    u.searchParams.set('name', name);
    return u.toString();
  };
  const getLink = (page) => page.evaluate(() => document.querySelector('#pair-link')?.href || '');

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

  /* ---------------- 2) Host: carga, defaults y opciones plegadas ---------------- */
  const host = watch(await hostCtx.newPage(), 'host');
  await host.goto(`${BASE}/host.html?debug=1`, { waitUntil: 'domcontentloaded' });
  await host.waitForSelector('#btn-add-controller', { timeout: 10000 });

  const waitOffer = (prev = '') => host.waitForFunction(
    (p) => {
      const v = document.querySelector('#pair-offer-text')?.value || '';
      const qr = document.querySelector('#pair-qr');
      return v.length > 50 && v !== p && !!qr && qr.width === qr.height && qr.width > 50;
    },
    prev,
    { timeout: 15000 },
  );
  const waitPairingClosed = () => host.waitForFunction(() => {
    const card = document.querySelector('#pair-card');
    const add = document.querySelector('#btn-add-controller');
    return !card && !!add && add.style.display !== 'none';
  }, null, { timeout: 5000 });
  const applyAnswer = async (slot, answer) => {
    await host.fill('#pair-answer', answer);
    await host.click('#btn-apply-answer');
    await host.waitForFunction(
      (s) => window.__airgameHost?.players.get(s)?.connected === true,
      slot,
      { timeout: 15000 },
    );
  };
  const setHostOptionsOpen = async (open) => {
    const isOpen = await host.evaluate(() => document.querySelector('#options')?.open === true);
    if (isOpen !== open) await host.click('#options > summary');
    await host.waitForFunction((v) => document.querySelector('#options')?.open === v, open, { timeout: 3000 });
  };
  const holdAction = async (page, action) => {
    const btn = page.locator(`[data-action="${action}"]`);
    const box = await btn.boundingBox();
    if (!box) throw new Error('No se encontro el boton ' + action);
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
  };
  const releaseAction = async (page) => { await page.mouse.up(); };

  const hostInit = await host.evaluate(() => {
    const app = document.querySelector('.host-app');
    return {
      iceMode: document.querySelector('#ice-mode')?.value,
      stunDisabled: document.querySelector('#ice-stun')?.disabled,
      localPlayers: document.querySelector('#local-players')?.value,
      players: window.__airgameHost?.players?.size,
      slots: document.querySelectorAll('#slots-grid .slot').length,
      oldPlayersPanel: !!document.querySelector('#players'),
      optionsOpen: document.querySelector('#options')?.open,
      scrollOk: document.documentElement.scrollHeight <= innerHeight + 1 && document.body.scrollHeight <= innerHeight + 1,
      appFit: !!app && app.scrollHeight <= app.clientHeight + 1 && app.getBoundingClientRect().bottom <= innerHeight + 1,
    };
  });
  ok('Host carga con ICE por defecto en LAN (sin STUN)', hostInit.iceMode === 'lan' && hostInit.stunDisabled === true);
  ok('Host por defecto sin jugadores locales (0)', hostInit.localPlayers === '0' && hostInit.players === 0 && hostInit.slots === 4, `local=${hostInit.localPlayers}`);
  ok('Host simplificado: sin panel #players y opciones plegadas', !hostInit.oldPlayersPanel && hostInit.optionsOpen === false);
  ok('Host entra sin scroll en 1280x960', hostInit.scrollOk && hostInit.appFit);

  /* ---------------- 3) Asistente unico: oferta P1 ---------------- */
  await host.click('#btn-add-controller');
  await waitOffer();
  const offer1 = await host.locator('#pair-offer-text').inputValue();
  const link1 = await getLink(host);
  const offer1Data = await decode(offer1);
  const pairInfo = await host.evaluate(() => {
    const card = document.querySelector('#pair-card');
    const qr = document.querySelector('#pair-qr');
    const slot = document.querySelector('#slots-grid .slot.pairing');
    const app = document.querySelector('.host-app');
    const r = card?.getBoundingClientRect();
    return {
      cards: document.querySelectorAll('.pair-card').length,
      qrReady: (qr?.width || 0) > 0,
      pairingSlot: window.__airgameHost?.pairSlot,
      slotMarked: !!slot && /P1/.test(slot.textContent || ''),
      fits: !!r && r.bottom <= innerHeight && r.right <= innerWidth,
      scrollOk: document.documentElement.scrollHeight <= innerHeight + 1 && (app?.scrollHeight || 0) <= (app?.clientHeight || 0) + 1,
    };
  });
  ok('Conectar mando abre un unico asistente para P1', pairInfo.cards === 1 && pairInfo.pairingSlot === 'P1' && pairInfo.slotMarked, JSON.stringify({ slot: pairInfo.pairingSlot, cards: pairInfo.cards }));
  ok('Agregar mando genera oferta valida', offer1Data.kind === 'offer' && offer1Data.type === 'offer' && offer1Data.sdp.includes('v=0'), `offer=${offer1.length} chars`);
  ok('Oferta incluye enlace con #o= y QR dibujado', link1.includes('#o=') && pairInfo.qrReady);
  ok('Oferta LAN no lleva servidores STUN/TURN', offer1Data.ice?.mode === 'lan' && offer1Data.ice?.turn === false && (offer1Data.ice?.stun || []).length === 0, JSON.stringify(offer1Data.ice));
  ok('Host con asistente abierto sigue sin scroll', pairInfo.scrollOk && pairInfo.fits);

  /* ---------------- 4) Mando P1: pantalla de conexion ---------------- */
  const ctl = watch(await ctlCtx.newPage(), 'ctl');
  await ctl.goto(namedLink(link1, 'Ana'), { waitUntil: 'domcontentloaded' });
  await ctl.waitForFunction(() => (document.querySelector('#answer-text')?.value || '').length > 50, null, { timeout: 15000 });
  await ctl.waitForFunction(() => (document.querySelector('#answer-qr')?.width || 0) > 0, null, { timeout: 5000 }).catch(() => {});
  const answer1 = await ctl.locator('#answer-text').inputValue();
  const answer1Data = await decode(answer1);
  const ctlInit = await ctl.evaluate(() => {
    const pair = document.querySelector('#pair-panel');
    const play = document.querySelector('#play-area');
    const app = document.querySelector('#app');
    const wrap = document.querySelector('#answer-wrap');
    const ta = document.querySelector('#answer-text');
    const pr = pair?.getBoundingClientRect();
    return {
      name: document.querySelector('#player-name')?.textContent,
      hasSala: /\bSala\b/.test(document.body.innerText),
      iceMode: document.querySelector('#ice-mode')?.value,
      qrW: document.querySelector('#answer-qr')?.width || 0,
      regen: !!document.querySelector('#btn-regen-answer'),
      pairVisible: !!pair && !pair.hidden,
      playHidden: !!play && play.hidden,
      answerHiddenAttr: ta?.hidden,
      wrapVisible: !!wrap && !wrap.hidden,
      dialogClosed: document.querySelector('#options-dialog')?.open === false,
      scrollOk: document.documentElement.scrollHeight <= innerHeight + 1 && document.body.scrollHeight <= innerHeight + 1,
      appFit: !!app && app.scrollHeight <= app.clientHeight + 1,
      panelFits: !!pr && pr.bottom <= innerHeight && pr.right <= innerWidth,
    };
  });
  ok('Mando muestra nombre del jugador y quita etiqueta Sala', ctlInit.name === 'Ana' && ctlInit.hasSala === false, ctlInit.name);
  ok('Mando arranca en pantalla de conexion (sin controles de juego)', ctlInit.pairVisible && ctlInit.playHidden && ctlInit.answerHiddenAttr === true);
  ok('Mando genera respuesta con su nombre, QR y regenerar', answer1Data.kind === 'answer' && answer1Data.name === 'Ana' && ctlInit.qrW > 0 && ctlInit.regen && ctlInit.wrapVisible, `answer=${answer1.length} chars`);
  ok('Mando con ICE en LAN por defecto', ctlInit.iceMode === 'lan');
  ok('Mando en conexion entra sin scroll en 390x844', ctlInit.scrollOk && ctlInit.appFit && ctlInit.panelFits && ctlInit.dialogClosed);

  /* ---------------- 5) Host aplica respuesta y conecta P1 ---------------- */
  await applyAnswer('P1', answer1);
  await ctl.waitForFunction(() => document.querySelector('#my-slot')?.textContent === 'P1', null, { timeout: 10000 });
  await ctl.waitForFunction(() => document.querySelector('#pair-panel')?.hidden === true && document.querySelector('#play-area')?.hidden === false, null, { timeout: 10000 });
  await waitPairingClosed();
  await host.waitForFunction(() => window.__airgameHost.players.get('P1')?.route === 'local', null, { timeout: 8000 }).catch(() => {});
  await ctl.waitForFunction(() => /local/.test(document.querySelector('#route-label')?.textContent || ''), null, { timeout: 8000 }).catch(() => {});

  const hostConn = await host.evaluate(() => {
    const p = window.__airgameHost.players.get('P1');
    const slot = [...document.querySelectorAll('#slots-grid .slot.ok')].find((el) => /P1/.test(el.textContent || ''));
    return {
      name: p?.name,
      connected: p?.connected,
      source: p?.source,
      route: p?.route,
      slotText: slot?.innerText || '',
      status: document.querySelector('#status')?.textContent || '',
    };
  });
  ok('Host conecta P1, muestra nombre y ruta local', hostConn.connected && hostConn.source === 'remote' && hostConn.name === 'Ana' && hostConn.route === 'local' && /Ana/.test(hostConn.slotText) && /local/i.test(hostConn.slotText) && /P1 conectado/i.test(hostConn.status || ''), JSON.stringify(hostConn));

  const ctlConn = await ctl.evaluate(() => {
    const app = document.querySelector('#app');
    const play = document.querySelector('#play-area');
    const foot = document.querySelector('.foot')?.getBoundingClientRect();
    const controls = document.querySelector('.controls')?.getBoundingClientRect();
    const stage = document.querySelector('.stage')?.getBoundingClientRect();
    return {
      slot: document.querySelector('#my-slot')?.textContent,
      status: document.querySelector('#status')?.textContent,
      route: document.querySelector('#route-label')?.textContent,
      dot: document.querySelector('#conn-dot')?.className,
      playVisible: !!play && !play.hidden,
      pairHidden: document.querySelector('#pair-panel')?.hidden === true,
      scrollOk: document.documentElement.scrollHeight <= innerHeight + 1 && document.body.scrollHeight <= innerHeight + 1,
      appFit: !!app && app.scrollHeight <= app.clientHeight + 1,
      footBottom: foot?.bottom || 0,
      controlsH: controls?.height || 0,
      stageH: stage?.height || 0,
    };
  });
  ok('Mando muestra slot P1, ruta local y pantalla de juego', ctlConn.slot === 'P1' && /Conectado/i.test(ctlConn.status || '') && ctlConn.dot === 'dot on' && ctlConn.route.includes('local') && ctlConn.playVisible && ctlConn.pairHidden, JSON.stringify({ slot: ctlConn.slot, route: ctlConn.route }));
  ok('Mando en juego entra sin scroll en 390x844', ctlConn.scrollOk && ctlConn.appFit && ctlConn.footBottom <= 844 + 1 && ctlConn.controlsH > 0 && ctlConn.stageH >= 110, `stage=${Math.round(ctlConn.stageH)} controls=${Math.round(ctlConn.controlsH)}`);

  await sleep(350);
  const canvasOk = await ctl.evaluate(() => {
    const c = document.querySelector('#game-canvas');
    if (!c || !c.width || !c.height) return { ok: false };
    const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
    let lit = 0;
    for (let i = 3; i < d.length; i += 4 * 53) if (d[i] > 0) lit++;
    return { ok: lit > 0, w: c.width, h: c.height, lit };
  });
  ok('Mando recibe snapshot y dibuja el canvas', canvasOk.ok, `${canvasOk.w}x${canvasOk.h}`);

  /* ---------------- 6) Input tactil llega al host ---------------- */
  await holdAction(ctl, 'right');
  let pressed = null;
  try {
    await host.waitForFunction(() => window.__airgameHost.inputs.get('P1')?.right === true, null, { timeout: 3000 });
    pressed = await host.evaluate(() => window.__airgameHost.inputs.get('P1'));
  } catch {}
  ok('Boton derecho del mando llega al host (pulsado)', !!pressed?.right, JSON.stringify(pressed && { right: pressed.right, axisX: pressed.axisX, seq: pressed.seq }));
  await releaseAction(ctl);
  let released = null;
  try {
    await host.waitForFunction(() => window.__airgameHost.inputs.get('P1')?.right === false, null, { timeout: 3000 });
    released = await host.evaluate(() => window.__airgameHost.inputs.get('P1'));
  } catch {}
  ok('Boton derecho se libera en el host', released && released.right === false && released.axisX === 0, JSON.stringify(released && { right: released.right, axisX: released.axisX }));

  /* ---------------- 7) Sin segundo jugador, Pong no inicia ---------------- */
  await host.click('#btn-start');
  const blocked = await host.evaluate(() => ({
    status: document.querySelector('#status')?.textContent || '',
    cls: document.querySelector('#status')?.className || '',
    running: window.__airgameHost.running,
  }));
  ok('Con 1 jugador Pong no inicia y pide otro mando o teclado', blocked.running === false && /Faltan jugadores/i.test(blocked.status) && /err/.test(blocked.cls), blocked.status);

  /* ---------------- 8) Segundo mando: P2 ---------------- */
  await host.click('#btn-add-controller');
  await waitOffer(offer1);
  const offerP2 = await host.locator('#pair-offer-text').inputValue();
  const linkP2 = await getLink(host);
  const p2Init = await host.evaluate(() => ({
    slot: window.__airgameHost.pairSlot,
    cards: document.querySelectorAll('.pair-card').length,
  }));
  ok('Siguiente mando toma P2 y reemplaza el asistente', p2Init.slot === 'P2' && p2Init.cards === 1 && (await decode(offerP2)).kind === 'offer', JSON.stringify(p2Init));

  const ctl2Ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const ctl2 = watch(await ctl2Ctx.newPage(), 'ctl2');
  await ctl2.goto(namedLink(linkP2, 'Beto'), { waitUntil: 'domcontentloaded' });
  await ctl2.waitForFunction(() => (document.querySelector('#answer-text')?.value || '').length > 50, null, { timeout: 15000 });
  const answerP2 = await ctl2.locator('#answer-text').inputValue();
  const answerP2Data = await decode(answerP2);
  ok('Segundo mando genera respuesta con su nombre', answerP2Data.kind === 'answer' && answerP2Data.name === 'Beto');
  await applyAnswer('P2', answerP2);
  await ctl2.waitForFunction(() => document.querySelector('#my-slot')?.textContent === 'P2' && document.querySelector('#play-area')?.hidden === false, null, { timeout: 10000 });
  await waitPairingClosed();

  /* ---------------- 9) Iniciar juego con 2 mandos ---------------- */
  await host.click('#btn-start');
  await host.waitForFunction(() => /Jugando/i.test(document.querySelector('#status')?.textContent || ''), null, { timeout: 5000 });
  let tick = 0;
  try {
    await host.waitForFunction(() => window.__airgameHost?.tick > 0, null, { timeout: 3000 });
    tick = await host.evaluate(() => window.__airgameHost.tick);
  } catch {}
  ok('Host inicia la partida con 2 mandos y simula ticks', tick > 0, `tick=${tick}`);
  await sleep(1700);
  const afterPing = await host.evaluate(() => ({
    status: document.querySelector('#status')?.textContent || '',
    running: window.__airgameHost.running,
  }));
  ok('El ping de los mandos no pisa el estado de la partida', afterPing.running && /Jugando/i.test(afterPing.status), afterPing.status);

  /* ---------------- 10) Mando: dialogo de opciones, ICE y regenerar ---------------- */
  await ctl.click('#btn-options');
  await ctl.waitForFunction(() => document.querySelector('#options-dialog')?.open === true, null, { timeout: 3000 });
  const dlgInfo = await ctl.evaluate(() => ({
    open: document.querySelector('#options-dialog')?.open === true,
    hasOfferDetails: !!document.querySelector('#offer-details'),
    hasRegen: !!document.querySelector('#btn-regen-answer'),
    hasIce: !!document.querySelector('#ice-mode'),
    playStillVisible: document.querySelector('#play-area')?.hidden === false,
  }));
  ok('Boton Opciones abre dialogo con oferta manual, regenerar e ICE', dlgInfo.open && dlgInfo.hasOfferDetails && dlgInfo.hasRegen && dlgInfo.hasIce && dlgInfo.playStillVisible);

  await ctl.click('#ice-details > summary');
  await ctl.waitForFunction(() => document.querySelector('#ice-details')?.open === true, null, { timeout: 3000 });
  await ctl.selectOption('#ice-mode', 'stun');
  await ctl.fill('#ice-stun', 'stun:stun.example.org:3478');
  await ctl.click('#btn-save-ice');
  await ctl.waitForFunction(() => /Guardado/i.test(document.querySelector('#ice-status')?.textContent || ''), null, { timeout: 3000 });
  const ctlIceSaved = await ctl.evaluate(() => JSON.parse(localStorage.getItem('airgame_ice_config_v1') || '{}'));
  ok('Mando guarda configuracion ICE en localStorage', ctlIceSaved.mode === 'stun' && ctlIceSaved.stunUrl === 'stun:stun.example.org:3478', JSON.stringify({ mode: ctlIceSaved.mode }));

  await ctl.click('#btn-regen-answer');
  await ctl.waitForFunction((prev) => {
    const v = document.querySelector('#answer-text')?.value || '';
    const dlg = document.querySelector('#options-dialog');
    const pair = document.querySelector('#pair-panel');
    return v.length > 50 && v !== prev && dlg?.open === false && pair?.hidden === false;
  }, answer1, { timeout: 20000 });
  const answer2 = await ctl.locator('#answer-text').inputValue();
  const regenInfo = await ctl.evaluate(() => ({
    pairVisible: document.querySelector('#pair-panel')?.hidden === false,
    playHidden: document.querySelector('#play-area')?.hidden === true,
    dialogClosed: document.querySelector('#options-dialog')?.open === false,
  }));
  ok('Regenerar respuesta cierra dialogo, vuelve a conexion y produce respuesta nueva', answer2 !== answer1 && (await decode(answer2)).kind === 'answer' && regenInfo.pairVisible && regenInfo.playHidden && regenInfo.dialogClosed);

  await host.waitForFunction(() => {
    const p = window.__airgameHost.players.get('P1');
    return !!p && p.connected === false && !document.querySelector('#pair-card');
  }, null, { timeout: 8000 });

  /* ---------------- 11) Host regenera oferta; mando pega la nueva ---------------- */
  await host.click('#btn-add-controller');
  await waitOffer(offer1);
  const offerP1b = await host.locator('#pair-offer-text').inputValue();
  const slotP1b = await host.evaluate(() => window.__airgameHost.pairSlot);
  ok('Host reabre asistente para P1 tras perder conexion', slotP1b === 'P1' && (await decode(offerP1b)).kind === 'offer', `slot=${slotP1b}`);

  await host.click('#btn-regen-offer');
  await host.waitForFunction((prev) => {
    const v = document.querySelector('#pair-offer-text')?.value || '';
    return v.length > 50 && v !== prev;
  }, offerP1b, { timeout: 15000 });
  const offerP1c = await host.locator('#pair-offer-text').inputValue();
  ok('Host regenera la oferta del asistente activo', offerP1c !== offerP1b);

  await ctl.click('#btn-options');
  await ctl.waitForFunction(() => document.querySelector('#options-dialog')?.open === true, null, { timeout: 3000 });
  await ctl.click('#offer-details > summary');
  await ctl.waitForFunction(() => document.querySelector('#offer-details')?.open === true, null, { timeout: 3000 });
  await ctl.fill('#offer-input', offerP1c);
  await ctl.click('#btn-accept-offer');
  await ctl.waitForFunction((prev) => {
    const v = document.querySelector('#answer-text')?.value || '';
    return v.length > 50 && v !== prev && document.querySelector('#options-dialog')?.open === false;
  }, answer2, { timeout: 20000 });
  const answer3 = await ctl.locator('#answer-text').inputValue();
  ok('Mando pega nueva oferta en Opciones y genera nueva respuesta', answer3 !== answer2 && (await decode(answer3)).kind === 'answer');

  await applyAnswer('P1', answer3);
  await ctl.waitForFunction(() => document.querySelector('#my-slot')?.textContent === 'P1' && document.querySelector('#play-area')?.hidden === false && /Conectado/i.test(document.querySelector('#status')?.textContent || ''), null, { timeout: 10000 });
  await waitPairingClosed();
  ok('Reconexion de P1 con nueva respuesta se completa', true);

  await holdAction(ctl, 'right');
  let pressed2 = null;
  try {
    await host.waitForFunction(() => window.__airgameHost.inputs.get('P1')?.right === true, null, { timeout: 3000 });
    pressed2 = await host.evaluate(() => window.__airgameHost.inputs.get('P1'));
  } catch {}
  await releaseAction(ctl);
  try { await host.waitForFunction(() => window.__airgameHost.inputs.get('P1')?.right === false, null, { timeout: 2000 }); } catch {}
  ok('Input del mando reconectado vuelve a llegar al host', !!pressed2?.right, JSON.stringify(pressed2 && { right: pressed2.right, seq: pressed2.seq }));

  /* ---------------- 12) ICE TURN: metadata publica y aviso en mando ---------------- */
  await setHostOptionsOpen(true);
  await host.selectOption('#ice-mode', 'turn');
  await sleep(100);
  await host.fill('#ice-stun', 'stun:stun.example.org:3478');
  await host.fill('#ice-turn-url', 'turn:turn.example.org:3478');
  await host.fill('#ice-turn-user', 'usuario-secreto');
  await host.fill('#ice-turn-pass', 'clave-super-secreta');
  await host.click('#btn-save-ice');
  await host.waitForFunction(() => /Guardado/i.test(document.querySelector('#ice-status')?.textContent || ''), null, { timeout: 3000 });
  await setHostOptionsOpen(false);

  await host.click('#btn-add-controller');
  await waitOffer(offerP1c);
  const turnOffer = await host.locator('#pair-offer-text').inputValue();
  const turnSlot = await host.evaluate(() => window.__airgameHost.pairSlot);
  const linkP3 = await getLink(host);
  const turnInfo = await decode(turnOffer);
  ok('Asistente toma P3 en modo TURN y anuncia modo y STUN publico', turnSlot === 'P3' && turnInfo.ice?.mode === 'turn' && turnInfo.ice?.turn === true && turnInfo.ice?.stun?.includes('stun:stun.example.org:3478'), JSON.stringify(turnInfo.ice));
  ok('Oferta TURN nunca incluye usuario/contrasena', !turnOffer.includes('usuario-secreto') && !turnOffer.includes('clave-super-secreta') && !turnOffer.includes('turn.example.org'));

  const warnCtx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const warnCtl = watch(await warnCtx.newPage(), 'warn-ctl');
  await warnCtl.goto(namedLink(linkP3, 'Tito'), { waitUntil: 'domcontentloaded' });
  await warnCtl.waitForFunction(() => (document.querySelector('#answer-text')?.value || '').length > 50, null, { timeout: 15000 });
  await warnCtl.waitForFunction(() => /TURN/i.test(document.querySelector('#pair-status')?.textContent || ''), null, { timeout: 5000 });
  const warnText = await warnCtl.locator('#pair-status').innerText();
  ok('Mando sin TURN configurado avisa que la oferta pide TURN', /TURN/i.test(warnText), warnText);
  await warnCtx.close();

  await setHostOptionsOpen(true);
  await host.selectOption('#ice-mode', 'lan');
  await host.click('#btn-save-ice');
  await host.waitForFunction(() => /Guardado/i.test(document.querySelector('#ice-status')?.textContent || ''), null, { timeout: 3000 });
  await setHostOptionsOpen(false);
  const turnOfferPrev = await host.locator('#pair-offer-text').inputValue();
  await host.click('#btn-regen-offer');
  await host.waitForFunction((prev) => {
    const v = document.querySelector('#pair-offer-text')?.value || '';
    return v.length > 50 && v !== prev;
  }, turnOfferPrev, { timeout: 15000 });
  const lanOffer = await host.locator('#pair-offer-text').inputValue();
  const hostStored = await host.evaluate(() => ({
    cfg: JSON.parse(localStorage.getItem('airgame_ice_config_v1') || '{}'),
    scrollOk: document.documentElement.scrollHeight <= innerHeight + 1,
  }));
  ok('Host restaura ICE a LAN y regenera oferta limpia', hostStored.cfg.mode === 'lan' && (await decode(lanOffer)).ice?.mode === 'lan' && hostStored.scrollOk);

  /* ---------------- 13) Portada: pegar enlace del host y entrar como mando ---------------- */
  const landingCtlCtx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const landing2 = watch(await landingCtlCtx.newPage(), 'landing2');
  await landing2.goto(`${BASE}/index.html`, { waitUntil: 'networkidle' });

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

  await landing2.fill('#offer', linkP3);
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

  /* ---------------- 14) Teclado local opcional (sin celulares) ---------------- */
  const kbCtx = await browser.newContext({ viewport: { width: 1280, height: 960 } });
  const kbHost = watch(await kbCtx.newPage(), 'kb-host');
  await kbHost.goto(`${BASE}/host.html?game=pong&debug=1`, { waitUntil: 'domcontentloaded' });
  await kbHost.waitForSelector('#btn-add-controller', { timeout: 10000 });
  await kbHost.click('#options > summary');
  await kbHost.waitForFunction(() => document.querySelector('#options')?.open === true, null, { timeout: 3000 });
  await kbHost.selectOption('#local-players', '2');
  await kbHost.click('#options > summary');
  await kbHost.waitForFunction(() => document.querySelector('#options')?.open === false, null, { timeout: 3000 });
  const kbInfo = await kbHost.evaluate(() => ({
    slots: [...document.querySelectorAll('#slots-grid .slot.ok')].map((x) => x.innerText),
    hintHidden: document.querySelector('#keyboard-hint')?.hidden,
    localCount: [...window.__airgameHost.players.values()].filter((p) => p.source === 'local' && p.connected).length,
    scrollOk: document.documentElement.scrollHeight <= innerHeight + 1,
  }));
  ok('Teclado local opcional activa P1/P2 y permite jugar sin celulares', kbInfo.localCount === 2 && kbInfo.slots.length === 2 && kbInfo.slots.every((t) => /teclado/i.test(t)) && kbInfo.hintHidden === false && kbInfo.scrollOk, JSON.stringify({ local: kbInfo.localCount }));
  await kbHost.click('#btn-start');
  await kbHost.waitForFunction(() => /Jugando/i.test(document.querySelector('#status')?.textContent || ''), null, { timeout: 5000 });
  try {
    await kbHost.waitForFunction(() => window.__airgameHost?.tick > 0, null, { timeout: 3000 });
  } catch {}
  const kbRun = await kbHost.evaluate(() => ({ tick: window.__airgameHost.tick, running: window.__airgameHost.running }));
  ok('Partida con teclado local inicia y simula', kbRun.running && kbRun.tick > 0, `tick=${kbRun.tick}`);

  /* ---------------- 15) Los 15 juegos inician y simulan ---------------- */
  const gameList = await kbHost.evaluate(() => [...document.querySelectorAll('#game-select option')].map((o) => o.value));
  ok('El selector del host ofrece los 15 juegos', gameList.length === 15 && ['pong', 'bomberman', 'tanks', 'reflejos', 'tortugas', 'sillas', 'tiro', 'voleibol', 'baliza', 'esquiva', 'prisionero', 'hill', 'gusanos', 'simon', 'pato'].every((id) => gameList.includes(id)), gameList.join(','));
  let gamesOk = 0;
  const gamesFailed = [];
  for (const id of gameList) {
    await kbHost.evaluate((gid) => {
      const h = window.__airgameHost;
      for (const slot of ['P1', 'P2', 'P3', 'P4']) {
        if (!h.players.has(slot)) h.players.set(slot, { slot, playerId: `local-${slot}`, name: `Local ${slot}`, connected: true, source: 'local', rtt: null });
        else h.players.get(slot).connected = true;
      }
      document.querySelector('#game-select').value = gid;
      document.querySelector('#game-select').dispatchEvent(new Event('change'));
    }, id);
    await kbHost.click('#btn-start');
    try {
      await kbHost.waitForFunction(() => window.__airgameHost?.tick > 2, null, { timeout: 2500 });
      gamesOk++;
    } catch { gamesFailed.push(id); }
  }
  ok('Los 15 juegos simulan en el host sin errores', gamesOk === 15, `ok=${gamesOk} fallidos=${gamesFailed.join(',')}`);
  await kbCtx.close();

  /* ---------------- Errores JS ---------------- */
  const realErrors = errors.filter((e) => !/favicon\.ico/i.test(e));
  ok('Sin errores JS en host, mando y portada', realErrors.length === 0, realErrors.slice(0, 3).join(' | '));

  await hostCtx.close();
  await ctlCtx.close();
  await ctl2Ctx.close();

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
