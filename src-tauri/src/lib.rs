mod capture;
mod clipboard;
mod hotkey;
mod models;
mod ocr;
mod privacy;
mod ring_buffer;
mod storage;

use std::path::PathBuf;
use std::sync::Mutex;
use std::thread;
use std::time::Duration;

use tauri::{
    menu::{Menu, MenuItem},
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
    AppHandle, Emitter, Manager, State, WebviewUrl, WebviewWindowBuilder,
};

#[cfg(desktop)]
use tauri_plugin_global_shortcut::{GlobalShortcutExt, ShortcutState};

use capture::{capture_monitor_raw, capture_window_png, crop_freeform_polygon, crop_rgba, pending_capture_dto, rgba_to_png, RawCapture};
use models::{
    AppSettings, BufferStats, CaptureMode, CropRect, HotkeyCheckResult, ImageFormat, MonitorInfo,
    OcrResult, PendingCapture, Point2D, SnipFull, SnipMeta, TesseractStatus, WindowInfo,
};
use ring_buffer::{classify_ocr_tag, SnipRingBuffer};

pub struct AppState {
    pub buffer: Mutex<SnipRingBuffer>,
    pub settings: Mutex<AppSettings>,
    pub pending_capture: Mutex<Option<RawCapture>>,
    pub active_snip_id: Mutex<Option<String>>,
    pub registered_hotkey: Mutex<Option<String>>,
}

impl AppState {
    fn new(settings: AppSettings) -> Self {
        let buffer = SnipRingBuffer::new(settings.max_history_items, settings.max_ram_mb);
        Self {
            buffer: Mutex::new(buffer),
            settings: Mutex::new(settings),
            pending_capture: Mutex::new(None),
            active_snip_id: Mutex::new(None),
            registered_hotkey: Mutex::new(None),
        }
    }
}

fn show_main_window(app: &AppHandle) {
    if let Some(win) = app.get_webview_window("main") {
        let _ = win.show();
        let _ = win.unminimize();
        let _ = win.set_focus();
    }
}

fn close_window_if_open(app: &AppHandle, label: &str) {
    if let Some(win) = app.get_webview_window(label) {
        let _ = win.close();
    }
}

fn open_capture_overlay(app: &AppHandle, raw: &RawCapture) -> Result<(), String> {
    close_window_if_open(app, "radial");
    close_window_if_open(app, "capture");

    let logical_w = (raw.monitor.width as f64) / (raw.monitor.scale_factor.max(1.0) as f64);
    let logical_h = (raw.monitor.height as f64) / (raw.monitor.scale_factor.max(1.0) as f64);
    let logical_x = (raw.monitor.x as f64) / (raw.monitor.scale_factor.max(1.0) as f64);
    let logical_y = (raw.monitor.y as f64) / (raw.monitor.scale_factor.max(1.0) as f64);

    WebviewWindowBuilder::new(
        app,
        "capture",
        WebviewUrl::App("index.html?view=capture".into()),
    )
    .title("SnapLens Capture")
    .decorations(false)
    .transparent(true)
    .always_on_top(true)
    .skip_taskbar(true)
    .resizable(false)
    .position(logical_x, logical_y)
    .inner_size(logical_w, logical_h)
    .focused(true)
    .build()
    .map_err(|e| format!("Failed to open capture overlay: {}", e))?;

    Ok(())
}

fn open_radial_menu(app: &AppHandle, snip_id: &str) -> Result<(), String> {
    close_window_if_open(app, "radial");

    let url = format!("index.html?view=radial&id={}", snip_id);
    WebviewWindowBuilder::new(app, "radial", WebviewUrl::App(url.into()))
        .title("SnapLens Menu")
        .decorations(false)
        .transparent(true)
        .always_on_top(true)
        .skip_taskbar(true)
        .resizable(false)
        .inner_size(400.0, 400.0)
        .center()
        .focused(true)
        .build()
        .map_err(|e| format!("Failed to open radial menu: {}", e))?;

    Ok(())
}

