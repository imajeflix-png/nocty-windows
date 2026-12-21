import { isDesktopRuntime, tauriInvoke } from '../lib/desktopBridge';
import type { Track } from '../types/music';

export interface OfficialMvMatch {
  videoId: string;
  title: string;
  embedUrl: string;
}

interface CachedMvEntry {
  videoId: string;
  title: string;
  cachedAt: number;
}

interface RustOfficialMvResponse {
  videoId: string;
  title: string;
}

const MV_CACHE_KEY = 'nocty_mv_cache_v1';
const MV_CACHE_TTL_MS = 14 * 24 * 60 * 60 * 1000; // 14 days
const MAX_MV_CACHE_ENTRIES = 60;
const YOUTUBE_VIDEO_ID_RE = /^[A-Za-z0-9_-]{11}$/;

const PIPED_PREVIEW_MIRRORS = [
  'https://pipedapi.kavin.rocks',
  'https://api.piped.private.coffee',
];

const INVIDIOUS_PREVIEW_MIRRORS = [
  'https://inv.nadeko.net',
  'https://yewtu.be',
];

function isValidVideoId(id?: string | null): id is string {
  return typeof id === 'string' && YOUTUBE_VIDEO_ID_RE.test(id.trim());
}

function normalizeMvKey(title: string, artist: string): string {
  return `${title.toLowerCase().trim()}::${artist.toLowerCase().trim()}`;
}

export function buildYoutubeMvEmbedUrl(videoId: string, startSec = 0): string {
  const safeStart = Math.max(0, Math.floor(Number.isFinite(startSec) ? startSec : 0));
  const origin = typeof window === 'undefined' ? 'http://localhost' : window.location.origin;
  const params = new URLSearchParams({
    enablejsapi: '1',
    autoplay: '1',
    mute: '1',
    rel: '0',
    playsinline: '1',
    modestbranding: '1',
    start: String(safeStart),
    origin,
  });
  return `https://www.youtube.com/embed/${encodeURIComponent(videoId)}?${params.toString()}`;
}

