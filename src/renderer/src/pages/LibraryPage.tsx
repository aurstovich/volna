import { useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  formatAlbumCount,
  formatDurationLong,
  formatTracksCount,
  pluralize
} from '@shared/format';
import { totalDuration } from '@shared/library';
import type { Track } from '@shared/types';
import { useAppStore } from '../store';
import { useUiStore } from '../store/uiStore';
import { AlbumCard, ArtistCard } from '../components/cards';
import { EmptyState } from '../components/EmptyState';
import { TrackRow } from '../components/TrackRow';
import { Icon } from '../components/icons';
import { cn } from '../lib/cn';

type LibraryTab = 'tracks' | 'albums' | 'artists';
type SortKey = 'title' | 'artist' | 'added' | 'duration';

const SORT_LABELS: Record<SortKey, string> = {
  title: 'По названию',
  artist: 'По исполнителю',
  added: 'По дате добавления',
  duration: 'По длительности'
};

function sortTracks(tracks: Track[], sortKey: SortKey): Track[] {
  const list = tracks.slice();
  switch (sortKey) {
    case 'artist':
      list.sort(
        (a, b) =>
          a.artist.localeCompare(b.artist, 'ru') ||
          a.album.localeCompare(b.album, 'ru') ||
          (a.discNo ?? 1) - (b.discNo ?? 1) ||
          (a.trackNo ?? 9999) - (b.trackNo ?? 9999) ||
          a.title.localeCompare(b.title, 'ru')
      );
      break;
    case 'added':
      list.sort((a, b) => b.addedAt - a.addedAt || a.title.localeCompare(b.title, 'ru'));
      break;
    case 'duration':
      list.sort((a, b) => a.duration - b.duration || a.title.localeCompare(b.title, 'ru'));
      break;
    case 'title':
    default:
      list.sort((a, b) => a.title.localeCompare(b.title, 'ru') || a.artist.localeCompare(b.artist, 'ru'));
      break;
  }
  return list;
}

export function LibraryPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const library = useAppStore((s) => s.library);
  const playTracks = useAppStore((s) => s.playTracks);
  const playShuffle = useAppStore((s) => s.playShuffle);
  const setSettingsOpen = useUiStore((s) => s.setSettingsOpen);
  const [sortKey, setSortKey] = useState<SortKey>('title');

  const rawTab = searchParams.get('tab');
  const activeTab: LibraryTab = rawTab === 'albums' || rawTab === 'artists' ? rawTab : 'tracks';

  const tracks = library?.tracks ?? [];
  const albums = library?.albums ?? [];
  const artists = library?.artists ?? [];

  const sortedTracks = useMemo(() => sortTracks(tracks, sortKey), [tracks, sortKey]);
  const sortedIds = useMemo(() => sortedTracks.map((t) => t.id), [sortedTracks]);
  const totalSeconds = useMemo(() => totalDuration(tracks), [tracks]);

  const setTab = (tab: LibraryTab) => {
    const next = new URLSearchParams(searchParams);
    if (tab === 'tracks') next.delete('tab');
    else next.set('tab', tab);
    setSearchParams(next, { replace: true });
  };

  if (tracks.length === 0) {
    return (
      <div className="page">
        <div className="page-header">
          <div>
            <h1 className="page-title">Моя музыка</h1>
            <div className="page-subtitle">Здесь собраны все треки, альбомы и исполнители из ваших папок</div>
          </div>
        </div>
        <EmptyState
          icon="library"
          title="В библиотеке пока нет треков"
          text="Добавьте папку с музыкой в настройках. Поддерживаются MP3, FLAC, M4A, AAC, OGG, OPUS и WAV — теги и обложки читаются автоматически."
          actions={
            <button type="button" className="btn btn-primary" onClick={() => setSettingsOpen(true)}>
              <Icon name="folder-plus" size={18} />
              Добавить папку
            </button>
          }
        />
      </div>
    );
  }

  return (
    <div className="page" data-testid="library-page">
      <div className="page-header">
        <div>
          <h1 className="page-title">Моя музыка</h1>
          <div className="page-subtitle">
            <span>{formatTracksCount(tracks.length)}</span>
            <span className="meta-dot" />
            <span>{formatAlbumCount(albums.length)}</span>
            <span className="meta-dot" />
            <span>
              {artists.length} {pluralize(artists.length, ['исполнитель', 'исполнителя', 'исполнителей'])}
            </span>
            <span className="meta-dot" />
            <span>{formatDurationLong(totalSeconds)}</span>
          </div>
        </div>
        <div className="page-actions">
          <button
            type="button"
            className="btn btn-ghost"
            onClick={() => playShuffle(tracks.map((t) => t.id))}
            title="Перемешать всю библиотеку"
          >
            <Icon name="shuffle" size={17} />
            Перемешать
          </button>
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => playTracks(tracks.map((t) => t.id), tracks[0].id)}
          >
            <Icon name="play" size={17} />
            Слушать
          </button>
        </div>
      </div>

      <div className="tab-row" role="tablist" aria-label="Разделы библиотеки">
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'tracks'}
          className={cn('tab-btn', activeTab === 'tracks' && 'active')}
          onClick={() => setTab('tracks')}
        >
          Треки <span className="tab-count">{tracks.length}</span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'albums'}
          className={cn('tab-btn', activeTab === 'albums' && 'active')}
          onClick={() => setTab('albums')}
        >
          Альбомы <span className="tab-count">{albums.length}</span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'artists'}
          className={cn('tab-btn', activeTab === 'artists' && 'active')}
          onClick={() => setTab('artists')}
        >
          Исполнители <span className="tab-count">{artists.length}</span>
        </button>
      </div>

      {activeTab === 'tracks' && (
        <>
          <div className="library-toolbar">
            <label className="sort-select-wrap">
              Сортировка
              <span style={{ position: 'relative', display: 'inline-flex', alignItems: 'center' }}>
                <select
                  className="sort-select"
                  value={sortKey}
                  onChange={(event) => setSortKey(event.target.value as SortKey)}
                  aria-label="Сортировка треков"
                >
                  {(Object.keys(SORT_LABELS) as SortKey[]).map((key) => (
                    <option key={key} value={key}>
                      {SORT_LABELS[key]}
                    </option>
                  ))}
                </select>
                <Icon
                  name="chevron-down"
                  size={14}
                  className="select-chevron"
                />
              </span>
            </label>
            <span className="collection-toolbar-note">
              {formatTracksCount(sortedTracks.length)} · {formatDurationLong(totalDuration(sortedTracks))}
            </span>
          </div>

          <div className="track-list">
            {sortedTracks.map((track, index) => (
              <TrackRow
                key={track.id}
                track={track}
                index={index}
                contextIds={sortedIds}
                showAlbum
              />
            ))}
          </div>
        </>
      )}

      {activeTab === 'albums' && (
        <div className="album-grid">
          {albums.map((album) => (
            <AlbumCard key={album.id} album={album} />
          ))}
        </div>
      )}

      {activeTab === 'artists' && (
        <div className="artist-grid">
          {artists.map((artist) => (
            <ArtistCard key={artist.id} artist={artist} />
          ))}
        </div>
      )}
    </div>
  );
}
