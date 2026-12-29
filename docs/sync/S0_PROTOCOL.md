# Volna Sync — S0: Sync Protocol

Статус: **S0 (проектирование)**. Протокол не реализован; сетевых компонентов в S0 нет.

Связанные документы: [S0_IDENTITY.md](S0_IDENTITY.md), [S0_DATA_MODEL.md](S0_DATA_MODEL.md), [S0_SECURITY.md](S0_SECURITY.md), [S0_ARCHITECTURE.md](S0_ARCHITECTURE.md).

---

## 1. Базовые соглашения

- **Версия протокола:** `protocolVersion = "1.0"` (major.minor). `schemaVersion = 1` для JSON-схем manifest/plan.
- **Транспорт:** HTTPS поверх `LocalNetworkTransport` (S1). Протокол не знает о сокетах, mDNS и конкретной библиотеке TLS; все запросы/ответы и потоки байтов предоставляет `SyncTransport` (см. S0_ARCHITECTURE.md).
- **Формат:** управляющие сообщения — `application/json; charset=utf-8`; содержимое blob — `application/octet-stream`. Все временные метки — RFC 3339 UTC (`2026-12-29T12:34:56Z`). Все хэши — lowercase hex SHA-256 (64 символа), если не указано иное.
- **Идентификаторы и сущности:** только из S0_IDENTITY.md. Локальные `tr_*`, `pl_*`, абсолютные пути и `content://` URI на провод не попадают.
- **Кодирование имён:** `Content-Disposition`/имена файлов не используются для выбора пути на приёмнике; приёмник генерирует безопасное локальное имя сам (см. S0_SECURITY.md и S0_DATA_MODEL.md).
- **Идемпотентность:** повторный запрос с тем же `jobId`/`receipt`/`planDigest` не создаёт дублей; повторное использование одноразовых токенов сопряжения запрещено.

### 1.1. Аутентификация запросов

После сопряжения каждое устройство имеет ключ идентичности ECDSA P-256 и самоподписанный сертификат; TLS-соединение проверяется по закреплённому отпечатку SPKI (S0_SECURITY.md). Дополнительно каждый запрос подписывается ключом идентичности:

```text
X-Volna-Device: dev_<uuid>
X-Volna-Session: ses_<uuid>        (для сессионных запросов; для pairing — отсутствует)
X-Volna-Timestamp: 2026-12-29T12:34:56Z
X-Volna-Nonce: <base64url без '=' от 16 случайных байт>
X-Volna-Signature: <base64url без '=' от ASN.1 DER ECDSA P-256 SHA-256>
```

Каноническая строка подписи:

```text
VOLNA-SYNC-REQUEST-V1
<METHOD>
<path-with-query>
<X-Volna-Device>
<X-Volna-Session или "-">
<X-Volna-Timestamp>
<X-Volna-Nonce>
<lowercase hex SHA-256 от точных байтов тела запроса; для пустого тела — SHA-256 пустой строки>
```

Все строки canonical-строк разделяются одним LF (`\n`, 0x0A); завершающего LF после последней строки нет. `<METHOD>` — `GET` или `POST`; `<path-with-query>` — исходный request-target (`/v1/...` с query, процентированное ASCII, без нормализации/декодирования); `<lowercase hex SHA-256...>` — 64 hex-символа нижнего регистра; для пустого тела — SHA-256 от нуля байт (`e3b0c442...`). Подпись — ECDSA P-256 с SHA-256 над UTF-8 байтами canonical-строки, ASN.1 DER, base64url без padding.

Правила проверки: отпечаток TLS-сертификата равен закреплённому `tlsSpkiSha256` доверенного устройства; `X-Volna-Device` совпадает с отправителем и доверенным устройством; для сессионных запросов — участник сессии; `Timestamp` в пределах ±120 секунд; `Nonce` не повторялся в этой сессии (LRU на время ≥ 5 минут); подпись валидна. Ошибка → `401 AUTH_FAILED` (или `403 DEVICE_NOT_TRUSTED`/`DEVICE_REVOKED`). Для pairing-запросов используются отдельные канонические строки `VOLNA-SYNC-PAIR-CLAIM-V1`/`-CONFIRM-V1` (S0_SECURITY.md).

### 1.2. Канонизация и кодировки v1.0

Эти правила обязательны для обеих реализаций (Windows TS и Android Java) и проверяются общими conformance-векторами (S0_TEST_PLAN.md §3.3).

**`stableStringify(value)`** — канонизация JSON по **RFC 8785 (JSON Canonicalization Scheme, JCS)**:

- результат — UTF-8 байты без BOM и без незначащих пробелов; разделители — `,` и `:`; строки экранируются по RFC 8785/JSON (минимальное экранирование: `\"`, `\\`, управляющие `\b\f\n\r\t` и `\u00XX` для остальных < 0x20; не-ASCII символы — как UTF-8, без `\u`-экранирования);
- ключи объектов сортируются по правилам RFC 8785 (по UTF-16 code units); массивы сохраняют порядок, если для конкретного поля не задано правило сортировки; `null`, `true`, `false` — литералы; отсутствующие/`undefined` поля в объект не включаются (в протоколе все обязательные поля присутствуют явно, nullable-поля — `null`);
- числа — только целые в диапазоне `[-(2^53−1), 2^53−1]`, без `-0`, дробных и `NaN`/`Infinity`; временные метки — строки RFC 3339 UTC (`YYYY-MM-DDTHH:MM:SSZ`); SHA-256 — 64 hex lower; `contentHash` — 64 hex lower;
- канонизация не нормализует Unicode-строки: строки должны приходить уже в NFC (нормализация выполняется при захвате метаданных/именах, S0_IDENTITY §3.2); байты строк в canonical JSON — их точное UTF-8 представление. Строки не обрезаются и не меняют регистр при канонизации.

**Общие кодировки:**

| Значение | Кодировка |
| --- | --- |
| `identityPublicKey`, `SPKI` | DER SubjectPublicKeyInfo, base64 (стандартный алфавит с padding) в JSON; сырые DER-байты — в криптографических хэшах/SAS |
| `tlsSpkiSha256` | lowercase hex SHA-256 от DER SubjectPublicKeyInfo сертификата/ключа |
| Подписи ECDSA (запросы, pairing) | ASN.1 DER, base64url без `=` (в заголовках/JSON) |
| `X-Volna-Nonce`, `claimNonce`, `serverNonce` | base64url без `=` от 16 случайных байт; в SAS — декодированные 16 байт |
| `token` (pairing) | base64url без `=` от 32 случайных байт; `sha256(token)` — lowercase hex 64 |
| `sasCode` | строка из 6 десятичных цифр с ведущими нулями |
| Подпись canonical-строк | ECDSA P-256 SHA-256, ASN.1 DER, base64url без `=` |

**Один ключ — один отпечаток.** Ключ идентичности устройства и ключ самоподписанного TLS-сертификата — **одна и та же ключевая пара** ECDSA P-256 (включая fallback-режим Android). `identityPublicKey` извлекается из сертификата и должен побайтово совпадать с публичным ключом, которым проверяются подписи запросов/pairing; `tlsSpkiSha256` — SHA-256 от его DER SPKI. Разделять ключ подписи и ключ TLS в v1.0 запрещено.

---

## 2. Объекты протокола

### 2.1. `DeviceDescriptor`

```json
{
  "deviceId": "dev_5b0e7a1c-3a4f-4c8e-9a51-2f0d8e6b7c10",
  "displayName": "Ноутбук",
  "platform": "windows",
  "appVersion": "1.1.1",
  "protocolMin": "1.0",
  "protocolMax": "1.0",
  "tlsSpkiSha256": "4f9c2d...64-hex..."
}
```

