import { useEffect, useRef, useState } from 'react';
import { motion } from 'framer-motion';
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
import type { LyricLine, PlaybackState, Track } from '../../types/music';
import { CoverArtwork } from '../common/CoverArtwork';
import { APPLE_SPRING } from '../common/MotionPrimitives';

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
  const activeLineRef = useRef<HTMLButtonElement | null>(null);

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

  useEffect(() => {
    activeLineRef.current?.scrollIntoView({
      behavior: 'smooth',
      block: 'center',
    });
  }, [activeLyricIndex]);

  return (
    <motion.div
      role="dialog"
      aria-modal="true"
      aria-label="Desktop Immersion Stage"
      initial={{ opacity: 0, y: 24, scale: 0.985 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      exit={{ opacity: 0, y: 20, scale: 0.985 }}
      transition={APPLE_SPRING}
      className="fixed inset-0 z-50 overflow-hidden bg-[#070709] text-white select-none flex flex-col"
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
        className="pointer-events-none absolute inset-0 bg-gradient-to-b from-black/60 via-black/65 to-black/80 backdrop-blur-2xl"
      />

      {/* Top Controls Bar */}
      <header className="relative z-10 h-16 px-6 flex items-center justify-between shrink-0">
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
              <span>{isRadioMode ? 'Radio Aktif' : 'Radio Tanpa Batas'}</span>
            </button>
          )}
        </div>
      </header>

      {/* 2-Column Immersion Stage */}
      <div className="relative z-10 flex-1 min-h-0 max-w-6xl w-full mx-auto px-8 pb-10 grid grid-cols-1 lg:grid-cols-2 gap-12 items-center">
        {/* Left Column: Cover/MV Switch + Artwork + Transport + Flat Seek Bar */}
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
                  className={`relative h-7 px-3.5 rounded-full text-[12px] font-medium flex items-center gap-1.5 transition-colors cursor-pointer ${
                    active ? 'text-white' : 'text-white/55 hover:text-white'
                  }`}
                >
                  {active && (
                    <motion.span
                      layoutId="immersion-media-switch"
                      transition={APPLE_SPRING}
                      className="absolute inset-0 rounded-full bg-white/[0.18]"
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

          {/* Artwork or MV Stage Frame */}
          <div className="relative w-full aspect-square max-w-[360px]">
            {mediaMode === 'cover' ? (
              <CoverArtwork
                src={activeTrack?.coverUrl ?? ''}
                alt={activeTrack?.title ?? 'NOCTY'}
                className="w-full h-full shadow-[0_28px_64px_rgba(0,0,0,0.65)] border border-white/[0.12]"
                roundedClassName="rounded-[28px]"
              />
            ) : (
              <div className="relative w-full h-full rounded-[28px] overflow-hidden border border-white/[0.14] bg-black/50 shadow-[0_28px_64px_rgba(0,0,0,0.65)] flex flex-col justify-between p-5">
                {activeTrack?.coverUrl && (
                  <motion.img
                    src={activeTrack.coverUrl}
                    alt={activeTrack.title}
                    referrerPolicy="no-referrer"
                    animate={isPlaying ? { scale: [1.04, 1.1, 1.04] } : { scale: 1.04 }}
                    transition={{ duration: 14, repeat: Infinity, ease: 'easeInOut' }}
                    className="absolute inset-0 w-full h-full object-cover opacity-55"
                  />
                )}
                <div className="relative z-10 flex items-center justify-between">
                  <span className="px-2.5 py-1 rounded-full bg-black/45 backdrop-blur-md border border-white/15 text-[11px] font-medium text-white/85">
                    Stage Visual · MV
                  </span>
                </div>
                <div className="relative z-10 rounded-2xl bg-black/45 backdrop-blur-xl border border-white/15 p-3.5">
                  <p className="text-[12px] font-medium text-white truncate">
                    {activeTrack?.title ?? 'NOCTY Stage'}
                  </p>
                  <p className="text-[11px] text-white/60 truncate mt-0.5">
                    {activeTrack?.artist ?? 'Mode visual kanvas aktif'}
                  </p>
                </div>
              </div>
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
                onChange={(e) => onSeek(Number(e.target.value))}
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

        {/* Right Column: Synchronized Lyrics with 3-Tier Depth Blur */}
        <div className="h-[62vh] overflow-y-auto px-4 py-20 no-scrollbar space-y-5">
          {lyricLines.length > 0 ? (
            lyricLines.map((line, idx) => {
              const distance = activeLyricIndex < 0 ? 2 : Math.abs(idx - activeLyricIndex);
              const isActive = idx === activeLyricIndex;
              const tierStyle =
                distance === 0
                  ? { opacity: 1, filter: 'blur(0px)', scale: 1.03 }
                  : distance === 1
                    ? { opacity: 0.55, filter: 'blur(1px)', scale: 0.99 }
                    : { opacity: 0.25, filter: 'blur(2.5px)', scale: 0.96 };

              return (
                <motion.button
                  key={`${line.timeMs}-${idx}`}
                  ref={isActive ? activeLineRef : undefined}
                  type="button"
                  onClick={() => onSeekToLyric(line)}
                  animate={tierStyle}
                  transition={{ duration: 0.28, ease: [0.16, 1, 0.3, 1] }}
                  className="block w-full text-left origin-left text-[26px] leading-snug font-semibold tracking-tight text-white cursor-pointer hover:opacity-90"
                >
                  {line.text}
                </motion.button>
              );
            })
          ) : (
            <div className="h-full flex items-center justify-center text-white/45 text-[14px]">
              Lirik tersinkronisasi belum tersedia untuk lagu ini.
            </div>
          )}
        </div>
      </div>
    </motion.div>
  );
}
