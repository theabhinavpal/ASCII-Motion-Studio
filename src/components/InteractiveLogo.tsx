import { useCallback, useEffect, useRef, type PointerEvent as ReactPointerEvent } from 'react';
import { BrandMark } from './BrandMark';

interface InteractiveLogoProps {
  onClick: () => void;
}

interface LogoPixel {
  homeX: number;
  homeY: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  targetOffX: number;
  targetOffY: number;
  driftPhase: number;
  size: number;
  r: number;
  g: number;
  b: number;
  a: number;
}

const PAD_X = 28;
const PAD_Y = 18;
const PIXEL_STEP = 2;

const MARK_PIXELS: ReadonlyArray<readonly [number, number, number]> = [
  // Top bar
  [1, 1, 1], [2, 1, 1], [3, 1, 1], [4, 1, 1], [5, 1, 1],
  // Left bar
  [1, 2, 1], [1, 3, 1], [1, 4, 1], [1, 5, 1], [1, 6, 1], [1, 7, 1], [1, 8, 1],
  // Bottom bar
  [1, 9, 1], [2, 9, 1], [3, 9, 1], [4, 9, 1], [5, 9, 1], [6, 9, 1], [7, 9, 1], [8, 9, 1], [9, 9, 1],
  // Right bar
  [9, 5, 1], [9, 6, 1], [9, 7, 1], [9, 8, 1],
  // Centered pixel "A"
  [4, 3, 1], [5, 3, 1], [6, 3, 1],
  [3, 4, 1], [7, 4, 1],
  [3, 5, 1], [4, 5, 1], [5, 5, 1], [6, 5, 1], [7, 5, 1],
  [3, 6, 1], [7, 6, 1],
  [3, 7, 1], [7, 7, 1],
  // Top-right motion pixels
  [7, 2, 1],
  [9, 3, 0.88],
  [8, 1, 0.62],
  [10, 0, 0.34],
];

function hash01(n: number): number {
  const s = Math.sin(n * 12.9898 + 78.233) * 43758.5453;
  return s - Math.floor(s);
}

/**
 * Interactive header logo lockup: stays razor-sharp vector/text at rest (0 idle frames),
 * then pixelates and scatters both emblem and wordmark into drifting square pixels on hover,
 * smoothly spring-reassembling back to exact formation on pointer leave.
 */
