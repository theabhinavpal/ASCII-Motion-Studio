import {
  type AnimationSpeed,
  type AnimationStyle,
  type AsciiGridData,
  type BackgroundMode,
  type CharacterSize,
  type ColorMode,
  type CursorMode,
  type ExportLoopMode,
} from '../types/ascii';
import { WebGLAsciiRenderer } from './webglRenderer';

const SPEED_DURATION_MS: Record<AnimationSpeed, number> = {
  slow: 7200,
  normal: 4400,
  fast: 2450,
};

const CHAR_SCALE_BY_SIZE: Record<CharacterSize, number> = {
  small: 0.88,
  medium: 1.0,
  large: 1.12,
};

const SCRAMBLE_GLYPHS = ['@', '#', '%', '*', '+', '=', '-', ':', '.', '0', 'X', 'W', '&', '8'];

export interface EngineRenderConfig {
  speed: AnimationSpeed;
  charSize: CharacterSize;
  animationStyle: AnimationStyle;
  background: BackgroundMode;
  colorMode: ColorMode;
  customColor: string;
  cursorMode: CursorMode;
  glow: number; // 0..100
  scanlines: boolean;
  matrixMode: boolean;
}

export interface EngineCallbacks {
  /** Called only on play state transitions (start / pause / complete / scrub) — zero per-frame React spam! */
  onStateChange?: (progress: number, isPlaying: boolean) => void;
  /** High-frequency direct DOM callback for updating scrubber slider & readout without React re-renders */
  onFrameProgress?: (progress: number) => void;
  onComplete?: () => void;
}

export function computeLoopProgress(
  tSec: number,
  animSec: number,
  holdSec: number,
  loopMode: ExportLoopMode
): number {
  if (loopMode === 'once') {
    return Math.min(1, tSec / animSec);
  }
  const assembleEnd = animSec;
  const holdEnd = animSec + holdSec;
  if (tSec <= assembleEnd) return Math.min(1, tSec / animSec);
  if (tSec <= holdEnd) return 1;
  const outT = (tSec - holdEnd) / (animSec * 0.72);
  return Math.max(0, 1 - Math.min(1, outT));
}

