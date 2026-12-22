import { useEffect, useState, type ReactNode } from 'react';
import { motion } from 'framer-motion';
import { LiquiGlass } from '@liqui-design/glass';
import { emit } from '@tauri-apps/api/event';
import {
  FolderOpen,
  Palette,
  RefreshCw,
  SlidersHorizontal,
  Trash2,
  UserRound,
  Volume2,
  X,
} from 'lucide-react';
import type { DynamicIslandConfig } from '../../lib/dynamicIslandConfig';
import { DYNAMIC_ISLAND_STORAGE_KEY } from '../../lib/dynamicIslandConfig';
import { isDesktopRuntime } from '../../lib/desktopBridge';
import type { GlassConfig } from '../../lib/glassConfig';
import { syncAndroidPreferenceKeys } from '../../lib/noctyAndroidPreferences';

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

const PREF_KEY = 'nocty_android_v157_preferences';
const TABS: Array<{ id: SettingsModalTab; label: string; icon: typeof UserRound }> = [
  { id: 'general', label: 'Umum & Akun', icon: UserRound },
  { id: 'audio', label: 'Audio & Pemutaran', icon: Volume2 },
  { id: 'appearance', label: 'Tampilan & Performa', icon: Palette },
  { id: 'dynamic-island', label: 'Dynamic Island', icon: SlidersHorizontal },
  { id: 'storage', label: 'Penyimpanan & Tentang', icon: FolderOpen },
];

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
  const [saved, setSaved] = useState(false);
  const bool = (key: string, fallback = true) => typeof prefs[key] === 'boolean' ? prefs[key] as boolean : fallback;
  const str = (key: string, fallback: string) => typeof prefs[key] === 'string' ? prefs[key] as string : fallback;

  useEffect(() => setActiveTab(initialTab), [initialTab]);
  useEffect(() => {
    const keydown = (event: KeyboardEvent) => event.key === 'Escape' && onClose?.();
    window.addEventListener('keydown', keydown);
    return () => window.removeEventListener('keydown', keydown);
  }, [onClose]);

  const dynamicFromPrefs = (next: Record<string, unknown>): DynamicIslandConfig => ({
    ...dynamicIslandConfig,
    enabled: typeof next['di-enabled'] === 'boolean' ? next['di-enabled'] as boolean : dynamicIslandConfig.enabled,
    displayMode: str('di-mode', dynamicIslandConfig.displayMode === 'minimized' ? 'Hanya Saat Di-minimize' : 'Selalu Tampil') === 'Hanya Saat Di-minimize' ? 'minimized' : 'always',
    shapeModel: str('di-shape', 'Mengambang') === 'Menempel' || str('di-shape', 'Mengambang') === 'Poni' ? 'notch' : 'island',
    style: str('di-style', 'Kaca Asap') === 'OLED / Gelap' || str('di-style', 'Liquid Glass') === 'OLED Black' ? 'oled_black' : 'liquid_glass_blur',
    capsuleMode: str('di-capsule', 'Capsule') === 'Mini Lirik' ? 'lyrics' : str('di-capsule', 'Capsule') === 'Minimal' ? 'minimal' : 'capsule',
    size: str('di-size', 'Sedang').startsWith('Kecil') || str('di-size', 'Standar (1.00x)').startsWith('Kecil') ? 'small' : str('di-size', 'Sedang').startsWith('Besar') || str('di-size', 'Standar (1.00x)').startsWith('Besar') ? 'large' : 'standard',
    offsetX: typeof next['di-x'] === 'number' ? next['di-x'] as number : dynamicIslandConfig.offsetX ?? 0,
    offsetY: typeof next['di-y'] === 'number' ? next['di-y'] as number : dynamicIslandConfig.offsetY ?? 0,
  });

  const broadcast = (next: Record<string, unknown>, dynamicConfig = dynamicFromPrefs(next)) => {
    localStorage.setItem(PREF_KEY, JSON.stringify(next));
    localStorage.setItem(DYNAMIC_ISLAND_STORAGE_KEY, JSON.stringify(dynamicConfig));
    syncAndroidPreferenceKeys(next);
    window.dispatchEvent(new CustomEvent('nocty-settings-updated', { detail: next }));
    window.dispatchEvent(new CustomEvent('nocty-dynamic-island-updated', { detail: dynamicConfig }));
    onDynamicIslandChange(dynamicConfig);
    if (isDesktopRuntime()) {
      void emit('nocty-settings-updated', { preferences: next, dynamicIsland: dynamicConfig }).catch(() => {});
    }
  };

  const update = (key: string, value: unknown) => setPrefs((prev) => {
    const next = { ...prev, [key]: value };
    broadcast(next);
    return next;
  });

  const SaveBar = () => (
    <div className="flex items-center gap-3">
      {saved && <motion.span initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="text-[12px] text-emerald-300">Tersimpan</motion.span>}
      <motion.button type="button" whileTap={{ scale: 0.96 }} onClick={() => { broadcast(prefs); setSaved(true); window.setTimeout(() => setSaved(false), 1600); }} className="h-9 px-4 rounded-full bg-white/15 backdrop-blur-md border border-white/35 text-[12px]">Simpan Perubahan</motion.button>
    </div>
  );

  const Toggle = ({ label, pref, fallback = true }: { label: string; pref: string; fallback?: boolean }) => (
    <div className="flex items-center justify-between gap-6 px-5 py-3.5">
      <span className="text-[13px] text-white/85">{label}</span>
      <motion.button type="button" role="switch" aria-checked={bool(pref, fallback)} onClick={(event) => { event.stopPropagation(); update(pref, !bool(pref, fallback)); }} className={`w-11 h-6 rounded-full p-0.5 relative flex items-center shrink-0 ${bool(pref, fallback) ? 'bg-sky-400/70' : 'bg-white/15'}`}>
        <motion.span animate={{ x: bool(pref, fallback) ? 20 : 0 }} transition={{ type: 'spring', stiffness: 450, damping: 32 }} className="w-5 h-5 rounded-full bg-white/15 backdrop-blur-md border border-white/45" />
      </motion.button>
    </div>
  );

  const Segmented = ({ options, pref, fallback }: { options: string[]; pref: string; fallback: string }) => (
    <div className="relative flex p-1 rounded-full bg-white/[0.07] border border-white/10 overflow-x-auto">
      {options.map((option) => {
        const active = str(pref, fallback) === option;
        return (
          <button key={option} type="button" onClick={(event) => { event.stopPropagation(); update(pref, option); }} className="relative flex-1 min-w-max h-8 px-3 rounded-full text-[11px] text-white/70">
            {active && <motion.span layoutId={`seg-${pref}`} transition={{ type: 'spring', stiffness: 420, damping: 32, mass: 0.8 }} className="absolute inset-0 rounded-full bg-white/18 backdrop-blur-md border border-white/35" />}
            <span className="relative z-10">{option}</span>
          </button>
        );
      })}
    </div>
  );

  const Slider = ({ label, pref, min, max, fallback, suffix = '' }: { label: string; pref: string; min: number; max: number; fallback: number; suffix?: string }) => {
    const value = typeof prefs[pref] === 'number' ? prefs[pref] as number : fallback;
    return (
      <div className="px-5 py-3.5">
        <div className="flex justify-between text-[12px] text-white/75"><span>{label}</span><span>{value}{suffix}</span></div>
        <input type="range" min={min} max={max} value={value} onChange={(event) => update(pref, Number(event.target.value))} className="nocty-flat-range w-full mt-2" />
      </div>
    );
  };

  const Card = ({ title, children }: { title: string; children: ReactNode }) => (
    <section className="rounded-2xl border border-white/10 bg-white/[0.04] overflow-hidden">
      <h3 className="px-5 pt-4 pb-2 text-[13px] font-semibold text-white/95">{title}</h3>
      <div className="divide-y divide-white/[0.08]">{children}</div>
    </section>
  );

  const titleFor = TABS.find((tab) => tab.id === activeTab)?.label ?? 'Pengaturan';

  const content = (
    <div className="space-y-5">
      {activeTab === 'general' && <>
        <Card title="Akun & Koneksi"><div className="px-5 py-3.5 text-[13px] text-white/75">{accountName ? `@${accountName}` : '@username'} • {accountMode === 'supabase' ? 'Tersinkron Supabase' : 'Mode Tamu'}</div><div className="px-5 py-3.5 flex gap-2"><button type="button" onClick={onOpenAccount} className="h-8 px-3 rounded-full bg-white/10 border border-white/20 text-[11px]">Akun / Sync</button><button type="button" onClick={onOpenSync} className="h-8 px-3 rounded-full bg-white/10 border border-white/20 text-[11px]">Spotify & YouTube Music</button></div></Card>
        <Card title="Privasi & Status Dengar"><Toggle label="Tampilkan status Now Playing ke teman" pref="privacy-now" /><Toggle label="Ruang Nocty Twin publik secara default" pref="privacy-twin" /><Toggle label="Mode Nocty Snitch" pref="privacy-snitch" /><Toggle label="Profil sosial publik" pref="privacy-profile" /></Card>
        <Card title="Bahasa"><div className="px-5 py-3.5"><Segmented options={['Bahasa Indonesia', 'English']} pref="language" fallback="Bahasa Indonesia" /></div></Card>
      </>}
      {activeTab === 'audio' && <>
        <Card title="Pemutaran"><div className="px-5 py-3.5"><Segmented options={['Mati', 'Gapless', 'Crossfade', 'Automix', 'Echo Out']} pref="transition-mode" fallback="Automix" /></div><Slider label="Crossfade" pref="crossfade" min={1} max={12} fallback={3} suffix="s" /><Toggle label="Gapless Playback" pref="gapless" /><Toggle label="Volume Normalization" pref="normalization" /><Toggle label="Pitch Lock" pref="pitch-lock" /></Card>
        <Card title="Streaming & Radio"><div className="px-5 py-3.5"><Segmented options={['Standar (128 kbps)', 'Tinggi (160 kbps)', 'Hi-Fi / Lossless']} pref="stream-quality" fallback="Hi-Fi / Lossless" /></div><Toggle label="NOCTY Radio" pref="nocty-radio" /><div className="px-5 py-3.5"><Segmented options={['Cowok', 'Cewek']} pref="radio-voice" fallback="Cowok" /></div></Card>
      </>}
      {activeTab === 'appearance' && <>
        <Card title="Tema & Kaca"><div className="px-5 py-3.5"><Segmented options={['Ikuti Sistem', 'Dark Liquid Glass', 'Light Mode']} pref="theme-mode" fallback="Dark Liquid Glass" /></div><Slider label="Intensitas Kaca & Blur" pref="glass-intensity" min={40} max={150} fallback={100} suffix="%" /><div className="px-5 py-3.5"><Segmented options={['Ultra Liquid (1.35)', 'Balanced 60 FPS (1.0)', 'Hemat Daya (0.45)']} pref="glass-calibrator" fallback="Balanced 60 FPS (1.0)" /></div><Toggle label="Animasi Maskot Critters" pref="critters" /></Card>
        <Card title="Latar Belakang Profil"><div className="px-5 py-3.5"><Segmented options={['Cover Lagu', 'MV Artis', 'Upload Foto', 'Upload Video', 'Gradiasi Bergerak']} pref="profile-bg" fallback="Cover Lagu" /></div></Card>
      </>}
      {activeTab === 'dynamic-island' && (
        <>
          <Card title="Dynamic Island"><Toggle label="Dynamic Island (Pemutar kecil di tepi atas layar untuk melihat lagu dan lirik)" pref="di-enabled" fallback={dynamicIslandConfig.enabled} /></Card>
          <div className="grid grid-cols-1 xl:grid-cols-2 gap-5">
            <div className="space-y-5">
              <Card title="Tema & Material"><div className="px-5 py-3.5"><Segmented options={['OLED / Gelap', 'Terang', 'Kaca Asap']} pref="di-style" fallback="Kaca Asap" /></div></Card>
              <Card title="Warna Aksen"><div className="px-5 py-3.5"><Segmented options={['Netral', 'Ikuti Sampul', 'Putih', 'Biru']} pref="di-accent" fallback="Ikuti Sampul" /></div></Card>
              <Card title="Mode Ringkas"><div className="px-5 py-3.5"><Segmented options={['Ringkas', 'Satu baris lirik', 'Tersembunyi']} pref="di-compact" fallback="Ringkas" /></div></Card>
              <Card title="Posisi / Model"><div className="px-5 py-3.5"><Segmented options={['Menempel', 'Mengambang']} pref="di-shape" fallback="Mengambang" /></div></Card>
              <Card title="Ukuran"><div className="px-5 py-3.5"><Segmented options={['Kecil', 'Sedang', 'Besar']} pref="di-size" fallback="Sedang" /></div></Card>
            </div>
            <div className="space-y-5">
              <Card title="Gerak & Perilaku"><div className="px-5 py-3.5 space-y-3"><div><div className="text-[12px] mb-2 text-white/70">Kecepatan Animasi</div><Segmented options={['Pelan', 'Normal', 'Cepat']} pref="di-speed" fallback="Normal" /></div><div><div className="text-[12px] mb-2 text-white/70">Jeda Sebelum Membuka / Menutup</div><Segmented options={['0ms', '150ms', '300ms']} pref="di-delay" fallback="150ms" /></div></div></Card>
              <Card title="Perilaku"><Toggle label="Sembunyikan saat dijeda" pref="di-hide-paused" /><Toggle label="Tampil hanya saat memutar" pref="di-only-playing" /><Toggle label="Pemberitahuan lagu berganti" pref="di-track-notify" /></Card>
            </div>
          </div>
        </>
      )}
      {activeTab === 'storage' && <>
        <Card title="Musik & Cache"><div className="px-5 py-3.5 flex gap-2"><button type="button" onClick={() => { const input = document.createElement('input'); input.type = 'file'; input.multiple = true; input.accept = 'audio/*'; input.click(); }} className="h-9 px-3 rounded-full bg-white/10 border border-white/20 text-[11px] inline-flex items-center gap-2"><FolderOpen className="w-3.5 h-3.5" />Tambah / Pindai Musik Lokal</button><button type="button" onClick={() => localStorage.removeItem('nocty_audio_cache')} className="h-9 px-3 rounded-full bg-white/10 border border-white/20 text-[11px] inline-flex items-center gap-2"><Trash2 className="w-3.5 h-3.5" />Bersihkan Cache</button></div></Card>
        <Card title="Tentang"><div className="px-5 py-4 text-[12px] text-white/70">Catatan Pembaruan (v1.5.7)</div><div className="px-5 py-3.5"><button type="button" className="h-9 px-3 rounded-full bg-white/10 border border-white/20 text-[11px] inline-flex items-center gap-2"><RefreshCw className="w-3.5 h-3.5" />Cek Pembaruan & Tentang NOCTY</button></div></Card>
      </>}
    </div>
  );

  if (variant === 'page') {
    return (
      <div className="w-full max-w-6xl mx-auto px-8 py-6 pb-32">
        <div className="flex items-center justify-between gap-4 mb-5">
          <h1 className="text-[32px] font-semibold tracking-tight">Pengaturan</h1>
          <SaveBar />
        </div>
        <div role="tablist" className="grid grid-cols-5 gap-1 p-1 mb-6 w-full rounded-full bg-white/[0.07] border border-white/10">
            {TABS.map((tab) => {
              const Icon = tab.icon;
              return (
                <button key={tab.id} type="button" role="tab" aria-selected={activeTab === tab.id} onClick={() => setActiveTab(tab.id)} className="relative min-w-0 h-9 px-2 rounded-full flex items-center justify-center gap-1.5 text-[10px] text-white/70">
                  {activeTab === tab.id && <motion.span layoutId="auralys-settings-category" transition={{ type: 'spring', stiffness: 420, damping: 32, mass: 0.8 }} className="absolute inset-0 rounded-full bg-white/18 border border-white/35 shadow-sm" />}
                  <Icon className="relative z-10 w-3.5 h-3.5 shrink-0" /><span className="relative z-10 truncate">{tab.label}</span>
                </button>
              );
            })}
        </div>
        <h2 className="text-[18px] font-semibold mb-4">{titleFor}</h2>
        {content}
      </div>
    );
  }

  return (
    <motion.div role="dialog" aria-modal="true" aria-label="Pengaturan NOCTY" className="fixed inset-0 z-[60] flex items-center justify-center p-4 bg-black/45">
      <LiquiGlass material="frost" frost={0.08} corner="round" radius={26} dispersion={0.05} className="w-full max-w-5xl max-h-[82vh] rounded-[26px] border border-white/25" contentClassName="p-5 text-white">
        <div className="flex justify-end">{variant === 'modal' && <button type="button" onClick={onClose} className="w-8 h-8 rounded-full border border-white/20"><X className="w-4 h-4 mx-auto" /></button>}</div>
      </LiquiGlass>
    </motion.div>
  );
}
