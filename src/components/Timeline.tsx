import { useCallback, useEffect, useRef, useState } from 'react';
import { RotateCcw, Scissors, Trash2, X } from 'lucide-react';
import type { CutRange, MediaSourceInfo, TimingSettings } from '../types/editor';
import { formatTime } from '../utils/timeline';

interface TimelineProps {
  media: MediaSourceInfo;
  timing: TimingSettings;
  currentSourceTime: number;
  onChangeTiming: (updater: (prev: TimingSettings) => TimingSettings) => void;
  onSeekSourceTime: (sourceTime: number) => void;
}

type DragTarget =
  | { kind: 'playhead' }
  | { kind: 'trimStart' }
  | { kind: 'trimEnd' }
  | { kind: 'cutStart'; id: string }
  | { kind: 'cutEnd'; id: string };

const THUMB_COUNT = 12;
const MIN_GAP_SEC = 0.1;

export function Timeline({
  media,
  timing,
  currentSourceTime,
  onChangeTiming,
  onSeekSourceTime,
}: TimelineProps) {
  const trackRef = useRef<HTMLDivElement | null>(null);
  const [thumbnails, setThumbnails] = useState<string[]>([]);
  const [dragTarget, setDragTarget] = useState<DragTarget | null>(null);
  const [isHoveringTrack, setIsHoveringTrack] = useState(false);

  const duration = Math.max(media.duration, 0.1);

  // Async filmstrip thumbnail generation
  useEffect(() => {
    let cancelled = false;
    setThumbnails([]);

    const video = document.createElement('video');
    video.muted = true;
    video.playsInline = true;
    video.preload = 'auto';
    video.crossOrigin = 'anonymous';
    video.src = media.url;

    const canvas = document.createElement('canvas');
    const thumbH = 64;
    const aspect = media.width > 0 && media.height > 0 ? media.width / media.height : 16 / 9;
    const thumbW = Math.max(48, Math.round(thumbH * aspect));
    canvas.width = thumbW;
    canvas.height = thumbH;
    const ctx = canvas.getContext('2d');

    const waitForEvent = (el: HTMLVideoElement, event: string) =>
      new Promise<void>((resolve, reject) => {
        const onOk = () => {
          cleanup();
          resolve();
        };
        const onErr = () => {
          cleanup();
          reject(new Error('video error'));
        };
        const cleanup = () => {
          el.removeEventListener(event, onOk);
          el.removeEventListener('error', onErr);
        };
        el.addEventListener(event, onOk, { once: true });
        el.addEventListener('error', onErr, { once: true });
      });

    const generate = async () => {
      try {
        if (video.readyState < 1) {
          await waitForEvent(video, 'loadedmetadata');
        }
        if (cancelled || !ctx) return;

        const results: string[] = [];
        for (let i = 0; i < THUMB_COUNT; i++) {
          if (cancelled) return;
          const targetTime = Math.min(
            duration - 0.01,
            Math.max(0, ((i + 0.5) / THUMB_COUNT) * duration)
          );
          video.currentTime = targetTime;
          await waitForEvent(video, 'seeked');
          if (cancelled) return;

          ctx.drawImage(video, 0, 0, thumbW, thumbH);
          results.push(canvas.toDataURL('image/jpeg', 0.6));
          setThumbnails([...results]);
        }
      } catch {
        // Silently ignore thumbnail capture failures
      } finally {
        video.removeAttribute('src');
        video.load();
      }
    };

    void generate();

    return () => {
      cancelled = true;
      video.removeAttribute('src');
      video.load();
    };
  }, [media.url, media.width, media.height, duration]);

  const clientXToTime = useCallback(
    (clientX: number): number => {
      const track = trackRef.current;
      if (!track) return 0;
      const rect = track.getBoundingClientRect();
      if (rect.width <= 0) return 0;
      const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
      return ratio * duration;
    },
    [duration]
  );

  const applyDragAt = useCallback(
    (target: DragTarget, time: number) => {
      if (target.kind === 'playhead') {
        onSeekSourceTime(time);
        return;
      }

      onChangeTiming((prev) => {
        if (target.kind === 'trimStart') {
          const nextStart = Math.max(0, Math.min(time, prev.trimEnd - MIN_GAP_SEC));
          return { ...prev, trimStart: nextStart };
        }
        if (target.kind === 'trimEnd') {
          const nextEnd = Math.min(duration, Math.max(time, prev.trimStart + MIN_GAP_SEC));
          return { ...prev, trimEnd: nextEnd };
        }
        if (target.kind === 'cutStart') {
          return {
            ...prev,
            cuts: prev.cuts.map((c) =>
              c.id === target.id
                ? {
                    ...c,
                    start: Math.max(prev.trimStart, Math.min(time, c.end - MIN_GAP_SEC)),
                  }
                : c
            ),
          };
        }
        if (target.kind === 'cutEnd') {
          return {
            ...prev,
            cuts: prev.cuts.map((c) =>
              c.id === target.id
                ? {
                    ...c,
                    end: Math.min(prev.trimEnd, Math.max(time, c.start + MIN_GAP_SEC)),
                  }
                : c
            ),
          };
        }
        return prev;
      });
    },
    [duration, onChangeTiming, onSeekSourceTime]
  );

  useEffect(() => {
    if (!dragTarget) return;

    const handlePointerMove = (e: PointerEvent) => {
      const time = clientXToTime(e.clientX);
      applyDragAt(dragTarget, time);
    };

    const handlePointerUp = () => {
      setDragTarget(null);
    };

    window.addEventListener('pointermove', handlePointerMove);
    window.addEventListener('pointerup', handlePointerUp);
    return () => {
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('pointerup', handlePointerUp);
    };
  }, [applyDragAt, clientXToTime, dragTarget]);

  const handleTrackPointerDown = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      if (e.button !== 0) return;
      const time = clientXToTime(e.clientX);
      setDragTarget({ kind: 'playhead' });
      onSeekSourceTime(time);
    },
    [clientXToTime, onSeekSourceTime]
  );

  const handleAddCutRange = useCallback(() => {
    const trimmedSpan = timing.trimEnd - timing.trimStart;
    if (trimmedSpan < MIN_GAP_SEC * 2) return;

    const cutLength = Math.max(MIN_GAP_SEC, Math.min(trimmedSpan * 0.15, trimmedSpan * 0.4));
    let start = currentSourceTime;
    if (start < timing.trimStart || start > timing.trimEnd - MIN_GAP_SEC) {
      start = timing.trimStart + (trimmedSpan - cutLength) * 0.5;
    }
    let end = start + cutLength;
    if (end > timing.trimEnd) {
      end = timing.trimEnd;
      start = Math.max(timing.trimStart, end - cutLength);
    }

    const newCut: CutRange = {
      id: `cut-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      start,
      end,
    };

    onChangeTiming((prev) => ({
      ...prev,
      cuts: [...prev.cuts, newCut],
    }));
  }, [currentSourceTime, onChangeTiming, timing.trimEnd, timing.trimStart]);

  const handleRemoveCut = useCallback(
    (id: string) => {
      onChangeTiming((prev) => ({
        ...prev,
        cuts: prev.cuts.filter((c) => c.id !== id),
      }));
    },
    [onChangeTiming]
  );

  const handleClearAllCuts = useCallback(() => {
    onChangeTiming((prev) => ({ ...prev, cuts: [] }));
  }, [onChangeTiming]);

  const handleResetTrim = useCallback(() => {
    onChangeTiming((prev) => ({
      ...prev,
      trimStart: 0,
      trimEnd: duration,
    }));
  }, [duration, onChangeTiming]);

  const toPct = (sec: number) => `${Math.max(0, Math.min(100, (sec / duration) * 100))}%`;
  const trimStartPct = (timing.trimStart / duration) * 100;
  const trimEndPct = (timing.trimEnd / duration) * 100;
  const playheadPct = Math.max(0, Math.min(100, (currentSourceTime / duration) * 100));
  const isTrimmed = timing.trimStart > 0.02 || timing.trimEnd < duration - 0.02;

  return (
    <div className="flex flex-col border-t border-[#232938] bg-[#131720] px-4 py-3 select-none">
      {/* Timeline Toolbar */}
      <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={handleAddCutRange}
            className="inline-flex items-center gap-1.5 rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-1.5 text-xs font-medium text-rose-300 transition hover:border-rose-400/50 hover:bg-rose-500/20 cursor-pointer"
          >
            <Scissors className="h-3.5 w-3.5" />
            在此剪除一段
          </button>

          {timing.cuts.length > 0 && (
            <button
              type="button"
              onClick={handleClearAllCuts}
              className="inline-flex items-center gap-1 rounded-lg border border-[#232938] bg-[#0b0d12]/70 px-2.5 py-1.5 text-xs text-slate-400 transition hover:border-slate-600 hover:text-slate-200 cursor-pointer"
            >
              <Trash2 className="h-3.5 w-3.5" />
              清除 {timing.cuts.length} 個剪除段
            </button>
          )}

          {isTrimmed && (
            <button
              type="button"
              onClick={handleResetTrim}
              className="inline-flex items-center gap-1 rounded-lg border border-[#232938] bg-[#0b0d12]/70 px-2.5 py-1.5 text-xs text-slate-400 transition hover:border-slate-600 hover:text-slate-200 cursor-pointer"
            >
              <RotateCcw className="h-3 w-3" />
              重設起訖點
            </button>
          )}
        </div>

        <div className="flex items-center gap-3 font-mono text-xs text-slate-400 tabular-nums">
          <span>
            起點 <strong className="text-slate-200">{formatTime(timing.trimStart)}</strong>
          </span>
          <span className="text-slate-600">|</span>
          <span>
            終點 <strong className="text-slate-200">{formatTime(timing.trimEnd)}</strong>
          </span>
          <span className="text-slate-600">|</span>
          <span>
            原片總長 <strong className="text-slate-200">{formatTime(duration)}</strong>
          </span>
        </div>
      </div>

      {/* Filmstrip & Interactive Track */}
      <div
        ref={trackRef}
        onPointerDown={handleTrackPointerDown}
        onPointerEnter={() => setIsHoveringTrack(true)}
        onPointerLeave={() => setIsHoveringTrack(false)}
        className="relative h-16 w-full cursor-pointer rounded-xl border border-[#232938] bg-[#0b0d12]"
      >
        {/* Filmstrip Thumbnails */}
        <div className="flex h-full w-full overflow-hidden rounded-[11px]">
          {thumbnails.length > 0 ? (
            thumbnails.map((src, idx) => (
              <img
                key={idx}
                src={src}
                alt=""
                draggable={false}
                className="h-full flex-1 object-cover opacity-80"
                style={{ minWidth: 0 }}
              />
            ))
          ) : (
            <div className="flex h-full w-full items-center justify-center text-xs text-slate-600">
              正在產生時間軸縮圖...
            </div>
          )}
        </div>

        {/* Dimmed Left Outside Trim */}
        {trimStartPct > 0 && (
          <div
            className="pointer-events-none absolute inset-y-0 left-0 rounded-l-[11px] bg-[#0b0d12]/75"
            style={{ width: `${trimStartPct}%` }}
          />
        )}

        {/* Dimmed Right Outside Trim */}
        {trimEndPct < 100 && (
          <div
            className="pointer-events-none absolute inset-y-0 right-0 rounded-r-[11px] bg-[#0b0d12]/75"
            style={{ width: `${100 - trimEndPct}%` }}
          />
        )}

        {/* Active Trim Border Frame */}
        <div
          className="pointer-events-none absolute inset-y-0 border-y-2 border-indigo-500/80"
          style={{
            left: `${trimStartPct}%`,
            width: `${Math.max(0, trimEndPct - trimStartPct)}%`,
          }}
        />

        {/* Cut Ranges Overlays */}
        {timing.cuts.map((cut) => {
          const leftPct = (cut.start / duration) * 100;
          const widthPct = Math.max(0.5, ((cut.end - cut.start) / duration) * 100);
          return (
            <div
              key={cut.id}
              onPointerDown={(e) => e.stopPropagation()}
              className="group absolute inset-y-0.5 z-10 rounded-md border border-rose-500/80"
              style={{
                left: `${leftPct}%`,
                width: `${widthPct}%`,
                backgroundImage:
                  'repeating-linear-gradient(-45deg, rgba(244,63,94,0.38), rgba(244,63,94,0.38) 6px, rgba(136,19,55,0.45) 6px, rgba(136,19,55,0.45) 12px)',
              }}
            >
              {/* Left Cut Handle */}
              <div
                onPointerDown={(e) => {
                  e.stopPropagation();
                  setDragTarget({ kind: 'cutStart', id: cut.id });
                }}
                title="拖曳調整剪除起點"
                className="absolute inset-y-0 -left-1.5 w-3 cursor-ew-resize flex items-center justify-center"
              >
                <div className="h-6 w-1 rounded-full bg-rose-300 shadow" />
              </div>

              {/* Right Cut Handle */}
              <div
                onPointerDown={(e) => {
                  e.stopPropagation();
                  setDragTarget({ kind: 'cutEnd', id: cut.id });
                }}
                title="拖曳調整剪除終點"
                className="absolute inset-y-0 -right-1.5 w-3 cursor-ew-resize flex items-center justify-center"
              >
                <div className="h-6 w-1 rounded-full bg-rose-300 shadow" />
              </div>

              {/* Delete Cut Button */}
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  handleRemoveCut(cut.id);
                }}
                title="還原此剪除片段"
                className="absolute -top-2.5 right-1 flex h-5 w-5 items-center justify-center rounded-full border border-rose-400/60 bg-[#0b0d12] text-rose-300 shadow transition hover:bg-rose-500 hover:text-white cursor-pointer"
              >
                <X className="h-3 w-3" />
              </button>
            </div>
          );
        })}

        {/* Trim In Handle */}
        <div
          onPointerDown={(e) => {
            e.stopPropagation();
            setDragTarget({ kind: 'trimStart' });
          }}
          title="拖曳調整起始時間"
          className="absolute -inset-y-0.5 z-20 flex w-3.5 -translate-x-1/2 cursor-ew-resize items-center justify-center rounded-l-md bg-indigo-500 shadow-lg shadow-indigo-500/40 transition hover:bg-indigo-400"
          style={{ left: toPct(timing.trimStart) }}
        >
          <div className="h-6 w-0.5 rounded-full bg-white/90" />
        </div>

        {/* Trim Out Handle */}
        <div
          onPointerDown={(e) => {
            e.stopPropagation();
            setDragTarget({ kind: 'trimEnd' });
          }}
          title="拖曳調整結束時間"
          className="absolute -inset-y-0.5 z-20 flex w-3.5 -translate-x-1/2 cursor-ew-resize items-center justify-center rounded-r-md bg-violet-500 shadow-lg shadow-violet-500/40 transition hover:bg-violet-400"
          style={{ left: toPct(timing.trimEnd) }}
        >
          <div className="h-6 w-0.5 rounded-full bg-white/90" />
        </div>

        {/* Playhead */}
        <div
          onPointerDown={(e) => {
            e.stopPropagation();
            setDragTarget({ kind: 'playhead' });
          }}
          className="absolute -top-2 bottom-0 z-30 flex -translate-x-1/2 cursor-ew-resize flex-col items-center"
          style={{ left: `${playheadPct}%` }}
        >
          {/* Floating Time Tooltip */}
          {(dragTarget?.kind === 'playhead' || isHoveringTrack) && (
            <div className="pointer-events-none absolute -top-7 whitespace-nowrap rounded-md border border-[#232938] bg-[#0b0d12] px-1.5 py-0.5 font-mono text-[10px] font-medium text-white shadow-lg tabular-nums">
              {formatTime(currentSourceTime)}
            </div>
          )}
          <div className="h-3 w-3 rounded-full border-2 border-white bg-indigo-500 shadow" />
          <div className="w-0.5 flex-1 bg-white shadow-[0_0_8px_rgba(255,255,255,0.6)]" />
        </div>
      </div>
    </div>
  );
}
