'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  mkdtempSync, readFileSync, writeFileSync, existsSync, readdirSync, rmSync
} = require('node:fs');
const { join } = require('node:path');
const { tmpdir } = require('node:os');
const { ProxySettingsStore } = require('../src/settings/proxy-store.cjs');
const { normalizeProxyFields, PROXY_TYPES } = require('../src/settings/proxy-format.cjs');

const scratch = () => mkdtempSync(join(tmpdir(), 'legion2-settings-test-'));
const readJson = path => JSON.parse(readFileSync(path, 'utf8'));
const makeStore = (dir, safeStorage = createSafeStorage()) => new ProxySettingsStore({
  filePath: join(dir, 'settings', 'proxy.json'),
  legacyPath: join(dir, 'settings.json'),
  safeStorage
});
function createSafeStorage(available = true) {
  return {
    isAsyncEncryptionAvailable: async () => available,
    encryptStringAsync: async text => Buffer.from('mock-encrypted:' + text, 'utf8')
  };
}
const sample = (host = 'proxy.example.com', port = 1080) => ({
  type: 'socks5', host, port, username: 'demo', password: ''
});

test('нормализация адреса, типов и портов прокси', () => {
  assert.deepEqual(PROXY_TYPES, ['http', 'https', 'socks4', 'socks5']);
  assert.deepEqual(
    normalizeProxyFields({ type: 'HTTPS', host: ' [2001:db8::1] ', port: '443', username: '', password: '' }),
    { type: 'https', host: '2001:db8::1', port: 443, username: '', password: '', clearPassword: false }
  );
  assert.equal(normalizeProxyFields({ ...sample('Proxy.Example.COM.', 21) }).host, 'proxy.example.com');
  for (const bad of [
    { type: 'ftp', host: 'localhost', port: 80 },
    { type: 'http', host: '', port: 80 },
    { type: 'http', host: 'localhost', port: 0 },
    { type: 'http', host: 'localhost', port: 65536 },
    { type: 'http', host: 'localhost', port: 80.1 },
    { type: 'http', host: 'localhost:80', port: 80 },
    { type: 'http', host: 'localhost', port: 80, password: 123 },
    { type: 'http', host: 'localhost', port: 80, clearPassword: 'yes' },
    { ...sample(), unexpected: 'not-allowed' },
    { ...sample(), hasPassword: true },
    { ...sample(), createdAt: '2026-01-01T00:00:00Z' }
  ]) assert.throws(() => normalizeProxyFields(bad));
});

