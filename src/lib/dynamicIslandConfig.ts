export type DynamicIslandDisplayMode = 'always' | 'playing' | 'minimized';
export type DynamicIslandStyle = 'liquid_glass_blur' | 'oled_black';
export type DynamicIslandShapeModel = 'island' | 'notch';

export interface DynamicIslandConfig {
  enabled: boolean;
  displayMode: DynamicIslandDisplayMode;
  style?: DynamicIslandStyle;
  shapeModel?: DynamicIslandShapeModel;
  capsuleMode?: 'capsule' | 'lyrics' | 'minimal';
  size?: 'small' | 'standard' | 'large';
  offsetX?: number;
  offsetY?: number;
}

export const DYNAMIC_ISLAND_STORAGE_KEY = 'nocty_dynamic_island_settings_v1';

export const DEFAULT_DYNAMIC_ISLAND_CONFIG: DynamicIslandConfig = {
  enabled: false,
  displayMode: 'playing',
  style: 'oled_black',
  shapeModel: 'island',
  capsuleMode: 'capsule',
  size: 'standard',
  offsetX: 0,
  offsetY: 0,
};

export function loadStoredDynamicIslandConfig(): DynamicIslandConfig {
  if (typeof window === 'undefined' || !window.localStorage) {
    return DEFAULT_DYNAMIC_ISLAND_CONFIG;
  }
  try {
    const raw = window.localStorage.getItem(DYNAMIC_ISLAND_STORAGE_KEY);
    if (!raw) return DEFAULT_DYNAMIC_ISLAND_CONFIG;
    const parsed = JSON.parse(raw) as Partial<DynamicIslandConfig>;
    const displayMode: DynamicIslandDisplayMode =
      parsed.displayMode === 'always' ||
      parsed.displayMode === 'playing' ||
      parsed.displayMode === 'minimized'
        ? parsed.displayMode
        : DEFAULT_DYNAMIC_ISLAND_CONFIG.displayMode;
    return {
      enabled: typeof parsed.enabled === 'boolean'
        ? parsed.enabled
        : DEFAULT_DYNAMIC_ISLAND_CONFIG.enabled,
      displayMode,
      style: parsed.style === 'oled_black' || parsed.style === 'oled'
        ? 'oled_black'
        : parsed.style === 'liquid_glass_blur'
          ? 'liquid_glass_blur'
          : DEFAULT_DYNAMIC_ISLAND_CONFIG.style,
      shapeModel: parsed.shapeModel === 'notch' ? 'notch' : 'island',
      capsuleMode: parsed.capsuleMode === 'lyrics' || parsed.capsuleMode === 'minimal' ? parsed.capsuleMode : 'capsule',
      size: parsed.size === 'small' || parsed.size === 'large' ? parsed.size : 'standard',
      offsetX: typeof parsed.offsetX === 'number' ? parsed.offsetX : 0,
      offsetY: typeof parsed.offsetY === 'number' ? parsed.offsetY : 0,
    };
  } catch {
    return DEFAULT_DYNAMIC_ISLAND_CONFIG;
  }
}

export function saveStoredDynamicIslandConfig(config: DynamicIslandConfig): void {
  if (typeof window === 'undefined' || !window.localStorage) {
    return;
  }
  try {
    window.localStorage.setItem(DYNAMIC_ISLAND_STORAGE_KEY, JSON.stringify(config));
  } catch {
    // Ignore storage quota errors
  }
}

export function shouldShowDynamicIsland(
  config: DynamicIslandConfig,
  runtime: { isPlaying: boolean; isWindowMinimized: boolean }
): boolean {
  if (!config.enabled) {
    return false;
  }
  switch (config.displayMode) {
    case 'always':
      return true;
    case 'playing':
      return runtime.isPlaying || runtime.isWindowMinimized;
    case 'minimized':
      return runtime.isWindowMinimized;
  }
}
