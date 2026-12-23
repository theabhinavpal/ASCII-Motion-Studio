import { useState } from 'react';
import {
  Check,
  ChevronDown,
  Columns2,
  Copy,
  Download,
  Film,
  RotateCcw,
  Upload,
} from 'lucide-react';
import {
  CHARSET_PRESETS,
  DEFAULT_ADJUSTMENTS,
  type AnimationSpeed,
  type AnimationStyle,
  type AsciiGridData,
  type AsciiSettings,
  type BackgroundMode,
  type CharacterSize,
  type CharsetPreset,
  type ColorMode,
  type CursorMode,
  type DensityLevel,
  type ImageAdjustments,
  type SourceImageMeta,
} from '../types/ascii';

interface ControlsPanelProps {
  sourceMeta: SourceImageMeta;
  grid: AsciiGridData | null;
  settings: AsciiSettings;
  isProcessing: boolean;
  isExportingPng: boolean;
  isExportingPoster: boolean;
  isExportingVideo: boolean;
  copied: boolean;
  onChange: (patch: Partial<AsciiSettings>) => void;
  onAdjustmentsChange: (patch: Partial<ImageAdjustments>) => void;
  onReplace: () => void;
  onReset: () => void;
  onDownloadPng: () => void;
  onDownloadSplitPoster: () => void;
  onOpenVideoExport: () => void;
  onCopyAscii: () => void;
}

const CURSOR_OPTIONS: { value: CursorMode; label: string; hint: string }[] = [
  { value: 'off', label: 'Off', hint: 'Static view without pointer interaction' },
  { value: 'repel', label: 'Repel', hint: 'Pushes characters away as you move' },
  { value: 'swirl', label: 'Swirl', hint: 'Vortex spin following your pointer' },
  { value: 'attract', label: 'Attract', hint: 'Gravity well · hold click to pull harder' },
  { value: 'ripple', label: 'Ripple', hint: 'Moving wakes · click for a shockwave' },
  { value: 'magnetic', label: 'Magnetic', hint: 'Liquid drag along swipe momentum' },
  { value: 'scatter', label: 'Scatter', hint: 'Click or tap to burst characters outward' },
  { value: 'drag', label: 'Drag', hint: 'Scoop & pour kinetic sand with wind & bounce' },
  { value: 'spotlight', label: 'Spotlight', hint: 'Circular lens revealing original photo' },
];

const DENSITY_OPTIONS: { value: DensityLevel; label: string }[] = [
  { value: 'low', label: 'Low' },
  { value: 'medium', label: 'Medium' },
  { value: 'high', label: 'High' },
  { value: 'ultra', label: 'Ultra' },
];

const SPEED_OPTIONS: { value: AnimationSpeed; label: string }[] = [
  { value: 'slow', label: 'Slow' },
  { value: 'normal', label: 'Normal' },
  { value: 'fast', label: 'Fast' },
];

const SIZE_OPTIONS: { value: CharacterSize; label: string }[] = [
  { value: 'small', label: 'Small' },
  { value: 'medium', label: 'Medium' },
  { value: 'large', label: 'Large' },
];

const STYLE_OPTIONS: { value: AnimationStyle; label: string; hint: string }[] = [
  {
    value: 'assembly',
    label: 'Particle Assembly',
    hint: 'Characters rush in from outside the canvas edges',
  },
  {
    value: 'scatter',
    label: 'Random Scatter to Image',
    hint: 'Explosive glyph scramble locking to grid',
  },
  {
    value: 'dissolve',
    label: 'Dissolve and Reconstruct',
    hint: 'Diagonal wave reconstruction from fragments',
  },
];

const CHARSET_OPTIONS: { value: CharsetPreset; label: string }[] = [
  { value: 'classic', label: 'Classic' },
  { value: 'blocks', label: 'Blocks' },
  { value: 'dots', label: 'Dots' },
  { value: 'binary', label: 'Binary' },
  { value: 'katakana', label: 'Matrix' },
  { value: 'custom', label: 'Word' },
];

