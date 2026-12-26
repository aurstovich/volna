import { useMemo, useRef } from 'react';
import {
  formatAlbumCount,
  formatDurationLong,
  formatTracksCount,
  greetingForHour,
  normalizeSearch
} from '@shared/format';
import { totalDuration } from '@shared/library';
import type { Album, Artist, Track } from '@shared/types';
import { BrandMark, Icon } from '@renderer/components/icons';
import { useMobileStore, sortTracksForMobile } from './store';
import type { MobileSortKey } from './store';
import {
  AlbumCardMobile,
  ArtistCardMobile,
  MobileEmpty,
  SectionHead,
  TrackRow
} from './components';
import { PlaylistShelfCard } from './playlists';

export function HomeScreen() {
  const tracks = useMobileStore((s) => s.tracks);
  const tracksById = useMobileStore((s) => s.tracksById);
  const albums = useMobileStore((s) => s.albums);
  const artists = useMobileStore((s) => s.artists);
  const playlists = useMobileStore((s) => s.playlists);
  const recentlyPlayed = useMobileStore((s) => s.recentlyPlayed);
  const librarySource = useMobileStore((s) => s.librarySource);
  const foldersCount = useMobileStore((s) => s.folders.length);
  const playShuffle = useMobileStore((s) => s.playShuffle);
  const playTracks = useMobileStore((s) => s.playTracks);
  const setTab = useMobileStore((s) => s.setTab);
  const scanLibrary = useMobileStore((s) => s.scanLibrary);
  const pickAndAddFolder = useMobileStore((s) => s.pickAndAddFolder);
  const scanning = useMobileStore((s) => s.scanning);

  const greeting = useMemo(() => greetingForHour(new Date().getHours()), []);
  const totalSeconds = useMemo(() => totalDuration(tracks), [tracks]);
  const sorted = useMemo(() => sortTracksForMobile(tracks, 'title'), [tracks]);
  const sortedIds = useMemo(() => sorted.map((track) => track.id), [sorted]);
  const recent = useMemo(() => sortTracksForMobile(tracks, 'added').slice(0, 5), [tracks]);
  const historyTracks = useMemo(
    () =>
      recentlyPlayed
        .map((id) => tracksById[id])
        .filter((track): track is Track => Boolean(track))
        .slice(0, 5),
    [recentlyPlayed, tracksById]
  );
  const historyIds = useMemo(() => historyTracks.map((track) => track.id), [historyTracks]);
  const foldersMode = librarySource === 'folders';

  if (tracks.length === 0) {
    return (
      <div className="m-screen" data-testid="home-screen">
        <div className="m-greeting">
          <h1>{greeting}</h1>
          <p>
            {foldersMode
              ? foldersCount > 0
                ? 'В выбранных папках пока нет музыки'
                : 'Папки с музыкой не выбраны'
              : 'В памяти телефона пока нет музыки'}
          </p>
        </div>
        <MobileEmpty
          icon={foldersMode ? 'folder' : 'music'}
          title={foldersMode ? (foldersCount > 0 ? 'В папках пусто' : 'Выберите папки с музыкой') : 'Библиотека пуста'}
          text={
            foldersMode
              ? 'Плеер читает только выбранные папки. Добавьте папку с MP3, FLAC, M4A, OGG или OPUS — треки появятся здесь.'
              : 'Скопируйте MP3, FLAC, M4A, OGG или OPUS в память телефона и нажмите «Обновить» — плеер найдёт треки сам.'
          }
          actionLabel={
            scanning ? 'Сканируем…' : foldersMode ? 'Добавить папку' : 'Обновить библиотеку'
          }
          onAction={() => {
            if (foldersMode) void pickAndAddFolder();
            else void scanLibrary();
          }}
        />
      </div>
    );
  }

  return (
    <div className="m-screen" data-testid="home-screen">
      <div className="m-greeting">
        <h1>{greeting}</h1>
        <p>
          {formatTracksCount(tracks.length)} · {formatDurationLong(totalSeconds)} · {formatAlbumCount(albums.length)}
        </p>
      </div>

      <section className="m-hero">
        <svg className="m-hero-wave" viewBox="0 0 380 380" fill="none" aria-hidden="true">
          <circle cx="250" cy="120" r="150" stroke="rgba(255,219,77,.14)" strokeWidth="1.5" />
          <circle cx="250" cy="120" r="104" stroke="rgba(255,219,77,.2)" strokeWidth="1.5" />
          <circle cx="250" cy="120" r="54" fill="rgba(255,219,77,.12)" />
          <path
            d="M110 248c28-58 50-58 68 0s40 59 69 0 50-58 68 0 26 36 45 15"
            stroke="#FFDB4D"
            strokeWidth="10"
            strokeLinecap="round"
            opacity=".82"
          />
          <path
            d="M110 282c28-58 50-58 68 0s40 59 69 0 50-58 68 0 26 36 45 15"
            stroke="rgba(255,219,77,.28)"
            strokeWidth="5"
            strokeLinecap="round"
          />
        </svg>
        <div className="m-hero-eyebrow">
          <BrandMark size={16} />
          Вся библиотека
        </div>
        <h2 className="m-hero-title">Вся музыка вперемешку</h2>
        <p className="m-hero-text">
          {formatTracksCount(tracks.length)} и {formatDurationLong(totalSeconds)} звучания — «Волна» перемешает всё, что
          есть {foldersMode ? 'в выбранных папках' : 'в памяти телефона'}.
        </p>
        <div className="m-hero-actions">
          <button type="button" className="btn btn-primary btn-sm" onClick={() => playShuffle(sortedIds)}>
            <Icon name="shuffle" size={17} />
            Перемешать всё
          </button>
          <button
            type="button"
            className="btn btn-glass btn-sm"
            onClick={() => playTracks(sortedIds, sortedIds[0])}
          >
            <Icon name="play" size={16} />
            Слушать всё
          </button>
        </div>
      </section>

      {historyTracks.length > 0 && (
        <section className="m-section" data-testid="recently-played">
          <SectionHead title="Недавно слушали" count={historyTracks.length} />
          <div className="m-tracks">
            {historyTracks.map((track) => (
              <TrackRow key={track.id} track={track} contextIds={historyIds} />
            ))}
          </div>
        </section>
      )}

      {albums.length > 0 && (
        <section className="m-section">
          <SectionHead title="Альбомы" count={albums.length} />
          <div className="m-shelf">
            {albums.map((album) => (
              <AlbumCardMobile key={album.id} album={album} />
            ))}
          </div>
        </section>
      )}

      {artists.length > 0 && (
        <section className="m-section">
          <SectionHead title="Исполнители" count={artists.length} />
          <div className="m-shelf m-shelf-artists">
            {artists.map((artist) => (
              <ArtistCardMobile key={artist.id} artist={artist} />
            ))}
          </div>
        </section>
      )}

      {playlists.length > 0 && (
        <section className="m-section">
          <SectionHead
            title="Ваши плейлисты"
            count={playlists.length}
            action={{ label: 'Все', onClick: () => setTab('playlists') }}
          />
          <div className="m-shelf">
            {playlists.map((playlist) => (
              <PlaylistShelfCard key={playlist.id} playlist={playlist} />
            ))}
          </div>
        </section>
      )}

      {recent.length > 0 && (
        <section className="m-section">
          <SectionHead
            title="Недавно добавленные"
            action={{ label: 'Все треки', onClick: () => setTab('library') }}
          />
          <div className="m-tracks">
            {recent.map((track) => (
              <TrackRow key={track.id} track={track} contextIds={sortedIds} />
            ))}
          </div>
        </section>
      )}
    </div>
  );
}

