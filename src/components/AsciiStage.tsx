import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type DragEvent,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import {
  ImagePlus,
  Maximize2,
  Minimize2,
  MoveHorizontal,
  Pause,
  Play,
  RotateCcw,
} from 'lucide-react';
import { STAGE_PADDING, computeAsciiLayout } from '../engine/particleEngine';
import type {
  AsciiGridData,
  BackgroundMode,
  CharacterSize,
  CursorMode,
  SourceImageMeta,
  ViewMode,
} from '../types/ascii';

interface AsciiStageProps {
  canvasRef: React.RefObject<HTMLCanvasElement | null>;
  scrubberRef: React.RefObject<HTMLInputElement | null>;
  percentRef: React.RefObject<HTMLSpanElement | null>;
  phaseRef: React.RefObject<HTMLSpanElement | null>;
  sourceMeta: SourceImageMeta;
  grid: AsciiGridData | null;
  background: BackgroundMode;
  charSize: CharacterSize;
  cursorMode: CursorMode;
  viewMode: ViewMode;
  isFullscreen: boolean;
  progress: number;
  isPlaying: boolean;
  isProcessing: boolean;
  onViewModeChange: (mode: ViewMode) => void;
  onToggleFullscreen: () => void;
  onReplay: () => void;
  onTogglePlay: () => void;
  onScrub: (value: number) => void;
  onPointerUpdate: (
    x: number,
    y: number,
    active: boolean,
    options?: { isDown?: boolean; isBurst?: boolean }
  ) => void;
  onFileDropped: (file: File) => void;
}

const CURSOR_HINTS: Record<CursorMode, string> = {
  off: '',
  repel: 'Move across canvas to repel characters',
  swirl: 'Move across canvas to swirl characters',
  attract: 'Hover to pull characters · hold click for stronger well',
  ripple: 'Move for gentle wakes · click to send a shockwave',
  magnetic: 'Swipe across canvas to drag glyphs with momentum',
  scatter: 'Click or tap anywhere to burst characters outward',
  drag: 'Hold & drag to scoop and plow pouring sand · release to settle',
  spotlight: 'Move or drag to reveal original photo',
};

export function getPhaseLabel(progress: number): string {
  if (progress < 0.08) return 'Scattered';
  if (progress < 0.55) return 'Assembling';
  if (progress < 0.99) return 'Reconstructing';
  return 'Complete';
}

