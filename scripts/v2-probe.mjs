import { chromium } from 'playwright-core';
import { mkdir } from 'node:fs/promises';
import path from 'node:path';

const outDir = path.resolve('docs/screenshots');
await mkdir(outDir, { recursive: true });
const executablePath = `${process.env.HOME}/Library/Caches/ms-playwright/chromium-1155/chrome-mac/Chromium.app/Contents/MacOS/Chromium`;
const browser = await chromium.launch({ executablePath, headless: true, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
const errors = [];
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
page.on('pageerror', (e) => errors.push(`pageerror ${e.message}`));
try {
  await page.goto('http://127.0.0.1:5173/', { waitUntil: 'networkidle' });
  await page.waitForSelector('canvas', { timeout: 30000 });
  await page.waitForTimeout(3000);
  console.log('loaded, errors so far', errors.length, errors.slice(0, 4));
  await page.locator('[data-node-id="furnace.cooling"] .tree-labels').click();
  await page.waitForTimeout(800);
  await page.getByRole('button', { name: '单块水道检视', exact: true }).click();
  await page.waitForTimeout(2200);
  console.log('modal kind', await page.locator('[data-testid="component3d-modal"]').getAttribute('data-kind'));
  const canv = page.locator('[data-testid="stave-canvas-wrap"] canvas');
  console.log('stave canvas', await canv.count(), await canv.boundingBox());
  await page.screenshot({ path: path.join(outDir, 'v2-stave-section.png') });
  await page.getByRole('button', { name: '外壳半透明透视' }).click();
  await page.waitForTimeout(600);
  await page.screenshot({ path: path.join(outDir, 'v2-stave-ghost.png') });
  await page.getByRole('button', { name: '纵向三维剖开' }).click();
  await page.waitForTimeout(400);
  await page.locator('.component3d-modal .icon-btn').click();
  await page.waitForTimeout(400);
  // open tuyere from tree
  await page.locator('[data-node-id="tuyere.01"] .tree-labels').click().catch(async () => {
    await page.locator('[data-node-id="tuyere.all"] .tree-labels').click();
  });
  await page.waitForTimeout(700);
  console.log('selected', await page.locator('.selected-title').innerText());
  await page.getByRole('button', { name: '独立拆解检视', exact: true }).click();
  await page.waitForTimeout(2200);
  console.log('modal kind', await page.locator('[data-testid="component3d-modal"]').getAttribute('data-kind'));
  const dbg = await page.evaluate(() => window.__inspectorDebug);
  console.log('debug', dbg?.partCount, dbg?.explode, dbg?.centers?.slice(0, 2));
  await page.screenshot({ path: path.join(outDir, 'v2-tuyere-42.png') });
  if (dbg?.centers?.length) {
    const d0 = dbg.centers.reduce((s, c) => s + Math.hypot(...c), 0);
    await page.locator('[data-testid="tuyere-explode-range"]').fill('100');
    await page.waitForTimeout(800);
    const dbg1 = await page.evaluate(() => window.__inspectorDebug);
    const d1 = dbg1.centers.reduce((s, c) => s + Math.hypot(...c), 0);
    console.log('explode centers sum', d0, '->', d1, 'explode', dbg1.explode);
    await page.screenshot({ path: path.join(outDir, 'v2-tuyere-100.png') });
  }
  console.log('errors', errors.length, errors.slice(0, 12));
} catch (error) {
  console.error('PROBE FAILED', error);
  await page.screenshot({ path: path.join(outDir, 'v2-probe-error.png') });
  console.log('errors', errors);
  process.exitCode = 1;
} finally {
  await browser.close();
}
