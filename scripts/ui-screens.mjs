import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import net from 'node:net';
import { spawn, spawnSync } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';
import { collectReportFailures, isShellScreen, shellKeyboardPass, shellScreenPass } from './ui-screens-checks.mjs';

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
let browser;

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
  // Register the handle before starting so a partial start cannot orphan PostgreSQL.
  postgres = pg;
  try {
    await pg.start();
    await pg.createDatabase(dbName);
  } catch (error) {
    await pg.stop().catch(() => {});
    if (postgres === pg) postgres = null;
    throw error;
  }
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
  if (typeof str !== 'string') return null;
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
        g('.tabs button.on'),
        g('.tag.rooms, .tag.teachers, .tag.groups'),
        g('.titlebar .primary'),
        g('.side .secondary'),
        g('.main > p.muted'),
        g('.main > p.error'),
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

/** Reads real M8 surfaces (no injected markup) so before/after runs measure the same nodes. */
async function measureM8(page, required = []) {
  return page.evaluate((requiredNames) => {
    const effectiveBackground = (el) => {
      for (let node = el; node; node = node.parentElement) {
        const bg = getComputedStyle(node).backgroundColor;
        if (bg && bg !== 'transparent' && !/rgba\(0,\s*0,\s*0,\s*0\)/.test(bg)) return bg;
      }
      return getComputedStyle(document.body).backgroundColor;
    };
    const read = (name, el) => {
      if (!el) {
        return requiredNames.includes(name)
          ? { name, missing: true, text: 'Élément attendu absent', color: '', background: '', border: null, fontSize: '', weight: '', inlineBackground: null, inlineColor: null }
          : null;
      }
      const cs = getComputedStyle(el);
      return {
        name,
        text: (el.textContent || '').trim().replace(/\s+/g, ' ').slice(0, 70),
        color: cs.color,
        background: effectiveBackground(el),
        border: cs.borderTopStyle === 'none' ? null : cs.borderTopColor,
        fontSize: cs.fontSize,
        weight: cs.fontWeight,
        inlineBackground: el.style.background || el.style.backgroundColor || null,
        inlineColor: el.style.color || null,
      };
    };
    const byText = (selector, needle) => Array.from(document.querySelectorAll(selector)).find((el) => (el.textContent || '').includes(needle));
    const tag = (needle) => Array.from(document.querySelectorAll('.tag')).find((el) => (el.textContent || '').includes(needle));
    const summaryCard = (needle) => Array.from(document.querySelectorAll('.names-section > div > div')).find((el) => (el.textContent || '').includes(needle));
    const importedCell = Array.from(document.querySelectorAll('button')).find((el) => /#[0-9a-f]{6}|background:\s*rgb/i.test(el.getAttribute('style') || '') && (el.textContent || '').includes('Chiffre'));
    const colors = [
      ['badge erreur', tag('Erreur')],
      ['badge attention', tag('Attention')],
      ['badge info', tag('Info')],
      ['badge actuelle', tag('Actuelle')],
      ['badge salle à rechercher', Array.from(document.querySelectorAll('.tag')).find((el) => (el.textContent || '').includes('Salle à rechercher'))],
      ['carte résumé erreur', summaryCard('Double réservations')],
      ['carte résumé avertissement', summaryCard('Séances sans salle')],
      ['carte résumé info', summaryCard('À rechercher')],
      ['état vide aucun conflit', byText('strong', 'Aucun conflit correspondant')],
      ['liste conflit erreur', byText('li', 'Salle occupée simultanément')],
      ['liste conflit avertissement', byText('li', 'Aucune salle affectée')],
      ['liste conflit info', byText('li', 'Salle à rechercher pour')],
      ['programme actif', byText('div', 'Programme actif :')],
      ['cellule grille focus', document.querySelector('td[tabindex]:focus')],
      ['cellule grille sélectionnée', document.querySelector('td[tabindex][style*="outline"], td.grid-cell--focused')],
      ['cellule couleur importée', importedCell],
      ['boite conflits modale', byText('strong', 'conflit(s) détecté(s)')],
      ['boite salles libres', byText('strong', 'Salles libres recommandées')],
      ['boite créneaux alternatifs', byText('strong', 'Créneaux alternatifs libres')],
      ['bouton salle même bloc', document.querySelector('.suggestion-room.surface-info') || Array.from(document.querySelectorAll('button')).find((el) => el.getAttribute('style')?.includes('background: rgb(226, 232, 240)'))],
      ['avertissement éditeur', document.querySelector('p.warning, p.status-message.surface-warning')],
      ['erreur modèle formulaire', byText('[role="alert"]', 'Impossible de charger le modèle')],
    ];
    return colors.map(([name, el]) => read(name, el)).filter(Boolean);
  }, required);
}

function analyzeM8(samples) {
  const rows = [];
  for (const sample of samples) {
    if (sample.missing) {
      rows.push({ name: sample.name, text: sample.text, fontSize: '—', fg: '—', bg: '—', ratio: '—', minimum: null, pass: false, missing: true });
      continue;
    }
    const fg = parseRgb(sample.color);
    const bg = parseRgb(sample.background);
    if (fg && bg) {
      const size = Number.parseFloat(sample.fontSize) || 15;
      const minimum = size >= 24 || (size >= 19 && Number(sample.weight) >= 600) ? 3 : 4.5;
      const ratio = contrast(fg, bg);
      rows.push({ name: sample.name, text: sample.text, fontSize: sample.fontSize, fg: sample.color, bg: sample.background, ratio: fmtRatio(ratio), minimum, pass: ratio >= minimum });
    }
    const border = parseRgb(sample.border);
    if (border && bg) {
      const ratio = contrast(border, bg);
      rows.push({ name: `${sample.name} border`, text: '', fontSize: sample.fontSize, fg: sample.border, bg: sample.background, ratio: fmtRatio(ratio), minimum: 3, pass: ratio >= 3 });
    }
    if (sample.inlineBackground || sample.inlineColor) {
      rows.push({ name: `${sample.name} inline`, text: '', fontSize: sample.fontSize, fg: sample.inlineColor, bg: sample.inlineBackground, ratio: '—', minimum: null, pass: null });
    }
  }
  return rows;
}

/** Measures page-level layout and the visually filled primary action on the captured screen. */
async function measureShell(page) {
  return page.evaluate(() => {
    const probe = document.createElement('span');
    probe.style.position = 'absolute';
    probe.style.left = '-10000px';
    probe.style.backgroundColor = 'var(--accent)';
    document.body.appendChild(probe);
    const primaryRgb = (getComputedStyle(probe).backgroundColor.match(/[\d.]+/g) || []).slice(0, 3).map(Number);
    probe.remove();

    const channels = (value) => (value.match(/[\d.]+/g) || []).slice(0, 3).map(Number);
    const isVisible = (el) => el.getClientRects().length > 0 && getComputedStyle(el).visibility !== 'hidden';
    const filledPrimaries = Array.from(document.querySelectorAll('button, a'))
      .filter(isVisible)
      .filter((el) => {
        const rgb = channels(getComputedStyle(el).backgroundColor);
        return rgb.length === 3 && rgb.every((value, i) => Math.abs(value - primaryRgb[i]) < 2);
      })
      .map((el) => (el.textContent || '').trim().replace(/\s+/g, ' ').slice(0, 60));

    const side = document.querySelector('.side');
    const main = document.querySelector('.main');
    const viewport = window.innerWidth;
    const documentWidth = document.documentElement.scrollWidth;
    return {
      viewport,
      documentWidth,
      pageOverflow: documentWidth > viewport,
      sidebarWidth: side ? Math.round(side.getBoundingClientRect().width) : null,
      mainPadding: main ? getComputedStyle(main).padding : null,
      filledPrimaries,
      primaryClassCount: document.querySelectorAll('.primary').length,
    };
  });
}

let shellBucket = null;

async function captureScreen(page, file) {
  await page.screenshot({ path: path.join(outDir, file), fullPage: true, animations: 'disabled' });
  if (shellBucket) shellBucket[file] = await measureShell(page);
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

const MASTER_SLOTS = Array.from({ length: 6 }, (_, index) => ({
  index,
  label: `${8 + index}:30 - ${9 + index}:00`,
  rawLabel: `Créneau ${index + 1}`,
  base: `${8 + index}:30 - ${9 + index}:00`,
  dayOverrides: {},
  note: '',
}));

function masterSession(day, slot, title, overrides = {}) {
  return {
    day, slot, slotSpan: 1, daySpan: 1, title, code: 'MAT', teachers: [], teacherKeys: [],
    room: null, roomUnassigned: false, locationNote: '', frequency: '', tags: [], customTime: null,
    color: null, note: '', rawText: `Texte source · ${title}`, confidence: 1, reasons: [], source: 'docx',
    ...overrides,
  };
}

function masterProgram(code, title, sessions, warnings = []) {
  return {
    code, title, kind: 'Master', academicYear: '2026-2027', semester: 'S1', coordinator: '', formRef: '',
    effectiveFrom: '', footerText: '', version: 'v1.2', slots: MASTER_SLOTS, sessions, warnings,
    confidence: 1, rawSnapshot: {}, source: 'docx',
  };
}

/** Seeds deterministic master-program states (populated, conflicts, warnings, imported colours). */
async function seedMasters(apiPort) {
  const programs = [
    masterProgram('M1-IA', 'Intelligence artificielle', [
      masterSession(0, 0, 'Chiffre et codage', { room: 'A01', teachers: ['M. Benali'], teacherKeys: ['m benali'], color: 'B4C6E7' }),
      masterSession(0, 0, 'Réseau avancé', { room: 'A01', teachers: ['Mme Karim'], teacherKeys: ['mme karim'], color: 'F8CBAD' }),
      masterSession(1, 1, 'Projet tutoré', { roomUnassigned: true, color: 'D9E1F2' }),
      masterSession(2, 2, 'Base de données', { color: 'FFE699' }),
      masterSession(3, 3, 'Systèmes embarqués', { room: 'ZZ9', color: 'C6E0B4' }),
    ], ['Dates différentes détectées entre les fichiers']),
    masterProgram('M2-GI', 'Génie informatique', [
      masterSession(0, 0, 'Algorithmique', { room: 'A01', teachers: ['M. Benali'], teacherKeys: ['m benali'], color: '2F5597' }),
      masterSession(4, 4, 'Anglais technique', { room: 'B02', teachers: ['Mme Slim'], teacherKeys: ['mme slim'] }),
    ]),
  ];
  for (const program of programs) {
    const response = await fetch(`http://127.0.0.1:${apiPort}/api/programs`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ program, mode: 'new-version' }),
    });
    if (!response.ok) throw new Error(`Could not seed master program ${program.code}: ${response.status} ${await response.text()}`);
  }
}

