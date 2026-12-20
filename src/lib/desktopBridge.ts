import type { PlayerCommandPayload, PlayerStatePayload } from '../types/music';

export interface OfflineStorageStatus {
  directoryPath: string;
  usedMb: number;
  quotaMb: number;
  trackCount: number;
  isNativeFilesystem: boolean;
}

export interface WindowControlResult {
  action: 'minimize' | 'maximize' | 'close' | 'drag' | 'notch';
  handledByNative: boolean;
}

interface TauriWindowHandle {
  minimize: () => Promise<void>;
  toggleMaximize: () => Promise<void>;
  close: () => Promise<void>;
  startDragging: () => Promise<void>;
  setAlwaysOnTop?: (alwaysOnTop: boolean) => Promise<void>;
}

type TauriEventUnlisten = () => void;

interface TauriEventPayload<T> {
  payload: T;
}

interface TauriInternals {
  invoke?: <T = unknown>(cmd: string, args?: Record<string, unknown>) => Promise<T>;
  convertFileSrc?: (filePath: string, protocol?: string) => string;
  window?: {
    getCurrentWindow?: () => TauriWindowHandle;
  };
}

interface TauriGlobal {
  window?: {
    getCurrentWindow?: () => TauriWindowHandle;
  };
  event?: {
    emit?: <T = unknown>(event: string, payload?: T) => Promise<void>;
    listen?: <T = unknown>(
      event: string,
      handler: (event: TauriEventPayload<T>) => void
    ) => Promise<TauriEventUnlisten>;
  };
}

declare global {
  interface Window {
    __TAURI_INTERNALS__?: TauriInternals;
    __TAURI__?: TauriGlobal;
  }
}

export const IPC_EVENT_PLAYER_STATE = 'nocty:player-state';
export const IPC_EVENT_PLAYER_COMMAND = 'nocty:player-command';
export const IPC_EVENT_MAIN_MINIMIZED = 'nocty:main-minimized';

const SECURE_TOKEN_PREFIX = 'nocty-secure-token:';
const OFFLINE_MANIFEST_PREVIEW_KEY = 'nocty-offline-manifest';
const memoryTokenStore = new Map<string, string>();
const previewCommandListeners = new Set<(cmd: PlayerCommandPayload) => void>();
const previewStateListeners = new Set<(state: PlayerStatePayload) => void>();

export function isDesktopRuntime(): boolean {
  if (typeof window === 'undefined') {
    return false;
  }
  return Boolean(window.__TAURI_INTERNALS__ || window.__TAURI__);
}

function getTauriWindow(): TauriWindowHandle | null {
  if (typeof window === 'undefined') {
    return null;
  }
  return (
    window.__TAURI__?.window?.getCurrentWindow?.() ??
    window.__TAURI_INTERNALS__?.window?.getCurrentWindow?.() ??
    null
  );
}

export async function tauriInvoke<T = unknown>(
  cmd: string,
  args?: Record<string, unknown>
): Promise<T | null> {
  if (typeof window === 'undefined') {
    return null;
  }
  const invokeFn = window.__TAURI_INTERNALS__?.invoke;
  if (!invokeFn) {
    return null;
  }
  try {
    return await invokeFn<T>(cmd, args);
  } catch {
    return null;
  }
}

export function convertDesktopFileSrc(filePath: string): string {
  if (!filePath) {
    return filePath;
  }
  if (
    filePath.startsWith('http://') ||
    filePath.startsWith('https://') ||
    filePath.startsWith('blob:') ||
    filePath.startsWith('data:') ||
    filePath.startsWith('asset:') ||
    filePath.startsWith('/')
  ) {
    return filePath;
  }

  if (typeof window !== 'undefined' && window.__TAURI_INTERNALS__?.convertFileSrc) {
    try {
      return window.__TAURI_INTERNALS__.convertFileSrc(filePath, 'asset');
    } catch {
      // Fallback below
    }
  }

  if (isDesktopRuntime()) {
    const normalized = filePath.replace(/\\/g, '/').replace(/^\/+/, '');
    return `https://asset.localhost/${encodeURIComponent(normalized)}`;
  }

  return filePath;
}

