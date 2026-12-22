'use strict';

const MAX_PAYLOAD_BYTES = 8 * 1024 * 1024;

class SettingsController {
  #sections;
  #getWindow;
  #channel;
  #handler = null;

  constructor({ sections, channel, getWindow }) {
    if (!sections || typeof sections !== 'object' || Array.isArray(sections)) {
      throw new TypeError('Нужен явный реестр разделов настроек.');
    }
    this.#sections = new Map(Object.entries(sections));
    for (const [id, section] of this.#sections) {
      if (!/^[a-z][a-z0-9-]{0,63}$/.test(id) ||
          typeof section?.load !== 'function' || typeof section?.save !== 'function') {
        throw new TypeError('Некорректный модуль настроек: ' + id);
      }
    }
    this.#getWindow = getWindow;
    this.#channel = channel;
  }

  async register() {
    const { ipcMain } = require('electron');
    if (this.#handler) throw new Error('Контроллер настроек уже зарегистрирован.');
    this.#handler = async (event, action, id, payload) => {
      const win = this.#getWindow();
      if (!win || win.isDestroyed() || event.sender !== win.webContents ||
          event.senderFrame !== win.webContents.mainFrame) {
        throw new Error('Запрос настроек отклонён.');
      }
      if (typeof id !== 'string' || !this.#sections.has(id)) {
        throw new Error('Неизвестный раздел настроек.');
      }
      const section = this.#sections.get(id);
      if (action === 'load') {
        return { id, data: await section.load() };
      }
      if (action === 'save') {
        const size = Buffer.byteLength(JSON.stringify(payload ?? null), 'utf8');
        if (size > MAX_PAYLOAD_BYTES) throw new Error('Размер настроек превышает допустимый предел.');
        return { id, data: await section.save(payload) };
      }
      throw new Error('Неизвестная операция настроек.');
    };
    ipcMain.handle(this.#channel, this.#handler);
  }

  dispose() {
    if (!this.#handler) return;
    const { ipcMain } = require('electron');
    ipcMain.removeHandler(this.#channel);
    this.#handler = null;
  }
}

module.exports = { SettingsController };