`identityPublicKey` (DER SubjectPublicKeyInfo, base64) передаётся в pairing/claim и хранится в `Devices`; это ключ того же самоподписанного TLS-сертификата, что и у `tlsSpkiSha256` (одна ключевая пара, см. §1.2).

### 2.2. Manifest

Manifest — полный снимок синхронизируемой части каталога устройства для конкретного peer-а и его `SyncPolicy`. Он **не содержит** файловых путей, локальных ID, содержимого файлов, лайков/истории/статистики.

Каждый ответ страницы (`ManifestPage`):

```json
{
  "schemaVersion": 1,
  "protocolVersion": "1.0",
  "manifestId": "mf_2a7c1e90-6d5b-4a2f-9c31-5f0e8b7a1d22",
  "device": {
    "deviceId": "dev_5b0e7a1c-3a4f-4c8e-9a51-2f0d8e6b7c10",
    "displayName": "Ноутбук",
    "platform": "windows",
    "appVersion": "1.1.1"
  },
  "revision": 42,
  "generatedAt": "2026-12-29T12:34:56Z",
  "page": { "index": 0, "count": 1 },
  "totals": { "tracks": 1, "replicas": 1, "playlists": 1, "tombstones": 0, "contentBlobs": 1, "exclusions": 0, "replicaRequests": 0 },
  "manifestDigest": "<64-hex SHA-256 канонического полного manifest>",
  "tracks": [
    {
      "syncTrackId": "st_9c2f4d1e-8a77-4b3e-bf02-6d9a1c5e7f33",
      "status": "active",
      "revision": { "counter": 2, "deviceId": "dev_5b0e7a1c-3a4f-4c8e-9a51-2f0d8e6b7c10" },
      "primaryContentHash": "3f79bb7b435b05321651daefd374cdc681dc06faa65e374e38337b88ca046dea",
      "originDeviceId": "dev_5b0e7a1c-3a4f-4c8e-9a51-2f0d8e6b7c10",
      "createdAt": "2026-12-29T10:00:00Z",
      "updatedAt": "2026-12-29T12:00:00Z",
      "supersedesTombstones": [],
      "versions": [
        {
          "contentHash": "3f79bb7b435b05321651daefd374cdc681dc06faa65e374e38337b88ca046dea",
          "originDeviceId": "dev_5b0e7a1c-3a4f-4c8e-9a51-2f0d8e6b7c10",
          "parentContentHash": null,
          "status": "primary",
          "createdAt": "2026-12-29T10:00:00Z",
          "metadata": {
            "schemaVersion": 1,
            "capturedBy": "windows",
            "fileName": "Black Dog.mp3",
            "title": "Black Dog",
            "artist": "SUNRISE",
            "album": "FIRST ALBUM",
            "albumArtist": "SUNRISE",
            "year": 2024,
            "genre": "Rock",
            "trackNo": 1,
            "discNo": 1,
            "durationMs": 132000,
            "bitrate": 320000,
            "sampleRate": 44100,
            "codec": "MPEG 1 Layer 3",
            "mimeType": "audio/mpeg",
            "rawTags": { "title": "Black Dog", "artist": "SUNRISE", "album": "FIRST ALBUM" }
          }
        }
      ]
    }
  ],
  "replicas": [
    {
      "replicaId": "rep_1f4c2fd0-6a0f-4f6d-b05e-3a9d2c7e8b11",
      "syncTrackId": "st_9c2f4d1e-8a77-4b3e-bf02-6d9a1c5e7f33",
      "contentHash": "3f79bb7b435b05321651daefd374cdc681dc06faa65e374e38337b88ca046dea",
      "availability": "available"
    }
  ],
  "playlists": [
    {
      "syncPlaylistId": "sp_6a1d9e2c-5b77-4f0e-8f12-0c3a7b9d4e22",
      "name": "Для дороги",
      "entries": ["st_9c2f4d1e-8a77-4b3e-bf02-6d9a1c5e7f33"],
      "revision": { "counter": 1, "deviceId": "dev_5b0e7a1c-3a4f-4c8e-9a51-2f0d8e6b7c10" },
      "parentRevisions": [],
      "supersedesTombstones": [],
      "createdAt": "2026-12-29T10:05:00Z",
      "updatedAt": "2026-12-29T10:05:00Z"
    }
  ],
  "tombstones": [],
  "exclusions": [],
  "replicaRequests": [],
  "contentBlobs": [
    {
      "contentHash": "3f79bb7b435b05321651daefd374cdc681dc06faa65e374e38337b88ca046dea",
      "sizeBytes": 132775,
      "mimeType": "audio/mpeg",
      "extension": "mp3"
    }
  ]
}
```

Все страницы одного manifest имеют одинаковые `manifestId`, `revision`, `generatedAt`, `totals`, `page.count` и `manifestDigest`; различаются только `page.index` и содержимое массивов. Страницы нумеруются с 0; `page.count` — общее число страниц.

Пример объекта `tombstones[]`:

```json
{
  "tombstoneId": "tb_55555555-5555-4555-8555-555555555555",
  "entityType": "track",
  "entityId": "st_9c2f4d1e-8a77-4b3e-bf02-6d9a1c5e7f33",
  "baseRevisionCounter": 2,
  "baseRevisionDeviceId": "dev_5b0e7a1c-3a4f-4c8e-9a51-2f0d8e6b7c10",
  "basePrimaryContentHashes": ["3f79bb7b435b05321651daefd374cdc681dc06faa65e374e38337b88ca046dea"],
  "baseParentRevisions": [],
  "revision": { "counter": 3, "deviceId": "dev_5b0e7a1c-3a4f-4c8e-9a51-2f0d8e6b7c10" },
  "deletedByDeviceId": "dev_5b0e7a1c-3a4f-4c8e-9a51-2f0d8e6b7c10",
  "deletedAt": "2026-12-29T12:20:00Z",
  "reason": "user_confirmed"
}
```

Для `entityType = "playlist"` поле `basePrimaryContentHashes = []`, а `baseParentRevisions` содержит транзитивное множество предков базовой ревизии (`{baseRevision} ∪ baseParentRevisions` — вся причинная ветка, которую видел удаляющий; при разрешении «удалить везде» — все наблюдаемые головы и их предки). Для `entityType = "track"` поле `basePrimaryContentHashes` — непустой массив primary-голов трека на момент удаления (обычно одна; при «удалить везде» — все конфликтующие головы), `baseParentRevisions = []`. Tombstone всегда несёт причинную базу; одного `baseRevisionCounter` недостаточно.

**Сортировка полей tombstone для канонизации:** `basePrimaryContentHashes` — по возрастанию hex-строк; `baseParentRevisions` — по `(counter, deviceId)` (как `parentRevisions`). Пустой `baseParentRevisions = []` допустим и является нормой для первой ревизии плейлиста; обязательны сами поля причинной базы (`baseRevisionCounter`, `baseRevisionDeviceId`, `basePrimaryContentHashes`, `baseParentRevisions`), а непустой `basePrimaryContentHashes` обязателен только для `entityType = "track"`.

Правила manifest:

