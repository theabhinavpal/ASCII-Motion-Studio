import { useCallback, useEffect, useRef, useState, type ChangeEvent } from 'react';
import { AlertCircle } from 'lucide-react';
import { AsciiStage, getPhaseLabel } from './components/AsciiStage';
import { BrandMark } from './components/BrandMark';
import { ControlsPanel } from './components/ControlsPanel';
import { Header } from './components/Header';
import { HowItWorks } from './components/HowItWorks';
import { UploadHero } from './components/UploadHero';
import { VideoExportModal } from './components/VideoExportModal';
import {
  checkVideoExportCapabilities,
  copyAsciiToClipboard,
  exportAnimationMp4,
  exportAnimationWebM,
  exportHighResPng,
  exportSplitPosterPng,
} from './engine/exporter';
import {
  clearSampleCache,
  loadImageElement,
  processImageToAsciiGrid,
  validateImageFile,
} from './engine/imageProcessor';
import { AsciiParticleEngine } from './engine/particleEngine';
import {
  CHARSET_PRESETS,
  DEFAULT_SETTINGS,
  type AsciiGridData,
  type AsciiSettings,
  type ExportAspect,
  type ExportFps,
  type ExportLoopMode,
  type ExportVideoFormat,
  type ImageAdjustments,
  type SamplePhoto,
  type SourceImageMeta,
  type VideoCapabilities,
  type ViewMode,
} from './types/ascii';

