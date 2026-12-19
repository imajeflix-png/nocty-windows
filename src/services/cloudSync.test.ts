import assert from 'node:assert/strict';
import test from 'node:test';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Track } from '../types/music';
import { AuthSyncService } from './AuthSyncService';
import {
  LibrarySyncService,
  mapTrackSourceToSql,
  toValidUuid,
} from './LibrarySyncService';
import { SocialFollowService } from './SocialFollowService';

function makeTrack(
  id: string,
  title: string,
  artist = 'Hindia',
  sourcePlatform: Track['sourcePlatform'] = 'ytmusic'
): Track {
  return {
    id,
    videoId: sourcePlatform === 'ytmusic' ? `vid-${id}` : undefined,
    title,
    artist,
    album: 'Single',
    durationSec: 210,
    coverUrl: 'https://example.com/cover.jpg',
    sourcePlatform,
  };
}

test('AuthSyncService runs safely in local preview fallback without Supabase env', async () => {
  const lib = new LibrarySyncService(null);
  const auth = new AuthSyncService(null, lib);

  const loginRes = await auth.loginWithGoogle('Raka Windows');
  assert.equal(loginRes.ok, true);
  assert.equal(auth.getState().isAuthenticated, true);
  assert.equal(auth.getState().mode, 'local');
  assert.equal(auth.getState().profile?.display_name, 'Raka Windows');
  assert.equal(Array.isArray(auth.getState().profile?.mood_tags), true);

  await auth.logout();
  assert.equal(auth.getState().isAuthenticated, false);

  const emailRes = await auth.loginWithEmail('raka@nocty.id', 'secret123');
  assert.equal(emailRes.ok, true);
  assert.equal(auth.getState().isAuthenticated, true);

  await auth.logout();
  auth.destroy();
});

test('LibrarySyncService performs optimistic favorites, playback history, and hybrid playlist CRUD cleanly', async () => {
  const lib = new LibrarySyncService(null);
  const trackA = makeTrack('t-a', 'everything u are');
  const trackB = makeTrack('t-b', 'Teh Hijau', 'Tulus');

  const liked1 = await lib.toggleLike(trackA, null, []);
  assert.equal(liked1.isLiked, true);
  assert.equal(liked1.likedTracks.length, 1);

  const liked2 = await lib.toggleLike(trackA, null, liked1.likedTracks);
  assert.equal(liked2.isLiked, false);
  assert.equal(liked2.likedTracks.length, 0);

  const history = await lib.recordPlaybackHistory(trackB, 180000, null);
  assert.equal(history.length, 1);
  assert.equal(history[0].track_id, 't-b');

  const created = await lib.createPlaylist('Lagu Malam', 'Santai malam', null, false, []);
  assert.equal(created.playlists.length, 1);
  assert.equal(created.playlist.name, 'Lagu Malam');
  assert.equal(created.playlist.description, 'Santai malam');

  const updated = await lib.updatePlaylist(
    created.playlist.id,
    { name: 'Sore & Senja', is_public: true },
    created.playlists
  );
  assert.equal(updated[0].name, 'Sore & Senja');
  assert.equal(updated[0].is_public, true);

  const withTrack = await lib.addTrackToPlaylist(created.playlist.id, trackB, updated);
  assert.equal(withTrack[0].tracks.length, 1);

  // Duplicate add should be ignored
  const withDup = await lib.addTrackToPlaylist(created.playlist.id, trackB, withTrack);
  assert.equal(withDup[0].tracks.length, 1);

  const removedTrack = await lib.removeTrackFromPlaylist(
    created.playlist.id,
    trackB.id,
    withDup
  );
  assert.equal(removedTrack[0].tracks.length, 0);

  const afterDelete = await lib.deletePlaylist(created.playlist.id, removedTrack);
  assert.equal(afterDelete.length, 0);
});

