use std::{
    collections::{HashSet, VecDeque},
    future::Future,
    path::{Path, PathBuf},
    pin::Pin,
    time::Duration,
};

use regex::Regex;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use tauri::{AppHandle, Manager, State};
use tokio::{task::JoinSet, time::timeout};

use crate::stream_proxy::StreamProxyState;

const CHROME_WINDOWS_UA: &str =
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36";
const MOBILE_CHROME_128_UA: &str =
    "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.6613.88 Mobile Safari/537.36";
const PIPED_UA: &str = "NOCTY-Desktop/1.5";
const WEB_REMIX_VERSION: &str = "1.20260707.12.00";
const MIN_OFFLINE_FILE_BYTES: u64 = 24 * 1024; // 24 KB

const PIPED_MIRRORS: &[&str] = &[
    "https://pipedapi.kavin.rocks",
    "https://pipedapi.adminforge.de",
    "https://api.piped.private.coffee",
];

const INVIDIOUS_MIRRORS: &[&str] = &[
    "https://inv.nadeko.net",
    "https://invidious.nerdvpn.de",
    "https://yewtu.be",
];

const UNOFFICIAL_VERSION_KEYWORDS: &[&str] = &[
    "karaoke",
    "cover",
    "sped up",
    "speed up",
    "slowed",
    "reverb",
    "remix",
    "koplo",
    "8d audio",
    "nightcore",
    "minus one",
    "instrumental",
    "reaction",
    "tutorial",
    "unboxing",
    "podcast",
    "audiobook",
];

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CatalogTrack {
    pub id: String,
    pub title: String,
    pub artist: String,
    pub album: Option<String>,
    pub duration_sec: u64,
    pub cover_url: String,
    pub video_id: Option<String>,
    pub release_year: Option<u32>,
    pub genre: Option<String>,
    pub region: Option<String>,
    pub source_platform: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ResolvedStreamCandidate {
    pub proxy_url: String,
    pub source_profile: String,
    pub mime_type: String,
    pub duration_sec: Option<u64>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ResolvedStreamResponse {
    pub proxy_url: String,
    pub candidates: Vec<ResolvedStreamCandidate>,
    pub is_offline_file: bool,
    pub source_profile: String,
    pub mime_type: String,
    pub duration_sec: Option<u64>,
}

#[derive(Debug, Clone)]
pub struct DirectStreamCandidate {
    pub url: String,
    pub user_agent: String,
    pub use_browser_referer: bool,
    pub mime_type: String,
    pub content_length: Option<u64>,
    pub bitrate: u64,
    pub codec_score: u8,
    pub source_profile: String,
    pub duration_sec: Option<u64>,
    pub profile_priority: u8,
}

/// Extensible interface for future optional sidecar resolvers (disabled by default in NOCTY).
pub trait ExternalSidecarResolver: Send + Sync {
    fn resolve<'a>(
        &'a self,
        _video_id: &'a str,
        _title: &'a str,
        _artist: &'a str,
    ) -> Pin<Box<dyn Future<Output = Option<DirectStreamCandidate>> + Send + 'a>>;
}

pub struct NoopSidecarResolver;

impl ExternalSidecarResolver for NoopSidecarResolver {
    fn resolve<'a>(
        &'a self,
        _video_id: &'a str,
        _title: &'a str,
        _artist: &'a str,
    ) -> Pin<Box<dyn Future<Output = Option<DirectStreamCandidate>> + Send + 'a>> {
        Box::pin(async { None })
    }
}

#[derive(Clone)]
pub struct AudioResolverState {
    pub client: reqwest::Client,
}

impl AudioResolverState {
    pub fn new() -> Result<Self, String> {
        let client = reqwest::Client::builder()
            .connect_timeout(Duration::from_secs(4))
            .timeout(Duration::from_secs(8))
            .redirect(reqwest::redirect::Policy::limited(4))
            .build()
            .map_err(|e| format!("Failed to initialize audio resolver client: {e}"))?;
        Ok(Self { client })
    }
}

#[derive(Debug, Clone, Copy)]
struct InnerTubeProfile {
    name: &'static str,
    client_name: &'static str,
    client_id: &'static str,
    client_version: &'static str,
    user_agent: &'static str,
    endpoint: &'static str,
    use_browser_referer: bool,
    is_embed: bool,
    priority: u8,
}

const WAVE_1_PROFILES: &[InnerTubeProfile] = &[
    InnerTubeProfile {
        name: "ANDROID_MUSIC",
        client_name: "ANDROID_MUSIC",
        client_id: "21",
        client_version: "7.29.52",
        user_agent: "com.google.android.apps.youtube.music/7.29.52 (Linux; U; Android 14) gzip",
        endpoint: "https://music.youtube.com/youtubei/v1/player?prettyPrint=false",
        use_browser_referer: false,
        is_embed: false,
        priority: 100,
    },
    InnerTubeProfile {
        name: "IOS_MUSIC",
        client_name: "IOS_MUSIC",
        client_id: "26",
        client_version: "7.29.51",
        user_agent: "com.google.ios.youtubemusic/7.29.51 (iPhone16,2; U; CPU iOS 17_5 like Mac OS X)",
        endpoint: "https://music.youtube.com/youtubei/v1/player?prettyPrint=false",
        use_browser_referer: false,
        is_embed: false,
        priority: 95,
    },
    InnerTubeProfile {
        name: "ANDROID_VR",
        client_name: "ANDROID_VR",
        client_id: "28",
        client_version: "1.60.19",
        user_agent: "com.google.android.apps.youtube.vr.oculus/1.60.19 (Linux; U; Android 12L; Quest 3 Build/SQ3A.220605.009.A1) gzip",
        endpoint: "https://www.youtube.com/youtubei/v1/player?prettyPrint=false",
        use_browser_referer: false,
        is_embed: false,
        priority: 90,
    },
];

const WAVE_2_PROFILES: &[InnerTubeProfile] = &[
    InnerTubeProfile {
        name: "IOS_PRODUCER",
        client_name: "IOS_PRODUCER",
        client_id: "92",
        client_version: "0.147.945",
        user_agent: "com.google.ios.youtube.producer/0.147.945 (iPhone15,3; U; CPU iOS 17_4 like Mac OS X)",
        endpoint: "https://www.youtube.com/youtubei/v1/player?prettyPrint=false",
        use_browser_referer: false,
        is_embed: false,
        priority: 82,
    },
    InnerTubeProfile {
        name: "ANDROID_TESTSUITE",
        client_name: "ANDROID_TESTSUITE",
        client_id: "30",
        client_version: "1.9",
        user_agent: "com.google.android.youtube/1.9 (Linux; U; Android 13) gzip",
        endpoint: "https://www.youtube.com/youtubei/v1/player?prettyPrint=false",
        use_browser_referer: false,
        is_embed: false,
        priority: 78,
    },
    InnerTubeProfile {
        name: "VISIONOS",
        client_name: "VISIONOS",
        client_id: "101",
        client_version: "1.02",
        user_agent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Safari/605.1.15",
        endpoint: "https://www.youtube.com/youtubei/v1/player?prettyPrint=false",
        use_browser_referer: true,
        is_embed: false,
        priority: 74,
    },
    InnerTubeProfile {
        name: "TVHTML5_SIMPLY_EMBEDDED_PLAYER",
        client_name: "TVHTML5_SIMPLY_EMBEDDED_PLAYER",
        client_id: "85",
        client_version: "2.0",
        user_agent: "Mozilla/5.0 (SMART-TV; LINUX; Tizen 7.0) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/108.0.5359.125 TV Safari/537.36",
        endpoint: "https://www.youtube.com/youtubei/v1/player?prettyPrint=false",
        use_browser_referer: true,
        is_embed: true,
        priority: 70,
    },
];

