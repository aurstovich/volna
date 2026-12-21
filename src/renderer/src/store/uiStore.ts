import { create } from 'zustand';

export type ToastKind = 'info' | 'success' | 'error';

export interface Toast {
  id: number;
  message: string;
  kind: ToastKind;
}

export interface ContextMenuState {
  trackId: string;
  x: number;
  y: number;
  playlistId?: string;
  contextIds?: string[];
}

export interface CreatePlaylistOptions {
  pendingTrackIds?: string[];
  openAfter?: boolean;
  afterCreate?: (playlistId: string) => void;
}

interface UiState {
  queueOpen: boolean;
  nowPlayingOpen: boolean;
  settingsOpen: boolean;
  contextMenu: ContextMenuState | null;
  createPlaylistRequest: CreatePlaylistOptions | null;
  addToPlaylistTrackId: string | null;
  trackPickerPlaylistId: string | null;
  toasts: Toast[];

  setQueueOpen: (open: boolean) => void;
  toggleQueue: () => void;
  setNowPlayingOpen: (open: boolean) => void;
  toggleNowPlaying: () => void;
  setSettingsOpen: (open: boolean) => void;
  openTrackMenu: (
    trackId: string,
    x: number,
    y: number,
    options?: { playlistId?: string; contextIds?: string[] }
  ) => void;
  closeTrackMenu: () => void;
  openCreatePlaylist: (options?: CreatePlaylistOptions) => void;
  closeCreatePlaylist: () => void;
  openAddToPlaylist: (trackId: string) => void;
  closeAddToPlaylist: () => void;
  openTrackPicker: (playlistId: string) => void;
  closeTrackPicker: () => void;
  notify: (message: string, kind?: ToastKind) => void;
  dismissToast: (id: number) => void;
}

let toastSeq = 0;
const toastTimers = new Map<number, ReturnType<typeof setTimeout>>();

export const useUiStore = create<UiState>((set, get) => ({
  queueOpen: false,
  nowPlayingOpen: false,
  settingsOpen: false,
  contextMenu: null,
  createPlaylistRequest: null,
  addToPlaylistTrackId: null,
  trackPickerPlaylistId: null,
  toasts: [],

  setQueueOpen: (open) => set({ queueOpen: open }),
  toggleQueue: () => set((s) => ({ queueOpen: !s.queueOpen })),
  setNowPlayingOpen: (open) => set(open ? { nowPlayingOpen: true, queueOpen: false } : { nowPlayingOpen: false }),
  toggleNowPlaying: () => {
    const next = !get().nowPlayingOpen;
    set(next ? { nowPlayingOpen: true, queueOpen: false } : { nowPlayingOpen: false });
  },
  setSettingsOpen: (open) => set({ settingsOpen: open }),

  openTrackMenu: (trackId, x, y, options = {}) =>
    set({
      contextMenu: {
        trackId,
        x,
        y,
        playlistId: options.playlistId,
        contextIds: options.contextIds
      }
    }),
  closeTrackMenu: () => set({ contextMenu: null }),

  openCreatePlaylist: (options = {}) => set({ createPlaylistRequest: options }),
  closeCreatePlaylist: () => set({ createPlaylistRequest: null }),

  openAddToPlaylist: (trackId) => set({ addToPlaylistTrackId: trackId, contextMenu: null }),
  closeAddToPlaylist: () => set({ addToPlaylistTrackId: null }),

  openTrackPicker: (playlistId) => set({ trackPickerPlaylistId: playlistId }),
  closeTrackPicker: () => set({ trackPickerPlaylistId: null }),

  notify: (message, kind = 'info') => {
    const id = ++toastSeq;
    set((state) => ({ toasts: [...state.toasts.slice(-3), { id, message, kind }] }));
    const timer = setTimeout(() => {
      toastTimers.delete(id);
      get().dismissToast(id);
    }, 3200);
    toastTimers.set(id, timer);
  },
  dismissToast: (id) => {
    const timer = toastTimers.get(id);
    if (timer) {
      clearTimeout(timer);
      toastTimers.delete(id);
    }
    set((state) => ({ toasts: state.toasts.filter((toast) => toast.id !== id) }));
  }
}));
