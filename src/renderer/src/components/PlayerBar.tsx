import type { CSSProperties } from 'react';
import { useNavigate } from 'react-router-dom';
import { formatTime } from '@shared/format';
import { currentTrackId } from '@shared/queue';
import { useAppStore } from '../store';
import { useUiStore } from '../store/uiStore';
import { CoverArt } from './CoverArt';
import { Icon } from './icons';
import { cn } from '../lib/cn';
import { albumCoverLabel } from '../lib/cover';

export function PlayerBar() {
  const navigate = useNavigate();
  const queue = useAppStore((s) => s.user.queue);
  const tracksById = useAppStore((s) => s.tracksById);
  const albumsById = useAppStore((s) => s.albumsById);
  const libraryTrackCount = useAppStore((s) => s.library?.tracks.length ?? 0);
  const customCovers = useAppStore((s) => s.user.customCovers);
  const likedIds = useAppStore((s) => s.user.likes);
  const isPlaying = useAppStore((s) => s.isPlaying);
  const currentTime = useAppStore((s) => s.currentTime);
  const duration = useAppStore((s) => s.duration);
  const volume = useAppStore((s) => s.user.volume);
  const muted = useAppStore((s) => s.user.muted);
  const playbackError = useAppStore((s) => s.playbackError);

  const togglePlay = useAppStore((s) => s.togglePlay);
  const next = useAppStore((s) => s.next);
  const prev = useAppStore((s) => s.prev);
  const seek = useAppStore((s) => s.seek);
  const setVolume = useAppStore((s) => s.setVolume);
  const toggleMute = useAppStore((s) => s.toggleMute);
  const toggleShuffle = useAppStore((s) => s.toggleShuffle);
  const cycleRepeat = useAppStore((s) => s.cycleRepeat);
  const toggleLike = useAppStore((s) => s.toggleLike);
  const dismissPlaybackError = useAppStore((s) => s.dismissPlaybackError);

  const queueOpen = useUiStore((s) => s.queueOpen);
  const toggleQueue = useUiStore((s) => s.toggleQueue);
  const toggleNowPlaying = useUiStore((s) => s.toggleNowPlaying);

  const currentId = currentTrackId(queue);
  const track = currentId ? tracksById[currentId] : null;
  const album = track ? albumsById[track.albumId] : null;
  const liked = Boolean(track && likedIds.includes(track.id));
  const coverKey = track ? (customCovers[track.albumId] ?? album?.coverKey ?? track.coverKey) : null;

  const total = duration > 0 ? duration : (track?.duration ?? 0);
  const progress = total > 0 ? Math.min(100, Math.max(0, (currentTime / total) * 100)) : 0;
  const volumeProgress = muted ? 0 : volume * 100;

  const hasCurrent = Boolean(track);
  const hasNext =
    queue.pos >= 0 && (queue.pos < queue.order.length - 1 || queue.repeat === 'all');
  const canPlay = hasCurrent || libraryTrackCount > 0;
  const upcomingCount = queue.pos >= 0 ? Math.max(0, queue.order.length - queue.pos - 1) : 0;

  const repeatTitle =
    queue.repeat === 'off'
      ? 'Повтор выключен'
      : queue.repeat === 'all'
        ? 'Повторять очередь'
        : 'Повторять один трек';

  return (
    <footer className="player-bar" aria-label="Панель плеера">
      <div className="player-track">
        {track ? (
          <>
            <button
              type="button"
              className="player-cover-btn"
              onClick={toggleNowPlaying}
              aria-label="Открыть экран «Сейчас играет»"
              title="Сейчас играет"
            >
              <CoverArt
                seed={track.albumId}
                label={album ? albumCoverLabel(album) : track.album}
                coverKey={coverKey}
                radius={11}
              />
            </button>
            <div className="player-track-info">
              <button
                type="button"
                className="player-title"
                onClick={toggleNowPlaying}
                title={`${track.title} — открыть «Сейчас играет»`}
              >
                {track.title}
              </button>
              {playbackError ? (
                <button
                  type="button"
                  className="player-error"
                  onClick={dismissPlaybackError}
                  title={`${playbackError}. Нажмите, чтобы скрыть.`}
                >
                  {playbackError}
                </button>
              ) : (
                <button
                  type="button"
                  className="player-artist"
                  style={{ textAlign: 'left' }}
                  onClick={() => navigate(`/artist/${track.artistId}`)}
                  title={track.artist}
                >
                  {track.artist}
                </button>
              )}
            </div>
            <button
              type="button"
              className={cn('track-like', liked && 'is-liked')}
              onClick={() => toggleLike(track.id)}
              aria-label={liked ? 'Убрать из любимых' : 'Добавить в любимые'}
              aria-pressed={liked}
              title={liked ? 'Убрать из любимых' : 'В любимые'}
            >
              <Icon name={liked ? 'heart-filled' : 'heart'} size={18} />
            </button>
          </>
        ) : (
          <>
            <div className="player-cover-placeholder">
              <Icon name="music" size={22} />
            </div>
            <div className="player-track-info">
              <div className="player-title" style={{ color: 'var(--text-2)' }}>
                Ничего не играет
              </div>
              <div className="player-artist">
                {libraryTrackCount > 0 ? 'Выберите трек или нажмите Play' : 'Добавьте музыку в настройках'}
              </div>
            </div>
          </>
        )}
      </div>

      <div className="player-center">
        <div className="player-controls">
          <button
            type="button"
            className={cn('player-btn', queue.shuffle && 'mode-on')}
            onClick={toggleShuffle}
            aria-label={queue.shuffle ? 'Выключить перемешивание' : 'Перемешать'}
            aria-pressed={queue.shuffle}
            title={queue.shuffle ? 'Перемешивание включено' : 'Перемешать'}
          >
            <Icon name="shuffle" size={19} />
            {queue.shuffle && <span className="mode-dot" />}
          </button>
          <button
            type="button"
            className="player-btn"
            onClick={prev}
            disabled={!hasCurrent}
            aria-label="Предыдущий трек"
            title="Предыдущий трек"
          >
            <Icon name="skip-back" size={22} />
          </button>
          <button
            type="button"
            className="player-play-btn"
            onClick={togglePlay}
            disabled={!canPlay}
            aria-label={isPlaying ? 'Пауза' : 'Слушать'}
            title={isPlaying ? 'Пауза (Space)' : 'Слушать (Space)'}
            data-testid="player-play"
          >
            <Icon name={isPlaying ? 'pause' : 'play'} size={22} />
          </button>
          <button
            type="button"
            className="player-btn"
            onClick={next}
            disabled={!hasNext}
            aria-label="Следующий трек"
            title="Следующий трек"
          >
            <Icon name="skip-forward" size={22} />
          </button>
          <button
            type="button"
            className={cn('player-btn', queue.repeat !== 'off' && 'mode-on')}
            onClick={cycleRepeat}
            aria-label={repeatTitle}
            title={repeatTitle}
          >
            <Icon name={queue.repeat === 'one' ? 'repeat-one' : 'repeat'} size={19} />
            {queue.repeat !== 'off' && <span className="mode-dot" />}
          </button>
        </div>

        <div className="player-progress">
          <span className="player-time">{formatTime(currentTime)}</span>
          <input
            type="range"
            className="range"
            min={0}
            max={total > 0 ? total : 1}
            step={1}
            value={Math.min(currentTime, total || 1)}
            disabled={!hasCurrent}
            onChange={(event) => seek(Number(event.target.value))}
            style={{ '--progress': `${progress}%` } as CSSProperties}
            aria-label="Позиция воспроизведения"
            data-testid="player-seek"
          />
          <span className="player-time">{formatTime(total)}</span>
        </div>
      </div>

      <div className="player-right">
        <div className="player-volume-group">
          <button
            type="button"
            className="player-btn"
            onClick={toggleMute}
            aria-label={muted ? 'Включить звук' : 'Выключить звук'}
            title={muted ? 'Включить звук (M)' : 'Выключить звук (M)'}
          >
            <Icon name={muted || volume === 0 ? 'volume-x' : 'volume'} size={19} />
          </button>
          <input
            type="range"
            className="range range-volume"
            min={0}
            max={1}
            step={0.01}
            value={muted ? 0 : volume}
            onChange={(event) => setVolume(Number(event.target.value))}
            style={{ '--progress': `${volumeProgress}%` } as CSSProperties}
            aria-label="Громкость"
          />
        </div>
        <button
          type="button"
          className={cn('player-btn', queueOpen && 'mode-on')}
          onClick={toggleQueue}
          aria-label="Очередь воспроизведения"
          aria-pressed={queueOpen}
          title="Очередь"
          data-testid="queue-toggle"
        >
          <Icon name="queue" size={20} />
          {upcomingCount > 0 && <span className="queue-count-badge">{upcomingCount > 99 ? '99+' : upcomingCount}</span>}
        </button>
        <button
          type="button"
          className="player-btn"
          onClick={toggleNowPlaying}
          disabled={!hasCurrent}
          aria-label="Развернуть плеер"
          title="Сейчас играет"
        >
          <Icon name="expand" size={18} />
        </button>
      </div>
    </footer>
  );
}
