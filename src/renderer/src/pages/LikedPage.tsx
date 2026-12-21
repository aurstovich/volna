import { useMemo } from 'react';
import { Link } from 'react-router-dom';
import { formatDurationLong, formatTracksCount } from '@shared/format';
import { totalDuration } from '@shared/library';
import { useAppStore } from '../store';
import { CoverArt } from '../components/CoverArt';
import { EmptyState } from '../components/EmptyState';
import { TrackRow } from '../components/TrackRow';
import { Icon } from '../components/icons';
import { coverCssVars } from '../lib/cover';

const LIKED_SEED = 'volna-liked-collection';

export function LikedPage() {
  const likes = useAppStore((s) => s.user.likes);
  const tracksById = useAppStore((s) => s.tracksById);
  const playTracks = useAppStore((s) => s.playTracks);
  const playShuffle = useAppStore((s) => s.playShuffle);

  const likedTracks = useMemo(
    () => likes.map((id) => tracksById[id]).filter((t): t is NonNullable<typeof t> => Boolean(t)),
    [likes, tracksById]
  );
  const likedIds = useMemo(() => likedTracks.map((t) => t.id), [likedTracks]);
  const totalSeconds = useMemo(() => totalDuration(likedTracks), [likedTracks]);

  return (
    <div
      className="page"
      style={coverCssVars(LIKED_SEED)}
      data-testid="liked-page"
    >
      <div className="collection-header">
        <div className="collection-backdrop" />
        <div className="collection-cover">
          <CoverArt seed={LIKED_SEED} label="Любимые" radius={18} />
        </div>
        <div className="collection-info">
          <div className="collection-eyebrow">
            <Icon name="heart-filled" size={14} />
            Коллекция
          </div>
          <h1 className="collection-title">Любимые треки</h1>
          <div className="collection-meta">
            <span>{formatTracksCount(likedTracks.length)}</span>
            {likedTracks.length > 0 && (
              <>
                <span className="meta-dot" />
                <span>{formatDurationLong(totalSeconds)}</span>
              </>
            )}
          </div>
          {likedTracks.length > 0 && (
            <div className="collection-actions">
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => playTracks(likedIds, likedIds[0])}
              >
                <Icon name="play" size={18} />
                Слушать
              </button>
              <button type="button" className="btn btn-glass" onClick={() => playShuffle(likedIds)}>
                <Icon name="shuffle" size={17} />
                Перемешать
              </button>
            </div>
          )}
        </div>
      </div>

      {likedTracks.length === 0 ? (
        <EmptyState
          icon="heart"
          title="Пока нет любимых треков"
          text="Нажимайте на сердечко рядом с треком — он появится здесь, чтобы любимая музыка всегда была под рукой."
          actions={
            <Link to="/library" className="btn btn-primary">
              <Icon name="library" size={17} />
              Перейти в библиотеку
            </Link>
          }
        />
      ) : (
        <div className="track-list">
          {likedTracks.map((track, index) => (
            <TrackRow key={track.id} track={track} index={index} contextIds={likedIds} showAlbum />
          ))}
        </div>
      )}
    </div>
  );
}
