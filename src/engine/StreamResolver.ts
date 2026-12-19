import { convertDesktopFileSrc, isDesktopRuntime, tauriInvoke } from '../lib/desktopBridge';
import type { Track } from '../types/music';
import { offlineManager, type OfflineManager } from './OfflineManager';

export type StreamSourceKind = 'offline' | 'resolver';

export interface ResolvedAudioCandidate {
  url: string;
  sourceProfile?: string;
  mimeType?: string;
  durationSec?: number;
}

export interface ResolvedAudioStream {
  url: string;
  candidates?: ResolvedAudioCandidate[];
  isPreviewOnly: false;
  source: StreamSourceKind;
  durationSec?: number;
  sourceProfile?: string;
}

export interface RustResolvedStreamCandidate {
  proxyUrl: string;
  sourceProfile: string;
  mimeType: string;
  durationSec?: number | null;
}

export interface RustResolvedStreamResponse {
  proxyUrl: string;
  candidates?: RustResolvedStreamCandidate[];
  isOfflineFile: boolean;
  sourceProfile: string;
  mimeType: string;
  durationSec?: number | null;
}

export interface StreamResolverOptions {
  offlineStore?: Pick<OfflineManager, 'getLocalAudioPath'>;
  resolverBaseUrl?: string;
  fetchFn?: typeof fetch;
  invokeFn?: <T = unknown>(cmd: string, args?: Record<string, unknown>) => Promise<T | null>;
  isDesktop?: boolean;
}

interface ResolverApiResponse {
  url?: string;
  streamUrl?: string;
  durationSec?: number;
  data?: {
    url?: string;
    streamUrl?: string;
    durationSec?: number;
  };
}

export function getConfiguredAudioResolverUrl(): string {
  try {
    const meta = import.meta as ImportMeta & { env?: Record<string, string | undefined> };
    return (meta.env?.VITE_AUDIO_RESOLVER_URL ?? '').trim();
  } catch {
    return '';
  }
}

export class StreamResolver {
  private readonly offlineStore: Pick<OfflineManager, 'getLocalAudioPath'>;
  private readonly resolverBaseUrl: string;
  private readonly fetchFn: typeof fetch;
  private readonly invokeFn?: <T = unknown>(
    cmd: string,
    args?: Record<string, unknown>
  ) => Promise<T | null>;
  private readonly isDesktopOverride?: boolean;

  constructor(options: StreamResolverOptions = {}) {
    this.offlineStore = options.offlineStore ?? offlineManager;
    this.resolverBaseUrl = (options.resolverBaseUrl ?? getConfiguredAudioResolverUrl()).trim();
    this.fetchFn = options.fetchFn ?? fetch;
    this.invokeFn = options.invokeFn;
    this.isDesktopOverride = options.isDesktop;
  }

  private isDesktop(): boolean {
    return this.isDesktopOverride ?? isDesktopRuntime();
  }

  hasFullTrackResolver(): boolean {
    return this.isDesktop() || this.resolverBaseUrl.length > 0;
  }

  async resolveLocalOffline(track: Track, signal?: AbortSignal): Promise<ResolvedAudioStream | null> {
    if (signal?.aborted) {
      throw new DOMException('Aborted', 'AbortError');
    }

    const explicitPath = (track.localAudioPath ?? '').trim();
    if (explicitPath) {
      const url = convertDesktopFileSrc(explicitPath);
      return {
        url,
        candidates: [{ url, sourceProfile: 'OFFLINE_CACHE' }],
        isPreviewOnly: false,
        source: 'offline',
        durationSec: track.durationSec,
        sourceProfile: 'OFFLINE_CACHE',
      };
    }

    const localPath = await this.offlineStore.getLocalAudioPath(track.id);
    if (signal?.aborted) {
      throw new DOMException('Aborted', 'AbortError');
    }
    if (localPath) {
      const url = convertDesktopFileSrc(localPath);
      return {
        url,
        candidates: [{ url, sourceProfile: 'OFFLINE_CACHE' }],
        isPreviewOnly: false,
        source: 'offline',
        durationSec: track.durationSec,
        sourceProfile: 'OFFLINE_CACHE',
      };
    }

    return null;
  }

  async resolveFullTrack(
    track: Track,
    signal: AbortSignal
  ): Promise<ResolvedAudioStream> {
    if (signal.aborted) {
      throw new DOMException('Aborted', 'AbortError');
    }

    // 1. Desktop Tauri v2 Native Multi-Tier Full-Song Resolver + Loopback Proxy
    if (this.isDesktop()) {
      const invoke = this.invokeFn ?? tauriInvoke;
      const response = await invoke<RustResolvedStreamResponse>('resolve_full_stream', {
        videoId: track.videoId ?? null,
        title: track.title,
        artist: track.artist,
        durationSec: track.durationSec > 0 ? track.durationSec : null,
      });

      if (signal.aborted) {
        throw new DOMException('Aborted', 'AbortError');
      }

      if (response && response.proxyUrl) {
        const candidates: ResolvedAudioCandidate[] =
          response.candidates && response.candidates.length > 0
            ? response.candidates.map((c) => ({
                url: c.proxyUrl,
                sourceProfile: c.sourceProfile,
                mimeType: c.mimeType,
                durationSec: c.durationSec ?? track.durationSec,
              }))
            : [
                {
                  url: response.proxyUrl,
                  sourceProfile: response.sourceProfile,
                  mimeType: response.mimeType,
                  durationSec: response.durationSec ?? track.durationSec,
                },
              ];

        return {
          url: response.proxyUrl,
          candidates,
          isPreviewOnly: false,
          source: response.isOfflineFile ? 'offline' : 'resolver',
          durationSec: response.durationSec ?? track.durationSec,
          sourceProfile: response.sourceProfile,
        };
      }

      if (!this.resolverBaseUrl) {
        throw new Error('Jalur audio sibuk');
      }
    }

    // 2. Optional HTTP Full-Song Resolver Endpoint (Browser Preview)
    if (!this.resolverBaseUrl) {
      throw new Error('Perlu Desktop App');
    }

    const base = this.resolverBaseUrl.replace(/\/+$/, '');
    const params = new URLSearchParams({
      trackId: track.id,
      title: track.title,
      artist: track.artist,
      durationSec: String(track.durationSec || 0),
    });
    if (track.videoId) {
      params.set('videoId', track.videoId);
    }
    if (track.album) {
      params.set('album', track.album);
    }

    const response = await this.fetchFn(`${base}?${params.toString()}`, {
      method: 'GET',
      signal,
    });

    if (!response.ok) {
      throw new Error(`Audio resolver returned ${response.status}`);
    }

    const payload = (await response.json()) as ResolverApiResponse;
    const resolvedUrl = (
      payload.url ??
      payload.streamUrl ??
      payload.data?.url ??
      payload.data?.streamUrl ??
      ''
    ).trim();

    if (!resolvedUrl) {
      throw new Error('Audio resolver response did not contain a stream URL');
    }

    const resolvedDuration =
      payload.durationSec ?? payload.data?.durationSec ?? track.durationSec;

    return {
      url: resolvedUrl,
      candidates: [{ url: resolvedUrl, durationSec: resolvedDuration }],
      isPreviewOnly: false,
      source: 'resolver',
      durationSec: resolvedDuration,
    };
  }

  async resolveBestStream(
    track: Track,
    signal: AbortSignal
  ): Promise<ResolvedAudioStream> {
    const offline = await this.resolveLocalOffline(track, signal);
    if (offline) {
      return offline;
    }
    return this.resolveFullTrack(track, signal);
  }
}

export const defaultStreamResolver = new StreamResolver();