fn normalize_text(input: &str) -> String {
    input
        .to_lowercase()
        .chars()
        .map(|c| if c.is_alphanumeric() || c.is_whitespace() { c } else { ' ' })
        .collect::<String>()
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ")
}

fn is_valid_video_id(id: &str) -> bool {
    id.len() == 11
        && id
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_')
}

fn parse_duration_text(text: &str) -> Option<u64> {
    let trimmed = text.trim();
    if !trimmed.contains(':') {
        return None;
    }
    let parts: Vec<&str> = trimmed.split(':').collect();
    if parts.len() == 2 {
        let m = parts[0].trim().parse::<u64>().ok()?;
        let s = parts[1].trim().parse::<u64>().ok()?;
        if s < 60 {
            return Some(m * 60 + s);
        }
    } else if parts.len() == 3 {
        let h = parts[0].trim().parse::<u64>().ok()?;
        let m = parts[1].trim().parse::<u64>().ok()?;
        let s = parts[2].trim().parse::<u64>().ok()?;
        if m < 60 && s < 60 {
            return Some(h * 3600 + m * 60 + s);
        }
    }
    None
}

fn is_valid_music_candidate(title: &str, artist: &str, duration_sec: u64, user_query: &str) -> bool {
    let clean_title = title.trim();
    if clean_title.is_empty() || artist.trim().is_empty() {
        return false;
    }

    // Reject 1..=60s (1..=60_000 ms) or > 900s (> 900_000 ms)
    let duration_ms = duration_sec.saturating_mul(1000);
    if (1..=60_000).contains(&duration_ms) || duration_ms > 900_000 {
        return false;
    }

    let query_lower = user_query.to_lowercase();
    let title_lower = clean_title.to_lowercase();

    for kw in UNOFFICIAL_VERSION_KEYWORDS {
        if title_lower.contains(kw) && !query_lower.contains(kw) {
            return false;
        }
    }

    true
}

fn upgrade_yt_thumbnail(url: &str) -> String {
    let trimmed = url.trim();
    if trimmed.is_empty() {
        return String::new();
    }
    if let Ok(re) = Regex::new(r"=w\d+-h\d+[^&\s]*") {
        if re.is_match(trimmed) {
            return re.replace(trimmed, "=w544-h544-l90-rj").into_owned();
        }
    }
    if let Ok(re_s) = Regex::new(r"=s\d+[^&\s]*") {
        if re_s.is_match(trimmed) {
            return re_s.replace(trimmed, "=w544-h544-l90-rj").into_owned();
        }
    }
    trimmed.to_string()
}

fn upgrade_itunes_artwork(url: &str) -> String {
    let trimmed = url.trim();
    if trimmed.is_empty() {
        return String::new();
    }
    trimmed
        .replace("100x100bb", "1000x1000bb")
        .replace("60x60bb", "1000x1000bb")
        .replace("30x30bb", "1000x1000bb")
}

fn extract_runs_text(val: &Value) -> Vec<String> {
    let mut out = Vec::new();
    if let Some(runs) = val.get("runs").and_then(|v| v.as_array()) {
        for run in runs {
            if let Some(t) = run.get("text").and_then(|v| v.as_str()) {
                let s = t.trim();
                if !s.is_empty() {
                    out.push(s.to_string());
                }
            }
        }
    } else if let Some(simple) = val.get("simpleText").and_then(|v| v.as_str()) {
        let s = simple.trim();
        if !s.is_empty() {
            out.push(s.to_string());
        }
    }
    out
}

fn find_video_id_in_value(val: &Value) -> Option<String> {
    if let Some(vid) = val
        .pointer("/playlistItemData/videoId")
        .and_then(|v| v.as_str())
    {
        if is_valid_video_id(vid) {
            return Some(vid.to_string());
        }
    }
    if let Some(vid) = val
        .pointer("/overlay/musicItemThumbnailOverlayRenderer/content/musicPlayButtonRenderer/playNavigationEndpoint/watchEndpoint/videoId")
        .and_then(|v| v.as_str())
    {
        if is_valid_video_id(vid) {
            return Some(vid.to_string());
        }
    }
    if let Some(vid) = val
        .pointer("/navigationEndpoint/watchEndpoint/videoId")
        .and_then(|v| v.as_str())
    {
        if is_valid_video_id(vid) {
            return Some(vid.to_string());
        }
    }
    if let Some(vid) = val
        .pointer("/onTap/watchEndpoint/videoId")
        .and_then(|v| v.as_str())
    {
        if is_valid_video_id(vid) {
            return Some(vid.to_string());
        }
    }
    None
}

fn extract_best_thumbnail(val: &Value) -> String {
    let thumbs = val
        .pointer("/thumbnail/musicThumbnailRenderer/thumbnail/thumbnails")
        .or_else(|| val.pointer("/thumbnail/thumbnails"))
        .and_then(|v| v.as_array());

    if let Some(arr) = thumbs {
        if let Some(last_url) = arr
            .iter()
            .filter_map(|t| t.get("url").and_then(|u| u.as_str()))
            .last()
        {
            return upgrade_yt_thumbnail(last_url);
        }
    }
    String::new()
}

fn parse_music_responsive_item(item: &Value, user_query: &str) -> Option<CatalogTrack> {
    let video_id = find_video_id_in_value(item)?;
    let flex_columns = item.get("flexColumns").and_then(|v| v.as_array())?;
    if flex_columns.is_empty() {
        return None;
    }

    let col0_text = flex_columns
        .first()
        .and_then(|c| c.pointer("/musicResponsiveListItemFlexColumnRenderer/text"))
        .map(extract_runs_text)
        .unwrap_or_default();

    let title = col0_text.join(" ").trim().to_string();
    if title.is_empty() {
        return None;
    }

    let mut artist = String::new();
    let mut album: Option<String> = None;
    let mut duration_sec: u64 = 0;

    for col in flex_columns.iter().skip(1) {
        if let Some(text_val) = col.pointer("/musicResponsiveListItemFlexColumnRenderer/text") {
            let runs = text_val.get("runs").and_then(|v| v.as_array());
            if let Some(runs_arr) = runs {
                for run in runs_arr {
                    let raw = run.get("text").and_then(|v| v.as_str()).unwrap_or("").trim();
                    if raw.is_empty() || raw == "•" || raw == "·" || raw == "&" || raw == "," {
                        continue;
                    }
                    let lower = raw.to_lowercase();
                    if lower == "song" || lower == "lagu" || lower == "video" {
                        continue;
                    }
                    if lower == "episode" || lower == "podcast" || lower == "audiobook" || lower == "playlist" {
                        return None;
                    }
                    if let Some(dur) = parse_duration_text(raw) {
                        duration_sec = dur;
                        continue;
                    }
                    let page_type = run
                        .pointer("/navigationEndpoint/browseEndpoint/browseEndpointContextSupportedConfigs/browseEndpointContextMusicConfig/pageType")
                        .and_then(|v| v.as_str())
                        .unwrap_or("");
                    if page_type == "MUSIC_PAGE_TYPE_ALBUM" {
                        if album.is_none() {
                            album = Some(raw.to_string());
                        }
                        continue;
                    }
                    if page_type == "MUSIC_PAGE_TYPE_ARTIST" {
                        if artist.is_empty() {
                            artist = raw.to_string();
                        }
                        continue;
                    }
                    if artist.is_empty() {
                        artist = raw.to_string();
                    } else if album.is_none() && !raw.contains("views") && !raw.contains("plays") {
                        album = Some(raw.to_string());
                    }
                }
            }
        }
    }

    if artist.is_empty() {
        artist = "Artis".to_string();
    }

    if !is_valid_music_candidate(&title, &artist, duration_sec, user_query) {
        return None;
    }

    let cover_url = extract_best_thumbnail(item);

    Some(CatalogTrack {
        id: format!("ytm-{video_id}"),
        title,
        artist,
        album,
        duration_sec,
        cover_url,
        video_id: Some(video_id),
        release_year: None,
        genre: Some("Musik".to_string()),
        region: Some("id".to_string()),
        source_platform: "ytmusic".to_string(),
    })
}