function readMvCache(): Record<string, CachedMvEntry> {
  if (typeof window === 'undefined' || !window.localStorage) return {};
  try {
    const raw = window.localStorage.getItem(MV_CACHE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, CachedMvEntry>;
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function writeMvCache(cache: Record<string, CachedMvEntry>): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    const trimmed = Object.entries(cache)
      .sort(([, a], [, b]) => b.cachedAt - a.cachedAt)
      .slice(0, MAX_MV_CACHE_ENTRIES);
    window.localStorage.setItem(MV_CACHE_KEY, JSON.stringify(Object.fromEntries(trimmed)));
  } catch {
    // Ignore storage quota errors
  }
}

function scoreMvCandidate(candidateTitle: string, trackTitle: string, trackArtist: string): number {
  const t = candidateTitle.toLowerCase();
  let score = 0;
  if (t.includes('official music video')) score += 100;
  else if (t.includes('official video')) score += 80;
  else if (t.includes('official mv')) score += 80;
  else if (/\bmv\b/.test(t)) score += 35;

  if (t.includes('lyric') || t.includes('lyrics')) score -= 90;
  if (t.includes('karaoke') || t.includes('cover') || t.includes('reaction')) score -= 120;
  if (t.includes('teaser') || t.includes('trailer') || t.includes('shorts')) score -= 100;

  const titleWords = trackTitle.toLowerCase().split(/\s+/).filter((w) => w.length > 2);
  for (const w of titleWords) {
    if (t.includes(w)) score += 20;
  }
  const artistWords = trackArtist.toLowerCase().split(/\s+/).filter((w) => w.length > 2);
  for (const w of artistWords) {
    if (t.includes(w)) score += 15;
  }
  return score;
}

async function searchMirrorsForMv(
  title: string,
  artist: string,
  signal?: AbortSignal
): Promise<RustOfficialMvResponse | null> {
  const query = `${title.trim()} ${artist.trim()} official music video`;
  const encoded = encodeURIComponent(query);
  const candidates: Array<{ videoId: string; title: string; score: number }> = [];

  await Promise.allSettled([
    ...PIPED_PREVIEW_MIRRORS.map(async (base) => {
      const resp = await fetch(`${base}/search?q=${encoded}&filter=videos`, { signal });
      if (!resp.ok) return;
      const data = (await resp.json()) as {
        items?: Array<{ url?: string; title?: string }>;
      };
      for (const item of (data.items ?? []).slice(0, 6)) {
        const vid = item.url?.split('v=')[1]?.split('&')[0]?.trim();
        const itemTitle = item.title?.trim() ?? '';
        if (isValidVideoId(vid) && itemTitle) {
          candidates.push({
            videoId: vid,
            title: itemTitle,
            score: scoreMvCandidate(itemTitle, title, artist),
          });
        }
      }
    }),
    ...INVIDIOUS_PREVIEW_MIRRORS.map(async (base) => {
      const resp = await fetch(`${base}/api/v1/search?q=${encoded}&type=video`, { signal });
      if (!resp.ok) return;
      const items = (await resp.json()) as Array<{ videoId?: string; title?: string }>;
      if (!Array.isArray(items)) return;
      for (const item of items.slice(0, 6)) {
        const vid = item.videoId?.trim();
        const itemTitle = item.title?.trim() ?? '';
        if (isValidVideoId(vid) && itemTitle) {
          candidates.push({
            videoId: vid,
            title: itemTitle,
            score: scoreMvCandidate(itemTitle, title, artist),
          });
        }
      }
    }),
  ]);

  candidates.sort((a, b) => b.score - a.score);
  const best = candidates[0];
  if (!best || best.score < 0) return null;
  return { videoId: best.videoId, title: best.title };
}

export async function findOfficialMvForTrack(
  track: Pick<Track, 'title' | 'artist' | 'videoId'>,
  options: { startSec?: number; signal?: AbortSignal } = {}
): Promise<OfficialMvMatch | null> {
  const key = normalizeMvKey(track.title, track.artist);
  const cache = readMvCache();
  const cached = cache[key];
  if (cached && isValidVideoId(cached.videoId) && Date.now() - cached.cachedAt < MV_CACHE_TTL_MS) {
    return {
      videoId: cached.videoId,
      title: cached.title,
      embedUrl: buildYoutubeMvEmbedUrl(cached.videoId, options.startSec ?? 0),
    };
  }

  let match: RustOfficialMvResponse | null = null;

  // 1. Desktop Tauri v2 backend search (InnerTube + Invidious)
  if (isDesktopRuntime()) {
    const native = await tauriInvoke<RustOfficialMvResponse | null>('search_official_mv', {
      title: track.title,
      artist: track.artist,
    });
    if (options.signal?.aborted) {
      throw new DOMException('Aborted', 'AbortError');
    }
    if (native && isValidVideoId(native.videoId)) {
      match = native;
    }
  }

  // 2. Public Piped / Invidious search fallback (works in browser preview & desktop backup)
  if (!match) {
    try {
      match = await searchMirrorsForMv(track.title, track.artist, options.signal);
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        throw err;
      }
    }
  }

  // 3. Final fallback: use track's existing verified YouTube videoId if available
  if (!match && isValidVideoId(track.videoId)) {
    match = {
      videoId: track.videoId.trim(),
      title: `${track.title} - ${track.artist}`,
    };
  }

  if (!match) {
    return null;
  }

  cache[key] = {
    videoId: match.videoId,
    title: match.title,
    cachedAt: Date.now(),
  };
  writeMvCache(cache);

  return {
    videoId: match.videoId,
    title: match.title,
    embedUrl: buildYoutubeMvEmbedUrl(match.videoId, options.startSec ?? 0),
  };
}
