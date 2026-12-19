import type { LyricLine, Track } from '../types/music';

export interface ItunesSearchResultItem {
  wrapperType?: string;
  kind?: string;
  trackId?: number;
  collectionId?: number;
  artistName?: string;
  trackName?: string;
  collectionName?: string;
  artworkUrl100?: string;
  artworkUrl60?: string;
  trackTimeMillis?: number;
  primaryGenreName?: string;
  releaseDate?: string;
  country?: string;
}

export interface ItunesSearchResponse {
  resultCount: number;
  results: ItunesSearchResultItem[];
}

export interface AlbumRelease {
  id: string;
  title: string;
  artist: string;
  coverUrl: string;
  releaseYear?: number;
  tracks: Track[];
}

export interface HomeDiscoveryBundle {
  quickPicks: Track[];
  releases: AlbumRelease[];
  topTracks: Track[];
}

const ITUNES_SEARCH_BASE = 'https://itunes.apple.com/search';

export function upgradeArtworkUrl(url?: string): string {
  if (!url || !url.trim()) {
    return '';
  }
  return url
    .trim()
    .replace(/100x100bb/g, '1000x1000bb')
    .replace(/60x60bb/g, '1000x1000bb')
    .replace(/30x30bb/g, '1000x1000bb');
}

export function mapItunesResultToTrack(item: ItunesSearchResultItem): Track | null {
  if (!item || !item.trackName || !item.artistName) {
    return null;
  }

  const trackId = item.trackId ? String(item.trackId) : `${item.artistName}-${item.trackName}`;
  const coverUrl = upgradeArtworkUrl(item.artworkUrl100 || item.artworkUrl60);
  const rawYear = item.releaseDate ? Number.parseInt(item.releaseDate.slice(0, 4), 10) : undefined;
  const releaseYear = rawYear && Number.isFinite(rawYear) ? rawYear : undefined;

  const durationSec =
    item.trackTimeMillis && item.trackTimeMillis > 0
      ? Math.max(1, Math.round(item.trackTimeMillis / 1000))
      : 180;

  return {
    id: `itunes-${trackId}`,
    title: item.trackName.trim(),
    artist: item.artistName.trim(),
    album: item.collectionName?.trim() || 'Single',
    durationSec,
    coverUrl,
    previewUrl: undefined,
    collectionId: item.collectionId ? String(item.collectionId) : undefined,
    releaseYear,
    genre: item.primaryGenreName?.trim() || 'Musik',
    region: item.country === 'IDN' ? 'id' : 'global',
    sourcePlatform: 'stream',
  };
}

export function groupAlbumReleases(tracks: readonly Track[]): AlbumRelease[] {
  const map = new Map<string, AlbumRelease>();

  for (const track of tracks) {
    const albumName = track.album?.trim() || track.title;
    const key = track.collectionId || `${track.artist.toLowerCase()}::${albumName.toLowerCase()}`;
    const existing = map.get(key);
    if (existing) {
      existing.tracks.push(track);
    } else {
      map.set(key, {
        id: key,
        title: albumName,
        artist: track.artist,
        coverUrl: track.coverUrl,
        releaseYear: track.releaseYear,
        tracks: [track],
      });
    }
  }

  return Array.from(map.values());
}

export async function searchItunesTracks(
  term: string,
  options: {
    limit?: number;
    country?: string;
    signal?: AbortSignal;
    fetchFn?: typeof fetch;
  } = {}
): Promise<Track[]> {
  const cleanTerm = term.trim();
  if (!cleanTerm) {
    return [];
  }

  const limit = options.limit ?? 20;
  const country = options.country ?? 'ID';
  const fetchFn = options.fetchFn ?? fetch;

  const url = `${ITUNES_SEARCH_BASE}?term=${encodeURIComponent(cleanTerm)}&media=music&entity=song&limit=${limit}&country=${encodeURIComponent(country)}`;

  const response = await fetchFn(url, {
    method: 'GET',
    signal: options.signal,
  });

  if (!response.ok) {
    throw new Error(`Gagal memuat pencarian (${response.status})`);
  }

  const payload = (await response.json()) as ItunesSearchResponse;
  const tracks: Track[] = [];
  const seenIds = new Set<string>();

  for (const item of payload.results ?? []) {
    const mapped = mapItunesResultToTrack(item);
    if (mapped && !seenIds.has(mapped.id)) {
      seenIds.add(mapped.id);
      tracks.push(mapped);
    }
  }

  return tracks;
}

