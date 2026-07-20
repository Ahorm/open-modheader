# ModHeader — техническое задание на Chrome-расширение для управления HTTP-заголовками

> **Статус документа:** Ready for implementation  
> **Версия спецификации:** 1.0  
> **Целевая платформа:** Google Chrome / Chromium, Manifest V3  
> **Рабочее название продукта:** ModHeader  
> **Тип продукта:** privacy-first Chrome extension для разработчиков и QA-инженеров

---

## 1. Назначение документа

Этот документ является полным техническим заданием для генерации и реализации Chrome-расширения, которое позволяет создавать правила изменения HTTP request и response headers.

Документ должен использоваться как источник требований для нейросети или разработчика. Реализация должна соответствовать описанным здесь:

- продуктовым целям;
- функциональным требованиям;
- ограничениям Manifest V3;
- архитектуре;
- структуре интерфейса;
- модели данных;
- правилам безопасности и приватности;
- критериям приёмки.

Не следует добавлять функции, требующие передачи истории браузера, URL, заголовков или пользовательских правил на сторонний сервер.

---

## 2. Название и позиционирование

### 2.1. Рабочее название

**ModHeader**

Возможный подзаголовок:

> Privacy-first HTTP Header Editor for Chrome

### 2.2. Позиционирование

ModHeader — локальное Chrome-расширение для разработчиков, QA-инженеров и технических пользователей, позволяющее безопасно изменять HTTP-заголовки по правилам, привязанным к доменам, URL, типам ресурсов, HTTP-методам и вкладкам.

### 2.3. Правила использования рабочего названия

На этапе проектирования, разработки и внутреннего тестирования использовать название **ModHeader** во всех элементах интерфейса, manifest, документации, именах экспортируемых файлов и системных сообщениях.

До публичной публикации необходимо отдельно проверить:

- доступность названия в Chrome Web Store и других каталогах расширений;
- отсутствие конфликта с товарными знаками и действующими правообладателями;
- допустимость использования домена, логотипа и визуальной айдентики.

Пока юридическая проверка не завершена, продукт не должен заявлять, что он является официальным продолжением, обновлением или продуктом прежнего издателя ModHeader. Не копировать чужой логотип и фирменную графику; создать самостоятельную визуальную айдентику.

Допустимое описание рабочего продукта:

> ModHeader — privacy-first HTTP header editor for Chrome.

---

## 3. Проблема

Разработчикам и QA-инженерам регулярно требуется временно или постоянно изменять HTTP-заголовки браузера для:

- тестирования API;
- переключения окружений;
- добавления тестовых feature flags;
- проверки локализации;
- тестирования cache-control;
- добавления тестовых токенов;
- удаления cookies или других заголовков;
- проверки CORS-конфигураций;
- имитации запросов от разных клиентов;
- тестирования поведения сайта при различных request и response headers.

Стандартный интерфейс Chrome DevTools не предоставляет удобного постоянного редактора правил, применяемых автоматически к последующим запросам.

При этом расширение такого типа получает чувствительные полномочия. Поэтому продукт должен:

1. работать локально;
2. не собирать историю браузера;
3. не отправлять правила и значения заголовков на сервер;
4. запрашивать минимально необходимый доступ;
5. явно показывать, к каким сайтам применяются правила;
6. предупреждать пользователя о чувствительных заголовках;
7. быть построенным на Manifest V3 и `chrome.declarativeNetRequest`.

---

## 4. Цели продукта

### 4.1. Основная цель

Позволить пользователю за несколько секунд создать, включить и проверить правило изменения HTTP-заголовка для конкретного сайта или вкладки.

### 4.2. Продуктовые цели

1. Предоставить удобный интерфейс для операций `set`, `append` и `remove`.
2. Поддержать request и response headers.
3. Поддержать правила для домена, URL, метода запроса, типа ресурса и текущей вкладки.
4. Позволить группировать правила в профили.
5. Предоставить глобальную паузу и быстрые переключатели.
6. Сохранять данные локально без обязательной регистрации.
7. Поддержать импорт и экспорт правил в JSON.
8. Показывать понятные ошибки разрешений, конфликтов и несовместимых операций.
9. Работать без content scripts и без удалённого backend.
10. Соответствовать требованиям Chrome Web Store по единственной понятной цели, приватности и минимальным разрешениям.

### 4.3. Технические цели

- Manifest V3.
- TypeScript.
- React для popup и options page.
- Локальная сборка всех JavaScript-зависимостей.
- Отсутствие remotely hosted code.
- Использование `chrome.declarativeNetRequest` вместо блокирующего `webRequest`.
- Устойчивость к остановке extension service worker.
- Детерминированная компиляция пользовательских правил в DNR rules.
- Автоматическое восстановление состояния после обновления расширения.
- Покрытие критической логики unit и end-to-end тестами.

---

## 5. Не-цели

Первая версия расширения не должна:

- перехватывать или сохранять тело HTTP-запросов;
- становиться полноценным network inspector;
- дублировать Chrome DevTools Network;
- записывать историю посещённых сайтов;
- вести журнал всех сетевых запросов пользователя;
- отправлять телеметрию или аналитику;
- синхронизировать правила через собственный сервер;
- выполнять удалённый JavaScript;
- поддерживать пользовательские скрипты;
- подменять ответы сервера или содержимое страниц;
- работать как VPN или proxy;
- обещать полный обход CORS;
- хранить пароли или токены как полноценный password manager;
- автоматически включать правила на всех сайтах без явного разрешения пользователя;
- поддерживать Firefox и Safari в рамках MVP.

---

## 6. Целевая аудитория

### 6.1. Frontend-разработчик

Использует расширение для:

- включения feature flag через custom header;
- переключения backend environment;
- добавления locale header;
- отключения cache;
- локального тестирования API.

### 6.2. Backend-разработчик

Использует расширение для:

- тестирования авторизации;
- проверки reverse proxy headers;
- проверки поведения API при нестандартных заголовках;
- тестирования multi-tenant идентификаторов.

### 6.3. QA-инженер

Использует расширение для:

- хранения тестовых профилей;
- быстрого включения набора заголовков для стенда;
- тестирования разных ролей;
- воспроизводимых сценариев между членами команды.

### 6.4. Security-инженер

Использует расширение для:

- локального тестирования security headers;
- проверки поведения сайта при удалении или замене заголовков;
- воспроизводимых ручных тестов.

---

## 7. Основные пользовательские сценарии

### Сценарий 1. Добавить заголовок для домена

1. Пользователь открывает `https://app.example.com`.
2. Нажимает на иконку ModHeader.
3. Нажимает **Add rule for this site**.
4. Выбирает Request header.
5. Вводит:
   - Name: `X-Environment`
   - Operation: `Set`
   - Value: `staging`
6. Расширение запрашивает доступ к `https://*.example.com/*`, если он ещё не выдан.
7. Пользователь подтверждает доступ.
8. Правило становится активным.
9. Страница перезагружается по отдельной кнопке пользователя.

### Сценарий 2. Включить набор тестовых правил

1. Пользователь создаёт профиль `Staging QA`.
2. Добавляет в него несколько правил.
3. Открывает popup.
4. Включает профиль одним переключателем.
5. Все валидные правила профиля компилируются и применяются атомарно.

### Сценарий 3. Временный токен для текущей вкладки

1. Пользователь создаёт правило с `Authorization`.
2. Выбирает режим **Current tab — until tab is closed**.
3. Значение хранится только в session storage.
4. Правило создаётся как session DNR rule с `tabIds`.
5. После закрытия вкладки или перезапуска браузера правило исчезает.

### Сценарий 4. Изменить response header

1. Пользователь создаёт response rule.
2. Выбирает `Set` для `Access-Control-Allow-Origin`.
3. Ограничивает правило `http://localhost:*` или выбранным тестовым доменом.
4. Интерфейс показывает предупреждение, что изменение заголовка не гарантирует решение всех CORS-сценариев.
5. Правило применяется только после выдачи доступа к домену.

### Сценарий 5. Импортировать правила

1. Пользователь открывает Settings → Import / Export.
2. Загружает JSON-файл.
3. Расширение валидирует структуру и показывает preview.
4. Чувствительные значения по умолчанию не импортируются без дополнительного подтверждения.
5. Пользователь выбирает Merge или Replace.
6. После подтверждения данные сохраняются и правила перекомпилируются.