export async function minimizeDesktopWindow(): Promise<WindowControlResult> {
  const nativeWindow = getTauriWindow();
  if (nativeWindow) {
    try {
      await nativeWindow.minimize();
      return { action: 'minimize', handledByNative: true };
    } catch {
      // Safe fallback to browser preview simulation
    }
  }
  return { action: 'minimize', handledByNative: false };
}

export async function toggleMaximizeDesktopWindow(): Promise<WindowControlResult> {
  const nativeWindow = getTauriWindow();
  if (nativeWindow) {
    try {
      await nativeWindow.toggleMaximize();
      return { action: 'maximize', handledByNative: true };
    } catch {
      // Safe fallback to browser preview simulation
    }
  }
  return { action: 'maximize', handledByNative: false };
}

export async function closeDesktopWindow(): Promise<WindowControlResult> {
  const nativeWindow = getTauriWindow();
  if (nativeWindow) {
    try {
      await nativeWindow.close();
      return { action: 'close', handledByNative: true };
    } catch {
      // Safe fallback to browser preview simulation
    }
  }
  return { action: 'close', handledByNative: false };
}

export async function startWindowDrag(): Promise<WindowControlResult> {
  const nativeWindow = getTauriWindow();
  if (nativeWindow) {
    try {
      await nativeWindow.startDragging();
      return { action: 'drag', handledByNative: true };
    } catch {
      // No-op in browser preview
    }
  }
  return { action: 'drag', handledByNative: false };
}

export async function setTopNotchOverlay(enabled: boolean): Promise<WindowControlResult> {
  const invoked = await tauriInvoke('set_top_notch_window', { enabled });
  if (invoked !== null) {
    return { action: 'notch', handledByNative: true };
  }
  return { action: 'notch', handledByNative: false };
}

export async function setNotchVisible(visible: boolean): Promise<WindowControlResult> {
  const invoked = await tauriInvoke('set_notch_visible', { visible });
  if (invoked !== null) {
    return { action: 'notch', handledByNative: true };
  }
  return setTopNotchOverlay(visible);
}

export async function setNotchClickThrough(ignore: boolean): Promise<WindowControlResult> {
  const invoked = await tauriInvoke('set_notch_click_through', { ignore });
  return { action: 'notch', handledByNative: invoked !== null };
}

async function emitTauriEvent<T>(eventName: string, payload: T): Promise<boolean> {
  if (typeof window === 'undefined') {
    return false;
  }

  const globalEmit = window.__TAURI__?.event?.emit;
  if (globalEmit) {
    try {
      await globalEmit(eventName, payload);
      return true;
    } catch {
      // Fall through to invoke
    }
  }

  if (window.__TAURI_INTERNALS__?.invoke) {
    const res = await tauriInvoke('plugin:event|emit', {
      event: eventName,
      payload,
    });
    if (res !== null) {
      return true;
    }
  }

  return false;
}

const IPC_BROADCAST_CHANNEL = 'nocty:ipc-bridge';
let sharedBroadcastChannel: BroadcastChannel | null = null;

function getSharedBroadcastChannel(): BroadcastChannel | null {
  if (typeof BroadcastChannel === 'undefined') {
    return null;
  }
  if (!sharedBroadcastChannel) {
    try {
      sharedBroadcastChannel = new BroadcastChannel(IPC_BROADCAST_CHANNEL);
      (sharedBroadcastChannel as unknown as { unref?: () => void }).unref?.();
    } catch {
      return null;
    }
  }
  return sharedBroadcastChannel;
}