export async function searchItunesDualMarketMetadata(
  term: string,
  options: {
    limit?: number;
    signal?: AbortSignal;
    fetchFn?: typeof fetch;
  } = {}
): Promise<Track[]> {
  const cleanTerm = term.trim();
  if (!cleanTerm) {
    return [];
  }

  const [idRes, usRes] = await Promise.allSettled([
    searchItunesTracks(cleanTerm, {
      limit: options.limit ?? 20,
      country: 'ID',
      signal: options.signal,
      fetchFn: options.fetchFn,
    }),
    searchItunesTracks(cleanTerm, {
      limit: options.limit ?? 20,
      country: 'US',
      signal: options.signal,
      fetchFn: options.fetchFn,
    }),
  ]);

  const merged: Track[] = [];
  const seen = new Set<string>();
  const buckets = [
    idRes.status === 'fulfilled' ? idRes.value : [],
    usRes.status === 'fulfilled' ? usRes.value : [],
  ];

  for (const list of buckets) {
    for (const track of list) {
      const dedupeKey = `${track.artist.toLowerCase()}::${track.title.toLowerCase()}`;
      if (!seen.has(dedupeKey)) {
        seen.add(dedupeKey);
        merged.push({ ...track, previewUrl: undefined });
      }
    }
  }

  return merged.slice(0, options.limit ?? 20);
}

const HOME_SEED_QUERIES = ['Hindia', 'Tulus', 'Nadin Amizah', 'Bernadya'] as const;

export async function loadHomeDiscoveryTracks(
  options: {
    signal?: AbortSignal;
    fetchFn?: typeof fetch;
  } = {}
): Promise<HomeDiscoveryBundle> {
  const results = await Promise.allSettled(
    HOME_SEED_QUERIES.map((q) =>
      searchItunesTracks(q, {
        limit: 8,
        country: 'ID',
        signal: options.signal,
        fetchFn: options.fetchFn,
      })
    )
  );

  const buckets: Track[][] = results.map((res) =>
    res.status === 'fulfilled' ? res.value : []
  );

  const interleaved: Track[] = [];
  const seen = new Set<string>();
  const maxLen = Math.max(0, ...buckets.map((b) => b.length));

  for (let i = 0; i < maxLen; i += 1) {
    for (const bucket of buckets) {
      const candidate = bucket[i];
      if (candidate && !seen.has(candidate.id)) {
        seen.add(candidate.id);
        interleaved.push(candidate);
      }
    }
  }

  const quickPicks = interleaved.slice(0, 6);
  const releases = groupAlbumReleases(interleaved).slice(0, 12);
  const topTracks = interleaved.slice(0, 16);

  return {
    quickPicks,
    releases,
    topTracks,
  };
}

export function buildPreviewLyricsForTrack(track: Track | null): LyricLine[] {
  if (!track) {
    return [];
  }
  const albumLabel = track.album ? ` dari ${track.album}` : '';
  return [
    { timeMs: 0, text: `${track.title}` },
    { timeMs: 4000, text: `${track.artist}${albumLabel}` },
    { timeMs: 10000, text: 'Menyinkronkan audio penuh melalui NOCTY Desktop' },
    { timeMs: 18000, text: 'Ketuk baris atau geser seek bar untuk melompat ke bagian lagu' },
  ];
}
