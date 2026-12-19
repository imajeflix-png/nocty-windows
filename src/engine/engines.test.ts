import assert from 'node:assert/strict';
import test from 'node:test';
import {
  emitPlayerCommand,
  emitPlayerState,
  isDesktopRuntime,
  onPlayerCommand,
  onPlayerState,
  saveSecureToken,
  getSecureToken,
} from '../lib/desktopBridge';
import { authSupabase, getSupabaseClientsStatus, twinSupabase } from '../lib/supabaseClients';
import type { PlaylistMetadata, Track } from '../types/music';
import { AudioEngine } from './AudioEngine';
import { findActiveLineIndex, LyricsEngine, parseLrc } from './LyricsEngine';
import {
  filterRadioCandidates,
  isTrackBlacklisted,
  MoodRadioEngine,
  normalizeTitle,
  RadioSessionContextStore,
} from './MoodRadioEngine';
import { OfflineManager } from './OfflineManager';
import { PlaylistSyncService } from './PlaylistSyncService';

function makeTrack(overrides: Partial<Track> = {}): Track {
  return {
    id: overrides.id ?? 'trk-1',
    title: overrides.title ?? 'Lampu Merah Sudirman',
    artist: overrides.artist ?? 'Aruna & Lantai Dua',
    durationSec: overrides.durationSec ?? 220,
    coverUrl: overrides.coverUrl ?? '/cover.jpg',
    region: overrides.region ?? 'id',
    language: overrides.language ?? 'id',
    genre: overrides.genre ?? 'Indie Pop',
    era: overrides.era ?? '2020s',
    sourcePlatform: overrides.sourcePlatform ?? 'stream',
    ...overrides,
  };
}

// 1. OfflineManager tests
test('OfflineManager downloads, tracks progress, lists, resolves local path, and removes track', async () => {
  const mockFetch = async () =>
    new Response(new Uint8Array([1, 2, 3, 4]), {
      status: 200,
      headers: {
        'content-type': 'audio/mpeg',
        'content-length': '4',
      },
    });

  const manager = new OfflineManager(mockFetch);
  const track = makeTrack({ id: 'off-1', title: 'Lagu Offline' });
  const progresses: number[] = [];

  const saved = await manager.downloadTrack(
    track,
    'https://cdn.example.com/audio/off-1.mp3',
    (pct) => progresses.push(pct)
  );

  assert.equal(saved.isOffline, true);
  assert.ok(saved.localAudioPath);
  assert.equal(manager.isTrackOffline('off-1'), true);
  assert.equal(progresses[progresses.length - 1], 100);

  const list = await manager.listOfflineTracks();
  assert.equal(list.length, 1);
  assert.equal(list[0].id, 'off-1');

  const localPath = await manager.getLocalAudioPath('off-1');
  assert.ok(localPath);

  await manager.removeOfflineTrack('off-1');
  assert.equal(manager.isTrackOffline('off-1'), false);
  assert.equal(await manager.getLocalAudioPath('off-1'), null);
});

// 2. AudioEngine tests
test('AudioEngine prioritizes offline files before calling stream resolver', async () => {
  let resolverCalled = false;
  const engine = new AudioEngine({
    offlineStore: {
      getLocalAudioPath: async (id) => (id === 'off-track' ? '/local/off-track.flac' : null),
    },
    resolveStreamUrl: async () => {
      resolverCalled = true;
      return 'https://stream.example.com/should-not-run.m4a';
    },
  });

  await engine.playTrack(makeTrack({ id: 'off-track' }));
  const snap = engine.getSnapshot();
  assert.equal(resolverCalled, false);
  assert.equal(snap.state, 'PLAYING');
  assert.equal(snap.isUsingOfflineFile, true);
  engine.destroy();
});

