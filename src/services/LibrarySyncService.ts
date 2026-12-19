import type { RealtimeChannel, SupabaseClient } from '@supabase/supabase-js';
import { authSupabase } from '../lib/supabaseClients';
import type { SourcePlatform, Track } from '../types/music';
import type { DesktopPlaylist } from '../types/navigation';

const LIKED_STORAGE_KEY = 'nocty_liked_tracks_v1';
const PLAYLISTS_STORAGE_KEY = 'nocty_playlists_v1';
const PLAYLIST_SYNC_QUEUE_KEY = 'nocty_playlist_sync_queue_v1';
const HISTORY_STORAGE_KEY = 'nocty_playback_history_v1';
const MAX_PLAYBACK_HISTORY = 50;

export type SqlTrackSource = 'ytm' | 'spotify' | 'itunes';

export interface PlaybackHistoryEntry {
  id: string;
  user_id?: string;
  track_id: string;
  title: string;
  artist: string;
  album: string;
  cover_url: string;
  duration_listened_ms: number;
  played_at_ms: number;
}

export interface PlaylistPatch {
  name?: string;
  description?: string | null;
  cover_url?: string | null;
  is_public?: boolean;
}

export type PlaylistSyncQueueItem =
  | {
      op: 'upsert_playlist';
      playlistId: string;
      name: string;
      description: string | null;
      cover_url: string | null;
      is_public: boolean;
      queuedAt: number;
    }
  | {
      op: 'delete_playlist';
      playlistId: string;
      queuedAt: number;
    }
  | {
      op: 'upsert_track';
      playlistId: string;
      track: Track;
      position: number;
      queuedAt: number;
    }
  | {
      op: 'remove_track';
      playlistId: string;
      trackIds: string[];
      queuedAt: number;
    };