export function AsciiStage({
  canvasRef,
  scrubberRef,
  percentRef,
  phaseRef,
  sourceMeta,
  grid,
  background,
  charSize,
  cursorMode,
  viewMode,
  isFullscreen,
  progress,
  isPlaying,
  isProcessing,
  onViewModeChange,
  onToggleFullscreen,
  onReplay,
  onTogglePlay,
  onScrub,
  onPointerUpdate,
  onFileDropped,
}: AsciiStageProps) {
  const stageRef = useRef<HTMLDivElement | null>(null);
  const spotlightLayerRef = useRef<HTMLDivElement | null>(null);
  const spotlightRingRef = useRef<HTMLDivElement | null>(null);
  const [stageSize, setStageSize] = useState({ width: 0, height: 0 });
  const [splitPercent, setSplitPercent] = useState(50);
  const [isDraggingSplit, setIsDraggingSplit] = useState(false);
  const [isDraggingFile, setIsDraggingFile] = useState(false);
  const [hudVisible, setHudVisible] = useState(true);
  const [hudHovered, setHudHovered] = useState(false);
  const hudTimerRef = useRef<number | null>(null);

  // Auto-hide floating cinema controls after 2.2s of idle time in fullscreen
  useEffect(() => {
    if (!isFullscreen) {
      if (hudTimerRef.current !== null) {
        window.clearTimeout(hudTimerRef.current);
        hudTimerRef.current = null;
      }
      setHudVisible(true);
      setHudHovered(false);
      return;
    }

    const scheduleHide = () => {
      if (hudTimerRef.current !== null) {
        window.clearTimeout(hudTimerRef.current);
      }
      hudTimerRef.current = window.setTimeout(() => {
        setHudVisible(false);
      }, 2200);
    };

    const wakeHud = () => {
      setHudVisible(true);
      scheduleHide();
    };

    setHudVisible(true);
    scheduleHide();

    window.addEventListener('pointermove', wakeHud, { passive: true });
    window.addEventListener('pointerdown', wakeHud, { passive: true });
    window.addEventListener('keydown', wakeHud);

    return () => {
      if (hudTimerRef.current !== null) {
        window.clearTimeout(hudTimerRef.current);
        hudTimerRef.current = null;
      }
      window.removeEventListener('pointermove', wakeHud);
      window.removeEventListener('pointerdown', wakeHud);
      window.removeEventListener('keydown', wakeHud);
    };
  }, [isFullscreen]);

  const showCinemaHud = !isFullscreen || hudVisible || hudHovered || isDraggingSplit;

  useEffect(() => {
    const el = stageRef.current;
    if (!el) return;
    const update = () => {
      const rect = el.getBoundingClientRect();
      const nextW = rect.width;
      const nextH = rect.height;
      setStageSize((prev) =>
        Math.abs(prev.width - nextW) < 0.5 && Math.abs(prev.height - nextH) < 0.5
          ? prev
          : { width: nextW, height: nextH }
      );
    };
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, [isFullscreen]);

  const alignedImageBox = useMemo(() => {
    if (!stageSize.width || !stageSize.height) return null;
    if (grid) {
      const layout = computeAsciiLayout(
        grid,
        stageSize.width,
        stageSize.height,
        charSize,
        STAGE_PADDING
      );
      return {
        left: layout.drawX,
        top: layout.drawY,
        width: layout.drawW,
        height: layout.drawH,
      };
    }
    const aspect = sourceMeta.width / Math.max(1, sourceMeta.height);
    const padX = stageSize.width * STAGE_PADDING;
    const padY = stageSize.height * STAGE_PADDING;
    const availW = Math.max(10, stageSize.width - padX * 2);
    const availH = Math.max(10, stageSize.height - padY * 2);
    let drawW = availW;
    let drawH = drawW / aspect;
    if (drawH > availH) {
      drawH = availH;
      drawW = drawH * aspect;
    }
    return {
      left: (stageSize.width - drawW) * 0.5,
      top: (stageSize.height - drawH) * 0.5,
      width: drawW,
      height: drawH,
    };
  }, [grid, sourceMeta.width, sourceMeta.height, stageSize.width, stageSize.height, charSize]);

  const updateSplitFromClientX = (clientX: number) => {
    const el = stageRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const ratio = (clientX - rect.left) / Math.max(1, rect.width);
    setSplitPercent(Math.max(4, Math.min(96, ratio * 100)));
  };

  useEffect(() => {
    if (!isDraggingSplit) return;
    const handleMove = (e: PointerEvent) => updateSplitFromClientX(e.clientX);
    const handleUp = () => setIsDraggingSplit(false);
    window.addEventListener('pointermove', handleMove);
    window.addEventListener('pointerup', handleUp);
    return () => {
      window.removeEventListener('pointermove', handleMove);
      window.removeEventListener('pointerup', handleUp);
    };
  }, [isDraggingSplit]);

  const hideSpotlight = () => {
    if (spotlightLayerRef.current) {
      spotlightLayerRef.current.style.opacity = '0';
    }
    if (spotlightRingRef.current) {
      spotlightRingRef.current.style.opacity = '0';
    }
  };

  useEffect(() => {
    if (cursorMode !== 'spotlight' || viewMode !== 'ascii') {
      hideSpotlight();
    }
  }, [cursorMode, viewMode]);

  const handleSplitPointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDraggingSplit(true);
    updateSplitFromClientX(e.clientX);
  };

  const handleCanvasPointer = (
    e: ReactPointerEvent<HTMLDivElement>,
    kind: 'move' | 'down' | 'up'
  ) => {
    if (viewMode !== 'ascii' || cursorMode === 'off' || isDraggingFile) return;
    const el = stageRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;

    if (cursorMode === 'spotlight') {
      if (kind === 'up' && e.pointerType !== 'mouse') {
        hideSpotlight();
        return;
      }
      const r = Math.min(rect.width, rect.height) * 0.16;
      if (spotlightLayerRef.current) {
        spotlightLayerRef.current.style.clipPath = `circle(${r}px at ${x}px ${y}px)`;
        spotlightLayerRef.current.style.opacity = '1';
      }
      if (spotlightRingRef.current) {
        spotlightRingRef.current.style.width = `${r * 2}px`;
        spotlightRingRef.current.style.height = `${r * 2}px`;
        spotlightRingRef.current.style.transform = `translate3d(${x - r}px, ${y - r}px, 0)`;
        spotlightRingRef.current.style.opacity = '1';
      }
      return;
    }

    if (kind === 'down') {
      if (cursorMode === 'drag') {
        try {
          e.currentTarget.setPointerCapture(e.pointerId);
        } catch {
          // ignore if capture unsupported
        }
      }
      onPointerUpdate(x, y, true, { isDown: true, isBurst: true });
    } else if (kind === 'up') {
      if (cursorMode === 'drag' && e.currentTarget.hasPointerCapture?.(e.pointerId)) {
        try {
          e.currentTarget.releasePointerCapture(e.pointerId);
        } catch {
          // ignore
        }
      }
      onPointerUpdate(x, y, e.pointerType === 'mouse', { isDown: false });
    } else {
      onPointerUpdate(x, y, true, { isDown: e.buttons > 0 });
    }
  };

  const handleCanvasPointerLeave = () => {
    hideSpotlight();
    onPointerUpdate(0, 0, false, { isDown: false });
  };

  const handleStageDragOver = (e: DragEvent<HTMLDivElement>) => {
    if (!e.dataTransfer.types.includes('Files')) return;
    e.preventDefault();
    if (!isDraggingFile) setIsDraggingFile(true);
  };

  const handleStageDragLeave = (e: DragEvent<HTMLDivElement>) => {
    if (e.currentTarget.contains(e.relatedTarget as Node)) return;
    setIsDraggingFile(false);
  };

  const handleStageDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDraggingFile(false);
    const file = e.dataTransfer.files?.[0];
    if (file) onFileDropped(file);
  };

  const bgClass =
    background === 'transparent'
      ? 'transparency-grid'
      : background === 'dark-grey'
        ? 'bg-[#161618]'
        : 'bg-black';

  const cursorClass =
    isFullscreen && !showCinemaHud && cursorMode === 'off'
      ? 'cursor-none'
      : viewMode === 'ascii' && cursorMode !== 'off'
        ? cursorMode === 'spotlight'
          ? 'cursor-crosshair'
          : cursorMode === 'drag'
            ? 'cursor-grab active:cursor-grabbing touch-none'
            : 'cursor-pointer'
        : '';

  return (
    <div
      className={
        isFullscreen
          ? 'fixed inset-0 z-50 h-dvh w-screen overflow-hidden bg-black p-0 m-0 select-none'
          : 'flex min-h-0 min-w-0 flex-1 flex-col gap-3 lg:h-full'
      }
    >
      {/* Top stage controls (floats over soft cinema scrim & auto-hides in fullscreen) */}
      <div
        onPointerEnter={() => isFullscreen && setHudHovered(true)}
        onPointerLeave={() => isFullscreen && setHudHovered(false)}
        className={
          isFullscreen
            ? `absolute inset-x-0 top-0 z-30 flex items-center justify-between gap-2.5 bg-gradient-to-b from-black/80 via-black/40 to-transparent px-5 pt-4 pb-10 transition-opacity duration-300 ${
                showCinemaHud ? 'opacity-100' : 'opacity-0 pointer-events-none'
              }`
            : 'flex shrink-0 items-center justify-between gap-2.5'
        }
      >
        <div
          role="tablist"
          aria-label="Preview mode"
          className={`inline-flex items-center gap-0.5 rounded-lg border p-0.5 ${
            isFullscreen
              ? 'border-white/[0.14] bg-black/55 backdrop-blur-md'
              : 'border-white/[0.08] bg-[#111112]'
          }`}
        >
          {(
            [
              { id: 'ascii', label: 'ASCII' },
              { id: 'split', label: 'Split Compare' },
              { id: 'original', label: 'Original' },
            ] as const
          ).map((tab) => {
            const active = viewMode === tab.id;
            return (
              <button
                key={tab.id}
                role="tab"
                type="button"
                aria-selected={active}
                onClick={() => onViewModeChange(tab.id)}
                className={`rounded-md px-3 py-1.5 text-[13px] font-medium transition-colors whitespace-nowrap ${
                  active ? 'bg-[#26262a] text-white' : 'text-zinc-400 hover:text-zinc-200'
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-2">
          {grid && (
            <span
              className={`hidden text-[12px] tabular-nums sm:inline ${
                isFullscreen ? 'text-zinc-300/80' : 'text-zinc-500'
              }`}
            >
              {grid.cols} × {grid.rows} · {grid.activeCount.toLocaleString()} glyphs
            </span>
          )}

          <button
            type="button"
            onClick={() => {
              if (viewMode === 'original') onViewModeChange('ascii');
              onReplay();
            }}
            className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-[13px] font-medium text-zinc-100 transition-colors whitespace-nowrap ${
              isFullscreen
                ? 'border-white/[0.18] bg-black/55 backdrop-blur-md hover:border-white/35 hover:bg-black/75'
                : 'border-white/[0.12] bg-[#111112] hover:border-white/25 hover:bg-[#19191c]'
            }`}
          >
            <RotateCcw className="h-3.5 w-3.5" />
            <span>Replay</span>
          </button>

          <button
            type="button"
            onClick={onToggleFullscreen}
            aria-label={isFullscreen ? 'Exit fullscreen' : 'Enter fullscreen'}
            title={isFullscreen ? 'Exit fullscreen (Esc / F)' : 'Fullscreen preview (F)'}
            className={`inline-flex items-center justify-center gap-1.5 rounded-lg border text-zinc-100 transition-colors ${
              isFullscreen
                ? 'h-[32px] border-white/[0.2] bg-black/55 px-3 text-[12px] font-medium backdrop-blur-md hover:border-white/40 hover:bg-black/80'
                : 'h-[30px] w-[30px] border-white/[0.12] bg-[#111112] text-zinc-300 hover:border-white/25 hover:text-white'
            }`}
          >
            {isFullscreen ? (
              <>
                <Minimize2 className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">Exit</span>
              </>
            ) : (
              <Maximize2 className="h-3.5 w-3.5" />
            )}
          </button>
        </div>
      </div>

      {/* Main full-bleed rendering canvas (100% edge-to-edge movie canvas in fullscreen) */}
      <div
        ref={stageRef}
        onPointerMove={(e) => handleCanvasPointer(e, 'move')}
        onPointerDown={(e) => handleCanvasPointer(e, 'down')}
        onPointerUp={(e) => handleCanvasPointer(e, 'up')}
        onPointerCancel={(e) => handleCanvasPointer(e, 'up')}
        onPointerLeave={handleCanvasPointerLeave}
        onDragOver={handleStageDragOver}
        onDragLeave={handleStageDragLeave}
        onDrop={handleStageDrop}
        className={`relative w-full overflow-hidden transition-colors ${
          isFullscreen
            ? 'h-full rounded-none border-0'
            : `h-[440px] rounded-2xl border sm:h-[540px] lg:h-auto lg:min-h-0 lg:flex-1 ${
                isDraggingFile ? 'border-white/60' : 'border-white/[0.1]'
              }`
        } ${bgClass} ${cursorClass}`}
      >
        <canvas
          ref={canvasRef}
          className={`absolute inset-0 block h-full w-full transform-gpu will-change-[opacity,transform] transition-opacity duration-200 ${
            viewMode === 'original' ? 'opacity-0 pointer-events-none' : 'opacity-100'
          }`}
        />

        {/* Subtle inner studio edge framing on dark backgrounds (off in movie fullscreen) */}
        {background !== 'transparent' && !isFullscreen && (
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 rounded-2xl ring-1 ring-inset ring-white/[0.04]"
          />
        )}

        {/* Zero-latency GPU compositor Spotlight lens revealing original crisp photo */}
        {alignedImageBox && viewMode === 'ascii' && cursorMode === 'spotlight' && (
          <>
            <div
              ref={spotlightLayerRef}
              className="pointer-events-none absolute inset-0 opacity-0 transition-opacity duration-150 will-change-[clip-path,opacity]"
            >
              <img
                src={sourceMeta.objectUrl}
                alt=""
                aria-hidden="true"
                referrerPolicy="no-referrer"
                className="absolute object-fill select-none"
                style={{
                  left: `${alignedImageBox.left}px`,
                  top: `${alignedImageBox.top}px`,
                  width: `${alignedImageBox.width}px`,
                  height: `${alignedImageBox.height}px`,
                }}
              />
            </div>
            <div
              ref={spotlightRingRef}
              className="pointer-events-none absolute top-0 left-0 rounded-full border border-white/35 opacity-0 transition-opacity duration-150 will-change-transform"
            />
          </>
        )}

        {(viewMode === 'original' || viewMode === 'split') && alignedImageBox && (
          <div
            className="pointer-events-none absolute inset-0 overflow-hidden"
            style={
              viewMode === 'split'
                ? { clipPath: `inset(0 ${100 - splitPercent}% 0 0)` }
                : undefined
            }
          >
            <img
              src={sourceMeta.objectUrl}
              alt={`Original ${sourceMeta.name}`}
              referrerPolicy="no-referrer"
              className="absolute object-fill select-none"
              style={{
                left: `${alignedImageBox.left}px`,
                top: `${alignedImageBox.top}px`,
                width: `${alignedImageBox.width}px`,
                height: `${alignedImageBox.height}px`,
              }}
            />
          </div>
        )}

        {viewMode === 'split' && (
          <div
            onPointerDown={handleSplitPointerDown}
            role="slider"
            aria-label="Compare original and ASCII artwork"
            aria-valuemin={4}
            aria-valuemax={96}
            aria-valuenow={Math.round(splitPercent)}
            tabIndex={0}
            onKeyDown={(e) => {
              if (e.key === 'ArrowLeft') setSplitPercent((p) => Math.max(4, p - 4));
              if (e.key === 'ArrowRight') setSplitPercent((p) => Math.min(96, p + 4));
            }}
            className="group absolute inset-y-0 z-10 flex w-8 -translate-x-1/2 cursor-ew-resize items-center justify-center touch-none focus-visible:outline-none"
            style={{ left: `${splitPercent}%` }}
          >
            <div className="h-full w-px bg-white/75 shadow-[0_0_12px_rgba(0,0,0,0.85)]" />
            <div className="absolute flex h-9 w-9 items-center justify-center rounded-full border border-white/40 bg-[#080808]/90 text-white shadow-lg transition-transform group-hover:scale-105">
              <MoveHorizontal className="h-4 w-4" />
            </div>
          </div>
        )}

        {isDraggingFile && (
          <div className="pointer-events-none absolute inset-0 z-30 flex flex-col items-center justify-center gap-2 bg-[#080808]/88">
            <ImagePlus className="h-7 w-7 text-white" strokeWidth={1.6} />
            <span className="text-sm font-medium text-white">Drop to replace image</span>
          </div>
        )}

        {isProcessing && (
          <div className="absolute inset-0 z-20 flex flex-col items-center justify-center gap-3 bg-[#080808]/82">
            <div className="h-5 w-5 animate-spin rounded-full border-2 border-white/20 border-t-white" />
            <span className="font-mono text-xs text-zinc-300">Recomputing character grid…</span>
          </div>
        )}

        {viewMode === 'split' && (
          <>
            <span
              className={`pointer-events-none absolute top-3 left-3 rounded bg-black/75 px-2 py-0.5 font-pixel-display text-[10px] text-zinc-200 transition-transform duration-300 ${
                isFullscreen && showCinemaHud ? 'translate-y-12' : 'translate-y-0'
              }`}
            >
              Original
            </span>
            <span
              className={`pointer-events-none absolute top-3 right-3 rounded bg-black/75 px-2 py-0.5 font-pixel-display text-[10px] text-zinc-200 transition-transform duration-300 ${
                isFullscreen && showCinemaHud ? 'translate-y-12' : 'translate-y-0'
              }`}
            >
              ASCII
            </span>
          </>
        )}

        {viewMode === 'ascii' && cursorMode !== 'off' && progress >= 0.99 && !isPlaying && (
          <span
            className={`pointer-events-none absolute left-1/2 -translate-x-1/2 rounded bg-black/75 px-3 py-1 text-[12px] text-zinc-300 whitespace-nowrap transition-opacity duration-300 ${
              isFullscreen
                ? showCinemaHud
                  ? 'bottom-16 opacity-100'
                  : 'bottom-6 opacity-0'
                : 'bottom-3 opacity-100'
            }`}
          >
            {CURSOR_HINTS[cursorMode]}
          </span>
        )}
      </div>

      {/* Slim full-width timeline playback bar (floating auto-hide scrim in fullscreen) */}
      <div
        onPointerEnter={() => isFullscreen && setHudHovered(true)}
        onPointerLeave={() => isFullscreen && setHudHovered(false)}
        className={
          isFullscreen
            ? `absolute inset-x-0 bottom-0 z-30 flex items-center gap-3 bg-gradient-to-t from-black/85 via-black/45 to-transparent px-5 pt-10 pb-4 transition-opacity duration-300 ${
                showCinemaHud ? 'opacity-100' : 'opacity-0 pointer-events-none'
              }`
            : 'flex shrink-0 items-center gap-3 rounded-xl border border-white/[0.08] bg-[#111112] px-3.5 py-2.5'
        }
      >
        <button
          type="button"
          onClick={onTogglePlay}
          disabled={!grid}
          aria-label={isPlaying ? 'Pause animation' : 'Play animation'}
          className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-white/[0.08] text-zinc-100 transition-colors hover:bg-white/[0.16] disabled:opacity-40"
        >
          {isPlaying ? <Pause className="h-3.5 w-3.5" /> : <Play className="ml-0.5 h-3.5 w-3.5" />}
        </button>

        <input
          ref={scrubberRef}
          type="range"
          min={0}
          max={1000}
          defaultValue={Math.round(progress * 1000)}
          disabled={!grid}
          aria-label="Scrub particle assembly timeline"
          onChange={(e) => onScrub(Number(e.target.value) / 1000)}
          className="studio-slider flex-1"
        />

        <div className="flex shrink-0 items-center gap-2 text-[12px] tabular-nums text-zinc-400">
          <span ref={phaseRef} className="hidden text-zinc-500 sm:inline">
            {getPhaseLabel(progress)}
          </span>
          <span className="hidden text-zinc-700 sm:inline" aria-hidden="true">
            ·
          </span>
          <span ref={percentRef} className="w-10 text-right text-zinc-200">
            {Math.round(progress * 100)}%
          </span>
        </div>
      </div>
    </div>
  );
}
