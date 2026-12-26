import type { AsciiGridData, DensityLevel } from '../types/ascii';
import {
  convertPixelsToAsciiGrid,
  type WorkerErrorResponse,
  type WorkerRequest,
  type WorkerSuccessResponse,
} from './asciiWorker';

const SUPPORTED_MIME_TYPES = new Set([
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
]);

const SUPPORTED_EXTENSIONS = /\.(jpe?g|png|webp)$/i;
const MAX_FILE_SIZE_BYTES = 25 * 1024 * 1024; // 25 MB safety limit
const MAX_SAMPLE_DIMENSION = 1024; // >5x oversampling for max 200-col grid while halving RAM & decode cost

/**
 * Character cell aspect factor for JetBrains Mono glyphs.
 * Advance width / font height is ~0.60, keeping portraits true-to-scale.
 */
export const CHAR_CELL_ASPECT = 0.60;

const DESKTOP_TARGET_CELLS: Record<DensityLevel, number> = {
  low: 2800,
  medium: 6400,
  high: 12000,
  ultra: 18500,
};

const MOBILE_TARGET_CELLS: Record<DensityLevel, number> = {
  low: 1400,
  medium: 3000,
  high: 5400,
  ultra: 8500,
};

export function validateImageFile(file: File): string | null {
  const typeOk = file.type ? SUPPORTED_MIME_TYPES.has(file.type.toLowerCase()) : false;
  const extOk = SUPPORTED_EXTENSIONS.test(file.name);

  if (!typeOk && !extOk) {
    return `"${file.name}" isn't a supported format. Please upload a JPG, JPEG, PNG, or WebP image.`;
  }

  if (file.size === 0) {
    return `"${file.name}" appears to be empty. Please choose another image.`;
  }

  if (file.size > MAX_FILE_SIZE_BYTES) {
    const mb = (file.size / (1024 * 1024)).toFixed(1);
    return `This image is ${mb} MB, which exceeds the 25 MB browser processing limit. Please resize or compress it first.`;
  }

  return null;
}

export function loadImageElement(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.decoding = 'async';
    img.onload = () => {
      if (img.naturalWidth === 0 || img.naturalHeight === 0) {
        reject(new Error('Image has invalid dimensions.'));
        return;
      }
      resolve(img);
    };
    img.onerror = () => {
      reject(new Error('Could not decode this image file. It may be corrupted or unsupported.'));
    };
    img.src = src;
  });
}

export function computeGridDimensions(
  imageWidth: number,
  imageHeight: number,
  density: DensityLevel,
  isMobile: boolean
): { cols: number; rows: number } {
  const safeW = Math.max(1, imageWidth);
  const safeH = Math.max(1, imageHeight);
  const aspectRatio = safeW / safeH;

  // Compute grid from target total glyph count so portraits, squares, and landscapes
  // all maintain crisp readable characters and fluid GPU-accelerated animation.
  const targetCells = (isMobile ? MOBILE_TARGET_CELLS : DESKTOP_TARGET_CELLS)[density];
  let cols = Math.round(Math.sqrt((targetCells * aspectRatio) / CHAR_CELL_ASPECT));
  let rows = Math.round((cols / aspectRatio) * CHAR_CELL_ASPECT);

  // Clamp sensible bounds for extreme panoramas or tall screenshots
  const minCols = isMobile ? 28 : 40;
  const maxCols = isMobile ? 135 : 230;
  const minRows = 16;
  const maxRows = isMobile ? 110 : 165;

  if (cols > maxCols) {
    cols = maxCols;
    rows = Math.max(minRows, Math.round((cols / aspectRatio) * CHAR_CELL_ASPECT));
  } else if (cols < minCols) {
    cols = minCols;
    rows = Math.max(minRows, Math.round((cols / aspectRatio) * CHAR_CELL_ASPECT));
  }

  if (rows > maxRows) {
    rows = maxRows;
    cols = Math.max(minCols, Math.round((rows * aspectRatio) / CHAR_CELL_ASPECT));
  } else if (rows < minRows) {
    rows = minRows;
    cols = Math.min(maxCols, Math.max(minCols, Math.round((rows * aspectRatio) / CHAR_CELL_ASPECT)));
  }

  return { cols, rows };
}

class AsciiWorkerClient {
  private worker: Worker | null = null;
  private reqId = 0;
  private pending = new Map<
    number,
    {
      resolve: (data: WorkerSuccessResponse) => void;
      reject: (err: Error) => void;
    }
  >();

  private getWorker(): Worker | null {
    if (this.worker) return this.worker;
    try {
      this.worker = new Worker(new URL('./asciiWorker.ts', import.meta.url), {
        type: 'module',
      });
      this.worker.onmessage = (event: MessageEvent<WorkerSuccessResponse | WorkerErrorResponse>) => {
        const res = event.data;
        const entry = this.pending.get(res.id);
        if (!entry) return;
        this.pending.delete(res.id);
        if (res.ok) {
          entry.resolve(res);
        } else {
          entry.reject(new Error(res.error));
        }
      };
      this.worker.onerror = () => {
        // Reject pending jobs cleanly so fallback can run on the main thread
        this.pending.forEach((entry) => entry.reject(new Error('Worker failed')));
        this.pending.clear();
        this.worker?.terminate();
        this.worker = null;
      };
      return this.worker;
    } catch {
      return null;
    }
  }

