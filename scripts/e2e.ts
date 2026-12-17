// End-to-end smoke test against the production build in headless Chromium.
//   npm run build && node scripts/e2e.ts [--shot out/e2e.png]
//   E2E_URL=https://sadneo.github.io/elin-treasure/ node scripts/e2e.ts   (test a deployed site)
// Serves dist/ with `vite preview`, uploads screenshots, sets a start tile, waits for the route,
// checks results against test-maps/answers.json and that no request leaves the origin.
import { execFileSync, spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import puppeteer from 'puppeteer-core';

const PORT = 4179;
const shotPath = process.argv.includes('--shot') ? process.argv[process.argv.indexOf('--shot') + 1] : null;
const chrome = process.env.CHROME ?? execFileSync('sh', ['-c', 'command -v chromium || command -v google-chrome || command -v chrome']).toString().trim();
const answers = JSON.parse(readFileSync('test-maps/answers.json', 'utf8')).maps as Record<string, { tile: [number, number] }>;
const files = ['1797529117.png', '1797529100.png', '1797529087.png', '1797529022.png'];

const URL_ = process.env.E2E_URL ?? `http://localhost:${PORT}/`;
const origin = new URL(URL_).origin;
const server = process.env.E2E_URL ? null : spawn('npx', ['vite', 'preview', '--port', String(PORT), '--strictPort'], { stdio: 'pipe' });
if (server) await new Promise<void>((res, rej) => {
  server.stdout.on('data', (d: Buffer) => d.toString().includes(String(PORT)) && res());
  server.on('exit', c => rej(new Error(`preview exited ${c}`)));
});

let failed = false;
const fail = (msg: string) => { console.error('FAIL', msg); failed = true; };
const browser = await puppeteer.launch({ executablePath: chrome, headless: true, args: ['--no-sandbox'] });
try {
  const page = await browser.newPage();
  await page.setViewport({ width: 1400, height: 900 });
  const external: string[] = [];
  page.on('request', r => { if (!r.url().startsWith(origin) && !r.url().startsWith('data:') && !r.url().startsWith('blob:')) external.push(r.url()); });
  const errors: string[] = [];
  page.on('pageerror', e => errors.push(String(e)));
  page.on('console', m => m.type() === 'error' && errors.push(m.text()));

  const t0 = Date.now();
  await page.goto(URL_, { waitUntil: 'networkidle0' });
  await page.waitForFunction(() => document.querySelector('#status')?.textContent === '', { timeout: 15000 });
  console.log(`ready in ${Date.now() - t0} ms`);

  const input = await page.$('#file');
  await (input as any).uploadFile(...files.map(f => `test-maps/${f}`));
  await page.waitForFunction((n: number) => document.querySelectorAll('.card.done, .card.error').length === n, { timeout: 30000 }, files.length);
  const cards = await page.$$eval('.card', els => els.map(e => ({ name: e.querySelector('.name')?.textContent, tile: e.querySelector('.tile b')?.textContent, conf: e.querySelector('.badge')?.textContent, err: e.querySelector('.warn')?.textContent })));
  for (const c of cards) {
    const exp = answers[`${c.name}.png`]?.tile;
    const ok = !exp || c.tile === `${exp[0]}, ${exp[1]}`;
    console.log(`${ok ? 'ok  ' : 'BAD '} ${c.name}: tile ${c.tile} (${c.conf ?? c.err})${exp ? ` expected ${exp}` : ''}`);
    if (!ok) fail(`${c.name} located at ${c.tile}, expected ${exp}`);
  }

  // Reset the view, then click the map at tile (60,60) to set the start.
  await page.click('#zoom-fit');
  const box = (await (await page.$('#map'))!.boundingBox())!;
  const scale = Math.min(box.width / 3072, box.height / 2688);
  await page.mouse.click(box.x + (box.width - 3072 * scale) / 2 + 60.5 * 24 * scale, box.y + (box.height - 2688 * scale) / 2 + 60.5 * 24 * scale);
  await page.waitForFunction(() => document.querySelector('#route h2')?.textContent?.includes('total'), { timeout: 15000 });
  const start = await page.$eval('#route .steps li', e => e.textContent);
  if (!start?.includes('(60, 60)')) fail(`start tile: ${start}`);
  console.log('route:', (await page.$eval('#route', e => e.textContent))?.replace(/\s+/g, ' ').trim());

  if (shotPath) {
    await page.screenshot({ path: shotPath });
    console.log(`screenshot ${shotPath}`);
  }
  if (external.length) fail(`external requests: ${external.join(', ')}`);
  if (errors.length) fail(`page errors: ${errors.join(' | ')}`);
} finally {
  await browser.close();
  server?.kill();
}
if (failed) process.exit(1);
console.log('e2e passed');
