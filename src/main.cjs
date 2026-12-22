'use strict';

const { join } = require('node:path');
const { app, BrowserWindow, ipcMain, screen, safeStorage } = require('electron');

const root = process.env.LEGION2_TEST_ROOT || join(__dirname, '..');
const renderer = join(root, 'dist', 'renderer', 'index.html');
const preload = join(__dirname, 'preload.cjs');
const { SettingsController } = require('./settings/controller.cjs');
const { ProxySettingsStore } = require('./settings/proxy-store.cjs');

let mainWindow = null;
let closeRequestPending = false;
let allowWindowClose = false;
let pendingSecondInstanceFocus = false;

const dataDirectory = process.env.LEGION2_TEST_PROFILE ||
  join(app.getPath('appData'), 'legion-2-demo-v2');
app.setPath('userData', dataDirectory);

// Один профиль — один процесс: это исключает гонки при записи settings/*.json.
const hasSingleInstanceLock = app.requestSingleInstanceLock();

if (!hasSingleInstanceLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    pendingSecondInstanceFocus = true;
    focusMainWindow();
  });

  const proxySettings = new ProxySettingsStore({
    filePath: join(dataDirectory, 'settings', 'proxy.json'),
    legacyPath: join(dataDirectory, 'settings.json'),
    safeStorage
  });

  const settings = new SettingsController({
    sections: { proxy: proxySettings },
    channel: 'legion2:settings',
    getWindow: () => mainWindow
  });

  app.whenReady().then(async () => {
    const trustedSender = event => Boolean(mainWindow && !mainWindow.isDestroyed() &&
      event.sender === mainWindow.webContents &&
      event.senderFrame === mainWindow.webContents.mainFrame);

    app.on('web-contents-created', (_event, contents) => {
      contents.on('will-navigate', event => event.preventDefault());
      contents.setWindowOpenHandler(() => ({ action: 'deny' }));
    });

    ipcMain.handle('shell:confirm-close', event => {
      if (!trustedSender(event) || !mainWindow) {
        throw new Error('Запрос закрытия отклонён.');
      }
      if (!closeRequestPending) return { closing: false };
      allowWindowClose = true;
      closeRequestPending = false;
      mainWindow.close();
      return { closing: true };
    });

    ipcMain.handle('shell:cancel-close', event => {
      if (!trustedSender(event)) throw new Error('Запрос отмены закрытия отклонён.');
      closeRequestPending = false;
      return { canceled: true };
    });

    ipcMain.handle('shell:action', (event, action) => {
      if (!trustedSender(event) || !mainWindow) {
        throw new Error('Демонстрационное окно не является отправителем запроса.');
      }
      switch (action) {
        case 'minimize':
          mainWindow.minimize();
          break;
        case 'toggle-maximize':
          mainWindow.isMaximized() ? mainWindow.unmaximize() : mainWindow.maximize();
          break;
        case 'close':
          mainWindow.close();
          break;
        default:
          throw new Error('Неизвестное действие окна.');
      }
      return { maximized: mainWindow.isMaximized() };
    });

    await settings.register();
    createMainWindow();
    require('./updater.cjs').startUpdater();
  }).catch(error => {
    console.error('Не удалось запустить ЛЕГИОН-2:', error);
    app.quit();
  });

  app.on('window-all-closed', () => {
    settings.dispose();
    app.quit();
  });
}

function focusMainWindow() {
  const win = mainWindow;
  if (!win || win.isDestroyed()) return false;
  if (win.isMinimized()) win.restore();
  if (!win.isVisible()) win.show();
  win.focus();
  pendingSecondInstanceFocus = false;
  return true;
}

function createMainWindow() {
  const workArea = screen.getPrimaryDisplay().workAreaSize;
  const width = Math.min(1440, Math.max(720, workArea.width - 32));
  const height = Math.min(880, Math.max(560, workArea.height - 32));
  const win = new BrowserWindow({
    title: 'ЛЕГИОН-2',
    icon: null,
    width,
    height,
    minWidth: Math.min(1120, width),
    minHeight: Math.min(640, height),
    useContentSize: true,
    frame: false,
    resizable: true,
    show: false,
    center: true,
    backgroundColor: '#0f1a2b',
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false,
      preload
    }
  });

  mainWindow = win;
  const updateMaximized = () => {
    if (!win.isDestroyed()) win.webContents.send('window:maximized', win.isMaximized());
  };

  win.on('maximize', updateMaximized);
  win.on('unmaximize', updateMaximized);
  win.webContents.on('did-finish-load', updateMaximized);
  win.webContents.once('did-finish-load', () => {
    if (win.isDestroyed()) return;
    win.show();
    if (pendingSecondInstanceFocus) focusMainWindow();
  });

  win.on('close', event => {
    if (allowWindowClose) return;
    event.preventDefault();
    if (closeRequestPending) return;
    closeRequestPending = true;
    win.webContents.send('shell:request-app-close');
  });

  win.on('closed', () => {
    if (mainWindow === win) mainWindow = null;
  });

  win.webContents.on('before-input-event', (event, input) => {
    if (input.type === 'keyDown' && input.key === 'F4' && input.alt) {
      event.preventDefault();
      if (!input.isAutoRepeat) win.close();
    }
  });

  void win.loadFile(renderer);
}