- **Область политики.** Политика для peer-а задаёт исходящую область: `selectedTrackIds`, `selectedPlaylistIds`, `playlistIncludeTracks` (default `true`), а также явные исключения `excludedTrackIds`/`excludedPlaylistIds`, которые **сильнее включения** (исключённый трек не попадает в manifest, даже если он входит в выбранный плейлист). В `tracks` попадают активные треки области: выбранные `selectedTrackIds` и, при `playlistIncludeTracks = true`, треки выбранных плейлистов, минус `excludedTrackIds`. В `playlists` попадают выбранные активные плейлисты минус `excludedPlaylistIds`. Tombstoned-сущности в `tracks`/`playlists` не включаются; для них есть запись в `tombstones`.
- **`exclusions[]`.** Для каждой исключённой сущности области (или ранее принятой и затем исключённой пользователем) в manifest передаётся `{ "entityType": "track" | "playlist", "entityId": "st_..." | "sp_..." }` (отсортировано по `(entityType, entityId)`). Исключённые сущности не попадают в `tracks`/`playlists`/`replicas`/`tombstones` и не предлагаются этому peer-у; это не tombstone и не влияет на данные других устройств. При одобрении плана получатель добавляет принятые `syncTrackId`/`syncPlaylistId` в `selected*` и удаляет их из `excluded*`; если этого не сделать, сущность не попадёт в его manifest и предложение повторится.
- **`replicas[]`.** Включаются реплики активных треков области (кроме исключённых) с проводным `availability`: `"available"`, `"unavailable"` или `"local_removed"`. `tombstoned`-реплики не экспортируются. `unavailable` экспортируется, чтобы отправитель знал, что версия у получателя есть, и не пытался скачать её повторно; `local_removed` экспортируется, чтобы отправитель не предлагал удалённую пользователем версию заново.
- **`replicaRequests[]`.** Для реплик с `redownloadRequested = true` (пользователь явно нажал «Получить снова») в manifest передаётся `{ "syncTrackId": "st_...", "contentHash": "..." }` (отсортировано по `(syncTrackId, contentHash)`). Запрос разрешает планировщику создать `transfer_blob` даже при наличии `local_removed`-реплики; после успешной публикации флаг сбрасывается.
- **Tombstones в manifest.** `tombstones` включаются для сущностей, входивших/входящих в область политики (ID остаётся в политике/области, пока сущность не исключена явно), **кроме** tombstone с локальным `applicationState = superseded` — они не экспортируются (устройство узнаёт об их отмене из `active.supersedesTombstones`). Tombstone для исключённой сущности не передаётся (исключение — не удаление). Применение tombstone к активной сущности определяется причинной базой tombstone, а не сравнением counter (детали — §2.3): tombstone покрывает цель, только если её активная primary-версия (трек) равна любому из `basePrimaryContentHashes`/является предком любого из них по `parentContentHash` или её ревизия плейлиста равна `baseRevision`/входит в `baseParentRevisions`; иначе — `tombstone_vs_edit`. Tombstone устаревший (`superseded`) и игнорируется, только если активная сущность имеет `tombstoneId ∈ supersedesTombstones` и `revision.counter > tombstone.revision.counter` — **независимо от того, покрыта ли активная сущность причинной базой tombstone**.
- В `versions` трека присутствуют все известные устройству версии (включая `superseded`/`conflict`), чтобы обеспечить сохранность версий; для канонизации версии внутри трека сортируются по `(createdAt по возрастанию, contentHash по возрастанию)`.
- `primaryContentHash` — строка (64 hex) или `null`. `null` допустим только при открытом конфликте версий (`content_version`), когда пользователь ещё не выбрал основную; в этом случае в `versions` нет версии со статусом `primary` и есть не менее двух версий со статусом `conflict`.
- `supersedesTombstones` (у активных `SyncTrack`/`SyncPlaylist`, по умолчанию `[]`) — отсортированный по возрастанию массив `tombstoneId`, которые данная активная ревизия явно отменяет (результат разрешения `tombstone_vs_edit` в пользу восстановления или явного восстановления удалённого трека).
- `parentRevisions` (у `SyncPlaylist`, по умолчанию `[]`) — отсортированный по `(counter, deviceId)` массив ссылок `{counter, deviceId}` на **все известные ревизии-предки** (транзитивное замыкание, включая непосредственного родителя; сама ревизия не входит): `[]` у первой; у обычной правки от `C` — `{C} ∪ C.parentRevisions`; у разрешения конфликта — `{все головы} ∪ их parentRevisions`; у восстановления из tombstone — `{tombstone.revision} ∪ {все головы/базовая ревизия} ∪ их parentRevisions`. Ревизия `R`, **равная** локальной `L` (`counter` и `deviceId` совпадают), означает отсутствие изменений/конфликта и не требует действий. Иначе `R` может быть fast-forward применена к локальной `L`, только если локальной записи нет или `L` входит в `R.parentRevisions`. Если `R` входит в `L.parentRevisions` — входящая ревизия уже предок (remote отстал); иначе — `playlist_edit` (см. §2.3). Транзитивный набор гарантирует, что несколько последовательных правок одной стороны без синхронизации (например, `2→3→4`) применяются к стороне на `2` как fast-forward.
- `contentBlobs` содержит все blob-ы, на которые ссылаются `tracks` и `replicas` данной области; дубликаты не допускаются. Проводные поля blob: `contentHash`, `sizeBytes`, `mimeType`, `extension` (без `createdAt`/`chunkSizeBytes`/`chunkHashes`/`firstSeenByDeviceId`).
- **Пагинация:** `limit` — 1…1000 элементов на страницу (считаются элементы верхнего уровня: tracks + replicas + playlists + tombstones + contentBlobs + exclusions + replicaRequests; рекомендуется 200–500). `page.index` с 0; `page.count` — общее число страниц, одинаковое для всех страниц; `totals` — общие количества по полному manifest (включая `exclusions` и `replicaRequests`). Полный manifest считается полученным только если получены все страницы `0..count-1`, суммы длин массивов совпали с `totals`, и SHA-256 канонического полного manifest совпал с `manifestDigest`.
- **Канонизация `manifestDigest`:** SHA-256 от `stableStringify` (S0_PROTOCOL §1.2, RFC 8785) объекта:
  `{schemaVersion, protocolVersion, manifestId, device, revision, generatedAt, tracks, replicas, playlists, tombstones, exclusions, replicaRequests, contentBlobs}`.
  Порядок массивов: `tracks` по `syncTrackId` (внутри `versions` — по `(createdAt, contentHash)`, `supersedesTombstones` — по возрастанию); `replicas` по `replicaId`; `playlists` по `syncPlaylistId` (внутри `parentRevisions` — по `(counter, deviceId)`, `supersedesTombstones` — по возрастанию); `tombstones` по `tombstoneId` (внутри: `basePrimaryContentHashes` — по возрастанию hex, `baseParentRevisions` — по `(counter, deviceId)`); `exclusions` по `(entityType, entityId)`; `replicaRequests` по `(syncTrackId, contentHash)`; `contentBlobs` по `contentHash`. Поля `page`, `totals`, `manifestDigest` в Digest не входят; полнота проверяется отдельно по `totals`.
- **Неполный манифест:** если страницы не все, `totals` не совпали, `manifestDigest` не совпал или страница не разобралась — engine прекращает сессию с `MANIFEST_INCOMPLETE`/`MANIFEST_DIGEST_MISMATCH` и **не** строит план, не применяет tombstone и не считает отсутствие сущности удалением.

### 2.3. `TransferPlan`

План строит инициатор сессии из двух полных manifest-ов (своего и удалённого) после обмена. План детерминирован для одинаковых manifest-ов/политик/локальных состояний.

