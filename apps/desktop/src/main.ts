import { app, BrowserWindow, dialog, ipcMain, Menu, shell } from 'electron';
import { autoUpdater } from 'electron-updater';
import { ChildProcess, spawn } from 'child_process';
import * as fs from 'fs';
import * as net from 'net';
import * as path from 'path';
import { backupBeforeUpgrade } from './backup';
import { assertEmbeddedDatabaseVersion, DatabaseVersionMismatchError, DatabaseVersionFileCorruptError, EmbeddedDb, startEmbeddedPostgres } from './database';
import { buildApplicationMenu } from './menu';
import { createUpdater } from './updater';
import { showMessageBoxWithOptionalParent } from './window-dialog';
import { StartupLogger } from './logger';
import { resolveUnder } from './safe-path';
import { classifyStartupError } from './error-classifier';
import { parseChangelog, entriesBetween, findEntry } from './changelog/parse';
import { decideShowChangelog, readLastSeenVersion, writeLastSeenVersion } from './changelog/seen';
import { isThemePreference, readThemePreference, writeThemePreference } from './theme-preference';

let api: ChildProcess | null = null;
let apiPort = 0;
let win: BrowserWindow | null = null;
let apiLog = '';
let db: EmbeddedDb | null = null;
let splash: BrowserWindow | null = null;
let updaterService: ReturnType<typeof createUpdater> | null = null;
let shutdownPromise: Promise<void> | null = null;
let servicesStopped = false;
let backupWarning: string | undefined;
let startupLogger: StartupLogger | null = null;

function getLogger(): StartupLogger {
  if (!startupLogger) {
    const logDirectory = path.join(app.getPath('userData'), 'logs');
    startupLogger = new StartupLogger(logDirectory);
  }
  return startupLogger;
}

/**
 * By default the app runs its own embedded PostgreSQL. To use an existing server instead, put
 * { "databaseUrl": "postgres://user:password@host:5432/dbname" } in <userData>/config.json.
 * Put "autoUpdate": false in <userData>/config.json to disable automatic update checks.
 */
function configPath() {
  return path.join(app.getPath('userData'), 'config.json');
}
function readConfig(): { databaseUrl?: string | null; autoUpdate?: boolean } {
  try {
    return JSON.parse(fs.readFileSync(configPath(), 'utf8'));
  } catch {
    return {};
  }
}
function ensureConfigFile() {
  if (!fs.existsSync(configPath())) {
    fs.mkdirSync(path.dirname(configPath()), { recursive: true });
    fs.writeFileSync(configPath(), JSON.stringify({ databaseUrl: null, autoUpdate: true }, null, 2));
  }
  return configPath();
}

function appIconPath(name: 'icon.png' | 'icon-small.png') {
  return app.isPackaged
    ? resolveUnder(process.resourcesPath, name)
    : resolveUnder(path.dirname(__dirname), 'build', name);
}

function logUpdate(message: string) {
  const logDirectory = path.join(app.getPath('userData'), 'logs');
  const logFile = path.join(logDirectory, 'update.log');
  try {
    fs.mkdirSync(logDirectory, { recursive: true });
    if (fs.existsSync(logFile) && fs.statSync(logFile).size >= 1_000_000) {
      const previousLog = `${logFile}.1`;
      if (fs.existsSync(previousLog)) fs.unlinkSync(previousLog);
      fs.renameSync(logFile, previousLog);
    }
    fs.appendFileSync(logFile, `${new Date().toISOString()} ${message}\n`);
  } catch (error) {
    console.error('Impossible d’écrire le journal de mise à jour:', error);
  }
}

function resolveBackend() {
  if (app.isPackaged) {
    const apiDirectory = path.join(process.resourcesPath, 'api', 'apps', 'api');
    return { main: path.join(apiDirectory, 'dist', 'main.js'), web: path.join(process.resourcesPath, 'web'), cwd: apiDirectory };
  }
  const apps = path.join(__dirname, '..', '..');
  return { main: path.join(apps, 'api', 'dist', 'main.js'), web: path.join(apps, 'web', 'out'), cwd: path.join(apps, 'api') };
}

