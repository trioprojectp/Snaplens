import React, { useEffect, useState } from "react";
import { AlertTriangle, CheckCircle2, Keyboard, Lock, X } from "lucide-react";
import { api } from "../lib/api";
import { eventToHotkeyString } from "../lib/hotkeys";
import type {
  AfterCaptureAction,
  AppSettings,
  CaptureMode,
  HotkeyCheckResult,
  ImageFormat,
  TesseractStatus,
  ThemeMode,
} from "../types/snaplens";

interface SettingsDrawerProps {
  settings: AppSettings;
  tesseractStatus: TesseractStatus | null;
  onSave: (next: AppSettings) => Promise<void>;
  onClose: () => void;
}

export const SettingsDrawer: React.FC<SettingsDrawerProps> = ({
  settings,
  tesseractStatus,
  onSave,
  onClose,
}) => {
  const [draft, setDraft] = useState<AppSettings>(settings);
  const [recording, setRecording] = useState(false);
  const [hkCheck, setHkCheck] = useState<HotkeyCheckResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    api.checkHotkey(draft.hotkey).then(setHkCheck).catch(() => {});
  }, [draft.hotkey]);

  useEffect(() => {
    if (!recording) return;
    const onKey = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopPropagation();
      if (e.key === "Escape") {
        setRecording(false);
        return;
      }
      const combo = eventToHotkeyString(e);
      if (combo) {
        setDraft((d) => ({ ...d, hotkey: combo }));
        setRecording(false);
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [recording]);

  const handleSubmit = async () => {
    setError(null);
    setSaving(true);
    try {
      await onSave(draft);
      onClose();
    } catch (e) {
      setError(String(e));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-slate-950/50 backdrop-blur-sm">
      <div className="w-full max-w-md h-full bg-[var(--surface-solid)] border-l border-[var(--border)] shadow-2xl flex flex-col text-[var(--text)]">
        <div className="flex items-center justify-between px-5 py-4 border-b border-[var(--border)]">
          <h2 className="text-base font-semibold">Settings & Privacy</h2>
          <button
            onClick={onClose}
            className="p-1.5 rounded-lg hover:bg-[var(--surface-muted)] text-[var(--text-muted)]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-5 py-4 space-y-5 text-xs">
          {/* Global Hotkey */}
          <section className="space-y-2">
            <label className="font-semibold text-[11px] uppercase tracking-wider text-[var(--text-muted)]">
              Global Capture Hotkey
            </label>
            <div className="flex items-center gap-2">
              <div className="flex-1 px-3 py-2 rounded-xl border border-[var(--border)] bg-[var(--surface-muted)] font-mono text-sm">
                {recording ? "Press shortcut keys…" : draft.hotkey}
              </div>
              <button
                onClick={() => setRecording((r) => !r)}
                className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl font-medium border transition ${
                  recording
                    ? "bg-[var(--accent)] text-white border-transparent"
                    : "border-[var(--border)] hover:bg-[var(--surface-muted)]"
                }`}
              >
                <Keyboard className="w-3.5 h-3.5" />
                {recording ? "Cancel" : "Record"}
              </button>
            </div>
            {hkCheck?.error && (
              <p className="text-rose-400 flex items-start gap-1.5">
                <AlertTriangle className="w-3.5 h-3.5 mt-0.5 shrink-0" />
                {hkCheck.error}
              </p>
            )}
            {hkCheck?.warning && !hkCheck.error && (
              <p className="text-amber-400 flex items-start gap-1.5">
                <AlertTriangle className="w-3.5 h-3.5 mt-0.5 shrink-0" />
                {hkCheck.warning}
              </p>
            )}
          </section>

          {/* Local-Only Privacy Lock */}
          <section className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-3.5 space-y-2">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 font-semibold text-emerald-500">
                <Lock className="w-4 h-4" />
                Local-Only Lock (Hard Block)
              </div>
              <input
                type="checkbox"
                checked={draft.localOnlyLock}
                onChange={(e) => setDraft({ ...draft, localOnlyLock: e.target.checked })}
                className="w-4 h-4 accent-emerald-500"
              />
            </div>
            <p className="text-[11px] text-[var(--text-muted)] leading-relaxed">
              Blocks all non-loopback requests in Rust before DNS lookup. Only local{" "}
              <code className="font-mono">llama.cpp</code> / loopback endpoints will be permitted in
              Phase 2.
            </p>
          </section>

          {/* Capture Preferences */}
          <section className="space-y-3">
            <label className="font-semibold text-[11px] uppercase tracking-wider text-[var(--text-muted)]">
              Capture & Workflow
            </label>
            <div className="grid grid-cols-2 gap-2">
              <label className="space-y-1">
                <span className="text-[var(--text-muted)]">Default Mode</span>
                <select
                  value={draft.defaultMode}
                  onChange={(e) =>
                    setDraft({ ...draft, defaultMode: e.target.value as CaptureMode })
                  }
                  className="w-full rounded-xl border border-[var(--border)] bg-[var(--surface-muted)] px-2.5 py-2"
                >
                  <option value="region">Region (Rect)</option>
                  <option value="freeform">Freeform (Lasso)</option>
                  <option value="window">Window</option>
                  <option value="fullscreen">Fullscreen</option>
                </select>
              </label>
              <label className="space-y-1">
                <span className="text-[var(--text-muted)]">After Capture</span>
                <select
                  value={draft.afterCapture}
                  onChange={(e) =>
                    setDraft({
                      ...draft,
                      afterCapture: e.target.value as AfterCaptureAction,
                    })
                  }
                  className="w-full rounded-xl border border-[var(--border)] bg-[var(--surface-muted)] px-2.5 py-2"
                >
                  <option value="donut">Filee Donut Menu</option>
                  <option value="editor">Cut & Edit Studio</option>
                  <option value="history">RAM History</option>
                </select>
              </label>
            </div>

            <label className="flex items-center justify-between py-1">
              <span>Auto-copy screenshot to clipboard</span>
              <input
                type="checkbox"
                checked={draft.autoCopy}
                onChange={(e) => setDraft({ ...draft, autoCopy: e.target.checked })}
                className="w-4 h-4 accent-[var(--accent)]"
              />
            </label>

            <label className="space-y-1 block">
              <span className="text-[var(--text-muted)]">Appearance Theme</span>
              <select
                value={draft.theme}
                onChange={(e) => setDraft({ ...draft, theme: e.target.value as ThemeMode })}
                className="w-full rounded-xl border border-[var(--border)] bg-[var(--surface-muted)] px-2.5 py-2"
              >
                <option value="dark">Dark</option>
                <option value="light">Light</option>
                <option value="system">System</option>
              </select>
            </label>
          </section>

          {/* Storage / Keep Screenshots */}
          <section className="space-y-3">
            <label className="font-semibold text-[11px] uppercase tracking-wider text-[var(--text-muted)]">
              RAM Ring Buffer & Save Option
            </label>
            <div className="grid grid-cols-2 gap-2">
              <label className="space-y-1">
                <span className="text-[var(--text-muted)]">Max RAM Snips</span>
                <input
                  type="number"
                  min={1}
                  max={50}
                  value={draft.maxHistoryItems}
                  onChange={(e) =>
                    setDraft({ ...draft, maxHistoryItems: Number(e.target.value) || 10 })
                  }
                  className="w-full rounded-xl border border-[var(--border)] bg-[var(--surface-muted)] px-2.5 py-2 font-mono"
                />
              </label>
              <label className="space-y-1">
                <span className="text-[var(--text-muted)]">Max RAM (MB)</span>
                <input
                  type="number"
                  min={32}
                  max={1024}
                  value={draft.maxRamMb}
                  onChange={(e) =>
                    setDraft({ ...draft, maxRamMb: Number(e.target.value) || 160 })
                  }
                  className="w-full rounded-xl border border-[var(--border)] bg-[var(--surface-muted)] px-2.5 py-2 font-mono"
                />
              </label>
            </div>

            <label className="flex items-center justify-between py-1">
              <span>Auto-save every capture to disk (opt-in)</span>
              <input
                type="checkbox"
                checked={draft.autoSaveEnabled}
                onChange={(e) => setDraft({ ...draft, autoSaveEnabled: e.target.checked })}
                className="w-4 h-4 accent-[var(--accent)]"
              />
            </label>

            <label className="space-y-1 block">
              <span className="text-[var(--text-muted)]">Default Save Format</span>
              <select
                value={draft.defaultSaveFormat}
                onChange={(e) =>
                  setDraft({ ...draft, defaultSaveFormat: e.target.value as ImageFormat })
                }
                className="w-full rounded-xl border border-[var(--border)] bg-[var(--surface-muted)] px-2.5 py-2"
              >
                <option value="png">PNG (Lossless)</option>
                <option value="webp">WebP (Compact)</option>
                <option value="jpeg">JPEG</option>
              </select>
            </label>
          </section>

          {/* OCR Status */}
          <section className="space-y-2">
            <label className="font-semibold text-[11px] uppercase tracking-wider text-[var(--text-muted)]">
              OCR Engine (Tesseract First)
            </label>
            <div className="rounded-xl border border-[var(--border)] bg-[var(--surface-muted)] p-3 space-y-2">
              {tesseractStatus?.available ? (
                <div className="flex items-center gap-2 text-emerald-500 font-medium">
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                  <span className="truncate">{tesseractStatus.version ?? "Tesseract ready"}</span>
                </div>
              ) : (
                <div className="space-y-1">
                  <div className="flex items-center gap-2 text-amber-400 font-medium">
                    <AlertTriangle className="w-4 h-4 shrink-0" />
                    Tesseract not detected on PATH
                  </div>
                  <code className="block text-[10px] font-mono text-[var(--text-muted)]">
                    {tesseractStatus?.installHint}
                  </code>
                </div>
              )}
              <label className="flex items-center justify-between pt-1">
                <span>Auto-invert dark terminals/IDEs</span>
                <input
                  type="checkbox"
                  checked={draft.ocrDarkModeAutoInvert}
                  onChange={(e) =>
                    setDraft({ ...draft, ocrDarkModeAutoInvert: e.target.checked })
                  }
                  className="w-4 h-4 accent-[var(--accent)]"
                />
              </label>
              <input
                type="text"
                placeholder="Optional custom tesseract binary path"
                value={draft.tesseractPath ?? ""}
                onChange={(e) =>
                  setDraft({ ...draft, tesseractPath: e.target.value || null })
                }
                className="w-full rounded-lg border border-[var(--border)] bg-[var(--surface-solid)] px-2.5 py-1.5 font-mono text-[11px]"
              />
            </div>
          </section>

          {error && <p className="text-rose-400 text-xs">{error}</p>}
        </div>

        <div className="px-5 py-3.5 border-t border-[var(--border)] flex items-center justify-end gap-2">
          <button
            onClick={onClose}
            className="px-3.5 py-2 rounded-xl border border-[var(--border)] hover:bg-[var(--surface-muted)] transition"
          >
            Cancel
          </button>
          <button
            onClick={handleSubmit}
            disabled={saving}
            className="px-4 py-2 rounded-xl bg-[var(--accent)] text-white font-semibold hover:opacity-90 disabled:opacity-50 transition"
          >
            {saving ? "Saving…" : "Save Settings"}
          </button>
        </div>
      </div>
    </div>
  );
};