export async function emitPlayerState(payload: PlayerStatePayload): Promise<boolean> {
  previewStateListeners.forEach((listener) => listener(payload));
  if (typeof window !== 'undefined') {
    try {
      window.dispatchEvent(new CustomEvent(IPC_EVENT_PLAYER_STATE, { detail: payload }));
    } catch {
      // Ignore in restricted environments
    }
  }
  try {
    getSharedBroadcastChannel()?.postMessage({ event: IPC_EVENT_PLAYER_STATE, payload });
  } catch {
    // Ignore BroadcastChannel errors
  }
  return emitTauriEvent(IPC_EVENT_PLAYER_STATE, payload);
}

export async function emitPlayerCommand(command: PlayerCommandPayload): Promise<boolean> {
  previewCommandListeners.forEach((listener) => listener(command));
  if (typeof window !== 'undefined') {
    try {
      window.dispatchEvent(new CustomEvent(IPC_EVENT_PLAYER_COMMAND, { detail: command }));
    } catch {
      // Ignore in restricted environments
    }
  }
  try {
    getSharedBroadcastChannel()?.postMessage({ event: IPC_EVENT_PLAYER_COMMAND, payload: command });
  } catch {
    // Ignore BroadcastChannel errors
  }
  return emitTauriEvent(IPC_EVENT_PLAYER_COMMAND, command);
}

export function onPlayerCommand(
  handler: (command: PlayerCommandPayload) => void
): () => void {
  previewCommandListeners.add(handler);
  let tauriUnlisten: TauriEventUnlisten | null = null;
  let disposed = false;

  const domHandler = (evt: Event) => {
    const custom = evt as CustomEvent<PlayerCommandPayload>;
    if (custom.detail) {
      handler(custom.detail);
    }
  };

  let bc: BroadcastChannel | null = null;
  if (typeof BroadcastChannel !== 'undefined') {
    try {
      bc = new BroadcastChannel(IPC_BROADCAST_CHANNEL);
      bc.onmessage = (evt) => {
        const data = evt.data as { event?: string; payload?: PlayerCommandPayload } | undefined;
        if (!disposed && data?.event === IPC_EVENT_PLAYER_COMMAND && data.payload) {
          handler(data.payload);
        }
      };
    } catch {
      bc = null;
    }
  }

  if (typeof window !== 'undefined') {
    window.addEventListener(IPC_EVENT_PLAYER_COMMAND, domHandler);

    const tauriListen = window.__TAURI__?.event?.listen;
    if (tauriListen) {
      void tauriListen<PlayerCommandPayload>(IPC_EVENT_PLAYER_COMMAND, (event) => {
        if (!disposed && event.payload) {
          handler(event.payload);
        }
      })
        .then((unlisten) => {
          if (disposed) {
            unlisten();
          } else {
            tauriUnlisten = unlisten;
          }
        })
        .catch(() => {
          // Safe fallback in preview
        });
    }
  }

  return () => {
    disposed = true;
    previewCommandListeners.delete(handler);
    if (typeof window !== 'undefined') {
      window.removeEventListener(IPC_EVENT_PLAYER_COMMAND, domHandler);
    }
    bc?.close();
    if (tauriUnlisten) {
      tauriUnlisten();
    }
  };
}

export function onPlayerState(
  handler: (state: PlayerStatePayload) => void
): () => void {
  previewStateListeners.add(handler);
  let tauriUnlisten: TauriEventUnlisten | null = null;
  let disposed = false;

  const domHandler = (evt: Event) => {
    const custom = evt as CustomEvent<PlayerStatePayload>;
    if (custom.detail) {
      handler(custom.detail);
    }
  };

  let bc: BroadcastChannel | null = null;
  if (typeof BroadcastChannel !== 'undefined') {
    try {
      bc = new BroadcastChannel(IPC_BROADCAST_CHANNEL);
      bc.onmessage = (evt) => {
        const data = evt.data as { event?: string; payload?: PlayerStatePayload } | undefined;
        if (!disposed && data?.event === IPC_EVENT_PLAYER_STATE && data.payload) {
          handler(data.payload);
        }
      };
    } catch {
      bc = null;
    }
  }

  if (typeof window !== 'undefined') {
    window.addEventListener(IPC_EVENT_PLAYER_STATE, domHandler);

    const tauriListen = window.__TAURI__?.event?.listen;
    if (tauriListen) {
      void tauriListen<PlayerStatePayload>(IPC_EVENT_PLAYER_STATE, (event) => {
        if (!disposed && event.payload) {
          handler(event.payload);
        }
      })
        .then((unlisten) => {
          if (disposed) {
            unlisten();
          } else {
            tauriUnlisten = unlisten;
          }
        })
        .catch(() => {
          // Safe fallback in preview
        });
    }
  }

  return () => {
    disposed = true;
    previewStateListeners.delete(handler);
    if (typeof window !== 'undefined') {
      window.removeEventListener(IPC_EVENT_PLAYER_STATE, domHandler);
    }
    bc?.close();
    if (tauriUnlisten) {
      tauriUnlisten();
    }
  };
}

