/// <reference lib="webworker" />

import { GIFEncoder, quantize, applyPalette } from 'gifenc';
import type { DitheringMode } from '../types/editor';

type PaletteEntry = readonly number[];

export type GifWorkerInMessage =
  | {
      type: 'init';
      width: number;
      height: number;
      maxColors: number;
      dithering: DitheringMode;
      transparent: boolean;
      totalFrames: number;
    }
  | {
      type: 'frame';
      index: number;
      delayMs: number;
      buffer: ArrayBuffer;
    }
  | {
      type: 'finish';
    };

export type GifWorkerOutMessage =
  | {
      type: 'progress';
      encodedFrames: number;
      totalFrames: number;
    }
  | {
      type: 'done';
      buffer: ArrayBuffer;
      frameCount: number;
    }
  | {
      type: 'error';
      message: string;
    };

interface EncoderState {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  gif: any;
  width: number;
  height: number;
  maxColors: number;
  dithering: DitheringMode;
  transparent: boolean;
  totalFrames: number;
  encodedFrames: number;
}

const BAYER_4X4 = [
  0, 8, 2, 10,
  12, 4, 14, 6,
  3, 11, 1, 9,
  15, 7, 13, 5,
];

function clampByte(v: number): number {
  if (v < 0) return 0;
  if (v > 255) return 255;
  return v;
}

function findNearestPaletteIndex(
  r: number,
  g: number,
  b: number,
  palette: readonly PaletteEntry[],
  transparentIndex: number,
  cache: Int16Array
): number {
  const key = ((r >> 3) << 10) | ((g >> 3) << 5) | (b >> 3);
  const cached = cache[key];
  if (cached >= 0) return cached;

  let bestIdx = 0;
  let bestDist = Infinity;

  for (let i = 0; i < palette.length; i++) {
    if (i === transparentIndex) continue;
    const c = palette[i];
    const dr = r - c[0];
    const dg = g - c[1];
    const db = b - c[2];
    const dist = dr * dr + dg * dg + db * db;
    if (dist < bestDist) {
      bestDist = dist;
      bestIdx = i;
      if (dist === 0) break;
    }
  }

  cache[key] = bestIdx;
  return bestIdx;
}

function applyBayerDither(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
  maxColors: number
): Uint8ClampedArray {
  const out = new Uint8ClampedArray(rgba.length);
  const levels = Math.max(2, Math.cbrt(maxColors));
  const spread = (255 / levels) * 0.5;

  for (let y = 0; y < height; y++) {
    const rowOffset = (y & 3) * 4;
    for (let x = 0; x < width; x++) {
      const idx = (y * width + x) * 4;
      const a = rgba[idx + 3];
      if (a < 128) {
        out[idx] = 0;
        out[idx + 1] = 0;
        out[idx + 2] = 0;
        out[idx + 3] = 0;
        continue;
      }
      const threshold = (BAYER_4X4[rowOffset + (x & 3)] / 16 - 0.5) * spread;
      out[idx] = clampByte(rgba[idx] + threshold);
      out[idx + 1] = clampByte(rgba[idx + 1] + threshold);
      out[idx + 2] = clampByte(rgba[idx + 2] + threshold);
      out[idx + 3] = a;
    }
  }
  return out;
}

function applyFloydSteinbergDither(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
  palette: readonly PaletteEntry[],
  transparentIndex: number
): Uint8Array {
  const pixelCount = width * height;
  const indices = new Uint8Array(pixelCount);
  const work = new Float32Array(pixelCount * 3);

  for (let i = 0; i < pixelCount; i++) {
    const src = i * 4;
    const dst = i * 3;
    work[dst] = rgba[src];
    work[dst + 1] = rgba[src + 1];
    work[dst + 2] = rgba[src + 2];
  }

  const cache = new Int16Array(32768);
  cache.fill(-1);

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const p = y * width + x;
      const alpha = rgba[p * 4 + 3];

      if (transparentIndex >= 0 && alpha < 128) {
        indices[p] = transparentIndex;
        continue;
      }

      const wIdx = p * 3;
      const oldR = clampByte(Math.round(work[wIdx]));
      const oldG = clampByte(Math.round(work[wIdx + 1]));
      const oldB = clampByte(Math.round(work[wIdx + 2]));

      const palIdx = findNearestPaletteIndex(
        oldR,
        oldG,
        oldB,
        palette,
        transparentIndex,
        cache
      );
      indices[p] = palIdx;

      const chosen = palette[palIdx];
      const errR = oldR - chosen[0];
      const errG = oldG - chosen[1];
      const errB = oldB - chosen[2];

      if (x + 1 < width) {
        const n = (p + 1) * 3;
        work[n] += errR * (7 / 16);
        work[n + 1] += errG * (7 / 16);
        work[n + 2] += errB * (7 / 16);
      }
      if (y + 1 < height) {
        if (x > 0) {
          const n = (p + width - 1) * 3;
          work[n] += errR * (3 / 16);
          work[n + 1] += errG * (3 / 16);
          work[n + 2] += errB * (3 / 16);
        }
        {
          const n = (p + width) * 3;
          work[n] += errR * (5 / 16);
          work[n + 1] += errG * (5 / 16);
          work[n + 2] += errB * (5 / 16);
        }
        if (x + 1 < width) {
          const n = (p + width + 1) * 3;
          work[n] += errR * (1 / 16);
          work[n + 1] += errG * (1 / 16);
          work[n + 2] += errB * (1 / 16);
        }
      }
    }
  }

  return indices;
}

