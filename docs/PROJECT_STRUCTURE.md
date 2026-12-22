# Структура проекта

## 1. Правило

Структура должна отражать ответственность кода, а не тип файла. UI, браузерный движок, IPC, данные и системные интеграции не смешиваются. Перенос файлов выполняется постепенно и вместе с обновлением сборки, тестов и документации.

## 2. Фактическая структура сейчас

| Путь | Назначение | Статус |
|---|---|---|
| index.html | Исходная разметка окна браузера | Реализовано |
| styles.css | Стили оболочки, вкладок и верхней панели | Реализовано |
| src/main.cjs | Запуск Electron, BrowserWindow, IPC и правила окна | Реализовано |
| src/preload.cjs | Ограниченный мост API в renderer | Реализовано |
| src/updater.cjs | Проверка и установка обновлений | Реализовано |
| src/renderer/window.cjs | UI-вкладки и кнопки оболочки | Реализовано |
| src/renderer/settings/ | Общая Settings Shell, маршрутизация, компоненты и стили | Реализовано частично: подключён proxy |
| src/renderer/settings/sections/proxy/ | UI-модуль прокси в общей оболочке | Реализовано |
| src/settings/ | Контроллер, формат и отдельное хранилище прокси | Реализовано частично: миграция и безопасное хранение добавлены |
| scripts/ | Сборка, скачивание и публикация | Реализовано |
| test/ | Проверки кода и UI | Реализовано |
| dist/ | Копия интерфейса для запуска и упаковки | Генерируется, не редактировать |
| release/, updates/ | Установщики и загруженные релизы | Генерируются, не коммитить |

src/renderer/settings/ содержит внутренние страницы самого приложения. Это не страницы сторонних сайтов.

## 3. Целевое дерево каталогов

Это направление развития, а не перечень уже существующих файлов. Новые каталоги добавляются по мере реализации соответствующего функционала.

    src/
      main.cjs
      preload.cjs
      updater.cjs
      main/
        application/
        windows/
        ipc/
        browser/
          tabs/
          navigation/
          sessions/
          permissions/
          downloads/
        network/
          proxy/
        settings/
        storage/
      renderer/
        app/
        browser/
          shell/
          tabs/
          toolbar/
          pages/
        settings/
      shared/
        contracts/
        validation/
    scripts/
    test/
      unit/
      integration/
      security/
      fixtures/
    docs/
      decisions/

### Смысл целевых каталогов

- src/main/application/ — запуск, завершение и координация сервисов приложения.
- src/main/windows/ — создание и настройка окон.
- src/main/ipc/ — регистрация каналов, проверка отправителей и схемы запросов.
- src/main/browser/tabs/ — жизненный цикл браузерных вкладок и их WebContents.
- src/main/browser/navigation/ — разбор URL, разрешённые схемы и правила переходов.
- src/main/browser/sessions/ — создание и назначение Electron Session для профилей и вкладок.
- src/main/browser/permissions/ — решения по камере, микрофону, геолокации, уведомлениям и другим разрешениям.
- src/main/browser/downloads/ — загрузки и диалоги сохранения.
- src/main/network/proxy/ — применение прокси к конкретной сессии, проверка соединения и состояние.
- src/main/settings/ и src/main/storage/ — доменные правила, схема настроек, миграции и файловые адаптеры.
- src/renderer/app/ — каркас интерфейса.
- src/renderer/browser/ — адресная строка, панель вкладок, кнопки и управление расположением web-view.
- src/renderer/settings/ — интерфейс настроек, не имеющий прямого доступа к файловой системе.
- src/shared/contracts/ — имена IPC-методов и структуры входных/выходных данных без привилегированного кода.
- src/shared/validation/ — повторно используемые чистые проверки форматов данных.
- test/unit/ — изолированные проверки логики; integration/ — взаимодействие нескольких слоёв; security/ — отказ в запрещённых действиях; fixtures/ — безопасные тестовые данные.

## 4. Соответствие текущих файлов целевым зонам