export function onMainMinimized(handler: (minimized: boolean) => void): () => void {
  let tauriUnlisten: TauriEventUnlisten | null = null;
  let disposed = false;

  const visibilityHandler = () => {
    if (!disposed && typeof document !== 'undefined') {
      handler(document.visibilityState === 'hidden');
    }
  };

  if (typeof window !== 'undefined') {
    const tauriListen = window.__TAURI__?.event?.listen;
    if (tauriListen) {
      void tauriListen<boolean>(IPC_EVENT_MAIN_MINIMIZED, (event) => {
        if (!disposed && typeof event.payload === 'boolean') {
          handler(event.payload);
        }
      })
        .then((unlisten) => {
          if (disposed) {
            unlisten();
          } else {
            tauriUnlisten = unlisten;
          }
        })
        .catch(() => {
          // Safe fallback in preview
        });
    } else if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', visibilityHandler);
    }
  }

  return () => {
    disposed = true;
    if (typeof document !== 'undefined') {
      document.removeEventListener('visibilitychange', visibilityHandler);
    }
    if (tauriUnlisten) {
      tauriUnlisten();
    }
  };
}

export async function saveSecureToken(key: string, value: string): Promise<boolean> {
  if (!key) {
    return false;
  }
  const nativeSaved = await tauriInvoke<boolean>('save_secure_token', { key, value });
  if (nativeSaved !== null) {
    return true;
  }

  memoryTokenStore.set(key, value);
  if (typeof window !== 'undefined' && window.sessionStorage) {
    try {
      window.sessionStorage.setItem(`${SECURE_TOKEN_PREFIX}${key}`, value);
      return true;
    } catch {
      return false;
    }
  }
  return true;
}

export async function getSecureToken(key: string): Promise<string | null> {
  if (!key) {
    return null;
  }
  const nativeValue = await tauriInvoke<string | null>('get_secure_token', { key });
  if (typeof nativeValue === 'string') {
    return nativeValue;
  }

  if (typeof window !== 'undefined' && window.sessionStorage) {
    try {
      const stored = window.sessionStorage.getItem(`${SECURE_TOKEN_PREFIX}${key}`);
      if (stored !== null) {
        return stored;
      }
    } catch {
      // Ignore storage access errors
    }
  }
  return memoryTokenStore.get(key) ?? null;
}

export async function deleteSecureToken(key: string): Promise<boolean> {
  if (!key) {
    return false;
  }
  await tauriInvoke('delete_secure_token', { key });
  memoryTokenStore.delete(key);
  if (typeof window !== 'undefined' && window.sessionStorage) {
    try {
      window.sessionStorage.removeItem(`${SECURE_TOKEN_PREFIX}${key}`);
    } catch {
      // Ignore
    }
  }
  return true;
}

// Tauri v2 tauri-plugin-fs helpers with safe browser preview fallback
const APPDATA_BASE_DIR_ENUM = 22; // Tauri v2 BaseDirectory.AppData