test('AudioEngine cancels previous pending resolve via AbortController on rapid switch', async () => {
  const abortedSignals: string[] = [];
  let onSlowStarted!: () => void;
  const slowStarted = new Promise<void>((resolve) => {
    onSlowStarted = resolve;
  });

  const engine = new AudioEngine({
    offlineStore: { getLocalAudioPath: async () => null },
    resolveStreamUrl: async ({ track, signal }) => {
      if (track.id === 'slow-track') {
        onSlowStarted();
      }
      return await new Promise<string>((resolve, reject) => {
        const delay = track.id === 'slow-track' ? 80 : 5;
        const timer = setTimeout(() => resolve(`https://cdn.example.com/${track.id}.m4a`), delay);
        signal.addEventListener(
          'abort',
          () => {
            clearTimeout(timer);
            abortedSignals.push(track.id);
            reject(new DOMException('Aborted', 'AbortError'));
          },
          { once: true }
        );
      });
    },
  });

  const slowPromise = engine.playTrack(makeTrack({ id: 'slow-track', title: 'Slow' }));
  await slowStarted;
  await engine.playTrack(makeTrack({ id: 'fast-track', title: 'Fast' }));
  await slowPromise;

  assert.deepEqual(abortedSignals, ['slow-track']);
  assert.equal(engine.getSnapshot().currentTrack?.id, 'fast-track');
  assert.equal(engine.getSnapshot().state, 'PLAYING');
  engine.destroy();
});

test('AudioEngine caches resolved URLs within TTL and skips duplicate resolves', async () => {
  let resolveCount = 0;
  const engine = new AudioEngine({
    offlineStore: { getLocalAudioPath: async () => null },
    cacheTtlMs: 60_000,
    resolveStreamUrl: async ({ track }) => {
      resolveCount += 1;
      return `https://cdn.example.com/${track.id}.m4a`;
    },
  });

  const trk = makeTrack({ id: 'cached-1' });
  await engine.prefetchStreamUrl(trk);
  await engine.playTrack(trk);
  assert.equal(resolveCount, 1);
  assert.equal(engine.getStreamCacheSize(), 1);
  engine.destroy();
});

test('AudioEngine retries 3x with backoff, attempts fallback, and emits "Jalur audio sibuk" on total failure', async () => {
  const backoffRecorded: number[] = [];
  let primaryAttempts = 0;
  let fallbackAttempts = 0;

  const engine = new AudioEngine({
    offlineStore: { getLocalAudioPath: async () => null },
    retryBackoffMs: [500, 1200, 2500],
    sleepFn: async (ms) => {
      backoffRecorded.push(ms);
    },
    resolveStreamUrl: async () => {
      primaryAttempts += 1;
      throw new Error('Network error');
    },
    resolveFallbackUrl: async () => {
      fallbackAttempts += 1;
      throw new Error('Fallback error');
    },
  });

  await engine.playTrack(makeTrack({ id: 'fail-track' }));
  const snap = engine.getSnapshot();
  assert.equal(primaryAttempts, 4); // initial + 3 retries
  assert.equal(fallbackAttempts, 1);
  assert.deepEqual(backoffRecorded, [500, 1200, 2500]);
  assert.equal(snap.state, 'ERROR');
  assert.equal(snap.errorMessage, 'Jalur audio sibuk');
  engine.destroy();
});

// 3. MoodRadioEngine tests
test('MoodRadioEngine normalizes titles and filters blacklisted variants & invalid durations', () => {
  assert.equal(
    normalizeTitle('Lampu Merah Sudirman (Official Music Video) [HD]  '),
    'Lampu Merah Sudirman'
  );
  assert.equal(
    normalizeTitle('Kopi Saring (Lyrics) [Remastered 2024]'),
    'Kopi Saring'
  );

  assert.equal(isTrackBlacklisted('Lagu Malam (Karaoke Version)'), true);
  assert.equal(isTrackBlacklisted('Lagu Malam - Sped Up + Reverb'), true);
  assert.equal(isTrackBlacklisted('Lagu Malam (Koplo Version)', { genre: 'Indie Pop', title: 'Senja' }), true);
  assert.equal(isTrackBlacklisted('Lagu Malam (Koplo Version)', { genre: 'Dangdut Koplo', title: 'Rungkad' }), false);

  const candidates = [
    makeTrack({ id: 'short', durationSec: 65 }),
    makeTrack({ id: 'long', durationSec: 520 }),
    makeTrack({ id: 'bad', title: 'Malam Sunyi (8D Audio)', durationSec: 210 }),
    makeTrack({ id: 'good', title: 'Malam Sunyi (Official Audio)', durationSec: 210 }),
  ];

  const filtered = filterRadioCandidates(candidates, { artist: 'Aruna', title: 'Senja', genre: 'Indie Pop' });
  assert.deepEqual(
    filtered.map((t) => t.id),
    ['good']
  );
});