---

## 8. Объём MVP

MVP должен включать только функции, необходимые для полноценного и безопасного редактирования заголовков.

### 8.1. Обязательные функции MVP

- создание, редактирование, дублирование и удаление профилей;
- включение и выключение профиля;
- создание, редактирование, дублирование и удаление правил;
- request и response headers;
- операции `set`, `append`, `remove`;
- фильтр по домену или URL;
- фильтр по HTTP-методу;
- фильтр по типу ресурса;
- постоянный режим;
- режим текущей вкладки;
- глобальная пауза;
- выдача optional host permissions во время создания правила;
- локальное хранение;
- JSON import/export;
- проверка правила на тестовом URL;
- предупреждение о конфликтах;
- счётчик активных правил на badge;
- onboarding;
- светлая и тёмная темы;
- accessibility минимум WCAG AA для основных элементов;
- набор unit и end-to-end тестов;
- privacy policy без сбора данных.

### 8.2. Функции после MVP

- импорт из конкретных форматов других header extensions;
- командные shared profiles;
- экспорт в curl, fetch и Postman;
- DevTools panel;
- managed enterprise policies;
- cross-browser build;
- encrypted persistent secrets;
- rule templates marketplace;
- cloud sync как отдельный opt-in продукт;
- контекстное меню;
- горячие клавиши для профилей;
- schedule rules;
- environment variables внутри значений.

---

## 9. Функциональные требования

## 9.1. Глобальное состояние расширения

Расширение имеет глобальный режим:

- `enabled` — активные правила применяются;
- `paused` — все созданные расширением dynamic и session rules временно удаляются из DNR, но пользовательские настройки сохраняются.

При возврате в `enabled` правила должны быть заново скомпилированы из локальной модели данных.

Глобальная пауза должна быть доступна:

- в popup;
- на options page;
- через контекстное действие в интерфейсе расширения.

Иконка и badge должны визуально отражать паузу.

---

## 9.2. Профили

Профиль — логическая группа правил.

Каждый профиль имеет:

- уникальный UUID;
- название;
- необязательное описание;
- цветовой маркер;
- enabled/disabled;
- пользовательский порядок;
- приоритет;
- список правил;
- дату создания;
- дату изменения.

Действия с профилем:

- Create;
- Rename;
- Duplicate;
- Enable/Disable;
- Export;
- Delete;
- Move up/down или drag-and-drop;
- Enable only this profile;
- Disable all other profiles.

При удалении профиля показывать подтверждение с количеством правил.

---

## 9.3. Правила

Правило определяет:

1. где оно применяется;
2. какие запросы затрагивает;
3. какие заголовки изменяет;
4. как долго действует;
5. какой имеет приоритет.

Каждое правило имеет:

- UUID;
- связанный profileId;
- название;
- enabled/disabled;
- scope;
- условия;
- список операций над заголовками;
- приоритет;
- флаг sensitive;
- createdAt;
- updatedAt;
- lastCompilationError;
- source: `user`, `import`, `preset`.

Действия:

- Create;
- Edit;
- Duplicate;
- Enable/Disable;
- Move;
- Test;
- Export;
- Delete.

---

## 9.4. Тип заголовка

Каждая header modification относится к одному типу:

- `request`;
- `response`.

Один логический rule может содержать несколько request и response modifications при одинаковых условиях.

Пример:

- Set request `X-Test-User: admin`;
- Remove request `Cookie`;
- Set response `Cache-Control: no-store`.

---

## 9.5. Операции над заголовками

Поддерживаются:

### Set

Устанавливает новое значение заголовка и заменяет существующее значение.

Поля:

- Header name — обязательно;
- Header value — обязательно.

### Append

Добавляет значение к существующему заголовку.

Поля:

- Header name — обязательно;
- Header value — обязательно.

Операция должна быть доступна только для поддерживаемых Chrome заголовков. Для request headers использовать allowlist Chrome:

- `accept`
- `accept-encoding`
- `accept-language`
- `access-control-request-headers`
- `cache-control`
- `connection`
- `content-language`
- `cookie`
- `forwarded`
- `if-match`
- `if-none-match`
- `keep-alive`
- `range`
- `te`
- `trailer`
- `transfer-encoding`
- `upgrade`
- `user-agent`
- `via`
- `want-digest`
- `x-forwarded-for`

Сравнение для allowlist должно учитывать требование API к регистру. Внутренняя модель должна нормализовать имя для проверки, но compiler обязан выдавать допустимое значение.

### Remove

Удаляет все значения указанного заголовка.

Поля:

- Header name — обязательно;
- Value — скрыто и не используется.

---

## 9.6. Валидация заголовков

### Header name

- обязательно;
- trim по краям;
- запрещены CR и LF;
- запрещены пробелы;
- допускаются только символы HTTP token;
- максимальная внутренняя длина — 256 символов;
- сравнение конфликтов выполняется без учёта регистра.

Рекомендуемая регулярная проверка:

