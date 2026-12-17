//! Furis manager (Tauri v2 + React). This process is the tray UI and the
//! IPC client. Wayland and the GPU stay in the separate daemon process,
//! reached over the existing named-pipe client.

mod client;
mod commands;
mod glass;
mod gnome;
mod import_url;
mod persist;
mod safemode;
mod store;
mod supervisor;
mod update;

use std::sync::Arc;
use std::sync::atomic::{AtomicBool, Ordering};

use client::DaemonClient;
use iris_core::MonitorTarget;
use tauri::menu::{Menu, MenuItem, PredefinedMenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{Emitter, Manager, RunEvent, WindowEvent};

/// Safe Mode is set when the daemon crashes 3 times in 60 seconds. It stops
/// the restart loop until the user presses "Try again".
pub struct SafeMode(pub Arc<AtomicBool>);

#[tauri::command]
fn safe_mode_status(state: tauri::State<'_, SafeMode>) -> bool {
    state.0.load(Ordering::SeqCst)
}

#[tauri::command]
async fn retry_safe_mode(
    state: tauri::State<'_, SafeMode>,
    client: tauri::State<'_, DaemonClient>,
) -> Result<(), String> {
    let _ = safemode::clear();
    state.0.store(false, Ordering::SeqCst);
    supervisor::ensure_running(&client)
        .await
        .map_err(|err| err.to_string())
}

/// The window can be destroyed and rebuilt from the tray; the daemon keeps
/// playing in its own process.
#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let client = DaemonClient::local();
    let quitting = Arc::new(AtomicBool::new(false));
    let quitting_for_run = Arc::clone(&quitting);
    let safe_mode = Arc::new(AtomicBool::new(safemode::is_active()));
    let muted = Arc::new(AtomicBool::new(false));

    let conn = match store::open_store(&store::db_path()) {
        Ok(conn) => conn,
        Err(err) => {
            eprintln!("furis: database: {err}");
            std::process::exit(1);
        }
    };

    // One source of truth for mute: the settings row the manager UI edits.
    muted.store(
        store::load_settings_blocking(&conn)
            .map(|settings| settings.muted)
            .unwrap_or(false),
        Ordering::SeqCst,
    );

    let app = tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init())
        .manage(client.clone())
        .manage(SafeMode(Arc::clone(&safe_mode)))
        .manage(persist::StoreState(std::sync::Mutex::new(conn)))
        .invoke_handler(tauri::generate_handler![
            commands::get_system_monitors,
            commands::get_wallpaper_status,
            commands::apply_wallpaper_command,
            commands::clear_wallpaper_command,
            commands::set_paused_command,
            commands::set_audio_command,
            commands::inspect_wallpaper_package,
            commands::list_library,
            commands::default_library_path,
            commands::library_thumbnails,
            commands::ensure_daemon,
            commands::shutdown_daemon,
            commands::set_pointer_command,
            commands::get_telemetry_command,
            commands::autostart_status,
            commands::set_autostart,
            commands::daemon_log_dir,
            commands::set_playlist_command,
            commands::advance_playlist_command,
            commands::get_playlist_command,
            gnome::gnome_extension_status,
            gnome::install_gnome_extension,
            import_url::import_media_url,
            commands::check_latest_release,
            commands::allow_media_path,
            persist::load_manager_state,
            persist::save_settings_cmd,
            persist::save_collections_cmd,
            persist::import_legacy_settings,
            glass::set_window_glass,
            safe_mode_status,
            retry_safe_mode,
            commands::import_media_files,
            commands::workshop_catalog,
            commands::workshop_install,
            commands::workshop_installed,
            commands::workshop_uninstall,
            update::install_update,
        ])
        .setup(move |app| {
            // Static asset scope covers Pictures/Video; also allow the
            // library folder saved from last run so previews work before
            // the library view mounts and calls allow_media_path.
            commands::allow_saved_library(app.handle());
            commands::ensure_autostart_once();
            commands::ensure_autostart_current();
            install_tray(app, client, quitting, safe_mode, muted)?;
            Ok(())
        })
        .build(tauri::generate_context!());

    let app = match app {
        Ok(app) => app,
        Err(err) => {
            eprintln!("furis: {err}");
            std::process::exit(1);
        }
    };

    app.run(move |app, event| match event {
        RunEvent::ExitRequested { api, code, .. } => {
            // A programmatic exit (the updater calls app.exit after starting
            // the installer) carries a code and must go through. Only a
            // user-requested exit is turned into "stay in the tray".
            if code.is_none() && !quitting_for_run.load(Ordering::SeqCst) {
                api.prevent_exit();
            }
        }
        RunEvent::WindowEvent { event, .. } => {
            if let WindowEvent::CloseRequested { api, .. } = event {
                // Closing the window keeps the manager in the tray. Destroying
                // the window frees every WebView2 process; "Open Manager"
                // builds the window again with the same look.
                api.prevent_close();
                if let Some(window) = app.get_webview_window("main") {
                    let _ = window.destroy();
                }
            }
        }
        _ => {}
    });
}

