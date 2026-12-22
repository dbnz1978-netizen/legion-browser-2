import { createHash } from 'node:crypto';
import { createReadStream, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const root = fileURLToPath(new URL('../', import.meta.url));
export const API = 'https://api.github.com';
const tokenFile = 'ТОКЕН ПОДКЛЮЧЕНИЯ К github.com.txt';
const redact = text => String(text).replace(/github_pat_[A-Za-z0-9_]+|gh[pousr]_[A-Za-z0-9]+/g, '<токен скрыт>');

export function readPackage() {
  return JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
}

export function repository() {
  const config = readPackage().build?.publish?.find(item => item.provider === 'github');
  if (!config?.owner || !config?.repo) throw new Error('В package.json → build.publish не задан GitHub-репозиторий.');
  return { owner: config.owner, repo: config.repo, slug: `${config.owner}/${config.repo}`, url: `https://github.com/${config.owner}/${config.repo}` };
}

export function readToken({ optional = false } = {}) {
  let token = process.env.GH_TOKEN || process.env.GITHUB_TOKEN;
  if (!token) {
    const path = join(root, tokenFile);
    if (!existsSync(path)) {
      if (optional) return '';
      throw new Error('Не задан GH_TOKEN и не найден локальный файл с токеном GitHub.');
    }
    token = readFileSync(path, 'utf8').replace(/^\uFEFF/, '').trim();
  }
  if (!/^(github_pat_|ghp_)[A-Za-z0-9_]+$/.test(token)) throw new Error('Файл токена не содержит GitHub PAT корректного формата.');
  return token;
}

export async function api(route, { method = 'GET', body, token = readToken(), headers = {} } = {}) {
  const url = route.startsWith('https://') ? route : API + route;
  const payload = body === undefined ? undefined : typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body);
  const requestHeaders = { Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28', 'User-Agent': 'legion-2-release', ...headers };
  if (token) requestHeaders.Authorization = `Bearer ${token}`;
  if (payload !== undefined && !requestHeaders['Content-Type']) requestHeaders['Content-Type'] = typeof body === 'string' ? 'text/plain; charset=utf-8' : 'application/json';
  let response;
  try {
    response = await fetch(url, { method, body: payload, headers: requestHeaders });
  } catch (error) {
    throw new Error(redact(`GitHub недоступен (${method} ${new URL(url).pathname}): ${error.message}`));
  }
  const text = await response.text();
  if (!response.ok) {
    let detail = text;
    try { detail = JSON.parse(text).message || text; } catch {}
    throw new Error(redact(`GitHub API ${method} ${new URL(url).pathname}: HTTP ${response.status}: ${detail.slice(0, 300)}`));
  }
  if (!text) return null;
  try { return JSON.parse(text); } catch { return text; }
}

export async function uploadAsset(release, path, token) {
  const data = readFileSync(path);
  const route = `https://uploads.github.com/repos/${repository().slug}/releases/${release.id}/assets?name=${encodeURIComponent(basename(path))}`;
  const response = await fetch(route, { method: 'POST', headers: { Accept: 'application/vnd.github+json', Authorization: `Bearer ${token}`, 'X-GitHub-Api-Version': '2022-11-28', 'User-Agent': 'legion-2-release', 'Content-Type': 'application/octet-stream', 'Content-Length': String(data.length) }, body: data });
  const text = await response.text();
  if (!response.ok) throw new Error(redact(`Загрузка ${basename(path)}: HTTP ${response.status}: ${text.slice(0, 300)}`));
  return JSON.parse(text);
}

export async function sha256File(path) {
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(path)) hash.update(chunk);
  return hash.digest('hex');
}

export function bumpVersion(current, target) {
  if (!/^\d+\.\d+\.\d+$/.test(current)) throw new Error(`В package.json неверная версия: ${current}`);
  if (!target) throw new Error('Укажите версию: patch, minor, major или X.Y.Z. Например: npm run release -- patch');
  if (['patch', 'minor', 'major'].includes(target)) {
    const [major, minor, patch] = current.split('.').map(Number);
    if (target === 'major') return `${major + 1}.0.0`;
    if (target === 'minor') return `${major}.${minor + 1}.0`;
    return `${major}.${minor}.${patch + 1}`;
  }
  if (!/^\d+\.\d+\.\d+$/.test(target)) throw new Error('Версия задаётся как patch, minor, major или X.Y.Z.');
  const value = version => version.split('.').map(Number).reduce((sum, part) => sum * 1000 + part, 0);
  if (value(target) < value(current)) throw new Error(`Нельзя понизить версию с ${current} до ${target}.`);
  return target;
}

export function withVersion(version) {
  for (const name of ['package.json', 'package-lock.json']) {
    const path = join(root, name);
    if (!existsSync(path)) continue;
    const data = JSON.parse(readFileSync(path, 'utf8'));
    data.version = version;
    if (name === 'package-lock.json' && data.packages?.['']) data.packages[''].version = version;
    const text = JSON.stringify(data, null, 2) + '\n';
    if (readFileSync(path, 'utf8') !== text) writeFileSync(path, text);
  }
}