fn trigger_capture_flow(
    app: &AppHandle,
    mode: CaptureMode,
    delay_seconds: u32,
    monitor_id: Option<u32>,
) -> Result<(), String> {
    // Hide main window briefly so it doesn't photobomb the snip
    let main_was_visible = app
        .get_webview_window("main")
        .and_then(|w| w.is_visible().ok())
        .unwrap_or(false);
    if main_was_visible {
        if let Some(w) = app.get_webview_window("main") {
            let _ = w.hide();
        }
    }

    if delay_seconds > 0 {
        let _ = app.emit("capture-delay-started", delay_seconds);
        thread::sleep(Duration::from_secs(delay_seconds as u64));
    } else {
        // Brief pause allows compositor to finish hiding the main window
        thread::sleep(Duration::from_millis(160));
    }

    let raw = match capture_monitor_raw(mode, monitor_id) {
        Ok(r) => r,
        Err(e) => {
            if main_was_visible {
                show_main_window(app);
            }
            return Err(e);
        }
    };

    // Fullscreen commits immediately into RAM ring buffer!
    if mode == CaptureMode::Fullscreen {
        let png = rgba_to_png(&raw.image)?;
        let (w, h) = (raw.image.width(), raw.image.height());
        let state = app.state::<AppState>();
        let (meta, settings) = {
            let mut rb = state.buffer.lock().map_err(|_| "Buffer lock poisoned")?;
            let mut meta = rb.push_png(png.clone(), w, h, CaptureMode::Fullscreen, Some("Fullscreen".into()));
            let settings = state.settings.lock().map_err(|_| "Settings lock poisoned")?.clone();
            if settings.auto_save_enabled {
                if let Ok(path) = storage::auto_save_snip(&png, &meta.tag, &settings) {
                    if let Some(updated) = rb.set_saved_path(&meta.id, path) {
                        meta = updated;
                    }
                }
            }
            (meta, settings)
        };
        if settings.auto_copy {
            let _ = clipboard::copy_png_bytes(&png);
        }
        *state.active_snip_id.lock().map_err(|_| "State lock poisoned")? = Some(meta.id.clone());
        let _ = app.emit("history-updated", &meta);
        route_after_capture(app, &meta.id, settings.after_capture);
        return Ok(());
    }

    {
        let state = app.state::<AppState>();
        *state.pending_capture.lock().map_err(|_| "Capture lock poisoned")? = Some(raw);
    }

    let state = app.state::<AppState>();
    let pending = state.pending_capture.lock().map_err(|_| "Capture lock poisoned")?;
    if let Some(ref r) = *pending {
        open_capture_overlay(app, r)?;
    }
    Ok(())
}

fn route_after_capture(app: &AppHandle, snip_id: &str, action: models::AfterCaptureAction) {
    match action {
        models::AfterCaptureAction::Donut => {
            let _ = open_radial_menu(app, snip_id);
        }
        models::AfterCaptureAction::Editor => {
            show_main_window(app);
            let _ = app.emit("open-editor", snip_id.to_string());
        }
        models::AfterCaptureAction::History => {
            show_main_window(app);
            let _ = app.emit("focus-history", snip_id.to_string());
        }
    }
}

#[cfg(desktop)]
fn register_app_hotkey(app: &AppHandle, shortcut_str: &str) -> Result<String, String> {
    let check = hotkey::validate_hotkey(shortcut_str);
    if !check.valid {
        return Err(check.error.unwrap_or_else(|| "Invalid hotkey.".to_string()));
    }
    let plugin_str = hotkey::to_plugin_shortcut(&check.normalized);
    let gs = app.global_shortcut();

    let state = app.state::<AppState>();
    if let Some(prev) = state.registered_hotkey.lock().ok().and_then(|mut g| g.take()) {
        let _ = gs.unregister(prev.as_str());
    }

    gs.register(plugin_str.as_str())
        .map_err(|e| format!("Could not register '{}': {}", check.normalized, e))?;

    if let Ok(mut guard) = state.registered_hotkey.lock() {
        *guard = Some(plugin_str);
    }
    Ok(check.normalized)
}

// -----------------------------------------------------------------------------
// Tauri Commands
// -----------------------------------------------------------------------------