fn install_tray(
    app: &mut tauri::App,
    client: DaemonClient,
    quitting: Arc<AtomicBool>,
    safe_mode: Arc<AtomicBool>,
    muted: Arc<AtomicBool>,
) -> tauri::Result<()> {
    let status = MenuItem::with_id(app, "status", "Furis: Starting", false, None::<&str>)?;
    let pause = MenuItem::with_id(app, "pause-all", "Pause All", true, None::<&str>)?;
    let resume = MenuItem::with_id(app, "resume-all", "Resume All", true, None::<&str>)?;
    let next = MenuItem::with_id(app, "next-wallpaper", "Next Wallpaper", true, None::<&str>)?;
    let muted_now = muted.load(Ordering::SeqCst);
    let mute = MenuItem::with_id(
        app,
        "mute-toggle",
        mute_label(muted_now),
        true,
        None::<&str>,
    )?;
    let open = MenuItem::with_id(app, "open", "Open Manager", true, None::<&str>)?;
    let stop = MenuItem::with_id(app, "stop-wallpaper", "Stop Wallpaper", true, None::<&str>)?;
    let quit = MenuItem::with_id(app, "quit", "Quit Manager", true, None::<&str>)?;
    let separator = PredefinedMenuItem::separator(app)?;
    let menu = Menu::with_items(
        app,
        &[
            &status, &separator, &pause, &resume, &next, &mute, &open, &stop, &quit,
        ],
    )?;

    let menu_client = client.clone();
    let menu_quitting = Arc::clone(&quitting);
    let menu_muted = Arc::clone(&muted);
    let mute_item = mute.clone();
    let mute_loop_item = mute_item.clone();
    let loop_muted = Arc::clone(&muted);
    let mut builder = TrayIconBuilder::with_id("iris")
        .menu(&menu)
        .tooltip("Furis")
        .on_menu_event(move |app, event| match event.id.as_ref() {
            "pause-all" => {
                let client = menu_client.clone();
                tauri::async_runtime::spawn(async move {
                    if let Err(err) = client.pause(MonitorTarget::All).await {
                        tracing::warn!("pause all: {err}");
                    }
                });
            }
            "resume-all" => {
                let client = menu_client.clone();
                tauri::async_runtime::spawn(async move {
                    if let Err(err) = client.resume(MonitorTarget::All).await {
                        tracing::warn!("resume all: {err}");
                    }
                });
            }
            "next-wallpaper" => {
                let client = menu_client.clone();
                tauri::async_runtime::spawn(async move {
                    if let Err(err) = client.advance_playlist().await {
                        tracing::warn!("next wallpaper: {err}");
                    }
                });
            }
            "mute-toggle" => {
                // The settings row is the one source of truth: the UI may have
                // changed mute since the tray last read it. Toggle from the
                // stored value, not from the cached menu flag.
                let next = match app.try_state::<persist::StoreState>() {
                    Some(state) => match state.0.lock() {
                        Ok(conn) => match store::load_settings_blocking(&conn) {
                            Ok(mut settings) => {
                                let next = !settings.muted;
                                settings.muted = next;
                                let _ = store::save_settings_blocking(&conn, &settings);
                                let _ = store::save_volume_state(&conn, settings.volume, next);
                                next
                            }
                            Err(err) => {
                                tracing::warn!("mute toggle: load settings: {err}");
                                !menu_muted.load(Ordering::SeqCst)
                            }
                        },
                        Err(_) => !menu_muted.load(Ordering::SeqCst),
                    },
                    None => !menu_muted.load(Ordering::SeqCst),
                };
                menu_muted.store(next, Ordering::SeqCst);
                let _ = mute_item.set_text(mute_label(next));
                // Let an open manager window show the new mute state.
                let _ = app.emit("furis://settings-changed", ());
                let client = menu_client.clone();
                tauri::async_runtime::spawn(async move {
                    if let Err(err) = client.set_audio(None, Some(next), None).await {
                        tracing::warn!("mute toggle: {err}");
                    }
                });
            }
            "open" => show_main(app),
            "stop-wallpaper" => {
                let client = menu_client.clone();
                tauri::async_runtime::spawn(async move {
                    if let Err(err) = client.clear_wallpaper(MonitorTarget::All).await {
                        tracing::warn!("stop wallpaper: {err}");
                    }
                });
            }
            "quit" => {
                menu_quitting.store(true, Ordering::SeqCst);
                app.exit(0);
            }
            _ => {}
        })
        .on_tray_icon_event(|tray, event| {
            // Left click on the tray icon opens (or rebuilds) the manager.
            if let TrayIconEvent::Click {
                button: MouseButton::Left,
                button_state: MouseButtonState::Up,
                ..
            } = event
            {
                show_main(tray.app_handle());
            }
        });
    if let Some(icon) = app.default_window_icon() {
        builder = builder.icon(icon.clone());
    }
    let tray = builder.build(app)?;
    app.manage(tray);

    let status_boot = status.clone();
    let client_boot = client.clone();
    let safe_boot = Arc::clone(&safe_mode);
    tauri::async_runtime::spawn(async move {
        if safe_boot.load(Ordering::SeqCst) {
            let _ =
                status_boot.set_text("Furis: Safe Mode — desktop wallpaper restored".to_owned());
            return;
        }
        match supervisor::ensure_running(&client_boot).await {
            Ok(()) => {
                if let Ok(monitors) = client_boot.list_monitors().await {
                    let _ = status_boot.set_text(running_label(monitors.len()));
                }
            }
            Err(err) => {
                tracing::warn!("{err}");
                let _ = status_boot.set_text(menu_label(&err.to_string()));
            }
        }
    });

    let status_loop = status.clone();
    let client_loop = client.clone();
    let loop_quitting = Arc::clone(&quitting);
    let loop_safe = Arc::clone(&safe_mode);
    let app_loop = app.handle().clone();
    let mute_loop_flag = loop_muted;
    tauri::async_runtime::spawn(async move {
        loop {
            if loop_quitting.load(Ordering::SeqCst) {
                break;
            }
            // Keep the tray mute label in step with mute changes made in the
            // manager window (they save straight to the settings row).
            if let Some(state) = app_loop.try_state::<persist::StoreState>() {
                if let Ok(conn) = state.0.lock() {
                    if let Ok(settings) = store::load_settings_blocking(&conn) {
                        if mute_loop_flag.swap(settings.muted, Ordering::SeqCst) != settings.muted {
                            let _ = mute_loop_item.set_text(mute_label(settings.muted));
                        }
                    }
                }
            }
            let text = if loop_safe.load(Ordering::SeqCst) {
                "Furis: Safe Mode — desktop wallpaper restored".to_owned()
            } else {
                match client_loop.list_monitors().await {
                    Ok(monitors) => running_label(monitors.len()),
                    Err(err) => {
                        tracing::debug!("tray status: {err}");
                        "Furis: Daemon offline".to_owned()
                    }
                }
            };
            if status_loop.set_text(text).is_err() {
                break;
            }
            tokio::time::sleep(std::time::Duration::from_secs(2)).await;
        }
    });

    let watch_client = client.clone();
    let watch_quitting = Arc::clone(&quitting);
    let watch_safe = Arc::clone(&safe_mode);
    tauri::async_runtime::spawn(async move {
        // Failed health checks in the last minute. A daemon that dies before
        // ever answering must count too, otherwise Safe Mode never engages
        // and the watchdog respawns it forever.
        let mut failures: Vec<std::time::Instant> = Vec::new();
        loop {
            if watch_quitting.load(Ordering::SeqCst) {
                break;
            }
            tokio::time::sleep(std::time::Duration::from_secs(2)).await;
            if watch_quitting.load(Ordering::SeqCst) {
                break;
            }
            if watch_safe.load(Ordering::SeqCst) {
                continue;
            }
            if watch_client.ping_exe().await.is_ok() {
                failures.clear();
                continue;
            }
            let now = std::time::Instant::now();
            failures.push(now);
            failures.retain(|at| now.duration_since(*at) <= std::time::Duration::from_secs(60));
            if failures.len() >= 3 {
                watch_safe.store(true, Ordering::SeqCst);
                let last = last_wallpaper_name();
                let _ = safemode::activate(&last);
                let restored = restore_original_wallpaper();
                tracing::error!(
                    "safe mode: daemon stopped 3 times in 60 s. Last wallpaper: {last}. Desktop restored: {restored}"
                );
                continue;
            }
            match supervisor::ensure_running(&watch_client).await {
                Ok(()) => {}
                Err(err) => tracing::warn!("watchdog restart failed: {err}"),
            }
        }
    });
    Ok(())
}

