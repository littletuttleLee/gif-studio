import { useCallback, useEffect, useRef, useState } from 'react';
import type {
  CropRect,
  ExportResult,
  ExportSettings,
  FrameStyle,
  MediaSourceInfo,
  TimingSettings,
} from '../types/editor';
import {
  computeOutputDimensions,
  renderFrameToCanvas,
} from '../utils/canvasRenderer';
import { buildFramePlan, getKeptSegments } from '../utils/timeline';
import type {
  GifWorkerInMessage,
  GifWorkerOutMessage,
} from '../workers/gifEncoder.worker';

export type ExportStatus = 'idle' | 'capturing' | 'encoding' | 'done' | 'error';

export interface ExportGifParams {
  media: MediaSourceInfo;
  timing: TimingSettings;
  crop: CropRect;
  style: FrameStyle;
  exportSettings: ExportSettings;
}

export interface UseGifExporterReturn {
  status: ExportStatus;
  progress: number;
  statusText: string;
  result: ExportResult | null;
  error: string | null;
  exportGif: (params: ExportGifParams) => Promise<void>;
  cancelExport: () => void;
  resetExport: () => void;
}

function loadOffscreenVideo(url: string): Promise<HTMLVideoElement> {
  return new Promise((resolve, reject) => {
    const video = document.createElement('video');
    video.muted = true;
    video.playsInline = true;
    video.preload = 'auto';
    video.crossOrigin = 'anonymous';

    const onReady = () => {
      cleanup();
      resolve(video);
    };
    const onError = () => {
      cleanup();
      reject(new Error('無法載入來源影片進行匯出。'));
    };
    const cleanup = () => {
      video.removeEventListener('loadeddata', onReady);
      video.removeEventListener('error', onError);
    };

    video.addEventListener('loadeddata', onReady);
    video.addEventListener('error', onError);
    video.src = url;
    video.load();
  });
}

function seekVideo(video: HTMLVideoElement, targetTime: number): Promise<void> {
  return new Promise((resolve) => {
    const clamped = Math.max(0, targetTime);

    if (
      Math.abs(video.currentTime - clamped) < 0.002 &&
      video.readyState >= 2
    ) {
      resolve();
      return;
    }

    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      video.removeEventListener('seeked', finish);
      window.clearTimeout(timer);
      resolve();
    };

    const timer = window.setTimeout(finish, 1500);
    video.addEventListener('seeked', finish);
    video.currentTime = clamped;
  });
}