#[tauri::command]
fn get_settings(state: State<'_, AppState>) -> Result<AppSettings, String> {
    Ok(state.settings.lock().map_err(|_| "Lock error")?.clone())
}

#[tauri::command]
fn update_settings(
    app: AppHandle,
    state: State<'_, AppState>,
    new_settings: AppSettings,
) -> Result<AppSettings, String> {
    let prev_hotkey = state.settings.lock().map_err(|_| "Lock error")?.hotkey.clone();
    let mut sanitized = new_settings;
    sanitized.max_history_items = sanitized.max_history_items.clamp(1, 50);
    sanitized.max_ram_mb = sanitized.max_ram_mb.clamp(32, 1024);

    #[cfg(desktop)]
    if sanitized.hotkey != prev_hotkey {
        let normalized = register_app_hotkey(&app, &sanitized.hotkey)?;
        sanitized.hotkey = normalized;
    }

    storage::save_settings(&sanitized)?;
    state
        .buffer
        .lock()
        .map_err(|_| "Lock error")?
        .set_limits(sanitized.max_history_items, sanitized.max_ram_mb);
    *state.settings.lock().map_err(|_| "Lock error")? = sanitized.clone();

    let _ = app.emit("settings-updated", &sanitized);
    Ok(sanitized)
}

#[tauri::command]
fn check_hotkey(shortcut: String) -> HotkeyCheckResult {
    hotkey::validate_hotkey(&shortcut)
}

#[tauri::command]
fn list_monitors() -> Result<Vec<MonitorInfo>, String> {
    capture::list_monitors()
}

#[tauri::command]
fn list_windows() -> Result<Vec<WindowInfo>, String> {
    capture::list_windows()
}

#[tauri::command]
fn start_capture(
    app: AppHandle,
    mode: CaptureMode,
    delay_seconds: Option<u32>,
    monitor_id: Option<u32>,
) -> Result<(), String> {
    let delay = delay_seconds.unwrap_or(0).min(15);
    let app_clone = app.clone();
    thread::spawn(move || {
        if let Err(e) = trigger_capture_flow(&app_clone, mode, delay, monitor_id) {
            let _ = app_clone.emit("capture-error", e);
        }
    });
    Ok(())
}

#[tauri::command]
fn get_pending_capture(state: State<'_, AppState>) -> Result<Option<PendingCapture>, String> {
    let guard = state.pending_capture.lock().map_err(|_| "Lock error")?;
    match &*guard {
        Some(raw) => Ok(Some(pending_capture_dto(raw)?)),
        None => Ok(None),
    }
}

#[tauri::command]
fn cancel_capture(app: AppHandle, state: State<'_, AppState>) -> Result<(), String> {
    *state.pending_capture.lock().map_err(|_| "Lock error")? = None;
    close_window_if_open(&app, "capture");
    show_main_window(&app);
    Ok(())
}

fn finalize_snip(
    app: &AppHandle,
    state: &State<'_, AppState>,
    png: Vec<u8>,
    width: u32,
    height: u32,
    mode: CaptureMode,
    tag: Option<String>,
) -> Result<SnipMeta, String> {
    let (mut meta, settings) = {
        let mut rb = state.buffer.lock().map_err(|_| "Lock error")?;
        let meta = rb.push_png(png.clone(), width, height, mode, tag);
        let settings = state.settings.lock().map_err(|_| "Lock error")?.clone();
        (meta, settings)
    };

    if settings.auto_save_enabled {
        if let Ok(path) = storage::auto_save_snip(&png, &meta.tag, &settings) {
            if let Some(updated) = state
                .buffer
                .lock()
                .map_err(|_| "Lock error")?
                .set_saved_path(&meta.id, path)
            {
                meta = updated;
            }
        }
    }

    if settings.auto_copy {
        let _ = clipboard::copy_png_bytes(&png);
    }

    *state.pending_capture.lock().map_err(|_| "Lock error")? = None;
    *state.active_snip_id.lock().map_err(|_| "Lock error")? = Some(meta.id.clone());
    close_window_if_open(app, "capture");

    let _ = app.emit("history-updated", &meta);
    route_after_capture(app, &meta.id, settings.after_capture);
    Ok(meta)
}

