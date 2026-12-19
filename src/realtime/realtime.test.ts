import assert from 'node:assert/strict';
import test from 'node:test';
import { deterministicAccentFromSeed, extractCoverAccentColor } from '../lib/accentColor';
import {
  DEFAULT_GLASS_CONFIG,
  glassConfigToCssVars,
} from '../lib/glassConfig';
import { buildCanonicalThreadId, DirectMessageService } from './DirectMessageService';
import { buildTwinMemberId, TwinRoomService } from './TwinRoomService';

test('deterministicAccentFromSeed and extractCoverAccentColor resolve safe fallback hex', async () => {
  const seedA = deterministicAccentFromSeed('Hindia-Evaluasi');
  const seedB = deterministicAccentFromSeed('Hindia-Evaluasi');
  assert.equal(seedA, seedB);
  assert.ok(seedA.startsWith('#'));

  const resolved = await extractCoverAccentColor('', 'Hindia-Evaluasi');
  assert.equal(resolved, seedA);
});

test('glassConfigToCssVars outputs adaptive alpha vars for Dark/Light and Kaca/Liquid', () => {
  const darkKaca = glassConfigToCssVars(DEFAULT_GLASS_CONFIG);
  assert.ok(Number(darkKaca['--glass-panel-alpha']) < 0.2);
  assert.ok(Number(darkKaca['--glass-main-alpha']) > 0.7);

  const lightLiquid = glassConfigToCssVars({
    ...DEFAULT_GLASS_CONFIG,
    theme: 'light',
    material: 'liquid',
  });
  assert.ok(Number(lightLiquid['--glass-panel-alpha']) >= 0.45);
  assert.equal(lightLiquid['--glass-specular-opacity'], '0.36');
});

test('TwinRoomService creates, joins, sends chat, syncs playback, and leaves cleanly in preview mode', async () => {
  const service = new TwinRoomService(null);
  let latestCode = '';
  let latestChatCount = 0;
  const unsub = service.subscribe((snap) => {
    latestCode = snap.room?.code ?? '';
    latestChatCount = snap.chatFeed.length;
  });

  const created = await service.createRoom({
    hostId: 'user-host-1',
    hostName: 'Host Uji',
    roomName: 'Malam Santai',
    initialTrack: null,
  });
  assert.equal(created.code.length, 6);
  assert.equal(created.room_name, 'Malam Santai');
  assert.equal(created.track_preview_url, null);
  assert.equal(latestCode, created.code);
  assert.equal(buildTwinMemberId(created.code, 'user-host-1'), `${created.code}_user-host-1`);

  await service.syncPlayback({ isPlaying: true, positionSec: 42 });
  await service.sendRoomChat('user-host-1', 'Host Uji', 'Halo semua');
  assert.equal(latestChatCount, 1);

  const joined = await service.joinRoom(created.code, 'user-guest-2', 'Teman Uji');
  assert.equal(joined?.code, created.code);

  await service.leaveRoom('user-guest-2');
  assert.equal(latestCode, '');
  unsub();
  service.destroy();
});

test('DirectMessageService builds canonical thread_id and sends dm_messages cleanly in preview mode', async () => {
  assert.equal(buildCanonicalThreadId('usr-b', 'usr-a'), 'usr-a__usr-b');
  assert.equal(buildCanonicalThreadId('usr-a', 'usr-b'), 'usr-a__usr-b');

  const dm = new DirectMessageService(null);
  let count = 0;
  const unsub = dm.subscribe((msgs) => {
    count = msgs.length;
  });

  const threadId = await dm.connectThread('usr-a', 'usr-b');
  assert.equal(threadId, 'usr-a__usr-b');

  const sent = await dm.sendMessage({
    senderId: 'usr-a',
    recipientId: 'usr-b',
    senderName: 'Raka',
    text: 'Lagu ini enak banget',
  });
  assert.ok(sent);
  assert.equal(sent?.thread_id, 'usr-a__usr-b');
  assert.equal(sent?.text, 'Lagu ini enak banget');
  assert.equal(count, 1);

  const empty = await dm.sendMessage({
    senderId: 'usr-a',
    recipientId: 'usr-b',
    senderName: 'Raka',
    text: '   ',
  });
  assert.equal(empty, null);
  assert.equal(count, 1);

  unsub();
  dm.destroy();
});
