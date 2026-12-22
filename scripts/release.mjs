// Выпуск обновления: npm run release -- patch (или minor / major / точная версия X.Y.Z).
// Проверяет сборку, создаёт коммит и тег, загружает установщик в GitHub Releases.
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { api, bumpVersion, readPackage, readToken, repository, root, sha256File, uploadAsset, withVersion } from './github.mjs';
import { commitSource, pushMain, tagRelease } from './git-publish.mjs';

const args = process.argv.slice(2);
const requested = args.find(arg => !arg.startsWith('--'));
const current = readPackage().version;

function notesFor(version) {
  const path = join(root, 'CHANGELOG.md');
  let text = existsSync(path) ? readFileSync(path, 'utf8') : '# История изменений\n';
  let lines = text.split(/\r?\n/);
  let start = lines.findIndex(line => line.startsWith('## ') && line.includes(version));
  const draft = lines.findIndex(line => /^## \[(В разработке|Unreleased)\]/i.test(line));
  if (start < 0 && draft >= 0) {
    // Незавершённые примечания превращаются в раздел выпускаемой версии.
    lines[draft] = `## [${version}] - ${new Date().toISOString().slice(0, 10)}`;
    text = lines.join('\n');
    writeFileSync(path, text);
    start = draft;
  }
  if (start < 0) {
    const date = new Date().toISOString().slice(0, 10);
    const firstLine = text.indexOf('\n');
    text = text.slice(0, firstLine + 1) + `\n## [${version}] - ${date}\n\n- Обновление приложения.\n` + text.slice(firstLine + 1);
    writeFileSync(path, text);
    lines = text.split(/\r?\n/);
    start = lines.findIndex(line => line.startsWith('## ') && line.includes(version));
  }
  const section = [];
  for (let i = start + 1; i < lines.length && !lines[i].startsWith('## '); i++) section.push(lines[i]);
  const notes = section.join('\n').trim();
  if (!notes) throw new Error('Раздел ' + version + ' в CHANGELOG.md пуст.');
  return notes;
}

function command(argsList) {
  const env = { ...process.env };
  delete env.ELECTRON_RUN_AS_NODE;
  // npm задаёт настоящий путь Node в npm_node_execpath; PATH в этой среде может вести на обёртку.
  const node = process.env.npm_node_execpath || process.execPath;
  const result = spawnSync(node, argsList, { cwd: root, env, stdio: 'inherit' });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error('Команда завершилась с кодом ' + result.status + ': node ' + argsList.join(' '));
}

try {
  const version = bumpVersion(current, requested);
  const tag = 'v' + version;
  const { slug } = repository();
  const token = readToken();
  console.log(`Готовим ЛЕГИОН-2 ${version} (${tag}) для ${slug}.`);
  const original = Object.fromEntries(['package.json', 'package-lock.json'].map(name => [name, readFileSync(join(root, name), 'utf8')]));
  let built = false;
  try {
    withVersion(version);
    command(['scripts/build.mjs']);
    command([join(root, 'node_modules', 'electron-builder', 'cli.js'), '--win', 'nsis', '--x64', '--publish', 'never']);
    built = true;
  } catch (error) {
    for (const [name, text] of Object.entries(original)) writeFileSync(join(root, name), text);
    throw error;
  }
  if (!built) throw new Error('Сборка не выполнена.');

  const releaseDirectory = join(root, 'release');
  const installerName = `Legion-2-Setup-${version}.exe`;
  const required = [installerName, installerName + '.blockmap', 'latest.yml'];
  for (const name of required) if (!existsSync(join(releaseDirectory, name))) throw new Error('Сборка не создала release/' + name);
  const metadata = readFileSync(join(releaseDirectory, 'latest.yml'), 'utf8');
  if (!new RegExp('^version:\\s*' + version.replaceAll('.', '\\.') + '\\s*$', 'm').test(metadata) || !metadata.includes(installerName)) throw new Error('latest.yml не соответствует версии ' + version + '.');
  const checksumNames = [...required].sort();
  const checksumPath = join(releaseDirectory, 'SHA256SUMS.txt');
  const checksums = [];
  for (const name of checksumNames) checksums.push(`${await sha256File(join(releaseDirectory, name))}  ${name}`);
  writeFileSync(checksumPath, checksums.join('\n') + '\n');
  console.log('Установщик: ' + installerName + ' (' + readFileSync(join(releaseDirectory, installerName)).length + ' байт)');
  console.log('SHA-256: ' + checksums[0]);

  const notes = notesFor(version);
  await commitSource(`Выпуск ЛЕГИОН-2 ${version}`, token);
  await pushMain(token);
  await tagRelease(version, `ЛЕГИОН-2 ${version}`, token);

  let existing = null;
  try { existing = await api(`/repos/${slug}/releases/tags/${tag}`, { token }); } catch (error) { if (!String(error.message).includes('HTTP 404')) throw error; }
  if (existing && !existing.draft) throw new Error(`Релиз ${tag} уже опубликован.`);
  if (existing?.draft) await api(`/repos/${slug}/releases/${existing.id}`, { method: 'DELETE', token });
  const body = `${notes}\n\n### Установка\nЗапустите ${installerName}. Приложение установится для текущего пользователя. Установленная версия проверяет этот репозиторий при запуске, скачивает обновление в фоне и устанавливает его после выхода.\n\n### Проверка файлов\nSHA-256 находятся в SHA256SUMS.txt. Установщик пока не имеет цифровой подписи Microsoft — при первом запуске Windows может показать предупреждение.\n\nИсходники: https://github.com/${slug}/tree/${tag}`;
  const release = await api(`/repos/${slug}/releases`, { method: 'POST', token, body: { tag_name: tag, target_commitish: 'main', name: `ЛЕГИОН-2 ${version}`, body, draft: true, prerelease: false } });
  try {
    for (const path of [...required, 'SHA256SUMS.txt'].map(name => join(releaseDirectory, name))) {
      const uploaded = await uploadAsset(release, path, token);
      if (uploaded.state !== 'uploaded') throw new Error('Файл не загружен полностью: ' + uploaded.name);
      console.log('Загружено: ' + uploaded.name + ' (' + uploaded.size + ' байт)');
    }
    const published = await api(`/repos/${slug}/releases/${release.id}`, { method: 'PATCH', token, body: { draft: false, make_latest: 'true' } });
    const latest = await api(`/repos/${slug}/releases/latest`, { token: '' });
    if (latest.tag_name !== tag || published.draft) throw new Error('Публикация не подтверждена GitHub.');
    console.log('Опубликовано: ' + published.html_url);
  } catch (error) {
    try { await api(`/repos/${slug}/releases/${release.id}`, { method: 'DELETE', token }); } catch {}
    throw error;
  }
} catch (error) {
  console.error('Выпуск не завершён: ' + error.message);
  process.exitCode = 1;
}
