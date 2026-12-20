export type DynamicIslandDisplayMode = 'always' | 'playing' | 'minimized';

export interface DynamicIslandConfig {
  enabled: boolean;
  displayMode: DynamicIslandDisplayMode;
}

export const DYNAMIC_ISLAND_STORAGE_KEY = 'nocty_dynamic_island_settings_v1';

export const DEFAULT_DYNAMIC_ISLAND_CONFIG: DynamicIslandConfig = {
  enabled: true,
  displayMode: 'playing',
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
      enabled: typeof parsed.enabled === 'boolean' ? parsed.enabled : true,
      displayMode,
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
