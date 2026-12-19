export interface LyricLine {
  timeSec: number;
  text: string;
}

export type RepeatMode = 'off' | 'all' | 'one';

export interface TrackItem {
  id: string;
  title: string;
  artist: string;
  album: string;
  durationSec: number;
  coverUrl: string;
  accentHex: string;
  genre: string;
  releaseYear: number;
  bitrateLabel: string;
  offlineReady: boolean;
  syncSource?: 'spotify' | 'ytmusic' | 'local';
  isRadioExplore?: boolean;
  lyrics: LyricLine[];
}

export function formatTime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) {
    return '0:00';
  }
  const whole = Math.floor(seconds);
  const mins = Math.floor(whole / 60);
  const secs = whole % 60;
  return `${mins}:${secs.toString().padStart(2, '0')}`;
}

export function clampSeekTime(seconds: number, durationSec: number): number {
  if (!Number.isFinite(seconds) || !Number.isFinite(durationSec) || durationSec <= 0) {
    return 0;
  }
  return Math.max(0, Math.min(seconds, durationSec));
}

export function getActiveLyricIndex(lyrics: LyricLine[], currentTimeSec: number): number {
  if (lyrics.length === 0) {
    return -1;
  }
  let activeIndex = -1;
  for (let i = 0; i < lyrics.length; i += 1) {
    if (currentTimeSec >= lyrics[i].timeSec) {
      activeIndex = i;
    } else {
      break;
    }
  }
  return activeIndex;
}

export function getNextTrackId(
  queueIds: string[],
  currentTrackId: string,
  shuffle: boolean,
  repeat: RepeatMode,
  randomFn: () => number = Math.random
): string | null {
  if (queueIds.length === 0) {
    return null;
  }
  if (repeat === 'one') {
    return currentTrackId;
  }
  const currentIndex = queueIds.indexOf(currentTrackId);
  if (shuffle && queueIds.length > 1) {
    const candidates = queueIds.filter((id) => id !== currentTrackId);
    const pickIndex = Math.min(candidates.length - 1, Math.floor(randomFn() * candidates.length));
    return candidates[pickIndex] ?? queueIds[0];
  }
  if (currentIndex === -1) {
    return queueIds[0];
  }
  if (currentIndex + 1 < queueIds.length) {
    return queueIds[currentIndex + 1];
  }
  return repeat === 'all' ? queueIds[0] : queueIds[0];
}

export function getPreviousTrackId(
  queueIds: string[],
  currentTrackId: string
): string | null {
  if (queueIds.length === 0) {
    return null;
  }
  const currentIndex = queueIds.indexOf(currentTrackId);
  if (currentIndex <= 0) {
    return queueIds[queueIds.length - 1];
  }
  return queueIds[currentIndex - 1];
}

export function buildRadioUnlimitedMix(allTracks: TrackItem[]): TrackItem[] {
  const safeTracks = allTracks.filter((t) => !t.isRadioExplore);
  const exploreTracks = allTracks.filter((t) => t.isRadioExplore);
  const combined: TrackItem[] = [];
  let safeCursor = 0;
  let exploreCursor = 0;

  // Deterministic 60% safe / 40% exploration rolling pattern (3 safe, 2 explore per 5 tracks)
  const pattern: Array<'safe' | 'explore'> = ['safe', 'safe', 'explore', 'safe', 'explore'];
  const totalNeeded = Math.max(allTracks.length, 5);

  for (let i = 0; i < totalNeeded; i += 1) {
    const slot = pattern[i % pattern.length];
    if (slot === 'safe' && safeTracks.length > 0) {
      combined.push(safeTracks[safeCursor % safeTracks.length]);
      safeCursor += 1;
    } else if (slot === 'explore' && exploreTracks.length > 0) {
      combined.push(exploreTracks[exploreCursor % exploreTracks.length]);
      exploreCursor += 1;
    } else if (safeTracks.length > 0) {
      combined.push(safeTracks[safeCursor % safeTracks.length]);
      safeCursor += 1;
    }
  }

  return combined;
}