#[tauri::command]
fn commit_region_capture(
    app: AppHandle,
    state: State<'_, AppState>,
    rect: CropRect,
) -> Result<SnipMeta, String> {
    let (img, mode) = {
        let guard = state.pending_capture.lock().map_err(|_| "Lock error")?;
        let raw = guard.as_ref().ok_or_else(|| "No pending capture active.".to_string())?;
        (crop_rgba(&raw.image, &rect)?, raw.mode)
    };
    let (w, h) = (img.width(), img.height());
    let png = rgba_to_png(&img)?;
    finalize_snip(&app, &state, png, w, h, mode, Some("Region".into()))
}

#[tauri::command]
fn commit_freeform_capture(
    app: AppHandle,
    state: State<'_, AppState>,
    points: Vec<Point2D>,
) -> Result<SnipMeta, String> {
    let img = {
        let guard = state.pending_capture.lock().map_err(|_| "Lock error")?;
        let raw = guard.as_ref().ok_or_else(|| "No pending capture active.".to_string())?;
        crop_freeform_polygon(&raw.image, &points)?
    };
    let (w, h) = (img.width(), img.height());
    let png = rgba_to_png(&img)?;
    finalize_snip(&app, &state, png, w, h, CaptureMode::Freeform, Some("Freeform".into()))
}

#[tauri::command]
fn commit_window_capture(
    app: AppHandle,
    state: State<'_, AppState>,
    window_id: u32,
    fallback_rect: Option<CropRect>,
) -> Result<SnipMeta, String> {
    let (png, w, h) = match capture_window_png(window_id) {
        Ok(res) => res,
        Err(_) => {
            // Fall back to cropping from the frozen monitor frame
            let rect = fallback_rect.ok_or_else(|| "Could not capture target window.".to_string())?;
            let guard = state.pending_capture.lock().map_err(|_| "Lock error")?;
            let raw = guard.as_ref().ok_or_else(|| "No pending capture active.".to_string())?;
            let cropped = crop_rgba(&raw.image, &rect)?;
            let dims = (cropped.width(), cropped.height());
            (rgba_to_png(&cropped)?, dims.0, dims.1)
        }
    };
    finalize_snip(&app, &state, png, w, h, CaptureMode::Window, Some("Window".into()))
}

#[tauri::command]
fn list_history(state: State<'_, AppState>) -> Result<Vec<SnipMeta>, String> {
    Ok(state.buffer.lock().map_err(|_| "Lock error")?.list_meta())
}

#[tauri::command]
fn get_snip(state: State<'_, AppState>, id: String) -> Result<SnipFull, String> {
    state
        .buffer
        .lock()
        .map_err(|_| "Lock error")?
        .get_full(&id)
        .ok_or_else(|| "Snip no longer in RAM buffer.".to_string())
}

#[tauri::command]
fn get_buffer_stats(state: State<'_, AppState>) -> Result<BufferStats, String> {
    Ok(state.buffer.lock().map_err(|_| "Lock error")?.stats())
}

#[tauri::command]
fn update_snip_image(
    app: AppHandle,
    state: State<'_, AppState>,
    id: String,
    data_url: String,
) -> Result<SnipMeta, String> {
    let (png, w, h) = clipboard::decode_data_url_png(&data_url)?;
    let meta = state
        .buffer
        .lock()
        .map_err(|_| "Lock error")?
        .update_image(&id, png, w, h)
        .ok_or_else(|| "Snip not found in RAM buffer.".to_string())?;
    let _ = app.emit("history-updated", &meta);
    Ok(meta)
}

#[tauri::command]
fn toggle_keep_snip(
    app: AppHandle,
    state: State<'_, AppState>,
    id: String,
) -> Result<SnipMeta, String> {
    let meta = state
        .buffer
        .lock()
        .map_err(|_| "Lock error")?
        .toggle_kept(&id)
        .ok_or_else(|| "Snip not found.".to_string())?;
    let _ = app.emit("history-updated", &meta);
    Ok(meta)
}

