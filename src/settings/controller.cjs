'use strict';

const { ProxyStore } = require('./proxies.cjs');

// Единственные входящие для страницы параметров: чтение и изменения списка прокси.
// Хост/порт остаются только в settings.json и не применяются к вкладкам или сети.
class SettingsController {
  #store;
  #getWindow;
  #channel;
  #proxy = null;

  constructor({ path, channel, getWindow }) {
    this.#store = new ProxyStore(path);
    this.#getWindow = getWindow;
    this.#channel = channel;
  }

  async register() {
    const { ipcMain } = require('electron');
    if (this.#proxy) throw new Error('Контроллер настроек уже зарегистрирован.');
    this.#proxy = async (event, ...args) => {
      const win = this.#getWindow();
      if (!win || win.isDestroyed() || event.sender !== win.webContents || event.senderFrame !== win.webContents.mainFrame) {
        throw new Error('Запрос настроек отклонён.');
      }
      const [action, ...params] = args;
      if (action === 'location') return { path: await this.#store.location() };
      if (action === 'list') return { proxies: await this.#store.list(), path: await this.#store.location() };
      if (action === 'create') return this.#store.create(params[0]);
      if (action === 'update') return this.#store.update(params[0], params[1]);
      if (action === 'remove') return this.#store.remove(params[0]);
      throw new Error('Неизвестное действие настроек.');
    };
    ipcMain.handle(this.#channel, this.#proxy);
    // Проверяем читаемость перед показом окна, но не блокируем показ пустого списка при ошибке файла.
    await this.#store.location().catch(() => {});
  }

  dispose() {
    if (!this.#proxy) return;
    const { ipcMain } = require('electron');
    ipcMain.removeHandler(this.#channel);
    this.#proxy = null;
  }
}

module.exports = { SettingsController };
