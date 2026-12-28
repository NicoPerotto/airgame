// Genera las capturas de cada juego (img/games/<id>.jpg) renderizando el juego real
// en la pantalla del host, con algunos ticks de simulación para que se vea en movimiento.
// Uso: npm run screens   (usa el mismo Playwright que el E2E)
import { chromium } from 'playwright';
import { spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import path from 'node:path';

const PORT = Number(process.env.SCREENS_PORT || 8098);
const BASE = `http://localhost:${PORT}`;
const OUT = path.resolve('img/games');
mkdirSync(OUT, { recursive: true });

const server = spawn(process.execPath, ['tools/serve.mjs', '.', String(PORT)], { stdio: 'ignore' });
await new Promise((r) => setTimeout(r, 800));

const browser = await chromium.launch({ headless: true });
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  await page.goto(`${BASE}/host.html?debug=1`);
  await page.waitForFunction(() => window.__airgameHost?.roomCode && window.__airgameHost?.game, null, { timeout: 45000 });

  const ids = await page.evaluate(async () => (await import('/js/registry.js')).GAME_LIST.map((g) => g.id));
  for (const id of ids) {
    await page.evaluate(async (gid) => {
      const reg = await import('/js/registry.js');
      const def = await reg.loadGameModule(gid);
      const slots = ['P1', 'P2', 'P3', 'P4'].slice(0, def.maxPlayers);
      def.activeSlots = slots;
      def.state = def.create();
      for (let t = 0; t < 240; t++) {
        const inputs = {};
        for (const s of slots) {
          inputs[s] = { axisX: Math.sin(t / 30 + s.length) * 0.8, axisY: Math.cos(t / 40) * 0.4, actionA: t % 17 === 0, actionB: false, start: false };
        }
        def.update({ dt: 1 / 60, tick: t, inputs, emit() {} });
      }
      window.__host.state.game = def;
      window.__host.renderGame();
      document.querySelector('#host-app').dataset.mode = 'play';
    }, id);
    await page.locator('#game-canvas').screenshot({ path: path.join(OUT, `${id}.jpg`), type: 'jpeg', quality: 82 });
    console.log('captura', id);
  }
} finally {
  await browser.close();
  server.kill();
}
