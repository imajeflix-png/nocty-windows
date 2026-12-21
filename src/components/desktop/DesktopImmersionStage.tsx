import { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import {
  ChevronDown,
  Disc3,
  Film,
  Heart,
  Loader2,
  Pause,
  Play,
  Radio,
  Repeat,
  Repeat1,
  Shuffle,
  SkipBack,
  SkipForward,
} from 'lucide-react';
import { formatTime, type RepeatMode } from '../../lib/playerLogic';
import { findOfficialMvForTrack, type OfficialMvMatch } from '../../services/mvService';
import type { LyricLine, PlaybackState, Track } from '../../types/music';
import { CoverArtwork } from '../common/CoverArtwork';
import {
  APPLE_SPRING,
  ARTWORK_GLOW_SPRING,
  ARTWORK_SPRING,
} from '../common/MotionPrimitives';
import { useIsWindowMaximized } from '../layout/Titlebar';

interface DesktopImmersionStageProps {
  activeTrack: Track | null;
  playbackState: PlaybackState;
  currentTimeSec: number;
  durationSec: number;
  shuffle: boolean;
  repeatMode: RepeatMode;
  isLiked: boolean;
  lyricLines: LyricLine[];
  activeLyricIndex: number;
  isLyricsLoading?: boolean;
  isLyricsSynced?: boolean;
  isRadioMode: boolean;
  onClose: () => void;
  onTogglePlay: () => void;
  onPrev: () => void;
  onNext: () => void;
  onSeek: (sec: number) => void;
  onToggleShuffle: () => void;
  onCycleRepeat: () => void;
  onToggleLike: () => void;
  onSeekToLyric: (line: LyricLine) => void;
  onStartRadio: () => void;
}

function sendYoutubeCommand(iframe: HTMLIFrameElement | null, func: string, args: unknown[] = []): void {
  if (!iframe?.contentWindow) return;
  try {
    iframe.contentWindow.postMessage(
      JSON.stringify({ event: 'command', func, args }),
      'https://www.youtube.com'
    );
  } catch {
    // Ignore cross-origin postMessage errors if iframe is still initializing
  }
}

export function DesktopImmersionStage({
  activeTrack,
  playbackState,
  currentTimeSec,
  durationSec,
  shuffle,
  repeatMode,
  isLiked,
  lyricLines,
  activeLyricIndex,
  isLyricsLoading = false,
  isLyricsSynced = true,
  isRadioMode,
  onClose,
  onTogglePlay,
  onPrev,
  onNext,
  onSeek,
  onToggleShuffle,
  onCycleRepeat,
  onToggleLike,
  onSeekToLyric,
  onStartRadio,
}: DesktopImmersionStageProps) {
  const [mediaMode, setMediaMode] = useState<'cover' | 'mv'>('cover');
  const [mvMatch, setMvMatch] = useState<OfficialMvMatch | null>(null);
  const [mvStatus, setMvStatus] = useState<'idle' | 'loading' | 'ready' | 'unavailable'>('idle');
  const [iframeLoaded, setIframeLoaded] = useState(false);
  const [iframeApiReady, setIframeApiReady] = useState(false);

  const isMaximized = useIsWindowMaximized();
  const activeLineRef = useRef<HTMLButtonElement | null>(null);
  const lyricsScrollRef = useRef<HTMLDivElement | null>(null);
  const iframeRef = useRef<HTMLIFrameElement | null>(null);
  const lastIframeTimeRef = useRef<number>(0);

  const prefersReducedMotion = useReducedMotion();
  const isPlaying = playbackState === 'PLAYING';
  const isLoading = playbackState === 'RESOLVING' || playbackState === 'BUFFERING';
  const safeDuration = durationSec > 0 ? durationSec : activeTrack?.durationSec ?? 30;
  const clampedTime = Math.min(currentTimeSec, safeDuration);
  const progressPct =
    safeDuration > 0 ? Math.min(100, Math.max(0, (clampedTime / safeDuration) * 100)) : 0;

  useEffect(() => {
    const handleKeyDown = (evt: KeyboardEvent) => {
      if (evt.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onClose]);

  // Reset lyrics scroll to top whenever active track changes
  useEffect(() => {
    lyricsScrollRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
  }, [activeTrack?.id]);

  // Smooth auto-scroll active synced lyric line into center view
  useEffect(() => {
    if (!isLyricsSynced || activeLyricIndex < 0) return;
    activeLineRef.current?.scrollIntoView({
      behavior: 'smooth',
      block: 'center',
    });
  }, [activeLyricIndex, isLyricsSynced]);

  // Reset MV match when track changes & fetch Official MV when MV tab is active
  useEffect(() => {
    setMvMatch(null);
    setMvStatus('idle');
    setIframeLoaded(false);
    setIframeApiReady(false);
  }, [activeTrack?.id]);

  useEffect(() => {
    if (mediaMode !== 'mv' || !activeTrack) {
      return;
    }

    const controller = new AbortController();
    setMvStatus('loading');
    setIframeLoaded(false);
    setIframeApiReady(false);
    lastIframeTimeRef.current = currentTimeSec;

    void findOfficialMvForTrack(activeTrack, {
      startSec: currentTimeSec,
      signal: controller.signal,
    })
      .then((found) => {
        if (controller.signal.aborted) return;
        if (found) {
          setMvMatch(found);
          setMvStatus('ready');
        } else {
          setMvMatch(null);
          setMvStatus('unavailable');
        }
      })
      .catch(() => {
        if (!controller.signal.aborted) {
          setMvMatch(null);
          setMvStatus('unavailable');
        }
      });

    return () => {
      controller.abort();
    };
    // Intentionally re-fetch only when switching to MV tab or changing track
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mediaMode, activeTrack?.id]);

  useEffect(() => {
    if (mediaMode !== 'mv' || mvStatus !== 'ready') return;
    const handleYoutubeMessage = (event: MessageEvent) => {
      if (!iframeRef.current || event.source !== iframeRef.current.contentWindow) return;
      const raw = typeof event.data === 'string' ? event.data : null;
      if (!raw) return;
      try {
        const payload = JSON.parse(raw) as { event?: string; info?: number };
        if (payload.event === 'onReady') setIframeApiReady(true);
        if (payload.event === 'onError' && [101, 150, 2].includes(payload.info ?? -1)) {
          setMvStatus('unavailable');
        }
      } catch {
        // Ignore unrelated YouTube postMessage payloads.
      }
    };
    window.addEventListener('message', handleYoutubeMessage);
    return () => window.removeEventListener('message', handleYoutubeMessage);
  }, [mediaMode, mvStatus]);

  useEffect(() => {
    if (mediaMode !== 'mv' || mvStatus !== 'ready' || !iframeLoaded || iframeApiReady) return;
    const timeout = window.setTimeout(() => {
      setMvStatus('unavailable');
    }, 12000);
    return () => window.clearTimeout(timeout);
  }, [mediaMode, mvStatus, iframeLoaded, iframeApiReady]);

  // Keep muted YouTube MV iframe synced with Play/Pause
  useEffect(() => {
    if (mediaMode !== 'mv' || mvStatus !== 'ready' || !iframeLoaded || !iframeRef.current) return;
    sendYoutubeCommand(iframeRef.current, 'mute');
    sendYoutubeCommand(iframeRef.current, isPlaying ? 'playVideo' : 'pauseVideo');
  }, [isPlaying, mediaMode, mvStatus, iframeLoaded]);

  // Keep muted YouTube MV iframe synced when user seeks by >2.5s
  useEffect(() => {
    if (mediaMode !== 'mv' || mvStatus !== 'ready' || !iframeLoaded || !iframeRef.current) return;
    if (Math.abs(currentTimeSec - lastIframeTimeRef.current) > 2.5) {
      sendYoutubeCommand(iframeRef.current, 'seekTo', [Math.floor(currentTimeSec), true]);
    }
    lastIframeTimeRef.current = currentTimeSec;
  }, [currentTimeSec, mediaMode, mvStatus, iframeLoaded]);

  const handleSeekWithMvSync = (sec: number) => {
    lastIframeTimeRef.current = sec;
    if (mediaMode === 'mv' && mvStatus === 'ready' && iframeLoaded && iframeRef.current) {
      sendYoutubeCommand(iframeRef.current, 'seekTo', [Math.floor(sec), true]);
    }
    onSeek(sec);
  };

  const handleSeekToLyricWithMvSync = (line: LyricLine) => {
    const targetSec = Math.max(0, line.timeMs / 1000);
    lastIframeTimeRef.current = targetSec;
    if (mediaMode === 'mv' && mvStatus === 'ready' && iframeLoaded && iframeRef.current) {
      sendYoutubeCommand(iframeRef.current, 'seekTo', [Math.floor(targetSec), true]);
    }
    onSeekToLyric(line);
  };

  return (
    <motion.div
      role="dialog"
      aria-modal="true"
      aria-label="Desktop Immersion Stage"
      initial={{ opacity: 0, y: 24, scale: 0.985 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      exit={{ opacity: 0, y: 20, scale: 0.985 }}
      transition={APPLE_SPRING}
      className={`fixed inset-0 z-[50] overflow-hidden bg-[#070709] text-white select-none flex flex-col ${
        isMaximized ? 'rounded-none' : 'rounded-xl'
      }`}
    >
      {/* Blurred Cover Artwork Backdrop + Soft Dark Scrim */}
      {activeTrack?.coverUrl && (
        <img
          src={activeTrack.coverUrl}
          alt=""
          aria-hidden="true"
          referrerPolicy="no-referrer"
          className="pointer-events-none absolute inset-0 w-full h-full object-cover blur-3xl scale-110 opacity-45"
        />
      )}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 bg-gradient-to-b from-black/55 via-black/65 to-black/85 backdrop-blur-2xl"
      />

      {/* Top Controls Bar (pt-11 clears custom Titlebar z-[9999]) */}
      <header className="relative z-10 pt-14 pb-2 px-6 flex items-center justify-between shrink-0">
        <button
          type="button"
          onClick={onClose}
          aria-label="Tutup mode imersif"
          className="w-9 h-9 rounded-full bg-white/[0.1] hover:bg-white/[0.18] border border-white/[0.14] flex items-center justify-center text-white transition-colors cursor-pointer"
        >
          <ChevronDown className="w-5 h-5" aria-hidden="true" />
        </button>

        <div className="flex items-center gap-2">
          {activeTrack && (
            <button
              type="button"
              onClick={onStartRadio}
              className={`h-8 px-3.5 rounded-full border text-[12px] font-medium flex items-center gap-1.5 transition-colors cursor-pointer ${
                isRadioMode
                  ? 'bg-white text-black border-white'
                  : 'bg-white/[0.08] hover:bg-white/[0.14] border-white/[0.12] text-white/85'
              }`}
            >
              <Radio className="w-3.5 h-3.5" aria-hidden="true" />
              <span>{isRadioMode ? 'Radio Aktif' : 'Mulai Radio Tanpa Batas'}</span>
            </button>
          )}
        </div>
      </header>

      {/* 2-Column Immersion Stage */}
      <div className="relative z-10 flex-1 min-h-0 max-w-6xl w-full mx-auto px-8 pb-8 grid grid-cols-1 lg:grid-cols-2 gap-12 items-center">
        {/* Left Column: Cover/MV Switch + Artwork/MV + Transport + Flat Seek Bar */}
        <div className="flex flex-col items-center lg:items-start max-w-[420px] w-full mx-auto space-y-5">
          {/* Cover / MV Capsule Switch */}
          <div className="p-1 rounded-full bg-white/[0.08] border border-white/[0.12] inline-flex items-center gap-1">
            {(['cover', 'mv'] as const).map((tab) => {
              const active = mediaMode === tab;
              return (
                <button
                  key={tab}
                  type="button"
                  onClick={() => setMediaMode(tab)}
                  aria-pressed={active}
                  className={`relative h-7 px-3.5 rounded-full text-[12px] font-medium flex items-center gap-1.5 cursor-pointer ${
                    active ? 'text-white' : 'text-white/55 hover:text-white'
                  }`}
                >
                  {active && (
                    <motion.span
                      layoutId="immersion-media-switch"
                      transition={{ type: 'spring', stiffness: 420, damping: 32, mass: 0.8 }}
                      className="absolute inset-0 rounded-full bg-white/18 backdrop-blur-md border border-white/35 shadow-[inset_0_1px_0_rgba(255,255,255,0.45),0_4px_14px_rgba(0,0,0,0.25)]"
                    />
                  )}
                  <span className="relative z-10 flex items-center gap-1.5">
                    {tab === 'cover' ? (
                      <>
                        <Disc3 className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>Cover</span>
                      </>
                    ) : (
                      <>
                        <Film className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>MV</span>
                      </>
                    )}
                  </span>
                </button>
              );
            })}
          </div>

          {/* Artwork or Official MV Stage Frame with Floating Ambient Glow & Spring Physics */}
          <div className="relative w-full aspect-square max-w-[360px]">
            {/* Outer blurred artwork floating halo */}
            <motion.div
              aria-hidden="true"
              data-testid="immersion-cover-glow"
              animate={
                isPlaying && !prefersReducedMotion
                  ? {
                      opacity: [0.46, 0.72, 0.46],
                      scale: [1.02, 1.1, 1.02],
                      y: [4, -6, 4],
                    }
                  : {
                      opacity: isPlaying ? 0.56 : 0.28,
                      scale: isPlaying ? 1.05 : 0.94,
                      y: isPlaying ? 0 : 8,
                    }
              }
              transition={
                isPlaying && !prefersReducedMotion
                  ? { duration: 5.8, repeat: Infinity, ease: 'easeInOut' }
                  : ARTWORK_GLOW_SPRING
              }
              className="pointer-events-none absolute -inset-6 rounded-[44px] blur-3xl saturate-150"
            >
              {activeTrack?.coverUrl ? (
                <img
                  src={activeTrack.coverUrl}
                  alt=""
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover rounded-[44px] opacity-85"
                />
              ) : (
                <div
                  className="w-full h-full rounded-[44px]"
                  style={{
                    background:
                      'radial-gradient(circle, color-mix(in srgb, var(--glass-accent) 45%, transparent) 0%, transparent 72%)',
                  }}
                />
              )}
            </motion.div>

            {/* Lower soft radial accent glow for floating depth */}
            <motion.div
              aria-hidden="true"
              animate={
                isPlaying && !prefersReducedMotion
                  ? { opacity: [0.3, 0.55, 0.3], scale: [0.92, 1.06, 0.92] }
                  : { opacity: isPlaying ? 0.4 : 0.16, scale: 0.9 }
              }
              transition={
                isPlaying && !prefersReducedMotion
                  ? { duration: 4.8, repeat: Infinity, ease: 'easeInOut' }
                  : ARTWORK_GLOW_SPRING
              }
              className="pointer-events-none absolute inset-x-8 -bottom-7 h-16 rounded-full blur-2xl"
              style={{
                background:
                  'radial-gradient(ellipse at center, color-mix(in srgb, var(--glass-accent) 75%, transparent) 0%, transparent 75%)',
              }}
            />

            {mediaMode === 'cover' ? (
              <AnimatePresence mode="wait" initial={false}>
                <motion.div
                  key={activeTrack?.id ?? 'empty'}
                  initial={prefersReducedMotion ? false : { opacity: 0, scale: 0.92, y: 14 }}
                  animate={{
                    opacity: 1,
                    scale: isPlaying ? 1.015 : 0.945,
                    y: isPlaying ? 0 : 4,
                  }}
                  exit={prefersReducedMotion ? undefined : { opacity: 0, scale: 0.94, y: -10 }}
                  whileHover={
                    prefersReducedMotion
                      ? undefined
                      : { scale: isPlaying ? 1.035 : 0.975, y: -3 }
                  }
                  whileTap={prefersReducedMotion ? undefined : { scale: 0.955 }}
                  transition={ARTWORK_SPRING}
                  className="relative z-10 w-full h-full"
                >
                  <motion.div
                    animate={
                      isPlaying && !prefersReducedMotion
                        ? { y: [0, -4, 0] }
                        : { y: 0 }
                    }
                    transition={
                      isPlaying && !prefersReducedMotion
                        ? { duration: 5.8, repeat: Infinity, ease: 'easeInOut' }
                        : ARTWORK_SPRING
                    }
                    className="relative w-full h-full rounded-[28px] shadow-[0_32px_72px_rgba(0,0,0,0.68),0_0_48px_-14px_color-mix(in_srgb,var(--glass-accent)_55%,transparent)]"
                  >
                    <CoverArtwork
                      src={activeTrack?.coverUrl ?? ''}
                      alt={activeTrack?.title ?? 'NOCTY'}
                      className="w-full h-full border border-white/[0.16]"
                      roundedClassName="rounded-[28px]"
                    />
                    <div
                      aria-hidden="true"
                      className="pointer-events-none absolute inset-0 rounded-[28px] ring-1 ring-inset ring-white/[0.18]"
                    />
                  </motion.div>
                </motion.div>
              </AnimatePresence>
            ) : (
              <motion.div
                initial={prefersReducedMotion ? false : { opacity: 0, scale: 0.95 }}
                animate={{ opacity: 1, scale: isPlaying ? 1.01 : 0.98 }}
                transition={ARTWORK_SPRING}
                className="relative z-10 w-full h-full rounded-[28px] overflow-hidden border border-white/[0.16] bg-black/70 shadow-[0_32px_72px_rgba(0,0,0,0.68),0_0_48px_-14px_color-mix(in_srgb,var(--glass-accent)_55%,transparent)] flex flex-col justify-between"
              >
                {mvStatus === 'ready' && mvMatch ? (
                  <>
                    <iframe
                      ref={iframeRef}
                      src={mvMatch.embedUrl}
                      title={`Official MV ${activeTrack?.title ?? ''}`}
                      referrerPolicy="strict-origin-when-cross-origin"
                      allow="autoplay; encrypted-media; picture-in-picture; fullscreen"
                      allowFullScreen
                      onLoad={() => {
                        setIframeLoaded(true);
                        sendYoutubeCommand(iframeRef.current, 'mute');
                        sendYoutubeCommand(
                          iframeRef.current,
                          isPlaying ? 'playVideo' : 'pauseVideo'
                        );
                      }}
                      onError={() => setMvStatus('unavailable')}
                      className="absolute inset-0 w-full h-full border-0 bg-black"
                    />
                    <div
                      aria-hidden="true"
                      className="pointer-events-none absolute inset-x-0 bottom-0 h-20 bg-gradient-to-t from-black/75 via-black/25 to-transparent"
                    />
                    <div className="relative z-10 p-3.5 mt-auto flex items-center justify-between gap-2 pointer-events-none">
                      <span className="text-[11px] font-medium text-white/85 truncate drop-shadow">
                        {mvMatch.title}
                      </span>
                      <span className="px-2 py-0.5 rounded-full bg-black/55 border border-white/15 text-[10px] text-white/75 shrink-0">
                        Audio Utama · Mute
                      </span>
                    </div>
                  </>
                ) : mvStatus === 'unavailable' && mvMatch ? (
                  <>
                    {activeTrack?.coverUrl && (
                      <img src={activeTrack.coverUrl} alt={activeTrack.title} referrerPolicy="no-referrer" className="absolute inset-0 w-full h-full object-cover" />
                    )}
                    <div className="absolute inset-0 bg-black/38" />
                    <div className="relative z-10 m-auto flex flex-col items-center gap-3 text-center px-6">
                      <span className="px-2.5 py-1 rounded-full border border-white/20 bg-black/55 text-[10px] text-white/85 backdrop-blur-md">
                        MV dibatasi embed
                      </span>
                      <motion.button
                        type="button"
                        whileHover={{ scale: 1.06 }}
                        whileTap={{ scale: 0.92 }}
                        transition={{ type: 'spring', stiffness: 500, damping: 30 }}
                        onClick={() => window.open(`https://www.youtube.com/watch?v=${mvMatch.videoId}`, '_blank', 'noopener,noreferrer')}
                        className="h-9 px-4 rounded-full bg-white/15 backdrop-blur-md border border-white/35 shadow-[inset_0_1px_0_rgba(255,255,255,0.45),0_4px_14px_rgba(0,0,0,0.25)] text-[12px] font-medium text-white"
                      >
                        Buka di YouTube
                      </motion.button>
                    </div>
                  </>
                ) : (
                  <>
                    {activeTrack?.coverUrl && (
                      <img
                        src={activeTrack.coverUrl}
                        alt={activeTrack.title}
                        referrerPolicy="no-referrer"
                        className="absolute inset-0 w-full h-full object-cover opacity-55"
                      />
                    )}
                    <div
                      aria-hidden="true"
                      className="absolute inset-0 bg-black/45 backdrop-blur-sm"
                    />
                    <div className="relative z-10 flex-1 flex flex-col items-center justify-center p-6 text-center gap-2.5">
                      {mvStatus === 'loading' ? (
                        <>
                          <Loader2 className="w-6 h-6 animate-spin text-white/85" aria-hidden="true" />
                          <p className="text-[12px] font-medium text-white/85">
                            Mencari Official Music Video...
                          </p>
                        </>
                      ) : (
                        <>
                          <Film className="w-6 h-6 text-white/55" aria-hidden="true" />
                          <p className="text-[12px] font-medium text-white/80">
                            MV resmi belum tersedia
                          </p>
                        </>
                      )}
                    </div>
                  </>
                )}
              </motion.div>
            )}
          </div>

          {/* Track Meta & Like */}
          <div className="w-full max-w-[360px] flex items-center justify-between gap-3">
            <div className="min-w-0">
              <h1 className="text-[22px] font-bold tracking-tight text-white truncate">
                {activeTrack?.title ?? 'Belum ada lagu'}
              </h1>
              <p className="text-[14px] text-white/60 truncate mt-0.5">
                {activeTrack?.artist ?? 'Pilih lagu untuk memulai'}
              </p>
            </div>
            <button
              type="button"
              onClick={onToggleLike}
              disabled={!activeTrack}
              aria-label={isLiked ? 'Hapus dari Liked Songs' : 'Simpan ke Liked Songs'}
              className="w-9 h-9 rounded-full bg-white/[0.08] hover:bg-white/[0.15] border border-white/[0.12] flex items-center justify-center text-white shrink-0 transition-colors cursor-pointer disabled:opacity-40"
            >
              <Heart className={`w-4 h-4 ${isLiked ? 'fill-white' : ''}`} aria-hidden="true" />
            </button>
          </div>

          {/* Flat Thin Seek Bar (Zero Waves) */}
          <div className="w-full max-w-[360px] space-y-1.5">
            <div className="relative w-full h-4 flex items-center group">
              <div className="w-full h-[3px] rounded-full bg-white/[0.2] overflow-hidden">
                <div
                  className="h-full bg-white rounded-full transition-[width] duration-75"
                  style={{ width: `${progressPct}%` }}
                />
              </div>
              <input
                type="range"
                aria-label="Posisi lagu mode imersif"
                min={0}
                max={safeDuration}
                step={0.25}
                value={clampedTime}
                disabled={!activeTrack}
                onChange={(e) => handleSeekWithMvSync(Number(e.target.value))}
                className="nocty-flat-range absolute inset-0 w-full h-full"
              />
            </div>
            <div className="flex items-center justify-between text-[11px] text-white/55 tabular-nums">
              <span>{formatTime(clampedTime)}</span>
              <span>{formatTime(safeDuration)}</span>
            </div>
          </div>

          {/* Transport Controls */}
          <div className="w-full max-w-[360px] flex items-center justify-between">
            <button
              type="button"
              onClick={onToggleShuffle}
              aria-label="Acak antrean"
              className={`w-9 h-9 rounded-full flex items-center justify-center transition-colors cursor-pointer ${
                shuffle ? 'bg-white/[0.16] text-white' : 'text-white/55 hover:text-white'
              }`}
            >
              <Shuffle className="w-4 h-4" aria-hidden="true" />
            </button>

            <button
              type="button"
              onClick={onPrev}
              disabled={!activeTrack}
              aria-label="Lagu sebelumnya"
              className="w-10 h-10 rounded-full flex items-center justify-center text-white/80 hover:text-white disabled:opacity-35 transition-colors cursor-pointer"
            >
              <SkipBack className="w-5 h-5 fill-current" aria-hidden="true" />
            </button>

            <button
              type="button"
              onClick={onTogglePlay}
              disabled={!activeTrack}
              aria-label={isPlaying ? 'Jeda lagu' : 'Putar lagu'}
              className="w-14 h-14 rounded-full bg-white text-black flex items-center justify-center hover:scale-105 active:scale-95 disabled:opacity-40 transition-transform shadow-lg cursor-pointer"
            >
              {isLoading ? (
                <Loader2 className="w-6 h-6 animate-spin" aria-hidden="true" />
              ) : isPlaying ? (
                <Pause className="w-6 h-6 fill-current" aria-hidden="true" />
              ) : (
                <Play className="w-6 h-6 fill-current ml-0.5" aria-hidden="true" />
              )}
            </button>

            <button
              type="button"
              onClick={onNext}
              disabled={!activeTrack}
              aria-label="Lagu berikutnya"
              className="w-10 h-10 rounded-full flex items-center justify-center text-white/80 hover:text-white disabled:opacity-35 transition-colors cursor-pointer"
            >
              <SkipForward className="w-5 h-5 fill-current" aria-hidden="true" />
            </button>

            <button
              type="button"
              onClick={onCycleRepeat}
              aria-label={`Ulangi: ${repeatMode}`}
              className={`w-9 h-9 rounded-full flex items-center justify-center transition-colors cursor-pointer ${
                repeatMode !== 'off' ? 'bg-white/[0.16] text-white' : 'text-white/55 hover:text-white'
              }`}
            >
              {repeatMode === 'one' ? (
                <Repeat1 className="w-4 h-4" aria-hidden="true" />
              ) : (
                <Repeat className="w-4 h-4" aria-hidden="true" />
              )}
            </button>
          </div>
        </div>

        {/* Right Column: LRCLIB Synchronized Lyrics with Auto-Scroll */}
        <div
          ref={lyricsScrollRef}
          aria-label="Lirik tersinkronisasi"
          className="h-[64vh] overflow-y-auto overflow-x-hidden px-4 py-20 no-scrollbar space-y-5"
          style={{
            maskImage:
              'linear-gradient(to bottom, transparent 0%, black 18%, black 82%, transparent 100%)',
            WebkitMaskImage:
              'linear-gradient(to bottom, transparent 0%, black 18%, black 82%, transparent 100%)',
          }}
        >
          {isLyricsLoading ? (
            <div className="h-full flex flex-col items-center justify-center gap-2.5 text-white/55 text-[14px]">
              <Loader2 className="w-5 h-5 animate-spin" aria-hidden="true" />
              <span>Memuat lirik dari LRCLIB...</span>
            </div>
          ) : lyricLines.length > 0 ? (
            lyricLines.map((line, idx) => {
              const isActive = isLyricsSynced && idx === activeLyricIndex;

              if (!isLyricsSynced) {
                return (
                  <p
                    key={`plain-${idx}`}
                    className="block w-full text-left text-[22px] leading-snug font-medium tracking-tight text-white/75"
                  >
                    {line.text}
                  </p>
                );
              }

              return (
                <motion.button
                  key={`${line.timeMs}-${idx}`}
                  ref={isActive ? activeLineRef : undefined}
                  type="button"
                  onClick={() => handleSeekToLyricWithMvSync(line)}
                  animate={{
                    opacity:
                      activeLyricIndex < 0
                        ? 0.16
                        : Math.abs(idx - activeLyricIndex) === 0
                          ? 1
                          : Math.abs(idx - activeLyricIndex) === 1
                            ? 0.62
                            : Math.abs(idx - activeLyricIndex) === 2
                              ? 0.36
                              : 0.16,
                    filter:
                      activeLyricIndex < 0
                        ? 'blur(3.2px)'
                        : Math.abs(idx - activeLyricIndex) === 0
                          ? 'blur(0px)'
                          : Math.abs(idx - activeLyricIndex) === 1
                            ? 'blur(0.6px)'
                            : Math.abs(idx - activeLyricIndex) === 2
                              ? 'blur(1.8px)'
                              : 'blur(3.2px)',
                    scale:
                      activeLyricIndex < 0
                        ? 0.88
                        : Math.abs(idx - activeLyricIndex) === 0
                          ? 1
                          : Math.abs(idx - activeLyricIndex) === 1
                            ? 0.96
                            : Math.abs(idx - activeLyricIndex) === 2
                              ? 0.92
                              : 0.88,
                    textShadow: isActive ? '0 0 18px rgba(255,255,255,0.32)' : '0 0 0 rgba(255,255,255,0)',
                  }}
                  transition={{ duration: 0.32, ease: [0.16, 1, 0.3, 1] }}
                  className={`block w-full text-left origin-left text-[26px] leading-snug tracking-tight text-white cursor-pointer ${
                    isActive ? 'font-semibold' : 'font-medium'
                  }`}
                  style={{ transformOrigin: 'left center' }}
                >
                  {line.text}
                </motion.button>
              );
            })
          ) : (
            <div className="h-full flex items-center justify-center text-white/45 text-[14px]">
              Lirik belum tersedia untuk lagu ini.
            </div>
          )}
        </div>
      </div>
    </motion.div>
  );
}
