'use strict';

(() => {
  const make = (tag, className, text) => {
    const element = document.createElement(tag);
    if (className) element.className = className;
    if (text !== undefined) element.textContent = text;
    return element;
  };

  function mount(root, initialData, context) {
    let rows = Array.isArray(initialData?.proxies) ? initialData.proxies.map(row => ({ ...row })) : [];
    let editingId = null;
    let formDirty = false;

    root.innerHTML = [
      '<section class="settings-section settings-section--proxy">',
      '<div class="settings-notice settings-notice--warning">Список прокси пока только хранится в настройках. Применение к сетевым подключениям и проверка соединения ещё не реализованы.</div>',
      '<section class="settings-card">',
      '<div class="settings-card__header settings-card__header--row"><div><h3>Список прокси</h3>',
      '<p>Добавляйте записи, редактируйте или удаляйте их. Все изменения сначала попадут в черновик и сохранятся только после нажатия общей кнопки «Сохранить» внизу страницы.</p></div>',
      '<button id="proxy-add" class="settings-button settings-button--primary" type="button">Добавить прокси</button></div>',
      '<div id="proxy-table-region"></div></section>',
      '<section id="proxy-editor" class="settings-card" hidden>',
      '<div class="settings-card__header"><h3 id="proxy-editor-title">Новая запись прокси</h3>',
      '<p>Нажмите «Добавить в список», чтобы внести запись в черновик. Это ещё не сохраняет настройки на диск.</p></div>',
      '<form id="proxy-form" novalidate><div class="settings-form-grid">',
      '<label class="settings-field"><span class="settings-field__label">Тип подключения</span>',
      '<select id="proxy-type" name="type"><option value="http">HTTP</option><option value="https">HTTPS</option><option value="socks4">SOCKS4</option><option value="socks5">SOCKS5</option></select></label>',
      '<label class="settings-field"><span class="settings-field__label">Адрес сервера</span>',
      '<input id="proxy-host" name="host" type="text" maxlength="253" autocomplete="off" spellcheck="false" placeholder="proxy.example.com или 127.0.0.1" required></label>',
      '<label class="settings-field"><span class="settings-field__label">Порт</span>',
      '<input id="proxy-port" name="port" type="number" min="1" max="65535" step="1" inputmode="numeric" placeholder="1–65535" required></label>',
      '<label class="settings-field"><span class="settings-field__label">Логин <span class="settings-field__hint">необязательно</span></span>',
      '<input id="proxy-username" name="username" type="text" maxlength="1024" autocomplete="off" spellcheck="false"></label>',
      '<label class="settings-field"><span class="settings-field__label">Пароль <span class="settings-field__hint">необязательно</span></span>',
      '<input id="proxy-password" name="password" type="password" maxlength="4096" autocomplete="new-password" placeholder="Введите новый пароль или оставьте пустым">',
      '<span id="proxy-password-hint" class="settings-field__hint">Пароль будет передан в основной процесс и сохранён в зашифрованном виде.</span></label>',
      '</div><label id="proxy-clear-password-row" class="settings-checkbox" hidden>',
      '<input id="proxy-clear-password" type="checkbox">Удалить ранее сохранённый пароль</label>',
      '<div class="settings-form-actions"><button id="proxy-apply" class="settings-button settings-button--primary" type="submit">Добавить в список</button>',
      '<button id="proxy-cancel" class="settings-button settings-button--secondary" type="button">Отмена</button></div></form></section></section>'
    ].join('');

    const $ = id => root.querySelector('#' + id);
    const editor = $('proxy-editor');
    const form = $('proxy-form');
    const tableRegion = $('proxy-table-region');
    const status = (message, error = false) => context.notify(message, error);
    const emitChange = () => context.onChange(getData(), { formDirty });

    function getData() {
      return {
        proxies: rows.map(row => {
          const value = {
            type: row.type, host: row.host, port: row.port,
            username: row.username || ''
          };
          if (row.id) value.id = row.id;
          if (row.password) value.password = row.password;
          if (row.clearPassword) value.clearPassword = true;
          return value;
        })
      };
    }

    function closeEditor() {
      editor.hidden = true;
      form.reset();
      editingId = null;
      formDirty = false;
      $('proxy-clear-password-row').hidden = true;
    }

    function openEditor(row = null) {
      if (!editor.hidden && formDirty) {
        status('Сначала добавьте изменения формы в список или отмените редактирование.', true);
        return;
      }
      editingId = row?.id || null;
      $('proxy-editor-title').textContent = row ? 'Изменить прокси' : 'Новая запись прокси';
      $('proxy-apply').textContent = row ? 'Применить к списку' : 'Добавить в список';
      $('proxy-type').value = row?.type || 'http';
      $('proxy-host').value = row?.host || '';
      $('proxy-port').value = row ? String(row.port) : '';
      $('proxy-username').value = row?.username || '';
      $('proxy-password').value = '';
      $('proxy-password').placeholder = row?.hasPassword ? 'Оставьте пустым, чтобы сохранить прежний пароль' : 'Введите пароль';
      $('proxy-password-hint').textContent = row?.hasPassword
        ? 'Сохранённый пароль не раскрывается. Пустое поле оставит прежний пароль без изменений.'
        : 'Пароль будет передан в основной процесс и сохранён в зашифрованном виде.';
      $('proxy-clear-password-row').hidden = !row?.hasPassword;
      $('proxy-clear-password').checked = false;
      editor.hidden = false;
      formDirty = false;
      emitChange();
      $('proxy-host').focus();
    }

    function renderRows() {
      tableRegion.replaceChildren();
      if (!rows.length) {
        tableRegion.append(make('div', 'settings-empty', 'Список пуст. Нажмите «Добавить прокси», чтобы создать первую запись.'));
        return;
      }

      const wrapper = make('div', 'settings-table-wrap');
      const table = make('table', 'settings-table');
      const thead = document.createElement('thead');
      const headerRow = document.createElement('tr');
      for (const label of ['Тип', 'Адрес', 'Порт', 'Логин', 'Пароль', 'Действия']) headerRow.append(make('th', '', label));
      thead.append(headerRow);
      const tbody = document.createElement('tbody');

      for (const row of rows) {
        const tr = document.createElement('tr');
        for (const value of [
          ({ http: 'HTTP', https: 'HTTPS', socks4: 'SOCKS4', socks5: 'SOCKS5' })[row.type] || row.type,
          row.host, String(row.port), row.username || '—',
          row.password ? 'Новый пароль' : row.hasPassword ? 'Сохранён' : 'Не задан'
        ]) tr.append(make('td', '', value));

        const actions = make('td');
        const actionGroup = make('div', 'settings-table__actions');
        const edit = make('button', 'settings-button settings-button--secondary', 'Изменить');
        edit.type = 'button';
        edit.addEventListener('click', () => openEditor(row));
        const remove = make('button', 'settings-button settings-button--danger', 'Удалить');
        remove.type = 'button';
        remove.addEventListener('click', () => {
          rows = rows.filter(item => item !== row);
          if (editingId && editingId === row.id) closeEditor();
          renderRows();
          emitChange();
          status('Запись удалена из черновика. Для применения нажмите «Сохранить».');
        });
        actionGroup.append(edit, remove);
        actions.append(actionGroup);
        tr.append(actions);
        tbody.append(tr);
      }
      table.append(thead, tbody);
      wrapper.append(table);
      tableRegion.append(wrapper);
    }

    $('proxy-add').addEventListener('click', () => openEditor());
    $('proxy-cancel').addEventListener('click', () => {
      closeEditor();
      emitChange();
    });
    form.addEventListener('input', () => {
      formDirty = true;
      emitChange();
    });
    $('proxy-clear-password').addEventListener('change', () => {
      if ($('proxy-clear-password').checked) $('proxy-password').value = '';
      formDirty = true;
      emitChange();
    });
    $('proxy-password').addEventListener('input', () => {
      if ($('proxy-password').value) $('proxy-clear-password').checked = false;
    });

    form.addEventListener('submit', event => {
      event.preventDefault();
      if (!form.reportValidity()) return;

      const existing = editingId ? rows.find(row => row.id === editingId) : null;
      if (editingId && !existing) {
        status('Запись уже отсутствует в текущем черновике.', true);
        closeEditor();
        return;
      }
      const password = $('proxy-password').value;
      const clearPassword = $('proxy-clear-password').checked;
      const updated = {
        ...(existing || {}),
        type: $('proxy-type').value,
        host: $('proxy-host').value.trim(),
        port: Number($('proxy-port').value),
        username: $('proxy-username').value,
        hasPassword: password ? true : clearPassword ? false : Boolean(existing?.hasPassword)
      };
      if (existing?.id) updated.id = existing.id;
      if (password) updated.password = password;
      else if (existing?.password) updated.password = existing.password;
      if (clearPassword) updated.clearPassword = true;
      else delete updated.clearPassword;

      if (existing) rows = rows.map(row => row === existing ? updated : row);
      else rows = [...rows, updated];

      closeEditor();
      renderRows();
      emitChange();
      status(existing ? 'Изменения внесены в черновик.' : 'Прокси добавлен в черновик.');
    });

    function prepareSave() {
      if (formDirty) {
        form.requestSubmit();
        if (formDirty || !editor.hidden) return false;
      }
      return true;
    }

    function setSavedData(data) {
      rows = Array.isArray(data?.proxies) ? data.proxies.map(row => ({ ...row })) : [];
      closeEditor();
      renderRows();
    }

    let busyControls = null;
    function setBusy(busy) {
      if (busy) {
        if (busyControls) return;
        busyControls = Array.from(root.querySelectorAll('button, input, select, textarea'))
          .map(control => ({ control, disabled: control.disabled }));
        for (const item of busyControls) item.control.disabled = true;
        return;
      }
      if (!busyControls) return;
      for (const item of busyControls) {
        if (item.control.isConnected) item.control.disabled = item.disabled;
      }
      busyControls = null;
    }

    renderRows();
    return {
      getData,
      prepareSave,
      setSavedData,
      setBusy,
      destroy() { root.replaceChildren(); }
    };
  }

  window.LegionSettingsProxy = Object.freeze({ mount });
})();
