# Volna Sync — S0: Architecture

Статус: **S0 (проектирование)**. Документ сводит identity, протокол, данные, безопасность, конфликты и тестирование в единую архитектуру. В S0 не реализуются сеть, синхронизация, миграции и изменение поведения плеера.

Связанные документы: [S0_AUDIT.md](S0_AUDIT.md), [S0_IDENTITY.md](S0_IDENTITY.md), [S0_PROTOCOL.md](S0_PROTOCOL.md), [S0_DATA_MODEL.md](S0_DATA_MODEL.md), [S0_SECURITY.md](S0_SECURITY.md), [S0_TEST_PLAN.md](S0_TEST_PLAN.md).

---

## 1. Назначение, границы, принципы

### 1.1. Границы S0

S0 — архитектурная подготовка. В рамках S0:

- проведён аудит фактических Windows- и Android-версий (`S0_AUDIT.md`);
- спроектированы identity, протокол, Sync State, безопасность, правила конфликтов/удалений, транспортная абстракция и тестовая архитектура;
- зафиксированы решения и критерии выхода S1;
- **не** добавлялись зависимости, сетевой код, сервер/клиент, UI, миграции, изменения `library.json`/`state.json`/`state_json`, релизы и установщики.

S1 — первая реализация Sync. Её объём ограничен локальной сетью (`LocalNetworkTransport`); облако остаётся будущей возможностью и не реализуется.

### 1.2. Архитектурные принципы

| Принцип | Следствие для архитектуры |
| --- | --- |
| Автономность платформ | Sync — отдельная подсистема; плеер, его сканер, воспроизведение и пользовательское состояние работают без Sync и не мигрируют |
| Неизменяемые байты | Файлы копируются как есть; метаданные — отдельный снимок версии; никакого перекодирования/ретегирования/переименования оригиналов |
| Содержимое важнее имени | Идентичность определяется `contentHash` (SHA-256) и `syncTrackId`; пути, URI, локальные ID и названия не являются общими идентификаторами |
| Два разных удаления | Локальное удаление копии (`local_removed`) не равно подтверждённому удалению из синхронизации (tombstone); оригиналы (`source_original`) неприкосновенны |
| Явное согласие | Запуск синхронизации, принятие сессии, одобрение плана и удаление — только после явного действия пользователя на каждой затрагиваемой стороне |
| Безопасный LAN | HTTPS + pinning + подписи запросов; сервер только в активном режиме и только на частных интерфейсах; никаких UPnP/публичных bind/облака |
| Отказоустойчивость | Неполный manifest, недоступность диска/SAF, обрыв/падение не приводят к удалению или порче данных; передача возобновляема и проверяема |
| Разделение владения | Sync State (SQLite) отделён от пользовательского состояния; проекции плейлистов идут через существующие операции сохранения плеера |
| Транспорт заменяем | Протокол не зависит от LAN-деталей; `SyncTransport` абстрагирует локальную сеть и будущее облако |

---

## 2. Компонентная архитектура

### 2.1. Общая схема

```text
┌──────────────────────────────────────────────────────────────────────┐
│ UI (Windows renderer React / Android WebView React)                  │
│  Экран Sync: обнаружение, QR/сопряжение, политика,                   │
│  подтверждение сессии/плана, конфликты, передачи, корзина/удаление   │
└───────────────▲───────────────────────────────────┬──────────────────┘
                │ события (state/plan/prompt/conflict)│ команды и подтверждения
                │ preload IPC (Windows) / Capacitor plugin (Android)   │
┌───────────────┴───────────────────────────────────▼──────────────────┐
│ Sync Engine (Windows: main-процесс TS / Android: нативный Java)     │
│                                                                      │
│  SessionCoordinator ── Planner/ConflictResolver ── ManifestService  │
│  IdentityService/Crypto ── CatalogService ── PolicyService           │
│  TransferManager ── ProjectionService ── DiscoveryService            │
│  SyncStore (SQLite, WAL) ── EventLog (SyncEvents) ── Recovery        │
└───────┬───────────────────────┬───────────────────────┬──────────────┘
        │ SyncTransport         │ PlatformFileAdapter   │ проекции/уведомления
        ▼                       ▼                       ▼
 LocalNetworkTransport    Windows: fs + syncRoot     существующий плеер:
 (HTTPS/TLS pin, Range)   Android: SAF tree           сканер/библиотека
 будущий CloudTransport   .volna-sync/{staging,trash}  renderer store (state.json /
                                                       state_json), playback (не трогаем)
```

### 2.2. Ответственности ядра

| Модуль | Ответственность | Не делает |
| --- | --- | --- |
| `IdentityService` | `deviceId`, ключевая пара ECDSA P-256, самоподписанный сертификат, отпечаток SPKI, подпись/проверка запросов, SAS, pairing-криптография | Не хранит ключи в WebView/renderer; не выводит ID из железа |
| `SyncStore` | Схема SQLite, транзакции, миграции с бэкапом, инварианты, `SyncMeta.manifestRevision` | Не смешивается с `state.json`/`state_json`/`library.json` |
| `CatalogService` | Импорт выбранных треков (ленивое хеширование и снимок метаданных), `SyncTrack`/версии/`ContentBlob`/`TrackReplica`, повторное обнаружение по hash, локальные `available`/`unavailable`/`local_removed`, применение tombstone к репликам | Не переписывает и не удаляет `source_original`; не выводит удаление из состава библиотеки |
| `PolicyService` | `SyncPolicies` на peer, выбранные треки/плейлисты, авто-пополнение принятыми сущностями при одобрении плана | Не синхронизирует лайки/историю/статистику/настройки |
| `ManifestService` | Сборка отфильтрованного manifest, пагинация, канонизация `manifestDigest`, проверка полноты | Не включает пути, URI, локальные ID, запрещённые поля |
| `Planner` | Детерминированный diff двух manifest-ов и политик в `TransferPlan`, проверка `baseManifests`, конфликты, `planDigest` | Не создаёт действия по конфликтным сущностям; не исполняет план |
| `SessionCoordinator` | Pairing state machine, discovery, создание/подтверждение сессии, одобрение плана, TTL, лимиты, завершение/отмена, rate limit | Не принимает данные до accept/approve |
| `TransferManager` | `TransferJobs`, chunked-поток, Range/resume, проверка чанков и полного SHA-256, staging, атомарная публикация, receipts, восстановление после сбоя | Не публикует файл до полной проверки; не перезаписывает существующие файлы |
| `ProjectionService` | Зеркала `SyncPlaylist` в локальных плейлистах, fingerprint-контроль, запросы к UI плеера, запуск пересканирования | Не пишет напрямую в `state.json`/`state_json`; не удаляет локальные плейлисты |
| `DiscoveryService` | mDNS-реклама/поиск в активном режиме, ручной endpoint, выбор интерфейсов | Не работает вне активного режима Sync; не раскрывает библиотеку |
| `EventLog` | Append-only `SyncEvents` без секретов/путей | Не передаётся по сети |
| `Recovery` | При старте: `transferring/verifying` → `interrupted`, `publishing` → проверка/завершение, `expired` сессии, `pending` tombstone cleanup | Не удаляет пользовательские файлы и не публикует невалидное |

### 2.3. Windows (Electron)

**Размещение.** Весь Sync Engine, SQLite, ключи, TLS-сервер/клиент, файловые операции и сеть живут в **main-процессе**. Renderer (React) получает только типизированные команды/события через preload-contextBridge; прямого доступа к сокетам, ключам, файловой системе и БД у renderer нет.

**Планируемые модули S1** (в S0 не создаются): `src/main/sync/` с подмодулями `store`, `identity`, `catalog`, `policy`, `manifest`, `planner`, `session`, `transfer`, `transport-local`, `discovery`, `projection`, `recovery`, `ipc`; общие типы/чистые функции — в `src/shared/sync/` (типы протокола, canonical JSON, безопасные имена, разбор Range и т.п.), пригодные для unit-тестов.

**Хранилище и ключи:**

- `%APPDATA%\Volna\sync\sync.sqlite` (или `VOLNA_USER_DATA\sync\sync.sqlite`) — Sync State; WAL, `foreign_keys=ON`; `.bak` через SQLite backup API перед миграцией/периодически.
- Ключ ECDSA P-256 и сертификат — в защищённом хранилище ОС (`safeStorage`/DPAPI) + файл в `%APPDATA%\Volna\sync\keys\` с ограниченными правами; приватный ключ не попадает в renderer, логи и БД.
- `syncRoot` — выбранная пользователем папка; `.volna-sync/staging` и `.volna-sync/trash` внутри неё; существующий сканер пропускает каталоги/файлы с именем на `.` (`isSkippedDirectory`), поэтому staging/trash не попадают в `library.json`.

**Интеграция с существующим плеером:**

- Сканирование — существующий `scanFolders` (`src/main/scanner.ts`); после публикации файлов Sync инициирует пересканирование через существующий механизм; `incomplete`/`unavailablePaths` не используются как источник удаления в Sync.
- Проекция плейлистов: main отправляет событие `sync:playlistProjectionRequested` в renderer; renderer-стор контролирует конфликт fingerprint, применяет изменение к локальному зеркалу и сохраняет через существующий `window.volna.saveUser` (debounce/атомарная запись `state.json`), затем возвращает фактический fingerprint; main обновляет `PlaylistBindings`. Main **никогда** не пишет `state.json` напрямую.
- Если `syncRoot` ещё не входит в папки библиотеки, UI предлагает пользователю добавить её (явное действие через существующие настройки сканирования); без согласия файлы Sync-корня в библиотеку не добавляются.
- `volna-media://`/`volna-cover://`, очередь, воспроизведение, статистика, лайки/история не изменяются.

**Сетевой слой:** `LocalNetworkTransport` на Node TLS/HTTPS; сервер запускается только при открытом экране Sync в режиме `Pairing`/`Available`, слушает только частные адреса, останавливается при закрытии/таймауте; драйвер SQLite, TLS-библиотека/настройки pinning и mDNS-библиотека выбираются в S1 (см. §8.2, §9).

### 2.4. Android (Capacitor + нативный Java)

**Размещение.** Sync Engine реализуется в **нативном слое** (`ru.volna.player.sync.*`, новый Capacitor-плагин, например `VolnaSyncPlugin`), потому что только он имеет стабильный доступ к Keystore, SAF, SQLite, `NsdManager` и сетевым сокетам независимо от жизненного цикла WebView. WebView/React UI получает состояние и отправляет подтверждения через плагин; приватные ключи, сокеты, файловые дескрипторы и БД в WebView не попадают.

**Планируемые компоненты S1** (в S0 не создаются): пакет `ru.volna.player.sync` (store, identity, catalog, policy, manifest, planner, session, transfer, transport-local, discovery, projection, recovery), плагин `VolnaSyncPlugin`, регистрация в `MainActivity`; UI Sync — новый экран в `src/mobile`; общие типы UI — в TypeScript.

**Хранилище и ключи:**

- `volna_sync.db` — приватная SQLite-БД приложения (`SQLiteOpenHelper`, WAL), вне SAF-корня и вне `SharedPreferences("volna_state")/state_json`. **Auto Backup:** текущий манифест Android 1.3.0 содержит `android:allowBackup="true"`; S1 обязан установить `allowBackup="false"` либо через `dataExtractionRules`/`fullBackupContent` исключить `volna_sync.db`, секретные prefs и файлы ключей (требование S0_SECURITY §2, проверка DATA-11/SEC-17).
- Ключ ECDSA P-256 — в Android Keystore (по возможности аппаратно-защищённый), алиас в приватном хранилище; сертификат самоподписанный, отпечаток SPKI — `tlsSpkiSha256`. Ключ подписи и ключ TLS — одна и та же пара. Способ выпуска самоподписанного X.509 и использования Keystore-ключа в TLS (`KeyManager`) проверяется spike-ом S1; при невозможности аппаратного ключа для TLS допускается один программный ключ в приватном хранилище (та же пара для подписей и TLS, с явной пометкой уровня защиты и исключением из Auto Backup; см. §9).
- `syncRoot` — выбранное SAF-дерево (`ACTION_OPEN_DOCUMENT_TREE` + `takePersistableUriPermission` на чтение/запись). `staging`/`trash` — документы внутри `<syncTree>/.volna-sync/...`; существующий SAF-сканер `scanSafTree` пропускает имена, начинающиеся с `.` (проверено по коду Android-ветки), поэтому служебные файлы не попадают в библиотеку. Провайдер sync-дерева обязан поддерживать атомарный `renameDocument`/`moveDocument`; иначе публикация отклоняется `PROVIDER_UNSUPPORTED` до создания финального документа, и UI сообщает, что провайдер не пригоден как sync-root.
- В v1 у устройства один `syncRoot`.

**Интеграция с существующим плеером:**

- После публикации файлов в sync-дереве Sync инициирует пересканирование через существующий SAF-сканер; чтобы опубликованные файлы были видны в библиотеке, выбранное sync-дерево должно быть добавлено пользователем как папка библиотеки (существующий механизм добавления папок; UI предлагает это явным действием). Если дерево не добавлено — файлы физически на месте, но плеер их не индексирует до добавления.
- Проекция плейлистов: нативный слой отправляет событие `playlistProjectionRequested` в JS; мобильный Zustand-store применяет зеркало через существующие действия и сохраняет `state_json` обычным путём, возвращает fingerprint; нативный слой обновляет `PlaylistBindings`. Нативный слой **никогда** не пишет `state_json`/`SharedPreferences` напрямую.
- Существующий `VolnaNativePlugin` (SAF/сканер/метаданные) переиспользуется или из него выделяются общие SAF-утилиты; `PlaybackService` (Media3) не затрагивается.
- `state_json` v3 (лайки, очередь, плейлисты, история, статистика, папки, источник) остаётся владением JS-плеера и не получает Sync-полей.

**Сетевой слой и жизненный цикл:** `LocalNetworkTransport` на `SSLServerSocket`/`SSLSocket` (или эквивалент) в нативном слое; сервер и mDNS (`NsdManager`) активны только при открытом экране Sync в режиме `Pairing`/`Available`; при уходе приложения в фон/закрытии экрана сервер останавливается, незавершённые задания становятся `interrupted` и возобновляются после возврата. Долгий фоновый сервис/синхронизация без открытого приложения в S1 не проектируются. WebView не слушает сеть и не инициирует Sync-соединения.

### 2.5. Матрица «компонент → платформа»