function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.once('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const { port } = srv.address() as net.AddressInfo;
      srv.close(() => resolve(port));
    });
  });
}

async function waitForApi(port: number, timeoutMs = 60_000) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeoutMs) {
    if (!api || api.exitCode !== null) throw new Error('Le serveur s\'est arrêté au démarrage.');
    try {
      const r = await fetch(`http://127.0.0.1:${port}/api/health`);
      if (r.ok) return;
    } catch { /* not up yet */ }
    await new Promise((r) => setTimeout(r, 400));
  }
  throw new Error('Le serveur ne répond pas.');
}

function isTransientDatabaseError(err: unknown): boolean {
  if (!err) return false;
  if (err instanceof DatabaseVersionMismatchError || err instanceof DatabaseVersionFileCorruptError) {
    return false;
  }
  const msg = err instanceof Error ? err.message : String(err);
  const code = (err as any)?.code;
  if (code === 'EACCES' || code === 'ENOSPC') return false;
  if (/processus étranger|incompatible|corrompu|vide ou corrompu|invalide ou corrompu/i.test(msg)) {
    return false;
  }
  return true;
}

async function startApi(): Promise<number> {
  const logger = getLogger();
  const config = readConfig();
  const external = config.databaseUrl;
  let databaseUrl = external || '';

  if (!databaseUrl) {
    const databaseDirectory = path.join(app.getPath('userData'), 'database');
    assertEmbeddedDatabaseVersion(databaseDirectory);

    // Startup with retry & backoff for transient issues
    let attempts = 0;
    const maxAttempts = 3;
    let lastError: unknown = null;

    while (attempts < maxAttempts) {
      attempts++;
      if (db) {
        try {
          await db.stop();
        } catch {
          // ignore
        }
        db = null;
      }

      const dbPort = await freePort();
      logger.log('DB_START', `Tentative ${attempts}/${maxAttempts} de démarrage de PostgreSQL`, {
        port: dbPort,
        dir: databaseDirectory,
      });

      const startTime = Date.now();
      try {
        db = await startEmbeddedPostgres(databaseDirectory, dbPort, (m) => {
          apiLog = (apiLog + m + '\n').slice(-4000);
          logger.log('PG', m);
        });
        databaseUrl = db.url;
        logger.log('DB_READY', `PostgreSQL prêt en ${Date.now() - startTime}ms`, { port: dbPort });
        break;
      } catch (err) {
        lastError = err;
        db = null;
        logger.log('DB_FAIL', `Échec de démarrage de PostgreSQL à la tentative ${attempts}: ${String(err)}`);

        if (!isTransientDatabaseError(err)) {
          logger.log('DB_FATAL', `Erreur non transitoire détectée, abandon des tentatives supplémentaires.`);
          break;
        }

        if (attempts < maxAttempts) {
          const delay = attempts * 1000;
          logger.log('DB_RETRY', `Nouvelle tentative dans ${delay}ms...`);
          await new Promise((r) => setTimeout(r, delay));
        }
      }
    }

    if (!db && lastError) {
      throw lastError;
    }
  }

  const be = resolveBackend();
  if (!fs.existsSync(be.main)) throw new Error(`Backend introuvable : ${be.main}\nLancez « npm run build » à la racine du projet.`);

  // If an earlier API process is still running, terminate it before starting a new one
  if (api && api.exitCode === null && api.signalCode === null) {
    try {
      api.kill('SIGKILL');
    } catch {
      // ignore
    }
    api = null;
  }

  const port = await freePort();
  const backupsDirectory = path.join(app.getPath('userData'), 'backups');
  logger.log('API_SPAWN', `Lancement du processus API sur le port ${port}`);

  api = spawn(process.execPath, [be.main], {
    cwd: be.cwd,
    env: {
      ...process.env,
      ELECTRON_RUN_AS_NODE: '1',
      PORT: String(port),
      WEB_DIR: be.web,
      DATABASE_URL: databaseUrl,
      BACKUPS_DIR: backupsDirectory,
      APP_VERSION: app.getVersion(),
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  const keep = (d: Buffer) => {
    const text = d.toString();
    apiLog = (apiLog + text).slice(-4000);
    logger.log('API', text.trim());
  };
  api.stdout!.on('data', keep);
  api.stderr!.on('data', keep);

  await waitForApi(port);
  logger.log('API_READY', `API prête et fonctionnelle sur le port ${port}`);
  return port;
}

function showSplash() {
  const icon = fs.readFileSync(appIconPath('icon-small.png')).toString('base64');
  splash = new BrowserWindow({ width: 380, height: 220, frame: false, resizable: false, alwaysOnTop: true, show: true, backgroundColor: '#1d2733' });
  const html = `<body style="margin:0;display:grid;place-items:center;height:100vh;background:#1d2733;color:#fff;font:15px system-ui,sans-serif;text-align:center"><div><img src="data:image/png;base64,${icon}" width="72" height="72" alt=""><br><b style="font-size:18px">Emplois du temps ENISo</b><br><br>Démarrage…</div></body>`;
  splash.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(html));
}

async function createWindow(port: number) {
  win = new BrowserWindow({
    width: 1280, height: 860, minWidth: 900, minHeight: 600,
    title: 'Emplois du temps ENISo',
    show: false,
    icon: appIconPath('icon.png'),
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true },
  });
  win.once('ready-to-show', () => {
    win?.show();
    splash?.close();
    splash = null;
    updaterService?.onMainWindowShown();
  });
  const origin = `http://127.0.0.1:${port}`;
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (!url.startsWith(origin)) shell.openExternal(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (e, url) => { if (!url.startsWith(origin)) { e.preventDefault(); shell.openExternal(url); } });
  await win.loadURL(origin);
}

function showStartupError(err: Error): 'retry' | 'quit' {
  splash?.close();
  const logger = getLogger();
  const classified = classifyStartupError(err, `${apiLog}\n${logger.getTail()}`);
  logger.log('STARTUP_ERROR', classified.userMessage, { technicalDetail: classified.technicalDetail });

  const backupDir = path.join(app.getPath('userData'), 'backups');
  const hasBackups = fs.existsSync(backupDir) && fs.readdirSync(backupDir).length > 0;

  // Buttons: "Réessayer", "Ouvrir le dossier des journaux", "Copier les détails", "Ouvrir le dossier de configuration", "Quitter"
  // (and optionally "Restaurer depuis une sauvegarde" if corrupt and backups exist)
  const buttons: string[] = ['Réessayer', 'Ouvrir le dossier des journaux', 'Copier les détails', 'Ouvrir le dossier de configuration'];
  if (classified.isVersionMismatch || (hasBackups && /corrompu|illisible/i.test(classified.userMessage))) {
    buttons.push('Ouvrir les sauvegardes');
  }
  buttons.push('Quitter');

  const quitId = buttons.length - 1;
  const choice = dialog.showMessageBoxSync({
    type: 'error',
    title: 'Démarrage impossible',
    message: classified.userMessage,
    detail: `Détails techniques :\n${classified.technicalDetail}`,
    buttons,
    defaultId: 0,
    cancelId: quitId,
  });

  const chosen = buttons[choice];
  if (chosen === 'Réessayer') {
    return 'retry';
  } else if (chosen === 'Ouvrir le dossier des journaux') {
    const logsDirectory = path.join(app.getPath('userData'), 'logs');
    fs.mkdirSync(logsDirectory, { recursive: true });
    void shell.openPath(logsDirectory);
    return 'quit';
  } else if (chosen === 'Copier les détails') {
    const { clipboard } = require('electron');
    clipboard.writeText(`${classified.userMessage}\n\n${classified.technicalDetail}`);
    return 'quit';
  } else if (chosen === 'Ouvrir le dossier de configuration') {
    shell.showItemInFolder(ensureConfigFile());
    return 'quit';
  } else if (chosen === 'Ouvrir les sauvegardes') {
    fs.mkdirSync(backupDir, { recursive: true });
    void shell.openPath(backupDir);
    return 'quit';
  }

  return 'quit';
}

function assertNoIpcArguments(args: unknown[]) {
  if (args.length !== 0) throw new Error('Arguments IPC inattendus.');
}

ipcMain.handle('choose-folder', async (_event, ...args: unknown[]) => {
  assertNoIpcArguments(args);
  const r = await dialog.showOpenDialog(win!, { title: 'Choisir le dossier de destination', properties: ['openDirectory', 'createDirectory'] });
  return r.canceled ? null : r.filePaths[0];
});
ipcMain.handle('export-program-pdf', async (_event, ...args: unknown[]) => {
  if (args.length !== 1 || typeof args[0] !== 'string' || !/^[0-9a-f-]{36}$/iu.test(args[0]) || !apiPort) {
    throw new Error('Identifiant de programme invalide ou serveur indisponible.');
  }
  const id = args[0];
  const programResponse = await fetch(`http://127.0.0.1:${apiPort}/api/programs/${id}`);
  if (!programResponse.ok) throw new Error('Programme introuvable.');
  const programData: unknown = await programResponse.json();
  const rawCode = programData && typeof programData === 'object' && 'code' in programData && typeof programData.code === 'string' ? programData.code : 'programme';
  const code = rawCode.normalize('NFKD').replace(/[\u0300-\u036f]/gu, '').replace(/[^a-zA-Z0-9_-]+/gu, '-').replace(/^-+|-+$/gu, '').slice(0, 80) || 'programme';
  const result = await dialog.showSaveDialog(win!, {
    title: 'Exporter le programme en PDF',
    defaultPath: path.join(app.getPath('documents'), `Emploi-${code}-${new Date().toISOString().slice(0, 10)}.pdf`),
    filters: [{ name: 'Document PDF', extensions: ['pdf'] }],
  });
  if (result.canceled || !result.filePath) return null;
  const response = await fetch(`http://127.0.0.1:${apiPort}/api/programs/${id}/print.html`);
  if (!response.ok) throw new Error('Impossible de préparer le document PDF.');
  const html = await response.text();
  const printWindow = new BrowserWindow({
    show: false, width: 1280, height: 900,
    webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true },
  });
  try {
    await printWindow.loadURL(`data:text/html;base64,${Buffer.from(html, 'utf8').toString('base64')}`);
    const pdf = await printWindow.webContents.printToPDF({
      pageSize: 'A4', landscape: true, printBackground: true, preferCSSPageSize: true,
      margins: { top: 0.3, bottom: 0.3, left: 0.3, right: 0.3 },
    });
    fs.writeFileSync(result.filePath, pdf);
    return result.filePath;
  } finally {
    if (!printWindow.isDestroyed()) printWindow.destroy();
  }
});
ipcMain.handle('show-in-folder', (_event, ...args: unknown[]) => {
  if (args.length !== 1 || typeof args[0] !== 'string' || !path.isAbsolute(args[0])) {
    throw new Error('Chemin de fichier invalide.');
  }
  shell.showItemInFolder(args[0]);
});
ipcMain.handle('get-version', (_event, ...args: unknown[]) => {
  assertNoIpcArguments(args);
  return app.getVersion();
});
ipcMain.handle('get-theme', (_event, ...args: unknown[]) => {
  assertNoIpcArguments(args);
  return readThemePreference(app.getPath('userData'));
});
ipcMain.handle('set-theme', (_event, ...args: unknown[]) => {
  if (args.length !== 1 || !isThemePreference(args[0])) throw new Error('Thème invalide.');
  writeThemePreference(app.getPath('userData'), args[0]);
});
ipcMain.handle('get-update-status', (_event, ...args: unknown[]) => {
  assertNoIpcArguments(args);
  return updaterService?.getStatus() ?? null;
});
ipcMain.handle('check-for-updates', async (_event, ...args: unknown[]) => {
  assertNoIpcArguments(args);
  await updaterService?.checkForUpdates(true);
});
ipcMain.handle('install-update', async (_event, ...args: unknown[]) => {
  assertNoIpcArguments(args);
  await updaterService?.installUpdate();
});

