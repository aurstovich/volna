import { useEffect, useRef } from 'react';
import { App as CapacitorApp } from '@capacitor/app';
import { flushMobilePersist, useMobileStore } from './store';
import { MiniPlayer, MobileHeader, TabBar } from './components';
import { HomeScreen, LibraryScreen, LikedScreen, SearchScreen } from './screens';
import {
  ActionSheet,
  ErrorScreen,
  NowPlaying,
  PermissionScreen,
  SplashScreen,
  ToastView
} from './overlays';
import {
  AddToPlaylistSheet,
  ConfirmDeleteSheet,
  PlaylistEditorSheet,
  PlaylistsScreen,
  TrackPickerSheet
} from './playlists';
import { FoldersSheet } from './folders';
import { StatsScreen } from './stats';

export function App() {
  const permission = useMobileStore((s) => s.permission);
  const ready = useMobileStore((s) => s.ready);
  const scanError = useMobileStore((s) => s.scanError);
  const tab = useMobileStore((s) => s.tab);
  const nowPlayingOpen = useMobileStore((s) => s.nowPlayingOpen);
  const actionTrackId = useMobileStore((s) => s.actionTrackId);
  const init = useMobileStore((s) => s.init);
  const contentRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    void init();

    let cancelled = false;
    const handles: Array<{ remove: () => Promise<void> }> = [];

    const attach = async () => {
      try {
        const stateHandle = await CapacitorApp.addListener('appStateChange', ({ isActive }) => {
          const store = useMobileStore.getState();
          if (isActive) void store.handleAppResume();
          else flushMobilePersist();
        });
        if (cancelled) void stateHandle.remove();
        else handles.push(stateHandle);
      } catch {
        // plugin unavailable (e.g. plain browser)
      }
      try {
        const backHandle = await CapacitorApp.addListener('backButton', () => {
          const store = useMobileStore.getState();
          if (store.nowPlayingOpen) {
            store.setNowPlayingOpen(false);
            return;
          }
          if (store.actionTrackId) {
            store.setActionTrack(null);
            return;
          }
          if (store.foldersSheetOpen) {
            store.closeFoldersSheet();
            return;
          }
          if (store.trackPickerPlaylistId) {
            store.closeTrackPicker();
            return;
          }
          if (store.addToPlaylistTrackId) {
            store.closeAddToPlaylist();
            return;
          }
          if (store.playlistEditor) {
            store.closePlaylistEditor();
            return;
          }
          if (store.confirmDeletePlaylistId) {
            store.setConfirmDeletePlaylistId(null);
            return;
          }
          if (store.tab === 'playlists' && store.selectedPlaylistId) {
            store.closePlaylist();
            return;
          }
          if (store.tab !== 'home') {
            store.setTab('home');
            return;
          }
          void CapacitorApp.exitApp();
        });
        if (cancelled) void backHandle.remove();
        else handles.push(backHandle);
      } catch {
        // plugin unavailable
      }
    };
    void attach();

    const interval = window.setInterval(() => {
      const store = useMobileStore.getState();
      if (store.ready && store.isPlaying) void store._pollPosition();
    }, 500);

    return () => {
      cancelled = true;
      window.clearInterval(interval);
      handles.forEach((handle) => void handle.remove());
      flushMobilePersist();
    };
  }, [init]);

  useEffect(() => {
    contentRef.current?.scrollTo({ top: 0 });
  }, [tab]);

  if (permission === 'denied') {
    return (
      <div className="m-app">
        <PermissionScreen />
      </div>
    );
  }

  if (!ready) {
    return scanError ? <ErrorScreen /> : <SplashScreen />;
  }

  return (
    <div className="m-app">
      <MobileHeader />
      <main className="m-scroll" ref={contentRef} id="m-scroll">
        {tab === 'home' && <HomeScreen />}
        {tab === 'library' && <LibraryScreen />}
        {tab === 'search' && <SearchScreen />}
        {tab === 'playlists' && <PlaylistsScreen />}
        {tab === 'liked' && <LikedScreen />}
        {tab === 'stats' && <StatsScreen />}
      </main>
      <div className="m-bottom">
        <MiniPlayer />
        <TabBar />
      </div>
      {nowPlayingOpen && <NowPlaying />}
      {actionTrackId && <ActionSheet />}
      <AddToPlaylistSheet />
      <TrackPickerSheet />
      <PlaylistEditorSheet />
      <ConfirmDeleteSheet />
      <FoldersSheet />
      <ToastView />
    </div>
  );
}