```text
^[!#$%&'*+.^_`|~0-9A-Za-z-]+$
```

### Header value

- обязательно для `set` и `append`;
- может быть пустой строкой только после явного подтверждения;
- запрещены `\r` и `\n`;
- максимальная внутренняя длина — 8192 символа;
- значение не должно логироваться в console в production build.

### Чувствительные заголовки

Следующие имена автоматически помечаются как sensitive:

- `authorization`;
- `proxy-authorization`;
- `cookie`;
- `set-cookie`;
- `x-api-key`;
- `api-key`;
- `x-auth-token`;
- `x-access-token`.

Для sensitive value:

- поле отображается как password input;
- есть кнопка временного раскрытия;
- значение не показывается в списке правил;
- значение исключается из экспорта по умолчанию;
- режим current-tab/session предлагается как рекомендуемый;
- перед постоянным сохранением показывается предупреждение;
- запрещено выводить значение в error messages.

Расширение должно явно сообщать: локальное extension storage не является защищённым password vault.

---

## 9.7. Условия применения правила

### 9.7.1. URL scope mode

Поддержать режимы:

1. **Current site**  
   Текущий origin без других поддоменов.

2. **Domain and subdomains**  
   Домен и все его поддомены.

3. **Exact URL prefix**  
   Полный origin и указанный path prefix.

4. **Custom URL filter**  
   Пользовательский DNR `urlFilter`.

5. **Regular expression**  
   Пользовательский `regexFilter`.

6. **All granted sites**  
   Все сайты, на которые пользователь явно выдал разрешение.

Для доменных режимов compiler должен использовать привязанные шаблоны, чтобы правило не совпадало с доменом внутри query string.

Примеры:

```text
||example.com/
|https://app.example.com/
```

Не использовать простой фильтр `example.com` для доменного match.

### 9.7.2. Include и exclude

Правило может иметь:

- include request domains;
- excluded request domains;
- initiator domains;
- excluded initiator domains.

В MVP UI может показывать только:

- Apply to URL/domain;
- Exclude domains;
- Advanced → Initiated by domains.

### 9.7.3. HTTP methods

Поддерживаемые значения:

- GET;
- POST;
- PUT;
- PATCH;
- DELETE;
- HEAD;
- OPTIONS;
- CONNECT;
- OTHER — для методов, которые DNR не перечисляет отдельно, включая TRACE.

По умолчанию выбраны все методы.

### 9.7.4. Resource types

Поддержать значения DNR:

- `main_frame`;
- `sub_frame`;
- `stylesheet`;
- `script`;
- `image`;
- `font`;
- `object`;
- `xmlhttprequest`;
- `ping`;
- `csp_report`;
- `media`;
- `websocket`;
- `webtransport`;
- `webbundle`;
- `other`.

UI-группы:

- Page navigation;
- API / Fetch / XHR;
- Scripts;
- Styles;
- Images and media;
- Fonts;
- WebSocket;
- Other.

По умолчанию выбраны все поддерживаемые resource types.

### 9.7.5. First-party / third-party

Advanced setting:

- All;
- First-party only;
- Third-party only.

Маппинг в `domainType`.

---

## 9.8. Scope и время жизни

### Persistent

- Правило сохраняется между перезапусками браузера.
- Компилируется в dynamic DNR rules.
- Настройки хранятся в `chrome.storage.local`.

### Browser session

- Правило действует до закрытия браузера или обновления расширения.
- Компилируется в session DNR rules.
- Секретное значение хранится в `chrome.storage.session`.

### Current tab

- Правило действует только для конкретной вкладки.
- Компилируется в session rule с `tabIds`.
- Удаляется при закрытии вкладки.
- После перезапуска браузера не восстанавливается.

### Current tab until manually disabled

Не поддерживать в MVP, поскольку tab ID не является стабильным между browser sessions.

---

## 9.9. Runtime host permissions

Расширение не должно запрашивать доступ ко всем сайтам без контекста при первой установке.

В `manifest.json` должны быть указаны:

```json
"optional_host_permissions": [
  "http://*/*",
  "https://*/*"
]
```

Когда пользователь создаёт или включает правило для нового домена:

1. compiler определяет необходимые origins;
2. permission service проверяет `chrome.permissions.contains()`;
3. при отсутствии доступа UI показывает объяснение;
4. запрос разрешения выполняется только после явного user gesture;
5. вызывается `chrome.permissions.request()`;
6. при отказе правило сохраняется, но получает состояние `permission_required`;
7. DNR rule не создаётся до выдачи доступа.

Для правила на текущей странице предлагать минимальный origin, например:

```text
https://app.example.com/*
```

Для режима domain and subdomains:

```text
https://*.example.com/*
http://*.example.com/*
```

HTTP-доступ запрашивать только если пользователь выбрал HTTP или both schemes.

---

## 9.10. Проверка правила

В редакторе должна быть вкладка **Test**.

Поля:

- Test URL;
- HTTP method;
- Resource type;
- Initiator URL — optional;
- Tab scope simulation — optional.

Результат:

- Matched / Not matched;
- список совпавших логических правил;
- скомпилированный DNR rule preview;
- итоговые предполагаемые операции;
- предупреждение о конфликте;
- предупреждение об отсутствующем permission.

Для проверки использовать:

- собственный pure matcher для UX preview;
- `chrome.declarativeNetRequest.testMatchOutcome()` для финальной проверки там, где API доступен.

Нельзя отправлять тестовый URL на сервер.

---

## 9.11. Конфликты правил

Конфликт возникает, когда два активных правила:

- совпадают по области применения;
- модифицируют один и тот же header;
- имеют несовместимые операции;
- имеют одинаковый или неоднозначный приоритет.

Примеры:

- правило A: Set `X-Env=staging`;
- правило B: Set `X-Env=production`;

Или:

- правило A: Remove `Cookie`;
- правило B: Append `Cookie=test=1`.

Интерфейс должен:

- показывать warning badge;
- объяснять, какое правило имеет более высокий приоритет;
- предлагать изменить priority;
- позволять открыть конфликтующее правило;
- никогда не изменять приоритет автоматически без подтверждения.

Правила должны всегда компилироваться с явным `priority`.

### Политика приоритетов

- Более высокий number означает более высокий priority.
- Диапазон пользовательского priority: 1–100.
- Профиль имеет base priority: 1–100.
- Итоговый DNR priority:

```text
(profilePriority * 1000) + rulePriority
```

При одинаковом итоговом priority compiler должен использовать стабильный tie-breaker и показывать предупреждение. Рекомендуется автоматически назначать уникальный `rulePriority` при создании, но разрешать ручное редактирование.

---

## 9.12. Готовые шаблоны

MVP может включать встроенные presets, но каждый preset должен создавать обычное редактируемое правило.

Обязательные presets:

1. **Disable cache**
   - Request: Set `Cache-Control: no-cache`
   - Request: Set `Pragma: no-cache`

2. **Set language**
   - Request: Set `Accept-Language`

3. **Feature flag**
   - Request: Set custom `X-Feature-Flag`

4. **Test authorization**
   - Request: Set `Authorization`
   - Session-only по умолчанию

5. **Remove cookies**
   - Request: Remove `Cookie`

6. **Local CORS test**
   - Response: Set `Access-Control-Allow-Origin`
   - Response: Set `Access-Control-Allow-Headers`
   - Показывать заметное предупреждение: preset не гарантирует корректность preflight, credentials и server-side CORS behavior.

Presets не должны автоматически включаться без просмотра и подтверждения.

---

## 9.13. Импорт и экспорт

### Собственный формат

Файл:

```text
modheader-export.json
```

Корневая структура:

```json
{
  "format": "modheader",
  "formatVersion": 1,
  "exportedAt": "2026-07-18T12:00:00.000Z",
  "appVersion": "0.1.0",
  "containsSecrets": false,
  "profiles": []
}
```

### Export options

- Export selected profile;
- Export all profiles;
- Include disabled rules;
- Include sensitive values — выключено по умолчанию;
- Pretty JSON — включено по умолчанию.

### Import flow

1. Выбор файла или вставка JSON.
2. Проверка размера.
3. Parse без `eval`.
4. Schema validation.
5. Санитизация строк.
6. Preview:
   - profiles;
   - rules;
   - sensitive values;
   - conflicts;
   - required permissions.
7. Выбор:
   - Merge;
   - Replace all;
   - Import as disabled.
8. Подтверждение.
9. Сохранение.
10. Компиляция.

### Ограничения импорта

- максимальный размер файла MVP: 2 MB;
- максимальное количество profiles: 1000;
- максимальное количество logical rules: 4000;
- неизвестные поля игнорируются;
- неизвестные operation types отклоняются;
- HTML в названиях должен отображаться как plain text;
- JavaScript и URL actions не поддерживаются.

### Импорт из других расширений

В MVP предусмотреть интерфейс адаптеров:

```ts
interface ImportAdapter {
  id: string;
  canHandle(input: unknown): boolean;
  parse(input: unknown): ImportResult;
}
```

Первый релиз может содержать только `ModHeaderNativeImportAdapter` и `GenericHeaderRulesAdapter`.

Адаптер импорта из legacy-версий ModHeader (`LegacyModHeaderImportAdapter`) реализовать отдельной задачей после получения примеров экспортируемых файлов и проверки совместимости формата.

---

## 9.14. Badge и иконка

Badge показывает количество активных логических правил, потенциально применимых к текущей вкладке.

Состояния:

- пустой badge — нет активных правил;
- число `1–99` — количество правил;
- `99+` — более 99;
- `Ⅱ` или `PAUSE` не использовать из-за ограниченного пространства;
- при паузе badge показывает `OFF`;
- при ошибке permission показывает `!`.

Badge не должен строиться на сборе истории запросов. Расчёт выполняется по URL текущей активной вкладки и локальной модели правил.

---

## 10. Интерфейс

## 10.1. Общие принципы UI

- Интерфейс ориентирован на desktop Chrome.
- UI должен быть быстрым, компактным и понятным техническому пользователю.
- Все опасные действия имеют пояснение.
- Значения sensitive headers маскируются.
- Нельзя использовать dark patterns при запросе permissions.
- Все иконки должны иметь доступные labels.
- Все основные действия доступны с клавиатуры.
- Цвет не должен быть единственным индикатором состояния.
- Ошибки должны содержать конкретный способ исправления.

### Визуальный стиль

- нейтральный developer-tool стиль;
- без копирования ModHeader;
- радиус элементов 8–10 px;
- системный или bundled open-source font;
- светлая и тёмная темы;
- высокая плотность информации на options page;
- popup без горизонтального scroll.

---

## 10.2. Popup

### Размер

Рекомендуемый размер:

```text
width: 380px
min-height: 480px
max-height: 600px
```

При переполнении прокручивается только центральная область.

### Структура popup

```text
┌──────────────────────────────────────┐
│ ModHeader                    [ON/OFF] │
│ app.example.com                      │
├──────────────────────────────────────┤
│ Site access                          │
│ ● Allowed for this site              │
│ [Manage access]                      │
├──────────────────────────────────────┤
│ Active profiles                      │
│ [✓] Staging QA                 4     │
│ [ ] No cache                   2     │
│ [✓] Locale DE                  1     │
├──────────────────────────────────────┤
│ Rules for this site                  │
│ [✓] X-Environment = staging          │
│ [✓] Remove Cookie                    │
│ [ ] Authorization ••••••••           │
├──────────────────────────────────────┤
│ [+ Add rule for this site]           │
│ [Open rule manager]        [Settings]│
└──────────────────────────────────────┘
```

### Popup header

Содержит:

- логотип;
- название;
- global enabled toggle;
- состояние ошибки при наличии.

### Current site block

Показывает:

- hostname;
- scheme;
- статус permission;
- количество подходящих rules;
- кнопки:
  - Grant access;
  - Manage access;
  - Add rule for this site.

Для `chrome://`, Chrome Web Store, `file://` и других неподдерживаемых страниц показывать:

