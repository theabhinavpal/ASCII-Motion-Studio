import {
  type AnimationStyle,
  type BackgroundMode,
  type CharacterSize,
} from '../types/ascii';

const VERTEX_SHADER_SRC = `#version 300 es
precision highp float;

// Base unit quad vertex (-0.5..0.5)
in vec2 aQuadPos;

// Per-instance particle attributes (uploaded once per image/style)
in vec2 aStartPos;      // normalized start (0..1 relative to draw rect)
in vec2 aCtrlPos;       // normalized quadratic Bezier control point
in vec2 aTargetPos;     // normalized target (0..1 relative to draw rect)
in vec4 aTiming;        // x: delay, y: travel, z: phase, w: driftAmp
in vec4 aMeta;          // x: initAlpha, y: scaleStart, z: glyphIndex, w: reserved
in vec3 aColor;         // faithful source RGB (0..1)
in vec2 aDisp;          // interactive spring displacement in CSS px

uniform vec2 uResolution;     // canvas CSS width, height
uniform vec4 uDrawRect;       // x: drawX, y: drawY, z: drawW, w: drawH
uniform vec2 uSpriteSize;     // CSS width, height of one glyph sprite
uniform float uProgress;      // 0..1 master animation timeline
uniform float uAmbientTime;   // seconds
uniform int uStyle;           // 0: assembly, 1: scatter, 2: dissolve

out vec2 vCellLocal;
out vec2 vTargetPos;
flat out float vGlyphLayer;
out vec3 vColor;
out float vAlpha;
out float vKinetic;
out float vSettle;
out float vDispFade;

float easeFluidAssembly(float t) {
  float inv = 1.0 - t;
  float inv2 = inv * inv;
  float softOut = 1.0 - inv2 * inv2;
  float softIn = t * t * (3.0 - 2.0 * t);
  return mix(softOut, softIn, smoothstep(0.28, 0.0, t) * 0.52);
}

float easeOutQuart(float t) {
  float f = 1.0 - t;
  float f2 = f * f;
  return 1.0 - f2 * f2;
}

float easeInOutQuart(float t) {
  if (t < 0.5) {
    float t2 = t * t;
    return 8.0 * t2 * t2;
  }
  float f = -2.0 * t + 2.0;
  float f2 = f * f;
  return 1.0 - f2 * f2 * 0.5;
}

void main() {
  float startT = aTiming.x;
  float dur = max(0.001, aTiming.y);
  float phase = aTiming.z;
  float driftAmp = aTiming.w;
  float initAlpha = aMeta.x;
  float scaleStart = aMeta.y;

  float rawU = (uProgress - startT) / dur;
  float u = clamp(rawU, 0.0, 1.0);

  vec2 normPos;
  float alpha;
  float scale;
  float kinetic = 0.0;

  if (uStyle == 2 && rawU <= 0.0) {
    normPos = aTargetPos;
    alpha = 0.045 + 0.03 * sin(uAmbientTime * 2.0 + phase);
    scale = scaleStart;
  } else {
    float eased = (uStyle == 0)
      ? easeFluidAssembly(u)
      : (uStyle == 1)
        ? easeOutQuart(u)
        : easeInOutQuart(u);

    float driftFade = 1.0 - smoothstep(0.0, 0.55, u);
    vec2 drift = vec2(
      sin(uAmbientTime * 1.35 + phase),
      cos(uAmbientTime * 1.08 + phase * 1.27)
    ) * (driftAmp * driftFade);

    vec2 s = aStartPos + drift;
    if (uStyle == 0) {
      float inv = 1.0 - eased;
      normPos = inv * inv * s + 2.0 * inv * eased * aCtrlPos + eased * eased * aTargetPos;
    } else {
      normPos = mix(s, aTargetPos, eased);
    }

    if (uStyle == 2) {
      alpha = smoothstep(0.0, 0.85, u);
    } else if (rawU <= 0.0) {
      alpha = initAlpha * (0.8 + 0.2 * sin(uAmbientTime * 2.1 + phase));
    } else {
      alpha = mix(initAlpha, 1.0, smoothstep(0.0, 0.8, u));
    }

    scale = mix(scaleStart, 1.0, eased);
    kinetic = sin(u * 3.14159265) * 0.18 * (1.0 - u * 0.4);
  }

  vec2 centerPx = uDrawRect.xy + normPos * uDrawRect.zw + aDisp;
  vec2 posPx = centerPx + aQuadPos * uSpriteSize * scale;

  vec2 clip = (posPx / uResolution) * 2.0 - 1.0;
  clip.y = -clip.y;

  vCellLocal = aQuadPos * uSpriteSize;
  vTargetPos = aTargetPos;
  vGlyphLayer = aMeta.z;
  vColor = aColor;
  vAlpha = alpha;
  vKinetic = kinetic;
  vSettle = smoothstep(0.72, 1.0, u);
  vDispFade = 1.0 - smoothstep(1.0, 5.5, length(aDisp));

  gl_Position = vec4(clip, 0.0, 1.0);
}
`;

