import { useState, type DragEvent } from 'react';
import { AlertCircle, ImagePlus, Upload } from 'lucide-react';
import { SAMPLE_PHOTOS } from '../data/samples';
import type { SamplePhoto } from '../types/ascii';

interface UploadHeroProps {
  error: string | null;
  isLoading: boolean;
  onFileSelected: (file: File) => void;
  onSampleSelected: (sample: SamplePhoto) => void;
  onTriggerUpload: () => void;
}

export function UploadHero({
  error,
  isLoading,
  onFileSelected,
  onSampleSelected,
  onTriggerUpload,
}: UploadHeroProps) {
  const [isDragging, setIsDragging] = useState(false);

  const handleDragOver = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    event.stopPropagation();
    if (!isDragging) setIsDragging(true);
  };

  const handleDragLeave = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    event.stopPropagation();
    if (event.currentTarget.contains(event.relatedTarget as Node)) return;
    setIsDragging(false);
  };

  const handleDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    event.stopPropagation();
    setIsDragging(false);
    const file = event.dataTransfer.files?.[0];
    if (file) {
      onFileSelected(file);
    }
  };

  return (
    <section
      id="studio"
      className="mx-auto flex w-full max-w-[1120px] flex-col items-center px-4 pt-12 pb-16 sm:px-6 sm:pt-16 lg:px-8"
    >
      {/* Editorial headline */}
      <div className="mb-10 max-w-3xl text-center">
        <p className="mb-4 font-pixel-display text-[10px] sm:text-[11px] tracking-[0.12em] text-zinc-500">
          Local Canvas Processing · Full-Color Output
        </p>
        <h1
          className="font-pixel-display text-[clamp(1.65rem,3.6vw,2.85rem)] font-bold leading-[1.2] tracking-[-0.02em] text-[#f4f4f5]"
          style={{ textWrap: 'balance' }}
        >
          Turn your images into living ASCII art.
        </h1>
        <p className="mx-auto mt-5 max-w-[54ch] text-[16px] leading-[1.6] text-zinc-400">
          Upload a photograph and watch thousands of colored ASCII characters scatter across the
          canvas and assemble into your image—rendered entirely in your browser.
        </p>
      </div>

      {/* Drag & drop upload surface */}
      <div
        role="button"
        tabIndex={0}
        aria-label="Upload an image file"
        onClick={onTriggerUpload}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            onTriggerUpload();
          }
        }}
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
        className={`group relative flex w-full max-w-[780px] flex-col items-center justify-center rounded-2xl border border-dashed px-6 py-16 sm:px-12 sm:py-20 text-center transition-all duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/40 ${
          isDragging
            ? 'border-white/60 bg-white/[0.05] scale-[1.008]'
            : 'border-white/[0.15] bg-[#111112] hover:border-white/30 hover:bg-[#141416]'
        }`}
      >
        <div
          className={`mb-5 flex h-14 w-14 items-center justify-center rounded-xl border transition-colors ${
            isDragging
              ? 'border-white/35 bg-white/10 text-white'
              : 'border-white/[0.1] bg-[#171719] text-zinc-300 group-hover:border-white/20 group-hover:text-white'
          }`}
        >
          {isLoading ? (
            <div className="h-5 w-5 animate-spin rounded-full border-2 border-white/20 border-t-white" />
          ) : isDragging ? (
            <ImagePlus className="h-6 w-6" strokeWidth={1.6} />
          ) : (
            <Upload className="h-6 w-6" strokeWidth={1.6} />
          )}
        </div>

        <p className="font-pixel-display text-[15px] sm:text-[17px] font-normal tracking-[0.01em] text-[#f4f4f5]">
          {isLoading
            ? 'Analyzing pixels in your browser…'
            : isDragging
              ? 'Drop your image to begin'
              : 'Drag and drop a photograph here'}
        </p>

        <p className="mt-2.5 text-[15px] text-zinc-400">
          or select a file from your computer or mobile gallery
        </p>

        <span
          className="mt-7 inline-flex items-center gap-2 rounded-lg bg-[#f4f4f5] px-5 py-2.5 font-pixel-display text-[12px] font-bold tracking-[0.04em] text-[#080808] transition-colors group-hover:bg-white"
        >
          Choose Image
        </span>

        <div className="mt-6 flex flex-wrap items-center justify-center gap-x-2.5 gap-y-1 text-[12px] text-zinc-500">
          <span>JPG, JPEG, PNG, WebP</span>
          <span aria-hidden="true">·</span>
          <span>Max 25 MB</span>
          <span aria-hidden="true">·</span>
          <span>Processed offline in browser</span>
        </div>
      </div>

      {/* Inline error display */}
      {error && (
        <div
          role="alert"
          className="mt-5 flex w-full max-w-[780px] items-start gap-3 rounded-xl border border-red-500/25 bg-red-500/[0.07] px-4 py-3 text-sm text-red-200"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-400" />
          <span>{error}</span>
        </div>
      )}

      {/* Optional sample photographs (no auto-transformation until user clicks) */}
      <div className="mt-14 w-full max-w-[780px]">
        <div className="mb-4 flex items-baseline justify-between gap-4 border-b border-white/[0.08] pb-2.5">
          <h2 className="font-pixel-display text-[11px] font-normal tracking-[0.04em] text-zinc-300">
            Or try a sample photograph
          </h2>
          <span className="text-[12px] text-zinc-500">Processed with the exact same engine</span>
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          {SAMPLE_PHOTOS.map((sample) => (
            <button
              key={sample.id}
              type="button"
              disabled={isLoading}
              onClick={() => onSampleSelected(sample)}
              className="group flex flex-col overflow-hidden rounded-xl border border-white/[0.08] bg-[#111112] text-left transition-all duration-200 hover:border-white/25 hover:bg-[#151517] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/40 disabled:opacity-50"
            >
              <div className="relative h-44 w-full overflow-hidden bg-[#0a0a0b]">
                <img
                  src={sample.src}
                  alt={sample.title}
                  referrerPolicy="no-referrer"
                  className="h-full w-full object-cover transition-transform duration-500 ease-out group-hover:scale-[1.03]"
                />
              </div>
              <div className="flex flex-col gap-0.5 px-3.5 py-3">
                <span className="text-[15px] font-semibold text-[#f4f4f5]">{sample.title}</span>
                <span className="text-[12px] text-zinc-500">{sample.subtitle}</span>
              </div>
            </button>
          ))}
        </div>
      </div>
    </section>
  );
}
