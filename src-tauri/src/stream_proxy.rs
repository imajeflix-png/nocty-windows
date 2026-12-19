use std::{
    collections::HashMap,
    path::PathBuf,
    sync::{
        atomic::{AtomicU64, Ordering},
        Arc,
    },
    time::{Duration, SystemTime, UNIX_EPOCH},
};

use axum::{
    body::Body,
    extract::{Query, State},
    http::{HeaderMap, StatusCode},
    response::{IntoResponse, Response},
    routing::get,
    Router,
};
use serde::Deserialize;
use tokio::{
    fs::File,
    io::{AsyncReadExt, AsyncSeekExt, SeekFrom},
    net::TcpListener,
    sync::RwLock,
    time::sleep,
};

pub const GOOGLEVIDEO_CHUNK_BYTES: u64 = 262_144; // 256 KB
const GOOGLEVIDEO_RETRY_DELAY_MS: u64 = 140;
const DEFAULT_REMOTE_CONNECT_TIMEOUT_SECS: u64 = 5;
const DEFAULT_REMOTE_REQUEST_TIMEOUT_SECS: u64 = 8;
const MAX_REGISTERED_TARGETS: usize = 96;
const TARGET_TTL_MS: u64 = 45 * 60 * 1000;

#[derive(Debug, Clone)]
pub struct RemoteStreamTarget {
    pub url: String,
    pub user_agent: String,
    pub use_browser_referer: bool,
    pub mime_type: String,
    pub content_length: Option<u64>,
    pub source_profile: String,
    pub created_at_ms: u64,
}

#[derive(Debug, Clone)]
pub struct LocalFileTarget {
    pub path: PathBuf,
    pub mime_type: String,
    pub created_at_ms: u64,
}

#[derive(Debug, Clone)]
pub enum ProxyStreamTarget {
    Remote(RemoteStreamTarget),
    LocalFile(LocalFileTarget),
}

impl ProxyStreamTarget {
    fn created_at_ms(&self) -> u64 {
        match self {
            Self::Remote(r) => r.created_at_ms,
            Self::LocalFile(l) => l.created_at_ms,
        }
    }
}

#[derive(Clone)]
pub struct StreamProxyState {
    port: u16,
    targets: Arc<RwLock<HashMap<String, ProxyStreamTarget>>>,
    client: reqwest::Client,
    token_counter: Arc<AtomicU64>,
}

#[derive(Debug, Deserialize)]
struct StreamQuery {
    token: String,
}

fn now_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

impl StreamProxyState {
    pub async fn start() -> Result<Self, String> {
        let client = reqwest::Client::builder()
            .connect_timeout(Duration::from_secs(DEFAULT_REMOTE_CONNECT_TIMEOUT_SECS))
            .timeout(Duration::from_secs(DEFAULT_REMOTE_REQUEST_TIMEOUT_SECS))
            .redirect(reqwest::redirect::Policy::limited(5))
            .build()
            .map_err(|e| format!("Failed to build proxy HTTP client: {e}"))?;

        let listener = TcpListener::bind("127.0.0.1:0")
            .await
            .map_err(|e| format!("Failed to bind local audio proxy: {e}"))?;

        let port = listener
            .local_addr()
            .map_err(|e| format!("Failed to read proxy port: {e}"))?
            .port();

        let state = Self {
            port,
            targets: Arc::new(RwLock::new(HashMap::new())),
            client,
            token_counter: Arc::new(AtomicU64::new(1)),
        };

        let app = Router::new()
            .route("/stream", get(handle_stream))
            .route("/health", get(|| async { (StatusCode::OK, "ok") }))
            .with_state(state.clone());

        tauri::async_runtime::spawn(async move {
            let _ = axum::serve(listener, app).await;
        });

        Ok(state)
    }

    pub fn base_url(&self) -> String {
        format!("http://127.0.0.1:{}", self.port)
    }

