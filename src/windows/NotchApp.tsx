import { useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import { Loader2, Pause, Play, SkipBack, SkipForward } from 'lucide-react';
import {
  emitPlayerCommand,
  onPlayerState,
} from '../lib/desktopBridge';
import { formatTime } from '../lib/playerLogic';
import type { PlayerStatePayload } from '../types/music';
import { CoverArtwork } from '../components/common/CoverArtwork';
import { APPLE_SPRING } from '../components/common/MotionPrimitives';

const INITIAL_NOTCH_STATE: PlayerStatePayload = {
  state: 'IDLE',
  isPlaying: false,
  trackId: null,
  title: '',
  artist: '',
  coverUrl: '',
  currentTimeSec: 0,
  durationSec: 0,
  activeLyricText: '',
};

export function NotchApp() {
  const [playerState, setPlayerState] = useState<PlayerStatePayload>(INITIAL_NOTCH_STATE);
  const [isHovered, setIsHovered] = useState(false);

  useEffect(() => {
    document.documentElement.classList.add('dark');
    document.documentElement.style.backgroundColor = 'transparent';
    document.body.style.backgroundColor = 'transparent';
    const rootEl = document.getElementById('root');
    if (rootEl) {
      rootEl.style.backgroundColor = 'transparent';
    }
    const unlisten = onPlayerState((nextState) => {
      setPlayerState(nextState);
    });
    void emitPlayerCommand({ type: 'REQUEST_STATE' });
    return () => {
      unlisten();
    };
  }, []);

  const isLoading =
    playerState.state === 'RESOLVING' || playerState.state === 'BUFFERING';
  const safeDuration = playerState.durationSec > 0 ? playerState.durationSec : 30;
  const clampedTime = Math.min(playerState.currentTimeSec, safeDuration);
  const progressPct =
    safeDuration > 0 ? Math.min(100, Math.max(0, (clampedTime / safeDuration) * 100)) : 0;

  const hasTrack = Boolean(playerState.trackId || playerState.title);
  const idleText =
    playerState.activeLyricText || playerState.title || 'NOCTY · Siap Diputar';

  return (
    <div className="w-screen h-screen bg-transparent flex items-start justify-center pt-2 px-3 select-none overflow-hidden">
      <motion.section
        aria-label="NOCTY Dynamic Island"
        onMouseEnter={() => setIsHovered(true)}
        onMouseLeave={() => setIsHovered(false)}
        onFocus={() => setIsHovered(true)}
        onBlur={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
            setIsHovered(false);
          }
        }}
        animate={{
          width: isHovered ? 410 : 272,
          height: isHovered ? 114 : 42,
          borderRadius: isHovered ? 26 : 9999,
        }}
        transition={APPLE_SPRING}
        className="relative overflow-hidden bg-[#101014]/90 backdrop-blur-3xl saturate-150 border border-white/[0.16] shadow-[inset_0_1px_0_rgba(255,255,255,0.28),0_18px_42px_rgba(0,0,0,0.55)] text-white flex flex-col justify-center"
      >
        {!isHovered ? (
          /* Idle Mode: Small Cover + 1 Line of Active Synchronized Lyric */
          <div className="w-full h-full px-2.5 flex items-center gap-2.5 min-w-0">
            <CoverArtwork
              src={playerState.coverUrl}
              alt={playerState.title || 'NOCTY'}
              className="w-7 h-7"
              roundedClassName="rounded-full"
            />
            <span className="flex-1 min-w-0 text-[12px] font-medium text-white/95 truncate">
              {idleText}
            </span>
            <button
              type="button"
              onClick={() => void emitPlayerCommand({ type: 'TOGGLE_PLAY' })}
              aria-label={playerState.isPlaying ? 'Jeda lagu' : 'Putar lagu'}
              className="w-6 h-6 rounded-full bg-white/[0.12] hover:bg-white/[0.2] flex items-center justify-center shrink-0 cursor-pointer"
            >
              {isLoading ? (
                <Loader2 className="w-3 h-3 animate-spin" aria-hidden="true" />
              ) : playerState.isPlaying ? (
                <Pause className="w-3 h-3 fill-current" aria-hidden="true" />
              ) : (
                <Play className="w-3 h-3 fill-current ml-0.5" aria-hidden="true" />
              )}
            </button>
          </div>
        ) : (
          /* Hover Mode: Track Info + Prev/Play/Next + Flat Thin Seek Bar */
          <div className="w-full h-full px-4 py-3 flex flex-col justify-between gap-2 min-w-0">
            <div className="flex items-center justify-between gap-3 min-w-0">
              <div className="flex items-center gap-2.5 min-w-0 flex-1">
                <CoverArtwork
                  src={playerState.coverUrl}
                  alt={playerState.title || 'NOCTY'}
                  className="w-11 h-11"
                  roundedClassName="rounded-xl"
                />
                <div className="min-w-0 flex-1">
                  <div className="text-[13px] font-semibold text-white truncate">
                    {playerState.title || 'Belum ada lagu aktif'}
                  </div>
                  <div className="text-[11px] text-white/60 truncate">
                    {playerState.activeLyricText || playerState.artist || 'NOCTY Desktop'}
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => void emitPlayerCommand({ type: 'PREV' })}
                  aria-label="Lagu sebelumnya"
                  disabled={!hasTrack}
                  className="w-7 h-7 rounded-full flex items-center justify-center text-white/75 hover:text-white hover:bg-white/[0.1] disabled:opacity-35 transition-colors cursor-pointer"
                >
                  <SkipBack className="w-3.5 h-3.5 fill-current" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  onClick={() => void emitPlayerCommand({ type: 'TOGGLE_PLAY' })}
                  aria-label={playerState.isPlaying ? 'Jeda lagu' : 'Putar lagu'}
                  disabled={!hasTrack}
                  className="w-8 h-8 rounded-full bg-white text-black flex items-center justify-center hover:scale-105 active:scale-95 disabled:opacity-40 transition-transform cursor-pointer"
                >
                  {isLoading ? (
                    <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                  ) : playerState.isPlaying ? (
                    <Pause className="w-4 h-4 fill-current" aria-hidden="true" />
                  ) : (
                    <Play className="w-4 h-4 fill-current ml-0.5" aria-hidden="true" />
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => void emitPlayerCommand({ type: 'NEXT' })}
                  aria-label="Lagu berikutnya"
                  disabled={!hasTrack}
                  className="w-7 h-7 rounded-full flex items-center justify-center text-white/75 hover:text-white hover:bg-white/[0.1] disabled:opacity-35 transition-colors cursor-pointer"
                >
                  <SkipForward className="w-3.5 h-3.5 fill-current" aria-hidden="true" />
                </button>
              </div>
            </div>

            {/* Flat Thin Seek Bar (No Waveforms) */}
            <div className="flex items-center gap-2 min-w-0">
              <span className="text-[10px] text-white/55 tabular-nums w-7 text-right shrink-0">
                {formatTime(clampedTime)}
              </span>
              <div className="relative flex-1 min-w-0 h-3.5 flex items-center group">
                <div className="w-full h-[3px] rounded-full bg-white/[0.2] overflow-hidden">
                  <div
                    className="h-full bg-white rounded-full transition-[width] duration-75"
                    style={{ width: `${progressPct}%` }}
                  />
                </div>
                <input
                  type="range"
                  aria-label="Posisi lagu notch"
                  min={0}
                  max={safeDuration}
                  step={0.25}
                  value={clampedTime}
                  disabled={!hasTrack}
                  onChange={(e) =>
                    void emitPlayerCommand({
                      type: 'SEEK',
                      seekTimeSec: Number(e.target.value),
                    })
                  }
                  className="nocty-flat-range absolute inset-0 w-full h-full opacity-0 group-hover:opacity-100 focus:opacity-100 transition-opacity"
                />
              </div>
              <span className="text-[10px] text-white/55 tabular-nums w-7 shrink-0">
                {formatTime(safeDuration)}
              </span>
            </div>
          </div>
        )}
      </motion.section>
    </div>
  );
}