function useIsMobileViewport() {
  const [isMobile, setIsMobile] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth < 768 : false
  );

  useEffect(() => {
    const mq = window.matchMedia('(max-width: 767px)');
    const onChange = (e: MediaQueryListEvent) => setIsMobile(e.matches);
    setIsMobile(mq.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  return isMobile;
}

function resolveRampConfig(settings: AsciiSettings): { ramp: string[]; isWordMode: boolean } {
  if (settings.charsetPreset === 'custom') {
    const cleaned = settings.customWord.trim().replace(/\s+/g, ' ');
    const chars = cleaned.length > 0 ? Array.from(cleaned) : ['A', 'S', 'C', 'I', 'I'];
    return { ramp: chars, isWordMode: true };
  }
  return {
    ramp: CHARSET_PRESETS[settings.charsetPreset].ramp,
    isWordMode: false,
  };
}

export default function App() {
  const isMobile = useIsMobileViewport();

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const scrubberRef = useRef<HTMLInputElement | null>(null);
  const percentRef = useRef<HTMLSpanElement | null>(null);
  const phaseRef = useRef<HTMLSpanElement | null>(null);
  const imageRef = useRef<HTMLImageElement | null>(null);
  const engineRef = useRef<AsciiParticleEngine | null>(null);
  const processingTokenRef = useRef(0);
  const objectUrlRef = useRef<string | null>(null);
  const exportAbortRef = useRef<AbortController | null>(null);
  const copyTimerRef = useRef<number | null>(null);
  const recomputeTimerRef = useRef<number | null>(null);
  const fontsRefreshedRef = useRef(false);
  const preMatrixRef = useRef<{
    colorMode: AsciiSettings['colorMode'] | null;
    background: AsciiSettings['background'] | null;
  } | null>(null);

  const [sourceMeta, setSourceMeta] = useState<SourceImageMeta | null>(null);
  const [grid, setGrid] = useState<AsciiGridData | null>(null);
  const [settings, setSettings] = useState<AsciiSettings>(DEFAULT_SETTINGS);
  const settingsRef = useRef<AsciiSettings>(DEFAULT_SETTINGS);
  const [viewMode, setViewMode] = useState<ViewMode>('ascii');
  const [isFullscreen, setIsFullscreen] = useState(false);

  useEffect(() => {
    settingsRef.current = settings;
  }, [settings]);

  const hasWorkspace = Boolean(sourceMeta);

  const [isLoadingImage, setIsLoadingImage] = useState(false);
  const [isProcessingGrid, setIsProcessingGrid] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const [progress, setProgress] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);

  const [copied, setCopied] = useState(false);
  const [isExportingPng, setIsExportingPng] = useState(false);
  const [isExportingPoster, setIsExportingPoster] = useState(false);

  const [videoModalOpen, setVideoModalOpen] = useState(false);
  const [videoCapabilities, setVideoCapabilities] = useState<VideoCapabilities | null>(null);
  const [isExportingVideo, setIsExportingVideo] = useState(false);
  const [exportProgress, setExportProgress] = useState(0);
  const [exportStatus, setExportStatus] = useState('');
  const [exportError, setExportError] = useState<string | null>(null);

  const revokeCurrentObjectUrl = useCallback(() => {
    if (objectUrlRef.current) {
      URL.revokeObjectURL(objectUrlRef.current);
      objectUrlRef.current = null;
    }
  }, []);

  // Initialize particle engine once
  useEffect(() => {
    let lastStep = -1;
    let lastPct = -1;
    let lastPhase = '';
    const applyTimelineDom = (p: number) => {
      const step = Math.round(p * 1000);
      if (step !== lastStep && scrubberRef.current) {
        scrubberRef.current.value = String(step);
        lastStep = step;
      }
      const pct = Math.round(p * 100);
      if (pct !== lastPct && percentRef.current) {
        percentRef.current.textContent = `${pct}%`;
        lastPct = pct;
      }
      const phase = getPhaseLabel(p);
      if (phase !== lastPhase && phaseRef.current) {
        phaseRef.current.textContent = phase;
        lastPhase = phase;
      }
    };

    const engine = new AsciiParticleEngine(
      {
        speed: DEFAULT_SETTINGS.speed,
        charSize: DEFAULT_SETTINGS.charSize,
        animationStyle: DEFAULT_SETTINGS.animationStyle,
        background: DEFAULT_SETTINGS.background,
        colorMode: DEFAULT_SETTINGS.colorMode,
        customColor: DEFAULT_SETTINGS.customColor,
        cursorMode: DEFAULT_SETTINGS.cursorMode,
        glow: DEFAULT_SETTINGS.adjustments.glow,
        scanlines: DEFAULT_SETTINGS.adjustments.scanlines,
        matrixMode: DEFAULT_SETTINGS.charsetPreset === 'katakana',
      },
      {
        onStateChange: (p, playing) => {
          setProgress(p);
          setIsPlaying(playing);
          applyTimelineDom(p);
        },
        onFrameProgress: applyTimelineDom,
        onComplete: () => {
          setProgress(1);
          setIsPlaying(false);
        },
      }
    );
    engineRef.current = engine;

    return () => {
      processingTokenRef.current++;
      exportAbortRef.current?.abort();
      if (copyTimerRef.current) window.clearTimeout(copyTimerRef.current);
      if (recomputeTimerRef.current) window.clearTimeout(recomputeTimerRef.current);
      engine.detachCanvas();
      engineRef.current = null;
      revokeCurrentObjectUrl();
    };
  }, [revokeCurrentObjectUrl]);

  // Attach/resize canvas whenever workspace mounts or container resizes
  useEffect(() => {
    if (!hasWorkspace) return;
    const canvas = canvasRef.current;
    const engine = engineRef.current;
    if (!canvas || !engine) return;

    engine.attachCanvas(canvas);

    const parent = canvas.parentElement;
    if (!parent) return;

    const ro = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (!entry) return;
      engine.resize(entry.contentRect.width, entry.contentRect.height);
    });
    ro.observe(parent);

    let active = true;
    if (!fontsRefreshedRef.current) {
      if (document.fonts?.status === 'loaded') {
        fontsRefreshedRef.current = true;
      } else {
        document.fonts?.ready?.then(() => {
          if (active && !fontsRefreshedRef.current) {
            fontsRefreshedRef.current = true;
            engine.refreshFonts();
          }
        });
      }
    }

    return () => {
      active = false;
      ro.disconnect();
    };
  }, [hasWorkspace]);

  useEffect(() => {
    if (!videoModalOpen || videoCapabilities) return;
    let active = true;
    checkVideoExportCapabilities().then((caps) => {
      if (active) setVideoCapabilities(caps);
    });
    return () => {
      active = false;
    };
  }, [videoModalOpen, videoCapabilities]);

  const syncEngineConfig = useCallback((next: AsciiSettings, replayIfStyleChanged = true) => {
    engineRef.current?.updateConfig(
      {
        speed: next.speed,
        charSize: next.charSize,
        animationStyle: next.animationStyle,
        background: next.background,
        colorMode: next.colorMode,
        customColor: next.customColor,
        cursorMode: next.cursorMode,
        glow: next.adjustments.glow,
        scanlines: next.adjustments.scanlines,
        matrixMode: next.charsetPreset === 'katakana',
      },
      { replayIfStyleChanged }
    );
  }, []);

  const buildAsciiFromCurrentImage = useCallback(
    async (
      img: HTMLImageElement,
      nextSettings: AsciiSettings,
      autoPlay: boolean,
      token: number
    ) => {
      setIsProcessingGrid(true);
      setErrorMessage(null);
      try {
        const { ramp, isWordMode } = resolveRampConfig(nextSettings);
        const computedGrid = await processImageToAsciiGrid({
          image: img,
          density: nextSettings.density,
          preserveHighlightsOnDark: nextSettings.preserveHighlightsOnDark,
          isMobile,
          skipPureDark: nextSettings.preserveHighlightsOnDark,
          ramp,
          isWordMode,
          brightness: nextSettings.adjustments.brightness,
          contrast: nextSettings.adjustments.contrast,
          saturation: nextSettings.adjustments.saturation,
        });

        if (token !== processingTokenRef.current) return;

        setGrid(computedGrid);
        const engine = engineRef.current;
        if (engine) {
          syncEngineConfig(nextSettings, false);
          const prefersReducedMotion =
            typeof window !== 'undefined' &&
            window.matchMedia('(prefers-reduced-motion: reduce)').matches;
          engine.setGrid(computedGrid, autoPlay && !prefersReducedMotion);
        }
      } catch (err) {
        if (token !== processingTokenRef.current) return;
        setErrorMessage(
          err instanceof Error
            ? err.message
            : 'Something went wrong while converting your image.'
        );
      } finally {
        if (token === processingTokenRef.current) {
          setIsProcessingGrid(false);
        }
      }
    },
    [isMobile, syncEngineConfig]
  );

  const scheduleRecompute = useCallback(
    (next: AsciiSettings, delayMs = 70) => {
      if (!imageRef.current) return;
      if (recomputeTimerRef.current) window.clearTimeout(recomputeTimerRef.current);
      recomputeTimerRef.current = window.setTimeout(() => {
        if (!imageRef.current) return;
        const token = ++processingTokenRef.current;
        void buildAsciiFromCurrentImage(imageRef.current, next, false, token);
      }, delayMs);
    },
    [buildAsciiFromCurrentImage]
  );

  const handleSettingsChange = useCallback(
    (patch: Partial<AsciiSettings>) => {
      const prev = settingsRef.current;
      const enteringMatrix =
        patch.charsetPreset === 'katakana' && prev.charsetPreset !== 'katakana';
      const leavingMatrix =
        prev.charsetPreset === 'katakana' &&
        patch.charsetPreset !== undefined &&
        patch.charsetPreset !== 'katakana';

      let matrixOverrides: Partial<AsciiSettings> = {};
      if (enteringMatrix) {
        preMatrixRef.current = {
          colorMode: patch.colorMode !== undefined ? null : prev.colorMode,
          background: patch.background !== undefined ? null : prev.background,
        };
        matrixOverrides = {
          colorMode: patch.colorMode ?? 'emerald',
          background:
            patch.background ??
            (prev.background === 'transparent' ? 'transparent' : 'black'),
        };
      } else if (leavingMatrix) {
        const saved = preMatrixRef.current;
        preMatrixRef.current = null;
        if (saved) {
          if (patch.colorMode === undefined && saved.colorMode !== null) {
            matrixOverrides.colorMode = saved.colorMode;
          }
          if (patch.background === undefined && saved.background !== null) {
            matrixOverrides.background = saved.background;
          }
        }
      } else if (prev.charsetPreset === 'katakana' && preMatrixRef.current) {
        // Respect explicit color/background choices made while inside Matrix
        if (patch.colorMode !== undefined) {
          preMatrixRef.current.colorMode = null;
        }
        if (patch.background !== undefined) {
          preMatrixRef.current.background = null;
        }
      }

      const next: AsciiSettings = {
        ...prev,
        ...patch,
        ...matrixOverrides,
      };
      settingsRef.current = next;
      setSettings(next);

      const needsInstantRecompute =
        patch.density !== undefined ||
        patch.preserveHighlightsOnDark !== undefined ||
        patch.charsetPreset !== undefined;

      if (needsInstantRecompute && imageRef.current) {
        if (recomputeTimerRef.current) window.clearTimeout(recomputeTimerRef.current);
        const token = ++processingTokenRef.current;
        void buildAsciiFromCurrentImage(imageRef.current, next, false, token);
      } else if (patch.customWord !== undefined && next.charsetPreset === 'custom') {
        scheduleRecompute(next, 140);
      } else {
        syncEngineConfig(next, true);
      }
    },
    [buildAsciiFromCurrentImage, scheduleRecompute, syncEngineConfig]
  );

  const handleAdjustmentsChange = useCallback(
    (patch: Partial<ImageAdjustments>) => {
      const nextAdjustments: ImageAdjustments = {
        ...settingsRef.current.adjustments,
        ...patch,
      };
      const next: AsciiSettings = {
        ...settingsRef.current,
        adjustments: nextAdjustments,
      };
      settingsRef.current = next;
      setSettings(next);

      const needsPixelRecompute =
        patch.brightness !== undefined ||
        patch.contrast !== undefined ||
        patch.saturation !== undefined;

      if (needsPixelRecompute) {
        scheduleRecompute(next, 60);
      } else {
        syncEngineConfig(next, false);
      }
    },
    [scheduleRecompute, syncEngineConfig]
  );

  const prevMobileRef = useRef(isMobile);
  useEffect(() => {
    if (prevMobileRef.current === isMobile) return;
    prevMobileRef.current = isMobile;
    if (imageRef.current) {
      const token = ++processingTokenRef.current;
      void buildAsciiFromCurrentImage(imageRef.current, settingsRef.current, false, token);
    }
  }, [isMobile, buildAsciiFromCurrentImage]);

  const handleFileSelected = useCallback(
    async (file: File) => {
      const validationError = validateImageFile(file);
      if (validationError) {
        setErrorMessage(validationError);
        return;
      }

      processingTokenRef.current++;
      const token = processingTokenRef.current;
      if (recomputeTimerRef.current) window.clearTimeout(recomputeTimerRef.current);
      exportAbortRef.current?.abort();
      setIsExportingVideo(false);
      setVideoModalOpen(false);
      setErrorMessage(null);
      setIsLoadingImage(true);

      const newUrl = URL.createObjectURL(file);
      try {
        const img = await loadImageElement(newUrl);
        if (token !== processingTokenRef.current) {
          URL.revokeObjectURL(newUrl);
          return;
        }

        revokeCurrentObjectUrl();
        clearSampleCache();
        objectUrlRef.current = newUrl;
        imageRef.current = img;
        engineRef.current?.clearGrid();

        setSourceMeta({
          name: file.name,
          width: img.naturalWidth,
          height: img.naturalHeight,
          sizeBytes: file.size,
          mimeType: file.type || 'image/*',
          objectUrl: newUrl,
        });
        setViewMode('ascii');
        setCopied(false);

        await buildAsciiFromCurrentImage(img, settingsRef.current, true, token);
      } catch (err) {
        URL.revokeObjectURL(newUrl);
        if (token !== processingTokenRef.current) return;
        setErrorMessage(
          err instanceof Error
            ? err.message
            : 'Unable to open this image file. Please try another photo.'
        );
      } finally {
        if (token === processingTokenRef.current) {
          setIsLoadingImage(false);
        }
      }
    },
    [buildAsciiFromCurrentImage, revokeCurrentObjectUrl]
  );

  const handleSampleSelected = useCallback(
    async (sample: SamplePhoto) => {
      processingTokenRef.current++;
      const token = processingTokenRef.current;
      if (recomputeTimerRef.current) window.clearTimeout(recomputeTimerRef.current);
      exportAbortRef.current?.abort();
      setIsExportingVideo(false);
      setVideoModalOpen(false);
      setErrorMessage(null);
      setIsLoadingImage(true);

      try {
        const img = await loadImageElement(sample.src);
        if (token !== processingTokenRef.current) return;

        revokeCurrentObjectUrl();
        clearSampleCache();
        imageRef.current = img;
        engineRef.current?.clearGrid();

        setSourceMeta({
          name: `${sample.title}.jpg`,
          width: img.naturalWidth,
          height: img.naturalHeight,
          sizeBytes: 0,
          mimeType: 'image/jpeg',
          objectUrl: sample.src,
          isSample: true,
        });
        setViewMode('ascii');
        setCopied(false);

        await buildAsciiFromCurrentImage(img, settingsRef.current, true, token);
      } catch (err) {
        if (token !== processingTokenRef.current) return;
        setErrorMessage(
          err instanceof Error ? err.message : 'Unable to load sample photograph.'
        );
      } finally {
        if (token === processingTokenRef.current) {
          setIsLoadingImage(false);
        }
      }
    },
    [buildAsciiFromCurrentImage, revokeCurrentObjectUrl]
  );

  const handleTriggerUpload = useCallback(() => {
    fileInputRef.current?.click();
  }, []);

  const handleFileInputChange = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (file) {
      void handleFileSelected(file);
    }
  };

  const handleReset = useCallback(() => {
    processingTokenRef.current++;
    preMatrixRef.current = null;
    if (recomputeTimerRef.current) window.clearTimeout(recomputeTimerRef.current);
    exportAbortRef.current?.abort();
    engineRef.current?.detachCanvas();
    revokeCurrentObjectUrl();
    clearSampleCache();
    imageRef.current = null;
    setSourceMeta(null);
    setGrid(null);
    setViewMode('ascii');
    if (typeof document !== 'undefined' && document.fullscreenElement && document.exitFullscreen) {
      document.exitFullscreen().catch(() => {});
    }
    setIsFullscreen(false);
    setProgress(0);
    setIsPlaying(false);
    setIsLoadingImage(false);
    setIsProcessingGrid(false);
    setErrorMessage(null);
    setCopied(false);
    setIsExportingVideo(false);
    setVideoModalOpen(false);
    setExportError(null);
  }, [revokeCurrentObjectUrl]);

  const handleReplay = useCallback(() => {
    engineRef.current?.replay();
  }, []);

  const handleTogglePlay = useCallback(() => {
    const engine = engineRef.current;
    if (!engine) return;
    if (engine.getIsPlaying()) {
      engine.pause();
    } else {
      engine.resume();
    }
  }, []);

  const handleScrub = useCallback((value: number) => {
    const engine = engineRef.current;
    if (!engine) return;
    engine.pause();
    engine.setProgress(value);
  }, []);

  const handlePointerUpdate = useCallback(
    (x: number, y: number, active: boolean, options?: { isDown?: boolean; isBurst?: boolean }) => {
      engineRef.current?.setPointer(x, y, active, options);
    },
    []
  );

  const handleToggleFullscreen = useCallback(() => {
    const next = !isFullscreen;
    setIsFullscreen(next);
    if (typeof document !== 'undefined') {
      if (next) {
        const el = document.documentElement;
        if (!document.fullscreenElement && el.requestFullscreen) {
          el.requestFullscreen().catch(() => {
            // CSS full-display overlay still covers the entire viewport if browser blocks Fullscreen API
          });
        }
      } else if (document.fullscreenElement && document.exitFullscreen) {
        document.exitFullscreen().catch(() => {});
      }
    }
  }, [isFullscreen]);

  // Keep React fullscreen state synced if the user exits native fullscreen via browser Escape/UI
  useEffect(() => {
    const onFsChange = () => {
      if (!document.fullscreenElement) {
        setIsFullscreen(false);
      }
    };
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  // Prevent background page scroll while in full-display movie canvas mode
  useEffect(() => {
    if (!isFullscreen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, [isFullscreen]);

  // Keyboard shortcuts: Space = Play/Pause/Replay, F = Fullscreen, Escape = Exit fullscreen
  useEffect(() => {
    if (!sourceMeta) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isFormControl =
        target?.tagName === 'INPUT' ||
        target?.tagName === 'TEXTAREA' ||
        target?.tagName === 'SELECT';
      if (isFormControl || videoModalOpen) return;

      if (e.code === 'Space' && target?.tagName !== 'BUTTON') {
        e.preventDefault();
        handleTogglePlay();
      } else if (e.key === 'f' || e.key === 'F') {
        e.preventDefault();
        handleToggleFullscreen();
      } else if (e.key === 'Escape' && isFullscreen) {
        if (document.fullscreenElement && document.exitFullscreen) {
          document.exitFullscreen().catch(() => {});
        }
        setIsFullscreen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [sourceMeta, videoModalOpen, isFullscreen, handleTogglePlay, handleToggleFullscreen]);

  const handleDownloadPng = async () => {
    const engine = engineRef.current;
    if (!engine || !sourceMeta || !grid) return;
    setIsExportingPng(true);
    setErrorMessage(null);
    try {
      await exportHighResPng(engine, sourceMeta.name);
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Failed to export PNG artwork.');
    } finally {
      setIsExportingPng(false);
    }
  };

  const handleDownloadSplitPoster = async () => {
    const engine = engineRef.current;
    const img = imageRef.current;
    if (!engine || !img || !sourceMeta || !grid) return;
    setIsExportingPoster(true);
    setErrorMessage(null);
    try {
      await exportSplitPosterPng(engine, img, sourceMeta.name);
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Failed to export Split Poster PNG.');
    } finally {
      setIsExportingPoster(false);
    }
  };

  const handleCopyAscii = async () => {
    if (!grid) return;
    try {
      await copyAsciiToClipboard(grid.asciiText);
      setCopied(true);
      if (copyTimerRef.current) window.clearTimeout(copyTimerRef.current);
      copyTimerRef.current = window.setTimeout(() => setCopied(false), 2200);
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Failed to copy ASCII text.');
    }
  };

  const handleStartVideoExport = async (
    aspect: ExportAspect,
    format: ExportVideoFormat,
    loopMode: ExportLoopMode,
    fps: ExportFps
  ) => {
    const engine = engineRef.current;
    if (!engine || !grid || !sourceMeta) return;

    const controller = new AbortController();
    exportAbortRef.current = controller;

    setIsExportingVideo(true);
    setExportProgress(0);
    setExportStatus('Preparing frames…');
    setExportError(null);

    try {
      const commonOpts = {
        engine,
        grid,
        sourceName: sourceMeta.name,
        aspect,
        speed: settings.speed,
        background: settings.background,
        charSize: settings.charSize,
        loopMode,
        fps,
        signal: controller.signal,
        onProgress: (ratio: number, statusLabel: string) => {
          setExportProgress(ratio);
          setExportStatus(statusLabel);
        },
      };

      if (format === 'mp4') {
        await exportAnimationMp4(commonOpts, videoCapabilities?.mp4Codec ?? null);
      } else {
        await exportAnimationWebM(commonOpts);
      }

      setVideoModalOpen(false);
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        // Silent cancel
      } else {
        setExportError(
          err instanceof Error ? err.message : 'Video export failed in this browser.'
        );
      }
    } finally {
      setIsExportingVideo(false);
      setExportStatus('');
      exportAbortRef.current = null;
    }
  };

  const handleCancelVideoExport = () => {
    exportAbortRef.current?.abort();
  };

  return (
    <div
      className={
        sourceMeta
          ? 'flex min-h-screen flex-col bg-[#080808] text-[#f4f4f5] lg:h-screen lg:overflow-hidden'
          : 'flex min-h-screen flex-col bg-[#080808] text-[#f4f4f5]'
      }
    >
      <input
        ref={fileInputRef}
        type="file"
        accept="image/jpeg,image/jpg,image/png,image/webp,.jpg,.jpeg,.png,.webp"
        onChange={handleFileInputChange}
        className="sr-only"
        tabIndex={-1}
        aria-hidden="true"
      />

      <div className="shrink-0">
        <Header
          hasImage={Boolean(sourceMeta)}
          onTriggerUpload={handleTriggerUpload}
          onGoHome={() => {
            if (sourceMeta) handleReset();
          }}
        />
      </div>

      {!sourceMeta ? (
        <>
          <main className="flex-1">
            <UploadHero
              error={errorMessage}
              isLoading={isLoadingImage}
              onFileSelected={(file) => void handleFileSelected(file)}
              onSampleSelected={(sample) => void handleSampleSelected(sample)}
              onTriggerUpload={handleTriggerUpload}
            />
            <HowItWorks />
          </main>

          <footer className="border-t border-white/[0.08] py-7">
            <div className="mx-auto flex max-w-[1440px] flex-col items-center justify-between gap-2.5 px-4 text-[12px] text-zinc-500 sm:flex-row sm:px-6 lg:px-8">
              <div className="group inline-flex items-center gap-2">
                <BrandMark className="h-5 w-5 rounded p-[3px]" />
                <p className="font-pixel-display text-[11px] font-bold tracking-[0.02em] text-[#f4f4f5]">
                  ASCII<span className="ml-1.5 font-normal text-zinc-500">Motion Studio</span>
                </p>
              </div>
              <p>Runs locally in your browser · Uploaded images never leave your device</p>
            </div>
          </footer>
        </>
      ) : (
        <main
          id="studio"
          className="flex flex-1 flex-col lg:min-h-0 lg:flex-row lg:overflow-hidden"
        >
          {/* FIXED LEFT SIDE: Massive, edge-to-edge premium canvas showcase */}
          <div className="flex min-w-0 flex-1 flex-col bg-[#080808] p-3.5 sm:p-4 lg:h-full lg:min-h-0 lg:overflow-hidden lg:p-5">
            {errorMessage && (
              <div
                role="alert"
                className="mb-3 flex shrink-0 items-start gap-2.5 rounded-xl border border-red-500/25 bg-red-500/[0.07] px-4 py-2.5 text-sm text-red-200"
              >
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-400" />
                <span>{errorMessage}</span>
              </div>
            )}

            <AsciiStage
              canvasRef={canvasRef}
              scrubberRef={scrubberRef}
              percentRef={percentRef}
              phaseRef={phaseRef}
              sourceMeta={sourceMeta}
              grid={grid}
              background={settings.background}
              charSize={settings.charSize}
              cursorMode={settings.cursorMode}
              viewMode={viewMode}
              isFullscreen={isFullscreen}
              progress={progress}
              isPlaying={isPlaying}
              isProcessing={isProcessingGrid || isLoadingImage}
              onViewModeChange={setViewMode}
              onToggleFullscreen={handleToggleFullscreen}
              onReplay={handleReplay}
              onTogglePlay={handleTogglePlay}
              onScrub={handleScrub}
              onPointerUpdate={handlePointerUpdate}
              onFileDropped={(file) => void handleFileSelected(file)}
            />
          </div>

          {/* RIGHT SIDE: Independently scrollable tools, physics, effects & pinned export dock */}
          <ControlsPanel
            sourceMeta={sourceMeta}
            grid={grid}
            settings={settings}
            isProcessing={isProcessingGrid}
            isExportingPng={isExportingPng}
            isExportingPoster={isExportingPoster}
            isExportingVideo={isExportingVideo}
            copied={copied}
            onChange={handleSettingsChange}
            onAdjustmentsChange={handleAdjustmentsChange}
            onReplace={handleTriggerUpload}
            onReset={handleReset}
            onDownloadPng={() => void handleDownloadPng()}
            onDownloadSplitPoster={() => void handleDownloadSplitPoster()}
            onOpenVideoExport={() => {
              setExportError(null);
              setVideoModalOpen(true);
            }}
            onCopyAscii={() => void handleCopyAscii()}
          />
        </main>
      )}

      <VideoExportModal
        open={videoModalOpen}
        capabilities={videoCapabilities}
        isExporting={isExportingVideo}
        exportProgress={exportProgress}
        exportStatus={exportStatus}
        exportError={exportError}
        onClose={() => setVideoModalOpen(false)}
        onStartExport={(aspect, format, loopMode, fps) =>
          void handleStartVideoExport(aspect, format, loopMode, fps)
        }
        onCancelExport={handleCancelVideoExport}
      />
    </div>
  );
}
