use std::collections::VecDeque;

use base64::{engine::general_purpose::STANDARD as BASE64, Engine as _};
use chrono::Local;
use image::{imageops::FilterType, ImageFormat as ImgFmt};
use uuid::Uuid;
use zeroize::Zeroize;

use crate::models::{BufferStats, CaptureMode, SnipFull, SnipMeta};

/// Volatile RAM-only entry. Pixel bytes are explicitly zeroed on drop/eviction.
pub struct SnipEntry {
    pub id: String,
    pub created_at: String,
    pub width: u32,
    pub height: u32,
    pub mode: CaptureMode,
    pub kept: bool,
    pub tag: String,
    pub png_bytes: Vec<u8>,
    pub thumbnail_data_url: String,
    pub ocr_text: Option<String>,
    pub saved_path: Option<String>,
}

impl Drop for SnipEntry {
    fn drop(&mut self) {
        self.png_bytes.zeroize();
        if let Some(ref mut txt) = self.ocr_text {
            txt.zeroize();
        }
        self.thumbnail_data_url.zeroize();
    }
}

impl SnipEntry {
    pub fn to_meta(&self) -> SnipMeta {
        let ocr_preview = self.ocr_text.as_ref().map(|t| {
            let trimmed = t.trim().replace('\n', " ");
            if trimmed.len() > 110 {
                format!("{}...", &trimmed[..110])
            } else {
                trimmed
            }
        });
        SnipMeta {
            id: self.id.clone(),
            created_at: self.created_at.clone(),
            width: self.width,
            height: self.height,
            size_bytes: self.png_bytes.len(),
            mode: self.mode,
            kept: self.kept,
            tag: self.tag.clone(),
            thumbnail_data_url: self.thumbnail_data_url.clone(),
            has_ocr: self.ocr_text.as_ref().map(|s| !s.trim().is_empty()).unwrap_or(false),
            ocr_preview,
            saved_path: self.saved_path.clone(),
        }
    }

    pub fn to_full(&self) -> SnipFull {
        let encoded = BASE64.encode(&self.png_bytes);
        SnipFull {
            meta: self.to_meta(),
            image_data_url: format!("data:image/png;base64,{}", encoded),
            ocr_text: self.ocr_text.clone(),
        }
    }
}

/// Bounded in-memory ring buffer storing recent snips purely in RAM.
/// Marked `kept` entries resist automatic eviction until manually removed or wiped.
pub struct SnipRingBuffer {
    entries: VecDeque<SnipEntry>,
    max_items: usize,
    max_bytes: usize,
}

impl SnipRingBuffer {
    pub fn new(max_items: usize, max_ram_mb: usize) -> Self {
        Self {
            entries: VecDeque::new(),
            max_items: max_items.max(1),
            max_bytes: max_ram_mb.max(16) * 1024 * 1024,
        }
    }

    pub fn set_limits(&mut self, max_items: usize, max_ram_mb: usize) {
        self.max_items = max_items.max(1);
        self.max_bytes = max_ram_mb.max(16) * 1024 * 1024;
        self.enforce_limits();
    }

    pub fn push_png(
        &mut self,
        png_bytes: Vec<u8>,
        width: u32,
        height: u32,
        mode: CaptureMode,
        tag: Option<String>,
    ) -> SnipMeta {
        let thumbnail_data_url = make_thumbnail_data_url(&png_bytes, 280);
        let entry = SnipEntry {
            id: Uuid::new_v4().to_string(),
            created_at: Local::now().format("%Y-%m-%d %H:%M:%S").to_string(),
            width,
            height,
            mode,
            kept: false,
            tag: tag.unwrap_or_else(|| default_tag_for_mode(mode)),
            png_bytes,
            thumbnail_data_url,
            ocr_text: None,
            saved_path: None,
        };
        let meta = entry.to_meta();
        self.entries.push_front(entry);
        self.enforce_limits();
        meta
    }

