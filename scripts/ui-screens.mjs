import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import net from 'node:net';
import { spawn, spawnSync } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';
import sharp from 'sharp';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const fixtureDir = path.join(root, 'apps/api/test/fixtures');
const args = new Set(process.argv.slice(2));
const argValue = (name) => (args.has(name) ? process.argv[process.argv.indexOf(name) + 1] : undefined);
const label = argValue('--label') ?? 'current';
const skipBuild = args.has('--skip-build');
const beforeDirArg = argValue('--before');
const outDir = path.resolve(root, process.env.UI_SCREENS_OUT || path.join('ui-screenshots', label));
const compareDir = path.resolve(root, argValue('--compare-dir') || path.join('ui-screenshots', `${label}-compare`));
const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'enis-ui-screens-'));
const children = [];
let postgres;

function run(cmd, cmdArgs, options = {}) {
  const npmCli = process.platform === 'win32' && cmd === 'npm' ? process.env.npm_execpath : undefined;
  const result = npmCli
    ? spawnSync(process.execPath, [npmCli, ...cmdArgs], { stdio: 'inherit', ...options })
    : spawnSync(cmd, cmdArgs, { stdio: 'inherit', shell: process.platform === 'win32', ...options });
  if (result.status !== 0) throw new Error(`${cmd} ${cmdArgs.join(' ')} failed with ${result.status}`);
}

function freePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      if (!address || typeof address === 'string') return reject(new Error('No local port'));
      server.close((error) => (error ? reject(error) : resolve(address.port)));
    });
  });
}

function start(command, commandArgs, options) {
  const child = spawn(command, commandArgs, { stdio: ['ignore', 'pipe', 'pipe'], ...options });
  let logs = '';
  child.stdout.on('data', (chunk) => { logs = `${logs}${chunk}`.slice(-12000); });
  child.stderr.on('data', (chunk) => { logs = `${logs}${chunk}`.slice(-12000); });
  child.logs = () => logs;
  children.push(child);
  return child;
}

async function waitFor(url, child, name) {
  const stopAt = Date.now() + 120_000;
  while (Date.now() < stopAt) {
    if (child.exitCode !== null) throw new Error(`${name} exited:\n${child.logs()}`);
    try {
      const res = await fetch(url);
      if (res.ok) return;
    } catch {}
    await delay(350);
  }
  throw new Error(`${name} timeout:\n${child.logs()}`);
}

async function startDatabase(dbName = 'enis_timetable') {
  const { default: EmbeddedPostgres } = await import('embedded-postgres');
  const port = await freePort();
  const password = 'ui-screens-only';
  const pg = new EmbeddedPostgres({
    databaseDir: path.join(tempDir, `postgres-${dbName}-${port}`),
    user: 'enis',
    password,
    port,
    persistent: true,
    initdbFlags: ['--encoding=UTF8', '--locale=C'],
    postgresFlags: ['-c', 'listen_addresses=127.0.0.1'],
  });
  await pg.initialise();
  await pg.start();
  await pg.createDatabase(dbName);
  return { pg, url: `postgres://enis:${password}@127.0.0.1:${port}/${dbName}` };
}

function srgbToLinear(c) {
  const v = c / 255;
  return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
}
function luminance([r, g, b]) {
  return 0.2126 * srgbToLinear(r) + 0.7152 * srgbToLinear(g) + 0.0722 * srgbToLinear(b);
}
function parseRgb(str) {
  const m = str.match(/rgba?\(([^)]+)\)/);
  if (!m) return null;
  const parts = m[1].split(',').map((x) => Number.parseFloat(x.trim()));
  if (parts.length < 3 || parts.some(Number.isNaN)) return null;
  return [parts[0], parts[1], parts[2], parts[3] ?? 1];
}
function contrast(fg, bg) {
  const l1 = luminance(fg);
  const l2 = luminance(bg);
  const lighter = Math.max(l1, l2);
  const darker = Math.min(l1, l2);
  return (lighter + 0.05) / (darker + 0.05);
}
function blend(fg, bg) {
  const a = fg[3] ?? 1;
  return [fg[0] * a + bg[0] * (1 - a), fg[1] * a + bg[1] * (1 - a), fg[2] * a + bg[2] * (1 - a), 1];
}

