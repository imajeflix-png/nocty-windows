import {
  desktopPathExists,
  isDesktopRuntime,
  readOfflineManifestJson,
  removeOfflineMediaFile,
  writeOfflineManifestJson,
  writeOfflineMediaBytes,
} from '../lib/desktopBridge';
import type { Track } from '../types/music';

const PREVIEW_MANIFEST_KEY = 'nocty-offline-manifest';

interface OfflineManifestPayload {
  version: number;
  updatedAt: string;
  tracks: Track[];
}

export interface OfflineFetchLike {
  (input: string, init?: RequestInit): Promise<Response>;
}

function getPreviewStorage(): Storage | null {
  if (typeof window === 'undefined') {
    return null;
  }
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

function guessExtension(url: string, contentType: string | null, fallback: string): string {
  const ct = (contentType ?? '').toLowerCase();
  if (ct.includes('flac')) return 'flac';
  if (ct.includes('mp4') || ct.includes('aac') || ct.includes('m4a')) return 'm4a';
  if (ct.includes('ogg') || ct.includes('opus')) return 'ogg';
  if (ct.includes('mpeg') || ct.includes('mp3')) return 'mp3';
  if (ct.includes('webp')) return 'webp';
  if (ct.includes('png')) return 'png';
  if (ct.includes('jpeg') || ct.includes('jpg')) return 'jpg';

  const cleanUrl = url.split('?')[0] ?? '';
  const match = cleanUrl.match(/\.([a-zA-Z0-9]{2,5})$/);
  if (match && match[1]) {
    return match[1].toLowerCase();
  }
  return fallback;
}

function safeFileId(trackId: string): string {
  return trackId.replace(/[^a-zA-Z0-9_-]/g, '_');
}

export class OfflineManager {
  private manifestMap = new Map<string, Track>();
  private blobUrlMap = new Map<string, string>();
  private hydratedFromDisk = false;
  private readonly fetchFn: OfflineFetchLike;

  constructor(fetchFn?: OfflineFetchLike) {
    this.fetchFn =
      fetchFn ??
      ((input, init) => {
        if (typeof fetch !== 'function') {
          return Promise.reject(new Error('Fetch API is unavailable in this runtime.'));
        }
        return fetch(input, init);
      });
    this.hydrateSyncFromPreviewStorage();
  }

  private hydrateSyncFromPreviewStorage(): void {
    const storage = getPreviewStorage();
    if (!storage) {
      return;
    }
    try {
      const raw = storage.getItem(PREVIEW_MANIFEST_KEY);
      if (raw) {
        this.applySerializedManifest(raw);
      }
    } catch {
      // Safe fallback
    }
  }

  private applySerializedManifest(raw: string): void {
    try {
      const parsed = JSON.parse(raw) as Partial<OfflineManifestPayload> | Track[];
      const items = Array.isArray(parsed)
        ? parsed
        : Array.isArray(parsed.tracks)
          ? parsed.tracks
          : [];
      this.manifestMap.clear();
      for (const item of items) {
        if (item && typeof item.id === 'string') {
          this.manifestMap.set(item.id, { ...item, isOffline: true });
        }
      }
    } catch {
      // Ignore corrupt manifest safely
    }
  }

  private async ensureHydrated(): Promise<void> {
    if (this.hydratedFromDisk) {
      return;
    }
    this.hydratedFromDisk = true;
    const raw = await readOfflineManifestJson();
    if (raw) {
      this.applySerializedManifest(raw);
    }
  }

  private async persistManifest(): Promise<void> {
    const payload: OfflineManifestPayload = {
      version: 1,
      updatedAt: new Date().toISOString(),
      tracks: Array.from(this.manifestMap.values()),
    };
    const serialized = JSON.stringify(payload, null, 2);

    const storage = getPreviewStorage();
    if (storage) {
      try {
        storage.setItem(PREVIEW_MANIFEST_KEY, serialized);
      } catch {
        // Ignore quota errors in preview
      }
    }

    await writeOfflineManifestJson(serialized);
  }

  async listOfflineTracks(): Promise<Track[]> {
    await this.ensureHydrated();
    return Array.from(this.manifestMap.values()).map((t) => ({ ...t }));
  }

  isTrackOffline(trackId: string): boolean {
    return this.manifestMap.has(trackId);
  }

  async getLocalAudioPath(trackId: string): Promise<string | null> {
    await this.ensureHydrated();
    const record = this.manifestMap.get(trackId);
    if (!record || !record.localAudioPath) {
      return null;
    }

    const blobUrl = this.blobUrlMap.get(trackId);
    if (blobUrl) {
      return blobUrl;
    }

    if (isDesktopRuntime()) {
      const exists = await desktopPathExists(record.localAudioPath);
      return exists ? record.localAudioPath : null;
    }

    return record.localAudioPath;
  }

  async downloadTrack(
    track: Track,
    audioUrl: string,
    onProgress?: (pct: number) => void
  ): Promise<Track> {
    await this.ensureHydrated();
    onProgress?.(0);

    const response = await this.fetchFn(audioUrl);
    if (!response.ok) {
      throw new Error(`Gagal mengunduh audio (${response.status})`);
    }

    const contentLengthHeader = response.headers.get('content-length');
    const totalBytes = contentLengthHeader ? Number(contentLengthHeader) : 0;

    let audioBytes: Uint8Array;
    if (response.body && typeof response.body.getReader === 'function') {
      const reader = response.body.getReader();
      const chunks: Uint8Array[] = [];
      let receivedBytes = 0;

      while (true) {
        const { done, value } = await reader.read();
        if (done) {
          break;
        }
        if (value) {
          chunks.push(value);
          receivedBytes += value.byteLength;
          if (totalBytes > 0) {
            const pct = Math.min(99, Math.round((receivedBytes / totalBytes) * 100));
            onProgress?.(pct);
          }
        }
      }

      audioBytes = new Uint8Array(receivedBytes);
      let offset = 0;
      for (const chunk of chunks) {
        audioBytes.set(chunk, offset);
        offset += chunk.byteLength;
      }
    } else {
      const buffer = await response.arrayBuffer();
      audioBytes = new Uint8Array(buffer);
    }

    const audioExt = guessExtension(audioUrl, response.headers.get('content-type'), 'm4a');
    const safeId = safeFileId(track.id);
    const audioRelativePath = `audio/${safeId}.${audioExt}`;

    let localAudioPath: string;
    if (isDesktopRuntime()) {
      const writtenPath = await writeOfflineMediaBytes(audioRelativePath, audioBytes);
      localAudioPath = writtenPath ?? audioUrl;
    } else {
      if (typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function' && typeof Blob !== 'undefined') {
        const prevBlob = this.blobUrlMap.get(track.id);
        if (prevBlob) {
          URL.revokeObjectURL(prevBlob);
        }
        const mimeType = response.headers.get('content-type') || 'audio/mpeg';
        const copy = new Uint8Array(audioBytes.byteLength);
        copy.set(audioBytes);
        const blobUrl = URL.createObjectURL(new Blob([copy], { type: mimeType }));
        this.blobUrlMap.set(track.id, blobUrl);
        localAudioPath = blobUrl;
      } else {
        localAudioPath = audioUrl;
      }
    }

    let localCoverPath = track.localCoverPath;
    if (track.coverUrl && isDesktopRuntime()) {
      try {
        const coverResp = await this.fetchFn(track.coverUrl);
        if (coverResp.ok) {
          const coverBuf = new Uint8Array(await coverResp.arrayBuffer());
          const coverExt = guessExtension(
            track.coverUrl,
            coverResp.headers.get('content-type'),
            'jpg'
          );
          const writtenCover = await writeOfflineMediaBytes(
            `covers/${safeId}.${coverExt}`,
            coverBuf
          );
          if (writtenCover) {
            localCoverPath = writtenCover;
          }
        }
      } catch {
        // Cover caching is best-effort
      }
    } else if (track.coverUrl) {
      localCoverPath = track.coverUrl;
    }

    const offlineTrack: Track = {
      ...track,
      isOffline: true,
      localAudioPath,
      localCoverPath,
    };

    this.manifestMap.set(track.id, offlineTrack);
    await this.persistManifest();
    onProgress?.(100);
    return offlineTrack;
  }

  async removeOfflineTrack(trackId: string): Promise<void> {
    await this.ensureHydrated();
    const existing = this.manifestMap.get(trackId);
    if (!existing) {
      return;
    }

    const blobUrl = this.blobUrlMap.get(trackId);
    if (blobUrl && typeof URL !== 'undefined' && typeof URL.revokeObjectURL === 'function') {
      URL.revokeObjectURL(blobUrl);
      this.blobUrlMap.delete(trackId);
    }

    if (isDesktopRuntime()) {
      if (existing.localAudioPath) {
        await removeOfflineMediaFile(existing.localAudioPath);
      }
      if (existing.localCoverPath) {
        await removeOfflineMediaFile(existing.localCoverPath);
      }
    }

    this.manifestMap.delete(trackId);
    await this.persistManifest();
  }
}

export const offlineManager = new OfflineManager();
