import type { SupabaseClient, User } from '@supabase/supabase-js';
import { isDesktopRuntime, tauriInvoke } from '../lib/desktopBridge';
import { authSupabase } from '../lib/supabaseClients';
import type { Track } from '../types/music';
import type { DesktopPlaylist } from '../types/navigation';
import {
  librarySyncService,
  type LibrarySyncService,
  type PlaybackHistoryEntry,
} from './LibrarySyncService';

export interface UserProfile {
  id: string;
  username: string;
  display_name: string;
  bio: string;
  avatar_url: string;
  listening_minutes: number;
  twin_friends: number;
  daily_streak: number;
  mood_tags: string[];
}

export interface AuthSyncState {
  userId: string | null;
  email: string | null;
  profile: UserProfile | null;
  isAuthenticated: boolean;
  isSyncing: boolean;
  mode: 'supabase' | 'local';
  lastSyncedAt: string | null;
  error: string | null;
}

export interface MergedCloudLibraryResult {
  likedTracks: Track[];
  history: PlaybackHistoryEntry[];
  playlists: DesktopPlaylist[];
}

type AuthStateListener = (state: AuthSyncState) => void;

const LOCAL_PROFILE_STORAGE_KEY = 'nocty_local_profile_v1';

function buildDefaultProfile(user: Pick<User, 'id' | 'email' | 'user_metadata'>): UserProfile {
  const meta = (user.user_metadata ?? {}) as Record<string, unknown>;
  const rawName =
    (typeof meta.full_name === 'string' && meta.full_name) ||
    (typeof meta.name === 'string' && meta.name) ||
    (user.email ? user.email.split('@')[0] : 'Pendengar NOCTY');
  const rawUsername =
    (typeof meta.preferred_username === 'string' && meta.preferred_username) ||
    (typeof meta.username === 'string' && meta.username) ||
    rawName.toLowerCase().replace(/[^a-z0-9_]/g, '').slice(0, 20) ||
    `nocty_${user.id.slice(0, 6)}`;

  return {
    id: user.id,
    username: rawUsername,
    display_name: rawName,
    bio: typeof meta.bio === 'string' ? meta.bio : '',
    avatar_url: typeof meta.avatar_url === 'string' ? meta.avatar_url : '',
    listening_minutes: 0,
    twin_friends: 0,
    daily_streak: 0,
    mood_tags: [],
  };
}

function mapProfileRow(
  row: Record<string, unknown>,
  fallback: UserProfile
): UserProfile {
  const rawTags = row.mood_tags;
  const moodTags = Array.isArray(rawTags)
    ? rawTags.map((t) => String(t))
    : fallback.mood_tags;

  return {
    id: String(row.id ?? fallback.id),
    username: String(row.username ?? fallback.username),
    display_name: String(row.display_name ?? fallback.display_name),
    bio: String(row.bio ?? fallback.bio),
    avatar_url: String(row.avatar_url ?? fallback.avatar_url),
    listening_minutes: Number(row.listening_minutes ?? fallback.listening_minutes),
    twin_friends: Number(row.twin_friends ?? fallback.twin_friends),
    daily_streak: Number(row.daily_streak ?? fallback.daily_streak),
    mood_tags: moodTags,
  };
}

function loadLocalProfile(): UserProfile | null {
  if (typeof window === 'undefined' || !window.localStorage) {
    return null;
  }
  try {
    const raw = window.localStorage.getItem(LOCAL_PROFILE_STORAGE_KEY);
    if (!raw) return null;
    return JSON.parse(raw) as UserProfile;
  } catch {
    return null;
  }
}

function saveLocalProfile(profile: UserProfile | null): void {
  if (typeof window === 'undefined' || !window.localStorage) {
    return;
  }
  try {
    if (!profile) {
      window.localStorage.removeItem(LOCAL_PROFILE_STORAGE_KEY);
    } else {
      window.localStorage.setItem(LOCAL_PROFILE_STORAGE_KEY, JSON.stringify(profile));
    }
  } catch {
    // Ignore storage quota errors
  }
}

