import { parseLrc } from '../engine/LyricsEngine';
import type { LyricLine, Track } from '../types/music';

export type LyricsSource = 'lrclib-synced' | 'lrclib-plain' | 'none';

export interface SyncedLyricLine extends LyricLine {
  timeSec: number;
}

export interface LyricsFetchResult {
  lines: SyncedLyricLine[];
  isSynced: boolean;
  source: LyricsSource;
  plainText?: string;
}

interface LrclibTrackRecord {
  id?: number;
  trackName?: string;
  artistName?: string;
  duration?: number;
  plainLyrics?: string | null;
  syncedLyrics?: string | null;
}

interface CachedLyricsEntry {
  result: LyricsFetchResult;
  cachedAt: number;
}

const LYRICS_CACHE_KEY = 'nocty_lyrics_cache_v1';
const CACHE_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 days
const MAX_CACHE_ENTRIES = 80;
const LRCLIB_BASE_URL = 'https://lrclib.net/api';

function normalizeKey(value: string): string {
  return value
    .toLowerCase()
    .replace(/\([^)]*\)/g, ' ')
    .replace(/\[[^\]]*\]/g, ' ')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

export function buildLyricsCacheKey(title: string, artist: string): string {
  return `${normalizeKey(title)}::${normalizeKey(artist)}`;
}

function cleanSearchTitle(title: string): string {
  return title
    .replace(/\s*[\(\[](?:official\s*(?:music\s*)?video|official\s*audio|lyrics?|visualizer|mv|remaster(?:ed)?(?:\s*\d{4})?)[\)\]]/gi, '')
    .trim();
}

