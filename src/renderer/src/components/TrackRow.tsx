import { useState } from 'react';
import type { DragEvent, MouseEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { formatTime } from '@shared/format';
import { currentTrackId } from '@shared/queue';
import { formatTimes } from '@shared/stats';
import type { Track } from '@shared/types';
import { useAppStore } from '../store';
import { useUiStore } from '../store/uiStore';
import { CoverArt } from './CoverArt';
import { Icon } from './icons';
import { cn } from '../lib/cn';
import { albumCoverLabel } from '../lib/cover';

interface TrackRowProps {
  track: Track;
  index: number;
  contextIds: string[];
  showAlbum?: boolean;
  showArtist?: boolean;
  playlistId?: string;
  sortable?: boolean;
  dragging?: boolean;
  dragOver?: boolean;
  onDragStart?: (event: DragEvent<HTMLSpanElement>) => void;
  onDragOver?: (event: DragEvent<HTMLDivElement>) => void;
  onDrop?: (event: DragEvent<HTMLDivElement>) => void;
  onDragEnd?: () => void;
}

export function TrackRow({
  track,
  index,
  contextIds,
  showAlbum = true,
  showArtist = true,
  playlistId,
  sortable = false,
  dragging = false,
  dragOver = false,
  onDragStart,
  onDragOver,
  onDrop,
  onDragEnd
}: TrackRowProps) {
  const navigate = useNavigate();
  const currentId = useAppStore((s) => currentTrackId(s.user.queue));
  const isPlaying = useAppStore((s) => s.isPlaying);
  const liked = useAppStore((s) => s.user.likes.includes(track.id));
  const playCount = useAppStore((s) => s.user.playCounts[track.id] ?? 0);
  const customCover = useAppStore((s) => s.user.customCovers[track.albumId] ?? null);
  const album = useAppStore((s) => s.albumsById[track.albumId]);
  const toggleLike = useAppStore((s) => s.toggleLike);
  const playTracks = useAppStore((s) => s.playTracks);
  const menuOpen = useUiStore((s) => s.contextMenu?.trackId === track.id);
  const openTrackMenu = useUiStore((s) => s.openTrackMenu);
  const [pop, setPop] = useState(false);

  const isActive = currentId === track.id;
  const ids = contextIds.length > 0 ? contextIds : [track.id];

  const handlePlay = () => {
    playTracks(ids, track.id);
  };

  const handleLike = () => {
    toggleLike(track.id);
    if (!liked) {
      setPop(true);
      window.setTimeout(() => setPop(false), 340);
    }
  };

  const handleMore = (event: MouseEvent<HTMLButtonElement>) => {
    event.stopPropagation();
    const rect = event.currentTarget.getBoundingClientRect();
    openTrackMenu(track.id, rect.right - 230, rect.bottom + 6, { playlistId, contextIds: ids });
  };

  const handleContextMenu = (event: MouseEvent<HTMLDivElement>) => {
    event.preventDefault();
    openTrackMenu(track.id, event.clientX, event.clientY, { playlistId, contextIds: ids });
  };

  return (
    <div
      className={cn(
        'track-row',
        !showAlbum && 'no-album',
        !showArtist && 'no-artist',
        sortable && 'with-drag',
        isActive && 'is-active',
        menuOpen && 'menu-open',
        dragging && 'dragging',
        dragOver && 'drag-over'
      )}
      onContextMenu={handleContextMenu}
      onDragOver={onDragOver}
      onDrop={onDrop}
      data-track-id={track.id}
    >
      {sortable && (
        <span
          className="track-drag-handle"
          draggable
          onDragStart={onDragStart}
          onDragEnd={onDragEnd}
          title="Перетащите, чтобы изменить порядок"
          aria-label="Перетащить трек"
          role="button"
          tabIndex={-1}
        >
          <Icon name="grip" size={16} />
        </span>
      )}

      <div className="track-index">
        {isActive ? (
          <span className={cn('eq', !isPlaying && 'paused')} aria-label="Играет">
            <span />
            <span />
            <span />
          </span>
        ) : (
          index + 1
        )}
      </div>

      <button type="button" className="track-cover-btn" onClick={handlePlay} aria-label={`Слушать «${track.title}»`}>
        <div className="track-cover">
          <CoverArt
            seed={track.albumId}
            label={album ? albumCoverLabel(album) : track.album}
            coverKey={customCover ?? album?.coverKey ?? track.coverKey}
            radius={9}
          />
        </div>
      </button>

      <button type="button" className="track-main" onClick={handlePlay} title={`${track.title} — ${track.artist}`}>
        <span className="track-title">{track.title}</span>
        {showArtist && (
          <span className="track-sub">
            <span className="track-artist">{track.artist}</span>
          </span>
        )}
      </button>

      {showAlbum && (
        <button
          type="button"
          className="track-album-cell"
          onClick={() => navigate(`/album/${track.albumId}`)}
          title={track.album}
        >
          {track.album}
        </button>
      )}

      <button
        type="button"
        className={cn('track-like', liked && 'is-liked', pop && 'pop')}
        onClick={handleLike}
        aria-label={liked ? 'Убрать из любимых' : 'Добавить в любимые'}
        aria-pressed={liked}
        title={liked ? 'Убрать из любимых' : 'В любимые'}
      >
        <Icon name={liked ? 'heart-filled' : 'heart'} size={18} />
      </button>

      <span
        className={cn('track-plays', playCount > 0 && 'has-plays')}
        title={playCount > 0 ? `Прослушано ${formatTimes(playCount)}` : 'Ещё не прослушан'}
        aria-label={`Прослушиваний: ${playCount}`}
        data-testid="track-plays"
      >
        <Icon name="play" size={10} />
        {playCount}
      </span>

      <span className="track-duration">{formatTime(track.duration)}</span>

      <button
        type="button"
        className="track-more"
        onClick={handleMore}
        aria-label="Действия с треком"
        title="Ещё"
      >
        <Icon name="more" size={18} />
      </button>
    </div>
  );
}
