import { useEffect, useMemo, useState } from 'react';
import { formatDurationLong, formatTracksCount, normalizeSearch, pluralize } from '@shared/format';
import { totalDuration } from '@shared/library';
import type { Playlist, Track } from '@shared/types';
import { CoverArt } from '@renderer/components/CoverArt';
import { Icon } from '@renderer/components/icons';
import { albumCoverLabel } from '@renderer/lib/cover';
import { cn } from '@renderer/lib/cn';
import { useMobileStore } from './store';
import { MobileEmpty, TrackRow } from './components';

export function PlaylistCoverMobile({
  playlist,
  radius = 14
}: {
  playlist: Playlist;
  radius?: number | string;
}) {
  const tracksById = useMobileStore((s) => s.tracksById);
  const trackCovers = useMobileStore((s) => s.trackCovers);
  const ids = playlist.trackIds.slice(0, 4);

  if (ids.length === 0) {
    return (
      <div className="m-pl-cover" style={{ borderRadius: radius }}>
        <CoverArt seed={playlist.id} label={playlist.name} radius={0} />
      </div>
    );
  }

  const tiles = Array.from({ length: 4 }, (_, index) => {
    const track = ids[index] ? tracksById[ids[index]] : undefined;
    if (track) {
      return {
        key: `${playlist.id}-${index}-${track.id}`,
        seed: track.albumId,
        label: track.album,
        src: trackCovers[track.id] ?? null
      };
    }
    return {
      key: `${playlist.id}-fill-${index}`,
      seed: `${playlist.id}:fill:${index}`,
      label: playlist.name,
      src: null
    };
  });

  return (
    <div className="m-pl-cover m-pl-mosaic" style={{ borderRadius: radius }}>
      {tiles.map((tile) => (
        <CoverArt key={tile.key} seed={tile.seed} label={tile.label} src={tile.src} radius={0} />
      ))}
    </div>
  );
}

/** Horizontal shelf card used on the Home screen. */
export function PlaylistShelfCard({ playlist }: { playlist: Playlist }) {
  const openPlaylist = useMobileStore((s) => s.openPlaylist);

  return (
    <button
      type="button"
      className="m-album m-pl-shelf-card"
      onClick={() => openPlaylist(playlist.id)}
      aria-label={`Открыть плейлист «${playlist.name}»`}
    >
      <div className="m-album-cover">
        <PlaylistCoverMobile playlist={playlist} radius={14} />
      </div>
      <div className="m-album-title">{playlist.name}</div>
      <div className="m-album-sub">Плейлист</div>
      <div className="m-album-meta">{formatTracksCount(playlist.trackIds.length)}</div>
    </button>
  );
}

