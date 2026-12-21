import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence } from 'framer-motion';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { emit } from '@tauri-apps/api/event';
import { BottomPlayerBar } from './components/desktop/BottomPlayerBar';
import { DesktopImmersionStage } from './components/desktop/DesktopImmersionStage';
import { MainView } from './components/desktop/MainView';
import { RightPanel } from './components/desktop/RightPanel';
import { Sidebar } from './components/layout/Sidebar';
import { Titlebar } from './components/layout/Titlebar';
import {
  AppearanceSettingsModal,
  type SettingsModalTab,
} from './components/modals/AppearanceSettingsModal';
import { TwinRoomAndSyncModal } from './components/modals/TwinRoomAndSyncModal';
import { useMusicPlayer } from './hooks/useMusicPlayer';
import { extractCoverAccentColor } from './lib/accentColor';
import {
  emitPlayerState,
  isDesktopRuntime,
  onMainMinimized,
  onPlayerCommand,
  setNotchVisible,
} from './lib/desktopBridge';
import {
  loadStoredDynamicIslandConfig,
  saveStoredDynamicIslandConfig,
  shouldShowDynamicIsland,
  type DynamicIslandConfig,
} from './lib/dynamicIslandConfig';
import {
  applyGlassConfigToRoot,
  loadStoredGlassConfig,
  saveStoredGlassConfig,
  type GlassConfig,
} from './lib/glassConfig';
import { loadHomeDiscovery, searchCatalog } from './engine/SearchService';
import { defaultStreamResolver } from './engine/StreamResolver';
import { directMessageService, type TwinDirectMessage } from './realtime/DirectMessageService';
import { twinRoomService, type TwinRoomSnapshot } from './realtime/TwinRoomService';
import { authSyncService, type AuthSyncState, type UserProfile } from './services/AuthSyncService';
import { librarySyncService } from './services/LibrarySyncService';
import { fetchLyricsForTrack } from './services/LyricsService';
import type { AlbumRelease } from './services/itunesSearch';
import type { PlaylistMetadata, Track } from './types/music';
import type { DesktopPlaylist, DesktopRoute } from './types/navigation';

const LIKED_STORAGE_KEY = 'nocty_liked_tracks_v1';
const PLAYLISTS_STORAGE_KEY = 'nocty_playlists_v1';

