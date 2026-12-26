const DEFAULT_RAMP = [
  '@', '#', 'W', '$', '8', '&', 'B', 'O', 'M', 'Q',
  '0', 'X', '*', 'o', '+', '=', '-', ':', '.', ' ',
];

export interface WorkerRequest {
  id: number;
  cols: number;
  rows: number;
  pixelWidth: number;
  pixelHeight: number;
  pixels: ArrayBuffer;
  preserveHighlightsOnDark: boolean;
  skipPureDark: boolean;
  ramp?: string[];
  isWordMode?: boolean;
  brightness?: number;
  contrast?: number;
  saturation?: number;
}

export interface WorkerSuccessResponse {
  id: number;
  ok: true;
  cols: number;
  rows: number;
  totalCells: number;
  activeCount: number;
  activeCol: ArrayBuffer;
  activeRow: ArrayBuffer;
  activeR: ArrayBuffer;
  activeG: ArrayBuffer;
  activeB: ArrayBuffer;
  activeLum: ArrayBuffer;
  activeCharIdx: ArrayBuffer;
  fullCharIdx: ArrayBuffer;
  ramp: string[];
  isWordMode: boolean;
  asciiText: string;
}

export interface WorkerErrorResponse {
  id: number;
  ok: false;
  error: string;
}

function clampByte(n: number): number {
  return n < 0 ? 0 : n > 255 ? 255 : Math.round(n);
}

/**
 * Pure pixel-to-ASCII conversion function shared between Web Worker and main-thread fallback.
 * Supports custom character ramps, word-cycling portraits, and brightness/contrast/saturation grading.
 */
