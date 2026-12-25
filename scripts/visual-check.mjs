import { chromium } from 'playwright-core';
import { mkdir } from 'node:fs/promises';
import path from 'node:path';

const outDir = path.resolve('docs/screenshots');
await mkdir(outDir, { recursive: true });
const executablePath = process.env.CHROMIUM_PATH
  ?? `${process.env.HOME}/Library/Caches/ms-playwright/chromium-1155/chrome-mac/Chromium.app/Contents/MacOS/Chromium`;
const browser = await chromium.launch({
  executablePath,
  headless: true,
  args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
});
const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
const errors = [];
page.on('console', (msg) => {
  if (msg.type() === 'error') errors.push(`console: ${msg.text()}`);
});
page.on('pageerror', (err) => errors.push(`pageerror: ${err.message}`));
await page.goto('http://127.0.0.1:5173/', { waitUntil: 'networkidle' });
await page.waitForSelector('canvas', { timeout: 30000 });
await page.waitForTimeout(5000);
await page.screenshot({ path: path.join(outDir, '01-initial.png') });
console.log('title:', await page.title());
console.log('canvas:', await page.locator('canvas').count());
console.log('buttons:', await page.locator('button').count());
console.log('body snippet:', (await page.locator('body').innerText()).slice(0, 900).replace(/\n+/g, ' | '));
console.log('errors:', errors.length ? errors.join('\n') : 'none');
await browser.close();
