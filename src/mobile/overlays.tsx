import { useMemo, useRef, useState } from 'react';
import type { KeyboardEvent, PointerEvent } from 'react';
import { clamp, formatTime } from '@shared/format';
import { currentTrackId } from '@shared/queue';
import { CoverArt } from '@renderer/components/CoverArt';
import { BrandMark, Icon } from '@renderer/components/icons';
import { albumCoverLabel, coverCssVars } from '@renderer/lib/cover';
import { cn } from '@renderer/lib/cn';
import { VolnaNative } from './native';
import { sortTracksForMobile, useMobileStore } from './store';

function SeekBar({
  valueMs,
  maxMs,
  onSeek
}: {
  valueMs: number;
  maxMs: number;
  onSeek: (positionMs: number) => void;
}) {
  const trackRef = useRef<HTMLDivElement>(null);
  const [dragMs, setDragMs] = useState<number | null>(null);
  const shown = clamp(dragMs ?? valueMs, 0, Math.max(0, maxMs));
  const ratio = maxMs > 0 ? shown / maxMs : 0;

  const seekFromClientX = (clientX: number) => {
    const el = trackRef.current;
    if (!el || maxMs <= 0) return;
    const rect = el.getBoundingClientRect();
    const nextRatio = clamp((clientX - rect.left) / Math.max(1, rect.width), 0, 1);
    const target = nextRatio * maxMs;
    setDragMs(target);
    onSeek(target);
  };

  const handlePointerDown = (event: PointerEvent<HTMLDivElement>) => {
    event.currentTarget.setPointerCapture(event.pointerId);
    seekFromClientX(event.clientX);
  };

  const handlePointerMove = (event: PointerEvent<HTMLDivElement>) => {
    if (!event.currentTarget.hasPointerCapture(event.pointerId)) return;
    seekFromClientX(event.clientX);
  };

  const endDrag = (event: PointerEvent<HTMLDivElement>) => {
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
    setDragMs(null);
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
    event.preventDefault();
    const delta = event.key === 'ArrowRight' ? 5000 : -5000;
    onSeek(clamp(shown + delta, 0, maxMs));
  };

  return (
    <div
      ref={trackRef}
      className="m-seek"
      role="slider"
      tabIndex={0}
      aria-label="Позиция воспроизведения"
      aria-valuemin={0}
      aria-valuemax={Math.round(maxMs / 1000)}
      aria-valuenow={Math.round(shown / 1000)}
      data-testid="np-seek"
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={endDrag}
      onPointerCancel={endDrag}
      onKeyDown={handleKeyDown}
    >
      <div className="m-seek-track">
        <div className="m-seek-fill" style={{ width: `${ratio * 100}%` }} />
        <div className="m-seek-thumb" style={{ left: `${ratio * 100}%` }} />
      </div>
    </div>
  );
}