fn parse_music_card_shelf(card: &Value, user_query: &str) -> Option<CatalogTrack> {
    let video_id = find_video_id_in_value(card)
        .or_else(|| {
            card.pointer("/buttons/0/buttonRenderer/navigationEndpoint/watchEndpoint/videoId")
                .and_then(|v| v.as_str())
                .filter(|s| is_valid_video_id(s))
                .map(|s| s.to_string())
        })?;

    let title = card
        .get("title")
        .map(extract_runs_text)
        .unwrap_or_default()
        .join(" ");
    let subtitle_parts = card
        .get("subtitle")
        .map(extract_runs_text)
        .unwrap_or_default();

    let mut artist = String::new();
    let mut duration_sec = 0u64;
    for part in subtitle_parts {
        let lower = part.to_lowercase();
        if part == "•" || part == "·" || lower == "song" || lower == "lagu" {
            continue;
        }
        if lower == "podcast" || lower == "episode" || lower == "audiobook" {
            return None;
        }
        if let Some(d) = parse_duration_text(&part) {
            duration_sec = d;
            continue;
        }
        if artist.is_empty() {
            artist = part;
        }
    }

    if artist.is_empty() {
        artist = "Artis".to_string();
    }

    if !is_valid_music_candidate(&title, &artist, duration_sec, user_query) {
        return None;
    }

    let cover_url = extract_best_thumbnail(card);

    Some(CatalogTrack {
        id: format!("ytm-{video_id}"),
        title,
        artist,
        album: None,
        duration_sec,
        cover_url,
        video_id: Some(video_id),
        release_year: None,
        genre: Some("Musik".to_string()),
        region: Some("id".to_string()),
        source_platform: "ytmusic".to_string(),
    })
}

fn collect_web_remix_tracks(root: &Value, user_query: &str) -> Vec<CatalogTrack> {
    let mut results = Vec::new();
    let mut seen_video_ids = HashSet::new();
    let mut queue = VecDeque::new();
    queue.push_back(root);

    while let Some(node) = queue.pop_front() {
        match node {
            Value::Object(map) => {
                if let Some(item) = map.get("musicResponsiveListItemRenderer") {
                    if let Some(track) = parse_music_responsive_item(item, user_query) {
                        if let Some(vid) = &track.video_id {
                            if seen_video_ids.insert(vid.clone()) {
                                results.push(track);
                            }
                        }
                    }
                }
                if let Some(card) = map.get("musicCardShelfRenderer") {
                    if let Some(track) = parse_music_card_shelf(card, user_query) {
                        if let Some(vid) = &track.video_id {
                            if seen_video_ids.insert(vid.clone()) {
                                results.push(track);
                            }
                        }
                    }
                }
                for val in map.values() {
                    if val.is_object() || val.is_array() {
                        queue.push_back(val);
                    }
                }
            }
            Value::Array(arr) => {
                for val in arr {
                    if val.is_object() || val.is_array() {
                        queue.push_back(val);
                    }
                }
            }
            _ => {}
        }
    }

    results
}

async fn fetch_web_remix_visitor_data(client: &reqwest::Client) -> Option<String> {
    let body = json!({
        "context": {
            "client": {
                "clientName": "WEB_REMIX",
                "clientVersion": WEB_REMIX_VERSION,
                "hl": "id",
                "gl": "ID"
            }
        }
    });

    let fut = client
        .post("https://music.youtube.com/youtubei/v1/visitor_id?prettyPrint=false")
        .header("User-Agent", CHROME_WINDOWS_UA)
        .header("Origin", "https://music.youtube.com")
        .header("Referer", "https://music.youtube.com/")
        .header("X-YouTube-Client-Name", "67")
        .header("X-YouTube-Client-Version", WEB_REMIX_VERSION)
        .json(&body)
        .send();

    let resp = timeout(Duration::from_millis(1500), fut).await.ok()?.ok()?;
    if !resp.status().is_success() {
        return None;
    }
    let val: Value = resp.json().await.ok()?;
    val.pointer("/responseContext/visitorData")
        .and_then(|v| v.as_str())
        .map(|s| s.to_string())
}

async fn search_web_remix(
    client: &reqwest::Client,
    query: &str,
    visitor_data: Option<&str>,
    with_songs_params: bool,
) -> Vec<CatalogTrack> {
    let mut client_obj = json!({
        "clientName": "WEB_REMIX",
        "clientVersion": WEB_REMIX_VERSION,
        "gl": "ID",
        "hl": "id"
    });
    if let Some(vd) = visitor_data {
        if let Some(obj) = client_obj.as_object_mut() {
            obj.insert("visitorData".to_string(), Value::String(vd.to_string()));
        }
    }

    let mut body = json!({
        "context": {
            "client": client_obj
        },
        "query": query
    });
    if with_songs_params {
        if let Some(obj) = body.as_object_mut() {
            obj.insert(
                "params".to_string(),
                Value::String("EgWKAQIIAWoKEAMQBBAJEAoQBQ%3D%3D".to_string()),
            );
        }
    }

    let mut req = client
        .post("https://music.youtube.com/youtubei/v1/search?prettyPrint=false")
        .header("User-Agent", CHROME_WINDOWS_UA)
        .header("Origin", "https://music.youtube.com")
        .header("Referer", "https://music.youtube.com/")
        .header("X-YouTube-Client-Name", "67")
        .header("X-YouTube-Client-Version", WEB_REMIX_VERSION);

    if let Some(vd) = visitor_data {
        req = req.header("X-Goog-Visitor-Id", vd);
    }

    let resp = match timeout(Duration::from_millis(4500), req.json(&body).send()).await {
        Ok(Ok(r)) if r.status().is_success() => r,
        _ => return Vec::new(),
    };

    let Ok(val) = resp.json::<Value>().await else {
        return Vec::new();
    };

    collect_web_remix_tracks(&val, query)
}

async fn search_piped_mirror(
    client: &reqwest::Client,
    base_url: &str,
    query: &str,
) -> Vec<CatalogTrack> {
    let encoded = urlencoding::encode(query);
    let url = format!("{base_url}/search?q={encoded}&filter=music_songs");

    let resp = match timeout(
        Duration::from_secs(4),
        client.get(&url).header("User-Agent", PIPED_UA).send(),
    )
    .await
    {
        Ok(Ok(r)) if r.status().is_success() => r,
        _ => return Vec::new(),
    };

    let Ok(val) = resp.json::<Value>().await else {
        return Vec::new();
    };
    let Some(items) = val.get("items").and_then(|v| v.as_array()) else {
        return Vec::new();
    };

    let mut out = Vec::new();
    for item in items {
        let raw_url = item.get("url").and_then(|v| v.as_str()).unwrap_or("");
        let vid = raw_url
            .split("v=")
            .nth(1)
            .map(|s| s.split('&').next().unwrap_or(""))
            .unwrap_or("")
            .trim();
        if !is_valid_video_id(vid) {
            continue;
        }
        let title = item
            .get("title")
            .and_then(|v| v.as_str())
            .unwrap_or("")
            .trim()
            .to_string();
        let artist = item
            .get("uploaderName")
            .and_then(|v| v.as_str())
            .unwrap_or("Artis")
            .replace(" - Topic", "")
            .trim()
            .to_string();
        let duration_sec = item
            .get("duration")
            .and_then(|v| v.as_u64())
            .unwrap_or(0);
        if !is_valid_music_candidate(&title, &artist, duration_sec, query) {
            continue;
        }
        let thumb = item
            .get("thumbnail")
            .and_then(|v| v.as_str())
            .map(upgrade_yt_thumbnail)
            .unwrap_or_default();

        out.push(CatalogTrack {
            id: format!("ytm-{vid}"),
            title,
            artist,
            album: None,
            duration_sec,
            cover_url: thumb,
            video_id: Some(vid.to_string()),
            release_year: None,
            genre: Some("Musik".to_string()),
            region: Some("id".to_string()),
            source_platform: "ytmusic".to_string(),
        });
    }

    out
}

