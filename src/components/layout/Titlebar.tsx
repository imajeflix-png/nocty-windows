import { useEffect, useState } from 'react';
import { Disc3, Minus, Square, X } from 'lucide-react';
import {
  closeDesktopWindow,
  minimizeDesktopWindow,
  toggleMaximizeDesktopWindow,
} from '../../lib/desktopBridge';

interface TitlebarProps {
  forceLightControls?: boolean;
}

export function useIsWindowMaximized(): boolean {
  const [isMaximized, setIsMaximized] = useState(false);

  useEffect(() => {
    const check = () => {
      if (typeof window === 'undefined') return;
      const availW = window.screen?.availWidth ?? window.innerWidth;
      const availH = window.screen?.availHeight ?? window.innerHeight;
      const matchesScreen =
        window.outerWidth >= availW - 4 && window.outerHeight >= availH - 4;
      setIsMaximized(matchesScreen);
    };

    check();
    window.addEventListener('resize', check);
    return () => window.removeEventListener('resize', check);
  }, []);

  return isMaximized;
}

export function Titlebar({ forceLightControls = false }: TitlebarProps) {
  const iconBtnClass = forceLightControls
    ? 'text-white/75 hover:text-white hover:bg-white/[0.14]'
    : 'text-slate-900/70 hover:text-slate-900 hover:bg-slate-900/10 dark:text-white/75 dark:hover:text-white dark:hover:bg-white/[0.14]';

  const closeBtnClass = forceLightControls
    ? 'text-white/75 hover:text-white hover:bg-rose-500/80'
    : 'text-slate-900/70 hover:text-white hover:bg-rose-500/85 dark:text-white/75 dark:hover:text-white dark:hover:bg-rose-500/80';

  const brandTextClass = forceLightControls
    ? 'text-white/80'
    : 'text-slate-900/75 dark:text-white/80';

  return (
    <div
      data-tauri-drag-region
      role="banner"
      aria-label="Window titlebar"
      className="fixed top-0 left-0 right-0 z-[9999] h-9 px-3 bg-transparent backdrop-blur-md flex items-center justify-between select-none"
    >
      {/* Left Brand Mark */}
      <div
        data-tauri-drag-region
        className={`flex items-center gap-2 pointer-events-none ${brandTextClass}`}
      >
        <Disc3 className="w-3.5 h-3.5 shrink-0 opacity-85" aria-hidden="true" />
        <span className="text-[11px] font-medium tracking-[0.14em] uppercase">NOCTY</span>
      </div>

      {/* Empty draggable spacer */}
      <div data-tauri-drag-region className="flex-1 h-full" />

      {/* Right Window Controls (always clickable above every overlay/modal) */}
      <div className="flex items-center gap-1 pointer-events-auto">
        <button
          type="button"
          onClick={() => void minimizeDesktopWindow()}
          aria-label="Minimize window"
          title="Minimize"
          className={`w-8 h-6 rounded-md flex items-center justify-center transition-colors cursor-pointer ${iconBtnClass}`}
        >
          <Minus className="w-3.5 h-3.5" aria-hidden="true" />
        </button>

        <button
          type="button"
          onClick={() => void toggleMaximizeDesktopWindow()}
          aria-label="Maximize or restore window"
          title="Maximize"
          className={`w-8 h-6 rounded-md flex items-center justify-center transition-colors cursor-pointer ${iconBtnClass}`}
        >
          <Square className="w-3 h-3" aria-hidden="true" />
        </button>

        <button
          type="button"
          onClick={() => void closeDesktopWindow()}
          aria-label="Close window"
          title="Close"
          className={`w-8 h-6 rounded-md flex items-center justify-center transition-colors cursor-pointer ${closeBtnClass}`}
        >
          <X className="w-3.5 h-3.5" aria-hidden="true" />
        </button>
      </div>
    </div>
  );
}
