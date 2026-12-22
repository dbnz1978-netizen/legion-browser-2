'use strict';

// Локальный фрейм получает мост окна через родительскую страницу настроек.
let bridge = globalThis.legionSettings;
if (typeof bridge?.proxies?.list !== 'function' && window.top?.legionSettings) bridge = window.top.legionSettings;
if (!bridge) {
  const noticeArea = document.getElementById('proxy-summary');
  if (noticeArea) noticeArea.textContent = 'Нет доступа к настройкам';
} else {
  const ready = () => {
    // Выбор узла выполняется в момент обращений пользователя, после загрузки DOM.
    const $ = id => document.getElementById(id);
    const form = $('proxy-form'), section = $('proxy-editor-section'), rowArea = $('proxy-rows');
    const status = $('proxy-status'), summary = $('proxy-summary');
    const add = $('add-proxy'), cancel = $('cancel-proxy');
    const type = $('proxy-type'), host = $('proxy-host'), port = $('proxy-port');
    const username = $('proxy-username'), password = $('proxy-password');
    const types = { http: 'HTTP', https: 'HTTPS', socks4: 'SOCKS4', socks5: 'SOCKS5' };
    let items = [], editingId = null, editing = false, busy = false;

    const notice = (text, error = false) => {
      status.textContent = text || ''; status.classList.toggle('error', error); status.hidden = !text;
      window.top.postMessage({ type: 'legion-settings-notice', text, error }, '*');
    };
    const errorText = error => String(error?.message || error)
      .replace(/^Error invoking remote method '[^']+':\s*/i, '').replace(/^Error:\s*/i, '');
    const count = () => {
      summary.textContent = items.length === 0 ? 'Нет сохранённых прокси' : 'Сохранено прокси: ' + items.length;
      add.disabled = busy; cancel.disabled = busy; form.querySelector('button[type="submit"]').disabled = busy;
    };
    const closeEditor = () => { section.hidden = true; editingId = null; editing = false; form.reset(); };
    const openEditor = (row = null) => {
      closeEditor(); editing = Boolean(row); editingId = row?.id ?? null;
      const v = row || { type: 'http', host: '', port: '', username: '', password: '' };
      type.value = v.type; host.value = v.host; port.value = String(v.port); username.value = v.username; password.value = v.password;
      cancel.hidden = false; section.hidden = false; host.focus();
    };
    const actionButton = (label, description, handler, extra = '') => {
      const el = document.createElement('button'); el.type = 'button'; el.className = 'row-action ' + extra;
      el.textContent = label; el.title = description; el.addEventListener('click', handler); return el;
    };
    const render = () => {
      const fragment = document.createDocumentFragment();
      if (!items.length) {
        const row = document.createElement('tr'), cell = document.createElement('td'); row.className = 'empty-row';
        cell.colSpan = 6; cell.className = 'empty';
        cell.textContent = 'Пока нет прокси. Нажмите «Добавить прокси», чтобы создать первую запись.';
        row.append(cell); fragment.append(row);
      }
      for (const row of items) {
        const tr = document.createElement('tr'); tr.dataset.proxyId = row.id;
        for (const value of [types[row.type] || row.type, row.host, String(row.port), row.username, row.password]) {
          const td = document.createElement('td'); td.textContent = value; td.title = value; tr.append(td);
        }
        const cell = document.createElement('td'), group = document.createElement('span');
        group.append(
          actionButton('Изменить', 'Редактировать прокси', () => { if (!busy) { notice(''); openEditor(row); } }),
          actionButton('Удалить', 'Удалить прокси', () => {
            if (busy) return;
            void mutate(async () => {
              await bridge.proxies.remove(row.id);
              if (editingId === row.id) { closeEditor(); cancel.hidden = true; }
              items = items.filter(i => i.id !== row.id); render();
              notice('Прокси ' + row.host + ':' + row.port + ' удалён.');
            }, load);
          }, 'danger')
        );
        cell.append(group); tr.append(cell); fragment.append(tr);
      }
      rowArea.replaceChildren(fragment); count();
    };
    const load = async () => {
      try {
        const state = await bridge.proxies.list(); items = state.proxies;
        const path = $('storage-path'); path.textContent = state.path; path.title = state.path;
        render();
      } catch (error) {
        items = []; rowArea.replaceChildren(); count(); summary.textContent = 'Нет доступа к списку'; notice(errorText(error), true);
      }
    };
    const mutate = async (action, failed = null) => {
      busy = true; count();
      try { await action(); }
      catch (error) { notice(errorText(error), true); if (failed) await failed(); }
      finally { busy = false; count(); }
    };
    add.addEventListener('click', () => { if (!busy) { notice(''); openEditor(); } });
    cancel.addEventListener('click', () => { if (!busy) { closeEditor(); cancel.hidden = true; notice(''); } });
    form.addEventListener('submit', event => {
      event.preventDefault(); if (busy) return;
      const input = { type:type.value, host:host.value, port:port.value, username:username.value, password:password.value };
      const original = items.slice();
      void mutate(async () => {
        const saved = editing ? await bridge.proxies.update(editingId, input) : await bridge.proxies.create(input);
        items = editing ? items.map(i => i.id === saved.id ? saved : i) : [...items, saved];
        closeEditor(); cancel.hidden = true; render();
        notice('Сохранено: ' + types[saved.type] + ' ' + saved.host + ':' + saved.port + '. Прокси не применяется.');
      }, async () => { items = original; closeEditor(); cancel.hidden = true; render(); });
    });
    window.addEventListener('message', event => {
      if (event.source !== window.top || !['legion-section-enter', 'legion-settings-enter'].includes(event.data?.type)) return;
      if (busy) return;
      closeEditor(); cancel.hidden = true; notice(''); void load();
    });
    window.addEventListener('keydown', event => {
      if (event.key === 'Escape' && !event.isComposing) { event.preventDefault(); window.top.legionWindow.closeSettings(); }
    });
    window.addEventListener('pagehide', () => { if (!busy) { closeEditor(); cancel.hidden = true; notice(''); void load(); } });
    void load();
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', ready, { once:true });
  else ready();
}
