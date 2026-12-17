// Phone-sized, dark-mode screenshots of the production build: node scripts/screenshots.ts out/
import { execFileSync, spawn } from 'node:child_process';
import puppeteer from 'puppeteer-core';
const server = spawn('npx', ['vite', 'preview', '--port', '4180', '--strictPort'], { stdio: 'pipe' });
await new Promise<void>(res => server.stdout.on('data', (d: Buffer) => d.toString().includes('4180') && res()));
const browser = await puppeteer.launch({ executablePath: process.env.CHROME ?? execFileSync('sh', ['-c', 'command -v chromium || command -v google-chrome']).toString().trim(), headless: true, args: ['--no-sandbox'] });
try {
  const page = await browser.newPage();
  await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  await page.emulateMediaFeatures([{ name: 'prefers-color-scheme', value: 'dark' }]);
  await page.goto('http://localhost:4180/', { waitUntil: 'networkidle0' });
  await page.waitForFunction(() => document.querySelector('#status')?.textContent === '');
  await (await page.$('#file') as any).uploadFile('test-maps/1797529047.png', 'test-maps/1797529094.png');
  await page.waitForFunction(() => document.querySelectorAll('.card.done').length === 2, { timeout: 30000 });
  await new Promise(r => setTimeout(r, 300));
  await page.screenshot({ path: process.argv[2] + '/mobile1.png' });
  await page.evaluate(() => window.scrollTo(0, 99999));
  await page.$eval('.side', e => e.scrollIntoView());
  await page.screenshot({ path: process.argv[2] + '/mobile2.png', fullPage: true });
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
  console.log('horizontal overflow:', overflow);
} finally { await browser.close(); server.kill(); }
