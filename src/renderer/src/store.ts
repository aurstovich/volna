import { create } from 'zustand';
import type {
  Album,
  Artist,
  LibrarySnapshot,
  Playlist,
  QueueState,
  ScanProgress,
  SettingsData,
  Track,
  UserData
} from '@shared/types';
import {
  addToQueue as addToQueuePure,
  clearQueue as clearQueuePure,
  currentTrackId,
  makeQueue,
  nextTrack,
  prevTrack,
  removeQueueAt,
  sanitizeQueue,
  setRepeat,
  toggleShuffle as toggleShufflePure
} from '@shared/queue';
import { clamp, pluralize } from '@shared/format';
import { recordPlayStats } from '@shared/stats';
import { audioEngine } from './player/audio';
import { useUiStore } from './store/uiStore';

export interface ScanState {
  active: boolean;
  phase: 'idle' | 'discovering' | 'reading' | 'done' | 'error';
  current: number;
  total: number;
  error: string | null;
  lastResult: { added: number; updated: number; removed: number } | null;
}

type IdMaps = {
  tracksById: Record<string, Track>;
  albumsById: Record<string, Album>;
  artistsById: Record<string, Artist>;
};

export interface AppState extends IdMaps {
  ready: boolean;
  initError: string | null;
  appVersion: string;
  dataDir: string;
  defaultLibraryPath: string;
  library: LibrarySnapshot | null;
  settings: SettingsData;
  user: UserData;
  scan: ScanState;

  isPlaying: boolean;
  currentTime: number;
  duration: number;
  playbackError: string | null;

  init: () => Promise<void>;
  rescan: (force?: boolean) => Promise<void>;
  addFolder: (folder: string) => Promise<boolean>;
  removeFolder: (folder: string) => Promise<void>;

  toggleLike: (trackId: string) => void;
  createPlaylist: (name: string, trackIds?: string[]) => string;
  renamePlaylist: (playlistId: string, name: string) => void;
  deletePlaylist: (playlistId: string) => void;
  addToPlaylist: (playlistId: string, trackIds: string[]) => number;
  removeFromPlaylist: (playlistId: string, trackId: string) => void;
  reorderPlaylist: (playlistId: string, fromIndex: number, toIndex: number) => void;
  setCustomCover: (albumId: string, coverKey: string | null) => void;

  playTracks: (trackIds: string[], startId?: string, options?: { shuffle?: boolean }) => void;
  playShuffle: (trackIds: string[]) => void;
  playFromQueuePos: (orderPos: number) => void;
  togglePlay: () => void;
  next: () => void;
  prev: () => void;
  seek: (seconds: number) => void;
  setVolume: (volume: number) => void;
  toggleMute: () => void;
  toggleShuffle: () => void;
  cycleRepeat: () => void;
  addToQueue: (trackIds: string[], position: 'next' | 'end') => void;
  removeQueueEntry: (orderPos: number) => void;
  clearQueue: () => void;
  dismissPlaybackError: () => void;

  _applyLibrary: (library: LibrarySnapshot) => void;
  _onScanProgress: (progress: ScanProgress) => void;
  _onTrackEnded: () => void;
  _onAudioError: (message: string) => void;
  _onAudioPlay: () => void;
  _onAudioPause: () => void;
  _onAudioTime: (time: number) => void;
  _onAudioDuration: (duration: number) => void;
}

const EMPTY_SCAN: ScanState = {
  active: false,
  phase: 'idle',
  current: 0,
  total: 0,
  error: null,
  lastResult: null
};

function errorMessage(error: unknown): string {
  if (error instanceof Error) return error.message;
  return String(error);
}

function buildIndex(library: LibrarySnapshot | null): IdMaps {
  const tracksById: Record<string, Track> = {};
  const albumsById: Record<string, Album> = {};
  const artistsById: Record<string, Artist> = {};
  if (library) {
    for (const track of library.tracks) tracksById[track.id] = track;
    for (const album of library.albums) albumsById[album.id] = album;
    for (const artist of library.artists) artistsById[artist.id] = artist;
  }
  return { tracksById, albumsById, artistsById };
}

