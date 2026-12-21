import type { CSSProperties } from 'react';
import type { Album } from '@shared/types';

export interface CoverPalette {
  id: string;
  colors: [string, string, string];
  ink: string;
  accent: string;
}

export const COVER_PALETTES: CoverPalette[] = [
  { id: 'sunset', colors: ['#FFC15E', '#FF6A3D', '#8E1F4B'], ink: '#1B0B06', accent: '#FFE3A6' },
  { id: 'indigo', colors: ['#7C6BFF', '#4030C4', '#150F45'], ink: '#F4F1FF', accent: '#BCB2FF' },
  { id: 'rose', colors: ['#FF7AA8', '#C13476', '#4A1038'], ink: '#FFF4F8', accent: '#FFC9DC' },
  { id: 'teal', colors: ['#3EE0D2', '#0E8D93', '#07313D'], ink: '#04201F', accent: '#B5FFF5' },
  { id: 'lime', colors: ['#E3F56B', '#7FAF2A', '#243A12'], ink: '#101D06', accent: '#F3FFC0' },
  { id: 'amber', colors: ['#FFDD5C', '#E09A1B', '#4A2D08'], ink: '#1C1202', accent: '#FFF2B0' },
  { id: 'cobalt', colors: ['#6FB6FF', '#2D67D8', '#0D1D49'], ink: '#F2F8FF', accent: '#C4E1FF' },
  { id: 'coral', colors: ['#FF8B6B', '#B23E79', '#35123D'], ink: '#FFF5F0', accent: '#FFD0C2' },
  { id: 'lavender', colors: ['#D7CCFF', '#8A6BE0', '#33206F'], ink: '#1A0F3D', accent: '#F0EAFF' },
  { id: 'mint', colors: ['#A8F0C8', '#1E9C7C', '#093C33'], ink: '#04231C', accent: '#DCFFEE' },
  { id: 'graphite', colors: ['#98A5BD', '#4A5770', '#161C29'], ink: '#F4F7FC', accent: '#CDD8EB' },
  { id: 'cherry', colors: ['#FF6B6B', '#BA1E45', '#3D0718'], ink: '#FFF3F3', accent: '#FFC2C2' }
];

export function hashString(input: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

export function getCoverPalette(seed: string): CoverPalette {
  return COVER_PALETTES[hashString(seed) % COVER_PALETTES.length];
}

export function getCoverVariant(seed: string): number {
  return (hashString(`${seed}#variant`) >>> 4) % 6;
}

export function coverUrl(key: string): string {
  return `volna-cover://cover/${encodeURIComponent(key)}`;
}

/** Generated covers for "Синглы" use the artist name, so they don't all read "СИ". */
export function albumCoverLabel(album: Pick<Album, 'title' | 'artist' | 'isSingles'>): string {
  return album.isSingles ? album.artist : album.title;
}

export function coverGradient(seed: string, angle = 135): string {
  const palette = getCoverPalette(seed);
  return `linear-gradient(${angle}deg, ${palette.colors[0]}, ${palette.colors[1]} 52%, ${palette.colors[2]})`;
}

export function coverCssVars(seed: string): CSSProperties {
  const palette = getCoverPalette(seed);
  return {
    '--cover-a': palette.colors[0],
    '--cover-b': palette.colors[1],
    '--cover-c': palette.colors[2],
    '--cover-ink': palette.ink,
    '--cover-accent': palette.accent,
    '--cover-gradient': `linear-gradient(135deg, ${palette.colors[0]}, ${palette.colors[1]} 52%, ${palette.colors[2]})`
  } as CSSProperties;
}