function loadStoredLikedTracks(): Track[] {
  try {
    const raw = localStorage.getItem(LIKED_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function loadStoredPlaylists(): DesktopPlaylist[] | null {
  try {
    const raw = localStorage.getItem(PLAYLISTS_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

export default function App() {
  // Navigation history stack
  const [history, setHistory] = useState<DesktopRoute[]>([{ kind: 'home' }]);
  const [historyIndex, setHistoryIndex] = useState(0);
  const activeRoute = history[historyIndex] ?? { kind: 'home' };

  // Appearance (Dark/Light, Kaca/Liquid, real-time glass sliders + dynamic accent)
  const [glassConfig, setGlassConfig] = useState<GlassConfig>(() => loadStoredGlassConfig());

  // Dynamic Island overlay settings (persisted in localStorage)
  const [dynamicIslandConfig, setDynamicIslandConfig] = useState<DynamicIslandConfig>(() =>
    loadStoredDynamicIslandConfig()
  );
  const [isWindowMinimized, setIsWindowMinimized] = useState(false);
  const [isMaximized, setIsMaximized] = useState(true);

  useEffect(() => {
    let disposed = false;
    let unlistenResized: (() => void) | undefined;

    const useBrowserFallback = () => {
      setIsMaximized(true);
    };

    const updateTauriMaximized = async () => {
      try {
        const next = await getCurrentWindow().isMaximized();
        if (!disposed) setIsMaximized(next);
      } catch {
        if (!disposed) useBrowserFallback();
      }
    };

    if (isDesktopRuntime()) {
      void updateTauriMaximized();
      void getCurrentWindow()
        .onResized(() => {
          void updateTauriMaximized();
        })
        .then((unlisten) => {
          if (disposed) unlisten();
          else unlistenResized = unlisten;
        })
        .catch(() => {
          if (!disposed) useBrowserFallback();
        });
    } else {
      useBrowserFallback();
      window.addEventListener('resize', useBrowserFallback);
    }

    return () => {
      disposed = true;
      unlistenResized?.();
      window.removeEventListener('resize', useBrowserFallback);
    };
  }, []);

  // Overlay & Shell UI states
  const [isPlayerMinimized, setIsPlayerMinimized] = useState(false);
  const [isImmersionOpen, setIsImmersionOpen] = useState(false);
  const [settingsTab, setSettingsTab] = useState<SettingsModalTab | null>(null);
  const [twinModalTab, setTwinModalTab] = useState<'account' | 'twin' | 'sync' | null>(null);
  const [authState, setAuthState] = useState<AuthSyncState>(() => authSyncService.getState());

  // Twin Room & 1:1 Direct Messages realtime state
  const [roomSnapshot, setRoomSnapshot] = useState<TwinRoomSnapshot>({
    room: null,
    members: [],
    lobbyRooms: [],
    chatFeed: [],
    isRealtimeConnected: false,
    mode: 'preview',
  });
  const [dmPeer, setDmPeer] = useState<UserProfile | null>(null);
  const [dmMessages, setDmMessages] = useState<TwinDirectMessage[]>([]);

  // Home Discovery from real iTunes Search API
  const [homeLoading, setHomeLoading] = useState(true);
  const [quickPicks, setQuickPicks] = useState<Track[]>([]);
  const [releases, setReleases] = useState<AlbumRelease[]>([]);
  const [topTracks, setTopTracks] = useState<Track[]>([]);
  const [initialTrack, setInitialTrack] = useState<Track | null>(null);

  // Live Search state
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<Track[]>([]);
  const [isSearching, setIsSearching] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [searchTriggerCount, setSearchTriggerCount] = useState(0);

  // Liked Songs & Playlists
  const [likedTracks, setLikedTracks] = useState<Track[]>(() => loadStoredLikedTracks());
  const [playlists, setPlaylists] = useState<DesktopPlaylist[]>(
    () =>
      loadStoredPlaylists() ?? [
        { id: 'pl-indie', name: 'Indie Indonesia', tracks: [] },
        { id: 'pl-senja', name: 'Sore & Senja', tracks: [] },
      ]
  );

  // Collapsible Right Panel + Toast + Mood + Lyrics Sync State
  const [rightPanelOpen, setRightPanelOpen] = useState(true);
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [activeMood, setActiveMood] = useState<string | null>(null);
  const [isLyricsLoading, setIsLyricsLoading] = useState(false);
  const [isLyricsSynced, setIsLyricsSynced] = useState(true);
  const consecutiveSkipCountRef = useRef(0);
  const autoQueueInFlightRef = useRef<string | null>(null);

  const likedIds = useMemo(() => new Set(likedTracks.map((t) => t.id)), [likedTracks]);

  const allCatalog = useMemo(() => {
    const map = new Map<string, Track>();
    for (const t of [...topTracks, ...searchResults, ...likedTracks]) {
      map.set(t.id, t);
    }
    return Array.from(map.values());
  }, [topTracks, searchResults, likedTracks]);

  const showToast = useCallback((msg: string) => {
    setToastMessage(msg);
  }, []);

  useEffect(() => {
    if (!toastMessage) return;
    const timer = window.setTimeout(() => setToastMessage(null), 3200);
    return () => window.clearTimeout(timer);
  }, [toastMessage]);

  const playerNextRef = useRef<() => Promise<void>>(async () => {});

  const handleTrackFailed = useCallback(
    (failedTrack: Track, errorMessage: string) => {
      if (!isDesktopRuntime() && !defaultStreamResolver.hasFullTrackResolver()) {
        showToast(`${failedTrack.title}: ${errorMessage}`);
        return;
      }
      if (consecutiveSkipCountRef.current >= 2) {
        consecutiveSkipCountRef.current = 0;
        showToast(`Gagal memutar ${failedTrack.title}. ${errorMessage}`);
        return;
      }
      consecutiveSkipCountRef.current += 1;
      showToast(`Melewati "${failedTrack.title}" (${errorMessage})`);
      window.setTimeout(() => {
        void playerNextRef.current();
      }, 450);
    },
    [showToast]
  );

  const player = useMusicPlayer({
    initialQueue: topTracks,
    initialTrack,
    catalog: allCatalog,
    onTrackFailed: handleTrackFailed,
  });

  playerNextRef.current = player.next;

  useEffect(() => {
    if (player.snapshot.state === 'PLAYING') {
      consecutiveSkipCountRef.current = 0;
    }
  }, [player.snapshot.state]);

  const offlineIds = useMemo(
    () => new Set(player.offlineTracks.map((t) => t.id)),
    [player.offlineTracks]
  );

  const setQueueRef = useRef(player.setQueue);
  setQueueRef.current = player.setQueue;

  // Apply & persist GlassConfig CSS vars in real time
  useEffect(() => {
    applyGlassConfigToRoot(glassConfig);
    saveStoredGlassConfig(glassConfig);
  }, [glassConfig]);

  // Persist Dynamic Island config in localStorage
  useEffect(() => {
    saveStoredDynamicIslandConfig(dynamicIslandConfig);
    window.dispatchEvent(
      new CustomEvent('nocty-dynamic-island-updated', { detail: dynamicIslandConfig })
    );
    if (isDesktopRuntime()) {
      void emit('nocty-settings-updated', dynamicIslandConfig).catch(() => {});
    }
  }, [dynamicIslandConfig]);

  // Track main window minimize state (native Tauri event with visibilitychange fallback)
  useEffect(() => {
    return onMainMinimized(setIsWindowMinimized);
  }, []);

  // Show/hide Dynamic Island overlay and immediately sync current playback state
  const broadcastPlayerStateRef = useRef(player.broadcastPlayerState);
  broadcastPlayerStateRef.current = player.broadcastPlayerState;
  const isPlayingNow = player.snapshot.state === 'PLAYING';
  useEffect(() => {
    const visible = shouldShowDynamicIsland(dynamicIslandConfig, {
      isPlaying: isPlayingNow,
      isWindowMinimized,
    });
    void setNotchVisible(visible);
    if (visible) {
      broadcastPlayerStateRef.current();
    }
  }, [dynamicIslandConfig, isPlayingNow, isWindowMinimized]);

  // Extract subtle adaptive cover accent when active track changes
  useEffect(() => {
    const track = player.activeTrack;
    if (!track) return;
    let cancelled = false;

    void extractCoverAccentColor(
      track.coverUrl,
      `${track.title}-${track.artist}`
    ).then((accentHex) => {
      if (!cancelled) {
        setGlassConfig((prev) =>
          prev.accentColor === accentHex ? prev : { ...prev, accentColor: accentHex }
        );
      }
    });

    return () => {
      cancelled = true;
    };
  }, [player.activeTrack?.id, player.activeTrack?.coverUrl]);

  // Initialize unified Auth & Realtime Cloud Library Sync (Android <-> Windows)
  const likedRef = useRef(likedTracks);
  likedRef.current = likedTracks;
  const playlistsRef = useRef(playlists);
  playlistsRef.current = playlists;
  const catalogRef = useRef(allCatalog);
  catalogRef.current = allCatalog;
  const lastRecordedTrackIdRef = useRef<string | null>(null);

  useEffect(() => {
    const unsubAuth = authSyncService.subscribe(setAuthState);
    void authSyncService.initialize(
      () => ({
        likedTracks: likedRef.current,
        playlists: playlistsRef.current,
        knownCatalog: catalogRef.current,
      }),
      (merged) => {
        setLikedTracks(merged.likedTracks);
        if (merged.playlists.length > 0) {
          setPlaylists(merged.playlists);
        }
      }
    );
    return () => {
      unsubAuth();
    };
  }, []);

  useEffect(() => {
    if (!authState.userId || authState.mode !== 'supabase') {
      return;
    }
    return librarySyncService.subscribeRealtime(
      authState.userId,
      {
        onFavoritesUpdated: (_ids, tracks) => setLikedTracks(tracks),
        onPlaylistsUpdated: (cloudPlaylists) => {
          if (cloudPlaylists.length > 0) {
            setPlaylists(cloudPlaylists);
          }
        },
      },
      () => catalogRef.current
    );
  }, [authState.userId, authState.mode]);

  // Record playback history when a track begins playing
  useEffect(() => {
    const track = player.activeTrack;
    if (!track || player.snapshot.state !== 'PLAYING') {
      return;
    }
    if (lastRecordedTrackIdRef.current === track.id) {
      return;
    }
    lastRecordedTrackIdRef.current = track.id;
    const cloudUserId = authState.mode === 'supabase' ? authState.userId : null;
    void librarySyncService.recordPlaybackHistory(
      track,
      Math.round((track.durationSec || 0) * 1000),
      cloudUserId
    );
  }, [player.activeTrack, player.snapshot.state, authState.mode, authState.userId]);

  // Subscribe to TwinRoomService & DirectMessageService
  useEffect(() => {
    const unsubRoom = twinRoomService.subscribe(setRoomSnapshot);
    const unsubMsgs = directMessageService.subscribe(setDmMessages);
    void twinRoomService.subscribeLobbyRealtime();
    return () => {
      unsubRoom();
      unsubMsgs();
    };
  }, []);

  useEffect(() => {
    const myActorId = authState.userId || 'local-user-windows';
    if (dmPeer) {
      void directMessageService.connectThread(myActorId, dmPeer.id);
    } else {
      directMessageService.disconnect();
    }
  }, [dmPeer, authState.userId]);

  // Persist likes & playlists
  useEffect(() => {
    try {
      localStorage.setItem(LIKED_STORAGE_KEY, JSON.stringify(likedTracks));
    } catch {
      // Ignore storage quota errors
    }
  }, [likedTracks]);

  useEffect(() => {
    try {
      localStorage.setItem(PLAYLISTS_STORAGE_KEY, JSON.stringify(playlists));
    } catch {
      // Ignore storage quota errors
    }
  }, [playlists]);

  // Initial Home load from SearchService
  useEffect(() => {
    const controller = new AbortController();
    setHomeLoading(true);

    void loadHomeDiscovery({ signal: controller.signal })
      .then((bundle) => {
        if (controller.signal.aborted) return;
        setQuickPicks(bundle.quickPicks);
        setReleases(bundle.releases);
        setTopTracks(bundle.topTracks);
        if (bundle.topTracks.length > 0) {
          setInitialTrack((prev) => prev ?? bundle.topTracks[0]);
          setQueueRef.current(bundle.topTracks);
          setPlaylists((prev) =>
            prev.map((pl, idx) => {
              if (pl.tracks.length > 0) return pl;
              if (idx === 0) return { ...pl, tracks: bundle.topTracks.slice(0, 6) };
              if (idx === 1) return { ...pl, tracks: bundle.topTracks.slice(6, 12) };
              return pl;
            })
          );
        }
      })
      .catch(() => {
        // Keep empty safe state if network unavailable
      })
      .finally(() => {
        if (!controller.signal.aborted) {
          setHomeLoading(false);
        }
      });

    return () => {
      controller.abort();
    };
  }, []);

  // Debounced live SearchService catalog query
  useEffect(() => {
    const clean = searchQuery.trim();
    if (!clean) {
      setSearchResults([]);
      setIsSearching(false);
      setSearchError(null);
      return;
    }

    const controller = new AbortController();
    setIsSearching(true);
    setSearchError(null);

    const filterLocalCatalog = (query: string): Track[] => {
      const terms = query.toLowerCase().split(/\s+/).filter(Boolean);
      if (terms.length === 0) return [];
      return catalogRef.current.filter((track) => {
        const haystack = [track.title, track.artist, track.album ?? '', track.genre ?? '']
          .join(' ')
          .toLowerCase();
        return terms.every((term) => haystack.includes(term));
      });
    };

    const timerId = window.setTimeout(() => {
      void searchCatalog(clean, {
        limit: 20,
        signal: controller.signal,
      })
        .then((tracks) => {
          if (!controller.signal.aborted) {
            const resolved =
              tracks.length > 0 || isDesktopRuntime() ? tracks : filterLocalCatalog(clean);
            setSearchResults(resolved);
            setIsSearching(false);
          }
        })
        .catch((err) => {
          if (controller.signal.aborted) return;
          if (err instanceof DOMException && err.name === 'AbortError') return;
          if (!isDesktopRuntime()) {
            const localFallback = filterLocalCatalog(clean);
            if (localFallback.length > 0) {
              setSearchResults(localFallback);
              setSearchError(null);
              setIsSearching(false);
              return;
            }
          }
          setSearchError('Tidak dapat memuat hasil pencarian. Periksa koneksi internet.');
          setIsSearching(false);
        });
    }, 350);

    return () => {
      window.clearTimeout(timerId);
      controller.abort();
    };
  }, [searchQuery, searchTriggerCount]);

  // Fetch real LRCLIB synced lyrics whenever activeTrack changes
  const setLyricsRef = useRef(player.setLyrics);
  setLyricsRef.current = player.setLyrics;
  useEffect(() => {
    const track = player.activeTrack;
    if (!track) {
      setLyricsRef.current([]);
      setIsLyricsLoading(false);
      setIsLyricsSynced(false);
      return;
    }

    const controller = new AbortController();
    setIsLyricsLoading(true);
    setLyricsRef.current([]);

    void fetchLyricsForTrack(track, { signal: controller.signal })
      .then((res) => {
        if (controller.signal.aborted) return;
        setLyricsRef.current(res.lines);
        setIsLyricsSynced(res.isSynced);
        setIsLyricsLoading(false);
      })
      .catch((err) => {
        if (controller.signal.aborted) return;
        if (err instanceof DOMException && err.name === 'AbortError') return;
        setLyricsRef.current([]);
        setIsLyricsSynced(false);
        setIsLyricsLoading(false);
      });

    return () => {
      controller.abort();
    };
  }, [player.activeTrack?.id]);

  // History navigation
  const handleNavigate = useCallback(
    (route: DesktopRoute) => {
      if (searchQuery.trim().length > 0 && route.kind !== 'search') {
        setSearchQuery('');
      }
      const current = history[historyIndex];
      const sameRoute =
        current?.kind === route.kind &&
        (route.kind !== 'playlist' ||
          (current.kind === 'playlist' && current.playlistId === route.playlistId)) &&
        (route.kind !== 'album' ||
          (current.kind === 'album' && current.albumId === route.albumId));

      if (sameRoute) {
        return;
      }
      const nextHistory = history.slice(0, historyIndex + 1);
      nextHistory.push(route);
      setHistory(nextHistory);
      setHistoryIndex(nextHistory.length - 1);
    },
    [history, historyIndex, searchQuery]
  );

  const handleGoBack = useCallback(() => {
    if (searchQuery.trim().length > 0) {
      setSearchQuery('');
      return;
    }
    setHistoryIndex((i) => Math.max(0, i - 1));
  }, [searchQuery]);

  const handleGoForward = useCallback(() => {
    setHistoryIndex((i) => Math.min(history.length - 1, i + 1));
  }, [history.length]);

  const handlePlayTrack = useCallback(
    (track: Track, queueContext?: Track[]) => {
      const nextQ = queueContext && queueContext.length > 0 ? queueContext : [track];
      void player.playTrack(track, nextQ);
    },
    [player]
  );

  const handleToggleLike = useCallback(
    (trackId: string) => {
      const existing = likedTracks.find((t) => t.id === trackId);
      const source =
        existing ??
        allCatalog.find((t) => t.id === trackId) ??
        (player.activeTrack?.id === trackId ? player.activeTrack : undefined);
      if (!source) return;

      if (!existing) {
        player.recordRadioLike(source);
      }

      const cloudUserId = authState.mode === 'supabase' ? authState.userId : null;
      void librarySyncService
        .toggleLike(source, cloudUserId, likedTracks)
        .then((res) => {
          setLikedTracks(res.likedTracks);
        });
    },
    [likedTracks, allCatalog, player, authState.mode, authState.userId]
  );

  useEffect(() => {
    return onPlayerCommand((command) => {
      if (command.type === 'TOGGLE_LIKE' && player.activeTrack) {
        handleToggleLike(player.activeTrack.id);
      }
    });
  }, [handleToggleLike, player.activeTrack]);

  useEffect(() => {
    const track = player.activeTrack;
    void emitPlayerState({
      state: player.snapshot.state,
      isPlaying: player.snapshot.state === 'PLAYING',
      trackId: track?.id ?? null,
      title: track?.title ?? '',
      artist: track?.artist ?? '',
      coverUrl: track?.coverUrl ?? '',
      currentTimeSec: player.snapshot.currentTimeSec,
      durationSec: player.snapshot.durationSec || track?.durationSec || 0,
      activeLyricText: player.activeLyricLine?.text ?? '',
      isLiked: track ? likedTracks.some((liked) => liked.id === track.id) : false,
      lyrics: player.lyricLines.map((line) => ({ time: line.timeMs / 1000, text: line.text })),
      queue: (player.isRadioMode ? player.radioQueue : player.queue).slice(0, 20),
    });
  }, [
    player.snapshot,
    player.activeTrack,
    player.activeLyricLine,
    player.lyricLines,
    player.queue,
    player.radioQueue,
    player.isRadioMode,
    likedTracks,
  ]);

  const handleToggleOffline = useCallback(
    async (track: Track) => {
      if (offlineIds.has(track.id)) {
        await player.removeOfflineTrack(track.id);
        return;
      }
      try {
        const controller = new AbortController();
        const resolved = await defaultStreamResolver.resolveBestStream(track, controller.signal);
        await player.downloadOfflineTrack(track, resolved.url);
      } catch {
        // Offline download requires resolvable stream URL in desktop runtime
      }
    },
    [offlineIds, player]
  );

  const handleStartRadioFromActive = useCallback(async () => {
    const seedTrack = player.activeTrack ?? topTracks[0];
    if (!seedTrack) return;
    const relatedArtists: Record<string, string[]> = {
      tulus: ['Hindia', 'Nadin Amizah', 'Bernadya', 'Kahitna'],
      hindia: ['Tulus', 'Nadin Amizah', 'Raisa', 'Yura Yunita'],
      'nadin amizah': ['Hindia', 'Tulus', 'Bernadya', 'Yura Yunita'],
      bernadya: ['Nadin Amizah', 'Hindia', 'Tulus', 'Yura Yunita'],
      kahitna: ['Tulus', 'Raisa', 'Yura Yunita', 'Nadin Amizah'],
    };
    const seedArtistKey = seedTrack.artist.toLowerCase();
    const similarArtists =
      relatedArtists[seedArtistKey] ??
      relatedArtists[Object.keys(relatedArtists).find((key) => seedArtistKey.includes(key)) ?? ''] ??
      [seedTrack.artist];
    const vibe = seedTrack.genre?.trim() || 'pop indie Indonesia';
    const radioSearchQueries = [
      `lagu mirip ${seedTrack.artist} ${vibe}`,
      ...similarArtists.slice(0, 3).map((artist) => `${artist} ${vibe}`),
    ];
    let pool = allCatalog;
    try {
      const batches = await Promise.all(
        radioSearchQueries.map((query) => searchCatalog(query, { limit: 10 }).catch(() => []))
      );
      const related = batches.flat();
      if (related.length > 0) {
        const seen = new Set(pool.map((track) => track.id));
        pool = [
          ...pool,
          ...related.filter((track) => {
            if (seen.has(track.id)) return false;
            seen.add(track.id);
            return true;
          }),
        ];
      }
    } catch {
      // Fall back to already loaded catalog
    }
    void player.startRadio(
      {
        trackId: seedTrack.id,
        artist: seedTrack.artist,
        title: seedTrack.title,
        genre: seedTrack.genre,
        era: seedTrack.era,
        region: seedTrack.region,
        language: seedTrack.language,
      },
      pool
    );
    showToast(`Radio tanpa batas dimulai dari ${seedTrack.artist}`);
  }, [player, topTracks, allCatalog, showToast]);

  const handleSelectMood = useCallback(
    (moodLabel: string, moodQuery: string) => {
      setActiveMood(moodLabel);
      showToast(`Memuat playlist mood ${moodLabel}...`);
      void searchCatalog(moodQuery, { limit: 15 })
        .then((tracks) => {
          if (tracks.length > 0) {
            setSearchResults(tracks);
            void player.playTrack(tracks[0], tracks);
            showToast(`Memutar mood ${moodLabel} (${tracks.length} lagu)`);
          } else {
            showToast(`Belum ada lagu untuk mood ${moodLabel}`);
          }
        })
        .catch(() => {
          showToast('Tidak dapat memuat daftar lagu mood.');
        });
    },
    [player, showToast]
  );

  const handleCreatePlaylist = useCallback(() => {
    void librarySyncService
      .createPlaylist(`Playlist #${playlists.length + 1}`, null, null, false, playlists)
      .then((res) => {
        setPlaylists(res.playlists);
        handleNavigate({ kind: 'playlist', playlistId: res.playlist.id });
      });
  }, [playlists, handleNavigate]);

  const handleAddTrackToPlaylist = useCallback(
    (playlistId: string, track: Track) => {
      void librarySyncService
        .addTrackToPlaylist(playlistId, track, playlists)
        .then(setPlaylists);
    },
    [playlists]
  );

  const handleRemoveTrackFromPlaylist = useCallback(
    (playlistId: string, trackId: string) => {
      void librarySyncService
        .removeTrackFromPlaylist(playlistId, trackId, playlists)
        .then(setPlaylists);
    },
    [playlists]
  );

  const handleSyncPlaylistTracks = useCallback(
    (playlistId: string, sourcePlatform: 'spotify' | 'ytmusic'): string => {
      const target = playlists.find((p) => p.id === playlistId);
      if (!target) {
        return 'Playlist tidak ditemukan.';
      }
      const metadata: PlaylistMetadata = {
        id: target.id,
        name: target.name,
        sourcePlatform,
        keepSynced: true,
        tracks: target.tracks,
      };
      const incomingSample = allCatalog.slice(0, 8);
      const result = player.syncPlaylist(metadata, incomingSample, allCatalog);
      setPlaylists((prev) =>
        prev.map((pl) =>
          pl.id === playlistId ? { ...pl, tracks: result.playlist.tracks } : pl
        )
      );
      return `Sinkron (${sourcePlatform === 'spotify' ? 'Spotify' : 'YT Music'}): ${result.matchedCount} cocok, ${result.addedCount} ditambah, ${result.unmatchedCount} dilindungi.`;
    },
    [playlists, allCatalog, player]
  );

  const upcomingQueue = useMemo(() => {
    const activeList = player.isRadioMode ? player.radioQueue : player.queue;
    const current = player.activeTrack;
    if (!current || activeList.length === 0) {
      return activeList;
    }
    const idx = activeList.findIndex((t) => t.id === current.id);
    if (idx === -1) {
      return activeList;
    }
    return [...activeList.slice(idx + 1)];
  }, [player.isRadioMode, player.radioQueue, player.activeTrack, player.queue]);

  // Dynamic Auto-Queue: fetch 5-10 related tracks when queue is down to <= 1 upcoming song
  const appendToQueueRef = useRef(player.appendToQueue);
  appendToQueueRef.current = player.appendToQueue;
  useEffect(() => {
    const track = player.activeTrack;
    if (!track || player.snapshot.state !== 'PLAYING' || upcomingQueue.length > 1) {
      return;
    }
    if (autoQueueInFlightRef.current === track.id) {
      return;
    }
    autoQueueInFlightRef.current = track.id;

    void searchCatalog(`lagu mirip ${track.artist} ${track.genre?.trim() || 'pop indie Indonesia'}`, { limit: 10 })
      .then((related) => {
        const filtered = related.filter((t) => t.id !== track.id).slice(0, 8);
        if (filtered.length > 0) {
          appendToQueueRef.current(filtered);
        }
      })
      .catch(() => {
        // Ignore auto-queue network error silently
      })
      .finally(() => {
        if (autoQueueInFlightRef.current === track.id) {
          autoQueueInFlightRef.current = null;
        }
      });
  }, [player.activeTrack, player.snapshot.state, upcomingQueue.length]);

  const activeDurationSec =
    player.snapshot.durationSec > 0
      ? player.snapshot.durationSec
      : player.activeTrack?.durationSec ?? 30;

  return (
    <div
      data-compact-window={!isMaximized ? 'true' : 'false'}
      className={`relative w-screen h-screen overflow-hidden m-0 p-0 text-slate-900 dark:text-white select-none transition-colors duration-300 ${
        isMaximized
          ? 'bg-slate-200/95 dark:bg-[#050507]/95 border-0 rounded-none'
          : 'border-0 rounded-[28px] bg-transparent dark:bg-transparent'
      }`}
    >
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 z-0 overflow-hidden"
      >
        <div
          className="absolute -left-24 top-16 w-[520px] h-[520px] rounded-full blur-[120px] opacity-50"
          style={{
            background: `radial-gradient(circle, ${glassConfig.accentColor} 0%, transparent 68%)`,
          }}
        />
        <div
          className="absolute right-[12%] top-[18%] w-[460px] h-[460px] rounded-full blur-[120px] opacity-50"
          style={{
            background: `radial-gradient(circle, ${glassConfig.accentColor} 0%, transparent 70%)`,
          }}
        />
        <div
          className="absolute bottom-[-180px] left-[38%] w-[560px] h-[560px] rounded-full blur-[120px] opacity-50"
          style={{
            background: `radial-gradient(circle, ${glassConfig.accentColor} 0%, transparent 72%)`,
          }}
        />
      </div>

      {/* Custom Frameless Glass Titlebar (always on top z-[9999]) */}
      <Titlebar forceLightControls={isImmersionOpen} />

      {/* Top 3-Column Desktop Area (pt-9 clears custom Titlebar) */}
      <div className="relative z-10 w-full h-full pt-9 px-2 pb-2 flex gap-2 min-h-0">
        <Sidebar
          activeRoute={activeRoute}
          isSearchTyping={searchQuery.trim().length > 0}
          isCompactWindow={!isMaximized}
          likedCount={likedTracks.length}
          playlists={playlists}
          hasActiveTwinRoom={Boolean(roomSnapshot.room)}
          accountName={authState.profile?.display_name || 'Pendengar NOCTY'}
          onNavigate={handleNavigate}
          onCreatePlaylist={handleCreatePlaylist}
          onOpenAppearance={() => {
            setSearchQuery('');
            handleNavigate({ kind: 'settings' });
          }}
          onOpenSettings={() => {
            setSearchQuery('');
            handleNavigate({ kind: 'settings' });
          }}
          onOpenTwinRoom={() => setTwinModalTab('twin')}
          onOpenAccount={() => setTwinModalTab('account')}
        />

        <div className="relative flex-1 min-w-0 h-full flex">
          <MainView
            activeRoute={activeRoute}
            glassConfig={glassConfig}
            dynamicIslandConfig={dynamicIslandConfig}
            onGlassConfigChange={setGlassConfig}
            onDynamicIslandChange={setDynamicIslandConfig}
            accountName={authState.profile?.display_name || authState.profile?.username}
            accountMode={authState.mode}
            onOpenAccount={() => setTwinModalTab('account')}
            onOpenSync={() => setTwinModalTab('sync')}
            isCompactWindow={!isMaximized}
            canGoBack={historyIndex > 0 || searchQuery.trim().length > 0}
            canGoForward={historyIndex < history.length - 1}
            searchQuery={searchQuery}
            searchResults={searchResults}
            isSearching={isSearching}
            searchError={searchError}
            homeLoading={homeLoading}
            quickPicks={quickPicks}
            releases={releases}
            topTracks={topTracks}
            playlists={playlists}
            likedIds={likedIds}
            likedTracks={likedTracks}
            offlineTracks={player.offlineTracks}
            offlineIds={offlineIds}
            downloadProgressMap={player.downloadProgressMap}
            activeTrack={player.activeTrack}
            isPlaying={player.snapshot.state === 'PLAYING'}
            lyricLines={player.lyricLines}
            activeLyricIndex={player.activeLyricIndex}
            isLyricsLoading={isLyricsLoading}
            isLyricsSynced={isLyricsSynced}
            activeMood={activeMood}
            rightPanelOpen={rightPanelOpen}
            onGoBack={handleGoBack}
            onGoForward={handleGoForward}
            onSearchChange={setSearchQuery}
            onRetrySearch={() => setSearchTriggerCount((c) => c + 1)}
            onSelectMood={handleSelectMood}
            onNavigate={handleNavigate}
            onToggleRightPanel={() => setRightPanelOpen((o) => !o)}
            onPlayTrack={handlePlayTrack}
            onTogglePlay={() => void player.togglePlay()}
            onToggleLike={handleToggleLike}
            onToggleOffline={(t) => void handleToggleOffline(t)}
            onSeekToLyric={player.seekToLyricLine}
            onAddTrackToPlaylist={handleAddTrackToPlaylist}
            onRemoveTrackFromPlaylist={handleRemoveTrackFromPlaylist}
            onOpenPlaylistSync={() => setTwinModalTab('sync')}
          />

          {/* Floating Capsule Player strictly locked inside MainView column */}
          <div className="pointer-events-none absolute inset-x-0 bottom-3.5 z-30 flex justify-center px-3">
            <BottomPlayerBar
              activeTrack={player.activeTrack}
              playbackState={player.snapshot.state}
              currentTimeSec={player.snapshot.currentTimeSec}
              durationSec={activeDurationSec}
              volume={player.snapshot.volume}
              isMuted={player.snapshot.isMuted}
              shuffle={player.shuffle}
              repeatMode={player.repeatMode}
              isLiked={player.activeTrack ? likedIds.has(player.activeTrack.id) : false}
              isLyricsOpen={activeRoute.kind === 'lyrics' && searchQuery.trim().length === 0}
              isRightPanelOpen={rightPanelOpen}
              isMinimized={isPlayerMinimized}
              onToggleMinimize={() => setIsPlayerMinimized((m) => !m)}
              onOpenImmersion={() => setIsImmersionOpen(true)}
              onTogglePlay={() => void player.togglePlay()}
              onPrev={() => void player.prev()}
              onNext={() => void player.next()}
              onSeek={player.seek}
              onVolumeChange={(v) => {
                if (player.snapshot.isMuted && v > 0) {
                  player.setMuted(false);
                }
                player.setVolume(v);
              }}
              onToggleMute={() => player.setMuted(!player.snapshot.isMuted)}
              onToggleShuffle={() => player.setShuffle((s) => !s)}
              onCycleRepeat={player.cycleRepeat}
              onToggleLike={() => {
                if (player.activeTrack) {
                  handleToggleLike(player.activeTrack.id);
                }
              }}
              onToggleLyrics={() => {
                if (activeRoute.kind === 'lyrics') {
                  handleGoBack();
                } else {
                  setSearchQuery('');
                  handleNavigate({ kind: 'lyrics' });
                }
              }}
              onToggleQueuePanel={() => setRightPanelOpen((o) => !o)}
            />
          </div>
        </div>

        <AnimatePresence initial={false}>
          {rightPanelOpen && (
            <RightPanel
              activeTrack={player.activeTrack}
              isLiked={player.activeTrack ? likedIds.has(player.activeTrack.id) : false}
              isCompactWindow={!isMaximized}
              errorMessage={player.snapshot.errorMessage}
              lyricLines={player.lyricLines}
              activeLyricIndex={player.activeLyricIndex}
              isLyricsLoading={isLyricsLoading}
              isLyricsSynced={isLyricsSynced}
              upcomingQueue={upcomingQueue}
              isRadioMode={player.isRadioMode}
              onClose={() => setRightPanelOpen(false)}
              onToggleLike={handleToggleLike}
              onSeekToLyric={player.seekToLyricLine}
              onOpenFullLyrics={() => setIsImmersionOpen(true)}
              onPlayTrack={(track) => handlePlayTrack(track)}
              onRemoveFromQueue={player.removeFromQueue}
              onStartRadio={() => void handleStartRadioFromActive()}
            />
          )}
        </AnimatePresence>
      </div>

      {/* Desktop Immersion Stage Overlay */}
      <AnimatePresence>
        {isImmersionOpen && (
          <DesktopImmersionStage
            activeTrack={player.activeTrack}
            playbackState={player.snapshot.state}
            currentTimeSec={player.snapshot.currentTimeSec}
            durationSec={activeDurationSec}
            shuffle={player.shuffle}
            repeatMode={player.repeatMode}
            isLiked={player.activeTrack ? likedIds.has(player.activeTrack.id) : false}
            lyricLines={player.lyricLines}
            activeLyricIndex={player.activeLyricIndex}
            isLyricsLoading={isLyricsLoading}
            isLyricsSynced={isLyricsSynced}
            isRadioMode={player.isRadioMode}
            onClose={() => setIsImmersionOpen(false)}
            onTogglePlay={() => void player.togglePlay()}
            onPrev={() => void player.prev()}
            onNext={() => void player.next()}
            onSeek={player.seek}
            onToggleShuffle={() => player.setShuffle((s) => !s)}
            onCycleRepeat={player.cycleRepeat}
            onToggleLike={() => {
              if (player.activeTrack) {
                handleToggleLike(player.activeTrack.id);
              }
            }}
            onSeekToLyric={player.seekToLyricLine}
            onStartRadio={() => void handleStartRadioFromActive()}
          />
        )}
      </AnimatePresence>

      {/* Subtle Toast Notification */}
      <AnimatePresence>
        {toastMessage && (
          <div
            role="status"
            aria-live="polite"
            className="pointer-events-none fixed bottom-24 left-1/2 -translate-x-1/2 z-[80] px-4 py-2 rounded-full bg-black/80 text-white text-[12px] font-medium border border-white/15 backdrop-blur-xl shadow-xl max-w-[90vw] truncate"
          >
            {toastMessage}
          </div>
        )}
      </AnimatePresence>

      {/* Settings Modal (Dynamic Island & Appearance Glass Controls) */}
      <AnimatePresence>
        {settingsTab !== null && (
          <AppearanceSettingsModal
            initialTab={settingsTab}
            config={glassConfig}
            dynamicIslandConfig={dynamicIslandConfig}
            onChange={setGlassConfig}
            onDynamicIslandChange={setDynamicIslandConfig}
            onClose={() => setSettingsTab(null)}
            accountName={authState.profile?.display_name || authState.profile?.username}
            accountMode={authState.mode}
            onOpenAccount={() => setTwinModalTab('account')}
            onOpenSync={() => setTwinModalTab('sync')}
          />
        )}
      </AnimatePresence>

      {/* Account/Follow, Twin Room & Zero-Paste Playlist Sync Modal */}
      <AnimatePresence>
        {twinModalTab && (
          <TwinRoomAndSyncModal
            initialTab={twinModalTab}
            activeTrack={player.activeTrack}
            playlists={playlists}
            topTracks={topTracks}
            roomSnapshot={roomSnapshot}
            authState={authState}
            dmPeer={dmPeer}
            dmMessages={dmMessages}
            onLoginGoogle={(name) => authSyncService.loginWithGoogle(name)}
            onLoginEmail={(email, password) => authSyncService.loginWithEmail(email, password)}
            onRegisterEmail={(email, password, name) =>
              authSyncService.registerWithEmail(email, password, name)
            }
            onLogout={() => authSyncService.logout()}
            onCreateRoom={async (hostName, roomName) => {
              await twinRoomService.createRoom({
                hostId: authState.userId || 'local-user-windows',
                hostName,
                roomName,
                hostAvatarUrl: authState.profile?.avatar_url,
                initialTrack: player.activeTrack,
              });
            }}
            onJoinRoom={async (code, name) => {
              await twinRoomService.joinRoom(
                code,
                authState.userId || 'local-user-windows',
                name,
                authState.profile?.avatar_url
              );
            }}
            onLeaveRoom={() => {
              void twinRoomService.leaveRoom(authState.userId);
            }}
            onSyncRoomPlayback={async () => {
              await twinRoomService.syncPlayback({
                activeTrack: player.activeTrack,
                isPlaying: player.snapshot.state === 'PLAYING',
                positionSec: player.snapshot.currentTimeSec,
              });
            }}
            onSendRoomChat={async (senderName, body) => {
              await twinRoomService.sendRoomChat(
                authState.userId || 'local-user-windows',
                senderName,
                body
              );
            }}
            onSelectDmPeer={setDmPeer}
            onSendDm={async (recipientId, text) => {
              await directMessageService.sendMessage({
                senderId: authState.userId || 'local-user-windows',
                recipientId,
                senderName: authState.profile?.display_name || 'Pendengar NOCTY',
                text,
              });
            }}
            onSyncPlaylistTracks={handleSyncPlaylistTracks}
            onClose={() => setTwinModalTab(null)}
          />
        )}
      </AnimatePresence>
    </div>
  );
}
