import { Link, useNavigate } from 'react-router-dom';
import { formatTracksCount } from '@shared/format';
import type { Album, Artist } from '@shared/types';
import { useAppStore } from '../store';
import { CoverArt } from './CoverArt';
import { Icon } from './icons';
import { albumCoverLabel } from '../lib/cover';

export function AlbumCard({ album, showArtist = true }: { album: Album; showArtist?: boolean }) {
  const navigate = useNavigate();
  const customCover = useAppStore((s) => s.user.customCovers[album.id] ?? null);
  const playTracks = useAppStore((s) => s.playTracks);
  const coverKey = customCover ?? album.coverKey;

  const play = () => {
    if (album.trackIds.length > 0) playTracks(album.trackIds, album.trackIds[0]);
  };

  return (
    <div className="album-card">
      <div className="album-card-cover">
        <button
          type="button"
          className="album-card-cover-btn"
          onClick={() => navigate(`/album/${album.id}`)}
          aria-label={`Открыть альбом «${album.title}»`}
        >
          <CoverArt seed={album.id} label={albumCoverLabel(album)} coverKey={coverKey} radius={14} />
        </button>
        <button
          type="button"
          className="cover-play-btn"
          onClick={play}
          disabled={album.trackIds.length === 0}
          aria-label={`Слушать альбом «${album.title}»`}
          title="Слушать"
        >
          <Icon name="play" size={20} />
        </button>
      </div>
      <div className="album-card-info">
        <button
          type="button"
          className="album-card-title"
          onClick={() => navigate(`/album/${album.id}`)}
          title={album.title}
        >
          {album.title}
        </button>
        {showArtist && (
          <button
            type="button"
            className="album-card-artist"
            onClick={() => navigate(`/artist/${album.artistId}`)}
            title={album.artist}
          >
            {album.artist}
          </button>
        )}
        <div className="album-card-meta">
          {album.year ? `${album.year} · ` : ''}
          {formatTracksCount(album.trackIds.length)}
        </div>
      </div>
    </div>
  );
}

export function ArtistCard({ artist }: { artist: Artist }) {
  return (
    <Link to={`/artist/${artist.id}`} className="artist-card" title={artist.name}>
      <CoverArt seed={artist.id} label={artist.name} round className="artist-card-avatar" />
      <div className="artist-card-info">
        <div className="artist-card-name">{artist.name}</div>
        <div className="artist-card-meta">{formatTracksCount(artist.trackIds.length)}</div>
      </div>
    </Link>
  );
}
