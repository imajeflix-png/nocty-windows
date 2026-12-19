import assert from 'node:assert/strict';
import test from 'node:test';
import { AudioEngine } from '../engine/AudioEngine';
import { searchCatalog } from '../engine/SearchService';
import { StreamResolver } from '../engine/StreamResolver';
import {
  groupAlbumReleases,
  mapItunesResultToTrack,
  searchItunesTracks,
  upgradeArtworkUrl,
} from './itunesSearch';

test('upgradeArtworkUrl upgrades 100x100bb artwork URLs to sharp 1000x1000bb', () => {
  assert.equal(
    upgradeArtworkUrl('https://is1-ssl.mzstatic.com/image/thumb/Music211/cover.jpg/100x100bb.jpg'),
    'https://is1-ssl.mzstatic.com/image/thumb/Music211/cover.jpg/1000x1000bb.jpg'
  );
  assert.equal(upgradeArtworkUrl(''), '');
});

test('mapItunesResultToTrack ignores previewUrl completely and maps metadata-only Track', () => {
  const track = mapItunesResultToTrack({
    trackId: 1793295104,
    collectionId: 1793295095,
    artistName: 'Hindia',
    trackName: 'everything u are',
    collectionName: "Doves, '25 on Blank Canvas",
    artworkUrl100: 'https://is1-ssl.mzstatic.com/image/thumb/cover.jpg/100x100bb.jpg',
    trackTimeMillis: 236000,
    primaryGenreName: 'Alternative',
    releaseDate: '2025-02-24T08:00:00Z',
    country: 'IDN',
  });

  assert.ok(track);
  assert.equal(track.id, 'itunes-1793295104');
  assert.equal(track.title, 'everything u are');
  assert.equal(track.artist, 'Hindia');
  assert.equal(track.album, "Doves, '25 on Blank Canvas");
  assert.equal(track.durationSec, 236);
  assert.equal(track.previewUrl, undefined);
  assert.equal(track.coverUrl, 'https://is1-ssl.mzstatic.com/image/thumb/cover.jpg/1000x1000bb.jpg');
  assert.equal(track.releaseYear, 2025);
});

test('searchItunesTracks requests iTunes Search API with country=ID and deduplicates tracks without previewUrl', async () => {
  let requestedUrl = '';
  const mockFetch: typeof fetch = async (input) => {
    requestedUrl = String(input);
    return new Response(
      JSON.stringify({
        resultCount: 2,
        results: [
          {
            trackId: 101,
            collectionId: 500,
            artistName: 'Tulus',
            trackName: 'Hati-Hati di Jalan',
            collectionName: 'Manusia',
            previewUrl: 'https://audio-ssl.itunes.apple.com/tulus.m4a',
            artworkUrl100: 'https://is1-ssl.mzstatic.com/tulus/100x100bb.jpg',
            trackTimeMillis: 242000,
          },
          {
            trackId: 101,
            collectionId: 500,
            artistName: 'Tulus',
            trackName: 'Hati-Hati di Jalan',
            collectionName: 'Manusia',
            previewUrl: 'https://audio-ssl.itunes.apple.com/tulus.m4a',
            artworkUrl100: 'https://is1-ssl.mzstatic.com/tulus/100x100bb.jpg',
            trackTimeMillis: 242000,
          },
        ],
      }),
      { status: 200 }
    );
  };

  const results = await searchItunesTracks('Tulus', { fetchFn: mockFetch });
  assert.match(requestedUrl, /term=Tulus/);
  assert.match(requestedUrl, /media=music/);
  assert.match(requestedUrl, /entity=song/);
  assert.match(requestedUrl, /limit=20/);
  assert.match(requestedUrl, /country=ID/);
  assert.equal(results.length, 1);
  assert.equal(results[0].previewUrl, undefined);
  assert.equal(results[0].coverUrl, 'https://is1-ssl.mzstatic.com/tulus/1000x1000bb.jpg');

  const releases = groupAlbumReleases(results);
  assert.equal(releases.length, 1);
  assert.equal(releases[0].title, 'Manusia');
});

