'use strict';

const { domainToASCII } = require('node:url');
const { isIP } = require('node:net');

const PROXY_TYPES = Object.freeze(['http', 'https', 'socks4', 'socks5']);
const PROXY_SCHEMA_VERSION = 1;
const MAX_PROXIES = 1000;
const MAX_SECRET_LENGTH = 4096;
const MAX_SETTINGS_FILE_BYTES = 8 * 1024 * 1024;
const INPUT_KEYS = new Set(['id', 'type', 'host', 'port', 'username', 'password', 'clearPassword', 'createdAt', 'updatedAt', 'hasPassword']);
const STORED_KEYS = new Set(['id', 'type', 'host', 'port', 'username', 'passwordEncrypted', 'createdAt', 'updatedAt']);
const isRecord = value => value !== null && typeof value === 'object' && !Array.isArray(value);

function normalizeProxyFields(input) {
  if (!isRecord(input)) throw new Error('Некорректные данные прокси.');
  if (Object.keys(input).some(key => !INPUT_KEYS.has(key))) throw new Error('В данных прокси обнаружено неизвестное поле.');
  const type = typeof input.type === 'string' ? input.type.toLowerCase() : '';
  if (!PROXY_TYPES.includes(type)) throw new Error('Выберите тип прокси: HTTP, HTTPS, SOCKS4 или SOCKS5.');

  let host = typeof input.host === 'string' ? input.host.trim() : '';
  if (host.startsWith('[') && host.endsWith(']')) host = host.slice(1, -1);
  if (!host) throw new Error('Укажите хост прокси.');
  if (!isIP(host) && host.toLowerCase() !== 'localhost') {
    host = domainToASCII(host.replace(/\.$/, ''));
    if (!host || host.split('.').some(label => !/^[a-z0-9_](?:[a-z0-9_-]{0,61}[a-z0-9_])?$/i.test(label))) {
      throw new Error('Некорректный хост прокси.');
    }
    host = host.toLowerCase();
  } else {
    host = host.toLowerCase();
  }

  const port = typeof input.port === 'number'
    ? input.port
    : typeof input.port === 'string' && input.port.trim() ? Number(input.port.trim()) : NaN;
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('Порт должен быть целым числом от 1 до 65535.');

  const username = input.username ?? '';
  const password = input.password ?? '';
  if (typeof username !== 'string' || typeof password !== 'string') {
    throw new Error('Логин и пароль должны быть строками.');
  }
  if (username.length > 1024 || password.length > MAX_SECRET_LENGTH) {
    throw new Error('Логин или пароль превышает допустимую длину.');
  }
  if (input.hasPassword !== undefined && typeof input.hasPassword !== 'boolean') {
    throw new Error('Некорректный признак сохранённого пароля.');
  }
  if (input.clearPassword !== undefined && typeof input.clearPassword !== 'boolean') {
    throw new Error('Некорректный флаг удаления пароля.');
  }
  return { type, host, port, username, password, clearPassword: input.clearPassword === true };
}

function validateStoredRecord(raw) {
  if (!isRecord(raw) || Object.keys(raw).some(key => !STORED_KEYS.has(key)) ||
      typeof raw.id !== 'string' || !raw.id || raw.id.length > 128) {
    throw new Error('Некорректный идентификатор или структура прокси.');
  }
  const fields = normalizeProxyFields({
    type: raw.type, host: raw.host, port: raw.port, username: raw.username ?? ''
  });
  if (typeof raw.password !== 'undefined') throw new Error('В новом файле обнаружен незашифрованный пароль.');
  if (raw.passwordEncrypted !== null &&
      (typeof raw.passwordEncrypted !== 'string' || !raw.passwordEncrypted ||
       Buffer.from(raw.passwordEncrypted, 'base64').toString('base64') !== raw.passwordEncrypted)) {
    throw new Error('Некорректное зашифрованное поле пароля.');
  }
  if (!Number.isFinite(Date.parse(raw.createdAt)) || !Number.isFinite(Date.parse(raw.updatedAt))) {
    throw new Error('Некорректная дата записи прокси.');
  }
  return {
    id: raw.id, type: fields.type, host: fields.host, port: fields.port,
    username: fields.username, passwordEncrypted: raw.passwordEncrypted,
    createdAt: raw.createdAt, updatedAt: raw.updatedAt
  };
}

function parseProxyFile(text) {
  let json;
  try { json = JSON.parse(text); } catch { throw new Error('Файл proxy.json повреждён. Он не был перезаписан.'); }
  if (!isRecord(json) || Object.keys(json).some(key => !['schemaVersion', 'settings'].includes(key)) ||
      json.schemaVersion !== PROXY_SCHEMA_VERSION || !isRecord(json.settings) ||
      Object.keys(json.settings).some(key => key !== 'proxies') ||
      !Array.isArray(json.settings.proxies) || json.settings.proxies.length > MAX_PROXIES) {
    throw new Error('Файл proxy.json имеет неизвестную или некорректную версию формата.');
  }
  const ids = new Set();
  const proxies = json.settings.proxies.map(item => {
    const row = validateStoredRecord(item);
    if (ids.has(row.id)) throw new Error('В proxy.json найдены повторяющиеся идентификаторы.');
    ids.add(row.id);
    return row;
  });
  return { schemaVersion: PROXY_SCHEMA_VERSION, proxies };
}

function toPublicProxy(row) {
  return {
    id: row.id, type: row.type, host: row.host, port: row.port,
    username: row.username, hasPassword: Boolean(row.passwordEncrypted),
    createdAt: row.createdAt, updatedAt: row.updatedAt
  };
}

module.exports = {
  PROXY_TYPES,
  PROXY_SCHEMA_VERSION,
  MAX_PROXIES,
  MAX_SETTINGS_FILE_BYTES,
  isRecord,
  normalizeProxyFields,
  parseProxyFile,
  toPublicProxy
};