export class AuthSyncService {
  private readonly client: SupabaseClient | null;
  private readonly librarySync: LibrarySyncService;
  private state: AuthSyncState;
  private listeners = new Set<AuthStateListener>();
  private authSubUnsub: (() => void) | null = null;
  private initialized = false;

  constructor(
    client: SupabaseClient | null = authSupabase,
    librarySync: LibrarySyncService = librarySyncService
  ) {
    this.client = client;
    this.librarySync = librarySync;
    const cachedProfile = loadLocalProfile();
    this.state = {
      userId: cachedProfile?.id ?? null,
      email: null,
      profile: cachedProfile,
      isAuthenticated: Boolean(cachedProfile && !client),
      isSyncing: false,
      mode: client ? 'supabase' : 'local',
      lastSyncedAt: null,
      error: null,
    };
  }

  getState(): AuthSyncState {
    return {
      ...this.state,
      profile: this.state.profile
        ? { ...this.state.profile, mood_tags: [...this.state.profile.mood_tags] }
        : null,
    };
  }

  private emit(): void {
    const snap = this.getState();
    this.listeners.forEach((listener) => listener(snap));
  }

  subscribe(listener: AuthStateListener): () => void {
    this.listeners.add(listener);
    listener(this.getState());
    return () => {
      this.listeners.delete(listener);
    };
  }

  async initialize(
    getLocalData?: () => {
      likedTracks: Track[];
      playlists?: DesktopPlaylist[];
      knownCatalog?: Track[];
    },
    onCloudLibrarySynced?: (result: MergedCloudLibraryResult) => void
  ): Promise<AuthSyncState> {
    if (this.initialized) {
      return this.getState();
    }
    this.initialized = true;

    if (!this.client) {
      return this.getState();
    }

    try {
      const { data } = await this.client.auth.getSession();
      const sessionUser = data.session?.user ?? null;
      if (sessionUser) {
        await this.syncUserSession(sessionUser, getLocalData?.(), onCloudLibrarySynced);
      }

      const { data: subData } = this.client.auth.onAuthStateChange((_event, session) => {
        if (session?.user) {
          void this.syncUserSession(session.user, getLocalData?.(), onCloudLibrarySynced);
        } else {
          this.state = {
            ...this.state,
            userId: null,
            email: null,
            profile: null,
            isAuthenticated: false,
            isSyncing: false,
          };
          saveLocalProfile(null);
          this.emit();
        }
      });

      this.authSubUnsub = () => subData.subscription.unsubscribe();
    } catch {
      this.state = {
        ...this.state,
        error: 'Tidak dapat memulihkan sesi cloud.',
      };
      this.emit();
    }

    return this.getState();
  }

  async loginWithGoogle(
    displayNameFallback = 'Pendengar NOCTY'
  ): Promise<{ ok: boolean; error?: string }> {
    if (!this.client) {
      const localProfile: UserProfile = {
        id: this.state.profile?.id ?? 'local-user-windows',
        username:
          displayNameFallback.toLowerCase().replace(/[^a-z0-9_]/g, '') || 'pendengar_nocty',
        display_name: displayNameFallback.trim() || 'Pendengar NOCTY',
        bio: 'Akun lokal (mode preview tanpa Supabase env)',
        avatar_url: '',
        listening_minutes: 0,
        twin_friends: 0,
        daily_streak: 0,
        mood_tags: [],
      };
      saveLocalProfile(localProfile);
      this.state = {
        ...this.state,
        userId: localProfile.id,
        profile: localProfile,
        isAuthenticated: true,
        mode: 'local',
        lastSyncedAt: new Date().toISOString(),
        error: null,
      };
      this.emit();
      return { ok: true };
    }

    try {
      if (isDesktopRuntime()) {
        const loopbackRedirect = await tauriInvoke<string>('start_oauth_loopback');
        const redirectTo =
          loopbackRedirect ||
          (typeof window !== 'undefined' ? window.location.origin : 'http://localhost:5173');

        const { data, error } = await this.client.auth.signInWithOAuth({
          provider: 'google',
          options: {
            redirectTo,
            skipBrowserRedirect: Boolean(loopbackRedirect),
          },
        });
        if (error) {
          this.state = { ...this.state, error: error.message };
          this.emit();
          return { ok: false, error: error.message };
        }
        if (loopbackRedirect && data.url) {
          await tauriInvoke('open_external_url', { url: data.url });
        }
        return { ok: true };
      }

      const redirectTo =
        typeof window !== 'undefined' ? window.location.origin : 'http://localhost:5173';
      const { error } = await this.client.auth.signInWithOAuth({
        provider: 'google',
        options: { redirectTo },
      });
      if (error) {
        this.state = { ...this.state, error: error.message };
        this.emit();
        return { ok: false, error: error.message };
      }
      return { ok: true };
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Login Google gagal.';
      this.state = { ...this.state, error: msg };
      this.emit();
      return { ok: false, error: msg };
    }
  }