    pub fn update_image(
        &mut self,
        id: &str,
        png_bytes: Vec<u8>,
        width: u32,
        height: u32,
    ) -> Option<SnipMeta> {
        let thumb = make_thumbnail_data_url(&png_bytes, 280);
        let meta = {
            let entry = self.entries.iter_mut().find(|e| e.id == id)?;
            entry.png_bytes.zeroize();
            entry.png_bytes = png_bytes;
            entry.width = width;
            entry.height = height;
            entry.thumbnail_data_url.zeroize();
            entry.thumbnail_data_url = thumb;
            entry.to_meta()
        };
        self.enforce_limits();
        Some(meta)
    }

    pub fn set_ocr_text(&mut self, id: &str, text: String, detected_tag: Option<String>) -> Option<SnipMeta> {
        let entry = self.entries.iter_mut().find(|e| e.id == id)?;
        entry.ocr_text = Some(text);
        if let Some(t) = detected_tag {
            entry.tag = t;
        }
        Some(entry.to_meta())
    }

    pub fn toggle_kept(&mut self, id: &str) -> Option<SnipMeta> {
        let entry = self.entries.iter_mut().find(|e| e.id == id)?;
        entry.kept = !entry.kept;
        Some(entry.to_meta())
    }

    pub fn set_saved_path(&mut self, id: &str, path: String) -> Option<SnipMeta> {
        let entry = self.entries.iter_mut().find(|e| e.id == id)?;
        entry.saved_path = Some(path);
        Some(entry.to_meta())
    }

    pub fn get_full(&self, id: &str) -> Option<SnipFull> {
        self.entries.iter().find(|e| e.id == id).map(|e| e.to_full())
    }

    pub fn get_png_bytes(&self, id: &str) -> Option<Vec<u8>> {
        self.entries.iter().find(|e| e.id == id).map(|e| e.png_bytes.clone())
    }

    pub fn list_meta(&self) -> Vec<SnipMeta> {
        self.entries.iter().map(|e| e.to_meta()).collect()
    }

    pub fn remove(&mut self, id: &str) -> bool {
        if let Some(pos) = self.entries.iter().position(|e| e.id == id) {
            let _dropped = self.entries.remove(pos); // Drop triggers zeroize()
            true
        } else {
            false
        }
    }

    pub fn wipe_all(&mut self, keep_starred: bool) {
        if keep_starred {
            self.entries.retain(|e| e.kept);
        } else {
            self.entries.clear(); // Drops every entry -> zeroize()
        }
    }

    pub fn stats(&self) -> BufferStats {
        let total_bytes = self.entries.iter().map(|e| e.png_bytes.len()).sum();
        let kept_count = self.entries.iter().filter(|e| e.kept).count();
        BufferStats {
            count: self.entries.len(),
            kept_count,
            total_bytes,
            max_items: self.max_items,
            max_ram_mb: self.max_bytes / (1024 * 1024),
        }
    }

    fn total_bytes(&self) -> usize {
        self.entries.iter().map(|e| e.png_bytes.len()).sum()
    }

    fn enforce_limits(&mut self) {
        // Evict oldest NON-kept entries first while over item or RAM limit
        while self.entries.len() > self.max_items || self.total_bytes() > self.max_bytes {
            let unkept_idx = self.entries.iter().rposition(|e| !e.kept);
            if let Some(idx) = unkept_idx {
                let _evicted = self.entries.remove(idx);
            } else {
                // Only kept items remain; allow them to persist up to hard memory safeguard (2x cap)
                if self.total_bytes() > self.max_bytes * 2 && self.entries.len() > 1 {
                    let _evicted = self.entries.pop_back();
                } else {
                    break;
                }
            }
        }
    }
}

impl Drop for SnipRingBuffer {
    fn drop(&mut self) {
        self.entries.clear();
    }
}

fn default_tag_for_mode(mode: CaptureMode) -> String {
    match mode {
        CaptureMode::Region => "Region".to_string(),
        CaptureMode::Freeform => "Freeform".to_string(),
        CaptureMode::Window => "Window".to_string(),
        CaptureMode::Fullscreen => "Fullscreen".to_string(),
    }
}