> Header rules are unavailable on this browser page.

### Active profiles

- максимум 5 профилей;
- остальные доступны через View all;
- toggle не должен закрывать popup;
- изменение сразу запускает compiler;
- рядом отображается количество enabled rules.

### Rules for this site

Показывать только потенциально совпадающие правила.

Строка правила:

- toggle;
- название;
- краткое описание первой операции;
- scope icon;
- warning icon;
- menu: Edit, Duplicate, Delete.

### Quick add

Кнопка открывает compact rule form:

- Request / Response;
- Set / Append / Remove;
- Header name;
- Value;
- Apply to current origin / domain;
- Persistent / Current tab;
- Save.

Advanced conditions редактируются на options page.

---

## 10.3. Options page / Rule manager

### Layout

```text
┌──────────────────────────────────────────────────────────────────────┐
│ ModHeader  [Search rules…]                     [Paused] [Import] [+] │
├──────────────────┬───────────────────────────────────────────────────┤
│ Profiles         │ Staging QA                              [Enabled] │
│                  │ 4 enabled rules                                  │
│ ● Staging QA     ├───────────────────────────────────────────────────┤
│ ○ Production     │ Filters: [All] [Request] [Response] [Warnings]   │
│ ○ No cache       ├───────────────────────────────────────────────────┤
│                  │ ✓ API environment        request   example.com    │
│ + New profile    │ ✓ Remove cookies         request   example.com    │
│                  │ ! Local CORS             response  localhost      │
│                  │ ○ Temporary token        request   current tab    │
│                  │                                                   │
│ Settings         │                         [+ Add rule]              │
└──────────────────┴───────────────────────────────────────────────────┘
```

### Левая панель

Содержит:

- All rules;
- Warnings;
- профили;
- New profile;
- Templates;
- Import / Export;
- Settings;
- Privacy.

### Верхняя панель

- глобальный поиск;
- global pause;
- import;
- Add rule;
- theme switch;
- help menu.

### Rule list

Колонки:

- enabled;
- rule name;
- request/response;
- operations summary;
- domain / URL scope;
- lifetime;
- priority;
- status;
- actions.

Поддержать:

- сортировку;
- фильтры;
- multiselect;
- batch enable/disable;
- batch move to profile;
- batch delete с подтверждением.

---

## 10.4. Rule editor

Rule editor открывается как отдельная страница внутри options page или как wide drawer не уже 640 px.

### Section A. Basic information

- Rule name;
- Profile;
- Enabled;
- Priority;
- Optional description.

### Section B. Apply to

- URL mode;
- URL/domain input;
- scheme selector;
- include subdomains;
- exclusions;
- permission status;
- Grant access button.

### Section C. Request matching

- HTTP methods;
- resource types;
- first/third-party;
- initiator domains;
- exclusions.

### Section D. Header modifications

Таблица:

```text
Type      Operation   Header name          Value                 Actions
Request   Set         X-Environment        staging               Remove
Request   Remove      Cookie               —                     Remove
Response  Set         Cache-Control        no-store              Remove
```

Кнопка:

```text
+ Add header modification
```

При выборе sensitive header автоматически показывать security notice.

### Section E. Lifetime

Radio group:

- Persistent;
- Until browser closes;
- Current tab only.

Если выбран current tab, показать вкладку и URL, к которым будет привязан rule.

### Section F. Test

- Test URL;
- Test button;
- Match result;
- compiled DNR preview;
- conflicts;
- required permissions.

### Footer

- Cancel;
- Save as disabled;
- Save and enable.

Кнопка Save and enable недоступна при blocking validation errors.

---

## 10.5. Onboarding

### Экран 1. Purpose

Заголовок:

> Modify HTTP headers without sending browsing data anywhere.

Текст:

- rules are stored locally;
- no account required;
- access is requested only for sites selected by the user.

Кнопка:

> Create first rule

### Экран 2. Permission explanation

Объяснить:

- почему нужен доступ к сайту;
- что доступ выдаётся браузером;
- что пользователь может отозвать его;
- что расширение не отправляет URL на сервер.

Не запрашивать broad host permission автоматически на onboarding.

### Экран 3. First rule

Запустить guided quick-add для текущего сайта.

---

## 10.6. Settings

Настройки MVP:

- Theme: System / Light / Dark;
- Default new rule scope;
- Default URL mode;
- Confirm before saving sensitive values;
- Automatically reload tab after saving — default OFF;
- Badge mode: Rules / Off;
- Export sensitive values by default — всегда OFF и не может сохраняться как ON;
- Reset extension;
- View granted site access;
- Remove all session rules;
- Privacy information;
- App version.

---

## 10.7. Состояния ошибок

### Permission required

> This rule is saved but cannot run until ModHeader receives access to `https://api.example.com/*`.

Кнопка:

> Grant access

### Invalid regex

> Chrome cannot compile this regular expression. Simplify it or use a URL filter.

### Unsupported append

> Chrome only supports Append for a limited set of request headers. Use Set or choose a supported header.

### Rule quota

> Chrome’s dynamic rule limit has been reached. Disable or merge rules before enabling this profile.

### Unsupported page

> Chrome does not allow extensions to modify requests on this browser page.

### Compiler error

Показывать:

- понятный summary;
- logical rule name;
- sanitized API error;
- Retry;
- Open rule.

Не показывать sensitive values.

---

## 11. Архитектура

## 11.1. Общая схема

```text
Popup React UI ─────────────┐
                            │ runtime messages
Options React UI ───────────┼────────────────────┐
                            │                    │
                            ▼                    ▼
                    Service Worker       chrome.storage
                            │             local/session
                            │
                            ▼
                    Rule Compiler
                            │
             ┌──────────────┴──────────────┐
             ▼                             ▼
   DNR Dynamic Rules              DNR Session Rules
   persistent profiles            tab/session rules
```

### Основные компоненты

1. **Popup UI** — быстрый контроль.
2. **Options UI** — полный редактор.
3. **Service worker** — orchestration, permissions, compilation.
4. **Storage repository** — локальная модель данных.
5. **Rule compiler** — преобразование logical rules в DNR.
6. **Permission service** — проверка и запрос host access.
7. **Conflict detector** — поиск неоднозначных правил.
8. **Import/export service** — schema validation и sanitization.
9. **Rule tester** — локальная проверка и DNR test API.

---

## 11.2. Технологический стек

Рекомендуемый стек:

- TypeScript с `strict: true`;
- React;
- Vite;
- CSS Modules или локально собранный utility CSS;
- Zustand, Redux Toolkit или собственный lightweight store;
- Zod или эквивалент для runtime schema validation;
- Vitest для unit tests;
- Playwright или Puppeteer для extension E2E;
- ESLint;
- Prettier.

Требования:

- все зависимости bundled в extension package;
- запрещены CDN scripts;
- запрещены `eval`, `new Function` и выполнение строк как кода;
- production build не содержит source maps с secrets;
- framework не должен требовать backend runtime.

Если code generator выбирает другой frontend stack, он обязан сохранить архитектурные и security-требования.

---

## 11.3. Структура проекта

