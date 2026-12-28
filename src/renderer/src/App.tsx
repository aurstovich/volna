import { useEffect } from 'react';
import { Link, Route, Routes, useLocation } from 'react-router-dom';
import { currentTrackId } from '@shared/queue';
import { useAppStore } from './store';
import { useUiStore } from './store/uiStore';
import { Sidebar } from './components/Sidebar';
import { TopBar } from './components/TopBar';
import { PlayerBar } from './components/PlayerBar';
import { QueuePanel } from './components/QueuePanel';
import { NowPlaying } from './components/NowPlaying';
import { TrackContextMenu } from './components/TrackContextMenu';
import { Modals } from './components/Modals';
import { Toasts } from './components/Toasts';
import { EmptyState } from './components/EmptyState';
import { BrandMark, Icon } from './components/icons';
import { HomePage } from './pages/HomePage';
import { SearchPage } from './pages/SearchPage';
import { LibraryPage } from './pages/LibraryPage';
import { LikedPage } from './pages/LikedPage';
import { AlbumPage } from './pages/AlbumPage';
import { ArtistPage } from './pages/ArtistPage';
import { PlaylistPage } from './pages/PlaylistPage';
import { StatsPage } from './pages/StatsPage';

function StartupScreen() {
  const ready = useAppStore((s) => s.ready);
  const initError = useAppStore((s) => s.initError);
  const scan = useAppStore((s) => s.scan);
  const rescan = useAppStore((s) => s.rescan);
  const addFolder = useAppStore((s) => s.addFolder);
  const notify = useUiStore((s) => s.notify);

  const handlePickFolder = async () => {
    const folder = await window.volna.pickFolder();
    if (!folder) return;
    const ok = await addFolder(folder);
    if (ok) notify('Папка добавлена — собираем библиотеку…', 'success');
  };

  let hint = 'Загружаем плеер…';
  let percent = 10;

  if (ready && initError) {
    hint = '';
  } else if (ready) {
    if (scan.phase === 'reading') {
      percent = scan.total > 0 ? Math.max(6, Math.min(100, (scan.current / scan.total) * 100)) : 30;
      hint = scan.total > 0 ? `Собираем библиотеку · ${scan.current} из ${scan.total}` : 'Читаем музыкальные файлы…';
    } else if (scan.phase === 'discovering') {
      percent = 10;
      hint = 'Ищем музыкальные файлы…';
    } else if (scan.phase === 'error') {
      percent = 100;
      hint = '';
    } else if (scan.phase === 'done') {
      percent = 100;
      hint = 'Почти готово…';
    }
  }

  return (
    <div className="startup" data-testid="startup-screen">
      <div className="startup-brand">
        <BrandMark size={66} className="brand-mark" />
        <div className="startup-name">Волна</div>
      </div>
      <div className="startup-tagline">
        {ready && initError
          ? 'Не получилось запустить плеер.'
          : 'Локальный плеер для вашей музыки. Собираем треки, исполнителей и альбомы — без сети, аккаунтов и лишних слов.'}
      </div>

      {ready && initError ? (
        <>
          <div className="startup-error">{initError}</div>
          <div className="startup-actions">
            <button type="button" className="btn btn-primary" onClick={() => window.location.reload()}>
              <Icon name="refresh" size={17} />
              Перезапустить
            </button>
          </div>
        </>
      ) : ready && scan.phase === 'error' ? (
        <>
          <div className="startup-error">
            {scan.error ?? 'Не удалось собрать библиотеку. Проверьте, что папка с музыкой доступна.'}
          </div>
          <div className="startup-actions">
            <button type="button" className="btn btn-primary" onClick={() => void rescan(false)}>
              <Icon name="refresh" size={17} />
              Повторить
            </button>
            <button type="button" className="btn btn-ghost" onClick={() => void handlePickFolder()}>
              <Icon name="folder-plus" size={17} />
              Выбрать папку с музыкой
            </button>
          </div>
        </>
      ) : (
        <>
          <div className="startup-progress" aria-hidden="true">
            <div className="startup-progress-bar" style={{ width: `${percent}%` }} />
          </div>
          <div className="startup-hint" role="status" aria-live="polite">
            {hint}
          </div>
        </>
      )}
    </div>
  );
}

