import { Link, useParams } from 'react-router-dom';
import { formatDurationLong, formatTracksCount } from '@shared/format';
import { totalDuration } from '@shared/library';
import { useAppStore } from '../store';
import { useUiStore } from '../store/uiStore';
import { CoverArt } from '../components/CoverArt';
import { DropdownMenu } from '../components/DropdownMenu';
import { EmptyState } from '../components/EmptyState';
import { TrackRow } from '../components/TrackRow';
import { Icon } from '../components/icons';
import { albumCoverLabel, coverCssVars } from '../lib/cover';

export function AlbumPage() {
  const { albumId } = useParams<{ albumId: string }>();
  const album = useAppStore((s) => (albumId ? s.albumsById[albumId] : undefined));
  const tracksById = useAppStore((s) => s.tracksById);
  const customCovers = useAppStore((s) => s.user.customCovers);
  const playTracks = useAppStore((s) => s.playTracks);
  const playShuffle = useAppStore((s) => s.playShuffle);
  const setCustomCover = useAppStore((s) => s.setCustomCover);
  const notify = useUiStore((s) => s.notify);

  if (!album) {
    return (
      <div className="page">
        <EmptyState
          icon="disc"
          title="Альбом не найден"
          text="Возможно, файлы переместили или папку убрали из библиотеки."
          actions={
            <Link to="/library" className="btn btn-primary">
              К моей музыке
            </Link>
          }
        />
      </div>
    );
  }

  const albumTracks = album.trackIds
    .map((id) => tracksById[id])
    .filter((t): t is NonNullable<typeof t> => Boolean(t));
  const ids = albumTracks.map((t) => t.id);
  const customCover = customCovers[album.id] ?? null;
  const coverKey = customCover ?? album.coverKey;

  const handlePickCover = async () => {
    const key = await window.volna.pickCover(album.id);
    if (key) {
      setCustomCover(album.id, key);
      notify('Обложка альбома обновлена', 'success');
    }
  };

  const handleResetCover = () => {
    setCustomCover(album.id, null);
    notify('Возвращена стандартная обложка', 'info');
  };

  const handleShowFolder = async () => {
    const first = albumTracks[0];
    if (!first) return;
    const ok = await window.volna.showItemInFolder(first.id);
    if (!ok) notify('Не удалось найти файл на диске', 'error');
  };

  return (
    <div className="page" style={coverCssVars(album.id)} data-testid="album-page">
      <div className="collection-header">
        <div className="collection-backdrop" />
        <div className="collection-cover">
          <CoverArt seed={album.id} label={albumCoverLabel(album)} coverKey={coverKey} radius={18} />
        </div>
        <div className="collection-info">
          <div className="collection-eyebrow">
            <Icon name="disc" size={14} />
            {album.isSingles ? 'Синглы' : 'Альбом'}
          </div>
          <h1 className="collection-title">{album.title}</h1>
          <div className="collection-meta">
            <Link to={`/artist/${album.artistId}`} className="meta-link">
              {album.artist}
            </Link>
            {album.year && (
              <>
                <span className="meta-dot" />
                <span>{album.year}</span>
              </>
            )}
            <span className="meta-dot" />
            <span>{formatTracksCount(albumTracks.length)}</span>
            <span className="meta-dot" />
            <span>{formatDurationLong(totalDuration(albumTracks))}</span>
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
            <DropdownMenu
              label="Действия с альбомом"
              items={[
                { label: 'Сменить обложку', icon: 'image', onClick: () => void handlePickCover() },
                {
                  label: 'Сбросить обложку',
                  icon: 'refresh',
                  onClick: handleResetCover,
                  hidden: !customCover
                },
                { label: 'Показать папку', icon: 'folder', onClick: () => void handleShowFolder() }
              ]}
            />
          </div>
        </div>
      </div>

      {albumTracks.length === 0 ? (
        <EmptyState
          icon="music"
          title="В альбоме нет доступных треков"
          text="Файлы могли быть перемещены или удалены. Обновите библиотеку в настройках."
        />
      ) : (
        <div className="track-list">
          {albumTracks.map((track, index) => (
            <TrackRow key={track.id} track={track} index={index} contextIds={ids} showAlbum={false} />
          ))}
        </div>
      )}
    </div>
  );
}
