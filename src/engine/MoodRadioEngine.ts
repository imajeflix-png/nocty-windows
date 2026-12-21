import type { RadioSeed, RadioSignal, Track } from '../types/music';

const JUNK_TAG_REGEX =
  /\s*[\(\[](?:official\s*(?:music\s*)?video|official\s*audio|official\s*visualizer|lyrics?\s*video|lyric\s*video|visualizer|lyrics?|audio|remaster(?:ed)?(?:\s*\d{4})?|hd|4k|hq|mv)[\)\]]/gi;

const STRICT_BLACKLIST_REGEX =
  /\b(?:karaoke|minus\s+one|instrumental|sped\s+up|slowed|reverb|nightcore|8d\s+audio|remix|ai\s+cover|lagu\s+anak|nursery\s+rhyme|parody|reaction|podcast|tutorial|live\s+concert)\b/i;

const KOPLO_REGEX = /\bkoplo\b/i;
const NEGATIVE_QUERY_TERMS_REGEX =
  /\b(?:dangdut|koplo|remix|jedag\s*jedug|karaoke|cover|sped\s+up|slowed|full\s+album)\b/i;

function normalizeKey(value: string): string {
  return value
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function trackIdentity(track: Track): string {
  return `${normalizeKey(track.artist)}::${normalizeKey(normalizeTitle(track.title))}`;
}

export function dedupeRadioTracks(tracks: readonly Track[], seedTrack?: Track): Track[] {
  const seenIds = new Set<string>();
  const seenVideos = new Set<string>();
  const seenTitles = new Set<string>();
  const seenIdentities = new Set<string>();
  const result: Track[] = [];
  let previousArtist = '';

  if (seedTrack) {
    seenIds.add(seedTrack.id);
    if (seedTrack.videoId) seenVideos.add(seedTrack.videoId);
    seenIdentities.add(trackIdentity(seedTrack));
    seenTitles.add(normalizeKey(normalizeTitle(seedTrack.title)));
  }

  for (const track of tracks) {
    const artistKey = normalizeKey(normalizeArtist(track.artist));
    const titleKey = normalizeKey(normalizeTitle(track.title));
    const identity = trackIdentity(track);
    const searchable = `${track.title} ${track.artist} ${track.genre ?? ''}`;
    if (NEGATIVE_QUERY_TERMS_REGEX.test(searchable) && !NEGATIVE_QUERY_TERMS_REGEX.test(`${seedTrack?.title ?? ''} ${seedTrack?.artist ?? ''} ${seedTrack?.genre ?? ''}`)) {
      continue;
    }
    if (seenIds.has(track.id) || seenIdentities.has(identity)) continue;
    if (track.videoId && seenVideos.has(track.videoId)) continue;
    if (seenTitles.has(titleKey)) continue;
    if (artistKey && artistKey === previousArtist) continue;
    seenIds.add(track.id);
    if (track.videoId) seenVideos.add(track.videoId);
    seenIdentities.add(identity);
    seenTitles.add(titleKey);
    result.push(track);
    previousArtist = artistKey;
  }
  return result;
}

export const MIN_RADIO_DURATION_SEC = 80; // 1:20
export const MAX_RADIO_DURATION_SEC = 480; // 8:00
export const DEFAULT_ARTIST_COOLDOWN = 3; // 3-4 tracks gap between same artist
export const MIN_RADIO_ROLLING_BUFFER = 5;
export const RADIO_PREFETCH_THRESHOLD = 3;

export function normalizeTitle(rawTitle: string): string {
  if (!rawTitle) {
    return '';
  }
  return rawTitle
    .replace(JUNK_TAG_REGEX, ' ')
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/\s{2,}/g, ' ')
    .replace(/^[\s\-–—|:;,.!?]+|[\s\-–—|:;,]+$/g, '')
    .trim();
}

