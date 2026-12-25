/**
 * V2 acceptance E2E: real feature checks against the running Vite app.
 * Covers view-mode transitions, section sliders and solid caps, true explosion
 * geometry, quality tiers, both interactive 3D inspector modals, validation report
 * and every export range (including a material-layer group and baked section GLB).
 */
import { chromium } from 'playwright-core';
import { validateBytes } from 'gltf-validator';
import { mkdir, readFile, stat } from 'node:fs/promises';
import path from 'node:path';

const outDir = path.resolve('docs/screenshots');
await mkdir(outDir, { recursive: true });
const baseUrl = process.env.BF_E2E_URL ?? 'http://127.0.0.1:5173/';
const executablePath = process.env.CHROMIUM_PATH
  ?? `${process.env.HOME}/Library/Caches/ms-playwright/chromium-1155/chrome-mac/Chromium.app/Contents/MacOS/Chromium`;
const browser = await chromium.launch({
  executablePath,
  headless: true,
  args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
});
const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1, acceptDownloads: true });
const page = await context.newPage();
const errors = [];
const warnings = [];
page.on('console', (msg) => { if (msg.type() === 'error') errors.push(`console: ${msg.text()}`); });
page.on('console', (msg) => { if (msg.type() === 'warning') warnings.push(msg.text()); });
page.on('pageerror', (err) => errors.push(`pageerror: ${err.message}`));

const checks = [];
let failure = null;
const check = (name, condition, detail = '') => {
  checks.push({ name, pass: Boolean(condition) });
  console.log(`${condition ? 'PASS' : 'FAIL'}  ${name}${detail ? `  [${detail}]` : ''}`);
  if (!condition) throw new Error(`check failed: ${name}${detail ? ` (${detail})` : ''}`);
};
const wait = (ms) => page.waitForTimeout(ms);
const shot = async (name) => {
  await page.screenshot({ path: path.join(outDir, name) });
  console.log('shot:', name);
};
const textOf = async (loc) => (await loc.innerText()).replace(/\s+/g, ' ').trim();
const activeMode = async () => textOf(page.locator('.mode-btn[aria-pressed="true"]'));
const openSection = async () => {
  if (!(await page.locator('.section-panel').count())) {
    await page.locator('button.top-btn').filter({ hasText: '剖切工具' }).click();
    await page.locator('.section-panel').waitFor({ state: 'visible' });
  }
};
const clickMode = async (label) => {
  await page.locator('.mode-btn').filter({ hasText: label }).click();
  await wait(900);
};

const glbInfo = async (file) => {
  const buf = await readFile(file);
  if (buf.toString('ascii', 0, 4) !== 'glTF') throw new Error(`${file}: bad GLB magic`);
  if (buf.readUInt32LE(4) !== 2 || buf.readUInt32LE(8) !== buf.length) throw new Error(`${file}: bad GLB header`);
  if (buf.readUInt32LE(16) !== 0x4e4f534a) throw new Error(`${file}: missing JSON chunk`);
  const chunkLen = buf.readUInt32LE(12);
  const json = JSON.parse(buf.toString('utf8', 20, 20 + chunkLen));
  const binHeader = 20 + chunkLen;
  const binLength = buf.readUInt32LE(binHeader);
  return { size: buf.length, json, bin: buf.subarray(binHeader + 8, binHeader + 8 + binLength) };
};
const triangleCount = (json) => {
  let tris = 0;
  for (const mesh of json.meshes ?? []) {
    for (const prim of mesh.primitives ?? []) {
      if (prim.indices !== undefined) tris += (json.accessors[prim.indices].count ?? 0) / 3;
      else if (prim.attributes?.POSITION !== undefined) tris += (json.accessors[prim.attributes.POSITION].count ?? 0) / 3;
    }
  }
  return Math.round(tris);
};
const modelInfo = (label, info) => {
  const { json, size } = info;
  const primitives = (json.meshes ?? []).reduce((sum, m) => sum + (m.primitives?.length ?? 0), 0);
  const tris = triangleCount(json);
  // Instanced equipment shares one glTF mesh across many nodes. Summing mesh
  // primitives once under-counts what is actually drawn; weight each mesh by the
  // number of nodes that reference it so "all" vs "section" exports are comparable.
  const meshTris = (json.meshes ?? []).map((mesh) => Math.round((mesh.primitives ?? []).reduce((sum, prim) => {
    const acc = json.accessors[prim.indices ?? prim.attributes.POSITION];
    return sum + (acc?.count ?? 0) / 3;
  }, 0)));
  const nodeTris = (json.nodes ?? []).reduce((sum, node) => sum + (node.mesh == null ? 0 : (meshTris[node.mesh] ?? 0)), 0);
  const names = (json.nodes ?? []).map((n) => n.name).filter(Boolean);
  console.log(`  model ${label}: ${(size / 1048576).toFixed(2)} MB | nodes=${json.nodes?.length ?? 0} meshes=${json.meshes?.length ?? 0} prims=${primitives} tris=${tris} nodeTris=${nodeTris} named=${names.length}`);
  if (!json.asset?.version?.startsWith('2') || !json.meshes?.length) throw new Error(`${label}: missing glTF 2.0 meshes`);
  if (json.meshes.some((m) => m.primitives.some((p) => p.mode !== undefined && p.mode !== 4))) throw new Error(`${label}: non-triangle primitive`);
  return { names, tris, nodeTris, primitives, json, size };
};

/**
 * Check a named layer mesh in a GLB for boundary edges. Wall layers in half/sector
 * views are rebuilt as closed wedge revolutions (their end faces live inside each
 * layer.* mesh, not in __section_caps), so every shared edge must occur exactly twice.
 */
const glbMeshBoundaryEdges = (info, nodeName) => {
  const { json, bin } = info;
  const nodeIndex = (json.nodes ?? []).findIndex((n) => n.name === nodeName);
  if (nodeIndex < 0) throw new Error(`${nodeName}: node not found in GLB`);
  const node = json.nodes[nodeIndex];
  let meshIndex = node.mesh;
  if (meshIndex == null) {
    const child = (node.children ?? []).map((i) => json.nodes[i]).find((n) => n.mesh != null);
    meshIndex = child?.mesh;
  }
  if (meshIndex == null) throw new Error(`${nodeName}: no mesh under node`);
  const readVec3 = (accessorIndex) => {
    const acc = json.accessors[accessorIndex];
    const view = json.bufferViews[acc.bufferView];
    const base = (view.byteOffset ?? 0) + (acc.byteOffset ?? 0);
    const stride = view.byteStride ?? 12;
    const out = [];
    for (let i = 0; i < acc.count; i += 1) {
      const o = base + i * stride;
      out.push([bin.readFloatLE(o), bin.readFloatLE(o + 4), bin.readFloatLE(o + 8)]);
    }
    return out;
  };
  const edges = new Map();
  let triangles = 0;
  for (const prim of json.meshes[meshIndex].primitives) {
    const pos = readVec3(prim.attributes.POSITION);
    let indices;
    if (prim.indices == null) indices = pos.map((_, i) => i);
    else {
      const acc = json.accessors[prim.indices];
      const view = json.bufferViews[acc.bufferView];
      const base = (view.byteOffset ?? 0) + (acc.byteOffset ?? 0);
      const bytes = acc.componentType === 5125 ? 4 : acc.componentType === 5123 ? 2 : 1;
      indices = [];
      for (let i = 0; i < acc.count; i += 1) {
        indices.push(bytes === 4 ? bin.readUInt32LE(base + i * bytes) : bytes === 2 ? bin.readUInt16LE(base + i * bytes) : bin.readUInt8(base + i * bytes));
      }
    }
    const q = pos.map((p) => p.map((v) => Math.round(v * 1000)).join(','));
    for (let i = 0; i + 2 < indices.length; i += 3) {
      triangles += 1;
      const tri = [indices[i], indices[i + 1], indices[i + 2]].map((v) => q[v]);
      for (let e = 0; e < 3; e += 1) {
        const a = tri[e];
        const b = tri[(e + 1) % 3];
        const key = a < b ? `${a}|${b}` : `${b}|${a}`;
        edges.set(key, (edges.get(key) ?? 0) + 1);
      }
    }
  }
  let boundary = 0;
  for (const count of edges.values()) if (count === 1) boundary += 1;
  return { triangles, boundaryEdges: boundary, edges: edges.size };
};

