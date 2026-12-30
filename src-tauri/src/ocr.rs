//! Tesseract-first OCR engine with dark-mode auto-inversion preprocessing
//! and word-level bounding box extraction (TSV mode).
//! Phase 2 will add automatic local `llama.cpp` VLM fallback when `recommend_vlm_fallback` is true.

use std::io::Write;
use std::process::{Command, Stdio};

use image::{DynamicImage, GrayImage, ImageFormat as ImgFmt, Luma};

use crate::models::{OcrResult, OcrWordBox, TesseractStatus};

const VLM_FALLBACK_CONF_THRESHOLD: f32 = 68.0;

pub fn resolve_tesseract_binary(custom_path: Option<&str>) -> Option<String> {
    if let Some(p) = custom_path.map(str::trim).filter(|s| !s.is_empty()) {
        if std::path::Path::new(p).exists() {
            return Some(p.to_string());
        }
    }
    if Command::new("tesseract").arg("--version").output().is_ok() {
        return Some("tesseract".to_string());
    }
    #[cfg(target_os = "windows")]
    {
        for candidate in [
            r"C:\Program Files\Tesseract-OCR\tesseract.exe",
            r"C:\Program Files (x86)\Tesseract-OCR\tesseract.exe",
        ] {
            if std::path::Path::new(candidate).exists() {
                return Some(candidate.to_string());
            }
        }
    }
    None
}

pub fn check_tesseract_status(custom_path: Option<&str>) -> TesseractStatus {
    let install_hint = if cfg!(target_os = "windows") {
        "Install via: winget install UB-Mannheim.TesseractOCR".to_string()
    } else {
        "Install via: sudo apt install tesseract-ocr tesseract-ocr-eng".to_string()
    };

    match resolve_tesseract_binary(custom_path) {
        Some(bin) => {
            let version = Command::new(&bin)
                .arg("--version")
                .output()
                .ok()
                .and_then(|out| String::from_utf8(out.stdout).ok())
                .and_then(|s| s.lines().next().map(|l| l.trim().to_string()));
            TesseractStatus {
                available: true,
                version,
                path: Some(bin),
                install_hint,
            }
        }
        None => TesseractStatus {
            available: false,
            version: None,
            path: None,
            install_hint,
        },
    }
}

/// Preprocesses an image for OCR: grayscale + optional dark-mode inversion for IDE/terminal themes.
pub fn preprocess_for_ocr(png_bytes: &[u8], auto_invert_dark: bool) -> Result<(Vec<u8>, bool), String> {
    let img = image::load_from_memory_with_format(png_bytes, ImgFmt::Png)
        .map_err(|e| format!("Failed to decode image for OCR: {}", e))?;
    let mut gray = img.to_luma8();

    let mean_luma = average_luminance(&gray);
    let inverted = auto_invert_dark && mean_luma < 110.0;
    if inverted {
        for p in gray.pixels_mut() {
            *p = Luma([255u8.saturating_sub(p[0])]);
        }
    }

    // Mild contrast stretch for crisp monospace / PCB silkscreen characters
    let mut out_img = DynamicImage::ImageLuma8(gray);
    if out_img.width() < 600 && out_img.height() < 300 {
        out_img = out_img.resize(
            out_img.width() * 2,
            out_img.height() * 2,
            image::imageops::FilterType::Lanczos3,
        );
    }

    let mut buf = Vec::new();
    out_img
        .write_to(&mut std::io::Cursor::new(&mut buf), ImgFmt::Png)
        .map_err(|e| format!("Failed to encode preprocessed OCR PNG: {}", e))?;
    Ok((buf, inverted))
}

fn average_luminance(gray: &GrayImage) -> f32 {
    let pixels = gray.as_raw();
    if pixels.is_empty() {
        return 255.0;
    }
    let step = (pixels.len() / 4096).max(1);
    let mut sum = 0u64;
    let mut count = 0u64;
    for i in (0..pixels.len()).step_by(step) {
        sum += pixels[i] as u64;
        count += 1;
    }
    sum as f32 / count.max(1) as f32
}