| Компонент | Windows | Android |
| --- | --- | --- |
| UI Sync | React-страница/компоненты в renderer | React-экран в WebView |
| Мост UI ↔ ядро | preload `window.volna.sync.*` + IPC | Capacitor-плагин `VolnaSync` + события |
| Ядро Sync | main-процесс, TypeScript/Node | нативный Java (`ru.volna.player.sync`) |
| Sync Store | `sync.sqlite` (`%APPDATA%\Volna\sync`) | `volna_sync.db` (приватная БД) |
| Ключи/сертификат | `safeStorage`/DPAPI + файл ключа | Android Keystore + сертификат |
| Файловый адаптер | `fs` + пути Windows, проверка realpath/reparse | `DocumentsContract` + SAF URI |
| Staging/trash | `<syncRoot>\.volna-sync\...` | `<syncTree>/.volna-sync/...` |
| Сеть | Node TLS/HTTPS в main | Java TLS sockets в нативном слое |
| Discovery | mDNS-библиотека (S1) + ручной endpoint | `NsdManager` + ручной endpoint |
| Проекция плейлистов | событие → renderer store → `saveUser` | событие → JS store → `state_json` |
| Пересканирование | существующий `scanFolders` | существующий SAF-сканер |
| Воспроизведение | не изменяется | `PlaybackService` не изменяется |

### 2.6. Планируемый контракт моста UI ↔ ядро

Точные имена методов — предмет S1; S0 фиксирует разделение команд и событий и правило: **никакие команды не обходят подтверждения**.

Команды (примерный набор): `getStatus`, `enableSync`/`disableSync`, `chooseSyncRoot`, `setPolicy`/`selectTracks`/`selectPlaylists`, `startPairing`/`cancelPairing`, `submitPairingClaim` (из QR/ручного ввода), `confirmSas`/`rejectSas`, `discoverPeers`, `startSession(peer)`, `acceptSession(sessionId)`/`declineSession`, `approvePlan(planId)`/`rejectPlan`, `resolveConflict(conflictId, resolution)`, `requestTombstone(entityType, entityId, confirmation)`, `getTransfers`, `cancelSession`, `retryDownload`/`restoreReplica`, `stopSyncMode`.

События: `syncStateChanged`, `pairingUpdated`, `peersDiscovered`, `sessionPrompt` (входящая сессия), `planProposed` (сводка плана), `transferProgress`, `conflictDetected`, `playlistProjectionRequested` (запрос к UI-стору), `tombstoneApplied`, `syncError`.

События не содержат приватных ключей, pairing-токенов, абсолютных путей и содержимого файлов; UI отображает строки через React-экранирование.

---

## 3. Потоки выполнения

### 3.1. Первое включение Sync

1. Пользователь открывает Sync и явно включает его; приложение создаёт `SyncMeta` (новый `deviceId = dev_<uuidv4>`, `schemaVersion=1`), генерирует ключевую пару/сертификат (если ещё нет), создаёт `sync.sqlite`/`volna_sync.db` с резервной копией/инвариантами; `manifestRevision = 0`.
2. Пользователь выбирает `syncRoot` (Windows — диалог папки; Android — SAF-дерево с persistable read/write). В v1 один корень на устройство.
3. Sync не запускает сервер и не меняет библиотеку; для наполнения каталога пользователь выбирает треки/плейлисты (§3.2). Плеер продолжает работать как обычно.

### 3.2. Импорт выбранных треков и плейлистов

1. В UI Sync пользователь отмечает треки и/или плейлисты (ленивая идентичность — только выбранное).
2. Адаптер платформы читает файл-источник (Windows `Track.path`; Android URI из `uriById` — MediaStore/SAF), потоково считает SHA-256 → `contentHash`, `sizeBytes`; извлекает `MetadataSnapshot` из уже доступных метаданных/тегов без изменения файла.
3. `CatalogService` переиспользует или создаёт `ContentBlob`; находит существующий **активный** `SyncTrack` по реплике/уникальному `contentHash` (tombstoned-треки исключены из автоматического поиска; повторный импорт после tombstone создаёт новый `SyncTrack`); иначе создаёт новый `SyncTrack` с корневой primary-версией (`revision = 1`).
4. Создаётся `TrackReplica` (`source_original`, `available`, `localTrackId`, `localLocator`, `lastVerifiedAt`) — существующий файл пользователя (включая лежащий в sync-корне) никогда не становится `sync_replica`.
5. Для плейлиста создаются `SyncPlaylist` (упорядоченные `syncTrackId`, без локальных ID, `parentRevisions = []`, кроме треков, исключённых `excludedTrackIds`) и `PlaylistBindings` (`active`, `lastAppliedFingerprint`).
6. В одной транзакции увеличивается `manifestRevision`, пишется `SyncEvents`; изменения попадут в следующий manifest для выбранного peer-а.

### 3.3. Сопряжение (кратко; детали — S0_SECURITY.md §3)

1. Хост A открывает экран `Pairing`: запускает pairing-сервер только на частных адресах, генерирует `pairingOfferId`, `token` (32 случайных байта), TTL 120 с, показывает QR с endpoint-ами, `deviceId`, `tlsSpkiSha256`, токеном.
2. Гость B сканирует QR или вводит URI вручную; устанавливает TLS к A и проверяет pin по `fp` из QR (системным CA не доверяет); отправляет `POST /v1/pair/claims` с подписанным claim.
3. A проверяет offer/токен/подпись, возвращает `pairingClaimId`, `serverNonce`, `sasCode` и `serverSignature`; обе стороны показывают SAS и данные партнёра.
4. Пользователи сверяют SAS и подтверждают на B и A; B вызывает `confirm` (идемпотентно, пока A не подтвердил — `202`); после обоих подтверждений A финализирует доверие, сохраняет `Devices` для B, возвращает подписанное подтверждение; B сохраняет A.
5. Токен сгорает; сервер pairing-режима останавливается/переключается в `Available` только по явному действию пользователя. TTL/отмена/лимит 5 попыток/одновременный claim — по S0_SECURITY.md.

### 3.4. Обнаружение и запуск сессии (ASK)

1. Пользователи держат экран Sync открытым в режиме `Available` на обоих устройствах (или A знает endpoint B из недавнего обнаружения/ручного ввода). Серверы слушают только частные адреса; mDNS рекламирует `_volna-sync._tcp.local` без содержимого библиотеки.
2. A обнаруживает B (mDNS) или использует сохранённый/ручной endpoint; UI показывает список. **Автоматическая сессия не начинается.**
3. A выбирает B и нажимает «Синхронизировать»; UI показывает, что будет обмен manifest-ами; A подтверждает запуск.
4. A → B: `POST /v1/sessions` (подписанный запрос, протокол 1.0, capabilities, `requestedSessionId`). B проверяет доверие/подпись, создаёт сессию `pending_confirmation` (TTL 5 минут) и показывает пользователю запрос (имя/платформа A).
5. B принимает/отклоняет. До `active` любые запросы данных → `409 SESSION_NOT_ACTIVE`. При отказе — `403 SESSION_DECLINED`.
6. После `active` обе стороны запрашивают manifest другой стороны (по страницам, с `page`/`limit`) через её сервер; каждая сторона проверяет полноту/`manifestDigest`; при неполном/несовпавшем manifest сессия прекращается (`MANIFEST_INCOMPLETE`/`MANIFEST_DIGEST_MISMATCH`), план не строится и tombstone не применяются.
7. A строит детерминированный `TransferPlan` (`baseManifests` с digest-ами, actions, conflicts; `planDigest` — по семантическому телу без волатильных ID). Планировщик не предлагает передачи для исключённых получателем сущностей, для реплик в любом состоянии (`available`/`unavailable`/`local_removed`, кроме `local_removed` с `replicaRequests`), и не создаёт действия по конфликтным сущностям. A показывает пользователю сводку плана целиком («получить / отправить / применить») и подтверждает её локально; затем `POST /v1/sessions/{id}/plan` на сервер B.
8. B валидирует план (sessionId, digest, допустимость, конфликты), сохраняет `pending_approval`, показывает полную сводку (включая исходящие передачи B) и запрашивает подтверждение; после одобрения B `GET /plan` отдаёт `approved`. Одобрение стороны покрывает весь план; отклонение любой стороной ⇒ никаких передач/применений.
9. Исполнение: `transfer_blob` — получатель (B или A) скачивает blob у отправителя (см. §3.5); отправитель выдаёт `meta`/`content` только при наличии записанного одобрения плана; `apply_playlist`/`apply_tombstone` — только на `targetDeviceId` после одобрения плана; результаты — в `SyncEvents`.
10. A → B: `POST /v1/sessions/{id}/complete` с `finalManifestRevision` (только A), `appliedActionIds`, `openConflictIds`; B проверяет, что все его ожидаемые действия завершены, отвечает `200 { status: "completed", finalManifestRevision: <ревизия B> }`; A сохраняет ревизию B; обе стороны закрывают сессию и останавливают сервер при закрытии экрана/истечении TTL.
11. При изменении manifest-а после `baseManifests` во время сессии — `409 REVISION_CONFLICT`; действия не применяются, нужна новая сессия. TTL активной сессии: idle 10 минут, максимум 30 минут (S0_SECURITY.md §4.4).

### 3.5. Приём файла, проверка и публикация

1. Получатель создаёт `TransferJob` (`receive`, `queued`) со staging `<syncRoot>/.volna-sync/staging/<jobId>.part` (Windows/Android SAF; имя из `jobId`, не из имени файла).
2. Получатель запрашивает `GET .../transfers/{jobId}/meta` у отправителя: `sizeBytes`, `chunkSizeBytes` (по умолчанию 4 MiB; тесты могут 64 KiB), `chunkHashes[]`, `mimeType`, `extension`. Отправитель отдаёт meta только для job из одобренного плана и при `available`-реплике; иначе `BLOB_NOT_AVAILABLE`/`SOURCE_UNAVAILABLE`/`SOURCE_CHANGED`.
3. Получатель запрашивает `GET .../content` (первый раз `Range: bytes=0-`), ожидает `206`/`200`; читает ровно `sizeBytes`, проверяет каждый полный чанк по `chunkHashes[i]`, обновляет `bytesCommitted` на границе чанка в транзакции БД (WAL) и в staging.
4. При обрыве job → `interrupted`; staging сохраняется. При повторной попытке проверяются сохранённые полные чанки/последний неполный хвост, `bytesCommitted` откатывается к валидной границе, запрашивается `Range: bytes=<bytesCommitted>-`; при `200`/несовпадающем `Content-Range`/`ETag` — сброс staging и попытка с нуля (один раз), иначе `TRANSFER_STATE_CONFLICT`.
5. После приёма всех байтов job → `verifying`: проверяются `bytesWritten == sizeBytes`, полный SHA-256 staging == `contentHash`, хэши чанков. Несовпадение → staging удаляется, job `failed` (`CONTENT_HASH_MISMATCH`), финальный файл не создаётся.
6. `publishing`: staging переносится в **уникальное** финальное безопасное имя (суффикс `[<contentHash12>]`, при коллизии UUID) внутри `syncRoot`; существующие файлы никогда не перезаписываются:
   - **Windows:** канонический путь проверяется на выход из `syncRoot` и reparse point/symlink; `rename` поверх существующего пути запрещён. Используется `fs.link(staging, final)` + `fs.unlink(staging)` (атомарно, `EEXIST` при занятом имени); на томах без hardlink — эксклюзивное создание `open(final, 'wx')`/`COPYFILE_EXCL` в уникальное имя с записью `publishTargetLocator` в `TransferJobs` до копирования, `fsync` и повторной проверкой SHA-256; recovery удаляет только частичный файл этого job.
   - **Android SAF:** только атомарный `renameDocument`/`moveDocument` внутри sync-дерева. Если провайдер не поддерживает rename/move, job → `failed` (`PROVIDER_UNSUPPORTED`) до создания финального документа; staging остаётся в `.volna-sync/staging`; частичный финальный аудиофайл не создаётся; такой провайдер не пригоден как sync-root.
7. После публикации создаётся/обновляется `TrackReplica` (`sync_replica`, `available`), `ContentBlob`/`chunkHashes`, job → `completed`; увеличивается `manifestRevision` и пишется событие. Если ранее была `local_removed`-реплика с `redownloadRequested = true`, она возвращается в `available`, флаг сбрасывается.
8. Получатель отправляет `POST .../receipt` отправителю (идемпотентно); отправитель помечает свой `send` job `completed`. Затем инициируется пересканирование библиотеки; если sync-корень не входит в папки библиотеки, UI предлагает пользователю добавить его (явное действие).
9. Ошибки `SOURCE_CHANGED`, `CONTENT_HASH_MISMATCH`, `PROVIDER_UNSUPPORTED`, `FILE_PUBLISH_FAILED`, `SOURCE_UNAVAILABLE` не публикуют частичный файл; состояние каталога не меняется до успешного `publishing`.

### 3.6. Проекция плейлистов

1. Источник истины — `SyncPlaylist` (`name`, упорядоченные `syncTrackId`, `revision`, `parentRevisions`, `supersedesTombstones`); локальный `Playlist.id` в протокол не попадает. `PlaylistBindings` хранит соответствие `syncPlaylistId ↔ localPlaylistId`, `lastAppliedRevisionCounter`, `lastAppliedByDeviceId`, `lastAppliedFingerprint`. Fast-forward и конфликты определяются по `parentRevisions`, а не по сравнению counter.
2. Для каждой записи `entries` `ProjectionService` находит доступную локальную реплику: приоритет — версия `primaryContentHash`; если её нет — любая `available`-реплика активного трека (детерминированно); записи без доступной реплики остаются в `entries`, но пропускаются в локальном зеркале (ожидание появления файла).
3. При применении новой ревизии `R` (после одобрения плана) движок проверяет причинность: локальная запись отсутствует, либо текущая применённая ревизия `L` входит в `R.parentRevisions` (S0_IDENTITY §4), либо `R` — та же ревизия; иначе создаётся `playlist_edit` и проекция не выполняется. Движок отправляет в UI-стор запрос проекции с ожидаемым предыдущим fingerprint; стор проверяет, что текущее зеркало не изменено пользователем относительно `lastAppliedFingerprint`. Если совпадает — создаёт/обновляет зеркало (имя + `trackIds`) через существующие операции store и сохраняет обычным путём; возвращает фактический fingerprint. Движок в транзакции обновляет `PlaylistBindings` (`lastAppliedRevisionCounter = R.counter`, `lastAppliedByDeviceId = R.deviceId`, `lastAppliedFingerprint`, `updatedAt`) и пишет событие. При краше между применением и обновлением БД повторная проекция идемпотентна по fingerprint.
4. Локальные ручные правки зеркала и удалённые ревизии: при синхронизации/открытии Sync движок запрашивает текущий fingerprint.
   - Fingerprint совпадает с `lastAppliedFingerprint` (локальной правки нет), а удалённая ревизия `R` отличается от применённой `L`: если `L ∈ R.parentRevisions` (или локальной записи нет) — fast-forward проекция `R`; если `R ∈ L.parentRevisions` — удалённая сторона отстала, ждём её; иначе — конфликт `playlist_edit` (обе ревизии сохраняются, зеркало не перезаписывается).
   - Fingerprint отличается (локальная правка): если удалённая ревизия равна применённой (удалённых изменений нет) → UI предлагает синхронизировать локальные изменения как новую ревизию `SyncPlaylist` с `parentRevisions = {L} ∪ L.parentRevisions`, `revisionCounter = max(известные)+1`; новые локальные треки сначала явно импортируются в Sync и политику; после подтверждения создаётся ревизия и проекция фиксирует новый fingerprint. Если одновременно есть удалённая новая ревизия (не равная `L`) → конфликт `playlist_edit`; зеркало не перезаписывается, обе стороны сохраняются до решения.