    pub async fn register_remote_target(
        &self,
        url: String,
        user_agent: String,
        use_browser_referer: bool,
        mime_type: String,
        content_length: Option<u64>,
        source_profile: String,
    ) -> String {
        let seq = self.token_counter.fetch_add(1, Ordering::Relaxed);
        let now = now_ms();
        let token = format!("nocty-{now:x}-{seq:x}");
        let target = ProxyStreamTarget::Remote(RemoteStreamTarget {
            url,
            user_agent,
            use_browser_referer,
            mime_type,
            content_length,
            source_profile,
            created_at_ms: now,
        });
        self.insert_target(&token, target, now).await;
        format!("http://127.0.0.1:{}/stream?token={token}", self.port)
    }

    pub async fn register_local_file(&self, path: PathBuf, mime_type: String) -> String {
        let seq = self.token_counter.fetch_add(1, Ordering::Relaxed);
        let now = now_ms();
        let token = format!("offline-{now:x}-{seq:x}");
        let target = ProxyStreamTarget::LocalFile(LocalFileTarget {
            path,
            mime_type,
            created_at_ms: now,
        });
        self.insert_target(&token, target, now).await;
        format!("http://127.0.0.1:{}/stream?token={token}", self.port)
    }

    async fn insert_target(&self, token: &str, target: ProxyStreamTarget, now: u64) {
        let mut map = self.targets.write().await;
        map.retain(|_, v| now.saturating_sub(v.created_at_ms()) < TARGET_TTL_MS);
        if map.len() >= MAX_REGISTERED_TARGETS {
            if let Some(oldest_key) = map
                .iter()
                .min_by_key(|(_, v)| v.created_at_ms())
                .map(|(k, _)| k.clone())
            {
                map.remove(&oldest_key);
            }
        }
        map.insert(token.to_string(), target);
    }
}

fn parse_range_header(headers: &HeaderMap) -> Option<(u64, Option<u64>)> {
    let raw = headers.get("range")?.to_str().ok()?.trim();
    let spec = raw.strip_prefix("bytes=")?;
    let first_part = spec.split(',').next()?.trim();
    let (start_str, end_str) = first_part.split_once('-')?;
    if start_str.is_empty() {
        return None;
    }
    let start = start_str.parse::<u64>().ok()?;
    let end = if end_str.trim().is_empty() {
        None
    } else {
        end_str.trim().parse::<u64>().ok()
    };
    Some((start, end))
}

fn parse_total_from_content_range(val: &str) -> Option<(u64, u64, Option<u64>)> {
    let trimmed = val.trim();
    let rest = trimmed.strip_prefix("bytes ")?;
    let (range_part, total_part) = rest.split_once('/')?;
    let (start_s, end_s) = range_part.split_once('-')?;
    let start = start_s.parse::<u64>().ok()?;
    let end = end_s.parse::<u64>().ok()?;
    let total = if total_part.trim() == "*" {
        None
    } else {
        total_part.trim().parse::<u64>().ok()
    };
    Some((start, end, total))
}

async fn handle_stream(
    State(state): State<StreamProxyState>,
    Query(query): Query<StreamQuery>,
    headers: HeaderMap,
) -> Response {
    let target = {
        let map = state.targets.read().await;
        map.get(&query.token).cloned()
    };

    let Some(target) = target else {
        return (StatusCode::NOT_FOUND, "Stream token not found").into_response();
    };

    match target {
        ProxyStreamTarget::LocalFile(local) => serve_local_file(local, &headers).await,
        ProxyStreamTarget::Remote(remote) => serve_remote_stream(&state.client, remote, &headers).await,
    }
}

