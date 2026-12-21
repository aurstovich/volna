import { useMemo } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  formatAlbumCount,
  formatDurationLong,
  formatTracksCount,
  greetingForHour
} from '@shared/format';
import { totalDuration } from '@shared/library';
import { useAppStore } from '../store';
import { useUiStore } from '../store/uiStore';
import { AlbumCard, ArtistCard } from '../components/cards';
import { CoverArt } from '../components/CoverArt';
import { EmptyState } from '../components/EmptyState';
import { Shelf } from '../components/Shelf';
import { PlaylistCover } from '../components/PlaylistCover';
import { BrandMark, Icon } from '../components/icons';
import { albumCoverLabel } from '../lib/cover';

export function HomePage() {
  const navigate = useNavigate();
  const library = useAppStore((s) => s.library);
  const tracksById = useAppStore((s) => s.tracksById);
  const albumsById = useAppStore((s) => s.albumsById);
  const history = useAppStore((s) => s.user.history);
  const likes = useAppStore((s) => s.user.likes);
  const playlists = useAppStore((s) => s.user.playlists);
  const customCovers = useAppStore((s) => s.user.customCovers);
  const playTracks = useAppStore((s) => s.playTracks);
  const playShuffle = useAppStore((s) => s.playShuffle);
  const setSettingsOpen = useUiStore((s) => s.setSettingsOpen);

  const tracks = library?.tracks ?? [];
  const albums = library?.albums ?? [];
  const artists = library?.artists ?? [];
  const allIds = useMemo(() => tracks.map((t) => t.id), [tracks]);
  const totalSeconds = useMemo(() => totalDuration(tracks), [tracks]);
  const greeting = useMemo(() => greetingForHour(new Date().getHours()), []);

  const recentTracks = useMemo(() => {
    const seen = new Set<string>();
    const result: Array<NonNullable<(typeof tracksById)[string]>> = [];
    for (const entry of history) {
      if (seen.has(entry.trackId)) continue;
      const track = tracksById[entry.trackId];
      if (!track) continue;
      seen.add(entry.trackId);
      result.push(track);
      if (result.length >= 10) break;
    }
    return result;
  }, [history, tracksById]);

  const likedTracks = useMemo(
    () => likes.map((id) => tracksById[id]).filter((t): t is NonNullable<typeof t> => Boolean(t)),
    [likes, tracksById]
  );

  const likedCover = likedTracks.length > 0 ? likedTracks[0] : null;
  const likedAlbum = likedCover ? albumsById[likedCover.albumId] : null;
  const likedCoverKey = likedCover
    ? (customCovers[likedCover.albumId] ?? likedAlbum?.coverKey ?? likedCover.coverKey)
    : null;

  const artistsForShelf = useMemo(
    () => [...artists].sort((a, b) => b.trackIds.length - a.trackIds.length || a.name.localeCompare(b.name, 'ru')).slice(0, 14),
    [artists]
  );

  if (tracks.length === 0) {
    return (
      <div className="page">
        <div className="home-greeting">
          <h1 className="page-title">{greeting}</h1>
          <div className="page-subtitle">В вашей библиотеке пока тихо</div>
        </div>
        <EmptyState
          icon="library"
          title="Библиотека пока пуста"
          text="Добавьте папку с музыкой — MP3, FLAC, M4A, OGG, OPUS и WAV из неё появятся здесь. Обложки и названия подтянутся автоматически."
          actions={
            <>
              <button type="button" className="btn btn-primary" onClick={() => setSettingsOpen(true)}>
                <Icon name="folder-plus" size={18} />
                Добавить папку
              </button>
              <button type="button" className="btn btn-ghost" onClick={() => navigate('/library')}>
                Моя музыка
              </button>
            </>
          }
        />
      </div>
    );
  }

  return (
    <div className="page" data-testid="home-page">
      <div className="home-greeting">
        <h1 className="page-title">{greeting}</h1>
        <div className="page-subtitle">
          <span>{formatTracksCount(tracks.length)}</span>
          <span className="meta-dot" />
          <span>{formatDurationLong(totalSeconds)}</span>
          <span className="meta-dot" />
          <span>{formatAlbumCount(albums.length)}</span>
        </div>
      </div>

      <div className="quick-grid">
        <section className="quick-hero">
          <svg className="hero-wave" viewBox="0 0 380 380" fill="none" aria-hidden="true">
            <circle cx="250" cy="120" r="150" stroke="rgba(255,219,77,.14)" strokeWidth="1.5" />
            <circle cx="250" cy="120" r="104" stroke="rgba(255,219,77,.2)" strokeWidth="1.5" />
            <circle cx="250" cy="120" r="54" fill="rgba(255,219,77,.12)" />
            <path
              d="M110 248c28-58 50-58 68 0s40 59 69 0 50-58 68 0 26 36 45 15"
              stroke="#FFDB4D"
              strokeWidth="10"
              strokeLinecap="round"
              opacity=".86"
            />
            <path
              d="M110 282c28-58 50-58 68 0s40 59 69 0 50-58 68 0 26 36 45 15"
              stroke="rgba(255,219,77,.28)"
              strokeWidth="5"
              strokeLinecap="round"
            />
          </svg>
          <div>
            <div className="quick-hero-eyebrow">
              <BrandMark size={17} />
              Вся библиотека
            </div>
            <h2>Вся музыка вперемешку</h2>
            <p>
              {formatTracksCount(tracks.length)} и {formatDurationLong(totalSeconds)} звучания. Нажмите — и «Волна»
              перемешает всё, что есть в библиотеке.
            </p>
          </div>
          <div className="quick-actions">
            <button type="button" className="btn btn-primary" onClick={() => playShuffle(allIds)}>
              <Icon name="shuffle" size={18} />
              Перемешать всё
            </button>
            <button type="button" className="btn btn-glass" onClick={() => navigate('/library')}>
              <Icon name="library" size={17} />
              Открыть библиотеку
            </button>
          </div>
        </section>

        <section className="quick-liked">
          <div className="quick-liked-art">
            {likedCover ? (
              <CoverArt
                seed={likedCover.albumId}
                label={likedAlbum ? albumCoverLabel(likedAlbum) : likedCover.album}
                coverKey={likedCoverKey}
                radius={20}
              />
            ) : (
              <CoverArt seed="volna-liked" label="Любимые" radius={20} />
            )}
          </div>
          <div>
            <div className="quick-hero-eyebrow">
              <Icon name="heart" size={15} />
              Коллекция
            </div>
            <h3>Любимые треки</h3>
            {likedTracks.length > 0 ? (
              <p>
                {formatTracksCount(likedTracks.length)} · {formatDurationLong(totalDuration(likedTracks))}
              </p>
            ) : (
              <p>Отмечайте треки сердцем — они соберутся здесь в отдельную коллекцию.</p>
            )}
          </div>
          <div className="quick-actions" style={{ marginTop: 14 }}>
            {likedTracks.length > 0 ? (
              <>
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  onClick={() => playTracks(likedTracks.map((t) => t.id), likedTracks[0].id)}
                >
                  <Icon name="play" size={16} />
                  Слушать
                </button>
                <Link to="/liked" className="btn btn-glass btn-sm">
                  Все любимые
                </Link>
              </>
            ) : (
              <Link to="/library" className="btn btn-glass btn-sm">
                Выбрать музыку
              </Link>
            )}
          </div>
        </section>
      </div>

      {recentTracks.length > 0 && (
        <Shelf title="Недавно слушали">
          {recentTracks.map((track) => {
            const album = albumsById[track.albumId];
            const cover = customCovers[track.albumId] ?? album?.coverKey ?? track.coverKey;
            return (
              <button
                key={track.id}
                type="button"
                className="recent-card"
                onClick={() => playTracks(allIds, track.id)}
                title={`Слушать «${track.title}»`}
              >
                <CoverArt
                  seed={track.albumId}
                  label={album ? albumCoverLabel(album) : track.album}
                  coverKey={cover}
                  radius={9}
                />
                <span className="recent-card-info">
                  <span className="recent-card-title">{track.title}</span>
                  <span className="recent-card-artist">{track.artist}</span>
                </span>
              </button>
            );
          })}
        </Shelf>
      )}

      <Shelf title="Альбомы и синглы" linkTo="/library?tab=albums" linkLabel="Все">
        {albums.slice(0, 16).map((album) => (
          <div className="shelf-album-item" key={album.id}>
            <AlbumCard album={album} />
          </div>
        ))}
      </Shelf>

      {artistsForShelf.length > 0 && (
        <Shelf title="Исполнители" linkTo="/library?tab=artists" linkLabel="Все">
          {artistsForShelf.map((artist) => (
            <div className="artist-shelf-item" key={artist.id}>
              <ArtistCard artist={artist} />
            </div>
          ))}
        </Shelf>
      )}

      {playlists.length > 0 && (
        <Shelf title="Ваши плейлисты" linkTo="/library" linkLabel="Библиотека">
          {playlists.map((playlist) => (
            <div className="shelf-album-item" key={playlist.id}>
              <div className="album-card">
                <div className="album-card-cover">
                  <button
                    type="button"
                    className="album-card-cover-btn"
                    onClick={() => navigate(`/playlist/${playlist.id}`)}
                    aria-label={`Открыть плейлист «${playlist.name}»`}
                  >
                    <PlaylistCover playlist={playlist} radius={14} />
                  </button>
                  <button
                    type="button"
                    className="cover-play-btn"
                    disabled={playlist.trackIds.length === 0}
                    onClick={() => {
                      if (playlist.trackIds.length > 0) playTracks(playlist.trackIds, playlist.trackIds[0]);
                    }}
                    aria-label={`Слушать плейлист «${playlist.name}»`}
                    title="Слушать"
                  >
                    <Icon name="play" size={20} />
                  </button>
                </div>
                <div className="album-card-info">
                  <button
                    type="button"
                    className="album-card-title"
                    onClick={() => navigate(`/playlist/${playlist.id}`)}
                    title={playlist.name}
                  >
                    {playlist.name}
                  </button>
                  <div className="album-card-artist">Плейлист</div>
                  <div className="album-card-meta">{formatTracksCount(playlist.trackIds.length)}</div>
                </div>
              </div>
            </div>
          ))}
        </Shelf>
      )}
    </div>
  );
}