async function captureMasters(page, file, m8, required = []) {
  await captureScreen(page, file);
  m8[file] = analyzeM8(await measureM8(page, required));
}

async function activeElementInfo(page) {
  return page.evaluate(() => {
    const el = document.activeElement;
    if (!el) return null;
    return {
      tag: el.tagName.toLowerCase(),
      text: (el.textContent || '').trim().replace(/\s+/g, ' ').slice(0, 60),
      id: el.id || null,
      className: typeof el.className === 'string' ? el.className : '',
    };
  });
}

/** Walks real tab stops and activates controls with Enter/Space, without pointer input. */
async function checkShellKeyboard(page) {
  await page.keyboard.press('Tab');
  const firstTab = await activeElementInfo(page);
  await page.keyboard.press('Enter');
  const enter = await page.evaluate(() => ({
    hash: window.location.hash,
    targetFocused: document.activeElement?.id === 'contenu',
  }));
  await page.keyboard.press('Shift+Tab');
  const shiftTab = await activeElementInfo(page);

  let spaceTarget = null;
  for (let i = 0; i < 40 && !spaceTarget; i += 1) {
    await page.keyboard.press('Tab');
    const info = await activeElementInfo(page);
    if (info?.text === 'Changements') spaceTarget = { ...info, tabPresses: i + 1 };
  }
  if (spaceTarget) await page.keyboard.press('Space');
  const changes = page.getByRole('button', { name: 'Changements', exact: true });
  const space = {
    target: spaceTarget,
    pressed: spaceTarget ? await changes.getAttribute('aria-pressed') : null,
  };
  const measurement = { firstTab, enter, shiftTab, space };
  return { ...measurement, pass: shellKeyboardPass(measurement) };
}