ipcMain.handle('show-changelog', async (_event, ...args: unknown[]) => {
  assertNoIpcArguments(args);
  void openChangelogWindow();
});

if (process.platform === 'win32') app.setAppUserModelId('tn.enis.timetable');

// Single instance locking with waiting support if previous instance is closing
let gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  // Check for a few seconds if the lock frees up (previous instance quitting)
  const startTime = Date.now();
  while (!gotLock && Date.now() - startTime < 3500) {
    const sleep = (ms: number) => {
      const buf = new Int32Array(new SharedArrayBuffer(4));
      Atomics.wait(buf, 0, 0, ms);
    };
    sleep(300);
    gotLock = app.requestSingleInstanceLock();
  }
}

if (!gotLock) {
  // A second instance exits quietly without any error dialog
  app.quit();
} else {
  app.on('second-instance', () => {
    if (win) {
      if (win.isMinimized()) win.restore();
      win.focus();
    }
  });
}

function initServicesOnce() {
  if (updaterService) return;
  const platformCanUpdate = process.platform === 'win32' || (process.platform === 'linux' && Boolean(process.env.APPIMAGE));
  autoUpdater.logger = {
    info: (message?: unknown) => logUpdate(`INFO ${String(message ?? '')}`),
    warn: (message?: unknown) => logUpdate(`WARN ${String(message ?? '')}`),
    error: (message?: unknown) => logUpdate(`ERROR ${String(message ?? '')}`),
    debug: (message: string) => logUpdate(`DEBUG ${message}`),
  };
  if (process.env.ENIS_FORCE_DEV_UPDATE_CONFIG === '1') autoUpdater.forceDevUpdateConfig = true;
  updaterService = createUpdater({
    app,
    updater: autoUpdater,
    dialog: {
      showMessageBox: (options) => win && !win.isDestroyed()
        ? dialog.showMessageBox(win, options)
        : dialog.showMessageBox(options),
    },
    enabled: readConfig().autoUpdate !== false,
    supportedPlatform: platformCanUpdate,
    log: logUpdate,
    sendStatus: (status) => {
      if (win && !win.isDestroyed()) win.webContents.send('update-status', status);
    },
    openReleasePage: () => shell.openExternal('https://github.com/mohamedalibenchiekh/enis-timetable/releases/latest'),
    stopBeforeInstall: stopServices,
    recoverAfterInstallFailure: async () => {
      logUpdate('Redémarrage de récupération après échec d’installation de la mise à jour.');
      try {
        await stopServices();
      } catch (error) {
        logUpdate(`Nouvel échec de l’arrêt avant redémarrage de récupération: ${String(error)}`);
      }
      app.relaunch();
      app.exit(1);
    },
  });
  updaterService.start();
  Menu.setApplicationMenu(Menu.buildFromTemplate(buildApplicationMenu({
    openGuide: () => {
      if (!win || win.isDestroyed()) return;
      const currentUrl = win.webContents.getURL();
      if (!currentUrl || currentUrl.startsWith('about:')) return;
      try {
        const origin = new URL(currentUrl).origin;
        if (origin && origin !== 'null') void win.loadURL(`${origin}/aide/`);
      } catch { /* ignore if invalid URL */ }
    },
    saveGuidePdf: () => { void saveGuideAsPdf(); },
    showAbout: () => {
      const options = {
        title: 'À propos',
        message: 'Emplois du temps ENISo',
        detail: `Version ${app.getVersion()}\nDossier des données : ${app.getPath('userData')}`,
        buttons: ['OK'],
      };
      if (win && !win.isDestroyed()) void dialog.showMessageBox(win, options);
      else void dialog.showMessageBox(options);
    },
    openConfig: () => shell.showItemInFolder(ensureConfigFile()),
    checkForUpdates: () => { void updaterService?.checkForUpdates(true); },
    openBackupsScreen: () => {
      if (!win || win.isDestroyed()) return;
      const currentUrl = win.webContents.getURL();
      if (!currentUrl || currentUrl.startsWith('about:')) return;
      try {
        const origin = new URL(currentUrl).origin;
        if (origin && origin !== 'null') void win.loadURL(`${origin}/sauvegardes/`);
      } catch { /* ignore if invalid URL */ }
    },
    openBackups: () => {
        const directory = path.join(app.getPath('userData'), 'backups');
        fs.mkdirSync(directory, { recursive: true });
        void shell.openPath(directory).then((error) => {
          if (error) dialog.showErrorBox('Ouverture impossible', error);
        });
    },
    showChangelog: () => { void openChangelogWindow(); },
  })));
}

