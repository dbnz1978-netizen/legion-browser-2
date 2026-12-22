'use strict';

// Windows-only migration acceptance test using Electron's real safeStorage/DPAPI.
// It deliberately avoids creating a BrowserWindow: UI behavior is covered by settings-ui.cjs.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const assert = require('node:assert/strict');
const { app, safeStorage } = require('electron');
const { ProxySettingsStore } = require('../src/settings/proxy-store.cjs');

const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'legion2-dpapi-migration-'));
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

async function scenario() {
  assert.equal(process.platform, 'win32',
    'Проверка реального Windows DPAPI должна выполняться на Windows runner.');

  await app.whenReady();
  assert.equal(await safeStorage.isAsyncEncryptionAvailable(), true,
    'Electron safeStorage должен подтвердить доступность Windows DPAPI.');

  fs.writeFileSync(legacyPath, legacyText, 'utf8');
  const store = new ProxySettingsStore({
    filePath: proxyPath,
    legacyPath,
    safeStorage
  });

  // Loading the section runs exactly the same migration implementation used by the app.
  const publicData = await store.load();
  assert.equal(publicData.proxies.length, 1);
  assert.equal(publicData.proxies[0].id, 'legacy-migration-proxy');
  assert.equal(publicData.proxies[0].host, 'migration.proxy.test');
  assert.equal(publicData.proxies[0].port, 1080);
  assert.equal(publicData.proxies[0].username, 'migration-user');
  assert.equal(publicData.proxies[0].hasPassword, true);
  assert.equal(Object.hasOwn(publicData.proxies[0], 'password'), false,
    'Store must not return a password to Renderer-facing callers.');

  assert.equal(fs.existsSync(legacyPath), false,
    'Исходный legacy-файл удаляется только после завершения миграции.');
  assert.equal(fs.existsSync(proxyPath), true);

  const currentText = fs.readFileSync(proxyPath, 'utf8');
  const current = JSON.parse(currentText);
  assert.equal(current.schemaVersion, 1);
  assert.equal(current.settings.proxies.length, 1);
  const record = current.settings.proxies[0];
  assert.equal(record.id, 'legacy-migration-proxy');
  assert.equal(record.host, 'migration.proxy.test');
  assert.equal(typeof record.passwordEncrypted, 'string');
  assert.ok(record.passwordEncrypted.length > 0);
  assert.equal(Object.hasOwn(record, 'password'), false);
  assert.equal(currentText.includes(password), false,
    'Новый JSON не должен содержать открытый пароль.');

  const decryptedPassword = await safeStorage.decryptStringAsync(
    Buffer.from(record.passwordEncrypted, 'base64')
  );
  assert.equal(decryptedPassword.result, password,
    'Новый proxy.json должен содержать пароль, расшифровываемый настоящим Windows DPAPI.');
  assert.equal(typeof decryptedPassword.shouldReEncrypt, 'boolean');

  assert.equal(fs.existsSync(backupPath), true,
    'При legacy-пароле должна создаваться зашифрованная резервная копия.');
  const backupText = fs.readFileSync(backupPath, 'utf8');
  const backup = JSON.parse(backupText);
  assert.equal(backup.format, 'LEGION-LEGACY-BACKUP-1');
  assert.equal(typeof backup.ciphertext, 'string');
  assert.ok(backup.ciphertext.length > 0);
  assert.equal(backupText.includes(password), false,
    'Резервная копия также не должна содержать открытый пароль.');
  assert.equal(backup.sha256, crypto.createHash('sha256').update(legacyText).digest('hex'));

  const decryptedBackup = await safeStorage.decryptStringAsync(
    Buffer.from(backup.ciphertext, 'base64')
  );
  assert.equal(decryptedBackup.result, legacyText,
    'Резервная копия должна восстанавливать исходный JSON без потерь.');
  assert.equal(typeof decryptedBackup.shouldReEncrypt, 'boolean');

  console.log('Windows DPAPI migration passed: legacy source validated, password encrypted, backup decrypts, plaintext removed.');
}

scenario().then(() => {
  fs.rmSync(profile, { recursive: true, force: true });
  app.exit(0);
}).catch(error => {
  console.error('SETTINGS_MIGRATION_FAILED:', error.stack || error);
  fs.rmSync(profile, { recursive: true, force: true });
  app.exit(1);
});