#[tauri::command]
fn delete_snip(app: AppHandle, state: State<'_, AppState>, id: String) -> Result<(), String> {
    state.buffer.lock().map_err(|_| "Lock error")?.remove(&id);
    close_window_if_open(&app, &format!("pin-{}", id));
    let _ = app.emit("history-wiped", ());
    Ok(())
}

#[tauri::command]
fn wipe_history(
    app: AppHandle,
    state: State<'_, AppState>,
    keep_starred: bool,
) -> Result<(), String> {
    state.buffer.lock().map_err(|_| "Lock error")?.wipe_all(keep_starred);
    let _ = app.emit("history-wiped", ());
    Ok(())
}

#[tauri::command]
fn copy_snip_image(
    state: State<'_, AppState>,
    id: String,
    override_data_url: Option<String>,
) -> Result<(), String> {
    let png = if let Some(url) = override_data_url {
        clipboard::decode_data_url_png(&url)?.0
    } else {
        state
            .buffer
            .lock()
            .map_err(|_| "Lock error")?
            .get_png_bytes(&id)
            .ok_or_else(|| "Snip not found in RAM buffer.".to_string())?
    };
    clipboard::copy_png_bytes(&png)
}

#[tauri::command]
fn copy_text_to_clipboard(text: String) -> Result<(), String> {
    clipboard::copy_text(&text)
}

#[tauri::command]
fn copy_snip_both(
    state: State<'_, AppState>,
    id: String,
    ocr_text: String,
) -> Result<String, String> {
    let png = state
        .buffer
        .lock()
        .map_err(|_| "Lock error")?
        .get_png_bytes(&id)
        .ok_or_else(|| "Snip not found.".to_string())?;
    clipboard::copy_image_and_text(&png, &ocr_text)
}

#[tauri::command]
fn paste_from_clipboard(app: AppHandle, state: State<'_, AppState>) -> Result<SnipMeta, String> {
    let (png, w, h) = clipboard::read_image_as_png()?;
    let meta = state
        .buffer
        .lock()
        .map_err(|_| "Lock error")?
        .push_png(png, w, h, CaptureMode::Region, Some("Clipboard".into()));
    let _ = app.emit("history-updated", &meta);
    Ok(meta)
}

#[tauri::command]
fn save_snip_to_file(
    app: AppHandle,
    state: State<'_, AppState>,
    id: String,
    file_path: String,
    override_data_url: Option<String>,
) -> Result<SnipMeta, String> {
    let png = if let Some(url) = override_data_url {
        clipboard::decode_data_url_png(&url)?.0
    } else {
        state
            .buffer
            .lock()
            .map_err(|_| "Lock error")?
            .get_png_bytes(&id)
            .ok_or_else(|| "Snip not found.".to_string())?
    };
    let path = PathBuf::from(&file_path);
    let fallback_fmt = state
        .settings
        .lock()
        .map_err(|_| "Lock error")?
        .default_save_format;
    let fmt = storage::infer_format_from_path(&path, fallback_fmt);
    let saved = storage::save_image_to_path(&png, &path, fmt)?;
    let meta = state
        .buffer
        .lock()
        .map_err(|_| "Lock error")?
        .set_saved_path(&id, saved)
        .ok_or_else(|| "Snip not found.".to_string())?;
    let _ = app.emit("history-updated", &meta);
    Ok(meta)
}

#[tauri::command]
fn get_suggested_save_name(state: State<'_, AppState>, id: String) -> Result<String, String> {
    let settings = state.settings.lock().map_err(|_| "Lock error")?.clone();
    let tag = state
        .buffer
        .lock()
        .map_err(|_| "Lock error")?
        .get_full(&id)
        .map(|s| s.meta.tag)
        .unwrap_or_else(|| "snip".into());
    Ok(storage::suggested_filename(&tag, settings.default_save_format))
}

#[tauri::command]
fn check_tesseract(state: State<'_, AppState>) -> Result<TesseractStatus, String> {
    let path = state
        .settings
        .lock()
        .map_err(|_| "Lock error")?
        .tesseract_path
        .clone();
    Ok(ocr::check_tesseract_status(path.as_deref()))
}