// ── Changelog helpers ─────────────────────────────────────────────────────────

function changelogFilePath(): string {
  if (app.isPackaged) return path.join(process.resourcesPath, 'CHANGELOG.md');
  // Development: two levels up from dist/ → apps/desktop → apps → repo root
  return path.join(__dirname, '..', '..', '..', 'CHANGELOG.md');
}

function readChangelogEntries() {
  try {
    const text = fs.readFileSync(changelogFilePath(), 'utf8');
    return parseChangelog(text);
  } catch (err) {
    logUpdate(`Impossible de lire CHANGELOG.md : ${String(err)}`);
    return [];
  }
}

/** Navigate the main window to the /nouveautes/ page (feature C). */
async function openChangelogWindow(): Promise<void> {
  if (!win || win.isDestroyed()) return;
  try {
    const currentUrl = win.webContents.getURL();
    if (!currentUrl || currentUrl.startsWith('about:')) return;
    const origin = new URL(currentUrl).origin;
    if (!origin || origin === 'null') return;
    void win.loadURL(`${origin}/nouveautes/`);
  } catch { /* ignore */ }
}

/**
 * Show-once logic (feature B): navigates to /nouveautes/ on first launch after
 * an upgrade. Never blocks startup; silently skips on any error.
 */
async function maybeShowChangelogAfterUpdate(previousAppVersion?: string | null): Promise<void> {
  try {
    const currentVersion = app.getVersion();
    const userDataPath = app.getPath('userData');
    const cfg = readConfig() as { showChangelogOnUpdate?: boolean };
    const settingEnabled = cfg.showChangelogOnUpdate !== false;
    let lastSeen = readLastSeenVersion(userDataPath);
    const isUnknownUpgrade = !lastSeen && previousAppVersion === 'inconnu';

    if (isUnknownUpgrade) {
      if (!settingEnabled) return;
      const allEntries = readChangelogEntries();
      const currentEntry = findEntry(allEntries, currentVersion);
      if (!currentEntry) {
        writeLastSeenVersion(userDataPath, currentVersion, logUpdate);
        return;
      }
      if (!win || win.isDestroyed()) return;
      const currentUrl = win.webContents.getURL();
      if (!currentUrl || currentUrl.startsWith('about:')) return;
      const origin = new URL(currentUrl).origin;
      if (!origin || origin === 'null') return;
      const target = `${origin}/nouveautes/?upTo=${encodeURIComponent(currentVersion)}`;
      await win.loadURL(target);
      writeLastSeenVersion(userDataPath, currentVersion, logUpdate);
      return;
    }

    // Migrate existing pre-feature installations that had state.json.version but no changelog key.
    if (!lastSeen && previousAppVersion) {
      lastSeen = previousAppVersion;
      writeLastSeenVersion(userDataPath, lastSeen, logUpdate);
    }
    const decision = decideShowChangelog({ currentVersion, lastSeen, settingEnabled });
    if (decision === 'first-install') {
      writeLastSeenVersion(userDataPath, currentVersion, logUpdate);
      return;
    }
    if (decision === 'nothing') return;
    const allEntries = readChangelogEntries();
    const toShow = entriesBetween(allEntries, lastSeen!, currentVersion);
    if (toShow.length === 0) {
      writeLastSeenVersion(userDataPath, currentVersion, logUpdate);
      return;
    }
    if (!win || win.isDestroyed()) return;
    const currentUrl = win.webContents.getURL();
    if (!currentUrl || currentUrl.startsWith('about:')) return;
    const origin = new URL(currentUrl).origin;
    if (!origin || origin === 'null') return;
    const target = `${origin}/nouveautes/?since=${encodeURIComponent(lastSeen!)}&upTo=${encodeURIComponent(currentVersion)}`;
    await win.loadURL(target);
    // Record as seen only after the update view has loaded successfully.
    writeLastSeenVersion(userDataPath, currentVersion, logUpdate);
  } catch (err) {
    logUpdate(`Erreur lors de l’affichage des nouveautés : ${String(err)}`);
  }
}