// Branchless, discard-free, pow-free fragment shader for maximum TBDR / mobile / laptop FPS
const FRAGMENT_SHADER_SRC = `#version 300 es
precision mediump float;
precision mediump sampler2DArray;

in vec2 vCellLocal;
in vec2 vTargetPos;
flat in float vGlyphLayer;
in vec3 vColor;
in float vAlpha;
in float vKinetic;
in float vSettle;
in float vDispFade;

uniform sampler2DArray uAtlas;
uniform vec2 uCellSize;
uniform float uGlyphSize;   // square side length (CSS px) of glyph slice inside quad
uniform float uGlow;        // 0..1
uniform float uScanlines;   // 0 or 1
uniform float uDpr;
uniform float uFillBoost;   // exact-cell-clipped backing tone (0 on transparent)
uniform float uMatrixMode;  // 0 or 1
uniform float uMatrixTime;  // ambient clock seconds
uniform vec2 uGridSize;     // cols, rows
uniform float uAtlasCount;  // number of unique glyphs in atlas

out vec4 outColor;

float hash11(float p) {
  p = fract(p * 0.1031);
  p *= p + 33.33;
  p *= p + p;
  return fract(p);
}

float hash21(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}

void main() {
  float layer = vGlyphLayer;
  float matrixHead = 0.0;
  float matrixTrail = 0.0;

  if (uMatrixMode > 0.5) {
    vec2 cell = floor(vTargetPos * uGridSize);
    float colSeed = hash11(cell.x * 1.37 + 11.7);
    float colSeed2 = hash11(cell.x * 2.91 + 47.3);

    // Single calm, hypnotic Matrix rain stream per column (movie-accurate cadence, zero strobe chaos)
    float activeCol = step(0.12, colSeed2);
    float speed = 3.2 + colSeed * 5.8;
    float trailLen = 9.0 + colSeed2 * 16.0;
    float cycle = uGridSize.y + trailLen + 14.0 + hash11(cell.x * 5.1) * 22.0;
    float head = mod(uMatrixTime * speed + colSeed * cycle, cycle) - 4.0;
    float dist = head - cell.y;
    matrixHead = smoothstep(1.35, 0.0, abs(dist)) * activeCol;
    matrixTrail = step(0.0, dist) * exp(-dist / max(1.0, trailLen * 0.55)) * activeCol;

    // Keep portrait glyphs faithful for crystal-clear likeness; only briefly flicker right at the falling head
    if (matrixHead > 0.35) {
      float flipTick = floor(uMatrixTime * 7.5 + hash21(cell) * 17.0);
      float maxSwap = max(1.0, uAtlasCount - 4.0);
      layer = floor(hash21(cell * 1.7 + flipTick * 2.91) * maxSwap);
    }
  }

  // Sample glyph in distortion-free square space regardless of cell-coverage quad dimensions
  vec2 glyphUv = vCellLocal / max(1.0, uGlyphSize) + 0.5;
  float inGlyph = step(0.0, glyphUv.x) * step(glyphUv.x, 1.0) * step(0.0, glyphUv.y) * step(glyphUv.y, 1.0);
  float mask = texture(uAtlas, vec3(clamp(glyphUv, 0.0, 1.0), layer)).a * inGlyph;
  float glowBoost = uGlow * 0.20 + uMatrixMode * (0.08 + matrixHead * 0.24);
  float glyphAlpha = clamp(mask * 1.18 * (1.0 + glowBoost), 0.0, 1.0);

  // Strict cell-bounded tonal backing ONLY when settled & undisplaced (+0.35px half-pixel seam guard)
  vec2 localAbs = abs(vCellLocal);
  float inCell = step(localAbs.x, uCellSize.x * 0.5 + 0.35) * step(localAbs.y, uCellSize.y * 0.5 + 0.35);
  float backingAlpha = inCell * vSettle * vDispFade * uFillBoost;

  float coverage = max(glyphAlpha, backingAlpha);
  vec3 backingCol = vColor * (uMatrixMode > 0.5 ? 0.72 : 0.88);
  vec3 glyphCol = min(vColor * (1.18 + vKinetic + uGlow * 0.18 * mask) + vec3(0.05 * mask), vec3(1.0));

  if (uMatrixMode > 0.5) {
    float rainEnergy = 0.96 + matrixTrail * 0.42 + matrixHead * 0.58;
    vec3 lit = min(vColor * rainEnergy, vec3(1.0));
    vec3 headFlash = min(vColor * 0.52 + vec3(0.62, 0.78, 0.68), vec3(1.0));
    glyphCol = mix(lit, headFlash, matrixHead * 0.62 * mix(0.35, 1.0, vSettle));
  }

  vec3 col = mix(backingCol, glyphCol, clamp(glyphAlpha / max(0.001, coverage), 0.0, 1.0));

  if (uScanlines > 0.5) {
    float cssY = gl_FragCoord.y / max(1.0, uDpr);
    col *= mod(floor(cssY), 3.0) < 1.0 ? 0.72 : 1.0;
  }

  float a = coverage * vAlpha;
  outColor = vec4(col * a, a);
}
`;

