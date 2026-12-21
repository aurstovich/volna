import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAppStore } from '../store';
import { useUiStore } from '../store/uiStore';
import { Icon } from './icons';
import { cn } from '../lib/cn';

export function TrackContextMenu() {
  const navigate = useNavigate();
  const menu = useUiStore((s) => s.contextMenu);
  const closeMenu = useUiStore((s) => s.closeTrackMenu);
  const openAddToPlaylist = useUiStore((s) => s.openAddToPlaylist);
  const notify = useUiStore((s) => s.notify);

  const track = useAppStore((s) => (menu ? s.tracksById[menu.trackId] : undefined));
  const liked = useAppStore((s) => (menu ? s.user.likes.includes(menu.trackId) : false));
  const playlists = useAppStore((s) => s.user.playlists);

  const toggleLike = useAppStore((s) => s.toggleLike);
  const playTracks = useAppStore((s) => s.playTracks);
  const addToQueue = useAppStore((s) => s.addToQueue);
  const removeFromPlaylist = useAppStore((s) => s.removeFromPlaylist);

  const ref = useRef<HTMLDivElement>(null);
  const [position, setPosition] = useState({ left: menu?.x ?? 0, top: menu?.y ?? 0 });

  useLayoutEffect(() => {
    if (!menu) return;
    const rect = ref.current?.getBoundingClientRect();
    const width = rect?.width ?? 250;
    const height = rect?.height ?? 420;
    const left = Math.max(8, Math.min(menu.x, window.innerWidth - width - 8));
    const top = Math.max(8, Math.min(menu.y, window.innerHeight - height - 8));
    setPosition({ left, top });
  }, [menu]);

  useEffect(() => {
    if (!menu) return;
    const handlePointerDown = (event: MouseEvent) => {
      if (ref.current && !ref.current.contains(event.target as Node)) closeMenu();
    };
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.stopPropagation();
        closeMenu();
      }
    };
    const handleDismiss = () => closeMenu();
    window.addEventListener('mousedown', handlePointerDown, true);
    window.addEventListener('keydown', handleKey, true);
    window.addEventListener('resize', handleDismiss);
    window.addEventListener('blur', handleDismiss);
    document.getElementById('content-scroll')?.addEventListener('scroll', handleDismiss, { passive: true });
    return () => {
      window.removeEventListener('mousedown', handlePointerDown, true);
      window.removeEventListener('keydown', handleKey, true);
      window.removeEventListener('resize', handleDismiss);
      window.removeEventListener('blur', handleDismiss);
      document.getElementById('content-scroll')?.removeEventListener('scroll', handleDismiss);
    };
  }, [menu, closeMenu]);

  if (!menu || !track) return null;

  const contextIds = menu.contextIds && menu.contextIds.length > 0 ? menu.contextIds : [track.id];
  const playlist = menu.playlistId ? playlists.find((p) => p.id === menu.playlistId) : null;

  const run = (action: () => void) => {
    closeMenu();
    action();
  };

  return (
    <div
      ref={ref}
      className="context-menu"
      role="menu"
      style={{ left: position.left, top: position.top }}
      onContextMenu={(event) => event.preventDefault()}
      data-testid="track-context-menu"
    >
      <div className="context-label" title={`${track.title} — ${track.artist}`}>
        {track.title} — {track.artist}
      </div>
      <button
        type="button"
        className="context-item"
        role="menuitem"
        onClick={() => run(() => playTracks(contextIds, track.id))}
      >
        <Icon name="play" size={17} />
        Слушать
      </button>
      <button
        type="button"
        className="context-item"
        role="menuitem"
        onClick={() =>
          run(() => {
            addToQueue([track.id], 'next');
            notify(`Играет следующим: ${track.title}`, 'success');
          })
        }
      >
        <Icon name="skip-forward" size={17} />
        Играть следующим
      </button>
      <button
        type="button"
        className="context-item"
        role="menuitem"
        onClick={() =>
          run(() => {
            addToQueue([track.id], 'end');
            notify(`Добавлено в очередь: ${track.title}`, 'success');
          })
        }
      >
        <Icon name="queue" size={17} />
        В очередь
      </button>

      <div className="context-sep" />

      <button
        type="button"
        className="context-item"
        role="menuitem"
        onClick={() => run(() => toggleLike(track.id))}
      >
        <Icon name={liked ? 'heart-filled' : 'heart'} size={17} />
        {liked ? 'Убрать из любимых' : 'В любимые'}
      </button>
      <button
        type="button"
        className="context-item"
        role="menuitem"
        onClick={() => run(() => openAddToPlaylist(track.id))}
      >
        <Icon name="list-plus" size={17} />
        Добавить в плейлист
      </button>
      {playlist && (
        <button
          type="button"
          className="context-item danger"
          role="menuitem"
          onClick={() =>
            run(() => {
              removeFromPlaylist(playlist.id, track.id);
              notify(`Убрано из плейлиста «${playlist.name}»`, 'info');
            })
          }
        >
          <Icon name="x" size={17} />
          Убрать из плейлиста
        </button>
      )}

      <div className="context-sep" />

      <button
        type="button"
        className="context-item"
        role="menuitem"
        onClick={() => run(() => navigate(`/artist/${track.artistId}`))}
      >
        <Icon name="artist" size={17} />
        К исполнителю
      </button>
      <button
        type="button"
        className="context-item"
        role="menuitem"
        onClick={() => run(() => navigate(`/album/${track.albumId}`))}
      >
        <Icon name="disc" size={17} />
        К альбому
      </button>
      <button
        type="button"
        className={cn('context-item')}
        role="menuitem"
        onClick={() =>
          run(() => {
            void window.volna.showItemInFolder(track.id).then((ok) => {
              if (!ok) useUiStore.getState().notify('Не удалось найти файл на диске', 'error');
            });
          })
        }
      >
        <Icon name="folder" size={17} />
        Показать в Проводнике
      </button>
    </div>
  );
}