async fn search_invidious_mirror(
    client: &reqwest::Client,
    base_url: &str,
    query: &str,
) -> Vec<CatalogTrack> {
    let encoded = urlencoding::encode(query);
    let url = format!("{base_url}/api/v1/search?q={encoded}&type=video");

    let resp = match timeout(
        Duration::from_secs(4),
        client
            .get(&url)
            .header("User-Agent", MOBILE_CHROME_128_UA)
            .send(),
    )
    .await
    {
        Ok(Ok(r)) if r.status().is_success() => r,
        _ => return Vec::new(),
    };

    let Ok(items) = resp.json::<Vec<Value>>().await else {
        return Vec::new();
    };

    let mut out = Vec::new();
    for item in items {
        let vid = item
            .get("videoId")
            .and_then(|v| v.as_str())
            .unwrap_or("")
            .trim();
        if !is_valid_video_id(vid) {
            continue;
        }
        let title = item
            .get("title")
            .and_then(|v| v.as_str())
            .unwrap_or("")
            .trim()
            .to_string();
        let artist = item
            .get("author")
            .and_then(|v| v.as_str())
            .unwrap_or("Artis")
            .replace(" - Topic", "")
            .trim()
            .to_string();
        let duration_sec = item
            .get("lengthSeconds")
            .and_then(|v| v.as_u64())
            .unwrap_or(0);
        if !is_valid_music_candidate(&title, &artist, duration_sec, query) {
            continue;
        }
        let thumb = item
            .get("videoThumbnails")
            .and_then(|v| v.as_array())
            .and_then(|arr| arr.first())
            .and_then(|t| t.get("url"))
            .and_then(|u| u.as_str())
            .map(upgrade_yt_thumbnail)
            .unwrap_or_default();

        out.push(CatalogTrack {
            id: format!("ytm-{vid}"),
            title,
            artist,
            album: None,
            duration_sec,
            cover_url: thumb,
            video_id: Some(vid.to_string()),
            release_year: None,
            genre: Some("Musik".to_string()),
            region: Some("id".to_string()),
            source_platform: "ytmusic".to_string(),
        });
    }

    out
}

async fn enrich_track_artwork_from_itunes(
    client: &reqwest::Client,
    mut track: CatalogTrack,
) -> CatalogTrack {
    let term = format!("{} {}", track.title, track.artist);
    let url = format!(
        "https://itunes.apple.com/search?term={}&media=music&entity=song&limit=1&country=ID",
        urlencoding::encode(&term)
    );

    let resp = match timeout(Duration::from_millis(1600), client.get(&url).send()).await {
        Ok(Ok(r)) if r.status().is_success() => r,
        _ => return track,
    };

    let Ok(val) = resp.json::<Value>().await else {
        return track;
    };
    let Some(first) = val
        .get("results")
        .and_then(|v| v.as_array())
        .and_then(|arr| arr.first())
    else {
        return track;
    };

    // ONLY read artworkUrl100 (upgraded to 1000x1000bb.jpg), album, year, genre, and duration if missing.
    // NEVER modify video_id and NEVER read previewUrl!
    if let Some(art) = first.get("artworkUrl100").and_then(|v| v.as_str()) {
        let upgraded = upgrade_itunes_artwork(art);
        if !upgraded.is_empty() {
            track.cover_url = upgraded;
        }
    }
    if track.album.is_none() {
        if let Some(col) = first.get("collectionName").and_then(|v| v.as_str()) {
            let trimmed = col.trim();
            if !trimmed.is_empty() {
                track.album = Some(trimmed.to_string());
            }
        }
    }
    if track.release_year.is_none() {
        if let Some(year) = first
            .get("releaseDate")
            .and_then(|v| v.as_str())
            .and_then(|s| s.get(0..4))
            .and_then(|y| y.parse::<u32>().ok())
        {
            track.release_year = Some(year);
        }
    }
    if let Some(genre) = first.get("primaryGenreName").and_then(|v| v.as_str()) {
        let trimmed = genre.trim();
        if !trimmed.is_empty() {
            track.genre = Some(trimmed.to_string());
        }
    }
    if track.duration_sec == 0 {
        if let Some(ms) = first.get("trackTimeMillis").and_then(|v| v.as_u64()) {
            if ms > 0 {
                track.duration_sec = (ms / 1000).max(1);
            }
        }
    }

    track
}

async fn search_itunes_metadata_only(
    client: &reqwest::Client,
    query: &str,
    country: &str,
) -> Vec<CatalogTrack> {
    let url = format!(
        "https://itunes.apple.com/search?term={}&media=music&entity=song&limit=20&country={}",
        urlencoding::encode(query),
        urlencoding::encode(country)
    );

    let resp = match timeout(Duration::from_secs(4), client.get(&url).send()).await {
        Ok(Ok(r)) if r.status().is_success() => r,
        _ => return Vec::new(),
    };
    let Ok(val) = resp.json::<Value>().await else {
        return Vec::new();
    };
    let Some(items) = val.get("results").and_then(|v| v.as_array()) else {
        return Vec::new();
    };

    let mut out = Vec::new();
    let mut seen = HashSet::new();

    for item in items {
        let Some(title) = item.get("trackName").and_then(|v| v.as_str()).map(|s| s.trim()) else {
            continue;
        };
        let Some(artist) = item.get("artistName").and_then(|v| v.as_str()).map(|s| s.trim()) else {
            continue;
        };
        if title.is_empty() || artist.is_empty() {
            continue;
        }
        let track_id = item
            .get("trackId")
            .and_then(|v| v.as_u64())
            .map(|n| n.to_string())
            .unwrap_or_else(|| format!("{}-{}", normalize_text(artist), normalize_text(title)));
        if !seen.insert(track_id.clone()) {
            continue;
        }

        let duration_sec = item
            .get("trackTimeMillis")
            .and_then(|v| v.as_u64())
            .map(|ms| (ms / 1000).max(1))
            .unwrap_or(180);

        let cover_url = item
            .get("artworkUrl100")
            .or_else(|| item.get("artworkUrl60"))
            .and_then(|v| v.as_str())
            .map(upgrade_itunes_artwork)
            .unwrap_or_default();

        let album = item
            .get("collectionName")
            .and_then(|v| v.as_str())
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty());

        let release_year = item
            .get("releaseDate")
            .and_then(|v| v.as_str())
            .and_then(|s| s.get(0..4))
            .and_then(|y| y.parse::<u32>().ok());

        let genre = item
            .get("primaryGenreName")
            .and_then(|v| v.as_str())
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty());

        out.push(CatalogTrack {
            id: format!("itunes-{track_id}"),
            title: title.to_string(),
            artist: artist.to_string(),
            album,
            duration_sec,
            cover_url,
            video_id: None,
            release_year,
            genre,
            region: Some(if country == "ID" { "id" } else { "global" }.to_string()),
            source_platform: "stream".to_string(),
        });
    }

    out
}

