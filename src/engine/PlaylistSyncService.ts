import type { PlaylistMetadata, Track } from '../types/music';
import {
  isTrackBlacklisted,
  normalizeArtist,
  normalizeTitle,
} from './MoodRadioEngine';

export const SYNC_DURATION_TOLERANCE_SEC = 15;

export interface MatchResult {
  matched: Track | null;
  score: number;
}

export interface PlaylistSyncResult {
  playlist: PlaylistMetadata;
  matchedCount: number;
  unmatchedCount: number;
  addedCount: number;
  skippedDuplicateCount: number;
}

function buildTrackFingerprint(track: Pick<Track, 'title' | 'artist'>): string {
  const titleKey = normalizeTitle(track.title).toLowerCase();
  const artistKey = normalizeArtist(track.artist).toLowerCase();
  return `${titleKey}::${artistKey}`;
}

export function isWithinDurationTolerance(
  sourceDurationSec: number,
  candidateDurationSec: number,
  toleranceSec = SYNC_DURATION_TOLERANCE_SEC
): boolean {
  if (!Number.isFinite(sourceDurationSec) || !Number.isFinite(candidateDurationSec)) {
    return false;
  }
  return Math.abs(sourceDurationSec - candidateDurationSec) < toleranceSec;
}

export function matchTrackCandidate(
  targetTrack: Track,
  candidates: readonly Track[]
): MatchResult {
  const targetTitle = normalizeTitle(targetTrack.title).toLowerCase();
  const targetArtist = normalizeArtist(targetTrack.artist).toLowerCase();

  let bestMatch: Track | null = null;
  let bestScore = -1;

  for (const candidate of candidates) {
    if (isTrackBlacklisted(candidate.title, { title: targetTrack.title, genre: targetTrack.genre }, candidate.genre)) {
      continue;
    }

    if (!isWithinDurationTolerance(targetTrack.durationSec, candidate.durationSec)) {
      continue;
    }

    const candTitle = normalizeTitle(candidate.title).toLowerCase();
    const candArtist = normalizeArtist(candidate.artist).toLowerCase();

    let score = 0;
    if (candidate.id === targetTrack.id) {
      score += 100;
    }
    if (candTitle === targetTitle) {
      score += 60;
    } else if (candTitle.includes(targetTitle) || targetTitle.includes(candTitle)) {
      score += 35;
    } else {
      continue;
    }

    if (candArtist === targetArtist) {
      score += 40;
    } else if (candArtist.includes(targetArtist) || targetArtist.includes(candArtist)) {
      score += 20;
    } else {
      continue;
    }

    if (score > bestScore) {
      bestScore = score;
      bestMatch = candidate;
    }
  }

  return {
    matched: bestMatch,
    score: bestMatch ? bestScore : 0,
  };
}

export class PlaylistSyncService {
  syncPlaylist(
    existing: PlaylistMetadata,
    incomingSourceTracks: readonly Track[],
    playableCatalog: readonly Track[] = incomingSourceTracks
  ): PlaylistSyncResult {
    const mergedTracks: Track[] = [];
    const seenIds = new Set<string>();
    const seenFingerprints = new Set<string>();

    let matchedCount = 0;
    let unmatchedCount = 0;
    let addedCount = 0;
    let skippedDuplicateCount = 0;

    const addUniqueTrack = (track: Track): boolean => {
      const fingerprint = buildTrackFingerprint(track);
      if (seenIds.has(track.id) || seenFingerprints.has(fingerprint)) {
        skippedDuplicateCount += 1;
        return false;
      }
      seenIds.add(track.id);
      seenFingerprints.add(fingerprint);
      mergedTracks.push(track);
      return true;
    };

    // 1. Preserve & re-validate existing playlist tracks first (never silently delete unmatched tracks!)
    for (const existingTrack of existing.tracks) {
      const matchFromIncoming = matchTrackCandidate(existingTrack, incomingSourceTracks);
      const matchFromCatalog =
        matchFromIncoming.matched ??
        matchTrackCandidate(existingTrack, playableCatalog).matched;

      if (matchFromCatalog) {
        const preserved: Track = {
          ...existingTrack,
          ...matchFromCatalog,
          id: existingTrack.id,
          matchStatus: 'matched',
        };
        if (addUniqueTrack(preserved)) {
          matchedCount += 1;
        }
      } else {
        // Protect user data: keep track with matchStatus: 'unmatched' for manual re-search
        const protectedTrack: Track = {
          ...existingTrack,
          matchStatus: 'unmatched',
        };
        if (addUniqueTrack(protectedTrack)) {
          unmatchedCount += 1;
        }
      }
    }

    // 2. Append new incoming tracks while enforcing anti-duplicate & quality matching
    for (const incoming of incomingSourceTracks) {
      const fingerprint = buildTrackFingerprint(incoming);
      if (seenIds.has(incoming.id) || seenFingerprints.has(fingerprint)) {
        skippedDuplicateCount += 1;
        continue;
      }

      const { matched } = matchTrackCandidate(incoming, playableCatalog);
      if (matched) {
        const addedTrack: Track = {
          ...matched,
          sourcePlatform: existing.sourcePlatform ?? matched.sourcePlatform,
          matchStatus: 'matched',
        };
        if (addUniqueTrack(addedTrack)) {
          matchedCount += 1;
          addedCount += 1;
        }
      } else {
        const unmatchedIncoming: Track = {
          ...incoming,
          sourcePlatform: existing.sourcePlatform ?? incoming.sourcePlatform,
          matchStatus: 'unmatched',
        };
        if (addUniqueTrack(unmatchedIncoming)) {
          unmatchedCount += 1;
          addedCount += 1;
        }
      }
    }

    const updatedPlaylist: PlaylistMetadata = {
      ...existing,
      lastSyncedAt: new Date().toISOString(),
      tracks: mergedTracks,
    };

    return {
      playlist: updatedPlaylist,
      matchedCount,
      unmatchedCount,
      addedCount,
      skippedDuplicateCount,
    };
  }

  manualRematchTrack(
    playlist: PlaylistMetadata,
    unmatchedTrackId: string,
    replacementTrack: Track
  ): PlaylistMetadata {
    const updatedTracks = playlist.tracks.map((track) => {
      if (track.id !== unmatchedTrackId) {
        return track;
      }
      return {
        ...replacementTrack,
        matchStatus: 'matched' as const,
      };
    });

    return {
      ...playlist,
      lastSyncedAt: new Date().toISOString(),
      tracks: updatedTracks,
    };
  }
}

export const playlistSyncService = new PlaylistSyncService();