export interface LibraryRealtimeCallbacks {
  onFavoritesUpdated?: (favoriteTrackIds: string[], resolvedLikedTracks: Track[]) => void;
  onHistoryUpdated?: (history: PlaybackHistoryEntry[]) => void;
  onPlaylistsUpdated?: (playlists: DesktopPlaylist[]) => void;
}

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function getStorage(): Storage | null {
  if (typeof window === 'undefined') return null;
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

export function loadLocalLiked(): Track[] {
  const storage = getStorage();
  if (!storage) return [];
  try {
    const raw = storage.getItem(LIKED_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as Track[]) : [];
  } catch {
    return [];
  }
}

export function saveLocalLiked(tracks: Track[]): void {
  const storage = getStorage();
  if (!storage) return;
  try {
    storage.setItem(LIKED_STORAGE_KEY, JSON.stringify(tracks));
  } catch {
    // Ignore storage quota errors
  }
}

export function loadLocalPlaylists(): DesktopPlaylist[] {
  const storage = getStorage();
  if (!storage) return [];
  try {
    const raw = storage.getItem(PLAYLISTS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as DesktopPlaylist[]) : [];
  } catch {
    return [];
  }
}

export function saveLocalPlaylists(playlists: DesktopPlaylist[]): void {
  const storage = getStorage();
  if (!storage) return;
  try {
    storage.setItem(PLAYLISTS_STORAGE_KEY, JSON.stringify(playlists));
  } catch {
    // Ignore storage quota errors
  }
}

export function loadPlaylistSyncQueue(): PlaylistSyncQueueItem[] {
  const storage = getStorage();
  if (!storage) return [];
  try {
    const raw = storage.getItem(PLAYLIST_SYNC_QUEUE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as PlaylistSyncQueueItem[]) : [];
  } catch {
    return [];
  }
}

function savePlaylistSyncQueue(items: PlaylistSyncQueueItem[]): void {
  const storage = getStorage();
  if (!storage) return;
  try {
    storage.setItem(PLAYLIST_SYNC_QUEUE_KEY, JSON.stringify(items));
  } catch {
    // Ignore storage quota errors
  }
}

export function loadLocalPlaybackHistory(): PlaybackHistoryEntry[] {
  const storage = getStorage();
  if (!storage) return [];
  try {
    const raw = storage.getItem(HISTORY_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as PlaybackHistoryEntry[]) : [];
  } catch {
    return [];
  }
}

export function saveLocalPlaybackHistory(entries: PlaybackHistoryEntry[]): void {
  const storage = getStorage();
  if (!storage) return;
  try {
    storage.setItem(
      HISTORY_STORAGE_KEY,
      JSON.stringify(entries.slice(0, MAX_PLAYBACK_HISTORY))
    );
  } catch {
    // Ignore storage quota errors
  }
}

export function generateUuidV4(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = Math.floor(Math.random() * 16);
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

export function toValidUuid(id: string): string {
  if (UUID_REGEX.test(id)) return id;
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  for (let i = 0; i < id.length; i += 1) {
    const ch = id.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 0x01000193) >>> 0;
    h2 = Math.imul(h2 ^ ch, 0x85ebca6b) >>> 0;
  }
  const hex1 = h1.toString(16).padStart(8, '0');
  const hex2 = h2.toString(16).padStart(8, '0');
  const hex3 = ((h1 ^ h2) >>> 0).toString(16).padStart(8, '0');
  const hex4 = ((h1 + h2) >>> 0).toString(16).padStart(8, '0');
  return `${hex1}-${hex2.slice(0, 4)}-4${hex2.slice(5, 8)}-8${hex3.slice(1, 4)}-${hex3.slice(4, 8)}${hex4}`;
}

export function mapTrackSourceToSql(track: Track): SqlTrackSource {
  if (track.sourcePlatform === 'spotify') return 'spotify';
  if (track.videoId || track.sourcePlatform === 'ytmusic') return 'ytm';
  if (track.id.startsWith('itunes-')) return 'itunes';
  return 'ytm';
}

function mapSqlSourceToPlatform(source: unknown): SourcePlatform {
  if (source === 'spotify') return 'spotify';
  if (source === 'itunes') return 'stream';
  return 'ytmusic';
}

function getCloudTrackId(track: Track): string {
  return track.videoId?.trim() || track.id;
}

function trackMatchesKey(track: Track, targetId: string): boolean {
  return track.id === targetId || (Boolean(track.videoId) && track.videoId === targetId);
}

function mapSqlTrackRowToTrack(row: Record<string, unknown>): Track {
  const trackId = String(row.track_id ?? '');
  const source = mapSqlSourceToPlatform(row.source);
  const durationMs = Number(row.duration_ms ?? 0);
  return {
    id: trackId,
    videoId: source === 'ytmusic' && trackId ? trackId : undefined,
    title: String(row.title ?? 'Unknown'),
    artist: String(row.artist ?? 'Unknown'),
    album: row.album ? String(row.album) : undefined,
    coverUrl: row.artwork_url ? String(row.artwork_url) : '',
    durationSec: durationMs > 0 ? Math.max(1, Math.round(durationMs / 1000)) : 0,
    sourcePlatform: source,
  };
}

function mapHistoryRow(row: Record<string, unknown>): PlaybackHistoryEntry {
  return {
    id: String(row.id ?? generateUuidV4()),
    user_id: row.user_id ? String(row.user_id) : undefined,
    track_id: String(row.track_id ?? ''),
    title: String(row.title ?? ''),
    artist: String(row.artist ?? ''),
    album: String(row.album ?? ''),
    cover_url: String(row.cover_url ?? ''),
    duration_listened_ms: Number(row.duration_listened_ms ?? 0),
    played_at_ms: Number(row.played_at_ms ?? Date.now()),
  };
}

function historyEntryToTrack(entry: PlaybackHistoryEntry): Track {
  return {
    id: entry.track_id,
    title: entry.title || 'Unknown',
    artist: entry.artist || 'Unknown',
    album: entry.album || undefined,
    coverUrl: entry.cover_url || '',
    durationSec: Math.max(0, Math.round(entry.duration_listened_ms / 1000)),
    sourcePlatform: 'stream',
  };
}

function dedupeTracks(tracks: readonly Track[]): Track[] {
  const seen = new Set<string>();
  const out: Track[] = [];
  for (const t of tracks) {
    const cloudKey = getCloudTrackId(t);
    if (seen.has(t.id) || seen.has(cloudKey)) continue;
    seen.add(t.id);
    seen.add(cloudKey);
    out.push(t);
  }
  return out;
}

export class LibrarySyncService {
  private readonly client: SupabaseClient | null;
  private realtimeChannel: RealtimeChannel | null = null;
  private pendingQueue: PlaylistSyncQueueItem[];

  constructor(client: SupabaseClient | null = authSupabase) {
    this.client = client;
    this.pendingQueue = loadPlaylistSyncQueue();
  }

  getPendingSyncQueue(): PlaylistSyncQueueItem[] {
    return [...this.pendingQueue];
  }

  private enqueueSyncOp(item: PlaylistSyncQueueItem): void {
    this.pendingQueue = [...this.pendingQueue, item];
    savePlaylistSyncQueue(this.pendingQueue);
  }

  private async resolveAuthenticatedUserId(explicitUserId?: string | null): Promise<string | null> {
    if (!this.client) return null;
    try {
      const { data, error } = await this.client.auth.getUser();
      if (!error && data.user?.id) {
        return data.user.id;
      }
    } catch {
      // Fallback below if session check fails transiently
    }
    return explicitUserId ?? null;
  }

  async flushPlaylistSyncQueue(userIdOverride?: string | null): Promise<void> {
    if (!this.client || this.pendingQueue.length === 0) return;
    const userId = await this.resolveAuthenticatedUserId(userIdOverride);
    if (!userId) return;

    const remaining: PlaylistSyncQueueItem[] = [];
    for (let i = 0; i < this.pendingQueue.length; i += 1) {
      const item = this.pendingQueue[i];
      try {
        if (item.op === 'upsert_playlist') {
          const { error } = await this.client.from('playlists').upsert(
            {
              id: toValidUuid(item.playlistId),
              user_id: userId,
              name: item.name,
              description: item.description,
              cover_url: item.cover_url,
              is_public: item.is_public,
            },
            { onConflict: 'id' }
          );
          if (error) remaining.push(item);
        } else if (item.op === 'delete_playlist') {
          const { error } = await this.client
            .from('playlists')
            .delete()
            .eq('id', toValidUuid(item.playlistId))
            .eq('user_id', userId);
          if (error) remaining.push(item);
        } else if (item.op === 'upsert_track') {
          const { error } = await this.client.from('playlist_tracks').upsert(
            {
              id: generateUuidV4(),
              playlist_id: toValidUuid(item.playlistId),
              track_id: getCloudTrackId(item.track),
              title: item.track.title,
              artist: item.track.artist,
              album: item.track.album ?? null,
              artwork_url: item.track.coverUrl || null,
              duration_ms: Math.max(0, Math.round((item.track.durationSec || 0) * 1000)),
              source: mapTrackSourceToSql(item.track),
              position: item.position,
            },
            { onConflict: 'playlist_id,track_id' }
          );
          if (error) remaining.push(item);
        } else if (item.op === 'remove_track') {
          const { error } = await this.client
            .from('playlist_tracks')
            .delete()
            .eq('playlist_id', toValidUuid(item.playlistId))
            .in('track_id', item.trackIds);
          if (error) remaining.push(item);
        }
      } catch {
        remaining.push(item);
      }
    }

    this.pendingQueue = remaining;
    savePlaylistSyncQueue(remaining);
  }

  // --------------------------------------------------------------------------
  // Favorites (Client A table: favorites { user_id, track_id })
  // --------------------------------------------------------------------------
  async toggleLike(
    track: Track,
    userId: string | null,
    currentLiked: Track[] = loadLocalLiked()
  ): Promise<{ likedTracks: Track[]; isLiked: boolean }> {
    const exists = currentLiked.some((t) => t.id === track.id);
    const optimistic = exists
      ? currentLiked.filter((t) => t.id !== track.id)
      : [track, ...currentLiked];

    saveLocalLiked(optimistic);

    if (this.client && userId) {
      try {
        if (exists) {
          await this.client
            .from('favorites')
            .delete()
            .eq('user_id', userId)
            .eq('track_id', track.id);
        } else {
          await this.client.from('favorites').upsert(
            {
              user_id: userId,
              track_id: track.id,
            },
            { onConflict: 'user_id,track_id' }
          );
        }
      } catch {
        // Keep optimistic local cache if network fails
      }
    }

    return { likedTracks: optimistic, isLiked: !exists };
  }

  async pullFavorites(
    userId: string,
    knownCatalog: readonly Track[] = []
  ): Promise<{ favoriteTrackIds: string[]; likedTracks: Track[] }> {
    const localLiked = loadLocalLiked();
    if (!this.client || !userId) {
      return {
        favoriteTrackIds: localLiked.map((t) => t.id),
        likedTracks: localLiked,
      };
    }

    try {
      const { data, error } = await this.client
        .from('favorites')
        .select('user_id, track_id')
        .eq('user_id', userId);

      if (error || !Array.isArray(data)) {
        return {
          favoriteTrackIds: localLiked.map((t) => t.id),
          likedTracks: localLiked,
        };
      }

      const ids = data
        .map((row) => String((row as Record<string, unknown>).track_id ?? ''))
        .filter(Boolean);
      const historyMap = new Map(
        loadLocalPlaybackHistory().map((h) => [h.track_id, historyEntryToTrack(h)])
      );
      const catalogMap = new Map<string, Track>();
      for (const t of [...localLiked, ...knownCatalog]) {
        catalogMap.set(t.id, t);
      }

      const resolved: Track[] = ids.map((id) => {
        const found = catalogMap.get(id) ?? historyMap.get(id);
        if (found) return found;
        return {
          id,
          title: `Track ${id}`,
          artist: 'NOCTY Cloud',
          coverUrl: '',
          durationSec: 0,
          sourcePlatform: 'stream',
        };
      });

      saveLocalLiked(resolved);
      return { favoriteTrackIds: ids, likedTracks: resolved };
    } catch {
      return {
        favoriteTrackIds: localLiked.map((t) => t.id),
        likedTracks: localLiked,
      };
    }
  }

  async syncFavoritesOnLogin(
    userId: string,
    localLiked: readonly Track[],
    knownCatalog: readonly Track[] = []
  ): Promise<Track[]> {
    if (!this.client || !userId) {
      return [...localLiked];
    }

    if (localLiked.length > 0) {
      try {
        await this.client.from('favorites').upsert(
          localLiked.map((t) => ({
            user_id: userId,
            track_id: t.id,
          })),
          { onConflict: 'user_id,track_id' }
        );
      } catch {
        // Non-fatal sync error
      }
    }

    const pulled = await this.pullFavorites(userId, [...localLiked, ...knownCatalog]);
    return pulled.likedTracks;
  }

  // --------------------------------------------------------------------------
  // Playback History (Client A table: playback_history)
  // --------------------------------------------------------------------------
  async recordPlaybackHistory(
    track: Track,
    durationListenedMs: number,
    userId: string | null
  ): Promise<PlaybackHistoryEntry[]> {
    const entry: PlaybackHistoryEntry = {
      id: generateUuidV4(),
      user_id: userId ?? undefined,
      track_id: track.id,
      title: track.title,
      artist: track.artist,
      album: track.album ?? '',
      cover_url: track.coverUrl ?? '',
      duration_listened_ms: Math.max(0, Math.round(durationListenedMs)),
      played_at_ms: Date.now(),
    };

    const existing = loadLocalPlaybackHistory().filter(
      (item) => item.track_id !== track.id
    );
    const updated = [entry, ...existing].slice(0, MAX_PLAYBACK_HISTORY);
    saveLocalPlaybackHistory(updated);

    if (this.client && userId) {
      try {
        await this.client.from('playback_history').upsert(
          {
            id: entry.id,
            user_id: userId,
            track_id: entry.track_id,
            title: entry.title,
            artist: entry.artist,
            album: entry.album,
            cover_url: entry.cover_url,
            duration_listened_ms: entry.duration_listened_ms,
            played_at_ms: entry.played_at_ms,
          },
          { onConflict: 'id' }
        );
      } catch {
        // Keep local history if offline
      }
    }

    return updated;
  }

  async syncPlaybackHistoryOnLogin(userId: string): Promise<PlaybackHistoryEntry[]> {
    const localHistory = loadLocalPlaybackHistory().slice(0, MAX_PLAYBACK_HISTORY);
    if (!this.client || !userId) {
      return localHistory;
    }

    if (localHistory.length > 0) {
      try {
        await this.client.from('playback_history').upsert(
          localHistory.map((item) => ({
            id: item.id || generateUuidV4(),
            user_id: userId,
            track_id: item.track_id,
            title: item.title,
            artist: item.artist,
            album: item.album,
            cover_url: item.cover_url,
            duration_listened_ms: Math.round(item.duration_listened_ms || 0),
            played_at_ms: Math.round(item.played_at_ms || Date.now()),
          })),
          { onConflict: 'id' }
        );
      } catch {
        // Non-fatal batch upsert error
      }
    }

    return this.pullPlaybackHistory(userId, localHistory);
  }

  async pullPlaybackHistory(
    userId: string,
    localFallback: PlaybackHistoryEntry[] = loadLocalPlaybackHistory()
  ): Promise<PlaybackHistoryEntry[]> {
    if (!this.client || !userId) {
      return localFallback;
    }

    try {
      const { data, error } = await this.client
        .from('playback_history')
        .select(
          'id, user_id, track_id, title, artist, album, cover_url, duration_listened_ms, played_at_ms'
        )
        .eq('user_id', userId)
        .order('played_at_ms', { ascending: false })
        .limit(MAX_PLAYBACK_HISTORY);

      if (error || !Array.isArray(data)) {
        return localFallback;
      }

      const cloudRows = data.map((row) => mapHistoryRow(row as Record<string, unknown>));
      const mergedMap = new Map<string, PlaybackHistoryEntry>();
      for (const row of [...cloudRows, ...localFallback]) {
        const prev = mergedMap.get(row.track_id);
        if (!prev || row.played_at_ms > prev.played_at_ms) {
          mergedMap.set(row.track_id, row);
        }
      }

      const merged = Array.from(mergedMap.values())
        .sort((a, b) => b.played_at_ms - a.played_at_ms)
        .slice(0, MAX_PLAYBACK_HISTORY);

      saveLocalPlaybackHistory(merged);
      return merged;
    } catch {
      return localFallback;
    }
  }

  // --------------------------------------------------------------------------
  // Playlists Hybrid Local-First + Client A SQL Sync
  // Tables: public.playlists & public.playlist_tracks (artwork_url, NO user_id)
  // --------------------------------------------------------------------------
  async fetchPlaylists(
    localFallback: DesktopPlaylist[] = loadLocalPlaylists()
  ): Promise<DesktopPlaylist[]> {
    const userId = await this.resolveAuthenticatedUserId();
    if (!this.client || !userId) {
      return localFallback;
    }

    try {
      await this.flushPlaylistSyncQueue(userId);

      const { data: plRows, error: plErr } = await this.client
        .from('playlists')
        .select('id, user_id, name, description, cover_url, is_public, created_at, updated_at')
        .eq('user_id', userId)
        .order('updated_at', { ascending: false });

      if (plErr || !Array.isArray(plRows)) {
        return localFallback;
      }

      const playlistIds = plRows
        .map((row) => String((row as Record<string, unknown>).id ?? ''))
        .filter(Boolean);

      const tracksByPlaylistId = new Map<string, Track[]>();
      if (playlistIds.length > 0) {
        const { data: trackRows, error: trErr } = await this.client
          .from('playlist_tracks')
          .select(
            'id, playlist_id, track_id, title, artist, album, artwork_url, duration_ms, source, position, added_at'
          )
          .in('playlist_id', playlistIds)
          .order('position', { ascending: true });

        if (!trErr && Array.isArray(trackRows)) {
          for (const raw of trackRows) {
            const row = raw as Record<string, unknown>;
            const pid = String(row.playlist_id ?? '');
            if (!pid) continue;
            const list = tracksByPlaylistId.get(pid) ?? [];
            list.push(mapSqlTrackRowToTrack(row));
            tracksByPlaylistId.set(pid, list);
          }
        }
      }

      const localByUuid = new Map<string, DesktopPlaylist>();
      for (const localPl of localFallback) {
        localByUuid.set(localPl.id, localPl);
        localByUuid.set(toValidUuid(localPl.id), localPl);
      }

      const merged: DesktopPlaylist[] = [];
      const seenCloudIds = new Set<string>();

      for (const raw of plRows) {
        const row = raw as Record<string, unknown>;
        const id = String(row.id ?? '');
        if (!id) continue;
        seenCloudIds.add(id);

        const cloudTracks = tracksByPlaylistId.get(id) ?? [];
        const localMatch = localByUuid.get(id);
        const combinedTracks = dedupeTracks([
          ...cloudTracks,
          ...(localMatch?.tracks ?? []),
        ]);

        merged.push({
          id,
          name: String(row.name ?? localMatch?.name ?? 'Playlist'),
          description: row.description !== undefined ? (row.description as string | null) : localMatch?.description ?? null,
          cover_url:
            row.cover_url !== undefined
              ? (row.cover_url as string | null)
              : localMatch?.cover_url ?? combinedTracks[0]?.coverUrl ?? null,
          is_public: Boolean(row.is_public),
          created_at: row.created_at ? String(row.created_at) : localMatch?.created_at,
          updated_at: row.updated_at ? String(row.updated_at) : localMatch?.updated_at,
          tracks: combinedTracks,
        });
      }

      // Preserve any local-only playlists that aren't in cloud yet (e.g. offline created)
      for (const localPl of localFallback) {
        const canonicalId = toValidUuid(localPl.id);
        if (!seenCloudIds.has(localPl.id) && !seenCloudIds.has(canonicalId)) {
          merged.push(localPl);
        }
      }

      saveLocalPlaylists(merged);
      return merged;
    } catch {
      return localFallback;
    }
  }

  async syncPlaylistsOnLogin(
    userId: string,
    localPlaylists: readonly DesktopPlaylist[]
  ): Promise<DesktopPlaylist[]> {
    if (!this.client || !userId) {
      return [...localPlaylists];
    }

    await this.flushPlaylistSyncQueue(userId);
    return this.fetchPlaylists([...localPlaylists]);
  }

  async createPlaylist(
    name: string,
    description: string | null = null,
    coverUrl: string | null = null,
    isPublic = false,
    currentPlaylists: DesktopPlaylist[] = loadLocalPlaylists()
  ): Promise<{ playlist: DesktopPlaylist; playlists: DesktopPlaylist[] }> {
    const cleanName = name.trim() || `Playlist #${currentPlaylists.length + 1}`;
    const nowIso = new Date().toISOString();
    const newPlaylist: DesktopPlaylist = {
      id: generateUuidV4(),
      name: cleanName,
      description,
      cover_url: coverUrl,
      is_public: isPublic,
      created_at: nowIso,
      updated_at: nowIso,
      tracks: [],
    };
    const next = [newPlaylist, ...currentPlaylists];
    saveLocalPlaylists(next);

    const userId = await this.resolveAuthenticatedUserId();
    if (this.client && userId) {
      try {
        const { error } = await this.client.from('playlists').upsert(
          {
            id: newPlaylist.id,
            user_id: userId,
            name: newPlaylist.name,
            description: newPlaylist.description ?? null,
            cover_url: newPlaylist.cover_url ?? null,
            is_public: Boolean(newPlaylist.is_public),
          },
          { onConflict: 'id' }
        );
        if (error) {
          this.enqueueSyncOp({
            op: 'upsert_playlist',
            playlistId: newPlaylist.id,
            name: newPlaylist.name,
            description: newPlaylist.description ?? null,
            cover_url: newPlaylist.cover_url ?? null,
            is_public: Boolean(newPlaylist.is_public),
            queuedAt: Date.now(),
          });
        }
      } catch {
        this.enqueueSyncOp({
          op: 'upsert_playlist',
          playlistId: newPlaylist.id,
          name: newPlaylist.name,
          description: newPlaylist.description ?? null,
          cover_url: newPlaylist.cover_url ?? null,
          is_public: Boolean(newPlaylist.is_public),
          queuedAt: Date.now(),
        });
      }
    } else if (this.client) {
      this.enqueueSyncOp({
        op: 'upsert_playlist',
        playlistId: newPlaylist.id,
        name: newPlaylist.name,
        description: newPlaylist.description ?? null,
        cover_url: newPlaylist.cover_url ?? null,
        is_public: Boolean(newPlaylist.is_public),
        queuedAt: Date.now(),
      });
    }

    return { playlist: newPlaylist, playlists: next };
  }

  async updatePlaylist(
    id: string,
    patch: PlaylistPatch,
    currentPlaylists: DesktopPlaylist[] = loadLocalPlaylists()
  ): Promise<DesktopPlaylist[]> {
    const cleanName = patch.name !== undefined ? patch.name.trim() : undefined;
    if (patch.name !== undefined && !cleanName) {
      return currentPlaylists;
    }

    const nowIso = new Date().toISOString();
    let updatedTarget: DesktopPlaylist | null = null;
    const next = currentPlaylists.map((pl) => {
      if (pl.id !== id) return pl;
      const merged: DesktopPlaylist = {
        ...pl,
        name: cleanName ?? pl.name,
        description: patch.description !== undefined ? patch.description : pl.description,
        cover_url: patch.cover_url !== undefined ? patch.cover_url : pl.cover_url,
        is_public: patch.is_public !== undefined ? patch.is_public : pl.is_public,
        updated_at: nowIso,
      };
      updatedTarget = merged;
      return merged;
    });

    if (!updatedTarget) return currentPlaylists;
    saveLocalPlaylists(next);

    const target = updatedTarget as DesktopPlaylist;
    const validUuid = toValidUuid(id);
    const userId = await this.resolveAuthenticatedUserId();

    if (this.client && userId) {
      try {
        const { error } = await this.client.from('playlists').upsert(
          {
            id: validUuid,
            user_id: userId,
            name: target.name,
            description: target.description ?? null,
            cover_url: target.cover_url ?? null,
            is_public: Boolean(target.is_public),
          },
          { onConflict: 'id' }
        );
        if (error) {
          this.enqueueSyncOp({
            op: 'upsert_playlist',
            playlistId: validUuid,
            name: target.name,
            description: target.description ?? null,
            cover_url: target.cover_url ?? null,
            is_public: Boolean(target.is_public),
            queuedAt: Date.now(),
          });
        }
      } catch {
        this.enqueueSyncOp({
          op: 'upsert_playlist',
          playlistId: validUuid,
          name: target.name,
          description: target.description ?? null,
          cover_url: target.cover_url ?? null,
          is_public: Boolean(target.is_public),
          queuedAt: Date.now(),
        });
      }
    } else if (this.client) {
      this.enqueueSyncOp({
        op: 'upsert_playlist',
        playlistId: validUuid,
        name: target.name,
        description: target.description ?? null,
        cover_url: target.cover_url ?? null,
        is_public: Boolean(target.is_public),
        queuedAt: Date.now(),
      });
    }

    return next;
  }

  async deletePlaylist(
    id: string,
    currentPlaylists: DesktopPlaylist[] = loadLocalPlaylists()
  ): Promise<DesktopPlaylist[]> {
    const next = currentPlaylists.filter((pl) => pl.id !== id);
    saveLocalPlaylists(next);

    const validUuid = toValidUuid(id);
    const userId = await this.resolveAuthenticatedUserId();

    if (this.client && userId) {
      try {
        const { error } = await this.client
          .from('playlists')
          .delete()
          .eq('id', validUuid)
          .eq('user_id', userId);
        if (error) {
          this.enqueueSyncOp({
            op: 'delete_playlist',
            playlistId: validUuid,
            queuedAt: Date.now(),
          });
        }
      } catch {
        this.enqueueSyncOp({
          op: 'delete_playlist',
          playlistId: validUuid,
          queuedAt: Date.now(),
        });
      }
    } else if (this.client) {
      this.enqueueSyncOp({
        op: 'delete_playlist',
        playlistId: validUuid,
        queuedAt: Date.now(),
      });
    }

    return next;
  }

  async addTrackToPlaylist(
    playlistId: string,
    track: Track,
    currentPlaylists: DesktopPlaylist[] = loadLocalPlaylists()
  ): Promise<DesktopPlaylist[]> {
    const cloudTrackId = getCloudTrackId(track);
    let targetPlaylist: DesktopPlaylist | null = null;
    let trackPosition = 0;

    const next = currentPlaylists.map((pl) => {
      if (pl.id !== playlistId) return pl;
      const alreadyExists = pl.tracks.some(
        (t) => trackMatchesKey(t, track.id) || trackMatchesKey(t, cloudTrackId)
      );
      if (alreadyExists) {
        targetPlaylist = pl;
        return pl;
      }
      trackPosition = pl.tracks.length;
      const updated: DesktopPlaylist = {
        ...pl,
        updated_at: new Date().toISOString(),
        tracks: [...pl.tracks, track],
      };
      targetPlaylist = updated;
      return updated;
    });

    saveLocalPlaylists(next);
    if (!targetPlaylist) return next;

    const plRef = targetPlaylist as DesktopPlaylist;
    const validPlaylistUuid = toValidUuid(playlistId);
    const userId = await this.resolveAuthenticatedUserId();

    if (this.client && userId) {
      try {
        // Ensure parent playlist exists in Cloud before inserting playlist_tracks FK row
        await this.client.from('playlists').upsert(
          {
            id: validPlaylistUuid,
            user_id: userId,
            name: plRef.name,
            description: plRef.description ?? null,
            cover_url: plRef.cover_url ?? null,
            is_public: Boolean(plRef.is_public),
          },
          { onConflict: 'id' }
        );

        // Note: NO user_id on playlist_tracks; artwork_url instead of cover_url
        const { error } = await this.client.from('playlist_tracks').upsert(
          {
            id: generateUuidV4(),
            playlist_id: validPlaylistUuid,
            track_id: cloudTrackId,
            title: track.title,
            artist: track.artist,
            album: track.album ?? null,
            artwork_url: track.coverUrl || null,
            duration_ms: Math.max(0, Math.round((track.durationSec || 0) * 1000)),
            source: mapTrackSourceToSql(track),
            position: trackPosition,
          },
          { onConflict: 'playlist_id,track_id' }
        );

        if (error) {
          this.enqueueSyncOp({
            op: 'upsert_track',
            playlistId: validPlaylistUuid,
            track,
            position: trackPosition,
            queuedAt: Date.now(),
          });
        }
      } catch {
        this.enqueueSyncOp({
          op: 'upsert_track',
          playlistId: validPlaylistUuid,
          track,
          position: trackPosition,
          queuedAt: Date.now(),
        });
      }
    } else if (this.client) {
      this.enqueueSyncOp({
        op: 'upsert_track',
        playlistId: validPlaylistUuid,
        track,
        position: trackPosition,
        queuedAt: Date.now(),
      });
    }

    return next;
  }

  async removeTrackFromPlaylist(
    playlistId: string,
    trackId: string,
    currentPlaylists: DesktopPlaylist[] = loadLocalPlaylists()
  ): Promise<DesktopPlaylist[]> {
    const existingPl = currentPlaylists.find((pl) => pl.id === playlistId);
    const matchedTrack = existingPl?.tracks.find((t) => trackMatchesKey(t, trackId));
    const candidateTrackIds = Array.from(
      new Set([trackId, matchedTrack ? getCloudTrackId(matchedTrack) : trackId].filter(Boolean))
    );

    const next = currentPlaylists.map((pl) =>
      pl.id === playlistId
        ? {
            ...pl,
            updated_at: new Date().toISOString(),
            tracks: pl.tracks.filter(
              (t) =>
                !trackMatchesKey(t, trackId) &&
                (!matchedTrack || !trackMatchesKey(t, getCloudTrackId(matchedTrack)))
            ),
          }
        : pl
    );
    saveLocalPlaylists(next);

    const validPlaylistUuid = toValidUuid(playlistId);
    const userId = await this.resolveAuthenticatedUserId();

    if (this.client && userId) {
      try {
        const { error } = await this.client
          .from('playlist_tracks')
          .delete()
          .eq('playlist_id', validPlaylistUuid)
          .in('track_id', candidateTrackIds);
        if (error) {
          this.enqueueSyncOp({
            op: 'remove_track',
            playlistId: validPlaylistUuid,
            trackIds: candidateTrackIds,
            queuedAt: Date.now(),
          });
        }
      } catch {
        this.enqueueSyncOp({
          op: 'remove_track',
          playlistId: validPlaylistUuid,
          trackIds: candidateTrackIds,
          queuedAt: Date.now(),
        });
      }
    } else if (this.client) {
      this.enqueueSyncOp({
        op: 'remove_track',
        playlistId: validPlaylistUuid,
        trackIds: candidateTrackIds,
        queuedAt: Date.now(),
      });
    }

    return next;
  }

  // --------------------------------------------------------------------------
  // Client A Realtime Subscriptions (favorites, playback_history, playlists, playlist_tracks)
  // --------------------------------------------------------------------------
  subscribeRealtime(
    userId: string,
    callbacks: LibraryRealtimeCallbacks,
    getKnownCatalog?: () => readonly Track[]
  ): () => void {
    this.unsubscribeRealtime();

    if (!this.client || !userId) {
      return () => {};
    }

    this.realtimeChannel = this.client
      .channel(`library-sync:${userId}`)
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'favorites',
          filter: `user_id=eq.${userId}`,
        },
        () => {
          void this.pullFavorites(userId, getKnownCatalog?.() ?? []).then((res) => {
            callbacks.onFavoritesUpdated?.(res.favoriteTrackIds, res.likedTracks);
          });
        }
      )
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'playback_history',
          filter: `user_id=eq.${userId}`,
        },
        () => {
          void this.pullPlaybackHistory(userId).then((entries) => {
            callbacks.onHistoryUpdated?.(entries);
          });
        }
      )
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'playlists',
          filter: `user_id=eq.${userId}`,
        },
        () => {
          void this.fetchPlaylists().then((pls) => {
            callbacks.onPlaylistsUpdated?.(pls);
          });
        }
      )
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'playlist_tracks',
        },
        () => {
          void this.fetchPlaylists().then((pls) => {
            callbacks.onPlaylistsUpdated?.(pls);
          });
        }
      )
      .subscribe();

    return () => {
      this.unsubscribeRealtime();
    };
  }

  unsubscribeRealtime(): void {
    if (this.realtimeChannel && this.client) {
      void this.client.removeChannel(this.realtimeChannel);
      this.realtimeChannel = null;
    }
  }
}

export const librarySyncService = new LibrarySyncService();
