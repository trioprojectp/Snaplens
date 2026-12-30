import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  ArrowLeft,
  ArrowUpRight,
  Check,
  Circle,
  Copy,
  Crop,
  Eraser,
  FileText,
  Highlighter,
  Minus,
  MousePointer2,
  Pen,
  Pin,
  Plus,
  Redo2,
  Save,
  ShieldAlert,
  Square,
  Star,
  Trash2,
  Type,
  Undo2,
  X,
} from "lucide-react";
import { api } from "../lib/api";
import {
  drawAnnotationOnContext,
  flattenImageToDataUrl,
  hitTestAnnotation,
  loadHtmlImage,
} from "../lib/canvasExport";
import type {
  Annotation,
  CropRect,
  EditorTool,
  Point2D,
  RedactStyle,
  SnipFull,
} from "../types/snaplens";

interface EditorStudioProps {
  snip: SnipFull;
  initialTool?: EditorTool;
  onBack: () => void;
  onUpdated: (updated: SnipFull) => void;
  onRunOcr: (overrideDataUrl?: string) => void;
  onNotify: (msg: string) => void;
}

const COLORS = [
  "#ef4444",
  "#f59e0b",
  "#10b981",
  "#3b82f6",
  "#a855f7",
  "#ec4899",
  "#f8fafc",
  "#0f172a",
];

const HIGHLIGHT_COLORS = ["#facc15", "#4ade80", "#38bdf8", "#f472b6", "#fb923c"];

