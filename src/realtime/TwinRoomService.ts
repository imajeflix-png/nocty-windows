import type { RealtimeChannel, SupabaseClient } from '@supabase/supabase-js';
import { twinSupabase } from '../lib/supabaseClients';
import type { Track } from '../types/music';

export interface TwinRoom {
  code: string;
  room_name: string;
  host_id: string;
  host_name: string;
  host_avatar_url: string;
  host_critter_id: string;
  is_public: boolean;
  vibe_tag: string;
  genre_tag: string;
  bio: string;
  track_id: string | null;
  track_title: string | null;
  track_artist: string | null;
  track_album: string | null;
  track_cover_url: string | null;
  track_stream_url: string | null;
  track_preview_url: null;
  track_duration_ms: number;
  is_playing: boolean;
  position_sec: number;
  max_participants: number;
  updated_at_ms: number;
}

export interface TwinMember {
  id: string;
  room_code: string;
  user_id: string;
  display_name: string;
  avatar_url: string;
  critter_id: string;
  is_host: boolean;
  in_voice: boolean;
  is_muted: boolean;
  is_speaking: boolean;
  presence_status: string;
  joined_at_ms: number;
}

export type TwinBroadcastEventKind = 'chat' | 'pulse' | 'playback' | 'room_ended';

export interface TwinBroadcastPayload {
  kind: TwinBroadcastEventKind;
  sender_id?: string;
  sender_name?: string;
  text?: string;
  is_playing?: boolean;
  position_sec?: number;
  track_id?: string | null;
  sent_at_ms: number;
}

export interface TwinRoomChatItem {
  id: string;
  senderId: string;
  senderName: string;
  text: string;
  sentAtMs: number;
}

export interface TwinRoomSnapshot {
  room: TwinRoom | null;
  members: TwinMember[];
  lobbyRooms: TwinRoom[];
  chatFeed: TwinRoomChatItem[];
  isRealtimeConnected: boolean;
  mode: 'supabase' | 'preview';
}

type RoomListener = (snapshot: TwinRoomSnapshot) => void;

const PREVIEW_ROOM_STORAGE_KEY = 'nocty_twin_room_preview_v2';
const PREVIEW_CHANNEL_NAME = 'nocty:twin-room-v2';

export function buildTwinMemberId(roomCode: string, userId: string): string {
  return `${roomCode}_${userId}`;
}

function normalizeRoomCode(code: string): string {
  return code
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, 8);
}

function generateRoomCode(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let out = '';
  for (let i = 0; i < 6; i += 1) {
    out += chars[Math.floor(Math.random() * chars.length)];
  }
  return out;
}

function mapRoomRow(row: Record<string, unknown>): TwinRoom {
  return {
    code: String(row.code ?? ''),
    room_name: String(row.room_name ?? 'Ruang NOCTY'),
    host_id: String(row.host_id ?? ''),
    host_name: String(row.host_name ?? 'Host NOCTY'),
    host_avatar_url: String(row.host_avatar_url ?? ''),
    host_critter_id: String(row.host_critter_id ?? 'cat'),
    is_public: row.is_public !== false,
    vibe_tag: String(row.vibe_tag ?? 'Chill'),
    genre_tag: String(row.genre_tag ?? 'Indie'),
    bio: String(row.bio ?? ''),
    track_id: row.track_id ? String(row.track_id) : null,
    track_title: row.track_title ? String(row.track_title) : null,
    track_artist: row.track_artist ? String(row.track_artist) : null,
    track_album: row.track_album ? String(row.track_album) : null,
    track_cover_url: row.track_cover_url ? String(row.track_cover_url) : null,
    track_stream_url: row.track_stream_url ? String(row.track_stream_url) : null,
    track_preview_url: null,
    track_duration_ms: Number(row.track_duration_ms ?? 0),
    is_playing: Boolean(row.is_playing),
    position_sec: Number(row.position_sec ?? 0),
    max_participants: Number(row.max_participants ?? 8),
    updated_at_ms: Number(row.updated_at_ms ?? Date.now()),
  };
}

function mapMemberRow(row: Record<string, unknown>): TwinMember {
  const roomCode = String(row.room_code ?? '');
  const userId = String(row.user_id ?? '');
  return {
    id: String(row.id ?? buildTwinMemberId(roomCode, userId)),
    room_code: roomCode,
    user_id: userId,
    display_name: String(row.display_name ?? 'Pendengar'),
    avatar_url: String(row.avatar_url ?? ''),
    critter_id: String(row.critter_id ?? 'cat'),
    is_host: Boolean(row.is_host),
    in_voice: Boolean(row.in_voice),
    is_muted: Boolean(row.is_muted),
    is_speaking: Boolean(row.is_speaking),
    presence_status: String(row.presence_status ?? 'online'),
    joined_at_ms: Number(row.joined_at_ms ?? Date.now()),
  };
}

