import { useCallback, useEffect, useRef } from 'react';
import {
  Check,
  ChevronLeft,
  ChevronRight,
  Crop,
  Pause,
  Play,
  Repeat,
  Rewind,
  ArrowLeftRight,
} from 'lucide-react';
import type {
  CropRect,
  ExportSettings,
  FrameStyle,
  LoopMode,
  MediaSourceInfo,
  TimeSegment,
  TimingSettings,
} from '../types/editor';
import { computeOutputDimensions, renderFrameToCanvas } from '../utils/canvasRenderer';
import { formatTime, mapPlaybackTimeToSource } from '../utils/timeline';
import { CropOverlay } from './CropOverlay';

interface PreviewCanvasProps {
  media: MediaSourceInfo;
  timing: TimingSettings;
  segments: TimeSegment[];
  effectiveDuration: number;
  crop: CropRect;
  aspectRatio: number | null;
  style: FrameStyle;
  exportSettings: ExportSettings;
  isCropMode: boolean;
  isPlaying: boolean;
  playbackTime: number;
  currentSourceTime: number;
  onTogglePlay: () => void;
  onStepFrame: (delta: -1 | 1) => void;
  onToggleCropMode: () => void;
  onChangeCrop: (next: CropRect) => void;
  onTickPlayback: (nextPlaybackTime: number, sourceTime: number) => void;
}

const LOOP_MODE_META: Record<LoopMode, { label: string; icon: typeof Repeat }> = {
  normal: { label: '標準循環', icon: Repeat },
  pingpong: { label: '來回 Ping-Pong', icon: ArrowLeftRight },
  reverse: { label: '倒放', icon: Rewind },
};

