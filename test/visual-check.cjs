'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');
const root=path.join(__dirname,'..');
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'legion2-ui-'));
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
test('окно: сетка, hover навигации, drag/no-drag области, вкладки и разворачивание', async () => {
  const css = fs.readFileSync(path.join(root, 'styles.css'), 'utf8');
  assert.match(css, /\.nav \.icon-button:hover\s*\{[^}]*background:/s, 'У навигации должен быть hover-фон');
  assert.match(css, /\.header \.nav,[\s\S]*?-webkit-app-region:\s*no-drag;/, 'Интерактивная шапка должна быть исключена из drag-региона');
  const file=path.join(tmp,'result.txt');
  const worker=path.join(tmp,'capture.cjs');
  const inspectSettingsTab = () => {
    const tab=document.querySelector('.tab[data-tab-type="settings"]');
    const page=document.querySelector('.tab-page[data-tab-type="settings"]');
    const frame=page?.querySelector('iframe');
    return {exists:Boolean(tab),active:tab?.getAttribute('aria-selected')==='true',
      frame:frame?.getBoundingClientRect().toJSON(),
      windowControlsEnabled:Array.from(document.querySelectorAll('.window-control[data-window-action]')).every(b=>!b.disabled)};
  };
  const settingsTabScript=`(${inspectSettingsTab.toString()})()`;
  fs.writeFileSync(worker, `'use strict';
    const {app,ipcMain}=require('electron');
    const fs=require('node:fs');
    const file=${JSON.stringify(file)},workspace=${JSON.stringify(root)};
    const result=value=>fs.appendFileSync(file,JSON.stringify(value)+'\\n');
    app.setPath('userData',${JSON.stringify(path.join(tmp,'profile'))});
    let active;
    const register=ipcMain.handle.bind(ipcMain);
    ipcMain.handle=(channel,fn)=>register(channel,(event,...args)=>{if(!active)throw Error('Модуль до окна');return fn(event,...args);});
    app.once('browser-window-created',(_,win)=>{if(!active)active=win;});
    const pause=ms=>new Promise(r=>setTimeout(r,ms));
    app.whenReady().then(async()=>{
      require(${JSON.stringify(path.join(root,'src/main.cjs'))});
      await pause(350);
      const win=active;
      const measure=()=>win.webContents.executeJavaScript(\`(() => {
        const B=s=>{const r=document.querySelector(s).getBoundingClientRect();return [r.x,r.y,r.width,r.height]};
        const g=document.querySelector('.window-drag-grip'), points=[...g.querySelectorAll('svg rect')].map(r=>[r.x.baseVal.value,r.y.baseVal.value,r.width.baseVal.value,r.height.baseVal.value]);
        const a=document.querySelector('.address').getBoundingClientRect(),btn=document.querySelector('.search-button'),s=btn.getBoundingClientRect();
        const b=document.querySelector('[data-window-action="toggle-maximize"]');
        const out=document.querySelector('.new-tab').getBoundingClientRect();
        return {tabbar:B('.tabbar'),tab:B('.tab'),plus:B('.new-tab'),plusX:Math.round(out.x),plusIcon:B('.new-tab svg'),tabAndPlus:[...document.querySelector('.tabbar').children].map(x=>x.className),
        grip:B('.window-drag-grip'),points,nav:B('.nav'),order:[...document.querySelectorAll('.nav .icon-button')].map(x=>x.getAttribute('aria-label')),searchBox:B('.search-button'),addressBox:B('.address'),
        all:[...document.querySelectorAll('button')].map(x=>[x.innerText||x.getAttribute('aria-label'),x.dataset.windowAction||null]),
        searchIn:a.left<=s.left&&a.right>=s.right&&a.top<=s.top&&a.bottom>=s.bottom,
        inside:Math.round(a.right-s.right),search:[btn.getBoundingClientRect().x,btn.getBoundingClientRect().y,btn.getBoundingClientRect().width,btn.getBoundingClientRect().height],address:[a.x,a.y,a.width,a.height],white:B('.viewport'),max:b.title,
        icons:[...b.querySelectorAll('svg')].filter(s=>getComputedStyle(s).display!=='none').map(s=>s.getAttribute('class')),
        iconColors:[...g.querySelectorAll('svg')].map(s=>getComputedStyle(s).color),drag:getComputedStyle(document.querySelector('.header')).webkitAppRegion,
        appRegions:{nav:getComputedStyle(document.querySelector('.nav')).webkitAppRegion,address:getComputedStyle(document.querySelector('.address')).webkitAppRegion,
          settings:getComputedStyle(document.querySelector('#settings-button')).webkitAppRegion,search:getComputedStyle(document.querySelector('.search-button')).webkitAppRegion,
          windowControls:getComputedStyle(document.querySelector('.window-controls')).webkitAppRegion,windowButton:getComputedStyle(document.querySelector('.window-control')).webkitAppRegion,
          grip:getComputedStyle(g).webkitAppRegion},
        searchBG:getComputedStyle(document.querySelector('.search-button')).backgroundImage,
        plusMargin:getComputedStyle(document.querySelector('.new-tab')).marginBottom,plusAlign:getComputedStyle(document.querySelector('.tabbar')).alignItems,
        gripHint:g.getAttribute('title'),gripBorder:getComputedStyle(g).borderTopWidth,gripBG:getComputedStyle(g).backgroundColor,gripShadow:getComputedStyle(g).boxShadow,clickThrough:getComputedStyle(g).pointerEvents,
        search:getComputedStyle(document.querySelector('.search-button')).backgroundImage,buttonText:document.querySelector('.search-button').textContent,
        forms:document.querySelectorAll('input,form,textarea,iframe').length,api:typeof require+':'+typeof process,settingsButton:B('#settings-button'),settingsTabCount:document.querySelectorAll('.tab[data-tab-type="settings"]').length};
      })()\`);
      const before=await measure();
      if(before.tabbar[1]!==56||before.tabbar[3]!==40||before.tab[3]!==36||before.plus[2]!==30||before.plus[3]!==30||before.plusIcon[2]!==15)throw Error('Неверный размер панели/вкладки/плюса: '+JSON.stringify(before));
      if(Math.abs(before.tab[1]+before.tab[3]-(before.tabbar[1]+before.tabbar[3]))>0.01||before.plusMargin!=='5px'||before.plusAlign!=='flex-end')throw Error('Вкладка или плюс не прилегают к полю');
      if(!(before.plusX>before.tab[0]+before.tab[2]&&before.tabAndPlus.join(',')==='tab-list,new-tab'))throw Error('Плюс не справа от вкладки');
      if(before.points.length!==9||before.points.some(([x,y,w,h])=>w!==3||h!==3||![4,10.5,17].includes(x)||![4,10.5,17].includes(y)))throw Error('Не 3x3 одинаковых квадратов: '+JSON.stringify(before.points));
      if(before.grip[2]!==20||before.grip[3]!==20)throw Error('Неверный размер области ручки');
      if(before.grip[0]!==7||before.grip[1]!==7)throw Error('Ручка не прижата к верхнему левому углу');
      if(before.gripHint!=='Перетащить')throw Error('Неверная подсказка ручки');
      if(before.gripBorder!=='0px'||!['rgba(0, 0, 0, 0)','transparent'].includes(before.gripBG)||before.gripShadow!=='none')throw Error('Остались рамка, фон или тень квадратной кнопки');
      if(before.clickThrough==='none'||before.drag!=='drag')throw Error('Нет рабочей области перетаскивания: '+JSON.stringify(before));
      const interactiveRegions=['nav','address','settings','search','windowControls','windowButton'];
      if(interactiveRegions.some(name=>before.appRegions[name]!=='no-drag')||before.appRegions.grip!=='drag')throw Error('Неверные drag/no-drag области шапки: '+JSON.stringify(before.appRegions));
      if(before.order.join(',')!=='Настройки,Назад,Вперёд,Обновить,Домой')throw Error('Неверен порядок левой навигации: '+JSON.stringify(before.order));
      if(!before.nav[0]||before.nav[0]<before.grip[0]+before.grip[2])throw Error('Шестерёнка перекрывается ручкой');
      if(before.all.filter(x=>x[1]).map(x=>x[1]).join(',')!=='minimize,toggle-maximize,close')throw Error('Лишние действия');
      if(!before.all.some(x=>x[0]==='Поиск'&&x[1]===null))throw Error('Нет отдельной кнопки «Поиск»');
      if(!before.searchIn||before.searchBox[2]<55||before.searchBox[2]>80||before.searchBox[3]!==34||before.addressBox[2]<160||before.inside<3||before.inside>8||before.searchBG==='none')throw Error('«Поиск» не в поле, поле слишком узкое для минимального окна или неверное оформление; '+JSON.stringify({inside:before.inside,search:before.searchBox,address:before.addressBox}));
      if(before.buttonText!=='Поиск'||before.searchBG!=='linear-gradient(rgb(51, 52, 119) 0%, rgb(31, 39, 87) 100%)')throw Error('Не тот тёмно-синий цвет или текст');
      if(before.grip[0]<0||before.grip[1]<0||before.grip[0]+before.grip[2]>1440||before.points.some(([x,y])=>x<0||y<0||x>20||y>20))throw Error('Ручка вне окна');
      if(before.white[2]<720||before.white[3]<500||before.white[1]!==96||before.forms!==0||before.settingsTabCount!==0||before.api!=='undefined:undefined')throw Error('Неожиданные элементы, слишком маленькое окно или небезопасный контекст: '+JSON.stringify({white:before.white,forms:before.forms,settingsTabCount:before.settingsTabCount,api:before.api}));
      if(before.settingsButton[2]!==38||before.settingsButton[3]!==38||before.settingsButton[0]<before.grip[0]+before.grip[2])throw Error('Изменилась кнопка настроек');
      if(before.max!=='Развернуть'||before.icons.join(',')!=='window-icon-maximize')throw Error('Сломана иконка разворота');
      await win.webContents.executeJavaScript('legionWindow.toggleMaximize()');await pause(550);
      const maximum=await measure();
      if(maximum.plusX!==before.plusX||maximum.tab[2]!==before.tab[2]||maximum.tabbar[1]!==56||maximum.tabbar[3]!==40)throw Error('Плюс или размеры полосы изменились после разворачивания');
      result({before,maximum});
      if(maximum.max!=='Восстановить'||maximum.icons.join(',')!=='window-icon-restore'||maximum.white[2]<=before.white[2])throw Error('Значок/размер после разворачивания');
      await win.webContents.executeJavaScript('legionWindow.toggleMaximize()');await pause(550);
      const restored=await measure();
      result({restored});
      if(restored.max!=='Развернуть'||restored.icons.join(',')!=='window-icon-maximize'||restored.white[2]!==before.white[2]||restored.white[3]!==before.white[3]||restored.plusX!==before.plusX)throw Error('Не вернулось исходное состояние окна: '+JSON.stringify({before:before.white,restored:restored.white}));
      try { await win.webContents.executeJavaScript('void document.querySelector("#settings-button").click()'); } catch(e) { result({buttonError:e.message}); throw e; }
      await pause(500);
      await pause(250);
      const settingsTab=await win.webContents.executeJavaScript(${JSON.stringify(settingsTabScript)});
      if(!settingsTab.exists||!settingsTab.active||settingsTab.frame.width!==before.white[2]||settingsTab.frame.y!==96||settingsTab.frame.height!==before.white[3]||!settingsTab.windowControlsEnabled)throw Error('Настройки не открылись в отдельной вкладке');
             let settingsFrame=null;
       for(let attempt=0;attempt<80&&!settingsFrame;attempt++){
         settingsFrame=win.webContents.mainFrame.framesInSubtree.find(frame=>decodeURIComponent(frame.url).endsWith('/settings/index.html'))||null;
         if(!settingsFrame)await pause(100);
       }
       if(!settingsFrame)throw Error('Не загружен внутренний frame настроек: '+JSON.stringify(win.webContents.mainFrame.framesInSubtree.map(frame=>frame.url)));
       const backReady=await settingsFrame.executeJavaScript('Boolean(document.getElementById("settings-back"))',true);
       if(!backReady)throw Error('Не отрисована общая Settings Shell');
       await settingsFrame.executeJavaScript('document.getElementById("settings-back").click()',true);await pause(350);
      const closed=await win.webContents.executeJavaScript('!document.querySelector(".tab[data-tab-type=settings]") && document.querySelector(".tab.active").dataset.tabType==="newtab"');
      if(!closed)throw Error('Не закрылась вкладка настроек или не вернулись к предыдущей вкладке');
      app.exit(0);
    }).catch(e=>{result({error:e.message});app.exit(1);});
  `);
  await new Promise((resolve,reject)=>{const env={...process.env};delete env.ELECTRON_RUN_AS_NODE;const p=spawn(path.join(root,'node_modules/electron/dist/electron.exe'),[worker],{stdio:'ignore',env});const at=setTimeout(()=>{p.kill();reject(Error('Визуальная проверка не завершилась'));},10000);p.once('exit',(code)=>{clearTimeout(at);resolve(code);});p.once('error',reject);});
  assert.ok(fs.existsSync(file),'Результат реально записан');
  const values=fs.readFileSync(file,'utf8').trim().split(/\r?\n/).map(JSON.parse);
  assert.equal(values.length,2, JSON.stringify(values));
  assert.ok(values.every(r=>!r.error), JSON.stringify(values));
});