  async loginWithEmail(
    email: string,
    password: string
  ): Promise<{ ok: boolean; error?: string }> {
    const cleanEmail = email.trim();
    if (!cleanEmail || !password) {
      return { ok: false, error: 'Email dan kata sandi wajib diisi.' };
    }

    if (!this.client) {
      return this.loginWithGoogle(cleanEmail.split('@')[0] || 'Pendengar NOCTY');
    }

    try {
      const { error } = await this.client.auth.signInWithPassword({
        email: cleanEmail,
        password,
      });
      if (error) {
        this.state = { ...this.state, error: error.message };
        this.emit();
        return { ok: false, error: error.message };
      }
      return { ok: true };
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Login gagal.';
      this.state = { ...this.state, error: msg };
      this.emit();
      return { ok: false, error: msg };
    }
  }

  async registerWithEmail(
    email: string,
    password: string,
    displayName?: string
  ): Promise<{ ok: boolean; error?: string }> {
    const cleanEmail = email.trim();
    if (!cleanEmail || !password) {
      return { ok: false, error: 'Email dan kata sandi wajib diisi.' };
    }

    if (!this.client) {
      return this.loginWithGoogle(displayName || cleanEmail.split('@')[0] || 'Pendengar NOCTY');
    }

    try {
      const { error } = await this.client.auth.signUp({
        email: cleanEmail,
        password,
        options: {
          data: {
            display_name: displayName?.trim() || cleanEmail.split('@')[0],
          },
        },
      });
      if (error) {
        this.state = { ...this.state, error: error.message };
        this.emit();
        return { ok: false, error: error.message };
      }
      return { ok: true };
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Pendaftaran gagal.';
      this.state = { ...this.state, error: msg };
      this.emit();
      return { ok: false, error: msg };
    }
  }

  async handleOAuthCallbackUrl(callbackUrl: string): Promise<boolean> {
    if (!this.client) return false;
    try {
      const parsed = new URL(callbackUrl);
      const code = parsed.searchParams.get('code');
      if (!code) return false;
      const { error } = await this.client.auth.exchangeCodeForSession(code);
      return !error;
    } catch {
      return false;
    }
  }

  async logout(): Promise<void> {
    if (this.client) {
      try {
        await this.client.auth.signOut();
      } catch {
        // Safe sign out
      }
    }
    saveLocalProfile(null);
    this.state = {
      userId: null,
      email: null,
      profile: null,
      isAuthenticated: false,
      isSyncing: false,
      mode: this.client ? 'supabase' : 'local',
      lastSyncedAt: null,
      error: null,
    };
    this.emit();
  }