export async function getOfflineDirectoryPath(): Promise<string> {
  if (isDesktopRuntime()) {
    const resolved = await tauriInvoke<string>('plugin:path|resolve_directory', {
      directory: APPDATA_BASE_DIR_ENUM,
      path: 'NOCTY/offline',
    });
    if (resolved) {
      return resolved;
    }
    return '%APPDATA%\\NOCTY\\offline';
  }
  return '%APPDATA%/NOCTY/offline';
}

export async function readOfflineManifestJson(): Promise<string | null> {
  if (isDesktopRuntime()) {
    const content = await tauriInvoke<string>('plugin:fs|read_text_file', {
      path: 'NOCTY/offline/offline_manifest.json',
      options: { baseDir: APPDATA_BASE_DIR_ENUM },
    });
    if (typeof content === 'string') {
      return content;
    }
  }

  if (typeof window !== 'undefined' && window.localStorage) {
    try {
      return window.localStorage.getItem(OFFLINE_MANIFEST_PREVIEW_KEY);
    } catch {
      return null;
    }
  }
  return null;
}

export async function writeOfflineManifestJson(json: string): Promise<boolean> {
  if (isDesktopRuntime()) {
    await tauriInvoke('plugin:fs|mkdir', {
      path: 'NOCTY/offline',
      options: { baseDir: APPDATA_BASE_DIR_ENUM, recursive: true },
    });
    const wrote = await tauriInvoke('plugin:fs|write_text_file', {
      path: 'NOCTY/offline/offline_manifest.json',
      contents: json,
      options: { baseDir: APPDATA_BASE_DIR_ENUM },
    });
    if (wrote !== null) {
      return true;
    }
  }

  if (typeof window !== 'undefined' && window.localStorage) {
    try {
      window.localStorage.setItem(OFFLINE_MANIFEST_PREVIEW_KEY, json);
      return true;
    } catch {
      return false;
    }
  }
  return true;
}

export async function writeOfflineMediaBytes(
  relativePath: string,
  bytes: Uint8Array
): Promise<string | null> {
  if (!isDesktopRuntime()) {
    return null;
  }
  const fullRelative = `NOCTY/offline/${relativePath.replace(/^\/+/, '')}`;
  const parentFolder = fullRelative.split('/').slice(0, -1).join('/');
  if (parentFolder) {
    await tauriInvoke('plugin:fs|mkdir', {
      path: parentFolder,
      options: { baseDir: APPDATA_BASE_DIR_ENUM, recursive: true },
    });
  }
  const wrote = await tauriInvoke('plugin:fs|write_file', {
    path: fullRelative,
    contents: Array.from(bytes),
    options: { baseDir: APPDATA_BASE_DIR_ENUM },
  });
  if (wrote === null) {
    return null;
  }
  const baseDir = await getOfflineDirectoryPath();
  return `${baseDir}/${relativePath.replace(/^\/+/, '')}`;
}

export async function desktopPathExists(path: string): Promise<boolean> {
  if (!isDesktopRuntime()) {
    return false;
  }
  const exists = await tauriInvoke<boolean>('plugin:fs|exists', {
    path,
    options: path.includes(':\\') || path.startsWith('/') ? undefined : { baseDir: APPDATA_BASE_DIR_ENUM },
  });
  return Boolean(exists);
}

export async function removeOfflineMediaFile(path: string): Promise<void> {
  if (!isDesktopRuntime() || !path) {
    return;
  }
  await tauriInvoke('plugin:fs|remove', {
    path,
    options: path.includes(':\\') || path.startsWith('/') ? undefined : { baseDir: APPDATA_BASE_DIR_ENUM },
  });
}

export function getOfflineStorageStatus(offlineTrackCount: number): OfflineStorageStatus {
  const desktop = isDesktopRuntime();
  return {
    directoryPath: desktop
      ? '%APPDATA%\\NOCTY\\offline'
      : 'Preview Sandbox (Target: %APPDATA%\\NOCTY\\offline)',
    usedMb: offlineTrackCount * 28.4,
    quotaMb: 8192,
    trackCount: offlineTrackCount,
    isNativeFilesystem: desktop,
  };
}
