export type CaptureMode = "region" | "freeform" | "window" | "fullscreen";
export type ThemeMode = "system" | "light" | "dark";
export type AfterCaptureAction = "donut" | "editor" | "history";
export type ImageFormat = "png" | "jpeg" | "webp";

export interface AppSettings {
  hotkey: string;
  defaultMode: CaptureMode;
  delaySeconds: number;
  autoCopy: boolean;
  afterCapture: AfterCaptureAction;
  maxHistoryItems: number;
  maxRamMb: number;
  autoSaveEnabled: boolean;
  defaultSaveDir: string | null;
  defaultSaveFormat: ImageFormat;
  localOnlyLock: boolean;
  theme: ThemeMode;
  ocrDarkModeAutoInvert: boolean;
  tesseractPath: string | null;
}

export interface SnipMeta {
  id: string;
  createdAt: string;
  width: number;
  height: number;
  sizeBytes: number;
  mode: CaptureMode;
  kept: boolean;
  tag: string;
  thumbnailDataUrl: string;
  hasOcr: boolean;
  ocrPreview: string | null;
  savedPath: string | null;
}

export interface SnipFull {
  meta: SnipMeta;
  imageDataUrl: string;
  ocrText: string | null;
}

export interface MonitorInfo {
  id: number;
  name: string;
  x: number;
  y: number;
  width: number;
  height: number;
  scaleFactor: number;
  isPrimary: boolean;
}

export interface WindowInfo {
  id: number;
  appName: string;
  title: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface PendingCapture {
  captureId: string;
  mode: CaptureMode;
  monitor: MonitorInfo;
  imageDataUrl: string;
  width: number;
  height: number;
  windows: WindowInfo[];
}

export interface CropRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface Point2D {
  x: number;
  y: number;
}

export interface OcrWordBox {
  text: string;
  x: number;
  y: number;
  width: number;
  height: number;
  confidence: number;
}

export interface OcrResult {
  text: string;
  avgConfidence: number;
  wordBoxes: OcrWordBox[];
  usedDarkInversion: boolean;
  engine: string;
  recommendVlmFallback: boolean;
}

export interface TesseractStatus {
  available: boolean;
  version: string | null;
  path: string | null;
  installHint: string;
}

export interface HotkeyCheckResult {
  valid: boolean;
  normalized: string;
  warning: string | null;
  error: string | null;
}

export interface BufferStats {
  count: number;
  keptCount: number;
  totalBytes: number;
  maxItems: number;
  maxRamMb: number;
}

// Editor annotations
export type EditorTool =
  | "select"
  | "crop"
  | "pen"
  | "highlighter"
  | "rect"
  | "ellipse"
  | "line"
  | "arrow"
  | "text"
  | "redact"
  | "eraser";

export type RedactStyle = "blackout" | "pixelate" | "blur";

export type Annotation =
  | {
      id: string;
      kind: "pen" | "highlighter";
      points: Point2D[];
      color: string;
      size: number;
    }
  | {
      id: string;
      kind: "rect" | "ellipse" | "line" | "arrow";
      x1: number;
      y1: number;
      x2: number;
      y2: number;
      color: string;
      size: number;
      fill?: boolean;
    }
  | {
      id: string;
      kind: "text";
      x: number;
      y: number;
      text: string;
      color: string;
      fontSize: number;
      bgPill: boolean;
    }
  | {
      id: string;
      kind: "redact";
      x: number;
      y: number;
      width: number;
      height: number;
      style: RedactStyle;
    };
