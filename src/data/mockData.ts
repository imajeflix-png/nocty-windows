import type { TrackItem } from '../lib/playerLogic';

export type NavRoute =
  | { kind: 'home' }
  | { kind: 'explore' }
  | { kind: 'radio' }
  | { kind: 'twin-rooms' }
  | { kind: 'lyrics' }
  | { kind: 'library' }
  | { kind: 'liked' }
  | { kind: 'offline' }
  | { kind: 'playlist'; playlistId: string };

export interface PlaylistItem {
  id: string;
  name: string;
  description: string;
  coverUrl: string;
  accentHex: string;
  syncSource: 'spotify' | 'ytmusic' | 'local';
  lastSyncedLabel: string;
  trackIds: string[];
}

export interface RoomListener {
  id: string;
  name: string;
  initials: string;
  ringHex: string;
  isHost?: boolean;
}

export interface RoomMessage {
  id: string;
  sender: string;
  text: string;
  timestamp: string;
}

export interface TwinRoom {
  id: string;
  name: string;
  vibe: string;
  hostName: string;
  listenerCount: number;
  orbPrimaryHex: string;
  orbSecondaryHex: string;
  activeTrackId: string;
  listeners: RoomListener[];
  messages: RoomMessage[];
}

export const HERO_ARTIST = {
  id: 'artist-aruna',
  name: 'Aruna & Lantai Dua',
  headline: 'Ruang Tunggu Tengah Malam',
  subtitle:
    'Album studio keempat — rekaman pita analog Jakarta Selatan dengan aransemen synth lembut dan gitar bersih.',
  monthlyListeners: '418.200 pendengar bulanan',
  bannerUrl: '/src/assets/images/nocty_hero_artist_1797560011464.jpg',
  accentHex: '#6ee7b7',
  featuredTrackId: 'trk-malam-jakarta',
};

