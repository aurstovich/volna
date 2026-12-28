import { useEffect, useMemo, useState } from 'react';
import type { FormEvent, ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  formatAlbumCount,
  formatBytes,
  formatDurationLong,
  formatTracksCount,
  normalizeSearch,
  pluralize
} from '@shared/format';
import { totalDuration } from '@shared/library';
import { useAppStore } from '../store';
import { useUiStore } from '../store/uiStore';
import { CoverArt } from './CoverArt';
import { PlaylistCover } from './PlaylistCover';
import { Icon } from './icons';
import { albumCoverLabel } from '../lib/cover';

interface ModalProps {
  title: string;
  subtitle?: string;
  onClose: () => void;
  children: ReactNode;
  footer?: ReactNode;
  wide?: boolean;
}

export function Modal({ title, subtitle, onClose, children, footer, wide = false }: ModalProps) {
  return (
    <div
      className="modal-backdrop"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
      role="presentation"
    >
      <div className={`modal${wide ? ' modal-wide' : ''}`} role="dialog" aria-modal="true" aria-label={title}>
        <div className="modal-header">
          <div style={{ minWidth: 0 }}>
            <div className="modal-title">{title}</div>
            {subtitle && <div className="modal-subtitle">{subtitle}</div>}
          </div>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Закрыть" title="Закрыть">
            <Icon name="x" size={19} />
          </button>
        </div>
        <div className="modal-body">{children}</div>
        {footer && <div className="modal-footer">{footer}</div>}
      </div>
    </div>
  );
}

function CreatePlaylistModal() {
  const navigate = useNavigate();
  const request = useUiStore((s) => s.createPlaylistRequest);
  const close = useUiStore((s) => s.closeCreatePlaylist);
  const notify = useUiStore((s) => s.notify);
  const createPlaylist = useAppStore((s) => s.createPlaylist);
  const addToPlaylist = useAppStore((s) => s.addToPlaylist);
  const [name, setName] = useState('');

  useEffect(() => {
    if (request) setName('');
  }, [request]);

  if (!request) return null;

  const pending = request.pendingTrackIds ?? [];

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    const trimmed = name.trim();
    if (!trimmed) return;
    const id = createPlaylist(trimmed, pending);
    request.afterCreate?.(id);
    if (pending.length > 0) {
      addToPlaylist(id, pending);
      notify(`Трек добавлен в новый плейлист «${trimmed}»`, 'success');
    } else {
      notify(`Плейлист «${trimmed}» создан`, 'success');
    }
    close();
    if (request.openAfter) navigate(`/playlist/${id}`);
  };

  return (
    <Modal
      title="Новый плейлист"
      subtitle={pending.length > 0 ? 'Трек автоматически добавится в него' : 'Соберите подборку под настроение'}
      onClose={close}
      footer={
        <>
          <button type="button" className="btn btn-ghost" onClick={close}>
            Отмена
          </button>
          <button type="submit" form="create-playlist-form" className="btn btn-primary" disabled={!name.trim()}>
            Создать
          </button>
        </>
      }
    >
      <form id="create-playlist-form" onSubmit={handleSubmit}>
        <label className="field-label" htmlFor="playlist-name-input">
          Название
        </label>
        <input
          id="playlist-name-input"
          className="text-input"
          type="text"
          value={name}
          onChange={(event) => setName(event.target.value)}
          placeholder="Например, «Для дороги»"
          maxLength={80}
          autoFocus
          autoComplete="off"
        />
      </form>
    </Modal>
  );
}