/// Runs Tesseract via stdin/stdout (zero temp screenshot files written to disk).
pub fn run_tesseract_ocr(
    png_bytes: &[u8],
    auto_invert_dark: bool,
    custom_path: Option<&str>,
) -> Result<OcrResult, String> {
    let status = check_tesseract_status(custom_path);
    let bin = status.path.ok_or_else(|| {
        format!(
            "Tesseract OCR is not installed. {} (or configure its path in Settings).",
            status.install_hint
        )
    })?;

    let (prep_png, used_dark_inversion) = preprocess_for_ocr(png_bytes, auto_invert_dark)?;

    // Use stdin -> stdout TSV mode so no image pixels ever hit disk!
    let mut child = Command::new(&bin)
        .args(["stdin", "stdout", "--oem", "3", "--psm", "6", "tsv"])
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .map_err(|e| format!("Failed to launch Tesseract: {}", e))?;

    if let Some(mut stdin) = child.stdin.take() {
        stdin
            .write_all(&prep_png)
            .map_err(|e| format!("Failed to stream image to Tesseract stdin: {}", e))?;
    }

    let output = child
        .wait_with_output()
        .map_err(|e| format!("Tesseract execution failed: {}", e))?;

    if !output.status.success() {
        let stderr = String::from_utf8_lossy(&output.stderr);
        return Err(format!("Tesseract failed: {}", stderr.trim()));
    }

    let tsv = String::from_utf8_lossy(&output.stdout);
    let (text, word_boxes, avg_confidence) = parse_tesseract_tsv(&tsv);
    let recommend_vlm_fallback = text.trim().is_empty() || avg_confidence < VLM_FALLBACK_CONF_THRESHOLD;

    Ok(OcrResult {
        text,
        avg_confidence,
        word_boxes,
        used_dark_inversion,
        engine: "tesseract".to_string(),
        recommend_vlm_fallback,
    })
}

pub fn parse_tesseract_tsv(tsv: &str) -> (String, Vec<OcrWordBox>, f32) {
    let mut lines_out: Vec<String> = Vec::new();
    let mut current_line_words: Vec<String> = Vec::new();
    let mut prev_line_key: Option<(u32, u32, u32)> = None;
    let mut boxes = Vec::new();
    let mut conf_sum = 0.0f32;
    let mut conf_count = 0u32;

    for row in tsv.lines().skip(1) {
        let cols: Vec<&str> = row.split('\t').collect();
        if cols.len() < 12 {
            continue;
        }
        let level: u32 = cols[0].parse().unwrap_or(0);
        if level != 5 {
            continue;
        }
        let text = cols[11].trim();
        if text.is_empty() {
            continue;
        }
        let block = cols[2].parse().unwrap_or(0);
        let par = cols[3].parse().unwrap_or(0);
        let line = cols[4].parse().unwrap_or(0);
        let key = (block, par, line);

        if let Some(prev) = prev_line_key {
            if prev != key && !current_line_words.is_empty() {
                lines_out.push(current_line_words.join(" "));
                current_line_words.clear();
            }
        }
        prev_line_key = Some(key);
        current_line_words.push(text.to_string());

        let x = cols[6].parse().unwrap_or(0);
        let y = cols[7].parse().unwrap_or(0);
        let width = cols[8].parse().unwrap_or(0);
        let height = cols[9].parse().unwrap_or(0);
        let confidence: f32 = cols[10].parse().unwrap_or(-1.0);
        if confidence >= 0.0 {
            conf_sum += confidence;
            conf_count += 1;
        }
        boxes.push(OcrWordBox {
            text: text.to_string(),
            x,
            y,
            width,
            height,
            confidence: confidence.max(0.0),
        });
    }

    if !current_line_words.is_empty() {
        lines_out.push(current_line_words.join(" "));
    }

    let avg = if conf_count > 0 {
        conf_sum / conf_count as f32
    } else {
        0.0
    };
    (lines_out.join("\n"), boxes, avg)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_tsv_words_and_lines() {
        let sample = "\
level\tpage_num\tblock_num\tpar_num\tline_num\tword_num\tleft\ttop\twidth\theight\tconf\ttext
1\t1\t0\t0\t0\t0\t0\t0\t400\t100\t-1\t
5\t1\t1\t1\t1\t1\t10\t10\t40\t15\t95.0\tDRC
5\t1\t1\t1\t1\t2\t55\t10\t60\t15\t85.0\terror:
5\t1\t1\t1\t2\t1\t10\t35\t80\t15\t90.0\tclearance";
        let (text, boxes, avg) = parse_tesseract_tsv(sample);
        assert_eq!(text, "DRC error:\nclearance");
        assert_eq!(boxes.len(), 3);
        assert!((avg - 90.0).abs() < 0.01);
    }
}