async function boot(): Promise<void> {
  showSplash();
  initServicesOnce();
  const userDataPath = app.getPath('userData');
  const backupResult = backupBeforeUpgrade(userDataPath, app.getVersion(), logUpdate);
  backupWarning = backupResult.warning;

  try {
    const port = await startApi();
    apiPort = port;
    await createWindow(port);
    setTimeout(() => { void maybeShowChangelogAfterUpdate(backupResult.previousVersion); }, 1500);
    if (backupWarning) {
      void dialog.showMessageBox(win!, {
        type: 'warning',
        title: 'Sauvegarde des données',
        message: `${backupWarning} L’application continue, mais vérifiez vos données avant de poursuivre.`,
        buttons: ['OK'],
      }).catch((error: unknown) => logUpdate(`Impossible d’afficher l’avertissement de sauvegarde: ${String(error)}`));
    }
  } catch (e) {
    const decision = showStartupError(e instanceof Error ? e : new Error(String(e)));
    if (decision === 'retry') {
      try {
        await stopServices();
      } catch (stopErr) {
        getLogger().log('STOP_FAIL', `Échec du nettoyage avant réessai: ${String(stopErr)}`);
      }
      servicesStopped = false;
      shutdownPromise = null;
      void boot();
    } else {
      app.quit();
    }
  }
}

