'use strict';

// Настоящая интеграционная приёмка внутренней страницы. Профиль в temp, никаких данных пользователя.
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {app,BrowserWindow}=require('electron');
const root=path.join(__dirname,'..');
const logFile=path.join(os.tmpdir(),'legion2-integration-result.txt');
fs.writeFileSync(path.join(os.tmpdir(),'legion2-integration-latest.txt'),logFile);
fs.writeFileSync(logFile,'START\n');
const finish=s=>{fs.appendFileSync(logFile,s+'\n');};
const pause=ms=>new Promise(r=>setTimeout(r,ms));
let current=null;
function check(value,message){if(!value)throw Error(message);}
function same(actual,expected,message){if(JSON.stringify(actual)!==JSON.stringify(expected))throw Error(message+' ожидалось '+JSON.stringify(expected)+' получено '+JSON.stringify(actual));}
async function waitFor(fn,note,seconds=8){for(let n=0;n<seconds*10;n++){const result=await fn();if(result)return result;await pause(100);}throw Error(note);}
process.on('uncaughtException',e=>finish('UNCAUGHT '+e.stack));
process.on('unhandledRejection',e=>finish('REJECT '+(e?.stack||e)));
async function scenario(){
  finish('SCENARIO_START');
  const profile=path.join(os.tmpdir(),'legion2-integration-profile-'+process.pid);
  const file=path.join(profile,'settings.json');
  fs.mkdirSync(profile,{recursive:true});
  process.env.LEGION2_TEST_PROFILE=profile;
  app.setPath('userData',profile);
  let opened=0;
  app.on('browser-window-created',(event,win)=>{opened++;win.webContents.on('did-finish-load',()=>finish('LOADED page '+(win.webContents.getURL().startsWith('file:')?'main':'other')));win.webContents.on('did-fail-load',(_e,code,text,url,main)=>{if(!main)finish('FAIL_FRAME '+code+' '+text+' '+url)});win.webContents.on('console-message',({level,message})=>finish('CONSOLE '+level+' '+message));});
  require(path.join(root,'src/main.cjs'));
  finish('MAIN_SCRIPT_LOADED '+root+' profile='+profile);
  const getMain=()=>BrowserWindow.getAllWindows().find(w=>!w.isDestroyed()&&w.webContents.getURL().startsWith('file:'));
  const win=await waitFor(async()=>{const w=getMain();return w&&!w.webContents.isLoading()&&w},'не готово главное окно');
  const main=()=>win.webContents.mainFrame;
  const js=code=>main().executeJavaScript(code,true);
  const settingsFrame=()=>main().framesInSubtree.find(f=>decodeURIComponent(f.url).endsWith('/settings/index.html'));
  const proxy=()=>main().framesInSubtree.find(f=>decodeURIComponent(f.url).endsWith('/proxy/index.html'));
  const pjs=code=>proxy().executeJavaScript(code,true);
  const ready=async details=>{
    await waitFor(()=>js('Boolean(document.querySelector(".tab[data-tab-type=settings].active"))'),'вкладка настроек не активна '+details);
    await waitFor(async()=>settingsFrame()&&proxy()&&await pjs('document.readyState==="complete"&&Boolean(document.getElementById("proxy-summary").textContent)'),'Нет списка прокси');
  };
  // Адрес читаем при каждом действии: старый Bootstrap/фрейм исчезает при перезагрузке iframe.
  const normal=async()=>{await js('document.querySelector("#settings-button").click();true');await ready(' открыть');};
  let returnTabId = null;
  const close=async()=>{
    const frame=settingsFrame();
    check(Boolean(frame),'Нет страницы настроек во вкладке');
    await frame.executeJavaScript('document.getElementById("settings-back").click()',true);
    const restored = '!document.querySelector(".tab[data-tab-type=settings]") && document.querySelector(".tab.active")?.dataset.tabId === ' + JSON.stringify(returnTabId);
    await waitFor(()=>js(restored),'Вкладка настроек не закрылась или не вернулись на предыдущую вкладку');
  };
  const rows=()=>JSON.parse(fs.readFileSync(file,'utf8')).settings.proxies;
  const editField=async(id,value)=>pjs(`(()=>{const i=document.getElementById(${JSON.stringify(id)});i.value=${JSON.stringify(value)};i.dispatchEvent(new Event('input',{bubbles:true}));i.dispatchEvent(new Event('change',{bubbles:true}));return i.value;})()`);
  const submit=async()=>pjs('document.querySelector("#proxy-form button[type=submit]").click();true');
  win.webContents.once('did-finish-load',()=>finish('WEB_LOAD'));
  finish('READY_WINDOW '+opened);
  await js('document.getElementById("new-tab").click();true');
  returnTabId = await js('document.querySelector(".tab.active").dataset.tabId');
  await normal();
  check(await js('Boolean(document.querySelector(".tab[data-tab-type=settings].active"))'),'Вкладка настроек не показана');
  check(await js('document.querySelectorAll(".tab[data-tab-type=settings]").length')===1,'Шестерёнка создала дубликат вкладки настроек');
  check(await pjs('document.getElementById("storage-path").textContent')===file,'Не выведен путь settings.json');
  check(await pjs('document.getElementById("proxy-editor-section").hidden'),'Пустой раздел — формы нет');
  same(await pjs('Array.from(document.querySelectorAll("#proxy-type option")).map(o=>o.value)'),['http','https','socks4','socks5'],'Типы');
  await pjs('document.getElementById("add-proxy").click();true');
  for(const [k,v] of [['proxy-type','socks5'],['proxy-host','preview.proxy.test'],['proxy-port','1080'],['proxy-username','demo-login'],['proxy-password','demo:pass @ # 一']])await editField(k,v);
  await submit();
  await waitFor(()=>fs.existsSync(file)&&rows().length===1,'Запись не сохранена');
  const first=rows()[0];
  same([first.type,first.host,first.port,first.username,first.password],['socks5','preview.proxy.test',1080,'demo-login','demo:pass @ # 一'],'Параметры');
  check(first.id&&first.createdAt&&first.updatedAt,'ID/дата');
  await waitFor(()=>pjs('document.querySelectorAll("tbody tr td").length').then(n=>n===6),'Строка не показана');
  finish('CREATED');
  await close();
  finish('CLOSED');
  await pause(300);
  await waitFor(()=>js('Array.from(document.querySelectorAll(".window-control")).every(b=>!b.disabled)'),'Кнопки окна должны разблокироваться');
  finish('CONTROLS_ENABLED');
  await normal(); await pause(250);
  same(await pjs('Array.from(document.querySelectorAll("tbody tr td")).slice(0,5).map(x=>x.textContent)'),['SOCKS5','preview.proxy.test','1080','demo-login','demo:pass @ # 一'],'Повторный вход');
  await pjs('void document.querySelector("tbody .row-action").click()');
  check(await pjs('document.getElementById("proxy-password").value')===first.password,'пароль для правки');
  for(const [k,v] of [['proxy-type','https'],['proxy-host','edited.proxy.test'],['proxy-port','2222'],['proxy-password','changed']])await editField(k,v);
  await submit();
  await waitFor(()=>rows()[0].port===2222,'Правка не сохранилась');
  check(rows().length===1,'Правка создала дубликат');
  check(rows()[0].id===first.id&&rows()[0].createdAt===first.createdAt,'ID/дата изменились');
  same([rows()[0].type,rows()[0].host,rows()[0].username,rows()[0].password],['https','edited.proxy.test','demo-login','changed'],'Обновлённая запись');
  await pjs('void document.querySelectorAll("tbody .row-action")[1].click()');
  await waitFor(()=>rows().length===0,'Удаление не записано');
  await waitFor(()=>pjs('document.getElementById("proxy-summary").textContent').then(t=>t==='Нет сохранённых прокси'),'пустое состояние');
  finish('OK');win.close();await pause(350);app.exit(0);
}
app.whenReady().then(scenario).catch(error=>{finish('FAIL '+error.stack);app.exit(1);});