export function InteractiveLogo({ onClick }: InteractiveLogoProps) {
  const buttonRef = useRef<HTMLButtonElement | null>(null);
  const contentRef = useRef<HTMLSpanElement | null>(null);
  const markRef = useRef<HTMLSpanElement | null>(null);
  const asciiRef = useRef<HTMLSpanElement | null>(null);
  const subRef = useRef<HTMLSpanElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  const pixelsRef = useRef<LogoPixel[]>([]);
  const rafRef = useRef<number | null>(null);
  const hoveredRef = useRef(false);
  const activeRef = useRef(false);
  const lastTimeRef = useRef(0);
  const timeRef = useRef(0);
  const pointerRef = useRef<{ x: number; y: number; inside: boolean }>({
    x: 0,
    y: 0,
    inside: false,
  });
  const canvasSizeRef = useRef<{ w: number; h: number; dpr: number }>({ w: 0, h: 0, dpr: 1 });

  const stopLoop = useCallback(() => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    activeRef.current = false;
  }, []);

  const clearCanvas = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, canvas.width, canvas.height);
    }
  }, []);

  const sampleLogoPixels = useCallback((): boolean => {
    const btn = buttonRef.current;
    const markEl = markRef.current;
    const asciiEl = asciiRef.current;
    const subEl = subRef.current;
    const canvas = canvasRef.current;
    if (!btn || !markEl || !asciiEl || !subEl || !canvas) return false;

    const btnRect = btn.getBoundingClientRect();
    const w = Math.ceil(btnRect.width) + PAD_X * 2;
    const h = Math.ceil(btnRect.height) + PAD_Y * 2;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);

    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    canvas.style.width = `${w}px`;
    canvas.style.height = `${h}px`;
    canvasSizeRef.current = { w, h, dpr };

    const sampleScale = 2;
    const offscreenW = Math.max(1, Math.ceil(btnRect.width));
    const offscreenH = Math.max(1, Math.ceil(btnRect.height));
    const offscreen = document.createElement('canvas');
    offscreen.width = offscreenW * sampleScale;
    offscreen.height = offscreenH * sampleScale;
    const octx = offscreen.getContext('2d', { willReadFrequently: true });
    if (!octx) return false;
    octx.scale(sampleScale, sampleScale);

    const collected: LogoPixel[] = [];
    const cx = w * 0.5;
    const cy = h * 0.5;

    const pushPixel = (
      hx: number,
      hy: number,
      size: number,
      r: number,
      g: number,
      b: number,
      a: number,
      seed: number
    ) => {
      const dx = hx - cx;
      const dy = hy - cy;
      const dist = Math.hypot(dx, dy) || 1;
      const nx = dx / dist;
      const ny = dy / dist;
      const angleJitter = (hash01(seed + 1.3) - 0.5) * 1.4;
      const cos = Math.cos(angleJitter);
      const sin = Math.sin(angleJitter);
      const dirX = nx * cos - ny * sin;
      const dirY = nx * sin + ny * cos;
      const spread = 5 + hash01(seed + 4.7) * 16;

      collected.push({
        homeX: hx,
        homeY: hy,
        x: hx,
        y: hy,
        vx: dirX * (60 + hash01(seed + 9.1) * 140),
        vy: dirY * (60 + hash01(seed + 13.7) * 130) + (hash01(seed + 2.9) - 0.5) * 70,
        targetOffX: dirX * spread,
        targetOffY: dirY * spread * 0.85,
        driftPhase: hash01(seed + 6.4) * Math.PI * 2,
        size,
        r,
        g,
        b,
        a,
      });
    };

    // 1. Sample exact BrandMark pixels (1px border + 4px p-1 padding = 5px inset)
    const markRect = markEl.getBoundingClientRect();
    const markLeft = markRect.left - btnRect.left;
    const markTop = markRect.top - btnRect.top;
    const svgInset = 5;
    const svgSize = Math.max(8, markRect.width - svgInset * 2);
    const unit = svgSize / 11;
    let seedIdx = 1;

    for (const [gx, gy, op] of MARK_PIXELS) {
      const px = PAD_X + markLeft + svgInset + gx * unit;
      const py = PAD_Y + markTop + svgInset + gy * unit;
      pushPixel(px, py, Math.max(1.8, unit), 244, 244, 245, op, seedIdx++);
    }

    // Subtle scattered border dots around the emblem tile
    for (let i = 0; i < markRect.width; i += 5) {
      const bx = PAD_X + markLeft + i;
      pushPixel(bx, PAD_Y + markTop, 1.5, 255, 255, 255, 0.28, seedIdx++);
      pushPixel(bx, PAD_Y + markTop + markRect.height - 1.5, 1.5, 255, 255, 255, 0.28, seedIdx++);
    }
    for (let j = 5; j < markRect.height - 4; j += 5) {
      const by = PAD_Y + markTop + j;
      pushPixel(PAD_X + markLeft, by, 1.5, 255, 255, 255, 0.28, seedIdx++);
      pushPixel(PAD_X + markLeft + markRect.width - 1.5, by, 1.5, 255, 255, 255, 0.28, seedIdx++);
    }

    // 2. Render exact wordmark text spans to offscreen canvas and quantize into square pixels
    octx.textBaseline = 'middle';
    octx.textAlign = 'left';

    const drawTextSpan = (el: HTMLElement, text: string, color: string) => {
      const style = window.getComputedStyle(el);
      const r = el.getBoundingClientRect();
      octx.font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
      octx.fillStyle = color;
      const letterSpacing = style.letterSpacing;
      const ox = r.left - btnRect.left;
      const oy = r.top - btnRect.top + r.height * 0.52;
      if (letterSpacing && letterSpacing !== 'normal') {
        const extra = parseFloat(letterSpacing) || 0;
        let cursorX = ox;
        for (const ch of text) {
          octx.fillText(ch, cursorX, oy);
          cursorX += octx.measureText(ch).width + extra;
        }
      } else {
        octx.fillText(text, ox, oy);
      }
    };

    drawTextSpan(asciiEl, 'ASCII', '#f4f4f5');
    drawTextSpan(subEl, 'Motion Studio', '#a1a1aa');

    const imgData = octx.getImageData(0, 0, offscreen.width, offscreen.height).data;
    const cellPx = PIXEL_STEP * sampleScale;
    for (let y = 0; y < offscreenH; y += PIXEL_STEP) {
      for (let x = 0; x < offscreenW; x += PIXEL_STEP) {
        let sumR = 0;
        let sumG = 0;
        let sumB = 0;
        let maxA = 0;
        let count = 0;
        const startSY = y * sampleScale;
        const startSX = x * sampleScale;
        for (let sy = 0; sy < cellPx && startSY + sy < offscreen.height; sy++) {
          for (let sx = 0; sx < cellPx && startSX + sx < offscreen.width; sx++) {
            const idx = ((startSY + sy) * offscreen.width + (startSX + sx)) * 4;
            const a = imgData[idx + 3];
            if (a > 35) {
              sumR += imgData[idx];
              sumG += imgData[idx + 1];
              sumB += imgData[idx + 2];
              if (a > maxA) maxA = a;
              count++;
            }
          }
        }
        if (count > 0 && maxA > 55) {
          pushPixel(
            PAD_X + x,
            PAD_Y + y,
            PIXEL_STEP - 0.15,
            Math.round(sumR / count),
            Math.round(sumG / count),
            Math.round(sumB / count),
            Math.min(1, (maxA / 255) * 1.15),
            seedIdx++
          );
        }
      }
    }

    offscreen.width = 0;
    offscreen.height = 0;

    pixelsRef.current = collected;
    return collected.length > 0;
  }, []);

  const ensureLoop = useCallback(() => {
    if (activeRef.current) return;
    activeRef.current = true;
    lastTimeRef.current = performance.now();

    const tick = (now: number) => {
      const canvas = canvasRef.current;
      const ctx = canvas?.getContext('2d');
      if (!canvas || !ctx) {
        stopLoop();
        return;
      }

      const rawDt = (now - lastTimeRef.current) / 1000;
      const dt = Math.min(0.033, Math.max(0.001, rawDt));
      lastTimeRef.current = now;
      timeRef.current += dt;

      const { w, h, dpr } = canvasSizeRef.current;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);

      const pixels = pixelsRef.current;
      const isHovered = hoveredRef.current;
      const t = timeRef.current;
      const ptr = pointerRef.current;

      const hoverEase = 1 - Math.exp(-9.5 * dt);
      const hoverDrag = Math.exp(-6.5 * dt);
      const returnEase = 1 - Math.exp(-12.5 * dt);
      const returnDrag = Math.exp(-11 * dt);
      let maxResidual = 0;

      for (let i = 0; i < pixels.length; i++) {
        const p = pixels[i];

        if (isHovered) {
          // Scattered drifting pixel cloud that gently parts around your cursor
          const bobX = Math.cos(t * 2.1 + p.driftPhase) * 2.2;
          const bobY = Math.sin(t * 2.6 + p.driftPhase * 1.3) * 1.9;
          let tx = p.homeX + p.targetOffX + bobX;
          let ty = p.homeY + p.targetOffY + bobY;

          if (ptr.inside) {
            const pdx = p.x - ptr.x;
            const pdy = p.y - ptr.y;
            const pdistSq = pdx * pdx + pdy * pdy;
            const repulseR = 34;
            if (pdistSq < repulseR * repulseR && pdistSq > 0.25) {
              const pdist = Math.sqrt(pdistSq);
              const force = (1 - pdist / repulseR) * 14;
              tx += (pdx / pdist) * force;
              ty += (pdy / pdist) * force;
            }
          }

          p.vx *= hoverDrag;
          p.vy *= hoverDrag;
          p.x += (tx - p.x) * hoverEase + p.vx * dt;
          p.y += (ty - p.y) * hoverEase + p.vy * dt;

          const shimmer = 0.72 + 0.28 * Math.sin(t * 5.2 + p.driftPhase);
          ctx.fillStyle = `rgba(${p.r},${p.g},${p.b},${(p.a * shimmer).toFixed(3)})`;
          ctx.fillRect(Math.round(p.x), Math.round(p.y), p.size, p.size);
          maxResidual = 10;
        } else {
          // Unconditionally stable smooth reassembly back to exact home coordinates
          p.vx *= returnDrag;
          p.vy *= returnDrag;
          p.x += (p.homeX - p.x) * returnEase + p.vx * dt;
          p.y += (p.homeY - p.y) * returnEase + p.vy * dt;

          const res =
            Math.abs(p.homeX - p.x) +
            Math.abs(p.homeY - p.y) +
            (Math.abs(p.vx) + Math.abs(p.vy)) * 0.025;
          if (res > maxResidual) maxResidual = res;

          ctx.fillStyle = `rgba(${p.r},${p.g},${p.b},${p.a.toFixed(3)})`;
          ctx.fillRect(Math.round(p.x), Math.round(p.y), p.size, p.size);
        }
      }

      if (!isHovered && maxResidual < 0.28) {
        // Snap cleanly back to razor-sharp DOM logo and shut down the animation loop
        stopLoop();
        clearCanvas();
        if (contentRef.current) {
          contentRef.current.style.opacity = '1';
        }
        return;
      }

      rafRef.current = requestAnimationFrame(tick);
    };

    rafRef.current = requestAnimationFrame(tick);
  }, [clearCanvas, stopLoop]);

  const handlePointerEnter = (e: ReactPointerEvent<HTMLButtonElement>) => {
    if (e.pointerType !== 'mouse') return;
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;

    const btn = buttonRef.current;
    if (!btn) return;
    const rect = btn.getBoundingClientRect();
    pointerRef.current = {
      x: e.clientX - rect.left + PAD_X,
      y: e.clientY - rect.top + PAD_Y,
      inside: true,
    };

    if (!activeRef.current) {
      if (!sampleLogoPixels()) return;
    } else {
      // Mid-return re-hover: kick pixels cleanly outward again from current position
      const { w, h } = canvasSizeRef.current;
      const cx = w * 0.5;
      const cy = h * 0.5;
      const pixels = pixelsRef.current;
      for (let i = 0; i < pixels.length; i++) {
        const p = pixels[i];
        const dx = p.homeX - cx;
        const dy = p.homeY - cy;
        const d = Math.hypot(dx, dy) || 1;
        p.vx += (dx / d) * 65 + (hash01(i + timeRef.current) - 0.5) * 80;
        p.vy += (dy / d) * 65 + (hash01(i * 1.7 + timeRef.current) - 0.5) * 80;
      }
    }

    hoveredRef.current = true;
    if (contentRef.current) {
      contentRef.current.style.opacity = '0';
    }
    ensureLoop();
  };

  const handlePointerMove = (e: ReactPointerEvent<HTMLButtonElement>) => {
    if (!hoveredRef.current) return;
    const btn = buttonRef.current;
    if (!btn) return;
    const rect = btn.getBoundingClientRect();
    pointerRef.current = {
      x: e.clientX - rect.left + PAD_X,
      y: e.clientY - rect.top + PAD_Y,
      inside: true,
    };
  };

  const handlePointerLeave = () => {
    pointerRef.current.inside = false;
    if (!hoveredRef.current && !activeRef.current) return;
    hoveredRef.current = false;
    ensureLoop();
  };

  const handleClick = () => {
    // Reassemble cleanly when navigating so layout shifts on >1440px screens never leave the logo scattered
    pointerRef.current.inside = false;
    if (hoveredRef.current || activeRef.current) {
      hoveredRef.current = false;
      stopLoop();
      clearCanvas();
      if (contentRef.current) {
        contentRef.current.style.opacity = '1';
      }
    }
    onClick();
  };

  useEffect(() => {
    const handleResize = () => {
      if (!hoveredRef.current && !activeRef.current) return;
      hoveredRef.current = false;
      pointerRef.current.inside = false;
      stopLoop();
      clearCanvas();
      if (contentRef.current) {
        contentRef.current.style.opacity = '1';
      }
    };
    window.addEventListener('resize', handleResize, { passive: true });
    return () => {
      window.removeEventListener('resize', handleResize);
      stopLoop();
      pixelsRef.current = [];
      clearCanvas();
    };
  }, [clearCanvas, stopLoop]);

  return (
    <button
      ref={buttonRef}
      type="button"
      onClick={handleClick}
      onPointerEnter={handlePointerEnter}
      onPointerMove={handlePointerMove}
      onPointerLeave={handlePointerLeave}
      aria-label="ASCII Motion Studio home"
      className="group relative flex items-center gap-2.5 text-left whitespace-nowrap shrink-0 rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/40"
    >
      <span ref={contentRef} className="flex items-center gap-2.5">
        <span ref={markRef} className="inline-flex">
          <BrandMark className="h-7 w-7" />
        </span>
        <span className="font-pixel-display text-[11px] sm:text-[13px] font-bold tracking-[0.02em] text-[#f4f4f5]">
          <span ref={asciiRef}>ASCII</span>
          <span
            ref={subRef}
            className="ml-1.5 font-normal text-zinc-400 transition-colors duration-200 group-hover:text-zinc-200"
          >
            Motion Studio
          </span>
        </span>
      </span>

      <canvas
        ref={canvasRef}
        aria-hidden="true"
        className="pointer-events-none absolute z-30"
        style={{
          left: `-${PAD_X}px`,
          top: `-${PAD_Y}px`,
        }}
      />
    </button>
  );
}
