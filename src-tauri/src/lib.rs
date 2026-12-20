mod audio_resolver;
mod stream_proxy;

use std::io;
use std::sync::atomic::{AtomicBool, Ordering};
use tauri::{AppHandle, Emitter, Manager, PhysicalPosition, WindowEvent};

static LAST_MAIN_MINIMIZED: AtomicBool = AtomicBool::new(false);

fn position_notch_top_center(app: &AppHandle) {
    if let Some(notch) = app.get_webview_window("notch") {
        let monitor_opt = notch
            .current_monitor()
            .ok()
            .flatten()
            .or_else(|| app.primary_monitor().ok().flatten());
        if let Some(monitor) = monitor_opt {
            let screen_size = monitor.size();
            let screen_pos = monitor.position();
            let win_width = notch.outer_size().map(|s| s.width).unwrap_or(440);
            let x = screen_pos.x + ((screen_size.width as i32 - win_width as i32) / 2);
            let y = screen_pos.y + 8;
            let _ = notch.set_position(PhysicalPosition::new(x, y));
        }
    }
}

#[tauri::command]
fn set_top_notch_window(app: AppHandle, enabled: bool) -> Result<(), String> {
    if let Some(notch) = app.get_webview_window("notch") {
        if enabled {
            position_notch_top_center(&app);
            let _ = notch.set_always_on_top(true);
            notch.show().map_err(|e| e.to_string())?;
        } else {
            notch.hide().map_err(|e| e.to_string())?;
        }
    }
    Ok(())
}

#[tauri::command]
fn set_notch_visible(app: AppHandle, visible: bool) -> Result<(), String> {
    set_top_notch_window(app, visible)
}

#[tauri::command]
fn set_notch_click_through(app: AppHandle, ignore: bool) -> Result<(), String> {
    if let Some(notch) = app.get_webview_window("notch") {
        notch
            .set_ignore_cursor_events(ignore)
            .map_err(|e| e.to_string())?;
    }
    Ok(())
}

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

            position_notch_top_center(app.handle());

            #[cfg(target_os = "windows")]
            if let Some(window) = app.get_webview_window("main") {
                if window_vibrancy::apply_mica(&window, Some(true)).is_err() {
                    let _ = window_vibrancy::apply_acrylic(&window, Some((18, 18, 22, 180)));
                }
            }

            Ok(())
        })
        .on_window_event(|window, event| {
            if window.label() != "main" {
                return;
            }
            match event {
                WindowEvent::Resized(_) | WindowEvent::Focused(_) => {
                    if let Ok(minimized) = window.is_minimized() {
                        if LAST_MAIN_MINIMIZED.swap(minimized, Ordering::Relaxed) != minimized {
                            let _ = window.app_handle().emit("nocty:main-minimized", minimized);
                        }
                    }
                }
                WindowEvent::Destroyed => {
                    if let Some(notch) = window.app_handle().get_webview_window("notch") {
                        let _ = notch.close();
                    }
                }
                _ => {}
            }
        })
        .invoke_handler(tauri::generate_handler![
            audio_resolver::search_catalog,
            audio_resolver::resolve_full_stream,
            audio_resolver::search_official_mv,
            set_top_notch_window,
            set_notch_visible,
            set_notch_click_through,
        ])
        .run(tauri::generate_context!())
        .expect("error while running NOCTY Desktop");
}
