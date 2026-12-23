import { ArrayBufferTarget, Muxer } from 'mp4-muxer';
import type {
  AnimationSpeed,
  AsciiGridData,
  BackgroundMode,
  CharacterSize,
  ExportAspect,
  ExportFps,
  ExportLoopMode,
  VideoCapabilities,
} from '../types/ascii';
import {
  computeLoopProgress,
  getBackgroundFill,
  type AsciiParticleEngine,
} from './particleEngine';

const VIDEO_DURATION_SEC: Record<AnimationSpeed, number> = {
  slow: 7.2,
  normal: 4.8,
  fast: 3.0,
};

const HOLD_END_SEC = 1.4;

export function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}

export function sanitizeFilenameBase(name: string): string {
  const base = name.replace(/\.[^.]+$/, '').replace(/[^a-zA-Z0-9-_]+/g, '-').replace(/^-+|-+$/g, '');
  return base || 'ascii-artwork';
}

export async function exportHighResPng(
  engine: AsciiParticleEngine,
  sourceName: string
): Promise<void> {
  const canvas = engine.renderExportPng(2160);
  try {
    const blob = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob(
        (b) => (b ? resolve(b) : reject(new Error('Failed to encode PNG image.'))),
        'image/png',
        1.0
      );
    });
    downloadBlob(blob, `${sanitizeFilenameBase(sourceName)}-ascii.png`);
  } finally {
    canvas.width = 0;
    canvas.height = 0;
  }
}

export async function exportSplitPosterPng(
  engine: AsciiParticleEngine,
  sourceImage: HTMLImageElement,
  sourceName: string
): Promise<void> {
  const canvas = engine.renderSplitPosterPng(sourceImage, 2160);
  try {
    const blob = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob(
        (b) => (b ? resolve(b) : reject(new Error('Failed to encode Split Poster PNG.'))),
        'image/png',
        1.0
      );
    });
    downloadBlob(blob, `${sanitizeFilenameBase(sourceName)}-split-poster.png`);
  } finally {
    canvas.width = 0;
    canvas.height = 0;
  }
}

function getPreferredWebmMime(): string | null {
  if (typeof MediaRecorder === 'undefined') return null;
  const candidates = [
    'video/webm;codecs=vp9',
    'video/webm;codecs=vp8',
    'video/webm',
  ];
  for (const mime of candidates) {
    try {
      if (MediaRecorder.isTypeSupported(mime)) return mime;
    } catch {
      // continue checking
    }
  }
  return null;
}

const H264_CODEC_CANDIDATES = [
  'avc1.640034', // High Profile Level 5.2 (supports 1080x1920 @ 120 FPS)
  'avc1.640033', // High Profile Level 5.1
  'avc1.640032', // High Profile Level 5.0
  'avc1.640028', // High Profile Level 4.0
  'avc1.4d0032', // Main Profile Level 5.0
  'avc1.4d0028', // Main Profile Level 4.0
  'avc1.420032', // Baseline Level 5.0
  'avc1.420028', // Baseline Level 4.0
  'avc1.42002a', // Baseline Level 4.2
  'avc1.42001f', // Baseline Level 3.1
];

export async function checkVideoExportCapabilities(): Promise<VideoCapabilities> {
  const webmMimeType = getPreferredWebmMime();
  const webmSupported =
    typeof MediaRecorder !== 'undefined' &&
    typeof HTMLCanvasElement !== 'undefined' &&
    typeof HTMLCanvasElement.prototype.captureStream === 'function' &&
    webmMimeType !== null;

  let mp4Supported = false;
  let mp4Codec: string | null = null;
  let mp4Reason: string | undefined;

  if (typeof VideoEncoder === 'undefined' || typeof VideoFrame === 'undefined') {
    mp4Reason = 'This browser does not support WebCodecs H.264 encoding. Use WebM instead.';
  } else {
    for (const codec of H264_CODEC_CANDIDATES) {
      try {
        const res = await VideoEncoder.isConfigSupported({
          codec,
          width: 1080,
          height: 1920,
          bitrate: 8_000_000,
          framerate: 30,
        });
        if (res.supported) {
          mp4Supported = true;
          mp4Codec = codec;
          break;
        }
      } catch {
        // try next codec profile
      }
    }
    if (!mp4Supported) {
      mp4Reason = 'Hardware/software H.264 encoding is unavailable in this browser. Use WebM instead.';
    }
  }

  return { webmSupported, webmMimeType, mp4Supported, mp4Codec, mp4Reason };
}

export function getExportVideoDimensions(
  grid: AsciiGridData,
  aspect: ExportAspect
): { width: number; height: number; paddingFraction: number } {
  if (aspect === 'reels') {
    return { width: 1080, height: 1920, paddingFraction: 0.06 };
  }

  const maxLong = 1280;
  let w: number;
  let h: number;
  if (grid.aspectRatio >= 1) {
    w = maxLong;
    h = Math.round(maxLong / grid.aspectRatio);
  } else {
    h = maxLong;
    w = Math.round(maxLong * grid.aspectRatio);
  }
  w = Math.max(320, w % 2 === 0 ? w : w - 1);
  h = Math.max(320, h % 2 === 0 ? h : h - 1);
  return { width: w, height: h, paddingFraction: 0.04 };
}