app.whenReady().then(async () => {
  if (!app.hasSingleInstanceLock()) return;
  await boot();
});

app.on('window-all-closed', () => app.quit());

async function saveGuideAsPdf() {
  if (!win || win.isDestroyed()) return;
  const result = await dialog.showSaveDialog(win, {
    title: 'Enregistrer le guide en PDF',
    defaultPath: path.join(app.getPath('documents'), 'Guide-utilisateur-ENISo.pdf'),
    filters: [{ name: 'Document PDF', extensions: ['pdf'] }],
  });
  if (result.canceled || !result.filePath) return;
  let printWindow: BrowserWindow | undefined;
  try {
    const origin = new URL(win.webContents.getURL()).origin;
    printWindow = new BrowserWindow({
      show: false,
      width: 1280,
      height: 900,
      webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true },
    });
    await printWindow.loadURL(`${origin}/aide/`);
    const pdf = await printWindow.webContents.printToPDF({ pageSize: 'A4', printBackground: true, preferCSSPageSize: true });
    fs.writeFileSync(result.filePath, pdf);
  } catch (error) {
    await showMessageBoxWithOptionalParent(dialog, win ?? undefined, {
      type: 'error', title: 'Enregistrement impossible',
      message: `Le guide PDF n’a pas pu être enregistré : ${String(error)}`,
      buttons: ['OK'],
    });
  } finally {
    if (printWindow && !printWindow.isDestroyed()) printWindow.destroy();
  }
}

