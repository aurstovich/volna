import { useMemo } from 'react';
import { Link, NavLink, useLocation } from 'react-router-dom';
import { formatDurationLong, formatTracksCount } from '@shared/format';
import { totalDuration } from '@shared/library';
import { useAppStore } from '../store';
import { useUiStore } from '../store/uiStore';
import { BrandMark, Icon } from './icons';
import { PlaylistCover } from './PlaylistCover';
import { cn } from '../lib/cn';

export function Sidebar() {
  const location = useLocation();
  const library = useAppStore((s) => s.library);
  const scan = useAppStore((s) => s.scan);
  const playlists = useAppStore((s) => s.user.playlists);
  const likesCount = useAppStore((s) => s.user.likes.length);
  const openCreatePlaylist = useUiStore((s) => s.openCreatePlaylist);
  const setSettingsOpen = useUiStore((s) => s.setSettingsOpen);

  const totalSeconds = useMemo(() => totalDuration(library?.tracks ?? []), [library]);
  const trackCount = library?.tracks.length ?? 0;

  let statusText: string;
  if (scan.active) {
    if (scan.phase === 'reading' && scan.total > 0) {
      statusText = `Обновляем библиотеку · ${scan.current} из ${scan.total}`;
    } else if (scan.phase === 'error') {
      statusText = 'Не удалось обновить библиотеку';
    } else {
      statusText = 'Проверяем музыкальные папки…';
    }
  } else if (scan.phase === 'error' && trackCount === 0) {
    statusText = 'Библиотека недоступна';
  } else if (trackCount === 0) {
    statusText = 'Библиотека пока пуста';
  } else {
    statusText = `${formatTracksCount(trackCount)} · ${formatDurationLong(totalSeconds)}`;
  }

  return (
    <aside className="sidebar">
      <div className="sidebar-brand">
        <BrandMark size={38} className="brand-mark" />
        <div>
          <div className="brand-name">Волна</div>
          <div className="brand-tag">твоя музыка рядом</div>
        </div>
      </div>

      <div className="sidebar-scroll">
        <nav aria-label="Основная навигация">
          <NavLink to="/" end className={({ isActive }) => cn('nav-item', isActive && 'active')}>
            <span className="nav-icon">
              <Icon name="home" size={20} />
            </span>
            Главная
          </NavLink>
          <NavLink to="/search" className={({ isActive }) => cn('nav-item', isActive && 'active')}>
            <span className="nav-icon">
              <Icon name="search" size={20} />
            </span>
            Поиск
          </NavLink>
          <NavLink to="/library" className={({ isActive }) => cn('nav-item', isActive && 'active')}>
            <span className="nav-icon">
              <Icon name="library" size={20} />
            </span>
            Моя музыка
          </NavLink>
          <NavLink to="/liked" className={({ isActive }) => cn('nav-item', isActive && 'active')}>
            <span className="nav-icon">
              <Icon name="heart" size={20} />
            </span>
            Любимые треки
            {likesCount > 0 && <span className="nav-count">{likesCount}</span>}
          </NavLink>
          <NavLink
            to="/stats"
            className={({ isActive }) => cn('nav-item', isActive && 'active')}
            data-testid="nav-stats"
          >
            <span className="nav-icon">
              <Icon name="stats" size={20} />
            </span>
            Статистика
          </NavLink>
        </nav>

        <div className="nav-section-label">
          <span>Плейлисты</span>
          <button
            type="button"
            className="nav-add-btn"
            onClick={() => openCreatePlaylist({ openAfter: true })}
            aria-label="Создать плейлист"
            title="Создать плейлист"
          >
            <Icon name="plus" size={16} />
          </button>
        </div>

        {playlists.length === 0 ? (
          <div className="playlist-nav-empty">
            Создайте первый плейлист — например, для дороги или любимых вечеров.
          </div>
        ) : (
          <div>
            {playlists.map((playlist) => {
              const isActive = location.pathname === `/playlist/${playlist.id}`;
              return (
                <Link
                  key={playlist.id}
                  to={`/playlist/${playlist.id}`}
                  className={cn('playlist-nav-item', isActive && 'active')}
                  title={playlist.name}
                >
                  <PlaylistCover playlist={playlist} radius={7} className="playlist-nav-cover" />
                  <span className="playlist-nav-name">{playlist.name}</span>
                </Link>
              );
            })}
          </div>
        )}
      </div>

      <div className="sidebar-footer">
        <div className="library-status-card" title={statusText}>
          <span className={cn('status-dot', scan.active && 'scanning')} />
          <span className="library-status-text">{statusText}</span>
        </div>
        <button type="button" className="nav-item" onClick={() => setSettingsOpen(true)}>
          <span className="nav-icon">
            <Icon name="settings" size={20} />
          </span>
          Настройки
        </button>
      </div>
    </aside>
  );
}