const BACKGROUND_OPTIONS: { value: BackgroundMode; label: string }[] = [
  { value: 'black', label: 'Pure Black' },
  { value: 'dark-grey', label: 'Dark Grey' },
  { value: 'transparent', label: 'Transparent' },
];

const COLOR_OPTIONS: { value: ColorMode; label: string }[] = [
  { value: 'original', label: 'Original' },
  { value: 'monochrome', label: 'Mono' },
  { value: 'amber', label: 'Amber' },
  { value: 'emerald', label: 'Emerald' },
  { value: 'thermal', label: 'Thermal' },
  { value: 'custom', label: 'Custom' },
];

const CUSTOM_SWATCHES = ['#38bdf8', '#f59e0b', '#22c55e', '#f43f5e', '#a78bfa', '#f4f4f5'];

function formatBytes(bytes: number): string {
  if (!bytes) return '';
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function ControlsPanel({
  sourceMeta,
  grid,
  settings,
  isProcessing,
  isExportingPng,
  isExportingPoster,
  isExportingVideo,
  copied,
  onChange,
  onAdjustmentsChange,
  onReplace,
  onReset,
  onDownloadPng,
  onDownloadSplitPoster,
  onOpenVideoExport,
  onCopyAscii,
}: ControlsPanelProps) {
  const [fxOpen, setFxOpen] = useState(true);
  const adj = settings.adjustments;
  const hasCustomAdjustments =
    adj.brightness !== 0 ||
    adj.contrast !== 1.0 ||
    adj.saturation !== 1.0 ||
    adj.glow !== 0 ||
    adj.scanlines;

  const rampPreview =
    settings.charsetPreset === 'custom'
      ? settings.customWord.trim() || 'ASCII'
      : CHARSET_PRESETS[settings.charsetPreset].preview;

  const activeCursorHint =
    CURSOR_OPTIONS.find((opt) => opt.value === settings.cursorMode)?.hint ?? '';

  return (
    <aside
      aria-label="Tools and transformation settings"
      className="flex w-full flex-col border-t border-white/[0.08] bg-[#0e0e10] lg:h-full lg:w-[356px] lg:shrink-0 lg:border-t-0 lg:border-l xl:w-[376px]"
    >
      {/* Scrollable controls stack */}
      <div className="studio-scroll flex flex-1 flex-col gap-5 p-4 sm:p-5 lg:overflow-y-auto">
        {/* Source image header */}
        <div className="flex items-center gap-3.5 rounded-xl border border-white/[0.07] bg-[#141417] p-3">
          <div className="h-12 w-12 shrink-0 overflow-hidden rounded-lg border border-white/[0.08] bg-[#080808]">
            <img
              src={sourceMeta.objectUrl}
              alt={sourceMeta.name}
              referrerPolicy="no-referrer"
              className="h-full w-full object-cover"
            />
          </div>
          <div className="min-w-0 flex-1">
            <p className="truncate text-xs font-semibold text-[#f4f4f5]" title={sourceMeta.name}>
              {sourceMeta.name}
            </p>
            <p className="mt-0.5 font-mono text-[10px] tabular-nums text-zinc-500">
              {sourceMeta.width} × {sourceMeta.height}
              {sourceMeta.sizeBytes > 0 ? ` · ${formatBytes(sourceMeta.sizeBytes)}` : ''}
            </p>
            <div className="mt-1.5 flex items-center gap-3 text-[11px]">
              <button
                type="button"
                onClick={onReplace}
                className="inline-flex items-center gap-1 text-zinc-300 transition-colors hover:text-white"
              >
                <Upload className="h-3 w-3" />
                <span>Replace</span>
              </button>
              <span className="text-zinc-700" aria-hidden="true">
                ·
              </span>
              <button
                type="button"
                onClick={onReset}
                className="inline-flex items-center gap-1 text-zinc-500 transition-colors hover:text-zinc-200"
              >
                <RotateCcw className="h-3 w-3" />
                <span>Clear</span>
              </button>
            </div>
          </div>
        </div>

        {/* 1. Interactive Cursor Physics & Lens */}
        <section className="flex flex-col gap-2">
          <div className="flex items-center justify-between gap-2">
            <h2 className="font-pixel-display text-[10px] font-bold tracking-[0.04em] text-zinc-200">
              Cursor Physics
            </h2>
            <span className="text-[11px] capitalize text-zinc-500">
              {settings.cursorMode}
            </span>
          </div>
          <div className="grid grid-cols-3 gap-1 rounded-lg bg-[#080808] p-1">
            {CURSOR_OPTIONS.map((opt) => {
              const active = settings.cursorMode === opt.value;
              return (
                <button
                  key={opt.value}
                  type="button"
                  aria-pressed={active}
                  onClick={() => onChange({ cursorMode: opt.value })}
                  className={`rounded-md px-1 py-1.5 text-[11px] font-medium transition-colors whitespace-nowrap ${
                    active ? 'bg-[#26262b] text-white' : 'text-zinc-400 hover:text-zinc-200'
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
          {activeCursorHint && (
            <p className="text-[11px] leading-snug text-zinc-500">{activeCursorHint}</p>
          )}
        </section>

        {/* 2. Character Density */}
        <section className="flex flex-col gap-2 border-t border-white/[0.06] pt-4">
          <div className="flex items-center justify-between">
            <h2 className="font-pixel-display text-[10px] font-bold tracking-[0.04em] text-zinc-200">
              Character Density
            </h2>
            {isProcessing ? (
              <span className="text-[11px] text-zinc-400">Updating…</span>
            ) : (
              grid && (
                <span className="text-[11px] tabular-nums text-zinc-500">
                  {grid.activeCount.toLocaleString()} glyphs
                </span>
              )
            )}
          </div>
          <div className="grid grid-cols-4 gap-1 rounded-lg bg-[#080808] p-1">
            {DENSITY_OPTIONS.map((opt) => {
              const active = settings.density === opt.value;
              return (
                <button
                  key={opt.value}
                  type="button"
                  aria-pressed={active}
                  onClick={() => onChange({ density: opt.value })}
                  className={`rounded-md py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                    active ? 'bg-[#26262b] text-white' : 'text-zinc-400 hover:text-zinc-200'
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
        </section>

        {/* 3. Character Set / Custom Word Portrait */}
        <section className="flex flex-col gap-2">
          <div className="flex items-center justify-between gap-2">
            <h2 className="font-pixel-display text-[10px] font-bold tracking-[0.04em] text-zinc-200">
              Character Set
            </h2>
            <span className="font-ascii-glyph max-w-[140px] truncate text-[10px] text-zinc-500">
              {rampPreview}
            </span>
          </div>
          <div className="grid grid-cols-3 gap-1 rounded-lg bg-[#080808] p-1">
            {CHARSET_OPTIONS.map((opt) => {
              const active = settings.charsetPreset === opt.value;
              return (
                <button
                  key={opt.value}
                  type="button"
                  aria-pressed={active}
                  onClick={() => onChange({ charsetPreset: opt.value })}
                  className={`rounded-md py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                    active ? 'bg-[#26262b] text-white' : 'text-zinc-400 hover:text-zinc-200'
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
          {settings.charsetPreset === 'custom' && (
            <input
              type="text"
              maxLength={32}
              value={settings.customWord}
              placeholder="Type a word or name…"
              aria-label="Custom text for portrait characters"
              onChange={(e) => onChange({ customWord: e.target.value })}
              className="w-full rounded-lg border border-white/[0.12] bg-[#080808] px-3 py-1.5 font-mono text-xs text-white placeholder:text-zinc-600 focus:border-white/35 focus:outline-none"
            />
          )}
        </section>

        {/* 4. Animation Style */}
        <section className="flex flex-col gap-2 border-t border-white/[0.06] pt-4">
          <h2 className="font-pixel-display text-[10px] font-bold tracking-[0.04em] text-zinc-200">
            Animation Style
          </h2>
          <div className="flex flex-col gap-1.5">
            {STYLE_OPTIONS.map((opt) => {
              const active = settings.animationStyle === opt.value;
              return (
                <button
                  key={opt.value}
                  type="button"
                  aria-pressed={active}
                  onClick={() => onChange({ animationStyle: opt.value })}
                  className={`flex flex-col rounded-lg border px-3 py-2 text-left transition-colors ${
                    active
                      ? 'border-white/25 bg-[#1b1b1f] text-white'
                      : 'border-white/[0.06] bg-[#121215] text-zinc-400 hover:border-white/15 hover:text-zinc-200'
                  }`}
                >
                  <span className="text-xs font-medium">{opt.label}</span>
                  <span className="mt-0.5 text-[11px] text-zinc-500">{opt.hint}</span>
                </button>
              );
            })}
          </div>
        </section>

        {/* 5. Speed & Glyph Size */}
        <section className="flex flex-col gap-3">
          <div className="flex flex-col gap-1.5">
            <span className="text-xs font-medium text-zinc-300">Speed</span>
            <div className="grid grid-cols-3 gap-1 rounded-lg bg-[#080808] p-1">
              {SPEED_OPTIONS.map((opt) => {
                const active = settings.speed === opt.value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    aria-pressed={active}
                    onClick={() => onChange({ speed: opt.value })}
                    className={`rounded-md py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                      active ? 'bg-[#26262b] text-white' : 'text-zinc-400 hover:text-zinc-200'
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="flex flex-col gap-1.5">
            <span className="text-xs font-medium text-zinc-300">Glyph Size</span>
            <div className="grid grid-cols-3 gap-1 rounded-lg bg-[#080808] p-1">
              {SIZE_OPTIONS.map((opt) => {
                const active = settings.charSize === opt.value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    aria-pressed={active}
                    onClick={() => onChange({ charSize: opt.value })}
                    className={`rounded-md py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                      active ? 'bg-[#26262b] text-white' : 'text-zinc-400 hover:text-zinc-200'
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>
        </section>

        {/* 6. Background */}
        <section className="flex flex-col gap-2 border-t border-white/[0.06] pt-4">
          <h2 className="font-pixel-display text-[10px] font-bold tracking-[0.04em] text-zinc-200">
            Background
          </h2>
          <div className="grid grid-cols-3 gap-1 rounded-lg bg-[#080808] p-1">
            {BACKGROUND_OPTIONS.map((opt) => {
              const active = settings.background === opt.value;
              return (
                <button
                  key={opt.value}
                  type="button"
                  aria-pressed={active}
                  onClick={() => onChange({ background: opt.value })}
                  className={`rounded-md px-1 py-1.5 text-[11px] font-medium transition-colors whitespace-nowrap ${
                    active ? 'bg-[#26262b] text-white' : 'text-zinc-400 hover:text-zinc-200'
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
        </section>

        {/* 7. Colour Grade */}
        <section className="flex flex-col gap-2">
          <h2 className="font-pixel-display text-[10px] font-bold tracking-[0.04em] text-zinc-200">
            Colour Grade
          </h2>
          <div className="grid grid-cols-3 gap-1 rounded-lg bg-[#080808] p-1">
            {COLOR_OPTIONS.map((opt) => {
              const active = settings.colorMode === opt.value;
              return (
                <button
                  key={opt.value}
                  type="button"
                  aria-pressed={active}
                  onClick={() => onChange({ colorMode: opt.value })}
                  className={`rounded-md px-1 py-1.5 text-[11px] font-medium transition-colors whitespace-nowrap ${
                    active ? 'bg-[#26262b] text-white' : 'text-zinc-400 hover:text-zinc-200'
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>

          {settings.colorMode === 'custom' && (
            <div className="flex items-center justify-between gap-2 rounded-lg border border-white/[0.08] bg-[#121215] px-3 py-2">
              <div className="flex items-center gap-1.5">
                {CUSTOM_SWATCHES.map((hex) => {
                  const selected = settings.customColor.toLowerCase() === hex.toLowerCase();
                  return (
                    <button
                      key={hex}
                      type="button"
                      aria-label={`Select color ${hex}`}
                      onClick={() => onChange({ customColor: hex })}
                      className={`h-5 w-5 rounded-full transition-transform ${
                        selected
                          ? 'scale-105 ring-2 ring-white ring-offset-2 ring-offset-[#121215]'
                          : 'hover:scale-105'
                      }`}
                      style={{ backgroundColor: hex }}
                    />
                  );
                })}
              </div>
              <label className="flex items-center gap-1.5 font-mono text-[11px] text-zinc-400">
                <input
                  type="color"
                  aria-label="Pick custom single color"
                  value={settings.customColor}
                  onChange={(e) => onChange({ customColor: e.target.value })}
                  className="h-5 w-6 cursor-pointer rounded border-0 bg-transparent p-0"
                />
                <span className="uppercase">{settings.customColor}</span>
              </label>
            </div>
          )}
        </section>

        {/* 8. Collapsible Image Adjustments & Finishing FX */}
        <section className="border-t border-white/[0.06] pt-4">
          <button
            type="button"
            aria-expanded={fxOpen}
            onClick={() => setFxOpen((v) => !v)}
            className="flex w-full items-center justify-between text-left"
          >
            <span className="font-pixel-display text-[10px] font-bold tracking-[0.04em] text-zinc-200">
              Adjust & Effects
            </span>
            <div className="flex items-center gap-2">
              {hasCustomAdjustments && (
                <span
                  role="button"
                  tabIndex={0}
                  onClick={(e) => {
                    e.stopPropagation();
                    onAdjustmentsChange({ ...DEFAULT_ADJUSTMENTS });
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.stopPropagation();
                      e.preventDefault();
                      onAdjustmentsChange({ ...DEFAULT_ADJUSTMENTS });
                    }
                  }}
                  className="font-mono text-[10px] text-zinc-400 underline decoration-white/20 underline-offset-2 hover:text-white"
                >
                  Reset
                </span>
              )}
              <ChevronDown
                className={`h-3.5 w-3.5 text-zinc-400 transition-transform ${fxOpen ? 'rotate-180' : ''}`}
              />
            </div>
          </button>

          {fxOpen && (
            <div className="mt-3.5 flex flex-col gap-3">
              <label className="flex flex-col gap-1.5">
                <div className="flex justify-between text-[11px]">
                  <span className="text-zinc-400">Brightness</span>
                  <span className="font-mono tabular-nums text-zinc-300">
                    {adj.brightness > 0 ? `+${adj.brightness}` : adj.brightness}
                  </span>
                </div>
                <input
                  type="range"
                  min={-40}
                  max={40}
                  step={2}
                  value={adj.brightness}
                  onChange={(e) => onAdjustmentsChange({ brightness: Number(e.target.value) })}
                  className="studio-slider"
                />
              </label>

              <label className="flex flex-col gap-1.5">
                <div className="flex justify-between text-[11px]">
                  <span className="text-zinc-400">Contrast</span>
                  <span className="font-mono tabular-nums text-zinc-300">
                    {Math.round(adj.contrast * 100)}%
                  </span>
                </div>
                <input
                  type="range"
                  min={60}
                  max={180}
                  step={5}
                  value={Math.round(adj.contrast * 100)}
                  onChange={(e) => onAdjustmentsChange({ contrast: Number(e.target.value) / 100 })}
                  className="studio-slider"
                />
              </label>

              <label className="flex flex-col gap-1.5">
                <div className="flex justify-between text-[11px]">
                  <span className="text-zinc-400">Saturation</span>
                  <span className="font-mono tabular-nums text-zinc-300">
                    {Math.round(adj.saturation * 100)}%
                  </span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={200}
                  step={5}
                  value={Math.round(adj.saturation * 100)}
                  onChange={(e) =>
                    onAdjustmentsChange({ saturation: Number(e.target.value) / 100 })
                  }
                  className="studio-slider"
                />
              </label>

              <label className="flex flex-col gap-1.5">
                <div className="flex justify-between text-[11px]">
                  <span className="text-zinc-400">Phosphor Glow</span>
                  <span className="font-mono tabular-nums text-zinc-300">{adj.glow}%</span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={100}
                  step={5}
                  value={adj.glow}
                  onChange={(e) => onAdjustmentsChange({ glow: Number(e.target.value) })}
                  className="studio-slider"
                />
              </label>

              <div className="flex items-center justify-between pt-0.5">
                <span className="text-[11px] text-zinc-400">CRT Scanlines</span>
                <button
                  type="button"
                  role="switch"
                  aria-checked={adj.scanlines}
                  onClick={() => onAdjustmentsChange({ scanlines: !adj.scanlines })}
                  className={`relative h-5 w-9 rounded-full border transition-colors ${
                    adj.scanlines
                      ? 'border-white/40 bg-[#f4f4f5]'
                      : 'border-white/[0.14] bg-[#080808]'
                  }`}
                >
                  <span
                    className={`block h-3.5 w-3.5 rounded-full transition-transform ${
                      adj.scanlines
                        ? 'translate-x-4 bg-[#080808]'
                        : 'translate-x-0.5 bg-zinc-400'
                    }`}
                  />
                </button>
              </div>
            </div>
          )}
        </section>

        {/* 9. Polarity toggle */}
        {settings.charsetPreset !== 'custom' && (
          <section className="flex items-center justify-between gap-2 border-t border-white/[0.06] pt-4 pb-2">
            <span className="text-xs font-medium text-zinc-300">Luminance Polarity</span>
            <button
              type="button"
              onClick={() =>
                onChange({ preserveHighlightsOnDark: !settings.preserveHighlightsOnDark })
              }
              className="text-[11px] text-zinc-400 underline decoration-white/20 underline-offset-4 transition-colors hover:text-white"
            >
              {settings.preserveHighlightsOnDark ? 'Bright = Dense' : 'Dark = Dense'}
            </button>
          </section>
        )}
      </div>

      {/* Pinned bottom Export & Actions dock inside right sidebar (always reachable!) */}
      <div
        id="export-actions"
        className="shrink-0 border-t border-white/[0.08] bg-[#0b0b0d] p-4"
      >
        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            disabled={!grid || isExportingPng}
            onClick={onDownloadPng}
            className="col-span-2 inline-flex items-center justify-center gap-2 rounded-lg bg-[#f4f4f5] px-3 py-2.5 font-pixel-display text-[10px] font-bold tracking-[0.02em] text-[#080808] transition-colors hover:bg-white disabled:opacity-40 whitespace-nowrap"
          >
            <Download className="h-3.5 w-3.5" />
            <span>{isExportingPng ? 'Rendering PNG…' : 'Download Artwork (PNG)'}</span>
          </button>

          <button
            type="button"
            disabled={!grid || isExportingPoster}
            onClick={onDownloadSplitPoster}
            className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-white/[0.12] bg-[#161619] px-3 py-2 text-xs font-medium text-zinc-100 transition-colors hover:border-white/25 hover:bg-[#1e1e22] disabled:opacity-40 whitespace-nowrap"
          >
            <Columns2 className="h-3.5 w-3.5" />
            <span>{isExportingPoster ? 'Rendering…' : 'Split Poster'}</span>
          </button>

          <button
            type="button"
            disabled={!grid || isExportingVideo}
            onClick={onOpenVideoExport}
            className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-white/[0.12] bg-[#161619] px-3 py-2 text-xs font-medium text-zinc-100 transition-colors hover:border-white/25 hover:bg-[#1e1e22] disabled:opacity-40 whitespace-nowrap"
          >
            <Film className="h-3.5 w-3.5" />
            <span>Export Video</span>
          </button>
        </div>

        <div className="mt-2.5 flex items-center justify-between gap-2">
          <button
            type="button"
            disabled={!grid}
            onClick={onCopyAscii}
            className="inline-flex items-center gap-1.5 text-[11px] font-medium text-zinc-400 transition-colors hover:text-white disabled:opacity-40"
          >
            {copied ? (
              <>
                <Check className="h-3.5 w-3.5 text-emerald-400" />
                <span className="text-emerald-300">Copied ASCII</span>
              </>
            ) : (
              <>
                <Copy className="h-3.5 w-3.5" />
                <span>Copy Text</span>
              </>
            )}
          </button>

          <button
            type="button"
            onClick={onReset}
            className="inline-flex items-center gap-1.5 text-[11px] font-medium text-zinc-500 transition-colors hover:text-zinc-200"
          >
            <RotateCcw className="h-3 w-3" />
            <span>Reset Project</span>
          </button>
        </div>
      </div>
    </aside>
  );
}