```text
modheader/
├── public/
│   ├── icons/
│   │   ├── icon-16.png
│   │   ├── icon-32.png
│   │   ├── icon-48.png
│   │   └── icon-128.png
│   └── manifest.json
├── src/
│   ├── background/
│   │   ├── service-worker.ts
│   │   ├── message-router.ts
│   │   └── lifecycle.ts
│   ├── core/
│   │   ├── types.ts
│   │   ├── constants.ts
│   │   ├── result.ts
│   │   └── errors.ts
│   ├── rules/
│   │   ├── compiler.ts
│   │   ├── dnr-id-registry.ts
│   │   ├── validator.ts
│   │   ├── matcher.ts
│   │   ├── conflict-detector.ts
│   │   ├── priority.ts
│   │   └── presets.ts
│   ├── permissions/
│   │   ├── permission-service.ts
│   │   └── origin-builder.ts
│   ├── storage/
│   │   ├── repository.ts
│   │   ├── migrations.ts
│   │   ├── local-store.ts
│   │   └── session-store.ts
│   ├── import-export/
│   │   ├── schema.ts
│   │   ├── exporter.ts
│   │   ├── importer.ts
│   │   └── adapters/
│   │       ├── modheader-native.ts
│   │       └── generic.ts
│   ├── popup/
│   │   ├── index.html
│   │   ├── main.tsx
│   │   ├── PopupApp.tsx
│   │   └── components/
│   ├── options/
│   │   ├── index.html
│   │   ├── main.tsx
│   │   ├── OptionsApp.tsx
│   │   ├── routes/
│   │   └── components/
│   ├── shared/
│   │   ├── components/
│   │   ├── hooks/
│   │   ├── theme/
│   │   └── utils/
│   └── i18n/
│       ├── en.ts
│       └── ru.ts
├── tests/
│   ├── unit/
│   ├── integration/
│   ├── e2e/
│   └── fixtures/
├── package.json
├── tsconfig.json
├── vite.config.ts
├── eslint.config.js
├── README.md
├── PRIVACY.md
└── LICENSE
```

---

## 11.4. Manifest

Рекомендуемый `manifest.json`:

```json
{
  "manifest_version": 3,
  "name": "ModHeader",
  "short_name": "ModHeader",
  "version": "0.1.0",
  "description": "Create local rules to set, append, or remove HTTP request and response headers.",
  "minimum_chrome_version": "120",
  "permissions": [
    "storage",
    "activeTab",
    "declarativeNetRequestWithHostAccess"
  ],
  "optional_host_permissions": [
    "http://*/*",
    "https://*/*"
  ],
  "background": {
    "service_worker": "service-worker.js",
    "type": "module"
  },
  "action": {
    "default_title": "ModHeader",
    "default_popup": "popup.html",
    "default_icon": {
      "16": "icons/icon-16.png",
      "32": "icons/icon-32.png",
      "48": "icons/icon-48.png",
      "128": "icons/icon-128.png"
    }
  },
  "options_page": "options.html",
  "icons": {
    "16": "icons/icon-16.png",
    "32": "icons/icon-32.png",
    "48": "icons/icon-48.png",
    "128": "icons/icon-128.png"
  },
  "content_security_policy": {
    "extension_pages": "script-src 'self'; object-src 'self'"
  }
}
```

### Manifest requirements

- Не добавлять `<all_urls>` в required `host_permissions`.
- Не добавлять `tabs`, если реализация может работать с `activeTab` и доступными tab APIs без него.
- Не добавлять `webRequest` или `webRequestBlocking`.
- Не добавлять `scripting`, если отсутствует content script feature.
- Не добавлять `unlimitedStorage` для MVP.
- Не добавлять `declarativeNetRequestFeedback` в production manifest.
- Для debug build разрешается отдельный manifest overlay с `declarativeNetRequestFeedback`.

---

## 11.5. Service worker

Service worker является event-driven coordinator и не должен хранить критическое состояние только в глобальных переменных.

Обязанности:

- обработка `runtime.onInstalled`;
- schema migration;
- восстановление DNR rules;
- обработка сообщений popup/options;
- permission checks;
- compile/apply rules;
- обновление badge;
- очистка tab-scoped rules;
- обработка `storage.onChanged`;
- выдача sanitised error responses.

### Lifecycle requirements

- Любая операция должна быть идемпотентной.
- После неожиданной остановки worker следующая операция должна восстановиться из storage.
- Не использовать таймеры как единственный источник истины.
- Не рассчитывать на долгоживущие in-memory connections.
- Длительные операции разбивать на короткие async steps.

### Initialization

На `runtime.onInstalled`:

1. прочитать state;
2. выполнить migrations;
3. создать default profile при first install;
4. очистить неизвестные session bindings после update;
5. вызвать `reconcileDnrState()`;
6. обновить badge.

На `runtime.onStartup`:

1. прочитать state;
2. reconcile persistent dynamic rules;
3. удалить устаревшие session references;
4. обновить badge.

---

## 11.6. Source of truth

`chrome.storage.local` хранит логическую конфигурацию.

DNR dynamic/session rules являются производным runtime state.

При расхождении:

- логическая модель в storage считается источником истины;
- compiler пересоздаёт DNR rules;
- ошибки сохраняются в rule status, но не повреждают исходный rule.

Нельзя строить UI, читая только DNR rules: они не содержат пользовательские названия, описание, цвет, source и другие поля.

---

## 11.7. Storage strategy

### `chrome.storage.local`

Хранить:

- schemaVersion;
- settings;
- profiles;
- rules;
- persistent non-sensitive values;
- DNR ID registry;
- permission-related metadata;
- migration history.

### `chrome.storage.session`

Хранить:

- temporary sensitive values;
- current-tab rule bindings;
- transient UI state при необходимости;
- temporary compilation results.

### `chrome.storage.sync`

Не использовать в MVP.

Причины:

- маленькая квота;
- риск синхронизации sensitive values;
- privacy-first позиционирование;
- конфликты между устройствами.

---

## 11.8. Модель данных

```ts
export type ExtensionMode = 'enabled' | 'paused';
export type ThemeMode = 'system' | 'light' | 'dark';
export type RuleScope = 'persistent' | 'browser_session' | 'current_tab';
export type HeaderTarget = 'request' | 'response';
export type HeaderOperation = 'set' | 'append' | 'remove';
export type UrlMatchMode =
  | 'current_origin'
  | 'domain_subdomains'
  | 'exact_prefix'
  | 'url_filter'
  | 'regex';

export interface ExtensionState {
  schemaVersion: number;
  mode: ExtensionMode;
  settings: ExtensionSettings;
  profiles: Profile[];
  rules: HeaderRule[];
  dnrIdRegistry: Record<string, number[]>;
  createdAt: string;
  updatedAt: string;
}

export interface ExtensionSettings {
  theme: ThemeMode;
  defaultScope: RuleScope;
  defaultUrlMatchMode: UrlMatchMode;
  confirmPersistentSecrets: boolean;
  autoReloadAfterSave: boolean;
  badgeMode: 'rules' | 'off';
  locale: 'en' | 'ru';
}

export interface Profile {
  id: string;
  name: string;
  description?: string;
  color: string;
  enabled: boolean;
  priority: number;
  sortOrder: number;
  createdAt: string;
  updatedAt: string;
}

export interface HeaderRule {
  id: string;
  profileId: string;
  name: string;
  description?: string;
  enabled: boolean;
  priority: number;
  scope: RuleScope;
  tabBinding?: TabBinding;
  condition: RuleCondition;
  modifications: HeaderModification[];
  source: 'user' | 'import' | 'preset';
  status: RuleStatus;
  createdAt: string;
  updatedAt: string;
}

export interface TabBinding {
  tabId: number;
  windowId?: number;
  originAtCreation: string;
}

export interface RuleCondition {
  urlMatchMode: UrlMatchMode;
  urlValue: string;
  schemes: Array<'http' | 'https'>;
  includeSubdomains: boolean;
  excludedRequestDomains: string[];
  initiatorDomains: string[];
  excludedInitiatorDomains: string[];
  requestMethods: string[];
  resourceTypes: string[];
  domainType: 'all' | 'firstParty' | 'thirdParty';
}

export interface HeaderModification {
  id: string;
  target: HeaderTarget;
  operation: HeaderOperation;
  header: string;
  value?: string;
  sensitive: boolean;
  valueStorage: 'local' | 'session';
}

export interface RuleStatus {
  state:
    | 'ready'
    | 'disabled'
    | 'permission_required'
    | 'invalid'
    | 'conflict'
    | 'compile_error';
  messages: StatusMessage[];
  lastCompiledAt?: string;
}

export interface StatusMessage {
  code: string;
  severity: 'info' | 'warning' | 'error';
  message: string;
  relatedRuleIds?: string[];
}
```