async function measureContrast(page) {
  return page.evaluate(() => {
    const effectiveBackground = (el) => {
      for (let node = el; node; node = node.parentElement) {
        const bg = getComputedStyle(node).backgroundColor;
        if (bg && bg !== 'transparent' && !/rgba\(0,\s*0,\s*0,\s*0\)/.test(bg)) return bg;
      }
      return 'rgb(255, 255, 255)';
    };
    const g = (sel, prop = 'color') => {
      const el = document.querySelector(sel);
      if (!el) return null;
      const cs = getComputedStyle(el);
      return { selector: sel, text: (el.textContent || '').trim().slice(0, 60), value: cs[prop], background: effectiveBackground(el), fontSize: cs.fontSize };
    };
    const root = getComputedStyle(document.documentElement);
    const vars = [
      '--bg', '--panel', '--ink', '--muted', '--line', '--accent', '--accent-ink', '--danger', '--ok',
      '--color-background', '--color-foreground', '--color-muted-foreground', '--color-primary',
      '--color-on-primary', '--color-ring', '--color-border', '--color-card',
    ];
    const cssVars = Object.fromEntries(vars.map((v) => [v, root.getPropertyValue(v).trim()]));
    const bodyBg = getComputedStyle(document.body).backgroundColor;
    return {
      cssVars,
      bodyBg,
      elements: [
        g('body'),
        g('.muted'),
        g('a'),
        g('button.primary,.btn.primary'),
        g('.side h1, h1'),
        g('.small'),
        g('input.text, .text'),
        // Findings H5, H2, M7 and M3.
        g('#import-name'),
        g('label[for="import-name"]'),
        g('#import-name-help'),
        g('.report-panel'),
        g('.report-panel h3'),
        g('.stat-tile'),
        g('.stat-tile .muted'),
        g('.text-warning'),
        g('.text-danger'),
        g('.alert-box.warning'),
        g('.alert-box.error'),
        g('.info-box'),
        g('[role="status"]'),
        g('[role="alert"]'),
      ].filter(Boolean),
      semantics: {
        nameLabel: !!document.querySelector('label[for="import-name"]'),
        nameHelpLinked: (() => {
          const input = document.querySelector('#import-name');
          return !!input && !!document.getElementById(input.getAttribute('aria-describedby') || '');
        })(),
        politeStatus: !!document.querySelector('[role="status"][aria-live="polite"]'),
        alertRole: !!document.querySelector('[role="alert"]'),
        ghostClasses: document.querySelectorAll('.text-amber-700, .text-red-700').length,
      },
      focusRing: root.getPropertyValue('--focus-ring-width').trim() + ' / ' + root.getPropertyValue('--color-ring').trim(),
    };
  });
}

/** Measures the report surfaces directly, including ones the fixtures do not surface. */
async function measureFindingProbes(page) {
  return page.evaluate(() => {
    const host = document.createElement('div');
    host.className = 'report-panel';
    host.style.position = 'fixed';
    host.style.left = '-10000px';
    host.style.top = '0';
    const append = (parent, tag, className, text) => {
      const el = document.createElement(tag);
      if (className) el.className = className;
      if (text !== undefined) el.textContent = text;
      parent.appendChild(el);
      return el;
    };
    const warningBox = append(host, 'div', 'alert-box warning');
    append(warningBox, 'h4', 'text-warning', 'Dates différentes détectées');
    const errorBox = append(host, 'div', 'alert-box error');
    append(errorBox, 'h4', 'text-danger', 'Import impossible');
    append(host, 'div', 'info-box', 'Vérification croisée : séances');
    const tile = append(host, 'div', 'stat-tile');
    append(tile, 'div', 'small muted', 'Séances');
    append(tile, 'strong', '', '7');
    document.body.appendChild(host);
    const effectiveBg = (el) => {
      for (let node = el; node; node = node.parentElement) {
        const bg = getComputedStyle(node).backgroundColor;
        if (bg && bg !== 'transparent' && !/rgba\(0,\s*0,\s*0,\s*0\)/.test(bg)) return bg;
      }
      return getComputedStyle(document.body).backgroundColor;
    };
    const read = (el) => {
      if (!el) return null;
      const cs = getComputedStyle(el);
      return {
        text: (el.textContent || '').trim().slice(0, 60),
        color: cs.color,
        background: effectiveBg(el),
        border: cs.borderTopColor,
        fontSize: cs.fontSize,
      };
    };
    const result = {
      panel: read(host),
      warning: read(host.querySelector('.text-warning')),
      danger: read(host.querySelector('.text-danger')),
      warningBox: read(host.querySelector('.alert-box.warning')),
      errorBox: read(host.querySelector('.alert-box.error')),
      info: read(host.querySelector('.info-box')),
      tile: read(host.querySelector('.stat-tile')),
      tileLabel: read(host.querySelector('.stat-tile .muted')),
    };
    host.remove();
    return result;
  });
}

