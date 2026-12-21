import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { formatAlbumCount, formatTracksCount, normalizeSearch, pluralize } from '@shared/format';
import type { Album, Artist, Track } from '@shared/types';
import { useAppStore } from '../store';
import { AlbumCard, ArtistCard } from '../components/cards';
import { CoverArt } from '../components/CoverArt';
import { EmptyState } from '../components/EmptyState';
import { TrackRow } from '../components/TrackRow';
import { Icon } from '../components/icons';
import { albumCoverLabel } from '../lib/cover';

function scoreMatch(query: string, tokens: string[], primary: string, secondary: string): number | null {
  const p = normalizeSearch(primary);
  const s = normalizeSearch(secondary);
  const combined = `${p} ${s}`;
  for (const token of tokens) {
    if (!combined.includes(token)) return null;
  }
  let score = 15;
  if (p === query) score = 100;
  else if (p.startsWith(query)) score = 72;
  else if (p.includes(query)) score = 52;
  else if (s === query) score = 42;
  else if (s.startsWith(query)) score = 34;
  else if (s.includes(query)) score = 26;
  if (s.startsWith(query)) score += 4;
  return score;
}

function rank<T>(items: T[], get: (item: T) => { primary: string; secondary: string; tie: string }, query: string, tokens: string[]) {
  const scored: Array<{ item: T; score: number }> = [];
  for (const item of items) {
    const fields = get(item);
    const score = scoreMatch(query, tokens, fields.primary, fields.secondary);
    if (score !== null) scored.push({ item, score });
  }
  scored.sort((a, b) => b.score - a.score || get(a.item).tie.localeCompare(get(b.item).tie, 'ru'));
  return scored;
}

