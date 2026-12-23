import { Check, Columns2, Copy, Download, Film, RotateCcw } from 'lucide-react';

interface ExportBarProps {
  hasGrid: boolean;
  isExportingPng: boolean;
  isExportingPoster: boolean;
  isExportingVideo: boolean;
  copied: boolean;
  onDownloadPng: () => void;
  onDownloadSplitPoster: () => void;
  onOpenVideoExport: () => void;
  onCopyAscii: () => void;
  onReset: () => void;
}

export function ExportBar({
  hasGrid,
  isExportingPng,
  isExportingPoster,
  isExportingVideo,
  copied,
  onDownloadPng,
  onDownloadSplitPoster,
  onOpenVideoExport,
  onCopyAscii,
  onReset,
}: ExportBarProps) {
  return (
    <section
      id="export-actions"
      aria-label="Export and project actions"
      className="flex flex-wrap items-center justify-between gap-2.5 rounded-xl border border-white/[0.08] bg-[#111112] px-3.5 py-2.5"
    >
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          disabled={!hasGrid || isExportingPng}
          onClick={onDownloadPng}
          className="inline-flex items-center gap-1.5 rounded-lg bg-[#f4f4f5] px-3.5 py-2 text-xs font-semibold text-[#080808] transition-colors hover:bg-white disabled:opacity-40 whitespace-nowrap"
        >
          <Download className="h-3.5 w-3.5" />
          <span>{isExportingPng ? 'Rendering…' : 'Download PNG'}</span>
        </button>

        <button
          type="button"
          disabled={!hasGrid || isExportingPoster}
          onClick={onDownloadSplitPoster}
          className="inline-flex items-center gap-1.5 rounded-lg border border-white/[0.12] bg-[#18181b] px-3 py-2 text-xs font-medium text-[#f4f4f5] transition-colors hover:border-white/25 hover:bg-[#202024] disabled:opacity-40 whitespace-nowrap"
        >
          <Columns2 className="h-3.5 w-3.5" />
          <span>{isExportingPoster ? 'Rendering…' : 'Split Poster'}</span>
        </button>

        <button
          type="button"
          disabled={!hasGrid || isExportingVideo}
          onClick={onOpenVideoExport}
          className="inline-flex items-center gap-1.5 rounded-lg border border-white/[0.12] bg-[#18181b] px-3 py-2 text-xs font-medium text-[#f4f4f5] transition-colors hover:border-white/25 hover:bg-[#202024] disabled:opacity-40 whitespace-nowrap"
        >
          <Film className="h-3.5 w-3.5" />
          <span>Export Video</span>
        </button>

        <button
          type="button"
          disabled={!hasGrid}
          onClick={onCopyAscii}
          className="inline-flex items-center gap-1.5 rounded-lg border border-white/[0.08] bg-transparent px-3 py-2 text-xs font-medium text-zinc-300 transition-colors hover:border-white/20 hover:text-white disabled:opacity-40 whitespace-nowrap"
        >
          {copied ? (
            <>
              <Check className="h-3.5 w-3.5 text-emerald-400" />
              <span className="text-emerald-300">Copied</span>
            </>
          ) : (
            <>
              <Copy className="h-3.5 w-3.5" />
              <span>Copy Text</span>
            </>
          )}
        </button>
      </div>

      <button
        type="button"
        onClick={onReset}
        className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium text-zinc-400 transition-colors hover:bg-white/[0.05] hover:text-zinc-100 whitespace-nowrap"
      >
        <RotateCcw className="h-3.5 w-3.5" />
        <span>Reset</span>
      </button>
    </section>
  );
}
