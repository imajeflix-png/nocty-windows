import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildLyricsCacheKey,
  fetchLyricsForTrack,
  parseLrclibRecord,
  parsePlainLyrics,
} from './LyricsService';
import { buildYoutubeMvEmbedUrl } from './mvService';

test('buildLyricsCacheKey normalizes title and artist consistently', () => {
  assert.equal(
    buildLyricsCacheKey('Everything U Are (Official Audio)', 'Hindia'),
    buildLyricsCacheKey('everything u are', 'HINDIA')
  );
});

test('parseLrclibRecord prefers syncedLyrics LRC timestamps and falls back to plainLyrics', () => {
  const synced = parseLrclibRecord({
    syncedLyrics: '[00:02.50]Halo malam\n[00:08.00]Kita pulang',
    plainLyrics: 'Halo malam\nKita pulang',
  });
  assert.ok(synced);
  assert.equal(synced.isSynced, true);
  assert.equal(synced.source, 'lrclib-synced');
  assert.equal(synced.lines.length, 2);
  assert.equal(synced.lines[0].timeSec, 2.5);
  assert.equal(synced.lines[1].text, 'Kita pulang');

  const plain = parseLrclibRecord({
    syncedLyrics: null,
    plainLyrics: 'Baris satu\n\nBaris dua',
  });
  assert.ok(plain);
  assert.equal(plain.isSynced, false);
  assert.equal(plain.source, 'lrclib-plain');
  assert.deepEqual(
    plain.lines.map((l) => l.text),
    ['Baris satu', 'Baris dua']
  );

  assert.equal(parsePlainLyrics('   \n  ').length, 0);
});

test('fetchLyricsForTrack tries /api/get first and falls back to /api/search when missing', async () => {
  const calls: string[] = [];
  const mockFetch = async (input: string | URL | Request) => {
    const url = String(input);
    calls.push(url);
    if (url.includes('/api/get?')) {
      return new Response('Not found', { status: 404 });
    }
    return new Response(
      JSON.stringify([
        {
          trackName: 'Everything U Are',
          artistName: 'Hindia',
          duration: 210,
          syncedLyrics: '[00:01.00]First line\n[00:05.00]Second line',
        },
      ]),
      { status: 200, headers: { 'content-type': 'application/json' } }
    );
  };

  const result = await fetchLyricsForTrack(
    { title: 'Everything U Are', artist: 'Hindia', durationSec: 210 },
    { fetchFn: mockFetch as typeof fetch, skipCache: true }
  );

  assert.equal(calls.length, 2);
  assert.ok(calls[0].includes('/api/get?'));
  assert.ok(calls[1].includes('/api/search?q='));
  assert.equal(result.isSynced, true);
  assert.equal(result.lines.length, 2);
  assert.equal(result.lines[0].text, 'First line');
});

test('buildYoutubeMvEmbedUrl enforces mute=1, enablejsapi=1, controls=0, rel=0, and integer start time', () => {
  const url = buildYoutubeMvEmbedUrl('dQw4w9WgXcQ', 42.9);
  assert.ok(url.startsWith('https://www.youtube.com/embed/dQw4w9WgXcQ?'));
  assert.ok(url.includes('mute=1'));
  assert.ok(url.includes('autoplay=1'));
  assert.ok(url.includes('enablejsapi=1'));
  assert.ok(url.includes('controls=0'));
  assert.ok(url.includes('rel=0'));
  assert.ok(url.includes('start=42'));
});
