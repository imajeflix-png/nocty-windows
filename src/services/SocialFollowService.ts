import type { SupabaseClient } from '@supabase/supabase-js';
import { authSupabase } from '../lib/supabaseClients';
import type { UserProfile } from './AuthSyncService';

export interface FollowStats {
  followersCount: number;
  followingCount: number;
  isFollowing: boolean;
}

interface LocalFollowRelation {
  followerId: string;
  followingId: string;
}

const LOCAL_FOLLOWS_KEY = 'nocty_local_follows_v1';

const PREVIEW_DIRECTORY_USERS: UserProfile[] = [
  {
    id: 'usr-android-1',
    username: 'nadia_android',
    display_name: 'Nadia (Android)',
    bio: 'Indie & Senja listener',
    avatar_url: '',
    listening_minutes: 420,
    twin_friends: 4,
    daily_streak: 7,
    mood_tags: ['Indie', 'Senja'],
  },
  {
    id: 'usr-android-2',
    username: 'raka_malam',
    display_name: 'Raka Pratama',
    bio: 'Jakarta midnight playlists',
    avatar_url: '',
    listening_minutes: 310,
    twin_friends: 2,
    daily_streak: 5,
    mood_tags: ['Chill', 'Lo-Fi'],
  },
  {
    id: 'usr-windows-1',
    username: 'sena_desktop',
    display_name: 'Sena Wijaya',
    bio: 'NOCTY Windows Hi-Res',
    avatar_url: '',
    listening_minutes: 560,
    twin_friends: 6,
    daily_streak: 12,
    mood_tags: ['Dream Pop', 'Akustik'],
  },
];

function loadLocalFollows(): LocalFollowRelation[] {
  if (typeof window === 'undefined' || !window.localStorage) {
    return [];
  }
  try {
    const raw = window.localStorage.getItem(LOCAL_FOLLOWS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as LocalFollowRelation[]) : [];
  } catch {
    return [];
  }
}

function saveLocalFollows(relations: LocalFollowRelation[]): void {
  if (typeof window === 'undefined' || !window.localStorage) {
    return;
  }
  try {
    window.localStorage.setItem(LOCAL_FOLLOWS_KEY, JSON.stringify(relations));
  } catch {
    // Ignore storage quota errors
  }
}

function mapProfileRow(row: Record<string, unknown>): UserProfile {
  return {
    id: String(row.id ?? ''),
    username: String(row.username ?? ''),
    display_name: String(row.display_name ?? 'Pendengar NOCTY'),
    bio: String(row.bio ?? ''),
    avatar_url: String(row.avatar_url ?? ''),
    listening_minutes: Number(row.listening_minutes ?? 0),
    twin_friends: Number(row.twin_friends ?? 0),
    daily_streak: Number(row.daily_streak ?? 0),
    mood_tags: Array.isArray(row.mood_tags) ? row.mood_tags.map((t) => String(t)) : [],
  };
}

// Note: Following NOCTY Android v1, follow/unfollow relations are stored locally in localStorage
// (no user_follows table query, avoiding 404 errors), while user search reads profiles from authSupabase.
export class SocialFollowService {
  private readonly profileClient: SupabaseClient | null;
  private localRelations: LocalFollowRelation[];
  private listeners = new Set<() => void>();

  constructor(profileClient: SupabaseClient | null = authSupabase) {
    this.profileClient = profileClient;
    this.localRelations = loadLocalFollows();
  }

  private notifyListeners(): void {
    this.listeners.forEach((fn) => fn());
  }

  async searchUsers(query: string, excludeUserId?: string | null): Promise<UserProfile[]> {
    const clean = query.trim();

    if (!this.profileClient) {
      const lower = clean.toLowerCase();
      return PREVIEW_DIRECTORY_USERS.filter((u) => {
        if (excludeUserId && u.id === excludeUserId) return false;
        if (!lower) return true;
        return (
          u.username.toLowerCase().includes(lower) ||
          u.display_name.toLowerCase().includes(lower)
        );
      });
    }

    try {
      let builder = this.profileClient
        .from('profiles')
        .select(
          'id, username, display_name, bio, avatar_url, listening_minutes, twin_friends, daily_streak, mood_tags'
        )
        .limit(25);

      if (clean) {
        const sanitized = clean.replace(/[,%()]/g, '');
        builder = builder.or(
          `username.ilike.%${sanitized}%,display_name.ilike.%${sanitized}%`
        );
      }

      if (excludeUserId) {
        builder = builder.neq('id', excludeUserId);
      }

      const { data, error } = await builder;
      if (error || !Array.isArray(data)) {
        return [];
      }
      return data.map((row) => mapProfileRow(row as Record<string, unknown>));
    } catch {
      return [];
    }
  }

