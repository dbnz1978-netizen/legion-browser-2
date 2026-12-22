'use strict';

const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('legionWindow', Object.freeze({
  minimize: () => ipcRenderer.invoke('shell:action', 'minimize'),
  toggleMaximize: () => ipcRenderer.invoke('shell:action', 'toggle-maximize'),
  close: () => ipcRenderer.invoke('shell:action', 'close'),
  onMaximized: callback => {
    if (typeof callback !== 'function') throw new TypeError('Нужен обработчик');
    const listener = (_event, state) => callback(Boolean(state));
    ipcRenderer.on('window:maximized', listener);
    return () => ipcRenderer.removeListener('window:maximized', listener);
  },
  onRequestClose: callback => {
    if (typeof callback !== 'function') throw new TypeError('Нужен обработчик');
    const listener = () => callback();
    ipcRenderer.on('shell:request-app-close', listener);
    return () => ipcRenderer.removeListener('shell:request-app-close', listener);
  },
  confirmClose: () => ipcRenderer.invoke('shell:confirm-close'),
  cancelClose: () => ipcRenderer.invoke('shell:cancel-close')
}));

// Строгий API настроек: renderer передаёт только ID раздела и данные, никогда не путь или IPC-канал.
const invokeSettings = (action, id, payload) => ipcRenderer.invoke('legion2:settings', action, id, payload);
contextBridge.exposeInMainWorld('legionSettings', Object.freeze({
  loadSection: id => invokeSettings('load', id),
  saveSection: (id, payload) => invokeSettings('save', id, payload)
}));
