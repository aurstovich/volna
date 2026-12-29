# Volna Sync — S0: аудит существующего проекта

Статус: **S0 (архитектурная подготовка)**. Код плеера в рамках S0 не изменялся.

Объект аудита:

- Windows-версия: ветка `main`, коммит `f023b9c`, десктоп `1.1.1` (`Electron 45`, `React 19`, TypeScript);
- Android-версия: ветка `android`, коммит `90cf0a4`, Android-прототип `1.3.0` (Capacitor 9.2.1, Java-плагин, Media3 1.11.2, `minSdk 33`, `targetSdk 37`);
- проверялись фактические исходники `src/main`, `src/preload`, `src/shared`, `src/renderer`, `android/app/src/main/java/ru/volna/player`, `src/mobile`, конфигурации сборки и тесты, а не только README.

Обозначения: ниже описано только то, что есть в коде на указанных коммитах. Всё, что относится к Volna Sync, — проектируемые сущности; они помечены как «план S1+» и не существуют в текущем плеере.

---

## 1. Windows-версия: фактическая архитектура

### 1.1. Процессы и границы

| Компонент | Расположение | Роль |
| --- | --- | --- |
| Main process | `src/main/index.ts` | жизненный цикл Electron, единственный экземпляр приложения, окно, IPC, протоколы, сканирование, хранение |
| Preload | `src/preload/index.ts` | `contextBridge` → `window.volna` (типизированный API из `src/shared/types.ts:VolnaApi`) |
| Renderer | `src/renderer/src/` | React-интерфейс и Zustand-состояние (`store.ts`, `store/uiStore.ts`), HTMLAudioElement-обёртка (`player/audio.ts`) |
| Shared | `src/shared/` | типы, парсер метаданных/библиотеки (`library.ts`), очередь (`queue.ts`), форматирование, статистика (`stats.ts`) |
| Хранение | `src/main/store.ts` (`DataStore`) | `state.json` (пользовательское состояние + настройки), `library.json` (кэш библиотеки), `window-state.json` |
| Сканер | `src/main/scanner.ts` | рекурсивный обход папок, чтение тегов `music-metadata`, обложки, инкрементальное переиспользование по `size` + `mtimeMs` |
| Локальные протоколы | `src/main/protocols.ts` | `volna-media://track/<id>` и `volna-cover://cover/<key>` с поддержкой HTTP Range |

Окно создаётся с `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`, `webSecurity: true`. Renderer не имеет прямого доступа к файловой системе и сети; все операции идут через IPC/preload.

### 1.2. Каталог данных Windows

По умолчанию `%APPDATA%\Volna` (или путь из `VOLNA_USER_DATA`):

| Файл | Формат / факты |
| --- | --- |
| `state.json` | конверт `version: 2`, `integrity` (SHA-256 от канонического `{user, settings}`), `savedAt`, `user`, `settings`; атомарная запись, резервная копия `state.json.bak`; повреждённый файл переносится в `state.corrupt-<timestamp>.json`, при нечитаемом файле запись блокируется (`stateWriteBlocked`) |
| `library.json` | кэш `LibrarySnapshot` (`version: 1`), пересоздаётся сканером |
| `covers/` | извлечённые встроенные обложки (`emb-<sha1-10>.<ext>`), папочные (`folder-<sha1-10>.<ext>`), пользовательские (`<albumId>-custom-<sha1-10>.<ext>`) |
| `window-state.json` | геометрия окна |

`UserData.version` остаётся `1` и не зависит от версии конверта `state.json`. В `UserData` хранятся: `likes`, `playlists`, `history`, `playCounts`, `dailyPlays`, `queue`, `volume`, `muted`, `customCovers`. Сохранение из renderer идёт через `window.volna.saveUser(user)` → IPC `state:save` → `DataStore.setUser`, с debounce 120 мс в renderer.

### 1.3. Модель трека и идентификаторы Windows

`Track` (`src/shared/types.ts`) содержит:

- `id`, `path`, `fileName`, `title`, `artist`, `artistId`, `album`, `albumId`, `albumArtist`, `isSingles`;
- `year`, `genre`, `trackNo`, `discNo`, `duration`, `bitrate`, `sampleRate`, `codec`, `size`, `mtimeMs`, `addedAt`, `coverKey`.

