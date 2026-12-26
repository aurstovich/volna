import { create } from 'zustand';
import { clamp } from '@shared/format';
import {
  addToQueue as addToQueuePure,
  clearQueue as clearQueuePure,
  createEmptyQueue,
  currentTrackId,
  makeQueue,
  nextTrack,
  prevTrack,
  removeQueueAt,
  sanitizeQueue,
  setRepeat as setRepeatPure,
  toggleShuffle as toggleShufflePure
} from '@shared/queue';
import type { Album, Artist, QueueState, RepeatMode, Track } from '@shared/types';
import {
  VolnaNative,
  buildMobileLibrary,
  type MobileLibrary,
  type NativePlaybackItem,
  type NativePlaybackState,
  type NativeRepeat
} from './native';

export type MobileTab = 'home' | 'library' | 'search' | 'liked';
export type MobileSortKey = 'title' | 'artist' | 'added';
export type PermissionPhase = 'checking' | 'granted' | 'denied';

export interface MobileToast {
  id: number;
  message: string;
  kind: 'info' | 'success' | 'error';
}

export interface MobileState {
  starting: boolean;
  permission: PermissionPhase;
  ready: boolean;
  scanError: string | null;

  tracks: Track[];
  albums: Album[];
  artists: Artist[];
  tracksById: Record<string, Track>;
  albumsById: Record<string, Album>;
  artistsById: Record<string, Artist>;
  uriById: Record<string, string>;
  scannedAt: number | null;
  scanning: boolean;

  likes: string[];
  queue: QueueState;
  isPlaying: boolean;
  positionMs: number;
  durationMs: number;

  tab: MobileTab;
  sortKey: MobileSortKey;
  searchQuery: string;
  nowPlayingOpen: boolean;
  actionTrackId: string | null;
  toast: MobileToast | null;

  init: () => Promise<void>;
  requestPermission: () => Promise<void>;
  handleAppResume: () => Promise<void>;
  scanLibrary: () => Promise<void>;

  setTab: (tab: MobileTab) => void;
  setSortKey: (sortKey: MobileSortKey) => void;
  setSearchQuery: (query: string) => void;
  setNowPlayingOpen: (open: boolean) => void;
  setActionTrack: (trackId: string | null) => void;
  notify: (message: string, kind?: MobileToast['kind']) => void;
  dismissToast: (id: number) => void;

  toggleLike: (trackId: string) => void;
  playTracks: (trackIds: string[], startId?: string, options?: { shuffle?: boolean }) => void;
  playShuffle: (trackIds: string[]) => void;
  playFromQueuePos: (orderPos: number) => void;
  togglePlay: () => void;
  next: () => void;
  prev: () => void;
  seek: (positionMs: number) => void;
  toggleShuffle: () => void;
  cycleRepeat: () => void;
  addToQueue: (trackIds: string[], position: 'next' | 'end') => void;
  removeQueueEntry: (orderPos: number) => void;
  clearQueue: () => void;
  _applyNativeState: (native: NativePlaybackState) => void;
  _pollPosition: () => Promise<void>;
}

export function playOrderIds(queue: QueueState): string[] {
  return queue.order.map((itemIndex) => queue.items[itemIndex]).filter(Boolean);
}

export function sortTracksForMobile(tracks: Track[], sortKey: MobileSortKey): Track[] {
  const list = tracks.slice();
  if (sortKey === 'artist') {
    list.sort(
      (a, b) =>
        a.artist.localeCompare(b.artist, 'ru') ||
        a.album.localeCompare(b.album, 'ru') ||
        (a.trackNo ?? 9999) - (b.trackNo ?? 9999) ||
        a.title.localeCompare(b.title, 'ru')
    );
  } else if (sortKey === 'added') {
    list.sort((a, b) => b.addedAt - a.addedAt || a.title.localeCompare(b.title, 'ru'));
  } else {
    list.sort((a, b) => a.title.localeCompare(b.title, 'ru') || a.artist.localeCompare(b.artist, 'ru'));
  }
  return list;
}