#[tauri::command]
fn run_ocr(
    app: AppHandle,
    state: State<'_, AppState>,
    id: String,
    override_data_url: Option<String>,
    force_invert: Option<bool>,
) -> Result<OcrResult, String> {
    let (png, auto_invert, custom_path) = {
        let settings = state.settings.lock().map_err(|_| "Lock error")?.clone();
        let png = if let Some(url) = override_data_url {
            clipboard::decode_data_url_png(&url)?.0
        } else {
            state
                .buffer
                .lock()
                .map_err(|_| "Lock error")?
                .get_png_bytes(&id)
                .ok_or_else(|| "Snip not found in RAM buffer.".to_string())?
        };
        (
            png,
            force_invert.unwrap_or(settings.ocr_dark_mode_auto_invert),
            settings.tesseract_path,
        )
    };

    let result = ocr::run_tesseract_ocr(&png, auto_invert, custom_path.as_deref())?;
    let detected_tag = classify_ocr_tag(&result.text);

    if let Some(meta) = state
        .buffer
        .lock()
        .map_err(|_| "Lock error")?
        .set_ocr_text(&id, result.text.clone(), detected_tag)
    {
        let _ = app.emit("history-updated", &meta);
    }
    Ok(result)
}

#[tauri::command]
fn open_pin_window(app: AppHandle, state: State<'_, AppState>, id: String) -> Result<(), String> {
    let (w, h) = state
        .buffer
        .lock()
        .map_err(|_| "Lock error")?
        .get_full(&id)
        .map(|s| (s.meta.width, s.meta.height))
        .ok_or_else(|| "Snip not found in RAM buffer.".to_string())?;

    let label = format!("pin-{}", id);
    if let Some(existing) = app.get_webview_window(&label) {
        let _ = existing.show();
        let _ = existing.set_focus();
        return Ok(());
    }

    let max_dim = 640.0f64;
    let scale = (max_dim / w.max(h).max(1) as f64).min(1.0);
    let win_w = ((w as f64) * scale).max(200.0);
    let win_h = ((h as f64) * scale).max(120.0);
    let url = format!("index.html?view=pin&id={}", id);

    WebviewWindowBuilder::new(&app, label, WebviewUrl::App(url.into()))
        .title("SnapLens Pin")
        .decorations(false)
        .transparent(true)
        .always_on_top(true)
        .skip_taskbar(true)
        .resizable(true)
        .inner_size(win_w, win_h)
        .center()
        .build()
        .map_err(|e| format!("Failed to open pin window: {}", e))?;

    Ok(())
}

#[tauri::command]
fn open_main_and_route(app: AppHandle, action: String, id: Option<String>) -> Result<(), String> {
    close_window_if_open(&app, "radial");
    show_main_window(&app);
    let _ = app.emit(
        "radial-action",
        serde_json::json!({ "action": action, "id": id }),
    );
    Ok(())
}

#[tauri::command]
fn close_radial(app: AppHandle) {
    close_window_if_open(&app, "radial");
}

#[tauri::command]
fn verify_network_endpoint(state: State<'_, AppState>, url: String) -> Result<String, String> {
    let locked = state.settings.lock().map_err(|_| "Lock error")?.local_only_lock;
    privacy::verify_endpoint_allowed(&url, locked).map_err(|e| e.to_string())
}

