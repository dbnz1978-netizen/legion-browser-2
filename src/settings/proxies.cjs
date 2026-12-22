'use strict';

// Формат и проверка полей взяты из Legion ProxiesStore / proxy-format.
// Записи здесь только хранятся; сеть, прокси и пароли не применяются.
const { randomUUID } = require('node:crypto');
const { mkdir, readFile, rename, rm, writeFile } = require('node:fs/promises');
const { isIP } = require('node:net');
const { dirname } = require('node:path');
const { domainToASCII } = require('node:url');

const TYPES = Object.freeze(['http', 'https', 'socks4', 'socks5']);
const LIMIT = 1000;
const isRecord = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const clone = row => ({ ...row });

function hostname(value) {
  let host = typeof value === 'string' ? value.trim() : '';
  if (host.startsWith('[') && host.endsWith(']')) host = host.slice(1, -1);
  if (!host) throw new Error('Укажите хост прокси.');
  if (isIP(host)) return host;
  if (host.toLowerCase() === 'localhost') return 'localhost';
  const ascii = domainToASCII(host.replace(/\.$/, ''));
  if (!ascii) throw new Error('Некорректный хост прокси.');
  if (ascii.split('.').some(label => !/^[a-z0-9_](?:[a-z0-9_-]{0,61}[a-z0-9_])?$/i.test(label))) {
    throw new Error('Некорректный хост прокси.');
  }
  return ascii.toLowerCase();
}

function fields(input) {
  if (!isRecord(input)) throw new Error('Некорректные данные прокси.');
  const type = typeof input.type === 'string' ? input.type.toLowerCase() : '';
  if (!TYPES.includes(type)) throw new Error('Выберите тип прокси: HTTP, HTTPS, SOCKS4 или SOCKS5.');
  const host = hostname(input.host);
  const port = typeof input.port === 'number' ? input.port : typeof input.port === 'string' && input.port.trim() ? Number(input.port.trim()) : NaN;
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('Порт должен быть целым числом от 1 до 65535.');
  for (const key of ['username', 'password']) {
    if (input[key] !== undefined && typeof input[key] !== 'string') throw new Error('Логин и пароль должны быть строками.');
  }
  return { type, host, port, username: input.username ?? '', password: input.password ?? '' };
}

function record(raw) {
  if (!isRecord(raw) || typeof raw.id !== 'string' || !raw.id || raw.id.length > 128) return null;
  try {
    const row = fields(raw);
    if (!Number.isFinite(Date.parse(raw.createdAt)) || !Number.isFinite(Date.parse(raw.updatedAt))) return null;
    return { id: raw.id, ...row, createdAt: raw.createdAt, updatedAt: raw.updatedAt };
  } catch { return null; }
}

class ProxyStore {
  #rows = [];
  #loaded = false;
  #transactions = Promise.resolve();

  constructor(path) { this.path = path; }

  #run(action) {
    const task = this.#transactions.then(async () => {
      await this.#ensureLoaded();
      return action();
    });
    this.#transactions = task.then(() => undefined, () => undefined);
    return task;
  }

  async #ensureLoaded() {
    if (this.#loaded) return;
    try {
      const json = JSON.parse(await readFile(this.path, 'utf8'));
      if (!isRecord(json) || json.version !== 1 || !isRecord(json.settings) || !Array.isArray(json.settings.proxies) || json.settings.proxies.length > LIMIT) {
        throw new Error('Неверная структура JSON.');
      }
      const rows = [];
      const ids = new Set();
      for (const item of json.settings.proxies) {
        const value = record(item);
        if (!value) throw new Error('Некорректная запись прокси.');
        if (ids.has(value.id)) throw new Error('Повторяющийся идентификатор прокси.');
        ids.add(value.id);
        rows.push(value);
      }
      this.#rows = rows;
      this.#loaded = true;
    } catch (error) {
      if (error.code === 'ENOENT') { this.#loaded = true; return; }
      this.loadError = 'Не удалось прочитать ' + this.path + '. ' + (error instanceof SyntaxError ? 'Файл JSON повреждён.' : error.message) + ' Исправьте или переименуйте файл до внесения изменений.';
      throw new Error(this.loadError);
    }
  }

  async #write(rows) {
    const temporary = `${this.path}.${process.pid}.${randomUUID()}.tmp`;
    try {
      await mkdir(dirname(this.path), { recursive: true });
      await writeFile(temporary, JSON.stringify({ version: 1, settings: { proxies: rows } }, null, 2) + '\n', { encoding: 'utf8', flag: 'wx' });
      await rename(temporary, this.path);
    } finally {
      await rm(temporary, { force: true }).catch(() => {});
    }
  }

  async #commit(changed) {
    const previous = this.#rows;
    try {
      await this.#write(changed);
      this.#rows = changed;
    } catch (error) {
      throw new Error('Не удалось сохранить параметры в ' + this.path + ': ' + error.message);
    }
  }

  #find(id) {
    if (typeof id !== 'string' || !id) throw new Error('Не указан прокси.');
    const index = this.#rows.findIndex(item => item.id === id);
    if (index < 0) throw new Error('Прокси не найден.');
    return index;
  }

  list() { return this.#run(async () => this.#rows.map(clone)); }

  create(input) {
    return this.#run(async () => {
      if (this.#rows.length >= LIMIT) throw new Error('Достигнут предел: ' + LIMIT + ' записей.');
      const value = fields(input);
      const now = new Date().toISOString();
      const row = { id: randomUUID(), ...value, createdAt: now, updatedAt: now };
      await this.#commit([...this.#rows, row]);
      return clone(row);
    });
  }

  update(id, input) {
    return this.#run(async () => {
      const index = this.#find(id);
      const old = this.#rows[index];
      const value = fields(input);
      if (value.type === old.type && value.host === old.host && value.port === old.port && value.username === old.username && value.password === old.password) return clone(old);
      const row = { ...old, ...value, updatedAt: new Date().toISOString() };
      const rows = this.#rows.map(clone);
      rows[index] = row;
      await this.#commit(rows);
      return clone(row);
    });
  }

  remove(id) {
    return this.#run(async () => {
      const index = this.#find(id);
      await this.#commit(this.#rows.filter((_row, i) => i !== index).map(clone));
      return { id };
    });
  }

  location() { return this.#run(async () => this.path); }
}

module.exports = { ProxyStore, normalizeProxyFields: fields, PROXY_TYPES: TYPES };
