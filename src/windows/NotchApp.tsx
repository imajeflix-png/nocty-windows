import { AnimatePresence, motion } from 'framer-motion';
import { useEffect, useRef, useState } from 'react';
import { Heart, Loader2, Pause, Play, SkipBack, SkipForward } from 'lucide-react';
import { getCurrentWindow, LogicalPosition, LogicalSize } from '@tauri-apps/api/window';
import { emitPlayerCommand, onPlayerState } from '../lib/desktopBridge';
import { isDesktopRuntime } from '../lib/desktopBridge';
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
      enabled: parsed.enabled ?? true,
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
  const panelRef = useRef<HTMLElement | null>(null);
  const expanded = hovered || pinned;
  const isNotch = config.shapeModel === 'notch';
  const isGlass = config.style !== 'oled_black';
  const now = new Date();

  useEffect(() => {
    document.documentElement.classList.add('dark');
    document.documentElement.style.backgroundColor = 'transparent';
    document.body.style.backgroundColor = 'transparent';
    const root = document.getElementById('root');
    if (root) root.style.backgroundColor = 'transparent';
    const unlisten = onPlayerState((state) => setPlayerState(state));
    void emitPlayerCommand({ type: 'REQUEST_STATE' });
    const refreshConfig = () => setConfig(loadNotchConfig());
    window.addEventListener('storage', refreshConfig);
    return () => {
      unlisten();
      window.removeEventListener('storage', refreshConfig);
    };
  }, []);

  const isLoading = playerState.state === 'RESOLVING' || playerState.state === 'BUFFERING';
  const idleText = playerState.activeLyricText || playerState.title || 'NOCTY · Siap Diputar';
  const sizeScale = config.size === 'small' ? 0.86 : config.size === 'large' ? 1.16 : 1;
  const panelWidth = (expanded ? 520 : 272) * sizeScale;
  const panelHeight = expanded ? 190 : 42;
  const panelStyle = isGlass
    ? 'bg-white/10 backdrop-blur-2xl saturate-150 border border-white/35'
    : 'bg-black/95 backdrop-blur-xl border border-white/15';

  useEffect(() => {
    if (!isDesktopRuntime()) return;
    const win = getCurrentWindow();
    const width = Math.ceil(panelWidth + (isNotch ? 32 : 32));
    const height = Math.ceil((expanded ? panelHeight : 42) + (isNotch ? 16 : 24));

    const resizeAndCenter = async () => {
      try {
        await win.setIgnoreCursorEvents(false);
        await win.setSize(new LogicalSize(width, height));
        const monitor = await win.currentMonitor();
        if (monitor) {
          const scale = monitor.scaleFactor || 1;
          const monitorWidth = monitor.size.width / scale;
          const monitorHeight = monitor.size.height / scale;
          const monitorX = monitor.position.x / scale;
          const monitorY = monitor.position.y / scale;
          await win.setPosition(
            new LogicalPosition(
              monitorX + (monitorWidth - width) / 2 + (config.offsetX ?? 0),
              isNotch ? monitorY : monitorY + 8 + (config.offsetY ?? 0)
            )
          );
        }
      } catch {
        // Preview/browser and restricted Tauri contexts remain usable.
      }
    };
    void resizeAndCenter();
  }, [expanded, panelWidth, panelHeight, isNotch, config.offsetX, config.offsetY]);

  return (
    <div className="w-screen h-screen bg-transparent pointer-events-none flex items-start justify-center select-none overflow-hidden">
      <motion.section
        ref={panelRef}
        aria-label="NOCTY Dynamic Island"
        onMouseEnter={() => setHovered(true)}
        onMouseLeave={() => setHovered(false)}
        onClick={() => setPinned((value) => !value)}
        animate={{
          width: panelWidth,
          height: panelHeight,
          marginTop: isNotch ? 0 : 8 + (config.offsetY ?? 0),
          borderRadius: expanded
            ? isNotch ? [0, 0, 28, 28] : [28, 28, 28, 28]
            : isNotch ? [0, 0, 24, 24] : [9999, 9999, 9999, 9999],
          x: config.offsetX ?? 0,
        }}
        transition={MORPH_SPRING}
        className={`pointer-events-auto relative overflow-visible text-white drop-shadow-[0_1px_3px_rgba(0,0,0,0.45)] ${panelStyle} ${
          isNotch ? 'rounded-b-[24px]' : 'rounded-full'
        } shadow-[inset_0_1px_1px_rgba(255,255,255,0.6),inset_0_-1px_2px_rgba(255,255,255,0.2),0_18px_40px_rgba(0,0,0,0.35)]`}
      >
        {isNotch && (
          <>
            <span aria-hidden="true" className="pointer-events-none absolute -left-3 top-0 w-3 h-3 rounded-br-full bg-white/15" />
            <span aria-hidden="true" className="pointer-events-none absolute -right-3 top-0 w-3 h-3 rounded-bl-full bg-white/15" />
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
              className="w-full h-full px-4 py-3 flex flex-col gap-2 overflow-hidden rounded-[28px]"
            >
              <div className="flex items-center justify-center gap-1">
                {([['now', 'Now Playing'], ['queue', 'Antrean'], ['lyrics', 'Lirik']] as const).map(([tab, label]) => (
                  <button key={tab} type="button" onClick={(event) => { event.stopPropagation(); setActiveTab(tab); }} className="relative px-2.5 h-6 rounded-full text-[10px]">
                    {activeTab === tab && <motion.span layoutId="notch-tab" transition={{ type: 'spring', stiffness: 420, damping: 32, mass: 0.8 }} className="absolute inset-0 rounded-full bg-white/18 backdrop-blur-md border border-white/35" />}
                    <span className="relative z-10">{label}</span>
                  </button>
                ))}
              </div>
              <div className="grid grid-cols-[1fr_150px] gap-3 flex-1 min-h-0">
                <div className="flex min-w-0 gap-3">
                  <CoverArtwork src={playerState.coverUrl} alt={playerState.title || 'NOCTY'} className="w-16 h-16 shrink-0" roundedClassName="rounded-xl" />
                  <div className="min-w-0 flex-1">
                    <div className="text-[13px] font-semibold truncate">{playerState.title || 'Belum ada lagu aktif'}</div>
                    <div className="text-[11px] text-white/60 truncate">{playerState.artist || 'NOCTY Desktop'}</div>
                    <div className="flex items-center gap-1 mt-2">
                      <button type="button" onClick={(event) => { event.stopPropagation(); void emitPlayerCommand({ type: 'PREV' }); }} className="w-7 h-7 rounded-full bg-white/10 flex items-center justify-center"><SkipBack className="w-3.5 h-3.5 fill-current" /></button>
                      <button type="button" onClick={(event) => { event.stopPropagation(); void emitPlayerCommand({ type: 'TOGGLE_PLAY' }); }} className="w-8 h-8 rounded-full bg-white text-black flex items-center justify-center">{playerState.isPlaying ? <Pause className="w-4 h-4 fill-current" /> : <Play className="w-4 h-4 fill-current" />}</button>
                      <button type="button" onClick={(event) => { event.stopPropagation(); void emitPlayerCommand({ type: 'NEXT' }); }} className="w-7 h-7 rounded-full bg-white/10 flex items-center justify-center"><SkipForward className="w-3.5 h-3.5 fill-current" /></button>
                      <button type="button" onClick={(event) => { event.stopPropagation(); void emitPlayerCommand({ type: 'TOGGLE_LIKE' }); }} className={`w-7 h-7 rounded-full flex items-center justify-center ${playerState.isLiked ? 'text-rose-400' : 'text-white/75'}`}><Heart className={`w-3.5 h-3.5 ${playerState.isLiked ? 'fill-current' : ''}`} /></button>
                    </div>
                  </div>
                </div>
                <div className="border-l border-white/10 pl-3">
                  <div className="text-[16px] font-semibold tabular-nums">{now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</div>
                  <div className="text-[10px] text-white/55">{now.toLocaleDateString([], { weekday: 'long', day: 'numeric', month: 'short' })}</div>
                  <div className="mt-3 text-[10px] leading-relaxed text-white/75 line-clamp-3">{activeTab === 'queue' ? 'Antrean tersinkron dengan pemutar utama.' : playerState.activeLyricText || 'Belum ada cuplikan lirik'}</div>
                </div>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </motion.section>
    </div>
  );
}