export const EditorStudio: React.FC<EditorStudioProps> = ({
  snip,
  initialTool = "pen",
  onBack,
  onUpdated,
  onRunOcr,
  onNotify,
}) => {
  const [baseUrl, setBaseUrl] = useState(snip.imageDataUrl);
  const [imgEl, setImgEl] = useState<HTMLImageElement | null>(null);
  const [tool, setTool] = useState<EditorTool>(initialTool);
  const [color, setColor] = useState("#ef4444");
  const [hlColor, setHlColor] = useState("#facc15");
  const [strokeSize, setStrokeSize] = useState(4);
  const [redactStyle, setRedactStyle] = useState<RedactStyle>("blackout");
  const [fontSize, setFontSize] = useState(22);
  const [textBgPill, setTextBgPill] = useState(true);
  const [zoom, setZoom] = useState(1);

  const [annotations, setAnnotations] = useState<Annotation[]>([]);
  const [undoStack, setUndoStack] = useState<Annotation[][]>([]);
  const [redoStack, setRedoStack] = useState<Annotation[][]>([]);
  const [draft, setDraft] = useState<Annotation | null>(null);
  const [cropRect, setCropRect] = useState<CropRect | null>(null);
  const [cropStart, setCropStart] = useState<Point2D | null>(null);
  const [textInput, setTextInput] = useState<{
    x: number;
    y: number;
    value: string;
  } | null>(null);
  const [copiedFlash, setCopiedFlash] = useState(false);

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const isDrawingRef = useRef(false);

  useEffect(() => {
    setBaseUrl(snip.imageDataUrl);
    setAnnotations([]);
    setUndoStack([]);
    setRedoStack([]);
    setCropRect(null);
  }, [snip.meta.id, snip.imageDataUrl]);

  useEffect(() => {
    setTool(initialTool);
  }, [initialTool]);

  useEffect(() => {
    let alive = true;
    loadHtmlImage(baseUrl)
      .then((img) => {
        if (!alive) return;
        setImgEl(img);
        // Auto-fit to workspace cleanly
        const wrap = wrapRef.current;
        if (wrap) {
          const fitX = (wrap.clientWidth - 64) / img.naturalWidth;
          const fitY = (wrap.clientHeight - 64) / img.naturalHeight;
          setZoom(Math.min(1, Math.max(0.15, Math.min(fitX, fitY))));
        }
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [baseUrl]);

  const redraw = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas || !imgEl) return;
    canvas.width = imgEl.naturalWidth;
    canvas.height = imgEl.naturalHeight;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(imgEl, 0, 0);

    for (const ann of annotations) {
      drawAnnotationOnContext(ctx, ann, imgEl);
    }
    if (draft) {
      drawAnnotationOnContext(ctx, draft, imgEl);
    }

    // Rule-of-thirds crop overlay
    if (tool === "crop" && cropRect && cropRect.width > 1 && cropRect.height > 1) {
      ctx.save();
      ctx.fillStyle = "rgba(8, 12, 22, 0.52)";
      ctx.beginPath();
      ctx.rect(0, 0, canvas.width, canvas.height);
      ctx.rect(cropRect.x, cropRect.y, cropRect.width, cropRect.height);
      ctx.fill("evenodd");

      ctx.strokeStyle = "#4da3ff";
      ctx.lineWidth = Math.max(2, 2 / zoom);
      ctx.strokeRect(cropRect.x, cropRect.y, cropRect.width, cropRect.height);

      // Rule of thirds lines
      ctx.strokeStyle = "rgba(255,255,255,0.45)";
      ctx.lineWidth = Math.max(1, 1 / zoom);
      for (const frac of [1 / 3, 2 / 3]) {
        const vx = cropRect.x + cropRect.width * frac;
        const hy = cropRect.y + cropRect.height * frac;
        ctx.beginPath();
        ctx.moveTo(vx, cropRect.y);
        ctx.lineTo(vx, cropRect.y + cropRect.height);
        ctx.moveTo(cropRect.x, hy);
        ctx.lineTo(cropRect.x + cropRect.width, hy);
        ctx.stroke();
      }
      ctx.restore();
    }
  }, [imgEl, annotations, draft, cropRect, tool, zoom]);

  useEffect(() => {
    redraw();
  }, [redraw]);

  const pushAnnotation = (ann: Annotation) => {
    setUndoStack((u) => [...u, annotations]);
    setRedoStack([]);
    setAnnotations((prev) => [...prev, ann]);
  };

  const handleUndo = useCallback(() => {
    if (undoStack.length === 0) return;
    const prev = undoStack[undoStack.length - 1];
    setUndoStack((u) => u.slice(0, -1));
    setRedoStack((r) => [...r, annotations]);
    setAnnotations(prev);
  }, [undoStack, annotations]);

  const handleRedo = useCallback(() => {
    if (redoStack.length === 0) return;
    const next = redoStack[redoStack.length - 1];
    setRedoStack((r) => r.slice(0, -1));
    setUndoStack((u) => [...u, annotations]);
    setAnnotations(next);
  }, [redoStack, annotations]);

  const getFlattened = useCallback(async () => {
    if (annotations.length === 0) return baseUrl;
    return flattenImageToDataUrl(baseUrl, annotations, null);
  }, [baseUrl, annotations]);

  const handleCopy = useCallback(async () => {
    const dataUrl = await getFlattened();
    await api.copySnipImage(snip.meta.id, dataUrl);
    setCopiedFlash(true);
    onNotify("Copied edited image to clipboard");
    setTimeout(() => setCopiedFlash(false), 1200);
  }, [getFlattened, snip.meta.id, onNotify]);

  const handleSave = useCallback(async () => {
    const dataUrl = await getFlattened();
    const meta = await api.saveSnipWithDialog(snip.meta.id, dataUrl);
    if (meta) {
      onUpdated({ ...snip, meta });
      onNotify(`Saved to ${meta.savedPath ?? "disk"}`);
    }
  }, [getFlattened, snip, onUpdated, onNotify]);

  const handleCommitToRam = async () => {
    const dataUrl = await getFlattened();
    const meta = await api.updateSnipImage(snip.meta.id, dataUrl);
    setBaseUrl(dataUrl);
    setAnnotations([]);
    setUndoStack([]);
    setRedoStack([]);
    onUpdated({ ...snip, meta, imageDataUrl: dataUrl });
    onNotify("Applied edits to RAM buffer");
  };

  const applyCrop = async () => {
    if (!cropRect || cropRect.width < 4 || cropRect.height < 4) return;
    const croppedUrl = await flattenImageToDataUrl(baseUrl, annotations, cropRect);
    const meta = await api.updateSnipImage(snip.meta.id, croppedUrl);
    setBaseUrl(croppedUrl);
    setAnnotations([]);
    setUndoStack([]);
    setRedoStack([]);
    setCropRect(null);
    setTool("pen");
    onUpdated({ ...snip, meta, imageDataUrl: croppedUrl });
    onNotify(`Cropped to ${meta.width}×${meta.height}`);
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (textInput) return;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z") {
        e.preventDefault();
        if (e.shiftKey) handleRedo();
        else handleUndo();
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "y") {
        e.preventDefault();
        handleRedo();
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "c") {
        e.preventDefault();
        handleCopy();
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") {
        e.preventDefault();
        handleSave();
      } else if (e.key === "Enter" && tool === "crop" && cropRect) {
        applyCrop();
      } else if (e.key === "Escape") {
        if (cropRect) setCropRect(null);
        else onBack();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [textInput, handleUndo, handleRedo, handleCopy, handleSave, tool, cropRect, onBack]);

  const toImagePoint = (e: React.PointerEvent<HTMLCanvasElement>): Point2D => {
    const canvas = canvasRef.current!;
    const rect = canvas.getBoundingClientRect();
    return {
      x: ((e.clientX - rect.left) / rect.width) * canvas.width,
      y: ((e.clientY - rect.top) / rect.height) * canvas.height,
    };
  };

  const onPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (e.button !== 0 || !imgEl) return;
    const pt = toImagePoint(e);

    if (tool === "text") {
      setTextInput({ x: pt.x, y: pt.y, value: "" });
      return;
    }

    if (tool === "eraser") {
      const idx = [...annotations].reverse().findIndex((a) => hitTestAnnotation(a, pt.x, pt.y));
      if (idx !== -1) {
        const realIdx = annotations.length - 1 - idx;
        setUndoStack((u) => [...u, annotations]);
        setRedoStack([]);
        setAnnotations((prev) => prev.filter((_, i) => i !== realIdx));
      }
      isDrawingRef.current = true;
      return;
    }

    isDrawingRef.current = true;
    const id = crypto.randomUUID();

    if (tool === "crop") {
      setCropStart(pt);
      setCropRect({ x: pt.x, y: pt.y, width: 0, height: 0 });
    } else if (tool === "pen") {
      setDraft({ id, kind: "pen", points: [pt], color, size: strokeSize });
    } else if (tool === "highlighter") {
      setDraft({
        id,
        kind: "highlighter",
        points: [pt],
        color: hlColor,
        size: Math.max(14, strokeSize * 4),
      });
    } else if (tool === "rect" || tool === "ellipse" || tool === "line" || tool === "arrow") {
      setDraft({
        id,
        kind: tool,
        x1: pt.x,
        y1: pt.y,
        x2: pt.x,
        y2: pt.y,
        color,
        size: strokeSize,
      });
    } else if (tool === "redact") {
      setDraft({
        id,
        kind: "redact",
        x: pt.x,
        y: pt.y,
        width: 1,
        height: 1,
        style: redactStyle,
      });
    }
  };

  const onPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!isDrawingRef.current || !imgEl) return;
    const pt = toImagePoint(e);

    if (tool === "eraser") {
      const hitIdx = [...annotations].reverse().findIndex((a) => hitTestAnnotation(a, pt.x, pt.y));
      if (hitIdx !== -1) {
        const realIdx = annotations.length - 1 - hitIdx;
        setAnnotations((prev) => prev.filter((_, i) => i !== realIdx));
      }
      return;
    }

    if (tool === "crop" && cropStart) {
      const x = Math.max(0, Math.min(cropStart.x, pt.x));
      const y = Math.max(0, Math.min(cropStart.y, pt.y));
      const x2 = Math.min(imgEl.naturalWidth, Math.max(cropStart.x, pt.x));
      const y2 = Math.min(imgEl.naturalHeight, Math.max(cropStart.y, pt.y));
      setCropRect({ x, y, width: x2 - x, height: y2 - y });
      return;
    }

    if (!draft) return;

    if (draft.kind === "pen" || draft.kind === "highlighter") {
      setDraft({ ...draft, points: [...draft.points, pt] });
    } else if (draft.kind === "rect" || draft.kind === "ellipse" || draft.kind === "line" || draft.kind === "arrow") {
      let x2 = pt.x;
      let y2 = pt.y;
      if (e.shiftKey) {
        const dx = pt.x - draft.x1;
        const dy = pt.y - draft.y1;
        if (draft.kind === "rect" || draft.kind === "ellipse") {
          const s = Math.max(Math.abs(dx), Math.abs(dy));
          x2 = draft.x1 + Math.sign(dx || 1) * s;
          y2 = draft.y1 + Math.sign(dy || 1) * s;
        } else {
          const ang = Math.round(Math.atan2(dy, dx) / (Math.PI / 4)) * (Math.PI / 4);
          const len = Math.hypot(dx, dy);
          x2 = draft.x1 + Math.cos(ang) * len;
          y2 = draft.y1 + Math.sin(ang) * len;
        }
      }
      setDraft({ ...draft, x2, y2 });
    } else if (draft.kind === "redact") {
      const x = Math.min(draft.x, pt.x);
      const y = Math.min(draft.y, pt.y);
      setDraft({
        ...draft,
        x,
        y,
        width: Math.max(4, Math.abs(pt.x - draft.x)),
        height: Math.max(4, Math.abs(pt.y - draft.y)),
      });
    }
  };

  const onPointerUp = () => {
    isDrawingRef.current = false;
    setCropStart(null);
    if (draft) {
      pushAnnotation(draft);
      setDraft(null);
    }
  };

  const commitText = () => {
    if (textInput && textInput.value.trim()) {
      pushAnnotation({
        id: crypto.randomUUID(),
        kind: "text",
        x: textInput.x,
        y: textInput.y,
        text: textInput.value,
        color,
        fontSize,
        bgPill: textBgPill,
      });
    }
    setTextInput(null);
  };

  const tools: { id: EditorTool; label: string; icon: React.ReactNode }[] = [
    { id: "select", label: "Pan / Inspect", icon: <MousePointer2 className="w-4 h-4" /> },
    { id: "crop", label: "Cut / Crop", icon: <Crop className="w-4 h-4" /> },
    { id: "pen", label: "Pen", icon: <Pen className="w-4 h-4" /> },
    { id: "highlighter", label: "Highlighter", icon: <Highlighter className="w-4 h-4" /> },
    { id: "rect", label: "Rectangle", icon: <Square className="w-4 h-4" /> },
    { id: "ellipse", label: "Ellipse", icon: <Circle className="w-4 h-4" /> },
    { id: "line", label: "Line", icon: <Minus className="w-4 h-4" /> },
    { id: "arrow", label: "Arrow", icon: <ArrowUpRight className="w-4 h-4" /> },
    { id: "text", label: "Text", icon: <Type className="w-4 h-4" /> },
    { id: "redact", label: "Redact / Blur", icon: <ShieldAlert className="w-4 h-4" /> },
    { id: "eraser", label: "Eraser", icon: <Eraser className="w-4 h-4" /> },
  ];

  const hasDirty = annotations.length > 0;

  return (
    <div className="flex flex-col h-full w-full bg-[var(--bg)] text-[var(--text)]">
      {/* Top Studio Header */}
      <div className="flex items-center justify-between gap-2 px-4 py-2.5 border-b border-[var(--border)] bg-[var(--surface-solid)]">
        <div className="flex items-center gap-2">
          <button
            onClick={onBack}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl text-xs font-medium hover:bg-[var(--surface-muted)] transition"
          >
            <ArrowLeft className="w-4 h-4" />
            History
          </button>
          <div className="w-px h-5 bg-[var(--border)]" />
          <span className="text-xs font-mono text-[var(--text-muted)]">
            {imgEl ? `${imgEl.naturalWidth} × ${imgEl.naturalHeight} px` : ""}
          </span>
          <button
            onClick={async () => {
              const meta = await api.toggleKeepSnip(snip.meta.id);
              onUpdated({ ...snip, meta });
              onNotify(meta.kept ? "Starred (protected from RAM eviction)" : "Unstarred");
            }}
            className={`p-1.5 rounded-lg hover:bg-[var(--surface-muted)] transition ${
              snip.meta.kept ? "text-amber-400" : "text-[var(--text-muted)]"
            }`}
            title="Keep / Star in RAM buffer"
          >
            <Star className={`w-4 h-4 ${snip.meta.kept ? "fill-amber-400" : ""}`} />
          </button>
        </div>

        {/* Center Undo/Redo */}
        <div className="flex items-center gap-1">
          <button
            onClick={handleUndo}
            disabled={undoStack.length === 0}
            className="p-1.5 rounded-lg hover:bg-[var(--surface-muted)] disabled:opacity-35 transition"
            title="Undo (Ctrl+Z)"
          >
            <Undo2 className="w-4 h-4" />
          </button>
          <button
            onClick={handleRedo}
            disabled={redoStack.length === 0}
            className="p-1.5 rounded-lg hover:bg-[var(--surface-muted)] disabled:opacity-35 transition"
            title="Redo (Ctrl+Y)"
          >
            <Redo2 className="w-4 h-4" />
          </button>
          {hasDirty && (
            <>
              <button
                onClick={() => {
                  setUndoStack((u) => [...u, annotations]);
                  setAnnotations([]);
                }}
                className="p-1.5 rounded-lg hover:bg-rose-500/15 text-rose-400 transition"
                title="Clear all annotations"
              >
                <Trash2 className="w-4 h-4" />
              </button>
              <button
                onClick={handleCommitToRam}
                className="ml-1 inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-medium bg-emerald-500/15 text-emerald-500 hover:bg-emerald-500/25 transition"
                title="Flatten edits back into RAM snip"
              >
                <Check className="w-3.5 h-3.5" />
                Apply
              </button>
            </>
          )}
        </div>

        {/* Right Quick Actions */}
        <div className="flex items-center gap-1.5">
          <button
            onClick={async () => {
              const dataUrl = await getFlattened();
              onRunOcr(dataUrl);
            }}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl text-xs font-medium border border-[var(--border)] hover:bg-[var(--surface-muted)] transition"
            title="Extract text with Tesseract OCR"
          >
            <FileText className="w-3.5 h-3.5" />
            OCR
          </button>
          <button
            onClick={() => api.openPinWindow(snip.meta.id)}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl text-xs font-medium border border-[var(--border)] hover:bg-[var(--surface-muted)] transition"
            title="Pin always on top"
          >
            <Pin className="w-3.5 h-3.5" />
            Pin
          </button>
          <button
            onClick={handleSave}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl text-xs font-medium border border-[var(--border)] hover:bg-[var(--surface-muted)] transition"
            title="Save screenshot to disk (Ctrl+S)"
          >
            <Save className="w-3.5 h-3.5" />
            Save
          </button>
          <button
            onClick={handleCopy}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold bg-[var(--accent)] text-white hover:opacity-90 transition"
            title="Copy flattened image (Ctrl+C)"
          >
            {copiedFlash ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
            {copiedFlash ? "Copied" : "Copy"}
          </button>
        </div>
      </div>

      {/* Floating Pill Toolbar (Filee-inspired micro-bar) */}
      <div className="flex flex-wrap items-center justify-center gap-2 px-4 py-2 border-b border-[var(--border)] bg-[var(--surface)]">
        <div className="flex items-center gap-0.5 p-1 rounded-xl bg-[var(--surface-muted)]">
          {tools.map((t) => (
            <button
              key={t.id}
              onClick={() => {
                setTool(t.id);
                if (t.id !== "crop") setCropRect(null);
              }}
              className={`p-2 rounded-lg transition ${
                tool === t.id
                  ? "bg-[var(--accent)] text-white shadow-sm"
                  : "text-[var(--text-muted)] hover:text-[var(--text)] hover:bg-white/10"
              }`}
              title={t.label}
            >
              {t.icon}
            </button>
          ))}
        </div>

        {/* Contextual Tool Options */}
        {tool === "crop" && (
          <div className="flex items-center gap-1.5 px-2 py-1 rounded-xl bg-[var(--surface-muted)] text-xs">
            <span className="text-[var(--text-muted)]">
              {cropRect
                ? `${Math.round(cropRect.width)}×${Math.round(cropRect.height)} px`
                : "Drag on image to cut"}
            </span>
            {cropRect && cropRect.width >= 4 && (
              <>
                <button
                  onClick={applyCrop}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-500 text-white font-medium hover:opacity-90"
                >
                  <Check className="w-3.5 h-3.5" />
                  Apply Crop
                </button>
                <button
                  onClick={() => setCropRect(null)}
                  className="p-1 rounded-lg hover:bg-white/10 text-[var(--text-muted)]"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </>
            )}
          </div>
        )}

        {tool === "redact" && (
          <div className="flex items-center gap-1 p-1 rounded-xl bg-[var(--surface-muted)] text-xs">
            {(["blackout", "pixelate", "blur"] as RedactStyle[]).map((st) => (
              <button
                key={st}
                onClick={() => setRedactStyle(st)}
                className={`px-2.5 py-1 rounded-lg capitalize font-medium transition ${
                  redactStyle === st
                    ? "bg-amber-500 text-slate-950"
                    : "text-[var(--text-muted)] hover:text-[var(--text)]"
                }`}
              >
                {st}
              </button>
            ))}
          </div>
        )}

        {(tool === "pen" ||
          tool === "rect" ||
          tool === "ellipse" ||
          tool === "line" ||
          tool === "arrow" ||
          tool === "text") && (
          <div className="flex items-center gap-1.5 px-2 py-1 rounded-xl bg-[var(--surface-muted)]">
            {COLORS.map((c) => (
              <button
                key={c}
                onClick={() => setColor(c)}
                style={{ backgroundColor: c }}
                className={`w-4 h-4 rounded-full border transition ${
                  color === c ? "scale-125 border-white ring-2 ring-[var(--accent)]" : "border-white/25"
                }`}
                title={c}
              />
            ))}
            <input
              type="color"
              value={color}
              onChange={(e) => setColor(e.target.value)}
              className="w-5 h-5 rounded cursor-pointer border-0 bg-transparent p-0"
              title="Custom color"
            />
          </div>
        )}

        {tool === "highlighter" && (
          <div className="flex items-center gap-1.5 px-2 py-1 rounded-xl bg-[var(--surface-muted)]">
            {HIGHLIGHT_COLORS.map((c) => (
              <button
                key={c}
                onClick={() => setHlColor(c)}
                style={{ backgroundColor: c }}
                className={`w-4 h-4 rounded-full border transition ${
                  hlColor === c ? "scale-125 border-white ring-2 ring-[var(--accent)]" : "border-white/25"
                }`}
              />
            ))}
          </div>
        )}

        {(tool === "pen" ||
          tool === "highlighter" ||
          tool === "rect" ||
          tool === "ellipse" ||
          tool === "line" ||
          tool === "arrow") && (
          <div className="flex items-center gap-2 px-2.5 py-1 rounded-xl bg-[var(--surface-muted)] text-xs">
            <span className="text-[var(--text-muted)]">Size</span>
            <input
              type="range"
              min={1}
              max={16}
              value={strokeSize}
              onChange={(e) => setStrokeSize(Number(e.target.value))}
              className="w-16 accent-[var(--accent)]"
            />
            <span className="font-mono w-4 text-right">{strokeSize}</span>
          </div>
        )}

        {tool === "text" && (
          <div className="flex items-center gap-2 px-2.5 py-1 rounded-xl bg-[var(--surface-muted)] text-xs">
            <input
              type="range"
              min={12}
              max={48}
              value={fontSize}
              onChange={(e) => setFontSize(Number(e.target.value))}
              className="w-16 accent-[var(--accent)]"
            />
            <span className="font-mono">{fontSize}px</span>
            <button
              onClick={() => setTextBgPill((b) => !b)}
              className={`px-2 py-0.5 rounded font-medium ${
                textBgPill ? "bg-[var(--accent)] text-white" : "border border-[var(--border)]"
              }`}
            >
              Pill BG
            </button>
          </div>
        )}

        {/* Zoom Controls */}
        <div className="flex items-center gap-1 px-2 py-1 rounded-xl bg-[var(--surface-muted)] text-xs ml-auto">
          <button
            onClick={() => setZoom((z) => Math.max(0.15, +(z - 0.15).toFixed(2)))}
            className="p-0.5 rounded hover:bg-white/10"
          >
            <Minus className="w-3.5 h-3.5" />
          </button>
          <button
            onClick={() => setZoom(1)}
            className="font-mono px-1 hover:text-[var(--accent)]"
            title="Reset to 100%"
          >
            {Math.round(zoom * 100)}%
          </button>
          <button
            onClick={() => setZoom((z) => Math.min(4, +(z + 0.15).toFixed(2)))}
            className="p-0.5 rounded hover:bg-white/10"
          >
            <Plus className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Canvas Workspace */}
      <div
        ref={wrapRef}
        className="relative flex-1 overflow-auto flex items-center justify-center p-8"
        onWheel={(e) => {
          if (e.ctrlKey) {
            e.preventDefault();
            setZoom((z) => Math.max(0.15, Math.min(4, +(z - e.deltaY * 0.001).toFixed(2))));
          }
        }}
      >
        <div className="relative shadow-2xl rounded-md overflow-hidden checkerboard">
          <canvas
            ref={canvasRef}
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerUp}
            onPointerLeave={onPointerUp}
            style={{
              width: imgEl ? imgEl.naturalWidth * zoom : undefined,
              height: imgEl ? imgEl.naturalHeight * zoom : undefined,
              cursor:
                tool === "select"
                  ? "default"
                  : tool === "text"
                  ? "text"
                  : tool === "eraser"
                  ? "cell"
                  : "crosshair",
            }}
            className="block touch-none"
          />

          {/* Floating inline text annotation input */}
          {textInput && imgEl && (
            <div
              className="absolute z-20"
              style={{
                left: textInput.x * zoom,
                top: textInput.y * zoom,
              }}
            >
              <textarea
                autoFocus
                value={textInput.value}
                onChange={(e) => setTextInput({ ...textInput, value: e.target.value })}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.shiftKey) {
                    e.preventDefault();
                    commitText();
                  } else if (e.key === "Escape") {
                    setTextInput(null);
                  }
                }}
                onBlur={commitText}
                rows={2}
                placeholder="Type & press Enter"
                className="min-w-[160px] rounded-lg px-2 py-1 text-sm font-semibold bg-slate-950/90 text-white border border-sky-400 outline-none shadow-lg"
                style={{ color }}
              />
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
