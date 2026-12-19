import type { RealtimeChannel, SupabaseClient } from '@supabase/supabase-js';
import { twinSupabase } from '../lib/supabaseClients';

export interface TwinDirectMessage {
  id: string;
  thread_id: string;
  sender_id: string;
  recipient_id: string;
  sender_name: string;
  text: string;
  reply_to_id: string | null;
  reply_preview: string | null;
  attached_track_json: string | null;
  attached_lyric_quote: string | null;
  reaction_emoji: string | null;
  created_at_ms: number;
}

type MessageListener = (messages: TwinDirectMessage[]) => void;

const PREVIEW_CHANNEL_NAME = 'nocty:dm-messages-v2';

export function buildCanonicalThreadId(userA: string, userB: string): string {
  return [userA.trim(), userB.trim()].sort().join('__');
}

function mapDmRow(row: Record<string, unknown>): TwinDirectMessage {
  return {
    id: String(row.id ?? `dm-${Date.now()}`),
    thread_id: String(row.thread_id ?? ''),
    sender_id: String(row.sender_id ?? ''),
    recipient_id: String(row.recipient_id ?? ''),
    sender_name: String(row.sender_name ?? 'Pendengar'),
    text: String(row.text ?? ''),
    reply_to_id: row.reply_to_id ? String(row.reply_to_id) : null,
    reply_preview: row.reply_preview ? String(row.reply_preview) : null,
    attached_track_json: row.attached_track_json ? String(row.attached_track_json) : null,
    attached_lyric_quote: row.attached_lyric_quote ? String(row.attached_lyric_quote) : null,
    reaction_emoji: row.reaction_emoji ? String(row.reaction_emoji) : null,
    created_at_ms: Number(row.created_at_ms ?? Date.now()),
  };
}

export class DirectMessageService {
  private readonly client: SupabaseClient | null;
  private messages: TwinDirectMessage[] = [];
  private myUserId: string | null = null;
  private activeThreadId: string | null = null;
  private listeners = new Set<MessageListener>();
  private channel: RealtimeChannel | null = null;
  private broadcast: BroadcastChannel | null = null;

  constructor(client: SupabaseClient | null = twinSupabase) {
    this.client = client;
    if (typeof BroadcastChannel !== 'undefined') {
      try {
        this.broadcast = new BroadcastChannel(PREVIEW_CHANNEL_NAME);
        (this.broadcast as unknown as { unref?: () => void }).unref?.();
        this.broadcast.onmessage = (event) => {
          const msg = event.data as TwinDirectMessage | undefined;
          if (!msg || !this.activeThreadId || msg.thread_id !== this.activeThreadId) {
            return;
          }
          this.appendUniqueMessage(msg);
        };
      } catch {
        this.broadcast = null;
      }
    }
  }

  private appendUniqueMessage(message: TwinDirectMessage): void {
    const existingIdx = this.messages.findIndex((m) => m.id === message.id);
    if (existingIdx >= 0) {
      this.messages = this.messages.map((m, i) => (i === existingIdx ? message : m));
    } else {
      this.messages = [...this.messages, message].sort(
        (a, b) => a.created_at_ms - b.created_at_ms
      );
    }
    this.emit();
  }

  private emit(): void {
    const snapshot = this.messages.map((m) => ({ ...m }));
    this.listeners.forEach((listener) => listener(snapshot));
  }

  subscribe(listener: MessageListener): () => void {
    this.listeners.add(listener);
    listener(this.messages.map((m) => ({ ...m })));
    return () => {
      this.listeners.delete(listener);
    };
  }

  async connectThread(myUserId: string, peerUserId: string): Promise<string> {
    const threadId = buildCanonicalThreadId(myUserId, peerUserId);
    if (this.activeThreadId === threadId && this.myUserId === myUserId) {
      return threadId;
    }

    this.disconnect();
    this.myUserId = myUserId;
    this.activeThreadId = threadId;

    if (!this.client) {
      return threadId;
    }

    try {
      const { data } = await this.client
        .from('dm_messages')
        .select('*')
        .eq('thread_id', threadId)
        .order('created_at_ms', { ascending: true })
        .limit(80);

      if (Array.isArray(data)) {
        this.messages = data.map((row) => mapDmRow(row as Record<string, unknown>));
        this.emit();
      }
    } catch {
      // Safe fallback when dm_messages is unavailable
    }

    // Channel name aligned 1:1 with NOCTY Android: nocty_dm_realtime
    this.channel = this.client
      .channel('nocty_dm_realtime')
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'dm_messages',
        },
        (payload) => {
          if (payload.eventType === 'DELETE') {
            const oldRow = payload.old as Record<string, unknown> | null;
            if (oldRow?.id) {
              this.messages = this.messages.filter((m) => m.id !== String(oldRow.id));
              this.emit();
            }
            return;
          }
          const row = payload.new as Record<string, unknown> | null;
          if (!row) return;
          const mapped = mapDmRow(row);
          if (
            mapped.thread_id === this.activeThreadId &&
            (mapped.sender_id === this.myUserId || mapped.recipient_id === this.myUserId)
          ) {
            this.appendUniqueMessage(mapped);
          }
        }
      )
      .on('broadcast', { event: 'dm_event' }, ({ payload }) => {
        const msg = payload as TwinDirectMessage | null;
        if (!msg || !this.myUserId) return;
        if (
          (msg.sender_id === this.myUserId || msg.recipient_id === this.myUserId) &&
          msg.thread_id === this.activeThreadId
        ) {
          this.appendUniqueMessage(msg);
        }
      })
      .subscribe();

    return threadId;
  }

  async sendMessage(params: {
    senderId: string;
    recipientId: string;
    senderName: string;
    text: string;
    replyToId?: string | null;
    replyPreview?: string | null;
    attachedTrackJson?: string | null;
    attachedLyricQuote?: string | null;
  }): Promise<TwinDirectMessage | null> {
    const cleanText = params.text.trim();
    if (!cleanText || !params.recipientId.trim()) {
      return null;
    }

    const senderId = params.senderId || 'local-user-windows';
    const threadId = buildCanonicalThreadId(senderId, params.recipientId);
    const nowMs = Date.now();

    const message: TwinDirectMessage = {
      id: `dm-${nowMs}-${Math.random().toString(36).slice(2, 7)}`,
      thread_id: threadId,
      sender_id: senderId,
      recipient_id: params.recipientId,
      sender_name: params.senderName.trim() || 'Pendengar',
      text: cleanText,
      reply_to_id: params.replyToId ?? null,
      reply_preview: params.replyPreview ?? null,
      attached_track_json: params.attachedTrackJson ?? null,
      attached_lyric_quote: params.attachedLyricQuote ?? null,
      reaction_emoji: null,
      created_at_ms: nowMs,
    };

    if (this.activeThreadId === threadId) {
      this.appendUniqueMessage(message);
    }
    this.broadcast?.postMessage(message);

    if (this.client) {
      try {
        await this.client.from('dm_messages').upsert(message, { onConflict: 'id' });
        await this.channel?.send({
          type: 'broadcast',
          event: 'dm_event',
          payload: message,
        });
      } catch {
        // Optimistic message remains visible locally
      }
    }

    return message;
  }

  disconnect(): void {
    if (this.channel && this.client) {
      void this.client.removeChannel(this.channel);
      this.channel = null;
    }
    this.myUserId = null;
    this.activeThreadId = null;
    this.messages = [];
    this.emit();
  }

  destroy(): void {
    this.disconnect();
    this.broadcast?.close();
    this.broadcast = null;
    this.listeners.clear();
  }
}

export const directMessageService = new DirectMessageService();
