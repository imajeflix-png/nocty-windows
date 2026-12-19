import { isDesktopRuntime, tauriInvoke } from '../lib/desktopBridge';
import {
  groupAlbumReleases,
  searchItunesDualMarketMetadata,
  type AlbumRelease,
  type HomeDiscoveryBundle,
} from '../services/itunesSearch';
import type { Track } from '../types/music';

export interface RustCatalogTrack {
  id: string;
  title: string;
  artist: string;
  album?: string | null;
  durationSec: number;
  coverUrl: string;
  videoId?: string | null;
  releaseYear?: number | null;
  genre?: string | null;
  region?: string | null;
  sourcePlatform?: string;
}

export interface SearchCatalogOptions {
  limit?: number;
  signal?: AbortSignal;
  fetchFn?: typeof fetch;
  invokeFn?: <T = unknown>(cmd: string, args?: Record<string, unknown>) => Promise<T | null>;
  isDesktop?: boolean;
}

const HOME_SEED_QUERIES = ['Hindia', 'Tulus', 'Nadin Amizah', 'Bernadya'] as const;

export function mapRustCatalogTrackToTrack(item: RustCatalogTrack): Track {
  return {
    id: item.id,
    title: item.title.trim(),
    artist: item.artist.trim(),
    album: item.album?.trim() || undefined,
    durationSec: Number.isFinite(item.durationSec) && item.durationSec > 0 ? item.durationSec : 180,
    coverUrl: item.coverUrl?.trim() || '',
    videoId: item.videoId?.trim() || undefined,
    releaseYear: item.releaseYear ?? undefined,
    genre: item.genre?.trim() || 'Musik',
    region: item.region?.trim() || 'id',
    sourcePlatform: item.sourcePlatform === 'ytmusic' ? 'ytmusic' : 'stream',
    previewUrl: undefined,
  };
}

export async function searchCatalog(
  query: string,
  options: SearchCatalogOptions = {}
): Promise<Track[]> {
  const clean = query.trim();
  if (!clean) {
    return [];
  }
  if (options.signal?.aborted) {
    throw new DOMException('Aborted', 'AbortError');
  }

  const desktop = options.isDesktop ?? isDesktopRuntime();
  const invoke = options.invokeFn ?? tauriInvoke;

  if (desktop) {
    const nativeResults = await invoke<RustCatalogTrack[]>('search_catalog', { query: clean });
    if (options.signal?.aborted) {
      throw new DOMException('Aborted', 'AbortError');
    }
    if (Array.isArray(nativeResults) && nativeResults.length > 0) {
      return nativeResults.slice(0, options.limit ?? 20).map(mapRustCatalogTrackToTrack);
    }
  }

  // Browser preview / last-ditch metadata-only fallback (NEVER returns previewUrl)
  return searchItunesDualMarketMetadata(clean, {
    limit: options.limit ?? 20,
    signal: options.signal,
    fetchFn: options.fetchFn,
  });
}

export async function loadHomeDiscovery(
  options: SearchCatalogOptions = {}
): Promise<HomeDiscoveryBundle> {
  const results = await Promise.allSettled(
    HOME_SEED_QUERIES.map((seed) =>
      searchCatalog(seed, {
        limit: 8,
        signal: options.signal,
        fetchFn: options.fetchFn,
        invokeFn: options.invokeFn,
        isDesktop: options.isDesktop,
      })
    )
  );

  const buckets: Track[][] = results.map((res) => (res.status === 'fulfilled' ? res.value : []));

  const interleaved: Track[] = [];
  const seen = new Set<string>();
  const maxLen = Math.max(0, ...buckets.map((b) => b.length));

  for (let i = 0; i < maxLen; i += 1) {
    for (const bucket of buckets) {
      const candidate = bucket[i];
      if (candidate && !seen.has(candidate.id)) {
        seen.add(candidate.id);
        interleaved.push({ ...candidate, previewUrl: undefined });
      }
    }
  }

  const quickPicks = interleaved.slice(0, 6);
  const releases: AlbumRelease[] = groupAlbumReleases(interleaved).slice(0, 12);
  const topTracks = interleaved.slice(0, 16);

  return {
    quickPicks,
    releases,
    topTracks,
  };
}
