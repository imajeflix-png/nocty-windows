import { useEffect, useMemo, useRef } from 'react';
import { motion } from 'framer-motion';
import { LiquiGlass } from '@liqui-design/glass';
import {
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Download,
  Heart,
  Loader2,
  PanelRight,
  Pause,
  Play,
  Plus,
  RefreshCw,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { formatTime } from '../../lib/playerLogic';
import { groupAlbumReleases, type AlbumRelease } from '../../services/itunesSearch';
import type { LyricLine, Track } from '../../types/music';
import type { DesktopPlaylist, DesktopRoute } from '../../types/navigation';
import { CoverArtwork } from '../common/CoverArtwork';
import { AppearanceSettingsModal } from '../modals/AppearanceSettingsModal';
import type { DynamicIslandConfig } from '../../lib/dynamicIslandConfig';
import type { GlassConfig } from '../../lib/glassConfig';

interface MainViewProps {
  activeRoute: DesktopRoute;
  canGoBack: boolean;
  canGoForward: boolean;
  searchQuery: string;
  searchResults: Track[];
  isSearching: boolean;
  searchError: string | null;
  homeLoading: boolean;
  quickPicks: Track[];
  releases: AlbumRelease[];
  topTracks: Track[];
  playlists: DesktopPlaylist[];
  likedIds: Set<string>;
  likedTracks: Track[];
  offlineTracks: Track[];
  offlineIds: Set<string>;
  downloadProgressMap: Record<string, number>;
  activeTrack: Track | null;
  isPlaying: boolean;
  lyricLines: LyricLine[];
  activeLyricIndex: number;
  isLyricsLoading?: boolean;
  isLyricsSynced?: boolean;
  activeMood?: string | null;
  rightPanelOpen: boolean;
  isCompactWindow?: boolean;
  glassConfig?: GlassConfig;
  dynamicIslandConfig?: DynamicIslandConfig;
  onGlassConfigChange?: (next: GlassConfig) => void;
  onDynamicIslandChange?: (next: DynamicIslandConfig) => void;
  accountName?: string;
  accountMode?: string;
  onOpenAccount?: () => void;
  onOpenSync?: () => void;
  onGoBack: () => void;
  onGoForward: () => void;
  onSearchChange: (q: string) => void;
  onRetrySearch: () => void;
  onSelectMood: (moodLabel: string, moodQuery: string) => void;
  onNavigate: (route: DesktopRoute) => void;
  onToggleRightPanel: () => void;
  onPlayTrack: (track: Track, queueContext?: Track[]) => void;
  onTogglePlay: () => void;
  onToggleLike: (trackId: string) => void;
  onToggleOffline: (track: Track) => void;
  onSeekToLyric: (line: LyricLine) => void;
  onAddTrackToPlaylist: (playlistId: string, track: Track) => void;
  onRemoveTrackFromPlaylist: (playlistId: string, trackId: string) => void;
  onOpenPlaylistSync: () => void;
}

const MOOD_CHIPS: ReadonlyArray<{ label: string; query: string }> = [
  { label: 'Santai', query: 'santai chill akustik' },
  { label: 'Fokus', query: 'fokus belajar instrumental lofi' },
  { label: 'Galau', query: 'galau malam indonesia' },
  { label: 'Energi', query: 'energi gym upbeat pop' },
  { label: 'Malam', query: 'lagu malam indie tenang' },
  { label: 'Indie', query: 'indie indonesia hits' },
];

const DISCOVERY_ARTISTS = [
  'Hindia',
  'Tulus',
  'Nadin Amizah',
  'Bernadya',
  'Pamungkas',
  'Reality Club',
  'NIKI',
  'LANY',
] as const;

export function MainView({
  activeRoute,
  canGoBack,
  canGoForward,
  searchQuery,
  searchResults,
  isSearching,
  searchError,
  homeLoading,
  quickPicks,
  releases,
  topTracks,
  playlists,
  likedIds,
  likedTracks,
  offlineTracks,
  offlineIds,
  downloadProgressMap,
  activeTrack,
  isPlaying,
  lyricLines,
  activeLyricIndex,
  isLyricsLoading = false,
  isLyricsSynced = true,
  activeMood = null,
  rightPanelOpen,
  isCompactWindow = false,
  glassConfig,
  dynamicIslandConfig,
  onGlassConfigChange,
  onDynamicIslandChange,
  accountName,
  accountMode,
  onOpenAccount,
  onOpenSync,
  onGoBack,
  onGoForward,
  onSearchChange,
  onRetrySearch,
  onSelectMood,
  onNavigate,
  onToggleRightPanel,
  onPlayTrack,
  onTogglePlay,
  onToggleLike,
  onToggleOffline,
  onSeekToLyric,
  onAddTrackToPlaylist,
  onRemoveTrackFromPlaylist,
  onOpenPlaylistSync,
}: MainViewProps) {
  const isTypingSearch = searchQuery.trim().length > 0;
  const defaultPlaylistId = playlists[0]?.id;
  const activeLyricsRowRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    if (activeRoute.kind === 'lyrics' && isLyricsSynced && activeLyricIndex >= 0) {
      activeLyricsRowRef.current?.scrollIntoView({
        behavior: 'smooth',
        block: 'center',
      });
    }
  }, [activeRoute.kind, activeLyricIndex, isLyricsSynced]);

  const searchAlbums = useMemo(() => groupAlbumReleases(searchResults).slice(0, 6), [searchResults]);
  const searchArtists = useMemo(() => {
    const seen = new Set<string>();
    const out: Array<{ name: string; coverUrl: string }> = [];
    for (const t of searchResults) {
      const key = t.artist.toLowerCase();
      if (!seen.has(key)) {
        seen.add(key);
        out.push({ name: t.artist, coverUrl: t.coverUrl });
      }
      if (out.length >= 6) break;
    }
    return out;
  }, [searchResults]);

  const renderMoodChips = () => (
    <div
      role="group"
      aria-label="Filter Mood dan Genre"
      className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-1"
    >
      {MOOD_CHIPS.map((chip) => {
        const selected = activeMood === chip.label;
        return (
          <button
            key={chip.label}
            type="button"
            aria-pressed={selected}
            onClick={() => onSelectMood(chip.label, chip.query)}
            className={`h-8 px-4 rounded-full text-[12px] font-medium shrink-0 border transition-colors cursor-pointer ${
              selected
                ? 'bg-slate-900 text-white border-slate-900 dark:bg-white dark:text-black dark:border-white'
                : 'bg-slate-900/5 hover:bg-slate-900/10 border-slate-900/10 text-slate-900/75 dark:bg-white/[0.06] dark:hover:bg-white/[0.12] dark:border-white/[0.08] dark:text-white/80'
            }`}
          >
            {chip.label}
          </button>
        );
      })}
    </div>
  );

  const renderTrackRow = (
    track: Track,
    index: number,
    queueContext: Track[],
    removablePlaylistId?: string
  ) => {
    const isCurrent = activeTrack?.id === track.id;
    const isCurrentPlaying = isCurrent && isPlaying;
    const isLiked = likedIds.has(track.id);
    const isOffline = offlineIds.has(track.id);
    const progressPct = downloadProgressMap[track.id];
    const isDownloading = typeof progressPct === 'number' && progressPct > 0 && progressPct < 100;

    return (
      <div
        key={track.id}
        onClick={() => (isCurrent ? onTogglePlay() : onPlayTrack(track, queueContext))}
        className={`group h-14 px-3 rounded-xl flex items-center gap-3.5 transition-colors cursor-pointer ${
          isCurrent
            ? 'bg-slate-900/10 dark:bg-white/[0.09]'
            : 'hover:bg-slate-900/6 dark:hover:bg-white/[0.07]'
        }`}
      >
        {/* Index / Hover Play */}
        <div className="w-6 shrink-0 flex items-center justify-center">
          <span
            className={`text-[12px] tabular-nums group-hover:hidden ${
              isCurrent
                ? 'text-slate-900 dark:text-white font-semibold'
                : 'text-slate-900/40 dark:text-white/40'
            }`}
          >
            {index + 1}
          </span>
          <span className="hidden group-hover:flex items-center justify-center text-slate-900 dark:text-white">
            {isCurrentPlaying ? (
              <Pause className="w-3.5 h-3.5 fill-current" aria-hidden="true" />
            ) : (
              <Play className="w-3.5 h-3.5 fill-current" aria-hidden="true" />
            )}
          </span>
        </div>

        {/* Cover */}
        <CoverArtwork
          src={track.coverUrl}
          alt={track.title}
          className="w-10 h-10"
          roundedClassName="rounded-lg"
        />

        {/* Title & Artist */}
        <div className="min-w-0 flex-1">
          <div className="text-[13px] font-medium truncate">{track.title}</div>
          <div className="text-[12px] text-slate-900/50 dark:text-white/50 truncate">
            {track.artist}
          </div>
        </div>

        {/* Album */}
        <div className="hidden md:block w-[26%] min-w-0 text-[12px] text-slate-900/45 dark:text-white/45 truncate">
          {track.album || 'Single'}
        </div>

        {/* Actions */}
        <div
          className="flex items-center gap-1 shrink-0"
          onClick={(e) => e.stopPropagation()}
        >
          <button
            type="button"
            onClick={() => onToggleOffline(track)}
            aria-label={isOffline ? `Hapus offline ${track.title}` : `Simpan offline ${track.title}`}
            title={isOffline ? 'Tersimpan Offline (klik untuk hapus)' : 'Simpan Offline'}
            className={`w-7 h-7 rounded-full flex items-center justify-center transition-opacity cursor-pointer ${
              isOffline || isDownloading
                ? 'opacity-100 text-slate-900 dark:text-white'
                : 'opacity-0 group-hover:opacity-100 text-slate-900/45 hover:text-slate-900 dark:text-white/45 dark:hover:text-white'
            }`}
          >
            {isDownloading ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
            ) : isOffline ? (
              <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
            ) : (
              <Download className="w-3.5 h-3.5" aria-hidden="true" />
            )}
          </button>

          <button
            type="button"
            onClick={() => onToggleLike(track.id)}
            aria-label={isLiked ? `Hapus suka ${track.title}` : `Sukai ${track.title}`}
            aria-pressed={isLiked}
            className={`w-7 h-7 rounded-full flex items-center justify-center transition-opacity cursor-pointer ${
              isLiked
                ? 'opacity-100 text-slate-900 dark:text-white'
                : 'opacity-0 group-hover:opacity-100 text-slate-900/45 hover:text-slate-900 dark:text-white/50 dark:hover:text-white'
            }`}
          >
            <Heart
              className={`w-3.5 h-3.5 ${
                isLiked ? 'fill-slate-900 text-slate-900 dark:fill-white dark:text-white' : ''
              }`}
              aria-hidden="true"
            />
          </button>

          {removablePlaylistId ? (
            <button
              type="button"
              onClick={() => onRemoveTrackFromPlaylist(removablePlaylistId, track.id)}
              aria-label={`Hapus ${track.title} dari playlist`}
              className="w-7 h-7 rounded-full flex items-center justify-center opacity-0 group-hover:opacity-100 text-slate-900/45 hover:text-slate-900 dark:text-white/45 dark:hover:text-white transition-opacity cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          ) : (
            defaultPlaylistId && (
              <button
                type="button"
                onClick={() => onAddTrackToPlaylist(defaultPlaylistId, track)}
                aria-label={`Tambah ${track.title} ke ${playlists[0]?.name}`}
                title={`Tambah ke ${playlists[0]?.name}`}
                className="w-7 h-7 rounded-full flex items-center justify-center opacity-0 group-hover:opacity-100 text-slate-900/45 hover:text-slate-900 dark:text-white/45 dark:hover:text-white transition-opacity cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            )
          )}
        </div>

        {/* Duration */}
        <span className="w-11 text-right text-[12px] text-slate-900/45 dark:text-white/45 tabular-nums shrink-0">
          {formatTime(track.durationSec)}
        </span>
      </div>
    );
  };

  const renderSearchResults = () => {
    const topResult = searchResults[0];
    return (
      <section aria-label="Hasil Pencarian" className="space-y-6">
        <div className="flex items-baseline justify-between">
          <h1 className="text-xl font-bold tracking-tight">
            Hasil untuk &ldquo;{searchQuery.trim()}&rdquo;
          </h1>
          {!isSearching && !searchError && (
            <span className="text-[12px] text-slate-900/45 dark:text-white/45 tabular-nums">
              {searchResults.length} lagu
            </span>
          )}
        </div>

        {renderMoodChips()}

        {isSearching ? (
          <div className="space-y-2" aria-label="Memuat hasil pencarian">
            {Array.from({ length: 6 }).map((_, idx) => (
              <div
                key={idx}
                className="h-14 rounded-xl bg-slate-900/6 dark:bg-white/[0.04] animate-pulse"
              />
            ))}
          </div>
        ) : searchError ? (
          <div className="py-12 text-center space-y-3">
            <p className="text-[13px] text-slate-900/60 dark:text-white/60">{searchError}</p>
            <button
              type="button"
              onClick={onRetrySearch}
              className="h-8 px-4 rounded-full bg-slate-900 text-white dark:bg-white dark:text-black text-[12px] font-semibold hover:opacity-90 transition-opacity cursor-pointer"
            >
              Coba Lagi
            </button>
          </div>
        ) : searchResults.length === 0 ? (
          <div className="py-16 text-center space-y-1.5">
            <p className="text-[14px] font-medium opacity-85">Lagu tidak ditemukan</p>
            <p className="text-[12px] text-slate-900/45 dark:text-white/45">
              Coba kata kunci lain seperti Hindia, Tulus, atau suasana seperti &ldquo;galau malam&rdquo;.
            </p>
          </div>
        ) : (
          <div className="space-y-7">
            {/* Top Result + Tracks */}
            <div className="grid grid-cols-1 lg:grid-cols-5 gap-5">
              {topResult && (
                <div className="lg:col-span-2 space-y-2.5">
                  <h2 className="text-[15px] font-semibold tracking-tight">Top Result</h2>
                  <button
                    type="button"
                    onClick={() => onPlayTrack(topResult, searchResults)}
                    className="group relative w-full p-4 rounded-2xl bg-slate-900/6 hover:bg-slate-900/12 border border-slate-900/8 dark:bg-white/[0.05] dark:hover:bg-white/[0.1] dark:border-white/[0.08] text-left transition-colors cursor-pointer space-y-3 overflow-hidden"
                  >
                    <CoverArtwork
                      src={topResult.coverUrl}
                      alt={topResult.title}
                      className="w-24 h-24 shadow-lg"
                      roundedClassName="rounded-xl"
                    />
                    <div className="min-w-0 pr-10">
                      <div className="text-[18px] font-bold tracking-tight truncate">
                        {topResult.title}
                      </div>
                      <div className="text-[13px] text-slate-900/60 dark:text-white/60 truncate mt-0.5">
                        {topResult.artist}
                        {topResult.album ? ` · ${topResult.album}` : ''}
                      </div>
                    </div>
                    <span className="absolute right-4 bottom-4 w-10 h-10 rounded-full bg-slate-900 text-white dark:bg-white dark:text-black flex items-center justify-center shadow-lg transition-transform group-hover:scale-105">
                      <Play className="w-4 h-4 fill-current ml-0.5" aria-hidden="true" />
                    </span>
                  </button>
                </div>
              )}

              <div className="lg:col-span-3 space-y-2">
                <h2 className="text-[15px] font-semibold tracking-tight">Tracks</h2>
                <div className="space-y-0.5">
                  {searchResults.slice(0, 5).map((track, idx) => renderTrackRow(track, idx, searchResults))}
                </div>
              </div>
            </div>

            {/* Albums & Artists */}
            {(searchAlbums.length > 0 || searchArtists.length > 0) && (
              <div className="space-y-4">
                <h2 className="text-[15px] font-semibold tracking-tight">Albums &amp; Artists</h2>
                <div className="flex gap-3 overflow-x-auto pb-1 no-scrollbar">
                  {searchArtists.map((artist) => (
                    <button
                      key={artist.name}
                      type="button"
                      onClick={() => onSearchChange(artist.name)}
                      className="shrink-0 w-[108px] p-2.5 rounded-2xl bg-slate-900/5 hover:bg-slate-900/10 border border-slate-900/8 dark:bg-white/[0.04] dark:hover:bg-white/[0.09] dark:border-white/[0.06] flex flex-col items-center gap-2 transition-colors cursor-pointer"
                    >
                      <CoverArtwork
                        src={artist.coverUrl}
                        alt={artist.name}
                        className="w-16 h-16"
                        roundedClassName="rounded-full"
                      />
                      <span className="text-[12px] font-medium truncate w-full text-center">
                        {artist.name}
                      </span>
                    </button>
                  ))}
                  {searchAlbums.slice(0, 4).map((album) => (
                    <button
                      key={album.id}
                      type="button"
                      onClick={() =>
                        onNavigate({
                          kind: 'album',
                          albumId: album.id,
                          title: album.title,
                          artist: album.artist,
                          coverUrl: album.coverUrl,
                          releaseYear: album.releaseYear,
                          tracks: album.tracks,
                        })
                      }
                      className="shrink-0 w-[124px] p-2.5 rounded-2xl bg-slate-900/5 hover:bg-slate-900/10 border border-slate-900/8 dark:bg-white/[0.04] dark:hover:bg-white/[0.09] dark:border-white/[0.06] text-left transition-colors cursor-pointer space-y-2"
                    >
                      <CoverArtwork
                        src={album.coverUrl}
                        alt={album.title}
                        className="w-full aspect-square"
                        roundedClassName="rounded-xl"
                      />
                      <div className="min-w-0">
                        <div className="text-[12px] font-semibold truncate">{album.title}</div>
                        <div className="text-[11px] text-slate-900/50 dark:text-white/50 truncate">
                          {album.artist}
                        </div>
                      </div>
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* Remaining Tracks */}
            {searchResults.length > 5 && (
              <div className="space-y-1">
                {searchResults.slice(5).map((track, idx) => renderTrackRow(track, idx + 5, searchResults))}
              </div>
            )}
          </div>
        )}
      </section>
    );
  };

  const renderHome = () => (
    <div className="space-y-7">
      {renderMoodChips()}

      {/* Quick Picks 2-Column Clean Grid */}
      <section aria-label="Quick Picks">
        <h1 className="text-[22px] font-bold tracking-tight mb-4">Quick Picks</h1>
        {homeLoading && quickPicks.length === 0 ? (
          <div className="grid grid-cols-2 gap-2.5">
            {Array.from({ length: 6 }).map((_, idx) => (
              <div
                key={idx}
                className="h-14 rounded-2xl bg-slate-900/6 dark:bg-white/[0.05] animate-pulse"
              />
            ))}
          </div>
        ) : (
          <div className="grid grid-cols-2 gap-2.5">
            {quickPicks.slice(0, 6).map((track) => {
              const isCurrent = activeTrack?.id === track.id;
              const isCurrentPlaying = isCurrent && isPlaying;
              return (
                <motion.button
                  key={track.id}
                  type="button"
                  whileHover={{ scale: 1.01 }}
                  whileTap={{ scale: 0.99 }}
                  onClick={() => (isCurrent ? onTogglePlay() : onPlayTrack(track, topTracks))}
                  className="group relative h-14 rounded-2xl bg-slate-900/5 hover:bg-slate-900/10 border border-slate-900/8 dark:bg-white/[0.05] dark:hover:bg-white/[0.11] dark:border-white/[0.06] flex items-center gap-3 p-1.5 pr-3 overflow-hidden text-left transition-colors cursor-pointer"
                >
                  {track.coverUrl && (
                    <img
                      src={track.coverUrl}
                      alt=""
                      aria-hidden="true"
                      referrerPolicy="no-referrer"
                      className="absolute -left-2 top-0 w-24 h-24 object-cover scale-95 blur-2xl opacity-20 pointer-events-none"
                    />
                  )}
                  <div className="relative z-10 shrink-0">
                    <CoverArtwork
                      src={track.coverUrl}
                      alt={track.title}
                      className="w-11 h-11"
                      roundedClassName="rounded-xl"
                    />
                  </div>
                  <div className="relative z-10 min-w-0 flex-1">
                    <div className="text-[13px] font-semibold truncate">{track.title}</div>
                    <div className="text-[11px] text-slate-900/50 dark:text-white/50 truncate">
                      {track.artist}
                    </div>
                  </div>
                  <div
                    className={`relative z-10 w-8 h-8 rounded-full bg-slate-900 text-white dark:bg-white dark:text-black flex items-center justify-center shrink-0 shadow-md transition-opacity ${
                      isCurrentPlaying ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'
                    }`}
                  >
                    {isCurrentPlaying ? (
                      <Pause className="w-3.5 h-3.5 fill-current" aria-hidden="true" />
                    ) : (
                      <Play className="w-3.5 h-3.5 fill-current ml-0.5" aria-hidden="true" />
                    )}
                  </div>
                </motion.button>
              );
            })}
          </div>
        )}
      </section>

      {/* Albums / Releases Horizontal Row */}
      <section aria-label="Albums dan Rilisan">
        <h2 className="text-[17px] font-semibold tracking-tight mb-3">Albums &amp; Releases</h2>
        {homeLoading && releases.length === 0 ? (
          <div className="flex gap-3.5 overflow-hidden">
            {Array.from({ length: 6 }).map((_, idx) => (
              <div
                key={idx}
                className="w-[164px] h-[220px] shrink-0 rounded-2xl bg-slate-900/6 dark:bg-white/[0.04] animate-pulse"
              />
            ))}
          </div>
        ) : (
          <div className="flex gap-3.5 overflow-x-auto pb-2 no-scrollbar">
            {releases.map((album) => (
              <motion.div
                key={album.id}
                whileHover={{ y: -2 }}
                onClick={() =>
                  onNavigate({
                    kind: 'album',
                    albumId: album.id,
                    title: album.title,
                    artist: album.artist,
                    coverUrl: album.coverUrl,
                    releaseYear: album.releaseYear,
                    tracks: album.tracks,
                  })
                }
                className="group relative w-[166px] shrink-0 p-2.5 rounded-2xl bg-slate-900/5 hover:bg-slate-900/10 border border-slate-900/8 dark:bg-white/[0.04] dark:hover:bg-white/[0.08] dark:border-white/[0.06] transition-colors cursor-pointer overflow-hidden"
              >
                {album.coverUrl && (
                  <img
                    src={album.coverUrl}
                    alt=""
                    aria-hidden="true"
                    referrerPolicy="no-referrer"
                    className="absolute inset-x-2 top-2 h-36 object-cover scale-95 blur-2xl opacity-25 pointer-events-none rounded-xl"
                  />
                )}

                <div className="relative z-10 overflow-hidden rounded-xl">
                  <CoverArtwork
                    src={album.coverUrl}
                    alt={album.title}
                    className="w-full aspect-square"
                    roundedClassName="rounded-xl"
                  />
                  <div
                    aria-hidden="true"
                    className="card-bottom-blur pointer-events-none absolute inset-x-0 bottom-0 h-14"
                  />
                  <button
                    type="button"
                    aria-label={`Putar album ${album.title}`}
                    onClick={(e) => {
                      e.stopPropagation();
                      if (album.tracks[0]) {
                        onPlayTrack(album.tracks[0], album.tracks);
                      }
                    }}
                    className="absolute right-2 bottom-2 w-9 h-9 rounded-full bg-white text-black flex items-center justify-center shadow-lg opacity-0 translate-y-1 group-hover:opacity-100 group-hover:translate-y-0 transition-all cursor-pointer"
                  >
                    <Play className="w-4 h-4 fill-current ml-0.5" aria-hidden="true" />
                  </button>
                </div>

                <div className="relative z-10 mt-2.5 text-[13px] font-semibold truncate">
                  {album.title}
                </div>
                <div className="relative z-10 text-[12px] text-slate-900/50 dark:text-white/50 truncate">
                  {album.artist}
                  {album.releaseYear ? ` · ${album.releaseYear}` : ''}
                </div>
              </motion.div>
            ))}
          </div>
        )}
      </section>

      {/* Clean Song List */}
      <section aria-label="Daftar Lagu Pilihan">
        <h2 className="text-[17px] font-semibold tracking-tight mb-2">Top Tracks</h2>
        <div className="space-y-0.5">
          {topTracks.map((track, idx) => renderTrackRow(track, idx, topTracks))}
        </div>
      </section>
    </div>
  );

  const renderSearchLanding = () => (
    <section aria-label="Jelajahi Pencarian" className="space-y-5">
      <div>
        <h1 className="text-[22px] font-bold tracking-tight">Cari Musik</h1>
        <p className="text-[13px] text-slate-900/50 dark:text-white/50 mt-1">
          Ketik judul lagu, artis, album, atau pilih suasana mood untuk memutar langsung.
        </p>
      </div>

      {renderMoodChips()}

      <div className="grid grid-cols-4 gap-3">
        {DISCOVERY_ARTISTS.map((artist) => (
          <button
            key={artist}
            type="button"
            onClick={() => onSearchChange(artist)}
            className="h-14 px-4 rounded-2xl bg-slate-900/5 hover:bg-slate-900/10 border border-slate-900/8 dark:bg-white/[0.05] dark:hover:bg-white/[0.11] dark:border-white/[0.06] flex items-center justify-between text-left transition-colors cursor-pointer"
          >
            <span className="text-[13px] font-semibold truncate">{artist}</span>
            <Search
              className="w-3.5 h-3.5 text-slate-900/40 dark:text-white/40 shrink-0"
              aria-hidden="true"
            />
          </button>
        ))}
      </div>
    </section>
  );

  const renderLibrary = () => (
    <section aria-label="Koleksi Saya" className="space-y-6">
      <div className="flex items-center justify-between gap-3">
        <h1 className="text-[22px] font-bold tracking-tight">Your Library</h1>
        <button
          type="button"
          onClick={onOpenPlaylistSync}
          className="h-8 px-3.5 rounded-full bg-slate-900/6 hover:bg-slate-900/12 border border-slate-900/10 dark:bg-white/[0.07] dark:hover:bg-white/[0.13] dark:border-white/[0.1] text-[12px] font-medium inline-flex items-center gap-1.5 transition-colors cursor-pointer"
        >
          <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
          <span>Playlist Sync</span>
        </button>
      </div>

      <div className="grid grid-cols-3 gap-3.5">
        <button
          type="button"
          onClick={() => onNavigate({ kind: 'liked' })}
          className="relative p-4 rounded-2xl bg-slate-900/5 hover:bg-slate-900/10 border border-slate-900/8 dark:bg-white/[0.05] dark:hover:bg-white/[0.1] dark:border-white/[0.06] text-left transition-colors cursor-pointer space-y-2 overflow-hidden"
        >
          <div
            aria-hidden="true"
            className="card-bottom-blur pointer-events-none absolute inset-x-0 bottom-0 h-16"
          />
          <div className="relative z-10 w-11 h-11 rounded-xl bg-slate-900/10 dark:bg-white/[0.12] flex items-center justify-center">
            <Heart
              className="w-5 h-5 text-slate-900 fill-slate-900 dark:text-white dark:fill-white"
              aria-hidden="true"
            />
          </div>
          <div className="relative z-10 text-[14px] font-semibold">Liked Songs</div>
          <div className="relative z-10 text-[12px] text-slate-900/50 dark:text-white/50 tabular-nums">
            {likedTracks.length} lagu
          </div>
        </button>

        {playlists.map((pl) => {
          const coverUrl = pl.cover_url || pl.tracks[0]?.coverUrl || '';
          return (
            <button
              key={pl.id}
              type="button"
              onClick={() => onNavigate({ kind: 'playlist', playlistId: pl.id })}
              className="group relative p-4 rounded-2xl bg-slate-900/4 hover:bg-slate-900/9 border border-slate-900/8 dark:bg-white/[0.04] dark:hover:bg-white/[0.09] dark:border-white/[0.06] text-left transition-colors cursor-pointer space-y-2 overflow-hidden"
            >
              {coverUrl && (
                <img
                  src={coverUrl}
                  alt=""
                  aria-hidden="true"
                  referrerPolicy="no-referrer"
                  className="absolute inset-0 w-full h-full object-cover scale-105 blur-2xl opacity-20 pointer-events-none"
                />
              )}
              <div
                aria-hidden="true"
                className="card-bottom-blur pointer-events-none absolute inset-x-0 bottom-0 h-16"
              />
              <div className="relative z-10 w-11 h-11 rounded-xl overflow-hidden">
                <CoverArtwork
                  src={coverUrl}
                  alt={pl.name}
                  className="w-11 h-11"
                  roundedClassName="rounded-xl"
                />
                <div
                  aria-hidden="true"
                  className="card-bottom-blur pointer-events-none absolute inset-x-0 bottom-0 h-5"
                />
              </div>
              <div className="relative z-10 text-[14px] font-semibold truncate">{pl.name}</div>
              <div className="relative z-10 text-[12px] text-slate-900/50 dark:text-white/50 tabular-nums">
                {pl.tracks.length} lagu
              </div>
            </button>
          );
        })}
      </div>

      {/* Offline Saved Tracks Section */}
      <div className="space-y-2.5 pt-2">
        <div className="flex items-center justify-between">
          <h2 className="text-[16px] font-semibold tracking-tight">Lagu Tersimpan Offline</h2>
          <span className="text-[12px] text-slate-900/45 dark:text-white/45 tabular-nums">
            {offlineTracks.length} lagu
          </span>
        </div>
        {offlineTracks.length > 0 ? (
          <div className="space-y-0.5">
            {offlineTracks.map((track, idx) => renderTrackRow(track, idx, offlineTracks))}
          </div>
        ) : (
          <p className="text-[12px] text-slate-900/45 dark:text-white/45">
            Klik ikon unduh di baris lagu untuk menyimpannya di folder offline aplikasi.
          </p>
        )}
      </div>
    </section>
  );

  const renderCollectionDetail = (
    title: string,
    subtitle: string,
    coverUrl: string,
    tracks: Track[],
    removablePlaylistId?: string
  ) => (
    <section aria-label={title} className="space-y-6">
      <div className="flex items-end gap-5 pt-2">
        <div className="relative shrink-0">
          {coverUrl && (
            <img
              src={coverUrl}
              alt=""
              aria-hidden="true"
              referrerPolicy="no-referrer"
              className="absolute inset-0 w-full h-full object-cover scale-95 blur-2xl opacity-30 pointer-events-none"
            />
          )}
          {coverUrl ? (
            <div className="relative z-10">
              <CoverArtwork
                src={coverUrl}
                alt={title}
                className="w-36 h-36"
                roundedClassName="rounded-2xl"
              />
            </div>
          ) : (
            <div className="relative z-10 w-36 h-36 rounded-2xl bg-slate-900/8 dark:bg-white/[0.08] flex items-center justify-center">
              <Heart
                className="w-12 h-12 text-slate-900 fill-slate-900 dark:text-white dark:fill-white"
                aria-hidden="true"
              />
            </div>
          )}
        </div>

        <div className="min-w-0 space-y-2">
          <h1 className="text-3xl font-bold tracking-tight truncate">{title}</h1>
          <p className="text-[13px] text-slate-900/55 dark:text-white/55 tabular-nums">
            {subtitle}
          </p>
          <div className="flex items-center gap-2 pt-1">
            {tracks.length > 0 && (
              <button
                type="button"
                onClick={() => onPlayTrack(tracks[0], tracks)}
                className="h-9 px-5 rounded-full bg-slate-900 text-white dark:bg-white dark:text-black text-[13px] font-semibold inline-flex items-center gap-2 hover:scale-[1.02] transition-transform cursor-pointer"
              >
                <Play className="w-3.5 h-3.5 fill-current" aria-hidden="true" />
                <span>Putar</span>
              </button>
            )}
            {removablePlaylistId && (
              <button
                type="button"
                onClick={onOpenPlaylistSync}
                className="h-9 px-4 rounded-full bg-slate-900/8 hover:bg-slate-900/14 dark:bg-white/[0.08] dark:hover:bg-white/[0.14] text-[12px] font-medium inline-flex items-center gap-1.5 transition-colors cursor-pointer"
              >
                <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Sync</span>
              </button>
            )}
          </div>
        </div>
      </div>

      {tracks.length > 0 ? (
        <div className="space-y-0.5">
          {tracks.map((track, idx) =>
            renderTrackRow(track, idx, tracks, removablePlaylistId)
          )}
        </div>
      ) : (
        <div className="py-12 text-center text-[13px] text-slate-900/45 dark:text-white/45">
          Belum ada lagu di daftar ini. Klik ikon hati atau tambah lagu dari pencarian.
        </div>
      )}
    </section>
  );

  const renderFullLyrics = () => (
    <section aria-label="Lirik Lagu" className="max-w-2xl mx-auto py-8 space-y-6">
      {activeTrack ? (
        <>
          <div className="flex items-center gap-4">
            <CoverArtwork
              src={activeTrack.coverUrl}
              alt={activeTrack.title}
              className="w-14 h-14"
              roundedClassName="rounded-xl"
            />
            <div className="min-w-0">
              <h1 className="text-xl font-bold tracking-tight truncate">{activeTrack.title}</h1>
              <p className="text-[13px] text-slate-900/55 dark:text-white/55 truncate">
                {activeTrack.artist}
              </p>
            </div>
          </div>

          <div className="space-y-4 pt-2">
            {isLyricsLoading ? (
              <div className="flex items-center gap-2 text-[14px] text-slate-900/50 dark:text-white/50 py-8">
                <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                <span>Memuat lirik dari LRCLIB...</span>
              </div>
            ) : lyricLines.length > 0 ? (
              lyricLines.map((line, idx) => {
                const isActive = isLyricsSynced && idx === activeLyricIndex;
                if (!isLyricsSynced) {
                  return (
                    <p
                      key={`plain-${idx}`}
                      className="text-xl font-medium tracking-tight leading-snug text-slate-900/75 dark:text-white/75"
                    >
                      {line.text}
                    </p>
                  );
                }
                return (
                  <button
                    key={`${line.timeMs}-${idx}`}
                    ref={isActive ? activeLyricsRowRef : undefined}
                    type="button"
                    onClick={() => onSeekToLyric(line)}
                    className={`block w-full text-left text-2xl tracking-tight leading-snug transition-all cursor-pointer origin-left ${
                      isActive
                        ? 'text-slate-900 dark:text-white font-bold scale-[1.03]'
                        : 'text-slate-900/35 hover:text-slate-900/70 dark:text-white/40 dark:hover:text-white/75 font-semibold'
                    }`}
                  >
                    {line.text}
                  </button>
                );
              })
            ) : (
              <p className="text-[13px] text-slate-900/45 dark:text-white/45 py-8">
                Lirik belum tersedia untuk lagu ini.
              </p>
            )}
          </div>
        </>
      ) : (
        <p className="text-center text-[13px] text-slate-900/45 dark:text-white/45">
          Pilih lagu terlebih dahulu untuk menampilkan lirik.
        </p>
      )}
    </section>
  );

  const renderBody = () => {
    if (isTypingSearch) {
      return renderSearchResults();
    }

    switch (activeRoute.kind) {
      case 'settings':
        if (glassConfig && dynamicIslandConfig && onGlassConfigChange && onDynamicIslandChange) {
          return (
            <AppearanceSettingsModal
              variant="page"
              initialTab="general"
              config={glassConfig}
              dynamicIslandConfig={dynamicIslandConfig}
              onChange={onGlassConfigChange}
              onDynamicIslandChange={onDynamicIslandChange}
              accountName={accountName}
              accountMode={accountMode}
              onOpenAccount={onOpenAccount}
              onOpenSync={onOpenSync}
            />
          );
        }
        return null;
      case 'home':
        return renderHome();
      case 'search':
        return renderSearchLanding();
      case 'library':
        return renderLibrary();
      case 'liked':
        return renderCollectionDetail(
          'Liked Songs',
          `${likedTracks.length} lagu tersimpan`,
          likedTracks[0]?.coverUrl ?? '',
          likedTracks
        );
      case 'playlist': {
        const playlist = playlists.find((p) => p.id === activeRoute.playlistId) ?? playlists[0];
        if (!playlist) return renderLibrary();
        return renderCollectionDetail(
          playlist.name,
          `${playlist.tracks.length} lagu`,
          playlist.tracks[0]?.coverUrl ?? '',
          playlist.tracks,
          playlist.id
        );
      }
      case 'album':
        return renderCollectionDetail(
          activeRoute.title,
          `${activeRoute.artist}${activeRoute.releaseYear ? ` · ${activeRoute.releaseYear}` : ''} · ${activeRoute.tracks.length} lagu`,
          activeRoute.coverUrl,
          activeRoute.tracks
        );
      case 'lyrics':
        return renderFullLyrics();
      default:
        return renderHome();
    }
  };

  return (
    <main className={`${isCompactWindow ? 'bg-black/28 backdrop-blur-md border-0 rounded-[28px]' : 'nocty-glass-main !bg-black/28 rounded-[24px]'} flex-1 overflow-y-auto relative min-w-0 flex flex-col text-slate-900 dark:text-white`}>
      {/* Sticky Transparent Glass Header */}
      <header className="sticky top-0 z-20 h-14 px-5 flex items-center justify-between gap-4 bg-white/50 dark:bg-[#101012]/65 backdrop-blur-2xl shrink-0">
        <div className="flex items-center gap-3 flex-1 min-w-0">
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={onGoBack}
              disabled={!canGoBack}
              aria-label="Halaman sebelumnya"
              className="w-8 h-8 rounded-full bg-slate-900/6 dark:bg-white/[0.06] backdrop-blur-xl border border-slate-900/10 dark:border-white/[0.08] flex items-center justify-center text-slate-900/80 dark:text-white/80 hover:bg-slate-900/12 dark:hover:bg-white/[0.12] disabled:opacity-30 transition-colors cursor-pointer"
            >
              <ChevronLeft className="w-4 h-4" aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={onGoForward}
              disabled={!canGoForward}
              aria-label="Halaman berikutnya"
              className="w-8 h-8 rounded-full bg-slate-900/6 dark:bg-white/[0.06] backdrop-blur-xl border border-slate-900/10 dark:border-white/[0.08] flex items-center justify-center text-slate-900/80 dark:text-white/80 hover:bg-slate-900/12 dark:hover:bg-white/[0.12] disabled:opacity-30 transition-colors cursor-pointer"
            >
              <ChevronRight className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>

          {/* Glass Search Capsule */}
          <LiquiGlass
            material="frost"
            frost={0.08}
            corner="round"
            radius={9999}
            dispersion={0.05}
            className="w-full max-w-[360px] h-9 border border-white/30 shadow-[inset_0_1px_1px_rgba(255,255,255,0.55),inset_0_-1px_2px_rgba(255,255,255,0.18),0_20px_50px_rgba(0,0,0,0.4)]"
            contentClassName="h-full w-full rounded-full px-3.5 flex items-center gap-2.5"
          >
            {isSearching ? (
              <Loader2
                className="w-4 h-4 text-slate-900/60 dark:text-white/60 animate-spin shrink-0"
                aria-hidden="true"
              />
            ) : (
              <Search
                className="w-4 h-4 text-slate-900/50 dark:text-white/50 shrink-0"
                aria-hidden="true"
              />
            )}
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => onSearchChange(e.target.value)}
              placeholder="Cari lagu, artis, atau album..."
              aria-label="Cari lagu atau artis"
              className="w-full bg-transparent text-[13px] placeholder:text-slate-900/40 dark:placeholder:text-white/40 focus:outline-none [&::-webkit-search-cancel-button]:appearance-none"
            />
            {searchQuery.length > 0 && (
              <button
                type="button"
                onClick={() => onSearchChange('')}
                aria-label="Hapus pencarian"
                className="w-5 h-5 rounded-full flex items-center justify-center text-slate-900/55 hover:text-slate-900 dark:text-white/55 dark:hover:text-white transition-colors cursor-pointer shrink-0"
              >
                <X className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            )}
          </LiquiGlass>
        </div>

        <button
          type="button"
          onClick={onToggleRightPanel}
          aria-label={rightPanelOpen ? 'Sembunyikan panel kanan' : 'Tampilkan panel kanan'}
          aria-pressed={rightPanelOpen}
          className={`w-8 h-8 rounded-full backdrop-blur-xl border flex items-center justify-center transition-colors cursor-pointer shrink-0 ${
            rightPanelOpen
              ? 'text-slate-900 bg-slate-900/12 border-slate-900/18 dark:text-white dark:bg-white/[0.12] dark:border-white/[0.16]'
              : 'text-slate-900/60 bg-slate-900/6 border-slate-900/10 hover:text-slate-900 dark:text-white/60 dark:bg-white/[0.06] dark:border-white/[0.08] dark:hover:text-white'
          }`}
        >
          <PanelRight className="w-4 h-4" aria-hidden="true" />
        </button>
      </header>

      {/* Main content with enough bottom clearance for the floating player pill */}
      <div className="flex-1 px-6 pb-28 pt-20">{renderBody()}</div>
    </main>
  );
}
