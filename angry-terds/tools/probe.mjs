import fs from 'node:fs';
import { startServer, launch, openPage, errorsOf, imageStats } from './lib/browser.mjs';
const srv = await startServer();
for (const [backend, force] of [['webgl', 'webgl'], ['webgl', ''], ['webgpu', '']]) {
  const t0 = Date.now();
  let browser;
  try {
    browser = await launch(backend);
    const { page, logs } = await openPage(browser, { width: 640, height: 400 });
    await page.goto(`${srv.origin}/tools/probe.html?force=${force}`);
    const res = await page.evaluate(() => window.__probe);
    const png = await page.screenshot();
    const name = `artifacts/probe/probe-${backend}-${force || 'auto'}.png`;
    fs.writeFileSync(name, png);
    console.log(backend, force || 'auto', JSON.stringify(res), JSON.stringify(await imageStats(page, png)), 'errors:', JSON.stringify(errorsOf(logs).slice(0, 3)), 'warn:', JSON.stringify(logs.filter(l => l.type === 'warning').slice(0, 3)), (Date.now() - t0) + 'ms');
  } catch (e) { console.log(backend, force, 'FAILED', String(e).slice(0, 400)); }
  finally { if (browser) await browser.close(); }
}
await srv.close();
