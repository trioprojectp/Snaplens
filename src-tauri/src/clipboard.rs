use std::borrow::Cow;
use std::io::Cursor;

use arboard::{Clipboard, ImageData};
use base64::{engine::general_purpose::STANDARD as BASE64, Engine as _};
use image::{DynamicImage, ImageFormat as ImgFmt};

pub fn copy_png_bytes(png_bytes: &[u8]) -> Result<(), String> {
    let img = image::load_from_memory_with_format(png_bytes, ImgFmt::Png)
        .map_err(|e| format!("Failed to decode PNG for clipboard: {}", e))?;
    let rgba = img.to_rgba8();
    let (width, height) = (rgba.width() as usize, rgba.height() as usize);
    let mut clipboard = Clipboard::new().map_err(|e| format!("Clipboard unavailable: {}", e))?;
    clipboard
        .set_image(ImageData {
            width,
            height,
            bytes: Cow::Owned(rgba.into_raw()),
        })
        .map_err(|e| format!("Failed to write image to clipboard: {}", e))
}

pub fn copy_text(text: &str) -> Result<(), String> {
    let mut clipboard = Clipboard::new().map_err(|e| format!("Clipboard unavailable: {}", e))?;
    clipboard
        .set_text(text.to_string())
        .map_err(|e| format!("Failed to write text to clipboard: {}", e))
}

/// Best-effort dual copy. Standard cross-platform `arboard` overwrites the clipboard slot
/// on each `set_*`, so on platforms without atomic multi-MIME setters we write the image
/// and report clearly when text wasn't co-written.
pub fn copy_image_and_text(png_bytes: &[u8], text: &str) -> Result<String, String> {
    // Store image in clipboard so Ctrl+V in chats/docs pastes the screenshot cleanly.
    // On Phase 4 we can add native CF_UNICODETEXT + PNG multi-format via Win32/X11/Wayland APIs.
    if text.trim().is_empty() {
        copy_png_bytes(png_bytes)?;
        return Ok("Image copied to clipboard.".to_string());
    }
    copy_png_bytes(png_bytes)?;
    Ok("Image copied to clipboard (use 'Copy Text' to paste extracted OCR separately).".to_string())
}

/// Reads an image from the system clipboard (supports Windows Snipping Tool style Paste/Open).
pub fn read_image_as_png() -> Result<(Vec<u8>, u32, u32), String> {
    let mut clipboard = Clipboard::new().map_err(|e| format!("Clipboard unavailable: {}", e))?;
    let img_data = clipboard
        .get_image()
        .map_err(|_| "No image found in clipboard. Copy a screenshot first.".to_string())?;
    let w = img_data.width as u32;
    let h = img_data.height as u32;
    let rgba = image::RgbaImage::from_raw(w, h, img_data.bytes.into_owned())
        .ok_or_else(|| "Clipboard image buffer had unexpected dimensions.".to_string())?;
    let mut out = Vec::new();
    DynamicImage::ImageRgba8(rgba)
        .write_to(&mut Cursor::new(&mut out), ImgFmt::Png)
        .map_err(|e| format!("Failed to encode clipboard image: {}", e))?;
    Ok((out, w, h))
}

pub fn decode_data_url_png(data_url: &str) -> Result<(Vec<u8>, u32, u32), String> {
    let b64 = data_url
        .split_once(',')
        .map(|(_, rest)| rest)
        .unwrap_or(data_url);
    let raw = BASE64
        .decode(b64)
        .map_err(|e| format!("Invalid base64 image payload: {}", e))?;
    let img = image::load_from_memory(&raw).map_err(|e| format!("Invalid image bytes: {}", e))?;
    let (w, h) = (img.width(), img.height());
    let mut png = Vec::new();
    img.write_to(&mut Cursor::new(&mut png), ImgFmt::Png)
        .map_err(|e| format!("Failed to normalize PNG: {}", e))?;
    Ok((png, w, h))
}