export function useGifExporter(): UseGifExporterReturn {
  const [status, setStatus] = useState<ExportStatus>('idle');
  const [progress, setProgress] = useState<number>(0);
  const [statusText, setStatusText] = useState<string>('');
  const [result, setResult] = useState<ExportResult | null>(null);
  const [error, setError] = useState<string | null>(null);

  const workerRef = useRef<Worker | null>(null);
  const cancelledRef = useRef<boolean>(false);
  const resultUrlRef = useRef<string | null>(null);

  const terminateWorker = useCallback(() => {
    if (workerRef.current) {
      workerRef.current.terminate();
      workerRef.current = null;
    }
  }, []);

  const revokeResultUrl = useCallback(() => {
    if (resultUrlRef.current) {
      URL.revokeObjectURL(resultUrlRef.current);
      resultUrlRef.current = null;
    }
  }, []);

  const cancelExport = useCallback(() => {
    cancelledRef.current = true;
    terminateWorker();
    setStatus('idle');
    setProgress(0);
    setStatusText('');
    setError(null);
  }, [terminateWorker]);

  const resetExport = useCallback(() => {
    cancelledRef.current = true;
    terminateWorker();
    revokeResultUrl();
    setStatus('idle');
    setProgress(0);
    setStatusText('');
    setResult(null);
    setError(null);
  }, [revokeResultUrl, terminateWorker]);

  const exportGif = useCallback(
    async ({ media, timing, crop, style, exportSettings }: ExportGifParams) => {
      cancelledRef.current = false;
      terminateWorker();
      revokeResultUrl();
      setResult(null);
      setError(null);

      const segments = getKeptSegments(
        timing.trimStart,
        timing.trimEnd,
        timing.cuts
      );
      const plan = buildFramePlan(segments, timing, exportSettings.fps);

      if (plan.length === 0) {
        setStatus('error');
        setError('沒有可匯出的影格區間，請調整剪輯範圍。');
        return;
      }

      const dims = computeOutputDimensions(
        media.width,
        media.height,
        crop,
        style,
        exportSettings.width
      );

      setStatus('capturing');
      setProgress(0);
      setStatusText(`正在準備影片與畫布 (${dims.width}×${dims.height})...`);

      let video: HTMLVideoElement | null = null;

      try {
        video = await loadOffscreenVideo(media.url);
        if (cancelledRef.current) return;

        const canvas = document.createElement('canvas');
        canvas.width = dims.width;
        canvas.height = dims.height;
        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        if (!ctx) {
          throw new Error('無法建立 2D 繪圖畫布。');
        }

        const worker = new Worker(
          new URL('../workers/gifEncoder.worker.ts', import.meta.url),
          { type: 'module' }
        );
        workerRef.current = worker;

        let coverPngUrl = '';
        const isTransparent =
          style.enabled && style.backgroundId === 'transparent';

        const workerFinished = new Promise<{
          buffer: ArrayBuffer;
          frameCount: number;
        }>((resolve, reject) => {
          worker.onmessage = (event: MessageEvent<GifWorkerOutMessage>) => {
            if (cancelledRef.current) return;
            const msg = event.data;

            if (msg.type === 'progress') {
              const ratio = msg.encodedFrames / Math.max(1, msg.totalFrames);
              setProgress((prev) =>
                Math.max(prev, Math.min(99, Math.round(50 + ratio * 49)))
              );
              setStatusText(
                `正在編碼 GIF (${msg.encodedFrames} / ${msg.totalFrames})...`
              );
            } else if (msg.type === 'done') {
              resolve({ buffer: msg.buffer, frameCount: msg.frameCount });
            } else if (msg.type === 'error') {
              reject(new Error(msg.message));
            }
          };

          worker.onerror = (ev) => {
            reject(new Error(ev.message || 'GIF 編碼 Worker 發生錯誤。'));
          };
        });

        const initMsg: GifWorkerInMessage = {
          type: 'init',
          width: dims.width,
          height: dims.height,
          maxColors: exportSettings.maxColors,
          dithering: exportSettings.dithering,
          transparent: isTransparent,
          totalFrames: plan.length,
        };
        worker.postMessage(initMsg);

        const maxSeekTime = Math.max(0, media.duration - 0.01);

        for (let i = 0; i < plan.length; i++) {
          if (cancelledRef.current) return;

          const frame = plan[i];
          const targetTime = Math.min(maxSeekTime, Math.max(0, frame.sourceTime));
          await seekVideo(video, targetTime);

          if (cancelledRef.current) return;

          renderFrameToCanvas(
            ctx,
            video,
            media.width,
            media.height,
            crop,
            style,
            dims.width,
            dims.height
          );

          if (i === 0) {
            coverPngUrl = canvas.toDataURL('image/png');
          }

          const imageData = ctx.getImageData(0, 0, dims.width, dims.height);
          const frameMsg: GifWorkerInMessage = {
            type: 'frame',
            index: i,
            delayMs: frame.delayMs,
            buffer: imageData.data.buffer,
          };
          worker.postMessage(frameMsg, [imageData.data.buffer]);

          const capturePct = Math.round(((i + 1) / plan.length) * 50);
          setProgress(capturePct);
          setStatusText(`正在擷取影格 (${i + 1} / ${plan.length})...`);
        }

        if (cancelledRef.current) return;

        setStatus('encoding');
        setStatusText('正在完成 GIF 壓縮與編碼...');
        const finishMsg: GifWorkerInMessage = { type: 'finish' };
        worker.postMessage(finishMsg);

        const { buffer, frameCount } = await workerFinished;
        if (cancelledRef.current) return;

        const blob = new Blob([buffer], { type: 'image/gif' });
        const url = URL.createObjectURL(blob);
        resultUrlRef.current = url;

        const durationSec =
          plan.reduce((sum, f) => sum + f.delayMs, 0) / 1000;

        setResult({
          blob,
          url,
          sizeBytes: blob.size,
          frameCount,
          width: dims.width,
          height: dims.height,
          durationSec,
          coverPngUrl,
        });
        setProgress(100);
        setStatus('done');
        setStatusText('GIF 匯出完成');
      } catch (err) {
        if (cancelledRef.current) return;
        const message =
          err instanceof Error ? err.message : 'GIF 匯出失敗，請重新嘗試。';
        setStatus('error');
        setError(message);
        setStatusText('');
      } finally {
        terminateWorker();
        if (video) {
          video.pause();
          video.src = '';
        }
      }
    },
    [revokeResultUrl, terminateWorker]
  );

  useEffect(() => {
    return () => {
      cancelledRef.current = true;
      terminateWorker();
      revokeResultUrl();
    };
  }, [revokeResultUrl, terminateWorker]);

  return {
    status,
    progress,
    statusText,
    result,
    error,
    exportGif,
    cancelExport,
    resetExport,
  };
}