// Lightweight single-quad atmospheric Matrix digital rain behind the portrait
const MATRIX_BG_VS = `#version 300 es
precision highp float;
in vec2 aQuadPos;
out vec2 vUv;
void main() {
  vUv = aQuadPos + 0.5;
  gl_Position = vec4(aQuadPos * 2.0, 0.0, 1.0);
}
`;

const MATRIX_BG_FS = `#version 300 es
precision mediump float;
precision mediump sampler2DArray;

in vec2 vUv;
uniform vec2 uResolution;
uniform float uTime;
uniform sampler2DArray uAtlas;
uniform float uAtlasCount;
uniform vec3 uRainColor;
uniform float uCellPx;

out vec4 outColor;

float hash11(float p) {
  p = fract(p * 0.1031);
  p *= p + 33.33;
  p *= p + p;
  return fract(p);
}

float hash21(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}

void main() {
  vec2 px = vec2(vUv.x, 1.0 - vUv.y) * uResolution;
  vec2 cellSize = vec2(uCellPx * 0.74, uCellPx * 1.08);
  vec2 gridUv = px / cellSize;
  vec2 cell = floor(gridUv);
  vec2 local = fract(gridUv);

  float rows = max(8.0, uResolution.y / cellSize.y);
  float s1 = hash11(cell.x * 1.73 + 3.1);
  float s2 = hash11(cell.x * 3.19 + 19.7);

  // Sparse, quiet atmospheric rain columns with generous black space between streams
  float activeMask = step(0.42, s2);
  float speed = 2.1 + s1 * 4.4;
  float len = 7.0 + s2 * 14.0;
  float cycle = rows + len + 14.0 + hash11(cell.x * 5.7) * 24.0;
  float head = mod(uTime * speed + s1 * cycle, cycle) - 3.0;
  float dist = head - cell.y;

  float headGlow = smoothstep(1.15, 0.0, abs(dist));
  float trail = step(0.0, dist) * exp(-dist / max(1.0, len * 0.50));
  float rain = max(headGlow, trail) * activeMask;

  float tickRate = mix(1.5, 7.0, headGlow);
  float tick = floor(uTime * tickRate + hash21(cell) * 13.0);
  float maxIdx = max(1.0, uAtlasCount - 4.0);
  float layer = floor(hash21(cell * 1.3 + tick * 2.71) * maxIdx);

  float mask = texture(uAtlas, vec3(local, layer)).a;
  float a = mask * rain * (0.12 + headGlow * 0.24);

  vec3 headCol = min(uRainColor * 0.50 + vec3(0.55, 0.74, 0.62), vec3(1.0));
  vec3 col = mix(uRainColor * 0.80, headCol, headGlow * 0.65);
  outColor = vec4(col * a, a);
}
`;