async fn serve_local_file(local: LocalFileTarget, headers: &HeaderMap) -> Response {
    let mut file = match File::open(&local.path).await {
        Ok(f) => f,
        Err(_) => return (StatusCode::NOT_FOUND, "Offline file unavailable").into_response(),
    };

    let meta = match file.metadata().await {
        Ok(m) => m,
        Err(_) => return (StatusCode::INTERNAL_SERVER_ERROR, "Metadata error").into_response(),
    };

    let total_len = meta.len();
    if total_len == 0 {
        return (StatusCode::NOT_FOUND, "Empty offline file").into_response();
    }

    let requested_range = parse_range_header(headers);
    let (start, end, is_partial) = match requested_range {
        Some((s, maybe_e)) => {
            if s >= total_len {
                return Response::builder()
                    .status(StatusCode::RANGE_NOT_SATISFIABLE)
                    .header("Content-Range", format!("bytes */{total_len}"))
                    .body(Body::empty())
                    .unwrap_or_else(|_| StatusCode::RANGE_NOT_SATISFIABLE.into_response());
            }
            let e = maybe_e
                .unwrap_or_else(|| s.saturating_add(GOOGLEVIDEO_CHUNK_BYTES - 1))
                .min(total_len - 1);
            (s, e.max(s), true)
        }
        None => {
            let e = total_len - 1;
            (0, e, false)
        }
    };

    let read_len = (end - start + 1).min(total_len - start) as usize;
    if file.seek(SeekFrom::Start(start)).await.is_err() {
        return (StatusCode::INTERNAL_SERVER_ERROR, "Seek error").into_response();
    }

    let mut buf = vec![0u8; read_len];
    if file.read_exact(&mut buf).await.is_err() {
        return (StatusCode::INTERNAL_SERVER_ERROR, "Read error").into_response();
    }

    let status = if is_partial {
        StatusCode::PARTIAL_CONTENT
    } else {
        StatusCode::OK
    };

    let mut builder = Response::builder()
        .status(status)
        .header("Content-Type", &local.mime_type)
        .header("Accept-Ranges", "bytes")
        .header("Content-Length", buf.len().to_string())
        .header("Access-Control-Allow-Origin", "*");

    if is_partial {
        builder = builder.header("Content-Range", format!("bytes {start}-{end}/{total_len}"));
    }

    builder
        .body(Body::from(buf))
        .unwrap_or_else(|_| StatusCode::INTERNAL_SERVER_ERROR.into_response())
}

async fn send_upstream_with_retry(
    client: &reqwest::Client,
    target: &RemoteStreamTarget,
    range_header: Option<&str>,
) -> Result<reqwest::Response, StatusCode> {
    for attempt in 0..2 {
        let mut req = client
            .get(&target.url)
            .header("User-Agent", &target.user_agent)
            .header("Accept", "*/*");

        if target.use_browser_referer {
            req = req
                .header("Origin", "https://www.youtube.com")
                .header("Referer", "https://www.youtube.com/");
        }

        if let Some(range) = range_header {
            req = req.header("Range", range);
        }

        match req.send().await {
            Ok(resp) => {
                let status = resp.status();
                if status.is_success() || status.as_u16() == 206 {
                    return Ok(resp);
                }
                let mapped = StatusCode::from_u16(status.as_u16())
                    .unwrap_or(StatusCode::BAD_GATEWAY);
                if attempt == 0 && (status.as_u16() >= 500 || status.as_u16() == 403 || status.as_u16() == 429) {
                    sleep(Duration::from_millis(GOOGLEVIDEO_RETRY_DELAY_MS)).await;
                    continue;
                }
                return Err(mapped);
            }
            Err(_) => {
                if attempt == 0 {
                    sleep(Duration::from_millis(GOOGLEVIDEO_RETRY_DELAY_MS)).await;
                    continue;
                }
                return Err(StatusCode::BAD_GATEWAY);
            }
        }
    }

    Err(StatusCode::BAD_GATEWAY)
}