#[tauri::command]
pub async fn search_catalog(
    query: String,
    resolver_state: State<'_, AudioResolverState>,
) -> Result<Vec<CatalogTrack>, String> {
    let clean_query = query.trim().to_string();
    if clean_query.is_empty() {
        return Ok(Vec::new());
    }

    let client = &resolver_state.client;
    let visitor_data = fetch_web_remix_visitor_data(client).await;

    let mut tracks = search_web_remix(client, &clean_query, visitor_data.as_deref(), true).await;
    let mut seen_video_ids: HashSet<String> = tracks
        .iter()
        .filter_map(|t| t.video_id.clone())
        .collect();

    if tracks.len() < 6 {
        let broader =
            search_web_remix(client, &clean_query, visitor_data.as_deref(), false).await;
        for t in broader {
            if let Some(vid) = &t.video_id {
                if seen_video_ids.insert(vid.clone()) {
                    tracks.push(t);
                }
            }
        }
    }

    // Backup mirrors when < 8 results
    if tracks.len() < 8 {
        let mut join_set = JoinSet::new();
        for mirror in PIPED_MIRRORS {
            let c = client.clone();
            let q = clean_query.clone();
            let m = (*mirror).to_string();
            join_set.spawn(async move { search_piped_mirror(&c, &m, &q).await });
        }
        for mirror in INVIDIOUS_MIRRORS {
            let c = client.clone();
            let q = clean_query.clone();
            let m = (*mirror).to_string();
            join_set.spawn(async move { search_invidious_mirror(&c, &m, &q).await });
        }

        while let Some(res) = join_set.join_next().await {
            if let Ok(mirror_tracks) = res {
                for t in mirror_tracks {
                    if let Some(vid) = &t.video_id {
                        if seen_video_ids.insert(vid.clone()) {
                            tracks.push(t);
                        }
                    }
                }
            }
        }
    }

    // Last-ditch metadata-only fallback (NEVER includes previewUrl)
    if tracks.is_empty() {
        let (id_tracks, us_tracks) = tokio::join!(
            search_itunes_metadata_only(client, &clean_query, "ID"),
            search_itunes_metadata_only(client, &clean_query, "US"),
        );
        let mut seen_ids = HashSet::new();
        for t in id_tracks.into_iter().chain(us_tracks.into_iter()) {
            if seen_ids.insert(t.id.clone()) {
                tracks.push(t);
            }
        }
        tracks.truncate(20);
        return Ok(tracks);
    }

    tracks.truncate(20);

    // Enrich top 8 tracks with sharp 1000x1000 artwork & missing duration concurrently (1.6s cap each)
    let enrich_count = tracks.len().min(8);
    let mut enriched_prefix: Vec<Option<CatalogTrack>> = vec![None; enrich_count];
    let mut join_set = JoinSet::new();
    for (idx, track) in tracks.iter().take(enrich_count).cloned().enumerate() {
        let c = client.clone();
        join_set.spawn(async move { (idx, enrich_track_artwork_from_itunes(&c, track).await) });
    }
    while let Some(res) = join_set.join_next().await {
        if let Ok((idx, updated)) = res {
            if idx < enriched_prefix.len() {
                enriched_prefix[idx] = Some(updated);
            }
        }
    }
    for (idx, maybe_track) in enriched_prefix.into_iter().enumerate() {
        if let Some(updated) = maybe_track {
            tracks[idx] = updated;
        }
    }

    Ok(tracks)
}

fn collect_offline_directories(app: &AppHandle) -> Vec<PathBuf> {
    let mut dirs = Vec::new();
    if let Ok(app_data) = app.path().app_data_dir() {
        dirs.push(app_data.join("NOCTY").join("offline"));
        dirs.push(app_data.join("offline"));
    }
    if let Some(appdata_env) = std::env::var_os("APPDATA") {
        dirs.push(PathBuf::from(appdata_env).join("NOCTY").join("offline"));
    }
    dirs
}

fn mime_for_extension(path: &Path) -> String {
    match path.extension().and_then(|e| e.to_str()).unwrap_or("") {
        "webm" => "audio/webm".to_string(),
        "ogg" => "audio/ogg".to_string(),
        "flac" => "audio/flac".to_string(),
        "mp3" => "audio/mpeg".to_string(),
        _ => "audio/mp4".to_string(),
    }
}

fn check_valid_offline_file(path: &Path) -> Option<(PathBuf, String)> {
    let meta = std::fs::metadata(path).ok()?;
    if meta.is_file() && meta.len() >= MIN_OFFLINE_FILE_BYTES {
        Some((path.to_path_buf(), mime_for_extension(path)))
    } else {
        None
    }
}

fn find_offline_audio_file(
    app: &AppHandle,
    video_id: Option<&str>,
    title: &str,
    artist: &str,
) -> Option<(PathBuf, String)> {
    let dirs = collect_offline_directories(app);
    let safe_vid = video_id.map(|v| v.trim()).filter(|v| !v.is_empty());
    let slug_key = normalize_text(&format!("{artist} {title}")).replace(' ', "_");

    for dir in dirs {
        if !dir.exists() {
            continue;
        }

        // Check offline_manifest.json first if present
        let manifest_path = dir.join("offline_manifest.json");
        if let Ok(content) = std::fs::read_to_string(&manifest_path) {
            if let Ok(Value::Array(entries)) = serde_json::from_str::<Value>(&content) {
                for entry in entries {
                    let entry_id = entry.get("id").and_then(|v| v.as_str()).unwrap_or("");
                    let entry_vid = entry.get("videoId").and_then(|v| v.as_str()).unwrap_or("");
                    let entry_title = entry.get("title").and_then(|v| v.as_str()).unwrap_or("");
                    let entry_artist = entry.get("artist").and_then(|v| v.as_str()).unwrap_or("");

                    let matches_vid = safe_vid
                        .map(|v| entry_vid == v || entry_id == v || entry_id == format!("ytm-{v}"))
                        .unwrap_or(false);
                    let matches_meta = !title.trim().is_empty()
                        && normalize_text(entry_title) == normalize_text(title)
                        && normalize_text(entry_artist) == normalize_text(artist);

                    if matches_vid || matches_meta {
                        if let Some(local_audio) = entry.get("localAudioPath").and_then(|v| v.as_str()) {
                            let candidate = PathBuf::from(local_audio);
                            if let Some(found) = check_valid_offline_file(&candidate) {
                                return Some(found);
                            }
                            let rel = dir.join(local_audio);
                            if let Some(found) = check_valid_offline_file(&rel) {
                                return Some(found);
                            }
                        }
                    }
                }
            }
        }

        // Direct filename match by videoId or sanitized slug
        let mut candidate_stems = Vec::new();
        if let Some(vid) = safe_vid {
            candidate_stems.push(vid.to_string());
            candidate_stems.push(format!("ytm-{vid}"));
        }
        if !slug_key.is_empty() {
            candidate_stems.push(slug_key.clone());
        }

        for stem in candidate_stems {
            for ext in ["m4a", "webm", "flac", "mp3"] {
                let path = dir.join(format!("{stem}.{ext}"));
                if let Some(found) = check_valid_offline_file(&path) {
                    return Some(found);
                }
            }
        }
    }

    None
}

async fn lock_video_id(
    client: &reqwest::Client,
    provided_video_id: Option<&str>,
    title: &str,
    artist: &str,
) -> Option<String> {
    if let Some(vid) = provided_video_id.map(|s| s.trim()).filter(|s| is_valid_video_id(s)) {
        return Some(vid.to_string());
    }

    let query = format!("{} {}", title.trim(), artist.trim()).trim().to_string();
    if query.is_empty() {
        return None;
    }

    let visitor_data = fetch_web_remix_visitor_data(client).await;
    let ytm = search_web_remix(client, &query, visitor_data.as_deref(), true).await;
    if let Some(vid) = ytm.into_iter().find_map(|t| t.video_id) {
        return Some(vid);
    }

    let broader = search_web_remix(client, &query, visitor_data.as_deref(), false).await;
    if let Some(vid) = broader.into_iter().find_map(|t| t.video_id) {
        return Some(vid);
    }

    // Fallback: inv.nadeko.net, invidious.nerdvpn.de, pipedapi.kavin.rocks
    let (inv1, inv2, piped1) = tokio::join!(
        search_invidious_mirror(client, "https://inv.nadeko.net", &query),
        search_invidious_mirror(client, "https://invidious.nerdvpn.de", &query),
        search_piped_mirror(client, "https://pipedapi.kavin.rocks", &query),
    );

    inv1.into_iter()
        .chain(inv2.into_iter())
        .chain(piped1.into_iter())
        .find_map(|t| t.video_id)
}

