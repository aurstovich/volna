import { formatTime } from '@shared/format';
import { currentTrackId } from '@shared/queue';
import { useAppStore } from '../store';
import { useUiStore } from '../store/uiStore';
import { CoverArt } from './CoverArt';
import { Icon } from './icons';
import { albumCoverLabel } from '../lib/cover';

export function QueuePanel() {
  const queueOpen = useUiStore((s) => s.queueOpen);
  const setQueueOpen = useUiStore((s) => s.setQueueOpen);
  const setNowPlayingOpen = useUiStore((s) => s.setNowPlayingOpen);

  const queue = useAppStore((s) => s.user.queue);
  const tracksById = useAppStore((s) => s.tracksById);
  const albumsById = useAppStore((s) => s.albumsById);
  const customCovers = useAppStore((s) => s.user.customCovers);
  const playFromQueuePos = useAppStore((s) => s.playFromQueuePos);
  const removeQueueEntry = useAppStore((s) => s.removeQueueEntry);
  const clearQueue = useAppStore((s) => s.clearQueue);

  if (!queueOpen) return null;

  const currentId = currentTrackId(queue);
  const current = currentId ? tracksById[currentId] : null;
  const currentAlbum = current ? albumsById[current.albumId] : null;
  const currentCover = current ? (customCovers[current.albumId] ?? currentAlbum?.coverKey ?? current.coverKey) : null;

  const upcoming: Array<{ orderPos: number; track: NonNullable<(typeof tracksById)[string]> }> = [];
  if (queue.pos >= 0) {
    for (let orderPos = queue.pos + 1; orderPos < queue.order.length; orderPos++) {
      const track = tracksById[queue.items[queue.order[orderPos]]];
      if (track) upcoming.push({ orderPos, track });
    }
  }

  return (
    <aside className="queue-panel" aria-label="Очередь воспроизведения" data-testid="queue-panel">
      <div className="queue-header">
        <div className="queue-header-title">Очередь</div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 2 }}>
          {upcoming.length > 0 && (
            <button type="button" className="btn btn-ghost btn-sm" onClick={clearQueue} title="Оставить только текущий трек">
              Очистить
            </button>
          )}
          <button
            type="button"
            className="icon-btn"
            onClick={() => setQueueOpen(false)}
            aria-label="Закрыть очередь"
            title="Закрыть"
          >
            <Icon name="x" size={18} />
          </button>
        </div>
      </div>

      {current ? (
        <button
          type="button"
          className="queue-now"
          style={{ textAlign: 'left', width: 'auto' }}
          onClick={() => setNowPlayingOpen(true)}
          title="Открыть «Сейчас играет»"
        >
          <CoverArt
            seed={current.albumId}
            label={currentAlbum ? albumCoverLabel(currentAlbum) : current.album}
            coverKey={currentCover}
            radius={11}
          />
          <div style={{ minWidth: 0, flex: 1 }}>
            <div className="queue-now-label">Сейчас играет</div>
            <div className="queue-now-title">{current.title}</div>
            <div className="queue-now-artist">{current.artist}</div>
          </div>
        </button>
      ) : (
        <div className="queue-empty" style={{ paddingTop: 8 }}>
          Сейчас ничего не играет. Выберите трек в библиотеке — очередь появится здесь.
        </div>
      )}

      <div className="queue-list-head">
        <span>Далее</span>
        <span>{upcoming.length}</span>
      </div>

      <div className="queue-list">
        {upcoming.length === 0 ? (
          <div className="queue-empty">
            {current
              ? 'Очередь закончилась. Добавьте треки через меню «…» — «Играть следующим» или «В очередь».'
              : 'Пока пусто.'}
          </div>
        ) : (
          upcoming.map(({ orderPos, track }, index) => {
            const album = albumsById[track.albumId];
            const cover = customCovers[track.albumId] ?? album?.coverKey ?? track.coverKey;
            return (
              <div
                key={`${orderPos}-${track.id}`}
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
                  seed={track.albumId}
                  label={album ? albumCoverLabel(album) : track.album}
                  coverKey={cover}
                  radius={8}
                />
                <div className="queue-row-info">
                  <div className="queue-row-title">{track.title}</div>
                  <div className="queue-row-artist">{track.artist}</div>
                </div>
                <span className="queue-row-duration">{formatTime(track.duration)}</span>
                <button
                  type="button"
                  className="queue-row-remove"
                  onClick={(event) => {
                    event.stopPropagation();
                    removeQueueEntry(orderPos);
                  }}
                  aria-label={`Убрать «${track.title}» из очереди`}
                  title="Убрать из очереди"
                >
                  <Icon name="x" size={15} />
                </button>
              </div>
            );
          })
        )}
      </div>
    </aside>
  );
}