5. Если пользователь удалил локальное зеркало → `PlaylistBindings.state = local_detached`, плейлист добавляется в `excludedPlaylistIds` (экспортируется как `exclusions[]`, чтобы удалённая сторона не пересоздавала зеркало); tombstone не создаётся, удалённый `SyncPlaylist` остаётся; повторное связывание снимает исключение и возможно явным действием. Если пользователь исключил плейлист из политики (`excludedPlaylistIds`) → он не попадает в manifest (кроме `exclusions[]`), `apply_playlist` не создаётся, зеркало не трогается, tombstone не создаётся. При tombstone плейлиста привязка → `detached_tombstoned`, локальное зеркало остаётся у пользователя обычным плейлистом.
6. Tombstone трека: `SyncPlaylist.entries` не переписываются каскадно; при проекции tombstoned-трек пропускается. Зеркала обновляются при следующей проекции; локальные плейлисты пользователя, не являющиеся зеркалами, не изменяются. Восстановление tombstoned-плейлиста (явное или разрешение конфликта) создаёт ревизию `counter = max+1` с `supersedesTombstones`; применяется обычная проекция (при необходимости зеркало перепривязывается явным действием).

### 3.7. Подтверждённое удаление (tombstone)

1. Пользователь выбирает «Удалить из синхронизации» для активного `SyncTrack` (с `primaryContentHash != null`; при открытом `content_version` сначала нужно разрешить конфликт) или `SyncPlaylist`; диалог объясняет последствия (кнопка по умолчанию — «Отмена»): сущность исключается из каталога синхронизации; на всех устройствах управляемые копии (`sync_replica`) будут перемещены в `.volna-sync/trash/<tombstoneId>/` (восстановимы); оригиналы (`source_original`) и локальные плейлисты не удаляются.
2. После подтверждения в одной транзакции: `Tombstones` с причинной базой (`baseRevisionCounter`/`baseRevisionDeviceId` текущей ревизии; для трека `basePrimaryContentHashes = [primaryContentHash]`; для плейлиста `baseRevision` + `baseParentRevisions` = `parentRevisions` текущей ревизии; `revisionCounter = base.counter+1`, `revisionDeviceId = local`, `reason = user_confirmed`, `applicationState = originated`), `SyncTrack`/`SyncPlaylist.status = tombstoned`, `revisionCounter = max(текущий revisionCounter, tombstone.revisionCounter)`, `updatedByDeviceId` — автор ревизии с максимальным counter (при равенстве — автор tombstone), `manifestRevision++`, событие. Локальные `sync_replica` сущности немедленно переносятся в trash (явное действие пользователя); `source_original` не трогаются. Записи `SyncTrackVersions`/`ContentBlobs` сохраняются (retention).
3. Tombstone попадает в `tombstones[]` manifest-а выбранному peer-у, если сущность не исключена из политики (`exclusions`) и `applicationState != superseded`; ID сущности остаётся в области политики. Tombstone — не исключение: исключение блокирует передачу/применение tombstone этому peer-у, но не меняет данные. `superseded`-tombstone не экспортируется; об отмене сообщает `active.supersedesTombstones`.
4. На получателе tombstone `TB` проверяется в строгом порядке (причинная база, не counter; §5, S0_PROTOCOL §2.3):
   1. **Stale приоритетно:** если у цели есть активная сущность E, `TB.tombstoneId ∈ E.supersedesTombstones` и `E.revision.counter > TB.revision.counter` → `TB` устаревший (`superseded`), игнорируется **независимо от покрытия** (восстановленный трек с прежней primary-версией не удаляется повторно), действие/конфликт не создаются.
   2. **Активная сущность E у цели есть (и не stale):**
      - E **не покрыта** причинной базой (трек: primary ≠ и не предок любого из `basePrimaryContentHashes`, `primary = null` не покрыт; плейлист: ревизия ≠ `baseRevision` и не входит в `baseParentRevisions`) → конфликт `tombstone_vs_edit` включается в `plan.conflicts`, `apply_tombstone` не создаётся — даже если `TB` уже есть в `tombstones[]` manifest-а цели и/или counter E меньше counter tombstone.
      - E **покрыта**, но `TB` уже присутствует в `tombstones[]` manifest-а цели → неурегулированное сосуществование: `tombstone_vs_edit` включается в `plan.conflicts`, `apply_tombstone` не создаётся.
      - E покрыта и `TB` отсутствует в `tombstones[]` manifest-а цели → `apply_tombstone` создаётся (если E не исключена получателем и нет открытого конфликта по E).
   3. **Активной сущности у цели нет:** если `TB` уже присутствует в `tombstones[]` manifest-а цели → tombstone уже применён/ожидает, действия и конфликта нет; иначе `apply_tombstone` создаётся (если E не исключена получателем).
   **Применение:** после одобрения плана `status = tombstoned`, `revisionCounter = max(active.revisionCounter (если активная сущность есть), TB.revisionCounter)` (счётчик никогда не уменьшается), `updatedByDeviceId` — автор ревизии с максимальным counter (при равенстве — автор TB); для плейлиста `parentRevisions = {baseRevision} ∪ baseParentRevisions`; `sync_replica` → местный trash, `source_original` и локальные плейлисты не трогаются. Если активной сущности не было, создаётся только запись `Tombstones` (без `SyncTrack`/`SyncPlaylist`-оболочки) и ID добавляется в `selected*` политики peer-а, чтобы tombstone экспортировался и не предлагался повторно. Если файл недоступен (SAF/диск) или `publishing` не завершён — `applicationState = pending`, физическая уборка откладывается до появления доступа; сущность уже tombstoned в каталоге.
5. Для плейлиста tombstone не удаляет локальное зеркало: привязка становится `detached_tombstoned`.
6. Несколько tombstone на одну сущность идемпотентны. Разрешения `tombstone_vs_edit`: «удалить везде» — новый tombstone с причинной базой, покрывающей все наблюдаемые головы: `baseRevisionCounter = max(counter наблюдаемых ревизий)`, `baseRevisionDeviceId` — автор этой ревизии, `baseParentRevisions = {все наблюдаемые головы} ∪ их parentRevisions` (для плейлиста), `basePrimaryContentHashes = все наблюдаемые primary-головы` (для трека), `revisionCounter = base.counter + 1`; такой tombstone покрывает все конфликтующие ветки; «оставить/восстановить» — активная ревизия с `revisionCounter = max(все наблюдаемые, включая tombstone и конфликтующие ветки) + 1`, `updatedBy = local`, `supersedesTombstones` содержит `tombstoneId` (и при наличии — все конфликтующие tombstone), `status = active`; для `SyncPlaylist` `parentRevisions = {tombstone.revision} ∪ {все конфликтующие/наблюдаемые активные головы} ∪ {baseRevision} ∪ baseParentRevisions ∪ parentRevisions перечисленных`, чтобы и сторона с применённым tombstone, и сторона с конкурентной веткой приняли восстановление как fast-forward. Локальный tombstone → `applicationState = superseded` (не экспортируется); реплики: `source_original` → `available`, `sync_replica` из trash возвращается в syncRoot и `available` либо (если файла нет) становится `local_removed` с `redownloadRequested = true`, `tombstoned` без файла → `local_removed`. Другая сторона, получив активную ревизию с `tombstoneId ∈ supersedesTombstones` и `counter > tombstone.revision.counter`, помечает tombstone `superseded` и не применяет его. Планировщик не создаёт `apply_tombstone`; не создаёт `transfer_blob` для base-primary (входящей в `basePrimaryContentHashes` отменяемого tombstone) только если у цели нет активного трека; не создаёт `apply_playlist` при отменяемом tombstone только если в manifest цели нет активного плейлиста — реактивация идёт как manifest-ревизия (план может быть пуст). **Если сторона имеет tombstone в состоянии `originated`/`applied`/`pending`** (не `superseded`/`conflict`; сущность tombstoned, реплики в trash, зеркало `detached_tombstoned`, включая инициатора tombstone), **не имеет активной сущности** и **не исключила сущность для peer-а**, и в manifest другой стороны есть такая активная ревизия, она при применении одобренного плана (как manifest-ревизия, без отдельного действия `actions`; возможен пустой `actions`) реактивирует сущность: `status → active`, ревизия/`primaryContentHash`/`parentRevisions`/`entries`/`name` из активной ревизии, `Tombstones.applicationState → superseded` (не экспортируется); `source_original` → `available`; `sync_replica` из `.volna-sync/trash/<tombstoneId>/` возвращаются в syncRoot и после проверки SHA-256 → `available` (если файла нет — `local_removed` с `redownloadRequested = true`); `tombstoned` без файла → `local_removed`; привязка `detached_tombstoned` восстанавливается/перепривязывается и зеркало проецируется. Простое превышение counter активной ревизией (без маркера) — всегда `tombstone_vs_edit`, а не «устаревший tombstone».
7. Trash не чистится автоматически; оригиналы не попадают в trash никогда. Автоматическая сборка мусора — только отдельным явным действием в будущем (вне S1).

### 3.8. Локальное удаление копии и недоступность

- **Пользователь удалил/отсоединил локальный файл реплики** (вне «Удалить из синхронизации»): после проверки доступности корня реплика получает `state = local_removed`; `Tombstones` не создаётся; в manifest реплика экспортируется с `availability = local_removed` (плюс manifest-ревизия). Другие устройства не затронуты. Планировщик не предлагает эту версию повторно, пока пользователь не нажмёт «Получить снова»: тогда `redownloadRequested = true` → `replicaRequests[]` в manifest, планировщик создаёт `transfer_blob`; после успешной публикации реплика возвращается в `available`, флаг сбрасывается. Новые версии трека могут приниматься как обычно.
- **Недоступность источника** (Windows: отключён диск/папка, ошибка чтения; Android: отозвано SAF-разрешение, провайдер недоступен): реплика `state = unavailable`, без выводов об удалении; в manifest — `availability = unavailable`; передача с неё невозможна (`SOURCE_UNAVAILABLE`), повторная передача этой версии получателю не планируется (он уже имеет реплику), данные и записи сохраняются; при восстановлении доступа реплика снова `available` (после проверки размера/mtime/хэша).
- **Пользователь удалил оригинал `source_original`** в файловом менеджере/вне Sync: Sync видит `local_removed` (или `unavailable`), но не создаёт tombstone. Если трек был единственной копией — другие устройства сохраняют свои копии; удалённое устройство может получить версию заново только явным «Получить снова» (или при новой версии).
- **Исключение из политики** (`excludedTrackIds`/`excludedPlaylistIds`): пользователь убирает трек/плейлист из области синхронизации с конкретным peer-ом; сущность попадает в `exclusions[]` manifest-а, не предлагается и не принимается по плану, tombstone не создаётся, данные у других сторон не меняются. При явном повторном включении/одобрении плана исключение снимается и сущность снова попадает в manifest. Это устраняет повторные предложения после исключения.
- **Смена/недоступность библиотеки Android** (`validIds`-фильтрация существующего плеера) не используется Sync как удаление: `TrackReplicas` хранят собственную `availability` и `localLocator`.

### 3.9. Восстановление после сбоя/перезапуска

При старте Sync Engine (после открытия приложения/БД):

1. `TransferJobs` в `transferring`/`verifying`/`queued` без активной сессии → `interrupted`; staging и `bytesCommitted` сохраняются (транзакция WAL), job возобновляем при следующем запуске.
2. `publishing`: если финальный файл с верным SHA-256 == `contentHash` уже существует → job `completed`, создать/обновить реплику и **удалить оставшийся staging этого job** (например, после kill между `fs.link(staging, final)` и `fs.unlink(staging)`). Если использовался Windows fallback-копированием, а файл по `publishTargetLocator` неполный/с неверным SHA-256 → удалить/переместить в trash только этот файл, созданный данным job, затем job `failed`/`interrupted`; существующие файлы не перезаписываются. На Android SAF при отсутствии атомарного rename/move job → `failed` (`PROVIDER_UNSUPPORTED`) до создания финального документа; staging остаётся в `.volna-sync/staging`.
3. Сессии без активности дольше TTL → `expired`/`cancelled`; pending-сессии и pairing offers с истёкшим TTL удаляются; nonce-кэш очищается.
4. `Tombstones` с `applicationState = pending`/`originated` при доступном корне → дозавершить перенос `sync_replica` в trash; при недоступном — оставить pending.
5. Проверить/создать `.bak` БД, при необходимости применить миграции схемы (только вперёд, с бэкапом); открыть SQLite с `foreign_keys=ON`.
6. Пересчитать fingerprints зеркал плейлистов и при необходимости инициировать идемпотентную проекцию (только после явного открытия Sync/синхронизации, не при обычном запуске плеера).

---

## 4. Транспортная абстракция `SyncTransport`

### 4.1. Требования и границы

