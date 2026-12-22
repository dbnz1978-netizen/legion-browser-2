'use strict';

// Обновления установленной версии: electron-builder кладёт рядом app-update.yml
// с адресом релизов. electron-updater сверяет latest.yml и SHA-512 установщика.
let started = false;

function startUpdater() {
  if (started || !require('electron').app.isPackaged || process.platform !== 'win32') return;
  if (process.env.LEGION2_DISABLE_UPDATES === '1') return;
  const { autoUpdater } = require('electron-updater');
  started = true;
  autoUpdater.autoDownload = true;
  autoUpdater.autoInstallOnAppQuit = true;
  autoUpdater.on('error', error => console.error('Обновление ЛЕГИОН-2:', error.message));
  autoUpdater.on('update-downloaded', info => {
    console.log(`ЛЕГИОН-2: версия ${info.version} загружена и установится после выхода.`);
  });
  const check = () => autoUpdater.checkForUpdates().catch(error => {
    console.error('Проверка обновлений ЛЕГИОН-2:', error.message);
  });
  setTimeout(check, 4000).unref();
  setInterval(check, 6 * 60 * 60 * 1000).unref();
}

module.exports = { startUpdater };