  async followUser(
    targetUserId: string,
    currentUserId: string | null
  ): Promise<{ ok: boolean; isFollowing: boolean }> {
    const actorId = currentUserId || 'local-user-windows';
    if (!targetUserId || targetUserId === actorId) {
      return { ok: false, isFollowing: false };
    }

    const exists = this.localRelations.some(
      (r) => r.followerId === actorId && r.followingId === targetUserId
    );
    if (!exists) {
      this.localRelations = [
        ...this.localRelations,
        { followerId: actorId, followingId: targetUserId },
      ];
      saveLocalFollows(this.localRelations);
      this.notifyListeners();
    }

    return { ok: true, isFollowing: true };
  }

  async unfollowUser(
    targetUserId: string,
    currentUserId: string | null
  ): Promise<{ ok: boolean; isFollowing: boolean }> {
    const actorId = currentUserId || 'local-user-windows';
    if (!targetUserId) {
      return { ok: false, isFollowing: false };
    }

    this.localRelations = this.localRelations.filter(
      (r) => !(r.followerId === actorId && r.followingId === targetUserId)
    );
    saveLocalFollows(this.localRelations);
    this.notifyListeners();
    return { ok: true, isFollowing: false };
  }

  async getFollowStats(
    userId: string,
    currentUserId?: string | null
  ): Promise<FollowStats> {
    const actorId = currentUserId || 'local-user-windows';
    return {
      followersCount: this.localRelations.filter((r) => r.followingId === userId).length,
      followingCount: this.localRelations.filter((r) => r.followerId === userId).length,
      isFollowing: this.localRelations.some(
        (r) => r.followerId === actorId && r.followingId === userId
      ),
    };
  }

  async listFollowers(userId: string): Promise<UserProfile[]> {
    const followerIds = new Set(
      this.localRelations
        .filter((r) => r.followingId === userId)
        .map((r) => r.followerId)
    );
    if (followerIds.size === 0) return [];

    if (!this.profileClient) {
      return PREVIEW_DIRECTORY_USERS.filter((u) => followerIds.has(u.id));
    }

    try {
      const { data } = await this.profileClient
        .from('profiles')
        .select(
          'id, username, display_name, bio, avatar_url, listening_minutes, twin_friends, daily_streak, mood_tags'
        )
        .in('id', Array.from(followerIds));
      return Array.isArray(data)
        ? data.map((row) => mapProfileRow(row as Record<string, unknown>))
        : [];
    } catch {
      return [];
    }
  }

  async listFollowing(userId: string): Promise<UserProfile[]> {
    const followingIds = new Set(
      this.localRelations
        .filter((r) => r.followerId === userId)
        .map((r) => r.followingId)
    );
    if (followingIds.size === 0) return [];

    if (!this.profileClient) {
      return PREVIEW_DIRECTORY_USERS.filter((u) => followingIds.has(u.id));
    }

    try {
      const { data } = await this.profileClient
        .from('profiles')
        .select(
          'id, username, display_name, bio, avatar_url, listening_minutes, twin_friends, daily_streak, mood_tags'
        )
        .in('id', Array.from(followingIds));
      return Array.isArray(data)
        ? data.map((row) => mapProfileRow(row as Record<string, unknown>))
        : [];
    } catch {
      return [];
    }
  }

  subscribeFollowRealtime(_userId: string, onUpdate: () => void): () => void {
    this.listeners.add(onUpdate);
    return () => {
      this.listeners.delete(onUpdate);
    };
  }
}

export const socialFollowService = new SocialFollowService();
