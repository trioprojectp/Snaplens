use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum CaptureMode {
    Region,
    Freeform,
    Window,
    Fullscreen,
}

impl Default for CaptureMode {
    fn default() -> Self {
        Self::Region
    }
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum ThemeMode {
    System,
    Light,
    Dark,
}

impl Default for ThemeMode {
    fn default() -> Self {
        Self::Dark
    }
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum AfterCaptureAction {
    Donut,
    Editor,
    History,
}

impl Default for AfterCaptureAction {
    fn default() -> Self {
        Self::Donut
    }
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum ImageFormat {
    Png,
    Jpeg,
    Webp,
}

impl ImageFormat {
    pub fn extension(&self) -> &'static str {
        match self {
            Self::Png => "png",
            Self::Jpeg => "jpg",
            Self::Webp => "webp",
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AppSettings {
    pub hotkey: String,
    pub default_mode: CaptureMode,
    pub delay_seconds: u32,
    pub auto_copy: bool,
    pub after_capture: AfterCaptureAction,
    pub max_history_items: usize,
    pub max_ram_mb: usize,
    pub auto_save_enabled: bool,
    pub default_save_dir: Option<String>,
    pub default_save_format: ImageFormat,
    pub local_only_lock: bool,
    pub theme: ThemeMode,
    pub ocr_dark_mode_auto_invert: bool,
    pub tesseract_path: Option<String>,
}

impl Default for AppSettings {
    fn default() -> Self {
        Self {
            hotkey: "Ctrl+Alt+S".to_string(),
            default_mode: CaptureMode::Region,
            delay_seconds: 0,
            auto_copy: true,
            after_capture: AfterCaptureAction::Donut,
            max_history_items: 10,
            max_ram_mb: 160,
            auto_save_enabled: false,
            default_save_dir: None,
            default_save_format: ImageFormat::Png,
            local_only_lock: true,
            theme: ThemeMode::Dark,
            ocr_dark_mode_auto_invert: true,
            tesseract_path: None,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SnipMeta {
    pub id: String,
    pub created_at: String,
    pub width: u32,
    pub height: u32,
    pub size_bytes: usize,
    pub mode: CaptureMode,
    pub kept: bool,
    pub tag: String,
    pub thumbnail_data_url: String,
    pub has_ocr: bool,
    pub ocr_preview: Option<String>,
    pub saved_path: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SnipFull {
    pub meta: SnipMeta,
    pub image_data_url: String,
    pub ocr_text: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MonitorInfo {
    pub id: u32,
    pub name: String,
    pub x: i32,
    pub y: i32,
    pub width: u32,
    pub height: u32,
    pub scale_factor: f32,
    pub is_primary: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WindowInfo {
    pub id: u32,
    pub app_name: String,
    pub title: String,
    pub x: i32,
    pub y: i32,
    pub width: u32,
    pub height: u32,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PendingCapture {
    pub capture_id: String,
    pub mode: CaptureMode,
    pub monitor: MonitorInfo,
    pub image_data_url: String,
    pub width: u32,
    pub height: u32,
    pub windows: Vec<WindowInfo>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CropRect {
    pub x: u32,
    pub y: u32,
    pub width: u32,
    pub height: u32,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Point2D {
    pub x: f32,
    pub y: f32,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct OcrWordBox {
    pub text: String,
    pub x: u32,
    pub y: u32,
    pub width: u32,
    pub height: u32,
    pub confidence: f32,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct OcrResult {
    pub text: String,
    pub avg_confidence: f32,
    pub word_boxes: Vec<OcrWordBox>,
    pub used_dark_inversion: bool,
    pub engine: String,
    pub recommend_vlm_fallback: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TesseractStatus {
    pub available: bool,
    pub version: Option<String>,
    pub path: Option<String>,
    pub install_hint: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HotkeyCheckResult {
    pub valid: bool,
    pub normalized: String,
    pub warning: Option<String>,
    pub error: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BufferStats {
    pub count: usize,
    pub kept_count: usize,
    pub total_bytes: usize,
    pub max_items: usize,
    pub max_ram_mb: usize,
}
