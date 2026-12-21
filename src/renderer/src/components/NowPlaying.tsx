import type { CSSProperties } from 'react';
import { Link } from 'react-router-dom';
import { formatTime } from '@shared/format';
import { currentTrackId } from '@shared/queue';
import { useAppStore } from '../store';
import { useUiStore } from '../store/uiStore';
import { albumCoverLabel, coverCssVars } from '../lib/cover';
import { cn } from '../lib/cn';
import { CoverArt } from './CoverArt';
import { Icon } from './icons';

export function NowPlaying() {
  const open = useUiStore((s) => s.nowPlayingOpen);
  const setOpen = useUiStore((s) => s.setNowPlayingOpen);

  const queue = useAppStore((s) => s.user.queue);
  const tracksById = useAppStore((s) => s.tracksById);
  const albumsById = useAppStore((s) => s.albumsById);
  const customCovers = useAppStore((s) => s.user.customCovers);
  const isPlaying = useAppStore((s) => s.isPlaying);
  const currentTime = useAppStore((s) => s.currentTime);
  const duration = useAppStore((s) => s.duration);
  const volume = useAppStore((s) => s.user.volume);
  const muted = useAppStore((s) => s.user.muted);

  const togglePlay = useAppStore((s) => s.togglePlay);
  const next = useAppStore((s) => s.next);
  const prev = useAppStore((s) => s.prev);
  const seek = useAppStore((s) => s.seek);
  const setVolume = useAppStore((s) => s.setVolume);
  const toggleMute = useAppStore((s) => s.toggleMute);
  const toggleShuffle = useAppStore((s) => s.toggleShuffle);
  const cycleRepeat = useAppStore((s) => s.cycleRepeat);
  const playFromQueuePos = useAppStore((s) => s.playFromQueuePos);
  const removeQueueEntry = useAppStore((s) => s.removeQueueEntry);

  if (!open) return null;

  const currentId = currentTrackId(queue);
  const track = currentId ? tracksById[currentId] : null;
  const album = track ? albumsById[track.albumId] : null;
  const coverKey = track ? (customCovers[track.albumId] ?? album?.coverKey ?? track.coverKey) : null;
  const total = duration > 0 ? duration : (track?.duration ?? 0);
  const progress = total > 0 ? Math.min(100, Math.max(0, (currentTime / total) * 100)) : 0;
  const hasNext = queue.pos >= 0 && (queue.pos < queue.order.length - 1 || queue.repeat === 'all');
  const volumeProgress = muted ? 0 : volume * 100;

  const upcoming: Array<{ orderPos: number; track: NonNullable<(typeof tracksById)[string]> }> = [];
  if (queue.pos >= 0) {
    for (let orderPos = queue.pos + 1; orderPos < queue.order.length; orderPos++) {
      const t = tracksById[queue.items[queue.order[orderPos]]];
      if (t) upcoming.push({ orderPos, track: t });
    }
  }

  if (!track) {
    return (
      <div className="now-playing" role="dialog" aria-label="Сейчас играет" data-testid="now-playing">
        <div className="now-playing-bg" />
        <div className="now-playing-inner">
          <div className="now-playing-top">
            <span className="now-playing-label">Сейчас играет</span>
            <button type="button" className="btn btn-glass btn-sm" onClick={() => setOpen(false)}>
              <Icon name="collapse" size={16} />
              Свернуть
            </button>
          </div>
          <div className="now-playing-empty">
            <div className="empty-icon" style={{ background: 'rgba(255,255,255,.08)' }}>
              <Icon name="music" size={32} />
            </div>
            <div className="empty-title">Ничего не играет</div>
            <div className="empty-text">Выберите трек в библиотеке, чтобы открыть этот экран.</div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div
      className="now-playing"
      role="dialog"
      aria-label="Сейчас играет"
      style={coverCssVars(track.albumId)}
      data-testid="now-playing"
    >
      <div className="now-playing-bg" />
      <div className="now-playing-inner">
        <div className="now-playing-top">
          <span className="now-playing-label">Сейчас играет</span>
          <div className="now-playing-top-actions">
            <div className="player-volume-group">
              <button
                type="button"
                className="np-btn"
                onClick={toggleMute}
                aria-label={muted ? 'Включить звук' : 'Выключить звук'}
                title={muted ? 'Включить звук' : 'Выключить звук'}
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
            <button type="button" className="btn btn-glass btn-sm" onClick={() => setOpen(false)}>
              <Icon name="collapse" size={16} />
              Свернуть
            </button>
          </div>
        </div>

        <div className="np-layout">
          <div className="np-left">
            <div className="np-art">
              <CoverArt
                seed={track.albumId}
                label={album ? albumCoverLabel(album) : track.album}
                coverKey={coverKey}
                radius={26}
              />
            </div>

            <div className="np-meta">
              <div className="np-title">{track.title}</div>
              <div className="np-artist-line">
                <Link to={`/artist/${track.artistId}`} className="meta-link" onClick={() => setOpen(false)}>
                  {track.artist}
                </Link>
                {album && (
                  <>
                    <span className="meta-dot" />
                    <Link to={`/album/${track.albumId}`} className="meta-link" onClick={() => setOpen(false)}>
                      {album.title}
                    </Link>
                    {album.year && (
                      <>
                        <span className="meta-dot" />
                        <span>{album.year}</span>
                      </>
                    )}
                  </>
                )}
              </div>
            </div>

            <div className="np-controls">
              <div className="np-progress">
                <span className="player-time">{formatTime(currentTime)}</span>
                <input
                  type="range"
                  className="range"
                  min={0}
                  max={total > 0 ? total : 1}
                  step={1}
                  value={Math.min(currentTime, total || 1)}
                  onChange={(event) => seek(Number(event.target.value))}
                  style={{ '--progress': `${progress}%` } as CSSProperties}
                  aria-label="Позиция воспроизведения"
                />
                <span className="player-time">{formatTime(total)}</span>
              </div>
              <div className="np-buttons">
                <button
                  type="button"
                  className={cn('np-btn', queue.shuffle && 'mode-on')}
                  onClick={toggleShuffle}
                  aria-label={queue.shuffle ? 'Выключить перемешивание' : 'Перемешать'}
                  title={queue.shuffle ? 'Перемешивание включено' : 'Перемешать'}
                >
                  <Icon name="shuffle" size={20} />
                </button>
                <button
                  type="button"
                  className="np-btn"
                  onClick={prev}
                  aria-label="Предыдущий трек"
                  title="Предыдущий трек"
                >
                  <Icon name="skip-back" size={26} />
                </button>
                <button
                  type="button"
                  className="np-play-btn"
                  onClick={togglePlay}
                  aria-label={isPlaying ? 'Пауза' : 'Слушать'}
                  title={isPlaying ? 'Пауза (Space)' : 'Слушать (Space)'}
                  data-testid="np-play"
                >
                  <Icon name={isPlaying ? 'pause' : 'play'} size={28} />
                </button>
                <button
                  type="button"
                  className="np-btn"
                  onClick={next}
                  disabled={!hasNext}
                  aria-label="Следующий трек"
                  title="Следующий трек"
                >
                  <Icon name="skip-forward" size={26} />
                </button>
                <button
                  type="button"
                  className={cn('np-btn', queue.repeat !== 'off' && 'mode-on')}
                  onClick={cycleRepeat}
                  aria-label={queue.repeat === 'one' ? 'Повторять один трек' : queue.repeat === 'all' ? 'Повторять очередь' : 'Повтор выключен'}
                  title={queue.repeat === 'one' ? 'Повторять один трек' : queue.repeat === 'all' ? 'Повторять очередь' : 'Повтор выключен'}
                >
                  <Icon name={queue.repeat === 'one' ? 'repeat-one' : 'repeat'} size={20} />
                </button>
              </div>
            </div>
          </div>

          <div className="np-right">
            <div className="np-queue-card">
              <div className="np-queue-head">
                <span className="np-queue-title">Далее</span>
                <span className="np-queue-count">{upcoming.length > 0 ? `${upcoming.length} в очереди` : 'конец очереди'}</span>
              </div>
              <div className="np-queue-list">
                {upcoming.length === 0 ? (
                  <div className="np-queue-empty">
                    Очередь закончилась. Добавьте треки через меню «…» у трека — «Играть следующим» или «В очередь».
                  </div>
                ) : (
                  upcoming.map(({ orderPos, track: upTrack }, index) => {
                    const upAlbum = albumsById[upTrack.albumId];
                    const upCover = customCovers[upTrack.albumId] ?? upAlbum?.coverKey ?? upTrack.coverKey;
                    return (
                      <div
                        key={`${orderPos}-${upTrack.id}`}
                        className="queue-row"
                        role="button"
                        tabIndex={0}
                        onClick={() => playFromQueuePos(orderPos)}
                        onKeyDown={(event) => {
                          if (event.key === 'Enter' || event.key === ' ') {
                            event.preventDefault();
                            playFromQueuePos(orderPos);
                          }
                        }}
                      >
                        <span className="queue-row-index">{index + 1}</span>
                        <CoverArt
                          seed={upTrack.albumId}
                          label={upAlbum ? albumCoverLabel(upAlbum) : upTrack.album}
                          coverKey={upCover}
                          radius={8}
                        />
                        <div className="queue-row-info">
                          <div className="queue-row-title">{upTrack.title}</div>
                          <div className="queue-row-artist">{upTrack.artist}</div>
                        </div>
                        <span className="queue-row-duration">{formatTime(upTrack.duration)}</span>
                        <button
                          type="button"
                          className="queue-row-remove"
                          onClick={(event) => {
                            event.stopPropagation();
                            removeQueueEntry(orderPos);
                          }}
                          aria-label={`Убрать «${upTrack.title}» из очереди`}
                          title="Убрать из очереди"
                        >
                          <Icon name="x" size={15} />
                        </button>
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