export interface VideoExportOptions {
  engine: AsciiParticleEngine;
  grid: AsciiGridData;
  sourceName: string;
  aspect: ExportAspect;
  speed: AnimationSpeed;
  background: BackgroundMode;
  charSize: CharacterSize;
  loopMode: ExportLoopMode;
  fps: ExportFps;
  signal: AbortSignal;
  onProgress: (ratio: number, statusLabel: string) => void;
}

function getTotalVideoDuration(speed: AnimationSpeed, loopMode: ExportLoopMode): {
  animDuration: number;
  totalDuration: number;
} {
  const animDuration = VIDEO_DURATION_SEC[speed];
  const totalDuration =
    loopMode === 'boomerang'
      ? animDuration + HOLD_END_SEC + animDuration * 0.72
      : animDuration + HOLD_END_SEC;
  return { animDuration, totalDuration };
}

export async function exportAnimationWebM(opts: VideoExportOptions): Promise<void> {
  const mimeType = getPreferredWebmMime();
  if (!mimeType || typeof HTMLCanvasElement.prototype.captureStream !== 'function') {
    throw new Error('Video recording (WebM) is not supported in this browser.');
  }

  const { width, height, paddingFraction } = getExportVideoDimensions(opts.grid, opts.aspect);
  const opaqueBg = getBackgroundFill(opts.background) ?? '#000000';
  const { animDuration, totalDuration } = getTotalVideoDuration(opts.speed, opts.loopMode);
  const totalMs = totalDuration * 1000;

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d', { alpha: false });
  if (!ctx) throw new Error('Could not initialize recording canvas.');

  const stream = canvas.captureStream(opts.fps);
  const webmBitrate = opts.fps === 120 ? 14_000_000 : opts.fps === 60 ? 9_000_000 : 6_000_000;
  let recorder: MediaRecorder;
  try {
    recorder = new MediaRecorder(stream, {
      mimeType,
      videoBitsPerSecond: webmBitrate,
    });
  } catch {
    recorder = new MediaRecorder(stream, { mimeType });
  }

  const chunks: BlobPart[] = [];
  recorder.ondataavailable = (ev) => {
    if (ev.data && ev.data.size > 0) chunks.push(ev.data);
  };

  opts.engine.renderFrameToContext(ctx, width, height, 0, {
    forceOpaqueBackground: opaqueBg,
    charSize: opts.charSize,
    paddingFraction,
    ambientTime: 0,
  });

  const finished = new Promise<Blob>((resolve, reject) => {
    recorder.onstop = () => {
      stream.getTracks().forEach((track) => track.stop());
      if (opts.signal.aborted) {
        reject(new DOMException('Export cancelled', 'AbortError'));
        return;
      }
      const blob = new Blob(chunks, { type: mimeType.split(';')[0] });
      if (blob.size === 0) {
        reject(new Error('Recorded video was empty. Please try exporting again or switch codec.'));
        return;
      }
      resolve(blob);
    };
    recorder.onerror = () => {
      stream.getTracks().forEach((track) => track.stop());
      reject(new Error('MediaRecorder encountered an error while capturing the animation.'));
    };
  });

  recorder.start(250);
  const startTime = performance.now();
  let rafId = 0;

  try {
    await new Promise<void>((resolve, reject) => {
      const step = (now: number) => {
        if (opts.signal.aborted) {
          try {
            if (recorder.state !== 'inactive') recorder.stop();
          } catch {
            // ignore
          }
          reject(new DOMException('Export cancelled', 'AbortError'));
          return;
        }

        const elapsedMs = now - startTime;
        const elapsedSec = elapsedMs / 1000;
        const animProgress = computeLoopProgress(elapsedSec, animDuration, HOLD_END_SEC, opts.loopMode);

        opts.engine.renderFrameToContext(ctx, width, height, animProgress, {
          forceOpaqueBackground: opaqueBg,
          charSize: opts.charSize,
          paddingFraction,
          ambientTime: elapsedSec,
        });

        const overallRatio = Math.min(1, elapsedMs / totalMs);
        const label =
          elapsedSec <= animDuration
            ? `Recording assembly (${Math.round(overallRatio * 100)}%)`
            : elapsedSec <= animDuration + HOLD_END_SEC
              ? `Holding final frame (${Math.round(overallRatio * 100)}%)`
              : `Reversing loop (${Math.round(overallRatio * 100)}%)`;
        opts.onProgress(overallRatio, label);

        if (elapsedMs >= totalMs) {
          try {
            if (recorder.state !== 'inactive') recorder.stop();
          } catch {
            // ignore
          }
          resolve();
          return;
        }

        rafId = requestAnimationFrame(step);
      };
      rafId = requestAnimationFrame(step);
    });

    const blob = await finished;
    const aspectSuffix = opts.aspect === 'reels' ? 'reels-1080x1920' : 'animation';
    const loopSuffix = opts.loopMode === 'boomerang' ? '-loop' : '';
    downloadBlob(blob, `${sanitizeFilenameBase(opts.sourceName)}-${aspectSuffix}${loopSuffix}.webm`);
  } finally {
    if (rafId) cancelAnimationFrame(rafId);
    stream.getTracks().forEach((track) => track.stop());
    canvas.width = 0;
    canvas.height = 0;
  }
}