- Протокол (S0_PROTOCOL.md) описывает HTTP-подобные запросы/ответы и поток байтов с `Range`, но не зависит от сокетов, mDNS, TLS-библиотеки и LAN.
- `SyncTransport` обеспечивает: конфиденциальность и целостность канала, аутентификацию сервера по закреплённому отпечатку SPKI (pinning), ограничение прослушивания частными интерфейсами (для LAN), потоковую выдачу байтов, таймауты/лимиты.
- `SyncTransport` **не** выполняет: подтверждения пользователя, проверку подписей запросов, проверку manifest/plan, проверку SHA-256 файлов и чанков, применение данных. Это ответственность протокольного слоя и ядра. Транспорт лишь доставляет запрос/поток и (для LAN) гарантирует, что TLS-сертификат сервера совпадает с pin из `Devices`/QR.
- Транспорт не знает путей и не принимает имён файлов; он передаёт только метод, путь `/v1/...`, заголовки и байты тела/потока.
- Два адаптера: `LocalNetworkTransport` (S1) и будущий `CloudTransport` (не реализуется в S0/S1).

### 4.2. Контракт (псевдотипы; реализуется на TS и Java с одинаковой семантикой)

```ts
type TransportKind = 'local_network' | 'cloud';

interface TransportEndpoint {
  kind: 'lan' | 'cloud';
  scheme: 'https' | 'cloud';
  host?: string;     // LAN: только частный IP/локальное имя из обнаружения/QR
  port?: number;     // LAN: порт сервера
  opaque?: string;   // cloud: непрозрачный идентификатор канала
}

interface TransportPeer {
  deviceId: string;              // ожидаемый/известный deviceId
  tlsSpkiSha256: string;         // обязательный pin сертификата для LAN (из Devices или QR)
  endpoints: TransportEndpoint[];
  trusted: boolean;              // false только для первичного pairing по QR
}

interface TransportRequest {
  method: 'GET' | 'POST';
  path: string;                  // начинается с /v1/...
  headers: Record<string, string>;
  body?: Uint8Array;             // только небольшие JSON-тела (pairing/plan/session)
}

interface TransportResponseHead {
  status: number;
  headers: Record<string, string>;
}

interface TransportJsonResponse {
  head: TransportResponseHead;
  body: Uint8Array;              // JSON-тело
}

interface TransportStreamResponse {
  head: TransportResponseHead;
  stream: AsyncIterable<Uint8Array>;
  cancel(): void;
}

interface TransportIncomingRequest {
  method: string;
  path: string;
  headers: Record<string, string>;
  body: AsyncIterable<Uint8Array>;
  remoteAddress: string;
  /** Заполнен только для запросов, прошедших проверку pin/канала (не для pairing claim). */
  peerDeviceId?: string;
}

type TransportHandlerResult =
  | { head: TransportResponseHead; json: Uint8Array }
  | { head: TransportResponseHead; stream: AsyncIterable<Uint8Array> };

type TransportHandler = (req: TransportIncomingRequest) => Promise<TransportHandlerResult>;

interface TransportListenOptions {
  mode: 'pairing' | 'available'; // pairing: только /v1/health и /v1/pair/*; available: сессионные маршруты
  handler: TransportHandler;
  ttlMs: number;                 // лимит жизни слушателя/режима
  idleTimeoutMs: number;
  maxConnections: number;
}

interface TransportListener {
  readonly endpoints: TransportEndpoint[]; // только фактически занятые частные адреса + порт
  close(): Promise<void>;
}

interface SyncTransport {
  readonly kind: TransportKind;
  readonly capabilities: {
    discovery: boolean;
    listen: boolean;
    range: boolean;
  };
  /** LAN: mDNS-поиск активных устройств (только в активном режиме). Cloud: список устройств аккаунта. */
  discover(): Promise<TransportPeer[]>;
  /** Один JSON-запрос/ответ. Перед отправкой проверяется pin сертификата сервера по peer.tlsSpkiSha256. */
  request(peer: TransportPeer, req: TransportRequest): Promise<TransportJsonResponse>;
  /** Потоковый ответ (передача blob); Range передаётся как обычный заголовок запроса. */
  openStream(peer: TransportPeer, req: TransportRequest): Promise<TransportStreamResponse>;
  /** Запуск приёма входящих запросов (LAN). Для cloud может отсутствовать (capabilities.listen=false). */
  listen(options: TransportListenOptions): Promise<TransportListener>;
}
```

Правила контракта:

- `request`/`openStream` всегда проверяют TLS-сертификат сервера по `peer.tlsSpkiSha256` до отправки заголовков/тела (включая pairing, где pin берётся из QR). Несовпадение → ошибка соединения, запрос не уходит.
- Для входящих запросов в `available`-режиме транспорт не пропускает запросы без валидного TLS; личность отправителя подтверждается подписью на протокольном уровне (ядро проверяет подпись ключом из `Devices` и participant-сессию). Для pairing-режима `peerDeviceId` неизвестен; личность проверяется токеном и подписью claim.
- Транспорт применяет лимиты заголовков/тела, таймауты, максимальное число соединений и передаёт превышения как ошибку/закрытие; ядро применяет доменные лимиты (сессии, rate limit, размеры метаданных).
- Один и тот же узел может одновременно обслуживать входящие запросы (`listen`) и выполнять исходящие (`request`/`openStream`): в сессии обе стороны выступают и клиентом, и сервером (A→B `POST /v1/sessions`, `POST /plan`, `GET manifest`; B→A `GET manifest`, `GET content`, `POST receipt`; и т.д. согласно S0_PROTOCOL.md §3).
- `openStream` не буферизует поток целиком; `cancel()` закрывает соединение и освобождает ресурсы.

### 4.3. `LocalNetworkTransport` (S1)

| Аспект | Windows (Node, main) | Android (Java, native) |
| --- | --- | --- |
| TLS-сервер | `tls`/`https` сервер с самоподписанным сертификатом устройства; TLS 1.3 приоритетно, допустим 1.2 с ECDHE/ECDSA и AEAD; устаревшие протоколы/шифры выключены | `SSLContext` с `KeyManager` на базе Keystore (или разрешённого fallback-ключа), `SSLServerSocket` |
| TLS-клиент и pinning | `https.request`/TLS socket с проверкой SPKI сертификата сервера по `peer.tlsSpkiSha256` до отправки данных; системные CA не заменяют pin; hostname не является идентификатором | `SSLSocket`/`HttpsURLConnection` с кастомным `TrustManager`/`HostnameVerifier`, проверяющим SPKI pin; cleartext запрещён |
| Привязка | Только частные адреса активных интерфейсов (RFC1918, link-local, IPv6 ULA/link-local), не `0.0.0.0`/`::`; loopback — только по явному тестовому флагу; при смене сети перезапуск слушателя | Перечисление `NetworkInterface` → фильтр частных адресов; `SSLServerSocket` bind на конкретный `InetAddress`; только активный режим Sync |
| Порт | эфемерный 49152–65535 (ОС/сокет), фактический endpoint — в mDNS/QR | то же |
| Discovery | mDNS `_volna-sync._tcp.local` (библиотека/сервис выбирается в S1); только при активном `listen`; плюс ручной endpoint | `NsdManager` (mDNS/DSD) + ручной endpoint |
| Поток | `fs.createReadStream` → TLS chunked stream; `Range`/`Content-Range` формирует протокольный слой | `ContentResolver.openInputStream`/`ParcelFileDescriptor` → `SocketOutputStream`; `Range`/`Content-Range` — протокольный слой |
| Остановка | по закрытию экрана Sync, TTL, завершении сессии/приложения; сокеты и mDNS закрываются | по закрытию экрана/плагина, TTL, `onDestroy`/убийству процесса; сокеты и NSD закрываются |

Требования к S1-реализации:

- Никаких UPnP/NAT-PMP/STUN/relay/публичных bind; сервер не стартует при запуске приложения, установщиком или по таймеру; вне `Pairing`/`Available` порт не слушается.
- mDNS TXT: `id=<deviceId>`, `name=<displayName>`, `proto=1.0`, `fp=<tlsSpkiSha256>`, `mode=pairing|available`; без имён треков/путей/размеров библиотеки.
- `TransportPeer.endpoints` из mDNS/QR могут содержать несколько адресов (multi-homed хост); клиент пробует их с таймаутом, pin проверяется для каждого соединения.
- Ошибки TLS/pin/таймаута не раскрывают локальные пути/детали; в логах — только коды/идентификаторы.
- Проверка SPKI pin на Windows и Android должна быть покрыта тестами с тестовым MITM-сертификатом (S0_TEST_PLAN PAIR-03, SEC-06).

### 4.4. `CloudTransport` (будущее, не реализуется в S0/S1)

- Заглушка архитектурной возможности: тот же интерфейс `SyncTransport` с `kind = 'cloud'`, `discover()` по аккаунту/списку устройств, `request`/`openStream` через облачный канал/relay, `listen` может отсутствовать (`capabilities.listen = false`).
- Потребует отдельного проектирования и аудита: аутентификация аккаунта и устройств, сквозное шифрование (E2E) и управление ключами, защита метаданных, политика хранения/удаления, юрисдикция, отзыв устройств, совместимость протокола. Нельзя подменять pinning «доверием облаку» без явного решения пользователя.
- В S1 `CloudTransport` не реализуется, зависимости и сетевые вызовы не добавляются; его наличие в интерфейсе не влияет на локальный протокол и безопасность.

### 4.5. Соответствие протокола и транспорта

| Уровень протокола | Что делает | Что делегирует транспорту |
| --- | --- | --- |
| Pairing (`/v1/pair/*`) | Проверка токена/offer/подписи/лимитов, SAS, финализация доверия | TLS-соединение с pin из QR, доставка JSON, лимиты соединений |
| Session (`/v1/sessions*`) | Подпись/проверка запросов, nonce/timestamp, состояния сессии, подтверждения, план | TLS-соединение с pin доверенного устройства, доставка JSON/потоков |
| Manifest/Plan | Канонизация, digest, полнота, детерминизм, применение политик | Передача страниц JSON, лимиты размера |
| Transfer | Проверка чанков/полного SHA-256, staging, публикация, receipts, состояния job | Потоковая передача байтов, `Range`-заголовки как часть запроса, отмена/таймауты |

### 4.6. Discovery (обнаружение в LAN)

- Источник кандидатов — mDNS-браузинг `_volna-sync._tcp.local` (Windows/Android), а также ручной ввод endpoint/URI (fallback при заблокированном mDNS) и сохранённые endpoint-ы доверенных устройств.
- Результат discovery никогда не запускает синхронизацию и не является доверием: запись показывается как «устройство поблизости»; доверие — только `Devices.trustState = trusted` после QR-сопряжения. При подключении pin-отпечаток проверяется заново.
- mDNS-реклама существует только пока запущен `listen` в режиме `Pairing`/`Available`; после остановки реклама снимается.
- Android 13+ особенности разрешений для NSD/Wi-Fi и Android-ограничения фонового обнаружения учитываются в S1; для NSD/mDNS достаточно `INTERNET`/`ACCESS_NETWORK_STATE` (уточняется в S1), для камеры QR — отдельное runtime-разрешение и ручной ввод как fallback.

---

## 5. Конфликты, версии, удаления, защита данных

### 5.1. Ревизии и причинность (сводка)

- Сущности `SyncTrack`/`SyncPlaylist` имеют `revision = {counter, deviceId}`; новая ревизия = `max(известные counter) + 1` локальным устройством. Одинаковый counter с разными `deviceId` — всегда конфликт; но разные counter **не** означают fast-forward.
- **Версии трека** образуют DAG по `parentContentHash`; primary-версии сторон сравниваются как предок/потомок в этом DAG. Равные `primaryContentHash` означают отсутствие расхождений/конфликта; если одна версия — строгий предок другой, более новая fast-forward; разные ветки (даже с разными counter) — конфликт `content_version`; обе сохраняются.
- **Плейлисты** имеют 0, 1 или 2 **непосредственных** родителя, а в поле `parentRevisions` хранится транзитивное замыкание всех предков (включая непосредственных). Равные ревизии `R == L` (`counter` и `deviceId` совпадают) означают отсутствие изменений/конфликта. Fast-forward возможен, только если применённая ревизия входит в `parentRevisions` входящей (или локальной записи нет); если входящая входит в `parentRevisions` локальной — remote отстал; иначе — `playlist_edit`. Ревизия разрешения конфликта/восстановления указывает все головы и их предки (`{головы} ∪ parentRevisions`; при восстановлении также `{tombstone.revision}` и базу tombstone).
- **Tombstone** — ревизия удаления с причинной базой: `baseRevision` = `{baseRevisionCounter, baseRevisionDeviceId}`, `basePrimaryContentHashes` (трек: непустой отсортированный массив primary-голов на момент удаления), `baseParentRevisions` (плейлист: транзитивные предки базовой ревизии, отсортированы по `(counter, deviceId)`; `[]` допустим для первой ревизии); собственная ревизия `counter = base + 1`, `revisionDeviceId = автор`. Порядок проверки: (1) **stale приоритетно** — если у цели есть активная сущность E с `tombstoneId ∈ supersedesTombstones` и `E.revision.counter > tombstone.revision.counter`, tombstone устаревший (`superseded`), игнорируется **независимо от покрытия**, действие/конфликт не создаются; (2) **активная сущность E есть (не stale):** если E не покрыта причинной базой (трек: primary ≠ и не предок любого из `basePrimaryContentHashes`; плейлист: ревизия ≠ `baseRevision` и не входит в `baseParentRevisions`) → `tombstone_vs_edit` включается в `plan.conflicts`, `apply_tombstone` не создаётся (даже если TB уже в `tombstones[]` цели и/или counter E меньше); если E покрыта, но TB уже в `tombstones[]` цели → неурегулированное сосуществование: `tombstone_vs_edit` в `plan.conflicts`, действие не создаётся; если E покрыта и TB отсутствует в `tombstones[]` цели → `apply_tombstone` (если E не исключена и нет открытого конфликта); (3) **активной сущности нет:** если TB уже в `tombstones[]` цели → уже применён/ожидает, действия/конфликта нет; иначе `apply_tombstone` (если E не исключена). При применении: `status = tombstoned`, `revisionCounter = max(active.revision.counter, tombstone.revision.counter)` (не уменьшается), `updatedByDeviceId` — автор максимального counter (при равенстве — автор tombstone); для плейлиста `parentRevisions = {baseRevision} ∪ baseParentRevisions`; если активной сущности не было — только запись `Tombstones` + ID в политике peer-а. Сторона, имеющая tombstone в состоянии `originated`/`applied`/`pending` (не `superseded`/`conflict`), **без активной сущности** и **не исключившая сущность для peer-а**, при получении активной ревизии с `tombstoneId ∈ supersedesTombstones` и `counter > tombstone.revision.counter` реактивирует сущность/реплики/зеркало и помечает tombstone `superseded` (если активная сущность уже есть — действуют обычные правила `playlist_edit`/`content_version`/равенство/fast-forward; если исключена — реактивация не выполняется до снятия исключения). Tombstone с `applicationState = superseded` в manifest не экспортируется.
- **Исключения и локальные удаления:** `excludedTrackIds`/`excludedPlaylistIds` экспортируются как `exclusions[]` и блокируют предложения/применения этому peer-у; `local_removed` экспортируется как `availability = local_removed`, повторная передача — только по `replicaRequests[]`; `unavailable` экспортируется и блокирует повторную передачу. Ни одно из этих состояний не создаёт tombstone.
- `manifestRevision` — глобальный счётчик устройства для manifest, не заменяет ревизии сущностей.

