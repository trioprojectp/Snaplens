import React, { useEffect, useState } from "react";
import {
  Copy,
  Crop,
  FileText,
  Lock,
  Monitor,
  Pencil,
  Pin,
  Save,
  Scissors,
  Settings,
  ShieldAlert,
  Sparkles,
  Square,
  X,
  RotateCw,
} from "lucide-react";
import { api } from "../lib/api";
import type { SnipMeta } from "../types/snaplens";

interface RadialAction {
  id: string;
  label: string;
  shortcut: string;
  icon: React.ReactNode;
  accent?: string;
  run: () => Promise<void> | void;
}

interface RadialMenuProps {
  snipId: string;
}

export const RadialMenu: React.FC<RadialMenuProps> = ({ snipId }) => {
  const [page, setPage] = useState<0 | 1>(0);
  const [hovered, setHovered] = useState<string | null>(null);
  const [meta, setMeta] = useState<SnipMeta | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [localOnly, setLocalOnly] = useState(true);

  useEffect(() => {
    document.documentElement.classList.add("transparent-window");
    api.getSnip(snipId).then((s) => setMeta(s.meta)).catch(() => {});
    api.getSettings().then((s) => setLocalOnly(s.localOnlyLock)).catch(() => {});
    return () => {
      document.documentElement.classList.remove("transparent-window");
    };
  }, [snipId]);

  const showToast = (msg: string, closeAfterMs?: number) => {
    setToast(msg);
    if (closeAfterMs) {
      setTimeout(() => api.closeRadial(), closeAfterMs);
    }
  };

  const page0: RadialAction[] = [
    {
      id: "copy",
      label: "Copy Image",
      shortcut: "C",
      icon: <Copy className="w-5 h-5" />,
      accent: "from-sky-500 to-blue-600",
      run: async () => {
        await api.copySnipImage(snipId);
        showToast("Copied to clipboard", 420);
      },
    },
    {
      id: "edit",
      label: "Cut & Edit",
      shortcut: "E",
      icon: <Crop className="w-5 h-5" />,
      accent: "from-indigo-500 to-violet-600",
      run: async () => {
        await api.openMainAndRoute("edit", snipId);
      },
    },
    {
      id: "ocr",
      label: "Smart OCR",
      shortcut: "T",
      icon: <FileText className="w-5 h-5" />,
      accent: "from-emerald-500 to-teal-600",
      run: async () => {
        await api.openMainAndRoute("ocr", snipId);
      },
    },
    {
      id: "redact",
      label: "Redact",
      shortcut: "R",
      icon: <ShieldAlert className="w-5 h-5" />,
      accent: "from-amber-500 to-orange-600",
      run: async () => {
        await api.openMainAndRoute("redact", snipId);
      },
    },
    {
      id: "pin",
      label: "Pin Top",
      shortcut: "P",
      icon: <Pin className="w-5 h-5" />,
      accent: "from-cyan-500 to-sky-600",
      run: async () => {
        await api.openPinWindow(snipId);
        await api.closeRadial();
      },
    },
    {
      id: "save",
      label: "Save / Keep",
      shortcut: "S",
      icon: <Save className="w-5 h-5" />,
      accent: "from-fuchsia-500 to-pink-600",
      run: async () => {
        await api.openMainAndRoute("save", snipId);
      },
    },
  ];

  const page1: RadialAction[] = [
    {
      id: "region",
      label: "New Region",
      shortcut: "N",
      icon: <Square className="w-5 h-5" />,
      run: async () => {
        await api.closeRadial();
        await api.startCapture("region", 0);
      },
    },
    {
      id: "window",
      label: "Window Snip",
      shortcut: "W",
      icon: <Monitor className="w-5 h-5" />,
      run: async () => {
        await api.closeRadial();
        await api.startCapture("window", 0);
      },
    },
    {
      id: "freeform",
      label: "Freeform",
      shortcut: "F",
      icon: <Scissors className="w-5 h-5" />,
      run: async () => {
        await api.closeRadial();
        await api.startCapture("freeform", 0);
      },
    },
    {
      id: "annotate",
      label: "Draw / Pen",
      shortcut: "D",
      icon: <Pencil className="w-5 h-5" />,
      run: async () => {
        await api.openMainAndRoute("pen", snipId);
      },
    },
    {
      id: "ai",
      label: "AI Debug (P2)",
      shortcut: "A",
      icon: <Sparkles className="w-5 h-5" />,
      run: async () => {
        showToast("Phase 2: llama.cpp VLM", 1100);
      },
    },
    {
      id: "settings",
      label: "Settings",
      shortcut: "G",
      icon: <Settings className="w-5 h-5" />,
      run: async () => {
        await api.openMainAndRoute("settings");
      },
    },
  ];

  const actions = page === 0 ? page0 : page1;
  const activeAction = actions.find((a) => a.id === hovered) ?? null;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        api.closeRadial();
      } else if (e.key === "Tab") {
        e.preventDefault();
        setPage((p) => (p === 0 ? 1 : 0));
      } else {
        const lower = e.key.toLowerCase();
        const found = actions.find((a) => a.shortcut.toLowerCase() === lower);
        if (found) {
          e.preventDefault();
          found.run();
        }
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [actions]);

  const radius = 118;
  const center = 200;

  return (
    <div
      className="relative w-full h-full flex items-center justify-center bg-transparent select-none"
      onWheel={(e) => {
        if (Math.abs(e.deltaY) > 6) {
          setPage((p) => (p === 0 ? 1 : 0));
        }
      }}
      onContextMenu={(e) => {
        e.preventDefault();
        api.closeRadial();
      }}
    >
      {/* Filee-style Radial Donut Container */}
      <div className="relative w-[360px] h-[360px] animate-donut-pop">
        {/* Outer translucent ring backdrop */}
        <div
          className="absolute inset-6 rounded-full border border-white/15 bg-slate-950/75 backdrop-blur-2xl shadow-donut"
          data-tauri-drag-region
        />

        {/* Subtle inner cutout glow */}
        <div className="absolute inset-[116px] rounded-full border border-white/15 bg-slate-900/95 flex flex-col items-center justify-center text-center px-3 shadow-inner">
          {toast ? (
            <span className="text-[11px] font-semibold text-emerald-400 leading-tight">
              {toast}
            </span>
          ) : activeAction ? (
            <>
              <span className="text-xs font-semibold text-white leading-tight">
                {activeAction.label}
              </span>
              <span className="mt-1 inline-flex items-center px-1.5 py-0.5 rounded bg-white/10 text-[10px] font-mono text-sky-300">
                Key: {activeAction.shortcut}
              </span>
            </>
          ) : (
            <>
              {meta?.thumbnailDataUrl ? (
                <img
                  src={meta.thumbnailDataUrl}
                  alt="Snip"
                  className="w-16 h-11 object-contain rounded border border-white/10 mb-1"
                />
              ) : null}
              <span className="text-[10px] text-slate-300 font-medium">
                {meta ? `${meta.width}×${meta.height}` : "SnapLens"}
              </span>
              <button
                onClick={() => setPage((p) => (p === 0 ? 1 : 0))}
                className="mt-1 inline-flex items-center gap-1 text-[9px] text-sky-300 hover:text-sky-200 transition"
                title="Flip ring (Tab / Scroll)"
              >
                <RotateCw className="w-2.5 h-2.5" />
                Page {page + 1}/2 · Tab
              </button>
            </>
          )}
        </div>

        {/* Radial action nodes */}
        {actions.map((action, idx) => {
          const angleDeg = idx * (360 / actions.length) - 90;
          const angleRad = (angleDeg * Math.PI) / 180;
          const x = center - 20 + Math.cos(angleRad) * radius;
          const y = center - 20 + Math.sin(angleRad) * radius;
          const isHov = hovered === action.id;

          return (
            <button
              key={action.id}
              onMouseEnter={() => setHovered(action.id)}
              onMouseLeave={() => setHovered(null)}
              onClick={() => action.run()}
              style={{
                left: `${x - 28}px`,
                top: `${y - 28}px`,
              }}
              className={`absolute w-14 h-14 rounded-full flex flex-col items-center justify-center transition-all duration-150 border ${
                isHov
                  ? `scale-110 text-white border-white/40 bg-gradient-to-br ${
                      action.accent ?? "from-sky-500 to-blue-600"
                    } shadow-lg`
                  : "text-slate-100 border-white/15 bg-slate-800/85 hover:bg-slate-700/90"
              }`}
              title={`${action.label} (${action.shortcut})`}
            >
              {action.icon}
              <span className="text-[9px] font-mono opacity-80 mt-0.5">
                {action.shortcut}
              </span>
            </button>
          );
        })}

        {/* Local-Only Lock pill */}
        <div
          className={`absolute -top-1 left-1/2 -translate-x-1/2 inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-semibold border shadow ${
            localOnly
              ? "bg-emerald-950/90 text-emerald-300 border-emerald-500/35"
              : "bg-amber-950/90 text-amber-300 border-amber-500/35"
          }`}
        >
          <Lock className="w-2.5 h-2.5" />
          {localOnly ? "LOCAL ONLY" : "CLOUD ENABLED"}
        </div>

        {/* Dismiss button */}
        <button
          onClick={() => api.closeRadial()}
          className="absolute -bottom-1 left-1/2 -translate-x-1/2 w-7 h-7 rounded-full bg-slate-900/90 border border-white/20 text-slate-300 hover:text-white hover:bg-rose-600/80 flex items-center justify-center transition shadow"
          title="Close (Esc)"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>
    </div>
  );
};