export async function exportAnimationMp4(
  opts: VideoExportOptions,
  codecHint: string | null
): Promise<void> {
  if (typeof VideoEncoder === 'undefined' || typeof VideoFrame === 'undefined') {
    throw new Error('MP4 export requires WebCodecs support in this browser. Please select WebM.');
  }

  const { width, height, paddingFraction } = getExportVideoDimensions(opts.grid, opts.aspect);
  const opaqueBg = getBackgroundFill(opts.background) ?? '#000000';
  const fps = opts.fps;
  const { animDuration, totalDuration } = getTotalVideoDuration(opts.speed, opts.loopMode);
  const totalFrames = Math.ceil(totalDuration * fps);

  const bitrate = fps === 120 ? 16_000_000 : fps === 60 ? 11_000_000 : 8_000_000;

  let selectedCodec = codecHint ?? H264_CODEC_CANDIDATES[0];
  let supported = false;
  for (const candidate of [selectedCodec, ...H264_CODEC_CANDIDATES]) {
    try {
      const check = await VideoEncoder.isConfigSupported({
        codec: candidate,
        width,
        height,
        bitrate,
        framerate: fps,
      });
      if (check.supported) {
        selectedCodec = candidate;
        supported = true;
        break;
      }
    } catch {
      // continue
    }
  }

  if (!supported) {
    throw new Error(`H.264 MP4 encoding is unavailable at ${width}×${height} ${fps} FPS in your browser. Try 60 FPS or WebM.`);
  }

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d', { alpha: false });
  if (!ctx) throw new Error('Could not initialize MP4 encoding canvas.');

  const target = new ArrayBufferTarget();
  const muxer = new Muxer({
    target,
    video: {
      codec: 'avc',
      width,
      height,
      frameRate: fps,
    },
    fastStart: 'in-memory',
  });

  let encodeError: Error | null = null;
  const encoder = new VideoEncoder({
    output: (chunk, meta) => muxer.addVideoChunk(chunk, meta),
    error: (err) => {
      encodeError = err instanceof Error ? err : new Error(String(err));
    },
  });

  encoder.configure({
    codec: selectedCodec,
    width,
    height,
    bitrate,
    framerate: fps,
  });

  try {
    for (let frameIdx = 0; frameIdx < totalFrames; frameIdx++) {
      if (opts.signal.aborted) {
        throw new DOMException('Export cancelled', 'AbortError');
      }
      if (encodeError) throw encodeError;

      const tSec = frameIdx / fps;
      const animProgress = computeLoopProgress(tSec, animDuration, HOLD_END_SEC, opts.loopMode);

      opts.engine.renderFrameToContext(ctx, width, height, animProgress, {
        forceOpaqueBackground: opaqueBg,
        charSize: opts.charSize,
        paddingFraction,
        ambientTime: tSec,
      });

      const timestampUs = Math.round((frameIdx / fps) * 1_000_000);
      const durationUs = Math.round((1 / fps) * 1_000_000);
      const frame = new VideoFrame(canvas, { timestamp: timestampUs, duration: durationUs });
      encoder.encode(frame, { keyFrame: frameIdx % (fps * 2) === 0 });
      frame.close();

      while (encoder.encodeQueueSize > 8) {
        await new Promise((r) => setTimeout(r, 8));
      }

      const ratio = (frameIdx + 1) / totalFrames;
      opts.onProgress(ratio, `Encoding frame ${frameIdx + 1} / ${totalFrames}`);

      if (frameIdx % 2 === 0) {
        await new Promise((r) => setTimeout(r, 0));
      }
    }

    await encoder.flush();
    muxer.finalize();
  } finally {
    try {
      encoder.close();
    } catch {
      // ignore
    }
    canvas.width = 0;
    canvas.height = 0;
  }

  const mp4Blob = new Blob([target.buffer], { type: 'video/mp4' });
  const aspectSuffix = opts.aspect === 'reels' ? 'reels-1080x1920' : 'animation';
  const loopSuffix = opts.loopMode === 'boomerang' ? '-loop' : '';
  downloadBlob(mp4Blob, `${sanitizeFilenameBase(opts.sourceName)}-${aspectSuffix}${loopSuffix}.mp4`);
}

export async function copyAsciiToClipboard(text: string): Promise<void> {
  if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
    try {
      await navigator.clipboard.writeText(text);
      return;
    } catch {
      // fall through
    }
  }

  const textarea = document.createElement('textarea');
  textarea.value = text;
  textarea.setAttribute('readonly', '');
  textarea.style.position = 'fixed';
  textarea.style.opacity = '0';
  document.body.appendChild(textarea);
  textarea.select();
  const ok = document.execCommand('copy');
  document.body.removeChild(textarea);
  if (!ok) {
    throw new Error('Could not copy ASCII text. Please allow clipboard access.');
  }
}