export const TRACKS: TrackItem[] = [
  {
    id: 'trk-malam-jakarta',
    title: 'Lampu Merah Sudirman',
    artist: 'Aruna & Lantai Dua',
    album: 'Ruang Tunggu Tengah Malam',
    durationSec: 234,
    coverUrl: '/src/assets/images/cover_malam_jakarta_1797560012378.jpg',
    accentHex: '#6ee7b7',
    genre: 'Indie Pop',
    releaseYear: 2025,
    bitrateLabel: 'FLAC 24-bit',
    offlineReady: true,
    syncSource: 'spotify',
    isRadioExplore: false,
    lyrics: [
      { timeSec: 0, text: 'Aspal basah memantul sisa lampu kota' },
      { timeSec: 8, text: 'Menunggu hijau di persimpangan yang lengang' },
      { timeSec: 16, text: 'Radio kecil memutar nada tahun sembilan delapan' },
      { timeSec: 24, text: 'Kita diam, tapi arah pulang tetap sama' },
      { timeSec: 34, text: 'Biar hujan turun pelan di kaca depan' },
      { timeSec: 44, text: 'Tak ada yang perlu dikejar malam ini' },
      { timeSec: 55, text: 'Di antara gedung tinggi dan bayang lampu hijau' },
      { timeSec: 66, text: 'Semua riuh siang luruh menjadi tenang' },
    ],
  },
  {
    id: 'trk-kopi-hujan',
    title: 'Kopi Saring & Kaca Berembun',
    artist: 'Nadia Pramesti',
    album: 'Catatan Meja Pojok',
    durationSec: 198,
    coverUrl: '/src/assets/images/cover_kopi_hujan_1797560010403.jpg',
    accentHex: '#fbbf24',
    genre: 'Akustik Folk',
    releaseYear: 2024,
    bitrateLabel: 'AAC 320',
    offlineReady: true,
    syncSource: 'ytmusic',
    isRadioExplore: false,
    lyrics: [
      { timeSec: 0, text: 'Uap hangat naik dari cangkir keramik tua' },
      { timeSec: 7, text: 'Di luar jendela, gerimis menulis garis tipis' },
      { timeSec: 15, text: 'Sepatu basah berjajar di dekat pintu kayu' },
      { timeSec: 24, text: 'Kau lipat surat yang belum sempat dikirim' },
      { timeSec: 33, text: 'Lagu akustik berputar dari sudut ruangan' },
      { timeSec: 42, text: 'Menjaga jarak antara kenangan dan esok hari' },
    ],
  },
  {
    id: 'trk-senja-pelabuhan',
    title: 'Kabut di Dermaga Lama',
    artist: 'Senja Selatan',
    album: 'Garis Air',
    durationSec: 256,
    coverUrl: '/src/assets/images/cover_senja_pelabuhan_1797560011703.jpg',
    accentHex: '#93c5fd',
    genre: 'Dream Pop',
    releaseYear: 2025,
    bitrateLabel: 'FLAC 16-bit',
    offlineReady: true,
    syncSource: 'spotify',
    isRadioExplore: false,
    lyrics: [
      { timeSec: 0, text: 'Perahu kecil tertambat jauh dari suara pasar' },
      { timeSec: 9, text: 'Langit abu-abu menyentuh permukaan air tenang' },
      { timeSec: 19, text: 'Angin laut membawa dingin yang akrab di bahu' },
      { timeSec: 28, text: 'Kita menghitung lampu mercusuar dari kejauhan' },
      { timeSec: 38, text: 'Tak satu pun janji diucap dengan tergesa' },
      { timeSec: 49, text: 'Hanya gema riak air memukul tiang dermaga' },
    ],
  },
  {
    id: 'trk-orbit-sunyi',
    title: 'Orbit Sunyi (2 AM Mix)',
    artist: 'Kala Elektronik',
    album: 'Fase Gerhana',
    durationSec: 278,
    coverUrl: '/src/assets/images/cover_orbit_sunyi_1797560014822.jpg',
    accentHex: '#7dd3fc',
    genre: 'Ambient Synth',
    releaseYear: 2026,
    bitrateLabel: 'FLAC 24-bit',
    offlineReady: false,
    syncSource: 'local',
    isRadioExplore: true,
    lyrics: [
      { timeSec: 0, text: 'Frekuensi rendah berdenyut pelan di ruang gelap' },
      { timeSec: 10, text: 'Cahaya perak melingkari bayang bulan mati' },
      { timeSec: 20, text: 'Tanpa kata, hanya gema sintesis analog' },
      { timeSec: 32, text: 'Melayang di antara jarum jam yang berhenti' },
      { timeSec: 45, text: 'Tenang hingga pagi mengetuk tirai kamar' },
    ],
  },
  {
    id: 'trk-kaset-pita',
    title: 'Kaset Pita Tahun 98',
    artist: 'Teras Belakang',
    album: 'Side B Memorabilia',
    durationSec: 212,
    coverUrl: '/src/assets/images/cover_kaset_pita_1797560011514.jpg',
    accentHex: '#fda4af',
    genre: 'Lo-Fi Indie',
    releaseYear: 2024,
    bitrateLabel: 'AAC 320',
    offlineReady: true,
    syncSource: 'ytmusic',
    isRadioExplore: false,
    lyrics: [
      { timeSec: 0, text: 'Suara klik pemutar tua sebelum pita berputar' },
      { timeSec: 8, text: 'Tulisan spidol pudar di sampul plastik bening' },
      { timeSec: 17, text: 'Rekaman siaran malam yang dulu kita simpan' },
      { timeSec: 26, text: 'Meski agak mendesis, hangatnya tak pernah hilang' },
      { timeSec: 36, text: 'Putar ulang sisi B sampai baterai habis' },
    ],
  },
  {
    id: 'trk-hujan-kemang',
    title: 'Jeda di Jalan Kemang',
    artist: 'Aruna & Lantai Dua',
    album: 'Ruang Tunggu Tengah Malam',
    durationSec: 221,
    coverUrl: '/src/assets/images/cover_malam_jakarta_1797560012378.jpg',
    accentHex: '#6ee7b7',
    genre: 'Indie Pop',
    releaseYear: 2025,
    bitrateLabel: 'FLAC 24-bit',
    offlineReady: true,
    syncSource: 'spotify',
    isRadioExplore: false,
    lyrics: [
      { timeSec: 0, text: 'Trotoar sepi selepas pukul sebelas malam' },
      { timeSec: 8, text: 'Papan nama toko mulai padam satu per satu' },
      { timeSec: 17, text: 'Langkah kita melambat mengikuti irama drum' },
      { timeSec: 27, text: 'Kota ini selalu punya sisi lembut saat tidur' },
    ],
  },
  {
    id: 'trk-stasiun-tugu',
    title: 'Kereta Terakhir Stasiun Tugu',
    artist: 'Raka & Pijar',
    album: 'Peron Empat',
    durationSec: 244,
    coverUrl: '/src/assets/images/cover_kopi_hujan_1797560010403.jpg',
    accentHex: '#fbbf24',
    genre: 'Pop Alternatif',
    releaseYear: 2025,
    bitrateLabel: 'AAC 320',
    offlineReady: false,
    syncSource: 'ytmusic',
    isRadioExplore: true,
    lyrics: [
      { timeSec: 0, text: 'Pengumuman peron menggema di atap besi tua' },
      { timeSec: 9, text: 'Teh hangat dalam gelas kertas hampir dingin' },
      { timeSec: 18, text: 'Lampu kereta menyapu bangku tunggu kosong' },
      { timeSec: 28, text: 'Perjalanan panjang dimulai saat semua terlelap' },
    ],
  },
  {
    id: 'trk-gelombang-utara',
    title: 'Gelombang Utara',
    artist: 'Sora Maritim',
    album: 'Frekuensi Pesisir',
    durationSec: 263,
    coverUrl: '/src/assets/images/cover_senja_pelabuhan_1797560011703.jpg',
    accentHex: '#c4b5fd',
    genre: 'Shoegaze',
    releaseYear: 2026,
    bitrateLabel: 'FLAC 16-bit',
    offlineReady: true,
    syncSource: 'local',
    isRadioExplore: true,
    lyrics: [
      { timeSec: 0, text: 'Dinding gitar bergaung di bawah langit mendung' },
      { timeSec: 10, text: 'Garis pantai menghilang ditelan kabut biru' },
      { timeSec: 21, text: 'Vokal berbisik di balik reverb yang dalam' },
      { timeSec: 32, text: 'Menghantar tidur paling nyenyak malam ini' },
    ],
  },
];

