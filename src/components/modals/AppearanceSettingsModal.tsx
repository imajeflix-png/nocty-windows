import { useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import { LiquiGlass } from '@liqui-design/glass';
import {
  Moon,
  PictureInPicture2,
  RotateCcw,
  SlidersHorizontal,
  Sparkles,
  Sun,
  X,
} from 'lucide-react';
import type {
  DynamicIslandConfig,
  DynamicIslandDisplayMode,
} from '../../lib/dynamicIslandConfig';
import {
  DEFAULT_GLASS_CONFIG,
  MATERIAL_PRESETS,
  type GlassConfig,
  type MaterialStyle,
  type ThemeMode,
} from '../../lib/glassConfig';
import { APPLE_SPRING } from '../common/MotionPrimitives';

export type SettingsModalTab = 'dynamic-island' | 'appearance';

interface AppearanceSettingsModalProps {
  initialTab?: SettingsModalTab;
  config: GlassConfig;
  dynamicIslandConfig: DynamicIslandConfig;
  onChange: (next: GlassConfig) => void;
  onDynamicIslandChange: (next: DynamicIslandConfig) => void;
  onClose: () => void;
}

const DISPLAY_MODE_OPTIONS: Array<{
  value: DynamicIslandDisplayMode;
  label: string;
  description: string;
}> = [
  {
    value: 'always',
    label: 'Selalu Tampil',
    description: 'Overlay tipis selalu berada di atas tengah layar desktop.',
  },
  {
    value: 'playing',
    label: 'Saat Lagu Diputar',
    description: 'Tampil otomatis ketika musik diputar atau jendela di-minimize.',
  },
  {
    value: 'minimized',
    label: 'Hanya Saat Di-minimize',
    description: 'Muncul hanya saat jendela utama NOCTY diperkecil ke taskbar.',
  },
];

export function AppearanceSettingsModal({
  initialTab = 'appearance',
  config,
  dynamicIslandConfig,
  onChange,
  onDynamicIslandChange,
  onClose,
}: AppearanceSettingsModalProps) {
  const [activeTab, setActiveTab] = useState<SettingsModalTab>(initialTab);

  useEffect(() => {
    setActiveTab(initialTab);
  }, [initialTab]);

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
      aria-label="Pengaturan NOCTY"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      onClick={onClose}
      className="fixed inset-0 z-[60] bg-black/45 backdrop-blur-sm flex items-center justify-center p-4 pt-12"
    >
      <motion.div
        initial={{ opacity: 0, scale: 0.95, y: 12 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        exit={{ opacity: 0, scale: 0.96, y: 8 }}
        transition={APPLE_SPRING}
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-[440px]"
      >
        <LiquiGlass
          material="frost"
          frost={0.14}
          corner="round"
          radius={26}
          dispersion={0}
          className="rounded-[26px] border border-white/20 shadow-[inset_0_1px_0_rgba(255,255,255,0.32),0_18px_50px_rgba(0,0,0,0.55)]"
          contentClassName="p-5 text-slate-900 dark:text-white space-y-5"
        >
        {/* Header */}
        <div className="flex items-center justify-between gap-3">
          <div>
            <h2 className="text-[16px] font-semibold tracking-tight">Pengaturan</h2>
            <p className="text-[12px] text-slate-900/55 dark:text-white/55">
              Atur Dynamic Island overlay dan tampilan kaca desktop.
            </p>
          </div>
          <LiquiGlass
            material="frost"
            frost={0.12}
            corner="round"
            radius={9999}
            dispersion={0}
            className="w-8 h-8 shrink-0 rounded-full border border-white/20"
            contentClassName="w-full h-full flex items-center justify-center"
          >
            <button
              type="button"
              onClick={onClose}
              aria-label="Tutup pengaturan"
              className="w-full h-full rounded-full flex items-center justify-center text-slate-900/70 dark:text-white/75 hover:text-slate-900 dark:hover:text-white transition-colors cursor-pointer"
            >
              <X className="w-4 h-4" aria-hidden="true" />
            </button>
          </LiquiGlass>
        </div>

        {/* Segmented Tabs */}
        <div
          role="tablist"
          aria-label="Kategori Pengaturan"
          className="grid grid-cols-2 gap-1 p-1 rounded-2xl bg-slate-900/6 dark:bg-white/[0.06] border border-slate-900/8 dark:border-white/[0.08]"
        >
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'dynamic-island'}
            onClick={() => setActiveTab('dynamic-island')}
            className={`h-9 rounded-xl px-3 flex items-center justify-center gap-1.5 text-[12px] font-medium transition-colors cursor-pointer ${
              activeTab === 'dynamic-island'
                ? 'bg-slate-900 text-white dark:bg-white dark:text-black shadow-sm'
                : 'text-slate-900/65 hover:text-slate-900 dark:text-white/65 dark:hover:text-white'
            }`}
          >
            <PictureInPicture2 className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Dynamic Island</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'appearance'}
            onClick={() => setActiveTab('appearance')}
            className={`h-9 rounded-xl px-3 flex items-center justify-center gap-1.5 text-[12px] font-medium transition-colors cursor-pointer ${
              activeTab === 'appearance'
                ? 'bg-slate-900 text-white dark:bg-white dark:text-black shadow-sm'
                : 'text-slate-900/65 hover:text-slate-900 dark:text-white/65 dark:hover:text-white'
            }`}
          >
            <SlidersHorizontal className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Tampilan Kaca</span>
          </button>
        </div>

        {activeTab === 'dynamic-island' ? (
          <div className="space-y-4">
            {/* Master Toggle */}
            <div className="p-3.5 rounded-2xl bg-slate-900/5 dark:bg-white/[0.05] border border-slate-900/8 dark:border-white/[0.08] flex items-center justify-between gap-3">
              <div className="min-w-0">
                <div className="text-[13px] font-semibold">Aktifkan Dynamic Island</div>
                <div className="text-[11px] text-slate-900/55 dark:text-white/55 mt-0.5">
                  Pill kontrol lagu mengambang di atas tengah layar.
                </div>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={dynamicIslandConfig.enabled}
                aria-label="Aktifkan Dynamic Island"
                onClick={() =>
                  onDynamicIslandChange({
                    ...dynamicIslandConfig,
                    enabled: !dynamicIslandConfig.enabled,
                  })
                }
                className={`relative w-11 h-6 rounded-full transition-colors shrink-0 cursor-pointer ${
                  dynamicIslandConfig.enabled
                    ? 'bg-slate-900 dark:bg-white'
                    : 'bg-slate-900/20 dark:bg-white/[0.18]'
                }`}
              >
                <motion.span
                  className={`absolute top-0.5 left-0.5 w-5 h-5 rounded-full transition-transform ${
                    dynamicIslandConfig.enabled
                      ? 'translate-x-5 bg-white dark:bg-black'
                      : 'translate-x-0 bg-white dark:bg-white/75'
                  }`}
                  whileTap={{ scale: 1.16 }}
                  transition={APPLE_SPRING}
                />
              </button>
            </div>

            {/* Display Mode Selector */}
            <div className="space-y-2">
              <div className="text-[12px] font-medium text-slate-900/65 dark:text-white/65">
                Mode Tampil
              </div>
              <div className="space-y-1.5">
                {DISPLAY_MODE_OPTIONS.map((option) => {
                  const selected = dynamicIslandConfig.displayMode === option.value;
                  return (
                    <button
                      key={option.value}
                      type="button"
                      disabled={!dynamicIslandConfig.enabled}
                      aria-pressed={selected}
                      onClick={() =>
                        onDynamicIslandChange({
                          ...dynamicIslandConfig,
                          displayMode: option.value,
                        })
                      }
                      className={`w-full p-3 rounded-2xl border text-left transition-colors cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed ${
                        selected
                          ? 'bg-slate-900/10 border-slate-900/30 dark:bg-white/[0.12] dark:border-white/[0.28]'
                          : 'bg-slate-900/4 border-slate-900/8 hover:bg-slate-900/8 dark:bg-white/[0.04] dark:border-white/[0.08] dark:hover:bg-white/[0.08]'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[13px] font-medium">{option.label}</span>
                        <span
                          aria-hidden="true"
                          className={`w-4 h-4 rounded-full border flex items-center justify-center shrink-0 ${
                            selected
                              ? 'border-slate-900 dark:border-white'
                              : 'border-slate-900/25 dark:border-white/25'
                          }`}
                        >
                          {selected && (
                            <span className="w-2 h-2 rounded-full bg-slate-900 dark:bg-white" />
                          )}
                        </span>
                      </div>
                      <p className="text-[11px] text-slate-900/50 dark:text-white/50 mt-0.5">
                        {option.description}
                      </p>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        ) : (
          <div className="space-y-5">
            {/* Tema Warna: Dark / Light */}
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
                  <span className="font-medium text-slate-900/75 dark:text-white/75">
                    Transparansi
                  </span>
                  <span className="tabular-nums text-slate-900/55 dark:text-white/55">
                    {Math.round(config.bgOpacity * 100)}%
                  </span>
                </div>
                <motion.div whileTap={{ scale: 1.025 }} transition={APPLE_SPRING}>
                  <input
                    type="range"
                    aria-label="Transparansi kaca"
                    min={25}
                    max={90}
                    step={1}
                    value={Math.round(config.bgOpacity * 100)}
                    onChange={(e) =>
                      onChange({ ...config, bgOpacity: Number(e.target.value) / 100 })
                    }
                    className="w-full accent-slate-900 dark:accent-white cursor-pointer"
                  />
                </motion.div>
              </label>

              <label className="block space-y-1.5">
                <div className="flex items-center justify-between text-[12px]">
                  <span className="font-medium text-slate-900/75 dark:text-white/75">Blur</span>
                  <span className="tabular-nums text-slate-900/55 dark:text-white/55">
                    {Math.round(config.blurPx)} px
                  </span>
                </div>
                <motion.div whileTap={{ scale: 1.025 }} transition={APPLE_SPRING}>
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
                </motion.div>
              </label>

              <label className="block space-y-1.5">
                <div className="flex items-center justify-between text-[12px]">
                  <span className="font-medium text-slate-900/75 dark:text-white/75">
                    Pendar / Glow
                  </span>
                  <span className="tabular-nums text-slate-900/55 dark:text-white/55">
                    {Math.round(config.glowOpacity * 100)}%
                  </span>
                </div>
                <motion.div whileTap={{ scale: 1.025 }} transition={APPLE_SPRING}>
                  <input
                    type="range"
                    aria-label="Pendar dan glow kaca"
                    min={0}
                    max={45}
                    step={1}
                    value={Math.round(config.glowOpacity * 100)}
                    onChange={(e) =>
                      onChange({ ...config, glowOpacity: Number(e.target.value) / 100 })
                    }
                    className="w-full accent-slate-900 dark:accent-white cursor-pointer"
                  />
                </motion.div>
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
                onClick={() =>
                  onChange({ ...DEFAULT_GLASS_CONFIG, accentColor: config.accentColor })
                }
                className="h-8 px-3 rounded-full bg-slate-900/8 dark:bg-white/[0.08] hover:bg-slate-900/14 dark:hover:bg-white/[0.14] text-[12px] font-medium inline-flex items-center gap-1.5 transition-colors cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Reset</span>
              </button>
            </div>
          </div>
        )}
        </LiquiGlass>
      </motion.div>
    </motion.div>
  );
}
