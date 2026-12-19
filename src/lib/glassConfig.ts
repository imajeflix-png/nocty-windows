export type ThemeMode = 'dark' | 'light';
export type MaterialStyle = 'kaca' | 'liquid';
export type DisplayScale = 'auto' | '90%' | '100%';

export interface GlassConfig {
  theme: ThemeMode;
  material: MaterialStyle;
  bgOpacity: number;
  blurPx: number;
  saturatePct: number;
  glowOpacity: number;
  displayScale: DisplayScale;
  accentColor: string;
}

export const GLASS_CONFIG_STORAGE_KEY = 'nocty_glass_config_v1';

export const DEFAULT_GLASS_CONFIG: GlassConfig = {
  theme: 'dark',
  material: 'kaca',
  bgOpacity: 0.68,
  blurPx: 36,
  saturatePct: 180,
  glowOpacity: 0.16,
  displayScale: 'auto',
  accentColor: '#e4e4e7',
};

export const MATERIAL_PRESETS: Record<
  MaterialStyle,
  { bgOpacity: number; blurPx: number; specularOpacity: number; borderOpacityDark: number; borderOpacityLight: number }
> = {
  kaca: {
    bgOpacity: 0.68,
    blurPx: 36,
    specularOpacity: 0.22,
    borderOpacityDark: 0.14,
    borderOpacityLight: 0.08,
  },
  liquid: {
    bgOpacity: 0.44,
    blurPx: 44,
    specularOpacity: 0.36,
    borderOpacityDark: 0.22,
    borderOpacityLight: 0.14,
  },
};

export function resolveScaleFactor(displayScale: DisplayScale): number {
  if (displayScale === '90%') {
    return 0.9;
  }
  return 1;
}

export function glassConfigToCssVars(config: GlassConfig): Record<string, string> {
  const materialPreset = MATERIAL_PRESETS[config.material];
  const borderOpacity =
    config.theme === 'dark'
      ? materialPreset.borderOpacityDark
      : materialPreset.borderOpacityLight;

  const effectiveOpacity =
    config.material === 'liquid'
      ? Math.max(0.24, Math.min(0.85, config.bgOpacity * 0.72))
      : config.bgOpacity;

  const panelFillAlpha =
    config.theme === 'dark'
      ? Math.max(0.03, Math.min(0.24, effectiveOpacity * 0.11))
      : Math.max(0.45, Math.min(0.88, effectiveOpacity * 1.04));

  const mainFillAlpha =
    config.theme === 'dark'
      ? Math.max(0.42, Math.min(0.95, effectiveOpacity * 1.24))
      : Math.max(0.55, Math.min(0.92, effectiveOpacity * 1.12));

  const pillFillAlpha =
    config.theme === 'dark'
      ? Math.max(0.46, Math.min(0.9, effectiveOpacity * 1.06))
      : Math.max(0.62, Math.min(0.92, effectiveOpacity * 1.15));

  return {
    '--glass-bg-opacity': effectiveOpacity.toFixed(2),
    '--glass-blur': `${Math.round(config.blurPx)}px`,
    '--glass-saturate': `${Math.round(config.saturatePct)}%`,
    '--glass-border-opacity': borderOpacity.toFixed(2),
    '--glass-glow-opacity': config.glowOpacity.toFixed(2),
    '--glass-specular-opacity': materialPreset.specularOpacity.toFixed(2),
    '--glass-accent': config.accentColor,
    '--glass-panel-alpha': panelFillAlpha.toFixed(2),
    '--glass-main-alpha': mainFillAlpha.toFixed(2),
    '--glass-pill-alpha': pillFillAlpha.toFixed(2),
  };
}

export function applyGlassConfigToRoot(config: GlassConfig): void {
  if (typeof document === 'undefined') {
    return;
  }
  const htmlEl = document.documentElement;
  if (config.theme === 'dark') {
    htmlEl.classList.add('dark');
  } else {
    htmlEl.classList.remove('dark');
  }
  htmlEl.setAttribute('data-theme', config.theme);
  htmlEl.setAttribute('data-material', config.material);

  const vars = glassConfigToCssVars(config);
  for (const [key, value] of Object.entries(vars)) {
    htmlEl.style.setProperty(key, value);
  }
}

export function loadStoredGlassConfig(): GlassConfig {
  if (typeof window === 'undefined' || !window.localStorage) {
    return DEFAULT_GLASS_CONFIG;
  }
  try {
    const raw = window.localStorage.getItem(GLASS_CONFIG_STORAGE_KEY);
    if (!raw) return DEFAULT_GLASS_CONFIG;
    const parsed = JSON.parse(raw) as Partial<GlassConfig>;
    return {
      theme: parsed.theme === 'light' ? 'light' : 'dark',
      material: parsed.material === 'liquid' ? 'liquid' : 'kaca',
      bgOpacity:
        typeof parsed.bgOpacity === 'number' && Number.isFinite(parsed.bgOpacity)
          ? Math.max(0.25, Math.min(0.92, parsed.bgOpacity))
          : DEFAULT_GLASS_CONFIG.bgOpacity,
      blurPx:
        typeof parsed.blurPx === 'number' && Number.isFinite(parsed.blurPx)
          ? Math.max(12, Math.min(64, parsed.blurPx))
          : DEFAULT_GLASS_CONFIG.blurPx,
      saturatePct:
        typeof parsed.saturatePct === 'number' && Number.isFinite(parsed.saturatePct)
          ? Math.max(100, Math.min(220, parsed.saturatePct))
          : DEFAULT_GLASS_CONFIG.saturatePct,
      glowOpacity:
        typeof parsed.glowOpacity === 'number' && Number.isFinite(parsed.glowOpacity)
          ? Math.max(0, Math.min(0.45, parsed.glowOpacity))
          : DEFAULT_GLASS_CONFIG.glowOpacity,
      displayScale:
        parsed.displayScale === '90%' || parsed.displayScale === '100%'
          ? parsed.displayScale
          : 'auto',
      accentColor:
        typeof parsed.accentColor === 'string' && parsed.accentColor.startsWith('#')
          ? parsed.accentColor
          : DEFAULT_GLASS_CONFIG.accentColor,
    };
  } catch {
    return DEFAULT_GLASS_CONFIG;
  }
}

export function saveStoredGlassConfig(config: GlassConfig): void {
  if (typeof window === 'undefined' || !window.localStorage) {
    return;
  }
  try {
    window.localStorage.setItem(GLASS_CONFIG_STORAGE_KEY, JSON.stringify(config));
  } catch {
    // Ignore storage quota errors
  }
}