```json
{
  "schemaVersion": 1,
  "protocolVersion": "1.0",
  "planId": "plan_7e3a0c55-1c42-4c0e-8e8e-0d3f2c9b7a21",
  "sessionId": "ses_1a2b3c4d-5e6f-4a7b-8c9d-0e1f2a3b4c5d",
  "createdByDeviceId": "dev_5b0e7a1c-3a4f-4c8e-9a51-2f0d8e6b7c10",
  "createdAt": "2026-12-29T12:36:00Z",
  "baseManifests": [
    { "deviceId": "dev_0d8e6b7c-2f0d-4c8e-9a51-5b0e7a1c3a4f", "revision": 17, "manifestDigest": "<sha256>" },
    { "deviceId": "dev_5b0e7a1c-3a4f-4c8e-9a51-2f0d8e6b7c10", "revision": 42, "manifestDigest": "<sha256>" }
  ],
  "actions": [
    {
      "actionId": "act_11111111-1111-4111-8111-111111111111",
      "kind": "transfer_blob",
      "jobId": "job_aaaaaaa1-1111-4111-8111-111111111111",
      "fromDeviceId": "dev_5b0e7a1c-3a4f-4c8e-9a51-2f0d8e6b7c10",
      "toDeviceId": "dev_0d8e6b7c-2f0d-4c8e-9a51-5b0e7a1c3a4f",
      "syncTrackId": "st_9c2f4d1e-8a77-4b3e-bf02-6d9a1c5e7f33",
      "contentHash": "3f79bb7b435b05321651daefd374cdc681dc06faa65e374e38337b88ca046dea",
      "expectedSizeBytes": 132775,
      "reason": "new_replica"
    },
    {
      "actionId": "act_22222222-2222-4222-8222-222222222222",
      "kind": "apply_playlist",
      "syncPlaylistId": "sp_6a1d9e2c-5b77-4f0e-8f12-0c3a7b9d4e22",
      "targetDeviceId": "dev_0d8e6b7c-2f0d-4c8e-9a51-5b0e7a1c3a4f",
      "sourceDeviceId": "dev_5b0e7a1c-3a4f-4c8e-9a51-2f0d8e6b7c10",
      "revision": { "counter": 1, "deviceId": "dev_5b0e7a1c-3a4f-4c8e-9a51-2f0d8e6b7c10" },
      "parentRevisions": [],
      "supersedesTombstones": []
    }
  ],
  "conflicts": [
    {
      "conflictId": "cf_33333333-3333-4333-8333-333333333333",
      "kind": "content_version",
      "entityType": "track",
      "entityId": "st_7b1c2d3e-4f50-4a6b-8c7d-9e0f1a2b3c4d",
      "summary": "Два устройства изменили трек от одной версии",
      "requiresUser": true
    }
  ],
  "warnings": [],
  "planDigest": "<64-hex SHA-256 семантического тела плана (см. правила)>"
}
```

`PlanAction.kind` в v1.0: `transfer_blob`, `apply_playlist`, `apply_tombstone`. Метаданные версий треков и слияние неконфликтующих ревизий происходят при применении manifest/плана без отдельного действия; при конфликте действие не создаётся до решения пользователя.

Правила планирования v1.0 (планировщик строит план по своему manifest и manifest получателя; локальное состояние/политики сторон учтены в их manifest-ах):

- **Исключения.** Если получатель исключил трек (`exclusions` содержит `{entityType:"track", entityId:T}`), никакие `transfer_blob`/действия по T ему не предлагаются; если исключён плейлист — не создаётся `apply_playlist` для него. `excludedPlaylistIds` исключает только сам плейлист и **не** меняет `selectedTrackIds`/`excludedTrackIds`: треки, ранее попавшие в `selectedTrackIds` (например, принятые вместе с плейлистом), продолжают синхронизироваться как отдельные треки, пока пользователь явно не исключит их через `excludedTrackIds` (UI при исключении плейлиста предлагает это отдельным выбором). Исключение не отправляет tombstone и не удаляет данные у других сторон.
- **`transfer_blob`.** Создаётся только для primary-версии активного трека T вне открытого конфликта (`primaryContentHash != null`, нет открытого `content_version`) и не исключённого получателем, при условиях:
  - у получателя в manifest нет реплики `(T, H)` ни в одном состоянии (`available`/`unavailable`/`local_removed`), **или**
  - у получателя есть реплика `(T, H)` в состоянии `local_removed` и `replicaRequests` получателя содержит `(T, H)` (пользователь нажал «Получить снова»).
  Если у получателя есть реплика `available` или `unavailable` — передача не создаётся никогда (при `unavailable` файл/запись уже есть, идёт ожидание доступа; при `available` скачивание не нужно). Если реплика `local_removed` без запроса — не создаётся (уважается локальное удаление). Передача также не создаётся, если в manifest получателя **нет активного трека** с этим `syncTrackId`, есть tombstone `TB`, а активная ревизия `ER` трека `T` в manifest отправителя (источник `transfer_blob`) отменяет его (`TB.tombstoneId ∈ ER.supersedesTombstones`, `ER.revision.counter > TB.revision.counter`) и `ER.primaryContentHash ∈ TB.basePrimaryContentHashes`: получатель реактивирует base-реплику из оригинала/trash при применении плана (если реплики у него не было, он запросит файл в следующей сессии). Если у получателя есть активный трек (в т.ч. конкурентная ветка), это исключение не применяется — действуют обычные правила/DAG-конфликт. `reason`: `new_replica` (у получателя нет реплики этой версии) или `new_version` (у получателя есть другая версия/реплика трека, но нет этой). Superseded-версии сохраняются в каталоге и на устройствах-источниках, но автоматически не копируются (доступны для явного восстановления в S1+).
