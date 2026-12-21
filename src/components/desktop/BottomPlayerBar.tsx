import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { LiquiGlass } from '@liqui-design/glass';
import {
  Heart,
  ListMusic,
  Loader2,
  Maximize2,
  Mic2,
  Minimize2,
  Pause,
  Play,
  Repeat,
  Repeat1,
  Shuffle,
  SkipBack,
  SkipForward,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { formatTime, type RepeatMode } from '../../lib/playerLogic';
import type { PlaybackState, Track } from '../../types/music';
import { CoverArtwork } from '../common/CoverArtwork';
import {
  ARTWORK_GLOW_SPRING,
  ARTWORK_SPRING,
} from '../common/MotionPrimitives';

interface BottomPlayerBarProps {
  activeTrack: Track | null;
  playbackState: PlaybackState;
  currentTimeSec: number;
  durationSec: number;
  volume: number;
  isMuted: boolean;
  shuffle: boolean;
  repeatMode: RepeatMode;
  isLiked: boolean;
  isLyricsOpen: boolean;
  isRightPanelOpen: boolean;
  isMinimized: boolean;
  onToggleMinimize: () => void;
  onOpenImmersion: () => void;
  onTogglePlay: () => void;
  onPrev: () => void;
  onNext: () => void;
  onSeek: (sec: number) => void;
  onVolumeChange: (volume01: number) => void;
  onToggleMute: () => void;
  onToggleShuffle: () => void;
  onCycleRepeat: () => void;
  onToggleLike: () => void;
  onToggleLyrics: () => void;
  onToggleQueuePanel: () => void;
}

export function BottomPlayerBar({
  activeTrack,
  playbackState,
  currentTimeSec,
  durationSec,
  volume,
  isMuted,
  shuffle,
  repeatMode,
  isLiked,
  isLyricsOpen,
  isRightPanelOpen,
  isMinimized,
  onToggleMinimize,
  onOpenImmersion,
  onTogglePlay,
  onPrev,
  onNext,
  onSeek,
  onVolumeChange,
  onToggleMute,
  onToggleShuffle,
  onCycleRepeat,
  onToggleLike,
  onToggleLyrics,
  onToggleQueuePanel,
}: BottomPlayerBarProps) {
  const prefersReducedMotion = useReducedMotion();
  const isPlaying = playbackState === 'PLAYING';
  const isLoading = playbackState === 'RESOLVING' || playbackState === 'BUFFERING';
  const safeDuration = durationSec > 0 ? durationSec : activeTrack?.durationSec ?? 30;
  const clampedTime = Math.min(currentTimeSec, safeDuration);
  const progressPct =
    safeDuration > 0 ? Math.min(100, Math.max(0, (clampedTime / safeDuration) * 100)) : 0;
  const effectiveVolume = isMuted ? 0 : volume;
  const volumePct = Math.round(effectiveVolume * 100);

  return (
    <AnimatePresence mode="wait" initial={false}>
      {isMinimized ? (
        <LiquiGlass
          key="pill-minimized"
          aria-label="Pemutar Musik Ringkas"
          material="frost"
          corner="round"
          radius={9999}
          dispersion={0}
          frost={0.12}
          className="pointer-events-auto h-[54px] w-auto max-w-[min(360px,calc(100%-24px))] overflow-hidden border border-white/20 shadow-[inset_0_1px_0_rgba(255,255,255,0.32),0_16px_40px_rgba(0,0,0,0.5)]"
          contentClassName="h-full w-full rounded-full px-5 py-2.5 flex items-center gap-2.5"
        >
          <button
            type="button"
            onClick={onOpenImmersion}
            disabled={!activeTrack}
            aria-label="Buka layar penuh lagu"
            className="min-w-0 flex-1 flex items-center gap-2.5 text-left cursor-pointer disabled:cursor-default"
          >
            {activeTrack ? (
              <>
                <div className="relative shrink-0 w-8 h-8">
                  <motion.div
                    aria-hidden="true"
                    data-testid="pill-cover-glow-mini"
                    animate={
                      isPlaying && !prefersReducedMotion
                        ? { opacity: [0.42, 0.72, 0.42], scale: [0.95, 1.24, 0.95] }
                        : { opacity: isPlaying ? 0.55 : 0.3, scale: isPlaying ? 1.12 : 0.96 }
                    }
                    transition={
                      isPlaying && !prefersReducedMotion
                        ? { duration: 3.4, repeat: Infinity, ease: 'easeInOut' }
                        : ARTWORK_GLOW_SPRING
                    }
                    className="pointer-events-none absolute -inset-1 rounded-full blur-md"
                    style={{
                      background: activeTrack.coverUrl
                        ? `radial-gradient(circle, color-mix(in srgb, var(--glass-accent) 72%, transparent) 0%, transparent 72%)`
                        : 'transparent',
                    }}
                  >
                    {activeTrack.coverUrl && (
                      <img
                        src={activeTrack.coverUrl}
                        alt=""
                        referrerPolicy="no-referrer"
                        className="w-full h-full rounded-full object-cover opacity-85 saturate-150"
                      />
                    )}
                  </motion.div>
                  <motion.div
                    key={activeTrack.id}
                    initial={prefersReducedMotion ? false : { opacity: 0.75, scale: 0.88 }}
                    animate={{
                      opacity: 1,
                      scale: isPlaying ? 1.03 : 0.96,
                    }}
                    whileHover={prefersReducedMotion ? undefined : { scale: 1.08 }}
                    whileTap={prefersReducedMotion ? undefined : { scale: 0.93 }}
                    transition={ARTWORK_SPRING}
                    className="relative z-10 w-8 h-8 rounded-full shadow-[0_4px_14px_rgba(0,0,0,0.45)] ring-1 ring-white/20"
                  >
                    <CoverArtwork
                      src={activeTrack.coverUrl}
                      alt={activeTrack.title}
                      className="w-8 h-8"
                      roundedClassName="rounded-full"
                    />
                  </motion.div>
                </div>
                <span className="text-[12px] font-medium text-slate-900 dark:text-white truncate min-w-0">
                  {activeTrack.title}
                </span>
              </>
            ) : (
              <span className="text-[12px] text-slate-900/45 dark:text-white/45 pl-1 truncate">
                Belum ada lagu
              </span>
            )}
          </button>

          <div className="shrink-0 flex items-center gap-1">
            <button
              type="button"
              onClick={onTogglePlay}
              aria-label={isPlaying ? 'Jeda lagu' : 'Putar lagu'}
              disabled={!activeTrack}
              className="w-7 h-7 rounded-full bg-slate-900 text-white dark:bg-white dark:text-black flex items-center justify-center hover:scale-105 active:scale-95 disabled:opacity-40 transition-transform cursor-pointer"
            >
              {isLoading ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
              ) : isPlaying ? (
                <Pause className="w-3.5 h-3.5 fill-current" aria-hidden="true" />
              ) : (
                <Play className="w-3.5 h-3.5 fill-current ml-0.5" aria-hidden="true" />
              )}
            </button>

            <button
              type="button"
              onClick={onNext}
              aria-label="Lagu berikutnya"
              disabled={!activeTrack}
              className="w-7 h-7 rounded-full flex items-center justify-center text-slate-900/70 hover:text-slate-900 dark:text-white/75 dark:hover:text-white disabled:opacity-30 transition-colors cursor-pointer"
            >
              <SkipForward className="w-3.5 h-3.5 fill-current" aria-hidden="true" />
            </button>

            <button
              type="button"
              onClick={onToggleMinimize}
              aria-label="Perluas pemutar"
              title="Perluas pemutar"
              className="w-7 h-7 rounded-full flex items-center justify-center text-slate-900/55 hover:text-slate-900 hover:bg-slate-900/10 dark:text-white/60 dark:hover:text-white dark:hover:bg-white/[0.1] transition-colors cursor-pointer"
            >
              <Maximize2 className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          </div>
        </LiquiGlass>
      ) : (
        <LiquiGlass
          key="pill-expanded"
          aria-label="Pemutar Musik"
          material="frost"
          corner="round"
          radius={9999}
          frost={0.08}
          dispersion={0.05}
          className="@container pointer-events-auto h-[72px] w-[calc(100%-24px)] min-w-[520px] max-w-[780px] overflow-hidden rounded-full border border-white/30 shadow-[inset_0_1px_1px_rgba(255,255,255,0.55),inset_0_-1px_2px_rgba(255,255,255,0.18),0_20px_50px_rgba(0,0,0,0.4)]"
          contentClassName="h-full w-full rounded-full px-5 py-2.5 flex items-center gap-2 @[560px]:gap-2.5"
        >
          {/* Left: Cover (w-10 h-10 rounded-xl) + Title/Artist + Like */}
          <div className="flex items-center gap-1.5 @[560px]:gap-2 min-w-0 flex-1 max-w-[34%]">
            {activeTrack ? (
              <>
                <button
                  type="button"
                  onClick={onOpenImmersion}
                  aria-label={`Buka mode imersif untuk ${activeTrack.title}`}
                  className="min-w-0 flex-1 flex items-center gap-2 @[560px]:gap-2.5 text-left group/immersion cursor-pointer"
                >
                  <div className="relative shrink-0 w-10 h-10">
                    {/* Floating ambient glow halo synced with artwork & accent */}
                    <motion.div
                      aria-hidden="true"
                      data-testid="pill-cover-glow"
                      animate={
                        isPlaying && !prefersReducedMotion
                          ? {
                              opacity: [0.45, 0.78, 0.45],
                              scale: [0.96, 1.28, 0.96],
                              y: [0, -1, 0],
                            }
                          : {
                              opacity: isPlaying ? 0.6 : 0.34,
                              scale: isPlaying ? 1.14 : 0.98,
                              y: 0,
                            }
                      }
                      transition={
                        isPlaying && !prefersReducedMotion
                          ? { duration: 3.6, repeat: Infinity, ease: 'easeInOut' }
                          : ARTWORK_GLOW_SPRING
                      }
                      className="pointer-events-none absolute -inset-1.5 rounded-2xl blur-md"
                      style={{
                        background:
                          'radial-gradient(circle, color-mix(in srgb, var(--glass-accent) 70%, transparent) 0%, transparent 72%)',
                      }}
                    >
                      {activeTrack.coverUrl && (
                        <img
                          src={activeTrack.coverUrl}
                          alt=""
                          referrerPolicy="no-referrer"
                          className="w-full h-full rounded-2xl object-cover opacity-80 saturate-150"
                        />
                      )}
                    </motion.div>

                    {/* Spring-animated active album cover */}
                    <motion.div
                      key={activeTrack.id}
                      initial={prefersReducedMotion ? false : { opacity: 0.72, scale: 0.88 }}
                      animate={{
                        opacity: 1,
                        scale: isPlaying ? 1.03 : 0.96,
                        y: isPlaying && !prefersReducedMotion ? -0.5 : 0,
                      }}
                      whileHover={
                        prefersReducedMotion ? undefined : { scale: 1.07, y: -1 }
                      }
                      whileTap={prefersReducedMotion ? undefined : { scale: 0.94 }}
                      transition={ARTWORK_SPRING}
                      className="relative z-10 w-10 h-10 rounded-xl shadow-[0_6px_18px_rgba(0,0,0,0.48)] ring-1 ring-white/20"
                    >
                      <CoverArtwork
                        src={activeTrack.coverUrl}
                        alt={activeTrack.title}
                        className="w-10 h-10 shrink-0"
                        roundedClassName="rounded-xl"
                      />
                    </motion.div>
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="text-[13px] font-medium text-white drop-shadow-[0_1px_4px_rgba(0,0,0,0.45)] truncate group-hover/immersion:opacity-85">
                      {activeTrack.title}
                    </div>
                    <div className="text-[11px] text-white/75 drop-shadow-[0_1px_4px_rgba(0,0,0,0.45)] truncate">
                      {activeTrack.artist}
                    </div>
                  </div>
                </button>
                <button
                  type="button"
                  onClick={onToggleLike}
                  aria-label={isLiked ? 'Hapus dari Liked Songs' : 'Simpan ke Liked Songs'}
                  aria-pressed={isLiked}
                  className="w-7 h-7 rounded-full flex items-center justify-center text-slate-900/60 hover:text-slate-900 hover:bg-slate-900/10 dark:text-white/60 dark:hover:text-white dark:hover:bg-white/[0.1] transition-colors shrink-0 cursor-pointer"
                >
                  <Heart
                    className={`w-3.5 h-3.5 ${
                      isLiked ? 'fill-slate-900 text-slate-900 dark:fill-white dark:text-white' : ''
                    }`}
                    aria-hidden="true"
                  />
                </button>
              </>
            ) : (
              <div className="text-[12px] text-slate-900/45 dark:text-white/40 pl-1 truncate">
                Belum ada lagu dipilih
              </div>
            )}
          </div>

          {/* Center: Transport Controls + Flat Thin Seek Bar */}
          <div className="flex-1 flex flex-col items-center justify-center min-w-[116px] @[560px]:min-w-[175px] gap-1">
            <div className="flex items-center gap-1.5 @[560px]:gap-2">
              <button
                type="button"
                onClick={onToggleShuffle}
                aria-label="Acak antrean"
                aria-pressed={shuffle}
                className={`hidden @[560px]:flex w-7 h-7 rounded-full items-center justify-center transition-colors cursor-pointer ${
                  shuffle
                    ? 'text-slate-900 bg-slate-900/12 dark:text-white dark:bg-white/[0.12]'
                    : 'text-slate-900/50 hover:text-slate-900 dark:text-white/50 dark:hover:text-white'
                }`}
              >
                <Shuffle className="w-3.5 h-3.5" aria-hidden="true" />
              </button>

              <button
                type="button"
                onClick={onPrev}
                aria-label="Lagu sebelumnya"
                disabled={!activeTrack}
                className="w-7 h-7 rounded-full flex items-center justify-center text-slate-900/75 hover:text-slate-900 dark:text-white/75 dark:hover:text-white disabled:opacity-30 transition-colors cursor-pointer"
              >
                <SkipBack className="w-4 h-4 fill-current" aria-hidden="true" />
              </button>

              <button
                type="button"
                onClick={onTogglePlay}
                aria-label={isPlaying ? 'Jeda lagu' : 'Putar lagu'}
                disabled={!activeTrack}
                className="w-8 h-8 rounded-full bg-slate-900 text-white dark:bg-white dark:text-black flex items-center justify-center hover:scale-105 active:scale-95 disabled:opacity-40 transition-transform cursor-pointer shadow-sm"
              >
                {isLoading ? (
                  <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                ) : isPlaying ? (
                  <Pause className="w-4 h-4 fill-current" aria-hidden="true" />
                ) : (
                  <Play className="w-4 h-4 fill-current ml-0.5" aria-hidden="true" />
                )}
              </button>

              <button
                type="button"
                onClick={onNext}
                aria-label="Lagu berikutnya"
                disabled={!activeTrack}
                className="w-7 h-7 rounded-full flex items-center justify-center text-slate-900/75 hover:text-slate-900 dark:text-white/75 dark:hover:text-white disabled:opacity-30 transition-colors cursor-pointer"
              >
                <SkipForward className="w-4 h-4 fill-current" aria-hidden="true" />
              </button>

              <button
                type="button"
                onClick={onCycleRepeat}
                aria-label={`Ulangi: ${repeatMode}`}
                aria-pressed={repeatMode !== 'off'}
                className={`hidden @[560px]:flex w-7 h-7 rounded-full items-center justify-center transition-colors cursor-pointer ${
                  repeatMode !== 'off'
                    ? 'text-slate-900 bg-slate-900/12 dark:text-white dark:bg-white/[0.12]'
                    : 'text-slate-900/50 hover:text-slate-900 dark:text-white/50 dark:hover:text-white'
                }`}
              >
                {repeatMode === 'one' ? (
                  <Repeat1 className="w-3.5 h-3.5" aria-hidden="true" />
                ) : (
                  <Repeat className="w-3.5 h-3.5" aria-hidden="true" />
                )}
              </button>
            </div>

            {/* Flat Thin Seek Bar (No Waveforms) */}
            <div className="w-full min-w-0 flex items-center gap-1.5">
              <span className="text-[11px] text-slate-900/55 dark:text-white/55 tabular-nums shrink-0 min-w-[26px] text-right">
                {formatTime(clampedTime)}
              </span>
              <div className="relative flex-1 min-w-0 h-4 flex items-center group">
                <div className="w-full h-[3px] rounded-full bg-slate-900/15 dark:bg-white/[0.2] overflow-hidden">
                  <div
                    className="h-full bg-slate-900 dark:bg-white rounded-full transition-[width] duration-75"
                    style={{ width: `${progressPct}%` }}
                  />
                </div>
                <input
                  type="range"
                  aria-label="Posisi lagu"
                  min={0}
                  max={safeDuration}
                  step={0.25}
                  value={clampedTime}
                  disabled={!activeTrack}
                  onChange={(e) => onSeek(Number(e.target.value))}
                  className="nocty-flat-range absolute inset-0 w-full h-full opacity-0 group-hover:opacity-100 focus:opacity-100 transition-opacity"
                />
              </div>
              <span className="text-[11px] text-slate-900/55 dark:text-white/55 tabular-nums shrink-0 min-w-[26px]">
                {formatTime(safeDuration)}
              </span>
            </div>
          </div>

          {/* Right: Lyrics, Queue, Volume (w-16 shrink-0), Minimize */}
          <div className="flex items-center justify-end gap-1 @[560px]:gap-1.5 shrink-0">
            <button
              type="button"
              onClick={onToggleLyrics}
              aria-label="Tampilkan lirik"
              aria-pressed={isLyricsOpen}
              className={`w-7 h-7 rounded-full flex items-center justify-center transition-colors cursor-pointer shrink-0 ${
                isLyricsOpen
                  ? 'text-slate-900 bg-slate-900/12 dark:text-white dark:bg-white/[0.14]'
                  : 'text-slate-900/55 hover:text-slate-900 hover:bg-slate-900/10 dark:text-white/55 dark:hover:text-white dark:hover:bg-white/[0.1]'
              }`}
            >
              <Mic2 className="w-4 h-4" aria-hidden="true" />
            </button>

            <button
              type="button"
              onClick={onToggleQueuePanel}
              aria-label="Tampilkan antrean dan detail"
              aria-pressed={isRightPanelOpen}
              className={`w-7 h-7 rounded-full flex items-center justify-center transition-colors cursor-pointer shrink-0 ${
                isRightPanelOpen
                  ? 'text-slate-900 bg-slate-900/12 dark:text-white dark:bg-white/[0.14]'
                  : 'text-slate-900/55 hover:text-slate-900 hover:bg-slate-900/10 dark:text-white/55 dark:hover:text-white dark:hover:bg-white/[0.1]'
              }`}
            >
              <ListMusic className="w-4 h-4" aria-hidden="true" />
            </button>

            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                onClick={onToggleMute}
                aria-label={isMuted || volume === 0 ? 'Bunyikan suara' : 'Bisukan suara'}
                className="w-7 h-7 rounded-full flex items-center justify-center text-slate-900/60 hover:text-slate-900 hover:bg-slate-900/10 dark:text-white/60 dark:hover:text-white dark:hover:bg-white/[0.1] transition-colors cursor-pointer shrink-0"
              >
                {isMuted || volume === 0 ? (
                  <VolumeX className="w-4 h-4" aria-hidden="true" />
                ) : (
                  <Volume2 className="w-4 h-4" aria-hidden="true" />
                )}
              </button>

              <div className="relative w-16 shrink-0 h-5 flex items-center group">
                <div className="w-full h-[3.5px] rounded-full bg-slate-900/20 dark:bg-white/[0.24] overflow-hidden">
                  <div
                    className="h-full bg-slate-900/90 group-hover:bg-slate-900 dark:bg-white/90 dark:group-hover:bg-white rounded-full"
                    style={{ width: `${volumePct}%` }}
                  />
                </div>
                <input
                  type="range"
                  aria-label="Volume"
                  min={0}
                  max={100}
                  step={1}
                  value={volumePct}
                  onChange={(e) => onVolumeChange(Number(e.target.value) / 100)}
                  className="nocty-flat-range absolute inset-0 w-full h-full opacity-90 group-hover:opacity-100 focus:opacity-100 transition-opacity"
                />
              </div>
            </div>

            <button
              type="button"
              onClick={onToggleMinimize}
              aria-label="Perkecil pemutar"
              title="Perkecil pemutar"
              className="w-7 h-7 rounded-full flex items-center justify-center text-slate-900/55 hover:text-slate-900 hover:bg-slate-900/10 dark:text-white/55 dark:hover:text-white dark:hover:bg-white/[0.1] transition-colors cursor-pointer shrink-0"
            >
              <Minimize2 className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          </div>
        </LiquiGlass>
      )}
    </AnimatePresence>
  );
}