fn score_audio_mime(mime: &str) -> Option<u8> {
    let lower = mime.to_lowercase();
    if !lower.starts_with("audio/") {
        return None;
    }
    if lower.contains("mp4") || lower.contains("m4a") || lower.contains("mp4a") || lower.contains("aac") {
        Some(2) // M4A/AAC preferred
    } else if lower.contains("webm") || lower.contains("opus") {
        Some(1)
    } else {
        Some(0)
    }
}

fn parse_u64_json(val: Option<&Value>) -> Option<u64> {
    let v = val?;
    if let Some(n) = v.as_u64() {
        return Some(n);
    }
    if let Some(s) = v.as_str() {
        return s.trim().parse::<u64>().ok();
    }
    None
}

async fn resolve_innertube_profile(
    client: &reqwest::Client,
    profile: InnerTubeProfile,
    video_id: &str,
    visitor_data: Option<&str>,
) -> Vec<DirectStreamCandidate> {
    let mut client_json = json!({
        "clientName": profile.client_name,
        "clientVersion": profile.client_version,
        "hl": "id",
        "gl": "ID"
    });
    if profile.is_embed {
        if let Some(obj) = client_json.as_object_mut() {
            obj.insert("clientScreen".to_string(), Value::String("EMBED".to_string()));
        }
    }
    if let Some(vd) = visitor_data {
        if let Some(obj) = client_json.as_object_mut() {
            obj.insert("visitorData".to_string(), Value::String(vd.to_string()));
        }
    }

    let mut context_json = json!({
        "client": client_json
    });
    if profile.is_embed {
        if let Some(obj) = context_json.as_object_mut() {
            obj.insert(
                "thirdParty".to_string(),
                json!({ "embedUrl": "https://www.youtube.com/" }),
            );
        }
    }

    let body = json!({
        "context": context_json,
        "videoId": video_id,
        "contentCheckOk": true,
        "racyCheckOk": true
    });

    let mut req = client
        .post(profile.endpoint)
        .header("User-Agent", profile.user_agent)
        .header("X-YouTube-Client-Name", profile.client_id)
        .header("X-YouTube-Client-Version", profile.client_version);

    if profile.use_browser_referer {
        req = req
            .header("Origin", "https://www.youtube.com")
            .header("Referer", "https://www.youtube.com/");
    } else if profile.endpoint.contains("music.youtube.com") {
        req = req
            .header("Origin", "https://music.youtube.com")
            .header("Referer", "https://music.youtube.com/");
    }
    if let Some(vd) = visitor_data {
        req = req.header("X-Goog-Visitor-Id", vd);
    }

    let resp = match timeout(Duration::from_secs(7), req.json(&body).send()).await {
        Ok(Ok(r)) if r.status().is_success() => r,
        _ => return Vec::new(),
    };

    let Ok(val) = resp.json::<Value>().await else {
        return Vec::new();
    };

    let playability = val
        .pointer("/playabilityStatus/status")
        .and_then(|v| v.as_str())
        .unwrap_or("");
    if playability == "ERROR" || playability == "UNPLAYABLE" || playability == "LOGIN_REQUIRED" {
        return Vec::new();
    }

    let duration_sec = parse_u64_json(val.pointer("/videoDetails/lengthSeconds"));

    let mut formats: Vec<&Value> = Vec::new();
    if let Some(adaptive) = val
        .pointer("/streamingData/adaptiveFormats")
        .and_then(|v| v.as_array())
    {
        formats.extend(adaptive.iter());
    }
    if let Some(basic) = val.pointer("/streamingData/formats").and_then(|v| v.as_array()) {
        formats.extend(basic.iter());
    }

    let mut out = Vec::new();
    for fmt in formats {
        // Strict: skip signatureCipher/cipher — direct URL only
        if fmt.get("signatureCipher").is_some() || fmt.get("cipher").is_some() {
            continue;
        }
        let Some(direct_url) = fmt.get("url").and_then(|v| v.as_str()).map(|s| s.trim()) else {
            continue;
        };
        if !direct_url.starts_with("http") {
            continue;
        }
        let raw_mime = fmt.get("mimeType").and_then(|v| v.as_str()).unwrap_or("");
        let Some(codec_score) = score_audio_mime(raw_mime) else {
            continue;
        };
        let content_length = parse_u64_json(fmt.get("contentLength"));
        if content_length.unwrap_or(0) == 0 {
            continue;
        }
        let bitrate = parse_u64_json(fmt.get("bitrate"))
            .or_else(|| parse_u64_json(fmt.get("averageBitrate")))
            .unwrap_or(0);
        let clean_mime = raw_mime
            .split(';')
            .next()
            .unwrap_or("audio/mp4")
            .trim()
            .to_string();

        out.push(DirectStreamCandidate {
            url: direct_url.to_string(),
            user_agent: profile.user_agent.to_string(),
            use_browser_referer: profile.use_browser_referer,
            mime_type: clean_mime,
            content_length,
            bitrate,
            codec_score,
            source_profile: profile.name.to_string(),
            duration_sec,
            profile_priority: profile.priority,
        });
    }

    out.sort_by(|a, b| {
        b.codec_score
            .cmp(&a.codec_score)
            .then_with(|| b.bitrate.cmp(&a.bitrate))
    });
    out.truncate(2);
    out
}

async fn resolve_piped_stream(
    client: &reqwest::Client,
    base_url: &str,
    video_id: &str,
) -> Vec<DirectStreamCandidate> {
    let url = format!("{base_url}/streams/{video_id}");
    let resp = match timeout(
        Duration::from_secs(4),
        client.get(&url).header("User-Agent", PIPED_UA).send(),
    )
    .await
    {
        Ok(Ok(r)) if r.status().is_success() => r,
        _ => return Vec::new(),
    };

    let Ok(val) = resp.json::<Value>().await else {
        return Vec::new();
    };
    let duration_sec = val.get("duration").and_then(|v| v.as_u64());
    let Some(streams) = val.get("audioStreams").and_then(|v| v.as_array()) else {
        return Vec::new();
    };

    let mut out = Vec::new();
    for s in streams {
        if s.get("videoOnly").and_then(|v| v.as_bool()) == Some(true) {
            continue;
        }
        let Some(direct_url) = s.get("url").and_then(|v| v.as_str()).map(|u| u.trim()) else {
            continue;
        };
        if !direct_url.starts_with("http") {
            continue;
        }
        let mime = s
            .get("mimeType")
            .and_then(|v| v.as_str())
            .unwrap_or("audio/mp4");
        let codec_score = score_audio_mime(mime).unwrap_or(0);
        let bitrate = s.get("bitrate").and_then(|v| v.as_u64()).unwrap_or(0);
        let content_length = s.get("contentLength").and_then(|v| v.as_u64());

        out.push(DirectStreamCandidate {
            url: direct_url.to_string(),
            user_agent: PIPED_UA.to_string(),
            use_browser_referer: false,
            mime_type: mime.split(';').next().unwrap_or("audio/mp4").trim().to_string(),
            content_length,
            bitrate,
            codec_score,
            source_profile: format!("PIPED_{base_url}"),
            duration_sec,
            profile_priority: 55,
        });
    }

    out.sort_by(|a, b| {
        b.codec_score
            .cmp(&a.codec_score)
            .then_with(|| b.bitrate.cmp(&a.bitrate))
    });
    out.truncate(1);
    out
}