Идентификаторы (`src/shared/library.ts`):

- `id` трека: `tr_<fnv1a64(normalizedPath).slice(0,16)>`, где `normalizedPath = path.replace(/\\/g, '/').toLowerCase()`. **ID зависит от абсолютного пути файла.** Перемещение или переименование файла меняет `tr_…`.
- `artistId`: `ar_<fnv1a64(normalizeKey(name)).slice(0,12)>`;
- `albumId`: `al_<fnv1a64(normalizeKey(artist)::albumKey).slice(0,12)>`, где для синглов `albumKey = "__singles__"`;
- `playlist.id` в renderer: `pl_<crypto.randomUUID()>` (`makeLocalId('pl')` в `src/renderer/src/store.ts`).

`buildLibrary` канонизирует исполнителей без учёта регистра, объединяет треки в альбомы и «Синглы», сортирует треки альбома по `discNo`/`trackNo`. Альбомы и исполнители — производные от треков; отдельно не сохраняются в пользовательском состоянии (только в кэше `library.json`).

### 1.4. Сканирование Windows

- Обход рекурсивный до глубины 16; пропускаются каталоги с именем на `.` и служебные (`$RECYCLE.BIN`, `System Volume Information`, `node_modules`, `recycler`).
- Поддерживаемые расширения: MP3, FLAC, M4A, AAC, OGG, OGA, OPUS, WAV, WMA, AIFF, AIF. Минимальной длительности нет.
- Метаданные читаются `music-metadata` (`parseFile`), затем `deriveTrackMeta` (теги имеют приоритет, иначе разбор имени файла, чистка доменов, ведущих номеров и т. п.).
- Инкрементальный режим переиспользует `Track` из `previous`, если совпали `path`, `size`, `mtimeMs` и `force === false`.
- В `LibrarySnapshot` (`version: 1`) теперь есть `incomplete?: boolean` и `unavailablePaths?: string[]`. При ошибке доступа к корневой/вложенной папке или чтения отдельного файла сохраняются ранее известные треки; удаление считается подтверждённым только при успешном обходе доступной папки либо при удалении папки из настроек.
- `errors[]` — строки для пользователя; `runScanOnce` в `src/main/index.ts` вычисляет `added/updated/removed`, шлёт `library:updated` и `scan:progress` с `incomplete`/`warning`.
- Наблюдение за папками: `fs.watch(..., { recursive: true })` с debounce 1500 мс, только для существующих корней; при потере папки watcher закрывается.

### 1.5. Воспроизведение Windows

- Renderer `AudioEngine` использует один `HTMLAudioElement`, источник — `volna-media://track/<encodeURIComponent(trackId)>`.
- Main по `volna-media://` находит трек в `library` по `id` и отдаёт файл `track.path` через `createReadStream` с `Range`/`206`; заголовок `Cache-Control: no-store`.
- Обложки — `volna-cover://cover/<key>` из `coversDir` с защитой от path traversal.
- Очередь (`QueueState`: `items`, `order`, `pos`, `shuffle`, `repeat`) хранится в `UserData.queue`; `items` — локальные `tr_…`, `order` — перестановка индексов. Очередь и позиция восстанавливаются после перезапуска; текущий трек загружается на паузе.
- `history` (до 100 записей), `playCounts` и `dailyPlays` обновляются в `notePlayed` при старте трека; счётчики — часть `UserData`.

### 1.6. Точки интеграции для будущего Sync (только чтение/проекция в S1)

- Main: `DataStore` (settings.folders, getUser/setUser, statePath/backupPath), `scanFolders`/`LibrarySnapshot`, `registerVolnaProtocols`, `ipcMain`.
- Preload: `window.volna` — сюда в S1 добавляется отдельный namespace Sync API; ломать существующий контракт нельзя.
- Renderer: `useAppStore` (library, user, settings), `useUiStore.notify`, страницы/сайдбар.
- Прямых сетевых серверов, сокетов, криптографической идентичности устройства и синхронизации в текущем коде **нет**.

