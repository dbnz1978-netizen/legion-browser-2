// Загрузка последнего опубликованного установщика: npm run update:download
// Файл сохраняется в updates/ (не коммитится) и сверяется по SHA-256.
import { createWriteStream, existsSync, mkdirSync, renameSync, rmSync, statSync } from 'node:fs';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { basename, join, resolve } from 'node:path';
import { api, readToken, repository, root, sha256File } from './github.mjs';

const args = process.argv.slice(2);
const outputIndex = args.indexOf('--output');
const output = outputIndex >= 0 ? resolve(args[outputIndex + 1]) : join(root, 'updates');

async function download(asset, destination, token) {
  const response = await fetch(asset.url, { headers: { Accept: 'application/octet-stream', 'User-Agent': 'legion-2-update-download', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, redirect: 'follow' });
  if (!response.ok || !response.body) throw new Error(`Не удалось скачать ${asset.name}: HTTP ${response.status}.`);
  const temp = destination + '.part';
  try {
    await pipeline(Readable.fromWeb(response.body), createWriteStream(temp));
    if (Number(response.headers.get('content-length')) > 0 && statSync(temp).size !== asset.size) throw new Error('Размер загруженного файла не совпал.');
    renameSync(temp, destination);
  } catch (error) {
    if (existsSync(temp)) rmSync(temp, { force: true });
    throw error;
  }
}

try {
  const token = readToken({ optional: true });
  const { slug } = repository();
  const release = await api(`/repos/${slug}/releases/latest`, { token });
  if (!release || release.draft || release.prerelease) throw new Error('Опубликованный стабильный релиз не найден.');
  const checksumAsset = release.assets.find(asset => asset.name === 'SHA256SUMS.txt');
  const installer = release.assets.find(asset => asset.name.endsWith('.exe') && asset.name.startsWith('Legion-2-Setup-'));
  if (!checksumAsset || !installer) throw new Error('В последнем релизе нет установщика или SHA256SUMS.txt.');
  console.log(`Последний релиз: ${release.tag_name}, ${installer.name}, ${installer.size} байт.`);
  mkdirSync(output, { recursive: true });
  const checksumResponse = await fetch(checksumAsset.url, { headers: { Accept: 'application/octet-stream', 'User-Agent': 'legion-2-update-download', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, redirect: 'follow' });
  if (!checksumResponse.ok) throw new Error('Не удалось скачать SHA256SUMS.txt: HTTP ' + checksumResponse.status + '.');
  const sums = await checksumResponse.text();
  const line = sums.split(/\r?\n/).find(item => item.endsWith('  ' + installer.name));
  const expected = line?.split(/\s+/)[0];
  if (!/^[a-f0-9]{64}$/.test(expected || '')) throw new Error('В SHA256SUMS.txt нет контрольной суммы установщика.');
  const destination = join(output, basename(installer.name));
  if (existsSync(destination) && await sha256File(destination) === expected) {
    console.log('Уже скачано и проверено: ' + destination);
  } else {
    console.log('Скачивание в ' + destination + ' ...');
    await download(installer, destination, token);
    const actual = await sha256File(destination);
    if (actual !== expected) { rmSync(destination, { force: true }); throw new Error('SHA-256 не совпал — файл удалён.'); }
    console.log('SHA-256 подтверждён: ' + actual);
    console.log('Готово: ' + destination);
  }
} catch (error) {
  console.error('Загрузка не выполнена: ' + error.message);
  process.exitCode = 1;
}
