import React, { useState } from "react";
import { AlertTriangle, Check, Copy, FileText, RefreshCw, Sparkles, X } from "lucide-react";
import { api } from "../lib/api";
import type { OcrResult, TesseractStatus } from "../types/snaplens";

interface OcrModalProps {
  snipId: string;
  result: OcrResult | null;
  error: string | null;
  tesseractStatus: TesseractStatus | null;
  loading: boolean;
  onRetry: (forceInvert: boolean) => void;
  onClose: () => void;
}

export const OcrModal: React.FC<OcrModalProps> = ({
  snipId,
  result,
  error,
  tesseractStatus,
  loading,
  onRetry,
  onClose,
}) => {
  const [editedText, setEditedText] = useState(result?.text ?? "");
  const [copiedState, setCopiedState] = useState<"text" | "both" | null>(null);
  const [note, setNote] = useState<string | null>(null);

  React.useEffect(() => {
    if (result) setEditedText(result.text);
  }, [result]);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-sm p-4">
      <div className="w-full max-w-2xl rounded-2xl glass-panel shadow-2xl overflow-hidden text-[var(--text)]">
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-[var(--border)]">
          <div className="flex items-center gap-2.5">
            <div className="p-1.5 rounded-lg bg-emerald-500/15 text-emerald-500">
              <FileText className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-sm font-semibold">Smart OCR (Tesseract First)</h3>
              <p className="text-[11px] text-[var(--text-muted)]">
                Processed in memory via stdin/stdout — zero temp files written
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-lg hover:bg-[var(--surface-muted)] text-[var(--text-muted)]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-3">
          {loading ? (
            <div className="py-12 text-center text-sm text-[var(--text-muted)] animate-pulse">
              Running Tesseract OCR in memory…
            </div>
          ) : error ? (
            <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-4 space-y-2 text-sm">
              <div className="flex items-center gap-2 font-semibold text-amber-500">
                <AlertTriangle className="w-4 h-4" />
                OCR Unavailable
              </div>
              <p className="text-xs leading-relaxed text-[var(--text)]">{error}</p>
              {tesseractStatus && !tesseractStatus.available && (
                <code className="block text-xs font-mono px-3 py-2 rounded-lg bg-slate-950/60 text-sky-300">
                  {tesseractStatus.installHint}
                </code>
              )}
            </div>
          ) : result ? (
            <>
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <span className="px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-500 font-medium">
                  Confidence: {result.avgConfidence.toFixed(1)}%
                </span>
                <span className="px-2 py-0.5 rounded-full bg-[var(--surface-muted)] text-[var(--text-muted)] font-mono">
                  {result.wordBoxes.length} words
                </span>
                {result.usedDarkInversion && (
                  <span className="px-2 py-0.5 rounded-full bg-sky-500/15 text-sky-400">
                    Dark-mode inverted
                  </span>
                )}
                {result.recommendVlmFallback && (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-400">
                    <Sparkles className="w-3 h-3" />
                    Low confidence — VLM fallback arrives in Phase 2
                  </span>
                )}
              </div>

              <textarea
                value={editedText}
                onChange={(e) => setEditedText(e.target.value)}
                rows={10}
                className="w-full rounded-xl border border-[var(--border)] bg-[var(--surface-solid)] p-3 font-mono text-xs leading-relaxed focus:outline-none focus:ring-2 focus:ring-[var(--accent)] resize-y"
                placeholder="No text detected in this capture."
              />

              {note && <p className="text-xs text-[var(--text-muted)]">{note}</p>}

              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                <div className="flex items-center gap-2">
                  <button
                    onClick={() => onRetry(!result.usedDarkInversion)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-medium border border-[var(--border)] hover:bg-[var(--surface-muted)] transition"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    Retry {result.usedDarkInversion ? "Normal" : "Dark-Invert"}
                  </button>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    onClick={async () => {
                      const msg = await api.copySnipBoth(snipId, editedText);
                      setNote(msg);
                      setCopiedState("both");
                      setTimeout(() => setCopiedState(null), 1500);
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-medium border border-[var(--border)] hover:bg-[var(--surface-muted)] transition"
                  >
                    {copiedState === "both" ? (
                      <Check className="w-3.5 h-3.5 text-emerald-500" />
                    ) : (
                      <Copy className="w-3.5 h-3.5" />
                    )}
                    Copy Image
                  </button>
                  <button
                    onClick={async () => {
                      await api.copyText(editedText);
                      setCopiedState("text");
                      setTimeout(() => setCopiedState(null), 1500);
                    }}
                    className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl text-xs font-semibold bg-[var(--accent)] text-white hover:opacity-90 transition"
                  >
                    {copiedState === "text" ? (
                      <Check className="w-3.5 h-3.5" />
                    ) : (
                      <Copy className="w-3.5 h-3.5" />
                    )}
                    {copiedState === "text" ? "Copied Text!" : "Copy Text"}
                  </button>
                </div>
              </div>
            </>
          ) : null}
        </div>
      </div>
    </div>
  );
};