- **Конфликт версий трека.** Primary-версии сторон сравниваются по DAG `parentContentHash`, а не по `SyncTrack.revision.counter`. Если `primaryContentHash` сторон **совпадают** (или у обеих `null` и наборы версий/конфликтов эквивалентны) — расхождений и конфликта нет, действия по треку не создаются. Если одна версия — строгий предок другой (цепочка `parentContentHash`), более новая является fast-forward. Если ни одна не является предком другой (разные ветки, даже при разных counter), создаётся конфликт `content_version`, версии остаются `conflict`, `primaryContentHash = null`; действия по треку не создаются. Если у трека уже есть открытый конфликт, новые автоматические действия по нему не создаются; остальные сущности плана обрабатываются независимо.
- **Плейлисты.** Если ревизия `R` удалённой стороны **равна** текущей ревизии `L` цели (`counter` и `deviceId` совпадают) — расхождений нет, действие/конфликт не создаются. Иначе `apply_playlist` создаётся, только если у цели нет плейлиста или её текущая ревизия `L` входит в `parentRevisions` удалённой ревизии `R` (fast-forward; `parentRevisions` — транзитивное множество предков), плейлист не исключён и нет открытого `playlist_edit`. Если `L` не входит в `parentRevisions` `R` и `R` не входит в `parentRevisions` `L` — это `playlist_edit` (обе ревизии сохраняются, зеркала не перезаписываются); если `R` входит в `parentRevisions` `L` — remote-ревизия уже предок, действие не нужно. `fingerprint` локального зеркала инициатору не виден и планировщиком не проверяется: цель при применении `apply_playlist` проверяет его сама; при расхождении создаётся `playlist_edit` и зеркало не перезаписывается. Если в manifest цели есть tombstone `TB`, удалённая ревизия `R` его отменяет (`TB.tombstoneId ∈ R.supersedesTombstones`, `R.revision.counter > TB.revision.counter`), и в `playlists[]` manifest-а цели **нет активного плейлиста** (он tombstoned/отсутствует), `apply_playlist` не создаётся: реактивация и проекция `R` выполняются как manifest-ревизия при применении одобренного плана. Если у цели есть активный плейлист `L`, действуют обычные правила выше (`L == R`, `L ∈ R.parentRevisions`, `R ∈ L.parentRevisions`, иначе `playlist_edit`); реактивация не применяется, конкурентная правка не перезаписывается. Действие несёт `revision`, `parentRevisions`, `supersedesTombstones` (как в manifest).
- **Tombstone.** Причинная проверка tombstone `TB` для сущности E (сравнение только counter запрещено), порядок строгий:
  1. **Stale (приоритетно, независимо от покрытия).** Если у цели есть активная сущность E, `TB.tombstoneId ∈ E.supersedesTombstones` и `E.revision.counter > TB.revision.counter` → `TB` устаревший (`superseded`); `apply_tombstone` и конфликт не создаются, активная сущность сохраняется. Это приоритетнее покрытия: восстановленный трек с прежней primary-версией, равной `basePrimaryContentHashes`, не удаляется повторно.
  2. **Активная сущность у цели есть (и не stale).**
     - E **не покрыта** причинной базой (трек: активная primary-версия `L` ≠ и не предок любого из `TB.basePrimaryContentHashes`; `primary = null` не покрыт; плейлист: активная ревизия `L` ≠ `{TB.baseRevisionCounter, TB.baseRevisionDeviceId}` и не входит в `TB.baseParentRevisions`) → в `plan.conflicts` включается `tombstone_vs_edit`, `apply_tombstone` не создаётся — даже если `TB` уже присутствует в `tombstones[]` manifest-а цели и даже если counter активной сущности меньше counter tombstone.
     - E **покрыта**, но `TB` уже присутствует в `tombstones[]` manifest-а цели → неурегулированное сосуществование активной E и TB: в `plan.conflicts` включается `tombstone_vs_edit`, `apply_tombstone` не создаётся.
     - E покрыта и `TB` отсутствует в `tombstones[]` manifest-а цели → `apply_tombstone` создаётся (если E не исключена получателем и нет открытого конфликта по E).
  3. **Активной сущности у цели нет.** Если `TB` уже присутствует в `tombstones[]` manifest-а цели → tombstone уже применён или ожидает применения; `apply_tombstone` и конфликт не создаются (повторная сессия не даёт действий). Иначе `apply_tombstone` создаётся (если E не исключена получателем).
  - **Применение.** После одобрения плана: `status = tombstoned`; `revisionCounter = max(active.revision.counter (если активная сущность есть), TB.revision.counter)` — tombstone никогда не уменьшает счётчик; `updatedByDeviceId` — автор ревизии с максимальным counter (при равенстве — автор TB); для плейлиста `parentRevisions = {baseRevision} ∪ baseParentRevisions`. Если активной сущности у цели нет, создаётся **только** запись `Tombstones` (без `SyncTrack`/`SyncPlaylist`-оболочки) и ID добавляется в `selectedTrackIds`/`selectedPlaylistIds` политики peer-а, чтобы tombstone экспортировался и не предлагался повторно. `sync_replica` → trash, `source_original` не трогаются.
  - **Встречная реактивация.** Если сторона (цель плана или любая сторона при применении одобренного плана/manifest-ов) имеет tombstone `TB` в состоянии `originated`/`applied`/`pending` (не `superseded`/`conflict`) и **не имеет активной сущности E** (сущность tombstoned/отсутствует), и E **не исключена** этой стороной для peer-а, и в manifest другой стороны есть активная сущность E с `TB.tombstoneId ∈ E.supersedesTombstones` и `E.revision.counter > TB.revision.counter` → сторона помечает `TB` `superseded` и реактивирует сущность/реплики/зеркало по S0_DATA_MODEL §4, инвариант 7 (без создания конфликта/действия). Это manifest-ревизия, применяемая при применении одобренного плана без отдельного действия `actions` (план может иметь пустой `actions`). Если у стороны уже есть активная E — реактивация не применяется, действуют обычные правила (`playlist_edit`/`content_version`/равенство/fast-forward). Если E исключена этой стороной — реактивация не выполняется до явного снятия исключения.
  - Tombstone с локальным `applicationState = superseded` не экспортируется (см. §2.2) и не применяется.
- **Повторная проверка на получателе.** Если при применении плана получатель уже имеет доступную реплику с тем же `contentHash` (например, полученную по другой политике/импортированную), скачивание blob пропускается, реплика переиспользуется, а receipt всё равно отправляется отправителю.
- **Детерминированный порядок:** `actions` сортируются по группе (`transfer_blob`, затем `apply_playlist`, затем `apply_tombstone`); внутри группы — по `(syncTrackId, contentHash, toDeviceId)`, `(syncPlaylistId, targetDeviceId)` и `(entityType, entityId, tombstoneId, targetDeviceId)` соответственно; `conflicts` — по `(kind, entityId)`; `baseManifests` — по `deviceId`; `warnings` — по `(code, entityType, entityId, message)`. Дубли действий с одним и тем же ключом не допускаются.
- `apply_tombstone`:

```json
{
  "actionId": "act_44444444-4444-4444-8444-444444444444",
  "kind": "apply_tombstone",
  "tombstoneId": "tb_55555555-5555-4555-8555-555555555555",
  "targetDeviceId": "dev_0d8e6b7c-2f0d-4c8e-9a51-5b0e7a1c3a4f",
  "entityType": "track",
  "entityId": "st_9c2f4d1e-8a77-4b3e-bf02-6d9a1c5e7f33"
}
```

- `conflicts` перечисляет открытые конфликты; такие сущности исключаются из `actions` (кроме независимых безопасных действий по другим сущностям) до решения пользователя.
- **`planDigest`** — SHA-256 от `stableStringify` (S0_PROTOCOL §1.2) семантического тела плана:
  `{schemaVersion, protocolVersion, createdByDeviceId, baseManifests (отсортированы по deviceId), actions (в каноническом порядке; из каждого действия исключены волатильные поля actionId и jobId), conflicts (отсортированы; из каждого исключён conflictId), warnings (отсортированы)}`.
  Волатильные `planId`, `sessionId`, `createdAt`, `actionId`, `jobId`, `conflictId` в `planDigest` не входят; они защищены подписью запроса/сессией. При одинаковом входе (manifest-ы, политики, локальное состояние) состав/порядок действий и `planDigest` одинаковы. `planDigest` фиксируется в одобрении; любое изменение семантического тела плана (действия, цели, ревизии, digest-ы manifest-ов, конфликты) требует нового `planId` и нового подтверждения. Попытка изменить `actionId`/`jobId`/`planId` после одобрения отклоняется проверкой соответствия плана (сессия/план сверяются по `planId` + `planDigest` и полному телу плана из `GET /plan`).

### 2.4. `TransferJob`

Задание на передачу одного blob в одном направлении. Создаётся из `transfer_blob` после одобрения плана; `jobId` одинаков на обеих сторонах.

```json
{
  "jobId": "job_aaaaaaa1-1111-4111-8111-111111111111",
  "sessionId": "ses_1a2b3c4d-5e6f-4a7b-8c9d-0e1f2a3b4c5d",
  "planId": "plan_7e3a0c55-1c42-4c0e-8e8e-0d3f2c9b7a21",
  "direction": "receive",
  "peerDeviceId": "dev_5b0e7a1c-3a4f-4c8e-9a51-2f0d8e6b7c10",
  "syncTrackId": "st_9c2f4d1e-8a77-4b3e-bf02-6d9a1c5e7f33",
  "contentHash": "3f79bb7b435b05321651daefd374cdc681dc06faa65e374e38337b88ca046dea",
  "expectedSizeBytes": 132775,
  "chunkSizeBytes": 4194304,
  "bytesCommitted": 0,
  "attempt": 1,
  "state": "queued",
  "errorCode": null,
  "createdAt": "2026-12-29T12:37:00Z",
  "updatedAt": "2026-12-29T12:37:00Z",
  "completedAt": null
}
```