export function SearchPage() {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const query = (searchParams.get('q') ?? '').trim();

  const library = useAppStore((s) => s.library);
  const albumsById = useAppStore((s) => s.albumsById);
  const customCovers = useAppStore((s) => s.user.customCovers);
  const playTracks = useAppStore((s) => s.playTracks);
  const [showAllTracks, setShowAllTracks] = useState(false);

  useEffect(() => {
    setShowAllTracks(false);
  }, [query]);

  const normalizedQuery = normalizeSearch(query);
  const tokens = useMemo(() => normalizedQuery.split(' ').filter(Boolean), [normalizedQuery]);

  const results = useMemo(() => {
    if (!library || tokens.length === 0) {
      return { tracks: [] as Track[], albums: [] as Album[], artists: [] as Artist[] };
    }
    const tracks = rank(library.tracks, (t) => ({ primary: t.title, secondary: `${t.artist} ${t.album}`, tie: t.title }), normalizedQuery, tokens).map(
      (entry) => entry.item
    );
    const albums = rank(library.albums, (a) => ({ primary: a.title, secondary: a.artist, tie: a.title }), normalizedQuery, tokens).map(
      (entry) => entry.item
    );
    const artists = rank(library.artists, (a) => ({ primary: a.name, secondary: '', tie: a.name }), normalizedQuery, tokens).map(
      (entry) => entry.item
    );
    return { tracks, albums, artists };
  }, [library, normalizedQuery, tokens]);

  const suggestedArtists = useMemo(() => {
    if (!library) return [];
    return [...library.artists]
      .sort((a, b) => b.trackIds.length - a.trackIds.length || a.name.localeCompare(b.name, 'ru'))
      .slice(0, 8);
  }, [library]);

  if (tokens.length === 0) {
    return (
      <div className="page" data-testid="search-page">
        <div className="page-header">
          <div>
            <h1 className="page-title">Поиск</h1>
            <div className="page-subtitle">Треки, исполнители и альбомы — всё в вашей локальной библиотеке</div>
          </div>
        </div>
        <div className="search-empty">
          <div className="empty-icon">
            <Icon name="search" size={32} />
          </div>
          <div className="empty-title">Что хотите послушать?</div>
          <div className="empty-text">
            Начните вводить название трека, имя исполнителя или альбома в строке поиска сверху. Можно искать по части
            слова — например, по имени исполнителя или названию альбома.
          </div>
          {suggestedArtists.length > 0 && (
            <>
              <div className="suggestions-label">Популярное в вашей библиотеке</div>
              <div className="search-suggestions">
                {suggestedArtists.map((artist) => (
                  <button
                    key={artist.id}
                    type="button"
                    className="chip"
                    onClick={() => navigate(`/search?q=${encodeURIComponent(artist.name)}`)}
                  >
                    <Icon name="artist" size={15} />
                    {artist.name}
                  </button>
                ))}
              </div>
            </>
          )}
        </div>
      </div>
    );
  }

  const { tracks, albums, artists } = results;
  const total = tracks.length + albums.length + artists.length;
  const matchedTrackIds = tracks.map((t) => t.id);
  const displayedTracks = showAllTracks ? tracks : tracks.slice(0, 20);

  const bestTrack = tracks[0] ?? null;
  const bestAlbum = !bestTrack ? (albums[0] ?? null) : null;
  const bestArtist = !bestTrack && !bestAlbum ? (artists[0] ?? null) : null;

  return (
    <div className="page" data-testid="search-page">
      <div className="page-header">
        <div style={{ minWidth: 0 }}>
          <div className="collection-eyebrow" style={{ color: 'var(--text-3)', marginBottom: 6 }}>
            Результаты поиска
          </div>
          <h1 className="page-title" style={{ overflowWrap: 'anywhere' }}>
            «{query}»
          </h1>
          <div className="page-subtitle">
            {total > 0 ? (
              <>
                <span>{formatTracksCount(tracks.length)}</span>
                <span className="meta-dot" />
                <span>{formatAlbumCount(albums.length)}</span>
                <span className="meta-dot" />
                <span>
                  {artists.length} {pluralize(artists.length, ['исполнитель', 'исполнителя', 'исполнителей'])}
                </span>
              </>
            ) : (
              'Совпадений не найдено'
            )}
          </div>
        </div>
      </div>

      {total === 0 ? (
        <EmptyState
          icon="search"
          title="Ничего не нашлось"
          text={`По запросу «${query}» в библиотеке ничего нет. Проверьте написание или попробуйте другое слово.`}
          actions={
            <button type="button" className="btn btn-ghost" onClick={() => navigate('/search')}>
              Очистить поиск
            </button>
          }
        />
      ) : (
        <>
          {bestTrack && (
            <section className="search-section">
              <div className="search-section-head">
                <h2 className="section-title">Лучший результат</h2>
              </div>
              <button
                type="button"
                className="search-best"
                onClick={() => playTracks(matchedTrackIds, bestTrack.id)}
                title={`Слушать «${bestTrack.title}»`}
              >
                <CoverArt
                  seed={bestTrack.albumId}
                  label={
                    albumsById[bestTrack.albumId]
                      ? albumCoverLabel(albumsById[bestTrack.albumId])
                      : bestTrack.album
                  }
                  coverKey={
                    customCovers[bestTrack.albumId] ??
                    albumsById[bestTrack.albumId]?.coverKey ??
                    bestTrack.coverKey
                  }
                  radius={13}
                />
                <div className="search-best-info">
                  <div className="search-best-eyebrow">Трек</div>
                  <div className="search-best-title">{bestTrack.title}</div>
                  <div className="search-best-sub">
                    {bestTrack.artist} · {bestTrack.album}
                  </div>
                </div>
                <span className="search-best-play" aria-hidden="true">
                  <Icon name="play" size={21} />
                </span>
              </button>
            </section>
          )}

          {!bestTrack && bestAlbum && (
            <section className="search-section">
              <div className="search-section-head">
                <h2 className="section-title">Лучший результат</h2>
              </div>
              <button
                type="button"
                className="search-best"
                onClick={() => navigate(`/album/${bestAlbum.id}`)}
                title={`Открыть альбом «${bestAlbum.title}»`}
              >
                <CoverArt
                  seed={bestAlbum.id}
                  label={albumCoverLabel(bestAlbum)}
                  coverKey={customCovers[bestAlbum.id] ?? bestAlbum.coverKey}
                  radius={13}
                />
                <div className="search-best-info">
                  <div className="search-best-eyebrow">Альбом</div>
                  <div className="search-best-title">{bestAlbum.title}</div>
                  <div className="search-best-sub">
                    {bestAlbum.artist} · {formatTracksCount(bestAlbum.trackIds.length)}
                  </div>
                </div>
                <span className="search-best-play" aria-hidden="true">
                  <Icon name="chevron-right" size={22} />
                </span>
              </button>
            </section>
          )}

          {!bestTrack && !bestAlbum && bestArtist && (
            <section className="search-section">
              <div className="search-section-head">
                <h2 className="section-title">Лучший результат</h2>
              </div>
              <button
                type="button"
                className="search-best"
                onClick={() => navigate(`/artist/${bestArtist.id}`)}
                title={`Открыть исполнителя «${bestArtist.name}»`}
              >
                <CoverArt seed={bestArtist.id} label={bestArtist.name} round radius={13} />
                <div className="search-best-info">
                  <div className="search-best-eyebrow">Исполнитель</div>
                  <div className="search-best-title">{bestArtist.name}</div>
                  <div className="search-best-sub">
                    {formatTracksCount(bestArtist.trackIds.length)} · {formatAlbumCount(bestArtist.albumIds.length)}
                  </div>
                </div>
                <span className="search-best-play" aria-hidden="true">
                  <Icon name="chevron-right" size={22} />
                </span>
              </button>
            </section>
          )}

          {tracks.length > 0 && (
            <section className="search-section">
              <div className="search-section-head">
                <h2 className="section-title">Треки</h2>
                <span className="search-section-count">{tracks.length}</span>
              </div>
              <div className="track-list">
                {displayedTracks.map((track, index) => (
                  <TrackRow
                    key={track.id}
                    track={track}
                    index={index}
                    contextIds={matchedTrackIds}
                    showAlbum
                  />
                ))}
              </div>
              {tracks.length > 20 && !showAllTracks && (
                <div style={{ marginTop: 14 }}>
                  <button type="button" className="btn btn-ghost btn-sm" onClick={() => setShowAllTracks(true)}>
                    Показать все {tracks.length} треков
                    <Icon name="chevron-down" size={15} />
                  </button>
                </div>
              )}
            </section>
          )}

          {albums.length > 0 && (
            <section className="search-section">
              <div className="search-section-head">
                <h2 className="section-title">Альбомы</h2>
                <span className="search-section-count">{albums.length}</span>
              </div>
              <div className="album-grid">
                {albums.map((album) => (
                  <AlbumCard key={album.id} album={album} />
                ))}
              </div>
            </section>
          )}

          {artists.length > 0 && (
            <section className="search-section">
              <div className="search-section-head">
                <h2 className="section-title">Исполнители</h2>
                <span className="search-section-count">{artists.length}</span>
              </div>
              <div className="artist-grid">
                {artists.map((artist) => (
                  <ArtistCard key={artist.id} artist={artist} />
                ))}
              </div>
            </section>
          )}
        </>
      )}
    </div>
  );
}
