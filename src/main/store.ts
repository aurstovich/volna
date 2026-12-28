import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { createEmptyQueue } from '@shared/queue';
import { LIBRARY_VERSION } from '@shared/library';
import { normalizeDailyPlays, normalizePlayCounts } from '@shared/stats';
import type {
  HistoryEntry,
  LibrarySnapshot,
  Playlist,
  QueueState,
  RepeatMode,
  SettingsData,
  StateRecoveryInfo,
  UserData
} from '@shared/types';

export interface WindowState {
  width: number;
  height: number;
  x?: number;
  y?: number;
  maximized?: boolean;
}

export function createDefaultUser(): UserData {
  return {
    version: 1,
    likes: [],
    playlists: [],
    history: [],
    playCounts: {},
    dailyPlays: {},
    queue: createEmptyQueue(false, 'off'),
    volume: 0.8,
    muted: false,
    customCovers: {}
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function normalizeRepeat(value: unknown): RepeatMode {
  return value === 'all' || value === 'one' ? value : 'off';
}

function normalizeQueue(raw: unknown, fallback: QueueState): QueueState {
  if (!isRecord(raw)) return fallback;
  const rawItems = Array.isArray(raw.items) ? raw.items.filter((i): i is string => typeof i === 'string') : [];
  const rawOrder = Array.isArray(raw.order) ? raw.order.filter((i): i is number => Number.isInteger(i)) : [];
  const order = rawOrder.filter((i) => i >= 0 && i < rawItems.length);
  let pos = typeof raw.pos === 'number' && Number.isInteger(raw.pos) ? raw.pos : -1;
  if (order.length === 0) pos = -1;
  else pos = Math.min(Math.max(pos, 0), order.length - 1);
  return {
    items: rawItems,
    order,
    pos,
    shuffle: Boolean(raw.shuffle),
    repeat: normalizeRepeat(raw.repeat)
  };
}

function normalizeHistory(raw: unknown): HistoryEntry[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((entry): entry is Record<string, unknown> => isRecord(entry) && typeof entry.trackId === 'string')
    .map((entry) => ({
      trackId: entry.trackId as string,
      playedAt: typeof entry.playedAt === 'number' ? entry.playedAt : Date.now()
    }))
    .slice(0, 120);
}

function normalizePlaylists(raw: unknown): Playlist[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((entry): entry is Record<string, unknown> => isRecord(entry) && typeof entry.id === 'string')
    .map((entry) => ({
      id: entry.id as string,
      name: typeof entry.name === 'string' && entry.name.trim() ? entry.name : 'Плейлист',
      trackIds: Array.isArray(entry.trackIds)
        ? entry.trackIds.filter((id): id is string => typeof id === 'string')
        : [],
      createdAt: typeof entry.createdAt === 'number' ? entry.createdAt : Date.now(),
      updatedAt: typeof entry.updatedAt === 'number' ? entry.updatedAt : Date.now()
    }));
}

function normalizeCustomCovers(raw: unknown): Record<string, string> {
  if (!isRecord(raw)) return {};
  const result: Record<string, string> = {};
  for (const [key, value] of Object.entries(raw)) {
    if (typeof value === 'string' && /^[a-z0-9._-]+$/i.test(value)) result[key] = value;
  }
  return result;
}

export function normalizeUser(raw: unknown, fallback: UserData = createDefaultUser()): UserData {
  if (!isRecord(raw)) return fallback;
  const likes = Array.isArray(raw.likes) ? raw.likes.filter((id): id is string => typeof id === 'string') : fallback.likes;
  const volume =
    typeof raw.volume === 'number' && Number.isFinite(raw.volume) ? Math.min(1, Math.max(0, raw.volume)) : fallback.volume;
  return {
    version: 1,
    likes: Array.from(new Set(likes)),
    playlists: normalizePlaylists(raw.playlists),
    history: normalizeHistory(raw.history),
    playCounts: normalizePlayCounts(raw.playCounts),
    dailyPlays: normalizeDailyPlays(raw.dailyPlays),
    queue: normalizeQueue(raw.queue, fallback.queue),
    volume,
    muted: typeof raw.muted === 'boolean' ? raw.muted : fallback.muted,
    customCovers: normalizeCustomCovers(raw.customCovers)
  };
}

function normalizeSettings(raw: unknown, defaultFolders: string[]): SettingsData {
  if (!isRecord(raw)) return { folders: defaultFolders, autoWatch: true };
  const folders = Array.isArray(raw.folders)
    ? Array.from(
        new Set(
          raw.folders
            .filter((f): f is string => typeof f === 'string' && f.trim().length > 0)
            .map((f) => path.resolve(f))
        )
      )
    : defaultFolders;
  return { folders, autoWatch: raw.autoWatch !== false };
}

function writeJsonAtomic(filePath: string, data: unknown): void {
  const tempPath = `${filePath}.tmp`;
  fs.writeFileSync(tempPath, JSON.stringify(data, null, 2), 'utf8');
  fs.renameSync(tempPath, filePath);
}

function readJson(filePath: string): unknown {
  try {
    return JSON.parse(fs.readFileSync(filePath, 'utf8'));
  } catch {
    return null;
  }
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

const STATE_ENVELOPE_VERSION = 2;

interface StateData {
  user: unknown;
  settings: unknown;
  /** Version 1 files have no checksum and are upgraded on the next save. */
  legacy: boolean;
}

type StateFileRead =
  | { status: 'missing' }
  | { status: 'io-error'; error: string }
  | { status: 'corrupt'; error: string }
  | { status: 'valid'; data: StateData };

function stableStringify(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(',')}]`;
  const record = value as Record<string, unknown>;
  const keys = Object.keys(record).sort();
  const parts: string[] = [];
  for (const key of keys) {
    if (record[key] === undefined) continue;
    parts.push(`${JSON.stringify(key)}:${stableStringify(record[key])}`);
  }
  return `{${parts.join(',')}}`;
}

function computeStateIntegrity(user: unknown, settings: unknown): string {
  return createHash('sha256').update(stableStringify({ user, settings })).digest('hex');
}

function readStateFile(filePath: string): StateFileRead {
  let raw: string;
  try {
    raw = fs.readFileSync(filePath, 'utf8');
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (code === 'ENOENT') return { status: 'missing' };
    return { status: 'io-error', error: errorMessage(error) };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch (error) {
    return { status: 'corrupt', error: `некорректный JSON: ${errorMessage(error)}` };
  }
  if (!isRecord(parsed)) return { status: 'corrupt', error: 'корень файла не является объектом' };
  if (!isRecord(parsed.user)) return { status: 'corrupt', error: 'отсутствует объект user' };
  if (!isRecord(parsed.settings)) return { status: 'corrupt', error: 'отсутствует объект settings' };

  if (parsed.version === STATE_ENVELOPE_VERSION) {
    if (typeof parsed.integrity !== 'string' || !/^[0-9a-f]{64}$/i.test(parsed.integrity)) {
      return { status: 'corrupt', error: 'отсутствует контрольная сумма' };
    }
    const expected = computeStateIntegrity(parsed.user, parsed.settings);
    if (expected !== parsed.integrity.toLowerCase()) {
      return { status: 'corrupt', error: 'контрольная сумма не совпадает' };
    }
    return { status: 'valid', data: { user: parsed.user, settings: parsed.settings, legacy: false } };
  }
  if (parsed.version === 1 || parsed.version === undefined) {
    return { status: 'valid', data: { user: parsed.user, settings: parsed.settings, legacy: true } };
  }
  return { status: 'corrupt', error: `неизвестная версия состояния: ${String(parsed.version)}` };
}

/**
 * Moves (or, if renaming fails, copies and removes) a damaged file next to the
 * original. When `cleared` is false the original path still holds unreadable
 * data and the caller must not overwrite it.
 */
function quarantineFile(
  filePath: string,
  label: string
): { cleared: boolean; preservedPath?: string; error?: string } {
  if (!fs.existsSync(filePath)) return { cleared: true };
  const dir = path.dirname(filePath);
  const ext = path.extname(filePath);
  const base = path.basename(filePath, ext);
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  let target = path.join(dir, `${base}.${label}-${stamp}${ext}`);
  let counter = 1;
  while (fs.existsSync(target)) target = path.join(dir, `${base}.${label}-${stamp}-${counter++}${ext}`);

  try {
    fs.renameSync(filePath, target);
    return { cleared: true, preservedPath: target };
  } catch {
    try {
      fs.copyFileSync(filePath, target, fs.constants.COPYFILE_EXCL);
    } catch (copyError) {
      return { cleared: false, error: `не удалось сохранить копию: ${errorMessage(copyError)}` };
    }
    try {
      fs.unlinkSync(filePath);
      return { cleared: true, preservedPath: target };
    } catch (unlinkError) {
      return {
        cleared: false,
        preservedPath: target,
        error: `копия сохранена, но исходный файл не удалён: ${errorMessage(unlinkError)}`
      };
    }
  }
}

export class DataStore {
  readonly dataDir: string;
  readonly coversDir: string;
  readonly statePath: string;
  readonly backupPath: string;
  readonly libraryPath: string;
  readonly windowStatePath: string;
  readonly defaultLibraryPath: string;

  private user!: UserData;
  private settings!: SettingsData;
  private library: LibrarySnapshot | null;
  private windowState: WindowState | null;
  private recovery: StateRecoveryInfo | null;
  /** Set when an unreadable/unquarantinable state.json must not be overwritten. */
  private stateWriteBlocked: boolean;

  constructor(dataDir: string, defaultLibraryPath: string) {
    this.dataDir = dataDir;
    this.coversDir = path.join(dataDir, 'covers');
    this.statePath = path.join(dataDir, 'state.json');
    this.backupPath = `${this.statePath}.bak`;
    this.libraryPath = path.join(dataDir, 'library.json');
    this.windowStatePath = path.join(dataDir, 'window-state.json');
    this.defaultLibraryPath = defaultLibraryPath;
    this.recovery = null;
    this.stateWriteBlocked = false;

    fs.mkdirSync(this.coversDir, { recursive: true });
    this.loadState([defaultLibraryPath]);

    const rawLibrary = readJson(this.libraryPath);
    if (isRecord(rawLibrary) && Array.isArray(rawLibrary.tracks) && Array.isArray(rawLibrary.albums)) {
      const library = rawLibrary as unknown as LibrarySnapshot;
      if (library.version === LIBRARY_VERSION) this.library = library;
      else this.library = null;
    } else {
      this.library = null;
    }

    const rawWindow = readJson(this.windowStatePath);
    this.windowState = isRecord(rawWindow) ? (rawWindow as unknown as WindowState) : null;
  }

  /**
   * Loads state.json with integrity validation and backup recovery:
   * - a damaged file is quarantined next to the original and never silently clobbered;
   * - a valid state.json.bak restores playlists, likes, history and settings;
   * - an unreadable file (I/O error or failed quarantine) blocks persistence
   *   so unsaved data on disk cannot be overwritten.
   */
  private loadState(defaultFolders: string[]): void {
    const defaultUser = createDefaultUser();
    const defaultSettings: SettingsData = { folders: defaultFolders, autoWatch: true };
    let userRaw: unknown = null;
    let settingsRaw: unknown = null;
    let hasData = false;
    let shouldPersist = false;

    const primary = readStateFile(this.statePath);
    if (primary.status === 'valid') {
      userRaw = primary.data.user;
      settingsRaw = primary.data.settings;
      hasData = true;
      // Refresh the backup and upgrade legacy/checksum-less files on startup.
      shouldPersist = true;
    } else if (primary.status === 'io-error') {
      this.stateWriteBlocked = true;
      const backup = readStateFile(this.backupPath);
      if (backup.status === 'valid') {
        userRaw = backup.data.user;
        settingsRaw = backup.data.settings;
        hasData = true;
        this.recovery = {
          status: 'read-error',
          restoredFromBackup: true,
          message: `Не удалось прочитать state.json (${primary.error}). Используется резервная копия; state.json не изменялся, новые изменения не сохранятся.`
        };
      } else {
        this.recovery = {
          status: 'read-error',
          restoredFromBackup: false,
          message: `Не удалось прочитать state.json (${primary.error}). Файл не перезаписывается, изменения не сохранятся до устранения проблемы.`
        };
      }
    } else {
      let preservedPath: string | undefined;
      let corruptError: string | null = primary.status === 'corrupt' ? primary.error : null;
      if (primary.status === 'corrupt') {
        const quarantine = quarantineFile(this.statePath, 'corrupt');
        preservedPath = quarantine.preservedPath;
        if (!quarantine.cleared) {
          this.stateWriteBlocked = true;
          corruptError = `${primary.error}; ${quarantine.error ?? 'не удалось убрать повреждённый файл'}`;
        }
      }

      const backup = readStateFile(this.backupPath);
      if (backup.status === 'valid') {
        userRaw = backup.data.user;
        settingsRaw = backup.data.settings;
        hasData = true;
        if (!this.stateWriteBlocked) shouldPersist = true;
        if (primary.status === 'corrupt') {
          this.recovery = {
            status: 'backup-restored',
            restoredFromBackup: true,
            preservedPath,
            message: this.stateWriteBlocked
              ? `state.json повреждён (${corruptError}). Данные прочитаны из резервной копии, но state.json не перезаписывается; новые изменения не сохранятся.`
              : `state.json повреждён (${corruptError}). Повреждённый файл сохранён как «${preservedPath ? path.basename(preservedPath) : '…'}», данные восстановлены из резервной копии.`
          };
        } else {
          this.recovery = {
            status: 'backup-restored',
            restoredFromBackup: true,
            message: this.stateWriteBlocked
              ? 'state.json отсутствовал; данные прочитаны из резервной копии, но сохранение на диск заблокировано.'
              : 'state.json отсутствовал — данные восстановлены из резервной копии.'
          };
        }
      } else {
        if (backup.status === 'corrupt') {
          quarantineFile(this.backupPath, 'bak-corrupt');
        }
        if (primary.status === 'corrupt') {
          if (this.stateWriteBlocked) {
            this.recovery = {
              status: 'read-error',
              restoredFromBackup: false,
              preservedPath,
              message: `state.json повреждён (${corruptError}), а резервная копия недоступна. Повреждённый файл не перезаписывается; профиль запущен со значениями по умолчанию, изменения не сохранятся.`
            };
          } else {
            shouldPersist = true;
            this.recovery = {
              status: 'reset',
              restoredFromBackup: false,
              preservedPath,
              message: `state.json повреждён (${primary.error}). Он сохранён как «${preservedPath ? path.basename(preservedPath) : '…'}»; профиль сброшен к значениям по умолчанию.`
            };
          }
        } else if (backup.status === 'corrupt') {
          shouldPersist = true;
          this.recovery = {
            status: 'reset',
            restoredFromBackup: false,
            message: 'Резервная копия state.json повреждена; профиль сброшен к значениям по умолчанию.'
          };
        } else {
          // Normal first run: neither state.json nor its backup exists yet.
          shouldPersist = true;
        }
      }
    }

    this.user = hasData ? normalizeUser(userRaw, defaultUser) : defaultUser;
    this.settings = hasData ? normalizeSettings(settingsRaw, defaultFolders) : defaultSettings;
    if (shouldPersist) this.persistState();
  }

  getDataDir(): string {
    return this.dataDir;
  }

  getStateRecovery(): StateRecoveryInfo | null {
    return this.recovery;
  }

  getUser(): UserData {
    return this.user;
  }

  setUser(raw: unknown): void {
    this.user = normalizeUser(raw, this.user);
    this.persistState();
  }

  getSettings(): SettingsData {
    return this.settings;
  }

  addFolder(folder: string): SettingsData | null {
    const resolved = path.resolve(folder);
    try {
      if (!fs.statSync(resolved).isDirectory()) return null;
    } catch {
      return null;
    }
    if (!this.settings.folders.some((f) => f.toLowerCase() === resolved.toLowerCase())) {
      this.settings = { ...this.settings, folders: [...this.settings.folders, resolved] };
      this.persistState();
    }
    return this.settings;
  }

  removeFolder(folder: string): SettingsData {
    const resolved = path.resolve(folder);
    this.settings = {
      ...this.settings,
      folders: this.settings.folders.filter((f) => f.toLowerCase() !== resolved.toLowerCase())
    };
    this.persistState();
    return this.settings;
  }

  getLibrary(): LibrarySnapshot | null {
    return this.library;
  }

  setLibrary(library: LibrarySnapshot): void {
    this.library = library;
    writeJsonAtomic(this.libraryPath, library);
  }

  getWindowState(): WindowState | null {
    return this.windowState;
  }

  setWindowState(state: WindowState): void {
    this.windowState = state;
    try {
      writeJsonAtomic(this.windowStatePath, state);
    } catch {
      // Window geometry is not critical.
    }
  }

  private persistState(): void {
    if (this.stateWriteBlocked) {
      console.warn('[volna] state persistence is blocked to protect an unreadable state.json');
      return;
    }
    try {
      const payload = {
        version: STATE_ENVELOPE_VERSION,
        savedAt: new Date().toISOString(),
        integrity: computeStateIntegrity(this.user, this.settings),
        user: this.user,
        settings: this.settings
      };
      writeJsonAtomic(this.statePath, payload);
      try {
        writeJsonAtomic(this.backupPath, payload);
      } catch (backupError) {
        console.error('[volna] failed to update state backup', backupError);
      }
    } catch (error) {
      console.error('[volna] failed to persist state', error);
    }
  }
}