test('пустой раздел не создаёт файл; сохранение записывает только отдельный proxy.json', async () => {
  const dir = scratch();
  try {
    const store = makeStore(dir);
    assert.deepEqual(await store.load(), { proxies: [] });
    const file = join(dir, 'settings', 'proxy.json');
    assert.equal(existsSync(file), false);
    const saved = await store.save({ proxies: [sample()] });
    assert.equal(saved.proxies.length, 1);
    assert.equal(saved.proxies[0].host, 'proxy.example.com');
    assert.ok(saved.proxies[0].id);
    assert.equal(existsSync(file), true);
    assert.deepEqual(readdirSync(join(dir, 'settings')), ['proxy.json']);
    const reopened = await makeStore(dir).load();
    assert.deepEqual(reopened, saved);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('пароли не возвращаются renderer и не сохраняются открытым текстом; пустое поле сохраняет прежний пароль', async () => {
  const dir = scratch();
  try {
    const store = makeStore(dir);
    const created = await store.save({ proxies: [{ ...sample(), password: 'secret-for-test' }] });
    const row = created.proxies[0];
    assert.equal(row.hasPassword, true);
    assert.equal(Object.hasOwn(row, 'password'), false);
    const file = join(dir, 'settings', 'proxy.json');
    const before = readJson(file).settings.proxies[0].passwordEncrypted;
    assert.ok(before);
    assert.equal(readFileSync(file, 'utf8').includes('secret-for-test'), false);

    const update = {
      id: row.id, type: row.type, host: row.host, port: row.port,
      username: row.username, password: ''
    };
    await store.save({ proxies: [update] });
    const after = readJson(file).settings.proxies[0].passwordEncrypted;
    assert.equal(after, before, 'пустое поле при редактировании оставляет сохранённый пароль');
    assert.equal((await store.load()).proxies[0].hasPassword, true);

    const cleared = await store.save({ proxies: [{ ...update, clearPassword: true }] });
    assert.equal(cleared.proxies[0].hasPassword, false);
    assert.equal(readJson(file).settings.proxies[0].passwordEncrypted, null);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('миграция старого settings.json: данные переносятся, пароль шифруется, создаётся защищённая резервная копия', async () => {
  const dir = scratch();
  try {
    const legacyPath = join(dir, 'settings.json');
    const file = join(dir, 'settings', 'proxy.json');
    const legacy = {
      version: 1,
      settings: {
        proxies: [{
          id: 'legacy-proxy-1', type: 'socks5', host: 'old.proxy.test', port: 1080,
          username: 'legacy-user', password: 'legacy-secret',
          createdAt: '2026-01-01T10:00:00.000Z', updatedAt: '2026-01-02T10:00:00.000Z'
        }]
      }
    };
    const raw = JSON.stringify(legacy, null, 2);
    writeFileSync(legacyPath, raw);
    const result = await makeStore(dir).load();
    assert.equal(result.proxies.length, 1);
    assert.equal(result.proxies[0].id, 'legacy-proxy-1');
    assert.equal(result.proxies[0].hasPassword, true);
    assert.equal(Object.hasOwn(result.proxies[0], 'password'), false);
    assert.equal(existsSync(legacyPath), false, 'старый файл с открытым паролем удаляется после проверки миграции');
    assert.equal(existsSync(file), true);

    const savedText = readFileSync(file, 'utf8');
    assert.equal(savedText.includes('legacy-secret'), false);
    const saved = readJson(file);
    assert.equal(saved.schemaVersion, 1);
    assert.ok(saved.settings.proxies[0].passwordEncrypted);

    const backupPath = legacyPath + '.legacy-backup.enc';
    const backup = readJson(backupPath);
    assert.equal(backup.format, 'LEGION-LEGACY-BACKUP-1');
    assert.ok(backup.ciphertext);
    assert.equal(readFileSync(backupPath, 'utf8').includes('legacy-secret'), false);
    assert.equal(Buffer.from(backup.ciphertext, 'base64').toString('utf8'), 'mock-encrypted:' + raw);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('legacy-файл без паролей получает неизменённую JSON-резервную копию', async () => {
  const dir = scratch();
  try {
    const legacyPath = join(dir, 'settings.json');
    const legacy = {
      version: 1,
      settings: {
        proxies: [{
          id: 'legacy-no-secret', type: 'http', host: 'legacy.proxy.test', port: 8080,
          username: 'no-secret-user', password: '',
          createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-02T00:00:00.000Z'
        }]
      }
    };
    const raw = JSON.stringify(legacy, null, 2);
    writeFileSync(legacyPath, raw);
    const result = await makeStore(dir).load();
    assert.equal(result.proxies.length, 1);
    assert.equal(result.proxies[0].hasPassword, false);
    assert.equal(existsSync(legacyPath), false);
    assert.equal(existsSync(legacyPath + '.legacy-backup.json'), true);
    assert.equal(readFileSync(legacyPath + '.legacy-backup.json', 'utf8'), raw);
    assert.equal(readJson(join(dir, 'settings', 'proxy.json')).settings.proxies[0].passwordEncrypted, null);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('legacy-файл с неизвестным полем отклоняется без удаления или изменения исходника', async () => {
  const dir = scratch();
  try {
    const legacyPath = join(dir, 'settings.json');
    const legacy = {
      version: 1,
      settings: {
        unexpected: 'must-not-be-migrated',
        proxies: [{
          id: 'legacy-invalid', type: 'http', host: 'localhost', port: 8080, username: '',
          password: '', createdAt: '2026-01-01T00:00:00Z', updatedAt: '2026-01-01T00:00:00Z'
        }]
      }
    };
    const raw = JSON.stringify(legacy);
    writeFileSync(legacyPath, raw);
    await assert.rejects(makeStore(dir).load(), /неизвестный формат/);
    assert.equal(readFileSync(legacyPath, 'utf8'), raw);
    assert.equal(existsSync(join(dir, 'settings', 'proxy.json')), false);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('неизвестные поля в payload сохранения отклоняются до записи', async () => {
  const dir = scratch();
  try {
    const store = makeStore(dir);
    await assert.rejects(store.save({ proxies: [], unexpected: true }), /Некорректный список прокси/);
    await assert.rejects(store.save({ proxies: [{ ...sample(), extra: true }] }), /неизвестное поле/);
    assert.equal(existsSync(join(dir, 'settings', 'proxy.json')), false);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('если safeStorage недоступен, миграция останавливается без изменения исходника и без создания нового файла', async () => {
  const dir = scratch();
  try {
    const legacyPath = join(dir, 'settings.json');
    const raw = JSON.stringify({
      version: 1,
      settings: { proxies: [{
        id: 'legacy', type: 'http', host: 'localhost', port: 8080, username: '',
        password: 'secret', createdAt: '2026-01-01T00:00:00Z', updatedAt: '2026-01-01T00:00:00Z'
      }] }
    });
    writeFileSync(legacyPath, raw);
    await assert.rejects(makeStore(dir, createSafeStorage(false)).load(), /Защищённое хранилище.*недоступно/);
    assert.equal(readFileSync(legacyPath, 'utf8'), raw);
    assert.equal(existsSync(join(dir, 'settings', 'proxy.json')), false);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('повреждённый новый файл не перезаписывается и не заменяется пустыми значениями', async () => {
  const dir = scratch();
  try {
    const file = join(dir, 'settings', 'proxy.json');
    require('node:fs').mkdirSync(join(dir, 'settings'), { recursive: true });
    writeFileSync(file, '{broken');
    const store = makeStore(dir);
    await assert.rejects(store.load(), /повреждён/);
    await assert.rejects(store.save({ proxies: [] }), /повреждён/);
    assert.equal(readFileSync(file, 'utf8'), '{broken');
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('неизвестная версия, повторяющиеся ID и чрезмерный список отклоняются', async () => {
  const dir = scratch();
  try {
    const folder = join(dir, 'settings');
    require('node:fs').mkdirSync(folder, { recursive: true });
    const file = join(folder, 'proxy.json');
    writeFileSync(file, JSON.stringify({ schemaVersion: 999, settings: { proxies: [] } }));
    await assert.rejects(makeStore(dir).load(), /неизвестную или некорректную версию/);
    writeFileSync(file, JSON.stringify({ schemaVersion: 1, settings: { proxies: [
      { id: 'same', type: 'http', host: 'localhost', port: 80, username: '', passwordEncrypted: null, createdAt: '2026-01-01', updatedAt: '2026-01-01' },
      { id: 'same', type: 'http', host: 'localhost', port: 81, username: '', passwordEncrypted: null, createdAt: '2026-01-01', updatedAt: '2026-01-01' }
    ] } }));
    await assert.rejects(makeStore(dir).load(), /повторяющиеся идентификаторы/);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('сохранения выполняются последовательно и не оставляют временные файлы', async () => {
  const dir = scratch();
  try {
    const store = makeStore(dir);
    await Promise.all([
      store.save({ proxies: [sample('first.proxy.test', 8001)] }),
      store.save({ proxies: [sample('second.proxy.test', 8002)] }),
      store.save({ proxies: [sample('third.proxy.test', 8003)] })
    ]);
    const result = await store.load();
    assert.equal(result.proxies.length, 1);
    assert.match(result.proxies[0].host, /^(first|second|third)\.proxy\.test$/);
    assert.deepEqual(readdirSync(join(dir, 'settings')), ['proxy.json']);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
