import type {
  BackgroundPreset,
  CropRect,
  ExportPresetId,
  ExportSettings,
  FrameStyle,
  ShadowLevel,
} from '../types/editor';

export const BACKGROUND_PRESETS: BackgroundPreset[] = [
  {
    id: 'aurora',
    name: '極光紫',
    type: 'gradient',
    css: 'linear-gradient(135deg, #6366f1 0%, #8b5cf6 50%, #ec4899 100%)',
    colors: ['#6366f1', '#8b5cf6', '#ec4899'],
    angle: 135,
  },
  {
    id: 'sunset',
    name: '日落橘',
    type: 'gradient',
    css: 'linear-gradient(135deg, #f97316 0%, #ef4444 50%, #ec4899 100%)',
    colors: ['#f97316', '#ef4444', '#ec4899'],
    angle: 135,
  },
  {
    id: 'ocean',
    name: '深海藍',
    type: 'gradient',
    css: 'linear-gradient(135deg, #0ea5e9 0%, #2563eb 55%, #1e1b4b 100%)',
    colors: ['#0ea5e9', '#2563eb', '#1e1b4b'],
    angle: 135,
  },
  {
    id: 'emerald',
    name: '翡翠青',
    type: 'gradient',
    css: 'linear-gradient(135deg, #10b981 0%, #06b6d4 55%, #0f766e 100%)',
    colors: ['#10b981', '#06b6d4', '#0f766e'],
    angle: 135,
  },
  {
    id: 'midnight',
    name: '午夜黑',
    type: 'gradient',
    css: 'linear-gradient(145deg, #1e293b 0%, #0f172a 55%, #020617 100%)',
    colors: ['#1e293b', '#0f172a', '#020617'],
    angle: 145,
  },
  {
    id: 'peach',
    name: '暖陽粉',
    type: 'gradient',
    css: 'linear-gradient(135deg, #fda4af 0%, #f472b6 50%, #c084fc 100%)',
    colors: ['#fda4af', '#f472b6', '#c084fc'],
    angle: 135,
  },
  {
    id: 'white',
    name: '純淨白',
    type: 'solid',
    css: '#f8fafc',
    colors: ['#f8fafc'],
  },
  {
    id: 'transparent',
    name: '透明背景',
    type: 'transparent',
    css: 'transparent',
  },
];

export const EXPORT_PRESETS: Record<
  Exclude<ExportPresetId, 'custom'>,
  Omit<ExportSettings, 'presetId'> & { label: string; desc: string }
> = {
  high: {
    label: '高畫質展示',
    desc: '20 FPS・960px・256 色・適合產品簡報與部落格',
    fps: 20,
    width: 960,
    maxColors: 256,
    dithering: 'floyd-steinberg',
  },
  github: {
    label: 'GitHub README',
    desc: '15 FPS・800px・128 色・畫質與檔案大小最佳平衡',
    fps: 15,
    width: 800,
    maxColors: 128,
    dithering: 'floyd-steinberg',
  },
  discord: {
    label: 'Discord (<10MB)',
    desc: '12 FPS・640px・128 色・輕鬆符合聊天室上傳限制',
    fps: 12,
    width: 640,
    maxColors: 128,
    dithering: 'bayer',
  },
  tiny: {
    label: '極致輕量',
    desc: '10 FPS・480px・64 色・極速載入、體積最小',
    fps: 10,
    width: 480,
    maxColors: 64,
    dithering: 'none',
  },
};

function toEven(value: number): number {
  return Math.max(2, Math.round(value / 2) * 2);
}

/**
 * Computes even-pixel output dimensions and content bounding box,
 * scaling padding proportionally when targetWidth differs from crop width.
 */
export function computeOutputDimensions(
  videoW: number,
  videoH: number,
  crop: CropRect,
  style: FrameStyle,
  targetWidth: number
): {
  width: number;
  height: number;
  contentX: number;
  contentY: number;
  contentW: number;
  contentH: number;
  padding: number;
} {
  const safeVideoW = Math.max(2, videoW || 1);
  const safeVideoH = Math.max(2, videoH || 1);
  const cropW = Math.max(2, safeVideoW * Math.max(0.01, Math.min(1, crop.width)));
  const cropH = Math.max(2, safeVideoH * Math.max(0.01, Math.min(1, crop.height)));

  const outW = toEven(Math.max(16, targetWidth || cropW));

  if (!style.enabled) {
    const outH = toEven(outW * (cropH / cropW));
    return {
      width: outW,
      height: outH,
      contentX: 0,
      contentY: 0,
      contentW: outW,
      contentH: outH,
      padding: 0,
    };
  }

  const rawPadding = Math.max(0, style.padding);
  const baseTotalW = cropW + rawPadding * 2;
  const scale = outW / baseTotalW;
  const maxPadding = Math.floor(outW * 0.35);
  const padding = Math.min(maxPadding, Math.max(0, Math.round(rawPadding * scale)));

  const contentW = Math.max(2, outW - padding * 2);
  const contentH = Math.max(2, Math.round(contentW * (cropH / cropW)));
  const outH = toEven(contentH + padding * 2);

  const contentX = Math.round((outW - contentW) / 2);
  const contentY = Math.round((outH - contentH) / 2);

  return {
    width: outW,
    height: outH,
    contentX,
    contentY,
    contentW,
    contentH,
    padding,
  };
}

function traceRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
): void {
  const radius = Math.max(0, Math.min(r, w / 2, h / 2));
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.lineTo(x + w - radius, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
  ctx.lineTo(x + w, y + h - radius);
  ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
  ctx.lineTo(x + radius, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - radius);
  ctx.lineTo(x, y + radius);
  ctx.quadraticCurveTo(x, y, x + radius, y);
  ctx.closePath();
}

function getShadowParams(
  level: ShadowLevel,
  scale: number
): { blur: number; offsetY: number; alpha: number } | null {
  switch (level) {
    case 'sm':
      return {
        blur: Math.max(4, 14 * scale),
        offsetY: Math.max(2, 6 * scale),
        alpha: 0.28,
      };
    case 'md':
      return {
        blur: Math.max(8, 28 * scale),
        offsetY: Math.max(4, 12 * scale),
        alpha: 0.42,
      };
    case 'lg':
      return {
        blur: Math.max(14, 48 * scale),
        offsetY: Math.max(6, 20 * scale),
        alpha: 0.58,
      };
    case 'none':
    default:
      return null;
  }
}

function fillGradientBackground(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  colors: string[],
  angleDeg: number
): void {
  const rad = ((angleDeg - 90) * Math.PI) / 180;
  const cx = width / 2;
  const cy = height / 2;
  const halfLen =
    (Math.abs(width * Math.cos(rad)) + Math.abs(height * Math.sin(rad))) / 2;

  const x0 = cx - Math.cos(rad) * halfLen;
  const y0 = cy - Math.sin(rad) * halfLen;
  const x1 = cx + Math.cos(rad) * halfLen;
  const y1 = cy + Math.sin(rad) * halfLen;

  const grad = ctx.createLinearGradient(x0, y0, x1, y1);
  if (colors.length === 1) {
    grad.addColorStop(0, colors[0]);
    grad.addColorStop(1, colors[0]);
  } else {
    colors.forEach((color, idx) => {
      grad.addColorStop(idx / (colors.length - 1), color);
    });
  }

  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, width, height);
}

/**
 * Renders a single video/image frame onto a 2D canvas with WYSIWYG parity
 * for both live preview and GIF export: background, drop shadow, rounded clip,
 * and cropped video region.
 */
export function renderFrameToCanvas(
  ctx: CanvasRenderingContext2D,
  source: CanvasImageSource,
  videoW: number,
  videoH: number,
  crop: CropRect,
  style: FrameStyle,
  outW: number,
  outH: number
): void {
  ctx.clearRect(0, 0, outW, outH);

  const safeVideoW = Math.max(1, videoW);
  const safeVideoH = Math.max(1, videoH);

  const sx = Math.max(0, Math.min(safeVideoW - 1, crop.x * safeVideoW));
  const sy = Math.max(0, Math.min(safeVideoH - 1, crop.y * safeVideoH));
  const sw = Math.max(1, Math.min(safeVideoW - sx, crop.width * safeVideoW));
  const sh = Math.max(1, Math.min(safeVideoH - sy, crop.height * safeVideoH));

  if (!style.enabled) {
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(source, sx, sy, sw, sh, 0, 0, outW, outH);
    return;
  }

  const preset =
    BACKGROUND_PRESETS.find((p) => p.id === style.backgroundId) ??
    BACKGROUND_PRESETS[0];

  if (preset.type === 'gradient' && preset.colors && preset.colors.length > 0) {
    fillGradientBackground(ctx, outW, outH, preset.colors, preset.angle ?? 135);
  } else if (preset.type === 'solid') {
    ctx.fillStyle = preset.colors?.[0] ?? preset.css;
    ctx.fillRect(0, 0, outW, outH);
  }

  const dims = computeOutputDimensions(safeVideoW, safeVideoH, crop, style, outW);
  const scaleX = outW / Math.max(1, dims.width);
  const scaleY = outH / Math.max(1, dims.height);

  const contentX = dims.contentX * scaleX;
  const contentY = dims.contentY * scaleY;
  const contentW = dims.contentW * scaleX;
  const contentH = dims.contentH * scaleY;

  const radiusScale = contentW / Math.max(1, sw);
  const scaledRadius = Math.max(
    0,
    Math.min(style.borderRadius * Math.min(1.5, Math.max(0.35, radiusScale)), Math.min(contentW, contentH) / 2)
  );

  const shadow = getShadowParams(style.shadowLevel, outW / 800);
  if (shadow) {
    ctx.save();
    ctx.shadowColor = `rgba(0, 0, 0, ${shadow.alpha})`;
    ctx.shadowBlur = shadow.blur;
    ctx.shadowOffsetX = 0;
    ctx.shadowOffsetY = shadow.offsetY;
    traceRoundedRect(ctx, contentX, contentY, contentW, contentH, scaledRadius);
    ctx.fillStyle = '#000000';
    ctx.fill();
    ctx.restore();
  }

  ctx.save();
  traceRoundedRect(ctx, contentX, contentY, contentW, contentH, scaledRadius);
  ctx.clip();
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(source, sx, sy, sw, sh, contentX, contentY, contentW, contentH);
  ctx.restore();

  if (preset.type !== 'transparent') {
    ctx.save();
    traceRoundedRect(ctx, contentX, contentY, contentW, contentH, scaledRadius);
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.14)';
    ctx.lineWidth = Math.max(1, outW / 800);
    ctx.stroke();
    ctx.restore();
  }
}