export function PlaylistsScreen() {
  const playlists = useMobileStore((s) => s.playlists);
  const selectedPlaylistId = useMobileStore((s) => s.selectedPlaylistId);
  const tracksById = useMobileStore((s) => s.tracksById);
  const openPlaylist = useMobileStore((s) => s.openPlaylist);
  const closePlaylist = useMobileStore((s) => s.closePlaylist);
  const openPlaylistEditor = useMobileStore((s) => s.openPlaylistEditor);
  const openTrackPicker = useMobileStore((s) => s.openTrackPicker);
  const setConfirmDeletePlaylistId = useMobileStore((s) => s.setConfirmDeletePlaylistId);
  const playTracks = useMobileStore((s) => s.playTracks);
  const playShuffle = useMobileStore((s) => s.playShuffle);

  const playlist = selectedPlaylistId ? playlists.find((item) => item.id === selectedPlaylistId) : undefined;

  useEffect(() => {
    const container = document.getElementById('m-scroll');
    if (container) container.scrollTo({ top: 0 });
  }, [selectedPlaylistId]);

  const playlistTracks = useMemo(() => {
    if (!playlist) return [];
    return playlist.trackIds
      .map((id) => tracksById[id])
      .filter((track): track is Track => Boolean(track));
  }, [playlist, tracksById]);

  if (playlist) {
    const ids = playlistTracks.map((track) => track.id);
    const seconds = totalDuration(playlistTracks);

    return (
      <div className="m-screen" data-testid="playlist-detail">
        <div className="m-pl-top">
          <button
            type="button"
            className="m-header-btn"
            onClick={closePlaylist}
            aria-label="Назад к плейлистам"
            data-testid="playlist-back"
          >
            <Icon name="arrow-left" size={20} />
          </button>
          <span className="m-pl-top-label">Плейлист</span>
          <div className="m-pl-top-actions">
            <button
              type="button"
              className="m-header-btn"
              onClick={() => openPlaylistEditor({ mode: 'rename', playlistId: playlist.id })}
              aria-label="Переименовать плейлист"
              data-testid="playlist-rename"
            >
              <Icon name="pencil" size={18} />
            </button>
            <button
              type="button"
              className="m-header-btn"
              onClick={() => setConfirmDeletePlaylistId(playlist.id)}
              aria-label="Удалить плейлист"
              data-testid="playlist-delete"
            >
              <Icon name="trash" size={18} />
            </button>
          </div>
        </div>

        <div className="m-pl-hero">
          <div className="m-pl-hero-cover">
            <PlaylistCoverMobile playlist={playlist} radius={22} />
          </div>
          <h1 className="m-pl-title" data-testid="playlist-title">
            {playlist.name}
          </h1>
          <div className="m-pl-meta">
            {formatTracksCount(playlistTracks.length)}
            {playlistTracks.length > 0 ? ` · ${formatDurationLong(seconds)}` : ''}
          </div>
          <div className="m-pl-actions">
            <button
              type="button"
              className="btn btn-primary btn-sm"
              disabled={ids.length === 0}
              onClick={() => ids.length > 0 && playTracks(ids, ids[0])}
            >
              <Icon name="play" size={16} />
              Слушать
            </button>
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              disabled={ids.length === 0}
              onClick={() => playShuffle(ids)}
            >
              <Icon name="shuffle" size={16} />
              Перемешать
            </button>
            <button
              type="button"
              className="m-pl-add"
              onClick={() => openTrackPicker(playlist.id)}
              aria-label="Добавить треки"
              data-testid="playlist-add-tracks"
            >
              <Icon name="list-plus" size={20} />
            </button>
          </div>
        </div>

        {playlistTracks.length === 0 ? (
          <MobileEmpty
            icon="music"
            title="В плейлисте пока нет треков"
            text="Добавьте музыку из библиотеки — нажмите «+» или кнопку ниже. Порядок треков можно менять в меню ⋯ у трека."
            actionLabel="Добавить треки"
            onAction={() => openTrackPicker(playlist.id)}
          />
        ) : (
          <>
            <div className="m-pl-hint">Порядок треков меняется в меню ⋯ у трека</div>
            <div className="m-tracks" data-testid="playlist-tracks">
              {playlistTracks.map((track) => (
                <TrackRow
                  key={track.id}
                  track={track}
                  contextIds={ids}
                  playlistId={playlist.id}
                />
              ))}
            </div>
          </>
        )}
      </div>
    );
  }

  return (
    <div className="m-screen" data-testid="playlists-screen">
      <div className="m-screen-head">
        <div>
          <h1 className="m-title">Плейлисты</h1>
          <p className="m-subtitle">
            {playlists.length > 0
              ? `${playlists.length} ${pluralize(playlists.length, ['плейлист', 'плейлиста', 'плейлистов'])} в вашей коллекции`
              : 'Соберите подборки под настроение'}
          </p>
        </div>
      </div>

      {playlists.length === 0 ? (
        <MobileEmpty
          icon="queue"
          title="Плейлистов пока нет"
          text="Создайте первую подборку, добавьте треки из библиотеки, а порядок при желании меняйте в меню ⋯ у трека."
          actionLabel="Новый плейлист"
          onAction={() => openPlaylistEditor({ mode: 'create', openAfterCreate: true })}
        />
      ) : (
        <>
          <div className="m-actions-row">
            <button
              type="button"
              className="btn btn-primary btn-sm"
              onClick={() => openPlaylistEditor({ mode: 'create', openAfterCreate: true })}
              data-testid="new-playlist-button"
            >
              <Icon name="plus" size={16} />
              Новый плейлист
            </button>
          </div>
          <div className="m-pl-list" data-testid="playlists-list">
            {playlists.map((item) => {
              const itemTracks = item.trackIds
                .map((id) => tracksById[id])
                .filter((track): track is Track => Boolean(track));
              return (
                <button
                  key={item.id}
                  type="button"
                  className="m-pl-row"
                  onClick={() => openPlaylist(item.id)}
                  data-testid={`playlist-row-${item.id}`}
                >
                  <div className="m-pl-row-cover">
                    <PlaylistCoverMobile playlist={item} radius={16} />
                  </div>
                  <div className="m-pl-row-info">
                    <div className="m-pl-row-title">{item.name}</div>
                    <div className="m-pl-row-meta">
                      {formatTracksCount(itemTracks.length)}
                      {itemTracks.length > 0 ? ` · ${formatDurationLong(totalDuration(itemTracks))}` : ''}
                    </div>
                    <div className="m-pl-row-sub">Плейлист</div>
                  </div>
                  <Icon name="chevron-right" size={18} className="m-pl-row-chevron" />
                </button>
              );
            })}
          </div>
        </>
      )}
    </div>
  );
}