### Separate session secret store

```ts
export interface SessionSecretStore {
  values: Record<string, string>;
}
```

Ключ значения:

```text
ruleId:modificationId
```

Persistent sensitive values не должны попадать в обычный export без явного подтверждения.

---

## 11.9. Rule compiler

### Input

- ExtensionState;
- session secret store;
- granted permissions;
- active tab information;
- Chrome feature capabilities.

### Output

```ts
export interface CompilationResult {
  dynamicRules: chrome.declarativeNetRequest.Rule[];
  sessionRules: chrome.declarativeNetRequest.Rule[];
  statuses: Record<string, RuleStatus>;
  warnings: CompilerWarning[];
}
```

### Compiler pipeline

1. Filter global mode.
2. Filter enabled profiles.
3. Filter enabled rules.
4. Validate logical rule.
5. Resolve sensitive values.
6. Resolve required origins.
7. Verify permissions.
8. Normalize conditions.
9. Normalize header names.
10. Validate append allowlist.
11. Detect conflicts.
12. Assign deterministic DNR IDs.
13. Calculate explicit DNR priority.
14. Produce dynamic or session rules.
15. Validate regex support.
16. Enforce quotas.
17. Atomically reconcile Chrome DNR state.
18. Persist sanitised statuses.

### DNR rule example

```json
{
  "id": 12001,
  "priority": 50042,
  "action": {
    "type": "modifyHeaders",
    "requestHeaders": [
      {
        "header": "x-environment",
        "operation": "set",
        "value": "staging"
      }
    ]
  },
  "condition": {
    "urlFilter": "||example.com/",
    "resourceTypes": [
      "main_frame",
      "sub_frame",
      "xmlhttprequest"
    ],
    "requestMethods": ["get", "post"]
  }
}
```

### Dynamic reconciliation

Использовать атомарный update:

1. `getDynamicRules()`;
2. определить все rule IDs, управляемые ModHeader;
3. вызвать `updateDynamicRules({ removeRuleIds, addRules })`;
4. при ошибке сохранить старый state и вернуть compile error;
5. не выполнять по одному API update на каждую строку UI.

То же правило применяется к session rules.

### DNR ID registry

DNR ID должен быть положительным уникальным integer.

Рекомендуемая стратегия:

- хранить mapping logical rule UUID → массив DNR IDs;
- allocator выдаёт последовательные IDs из диапазона, например начиная с 10 000;
- IDs не переиспользуются в рамках одной транзакции;
- при удалении logical rule mapping очищается;
- registry восстанавливается при migration;
- collision проверяется перед apply.

Не использовать только `hash(uuid) % N` без collision handling.

---

## 11.10. Regex validation

Перед сохранением или включением regex rule:

1. проверить непустое значение;
2. проверить отсутствие опасно большой строки;
3. вызвать `chrome.declarativeNetRequest.isRegexSupported()`;
4. показать `reason`, если regex не поддержан;
5. не пытаться эмулировать произвольные regex через JavaScript network interception.

Внутренний лимит длины regex для MVP: 1024 символа.

---

## 11.11. Quota management

Compiler должен учитывать:

- session rules limit;
- dynamic rules limit;
- unsafe dynamic rules limit для `modifyHeaders`;
- regex rules limit;
- возможные API errors при обновлении.

Практическое ограничение ModHeader MVP:

- не более 4000 одновременно включённых logical modify-header rules;
- не более 900 regex rules;
- UI предупреждает при 80% внутреннего лимита;
- импорт больших наборов разрешён только как disabled.

Внутренние лимиты намеренно ниже browser quota, чтобы оставить запас для compiler expansion и различий версий Chrome.

---

## 11.12. Message protocol

Все сообщения должны иметь versioned typed envelope.

```ts
export interface ExtensionMessage<TType extends string, TPayload> {
  version: 1;
  requestId: string;
  type: TType;
  payload: TPayload;
}

export interface ExtensionResponse<T> {
  requestId: string;
  ok: boolean;
  data?: T;
  error?: {
    code: string;
    message: string;
    details?: unknown;
  };
}
```

Примеры message types:

- `STATE_GET`;
- `PROFILE_CREATE`;
- `PROFILE_UPDATE`;
- `PROFILE_DELETE`;
- `RULE_CREATE`;
- `RULE_UPDATE`;
- `RULE_DELETE`;
- `RULE_TEST`;
- `RULES_RECOMPILE`;
- `EXTENSION_PAUSE`;
- `EXTENSION_RESUME`;
- `PERMISSION_CHECK`;
- `PERMISSION_REQUEST`;
- `IMPORT_PREVIEW`;
- `IMPORT_COMMIT`;
- `EXPORT_CREATE`;
- `TAB_CONTEXT_GET`.

Service worker обязан валидировать payload каждого сообщения.

---

## 11.13. Error model

Внутренние error codes:

```text
ERR_VALIDATION
ERR_PERMISSION_REQUIRED
ERR_PERMISSION_DENIED
ERR_DNR_COMPILE
ERR_DNR_QUOTA
ERR_DNR_REGEX_UNSUPPORTED
ERR_STORAGE_READ
ERR_STORAGE_WRITE
ERR_IMPORT_INVALID
ERR_IMPORT_TOO_LARGE
ERR_SECRET_MISSING
ERR_TAB_NOT_FOUND
ERR_UNSUPPORTED_URL
ERR_CONFLICT
```

UI получает безопасное сообщение без stack trace и без sensitive values.

Stack trace допускается только в development build.

---

## 12. Безопасность

## 12.1. Privacy by design

Обязательные правила:

- отсутствует backend;
- отсутствует account system;
- отсутствует analytics SDK;
- отсутствуют ad SDK;
- отсутствуют remote fonts;
- отсутствуют remote scripts;
- URL текущей вкладки используется только локально;
- история браузера не читается;
- содержимое страниц не читается;
- content scripts отсутствуют;
- тела запросов не читаются;
- список реально совершённых запросов не сохраняется;
- данные не продаются и не передаются третьим лицам.

---

## 12.2. Permission minimization

Required permissions:

- `storage`;
- `activeTab`;
- `declarativeNetRequestWithHostAccess`.

Host permissions:

- optional;
- запрашиваются по user gesture;
- максимально узкие;
- должны быть объяснены до browser prompt.

Нельзя запрашивать разрешения «на будущее».

---

## 12.3. Remote code

Запрещено:

- загружать JavaScript с CDN;
- выполнять код из remote configuration;
- использовать `eval`;
- использовать `new Function`;
- импортировать remote modules;
- выполнять пользовательские scripts;
- обновлять функциональность вне Chrome Web Store package.

Удалённые данные допустимы только в будущих явно определённых функциях и не должны содержать executable logic. В MVP внешние network calls отсутствуют полностью.

---

## 12.4. Import security

- JSON parse only;
- no YAML в MVP;
- no prototype merge;
- использовать safe object construction;
- блокировать `__proto__`, `constructor`, `prototype` как специальные keys;
- максимальный input size;
- runtime schema validation;
- HTML escape при выводе;
- не доверять imported UUID и DNR IDs;
- генерировать новые внутренние DNR IDs;
- imported profiles по умолчанию disabled при наличии warnings;
- sensitive values требуют отдельного подтверждения.

---

## 12.5. Header injection protection

- CR/LF запрещены в names и values;
- ограничена длина;
- имена проверяются как HTTP token;
- operation строго enum;
- target строго enum;
- resource types строго allowlist;
- methods строго allowlist;
- URL filter не используется как JavaScript regex;
- regex проверяется Chrome API.

---

## 12.6. Sensitive value handling

- не логировать;
- не отображать в списке;
- не добавлять в error details;
- не включать в crash report;
- не включать в export по умолчанию;
- copy action требует явного клика;
- clipboard success message не содержит value;
- session storage предпочтителен;
- при удалении rule удалить session secret;
- при global reset удалить local и session storage, dynamic и session rules.

---

## 12.7. Threat model

### Угроза: скрытый сбор browsing activity

Меры:

- нет content scripts;
- нет webRequest logging;
- нет backend;
- открытый исходный код рекомендуется;
- privacy policy описывает отсутствие collection;
- network audit production build должен показывать отсутствие внешних запросов.