---

## 2. Android-версия: фактическая архитектура

### 2.1. Слои

| Компонент | Расположение | Роль |
| --- | --- | --- |
| WebView UI | `src/mobile/*` (React + Zustand) | экраны, очередь (TS-движок `src/shared/queue.ts`), плейлисты, история, статистика, настройки источника библиотеки |
| Capacitor-плагин | `android/app/src/main/java/ru/volna/player/VolnaNativePlugin.java` | разрешения, SAF, сканирование, обложки, SharedPreferences, управление `MediaController` |
| PlaybackService | `.../PlaybackService.java` | `MediaSessionService` + ExoPlayer, foreground-уведомление, `MediaSession` id `volna` |
| MainActivity | `.../MainActivity.java` | `BridgeActivity`, регистрация плагина `VolnaNative` |
| Shared-код | `src/shared/*` (импортируется сборкой `vite.mobile.config.ts`) | парсер библиотеки, очередь, форматирование, статистика |

WebView загружает собранный `dist-mobile`; `capacitor.config.ts`: `appId ru.volna.player`, `androidScheme: https`, `allowMixedContent: false`. Java-слой — основной владелец файловых/медийных/платформенных API.

### 2.2. Разрешения, манифест, сборка

- `minSdk 33`, `targetSdk/compileSdk 37`, `versionName 1.3.0`, `versionCode 4`.
- Разрешения: `READ_MEDIA_AUDIO`, `POST_NOTIFICATIONS`, `FOREGROUND_SERVICE`, `FOREGROUND_SERVICE_MEDIA_PLAYBACK`, `WAKE_LOCK`, `INTERNET`.
- `INTERNET` уже объявлен (нужен Capacitor/локальному серверу WebView), но сетевого кода и сокетов в приложении нет.
- `Media3 1.11.2` (`media3-exoplayer`, `media3-session`), Guava `33.4.8-android`.
- `MainActivity` не переопределяет insets; `windowSoftInputMode="adjustResize"`, `launchMode="singleTask"`.
- **`AndroidManifest.xml` содержит `android:allowBackup="true"`** — Android Auto Backup может выгрузить приватные данные (в S1 — `volna_sync.db`, доверие/Devices, fallback-ключ) в облако Google; для Sync S1 обязан отключить/исключить эти данные из бэкапа (см. S0_DATA_MODEL §2.2, S0_SECURITY §2).

### 2.3. Источники библиотеки и идентификаторы Android

Режимы (`librarySource`): `device` (MediaStore) или `folders` (SAF).

**MediaStore (`mode: "device"`)**:

- `queryAudioRows`: `is_music != 0 AND DURATION >= 30000`, исключаются пути с `whatsapp audio`, `/recordings/`, `ringtones/`, `notifications/`, `alarms/`.
- `mediaId = String(_ID)`, `uri = content://media/external/audio/media/<id>`; в JS `id = tr_<mediaId>`.
- Метаданные: `title/artist/album/duration/track/year/dateAdded/dateModified/size/displayName/relativePath`.
- `READ_MEDIA_AUDIO` обязателен; без него режим `device` недоступен.

**SAF (`mode: "folders"`)**:

- Папки выбираются `ACTION_OPEN_DOCUMENT_TREE`; берётся `takePersistableUriPermission` только на чтение; `pickFolder` возвращает `{uri, name}`; `releaseFolder` освобождает разрешение.
- `scanLibrary` рекурсивно обходит каждое дерево через `DocumentsContract.buildChildDocumentsUriUsingTree` (стек, лимит 5000 аудиофайлов, глубина 24, скрытые имена на `.` пропускаются). Аудио: `audio/*` MIME или расширения mp3/flac/m4a/aac/ogg/opus/wav/wma; длительность через `MediaMetadataRetriever` ≥ 30 с; файлы с известным размером `size > 0 && size < 20000` байт пропускаются (мелкие файлы не индексируются).
- `mediaId = "saf_" + shortHash(documentUri)` (12 hex SHA-1 от строки URI); `id` в JS = `tr_saf_<hash>`. `path` в `Track` — `content://…/tree/…/document/…` (SAF URI), а не файловый путь.
- `relativePath` формируется из пути внутри тома (`Music/...`), используется для дедупликации.
- Метаданные SAF: title, artist, album, duration, trackNo, year; **нет** genre, bitrate, sampleRate, codec, discNo. Обложка — `getEmbeddedPicture()`, кэш `cacheDir/covers/cover_<cacheKey>_<modified>.<ext>`.
- При удалении папки в приложении вызывается `releaseFolder`; при смене источника или пересканировании старые SAF-кэши обложек подчищаются.