export function normalizeArtist(rawArtist: string): string {
  if (!rawArtist) {
    return '';
  }
  return rawArtist
    .replace(/\s*(?:feat\.|ft\.|featuring)\s+.*$/i, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

export function isTrackBlacklisted(
  title: string,
  seed?: Pick<RadioSeed, 'genre' | 'title'>,
  trackGenre?: string
): boolean {
  const combinedText = `${title} ${trackGenre ?? ''}`;
  if (STRICT_BLACKLIST_REGEX.test(combinedText)) {
    return true;
  }

  if (KOPLO_REGEX.test(combinedText)) {
    const seedAllowsKoplo =
      KOPLO_REGEX.test(seed?.genre ?? '') || KOPLO_REGEX.test(seed?.title ?? '');
    if (!seedAllowsKoplo) {
      return true;
    }
  }

  return false;
}

export function isValidRadioDuration(durationSec: number): boolean {
  return (
    Number.isFinite(durationSec) &&
    durationSec >= MIN_RADIO_DURATION_SEC &&
    durationSec <= MAX_RADIO_DURATION_SEC
  );
}

export function filterRadioCandidates(
  candidates: readonly Track[],
  seed?: RadioSeed
): Track[] {
  return candidates.filter((track) => {
    if (!isValidRadioDuration(track.durationSec)) {
      return false;
    }
    if (isTrackBlacklisted(track.title, seed, track.genre)) {
      return false;
    }
    return true;
  });
}

export function computeSignalDelta(signal: RadioSignal): number {
  switch (signal.type) {
    case 'COMPLETE': {
      const ratio = signal.listenRatio ?? 1;
      return ratio > 0.7 ? 2 : 0;
    }
    case 'REPLAY':
      return 3;
    case 'LIKE':
      return 4;
    case 'HARD_SKIP':
      return -3;
  }
}

export class RadioSessionContextStore {
  private seed: RadioSeed | null = null;
  private recentHistory: Track[] = [];
  private signals: RadioSignal[] = [];
  private artistScores = new Map<string, number>();
  private trackPenalties = new Map<string, number>();
  private readonly maxHistorySize: number;

  constructor(maxHistorySize = 5) {
    this.maxHistorySize = Math.max(3, Math.min(5, maxHistorySize));
  }

  setSeed(seed: RadioSeed): void {
    this.seed = { ...seed };
  }

  getSeed(): RadioSeed | null {
    return this.seed ? { ...this.seed } : null;
  }

  pushHistory(track: Track): void {
    this.recentHistory = [
      track,
      ...this.recentHistory.filter((t) => t.id !== track.id),
    ].slice(0, this.maxHistorySize);
  }

  getRecentHistory(): Track[] {
    return [...this.recentHistory];
  }

  recordSignal(signal: RadioSignal): void {
    this.signals.push({ ...signal });
    const artistKey = normalizeArtist(signal.artist).toLowerCase();
    const delta = computeSignalDelta(signal);
    if (artistKey && delta !== 0) {
      this.artistScores.set(
        artistKey,
        (this.artistScores.get(artistKey) ?? 0) + delta
      );
    }
    if (signal.type === 'HARD_SKIP') {
      this.trackPenalties.set(
        signal.trackId,
        (this.trackPenalties.get(signal.trackId) ?? 0) + 1
      );
    }
  }

  getSignals(): RadioSignal[] {
    return [...this.signals];
  }

  getArtistAffinity(artist: string): number {
    const key = normalizeArtist(artist).toLowerCase();
    return this.artistScores.get(key) ?? 0;
  }

  getTrackHardSkipCount(trackId: string): number {
    return this.trackPenalties.get(trackId) ?? 0;
  }

  reset(): void {
    this.seed = null;
    this.recentHistory = [];
    this.signals = [];
    this.artistScores.clear();
    this.trackPenalties.clear();
  }
}

export interface RadioBuildOptions {
  batchSize?: number;
  artistCooldown?: number;
  excludeTrackIds?: ReadonlySet<string>;
}

export interface RollingBufferResult {
  queue: Track[];
  added: Track[];
  shouldPrefetchNext: boolean;
  nextToPrefetch: Track | null;
}

export class MoodRadioEngine {
  readonly contextStore: RadioSessionContextStore;
  private queue: Track[] = [];
  private readonly artistCooldown: number;
  private onBackgroundPrefetch?: (track: Track) => void;

  constructor(
    contextStore = new RadioSessionContextStore(5),
    artistCooldown = DEFAULT_ARTIST_COOLDOWN,
    onBackgroundPrefetch?: (track: Track) => void
  ) {
    this.contextStore = contextStore;
    this.artistCooldown = Math.max(3, artistCooldown);
    this.onBackgroundPrefetch = onBackgroundPrefetch;
  }

  setPrefetchHandler(handler: (track: Track) => void): void {
    this.onBackgroundPrefetch = handler;
  }

  startSession(seed: RadioSeed, catalog: readonly Track[], batchSize = 10): Track[] {
    this.contextStore.reset();
    this.contextStore.setSeed(seed);
    this.queue = this.generateBatch(catalog, { batchSize: Math.max(batchSize, MIN_RADIO_ROLLING_BUFFER) });
    return this.getQueue();
  }

  getQueue(): Track[] {
    return [...this.queue];
  }

  scoreTrack(track: Track, seed: RadioSeed): { score: number; isSafe: boolean } {
    let score = 0;
    let isSafe = false;

    const seedArtist = normalizeArtist(seed.artist).toLowerCase();
    const trackArtist = normalizeArtist(track.artist).toLowerCase();
    const artistAffinity = this.contextStore.getArtistAffinity(track.artist);
    const hardSkips = this.contextStore.getTrackHardSkipCount(track.id);

    // Region & language priority so Indonesian/local songs never jump to Western randomly
    if (seed.region && track.region) {
      if (track.region.toLowerCase() === seed.region.toLowerCase()) {
        score += 40;
      } else {
        score -= 25;
      }
    }

    if (seed.language && track.language) {
      if (track.language.toLowerCase() === seed.language.toLowerCase()) {
        score += 35;
      } else {
        score -= 20;
      }
    }

    if (seed.genre && track.genre) {
      if (track.genre.toLowerCase() === seed.genre.toLowerCase()) {
        score += 25;
        isSafe = true;
      }
    }

    if (seed.era && track.era && track.era.toLowerCase() === seed.era.toLowerCase()) {
      score += 15;
      isSafe = true;
    }

    if (trackArtist === seedArtist) {
      score += 15;
      isSafe = true;
    }

    if (artistAffinity >= 2) {
      isSafe = true;
    }
    score += artistAffinity * 6;
    score -= hardSkips * 60;

    return { score, isSafe };
  }

  generateBatch(catalog: readonly Track[], options: RadioBuildOptions = {}): Track[] {
    const seed = this.contextStore.getSeed();
    if (!seed) {
      return [];
    }

    const batchSize = options.batchSize ?? 10;
    const cooldown = options.artistCooldown ?? this.artistCooldown;
    const excluded = options.excludeTrackIds ?? new Set<string>();

    const eligible = dedupeRadioTracks(
      filterRadioCandidates(catalog, seed).filter(
        (t) => !excluded.has(t.id) && t.id !== seed.trackId
      ),
      catalog.find((t) => t.id === seed.trackId)
    );

    const safePool: Array<{ track: Track; score: number }> = [];
    const explorePool: Array<{ track: Track; score: number }> = [];

    for (const track of eligible) {
      const { score, isSafe } = this.scoreTrack(track, seed);
      if (isSafe) {
        safePool.push({ track, score });
      } else {
        explorePool.push({ track, score });
      }
    }

    safePool.sort((a, b) => b.score - a.score);
    explorePool.sort((a, b) => b.score - a.score);

    const recentArtists: string[] = [
      ...this.contextStore
        .getRecentHistory()
        .slice(0, cooldown)
        .map((t) => normalizeArtist(t.artist).toLowerCase()),
    ];

    const usedIds = new Set<string>();
    const result: Track[] = [];
    // Strict 60% safe / 40% exploration 5-track cycle
    const slotPattern: Array<'safe' | 'explore'> = [
      'safe',
      'safe',
      'explore',
      'safe',
      'explore',
    ];

    const pickFromPool = (
      pool: Array<{ track: Track; score: number }>,
      enforceCooldown: boolean
    ): Track | null => {
      for (const entry of pool) {
        if (usedIds.has(entry.track.id)) {
          continue;
        }
        const artistKey = normalizeArtist(entry.track.artist).toLowerCase();
        const cooldownWindow = recentArtists.slice(-cooldown);
        if (enforceCooldown && cooldownWindow.includes(artistKey)) {
          continue;
        }
        // Always forbid back-to-back identical artist even in relaxed pass
        if (
          !enforceCooldown &&
          recentArtists.length > 0 &&
          recentArtists[recentArtists.length - 1] === artistKey
        ) {
          continue;
        }
        return entry.track;
      }
      return null;
    };

    for (let i = 0; i < batchSize; i += 1) {
      const desired = slotPattern[i % slotPattern.length];
      const primaryPool = desired === 'safe' ? safePool : explorePool;
      const secondaryPool = desired === 'safe' ? explorePool : safePool;

      let chosen =
        pickFromPool(primaryPool, true) ??
        pickFromPool(secondaryPool, true) ??
        pickFromPool(primaryPool, false) ??
        pickFromPool(secondaryPool, false);

      if (!chosen) {
        break;
      }

      usedIds.add(chosen.id);
      result.push(chosen);
      recentArtists.push(normalizeArtist(chosen.artist).toLowerCase());
    }

    return result;
  }

  ensureRollingBuffer(
    catalog: readonly Track[],
    currentTrackIndexInQueue = 0
  ): RollingBufferResult {
    const remaining = Math.max(0, this.queue.length - (currentTrackIndexInQueue + 1));
    const shouldPrefetch = remaining <= RADIO_PREFETCH_THRESHOLD;

    let added: Track[] = [];
    if (remaining < MIN_RADIO_ROLLING_BUFFER) {
      const needed = MIN_RADIO_ROLLING_BUFFER - remaining;
      const existingIds = new Set(this.queue.map((t) => t.id));
      for (const hist of this.contextStore.getRecentHistory()) {
        existingIds.add(hist.id);
      }
      added = this.generateBatch(catalog, {
        batchSize: needed,
        excludeTrackIds: existingIds,
      });
      if (added.length > 0) {
        this.queue = [...this.queue, ...added];
      }
    }

    const nextToPrefetch = this.queue[currentTrackIndexInQueue + 1] ?? null;
    if (shouldPrefetch && nextToPrefetch && this.onBackgroundPrefetch) {
      this.onBackgroundPrefetch(nextToPrefetch);
    }

    return {
      queue: this.getQueue(),
      added,
      shouldPrefetchNext: shouldPrefetch,
      nextToPrefetch,
    };
  }

  advanceTrack(
    playedTrack: Track,
    listenRatio: number,
    catalog: readonly Track[]
  ): RollingBufferResult {
    this.contextStore.pushHistory(playedTrack);
    const listenedSeconds = listenRatio * playedTrack.durationSec;
    if (listenedSeconds < 20) {
      this.contextStore.recordSignal({
        trackId: playedTrack.id,
        artist: playedTrack.artist,
        type: 'HARD_SKIP',
        listenRatio,
        timestamp: Date.now(),
      });
    } else if (listenRatio > 0.7) {
      this.contextStore.recordSignal({
        trackId: playedTrack.id,
        artist: playedTrack.artist,
        type: 'COMPLETE',
        listenRatio,
        timestamp: Date.now(),
      });
    }

    const idx = this.queue.findIndex((t) => t.id === playedTrack.id);
    if (idx >= 0) {
      this.queue = this.queue.slice(idx + 1);
    }
    return this.ensureRollingBuffer(catalog, -1);
  }
}

export const moodRadioEngine = new MoodRadioEngine();