function fmtRatio(n) {
  return `${n.toFixed(2)}:1`;
}

function analyzeContrast(sample) {
  const bgRaw = parseRgb(sample.bodyBg) || [255, 255, 255, 1];
  const results = [];
  for (const el of sample.elements) {
    const fg = parseRgb(el.value);
    const bg = parseRgb(el.background);
    if (!fg) continue;
    const effectiveBg = bg && bg[3] < 1 ? blend(bg, bgRaw) : (bg || bgRaw);
    const effectiveFg = fg[3] < 1 ? blend(fg, effectiveBg) : fg;
    const ratio = contrast(effectiveFg, effectiveBg);
    results.push({ selector: el.selector, text: el.text, fontSize: el.fontSize, fg: el.value, bg: el.background, ratio: fmtRatio(ratio), ratioNum: ratio });
  }
  return results;
}

function analyzeProbes(probes) {
  const rows = [];
  const add = (selector, sample) => {
    if (!sample) return;
    const fg = parseRgb(sample.color);
    const bg = parseRgb(sample.background);
    const border = parseRgb(sample.border);
    if (fg && bg) rows.push({ selector, text: sample.text, fontSize: sample.fontSize, fg: sample.color, bg: sample.background, ratio: fmtRatio(contrast(fg, bg)) });
    if (border && bg) rows.push({ selector: `${selector} border`, text: '', fontSize: sample.fontSize, fg: sample.border, bg: sample.background, ratio: fmtRatio(contrast(border, bg)) });
  };
  add('probe .report-panel', probes.panel);
  add('probe .text-warning', probes.warning);
  add('probe .text-danger', probes.danger);
  add('probe .alert-box.warning', probes.warningBox);
  add('probe .alert-box.error', probes.errorBox);
  add('probe .info-box', probes.info);
  add('probe .stat-tile', probes.tile);
  add('probe .stat-tile .muted', probes.tileLabel);
  return rows;
}

async function captureScreen(page, file) {
  await page.screenshot({ path: path.join(outDir, file), fullPage: true, animations: 'disabled' });
}

async function ensureImportView(page) {
  const drop = page.locator('.drop:visible').first();
  if (await drop.isVisible().catch(() => false)) return;
  const newImport = page.getByRole('button', { name: '+ Importer' });
  if (await newImport.isVisible().catch(() => false)) {
    await newImport.click();
    await page.waitForTimeout(500);
  }
  if (await drop.isVisible().catch(() => false)) return;
  // Fallback: go home and hope for empty state, otherwise just capture current state.
  await page.goto(`http://127.0.0.1:${webPortGlobal}`, { waitUntil: 'networkidle' });
}

