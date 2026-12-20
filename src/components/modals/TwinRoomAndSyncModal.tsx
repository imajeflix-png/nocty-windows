import { useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import {
  ArrowLeft,
  Check,
  Cloud,
  LogIn,
  LogOut,
  MessageCircle,
  RefreshCw,
  Search,
  Send,
  UserCheck,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { getSupabaseClientsStatus } from '../../lib/supabaseClients';
import type { PlaylistMetadata, Track } from '../../types/music';
import type { DesktopPlaylist } from '../../types/navigation';
import type { TwinRoomSnapshot } from '../../realtime/TwinRoomService';
import type { TwinDirectMessage } from '../../realtime/DirectMessageService';
import type { AuthSyncState, UserProfile } from '../../services/AuthSyncService';
import { socialFollowService, type FollowStats } from '../../services/SocialFollowService';
import { APPLE_SPRING } from '../common/MotionPrimitives';

interface TwinRoomAndSyncModalProps {
  initialTab?: 'account' | 'twin' | 'sync';
  activeTrack: Track | null;
  playlists: DesktopPlaylist[];
  topTracks: Track[];
  roomSnapshot: TwinRoomSnapshot;
  authState: AuthSyncState;
  dmPeer: UserProfile | null;
  dmMessages: TwinDirectMessage[];
  onLoginGoogle: (displayNameFallback?: string) => Promise<{ ok: boolean; error?: string }>;
  onLoginEmail: (email: string, password: string) => Promise<{ ok: boolean; error?: string }>;
  onRegisterEmail: (
    email: string,
    password: string,
    displayName?: string
  ) => Promise<{ ok: boolean; error?: string }>;
  onLogout: () => Promise<void>;
  onCreateRoom: (hostName: string, roomName?: string) => Promise<void>;
  onJoinRoom: (code: string, displayName: string) => Promise<void>;
  onLeaveRoom: () => void;
  onSyncRoomPlayback: () => Promise<void>;
  onSendRoomChat: (senderName: string, body: string) => Promise<void>;
  onSelectDmPeer: (peer: UserProfile | null) => void;
  onSendDm: (recipientId: string, text: string) => Promise<void>;
  onSyncPlaylistTracks: (playlistId: string, sourcePlatform: 'spotify' | 'ytmusic') => string;
  onClose: () => void;
}

export function TwinRoomAndSyncModal({
  initialTab = 'twin',
  activeTrack,
  playlists,
  roomSnapshot,
  authState,
  dmPeer,
  dmMessages,
  onLoginGoogle,
  onLoginEmail,
  onRegisterEmail,
  onLogout,
  onCreateRoom,
  onJoinRoom,
  onLeaveRoom,
  onSyncRoomPlayback,
  onSendRoomChat,
  onSelectDmPeer,
  onSendDm,
  onSyncPlaylistTracks,
  onClose,
}: TwinRoomAndSyncModalProps) {
  const [tab, setTab] = useState<'account' | 'twin' | 'sync'>(initialTab);
  const [displayName, setDisplayName] = useState(
    authState.profile?.display_name || 'Pendengar NOCTY'
  );
  const [roomNameInput, setRoomNameInput] = useState('');
  const [joinCode, setJoinCode] = useState('');
  const [chatText, setChatText] = useState('');
  const [dmText, setDmText] = useState('');
  const [selectedPlaylistId, setSelectedPlaylistId] = useState(playlists[0]?.id ?? '');
  const [syncPlatform, setSyncPlatform] = useState<'spotify' | 'ytmusic'>('spotify');
  const [syncStatus, setSyncStatus] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // Email Auth inline mode
  const [showEmailForm, setShowEmailForm] = useState(false);
  const [emailMode, setEmailMode] = useState<'login' | 'register'>('login');
  const [emailInput, setEmailInput] = useState('');
  const [passwordInput, setPasswordInput] = useState('');
  const [authFeedback, setAuthFeedback] = useState<string | null>(null);

  // Social Follow state
  const [userSearch, setUserSearch] = useState('');
  const [foundUsers, setFoundUsers] = useState<UserProfile[]>([]);
  const [followStatsMap, setFollowStatsMap] = useState<Record<string, FollowStats>>({});
  const [myStats, setMyStats] = useState<FollowStats>({
    followersCount: 0,
    followingCount: 0,
    isFollowing: false,
  });

  const clientStatus = getSupabaseClientsStatus();

  useEffect(() => {
    const onKeyDown = (evt: KeyboardEvent) => {
      if (evt.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  useEffect(() => {
    if (tab !== 'account') return;
    let cancelled = false;

    const refreshSocial = async () => {
      const [users, selfStats] = await Promise.all([
        socialFollowService.searchUsers(userSearch, authState.userId),
        socialFollowService.getFollowStats(
          authState.userId || 'local-user-windows',
          authState.userId
        ),
      ]);
      if (cancelled) return;
      setFoundUsers(users);
      setMyStats(selfStats);

      const entries = await Promise.all(
        users.map(async (u) => [
          u.id,
          await socialFollowService.getFollowStats(u.id, authState.userId),
        ] as const)
      );
      if (!cancelled) {
        setFollowStatsMap(Object.fromEntries(entries));
      }
    };

    void refreshSocial();
    const unsub = socialFollowService.subscribeFollowRealtime(
      authState.userId || 'local-user-windows',
      () => {
        void refreshSocial();
      }
    );

    return () => {
      cancelled = true;
      unsub();
    };
  }, [tab, userSearch, authState.userId]);

  const handleToggleFollow = async (targetUser: UserProfile) => {
    const current = followStatsMap[targetUser.id];
    const currentlyFollowing = current?.isFollowing ?? false;

    setFollowStatsMap((prev) => ({
      ...prev,
      [targetUser.id]: {
        followersCount: Math.max(
          0,
          (current?.followersCount ?? 0) + (currentlyFollowing ? -1 : 1)
        ),
        followingCount: current?.followingCount ?? 0,
        isFollowing: !currentlyFollowing,
      },
    }));
    setMyStats((prev) => ({
      ...prev,
      followingCount: Math.max(0, prev.followingCount + (currentlyFollowing ? -1 : 1)),
    }));

    if (currentlyFollowing) {
      await socialFollowService.unfollowUser(targetUser.id, authState.userId);
    } else {
      await socialFollowService.followUser(targetUser.id, authState.userId);
    }
  };

  const handleEmailSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthFeedback(null);
    setBusy(true);
    try {
      const res =
        emailMode === 'login'
          ? await onLoginEmail(emailInput, passwordInput)
          : await onRegisterEmail(emailInput, passwordInput, displayName);
      if (!res.ok) {
        setAuthFeedback(res.error || 'Autentikasi gagal.');
      } else {
        setShowEmailForm(false);
        setPasswordInput('');
      }
    } finally {
      setBusy(false);
    }
  };

  const handleCreate = async () => {
    setBusy(true);
    try {
      await onCreateRoom(displayName, roomNameInput);
    } finally {
      setBusy(false);
    }
  };

  const handleJoin = async () => {
    if (!joinCode.trim()) return;
    setBusy(true);
    try {
      await onJoinRoom(joinCode, displayName);
    } finally {
      setBusy(false);
    }
  };

  const handleSendRoomChat = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!chatText.trim()) return;
    const text = chatText;
    setChatText('');
    await onSendRoomChat(displayName, text);
  };

  const handleSendDm = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!dmPeer || !dmText.trim()) return;
    const text = dmText;
    setDmText('');
    await onSendDm(dmPeer.id, text);
  };

  const handleRunSync = () => {
    if (!selectedPlaylistId) return;
    const summary = onSyncPlaylistTracks(selectedPlaylistId, syncPlatform);
    setSyncStatus(summary);
  };

  const myActorId = authState.userId || 'local-user-windows';

  return (
    <motion.div
      role="dialog"
      aria-modal="true"
      aria-label="Akun Cloud, Twin Room dan Sinkronisasi"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      onClick={onClose}
      className="fixed inset-0 z-[60] bg-black/50 backdrop-blur-sm flex items-center justify-center p-4 pt-12"
    >
      <motion.div
        initial={{ opacity: 0, scale: 0.95, y: 12 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        exit={{ opacity: 0, scale: 0.96, y: 8 }}
        transition={APPLE_SPRING}
        onClick={(e) => e.stopPropagation()}
        className="nocty-glass-panel w-full max-w-[520px] rounded-[26px] p-5 text-slate-900 dark:text-white space-y-4"
      >
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1 p-1 rounded-full bg-slate-900/6 dark:bg-white/[0.06] border border-slate-900/10 dark:border-white/[0.08]">
            {(
              [
                { id: 'account', label: 'Akun & Sosial' },
                { id: 'twin', label: 'Twin Room' },
                { id: 'sync', label: 'Playlist Sync' },
              ] as const
            ).map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setTab(item.id)}
                className={`h-7 px-3 rounded-full text-[12px] font-medium transition-colors cursor-pointer ${
                  tab === item.id
                    ? 'bg-slate-900 text-white dark:bg-white dark:text-black'
                    : 'text-slate-900/65 dark:text-white/65'
                }`}
              >
                {item.label}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup modal"
            className="w-8 h-8 rounded-full bg-slate-900/8 dark:bg-white/[0.08] flex items-center justify-center text-slate-900/70 dark:text-white/75 hover:bg-slate-900/14 dark:hover:bg-white/[0.15] transition-colors cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        {tab === 'account' ? (
          <div className="space-y-3.5">
            {/* Unified Cloud Account Card */}
            <div className="p-3.5 rounded-2xl bg-slate-900/5 dark:bg-white/[0.06] border border-slate-900/10 dark:border-white/[0.08] space-y-2.5">
              <div className="flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5 text-[13px] font-semibold truncate">
                    <Cloud className="w-3.5 h-3.5 shrink-0 opacity-75" aria-hidden="true" />
                    <span className="truncate">
                      {authState.profile?.display_name || 'Pendengar NOCTY'}
                    </span>
                  </div>
                  <div className="text-[11px] text-slate-900/55 dark:text-white/55 mt-0.5 truncate">
                    {clientStatus.authConfigured
                      ? authState.isAuthenticated
                        ? `Tersinkron ke Cloud · ${myStats.followersCount} pengikut · ${myStats.followingCount} mengikuti`
                        : 'Masuk Google / Email untuk sinkronisasi Android ↔ Windows'
                      : `Mode Lokal (Preview) · ${myStats.followersCount} pengikut · ${myStats.followingCount} mengikuti`}
                  </div>
                </div>

                {authState.isAuthenticated ? (
                  <button
                    type="button"
                    onClick={() => void onLogout()}
                    className="h-8 px-3 rounded-full bg-slate-900/10 dark:bg-white/[0.1] hover:bg-slate-900/16 dark:hover:bg-white/[0.16] text-[12px] font-medium inline-flex items-center gap-1.5 shrink-0 cursor-pointer"
                  >
                    <LogOut className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Keluar</span>
                  </button>
                ) : (
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => setShowEmailForm((s) => !s)}
                      className="h-8 px-3 rounded-full bg-slate-900/10 dark:bg-white/[0.1] text-[12px] font-medium cursor-pointer"
                    >
                      Email
                    </button>
                    <button
                      type="button"
                      onClick={() => void onLoginGoogle(displayName)}
                      className="h-8 px-3.5 rounded-full bg-slate-900 text-white dark:bg-white dark:text-black text-[12px] font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <LogIn className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Masuk Google</span>
                    </button>
                  </div>
                )}
              </div>

              {showEmailForm && !authState.isAuthenticated && (
                <form
                  onSubmit={(e) => void handleEmailSubmit(e)}
                  className="pt-2 border-t border-slate-900/10 dark:border-white/[0.08] space-y-2"
                >
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="font-medium opacity-75">
                      {emailMode === 'login' ? 'Masuk dengan Email' : 'Daftar Akun Baru'}
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        setEmailMode((m) => (m === 'login' ? 'register' : 'login'))
                      }
                      className="underline opacity-75 hover:opacity-100 cursor-pointer"
                    >
                      {emailMode === 'login' ? 'Belum punya akun?' : 'Sudah punya akun?'}
                    </button>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <input
                      type="email"
                      value={emailInput}
                      onChange={(e) => setEmailInput(e.target.value)}
                      placeholder="Email"
                      required
                      className="h-9 px-3 rounded-xl bg-slate-900/6 dark:bg-white/[0.06] border border-slate-900/10 dark:border-white/[0.1] text-[12px] focus:outline-none"
                    />
                    <input
                      type="password"
                      value={passwordInput}
                      onChange={(e) => setPasswordInput(e.target.value)}
                      placeholder="Kata sandi"
                      required
                      className="h-9 px-3 rounded-xl bg-slate-900/6 dark:bg-white/[0.06] border border-slate-900/10 dark:border-white/[0.1] text-[12px] focus:outline-none"
                    />
                  </div>
                  {authFeedback && (
                    <p className="text-[11px] text-rose-500">{authFeedback}</p>
                  )}
                  <button
                    type="submit"
                    disabled={busy}
                    className="w-full h-8 rounded-xl bg-slate-900 text-white dark:bg-white dark:text-black text-[12px] font-semibold disabled:opacity-50 cursor-pointer"
                  >
                    {emailMode === 'login' ? 'Masuk' : 'Daftar'}
                  </button>
                </form>
              )}
            </div>

            {dmPeer ? (
              /* 1:1 Direct Message Thread View (dm_messages via nocty_dm_realtime) */
              <div className="space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => onSelectDmPeer(null)}
                    className="inline-flex items-center gap-1.5 text-[12px] font-medium opacity-75 hover:opacity-100 cursor-pointer"
                  >
                    <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Kembali ke Daftar</span>
                  </button>
                  <span className="text-[12px] font-semibold truncate">
                    DM · {dmPeer.display_name}
                  </span>
                </div>

                <div className="h-44 overflow-y-auto rounded-2xl bg-slate-900/5 dark:bg-black/25 border border-slate-900/8 dark:border-white/[0.06] p-3 space-y-2">
                  {dmMessages.length === 0 ? (
                    <p className="text-[12px] text-slate-900/45 dark:text-white/45 text-center pt-14">
                      Mulai obrolan pribadi dengan {dmPeer.display_name}.
                    </p>
                  ) : (
                    dmMessages.map((msg) => {
                      const isMine = msg.sender_id === myActorId;
                      return (
                        <div
                          key={msg.id}
                          className={`text-[12px] flex ${isMine ? 'justify-end' : 'justify-start'}`}
                        >
                          <div
                            className={`max-w-[82%] px-3 py-1.5 rounded-2xl ${
                              isMine
                                ? 'bg-slate-900 text-white dark:bg-white dark:text-black'
                                : 'bg-slate-900/10 dark:bg-white/[0.1]'
                            }`}
                          >
                            {!isMine && (
                              <div className="text-[10px] opacity-65 font-medium">
                                {msg.sender_name}
                              </div>
                            )}
                            <div>{msg.text}</div>
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>

                <form onSubmit={(e) => void handleSendDm(e)} className="flex items-center gap-2">
                  <input
                    type="text"
                    value={dmText}
                    onChange={(e) => setDmText(e.target.value)}
                    placeholder={`Kirim pesan ke ${dmPeer.display_name}...`}
                    aria-label="Kirim DM"
                    className="flex-1 h-9 px-3.5 rounded-full bg-slate-900/6 dark:bg-white/[0.06] border border-slate-900/10 dark:border-white/[0.1] text-[12px] focus:outline-none"
                  />
                  <button
                    type="submit"
                    aria-label="Kirim pesan pribadi"
                    className="w-9 h-9 rounded-full bg-slate-900 text-white dark:bg-white dark:text-black flex items-center justify-center cursor-pointer"
                  >
                    <Send className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                </form>
              </div>
            ) : (
              /* Cross-Platform User Search, Follow & DM trigger */
              <div className="space-y-2.5">
                <div className="h-9 px-3.5 rounded-full bg-slate-900/6 dark:bg-white/[0.06] border border-slate-900/10 dark:border-white/[0.1] flex items-center gap-2">
                  <Search className="w-3.5 h-3.5 opacity-55 shrink-0" aria-hidden="true" />
                  <input
                    type="search"
                    value={userSearch}
                    onChange={(e) => setUserSearch(e.target.value)}
                    placeholder="Cari pengguna NOCTY (Android / Windows)..."
                    aria-label="Cari pengguna NOCTY"
                    className="w-full bg-transparent text-[12px] focus:outline-none"
                  />
                </div>

                <div className="max-h-52 overflow-y-auto space-y-1.5 pr-0.5">
                  {foundUsers.length === 0 ? (
                    <p className="py-8 text-center text-[12px] text-slate-900/45 dark:text-white/45">
                      Tidak ada pengguna ditemukan.
                    </p>
                  ) : (
                    foundUsers.map((user) => {
                      const st = followStatsMap[user.id];
                      const isFollowing = st?.isFollowing ?? false;
                      return (
                        <div
                          key={user.id}
                          className="p-2.5 rounded-2xl bg-slate-900/4 dark:bg-white/[0.04] border border-slate-900/8 dark:border-white/[0.07] flex items-center justify-between gap-2.5"
                        >
                          <div className="min-w-0">
                            <div className="text-[13px] font-medium truncate">
                              {user.display_name}
                            </div>
                            <div className="text-[11px] text-slate-900/50 dark:text-white/50 truncate">
                              @{user.username} · {user.mood_tags[0] || 'NOCTY'} ·{' '}
                              {st?.followersCount ?? 0} pengikut
                            </div>
                          </div>

                          <div className="flex items-center gap-1.5 shrink-0">
                            <button
                              type="button"
                              onClick={() => onSelectDmPeer(user)}
                              aria-label={`Kirim DM ke ${user.display_name}`}
                              className="w-8 h-8 rounded-full bg-slate-900/8 dark:bg-white/[0.08] hover:bg-slate-900/14 dark:hover:bg-white/[0.15] flex items-center justify-center cursor-pointer"
                            >
                              <MessageCircle className="w-3.5 h-3.5" aria-hidden="true" />
                            </button>
                            <button
                              type="button"
                              onClick={() => void handleToggleFollow(user)}
                              className={`h-8 px-3 rounded-full text-[11px] font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer ${
                                isFollowing
                                  ? 'bg-slate-900/12 text-slate-900 dark:bg-white/[0.14] dark:text-white'
                                  : 'bg-slate-900 text-white dark:bg-white dark:text-black'
                              }`}
                            >
                              {isFollowing ? (
                                <>
                                  <UserCheck className="w-3.5 h-3.5" aria-hidden="true" />
                                  <span>Mengikuti</span>
                                </>
                              ) : (
                                <>
                                  <UserPlus className="w-3.5 h-3.5" aria-hidden="true" />
                                  <span>Ikuti</span>
                                </>
                              )}
                            </button>
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>
              </div>
            )}
          </div>
        ) : tab === 'twin' ? (
          <div className="space-y-4">
            <div className="text-[12px] text-slate-900/60 dark:text-white/60 flex items-center justify-between">
              <span>Dengarkan lagu bersama secara real-time</span>
              <span className="text-[11px] opacity-80">
                {clientStatus.twinConfigured ? 'Supabase Live' : 'Mode Preview Lokal'}
              </span>
            </div>

            {!roomSnapshot.room ? (
              <div className="space-y-3">
                <div className="grid grid-cols-2 gap-2">
                  <input
                    type="text"
                    value={displayName}
                    onChange={(e) => setDisplayName(e.target.value)}
                    placeholder="Nama tampilan Anda"
                    aria-label="Nama tampilan"
                    className="h-10 px-3.5 rounded-2xl bg-slate-900/6 dark:bg-white/[0.06] border border-slate-900/10 dark:border-white/[0.1] text-[13px] focus:outline-none"
                  />
                  <input
                    type="text"
                    value={roomNameInput}
                    onChange={(e) => setRoomNameInput(e.target.value)}
                    placeholder="Nama ruang (opsional)"
                    aria-label="Nama ruang"
                    className="h-10 px-3.5 rounded-2xl bg-slate-900/6 dark:bg-white/[0.06] border border-slate-900/10 dark:border-white/[0.1] text-[13px] focus:outline-none"
                  />
                </div>

                <div className="flex gap-2">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleCreate()}
                    className="flex-1 h-10 rounded-2xl bg-slate-900 text-white dark:bg-white dark:text-black text-[13px] font-semibold hover:opacity-90 disabled:opacity-50 transition-opacity cursor-pointer"
                  >
                    Buat Ruang Baru
                  </button>
                </div>

                <div className="flex items-center gap-2 pt-1">
                  <input
                    type="text"
                    value={joinCode}
                    onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
                    placeholder="Kode ruang (cth. A7B9K2)"
                    aria-label="Kode ruang Twin Room"
                    className="flex-1 h-10 px-3.5 rounded-2xl bg-slate-900/6 dark:bg-white/[0.06] border border-slate-900/10 dark:border-white/[0.1] text-[13px] uppercase tracking-wider focus:outline-none"
                  />
                  <button
                    type="button"
                    disabled={busy || !joinCode.trim()}
                    onClick={() => void handleJoin()}
                    className="h-10 px-4 rounded-2xl bg-slate-900/10 dark:bg-white/[0.12] text-[13px] font-medium hover:bg-slate-900/15 dark:hover:bg-white/[0.18] disabled:opacity-40 transition-colors cursor-pointer"
                  >
                    Gabung
                  </button>
                </div>

                {roomSnapshot.lobbyRooms.length > 0 && (
                  <div className="pt-1 space-y-1.5">
                    <div className="text-[11px] font-medium text-slate-900/55 dark:text-white/55">
                      Ruang Publik Aktif
                    </div>
                    <div className="max-h-28 overflow-y-auto space-y-1.5">
                      {roomSnapshot.lobbyRooms.map((r) => (
                        <button
                          key={r.code}
                          type="button"
                          onClick={() => void onJoinRoom(r.code, displayName)}
                          className="w-full p-2.5 rounded-xl bg-slate-900/4 dark:bg-white/[0.05] hover:bg-slate-900/8 dark:hover:bg-white/[0.1] flex items-center justify-between text-left cursor-pointer"
                        >
                          <div className="min-w-0">
                            <div className="text-[12px] font-semibold truncate">
                              {r.room_name}
                            </div>
                            <div className="text-[11px] opacity-60 truncate">
                              {r.host_name} · {r.vibe_tag}
                            </div>
                          </div>
                          <span className="text-[11px] font-mono tracking-wider opacity-75 shrink-0">
                            {r.code}
                          </span>
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            ) : (
              <div className="space-y-3">
                <div className="p-3.5 rounded-2xl bg-slate-900/6 dark:bg-white/[0.06] border border-slate-900/10 dark:border-white/[0.08] flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <div className="text-[11px] text-slate-900/55 dark:text-white/55 truncate">
                      {roomSnapshot.room.room_name}
                    </div>
                    <div className="text-[18px] font-bold tracking-widest">
                      {roomSnapshot.room.code}
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <span className="inline-flex items-center gap-1 text-[12px] text-slate-900/70 dark:text-white/75">
                      <Users className="w-3.5 h-3.5" aria-hidden="true" />
                      {roomSnapshot.members.length}
                    </span>
                    <button
                      type="button"
                      onClick={() => void onSyncRoomPlayback()}
                      disabled={!activeTrack}
                      className="h-8 px-3 rounded-full bg-slate-900 text-white dark:bg-white dark:text-black text-[11px] font-semibold disabled:opacity-40 cursor-pointer"
                    >
                      Sinkronkan Lagu
                    </button>
                    <button
                      type="button"
                      onClick={onLeaveRoom}
                      className="h-8 px-3 rounded-full bg-slate-900/10 dark:bg-white/[0.1] text-[11px] font-medium cursor-pointer"
                    >
                      Keluar
                    </button>
                  </div>
                </div>

                <div className="h-44 overflow-y-auto rounded-2xl bg-slate-900/5 dark:bg-black/25 border border-slate-900/8 dark:border-white/[0.06] p-3 space-y-2">
                  {roomSnapshot.chatFeed.length === 0 ? (
                    <p className="text-[12px] text-slate-900/45 dark:text-white/45 text-center pt-14">
                      Belum ada pesan di ruang ini.
                    </p>
                  ) : (
                    roomSnapshot.chatFeed.map((msg) => (
                      <div key={msg.id} className="text-[12px]">
                        <span className="font-semibold mr-1.5">{msg.senderName}:</span>
                        <span className="text-slate-900/80 dark:text-white/80">{msg.text}</span>
                      </div>
                    ))
                  )}
                </div>

                <form
                  onSubmit={(e) => void handleSendRoomChat(e)}
                  className="flex items-center gap-2"
                >
                  <input
                    type="text"
                    value={chatText}
                    onChange={(e) => setChatText(e.target.value)}
                    placeholder="Kirim pesan ke Twin Room..."
                    aria-label="Pesan Twin Room"
                    className="flex-1 h-9 px-3.5 rounded-full bg-slate-900/6 dark:bg-white/[0.06] border border-slate-900/10 dark:border-white/[0.1] text-[12px] focus:outline-none"
                  />
                  <button
                    type="submit"
                    aria-label="Kirim pesan"
                    className="w-9 h-9 rounded-full bg-slate-900 text-white dark:bg-white dark:text-black flex items-center justify-center cursor-pointer"
                  >
                    <Send className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                </form>
              </div>
            )}
          </div>
        ) : (
          <div className="space-y-4">
            <p className="text-[12px] text-slate-900/60 dark:text-white/60">
              Zero-Paste Playlist Sync mencocokkan metadata lagu dalam toleransi &lt;15 detik tanpa duplikasi serta melindungi lagu unmatched.
            </p>

            <div className="space-y-2">
              <label className="block text-[12px] font-medium text-slate-900/75 dark:text-white/75">
                Platform Sumber
              </label>
              <div className="grid grid-cols-2 gap-2">
                {(['spotify', 'ytmusic'] as const).map((plat) => (
                  <button
                    key={plat}
                    type="button"
                    onClick={() => setSyncPlatform(plat)}
                    className={`h-9 rounded-2xl border text-[12px] font-medium cursor-pointer transition-colors ${
                      syncPlatform === plat
                        ? 'bg-slate-900 text-white border-slate-900 dark:bg-white dark:text-black dark:border-white'
                        : 'bg-slate-900/5 dark:bg-white/[0.05] border-slate-900/10 dark:border-white/[0.1]'
                    }`}
                  >
                    {plat === 'spotify' ? 'Spotify OAuth' : 'YouTube Music OAuth'}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-2">
              <label className="block text-[12px] font-medium text-slate-900/75 dark:text-white/75">
                Playlist Tujuan
              </label>
              <select
                value={selectedPlaylistId}
                onChange={(e) => setSelectedPlaylistId(e.target.value)}
                aria-label="Pilih playlist untuk disinkronkan"
                className="w-full h-10 px-3 rounded-2xl bg-slate-900/6 dark:bg-white/[0.08] border border-slate-900/10 dark:border-white/[0.1] text-[13px] focus:outline-none"
              >
                {playlists.map((pl) => (
                  <option key={pl.id} value={pl.id} className="bg-[#16161a] text-white">
                    {pl.name} ({pl.tracks.length} lagu)
                  </option>
                ))}
              </select>
            </div>

            <button
              type="button"
              onClick={handleRunSync}
              disabled={!selectedPlaylistId}
              className="w-full h-10 rounded-2xl bg-slate-900 text-white dark:bg-white dark:text-black text-[13px] font-semibold inline-flex items-center justify-center gap-2 hover:opacity-90 disabled:opacity-45 cursor-pointer"
            >
              <RefreshCw className="w-4 h-4" aria-hidden="true" />
              <span>Jalankan Sinkronisasi Sekarang</span>
            </button>

            {syncStatus && (
              <div className="p-3 rounded-2xl bg-slate-900/6 dark:bg-white/[0.07] border border-slate-900/10 dark:border-white/[0.1] text-[12px] flex items-center gap-2">
                <Check className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>{syncStatus}</span>
              </div>
            )}
          </div>
        )}
      </motion.div>
    </motion.div>
  );
}

export type { PlaylistMetadata };