### 5.2. Матрица конфликтов и особых ситуаций

| # | Ситуация | Обнаружение | Автоматическое действие | Конфликт / статус | Решение пользователя | Гарантии данных |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | Новая версия контента только с одной стороны (fast-forward); либо primary-версии совпадают | Manifest/план: равные `primaryContentHash` — расхождений нет; либо у одной стороны primary-версия — строгий предок другой/её нет | При совпадении — действий нет; иначе после одобрения плана передаётся primary-версия (`new_version`/`new_replica`), старая остаётся `superseded` | Нет | Не требуется (кроме одобрения плана) | Старые `ContentBlob`/версии/реплики не удаляются; файл-источник не изменяется |
| 2 | Конкурентные версии контента (разные ветки DAG, даже если один сделал 2+ правки: `H1→H2→H3` у A, `H1→H4` у B) | DAG `parentContentHash`: primary-версии не являются предком/потомком друг друга (независимо от `revision.counter`); `primaryContentHash = null`, обе головы `conflict` | Действия по треку не создаются; обе версии/файлы сохраняются; другие сущности плана исполняются | `content_version` | Выбрать primary-версию (или оставить конфликт открытым) | Ни одна версия/файл не теряется; superseded-версии сохраняются |
| 3 | Одинаковый `contentHash`, разные `MetadataSnapshot` | Сравнение снимка при приёме manifest/версии | Локальный снимок не перезаписывается; версия не дублируется | Нет; событие `version_metadata_mismatch` | Не требуется | Файлы идентичны по SHA-256; снимок-победитель фиксирован |
| 4 | Tombstone трека/плейлиста против конкурентной/более новой правки (в т.ч. правка на `r+2` при tombstone `base=r`, `rev=r+1`, **или конкурентная ветка с меньшим counter**) | Активная primary-версия/ревизия E **не покрыта** причинной базой tombstone (трек: primary ≠ и не предок `basePrimaryContentHashes`; плейлист: ревизия ≠ `baseRevision` и не входит в `baseParentRevisions`), и tombstone **не stale** (нет `tombstoneId ∈ E.supersedesTombstones` с `E.counter > tombstone.counter`) | На устройствах-получателях tombstone НЕ применяется; на устройстве-инициаторе явное удаление уже создало tombstone и переместило только его `sync_replica` в trash (оригинал цел) | `tombstone_vs_edit` | «Удалить везде» (tombstone с причинной базой на все наблюдаемые головы/их предков) или «Оставить/восстановить» (активная ревизия `max+1` с `supersedesTombstones` и полным `parentRevisions` для плейлиста) | Оригиналы не удаляются; trash восстановим; версии/контент сохраняются до решения |
| 5 | Tombstone на актуальную/наблюдаемую ревизию (нет конкурентной правки) или отсутствующую сущность | Активной сущности нет **или** она покрыта причинной базой tombstone (primary трека равна/предок `basePrimaryContentHashes`; ревизия плейлиста равна `baseRevision` или входит в `baseParentRevisions`), tombstone **не stale** (stale-проверка приоритетна: `tombstoneId ∈ E.supersedesTombstones` + `E.counter > tombstone.counter` → tombstone `superseded`, действия нет; например, восстановленный трек с прежней primary не удаляется повторно), и `TB` ещё отсутствует в `tombstones[]` manifest-а цели (если присутствует при активной E — неурегулированное сосуществование → `tombstone_vs_edit` в `plan.conflicts`, действие не создаётся) | Tombstone применяется после одобрения плана: сущность tombstoned, `revisionCounter = max(active.counter, tombstone.counter)` (не уменьшается); `sync_replica` → trash; оригиналы и локальные плейлисты остаются; если активной сущности не было — создаётся только запись `Tombstones` и ID добавляется в политику peer-а | Нет | Только явное подтверждение удаления на источнике; одобрение плана получателем | Оригиналы не трогаются; управляемые копии восстановимы |
| 6 | Два tombstone на одну сущность | Сравнение причинных баз/tombstoneId | Идемпотентное применение; повторный tombstone не создаёт второй волны | Нет | Не требуется | Один логический результат; записи tombstone сохраняются |
| 7 | Несколько `SyncTrack` из одного `contentHash` | При импорте/обнаружении найдено >1 **активный** `SyncTrack` с версией этого hash | Автообъединение запрещено | Требуется выбор при импорте (не конфликт версий) | Пользователь выбирает существующий трек или создаёт новый | Файлы/треки не объединяются молча |
| 8 | Независимые правки плейлиста, в т.ч. с разными counter (A сделал 2 правки `3A,4A`, B — одну `3B` от `2A`) | Ревизии не равны и не входят взаимно в `parentRevisions` (разные ветки) и/или локальный fingerprint изменён при наличии удалённой новой ревизии | Зеркала не перезаписываются; обе ревизии/кандидаты сохраняются; при равных ревизиях — действий/конфликта нет | `playlist_edit` | Выбрать локальную/удалённую версию или объединить вручную; создать ревизию `counter = max+1`, `parentRevisions = {все головы} ∪ их parentRevisions` | Существующие локальные плейлисты не удаляются; несохранённые правки не теряются |
| 9 | Локальная правка зеркала плейлиста без удалённой ревизии | Текущий fingerprint ≠ `lastAppliedFingerprint`, удалённой новой ревизии нет (удалённая ревизия равна применённой) | UI предлагает синхронизировать как новую ревизию: `parentRevisions = {применённая L} ∪ L.parentRevisions`, `counter = max+1` (новые треки — через явный импорт) | Нет или выбор в UI | Подтвердить создание ревизии; иначе оставить локально | Никаких скрытых импортов/публикаций |
| 10 | Локальное удаление зеркала плейлиста | Локальный плейлист отсутствует | `PlaylistBindings.state = local_detached`; tombstone не создаётся | Нет | Перепривязать/забыть (локально) | Удалённый `SyncPlaylist` и данные других устройств не меняются |
| 11 | Локальное удаление файла реплики пользователем | Файл отсутствует в доступном корне/отсоединён | `TrackReplica.state = local_removed`; tombstone не создаётся; manifest экспортирует `availability = local_removed`, поэтому отправитель не предлагает версию снова | Нет | «Получить снова» ставит `redownloadRequested = true` → `replicaRequests[]`; отправитель создаёт передачу | Другие устройства не затронуты; авто-скачивание без запроса отключено |
| 12 | Недоступность диска/SAF/ошибка чтения | Проверка доступности корня/URI | `TrackReplica.state = unavailable`; manifest показывает `availability = unavailable`; tombstone не создаётся; план не считает отсутствие удалением и не планирует повторную передачу | Нет | Дождаться доступа/исправить источник | Записи и файлы сохраняются; удаление не выводится |
| 13 | Tombstone при недоступном файле/SAF | Применение tombstone, но `sync_replica` недоступна | Сущность tombstoned; `Tombstone.applicationState = pending` до доступа; физический перенос в trash откладывается | Нет (если нет tombstone_vs_edit) | Дождаться доступа | Оригиналы не трогаются; `sync_replica` будет перенесена в trash при возврате доступа |
| 14 | Неполный/повреждённый manifest | Не все страницы, несовпадение `totals`/`manifestDigest`/парсинга | Сессия прекращается; план не строится; tombstone не применяются; отсутствие сущности не трактуется как удаление | `MANIFEST_INCOMPLETE` / `MANIFEST_DIGEST_MISMATCH` | Повторить сессию | Никакие данные не меняются по неполному manifest |
| 15 | Файл-источник изменён/исчез во время передачи | Проверка размера/SHA-256 при отдаче; несовпадение у получателя | Соединение обрывается/ошибка `SOURCE_CHANGED`; получатель не публикует staging; следующий план — новая версия | Ошибка job | Повторить сессию/план | Частичный/подменённый файл не публикуется; оригинал не изменяется |
| 16 | Запись отсутствует у получателя для записи `SyncPlaylist` | У `syncTrackId` нет `available`-реплики | Запись остаётся в `SyncPlaylist.entries`, но пропускается в зеркале плеера | Нет (pending) | Получить трек/выбрать политику | Состав плейлиста не теряется; существующие локальные треки не затрагиваются |
| 17 | Локальная версия/политика изменилась после `baseManifests` | `REVISION_CONFLICT` при применении плана | План не исполняется частично; требуется новая сессия | Ошибка сессии | Повторить сессию | Никакие несогласованные действия не применяются |
| 18 | Конкурентные одинаковые tombstones/ревизии восстановления | Сравнение причинных баз, ревизий и маркеров `supersedesTombstones` | Идемпотентное применение по правилам; tombstone с `tombstoneId ∈ supersedesTombstones` активной ревизии с большим counter — `superseded` (независимо от покрытия); без маркера — конфликт | По типу | По типу | Идемпотентность, отсутствие потери |
| 19 | Пользователь исключил трек/плейлист из политики с peer-ом | `excludedTrackIds`/`excludedPlaylistIds` | Manifest содержит `exclusions[]`; трек/плейлист не предлагается и не принимается по плану этому peer-у; tombstone не создаётся. Исключение плейлиста не меняет `selectedTrackIds`: его треки синхронизируются, если они есть в `selectedTrackIds` и не исключены через `excludedTrackIds` | Нет | Повторно включить (или одобрить план, приняв сущность); для треков исключённого плейлиста — отдельное исключение через `excludedTrackIds` | Данные у других устройств не меняются; зеркала не удаляются |
| 20 | Повторный импорт файла после tombstone | Поиск по `contentHash` только среди активных `SyncTrack` | Создаётся новый активный `SyncTrack` (новый `st_...`); старый tombstone остаётся историческим; `ContentBlob` переиспользуется | Нет | При необходимости — явное восстановление старого трека (`supersedesTombstones`) | Старые версии/tombstone не удаляются; авто-привязка к tombstoned-треку запрещена |

### 5.3. Алгоритмы разрешения

**`content_version` (трек, версии H2a/H2b):**

1. Конфликт определяется по DAG `parentContentHash`: при равных `primaryContentHash` конфликта нет; иначе primary-версии/головы сторон не являются предком/потомком друг друга (в т.ч. если одна сторона сделала несколько правок и её counter больше). Обе головы остаются в `SyncTrackVersions` со статусом `conflict`; `primaryContentHash = null`; реплики/файлы сохраняются.
2. Пользователь выбирает основную версию (например, H2a или последнюю в её ветке). Локально создаётся ревизия трека `counter = max(известные counter) + 1`, `updatedBy = local`: выбранная версия → `primary`, остальные конфликтующие головы → `superseded`, `primaryContentHash = выбранная`; `SyncConflicts.status = resolved`, `resolutionJson` фиксирует выбор; `manifestRevision++`, событие `conflict_resolved`.
3. Новая ревизия/manifest передаётся другой стороне; при следующей сессии выбранная версия становится primary и при необходимости передаётся. Файлы проигравших версий не удаляются автоматически (остаются на устройствах, где были; версия в каталоге).

**`playlist_edit` (плейлист):**

1. Конфликт определяется по `parentRevisions`: ревизии не равны и ни одна не входит в `parentRevisions` другой (разные ветки, даже при разных counter). Равные ревизии — не конфликт. Локальные зеркала не перезаписываются; обе ревизии/кандидаты сохраняются в UI конфликтов (`candidatesJson`).
2. Решение: выбрать локальную/удалённую версию или создать объединённую (порядок/состав редактируется пользователем). Создаётся ревизия `counter = max(известные, включая конфликтующие) + 1`, `updatedBy = local`, `parentRevisions = {все конфликтующие головы} ∪ их parentRevisions` (отсортированы по `(counter, deviceId)`); после этого обе стороны видят свой текущий узел в `parentRevisions` и применяют ревизию как fast-forward; `PlaylistBindings` обновляется после проекции; конфликт закрыт. Другая сторона получает ревизию в следующей сессии.

**`tombstone_vs_edit`:**