function compileShader(gl: WebGL2RenderingContext, type: number, src: string): WebGLShader {
  const shader = gl.createShader(type);
  if (!shader) throw new Error('Failed to create WebGL shader.');
  gl.shaderSource(shader, src);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    const info = gl.getShaderInfoLog(shader) || 'Unknown shader compile error';
    gl.deleteShader(shader);
    throw new Error(info);
  }
  return shader;
}

const GLYPH_ALPHA_LUT = new Uint8Array(256);
for (let a = 1; a < 256; a++) {
  GLYPH_ALPHA_LUT[a] = Math.min(255, Math.round(Math.pow(a / 255, 0.72) * 1.12 * 255));
}

export interface WebGLParticlePayload {
  count: number;
  startPos: Float32Array;
  ctrlPos: Float32Array;
  targetPos: Float32Array;
  timing: Float32Array;
  meta: Float32Array;
  colors: Float32Array;
  glyphs: string[];
}

export interface WebGLFrameParams {
  width: number;
  height: number;
  dpr: number;
  drawX: number;
  drawY: number;
  drawW: number;
  drawH: number;
  spriteW: number;
  spriteH: number;
  glyphSize: number;
  cellW: number;
  cellH: number;
  progress: number;
  ambientTime: number;
  style: AnimationStyle;
  background: BackgroundMode;
  charSize: CharacterSize;
  glow: number; // 0..100
  scanlines: boolean;
  matrixMode: boolean;
  gridCols: number;
  gridRows: number;
  rainColor: [number, number, number];
}

/**
 * High-efficiency WebGL2 instanced particle renderer.
 * - Pre-baked 64x64 RGBA8 TEXTURE_2D_ARRAY (zero mipmap neighbor bleed, zero shader pow())
 * - Discard-free branchless fragment shader optimized for Apple Silicon, mobile TBDR & integrated GPUs
 * - Cached uniform/viewport state so animated frames issue only 2 uniform writes + 1 draw call
 */
export class WebGLAsciiRenderer {
  private gl: WebGL2RenderingContext | null = null;
  private canvas: HTMLCanvasElement | null = null;
  private program: WebGLProgram | null = null;
  private vao: WebGLVertexArrayObject | null = null;
  private bgProgram: WebGLProgram | null = null;
  private bgVao: WebGLVertexArrayObject | null = null;
  private bgUniforms: Record<string, WebGLUniformLocation | null> = {};

  private quadBuf: WebGLBuffer | null = null;
  private startBuf: WebGLBuffer | null = null;
  private ctrlBuf: WebGLBuffer | null = null;
  private targetBuf: WebGLBuffer | null = null;
  private timingBuf: WebGLBuffer | null = null;
  private metaBuf: WebGLBuffer | null = null;
  private colorBuf: WebGLBuffer | null = null;
  private dispBuf: WebGLBuffer | null = null;
  private bufCaps = new Map<WebGLBuffer, number>();

  private atlasTex: WebGLTexture | null = null;
  private atlasKey = '';
  private atlasCount = 1;
  private particleCount = 0;

  // Cached GL state to eliminate redundant driver calls per frame
  private uniforms: Record<string, WebGLUniformLocation | null> = {};
  private lastViewportW = 0;
  private lastViewportH = 0;
  private lastBg: BackgroundMode | null = null;
  private lastStaticKey = '';