**Сборка библиотеки в JS (`src/mobile/native.ts`)**:

- `deriveTrackMeta` и `buildLibrary` — те же, что на Windows; `tr_*` ID передаются в `Track.id`.
- Дедупликация до `buildLibrary`: ключ `normalizeKey(artist)|normalizeKey(title)|round(durationMs/1000)|size`; при совпадении выбирается копия с большим `folderScore` (`Music/` = 3, прочие = 2, `Download/` = 1). Две разные записи с одинаковыми артистом/названием/длительностью/размером будут свёрнуты — для Sync это только эвристика отображения, не доказательство идентичности.
- В `buildMobileLibrary` возвращаются `tracks`, `albums`, `artists`, `uriById`, `trackCovers`, `albumCovers`, `duplicatesRemoved`.

### 2.4. Хранение Android

`VolnaNativePlugin`:

- `SharedPreferences("volna_state")`, ключ `state_json` — одна JSON-строка; `loadState()`/`saveState({json})`. Запись асинхронная `apply()`, без контрольной суммы и резервной копии.
- `cacheDir/covers/` — кэш обложек (может быть очищен системой; пересоздаётся при сканировании).

Формат `state_json` (`version: 3`, `src/mobile/store.ts`):

```json
{
  "version": 3,
  "likes": ["tr_1000022382"],
  "queue": { "items": ["tr_..."], "order": [0], "pos": 0, "shuffle": false, "repeat": "off" },
  "playlists": [
    { "id": "pl_<uuid>", "name": "Для дороги", "trackIds": ["tr_..."], "createdAt": 0, "updatedAt": 0 }
  ],
  "recentlyPlayed": ["tr_..."],
  "playCounts": { "tr_...": 4 },
  "dailyPlays": { "2026-12-28": 4 },
  "folders": [{ "uri": "content://.../tree/primary%3AMusic", "name": "Music" }],
  "librarySource": "device"
}
```

- `Playlist.id` генерируется в JS: `pl_<crypto.randomUUID()>` или fallback `pl_<base36>_<random>`.
- При каждом сканировании `likes`, `queue`, `playlists`, `recentlyPlayed`, `playCounts` фильтруются по `validIds` текущей библиотеки. Если источник переключён или папка недоступна, ссылки на отсутствующие треки удаляются из этих структур (необратимо в текущей реализации).
- Обложки пользовательских альбомов (`customCovers`) на Android отсутствуют.

### 2.5. Воспроизведение Android

- Очередь и режимы — TS-движок `src/shared/queue.ts`; в native отправляется «запечённый» порядок `setQueue({items, index, repeat, autoplay, positionMs})`; `MediaItem` содержит `mediaId` = локальный `Track.id`, `content://` URI, title/artist/album.
- `PlaybackService` — `MediaSessionService` с `ExoPlayer`; уведомление `DefaultMediaNotificationProvider` (канал `volna_playback`, малый значок `ic_stat_volna`).
- `VolnaNativePlugin` держит `MediaController`, слушает `Player.Listener`, шлёт событие `playbackState`; UI опрашивает `getPosition()` каждые 500 мс, при смене индекса/возврате из фона запрашивает полное состояние `getPlaybackState`.
- `saveState` вызывается из JS с debounce 150 мс; при уходе в фон — `flushMobilePersist()`.
- SAF-файлы играются ExoPlayer по `content://` URI документа; если разрешение на дерево отозвано/папка удалена, URI перестаёт читаться.

### 2.6. Точки интеграции для будущего Sync (S1+)

