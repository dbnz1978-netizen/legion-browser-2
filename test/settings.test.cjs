'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { mkdtempSync, readFileSync, writeFileSync, existsSync, readdirSync, rmSync } = require('node:fs');
const { join } = require('node:path');
const { tmpdir } = require('node:os');
const { ProxyStore, normalizeProxyFields, PROXY_TYPES } = require('../src/settings/proxies.cjs');

const scratch = () => mkdtempSync(join(tmpdir(), 'legion2-proxy-test-'));
const raw = p => JSON.parse(readFileSync(p, 'utf8'));

test('старый формат: 4 типа и пять параметров, пустые логин/пароль допустимы', () => {
  assert.deepEqual(PROXY_TYPES, ['http', 'https', 'socks4', 'socks5']);
  assert.deepEqual(normalizeProxyFields({ type:'HTTPS', host:' [2001:db8::1] ', port:'443', username:'', password:'' }), {type:'https',host:'2001:db8::1',port:443,username:'',password:''});
  assert.equal(normalizeProxyFields({type:'HTTP',host:'Proxy.Example.COM.',port:21,username:'логин',password:'a: b@ #%\\'}).password, 'a: b@ #%\\');
  for (const bad of [{type:'ftp',host:'localhost',port:80},{type:'http',host:'',port:80},{type:'http',host:'localhost',port:0},{type:'http',host:'localhost',port:65536},{type:'http',host:'localhost',port:80.1},{type:'http',host:'localhost:80',port:80},{type:'http',host:'localhost',port:80,password:123}]) assert.throws(()=>normalizeProxyFields(bad));
});

test('запись, правка, удаление; запись в свой JSON и чтение после нового процесса', async () => {
  const dir=scratch(), file=join(dir,'settings.json');
  const store=new ProxyStore(file);
  assert.deepEqual(await store.list(),[]);
  assert.equal(existsSync(file),false,'пустой список не создаёт файл без действий');
  const first=await store.create({type:'socks5',host:'proxy.example.com',port:1080,username:'demo',password:'пароль : @ # 一\\'});
  await store.create({type:'http',host:'127.0.0.1',port:8080,username:'',password:''});
  assert.deepEqual(raw(file),{version:1,settings:{proxies:[first,...await store.list().then(l=>l.slice(1))]}});
  assert.equal(raw(file).settings.proxies[0].password,'пароль : @ # 一\\');
  assert.ok(first.id && first.createdAt && first.updatedAt);
  const nextDay=await store.update(first.id,{...first,host:'h2.example.com',port:'1081',password:'новый'});
  assert.equal(nextDay.type,'socks5'); assert.equal(nextDay.port,1081); assert.equal(nextDay.password,'новый'); assert.equal(nextDay.createdAt,first.createdAt); assert.equal(nextDay.id,first.id);
  assert.equal(raw(file).settings.proxies[0].password,'новый');
  const reopened=new ProxyStore(file);
  const second=(await store.list())[1];
  assert.deepEqual(await reopened.list(),[nextDay,second]);
  const third=await reopened.create({type:'https',host:'127.0.0.1',port:8443});
  assert.deepEqual(await reopened.list(),[nextDay,second,third]);
  assert.equal(raw(file).settings.proxies[0].password,'новый','добавление следующей записи не затирает предыдущую');
  await reopened.remove(first.id); assert.equal((await store.list()).length,2);
  assert.deepEqual(raw(file).settings.proxies,[second,third]);
  assert.deepEqual((await reopened.list()).map(x=>x.id),[second.id,third.id]);
  assert.deepEqual(readdirSync(dir),['settings.json']);
});

test('одновременные сохранения не теряют записи и не оставляют временных файлов', async () => {
  const dir=scratch(), file=join(dir,'settings.json'); const store=new ProxyStore(file);
  await Promise.all(Array.from({length:18},(_,i)=>store.create({type:'http',host:'127.0.0.1',port:8000+i})));
  assert.equal((await store.list()).length,18); assert.equal(raw(file).settings.proxies.length,18);
  assert.deepEqual(readdirSync(dir),['settings.json']);
});

test('битый файл не перезаписывается; отсутствующая запись отвергается', async () => {
  const dir=scratch(), file=join(dir,'settings.json'); writeFileSync(file,'{broken');
  const store=new ProxyStore(file); await assert.rejects(store.list(),/JSON повреждён/); await assert.rejects(store.create({type:'http',host:'localhost',port:8000}),/JSON повреждён/);
  assert.equal(readFileSync(file,'utf8'),'{broken');
  writeFileSync(file,JSON.stringify({version:1,settings:{proxies:[{id:'bad',host:'oops'}]}}));
  const invalid=new ProxyStore(file); await assert.rejects(invalid.list(),/Некорректная запись/); assert.equal(raw(file).settings.proxies[0].id,'bad');
  const empty=join(dir,'new.json'); const missing=new ProxyStore(empty); await assert.rejects(missing.update('unknown',{type:'http',host:'localhost',port:80}),/не найден/); assert.equal(existsSync(empty),false);
});

test('целевой путь — каталог: чтение отвергается без удаления каталога', async () => {
  const dir=scratch(), blocker=join(dir,'directory-target'); require('node:fs').mkdirSync(blocker);
  const failed=new ProxyStore(blocker);
  await assert.rejects(failed.list(),/Не удалось прочитать/);
  assert.ok(existsSync(blocker));
  rmSync(dir,{recursive:true,force:true});
});
