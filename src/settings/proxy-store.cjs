'use strict';

const { randomUUID, createHash } = require('node:crypto');
const { constants } = require('node:fs');
const { copyFile, mkdir, readFile, rename, rm, writeFile } = require('node:fs/promises');
const { dirname } = require('node:path');
const {
  PROXY_SCHEMA_VERSION,
  MAX_PROXIES,
  MAX_SETTINGS_FILE_BYTES,
  isRecord,
  normalizeProxyFields,
  parseProxyFile,
  toPublicProxy
} = require('./proxy-format.cjs');

class ProxySettingsStore {
  #filePath;
  #legacyPath;
  #safeStorage;
  #records = [];
  #loaded = false;
  #queue = Promise.resolve();

  constructor({ filePath, legacyPath, safeStorage }) {
    if (typeof filePath !== 'string' || !filePath) throw new TypeError('Не указан путь proxy.json.');
    if (typeof legacyPath !== 'string' || !legacyPath) throw new TypeError('Не указан путь старого settings.json.');
    this.#filePath = filePath;
    this.#legacyPath = legacyPath;
    this.#safeStorage = safeStorage;
  }

  #run(action) {
    const task = this.#queue.then(async () => {
      await this.#ensureLoaded();
      return action();
    });
    this.#queue = task.then(() => undefined, () => undefined);
    return task;
  }

  async #encrypt(text) {
    if (!text) return null;
    if (!this.#safeStorage || typeof this.#safeStorage.isAsyncEncryptionAvailable !== 'function' ||
        !await this.#safeStorage.isAsyncEncryptionAvailable()) {
      throw new Error('Защищённое хранилище Windows недоступно. Пароль не был сохранён.');
    }
    try {
      return (await this.#safeStorage.encryptStringAsync(text)).toString('base64');
    } catch {
      throw new Error('Не удалось зашифровать пароль. Данные не были сохранены.');
    }
  }

  async #writeAtomic(path, text) {
    const temporary = path + '.' + process.pid + '.' + randomUUID() + '.tmp';
    try {
      await mkdir(dirname(path), { recursive: true });
      await writeFile(temporary, text, { encoding: 'utf8', flag: 'wx' });
      await rename(temporary, path);
    } finally {
      await rm(temporary, { force: true }).catch(() => {});
    }
  }

  async #writeCurrent(records) {
    const value = {
      schemaVersion: PROXY_SCHEMA_VERSION,
      settings: { proxies: records }
    };
    await this.#writeAtomic(this.#filePath, JSON.stringify(value, null, 2) + '\n');
    return value;
  }

  async #backupLegacy(rawText, containsSecrets) {
    const digest = createHash('sha256').update(rawText).digest('hex');
    const encrypted = containsSecrets;
    const suffix = encrypted ? '.legacy-backup.enc' : '.legacy-backup.json';
    let backupPath = this.#legacyPath + suffix;

    try {
      const existing = await readFile(backupPath, 'utf8');
      if (encrypted) {
        const envelope = JSON.parse(existing);
        if (envelope.format === 'LEGION-LEGACY-BACKUP-1' && envelope.sha256 === digest &&
            typeof envelope.ciphertext === 'string' && envelope.ciphertext.length > 0) return backupPath;
      } else if (existing === rawText) {
        return backupPath;
      }
      backupPath = this.#legacyPath + '.legacy-backup-' + digest.slice(0, 12) + (encrypted ? '.enc' : '.json');
      const alternate = await readFile(backupPath, 'utf8').catch(error => {
        if (error.code === 'ENOENT') return null;
        throw error;
      });
      if (alternate) {
        if (encrypted) {
          const envelope = JSON.parse(alternate);
          if (envelope.format === 'LEGION-LEGACY-BACKUP-1' && envelope.sha256 === digest &&
              typeof envelope.ciphertext === 'string' && envelope.ciphertext.length > 0) return backupPath;
        } else if (alternate === rawText) return backupPath;
        throw new Error('Невозможно создать резервную копию старых настроек: целевой файл уже занят.');
      }
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
    }

    if (encrypted) {
      const ciphertext = await this.#encrypt(rawText);
      const envelope = JSON.stringify({
        format: 'LEGION-LEGACY-BACKUP-1',
        sha256: digest,
        ciphertext
      }, null, 2) + '\n';
      await this.#writeAtomic(backupPath, envelope);
    } else {
      await copyFile(this.#legacyPath, backupPath, constants.COPYFILE_EXCL);
    }
    return backupPath;
  }

  async #migrateLegacy() {
    let rawText;
    try {
      rawText = await readFile(this.#legacyPath, 'utf8');
    } catch (error) {
      if (error.code === 'ENOENT') return [];
      throw error;
    }

    if (Buffer.byteLength(rawText, 'utf8') > MAX_SETTINGS_FILE_BYTES) {
      throw new Error('Старый settings.json слишком велик. Исходный файл сохранён без изменений.');
    }
    let legacy;
    try { legacy = JSON.parse(rawText); } catch {
      throw new Error('Старый settings.json повреждён. Он сохранён без изменений; автоматическая миграция остановлена.');
    }
    if (!isRecord(legacy) || Object.keys(legacy).some(key => !['version', 'settings'].includes(key)) ||
        legacy.version !== 1 || !isRecord(legacy.settings) ||
        Object.keys(legacy.settings).some(key => key !== 'proxies') ||
        !Array.isArray(legacy.settings.proxies) || legacy.settings.proxies.length > MAX_PROXIES) {
      throw new Error('Старый settings.json имеет неизвестный формат. Исходный файл сохранён без изменений.');
    }

    const ids = new Set();
    const validated = legacy.settings.proxies.map(raw => {
      const allowedKeys = ['id', 'type', 'host', 'port', 'username', 'password', 'createdAt', 'updatedAt'];
      if (!isRecord(raw) || Object.keys(raw).some(key => !allowedKeys.includes(key)) ||
          typeof raw.id !== 'string' || !raw.id || raw.id.length > 128) {
        throw new Error('В старом settings.json найдена неизвестная или некорректная запись. Миграция остановлена.');
      }
      const fields = normalizeProxyFields({
        type: raw.type,
        host: raw.host,
        port: raw.port,
        username: raw.username ?? '',
        password: raw.password ?? ''
      });
      if (!Number.isFinite(Date.parse(raw.createdAt)) || !Number.isFinite(Date.parse(raw.updatedAt))) {
        throw new Error('В старом settings.json найдены некорректные даты. Миграция остановлена.');
      }
      if (ids.has(raw.id)) throw new Error('В старом settings.json найдены повторяющиеся ID. Миграция остановлена.');
      ids.add(raw.id);
      return {
        id: raw.id, ...fields,
        createdAt: raw.createdAt, updatedAt: raw.updatedAt
      };
    });

    const containsSecrets = validated.some(row => Boolean(row.password));
    const migrated = [];
    for (const row of validated) {
      migrated.push({
        id: row.id, type: row.type, host: row.host, port: row.port,
        username: row.username,
        passwordEncrypted: await this.#encrypt(row.password),
        createdAt: row.createdAt, updatedAt: row.updatedAt
      });
    }

    await this.#backupLegacy(rawText, containsSecrets);
    await this.#writeCurrent(migrated);
    const verified = parseProxyFile(await readFile(this.#filePath, 'utf8'));
    if (verified.proxies.length !== validated.length ||
        verified.proxies.some((row, index) => row.id !== validated[index].id)) {
      throw new Error('Проверка proxy.json после миграции не пройдена. Старый файл оставлен на месте.');
    }

    // Старый открытый файл удаляется только после создания резервной копии и проверки нового файла.
    await rm(this.#legacyPath);
    return verified.proxies;
  }

  async #ensureLoaded() {
    if (this.#loaded) return;
    try {
      const text = await readFile(this.#filePath, 'utf8');
      if (Buffer.byteLength(text, 'utf8') > MAX_SETTINGS_FILE_BYTES) {
        throw new Error('Файл proxy.json превышает допустимый размер и не был перезаписан.');
      }
      this.#records = parseProxyFile(text).proxies;
      this.#loaded = true;
      return;
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
    }
    this.#records = await this.#migrateLegacy();
    this.#loaded = true;
  }

  load() {
    return this.#run(async () => ({ proxies: this.#records.map(toPublicProxy) }));
  }

  save(payload) {
    return this.#run(async () => {
      if (!isRecord(payload) || Object.keys(payload).some(key => key !== 'proxies') ||
          !Array.isArray(payload.proxies) || payload.proxies.length > MAX_PROXIES) {
        throw new Error('Некорректный список прокси.');
      }
      const previous = new Map(this.#records.map(row => [row.id, row]));
      const seen = new Set();
      const next = [];

      for (const input of payload.proxies) {
        if (!isRecord(input)) throw new Error('Некорректная запись прокси.');
        const { id: requestedId, ...fields } = input;
        const normalized = normalizeProxyFields(fields);
        let id;
        let old = null;
        if (requestedId !== undefined) {
          if (typeof requestedId !== 'string' || !previous.has(requestedId)) {
            throw new Error('Неизвестный идентификатор прокси.');
          }
          id = requestedId;
          old = previous.get(id);
        } else {
          id = randomUUID();
        }
        if (seen.has(id)) throw new Error('Список содержит повторяющиеся прокси.');
        seen.add(id);

        let passwordEncrypted = old?.passwordEncrypted ?? null;
        if (normalized.clearPassword) {
          passwordEncrypted = null;
        } else if (normalized.password) {
          passwordEncrypted = await this.#encrypt(normalized.password);
        }
        const now = new Date().toISOString();
        next.push({
          id, type: normalized.type, host: normalized.host, port: normalized.port,
          username: normalized.username, passwordEncrypted,
          createdAt: old?.createdAt || now, updatedAt: now
        });
      }

      const value = await this.#writeCurrent(next);
      const verified = parseProxyFile(JSON.stringify(value));
      this.#records = verified.proxies;
      return { proxies: this.#records.map(toPublicProxy) };
    });
  }
}

module.exports = { ProxySettingsStore };
