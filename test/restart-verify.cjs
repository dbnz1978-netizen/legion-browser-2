'use strict';

// Реальная проверка: записать прокси в UI, закрыть процесс и прочесть из нового процесса.
// Используется только новый временный профиль.
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),{spawn}=require('node:child_process');
const root=path.join(__dirname,'..');
const run=path.resolve(process.argv[2]||process.execPath);
const profile=path.join(os.tmpdir(),'legion2-restart-'+process.pid),file=path.join(profile,'settings.json');
fs.mkdirSync(profile,{recursive:true});
const logFile=path.join(os.tmpdir(),'legion2-restart-verification.txt');
const env={...process.env,LEGION2_TEST_PROFILE:profile,LEGION2_RESTART_FILE:file};delete env.ELECTRON_RUN_AS_NODE;
function stage(stageName){return new Promise((resolve,reject)=>{const child=spawn(run,[path.join(__dirname,'restart-stage.cjs'),stageName],{env,stdio:['ignore','pipe','pipe']});let result='';let killed=false;const timer=setTimeout(()=>{killed=true;child.kill();},11000);child.stdout.on('data',d=>result+=d.toString());child.stderr.on('data',d=>{const t=d.toString();if(!t.includes('ERROR:'))fs.appendFileSync(logFile,t)});child.once('error',reject);child.once('exit',(code,signal)=>{clearTimeout(timer);if(killed)return reject(Error('Истёк срок стадии '+stageName));if(code===0&&result.includes('STAGE_OK '+stageName))return resolve();reject(Error('Стадия '+stageName+' не прошла: '+code+' '+signal+' '+result));});});}
async function verify(){
 try{
   await stage('create');
   const json=JSON.parse(fs.readFileSync(file,'utf8')).settings.proxies;
   if(json.length!==1||json[0].type!=='socks4'||json[0].port!==1080||json[0].host!=='example.test')throw Error('Неверная запись');
   await stage('reopen');
   fs.appendFileSync(logFile,'RESULT OK\n');process.exit(0);
 }catch(e){fs.appendFileSync(logFile,'RESULT FAIL '+e.stack+'\n');process.exit(1);}
}
fs.writeFileSync(logFile,'RESTART START\n');verify();
