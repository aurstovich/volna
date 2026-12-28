export type RepeatMode = 'off' | 'all' | 'one';

export interface Track {
  id: string;
  path: string;
  fileName: string;
  title: string;
  artist: string;
  artistId: string;
  album: string;
  albumId: string;
  albumArtist: string;
  isSingles: boolean;
  year: number | null;
  genre: string | null;
  trackNo: number | null;
  discNo: number | null;
  duration: number;
  bitrate: number | null;
  sampleRate: number | null;
  codec: string | null;
  size: number;
  mtimeMs: number;
  addedAt: number;
  coverKey: string | null;
}

export interface Album {
  id: string;
  title: string;
  artist: string;
  artistId: string;
  year: number | null;
  genre: string | null;
  isSingles: boolean;
  trackIds: string[];
  coverKey: string | null;
  addedAt: number;
  duration: number;
}

export interface Artist {
  id: string;
  name: string;
  trackIds: string[];
  albumIds: string[];
}

export interface LibrarySnapshot {
  version: number;
  tracks: Track[];
  albums: Album[];
  artists: Artist[];
  scannedAt: number;
  errors: string[];
  /** True when some folders/files were unavailable and previous entries were kept. */
  incomplete?: boolean;
  /** Root folders or subfolders that could not be read during the last scan. */
  unavailablePaths?: string[];
}

export interface ScanProgress {
  phase: 'discovering' | 'reading' | 'done' | 'error';
  current: number;
  total: number;
  folder?: string;
  message?: string;
  added?: number;
  updated?: number;
  removed?: number;
  /** Set on `done` when the scan finished with errors and kept stale tracks. */
  incomplete?: boolean;
  /** Human-readable warning for an incomplete scan. */
  warning?: string;
}

export interface QueueState {
  /** Track ids in source order. */
  items: string[];
  /** Play order: indices into items. */
  order: number[];
  /** Current position inside order. -1 means empty. */
  pos: number;
  shuffle: boolean;
  repeat: RepeatMode;
}

export interface Playlist {
  id: string;
  name: string;
  trackIds: string[];
  createdAt: number;
  updatedAt: number;
}

export interface HistoryEntry {
  trackId: string;
  playedAt: number;
}

export interface UserData {
  version: 1;
  likes: string[];
  playlists: Playlist[];
  history: HistoryEntry[];
  /** Total number of times each track was started. */
  playCounts: Record<string, number>;
  /** Number of track starts per local day (YYYY-MM-DD), used by the stats chart. */
  dailyPlays: Record<string, number>;
  queue: QueueState;
  volume: number;
  muted: boolean;
  customCovers: Record<string, string>;
}

export interface SettingsData {
  folders: string[];
  autoWatch: boolean;
}

export type StateRecoveryStatus = 'backup-restored' | 'reset' | 'read-error';

export interface StateRecoveryInfo {
  status: StateRecoveryStatus;
  restoredFromBackup: boolean;
  message: string;
  /** Where the damaged/unreadable file was preserved (when quarantine succeeded). */
  preservedPath?: string;
}

export interface BootstrapData {
  library: LibrarySnapshot | null;
  user: UserData;
  settings: SettingsData;
  appVersion: string;
  dataDir: string;
  defaultLibraryPath: string;
  platform: string;
  /** Present when state.json was damaged, recovered from backup or could not be read. */
  stateRecovery?: StateRecoveryInfo | null;
}

export interface VolnaApi {
  bootstrap(): Promise<BootstrapData>;
  scanLibrary(options?: { force?: boolean }): Promise<void>;
  pickFolder(): Promise<string | null>;
  addFolder(folder: string): Promise<SettingsData | null>;
  removeFolder(folder: string): Promise<SettingsData>;
  saveUser(user: UserData): void;
  pickCover(albumId: string): Promise<string | null>;
  showItemInFolder(trackId: string): Promise<boolean>;
  openDataFolder(): Promise<void>;
  onScanProgress(callback: (progress: ScanProgress) => void): () => void;
  onLibraryUpdated(callback: (library: LibrarySnapshot) => void): () => void;
}