### Угроза: утечка API token через export

Меры:

- sensitive detection;
- exclude by default;
- подтверждение;
- export metadata `containsSecrets`;
- warning banner.

### Угроза: слишком широкое правило

Меры:

- preview scope;
- broad scope warning;
- permission request отдельно;
- dangerous header warning;
- summary перед enable.

### Угроза: вредоносный import

Меры:

- schema validation;
- size limit;
- sanitization;
- disabled import on warnings;
- no executable fields.

### Угроза: конфликт правил

Меры:

- explicit priority;
- conflict detector;
- test tool;
- atomic updates;
- visible warning.

---

## 13. Privacy policy — обязательное содержание

Файл `PRIVACY.md` и публичная privacy policy должны сообщать:

1. ModHeader не собирает и не продаёт пользовательские данные.
2. ModHeader не передаёт browsing history, URL, headers или rules разработчику.
3. Rules и settings сохраняются локально средствами Chrome storage.
4. Temporary rules могут храниться в session storage до закрытия браузера.
5. Расширение запрашивает доступ только к сайтам, для которых пользователь создаёт rules.
6. Пользователь может отозвать permissions через настройки Chrome.
7. Расширение не содержит analytics и ads.
8. Импорт и экспорт выполняются локально.
9. Если в будущей версии изменится data practice, потребуется явное раскрытие и обновление policy.

Рекомендуемая краткая формулировка:

> ModHeader processes rule configuration locally on the user’s device. It does not collect, transmit, sell, or share browsing history, visited URLs, HTTP headers, rule values, or authentication tokens. Site access is requested only when the user creates a rule for a site.

---

## 14. Производительность

Цели:

- popup interactive менее чем за 300 ms после открытия на типичном устройстве;
- options page interactive менее чем за 1000 ms для 500 rules;
- toggle profile visual response менее чем за 100 ms;
- DNR reconciliation для 1000 rules желательно менее 500 ms;
- поиск по 4000 rules без заметной задержки;
- не выполнять полный compile при каждом keystroke;
- compile после Save, toggle или import commit;
- использовать debounce только для preview и search;
- не держать service worker активным без необходимости.

Оптимизации:

- memoized selectors;
- виртуализация списка при >500 rows;
- batch storage writes;
- atomic DNR updates;
- lazy load options routes;
- не загружать options bundle в popup.

---

## 15. Accessibility

Обязательные требования:

- keyboard navigation;
- видимый focus state;
- корректные `<label>`;
- `aria-label` для icon buttons;
- toggle имеет текстовое состояние;
- error messages связаны с полями;
- contrast не ниже WCAG AA для обычного текста;
- zoom до 200% не ломает основной flow;
- screen reader объявляет результат Save и permission request;
- drag-and-drop имеет кнопочную альтернативу;
- sensitive reveal имеет доступное название.

---

## 16. Локализация

MVP-языки:

- English — основной язык Chrome Web Store;
- Russian — дополнительный.

Требования:

- UI strings не хардкодить в компонентах;
- даты форматировать через `Intl`;
- hostname и header values не переводить;
- error codes отделить от display text;
- layout должен выдерживать строки на 30% длиннее английских.

---

## 17. Логирование

### Production

Разрешено логировать только:

- event name без URL;
- sanitized error code;
- rule count;
- timing;
- app lifecycle event.

Но по умолчанию production console logging должен быть минимальным.

Запрещено логировать:

- full URL;
- query parameters;
- header names вместе с sensitive values;
- любые header values;
- imported JSON;
- tokens;
- cookies;
- browsing events.

### Development

Debug logs доступны через build flag и не должны попадать в release package.

---

## 18. Тестирование

## 18.1. Unit tests

Обязательно покрыть:

- header name validation;
- CR/LF rejection;
- sensitive header detection;
- URL filter generation;
- domain anchoring;
- regex validation wrapper;
- priority calculation;
- DNR ID allocation;
- compiler output;
- persistent/session split;
- tabId condition;
- append allowlist;
- conflict detection;
- import schema;
- import sanitization;
- secret exclusion from export;
- migrations;
- permission origin builder.

Цель coverage для core logic: не менее 85% statements и branches.

---

## 18.2. Integration tests

Сценарии:

1. Create persistent request-header rule.
2. Verify dynamic DNR rule exists.
3. Disable profile and verify rule removed.
4. Resume and verify rule restored.
5. Create current-tab rule and verify session rule has tabId.
6. Close tab and verify mapping removed.
7. Deny permission and verify rule status.
8. Grant permission and verify recompile.
9. Import valid JSON.
10. Reject malicious/invalid JSON.
11. Detect Set/Set conflict.
12. Remove sensitive value from export.

---

## 18.3. End-to-end tests

Использовать локальный test server с endpoints:

```text
/echo-request-headers
/response-headers
/cache-test
/cors-test
/method/:method
```

E2E test cases:

### E2E-01 Set request header

- создать rule;
- открыть test page;
- запросить echo endpoint;
- подтвердить `X-Environment: staging`.

### E2E-02 Remove request header

- установить cookie на test host;
- включить Remove Cookie;
- убедиться, что endpoint не получил cookie.

### E2E-03 Set response header

- включить response rule;
- запросить endpoint;
- проверить изменённый header через page behavior или DevTools-compatible test mechanism.

### E2E-04 Current tab isolation

- открыть одинаковый URL в двух tabs;
- включить current-tab rule для tab A;
- убедиться, что tab B не затронут.

### E2E-05 Permission denied

- создать rule;
- отменить prompt;
- убедиться, что rule сохранён, disabled at runtime и имеет понятный status.

### E2E-06 Restart

- создать persistent и session rules;
- перезапустить browser context;
- persistent восстановлен;
- session rule отсутствует.

### E2E-07 Global pause

- включить rules;
- pause;
- убедиться, что modifications исчезли;
- resume;
- убедиться, что восстановились.

### E2E-08 Secret export

- создать Authorization rule;
- export default;
- убедиться, что token отсутствует.

---

## 18.4. Manual test matrix

- Windows;
- macOS;
- Linux;
- Chrome stable;
- Chromium-based Edge — smoke test;
- light/dark;
- browser zoom 100/150/200%;
- 0, 10, 500 и 4000 rules;
- long rule names;
- internationalized domains;
- permission revoked outside extension;
- extension update;
- corrupted storage fixture;
- browser offline;
- incognito behavior.

Incognito support в MVP может быть разрешён только после ручного включения пользователем в Chrome. Не обещать автоматическое применение правил в incognito.

---

## 19. Storage migrations

Каждое изменение schema требует migration.

```ts
interface Migration {
  from: number;
  to: number;
  migrate(input: unknown): unknown;
}
```

Требования:

- migrations последовательны;
- исходные данные не удаляются до успешной записи новой версии;
- migration idempotent;
- при ошибке создаётся local backup key;
- UI показывает recovery screen;
- sensitive values не выводятся в recovery diagnostics.

---

## 20. Reset и удаление данных

Кнопка **Reset ModHeader** должна:

1. показать подтверждение;
2. удалить dynamic rules;
3. удалить session rules;
4. очистить `storage.local`;
5. очистить `storage.session`;
6. сбросить badge;
7. создать чистый initial state;
8. не отзывать host permissions автоматически без отдельного checkbox;
9. при checkbox вызвать remove permissions для доступных origins.

После uninstall Chrome очищает extension storage, но продукт не должен полагаться на uninstall как на единственный способ удаления данных.

---

## 21. Chrome Web Store listing

### Single purpose

> ModHeader lets users create local rules that set, append, or remove HTTP request and response headers on sites selected by the user.

### Short description

> A privacy-first HTTP header editor with profiles, per-site rules, tab-only mode, and local JSON export.

### Key disclosures

- no account;
- no analytics;
- no browsing history collection;
- local-only rules;
- optional site permissions;
- sensitive values excluded from export by default.

### Store screenshots

1. Popup with active profiles.
2. Rule editor.
3. Permission explanation.
4. Rule test and conflict warning.
5. Import/export privacy controls.

---

## 22. Definition of Done для MVP

MVP считается готовым, если:

- extension загружается как unpacked без manifest errors;
- нет remote hosted code;
- пользователь может создать request Set rule;
- пользователь может создать response Set rule;
- Append и Remove работают с корректной validation;
- пользователь может ограничить rule доменом;
- пользователь может выбрать methods и resource types;
- optional host permission запрашивается по user gesture;
- permission denial обработан без потери rule;
- persistent rules переживают restart;
- session rules исчезают после restart;
- current-tab rule не влияет на другую tab;
- global pause удаляет runtime rules;
- resume восстанавливает их;
- профили работают;
- JSON import/export работает;
- sensitive values исключены из default export;
- конфликт rules обнаруживается;
- regex проверяется;
- UI имеет light/dark theme;
- popup и options page доступны с клавиатуры;
- core unit coverage ≥85%;
- все обязательные E2E tests проходят;
- privacy policy соответствует реальному поведению;
- network audit не обнаруживает внешних запросов;
- production console не содержит header values;
- Chrome Web Store package не запрашивает неиспользуемые permissions.

---

## 23. Критерии приёмки по функциям

### AC-01 Создание rule

**Given:** пользователь находится на supported HTTPS page.  
**When:** создаёт Set request header для current origin.  
**Then:** rule сохраняется, permission запрашивается, после подтверждения DNR rule активен.

### AC-02 Отказ permission

**Given:** новый domain без permission.  
**When:** пользователь отменяет browser prompt.  
**Then:** rule остаётся в списке со статусом Permission required и не применяется.

### AC-03 Sensitive header

**Given:** header name `Authorization`.  
**When:** пользователь вводит value.  
**Then:** value маскируется, session scope рекомендуется, export default не содержит value.

### AC-04 Global pause

**Given:** есть active rules.  
**When:** пользователь включает pause.  
**Then:** ModHeader удаляет свои dynamic и session rules, но сохраняет logical configuration.

### AC-05 Current tab

**Given:** две вкладки одного domain.  
**When:** current-tab rule создан в первой.  
**Then:** modification работает только в первой.

### AC-06 Invalid append

**Given:** пользователь выбирает Append для неподдерживаемого request header.  
**When:** пытается сохранить.  
**Then:** Save блокируется и предлагается Set.

### AC-07 Conflict

**Given:** два rules Set одного header на пересекающемся scope.  
**When:** включается второе правило.  
**Then:** UI показывает конфликт и итоговый priority.

### AC-08 Import

**Given:** valid ModHeader JSON.  
**When:** пользователь выбирает Merge.  
**Then:** создаются новые internal IDs, preview permissions показывается до enable.

### AC-09 Malicious import

**Given:** JSON с prototype keys или CR/LF values.  
**When:** пользователь импортирует файл.  
**Then:** import отклоняется или опасные records исключаются с понятным report.

### AC-10 Restart

**Given:** persistent и session rules активны.  
**When:** Chrome перезапускается.  
**Then:** persistent rules восстанавливаются, session rules не восстанавливаются.

---

## 24. План реализации

### Этап 1. Foundation

- project setup;
- Manifest V3;
- popup/options shells;
- typed messages;
- storage repository;
- state migrations;
- basic design system.

### Этап 2. Core rules

- logical model;
- validation;
- DNR compiler;
- dynamic/session reconciliation;
- permission service;
- global pause.

### Этап 3. UI

- profiles;
- rule list;
- full editor;
- quick add;
- permission states;
- badge;
- onboarding.

### Этап 4. Safety

- sensitive fields;
- conflict detection;
- import/export;
- sanitization;
- privacy page;
- production logging audit.

### Этап 5. Quality

- unit tests;
- local test server;
- E2E;
- accessibility;
- performance with large fixtures;
- Chrome Web Store package review.

---

## 25. Приоритеты реализации

### P0 — обязательно до первого релиза

- request/response modifications;
- set/append/remove;
- domain/url matching;
- profiles;
- persistent/session/current-tab;
- permission flow;
- pause;
- local storage;
- import/export;
- sensitive handling;
- validation;
- tests;
- privacy policy.

### P1 — сразу после релиза

- better import adapters;
- export to curl/fetch;
- keyboard shortcuts;
- bulk edit;
- improved conflict graph;
- Edge package;
- enterprise managed settings.

### P2 — отдельная продуктовая версия

- team sync;
- encrypted vault;
- shared templates;
- DevTools panel;
- cloud account;
- organization policies;
- audit history.

---

## 26. Инструкции для code-generating AI

При генерации проекта необходимо соблюдать следующие правила:

1. Сначала создать работающий Manifest V3 skeleton.
2. Затем реализовать core model и compiler независимо от UI.
3. Не использовать content scripts.
4. Не использовать backend.
5. Не использовать remote scripts, fonts или analytics.
6. Не запрашивать required `<all_urls>`.
7. Не использовать `webRequestBlocking`.
8. Не хранить state только в service worker globals.
9. Не логировать header values.
10. Все runtime messages валидировать.
11. Все imports валидировать schema.
12. Не обещать live network log в production.
13. Не использовать `declarativeNetRequestFeedback` в release manifest.
14. Добавить тесты compiler до реализации сложного UI.
15. После каждого Save выполнять atomic reconciliation.
16. При ошибке не удалять logical rule.
17. Не включать sensitive values в export по умолчанию.
18. UI должен объяснять permissions до browser prompt.
19. Все опасные broad-scope rules должны иметь warning.
20. Финальный проект должен запускаться командами, описанными в README.

### Ожидаемые команды проекта

```bash
npm install
npm run dev
npm run build
npm run test
npm run test:e2e
npm run lint
npm run typecheck
```

### Ожидаемый build output

```text
dist/
├── manifest.json
├── service-worker.js
├── popup.html
├── options.html
├── assets/
└── icons/
```

---

## 27. README — минимальное содержание

README должен включать:

- описание продукта;
- privacy statement;
- prerequisites;
- install dependencies;
- development build;
- load unpacked instructions;
- test commands;
- architecture overview;
- permissions explanation;
- import/export format;
- security reporting contact placeholder;
- Chrome Web Store release steps;
- license.

---

## 28. Открытые решения, которые не блокируют MVP

Следующие решения можно принять во время реализации:

- точное название state library;
- CSS Modules или другой local styling approach;
- drawer или отдельный route для editor;
- drag-and-drop library;
- exact icon set при условии локальной bundling;
- Playwright или Puppeteer;
- dark theme palette;
- наличие русского языка в первом store release.

Следующие решения нельзя менять без пересмотра спецификации:

- Manifest V3;
- DNR architecture;
- отсутствие backend;
- отсутствие analytics;
- optional host permissions;
- отсутствие content scripts;
- local source of truth;
- sensitive export disabled by default;
- отсутствие remote hosted code.

---

## 29. Официальные технические основания

Документация реализации должна сверяться с актуальными официальными страницами Chrome:

- Chrome Declarative Net Request API:  
  https://developer.chrome.com/docs/extensions/reference/api/declarativeNetRequest

- Chrome Storage API:  
  https://developer.chrome.com/docs/extensions/reference/api/storage

- Chrome Permissions API:  
  https://developer.chrome.com/docs/extensions/reference/api/permissions

- Extension service worker lifecycle:  
  https://developer.chrome.com/docs/extensions/develop/concepts/service-workers/lifecycle

- Manifest file format:  
  https://developer.chrome.com/docs/extensions/reference/manifest

- Chrome Web Store program policies:  
  https://developer.chrome.com/docs/webstore/program-policies/policies

- Manifest V3 and remote hosted code:  
  https://developer.chrome.com/docs/extensions/develop/migrate/what-is-mv3

Перед публикацией разработчик обязан повторно проверить актуальные API limits, permission warnings и Chrome Web Store policies.

---

## 30. Финальный результат

Реализация по этой спецификации должна представлять собой самостоятельное, локальное и privacy-first Chrome-расширение, которое:

- безопасно изменяет request и response headers;
- даёт пользователю точный контроль над scope;
- не собирает browsing activity;
- запрашивает доступ только по необходимости;
- поддерживает постоянные и временные rules;
- имеет быстрый popup и полноценный rule manager;
- корректно обрабатывает secrets, conflicts, permissions и Chrome API limits;
- готово к публикации в Chrome Web Store после тестирования и подготовки listing assets.