export function PlaylistEditorSheet() {
  const editor = useMobileStore((s) => s.playlistEditor);
  const close = useMobileStore((s) => s.closePlaylistEditor);
  const createPlaylist = useMobileStore((s) => s.createPlaylist);
  const renamePlaylist = useMobileStore((s) => s.renamePlaylist);
  const openPlaylist = useMobileStore((s) => s.openPlaylist);
  const notify = useMobileStore((s) => s.notify);
  const [name, setName] = useState('');

  useEffect(() => {
    if (!editor) return;
    if (editor.mode === 'rename' && editor.playlistId) {
      const existing = useMobileStore.getState().playlists.find((p) => p.id === editor.playlistId);
      setName(existing?.name ?? '');
    } else {
      setName('');
    }
  }, [editor]);

  if (!editor) return null;

  const isRename = editor.mode === 'rename';
  const pending = editor.pendingTrackIds ?? [];

  const submit = () => {
    const trimmed = name.trim();
    if (!trimmed) return;
    if (isRename && editor.playlistId) {
      renamePlaylist(editor.playlistId, trimmed);
      notify(`Плейлист переименован в «${trimmed}»`, 'success');
      close();
      return;
    }
    const id = createPlaylist(trimmed, pending);
    if (pending.length > 0) {
      notify(`Трек добавлен в новый плейлист «${trimmed}»`, 'success');
    } else {
      notify(`Плейлист «${trimmed}» создан`, 'success');
    }
    close();
    if (editor.openAfterCreate) openPlaylist(id);
  };

  return (
    <div
      className="m-sheet-backdrop"
      onClick={close}
      data-testid="playlist-editor"
      role="presentation"
    >
      <div className="m-sheet" onClick={(event) => event.stopPropagation()} role="dialog" aria-modal="true">
        <div className="m-sheet-handle" aria-hidden="true" />
        <div className="m-editor-head">
          <div className="m-editor-title">{isRename ? 'Переименовать плейлист' : 'Новый плейлист'}</div>
          <div className="m-editor-sub">
            {pending.length > 0 ? 'Трек сразу добавится в него' : isRename ? 'Введите новое название' : 'Соберите подборку под настроение'}
          </div>
        </div>
        <form
          onSubmit={(event) => {
            event.preventDefault();
            submit();
          }}
        >
          <input
            className="m-input"
            type="text"
            value={name}
            onChange={(event) => setName(event.target.value)}
            placeholder="Например, «Для дороги»"
            maxLength={80}
            autoFocus
            autoComplete="off"
            data-testid="playlist-name-input"
          />
          <div className="m-editor-actions">
            <button type="button" className="btn btn-ghost" onClick={close}>
              Отмена
            </button>
            <button type="submit" className="btn btn-primary" disabled={!name.trim()} data-testid="playlist-save">
              {isRename ? 'Сохранить' : 'Создать'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

export function AddToPlaylistSheet() {
  const trackId = useMobileStore((s) => s.addToPlaylistTrackId);
  const tracksById = useMobileStore((s) => s.tracksById);
  const albumsById = useMobileStore((s) => s.albumsById);
  const trackCovers = useMobileStore((s) => s.trackCovers);
  const playlists = useMobileStore((s) => s.playlists);
  const close = useMobileStore((s) => s.closeAddToPlaylist);
  const addToPlaylist = useMobileStore((s) => s.addToPlaylist);
  const openEditor = useMobileStore((s) => s.openPlaylistEditor);
  const notify = useMobileStore((s) => s.notify);

  if (!trackId) return null;
  const track = tracksById[trackId];
  if (!track) return null;
  const album = albumsById[track.albumId];

  const handleAdd = (playlist: Playlist) => {
    const added = addToPlaylist(playlist.id, [trackId]);
    if (added > 0) notify(`Добавлено в плейлист «${playlist.name}»`, 'success');
    close();
  };

  return (
    <div
      className="m-sheet-backdrop"
      onClick={close}
      data-testid="add-to-playlist-sheet"
      role="presentation"
    >
      <div className="m-sheet" onClick={(event) => event.stopPropagation()} role="dialog" aria-modal="true">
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
        <div className="m-pick-sheet-label">Добавить в плейлист</div>
        {playlists.length === 0 && (
          <div className="m-sheet-empty">
            У вас пока нет плейлистов. Создайте первый — трек сразу окажется в нём.
          </div>
        )}
        <div className="m-pl-pick-list">
          {playlists.map((playlist) => {
            const already = playlist.trackIds.includes(trackId);
            return (
              <button
                key={playlist.id}
                type="button"
                className="m-pl-pick-row"
                disabled={already}
                onClick={() => handleAdd(playlist)}
                data-testid={`add-to-playlist-${playlist.id}`}
              >
                <div className="m-pl-pick-cover">
                  <PlaylistCoverMobile playlist={playlist} radius={10} />
                </div>
                <div className="m-pl-pick-info">
                  <div className="m-pl-pick-title">{playlist.name}</div>
                  <div className="m-pl-pick-sub">{formatTracksCount(playlist.trackIds.length)}</div>
                </div>
                <span className="m-pl-pick-action">
                  {already ? (
                    <>
                      <Icon name="check" size={16} />
                      Уже в плейлисте
                    </>
                  ) : (
                    <>
                      <Icon name="plus" size={16} />
                      Добавить
                    </>
                  )}
                </span>
              </button>
            );
          })}
        </div>
        <div className="m-sheet-sep" />
        <button
          type="button"
          className="m-sheet-item"
          onClick={() => openEditor({ mode: 'create', pendingTrackIds: [trackId], openAfterCreate: false })}
          data-testid="new-playlist-from-track"
        >
          <span className="m-pick-new-icon">
            <Icon name="plus" size={18} />
          </span>
          Новый плейлист
        </button>
      </div>
    </div>
  );
}

export function TrackPickerSheet() {
  const playlistId = useMobileStore((s) => s.trackPickerPlaylistId);
  const playlist = useMobileStore((s) => (playlistId ? s.playlists.find((p) => p.id === playlistId) : undefined));
  const tracks = useMobileStore((s) => s.tracks);
  const albumsById = useMobileStore((s) => s.albumsById);
  const trackCovers = useMobileStore((s) => s.trackCovers);
  const close = useMobileStore((s) => s.closeTrackPicker);
  const addToPlaylist = useMobileStore((s) => s.addToPlaylist);
  const removeFromPlaylist = useMobileStore((s) => s.removeFromPlaylist);
  const [query, setQuery] = useState('');

  useEffect(() => {
    if (playlistId) setQuery('');
  }, [playlistId]);

  const candidates = useMemo(() => {
    const q = normalizeSearch(query);
    return tracks
      .filter((track) => {
        if (!q) return true;
        return normalizeSearch(`${track.title} ${track.artist} ${track.album}`).includes(q);
      })
      .sort((a, b) => a.artist.localeCompare(b.artist, 'ru') || a.title.localeCompare(b.title, 'ru'));
  }, [tracks, query]);

  if (!playlistId || !playlist) return null;

  const inPlaylist = new Set(playlist.trackIds);

  const toggle = (trackId: string) => {
    if (inPlaylist.has(trackId)) removeFromPlaylist(playlist.id, trackId);
    else addToPlaylist(playlist.id, [trackId]);
  };

  return (
    <div className="m-picker" onClick={close} data-testid="track-picker" role="presentation">
      <div className="m-picker-panel" onClick={(event) => event.stopPropagation()} role="dialog" aria-modal="true">
        <div className="m-picker-head">
          <div style={{ minWidth: 0 }}>
            <div className="m-picker-title">Добавить треки</div>
            <div className="m-picker-sub">
              В плейлист «{playlist.name}» · {formatTracksCount(playlist.trackIds.length)}
            </div>
          </div>
          <button type="button" className="m-header-btn" onClick={close} aria-label="Закрыть">
            <Icon name="x" size={20} />
          </button>
        </div>
        <div className="m-picker-search">
          <div className="m-search-bar">
            <Icon name="search" size={18} />
            <input
              className="m-search-input"
              type="text"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Найти трек, исполнителя или альбом…"
              autoComplete="off"
              autoCorrect="off"
              spellCheck={false}
              data-testid="picker-search"
            />
            {query && (
              <button type="button" className="m-search-clear" onClick={() => setQuery('')} aria-label="Очистить">
                <Icon name="x" size={15} />
              </button>
            )}
          </div>
        </div>
        <div className="m-picker-list">
          {candidates.length === 0 ? (
            <div className="m-picker-empty">Ничего не нашлось. Попробуйте другой запрос.</div>
          ) : (
            candidates.map((track) => {
              const selected = inPlaylist.has(track.id);
              const album = albumsById[track.albumId];
              return (
                <button
                  key={track.id}
                  type="button"
                  className={cn('m-picker-row', selected && 'selected')}
                  onClick={() => toggle(track.id)}
                  aria-pressed={selected}
                  data-testid="picker-row"
                >
                  <div className="m-picker-cover">
                    <CoverArt
                      seed={track.albumId}
                      label={album ? albumCoverLabel(album) : track.album}
                      src={trackCovers[track.id]}
                      radius={10}
                    />
                  </div>
                  <div className="m-picker-info">
                    <div className="m-picker-name">{track.title}</div>
                    <div className="m-picker-artist">
                      {track.artist} · {track.album}
                    </div>
                  </div>
                  <span className="m-picker-check">
                    {selected ? <Icon name="check" size={18} /> : <Icon name="plus" size={18} />}
                  </span>
                </button>
              );
            })
          )}
        </div>
        <div className="m-picker-foot">
          <button type="button" className="btn btn-primary" onClick={close} data-testid="picker-done">
            Готово
          </button>
        </div>
      </div>
    </div>
  );
}

export function ConfirmDeleteSheet() {
  const playlistId = useMobileStore((s) => s.confirmDeletePlaylistId);
  const playlist = useMobileStore((s) => (playlistId ? s.playlists.find((p) => p.id === playlistId) : undefined));
  const setConfirm = useMobileStore((s) => s.setConfirmDeletePlaylistId);
  const deletePlaylist = useMobileStore((s) => s.deletePlaylist);
  const notify = useMobileStore((s) => s.notify);

  if (!playlistId || !playlist) return null;

  return (
    <div
      className="m-sheet-backdrop"
      onClick={() => setConfirm(null)}
      data-testid="confirm-delete"
      role="presentation"
    >
      <div className="m-sheet m-confirm" onClick={(event) => event.stopPropagation()} role="alertdialog" aria-modal="true">
        <div className="m-sheet-handle" aria-hidden="true" />
        <div className="m-confirm-title">Удалить плейлист?</div>
        <div className="m-confirm-text">
          Плейлист «{playlist.name}» будет удалён. Треки останутся в библиотеке, любимые отметки сохранятся.
        </div>
        <div className="m-confirm-actions">
          <button type="button" className="btn btn-ghost" onClick={() => setConfirm(null)}>
            Отмена
          </button>
          <button
            type="button"
            className="btn btn-danger"
            onClick={() => {
              deletePlaylist(playlist.id);
              notify(`Плейлист «${playlist.name}» удалён`, 'info');
            }}
            data-testid="confirm-delete-button"
          >
            <Icon name="trash" size={16} />
            Удалить
          </button>
        </div>
      </div>
    </div>
  );
}