fn show_main<R: tauri::Runtime>(app: &tauri::AppHandle<R>) {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.show();
        let _ = window.unminimize();
        let _ = window.set_focus();
        return;
    }
    let built =
        tauri::WebviewWindowBuilder::new(app, "main", tauri::WebviewUrl::App("index.html".into()))
            .title("Furis")
            .inner_size(1120.0, 640.0)
            .min_inner_size(880.0, 600.0)
            .center()
            .decorations(false)
            .transparent(true)
            .shadow(true)
            .build();
    if let Err(err) = built {
        tracing::warn!("open manager window: {err}");
    }
}

/// File name of the wallpaper that was active before the crash loop.
fn last_wallpaper_name() -> String {
    let Ok(raw) = std::fs::read_to_string(iris_core::state_dir().join("active-wallpaper.json"))
    else {
        return "unknown".to_owned();
    };
    let Ok(value) = serde_json::from_str::<serde_json::Value>(&raw) else {
        return "unknown".to_owned();
    };
    let pick = |key: &str| value.get(key).and_then(|v| v.as_str()).map(str::to_owned);
    let source = pick("source")
        .or_else(|| pick("path"))
        .or_else(|| pick("id"))
        .or_else(|| {
            raw.split('"')
                .find(|part| {
                    [".mp4", ".webm", ".gif", ".png", ".jpg", ".jpeg", ".webp"]
                        .iter()
                        .any(|ext| part.to_ascii_lowercase().ends_with(ext))
                })
                .map(str::to_owned)
        })
        .unwrap_or_else(|| "unknown".to_owned());
    std::path::Path::new(&source)
        .file_name()
        .map(|name| name.to_string_lossy().into_owned())
        .unwrap_or(source)
}

/// Put the Windows desktop wallpaper back to the file saved before Furis
/// changed it.
fn restore_original_wallpaper() -> bool {
    let Ok(raw) = std::fs::read_to_string(iris_core::state_dir().join("original-wallpaper.txt"))
    else {
        return false;
    };
    let path = raw.trim();
    if path.is_empty() {
        return false;
    }
    #[cfg(windows)]
    {
        iris_backend_windows::set_desktop_wallpaper(path).is_ok()
    }
    #[cfg(not(windows))]
    {
        let _ = path;
        false
    }
}

fn mute_label(muted: bool) -> &'static str {
    if muted {
        "Unmute Wallpaper Audio"
    } else {
        "Mute Wallpaper Audio"
    }
}

fn running_label(count: usize) -> String {
    if count == 1 {
        "Furis: Running (1 screen)".to_owned()
    } else {
        format!("Furis: Running ({count} screens)")
    }
}

fn menu_label(text: &str) -> String {
    let escaped = text.replace('&', "&&");
    let mut chars = escaped.chars();
    let clipped: String = chars.by_ref().take(80).collect();
    if chars.next().is_some() {
        format!("{clipped}…")
    } else {
        clipped
    }
}
