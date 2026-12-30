import React, { useEffect, useRef, useState } from "react";
import { Monitor, Scissors, Square, X } from "lucide-react";
import { api } from "../lib/api";
import type { CaptureMode, PendingCapture, Point2D, WindowInfo } from "../types/snaplens";

export const CaptureOverlay: React.FC = () => {
  const [pending, setPending] = useState<PendingCapture | null>(null);
  const [mode, setMode] = useState<CaptureMode>("region");
  const [dragStart, setDragStart] = useState<Point2D | null>(null);
  const [dragCurr, setDragCurr] = useState<Point2D | null>(null);
  const [lasso, setLasso] = useState<Point2D[]>([]);
  const [hoveredWin, setHoveredWin] = useState<WindowInfo | null>(null);
  const [cursor, setCursor] = useState<Point2D>({ x: 0, y: 0 });
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    document.documentElement.classList.add("transparent-window");
    api
      .getPendingCapture()
      .then((res) => {
        if (!res) {
          api.cancelCapture();
          return;
        }
        setPending(res);
        setMode(res.mode);
      })
      .catch(() => api.cancelCapture());

    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        api.cancelCapture();
      } else if (e.key === "1") {
        setMode("region");
      } else if (e.key === "2") {
        setMode("freeform");
      } else if (e.key === "3") {
        setMode("window");
      }
    };
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
      document.documentElement.classList.remove("transparent-window");
    };
  }, []);

  if (!pending) return null;

  const scaleX = () => {
    const rect = containerRef.current?.getBoundingClientRect();
    if (!rect || rect.width === 0) return 1;
    return pending.width / rect.width;
  };
  const scaleY = () => {
    const rect = containerRef.current?.getBoundingClientRect();
    if (!rect || rect.height === 0) return 1;
    return pending.height / rect.height;
  };

  const getRegionBox = () => {
    if (!dragStart || !dragCurr) return null;
    let x1 = dragStart.x;
    let y1 = dragStart.y;
    let x2 = dragCurr.x;
    let y2 = dragCurr.y;
    const w = Math.abs(x2 - x1);
    const h = Math.abs(y2 - y1);
    return {
      x: Math.min(x1, x2),
      y: Math.min(y1, y2),
      width: w,
      height: h,
    };
  };

  const handlePointerDown = (e: React.PointerEvent) => {
    if ((e.target as HTMLElement).closest("[data-overlay-ui]")) return;
    if (e.button !== 0) return;

    const pt = { x: e.clientX, y: e.clientY };
    if (mode === "region") {
      setDragStart(pt);
      setDragCurr(pt);
    } else if (mode === "freeform") {
      setLasso([pt]);
    } else if (mode === "window" && hoveredWin) {
      const sx = scaleX();
      const sy = scaleY();
      const relX = Math.max(0, hoveredWin.x - pending.monitor.x);
      const relY = Math.max(0, hoveredWin.y - pending.monitor.y);
      api.commitWindowCapture(hoveredWin.id, {
        x: Math.round(relX * (pending.monitor.scaleFactor >= 1 ? 1 : sx)),
        y: Math.round(relY * (pending.monitor.scaleFactor >= 1 ? 1 : sy)),
        width: Math.round(hoveredWin.width),
        height: Math.round(hoveredWin.height),
      });
    }
  };

  const handlePointerMove = (e: React.PointerEvent) => {
    const pt = { x: e.clientX, y: e.clientY };
    setCursor(pt);

    if (mode === "region" && dragStart) {
      if (e.shiftKey) {
        const dx = pt.x - dragStart.x;
        const dy = pt.y - dragStart.y;
        const side = Math.max(Math.abs(dx), Math.abs(dy));
        setDragCurr({
          x: dragStart.x + Math.sign(dx || 1) * side,
          y: dragStart.y + Math.sign(dy || 1) * side,
        });
      } else {
        setDragCurr(pt);
      }
    } else if (mode === "freeform" && lasso.length > 0 && e.buttons === 1) {
      const last = lasso[lasso.length - 1];
      if (Math.hypot(pt.x - last.x, pt.y - last.y) > 4) {
        setLasso((prev) => [...prev, pt]);
      }
    } else if (mode === "window") {
      const monX = pending.monitor.x;
      const monY = pending.monitor.y;
      const physX = monX + pt.x * scaleX();
      const physY = monY + pt.y * scaleY();
      const hit =
        pending.windows.find(
          (w) =>
            physX >= w.x &&
            physX <= w.x + w.width &&
            physY >= w.y &&
            physY <= w.y + w.height
        ) ?? null;
      setHoveredWin(hit);
    }
  };

  const handlePointerUp = async () => {
    if (mode === "region" && dragStart && dragCurr) {
      const box = getRegionBox();
      setDragStart(null);
      setDragCurr(null);
      if (box && box.width >= 6 && box.height >= 6) {
        await api.commitRegionCapture({
          x: Math.round(box.x * scaleX()),
          y: Math.round(box.y * scaleY()),
          width: Math.round(box.width * scaleX()),
          height: Math.round(box.height * scaleY()),
        });
      }
    } else if (mode === "freeform" && lasso.length >= 3) {
      const pts = lasso.map((p) => ({
        x: p.x * scaleX(),
        y: p.y * scaleY(),
      }));
      setLasso([]);
      await api.commitFreeformCapture(pts);
    } else {
      setLasso([]);
    }
  };

  const box = getRegionBox();
  const invX = 1 / scaleX();
  const invY = 1 / scaleY();

  const winBox = hoveredWin
    ? {
        x: (hoveredWin.x - pending.monitor.x) * invX,
        y: (hoveredWin.y - pending.monitor.y) * invY,
        w: hoveredWin.width * invX,
        h: hoveredWin.height * invY,
      }
    : null;

  const lassoPath =
    lasso.length > 1
      ? lasso.map((p, i) => `${i === 0 ? "M" : "L"} ${p.x} ${p.y}`).join(" ") + " Z"
      : "";

  return (
    <div
      ref={containerRef}
      className="relative w-screen h-screen overflow-hidden cursor-crosshair select-none"
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onContextMenu={(e) => {
        e.preventDefault();
        api.cancelCapture();
      }}
    >
      {/* Frozen Desktop Frame */}
      <img
        src={pending.imageDataUrl}
        alt="Desktop Freeze"
        className="w-full h-full object-fill pointer-events-none"
        draggable={false}
      />

      {/* Dim overlay with cutout */}
      <svg className="absolute inset-0 w-full h-full pointer-events-none">
        <defs>
          <mask id="snaplens-cutout">
            <rect width="100%" height="100%" fill="white" />
            {mode === "region" && box && (
              <rect x={box.x} y={box.y} width={box.width} height={box.height} fill="black" />
            )}
            {mode === "freeform" && lassoPath && <path d={lassoPath} fill="black" />}
            {mode === "window" && winBox && (
              <rect x={winBox.x} y={winBox.y} width={winBox.w} height={winBox.h} fill="black" />
            )}
          </mask>
        </defs>
        <rect
          width="100%"
          height="100%"
          fill="rgba(7, 12, 22, 0.44)"
          mask="url(#snaplens-cutout)"
        />
        {mode === "region" && box && (
          <rect
            x={box.x}
            y={box.y}
            width={box.width}
            height={box.height}
            fill="none"
            stroke="#4da3ff"
            strokeWidth="2"
          />
        )}
        {mode === "freeform" && lassoPath && (
          <path
            d={lassoPath}
            fill="rgba(77,163,255,0.08)"
            stroke="#4da3ff"
            strokeWidth="2.5"
            strokeDasharray="6 4"
          />
        )}
        {mode === "window" && winBox && (
          <rect
            x={winBox.x}
            y={winBox.y}
            width={winBox.w}
            height={winBox.h}
            fill="none"
            stroke="#34d399"
            strokeWidth="2.5"
          />
        )}
        {/* Precision crosshair guides before drag */}
        {mode === "region" && !box && (
          <>
            <line
              x1={cursor.x}
              y1={0}
              x2={cursor.x}
              y2="100%"
              stroke="rgba(77,163,255,0.35)"
              strokeWidth="1"
            />
            <line
              x1={0}
              y1={cursor.y}
              x2="100%"
              y2={cursor.y}
              stroke="rgba(77,163,255,0.35)"
              strokeWidth="1"
            />
          </>
        )}
      </svg>

      {/* Live W x H readout */}
      {mode === "region" && box && (
        <div
          className="absolute px-2 py-0.5 rounded bg-slate-950/90 text-sky-300 border border-sky-400/40 text-xs font-mono pointer-events-none shadow"
          style={{
            left: Math.min(window.innerWidth - 110, Math.max(8, box.x)),
            top: box.y > 32 ? box.y - 28 : box.y + box.height + 8,
          }}
        >
          {Math.round(box.width * scaleX())} × {Math.round(box.height * scaleY())} px
        </div>
      )}

      {/* Window label pill */}
      {mode === "window" && hoveredWin && winBox && (
        <div
          className="absolute px-2.5 py-1 rounded-md bg-slate-950/90 text-emerald-300 border border-emerald-400/40 text-xs font-medium pointer-events-none shadow max-w-sm truncate"
          style={{
            left: Math.max(8, winBox.x + 8),
            top: Math.max(8, winBox.y + 8),
          }}
        >
          {hoveredWin.appName ? `${hoveredWin.appName} — ` : ""}
          {hoveredWin.title}
        </div>
      )}

      {/* Floating top mode switcher (Windows Snipping Tool style) */}
      <div
        data-overlay-ui
        className="absolute top-4 left-1/2 -translate-x-1/2 flex items-center gap-1 px-2 py-1.5 rounded-2xl bg-slate-950/88 backdrop-blur-xl border border-white/15 shadow-donut text-white"
      >
        <button
          onClick={() => setMode("region")}
          className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-medium transition ${
            mode === "region" ? "bg-sky-500 text-white" : "hover:bg-white/10 text-slate-200"
          }`}
          title="Rectangle Snip (1)"
        >
          <Square className="w-3.5 h-3.5" />
          Region
        </button>
        <button
          onClick={() => setMode("freeform")}
          className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-medium transition ${
            mode === "freeform" ? "bg-sky-500 text-white" : "hover:bg-white/10 text-slate-200"
          }`}
          title="Freeform Lasso Snip (2)"
        >
          <Scissors className="w-3.5 h-3.5" />
          Freeform
        </button>
        <button
          onClick={() => setMode("window")}
          className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-medium transition ${
            mode === "window" ? "bg-emerald-500 text-white" : "hover:bg-white/10 text-slate-200"
          }`}
          title="Window Snip (3)"
        >
          <Monitor className="w-3.5 h-3.5" />
          Window
        </button>
        <div className="w-px h-5 bg-white/15 mx-1" />
        <button
          onClick={() => api.cancelCapture()}
          className="flex items-center gap-1 px-2.5 py-1.5 rounded-xl text-xs font-medium text-rose-300 hover:bg-rose-500/20 transition"
          title="Cancel (Esc)"
        >
          <X className="w-3.5 h-3.5" />
          Esc
        </button>
      </div>
    </div>
  );
};
