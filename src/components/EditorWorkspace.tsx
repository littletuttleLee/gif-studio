import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, Film, Sparkles, Upload } from 'lucide-react';
import type {
  CropRect,
  ExportSettings,
  FrameStyle,
  MediaSourceInfo,
  TimingSettings,
} from '../types/editor';
import { BACKGROUND_PRESETS, EXPORT_PRESETS } from '../utils/canvasRenderer';
import {
  buildFramePlan,
  getEffectiveDuration,
  getKeptSegments,
  mapPlaybackTimeToSource,
} from '../utils/timeline';
import { useGifExporter } from '../hooks/useGifExporter';
import { loadVideoFileMetadata } from './LandingCapture';
import { PreviewCanvas } from './PreviewCanvas';
import { InspectorPanel } from './InspectorPanel';
import { Timeline } from './Timeline';
import { ExportModal } from './ExportModal';

interface EditorWorkspaceProps {
  media: MediaSourceInfo;
  onReplaceMedia: (media: MediaSourceInfo) => void;
  onBackToLanding: () => void;
}

const FULL_CROP: CropRect = { x: 0, y: 0, width: 1, height: 1 };

export function EditorWorkspace({
  media,
  onReplaceMedia,
  onBackToLanding,
}: EditorWorkspaceProps) {
  const [timing, setTiming] = useState<TimingSettings>(() => ({
    trimStart: 0,
    trimEnd: media.duration,
    cuts: [],
    speed: 1,
    loopMode: 'normal',
    endFreezeSec: 0,
  }));

  const [crop, setCrop] = useState<CropRect>(FULL_CROP);
  const [aspectRatio, setAspectRatio] = useState<number | null>(null);

  const [style, setStyle] = useState<FrameStyle>(() => ({
    enabled: true,
    backgroundId: BACKGROUND_PRESETS[0]?.id ?? 'aurora',
    padding: 32,
    borderRadius: 16,
    shadowLevel: 'md',
  }));

  const [exportSettings, setExportSettings] = useState<ExportSettings>(() => ({
    fps: EXPORT_PRESETS.high.fps,
    width: EXPORT_PRESETS.high.width,
    maxColors: EXPORT_PRESETS.high.maxColors,
    dithering: EXPORT_PRESETS.high.dithering,
    presetId: 'high',
  }));

  const [isCropMode, setIsCropMode] = useState(false);
  const [isPlaying, setIsPlaying] = useState(true);
  const [playbackTime, setPlaybackTime] = useState(0);
  const [currentSourceTime, setCurrentSourceTime] = useState(0);
  const [isExportModalOpen, setIsExportModalOpen] = useState(false);

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const {
    status: exportStatus,
    progress: exportProgress,
    statusText: exportStatusText,
    result: exportResult,
    error: exportError,
    exportGif,
    cancelExport,
    resetExport,
  } = useGifExporter();

  const segments = useMemo(
    () => getKeptSegments(timing.trimStart, timing.trimEnd, timing.cuts),
    [timing.trimStart, timing.trimEnd, timing.cuts]
  );

  const effectiveDuration = useMemo(
    () => getEffectiveDuration(segments, timing.speed, timing.loopMode, timing.endFreezeSec),
    [segments, timing.speed, timing.loopMode, timing.endFreezeSec]
  );

  const framePlan = useMemo(
    () => buildFramePlan(segments, timing, exportSettings.fps),
    [segments, timing, exportSettings.fps]
  );

  // Clamp playbackTime if effectiveDuration shrinks after trimming/cutting
  useEffect(() => {
    if (effectiveDuration <= 0) {
      setPlaybackTime(0);
      setCurrentSourceTime(timing.trimStart);
      return;
    }
    setPlaybackTime((prev) => {
      const clamped = prev >= effectiveDuration ? 0 : prev;
      const mapped = mapPlaybackTimeToSource(clamped, segments, timing);
      setCurrentSourceTime(mapped.sourceTime);
      return clamped;
    });
  }, [effectiveDuration, segments, timing]);

  const handleTogglePlay = useCallback(() => {
    setIsPlaying((prev) => !prev);
  }, []);

  const handleStepFrame = useCallback(
    (delta: -1 | 1) => {
      setIsPlaying(false);
      if (effectiveDuration <= 0) return;
      const stepSec = 1 / Math.max(1, exportSettings.fps);
      setPlaybackTime((prev) => {
        let next = prev + delta * stepSec;
        if (next < 0) next = Math.max(0, effectiveDuration + next);
        if (next >= effectiveDuration) next = next % effectiveDuration;
        const mapped = mapPlaybackTimeToSource(next, segments, timing);
        setCurrentSourceTime(mapped.sourceTime);
        return next;
      });
    },
    [effectiveDuration, exportSettings.fps, segments, timing]
  );

  const handleTickPlayback = useCallback((nextPlaybackTime: number, sourceTime: number) => {
    setPlaybackTime(nextPlaybackTime);
    setCurrentSourceTime(sourceTime);
  }, []);

  const handleSeekSourceTime = useCallback((sourceTime: number) => {
    setIsPlaying(false);
    setCurrentSourceTime(sourceTime);
  }, []);

  const handleToggleCropMode = useCallback(() => {
    setIsCropMode((prev) => {
      const next = !prev;
      if (next) setIsPlaying(false);
      return next;
    });
  }, []);

  const handleSelectAspectRatio = useCallback(
    (ratio: number | null) => {
      setAspectRatio(ratio);
      if (!ratio) return;
      const videoAspect = media.width > 0 && media.height > 0 ? media.width / media.height : 16 / 9;
      const normRatio = ratio / videoAspect;

      setCrop((prev) => {
        const cx = prev.x + prev.width / 2;
        const cy = prev.y + prev.height / 2;
        let w = prev.width;
        let h = w / normRatio;
        if (h > 1) {
          h = 1;
          w = h * normRatio;
        }
        if (w > 1) {
          w = 1;
          h = w / normRatio;
        }
        const x = Math.max(0, Math.min(1 - w, cx - w / 2));
        const y = Math.max(0, Math.min(1 - h, cy - h / 2));
        return { x, y, width: w, height: h };
      });
    },
    [media.height, media.width]
  );

  const handleResetCrop = useCallback(() => {
    setAspectRatio(null);
    setCrop(FULL_CROP);
  }, []);

  const handleStartExport = useCallback(() => {
    setIsPlaying(false);
    setIsCropMode(false);
    setIsExportModalOpen(true);
    void exportGif({
      media,
      timing,
      crop,
      style,
      exportSettings,
    });
  }, [crop, exportGif, exportSettings, media, style, timing]);

  const handleCloseExportModal = useCallback(() => {
    setIsExportModalOpen(false);
    resetExport();
  }, [resetExport]);

  const handleCancelExport = useCallback(() => {
    cancelExport();
    setIsExportModalOpen(false);
  }, [cancelExport]);

  const handleReplaceFileChange = useCallback(
    async (e: React.ChangeEvent<HTMLInputElement>) => {
      const file = e.target.files?.[0];
      e.target.value = '';
      if (!file) return;
      try {
        const nextMedia = await loadVideoFileMetadata(file);
        onReplaceMedia(nextMedia);
      } catch {
        // Ignore invalid video selection
      }
    },
    [onReplaceMedia]
  );

  // Global keyboard shortcuts: Space toggles play/pause, Left/Right steps 1 frame
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (isExportModalOpen) return;
      const active = document.activeElement as HTMLElement | null;
      if (
        active &&
        (active.tagName === 'INPUT' ||
          active.tagName === 'TEXTAREA' ||
          active.tagName === 'SELECT' ||
          active.isContentEditable)
      ) {
        return;
      }

      if (e.code === 'Space') {
        e.preventDefault();
        handleTogglePlay();
      } else if (e.code === 'ArrowLeft') {
        e.preventDefault();
        handleStepFrame(-1);
      } else if (e.code === 'ArrowRight') {
        e.preventDefault();
        handleStepFrame(1);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [handleStepFrame, handleTogglePlay, isExportModalOpen]);

  const fileNameBase = useMemo(() => {
    const cleaned = media.fileName.replace(/\.[^.]+$/, '').trim();
    return cleaned || 'gif-studio-export';
  }, [media.fileName]);

  return (
    <div className="flex h-screen w-screen flex-col overflow-hidden bg-[#0b0d12] text-slate-100">
      {/* TopBar */}
      <header className="flex h-13 shrink-0 items-center justify-between border-b border-[#232938] bg-[#131720] px-4">
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={onBackToLanding}
            title="返回首頁 / 重新錄影"
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#232938] bg-[#0b0d12]/80 px-2.5 py-1.5 text-xs font-medium text-slate-300 transition hover:border-slate-600 hover:text-white cursor-pointer"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            返回錄影
          </button>

          <div className="hidden h-5 w-px bg-[#232938] sm:block" />

          <div className="flex items-center gap-2 min-w-0">
            <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-gradient-to-br from-indigo-500 to-violet-600">
              <Film className="h-4 w-4 text-white" />
            </div>
            <span className="truncate text-sm font-semibold text-white">{media.fileName}</span>
            <span className="hidden rounded-md border border-[#232938] bg-[#0b0d12] px-2 py-0.5 font-mono text-[11px] text-slate-400 tabular-nums md:inline-block">
              {media.width} × {media.height}
            </span>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <input
            ref={fileInputRef}
            type="file"
            accept="video/mp4,video/webm,video/quicktime,.mp4,.webm,.mov"
            onChange={handleReplaceFileChange}
            className="hidden"
          />
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#232938] bg-[#0b0d12]/80 px-3 py-1.5 text-xs font-medium text-slate-300 transition hover:border-slate-600 hover:text-white cursor-pointer"
          >
            <Upload className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">匯入其他影片</span>
          </button>

          <button
            type="button"
            onClick={handleStartExport}
            className="inline-flex items-center gap-1.5 rounded-lg bg-gradient-to-r from-indigo-500 to-violet-600 px-3.5 py-1.5 text-xs font-semibold text-white shadow-md shadow-indigo-500/25 transition hover:from-indigo-400 hover:to-violet-500 cursor-pointer"
          >
            <Sparkles className="h-3.5 w-3.5" />
            匯出 GIF
          </button>
        </div>
      </header>

      {/* Main Studio Area: Center Stage + Right Inspector (340px) */}
      <div className="flex flex-1 min-h-0 overflow-hidden">
        <PreviewCanvas
          media={media}
          timing={timing}
          segments={segments}
          effectiveDuration={effectiveDuration}
          crop={crop}
          aspectRatio={aspectRatio}
          style={style}
          exportSettings={exportSettings}
          isCropMode={isCropMode}
          isPlaying={isPlaying}
          playbackTime={playbackTime}
          currentSourceTime={currentSourceTime}
          onTogglePlay={handleTogglePlay}
          onStepFrame={handleStepFrame}
          onToggleCropMode={handleToggleCropMode}
          onChangeCrop={setCrop}
          onTickPlayback={handleTickPlayback}
        />

        <InspectorPanel
          media={media}
          timing={timing}
          effectiveDuration={effectiveDuration}
          estimatedFrameCount={framePlan.length}
          crop={crop}
          aspectRatio={aspectRatio}
          style={style}
          exportSettings={exportSettings}
          isCropMode={isCropMode}
          onChangeTiming={setTiming}
          onToggleCropMode={handleToggleCropMode}
          onSelectAspectRatio={handleSelectAspectRatio}
          onResetCrop={handleResetCrop}
          onChangeStyle={setStyle}
          onChangeExportSettings={setExportSettings}
          onStartExport={handleStartExport}
        />
      </div>

      {/* Bottom Timeline */}
      <Timeline
        media={media}
        timing={timing}
        currentSourceTime={currentSourceTime}
        onChangeTiming={setTiming}
        onSeekSourceTime={handleSeekSourceTime}
      />

      {/* Export Modal */}
      <ExportModal
        isOpen={isExportModalOpen}
        status={exportStatus}
        progress={exportProgress}
        statusText={exportStatusText}
        result={exportResult}
        error={exportError}
        fileNameBase={fileNameBase}
        onCancel={handleCancelExport}
        onClose={handleCloseExportModal}
      />
    </div>
  );
}