function stopServices(): Promise<void> {
  if (shutdownPromise) return shutdownPromise;
  const attempt = (async () => {
    const logger = getLogger();
    logger.log('SHUTDOWN', 'Arrêt des services...');
    const child = api;
    if (child && child.exitCode === null && child.signalCode === null) {
      await new Promise<void>((resolve, reject) => {
        let timeout: NodeJS.Timeout;
        const closed = () => {
          clearTimeout(timeout);
          resolve();
        };
        child.once('close', () => {
          closed();
        });
        timeout = setTimeout(() => {
          if (child.exitCode !== null || child.signalCode !== null) {
            closed();
            return;
          }
          if (!child.kill('SIGKILL')) {
            clearTimeout(timeout);
            reject(new Error('Le processus API ne répond pas à l’arrêt.'));
            return;
          }
          timeout = setTimeout(() => {
            clearTimeout(timeout);
            reject(new Error('Le processus API ne s’est pas arrêté après SIGKILL.'));
          }, 5_000);
        }, 5_000);
        if (!child.kill()) {
          clearTimeout(timeout);
          if (child.exitCode !== null || child.signalCode !== null) resolve();
          else reject(new Error('Impossible d’arrêter le processus API.'));
        }
      });
    }
    if (api === child) api = null;

    if (db) {
      const activeDatabase = db;
      try {
        await activeDatabase.stop();
        logger.log('SHUTDOWN', 'Base de données arrêtée proprement.');
      } catch (err) {
        logger.log('SHUTDOWN_ERR', `Erreur lors de l’arrêt de la base de données: ${String(err)}`);
      }
      db = null;
    }
    servicesStopped = true;
  })();
  shutdownPromise = attempt.catch((error: unknown) => {
    shutdownPromise = null;
    throw error;
  });
  return shutdownPromise;
}

