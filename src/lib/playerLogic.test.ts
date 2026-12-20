import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildRadioUnlimitedMix,
  clampSeekTime,
  formatTime,
  getActiveLyricIndex,
  getNextTrackId,
  getPreviousTrackId,
  type LyricLine,
  type TrackItem,
} from './playerLogic';
import {
  DEFAULT_GLASS_CONFIG,
  glassConfigToCssVars,
  resolveScaleFactor,
} from './glassConfig';
import { shouldShowDynamicIsland } from './dynamicIslandConfig';

test('formatTime formats seconds into m:ss cleanly', () => {
  assert.equal(formatTime(0), '0:00');
  assert.equal(formatTime(65), '1:05');
  assert.equal(formatTime(249.8), '4:09');
  assert.equal(formatTime(-5), '0:00');
});

test('clampSeekTime constrains seek positions to valid track range', () => {
  assert.equal(clampSeekTime(-10, 210), 0);
  assert.equal(clampSeekTime(45, 210), 45);
  assert.equal(clampSeekTime(300, 210), 210);
});

test('getActiveLyricIndex finds the latest passed lyric timestamp', () => {
  const lyrics: LyricLine[] = [
    { timeSec: 4, text: 'Baris satu' },
    { timeSec: 12, text: 'Baris dua' },
    { timeSec: 25, text: 'Baris tiga' },
  ];
  assert.equal(getActiveLyricIndex(lyrics, 2), -1);
  assert.equal(getActiveLyricIndex(lyrics, 4), 0);
  assert.equal(getActiveLyricIndex(lyrics, 18), 1);
  assert.equal(getActiveLyricIndex(lyrics, 30), 2);
});

test('getNextTrackId and getPreviousTrackId handle queue, repeat-one, and shuffle', () => {
  const queue = ['t1', 't2', 't3'];
  assert.equal(getNextTrackId(queue, 't1', false, 'off'), 't2');
  assert.equal(getNextTrackId(queue, 't3', false, 'all'), 't1');
  assert.equal(getNextTrackId(queue, 't2', false, 'one'), 't2');
  assert.equal(getNextTrackId(queue, 't1', true, 'off', () => 0), 't2');
  assert.equal(getPreviousTrackId(queue, 't1'), 't3');
  assert.equal(getPreviousTrackId(queue, 't2'), 't1');
});

test('buildRadioUnlimitedMix enforces 60/40 safe-to-exploration distribution', () => {
  const makeTrack = (id: string, isRadioExplore: boolean): TrackItem => ({
    id,
    title: id,
    artist: 'Artist',
    album: 'Album',
    durationSec: 180,
    coverUrl: '/cover.jpg',
    accentHex: '#6ee7b7',
    genre: 'Indie',
    releaseYear: 2025,
    bitrateLabel: 'FLAC',
    offlineReady: true,
    isRadioExplore,
    lyrics: [],
  });

  const tracks = [
    makeTrack('s1', false),
    makeTrack('s2', false),
    makeTrack('s3', false),
    makeTrack('e1', true),
    makeTrack('e2', true),
  ];

  const mix = buildRadioUnlimitedMix(tracks);
  assert.equal(mix.length, 5);
  assert.equal(mix.filter((t) => !t.isRadioExplore).length, 3);
  assert.equal(mix.filter((t) => t.isRadioExplore).length, 2);
});

test('glassConfigToCssVars maps Dark/Light theme and Kaca/Liquid material accurately', () => {
  const darkKaca = glassConfigToCssVars(DEFAULT_GLASS_CONFIG);
  assert.equal(darkKaca['--glass-bg-opacity'], '0.68');
  assert.equal(darkKaca['--glass-blur'], '36px');
  assert.equal(darkKaca['--glass-border-opacity'], '0.14');
  assert.equal(darkKaca['--glass-specular-opacity'], '0.22');

  const lightLiquid = glassConfigToCssVars({
    ...DEFAULT_GLASS_CONFIG,
    theme: 'light',
    material: 'liquid',
  });
  assert.equal(lightLiquid['--glass-border-opacity'], '0.14');
  assert.equal(lightLiquid['--glass-specular-opacity'], '0.36');
  assert.equal(resolveScaleFactor('90%'), 0.9);
  assert.equal(resolveScaleFactor('100%'), 1);
});

test('shouldShowDynamicIsland evaluates enabled toggle and all three display modes', () => {
  // Disabled always hides
  assert.equal(
    shouldShowDynamicIsland(
      { enabled: false, displayMode: 'always' },
      { isPlaying: true, isWindowMinimized: true }
    ),
    false
  );

  // Always mode shows regardless of playback/minimize state
  assert.equal(
    shouldShowDynamicIsland(
      { enabled: true, displayMode: 'always' },
      { isPlaying: false, isWindowMinimized: false }
    ),
    true
  );

  // Playing mode shows when playing or minimized, hides when paused & visible
  assert.equal(
    shouldShowDynamicIsland(
      { enabled: true, displayMode: 'playing' },
      { isPlaying: false, isWindowMinimized: false }
    ),
    false
  );
  assert.equal(
    shouldShowDynamicIsland(
      { enabled: true, displayMode: 'playing' },
      { isPlaying: true, isWindowMinimized: false }
    ),
    true
  );
  assert.equal(
    shouldShowDynamicIsland(
      { enabled: true, displayMode: 'playing' },
      { isPlaying: false, isWindowMinimized: true }
    ),
    true
  );

  // Minimized mode shows only when minimized
  assert.equal(
    shouldShowDynamicIsland(
      { enabled: true, displayMode: 'minimized' },
      { isPlaying: true, isWindowMinimized: false }
    ),
    false
  );
  assert.equal(
    shouldShowDynamicIsland(
      { enabled: true, displayMode: 'minimized' },
      { isPlaying: false, isWindowMinimized: true }
    ),
    true
  );
});