`direction` — локальное направление (`send` — этот узел отдаёт, `receive` — принимает); в плане заданы `fromDeviceId`/`toDeviceId`. Состояния (`TransferJobState`): `planned → queued → transferring → verifying → publishing → completed`, плюс `interrupted` (возобновляемое), `failed` (терминальная ошибка попытки), `cancelled`.

---

## 3. HTTP API v1

Базовый префикс: `https://<host>:<port>/v1` (порт выбирается при запуске сервера, обычно 49152–65535, и передаётся в advertisement/QR). Все ответы — JSON, кроме `GET .../content`.

### 3.1. Сводная таблица

| Метод и путь | Аутентификация | Назначение |
| --- | --- | --- |
| `GET /v1/health` | нет | Минимальная информация о версии протокола; не раскрывает библиотеку/устройство |
| `POST /v1/pair/claims` | pairing token + подпись ключом заявляющего устройства | Заявить права на pairing offer (сканирование QR) |
| `POST /v1/pair/claims/{pairingClaimId}/confirm` | pairing token + подпись | Подтвердить SAS и получить финализацию доверия (идемпотентно, пока хост не подтвердил — `202`) |
| `POST /v1/sessions` | подпись доверенного устройства | Инициатор запрашивает сессию; хост создаёт `pending_confirmation` |
| `GET /v1/sessions/{sessionId}` | подпись участника | Статус сессии (`pending_confirmation`, `active`, `declined`, `completed`, `cancelled`, `expired`) |
| `GET /v1/sessions/{sessionId}/manifest` | подпись участника | Страница manifest устройства (`?page=0&limit=500`) |
| `POST /v1/sessions/{sessionId}/plan` | подпись инициатора | Инициатор предлагает `TransferPlan` |
| `GET /v1/sessions/{sessionId}/plan` | подпись участника | Получить план и статус его одобрения (`pending_approval`, `approved`, `rejected`) |
| `GET /v1/sessions/{sessionId}/transfers/{jobId}/meta` | подпись участника | Метаданные blob и хэши чанков (получатель → отправитель) |
| `GET /v1/sessions/{sessionId}/transfers/{jobId}/content` | подпись участника | Поток байтов blob с поддержкой `Range` (получатель → отправитель) |
| `POST /v1/sessions/{sessionId}/transfers/{jobId}/receipt` | подпись получателя | Подтверждение завершённой и проверенной передачи (получатель → отправитель) |
| `POST /v1/sessions/{sessionId}/complete` | подпись инициатора | Завершение сессии с итоговыми ревизиями и списком применённых действий |
| `POST /v1/sessions/{sessionId}/cancel` | подпись участника | Отмена сессии любой стороной |

Локальные действия пользователя (подтверждение claim на хосте, принятие/отклонение сессии и плана на отвечающем устройстве, разрешение конфликтов) выполняются через UI/локальный API движка и меняют состояние соответствующего сервера; вторая сторона узнаёт об этом через `GET /v1/sessions/{id}`, `GET /v1/sessions/{id}/plan` или повторный `confirm`.

### 3.2. Health и совместимость

`GET /v1/health` → `200`:

```json
{ "protocolMin": "1.0", "protocolMax": "1.0" }
```

При `POST /v1/sessions` устройство передаёт `protocolVersion` и `capabilities`. Если общего major нет → `426 UNSUPPORTED_PROTOCOL`, сессия не создаётся. В v1.0 обязательные capabilities: `playlists`, `tombstones`, `chunkHashes`, `resumeRange`; неизвестные capabilities игнорируются. Неизвестные поля JSON игнорируются; неизвестные значения enum или неизвестный `kind` действия в плане → `400`/отклонение плана (`UNSUPPORTED_CAPABILITY`).

### 3.3. Создание сессии и подтверждение (ASK)

**Шаг 1.** Инициатор A (пользователь уже нажал «Синхронизировать» и подтвердил выбор) отправляет на B:

```http
POST /v1/sessions
Content-Type: application/json

{
  "protocolVersion": "1.0",
  "capabilities": ["playlists", "tombstones", "chunkHashes", "resumeRange"],
  "initiator": {
    "deviceId": "dev_5b0e7a1c-3a4f-4c8e-9a51-2f0d8e6b7c10",
    "displayName": "Ноутбук",
    "platform": "windows",
    "protocolMin": "1.0",
    "protocolMax": "1.0"
  },
  "requestedSessionId": "ses_1a2b3c4d-5e6f-4a7b-8c9d-0e1f2a3b4c5d",
  "clientNonce": "base64url-16-bytes"
}
```

B проверяет подпись и доверие к `dev_...`, создаёт/находит сессию в состоянии `pending_confirmation` и отвечает `202`:

```json
{
  "sessionId": "ses_1a2b3c4d-5e6f-4a7b-8c9d-0e1f2a3b4c5d",
  "status": "pending_confirmation",
  "expiresAt": "2026-12-29T12:41:00Z"
}
```

На B показывается запрос: имя/платформа A, что будет обмен manifest-ами; пользователь нажимает «Принять» или «Отклонить». На A пользователь уже подтвердил запуск. A опрашивает `GET /v1/sessions/{sessionId}` (интервал 1 с, не дольше TTL 5 минут) до `active`/`declined`/`expired`. B при отклонении отвечает `403 SESSION_DECLINED` на запросы сессии.

**Шаг 2. Manifest exchange.** После `active` каждая сторона запрашивает manifest другой стороны (и может отдавать свой):

```http
GET /v1/sessions/ses_.../manifest?page=0&limit=500
```

(запросы к серверу другой стороны; подпись каждого запроса — ключом вызывающего). После сборки всех страниц и проверки digest обе стороны имеют `manifestSelf` и `manifestPeer`.

**Шаг 3. План.** A строит `TransferPlan`, проверяет, что `baseManifests` совпадают с полученными digest, показывает пользователю сводку плана (включая действия, нацеленные на A) и получает локальное подтверждение; без него план не отправляется и передачи не начинаются. Затем A отправляет:

```http
POST /v1/sessions/ses_.../plan
Content-Type: application/json

{ ... TransferPlan ... }
```

B проверяет `sessionId`, `planId`, digest, допустимость действий, неизвестные поля/типы; сохраняет план как `pending_approval` и отвечает `202`:

```json
{ "planId": "plan_...", "status": "pending_approval", "planDigest": "<sha256>" }
```

B показывает пользователю сводку плана (сколько файлов получить/отправить, какие плейлисты изменятся, какие конфликты есть) и запрашивает подтверждение. После одобрения B:

```http
GET /v1/sessions/ses_.../plan   → 200
{
  "plan": { ... TransferPlan ... },
  "approval": {
    "status": "approved",
    "approvedByDeviceId": "dev_0d8e...",
    "approvedAt": "2026-12-29T12:37:30Z",
    "planDigest": "<sha256>"
  }
}
```

(При отклонении — `approval.status = "rejected"`; A не начинает передачи.) В v1.0 каждая сторона одобряет **план целиком** — все действия, затрагивающие её, включая входящие и **исходящие** передачи (`transfer_blob`, где она отправитель или получатель), `apply_playlist` и `apply_tombstone`: A — локально до отправки плана (UI показывает «получить / отправить / применить»), B — через `approval` в `GET /plan` (UI также показывает обе стороны). Передача blob (включая отдачу файла отправителем) и применение плейлиста/tombstone выполняются только после того, как обе стороны одобрили план и `planDigest` совпал с сохранённым. Если план отклонён хотя бы одной стороной, никакие действия не выполняются. Чтение manifest подтверждения не требует; запись/отдача без одобрения запрещены.