async function runFlow(page, apiPort, scheme, width) {
  const suffix = `${width}-${scheme}`;
  await page.setViewportSize({ width, height: width === 1280 ? 800 : 900 });
  await page.emulateMedia({ colorScheme: scheme });
  await page.goto(`http://127.0.0.1:${webPortGlobal}`, { waitUntil: 'networkidle' });
  await ensureImportView(page);

  const drop = page.locator('.drop:visible').first();
  await drop.waitFor({ state: 'visible', timeout: 30000 });
  await captureScreen(page, `${suffix}-01-import.png`);
  const importSample = await measureContrast(page);

  const files = ['FET_rooms_test.html', 'FET_teachers_test.html', 'FET_groups_test.html'].map((n) => path.join(fixtureDir, n));
  await page.locator('.drop:visible').first().locator('input[type=file]').setInputFiles(files);
  const analyzeBtn = page.getByRole('button', { name: /Analyser les fichiers/i });
  if (await analyzeBtn.isVisible().catch(() => false)) {
    await analyzeBtn.click();
    await page.waitForTimeout(1500);
  }
  await captureScreen(page, `${suffix}-02-import-analysis.png`);
  const analysisSample = await measureContrast(page);

  const importBtn = page.getByRole('button', { name: 'Importer', exact: true }).last();
  if (await importBtn.isVisible().catch(() => false)) {
    await importBtn.click();
  }
  await page.locator('table.grid').first().waitFor({ state: 'visible', timeout: 60000 });
  await captureScreen(page, `${suffix}-03-day-preview.png`);

  const optionsBtn = page.getByRole('button', { name: /Options du document Word/ });
  if (await optionsBtn.isVisible().catch(() => false)) {
    await optionsBtn.click();
    await page.locator('.options').waitFor({ state: 'visible', timeout: 10000 }).catch(() => {});
  }
  await captureScreen(page, `${suffix}-04-options.png`);

  // 05 compare empty
  await page.getByRole('button', { name: 'Changements' }).click();
  await page.waitForTimeout(500);
  await captureScreen(page, `${suffix}-05-compare-empty.png`);

  // 06 names
  await page.getByRole('button', { name: 'Noms' }).click();
  await page.waitForTimeout(500);
  await captureScreen(page, `${suffix}-06-names.png`);

  // 07 compare populated - create second timetable
  await page.getByRole('button', { name: 'Emploi du temps' }).click();
  await page.locator('table.grid').first().waitFor({ state: 'visible' });
  // import v2
  const v2files = ['FET_rooms_v2.html', 'FET_teachers_v2.html', 'FET_groups_v2.html'].map((n) => path.join(fixtureDir, 'v2', n));
  if (fs.existsSync(v2files[0])) {
    await page.getByRole('button', { name: '+ Importer' }).click();
    await page.locator('.drop:visible').first().locator('input[type=file]').setInputFiles(v2files);
    await page.getByRole('button', { name: 'Importer', exact: true }).last().click();
    await page.locator('table.grid').first().waitFor({ state: 'visible', timeout: 30000 });
    await page.getByRole('button', { name: 'Changements' }).click();
    await page.waitForTimeout(1200);
    await captureScreen(page, `${suffix}-07-compare-populated.png`);
  } else {
    await captureScreen(page, `${suffix}-07-compare-populated.png`);
  }

  // 08 masters
  const mastersTab = page.getByRole('button', { name: 'Mastères' });
  if (await mastersTab.isVisible().catch(() => false)) {
    await mastersTab.click();
    await page.waitForTimeout(500);
  }
  await captureScreen(page, `${suffix}-08-masters-import.png`);

  // 09 backups
  await page.goto(`http://127.0.0.1:${webPortGlobal}/sauvegardes/`, { waitUntil: 'networkidle' });
  await page.waitForTimeout(500);
  await captureScreen(page, `${suffix}-09-backups.png`);

  // 10 nouveautes
  await page.goto(`http://127.0.0.1:${webPortGlobal}/nouveautes/?upTo=1.2.0`, { waitUntil: 'networkidle' });
  await page.waitForTimeout(500);
  await captureScreen(page, `${suffix}-10-update-dialog.png`);

  // 11 help
  await page.goto(`http://127.0.0.1:${webPortGlobal}/aide/`, { waitUntil: 'networkidle' });
  await page.waitForTimeout(500);
  await captureScreen(page, `${suffix}-11-help.png`);

  // contrast report on representative page
  await page.goto(`http://127.0.0.1:${webPortGlobal}/`, { waitUntil: 'networkidle' });
  await page.waitForTimeout(500);
  const sample = await measureContrast(page);
  const probes = await measureFindingProbes(page);
  return {
    scheme,
    width,
    sample,
    analyzed: analyzeContrast(sample),
    importSample,
    importAnalyzed: analyzeContrast(importSample),
    analysisSample,
    analysisAnalyzed: analyzeContrast(analysisSample),
    probes,
    probeAnalyzed: analyzeProbes(probes),
  };
}

let webPortGlobal = 0;

