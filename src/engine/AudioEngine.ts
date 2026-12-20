import { convertDesktopFileSrc, isDesktopRuntime } from '../lib/desktopBridge';
import type { AudioEngineSnapshot, PlaybackState, Track } from '../types/music';
import { offlineManager, type OfflineManager } from './OfflineManager';
import {
  StreamResolver,
  type ResolvedAudioCandidate,
  type ResolvedAudioStream,
  type StreamSourceKind,
} from './StreamResolver';

export interface StreamResolveContext {
  track: Track;
  signal: AbortSignal;
  isFallback?: boolean;
}

export type StreamResolverFn = (ctx: StreamResolveContext) => Promise<string>;
export type { StreamResolverFn as StreamResolver };

export interface AudioElementLike {
  src: string;
  currentTime: number;
  readonly duration: number;
  volume: number;
  muted: boolean;
  preload: string;
  readonly buffered: {
    length: number;
    end: (index: number) => number;
  };
  play: () => Promise<void>;
  pause: () => void;
  load: () => void;
  addEventListener: (type: string, listener: EventListenerOrEventListenerObject) => void;
  removeEventListener: (type: string, listener: EventListenerOrEventListenerObject) => void;
}

export interface AudioEngineOptions {
  offlineStore?: Pick<OfflineManager, 'getLocalAudioPath'>;
  streamResolver?: StreamResolver;
  resolveStreamUrl?: StreamResolverFn;
  resolveFallbackUrl?: StreamResolverFn;
  cacheTtlMs?: number;
  retryBackoffMs?: readonly number[];
  stallTimeoutMs?: number;
  createAudioElement?: () => AudioElementLike;
  sleepFn?: (ms: number, signal?: AbortSignal) => Promise<void>;
}

const DEFAULT_CACHE_TTL_MS = 30 * 60 * 1000; // 30 minutes
const DEFAULT_RETRY_BACKOFF_MS = [500, 1200, 2500] as const;
const DEFAULT_STALL_TIMEOUT_MS = 8000; // 8-second Stall Watchdog
const FRIENDLY_AUDIO_ERROR = 'Jalur audio sibuk';
const PREVIEW_DESKTOP_REQUIRED_ERROR = 'Perlu Desktop App';

interface CachedStreamEntry {
  url: string;
  candidates?: ResolvedAudioCandidate[];
  source: StreamSourceKind;
  durationSec?: number;
  expiresAt: number;
}

function defaultSleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new DOMException('Aborted', 'AbortError'));
      return;
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      reject(new DOMException('Aborted', 'AbortError'));
    };
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