**Шаг 4. Передачи и применения.** Стороны выполняют одобренный план. Получатель каждого `transfer_blob` инициирует скачивание; после `completed` отправляет receipt. Отправитель обязан записать своё одобрение плана (включая исходящие передачи) до выдачи `meta`/`content`. `apply_playlist`/`apply_tombstone` применяются только на `targetDeviceId` после одобрения плана затрагивающей стороной; результат фиксируется в `SyncEvents`.

**Шаг 5. Завершение.** A отправляет только собственную итоговую ревизию manifest и результаты:

```http
POST /v1/sessions/ses_.../complete
{
  "finalManifestRevision": 43,
  "appliedActionIds": ["act_..."],
  "openConflictIds": ["cf_..."]
}
```

B проверяет, что все ожидаемые для него действия завершены/учтены (передачи подтверждены receipt-ами, применения выполнены, конфликты перечислены), и отвечает `200 { "status": "completed", "finalManifestRevision": 18 }`; A фиксирует ревизию B, сессия закрывается на обеих сторонах. Если передача/действие не завершено — `409 TRANSFER_STATE_CONFLICT` или `409 PLAN_NOT_APPROVED`; сессия может быть переведена в `cancelled`/оставлена для resume в пределах TTL (см. 3.7).

### 3.4. Manifest

`GET /v1/sessions/{sessionId}/manifest?page={0..n-1}&limit={1..1000}` → `200 ManifestPage` (см. 2.2). Ошибки: `404 SESSION_NOT_FOUND`, `409 SESSION_NOT_ACTIVE`, `410 SESSION_EXPIRED`, `403 ...`. При pagination `limit` применяется к суммарному числу элементов верхнего уровня на странице; порядок страниц фиксирован порядком сортировки из 2.2.

### 3.5. Передача blob

**Meta (получатель → отправитель):**

```http
GET /v1/sessions/ses_.../transfers/job_.../meta
```

`200`:

```json
{
  "jobId": "job_aaaaaaa1-1111-4111-8111-111111111111",
  "contentHash": "3f79bb7b435b05321651daefd374cdc681dc06faa65e374e38337b88ca046dea",
  "sizeBytes": 132775,
  "chunkSizeBytes": 4194304,
  "chunkHashes": ["<sha256 байтов 0..4194303>", "<sha256 следующего чанка>", "..."],
  "mimeType": "audio/mpeg",
  "extension": "mp3"
}
```

Отправитель отдаёт meta только если `jobId` есть в одобренном плане с `toDeviceId = получатель`, `fromDeviceId = отправитель`, а реплика `(syncTrackId, contentHash)` в состоянии `available`. Если файл временно недоступен → `503 SOURCE_UNAVAILABLE`; если файл изменился/исчез после проверки → `409 SOURCE_CHANGED`.

**Content (получатель → отправитель):**

```http
GET /v1/sessions/ses_.../transfers/job_.../content
Range: bytes=0-
```

Ответ `206 Partial Content` (или `200`, если Range не передан и файл отдаётся целиком):

```http
HTTP/1.1 206 Partial Content
Content-Type: application/octet-stream
Content-Length: 132775
Content-Range: bytes 0-132774/132775
Accept-Ranges: bytes
ETag: "3f79bb7b435b05321651daefd374cdc681dc06faa65e374e38337b88ca046dea"
X-Volna-Content-Hash: 3f79bb7b435b05321651daefd374cdc681dc06faa65e374e38337b88ca046dea

<поток байтов>
```

Правила Range/потока:

- Отправитель открывает файл один раз (Windows `FileHandle`, Android `ParcelFileDescriptor`), проверяет `sizeBytes` и отдаёт байты `[start, size-1]`; одновременно он может считать SHA-256 отдаваемых байтов. После окончания потока отправитель сверяет: размер и SHA-256 всего файла (с учётом уже прочитанного / кэша) должны совпадать с `contentHash`; если файл изменился во время чтения — соединение обрывается/помечается `SOURCE_CHANGED`, job на отправителе `failed`, получатель не публикует файл (его полный SHA-256 не совпадёт).
- Получатель не доверяет `Content-Length`/имени; он читает ровно до `sizeBytes`, проверяет каждый чанк по `chunkHashes[i]` и полный SHA-256.
- `Range` может начинаться только с границы чанка (`start % chunkSizeBytes == 0`) для безопасного возобновления; иной Range → `416 RANGE_NOT_SATISFIABLE` с `Content-Range: bytes */<size>`. Некорректный/выходящий за размер Range → `416`.

**Receipt (получатель → отправитель):**

```http
POST /v1/sessions/ses_.../transfers/job_.../receipt
{
  "jobId": "job_aaaaaaa1-1111-4111-8111-111111111111",
  "contentHash": "3f79bb7b435b05321651daefd374cdc681dc06faa65e374e38337b88ca046dea",
  "bytesWritten": 132775,
  "verified": true,
  "replicaId": "rep_1f4c2fd0-6a0f-4f6d-b05e-3a9d2c7e8b11",
  "completedAt": "2026-12-29T12:39:00Z"
}
```

Отправитель проверяет, что это его `jobId`, `contentHash` совпадает, `bytesWritten == expectedSizeBytes`, `verified == true`, а `replicaId` — новая/известная реплика получателя; помечает свой `send` job `completed`. Повторный receipt идемпотентен (`200 { "accepted": true }`). Receipt без предварительной проверки получателем запрещён; при несоответствии — `409`.

### 3.6. Ошибки

Единый формат:

```json
{
  "error": {
    "code": "SOURCE_UNAVAILABLE",
    "message": "Файл временно недоступен на устройстве-отправителе",
    "retryable": true,
    "details": { "jobId": "job_..." }
  }
}
```

| Код | HTTP | Retryable | Когда |
| --- | --- | --- | --- |
| `INVALID_REQUEST` | 400 | нет | битый JSON/параметры запроса/неизвестный метод или маршрут (неверный/недоступный `Range` → `RANGE_NOT_SATISFIABLE`) |
| `FILE_TOO_LARGE` | 413 | нет | размер файла/blob превышает установленный лимит (проверяется до передачи и до создания финального файла) |
| `UNSUPPORTED_PROTOCOL` | 426 | нет | нет общего `protocolVersion` |
| `UNSUPPORTED_CAPABILITY` | 400 | нет | план/запрос требует неизвестной capability |
| `AUTH_FAILED` | 401 | нет | неверная подпись/просроченный timestamp/повтор nonce |
| `DEVICE_NOT_TRUSTED` | 403 | нет | устройство не в списке доверенных |
| `DEVICE_REVOKED` | 403 | нет | доверие отозвано |
| `PAIRING_OFFER_EXPIRED` | 410 | нет | истёк TTL QR/offer |
| `PAIRING_TOKEN_REUSED` | 409 | нет | токен уже использован/погашен |
| `PAIRING_REJECTED` | 403 | нет | хост отклонил claim |
| `SESSION_NOT_FOUND` | 404 | нет | нет сессии |
| `SESSION_NOT_ACTIVE` | 409 | да после accept | сессия ещё не подтверждена/уже закрыта |
| `SESSION_DECLINED` | 403 | нет | отвечающий отклонил сессию |
| `SESSION_EXPIRED` | 410 | нет | истёк TTL сессии |
| `MANIFEST_INCOMPLETE` | 409 | да | не все страницы/неполный набор; план не строится |
| `MANIFEST_DIGEST_MISMATCH` | 422 | нет | manifestDigest не совпал |
| `PLAN_NOT_APPROVED` | 409 | да после approve | запрос transfer/apply до одобрения плана |
| `REVISION_CONFLICT` | 409 | нет (нужно решение) | план/сущность изменилась после baseManifests |
| `JOB_NOT_FOUND` | 404 | нет | нет задания в плане |
| `BLOB_NOT_AVAILABLE` | 409 | нет | blob/реплика отсутствует у отправителя |
| `SOURCE_UNAVAILABLE` | 503 | да | отправитель временно не может читать файл |
| `SOURCE_CHANGED` | 409 | нет (новый план) | файл изменился во время передачи/подготовки |
| `RANGE_NOT_SATISFIABLE` | 416 | нет | неверный/недоступный Range |
| `CONTENT_HASH_MISMATCH` | 422 | нет | локальная проверка чанка/полного SHA-256 не прошла |
| `TRANSFER_STATE_CONFLICT` | 409 | да | job не в ожидаемом состоянии/повтор с другим digest |
| `PROVIDER_UNSUPPORTED` | 409 | нет | SAF-провайдер не поддерживает обязательную атомарную публикацию (`renameDocument`/`moveDocument`); финальный файл не создаётся, нужен другой sync-root |
| `FILE_PUBLISH_FAILED` | 500 | да | временная ошибка публикации проверенного staging (ФС/провайдер); частично созданный Sync-ом файл не остаётся/убирается recovery |
| `RATE_LIMITED` | 429 | да | превышен лимит запросов/попыток |
| `INTERNAL_ERROR` | 500 | да | внутренняя ошибка |

