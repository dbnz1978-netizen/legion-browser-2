import fs from 'node:fs';
import { join } from 'node:path';
import git from 'isomorphic-git';
import http from 'isomorphic-git/http/node';
import { api, readToken, repository, root } from './github.mjs';

const remoteName = 'origin';

async function author(token) {
  const user = await api('/user', { token });
  return { name: user.name || user.login, email: `${user.id}+${user.login}@users.noreply.github.com` };
}

async function ensureRepository(identity) {
  fs.mkdirSync(join(root, '.git'), { recursive: true });
  if (!fs.existsSync(join(root, '.git', 'HEAD'))) {
    await git.init({ fs, dir: root, defaultBranch: 'main' });
  }
  await git.setConfig({ fs, dir: root, path: 'user.name', value: identity.name });
  await git.setConfig({ fs, dir: root, path: 'user.email', value: identity.email });
  const remote = repository().url + '.git';
  const existing = (await git.listRemotes({ fs, dir: root })).find(item => item.remote === remoteName);
  if (!existing) await git.addRemote({ fs, dir: root, remote: remoteName, url: remote });
  else if (existing.url !== remote) await git.setConfig({ fs, dir: root, path: `remote.${remoteName}.url`, value: remote });
}

export async function commitSource(message, token = readToken()) {
  const identity = await author(token);
  await ensureRepository(identity);
  const matrix = await git.statusMatrix({ fs, dir: root });
  for (const [filepath, head, workdir, stage] of matrix) {
    if (workdir === 0 && head !== 0 && stage !== 0) await git.remove({ fs, dir: root, filepath });
    else if (workdir !== 0 && (workdir !== stage || head === 0)) await git.add({ fs, dir: root, filepath });
  }
  // [HEAD, рабочая копия, индекс]: после git.add изменённые файлы уже совпадают с индексом,
  // но ещё отличаются от HEAD. Для первого коммита HEAD отсутствует (0).
  const changed = (await git.statusMatrix({ fs, dir: root, refresh: true })).some(([head, , , stage]) => head !== stage);
  if (changed) {
    await git.commit({ fs, dir: root, message, author: identity, committer: identity });
    console.log('Коммит создан: ' + message);
  } else {
    console.log('Новых изменений для коммита нет.');
  }
  return git.resolveRef({ fs, dir: root, ref: 'HEAD' });
}

export async function pushMain(token = readToken()) {
  const result = await git.push({ fs, http, dir: root, remote: remoteName, ref: 'main', onAuth: () => ({ username: 'x-access-token', password: token }), onAuthFailure: () => { throw new Error('GitHub отклонил токен при отправке исходников.'); } });
  if (!result.ok) throw new Error('GitHub отклонил отправку main' + (result.error ? ': ' + result.error : '') + '. Возможно, в удалённой ветке есть новые коммиты — сначала получите их.');
  console.log('Исходники отправлены: ' + repository().url + '/tree/main');
}

export async function tagRelease(version, message, token = readToken()) {
  const ref = 'v' + version;
  const head = await git.resolveRef({ fs, dir: root, ref: 'HEAD' });
  let existing = null;
  try { existing = await git.resolveRef({ fs, dir: root, ref: 'refs/tags/' + ref }); } catch {}
  if (existing && existing !== head) throw new Error('Тег ' + ref + ' уже указывает на другой коммит.');
  if (!existing) await git.annotatedTag({ fs, dir: root, ref, message, object: head, tagger: await author(token) });
  const result = await git.push({ fs, http, dir: root, remote: remoteName, ref, onAuth: () => ({ username: 'x-access-token', password: token }), onAuthFailure: () => { throw new Error('GitHub отклонил токен при отправке тега.'); } });
  if (!result.ok) throw new Error('GitHub отклонил отправку тега ' + ref + (result.error ? ': ' + result.error : '') + '.');
  console.log('Тег отправлен: ' + ref);
}