test('SearchService delegates desktop catalog searches to Rust search_catalog with videoId preserved', async () => {
  let invokedCmd = '';
  let invokedArgs: Record<string, unknown> | undefined;

  const tracks = await searchCatalog('Hindia', {
    isDesktop: true,
    invokeFn: async (cmd, args) => {
      invokedCmd = cmd;
      invokedArgs = args;
      return [
        {
          id: 'ytm-abc12345678',
          title: 'Evaluasi',
          artist: 'Hindia',
          album: 'Menari Dengan Bayangan',
          durationSec: 194,
          coverUrl: 'https://is1-ssl.mzstatic.com/image/thumb/cover/1000x1000bb.jpg',
          videoId: 'abc12345678',
          sourcePlatform: 'ytmusic',
        },
      ] as never;
    },
  });

  assert.equal(invokedCmd, 'search_catalog');
  assert.deepEqual(invokedArgs, { query: 'Hindia' });
  assert.equal(tracks.length, 1);
  assert.equal(tracks[0].videoId, 'abc12345678');
  assert.equal(tracks[0].previewUrl, undefined);
});

test('StreamResolver invokes Tauri resolve_full_stream and never falls back to 30s preview', async () => {
  const resolver = new StreamResolver({
    offlineStore: { getLocalAudioPath: async () => null },
    isDesktop: true,
    invokeFn: async (cmd, args) => {
      assert.equal(cmd, 'resolve_full_stream');
      assert.equal(args?.videoId, 'abc12345678');
      return {
        proxyUrl: 'http://127.0.0.1:49152/stream?token=nocty-1',
        candidates: [
          {
            proxyUrl: 'http://127.0.0.1:49152/stream?token=nocty-1',
            sourceProfile: 'ANDROID_MUSIC',
            mimeType: 'audio/mp4',
            durationSec: 214,
          },
          {
            proxyUrl: 'http://127.0.0.1:49152/stream?token=nocty-2',
            sourceProfile: 'IOS_MUSIC',
            mimeType: 'audio/mp4',
            durationSec: 214,
          },
        ],
        isOfflineFile: false,
        sourceProfile: 'ANDROID_MUSIC',
        mimeType: 'audio/mp4',
        durationSec: 214,
      } as never;
    },
  });

  const resolved = await resolver.resolveBestStream(
    {
      id: 'ytm-abc12345678',
      title: 'Evaluasi',
      artist: 'Hindia',
      durationSec: 214,
      coverUrl: '',
      videoId: 'abc12345678',
    },
    new AbortController().signal
  );

  assert.equal(resolved.url, 'http://127.0.0.1:49152/stream?token=nocty-1');
  assert.equal(resolved.candidates?.length, 2);
  assert.equal(resolved.isPreviewOnly, false);
  assert.equal(resolved.source, 'resolver');

  // When full-song resolution fails in browser preview (!isDesktopRuntime), throw neutral "Perlu Desktop App"
  const failingResolver = new StreamResolver({
    offlineStore: { getLocalAudioPath: async () => null },
    isDesktop: false,
    resolverBaseUrl: '',
  });
  await assert.rejects(
    () =>
      failingResolver.resolveBestStream(
        {
          id: 'itunes-999',
          title: 'Evaluasi',
          artist: 'Hindia',
          durationSec: 194,
          coverUrl: '',
        },
        new AbortController().signal
      ),
    /Perlu Desktop App/
  );

  // When desktop resolver itself fails, surface "Jalur audio sibuk"
  const busyDesktopResolver = new StreamResolver({
    offlineStore: { getLocalAudioPath: async () => null },
    isDesktop: true,
    invokeFn: async () => null,
  });
  await assert.rejects(
    () =>
      busyDesktopResolver.resolveBestStream(
        {
          id: 'ytm-999',
          title: 'Evaluasi',
          artist: 'Hindia',
          durationSec: 194,
          coverUrl: '',
          videoId: 'abc12345678',
        },
        new AbortController().signal
      ),
    /Jalur audio sibuk/
  );
});

