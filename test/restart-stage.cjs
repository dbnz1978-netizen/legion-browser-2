'use strict';
// Стадия перезапуска: отдельный настоящий процесс Electron для записи или чтения прокси.
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {app,BrowserWindow}=require('electron');
const root=path.join(__dirname,'..'), stage=process.argv[process.argv.length-1];
const profile=process.env.LEGION2_TEST_PROFILE, file=process.env.LEGION2_RESTART_FILE;
if(!profile||!file||!file.startsWith(profile))throw Error('Нужен временный профиль');
app.setPath('userData',profile);
const wait=ms=>new Promise(r=>setTimeout(r,ms));
async function until(check,msg){for(let n=0;n<80;n++){try{const value=await check();if(value)return value;}catch{}await wait(100);}throw Error(msg);}
app.on('browser-window-created',()=>fs.appendFileSync(path.join(profile,'started.txt'),stage+'\n'));
app.whenReady().then(async()=>{
 require(path.join(root,'src','main.cjs'));
 const main=await until(()=>{const w=BrowserWindow.getAllWindows().find(w=>!w.isDestroyed()&&w.webContents.getURL().startsWith('file:')&&!w.webContents.isLoading());return w?{w}:null;},'No main window');
 const win=main.w;

 const js=s=>win.webContents.mainFrame.executeJavaScript(s,true);
 const frame=()=>win.webContents.mainFrame.framesInSubtree.find(f=>decodeURIComponent(f.url).endsWith('/proxy/index.html'));
 const pjs=s=>frame().executeJavaScript(s,true);
 await js('document.querySelector("#settings-button").click();true');
 await until(async()=>frame()&&await pjs('document.readyState==="complete"&&Boolean(document.getElementById("proxy-summary").textContent)'),'No proxy page');
 await until(()=>pjs('document.getElementById("storage-path").textContent').then(s=>s===file),'Wrong storage file');
 if(stage==='create'){
  await pjs('document.getElementById("add-proxy").click();true');
  for(const [id,value] of [['proxy-type','socks4'],['proxy-host','example.test'],['proxy-port','1080'],['proxy-username','restart-login'],['proxy-password','пароль @: # 一\\']])await pjs(`document.getElementById(${JSON.stringify(id)}).value=${JSON.stringify(value)}`);
  await pjs('void document.querySelector("#proxy-form button[type=submit]").click()');
  await until(()=>fs.existsSync(file)&&JSON.parse(fs.readFileSync(file,'utf8')).settings.proxies.length===1,'Record not written');
 }else{
  await until(async()=>await pjs('document.querySelectorAll("tbody tr td").length')===6,'No saved row after launch');
  const cells=await pjs('Array.from(document.querySelectorAll("tbody tr td")).slice(0,5).map(x=>x.textContent)');
  const stored=JSON.parse(fs.readFileSync(file,'utf8')).settings.proxies[0];
  if(JSON.stringify(cells)!==JSON.stringify(['SOCKS4','example.test','1080','restart-login',stored.password])||stored.password!=='пароль @: # 一\\')throw Error('Wrong values after relaunch');
 }
 console.log('STAGE_OK '+stage);
 // In this isolated test app the IPC handler is removed before its window is closed;
 // the next launch registers it again via the real main.cjs.
 require('electron').ipcMain.removeHandler('legion2:settings');
 setTimeout(()=>app.exit(0),150);
}).catch(error=>{console.error('STAGE_FAIL '+error.stack);app.exit(1);});
