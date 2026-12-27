import { useCallback, useEffect, useRef, useState } from 'react';
import type { MediaSourceInfo } from '../types/editor';

export type RecorderStatus = 'idle' | 'countdown' | 'recording' | 'paused';

export interface StartRecordingOptions {
  countdownEnabled: boolean;
  quality: 'native' | '1080p' | '720p';
  fps: 30 | 60;
}

export interface UseScreenRecorderOptions {
  onRecordingComplete?: (media: MediaSourceInfo) => void;
}

export interface UseScreenRecorderReturn {
  status: RecorderStatus;
  countdown: number;
  elapsedSec: number;
  previewStream: MediaStream | null;
  error: string | null;
  startRecording: (opts: StartRecordingOptions) => Promise<void>;
  pauseRecording: () => void;
  resumeRecording: () => void;
  stopRecording: () => Promise<MediaSourceInfo | null>;
  cancelCountdown: () => void;
}

function selectSupportedMimeType(): string {
  if (typeof MediaRecorder === 'undefined') return '';
  const candidates = [
    'video/webm;codecs=vp9',
    'video/webm;codecs=vp8',
    'video/webm',
  ];
  for (const type of candidates) {
    if (MediaRecorder.isTypeSupported(type)) {
      return type;
    }
  }
  return '';
}