test('MoodRadioEngine prioritizes region/language, enforces 60/40 split, artist cooldown, and rolling buffer', () => {
  const catalog: Track[] = [
    makeTrack({ id: 's1', artist: 'Artis A', region: 'id', language: 'id', genre: 'Indie Pop' }),
    makeTrack({ id: 's2', artist: 'Artis A', region: 'id', language: 'id', genre: 'Indie Pop' }),
    makeTrack({ id: 's3', artist: 'Artis B', region: 'id', language: 'id', genre: 'Indie Pop' }),
    makeTrack({ id: 's4', artist: 'Artis C', region: 'id', language: 'id', genre: 'Indie Pop' }),
    makeTrack({ id: 's5', artist: 'Artis D', region: 'id', language: 'id', genre: 'Indie Pop' }),
    makeTrack({ id: 'e1', artist: 'Artis E', region: 'id', language: 'id', genre: 'Dream Pop' }),
    makeTrack({ id: 'e2', artist: 'Artis F', region: 'id', language: 'id', genre: 'Ambient' }),
    makeTrack({ id: 'e3', artist: 'Artis G', region: 'id', language: 'id', genre: 'Folk' }),
    makeTrack({ id: 'w1', artist: 'Western Z', region: 'global', language: 'en', genre: 'Folk' }),
  ];

  const prefetched: string[] = [];
  const store = new RadioSessionContextStore(5);
  const radio = new MoodRadioEngine(store, 3, (t) => prefetched.push(t.id));

  const queue = radio.startSession(
    { artist: 'Seed Artis', title: 'Seed', genre: 'Indie Pop', region: 'id', language: 'id' },
    catalog,
    5
  );

  assert.equal(queue.length, 5);
  // Western global track should rank below local Indonesian exploration tracks
  assert.equal(queue.some((t) => t.id === 'w1'), false);

  // No back-to-back same artist
  for (let i = 1; i < queue.length; i += 1) {
    assert.notEqual(queue[i].artist, queue[i - 1].artist);
  }

  // Rolling buffer replenish & prefetch trigger when remaining <= 3
  const bufferStatus = radio.ensureRollingBuffer(catalog, 2); // 2 remaining <= 3
  assert.equal(bufferStatus.shouldPrefetchNext, true);
  assert.ok(bufferStatus.queue.length >= 5);
  assert.ok(prefetched.length > 0);

  // Signal tracking (+/-)
  store.recordSignal({ trackId: 'e1', artist: 'Artis E', type: 'LIKE', timestamp: Date.now() });
  store.recordSignal({ trackId: 's3', artist: 'Artis B', type: 'HARD_SKIP', listenRatio: 0.05, timestamp: Date.now() });
  assert.equal(store.getArtistAffinity('Artis E'), 4);
  assert.equal(store.getArtistAffinity('Artis B'), -3);
});

// 4. LyricsEngine tests
test('LyricsEngine parses LRC, finds active line via binary search, supports offset & tap-to-seek', () => {
  const lrc = `
[ar:Aruna]
[00:05.00]Baris pertama
[00:12.50][00:30.00]Bagian reff
[00:20.00]Baris kedua
`;
  const lines = parseLrc(lrc);
  assert.equal(lines.length, 4);
  assert.equal(lines[2].timeMs, 20_000);
  assert.equal(lines[3].timeMs, 30_000);

  assert.equal(findActiveLineIndex(lines, 4_000), -1);
  assert.equal(findActiveLineIndex(lines, 13_000), 1);
  assert.equal(findActiveLineIndex(lines, 25_000), 2);

  const engine = new LyricsEngine();
  engine.loadLrc(lrc);
  engine.setOffsetMs(1_500);
  assert.equal(engine.getActiveLine(11.1)?.text, 'Bagian reff');
  assert.equal(engine.seekTimeForLine({ timeMs: 12_500, text: 'Bagian reff' }), 11);
});