1. Сначала приоритетная stale-проверка (независимо от покрытия): если `tombstoneId ∈ E.supersedesTombstones` и `E.revision.counter > tombstone.revision.counter`, tombstone устаревший (`superseded`) и игнорируется — конфликта нет (например, восстановленный трек с прежней primary-версией не удаляется повторно). Иначе конфликт возникает, если активная сущность E стороны **не покрыта** причинной базой tombstone (трек: primary ≠ и не предок любого из `basePrimaryContentHashes`; плейлист: ревизия ≠ `baseRevision` и не входит в `baseParentRevisions`), и при этом tombstone не stale. Это включает конкурентную ветку с **меньшим** counter и правки-потомки `r+2`/`r+3`. На устройстве, где tombstone пришёл от пира, tombstone не применяется, пока конфликт открыт; активная правка/файлы сохраняются. На устройстве-инициаторе tombstone создан явным подтверждением; его `sync_replica` уже в trash (восстановимо), оригиналы не тронуты.
2. Решение «Удалить на всех устройствах»: новый tombstone с причинной базой, покрывающей **все** наблюдаемые головы: `baseRevisionCounter = max(counter наблюдаемых ревизий)`, `baseRevisionDeviceId` — автор этой ревизии; для плейлиста `baseParentRevisions = {все наблюдаемые головы} ∪ их parentRevisions`, для трека `basePrimaryContentHashes = все наблюдаемые primary-головы` (отсортированы); `revisionCounter = base + 1`, `revisionDeviceId = local`. Такой tombstone покрывает все конфликтующие ветки (независимо от их counter) и применяется ко всем; исходный конфликт закрыт (`resolved`); оригиналы на всех устройствах остаются, `sync_replica` → trash.
3. Решение «Оставить/восстановить»: создаётся активная ревизия `SyncTrack`/`SyncPlaylist` с `revisionCounter = max(все наблюдаемые, включая ревизию tombstone и конфликтующие ветки) + 1`, `updatedBy = local`, выбранной primary-версией (или прежней), `status = active`, `supersedesTombstones = [tombstoneId, ...]` (все отменяемые tombstone); для `SyncPlaylist` `parentRevisions = {tombstone.revision} ∪ {все конфликтующие/наблюдаемые активные головы} ∪ {baseRevision} ∪ baseParentRevisions ∪ parentRevisions перечисленных` (отсортированы), чтобы и сторона с применённым tombstone, и сторона с конкурентной веткой приняли восстановление как fast-forward. Локальный tombstone → `applicationState = superseded` (не экспортируется). Реплики: `source_original` → `available`; `sync_replica` из trash возвращается в syncRoot и `available` либо, если файла нет, `local_removed` + `redownloadRequested = true`; `tombstoned` без файла → `local_removed`. При обмене manifest-ами другая сторона видит активную ревизию с большим counter и `tombstoneId ∈ supersedesTombstones`, помечает свой tombstone `superseded` и не применяет его (S0_PROTOCOL §2.2). Если эта сторона имеет tombstone в состоянии `originated`/`applied`/`pending` (не `superseded`/`conflict`; сущность tombstoned, реплики в trash, зеркало `detached_tombstoned`), **не имеет активной сущности** и **не исключила сущность для peer-а**, она реактивирует сущность/реплики/зеркало по §3.7 п.6 (`status → active`, ревизия из активной ревизии, файлы из trash или `local_removed` + `redownloadRequested`, зеркало перепривязывается); при наличии активной сущности действуют обычные правила (`playlist_edit`/`content_version`/равенство/fast-forward), при исключении реактивация не выполняется до явного снятия исключения. Если версия/файл отсутствует, он запрашивается у пира через обычный `transfer_blob` после снятия tombstoned-состояния.

### 5.4. Удаления: что является чем

| Событие | Что происходит с локальным файлом | Tombstone? | Влияние на другие устройства | Как отменить/восстановить |
| --- | --- | --- | --- | --- |
| Пользователь удалил/переместил файл копии вне Sync | Файла нет/перемещён (пользователь сам) | Нет | Нет: реплика остаётся в manifest как `availability = local_removed`, поэтому отправитель не предлагает её снова; tombstone не отправляется | «Получить снова» ставит `redownloadRequested = true` (`replicaRequests[]`) и создаёт передачу той же версии, если она есть у пира |
| Пользователь исключил трек/плейлист из политики с peer-ом | Файл на месте | Нет | Нет: сущность в `exclusions[]` manifest-а, не предлагается/не применяется этому peer-у; данные других устройств не меняются | Повторно включить в политику или принять по плану — исключение снимается |
| Повторный импорт файла после tombstone | Файл на месте (обычно `source_original`) | Нет | Нет: создаётся новый `SyncTrack`; старый tombstone остаётся историческим | Явное восстановление старого трека (`supersedesTombstones`) |
| Диск/SAF временно недоступен | Файл, возможно, на месте, но недоступен | Нет | Нет; реплика `unavailable` | Вернуть доступ/разрешение → `available` |
| Пользователь удалил оригинал `source_original` вне Sync | Оригинал удалён пользователем | Нет | Нет; другие устройства сохраняют свои файлы | Данные у других не меняются |
| Подтверждённое «Удалить из синхронизации» (tombstone) | На инициаторе: `source_original` остаётся; `sync_replica` → trash. На получателе: `source_original` остаётся; `sync_replica` → trash | Да | Да: сущность tombstoned, `sync_replica` → trash, оригиналы остаются, локальные плейлисты не удаляются; зеркала плейлистов обновляются (трек пропускается) | Файлы в trash восстановимы; для повторного включения в Sync — новое действие пользователя |
| Tombstone плейлиста | Файлы не затрагиваются; зеркало остаётся локальным плейлистом | Да | Да: плейлист tombstoned, привязки `detached_tombstoned` | Локальный плейлист остаётся; новая синхронизация плейлиста — явное действие |
| Tombstone vs edit | На инициаторе `sync_replica` → trash (оригиналы целы); на других — файлы не трогаются до решения | Да (условно) | Блокируется до решения | «Оставить» создаёт новую активную ревизию; «Удалить везде» — новый tombstone |

Инварианты удаления:

- `ownership = source_original` никогда не перемещается/не удаляется Sync-подсистемой; только сам пользователь может удалить свой оригинал вне Sync.
- В trash попадают только `sync_replica`; удаление из каталога/БД никогда не удаляет физические файлы автоматически.
- Локальное удаление/недоступность/отсутствие в manifest никогда не создают tombstone.
- Tombstone — только явное действие пользователя, подтверждённое в UI; на получателе — только после одобрения плана.
- Никакой автоматической очистки trash/versions/events в S1 (retention — отдельное явное действие в будущем).

### 5.5. Защита пользовательских данных

- `state.json`/`state_json`/`library.json` не мигрируют и не получают Sync-полей; Sync-таблицы только в отдельной БД.
- Проекция плейлистов изменяет только плейлист-зеркало, связанный через `PlaylistBindings`, и только через существующий путь сохранения плеера; при расхождении fingerprints изменение не перезаписывает пользовательские правки.
- Оригиналы файлов и существующие плейлисты никогда не удаляются Sync-ом.
- Пользовательские лайки, очередь, история, статистика, громкость, обложки не передаются и не изменяются Sync-ом.
- Все изменения Sync State — транзакционно; перед миграцией схемы — `.bak`; при сбое — восстановление/диагностика без порчи файлов.

---

## 6. Интеграция с существующим плеером

### 6.1. Windows

| Область | Изменение в S1 (планируемое) | Не изменяется |
| --- | --- | --- |
| `src/main` | новые модули `sync/*`, регистрация IPC, жизненный цикл Sync-сервера по экрану Sync, выбор syncRoot, вызов существующего `scanFolders` | `src/main/protocols.ts` (`volna-media://`/`volna-cover://`), логика воспроизведения/окон, существующие IPC-каналы |
| `src/preload` | экспорт `window.volna.sync` (типизированные команды/события) | существующий `window.volna` API и контекстная изоляция |
| `src/renderer` | экран/компоненты Sync, обработка `playlistProjectionRequested` через существующий Zustand-store и `saveUser` | плеер, очередь, статистика, лайки/история, существующие плейлисты (кроме зеркал) |
| `src/shared` | `src/shared/sync/*` (чистые функции/типы) + тесты | `library.ts`, `types.ts`, `queue.ts`, `stats.ts` (кроме добавления типов Sync вне пользовательского состояния) |
| Сканер | переиспользуется `scanFolders`; после публикации — пересканирование | формат `library.json`, правила `incomplete`/`unavailablePaths` |
| Хранилище | `sync.sqlite` в `%APPDATA%\Volna\sync` (WAL, `.bak`) | `state.json` (конверт v2/checksum/`.bak`), `library.json` |
| Зависимости | драйвер SQLite, mDNS-библиотека, при необходимости TLS-утилиты — решение S1 (см. §8.2) | без изменений в S0 |

### 6.2. Android

| Область | Изменение в S1 (планируемое) | Не изменяется |
| --- | --- | --- |
| Нативный слой | новый пакет `ru.volna.player.sync.*`, плагин `VolnaSyncPlugin`, регистрация в `MainActivity`, SAF/SSL/Keystore/NSD-код | `PlaybackService` (Media3), существующее воспроизведение, `VolnaNativePlugin` кроме переиспользования/выделения SAF-утилит |
| WebView UI | экран Sync, обработка проекций плейлистов в Zustand-store, отображение конфликтов/планов/трансферов | существующие экраны воспроизведения/статистики/настроек, `src/mobile/store.ts` формат `state_json` v3 |
| Manifest/разрешения | необходимые разрешения S1: `INTERNET` (есть), `ACCESS_NETWORK_STATE`, камера (только для QR, runtime), уточнения для NSD; без фонового сервиса. **Обязательно:** отключить Android Auto Backup для Sync-данных — `android:allowBackup="false"` либо `dataExtractionRules`/`fullBackupContent`, исключающие `volna_sync.db`, секретные prefs и файлы ключей (текущий манифест 1.3.0 имеет `allowBackup="true"`) | `PlaybackService` в манифесте, существующие разрешения/источник SAF |
| Хранилище | `volna_sync.db` (приватная БД), ключи Keystore/fallback-ключ; всё вне Auto Backup | `SharedPreferences("volna_state")/state_json`, существующие папки/библиотека |
| Файлы | выбранное SAF-дерево sync root; `.volna-sync/staging`, `.volna-sync/trash`; публикация документов только атомарным rename/move (провайдер без rename → `PROVIDER_UNSUPPORTED`) | существующие пользовательские папки/файлы вне sync root |
| Сканер | существующий `scanSafTree` (пропускает `.`-имена) + пересканирование после публикации | фильтры сканера (длительность ≥ 30 с, мелкие файлы < 20 KiB, скрытые имена), дедупликация, формат библиотеки |

### 6.3. Владение данными

| Данные | Владелец | Кто пишет |
| --- | --- | --- |
| `state.json` (Windows) | рендерер плеера | только рендерер через `saveUser`; Sync инициирует проекцию событиями |
| `state_json` (Android) | JS Zustand-store | только JS-store; нативный Sync не пишет SharedPreferences |
| `library.json` / библиотека Android | сканер плеера | только существующий сканер |
| `sync.sqlite` / `volna_sync.db` | Sync Engine | только Sync Engine (main/native) |
| Файлы `source_original` | пользователь | никто в Sync; только чтение |
| Файлы `sync_replica` в syncRoot | Sync Engine | только TransferManager после полной проверки; перенос в trash при tombstone |
| Ключи/сертификат | ОС-хранилище (DPAPI/Keystore) | IdentityService; renderer/WebView не имеют доступа |
| Trash | пользователь/Sync | перенос только `sync_replica`; очистка — только явным действием пользователя |

### 6.4. Что остаётся нетронутым

- Логика воспроизведения, очередь, статистика, лайки, история, громкость, обложки, темы.
- Существующие форматы и версии: `LIBRARY_VERSION = 1`, `UserData.version = 1`, конверт `state.json` v2, `state_json` v3.
- `volna-media://`/`volna-cover://` и их Range-обработчики.
- Существующие unit/E2E-тесты и их поведение; релизы/установщики S0 не меняет.

---

## 7. Трассировка утверждённых решений

| # | Решение | Как реализовано в архитектуре/документах | Проверка |
| --- | --- | --- | --- |
| 1 | Двусторонняя синхронизация Windows ↔ Android | Обе стороны — клиент и сервер `LocalNetworkTransport`; протокол симметричен (A инициирует, B подтверждает; действия в обе стороны); планировщик строит передачи в обоих направлениях (S0_PROTOCOL §2.3, §3; S0_ARCHITECTURE §3.4–3.5) | SYNC-01…03, 07, 09 |
| 2 | Android-хранение в SAF-папке | Sync root — SAF-дерево с persistable read/write; staging/trash внутри `.volna-sync`; публикация через `DocumentsContract` только атомарным rename/move; провайдер без rename → `PROVIDER_UNSUPPORTED` до создания финального документа (S0_DATA_MODEL §2.2, S0_SECURITY §7, S0_ARCHITECTURE §2.4, §3.5) | SYNC-01, XFER-11/13, CONF-10/11, DATA-03/10, SEC-10 |
| 3 | COPY файлов без перекодирования/изменения + снимок метаданных | `ContentBlob`/`contentHash` по точным байтам; `MetadataSnapshot` хранится в версии и не пересчитывается при копировании; теги/байты файлов не изменяются (S0_IDENTITY §1, §3.2; S0_ARCHITECTURE §3.5) | ID-12, SYNC-01/02/07, CONF-13 |
| 4 | ASK: автообнаружение в LAN, запуск только с подтверждением | mDNS-обнаружение только в активном режиме; discovery не запускает Sync; `POST /v1/sessions` → `pending_confirmation`; B принимает/отклоняет; A подтверждает запуск (S0_SECURITY §6, S0_PROTOCOL §3.3, S0_ARCHITECTURE §3.4, §4.6) | ASK-01…09, ASK-14 |
| 5 | Первичное сопряжение: QR + временный токен + подтверждение доверия | Pairing offer TTL 120 с, 32-байтный токен (в БД только hash), ECDSA P-256, pin SPKI по QR, SAS, подтверждение на обеих сторонах, финализация `Devices`, лимит попыток (S0_SECURITY §3) | PAIR-01…14, SEC-14 |
| 6 | Транспорт Local Network / Wi-Fi / HTTPS | `SyncTransport` → `LocalNetworkTransport`: TLS 1.3/1.2, pinning SPKI, HTTPS-запросы и потоки, bind только на частные адреса, без UPnP/публичных интерфейсов (S0_ARCHITECTURE §4, S0_SECURITY §4.3, §6) | PAIR-03, SEC-06/07, ASK-02 |
| 7 | Облако — только будущая возможность, без реализации | `CloudTransport` описан как будущий адаптер того же `SyncTransport`; в S0/S1 не реализуется, зависимости/вызовы не добавляются (S0_ARCHITECTURE §4.4, §8.4) | SEC-16, COMP-01 |
| 8 | Выборочная синхронизация треков и плейлистов | `SyncPolicies` на peer: `selectedTrackIds`/`selectedPlaylistIds`, `playlistIncludeTracks`, `excludedTrackIds`/`excludedPlaylistIds` (сильнее включения); manifest фильтруется политикой, исключения экспортируются как `exclusions[]`; принятые по плану сущности добавляются в политику получателя и снимаются с исключений (S0_DATA_MODEL §3.8, S0_PROTOCOL §2.2, §2.3) | SYNC-04/05/08, PROTO-09, PRIV-02, DEL-06 |
| 9 | Обе платформы остаются автономными | Sync — отдельная подсистема и БД; плеер/сканер/воспроизведение и существующие форматы не меняются; Sync можно не включать (S0_ARCHITECTURE §1.2, §2, §6) | DATA-01/04/09, COMP-03, ASK-01/14 |
| 10 | Никакого автоматического удаления оригиналов; подтверждённое удаление ≠ локальное удаление копии | `ownership`/`source_original`; `local_removed` (`availability=local_removed` в manifest) и `unavailable` не создают tombstone; повторное скачивание `local_removed` — только по `replicaRequests[]` («Получить снова»); tombstone только явный, на получателе — после одобрения; в trash только `sync_replica`; оригиналы и локальные плейлисты остаются (S0_IDENTITY §3.4, S0_ARCHITECTURE §3.7–3.8, §5.4, §5.5) | DEL-01…07, CONF-03/04/08/11/12, XFER-08 |
| 11 | Отдельный Sync State и журналы | `sync.sqlite`/`volna_sync.db`, таблицы `Devices`, `SyncTracks`, `SyncTrackVersions`, `ContentBlobs`, `TrackReplicas`, `SyncPlaylists`, `PlaylistBindings`, `SyncPolicies`, `TransferJobs`, `Tombstones`, `SyncConflicts`, `SyncEvents`, `SyncMeta`, `PairingOffers`; WAL/транзакции/`.bak` (S0_DATA_MODEL) | DATA-01…10, PROTO-07 |
| 12 | Конфликты, версии, tombstone без потери данных | Матрица конфликтов и алгоритмы разрешения; DAG версий по `parentContentHash`; `parentRevisions` плейлистов; `tombstone_vs_edit`; `superseded` только по явному `supersedesTombstones` (S0_ARCHITECTURE §5, S0_PROTOCOL §2.2–2.3) | CONF-01…15, DEL-02…07 |
| 13 | Тестовая архитектура и независимый аудит | Уровни L0–L5, conformance-векторы, матрица P0/P1/P2, критерии выхода S1 (S0_TEST_PLAN); аудит `tester` (§10) | S0_TEST_PLAN §9, §10 этой архитектуры |