async fn serve_remote_stream(
    client: &reqwest::Client,
    target: RemoteStreamTarget,
    headers: &HeaderMap,
) -> Response {
    let is_googlevideo = target.url.contains("googlevideo.com");
    let incoming_range = parse_range_header(headers);

    if is_googlevideo {
        let (start, req_end) = incoming_range.unwrap_or((0, None));
        if let Some(known_total) = target.content_length {
            if known_total > 0 && start >= known_total {
                return Response::builder()
                    .status(StatusCode::RANGE_NOT_SATISFIABLE)
                    .header("Content-Range", format!("bytes */{known_total}"))
                    .body(Body::empty())
                    .unwrap_or_else(|_| StatusCode::RANGE_NOT_SATISFIABLE.into_response());
            }
        }

        let mut chunk_end = match req_end {
            Some(e) if e >= start => e.min(start.saturating_add(GOOGLEVIDEO_CHUNK_BYTES - 1)),
            _ => start.saturating_add(GOOGLEVIDEO_CHUNK_BYTES - 1),
        };

        if let Some(known_total) = target.content_length {
            if known_total > 0 {
                chunk_end = chunk_end.min(known_total - 1);
            }
        }

        let range_value = format!("bytes={start}-{chunk_end}");
        let resp = match send_upstream_with_retry(client, &target, Some(&range_value)).await {
            Ok(r) => r,
            Err(status) => return (status, "Upstream audio stream unavailable").into_response(),
        };

        let upstream_content_type = resp
            .headers()
            .get("content-type")
            .and_then(|v| v.to_str().ok())
            .map(|s| s.to_string())
            .unwrap_or_else(|| target.mime_type.clone());

        let upstream_content_range = resp
            .headers()
            .get("content-range")
            .and_then(|v| v.to_str().ok())
            .map(|s| s.to_string());

        let bytes = match resp.bytes().await {
            Ok(b) => b,
            Err(_) => return (StatusCode::BAD_GATEWAY, "Failed reading audio chunk").into_response(),
        };

        if bytes.is_empty() {
            return (StatusCode::BAD_GATEWAY, "Empty audio chunk").into_response();
        }

        let actual_end = start.saturating_add(bytes.len() as u64).saturating_sub(1);
        let parsed_total = upstream_content_range
            .as_deref()
            .and_then(parse_total_from_content_range)
            .and_then(|(_, _, total)| total)
            .or(target.content_length);

        let content_range_header = match parsed_total {
            Some(total) => format!("bytes {start}-{actual_end}/{total}"),
            None => format!("bytes {start}-{actual_end}/*"),
        };

        return Response::builder()
            .status(StatusCode::PARTIAL_CONTENT)
            .header("Content-Type", upstream_content_type)
            .header("Accept-Ranges", "bytes")
            .header("Content-Range", content_range_header)
            .header("Content-Length", bytes.len().to_string())
            .header("Access-Control-Allow-Origin", "*")
            .header("Cache-Control", "no-store")
            .body(Body::from(bytes))
            .unwrap_or_else(|_| StatusCode::INTERNAL_SERVER_ERROR.into_response());
    }

    // Non-googlevideo stream (Piped, Invidious relay, JioSaavn CDN)
    let raw_range = headers
        .get("range")
        .and_then(|v| v.to_str().ok())
        .map(|s| s.to_string());

    let resp = match send_upstream_with_retry(client, &target, raw_range.as_deref()).await {
        Ok(r) => r,
        Err(status) => return (status, "Upstream audio stream unavailable").into_response(),
    };

    let upstream_status = StatusCode::from_u16(resp.status().as_u16()).unwrap_or(StatusCode::OK);
    let upstream_content_type = resp
        .headers()
        .get("content-type")
        .and_then(|v| v.to_str().ok())
        .map(|s| s.to_string())
        .unwrap_or_else(|| target.mime_type.clone());
    let upstream_content_length = resp
        .headers()
        .get("content-length")
        .and_then(|v| v.to_str().ok())
        .map(|s| s.to_string());
    let upstream_content_range = resp
        .headers()
        .get("content-range")
        .and_then(|v| v.to_str().ok())
        .map(|s| s.to_string());

    let mut builder = Response::builder()
        .status(upstream_status)
        .header("Content-Type", upstream_content_type)
        .header("Accept-Ranges", "bytes")
        .header("Access-Control-Allow-Origin", "*")
        .header("Cache-Control", "no-store");

    if let Some(len) = upstream_content_length {
        builder = builder.header("Content-Length", len);
    }
    if let Some(cr) = upstream_content_range {
        builder = builder.header("Content-Range", cr);
    }

    builder
        .body(Body::from_stream(resp.bytes_stream()))
        .unwrap_or_else(|_| StatusCode::INTERNAL_SERVER_ERROR.into_response())
}