function errorMessage(error: unknown): string {
  if (error instanceof Error) return error.message;
  return String(error);
}

function buildMaps(tracks: Track[], albums: Album[], artists: Artist[]) {
  const tracksById: Record<string, Track> = {};
  const albumsById: Record<string, Album> = {};
  const artistsById: Record<string, Artist> = {};
  for (const track of tracks) tracksById[track.id] = track;
  for (const album of albums) albumsById[album.id] = album;
  for (const artist of artists) artistsById[artist.id] = artist;
  return { tracksById, albumsById, artistsById };
}

function sameIds(a: string[], b: string[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}

function queueEquals(a: QueueState, b: QueueState): boolean {
  if (a === b) return true;
  return (
    a.pos === b.pos &&
    a.shuffle === b.shuffle &&
    a.repeat === b.repeat &&
    sameIds(a.items, b.items) &&
    a.order.length === b.order.length &&
    a.order.every((value, index) => value === b.order[index])
  );
}

function toNativeRepeat(repeat: RepeatMode): NativeRepeat {
  return repeat === 'all' || repeat === 'one' ? repeat : 'off';
}

interface PersistedMobileState {
  version: 1;
  likes: string[];
  queue: QueueState;
}

function parsePersisted(json: string): PersistedMobileState {
  const fallback: PersistedMobileState = { version: 1, likes: [], queue: createEmptyQueue() };
  if (!json) return fallback;
  try {
    const raw = JSON.parse(json) as Record<string, unknown>;
    const likes = Array.isArray(raw.likes)
      ? Array.from(new Set(raw.likes.filter((id): id is string => typeof id === 'string')))
      : [];
    const rawQueue = raw.queue as Record<string, unknown> | undefined;
    let queue = createEmptyQueue();
    if (rawQueue && Array.isArray(rawQueue.items) && Array.isArray(rawQueue.order)) {
      const items = rawQueue.items.filter((id): id is string => typeof id === 'string');
      const order = rawQueue.order.filter(
        (value): value is number => Number.isInteger(value) && value >= 0 && value < items.length
      );
      let pos = typeof rawQueue.pos === 'number' && Number.isInteger(rawQueue.pos) ? rawQueue.pos : -1;
      if (order.length === 0) pos = -1;
      else pos = clamp(pos, 0, order.length - 1);
      const repeat = rawQueue.repeat === 'all' || rawQueue.repeat === 'one' ? rawQueue.repeat : 'off';
      queue = { items, order, pos, shuffle: Boolean(rawQueue.shuffle), repeat };
    }
    return { version: 1, likes, queue };
  } catch {
    return fallback;
  }
}

let saveTimer: number | null = null;
let seekTimer: number | null = null;
let pollSuppressedUntil = 0;
let toastTimer: number | null = null;
let toastSeq = 0;
let persistedLoaded = false;
let listenerAttached = false;

function persistNow(likes: string[], queue: QueueState): void {
  const payload: PersistedMobileState = { version: 1, likes, queue };
  void VolnaNative.saveState({ json: JSON.stringify(payload) }).catch(() => undefined);
}

export function flushMobilePersist(): void {
  if (saveTimer !== null) {
    window.clearTimeout(saveTimer);
    saveTimer = null;
  }
  const state = useMobileStore.getState();
  persistNow(state.likes, state.queue);
}

function schedulePersist(likes: string[], queue: QueueState): void {
  if (saveTimer !== null) window.clearTimeout(saveTimer);
  saveTimer = window.setTimeout(() => {
    saveTimer = null;
    persistNow(likes, queue);
  }, 150);
}

export const useMobileStore = create<MobileState>((set, get) => {
  const notify = (message: string, kind: MobileToast['kind'] = 'info') => {
    const id = ++toastSeq;
    set({ toast: { id, message, kind } });
    if (toastTimer !== null) window.clearTimeout(toastTimer);
    toastTimer = window.setTimeout(() => {
      if (get().toast?.id === id) set({ toast: null });
    }, 2600);
  };

  const nativeItemsForQueue = (queue: QueueState): NativePlaybackItem[] => {
    const state = get();
    const items: NativePlaybackItem[] = [];
    for (const id of playOrderIds(queue)) {
      const track = state.tracksById[id];
      const uri = state.uriById[id];
      if (!track || !uri) continue;
      items.push({
        id: track.id,
        uri,
        title: track.title,
        artist: track.artist,
        album: track.album,
        durationMs: Math.round(track.duration * 1000)
      });
    }
    return items;
  };

  const applyState = (native: NativePlaybackState): void => {
    const state = get();
    const order = playOrderIds(state.queue);
    if (!sameIds(native.ids, order)) return;

    const currentId = currentTrackId(state.queue);
    const track = currentId ? state.tracksById[currentId] : null;
    let queue = state.queue;
    const index = native.index >= 0 && native.index < order.length ? native.index : queue.pos;
    if (index !== queue.pos) queue = { ...queue, pos: index };

    const durationMs = native.durationMs > 0 ? native.durationMs : track ? Math.round(track.duration * 1000) : 0;
    const positionMs = clamp(native.positionMs, 0, durationMs > 0 ? durationMs : native.positionMs);
    // While a fresh seek is in flight, late responses for the same track may
    // still carry the old position — don't let them jump the progress bar back.
    const holdOptimisticPosition = queue.pos === state.queue.pos && Date.now() < pollSuppressedUntil;
    set({
      queue,
      isPlaying: native.isPlaying,
      durationMs,
      ...(holdOptimisticPosition ? {} : { positionMs })
    });
    if (queue !== state.queue) schedulePersist(get().likes, get().queue);
  };

  const syncQueue = async (queue: QueueState, autoplay: boolean, positionMs = 0): Promise<void> => {
    const items = nativeItemsForQueue(queue);
    if (items.length === 0) {
      set({ isPlaying: false, positionMs: 0, durationMs: 0 });
      try {
        await VolnaNative.clearQueue();
      } catch {
        // ignore
      }
      return;
    }
    // If some queue entries had no playable URI, rebuild a matching play order.
    const order = playOrderIds(queue);
    let effectiveQueue = queue;
    let effectiveItems = items;
    if (items.length !== order.length) {
      effectiveItems = items;
      effectiveQueue = {
        ...queue,
        items: items.map((item) => item.id),
        order: items.map((_, index) => index),
        pos: clamp(queue.pos, 0, items.length - 1)
      };
      set({ queue: effectiveQueue });
      schedulePersist(get().likes, effectiveQueue);
    }
    const index = clamp(effectiveQueue.pos, 0, effectiveItems.length - 1);
    try {
      const res = await VolnaNative.setQueue({
        items: effectiveItems,
        index,
        repeat: toNativeRepeat(effectiveQueue.repeat),
        autoplay,
        positionMs: Math.max(0, Math.round(positionMs))
      });
      if (sameIds(res.ids, effectiveItems.map((item) => item.id))) applyState(res);
    } catch (error) {
      console.error('[volna-mobile] setQueue failed', error);
      set({ isPlaying: false });
      notify('Не удалось запустить воспроизведение', 'error');
    }
  };

  const commitQueue = (queue: QueueState): void => {
    set({ queue });
    schedulePersist(get().likes, queue);
  };

  const playOrderFrom = (queue: QueueState, autoplay: boolean, positionMs: number): void => {
    const currentId = currentTrackId(queue);
    const track = currentId ? get().tracksById[currentId] : null;
    set({
      isPlaying: autoplay,
      positionMs: autoplay ? 0 : positionMs,
      durationMs: track ? Math.round(track.duration * 1000) : 0
    });
    void syncQueue(queue, autoplay, positionMs);
  };

  const registerNativeListener = (): void => {
    if (listenerAttached) return;
    listenerAttached = true;
    void VolnaNative.addListener('playbackState', (native) => {
      const state = get();
      if (!state.ready) return;
      applyState(native);
    });
  };

  const loadLibrary = async (): Promise<MobileLibrary> => {
    const result = await VolnaNative.scanLibrary();
    return buildMobileLibrary(result.tracks ?? []);
  };

  const bootstrapAfterPermission = async (): Promise<void> => {
    set({ permission: 'granted' });
    registerNativeListener();

    if (!persistedLoaded) {
      persistedLoaded = true;
      try {
        const stored = await VolnaNative.loadState();
        const parsed = parsePersisted(stored.json ?? '');
        set({ likes: parsed.likes, queue: parsed.queue });
      } catch {
        // start with an empty profile
      }
    }

    const lib = await loadLibrary();
    const maps = buildMaps(lib.tracks, lib.albums, lib.artists);
    const validIds = new Set(lib.tracks.filter((track) => Boolean(lib.uriById[track.id])).map((track) => track.id));
    const likes = get().likes.filter((id) => validIds.has(id));
    const queue = sanitizeQueue(get().queue, validIds);

    set({
      tracks: lib.tracks,
      albums: lib.albums,
      artists: lib.artists,
      ...maps,
      uriById: lib.uriById,
      scannedAt: lib.scannedAt,
      likes,
      queue
    });
    schedulePersist(likes, queue);

    let native: NativePlaybackState | null = null;
    try {
      native = await VolnaNative.getPlaybackState();
    } catch {
      native = null;
    }

    const order = playOrderIds(queue);
    if (native && native.ids.length > 0 && native.ids.every((id) => validIds.has(id))) {
      const repeat: RepeatMode = native.repeat === 'all' || native.repeat === 'one' ? native.repeat : 'off';
      let nextQueue: QueueState;
      if (sameIds(native.ids, order)) {
        nextQueue = { ...queue, pos: clamp(native.index, 0, Math.max(0, order.length - 1)), repeat };
      } else {
        nextQueue = {
          items: native.ids.slice(),
          order: native.ids.map((_, index) => index),
          pos: clamp(native.index, 0, native.ids.length - 1),
          shuffle: false,
          repeat
        };
      }
      const currentId = currentTrackId(nextQueue);
      const track = currentId ? get().tracksById[currentId] : null;
      const durationMs = native.durationMs > 0 ? native.durationMs : track ? Math.round(track.duration * 1000) : 0;
      set({
        queue: nextQueue,
        isPlaying: native.isPlaying,
        positionMs: clamp(native.positionMs, 0, durationMs > 0 ? durationMs : native.positionMs),
        durationMs
      });
      schedulePersist(get().likes, nextQueue);
    } else if (queue.pos >= 0 && currentTrackId(queue)) {
      const currentId = currentTrackId(queue)!;
      const track = get().tracksById[currentId];
      set({ isPlaying: false, positionMs: 0, durationMs: track ? Math.round(track.duration * 1000) : 0 });
      await syncQueue(queue, false, 0);
    } else {
      set({ isPlaying: false, positionMs: 0, durationMs: 0 });
    }

    set({ ready: true, starting: false, scanError: null });
  };

  return {
    starting: false,
    permission: 'checking',
    ready: false,
    scanError: null,

    tracks: [],
    albums: [],
    artists: [],
    tracksById: {},
    albumsById: {},
    artistsById: {},
    uriById: {},
    scannedAt: null,
    scanning: false,

    likes: [],
    queue: createEmptyQueue(),
    isPlaying: false,
    positionMs: 0,
    durationMs: 0,

    tab: 'home',
    sortKey: 'title',
    searchQuery: '',
    nowPlayingOpen: false,
    actionTrackId: null,
    toast: null,

    async init() {
      await get().requestPermission();
    },

    async requestPermission() {
      if (get().ready || get().starting) return;
      set({ starting: true, scanError: null });
      try {
        let granted = (await VolnaNative.hasAudioPermission()).granted;
        if (!granted) {
          granted = (await VolnaNative.requestAudioPermission()).granted;
        }
        if (!granted) {
          set({ starting: false, permission: 'denied' });
          return;
        }
        set({ permission: 'granted' });
        void VolnaNative.requestNotificationPermission().catch(() => undefined);
        await bootstrapAfterPermission();
      } catch (error) {
        console.error('[volna-mobile] bootstrap failed', error);
        set({ starting: false, scanError: errorMessage(error) });
      }
    },

    async handleAppResume() {
      const state = get();
      if (!state.ready) {
        if (state.starting) return;
        try {
          const check = await VolnaNative.hasAudioPermission();
          if (check.granted) {
            set({ starting: true, permission: 'granted', scanError: null });
            void VolnaNative.requestNotificationPermission().catch(() => undefined);
            await bootstrapAfterPermission();
          }
        } catch {
          // ignore
        }
        return;
      }
      void get()._pollPosition();
    },

    async scanLibrary() {
      const state = get();
      if (state.scanning || !state.ready || state.permission !== 'granted') return;
      set({ scanning: true, scanError: null });
      try {
        const lib = await loadLibrary();
        const prev = get();
        const maps = buildMaps(lib.tracks, lib.albums, lib.artists);
        const validIds = new Set(
          lib.tracks.filter((track) => Boolean(lib.uriById[track.id])).map((track) => track.id)
        );
        const likes = prev.likes.filter((id) => validIds.has(id));
        const queue = sanitizeQueue(prev.queue, validIds);
        const queueChanged = !queueEquals(prev.queue, queue);
        const prevCurrent = currentTrackId(prev.queue);
        const nextCurrent = currentTrackId(queue);
        const currentChanged = prevCurrent !== nextCurrent;

        set({
          tracks: lib.tracks,
          albums: lib.albums,
          artists: lib.artists,
          ...maps,
          uriById: lib.uriById,
          scannedAt: lib.scannedAt,
          likes,
          queue,
          scanning: false
        });
        schedulePersist(likes, queue);

        if (queueChanged) {
          if (!nextCurrent) {
            set({ isPlaying: false, positionMs: 0, durationMs: 0 });
            await VolnaNative.clearQueue().catch(() => undefined);
          } else {
            const track = maps.tracksById[nextCurrent];
            set({
              positionMs: 0,
              durationMs: track ? Math.round(track.duration * 1000) : 0
            });
            await syncQueue(queue, prev.isPlaying, currentChanged ? 0 : prev.positionMs);
          }
        }

        const count = lib.tracks.length;
        const forms: [string, string, string] = ['трек', 'трека', 'треков'];
        const mod10 = count % 10;
        const mod100 = count % 100;
        const word =
          mod100 > 10 && mod100 < 20 ? forms[2] : mod10 === 1 ? forms[0] : mod10 > 1 && mod10 < 5 ? forms[1] : forms[2];
        notify(`Библиотека обновлена: ${count} ${word}`, 'success');
      } catch (error) {
        console.error('[volna-mobile] scanLibrary failed', error);
        set({ scanning: false });
        notify('Не удалось обновить библиотеку', 'error');
      }
    },

    setTab(tab) {
      set({ tab, actionTrackId: null });
    },
    setSortKey(sortKey) {
      set({ sortKey });
    },
    setSearchQuery(searchQuery) {
      set({ searchQuery });
    },
    setNowPlayingOpen(nowPlayingOpen) {
      set({ nowPlayingOpen });
    },
    setActionTrack(actionTrackId) {
      set({ actionTrackId });
    },
    notify,
    dismissToast(id) {
      if (get().toast?.id === id) set({ toast: null });
    },

    toggleLike(trackId) {
      const state = get();
      if (!state.tracksById[trackId]) return;
      const liked = state.likes.includes(trackId);
      const likes = liked ? state.likes.filter((id) => id !== trackId) : [trackId, ...state.likes];
      set({ likes });
      schedulePersist(likes, state.queue);
    },

    playTracks(trackIds, startId, options = {}) {
      const state = get();
      const valid = trackIds.filter((id) => Boolean(state.tracksById[id] && state.uriById[id]));
      if (valid.length === 0) return;
      const queue = makeQueue(valid, {
        startId: startId ?? null,
        shuffle: Boolean(options.shuffle),
        repeat: state.queue.repeat
      });
      commitQueue(queue);
      playOrderFrom(queue, true, 0);
    },

    playShuffle(trackIds) {
      get().playTracks(trackIds, undefined, { shuffle: true });
    },

    playFromQueuePos(orderPos) {
      const state = get();
      const queue = state.queue;
      if (orderPos < 0 || orderPos >= queue.order.length || orderPos === queue.pos) return;
      const nextQueue = { ...queue, pos: orderPos };
      const order = playOrderIds(queue);
      commitQueue(nextQueue);
      set({ isPlaying: true, positionMs: 0 });
      void (async () => {
        try {
          const native = await VolnaNative.getPlaybackState();
          if (sameIds(native.ids, order)) {
            const res = await VolnaNative.playIndex({ index: orderPos });
            applyState(res);
            return;
          }
        } catch {
          // fall through to full queue sync
        }
        await syncQueue(nextQueue, true, 0);
      })();
    },

    togglePlay() {
      const state = get();
      const currentId = currentTrackId(state.queue);
      const track = currentId ? state.tracksById[currentId] : null;
      if (!currentId || !track) {
        const all = sortTracksForMobile(state.tracks, 'title').map((item) => item.id);
        if (all.length > 0) get().playShuffle(all);
        return;
      }
      if (state.isPlaying) {
        set({ isPlaying: false });
        void VolnaNative.pause()
          .then((res) => applyState(res))
          .catch(() => undefined);
        return;
      }
      set({ isPlaying: true });
      const order = playOrderIds(state.queue);
      void (async () => {
        try {
          const native = await VolnaNative.getPlaybackState();
          if (sameIds(native.ids, order)) {
            const res = await VolnaNative.play();
            applyState(res);
            return;
          }
        } catch {
          // fall through
        }
        await syncQueue(get().queue, true, get().positionMs);
      })();
    },

    next() {
      const state = get();
      const res = nextTrack(state.queue, { ended: false });
      if (!res.trackChanged) return;
      const nextQueue = res.state;
      const order = playOrderIds(nextQueue);
      const nextTrackItem = state.tracksById[currentTrackId(nextQueue) ?? ''];
      commitQueue(nextQueue);
      set({
        isPlaying: true,
        positionMs: 0,
        durationMs: nextTrackItem ? Math.round(nextTrackItem.duration * 1000) : 0
      });
      void (async () => {
        try {
          const native = await VolnaNative.getPlaybackState();
          if (sameIds(native.ids, order)) {
            const out = await VolnaNative.playIndex({ index: nextQueue.pos });
            applyState(out);
            return;
          }
        } catch {
          // fall through to a full queue sync
        }
        await syncQueue(nextQueue, true, 0);
      })();
    },

    prev() {
      const state = get();
      if (!currentTrackId(state.queue)) return;
      if (state.positionMs > 3000) {
        get().seek(0);
        return;
      }
      const res = prevTrack(state.queue);
      if (!res.trackChanged) {
        get().seek(0);
        return;
      }
      const nextQueue = res.state;
      const order = playOrderIds(nextQueue);
      const nextTrackItem = state.tracksById[currentTrackId(nextQueue) ?? ''];
      commitQueue(nextQueue);
      set({
        isPlaying: true,
        positionMs: 0,
        durationMs: nextTrackItem ? Math.round(nextTrackItem.duration * 1000) : 0
      });
      void (async () => {
        try {
          const native = await VolnaNative.getPlaybackState();
          if (sameIds(native.ids, order)) {
            const out = await VolnaNative.playIndex({ index: nextQueue.pos });
            applyState(out);
            return;
          }
        } catch {
          // fall through to a full queue sync
        }
        await syncQueue(nextQueue, true, 0);
      })();
    },

    seek(positionMs) {
      const state = get();
      if (!currentTrackId(state.queue)) return;
      const total = state.durationMs > 0 ? state.durationMs : Math.round((state.tracksById[currentTrackId(state.queue)!]?.duration ?? 0) * 1000);
      const target = clamp(positionMs, 0, Math.max(0, total));
      pollSuppressedUntil = Date.now() + 450;
      set({ positionMs: target });
      if (seekTimer !== null) window.clearTimeout(seekTimer);
      seekTimer = window.setTimeout(() => {
        seekTimer = null;
        void VolnaNative.seekTo({ positionMs: Math.round(target) }).catch(() => undefined);
      }, 70);
    },

    toggleShuffle() {
      const state = get();
      if (!currentTrackId(state.queue)) {
        notify('Сначала включите какой-нибудь трек', 'info');
        return;
      }
      const queue = toggleShufflePure(state.queue);
      commitQueue(queue);
      void syncQueue(queue, state.isPlaying, state.positionMs);
    },

    cycleRepeat() {
      const state = get();
      const current = state.queue.repeat;
      const repeat: RepeatMode = current === 'off' ? 'all' : current === 'all' ? 'one' : 'off';
      const queue = setRepeatPure(state.queue, repeat);
      commitQueue(queue);
      void VolnaNative.setRepeat({ repeat: toNativeRepeat(repeat) })
        .then((res) => applyState(res))
        .catch(() => undefined);
    },

    addToQueue(trackIds, position) {
      const state = get();
      const valid = trackIds.filter((id) => Boolean(state.tracksById[id] && state.uriById[id]));
      if (valid.length === 0) return;
      const wasEmpty = !currentTrackId(state.queue);
      const queue = addToQueuePure(state.queue, valid, position);
      commitQueue(queue);
      if (wasEmpty) {
        playOrderFrom(queue, true, 0);
      } else {
        void syncQueue(queue, state.isPlaying, state.positionMs);
      }
    },

    removeQueueEntry(orderPos) {
      const state = get();
      const queue = state.queue;
      if (orderPos < 0 || orderPos >= queue.order.length) return;
      const hadNext = orderPos < queue.order.length - 1;
      const res = removeQueueAt(queue, orderPos);
      if (!res.removedCurrent) {
        if (res.state === queue) return;
        commitQueue(res.state);
        void syncQueue(res.state, state.isPlaying, state.positionMs);
        return;
      }
      if (res.empty) {
        commitQueue(res.state);
        set({ isPlaying: false, positionMs: 0, durationMs: 0 });
        void VolnaNative.clearQueue().catch(() => undefined);
        return;
      }
      const autoplay = state.isPlaying && hadNext;
      commitQueue(res.state);
      set({ isPlaying: autoplay, positionMs: 0 });
      void syncQueue(res.state, autoplay, 0);
    },

    clearQueue() {
      const state = get();
      if (state.queue.order.length === 0) return;
      const queue = clearQueuePure(state.queue);
      commitQueue(queue);
      const currentId = currentTrackId(queue);
      if (!currentId) {
        set({ isPlaying: false, positionMs: 0, durationMs: 0 });
        void VolnaNative.clearQueue().catch(() => undefined);
      } else {
        void syncQueue(queue, state.isPlaying, state.positionMs);
      }
    },

    _applyNativeState(native) {
      if (!get().ready) return;
      applyState(native);
    },

    async _pollPosition() {
      if (!get().ready) return;
      if (Date.now() < pollSuppressedUntil) return;
      try {
        const pos = await VolnaNative.getPosition();
        const state = get();
        if (!state.ready) return;
        if (pos.index !== state.queue.pos || pos.index < 0) {
          // The track changed outside the UI (notification, headset, auto-advance).
          const native = await VolnaNative.getPlaybackState();
          if (!get().ready) return;
          applyState(native);
          return;
        }
        const currentId = currentTrackId(state.queue);
        const track = currentId ? state.tracksById[currentId] : null;
        const durationMs = pos.durationMs > 0 ? pos.durationMs : track ? Math.round(track.duration * 1000) : state.durationMs;
        const positionMs = clamp(pos.positionMs, 0, durationMs > 0 ? durationMs : pos.positionMs);
        set({ isPlaying: pos.isPlaying, positionMs, durationMs });
      } catch {
        // ignore transient bridge errors
      }
    }
  };
});