export const INITIAL_LIKED_IDS: string[] = [
  'trk-malam-jakarta',
  'trk-kopi-hujan',
  'trk-senja-pelabuhan',
  'trk-kaset-pita',
];

export const PLAYLISTS: PlaylistItem[] = [
  {
    id: 'pl-jakarta-midnight',
    name: 'Jakarta Tengah Malam',
    description: 'Pilihan indie & synth malam hari untuk fokus bekerja atau berkendara.',
    coverUrl: '/src/assets/images/cover_malam_jakarta_1797560012378.jpg',
    accentHex: '#6ee7b7',
    syncSource: 'spotify',
    lastSyncedLabel: 'Auto-Sync Spotify · 4 menit lalu',
    trackIds: ['trk-malam-jakarta', 'trk-hujan-kemang', 'trk-orbit-sunyi', 'trk-senja-pelabuhan'],
  },
  {
    id: 'pl-kopi-senja',
    name: 'Kopi & Gerimis Sore',
    description: 'Lagu akustik pelan dan lo-fi hangat untuk menemani ruang kerja.',
    coverUrl: '/src/assets/images/cover_kopi_hujan_1797560010403.jpg',
    accentHex: '#fbbf24',
    syncSource: 'ytmusic',
    lastSyncedLabel: 'Auto-Sync YT Music · 12 menit lalu',
    trackIds: ['trk-kopi-hujan', 'trk-kaset-pita', 'trk-stasiun-tugu'],
  },
  {
    id: 'pl-arsip-lossless',
    name: 'Arsip Pita & Shoegaze',
    description: 'Koleksi FLAC tersimpan lokal untuk pemutaran bebas jaringan.',
    coverUrl: '/src/assets/images/cover_kaset_pita_1797560011514.jpg',
    accentHex: '#c4b5fd',
    syncSource: 'local',
    lastSyncedLabel: 'Lokal Windows · Offline Ready',
    trackIds: ['trk-senja-pelabuhan', 'trk-gelombang-utara', 'trk-orbit-sunyi'],
  },
];

