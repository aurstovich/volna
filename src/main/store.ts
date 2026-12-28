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

export class DataStore {
  readonly dataDir: string;
  readonly coversDir: string;
  readonly statePath: string;
  readonly libraryPath: string;
  readonly windowStatePath: string;
  readonly defaultLibraryPath: string;

  private user: UserData;
  private settings: SettingsData;
  private library: LibrarySnapshot | null;
  private windowState: WindowState | null;

  constructor(dataDir: string, defaultLibraryPath: string) {
    this.dataDir = dataDir;
    this.coversDir = path.join(dataDir, 'covers');
    this.statePath = path.join(dataDir, 'state.json');
    this.libraryPath = path.join(dataDir, 'library.json');
    this.windowStatePath = path.join(dataDir, 'window-state.json');
    this.defaultLibraryPath = defaultLibraryPath;

    fs.mkdirSync(this.coversDir, { recursive: true });

    const defaultUser = createDefaultUser();
    const rawState = readJson(this.statePath);
    if (isRecord(rawState)) {
      this.user = normalizeUser(rawState.user, defaultUser);
      this.settings = normalizeSettings(rawState.settings, [defaultLibraryPath]);
    } else {
      this.user = defaultUser;
      this.settings = { folders: [defaultLibraryPath], autoWatch: true };
      this.persistState();
    }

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

  getDataDir(): string {
    return this.dataDir;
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
    try {
      writeJsonAtomic(this.statePath, {
        version: 1,
        user: this.user,
        settings: this.settings
      });
    } catch (error) {
      console.error('[volna] failed to persist state', error);
    }
  }
}
