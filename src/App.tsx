import React, { useCallback, useEffect, useState } from "react";
import { listen } from "@tauri-apps/api/event";
import {
  Camera,
  ClipboardPaste,
  Clock,
  Lock,
  Monitor,
  Scissors,
  Settings,
  Square,
  Trash2,
  Maximize2,
  Sun,
  Moon,
} from "lucide-react";
import { api, formatBytes } from "./lib/api";
import { CaptureOverlay } from "./components/CaptureOverlay";
import { EditorStudio } from "./components/EditorStudio";
import { HistoryGallery } from "./components/HistoryGallery";
import { OcrModal } from "./components/OcrModal";
import { PinView } from "./components/PinView";
import { RadialMenu } from "./components/RadialMenu";
import { SettingsDrawer } from "./components/SettingsDrawer";
import type {
  AppSettings,
  BufferStats,
  CaptureMode,
  EditorTool,
  OcrResult,
  SnipFull,
  SnipMeta,
  TesseractStatus,
} from "./types/snaplens";

function getViewParams() {
  const params = new URLSearchParams(window.location.search);
  return {
    view: params.get("view") ?? "main",
    id: params.get("id") ?? "",
  };
}

const DEFAULT_SETTINGS: AppSettings = {
  hotkey: "Ctrl+Alt+S",
  defaultMode: "region",
  delaySeconds: 0,
  autoCopy: true,
  afterCapture: "donut",
  maxHistoryItems: 10,
  maxRamMb: 160,
  autoSaveEnabled: false,
  defaultSaveDir: null,
  defaultSaveFormat: "png",
  localOnlyLock: true,
  theme: "dark",
  ocrDarkModeAutoInvert: true,
  tesseractPath: null,
};

export const App: React.FC = () => {
  const { view, id } = getViewParams();

  if (view === "capture") return <CaptureOverlay />;
  if (view === "radial") return <RadialMenu snipId={id} />;
  if (view === "pin") return <PinView snipId={id} />;

  return <MainWindow />;
};