export function PreviewCanvas({
  media,
  timing,
  segments,
  effectiveDuration,
  crop,
  aspectRatio,
  style,
  exportSettings,
  isCropMode,
  isPlaying,
  playbackTime,
  currentSourceTime,
  onTogglePlay,
  onStepFrame,
  onToggleCropMode,
  onChangeCrop,
  onTickPlayback,
}: PreviewCanvasProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const playbackTimeRef = useRef<number>(playbackTime);
  const lastRafTimeRef = useRef<number | null>(null);

  playbackTimeRef.current = playbackTime;

  const drawCurrentFrame = useCallback(() => {
    const video = videoRef.current;
    const canvas = canvasRef.current;
    if (!video || !canvas || video.readyState < 2) return;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const videoW = media.width || video.videoWidth || 1280;
    const videoH = media.height || video.videoHeight || 720;

    if (isCropMode) {
      // Draw uncropped source video at clean preview resolution so CropOverlay aligns 1:1
      const maxPreviewW = 1200;
      const scale = Math.min(1, maxPreviewW / videoW);
      const outW = Math.max(2, Math.round((videoW * scale) / 2) * 2);
      const outH = Math.max(2, Math.round((videoH * scale) / 2) * 2);
      if (canvas.width !== outW || canvas.height !== outH) {
        canvas.width = outW;
        canvas.height = outH;
      }
      ctx.clearRect(0, 0, outW, outH);
      ctx.drawImage(video, 0, 0, outW, outH);
      return;
    }

    const previewTargetWidth = Math.min(exportSettings.width, 1200);
    const dims = computeOutputDimensions(videoW, videoH, crop, style, previewTargetWidth);
    if (canvas.width !== dims.width || canvas.height !== dims.height) {
      canvas.width = dims.width;
      canvas.height = dims.height;
    }

    renderFrameToCanvas(ctx, video, videoW, videoH, crop, style, dims.width, dims.height);
  }, [crop, exportSettings.width, isCropMode, media.height, media.width, style]);

  // Sync video element's currentTime when paused or scrubbed externally
  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    if (Math.abs(video.currentTime - currentSourceTime) > 0.015) {
      try {
        video.currentTime = Math.max(0, Math.min(media.duration, currentSourceTime));
      } catch {
        // Video metadata may not be ready yet
      }
    } else {
      drawCurrentFrame();
    }
  }, [currentSourceTime, drawCurrentFrame, media.duration]);

  // Redraw whenever visual settings change
  useEffect(() => {
    drawCurrentFrame();
  }, [drawCurrentFrame]);

  // Continuous playback loop respecting cuts, speed, reverse, pingpong, endFreeze
  useEffect(() => {
    if (!isPlaying || isCropMode || effectiveDuration <= 0) {
      lastRafTimeRef.current = null;
      return;
    }

    let rafId = 0;

    const tick = (now: number) => {
      const prevNow = lastRafTimeRef.current ?? now;
      const dt = Math.min(0.1, Math.max(0, (now - prevNow) / 1000));
      lastRafTimeRef.current = now;

      const nextTime = (playbackTimeRef.current + dt) % effectiveDuration;
      playbackTimeRef.current = nextTime;

      const mapped = mapPlaybackTimeToSource(nextTime, segments, timing);
      const video = videoRef.current;
      if (video && video.readyState >= 1) {
        if (!video.seeking && Math.abs(video.currentTime - mapped.sourceTime) > 0.012) {
          video.currentTime = Math.max(0, Math.min(media.duration, mapped.sourceTime));
        }
        drawCurrentFrame();
      }

      onTickPlayback(nextTime, mapped.sourceTime);
      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(rafId);
      lastRafTimeRef.current = null;
    };
  }, [
    drawCurrentFrame,
    effectiveDuration,
    isCropMode,
    isPlaying,
    media.duration,
    onTickPlayback,
    segments,
    timing,
  ]);

  const loopMeta = LOOP_MODE_META[timing.loopMode];
  const LoopIcon = loopMeta.icon;

  return (
    <div className="flex flex-1 min-w-0 flex-col bg-[#0b0d12]">
      {/* Hidden source video */}
      <video
        ref={videoRef}
        src={media.url}
        muted
        playsInline
        preload="auto"
        onLoadedData={drawCurrentFrame}
        onSeeked={drawCurrentFrame}
        className="hidden"
      />

      {/* Center Stage */}
      <div className="relative flex flex-1 min-h-0 items-center justify-center overflow-hidden p-6">
        {isCropMode && (
          <div className="absolute left-1/2 top-3 z-20 -translate-x-1/2 rounded-full border border-indigo-500/40 bg-[#131720]/95 px-4 py-1 text-xs font-medium text-indigo-200 shadow-lg backdrop-blur">
            裁切模式：拖曳邊角控制點或移動選取框以調整輸出範圍
          </div>
        )}

        <div className="relative flex max-h-full max-w-full items-center justify-center">
          <div className="relative inline-flex max-h-full max-w-full overflow-hidden rounded-xl border border-[#232938] shadow-2xl shadow-black/60 checkerboard">
            <canvas
              ref={canvasRef}
              className="block max-h-[calc(100vh-260px)] max-w-full h-auto w-auto object-contain"
            />
            {isCropMode && (
              <CropOverlay
                crop={crop}
                videoWidth={media.width}
                videoHeight={media.height}
                aspectRatio={aspectRatio}
                onChange={onChangeCrop}
              />
            )}
          </div>
        </div>
      </div>

      {/* Bottom Mini Transport Bar */}
      <div className="flex items-center justify-between border-t border-[#232938]/80 bg-[#131720]/70 px-5 py-2.5 backdrop-blur-sm">
        {/* Left: Playback Controls */}
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => onStepFrame(-1)}
            title="上一格 (←)"
            className="flex h-8 w-8 items-center justify-center rounded-lg border border-[#232938] bg-[#0b0d12]/80 text-slate-300 transition hover:border-slate-600 hover:text-white cursor-pointer"
          >
            <ChevronLeft className="h-4 w-4" />
          </button>

          <button
            type="button"
            onClick={onTogglePlay}
            title="播放 / 暫停 (空白鍵)"
            className="flex h-8 w-9 items-center justify-center rounded-lg bg-indigo-500 text-white shadow-md shadow-indigo-500/25 transition hover:bg-indigo-400 cursor-pointer"
          >
            {isPlaying ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4 fill-current" />}
          </button>

          <button
            type="button"
            onClick={() => onStepFrame(1)}
            title="下一格 (→)"
            className="flex h-8 w-8 items-center justify-center rounded-lg border border-[#232938] bg-[#0b0d12]/80 text-slate-300 transition hover:border-slate-600 hover:text-white cursor-pointer"
          >
            <ChevronRight className="h-4 w-4" />
          </button>

          <div className="ml-2 flex items-center gap-1.5 rounded-lg border border-[#232938] bg-[#0b0d12]/80 px-2.5 py-1 font-mono text-xs tabular-nums">
            <span className="text-white">{formatTime(playbackTime)}</span>
            <span className="text-slate-600">/</span>
            <span className="text-slate-400">{formatTime(effectiveDuration)}</span>
          </div>
        </div>

        {/* Center/Right: Loop Mode Badge & Quick Crop Toggle */}
        <div className="flex items-center gap-2.5">
          <div className="hidden items-center gap-1.5 rounded-lg border border-[#232938] bg-[#0b0d12]/80 px-2.5 py-1 text-xs text-slate-300 sm:inline-flex">
            <LoopIcon className="h-3.5 w-3.5 text-indigo-400" />
            <span>{loopMeta.label}</span>
            {timing.speed !== 1 && (
              <span className="ml-1 rounded bg-indigo-500/20 px-1.5 py-0.5 font-mono text-[10px] text-indigo-300 tabular-nums">
                {timing.speed}x
              </span>
            )}
          </div>

          <button
            type="button"
            onClick={onToggleCropMode}
            className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium transition cursor-pointer ${
              isCropMode
                ? 'border-indigo-400 bg-indigo-500/20 text-indigo-200 shadow-sm shadow-indigo-500/20'
                : 'border-[#232938] bg-[#0b0d12]/80 text-slate-300 hover:border-slate-600 hover:text-white'
            }`}
          >
            {isCropMode ? <Check className="h-3.5 w-3.5" /> : <Crop className="h-3.5 w-3.5" />}
            {isCropMode ? '完成裁切' : '裁切畫面'}
          </button>
        </div>
      </div>
    </div>
  );
}