function AddToPlaylistModal() {
  const trackId = useUiStore((s) => s.addToPlaylistTrackId);
  const close = useUiStore((s) => s.closeAddToPlaylist);
  const openCreate = useUiStore((s) => s.openCreatePlaylist);
  const notify = useUiStore((s) => s.notify);

  const track = useAppStore((s) => (trackId ? s.tracksById[trackId] : undefined));
  const playlists = useAppStore((s) => s.user.playlists);
  const addToPlaylist = useAppStore((s) => s.addToPlaylist);

  if (!trackId || !track) return null;

  const handleAdd = (playlistId: string, playlistName: string) => {
    const count = addToPlaylist(playlistId, [trackId]);
    if (count > 0) notify(`Добавлено в плейлист «${playlistName}»`, 'success');
    close();
  };

  const handleCreate = () => {
    const id = trackId;
    openCreate({
      pendingTrackIds: [id],
      afterCreate: (playlistId) => {
        addToPlaylist(playlistId, [id]);
      }
    });
    close();
  };

  return (
    <Modal
      title="Добавить в плейлист"
      subtitle={`${track.title} — ${track.artist}`}
      onClose={close}
      footer={
        <button type="button" className="btn btn-ghost" onClick={close}>
          Закрыть
        </button>
      }
    >
      <div className="modal-list">
        {playlists.length === 0 && (
          <div className="empty-text" style={{ padding: '6px 2px 12px' }}>
            У вас пока нет плейлистов. Создайте первый — трек сразу окажется в нём.
          </div>
        )}
        {playlists.map((playlist) => {
          const already = playlist.trackIds.includes(trackId);
          return (
            <button
              key={playlist.id}
              type="button"
              className="modal-list-row"
              disabled={already}
              onClick={() => handleAdd(playlist.id, playlist.name)}
            >
              <div className="modal-list-cover">
                <PlaylistCover playlist={playlist} radius={10} />
              </div>
              <div className="modal-list-info">
                <div className="modal-list-title">{playlist.name}</div>
                <div className="modal-list-sub">{formatTracksCount(playlist.trackIds.length)}</div>
              </div>
              <span className="modal-list-action">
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
        <div className="modal-divider" />
        <button type="button" className="modal-list-row" onClick={handleCreate}>
          <div
            className="modal-list-cover"
            style={{ display: 'grid', placeItems: 'center', background: 'rgba(255,219,77,.12)', color: 'var(--accent)' }}
          >
            <Icon name="plus" size={20} />
          </div>
          <div className="modal-list-info">
            <div className="modal-list-title">Новый плейлист</div>
            <div className="modal-list-sub">Создать плейлист с этим треком</div>
          </div>
        </button>
      </div>
    </Modal>
  );
}

function TrackPickerModal() {
  const playlistId = useUiStore((s) => s.trackPickerPlaylistId);
  const close = useUiStore((s) => s.closeTrackPicker);
  const playlist = useAppStore((s) => s.user.playlists.find((p) => p.id === playlistId));
  const tracks = useAppStore((s) => s.library?.tracks ?? []);
  const albumsById = useAppStore((s) => s.albumsById);
  const customCovers = useAppStore((s) => s.user.customCovers);
  const addToPlaylist = useAppStore((s) => s.addToPlaylist);
  const [query, setQuery] = useState('');
  const [addedCount, setAddedCount] = useState(0);

  useEffect(() => {
    if (playlistId) {
      setQuery('');
      setAddedCount(0);
    }
  }, [playlistId]);

  const existing = useMemo(() => new Set(playlist?.trackIds ?? []), [playlist?.trackIds]);

  const candidates = useMemo(() => {
    const q = normalizeSearch(query);
    return tracks
      .filter((track) => !existing.has(track.id))
      .filter((track) => {
        if (!q) return true;
        return normalizeSearch(`${track.title} ${track.artist} ${track.album}`).includes(q);
      })
      .sort((a, b) => a.artist.localeCompare(b.artist, 'ru') || a.title.localeCompare(b.title, 'ru'));
  }, [tracks, existing, query]);

  if (!playlistId || !playlist) return null;

  const handleAdd = (trackId: string) => {
    const added = addToPlaylist(playlist.id, [trackId]);
    if (added > 0) setAddedCount((count) => count + 1);
  };

  return (
    <Modal
      title="Добавить треки"
      subtitle={`В плейлист «${playlist.name}»${addedCount > 0 ? ` · добавлено: ${addedCount}` : ''}`}
      onClose={close}
      wide
      footer={
        <button type="button" className="btn btn-primary" onClick={close}>
          Готово
        </button>
      }
    >
      <input
        className="text-input"
        type="text"
        value={query}
        onChange={(event) => setQuery(event.target.value)}
        placeholder="Найти трек, исполнителя или альбом…"
        autoFocus
        autoComplete="off"
        style={{ marginBottom: 12 }}
      />
      <div className="modal-list">
        {candidates.length === 0 ? (
          <div className="empty-text" style={{ padding: '18px 2px' }}>
            {tracks.length === existing.size
              ? 'Все треки библиотеки уже в этом плейлисте.'
              : 'Ничего не нашлось. Попробуйте другой запрос.'}
          </div>
        ) : (
          candidates.map((track) => {
            const album = albumsById[track.albumId];
            const cover = customCovers[track.albumId] ?? album?.coverKey ?? track.coverKey;
            return (
              <button
                key={track.id}
                type="button"
                className="modal-list-row"
                onClick={() => handleAdd(track.id)}
                title="Добавить в плейлист"
              >
                <div className="modal-list-cover">
                  <CoverArt
                    seed={track.albumId}
                    label={album ? albumCoverLabel(album) : track.album}
                    coverKey={cover}
                    radius={10}
                  />
                </div>
                <div className="modal-list-info">
                  <div className="modal-list-title">{track.title}</div>
                  <div className="modal-list-sub">
                    {track.artist} · {track.album}
                  </div>
                </div>
                <span className="modal-list-action">
                  <Icon name="plus" size={16} />
                  Добавить
                </span>
              </button>
            );
          })
        )}
      </div>
    </Modal>
  );
}

function SettingsModal() {
  const open = useUiStore((s) => s.settingsOpen);
  const setOpen = useUiStore((s) => s.setSettingsOpen);
  const notify = useUiStore((s) => s.notify);

  const settings = useAppStore((s) => s.settings);
  const scan = useAppStore((s) => s.scan);
  const library = useAppStore((s) => s.library);
  const dataDir = useAppStore((s) => s.dataDir);
  const appVersion = useAppStore((s) => s.appVersion);
  const addFolder = useAppStore((s) => s.addFolder);
  const removeFolder = useAppStore((s) => s.removeFolder);
  const rescan = useAppStore((s) => s.rescan);

  if (!open) return null;

  const trackCount = library?.tracks.length ?? 0;
  const totalSeconds = totalDuration(library?.tracks ?? []);
  const totalBytes = (library?.tracks ?? []).reduce((sum, track) => sum + track.size, 0);

  const handleAddFolder = async () => {
    const folder = await window.volna.pickFolder();
    if (!folder) return;
    if (settings.folders.some((f) => f.toLowerCase() === folder.toLowerCase())) {
      notify('Эта папка уже добавлена', 'info');
      return;
    }
    const ok = await addFolder(folder);
    if (ok) notify('Папка добавлена — обновляем библиотеку…', 'success');
  };

  const handleRemoveFolder = async (folder: string) => {
    await removeFolder(folder);
    notify('Папка убрана из библиотеки', 'info');
  };

  const handleRescan = async () => {
    await rescan(true);
    const currentScan = useAppStore.getState().scan;
    if (currentScan.phase === 'error') {
      notify(currentScan.error ?? 'Не удалось обновить библиотеку', 'error');
    } else if (useAppStore.getState().library?.incomplete) {
      notify('Библиотека обновлена частично: часть папок недоступна, треки из них сохранены', 'error');
    } else {
      const count = useAppStore.getState().library?.tracks.length ?? 0;
      notify(`Библиотека обновлена: ${formatTracksCount(count)}`, 'success');
    }
  };

  return (
    <Modal
      title="Настройки"
      onClose={() => setOpen(false)}
      wide
      footer={
        <button type="button" className="btn btn-primary" onClick={() => setOpen(false)}>
          Готово
        </button>
      }
    >
      <section className="settings-section">
        <div className="settings-section-title">
          <Icon name="folder" size={17} />
          Музыкальные папки
        </div>
        <div className="settings-hint">
          Все аудиофайлы из этих папок попадают в библиотеку. Новые файлы подхватываются автоматически.
        </div>
        {settings.folders.length === 0 ? (
          <div className="empty-text" style={{ padding: '6px 0 12px' }}>
            Папок пока нет. Добавьте папку с музыкой, чтобы наполнить библиотеку.
          </div>
        ) : (
          settings.folders.map((folder) => (
            <div className="folder-row" key={folder}>
              <Icon name="folder" size={18} className="folder-row-icon" />
              <span className="folder-path">{folder}</span>
              <button
                type="button"
                className="icon-btn"
                onClick={() => void handleRemoveFolder(folder)}
                aria-label={`Убрать папку ${folder}`}
                title="Убрать папку из библиотеки"
              >
                <Icon name="trash" size={17} />
              </button>
            </div>
          ))
        )}
        <div className="settings-actions-row">
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => void handleAddFolder()}>
            <Icon name="folder-plus" size={17} />
            Добавить папку
          </button>
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={() => void handleRescan()}
            disabled={scan.active || settings.folders.length === 0}
          >
            {scan.active ? <span className="spinner light" /> : <Icon name="refresh" size={16} />}
            {scan.active ? 'Сканируем…' : 'Пересканировать'}
          </button>
        </div>
        {scan.phase === 'error' && scan.error && (
          <div className="startup-error" style={{ marginTop: 12 }}>
            {scan.error}
          </div>
        )}
      </section>

      <section className="settings-section">
        <div className="settings-section-title">
          <Icon name="library" size={17} />
          Библиотека
        </div>
        <div className="about-row">
          <span>Треков</span>
          <strong>{trackCount}</strong>
        </div>
        <div className="about-row">
          <span>Альбомов</span>
          <strong>{formatAlbumCount(library?.albums.length ?? 0)}</strong>
        </div>
        <div className="about-row">
          <span>Исполнителей</span>
          <strong>
            {library?.artists.length ?? 0}{' '}
            {pluralize(library?.artists.length ?? 0, ['исполнитель', 'исполнителя', 'исполнителей'])}
          </strong>
        </div>
        <div className="about-row">
          <span>Общая длительность</span>
          <strong>{formatDurationLong(totalSeconds)}</strong>
        </div>
        <div className="about-row">
          <span>Занято на диске</span>
          <strong>{formatBytes(totalBytes)}</strong>
        </div>
        {library && library.errors.length > 0 && (
          <div className="startup-error" style={{ marginTop: 10 }}>
            Не удалось прочитать {library.errors.length} файл(ов). Подробности в консоли приложения.
          </div>
        )}
      </section>

      <section className="settings-section">
        <div className="settings-section-title">
          <Icon name="info" size={17} />
          Данные приложения
        </div>
        <div className="settings-hint">
          Плейлисты, лайки, очередь и кэш обложек хранятся здесь. Музыка остаётся в выбранных папках и не копируется повторно.
        </div>
        <div className="data-path">{dataDir}</div>
        <div className="settings-actions-row">
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => void window.volna.openDataFolder()}>
            <Icon name="folder" size={16} />
            Открыть папку данных
          </button>
        </div>
      </section>

      <section className="settings-section">
        <div className="settings-section-title">О приложении</div>
        <div className="about-row">
          <span>Волна — локальный музыкальный плеер</span>
          <strong>Версия {appVersion || '1.0.0'}</strong>
        </div>
        <div className="settings-hint" style={{ marginBottom: 0 }}>
          Работает полностью офлайн: без аккаунтов, рекламы и сети. Горячие клавиши: Space — пауза, ←/→ — ±5 с, Ctrl+←/→ —
          трек, M — звук, L — лайк, Ctrl+K — поиск, Esc — закрыть.
        </div>
      </section>
    </Modal>
  );
}

export function Modals() {
  return (
    <>
      <CreatePlaylistModal />
      <AddToPlaylistModal />
      <TrackPickerModal />
      <SettingsModal />
    </>
  );
}