- Java-слой: новый плагин/сервис синхронизации (например, `VolnaSyncPlugin` + при необходимости короткоживущий foreground-сервис на время подтверждённой сессии) с доступом к SAF, SQLite, Keystore, TLS-серверу/клиенту.
- JS/UI: новый экран/раздел Sync в `src/mobile`, общение через Capacitor-плагин; `src/shared` — общие типы/схемы протокола.
- Существующие `VolnaNativePlugin`/`PlaybackService` не должны становиться владельцами Sync-состояния; их API (SAF-выбор папок, сканирование, обложки) переиспользуются через адаптер.

---

## 3. Сравнение платформ и несовместимости

| Аспект | Windows | Android | Последствие для Sync |
| --- | --- | --- | --- |
| Локальный ID трека | `tr_<fnv1a64(путь)>` | `tr_<mediaId>` или `tr_saf_<sha1(uri)[:12]>` | Нельзя использовать как общий ID и нельзя передавать между устройствами |
| Стабильность локального ID | меняется при перемещении/переименовании файла | MediaStore ID может измениться; SAF ID зависит от tree/document URI | Нужен независимый `syncTrackId` + привязка через `contentHash` |
| Путь к файлу | абсолютный путь Windows | `content://` MediaStore или SAF URI | Протокол не должен передавать пути/URI; нужен платформенный файловый порт |
| Метаданные | `music-metadata`: title, artist, album, year, genre, trackNo, discNo, bitrate, sampleRate, codec, обложка | MediaStore: title/artist/album/duration/track/year/dateAdded/dateModified/size/displayName/relativePath; genre/discNo/bitrate/sampleRate/codec не заполняются (`null`). SAF: title/artist/album/duration/trackNo/year (без genre/disc/bitrate/sampleRate/codec) | Снимок метаданных должен быть платформенным и версионируемым; нельзя перезаписывать файл ради «одинаковых» тегов |
| Фильтр длительности | нет | ≥ 30 с (MediaStore и SAF) | Треки < 30 с не попадут в Android-библиотеку; Sync не должен удалять их из-за расхождения |
| Дедупликация | нет (в библиотеке; один путь — один трек) | есть: artist+title+rounded duration+size, приоритет `Music/` | Несколько локальных файлов Android могут соответствовать одному `Track`; hash-идентичность считается по реальному файлу |
| Плейлисты | `pl_<uuid>`, локальные `trackIds` | `pl_<uuid>` / fallback, локальные `trackIds` | Нужны отдельные `syncPlaylistId` и привязка/проекция; нельзя синхронизировать `pl_*` напрямую |
| Пользовательское состояние | `state.json` (конверт v2 + checksum + `.bak`, карантин) | `state_json` в SharedPreferences (JSON v3, без checksum/бэкапа) | Sync State не смешивать с ними; для Android Sync Store должен иметь собственную целостность |
| Ненайденные треки | `unavailablePaths`/`incomplete`, ранее известные треки сохраняются | при сканировании `validIds` фильтрует лайки/плейлисты/историю; при недоступном SAF-дереве возможна потеря привязок в текущей библиотеке | Sync не должен выводить удаление из отсутствия трека в библиотеке Android; нужен отдельный `availability` |
| Обложки | `covers/` + `customCovers`, ключи `emb-*`, `folder-*`, `<album>-custom-*` | `cacheDir/covers/cover_<key>_<modified>.<ext>`, без пользовательских | Обложки не синхронизируются отдельно; встроенные уже внутри неизменяемых байтов файла |
| Сеть/сервер | нет | `INTERNET` есть, кода нет | Всё сетевое — новая подсистема; Android-разрешения на локальную сеть/камеру QR добавляются в S1 |
| Фоновая работа | main-процесс живёт, пока открыто окно; свёрнутое окно продолжает работать | WebView может быть убит/приостановлен; сервис нужен для foreground-сессии | Sync-сессия должна быть короткоживущей и требовать открытого приложения/подтверждения; долгий фоновый сервер не проектируется |

Дополнительные несовместимости:

1. **Локальные ID не переносимы.** Одинаковый файл на Windows и Android получает разные `tr_…`; на Android один и тот же файл после пересоздания SAF-разрешения может сменить `tr_saf_…`.
2. **Пути и URI не переносимы.** Windows-путь `D:\Music\...` бессмыслен на Android; SAF URI привязан к дереву и вендору DocumentsProvider.
3. **Разные парсеры метаданных.** SAF-сканер Android не читает genre/disc/bitrate/codec; Windows читает больше. Снимок метаданных должен хранить то, что реально извлёк источник, и не считаться «истиной» для перезаписи тегов.
4. **Разные правила отбора.** Android отбрасывает файлы < 30 с, скрытые каталоги SAF и мелкие файлы с размером `0 < size < 20000` байт; Windows — нет. Фильтры сканера не должны влиять на identity/удаление в Sync.
5. **Разные форматы пользовательского состояния.** `state.json` и `state_json` различаются полями, версиями и защитой; объединять их нельзя.
6. **Разная устойчивость к недоступности источника.** Windows-сканер после S0-исправлений сохраняет треки при `incomplete`; Android при недоступном SAF-дереве/смене источника может потерять привязки в `likes/queue/playlists` (фильтрация по `validIds`). Sync не имеет права интерпретировать это как удаление контента.
7. **Хэши отсутствуют.** Ни Windows, ни Android сейчас не считают SHA-256 файлов; исходники `contentHash` — новая функция S1.
8. **Идентичности устройства нет.** Ни на одной платформе нет ключей, сертификатов, доверенных устройств, сетевых протоколов; всё это проектируется с нуля.
9. **Видео/аудио MIME.** Windows определяет тип по расширению (`MIME_BY_EXT`), Android — по MIME DocumentsProvider/расширению; в протоколе тип должен быть явным полем `mimeType`, а не выводиться из имени.
10. **Пользовательские обложки.** `customCovers` Windows — локальная настройка отображения, не свойство файла; в Sync не переносится.
11. **Очередь, лайки, история, статистика, громкость** — локальные пользовательские данные; в S0 они не входят в Sync-протокол (выборочная синхронизация касается треков и плейлистов).
12. **Установщик/обновления** не относятся к Sync; сервер не должен запускаться установщиком или при старте приложения.

---

## 4. Что уже готово для Sync и чего не хватает

Готовые «кирпичи», которые можно переиспользовать в S1:

- общие `src/shared/library.ts` (`deriveTrackMeta`, `buildLibrary`, `isAudioFile`), `src/shared/queue.ts`, `src/shared/format.ts`, `src/shared/stats.ts` — детерминированные функции без сетевых зависимостей;
- Windows: изолированный main-процесс (Node.js) с доступом к ФС, crypto, IPC; `DataStore` с атомарной записью и бэкапом; `scanFolders` с `incomplete`/`unavailablePaths`; протокол `volna-media://` с Range;
- Android: Java-плагин с SAF picker/обходом деревьев/`MediaMetadataRetriever`, `PlaybackService`, SharedPreferences; SQLite и Keystore доступны на платформе, но пока не используются;
- тестовая база: 47 unit-тестов (`tests/*.test.ts`), Windows E2E (16 шагов, `tests/e2e.mjs`), Android E2E (12 базовых + 1 опциональный SAF-шаг, `tests/android-e2e.mjs`).

Чего нет и что S0 обязан спроектировать, не реализуя:

- identity-модели (общие ID, contentHash, версии, реплики, плейлисты);
- версионируемого протокола, manifest, plan, transfer/resume, ошибок;
- отдельного Sync Store и журналов;
- правил конфликтов/удалений/tombstone;
- модели безопасности (ключи, QR-сопряжение, TLS pinning, доверие, отзыв, ограничения сервера);
- абстракции транспорта и локального сетевого транспорта;
- тестовой архитектуры.

---

## 5. Ограничения платформ и риски, которые архитектура обязана учитывать

