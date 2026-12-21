import { useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import { LiquiGlass } from '@liqui-design/glass';
import { emit } from '@tauri-apps/api/event';
import { isDesktopRuntime } from '../../lib/desktopBridge';
import { FolderOpen, RefreshCw, Trash2, X } from 'lucide-react';
import type { DynamicIslandConfig, DynamicIslandDisplayMode } from '../../lib/dynamicIslandConfig';
import { DEFAULT_GLASS_CONFIG, type GlassConfig } from '../../lib/glassConfig';

export type SettingsModalTab = 'general' | 'audio' | 'appearance' | 'dynamic-island' | 'storage';

interface AppearanceSettingsModalProps {
  variant?: 'modal' | 'page';
  initialTab?: SettingsModalTab;
  config: GlassConfig;
  dynamicIslandConfig: DynamicIslandConfig;
  onChange: (next: GlassConfig) => void;
  onDynamicIslandChange: (next: DynamicIslandConfig) => void;
  onClose?: () => void;
  accountName?: string;
  accountMode?: string;
  onOpenAccount?: () => void;
  onOpenSync?: () => void;
}

const TABS: Array<{ id: SettingsModalTab; label: string }> = [
  { id: 'general', label: 'Umum & Akun' },
  { id: 'audio', label: 'Audio & Pemutaran' },
  { id: 'appearance', label: 'Tampilan & Performa' },
  { id: 'dynamic-island', label: 'Dynamic Island' },
  { id: 'storage', label: 'Penyimpanan & Tentang' },
];

const PREF_KEY = 'nocty_android_v157_preferences';

function loadPrefs(): Record<string, unknown> {
  try { return JSON.parse(localStorage.getItem(PREF_KEY) || '{}') as Record<string, unknown>; } catch { return {}; }
}

export function AppearanceSettingsModal({
  initialTab = 'general',
  variant = 'modal',
  config,
  dynamicIslandConfig,
  onChange,
  onDynamicIslandChange,
  onClose,
  accountName,
  accountMode,
  onOpenAccount,
  onOpenSync,
}: AppearanceSettingsModalProps) {
  const [activeTab, setActiveTab] = useState<SettingsModalTab>(initialTab);
  const [prefs, setPrefs] = useState<Record<string, unknown>>(loadPrefs);
  const [savedBadge, setSavedBadge] = useState(false);
  const broadcastSettings = (next: Record<string, unknown>) => {
    localStorage.setItem(PREF_KEY, JSON.stringify(next));
    window.dispatchEvent(new Event('nocty-settings-updated'));
    if (isDesktopRuntime()) void emit('nocty-settings-updated', next).catch(() => {});
  };
  const update = (key: string, value: unknown) => setPrefs((prev) => {
    const next = { ...prev, [key]: value };
    broadcastSettings(next);
    return next;
  });
  const bool = (key: string, fallback = true) => typeof prefs[key] === 'boolean' ? prefs[key] as boolean : fallback;
  const str = (key: string, fallback: string) => typeof prefs[key] === 'string' ? prefs[key] as string : fallback;

  useEffect(() => setActiveTab(initialTab), [initialTab]);
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => event.key === 'Escape' && onClose?.();
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  const Toggle = ({ label, pref, fallback = true }: { label: string; pref: string; fallback?: boolean }) => (
    <div className="flex items-center justify-between gap-3 py-2">
      <span className="text-[12px] text-white/80">{label}</span>
      <motion.button type="button" role="switch" aria-checked={bool(pref, fallback)} onClick={(event) => { event.stopPropagation(); update(pref, !bool(pref, fallback)); }} className={`w-12 h-7 rounded-full p-0.5 relative flex items-center shrink-0 ${bool(pref, fallback) ? 'bg-sky-400/70' : 'bg-white/15'}`}>
        <motion.span animate={{ x: bool(pref, fallback) ? 20 : 0 }} transition={{ type: 'spring', stiffness: 450, damping: 32 }} className="w-6 h-6 rounded-full bg-white/15 backdrop-blur-md border border-white/45 shadow-[inset_0_1px_0_rgba(255,255,255,0.45)]" />
      </motion.button>
    </div>
  );

  const Segmented = ({ options, pref, fallback }: { options: string[]; pref: string; fallback: string }) => (
    <div className="relative flex p-1 rounded-full bg-white/[0.07] border border-white/10 overflow-x-auto">
      {options.map((option) => {
        const active = str(pref, fallback) === option;
        return (
          <button key={option} type="button" onClick={() => update(pref, option)} className="relative flex-1 min-w-max h-8 px-3 rounded-full text-[11px] text-white/70">
            {active && <motion.span layoutId={`seg-${pref}`} transition={{ type: 'spring', stiffness: 420, damping: 32, mass: 0.8 }} className="absolute inset-0 rounded-full bg-white/18 backdrop-blur-md border border-white/35 shadow-[inset_0_1px_0_rgba(255,255,255,0.45),0_4px_14px_rgba(0,0,0,0.25)]" />}
            <span className="relative z-10">{option}</span>
          </button>
        );
      })}
    </div>
  );

  const Slider = ({ label, pref, min, max, fallback, suffix = '' }: { label: string; pref: string; min: number; max: number; fallback: number; suffix?: string }) => {
    const raw = prefs[pref]; const value = typeof raw === 'number' ? raw : fallback;
    return (
      <label className="block py-2">
        <div className="flex justify-between text-[12px] text-white/75"><span>{label}</span><span>{value}{suffix}</span></div>
        <motion.div whileTap={{ scale: 1.015 }}><input type="range" min={min} max={max} value={value} onChange={(e) => update(pref, Number(e.target.value))} className="nocty-flat-range w-full mt-2" /></motion.div>
      </label>
    );
  };

  const Section = ({ title, children }: { title: string; children: React.ReactNode }) => (
    <section className="rounded-2xl border border-white/10 bg-white/[0.045] p-4 space-y-2"><h3 className="text-[13px] font-semibold text-white">{title}</h3>{children}</section>
  );

  const effects = ['Haze Liquid Glass', 'Refraksi Lensa Kaca', 'Blur Lirik Sinkron', 'Sampul Album Bergerak', 'Morph Dynamic Island', 'Layar 120Hz ProMotion', 'Spektrum Audio Real-Time', 'Partikel Cahaya Studio', 'Transisi Visual Automix'];
  const effectDefaults = [true, true, true, false, true, true, false, false, true];
  const effectValues = effects.map((_, i) => typeof prefs[`effect-${i}`] === 'boolean' ? prefs[`effect-${i}`] as boolean : effectDefaults[i]);

  const saveChanges = () => {
    broadcastSettings(prefs);
    setSavedBadge(true);
    window.setTimeout(() => setSavedBadge(false), 1600);
  };

  return (
    <motion.div role={variant === 'modal' ? 'dialog' : undefined} aria-modal={variant === 'modal' ? 'true' : undefined} aria-label="Pengaturan NOCTY" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={variant === 'modal' ? onClose : undefined} className={variant === 'modal' ? 'fixed inset-0 z-[60] bg-black/45 backdrop-blur-sm flex items-center justify-center p-4 pt-12' : 'w-full max-w-4xl mx-auto px-8 py-6 pb-32'}>
      <motion.div initial={{ opacity: 0, scale: 0.96, y: 12 }} animate={{ opacity: 1, scale: 1, y: 0 }} exit={{ opacity: 0, scale: 0.96, y: 8 }} transition={{ type: 'spring', stiffness: 420, damping: 32, mass: 0.8 }} onClick={(e) => e.stopPropagation()} className={variant === 'modal' ? 'w-full max-w-[760px] max-h-[82vh]' : 'w-full'}>
        <LiquiGlass material="frost" frost={0.08} corner="round" radius={26} dispersion={0.05} className="rounded-[26px] border border-white/30 shadow-[inset_0_1px_1px_rgba(255,255,255,0.55),0_20px_50px_rgba(0,0,0,0.45)]" contentClassName="p-5 text-white">
          {variant === 'page' && (
            <div className="sticky top-0 z-20 -mx-5 -mt-5 mb-4 px-5 py-3 flex justify-end bg-black/20 backdrop-blur-md">
              {savedBadge && <span className="mr-3 self-center text-[11px] text-emerald-300">Tersimpan</span>}
              <motion.button type="button" whileTap={{ scale: 0.96 }} onClick={saveChanges} className="h-9 px-4 rounded-full bg-white/15 backdrop-blur-md border border-white/35 text-[12px]">Simpan Perubahan</motion.button>
            </div>
          )}
          <div className="flex items-center justify-between gap-3">
            <div><h2 className="text-[16px] font-semibold">Pengaturan</h2><p className="text-[11px] text-white/55">NOCTY Desktop v1.5.7 • Liquid Glass</p></div>
            {variant === 'modal' && <LiquiGlass material="frost" frost={0.08} corner="round" radius={9999} className="w-8 h-8 rounded-full border border-white/30"><button type="button" onClick={onClose} aria-label="Tutup pengaturan" className="w-full h-full flex items-center justify-center"><X className="w-4 h-4" /></button></LiquiGlass>}
          </div>
          <div role="tablist" className="relative grid grid-cols-5 gap-1 p-1 mt-4 rounded-2xl bg-white/[0.06] border border-white/10">
            {TABS.map((tab) => (
              <button key={tab.id} type="button" role="tab" aria-selected={activeTab === tab.id} onClick={() => setActiveTab(tab.id)} className="relative h-9 px-1 rounded-xl text-[10px] text-white/65">
                {activeTab === tab.id && <motion.span layoutId="settings-category-pill" transition={{ type: 'spring', stiffness: 420, damping: 32, mass: 0.8 }} className="absolute inset-0 rounded-xl bg-white/18 backdrop-blur-md border border-white/35 shadow-[inset_0_1px_0_rgba(255,255,255,0.45),0_4px_14px_rgba(0,0,0,0.25)]" />}
                <span className="relative z-10">{tab.label}</span>
              </button>
            ))}
          </div>
          <div className="mt-4 max-h-[58vh] overflow-y-auto pr-1 space-y-3">
            {activeTab === 'general' && (
              <>
                <Section title="Akun & Koneksi"><div className="text-[12px] text-white/75">{accountName ? `@${accountName}` : '@username'} • {accountMode === 'supabase' ? 'Tersinkron Supabase' : 'Mode Tamu'}</div><div className="flex gap-2 mt-2"><motion.button whileTap={{ scale: 0.95 }} onClick={onOpenAccount} className="h-8 px-3 rounded-full bg-white/10 border border-white/20 text-[11px]">Akun / Sync</motion.button><motion.button whileTap={{ scale: 0.95 }} onClick={onOpenSync} className="h-8 px-3 rounded-full bg-white/10 border border-white/20 text-[11px]">Spotify & YouTube Music</motion.button></div></Section>
                <Section title="Privasi & Status Dengar"><Toggle label="Tampilkan status Now Playing ke teman" pref="privacy-now" /><Toggle label="Ruang Nocty Twin publik secara default" pref="privacy-twin" /><Toggle label="Mode Nocty Snitch (Cepuin Selera di DM/Twin)" pref="privacy-snitch" /><Toggle label="Profil Sosial Publik (Bisa Dicari via @Username)" pref="privacy-profile" /></Section>
                <Section title="Bahasa"><Segmented options={['Bahasa Indonesia', 'English']} pref="language" fallback="Bahasa Indonesia" /></Section>
              </>
            )}
            {activeTab === 'audio' && (
              <>
                <Section title="Mode Transisi"><Segmented options={['Mati', 'Gapless', 'Crossfade', 'Automix', 'Echo Out']} pref="transition-mode" fallback="Automix" /><Slider label="Crossfade Transisi" pref="crossfade" min={1} max={12} fallback={3} suffix="s" /><Segmented options={['Standar (128 kbps)', 'Tinggi (160 kbps)', 'Hi-Fi / Lossless']} pref="stream-quality" fallback="Hi-Fi / Lossless" /></Section>
                <Section title="Toggle Playback"><Toggle label="Gapless Playback" pref="gapless" /><Toggle label="Volume Normalization" pref="normalization" /><Toggle label="Pitch Lock (Nada Tetap)" pref="pitch-lock" /></Section>
                <Section title="Saat Jendela Ditutup"><Segmented options={['Minimize ke Tray (Lanjut Putar)', 'Hentikan & Keluar']} pref="close-action" fallback="Minimize ke Tray (Lanjut Putar)" /></Section>
                <Section title="NOCTY Radio"><Toggle label="NOCTY Radio" pref="nocty-radio" /><Segmented options={['Cowok', 'Cewek']} pref="radio-voice" fallback="Cowok" /><motion.button whileTap={{ scale: 0.95 }} className="h-8 px-3 rounded-full bg-white/10 border border-white/20 text-[11px]">Tes Suara</motion.button></Section>
              </>
            )}
            {activeTab === 'appearance' && (
              <>
                <Section title="Tema Tampilan"><Segmented options={['Ikuti Sistem', 'Dark Liquid Glass', 'Light Mode']} pref="theme-mode" fallback="Dark Liquid Glass" /></Section>
                <Section title="Intensitas Kaca & Blur"><Slider label="Intensitas" pref="glass-intensity" min={40} max={150} fallback={100} suffix="%" /><Segmented options={['Ultra Liquid (1.35)', 'Balanced 60 FPS (1.0)', 'Hemat Daya (0.45)']} pref="glass-calibrator" fallback="Balanced 60 FPS (1.0)" /><Toggle label="Animasi Maskot Critters" pref="critters" /></Section>
                <Section title="Latar Belakang Profil"><Segmented options={['Cover Lagu', 'MV Artis', 'Upload Foto', 'Upload Video', 'Gradiasi Bergerak']} pref="profile-bg" fallback="Cover Lagu" /></Section>
                <Section title="Performa & Kaca Cair"><Segmented options={['Otomatis', 'Hemat Daya (0/9)', 'Seimbang (6/9)', 'Ultra Liquid (9/9)', 'Kustom']} pref="perf-preset" fallback="Seimbang (6/9)" /><div className="grid grid-cols-3 gap-2 mt-2">{effects.map((effect, i) => <motion.button key={effect} type="button" whileTap={{ scale: 0.94 }} onClick={() => update(`effect-${i}`, !effectValues[i])} className={`h-12 px-2 rounded-xl border text-[9px] ${effectValues[i] ? 'bg-sky-400/20 border-sky-300/45' : 'bg-white/[0.04] border-white/10'}`}>{effect}</motion.button>)}</div></Section>
              </>
            )}
            {activeTab === 'dynamic-island' && (
              <>
                <Section title="Dynamic Island Desktop"><Toggle label="Dynamic Island Desktop" pref="di-enabled" fallback={dynamicIslandConfig.enabled} /><Segmented options={['Selalu Tampil', 'Hanya Saat Di-minimize']} pref="di-mode" fallback={dynamicIslandConfig.displayMode === 'minimized' ? 'Hanya Saat Di-minimize' : 'Selalu Tampil'} /></Section>
                <Section title="Model & Material"><Segmented options={['Pulau', 'Poni']} pref="di-shape" fallback="Pulau" /><Segmented options={['Liquid Glass', 'OLED Black']} pref="di-style" fallback="Liquid Glass" /><Segmented options={['Capsule', 'Mini Lirik', 'Minimal']} pref="di-capsule" fallback="Capsule" /><Segmented options={['Kecil (0.86x)', 'Standar (1.00x)', 'Besar (1.16x)']} pref="di-size" fallback="Standar (1.00x)" /></Section>
                <Section title="Posisi"><Slider label="Posisi Horizontal (X)" pref="di-x" min={-100} max={100} fallback={dynamicIslandConfig.offsetX ?? 0} /><Slider label="Posisi Vertikal (Y / Auto)" pref="di-y" min={-40} max={40} fallback={dynamicIslandConfig.offsetY ?? 0} /><motion.button whileTap={{ scale: 0.95 }} onClick={() => onDynamicIslandChange({ ...dynamicIslandConfig, enabled: true, shapeModel: str('di-shape', 'Pulau') === 'Poni' ? 'notch' : 'island', style: str('di-style', 'Liquid Glass') === 'OLED Black' ? 'oled_black' : 'liquid_glass_blur', capsuleMode: str('di-capsule', 'Capsule') === 'Mini Lirik' ? 'lyrics' : str('di-capsule', 'Capsule') === 'Minimal' ? 'minimal' : 'capsule', size: str('di-size', 'Standar (1.00x)').startsWith('Kecil') ? 'small' : str('di-size', 'Standar (1.00x)').startsWith('Besar') ? 'large' : 'standard', offsetX: typeof prefs['di-x'] === 'number' ? prefs['di-x'] as number : 0, offsetY: typeof prefs['di-y'] === 'number' ? prefs['di-y'] as number : 0 })} className="h-8 px-3 rounded-full bg-white/10 border border-white/20 text-[11px]">Pratinjau</motion.button></Section>
              </>
            )}
            {activeTab === 'storage' && (
              <>
                <Section title="Musik & Cache"><motion.button whileTap={{ scale: 0.96 }} onClick={() => { const input = document.createElement('input'); input.type = 'file'; input.multiple = true; input.accept = 'audio/*'; input.click(); }} className="h-9 px-3 rounded-full bg-white/10 border border-white/20 text-[11px] inline-flex items-center gap-2"><FolderOpen className="w-3.5 h-3.5" />Tambah / Pindai Musik Lokal</motion.button><motion.button whileTap={{ scale: 0.96 }} onClick={() => localStorage.removeItem('nocty_audio_cache')} className="h-9 px-3 ml-2 rounded-full bg-white/10 border border-white/20 text-[11px] inline-flex items-center gap-2"><Trash2 className="w-3.5 h-3.5" />Bersihkan Cache Audio</motion.button></Section>
                <Section title="Tentang"><p className="text-[12px] text-white/70">Catatan Pembaruan (v1.5.7): Penyempurnaan Liquid Glass, sinkronisasi perangkat, dan playback desktop.</p><motion.button whileTap={{ scale: 0.96 }} className="h-9 px-3 rounded-full bg-white/10 border border-white/20 text-[11px] inline-flex items-center gap-2"><RefreshCw className="w-3.5 h-3.5" />Cek Pembaruan & Tentang NOCTY</motion.button></Section>
              </>
            )}
          </div>
        </LiquiGlass>
      </motion.div>
    </motion.div>
  );
}