async fn resolve_invidious_stream(
    client: &reqwest::Client,
    base_url: &str,
    video_id: &str,
) -> Vec<DirectStreamCandidate> {
    let url = format!("{base_url}/api/v1/videos/{video_id}");
    let resp = match timeout(
        Duration::from_secs(4),
        client
            .get(&url)
            .header("User-Agent", MOBILE_CHROME_128_UA)
            .send(),
    )
    .await
    {
        Ok(Ok(r)) if r.status().is_success() => r,
        _ => return Vec::new(),
    };

    let Ok(val) = resp.json::<Value>().await else {
        return Vec::new();
    };
    let duration_sec = val.get("lengthSeconds").and_then(|v| v.as_u64());
    let Some(formats) = val.get("adaptiveFormats").and_then(|v| v.as_array()) else {
        return Vec::new();
    };

    let mut out = Vec::new();
    for fmt in formats {
        let raw_type = fmt.get("type").and_then(|v| v.as_str()).unwrap_or("");
        let Some(codec_score) = score_audio_mime(raw_type) else {
            continue;
        };
        let Some(direct_url) = fmt.get("url").and_then(|v| v.as_str()).map(|u| u.trim()) else {
            continue;
        };
        if !direct_url.starts_with("http") {
            continue;
        }
        let bitrate = parse_u64_json(fmt.get("bitrate")).unwrap_or(0);
        let content_length = parse_u64_json(fmt.get("clen"));

        out.push(DirectStreamCandidate {
            url: direct_url.to_string(),
            user_agent: MOBILE_CHROME_128_UA.to_string(),
            use_browser_referer: false,
            mime_type: raw_type
                .split(';')
                .next()
                .unwrap_or("audio/mp4")
                .trim()
                .to_string(),
            content_length,
            bitrate,
            codec_score,
            source_profile: format!("INVIDIOUS_{base_url}"),
            duration_sec,
            profile_priority: 50,
        });
    }

    out.sort_by(|a, b| {
        b.codec_score
            .cmp(&a.codec_score)
            .then_with(|| b.bitrate.cmp(&a.bitrate))
    });
    out.truncate(1);
    out
}

async fn resolve_jiosaavn_fallback(
    client: &reqwest::Client,
    title: &str,
    artist: &str,
    expected_duration_sec: Option<u64>,
) -> Option<DirectStreamCandidate> {
    let query = format!("{} {}", title.trim(), artist.trim()).trim().to_string();
    if query.is_empty() {
        return None;
    }

    let endpoints = [
        format!(
            "https://saavn.sumit.co/api/search/songs?query={}",
            urlencoding::encode(&query)
        ),
        format!(
            "https://saavn.dev/api/search/songs?query={}",
            urlencoding::encode(&query)
        ),
    ];

    let norm_title = normalize_text(title);
    let norm_artist = normalize_text(artist);

    for ep in endpoints {
        let resp = match timeout(
            Duration::from_millis(5500),
            client
                .get(&ep)
                .header("User-Agent", CHROME_WINDOWS_UA)
                .send(),
        )
        .await
        {
            Ok(Ok(r)) if r.status().is_success() => r,
            _ => continue,
        };

        let Ok(val) = resp.json::<Value>().await else {
            continue;
        };
        let Some(results) = val
            .pointer("/data/results")
            .and_then(|v| v.as_array())
        else {
            continue;
        };

        for song in results.iter().take(5) {
            let song_name = song.get("name").and_then(|v| v.as_str()).unwrap_or("");
            let norm_song = normalize_text(song_name);
            let title_match = !norm_title.is_empty()
                && (norm_song.contains(&norm_title) || norm_title.contains(&norm_song));
            if !title_match {
                continue;
            }

            let song_artists = song
                .pointer("/artists/primary")
                .and_then(|v| v.as_array())
                .map(|arr| {
                    arr.iter()
                        .filter_map(|a| a.get("name").and_then(|n| n.as_str()))
                        .collect::<Vec<_>>()
                        .join(" ")
                })
                .unwrap_or_default();
            let norm_song_artist = normalize_text(&song_artists);
            let artist_match = norm_artist.is_empty()
                || norm_song_artist.is_empty()
                || norm_song_artist.contains(&norm_artist)
                || norm_artist.contains(&norm_song_artist);
            if !artist_match {
                continue;
            }

            let song_dur = parse_u64_json(song.get("duration"));
            if let (Some(exp), Some(actual)) = (expected_duration_sec, song_dur) {
                if exp > 0 && actual > 0 && exp.abs_diff(actual) > 25 {
                    continue;
                }
            }

            let Some(downloads) = song.get("downloadUrl").and_then(|v| v.as_array()) else {
                continue;
            };

            let best_dl = downloads
                .iter()
                .filter_map(|d| {
                    let u = d.get("url").and_then(|v| v.as_str())?;
                    let q = d.get("quality").and_then(|v| v.as_str()).unwrap_or("");
                    let kbps = q.trim_end_matches("kbps").parse::<u64>().unwrap_or(96);
                    Some((kbps, u))
                })
                .max_by_key(|(kbps, _)| *kbps);

            if let Some((kbps, dl_url)) = best_dl {
                return Some(DirectStreamCandidate {
                    url: dl_url.to_string(),
                    user_agent: CHROME_WINDOWS_UA.to_string(),
                    use_browser_referer: false,
                    mime_type: "audio/mp4".to_string(),
                    content_length: None,
                    bitrate: kbps * 1000,
                    codec_score: 2,
                    source_profile: "JIOSAAVN_FALLBACK".to_string(),
                    duration_sec: song_dur,
                    profile_priority: 30,
                });
            }
        }
    }

    None
}

async fn run_innertube_wave(
    client: &reqwest::Client,
    profiles: &[InnerTubeProfile],
    video_id: &str,
    visitor_data: Option<&str>,
    wave_cap: Duration,
) -> Vec<DirectStreamCandidate> {
    let mut join_set = JoinSet::new();
    for profile in profiles.iter().copied() {
        let c = client.clone();
        let vid = video_id.to_string();
        let vd = visitor_data.map(|s| s.to_string());
        join_set.spawn(async move {
            resolve_innertube_profile(&c, profile, &vid, vd.as_deref()).await
        });
    }

    let mut collected = Vec::new();
    let _ = timeout(wave_cap, async {
        while let Some(res) = join_set.join_next().await {
            if let Ok(mut list) = res {
                collected.append(&mut list);
            }
        }
    })
    .await;

    collected.sort_by(|a, b| {
        b.profile_priority
            .cmp(&a.profile_priority)
            .then_with(|| b.codec_score.cmp(&a.codec_score))
            .then_with(|| b.bitrate.cmp(&a.bitrate))
    });
    collected
}

async fn run_piped_invidious_relays(
    client: &reqwest::Client,
    video_id: &str,
) -> Vec<DirectStreamCandidate> {
    let mut join_set = JoinSet::new();
    for host in PIPED_MIRRORS {
        let c = client.clone();
        let h = (*host).to_string();
        let vid = video_id.to_string();
        join_set.spawn(async move { resolve_piped_stream(&c, &h, &vid).await });
    }
    for host in INVIDIOUS_MIRRORS {
        let c = client.clone();
        let h = (*host).to_string();
        let vid = video_id.to_string();
        join_set.spawn(async move { resolve_invidious_stream(&c, &h, &vid).await });
    }

    let mut collected = Vec::new();
    let _ = timeout(Duration::from_secs(7), async {
        while let Some(res) = join_set.join_next().await {
            if let Ok(mut list) = res {
                collected.append(&mut list);
            }
        }
    })
    .await;

    collected.sort_by(|a, b| {
        b.profile_priority
            .cmp(&a.profile_priority)
            .then_with(|| b.codec_score.cmp(&a.codec_score))
            .then_with(|| b.bitrate.cmp(&a.bitrate))
    });
    collected
}