  attach(canvas: HTMLCanvasElement): boolean {
    if (this.canvas === canvas && this.gl && this.program) {
      return true;
    }
    this.dispose();

    let gl: WebGL2RenderingContext | null = null;
    try {
      gl = canvas.getContext('webgl2', {
        alpha: true,
        antialias: false, // glyphs are already smooth anti-aliased textures; saves massive mobile bandwidth
        depth: false,
        stencil: false,
        premultipliedAlpha: true,
        preserveDrawingBuffer: false,
        powerPreference: 'high-performance',
      });
    } catch {
      return false;
    }
    if (!gl) return false;

    try {
      const vs = compileShader(gl, gl.VERTEX_SHADER, VERTEX_SHADER_SRC);
      const fs = compileShader(gl, gl.FRAGMENT_SHADER, FRAGMENT_SHADER_SRC);
      const prog = gl.createProgram();
      if (!prog) return false;
      gl.attachShader(prog, vs);
      gl.attachShader(prog, fs);
      gl.linkProgram(prog);
      gl.deleteShader(vs);
      gl.deleteShader(fs);

      if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
        gl.deleteProgram(prog);
        return false;
      }

      const vao = gl.createVertexArray();
      if (!vao) {
        gl.deleteProgram(prog);
        return false;
      }

      this.canvas = canvas;
      this.gl = gl;
      this.program = prog;
      this.vao = vao;

      gl.useProgram(prog);
      gl.bindVertexArray(vao);

      // Static unit quad (-0.5..0.5)
      this.quadBuf = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, this.quadBuf);
      gl.bufferData(
        gl.ARRAY_BUFFER,
        new Float32Array([-0.5, -0.5, 0.5, -0.5, -0.5, 0.5, 0.5, 0.5]),
        gl.STATIC_DRAW
      );
      const aQuadPos = gl.getAttribLocation(prog, 'aQuadPos');
      gl.enableVertexAttribArray(aQuadPos);
      gl.vertexAttribPointer(aQuadPos, 2, gl.FLOAT, false, 0, 0);

      const setupInstanced = (name: string, size: number): WebGLBuffer | null => {
        const buf = gl.createBuffer();
        gl.bindBuffer(gl.ARRAY_BUFFER, buf);
        const loc = gl.getAttribLocation(prog, name);
        gl.enableVertexAttribArray(loc);
        gl.vertexAttribPointer(loc, size, gl.FLOAT, false, 0, 0);
        gl.vertexAttribDivisor(loc, 1);
        return buf;
      };

      this.startBuf = setupInstanced('aStartPos', 2);
      this.ctrlBuf = setupInstanced('aCtrlPos', 2);
      this.targetBuf = setupInstanced('aTargetPos', 2);
      this.timingBuf = setupInstanced('aTiming', 4);
      this.metaBuf = setupInstanced('aMeta', 4);
      this.colorBuf = setupInstanced('aColor', 3);
      this.dispBuf = setupInstanced('aDisp', 2);

      for (const u of [
        'uResolution',
        'uDrawRect',
        'uSpriteSize',
        'uCellSize',
        'uGlyphSize',
        'uProgress',
        'uAmbientTime',
        'uStyle',
        'uAtlas',
        'uGlow',
        'uScanlines',
        'uDpr',
        'uFillBoost',
        'uMatrixMode',
        'uMatrixTime',
        'uGridSize',
        'uAtlasCount',
      ]) {
        this.uniforms[u] = gl.getUniformLocation(prog, u);
      }

      gl.uniform1i(this.uniforms.uAtlas, 0);
      gl.disable(gl.DEPTH_TEST);
      gl.disable(gl.CULL_FACE);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      gl.bindVertexArray(null);

      // Optional atmospheric fullscreen Matrix rain background shader
      try {
        const bgVs = compileShader(gl, gl.VERTEX_SHADER, MATRIX_BG_VS);
        const bgFs = compileShader(gl, gl.FRAGMENT_SHADER, MATRIX_BG_FS);
        const bgProg = gl.createProgram();
        if (bgProg) {
          gl.attachShader(bgProg, bgVs);
          gl.attachShader(bgProg, bgFs);
          gl.linkProgram(bgProg);
          gl.deleteShader(bgVs);
          gl.deleteShader(bgFs);
          if (gl.getProgramParameter(bgProg, gl.LINK_STATUS)) {
            const bgVao = gl.createVertexArray();
            if (bgVao) {
              gl.bindVertexArray(bgVao);
              gl.bindBuffer(gl.ARRAY_BUFFER, this.quadBuf);
              const bgQuadLoc = gl.getAttribLocation(bgProg, 'aQuadPos');
              gl.enableVertexAttribArray(bgQuadLoc);
              gl.vertexAttribPointer(bgQuadLoc, 2, gl.FLOAT, false, 0, 0);
              gl.bindVertexArray(null);
              this.bgProgram = bgProg;
              this.bgVao = bgVao;
              gl.useProgram(bgProg);
              for (const u of ['uResolution', 'uTime', 'uAtlas', 'uAtlasCount', 'uRainColor', 'uCellPx']) {
                this.bgUniforms[u] = gl.getUniformLocation(bgProg, u);
              }
              gl.uniform1i(this.bgUniforms.uAtlas, 0);
            } else {
              gl.deleteProgram(bgProg);
            }
          } else {
            gl.deleteProgram(bgProg);
          }
        }
      } catch {
        // Non-fatal: portrait Matrix rain still runs cleanly even if bg pass fails
      }

