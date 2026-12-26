export type DensityLevel = 'low' | 'medium' | 'high' | 'ultra';
export type AnimationSpeed = 'slow' | 'normal' | 'fast';
export type CharacterSize = 'small' | 'medium' | 'large';
export type AnimationStyle = 'assembly' | 'scatter' | 'dissolve';
export type BackgroundMode = 'black' | 'dark-grey' | 'transparent';
export type ColorMode = 'original' | 'monochrome' | 'amber' | 'emerald' | 'thermal' | 'custom';
export type CharsetPreset = 'classic' | 'blocks' | 'dots' | 'binary' | 'katakana' | 'custom';
export type CursorMode =
  | 'off'
  | 'repel'
  | 'swirl'
  | 'attract'
  | 'ripple'
  | 'magnetic'
  | 'scatter'
  | 'drag'
  | 'spotlight';
export type ViewMode = 'ascii' | 'split' | 'original';
export type ExportAspect = 'match' | 'reels';
export type ExportVideoFormat = 'webm' | 'mp4';
export type ExportLoopMode = 'once' | 'boomerang';
export type ExportFps = 30 | 60 | 120;

/**
 * Character density ramp ordered from visually heaviest glyph to lightest / blank.
 */
export const ASCII_RAMP_DENSE_TO_LIGHT = [
  '@', '#', 'W', '$', '8', '&', 'B', 'O', 'M', 'Q',
  '0', 'X', '*', 'o', '+', '=', '-', ':', '.', ' ',
] as const;

export const ASCII_RAMP_STRING = ASCII_RAMP_DENSE_TO_LIGHT.join('');

export const CHARSET_PRESETS: Record<Exclude<CharsetPreset, 'custom'>, { label: string; ramp: string[]; preview: string }> = {
  classic: {
    label: 'Classic',
    ramp: [...ASCII_RAMP_DENSE_TO_LIGHT],
    preview: '@#W$8&*+=-:.',
  },
  blocks: {
    label: 'Blocks',
    ramp: ['█', '▓', '▒', '░', '·', ' '],
    preview: '█▓▒░·',
  },
  dots: {
    label: 'Dots',
    ramp: ['●', '◉', '◎', '○', '•', '·', ' '],
    preview: '●◉◎○•·',
  },
  binary: {
    label: 'Binary',
    ramp: ['1', '0', '·', ' '],
    preview: '10·',
  },
  katakana: {
    label: 'Matrix',
    ramp: [
      '$', '8', 'H', 'X', 'N', 'Z', '0', '9', '5', '4',
      '3', '2', 'Y', '7', '1', '*', '+', '=', ':', '-', '.', ' ',
    ],
    preview: '01ZHXN$=+:.-',
  },
};

export interface ImageAdjustments {
  /** -40 to +40 */
  brightness: number;
  /** 0.6 to 1.8 */
  contrast: number;
  /** 0.0 to 2.0 */
  saturation: number;
  /** 0 to 100 phosphor bloom intensity */
  glow: number;
  /** Subtle horizontal CRT scanlines */
  scanlines: boolean;
}

export const DEFAULT_ADJUSTMENTS: ImageAdjustments = {
  brightness: 0,
  contrast: 1.0,
  saturation: 1.0,
  glow: 0,
  scanlines: false,
};

export interface AsciiSettings {
  density: DensityLevel;
  speed: AnimationSpeed;
  charSize: CharacterSize;
  animationStyle: AnimationStyle;
  background: BackgroundMode;
  colorMode: ColorMode;
  customColor: string;
  charsetPreset: CharsetPreset;
  customWord: string;
  cursorMode: CursorMode;
  adjustments: ImageAdjustments;
  /**
   * When true, dark canvas highlights map to dense glyphs (@ # W) for crisp photographic likeness.
   * When false, darker regions receive dense glyphs (@ # W) matching classic light-paper polarity.
   */
  preserveHighlightsOnDark: boolean;
}

export const DEFAULT_SETTINGS: AsciiSettings = {
  density: 'high',
  speed: 'normal',
  charSize: 'medium',
  animationStyle: 'assembly',
  background: 'black',
  colorMode: 'original',
  customColor: '#38bdf8',
  charsetPreset: 'classic',
  customWord: 'ASCII',
  cursorMode: 'repel',
  adjustments: DEFAULT_ADJUSTMENTS,
  preserveHighlightsOnDark: true,
};

export interface SourceImageMeta {
  name: string;
  width: number;
  height: number;
  sizeBytes: number;
  mimeType: string;
  objectUrl: string;
  isSample?: boolean;
}

export interface AsciiGridData {
  cols: number;
  rows: number;
  aspectRatio: number;
  totalCells: number;
  activeCount: number;
  activeCol: Uint16Array;
  activeRow: Uint16Array;
  activeR: Uint8Array;
  activeG: Uint8Array;
  activeB: Uint8Array;
  activeLum: Uint8Array;
  activeCharIdx: Uint8Array;
  fullCharIdx: Uint8Array;
  /** Actual character ramp used for this grid (supports custom words & presets) */
  ramp: string[];
  /** True when cells cycle sequentially through a user-typed custom word */
  isWordMode: boolean;
  asciiText: string;
}

export interface SamplePhoto {
  id: string;
  title: string;
  subtitle: string;
  src: string;
  aspect: string;
}

export interface VideoCapabilities {
  webmSupported: boolean;
  webmMimeType: string | null;
  mp4Supported: boolean;
  mp4Codec: string | null;
  mp4Reason?: string;
}