1. **Android SAF**: доступ к дереву может быть отозван пользователем или провайдером; URI не равен пути; `rename`/`move` не гарантируют атомарность на всех DocumentsProvider; файлы могут быть в облачных провайдерах (медленно, ограничения квот). Staging/trash должны находиться внутри выбранного sync-дерева в скрытой `.volna-sync` (текущий SAF-сканер уже пропускает имена, начинающиеся с `.`). Видимость `.volna-sync` в сторонних файловых менеджерах возможна — это приемлемо, но исходные файлы вне sync-корня Sync не трогает.
2. **Windows внешние диски/сетевые шары**: путь может временно исчезать; существующий `incomplete`/`unavailablePaths` — основа для `unavailable`, но Sync обязан хранить собственную `availability` реплик и не выводить удаление из текущей библиотеки.
3. **WebView Android**: фоновое выполнение ненадёжно; сервер и передача файлов должны жить в нативном слое, UI — только управление/подтверждения. Долгие фоновые сессии без открытого приложения не входят в S1; сервер активен только в режиме сопряжения/ожидания на экране Sync и останавливается по таймауту/закрытию.
4. **Windows Electron**: main-процесс имеет полный доступ к ФС/сети; renderer изолирован. Сетевой сервер не должен стартовать при запуске плеера, не должен слушать `0.0.0.0`/публичные интерфейсы и не должен обходить single-instance/оконную модель.
5. **Локальная сеть**: mDNS может быть заблокирован роутером/Windows Firewall; нужен fallback (QR содержит endpoint, ручной ввод кода/адреса). Android 13+ требует `NEARBY_WIFI_DEVICES` только для некоторых Wi-Fi API, для NSD/mDNS достаточно `INTERNET` + `ACCESS_NETWORK_STATE`; это будет уточнено в S1. QR-сканирование на Android потребует камеры и библиотеки сканирования (в текущем `package.json` её нет; в S1 допускается зависимость или нативный ZXing/ML Kit; S0 ничего не добавляет).
6. **Криптография**: на Windows доступен Node `crypto`; на Android — Java `MessageDigest`/`Signature`/`KeyStore`/`SSLContext`. Чтобы не тащить тяжёлые зависимости, протокол использует стандартные ECDSA P-256/SHA-256, TLS 1.2+ (приоритет 1.3), SHA-256; выбор конкретной TLS/HTTP-библиотеки — решение S1, но требования к pinning и потоковой передаче фиксируются в S0.
7. **Юридические/пользовательские данные**: сканирование/хэширование только выбранных пользователем треков; никакой телеметрии и облака; Sync State локален; в манифест не попадают абсолютные пути, URI, имена папок и локальные ID. Отдельно: Android Auto Backup (`allowBackup="true"`) должен быть отключён или исключать Sync DB/ключи/доверие в S1 (S0_DATA_MODEL §2.2, S0_SECURITY §2).
8. **Неполнота существующих тестов**: текущие E2E не покрывают сеть, криптографию, конкурентные изменения и Sync; для S1 нужна отдельная тестовая архитектура (см. `S0_TEST_PLAN.md`).

---

## 6. Выводы аудита (вход в проектирование)

1. Плеер уже разделён на платформенные слои достаточно хорошо, чтобы добавить Sync как **отдельную подсистему** без изменения логики воспроизведения и без миграции существующих `library.json`/`state.json`/`state_json`.
2. Ни один существующий идентификатор (`tr_*`, `ar_*`, `al_*`, `pl_*`) не годится в качестве межплатформенного идентификатора; необходима новая identity-модель на основе `syncTrackId` и SHA-256.
3. Локальные библиотеки и пользовательское состояние должны остаться автономными; Sync хранит собственные метаданные/реплики/журналы и только проецирует согласованные изменения плейлистов/файлов через явные адаптеры S1.
4. Обязательные ограничения для проектирования: неизменяемые байты файлов + снимок метаданных; отсутствие автоматического удаления оригиналов; отдельные операции «локальное удаление копии» и «подтверждённое удаление»; fail-safe при недоступности источника/SAF/диска и неполном манифесте; явное подтверждение пользователя перед любой синхронизацией.
5. Все проектные решения, вытекающие из аудита, зафиксированы в `S0_IDENTITY.md`, `S0_PROTOCOL.md`, `S0_DATA_MODEL.md`, `S0_SECURITY.md`, `S0_TEST_PLAN.md` и сведены в `S0_ARCHITECTURE.md`.