      return true;
    } catch {
      this.dispose();
      return false;
    }
  }

  isAttached(): boolean {
    return Boolean(this.gl && this.program && this.vao);
  }

  buildGlyphAtlas(glyphs: string[]) {
    const gl = this.gl;
    if (!gl || glyphs.length === 0) return;

    const key = glyphs.join('\u0000');
    if (this.atlasTex && this.atlasKey === key) return;

    const count = glyphs.length;
    // Crisp 128x128 isolated slices (~1.2 MB VRAM for 20 glyphs) for razor-sharp HiDPI & fullscreen clarity
    const cellSize = 128;
    const sliceCanvas = document.createElement('canvas');
    sliceCanvas.width = cellSize;
    sliceCanvas.height = cellSize;
    const ctx = sliceCanvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return;

    // Recreate texture object cleanly when glyph count/set changes to avoid driver mipmap pyramid leaks
    if (this.atlasTex) {
      gl.deleteTexture(this.atlasTex);
      this.atlasTex = null;
    }
    this.atlasTex = gl.createTexture();
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D_ARRAY, this.atlasTex);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    gl.texImage3D(
      gl.TEXTURE_2D_ARRAY,
      0,
      gl.RGBA8,
      cellSize,
      cellSize,
      count,
      0,
      gl.RGBA,
      gl.UNSIGNED_BYTE,
      null
    );

    ctx.font = '700 100px "JetBrains Mono", ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#ffffff';

    for (let i = 0; i < count; i++) {
      ctx.clearRect(0, 0, cellSize, cellSize);
      ctx.fillText(glyphs[i], cellSize * 0.5, cellSize * 0.51);

      // Bake gentle coverage curve into alpha once using precomputed LUT so fragment shader skips pow()
      const img = ctx.getImageData(0, 0, cellSize, cellSize);
      const data = img.data;
      for (let p = 0; p < data.length; p += 4) {
        const a = data[p + 3];
        if (a > 0) {
          data[p] = 255;
          data[p + 1] = 255;
          data[p + 2] = 255;
          data[p + 3] = GLYPH_ALPHA_LUT[a];
        }
      }

      gl.texSubImage3D(
        gl.TEXTURE_2D_ARRAY,
        0,
        0,
        0,
        i,
        cellSize,
        cellSize,
        1,
        gl.RGBA,
        gl.UNSIGNED_BYTE,
        img
      );
    }

    gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.generateMipmap(gl.TEXTURE_2D_ARRAY);

    sliceCanvas.width = 0;
    sliceCanvas.height = 0;
    this.atlasKey = key;
    this.atlasCount = count;
    this.lastStaticKey = '';
  }

  invalidateAtlas() {
    this.atlasKey = '';
  }

  private writeBuffer(buf: WebGLBuffer | null, data: Float32Array, usage: number) {
    const gl = this.gl;
    if (!gl || !buf) return;
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    const neededBytes = data.byteLength;
    const existingBytes = this.bufCaps.get(buf) ?? 0;
    if (neededBytes <= existingBytes && existingBytes > 0) {
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, data);
    } else {
      gl.bufferData(gl.ARRAY_BUFFER, data, usage);
      this.bufCaps.set(buf, neededBytes);
    }
  }

  uploadParticles(payload: WebGLParticlePayload, zeroDisp: Float32Array) {
    const gl = this.gl;
    if (!gl) return;
    this.particleCount = payload.count;
    this.buildGlyphAtlas(payload.glyphs);
    this.lastStaticKey = '';

    this.writeBuffer(this.startBuf, payload.startPos, gl.STATIC_DRAW);
    this.writeBuffer(this.ctrlBuf, payload.ctrlPos, gl.STATIC_DRAW);
    this.writeBuffer(this.targetBuf, payload.targetPos, gl.STATIC_DRAW);
    this.writeBuffer(this.timingBuf, payload.timing, gl.STATIC_DRAW);
    this.writeBuffer(this.metaBuf, payload.meta, gl.STATIC_DRAW);
    this.writeBuffer(this.colorBuf, payload.colors, gl.STATIC_DRAW);
    this.writeBuffer(this.dispBuf, zeroDisp, gl.DYNAMIC_DRAW);
  }

  uploadColors(colors: Float32Array) {
    const gl = this.gl;
    if (!gl) return;
    this.writeBuffer(this.colorBuf, colors, gl.STATIC_DRAW);
  }

  uploadDisplacements(dispInterleaved: Float32Array) {
    const gl = this.gl;
    if (!gl || !this.dispBuf) return;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.dispBuf);
    const existingBytes = this.bufCaps.get(this.dispBuf) ?? 0;
    if (dispInterleaved.byteLength <= existingBytes && existingBytes > 0) {
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, dispInterleaved);
    } else {
      gl.bufferData(gl.ARRAY_BUFFER, dispInterleaved, gl.DYNAMIC_DRAW);
      this.bufCaps.set(this.dispBuf, dispInterleaved.byteLength);
    }
  }

  resizeBackingStore(width: number, height: number, dpr: number) {
    const gl = this.gl;
    const canvas = this.canvas;
    if (!gl || !canvas) return;
    const targetW = Math.round(width * dpr);
    const targetH = Math.round(height * dpr);
    if (targetW !== this.lastViewportW || targetH !== this.lastViewportH || canvas.width !== targetW || canvas.height !== targetH) {
      canvas.width = targetW;
      canvas.height = targetH;
      this.lastViewportW = targetW;
      this.lastViewportH = targetH;
      gl.viewport(0, 0, targetW, targetH);
      this.lastStaticKey = '';
    }
  }

  clear(background: BackgroundMode) {
    const gl = this.gl;
    if (!gl) return;
    if (this.lastBg !== background) {
      this.lastBg = background;
      if (background === 'black') {
        gl.clearColor(0, 0, 0, 1);
      } else if (background === 'dark-grey') {
        gl.clearColor(22 / 255, 22 / 255, 24 / 255, 1);
      } else {
        gl.clearColor(0, 0, 0, 0);
      }
    }
    gl.clear(gl.COLOR_BUFFER_BIT);
  }

  render(params: WebGLFrameParams) {
    const gl = this.gl;
    const prog = this.program;
    const vao = this.vao;
    if (!gl || !prog || !vao || !this.atlasTex || this.particleCount === 0) {
      this.clear(params.background);
      return;
    }

    this.clear(params.background);

    // Draw subtle atmospheric full-canvas Matrix rain behind the portrait on opaque backgrounds
    if (
      params.matrixMode &&
      params.background !== 'transparent' &&
      this.bgProgram &&
      this.bgVao
    ) {
      gl.useProgram(this.bgProgram);
      gl.bindVertexArray(this.bgVao);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D_ARRAY, this.atlasTex);
      gl.uniform2f(this.bgUniforms.uResolution, params.width, params.height);
      gl.uniform1f(this.bgUniforms.uTime, params.ambientTime);
      gl.uniform1f(this.bgUniforms.uAtlasCount, this.atlasCount);
      gl.uniform3f(
        this.bgUniforms.uRainColor,
        params.rainColor[0],
        params.rainColor[1],
        params.rainColor[2]
      );
      gl.uniform1f(this.bgUniforms.uCellPx, Math.max(9, Math.min(16, Math.round(params.cellH * 1.25))));
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      gl.bindVertexArray(null);
    }

    gl.useProgram(prog);
    gl.bindVertexArray(vao);

    const fillBoost = params.matrixMode
      ? params.background === 'transparent'
        ? 0
        : 0.34
      : params.background === 'transparent'
        ? 0
        : params.background === 'dark-grey'
          ? 0.38
          : 0.48;
    const staticKey = `${params.width}|${params.height}|${params.dpr}|${params.drawX.toFixed(1)}|${params.drawY.toFixed(1)}|${params.drawW.toFixed(1)}|${params.drawH.toFixed(1)}|${params.spriteW.toFixed(2)}|${params.spriteH.toFixed(2)}|${params.glyphSize.toFixed(2)}|${params.cellW.toFixed(2)}|${params.cellH.toFixed(2)}|${params.style}|${params.glow}|${params.scanlines ? 1 : 0}|${fillBoost}|${params.matrixMode ? 1 : 0}|${params.gridCols}x${params.gridRows}|${this.atlasCount}`;
    if (staticKey !== this.lastStaticKey) {
      this.lastStaticKey = staticKey;
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D_ARRAY, this.atlasTex);
      gl.uniform2f(this.uniforms.uResolution, params.width, params.height);
      gl.uniform4f(this.uniforms.uDrawRect, params.drawX, params.drawY, params.drawW, params.drawH);
      gl.uniform2f(this.uniforms.uSpriteSize, params.spriteW, params.spriteH);
      gl.uniform2f(this.uniforms.uCellSize, params.cellW, params.cellH);
      gl.uniform1f(this.uniforms.uGlyphSize, params.glyphSize);
      const styleInt = params.style === 'assembly' ? 0 : params.style === 'scatter' ? 1 : 2;
      gl.uniform1i(this.uniforms.uStyle, styleInt);
      gl.uniform1f(this.uniforms.uGlow, params.glow / 100);
      gl.uniform1f(this.uniforms.uScanlines, params.scanlines ? 1 : 0);
      gl.uniform1f(this.uniforms.uDpr, params.dpr);
      gl.uniform1f(this.uniforms.uFillBoost, fillBoost);
      gl.uniform1f(this.uniforms.uMatrixMode, params.matrixMode ? 1 : 0);
      gl.uniform2f(this.uniforms.uGridSize, Math.max(1, params.gridCols), Math.max(1, params.gridRows));
      gl.uniform1f(this.uniforms.uAtlasCount, this.atlasCount);
    }

    gl.uniform1f(this.uniforms.uProgress, params.progress);
    gl.uniform1f(this.uniforms.uAmbientTime, params.ambientTime);
    gl.uniform1f(this.uniforms.uMatrixTime, params.ambientTime);

    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, this.particleCount);
    gl.bindVertexArray(null);
  }

  dispose() {
    const gl = this.gl;
    if (gl && !gl.isContextLost()) {
      gl.bindVertexArray(null);
      gl.bindBuffer(gl.ARRAY_BUFFER, null);
      gl.bindTexture(gl.TEXTURE_2D_ARRAY, null);
      gl.useProgram(null);
      for (const b of [
        this.quadBuf,
        this.startBuf,
        this.ctrlBuf,
        this.targetBuf,
        this.timingBuf,
        this.metaBuf,
        this.colorBuf,
        this.dispBuf,
      ]) {
        if (b) gl.deleteBuffer(b);
      }
      if (this.atlasTex) gl.deleteTexture(this.atlasTex);
      if (this.vao) gl.deleteVertexArray(this.vao);
      if (this.program) gl.deleteProgram(this.program);
      if (this.bgVao) gl.deleteVertexArray(this.bgVao);
      if (this.bgProgram) gl.deleteProgram(this.bgProgram);
    }
    this.quadBuf = null;
    this.startBuf = null;
    this.ctrlBuf = null;
    this.targetBuf = null;
    this.timingBuf = null;
    this.metaBuf = null;
    this.colorBuf = null;
    this.dispBuf = null;
    this.bufCaps.clear();
    this.uniforms = {};
    this.bgUniforms = {};
    this.gl = null;
    this.canvas = null;
    this.program = null;
    this.vao = null;
    this.bgProgram = null;
    this.bgVao = null;
    this.atlasTex = null;
    this.atlasKey = '';
    this.atlasCount = 1;
    this.particleCount = 0;
    this.lastViewportW = 0;
    this.lastViewportH = 0;
    this.lastBg = null;
    this.lastStaticKey = '';
  }
}