let state: EncoderState | null = null;

self.onmessage = (event: MessageEvent<GifWorkerInMessage>) => {
  const msg = event.data;

  try {
    if (msg.type === 'init') {
      state = {
        gif: GIFEncoder(),
        width: msg.width,
        height: msg.height,
        maxColors: Math.max(2, Math.min(256, msg.maxColors)),
        dithering: msg.dithering,
        transparent: msg.transparent,
        totalFrames: msg.totalFrames,
        encodedFrames: 0,
      };
      return;
    }

    if (msg.type === 'frame') {
      if (!state) {
        throw new Error('GIF 編碼器尚未初始化');
      }

      const rgba = new Uint8ClampedArray(msg.buffer);
      const format = state.transparent ? 'rgba4444' : 'rgb565';
      const palette = quantize(rgba, state.maxColors, {
        format,
        oneBitAlpha: state.transparent,
        clearAlpha: state.transparent,
        clearAlphaThreshold: 128,
      });

      let transparentIndex = -1;
      if (state.transparent) {
        transparentIndex = palette.findIndex(
          (c) => c.length >= 4 && c[3] === 0
        );
      }

      let indexedPixels: Uint8Array;
      if (state.dithering === 'floyd-steinberg') {
        indexedPixels = applyFloydSteinbergDither(
          rgba,
          state.width,
          state.height,
          palette,
          transparentIndex
        );
      } else if (state.dithering === 'bayer') {
        const dithered = applyBayerDither(
          rgba,
          state.width,
          state.height,
          state.maxColors
        );
        indexedPixels = applyPalette(dithered, palette, format);
      } else {
        indexedPixels = applyPalette(rgba, palette, format);
      }

      const writeOptions: Record<string, unknown> = {
        palette,
        delay: Math.max(20, Math.round(msg.delayMs)),
      };

      if (msg.index === 0) {
        writeOptions.repeat = 0;
      }
      if (state.transparent && transparentIndex >= 0) {
        writeOptions.transparent = true;
        writeOptions.transparentIndex = transparentIndex;
        writeOptions.dispose = 2;
      }

      state.gif.writeFrame(
        indexedPixels,
        state.width,
        state.height,
        writeOptions
      );

      state.encodedFrames += 1;
      const progressMsg: GifWorkerOutMessage = {
        type: 'progress',
        encodedFrames: state.encodedFrames,
        totalFrames: state.totalFrames,
      };
      self.postMessage(progressMsg);
      return;
    }

    if (msg.type === 'finish') {
      if (!state) {
        throw new Error('GIF 編碼器尚未初始化');
      }

      state.gif.finish();
      const bytes: Uint8Array = state.gif.bytes();
      const copy = new Uint8Array(bytes.byteLength);
      copy.set(bytes);

      const doneMsg: GifWorkerOutMessage = {
        type: 'done',
        buffer: copy.buffer,
        frameCount: state.encodedFrames,
      };
      self.postMessage(doneMsg, [copy.buffer]);
      state = null;
    }
  } catch (err) {
    const message =
      err instanceof Error ? err.message : 'GIF 編碼過程發生未知錯誤';
    const errorMsg: GifWorkerOutMessage = {
      type: 'error',
      message,
    };
    self.postMessage(errorMsg);
    state = null;
  }
};