function queueEqual(a: QueueState, b: QueueState): boolean {
  if (a === b) return true;
  if (a.pos !== b.pos || a.shuffle !== b.shuffle || a.repeat !== b.repeat) return false;
  if (a.items.length !== b.items.length || a.order.length !== b.order.length) return false;
  for (let i = 0; i < a.items.length; i++) if (a.items[i] !== b.items[i]) return false;
  for (let i = 0; i < a.order.length; i++) if (a.order[i] !== b.order[i]) return false;
  return true;
}

function sameStringMap(a: Record<string, string>, b: Record<string, string>): boolean {
  const keysA = Object.keys(a);
  const keysB = Object.keys(b);
  if (keysA.length !== keysB.length) return false;
  return keysA.every((key) => a[key] === b[key]);
}

function sameNumberMap(a: Record<string, number>, b: Record<string, number>): boolean {
  const keysA = Object.keys(a);
  const keysB = Object.keys(b);
  if (keysA.length !== keysB.length) return false;
  return keysA.every((key) => a[key] === b[key]);
}

function sanitizeUserForLibrary(user: UserData, library: LibrarySnapshot): UserData {
  const validTracks = new Set(library.tracks.map((t) => t.id));
  const validAlbums = new Set(library.albums.map((a) => a.id));

  const likes = user.likes.filter((id) => validTracks.has(id));
  const playlists = user.playlists.map((playlist) => {
    const trackIds = playlist.trackIds.filter((id) => validTracks.has(id));
    return trackIds.length === playlist.trackIds.length ? playlist : { ...playlist, trackIds };
  });
  const history = user.history.filter((entry) => validTracks.has(entry.trackId));
  const playCounts: Record<string, number> = {};
  for (const [trackId, count] of Object.entries(user.playCounts)) {
    if (validTracks.has(trackId) && count > 0) playCounts[trackId] = count;
  }
  const queue = sanitizeQueue(user.queue, validTracks);
  const customCovers: Record<string, string> = {};
  for (const [albumId, key] of Object.entries(user.customCovers)) {
    if (validAlbums.has(albumId) && validTracks.size > 0) customCovers[albumId] = key;
  }

  const unchanged =
    likes.length === user.likes.length &&
    playlists.every((playlist, index) => playlist === user.playlists[index]) &&
    history.length === user.history.length &&
    sameNumberMap(playCounts, user.playCounts) &&
    queueEqual(queue, user.queue) &&
    sameStringMap(customCovers, user.customCovers);

  if (unchanged) return user;
  return { ...user, likes, playlists, history, playCounts, queue, customCovers };
}

function makeLocalId(prefix: string): string {
  try {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
      return `${prefix}_${crypto.randomUUID()}`;
    }
  } catch {
    // fall through
  }
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
}

let saveTimer: ReturnType<typeof setTimeout> | null = null;
let pendingUser: UserData | null = null;

function flushPersist(): void {
  if (saveTimer) {
    clearTimeout(saveTimer);
    saveTimer = null;
  }
  if (pendingUser) {
    const user = pendingUser;
    pendingUser = null;
    try {
      window.volna.saveUser(user);
    } catch {
      // Renderer may be tearing down.
    }
  }
}

function schedulePersist(user: UserData): void {
  pendingUser = user;
  if (saveTimer) clearTimeout(saveTimer);
  saveTimer = setTimeout(flushPersist, 120);
}

if (typeof window !== 'undefined') {
  window.addEventListener('beforeunload', flushPersist);
}

let initStarted = false;
let listenersBound = false;
/** Track id whose current playback session is already counted as a listen. */
let countedTrackId: string | null = null;

