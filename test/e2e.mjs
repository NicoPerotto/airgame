// E2E con Playwright: host (TV) + mandos (celulares) emparejados por sala PeerJS.
// Requiere internet: la señalización usa el servidor público de PeerJS.
// Uso: npm run test:e2e   (o BASE=http://localhost:8080 npm run test:e2e si ya hay un servidor)
import { chromium } from 'playwright';
import { spawn } from 'node:child_process';

const PORT = Number(process.env.E2E_PORT || 8099);
const BASE = process.env.BASE || `http://localhost:${PORT}`;
const TIMEOUT = 45000;

let server = null;
if (!process.env.BASE) {
  server = spawn(process.execPath, ['tools/serve.mjs', '.', String(PORT)], { stdio: 'ignore' });
  await new Promise((r) => setTimeout(r, 800));
}

const results = [];
function check(name, ok, detail = '') {
  results.push({ name, ok: !!ok });
  console.log(`${ok ? 'OK  ' : 'FAIL'} ${name}${detail ? ' — ' + detail : ''}`);
}

const browser = await chromium.launch({ headless: true, args: ['--use-fake-ui-for-media-stream'] });
const pageErrors = [];
const newPage = async () => {
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  page.on('pageerror', (e) => pageErrors.push(String(e)));
  return { ctx, page };
};

try {
  /* ---------- Host ---------- */
  const host = await newPage();
  await host.page.goto(`${BASE}/host.html?debug=1`);
  await host.page.waitForFunction(() => window.__airgameHost?.roomCode, null, { timeout: TIMEOUT });
  const code = await host.page.evaluate(() => window.__airgameHost.roomCode);
  check('la pantalla abre una sala con codigo de 6 caracteres', /^[A-Z2-9]{6}$/.test(code), code);
  check('la tarjeta de sala muestra el codigo con guion', (await host.page.textContent('.room-code')).includes('-'));
  check('el selector trae los 28 juegos', (await host.page.locator('#game-select option').count()) === 29);

  /* ---------- Mando 1 entra con el codigo ---------- */
  const c1 = await newPage();
  await c1.page.goto(`${BASE}/controller.html?name=Ana#r=${code}`);
  await c1.page.waitForSelector('#name-form:not([hidden])', { timeout: TIMEOUT });
  await c1.page.click('#name-form button[type=submit]');
  await c1.page.waitForSelector('#play-area:not([hidden])', { timeout: TIMEOUT });
  check('el mando muestra su entrada con el nombre precargado y entra con Entrar', true);
  await host.page.waitForFunction(() => window.__airgameHost.players.get('P1')?.connected, null, { timeout: TIMEOUT });
  check('el primer mando recibe P1', await host.page.evaluate(() => window.__airgameHost.players.get('P1')?.name === 'Ana'));

  /* ---------- Mando 2 ---------- */
  const c2 = await newPage();
  await c2.page.goto(`${BASE}/controller.html?name=Beto#r=${code}`);
  await c2.page.waitForSelector('#name-form:not([hidden])', { timeout: TIMEOUT });
  await c2.page.click('#name-form button[type=submit]');
  await c2.page.waitForSelector('#play-area:not([hidden])', { timeout: TIMEOUT });
  await host.page.waitForFunction(() => window.__airgameHost.players.get('P2')?.connected, null, { timeout: TIMEOUT });
  check('el segundo mando recibe P2', await host.page.evaluate(() => window.__airgameHost.players.get('P2')?.name === 'Beto'));

  /* ---------- Juego: los 15 arrancan ---------- */
  // Con 2 mandos arrancan los 24 juegos salvo "pato", que pide 3 (minPlayers 3):
  // ese debe negarse a arrancar y avisar, no quedar corriendo.
  const ids = await host.page.$$eval('#game-select option', (opts) => opts.map((o) => o.value));
  let ok14 = 0;
  for (const id of ids) {
    const started = await host.page.evaluate(async (gid) => {
      const s = window.__airgameHost;
      s.gameId = gid;
      await window.__host.startGame(); // carga bajo demanda: espera a que el juego esté listo
      return s.running && s.game?.id === gid;
    }, id);
    const expected = id !== 'pato';
    if (started === expected) ok14++;
  }
  check('con 2 mandos arrancan 15 juegos y "pato" se niega (pide 3)', ok14 === ids.length, `${ok14}/${ids.length}`);
  await host.page.evaluate(() => { window.__host.state.running = false; window.__host.state.gameId = 'pong'; });

  /* ---------- Reconexion: Ana vuelve a su mismo slot ---------- */
  await c1.ctx.close();
  await host.page.waitForFunction(() => window.__airgameHost.players.get('P1')?.connected === false, null, { timeout: TIMEOUT });
  check('al cerrar el mando, su slot queda libre', true);
  const c1b = await newPage();
  await c1b.page.goto(`${BASE}/controller.html?name=Ana#r=${code}`);
  await c1b.page.waitForSelector('#name-form:not([hidden])', { timeout: TIMEOUT });
  await c1b.page.click('#name-form button[type=submit]');
  await c1b.page.waitForSelector('#play-area:not([hidden])', { timeout: TIMEOUT });
  await host.page.waitForFunction(() => window.__airgameHost.players.get('P1')?.connected, null, { timeout: TIMEOUT });
  check('el mando que reconecta recupera su slot P1', true);
  await c1b.ctx.close();

  /* ---------- Landing: codigo invalido y enlace valido ---------- */
  const landing = await newPage();
  await landing.page.goto(`${BASE}/index.html`);
  await landing.page.fill('#room', 'XX');
  await landing.page.fill('#name', 'Caro');
  await landing.page.click('#join-form button[type=submit]');
  const errShown = await landing.page.isVisible('#join-err');
  check('la portada rechaza un codigo invalido', errShown);
  await landing.page.fill('#room', code.slice(0, 3) + '-' + code.slice(3));
  await landing.page.click('#join-form button[type=submit]');
  await landing.page.waitForURL(/controller\.html\?name=Caro#r=/, { timeout: TIMEOUT });
  check('la portada lleva al mando con el codigo y el nombre', true);
  await landing.ctx.close();

  /* ---------- Errores de JS ---------- */
  check('sin errores de JavaScript en las paginas', pageErrors.length === 0, pageErrors.slice(0, 3).join(' | '));
} catch (err) {
  check('la suite termina sin excepciones', false, String(err?.message || err));
} finally {
  await browser.close();
  if (server) server.kill();
}

const failed = results.filter((r) => !r.ok).length;
console.log(`\n${results.length - failed}/${results.length} checks OK`);
process.exit(failed ? 1 : 0);