function buildRecordingFileName(): string {
  const now = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  const stamp = `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
  return `screen-recording-${stamp}.webm`;
}

function probeVideoDimensions(
  url: string,
  fallbackW: number,
  fallbackH: number
): Promise<{ width: number; height: number }> {
  return new Promise((resolve) => {
    const video = document.createElement('video');
    video.muted = true;
    video.playsInline = true;
    video.preload = 'metadata';

    let settled = false;
    const finish = (width: number, height: number) => {
      if (settled) return;
      settled = true;
      video.onloadedmetadata = null;
      video.onerror = null;
      video.src = '';
      resolve({
        width: width > 0 ? width : fallbackW || 1280,
        height: height > 0 ? height : fallbackH || 720,
      });
    };

    const timer = window.setTimeout(() => {
      finish(fallbackW, fallbackH);
    }, 1500);

    video.onloadedmetadata = () => {
      window.clearTimeout(timer);
      finish(video.videoWidth, video.videoHeight);
    };
    video.onerror = () => {
      window.clearTimeout(timer);
      finish(fallbackW, fallbackH);
    };

    video.src = url;
  });
}

export function useScreenRecorder(
  options?: UseScreenRecorderOptions
): UseScreenRecorderReturn {
  const [status, setStatus] = useState<RecorderStatus>('idle');
  const [countdown, setCountdown] = useState<number>(0);
  const [elapsedSec, setElapsedSec] = useState<number>(0);
  const [previewStream, setPreviewStream] = useState<MediaStream | null>(null);
  const [error, setError] = useState<string | null>(null);

  const onRecordingCompleteRef = useRef<
    ((media: MediaSourceInfo) => void) | undefined
  >(options?.onRecordingComplete);
  onRecordingCompleteRef.current = options?.onRecordingComplete;

  const unmountedRef = useRef<boolean>(false);
  const statusRef = useRef<RecorderStatus>('idle');
  const streamRef = useRef<MediaStream | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const mimeTypeRef = useRef<string>('video/webm');
  const trackDimensionsRef = useRef<{ width: number; height: number }>({
    width: 1280,
    height: 720,
  });

  // Active recording clock (excludes paused time) to solve WebM Infinity duration bug
  const accumulatedMsRef = useRef<number>(0);
  const segmentStartMsRef = useRef<number | null>(null);
  const elapsedTimerRef = useRef<number | null>(null);
  const countdownTimerRef = useRef<number | null>(null);
  const stopResolverRef = useRef<((info: MediaSourceInfo | null) => void) | null>(
    null
  );
  const finalizedRef = useRef<boolean>(false);

  const updateStatus = useCallback((next: RecorderStatus) => {
    statusRef.current = next;
    setStatus(next);
  }, []);

  const clearTimers = useCallback(() => {
    if (elapsedTimerRef.current !== null) {
      window.clearInterval(elapsedTimerRef.current);
      elapsedTimerRef.current = null;
    }
    if (countdownTimerRef.current !== null) {
      window.clearInterval(countdownTimerRef.current);
      countdownTimerRef.current = null;
    }
  }, []);

  const stopStreamTracks = useCallback((stream: MediaStream | null) => {
    if (!stream) return;
    stream.getTracks().forEach((track) => {
      track.onended = null;
      track.stop();
    });
  }, []);

  const getCurrentActiveMs = useCallback((): number => {
    let total = accumulatedMsRef.current;
    if (segmentStartMsRef.current !== null) {
      total += performance.now() - segmentStartMsRef.current;
    }
    return Math.max(0, total);
  }, []);

  const cleanupToIdle = useCallback(() => {
    clearTimers();
    stopStreamTracks(streamRef.current);
    streamRef.current = null;
    recorderRef.current = null;
    setPreviewStream(null);
    setCountdown(0);
    setElapsedSec(0);
    accumulatedMsRef.current = 0;
    segmentStartMsRef.current = null;
    updateStatus('idle');
  }, [clearTimers, stopStreamTracks, updateStatus]);

  const beginMediaRecording = useCallback(
    (stream: MediaStream, quality: StartRecordingOptions['quality']) => {
      const mimeType = selectSupportedMimeType();
      mimeTypeRef.current = mimeType || 'video/webm';
      chunksRef.current = [];
      finalizedRef.current = false;

      const videoTrack = stream.getVideoTracks()[0];
      const settings = videoTrack?.getSettings();
      trackDimensionsRef.current = {
        width: settings?.width ?? 1280,
        height: settings?.height ?? 720,
      };

      const recorderOptions: MediaRecorderOptions = {
        videoBitsPerSecond: quality === '720p' ? 4_000_000 : 8_000_000,
      };
      if (mimeType) {
        recorderOptions.mimeType = mimeType;
      }

      const recorder = new MediaRecorder(stream, recorderOptions);
      recorderRef.current = recorder;

      recorder.ondataavailable = (event: BlobEvent) => {
        if (event.data && event.data.size > 0) {
          chunksRef.current.push(event.data);
        }
      };

      recorder.onerror = () => {
        setError('螢幕錄影發生錯誤，請重新嘗試。');
        const resolve = stopResolverRef.current;
        stopResolverRef.current = null;
        cleanupToIdle();
        resolve?.(null);
      };

      recorder.onstop = async () => {
        if (finalizedRef.current) return;
        finalizedRef.current = true;

        const finalActiveMs = getCurrentActiveMs();
        const durationSec = Math.max(0.1, finalActiveMs / 1000);
        const chunks = chunksRef.current;
        chunksRef.current = [];

        const fallbackW = trackDimensionsRef.current.width;
        const fallbackH = trackDimensionsRef.current.height;

        cleanupToIdle();

        if (unmountedRef.current || chunks.length === 0) {
          const resolve = stopResolverRef.current;
          stopResolverRef.current = null;
          resolve?.(null);
          return;
        }

        const blob = new Blob(chunks, { type: mimeTypeRef.current });
        const url = URL.createObjectURL(blob);
        const dims = await probeVideoDimensions(url, fallbackW, fallbackH);

        if (unmountedRef.current) {
          URL.revokeObjectURL(url);
          return;
        }

        const mediaInfo: MediaSourceInfo = {
          url,
          blob,
          fileName: buildRecordingFileName(),
          duration: durationSec,
          width: dims.width,
          height: dims.height,
          isRecording: true,
        };

        const resolve = stopResolverRef.current;
        stopResolverRef.current = null;
        if (resolve) {
          resolve(mediaInfo);
        } else {
          onRecordingCompleteRef.current?.(mediaInfo);
        }
      };

      accumulatedMsRef.current = 0;
      segmentStartMsRef.current = performance.now();
      setElapsedSec(0);
      updateStatus('recording');

      recorder.start(250);

      elapsedTimerRef.current = window.setInterval(() => {
        setElapsedSec(getCurrentActiveMs() / 1000);
      }, 100);
    },
    [cleanupToIdle, getCurrentActiveMs, updateStatus]
  );

  const startRecording = useCallback(
    async (opts: StartRecordingOptions) => {
      setError(null);

      if (!navigator.mediaDevices?.getDisplayMedia) {
        setError('目前瀏覽器不支援螢幕錄影功能（getDisplayMedia）。');
        return;
      }

      const videoConstraints: MediaTrackConstraints = {
        frameRate: { ideal: opts.fps, max: opts.fps },
      };

      if (opts.quality === '1080p') {
        videoConstraints.width = { ideal: 1920, max: 1920 };
        videoConstraints.height = { ideal: 1080, max: 1080 };
      } else if (opts.quality === '720p') {
        videoConstraints.width = { ideal: 1280, max: 1280 };
        videoConstraints.height = { ideal: 720, max: 720 };
      }

      let stream: MediaStream;
      try {
        stream = await navigator.mediaDevices.getDisplayMedia({
          video: videoConstraints,
          audio: false,
        });
      } catch (err) {
        const name = err instanceof Error ? err.name : '';
        if (name === 'NotAllowedError' || name === 'AbortError') {
          setError('已取消螢幕分享或未授與錄影權限。');
        } else {
          setError('無法啟動螢幕錄影，請確認瀏覽器權限設定。');
        }
        cleanupToIdle();
        return;
      }

      streamRef.current = stream;
      setPreviewStream(stream);

      const videoTrack = stream.getVideoTracks()[0];
      if (videoTrack) {
        videoTrack.onended = () => {
          const current = statusRef.current;
          if (current === 'countdown') {
            cleanupToIdle();
          } else if (current === 'recording' || current === 'paused') {
            if (segmentStartMsRef.current !== null) {
              accumulatedMsRef.current +=
                performance.now() - segmentStartMsRef.current;
              segmentStartMsRef.current = null;
            }
            const rec = recorderRef.current;
            if (rec && rec.state !== 'inactive') {
              rec.stop();
            } else {
              cleanupToIdle();
            }
          }
        };
      }

      if (opts.countdownEnabled) {
        let remaining = 3;
        setCountdown(remaining);
        updateStatus('countdown');

        countdownTimerRef.current = window.setInterval(() => {
          remaining -= 1;
          if (remaining > 0) {
            setCountdown(remaining);
          } else {
            if (countdownTimerRef.current !== null) {
              window.clearInterval(countdownTimerRef.current);
              countdownTimerRef.current = null;
            }
            setCountdown(0);
            if (streamRef.current && statusRef.current === 'countdown') {
              beginMediaRecording(streamRef.current, opts.quality);
            }
          }
        }, 1000);
      } else {
        beginMediaRecording(stream, opts.quality);
      }
    },
    [beginMediaRecording, cleanupToIdle, updateStatus]
  );

  const pauseRecording = useCallback(() => {
    const rec = recorderRef.current;
    if (!rec || rec.state !== 'recording') return;

    if (segmentStartMsRef.current !== null) {
      accumulatedMsRef.current += performance.now() - segmentStartMsRef.current;
      segmentStartMsRef.current = null;
    }
    setElapsedSec(accumulatedMsRef.current / 1000);
    rec.pause();
    updateStatus('paused');
  }, [updateStatus]);

  const resumeRecording = useCallback(() => {
    const rec = recorderRef.current;
    if (!rec || rec.state !== 'paused') return;

    segmentStartMsRef.current = performance.now();
    rec.resume();
    updateStatus('recording');
  }, [updateStatus]);

  const stopRecording = useCallback((): Promise<MediaSourceInfo | null> => {
    const rec = recorderRef.current;
    if (!rec || rec.state === 'inactive') {
      cleanupToIdle();
      return Promise.resolve(null);
    }

    if (segmentStartMsRef.current !== null) {
      accumulatedMsRef.current += performance.now() - segmentStartMsRef.current;
      segmentStartMsRef.current = null;
    }

    return new Promise((resolve) => {
      stopResolverRef.current = resolve;
      try {
        rec.stop();
      } catch {
        stopResolverRef.current = null;
        cleanupToIdle();
        resolve(null);
      }
    });
  }, [cleanupToIdle]);

  const cancelCountdown = useCallback(() => {
    if (statusRef.current === 'countdown') {
      cleanupToIdle();
    }
  }, [cleanupToIdle]);

  useEffect(() => {
    unmountedRef.current = false;
    return () => {
      unmountedRef.current = true;
      clearTimers();
      const rec = recorderRef.current;
      if (rec && rec.state !== 'inactive') {
        try {
          rec.stop();
        } catch {
          // ignore unmount stop errors
        }
      }
      stopStreamTracks(streamRef.current);
    };
  }, [clearTimers, stopStreamTracks]);

  return {
    status,
    countdown,
    elapsedSec,
    previewStream,
    error,
    startRecording,
    pauseRecording,
    resumeRecording,
    stopRecording,
    cancelCountdown,
  };
}
