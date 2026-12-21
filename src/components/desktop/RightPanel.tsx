import { motion } from 'framer-motion';
import { Heart, Radio, X } from 'lucide-react';
import type { LyricLine, Track } from '../../types/music';
import { CoverArtwork } from '../common/CoverArtwork';

interface RightPanelProps {
  activeTrack: Track | null;
  isLiked: boolean;
  isCompactWindow?: boolean;
  errorMessage: string | null;
  lyricLines: LyricLine[];
  activeLyricIndex: number;
  isLyricsLoading?: boolean;
  isLyricsSynced?: boolean;
  upcomingQueue: Track[];
  isRadioMode: boolean;
  onClose: () => void;
  onToggleLike: (trackId: string) => void;
  onSeekToLyric: (line: LyricLine) => void;
  onOpenFullLyrics: () => void;
  onPlayTrack: (track: Track) => void;
  onRemoveFromQueue?: (trackId: string) => void;
  onStartRadio: () => void;
}

export function RightPanel({
  activeTrack,
  isLiked,
  isCompactWindow = false,
  errorMessage,
  lyricLines,
  activeLyricIndex,
  isLyricsLoading = false,
  isLyricsSynced = true,
  upcomingQueue,
  isRadioMode,
  onClose,
  onToggleLike,
  onSeekToLyric,
  onOpenFullLyrics,
  onPlayTrack,
  onRemoveFromQueue,
  onStartRadio,
}: RightPanelProps) {
  const snippetStart = Math.max(0, activeLyricIndex <= 0 ? 0 : activeLyricIndex - 1);
  const snippetLines = lyricLines.slice(snippetStart, snippetStart + 4);

  return (
    <motion.aside
      aria-label="Detail Lagu dan Antrean"
      initial={{ opacity: 0, x: 16 }}
      animate={{ opacity: 1, x: 0 }}
      exit={{ opacity: 0, x: 16 }}
      transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
      className={`${isCompactWindow ? 'border-0 bg-transparent rounded-[28px]' : 'nocty-glass-panel !bg-[#09090d]/45 rounded-[24px]'} w-[300px] shrink-0 flex flex-col overflow-hidden text-slate-900 dark:text-white`}
    >
      {/* Header */}
      <div className="h-14 px-4 flex items-center justify-between shrink-0">
        <div className="flex items-baseline gap-2 min-w-0">
          <span className="text-[13px] font-semibold opacity-90">Sedang Diputar</span>
          {activeTrack && errorMessage && (
            <span
              className={`text-[11px] truncate ${
                errorMessage === 'Perlu Desktop App'
                  ? 'text-slate-900/55 dark:text-white/55'
                  : 'text-rose-500 dark:text-rose-300/90'
              }`}
            >
              {errorMessage}
            </span>
          )}
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Tutup panel kanan"
          className="w-7 h-7 rounded-full bg-slate-900/6 dark:bg-white/[0.06] border border-slate-900/10 dark:border-white/[0.08] flex items-center justify-center text-slate-900/60 hover:text-slate-900 hover:bg-slate-900/12 dark:text-white/60 dark:hover:text-white dark:hover:bg-white/[0.12] transition-colors cursor-pointer"
        >
          <X className="w-3.5 h-3.5" aria-hidden="true" />
        </button>
      </div>

      {/* Scrollable Body */}
      <div className="flex-1 overflow-y-auto px-4 pb-8 space-y-5">
        {activeTrack ? (
          <>
            {/* Clean Large Cover with Subtle Ambient Color Glow */}
            <div className="relative">
              {activeTrack.coverUrl && (
                <img
                  src={activeTrack.coverUrl}
                  alt=""
                  aria-hidden="true"
                  referrerPolicy="no-referrer"
                  className="absolute inset-0 w-full h-full object-cover scale-95 blur-2xl opacity-30 pointer-events-none rounded-xl"
                />
              )}
              <div className="relative z-10 overflow-hidden rounded-xl">
                <CoverArtwork
                  src={activeTrack.coverUrl}
                  alt={activeTrack.title}
                  className="w-full aspect-square"
                  roundedClassName="rounded-xl"
                />
              </div>
            </div>

            {/* Title, Artist & Like */}
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <h2 className="text-[16px] font-semibold tracking-tight truncate">
                  {activeTrack.title}
                </h2>
                <p className="text-[13px] text-slate-900/55 dark:text-white/55 truncate mt-0.5">
                  {activeTrack.artist}
                  {activeTrack.album ? ` · ${activeTrack.album}` : ''}
                </p>
              </div>
              <button
                type="button"
                onClick={() => onToggleLike(activeTrack.id)}
                aria-label={isLiked ? 'Hapus dari Liked Songs' : 'Simpan ke Liked Songs'}
                aria-pressed={isLiked}
                className="w-8 h-8 rounded-full flex items-center justify-center text-slate-900/70 hover:text-slate-900 hover:bg-slate-900/8 dark:text-white/70 dark:hover:text-white dark:hover:bg-white/[0.1] transition-colors shrink-0 cursor-pointer"
              >
                <Heart
                  className={`w-4 h-4 ${
                    isLiked ? 'fill-slate-900 text-slate-900 dark:fill-white dark:text-white' : ''
                  }`}
                  aria-hidden="true"
                />
              </button>
            </div>

            {/* Radio Unlimited Trigger */}
            <button
              type="button"
              onClick={onStartRadio}
              className={`w-full h-9 px-3.5 rounded-2xl border text-[12px] font-medium flex items-center justify-center gap-2 transition-colors cursor-pointer ${
                isRadioMode
                  ? 'bg-slate-900 text-white border-slate-900 dark:bg-white dark:text-black dark:border-white'
                  : 'bg-slate-900/5 hover:bg-slate-900/10 border-slate-900/10 dark:bg-white/[0.05] dark:hover:bg-white/[0.1] dark:border-white/[0.08]'
              }`}
            >
              <Radio className="w-3.5 h-3.5" aria-hidden="true" />
              <span>{isRadioMode ? 'Radio Tanpa Batas Aktif' : 'Mulai Radio Tanpa Batas'}</span>
            </button>

            {/* Cuplikan Lirik Aktif */}
            <section
              aria-label="Cuplikan lirik aktif"
              className="rounded-2xl bg-slate-900/5 dark:bg-white/[0.05] border border-slate-900/8 dark:border-white/[0.06] p-3.5"
            >
              <div className="flex items-center justify-between mb-2.5">
                <span className="text-[12px] font-semibold text-slate-900/75 dark:text-white/75">
                  Cuplikan Lirik
                </span>
                <button
                  type="button"
                  onClick={onOpenFullLyrics}
                  className="text-[11px] font-medium text-slate-900/50 hover:text-slate-900 dark:text-white/50 dark:hover:text-white transition-colors cursor-pointer"
                >
                  Layar Penuh
                </button>
              </div>

              {isLyricsLoading ? (
                <p className="text-[12px] text-slate-900/45 dark:text-white/45">
                  Memuat lirik tersinkronisasi...
                </p>
              ) : snippetLines.length > 0 ? (
                <div className="space-y-1.5">
                  {snippetLines.map((line, i) => {
                    const globalIdx = snippetStart + i;
                    const isActive = isLyricsSynced && globalIdx === activeLyricIndex;
                    return (
                      <button
                        key={`${line.timeMs}-${i}`}
                        type="button"
                        onClick={() => (isLyricsSynced ? onSeekToLyric(line) : onOpenFullLyrics())}
                        className={`block w-full text-left text-[13px] leading-snug transition-colors cursor-pointer ${
                          isActive
                            ? 'text-slate-900 dark:text-white font-semibold'
                            : 'text-slate-900/45 hover:text-slate-900/80 dark:text-white/45 dark:hover:text-white/80'
                        }`}
                      >
                        {line.text}
                      </button>
                    );
                  })}
                </div>
              ) : (
                <p className="text-[12px] text-slate-900/40 dark:text-white/40">
                  Lirik belum tersedia untuk lagu ini.
                </p>
              )}
            </section>

            {/* Next in Queue */}
            <section aria-label="Berikutnya di Antrean" className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-[12px] font-semibold text-slate-900/75 dark:text-white/75">
                  Next in Queue
                </span>
                <span className="text-[11px] text-slate-900/40 dark:text-white/40 tabular-nums">
                  {upcomingQueue.length}
                </span>
              </div>

              {upcomingQueue.length > 0 ? (
                <div className="space-y-1">
                  {upcomingQueue.slice(0, 10).map((track, index) => (
                    <div
                      key={`${track.id}-${index}`}
                      onClick={() => onPlayTrack(track)}
                      role="button"
                      tabIndex={0}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          onPlayTrack(track);
                        }
                      }}
                      className="group w-full p-1.5 rounded-xl flex items-center gap-2.5 text-left hover:bg-slate-900/6 dark:hover:bg-white/[0.08] transition-colors cursor-pointer"
                    >
                      <CoverArtwork
                        src={track.coverUrl}
                        alt={track.title}
                        className="w-9 h-9"
                        roundedClassName="rounded-lg"
                      />
                      <div className="min-w-0 flex-1">
                        <div className="text-[13px] font-medium truncate">{track.title}</div>
                        <div className="text-[11px] text-slate-900/50 dark:text-white/50 truncate">
                          {track.artist}
                        </div>
                      </div>
                      {onRemoveFromQueue && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onRemoveFromQueue(track.id);
                          }}
                          aria-label={`Hapus ${track.title} dari antrean`}
                          title="Hapus dari antrean"
                          className="w-6 h-6 rounded-full flex items-center justify-center opacity-0 group-hover:opacity-100 text-slate-900/45 hover:text-slate-900 hover:bg-slate-900/10 dark:text-white/45 dark:hover:text-white dark:hover:bg-white/[0.12] transition-opacity shrink-0 cursor-pointer"
                        >
                          <X className="w-3 h-3" aria-hidden="true" />
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              ) : (
                <p className="text-[12px] text-slate-900/40 dark:text-white/40">
                  Antrean berikutnya kosong.
                </p>
              )}
            </section>
          </>
        ) : (
          <div className="pt-12 text-center text-[13px] text-slate-900/45 dark:text-white/45">
            Pilih lagu untuk melihat detail dan antrean.
          </div>
        )}
      </div>
    </motion.aside>
  );
}