---

## 8. План реализации S1 и критерии выхода

### 8.1. Этапы S1

| Этап | Содержание | Выход/проверка |
| --- | --- | --- |
| **S1-0. Spikes и решения** | Проверить на Windows/Android: TLS pinning SPKI и потоковый `Range` (Node/Java), самоподписанный сертификат и Keystore-ключ для TLS, драйвер SQLite в Electron, mDNS-библиотека Windows, QR-сканер Android; зафиксировать ADR (выбор библиотек/зависимостей) | Прототипы в изолированных ветках/тестах; ADR в `docs/sync/`; подтверждение отсутствия публичного bind/облака |
| **S1-1. Ядро и хранилище** | `SyncStore` (схема/миграции/`.bak`/инварианты), `IdentityService`, `CatalogService` (hash/metadata/import/rediscovery), политика, manifest builder, planner, conflict detection, canonical JSON/`safeName`; общие conformance-векторы для TS и Java | L1-тесты, conformance на обеих платформах, DB-инварианты |
| **S1-2. Транспорт, сопряжение, сессии** | `LocalNetworkTransport` для Windows/Android, discovery, pairing QR/manual + SAS, `Devices`/доверие/отзыв, сессии/подтверждения/одобрение плана, лимиты/TTL/rate limit | L2 loopback + L3 pairing/сессия; PAIR/ASK/SEC-тесты |
| **S1-3. Передача и публикация** | `TransferManager`, chunked/staging/resume/verify/publish/receipt, SQLite-персистентность job, публикация Windows fs и Android SAF, пересканирование, recovery | XFER-01…17, SYNC-01/02/11; L3 E2E Windows↔Android с обрывом/kill |
| **S1-4. Политики, плейлисты, tombstone, конфликты, UI** | Выбор треков/плейлистов, проекция зеркал через renderer/store, конфликт-центр, подтверждение удаления/trash, экран Sync, обработка ошибок; полный набор L3/L4/L5-тестов; обновление документации | Вся матрица P0/P1 из S0_TEST_PLAN; критерии выхода ниже |
| **S1-5. Стабилизация** | Негативные/фаззинг-тесты, утечки, совместимость, документация, независимое ревью | Definition of Done (S0_TEST_PLAN §7) |

### 8.2. Решения, которые должны быть приняты до кодирования (S1-0)

1. **TLS/HTTP стек** Windows (Node TLS/HTTPS или библиотека) и Android (`SSLSocket`/`HttpsURLConnection`/OkHttp) с проверкой SPKI pin, TLS 1.3/1.2, потоковым Range и корректным закрытием; конкретный механизм pin в Node (доступ к сертификату/SPKI) и Android (TrustManager/HostnameVerifier) проверен тестом с MITM.
2. **Сертификат/ключ Android:** генерация самоподписанного X.509 и интеграция Keystore-ключа с `SSLContext`/`KeyManager`; ключ подписи и ключ TLS — одна и та же пара; fallback — один программный ключ в приватном хранилище (та же пара для подписей и TLS), с явной пометкой и записью в ADR. Одновременно закрыть **Android Auto Backup**: `allowBackup="false"` либо `dataExtractionRules`/`fullBackupContent`, исключающие `volna_sync.db`, секретные prefs и файлы ключей (в 1.3.0 `allowBackup="true"`).
3. **SQLite на Windows:** драйвер (встроенный модуль Node, если доступен в Electron, или нативный модуль с rebuild) с WAL/backup API; отсутствие ломки упаковки/установщика.
4. **mDNS на Windows:** библиотека/сервис; ручной endpoint обязателен как fallback.
5. **QR-сканер Android:** камера + выбранная зависимость (или ручной ввод URI как обязательный fallback); без камеры функция доступна вручную.
6. **Лимиты/дефолты:** максимальный размер файла (рекомендуется 2 GiB), `chunkSizeBytes` (4 MiB по умолчанию, минимум 64 KiB), TTL/таймауты, число параллельных передач (по умолчанию 1–2).
7. **UI-потоки:** точные экраны для discovery/pairing/SAS/подтверждения плана/конфликтов/trash; кнопки по умолчанию — безопасные (отмена).
8. **Retention:** в S1 не удалять автоматически trash/tombstones/events/versions; зафиксировать минимальные правила хранения и ручное восстановление.
9. **Канонизация и подписи:** реализовать `stableStringify` строго по RFC 8785 в TS и Java (не переиспользовать JS-специфичный `stableStringify` из `src/main/store.ts` без сверки), утвердить conformance-векторы из S0_TEST_PLAN §3.3 (canonical request/pair/SAS/digest) до начала S1-1; одинаковые байты и подписи на обеих платформах.
10. **Публикация без перезаписи:** Windows — механика `fs.link`+`unlink`/`COPYFILE_EXCL` в уникальное имя с `publishTargetLocator` и recovery; Android SAF — проверка поддержки `renameDocument`/`moveDocument` провайдером до выбора sync-root и `PROVIDER_UNSUPPORTED` до создания финального документа. Покрыть тестами XFER-11/13/15.
11. **Политики/манифест:** реализовать `exclusions[]`, `replicas[availability=local_removed]`, `replicaRequests[]` и `parentRevisions`/`supersedesTombstones` ровно по S0_PROTOCOL §2.2–2.3; тесты на отсутствие повторных предложений (local_removed/unavailable/исключение) и на конкурентные плейлисты с разными counter.

### 8.3. Критерии выхода

Критерии выхода S1 — в [S0_TEST_PLAN.md §7](S0_TEST_PLAN.md): все P0-сценарии (Windows/Android/E2E), безопасность, сохранность данных, совместимость с существующими тестами и плеером, независимое ревью. S1 не может быть объявлен завершённым при открытых P0-замечаниях или изменении поведения воспроизведения.

### 8.4. Явно вне S1

- `CloudTransport` и любые облачные сервисы/аккаунты/телеметрия.
- Фоновая синхронизация без открытого приложения, постоянно работающий сервер, автозапуск сервера, UPnP/NAT-пробивание.
- Синхронизация лайков, истории, статистики, очереди, громкости, обложек, настроек.
- Автоматическое удаление оригиналов, автоматическая очистка trash/версий, «умное» слияние версий без пользователя.
- Мультиплатформенные аккаунты/облачный identity; в v1 доверие только по QR-сопряжению.

---

## 9. Риски, допущения, открытые вопросы

### 9.1. Риски и меры

| Риск | Влияние | Мера |
| --- | --- | --- |
| Keystore-ключ Android не поддерживается напрямую TLS `KeyManager` / нужен сертификат | Блокировка Android TLS-сервера | Spike S1-0; fallback — один программный ключ в приватном хранилище для подписей и TLS с явной маркировкой; тесты pinning |
| Android Auto Backup (`allowBackup="true"` в текущем манифесте) выгружает БД/доверие/fallback-ключ в Google Drive | Утечка/восстановление доверия без Keystore-ключа | В S1 `allowBackup="false"` или `dataExtractionRules`/`fullBackupContent` с исключением `volna_sync.db`, секретных prefs и файлов ключей; тесты DATA-11/SEC-17 |
| Расхождение канонизации/подписей между TS и Java (RFC 8785, LF, кодировки SAS) | Несовместимость протокола/отказ аутентификации | Нормативный §1.2 S0_PROTOCOL; общие conformance-векторы (S0_TEST_PLAN §3.3) обязательны до S1-1; взаимная проверка подписей TS↔Java |
| Ошибки SPKI pinning в Node/Java (системные CA, hostname) | MITM/обход доверия | Отдельные тесты с подменным сертификатом до отправки данных; код-ревью; не использовать `rejectUnauthorized:false` без проверки SPKI |
| SAF-провайдеры не поддерживают rename/move, медленные/облачные, отзывают разрешения | Сбои публикации/передачи | Провайдер без atomic rename/move не пригоден как sync-root (`PROVIDER_UNSUPPORTED` до создания финального документа, без частичного аудиофайла); `unavailable` без удаления; проверка провайдера при выборе; тесты XFER-13; рекомендация локального хранилища для sync root |
| Windows: гонка `rename`/перезапись существующего файла или отсутствие hardlink (FAT/exFAT) | Потеря/перезапись пользовательского файла | Уникальное имя с `[contentHash12]`/UUID; `fs.link`+`unlink`; fallback `COPYFILE_EXCL` с `publishTargetLocator` и recovery; `rename` поверх существующего запрещён; тесты XFER-11/15 |
| Windows SQLite/mDNS зависимости ломают упаковку/установщик | Регресс существующего приложения | Spike S1-0; встроенные возможности Electron/Node в приоритете; обязательный прогон существующих 47 unit + desktop E2E + сборка |
| mDNS заблокирован роутером/брандмауэром | Устройства не находят друг друга | Fallback: ручной endpoint/QR, сохранённые адреса; понятные ошибки; тест ASK-04 |
| Windows Firewall/частные сети | Сервер недоступен или неверно классифицирован | Запрос разрешения только для частных сетей; отказ не ломает плеер; bind только на частные адреса; тест |
| Android WebView приостанавливается/убивается при сворачивании | Обрыв сессии/проекции | Только активный режим с открытым экраном; job → `interrupted`, возобновление после возврата; идемпотентные проекции |
| Большие файлы/медленный Wi-Fi/мало места | Долгая передача, сбои | Потоковость, resume, preflight свободного места (S1), лимит размера, понятные ошибки |
| Существующее Android-состояние (`state_json` без checksum/бэкапа, фильтрация `validIds`) | Потеря привязок при сбоях/недоступности SAF | Sync не смешивается с `state_json`, хранит собственные `availability`/`localLocator`, не выводит удаление из библиотеки; проекции идемпотентны; исправление `state_json` — вне Sync |
| Дубликаты/дедупликация Android (один `Track` на несколько файлов) | Неоднозначная проекция | Реплики привязаны к реальным файлам; `localTrackId` может совпадать у реплик; проекция детерминированно выбирает реплику |
| Расхождение часов устройств > ±120 с | Отказ аутентификации запросов | Понятная ошибка/подсказка проверить время; S1-настройка допуска (не ослаблять безопасность молча) |
| Утечка данных через логи/manifest/mDNS/QR | Приватность | Лимиты полей, белый список, тесты PRIV-01/SEC-12, запрет путей/ID на проводе |
| Потеря Sync DB / переустановка Android | Потеря доверия/каталога | Повторное сопряжение и восстановление по файлам/`contentHash`; файлы в sync root не удаляются; `deviceId` новый — старые доверия не наследуются |
| Пользовательские ошибки при удалении | Потеря данных | Явный диалог с объяснением, безопасная кнопка по умолчанию, trash для `sync_replica`, оригиналы не трогаются, понятные статусы |
| Один syncRoot на устройство в v1 | Смена корня не автоматизирована | Зафиксировано в допущениях; смена корня в S1 — явная перенастройка (старые реплики помечаются `unavailable`/переимпорт по hash), без скрытого удаления файлов |

### 9.2. Допущения

- Устройства пользователя находятся в одной частной LAN (домашний Wi-Fi/роутер), поддерживают TLS 1.2+ и ECDSA P-256; пользователь может одновременно подтвердить действие на обоих устройствах.
- Файлы — обычные локальные/SAF-документы, доступные для чтения целиком; музыкальные файлы не DRM-защищены (обход DRM не входит в задачу).
- Пользователь имеет права на синхронизируемые файлы; приложение не является облачным сервисом и не передаёт данные третьим лицам.
- Android-устройство позволяет устанавливать S1-сборку и выдавать разрешения (SAF-дерево, камера для QR, сеть); Windows позволяет выбрать syncRoot и при необходимости разрешить приложению частную сеть в брандмауэре.
- Выбранный SAF-провайдер поддерживает `renameDocument`/`moveDocument` (иначе он отклоняется как sync-root с `PROVIDER_UNSUPPORTED`); пользователь может выбрать локальное хранилище.
- Android Auto Backup отключён для Sync-данных/ключей; облачные резервные копии Sync State не используются.
- В S1 сохраняется один syncRoot на устройство и один активный peer-сеанс на peer; большее число — будущее расширение.

### 9.3. Открытые вопросы (решить в S1-0/ADR)

1. Конкретные TLS/HTTP-библиотеки и способ pinning SPKI на Node и Android; способ генерации самоподписанного X.509 на Android.
2. Драйвер SQLite для Electron/Windows и его упаковка.
3. mDNS-библиотека Windows; точные разрешения Android для NSD.
4. QR-сканер Android (библиотека/камера) и UX ручного ввода.
5. Точные UI-сценарии разрешения конфликтов, «Получить снова», восстановления из trash и локальной правки зеркала плейлиста.
6. Политика retention для trash/tombstones/events/versions в будущем (в S1 — без автоудаления).
7. Поведение при смене syncRoot и при наличии нескольких музыкальных папок (в v1 — один корень; смена — явная перенастройка).

---