const SORT_OPTIONS: Array<{ key: MobileSortKey; label: string }> = [
  { key: 'title', label: 'По названию' },
  { key: 'artist', label: 'По исполнителю' },
  { key: 'added', label: 'По дате' }
];

export function LibraryScreen() {
  const tracks = useMobileStore((s) => s.tracks);
  const albums = useMobileStore((s) => s.albums);
  const sortKey = useMobileStore((s) => s.sortKey);
  const setSortKey = useMobileStore((s) => s.setSortKey);
  const librarySource = useMobileStore((s) => s.librarySource);
  const foldersCount = useMobileStore((s) => s.folders.length);
  const playTracks = useMobileStore((s) => s.playTracks);
  const playShuffle = useMobileStore((s) => s.playShuffle);
  const scanLibrary = useMobileStore((s) => s.scanLibrary);
  const pickAndAddFolder = useMobileStore((s) => s.pickAndAddFolder);
  const scanning = useMobileStore((s) => s.scanning);
  const foldersMode = librarySource === 'folders';

  const sorted = useMemo(() => sortTracksForMobile(tracks, sortKey), [tracks, sortKey]);
  const sortedIds = useMemo(() => sorted.map((track) => track.id), [sorted]);
  const totalSeconds = useMemo(() => totalDuration(tracks), [tracks]);

  if (tracks.length === 0) {
    return (
      <div className="m-screen" data-testid="library-screen">
        <div className="m-screen-head">
          <div>
            <h1 className="m-title">Моя музыка</h1>
            <p className="m-subtitle">{foldersMode ? 'Треки из выбранных папок' : 'Треки из памяти телефона'}</p>
          </div>
        </div>
        <MobileEmpty
          icon={foldersMode ? 'folder' : 'library'}
          title={foldersMode ? (foldersCount > 0 ? 'В папках пока нет треков' : 'Папки не выбраны') : 'Треков пока нет'}
          text={
            foldersMode
              ? 'Добавьте папку с музыкой — «Волна» просканирует её и покажет треки.'
              : 'Добавьте музыку в память телефона и обновите библиотеку.'
          }
          actionLabel={
            scanning ? 'Сканируем…' : foldersMode ? 'Добавить папку' : 'Обновить'
          }
          onAction={() => {
            if (foldersMode) void pickAndAddFolder();
            else void scanLibrary();
          }}
        />
      </div>
    );
  }

  return (
    <div className="m-screen" data-testid="library-screen">
      <div className="m-screen-head">
        <div>
          <h1 className="m-title">Моя музыка</h1>
          <p className="m-subtitle">
            {formatTracksCount(tracks.length)} · {formatDurationLong(totalSeconds)} · {formatAlbumCount(albums.length)}
            {foldersMode ? ' · из папок' : ''}
          </p>
        </div>
      </div>

      <div className="m-actions-row">
        <button
          type="button"
          className="btn btn-primary btn-sm"
          onClick={() => playTracks(sortedIds, sortedIds[0])}
        >
          <Icon name="play" size={16} />
          Слушать
        </button>
        <button type="button" className="btn btn-ghost btn-sm" onClick={() => playShuffle(sortedIds)}>
          <Icon name="shuffle" size={16} />
          Перемешать
        </button>
      </div>

      <div className="m-chips" role="tablist" aria-label="Сортировка">
        {SORT_OPTIONS.map((option) => (
          <button
            key={option.key}
            type="button"
            role="tab"
            aria-selected={sortKey === option.key}
            className={`m-chip${sortKey === option.key ? ' active' : ''}`}
            onClick={() => setSortKey(option.key)}
          >
            {option.label}
          </button>
        ))}
      </div>

      <div className="m-tracks" data-testid="library-tracks">
        {sorted.map((track) => (
          <TrackRow key={track.id} track={track} contextIds={sortedIds} />
        ))}
      </div>
    </div>
  );
}