async function main() {
  fs.mkdirSync(outDir, { recursive: true });
  if (!skipBuild) {
    run('npm', ['run', 'build'], { cwd: root });
  }

  const browser = await chromium.launch({ headless: true });
  const contrastReports = [];
  const combos = [
    { scheme: 'light', width: 1280 },
    { scheme: 'dark', width: 1280 },
    { scheme: 'light', width: 800 },
    { scheme: 'dark', width: 800 },
  ];

  for (const { scheme, width } of combos) {
    const apiPort = await freePort();
    const { pg, url: databaseUrl } = await startDatabase(`enis_${scheme}_${width}`);
    postgres = pg;
    webPortGlobal = apiPort;
    const apiServer = start(process.execPath, [path.join(root, 'apps/api/dist/main.js')], {
      cwd: path.join(root, 'apps/api'),
      env: { ...process.env, PORT: String(apiPort), WEB_DIR: path.join(root, 'apps/web/out'), DATABASE_URL: databaseUrl },
    });
    await waitFor(`http://127.0.0.1:${apiPort}/api/health`, apiServer, `API ${scheme} ${width}`);

    const context = await browser.newContext({
      viewport: { width, height: width === 1280 ? 800 : 900 },
      deviceScaleFactor: 1,
      colorScheme: scheme,
      acceptDownloads: true,
    });
    const page = await context.newPage();
    try {
      const report = await runFlow(page, apiPort, scheme, width);
      contrastReports.push(report);
    } finally {
      await context.close();
    }

    if (apiServer.exitCode === null) apiServer.kill('SIGTERM');
    await pg.stop().catch(() => {});
    postgres = null;
  }

  await browser.close();

  const reportPath = path.join(outDir, 'contrast-report.json');
  const mdPath = path.join(outDir, 'contrast-report.md');
  fs.writeFileSync(reportPath, JSON.stringify(contrastReports, null, 2));
  const table = (title, rows) => [
    `### ${title}`, '', '| Selector | Text | Font | FG | BG | Ratio |', '|---|---|---:|---|---|---:|',
    ...rows.map((e) => `| ${e.selector} | ${e.text.replace(/\|/g, '/')} | ${e.fontSize} | ${e.fg} | ${e.bg} | ${e.ratio} |`),
    '',
  ];
  const md = ['# Contrast report', '', ...contrastReports.map((r) => [
    `## ${r.width}px ${r.scheme}`, '',
    ...table('Import screen (H5, M3)', r.importAnalyzed),
    ...table('Analysis report (H2, M7, M3)', r.analysisAnalyzed),
    ...table('Finding surfaces — injected probes (H2, M7)', r.probeAnalyzed),
    ...table('Last screen', r.analyzed),
    `Semantics (import): ${JSON.stringify(r.importSample.semantics)}`, '',
    `Semantics (analysis): ${JSON.stringify(r.analysisSample.semantics)}`, '',
    `Focus ring: ${r.sample.focusRing}`, '',
    'CSS vars: ' + JSON.stringify(r.sample.cssVars), '',
  ].join('\n'))].join('\n');
  fs.writeFileSync(mdPath, md);
  console.log(`Screenshots: ${outDir}`);
  console.log(`Contrast report: ${mdPath}`);
  if (beforeDirArg) {
    const beforeDir = path.resolve(root, beforeDirArg);
    fs.mkdirSync(compareDir, { recursive: true });
    const gap = 12;
    let count = 0;
    for (const file of fs.readdirSync(outDir).filter((name) => name.endsWith('.png'))) {
      const beforePath = path.join(beforeDir, file);
      if (!fs.existsSync(beforePath)) continue;
      const [before, after] = await Promise.all([
        sharp(beforePath).metadata(),
        sharp(path.join(outDir, file)).metadata(),
      ]);
      const height = Math.max(before.height, after.height);
      const [beforeBuffer, afterBuffer] = await Promise.all([
        sharp(beforePath).toBuffer(),
        sharp(path.join(outDir, file)).toBuffer(),
      ]);
      await sharp({
        create: { width: before.width + gap + after.width, height, channels: 3, background: '#f8fafc' },
      })
        .composite([
          { input: beforeBuffer, left: 0, top: 0 },
          { input: afterBuffer, left: before.width + gap, top: 0 },
        ])
        .png()
        .toFile(path.join(compareDir, file));
      count += 1;
    }
    console.log(`Before/after composites: ${compareDir} (${count} images)`);
  }
}

try {
  await main();
} finally {
  for (const child of children.reverse()) if (child.exitCode === null) child.kill('SIGTERM');
  if (postgres) await postgres.stop().catch(() => {});
  fs.rmSync(tempDir, { recursive: true, force: true });
}
