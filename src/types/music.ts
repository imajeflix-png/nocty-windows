export type SourcePlatform = 'local' | 'spotify' | 'ytmusic' | 'stream';

export type MatchStatus = 'matched' | 'unmatched';

export type PlaybackState =
  | 'IDLE'
  | 'RESOLVING'
  | 'BUFFERING'
  | 'PLAYING'
  | 'PAUSED'
  | 'ERROR';

export interface LyricLine {
  timeMs: number;
  text: string;
}

export interface Track {
  id: string;
  title: string;
  artist: string;
  album?: string;
  durationSec: number;
  coverUrl: string;
  videoId?: string;
  region?: 'id' | 'global' | string;
  language?: string;
  genre?: string;
  era?: string;
  sourcePlatform?: SourcePlatform;
  previewUrl?: undefined;
  collectionId?: string;
  releaseYear?: number;
  isOffline?: boolean;
  localAudioPath?: string;
  localCoverPath?: string;
  matchStatus?: MatchStatus;
}

export interface PlaylistMetadata {
  id: string;
  name: string;
  sourcePlaylistId?: string;
  sourcePlatform?: 'spotify' | 'ytmusic';
  lastSyncedAt?: string;
  keepSynced: boolean;
  tracks: Track[];
}

export type RadioSignalType = 'COMPLETE' | 'REPLAY' | 'LIKE' | 'HARD_SKIP';

export interface RadioSignal {
  trackId: string;
  artist: string;
  type: RadioSignalType;
  listenRatio?: number;
  timestamp: number;
}

export interface RadioSeed {
  trackId?: string;
  artist: string;
  title: string;
  genre?: string;
  era?: string;
  region?: string;
  language?: string;
}

export interface AudioEngineSnapshot {
  state: PlaybackState;
  currentTrack: Track | null;
  currentTimeSec: number;
  durationSec: number;
  volume: number;
  isMuted: boolean;
  bufferedPercent: number;
  errorMessage: string | null;
  isUsingOfflineFile: boolean;
  isPreviewOnly: boolean;
  streamSource?: 'offline' | 'resolver';
}

export type PlayerCommandType =
  | 'TOGGLE_PLAY'
  | 'NEXT'
  | 'PREV'
  | 'SEEK'
  | 'TOGGLE_LIKE'
  | 'PLAY_TRACK'
  | 'REQUEST_STATE';

export interface PlayerCommandPayload {
  type: PlayerCommandType;
  seekTimeSec?: number;
  trackId?: string;
}

export interface PlayerStatePayload {
  state: PlaybackState;
  isPlaying: boolean;
  trackId: string | null;
  title: string;
  artist: string;
  coverUrl: string;
  currentTimeSec: number;
  durationSec: number;
  activeLyricText: string;
  isLiked?: boolean;
  lyrics?: Array<{ time: number; text: string }>;
  queue?: Track[];
}