const downloadExport = async (label, file) => {
  const trigger = page.locator('.export-wrap > button.top-btn').first();
  await page.waitForFunction(() => {
    const b = document.querySelector('.export-wrap > button.top-btn');
    return Boolean(b) && !b.disabled;
  }, { timeout: 180000 });
  await trigger.click();
  const item = page.getByRole('menuitem').filter({ hasText: label });
  await item.waitFor({ state: 'visible' });
  const downloadPromise = page.waitForEvent('download', { timeout: 300000 });
  await item.click();
  const download = await downloadPromise;
  const savePath = `/tmp/${file}`;
  await download.saveAs(savePath);
  const s = await stat(savePath);
  await page.waitForFunction(() => {
    const b = document.querySelector('.export-wrap > button.top-btn');
    return Boolean(b) && !b.disabled;
  }, { timeout: 180000 });
  console.log(`download: ${label} -> ${download.suggestedFilename()} (${s.size} bytes)`);
  if (file.endsWith('.gltf')) return { savePath, size: s.size, json: JSON.parse(await readFile(savePath, 'utf8')) };
  if (file.endsWith('.glb')) return { savePath, ...(await glbInfo(savePath)) };
  const png = await readFile(savePath);
  if (png.readUInt32BE(0) !== 0x89504e47) throw new Error('PNG export: bad magic');
  return { savePath, size: s.size, png, json: null };
};
const validateExportedGlb = async (label, info) => {
  const report = await validateBytes(new Uint8Array(await readFile(info.savePath)), {
    uri: path.basename(info.savePath),
    maxIssues: 1000,
  });
  console.log(`  glTF Validator ${label}: errors=${report.issues.numErrors} warnings=${report.issues.numWarnings} infos=${report.issues.numInfos} triangles=${report.info.totalTriangleCount}`);
  return report;
};

const bboxOf = async (name) => page.evaluate((name) => {
  const scene = window.__viewportBridge?.scene;
  const object = scene?.getObjectByName(name);
  if (!object) return null;
  object.updateWorldMatrix(true, true);
  let min = [Infinity, Infinity, Infinity];
  let max = [-Infinity, -Infinity, -Infinity];
  let meshes = 0;
  object.traverse((child) => {
    if (!child.isMesh || !child.geometry?.attributes?.position) return;
    const pos = child.geometry.attributes.position;
    const e = child.matrixWorld.elements;
    for (let i = 0; i < pos.count; i += 1) {
      const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
      const tx = e[0] * x + e[4] * y + e[8] * z + e[12];
      const ty = e[1] * x + e[5] * y + e[9] * z + e[13];
      const tz = e[2] * x + e[6] * y + e[10] * z + e[14];
      if (tx < min[0]) min[0] = tx; if (tx > max[0]) max[0] = tx;
      if (ty < min[1]) min[1] = ty; if (ty > max[1]) max[1] = ty;
      if (tz < min[2]) min[2] = tz; if (tz > max[2]) max[2] = tz;
    }
    meshes += 1;
  });
  return { min, max, size: max.map((v, i) => v - min[i]), center: max.map((v, i) => (v + min[i]) / 2), meshes };
}, name);
const settleBBox = async (name, maxMs = 30000) => {
  let prev = await bboxOf(name);
  const started = Date.now();
  let stable = 0;
  while (Date.now() - started < maxMs) {
    await wait(450);
    const next = await bboxOf(name);
    // Software WebGL can occasionally skip a frame for >450ms; require three
    // identical readings so a frame gap is not mistaken for a settled animation.
    if (next && prev && Math.abs(next.size[0] - prev.size[0]) < 0.06 && Math.abs(next.center[1] - prev.center[1]) < 0.015) {
      stable += 1;
      if (stable >= 3) return next;
    } else {
      stable = 0;
    }
    prev = next;
  }
  return prev;
};
// Measure one complete composer frame, including shadow/outline passes. Reading
// `gl.info.render` directly with autoReset enabled only exposes the last pass.
const measureFrame = () => page.evaluate(async () => {
  const gl = window.__viewportBridge?.gl;
  if (!gl) return null;
  gl.info.autoReset = false;
  const measured = await new Promise((resolve) => requestAnimationFrame(() => {
    gl.info.reset();
    requestAnimationFrame(() => {
      const out = {
        calls: gl.info.render.calls,
        triangles: gl.info.render.triangles,
      };
      gl.info.autoReset = true;
      resolve(out);
    });
  }));
  return measured;
});
const sectionCapNames = () => page.evaluate(() => {
  const names = [];
  window.__viewportBridge?.scene?.getObjectByName('__section_caps')?.traverse((object) => {
    if (object.isMesh && object.name) names.push(object.name);
  });
  return names;
});
const waitFor = async (read, predicate, maxMs = 30000, interval = 500) => {
  const started = Date.now();
  let last = await read();
  while (!predicate(last) && Date.now() - started < maxMs) {
    await wait(interval);
    last = await read();
  }
  return last;
};
const setRange = async (locator, value) => {
  await locator.evaluate((el, value) => {
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
    setter.call(el, String(value));
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
  }, value);
};
const modalFrame = (dialog) => dialog.evaluate((el) => {
  let root = el;
  while (root.parentElement && root.parentElement !== document.body) root = root.parentElement;
  const rect = el.getBoundingClientRect();
  const stage = el.querySelector('.c3d-stage');
  return {
    portaledToBody: root.parentElement === document.body && root.id !== 'root',
    width: rect.width,
    height: rect.height,
    centered: Math.abs(rect.left - (window.innerWidth - rect.right)) < 2,
    canvasCount: stage ? stage.querySelectorAll('canvas').length : 0,
    stageSvgCount: stage ? stage.querySelectorAll('svg').length : 0,
  };
});
const hearthLayerNames = [
  'layer.hearth.steel_shell',
  'layer.hearth.ramming_fill',
  'layer.hearth.carbon_brick',
  'layer.hearth.ceramic_cup',
];
const hearthStaveRadial = () => page.evaluate(() => {
  const scene = window.__viewportBridge?.scene;
  let rows = 0, instances = 0, total = 0;
  scene?.traverse((object) => {
    if (!object.isInstancedMesh) return;
    const ids = object.userData?.instanceIds;
    if (!Array.isArray(ids) || !ids.some((id) => id.startsWith('stave.Stave_hearth_'))) return;
    rows += 1;
    const matrices = object.instanceMatrix.array;
    for (let i = 0; i < object.count; i += 1) {
      total += Math.hypot(matrices[i * 16 + 12], matrices[i * 16 + 14]);
      instances += 1;
    }
  });
  return { rows, instances, meanRadius: instances ? total / instances : 0 };
});

