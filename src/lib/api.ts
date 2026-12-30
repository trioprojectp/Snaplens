import { invoke } from "@tauri-apps/api/core";
import { save } from "@tauri-apps/plugin-dialog";
import type {
  AppSettings,
  BufferStats,
  CaptureMode,
  CropRect,
  HotkeyCheckResult,
  OcrResult,
  PendingCapture,
  Point2D,
  SnipFull,
  SnipMeta,
  TesseractStatus,
} from "../types/snaplens";

export const api = {
  getSettings: () => invoke<AppSettings>("get_settings"),
  updateSettings: (newSettings: AppSettings) =>
    invoke<AppSettings>("update_settings", { newSettings }),
  checkHotkey: (shortcut: string) =>
    invoke<HotkeyCheckResult>("check_hotkey", { shortcut }),

  startCapture: (mode: CaptureMode, delaySeconds = 0, monitorId?: number) =>
    invoke<void>("start_capture", { mode, delaySeconds, monitorId }),
  getPendingCapture: () => invoke<PendingCapture | null>("get_pending_capture"),
  cancelCapture: () => invoke<void>("cancel_capture"),
  commitRegionCapture: (rect: CropRect) =>
    invoke<SnipMeta>("commit_region_capture", { rect }),
  commitFreeformCapture: (points: Point2D[]) =>
    invoke<SnipMeta>("commit_freeform_capture", { points }),
  commitWindowCapture: (windowId: number, fallbackRect?: CropRect) =>
    invoke<SnipMeta>("commit_window_capture", { windowId, fallbackRect }),

  listHistory: () => invoke<SnipMeta[]>("list_history"),
  getSnip: (id: string) => invoke<SnipFull>("get_snip", { id }),
  getBufferStats: () => invoke<BufferStats>("get_buffer_stats"),
  updateSnipImage: (id: string, dataUrl: string) =>
    invoke<SnipMeta>("update_snip_image", { id, dataUrl }),
  toggleKeepSnip: (id: string) => invoke<SnipMeta>("toggle_keep_snip", { id }),
  deleteSnip: (id: string) => invoke<void>("delete_snip", { id }),
  wipeHistory: (keepStarred: boolean) =>
    invoke<void>("wipe_history", { keepStarred }),

  copySnipImage: (id: string, overrideDataUrl?: string) =>
    invoke<void>("copy_snip_image", { id, overrideDataUrl }),
  copyText: (text: string) =>
    invoke<void>("copy_text_to_clipboard", { text }),
  copySnipBoth: (id: string, ocrText: string) =>
    invoke<string>("copy_snip_both", { id, ocrText }),
  pasteFromClipboard: () => invoke<SnipMeta>("paste_from_clipboard"),

  saveSnipWithDialog: async (id: string, overrideDataUrl?: string) => {
    const suggested = await invoke<string>("get_suggested_save_name", { id });
    const filePath = await save({
      defaultPath: suggested,
      filters: [
        { name: "PNG Image", extensions: ["png"] },
        { name: "JPEG Image", extensions: ["jpg", "jpeg"] },
        { name: "WebP Image", extensions: ["webp"] },
      ],
    });
    if (!filePath) return null;
    return invoke<SnipMeta>("save_snip_to_file", {
      id,
      filePath,
      overrideDataUrl,
    });
  },

  checkTesseract: () => invoke<TesseractStatus>("check_tesseract"),
  runOcr: (id: string, overrideDataUrl?: string, forceInvert?: boolean) =>
    invoke<OcrResult>("run_ocr", { id, overrideDataUrl, forceInvert }),

  openPinWindow: (id: string) => invoke<void>("open_pin_window", { id }),
  openMainAndRoute: (action: string, id?: string) =>
    invoke<void>("open_main_and_route", { action, id }),
  closeRadial: () => invoke<void>("close_radial"),
  verifyNetworkEndpoint: (url: string) =>
    invoke<string>("verify_network_endpoint", { url }),
};

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}