/** Verifies that the editable grid can be reached and moved through with the keyboard alone. */
async function checkGridKeyboard(page) {
  const cells = page.locator('td[tabindex]');
  await cells.first().focus();
  const before = await page.evaluate(() => document.activeElement?.getAttribute('aria-label') || null);
  await page.keyboard.press('ArrowRight');
  const after = await page.evaluate(() => document.activeElement?.getAttribute('aria-label') || null);
  const focusVisible = await page.evaluate(() => {
    const cell = document.activeElement;
    if (!cell) return false;
    const style = getComputedStyle(cell);
    return cell.classList.contains('grid-cell--focused') || (style.outlineStyle !== 'none' && Number.parseFloat(style.outlineWidth) > 0);
  });
  return { tabStops: await cells.count(), before, after, arrowMoved: Boolean(before && after && before !== after), focusVisible };
}

async function runFlow(page, apiPort, scheme, width) {
  const suffix = `${width}-${scheme}`;
  const m8 = {};
  const shell = {};
  shellBucket = shell;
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

  // 08 masters — empty import, empty conflicts, populated, selected cell, conflict modal, conflicts and error
  const mastersTab = page.getByRole('button', { name: 'Mastères' });
  if (await mastersTab.isVisible().catch(() => false)) {
    await mastersTab.click();
    await page.waitForTimeout(500);
  }
  await captureMasters(page, `${suffix}-08-masters-import.png`, m8);

  await page.getByRole('button', { name: /Conflits globaux/ }).click();
  await page.waitForTimeout(400);
  await captureMasters(page, `${suffix}-08b-masters-conflicts-empty.png`, m8, [
    'carte résumé erreur', 'carte résumé avertissement', 'carte résumé info', 'état vide aucun conflit',
  ]);

  await seedMasters(apiPort);
  await page.reload({ waitUntil: 'networkidle' });
  await page.getByRole('button', { name: 'Mastères' }).click();
  await page.waitForTimeout(500);
  await page.getByRole('button', { name: /Éditeur de programme/ }).click();
  await page.locator('table.grid').first().waitFor({ state: 'visible' });
  await captureMasters(page, `${suffix}-08c-masters-editor-populated.png`, m8, [
    'badge salle à rechercher', 'programme actif', 'cellule couleur importée', 'avertissement éditeur',
  ]);

  // Selected cell: keyboard-only movement inside the editable grid.
  const keyboard = await checkGridKeyboard(page);
  await captureMasters(page, `${suffix}-08d-masters-editor-selected.png`, m8, [
    'badge salle à rechercher', 'programme actif', 'cellule grille focus', 'cellule grille sélectionnée', 'cellule couleur importée',
  ]);

  // Conflict modal with diagnostics, room suggestions and free slots.
  await page.getByRole('button', { name: /Chiffre et codage/ }).first().click();
  await page.getByRole('dialog', { name: 'Modifier la séance' }).waitFor({ state: 'visible' });
  await page.waitForTimeout(600);
  await captureMasters(page, `${suffix}-08e-masters-modal-conflict.png`, m8, [
    'cellule couleur importée', 'boite salles libres', 'boite créneaux alternatifs',
  ]);
  const dialog = page.getByRole('dialog', { name: 'Modifier la séance' });
  const dialogBeforeEscape = await dialog.isVisible();
  await page.keyboard.press('Escape');
  keyboard.escape = { dialogBeforeEscape, dialogClosed: await dialog.isHidden() };

  await page.getByRole('button', { name: /Conflits globaux/ }).click();
  await page.waitForTimeout(400);
  await captureMasters(page, `${suffix}-08f-masters-conflicts-populated.png`, m8, [
    'badge erreur', 'badge attention', 'badge info', 'badge salle à rechercher',
    'carte résumé erreur', 'carte résumé avertissement', 'carte résumé info',
    'liste conflit avertissement', 'liste conflit info',
  ]);

  // Error state: force the form-settings request to fail while keeping the previous content visible.
  await page.route('**/api/settings/masters-form', (route) => route.fulfill({ status: 500, contentType: 'application/json', body: '{"message":"Modèle indisponible"}' }));
  await page.reload({ waitUntil: 'networkidle' });
  await page.getByRole('button', { name: 'Mastères' }).click();
  await page.getByRole('button', { name: /Éditeur de programme/ }).click();
  await page.locator('summary').filter({ hasText: 'Modèle du formulaire' }).click();
  await page.waitForTimeout(400);
  await captureMasters(page, `${suffix}-08g-masters-error.png`, m8, [
    'cellule couleur importée', 'erreur modèle formulaire',
  ]);
  await page.unroute('**/api/settings/masters-form');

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
  const shellKeyboard = await checkShellKeyboard(page);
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
    keyboard,
    shellKeyboard,
    m8,
    shell,
  };
}