export const TWIN_ROOMS: TwinRoom[] = [
  {
    id: 'room-sudirman',
    name: 'Sesi Larut Sudirman',
    vibe: 'Indie Pop & Synth Malam · Diskusi santai tanpa suara mikrofon',
    hostName: 'Dimas R.',
    listenerCount: 28,
    orbPrimaryHex: '#6ee7b7',
    orbSecondaryHex: '#0f766e',
    activeTrackId: 'trk-malam-jakarta',
    listeners: [
      { id: 'l1', name: 'Dimas R.', initials: 'DR', ringHex: '#6ee7b7', isHost: true },
      { id: 'l2', name: 'Tari K.', initials: 'TK', ringHex: '#7dd3fc' },
      { id: 'l3', name: 'Bagas P.', initials: 'BP', ringHex: '#fbbf24' },
      { id: 'l4', name: 'Sinta W.', initials: 'SW', ringHex: '#fda4af' },
      { id: 'l5', name: 'Niko A.', initials: 'NA', ringHex: '#c4b5fd' },
      { id: 'l6', name: 'Rani L.', initials: 'RL', ringHex: '#6ee7b7' },
    ],
    messages: [
      {
        id: 'm1',
        sender: 'Dimas R.',
        text: 'Selamat datang di sesi malam, baru mulai putar album baru Aruna.',
        timestamp: '23:41',
      },
      {
        id: 'm2',
        sender: 'Tari K.',
        text: 'Mix synth di lagu ini bersih banget di headphone.',
        timestamp: '23:43',
      },
      {
        id: 'm3',
        sender: 'Bagas P.',
        text: 'Cocok buat lembur ngerjain desain sambil hujan.',
        timestamp: '23:45',
      },
    ],
  },
  {
    id: 'room-meja-pojok',
    name: 'Kafe Meja Pojok',
    vibe: 'Akustik & Lo-Fi Indonesia · Teman baca dan tulis malam',
    hostName: 'Nadia P.',
    listenerCount: 19,
    orbPrimaryHex: '#fbbf24',
    orbSecondaryHex: '#92400e',
    activeTrackId: 'trk-kopi-hujan',
    listeners: [
      { id: 'l7', name: 'Nadia P.', initials: 'NP', ringHex: '#fbbf24', isHost: true },
      { id: 'l8', name: 'Fajar M.', initials: 'FM', ringHex: '#6ee7b7' },
      { id: 'l9', name: 'Laras S.', initials: 'LS', ringHex: '#fda4af' },
      { id: 'l10', name: 'Kevin T.', initials: 'KT', ringHex: '#93c5fd' },
      { id: 'l11', name: 'Maya D.', initials: 'MD', ringHex: '#c4b5fd' },
    ],
    messages: [
      {
        id: 'm4',
        sender: 'Nadia P.',
        text: 'Habis ini antrean masuk ke Kaset Pita Tahun 98 ya.',
        timestamp: '23:30',
      },
      {
        id: 'm5',
        sender: 'Fajar M.',
        text: 'Pas banget, lagi butuh yang tenang tanpa drum keras.',
        timestamp: '23:34',
      },
    ],
  },
  {
    id: 'room-orbit',
    name: 'Observatorium 02:00',
    vibe: 'Ambient, Dream Pop & Shoegaze · Deep Focus',
    hostName: 'Kala E.',
    listenerCount: 41,
    orbPrimaryHex: '#7dd3fc',
    orbSecondaryHex: '#312e81',
    activeTrackId: 'trk-orbit-sunyi',
    listeners: [
      { id: 'l12', name: 'Kala E.', initials: 'KE', ringHex: '#7dd3fc', isHost: true },
      { id: 'l13', name: 'Rendi H.', initials: 'RH', ringHex: '#c4b5fd' },
      { id: 'l14', name: 'Aulia N.', initials: 'AN', ringHex: '#6ee7b7' },
      { id: 'l15', name: 'Yoga B.', initials: 'YB', ringHex: '#93c5fd' },
      { id: 'l16', name: 'Citra V.', initials: 'CV', ringHex: '#fda4af' },
      { id: 'l17', name: 'Hana Z.', initials: 'HZ', ringHex: '#fbbf24' },
    ],
    messages: [
      {
        id: 'm6',
        sender: 'Kala E.',
        text: 'Buffer FLAC aktif. Silakan nikmati sesi deep focus malam ini.',
        timestamp: '23:50',
      },
    ],
  },
];