const MainWindow: React.FC = () => {
  const [settings, setSettings] = useState<AppSettings>(DEFAULT_SETTINGS);
  const [history, setHistory] = useState<SnipMeta[]>([]);
  const [stats, setStats] = useState<BufferStats>({
    count: 0,
    keptCount: 0,
    totalBytes: 0,
    maxItems: 10,
    maxRamMb: 160,
  });
  const [activeSnip, setActiveSnip] = useState<SnipFull | null>(null);
  const [editorTool, setEditorTool] = useState<EditorTool>("pen");
  const [captureMode, setCaptureMode] = useState<CaptureMode>("region");
  const [delay, setDelay] = useState<number>(0);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [tesseractStatus, setTesseractStatus] = useState<TesseractStatus | null>(null);

  const [ocrState, setOcrState] = useState<{
    open: boolean;
    snipId: string;
    loading: boolean;
    result: OcrResult | null;
    error: string | null;
    overrideDataUrl?: string;
  }>({ open: false, snipId: "", loading: false, result: null, error: null });

  const [toast, setToast] = useState<string | null>(null);

  const notify = useCallback((msg: string) => {
    setToast(msg);
    setTimeout(() => {
      setToast((curr) => (curr === msg ? null : curr));
    }, 2400);
  }, []);

  const refreshHistory = useCallback(async () => {
    const [items, st] = await Promise.all([api.listHistory(), api.getBufferStats()]);
    setHistory(items);
    setStats(st);
  }, []);

  const openEditorById = useCallback(async (snipId: string, tool: EditorTool = "pen") => {
    try {
      const full = await api.getSnip(snipId);
      setEditorTool(tool);
      setActiveSnip(full);
    } catch (e) {
      notify(String(e));
    }
  }, [notify]);

  const runOcrFor = useCallback(
    async (snipId: string, overrideDataUrl?: string, forceInvert?: boolean) => {
      setOcrState({
        open: true,
        snipId,
        loading: true,
        result: null,
        error: null,
        overrideDataUrl,
      });
      try {
        const res = await api.runOcr(snipId, overrideDataUrl, forceInvert);
        setOcrState({
          open: true,
          snipId,
          loading: false,
          result: res,
          error: null,
          overrideDataUrl,
        });
        refreshHistory();
      } catch (e) {
        setOcrState({
          open: true,
          snipId,
          loading: false,
          result: null,
          error: String(e),
          overrideDataUrl,
        });
      }
    },
    [refreshHistory]
  );

  // Apply light/dark theme class
  useEffect(() => {
    const root = document.documentElement;
    const prefersDark = window.matchMedia("(prefers-color-scheme: dark)").matches;
    const isDark =
      settings.theme === "dark" || (settings.theme === "system" && prefersDark);
    root.classList.toggle("dark", isDark);
  }, [settings.theme]);

  // Initial load + Tauri event listeners
  useEffect(() => {
    api
      .getSettings()
      .then((s) => {
        setSettings(s);
        setCaptureMode(s.defaultMode);
        setDelay(s.delaySeconds);
      })
      .catch(() => {});
    refreshHistory().catch(() => {});
    api.checkTesseract().then(setTesseractStatus).catch(() => {});

    const unlisteners: Promise<() => void>[] = [
      listen("history-updated", () => refreshHistory()),
      listen("history-wiped", () => {
        setActiveSnip(null);
        refreshHistory();
      }),
      listen<string>("open-editor", (ev) => openEditorById(ev.payload, "crop")),
      listen<{ action: string; id?: string }>("radial-action", (ev) => {
        const { action, id: sid } = ev.payload;
        if (action === "settings") setSettingsOpen(true);
        else if (action === "edit" && sid) openEditorById(sid, "crop");
        else if (action === "pen" && sid) openEditorById(sid, "pen");
        else if (action === "redact" && sid) openEditorById(sid, "redact");
        else if (action === "ocr" && sid) runOcrFor(sid);
        else if (action === "save" && sid) {
          api.saveSnipWithDialog(sid).then((m) => {
            if (m) notify(`Saved to ${m.savedPath}`);
            refreshHistory();
          });
        }
      }),
      listen<string>("capture-error", (ev) => notify(ev.payload)),
    ];

    return () => {
      unlisteners.forEach((p) => p.then((u) => u()));
    };
  }, [refreshHistory, openEditorById, runOcrFor, notify]);

  // Ctrl+V paste image from clipboard straight into editor (Windows Snipping Tool style)
  useEffect(() => {
    const onKey = async (e: KeyboardEvent) => {
      if (
        (e.ctrlKey || e.metaKey) &&
        e.key.toLowerCase() === "v" &&
        !settingsOpen &&
        !ocrState.open &&
        !(e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement)
      ) {
        e.preventDefault();
        try {
          const meta = await api.pasteFromClipboard();
          await refreshHistory();
          openEditorById(meta.id, "pen");
          notify("Opened image from clipboard");
        } catch (err) {
          notify(String(err));
        }
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [settingsOpen, ocrState.open, refreshHistory, openEditorById, notify]);

  const handlePaste = async () => {
    try {
      const meta = await api.pasteFromClipboard();
      await refreshHistory();
      openEditorById(meta.id, "pen");
      notify("Opened image from clipboard");
    } catch (e) {
      notify(String(e));
    }
  };

  const toggleThemeQuick = async () => {
    const nextTheme = settings.theme === "dark" ? "light" : "dark";
    const next = { ...settings, theme: nextTheme as AppSettings["theme"] };
    setSettings(next);
    await api.updateSettings(next).catch(() => {});
  };

  const toggleLocalOnlyQuick = async () => {
    const next = { ...settings, localOnlyLock: !settings.localOnlyLock };
    setSettings(next);
    await api.updateSettings(next).catch(() => {});
    notify(
      next.localOnlyLock
        ? "Local-Only Lock ON — outbound cloud blocked"
        : "Local-Only Lock OFF"
    );
  };

  return (
    <div className="flex flex-col h-screen w-screen bg-[var(--bg)] text-[var(--text)] overflow-hidden">
      {/* Main Top Bar (unless inside EditorStudio which renders its own header) */}
      {!activeSnip && (
        <header className="flex flex-wrap items-center justify-between gap-3 px-5 py-3 border-b border-[var(--border)] bg-[var(--surface-solid)]">
          {/* Brand + Capture Mode Switcher */}
          <div className="flex items-center gap-3">
            <div className="flex items-center gap-2">
              <div className="w-8 h-8 rounded-xl bg-gradient-to-br from-sky-500 to-indigo-600 flex items-center justify-center text-white shadow">
                <Camera className="w-4 h-4" />
              </div>
              <div>
                <h1 className="text-sm font-bold leading-none">SnapLens</h1>
                <span className="text-[10px] font-mono text-[var(--text-muted)]">
                  {settings.hotkey}
                </span>
              </div>
            </div>

            <div className="w-px h-6 bg-[var(--border)]" />

            <button
              onClick={() => api.startCapture(captureMode, delay)}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl text-xs font-semibold bg-[var(--accent)] text-white hover:opacity-90 shadow-sm transition"
            >
              <Camera className="w-3.5 h-3.5" />
              New Snip
            </button>

            <div className="flex items-center gap-0.5 p-1 rounded-xl bg-[var(--surface-muted)]">
              {(
                [
                  { id: "region", label: "Region", icon: <Square className="w-3.5 h-3.5" /> },
                  { id: "freeform", label: "Freeform", icon: <Scissors className="w-3.5 h-3.5" /> },
                  { id: "window", label: "Window", icon: <Monitor className="w-3.5 h-3.5" /> },
                  { id: "fullscreen", label: "Full", icon: <Maximize2 className="w-3.5 h-3.5" /> },
                ] as { id: CaptureMode; label: string; icon: React.ReactNode }[]
              ).map((m) => (
                <button
                  key={m.id}
                  onClick={() => setCaptureMode(m.id)}
                  className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-medium transition ${
                    captureMode === m.id
                      ? "bg-[var(--surface-solid)] text-[var(--text)] shadow-sm"
                      : "text-[var(--text-muted)] hover:text-[var(--text)]"
                  }`}
                  title={`${m.label} mode`}
                >
                  {m.icon}
                  <span className="hidden md:inline">{m.label}</span>
                </button>
              ))}
            </div>

            <div className="flex items-center gap-1 px-2 py-1 rounded-xl bg-[var(--surface-muted)] text-xs">
              <Clock className="w-3.5 h-3.5 text-[var(--text-muted)]" />
              <select
                value={delay}
                onChange={(e) => setDelay(Number(e.target.value))}
                className="bg-transparent outline-none font-mono text-xs cursor-pointer"
                title="Capture delay"
              >
                <option value={0}>0s</option>
                <option value={3}>3s</option>
                <option value={5}>5s</option>
                <option value={10}>10s</option>
              </select>
            </div>
          </div>

          {/* Right Controls: Paste, Privacy Lock, Theme, Settings */}
          <div className="flex items-center gap-1.5">
            <button
              onClick={handlePaste}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl text-xs font-medium border border-[var(--border)] hover:bg-[var(--surface-muted)] transition"
              title="Paste image from clipboard (Ctrl+V)"
            >
              <ClipboardPaste className="w-3.5 h-3.5" />
              Paste
            </button>

            <button
              onClick={toggleLocalOnlyQuick}
              className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl text-[11px] font-semibold border transition ${
                settings.localOnlyLock
                  ? "bg-emerald-500/15 text-emerald-500 border-emerald-500/35"
                  : "bg-amber-500/15 text-amber-400 border-amber-500/35"
              }`}
              title="Toggle Hard Local-Only Lock"
            >
              <Lock className="w-3 h-3" />
              {settings.localOnlyLock ? "LOCAL" : "CLOUD"}
            </button>

            <button
              onClick={toggleThemeQuick}
              className="p-2 rounded-xl hover:bg-[var(--surface-muted)] text-[var(--text-muted)] transition"
              title="Toggle Light / Dark theme"
            >
              {settings.theme === "dark" ? (
                <Sun className="w-4 h-4" />
              ) : (
                <Moon className="w-4 h-4" />
              )}
            </button>

            <button
              onClick={() => setSettingsOpen(true)}
              className="p-2 rounded-xl hover:bg-[var(--surface-muted)] text-[var(--text-muted)] transition"
              title="Settings"
            >
              <Settings className="w-4 h-4" />
            </button>
          </div>
        </header>
      )}

      {/* Main Content */}
      <main className="flex-1 overflow-hidden relative">
        {activeSnip ? (
          <EditorStudio
            snip={activeSnip}
            initialTool={editorTool}
            onBack={() => {
              setActiveSnip(null);
              refreshHistory();
            }}
            onUpdated={(updated) => {
              setActiveSnip(updated);
              refreshHistory();
            }}
            onRunOcr={(overrideUrl) => runOcrFor(activeSnip.meta.id, overrideUrl)}
            onNotify={notify}
          />
        ) : (
          <HistoryGallery
            items={history}
            onOpenEditor={(sid) => openEditorById(sid, "pen")}
            onCopy={async (sid) => {
              await api.copySnipImage(sid);
              notify("Copied image to clipboard");
            }}
            onOcr={(sid) => runOcrFor(sid)}
            onPin={(sid) => api.openPinWindow(sid)}
            onSave={async (sid) => {
              const meta = await api.saveSnipWithDialog(sid);
              if (meta) {
                notify(`Saved to ${meta.savedPath}`);
                refreshHistory();
              }
            }}
            onToggleKeep={async (sid) => {
              const meta = await api.toggleKeepSnip(sid);
              notify(meta.kept ? "Starred in RAM" : "Unstarred");
              refreshHistory();
            }}
            onDelete={async (sid) => {
              await api.deleteSnip(sid);
              notify("Deleted & zeroized from RAM");
              refreshHistory();
            }}
          />
        )}
      </main>

      {/* Bottom RAM Status Bar */}
      {!activeSnip && (
        <footer className="flex items-center justify-between px-5 py-2 border-t border-[var(--border)] bg-[var(--surface-solid)] text-[11px] text-[var(--text-muted)]">
          <div className="flex items-center gap-3 font-mono">
            <span>
              RAM: {stats.count}/{stats.maxItems} snips · {formatBytes(stats.totalBytes)} /{" "}
              {stats.maxRamMb} MB
            </span>
            {stats.keptCount > 0 && (
              <span className="text-amber-400">★ {stats.keptCount} kept</span>
            )}
            <span className={settings.autoSaveEnabled ? "text-amber-400" : "text-emerald-500"}>
              {settings.autoSaveEnabled ? "Auto-save ON" : "Zero disk clutter"}
            </span>
          </div>

          <button
            onClick={async () => {
              await api.wipeHistory(false);
              notify("RAM history wiped & zeroized");
            }}
            disabled={stats.count === 0}
            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg hover:bg-rose-500/15 hover:text-rose-400 disabled:opacity-35 transition"
          >
            <Trash2 className="w-3 h-3" />
            Wipe RAM
          </button>
        </footer>
      )}

      {/* Modals & Drawers */}
      {settingsOpen && (
        <SettingsDrawer
          settings={settings}
          tesseractStatus={tesseractStatus}
          onSave={async (next) => {
            const saved = await api.updateSettings(next);
            setSettings(saved);
            setCaptureMode(saved.defaultMode);
            api.checkTesseract().then(setTesseractStatus).catch(() => {});
            notify("Settings saved");
          }}
          onClose={() => setSettingsOpen(false)}
        />
      )}

      {ocrState.open && (
        <OcrModal
          snipId={ocrState.snipId}
          result={ocrState.result}
          error={ocrState.error}
          tesseractStatus={tesseractStatus}
          loading={ocrState.loading}
          onRetry={(forceInvert) =>
            runOcrFor(ocrState.snipId, ocrState.overrideDataUrl, forceInvert)
          }
          onClose={() => setOcrState((o) => ({ ...o, open: false }))}
        />
      )}

      {/* Toast Notification */}
      {toast && (
        <div className="fixed bottom-12 left-1/2 -translate-x-1/2 z-50 px-4 py-2 rounded-xl bg-slate-950/92 text-white text-xs font-medium border border-white/15 shadow-xl">
          {toast}
        </div>
      )}
    </div>
  );
};

export default App;
