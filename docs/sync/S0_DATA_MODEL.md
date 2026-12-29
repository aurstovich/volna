# Volna Sync — S0: Sync State / Data Model

Статус: **S0 (проектирование)**. Схема не реализована; существующие `library.json`, `state.json`, `state_json` в S0 не изменяются.

Связанные документы: [S0_IDENTITY.md](S0_IDENTITY.md), [S0_PROTOCOL.md](S0_PROTOCOL.md), [S0_ARCHITECTURE.md](S0_ARCHITECTURE.md), [S0_SECURITY.md](S0_SECURITY.md).

---

## 1. Почему отдельное хранилище

Sync State **не смешивается** с существующим пользовательским состоянием плеера:

- Windows `state.json` — это `UserData` плеера (лайки, плейлисты, история, статистика, очередь, громкость, обложки) + настройки папок; он принадлежит рендереру и сохраняется через `window.volna.saveUser` с debounce 120 мс. Его формат и жизненный цикл не подходят для транзакционных заданий передачи, ревизий и журналов.
- Windows `library.json` — кэш результата сканирования, который пересобирается и меняется при каждом `scanFolders`; Sync не может считать его стабильным каталогом идентичности.
- Android `state_json` в `SharedPreferences` — монолитный JSON версии 3, сохраняемый с debounce 150 мс; при сканировании он фильтрует `likes/queue/playlists` по текущей библиотеке. Хранить в нём Sync-реплики, задания и tombstone опасно и необратимо.
- Sync State требует: транзакций (SQLite), собственных ревизий/версий, внешних ключей, журнала передачи, устойчивости к падению/обрыву, независимости от пересканирования библиотеки и хранения секретов отдельно от пользовательских данных.

Поэтому каждая платформа получает **отдельную локальную базу Sync State**; существующие файлы плеера остаются нетронутыми. Интеграция S1 — только через явные адаптеры и проекции (создание sync-реплик, зеркал плейлистов) с использованием существующих API/форматов, а не запись Sync-таблиц в `state.json`/`library.json`.

---

## 2. Физическое размещение

В v1 у каждого устройства один `syncRoot` (Windows — одна выбранная папка, Android — одно выбранное SAF-дерево). Это упрощает staging/trash и проверку путей; смена корня в S1 — явная перенастройка без скрытого удаления файлов.

### 2.1. Windows

