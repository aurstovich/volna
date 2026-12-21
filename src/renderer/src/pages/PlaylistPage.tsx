import { useEffect, useMemo, useRef, useState } from 'react';
import type { DragEvent, FormEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { formatDurationLong, formatTracksCount } from '@shared/format';
import { totalDuration } from '@shared/library';
import { useAppStore } from '../store';
import { useUiStore } from '../store/uiStore';
import { Modal } from '../components/Modals';
import { DropdownMenu } from '../components/DropdownMenu';
import { EmptyState } from '../components/EmptyState';
import { PlaylistCover } from '../components/PlaylistCover';
import { TrackRow } from '../components/TrackRow';
import { Icon } from '../components/icons';
import { coverCssVars } from '../lib/cover';

export function PlaylistPage() {
  const { playlistId } = useParams<{ playlistId: string }>();
  const navigate = useNavigate();
  const playlist = useAppStore((s) => s.user.playlists.find((p) => p.id === playlistId));
  const tracksById = useAppStore((s) => s.tracksById);
  const playTracks = useAppStore((s) => s.playTracks);
  const playShuffle = useAppStore((s) => s.playShuffle);
  const reorderPlaylist = useAppStore((s) => s.reorderPlaylist);
  const renamePlaylist = useAppStore((s) => s.renamePlaylist);
  const deletePlaylist = useAppStore((s) => s.deletePlaylist);
  const openTrackPicker = useUiStore((s) => s.openTrackPicker);
  const notify = useUiStore((s) => s.notify);

  const [renameOpen, setRenameOpen] = useState(false);
  const [nameDraft, setNameDraft] = useState('');
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [dragIndex, setDragIndex] = useState<number | null>(null);
  const [overIndex, setOverIndex] = useState<number | null>(null);
  const dragIndexRef = useRef<number | null>(null);

  useEffect(() => {
    setRenameOpen(false);
    setDeleteOpen(false);
    setDragIndex(null);
    setOverIndex(null);
    dragIndexRef.current = null;
  }, [playlistId]);

  useEffect(() => {
    if (!renameOpen && !deleteOpen) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.stopImmediatePropagation();
        setRenameOpen(false);
        setDeleteOpen(false);
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [renameOpen, deleteOpen]);

  const playlistTracks = useMemo(() => {
    if (!playlist) return [];
    return playlist.trackIds
      .map((id) => tracksById[id])
      .filter((t): t is NonNullable<typeof t> => Boolean(t));
  }, [playlist, tracksById]);

  if (!playlist) {
    return (
      <div className="page">
        <EmptyState
          icon="music"
          title="Плейлист не найден"
          text="Возможно, он был удалён. Загляните в свою музыку — там всегда можно собрать новый."
          actions={
            <Link to="/library" className="btn btn-primary">
              К моей музыке
            </Link>
          }
        />
      </div>
    );
  }

  const ids = playlistTracks.map((t) => t.id);
  const totalSeconds = totalDuration(playlistTracks);
  const validTrackIds = playlistTracks.map((t) => t.id);

  const openRename = () => {
    setNameDraft(playlist.name);
    setRenameOpen(true);
  };

  const handleRenameSubmit = (event: FormEvent) => {
    event.preventDefault();
    const trimmed = nameDraft.trim();
    if (!trimmed) return;
    renamePlaylist(playlist.id, trimmed);
    setRenameOpen(false);
    notify(`Плейлист переименован в «${trimmed}»`, 'success');
  };

  const handleDelete = () => {
    deletePlaylist(playlist.id);
    setDeleteOpen(false);
    notify(`Плейлист «${playlist.name}» удалён`, 'info');
    navigate('/library');
  };

  const handleDragStart = (index: number) => (event: DragEvent<HTMLSpanElement>) => {
    dragIndexRef.current = index;
    setDragIndex(index);
    event.dataTransfer.effectAllowed = 'move';
    event.dataTransfer.setData('text/plain', String(index));
  };

  const handleDragOver = (index: number) => (event: DragEvent<HTMLDivElement>) => {
    if (dragIndexRef.current === null) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = 'move';
    if (overIndex !== index) setOverIndex(index);
  };

  const handleDrop = (index: number) => (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    const rawFrom = dragIndexRef.current ?? Number(event.dataTransfer.getData('text/plain'));
    dragIndexRef.current = null;
    setDragIndex(null);
    setOverIndex(null);
    if (Number.isInteger(rawFrom) && rawFrom >= 0 && rawFrom !== index && rawFrom < validTrackIds.length) {
      reorderPlaylist(playlist.id, rawFrom, index);
    }
  };

  const handleDragEnd = () => {
    dragIndexRef.current = null;
    setDragIndex(null);
    setOverIndex(null);
  };

  return (
    <div className="page" style={coverCssVars(playlist.id)} data-testid="playlist-page">
      <div className="collection-header">
        <div className="collection-backdrop" />
        <div className="collection-cover">
          <PlaylistCover playlist={playlist} radius={18} />
        </div>
        <div className="collection-info">
          <div className="collection-eyebrow">
            <Icon name="music" size={14} />
            Плейлист
          </div>
          <h1 className="collection-title">{playlist.name}</h1>
          <div className="collection-meta">
            <span>{formatTracksCount(playlistTracks.length)}</span>
            {playlistTracks.length > 0 && (
              <>
                <span className="meta-dot" />
                <span>{formatDurationLong(totalSeconds)}</span>
              </>
            )}
          </div>
          <div className="collection-actions">
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => ids.length > 0 && playTracks(ids, ids[0])}
              disabled={ids.length === 0}
            >
              <Icon name="play" size={18} />
              Слушать
            </button>
            <button
              type="button"
              className="btn btn-glass"
              onClick={() => playShuffle(ids)}
              disabled={ids.length === 0}
            >
              <Icon name="shuffle" size={17} />
              Перемешать
            </button>
            <button type="button" className="btn btn-glass" onClick={() => openTrackPicker(playlist.id)}>
              <Icon name="list-plus" size={17} />
              Добавить треки
            </button>
            <DropdownMenu
              label="Действия с плейлистом"
              items={[
                { label: 'Переименовать', icon: 'pencil', onClick: openRename },
                { label: 'Удалить плейлист', icon: 'trash', onClick: () => setDeleteOpen(true), danger: true }
              ]}
            />
          </div>
        </div>
      </div>

      {playlistTracks.length === 0 ? (
        <EmptyState
          icon="music"
          title="В плейлисте пока нет треков"
          text="Добавьте музыку из библиотеки или через меню «…» у любого трека. Порядок треков можно менять перетаскиванием."
          actions={
            <>
              <button type="button" className="btn btn-primary" onClick={() => openTrackPicker(playlist.id)}>
                <Icon name="list-plus" size={17} />
                Добавить треки
              </button>
              <Link to="/library" className="btn btn-ghost">
                Перейти в библиотеку
              </Link>
            </>
          }
        />
      ) : (
        <>
          <div className="collection-toolbar">
            <span className="collection-toolbar-note">
              Перетаскивайте треки за ручку слева, чтобы изменить порядок
            </span>
          </div>
          <div className="track-list" data-testid="playlist-tracks">
            {playlistTracks.map((track, index) => (
              <TrackRow
                key={`${track.id}-${index}`}
                track={track}
                index={index}
                contextIds={validTrackIds}
                showAlbum
                playlistId={playlist.id}
                sortable
                dragging={dragIndex === index}
                dragOver={overIndex === index && dragIndex !== null && dragIndex !== index}
                onDragStart={handleDragStart(index)}
                onDragOver={handleDragOver(index)}
                onDrop={handleDrop(index)}
                onDragEnd={handleDragEnd}
              />
            ))}
          </div>
        </>
      )}

      {renameOpen && (
        <Modal
          title="Переименовать плейлист"
          onClose={() => setRenameOpen(false)}
          footer={
            <>
              <button type="button" className="btn btn-ghost" onClick={() => setRenameOpen(false)}>
                Отмена
              </button>
              <button type="submit" form="rename-playlist-form" className="btn btn-primary" disabled={!nameDraft.trim()}>
                Сохранить
              </button>
            </>
          }
        >
          <form id="rename-playlist-form" onSubmit={handleRenameSubmit}>
            <label className="field-label" htmlFor="rename-playlist-input">
              Название
            </label>
            <input
              id="rename-playlist-input"
              className="text-input"
              type="text"
              value={nameDraft}
              onChange={(event) => setNameDraft(event.target.value)}
              maxLength={80}
              autoFocus
              autoComplete="off"
            />
          </form>
        </Modal>
      )}

      {deleteOpen && (
        <Modal
          title="Удалить плейлист?"
          onClose={() => setDeleteOpen(false)}
          footer={
            <>
              <button type="button" className="btn btn-ghost" onClick={() => setDeleteOpen(false)}>
                Отмена
              </button>
              <button type="button" className="btn btn-danger" onClick={handleDelete}>
                <Icon name="trash" size={16} />
                Удалить плейлист
              </button>
            </>
          }
        >
          <div className="empty-text" style={{ padding: '2px 0 8px', maxWidth: 'none' }}>
            Плейлист «{playlist.name}» будет удалён. Треки останутся в библиотеке, а любимые отметки сохранятся.
          </div>
        </Modal>
      )}
    </div>
  );
}
