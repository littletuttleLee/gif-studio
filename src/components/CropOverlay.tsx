import { useCallback, useEffect, useRef, useState } from 'react';
import type { CropRect } from '../types/editor';

interface CropOverlayProps {
  crop: CropRect;
  videoWidth: number;
  videoHeight: number;
  aspectRatio: number | null;
  onChange: (next: CropRect) => void;
}

type HandleDir = 'move' | 'nw' | 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w';

interface DragState {
  dir: HandleDir;
  startX: number;
  startY: number;
  initial: CropRect;
}

const MIN_CROP_NORM = 0.05;

export function CropOverlay({
  crop,
  videoWidth,
  videoHeight,
  aspectRatio,
  onChange,
}: CropOverlayProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [drag, setDrag] = useState<DragState | null>(null);

  const startDrag = useCallback(
    (dir: HandleDir) => (e: React.PointerEvent) => {
      e.preventDefault();
      e.stopPropagation();
      setDrag({
        dir,
        startX: e.clientX,
        startY: e.clientY,
        initial: { ...crop },
      });
    },
    [crop]
  );

  useEffect(() => {
    if (!drag) return;

    const videoAspect = videoWidth > 0 && videoHeight > 0 ? videoWidth / videoHeight : 16 / 9;

    const handleMove = (e: PointerEvent) => {
      const container = containerRef.current;
      if (!container) return;
      const rect = container.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;

      const dx = (e.clientX - drag.startX) / rect.width;
      const dy = (e.clientY - drag.startY) / rect.height;
      const init = drag.initial;

      if (drag.dir === 'move') {
        const nextX = Math.max(0, Math.min(1 - init.width, init.x + dx));
        const nextY = Math.max(0, Math.min(1 - init.height, init.y + dy));
        onChange({ ...init, x: nextX, y: nextY });
        return;
      }

      let left = init.x;
      let top = init.y;
      let right = init.x + init.width;
      let bottom = init.y + init.height;

      if (drag.dir.includes('w')) {
        left = Math.max(0, Math.min(right - MIN_CROP_NORM, init.x + dx));
      }
      if (drag.dir.includes('e')) {
        right = Math.min(1, Math.max(left + MIN_CROP_NORM, init.x + init.width + dx));
      }
      if (drag.dir.includes('n')) {
        top = Math.max(0, Math.min(bottom - MIN_CROP_NORM, init.y + dy));
      }
      if (drag.dir.includes('s')) {
        bottom = Math.min(1, Math.max(top + MIN_CROP_NORM, init.y + init.height + dy));
      }

      let width = right - left;
      let height = bottom - top;

      // Enforce aspect ratio in pixel space: (width * videoW) / (height * videoH) = aspectRatio
      // => width / height = aspectRatio / videoAspect
      if (aspectRatio && aspectRatio > 0) {
        const normRatio = aspectRatio / videoAspect;
        const drivingVertical = drag.dir === 'n' || drag.dir === 's';

        if (drivingVertical) {
          width = height * normRatio;
          if (left + width > 1) {
            width = 1 - left;
            height = width / normRatio;
          }
          if (drag.dir.includes('n')) {
            top = bottom - height;
          }
        } else {
          height = width / normRatio;
          if (drag.dir.includes('n')) {
            top = bottom - height;
            if (top < 0) {
              top = 0;
              height = bottom;
              width = height * normRatio;
              if (drag.dir.includes('w')) left = right - width;
            }
          } else {
            if (top + height > 1) {
              height = 1 - top;
              width = height * normRatio;
              if (drag.dir.includes('w')) left = right - width;
            }
          }
        }
      }

      left = Math.max(0, Math.min(1 - MIN_CROP_NORM, left));
      top = Math.max(0, Math.min(1 - MIN_CROP_NORM, top));
      width = Math.max(MIN_CROP_NORM, Math.min(1 - left, width));
      height = Math.max(MIN_CROP_NORM, Math.min(1 - top, height));

      onChange({ x: left, y: top, width, height });
    };

    const handleUp = () => setDrag(null);

    window.addEventListener('pointermove', handleMove);
    window.addEventListener('pointerup', handleUp);
    return () => {
      window.removeEventListener('pointermove', handleMove);
      window.removeEventListener('pointerup', handleUp);
    };
  }, [aspectRatio, drag, onChange, videoHeight, videoWidth]);

  const pxW = Math.max(1, Math.round(crop.width * videoWidth));
  const pxH = Math.max(1, Math.round(crop.height * videoHeight));

  const leftPct = crop.x * 100;
  const topPct = crop.y * 100;
  const widthPct = crop.width * 100;
  const heightPct = crop.height * 100;
  const rightPct = Math.max(0, 100 - leftPct - widthPct);
  const bottomPct = Math.max(0, 100 - topPct - heightPct);

  const handles: { dir: HandleDir; className: string }[] = [
    { dir: 'nw', className: '-top-1.5 -left-1.5 cursor-nwse-resize' },
    { dir: 'n', className: '-top-1.5 left-1/2 -translate-x-1/2 cursor-ns-resize' },
    { dir: 'ne', className: '-top-1.5 -right-1.5 cursor-nesw-resize' },
    { dir: 'e', className: 'top-1/2 -right-1.5 -translate-y-1/2 cursor-ew-resize' },
    { dir: 'se', className: '-bottom-1.5 -right-1.5 cursor-nwse-resize' },
    { dir: 's', className: '-bottom-1.5 left-1/2 -translate-x-1/2 cursor-ns-resize' },
    { dir: 'sw', className: '-bottom-1.5 -left-1.5 cursor-nesw-resize' },
    { dir: 'w', className: 'top-1/2 -left-1.5 -translate-y-1/2 cursor-ew-resize' },
  ];

  return (
    <div ref={containerRef} className="absolute inset-0 select-none">
      {/* Dark Outside Mask (4 regions) */}
      <div
        className="pointer-events-none absolute inset-x-0 top-0 bg-black/65"
        style={{ height: `${topPct}%` }}
      />
      <div
        className="pointer-events-none absolute inset-x-0 bottom-0 bg-black/65"
        style={{ height: `${bottomPct}%` }}
      />
      <div
        className="pointer-events-none absolute left-0 bg-black/65"
        style={{ top: `${topPct}%`, height: `${heightPct}%`, width: `${leftPct}%` }}
      />
      <div
        className="pointer-events-none absolute right-0 bg-black/65"
        style={{ top: `${topPct}%`, height: `${heightPct}%`, width: `${rightPct}%` }}
      />

      {/* Interactive Crop Box */}
      <div
        onPointerDown={startDrag('move')}
        className="absolute cursor-move border-2 border-indigo-400 shadow-[0_0_0_1px_rgba(0,0,0,0.6)]"
        style={{
          left: `${leftPct}%`,
          top: `${topPct}%`,
          width: `${widthPct}%`,
          height: `${heightPct}%`,
        }}
      >
        {/* Rule of Thirds Grid */}
        <div className="pointer-events-none absolute inset-0">
          <div className="absolute inset-y-0 left-1/3 w-px bg-white/20" />
          <div className="absolute inset-y-0 left-2/3 w-px bg-white/20" />
          <div className="absolute inset-x-0 top-1/3 h-px bg-white/20" />
          <div className="absolute inset-x-0 top-2/3 h-px bg-white/20" />
        </div>

        {/* Pixel Dimensions Badge */}
        <div className="pointer-events-none absolute left-2 top-2 rounded-md border border-indigo-400/40 bg-[#0b0d12]/85 px-2 py-0.5 font-mono text-[11px] font-medium text-indigo-200 shadow tabular-nums backdrop-blur-sm">
          {pxW} × {pxH} px
        </div>

        {/* 8 Interactive Drag Handles */}
        {handles.map((h) => (
          <div
            key={h.dir}
            onPointerDown={startDrag(h.dir)}
            className={`absolute h-3.5 w-3.5 rounded-sm border-2 border-indigo-400 bg-white shadow transition hover:scale-125 ${h.className}`}
          />
        ))}
      </div>
    </div>
  );
}