export class TwinRoomService {
  private readonly client: SupabaseClient | null;
  private room: TwinRoom | null = null;
  private members: TwinMember[] = [];
  private lobbyRooms: TwinRoom[] = [];
  private chatFeed: TwinRoomChatItem[] = [];
  private listeners = new Set<RoomListener>();
  private lobbyChannel: RealtimeChannel | null = null;
  private roomChannel: RealtimeChannel | null = null;
  private broadcast: BroadcastChannel | null = null;
  private isConnected = false;

  constructor(client: SupabaseClient | null = twinSupabase) {
    this.client = client;
    if (typeof BroadcastChannel !== 'undefined') {
      try {
        this.broadcast = new BroadcastChannel(PREVIEW_CHANNEL_NAME);
        (this.broadcast as unknown as { unref?: () => void }).unref?.();
        this.broadcast.onmessage = (event) => {
          const payload = event.data as
            | {
                type: 'room-sync';
                room: TwinRoom | null;
                members: TwinMember[];
                chatItem?: TwinRoomChatItem;
              }
            | undefined;
          if (!payload || payload.type !== 'room-sync') return;
          if (this.room && payload.room && payload.room.code === this.room.code) {
            this.room = payload.room;
            this.members = payload.members;
            if (
              payload.chatItem &&
              !this.chatFeed.some((c) => c.id === payload.chatItem?.id)
            ) {
              this.chatFeed = [...this.chatFeed, payload.chatItem];
            }
            this.emit();
          }
        };
      } catch {
        this.broadcast = null;
      }
    }
  }

  private getSnapshot(): TwinRoomSnapshot {
    return {
      room: this.room ? { ...this.room } : null,
      members: this.members.map((m) => ({ ...m })),
      lobbyRooms: this.lobbyRooms.map((r) => ({ ...r })),
      chatFeed: this.chatFeed.map((c) => ({ ...c })),
      isRealtimeConnected: this.isConnected,
      mode: this.client ? 'supabase' : 'preview',
    };
  }

  private emit(): void {
    const snap = this.getSnapshot();
    this.listeners.forEach((listener) => listener(snap));
  }

  private persistPreviewState(chatItem?: TwinRoomChatItem): void {
    if (typeof window !== 'undefined' && window.localStorage && this.room) {
      try {
        window.localStorage.setItem(
          PREVIEW_ROOM_STORAGE_KEY,
          JSON.stringify({ room: this.room, members: this.members })
        );
      } catch {
        // Ignore quota errors
      }
    }
    this.broadcast?.postMessage({
      type: 'room-sync',
      room: this.room,
      members: this.members,
      chatItem,
    });
  }

  subscribe(listener: RoomListener): () => void {
    this.listeners.add(listener);
    listener(this.getSnapshot());
    return () => {
      this.listeners.delete(listener);
    };
  }

