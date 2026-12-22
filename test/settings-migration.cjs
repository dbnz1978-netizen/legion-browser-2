'use strict';

// Windows-only acceptance test for migrating real legacy credentials through DPAPI/safeStorage.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const assert = require('node:assert/strict');
const { app, BrowserWindow, safeStorage } = require('electron');

const root = path.join(__dirname, '..');
const profile = path.join(os.tmpdir(), 'legion2-migration-profile-' + process.pid);
const legacyPath = path.join(profile, 'settings.json');
const proxyPath = path.join(profile, 'settings', 'proxy.json');
const backupPath = legacyPath + '.legacy-backup.enc';
const password = 'legacy-secret-for-safe-storage-test';
const legacy = {
  version: 1,
  settings: {
    proxies: [{
      id: 'legacy-migration-proxy',
      type: 'socks5',
      host: 'migration.proxy.test',
      port: 1080,
      username: 'migration-user',
      password,
      createdAt: '2026-01-01T10:00:00.000Z',
      updatedAt: '2026-01-02T10:00:00.000Z'
    }]
  }
};
const legacyText = JSON.stringify(legacy, null, 2);
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
async function waitFor(fn, note, seconds = 12) {
  for (let attempt = 0; attempt < seconds * 10; attempt++) {
    const value = await fn();
    if (value) return value;
    await pause(100);
  }
  throw new Error(note);
}

async function scenario() {
  if (process.platform !== 'win32') {
    throw new Error('Проверка реального Windows DPAPI должна выполняться на Windows runner.');
  }
  if (!await safeStorage.isAsyncEncryptionAvailable()) {
    throw new Error('Electron safeStorage недоступен на Windows runner.');
  }

  fs.mkdirSync(profile, { recursive: true });
  fs.writeFileSync(legacyPath, legacyText, 'utf8');
  process.env.LEGION2_TEST_PROFILE = profile;
  app.setPath('userData', profile);
  app.on('will-quit', () => {
    fs.rmSync(profile, { recursive: true, force: true });
  });

  require(path.join(root, 'src/main.cjs'));

  const win = await waitFor(() => BrowserWindow.getAllWindows().find(candidate =>
    !candidate.isDestroyed() && candidate.webContents.getURL().startsWith('file:')),
  'Главное окно Electron не открылось');

  const js = code => win.webContents.executeJavaScript(code, true);
  await js('document.getElementById("settings-button").click(); true');

  const settingsFrame = await waitFor(() => win.webContents.mainFrame.framesInSubtree.find(frame =>
    decodeURIComponent(frame.url).endsWith('/settings/index.html')),
  'Внутренняя страница настроек не загрузилась');

  await waitFor(async () => {
    try {
      return await settingsFrame.executeJavaScript(
        'Boolean(document.querySelector(".settings-section--proxy"))', true
      );
    } catch { return false; }
  }, 'Модуль прокси не открылся после миграции');

  await waitFor(() => fs.existsSync(proxyPath) && !fs.existsSync(legacyPath),
    'Миграция не создала proxy.json или не удалила старый файл после проверки');

  const currentText = fs.readFileSync(proxyPath, 'utf8');
  const current = JSON.parse(currentText);
  assert.equal(current.schemaVersion, 1);
  assert.equal(current.settings.proxies.length, 1);
  const record = current.settings.proxies[0];
  assert.equal(record.id, 'legacy-migration-proxy');
  assert.equal(record.host, 'migration.proxy.test');
  assert.equal(record.username, 'migration-user');
  assert.equal(typeof record.passwordEncrypted, 'string');
  assert.ok(record.passwordEncrypted.length > 0);
  assert.equal(Object.hasOwn(record, 'password'), false);
  assert.equal(currentText.includes(password), false);

  const decryptedPassword = await safeStorage.decryptStringAsync(
    Buffer.from(record.passwordEncrypted, 'base64')
  );
  assert.equal(decryptedPassword.result, password, 'Новый файл должен содержать расшифровываемый DPAPI ciphertext');
  assert.equal(decryptedPassword.shouldReEncrypt, false, 'Новый ciphertext не должен требовать повторного шифрования');

  assert.ok(fs.existsSync(backupPath), 'Зашифрованная резервная копия старого файла должна существовать');
  const backupText = fs.readFileSync(backupPath, 'utf8');
  const backup = JSON.parse(backupText);
  assert.equal(backup.format, 'LEGION-LEGACY-BACKUP-1');
  assert.equal(typeof backup.ciphertext, 'string');
  assert.ok(backup.ciphertext.length > 0);
  assert.equal(backupText.includes(password), false);
  const decryptedBackup = await safeStorage.decryptStringAsync(
    Buffer.from(backup.ciphertext, 'base64')
  );
  assert.equal(decryptedBackup.result, legacyText, 'Резервная копия должна восстанавливать исходный JSON без потерь');
  assert.equal(decryptedBackup.shouldReEncrypt, false, 'Новая резервная копия не должна требовать повторного шифрования');

  const uiState = await settingsFrame.executeJavaScript('(() => ({' +
    'breadcrumbs: document.getElementById("settings-breadcrumbs").textContent,' +
    'row: document.querySelector(".settings-table tbody tr")?.textContent || "",' +
    'saveDisabled: document.getElementById("save-settings").disabled' +
  '}))()', true);
  assert.ok(uiState.breadcrumbs.includes('Прокси'));
  assert.ok(uiState.row.includes('migration.proxy.test'));
  assert.ok(uiState.row.includes('Сохранён'));
  assert.equal(uiState.saveDisabled, true, 'Загруженное состояние должно быть чистым');

  console.log('Windows DPAPI migration passed: source verified, backup decrypts, new proxy.json contains encrypted password only.');
  win.destroy();
  await pause(300);
  app.quit();
}

app.whenReady().then(scenario).catch(error => {
  console.error('SETTINGS_MIGRATION_FAILED:', error.stack || error);
  app.exit(1);
});