// 5. PlaylistSyncService tests
test('PlaylistSyncService matches normalized tracks within <15s tolerance, deduplicates, and protects unmatched tracks', () => {
  const syncService = new PlaylistSyncService();

  const existing: PlaylistMetadata = {
    id: 'pl-1',
    name: 'Jakarta Tengah Malam',
    sourcePlaylistId: 'sp-123',
    sourcePlatform: 'spotify',
    keepSynced: true,
    tracks: [
      makeTrack({ id: 'keep-1', title: 'Lampu Merah Sudirman', artist: 'Aruna & Lantai Dua', durationSec: 220 }),
      makeTrack({ id: 'orphan-1', title: 'Lagu Langka Hilang', artist: 'Artis Indie', durationSec: 195 }),
    ],
  };

  const incoming: Track[] = [
    makeTrack({ id: 'sp-trk-1', title: 'Lampu Merah Sudirman (Official Video)', artist: 'Aruna & Lantai Dua', durationSec: 224 }),
    makeTrack({ id: 'sp-trk-2', title: 'Kopi Saring (Lyrics)', artist: 'Nadia Pramesti', durationSec: 198 }),
    makeTrack({ id: 'sp-trk-dup', title: 'Kopi Saring', artist: 'Nadia Pramesti', durationSec: 198 }),
  ];

  const catalog: Track[] = [
    makeTrack({ id: 'cat-1', title: 'Lampu Merah Sudirman', artist: 'Aruna & Lantai Dua', durationSec: 220 }),
    makeTrack({ id: 'cat-2', title: 'Kopi Saring', artist: 'Nadia Pramesti', durationSec: 202 }),
    makeTrack({ id: 'cat-2-bad', title: 'Kopi Saring (Karaoke)', artist: 'Nadia Pramesti', durationSec: 200 }),
  ];

  const result = syncService.syncPlaylist(existing, incoming, catalog);
  assert.equal(result.playlist.tracks.length, 3); // keep-1 + orphan-1 + cat-2 (duplicate skipped)
  assert.equal(result.skippedDuplicateCount >= 1, true);

  const unmatched = result.playlist.tracks.find((t) => t.id === 'orphan-1');
  assert.ok(unmatched);
  assert.equal(unmatched?.matchStatus, 'unmatched');

  const matchedNew = result.playlist.tracks.find((t) => t.id === 'cat-2');
  assert.ok(matchedNew);
  assert.equal(matchedNew?.matchStatus, 'matched');

  // Manual rematch replaces unmatched track cleanly
  const rematched = syncService.manualRematchTrack(
    result.playlist,
    'orphan-1',
    makeTrack({ id: 'manual-found', title: 'Lagu Langka (Remastered)' })
  );
  assert.equal(rematched.tracks.find((t) => t.id === 'manual-found')?.matchStatus, 'matched');
  assert.equal(rematched.tracks.some((t) => t.id === 'orphan-1'), false);
});

// 6. Supabase & DesktopBridge preview safety tests
test('Supabase clients return null safely when env vars are missing and DesktopBridge IPC works in preview', async () => {
  assert.equal(isDesktopRuntime(), false);
  assert.equal(authSupabase, null);
  assert.equal(twinSupabase, null);
  assert.deepEqual(getSupabaseClientsStatus(), {
    authConfigured: false,
    twinConfigured: false,
  });

  let receivedCmd = '';
  const unlistenCmd = onPlayerCommand((cmd) => {
    receivedCmd = cmd.type;
  });
  await emitPlayerCommand({ type: 'TOGGLE_PLAY' });
  assert.equal(receivedCmd, 'TOGGLE_PLAY');
  unlistenCmd();

  let receivedTitle = '';
  const unlistenState = onPlayerState((st) => {
    receivedTitle = st.title;
  });
  await emitPlayerState({
    state: 'PLAYING',
    isPlaying: true,
    trackId: 't1',
    title: 'Senja',
    artist: 'Aruna',
    coverUrl: '',
    currentTimeSec: 12,
    durationSec: 180,
    activeLyricText: 'Langit senja',
  });
  assert.equal(receivedTitle, 'Senja');
  unlistenState();

  await saveSecureToken('spotify_token', 'preview-safe');
  assert.equal(await getSecureToken('spotify_token'), 'preview-safe');
});
