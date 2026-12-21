import type { Track } from './music';

export interface DesktopPlaylist {
  id: string;
  name: string;
  description?: string | null;
  cover_url?: string | null;
  is_public?: boolean;
  created_at?: string;
  updated_at?: string;
  tracks: Track[];
}

export type DesktopRoute =
  | { kind: 'home' }
  | { kind: 'search' }
  | { kind: 'library' }
  | { kind: 'liked' }
  | { kind: 'lyrics' }
  | { kind: 'settings' }
  | { kind: 'playlist'; playlistId: string }
  | { kind: 'album'; albumId: string; title: string; artist: string; coverUrl: string; releaseYear?: number; tracks: Track[] };
