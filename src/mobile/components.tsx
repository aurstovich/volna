import type { CSSProperties, PointerEvent as ReactPointerEvent } from 'react';
import { formatTracksCount } from '@shared/format';
import { currentTrackId } from '@shared/queue';
import { formatTimes } from '@shared/stats';
import type { Album, Artist, Track } from '@shared/types';
import { CoverArt } from '@renderer/components/CoverArt';
import { BrandMark, Icon } from '@renderer/components/icons';
import type { IconName } from '@renderer/components/icons';
import { albumCoverLabel } from '@renderer/lib/cover';
import { cn } from '@renderer/lib/cn';
import { useMobileStore } from './store';
import type { MobileTab } from './store';

export function MobileHeader() {
  const scanning = useMobileStore((s) => s.scanning);
  const scanLibrary = useMobileStore((s) => s.scanLibrary);
  const openFoldersSheet = useMobileStore((s) => s.openFoldersSheet);
  const librarySource = useMobileStore((s) => s.librarySource);
  const trackCount = useMobileStore((s) => s.tracks.length);

  return (
    <header className="m-header">
      <div className="m-brand">
        <BrandMark size={32} className="brand-mark" />
        <div>
          <div className="m-brand-name">Волна</div>
          <div className="m-brand-sub">
            {trackCount > 0
              ? `${formatTracksCount(trackCount)} ${librarySource === 'folders' ? 'в папках' : 'на устройстве'}`
              : 'локальный плеер'}
          </div>
        </div>
      </div>
      <div className="m-header-actions">
        <button
          type="button"
          className="m-header-btn"
          onClick={openFoldersSheet}
          aria-label="Папки с музыкой"
          title="Папки с музыкой"
          data-testid="folders-button"
        >
          <Icon name="folder" size={20} />
        </button>
        <button
          type="button"
          className="m-header-btn"
          onClick={() => void scanLibrary()}
          disabled={scanning}
          aria-label="Обновить библиотеку"
          title="Обновить библиотеку"
          data-testid="rescan-button"
        >
          {scanning ? <span className="spinner" /> : <Icon name="refresh" size={20} />}
        </button>
      </div>
    </header>
  );
}

export interface TrackRowReorder {
  dragging: boolean;
  lifted: boolean;
  onHandlePointerDown: (event: ReactPointerEvent<HTMLButtonElement>) => void;
}

interface TrackRowProps {
  track: Track;
  contextIds: string[];
  showArtist?: boolean;
  playlistId?: string;
  reorder?: TrackRowReorder;
  style?: CSSProperties;
}