#[tauri::command]
fn get_default_format_ext(state: State<'_, AppState>) -> Result<String, String> {
    let fmt = state
        .settings
        .lock()
        .map_err(|_| "Lock error")?
        .default_save_format;
    Ok(ImageFormat::extension(&fmt).to_string())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let loaded_settings = storage::load_settings();
    let initial_hotkey = loaded_settings.hotkey.clone();
    let app_state = AppState::new(loaded_settings);

    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .manage(app_state)
        .setup(move |app| {
            // System Tray
            let new_snip = MenuItem::with_id(app, "capture_region", "New Region Snip", true, None::<&str>)?;
            let win_snip = MenuItem::with_id(app, "capture_window", "Window Snip", true, None::<&str>)?;
            let free_snip = MenuItem::with_id(app, "capture_freeform", "Freeform Snip", true, None::<&str>)?;
            let full_snip = MenuItem::with_id(app, "capture_full", "Fullscreen Snip", true, None::<&str>)?;
            let open_main = MenuItem::with_id(app, "open_main", "Open SnapLens", true, None::<&str>)?;
            let wipe_item = MenuItem::with_id(app, "wipe_ram", "Wipe RAM History", true, None::<&str>)?;
            let quit_item = MenuItem::with_id(app, "quit", "Quit", true, None::<&str>)?;
            let menu = Menu::with_items(
                app,
                &[
                    &new_snip,
                    &win_snip,
                    &free_snip,
                    &full_snip,
                    &open_main,
                    &wipe_item,
                    &quit_item,
                ],
            )?;

            let mut tray_builder = TrayIconBuilder::new()
                .menu(&menu)
                .tooltip("SnapLens — RAM-First Visual Debugger")
                .on_menu_event(|app, event| match event.id.as_ref() {
                    "capture_region" => {
                        let app_c = app.clone();
                        thread::spawn(move || {
                            let _ = trigger_capture_flow(&app_c, CaptureMode::Region, 0, None);
                        });
                    }
                    "capture_window" => {
                        let app_c = app.clone();
                        thread::spawn(move || {
                            let _ = trigger_capture_flow(&app_c, CaptureMode::Window, 0, None);
                        });
                    }
                    "capture_freeform" => {
                        let app_c = app.clone();
                        thread::spawn(move || {
                            let _ = trigger_capture_flow(&app_c, CaptureMode::Freeform, 0, None);
                        });
                    }
                    "capture_full" => {
                        let app_c = app.clone();
                        thread::spawn(move || {
                            let _ = trigger_capture_flow(&app_c, CaptureMode::Fullscreen, 0, None);
                        });
                    }
                    "open_main" => show_main_window(app),
                    "wipe_ram" => {
                        if let Ok(mut rb) = app.state::<AppState>().buffer.lock() {
                            rb.wipe_all(false);
                        }
                        let _ = app.emit("history-wiped", ());
                    }
                    "quit" => {
                        if let Ok(mut rb) = app.state::<AppState>().buffer.lock() {
                            rb.wipe_all(false);
                        }
                        app.exit(0);
                    }
                    _ => {}
                })
                .on_tray_icon_event(|tray, event| {
                    if let TrayIconEvent::Click {
                        button: MouseButton::Left,
                        button_state: MouseButtonState::Up,
                        ..
                    } = event
                    {
                        show_main_window(tray.app_handle());
                    }
                });

            if let Some(icon) = app.default_window_icon().cloned() {
                tray_builder = tray_builder.icon(icon);
            }
            let _ = tray_builder.build(app);

            // Global Hotkey (Ctrl+Alt+S by default)
            #[cfg(desktop)]
            {
                app.handle().plugin(
                    tauri_plugin_global_shortcut::Builder::new()
                        .with_handler(|app, _shortcut, event| {
                            if event.state == ShortcutState::Pressed {
                                let mode = app
                                    .state::<AppState>()
                                    .settings
                                    .lock()
                                    .map(|s| s.default_mode)
                                    .unwrap_or(CaptureMode::Region);
                                let app_c = app.clone();
                                thread::spawn(move || {
                                    let _ = trigger_capture_flow(&app_c, mode, 0, None);
                                });
                            }
                        })
                        .build(),
                )?;
                let _ = register_app_hotkey(app.handle(), &initial_hotkey);
            }

            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            get_settings,
            update_settings,
            check_hotkey,
            list_monitors,
            list_windows,
            start_capture,
            get_pending_capture,
            cancel_capture,
            commit_region_capture,
            commit_freeform_capture,
            commit_window_capture,
            list_history,
            get_snip,
            get_buffer_stats,
            update_snip_image,
            toggle_keep_snip,
            delete_snip,
            wipe_history,
            copy_snip_image,
            copy_text_to_clipboard,
            copy_snip_both,
            paste_from_clipboard,
            save_snip_to_file,
            get_suggested_save_name,
            check_tesseract,
            run_ocr,
            open_pin_window,
            open_main_and_route,
            close_radial,
            verify_network_endpoint,
            get_default_format_ext,
        ])
        .run(tauri::generate_context!())
        .expect("error while running SnapLens");
}
