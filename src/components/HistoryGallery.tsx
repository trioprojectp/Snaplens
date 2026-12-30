import React from "react";
import {
  Copy,
  Crop,
  FileText,
  Pin,
  Save,
  Star,
  Trash2,
  HardDrive,
} from "lucide-react";
import { formatBytes } from "../lib/api";
import type { SnipMeta } from "../types/snaplens";

interface HistoryGalleryProps {
  items: SnipMeta[];
  onOpenEditor: (id: string) => void;
  onCopy: (id: string) => void;
  onOcr: (id: string) => void;
  onPin: (id: string) => void;
  onSave: (id: string) => void;
  onToggleKeep: (id: string) => void;
  onDelete: (id: string) => void;
}

export const HistoryGallery: React.FC<HistoryGalleryProps> = ({
  items,
  onOpenEditor,
  onCopy,
  onOcr,
  onPin,
  onSave,
  onToggleKeep,
  onDelete,
}) => {
  if (items.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center h-full text-center px-6 py-16">
        <div className="w-16 h-16 rounded-2xl bg-[var(--accent-soft)] text-[var(--accent)] flex items-center justify-center mb-4">
          <Crop className="w-8 h-8" />
        </div>
        <h3 className="text-base font-semibold">RAM History is Empty</h3>
        <p className="text-xs text-[var(--text-muted)] max-w-sm mt-1.5 leading-relaxed">
          Press <kbd className="px-1.5 py-0.5 rounded bg-[var(--surface-muted)] font-mono">Ctrl+Alt+S</kbd>{" "}
          to capture a region, freeform lasso, window, or full screen — or paste an image from your
          clipboard. Nothing is saved to disk unless you choose Save.
        </p>
      </div>
    );
  }

  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 p-5 overflow-y-auto h-full content-start">
      {items.map((item) => (
        <div
          key={item.id}
          className="group rounded-2xl border border-[var(--border)] bg-[var(--surface-solid)] overflow-hidden shadow-sm hover:shadow-md hover:border-[var(--accent)]/50 transition flex flex-col"
        >
          {/* Async-decoded Thumbnail Card */}
          <div
            onClick={() => onOpenEditor(item.id)}
            className="relative h-40 checkerboard flex items-center justify-center overflow-hidden cursor-pointer"
          >
            <img
              src={item.thumbnailDataUrl}
              alt={item.tag}
              decoding="async"
              className="max-w-full max-h-full object-contain group-hover:scale-[1.02] transition-transform"
            />
            <span className="absolute top-2 left-2 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-slate-950/80 text-white backdrop-blur">
              {item.tag}
            </span>
            {item.savedPath && (
              <span
                className="absolute top-2 right-2 p-1 rounded-full bg-emerald-600/90 text-white"
                title={`Saved: ${item.savedPath}`}
              >
                <HardDrive className="w-3 h-3" />
              </span>
            )}
            <button
              onClick={(e) => {
                e.stopPropagation();
                onToggleKeep(item.id);
              }}
              className={`absolute bottom-2 right-2 p-1.5 rounded-lg backdrop-blur border transition ${
                item.kept
                  ? "bg-amber-500/90 border-amber-300 text-slate-950"
                  : "bg-slate-950/70 border-white/15 text-slate-200 opacity-0 group-hover:opacity-100"
              }`}
              title={item.kept ? "Kept in RAM (won't auto-evict)" : "Keep / Star in RAM"}
            >
              <Star className={`w-3.5 h-3.5 ${item.kept ? "fill-slate-950" : ""}`} />
            </button>
          </div>

          {/* Metadata & Actions */}
          <div className="p-3 flex flex-col gap-2">
            <div className="flex items-center justify-between text-[11px] text-[var(--text-muted)]">
              <span className="font-mono">
                {item.width}×{item.height} · {formatBytes(item.sizeBytes)}
              </span>
              <span>{item.createdAt.split(" ")[1]}</span>
            </div>

            {item.ocrPreview && (
              <p className="text-[11px] font-mono text-[var(--text-muted)] truncate bg-[var(--surface-muted)] px-2 py-1 rounded-lg">
                {item.ocrPreview}
              </p>
            )}

            <div className="flex items-center justify-between gap-1 pt-0.5">
              <div className="flex items-center gap-0.5">
                <button
                  onClick={() => onOpenEditor(item.id)}
                  className="p-1.5 rounded-lg hover:bg-[var(--surface-muted)] text-[var(--text)]"
                  title="Cut & Edit"
                >
                  <Crop className="w-3.5 h-3.5" />
                </button>
                <button
                  onClick={() => onCopy(item.id)}
                  className="p-1.5 rounded-lg hover:bg-[var(--surface-muted)] text-[var(--text)]"
                  title="Copy image"
                >
                  <Copy className="w-3.5 h-3.5" />
                </button>
                <button
                  onClick={() => onOcr(item.id)}
                  className="p-1.5 rounded-lg hover:bg-[var(--surface-muted)] text-[var(--text)]"
                  title="Smart OCR"
                >
                  <FileText className="w-3.5 h-3.5" />
                </button>
                <button
                  onClick={() => onPin(item.id)}
                  className="p-1.5 rounded-lg hover:bg-[var(--surface-muted)] text-[var(--text)]"
                  title="Pin on top"
                >
                  <Pin className="w-3.5 h-3.5" />
                </button>
                <button
                  onClick={() => onSave(item.id)}
                  className="p-1.5 rounded-lg hover:bg-[var(--surface-muted)] text-[var(--text)]"
                  title="Save to disk"
                >
                  <Save className="w-3.5 h-3.5" />
                </button>
              </div>
              <button
                onClick={() => onDelete(item.id)}
                className="p-1.5 rounded-lg hover:bg-rose-500/15 text-rose-400"
                title="Delete & zeroize from RAM"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        </div>
      ))}
    </div>
  );
};