export function TrackRow({ track, contextIds, showArtist = true, playlistId, reorder, style }: TrackRowProps) {
  const albumsById = useMobileStore((s) => s.albumsById);
  const trackCovers = useMobileStore((s) => s.trackCovers);
  const currentId = useMobileStore((s) => currentTrackId(s.queue));
  const isPlaying = useMobileStore((s) => s.isPlaying);
  const liked = useMobileStore((s) => s.likes.includes(track.id));
  const playCount = useMobileStore((s) => s.playCounts[track.id] ?? 0);
  const playTracks = useMobileStore((s) => s.playTracks);
  const toggleLike = useMobileStore((s) => s.toggleLike);
  const setActionTrack = useMobileStore((s) => s.setActionTrack);

  const album = albumsById[track.albumId];
  const isActive = currentId === track.id;
  const ids = contextIds.length > 0 ? contextIds : [track.id];

  return (
    <div
      className={cn(
        'm-track',
        isActive && 'is-active',
        reorder?.lifted && 'is-lifted',
        reorder?.dragging && 'is-drag-source'
      )}
      data-track-id={track.id}
      style={style}
    >
      <button
        type="button"
        className="m-track-cover"
        onClick={() => playTracks(ids, track.id)}
        aria-label={`Слушать «${track.title}»`}
      >
        <CoverArt
          seed={track.albumId}
          label={album ? albumCoverLabel(album) : track.album}
          src={trackCovers[track.id]}
          radius={10}
        />
      </button>
      <button type="button" className="m-track-main" onClick={() => playTracks(ids, track.id)}>
        <span className="m-track-title-line">
          {isActive && (
            <span className={cn('eq', !isPlaying && 'paused')} aria-hidden="true">
              <span />
              <span />
              <span />
            </span>
          )}
          <span className="m-track-title">{track.title}</span>
          <span
            className={cn('m-track-plays', playCount > 0 && 'has-plays')}
            title={playCount > 0 ? `Прослушано ${formatTimes(playCount)}` : 'Ещё не прослушан'}
            aria-label={`Прослушиваний: ${playCount}`}
            data-testid="m-track-plays"
          >
            <Icon name="play" size={9} />
            {playCount}
          </span>
        </span>
        {showArtist && (
          <span className="m-track-artist">
            {track.artist} · {formatTrackDuration(track.duration)}
          </span>
        )}
      </button>
      <button
        type="button"
        className={cn('m-track-like', liked && 'is-liked')}
        onClick={() => toggleLike(track.id)}
        aria-label={liked ? 'Убрать из любимых' : 'Добавить в любимые'}
        aria-pressed={liked}
      >
        <Icon name={liked ? 'heart-filled' : 'heart'} size={19} />
      </button>
      <button
        type="button"
        className="m-track-more"
        onClick={() => setActionTrack(track.id, playlistId ?? null)}
        aria-label={`Действия с треком «${track.title}»`}
      >
        <Icon name="more" size={19} />
      </button>
      {reorder && (
        <button
          type="button"
          className="m-track-drag"
          onPointerDown={reorder.onHandlePointerDown}
          onContextMenu={(event) => event.preventDefault()}
          aria-label={`Перетащить трек «${track.title}»`}
          data-testid="drag-handle"
        >
          <Icon name="grip" size={20} />
        </button>
      )}
    </div>
  );
}

export function formatTrackDuration(seconds: number): string {
  const total = Math.max(0, Math.round(seconds));
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
}

export function AlbumCardMobile({ album }: { album: Album }) {
  const playTracks = useMobileStore((s) => s.playTracks);
  const albumCovers = useMobileStore((s) => s.albumCovers);

  return (
    <button
      type="button"
      className="m-album"
      onClick={() => {
        if (album.trackIds.length > 0) playTracks(album.trackIds, album.trackIds[0]);
      }}
      aria-label={`Слушать альбом «${album.title}»`}
    >
      <div className="m-album-cover">
        <CoverArt seed={album.id} label={albumCoverLabel(album)} src={albumCovers[album.id]} radius={14} />
        <span className="m-album-play" aria-hidden="true">
          <Icon name="play" size={16} />
        </span>
      </div>
      <div className="m-album-title">{album.title}</div>
      <div className="m-album-sub">{album.artist}</div>
      <div className="m-album-meta">
        {album.year ? `${album.year} · ` : ''}
        {formatTracksCount(album.trackIds.length)}
      </div>
    </button>
  );
}

export function ArtistCardMobile({ artist }: { artist: Artist }) {
  const playTracks = useMobileStore((s) => s.playTracks);

  return (
    <button
      type="button"
      className="m-artist"
      onClick={() => {
        if (artist.trackIds.length > 0) playTracks(artist.trackIds, artist.trackIds[0]);
      }}
      aria-label={`Слушать исполнителя «${artist.name}»`}
    >
      <CoverArt seed={artist.id} label={artist.name} round className="m-artist-avatar" radius={999} />
      <div className="m-artist-name">{artist.name}</div>
      <div className="m-artist-meta">{formatTracksCount(artist.trackIds.length)}</div>
    </button>
  );
}

