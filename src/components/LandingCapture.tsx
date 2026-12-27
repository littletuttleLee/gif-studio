import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Film,
  Monitor,
  Pause,
  Play,
  ShieldCheck,
  Sparkles,
  Square,
  Timer,
  Upload,
  Video,
  Scissors,
  Zap,
  AlertCircle,
  X,
} from 'lucide-react';
import type { MediaSourceInfo } from '../types/editor';
import { useScreenRecorder } from '../hooks/useScreenRecorder';
import { formatTime } from '../utils/timeline';

interface LandingCaptureProps {
  onMediaReady: (media: MediaSourceInfo) => void;
}

type CaptureQuality = 'native' | '1080p' | '720p';
type CaptureFps = 30 | 60;

const QUALITY_OPTIONS: { value: CaptureQuality; label: string }[] = [
  { value: 'native', label: '原畫質' },
  { value: '1080p', label: '1080p' },
  { value: '720p', label: '720p' },
];

const FPS_OPTIONS: { value: CaptureFps; label: string }[] = [
  { value: 30, label: '30 FPS' },
  { value: 60, label: '60 FPS' },
];

export async function loadVideoFileMetadata(file: File): Promise<MediaSourceInfo> {
  const url = URL.createObjectURL(file);

  return new Promise<MediaSourceInfo>((resolve, reject) => {
    const video = document.createElement('video');
    video.preload = 'metadata';
    video.muted = true;
    video.playsInline = true;

    const cleanup = () => {
      video.removeAttribute('src');
      video.load();
    };

    const finalize = (duration: number) => {
      const width = video.videoWidth || 1280;
      const height = video.videoHeight || 720;
      const safeDuration = Number.isFinite(duration) && duration > 0 ? duration : 1;
      cleanup();
      resolve({
        url,
        blob: file,
        fileName: file.name,
        duration: safeDuration,
        width,
        height,
        isRecording: false,
      });
    };

    video.onloadedmetadata = () => {
      if (Number.isFinite(video.duration) && video.duration > 0) {
        finalize(video.duration);
        return;
      }
      // Workaround for WebM files that report Infinity duration
      video.currentTime = 1e7;
      video.ontimeupdate = () => {
        video.ontimeupdate = null;
        const resolvedDuration =
          Number.isFinite(video.duration) && video.duration > 0
            ? video.duration
            : video.currentTime;
        finalize(resolvedDuration);
      };
    };

    video.onerror = () => {
      cleanup();
      URL.revokeObjectURL(url);
      reject(new Error('無法讀取影片中繼資料，請確認檔案為有效的 MP4、WebM 或 MOV 格式。'));
    };

    video.src = url;
  });
}

