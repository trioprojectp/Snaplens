# SnapLens

A lightweight, cross-platform (**Windows & Linux**), **RAM-first**, privacy-first visual debugging utility — with a **Filee-inspired radial donut menu**, full Windows Snipping Tool capture/cut/edit/clipboard workflows, and **Tesseract-first OCR**.

> **Phase 1 (Core App):** Fullscreen, Window, Region, and Freeform screenshot capture with delay; RAM-only snip history with explicit Save/Keep option; Cut/Crop & Annotation Editor (Pen, Highlighter, Shapes, Arrows, Text, Eraser, Manual Redact/Blur/Pixelate, Undo/Redo); full Clipboard (auto-copy, copy image, copy OCR text, paste image from clipboard); Always-on-Top Pin windows; `Ctrl+Alt+S` customizable global hotkey; Local-Only Lock transport gate.

## Features

- **All Windows Snipping Tool essentials:** Region (rectangular), Freeform (lasso), Window, and Fullscreen capture modes + 0s / 3s / 5s / 10s delay.
- **Cut & Edit Studio:** Crop/Cut with live handles, Pen, Highlighter, Rectangle/Ellipse/Line/Arrow (Shift-constrain), Text annotations, Eraser, manual Redact (Solid Blackout / Pixelate / Blur), Undo/Redo (`Ctrl+Z` / `Ctrl+Y`), and zoom/pan.
- **Full Clipboard support:** Optional auto-copy on capture, Copy Image (`Ctrl+C`), Copy OCR Text, Copy Image + Text (multi-format best effort), and **Paste image from clipboard** directly into the editor.
- **Filee-style Radial Donut Menu:** Cursor-following, transparent floating ring with `Tab` / scroll wheel page flip and single-key shortcuts (`C`, `E`, `T`, `R`, `P`, `S`, `Esc`).
- **RAM-Only by Default + Save/Keep Option:** Stores the last ~10 snips purely in volatile memory (`zeroize` on eviction/exit) with zero junk files — plus explicit **Save** (PNG/JPEG/WebP) and **Keep/Star** (prevent eviction).
- **Always-on-Top Pin Windows:** Float any snip over your IDE or CAD tool with drag, wheel zoom, and opacity control.
- **Tesseract-First OCR:** Fast local text extraction with dark-mode preprocessing and word bounding boxes. (VLM fallback & contextual VLM PII redaction via `llama.cpp` are planned for Phase 2.)
- **Hard Local-Only Lock:** Rust-side loopback allowlist + strict WebView CSP blocks non-local network egress.
- **Unified Hotkey:** Default `Ctrl+Alt+S` (customizable in Settings with conflict warning for JetBrains IDEs).

## Prerequisites

### Windows
- **Node.js LTS** (`winget install OpenJS.NodeJS.LTS`)
- **Rust (`rustup`)** (`winget install Rustlang.Rustup`)
- **Visual Studio 2022 Build Tools** (Desktop development with C++ workload)
- **WebView2 Runtime** (pre-installed on Windows 10/11)
- **Optional — Tesseract OCR** (`winget install UB-Mannheim.TesseractOCR`)

### Linux (Ubuntu / Debian)
```bash
sudo apt update && sudo apt install -y \
  libwebkit2gtk-4.1-dev build-essential curl wget file libxdo-dev libssl-dev \
  libayatana-appindicator3-dev librsvg2-dev libx11-dev libxcb1-dev \
  libxrandr-dev libxkbcommon-dev libdbus-1-dev libpipewire-0.3-dev \
  tesseract-ocr tesseract-ocr-eng
```
Also install **Node.js LTS** and **Rust (`rustup`)**.

## Development

```bash
npm install
npm run tauri dev
```

## Build & Test

```bash
# Run Rust unit tests
cd src-tauri && cargo test

# Type-check & build frontend
npm run build

# Build production installer/bundle
npm run tauri build
```

## Keyboard Shortcuts

| Shortcut | Action |
| :--- | :--- |
| `Ctrl+Alt+S` | New capture (global, customizable in Settings) |
| `Ctrl+C` | Copy flattened image to clipboard |
| `Ctrl+V` | Paste image from clipboard into Editor |
| `Ctrl+S` | Save / Keep screenshot to disk |
| `Ctrl+Z` / `Ctrl+Y` | Undo / Redo annotation |
| `Tab` / Scroll (in Donut Menu) | Flip radial menu page |
| `Esc` | Cancel capture / close active overlay |