function scoreText(query: string, tokens: string[], primary: string, secondary: string): number | null {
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

function rankItems<T>(
  items: T[],
  get: (item: T) => { primary: string; secondary: string },
  query: string,
  tokens: string[]
): T[] {
  const scored: Array<{ item: T; score: number }> = [];
  for (const item of items) {
    const fields = get(item);
    const score = scoreText(query, tokens, fields.primary, fields.secondary);
    if (score !== null) scored.push({ item, score });
  }
  scored.sort((a, b) => b.score - a.score || get(a.item).primary.localeCompare(get(b.item).primary, 'ru'));
  return scored.map((entry) => entry.item);
}

export function SearchScreen() {
  const tracks = useMobileStore((s) => s.tracks);
  const albums = useMobileStore((s) => s.albums);
  const artists = useMobileStore((s) => s.artists);
  const query = useMobileStore((s) => s.searchQuery);
  const setSearchQuery = useMobileStore((s) => s.setSearchQuery);
  const inputRef = useRef<HTMLInputElement>(null);

  const normalized = normalizeSearch(query);
  const tokens = useMemo(() => normalized.split(' ').filter(Boolean), [normalized]);

  const results = useMemo(() => {
    if (tokens.length === 0) {
      return { tracks: [] as Track[], albums: [] as Album[], artists: [] as Artist[] };
    }
    const matchedTracks = rankItems(
      tracks,
      (track) => ({ primary: track.title, secondary: `${track.artist} ${track.album}` }),
      normalized,
      tokens
    );
    const matchedAlbums = rankItems(
      albums,
      (album) => ({ primary: album.title, secondary: album.artist }),
      normalized,
      tokens
    );
    const matchedArtists = rankItems(
      artists,
      (artist) => ({ primary: artist.name, secondary: '' }),
      normalized,
      tokens
    );
    return { tracks: matchedTracks, albums: matchedAlbums, artists: matchedArtists };
  }, [tracks, albums, artists, normalized, tokens]);

  const popularArtists = useMemo(
    () =>
      [...artists]
        .sort((a, b) => b.trackIds.length - a.trackIds.length || a.name.localeCompare(b.name, 'ru'))
        .slice(0, 10),
    [artists]
  );

  const matchedTrackIds = results.tracks.map((track) => track.id);
  const total = results.tracks.length + results.albums.length + results.artists.length;

  return (
    <div className="m-screen" data-testid="search-screen">
      <div className="m-screen-head">
        <div>
          <h1 className="m-title">Поиск</h1>
          <p className="m-subtitle">Треки, исполнители и альбомы в вашей библиотеке</p>
        </div>
      </div>

      <div className="m-search-bar">
        <Icon name="search" size={18} />
        <input
          ref={inputRef}
          className="m-search-input"
          type="text"
          value={query}
          onChange={(event) => setSearchQuery(event.target.value)}
          placeholder="Что хотите послушать?"
          autoComplete="off"
          autoCorrect="off"
          spellCheck={false}
          enterKeyHint="search"
          aria-label="Поиск по музыке"
          data-testid="search-input"
        />
        {query && (
          <button
            type="button"
            className="m-search-clear"
            onClick={() => {
              setSearchQuery('');
              inputRef.current?.focus();
            }}
            aria-label="Очистить поиск"
          >
            <Icon name="x" size={15} />
          </button>
        )}
      </div>

      {tokens.length === 0 ? (
        <div className="m-search-empty">
          <div className="empty-icon">
            <Icon name="search" size={30} />
          </div>
          <div className="empty-title">Что хотите послушать?</div>
          <div className="empty-text">
            Начните вводить название трека, имя исполнителя или альбома — поиск идёт по всей библиотеке.
          </div>
          {popularArtists.length > 0 && (
            <>
              <div className="m-suggestions-label">Популярное в вашей библиотеке</div>
              <div className="m-suggestions">
                {popularArtists.map((artist) => (
                  <button
                    key={artist.id}
                    type="button"
                    className="m-chip"
                    onClick={() => setSearchQuery(artist.name)}
                  >
                    <Icon name="artist" size={15} />
                    {artist.name}
                  </button>
                ))}
              </div>
            </>
          )}
        </div>
      ) : total === 0 ? (
        <MobileEmpty
          icon="search"
          title="Ничего не нашлось"
          text={`По запросу «${query.trim()}» в библиотеке ничего нет. Попробуйте другое слово.`}
          actionLabel="Очистить поиск"
          onAction={() => setSearchQuery('')}
        />
      ) : (
        <>
          {results.tracks.length > 0 && (
            <section className="m-section">
              <SectionHead title="Треки" count={results.tracks.length} />
              <div className="m-tracks">
                {results.tracks.map((track) => (
                  <TrackRow key={track.id} track={track} contextIds={matchedTrackIds} />
                ))}
              </div>
            </section>
          )}

          {results.albums.length > 0 && (
            <section className="m-section">
              <SectionHead title="Альбомы" count={results.albums.length} />
              <div className="m-shelf">
                {results.albums.map((album) => (
                  <AlbumCardMobile key={album.id} album={album} />
                ))}
              </div>
            </section>
          )}

          {results.artists.length > 0 && (
            <section className="m-section">
              <SectionHead title="Исполнители" count={results.artists.length} />
              <div className="m-shelf m-shelf-artists">
                {results.artists.map((artist) => (
                  <ArtistCardMobile key={artist.id} artist={artist} />
                ))}
              </div>
            </section>
          )}
        </>
      )}
    </div>
  );
}

export function LikedScreen() {
  const likes = useMobileStore((s) => s.likes);
  const tracksById = useMobileStore((s) => s.tracksById);
  const playTracks = useMobileStore((s) => s.playTracks);
  const playShuffle = useMobileStore((s) => s.playShuffle);
  const setTab = useMobileStore((s) => s.setTab);

  const likedTracks = useMemo(
    () => likes.map((id) => tracksById[id]).filter((track): track is Track => Boolean(track)),
    [likes, tracksById]
  );
  const ids = useMemo(() => likedTracks.map((track) => track.id), [likedTracks]);
  const totalSeconds = useMemo(() => totalDuration(likedTracks), [likedTracks]);

  return (
    <div className="m-screen" data-testid="liked-screen">
      <div className="m-screen-head">
        <div>
          <h1 className="m-title">Любимые треки</h1>
          <p className="m-subtitle">
            {likedTracks.length > 0
              ? `${formatTracksCount(likedTracks.length)} · ${formatDurationLong(totalSeconds)}`
              : 'Соберутся здесь по сердечку'}
          </p>
        </div>
      </div>

      {likedTracks.length === 0 ? (
        <MobileEmpty
          icon="heart"
          title="Пока нет любимых треков"
          text="Нажимайте на сердечко рядом с треком — он появится здесь, чтобы любимая музыка всегда была под рукой."
          actionLabel="Перейти в музыку"
          onAction={() => setTab('library')}
        />
      ) : (
        <>
          <div className="m-actions-row">
            <button
              type="button"
              className="btn btn-primary btn-sm"
              onClick={() => playTracks(ids, ids[0])}
            >
              <Icon name="play" size={16} />
              Слушать
            </button>
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => playShuffle(ids)}>
              <Icon name="shuffle" size={16} />
              Перемешать
            </button>
          </div>
          <div className="m-tracks" data-testid="liked-tracks">
            {likedTracks.map((track) => (
              <TrackRow key={track.id} track={track} contextIds={ids} />
            ))}
          </div>
        </>
      )}
    </div>
  );
}