export function convertPixelsToAsciiGrid(req: WorkerRequest): WorkerSuccessResponse {
  const {
    cols,
    rows,
    pixelWidth,
    pixelHeight,
    pixels,
    preserveHighlightsOnDark,
    skipPureDark,
  } = req;

  const isWordMode = Boolean(req.isWordMode && req.ramp && req.ramp.length > 0);
  const ramp =
    req.ramp && req.ramp.length >= 1
      ? req.ramp
      : DEFAULT_RAMP;

  const brightness = req.brightness ?? 0; // -40..+40
  const contrast = req.contrast ?? 1.0; // 0.6..1.8
  const saturation = req.saturation ?? 1.0; // 0..2.0
  const hasAdjustments = brightness !== 0 || contrast !== 1.0 || saturation !== 1.0;

  const rgba = new Uint8ClampedArray(pixels);
  const totalCells = cols * rows;
  const rampLen = ramp.length;
  const maxRampIdx = Math.max(0, rampLen - 1);

  const fullCharIdx = new Uint8Array(totalCells);
  const tempCol = new Uint16Array(totalCells);
  const tempRow = new Uint16Array(totalCells);
  const tempR = new Uint8Array(totalCells);
  const tempG = new Uint8Array(totalCells);
  const tempB = new Uint8Array(totalCells);
  const tempLum = new Uint8Array(totalCells);
  const tempCharIdx = new Uint8Array(totalCells);

  const cellW = pixelWidth / cols;
  const cellH = pixelHeight / rows;

  // Pass 1: accurately area-average RGB, alpha, and luminance per cell
  const cellR = new Uint8Array(totalCells);
  const cellG = new Uint8Array(totalCells);
  const cellB = new Uint8Array(totalCells);
  const cellA = new Uint8Array(totalCells);
  const cellLum = new Float32Array(totalCells);

  for (let row = 0; row < rows; row++) {
    const y0 = Math.floor(row * cellH);
    const y1 = Math.min(pixelHeight, Math.max(y0 + 1, Math.floor((row + 1) * cellH)));

    for (let col = 0; col < cols; col++) {
      const x0 = Math.floor(col * cellW);
      const x1 = Math.min(pixelWidth, Math.max(x0 + 1, Math.floor((col + 1) * cellW)));

      let sumR = 0;
      let sumG = 0;
      let sumB = 0;
      let sumA = 0;
      let count = 0;

      const stepY = Math.max(1, Math.floor((y1 - y0) / 8));
      const stepX = Math.max(1, Math.floor((x1 - x0) / 8));

      for (let y = y0; y < y1; y += stepY) {
        const rowOffset = y * pixelWidth * 4;
        for (let x = x0; x < x1; x += stepX) {
          const i = rowOffset + x * 4;
          const a = rgba[i + 3];
          sumR += rgba[i] * a;
          sumG += rgba[i + 1] * a;
          sumB += rgba[i + 2] * a;
          sumA += a;
          count++;
        }
      }

      const avgA = count > 0 ? sumA / count : 0;
      let r = sumA > 0 ? Math.min(255, Math.round(sumR / sumA)) : 0;
      let g = sumA > 0 ? Math.min(255, Math.round(sumG / sumA)) : 0;
      let b = sumA > 0 ? Math.min(255, Math.round(sumB / sumA)) : 0;

      if (hasAdjustments && avgA > 0) {
        r = (r - 128) * contrast + 128 + brightness;
        g = (g - 128) * contrast + 128 + brightness;
        b = (b - 128) * contrast + 128 + brightness;
        if (saturation !== 1.0) {
          const gray = 0.2126 * r + 0.7152 * g + 0.0722 * b;
          r = gray + (r - gray) * saturation;
          g = gray + (g - gray) * saturation;
          b = gray + (b - gray) * saturation;
        }
        r = clampByte(r);
        g = clampByte(g);
        b = clampByte(b);
      }

      const idx = row * cols + col;
      cellR[idx] = r;
      cellG[idx] = g;
      cellB[idx] = b;
      cellA[idx] = Math.round(avgA);
      const alphaFactor = avgA / 255;
      cellLum[idx] = (0.2126 * r + 0.7152 * g + 0.0722 * b) * alphaFactor;
    }
  }

  // Build a fast 256-bin luminance histogram for gentle auto-contrast on flat/hazy photos
  const lumHist = new Uint32Array(256);
  let opaqueCells = 0;
  for (let i = 0; i < totalCells; i++) {
    if (cellA[i] >= 22) {
      lumHist[clampByte(cellLum[i])]++;
      opaqueCells++;
    }
  }
  let pLow = 0;
  let pHigh = 255;
  if (opaqueCells > 32) {
    const lowTarget = Math.floor(opaqueCells * 0.02);
    const highTarget = Math.floor(opaqueCells * 0.98);
    let acc = 0;
    for (let b = 0; b < 256; b++) {
      acc += lumHist[b];
      if (acc >= lowTarget) {
        pLow = b;
        break;
      }
    }
    acc = 0;
    for (let b = 255; b >= 0; b--) {
      acc += lumHist[b];
      if (opaqueCells - acc <= highTarget) {
        pHigh = b;
        break;
      }
    }
  }
  const hasUsableRange = pHigh - pLow > 28;
  const invRange = hasUsableRange ? 255 / (pHigh - pLow) : 1;

  // Pass 2: crisp 4-neighbor unsharp mask + gentle blended auto-contrast for sharp facial features & edges
  const textLines: string[] = new Array(rows);
  let activeCount = 0;

  for (let row = 0; row < rows; row++) {
    let lineChars = '';
    const rowBase = row * cols;
    const hasUp = row > 0;
    const hasDown = row < rows - 1;

    for (let col = 0; col < cols; col++) {
      const gridIndex = rowBase + col;
      const r = cellR[gridIndex];
      const g = cellG[gridIndex];
      const b = cellB[gridIndex];
      const avgA = cellA[gridIndex];
      const baseLum = cellLum[gridIndex];

      let nSum = 0;
      let nCount = 0;
      if (col > 0) {
        nSum += cellLum[gridIndex - 1];
        nCount++;
      }
      if (col < cols - 1) {
        nSum += cellLum[gridIndex + 1];
        nCount++;
      }
      if (hasUp) {
        nSum += cellLum[gridIndex - cols];
        nCount++;
      }
      if (hasDown) {
        nSum += cellLum[gridIndex + cols];
        nCount++;
      }
      const neighborAvg = nCount > 0 ? nSum / nCount : baseLum;
      const edgeLum = baseLum + (baseLum - neighborAvg) * 0.72;
      // Blend 42% toward percentile-normalized range so flat photos gain depth without blowing out dark scenes
      const normRaw = hasUsableRange ? (edgeLum - pLow) * invRange : edgeLum;
      const sharpLum = Math.max(0, Math.min(255, edgeLum * 0.58 + normRaw * 0.42));
      const lum = Math.round(baseLum);
      const normLum = sharpLum / 255;
      const shaped = Math.pow(normLum, 0.80);

      let classicIdx: number;
      let chosenIdx: number;

      if (isWordMode) {
        const wordIdx = gridIndex % rampLen;
        classicIdx = wordIdx;
        chosenIdx = wordIdx;
      } else {
        classicIdx = Math.min(maxRampIdx, Math.max(0, Math.round(shaped * maxRampIdx)));
        const darkCanvasIdx = Math.min(maxRampIdx, Math.max(0, Math.round((1 - shaped) * maxRampIdx)));
        chosenIdx = preserveHighlightsOnDark ? darkCanvasIdx : classicIdx;
      }

      fullCharIdx[gridIndex] = classicIdx;

      if (isWordMode) {
        lineChars += lum < 18 ? ' ' : ramp[chosenIdx];
      } else {
        lineChars += ramp[classicIdx];
      }

      const isTransparent = avgA < 22;
      const isSpace = ramp[chosenIdx] === ' ';
      const isPitchBlack = skipPureDark && lum < 4;

      if (isWordMode) {
        if (!isTransparent && !isSpace && (!skipPureDark || lum >= 8)) {
          tempCol[activeCount] = col;
          tempRow[activeCount] = row;
          const gain = lum > 0 ? Math.min(1.42, 1.08 + (1 - lum / 255) * 0.34) : 1;
          tempR[activeCount] = Math.min(255, Math.round(r * gain));
          tempG[activeCount] = Math.min(255, Math.round(g * gain));
          tempB[activeCount] = Math.min(255, Math.round(b * gain));
          tempLum[activeCount] = lum;
          tempCharIdx[activeCount] = chosenIdx;
          activeCount++;
        }
      } else if (!preserveHighlightsOnDark) {
        if (!isTransparent) {
          tempCol[activeCount] = col;
          tempRow[activeCount] = row;
          const lift = lum < 28 ? 28 / Math.max(1, lum) : 1;
          tempR[activeCount] = lum < 28 ? Math.min(255, Math.max(36, Math.round(r * lift))) : r;
          tempG[activeCount] = lum < 28 ? Math.min(255, Math.max(36, Math.round(g * lift))) : g;
          tempB[activeCount] = lum < 28 ? Math.min(255, Math.max(36, Math.round(b * lift))) : b;
          tempLum[activeCount] = Math.max(lum, 26);
          tempCharIdx[activeCount] =
            ramp[chosenIdx] === ' ' && maxRampIdx > 0 ? maxRampIdx - 1 : chosenIdx;
          activeCount++;
        }
      } else if (!isTransparent && !isSpace && !isPitchBlack) {
        tempCol[activeCount] = col;
        tempRow[activeCount] = row;
        // Compensate perceived brightness drop caused by dark gaps inside ASCII glyphs (preserves hue & ratio)
        const gain = Math.min(1.38, 1.06 + (1 - normLum) * 0.32);
        tempR[activeCount] = Math.min(255, Math.round(r * gain));
        tempG[activeCount] = Math.min(255, Math.round(g * gain));
        tempB[activeCount] = Math.min(255, Math.round(b * gain));
        tempLum[activeCount] = lum;
        tempCharIdx[activeCount] = chosenIdx;
        activeCount++;
      }
    }

    textLines[row] = lineChars;
  }

  const activeCol = tempCol.slice(0, activeCount).buffer;
  const activeRow = tempRow.slice(0, activeCount).buffer;
  const activeR = tempR.slice(0, activeCount).buffer;
  const activeG = tempG.slice(0, activeCount).buffer;
  const activeB = tempB.slice(0, activeCount).buffer;
  const activeLum = tempLum.slice(0, activeCount).buffer;
  const activeCharIdx = tempCharIdx.slice(0, activeCount).buffer;

  return {
    id: req.id,
    ok: true,
    cols,
    rows,
    totalCells,
    activeCount,
    activeCol,
    activeRow,
    activeR,
    activeG,
    activeB,
    activeLum,
    activeCharIdx,
    fullCharIdx: fullCharIdx.buffer,
    ramp,
    isWordMode,
    asciiText: textLines.join('\n'),
  };
}

const isWorkerScope =
  typeof self !== 'undefined' &&
  typeof (self as unknown as { document?: unknown }).document === 'undefined' &&
  typeof (self as unknown as { postMessage?: unknown }).postMessage === 'function';

interface WorkerPoster {
  postMessage(message: unknown, transfer?: Transferable[]): void;
}

if (isWorkerScope) {
  const workerSelf = self as unknown as WorkerPoster & {
    onmessage: ((event: MessageEvent<WorkerRequest>) => void) | null;
  };
  workerSelf.onmessage = (event: MessageEvent<WorkerRequest>) => {
    try {
      const result = convertPixelsToAsciiGrid(event.data);
      workerSelf.postMessage(result, [
        result.activeCol,
        result.activeRow,
        result.activeR,
        result.activeG,
        result.activeB,
        result.activeLum,
        result.activeCharIdx,
        result.fullCharIdx,
      ]);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to process image pixels.';
      const errorRes: WorkerErrorResponse = {
        id: event.data?.id ?? -1,
        ok: false,
        error: message,
      };
      workerSelf.postMessage(errorRes);
    }
  };
}