  async run(request: Omit<WorkerRequest, 'id'>): Promise<WorkerSuccessResponse> {
    const worker = this.getWorker();
    const id = ++this.reqId;

    if (!worker) {
      return convertPixelsToAsciiGrid({ ...request, id });
    }

    try {
      const workerBufferCopy = request.pixels.slice(0);
      return await new Promise<WorkerSuccessResponse>((resolve, reject) => {
        this.pending.set(id, { resolve, reject });
        const payload: WorkerRequest = { ...request, id, pixels: workerBufferCopy };
        worker.postMessage(payload, [payload.pixels]);
      });
    } catch {
      // Fallback safely on main thread using the intact original buffer
      return convertPixelsToAsciiGrid({ ...request, id });
    }
  }
}

const workerClient = new AsciiWorkerClient();

export interface ProcessImageOptions {
  image: HTMLImageElement;
  density: DensityLevel;
  preserveHighlightsOnDark: boolean;
  isMobile: boolean;
  skipPureDark?: boolean;
  ramp?: string[];
  isWordMode?: boolean;
  brightness?: number;
  contrast?: number;
  saturation?: number;
}

let cachedSample: {
  image: HTMLImageElement;
  pixelWidth: number;
  pixelHeight: number;
  buffer: ArrayBuffer;
} | null = null;

export function clearSampleCache() {
  cachedSample = null;
}

function getSampledPixels(
  image: HTMLImageElement,
  cols: number,
  rows: number
): { pixelWidth: number; pixelHeight: number; buffer: ArrayBuffer } {
  const natW = image.naturalWidth;
  const natH = image.naturalHeight;
  const scale = Math.min(1, MAX_SAMPLE_DIMENSION / Math.max(natW, natH));
  const pixelWidth = Math.max(cols, Math.round(natW * scale));
  const pixelHeight = Math.max(rows, Math.round(natH * scale));

  if (
    cachedSample &&
    cachedSample.image === image &&
    cachedSample.pixelWidth === pixelWidth &&
    cachedSample.pixelHeight === pixelHeight
  ) {
    return {
      pixelWidth: cachedSample.pixelWidth,
      pixelHeight: cachedSample.pixelHeight,
      buffer: cachedSample.buffer,
    };
  }

  const sampleCanvas = document.createElement('canvas');
  sampleCanvas.width = pixelWidth;
  sampleCanvas.height = pixelHeight;

  try {
    const ctx = sampleCanvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) {
      throw new Error('Canvas 2D context is unavailable in this browser.');
    }

    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.clearRect(0, 0, pixelWidth, pixelHeight);
    ctx.drawImage(image, 0, 0, pixelWidth, pixelHeight);

    let imageData: ImageData;
    try {
      imageData = ctx.getImageData(0, 0, pixelWidth, pixelHeight);
    } catch {
      throw new Error('Unable to read pixel data from this image.');
    }

    const buffer = imageData.data.buffer;
    cachedSample = { image, pixelWidth, pixelHeight, buffer };
    return { pixelWidth, pixelHeight, buffer };
  } finally {
    // Free canvas backing store immediately even if getImageData throws
    sampleCanvas.width = 0;
    sampleCanvas.height = 0;
  }
}

export async function processImageToAsciiGrid({
  image,
  density,
  preserveHighlightsOnDark,
  isMobile,
  skipPureDark = true,
  ramp,
  isWordMode = false,
  brightness = 0,
  contrast = 1.0,
  saturation = 1.0,
}: ProcessImageOptions): Promise<AsciiGridData> {
  const natW = image.naturalWidth;
  const natH = image.naturalHeight;
  const aspectRatio = natW / natH;

  const { cols, rows } = computeGridDimensions(natW, natH, density, isMobile);
  const { pixelWidth, pixelHeight, buffer } = getSampledPixels(image, cols, rows);

  // workerClient.run slices once before transfer so cachedSample.buffer remains intact
  const workerRes = await workerClient.run({
    cols,
    rows,
    pixelWidth,
    pixelHeight,
    pixels: buffer,
    preserveHighlightsOnDark,
    skipPureDark,
    ramp,
    isWordMode,
    brightness,
    contrast,
    saturation,
  });

  return {
    cols: workerRes.cols,
    rows: workerRes.rows,
    aspectRatio,
    totalCells: workerRes.totalCells,
    activeCount: workerRes.activeCount,
    activeCol: new Uint16Array(workerRes.activeCol),
    activeRow: new Uint16Array(workerRes.activeRow),
    activeR: new Uint8Array(workerRes.activeR),
    activeG: new Uint8Array(workerRes.activeG),
    activeB: new Uint8Array(workerRes.activeB),
    activeLum: new Uint8Array(workerRes.activeLum),
    activeCharIdx: new Uint8Array(workerRes.activeCharIdx),
    fullCharIdx: new Uint8Array(workerRes.fullCharIdx),
    ramp: workerRes.ramp,
    isWordMode: workerRes.isWordMode,
    asciiText: workerRes.asciiText,
  };
}