test('LibrarySyncService maps SQL schema columns accurately (artwork_url, source, NO user_id on playlist_tracks) and queues on error', async () => {
  assert.equal(
    mapTrackSourceToSql(makeTrack('yt-1', 'Evaluasi', 'Hindia', 'ytmusic')),
    'ytm'
  );
  assert.equal(
    mapTrackSourceToSql(makeTrack('sp-1', 'Cincin', 'Hindia', 'spotify')),
    'spotify'
  );
  assert.equal(
    mapTrackSourceToSql(makeTrack('itunes-999', 'Sorai', 'Nadin Amizah', 'stream')),
    'itunes'
  );

  const recordedUpserts: Array<{
    table: string;
    payload: Record<string, unknown>;
    options?: Record<string, unknown>;
  }> = [];
  const subscribedTables: string[] = [];

  const mockPlaylistId = toValidUuid('pl-cloud-1');
  const mockUserId = '11111111-1111-4111-8111-111111111111';

  const mockClient = {
    auth: {
      getUser: async () => ({ data: { user: { id: mockUserId } }, error: null }),
    },
    from: (table: string) => ({
      select: () => ({
        eq: () => ({
          order: async () => ({
            data:
              table === 'playlists'
                ? [
                    {
                      id: mockPlaylistId,
                      user_id: mockUserId,
                      name: 'Cloud Mix',
                      description: 'Synced',
                      cover_url: 'https://example.com/p.jpg',
                      is_public: true,
                      created_at: '2026-01-01T00:00:00Z',
                      updated_at: '2026-01-02T00:00:00Z',
                    },
                  ]
                : [],
            error: null,
          }),
        }),
        in: () => ({
          order: async () => ({
            data:
              table === 'playlist_tracks'
                ? [
                    {
                      id: toValidUuid('row-1'),
                      playlist_id: mockPlaylistId,
                      track_id: 'vid-cloud-1',
                      title: 'Bertaut',
                      artist: 'Nadin Amizah',
                      album: 'Selamat Ulang Tahun',
                      artwork_url: 'https://example.com/bertaut.jpg',
                      duration_ms: 316000,
                      source: 'ytm',
                      position: 0,
                      added_at: '2026-01-02T00:00:00Z',
                    },
                  ]
                : [],
            error: null,
          }),
        }),
      }),
      upsert: async (
        payload: Record<string, unknown>,
        options?: Record<string, unknown>
      ) => {
        recordedUpserts.push({ table, payload, options });
        return { error: null };
      },
      delete: () => ({
        eq: () => ({
          eq: async () => ({ error: null }),
          in: async () => ({ error: null }),
        }),
      }),
    }),
    channel: () => {
      const builder = {
        on: (
          _type: string,
          filter: { table?: string },
          _cb: () => void
        ) => {
          if (filter.table) subscribedTables.push(filter.table);
          return builder;
        },
        subscribe: () => builder,
      };
      return builder;
    },
    removeChannel: async () => 'ok',
  } as unknown as SupabaseClient;

  const lib = new LibrarySyncService(mockClient);

  const fetched = await lib.fetchPlaylists([]);
  assert.equal(fetched.length, 1);
  assert.equal(fetched[0].name, 'Cloud Mix');
  assert.equal(fetched[0].tracks[0].coverUrl, 'https://example.com/bertaut.jpg');
  assert.equal(fetched[0].tracks[0].durationSec, 316);

  const addedTrack = makeTrack('itunes-77', 'Sorai', 'Nadin Amizah', 'stream');
  await lib.addTrackToPlaylist(mockPlaylistId, addedTrack, fetched);

  const trackUpsert = recordedUpserts.find((u) => u.table === 'playlist_tracks');
  assert.ok(trackUpsert);
  assert.equal(trackUpsert.payload.artwork_url, 'https://example.com/cover.jpg');
  assert.equal('cover_url' in trackUpsert.payload, false);
  assert.equal('user_id' in trackUpsert.payload, false);
  assert.equal(trackUpsert.payload.source, 'itunes');
  assert.equal(trackUpsert.payload.duration_ms, 210000);
  assert.equal(trackUpsert.options?.onConflict, 'playlist_id,track_id');

  const unsub = lib.subscribeRealtime(mockUserId, {});
  assert.ok(subscribedTables.includes('playlists'));
  assert.ok(subscribedTables.includes('playlist_tracks'));
  unsub();

  // Verify offline/error resilience queues sync operation instead of throwing
  const failingClient = {
    auth: {
      getUser: async () => ({ data: { user: { id: mockUserId } }, error: null }),
    },
    from: () => ({
      upsert: async () => ({ error: { message: 'RLS/network offline' } }),
    }),
  } as unknown as SupabaseClient;

  const offlineLib = new LibrarySyncService(failingClient);
  const offlineRes = await offlineLib.createPlaylist('Offline List', null, null, false, []);
  assert.equal(offlineRes.playlists.length, 1);
  assert.equal(offlineLib.getPendingSyncQueue().length, 1);
  assert.equal(offlineLib.getPendingSyncQueue()[0].op, 'upsert_playlist');
});

test('SocialFollowService searches profiles and updates local follow/unfollow stats cleanly', async () => {
  const social = new SocialFollowService(null);

  const allUsers = await social.searchUsers('');
  assert.ok(allUsers.length >= 2);
  assert.ok(allUsers.some((u) => u.mood_tags.includes('Indie')));

  const filtered = await social.searchUsers('nadia');
  assert.equal(filtered.length, 1);
  const target = filtered[0];

  const followRes = await social.followUser(target.id, null);
  assert.equal(followRes.ok, true);
  assert.equal(followRes.isFollowing, true);

  const statsAfterFollow = await social.getFollowStats(target.id, null);
  assert.equal(statsAfterFollow.isFollowing, true);
  assert.equal(statsAfterFollow.followersCount, 1);

  const unfollowRes = await social.unfollowUser(target.id, null);
  assert.equal(unfollowRes.ok, true);
  assert.equal(unfollowRes.isFollowing, false);

  const statsAfterUnfollow = await social.getFollowStats(target.id, null);
  assert.equal(statsAfterUnfollow.isFollowing, false);
  assert.equal(statsAfterUnfollow.followersCount, 0);
});