app.on('will-quit', (event) => {
  if (servicesStopped || (!api && !db)) return;
  event.preventDefault();
  void stopServices().then(() => app.quit()).catch((error: unknown) => {
    shutdownPromise = null;
    logUpdate(`Arrêt sécurisé impossible: ${String(error)}`);
    void dialog.showMessageBox({
      type: 'error',
      title: 'Arrêt impossible',
      message: 'Le serveur intégré n’a pas pu être arrêté proprement. Vous pouvez réessayer ou quitter quand même.',
      detail: String(error),
      buttons: ['Réessayer', 'Quitter quand même'],
      defaultId: 0,
      cancelId: 1,
    }).then(({ response }) => {
      if (response === 0) {
        app.quit();
      } else {
        logUpdate('Arrêt forcé choisi après échec de l’arrêt sécurisé.');
        app.exit(1);
      }
    }).catch((dialogError: unknown) => {
      logUpdate(`Impossible d’afficher les options d’arrêt: ${String(dialogError)}; arrêt forcé.`);
      app.exit(1);
    });
  });
});

process.on('uncaughtException', (error) => {
  getLogger().log('UNCAUGHT', `Exception non interceptée: ${String(error)}`, { stack: error?.stack });
  void stopServices().finally(() => process.exit(1));
});

process.on('unhandledRejection', (reason) => {
  getLogger().log('UNHANDLED_REJECTION', `Promesse rejetée non interceptée: ${String(reason)}`);
  void stopServices().finally(() => {
    app.exit(1);
  });
});