#[tauri::command]
pub async fn resolve_full_stream(
    video_id: Option<String>,
    title: String,
    artist: String,
    duration_sec: Option<u64>,
    app: AppHandle,
    proxy_state: State<'_, StreamProxyState>,
    resolver_state: State<'_, AudioResolverState>,
) -> Result<ResolvedStreamResponse, String> {
    // Tier 1 & 2: Offline local .m4a / .webm file >= 24 KB
    if let Some((offline_path, mime_type)) =
        find_offline_audio_file(&app, video_id.as_deref(), &title, &artist)
    {
        let proxy_url = proxy_state
            .register_local_file(offline_path, mime_type.clone())
            .await;
        let candidate = ResolvedStreamCandidate {
            proxy_url: proxy_url.clone(),
            source_profile: "OFFLINE_CACHE".to_string(),
            mime_type: mime_type.clone(),
            duration_sec,
        };
        return Ok(ResolvedStreamResponse {
            proxy_url,
            candidates: vec![candidate],
            is_offline_file: true,
            source_profile: "OFFLINE_CACHE".to_string(),
            mime_type,
            duration_sec,
        });
    }

    let client = &resolver_state.client;
    let locked_vid = lock_video_id(client, video_id.as_deref(), &title, &artist).await;

    let mut direct_candidates: Vec<DirectStreamCandidate> = Vec::new();

    if let Some(vid) = locked_vid.as_deref() {
        let visitor_data = fetch_web_remix_visitor_data(client).await;

        // Tier 3a Wave 1 (8s timeout)
        let mut wave1 = run_innertube_wave(
            client,
            WAVE_1_PROFILES,
            vid,
            visitor_data.as_deref(),
            Duration::from_secs(8),
        )
        .await;
        direct_candidates.append(&mut wave1);

        // Tier 3a Wave 2 (5s cap if Wave 1 empty)
        if direct_candidates.is_empty() {
            let mut wave2 = run_innertube_wave(
                client,
                WAVE_2_PROFILES,
                vid,
                visitor_data.as_deref(),
                Duration::from_secs(5),
            )
            .await;
            direct_candidates.append(&mut wave2);
        }

        // Tier 3b Piped & Invidious relays (4s/host, 7s cap)
        if direct_candidates.is_empty() {
            let mut relays = run_piped_invidious_relays(client, vid).await;
            direct_candidates.append(&mut relays);
        }

        // Optional Sidecar Interface Hook (no yt-dlp binary in bundle)
        if direct_candidates.is_empty() {
            let sidecar = NoopSidecarResolver;
            if let Some(sc) = sidecar.resolve(vid, &title, &artist).await {
                direct_candidates.push(sc);
            }
        }
    }

    // Tier 3c JioSaavn Audio Fallback (5.5s timeout)
    if direct_candidates.is_empty() {
        if let Some(jio) = resolve_jiosaavn_fallback(client, &title, &artist, duration_sec).await {
            direct_candidates.push(jio);
        }
    }

    if direct_candidates.is_empty() {
        return Err("Jalur audio sibuk".to_string());
    }

    // Deduplicate candidate URLs & keep top 6 diverse profiles for 8s Stall Watchdog rotation
    let mut seen_urls = HashSet::new();
    let mut proxy_candidates = Vec::new();

    for cand in direct_candidates.into_iter() {
        if !seen_urls.insert(cand.url.clone()) {
            continue;
        }
        let proxy_url = proxy_state
            .register_remote_target(
                cand.url,
                cand.user_agent,
                cand.use_browser_referer,
                cand.mime_type.clone(),
                cand.content_length,
                cand.source_profile.clone(),
            )
            .await;

        proxy_candidates.push(ResolvedStreamCandidate {
            proxy_url,
            source_profile: cand.source_profile,
            mime_type: cand.mime_type,
            duration_sec: cand.duration_sec.or(duration_sec),
        });

        if proxy_candidates.len() >= 6 {
            break;
        }
    }

    let primary = proxy_candidates
        .first()
        .cloned()
        .ok_or_else(|| "Jalur audio sibuk".to_string())?;

    Ok(ResolvedStreamResponse {
        proxy_url: primary.proxy_url,
        candidates: proxy_candidates,
        is_offline_file: false,
        source_profile: primary.source_profile,
        mime_type: primary.mime_type,
        duration_sec: primary.duration_sec,
    })
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct OfficialMvResult {
    pub video_id: String,
    pub title: String,
}

fn score_mv_title(candidate_title: &str, expected_title: &str, expected_artist: &str) -> i32 {
    let lower = candidate_title.to_lowercase();
    let mut score: i32 = 0;

    if lower.contains("official music video") {
        score += 100;
    } else if lower.contains("official video") || lower.contains("official mv") {
        score += 80;
    } else if lower.contains("mv") {
        score += 30;
    }

    if lower.contains("lyric") || lower.contains("lyrics") {
        score -= 90;
    }
    if lower.contains("karaoke")
        || lower.contains("cover")
        || lower.contains("reaction")
        || lower.contains("teaser")
        || lower.contains("trailer")
        || lower.contains("shorts")
    {
        score -= 120;
    }

    let norm_cand = normalize_text(candidate_title);
    for word in normalize_text(expected_title).split_whitespace() {
        if word.len() > 2 && norm_cand.contains(word) {
            score += 20;
        }
    }
    for word in normalize_text(expected_artist).split_whitespace() {
        if word.len() > 2 && norm_cand.contains(word) {
            score += 15;
        }
    }

    score
}

#[tauri::command]
pub async fn search_official_mv(
    title: String,
    artist: String,
    resolver_state: State<'_, AudioResolverState>,
) -> Result<Option<OfficialMvResult>, String> {
    let clean_title = title.trim();
    let clean_artist = artist.trim();
    if clean_title.is_empty() {
        return Ok(None);
    }

    let query = format!("{clean_title} {clean_artist} official music video")
        .trim()
        .to_string();
    let client = &resolver_state.client;
    let visitor_data = fetch_web_remix_visitor_data(client).await;

    let mut candidates: Vec<CatalogTrack> =
        search_web_remix(client, &query, visitor_data.as_deref(), false).await;

    if candidates.len() < 4 {
        let mut join_set = JoinSet::new();
        for mirror in INVIDIOUS_MIRRORS {
            let c = client.clone();
            let q = query.clone();
            let m = (*mirror).to_string();
            join_set.spawn(async move { search_invidious_mirror(&c, &m, &q).await });
        }
        while let Some(res) = join_set.join_next().await {
            if let Ok(mut found) = res {
                candidates.append(&mut found);
            }
        }
    }

    let mut best: Option<(i32, OfficialMvResult)> = None;
    let mut seen_ids = HashSet::new();

    for track in candidates {
        let Some(vid) = track.video_id else {
            continue;
        };
        if !is_valid_video_id(&vid) || !seen_ids.insert(vid.clone()) {
            continue;
        }
        let s = score_mv_title(&track.title, clean_title, clean_artist);
        if s < -40 {
            continue;
        }
        let should_replace = best.as_ref().map(|(bs, _)| s > *bs).unwrap_or(true);
        if should_replace {
            best = Some((
                s,
                OfficialMvResult {
                    video_id: vid,
                    title: track.title,
                },
            ));
        }
    }

    Ok(best.map(|(_, mv)| mv))
}