## 10. Верификация S0 и независимый аудит

### 10.1. Статические проверки S0

Выполнены без изменения кода:

- В `E:\Volna\docs\sync\` ровно 7 документов S0 (`S0_AUDIT.md`, `S0_IDENTITY.md`, `S0_PROTOCOL.md`, `S0_DATA_MODEL.md`, `S0_SECURITY.md`, `S0_TEST_PLAN.md`, `S0_ARCHITECTURE.md`); все внутренние Markdown-ссылки ведут на существующие файлы.
- Все 15 fenced-блоков `json` (1 в `S0_AUDIT`, 11 в `S0_PROTOCOL`, 3 в `S0_SECURITY`) синтаксически валидны; плейсхолдеры `<...>` используются только как иллюстративные значения в строках.
- Канонические идентификаторы и состояния сверены между документами; запрещённые локальные ID/пути/URI в проводных примерах отсутствуют (только в правилах и локальных таблицах).
- `git -C E:\Volna status --short`: только ранее существовавшие untracked `android/`, `dist-mobile/` и новый `docs/sync/`; `git diff` пуст; HEAD `main` — `f023b9c`; Android worktree `E:\temp\tmp\opencode\volna-android-wt` — detached HEAD `90cf0a4` (ветка `android` в основном репозитории указывает на тот же коммит), чистый. Код, зависимости и релизы не изменены.
- `pnpm test` в `E:\Volna`: 4 файла, 47 тестов — все пройдены; `pnpm typecheck` (по отчёту аудитора) — без ошибок. E2E-прогоны в S0 не запускались (код не менялся).

### 10.2. Независимый аудит `tester`

**Раунд 1.** Независимый субагент `tester` проверил 7 документов, сверил факты с кодом Windows и Android, прогнал статические проверки и тесты. Вердикт раунда 1: **к `S0 Complete` не готово** — 3 блокера S0, 7 Major и 10 Minor/Nit (m01–m10). Все замечания рассмотрены и устранены в документах:

- **S0-B01** (повторные предложения/скачивание при `local_removed`/`unavailable`/исключении): в manifest введены `availability = local_removed`, `replicaRequests[]` (`redownloadRequested`), `exclusions[]`; политика получила `excludedTrackIds`/`excludedPlaylistIds` (сильнее включения); планировщик не предлагает передачи/применения для реплик в любом состоянии и исключённых сущностей; «Получить снова» — явный запрос; тесты CONF-08/10/16/17, ID-17, PRIV-02.
- **S0-B02** (разные counter при конкурентных правках): версии трека сравниваются по DAG `parentContentHash`; плейлисты получили транзитивное множество `parentRevisions`; fast-forward только при вхождении применённой ревизии в `parentRevisions`; иначе `content_version`/`playlist_edit`; тесты CONF-05/15/16/20.
- **S0-B03** (`устаревший tombstone` против `tombstone_vs_edit`): tombstone устаревает только при явном маркере `supersedesTombstones` у активной ревизии; в раунде 2 правило дополнительно переведено на причинную базу tombstone (см. N-01 ниже), чтобы конкурентная ветка с меньшим counter не перетиралась; тесты CONF-03/18/19/21/22.
- **Major:** определён `planDigest` по семантическому телу без волатильных ID (M01); добавлен нормативный раздел канонизации §1.2 — RFC 8785, LF без завершающего LF, raw path, кодировки DER/base64url/hex, точная байтовая грамматика SAS, одна ключевая пара для подписей и TLS (M02); добавлены `excludedTrackIds`/`excludedPlaylistIds` (M03); закрыт Android Auto Backup (`allowBackup="false"`/правила исключения `volna_sync.db`, prefs, ключей) (M04); SAF-публикация только атомарным `renameDocument`/`moveDocument`, иначе `PROVIDER_UNSUPPORTED` до создания финального документа (M05); Windows-публикация без перезаписи через `fs.link`/`COPYFILE_EXCL` в уникальное имя с `publishTargetLocator` и recovery (M06); повторный импорт после tombstone создаёт новый `SyncTrack`, добавлено явное восстановление с `supersedesTombstones` (M07).
- **Minor:** `complete` передаёт только свою `finalManifestRevision` и получает ревизию B в ответе; `contentBlobs[]` — ровно 4 поля; одобрение плана стороной покрывает весь план; добавлены `FILE_TOO_LARGE`/`PROVIDER_UNSUPPORTED`, убран неверный Range из `INVALID_REQUEST`; `PairingOffers.pairingClaimId`; единое имя `volna_sync.db`; удалён черновой вопрос в Identity; исправлены факты аудита о MediaStore и SAF-фильтре `size < 20000`; описана реактивация реплик/статусов после восстановления.

**Раунд 2.** Повторная независимая проверка подтвердила закрытие всех замечаний раунда 1, но выявила новые: 1 Blocker (N-01), 4 Major (N-02–N-05), 4 Minor (N-06–N-09) и 3 Nit (N-10–N-12). Все они устранены:

- **N-01** (tombstone перетирал конкурентную ветку с меньшим counter): tombstone получил причинную базу — `baseRevisionCounter`/`baseRevisionDeviceId`, `basePrimaryContentHashes` (непустой массив primary-голов трека), `baseParentRevisions` (транзитивные предки базовой ревизии плейлиста); применение проверяет покрытие цели по DAG `parentContentHash` (трек) или по `baseRevision`/`baseParentRevisions` (плейлист), сравнение только counter запрещено; конкурентная ветка с любым counter, включая меньший, даёт `tombstone_vs_edit`; тесты CONF-21/22, `revision_cases`.
- **N-02** (ошибочное `ИЛИ` в условии `apply_tombstone`): условие переписано без `ИЛИ`: покрытая цель/отсутствие сущности → `apply_tombstone`; непокрытая с маркером `supersedesTombstones` и большим counter → stale (действие не создаётся); непокрытая без маркера → `tombstone_vs_edit` (действие не создаётся).
- **N-03** (равенство ревизий/версий): явно закреплено в `S0_PROTOCOL`, `S0_IDENTITY`, `S0_ARCHITECTURE` и тестах PROTO-05/SYNC-06, что равные ревизии плейлиста (`counter`+`deviceId`) и равные `primaryContentHash` означают отсутствие действий/конфликта.
- **N-04** (противоречие «0/1/2 родителя»): в `S0_ARCHITECTURE §5.1` указано «0, 1 или 2 непосредственных родителя; `parentRevisions` — транзитивное замыкание всех предков».
- **N-05** (восстановление `SyncPlaylist` без `parentRevisions`): при применении tombstone `revisionCounter = max(active.revision.counter, tombstone.revision.counter)` (монотонность закреплена в раунде 3), для плейлиста `parentRevisions = {baseRevision} ∪ baseParentRevisions`. Восстановление задаёт `parentRevisions = {tombstone.revision} ∪ {все головы/база} ∪ их parentRevisions`, поэтому принимается и стороной с tombstone, и стороной с конкурентной веткой; тест CONF-19 (включая плейлист) и CONF-22.
- **N-06**: `applicationState = superseded` tombstone не экспортируется в manifest; отмена передаётся через `active.supersedesTombstones`; обновлены протокол/модель/архитектура и PROTO-10.
- **N-07**: из планировщика убрано не наблюдаемое инициатором условие «зеркало цели не изменено вручную»; fingerprint проверяет цель при применении `apply_playlist` и при расхождении создаёт `playlist_edit`; тест CONF-06.
- **N-08**: в таблицы `S0_IDENTITY` добавлены `SyncTrack.supersedesTombstones` и `TrackReplica.redownloadRequested`.
- **N-09**: `excludedPlaylistIds` исключает только плейлист и не меняет `selectedTrackIds`/`excludedTrackIds`; треки синхронизируются, только если они есть в `selectedTrackIds` и не исключены отдельно (UI предлагает отдельный выбор); тест CONF-16, матрица §5.2.
- **N-10**: исправлены формулировка про worktree (detached HEAD `90cf0a4`) и количество Minor/Nit раунда 1 (10).
- **N-11**: recovery после успешной `fs.link`-публикации удаляет оставшийся staging этого job; тест XFER-15, модель/архитектура/протокол.
- **N-12**: в матрице §5.2 строка 7 — «>1 активный `SyncTrack`».

**Раунд 3.** Независимая проверка подтвердила закрытие N-01…N-12, но выявила новый Blocker (R3-01), 4 Minor (R3-02, R3-03, R3-04, R3-06) и 2 Nit (R3-05, R3-07). Все они устранены:

- **R3-01** (покрытый причинной базой восстановленный трек с прежней primary-версией снова получал `apply_tombstone`): stale-проверка (`tombstoneId ∈ supersedesTombstones` и `active.revision.counter > tombstone.revision.counter`) сделана **безусловной и приоритетной** перед проверкой покрытия во всех документах; `apply_tombstone` создаётся только если цель не stale и (отсутствует или покрыта). Тест CONF-23.
- **R3-02** (применение tombstone могло уменьшить `revisionCounter`): закреплено `revisionCounter = max(active.revision.counter, tombstone.revision.counter)`, `updatedByDeviceId` — автор ревизии с максимальным counter (при равенстве — автор tombstone); тест CONF-24, DATA-06.
- **R3-03** (сортировка новых полей tombstone для digest): задана сортировка `basePrimaryContentHashes` по hex и `baseParentRevisions` по `(counter, deviceId)` в протоколе/модели/conformance (`manifest_digest`, `revision_cases`).
- **R3-04** (переход стороны, уже применившей tombstone, при получении активной ревизии с `supersedesTombstones`): описана полная реактивация — статус `active`, ревизия/`primaryContentHash`/`parentRevisions`/`entries`/`name` из активной ревизии, tombstone `superseded` (не экспортируется), реплики из trash возвращаются в syncRoot с проверкой SHA-256 либо `local_removed` + `redownloadRequested`, зеркало `detached_tombstoned` перепривязывается/проецируется; тест CONF-25.
- **R3-05** (формулировка про `baseParentRevisions`): уточнено, что поля причинной базы обязательны всегда, пустой `baseParentRevisions = []` допустим для первой ревизии плейлиста, непустой `basePrimaryContentHashes` обязателен только для трека.
- **R3-06** (планировщик не видел `applicationState` цели): правило «если `TB` уже присутствует в `tombstones[]` manifest-а цели — tombstone уже применён/ожидает, `apply_tombstone` не создаётся»; `superseded` не экспортируется и распознаётся stale-проверкой; тест CONF-26(а).
- **R3-07** (tombstone для отсутствующей у цели сущности): создаётся только запись `Tombstones` (без `SyncTrack`/`SyncPlaylist`-оболочки с `primaryContentHash = null`), ID добавляется в `selected*` политики peer-а; тесты CONF-26(б), DATA-06.

**Раунд 4.** Независимая проверка подтвердила закрытие R3-01…R3-07, но выявила Major **R4-01** (исключение `apply_playlist`/реактивация не ограничены целью без активной сущности: возможен пропуск `playlist_edit` и перезапись конкурентной правки при активном плейлисте с tombstone в конфликте), 2 битые ссылки на несуществующий подраздел модели (R4-02) и Minor/Nit R4-03…R4-06. Все они устранены:

- **R4-01:** исключение «не создавать `apply_playlist`» ограничено целью, у которой в `playlists[]` **нет активного плейлиста** (tombstoned/отсутствует); при наличии активного `L` действуют обычные правила (`L == R`, `L ∈ R.parentRevisions`, `R ∈ L.parentRevisions`, иначе `playlist_edit`). Реактивация выполняется только у стороны **без активной сущности**; при активной конкурентной E реактивация не применяется и действуют обычные правила (`playlist_edit`/`content_version`/равенство/fast-forward). Аналогичное ограничение добавлено для `transfer_blob` (только если у получателя нет активного трека). Тест CONF-27 (плейлист и трек).
- **R4-02:** битые ссылки на несуществующий подраздел заменены на `S0_DATA_MODEL §4, инвариант 7`; битых ссылок на разделы нет.
- **R4-03:** в `S0_IDENTITY §4` добавлен полный порядок проверки tombstone (включая шаг «`TB` уже в `tombstones[]` цели», различение случая с активной E и без неё, конфликт `tombstone_vs_edit` в `plan.conflicts`).
- **R4-04:** в правиле `transfer_blob` явно определено `E` — активная ревизия трека в manifest отправителя (источник `transfer_blob`).
- **R4-05:** реактивация не выполняется, если сущность исключена этой стороной для peer-а (до явного снятия исключения); условие добавлено в протокол/Identity/модель/архитектуру и тест CONF-25 (вариант с исключением).
- **R4-06:** если у цели есть активная E и `TB` уже в `tombstones[]` цели (неурегулированное сосуществование, не stale), планировщик включает `tombstone_vs_edit` в `plan.conflicts` и не создаёт `apply_tombstone`; конфликт виден инициатору; тест CONF-26(в).

**Раунд 5.** Независимая проверка подтвердила закрытие R4-01…R4-06; блокеров и Major-противоречий не осталось. Найдены только 2 Minor и 2 Nit (R5-01…R5-05), не влияющие на обязательные требования; **итоговый вердикт независимого аудита: `S0 Complete` — да**. Замечания R5-01…R5-05 также устранены косметической правкой после вердикта:

- **R5-01:** в матрице §5.2 строка 18 убрана устаревшая оговорка «и не покрывающий её базой» — stale-правило действует независимо от покрытия.
- **R5-02:** в §5.3 (реактивация в `tombstone_vs_edit`) добавлены условия «нет активной сущности» и «сущность не исключена для peer-а; при исключении реактивация не выполняется до снятия исключения».
- **R5-03:** инвариант 8 `S0_IDENTITY` уточнён: tombstone применяется к покрытой цели; при отсутствии активной сущности создаётся только запись `Tombstones`; stale-проверка приоритетна и не зависит от покрытия.
- **R5-04:** во всех правилах реактивации явно указаны состояния tombstone `originated`/`applied`/`pending` (не `superseded`/`conflict`); тест CONF-25 обновлён.
- **R5-05:** в правиле `transfer_blob` ревизия-источник обозначена `ER` (чтобы не смешивать с сущностью `E`).

**Итог S0:** все 7 документов S0 созданы и согласованы; независимый аудит `tester` (5 раундов, с повторной проверкой исправлений) вынес вердикт **`S0 Complete` — да**; код, зависимости, релизы и пользовательские данные не изменялись. Допустим переход к S1 по этапам §8.1.
