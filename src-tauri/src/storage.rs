use std::fs;
use std::path::{Path, PathBuf};

use chrono::Local;
use image::ImageFormat as ImgFmt;

use crate::models::{AppSettings, ImageFormat};

pub fn settings_path() -> Option<PathBuf> {
    dirs::config_dir().map(|d| d.join("snaplens").join("settings.json"))
}

pub fn load_settings() -> AppSettings {
    let Some(path) = settings_path() else {
        return AppSettings::default();
    };
    fs::read_to_string(&path)
        .ok()
        .and_then(|content| serde_json::from_str(&content).ok())
        .unwrap_or_default()
}

pub fn save_settings(settings: &AppSettings) -> Result<(), String> {
    let path = settings_path().ok_or_else(|| "Could not resolve config directory.".to_string())?;
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent).map_err(|e| format!("Failed to create config dir: {}", e))?;
    }
    let json = serde_json::to_string_pretty(settings)
        .map_err(|e| format!("Failed to serialize settings: {}", e))?;
    fs::write(&path, json).map_err(|e| format!("Failed to write settings.json: {}", e))
}

pub fn default_pictures_dir() -> PathBuf {
    dirs::picture_dir()
        .unwrap_or_else(|| dirs::home_dir().unwrap_or_else(|| PathBuf::from(".")))
        .join("SnapLens")
}

pub fn suggested_filename(tag: &str, format: ImageFormat) -> String {
    let safe_tag: String = tag
        .chars()
        .map(|c| if c.is_ascii_alphanumeric() { c } else { '_' })
        .collect();
    let ts = Local::now().format("%Y%m%d_%H%M%S");
    format!("snaplens_{}_{}.{}", safe_tag.to_lowercase(), ts, format.extension())
}

/// Saves PNG bytes to an explicit user-chosen path, converting to JPEG or WebP when requested.
pub fn save_image_to_path(png_bytes: &[u8], path: &Path, format: ImageFormat) -> Result<String, String> {
    if let Some(parent) = path.parent() {
        if !parent.as_os_str().is_empty() {
            fs::create_dir_all(parent)
                .map_err(|e| format!("Failed to create save directory: {}", e))?;
        }
    }

    let img = image::load_from_memory_with_format(png_bytes, ImgFmt::Png)
        .map_err(|e| format!("Failed to decode image before saving: {}", e))?;

    match format {
        ImageFormat::Png => {
            fs::write(path, png_bytes).map_err(|e| format!("Failed to save PNG: {}", e))?;
        }
        ImageFormat::Jpeg => {
            let rgb = img.to_rgb8();
            rgb.save_with_format(path, ImgFmt::Jpeg)
                .map_err(|e| format!("Failed to save JPEG: {}", e))?;
        }
        ImageFormat::Webp => {
            img.save_with_format(path, ImgFmt::WebP)
                .map_err(|e| format!("Failed to save WebP: {}", e))?;
        }
    }

    Ok(path.to_string_lossy().to_string())
}

/// Used when the user explicitly turns ON auto-save in Settings (OFF by default).
pub fn auto_save_snip(
    png_bytes: &[u8],
    tag: &str,
    settings: &AppSettings,
) -> Result<String, String> {
    let dir = settings
        .default_save_dir
        .as_deref()
        .filter(|s| !s.trim().is_empty())
        .map(PathBuf::from)
        .unwrap_or_else(default_pictures_dir);
    let file_path = dir.join(suggested_filename(tag, settings.default_save_format));
    save_image_to_path(png_bytes, &file_path, settings.default_save_format)
}

pub fn infer_format_from_path(path: &Path, fallback: ImageFormat) -> ImageFormat {
    match path
        .extension()
        .and_then(|e| e.to_str())
        .map(|s| s.to_ascii_lowercase())
        .as_deref()
    {
        Some("jpg") | Some("jpeg") => ImageFormat::Jpeg,
        Some("webp") => ImageFormat::Webp,
        Some("png") => ImageFormat::Png,
        _ => fallback,
    }
}