function createHeadlessAudioShim(): AudioElementLike {
  let _src = '';
  let _currentTime = 0;
  let _volume = 0.78;
  let _muted = false;
  const listeners = new Map<string, Set<EventListenerOrEventListenerObject>>();

  const emit = (type: string) => {
    const handlers = listeners.get(type);
    if (!handlers) return;
    const evt = typeof Event !== 'undefined' ? new Event(type) : ({ type } as Event);
    for (const h of handlers) {
      if (typeof h === 'function') h(evt);
      else h.handleEvent(evt);
    }
  };

  return {
    get src() {
      return _src;
    },
    set src(val: string) {
      _src = val;
    },
    get currentTime() {
      return _currentTime;
    },
    set currentTime(val: number) {
      _currentTime = Math.max(0, val);
      emit('timeupdate');
    },
    duration: 0,
    get volume() {
      return _volume;
    },
    set volume(val: number) {
      _volume = Math.max(0, Math.min(1, val));
    },
    get muted() {
      return _muted;
    },
    set muted(val: boolean) {
      _muted = val;
    },
    preload: 'auto',
    buffered: {
      length: 0,
      end: () => 0,
    },
    async play() {
      emit('canplay');
      emit('playing');
    },
    pause() {
      emit('pause');
    },
    load() {
      emit('loadstart');
    },
    addEventListener(type, listener) {
      let set = listeners.get(type);
      if (!set) {
        set = new Set();
        listeners.set(type, set);
      }
      set.add(listener);
    },
    removeEventListener(type, listener) {
      listeners.get(type)?.delete(listener);
    },
  };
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

export class AudioEngine {
  private readonly audio: AudioElementLike;
  private readonly offlineStore: Pick<OfflineManager, 'getLocalAudioPath'>;
  private readonly streamResolver: StreamResolver;
  private readonly customResolveStreamUrl?: StreamResolverFn;
  private readonly customResolveFallbackUrl?: StreamResolverFn;
  private readonly cacheTtlMs: number;
  private readonly retryBackoffMs: readonly number[];
  private readonly stallTimeoutMs: number;
  private readonly sleepFn: (ms: number, signal?: AbortSignal) => Promise<void>;

  private readonly streamCache = new Map<string, CachedStreamEntry>();
  private readonly subscribers = new Set<(snapshot: AudioEngineSnapshot) => void>();
  private readonly endedSubscribers = new Set<() => void>();

  private activeAbortController: AbortController | null = null;
  private playGeneration = 0;
  private destroyed = false;

  private activeCandidates: ResolvedAudioCandidate[] = [];
  private activeCandidateIndex = 0;
  private stallTimer: ReturnType<typeof setTimeout> | null = null;
  private isRotatingCandidate = false;

  private snapshot: AudioEngineSnapshot = {
    state: 'IDLE',
    currentTrack: null,
    currentTimeSec: 0,
    durationSec: 0,
    volume: 0.78,
    isMuted: false,
    bufferedPercent: 0,
    errorMessage: null,
    isUsingOfflineFile: false,
    isPreviewOnly: false,
    streamSource: undefined,
  };

  private readonly boundHandlers: Array<[string, EventListener]> = [];

  constructor(options: AudioEngineOptions = {}) {
    this.offlineStore = options.offlineStore ?? offlineManager;
    this.streamResolver =
      options.streamResolver ?? new StreamResolver({ offlineStore: this.offlineStore });
    this.customResolveStreamUrl = options.resolveStreamUrl;
    this.customResolveFallbackUrl = options.resolveFallbackUrl;
    this.cacheTtlMs = options.cacheTtlMs ?? DEFAULT_CACHE_TTL_MS;
    this.retryBackoffMs = options.retryBackoffMs ?? DEFAULT_RETRY_BACKOFF_MS;
    this.stallTimeoutMs = options.stallTimeoutMs ?? DEFAULT_STALL_TIMEOUT_MS;
    this.sleepFn = options.sleepFn ?? defaultSleep;

    if (options.createAudioElement) {
      this.audio = options.createAudioElement();
    } else if (typeof Audio !== 'undefined') {
      this.audio = new Audio() as unknown as AudioElementLike;
    } else {
      this.audio = createHeadlessAudioShim();
    }

    this.audio.preload = 'auto';
    this.audio.volume = this.snapshot.volume;
    this.audio.muted = this.snapshot.isMuted;
    this.bindAudioEvents();
  }

  private clearStallWatchdog(): void {
    if (this.stallTimer !== null) {
      clearTimeout(this.stallTimer);
      this.stallTimer = null;
    }
  }

  private armStallWatchdog(generation: number): void {
    this.clearStallWatchdog();
    if (this.destroyed || this.stallTimeoutMs <= 0) {
      return;
    }
    this.stallTimer = setTimeout(() => {
      this.stallTimer = null;
      void this.handlePlaybackStallOrError(generation);
    }, this.stallTimeoutMs);
  }

  private async handlePlaybackStallOrError(generation: number): Promise<void> {
    if (this.destroyed || generation !== this.playGeneration || this.isRotatingCandidate) {
      return;
    }
    this.clearStallWatchdog();

    const currentTrack = this.snapshot.currentTrack;
    if (!currentTrack) {
      return;
    }

    this.isRotatingCandidate = true;
    try {
      while (this.activeCandidateIndex + 1 < this.activeCandidates.length) {
        if (this.destroyed || generation !== this.playGeneration) {
          return;
        }
        this.activeCandidateIndex += 1;
        const nextCandidate = this.activeCandidates[this.activeCandidateIndex];
        const resumeSec = this.snapshot.currentTimeSec > 1 ? this.snapshot.currentTimeSec : 0;

        this.updateSnapshot({
          state: 'BUFFERING',
          errorMessage: null,
          durationSec: nextCandidate.durationSec ?? this.snapshot.durationSec,
        });

        try {
          this.audio.pause();
          this.audio.src = nextCandidate.url;
          this.audio.load();
          this.armStallWatchdog(generation);
          await this.audio.play();
          if (this.destroyed || generation !== this.playGeneration) {
            this.audio.pause();
            return;
          }
          if (resumeSec > 0) {
            this.audio.currentTime = resumeSec;
          }
          this.clearStallWatchdog();
          this.updateSnapshot({
            state: 'PLAYING',
            errorMessage: null,
          });
          return;
        } catch {
          this.clearStallWatchdog();
          // Try next candidate in loop
        }
      }

      // All candidates exhausted -> stop playback and surface error
      if (!this.destroyed && generation === this.playGeneration) {
        this.streamCache.delete(currentTrack.id);
        this.audio.pause();
        this.updateSnapshot({
          state: 'ERROR',
          errorMessage: FRIENDLY_AUDIO_ERROR,
        });
      }
    } finally {
      this.isRotatingCandidate = false;
    }
  }

  private bindAudioEvents(): void {
    const on = (event: string, fn: () => void) => {
      const listener: EventListener = () => {
        if (!this.destroyed) {
          fn();
        }
      };
      this.audio.addEventListener(event, listener);
      this.boundHandlers.push([event, listener]);
    };

    on('waiting', () => {
      if (this.snapshot.state === 'PLAYING' || this.snapshot.state === 'RESOLVING') {
        this.updateSnapshot({ state: 'BUFFERING' });
        if (this.activeCandidates.length > 0) {
          this.armStallWatchdog(this.playGeneration);
        }
      }
    });

    on('stalled', () => {
      if (
        (this.snapshot.state === 'PLAYING' || this.snapshot.state === 'BUFFERING') &&
        this.activeCandidates.length > 0
      ) {
        this.updateSnapshot({ state: 'BUFFERING' });
        this.armStallWatchdog(this.playGeneration);
      }
    });

    on('playing', () => {
      this.clearStallWatchdog();
      this.updateSnapshot({
        state: 'PLAYING',
        errorMessage: null,
      });
    });

    on('pause', () => {
      this.clearStallWatchdog();
      if (
        !this.isRotatingCandidate &&
        (this.snapshot.state === 'PLAYING' || this.snapshot.state === 'BUFFERING')
      ) {
        this.updateSnapshot({ state: 'PAUSED' });
      }
    });

    on('ended', () => {
      this.clearStallWatchdog();
      this.updateSnapshot({
        state: 'PAUSED',
        currentTimeSec: this.snapshot.durationSec,
      });
      for (const listener of this.endedSubscribers) {
        listener();
      }
    });

    on('error', () => {
      if (
        !this.isRotatingCandidate &&
        (this.snapshot.state === 'RESOLVING' ||
          this.snapshot.state === 'BUFFERING' ||
          this.snapshot.state === 'PLAYING')
      ) {
        void this.handlePlaybackStallOrError(this.playGeneration);
      }
    });

    on('timeupdate', () => {
      if (this.snapshot.state === 'RESOLVING') {
        return;
      }
      const nextTime = Number.isFinite(this.audio.currentTime)
        ? this.audio.currentTime
        : this.snapshot.currentTimeSec;
      const nextDuration =
        Number.isFinite(this.audio.duration) && this.audio.duration > 0
          ? this.audio.duration
          : this.snapshot.durationSec;

      if (nextTime > 0 && this.snapshot.state === 'PLAYING') {
        this.clearStallWatchdog();
      }

      this.updateSnapshot({
        currentTimeSec: nextTime,
        durationSec: nextDuration,
      });
    });

    on('loadedmetadata', () => {
      if (this.snapshot.state === 'RESOLVING') {
        return;
      }
      if (Number.isFinite(this.audio.duration) && this.audio.duration > 0) {
        this.updateSnapshot({ durationSec: this.audio.duration });
      }
    });

    on('progress', () => {
      if (this.snapshot.state === 'RESOLVING') {
        return;
      }
      const dur =
        Number.isFinite(this.audio.duration) && this.audio.duration > 0
          ? this.audio.duration
          : this.snapshot.durationSec;
      if (dur > 0 && this.audio.buffered.length > 0) {
        const end = this.audio.buffered.end(this.audio.buffered.length - 1);
        const pct = Math.min(100, Math.max(0, Math.round((end / dur) * 100)));
        this.updateSnapshot({ bufferedPercent: pct });
      }
    });
  }

  private updateSnapshot(patch: Partial<AudioEngineSnapshot>): void {
    this.snapshot = { ...this.snapshot, ...patch };
    const copy = { ...this.snapshot };
    for (const listener of this.subscribers) {
      listener(copy);
    }
  }

  getSnapshot(): AudioEngineSnapshot {
    return { ...this.snapshot };
  }

  subscribe(listener: (snapshot: AudioEngineSnapshot) => void): () => void {
    this.subscribers.add(listener);
    listener({ ...this.snapshot });
    return () => {
      this.subscribers.delete(listener);
    };
  }

  onEnded(listener: () => void): () => void {
    this.endedSubscribers.add(listener);
    return () => {
      this.endedSubscribers.delete(listener);
    };
  }

  private getCachedStream(trackId: string): CachedStreamEntry | null {
    const entry = this.streamCache.get(trackId);
    if (!entry) {
      return null;
    }
    if (Date.now() >= entry.expiresAt) {
      this.streamCache.delete(trackId);
      return null;
    }
    return entry;
  }

  private setCachedStream(trackId: string, stream: ResolvedAudioStream): void {
    this.streamCache.set(trackId, {
      url: stream.url,
      candidates: stream.candidates,
      source: stream.source,
      durationSec: stream.durationSec,
      expiresAt: Date.now() + this.cacheTtlMs,
    });
  }

  getStreamCacheSize(): number {
    const now = Date.now();
    for (const [id, entry] of this.streamCache.entries()) {
      if (now >= entry.expiresAt) {
        this.streamCache.delete(id);
      }
    }
    return this.streamCache.size;
  }

  private async resolvePrimaryStream(
    track: Track,
    signal: AbortSignal
  ): Promise<ResolvedAudioStream> {
    if (this.customResolveStreamUrl) {
      const url = await this.customResolveStreamUrl({
        track,
        signal,
        isFallback: false,
      });
      return {
        url,
        candidates: [{ url, durationSec: track.durationSec }],
        isPreviewOnly: false,
        source: 'resolver',
        durationSec: track.durationSec,
      };
    }

    return await this.streamResolver.resolveFullTrack(track, signal);
  }

  private async resolveFallbackStream(
    track: Track,
    signal: AbortSignal
  ): Promise<ResolvedAudioStream> {
    if (this.customResolveFallbackUrl) {
      const url = await this.customResolveFallbackUrl({
        track,
        signal,
        isFallback: true,
      });
      return {
        url,
        candidates: [{ url, durationSec: track.durationSec }],
        isPreviewOnly: false,
        source: 'resolver',
        durationSec: track.durationSec,
      };
    }

    // Zero 30s preview fallback: distinguish browser preview limitation from desktop stream busy
    if (!this.customResolveStreamUrl && !this.streamResolver.hasFullTrackResolver() && !isDesktopRuntime()) {
      throw new Error(PREVIEW_DESKTOP_REQUIRED_ERROR);
    }
    throw new Error(FRIENDLY_AUDIO_ERROR);
  }

  async prefetchStreamUrl(track: Track): Promise<string | null> {
    if (this.destroyed) {
      return null;
    }
    const localPath = await this.offlineStore.getLocalAudioPath(track.id);
    if (localPath) {
      return convertDesktopFileSrc(localPath);
    }
    const cached = this.getCachedStream(track.id);
    if (cached) {
      return cached.url;
    }
    const controller = new AbortController();
    try {
      const resolved = await this.resolvePrimaryStream(track, controller.signal);
      this.setCachedStream(track.id, resolved);
      return resolved.url;
    } catch {
      return null;
    }
  }

  async playTrack(track: Track): Promise<void> {
    if (this.destroyed) {
      return;
    }

    if (this.activeAbortController) {
      this.activeAbortController.abort();
    }
    this.clearStallWatchdog();
    const controller = new AbortController();
    this.activeAbortController = controller;
    const generation = ++this.playGeneration;

    this.activeCandidates = [];
    this.activeCandidateIndex = 0;

    this.audio.pause();
    this.audio.currentTime = 0;
    if (this.audio.src) {
      this.audio.src = '';
    }
    this.updateSnapshot({
      state: 'RESOLVING',
      currentTrack: track,
      currentTimeSec: 0,
      durationSec: track.durationSec,
      bufferedPercent: 0,
      errorMessage: null,
      isUsingOfflineFile: false,
      isPreviewOnly: false,
      streamSource: undefined,
    });

    try {
      // 1. Absolute Offline Priority
      const offlineStream = await this.streamResolver.resolveLocalOffline(track, controller.signal);
      if (controller.signal.aborted || generation !== this.playGeneration) {
        return;
      }

      if (offlineStream) {
        await this.loadAndStartPlayback(offlineStream, controller.signal, generation);
        return;
      }

      // 2. Check 30-min TTL Stream URL Cache
      const cached = this.getCachedStream(track.id);
      if (cached) {
        try {
          await this.loadAndStartPlayback(
            {
              url: cached.url,
              candidates: cached.candidates,
              isPreviewOnly: false,
              source: cached.source,
              durationSec: cached.durationSec,
            },
            controller.signal,
            generation
          );
          return;
        } catch (err) {
          if (isAbortError(err) || controller.signal.aborted) {
            return;
          }
          this.streamCache.delete(track.id);
        }
      }

      // 3. Full-Song Primary Stream Resolve + Playback with 3x Exponential Backoff (500ms -> 1200ms -> 2500ms)
      const shouldRetryPrimary =
        Boolean(this.customResolveStreamUrl) || this.streamResolver.hasFullTrackResolver();

      if (shouldRetryPrimary) {
        for (let attempt = 0; attempt <= this.retryBackoffMs.length; attempt += 1) {
          if (controller.signal.aborted || generation !== this.playGeneration) {
            return;
          }
          try {
            const resolved = await this.resolvePrimaryStream(track, controller.signal);
            if (controller.signal.aborted || generation !== this.playGeneration) {
              return;
            }
            this.setCachedStream(track.id, resolved);
            await this.loadAndStartPlayback(resolved, controller.signal, generation);
            return;
          } catch (err) {
            if (isAbortError(err) || controller.signal.aborted || generation !== this.playGeneration) {
              return;
            }
            if (attempt < this.retryBackoffMs.length) {
              await this.sleepFn(this.retryBackoffMs[attempt], controller.signal);
            }
          }
        }
      }

      // 4. Optional injected fallback hook (never 30s previewUrl)
      if (controller.signal.aborted || generation !== this.playGeneration) {
        return;
      }
      const fallbackStream = await this.resolveFallbackStream(track, controller.signal);
      if (controller.signal.aborted || generation !== this.playGeneration) {
        return;
      }
      this.setCachedStream(track.id, fallbackStream);
      await this.loadAndStartPlayback(fallbackStream, controller.signal, generation);
    } catch (err) {
      this.clearStallWatchdog();
      if (isAbortError(err) || controller.signal.aborted || generation !== this.playGeneration) {
        return;
      }
      this.audio.pause();
      const state: PlaybackState = 'ERROR';
      const errorMessage =
        err instanceof Error && err.message === PREVIEW_DESKTOP_REQUIRED_ERROR
          ? PREVIEW_DESKTOP_REQUIRED_ERROR
          : FRIENDLY_AUDIO_ERROR;
      this.updateSnapshot({
        state,
        errorMessage,
      });
    }
  }

  private async loadAndStartPlayback(
    stream: ResolvedAudioStream,
    signal: AbortSignal,
    generation: number
  ): Promise<void> {
    if (signal.aborted || generation !== this.playGeneration) {
      throw new DOMException('Aborted', 'AbortError');
    }

    const isOfflineFile = stream.source === 'offline';
    const candidates: ResolvedAudioCandidate[] =
      stream.candidates && stream.candidates.length > 0
        ? stream.candidates
        : [{ url: stream.url, durationSec: stream.durationSec }];

    this.activeCandidates = candidates;

    let lastErr: unknown = null;
    for (let idx = 0; idx < candidates.length; idx += 1) {
      if (signal.aborted || generation !== this.playGeneration) {
        throw new DOMException('Aborted', 'AbortError');
      }

      this.activeCandidateIndex = idx;
      const candidate = candidates[idx];

      this.updateSnapshot({
        state: 'BUFFERING',
        isUsingOfflineFile: isOfflineFile,
        isPreviewOnly: false,
        streamSource: stream.source,
        durationSec: candidate.durationSec ?? stream.durationSec ?? this.snapshot.durationSec,
        errorMessage: null,
      });

      try {
        this.audio.src = candidate.url;
        this.audio.currentTime = 0;
        this.audio.load();
        this.armStallWatchdog(generation);
        await this.audio.play();

        if (signal.aborted || generation !== this.playGeneration) {
          this.clearStallWatchdog();
          this.audio.pause();
          throw new DOMException('Aborted', 'AbortError');
        }

        this.clearStallWatchdog();

        const resolvedDuration =
          Number.isFinite(this.audio.duration) && this.audio.duration > 0
            ? this.audio.duration
            : candidate.durationSec ?? stream.durationSec ?? this.snapshot.durationSec;

        this.updateSnapshot({
          state: 'PLAYING',
          errorMessage: null,
          isUsingOfflineFile: isOfflineFile,
          isPreviewOnly: false,
          streamSource: stream.source,
          durationSec: resolvedDuration,
        });
        return;
      } catch (err) {
        this.clearStallWatchdog();
        if (isAbortError(err) || signal.aborted || generation !== this.playGeneration) {
          throw err;
        }
        lastErr = err;
      }
    }

    throw lastErr instanceof Error ? lastErr : new Error(FRIENDLY_AUDIO_ERROR);
  }

  async togglePlay(): Promise<void> {
    if (this.destroyed) {
      return;
    }
    if (this.snapshot.state === 'PLAYING') {
      this.pause();
      return;
    }
    if (this.snapshot.state === 'PAUSED' && this.audio.src) {
      try {
        this.updateSnapshot({ state: 'BUFFERING', errorMessage: null });
        this.armStallWatchdog(this.playGeneration);
        await this.audio.play();
        this.clearStallWatchdog();
        this.updateSnapshot({ state: 'PLAYING' });
      } catch {
        this.clearStallWatchdog();
        await this.handlePlaybackStallOrError(this.playGeneration);
      }
      return;
    }
    if (this.snapshot.currentTrack) {
      await this.playTrack(this.snapshot.currentTrack);
    }
  }

  pause(): void {
    if (this.destroyed) {
      return;
    }
    this.clearStallWatchdog();
    if (this.activeAbortController) {
      this.activeAbortController.abort();
      this.activeAbortController = null;
    }
    this.audio.pause();
    if (this.snapshot.currentTrack) {
      this.updateSnapshot({ state: 'PAUSED' });
    } else {
      this.updateSnapshot({ state: 'IDLE' });
    }
  }

  seek(sec: number): void {
    if (this.destroyed) {
      return;
    }
    const maxDuration = this.snapshot.durationSec || this.snapshot.currentTrack?.durationSec || 0;
    const clamped = Math.max(0, Math.min(sec, maxDuration || sec));
    this.audio.currentTime = clamped;
    this.updateSnapshot({ currentTimeSec: clamped });
  }

  setVolume(value: number): void {
    if (this.destroyed) {
      return;
    }
    const clamped = Math.max(0, Math.min(1, value));
    this.audio.volume = clamped;
    this.updateSnapshot({ volume: clamped });
  }

  setMuted(muted: boolean): void {
    if (this.destroyed) {
      return;
    }
    this.audio.muted = muted;
    this.updateSnapshot({ isMuted: muted });
  }

  destroy(): void {
    if (this.destroyed) {
      return;
    }
    this.destroyed = true;
    this.clearStallWatchdog();
    if (this.activeAbortController) {
      this.activeAbortController.abort();
      this.activeAbortController = null;
    }
    this.audio.pause();
    for (const [event, listener] of this.boundHandlers) {
      this.audio.removeEventListener(event, listener);
    }
    this.boundHandlers.length = 0;
    this.activeCandidates = [];
    this.streamCache.clear();
    this.subscribers.clear();
    this.endedSubscribers.clear();
  }
}

export const audioEngine = new AudioEngine();
