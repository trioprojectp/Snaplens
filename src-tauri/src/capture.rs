use std::io::Cursor;

use base64::{engine::general_purpose::STANDARD as BASE64, Engine as _};
use image::{DynamicImage, ImageFormat as ImgFmt, Rgba, RgbaImage};
use uuid::Uuid;
use xcap::{Monitor, Window};

use crate::models::{CaptureMode, CropRect, MonitorInfo, PendingCapture, Point2D, WindowInfo};

/// In-memory pending capture before the user finishes selecting a region/freeform/window.
pub struct RawCapture {
    pub capture_id: String,
    pub mode: CaptureMode,
    pub monitor: MonitorInfo,
    pub image: RgbaImage,
    pub windows: Vec<WindowInfo>,
}

pub fn list_monitors() -> Result<Vec<MonitorInfo>, String> {
    let monitors = Monitor::all().map_err(|e| format!("Failed to enumerate monitors: {}", e))?;
    let mut out = Vec::with_capacity(monitors.len());
    for (idx, m) in monitors.into_iter().enumerate() {
        let name = m
            .friendly_name()
            .or_else(|_| m.name())
            .unwrap_or_else(|_| format!("Display {}", idx + 1));
        out.push(MonitorInfo {
            id: m.id().unwrap_or(idx as u32),
            name,
            x: m.x().unwrap_or(0),
            y: m.y().unwrap_or(0),
            width: m.width().unwrap_or(1920),
            height: m.height().unwrap_or(1080),
            scale_factor: m.scale_factor().unwrap_or(1.0),
            is_primary: m.is_primary().unwrap_or(idx == 0),
        });
    }
    Ok(out)
}

pub fn list_windows() -> Result<Vec<WindowInfo>, String> {
    let windows = Window::all().map_err(|e| format!("Failed to enumerate windows: {}", e))?;
    let mut out = Vec::new();
    for w in windows {
        if w.is_minimized().unwrap_or(false) {
            continue;
        }
        let title = w.title().unwrap_or_default();
        let app_name = w.app_name().unwrap_or_default();
        if title.trim().is_empty() && app_name.trim().is_empty() {
            continue;
        }
        if title.eq_ignore_ascii_case("SnapLens") {
            continue;
        }
        let width = w.width().unwrap_or(0);
        let height = w.height().unwrap_or(0);
        if width < 40 || height < 40 {
            continue;
        }
        out.push(WindowInfo {
            id: w.id().unwrap_or(0),
            app_name,
            title,
            x: w.x().unwrap_or(0),
            y: w.y().unwrap_or(0),
            width,
            height,
        });
    }
    Ok(out)
}

/// Captures the target monitor (or primary monitor) directly into RAM.
/// On Linux Wayland, xcap automatically bridges to portals/PipeWire when available.
pub fn capture_monitor_raw(mode: CaptureMode, monitor_id: Option<u32>) -> Result<RawCapture, String> {
    let monitors = Monitor::all().map_err(|e| format!("Monitor enumeration failed: {}", e))?;
    if monitors.is_empty() {
        return Err("No monitors found to capture.".to_string());
    }

    let selected = if let Some(target_id) = monitor_id {
        monitors
            .into_iter()
            .find(|m| m.id().unwrap_or(u32::MAX) == target_id)
            .ok_or_else(|| format!("Monitor {} not found", target_id))?
    } else {
        let mut fallback = None;
        let mut primary = None;
        for m in monitors {
            if primary.is_none() && m.is_primary().unwrap_or(false) {
                primary = Some(m);
            } else if fallback.is_none() {
                fallback = Some(m);
            }
        }
        primary
            .or(fallback)
            .ok_or_else(|| "No monitor available for capture".to_string())?
    };

    let image = selected
        .capture_image()
        .map_err(|e| format!("Screen capture failed: {}", e))?;

    let info = MonitorInfo {
        id: selected.id().unwrap_or(0),
        name: selected
            .friendly_name()
            .or_else(|_| selected.name())
            .unwrap_or_else(|_| "Primary Display".to_string()),
        x: selected.x().unwrap_or(0),
        y: selected.y().unwrap_or(0),
        width: image.width(),
        height: image.height(),
        scale_factor: selected.scale_factor().unwrap_or(1.0),
        is_primary: selected.is_primary().unwrap_or(true),
    };

    let windows = if mode == CaptureMode::Window {
        list_windows().unwrap_or_default()
    } else {
        Vec::new()
    };

    Ok(RawCapture {
        capture_id: Uuid::new_v4().to_string(),
        mode,
        monitor: info,
        image,
        windows,
    })
}

/// Captures a specific window directly by its `xcap` window id into PNG bytes.
pub fn capture_window_png(window_id: u32) -> Result<(Vec<u8>, u32, u32), String> {
    let windows = Window::all().map_err(|e| format!("Window enumeration failed: {}", e))?;
    let target = windows
        .into_iter()
        .find(|w| w.id().unwrap_or(u32::MAX) == window_id)
        .ok_or_else(|| format!("Window {} no longer exists", window_id))?;
    let img = target
        .capture_image()
        .map_err(|e| format!("Window capture failed: {}", e))?;
    let (w, h) = (img.width(), img.height());
    let png = rgba_to_png(&img)?;
    Ok((png, w, h))
}

