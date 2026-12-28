import { createHash } from 'node:crypto';
import fs from 'node:fs';
import type { FSWatcher } from 'node:fs';
import { promises as fsp } from 'node:fs';
import path from 'node:path';
import { BrowserWindow, Menu, app, dialog, ipcMain, screen, shell } from 'electron';
import type { BootstrapData, ScanProgress, SettingsData, UserData } from '@shared/types';
import { DataStore } from './store';
import type { WindowState } from './store';
import { scanFolders } from './scanner';
import { registerVolnaProtocols, registerVolnaSchemes } from './protocols';

const APP_ID = 'ru.volna.player';
const TITLEBAR_HEIGHT = 44;

// Set userData before taking the single-instance lock so isolated profiles
// (tests, portable launches with VOLNA_USER_DATA) don't fight over one lock.
const dataDir = process.env.VOLNA_USER_DATA
  ? path.resolve(process.env.VOLNA_USER_DATA)
  : path.join(app.getPath('appData'), 'Volna');
fs.mkdirSync(dataDir, { recursive: true });
app.setPath('userData', dataDir);

const gotSingleInstanceLock = app.requestSingleInstanceLock();
if (!gotSingleInstanceLock) {
  app.quit();
} else {
  bootstrap(dataDir);
}

function bootstrap(profileDir: string): void {
  app.setAppUserModelId(APP_ID);
  app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');

  registerVolnaSchemes();

  let store: DataStore;
  let mainWindow: BrowserWindow | null = null;
  const watchers = new Map<string, FSWatcher>();
  let watchTimer: NodeJS.Timeout | null = null;
  let scanning = false;
  let scanRequested = false;
  let scanRequestedForce = false;
  const scanWaiters: Array<() => void> = [];

  const sendToRenderer = (channel: string, payload: unknown): void => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send(channel, payload);
    }
  };

  const emitProgress = (progress: ScanProgress): void => {
    sendToRenderer('scan:progress', progress);
  };

  async function runScanOnce(force: boolean): Promise<void> {
    const previous = store.getLibrary();
    emitProgress({ phase: 'discovering', current: 0, total: 0 });
    try {
      const folders = store.getSettings().folders;
      const snapshot = await scanFolders({
        folders,
        coversDir: store.coversDir,
        previous,
        force,
        onProgress: emitProgress
      });
      const prevById = new Map((previous?.tracks ?? []).map((t) => [t.id, t]));
      const added = snapshot.tracks.filter((t) => !prevById.has(t.id)).length;
      const updated = snapshot.tracks.filter((t) => {
        const old = prevById.get(t.id);
        return Boolean(old && (old.mtimeMs !== t.mtimeMs || old.size !== t.size || old.coverKey !== t.coverKey));
      }).length;
      const newIds = new Set(snapshot.tracks.map((t) => t.id));
      const removed = previous ? previous.tracks.filter((t) => !newIds.has(t.id)).length : 0;
      const incomplete = snapshot.incomplete === true || snapshot.errors.length > 0;
      const warning = incomplete
        ? 'Часть папок или файлов недоступна — треки из них сохранены в библиотеке.'
        : undefined;

      store.setLibrary(snapshot);
      sendToRenderer('library:updated', snapshot);
      emitProgress({
        phase: 'done',
        current: snapshot.tracks.length,
        total: snapshot.tracks.length,
        added,
        updated,
        removed,
        incomplete,
        warning
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      console.error('[volna] scan failed', error);
      emitProgress({ phase: 'error', current: 0, total: 0, message });
    }
  }

  function requestScan(force = false): Promise<void> {
    if (scanning) {
      scanRequested = true;
      scanRequestedForce = scanRequestedForce || force;
      return new Promise((resolve) => scanWaiters.push(resolve));
    }
    scanning = true;
    const run = async (): Promise<void> => {
      let nextForce = force;
      do {
        scanRequested = false;
        scanRequestedForce = false;
        await runScanOnce(nextForce);
        nextForce = scanRequestedForce;
      } while (scanRequested);
    };
    return run().finally(() => {
      scanning = false;
      const waiters = scanWaiters.splice(0);
      for (const resolve of waiters) resolve();
    });
  }

  function scheduleWatchScan(): void {
    if (watchTimer) clearTimeout(watchTimer);
    watchTimer = setTimeout(() => {
      watchTimer = null;
      void requestScan(false);
    }, 1500);
  }

  function syncWatchers(): void {
    const settings = store.getSettings();
    const wanted = new Set(settings.folders.map((f) => path.resolve(f)));

    for (const [folder, watcher] of watchers) {
      if (!wanted.has(folder) || !settings.autoWatch) {
        try {
          watcher.close();
        } catch {
          // ignore
        }
        watchers.delete(folder);
      }
    }
    if (!settings.autoWatch) return;

    for (const folder of wanted) {
      if (watchers.has(folder)) continue;
      if (!fs.existsSync(folder)) continue;
      try {
        const watcher = fs.watch(folder, { recursive: true }, (_eventType, fileName) => {
          if (fileName) {
            const name = fileName.toString();
            if (/(^|[\\/])desktop\.ini$/i.test(name) || /\.tmp$/i.test(name) || /(^|[\\/])~\$/.test(name)) {
              return;
            }
          }
          scheduleWatchScan();
        });
        watcher.on('error', () => {
          try {
            watcher.close();
          } catch {
            // ignore
          }
          watchers.delete(folder);
        });
        watchers.set(folder, watcher);
      } catch (error) {
        console.warn('[volna] cannot watch folder', folder, error);
      }
    }
  }

  function closeWatchers(): void {
    if (watchTimer) {
      clearTimeout(watchTimer);
      watchTimer = null;
    }
    for (const watcher of watchers.values()) {
      try {
        watcher.close();
      } catch {
        // ignore
      }
    }
    watchers.clear();
  }

  function pickCoverFile(albumId: string): string | null {
    if (!mainWindow) return null;
    const result = dialog.showOpenDialogSync(mainWindow, {
      title: 'Выберите обложку альбома',
      properties: ['openFile'],
      filters: [{ name: 'Изображения', extensions: ['jpg', 'jpeg', 'png', 'webp'] }]
    });
    if (!result || result.length === 0) return null;
    const sourcePath = result[0];
    const ext = path.extname(sourcePath).toLowerCase().replace('.', '') || 'jpg';
    const safeExt = ext === 'jpeg' ? 'jpg' : ext;
    try {
      const bytes = fs.readFileSync(sourcePath);
      if (bytes.length === 0 || bytes.length > 20 * 1024 * 1024) return null;
      const digest = createHash('sha1').update(bytes).digest('hex').slice(0, 10);
      const safeAlbum = albumId.replace(/[^a-z0-9_-]/gi, '') || 'cover';
      const key = `${safeAlbum}-custom-${digest}.${safeExt}`;
      const target = path.join(store.coversDir, key);
      if (!fs.existsSync(target)) fs.writeFileSync(target, bytes);
      return key;
    } catch (error) {
      console.error('[volna] cover pick failed', error);
      return null;
    }
  }

  function registerIpc(): void {
    ipcMain.handle('app:bootstrap', (): BootstrapData => {
      return {
        library: store.getLibrary(),
        user: store.getUser(),
        settings: store.getSettings(),
        appVersion: app.getVersion(),
        dataDir: store.getDataDir(),
        defaultLibraryPath: store.defaultLibraryPath,
        platform: process.platform,
        stateRecovery: store.getStateRecovery()
      };
    });

    ipcMain.handle('library:scan', async (_event, options?: { force?: boolean }): Promise<void> => {
      await requestScan(Boolean(options?.force));
    });

    ipcMain.handle('library:pickFolder', async (): Promise<string | null> => {
      if (!mainWindow) return null;
      const result = await dialog.showOpenDialog(mainWindow, {
        title: 'Выберите папку с музыкой',
        buttonLabel: 'Добавить папку',
        properties: ['openDirectory']
      });
      if (result.canceled || result.filePaths.length === 0) return null;
      return path.resolve(result.filePaths[0]);
    });

    ipcMain.handle('library:addFolder', async (_event, folder: string): Promise<SettingsData | null> => {
      if (typeof folder !== 'string' || !folder.trim()) return null;
      const settings = store.addFolder(folder);
      if (!settings) return null;
      syncWatchers();
      void requestScan(false);
      return settings;
    });

    ipcMain.handle('library:removeFolder', async (_event, folder: string): Promise<SettingsData> => {
      const settings = store.removeFolder(typeof folder === 'string' ? folder : '');
      syncWatchers();
      void requestScan(false);
      return settings;
    });

    ipcMain.on('state:save', (_event, user: UserData) => {
      try {
        store.setUser(user);
      } catch (error) {
        console.error('[volna] failed to save user state', error);
      }
    });

    ipcMain.handle('cover:pick', async (_event, albumId: string): Promise<string | null> => {
      if (typeof albumId !== 'string' || !albumId) return null;
      return pickCoverFile(albumId);
    });

    ipcMain.handle('shell:showItem', async (_event, trackId: string): Promise<boolean> => {
      if (typeof trackId !== 'string') return false;
      const track = store.getLibrary()?.tracks.find((t) => t.id === trackId);
      if (!track) return false;
      try {
        await fsp.access(track.path);
        shell.showItemInFolder(track.path);
        return true;
      } catch {
        return false;
      }
    });

    ipcMain.handle('shell:openDataFolder', async (): Promise<void> => {
      await shell.openPath(store.getDataDir());
    });
  }

  function boundsVisibleOnSomeDisplay(width: number, height: number, x: number, y: number): boolean {
    for (const display of screen.getAllDisplays()) {
      const area = display.workArea;
      const overlapX = Math.min(x + width, area.x + area.width) - Math.max(x, area.x);
      const overlapY = Math.min(y + height, area.y + area.height) - Math.max(y, area.y);
      if (overlapX >= 120 && overlapY >= 80) return true;
    }
    return false;
  }

  function resolveWindowState(): WindowState {
    const saved = store.getWindowState();
    const primary = screen.getPrimaryDisplay().workArea;
    const defaultWidth = Math.min(1440, primary.width - 32);
    const defaultHeight = Math.min(900, primary.height - 32);
    let width = saved?.width && saved.width >= 1000 ? saved.width : defaultWidth;
    let height = saved?.height && saved.height >= 640 ? saved.height : defaultHeight;
    width = Math.min(width, Math.max(1000, primary.width));
    height = Math.min(height, Math.max(640, primary.height));

    let x = saved?.x;
    let y = saved?.y;
    if (
      typeof x !== 'number' ||
      typeof y !== 'number' ||
      !Number.isFinite(x) ||
      !Number.isFinite(y) ||
      !boundsVisibleOnSomeDisplay(width, height, x, y)
    ) {
      x = Math.round(primary.x + (primary.width - width) / 2);
      y = Math.round(primary.y + (primary.height - height) / 2);
    }
    return { width, height, x, y, maximized: Boolean(saved?.maximized) };
  }

  function saveWindowState(win: BrowserWindow): void {
    if (win.isDestroyed() || win.isMinimized()) return;
    const maximized = win.isMaximized();
    const bounds = maximized ? win.getNormalBounds() : win.getBounds();
    store.setWindowState({
      width: Math.max(1000, bounds.width),
      height: Math.max(640, bounds.height),
      x: bounds.x,
      y: bounds.y,
      maximized
    });
  }

  function createWindow(): void {
    const windowState = resolveWindowState();
    const iconPath = path.join(app.getAppPath(), 'build', 'icon.ico');
    const icon = fs.existsSync(iconPath) ? iconPath : undefined;

    mainWindow = new BrowserWindow({
      width: windowState.width,
      height: windowState.height,
      x: windowState.x,
      y: windowState.y,
      minWidth: 1000,
      minHeight: 640,
      show: false,
      title: 'Волна',
      backgroundColor: '#0a0a0c',
      icon,
      titleBarStyle: 'hidden',
      titleBarOverlay: {
        color: '#0a0a0c',
        symbolColor: '#c9c9d2',
        height: TITLEBAR_HEIGHT
      },
      webPreferences: {
        preload: path.join(__dirname, '../preload/index.cjs'),
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
        webSecurity: true,
        spellcheck: false,
        backgroundThrottling: false
      }
    });

    mainWindow.once('ready-to-show', () => {
      if (!mainWindow) return;
      if (windowState.maximized) mainWindow.maximize();
      mainWindow.show();
    });

    let windowSaveTimer: NodeJS.Timeout | null = null;
    const queueWindowSave = (): void => {
      if (windowSaveTimer) clearTimeout(windowSaveTimer);
      windowSaveTimer = setTimeout(() => {
        windowSaveTimer = null;
        if (mainWindow) saveWindowState(mainWindow);
      }, 350);
    };
    mainWindow.on('resize', queueWindowSave);
    mainWindow.on('move', queueWindowSave);
    mainWindow.on('maximize', queueWindowSave);
    mainWindow.on('unmaximize', queueWindowSave);
    mainWindow.on('close', () => {
      if (windowSaveTimer) {
        clearTimeout(windowSaveTimer);
        windowSaveTimer = null;
      }
      if (mainWindow) saveWindowState(mainWindow);
    });
    mainWindow.on('closed', () => {
      mainWindow = null;
    });

    mainWindow.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    mainWindow.webContents.on('will-navigate', (event, url) => {
      const devUrl = process.env.VITE_DEV_SERVER_URL;
      const allowed = devUrl ? url.startsWith(devUrl) : url.startsWith('file://');
      if (!allowed) event.preventDefault();
    });
    mainWindow.webContents.on('before-input-event', (event, input) => {
      if (input.type === 'keyDown' && input.key === 'F12' && process.env.VOLNA_DEVTOOLS === '1') {
        mainWindow?.webContents.toggleDevTools();
        event.preventDefault();
      }
    });

    const devUrl = process.env.VITE_DEV_SERVER_URL;
    if (devUrl) {
      void mainWindow.loadURL(devUrl);
    } else {
      void mainWindow.loadFile(path.join(__dirname, '../renderer/index.html'));
    }

    if (process.env.VOLNA_DEVTOOLS === '1' && devUrl) {
      mainWindow.webContents.openDevTools({ mode: 'detach' });
    }
  }

  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.show();
      mainWindow.focus();
    }
  });

  /**
   * First-run library folder, in order of preference:
   *   1. VOLNA_LIBRARY environment variable;
   *   2. a "Music" folder next to the launched project / portable build;
   *   3. the standard Windows Music folder.
   * Users can always add or replace folders later in Settings.
   */
  function resolveDefaultLibraryPath(): string {
    if (process.env.VOLNA_LIBRARY) return path.resolve(process.env.VOLNA_LIBRARY);
    const candidates = [
      path.join(process.cwd(), 'Music'),
      path.resolve(path.dirname(app.getPath('exe')), '..', '..', 'Music')
    ];
    for (const candidate of candidates) {
      try {
        if (fs.statSync(candidate).isDirectory()) return candidate;
      } catch {
        // try the next candidate
      }
    }
    return app.getPath('music');
  }

  app.whenReady().then(() => {
    const defaultLibraryPath = resolveDefaultLibraryPath();

    store = new DataStore(profileDir, defaultLibraryPath);
    registerVolnaProtocols({
      coversDir: store.coversDir,
      getLibrary: () => store.getLibrary()
    });
    registerIpc();
    Menu.setApplicationMenu(null);
    createWindow();
    syncWatchers();

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) createWindow();
    });
  });

  app.on('window-all-closed', () => {
    app.quit();
  });

  app.on('before-quit', () => {
    closeWatchers();
    if (mainWindow && !mainWindow.isDestroyed()) saveWindowState(mainWindow);
  });
}
