import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence } from 'framer-motion';
import { BottomPlayerBar } from './components/desktop/BottomPlayerBar';
import { DesktopImmersionStage } from './components/desktop/DesktopImmersionStage';
import { MainView } from './components/desktop/MainView';
import { RightPanel } from './components/desktop/RightPanel';
import { Sidebar } from './components/layout/Sidebar';
import { AppearanceSettingsModal } from './components/modals/AppearanceSettingsModal';
import { TwinRoomAndSyncModal } from './components/modals/TwinRoomAndSyncModal';
import { useMusicPlayer } from './hooks/useMusicPlayer';
import { extractCoverAccentColor } from './lib/accentColor';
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
import {
  buildPreviewLyricsForTrack,
  type AlbumRelease,
} from './services/itunesSearch';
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

  // Overlay & Shell UI states
  const [isPlayerMinimized, setIsPlayerMinimized] = useState(false);
  const [isImmersionOpen, setIsImmersionOpen] = useState(false);
  const [isAppearanceOpen, setIsAppearanceOpen] = useState(false);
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

  // Collapsible Right Panel
  const [rightPanelOpen, setRightPanelOpen] = useState(true);

  const likedIds = useMemo(() => new Set(likedTracks.map((t) => t.id)), [likedTracks]);

  const allCatalog = useMemo(() => {
    const map = new Map<string, Track>();
    for (const t of [...topTracks, ...searchResults, ...likedTracks]) {
      map.set(t.id, t);
    }
    return Array.from(map.values());
  }, [topTracks, searchResults, likedTracks]);

  const player = useMusicPlayer({
    initialQueue: topTracks,
    initialTrack,
    catalog: allCatalog,
  });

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

    const timerId = window.setTimeout(() => {
      void searchCatalog(clean, {
        limit: 20,
        signal: controller.signal,
      })
        .then((tracks) => {
          if (!controller.signal.aborted) {
            setSearchResults(tracks);
            setIsSearching(false);
          }
        })
        .catch((err) => {
          if (controller.signal.aborted) return;
          if (err instanceof DOMException && err.name === 'AbortError') return;
          setSearchError('Tidak dapat memuat hasil pencarian. Periksa koneksi internet.');
          setIsSearching(false);
        });
    }, 260);

    return () => {
      window.clearTimeout(timerId);
      controller.abort();
    };
  }, [searchQuery, searchTriggerCount]);

  // Sync active lyrics whenever activeTrack changes
  const setLyricsRef = useRef(player.setLyrics);
  setLyricsRef.current = player.setLyrics;
  useEffect(() => {
    setLyricsRef.current(buildPreviewLyricsForTrack(player.activeTrack));
  }, [player.activeTrack]);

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

  const handleStartRadioFromActive = useCallback(() => {
    const seedTrack = player.activeTrack ?? topTracks[0];
    if (!seedTrack) return;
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
      allCatalog
    );
  }, [player, topTracks, allCatalog]);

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
    return [...activeList.slice(idx + 1), ...activeList.slice(0, idx)];
  }, [player.isRadioMode, player.radioQueue, player.activeTrack, player.queue]);

  const activeDurationSec =
    player.snapshot.durationSec > 0
      ? player.snapshot.durationSec
      : player.activeTrack?.durationSec ?? 30;

  return (
    <div className="relative w-screen h-screen overflow-hidden bg-slate-200 dark:bg-black p-2.5 text-slate-900 dark:text-white select-none transition-colors duration-300">
      {/* Top 3-Column Desktop Area */}
      <div className="w-full h-full flex gap-2.5 min-h-0">
        <Sidebar
          activeRoute={activeRoute}
          isSearchTyping={searchQuery.trim().length > 0}
          likedCount={likedTracks.length}
          playlists={playlists}
          hasActiveTwinRoom={Boolean(roomSnapshot.room)}
          accountName={authState.profile?.display_name || 'Pendengar NOCTY'}
          onNavigate={handleNavigate}
          onCreatePlaylist={handleCreatePlaylist}
          onOpenAppearance={() => setIsAppearanceOpen(true)}
          onOpenTwinRoom={() => setTwinModalTab('twin')}
          onOpenAccount={() => setTwinModalTab('account')}
        />

        <div className="relative flex-1 min-w-0 h-full flex">
          <MainView
            activeRoute={activeRoute}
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
            rightPanelOpen={rightPanelOpen}
            onGoBack={handleGoBack}
            onGoForward={handleGoForward}
            onSearchChange={setSearchQuery}
            onRetrySearch={() => setSearchTriggerCount((c) => c + 1)}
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

          {/* 3-Layer Progressive Bottom-to-Top Blur behind Floating Player Pill */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute bottom-0 left-0 right-0 h-[180px] z-20 rounded-b-[24px] overflow-hidden"
          >
            <div className="bottom-blur-1 absolute bottom-0 left-0 right-0" />
            <div className="bottom-blur-2 absolute bottom-0 left-0 right-0" />
            <div className="bottom-blur-3 absolute bottom-0 left-0 right-0" />
          </div>

          {/* Floating Capsule Player strictly locked inside MainView column */}
          <div className="pointer-events-none absolute inset-x-0 bottom-3.5 z-30 flex justify-center px-3 overflow-hidden">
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
              errorMessage={player.snapshot.errorMessage}
              lyricLines={player.lyricLines}
              activeLyricIndex={player.activeLyricIndex}
              upcomingQueue={upcomingQueue}
              isRadioMode={player.isRadioMode}
              onClose={() => setRightPanelOpen(false)}
              onToggleLike={handleToggleLike}
              onSeekToLyric={player.seekToLyricLine}
              onOpenFullLyrics={() => setIsImmersionOpen(true)}
              onPlayTrack={(track) => handlePlayTrack(track, player.queue)}
              onStartRadio={handleStartRadioFromActive}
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
            onStartRadio={handleStartRadioFromActive}
          />
        )}
      </AnimatePresence>

      {/* Appearance Settings Modal (Dark/Light, Kaca/Liquid, Sliders) */}
      <AnimatePresence>
        {isAppearanceOpen && (
          <AppearanceSettingsModal
            config={glassConfig}
            onChange={setGlassConfig}
            onClose={() => setIsAppearanceOpen(false)}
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