export const useAppStore = create<AppState>((set, get) => {
  /**
   * Moves a track to the top of "Недавно слушали" and, when `countListen` is
   * true, increments its listen counter and today's activity.
   */
  const notePlayed = (trackId: string, countListen: boolean): void => {
    const state = get();
    if (!state.tracksById[trackId]) return;
    const now = Date.now();
    const history = [
      { trackId, playedAt: now },
      ...state.user.history.filter((entry) => entry.trackId !== trackId)
    ].slice(0, 100);
    let playCounts = state.user.playCounts;
    let dailyPlays = state.user.dailyPlays;
    if (countListen) {
      const next = recordPlayStats(playCounts, dailyPlays, trackId, now);
      playCounts = next.playCounts;
      dailyPlays = next.dailyPlays;
      countedTrackId = trackId;
    }
    const user = { ...state.user, history, playCounts, dailyPlays };
    set({ user });
    schedulePersist(user);
  };

  const startCurrent = (autoplay: boolean): void => {
    const state = get();
    const trackId = currentTrackId(state.user.queue);
    const track = trackId ? state.tracksById[trackId] : null;
    if (!track) {
      countedTrackId = null;
      audioEngine.stop();
      set({ isPlaying: false, currentTime: 0, duration: 0 });
      return;
    }
    set({
      currentTime: 0,
      duration: track.duration,
      playbackError: null,
      isPlaying: autoplay
    });
    if (!autoplay) countedTrackId = null;
    audioEngine.load(track.id, autoplay);
    notePlayed(track.id, autoplay);
  };

  return {
    ready: false,
    initError: null,
    appVersion: '',
    dataDir: '',
    defaultLibraryPath: '',
    library: null,
    tracksById: {},
    albumsById: {},
    artistsById: {},
    settings: { folders: [], autoWatch: true },
    user: {
      version: 1,
      likes: [],
      playlists: [],
      history: [],
      playCounts: {},
      dailyPlays: {},
      queue: { items: [], order: [], pos: -1, shuffle: false, repeat: 'off' },
      volume: 0.8,
      muted: false,
      customCovers: {}
    },
    scan: EMPTY_SCAN,
    isPlaying: false,
    currentTime: 0,
    duration: 0,
    playbackError: null,

    async init() {
      if (initStarted) return;
      initStarted = true;
      countedTrackId = null;

      audioEngine.configure({
        onTime: (time) => get()._onAudioTime(time),
        onDuration: (duration) => get()._onAudioDuration(duration),
        onEnded: () => get()._onTrackEnded(),
        onError: (message) => get()._onAudioError(message),
        onPlay: () => get()._onAudioPlay(),
        onPause: () => get()._onAudioPause()
      });

      if (!listenersBound) {
        listenersBound = true;
        window.volna.onScanProgress((progress) => get()._onScanProgress(progress));
        window.volna.onLibraryUpdated((library) => get()._applyLibrary(library));
      }

      try {
        const data = await window.volna.bootstrap();
        const index = buildIndex(data.library);
        let user = data.user;
        if (data.library) user = sanitizeUserForLibrary(user, data.library);

        audioEngine.init(user.volume, user.muted);
        const currentId = currentTrackId(user.queue);
        const currentTrack = currentId ? index.tracksById[currentId] : null;

        set({
          ready: true,
          initError: null,
          appVersion: data.appVersion,
          dataDir: data.dataDir,
          defaultLibraryPath: data.defaultLibraryPath,
          settings: data.settings,
          library: data.library,
          ...index,
          user,
          scan: { ...EMPTY_SCAN, active: true, phase: 'discovering' },
          isPlaying: false,
          currentTime: 0,
          duration: currentTrack?.duration ?? 0,
          playbackError: null
        });

        if (user !== data.user) schedulePersist(user);
        if (data.stateRecovery?.message) {
          useUiStore
            .getState()
            .notify(data.stateRecovery.message, data.stateRecovery.restoredFromBackup ? 'success' : 'error');
        }
        if (currentTrack) audioEngine.load(currentTrack.id, false);
        void get().rescan(false);
      } catch (error) {
        set({ ready: true, initError: errorMessage(error) });
      }
    },

    async rescan(force = false) {
      set((state) => ({
        scan: {
          ...state.scan,
          active: true,
          error: null,
          phase: state.scan.phase === 'reading' ? 'reading' : 'discovering'
        }
      }));
      try {
        await window.volna.scanLibrary({ force });
      } catch (error) {
        set((state) => ({
          scan: { ...state.scan, active: false, phase: 'error', error: errorMessage(error) }
        }));
      }
    },

    async addFolder(folder) {
      try {
        const settings = await window.volna.addFolder(folder);
        if (!settings) return false;
        set((state) => ({
          settings,
          scan: { ...state.scan, active: true, phase: 'discovering', error: null }
        }));
        return true;
      } catch (error) {
        useUiStore.getState().notify(`Не удалось добавить папку: ${errorMessage(error)}`, 'error');
        return false;
      }
    },

    async removeFolder(folder) {
      try {
        const settings = await window.volna.removeFolder(folder);
        set((state) => ({
          settings,
          scan: { ...state.scan, active: true, phase: 'discovering', error: null }
        }));
      } catch (error) {
        useUiStore.getState().notify(`Не удалось убрать папку: ${errorMessage(error)}`, 'error');
      }
    },

    toggleLike(trackId) {
      const state = get();
      if (!state.tracksById[trackId]) return;
      const liked = state.user.likes.includes(trackId);
      const likes = liked
        ? state.user.likes.filter((id) => id !== trackId)
        : [trackId, ...state.user.likes];
      const user = { ...state.user, likes };
      set({ user });
      schedulePersist(user);
    },

    createPlaylist(name, trackIds = []) {
      const state = get();
      const now = Date.now();
      const ids = trackIds.filter((id) => Boolean(state.tracksById[id]));
      const playlist: Playlist = {
        id: makeLocalId('pl'),
        name: name.trim() || 'Новый плейлист',
        trackIds: ids,
        createdAt: now,
        updatedAt: now
      };
      const user = { ...state.user, playlists: [...state.user.playlists, playlist] };
      set({ user });
      schedulePersist(user);
      return playlist.id;
    },

    renamePlaylist(playlistId, name) {
      const trimmed = name.trim();
      if (!trimmed) return;
      const state = get();
      const playlists = state.user.playlists.map((playlist) =>
        playlist.id === playlistId ? { ...playlist, name: trimmed, updatedAt: Date.now() } : playlist
      );
      const user = { ...state.user, playlists };
      set({ user });
      schedulePersist(user);
    },

    deletePlaylist(playlistId) {
      const state = get();
      const playlists = state.user.playlists.filter((playlist) => playlist.id !== playlistId);
      if (playlists.length === state.user.playlists.length) return;
      const user = { ...state.user, playlists };
      set({ user });
      schedulePersist(user);
    },

    addToPlaylist(playlistId, trackIds) {
      const state = get();
      const playlist = state.user.playlists.find((p) => p.id === playlistId);
      if (!playlist) return 0;
      const existing = new Set(playlist.trackIds);
      const added: string[] = [];
      for (const id of trackIds) {
        if (state.tracksById[id] && !existing.has(id)) {
          existing.add(id);
          added.push(id);
        }
      }
      if (added.length === 0) return 0;
      const playlists = state.user.playlists.map((p) =>
        p.id === playlistId
          ? { ...p, trackIds: [...p.trackIds, ...added], updatedAt: Date.now() }
          : p
      );
      const user = { ...state.user, playlists };
      set({ user });
      schedulePersist(user);
      return added.length;
    },

    removeFromPlaylist(playlistId, trackId) {
      const state = get();
      let changed = false;
      const playlists = state.user.playlists.map((playlist) => {
        if (playlist.id !== playlistId || !playlist.trackIds.includes(trackId)) return playlist;
        changed = true;
        return {
          ...playlist,
          trackIds: playlist.trackIds.filter((id) => id !== trackId),
          updatedAt: Date.now()
        };
      });
      if (!changed) return;
      const user = { ...state.user, playlists };
      set({ user });
      schedulePersist(user);
    },

    reorderPlaylist(playlistId, fromIndex, toIndex) {
      const state = get();
      const playlist = state.user.playlists.find((p) => p.id === playlistId);
      if (!playlist) return;
      const length = playlist.trackIds.length;
      if (
        fromIndex < 0 ||
        toIndex < 0 ||
        fromIndex >= length ||
        toIndex >= length ||
        fromIndex === toIndex
      ) {
        return;
      }
      const trackIds = playlist.trackIds.slice();
      const [moved] = trackIds.splice(fromIndex, 1);
      trackIds.splice(toIndex, 0, moved);
      const playlists = state.user.playlists.map((p) =>
        p.id === playlistId ? { ...p, trackIds, updatedAt: Date.now() } : p
      );
      const user = { ...state.user, playlists };
      set({ user });
      schedulePersist(user);
    },

    setCustomCover(albumId, coverKey) {
      const state = get();
      const customCovers = { ...state.user.customCovers };
      if (coverKey) customCovers[albumId] = coverKey;
      else delete customCovers[albumId];
      if (sameStringMap(customCovers, state.user.customCovers)) return;
      const user = { ...state.user, customCovers };
      set({ user });
      schedulePersist(user);
    },

    playTracks(trackIds, startId, options = {}) {
      const state = get();
      const valid = trackIds.filter((id) => Boolean(state.tracksById[id]));
      if (valid.length === 0) return;
      const queue = makeQueue(valid, {
        startId: startId ?? null,
        shuffle: Boolean(options.shuffle),
        repeat: state.user.queue.repeat
      });
      const user = { ...state.user, queue };
      set({ user });
      startCurrent(true);
    },

    playShuffle(trackIds) {
      get().playTracks(trackIds, undefined, { shuffle: true });
    },

    playFromQueuePos(orderPos) {
      const state = get();
      const queue = state.user.queue;
      if (orderPos < 0 || orderPos >= queue.order.length) return;
      if (orderPos === queue.pos) return;
      const user = { ...state.user, queue: { ...queue, pos: orderPos } };
      set({ user });
      startCurrent(true);
    },

    togglePlay() {
      const state = get();
      const currentId = currentTrackId(state.user.queue);
      const track = currentId ? state.tracksById[currentId] : null;
      if (!currentId || !track) {
        const all = state.library?.tracks.map((t) => t.id) ?? [];
        if (all.length > 0) get().playTracks(all, undefined, { shuffle: state.user.queue.shuffle });
        return;
      }
      if (audioEngine.isPlaying()) {
        audioEngine.pause();
        set({ isPlaying: false });
        return;
      }
      if (audioEngine.isLoaded(currentId)) {
        set({ isPlaying: true, playbackError: null });
        audioEngine.play();
        notePlayed(currentId, countedTrackId !== currentId);
      } else {
        startCurrent(true);
      }
    },

    next() {
      const state = get();
      const res = nextTrack(state.user.queue, { ended: false });
      if (res.trackChanged) {
        const user = { ...state.user, queue: res.state };
        set({ user });
        startCurrent(true);
      } else if (res.restart) {
        audioEngine.seek(0);
        set({ currentTime: 0 });
        audioEngine.play();
        const currentId = currentTrackId(state.user.queue);
        if (currentId) notePlayed(currentId, true);
      }
    },

    prev() {
      const state = get();
      if (!currentTrackId(state.user.queue)) return;
      if (state.currentTime > 3) {
        audioEngine.seek(0);
        set({ currentTime: 0 });
        return;
      }
      const res = prevTrack(state.user.queue);
      if (res.trackChanged) {
        const user = { ...state.user, queue: res.state };
        set({ user });
        startCurrent(true);
      } else {
        audioEngine.seek(0);
        set({ currentTime: 0 });
      }
    },

    seek(seconds) {
      const state = get();
      const currentId = currentTrackId(state.user.queue);
      if (!currentId) return;
      const total = state.duration || state.tracksById[currentId]?.duration || 0;
      const target = clamp(seconds, 0, Math.max(0, total));
      if (!audioEngine.isLoaded(currentId)) audioEngine.load(currentId, false);
      audioEngine.seek(target);
      set({ currentTime: target });
    },

    setVolume(volume) {
      const state = get();
      const next = clamp(volume, 0, 1);
      const unmute = state.user.muted && next > 0;
      audioEngine.setVolume(next);
      if (unmute) audioEngine.setMuted(false);
      const user = { ...state.user, volume: next, muted: unmute ? false : state.user.muted };
      set({ user });
      schedulePersist(user);
    },

    toggleMute() {
      const state = get();
      const muted = !state.user.muted;
      audioEngine.setMuted(muted);
      const user = { ...state.user, muted };
      set({ user });
      schedulePersist(user);
    },

    toggleShuffle() {
      const state = get();
      const queue = toggleShufflePure(state.user.queue);
      const user = { ...state.user, queue };
      set({ user });
      schedulePersist(user);
    },

    cycleRepeat() {
      const state = get();
      const current = state.user.queue.repeat;
      const repeat = current === 'off' ? 'all' : current === 'all' ? 'one' : 'off';
      const queue = setRepeat(state.user.queue, repeat);
      const user = { ...state.user, queue };
      set({ user });
      schedulePersist(user);
    },

    addToQueue(trackIds, position) {
      const state = get();
      const valid = trackIds.filter((id) => Boolean(state.tracksById[id]));
      if (valid.length === 0) return;
      const wasEmpty = !currentTrackId(state.user.queue);
      const queue = addToQueuePure(state.user.queue, valid, position);
      const user = { ...state.user, queue };
      set({ user });
      if (wasEmpty) startCurrent(true);
      else schedulePersist(user);
    },

    removeQueueEntry(orderPos) {
      const state = get();
      const queue = state.user.queue;
      if (orderPos < 0 || orderPos >= queue.order.length) return;
      const hadNext = orderPos < queue.order.length - 1;
      const res = removeQueueAt(queue, orderPos);
      if (!res.removedCurrent) {
        if (res.state === queue) return;
        const user = { ...state.user, queue: res.state };
        set({ user });
        schedulePersist(user);
        return;
      }

      const wasPlaying = state.isPlaying;
      audioEngine.stop();
      if (res.empty) {
        const user = { ...state.user, queue: res.state };
        set({ user, isPlaying: false, currentTime: 0, duration: 0 });
        schedulePersist(user);
        return;
      }

      const user = { ...state.user, queue: res.state };
      set({ user, isPlaying: false, currentTime: 0 });
      startCurrent(wasPlaying && hadNext);
    },

    clearQueue() {
      const state = get();
      if (state.user.queue.order.length === 0) return;
      const queue = clearQueuePure(state.user.queue);
      const user = { ...state.user, queue };
      set({ user });
      schedulePersist(user);
    },

    dismissPlaybackError() {
      set({ playbackError: null });
    },

    _applyLibrary(library) {
      const state = get();
      const prevLibrary = state.library;
      const prevCurrentId = currentTrackId(state.user.queue);
      const index = buildIndex(library);
      const user = sanitizeUserForLibrary(state.user, library);
      const newCurrentId = currentTrackId(user.queue);
      const currentChanged = prevCurrentId !== newCurrentId;
      const currentTrack = newCurrentId ? index.tracksById[newCurrentId] : null;

      const patch: Partial<AppState> = { library, ...index, user };

      if (currentChanged) {
        countedTrackId = null;
        audioEngine.stop();
        patch.isPlaying = false;
        patch.currentTime = 0;
        patch.duration = currentTrack?.duration ?? 0;
        patch.playbackError = null;
      } else if (currentTrack) {
        if (!state.isPlaying) patch.duration = currentTrack.duration;
      }

      set(patch);

      if (currentChanged) {
        if (currentTrack) audioEngine.load(currentTrack.id, false);
      } else if (currentTrack && audioEngine.getLoadedTrackId() !== currentTrack.id && !state.isPlaying) {
        audioEngine.load(currentTrack.id, false);
      }

      if (user !== state.user) schedulePersist(user);

      if (prevLibrary) {
        const prevIds = new Set(prevLibrary.tracks.map((t) => t.id));
        const newIds = new Set(library.tracks.map((t) => t.id));
        let added = 0;
        let removed = 0;
        for (const track of library.tracks) if (!prevIds.has(track.id)) added++;
        for (const track of prevLibrary.tracks) if (!newIds.has(track.id)) removed++;
        if (added > 0 || removed > 0) {
          const parts: string[] = [];
          if (added > 0) {
            parts.push(`+${added} ${pluralize(added, ['трек', 'трека', 'треков'])}`);
          }
          if (removed > 0) {
            parts.push(`−${removed} ${pluralize(removed, ['трек', 'трека', 'треков'])}`);
          }
          useUiStore.getState().notify(`Библиотека обновлена: ${parts.join(', ')}`, 'info');
        }
      }
    },

    _onScanProgress(progress) {
      if (progress.phase === 'discovering') {
        set((state) => ({
          scan: { ...state.scan, active: true, phase: 'discovering', current: 0, total: 0, error: null }
        }));
      } else if (progress.phase === 'reading') {
        set((state) => ({
          scan: {
            ...state.scan,
            active: true,
            phase: 'reading',
            current: progress.current,
            total: progress.total,
            error: null
          }
        }));
      } else if (progress.phase === 'done') {
        set(() => ({
          scan: {
            active: false,
            phase: 'done',
            current: progress.current,
            total: progress.total,
            error: null,
            lastResult: {
              added: progress.added ?? 0,
              updated: progress.updated ?? 0,
              removed: progress.removed ?? 0
            }
          }
        }));
        if (progress.incomplete && progress.warning) {
          useUiStore.getState().notify(progress.warning, 'error');
        }
      } else if (progress.phase === 'error') {
        set((state) => ({
          scan: {
            ...state.scan,
            active: false,
            phase: 'error',
            error: progress.message ?? 'Не удалось обновить библиотеку'
          }
        }));
      }
    },

    _onTrackEnded() {
      const state = get();
      const res = nextTrack(state.user.queue, { ended: true });
      if (res.restart) {
        const currentId = currentTrackId(state.user.queue);
        audioEngine.seek(0);
        set({ currentTime: 0, isPlaying: true });
        audioEngine.play();
        if (currentId) notePlayed(currentId, true);
        return;
      }
      if (res.trackChanged) {
        const user = { ...state.user, queue: res.state };
        set({ user });
        startCurrent(true);
        return;
      }
      if (res.ended) {
        countedTrackId = null;
        audioEngine.pause();
        audioEngine.seek(0);
        set({ isPlaying: false, currentTime: 0 });
      }
    },

    _onAudioError(message) {
      set({ isPlaying: false, playbackError: message });
      useUiStore.getState().notify(message, 'error');
    },

    _onAudioPlay() {
      set({ isPlaying: true, playbackError: null });
    },

    _onAudioPause() {
      set({ isPlaying: false });
    },

    _onAudioTime(time) {
      set({ currentTime: time });
    },

    _onAudioDuration(duration) {
      if (Number.isFinite(duration) && duration > 0) set({ duration });
    }
  };
});