test('AudioEngine stops playback with neutral "Perlu Desktop App" in browser preview without resolver', async () => {
  let loadedSrc = '';
  const engine = new AudioEngine({
    offlineStore: { getLocalAudioPath: async () => null },
    streamResolver: new StreamResolver({
      offlineStore: { getLocalAudioPath: async () => null },
      isDesktop: false,
      resolverBaseUrl: '',
    }),
    createAudioElement: () => {
      let src = '';
      let currentTime = 0;
      let volume = 0.78;
      let muted = false;
      const listeners = new Map<string, Set<EventListenerOrEventListenerObject>>();
      return {
        get src() { return src; },
        set src(v: string) { src = v; loadedSrc = v; },
        get currentTime() { return currentTime; },
        set currentTime(v: number) { currentTime = v; },
        duration: 0,
        get volume() { return volume; },
        set volume(v: number) { volume = v; },
        get muted() { return muted; },
        set muted(v: boolean) { muted = v; },
        preload: 'auto',
        buffered: { length: 0, end: () => 0 },
        async play() { throw new Error('Should not play'); },
        pause() {},
        load() {},
        addEventListener(t, l) {
          if (!listeners.has(t)) listeners.set(t, new Set());
          listeners.get(t)?.add(l);
        },
        removeEventListener(t, l) { listeners.get(t)?.delete(l); },
      };
    },
  });

  await engine.playTrack({
    id: 'itunes-999',
    title: 'Evaluasi',
    artist: 'Hindia',
    durationSec: 194,
    coverUrl: 'https://is1-ssl.mzstatic.com/1000x1000bb.jpg',
  });

  assert.equal(loadedSrc, '');
  assert.equal(engine.getSnapshot().state, 'ERROR');
  assert.equal(engine.getSnapshot().errorMessage, 'Perlu Desktop App');
  assert.equal(engine.getSnapshot().isPreviewOnly, false);
  engine.destroy();
});

test('AudioEngine Stall Watchdog rotates from stalled candidate #0 to candidate #1 automatically', async () => {
  const attemptedUrls: string[] = [];
  const listeners = new Map<string, Set<EventListenerOrEventListenerObject>>();
  const emit = (t: string) => {
    for (const h of listeners.get(t) ?? []) {
      if (typeof h === 'function') h(new Event(t));
      else h.handleEvent(new Event(t));
    }
  };

  const resolver = new StreamResolver({
    offlineStore: { getLocalAudioPath: async () => null },
    isDesktop: true,
    invokeFn: async () =>
      ({
        proxyUrl: 'http://127.0.0.1:49152/stream?token=stall-0',
        candidates: [
          {
            proxyUrl: 'http://127.0.0.1:49152/stream?token=stall-0',
            sourceProfile: 'ANDROID_MUSIC',
            mimeType: 'audio/mp4',
            durationSec: 210,
          },
          {
            proxyUrl: 'http://127.0.0.1:49152/stream?token=ok-1',
            sourceProfile: 'IOS_MUSIC',
            mimeType: 'audio/mp4',
            durationSec: 210,
          },
        ],
        isOfflineFile: false,
        sourceProfile: 'ANDROID_MUSIC',
        mimeType: 'audio/mp4',
        durationSec: 210,
      }) as never,
  });

  let src = '';
  const engine = new AudioEngine({
    offlineStore: { getLocalAudioPath: async () => null },
    streamResolver: resolver,
    stallTimeoutMs: 30,
    retryBackoffMs: [],
    createAudioElement: () => ({
      get src() { return src; },
      set src(v: string) {
        src = v;
        attemptedUrls.push(v);
      },
      currentTime: 0,
      duration: 210,
      volume: 0.78,
      muted: false,
      preload: 'auto',
      buffered: { length: 0, end: () => 0 },
      async play() {
        if (src.includes('stall-0')) {
          emit('waiting');
          return;
        }
        emit('playing');
      },
      pause() {},
      load() {},
      addEventListener(t, l) {
        if (!listeners.has(t)) listeners.set(t, new Set());
        listeners.get(t)?.add(l);
      },
      removeEventListener(t, l) { listeners.get(t)?.delete(l); },
    }),
  });

  await engine.playTrack({
    id: 'ytm-xyz',
    title: 'Cincin',
    artist: 'Hindia',
    durationSec: 210,
    coverUrl: '',
    videoId: 'xyz12345678',
  });

  // Trigger stall watchdog & wait > 30ms
  emit('stalled');
  await new Promise((r) => setTimeout(r, 80));

  assert.deepEqual(attemptedUrls, [
    'http://127.0.0.1:49152/stream?token=stall-0',
    'http://127.0.0.1:49152/stream?token=ok-1',
  ]);
  assert.equal(engine.getSnapshot().state, 'PLAYING');
  assert.equal(engine.getSnapshot().errorMessage, null);
  engine.destroy();
});
