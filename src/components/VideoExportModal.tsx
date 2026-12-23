import { useEffect, useState } from 'react';
import { AlertCircle, Film, X } from 'lucide-react';
import type {
  ExportAspect,
  ExportFps,
  ExportLoopMode,
  ExportVideoFormat,
  VideoCapabilities,
} from '../types/ascii';

interface VideoExportModalProps {
  open: boolean;
  capabilities: VideoCapabilities | null;
  isExporting: boolean;
  exportProgress: number;
  exportStatus: string;
  exportError: string | null;
  onClose: () => void;
  onStartExport: (
    aspect: ExportAspect,
    format: ExportVideoFormat,
    loopMode: ExportLoopMode,
    fps: ExportFps
  ) => void;
  onCancelExport: () => void;
}

export function VideoExportModal({
  open,
  capabilities,
  isExporting,
  exportProgress,
  exportStatus,
  exportError,
  onClose,
  onStartExport,
  onCancelExport,
}: VideoExportModalProps) {
  const [aspect, setAspect] = useState<ExportAspect>('reels');
  const [format, setFormat] = useState<ExportVideoFormat>('webm');
  const [loopMode, setLoopMode] = useState<ExportLoopMode>('boomerang');
  const [fps, setFps] = useState<ExportFps>(120);

  useEffect(() => {
    if (!capabilities) return;
    if (capabilities.webmSupported) {
      setFormat('webm');
    } else if (capabilities.mp4Supported) {
      setFormat('mp4');
    }
  }, [capabilities]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isExporting) onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, isExporting, onClose]);

  if (!open) return null;

  const canStart =
    capabilities !== null &&
    ((format === 'mp4' && capabilities.mp4Supported) ||
      (format === 'webm' && capabilities.webmSupported));

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="export-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
      onClick={(e) => {
        if (e.target === e.currentTarget && !isExporting) onClose();
      }}
    >
      <div className="w-full max-w-[480px] rounded-2xl border border-white/[0.12] bg-[#111112] p-6 shadow-2xl">
        <div className="flex items-start justify-between gap-4">
          <div>
            <h2 id="export-modal-title" className="font-pixel-display text-[14px] font-bold text-[#f4f4f5]">
              Export Animation Video
            </h2>
            <p className="mt-1 text-xs text-zinc-400">
              Renders the particle animation with your active colors, character set, and glow/CRT
              effects directly in your browser.
            </p>
          </div>
          {!isExporting && (
            <button
              type="button"
              onClick={onClose}
              aria-label="Close export dialog"
              className="rounded-md p-1 text-zinc-400 transition-colors hover:bg-white/[0.08] hover:text-white"
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>

        {/* Aspect ratio selector */}
        <div className="mt-5 flex flex-col gap-2">
          <span className="text-xs font-medium text-zinc-300">Frame Format</span>
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              disabled={isExporting}
              onClick={() => setAspect('reels')}
              className={`flex flex-col rounded-xl border p-3 text-left transition-colors ${
                aspect === 'reels'
                  ? 'border-white/30 bg-[#1c1c20] text-white'
                  : 'border-white/[0.08] bg-[#0b0b0c] text-zinc-400 hover:border-white/20'
              }`}
            >
              <span className="text-xs font-medium">Reels Portrait</span>
              <span className="mt-0.5 font-mono text-[11px] text-zinc-500">1080 × 1920 (9:16)</span>
            </button>

            <button
              type="button"
              disabled={isExporting}
              onClick={() => setAspect('match')}
              className={`flex flex-col rounded-xl border p-3 text-left transition-colors ${
                aspect === 'match'
                  ? 'border-white/30 bg-[#1c1c20] text-white'
                  : 'border-white/[0.08] bg-[#0b0b0c] text-zinc-400 hover:border-white/20'
              }`}
            >
              <span className="text-xs font-medium">Match Image</span>
              <span className="mt-0.5 font-mono text-[11px] text-zinc-500">Original aspect ratio</span>
            </button>
          </div>
        </div>

        {/* Loop mode & Frame rate */}
        <div className="mt-4 grid grid-cols-2 gap-3">
          <div className="flex flex-col gap-2">
            <span className="text-xs font-medium text-zinc-300">Playback Loop</span>
            <div className="grid grid-cols-2 gap-1 rounded-lg bg-[#080808] p-1">
              <button
                type="button"
                disabled={isExporting}
                onClick={() => setLoopMode('once')}
                className={`rounded-md py-1.5 text-[11px] font-medium transition-colors whitespace-nowrap ${
                  loopMode === 'once' ? 'bg-[#232327] text-white' : 'text-zinc-400 hover:text-zinc-200'
                }`}
              >
                Hold End
              </button>
              <button
                type="button"
                disabled={isExporting}
                onClick={() => setLoopMode('boomerang')}
                className={`rounded-md py-1.5 text-[11px] font-medium transition-colors whitespace-nowrap ${
                  loopMode === 'boomerang'
                    ? 'bg-[#232327] text-white'
                    : 'text-zinc-400 hover:text-zinc-200'
                }`}
              >
                Boomerang
              </button>
            </div>
          </div>

          <div className="flex flex-col gap-2">
            <span className="text-xs font-medium text-zinc-300">Frame Rate</span>
            <div className="grid grid-cols-3 gap-0.5 rounded-lg bg-[#080808] p-1">
              {([30, 60, 120] as const).map((rate) => (
                <button
                  key={rate}
                  type="button"
                  disabled={isExporting}
                  onClick={() => setFps(rate)}
                  className={`rounded-md py-1.5 text-[11px] font-medium tabular-nums transition-colors whitespace-nowrap ${
                    fps === rate ? 'bg-[#232327] text-white' : 'text-zinc-400 hover:text-zinc-200'
                  }`}
                >
                  {rate}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Real codec selector */}
        <div className="mt-4 flex flex-col gap-2">
          <span className="text-xs font-medium text-zinc-300">Video Codec</span>
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              disabled={isExporting || !capabilities?.webmSupported}
              onClick={() => setFormat('webm')}
              className={`flex flex-col rounded-xl border p-3 text-left transition-colors disabled:cursor-not-allowed disabled:opacity-45 ${
                format === 'webm'
                  ? 'border-white/30 bg-[#1c1c20] text-white'
                  : 'border-white/[0.08] bg-[#0b0b0c] text-zinc-400 hover:border-white/20'
              }`}
            >
              <span className="text-xs font-medium">WebM</span>
              <span className="mt-0.5 font-mono text-[11px] text-zinc-500">
                {capabilities?.webmSupported ? 'Native MediaRecorder' : 'Not supported'}
              </span>
            </button>

            <button
              type="button"
              disabled={isExporting || !capabilities?.mp4Supported}
              onClick={() => setFormat('mp4')}
              className={`flex flex-col rounded-xl border p-3 text-left transition-colors disabled:cursor-not-allowed disabled:opacity-45 ${
                format === 'mp4'
                  ? 'border-white/30 bg-[#1c1c20] text-white'
                  : 'border-white/[0.08] bg-[#0b0b0c] text-zinc-400 hover:border-white/20'
              }`}
            >
              <span className="text-xs font-medium">MP4 (H.264)</span>
              <span className="mt-0.5 font-mono text-[11px] text-zinc-500">
                {capabilities?.mp4Supported ? 'WebCodecs encoder' : 'Unavailable here'}
              </span>
            </button>
          </div>
          {capabilities && !capabilities.mp4Supported && (
            <p className="text-[11px] text-zinc-500">{capabilities.mp4Reason}</p>
          )}
        </div>

        {/* Active progress bar */}
        {isExporting && (
          <div className="mt-5 flex flex-col gap-2 rounded-xl border border-white/[0.08] bg-[#0b0b0c] p-3.5">
            <div className="flex items-center justify-between font-mono text-[11px] text-zinc-300">
              <span>{exportStatus || 'Rendering video…'}</span>
              <span className="tabular-nums">{Math.round(exportProgress * 100)}%</span>
            </div>
            <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/[0.08]">
              <div
                className="h-full rounded-full bg-[#f4f4f5] transition-[width] duration-100"
                style={{ width: `${Math.max(2, Math.round(exportProgress * 100))}%` }}
              />
            </div>
          </div>
        )}

        {exportError && (
          <div
            role="alert"
            className="mt-4 flex items-start gap-2.5 rounded-xl border border-red-500/25 bg-red-500/[0.07] px-3 py-2.5 text-xs text-red-200"
          >
            <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-red-400" />
            <span>{exportError}</span>
          </div>
        )}

        {/* Actions */}
        <div className="mt-6 flex items-center justify-end gap-2.5">
          {isExporting ? (
            <button
              type="button"
              onClick={onCancelExport}
              className="rounded-lg border border-white/[0.15] px-4 py-2 text-xs font-medium text-zinc-200 transition-colors hover:bg-white/[0.06]"
            >
              Cancel Export
            </button>
          ) : (
            <>
              <button
                type="button"
                onClick={onClose}
                className="rounded-lg px-4 py-2 text-xs font-medium text-zinc-400 transition-colors hover:text-white"
              >
                Close
              </button>
              <button
                type="button"
                disabled={!canStart}
                onClick={() => onStartExport(aspect, format, loopMode, fps)}
                className="inline-flex items-center gap-2 rounded-lg bg-[#f4f4f5] px-4 py-2 font-pixel-display text-[11px] font-bold tracking-[0.03em] text-[#080808] transition-colors hover:bg-white disabled:opacity-40"
              >
                <Film className="h-3.5 w-3.5" />
                <span>Start Export</span>
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
