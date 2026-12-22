export const NOCTY_ANDROID_PREFS_KEY = 'nocty_android_v157_preferences';

export const ANDROID_DEFAULTS: Record<string, boolean | number | string> = {
  show_now_playing_friends: true,
  default_twin_public: true,
  snitch_mode_enabled: true,
  social_profile_public: true,
  language_code: 'id',
  audio_quality: 'lossless',
  transition_mode: 'automix',
  crossfade_seconds: 3,
  gapless_playback: true,
  volume_normalization: true,
  default_pitch_lock: true,
  background_keep_alive: true,
  ai_radio_dj_enabled: true,
  ai_radio_dj_voice_style: 'cowok',
  theme_mode: 'dark',
  glass_intensity: 1,
  critters_animation_enabled: true,
  profile_bg_mode: 'track_cover',
  perf_mode: 'balanced',
  dynamic_island_overlay: false,
  dynamic_island_model: 'capsule',
  dynamic_island_material: 'oled_black',
  dynamic_island_offset_x: 0,
  dynamic_island_offset_y: 0,
  dynamic_island_scale: 1,
};

const LEGACY_TO_ANDROID: Record<string, string> = {
  'privacy-now': 'show_now_playing_friends',
  'privacy-twin': 'default_twin_public',
  'privacy-snitch': 'snitch_mode_enabled',
  'privacy-profile': 'social_profile_public',
  'language': 'language_code',
  'stream-quality': 'audio_quality',
  'transition-mode': 'transition_mode',
  crossfade: 'crossfade_seconds',
  gapless: 'gapless_playback',
  normalization: 'volume_normalization',
  'pitch-lock': 'default_pitch_lock',
  'nocty-radio': 'ai_radio_dj_enabled',
  'radio-voice': 'ai_radio_dj_voice_style',
  'theme-mode': 'theme_mode',
  'glass-intensity': 'glass_intensity',
  critters: 'critters_animation_enabled',
  'profile-bg': 'profile_bg_mode',
  'perf-preset': 'perf_mode',
  'di-enabled': 'dynamic_island_overlay',
};

export function syncAndroidPreferenceKeys(preferences: Record<string, unknown>): void {
  for (const [legacyKey, androidKey] of Object.entries(LEGACY_TO_ANDROID)) {
    if (legacyKey in preferences) {
      localStorage.setItem(`nocty_android_${androidKey}`, JSON.stringify(preferences[legacyKey]));
    }
  }
  for (const [key, value] of Object.entries(ANDROID_DEFAULTS)) {
    if (localStorage.getItem(`nocty_android_${key}`) === null) {
      localStorage.setItem(`nocty_android_${key}`, JSON.stringify(value));
    }
  }
}