/** Builds a before/after PNG with the browser, avoiding an image-processing dependency. */
async function composePair(browser, beforePath, afterPath, outputPath, gap = 12) {
  const dataUrl = (file) => `data:image/png;base64,${fs.readFileSync(file).toString('base64')}`;
  const page = await browser.newPage({ viewport: { width: 100, height: 100 } });
  try {
    await page.setContent(`<!doctype html><html><head><style>
      html,body{margin:0;padding:0;background:#f8fafc}
      body{display:flex;align-items:flex-start;gap:${gap}px}
      img{display:block;max-width:none;flex:0 0 auto}
    </style></head><body>
      <img alt="Avant" src="${dataUrl(beforePath)}">
      <img alt="Après" src="${dataUrl(afterPath)}">
    </body></html>`, { waitUntil: 'load' });
    const sizes = await page.evaluate(() => Array.from(document.images).map((image) => ({ width: image.naturalWidth, height: image.naturalHeight })));
    if (sizes.length !== 2 || sizes.some((size) => !size.width || !size.height)) throw new Error(`Could not read composite dimensions for ${path.basename(outputPath)}`);
    await page.setViewportSize({ width: sizes[0].width + gap + sizes[1].width, height: Math.max(sizes[0].height, sizes[1].height) });
    await page.screenshot({ path: outputPath });
  } finally {
    await page.close();
  }
}