function createRng(seed: number) {
  let state = seed >>> 0;
  return () => {
    state |= 0;
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

function easeFluidAssembly(t: number): number {
  const inv = 1 - t;
  const softOut = 1 - inv * inv * inv * inv * Math.sqrt(Math.max(0, inv));
  const softIn = t * t * (3 - 2 * t);
  return t < 0.25 ? softIn * 0.55 + softOut * 0.45 : softOut;
}

function easeOutQuart(t: number): number {
  const f = 1 - t;
  return 1 - f * f * f * f;
}

function easeInOutQuart(t: number): number {
  return t < 0.5 ? 8 * t * t * t * t : 1 - Math.pow(-2 * t + 2, 4) / 2;
}

function parseHexColor(hex: string): [number, number, number] {
  const clean = hex.replace('#', '').trim();
  if (clean.length === 3) {
    const r = parseInt(clean[0] + clean[0], 16);
    const g = parseInt(clean[1] + clean[1], 16);
    const b = parseInt(clean[2] + clean[2], 16);
    if (!Number.isNaN(r) && !Number.isNaN(g) && !Number.isNaN(b)) return [r, g, b];
  }
  if (clean.length === 6) {
    const r = parseInt(clean.slice(0, 2), 16);
    const g = parseInt(clean.slice(2, 4), 16);
    const b = parseInt(clean.slice(4, 6), 16);
    if (!Number.isNaN(r) && !Number.isNaN(g) && !Number.isNaN(b)) return [r, g, b];
  }
  return [56, 189, 248];
}

function sampleThermalRgb(lumNorm: number): [number, number, number] {
  const stops: [number, number, number, number][] = [
    [0.0, 14, 10, 52],
    [0.25, 118, 32, 168],
    [0.52, 224, 52, 118],
    [0.78, 250, 134, 24],
    [1.0, 254, 244, 152],
  ];
  const t = Math.max(0, Math.min(1, lumNorm));
  for (let i = 0; i < stops.length - 1; i++) {
    const a = stops[i];
    const b = stops[i + 1];
    if (t >= a[0] && t <= b[0]) {
      const f = (t - a[0]) / Math.max(0.0001, b[0] - a[0]);
      return [
        Math.round(a[1] + (b[1] - a[1]) * f),
        Math.round(a[2] + (b[2] - a[2]) * f),
        Math.round(a[3] + (b[3] - a[3]) * f),
      ];
    }
  }
  return [254, 244, 152];
}

export function getBackgroundFill(mode: BackgroundMode): string | null {
  switch (mode) {
    case 'black':
      return '#000000';
    case 'dark-grey':
      return '#161618';
    case 'transparent':
      return null;
  }
}

interface LayoutMetrics {
  drawX: number;
  drawY: number;
  drawW: number;
  drawH: number;
  cellW: number;
  cellH: number;
  fontSize: number;
  fontString: string;
}

export const STAGE_PADDING = 0.028;

export function computeAsciiLayout(
  grid: AsciiGridData,
  canvasWidth: number,
  canvasHeight: number,
  charSize: CharacterSize,
  paddingFraction = STAGE_PADDING
): LayoutMetrics {
  const padX = canvasWidth * paddingFraction;
  const padY = canvasHeight * paddingFraction;
  const availW = Math.max(10, canvasWidth - padX * 2);
  const availH = Math.max(10, canvasHeight - padY * 2);

  let drawW = availW;
  let drawH = drawW / grid.aspectRatio;

  if (drawH > availH) {
    drawH = availH;
    drawW = drawH * grid.aspectRatio;
  }

  const drawX = (canvasWidth - drawW) * 0.5;
  const drawY = (canvasHeight - drawH) * 0.5;
  const cellW = drawW / grid.cols;
  const cellH = drawH / grid.rows;

  const baseFont = Math.min(cellH * 1.06, cellW * 1.72);
  const fontSize = Math.max(2, baseFont * CHAR_SCALE_BY_SIZE[charSize]);
  const fontString = `700 ${fontSize.toFixed(2)}px "JetBrains Mono", ui-monospace, SFMono-Regular, Menlo, monospace`;

  return { drawX, drawY, drawW, drawH, cellW, cellH, fontSize, fontString };
}

/**
 * Dual-backend 120 FPS ASCII Particle Engine:
 *  - Live Display: GPU-accelerated WebGL2 instanced renderer (1 draw call for 10,000+ glyphs -> <0.2ms/frame)
 *    with exact monotonic wall-clock timing & zero per-frame React re-renders.
 *  - Exports / Fallback: Exact matching HTML5 Canvas 2D vector renderer for crisp PNG, Split Poster, WebM, and MP4 output.
 */
export class AsciiParticleEngine {
  private grid: AsciiGridData | null = null;
  private config: EngineRenderConfig;
  private callbacks: EngineCallbacks;

  // WebGL2 live display backend (primary 120 FPS path)
  private glRenderer = new WebGLAsciiRenderer();
  private usingWebGL = false;

  // Canvas 2D fallback display context (used only if WebGL2 is unavailable)
  private canvas: HTMLCanvasElement | null = null;
  private ctx2d: CanvasRenderingContext2D | null = null;
  private glowCanvas: HTMLCanvasElement | null = null;
  private glowCtx: CanvasRenderingContext2D | null = null;

  // Flat TypedArrays shared by WebGL2 uploads & Canvas 2D exports
  private count = 0;
  private startNormX = new Float32Array(0);
  private startNormY = new Float32Array(0);
  private ctrlNormX = new Float32Array(0);
  private ctrlNormY = new Float32Array(0);
  private targetNormX = new Float32Array(0);
  private targetNormY = new Float32Array(0);
  private delay = new Float32Array(0);
  private travel = new Float32Array(0);
  private phase = new Float32Array(0);
  private driftAmp = new Float32Array(0);
  private initialAlpha = new Float32Array(0);
  private settleScaleStart = new Float32Array(0);
  private scrambleSeed = new Uint8Array(0);
  private dispInterleaved = new Float32Array(0);
  private velX = new Float32Array(0);
  private velY = new Float32Array(0);
  private colorFloatRgb = new Float32Array(0);
  private colorStyles: string[] = [];
  private colorStylesDirty = true;
  private charStrings: string[] = [];
  private glyphIdxArr = new Float32Array(0);
  private uniqueGlyphs: string[] = [];
  private particleCapacity = 0;

  // Reusable WebGL staging buffers to avoid allocating 6 large arrays per rebuild
  private stageStartPos = new Float32Array(0);
  private stageCtrlPos = new Float32Array(0);
  private stageTargetPos = new Float32Array(0);
  private stageTiming = new Float32Array(0);
  private stageMeta = new Float32Array(0);

  // Interactive pointer & physics state
  private pointerActive = false;
  private pointerDown = false;
  private pointerX = 0;
  private pointerY = 0;
  private lastPointerX = 0;
  private lastPointerY = 0;
  private pointerVx = 0;
  private pointerVy = 0;
  private lastPointerMovePerf = 0;
  private lastRippleTime = 0;
  private hasDisp = false;
  private isDraggingGlyphs = false;
  private grabOriginX = 0;
  private grabOriginY = 0;
  private grabCount = 0;
  private sandState = new Uint8Array(0); // 0 = home/settling, 1 = held in palm, 2 = pouring/airborne/returning
  private sandOffX = new Float32Array(0);
  private sandOffY = new Float32Array(0);
  private sandTimer = new Float32Array(0);
  private sandDelay = new Float32Array(0);
  private sandMass = new Float32Array(0); // 0.65 (fine dust) .. 1.45 (heavy grain)
  private sandActiveCount = 0;
  private ripples: {
    x: number;
    y: number;
    radius: number;
    maxRadius: number;
    strength: number;
    speed: number;
    band: number;
  }[] = [];
  private rInnerSq = new Float32Array(8);
  private rOuterSq = new Float32Array(8);
  private rInvBand = new Float32Array(8);
  private rStrengthScaled = new Float32Array(8);
  private physicsRafId: number | null = null;

  // Viewport dimensions & cached layout (zero per-frame math or string allocs!)
  private displayW = 0;
  private displayH = 0;
  private dpr = 1;
  private cachedLayout: LayoutMetrics | null = null;
  private cachedLayoutKey = '';

  // Zero-drift monotonic playback timing
  private rafId: number | null = null;
  private matrixRafId: number | null = null;
  private matrixLastPerf = -1;
  private visibilityListener: (() => void) | null = null;
  private progress = 0;
  private isPlaying = false;
  private playStartPerf = 0;
  private playStartProgress = 0;
  private ambientStartPerf = 0;
  private ambientClock = 0;
  private seed = 202612;

  constructor(config: EngineRenderConfig, callbacks: EngineCallbacks = {}) {
    this.config = { ...config };
    this.callbacks = callbacks;
  }

  attachCanvas(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    this.displayW = 0;
    this.displayH = 0;

    // Attempt GPU WebGL2 instanced backend first for rock-solid 120 FPS
    this.usingWebGL = this.glRenderer.attach(canvas);
    if (!this.usingWebGL) {
      this.ctx2d = canvas.getContext('2d', { alpha: true });
    } else {
      this.ctx2d = null;
    }

    const rect = canvas.getBoundingClientRect();
    this.resize(rect.width || canvas.clientWidth || 800, rect.height || canvas.clientHeight || 600);

    if (this.grid && this.usingWebGL) {
      this.uploadAllToWebGL();
    }
    if (!this.visibilityListener && typeof document !== 'undefined') {
      this.visibilityListener = () => {
        if (document.hidden) {
          this.stopMatrixLoop();
        } else {
          this.syncMatrixLoop();
        }
      };
      document.addEventListener('visibilitychange', this.visibilityListener);
    }
    this.syncMatrixLoop();
    this.drawCurrentState();
  }

  detachCanvas() {
    this.stopLoop();
    this.stopPhysicsLoop();
    this.stopMatrixLoop();
    if (this.visibilityListener && typeof document !== 'undefined') {
      document.removeEventListener('visibilitychange', this.visibilityListener);
      this.visibilityListener = null;
    }
    this.glRenderer.dispose();
    this.usingWebGL = false;
    this.canvas = null;
    this.ctx2d = null;
    this.displayW = 0;
    this.displayH = 0;
    this.cachedLayout = null;
    this.cachedLayoutKey = '';
    this.grid = null;
    this.count = 0;
    this.progress = 0;
    this.isPlaying = false;
    this.resetPointerState();
    this.releaseParticleMemory();
    if (this.glowCanvas) {
      this.glowCanvas.width = 0;
      this.glowCanvas.height = 0;
      this.glowCanvas = null;
      this.glowCtx = null;
    }
  }

  private resetPointerState() {
    this.pointerActive = false;
    this.pointerDown = false;
    this.pointerVx = 0;
    this.pointerVy = 0;
    this.lastPointerMovePerf = 0;
    this.lastRippleTime = 0;
    this.ripples.length = 0;
    this.hasDisp = false;
    this.isDraggingGlyphs = false;
    this.grabCount = 0;
    this.sandActiveCount = 0;
    if (this.sandState.length > 0) this.sandState.fill(0);
    if (this.sandTimer.length > 0) this.sandTimer.fill(0);
    if (this.dispInterleaved.length > 0) this.dispInterleaved.fill(0);
    if (this.velX.length > 0) this.velX.fill(0);
    if (this.velY.length > 0) this.velY.fill(0);
  }

  private releaseParticleMemory() {
    this.particleCapacity = 0;
    this.startNormX = new Float32Array(0);
    this.startNormY = new Float32Array(0);
    this.ctrlNormX = new Float32Array(0);
    this.ctrlNormY = new Float32Array(0);
    this.targetNormX = new Float32Array(0);
    this.targetNormY = new Float32Array(0);
    this.delay = new Float32Array(0);
    this.travel = new Float32Array(0);
    this.phase = new Float32Array(0);
    this.driftAmp = new Float32Array(0);
    this.initialAlpha = new Float32Array(0);
    this.settleScaleStart = new Float32Array(0);
    this.scrambleSeed = new Uint8Array(0);
    this.dispInterleaved = new Float32Array(0);
    this.velX = new Float32Array(0);
    this.velY = new Float32Array(0);
    this.colorFloatRgb = new Float32Array(0);
    this.colorStyles = [];
    this.colorStylesDirty = true;
    this.charStrings = [];
    this.glyphIdxArr = new Float32Array(0);
    this.uniqueGlyphs = [];
    this.stageStartPos = new Float32Array(0);
    this.stageCtrlPos = new Float32Array(0);
    this.stageTargetPos = new Float32Array(0);
    this.stageTiming = new Float32Array(0);
    this.stageMeta = new Float32Array(0);
    this.sandState = new Uint8Array(0);
    this.sandOffX = new Float32Array(0);
    this.sandOffY = new Float32Array(0);
    this.sandTimer = new Float32Array(0);
    this.sandDelay = new Float32Array(0);
    this.sandMass = new Float32Array(0);
    this.sandActiveCount = 0;
  }

  clearGrid() {
    this.stopLoop();
    this.stopPhysicsLoop();
    this.stopMatrixLoop();
    this.grid = null;
    this.count = 0;
    this.progress = 0;
    this.isPlaying = false;
    this.resetPointerState();
    this.releaseParticleMemory();
    this.drawCurrentState();
  }

  refreshFonts() {
    if (this.usingWebGL) {
      this.glRenderer.invalidateAtlas();
      if (this.uniqueGlyphs.length > 0) {
        this.glRenderer.buildGlyphAtlas(this.uniqueGlyphs);
      }
    }
    this.drawCurrentState();
  }

  resize(width: number, height: number) {
    if (!this.canvas) return;
    const safeW = Math.max(100, Math.round(width));
    const safeH = Math.max(100, Math.round(height));
    const rawDpr = window.devicePixelRatio || 1;
    // Full 2x Retina sharpness on desktop for micro-glyph clarity; capped at 1.5x on phones
    const maxDpr = safeW < 768 ? 1.5 : 2;
    const nextDpr = Math.min(rawDpr, maxDpr);
    const targetW = Math.round(safeW * nextDpr);
    const targetH = Math.round(safeH * nextDpr);

    if (
      safeW === this.displayW &&
      safeH === this.displayH &&
      nextDpr === this.dpr &&
      this.canvas.width === targetW &&
      this.canvas.height === targetH
    ) {
      return;
    }

    this.displayW = safeW;
    this.displayH = safeH;
    this.dpr = nextDpr;

    if (this.usingWebGL) {
      this.glRenderer.resizeBackingStore(safeW, safeH, nextDpr);
    } else {
      this.canvas.width = targetW;
      this.canvas.height = targetH;
    }

    this.drawCurrentState();
  }

  setPointer(x: number, y: number, active: boolean, options?: { isDown?: boolean; isBurst?: boolean }) {
    const mode = this.config.cursorMode;
    const prevActive = this.pointerActive;
    const prevDown = this.pointerDown;
    const now = performance.now();
    let moved = false;

    if (active) {
      if (prevActive) {
        const dx = x - this.lastPointerX;
        const dy = y - this.lastPointerY;
        if (dx * dx + dy * dy > 0.25) {
          moved = true;
          this.lastPointerMovePerf = now;
        }
        this.pointerVx = this.pointerVx * 0.45 + Math.max(-45, Math.min(45, dx)) * 0.55;
        this.pointerVy = this.pointerVy * 0.45 + Math.max(-45, Math.min(45, dy)) * 0.55;
      } else {
        this.pointerVx = 0;
        this.pointerVy = 0;
        this.lastPointerMovePerf = now;
        moved = true;
      }
      this.lastPointerX = x;
      this.lastPointerY = y;
    } else {
      this.pointerDown = false;
    }

    this.pointerX = x;
    this.pointerY = y;
    this.pointerActive = active;
    if (options?.isDown !== undefined) {
      this.pointerDown = options.isDown;
      if (options.isDown) this.lastPointerMovePerf = now;
    }

    if (!this.grid || mode === 'off' || mode === 'spotlight') {
      return;
    }

    const ready = !this.isPlaying && this.progress >= 0.999;
    if (!ready) return;

    const isBurst = Boolean(options?.isBurst);
    if (mode === 'ripple' && active) {
      if (isBurst) {
        this.spawnRipple(x, y, true);
        this.lastRippleTime = now;
      } else if (
        moved &&
        now - this.lastRippleTime > 72 &&
        this.pointerVx * this.pointerVx + this.pointerVy * this.pointerVy > 3.24
      ) {
        this.spawnRipple(x, y, false);
        this.lastRippleTime = now;
      }
    }

    if (mode === 'scatter' && isBurst && active) {
      this.applyScatterBurst(x, y);
      this.hasDisp = true;
    }

    if (mode === 'drag') {
      if (isBurst && active) {
        this.beginGrab(x, y);
        this.startPhysicsLoop();
        return;
      }
      if (!active || options?.isDown === false) {
        this.endGrab();
        if (this.hasDisp || this.sandActiveCount > 0) {
          this.startPhysicsLoop();
        }
        return;
      }
      if (!this.isDraggingGlyphs && !moved && this.sandActiveCount === 0) {
        return;
      }
      this.startPhysicsLoop();
      return;
    }

    // Never wake up a full physics loop on passive leave/up when nothing is displaced or rippling
    const downChanged = prevDown !== this.pointerDown;
    if (!active && !this.hasDisp && this.ripples.length === 0) {
      return;
    }
    if (mode === 'ripple' && this.ripples.length === 0 && !this.hasDisp) {
      return;
    }
    if (mode === 'scatter' && !isBurst && !this.hasDisp && !downChanged) {
      return;
    }
    if (!moved && !isBurst && !downChanged && active && this.physicsRafId === null) {
      return;
    }

    this.startPhysicsLoop();
  }

  private beginGrab(px: number, py: number) {
    if (!this.grid || this.count === 0) return;
    const layout = this.getCachedLayout();
    if (!layout) return;
    const { drawX, drawY, drawW, drawH } = layout;
    const minDim = Math.min(this.displayW, this.displayH);
    const radius = Math.max(46, minDim * 0.13);
    const invRadius = 1 / radius;

    const txArr = this.targetNormX;
    const tyArr = this.targetNormY;
    const disp = this.dispInterleaved;
    const state = this.sandState;
    const offX = this.sandOffX;
    const offY = this.sandOffY;
    const timer = this.sandTimer;
    const delay = this.sandDelay;
    const massArr = this.sandMass;
    const seeds = this.scrambleSeed;
    const phases = this.phase;

    let grabbed = 0;
    for (let i = 0; i < this.count; i++) {
      const i2 = i * 2;
      const cx = drawX + txArr[i] * drawW + disp[i2];
      const cy = drawY + tyArr[i] * drawH + disp[i2 + 1];
      const rx = cx - px;
      const ry = cy - py;
      const dSq = rx * rx + ry * ry;
      // Organic jagged granular scoop edge (never a rigid circle)
      const jitter = 0.68 + (seeds[i] / 14) * 0.56;
      const localR = radius * jitter;
      if (dSq < localR * localR) {
        const dist = Math.sqrt(dSq);
        const normD = dist * invRadius;
        const mass = massArr[i];
        const randFrac = (Math.sin(phases[i] * 7.3 + i * 0.41) + 1) * 0.5;
        state[i] = 1;
        timer[i] = 0;
        // Heavy grains sink closer to bottom center; fine dust floats lightly around the edges
        const funnelX = 0.80 + (1.3 - mass) * 0.28;
        offX[i] = rx * funnelX;
        offY[i] = ry * 0.82 + (mass - 0.75) * 14;
        // Heavy sand cascades down & reassembles slightly sooner than drifting fine dust
        delay[i] = 0.20 + randFrac * 0.34 + (1.45 - mass) * 0.28 + normD * 0.08;
        // Tactile crumble pop as grains break loose
        const popAngle = Math.atan2(ry, rx) + (randFrac - 0.5) * 0.9;
        const popMag = (0.7 + randFrac * 1.9) / mass;
        this.velX[i] += Math.cos(popAngle) * popMag;
        this.velY[i] += Math.sin(popAngle) * popMag + 0.35;
        grabbed++;
      } else if (state[i] === 1) {
        state[i] = 2;
        timer[i] = 0;
      }
    }

    this.grabOriginX = px;
    this.grabOriginY = py;
    this.grabCount = grabbed;
    this.sandActiveCount += grabbed;
    this.isDraggingGlyphs = grabbed > 0;
    if (grabbed > 0) this.hasDisp = true;
  }

  private endGrab() {
    if (this.isDraggingGlyphs && this.grabCount > 0) {
      const kickVx = this.pointerVx * 0.34;
      const kickVy = this.pointerVy * 0.30;
      const state = this.sandState;
      const timer = this.sandTimer;
      const massArr = this.sandMass;
      const phases = this.phase;
      for (let i = 0; i < this.count; i++) {
        if (state[i] === 1) {
          state[i] = 2;
          timer[i] = 0;
          const mass = massArr[i];
          const randFrac = (Math.sin(phases[i] * 11.7 + i * 1.9) + 1) * 0.5;
          // Pour fans out wider for fine dust, carries forward with inertia for heavy grains
          const spread = (1.6 + randFrac * 2.8) / mass;
          this.velX[i] += kickVx * (0.45 + randFrac * 0.65) + (randFrac - 0.5) * spread;
          this.velY[i] += kickVy * (0.45 + randFrac * 0.55) + 0.9 + mass * 1.2 + randFrac * 1.8;
        }
      }
    }
    this.isDraggingGlyphs = false;
    this.grabCount = 0;
  }

  private spawnRipple(x: number, y: number, strong: boolean) {
    const dim = Math.max(this.displayW, this.displayH);
    const minDim = Math.min(this.displayW, this.displayH);
    this.ripples.push({
      x,
      y,
      radius: strong ? 8 : 6,
      maxRadius: strong ? dim * 0.72 : minDim * 0.42,
      strength: strong ? 19.5 : 6.2,
      speed: strong ? 6.2 : 4.2,
      band: strong ? Math.max(36, minDim * 0.085) : Math.max(24, minDim * 0.06),
    });
    if (this.ripples.length > 8) {
      this.ripples.shift();
    }
  }

  private applyScatterBurst(px: number, py: number) {
    if (!this.grid || this.count === 0) return;
    const layout = this.getCachedLayout();
    if (!layout) return;
    const { drawX, drawY, drawW, drawH } = layout;
    const radius = Math.min(this.displayW, this.displayH) * 0.34;
    const radiusSq = radius * radius;
    const txArr = this.targetNormX;
    const tyArr = this.targetNormY;
    const disp = this.dispInterleaved;
    const vxArr = this.velX;
    const vyArr = this.velY;

    for (let i = 0; i < this.count; i++) {
      const i2 = i * 2;
      const cx = drawX + txArr[i] * drawW + disp[i2];
      const cy = drawY + tyArr[i] * drawH + disp[i2 + 1];
      const rx = cx - px;
      const ry = cy - py;
      const dSq = rx * rx + ry * ry;
      if (dSq < radiusSq) {
        const dist = Math.sqrt(dSq);
        const falloff = 1 - dist / radius;
        // Organic per-particle jitter so bursts explode like loose ink instead of a stiff ring
        const h1 = Math.sin(i * 12.9898 + px * 0.07) * 43758.5453;
        const rand1 = h1 - Math.floor(h1);
        const h2 = Math.sin(i * 78.233 + py * 0.09) * 19341.1327;
        const rand2 = h2 - Math.floor(h2);
        const baseAngle = dist > 1 ? Math.atan2(ry, rx) : rand1 * Math.PI * 2;
        const angle = baseAngle + (rand1 - 0.5) * 0.9;
        const mag = (16 + rand2 * 26) * (0.35 + falloff * 0.95);
        vxArr[i] += Math.cos(angle) * mag;
        vyArr[i] += Math.sin(angle) * mag;
      }
    }
  }

  setGrid(grid: AsciiGridData, autoPlay = true) {
    this.grid = grid;
    this.seed = (Math.random() * 0xffffffff) >>> 0;
    this.stopPhysicsLoop();
    this.resetPointerState();
    this.buildParticles();
    this.buildColors();

    if (this.usingWebGL) {
      this.uploadAllToWebGL();
    }

    if (autoPlay) {
      this.replay(false);
    } else {
      this.progress = 1;
      this.isPlaying = false;
      this.syncMatrixLoop();
      this.drawCurrentState();
      this.callbacks.onFrameProgress?.(1);
      this.callbacks.onStateChange?.(1, false);
    }
  }

  updateConfig(next: EngineRenderConfig, options?: { replayIfStyleChanged?: boolean }) {
    const styleChanged = next.animationStyle !== this.config.animationStyle;
    const speedChanged = next.speed !== this.config.speed;
    const colorChanged =
      next.colorMode !== this.config.colorMode || next.customColor !== this.config.customColor;
    const cursorChanged = next.cursorMode !== this.config.cursorMode;

    this.config = { ...next };

    if (!this.grid) return;

    if (cursorChanged) {
      this.ripples.length = 0;
      this.endGrab();
      if (next.cursorMode !== 'drag' && this.sandState.length > 0) {
        this.sandState.fill(0);
        this.sandTimer.fill(0);
        this.sandActiveCount = 0;
      }
      this.pointerVx = 0;
      this.pointerVy = 0;
      if (next.cursorMode === 'off' || next.cursorMode === 'spotlight') {
        this.stopPhysicsLoop();
        if (this.hasDisp) {
          this.dispInterleaved.fill(0);
          this.velX.fill(0);
          this.velY.fill(0);
          this.hasDisp = false;
          if (this.usingWebGL) {
            this.glRenderer.uploadDisplacements(this.dispInterleaved);
          }
        }
      } else if (this.hasDisp && !this.isPlaying && this.progress >= 0.999) {
        this.startPhysicsLoop();
      }
    }

    if (styleChanged) {
      this.stopPhysicsLoop();
      this.resetPointerState();
      this.buildParticles();
      if (this.usingWebGL) {
        this.uploadAllToWebGL();
      }
      if (options?.replayIfStyleChanged !== false) {
        this.replay(false);
        return;
      }
    }

    if (
      speedChanged &&
      options?.replayIfStyleChanged !== false &&
      !this.isPlaying &&
      this.progress >= 0.999
    ) {
      this.replay();
      return;
    }

    if (speedChanged && this.isPlaying) {
      // Smoothly re-anchor timeline to next rAF vsync timestamp when changing speed mid-flight
      this.playStartPerf = -1;
      this.playStartProgress = this.progress;
    }

    if (colorChanged) {
      this.buildColors();
      if (this.usingWebGL) {
        this.glRenderer.uploadColors(this.colorFloatRgb);
      }
    }

    this.syncMatrixLoop();
    this.drawCurrentState();
  }

  getProgress(): number {
    return this.progress;
  }

  getIsPlaying(): boolean {
    return this.isPlaying;
  }

  replay(rebuild = false) {
    if (!this.grid) return;
    this.stopLoop();
    this.stopPhysicsLoop();
    const hadDisplacement = this.hasDisp;
    this.resetPointerState();
    if (hadDisplacement && this.usingWebGL && this.dispInterleaved.length > 0) {
      this.glRenderer.uploadDisplacements(this.dispInterleaved);
    }
    if (rebuild) {
      this.seed = (this.seed + 7919) >>> 0;
      this.buildParticles();
      if (this.usingWebGL) {
        this.uploadAllToWebGL();
      }
    }
    this.progress = 0;
    this.ambientClock = 0;
    this.isPlaying = true;
    this.stopMatrixLoop();
    // Anchor to the exact first requestAnimationFrame timestamp to avoid frame-0/1 drift
    this.playStartPerf = -1;
    this.playStartProgress = 0;
    this.ambientStartPerf = -1;
    this.callbacks.onFrameProgress?.(0);
    this.callbacks.onStateChange?.(0, true);
    this.drawCurrentState();
    this.startLoop();
  }

  pause() {
    if (!this.isPlaying) return;
    this.isPlaying = false;
    this.stopLoop();
    this.stopMatrixLoop();
    this.callbacks.onFrameProgress?.(this.progress);
    this.callbacks.onStateChange?.(this.progress, false);
    this.drawCurrentState();
  }

  resume() {
    if (!this.grid) return;
    if (this.progress >= 0.999) {
      this.replay();
      return;
    }
    this.stopPhysicsLoop();
    this.stopMatrixLoop();
    this.isPlaying = true;
    this.playStartPerf = -1;
    this.playStartProgress = this.progress;
    this.ambientStartPerf = -1;
    this.callbacks.onStateChange?.(this.progress, true);
    this.startLoop();
  }

  setProgress(value: number) {
    if (!this.grid) return;
    this.stopPhysicsLoop();
    const clamped = Math.max(0, Math.min(1, value));
    this.progress = clamped;
    if (this.isPlaying) {
      this.playStartPerf = -1;
      this.playStartProgress = clamped;
    }
    this.drawCurrentState();
    this.callbacks.onFrameProgress?.(clamped);
    if (clamped >= 1 && this.isPlaying) {
      this.isPlaying = false;
      this.stopLoop();
      this.callbacks.onStateChange?.(1, false);
      this.callbacks.onComplete?.();
    }
    this.syncMatrixLoop();
  }

  private buildColors() {
    if (!this.grid) return;
    const n = this.grid.activeCount;
    const floats = this.colorFloatRgb.length === n * 3 ? this.colorFloatRgb : new Float32Array(n * 3);
    const { colorMode, customColor } = this.config;
    const [cr, cg, cb] =
      colorMode === 'amber'
        ? [245, 168, 36]
        : colorMode === 'emerald'
          ? [34, 211, 102]
          : parseHexColor(customColor);
    const rArr = this.grid.activeR;
    const gArr = this.grid.activeG;
    const bArr = this.grid.activeB;
    const lumArr = this.grid.activeLum;

    for (let i = 0; i < n; i++) {
      let r: number;
      let g: number;
      let b: number;

      if (colorMode === 'original') {
        r = rArr[i];
        g = gArr[i];
        b = bArr[i];
      } else if (colorMode === 'monochrome') {
        const l = lumArr[i];
        r = l;
        g = l;
        b = l;
      } else if (colorMode === 'thermal') {
        [r, g, b] = sampleThermalRgb(lumArr[i] / 255);
      } else {
        const factor = Math.max(0.1, Math.min(1.18, (lumArr[i] / 255) * 1.08));
        r = Math.min(255, Math.round(cr * factor));
        g = Math.min(255, Math.round(cg * factor));
        b = Math.min(255, Math.round(cb * factor));
      }

      const o = i * 3;
      floats[o] = r / 255;
      floats[o + 1] = g / 255;
      floats[o + 2] = b / 255;
    }

    this.colorFloatRgb = floats;
    this.colorStylesDirty = true;
  }

  /** Lazily build Canvas 2D CSS rgb() strings only when Canvas 2D fallback or export actually runs */
  private ensureColorStyles(): string[] {
    const n = this.count;
    if (!this.colorStylesDirty && this.colorStyles.length === n) {
      return this.colorStyles;
    }
    const styles = new Array<string>(n);
    const floats = this.colorFloatRgb;
    for (let i = 0; i < n; i++) {
      const o = i * 3;
      styles[i] = `rgb(${Math.round(floats[o] * 255)},${Math.round(floats[o + 1] * 255)},${Math.round(floats[o + 2] * 255)})`;
    }
    this.colorStyles = styles;
    this.colorStylesDirty = false;
    return styles;
  }

  private ensureParticleCapacity(n: number) {
    if (this.particleCapacity === n) return;
    this.particleCapacity = n;
    this.startNormX = new Float32Array(n);
    this.startNormY = new Float32Array(n);
    this.ctrlNormX = new Float32Array(n);
    this.ctrlNormY = new Float32Array(n);
    this.targetNormX = new Float32Array(n);
    this.targetNormY = new Float32Array(n);
    this.delay = new Float32Array(n);
    this.travel = new Float32Array(n);
    this.phase = new Float32Array(n);
    this.driftAmp = new Float32Array(n);
    this.initialAlpha = new Float32Array(n);
    this.settleScaleStart = new Float32Array(n);
    this.scrambleSeed = new Uint8Array(n);
    this.dispInterleaved = new Float32Array(n * 2);
    this.velX = new Float32Array(n);
    this.velY = new Float32Array(n);
    this.glyphIdxArr = new Float32Array(n);
    this.charStrings = new Array<string>(n);
    this.stageStartPos = new Float32Array(n * 2);
    this.stageCtrlPos = new Float32Array(n * 2);
    this.stageTargetPos = new Float32Array(n * 2);
    this.stageTiming = new Float32Array(n * 4);
    this.stageMeta = new Float32Array(n * 4);
    this.sandState = new Uint8Array(n);
    this.sandOffX = new Float32Array(n);
    this.sandOffY = new Float32Array(n);
    this.sandTimer = new Float32Array(n);
    this.sandDelay = new Float32Array(n);
    this.sandMass = new Float32Array(n);
  }

  private buildParticles() {
    if (!this.grid) return;
    const grid = this.grid;
    const n = grid.activeCount;
    const ramp = grid.ramp;
    this.count = n;

    // Build compact unique glyph lookup table for GPU texture atlas
    const glyphMap = new Map<string, number>();
    const unique: string[] = [];
    for (const ch of ramp) {
      if (ch !== ' ' && !glyphMap.has(ch)) {
        glyphMap.set(ch, unique.length);
        unique.push(ch);
      }
    }
    if (unique.length === 0) {
      unique.push('@');
      glyphMap.set('@', 0);
    }
    this.uniqueGlyphs = unique;

    this.ensureParticleCapacity(n);
    this.dispInterleaved.fill(0);
    this.velX.fill(0);
    this.velY.fill(0);
    this.sandState.fill(0);
    this.sandTimer.fill(0);
    this.sandActiveCount = 0;
    this.hasDisp = false;

    const rng = createRng(this.seed);
    const cols = grid.cols;
    const rows = grid.rows;
    const style = this.config.animationStyle;

    // Populate physical sand grain mass from brightness + micro-jitter (bright dense glyphs = heavier sand)
    const lumSrc = grid.activeLum;
    const massArr = this.sandMass;
    for (let i = 0; i < n; i++) {
      massArr[i] = 0.65 + (lumSrc[i] / 255) * 0.55 + rng() * 0.25;
    }

    const hasCanvasBounds = this.displayW > 0 && this.displayH > 0;
    const layoutForSpawn = hasCanvasBounds ? this.getCachedLayout() : null;
    // Half-span in normalized image units from image center (0.5, 0.5) to the actual visible canvas edges
    const edgeHalfX = layoutForSpawn
      ? Math.max(0.62, (this.displayW * 0.5) / Math.max(1, layoutForSpawn.drawW))
      : 1.15;
    const edgeHalfY = layoutForSpawn
      ? Math.max(0.62, (this.displayH * 0.5) / Math.max(1, layoutForSpawn.drawH))
      : 0.95;

    for (let i = 0; i < n; i++) {
      const col = grid.activeCol[i];
      const row = grid.activeRow[i];
      const tx = (col + 0.5) / cols;
      const ty = (row + 0.5) / rows;
      const dxC = tx - 0.5;
      const dyC = ty - 0.5;
      const distCenter = Math.min(1, Math.hypot(dxC, dyC) / 0.72);
      const lumNorm = grid.activeLum[i] / 255;

      const ch = ramp[grid.activeCharIdx[i]] ?? unique[0];
      this.targetNormX[i] = tx;
      this.targetNormY[i] = ty;
      this.charStrings[i] = ch;
      this.glyphIdxArr[i] = glyphMap.get(ch) ?? 0;
      this.phase[i] = rng() * Math.PI * 2;
      this.scrambleSeed[i] = Math.floor(rng() * SCRAMBLE_GLYPHS.length);

      if (style === 'assembly') {
        // Project strictly past the rectangular canvas perimeter (including all 4 diagonal corners!)
        const angle = Math.atan2(dyC, dxC) + (rng() - 0.5) * 1.4;
        const dirX = Math.cos(angle);
        const dirY = Math.sin(angle);
        const rectScale = 1 / Math.max(0.001, Math.max(Math.abs(dirX), Math.abs(dirY)));
        const outsidePad = 1.08 + rng() * 0.55;
        const sx = 0.5 + dirX * rectScale * edgeHalfX * outsidePad;
        const sy = 0.5 + dirY * rectScale * edgeHalfY * outsidePad;

        // Wide sweeping curved Bezier arc for cinematic rushing motion
        const swirlDir = rng() > 0.42 ? 1 : -1;
        const perpX = -Math.sin(angle) * swirlDir;
        const perpY = Math.cos(angle) * swirlDir;
        const arc = 0.22 + rng() * 0.34;

        this.startNormX[i] = sx;
        this.startNormY[i] = sy;
        this.ctrlNormX[i] = (sx + tx) * 0.5 + perpX * arc;
        this.ctrlNormY[i] = (sy + ty) * 0.5 + perpY * arc;

        // Immediate action on frame 1: bright focal highlights and center stream in first
        const radialLead = distCenter * 0.14;
        const lumLead = (1 - lumNorm) * 0.13;
        this.delay[i] = 0.008 + Math.min(0.42, radialLead + lumLead + rng() * 0.16);
        this.travel[i] = 0.36 + rng() * 0.22;
        this.driftAmp[i] = 0.006 + rng() * 0.012;
        this.initialAlpha[i] = 0.72 + rng() * 0.28;
        this.settleScaleStart[i] = 1.32 + rng() * 0.58;
      } else if (style === 'scatter') {
        const sx = -0.3 + rng() * 1.6;
        const sy = -0.3 + rng() * 1.6;
        this.startNormX[i] = sx;
        this.startNormY[i] = sy;
        this.ctrlNormX[i] = (sx + tx) * 0.5 + (rng() - 0.5) * 0.16;
        this.ctrlNormY[i] = (sy + ty) * 0.5 + (rng() - 0.5) * 0.16;
        this.delay[i] = 0.03 + rng() * 0.4;
        this.travel[i] = 0.34 + rng() * 0.22;
        this.driftAmp[i] = 0.01 + rng() * 0.018;
        this.initialAlpha[i] = 0.28 + rng() * 0.6;
        this.settleScaleStart[i] = 1.2 + rng() * 0.34;
      } else {
        const wave = tx * 0.55 + ty * 0.45;
        const jitterX = (rng() - 0.5) * 0.1;
        const jitterY = -0.15 - rng() * 0.25;
        this.startNormX[i] = tx + jitterX;
        this.startNormY[i] = ty + jitterY;
        this.ctrlNormX[i] = tx + jitterX * 0.38;
        this.ctrlNormY[i] = ty + jitterY * 0.5;
        this.delay[i] = 0.02 + wave * 0.42 + rng() * 0.11;
        this.travel[i] = 0.28 + rng() * 0.18;
        this.driftAmp[i] = 0.004 + rng() * 0.009;
        this.initialAlpha[i] = 0.0;
        this.settleScaleStart[i] = 0.72 + rng() * 0.18;
      }
    }
  }

  private uploadAllToWebGL() {
    if (!this.usingWebGL || this.count === 0) return;
    const n = this.count;
    const startPos = this.stageStartPos;
    const ctrlPos = this.stageCtrlPos;
    const targetPos = this.stageTargetPos;
    const timing = this.stageTiming;
    const meta = this.stageMeta;

    for (let i = 0; i < n; i++) {
      const i2 = i * 2;
      const i4 = i * 4;
      startPos[i2] = this.startNormX[i];
      startPos[i2 + 1] = this.startNormY[i];
      ctrlPos[i2] = this.ctrlNormX[i];
      ctrlPos[i2 + 1] = this.ctrlNormY[i];
      targetPos[i2] = this.targetNormX[i];
      targetPos[i2 + 1] = this.targetNormY[i];

      timing[i4] = this.delay[i];
      timing[i4 + 1] = this.travel[i];
      timing[i4 + 2] = this.phase[i];
      timing[i4 + 3] = this.driftAmp[i];

      meta[i4] = this.initialAlpha[i];
      meta[i4 + 1] = this.settleScaleStart[i];
      meta[i4 + 2] = this.glyphIdxArr[i];
      meta[i4 + 3] = 0;
    }

    this.glRenderer.uploadParticles(
      {
        count: n,
        startPos,
        ctrlPos,
        targetPos,
        timing,
        meta,
        colors: this.colorFloatRgb,
        glyphs: this.uniqueGlyphs,
      },
      this.dispInterleaved
    );
  }

  private startLoop() {
    if (this.rafId !== null) return;
    const tick = (now: number) => {
      if (!this.isPlaying) {
        this.rafId = null;
        return;
      }

      if (this.playStartPerf < 0) {
        this.playStartPerf = now;
      }
      if (this.ambientStartPerf < 0) {
        this.ambientStartPerf = now - this.ambientClock * 1000;
      }

      // Exact wall-clock timing anchored to rAF vsync: zero drift at 60/90/120/144/240 Hz
      const duration = SPEED_DURATION_MS[this.config.speed];
      const elapsed = Math.max(0, now - this.playStartPerf);
      this.progress = Math.min(1, this.playStartProgress + elapsed / duration);
      this.ambientClock = Math.max(0, (now - this.ambientStartPerf) * 0.001);

      this.drawCurrentState();
      // Direct DOM update (zero React re-renders during 120 Hz playback!)
      this.callbacks.onFrameProgress?.(this.progress);

      if (this.progress >= 1) {
        this.isPlaying = false;
        this.rafId = null;
        this.callbacks.onStateChange?.(1, false);
        this.callbacks.onComplete?.();
        this.syncMatrixLoop();
        return;
      }

      this.rafId = requestAnimationFrame(tick);
    };
    this.rafId = requestAnimationFrame(tick);
  }

  private stopLoop() {
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
  }

  private syncMatrixLoop() {
    const shouldRun =
      this.config.matrixMode &&
      Boolean(this.grid) &&
      Boolean(this.canvas) &&
      !this.isPlaying &&
      this.progress >= 0.999 &&
      this.physicsRafId === null &&
      !(typeof document !== 'undefined' && document.hidden);
    if (shouldRun) {
      this.startMatrixLoop();
    } else {
      this.stopMatrixLoop();
    }
  }

  private startMatrixLoop() {
    if (this.matrixRafId !== null) return;
    this.matrixLastPerf = -1;
    const tick = (now: number) => {
      if (
        !this.config.matrixMode ||
        !this.grid ||
        !this.canvas ||
        this.isPlaying ||
        this.progress < 0.999 ||
        this.physicsRafId !== null ||
        (typeof document !== 'undefined' && document.hidden)
      ) {
        this.matrixRafId = null;
        this.matrixLastPerf = -1;
        return;
      }
      if (this.matrixLastPerf < 0) {
        this.matrixLastPerf = now;
      } else {
        const dtSec = Math.min(0.05, Math.max(0, (now - this.matrixLastPerf) * 0.001));
        this.matrixLastPerf = now;
        this.ambientClock += dtSec;
      }
      this.drawCurrentState();
      this.matrixRafId = requestAnimationFrame(tick);
    };
    this.matrixRafId = requestAnimationFrame(tick);
  }

  private stopMatrixLoop() {
    if (this.matrixRafId !== null) {
      cancelAnimationFrame(this.matrixRafId);
      this.matrixRafId = null;
      this.matrixLastPerf = -1;
    }
  }

  private getMatrixRainColor(): [number, number, number] {
    const { colorMode, customColor } = this.config;
    if (colorMode === 'amber') return [245 / 255, 168 / 255, 36 / 255];
    if (colorMode === 'custom') {
      const [r, g, b] = parseHexColor(customColor);
      return [r / 255, g / 255, b / 255];
    }
    if (colorMode === 'monochrome') return [0.78, 0.88, 0.82];
    if (colorMode === 'thermal') return [250 / 255, 134 / 255, 24 / 255];
    // Classic neon Matrix phosphor green for Emerald & Original
    return [34 / 255, 232 / 255, 106 / 255];
  }

  /** dt-normalized 120 Hz spring physics loop executing in one single WebGL bufferSubData + draw call */
  private startPhysicsLoop() {
    if (this.physicsRafId !== null) return;
    this.stopMatrixLoop();
    let lastTime = performance.now();
    let smoothedDt = 8.333;

    const step = (now: number) => {
      if (!this.grid || !this.canvas || this.isPlaying || this.progress < 0.999) {
        this.physicsRafId = null;
        this.syncMatrixLoop();
        return;
      }
      const mode = this.config.cursorMode;
      if (mode === 'off' || mode === 'spotlight') {
        this.physicsRafId = null;
        this.syncMatrixLoop();
        return;
      }

      const rawDt = Math.max(0.5, Math.min(33, now - lastTime));
      lastTime = now;
      smoothedDt = smoothedDt * 0.7 + rawDt * 0.3;
      const dtFactor = smoothedDt / 8.333;
      if (this.config.matrixMode) {
        this.ambientClock += rawDt * 0.001;
      }

      const layout = this.getCachedLayout();
      if (!layout) {
        this.physicsRafId = null;
        return;
      }
      const { drawX, drawY, drawW, drawH } = layout;
      const n = this.count;
      const txArr = this.targetNormX;
      const tyArr = this.targetNormY;
      const disp = this.dispInterleaved;
      const vxArr = this.velX;
      const vyArr = this.velY;

      const minDim = Math.min(this.displayW, this.displayH);
      const radius =
        mode === 'attract'
          ? minDim * 0.27
          : mode === 'magnetic'
            ? minDim * 0.25
            : minDim * 0.22;
      const radiusSq = radius * radius;
      const invRadius = 1 / Math.max(1, radius);
      const active = this.pointerActive;
      const px = this.pointerX;
      const py = this.pointerY;

      const pvx = this.pointerVx;
      const pvy = this.pointerVy;
      const vDecay = Math.pow(0.84, dtFactor);
      this.pointerVx *= vDecay;
      this.pointerVy *= vDecay;

      // Update expanding ripples and precompute squared bounds outside the particle loop
      const ripples = this.ripples;
      const rCountStart = ripples.length;
      if (mode === 'ripple' && rCountStart > 0) {
        const sDecay = Math.pow(0.968, dtFactor);
        for (let r = rCountStart - 1; r >= 0; r--) {
          const w = ripples[r];
          w.radius += w.speed * dtFactor;
          w.strength *= sDecay;
          if (w.radius > w.maxRadius || w.strength < 0.22) {
            ripples.splice(r, 1);
          }
        }
      }

      const rCount = mode === 'ripple' ? Math.min(8, ripples.length) : 0;
      const hasRipples = rCount > 0;
      const rInnerSq = this.rInnerSq;
      const rOuterSq = this.rOuterSq;
      const rInvBand = this.rInvBand;
      const rStrengthScaled = this.rStrengthScaled;
      if (hasRipples) {
        for (let r = 0; r < rCount; r++) {
          const w = ripples[r];
          const inner = Math.max(0, w.radius - w.band);
          const outer = w.radius + w.band;
          rInnerSq[r] = inner * inner;
          rOuterSq[r] = outer * outer;
          rInvBand[r] = 1 / w.band;
          rStrengthScaled[r] = w.strength * 0.24 * dtFactor;
        }
      }

      const springK =
        (mode === 'scatter'
          ? 0.024
          : mode === 'magnetic'
            ? 0.032
            : mode === 'ripple'
              ? 0.048
              : mode === 'drag'
                ? 0.052
                : 0.042) * dtFactor;
      const damping = Math.pow(
        mode === 'scatter'
          ? 0.922
          : mode === 'attract'
            ? 0.87
            : mode === 'magnetic'
              ? 0.885
              : mode === 'drag'
                ? 0.855
                : 0.895,
        dtFactor
      );
      const dragging = mode === 'drag' && this.isDraggingGlyphs && this.grabCount > 0;
      const impulse = (mode === 'attract' && this.pointerDown ? 11.2 : 7.8) * dtFactor;
      let maxMotion = 0;
      let maxVel = 0;

      if (mode === 'drag') {
        // Enhanced Sand & Dust Physics: mass-sorted grains, teardrop funneling inside the palm,
        // continuous pouring/spilling trail, brush plowing wake, wind curl turbulence,
        // soft floor bounce + scatter roll, and staggered dust-last reassembly
        const dtSec = rawDt * 0.001;
        const speedMag = Math.hypot(pvx, pvy);
        const state = this.sandState;
        const offX = this.sandOffX;
        const offY = this.sandOffY;
        const timer = this.sandTimer;
        const delay = this.sandDelay;
        const massArr = this.sandMass;
        const phases = this.phase;
        const seeds = this.scrambleSeed;

        const baseGravity = 0.27 * dtFactor;
        const floorY = this.displayH - 6;
        const tTime = now * 0.0024;
        const carryDamp = Math.pow(0.75, dtFactor);
        const brushR = Math.max(30, minDim * 0.088);
        const brushRSq = brushR * brushR;
        const canBrush = active && this.pointerDown && speedMag > 1.4;
        const spillChanceBase = (0.006 + Math.min(0.06, speedMag * 0.0028)) * dtFactor;
        const maxPalmDist = minDim * 0.14;

        let activeSand = 0;
        let heldCount = 0;

        for (let i = 0; i < n; i++) {
          const st = state[i];
          const i2 = i * 2;
          let dx = disp[i2];
          let dy = disp[i2 + 1];
          let vx = vxArr[i];
          let vy = vyArr[i];
          const homeX = drawX + txArr[i] * drawW;
          const homeY = drawY + tyArr[i] * drawH;

          if (st === 0) {
            // Single-pass continuous plowing wake: brushing fast across fresh sand knocks grains loose!
            if (canBrush) {
              const rx = homeX + dx - px;
              const ry = homeY + dy - py;
              const dSq = rx * rx + ry * ry;
              if (dSq < brushRSq) {
                const dist = Math.sqrt(dSq);
                const jitter = 0.72 + (seeds[i] / 14) * 0.5;
                if (dist < brushR * jitter) {
                  const mass = massArr[i];
                  const randFrac = (Math.sin(phases[i] * 8.1 + tTime * 3.0) + 1) * 0.5;
                  state[i] = 2;
                  timer[i] = 0;
                  delay[i] = 0.22 + randFrac * 0.28 + (1.45 - mass) * 0.24;
                  const invD = dist > 1 ? 1 / dist : 0;
                  const scatterMag = (0.9 + randFrac * 2.1) / mass;
                  vx += pvx * (0.24 + randFrac * 0.24) + rx * invD * scatterMag;
                  vy += pvy * (0.18 + randFrac * 0.2) + ry * invD * scatterMag * 0.6 + 0.5;
                  vxArr[i] = vx;
                  vyArr[i] = vy;
                  disp[i2] = dx;
                  disp[i2 + 1] = dy;
                  activeSand++;
                  continue;
                }
              }
            }

            if (Math.abs(dx) + Math.abs(dy) + Math.abs(vx) + Math.abs(vy) > 0.08) {
              vx = (vx - dx * 0.085 * dtFactor) * Math.pow(0.76, dtFactor);
              vy = (vy - dy * 0.085 * dtFactor) * Math.pow(0.76, dtFactor);
              dx += vx * dtFactor;
              dy += vy * dtFactor;
              vxArr[i] = vx;
              vyArr[i] = vy;
              disp[i2] = dx;
              disp[i2 + 1] = dy;
              const vel = Math.abs(vx) + Math.abs(vy);
              const energy = Math.abs(dx) + Math.abs(dy) + vel;
              if (vel > maxVel) maxVel = vel;
              if (energy > maxMotion) maxMotion = energy;
              activeSand++;
            } else if (dx !== 0 || dy !== 0 || vx !== 0 || vy !== 0) {
              disp[i2] = 0;
              disp[i2 + 1] = 0;
              vxArr[i] = 0;
              vyArr[i] = 0;
            }
            continue;
          }

          const mass = massArr[i];
          const invMass = 1 / mass;
          const phase = phases[i];

          if (st === 1 && dragging) {
            // Natural hourglass funneling: heavy sand sinks down toward center tip and leaks steadily out!
            const ox = offX[i];
            const oy = offY[i];
            offX[i] = ox * (1 - 0.01 * dtFactor * Math.min(2, mass));
            offY[i] = oy + (0.14 + mass * 0.24) * dtFactor;

            const offAbs = Math.abs(ox) + Math.abs(oy);
            const isBottomTip = oy > 18 && Math.abs(ox) < 28;
            const spillRoll = (Math.sin(tTime * 19.0 + phase * 6.3 + i * 0.17) + 1) * 0.5;
            const leakProb = isBottomTip ? spillChanceBase * 2.1 : spillChanceBase;

            if (offAbs > maxPalmDist || spillRoll < leakProb) {
              state[i] = 2;
              timer[i] = 0;
              vx += pvx * (0.16 + invMass * 0.12) + (spillRoll - 0.5) * 1.4;
              vy += pvy * (0.12 + invMass * 0.08) + 0.65 * mass;
            } else {
              // Loose granular jostle inside the palm pile
              const jostleX = Math.sin(tTime * 4.5 + phase) * 0.08 * invMass * dtFactor;
              const jostleY = Math.cos(tTime * 3.8 + phase * 1.3) * 0.05 * dtFactor;
              const targetX = px + offX[i];
              const targetY = py + offY[i];
              const followK = (0.11 + mass * 0.09) * dtFactor;
              vx = (vx + (targetX - (homeX + dx)) * followK + jostleX) * carryDamp;
              vy = (vy + (targetY - (homeY + dy)) * followK + jostleY) * carryDamp;
              dx += vx * dtFactor;
              dy += vy * dtFactor;
              heldCount++;
            }
          } else {
            // Spilled / poured / brushed airborne sand grain
            const tFall = timer[i] + dtSec;
            timer[i] = tFall;
            const dly = delay[i];
            const curX = homeX + dx;
            const curY = homeY + dy;

            if (tFall < dly) {
              // Phase 1: dual-frequency wind curl turbulence + mass-weighted gravity + floor bounce/roll
              const curlX =
                Math.sin(curY * 0.014 + tTime * 1.8 + phase) * 0.14 +
                Math.cos(curX * 0.012 - tTime * 1.2) * 0.06;
              const curlY = Math.sin(curX * 0.016 + tTime * 1.5 + phase) * 0.035;
              const dragBase = 0.968 - invMass * 0.042; // fine dust feels much stronger air resistance
              const airDrag = Math.pow(Math.max(0.88, Math.min(0.97, dragBase)), dtFactor);

              vx = (vx + curlX * invMass * dtFactor) * airDrag;
              vy = (vy + (baseGravity * (0.58 + mass * 0.56) + curlY * invMass) * dtFactor) * airDrag;
              dx += vx * dtFactor;
              dy += vy * dtFactor;

              // Realistic soft floor collision with bounce restitution, friction & scatter roll
              const nextY = homeY + dy;
              if (nextY > floorY) {
                dy = floorY - homeY;
                if (vy > 0.8) {
                  const restitution = 0.18 + (seeds[i] / 14) * 0.18;
                  vy = -vy * restitution;
                  const scatter = (Math.sin(phase * 9.7 + i) * 0.9 + pvx * 0.08) * invMass;
                  vx = vx * 0.72 + scatter;
                } else {
                  vy = 0;
                  vx *= Math.pow(0.76, dtFactor);
                }
              }

              // Soft side wall bounce so sand stays inside the viewport canvas
              const nextX = homeX + dx;
              if (nextX < 4) {
                dx = 4 - homeX;
                vx = Math.abs(vx) * 0.35;
              } else if (nextX > this.displayW - 4) {
                dx = this.displayW - 4 - homeX;
                vx = -Math.abs(vx) * 0.35;
              }
            } else {
              // Phase 2: smooth wind-carried breeze back home (zero rubbery bounce; dust trails heavy grains)
              const rampIn = Math.min(1, (tFall - dly) / 0.52);
              const homePull = (0.038 + rampIn * 0.082 * (0.8 + mass * 0.2)) * dtFactor;
              const settleDamp = Math.pow(0.855 - rampIn * 0.065, dtFactor);
              const breeze = (1 - rampIn) * Math.sin(tTime * 3.2 + phase + curY * 0.015) * 0.12 * invMass * dtFactor;
              vx = (vx - dx * homePull + breeze) * settleDamp;
              vy = (vy - dy * homePull) * settleDamp;
              dx += vx * dtFactor;
              dy += vy * dtFactor;

              if (Math.abs(dx) + Math.abs(dy) < 0.28 && Math.abs(vx) + Math.abs(vy) < 0.18) {
                state[i] = 0;
                timer[i] = 0;
                disp[i2] = 0;
                disp[i2 + 1] = 0;
                vxArr[i] = 0;
                vyArr[i] = 0;
                continue;
              }
            }
          }

          vxArr[i] = vx;
          vyArr[i] = vy;
          disp[i2] = dx;
          disp[i2 + 1] = dy;

          const vel = Math.abs(vx) + Math.abs(vy);
          const energy = Math.abs(dx) + Math.abs(dy) + vel;
          if (vel > maxVel) maxVel = vel;
          if (energy > maxMotion) maxMotion = energy;
          activeSand++;
        }

        this.sandActiveCount = activeSand;
        this.grabCount = heldCount;
        if (heldCount === 0 && dragging) {
          this.isDraggingGlyphs = false;
        }
      } else {
        for (let i = 0; i < n; i++) {
          const i2 = i * 2;
          const homeX = drawX + txArr[i] * drawW;
          const homeY = drawY + tyArr[i] * drawH;

          if (active && mode !== 'ripple') {
            const rx = homeX + disp[i2] - px;
            const ry = homeY + disp[i2 + 1] - py;
            const dSq = rx * rx + ry * ry;
            if (dSq < radiusSq && dSq > 0.5) {
              const dist = Math.sqrt(dSq);
              const falloff = 1 - dist * invRadius;
              const invDist = 1 / dist;
              const nx = rx * invDist;
              const ny = ry * invDist;

              if (mode === 'repel') {
                const force = falloff * falloff * impulse;
                vxArr[i] += nx * force;
                vyArr[i] += ny * force;
              } else if (mode === 'swirl') {
                const force = falloff * falloff * impulse;
                vxArr[i] += -ny * force * 1.15 + nx * force * 0.3;
                vyArr[i] += nx * force * 1.15 + ny * force * 0.3;
              } else if (mode === 'attract') {
                const coreFade = dist < 18 ? (dist / 18) * 0.35 : 1;
                const pull = falloff * (0.45 + 0.55 * falloff) * impulse * 0.85 * coreFade;
                vxArr[i] += -nx * pull - ny * pull * 0.16;
                vyArr[i] += -ny * pull + nx * pull * 0.16;
              } else if (mode === 'magnetic') {
                const weight = falloff * falloff;
                const drag = weight * 0.42 * dtFactor;
                const align = weight * 1.95 * dtFactor;
                vxArr[i] += pvx * drag - nx * align;
                vyArr[i] += pvy * drag - ny * align;
              } else if (mode === 'scatter') {
                const breeze = falloff * falloff * 1.8 * dtFactor;
                vxArr[i] += nx * breeze;
                vyArr[i] += ny * breeze;
              }
            }
          }

          if (hasRipples) {
            for (let r = 0; r < rCount; r++) {
              const w = ripples[r];
              const rx = homeX - w.x;
              const ry = homeY - w.y;
              const dSq = rx * rx + ry * ry;
              if (dSq >= rInnerSq[r] && dSq <= rOuterSq[r] && dSq > 1) {
                const dist = Math.sqrt(dSq);
                const delta = dist - w.radius;
                const invB = rInvBand[r];
                const norm = 1 - Math.abs(delta) * invB;
                const crest = Math.cos(delta * invB * 1.5707963);
                const waveForce = (crest * norm * rStrengthScaled[r]) / dist;
                vxArr[i] += rx * waveForce;
                vyArr[i] += ry * waveForce;
              }
            }
          }

          let vx = (vxArr[i] - disp[i2] * springK) * damping;
          let vy = (vyArr[i] - disp[i2 + 1] * springK) * damping;
          const dx = disp[i2] + vx * dtFactor;
          const dy = disp[i2 + 1] + vy * dtFactor;
          vxArr[i] = vx;
          vyArr[i] = vy;
          disp[i2] = dx;
          disp[i2 + 1] = dy;

          const vel = Math.abs(vx) + Math.abs(vy);
          const energy = Math.abs(dx) + Math.abs(dy) + vel;
          if (vel > maxVel) maxVel = vel;
          if (energy > maxMotion) maxMotion = energy;
        }
      }

      const noContinuousForce =
        !active ||
        mode === 'ripple' ||
        (mode === 'scatter' && !this.pointerDown) ||
        (mode === 'drag' && !dragging);

      if (
        maxMotion < 0.14 &&
        noContinuousForce &&
        !hasRipples &&
        (mode !== 'drag' || this.sandActiveCount === 0)
      ) {
        disp.fill(0);
        vxArr.fill(0);
        vyArr.fill(0);
        if (this.sandState.length > 0) this.sandState.fill(0);
        if (this.sandTimer.length > 0) this.sandTimer.fill(0);
        this.sandActiveCount = 0;
        this.hasDisp = false;
        if (this.usingWebGL) {
          this.glRenderer.uploadDisplacements(disp);
        }
        this.physicsRafId = null;
        this.syncMatrixLoop();
        this.drawCurrentState();
        return;
      }

      // Stop burning CPU/GPU at 120 Hz once pointer stops moving and particles reach static equilibrium
      const pointerIdleMs = now - this.lastPointerMovePerf;
      if (
        !hasRipples &&
        !this.pointerDown &&
        mode !== 'drag' &&
        pointerIdleMs > 320 &&
        maxVel < 0.06 &&
        Math.abs(this.pointerVx) + Math.abs(this.pointerVy) < 0.1
      ) {
        this.hasDisp = maxMotion >= 0.14;
        if (this.usingWebGL) {
          this.glRenderer.uploadDisplacements(disp);
        }
        this.physicsRafId = null;
        this.syncMatrixLoop();
        this.drawCurrentState();
        return;
      }

      this.hasDisp = maxMotion >= 0.14;
      if (this.usingWebGL) {
        this.glRenderer.uploadDisplacements(disp);
      }
      this.drawCurrentState();
      this.physicsRafId = requestAnimationFrame(step);
    };
    this.physicsRafId = requestAnimationFrame(step);
  }

  private getCachedLayout(): LayoutMetrics | null {
    if (!this.grid || this.displayW <= 0 || this.displayH <= 0) return null;
    const key = `${this.grid.cols}x${this.grid.rows}|${this.grid.aspectRatio.toFixed(4)}|${this.displayW}x${this.displayH}|${this.config.charSize}`;
    if (!this.cachedLayout || this.cachedLayoutKey !== key) {
      this.cachedLayoutKey = key;
      this.cachedLayout = computeAsciiLayout(
        this.grid,
        this.displayW,
        this.displayH,
        this.config.charSize,
        STAGE_PADDING
      );
    }
    return this.cachedLayout;
  }

  private stopPhysicsLoop() {
    if (this.physicsRafId !== null) {
      cancelAnimationFrame(this.physicsRafId);
      this.physicsRafId = null;
    }
  }

  private drawCurrentState() {
    if (!this.canvas || this.displayW <= 0 || this.displayH <= 0) return;

    if (this.usingWebGL) {
      const layout = this.getCachedLayout();
      if (!layout || this.count === 0) {
        this.glRenderer.clear(this.config.background);
        return;
      }
      // Match crisp 128x128 TEXTURE_2D_ARRAY slice hosting 100px bold glyph while covering full cell with zero seams
      const glyphSize = layout.fontSize * (128 / 100);
      const spriteW = Math.max(layout.cellW + 1.0, glyphSize);
      const spriteH = Math.max(layout.cellH + 1.0, glyphSize);

      this.glRenderer.render({
        width: this.displayW,
        height: this.displayH,
        dpr: this.dpr,
        drawX: layout.drawX,
        drawY: layout.drawY,
        drawW: layout.drawW,
        drawH: layout.drawH,
        spriteW,
        spriteH,
        glyphSize,
        cellW: layout.cellW,
        cellH: layout.cellH,
        progress: this.progress,
        ambientTime: this.ambientClock,
        style: this.config.animationStyle,
        background: this.config.background,
        charSize: this.config.charSize,
        glow: this.config.glow,
        scanlines: this.config.scanlines,
        matrixMode: this.config.matrixMode,
        gridCols: this.grid?.cols ?? 1,
        gridRows: this.grid?.rows ?? 1,
        rainColor: this.getMatrixRainColor(),
      });
      return;
    }

    // Canvas 2D fallback (only if WebGL2 is completely unavailable)
    const ctx = this.ctx2d;
    if (!ctx) return;
    ctx.save();
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    if (!this.grid) {
      const bg = getBackgroundFill(this.config.background);
      if (bg) {
        ctx.fillStyle = bg;
        ctx.fillRect(0, 0, this.displayW, this.displayH);
      } else {
        ctx.clearRect(0, 0, this.displayW, this.displayH);
      }
      ctx.restore();
      return;
    }
    this.renderFrameToContext(ctx, this.displayW, this.displayH, this.progress, {
      background: this.config.background,
      charSize: this.config.charSize,
      paddingFraction: STAGE_PADDING,
      ambientTime: this.ambientClock,
      includeDisplacement: true,
    });
    ctx.restore();
  }

  private applyFinishingEffects(
    ctx: CanvasRenderingContext2D,
    width: number,
    height: number,
    glowAmount: number,
    scanlines: boolean
  ) {
    if (glowAmount > 0 && ctx.canvas.width > 0 && ctx.canvas.height > 0) {
      const gw = Math.max(48, Math.round(width * 0.2));
      const gh = Math.max(48, Math.round(height * 0.2));
      if (!this.glowCanvas) {
        this.glowCanvas = document.createElement('canvas');
      }
      if (this.glowCanvas.width !== gw || this.glowCanvas.height !== gh) {
        this.glowCanvas.width = gw;
        this.glowCanvas.height = gh;
        this.glowCtx = this.glowCanvas.getContext('2d');
      }
      const gCtx = this.glowCtx;
      if (gCtx) {
        gCtx.clearRect(0, 0, gw, gh);
        gCtx.filter = 'blur(4px)';
        gCtx.drawImage(ctx.canvas, 0, 0, gw, gh);
        gCtx.filter = 'none';

        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        ctx.globalAlpha = (glowAmount / 100) * 0.42;
        ctx.drawImage(this.glowCanvas, 0, 0, width, height);
        ctx.restore();
      }
    }

    if (scanlines) {
      ctx.save();
      ctx.globalCompositeOperation = 'source-over';
      ctx.fillStyle = 'rgba(0, 0, 0, 0.22)';
      const step = Math.max(3, Math.round(height / 190));
      for (let y = 0; y < height; y += step) {
        ctx.fillRect(0, y, width, 1);
      }
      ctx.restore();
    }
  }

  /** High-precision Canvas 2D renderer shared by PNG, Split Poster, WebM, and MP4 exports */
  renderFrameToContext(
    ctx: CanvasRenderingContext2D,
    width: number,
    height: number,
    progress: number,
    opts?: {
      background?: BackgroundMode;
      forceOpaqueBackground?: string;
      charSize?: CharacterSize;
      paddingFraction?: number;
      ambientTime?: number;
      skipScramble?: boolean;
      skipEffects?: boolean;
      includeDisplacement?: boolean;
    }
  ) {
    if (!this.grid) return;

    const bgMode = opts?.background ?? this.config.background;
    const bgFill = opts?.forceOpaqueBackground ?? getBackgroundFill(bgMode);
    const charSize = opts?.charSize ?? this.config.charSize;
    const paddingFraction = opts?.paddingFraction ?? 0.04;
    const ambientTime = opts?.ambientTime ?? progress * 4.5;

    if (bgFill) {
      ctx.globalAlpha = 1;
      ctx.fillStyle = bgFill;
      ctx.fillRect(0, 0, width, height);
    } else {
      ctx.clearRect(0, 0, width, height);
    }

    const layout = computeAsciiLayout(this.grid, width, height, charSize, paddingFraction);
    const { drawX, drawY, drawW, drawH, fontString } = layout;

    ctx.font = fontString;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    const n = this.count;
    const style = this.config.animationStyle;
    const sxArr = this.startNormX;
    const syArr = this.startNormY;
    const cxArr = this.ctrlNormX;
    const cyArr = this.ctrlNormY;
    const txArr = this.targetNormX;
    const tyArr = this.targetNormY;
    const delayArr = this.delay;
    const travelArr = this.travel;
    const phaseArr = this.phase;
    const driftArr = this.driftAmp;
    const initAlphaArr = this.initialAlpha;
    const scrambleArr = this.scrambleSeed;
    const chars = this.charStrings;
    const colors = this.ensureColorStyles();
    const disp = opts?.includeDisplacement ? this.dispInterleaved : null;

    const isMatrix = this.config.matrixMode;
    const matrixGlyphs = isMatrix && this.uniqueGlyphs.length > 0 ? this.uniqueGlyphs : null;
    const matrixCols = this.grid.cols;
    const matrixRows = this.grid.rows;
    const rainRgb = isMatrix ? this.getMatrixRainColor() : null;
    const rainR = rainRgb ? Math.round(rainRgb[0] * 255) : 34;
    const rainG = rainRgb ? Math.round(rainRgb[1] * 255) : 232;
    const rainB = rainRgb ? Math.round(rainRgb[2] * 255) : 106;

    const hashFrac = (v: number) => {
      const s = Math.sin(v * 127.1 + 311.7) * 43758.5453123;
      return s - Math.floor(s);
    };

    // Sparse, quiet atmospheric Matrix digital rain behind portrait on opaque exports
    if (isMatrix && bgFill && matrixGlyphs) {
      const bgCellH = Math.max(9, Math.min(20, Math.round(layout.cellH * 1.25)));
      const bgCellW = Math.max(7, Math.round(bgCellH * 0.68));
      const bgCols = Math.ceil(width / bgCellW);
      const bgRows = Math.ceil(height / bgCellH);
      const bgMaxIdx = Math.max(1, matrixGlyphs.length - 4);
      ctx.save();
      ctx.font = `700 ${Math.round(bgCellH * 0.78)}px "JetBrains Mono", ui-monospace, SFMono-Regular, Menlo, monospace`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      for (let c = 0; c < bgCols; c++) {
        const s1 = hashFrac(c * 1.73 + 3.1);
        const s2 = hashFrac(c * 3.19 + 19.7);
        if (s2 < 0.42) continue;
        const speed = 2.1 + s1 * 4.4;
        const len = 7 + s2 * 14;
        const cycle = bgRows + len + 14 + hashFrac(c * 5.7) * 24;
        const head = ((ambientTime * speed + s1 * cycle) % cycle) - 3;
        const cx = (c + 0.5) * bgCellW;
        const startR = Math.max(0, Math.floor(head - len * 2.2));
        const endR = Math.min(bgRows - 1, Math.ceil(head + 1.4));
        for (let r = startR; r <= endR; r++) {
          const dist = head - r;
          const headGlow = dist >= -1.15 && dist <= 1.15 ? 1 - Math.abs(dist) / 1.15 : 0;
          const trail = dist >= 0 ? Math.exp(-dist / Math.max(1, len * 0.50)) : 0;
          const rain = Math.max(headGlow, trail);
          if (rain < 0.08) continue;
          const tick = Math.floor(ambientTime * (1.5 + headGlow * 5.5) + hashFrac(c * 13.7 + r * 29.3) * 13);
          const ch = matrixGlyphs[Math.floor(hashFrac(c * 1.3 + r * 7.9 + tick * 2.71) * bgMaxIdx)];
          ctx.globalAlpha = Math.min(1, rain * (0.12 + headGlow * 0.24));
          if (headGlow > 0.45) {
            ctx.fillStyle = `rgb(${Math.min(255, Math.round(rainR * 0.5 + 140))},${Math.min(255, Math.round(rainG * 0.5 + 188))},${Math.min(255, Math.round(rainB * 0.5 + 158))})`;
          } else {
            ctx.fillStyle = `rgb(${Math.round(rainR * 0.80)},${Math.round(rainG * 0.80)},${Math.round(rainB * 0.80)})`;
          }
          ctx.fillText(ch, cx, (r + 0.5) * bgCellH);
        }
      }
      ctx.restore();
      ctx.font = fontString;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
    }

    if (progress >= 0.999) {
      const { cellW, cellH } = layout;
      if (bgFill) {
        // Balanced cell backing keeps Matrix portraits crisp and recognizable
        ctx.globalAlpha = isMatrix ? 0.30 : bgMode === 'dark-grey' ? 0.34 : 0.42;
        const halfW = cellW * 0.5 + 0.25;
        const halfH = cellH * 0.5 + 0.25;
        const rectW = cellW + 0.5;
        const rectH = cellH + 0.5;
        for (let i = 0; i < n; i++) {
          const dx = disp ? disp[i * 2] : 0;
          const dy = disp ? disp[i * 2 + 1] : 0;
          if (Math.abs(dx) + Math.abs(dy) > 2) continue;
          ctx.fillStyle = colors[i];
          ctx.fillRect(drawX + txArr[i] * drawW - halfW, drawY + tyArr[i] * drawH - halfH, rectW, rectH);
        }
      }
      ctx.globalAlpha = 1;
      const colorFloats = isMatrix ? this.colorFloatRgb : null;
      const swapCount = matrixGlyphs ? Math.max(1, matrixGlyphs.length - 4) : 1;
      for (let i = 0; i < n; i++) {
        const dx = disp ? disp[i * 2] : 0;
        const dy = disp ? disp[i * 2 + 1] : 0;
        let ch = chars[i];
        if (isMatrix && colorFloats && matrixGlyphs) {
          const col = Math.floor(txArr[i] * matrixCols);
          const row = Math.floor(tyArr[i] * matrixRows);
          const s1 = hashFrac(col * 1.37 + 11.7);
          const s2 = hashFrac(col * 2.91 + 47.3);
          const activeCol = s2 >= 0.12;
          const speed = 3.2 + s1 * 5.8;
          const trailLen = 9 + s2 * 16;
          const cycle = matrixRows + trailLen + 14 + hashFrac(col * 5.1) * 22;
          const head = ((ambientTime * speed + s1 * cycle) % cycle) - 4;
          const dist = head - row;
          const headGlow = activeCol && dist >= -1.35 && dist <= 1.35 ? 1 - Math.abs(dist) / 1.35 : 0;
          const trail = activeCol && dist >= 0 ? Math.exp(-dist / Math.max(1, trailLen * 0.55)) : 0;
          if (headGlow > 0.35) {
            const tick = Math.floor(ambientTime * 7.5 + hashFrac(col * 13.7 + row * 29.3) * 17);
            ch = matrixGlyphs[Math.floor(hashFrac(col * 1.7 + row * 3.1 + tick * 2.91) * swapCount)];
          }
          const o = i * 3;
          const energy = 0.96 + trail * 0.42 + headGlow * 0.58;
          const lr = Math.min(255, Math.round(colorFloats[o] * 255 * energy));
          const lg = Math.min(255, Math.round(colorFloats[o + 1] * 255 * energy));
          const lb = Math.min(255, Math.round(colorFloats[o + 2] * 255 * energy));
          if (headGlow > 0.08) {
            const blend = headGlow * 0.62;
            const hr = Math.min(255, Math.round(colorFloats[o] * 255 * 0.52 + 158));
            const hg = Math.min(255, Math.round(colorFloats[o + 1] * 255 * 0.52 + 199));
            const hb = Math.min(255, Math.round(colorFloats[o + 2] * 255 * 0.52 + 173));
            ctx.fillStyle = `rgb(${Math.round(lr + (hr - lr) * blend)},${Math.round(lg + (hg - lg) * blend)},${Math.round(lb + (hb - lb) * blend)})`;
          } else {
            ctx.fillStyle = `rgb(${lr},${lg},${lb})`;
          }
        } else {
          ctx.fillStyle = colors[i];
        }
        ctx.fillText(ch, drawX + txArr[i] * drawW + dx, drawY + tyArr[i] * drawH + dy);
      }
      if (!opts?.skipEffects) {
        this.applyFinishingEffects(ctx, width, height, this.config.glow, this.config.scanlines);
      }
      return;
    }

    const scrambleTick = Math.floor(progress * 24);
    let lastAlpha = 1;

    for (let i = 0; i < n; i++) {
      const startT = delayArr[i];
      const dur = travelArr[i];
      const rawU = (progress - startT) / dur;

      if (style === 'dissolve' && rawU <= 0) {
        const ghostWave = 0.045 + 0.032 * Math.sin(ambientTime * 2.0 + phaseArr[i]);
        if (Math.abs(ghostWave - lastAlpha) > 0.015) {
          ctx.globalAlpha = ghostWave;
          lastAlpha = ghostWave;
        }
        ctx.fillStyle = colors[i];
        ctx.fillText(chars[i], drawX + txArr[i] * drawW, drawY + tyArr[i] * drawH);
        continue;
      }

      const u = rawU <= 0 ? 0 : rawU >= 1 ? 1 : rawU;
      let eased: number;
      if (style === 'assembly') {
        eased = easeFluidAssembly(u);
      } else if (style === 'scatter') {
        eased = easeOutQuart(u);
      } else {
        eased = easeInOutQuart(u);
      }

      const driftFade = 1 - smoothstep(0, 0.55, u);
      const driftX = Math.sin(ambientTime * 1.35 + phaseArr[i]) * driftArr[i] * driftFade;
      const driftY = Math.cos(ambientTime * 1.08 + phaseArr[i] * 1.27) * driftArr[i] * driftFade;

      let nx: number;
      let ny: number;

      if (style === 'assembly') {
        const inv = 1 - eased;
        nx =
          inv * inv * (sxArr[i] + driftX) +
          2 * inv * eased * cxArr[i] +
          eased * eased * txArr[i];
        ny =
          inv * inv * (syArr[i] + driftY) +
          2 * inv * eased * cyArr[i] +
          eased * eased * tyArr[i];
      } else {
        const startX = sxArr[i] + driftX;
        const startY = syArr[i] + driftY;
        nx = startX + (txArr[i] - startX) * eased;
        ny = startY + (tyArr[i] - startY) * eased;
      }

      const px = drawX + nx * drawW;
      const py = drawY + ny * drawH;

      if (px < -48 || px > width + 48 || py < -48 || py > height + 48) continue;

      let alpha: number;
      if (style === 'dissolve') {
        alpha = smoothstep(0, 0.85, u);
      } else if (u <= 0) {
        const pulse = 0.78 + 0.22 * Math.sin(ambientTime * 2.2 + phaseArr[i]);
        alpha = initAlphaArr[i] * pulse;
      } else {
        alpha = initAlphaArr[i] + (1 - initAlphaArr[i]) * smoothstep(0, 0.82, u);
      }

      if (Math.abs(alpha - lastAlpha) > 0.015) {
        ctx.globalAlpha = alpha;
        lastAlpha = alpha;
      }

      let ch = chars[i];
      if (!opts?.skipScramble && style === 'scatter' && u > 0.04 && u < 0.72) {
        ch = SCRAMBLE_GLYPHS[(scrambleArr[i] + scrambleTick) % SCRAMBLE_GLYPHS.length];
      }

      ctx.fillStyle = colors[i];
      ctx.fillText(ch, px, py);
    }

    ctx.globalAlpha = 1;
    if (!opts?.skipEffects) {
      this.applyFinishingEffects(ctx, width, height, this.config.glow, this.config.scanlines);
    }
  }

  renderExportPng(targetLongSide = 2160): HTMLCanvasElement {
    if (!this.grid) throw new Error('No image loaded to export.');
    const aspect = this.grid.aspectRatio;
    const outW = aspect >= 1 ? targetLongSide : Math.max(200, Math.round(targetLongSide * aspect));
    const outH = aspect >= 1 ? Math.max(200, Math.round(targetLongSide / aspect)) : targetLongSide;

    const canvas = document.createElement('canvas');
    canvas.width = outW;
    canvas.height = outH;
    const ctx = canvas.getContext('2d', { alpha: true });
    if (!ctx) throw new Error('Could not create export canvas context.');

    this.renderFrameToContext(ctx, outW, outH, 1, {
      background: this.config.background,
      charSize: this.config.charSize,
      paddingFraction: 0.03,
      ambientTime: this.ambientClock,
      skipScramble: true,
    });
    return canvas;
  }

  renderSplitPosterPng(sourceImage: HTMLImageElement, targetLongSide = 2160): HTMLCanvasElement {
    if (!this.grid) throw new Error('No image loaded to export.');
    const aspect = this.grid.aspectRatio;
    const outW = aspect >= 1 ? targetLongSide : Math.max(200, Math.round(targetLongSide * aspect));
    const outH = aspect >= 1 ? Math.max(200, Math.round(targetLongSide / aspect)) : targetLongSide;

    const canvas = document.createElement('canvas');
    canvas.width = outW;
    canvas.height = outH;
    const ctx = canvas.getContext('2d', { alpha: true });
    if (!ctx) throw new Error('Could not create poster canvas context.');

    this.renderFrameToContext(ctx, outW, outH, 1, {
      background: this.config.background,
      forceOpaqueBackground: getBackgroundFill(this.config.background) ?? '#000000',
      charSize: this.config.charSize,
      paddingFraction: 0.03,
      ambientTime: this.ambientClock,
      skipScramble: true,
    });

    const layout = computeAsciiLayout(this.grid, outW, outH, this.config.charSize, 0.03);
    const splitX = outW * 0.5;
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 0, splitX, outH);
    ctx.clip();
    ctx.drawImage(sourceImage, layout.drawX, layout.drawY, layout.drawW, layout.drawH);
    ctx.restore();

    ctx.save();
    ctx.fillStyle = 'rgba(255, 255, 255, 0.72)';
    ctx.fillRect(Math.round(splitX) - 1, 0, 2, outH);
    ctx.restore();

    return canvas;
  }
}
