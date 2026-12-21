import type { Playlist } from '@shared/types';
import { useAppStore } from '../store';
import { CoverArt } from './CoverArt';
import { cn } from '../lib/cn';
import { albumCoverLabel } from '../lib/cover';

interface PlaylistCoverProps {
  playlist: Playlist;
  radius?: number | string;
  className?: string;
}

export function PlaylistCover({ playlist, radius = 14, className }: PlaylistCoverProps) {
  const tracksById = useAppStore((s) => s.tracksById);
  const albumsById = useAppStore((s) => s.albumsById);
  const customCovers = useAppStore((s) => s.user.customCovers);

  const trackIds = playlist.trackIds.slice(0, 4);
  if (trackIds.length === 0) {
    return (
      <div className={cn('playlist-cover', className)} style={{ borderRadius: radius }}>
        <CoverArt seed={playlist.id} label={playlist.name} radius={0} />
      </div>
    );
  }

  const tiles = Array.from({ length: 4 }, (_, index) => {
    const trackId = trackIds[index];
    const track = trackId ? tracksById[trackId] : null;
    const album = track ? albumsById[track.albumId] : null;
    if (album) {
      return {
        key: `${playlist.id}-${index}-${album.id}`,
        seed: album.id,
        label: albumCoverLabel(album),
        coverKey: customCovers[album.id] ?? album.coverKey
      };
    }
    return {
      key: `${playlist.id}-fill-${index}`,
      seed: `${playlist.id}:fill:${index}`,
      label: playlist.name,
      coverKey: null
    };
  });

  return (
    <div className={cn('playlist-cover mosaic-cover', className)} style={{ borderRadius: radius }}>
      {tiles.map((tile) => (
        <CoverArt key={tile.key} seed={tile.seed} label={tile.label} coverKey={tile.coverKey} radius={0} />
      ))}
    </div>
  );
}