export function NowPlaying() {
  const open = useMobileStore((s) => s.nowPlayingOpen);
  const queue = useMobileStore((s) => s.queue);
  const tracksById = useMobileStore((s) => s.tracksById);
  const albumsById = useMobileStore((s) => s.albumsById);
  const trackCovers = useMobileStore((s) => s.trackCovers);
  const likes = useMobileStore((s) => s.likes);
  const isPlaying = useMobileStore((s) => s.isPlaying);
  const positionMs = useMobileStore((s) => s.positionMs);
  const durationMs = useMobileStore((s) => s.durationMs);

  const setNowPlayingOpen = useMobileStore((s) => s.setNowPlayingOpen);
  const togglePlay = useMobileStore((s) => s.togglePlay);
  const next = useMobileStore((s) => s.next);
  const prev = useMobileStore((s) => s.prev);
  const seek = useMobileStore((s) => s.seek);
  const toggleShuffle = useMobileStore((s) => s.toggleShuffle);
  const cycleRepeat = useMobileStore((s) => s.cycleRepeat);
  const toggleLike = useMobileStore((s) => s.toggleLike);
  const playFromQueuePos = useMobileStore((s) => s.playFromQueuePos);
  const removeQueueEntry = useMobileStore((s) => s.removeQueueEntry);
  const clearQueue = useMobileStore((s) => s.clearQueue);

  const upcoming = useMemo(() => {
    const list: Array<{ orderPos: number; track: NonNullable<(typeof tracksById)[string]> }> = [];
    if (queue.pos < 0) return list;
    for (let orderPos = queue.pos + 1; orderPos < queue.order.length; orderPos++) {
      const id = queue.items[queue.order[orderPos]];
      const track = tracksById[id];
      if (track) list.push({ orderPos, track });
    }
    return list;
  }, [queue, tracksById]);

  if (!open) return null;

  const currentId = currentTrackId(queue);
  const track = currentId ? tracksById[currentId] : null;
  if (!track) return null;

  const album = albumsById[track.albumId];
  const liked = likes.includes(track.id);
  const total = durationMs > 0 ? durationMs : Math.round(track.duration * 1000);
  const position = Math.min(positionMs, total || positionMs);
  const hasNext = queue.pos >= 0 && (queue.pos < queue.order.length - 1 || queue.repeat === 'all');

  const repeatTitle =
    queue.repeat === 'off'
      ? 'Повтор выключен'
      : queue.repeat === 'all'
        ? 'Повторять очередь'
        : 'Повторять один трек';

  return (
    <div
      className="m-np"
      role="dialog"
      aria-label="Сейчас играет"
      style={coverCssVars(track.albumId)}
      data-testid="now-playing"
    >
      <div className="m-np-bg" aria-hidden="true" />
      <div className="m-np-scroll">
        <div className="m-np-top">
          <button
            type="button"
            className="m-np-top-btn"
            onClick={() => setNowPlayingOpen(false)}
            aria-label="Свернуть плеер"
          >
            <Icon name="chevron-down" size={24} />
          </button>
          <span className="m-np-label">Сейчас играет</span>
          <button
            type="button"
            className={cn('m-np-top-btn', liked && 'is-liked')}
            onClick={() => toggleLike(track.id)}
            aria-label={liked ? 'Убрать из любимых' : 'Добавить в любимые'}
            aria-pressed={liked}
          >
            <Icon name={liked ? 'heart-filled' : 'heart'} size={22} />
          </button>
        </div>

        <div className="m-np-art">
          <CoverArt
            seed={track.albumId}
            label={album ? albumCoverLabel(album) : track.album}
            src={trackCovers[track.id]}
            radius={24}
          />
        </div>

        <div className="m-np-meta">
          <div className="m-np-title">{track.title}</div>
          <div className="m-np-sub">
            {track.artist}
            {album ? ` · ${album.title}` : ''}
            {album?.year ? ` · ${album.year}` : ''}
          </div>
        </div>

        <div className="m-np-progress">
          <span className="m-np-time">{formatTime(position / 1000)}</span>
          <SeekBar valueMs={position} maxMs={total} onSeek={seek} />
          <span className="m-np-time">{formatTime(total / 1000)}</span>
        </div>

        <div className="m-np-controls">
          <button
            type="button"
            className={cn('m-np-btn', queue.shuffle && 'mode-on')}
            onClick={toggleShuffle}
            aria-label={queue.shuffle ? 'Выключить перемешивание' : 'Перемешать'}
            aria-pressed={queue.shuffle}
          >
            <Icon name="shuffle" size={21} />
          </button>
          <button
            type="button"
            className="m-np-btn"
            onClick={prev}
            aria-label="Предыдущий трек"
          >
            <Icon name="skip-back" size={26} />
          </button>
          <button
            type="button"
            className="m-np-play"
            onClick={togglePlay}
            aria-label={isPlaying ? 'Пауза' : 'Слушать'}
            data-testid="np-play"
          >
            <Icon name={isPlaying ? 'pause' : 'play'} size={30} />
          </button>
          <button
            type="button"
            className="m-np-btn"
            onClick={next}
            disabled={!hasNext}
            aria-label="Следующий трек"
          >
            <Icon name="skip-forward" size={26} />
          </button>
          <button
            type="button"
            className={cn('m-np-btn', queue.repeat !== 'off' && 'mode-on')}
            onClick={cycleRepeat}
            aria-label={repeatTitle}
            title={repeatTitle}
          >
            <Icon name={queue.repeat === 'one' ? 'repeat-one' : 'repeat'} size={21} />
            {queue.repeat !== 'off' && <span className="mode-dot" />}
          </button>
        </div>

        <section className="m-np-queue" aria-label="Очередь воспроизведения">
          <div className="m-np-queue-head">
            <div>
              <span className="m-np-queue-title">Далее</span>
              <span className="m-np-queue-count">
                {upcoming.length > 0 ? `${upcoming.length} в очереди` : 'конец очереди'}
              </span>
            </div>
            {upcoming.length > 0 && (
              <button type="button" className="m-np-clear" onClick={clearQueue}>
                Очистить
              </button>
            )}
          </div>

          {upcoming.length === 0 ? (
            <div className="m-np-queue-empty">
              Очередь закончится после этого трека. Добавьте музыку через «…» у трека — «Играть следующим» или «В
              очередь».
            </div>
          ) : (
            <div className="m-np-queue-list" data-testid="np-queue">
              {upcoming.map(({ orderPos, track: item }, index) => {
                const itemAlbum = albumsById[item.albumId];
                return (
                  <div className="m-queue-row" key={`${orderPos}-${item.id}`}>
                    <button
                      type="button"
                      className="m-queue-main"
                      onClick={() => playFromQueuePos(orderPos)}
                    >
                      <span className="m-queue-index">{index + 1}</span>
                      <CoverArt
                        seed={item.albumId}
                        label={itemAlbum ? albumCoverLabel(itemAlbum) : item.album}
                        src={trackCovers[item.id]}
                        radius={9}
                      />
                      <span className="m-queue-info">
                        <span className="m-queue-title">{item.title}</span>
                        <span className="m-queue-artist">{item.artist}</span>
                      </span>
                      <span className="m-queue-duration">{formatTime(item.duration)}</span>
                    </button>
                    <button
                      type="button"
                      className="m-queue-remove"
                      onClick={() => removeQueueEntry(orderPos)}
                      aria-label={`Убрать «${item.title}» из очереди`}
                    >
                      <Icon name="x" size={16} />
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}

export function ActionSheet() {
  const actionTrackId = useMobileStore((s) => s.actionTrackId);
  const actionPlaylistId = useMobileStore((s) => s.actionPlaylistId);
  const setActionTrack = useMobileStore((s) => s.setActionTrack);
  const tracks = useMobileStore((s) => s.tracks);
  const tracksById = useMobileStore((s) => s.tracksById);
  const albumsById = useMobileStore((s) => s.albumsById);
  const trackCovers = useMobileStore((s) => s.trackCovers);
  const likes = useMobileStore((s) => s.likes);
  const playlists = useMobileStore((s) => s.playlists);
  const sortKey = useMobileStore((s) => s.sortKey);
  const playTracks = useMobileStore((s) => s.playTracks);
  const addToQueue = useMobileStore((s) => s.addToQueue);
  const toggleLike = useMobileStore((s) => s.toggleLike);
  const openAddToPlaylist = useMobileStore((s) => s.openAddToPlaylist);
  const removeFromPlaylist = useMobileStore((s) => s.removeFromPlaylist);
  const movePlaylistTrack = useMobileStore((s) => s.movePlaylistTrack);
  const notify = useMobileStore((s) => s.notify);

  if (!actionTrackId) return null;
  const track = tracksById[actionTrackId];
  if (!track) return null;

  const album = albumsById[track.albumId];
  const liked = likes.includes(track.id);
  const playlist = actionPlaylistId ? playlists.find((item) => item.id === actionPlaylistId) : undefined;
  const playlistIndex = playlist ? playlist.trackIds.indexOf(track.id) : -1;
  const close = () => setActionTrack(null);

  const playInLibrary = () => {
    const ids = sortTracksForMobile(tracks, sortKey).map((item) => item.id);
    close();
    playTracks(ids, track.id);
  };

  const playNext = () => {
    close();
    addToQueue([track.id], 'next');
    notify(`Играет следующим: ${track.title}`, 'success');
  };

  const queueEnd = () => {
    close();
    addToQueue([track.id], 'end');
    notify(`Добавлено в очередь: ${track.title}`, 'success');
  };

  const like = () => {
    toggleLike(track.id);
    close();
  };

  return (
    <div
      className="m-sheet-backdrop"
      role="presentation"
      onClick={close}
      data-testid="action-sheet"
    >
      <div className="m-sheet" role="dialog" aria-modal="true" onClick={(event) => event.stopPropagation()}>
        <div className="m-sheet-handle" aria-hidden="true" />
        <div className="m-sheet-head">
          <div className="m-sheet-cover">
            <CoverArt
              seed={track.albumId}
              label={album ? albumCoverLabel(album) : track.album}
              src={trackCovers[track.id]}
              radius={10}
            />
          </div>
          <div className="m-sheet-info">
            <div className="m-sheet-title">{track.title}</div>
            <div className="m-sheet-artist">{track.artist}</div>
          </div>
        </div>

        <button type="button" className="m-sheet-item" onClick={playInLibrary}>
          <Icon name="play" size={20} />
          Слушать
        </button>
        <button type="button" className="m-sheet-item" onClick={playNext}>
          <Icon name="skip-forward" size={20} />
          Играть следующим
        </button>
        <button type="button" className="m-sheet-item" onClick={queueEnd}>
          <Icon name="queue" size={20} />
          В очередь
        </button>
        <button
          type="button"
          className="m-sheet-item"
          onClick={() => {
            close();
            openAddToPlaylist(track.id);
          }}
        >
          <Icon name="list-plus" size={20} />
          Добавить в плейлист
        </button>
        <button type="button" className="m-sheet-item" onClick={like}>
          <Icon name={liked ? 'heart-filled' : 'heart'} size={20} />
          {liked ? 'Убрать из любимых' : 'В любимые'}
        </button>

        {playlist && playlistIndex >= 0 && (
          <>
            <div className="m-sheet-sep" />
            <button
              type="button"
              className="m-sheet-item"
              disabled={playlistIndex <= 0}
              onClick={() => {
                const index = playlistIndex;
                close();
                movePlaylistTrack(playlist.id, index, index - 1);
              }}
            >
              <Icon name="chevron-down" size={20} style={{ transform: 'rotate(180deg)' }} />
              Переместить выше
            </button>
            <button
              type="button"
              className="m-sheet-item"
              disabled={playlistIndex >= playlist.trackIds.length - 1}
              onClick={() => {
                const index = playlistIndex;
                close();
                movePlaylistTrack(playlist.id, index, index + 1);
              }}
            >
              <Icon name="chevron-down" size={20} />
              Переместить ниже
            </button>
            <button
              type="button"
              className="m-sheet-item m-sheet-danger"
              onClick={() => {
                close();
                removeFromPlaylist(playlist.id, track.id);
                notify(`Убрано из плейлиста «${playlist.name}»`, 'info');
              }}
            >
              <Icon name="trash" size={20} />
              Убрать из плейлиста
            </button>
          </>
        )}

        <div className="m-sheet-sep" />
        <button type="button" className="m-sheet-item m-sheet-cancel" onClick={close}>
          Отмена
        </button>
      </div>
    </div>
  );
}

export function ToastView() {
  const toast = useMobileStore((s) => s.toast);
  const dismissToast = useMobileStore((s) => s.dismissToast);
  if (!toast) return null;
  return (
    <div className="m-toast-wrap" aria-live="polite">
      <button
        type="button"
        className={cn('m-toast', toast.kind !== 'info' && toast.kind)}
        onClick={() => dismissToast(toast.id)}
        data-testid="mobile-toast"
      >
        <span className="toast-dot" />
        <span>{toast.message}</span>
      </button>
    </div>
  );
}

export function SplashScreen() {
  return (
    <div className="m-fullscreen m-splash" data-testid="splash-screen">
      <BrandMark size={72} className="brand-mark" />
      <div className="m-splash-name">Волна</div>
      <div className="m-splash-text">Локальный плеер для вашей музыки</div>
      <div className="m-splash-loader">
        <span className="spinner" />
        Загружаем библиотеку…
      </div>
    </div>
  );
}

export function PermissionScreen() {
  const starting = useMobileStore((s) => s.starting);
  const requestPermission = useMobileStore((s) => s.requestPermission);
  const enterFolderModeWithPicker = useMobileStore((s) => s.enterFolderModeWithPicker);

  return (
    <div className="m-fullscreen m-permission" data-testid="permission-screen">
      <div className="m-permission-glow" aria-hidden="true" />
      <BrandMark size={72} className="brand-mark" />
      <h1 className="m-permission-title">Доступ к музыке</h1>
      <p className="m-permission-text">
        Чтобы собрать библиотеку из всей памяти телефона, «Волне» нужно разрешение на чтение аудиофайлов. Или выберите
        отдельные папки — плеер прочитает только их. Приложение работает офлайн и никуда не отправляет вашу музыку.
      </p>
      <div className="m-permission-actions">
        <button
          type="button"
          className="btn btn-primary"
          onClick={() => void requestPermission()}
          disabled={starting}
          data-testid="grant-audio-button"
        >
          {starting ? 'Запрашиваем доступ…' : 'Разрешить доступ'}
        </button>
        <button
          type="button"
          className="btn btn-ghost"
          onClick={() => void enterFolderModeWithPicker()}
          disabled={starting}
          data-testid="pick-folders-permission"
        >
          <Icon name="folder" size={18} />
          Выбрать папки вручную
        </button>
        <button type="button" className="btn btn-ghost" onClick={() => void VolnaNative.openAppSettings()}>
          Настройки приложения
        </button>
      </div>
      <p className="m-permission-note">
        Если окно с запросом не появилось, откройте настройки приложения и включите разрешение «Музыка и аудио» вручную,
        затем вернитесь в «Волну». Для доступа только к выбранным папкам разрешение на всю память не требуется.
      </p>
    </div>
  );
}

export function ErrorScreen() {
  const scanError = useMobileStore((s) => s.scanError);
  const starting = useMobileStore((s) => s.starting);
  const init = useMobileStore((s) => s.init);

  return (
    <div className="m-fullscreen m-permission" data-testid="error-screen">
      <div className="m-permission-glow" aria-hidden="true" />
      <BrandMark size={72} className="brand-mark" />
      <h1 className="m-permission-title">Не удалось загрузить библиотеку</h1>
      <p className="m-permission-text">
        {scanError ?? 'Что-то пошло не так при чтении памяти телефона. Попробуйте ещё раз.'}
      </p>
      <div className="m-permission-actions">
        <button
          type="button"
          className="btn btn-primary"
          onClick={() => void init()}
          disabled={starting}
        >
          {starting ? 'Загружаем…' : 'Повторить'}
        </button>
        <button type="button" className="btn btn-ghost" onClick={() => void VolnaNative.openAppSettings()}>
          Настройки приложения
        </button>
      </div>
      <p className="m-permission-note">
        Проверьте разрешение «Музыка и аудио» в настройках приложения или выберите папки с музыкой вручную и вернитесь в
        «Волну».
      </p>
    </div>
  );
}