### 3.7. Возобновление и безопасная публикация

1. Получатель создаёт `TransferJob` (`receive`) и staging-файл в скрытом каталоге sync-корня: Windows `<syncRoot>\.volna-sync\staging\<jobId>.part`; Android SAF `<syncTree>/.volna-sync/staging/<jobId>.part` (создаётся через `DocumentsContract.createDocument` внутри выбранного дерева). Имя staging генерирует получатель из `jobId`, не из имени файла.
2. После каждого полностью полученного и проверенного чанка `bytesCommitted` увеличивается на `chunkSizeBytes` (последний чанк — до `sizeBytes`), состояние job сохраняется в Sync Store (WAL/транзакция) — точка возобновления переживает падение приложения.
3. При обрыве соединения job переходит в `interrupted`; staging сохраняется. При следующей попытке получатель:
   - проверяет существующий staging: пересчитывает хэши всех полных чанков `0..k-1` (или доверяет сохранённым хэшам чанков, но пересчитывает последний неполный чанк), отбрасывает неполный хвост;
   - устанавливает `bytesCommitted` на границу последнего валидного чанка;
   - запрашивает `Range: bytes=<bytesCommitted>-`;
   - ожидает `206` с `Content-Range: bytes <bytesCommitted>-<size-1>/<size>`; если пришёл `200` (сервер не поддерживает Range) или несовпадающий `Content-Range`/`ETag` — очищает staging и начинает с нуля (или завершает ошибкой `TRANSFER_STATE_CONFLICT` в зависимости от политики; в v1 — начать с нуля один раз).
4. По завершении всех байтов job → `verifying`: проверяются `bytesWritten == sizeBytes`, SHA-256 всего staging == `contentHash`, размеры/хэши чанков. При несовпадении staging удаляется, job → `failed` (`CONTENT_HASH_MISMATCH`), финальный файл не создаётся.
5. `publishing`: staging переносится в **уникальное** финальное имя внутри sync-корня; существующий файл никогда не перезаписывается. Безопасное имя содержит суффикс `[<contentHash12>]`; при коллизии добавляется UUID. Путь/URI канонизируется и проверяется, что он внутри `syncRoot`/sync-дерева (без выхода через symlink/reparse point).
   - **Windows:** атомарная публикация без перезаписи — `fs.link(staging, final)` (атомарно создаёт hardlink на том же томе, падает с `EEXIST`, если имя занято) + `fs.unlink(staging)`. Если том не поддерживает hardlink (FAT/exFAT и т.п.), используется эксклюзивное создание `open(final, 'wx')`/`copyFile(staging, final, COPYFILE_EXCL)` в уникальное имя: `publishTargetLocator` записывается в `TransferJobs` до записи, staging копируется с `fsync`, SHA-256 перепроверяется; `rename` поверх существующего пути запрещён. Recovery при `publishing` проверяет записанный `publishTargetLocator`: файл с верным SHA-256 → `completed` и удаление оставшегося staging этого job (например, kill между `fs.link` и `fs.unlink`); частичный файл, созданный этим job, удаляется/перемещается в trash, job → `failed`/`interrupted`, существующие файлы не трогаются.
   - **Android SAF:** обязательна атомарная операция `DocumentsContract.renameDocument`/`moveDocument` внутри sync-дерева. Если провайдер её не поддерживает/операция не удалась, job → `failed` (`PROVIDER_UNSUPPORTED`) **до создания финального документа**; staging остаётся в `.volna-sync/staging`; частичный финальный аудиофайл не создаётся. Провайдер без атомарного rename не пригоден как sync-root (UI сообщает об этом при выборе/первой публикации).
   Только после успешной публикации (финальный файл проверен по SHA-256) создаётся/обновляется `TrackReplica` (`state = available`, `ownership = sync_replica`; существующая `local_removed`-реплика с явным запросом переводится в `available`, `redownloadRequested = false`) и job → `completed`.
6. Получатель отправляет receipt; при недоступности отправителя receipt повторяется идемпотентно (job на отправителе может завершиться по таймауту/при следующей сессии).
7. Ошибки возобновления: `interrupted` не является ошибкой пользователя; `failed` фиксирует `errorCode`; повторный запуск создаёт новый `attempt` (или новый job в новом плане), не переиспользуя невалидный staging.

---

## 4. Совместимость версий

- `GET /v1/health`, `POST /v1/sessions` и все ответы содержат `protocolVersion` (или `protocolMin`/`protocolMax`). Устройства выбирают максимальную общую версию; в S1 реализуется только `1.0`.
- **Minor-совместимость:** добавление необязательных полей и новых значений в `capabilities` не ломает v1.0; неизвестные поля игнорируются. Новые `kind` действий и новые обязательные поля требуют явной capability и согласия обеих сторон; иначе план отклоняется (`UNSUPPORTED_CAPABILITY`).
- **Major-совместимость:** несовместимые изменения (например, смена модели версий или формата manifest) вводят `/v2` и `protocolVersion = "2.0"`; устройства с разными major не создают сессию и не изменяют Sync State.
- `Manifest.schemaVersion` и `TransferPlan.schemaVersion` версионируются отдельно; в v1.0 допустим только `schemaVersion: 1`.
- Все канонические вычисления (`manifestDigest`, `planDigest`, подпись запроса) определены для v1.0; при смене канонизации меняется major протокола.

---

## 5. Что протокол принципиально не делает

- Не передаёт пути, URI, локальные ID, имена папок, логины, историю, лайки, статистику и настройки громкости.
- Не поддерживает «удаление по отсутствию»: отсутствие сущности в manifest не является tombstone; удаление — только явная запись `tombstones`.
- Не изменяет файлы (нет операций записи в источник, переименования или перетегирования оригиналов).
- Не запускает сервер постоянно: протокол предполагает активный режим `Pairing`/`Available` (S0_SECURITY.md), вне него сервер не слушает сеть.
- Не заменяет пользовательское подтверждение: без `accept` сессии и `approve` плана никакие данные/файлы не принимаются и не изменяются.
