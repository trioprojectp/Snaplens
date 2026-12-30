import React, { useEffect, useState } from "react";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { Copy, Minus, Plus, X } from "lucide-react";
import { api } from "../lib/api";
import type { SnipFull } from "../types/snaplens";

interface PinViewProps {
  snipId: string;
}

export const PinView: React.FC<PinViewProps> = ({ snipId }) => {
  const [snip, setSnip] = useState<SnipFull | null>(null);
  const [opacity, setOpacity] = useState(1);
  const [zoom, setZoom] = useState(1);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    document.documentElement.classList.add("transparent-window");
    api.getSnip(snipId).then(setSnip).catch(() => {});
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") getCurrentWindow().close();
    };
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
      document.documentElement.classList.remove("transparent-window");
    };
  }, [snipId]);

  if (!snip) return null;

  return (
    <div
      className="group relative w-screen h-screen overflow-hidden rounded-xl border border-sky-400/50 shadow-2xl bg-slate-950/90"
      style={{ opacity }}
      onWheel={(e) => {
        if (e.ctrlKey || e.shiftKey) {
          setOpacity((o) => Math.max(0.25, Math.min(1, o - e.deltaY * 0.001)));
        } else {
          setZoom((z) => Math.max(0.4, Math.min(4, z - e.deltaY * 0.0015)));
        }
      }}
      onDoubleClick={() => getCurrentWindow().close()}
    >
      {/* Draggable image surface */}
      <div
        data-tauri-drag-region
        className="w-full h-full flex items-center justify-center overflow-hidden cursor-move"
      >
        <img
          src={snip.imageDataUrl}
          alt="Pinned Snip"
          data-tauri-drag-region
          className="max-w-full max-h-full object-contain transition-transform duration-75"
          style={{ transform: `scale(${zoom})` }}
          draggable={false}
        />
      </div>

      {/* Hover micro-controls */}
      <div className="opacity-0 group-hover:opacity-100 transition-opacity absolute top-2 right-2 flex items-center gap-1 px-1.5 py-1 rounded-xl bg-slate-950/85 backdrop-blur border border-white/15 text-white shadow">
        <button
          onClick={() => setOpacity((o) => Math.max(0.3, +(o - 0.15).toFixed(2)))}
          className="p-1 rounded hover:bg-white/15"
          title="Decrease opacity"
        >
          <Minus className="w-3 h-3" />
        </button>
        <span className="text-[10px] font-mono w-7 text-center">
          {Math.round(opacity * 100)}%
        </span>
        <button
          onClick={() => setOpacity((o) => Math.min(1, +(o + 0.15).toFixed(2)))}
          className="p-1 rounded hover:bg-white/15"
          title="Increase opacity"
        >
          <Plus className="w-3 h-3" />
        </button>
        <div className="w-px h-3.5 bg-white/15 mx-0.5" />
        <button
          onClick={async () => {
            await api.copySnipImage(snipId);
            setCopied(true);
            setTimeout(() => setCopied(false), 1000);
          }}
          className={`p-1 rounded hover:bg-white/15 ${copied ? "text-emerald-400" : ""}`}
          title="Copy image"
        >
          <Copy className="w-3 h-3" />
        </button>
        <button
          onClick={() => getCurrentWindow().close()}
          className="p-1 rounded hover:bg-rose-500/40 text-rose-300"
          title="Close pin (Esc / Double-click)"
        >
          <X className="w-3 h-3" />
        </button>
      </div>
    </div>
  );
};