export function MiniPlayer() {
  const queue = useMobileStore((s) => s.queue);
  const tracksById = useMobileStore((s) => s.tracksById);
  const albumsById = useMobileStore((s) => s.albumsById);
  const trackCovers = useMobileStore((s) => s.trackCovers);
  const isPlaying = useMobileStore((s) => s.isPlaying);
  const positionMs = useMobileStore((s) => s.positionMs);
  const durationMs = useMobileStore((s) => s.durationMs);
  const togglePlay = useMobileStore((s) => s.togglePlay);
  const next = useMobileStore((s) => s.next);
  const setNowPlayingOpen = useMobileStore((s) => s.setNowPlayingOpen);

  const hasNext = useMobileStore(
    (s) => s.queue.pos >= 0 && (s.queue.pos < s.queue.order.length - 1 || s.queue.repeat === 'all')
  );

  const currentId = currentTrackId(queue);
  const track = currentId ? tracksById[currentId] : null;
  const album = track ? albumsById[track.albumId] : undefined;

  if (!track) return null;

  const total = durationMs > 0 ? durationMs : Math.round(track.duration * 1000);
  const percent = total > 0 ? Math.min(100, Math.max(0, (positionMs / total) * 100)) : 0;

  return (
    <div className="m-mini" data-testid="mini-player">
      <div className="m-mini-progress" aria-hidden="true">
        <span style={{ width: `${percent}%` }} />
      </div>
      <button
        type="button"
        className="m-mini-cover"
        onClick={() => setNowPlayingOpen(true)}
        aria-label="Открыть экран «Сейчас играет»"
      >
        <CoverArt
          seed={track.albumId}
          label={album ? albumCoverLabel(album) : track.album}
          src={trackCovers[track.id]}
          radius={10}
        />
      </button>
      <button type="button" className="m-mini-info" onClick={() => setNowPlayingOpen(true)}>
        <span className="m-mini-title">{track.title}</span>
        <span className="m-mini-artist">{track.artist}</span>
      </button>
      <button
        type="button"
        className="m-mini-btn m-mini-play"
        onClick={togglePlay}
        aria-label={isPlaying ? 'Пауза' : 'Слушать'}
        data-testid="mini-play"
      >
        <Icon name={isPlaying ? 'pause' : 'play'} size={22} />
      </button>
      <button
        type="button"
        className="m-mini-btn"
        onClick={next}
        disabled={!hasNext}
        aria-label="Следующий трек"
      >
        <Icon name="skip-forward" size={22} />
      </button>
    </div>
  );
}

const TABS: Array<{ id: MobileTab; label: string; icon: IconName }> = [
  { id: 'home', label: 'Главная', icon: 'home' },
  { id: 'library', label: 'Музыка', icon: 'library' },
  { id: 'search', label: 'Поиск', icon: 'search' },
  { id: 'playlists', label: 'Плейлисты', icon: 'queue' },
  { id: 'liked', label: 'Любимые', icon: 'heart' },
  { id: 'stats', label: 'Топ', icon: 'stats' }
];

export function TabBar() {
  const tab = useMobileStore((s) => s.tab);
  const setTab = useMobileStore((s) => s.setTab);

  return (
    <nav className="m-tabs" aria-label="Разделы">
      {TABS.map((item) => {
        const active = tab === item.id;
        return (
          <button
            key={item.id}
            type="button"
            className={cn('m-tab', active && 'active')}
            onClick={() => setTab(item.id)}
            aria-current={active ? 'page' : undefined}
            data-testid={`tab-${item.id}`}
          >
            <Icon name={active && item.id === 'liked' ? 'heart-filled' : item.icon} size={22} />
            <span>{item.label}</span>
          </button>
        );
      })}
    </nav>
  );
}

export function SectionHead({
  title,
  count,
  action
}: {
  title: string;
  count?: string | number;
  action?: { label: string; onClick: () => void };
}) {
  return (
    <div className="m-section-head">
      <div className="m-section-title-wrap">
        <h2 className="m-section-title">{title}</h2>
        {count !== undefined && <span className="m-section-count">{count}</span>}
      </div>
      {action && (
        <button type="button" className="m-section-action" onClick={action.onClick}>
          {action.label}
        </button>
      )}
    </div>
  );
}

export function MobileEmpty({
  icon,
  title,
  text,
  actionLabel,
  onAction
}: {
  icon: IconName;
  title: string;
  text: string;
  actionLabel?: string;
  onAction?: () => void;
}) {
  return (
    <div className="empty-state m-empty">
      <div className="empty-icon">
        <Icon name={icon} size={30} />
      </div>
      <div className="empty-title">{title}</div>
      <div className="empty-text">{text}</div>
      {actionLabel && onAction && (
        <div className="empty-actions">
          <button type="button" className="btn btn-primary btn-sm" onClick={onAction}>
            {actionLabel}
          </button>
        </div>
      )}
    </div>
  );
}
