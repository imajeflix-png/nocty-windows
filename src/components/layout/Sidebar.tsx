import { motion } from 'framer-motion';
import {
  Disc3,
  Heart,
  Home,
  Library,
  ListMusic,
  Plus,
  Search,
  Settings,
  SlidersHorizontal,
  User,
  Users,
} from 'lucide-react';
import type { DesktopPlaylist, DesktopRoute } from '../../types/navigation';
import { CoverArtwork } from '../common/CoverArtwork';
import { APPLE_SPRING } from '../common/MotionPrimitives';

interface SidebarProps {
  activeRoute: DesktopRoute;
  isSearchTyping: boolean;
  isCompactWindow?: boolean;
  likedCount: number;
  playlists: DesktopPlaylist[];
  hasActiveTwinRoom: boolean;
  accountName: string;
  onNavigate: (route: DesktopRoute) => void;
  onCreatePlaylist: () => void;
  onOpenAppearance: () => void;
  onOpenSettings: () => void;
  onOpenTwinRoom: () => void;
  onOpenAccount: () => void;
}

export function Sidebar({
  activeRoute,
  isSearchTyping,
  isCompactWindow = false,
  likedCount,
  playlists,
  hasActiveTwinRoom,
  accountName,
  onNavigate,
  onCreatePlaylist,
  onOpenAppearance,
  onOpenSettings,
  onOpenTwinRoom,
  onOpenAccount,
}: SidebarProps) {
  const effectiveKind = isSearchTyping ? 'search' : activeRoute.kind;

  const navItems: Array<{ kind: 'home' | 'search' | 'library'; label: string; icon: typeof Home }> = [
    { kind: 'home', label: 'Home', icon: Home },
    { kind: 'search', label: 'Search', icon: Search },
    { kind: 'library', label: 'Library', icon: Library },
  ];

  return (
    <aside
      aria-label="Navigasi Sidebar"
      className={`${isCompactWindow ? 'bg-black/28 backdrop-blur-xl border border-white/15 rounded-3xl' : 'nocty-glass-panel !bg-black/28 rounded-[24px]'} w-[240px] shrink-0 flex flex-col overflow-hidden text-slate-900 dark:text-white`}
    >
      {/* Minimalist NOCTY Logo */}
      <div className="px-5 pt-5 pb-3.5 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2.5">
          <div className="w-7 h-7 rounded-full bg-slate-900 text-white dark:bg-white dark:text-black flex items-center justify-center shrink-0 shadow-sm">
            <Disc3 className="w-4 h-4" aria-hidden="true" />
          </div>
          <span className="text-[15px] font-bold tracking-tight">NOCTY</span>
        </div>

        <button
          type="button"
          onClick={onOpenAppearance}
          aria-label="Pengaturan Tampilan Kaca"
          title="Tampilan Kaca"
          className="w-7 h-7 rounded-full flex items-center justify-center text-slate-900/55 hover:text-slate-900 hover:bg-slate-900/8 dark:text-white/55 dark:hover:text-white dark:hover:bg-white/[0.1] transition-colors cursor-pointer"
        >
          <SlidersHorizontal className="w-3.5 h-3.5" aria-hidden="true" />
        </button>
      </div>

      {/* Main Navigation */}
      <nav aria-label="Menu Utama" className="px-2.5 space-y-1">
        {navItems.map((item) => {
          const Icon = item.icon;
          const active = effectiveKind === item.kind;
          return (
            <button
              key={item.kind}
              type="button"
              onClick={() => onNavigate({ kind: item.kind })}
              className={`relative w-full h-10 px-3.5 rounded-full flex items-center gap-3 text-[13px] font-medium transition-colors cursor-pointer ${
                active
                  ? 'text-slate-900 dark:text-white'
                  : 'text-slate-900/60 hover:text-slate-900 hover:bg-slate-900/6 dark:text-white/60 dark:hover:text-white dark:hover:bg-white/[0.06]'
              }`}
            >
              {active && (
                <motion.span
                  layoutId="sidebar-active-pill"
                  transition={APPLE_SPRING}
                  className="absolute inset-0 rounded-full bg-slate-900/10 dark:bg-white/[0.12] shadow-[inset_0_1px_0_rgba(255,255,255,0.22)]"
                />
              )}
              <Icon className="relative z-10 w-[17px] h-[17px] shrink-0" aria-hidden="true" />
              <span className="relative z-10 truncate">{item.label}</span>
            </button>
          );
        })}
      </nav>

      <div className="h-px bg-slate-900/8 dark:bg-white/[0.06] mx-5 my-3 shrink-0" />

      {/* Liked Songs & Playlists Header */}
      <div className="px-5 pb-1.5 flex items-center justify-between">
        <span className="text-[12px] font-medium text-slate-900/45 dark:text-white/45">
          Playlists
        </span>
        <button
          type="button"
          onClick={onCreatePlaylist}
          aria-label="Buat playlist baru"
          title="Buat playlist baru"
          className="w-6 h-6 rounded-full flex items-center justify-center text-slate-900/50 hover:text-slate-900 hover:bg-slate-900/8 dark:text-white/50 dark:hover:text-white dark:hover:bg-white/[0.1] transition-colors cursor-pointer"
        >
          <Plus className="w-3.5 h-3.5" aria-hidden="true" />
        </button>
      </div>

      {/* Liked Songs + Playlists List */}
      <div className="flex-1 overflow-y-auto px-2.5 pb-3 space-y-1">
        <button
          type="button"
          onClick={() => onNavigate({ kind: 'liked' })}
          className={`relative w-full p-2 rounded-full flex items-center gap-3 text-left transition-colors cursor-pointer ${
            effectiveKind === 'liked'
              ? 'text-slate-900 dark:text-white'
              : 'text-slate-900/75 hover:text-slate-900 hover:bg-slate-900/6 dark:text-white/75 dark:hover:text-white dark:hover:bg-white/[0.06]'
          }`}
        >
          {effectiveKind === 'liked' && (
            <motion.span
              layoutId="sidebar-active-pill"
              transition={APPLE_SPRING}
              className="absolute inset-0 rounded-full bg-slate-900/10 dark:bg-white/[0.12] shadow-[inset_0_1px_0_rgba(255,255,255,0.22)]"
            />
          )}
          <div className="relative z-10 w-9 h-9 rounded-full bg-slate-900/10 dark:bg-white/[0.12] flex items-center justify-center shrink-0">
            <Heart
              className="w-4 h-4 text-slate-900 fill-slate-900 dark:text-white dark:fill-white"
              aria-hidden="true"
            />
          </div>
          <div className="relative z-10 min-w-0 flex-1 pr-2">
            <div className="text-[13px] font-medium truncate">Liked Songs</div>
            <div className="text-[11px] text-slate-900/45 dark:text-white/45 tabular-nums">
              {likedCount} lagu
            </div>
          </div>
        </button>

        {playlists.map((playlist) => {
          const active =
            effectiveKind === 'playlist' &&
            activeRoute.kind === 'playlist' &&
            activeRoute.playlistId === playlist.id;
          const cover = playlist.tracks[0]?.coverUrl ?? '';

          return (
            <button
              key={playlist.id}
              type="button"
              onClick={() => onNavigate({ kind: 'playlist', playlistId: playlist.id })}
              className={`relative w-full p-2 rounded-full flex items-center gap-3 text-left transition-colors cursor-pointer ${
                active
                  ? 'text-slate-900 dark:text-white'
                  : 'text-slate-900/75 hover:text-slate-900 hover:bg-slate-900/6 dark:text-white/75 dark:hover:text-white dark:hover:bg-white/[0.06]'
              }`}
            >
              {active && (
                <motion.span
                  layoutId="sidebar-active-pill"
                  transition={APPLE_SPRING}
                  className="absolute inset-0 rounded-full bg-slate-900/10 dark:bg-white/[0.12] shadow-[inset_0_1px_0_rgba(255,255,255,0.22)]"
                />
              )}
              {cover ? (
                <CoverArtwork
                  src={cover}
                  alt={playlist.name}
                  className="relative z-10 w-9 h-9"
                  roundedClassName="rounded-full"
                />
              ) : (
                <div className="relative z-10 w-9 h-9 rounded-full bg-slate-900/6 dark:bg-white/[0.06] flex items-center justify-center shrink-0">
                  <ListMusic
                    className="w-4 h-4 text-slate-900/45 dark:text-white/45"
                    aria-hidden="true"
                  />
                </div>
              )}
              <div className="relative z-10 min-w-0 flex-1 pr-2">
                <div className="text-[13px] font-medium truncate">{playlist.name}</div>
                <div className="text-[11px] text-slate-900/45 dark:text-white/45 tabular-nums">
                  {playlist.tracks.length} lagu
                </div>
              </div>
            </button>
          );
        })}
      </div>

      {/* Subtle Frosted Account, Settings & Twin Room Footer Card */}
      <div className="p-2.5 shrink-0">
        <div className="w-full p-2 rounded-2xl bg-slate-900/5 dark:bg-white/[0.04] backdrop-blur-xl border border-slate-900/8 dark:border-white/[0.07] flex items-center gap-1.5">
          <button
            type="button"
            onClick={onOpenAccount}
            className="min-w-0 flex-1 p-0.5 rounded-xl flex items-center gap-2 text-left hover:opacity-85 transition-opacity cursor-pointer"
          >
            <div className="w-8 h-8 rounded-full bg-slate-900/10 dark:bg-white/[0.1] flex items-center justify-center shrink-0">
              <User className="w-4 h-4 text-slate-900/80 dark:text-white/80" aria-hidden="true" />
            </div>
            <div className="min-w-0 flex-1">
              <div className="text-[12px] font-semibold truncate">{accountName}</div>
              <div className="text-[11px] text-slate-900/45 dark:text-white/45 truncate">
                Akun &amp; Follow
              </div>
            </div>
          </button>

          <button
            type="button"
            onClick={onOpenTwinRoom}
            aria-label="Twin Room dan Sinkronisasi Playlist"
            title="Twin Room & Playlist Sync"
            className={`w-7 h-7 rounded-xl flex items-center justify-center shrink-0 transition-colors cursor-pointer ${
              hasActiveTwinRoom
                ? 'bg-slate-900 text-white dark:bg-white dark:text-black'
                : 'text-slate-900/55 hover:text-slate-900 hover:bg-slate-900/8 dark:text-white/60 dark:hover:text-white dark:hover:bg-white/[0.1]'
            }`}
          >
            <Users className="w-3.5 h-3.5" aria-hidden="true" />
          </button>

          <button
            type="button"
            onClick={onOpenSettings}
            aria-label="Pengaturan NOCTY dan Dynamic Island"
            title="Pengaturan"
            className="h-9 px-2.5 rounded-xl flex items-center gap-2 shrink-0 text-slate-900/70 hover:text-slate-900 hover:bg-slate-900/8 dark:text-white/70 dark:hover:text-white dark:hover:bg-white/[0.1] transition-colors cursor-pointer"
          >
            <Settings className="w-4 h-4" aria-hidden="true" />
            <span className="text-[12px] font-medium">Pengaturan</span>
          </button>
        </div>
      </div>
    </aside>
  );
}