| Что | Где | Примечание |
| --- | --- | --- |
| Sync DB | `%APPDATA%\Volna\sync\sync.sqlite` (или `VOLNA_USER_DATA\sync\sync.sqlite`) | SQLite, WAL, `foreign_keys=ON`; вне `state.json` |
| Резервная копия DB | `%APPDATA%\Volna\sync\sync.sqlite.bak` | создаётся SQLite backup API перед миграцией схемы и периодически/при корректном завершении; не является источником истины для плеера |
| Staging входящих файлов | `<syncRoot>\.volna-sync\staging\<jobId>.part` | в пределах тома sync-корня для атомарного rename; скрытая папка (начинается с `.`) — существующий сканер Windows её пропускает |
| Trash подтверждённых удалений | `<syncRoot>\.volna-sync\trash\<tombstoneId>\<safeName>` | только для `sync_replica`; оригиналы не попадают |
| Временные метаданные | `<syncRoot>\.volna-sync\tmp\` (если нужно) | очищается при старте/завершении операций |

`syncRoot` Windows — выбранная пользователем папка (может совпадать с музыкальной папкой или быть отдельной; вложенные `.volna-sync` сканером не индексируются). Пути к staging/trash никогда не попадают в manifest.

### 2.2. Android

| Что | Где | Примечание |
| --- | --- | --- |
| Sync DB | приватная БД приложения `volna_sync.db` (`Context.getDatabasePath("volna_sync.db")`, SQLiteOpenHelper) | не `SharedPreferences`, не `state_json`; вне SAF-корня; вне Auto Backup |
| Ключи/доверие | Android Keystore (ключ устройства) + `Devices` в `volna_sync.db` | см. S0_SECURITY.md; fallback-ключ тоже не попадает в Auto Backup |
| Staging | `<syncTree>/.volna-sync/staging/<jobId>.part` (SAF document) | создаётся только внутри выбранного sync-дерева; существующий SAF-сканер пропускает папки/файлы на `.` |
| Trash | `<syncTree>/.volna-sync/trash/<tombstoneId>/<safeName>` | только `sync_replica` |
| Sync root | один выбранный SAF tree URI (`ACTION_OPEN_DOCUMENT_TREE`, `takePersistableUriPermission` на чтение/запись) | пользователь выбирает отдельную sync-папку; Sync не пишет за пределы дерева; провайдер обязан поддерживать атомарный rename/move |

**Android Auto Backup.** В текущем `AndroidManifest.xml` Android-версии 1.3.0 указано `android:allowBackup="true"`. В S1 Sync обязан либо установить `android:allowBackup="false"`, либо явно исключить `volna_sync.db`, `shared_prefs` с секретами/Sync-состоянием и файлы fallback-ключа через `dataExtractionRules`/`fullBackupContent`. Облачный бэкап Sync State, `Devices`/доверия и ключей недопустим: иначе возможны выгрузка БД/ключа в Google Drive и восстановление `localDeviceId`/доверия без соответствующего Keystore-ключа. Требование проверяется тестами DATA-11/SEC-17.

Android SQLite — встроенный (`android.database.sqlite`); Windows — SQLite через драйвер, доступный в среде Electron/Node (конкретный драйвер выбирается в S1; архитектура требует транзакций/WAL, а не конкретной библиотеки). `schemaVersion` Sync DB версионируется отдельно от `LIBRARY_VERSION`, `UserData.version`, `state.json` (2) и `state_json` (3).

---

## 3. Сущности Sync State

Ниже — канонические имена таблиц/полей. В JSON-протоколе используются те же имена в camelCase; в SQLite допустим snake_case, однозначно отображаемый 1:1.

### 3.1. `Devices` (доверенные и известные устройства)

| Поле | Тип | Ключи/ограничения |
| --- | --- | --- |
| `deviceId` | `dev_<uuid>` | PK |
| `displayName` | string | |
| `platform` | `'windows' \| 'android'` | |
| `appVersion` | string | последняя известная |
| `identityPublicKey` | string (base64 DER SPKI) | ключ ECDSA P-256 |
| `tlsSpkiSha256` | string (64 hex) | закреплённый отпечаток сертификата/ключа |
| `protocolMin`, `protocolMax` | string | |
| `trustState` | `'pending' \| 'trusted' \| 'revoked'` | по умолчанию `trusted` после pairing |
| `pairedAt` | RFC 3339 \| null | |
| `revokedAt` | RFC 3339 \| null | |
| `lastSeenAt` | RFC 3339 \| null | |
| `lastKnownManifestRevision` | integer \| null | последняя полученная ревизия manifest этого peer-а |
| `lastSyncAt` | RFC 3339 \| null | |

Локальное устройство хранится в `SyncMeta` (`localDeviceId`, `localDisplayName`, `platform`, `appVersion`, `identityKeyAlias`, `tlsCertRef`). `Devices` содержит только peer-устройства; локальная строка в `Devices` не создаётся.

### 3.2. `SyncTracks`

| Поле | Тип | Ключи/ограничения |
| --- | --- | --- |
| `syncTrackId` | `st_<uuid>` | PK |
| `status` | `'active' \| 'tombstoned'` | default `active` |
| `primaryContentHash` | 64 hex \| null | FK → `ContentBlobs`; nullable только при конфликте версий |
| `revisionCounter` | integer ≥ 1 | |
| `updatedByDeviceId` | `dev_<uuid>` | |
| `originDeviceId` | `dev_<uuid>` | |
| `supersedesTombstonesJson` | JSON `tombstoneId[]`, default `[]` | tombstone-ы, явно отменённые этой активной ревизией (разрешение `tombstone_vs_edit` в пользу восстановления / явное восстановление) |
| `createdAt`, `updatedAt` | RFC 3339 | |

Индекс: `(status)`.

### 3.3. `SyncTrackVersions`

| Поле | Тип | Ключи/ограничения |
| --- | --- | --- |
| `syncTrackId` | `st_<uuid>` | PK (часть), FK → `SyncTracks` ON DELETE RESTRICT |
| `contentHash` | 64 hex | PK (часть), FK → `ContentBlobs` |
| `originDeviceId` | `dev_<uuid>` | |
| `parentContentHash` | 64 hex \| null | FK → `ContentBlobs`; логически — версия того же трека (проверяется движком) |
| `status` | `'primary' \| 'superseded' \| 'conflict'` | |
| `metadataJson` | text (JSON `MetadataSnapshot`) | снимок исходных метаданных |
| `createdAt` | RFC 3339 | |

Ограничения: PK `(syncTrackId, contentHash)`; индекс `(syncTrackId, status)`; не более одной строки `status='primary'` на трек (частичный уникальный индекс или проверка в транзакции).

### 3.4. `ContentBlobs`

| Поле | Тип | Ключи/ограничения |
| --- | --- | --- |
| `contentHash` | 64 hex | PK |
| `sizeBytes` | integer ≥ 0 | |
| `mimeType` | string | |
| `extension` | string | без точки, ≤ 16 символов |
| `chunkSizeBytes` | integer | default `4194304` (4 MiB) |
| `chunkHashesJson` | text (JSON string[]) \| null | кэш SHA-256 чанков, если файл доступен локально; проверяется по `sizeBytes`/`chunkSizeBytes` |
| `firstSeenByDeviceId` | `dev_<uuid>` | |
| `createdAt` | RFC 3339 | |

В manifest/blob-обмене участвуют только `contentHash`, `sizeBytes`, `mimeType`, `extension`; `createdAt`, `chunkSizeBytes`, `chunkHashesJson`, `firstSeenByDeviceId` не передаются в manifest (`chunkSizeBytes` и `chunkHashes` — в `meta` endpoint передачи).

### 3.5. `TrackReplicas`

| Поле | Тип | Ключи/ограничения |
| --- | --- | --- |
| `replicaId` | `rep_<uuid>` | PK |
| `syncTrackId` | `st_<uuid>` | FK → `SyncTracks`; FK `(syncTrackId, contentHash)` → `SyncTrackVersions` |
| `contentHash` | 64 hex | FK → `ContentBlobs` |
| `deviceId` | `dev_<uuid>` | локальный `localDeviceId`; UNIQUE `(deviceId, syncTrackId, contentHash)` |
| `ownership` | `'source_original' \| 'sync_replica'` | |
| `state` | `'available' \| 'unavailable' \| 'local_removed' \| 'tombstoned'` | `local_removed` экспортируется в manifest как `availability: local_removed` |
| `redownloadRequested` | boolean, default `false` | явное «Получить снова» для `local_removed`; экспортируется в manifest как `replicaRequests[]`; сбрасывается после успешной публикации |
| `localTrackId` | string \| null | `tr_…` плеера; индекс `(localTrackId)` |
| `localLocator` | string \| null | путь/URI, только локально; не экспортируется |
| `sizeBytes` | integer | |
| `mtimeMs` | integer \| null | |
| `lastVerifiedAt` | RFC 3339 \| null | |
| `removedAt` | RFC 3339 \| null | |
| `createdAt`, `updatedAt` | RFC 3339 | |

Индексы: `(syncTrackId, contentHash)`, `(state)`, `(localTrackId)`.

### 3.6. `SyncPlaylists`

| Поле | Тип | Ключи/ограничения |
| --- | --- | --- |
| `syncPlaylistId` | `sp_<uuid>` | PK |
| `name` | string | |
| `entriesJson` | text (JSON `string[]` из `syncTrackId`, без дублей) | порядок значим |
| `revisionCounter` | integer ≥ 1 | |
| `updatedByDeviceId` | `dev_<uuid>` | |
| `parentRevisionsJson` | JSON `{counter, deviceId}[]`, default `[]` | все известные ревизии-предки (транзитивное замыкание, включая непосредственного родителя; сама ревизия не входит): `[]` у первой, `{текущая} ∪ её предки` у обычной правки, объединение веток (головы + предки) у разрешения конфликта; fast-forward, только если применённая ревизия входит в этот набор |
| `supersedesTombstonesJson` | JSON `tombstoneId[]`, default `[]` | tombstone-ы, отменённые активной ревизией (восстановление) |
| `status` | `'active' \| 'tombstoned'` | |
| `createdAt`, `updatedAt` | RFC 3339 | |

Инварианты ревизий: новая ревизия (включая локальную правку зеркала) получает `revisionCounter = max(известные для плейлиста) + 1`; `parentRevisions` — транзитивное множество всех известных предков, включая непосредственного родителя (`{C} ∪ C.parentRevisions` для правки от `C`; объединение обеих веток для разрешения конфликта). Fast-forward/конфликт определяются по вхождению в `parentRevisions` (S0_PROTOCOL §2.2–2.3), а не только по сравнению counter.

### 3.7. `PlaylistBindings`

| Поле | Тип | Ключи/ограничения |
| --- | --- | --- |
| `syncPlaylistId` | `sp_<uuid>` | PK, FK → `SyncPlaylists` |
| `localPlaylistId` | `pl_…` | UNIQUE; остаётся ссылкой на локальный плейлист и после tombstone (привязка `detached_tombstoned`), поэтому не обнуляется |
| `state` | `'active' \| 'local_detached' \| 'detached_tombstoned'` | |
| `lastAppliedRevisionCounter` | integer | |
| `lastAppliedByDeviceId` | `dev_<uuid>` | |
| `lastAppliedFingerprint` | 64 hex SHA-256 | отпечаток локального зеркала в каноническом виде |
| `updatedAt` | RFC 3339 | |

Канонический отпечаток локального зеркала: SHA-256 от `stableStringify({ name, syncTrackIds })`, где `syncTrackIds` — упорядоченные `syncTrackId`, соответствующие текущим `trackIds` локального плейлиста через локальные реплики (для записей без локальной реплики — пропуск; для сравнения используется проекция, см. S0_ARCHITECTURE.md).

### 3.8. `SyncPolicies`

Одна политика на peer (`peerDeviceId` уникален):

| Поле | Тип | Значение v1.0 |
| --- | --- | --- |
| `policyId` | `pol_<uuid>` | PK |
| `peerDeviceId` | `dev_<uuid>` | UNIQUE, FK → `Devices` |
| `direction` | enum | `'bidirectional'` (утверждённое решение; поле для будущего расширения) |
| `selectedTrackIdsJson` | JSON `syncTrackId[]` | выбранные пользователем композиции; пополняется принятыми по одобренному плану треками; ID tombstoned-сущностей сохраняется, пока пользователь явно не уберёт его |
| `selectedPlaylistIdsJson` | JSON `syncPlaylistId[]` | выбранные пользователем плейлисты; пополняется принятыми по одобренному плану плейлистами |
| `playlistIncludeTracks` | boolean | default `true`: участники выбранного плейлиста автоматически входят в область синхронизации |
| `excludedTrackIdsJson` | JSON `syncTrackId[]` | явные исключения треков; сильнее включения плейлистом; экспортируются в manifest как `exclusions[]`; исключённый трек не предлагается peer-у и не принимается по плану без явного снятия исключения (при одобрении плана принятые треки удаляются из исключений) |
| `excludedPlaylistIdsJson` | JSON `syncPlaylistId[]` | явные исключения плейлистов; сильнее `selectedPlaylistIds`; экспортируются в `exclusions[]`; блокируют `apply_playlist`; не меняют `selectedTrackIds`/`excludedTrackIds` (треки плейлиста синхронизируются, только если они есть в `selectedTrackIds` и не исключены отдельно); снимаются при одобрении плана |
| `contentUpdateMode` | enum | `'keep_versions'` (все версии сохраняются; автоудаления старых реплик нет) |
| `tombstoneMode` | enum | `'managed_replicas_to_trash'` (оригиналы не трогаются) |
| `playlistConflictMode` | enum | `'manual'` (конкурентные правки — решение пользователя) |
| `sessionConfirmation` | enum | `'always_ask'` (подтверждение запуска обязательно) |
| `createdAt`, `updatedAt` | RFC 3339 | |

### 3.9. `TransferJobs`

| Поле | Тип | Ключи/ограничения |
| --- | --- | --- |
| `jobId` | `job_<uuid>` | PK |
| `sessionId` | `ses_<uuid>` | индекс |
| `planId` | `plan_<uuid>` | |
| `peerDeviceId` | `dev_<uuid>` | |
| `direction` | `'send' \| 'receive'` | локальное направление |
| `syncTrackId` | `st_<uuid>` | |
| `contentHash` | 64 hex | |
| `expectedSizeBytes` | integer | |
| `chunkSizeBytes` | integer | |
| `bytesCommitted` | integer | последняя подтверждённая граница чанка |
| `state` | `'planned' \| 'queued' \| 'transferring' \| 'verifying' \| 'publishing' \| 'completed' \| 'interrupted' \| 'failed' \| 'cancelled'` | |
| `attempt` | integer ≥ 1 | |
| `errorCode` | string \| null | код из S0_PROTOCOL.md |
| `errorMessage` | string \| null | |
| `stagingRelPath` | string \| null | относительно `.volna-sync/staging`, генерируется из `jobId` |
| `publishTargetLocator` | string \| null | локальный путь/ID финального документа, создаваемого при публикации (для recovery частичной публикации; не передаётся) |
| `createdAt`, `updatedAt`, `completedAt` | RFC 3339 | |

Индексы: `(sessionId, state)`, `(contentHash)`.

### 3.10. `Tombstones`

| Поле | Тип | Ключи/ограничения |
| --- | --- | --- |
| `tombstoneId` | `tb_<uuid>` | PK |
| `entityType` | `'track' \| 'playlist'` | |
| `entityId` | `st_…` или `sp_…` | |
| `baseRevisionCounter` | integer | counter ревизии сущности, которую видел пользователь при удалении |
| `baseRevisionDeviceId` | `dev_<uuid>` | автор базовой ревизии (причинная база для плейлиста; для трека — автор ревизии) |
| `basePrimaryContentHashesJson` | JSON `contentHash[]`, default `[]` | для `track`: непустой массив primary-голов на момент удаления (обычно 1; при «удалить везде» — все конфликтующие головы), отсортирован по возрастанию hex; для `playlist`: `[]` |
| `baseParentRevisionsJson` | JSON `{counter, deviceId}[]`, default `[]` | для `playlist`: транзитивное множество предков базовой ревизии, отсортировано по `(counter, deviceId)`; пустой `[]` допустим для первой ревизии; для `track`: `[]` |
| `revisionCounter` | integer | ревизия tombstone-события; всегда `baseRevisionCounter + 1` |
| `revisionDeviceId` | `dev_<uuid>` | автор tombstone |
| `deletedByDeviceId` | `dev_<uuid>` | |
| `deletedAt` | RFC 3339 | |
| `reason` | `'user_confirmed'` | только явное действие |
| `applicationState` | `'originated' \| 'pending' \| 'applied' \| 'conflict' \| 'superseded'` | локальное состояние применения; `superseded` — tombstone отменён активной ревизией; **в manifest не экспортируется** (экспортируются только состояния != `superseded`) |
| `appliedAt` | RFC 3339 \| null | |

UNIQUE `(entityType, entityId, revisionCounter, revisionDeviceId)`; индекс `(entityType, entityId)`.

Причинная база обязательна: поля `baseRevisionCounter`, `baseRevisionDeviceId`, `basePrimaryContentHashesJson`, `baseParentRevisionsJson` присутствуют всегда; для трека `basePrimaryContentHashesJson` непустой, для плейлиста `baseParentRevisionsJson = []` допустим для первой ревизии. Tombstone трека создаётся только для активного трека с `primaryContentHash != null` (при открытом `content_version` сначала требуется разрешение конфликта). Применение tombstone обновляет у сущности `status = tombstoned`, `revisionCounter = max(active.revisionCounter (если активная сущность есть), revisionCounter tombstone)` (счётчик никогда не уменьшается), `updatedByDeviceId` — автор ревизии с максимальным counter (при равенстве — `revisionDeviceId` tombstone); для `SyncPlaylist` — `parentRevisionsJson = {baseRevision} ∪ baseParentRevisions`; для `SyncTrack` версии/`primaryContentHash` сохраняются как история. Если активной сущности у цели нет, создаётся только запись `Tombstones` (без `SyncTrack`/`SyncPlaylist`-оболочки); ID сущности добавляется в `selectedTrackIds`/`selectedPlaylistIds` политики peer-а, чтобы tombstone экспортировался и не предлагался повторно.

### 3.11. `SyncConflicts`

| Поле | Тип | Ключи/ограничения |
| --- | --- | --- |
| `conflictId` | `cf_<uuid>` | PK |
| `kind` | `'content_version' \| 'playlist_edit' \| 'tombstone_vs_edit'` | |
| `entityType` | `'track' \| 'playlist'` | |
| `entityId` | `st_…` / `sp_…` | |
| `summary` | string | для UI |
| `candidatesJson` | JSON | хэши версий/ревизии/варианты сторон |
| `status` | `'open' \| 'resolved'` | |
| `resolutionJson` | JSON \| null | выбранная primary-версия/итоговая ревизия |
| `detectedAt`, `resolvedAt` | RFC 3339 | |

Конфликты — локальные наблюдаемые записи; `conflictId` из плана сохраняется обеими сторонами для согласованного отображения, но источник истины разрешения — новая ревизия сущности, а не строка конфликта.

### 3.12. `SyncEvents` (append-only журнал)

| Поле | Тип | Смысл |
| --- | --- | --- |
| `eventId` | integer autoincrement | PK |
| `type` | enum | `device_paired`, `device_revoked`, `session_created`, `session_accepted`, `session_declined`, `manifest_received`, `plan_proposed`, `plan_approved`, `plan_rejected`, `transfer_started`, `transfer_progress`, `transfer_interrupted`, `transfer_completed`, `transfer_failed`, `replica_added`, `replica_updated`, `replica_removed_local`, `replica_unavailable`, `version_created`, `version_metadata_mismatch`, `conflict_detected`, `conflict_resolved`, `tombstone_created`, `tombstone_applied`, `playlist_updated`, `playlist_detached`, `policy_updated`, `session_completed`, `session_cancelled` |
| `sessionId`, `peerDeviceId`, `entityType`, `entityId` | nullable | контекст |
| `payloadJson` | text | детали без секретов/путей, пригодные для диагностики |
| `createdAt` | RFC 3339 | |

Журнал локален, не передаётся по сети; очистка/ротация — по политике retention (например, 90 дней) в S1, с сохранением событий, на которые ссылаются незавершённые задания/конфликты.

### 3.13. `SyncMeta` и `PairingOffers`

`SyncMeta` (key/value или одна строка):

| Ключ | Смысл |
| --- | --- |
| `schemaVersion` | версия схемы Sync DB (начинается с 1; миграции только вперёд) |
| `localDeviceId` | `dev_<uuid>` |
| `localDisplayName` | имя устройства в сети |
| `platform` | `'windows' \| 'android'` |
| `appVersion` | string |
| `identityKeyAlias` | string; ссылка на ключ в хранилище ОС (сам ключ в БД не хранится) |
| `tlsCertRef` | string; ссылка на самоподписанный сертификат устройства |
| `manifestRevision` | целое ≥ 0, глобальная ревизия manifest |
| `createdAt` | RFC 3339 |

`PairingOffers` (временная таблица или память, очищается по TTL/при старте):

| Поле | Смысл |
| --- | --- |
| `pairingOfferId` | `po_<uuid>` |
| `pairingClaimId` | `pc_<uuid>`; создаётся при принятом claim, используется в `confirm`; null до claim |
| `tokenHash` | SHA-256 одноразового pairing token (сам токен не хранится) |
| `expiresAt` | TTL (120 с) |
| `status` | `'open' \| 'claimed' \| 'confirmed' \| 'expired' \| 'cancelled'` |
| `claimJson` | данные claim (устройство B, публичный ключ, nonce, подпись, SAS-транскрипт) |
| `failedAttempts` | счётчик (лимит 5 — offer сгорает) |

---

## 4. Транзакционные инварианты

1. Любое изменение `SyncTracks`, `SyncTrackVersions`, `TrackReplicas` (изменение `state/ownership/локальных полей`), `SyncPlaylists`, `Tombstones` и `SyncPolicies` выполняется в одной SQLite-транзакции с:
   - увеличением `SyncMeta.manifestRevision` на 1 (если изменение влияет на manifest для любого peer-а; локальные `unavailable`→`available` тоже влияют на manifest и увеличивают ревизию);
   - записью соответствующего `SyncEvents`.
2. `TrackReplicas.state = local_removed` не меняет `SyncTracks` и не создаёт `Tombstones`; меняется только локальная реплика и manifest-ревизия. Реплика остаётся в manifest с `availability = local_removed`, чтобы отправитель не предлагал версию снова; `redownloadRequested = true` экспортируется как `replicaRequests`, сбрасывается после успешной публикации (реплика возвращается в `available`).
3. `Tombstones` создаются только явной операцией пользователя; автоматические правила (недоступность, отсутствие в manifest, локальное удаление, исключение из политики) их не создают.
4. Передача файла не меняет `SyncTracks`/`SyncTrackVersions`, пока файл не проверен и не опубликован; только после `publishing` создаётся/обновляется `TrackReplicas` (`sync_replica`, `available`). Если для `(deviceId, syncTrackId, contentHash)` уже была `local_removed`-реплика (явный запрос «Получить снова»), она возвращается в `available` с новым `localLocator`.
5. При старте после сбоя:
   - job в `transferring`/`verifying` без активной сессии → `interrupted` (staging сохраняется, `bytesCommitted` — последняя сохранённая граница чанка);
   - job в `publishing`: если финальный файл с верным SHA-256 == `contentHash` уже существует → завершить (`completed`), при этом удалить оставшийся staging этого job (например, kill между `fs.link(staging, final)` и `fs.unlink(staging)`); если использовался Windows fallback-копированием и файл по `publishTargetLocator` неполный/неверный — удалить/переместить в trash только этот файл, созданный данным job, job → `failed`/`interrupted` (существующие файлы не трогаются); на Android SAF при отсутствии атомарного rename job переходит в `failed` (`PROVIDER_UNSUPPORTED`) до создания финального документа;
   - сессии без активности дольше TTL → `expired`/`cancelled`.
6. Внешние ключи: `PRAGMA foreign_keys = ON`. Удаление строк каталога не должно каскадно удалять файлы; физические файлы управляются только через явные операции/trash.
7. Восстановление tombstoned-сущности (разрешение `tombstone_vs_edit` в пользу восстановления или явное восстановление): `SyncTrack`/`SyncPlaylist.status` → `active`; `revisionCounter = max(все наблюдаемые, включая tombstone и конфликтующие ветки) + 1`; `updatedByDeviceId = local`; в `supersedesTombstonesJson` добавляются все отменяемые `tombstoneId`; для `SyncPlaylist` `parentRevisionsJson = {tombstone.revision} ∪ {все конфликтующие/наблюдаемые активные головы} ∪ {baseRevision} ∪ baseParentRevisions ∪ parentRevisions перечисленных` (чтобы и сторона с применённым tombstone, и сторона с конкурентной веткой приняли ревизию как fast-forward); `Tombstones.applicationState` → `superseded` (не экспортируется в manifest); реплики: `source_original` → `available` (файл на месте), `sync_replica` из trash → возвращается в syncRoot и `available` (либо, если файла нет, `local_removed` с `redownloadRequested = true` для последующей загрузки); `tombstoned`-реплики без файла → `local_removed`/`available` по факту. Устаревший tombstone не применяется на других устройствах (S0_PROTOCOL §2.2–2.3). **Сторона, имеющая tombstone в состоянии `originated`/`applied`/`pending`** (не `superseded`/`conflict`; включая инициатора), **не имеющая активной сущности** и **не исключившая сущность для peer-а**, при получении активной ревизии с `tombstoneId ∈ supersedesTombstonesJson` и `revisionCounter > tombstone.revisionCounter` и применении одобренного плана (manifest-ревизия, без отдельного действия `actions`; план может быть пустым) выполняет те же переходы (если активная сущность уже есть — действуют обычные правила `playlist_edit`/`content_version`/равенство/fast-forward; если исключена — реактивация не выполняется до снятия исключения): статус → `active`, ревизия/`primaryContentHash`/`parentRevisions`/`entries`/`name` берутся из активной ревизии, `SyncTrackVersions` при необходимости дополняются версиями/`MetadataSnapshot` из manifest, `Tombstones.applicationState` → `superseded`, `source_original` → `available`, `sync_replica` из `.volna-sync/trash/<tombstoneId>/` возвращаются в syncRoot и после проверки SHA-256 → `available` (если файла нет — `local_removed` + `redownloadRequested = true`), `tombstoned` без файла → `local_removed`; привязка плейлиста `detached_tombstoned` → `active` (зеркало проецируется, при отсутствии создаётся).
8. Исключения из политики (`excludedTrackIdsJson`/`excludedPlaylistIdsJson`) — локальное решение пользователя; они не меняют `SyncTracks`/`SyncPlaylists`, не создают tombstone и экспортируются в manifest как `exclusions[]`; при одобрении плана принятые сущности удаляются из исключений и добавляются в `selected*`. `excludedPlaylistIds` исключает только плейлист (`apply_playlist` не создаётся) и не меняет `selectedTrackIds`/`excludedTrackIds`: его треки продолжают синхронизироваться как отдельные, если они есть в `selectedTrackIds` и не исключены через `excludedTrackIds`; UI при исключении плейлиста предлагает отдельно исключить его треки.
9. `Tombstones.applicationState = superseded` не экспортируется в manifest; запись tombstone остаётся локальной историей. Поля причинной базы обязательны всегда; для трека `basePrimaryContentHashesJson` непустой, для плейлиста `baseParentRevisionsJson = []` допустим для первой ревизии. Сравнение только `baseRevisionCounter` запрещено; stale-проверка (`tombstoneId ∈ supersedesTombstones` и `active.revisionCounter > tombstone.revisionCounter`) приоритетна и действует независимо от покрытия причинной базой. Tombstone для отсутствующей у цели сущности создаёт только запись `Tombstones` (ID добавляется в политику peer-а), без `SyncTrack`/`SyncPlaylist`-оболочки.

---

## 5. Соответствие «таблица → протокол»

| Сущность Sync State | Manifest / Protocol | Что не передаётся |
| --- | --- | --- |
| `Devices` | `DeviceDescriptor` (часть pairing/info); `deviceId/displayName/platform/appVersion` в manifest | `trustState`, `lastSeenAt`, ключи peer-а (публичный ключ передаётся при pairing), `lastSyncAt` |
| `SyncTracks` | `tracks[]` (активные; `supersedesTombstones`), `tombstones[]` | tombstoned не в `tracks`; `originDeviceId` передаётся как поле трека/аналог |
| `SyncTrackVersions` | `tracks[].versions[]` с `metadata` | — |
| `ContentBlobs` | `contentBlobs[]`: только `contentHash/sizeBytes/mimeType/extension`; `chunkSizeBytes`/`chunkHashes` — в `meta` endpoint | `createdAt`, `chunkSizeBytes`, `chunkHashesJson`, `firstSeenByDeviceId` |
| `TrackReplicas` | `replicas[]`: `replicaId/syncTrackId/contentHash/availability` (`available`/`unavailable`/`local_removed`); `replicaRequests[]`: `(syncTrackId, contentHash)` при `redownloadRequested = true` | `localTrackId`, `localLocator`, `ownership`, `tombstoned`-реплики, `mtimeMs`, `lastVerifiedAt`, `removedAt`, сам флаг `redownloadRequested` (передаётся только через `replicaRequests`) |
| `SyncPlaylists` | `playlists[]` (`syncPlaylistId/name/entries/revision/parentRevisions/supersedesTombstones/createdAt/updatedAt`) | — |
| `PlaylistBindings` | — (локально) | всё |
| `SyncPolicies` | влияет на фильтрацию manifest; `excludedTrackIds`/`excludedPlaylistIds` → `exclusions[]` | `selected*`, `playlistIncludeTracks`, режимы, `policyId` |
| `TransferJobs` | `TransferJob` (протокол/состояние) | `stagingRelPath`, `publishTargetLocator` |
| `Tombstones` | `tombstones[]` (глобальные поля, включая причинную базу; **кроме** `applicationState = superseded`), `apply_tombstone` action | `applicationState`, `appliedAt`; `superseded`-tombstone не экспортируется |
| `SyncConflicts` | `TransferPlan.conflicts` (`conflictId/kind/entityType/entityId/summary/requiresUser`) | `candidatesJson` (детали только локально/в UI) |
| `SyncEvents` | — | всё |
| `SyncMeta` | `manifest.revision` | `schemaVersion`, `localDeviceId` (последний передаётся как `device.deviceId`) |

---

## 6. Связь с существующими данными плеера

| Данные плеера | Владелец | Как использует Sync (S1) |
| --- | --- | --- |
| `state.json` / `state_json` (лайки, плейлисты, история, статистика, очередь) | существующий плеер | только чтение через адаптер для выбора треков/плейлистов; запись — только при явной проекции плейлиста через существующие операции сохранения, без добавления Sync-полей в формат |
| `library.json` / библиотека Android | сканер плеера | источник `Track`/`Album`/`Artist` и локальных `Track.id` для привязки `TrackReplicas`; не является источником истины об удалении в Sync |
| Файлы музыки (`source_original`) | пользователь | чтение для хэширования/передачи; никогда не изменяются и не удаляются Sync |
| Sync-реплики (`sync_replica`) в sync-корне | Volna Sync | создаются/публикуются/перемещаются в trash только Sync; после публикации становятся обычными файлами в папке, которые сканер плеера может включить в библиотеку |
| Обложки/кэши | существующий плеер | не синхронизируются; встроенные обложки — часть неизменяемых байтов файла |

Важно: скрытая папка `.volna-sync` внутри sync-корня не должна индексироваться существующими сканерами (Windows пропускает имена на `.`; Android SAF-сканер пропускает скрытые каталоги). Это проверено по коду (`src/main/scanner.ts:isSkippedDirectory`, `VolnaNativePlugin.scanSafTree`).

---

## 7. Что не входит в Sync State v1

- Медиафайлы как BLOB-ы в SQLite (файлы лежат в файловой системе/SAF; в БД только метаданные и пути/URI).
- Лайки, история, статистика, очередь, громкость, темы, обложки, настройки сканирования.
- Полный кэш manifest-ов других устройств (нужны только `lastKnownManifestRevision`; manifest-ы живут в рамках сессии/времени).
- Облачные учётные записи и токены (будущий CloudTransport использует свои защищённые учётные данные, не смешиваясь с `Devices`/Sync State без отдельной модели).
- Автоматическая сборка мусора медиафайлов: очистка `.volna-sync/trash` и неиспользуемых blob-ов — только явная/по расписанию с подтверждением, в S1 не обязательна.