| Сейчас | Целевая зона |
|---|---|
| src/main.cjs | src/main/application/ и src/main/windows/ после разбиения на небольшие модули |
| src/preload.cjs | src/preload.cjs до появления нескольких мостов; затем src/preload/ |
| src/renderer/window.cjs | src/renderer/browser/shell/ и tabs/ |
| src/settings/controller.cjs | src/main/settings/ |
| src/settings/controller.cjs, proxy-format.cjs, proxy-store.cjs | src/main/settings/ и src/main/network/proxy/ после дальнейшего перемещения по слоям |
| src/renderer/settings/ | src/renderer/settings/ |
| index.html, styles.css | src/renderer/app/ после обновления сборочного сценария |
| test/*.cjs | test/unit/, integration/ или security/ по назначению |

Не перемещать все файлы одним массовым коммитом. Для каждого этапа сначала зафиксировать импорты и состав сборки, затем переносить компонент, добавлять тесты, выполнять сборку и проверять упакованный результат.

## 5. Правила добавления файлов

1. Один модуль — одна понятная ответственность. Не создавать «общие» файлы с несвязанными функциями.
2. Код Main не импортируется в Renderer и наоборот. Общими могут быть только чистые контракты и валидаторы без Electron API и DOM.
3. Renderer не хранит секреты и не задаёт произвольные пути файлов.
4. IPC-методы имеют конкретные имена и проверяемые схемы. Универсального канала выполнения команд нет.
5. Источники интерфейса находятся в исходных каталогах; dist/ создаётся сборкой.
6. Любой новый файл, необходимый приложению, должен быть включён в scripts/build.mjs или правила упаковки package.json и проверен тестом.
7. Не создавать каталог до появления кода, который действительно отвечает за его содержимое.

## 6. Модульная структура настроек

Подробный стандарт, контракт раздела, правила загрузки и сохранения описаны в [SETTINGS_ARCHITECTURE.md](SETTINGS_ARCHITECTURE.md).

Целевые каталоги:

~~~text
src/
  main/
    settings/
      registry.cjs
      settings-manager.cjs
      core/
      modules/
        proxy/
        appearance/
        privacy/
        downloads/
        accounts/
  renderer/
    settings/
      navigation/
      components/
      sections/
        proxy/
        appearance/
        privacy/
        downloads/
        accounts/
  shared/
    settings/
      contracts.cjs
      ids.cjs
      validation/
docs/
  settings/
    README.md
    TEMPLATE.md
    proxy.md
  decisions/
~~~

Папки примеров показывают направление, а не утверждают, что все будущие разделы уже созданы. Добавлять модульные каталоги нужно вместе с реализацией.

### Ответственность модулей

- main/settings/registry.cjs — явный белый список модулей, их ID и контрактов.
- main/settings/settings-manager.cjs — координация чтения, проверки и сохранения.
- main/settings/core/ — общие файловые операции, атомарная запись, миграции, резервные копии и единая обработка ошибок.
- main/settings/modules/<id>/ — специфические defaults, schema, validator, service и repository конкретного раздела.
- renderer/settings/navigation/ — дерево вложенных маршрутов и хлебные крошки.
- renderer/settings/components/ — повторно используемые кнопка сохранения, статус и обработка несохранённых изменений.
- renderer/settings/sections/<id>/ — UI и вложенные страницы конкретного раздела.
- shared/settings/ — только чистые контракты и валидаторы, которым не нужны Electron API, файловая система или DOM.
- docs/settings/ — каталог, шаблон и полное описание каждого раздела.

### Пользовательские файлы данных

Исходный код и пользовательские данные не смешиваются. Целевое хранилище располагается под каталогом userData приложения:

~~~text
<userData>/
  settings/
    proxy.json
    appearance.json
    privacy.json
    downloads.json
    accounts.json
~~~

Путь выбирает Main через Electron app.getPath('userData'). Renderer не передаёт пути и имена файлов. Новый файл proxy-раздела — `settings/proxy.json`. Старый `settings.json` в существующих профилях используется как источник миграции; резервная копия создаётся до удаления открытого исходника, а сам исходник удаляется только после проверки нового файла.

### Модульность и размер файлов

Каждый файл имеет одну основную ответственность. Общие функции переиспользуются, но не собираются в неограниченный общий utils-файл. Ориентир 200–300 строк логики — повод для ревью, а не жёсткий запрет. Не нужно выделять каждую короткую функцию в отдельный файл; важно сохранять связность и понятные границы.

Каждый раздел регистрируется явно, имеет собственный документ docs/settings/<id>.md, схему данных, тесты и независимое сохранение.

## 7. Структура общей страницы настроек

Целевой UI-каркас подробно описан в [SETTINGS_UI_STANDARD.md](SETTINGS_UI_STANDARD.md). Для всех настроек используется одна страница Renderer с общим контейнером и подключаемыми зарегистрированными страницами. Новые разделы не создают собственный iframe, sidebar, topbar, breadcrumbs или SaveBar.

Целевое дерево Renderer:

~~~text
src/renderer/settings/
  index.html
  app.cjs
  styles/
    tokens.css
    base.css
    layout.css
    components.css
    forms.css
    tables.css
    utilities.css
  navigation/
    registry.cjs
    router.cjs
    breadcrumbs.cjs
  components/
    app-header.cjs
    sidebar.cjs
    page-header.cjs
    breadcrumbs.cjs
    card.cjs
    form-field.cjs
    save-bar.cjs
    save-status.cjs
    unsaved-changes.cjs
    notification.cjs
  sections/
    <section-id>/
      index.cjs
      page.cjs
      styles.css
      pages/
~~~

Общие styles/ и components/ являются единственным источником оформления и общих UI-элементов. Локальный styles.css раздела может оформлять только уникальное содержимое, не меняя общие кнопки, поля, заголовки, карточки и дизайн-токены.

navigation/ содержит статический реестр и дерево маршрутов. Хлебные крошки вычисляются из метаданных активного маршрута. SaveBar размещается оболочкой в фиксированной общей зоне; её состояние привязано к черновику текущего раздела.

Фактический UI-каркас после фундаментального этапа:

~~~text
src/renderer/settings/
  index.html
  app.cjs
  navigation/
    registry.cjs
    router.cjs
    breadcrumbs.cjs
  components/
    save-bar.cjs
    unsaved-changes.cjs
    notification.cjs
  styles/
    tokens.css
    base.css
    layout.css
    components.css
    forms.css
    tables.css
  sections/
    proxy/
      page.cjs
~~~

Фактическое хранилище:

~~~text
src/settings/
  controller.cjs
  proxy-format.cjs
  proxy-store.cjs
~~~

Старый src/renderer/settings/navigation.cjs, settings.css и вложенные src/renderer/settings/proxy/* удаляются как неиспользуемые legacy-файлы. Вкладка настроек всё ещё загружается в одном iframe верхнего уровня браузерной оболочки; отдельный iframe на каждый раздел больше не используется.

В реестре пока активен только proxy. Windows CI 51165135706 подтвердил тесты, Electron UI, DPAPI-миграцию синтетического legacy-профиля и NSIS-сборку. Перед обновлением существующей установки необходимо проверить копию реального userData-профиля.
