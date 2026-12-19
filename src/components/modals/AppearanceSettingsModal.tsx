import { useEffect } from 'react';
import { motion } from 'framer-motion';
import { Moon, RotateCcw, Sparkles, Sun, X } from 'lucide-react';
import {
  DEFAULT_GLASS_CONFIG,
  MATERIAL_PRESETS,
  type GlassConfig,
  type MaterialStyle,
  type ThemeMode,
} from '../../lib/glassConfig';
import { APPLE_SPRING } from '../common/MotionPrimitives';

interface AppearanceSettingsModalProps {
  config: GlassConfig;
  onChange: (next: GlassConfig) => void;
  onClose: () => void;
}

export function AppearanceSettingsModal({
  config,
  onChange,
  onClose,
}: AppearanceSettingsModalProps) {
  useEffect(() => {
    const onKeyDown = (evt: KeyboardEvent) => {
      if (evt.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  const setTheme = (theme: ThemeMode) => {
    onChange({ ...config, theme });
  };

  const setMaterial = (material: MaterialStyle) => {
    const preset = MATERIAL_PRESETS[material];
    onChange({
      ...config,
      material,
      bgOpacity: preset.bgOpacity,
      blurPx: preset.blurPx,
    });
  };

  return (
    <motion.div
      role="dialog"
      aria-modal="true"
      aria-label="Pengaturan Tampilan Liquid Glass"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      onClick={onClose}
      className="fixed inset-0 z-50 bg-black/45 backdrop-blur-sm flex items-center justify-center p-4"
    >
      <motion.div
        initial={{ opacity: 0, scale: 0.95, y: 12 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        exit={{ opacity: 0, scale: 0.96, y: 8 }}
        transition={APPLE_SPRING}
        onClick={(e) => e.stopPropagation()}
        className="nocty-glass-panel w-full max-w-[420px] rounded-[26px] p-5 text-slate-900 dark:text-white space-y-5"
      >
        {/* Header */}
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-[16px] font-semibold tracking-tight">Tampilan Kaca</h2>
            <p className="text-[12px] text-slate-900/55 dark:text-white/55">
              Atur tema, material kaca, dan refraksi cahaya secara real-time.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup pengaturan tampilan"
            className="w-8 h-8 rounded-full bg-slate-900/8 dark:bg-white/[0.08] flex items-center justify-center text-slate-900/70 dark:text-white/75 hover:bg-slate-900/14 dark:hover:bg-white/[0.15] transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        {/* Tema Warna: Dark / Light (Tanpa Kertas) */}
        <div className="space-y-2">
          <div className="text-[12px] font-medium text-slate-900/65 dark:text-white/65">
            Tema Warna
          </div>
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => setTheme('dark')}
              aria-pressed={config.theme === 'dark'}
              className={`h-10 rounded-2xl border px-3 flex items-center justify-center gap-2 text-[13px] font-medium transition-colors cursor-pointer ${
                config.theme === 'dark'
                  ? 'bg-slate-900 text-white border-slate-900 dark:bg-white dark:text-black dark:border-white'
                  : 'bg-slate-900/5 dark:bg-white/[0.05] border-slate-900/10 dark:border-white/[0.1] text-slate-900/75 dark:text-white/75'
              }`}
            >
              <Moon className="w-4 h-4" aria-hidden="true" />
              <span>Dark</span>
            </button>
            <button
              type="button"
              onClick={() => setTheme('light')}
              aria-pressed={config.theme === 'light'}
              className={`h-10 rounded-2xl border px-3 flex items-center justify-center gap-2 text-[13px] font-medium transition-colors cursor-pointer ${
                config.theme === 'light'
                  ? 'bg-slate-900 text-white border-slate-900 dark:bg-white dark:text-black dark:border-white'
                  : 'bg-slate-900/5 dark:bg-white/[0.05] border-slate-900/10 dark:border-white/[0.1] text-slate-900/75 dark:text-white/75'
              }`}
            >
              <Sun className="w-4 h-4" aria-hidden="true" />
              <span>Light</span>
            </button>
          </div>
        </div>

        {/* Gaya Material: Kaca / Liquid */}
        <div className="space-y-2">
          <div className="text-[12px] font-medium text-slate-900/65 dark:text-white/65">
            Gaya Material
          </div>
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => setMaterial('kaca')}
              aria-pressed={config.material === 'kaca'}
              className={`h-10 rounded-2xl border px-3 flex items-center justify-center gap-2 text-[13px] font-medium transition-colors cursor-pointer ${
                config.material === 'kaca'
                  ? 'bg-slate-900 text-white border-slate-900 dark:bg-white dark:text-black dark:border-white'
                  : 'bg-slate-900/5 dark:bg-white/[0.05] border-slate-900/10 dark:border-white/[0.1] text-slate-900/75 dark:text-white/75'
              }`}
            >
              <span>Kaca</span>
            </button>
            <button
              type="button"
              onClick={() => setMaterial('liquid')}
              aria-pressed={config.material === 'liquid'}
              className={`h-10 rounded-2xl border px-3 flex items-center justify-center gap-2 text-[13px] font-medium transition-colors cursor-pointer ${
                config.material === 'liquid'
                  ? 'bg-slate-900 text-white border-slate-900 dark:bg-white dark:text-black dark:border-white'
                  : 'bg-slate-900/5 dark:bg-white/[0.05] border-slate-900/10 dark:border-white/[0.1] text-slate-900/75 dark:text-white/75'
              }`}
            >
              <Sparkles className="w-4 h-4" aria-hidden="true" />
              <span>Liquid</span>
            </button>
          </div>
        </div>

        {/* Sliders: Transparansi, Blur, Pendar/Glow */}
        <div className="space-y-4 pt-1">
          <label className="block space-y-1.5">
            <div className="flex items-center justify-between text-[12px]">
              <span className="font-medium text-slate-900/75 dark:text-white/75">Transparansi</span>
              <span className="tabular-nums text-slate-900/55 dark:text-white/55">
                {Math.round(config.bgOpacity * 100)}%
              </span>
            </div>
            <input
              type="range"
              aria-label="Transparansi kaca"
              min={25}
              max={90}
              step={1}
              value={Math.round(config.bgOpacity * 100)}
              onChange={(e) => onChange({ ...config, bgOpacity: Number(e.target.value) / 100 })}
              className="w-full accent-slate-900 dark:accent-white cursor-pointer"
            />
          </label>

          <label className="block space-y-1.5">
            <div className="flex items-center justify-between text-[12px]">
              <span className="font-medium text-slate-900/75 dark:text-white/75">Blur</span>
              <span className="tabular-nums text-slate-900/55 dark:text-white/55">
                {Math.round(config.blurPx)} px
              </span>
            </div>
            <input
              type="range"
              aria-label="Tingkat blur kaca"
              min={12}
              max={64}
              step={1}
              value={Math.round(config.blurPx)}
              onChange={(e) => onChange({ ...config, blurPx: Number(e.target.value) })}
              className="w-full accent-slate-900 dark:accent-white cursor-pointer"
            />
          </label>

          <label className="block space-y-1.5">
            <div className="flex items-center justify-between text-[12px]">
              <span className="font-medium text-slate-900/75 dark:text-white/75">Pendar / Glow</span>
              <span className="tabular-nums text-slate-900/55 dark:text-white/55">
                {Math.round(config.glowOpacity * 100)}%
              </span>
            </div>
            <input
              type="range"
              aria-label="Pendar dan glow kaca"
              min={0}
              max={45}
              step={1}
              value={Math.round(config.glowOpacity * 100)}
              onChange={(e) => onChange({ ...config, glowOpacity: Number(e.target.value) / 100 })}
              className="w-full accent-slate-900 dark:accent-white cursor-pointer"
            />
          </label>
        </div>

        {/* Footer Accent Info & Reset */}
        <div className="pt-2 border-t border-slate-900/10 dark:border-white/[0.08] flex items-center justify-between">
          <div className="flex items-center gap-2 text-[12px] text-slate-900/60 dark:text-white/60">
            <span
              className="w-3.5 h-3.5 rounded-full border border-white/25"
              style={{ backgroundColor: config.accentColor }}
            />
            <span>Aksen Adaptif Cover</span>
          </div>

          <button
            type="button"
            onClick={() => onChange({ ...DEFAULT_GLASS_CONFIG, accentColor: config.accentColor })}
            className="h-8 px-3 rounded-full bg-slate-900/8 dark:bg-white/[0.08] hover:bg-slate-900/14 dark:hover:bg-white/[0.14] text-[12px] font-medium inline-flex items-center gap-1.5 transition-colors cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Reset</span>
          </button>
        </div>
      </motion.div>
    </motion.div>
  );
}