  // On login: SELECT profile by id = user.id (fallback to local default if no row yet)
  async fetchProfileById(
    user: Pick<User, 'id' | 'email' | 'user_metadata'>
  ): Promise<UserProfile> {
    const fallback = buildDefaultProfile(user);
    if (!this.client) {
      return fallback;
    }

    try {
      const { data, error } = await this.client
        .from('profiles')
        .select(
          'id, username, display_name, bio, avatar_url, listening_minutes, twin_friends, daily_streak, mood_tags'
        )
        .eq('id', user.id)
        .maybeSingle();

      if (!error && data) {
        return mapProfileRow(data as Record<string, unknown>, fallback);
      }
    } catch {
      // Fallback to local default profile
    }

    return fallback;
  }

  // Explicit profile update: UPSERT exact Android profile columns
  async upsertProfile(
    profilePatch: Partial<UserProfile> & { id: string }
  ): Promise<UserProfile> {
    const current =
      this.state.profile ??
      ({
        id: profilePatch.id,
        username: `nocty_${profilePatch.id.slice(0, 6)}`,
        display_name: 'Pendengar NOCTY',
        bio: '',
        avatar_url: '',
        listening_minutes: 0,
        twin_friends: 0,
        daily_streak: 0,
        mood_tags: [],
      } satisfies UserProfile);

    const nextProfile: UserProfile = {
      ...current,
      ...profilePatch,
      id: profilePatch.id,
    };

    if (this.client) {
      try {
        const { data, error } = await this.client
          .from('profiles')
          .upsert(
            {
              id: nextProfile.id,
              username: nextProfile.username,
              display_name: nextProfile.display_name,
              bio: nextProfile.bio,
              avatar_url: nextProfile.avatar_url,
              listening_minutes: nextProfile.listening_minutes,
              twin_friends: nextProfile.twin_friends,
              daily_streak: nextProfile.daily_streak,
              mood_tags: nextProfile.mood_tags,
            },
            { onConflict: 'id' }
          )
          .select(
            'id, username, display_name, bio, avatar_url, listening_minutes, twin_friends, daily_streak, mood_tags'
          )
          .single();

        if (!error && data) {
          const saved = mapProfileRow(data as Record<string, unknown>, nextProfile);
          saveLocalProfile(saved);
          this.state = { ...this.state, profile: saved };
          this.emit();
          return saved;
        }
      } catch {
        // Keep local fallback
      }
    }

    saveLocalProfile(nextProfile);
    this.state = { ...this.state, profile: nextProfile };
    this.emit();
    return nextProfile;
  }

  async syncUserSession(
    user: Pick<User, 'id' | 'email' | 'user_metadata'>,
    localData?: {
      likedTracks: Track[];
      playlists?: DesktopPlaylist[];
      knownCatalog?: Track[];
    },
    onCloudLibrarySynced?: (result: MergedCloudLibraryResult) => void
  ): Promise<UserProfile> {
    this.state = {
      ...this.state,
      userId: user.id,
      email: user.email ?? null,
      isAuthenticated: true,
      isSyncing: true,
      error: null,
    };
    this.emit();

    const profile = await this.fetchProfileById(user);
    saveLocalProfile(profile);

    const [syncedLikes, syncedHistory, syncedPlaylists] = await Promise.all([
      this.librarySync.syncFavoritesOnLogin(
        user.id,
        localData?.likedTracks ?? [],
        localData?.knownCatalog ?? []
      ),
      this.librarySync.syncPlaybackHistoryOnLogin(user.id),
      this.librarySync.syncPlaylistsOnLogin(user.id, localData?.playlists ?? []),
    ]);

    onCloudLibrarySynced?.({
      likedTracks: syncedLikes,
      history: syncedHistory,
      playlists: syncedPlaylists,
    });

    this.state = {
      ...this.state,
      userId: user.id,
      email: user.email ?? null,
      profile,
      isAuthenticated: true,
      isSyncing: false,
      lastSyncedAt: new Date().toISOString(),
      error: null,
    };
    this.emit();
    return profile;
  }

  destroy(): void {
    this.authSubUnsub?.();
    this.authSubUnsub = null;
    this.listeners.clear();
  }
}

export const authSyncService = new AuthSyncService();
