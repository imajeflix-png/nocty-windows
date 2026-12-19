mod audio_resolver;
mod stream_proxy;

use std::io;
use tauri::Manager;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_fs::init())
        .setup(|app| {
            let proxy_state =
                tauri::async_runtime::block_on(stream_proxy::StreamProxyState::start())
                    .map_err(|err| io::Error::new(io::ErrorKind::Other, err))?;

            let resolver_state = audio_resolver::AudioResolverState::new()
                .map_err(|err| io::Error::new(io::ErrorKind::Other, err))?;

            app.manage(proxy_state);
            app.manage(resolver_state);

            #[cfg(target_os = "windows")]
            if let Some(window) = app.get_webview_window("main") {
                if window_vibrancy::apply_mica(&window, Some(true)).is_err() {
                    let _ = window_vibrancy::apply_acrylic(&window, Some((18, 18, 22, 180)));
                }
            }

            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            audio_resolver::search_catalog,
            audio_resolver::resolve_full_stream,
        ])
        .run(tauri::generate_context!())
        .expect("error while running NOCTY Desktop");
}
