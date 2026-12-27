import { useCallback } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Download,
  Image as ImageIcon,
  Loader2,
  X,
} from 'lucide-react';
import type { ExportResult } from '../types/editor';
import { formatBytes } from '../utils/timeline';

interface ExportModalProps {
  isOpen: boolean;
  status: 'idle' | 'capturing' | 'encoding' | 'done' | 'error';
  progress: number;
  statusText: string;
  result: ExportResult | null;
  error: string | null;
  fileNameBase: string;
  onCancel: () => void;
  onClose: () => void;
}

export function ExportModal({
  isOpen,
  status,
  progress,
  statusText,
  result,
  error,
  fileNameBase,
  onCancel,
  onClose,
}: ExportModalProps) {
  const handleDownloadGif = useCallback(() => {
    if (!result) return;
    const a = document.createElement('a');
    a.href = result.url;
    a.download = `${fileNameBase}.gif`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  }, [fileNameBase, result]);

  const handleDownloadCover = useCallback(() => {
    if (!result) return;
    const a = document.createElement('a');
    a.href = result.coverPngUrl;
    a.download = `${fileNameBase}-cover.png`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  }, [fileNameBase, result]);

  if (!isOpen) return null;

  const isWorking = status === 'capturing' || status === 'encoding';
  const clampedProgress = Math.max(0, Math.min(100, Math.round(progress)));

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#0b0d12]/80 p-4 backdrop-blur-md">
      <div className="relative flex w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-[#232938] bg-[#131720] shadow-2xl shadow-black/70">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-[#232938] px-6 py-4">
          <div className="flex items-center gap-2.5">
            {isWorking && <Loader2 className="h-5 w-5 animate-spin text-indigo-400" />}
            {status === 'done' && <CheckCircle2 className="h-5 w-5 text-emerald-400" />}
            {status === 'error' && <AlertCircle className="h-5 w-5 text-rose-400" />}
            <h2 className="text-base font-semibold text-white">
              {isWorking
                ? '正在匯出 GIF'
                : status === 'done'
                  ? 'GIF 匯出完成'
                  : status === 'error'
                    ? '匯出發生錯誤'
                    : '匯出 GIF'}
            </h2>
          </div>

          <button
            type="button"
            onClick={isWorking ? onCancel : onClose}
            className="rounded-lg p-1.5 text-slate-400 transition hover:bg-[#1e2433] hover:text-white cursor-pointer"
            aria-label="關閉"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Body */}
        <div className="p-6">
          {isWorking && (
            <div className="py-6">
              {/* Two-stage progress indicator */}
              <div className="mb-4 flex items-center justify-between text-xs">
                <div className="flex items-center gap-2">
                  <span
                    className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 font-medium ${
                      status === 'capturing'
                        ? 'bg-indigo-500/20 text-indigo-300 ring-1 ring-indigo-500/40'
                        : 'bg-emerald-500/15 text-emerald-300'
                    }`}
                  >
                    1. 擷取畫格
                  </span>
                  <span className="text-slate-600">→</span>
                  <span
                    className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 font-medium ${
                      status === 'encoding'
                        ? 'bg-violet-500/20 text-violet-300 ring-1 ring-violet-500/40'
                        : 'bg-[#1a2030] text-slate-500'
                    }`}
                  >
                    2. GIF 編碼壓縮
                  </span>
                </div>
                <span className="font-mono text-sm font-semibold text-indigo-300 tabular-nums">
                  {clampedProgress}%
                </span>
              </div>

              {/* Progress Bar */}
              <div className="h-2.5 w-full overflow-hidden rounded-full bg-[#0b0d12] ring-1 ring-[#232938]">
                <div
                  className="h-full rounded-full bg-gradient-to-r from-indigo-500 to-violet-500 transition-all duration-150"
                  style={{ width: `${clampedProgress}%` }}
                />
              </div>

              <p className="mt-3 text-center text-xs text-slate-400">
                {statusText || (status === 'capturing' ? '正在逐格渲染畫面...' : '正在量化色彩與編碼 GIF...')}
              </p>

              <div className="mt-6 flex justify-center">
                <button
                  type="button"
                  onClick={onCancel}
                  className="rounded-xl border border-[#232938] bg-[#1a2030] px-5 py-2 text-xs font-medium text-slate-300 transition hover:border-rose-500/40 hover:text-rose-300 cursor-pointer"
                >
                  取消匯出
                </button>
              </div>
            </div>
          )}

          {status === 'error' && (
            <div className="flex flex-col items-center py-6 text-center">
              <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-full bg-rose-500/15 text-rose-400">
                <AlertCircle className="h-6 w-6" />
              </div>
              <p className="text-sm font-medium text-rose-300">{error || '匯出時發生未預期的錯誤'}</p>
              <button
                type="button"
                onClick={onClose}
                className="mt-5 rounded-xl border border-[#232938] bg-[#1a2030] px-5 py-2 text-sm font-medium text-slate-200 transition hover:bg-[#232b40] cursor-pointer"
              >
                返回編輯
              </button>
            </div>
          )}

          {status === 'done' && result && (
            <div className="space-y-5">
              {/* Live Playable GIF Preview */}
              <div className="flex max-h-[360px] items-center justify-center overflow-hidden rounded-xl border border-[#232938] bg-[#0b0d12] checkerboard p-3">
                <img
                  src={result.url}
                  alt="匯出的 GIF 預覽"
                  className="max-h-[330px] max-w-full rounded-lg object-contain shadow-lg"
                />
              </div>

              {/* Output Metadata Stats */}
              <div className="grid grid-cols-3 gap-3">
                <div className="rounded-xl border border-[#232938] bg-[#0b0d12]/70 px-3.5 py-2.5 text-center">
                  <div className="text-[11px] text-slate-500">實際檔案大小</div>
                  <div className="mt-0.5 font-mono text-sm font-semibold text-white tabular-nums">
                    {formatBytes(result.sizeBytes)}
                  </div>
                </div>
                <div className="rounded-xl border border-[#232938] bg-[#0b0d12]/70 px-3.5 py-2.5 text-center">
                  <div className="text-[11px] text-slate-500">輸出尺寸</div>
                  <div className="mt-0.5 font-mono text-sm font-semibold text-white tabular-nums">
                    {result.width} × {result.height}
                  </div>
                </div>
                <div className="rounded-xl border border-[#232938] bg-[#0b0d12]/70 px-3.5 py-2.5 text-center">
                  <div className="text-[11px] text-slate-500">總影格數 / 時長</div>
                  <div className="mt-0.5 font-mono text-sm font-semibold text-white tabular-nums">
                    {result.frameCount} 格 · {result.durationSec.toFixed(1)}s
                  </div>
                </div>
              </div>

              {/* Action Buttons */}
              <div className="flex flex-wrap items-center justify-end gap-3 pt-1">
                <button
                  type="button"
                  onClick={onClose}
                  className="rounded-xl border border-[#232938] bg-transparent px-4 py-2.5 text-sm font-medium text-slate-300 transition hover:bg-[#1a2030] hover:text-white cursor-pointer"
                >
                  繼續編輯
                </button>
                <button
                  type="button"
                  onClick={handleDownloadCover}
                  className="inline-flex items-center gap-2 rounded-xl border border-[#232938] bg-[#1a2030] px-4 py-2.5 text-sm font-medium text-slate-200 transition hover:border-slate-600 hover:bg-[#232b40] cursor-pointer"
                >
                  <ImageIcon className="h-4 w-4" />
                  下載封面 PNG
                </button>
                <button
                  type="button"
                  onClick={handleDownloadGif}
                  className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-indigo-500 to-violet-600 px-5 py-2.5 text-sm font-semibold text-white shadow-lg shadow-indigo-500/25 transition hover:from-indigo-400 hover:to-violet-500 cursor-pointer"
                >
                  <Download className="h-4 w-4" />
                  下載 GIF
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