pub fn rgba_to_png(img: &RgbaImage) -> Result<Vec<u8>, String> {
    let mut buf = Vec::new();
    DynamicImage::ImageRgba8(img.clone())
        .write_to(&mut Cursor::new(&mut buf), ImgFmt::Png)
        .map_err(|e| format!("Failed to encode PNG: {}", e))?;
    Ok(buf)
}

pub fn pending_capture_dto(raw: &RawCapture) -> Result<PendingCapture, String> {
    let png = rgba_to_png(&raw.image)?;
    Ok(PendingCapture {
        capture_id: raw.capture_id.clone(),
        mode: raw.mode,
        monitor: raw.monitor.clone(),
        image_data_url: format!("data:image/png;base64,{}", BASE64.encode(png)),
        width: raw.image.width(),
        height: raw.image.height(),
        windows: raw.windows.clone(),
    })
}

pub fn crop_rgba(img: &RgbaImage, rect: &CropRect) -> Result<RgbaImage, String> {
    if rect.width == 0 || rect.height == 0 {
        return Err("Selection area must be greater than zero.".to_string());
    }
    let max_w = img.width();
    let max_h = img.height();
    let x = rect.x.min(max_w.saturating_sub(1));
    let y = rect.y.min(max_h.saturating_sub(1));
    let w = rect.width.min(max_w.saturating_sub(x)).max(1);
    let h = rect.height.min(max_h.saturating_sub(y)).max(1);
    Ok(image::imageops::crop_imm(img, x, y, w, h).to_image())
}

/// Crops to the polygon's bounding box and masks out pixels outside the freeform lasso path.
pub fn crop_freeform_polygon(img: &RgbaImage, points: &[Point2D]) -> Result<RgbaImage, String> {
    if points.len() < 3 {
        return Err("Freeform selection needs at least 3 points.".to_string());
    }

    let mut min_x = f32::MAX;
    let mut min_y = f32::MAX;
    let mut max_x = f32::MIN;
    let mut max_y = f32::MIN;
    for p in points {
        min_x = min_x.min(p.x);
        min_y = min_y.min(p.y);
        max_x = max_x.max(p.x);
        max_y = max_y.max(p.y);
    }

    let x0 = (min_x.floor().max(0.0) as u32).min(img.width().saturating_sub(1));
    let y0 = (min_y.floor().max(0.0) as u32).min(img.height().saturating_sub(1));
    let x1 = (max_x.ceil().max(0.0) as u32).min(img.width());
    let y1 = (max_y.ceil().max(0.0) as u32).min(img.height());

    let w = x1.saturating_sub(x0).max(1);
    let h = y1.saturating_sub(y0).max(1);

    let mut out = RgbaImage::from_pixel(w, h, Rgba([0, 0, 0, 0]));
    for py in 0..h {
        let sy = (y0 + py) as f32 + 0.5;
        for px in 0..w {
            let sx = (x0 + px) as f32 + 0.5;
            if point_in_polygon(sx, sy, points) {
                out.put_pixel(px, py, *img.get_pixel(x0 + px, y0 + py));
            }
        }
    }
    Ok(out)
}

fn point_in_polygon(x: f32, y: f32, poly: &[Point2D]) -> bool {
    let mut inside = false;
    let n = poly.len();
    let mut j = n - 1;
    for i in 0..n {
        let xi = poly[i].x;
        let yi = poly[i].y;
        let xj = poly[j].x;
        let yj = poly[j].y;

        let intersect = ((yi > y) != (yj > y))
            && (x < (xj - xi) * (y - yi) / ((yj - yi).abs().max(1e-6) * if yj >= yi { 1.0 } else { -1.0 }) + xi);
        if intersect {
            inside = !inside;
        }
        j = i;
    }
    inside
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn crops_rect_clamped_to_bounds() {
        let img = RgbaImage::from_pixel(100, 80, Rgba([255, 0, 0, 255]));
        let cropped = crop_rgba(
            &img,
            &CropRect {
                x: 50,
                y: 40,
                width: 90,
                height: 90,
            },
        )
        .unwrap();
        assert_eq!(cropped.dimensions(), (50, 40));
    }

    #[test]
    fn freeform_polygon_masks_outside_pixels() {
        let img = RgbaImage::from_pixel(20, 20, Rgba([10, 200, 30, 255]));
        let tri = vec![
            Point2D { x: 10.0, y: 2.0 },
            Point2D { x: 18.0, y: 18.0 },
            Point2D { x: 2.0, y: 18.0 },
        ];
        let masked = crop_freeform_polygon(&img, &tri).unwrap();
        // Top-left corner of bounding box is outside the triangle
        assert_eq!(masked.get_pixel(0, 0)[3], 0);
        // Center near bottom is inside
        assert_eq!(masked.get_pixel(masked.width() / 2, masked.height() / 2)[3], 255);
    }
}