let webPortGlobal = 0;

async function main() {
  fs.mkdirSync(outDir, { recursive: true });
  if (!skipBuild) {
    run('npm', ['run', 'build'], { cwd: root });
  }

  browser = await chromium.launch({ headless: true });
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

  const reportPath = path.join(outDir, 'contrast-report.json');
  const mdPath = path.join(outDir, 'contrast-report.md');
  fs.writeFileSync(reportPath, JSON.stringify(contrastReports, null, 2));
  const table = (title, rows) => [
    `### ${title}`, '', '| Selector | Text | Font | FG | BG | Ratio | Minimum | Conforme |', '|---|---|---:|---|---|---:|---:|:---:|',
    ...rows.map((e) => `| ${e.selector} | ${e.text.replace(/\|/g, '/')} | ${e.fontSize} | ${e.fg} | ${e.bg} | ${e.ratio} | ${e.minimum ?? '—'} | ${e.pass === undefined || e.pass === null ? '—' : e.pass ? 'oui' : 'non'} |`),
    '',
  ];
  const md = ['# Contrast report', '', ...contrastReports.map((r) => [
    `## ${r.width}px ${r.scheme}`, '',
    ...table('Import screen (H5, M3)', r.importAnalyzed),
    ...table('Analysis report (H2, M7, M3)', r.analysisAnalyzed),
    ...table('Finding surfaces — injected probes (H2, M7)', r.probeAnalyzed),
    ...table('M8 screens — measured real surfaces', Object.entries(r.m8).flatMap(([screen, rows]) => rows.map((row) => ({ ...row, selector: `${screen} · ${row.name}` })))),
    ...table('Shell layout and primary actions', Object.entries(r.shell).map(([screen, s]) => ({
      selector: screen,
      text: `${s.viewport}px / document ${s.documentWidth}px · sidebar ${s.sidebarWidth ?? '—'}px · padding ${s.mainPadding ?? '—'} · primaires : ${s.filledPrimaries.join(' | ') || 'aucune'}`,
      fontSize: '—',
      fg: '—',
      bg: '—',
      ratio: '—',
      minimum: null,
      // Masters screens and secondary routes are component-owned, not shell targets.
      pass: isShellScreen(screen) ? shellScreenPass(s) : null,
    }))),
    ...table('Last screen', r.analyzed),
    `Semantics (import): ${JSON.stringify(r.importSample.semantics)}`, '',
    `Semantics (analysis): ${JSON.stringify(r.analysisSample.semantics)}`, '',
    `Focus ring: ${r.sample.focusRing}`, '',
    `Keyboard-only grid pass: ${JSON.stringify(r.keyboard)}`, '',
    `Keyboard-only shell pass: ${JSON.stringify(r.shellKeyboard)}`, '',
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
      await composePair(browser, beforePath, path.join(outDir, file), path.join(compareDir, file), gap);
      count += 1;
    }
    console.log(`Before/after composites: ${compareDir} (${count} images)`);
  }
  const missing = contrastReports.flatMap((report) => Object.entries(report.m8).flatMap(([screen, rows]) =>
    rows.filter((row) => row.missing).map((row) => `${report.width}-${report.scheme} ${screen}: ${row.name}`),
  ));
  const uiFailures = collectReportFailures(contrastReports);
  if (missing.length || uiFailures.length) throw new Error([
    ...(missing.length ? [`Missing required M8 surfaces:\n${missing.join('\n')}`] : []),
    ...(uiFailures.length ? [`Failed UI assertions:\n${uiFailures.join('\n')}`] : []),
  ].join('\n'));
}

let failure = null;
try {
  await main();
} catch (error) {
  failure = error;
  console.error(error);
} finally {
  if (browser) await browser.close().catch(() => {});
  for (const child of children.reverse()) if (child.exitCode === null) child.kill('SIGTERM');
  if (postgres) await postgres.stop().catch(() => {});
  fs.rmSync(tempDir, { recursive: true, force: true });
}
// Embedded PostgreSQL and Playwright leave handles on Windows; exit explicitly
// once the disposable data has been removed so CI and scripts do not hang.
process.exit(failure ? 1 : 0);
