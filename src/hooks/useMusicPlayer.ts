import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { audioEngine } from '../engine/AudioEngine';
import { lyricsEngine } from '../engine/LyricsEngine';
import { moodRadioEngine } from '../engine/MoodRadioEngine';
import { offlineManager } from '../engine/OfflineManager';
import {
  playlistSyncService,
  type PlaylistSyncResult,
} from '../engine/PlaylistSyncService';
import { emitPlayerState, onPlayerCommand } from '../lib/desktopBridge';
import type {
  AudioEngineSnapshot,
  LyricLine,
  PlaylistMetadata,
  RadioSeed,
  Track,
} from '../types/music';

export interface UseMusicPlayerOptions {
  initialQueue?: Track[];
  initialTrack?: Track | null;
  catalog?: Track[];
  onTrackFailed?: (failedTrack: Track, errorMessage: string) => void;
}

export function useMusicPlayer(options: UseMusicPlayerOptions = {}) {
  const {
    initialQueue = [],
    initialTrack = null,
    catalog = initialQueue,
    onTrackFailed,
  } = options;

  const [snapshot, setSnapshot] = useState<AudioEngineSnapshot>(() =>
    audioEngine.getSnapshot()
  );
  const [queue, setQueue] = useState<Track[]>(initialQueue);
  const [shuffle, setShuffle] = useState(false);
  const [repeatMode, setRepeatMode] = useState<'off' | 'all' | 'one'>('all');
  const repeatOne = repeatMode === 'one';
  const setRepeatOne = useCallback((val: boolean) => {
    setRepeatMode(val ? 'one' : 'off');
  }, []);
  const cycleRepeat = useCallback(() => {
    setRepeatMode((m) => (m === 'off' ? 'all' : m === 'all' ? 'one' : 'off'));
  }, []);
  const [offlineTracks, setOfflineTracks] = useState<Track[]>([]);
  const [downloadProgressMap, setDownloadProgressMap] = useState<Record<string, number>>({});
  const [lyricLines, setLyricLines] = useState<LyricLine[]>([]);
  const [lyricOffsetMs, setLyricOffsetMsState] = useState<number>(0);
  const [radioQueue, setRadioQueue] = useState<Track[]>([]);
  const [isRadioMode, setIsRadioMode] = useState(false);

  const catalogRef = useRef<Track[]>(catalog);
  catalogRef.current = catalog;

  const queueRef = useRef<Track[]>(queue);
  queueRef.current = queue;

  const activeTrack = snapshot.currentTrack ?? initialTrack ?? queue[0] ?? null;
  const activeTrackRef = useRef<Track | null>(activeTrack);
  activeTrackRef.current = activeTrack;

  useEffect(() => {
    const unsubscribe = audioEngine.subscribe(setSnapshot);
    void offlineManager.listOfflineTracks().then(setOfflineTracks);
    moodRadioEngine.setPrefetchHandler((nextTrack) => {
      void audioEngine.prefetchStreamUrl(nextTrack);
    });
    return () => {
      unsubscribe();
    };
  }, []);

  const setQueueSynced = useCallback((nextQueue: Track[]) => {
    queueRef.current = nextQueue;
    setQueue(nextQueue);
  }, []);

  const appendToQueue = useCallback((tracksToAdd: Track[]) => {
    if (tracksToAdd.length === 0) return;
    const prev = queueRef.current;
    const seen = new Set(prev.map((t) => t.id));
    const uniqueNew = tracksToAdd.filter((t) => {
      if (seen.has(t.id)) return false;
      seen.add(t.id);
      return true;
    });
    if (uniqueNew.length === 0) return;
    const updated = [...prev, ...uniqueNew];
    queueRef.current = updated;
    setQueue(updated);
  }, []);

  const removeFromQueue = useCallback((trackId: string) => {
    if (isRadioMode) {
      setRadioQueue((prev) => prev.filter((t) => t.id !== trackId));
    }
    const updated = queueRef.current.filter((t) => t.id !== trackId);
    queueRef.current = updated;
    setQueue(updated);
  }, [isRadioMode]);

  const onTrackFailedRef = useRef(onTrackFailed);
  onTrackFailedRef.current = onTrackFailed;
  const lastReportedFailureKeyRef = useRef<string>('');

  useEffect(() => {
    if (snapshot.state === 'PLAYING') {
      lastReportedFailureKeyRef.current = '';
      return;
    }
    if (snapshot.state === 'ERROR' && snapshot.currentTrack && snapshot.errorMessage) {
      const failureKey = `${snapshot.currentTrack.id}::${snapshot.errorMessage}`;
      if (lastReportedFailureKeyRef.current !== failureKey) {
        lastReportedFailureKeyRef.current = failureKey;
        onTrackFailedRef.current?.(snapshot.currentTrack, snapshot.errorMessage);
      }
    }
  }, [snapshot.state, snapshot.currentTrack, snapshot.errorMessage]);

  const playTrack = useCallback(async (track: Track, nextQueue?: Track[]) => {
    if (nextQueue && nextQueue.length > 0) {
      queueRef.current = nextQueue;
      setQueue(nextQueue);
    } else if (!queueRef.current.some((t) => t.id === track.id)) {
      const updated = [track, ...queueRef.current];
      queueRef.current = updated;
      setQueue(updated);
    }
    setIsRadioMode(false);
    await audioEngine.playTrack(track);
  }, []);

  const togglePlay = useCallback(async () => {
    if (!audioEngine.getSnapshot().currentTrack && activeTrackRef.current) {
      await audioEngine.playTrack(activeTrackRef.current);
      return;
    }
    await audioEngine.togglePlay();
  }, []);

  const pause = useCallback(() => {
    audioEngine.pause();
  }, []);

  const seek = useCallback((sec: number) => {
    audioEngine.seek(sec);
  }, []);

  const setVolume = useCallback((volume01: number) => {
    audioEngine.setVolume(volume01);
  }, []);

  const setMuted = useCallback((muted: boolean) => {
    audioEngine.setMuted(muted);
  }, []);

  const next = useCallback(async () => {
    const current = activeTrackRef.current;
    const activeList = isRadioMode ? radioQueue : queueRef.current;
    if (!current || activeList.length === 0) {
      return;
    }

    if (isRadioMode) {
      const dur = snapshot.durationSec || current.durationSec || 1;
      const ratio = snapshot.currentTimeSec / dur;
      const rolled = moodRadioEngine.advanceTrack(current, ratio, catalogRef.current);
      setRadioQueue(rolled.queue);
      const nextRadioTrack = rolled.queue[0];
      if (nextRadioTrack) {
        await audioEngine.playTrack(nextRadioTrack);
      }
      return;
    }

    if (repeatMode === 'one') {
      audioEngine.seek(0);
      await audioEngine.playTrack(current);
      return;
    }

    const idx = activeList.findIndex((t) => t.id === current.id);
    let nextTrack: Track | undefined;
    if (shuffle && activeList.length > 1) {
      const others = activeList.filter((t) => t.id !== current.id);
      nextTrack = others[Math.floor(Math.random() * others.length)];
    } else if (idx >= 0 && idx + 1 < activeList.length) {
      nextTrack = activeList[idx + 1];
    } else if (repeatMode === 'all') {
      nextTrack = activeList[0];
    }

    if (nextTrack) {
      await audioEngine.playTrack(nextTrack);
      const upcoming = activeList[(activeList.indexOf(nextTrack) + 1) % activeList.length];
      if (upcoming) {
        void audioEngine.prefetchStreamUrl(upcoming);
      }
    }
  }, [isRadioMode, radioQueue, repeatMode, shuffle, snapshot.currentTimeSec, snapshot.durationSec]);

  const onEndedRef = useRef<() => void>(() => {});
  onEndedRef.current = () => {
    if (!isRadioMode && repeatMode === 'off') {
      const current = activeTrackRef.current;
      const activeList = queueRef.current;
      const idx = current ? activeList.findIndex((t) => t.id === current.id) : -1;
      if (idx === -1 || idx + 1 >= activeList.length) {
        return;
      }
    }
    void next();
  };

  useEffect(() => {
    return audioEngine.onEnded(() => {
      onEndedRef.current();
    });
  }, []);

  const prev = useCallback(async () => {
    if (snapshot.currentTimeSec > 4) {
      audioEngine.seek(0);
      return;
    }
    const current = activeTrackRef.current;
    const activeList = isRadioMode ? radioQueue : queueRef.current;
    if (!current || activeList.length === 0) {
      return;
    }
    const idx = activeList.findIndex((t) => t.id === current.id);
    const prevIdx = idx <= 0 ? activeList.length - 1 : idx - 1;
    const prevTrack = activeList[prevIdx];
    if (prevTrack) {
      await audioEngine.playTrack(prevTrack);
    }
  }, [isRadioMode, radioQueue, snapshot.currentTimeSec]);

  const broadcastPlayerStateRef = useRef<() => void>(() => {});

  // Two-way Dynamic Island IPC Command Listener
  useEffect(() => {
    return onPlayerCommand((command) => {
      switch (command.type) {
        case 'TOGGLE_PLAY':
          void togglePlay();
          break;
        case 'NEXT':
          void next();
          break;
        case 'PREV':
          void prev();
          break;
        case 'SEEK':
          if (typeof command.seekTimeSec === 'number') {
            seek(command.seekTimeSec);
          }
          break;
        case 'PLAY_TRACK': {
          const targetId = command.trackId;
          if (targetId) {
            const target = [...queueRef.current, ...radioQueue].find((track) => track.id === targetId);
            if (target) void playTrack(target, isRadioMode ? radioQueue : queueRef.current);
          }
          break;
        }
        case 'REQUEST_STATE':
          broadcastPlayerStateRef.current();
          break;
      }
    });
  }, [togglePlay, next, prev, seek, playTrack, radioQueue, isRadioMode]);

  // Lyrics helpers
  const loadLyricsFromLrc = useCallback((lrcText: string) => {
    const parsed = lyricsEngine.loadLrc(lrcText);
    setLyricLines(parsed);
  }, []);

  const setLyrics = useCallback((lines: LyricLine[]) => {
    lyricsEngine.setLines(lines);
    setLyricLines(lyricsEngine.getLines());
  }, []);

  const setLyricOffsetMs = useCallback((offsetMs: number) => {
    lyricsEngine.setOffsetMs(offsetMs);
    setLyricOffsetMsState(lyricsEngine.getOffsetMs());
  }, []);

  const activeLyricIndex = useMemo(() => {
    void lyricLines;
    void lyricOffsetMs;
    return lyricsEngine.getActiveIndex(snapshot.currentTimeSec);
  }, [lyricLines, lyricOffsetMs, snapshot.currentTimeSec]);

  const activeLyricLine = useMemo(() => {
    return activeLyricIndex >= 0 ? lyricLines[activeLyricIndex] ?? null : null;
  }, [activeLyricIndex, lyricLines]);

  const seekToLyricLine = useCallback((line: LyricLine) => {
    audioEngine.seek(lyricsEngine.seekTimeForLine(line));
  }, []);

  const broadcastPlayerState = useCallback(() => {
    void emitPlayerState({
      state: snapshot.state,
      isPlaying: snapshot.state === 'PLAYING',
      trackId: activeTrack?.id ?? null,
      title: activeTrack?.title ?? '',
      artist: activeTrack?.artist ?? '',
      coverUrl: activeTrack?.coverUrl ?? '',
      currentTimeSec: snapshot.currentTimeSec,
      durationSec: snapshot.durationSec || activeTrack?.durationSec || 0,
      activeLyricText: activeLyricLine?.text ?? '',
      lyrics: lyricLines.map((line) => ({ time: line.timeMs / 1000, text: line.text })),
      queue: (isRadioMode ? radioQueue : queue).slice(0, 20),
    });
  }, [snapshot, activeTrack, activeLyricLine, lyricLines, isRadioMode, radioQueue, queue]);

  broadcastPlayerStateRef.current = broadcastPlayerState;

  // Sync player state to Tauri Dynamic Island overlay
  useEffect(() => {
    broadcastPlayerState();
  }, [broadcastPlayerState]);

  // Offline Manager actions
  const downloadOfflineTrack = useCallback(async (track: Track, audioUrl: string) => {
    const downloaded = await offlineManager.downloadTrack(track, audioUrl, (pct) => {
      setDownloadProgressMap((prev) => ({ ...prev, [track.id]: pct }));
    });
    const list = await offlineManager.listOfflineTracks();
    setOfflineTracks(list);
    return downloaded;
  }, []);

  const removeOfflineTrack = useCallback(async (trackId: string) => {
    await offlineManager.removeOfflineTrack(trackId);
    const list = await offlineManager.listOfflineTracks();
    setOfflineTracks(list);
  }, []);

  // Radio Unlimited actions
  const startRadio = useCallback(async (seed: RadioSeed, customCatalog?: Track[]) => {
    const pool = customCatalog ?? catalogRef.current;
    const generated = moodRadioEngine.startSession(seed, pool, 10);
    setRadioQueue(generated);
    setIsRadioMode(true);
    if (generated.length > 0) {
      await audioEngine.playTrack(generated[0]);
      if (generated[1]) {
        void audioEngine.prefetchStreamUrl(generated[1]);
      }
    }
    return generated;
  }, []);

  const recordRadioLike = useCallback((track: Track) => {
    moodRadioEngine.contextStore.recordSignal({
      trackId: track.id,
      artist: track.artist,
      type: 'LIKE',
      timestamp: Date.now(),
    });
  }, []);

  const recordRadioReplay = useCallback((track: Track) => {
    moodRadioEngine.contextStore.recordSignal({
      trackId: track.id,
      artist: track.artist,
      type: 'REPLAY',
      timestamp: Date.now(),
    });
  }, []);

  // Zero-Paste Playlist Sync actions
  const syncPlaylist = useCallback(
    (
      existing: PlaylistMetadata,
      incomingTracks: Track[],
      candidatePool?: Track[]
    ): PlaylistSyncResult => {
      return playlistSyncService.syncPlaylist(
        existing,
        incomingTracks,
        candidatePool ?? catalogRef.current
      );
    },
    []
  );

  const manualRematchTrack = useCallback(
    (playlist: PlaylistMetadata, unmatchedTrackId: string, replacement: Track) => {
      return playlistSyncService.manualRematchTrack(
        playlist,
        unmatchedTrackId,
        replacement
      );
    },
    []
  );

  return {
    snapshot,
    activeTrack,
    queue,
    setQueue: setQueueSynced,
    appendToQueue,
    removeFromQueue,
    shuffle,
    setShuffle,
    repeatOne,
    setRepeatOne,
    repeatMode,
    setRepeatMode,
    cycleRepeat,
    playTrack,
    togglePlay,
    pause,
    next,
    prev,
    seek,
    setVolume,
    setMuted,
    offlineTracks,
    downloadProgressMap,
    isTrackOffline: (trackId: string) => offlineManager.isTrackOffline(trackId),
    downloadOfflineTrack,
    removeOfflineTrack,
    lyricLines,
    lyricOffsetMs,
    activeLyricIndex,
    activeLyricLine,
    loadLyricsFromLrc,
    setLyrics,
    setLyricOffsetMs,
    seekToLyricLine,
    radioQueue,
    isRadioMode,
    startRadio,
    recordRadioLike,
    recordRadioReplay,
    syncPlaylist,
    manualRematchTrack,
    broadcastPlayerState,
  };
}