  async subscribeLobbyRealtime(): Promise<void> {
    if (!this.client) return;

    await this.refreshLobbyRooms();
    if (this.lobbyChannel) return;

    this.lobbyChannel = this.client
      .channel('nocty_twin_lobby_realtime')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'twin_rooms' },
        () => {
          void this.refreshLobbyRooms();
        }
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'twin_members' },
        () => {
          void this.refreshLobbyRooms();
        }
      )
      .subscribe();
  }

  async refreshLobbyRooms(): Promise<TwinRoom[]> {
    if (!this.client) {
      return this.lobbyRooms;
    }
    try {
      const { data, error } = await this.client
        .from('twin_rooms')
        .select('*')
        .eq('is_public', true)
        .order('updated_at_ms', { ascending: false })
        .limit(25);
      if (!error && Array.isArray(data)) {
        this.lobbyRooms = data.map((row) => mapRoomRow(row as Record<string, unknown>));
        this.emit();
      }
    } catch {
      // Safe fallback
    }
    return this.lobbyRooms;
  }

  async createRoom(
    options: {
      hostId: string;
      hostName: string;
      roomName?: string;
      hostAvatarUrl?: string;
      isPublic?: boolean;
      vibeTag?: string;
      genreTag?: string;
      initialTrack?: Track | null;
    }
  ): Promise<TwinRoom> {
    const code = generateRoomCode();
    const nowMs = Date.now();
    const cleanHostId = options.hostId || 'local-user-windows';
    const cleanHostName = options.hostName.trim() || 'Host NOCTY';
    const track = options.initialTrack ?? null;

    const createdRoom: TwinRoom = {
      code,
      room_name: options.roomName?.trim() || `${cleanHostName}'s Room`,
      host_id: cleanHostId,
      host_name: cleanHostName,
      host_avatar_url: options.hostAvatarUrl ?? '',
      host_critter_id: 'cat',
      is_public: options.isPublic ?? true,
      vibe_tag: options.vibeTag ?? 'Chill',
      genre_tag: options.genreTag ?? 'Indie',
      bio: '',
      track_id: track?.id ?? null,
      track_title: track?.title ?? null,
      track_artist: track?.artist ?? null,
      track_album: track?.album ?? null,
      track_cover_url: track?.coverUrl ?? null,
      track_stream_url: null,
      track_preview_url: null,
      track_duration_ms: track ? Math.round(track.durationSec * 1000) : 0,
      is_playing: false,
      position_sec: 0,
      max_participants: 8,
      updated_at_ms: nowMs,
    };

    const hostMember: TwinMember = {
      id: buildTwinMemberId(code, cleanHostId),
      room_code: code,
      user_id: cleanHostId,
      display_name: cleanHostName,
      avatar_url: options.hostAvatarUrl ?? '',
      critter_id: 'cat',
      is_host: true,
      in_voice: false,
      is_muted: true,
      is_speaking: false,
      presence_status: 'online',
      joined_at_ms: nowMs,
    };

    if (this.client) {
      try {
        await this.client.from('twin_rooms').upsert(createdRoom, { onConflict: 'code' });
        await this.client.from('twin_members').upsert(hostMember, { onConflict: 'id' });
      } catch {
        // Fallback to local state if network fails
      }
    }

    this.room = createdRoom;
    this.members = [hostMember];
    this.chatFeed = [];
    this.persistPreviewState();
    this.subscribeRoomChannel(code);
    this.emit();
    return createdRoom;
  }

  async joinRoom(
    code: string,
    userId: string,
    displayName: string,
    avatarUrl = ''
  ): Promise<TwinRoom | null> {
    const cleanCode = normalizeRoomCode(code);
    if (!cleanCode) return null;

    const cleanUserId = userId || 'local-user-windows';
    const cleanMemberName = displayName.trim() || 'Pendengar';
    const nowMs = Date.now();

    const memberRow: TwinMember = {
      id: buildTwinMemberId(cleanCode, cleanUserId),
      room_code: cleanCode,
      user_id: cleanUserId,
      display_name: cleanMemberName,
      avatar_url: avatarUrl,
      critter_id: 'cat',
      is_host: false,
      in_voice: false,
      is_muted: true,
      is_speaking: false,
      presence_status: 'online',
      joined_at_ms: nowMs,
    };

    if (this.client) {
      try {
        const { data, error } = await this.client
          .from('twin_rooms')
          .select('*')
          .eq('code', cleanCode)
          .maybeSingle();

        if (!error && data) {
          const room = mapRoomRow(data as Record<string, unknown>);
          await this.client.from('twin_members').upsert(memberRow, { onConflict: 'id' });
          const { data: existingMembers } = await this.client
            .from('twin_members')
            .select('*')
            .eq('room_code', cleanCode);

          this.room = room;
          this.members = Array.isArray(existingMembers)
            ? existingMembers.map((m) => mapMemberRow(m as Record<string, unknown>))
            : [memberRow];
          this.chatFeed = [];
          this.subscribeRoomChannel(cleanCode);
          this.emit();
          return room;
        }
      } catch {
        // Fallback below
      }
    }

    let matchedRoom: TwinRoom | null = null;
    let existingMembers: TwinMember[] = [];
    if (typeof window !== 'undefined' && window.localStorage) {
      try {
        const raw = window.localStorage.getItem(PREVIEW_ROOM_STORAGE_KEY);
        if (raw) {
          const parsed = JSON.parse(raw) as { room?: TwinRoom; members?: TwinMember[] };
          if (parsed.room && parsed.room.code === cleanCode) {
            matchedRoom = parsed.room;
            existingMembers = Array.isArray(parsed.members) ? parsed.members : [];
          }
        }
      } catch {
        // Ignore parse failure
      }
    }

    if (!matchedRoom) {
      matchedRoom = {
        code: cleanCode,
        room_name: `Ruang ${cleanCode}`,
        host_id: 'host-remote',
        host_name: 'Host Ruang',
        host_avatar_url: '',
        host_critter_id: 'cat',
        is_public: true,
        vibe_tag: 'Chill',
        genre_tag: 'Indie',
        bio: '',
        track_id: null,
        track_title: null,
        track_artist: null,
        track_album: null,
        track_cover_url: null,
        track_stream_url: null,
        track_preview_url: null,
        track_duration_ms: 0,
        is_playing: false,
        position_sec: 0,
        max_participants: 8,
        updated_at_ms: nowMs,
      };
    }

    const deduped = existingMembers.filter((m) => m.id !== memberRow.id);
    this.room = matchedRoom;
    this.members = [...deduped, memberRow];
    this.chatFeed = [];
    this.isConnected = true;
    this.persistPreviewState();
    this.emit();
    return matchedRoom;
  }

  async syncPlayback(patch: {
    activeTrack?: Track | null;
    isPlaying?: boolean;
    positionSec?: number;
  }): Promise<void> {
    if (!this.room) return;

    const nowMs = Date.now();
    const track = patch.activeTrack;
    const updated: TwinRoom = {
      ...this.room,
      track_id: track !== undefined ? (track?.id ?? null) : this.room.track_id,
      track_title: track !== undefined ? (track?.title ?? null) : this.room.track_title,
      track_artist: track !== undefined ? (track?.artist ?? null) : this.room.track_artist,
      track_album: track !== undefined ? (track?.album ?? null) : this.room.track_album,
      track_cover_url:
        track !== undefined ? (track?.coverUrl ?? null) : this.room.track_cover_url,
      track_preview_url: null,
      track_duration_ms:
        track !== undefined
          ? Math.round((track?.durationSec ?? 0) * 1000)
          : this.room.track_duration_ms,
      is_playing: patch.isPlaying !== undefined ? patch.isPlaying : this.room.is_playing,
      position_sec: patch.positionSec !== undefined ? patch.positionSec : this.room.position_sec,
      updated_at_ms: nowMs,
    };

    this.room = updated;
    this.persistPreviewState();
    this.emit();

    if (this.client) {
      try {
        await this.client
          .from('twin_rooms')
          .update({
            track_id: updated.track_id,
            track_title: updated.track_title,
            track_artist: updated.track_artist,
            track_album: updated.track_album,
            track_cover_url: updated.track_cover_url,
            track_preview_url: null,
            track_duration_ms: updated.track_duration_ms,
            is_playing: updated.is_playing,
            position_sec: updated.position_sec,
            updated_at_ms: updated.updated_at_ms,
          })
          .eq('code', updated.code);

        await this.sendBroadcastEvent({
          kind: 'playback',
          is_playing: updated.is_playing,
          position_sec: updated.position_sec,
          track_id: updated.track_id,
          sent_at_ms: nowMs,
        });
      } catch {
        // Non-fatal network error
      }
    }
  }

  async sendRoomChat(senderId: string, senderName: string, text: string): Promise<void> {
    if (!this.room) return;
    const cleanText = text.trim();
    if (!cleanText) return;

    const nowMs = Date.now();
    const item: TwinRoomChatItem = {
      id: `room-chat-${nowMs}-${Math.random().toString(36).slice(2, 6)}`,
      senderId: senderId || 'local-user-windows',
      senderName: senderName.trim() || 'Pendengar',
      text: cleanText,
      sentAtMs: nowMs,
    };

    this.chatFeed = [...this.chatFeed, item];
    this.persistPreviewState(item);
    this.emit();

    await this.sendBroadcastEvent({
      kind: 'chat',
      sender_id: item.senderId,
      sender_name: item.senderName,
      text: item.text,
      sent_at_ms: nowMs,
    });
  }

  async updatePresence(userId: string, presenceStatus: string): Promise<void> {
    if (!this.room || !userId) return;
    const memberId = buildTwinMemberId(this.room.code, userId);

    this.members = this.members.map((m) =>
      m.id === memberId ? { ...m, presence_status: presenceStatus } : m
    );
    this.persistPreviewState();
    this.emit();

    if (this.client) {
      try {
        await this.client
          .from('twin_members')
          .update({ presence_status: presenceStatus })
          .eq('id', memberId);
      } catch {
        // Ignore network errors
      }
    }
  }

  private async sendBroadcastEvent(payload: TwinBroadcastPayload): Promise<void> {
    if (!this.roomChannel) return;
    try {
      await this.roomChannel.send({
        type: 'broadcast',
        event: 'twin_event',
        payload,
      });
    } catch {
      // Safe fallback
    }
  }

  private subscribeRoomChannel(roomCode: string): void {
    this.teardownRoomChannel();

    if (!this.client) {
      this.isConnected = true;
      return;
    }

    this.roomChannel = this.client
      .channel(`nocty_twin_room_${roomCode}`)
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'twin_rooms',
          filter: `code=eq.${roomCode}`,
        },
        (payload) => {
          if (payload.eventType === 'DELETE') {
            this.room = null;
            this.members = [];
            this.chatFeed = [];
            this.emit();
            return;
          }
          const row = payload.new as Record<string, unknown> | null;
          if (!row) return;
          this.room = mapRoomRow(row);
          this.emit();
        }
      )
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'twin_members',
          filter: `room_code=eq.${roomCode}`,
        },
        (payload) => {
          if (payload.eventType === 'DELETE') {
            const oldRow = payload.old as Record<string, unknown> | null;
            if (oldRow?.id) {
              this.members = this.members.filter((m) => m.id !== String(oldRow.id));
              this.emit();
            }
            return;
          }
          const row = payload.new as Record<string, unknown> | null;
          if (!row) return;
          const member = mapMemberRow(row);
          const idx = this.members.findIndex((m) => m.id === member.id);
          if (idx >= 0) {
            this.members = this.members.map((m, i) => (i === idx ? member : m));
          } else {
            this.members = [...this.members, member];
          }
          this.emit();
        }
      )
      .on('broadcast', { event: 'twin_event' }, ({ payload }) => {
        const evt = payload as TwinBroadcastPayload | null;
        if (!evt) return;

        if (evt.kind === 'room_ended') {
          this.room = null;
          this.members = [];
          this.emit();
          return;
        }

        if (evt.kind === 'chat' && evt.text) {
          const id = `room-chat-${evt.sent_at_ms}-${evt.sender_id ?? 'anon'}`;
          if (!this.chatFeed.some((c) => c.id === id)) {
            this.chatFeed = [
              ...this.chatFeed,
              {
                id,
                senderId: evt.sender_id ?? 'anon',
                senderName: evt.sender_name ?? 'Pendengar',
                text: evt.text,
                sentAtMs: evt.sent_at_ms,
              },
            ];
            this.emit();
          }
          return;
        }

        if (evt.kind === 'playback' && this.room) {
          this.room = {
            ...this.room,
            is_playing: evt.is_playing ?? this.room.is_playing,
            position_sec: evt.position_sec ?? this.room.position_sec,
            track_id: evt.track_id !== undefined ? evt.track_id : this.room.track_id,
            updated_at_ms: evt.sent_at_ms,
          };
          this.emit();
        }
      })
      .subscribe((status) => {
        this.isConnected = status === 'SUBSCRIBED';
        this.emit();
      });
  }

  private teardownRoomChannel(): void {
    if (this.roomChannel && this.client) {
      void this.client.removeChannel(this.roomChannel);
      this.roomChannel = null;
    }
    this.isConnected = false;
  }

  async leaveRoom(currentUserId?: string | null): Promise<void> {
    const activeRoom = this.room;
    if (activeRoom && this.client && currentUserId) {
      try {
        if (activeRoom.host_id === currentUserId) {
          await this.sendBroadcastEvent({
            kind: 'room_ended',
            sender_id: currentUserId,
            sent_at_ms: Date.now(),
          });
          await this.client.from('twin_rooms').delete().eq('code', activeRoom.code);
        } else {
          await this.client
            .from('twin_members')
            .delete()
            .eq('id', buildTwinMemberId(activeRoom.code, currentUserId));
        }
      } catch {
        // Safe leave fallback
      }
    }

    this.teardownRoomChannel();
    this.room = null;
    this.members = [];
    this.chatFeed = [];
    this.emit();
  }

  destroy(): void {
    void this.leaveRoom(null);
    if (this.lobbyChannel && this.client) {
      void this.client.removeChannel(this.lobbyChannel);
      this.lobbyChannel = null;
    }
    this.broadcast?.close();
    this.broadcast = null;
    this.listeners.clear();
  }
}

export const twinRoomService = new TwinRoomService();