function readLyricsCache(): Record<string, CachedLyricsEntry> {
  if (typeof window === 'undefined' || !window.localStorage) {
    return {};
  }
  try {
    const raw = window.localStorage.getItem(LYRICS_CACHE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, CachedLyricsEntry>;
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function writeLyricsCache(cache: Record<string, CachedLyricsEntry>): void {
  if (typeof window === 'undefined' || !window.localStorage) {
    return;
  }
  try {
    const entries = Object.entries(cache)
      .sort(([, a], [, b]) => b.cachedAt - a.cachedAt)
      .slice(0, MAX_CACHE_ENTRIES);
    window.localStorage.setItem(LYRICS_CACHE_KEY, JSON.stringify(Object.fromEntries(entries)));
  } catch {
    // Ignore storage quota errors
  }
}

export function parsePlainLyrics(plainLyrics: string): SyncedLyricLine[] {
  return plainLyrics
    .split(/\r?\n/)
    .map((row) => row.trim())
    .filter((row) => row.length > 0)
    .map((text) => ({ timeMs: 0, timeSec: 0, text }));
}

export function parseLrclibRecord(record: LrclibTrackRecord | null | undefined): LyricsFetchResult | null {
  if (!record) return null;

  if (typeof record.syncedLyrics === 'string' && record.syncedLyrics.trim().length > 0) {
    const parsed = parseLrc(record.syncedLyrics);
    if (parsed.length > 0) {
      return {
        lines: parsed.map((line) => ({
          timeMs: line.timeMs,
          timeSec: line.timeMs / 1000,
          text: line.text,
        })),
        isSynced: true,
        source: 'lrclib-synced',
        plainText: record.plainLyrics ?? undefined,
      };
    }
  }

  if (typeof record.plainLyrics === 'string' && record.plainLyrics.trim().length > 0) {
    const lines = parsePlainLyrics(record.plainLyrics);
    if (lines.length > 0) {
      return {
        lines,
        isSynced: false,
        source: 'lrclib-plain',
        plainText: record.plainLyrics,
      };
    }
  }

  return null;
}

export interface FetchLyricsOptions {
  signal?: AbortSignal;
  fetchFn?: typeof fetch;
  skipCache?: boolean;
}

function isAbortError(error: unknown): boolean {
  if (error instanceof DOMException && error.name === 'AbortError') {
    return true;
  }
  return (
    typeof error === 'object' &&
    error !== null &&
    'name' in error &&
    (error as { name?: string }).name === 'AbortError'
  );
}

export async function fetchLyricsForTrack(
  track: Pick<Track, 'title' | 'artist' | 'durationSec'>,
  options: FetchLyricsOptions = {}
): Promise<LyricsFetchResult> {
  const cleanTitle = cleanSearchTitle(track.title);
  const cleanArtist = track.artist.trim();

  if (!cleanTitle) {
    return { lines: [], isSynced: false, source: 'none' };
  }

  const cacheKey = buildLyricsCacheKey(cleanTitle, cleanArtist);
  if (!options.skipCache) {
    const cache = readLyricsCache();
    const cached = cache[cacheKey];
    if (cached && Date.now() - cached.cachedAt < CACHE_TTL_MS) {
      return cached.result;
    }
  }

  const fetchFn = options.fetchFn ?? fetch;
  const emptyResult: LyricsFetchResult = { lines: [], isSynced: false, source: 'none' };

  try {
    // 1. Exact LRCLIB match via /api/get
    const getParams = new URLSearchParams({
      track_name: cleanTitle,
      artist_name: cleanArtist,
    });
    if (track.durationSec > 0) {
      getParams.set('duration', String(Math.round(track.durationSec)));
    }

    const exactResp = await fetchFn(`${LRCLIB_BASE_URL}/get?${getParams.toString()}`, {
      method: 'GET',
      signal: options.signal,
    });

    if (exactResp.ok) {
      const exactJson = (await exactResp.json()) as LrclibTrackRecord;
      const parsedExact = parseLrclibRecord(exactJson);
      if (parsedExact) {
        const cache = readLyricsCache();
        cache[cacheKey] = { result: parsedExact, cachedAt: Date.now() };
        writeLyricsCache(cache);
        return parsedExact;
      }
    }

    if (options.signal?.aborted) {
      throw new DOMException('Aborted', 'AbortError');
    }

    // 2. Fallback to LRCLIB /api/search?q={title} {artist}
    const query = `${cleanTitle} ${cleanArtist}`.trim();
    const searchResp = await fetchFn(
      `${LRCLIB_BASE_URL}/search?q=${encodeURIComponent(query)}`,
      {
        method: 'GET',
        signal: options.signal,
      }
    );

    if (searchResp.ok) {
      const list = (await searchResp.json()) as LrclibTrackRecord[];
      if (Array.isArray(list) && list.length > 0) {
        const normTitle = normalizeKey(cleanTitle);
        const normArtist = normalizeKey(cleanArtist);

        // Prefer synced lyrics that match title/artist & duration closely
        const scored = list
          .map((item) => {
            let score = 0;
            if (item.syncedLyrics && item.syncedLyrics.trim().length > 0) score += 50;
            else if (item.plainLyrics && item.plainLyrics.trim().length > 0) score += 10;

            const itemTitle = normalizeKey(item.trackName ?? '');
            const itemArtist = normalizeKey(item.artistName ?? '');
            if (itemTitle && (itemTitle === normTitle || itemTitle.includes(normTitle) || normTitle.includes(itemTitle))) {
              score += 30;
            }
            if (itemArtist && normArtist && (itemArtist.includes(normArtist) || normArtist.includes(itemArtist))) {
              score += 20;
            }
            if (track.durationSec > 0 && typeof item.duration === 'number') {
              const diff = Math.abs(item.duration - track.durationSec);
              if (diff <= 5) score += 20;
              else if (diff <= 15) score += 10;
            }
            return { item, score };
          })
          .sort((a, b) => b.score - a.score);

        for (const entry of scored) {
          const parsed = parseLrclibRecord(entry.item);
          if (parsed) {
            const cache = readLyricsCache();
            cache[cacheKey] = { result: parsed, cachedAt: Date.now() };
            writeLyricsCache(cache);
            return parsed;
          }
        }
      }
    }
  } catch (err) {
    if (isAbortError(err)) {
      throw err;
    }
  }

  return emptyResult;
}
