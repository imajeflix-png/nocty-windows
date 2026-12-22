import { AnimatePresence, motion } from 'framer-motion';
import { useEffect, useRef, useState } from 'react';
import { Heart, Loader2, Pause, Play, SkipBack, SkipForward } from 'lucide-react';
import { getCurrentWindow, PhysicalPosition, PhysicalSize } from '@tauri-apps/api/window';
import { listen, type UnlistenFn } from '@tauri-apps/api/event';
import { emitPlayerCommand, onPlayerState } from '../lib/desktopBridge';
import { isDesktopRuntime } from '../lib/desktopBridge';
import { LiquiGlass } from '@liqui-design/glass';
import { DYNAMIC_ISLAND_STORAGE_KEY, type DynamicIslandConfig } from '../lib/dynamicIslandConfig';
import type { PlayerStatePayload } from '../types/music';
import { CoverArtwork } from '../components/common/CoverArtwork';

const INITIAL_STATE: PlayerStatePayload = {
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

const MORPH_SPRING = { type: 'spring' as const, stiffness: 320, damping: 22, mass: 0.9 };
const CONTENT_TRANSITION = { type: 'spring' as const, stiffness: 420, damping: 32 };

function loadNotchConfig(): DynamicIslandConfig {
  try {
    const parsed = JSON.parse(localStorage.getItem(DYNAMIC_ISLAND_STORAGE_KEY) || '{}') as DynamicIslandConfig;
    return {
      enabled: parsed.enabled ?? false,
      displayMode: parsed.displayMode ?? 'playing',
      style: parsed.style === 'oled_black' || parsed.style === 'oled' ? 'oled_black' : 'liquid_glass_blur',
      shapeModel: parsed.shapeModel === 'notch' ? 'notch' : 'island',
      capsuleMode: parsed.capsuleMode ?? 'capsule',
      size: parsed.size ?? 'standard',
      offsetX: parsed.offsetX ?? 0,
      offsetY: parsed.offsetY ?? 0,
    };
  } catch {
    return { enabled: true, displayMode: 'playing', style: 'liquid_glass_blur', shapeModel: 'island', capsuleMode: 'capsule', size: 'standard', offsetX: 0, offsetY: 0 };
  }
}

export function NotchApp() {
  const [playerState, setPlayerState] = useState<PlayerStatePayload>(INITIAL_STATE);
  const [hovered, setHovered] = useState(false);
  const [pinned, setPinned] = useState(false);
  const [activeTab, setActiveTab] = useState<'now' | 'queue' | 'lyrics'>('now');
  const [config, setConfig] = useState<DynamicIslandConfig>(() => loadNotchConfig());
  const [closeDelay, setCloseDelay] = useState(() => {
    try {
      const prefs = JSON.parse(localStorage.getItem('nocty_android_v157_preferences') || '{}') as Record<string, unknown>;
      const raw = prefs['di-delay'];
      return typeof raw === 'string' ? Number.parseInt(raw, 10) || 150 : 150;
    } catch {
      return 150;
    }
  });
  const panelRef = useRef<HTMLElement | null>(null);
  const closeTimerRef = useRef<number | null>(null);
  const expanded = hovered || pinned;
  const isNotch = config.shapeModel === 'notch';
  const isGlass = config.style !== 'oled_black';
  const now = new Date();
  const lyrics = playerState.lyrics ?? [];
  const activeLyricIndex = lyrics.reduce(
    (active, lyric, index) => (lyric.time <= playerState.currentTimeSec ? index : active),
    -1
  );
  const queue = playerState.queue ?? [];

  useEffect(() => {
    document.documentElement.classList.add('dark');
    document.documentElement.style.backgroundColor = 'transparent';
    document.body.style.backgroundColor = 'transparent';
    const root = document.getElementById('root');
    if (root) root.style.backgroundColor = 'transparent';
    const unlisten = onPlayerState((state) => setPlayerState(state));
    void emitPlayerCommand({ type: 'REQUEST_STATE' });
    const refreshConfig = () => {
      setConfig(loadNotchConfig());
      try {
        const prefs = JSON.parse(localStorage.getItem('nocty_android_v157_preferences') || '{}') as Record<string, unknown>;
        setCloseDelay(typeof prefs['di-delay'] === 'string' ? Number.parseInt(prefs['di-delay'] as string, 10) || 150 : 150);
      } catch {}
    };
    window.addEventListener('storage', refreshConfig);
    let tauriUnlisten: UnlistenFn | undefined;
    if (isDesktopRuntime()) {
      void listen('nocty-settings-updated', refreshConfig)
        .then((unlisten) => {
          tauriUnlisten = unlisten;
        })
        .catch(() => {});
    }
    return () => {
      unlisten();
      window.removeEventListener('storage', refreshConfig);
      tauriUnlisten?.();
    };
  }, []);

  const isLoading = playerState.state === 'RESOLVING' || playerState.state === 'BUFFERING';
  const idleText = playerState.activeLyricText || playerState.title || 'NOCTY · Siap Diputar';
  const sizeScale = config.size === 'small' ? 0.86 : config.size === 'large' ? 1.16 : 1;
  const panelWidth = (expanded ? 520 : 272) * sizeScale;
  const panelHeight = expanded ? 190 : 42;
  const panelStyle = isGlass
    ? 'bg-[#0e0f14]/82 border border-white/20'
    : 'bg-[#050507]/95 border border-white/15';

  useEffect(() => {
    if (!isDesktopRuntime()) return;
    const win = getCurrentWindow();
    const resizeAndCenter = async () => {
      try {
        await win.setIgnoreCursorEvents(false);
        const monitor = await win.currentMonitor();
        if (!monitor) return;
        const scale = monitor.scaleFactor || 1;
        const targetWidth = Math.round(680 * scale);
        const targetHeight = Math.round(280 * scale);
        await win.setSize(new PhysicalSize(targetWidth, targetHeight));
        const offsetX = Math.round((config.offsetX ?? 0) * scale);
        await win.setPosition(
          new PhysicalPosition(
            monitor.position.x + Math.round((monitor.size.width - targetWidth) / 2) + offsetX,
            monitor.position.y + (isNotch ? 0 : Math.round(8 * scale) + Math.round((config.offsetY ?? 0) * scale))
          )
        );
      } catch {
        // Preview/browser and restricted Tauri contexts remain usable.
      }
    };
    void resizeAndCenter();
  }, [isNotch, config.offsetX, config.offsetY]);

  return (
    <div className="fixed inset-0 flex justify-center items-start bg-transparent pointer-events-none select-none">
      <motion.section
        ref={panelRef}
        aria-label="NOCTY Dynamic Island"
        onMouseEnter={() => {
          if (closeTimerRef.current) window.clearTimeout(closeTimerRef.current);
          setHovered(true);
        }}
        onMouseLeave={() => {
          closeTimerRef.current = window.setTimeout(() => setHovered(false), closeDelay);
        }}
        onClick={(event) => {
          if ((event.target as HTMLElement).closest('button')) return;
          setPinned((value) => !value);
        }}
        animate={{
          width: panelWidth,
          height: panelHeight,
          marginTop: isNotch ? 0 : 8 + (config.offsetY ?? 0),
          borderRadius: expanded
            ? isNotch ? [0, 0, 28, 28] : [28, 28, 28, 28]
            : isNotch ? [0, 0, 24, 24] : [9999, 9999, 9999, 9999],
          x: config.offsetX ?? 0,
        }}
        style={{ transformOrigin: 'top center' }}
        transition={MORPH_SPRING}
        className={`pointer-events-auto relative overflow-hidden text-white ${panelStyle} ${
          isNotch ? 'rounded-b-[24px]' : 'rounded-full'
        } shadow-[0_12px_32px_rgba(0,0,0,0.38),0_2px_8px_rgba(0,0,0,0.25)]`}
      >
        {isGlass && (
          <LiquiGlass
            material="frost"
            frost={0.08}
            refraction={140}
            dispersion={0.05}
            radius={isNotch ? 24 : 9999}
            corner={isNotch ? 'squircle' : 'round'}
            className="absolute inset-0 pointer-events-none opacity-95"
            contentClassName="w-full h-full"
          />
        )}
        {isGlass && playerState.coverUrl && (
          <img
            src={playerState.coverUrl}
            alt=""
            aria-hidden="true"
            referrerPolicy="no-referrer"
            className="pointer-events-none absolute inset-0 w-full h-full object-cover scale-125 blur-[48px] opacity-32"
          />
        )}
        {isGlass && (
          <div className="pointer-events-none absolute inset-0 bg-gradient-to-br from-white/12 via-transparent to-white/5" />
        )}
        <div className="pointer-events-none absolute inset-0 shadow-[inset_0_1px_0_rgba(255,255,255,0.45),inset_0_-1px_0_rgba(255,255,255,0.08)]" />
        {isNotch && (
          <>
            <span aria-hidden="true" className="pointer-events-none absolute -left-3 top-0 w-3 h-3 bg-[radial-gradient(circle_at_bottom_right,transparent_70%,rgba(255,255,255,0.12)_72%)]" />
            <span aria-hidden="true" className="pointer-events-none absolute -right-3 top-0 w-3 h-3 bg-[radial-gradient(circle_at_bottom_left,transparent_70%,rgba(255,255,255,0.12)_72%)]" />
          </>
        )}
        <AnimatePresence mode="wait" initial={false}>
          {!expanded ? (
            <motion.div
              key="idle"
              initial={{ opacity: 0, scale: 0.92, filter: 'blur(6px)' }}
              animate={{ opacity: 1, scale: 1, filter: 'blur(0px)' }}
              exit={{ opacity: 0, scale: 0.92, filter: 'blur(6px)' }}
              transition={CONTENT_TRANSITION}
              className="w-full h-[42px] px-3 flex items-center gap-2.5 overflow-hidden rounded-b-2xl"
            >
              <CoverArtwork src={playerState.coverUrl} alt={playerState.title || 'NOCTY'} className="w-7 h-7" roundedClassName="rounded-full" />
              {playerState.isPlaying && (
                <div className="flex items-end gap-0.5 h-3">
                  {[0.7, 0.55, 0.65].map((duration, index) => (
                    <motion.span key={index} animate={{ height: [3, 12, 5] }} transition={{ repeat: Infinity, duration }} className="w-0.5 bg-white/80 rounded-full" />
                  ))}
                </div>
              )}
              <span className="flex-1 min-w-0 text-[12px] font-medium truncate">{idleText}</span>
              <button type="button" onClick={(event) => { event.stopPropagation(); void emitPlayerCommand({ type: 'TOGGLE_PLAY' }); }} className="w-6 h-6 rounded-full bg-white/[0.12] border border-white/20 flex items-center justify-center">
                {isLoading ? <Loader2 className="w-3 h-3 animate-spin" /> : playerState.isPlaying ? <Pause className="w-3 h-3 fill-current" /> : <Play className="w-3 h-3 fill-current ml-0.5" />}
              </button>
            </motion.div>
          ) : (
            <motion.div
              key="expanded"
              initial={{ opacity: 0, scale: 0.92, filter: 'blur(6px)' }}
              animate={{ opacity: 1, scale: 1, filter: 'blur(0px)' }}
              exit={{ opacity: 0, scale: 0.92, filter: 'blur(6px)' }}
              transition={CONTENT_TRANSITION}
              className="relative z-20 w-full h-full pt-3.5 px-5 pb-4 flex flex-col gap-2 overflow-hidden rounded-[28px]"
              onMouseDown={(event) => event.stopPropagation()}
            >
              <div className="flex justify-center">
                <div className="relative flex p-0.5 rounded-full bg-white/8">
                  {([['now', 'Now Playing'], ['queue', 'Antrean'], ['lyrics', 'Lirik']] as const).map(([tab, label]) => (
                    <button key={tab} type="button" onClick={(event) => { event.stopPropagation(); setActiveTab(tab); }} className="relative px-2.5 h-6 rounded-full text-[10px]">
                      {activeTab === tab && <motion.span layoutId="notch-tab" transition={{ type: 'spring', stiffness: 420, damping: 32, mass: 0.8 }} className="absolute inset-0 rounded-full bg-white/18 backdrop-blur-md border border-white/35" />}
                      <span className="relative z-10">{label}</span>
                    </button>
                  ))}
                </div>
              </div>
              {activeTab === 'queue' ? (
                <div className="max-h-[140px] overflow-y-auto pr-1 space-y-1.5">
                  {queue.length === 0 ? <p className="text-[11px] text-white/50 text-center py-8">Antrean kosong</p> : queue.map((track, index) => (
                    <button key={`${track.id}-${index}`} type="button" onClick={(event) => { event.stopPropagation(); void emitPlayerCommand({ type: 'PLAY_TRACK', trackId: track.id }); }} className="w-full flex items-center gap-2.5 rounded-xl px-2 py-1.5 bg-white/[0.06] hover:bg-white/[0.1] text-left">
                      <CoverArtwork src={track.coverUrl} alt={track.title} className="w-8 h-8 shrink-0" roundedClassName="rounded-lg" />
                      <div className="min-w-0 flex-1"><div className="text-[11px] font-medium truncate">{track.title}</div><div className="text-[9px] text-white/50 truncate">{track.artist}</div></div>
                      <span className="text-[9px] text-white/45 tabular-nums">{Math.floor(track.durationSec / 60)}:{String(Math.floor(track.durationSec % 60)).padStart(2, '0')}</span>
                    </button>
                  ))}
                </div>
              ) : activeTab === 'lyrics' ? (
                <div className="max-h-[140px] overflow-y-auto px-2 space-y-1.5 text-center">
                  {lyrics.length === 0 ? <p className="text-[11px] text-white/50 py-8">Lirik sinkron tidak tersedia</p> : lyrics.map((line, index) => (
                    <div key={`${line.time}-${index}`} className={`text-[11px] leading-snug ${index === activeLyricIndex ? 'text-white font-medium' : 'text-white/40'}`}>{line.text}</div>
                  ))}
                </div>
              ) : (
              <div className="grid grid-cols-[1fr_150px] gap-3 flex-1 min-h-0">
                <div className="flex min-w-0 gap-3">
                  <CoverArtwork src={playerState.coverUrl} alt={playerState.title || 'NOCTY'} className="w-16 h-16 shrink-0" roundedClassName="rounded-xl" />
                  <div className="min-w-0 flex-1">
                    <div className="text-[13px] font-semibold truncate">{playerState.title || 'Belum ada lagu aktif'}</div>
                    <div className="text-[11px] text-white/60 truncate">{playerState.artist || 'NOCTY Desktop'}</div>
                    <div className="mt-1.5 h-[3px] w-full rounded-full bg-white/15 overflow-hidden"><motion.div className="h-full bg-white/80 rounded-full" animate={{ width: `${playerState.durationSec > 0 ? Math.min(100, playerState.currentTimeSec / playerState.durationSec * 100) : 0}%` }} /></div>
                    <AnimatePresence mode="wait"><motion.div key={activeLyricIndex} initial={{ opacity: 0, filter: 'blur(4px)', y: 2 }} animate={{ opacity: 1, filter: 'blur(0px)', y: 0 }} exit={{ opacity: 0, filter: 'blur(4px)' }} transition={{ duration: 0.25 }} className="mt-1.5 text-[9px] text-white/70 truncate">{activeLyricIndex >= 0 ? lyrics[activeLyricIndex]?.text : playerState.activeLyricText}</motion.div></AnimatePresence>
                    <div className="flex items-center gap-1 mt-2">
                      <button type="button" onClick={(event) => { event.stopPropagation(); void emitPlayerCommand({ type: 'PREV' }); }} className="w-7 h-7 rounded-full bg-white/10 flex items-center justify-center"><SkipBack className="w-3.5 h-3.5 fill-current" /></button>
                      <button type="button" onClick={(event) => { event.stopPropagation(); void emitPlayerCommand({ type: 'TOGGLE_PLAY' }); }} className="w-8 h-8 rounded-full bg-white text-black flex items-center justify-center">{playerState.isPlaying ? <Pause className="w-4 h-4 fill-current" /> : <Play className="w-4 h-4 fill-current" />}</button>
                      <button type="button" onClick={(event) => { event.stopPropagation(); void emitPlayerCommand({ type: 'NEXT' }); }} className="w-7 h-7 rounded-full bg-white/10 flex items-center justify-center"><SkipForward className="w-3.5 h-3.5 fill-current" /></button>
                      <button type="button" onClick={(event) => { event.stopPropagation(); void emitPlayerCommand({ type: 'TOGGLE_LIKE' }); }} className={`w-7 h-7 rounded-full flex items-center justify-center ${playerState.isLiked ? 'text-rose-400' : 'text-white/75'}`}><Heart className={`w-3.5 h-3.5 ${playerState.isLiked ? 'fill-current' : ''}`} /></button>
                    </div>
                  </div>
                </div>
                <div className="border-l border-white/10 pl-3">
                  <div className="text-2xl font-semibold tabular-nums tracking-tight text-white/95">{now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</div>
                  <div className="text-[11px] uppercase tracking-wider text-white/50">{now.toLocaleDateString([], { weekday: 'long', day: 'numeric', month: 'short' })}</div>
                </div>
              </div>
              )}
            </motion.div>
          )}
        </AnimatePresence>
      </motion.section>
    </div>
  );
}
