'use strict';

const { contextBridge, ipcRenderer } = require('electron');

// Главный процесс сам проверяет отправителя и выдаёт действующее состояние окна.
// Меню/команды оболочки не доступны вложенным страницам без подтверждения main.
contextBridge.exposeInMainWorld('legionWindow', Object.freeze({
  minimize: () => ipcRenderer.invoke('shell:action', 'minimize'),
  toggleMaximize: () => ipcRenderer.invoke('shell:action', 'toggle-maximize'),
  close: () => ipcRenderer.invoke('shell:action', 'close'),
  closeSettings: () => ipcRenderer.send('shell:close-settings'),
  onMaximized: callback => {
    if (typeof callback !== 'function') throw new TypeError('Нужен обработчик');
    const listener = (_event, state) => callback(Boolean(state));
    ipcRenderer.on('window:maximized', listener);
    return () => ipcRenderer.removeListener('window:maximized', listener);
  },
  onCloseSettings: callback => {
    if (typeof callback !== 'function') throw new TypeError('Нужен обработчик');
    const listener = () => callback();
    ipcRenderer.on('shell:close-settings', listener);
    return () => ipcRenderer.removeListener('shell:close-settings', listener);
  },
}));

// Внутренние страницы прокси: только действие со списком параметров (без сети и применения).
const invokeSettings = (...args) => ipcRenderer.invoke('legion2:settings', ...args);
contextBridge.exposeInMainWorld('legionSettings', Object.freeze({
  location: () => invokeSettings('location'),
  proxies: Object.freeze({
    list: () => invokeSettings('list'),
    create: input => invokeSettings('create', input),
    update: (id, input) => invokeSettings('update', id, input),
    remove: id => invokeSettings('remove', id)
  })
}));