const begin = Date.now();
try {
  await page.goto(baseUrl, { waitUntil: 'networkidle' });
  await page.waitForSelector('canvas', { timeout: 30000 });
  await wait(3500);
  await shot('v2-final-01-initial.png');
  const deadIronVisible = await page.evaluate(() => {
    const object = window.__viewportBridge?.scene?.getObjectByName('furnace.deadIron');
    if (!object) return false;
    let cursor = object;
    while (cursor) {
      if (!cursor.visible) return false;
      cursor = cursor.parent;
    }
    return true;
  });
  check('default furnace interior is empty (dead-iron layer hidden)', deadIronVisible === false);

  // ---------- 0. Full-scene GPU budget & V2.1 scene anchors ----------
  // Count every draw in a complete frame (not just gl.info's default last-pass
  // snapshot): disable autoReset for one frame, reset counters, then read after
  // the composer/outline passes have all submitted their work.
  const renderBudget = await measureFrame();
  check('full-scene frame stays under 250 draw calls', renderBudget && renderBudget.calls > 0 && renderBudget.calls < 250, renderBudget ? `${renderBudget.calls} calls, ${renderBudget.triangles} tris` : 'bridge missing');
  const beltBounds = await bboxOf('belt.conveyor');
  check('inclined belt and trough-idler assembly sits above ground west of the furnace', beltBounds?.meshes > 0 && beltBounds.max[0] < -2 && beltBounds.min[1] > 10 && beltBounds.max[1] > 55,
    beltBounds ? `Xmax ${beltBounds.max[0].toFixed(2)}m · Ymin ${beltBounds.min[1].toFixed(2)}m · Ymax ${beltBounds.max[1].toFixed(2)}m` : 'belt.conveyor missing');
  // World-space visibility follows the real parent chain, matching what the GPU draws.
  const visibleParts = (names) => page.evaluate((names) => Object.fromEntries(names.map((name) => {
    const object = window.__viewportBridge?.scene?.getObjectByName(name);
    if (!object) return [name, { found: false, visible: false, meshes: 0, vertices: 0 }];
    let cursor = object;
    let visible = true;
    while (cursor) { if (!cursor.visible) { visible = false; break; } cursor = cursor.parent; }
    let meshes = 0;
    let vertices = 0;
    object.traverse((child) => {
      if (!child.isMesh || !child.geometry?.attributes?.position) return;
      meshes += 1;
      vertices += child.geometry.attributes.position.count;
    });
    return [name, { found: true, visible, meshes, vertices }];
  })), names);
  let parts = await visibleParts(['furnace.throat', 'layer.throat.steel_shell', 'layer.throat.refractory_brick', 'top.stockline']);
  check('V2.1 throat armor is a real dense suspended block assembly', parts['furnace.throat'].found && parts['furnace.throat'].visible && parts['furnace.throat'].vertices > 500,
    `${parts['furnace.throat'].vertices} vertices / ${parts['furnace.throat'].meshes} meshes`);
  await page.locator('[data-node-id="furnace.throat"] button[aria-label^="隐藏"]').click();
  await wait(500);
  const hiddenParts = await visibleParts(['furnace.throat', 'layer.throat.steel_shell', 'layer.throat.refractory_brick']);
  check('hiding throat armor removes only the armor; throat steel shell and brick stay visible', hiddenParts['furnace.throat'].visible === false
    && hiddenParts['layer.throat.steel_shell'].visible && hiddenParts['layer.throat.refractory_brick'].visible,
  JSON.stringify(hiddenParts));
  await page.locator('[data-node-id="furnace.throat"] button[aria-label^="显示"]').click();
  await wait(450);
  parts = await visibleParts(['furnace.throat']);
  check('throat armor can be shown again after hiding', parts['furnace.throat'].visible === true);
  const stocklinePart = (await visibleParts(['top.stockline']))['top.stockline'];
  check('V2.1 top stockline twin gauges exist as symmetric detailed meshes', stocklinePart.found && stocklinePart.meshes >= 2 && stocklinePart.vertices > 1000,
    `${stocklinePart.vertices} vertices / ${stocklinePart.meshes} meshes`);
  const stocklineRow = page.locator('[data-node-id="top.stockline"]');
  await stocklineRow.locator('.tree-labels').click();
  const cameraBeforeFocus = await page.evaluate(() => {
    const c = window.__viewportBridge?.camera;
    return c ? [c.position.x, c.position.y, c.position.z] : null;
  });
  await stocklineRow.getByRole('button', { name: '聚焦炉顶探尺与料线计' }).click();
  await wait(2400);
  const cameraAfterFocus = await page.evaluate(() => {
    const c = window.__viewportBridge?.camera;
    return c ? [c.position.x, c.position.y, c.position.z] : null;
  });
  const focusShift = cameraBeforeFocus && cameraAfterFocus ? Math.hypot(...cameraAfterFocus.map((v, i) => v - cameraBeforeFocus[i])) : 0;
  check('top stockline row is selectable and its focus control reframes the camera', focusShift > 5 && (await textOf(page.locator('.right-panel'))).includes('炉顶探尺与料线计'),
    `camera shifted ${focusShift.toFixed(1)}m`);
  await page.getByRole('button', { name: '重置视角' }).first().click();
  await wait(1500);

  // ---------- 1. View modes, layer tab, transitions ----------
  check('initial view mode is 完整外观', (await activeMode()) === '完整外观', await activeMode());
  await clickMode('透明分层');
  await wait(900);
  check('view mode switches to 透明分层', (await activeMode()) === '透明分层', await activeMode());
  const layerCards = page.locator('.layer-card');
  check('transparent layer tab lists 6 material systems', (await layerCards.count()) === 6, `${await layerCards.count()} cards`);
  check('layer tab reports 20 radial layers + 4 bottom layers', (await textOf(page.locator('.right-panel'))).includes('20 个径向壁层') && (await textOf(page.locator('.right-panel'))).includes('4 层炉底结构'));
  await shot('v2-final-02-layers.png');
  await clickMode('高炉本体');
  check('view mode switches to 高炉本体', (await activeMode()) === '高炉本体', await activeMode());
  await clickMode('完整外观');
  check('view mode returns to 完整外观', (await activeMode()) === '完整外观', await activeMode());

  // ---------- 2. Section tools: per-mode slider semantics & switching ----------
  await openSection();
  await page.locator('.section-panel').getByRole('button', { name: 'Y 水平', exact: true }).click();
  await wait(700);
  let sliders = page.locator('.section-panel input[type="range"]');
  check('Y 水平 mode exposes exactly one slider (Y only)', (await sliders.count()) === 1, `sliders=${await sliders.count()}`);
  check('Y 水平 slider label is Y 水平位置剖切位置', (await sliders.first().getAttribute('aria-label')) === 'Y 水平位置剖切位置');
  check('Y 水平 slider ceiling is 90.0 m (step 0.1)', (await sliders.first().getAttribute('max')) === '90' && (await sliders.first().getAttribute('step')) === '0.1', `max=${await sliders.first().getAttribute('max')}, step=${await sliders.first().getAttribute('step')}`);
  await setRange(sliders.first(), 90);
  await wait(800);
  check('Y 水平 slider accepts the 90.0 m ceiling', (await textOf(page.locator('.section-panel'))).includes('Y = 90.0 m'));
  await setRange(sliders.first(), 25);
  await wait(900);
  let sectionText = await textOf(page.locator('.section-panel'));
  check('Y 水平 slider updates clip readout to Y = 25.0 m', sectionText.includes('Y = 25.0 m') && sectionText.includes('Y 水平位置 25.00 m'), sectionText.slice(0, 160));
  await shot('v2-final-03-y25.png');
  await setRange(sliders.first(), 50);
  await wait(900);
  check('Y 水平 slider updates clip readout to Y = 50.0 m', (await textOf(page.locator('.section-panel'))).includes('Y = 50.0 m'));
  const y50Caps = await sectionCapNames();
  check('Y=50 horizontal cut seals both top hoppers with real vessel cap meshes', y50Caps.includes('cap.topvessel.leftHopper.y.3') && y50Caps.includes('cap.topvessel.rightHopper.y.3'),
    y50Caps.join(', '));
  await shot('v2-final-03b-y50.png');

  await page.locator('.section-panel').getByRole('button', { name: 'X 剖', exact: true }).click();
  await wait(700);
  sliders = page.locator('.section-panel input[type="range"]');
  check('X 剖 mode exposes exactly one slider (X only)', (await sliders.count()) === 1 && (await sliders.first().getAttribute('aria-label')) === 'X 平面位置剖切位置', `sliders=${await sliders.count()}`);
  await setRange(sliders.first(), 0);
  await wait(900);
  check('X=0 solid section readout active', (await textOf(page.locator('.section-panel'))).includes('X = 0.0 m'));
  await shot('v2-final-04-x0.png');
  await setRange(sliders.first(), 2);
  await wait(900);
  check('X=2 solid section readout active', (await textOf(page.locator('.section-panel'))).includes('X = 2.0 m'));
  const x2Caps = await sectionCapNames();
  check('X=2 solid cut includes all radial wall caps and the light-grey concrete foundation ring cap', x2Caps.includes('cap.foundation.ring.x') && x2Caps.filter((name) => name.startsWith('cap.wall.')).length >= 14,
    `${x2Caps.length} caps, foundation=${x2Caps.includes('cap.foundation.ring.x')}`);
  await shot('v2-final-04b-x2.png');

  await page.locator('.section-panel').getByRole('button', { name: 'Z 剖', exact: true }).click();
  await wait(700);
  sliders = page.locator('.section-panel input[type="range"]');
  check('Z 剖 mode exposes exactly one slider (Z only)', (await sliders.count()) === 1 && (await sliders.first().getAttribute('aria-label')) === 'Z 平面位置剖切位置', `sliders=${await sliders.count()}`);
  await setRange(sliders.first(), 0);
  await wait(900);
  check('Z=0 solid section readout active', (await textOf(page.locator('.section-panel'))).includes('Z = 0.0 m'));
  await shot('v2-final-05-z0.png');

  const topBefore = {
    leftHopper: await bboxOf('top.leftHopper'),
    rightHopper: await bboxOf('top.rightHopper'),
    riser1: await bboxOf('gas.riser.1'),
    riser4: await bboxOf('gas.riser.4'),
    hearthShell: await bboxOf('layer.hearth.steel_shell'),
    throatShell: await bboxOf('layer.throat.steel_shell'),
  };
  check('dual top hoppers are independent symmetric meshes on opposite sides', topBefore.leftHopper?.meshes === 1 && topBefore.rightHopper?.meshes === 1
    && Math.abs(topBefore.leftHopper.size[0] - topBefore.rightHopper.size[0]) < 0.01
    && Math.abs(topBefore.leftHopper.size[1] - topBefore.rightHopper.size[1]) < 0.01
    && Math.abs(topBefore.leftHopper.center[1] - topBefore.rightHopper.center[1]) < 0.01
    && Math.abs(topBefore.leftHopper.center[2] + topBefore.rightHopper.center[2]) < 0.01
    && topBefore.leftHopper.center[2] * topBefore.rightHopper.center[2] < 0,
  `left=${JSON.stringify(topBefore.leftHopper?.center)} right=${JSON.stringify(topBefore.rightHopper?.center)} size=${JSON.stringify(topBefore.leftHopper?.size)}`);
  await page.locator('.section-panel').getByRole('button', { name: '炉顶局部', exact: true }).click();
  await wait(900);
  check('炉顶局部 mode shows symmetric top cut readout and no sliders', (await textOf(page.locator('.section-panel'))).includes('仅炉顶双罐与中心喉管') && (await page.locator('.section-panel input[type="range"]').count()) === 0);
  const topCutCaps = await sectionCapNames();
  check('top local cut adds complementary caps on both hoppers, receiving, switch chute and throat pipe', ['receiving', 'switch', 'leftHopper', 'rightHopper', 'throatPipe'].every((key) => topCutCaps.includes(`cap.topvessel.${key}.x`)),
    topCutCaps.join(', '));
  const topCutState = await page.evaluate(() => {
    const scene = window.__viewportBridge?.scene;
    const inspect = (name) => {
      const object = scene?.getObjectByName(name);
      let meshes = 0, clippedMeshes = 0, planes = 0;
      object?.traverse((child) => {
        if (!child.isMesh) return;
        meshes += 1;
        const count = child.material?.clippingPlanes?.length ?? 0;
        planes += count;
        if (count > 0) clippedMeshes += 1;
      });
      return { found: Boolean(object), meshes, clippedMeshes, planes };
    };
    return Object.fromEntries(['top.leftHopper', 'top.rightHopper', 'top.throatPipe', 'top.receiving', 'gas.riser.1', 'gas.riser.4', 'layer.hearth.steel_shell', 'layer.throat.steel_shell'].map((name) => [name, inspect(name)]));
  });
  check('top local cut clips both hoppers, throat pipe and receiving face', topCutState['top.leftHopper'].clippedMeshes === 1 && topCutState['top.rightHopper'].clippedMeshes === 1
    && topCutState['top.throatPipe'].clippedMeshes === 1 && topCutState['top.receiving'].clippedMeshes > 0,
  JSON.stringify({ left: topCutState['top.leftHopper'], right: topCutState['top.rightHopper'], throat: topCutState['top.throatPipe'], receiving: topCutState['top.receiving'] }));
  check('top local cut leaves lower furnace shell and both risers unclipped', ['gas.riser.1', 'gas.riser.4', 'layer.hearth.steel_shell', 'layer.throat.steel_shell'].every((name) => topCutState[name].found && topCutState[name].planes === 0),
    JSON.stringify({ riser1: topCutState['gas.riser.1'].planes, riser4: topCutState['gas.riser.4'].planes, shell: topCutState['layer.hearth.steel_shell'].planes, throat: topCutState['layer.throat.steel_shell'].planes }));
  const topAfter = {
    riser1: await bboxOf('gas.riser.1'),
    hearthShell: await bboxOf('layer.hearth.steel_shell'),
    throatShell: await bboxOf('layer.throat.steel_shell'),
  };
  const bboxSame = (a, b) => a && b && [...a.size, ...a.center, ...a.min, ...a.max].every((value, index) => Math.abs(value - [...b.size, ...b.center, ...b.min, ...b.max][index]) < 0.01);
  check('top local cut preserves full lower shell and riser geometry without deformation', bboxSame(topBefore.riser1, topAfter.riser1) && bboxSame(topBefore.hearthShell, topAfter.hearthShell) && bboxSame(topBefore.throatShell, topAfter.throatShell));
  await shot('v2-final-06-topcut.png');
  await page.getByRole('button', { name: '切换到炉顶装料视角' }).click();
  await wait(1800);
  await shot('v2-final-06b-topcut-detail.png');
  await page.getByRole('button', { name: '重置视角' }).first().click();
  await wait(1500);
  check('reset after top cut returns to complete view and removes local clipping', (await activeMode()) === '完整外观' && await page.evaluate(() => {
    const scene = window.__viewportBridge?.scene;
    return ['top.leftHopper', 'top.rightHopper', 'top.throatPipe', 'top.receiving'].every((name) => {
      let planes = 0;
      scene?.getObjectByName(name)?.traverse((child) => { if (child.isMesh) planes += child.material?.clippingPlanes?.length ?? 0; });
      return planes === 0;
    });
  }));
  await openSection();

  await page.locator('.section-panel').getByRole('button', { name: '180° 半剖', exact: true }).click();
  await wait(1000);
  check('panel 180° 半剖 switches quick mode to 180° 半剖', (await activeMode()) === '180° 半剖', await activeMode());
  check('180° 半剖 exposes only angle slider', (await page.locator('.section-panel input[type="range"]').count()) === 1 && (await page.locator('.section-panel input[type="range"]').first().getAttribute('aria-label')) === '剖切起始方位剖切位置');
  await shot('v2-final-07-half.png');

  await page.locator('.section-panel').getByRole('button', { name: '90° 扇区', exact: true }).click();
  await wait(1000);
  check('panel 90° 扇区 switches quick mode to 90° 剖切', (await activeMode()) === '90° 剖切', await activeMode());
  check('90° 扇区 exposes angle + sweep sliders', (await page.locator('.section-panel input[type="range"]').count()) === 2);
  await shot('v2-final-08-sector.png');

  await page.locator('.section-panel').getByRole('button', { name: '关闭', exact: true }).click();
  await wait(1000);
  check('closing section from sector view returns view mode to 完整外观', (await activeMode()) === '完整外观', await activeMode());
  check('closed section panel shows empty hint', (await textOf(page.locator('.section-panel'))).includes('选择剖切方式以查看炉内径向结构与设备连接关系'));
  await page.getByRole('button', { name: '收起剖切工具' }).click();
  await wait(500);
  check('section panel collapses', (await page.locator('.section-panel').count()) === 0);

  // ---------- 3. Explosion: real geometry moves, slider, smooth reset ----------
  const baseline = await bboxOf('layer.hearth.steel_shell');
  console.log('baseline steel-shell bbox width/centerY:', baseline.size[0].toFixed(3), baseline.center[1].toFixed(3), `meshes=${baseline.meshes}`);
  const hearthBaseline = {};
  for (const name of hearthLayerNames) hearthBaseline[name] = await bboxOf(name);
  const staveBaseline = await hearthStaveRadial();
  await clickMode('爆炸拆解');
  const full = await settleBBox('layer.hearth.steel_shell', 35000);
  check('explosion panel visible with 100% / 85% / 65% defaults', (await page.locator('[data-testid="explosion-panel"]').isVisible()) && (await page.locator('.explosion-slider b').allTextContents()).join(',') === '100%,85%,65%', (await page.locator('.explosion-slider b').allTextContents()).join(','));
  check('exploded furnace splits into 4 radial petals and moves outward', full.meshes === 4 && full.size[0] > baseline.size[0] * 1.45, `width ${baseline.size[0].toFixed(2)} -> ${full.size[0].toFixed(2)}, meshes ${full.meshes}`);
  const hearthFull = {};
  for (const name of hearthLayerNames) hearthFull[name] = await bboxOf(name);
  check('explosion moves all four hearth wall layers into four radial petals', hearthLayerNames.every((name) => hearthFull[name]?.meshes === 4 && hearthFull[name].size[0] > hearthBaseline[name].size[0] * 1.3),
    hearthLayerNames.map((name) => `${name.split('.')[2]}:${hearthBaseline[name].size[0].toFixed(1)}→${hearthFull[name]?.size[0].toFixed(1)}`).join(', '));
  const staveFull = await hearthStaveRadial();
  check('hearth cooling staves also move outward during explosion', staveFull.rows === 3 && staveFull.instances >= 100 && staveFull.meanRadius > 5,
    `rows=${staveFull.rows} instances=${staveFull.instances} meanRadius=${staveBaseline.meanRadius.toFixed(2)}→${staveFull.meanRadius.toFixed(2)}`);
  const boshShellFull = await bboxOf('layer.bosh.steel_shell');
  const boshBrickFull = await bboxOf('layer.bosh.refractory_brick');
  check('exploded steel shell separates outside inner refractory/cooling layers', boshShellFull?.meshes === 4 && boshBrickFull?.meshes === 4 && boshShellFull.size[0] - boshBrickFull.size[0] > 5,
    `shell width=${boshShellFull?.size[0].toFixed(2)} brick width=${boshBrickFull?.size[0].toFixed(2)}`);
  // V2.1 gradient assertions use measured world-space bounds after the animation settles.
  const explodedBoxes = {
    top: await bboxOf('top_charging'),
    crane: await bboxOf('steel.crane'),
    throat: await bboxOf('layer.throat.steel_shell'),
    penthouse: await bboxOf('gas.penthouse'),
    stacks: await bboxOf('gas.stacks'),
    risers: await Promise.all([1, 2, 3, 4].map((i) => bboxOf(`gas.riser.${i}`))),
  };
  const boxesOverlap = (a, b) => Boolean(a && b) && [0, 1, 2].every((axis) => a.min[axis] < b.max[axis] && b.min[axis] < a.max[axis]);
  check('V2.1 exploded top-charging equipment stays below the crane underside and clear of all four risers',
    explodedBoxes.top?.max[1] < explodedBoxes.crane?.min[1] && explodedBoxes.top?.max[1] > explodedBoxes.throat?.max[1]
      && explodedBoxes.risers.every((riser) => riser && !boxesOverlap(explodedBoxes.top, riser)),
  `top Ymax ${explodedBoxes.top?.max[1].toFixed(2)}m < crane Ymin ${explodedBoxes.crane?.min[1].toFixed(2)}m; throat Ymax ${explodedBoxes.throat?.max[1].toFixed(2)}m`);
  const risersClearCrane = explodedBoxes.risers.every((riser) => riser && !boxesOverlap(explodedBoxes.crane, riser));
  const riserTop = Math.max(...explodedBoxes.risers.filter(Boolean).map((box) => box.max[1]));
  check('V2.1 explosion fans risers outside the crane and preserves stacked gas-vessel clearance',
    explodedBoxes.risers.filter(Boolean).length === 4 && risersClearCrane && riserTop < explodedBoxes.penthouse?.min[1] && explodedBoxes.penthouse?.max[1] < explodedBoxes.stacks?.min[1],
  `riser top ${riserTop.toFixed(2)}m < penthouse ${explodedBoxes.penthouse?.min[1].toFixed(2)}–${explodedBoxes.penthouse?.max[1].toFixed(2)}m < stacks Ymin ${explodedBoxes.stacks?.min[1].toFixed(2)}m; risers clear crane=${risersClearCrane}`);
  await shot('v2-final-09-exploded-100.png');

  await setRange(page.locator('[data-testid="explode-total"]'), 28);
  await wait(700);
  check('explosion total slider accepts 28%', (await page.locator('[data-testid="explode-total"]').inputValue()) === '28' && (await page.locator('.explosion-slider b').first().innerText()) === '28%');
  const partial = await settleBBox('layer.hearth.steel_shell', 30000);
  check('partial explosion stays between baseline and full separation', partial.size[0] < full.size[0] - 0.6 && partial.size[0] > baseline.size[0] + 1.0, `width ${partial.size[0].toFixed(2)}`);
  await shot('v2-final-10-exploded-28.png');

  await page.getByRole('button', { name: '一键平滑复原' }).click();
  await wait(500);
  check('one-click restore sets total slider to 0%', (await page.locator('[data-testid="explode-total"]').inputValue()) === '0');
  const restored = await waitFor(
    () => bboxOf('layer.hearth.steel_shell'),
    (b) => b.meshes === 1 && Math.abs(b.size[0] - baseline.size[0]) < 0.2,
    30000,
    500,
  );
  check('smooth restore returns split steel shell to a single exact assembled mesh', Math.abs(restored.size[0] - baseline.size[0]) < 0.2 && Math.abs(restored.center[1] - baseline.center[1]) < 0.08 && restored.meshes === 1, `width ${restored.size[0].toFixed(3)} vs ${baseline.size[0].toFixed(3)}, centerY ${restored.center[1].toFixed(3)} vs ${baseline.center[1].toFixed(3)}, meshes=${restored.meshes}`);
  const staveRestored = await waitFor(() => hearthStaveRadial(), (state) => state.meanRadius < 0.05, 30000, 500);
  check('smooth restore returns all hearth cooling staves to the assembled radius', staveRestored.rows === 3 && staveRestored.instances >= 100 && staveRestored.meanRadius < 0.05, `instances=${staveRestored.instances} meanRadius=${staveRestored.meanRadius.toFixed(3)}`);
  await shot('v2-final-11-exploded-restored.png');
  await clickMode('完整外观');
  await wait(700);
  check('leaving exploded mode clears explosion panel', (await page.locator('[data-testid="explosion-panel"]').count()) === 0);

  // ---------- 4. Quality tiers cycle ----------
  const qualityButton = page.getByRole('button', { name: /^模型精度：/ });
  check('quality starts at high', (await qualityButton.getAttribute('aria-label')).includes('高'));
  const highFrame = await measureFrame();
  await qualityButton.click();
  await wait(1100);
  check('quality cycles high -> medium', (await qualityButton.getAttribute('aria-label')).includes('中'), await qualityButton.getAttribute('aria-label'));
  const mediumFrame = await measureFrame();
  await qualityButton.click();
  await wait(1400);
  check('quality cycles medium -> low', (await qualityButton.getAttribute('aria-label')).includes('低'), await qualityButton.getAttribute('aria-label'));
  const lowFrame = await measureFrame();
  check('low quality rebuilds real lighter geometry: triangles drop by at least 30%', highFrame && mediumFrame && lowFrame
    && mediumFrame.triangles < highFrame.triangles && lowFrame.triangles < mediumFrame.triangles && lowFrame.triangles <= highFrame.triangles * 0.7,
  `${highFrame?.triangles} -> ${mediumFrame?.triangles} -> ${lowFrame?.triangles} tris (${lowFrame && highFrame ? ((1 - lowFrame.triangles / highFrame.triangles) * 100).toFixed(1) : '?'}% fewer)`);
  await shot('v2-final-12-quality-low.png');
  await qualityButton.click();
  await wait(1300);
  check('quality cycles low -> high', (await qualityButton.getAttribute('aria-label')).includes('高'), await qualityButton.getAttribute('aria-label'));
  const highAgainFrame = await measureFrame();
  check('restoring high quality restores the full triangle budget', highAgainFrame && highFrame && highAgainFrame.triangles >= highFrame.triangles * 0.95,
    `${lowFrame?.triangles} -> ${highAgainFrame?.triangles} tris`);

  // ---------- 5. Tree selection + both real Three.js inspector modals ----------
  // Earlier transparent-layer mode switched the inspector to its layer tab; open
  // the component tab first just like a reviewer inspecting an individual part.
  await page.getByRole('tab', { name: '构件属性' }).click();
  await wait(500);
  await page.locator('[data-node-id="furnace.cooling"] .tree-labels').click();
  await wait(900);
  let rightText = await textOf(page.locator('.right-panel'));
  check('tree selection updates inspector to 冷却壁 context', rightText.includes('冷却壁 · 516 块') && rightText.includes('单块水道检视') && rightText.includes('独立拆解检视'), rightText.slice(0, 110));
  await page.getByRole('button', { name: '单块水道检视', exact: true }).click();
  const staveDialog = page.getByRole('dialog', { name: '单块冷却壁三维内部水道检视' });
  await staveDialog.waitFor({ state: 'visible' });
  await wait(900);
  const staveFrame = await modalFrame(staveDialog);
  check('stave dialog is portaled to document.body at >=860px wide', staveFrame.portaledToBody && staveFrame.width >= 860, `${staveFrame.width.toFixed(1)}px`);
  check('stave 3D stage uses a WebGL canvas and no SVG fallback', staveFrame.canvasCount === 1 && staveFrame.stageSvgCount === 0, `canvas=${staveFrame.canvasCount} stageSvg=${staveFrame.stageSvgCount}`);
  await page.setViewportSize({ width: 1920, height: 1080 });
  await wait(600);
  const staveWideFrame = await modalFrame(staveDialog);
  check('stave dialog stays >=860px wide and centered at 1920x1080', staveWideFrame.width >= 860 && staveWideFrame.centered, `${staveWideFrame.width.toFixed(1)}px centered=${staveWideFrame.centered}`);
  await page.setViewportSize({ width: 1440, height: 900 });
  await wait(900);
  check('stave dialog contains a real WebGL canvas', (await staveDialog.locator('.c3d-stage canvas').count()) === 1 && (await staveDialog.locator('.c3d-stage canvas').evaluate((c) => { try { return Boolean(c.getContext('webgl2') || c.getContext('webgl')); } catch { return false; } })));
  check('stave dialog shows four-pass waterway copy', (await textOf(staveDialog)).includes('嵌入式四流程蛇形圆管'));
  check('stave defaults to sectioned mode with flow + dims on', (await staveDialog.getByRole('button', { name: '纵向三维剖开' }).getAttribute('aria-pressed')) === 'true' && (await staveDialog.getByRole('button', { name: '动态水流方向指示' }).getAttribute('aria-pressed')) === 'true' && (await staveDialog.getByRole('button', { name: '三维尺寸标注' }).getAttribute('aria-pressed')) === 'true');
  await shot('v2-final-13-stave-section.png');
  await staveDialog.getByRole('button', { name: '完整闭合' }).click();
  await wait(700);
  check('stave solid mode toggle works', (await staveDialog.getByRole('button', { name: '完整闭合' }).getAttribute('aria-pressed')) === 'true' && (await staveDialog.getByRole('button', { name: '纵向三维剖开' }).getAttribute('aria-pressed')) === 'false');
  await shot('v2-final-14-stave-solid.png');
  await staveDialog.getByRole('button', { name: '外壳半透明透视' }).click();
  await wait(700);
  check('stave ghost shell toggle works', (await staveDialog.getByRole('button', { name: '外壳半透明透视' }).getAttribute('aria-pressed')) === 'true');
  await shot('v2-final-15-stave-ghost.png');
  await staveDialog.getByRole('button', { name: '铸铁冷却壁' }).click();
  await wait(500);
  check('stave material switch to cast iron works', (await staveDialog.getByRole('button', { name: '铸铁冷却壁' }).getAttribute('aria-pressed')) === 'true');
  await staveDialog.getByRole('button', { name: '恢复纵向剖开视图' }).click();
  await wait(700);
  check('stave restore view re-enables section, flow, dims', (await staveDialog.getByRole('button', { name: '纵向三维剖开' }).getAttribute('aria-pressed')) === 'true' && (await staveDialog.getByRole('button', { name: '动态水流方向指示' }).getAttribute('aria-pressed')) === 'true' && (await staveDialog.getByRole('button', { name: '三维尺寸标注' }).getAttribute('aria-pressed')) === 'true');
  await staveDialog.getByRole('button', { name: '关闭三维检视弹窗' }).click();
  await staveDialog.waitFor({ state: 'hidden' });

  await page.locator('[data-node-id="tuyere.all"] .tree-labels').click();
  await wait(900);
  rightText = await textOf(page.locator('.right-panel'));
  check('tree selection updates inspector to 32 组风口 context', rightText.includes('热风与风口系统') && rightText.includes('32 组风口') && rightText.includes('独立拆解检视'), rightText.slice(0, 110));
  await page.getByRole('button', { name: '独立拆解检视', exact: true }).click();
  const tuyereDialog = page.getByRole('dialog', { name: '单套风口16零件三维拆解检视' });
  await tuyereDialog.waitFor({ state: 'visible' });
  await wait(900);
  const tuyereFrame = await modalFrame(tuyereDialog);
  check('tuyere dialog is portaled to document.body at >=860px wide', tuyereFrame.portaledToBody && tuyereFrame.width >= 860, `${tuyereFrame.width.toFixed(1)}px`);
  check('tuyere 3D stage uses a WebGL canvas and no SVG fallback', tuyereFrame.canvasCount === 1 && tuyereFrame.stageSvgCount === 0, `canvas=${tuyereFrame.canvasCount} stageSvg=${tuyereFrame.stageSvgCount}`);
  check('tuyere dialog lists 16 independent part chips', (await tuyereDialog.locator('.c3d-part-chip').count()) === 16, `${await tuyereDialog.locator('.c3d-part-chip').count()}`);
  const initialDebug = await page.evaluate(() => window.__inspectorDebug && ({ kind: window.__inspectorDebug.kind, partCount: window.__inspectorDebug.partCount, explode: window.__inspectorDebug.explode }));
  check('tuyere scene renders 16 real mesh parts with 42% default explode', initialDebug?.kind === 'tuyere' && initialDebug.partCount === 16 && Math.abs(initialDebug.explode - 0.42) < 0.001, JSON.stringify(initialDebug));
  check('tuyere default slider is 42%', (await tuyereDialog.locator('[data-testid="tuyere-explode-range"]').inputValue()) === '42');
  await shot('v2-final-16-tuyere-42.png');
  const tuyereSlider = tuyereDialog.locator('[data-testid="tuyere-explode-range"]');
  await tuyereSlider.focus();
  await tuyereSlider.press('Home');
  await wait(800);
  // Software GL can stretch a single R3F frame well beyond the fixed wait;
  // poll the rendered debug snapshot rather than sampling a stale frame.
  await page.waitForFunction(() => window.__inspectorDebug?.explode === 0, undefined, { timeout: 8000 }).catch(() => {});
  const debug0 = await page.evaluate(() => window.__inspectorDebug && ({ explode: window.__inspectorDebug.explode, centers: window.__inspectorDebug.centers }));
  check('tuyere slider at 0% reports real assembled explode=0', debug0?.explode === 0 && (await tuyereSlider.inputValue()) === '0', `explode=${debug0?.explode}`);
  await tuyereSlider.press('End');
  await wait(800);
  await page.waitForFunction(() => window.__inspectorDebug?.explode === 1, undefined, { timeout: 8000 }).catch(() => {});
  const debug1 = await page.evaluate(() => window.__inspectorDebug && ({ explode: window.__inspectorDebug.explode, centers: window.__inspectorDebug.centers }));
  check('tuyere slider at 100% reports real explode=1', debug1?.explode === 1 && (await tuyereSlider.inputValue()) === '100', `explode=${debug1?.explode}`);
  const pairSum = (centers) => {
    let sum = 0;
    for (let i = 0; i < centers.length; i += 1) for (let j = i + 1; j < centers.length; j += 1) {
      sum += Math.hypot(centers[i][0] - centers[j][0], centers[i][1] - centers[j][1], centers[i][2] - centers[j][2]);
    }
    return sum;
  };
  const ratio = pairSum(debug1.centers) / pairSum(debug0.centers);
  check('three.js part centers actually separate under explosion', ratio > 1.3 && debug0.centers.length === 16 && debug1.centers.length === 16, `pairwise-distance ratio=${ratio.toFixed(2)}`);
  await shot('v2-final-17-tuyere-100.png');
  const hoverChip = tuyereDialog.locator('.c3d-part-chip').nth(7);
  await hoverChip.hover();
  await wait(450);
  const hoverBadge = await textOf(tuyereDialog.locator('.c3d-badge').filter({ hasText: '当前悬停/选中' }).locator('strong'));
  check('hovering tuyere chip 08 updates the live badge to 喷煤枪总成 without changing selection', hoverBadge.includes('08 · 喷煤枪总成')
    && (await hoverChip.getAttribute('class')).includes('hovered') && !(await hoverChip.getAttribute('class')).includes('selected'),
  hoverBadge);
  const chip = tuyereDialog.locator('.c3d-part-chip').nth(3);
  const chipLabel = await chip.getAttribute('aria-label');
  await chip.click();
  await wait(500);
  check('clicking a tuyere part highlights it and opens its detail', (await chip.getAttribute('class')).includes('selected') && (await textOf(tuyereDialog.locator('[data-testid="tuyere-part-detail"]'))).includes(chipLabel.split(' ')[1] ?? chipLabel), await textOf(tuyereDialog.locator('[data-testid="tuyere-part-detail"]')));
  await tuyereDialog.getByRole('button', { name: '复原装配' }).click();
  await wait(700);
  await page.waitForFunction(() => window.__inspectorDebug?.explode === 0, undefined, { timeout: 8000 }).catch(() => {});
  const debugReset = await page.evaluate(() => window.__inspectorDebug?.explode);
  check('tuyere 复原装配 returns slider and real explode to 0', debugReset === 0 && (await tuyereSlider.inputValue()) === '0', `explode=${debugReset}`);
  await tuyereDialog.getByRole('button', { name: '关闭三维检视弹窗' }).click();
  await tuyereDialog.waitFor({ state: 'hidden' });

  // ---------- 6. Real validation report (15 checks incl. V2.1 physical checks) ----------
  const validationButton = page.locator('button.top-btn').filter({ hasText: '几何校验' }).first();
  const validationBadge = await textOf(validationButton);
  check('toolbar validation badge is 15/15', validationBadge.includes('15/15'), validationBadge);
  await validationButton.click();
  const reportDialog = page.getByRole('dialog', { name: '几何校验报告' });
  await reportDialog.waitFor({ state: 'visible' });
  await wait(300);
  const reportFrame = await modalFrame(reportDialog);
  check('validation report dialog is portaled to document.body at >=860px wide', reportFrame.portaledToBody && reportFrame.width >= 860, `${reportFrame.width.toFixed(1)}px`);
  const reportText = await textOf(reportDialog);
  const requiredLabels = ['统一标高链', '有效容积', '多层壁径向链', '冷却壁实体数量', '32 组风口分度', '四处出铁口', '端口接口与路由', '主柱 / 皮带 / 下降管净空', '下降管实体端点闭环', '冷却水管实体防穿模', '皮带支撑塔架落地贴合', '连续钢梯与关键构件净空', '倾斜输送带与托辊归位零越界', '条形炉喉钢砖实体阵列', '炉顶双探尺与雷达料线计'];
  check('validation report shows 15 / 15 passed and all 15 labels', reportText.includes('15 / 15') && (await reportDialog.locator('.check-pill.pass').count()) === 15 && requiredLabels.every((label) => reportText.includes(label)), `pass pills=${await reportDialog.locator('.check-pill.pass').count()}`);
  check('validation stats show 516 staves / 32 tuyeres / 120 ports / 3201.25 m³', reportText.includes('516 块') && reportText.includes('32 组') && reportText.includes('120 个') && reportText.includes('3201.25 m³'), reportText.slice(0, 240));
  await shot('v2-final-18-validation.png');
  await reportDialog.getByRole('button', { name: '关闭报告' }).click();
  await reportDialog.waitFor({ state: 'hidden' });

  // ---------- 7. Exports: all ranges / formats, real downloads ----------
  await page.getByRole('button', { name: '重置视角' }).first().click();
  await wait(1400);
  const allGltf = await downloadExport('完整高炉全系统 · GLTF', 'bf3200-v2-all.gltf');
  const allGltfInfo = modelInfo('all-gltf', allGltf);
  for (const name of ['furnace_body', 'gas.riser.1', 'tuyere.01', 'layer.shaft.refractory_brick', 'stave.']) {
    check(`all GLTF contains semantic node ${name}`, allGltfInfo.names.some((n) => n.includes(name)));
  }
  const allGlb = await downloadExport('完整高炉全系统 · GLB', 'bf3200-v2-all.glb');
  const allGlbInfo = modelInfo('all-glb', allGlb);
  const allGlbValidation = await validateExportedGlb('all', allGlb);
  check('all GLB is a valid binary glTF 2.0 with comparable triangle count', Math.abs(allGlbInfo.tris - allGltfInfo.tris) < 10 && allGlbInfo.size > 1_000_000, `${allGlbInfo.tris} tris, ${(allGlbInfo.size / 1048576).toFixed(2)} MB`);

  const bodyGlb = await downloadExport('高炉本体 · GLB', 'bf3200-v2-body.glb');
  const bodyInfo = modelInfo('body', bodyGlb);
  const bodyGlbValidation = await validateExportedGlb('body', bodyGlb);
  check('body GLB contains multi-layer wall but excludes process/frame systems', bodyInfo.names.some((n) => n.includes('layer.shaft.refractory_brick')) && bodyInfo.names.some((n) => n.includes('layer.hearth.steel_shell')) && !bodyInfo.names.some((n) => /(^|\.)(tuyere\.\d|stave\.\d|belt\.|gas\.riser|platform\.)/.test(n)), `layerNodes=${bodyInfo.names.filter((n) => n.startsWith('layer.')).length}`);

  await page.locator('[data-node-id="furnace.cooling"] .tree-labels').click();
  await wait(800);
  const selectedGlb = await downloadExport('当前选中设备 · GLB', 'bf3200-v2-selected-cooling.glb');
  const selectedGlbInfo = modelInfo('selected-cooling', selectedGlb);
  const selectedGlbValidation = await validateExportedGlb('selected-cooling', selectedGlb);
  const selectedStaves = selectedGlbInfo.names.filter((n) => n.startsWith('stave.')).length;
  check('selected cooling GLB expands all 516 staves as meshes', selectedStaves >= 516 && selectedGlbInfo.size > 200_000, `stave nodes=${selectedStaves}`);
  const selectedGltf = await downloadExport('当前选中设备 · GLTF', 'bf3200-v2-selected-cooling.gltf');
  const selectedGltfInfo = modelInfo('selected-cooling-gltf', selectedGltf);
  check('selected GLTF keeps the same semantic stave nodes', selectedGltfInfo.names.filter((n) => n.startsWith('stave.')).length === selectedStaves);

  const visibleGlb = await downloadExport('当前可见设备集合 · GLB', 'bf3200-v2-visible.glb');
  const visibleInfo = modelInfo('visible', visibleGlb);
  const visibleGlbValidation = await validateExportedGlb('visible', visibleGlb);
  check('visible GLB validates as glTF 2.0 with structural content', visibleInfo.tris > 300_000 && visibleInfo.names.some((n) => n.includes('furnace_body')), `${visibleInfo.tris} unique-mesh tris`);

  // Layer-group selection -> export only refractory brick lining.
  await page.getByRole('tab', { name: '炉衬分层' }).click();
  await wait(500);
  const refractoryCard = page.locator('.layer-card').filter({ hasText: '耐火砖内衬' });
  await refractoryCard.getByRole('button', { name: '独显' }).click();
  await wait(1300);
  check('layer card 独显 isolates refractory lining and selects the group', (await activeMode()) === '透明分层' && (await textOf(page.locator('.right-panel'))).includes('耐火砖内衬'));
  await page.locator('.export-wrap > button.top-btn').first().click();
  const selectedMenuText = await textOf(page.getByRole('menuitem').filter({ hasText: '当前选中设备 · GLB' }));
  check('export menu shows layer group as current selection', selectedMenuText.includes('耐火砖内衬'), selectedMenuText);
  await page.keyboard.press('Escape');
  await wait(250);
  const layerGlb = await downloadExport('当前选中设备 · GLB', 'bf3200-v2-refractory.glb');
  const layerInfo = modelInfo('refractory-layer', layerGlb);
  const layerGlbValidation = await validateExportedGlb('refractory-layer', layerGlb);
  const layerNames = layerInfo.names.filter((n) => n.startsWith('layer.'));
  check('refractory layer group GLB contains multiple layer.*.refractory_brick meshes', layerNames.length >= 4 && layerNames.every((n) => n.endsWith('.refractory_brick')), `${layerNames.length} layer nodes: ${layerNames.slice(0, 6).join(', ')}`);
  check('refractory layer group GLB excludes other material layers and unrelated devices', !layerInfo.names.some((n) => /steel_shell|cooling_stave|carbon_brick|ceramic_cup|ramming_fill|^stave\.|^tuyere\.|^gas\.|^belt\./.test(n)), `names sample: ${layerInfo.names.slice(0, 8).join(', ')}`);

  // Reset, switch to half section, export baked section and PNG.
  await page.getByRole('button', { name: '重置视角' }).first().click();
  await wait(1600);
  await clickMode('180° 半剖');
  await wait(1100);
  await shot('v2-final-19-half-section.png');
  const sectionGlb = await downloadExport('固化几何剖面模型 · GLB', 'bf3200-v2-section.glb');
  const sectionInfo = modelInfo('section', sectionGlb);
  const sectionGlbValidation = await validateExportedGlb('section', sectionGlb);
  const exportValidations = { all: allGlbValidation, body: bodyGlbValidation, selected: selectedGlbValidation, visible: visibleGlbValidation, layer: layerGlbValidation, section: sectionGlbValidation };
  check('all six exported GLBs parse in Khronos glTF Validator with zero errors', Object.values(exportValidations).every((report) => report.issues.numErrors === 0) && sectionGlbValidation.info.totalTriangleCount > 300_000,
    Object.entries(exportValidations).map(([label, report]) => `${label}:${report.issues.numErrors}e/${report.issues.numWarnings}w/${report.info.totalTriangleCount}t`).join(', '));
  // In half/sector windows the wall layers are rebuilt as closed wedge revolutions, so
  // their radial cut faces live in each layer.* mesh (not in the planar __section_caps
  // group). Verify the exported topology directly: a closed wall mesh has zero boundary
  // edges, whereas a shader-only cut would leave open boundaries.
  const halfWallNames = ['layer.hearth.steel_shell', 'layer.bosh.steel_shell', 'layer.belly.steel_shell', 'layer.shaft.steel_shell', 'layer.throat.steel_shell', 'layer.bosh.refractory_brick'];
  const halfWalls = halfWallNames.map((name) => ({ name, ...glbMeshBoundaryEdges(sectionGlb, name) }));
  check('half-section GLB wall layers are watertight closed wedges (0 boundary edges)', halfWalls.every((w) => w.triangles > 300 && w.boundaryEdges === 0), halfWalls.map((w) => `${w.name.split('.')[1]}:${w.triangles}t/${w.boundaryEdges}b`).join(', '));
  check('section export really drops half of the instanced render geometry', sectionInfo.nodeTris < allGltfInfo.nodeTris * 0.75, `section=${sectionInfo.nodeTris} vs all=${allGltfInfo.nodeTris} (${(sectionInfo.nodeTris / allGltfInfo.nodeTris * 100).toFixed(1)}%)`);
  check('section GLB still includes all visible systems around the furnace', ['belt.', 'gas.riser.', 'tuyere.', 'cool.', 'stave.'].some((prefix) => sectionInfo.names.some((n) => n.startsWith(prefix))) && ['tuyere.', 'stave.'].every((prefix) => sectionInfo.names.some((n) => n.startsWith(prefix))), `named=${sectionInfo.names.length}`);
  const pngShot = await downloadExport('当前视角 · PNG 截图', 'bf3200-v2-section.png');
  const pngWidth = pngShot.png.readUInt32BE(16);
  const pngHeight = pngShot.png.readUInt32BE(20);
  check('PNG export is a valid 3D viewport screenshot', pngWidth >= 1200 && pngHeight >= 700 && pngShot.size > 100_000, `${pngWidth}x${pngHeight}, ${(pngShot.size / 1024).toFixed(1)} KB`);
  await shot('v2-final-20-after-exports.png');

  check('no browser console/page errors', errors.length === 0, errors.join(' | ').slice(0, 300));
  const webglWarnings = warnings.filter((message) => /WebGL|GL_INVALID|shader/i.test(message));
  check('no WebGL warnings in the browser console', webglWarnings.length === 0, webglWarnings.join(' | ').slice(0, 300));
  const warningCounts = new Map();
  for (const message of warnings) warningCounts.set(message, (warningCounts.get(message) ?? 0) + 1);
  console.log(`  console warnings (${warnings.length} total, ${warningCounts.size} unique): ${[...warningCounts].map(([message, count]) => `${message.slice(0, 120)} ×${count}`).join(' | ')}`);
  check('zero browser console warnings (not merely zero WebGL warnings)', warnings.length === 0, warnings.join(' | ').slice(0, 300));
} catch (err) {
  failure = err;
  console.error('E2E FAILURE:', err.message);
  await shot('v2-final-99-failure.png').catch(() => {});
}

const passed = checks.filter((c) => c.pass).length;
console.log(`\nSUMMARY: ${passed}/${checks.length} checks passed; elapsed=${((Date.now() - begin) / 1000).toFixed(1)}s`);
if (errors.length) console.log('BROWSER ERRORS:\n' + errors.join('\n'));
await browser.close();
if (failure || passed !== checks.length || errors.length) process.exitCode = 1;