export function LandingCapture({ onMediaReady }: LandingCaptureProps) {
  const {
    status,
    countdown,
    elapsedSec,
    previewStream,
    error: recorderError,
    startRecording,
    pauseRecording,
    resumeRecording,
    stopRecording,
    cancelCountdown,
  } = useScreenRecorder({ onRecordingComplete: onMediaReady });

  const [countdownEnabled, setCountdownEnabled] = useState(true);
  const [quality, setQuality] = useState<CaptureQuality>('native');
  const [fps, setFps] = useState<CaptureFps>(60);
  const [isDragging, setIsDragging] = useState(false);
  const [isReadingFile, setIsReadingFile] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [isStopping, setIsStopping] = useState(false);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const liveVideoRef = useRef<HTMLVideoElement | null>(null);

  useEffect(() => {
    const videoEl = liveVideoRef.current;
    if (!videoEl) return;
    if (previewStream) {
      videoEl.srcObject = previewStream;
      void videoEl.play().catch(() => {
        // Ignore autoplay interruption
      });
    } else {
      videoEl.srcObject = null;
    }
  }, [previewStream]);

  const handleStartRecording = useCallback(async () => {
    setUploadError(null);
    await startRecording({ countdownEnabled, quality, fps });
  }, [countdownEnabled, fps, quality, startRecording]);

  const handleStopAndEdit = useCallback(async () => {
    if (isStopping) return;
    setIsStopping(true);
    try {
      const mediaInfo = await stopRecording();
      if (mediaInfo) {
        onMediaReady(mediaInfo);
      }
    } finally {
      setIsStopping(false);
    }
  }, [isStopping, onMediaReady, stopRecording]);

  const processVideoFile = useCallback(
    async (file: File) => {
      setUploadError(null);
      const ext = file.name.toLowerCase();
      const isSupported =
        file.type.startsWith('video/') ||
        ext.endsWith('.mp4') ||
        ext.endsWith('.webm') ||
        ext.endsWith('.mov');

      if (!isSupported) {
        setUploadError('不支援的檔案格式，請選擇 MP4、WebM 或 MOV 影片檔。');
        return;
      }

      setIsReadingFile(true);
      try {
        const mediaInfo = await loadVideoFileMetadata(file);
        onMediaReady(mediaInfo);
      } catch (err) {
        setUploadError(err instanceof Error ? err.message : '讀取影片失敗，請重試。');
      } finally {
        setIsReadingFile(false);
      }
    },
    [onMediaReady]
  );

  const handleFileChange = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      const file = e.target.files?.[0];
      if (file) {
        void processVideoFile(file);
      }
      e.target.value = '';
    },
    [processVideoFile]
  );

  const handleDrop = useCallback(
    (e: React.DragEvent<HTMLDivElement>) => {
      e.preventDefault();
      setIsDragging(false);
      const file = e.dataTransfer.files?.[0];
      if (file) {
        void processVideoFile(file);
      }
    },
    [processVideoFile]
  );

  const isActiveRecording = status === 'recording' || status === 'paused';

  return (
    <div className="relative min-h-screen w-full overflow-hidden bg-[#0b0d12] text-slate-100 flex flex-col">
      {/* Ambient studio glow */}
      <div
        className="pointer-events-none fixed inset-x-0 -top-48 h-96 opacity-40 blur-3xl"
        style={{
          background:
            'radial-gradient(ellipse 60% 50% at 50% 0%, rgba(99, 102, 241, 0.35), rgba(139, 92, 246, 0.14) 55%, transparent 100%)',
        }}
      />

      {/* Countdown Fullscreen Overlay */}
      {status === 'countdown' && (
        <div className="fixed inset-0 z-50 flex flex-col items-center justify-center bg-[#0b0d12]/85 backdrop-blur-md">
          <div className="relative flex flex-col items-center gap-6">
            <div className="flex h-40 w-40 items-center justify-center rounded-full border border-indigo-500/40 bg-indigo-500/10 shadow-[0_0_80px_rgba(99,102,241,0.35)]">
              <span className="text-8xl font-bold tracking-tight text-white tabular-nums">
                {countdown}
              </span>
            </div>
            <p className="text-base font-medium text-slate-300">即將開始螢幕錄影...</p>
            <button
              type="button"
              onClick={cancelCountdown}
              className="inline-flex items-center gap-2 rounded-lg border border-[#232938] bg-[#131720] px-4 py-2 text-sm font-medium text-slate-300 transition hover:border-slate-600 hover:text-white cursor-pointer"
            >
              <X className="h-4 w-4" />
              取消倒數
            </button>
          </div>
        </div>
      )}

      {/* Main Container */}
      <div className="relative z-10 mx-auto flex w-full max-w-5xl flex-1 flex-col justify-center px-6 py-12">
        {/* Hero Header */}
        <header className="mb-10 flex flex-col items-center text-center">
          <div className="mb-4 inline-flex items-center gap-2 rounded-full border border-indigo-500/30 bg-indigo-500/10 px-3.5 py-1 text-xs font-medium text-indigo-300">
            <ShieldCheck className="h-3.5 w-3.5 text-indigo-400" />
            <span>100% 本機瀏覽器運算，不上傳任何畫面</span>
          </div>

          <div className="flex items-center gap-3">
            <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-gradient-to-br from-indigo-500 to-violet-600 shadow-lg shadow-indigo-500/25">
              <Film className="h-6 w-6 text-white" />
            </div>
            <h1 className="text-3xl font-bold tracking-tight text-white sm:text-4xl">
              GIF Studio
            </h1>
          </div>

          <p className="mt-3 max-w-xl text-sm text-slate-400 sm:text-base">
            GIF Studio — 螢幕錄影與高質感 GIF 剪輯室。輕鬆錄製操作流程、剪除等待片段、套用
            Screen Studio 風格外框並一鍵匯出輕量高畫質 GIF。
          </p>
        </header>

        {/* Active Recording HUD */}
        {isActiveRecording ? (
          <section className="mx-auto w-full max-w-3xl rounded-2xl border border-[#232938] bg-[#131720] p-5 shadow-2xl shadow-black/50">
            <div className="mb-4 flex items-center justify-between">
              <div className="flex items-center gap-3">
                <span className="relative flex h-3 w-3">
                  {status === 'recording' ? (
                    <>
                      <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-rose-500 opacity-75" />
                      <span className="relative inline-flex h-3 w-3 rounded-full bg-rose-500" />
                    </>
                  ) : (
                    <span className="relative inline-flex h-3 w-3 rounded-full bg-amber-400" />
                  )}
                </span>
                <span className="text-sm font-semibold tracking-wide text-white">
                  {status === 'recording' ? 'REC 錄影中' : '已暫停錄影'}
                </span>
                <span className="rounded-md border border-[#232938] bg-[#0b0d12] px-2.5 py-0.5 font-mono text-sm font-semibold text-indigo-300 tabular-nums">
                  {formatTime(elapsedSec)}
                </span>
              </div>

              <span className="text-xs text-slate-400">
                {quality === 'native' ? '原畫質' : quality} · {fps} FPS
              </span>
            </div>

            {/* Live Preview Video */}
            <div className="relative aspect-video w-full overflow-hidden rounded-xl border border-[#232938] bg-[#0b0d12]">
              <video
                ref={liveVideoRef}
                autoPlay
                muted
                playsInline
                className="h-full w-full object-contain"
              />
              {status === 'paused' && (
                <div className="absolute inset-0 flex items-center justify-center bg-black/50 backdrop-blur-[2px]">
                  <span className="rounded-lg border border-amber-400/30 bg-amber-500/15 px-4 py-1.5 text-sm font-medium text-amber-200">
                    錄影已暫停
                  </span>
                </div>
              )}
            </div>

            {/* Recording Controls */}
            <div className="mt-5 flex flex-wrap items-center justify-center gap-3">
              {status === 'recording' ? (
                <button
                  type="button"
                  onClick={pauseRecording}
                  className="inline-flex items-center gap-2 rounded-xl border border-[#232938] bg-[#1a2030] px-5 py-2.5 text-sm font-medium text-slate-200 transition hover:border-slate-600 hover:bg-[#22293d] cursor-pointer"
                >
                  <Pause className="h-4 w-4" />
                  暫停錄影
                </button>
              ) : (
                <button
                  type="button"
                  onClick={resumeRecording}
                  className="inline-flex items-center gap-2 rounded-xl border border-indigo-500/40 bg-indigo-500/15 px-5 py-2.5 text-sm font-medium text-indigo-200 transition hover:bg-indigo-500/25 cursor-pointer"
                >
                  <Play className="h-4 w-4" />
                  繼續錄影
                </button>
              )}

              <button
                type="button"
                disabled={isStopping}
                onClick={handleStopAndEdit}
                className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-indigo-500 to-violet-600 px-6 py-2.5 text-sm font-semibold text-white shadow-lg shadow-indigo-500/25 transition hover:from-indigo-400 hover:to-violet-500 disabled:opacity-60 cursor-pointer"
              >
                <Square className="h-4 w-4 fill-current" />
                {isStopping ? '正在處理錄影...' : '停止並進入編輯'}
              </button>
            </div>
          </section>
        ) : (
          /* Two-Column Main Action Area */
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
            {/* Card 1: Screen Recording */}
            <div className="flex flex-col justify-between rounded-2xl border border-[#232938] bg-[#131720] p-6 shadow-xl shadow-black/30">
              <div>
                <div className="mb-5 flex items-center gap-3">
                  <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-indigo-500/30 bg-indigo-500/15 text-indigo-400">
                    <Monitor className="h-5 w-5" />
                  </div>
                  <div>
                    <h2 className="text-lg font-semibold text-white">螢幕錄影</h2>
                    <p className="text-xs text-slate-400">擷取整個螢幕、應用程式視窗或瀏覽器分頁</p>
                  </div>
                </div>

                <div className="space-y-4">
                  {/* Countdown Toggle */}
                  <div className="flex items-center justify-between rounded-xl border border-[#232938] bg-[#0b0d12]/70 px-4 py-3">
                    <div className="flex items-center gap-2.5">
                      <Timer className="h-4 w-4 text-indigo-400" />
                      <div>
                        <div className="text-sm font-medium text-slate-200">3-2-1 錄前倒數</div>
                        <div className="text-xs text-slate-500">選取畫面後給予 3 秒準備時間</div>
                      </div>
                    </div>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={countdownEnabled}
                      onClick={() => setCountdownEnabled((v) => !v)}
                      className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors cursor-pointer ${
                        countdownEnabled ? 'bg-indigo-500' : 'bg-[#232938]'
                      }`}
                    >
                      <span
                        className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${
                          countdownEnabled ? 'translate-x-6' : 'translate-x-1'
                        }`}
                      />
                    </button>
                  </div>

                  {/* Quality Selector */}
                  <div>
                    <label className="mb-2 block text-xs font-medium text-slate-400">
                      錄製解析度
                    </label>
                    <div className="grid grid-cols-3 gap-2 rounded-xl border border-[#232938] bg-[#0b0d12]/70 p-1">
                      {QUALITY_OPTIONS.map((opt) => (
                        <button
                          key={opt.value}
                          type="button"
                          onClick={() => setQuality(opt.value)}
                          className={`rounded-lg py-2 text-xs font-medium transition cursor-pointer ${
                            quality === opt.value
                              ? 'bg-indigo-500/20 text-indigo-300 ring-1 ring-indigo-500/40'
                              : 'text-slate-400 hover:text-slate-200'
                          }`}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Capture FPS Selector */}
                  <div>
                    <label className="mb-2 block text-xs font-medium text-slate-400">
                      擷取幀率
                    </label>
                    <div className="grid grid-cols-2 gap-2 rounded-xl border border-[#232938] bg-[#0b0d12]/70 p-1">
                      {FPS_OPTIONS.map((opt) => (
                        <button
                          key={opt.value}
                          type="button"
                          onClick={() => setFps(opt.value)}
                          className={`rounded-lg py-2 text-xs font-medium tabular-nums transition cursor-pointer ${
                            fps === opt.value
                              ? 'bg-indigo-500/20 text-indigo-300 ring-1 ring-indigo-500/40'
                              : 'text-slate-400 hover:text-slate-200'
                          }`}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                {recorderError && (
                  <div className="mt-4 flex items-start gap-2 rounded-xl border border-rose-500/30 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-300">
                    <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                    <span>{recorderError}</span>
                  </div>
                )}
              </div>

              <button
                type="button"
                onClick={handleStartRecording}
                className="mt-6 flex w-full items-center justify-center gap-2.5 rounded-xl bg-gradient-to-r from-indigo-500 to-violet-600 px-5 py-3.5 text-sm font-semibold text-white shadow-lg shadow-indigo-500/25 transition hover:from-indigo-400 hover:to-violet-500 active:scale-[0.99] cursor-pointer"
              >
                <Video className="h-4 w-4" />
                開始螢幕錄影
              </button>
            </div>

            {/* Card 2: Upload Video */}
            <div className="flex flex-col justify-between rounded-2xl border border-[#232938] bg-[#131720] p-6 shadow-xl shadow-black/30">
              <div className="mb-5 flex items-center gap-3">
                <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-violet-500/30 bg-violet-500/15 text-violet-400">
                  <Upload className="h-5 w-5" />
                </div>
                <div>
                  <h2 className="text-lg font-semibold text-white">匯入現有影片</h2>
                  <p className="text-xs text-slate-400">支援 MP4、WebM、MOV 格式本機直接剪輯</p>
                </div>
              </div>

              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  setIsDragging(true);
                }}
                onDragLeave={() => setIsDragging(false)}
                onDrop={handleDrop}
                onClick={() => fileInputRef.current?.click()}
                className={`group flex flex-1 min-h-[220px] flex-col items-center justify-center rounded-xl border-2 border-dashed p-6 text-center transition cursor-pointer ${
                  isDragging
                    ? 'border-indigo-400 bg-indigo-500/10'
                    : 'border-[#232938] bg-[#0b0d12]/60 hover:border-indigo-500/50 hover:bg-[#0b0d12]/90'
                }`}
              >
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="video/mp4,video/webm,video/quicktime,.mp4,.webm,.mov"
                  onChange={handleFileChange}
                  className="hidden"
                />

                <div className="mb-4 flex h-14 w-14 items-center justify-center rounded-2xl border border-[#232938] bg-[#131720] text-slate-400 transition group-hover:border-indigo-500/40 group-hover:text-indigo-400">
                  <Upload className="h-6 w-6" />
                </div>

                {isReadingFile ? (
                  <p className="text-sm font-medium text-indigo-300">正在解析影片資訊...</p>
                ) : (
                  <>
                    <p className="text-sm font-medium text-slate-200">
                      拖放影片至此處，或點擊選擇檔案
                    </p>
                    <p className="mt-1.5 text-xs text-slate-500">
                      支援 MP4 / WebM / MOV · 檔案僅保留於瀏覽器記憶體中
                    </p>
                  </>
                )}
              </div>

              {uploadError && (
                <div className="mt-4 flex items-start gap-2 rounded-xl border border-rose-500/30 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-300">
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                  <span>{uploadError}</span>
                </div>
              )}
            </div>
          </div>
        )}

        {/* Feature Highlights Footer */}
        <footer className="mt-10 grid grid-cols-1 gap-3 sm:grid-cols-3">
          <div className="flex items-center gap-3 rounded-xl border border-[#232938]/80 bg-[#131720]/60 px-4 py-3">
            <Sparkles className="h-4 w-4 shrink-0 text-indigo-400" />
            <span className="text-xs text-slate-400">Screen Studio 質感漸層外框與圓角陰影</span>
          </div>
          <div className="flex items-center gap-3 rounded-xl border border-[#232938]/80 bg-[#131720]/60 px-4 py-3">
            <Scissors className="h-4 w-4 shrink-0 text-violet-400" />
            <span className="text-xs text-slate-400">自由剪除中間等待片段、變速與 Ping-Pong</span>
          </div>
          <div className="flex items-center gap-3 rounded-xl border border-[#232938]/80 bg-[#131720]/60 px-4 py-3">
            <Zap className="h-4 w-4 shrink-0 text-indigo-400" />
            <span className="text-xs text-slate-400">Web Worker 極速抖色編碼，支援 Discord 體積警示</span>
          </div>
        </footer>
      </div>
    </div>
  );
}
