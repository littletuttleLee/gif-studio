/// <reference types="vite/client" />

declare module 'gifenc' {
  export type PaletteColor = [number, number, number] | [number, number, number, number];
  export type QuantizeFormat = 'rgb565' | 'rgb444' | 'rgba4444';

  export interface GIFEncoderOptions {
    initialCapacity?: number;
    auto?: boolean;
  }

  export interface WriteFrameOptions {
    transparent?: boolean;
    transparentIndex?: number;
    delay?: number;
    palette?: PaletteColor[] | null;
    repeat?: number;
    colorDepth?: number;
    dispose?: number;
    first?: boolean;
  }

  export interface GIFEncoderInstance {
    reset(): void;
    finish(): void;
    bytes(): Uint8Array;
    bytesView(): Uint8Array;
    readonly buffer: ArrayBuffer;
    readonly stream: unknown;
    writeHeader(): void;
    writeFrame(
      index: Uint8Array,
      width: number,
      height: number,
      opts?: WriteFrameOptions
    ): void;
  }

  export interface QuantizeOptions {
    format?: QuantizeFormat;
    oneBitAlpha?: boolean | number;
    clearAlpha?: boolean;
    clearAlphaColor?: number;
    clearAlphaThreshold?: number;
    useSqrt?: boolean;
  }

  export interface PrequantizeOptions {
    roundRGB?: number;
    roundAlpha?: number;
    oneBitAlpha?: boolean | number | null;
  }

  export function GIFEncoder(opts?: GIFEncoderOptions): GIFEncoderInstance;
  export function quantize(
    rgba: Uint8Array | Uint8ClampedArray,
    maxColors: number,
    opts?: QuantizeOptions
  ): PaletteColor[];
  export function prequantize(
    rgba: Uint8Array | Uint8ClampedArray,
    opts?: PrequantizeOptions
  ): void;
  export function applyPalette(
    rgba: Uint8Array | Uint8ClampedArray,
    palette: PaletteColor[],
    format?: QuantizeFormat
  ): Uint8Array;
  export function nearestColorIndex(
    rgba: Uint8Array | Uint8ClampedArray | number[],
    palette: PaletteColor[]
  ): number;
  export function nearestColor(
    rgba: Uint8Array | Uint8ClampedArray | number[],
    palette: PaletteColor[]
  ): PaletteColor;
  export function nearestColorIndexWithDistance(
    rgba: Uint8Array | Uint8ClampedArray | number[],
    palette: PaletteColor[]
  ): [number, number];
  export function snapColorsToPalette(
    palette: PaletteColor[],
    knownColors: PaletteColor[],
    threshold?: number
  ): void;

  export default GIFEncoder;
}
