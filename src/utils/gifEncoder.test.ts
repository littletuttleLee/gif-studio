import { describe, expect, it } from 'vitest';
import { GIFEncoder, quantize, applyPalette } from 'gifenc';

describe('gifenc GIF encoding', () => {
  it('encodes RGBA frames into a valid GIF89a binary with non-empty output', () => {
    const width = 16;
    const height = 16;
    const gif = GIFEncoder();

    for (let frameIdx = 0; frameIdx < 2; frameIdx++) {
      const rgba = new Uint8ClampedArray(width * height * 4);
      for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
          const i = (y * width + x) * 4;
          rgba[i] = (x * 16 + frameIdx * 40) % 256;
          rgba[i + 1] = (y * 16) % 256;
          rgba[i + 2] = 180;
          rgba[i + 3] = 255;
        }
      }

      const palette = quantize(rgba, 64, { format: 'rgb565' });
      const index = applyPalette(rgba, palette, 'rgb565');

      gif.writeFrame(index, width, height, {
        palette,
        delay: 100,
        repeat: frameIdx === 0 ? 0 : undefined,
      });
    }

    gif.finish();
    const bytes: Uint8Array = gif.bytes();

    expect(bytes).toBeInstanceOf(Uint8Array);
    expect(bytes.length).toBeGreaterThan(20);

    // GIF89a header: 'G' 'I' 'F' '8' '9' 'a'
    expect(Array.from(bytes.slice(0, 6))).toEqual([
      0x47, 0x49, 0x46, 0x38, 0x39, 0x61,
    ]);

    // GIF trailer byte
    expect(bytes[bytes.length - 1]).toBe(0x3b);
  });

  it('supports transparent frames using rgba4444 quantization', () => {
    const width = 8;
    const height = 8;
    const rgba = new Uint8ClampedArray(width * height * 4);

    // Top half transparent, bottom half solid indigo
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const i = (y * width + x) * 4;
        if (y < 4) {
          rgba[i] = 0;
          rgba[i + 1] = 0;
          rgba[i + 2] = 0;
          rgba[i + 3] = 0;
        } else {
          rgba[i] = 99;
          rgba[i + 1] = 102;
          rgba[i + 2] = 241;
          rgba[i + 3] = 255;
        }
      }
    }

    const palette = quantize(rgba, 32, {
      format: 'rgba4444',
      oneBitAlpha: true,
      clearAlpha: true,
      clearAlphaThreshold: 128,
    });
    const transparentIndex = palette.findIndex((c) => c.length >= 4 && c[3] === 0);
    const index = applyPalette(rgba, palette, 'rgba4444');

    const gif = GIFEncoder();
    gif.writeFrame(index, width, height, {
      palette,
      delay: 80,
      repeat: 0,
      transparent: transparentIndex >= 0,
      transparentIndex: transparentIndex >= 0 ? transparentIndex : 0,
      dispose: 2,
    });
    gif.finish();

    const bytes: Uint8Array = gif.bytes();
    expect(Array.from(bytes.slice(0, 6))).toEqual([
      0x47, 0x49, 0x46, 0x38, 0x39, 0x61,
    ]);
    expect(bytes[bytes.length - 1]).toBe(0x3b);
  });
});