pub fn make_thumbnail_data_url(png_bytes: &[u8], max_width: u32) -> String {
    let Ok(img) = image::load_from_memory_with_format(png_bytes, ImgFmt::Png) else {
        return format!("data:image/png;base64,{}", BASE64.encode(png_bytes));
    };
    let thumb = if img.width() > max_width {
        let ratio = max_width as f32 / img.width() as f32;
        let new_h = ((img.height() as f32) * ratio).max(1.0) as u32;
        img.resize_exact(max_width, new_h, FilterType::Triangle)
    } else {
        img
    };
    let mut out = Vec::new();
    if thumb
        .write_to(&mut std::io::Cursor::new(&mut out), ImgFmt::Png)
        .is_ok()
    {
        format!("data:image/png;base64,{}", BASE64.encode(out))
    } else {
        format!("data:image/png;base64,{}", BASE64.encode(png_bytes))
    }
}

/// Simple heuristic tag detector for OCR text (prepares Phase 2 auto-prompt templates).
pub fn classify_ocr_tag(text: &str) -> Option<String> {
    let lower = text.to_lowercase();
    if lower.contains("traceback")
        || lower.contains("error[e")
        || lower.contains("undefined reference")
        || lower.contains("segmentation fault")
        || lower.contains("hardfault")
        || lower.contains("exception")
    {
        Some("Traceback".to_string())
    } else if lower.contains("drc")
        || lower.contains("clearance")
        || lower.contains("un-routed")
        || lower.contains("footprint")
        || lower.contains("silkscreen")
        || lower.contains("kicad")
        || lower.contains("altium")
        || lower.contains("erc")
    {
        Some("PCB/DRC".to_string())
    } else if lower.contains("uart")
        || lower.contains("spi")
        || lower.contains("i2c")
        || lower.contains("hal_error")
        || lower.contains("stm32")
        || lower.contains("esp32")
        || lower.contains("baud")
    {
        Some("Embedded".to_string())
    } else {
        None
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn tiny_png(seed: u8) -> Vec<u8> {
        let mut buf = Vec::new();
        let img = image::RgbaImage::from_pixel(4, 4, image::Rgba([seed, 10, 20, 255]));
        image::DynamicImage::ImageRgba8(img)
            .write_to(&mut std::io::Cursor::new(&mut buf), ImgFmt::Png)
            .unwrap();
        buf
    }

    #[test]
    fn evicts_oldest_unkept_items() {
        let mut rb = SnipRingBuffer::new(3, 64);
        let a = rb.push_png(tiny_png(1), 4, 4, CaptureMode::Region, Some("A".into()));
        let b = rb.push_png(tiny_png(2), 4, 4, CaptureMode::Region, Some("B".into()));
        let _ = rb.toggle_kept(&a.id); // Keep oldest
        let c = rb.push_png(tiny_png(3), 4, 4, CaptureMode::Region, Some("C".into()));
        let d = rb.push_png(tiny_png(4), 4, 4, CaptureMode::Region, Some("D".into()));

        let ids: Vec<String> = rb.list_meta().into_iter().map(|m| m.id).collect();
        assert_eq!(ids.len(), 3);
        assert!(ids.contains(&a.id), "kept entry should survive eviction");
        assert!(!ids.contains(&b.id), "oldest unkept entry should be evicted");
        assert!(ids.contains(&c.id));
        assert!(ids.contains(&d.id));
    }

    #[test]
    fn wipe_respects_kept_flag() {
        let mut rb = SnipRingBuffer::new(5, 64);
        let kept = rb.push_png(tiny_png(1), 4, 4, CaptureMode::Window, None);
        let _ = rb.push_png(tiny_png(2), 4, 4, CaptureMode::Region, None);
        rb.toggle_kept(&kept.id);

        rb.wipe_all(true);
        assert_eq!(rb.stats().count, 1);
        assert_eq!(rb.list_meta()[0].id, kept.id);

        rb.wipe_all(false);
        assert_eq!(rb.stats().count, 0);
    }

    #[test]
    fn classifies_engineering_contexts() {
        assert_eq!(classify_ocr_tag("Traceback (most recent call last):"), Some("Traceback".into()));
        assert_eq!(classify_ocr_tag("DRC Warning: Clearance violation net GND"), Some("PCB/DRC".into()));
        assert_eq!(classify_ocr_tag("STM32 HAL_ERROR on I2C1"), Some("Embedded".into()));
        assert_eq!(classify_ocr_tag("Hello world"), None);
    }
}
