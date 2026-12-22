// Загрузка последнего опубликованного установщика: npm run update:download
// Файл сохраняется в updates/ (не коммитится) и сверяется по SHA-256.
// GitHub Release Assets отдаёт один поток медленно, поэтому файл качается диапазонами
// в несколько соединений с переходом на следующий диапазон после обрыва.
import { createHash } from 'node:crypto';
import { createReadStream, existsSync, mkdirSync, renameSync, rmSync } from 'node:fs';
import { open } from 'node:fs/promises';
import { basename, join, resolve } from 'node:path';
import { api, readToken, repository, root } from './github.mjs';

const args = process.argv.slice(2);
const outputIndex = args.indexOf('--output');
const output = outputIndex >= 0 ? resolve(args[outputIndex + 1]) : join(root, 'updates');
const sleep = ms => new Promise(r => setTimeout(r, ms));
const CHUNK = 512 * 1024;
const CONCURRENCY = Math.min(32, Math.max(1, Number(process.env.LEGION2_DOWNLOAD_CONCURRENCY) || 24));

async function checkSum(path) {
  const hash = createHash('sha256');
  for await (const bytes of createReadStream(path)) hash.update(bytes);
  return hash.digest('hex');
}

async function downloadRanges(asset, destination, token) {
  const temporary = destination + '.part';
  const file = await open(temporary, 'w+');
  let written = 0;
  let failure = null;
  let nextProgress = Math.floor(asset.size * 0.1);
  const controllers = new Set();
  const count = Math.ceil(asset.size / CHUNK);
  let nextChunk = 0;

  async function worker() {
    while (!failure) {
      const index = nextChunk++;
      if (index >= count) return;
      const start = index * CHUNK;
      const end = Math.min(asset.size, start + CHUNK) - 1;
      let position = start;
      let attempts = 0;
      while (position <= end && !failure) {
        const controller = new AbortController();
        controllers.add(controller);
        let timeout;
        const rearm = () => { clearTimeout(timeout); timeout = setTimeout(() => controller.abort(), 25000); };
        rearm();
        try {
          const response = await fetch(asset.url, { headers: { Accept: 'application/octet-stream', 'User-Agent': 'legion-2-update-download', 'Range': `bytes=${position}-${end}`, 'Accept-Encoding': 'identity', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, redirect: 'follow', signal: controller.signal });
          if (response.status !== 206) { await response.body?.cancel().catch(() => {}); throw new Error('HTTP ' + response.status + ' вместо диапазона'); }
          const range = /^bytes (\d+)-(\d+)\/(\d+)$/.exec(response.headers.get('content-range') || '');
          if (!range || Number(range[1]) !== position || Number(range[2]) > end || Number(range[3]) !== asset.size) { await response.body?.cancel().catch(() => {}); throw new Error('сервер вернул неверный диапазон'); }
          const reader = response.body.getReader();
          while (position <= end) {
            const { done, value } = await reader.read();
            if (done) break;
            if (position + value.length > end + 1) { await reader.cancel().catch(() => {}); throw new Error('получено больше запрошенного диапазона'); }
            await file.write(value, 0, value.length, position);
            position += value.length;
            written += value.length;
            rearm();
            if (written >= nextProgress) { console.log('Загружено ' + Math.round(written / asset.size * 100) + '%'); nextProgress = Math.min(asset.size, nextProgress + Math.floor(asset.size * 0.1)); }
          }
          clearTimeout(timeout);
          controllers.delete(controller);
          if (position !== end + 1) throw new Error('соединение закрылось до конца диапазона');
        } catch (error) {
          clearTimeout(timeout);
          controllers.delete(controller);
          attempts++;
          if (failure || controller.signal.aborted && attempts > 12 || attempts > 8) { failure ||= (controller.signal.aborted ? new Error('соединение зависло') : error); break; }
          await sleep(Math.min(4000, 400 * attempts));
        }
      }
    }
  }

  try {
    await Promise.allSettled(Array.from({ length: Math.min(CONCURRENCY, count) }, () => worker()));
    if (failure) throw failure;
    if (written !== asset.size) throw new Error('получено ' + written + ' из ' + asset.size + ' байт');
    await file.sync();
    await file.close();
    renameSync(temporary, destination);
  } catch (error) {
    await file.close().catch(() => {});
    if (existsSync(temporary)) rmSync(temporary, { force: true });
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
  if (existsSync(destination) && await checkSum(destination) === expected) {
    console.log('Уже скачано и проверено: ' + destination);
  } else {
    console.log('Скачивание в ' + destination + ' (' + CONCURRENCY + ' соединений) ...');
    await downloadRanges(installer, destination, token);
    const actual = await checkSum(destination);
    if (actual !== expected) { rmSync(destination, { force: true }); throw new Error('SHA-256 не совпал — файл удалён.'); }
    console.log('SHA-256 подтверждён: ' + actual);
    console.log('Готово: ' + destination);
  }
} catch (error) {
  console.error('Загрузка не выполнена: ' + error.message);
  process.exitCode = 1;
}
