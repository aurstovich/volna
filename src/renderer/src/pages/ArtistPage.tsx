import { useMemo } from 'react';
import { Link, useParams } from 'react-router-dom';
import { formatAlbumCount, formatDurationLong, formatTracksCount } from '@shared/format';
import { totalDuration } from '@shared/library';
import { useAppStore } from '../store';
import { AlbumCard } from '../components/cards';
import { CoverArt } from '../components/CoverArt';
import { EmptyState } from '../components/EmptyState';
import { TrackRow } from '../components/TrackRow';
import { Icon } from '../components/icons';
import { coverCssVars } from '../lib/cover';

export function ArtistPage() {
  const { artistId } = useParams<{ artistId: string }>();
  const artist = useAppStore((s) => (artistId ? s.artistsById[artistId] : undefined));
  const albumsById = useAppStore((s) => s.albumsById);
  const tracksById = useAppStore((s) => s.tracksById);
  const playTracks = useAppStore((s) => s.playTracks);
  const playShuffle = useAppStore((s) => s.playShuffle);

  const artistAlbums = useMemo(() => {
    if (!artist) return [];
    return artist.albumIds
      .map((id) => albumsById[id])
      .filter((a): a is NonNullable<typeof a> => Boolean(a));
  }, [artist, albumsById]);

  const orderedTracks = useMemo(() => {
    if (!artist) return [];
    const seen = new Set<string>();
    const list = [];
    for (const album of artistAlbums) {
      for (const id of album.trackIds) {
        const track = tracksById[id];
        if (track && !seen.has(id)) {
          seen.add(id);
          list.push(track);
        }
      }
    }
    for (const id of artist.trackIds) {
      const track = tracksById[id];
      if (track && !seen.has(id)) {
        seen.add(id);
        list.push(track);
      }
    }
    return list;
  }, [artist, artistAlbums, tracksById]);

  if (!artist) {
    return (
      <div className="page">
        <EmptyState
          icon="artist"
          title="Исполнитель не найден"
          text="Возможно, треки этого исполнителя больше не входят в библиотеку."
          actions={
            <Link to="/library" className="btn btn-primary">
              К моей музыке
            </Link>
          }
        />
      </div>
    );
  }

  const ids = orderedTracks.map((t) => t.id);
  const totalSeconds = totalDuration(orderedTracks);

  return (
    <div className="page" style={coverCssVars(artist.id)} data-testid="artist-page">
      <div className="collection-header">
        <div className="collection-backdrop" />
        <CoverArt seed={artist.id} label={artist.name} round className="collection-cover" />
        <div className="collection-info">
          <div className="collection-eyebrow">
            <Icon name="artist" size={14} />
            Исполнитель
          </div>
          <h1 className="collection-title">{artist.name}</h1>
          <div className="collection-meta">
            <span>{formatTracksCount(orderedTracks.length)}</span>
            <span className="meta-dot" />
            <span>{formatAlbumCount(artistAlbums.length)}</span>
            <span className="meta-dot" />
            <span>{formatDurationLong(totalSeconds)}</span>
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
          </div>
        </div>
      </div>

      {artistAlbums.length > 0 && (
        <section style={{ marginBottom: 34 }}>
          <h2 className="section-title" style={{ marginBottom: 16 }}>
            Альбомы
          </h2>
          <div className="album-grid">
            {artistAlbums.map((album) => (
              <AlbumCard key={album.id} album={album} showArtist={false} />
            ))}
          </div>
        </section>
      )}

      <section>
        <h2 className="section-title" style={{ marginBottom: 14 }}>
          Треки
        </h2>
        {orderedTracks.length === 0 ? (
          <EmptyState
            icon="music"
            title="Нет доступных треков"
            text="Обновите библиотеку в настройках, если файлы были перемещены."
          />
        ) : (
          <div className="track-list">
            {orderedTracks.map((track, index) => (
              <TrackRow
                key={track.id}
                track={track}
                index={index}
                contextIds={ids}
                showAlbum
                showArtist={false}
              />
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