function useGlobalShortcuts(): void {
  useEffect(() => {
    const handler = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      const isTyping = Boolean(
        target &&
          (target.tagName === 'INPUT' ||
            target.tagName === 'TEXTAREA' ||
            target.tagName === 'SELECT' ||
            target.isContentEditable)
      );
      const ui = useUiStore.getState();
      const app = useAppStore.getState();
      const mod = event.ctrlKey || event.metaKey;

      const modalOpen =
        Boolean(ui.createPlaylistRequest) ||
        Boolean(ui.addToPlaylistTrackId) ||
        Boolean(ui.trackPickerPlaylistId) ||
        ui.settingsOpen ||
        Boolean(ui.contextMenu) ||
        Boolean(document.querySelector('.modal-backdrop'));

      if (event.key === 'Escape') {
        if (ui.contextMenu) {
          ui.closeTrackMenu();
          return;
        }
        if (ui.createPlaylistRequest) {
          ui.closeCreatePlaylist();
          return;
        }
        if (ui.addToPlaylistTrackId) {
          ui.closeAddToPlaylist();
          return;
        }
        if (ui.trackPickerPlaylistId) {
          ui.closeTrackPicker();
          return;
        }
        if (ui.settingsOpen) {
          ui.setSettingsOpen(false);
          return;
        }
        if (document.querySelector('.modal-backdrop')) return;
        if (ui.nowPlayingOpen) {
          ui.setNowPlayingOpen(false);
          return;
        }
        if (ui.queueOpen) {
          ui.setQueueOpen(false);
          return;
        }
        if (isTyping && target) target.blur();
        return;
      }

      if (modalOpen) return;

      if (mod && !event.altKey && event.code === 'KeyK') {
        event.preventDefault();
        const input = document.getElementById('global-search') as HTMLInputElement | null;
        if (input) {
          input.focus();
          input.select();
        }
        return;
      }

      if (isTyping) return;

      if (mod && !event.altKey) {
        if (event.code === 'ArrowRight') {
          event.preventDefault();
          app.next();
        } else if (event.code === 'ArrowLeft') {
          event.preventDefault();
          app.prev();
        }
        return;
      }
      if (event.altKey) return;

      switch (event.code) {
        case 'Space':
          event.preventDefault();
          app.togglePlay();
          break;
        case 'ArrowRight':
          event.preventDefault();
          app.seek(app.currentTime + 5);
          break;
        case 'ArrowLeft':
          event.preventDefault();
          app.seek(app.currentTime - 5);
          break;
        case 'KeyM':
          app.toggleMute();
          break;
        case 'KeyL': {
          const id = currentTrackId(app.user.queue);
          if (id && app.tracksById[id]) app.toggleLike(id);
          break;
        }
        default:
          break;
      }
    };

    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, []);
}

function useMediaSession(): void {
  useEffect(() => {
    if (!('mediaSession' in navigator)) return;
    const ms = navigator.mediaSession;
    try {
      ms.setActionHandler('play', () => useAppStore.getState().togglePlay());
      ms.setActionHandler('pause', () => useAppStore.getState().togglePlay());
      ms.setActionHandler('previoustrack', () => useAppStore.getState().prev());
      ms.setActionHandler('nexttrack', () => useAppStore.getState().next());
      ms.setActionHandler('seekto', (details) => {
        if (typeof details.seekTime === 'number') useAppStore.getState().seek(details.seekTime);
      });
    } catch {
      // Some actions are not supported by the platform — media keys still work in-app.
    }
  }, []);

  const currentTrack = useAppStore((s) => {
    const id = currentTrackId(s.user.queue);
    return id ? (s.tracksById[id] ?? null) : null;
  });
  const isPlaying = useAppStore((s) => s.isPlaying);

  useEffect(() => {
    if (!('mediaSession' in navigator)) return;
    try {
      if (currentTrack) {
        navigator.mediaSession.metadata = new MediaMetadata({
          title: currentTrack.title,
          artist: currentTrack.artist,
          album: currentTrack.album
        });
        navigator.mediaSession.playbackState = isPlaying ? 'playing' : 'paused';
      } else {
        navigator.mediaSession.metadata = null;
        navigator.mediaSession.playbackState = 'none';
      }
    } catch {
      // ignore
    }
  }, [currentTrack, isPlaying]);
}

function NotFoundPage() {
  return (
    <div className="page">
      <EmptyState
        icon="search"
        title="Страница не найдена"
        text="Такого раздела в плеере нет. Возможно, ссылка устарела."
        actions={
          <Link to="/" className="btn btn-primary">
            На главную
          </Link>
        }
      />
    </div>
  );
}

function MainApp() {
  const location = useLocation();
  useGlobalShortcuts();
  useMediaSession();

  useEffect(() => {
    const content = document.getElementById('content-scroll');
    if (content) content.scrollTop = 0;
  }, [location.pathname]);

  return (
    <div className="app-root">
      <div className="titlebar-drag" aria-hidden="true" />
      <div className="app-body">
        <Sidebar />
        <div className="app-main">
          <TopBar />
          <main className="content-scroll" id="content-scroll">
            <Routes>
              <Route path="/" element={<HomePage />} />
              <Route path="/search" element={<SearchPage />} />
              <Route path="/library" element={<LibraryPage />} />
              <Route path="/liked" element={<LikedPage />} />
              <Route path="/stats" element={<StatsPage />} />
              <Route path="/album/:albumId" element={<AlbumPage />} />
              <Route path="/artist/:artistId" element={<ArtistPage />} />
              <Route path="/playlist/:playlistId" element={<PlaylistPage />} />
              <Route path="*" element={<NotFoundPage />} />
            </Routes>
          </main>
        </div>
      </div>
      <PlayerBar />
      <QueuePanel />
      <NowPlaying />
      <TrackContextMenu />
      <Modals />
      <Toasts />
    </div>
  );
}

export function App() {
  const ready = useAppStore((s) => s.ready);
  const library = useAppStore((s) => s.library);

  if (!ready || !library) {
    return (
      <div className="app-root">
        <div className="titlebar-drag" aria-hidden="true" />
        <StartupScreen />
      </div>
    );
  }

  return <MainApp />;
}
