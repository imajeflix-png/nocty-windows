import { useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import { Heart, Loader2, Pause, Play, SkipBack, SkipForward } from 'lucide-react';
import { emitPlayerCommand, onPlayerState } from '../lib/desktopBridge';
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
  const [isPinned, setIsPinned] = useState(false);
  const [activeTab, setActiveTab] = useState<'now' | 'queue' | 'lyrics'>('now');
  const isExpanded = isHovered || isPinned;
  const now = new Date();
  const isLoading = playerState.state === 'RESOLVING' || playerState.state === 'BUFFERING';
  const hasTrack = Boolean(playerState.trackId || playerState.title);
  const idleText = playerState.activeLyricText || playerState.title || 'NOCTY · Siap Diputar';

  useEffect(() => {
    document.documentElement.classList.add('dark');
    document.documentElement.style.backgroundColor = 'transparent';
    document.body.style.backgroundColor = 'transparent';
    const rootEl = document.getElementById('root');
    if (rootEl) rootEl.style.backgroundColor = 'transparent';
    const unlisten = onPlayerState(setPlayerState);
    void emitPlayerCommand({ type: 'REQUEST_STATE' });
    return () => unlisten();
  }, []);

  return (
    <div className="w-screen h-screen bg-transparent flex items-start justify-center select-none overflow-hidden">
      <motion.section
        aria-label="NOCTY Dynamic Island"
        onMouseEnter={() => setIsHovered(true)}
        onMouseLeave={() => setIsHovered(false)}
        onFocus={() => setIsHovered(true)}
        onBlur={(event) => {
          if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setIsHovered(false);
        }}
        animate={{
          width: isExpanded ? 520 : 272,
          height: isExpanded ? 190 : 42,
          borderRadius: isExpanded ? [18, 18, 28, 28] : [0, 0, 16, 16],
        }}
        transition={APPLE_SPRING}
        className="relative overflow-hidden bg-black/85 backdrop-blur-xl border border-t-0 border-white/15 shadow-[0_18px_42px_rgba(0,0,0,0.55)] text-white"
      >
        {!isExpanded ? (
          <div className="w-full h-[42px] px-2.5 flex items-center gap-2.5 rounded-b-2xl">
            <CoverArtwork src={playerState.coverUrl} alt={playerState.title || 'NOCTY'} className="w-7 h-7" roundedClassName="rounded-full" />
            {playerState.isPlaying && (
              <div className="flex items-end gap-0.5 h-3 shrink-0" aria-label="Sedang memutar">
                <motion.span animate={{ height: [3, 12, 5] }} transition={{ repeat: Infinity, duration: 0.7 }} className="w-0.5 bg-white/80 rounded-full" />
                <motion.span animate={{ height: [8, 4, 12] }} transition={{ repeat: Infinity, duration: 0.55 }} className="w-0.5 bg-white/80 rounded-full" />
                <motion.span animate={{ height: [5, 10, 3] }} transition={{ repeat: Infinity, duration: 0.65 }} className="w-0.5 bg-white/80 rounded-full" />
              </div>
            )}
            <span className="flex-1 min-w-0 text-[12px] font-medium truncate">{idleText}</span>
            <button type="button" onClick={() => void emitPlayerCommand({ type: 'TOGGLE_PLAY' })} aria-label={playerState.isPlaying ? 'Jeda lagu' : 'Putar lagu'} className="w-6 h-6 rounded-full bg-white/[0.12] flex items-center justify-center shrink-0">
              {isLoading ? <Loader2 className="w-3 h-3 animate-spin" /> : playerState.isPlaying ? <Pause className="w-3 h-3 fill-current" /> : <Play className="w-3 h-3 fill-current ml-0.5" />}
            </button>
          </div>
        ) : (
          <div className="w-full h-full px-4 py-3 flex flex-col gap-2" onDoubleClick={() => setIsPinned((pinned) => !pinned)}>
            <div className="flex items-center justify-center gap-1">
              {([['now', 'Now Playing'], ['queue', 'Antrean'], ['lyrics', 'Lirik']] as const).map(([tab, label]) => (
                <button key={tab} type="button" onClick={(event) => { event.stopPropagation(); setActiveTab(tab); }} className={`px-2.5 h-6 rounded-full text-[10px] ${activeTab === tab ? 'bg-white/15 text-white' : 'text-white/55'}`}>{label}</button>
              ))}
            </div>
            <div className="grid grid-cols-[1fr_150px] gap-3 flex-1 min-h-0">
              <div className="min-w-0 flex gap-3">
                <CoverArtwork src={playerState.coverUrl} alt={playerState.title || 'NOCTY'} className="w-16 h-16 shrink-0" roundedClassName="rounded-xl" />
                <div className="min-w-0 flex-1">
                  <div className="text-[13px] font-semibold truncate">{playerState.title || 'Belum ada lagu aktif'}</div>
                  <div className="text-[11px] text-white/60 truncate">{playerState.artist || 'NOCTY Desktop'}</div>
                  <div className="flex items-center gap-1 mt-2">
                    <button type="button" onClick={(event) => { event.stopPropagation(); void emitPlayerCommand({ type: 'PREV' }); }} disabled={!hasTrack} className="w-7 h-7 rounded-full bg-white/10 flex items-center justify-center disabled:opacity-35"><SkipBack className="w-3.5 h-3.5 fill-current" /></button>
                    <button type="button" onClick={(event) => { event.stopPropagation(); void emitPlayerCommand({ type: 'TOGGLE_PLAY' }); }} disabled={!hasTrack} className="w-8 h-8 rounded-full bg-white text-black flex items-center justify-center disabled:opacity-40">
                      {isLoading ? <Loader2 className="w-4 h-4 animate-spin" /> : playerState.isPlaying ? <Pause className="w-4 h-4 fill-current" /> : <Play className="w-4 h-4 fill-current" />}
                    </button>
                    <button type="button" onClick={(event) => { event.stopPropagation(); void emitPlayerCommand({ type: 'NEXT' }); }} disabled={!hasTrack} className="w-7 h-7 rounded-full bg-white/10 flex items-center justify-center disabled:opacity-35"><SkipForward className="w-3.5 h-3.5 fill-current" /></button>
                    <button type="button" onClick={(event) => { event.stopPropagation(); void emitPlayerCommand({ type: 'TOGGLE_LIKE' }); }} className={`w-7 h-7 rounded-full flex items-center justify-center ${playerState.isLiked ? 'text-rose-400' : 'text-white/75'}`}><Heart className={`w-3.5 h-3.5 ${playerState.isLiked ? 'fill-current' : ''}`} /></button>
                  </div>
                </div>
              </div>
              <div className="border-l border-white/10 pl-3">
                <div className="text-[16px] font-semibold tabular-nums">{now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</div>
                <div className="text-[10px] text-white/55">{now.toLocaleDateString([], { weekday: 'long', day: 'numeric', month: 'short' })}</div>
                <div className="mt-3 text-[10px] leading-relaxed text-white/75 line-clamp-3">{activeTab === 'queue' ? 'Antrean tersinkron dengan pemutar utama.' : (playerState.activeLyricText || 'Belum ada cuplikan lirik')}</div>
              </div>
            </div>
          </div>
        )}
      </motion.section>
    </div>
  );
}
