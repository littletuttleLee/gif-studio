import { useState } from 'react';
import {
  AlertTriangle,
  Check,
  Crop,
  Download,
  Gauge,
  Palette,
  RotateCcw,
  Sparkles,
} from 'lucide-react';
import type {
  CropRect,
  DitheringMode,
  ExportPresetId,
  ExportSettings,
  FrameStyle,
  LoopMode,
  MediaSourceInfo,
  ShadowLevel,
  TimingSettings,
} from '../types/editor';
import {
  BACKGROUND_PRESETS,
  EXPORT_PRESETS,
  computeOutputDimensions,
} from '../utils/canvasRenderer';
import { estimateGifSizeBytes, formatBytes } from '../utils/timeline';

interface InspectorPanelProps {
  media: MediaSourceInfo;
  timing: TimingSettings;
  effectiveDuration: number;
  estimatedFrameCount: number;
  crop: CropRect;
  aspectRatio: number | null;
  style: FrameStyle;
  exportSettings: ExportSettings;
  isCropMode: boolean;
  onChangeTiming: (updater: (prev: TimingSettings) => TimingSettings) => void;
  onToggleCropMode: () => void;
  onSelectAspectRatio: (ratio: number | null) => void;
  onResetCrop: () => void;
  onChangeStyle: (updater: (prev: FrameStyle) => FrameStyle) => void;
  onChangeExportSettings: (updater: (prev: ExportSettings) => ExportSettings) => void;
  onStartExport: () => void;
}

type InspectorTab = 'timing' | 'appearance' | 'export';

const SPEED_PRESETS = [0.5, 1, 1.5, 2, 3];

const LOOP_OPTIONS: { value: LoopMode; label: string; desc: string }[] = [
  { value: 'normal', label: '標準循環', desc: '從頭到尾無限重播' },
  { value: 'pingpong', label: '來回 Ping-Pong', desc: '播完後倒回無縫銜接' },
  { value: 'reverse', label: '倒放', desc: '由結尾往起點反向播放' },
];

const ASPECT_OPTIONS: { label: string; ratio: number | null }[] = [
  { label: '自由', ratio: null },
  { label: '16:9', ratio: 16 / 9 },
  { label: '4:3', ratio: 4 / 3 },
  { label: '1:1', ratio: 1 },
  { label: '9:16', ratio: 9 / 16 },
];

const SHADOW_OPTIONS: { value: ShadowLevel; label: string }[] = [
  { value: 'none', label: '無' },
  { value: 'sm', label: '輕微' },
  { value: 'md', label: '柔和' },
  { value: 'lg', label: '強烈' },
];

const COLOR_OPTIONS: (32 | 64 | 128 | 256)[] = [32, 64, 128, 256];

const DITHER_OPTIONS: { value: DitheringMode; label: string }[] = [
  { value: 'none', label: '關閉' },
  { value: 'floyd-steinberg', label: 'Floyd-Steinberg' },
  { value: 'bayer', label: 'Bayer' },
];

const PRESET_ORDER: Exclude<ExportPresetId, 'custom'>[] = ['high', 'github', 'discord', 'tiny'];
const DISCORD_LIMIT_BYTES = 10 * 1024 * 1024;

export function InspectorPanel({
  media,
  timing,
  effectiveDuration,
  estimatedFrameCount,
  crop,
  aspectRatio,
  style,
  exportSettings,
  isCropMode,
  onChangeTiming,
  onToggleCropMode,
  onSelectAspectRatio,
  onResetCrop,
  onChangeStyle,
  onChangeExportSettings,
  onStartExport,
}: InspectorPanelProps) {
  const [activeTab, setActiveTab] = useState<InspectorTab>('timing');

  const outDims = computeOutputDimensions(
    media.width,
    media.height,
    crop,
    style,
    exportSettings.width
  );

  const estimatedBytes = estimateGifSizeBytes(
    outDims.width,
    outDims.height,
    estimatedFrameCount,
    exportSettings.maxColors
  );

  const exceedsDiscordLimit = estimatedBytes > DISCORD_LIMIT_BYTES;

  return (
    <aside className="flex w-[340px] shrink-0 flex-col border-l border-[#232938] bg-[#131720]">
      {/* 3 Clean Tabs */}
      <div className="grid grid-cols-3 border-b border-[#232938] p-1.5">
        {(
          [
            { id: 'timing', label: '節奏', icon: Gauge },
            { id: 'appearance', label: '外觀', icon: Palette },
            { id: 'export', label: '匯出', icon: Download },
          ] as const
        ).map((tab) => {
          const Icon = tab.icon;
          const isActive = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`flex items-center justify-center gap-1.5 rounded-lg py-2 text-xs font-medium transition cursor-pointer ${
                isActive
                  ? 'bg-indigo-500/20 text-indigo-300 ring-1 ring-indigo-500/40'
                  : 'text-slate-400 hover:bg-[#1a2030] hover:text-slate-200'
              }`}
            >
              <Icon className="h-3.5 w-3.5" />
              {tab.label}
            </button>
          );
        })}
      </div>

      {/* Tab Content */}
      <div className="flex-1 overflow-y-auto p-4 space-y-5">
        {activeTab === 'timing' && (
          <>
            {/* Speed Control */}
            <section className="space-y-3">
              <div className="flex items-center justify-between">
                <label className="text-xs font-semibold text-slate-200">播放速度</label>
                <span className="rounded-md border border-[#232938] bg-[#0b0d12] px-2 py-0.5 font-mono text-xs font-semibold text-indigo-300 tabular-nums">
                  {timing.speed.toFixed(2).replace(/\.00$/, '').replace(/(\.\d)0$/, '$1')}x
                </span>
              </div>

              <input
                type="range"
                min={0.25}
                max={4}
                step={0.05}
                value={timing.speed}
                onChange={(e) => {
                  const speed = parseFloat(e.target.value);
                  onChangeTiming((prev) => ({ ...prev, speed }));
                }}
                className="w-full"
              />

              <div className="grid grid-cols-5 gap-1.5">
                {SPEED_PRESETS.map((spd) => (
                  <button
                    key={spd}
                    type="button"
                    onClick={() => onChangeTiming((prev) => ({ ...prev, speed: spd }))}
                    className={`rounded-lg border py-1.5 font-mono text-xs tabular-nums transition cursor-pointer ${
                      Math.abs(timing.speed - spd) < 0.01
                        ? 'border-indigo-500/50 bg-indigo-500/20 text-indigo-200'
                        : 'border-[#232938] bg-[#0b0d12]/60 text-slate-400 hover:border-slate-600 hover:text-slate-200'
                    }`}
                  >
                    {spd}x
                  </button>
                ))}
              </div>
            </section>

            {/* Loop Mode Selector */}
            <section className="space-y-2.5 border-t border-[#232938]/80 pt-5">
              <label className="block text-xs font-semibold text-slate-200">循環模式</label>
              <div className="space-y-2">
                {LOOP_OPTIONS.map((opt) => {
                  const selected = timing.loopMode === opt.value;
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => onChangeTiming((prev) => ({ ...prev, loopMode: opt.value }))}
                      className={`flex w-full items-center justify-between rounded-xl border px-3.5 py-2.5 text-left transition cursor-pointer ${
                        selected
                          ? 'border-indigo-500/50 bg-indigo-500/15 text-white'
                          : 'border-[#232938] bg-[#0b0d12]/60 text-slate-300 hover:border-slate-600'
                      }`}
                    >
                      <div>
                        <div className="text-xs font-semibold">{opt.label}</div>
                        <div className="text-[11px] text-slate-400">{opt.desc}</div>
                      </div>
                      {selected && <Check className="h-4 w-4 shrink-0 text-indigo-400" />}
                    </button>
                  );
                })}
              </div>
            </section>

            {/* End Freeze Slider */}
            <section className="space-y-3 border-t border-[#232938]/80 pt-5">
              <div className="flex items-center justify-between">
                <div>
                  <label className="block text-xs font-semibold text-slate-200">結尾定格停留</label>
                  <p className="text-[11px] text-slate-500">讓最後一格多停留幾秒方便閱讀</p>
                </div>
                <span className="rounded-md border border-[#232938] bg-[#0b0d12] px-2 py-0.5 font-mono text-xs font-semibold text-indigo-300 tabular-nums">
                  {timing.endFreezeSec.toFixed(1)}s
                </span>
              </div>

              <input
                type="range"
                min={0}
                max={3}
                step={0.1}
                value={timing.endFreezeSec}
                onChange={(e) => {
                  const endFreezeSec = parseFloat(e.target.value);
                  onChangeTiming((prev) => ({ ...prev, endFreezeSec }));
                }}
                className="w-full"
              />
            </section>
          </>
        )}

        {activeTab === 'appearance' && (
          <>
            {/* Crop Section */}
            <section className="space-y-3">
              <div className="flex items-center justify-between">
                <label className="text-xs font-semibold text-slate-200">畫面裁切</label>
                <button
                  type="button"
                  onClick={onResetCrop}
                  className="inline-flex items-center gap-1 text-[11px] text-slate-400 transition hover:text-indigo-300 cursor-pointer"
                >
                  <RotateCcw className="h-3 w-3" />
                  重設裁切
                </button>
              </div>

              <button
                type="button"
                onClick={onToggleCropMode}
                className={`flex w-full items-center justify-center gap-2 rounded-xl border py-2.5 text-xs font-semibold transition cursor-pointer ${
                  isCropMode
                    ? 'border-indigo-400 bg-indigo-500/20 text-indigo-200'
                    : 'border-[#232938] bg-[#0b0d12]/70 text-slate-200 hover:border-indigo-500/40'
                }`}
              >
                {isCropMode ? <Check className="h-4 w-4" /> : <Crop className="h-4 w-4" />}
                {isCropMode ? '完成裁切預覽' : '進入裁切模式'}
              </button>

              <div>
                <span className="mb-1.5 block text-[11px] text-slate-400">比例鎖定</span>
                <div className="grid grid-cols-5 gap-1.5">
                  {ASPECT_OPTIONS.map((opt) => {
                    const isSelected =
                      (opt.ratio === null && aspectRatio === null) ||
                      (opt.ratio !== null &&
                        aspectRatio !== null &&
                        Math.abs(opt.ratio - aspectRatio) < 0.01);
                    return (
                      <button
                        key={opt.label}
                        type="button"
                        onClick={() => onSelectAspectRatio(opt.ratio)}
                        className={`rounded-lg border py-1.5 text-[11px] font-medium transition cursor-pointer ${
                          isSelected
                            ? 'border-indigo-500/50 bg-indigo-500/20 text-indigo-200'
                            : 'border-[#232938] bg-[#0b0d12]/60 text-slate-400 hover:border-slate-600 hover:text-slate-200'
                        }`}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
              </div>
            </section>

            {/* Screen Studio Frame Toggle */}
            <section className="space-y-4 border-t border-[#232938]/80 pt-5">
              <div className="flex items-center justify-between">
                <div>
                  <div className="text-xs font-semibold text-slate-200">Screen Studio 外框</div>
                  <div className="text-[11px] text-slate-500">套用漸層背景、留白、圓角與陰影</div>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={style.enabled}
                  onClick={() => onChangeStyle((prev) => ({ ...prev, enabled: !prev.enabled }))}
                  className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors cursor-pointer ${
                    style.enabled ? 'bg-indigo-500' : 'bg-[#232938]'
                  }`}
                >
                  <span
                    className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${
                      style.enabled ? 'translate-x-6' : 'translate-x-1'
                    }`}
                  />
                </button>
              </div>

              <div className={style.enabled ? 'space-y-4' : 'space-y-4 opacity-45 pointer-events-none'}>
                {/* 8 Background Swatches */}
                <div>
                  <span className="mb-2 block text-[11px] font-medium text-slate-400">背景主題</span>
                  <div className="grid grid-cols-4 gap-2">
                    {BACKGROUND_PRESETS.map((preset) => {
                      const active = style.backgroundId === preset.id;
                      return (
                        <button
                          key={preset.id}
                          type="button"
                          title={preset.name}
                          onClick={() =>
                            onChangeStyle((prev) => ({ ...prev, backgroundId: preset.id }))
                          }
                          className={`group flex flex-col items-center gap-1 rounded-xl border p-1.5 transition cursor-pointer ${
                            active
                              ? 'border-indigo-400 bg-indigo-500/15'
                              : 'border-[#232938] bg-[#0b0d12]/60 hover:border-slate-600'
                          }`}
                        >
                          <div
                            className={`h-7 w-full rounded-lg border border-white/10 ${
                              preset.type === 'transparent' ? 'checkerboard' : ''
                            }`}
                            style={
                              preset.type === 'transparent'
                                ? undefined
                                : { background: preset.css }
                            }
                          />
                          <span className="truncate w-full text-center text-[10px] text-slate-300">
                            {preset.name}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Padding Slider */}
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-slate-300">外框留白 (Padding)</span>
                    <span className="font-mono text-indigo-300 tabular-nums">{style.padding} px</span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={80}
                    step={2}
                    value={style.padding}
                    onChange={(e) => {
                      const padding = parseInt(e.target.value, 10);
                      onChangeStyle((prev) => ({ ...prev, padding }));
                    }}
                    className="w-full"
                  />
                </div>

                {/* Border Radius Slider */}
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-slate-300">畫面圓角 (Radius)</span>
                    <span className="font-mono text-indigo-300 tabular-nums">
                      {style.borderRadius} px
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={32}
                    step={2}
                    value={style.borderRadius}
                    onChange={(e) => {
                      const borderRadius = parseInt(e.target.value, 10);
                      onChangeStyle((prev) => ({ ...prev, borderRadius }));
                    }}
                    className="w-full"
                  />
                </div>

                {/* Shadow Level Selector */}
                <div>
                  <span className="mb-1.5 block text-xs text-slate-300">立體陰影</span>
                  <div className="grid grid-cols-4 gap-1.5">
                    {SHADOW_OPTIONS.map((opt) => (
                      <button
                        key={opt.value}
                        type="button"
                        onClick={() =>
                          onChangeStyle((prev) => ({ ...prev, shadowLevel: opt.value }))
                        }
                        className={`rounded-lg border py-1.5 text-xs font-medium transition cursor-pointer ${
                          style.shadowLevel === opt.value
                            ? 'border-indigo-500/50 bg-indigo-500/20 text-indigo-200'
                            : 'border-[#232938] bg-[#0b0d12]/60 text-slate-400 hover:border-slate-600 hover:text-slate-200'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            </section>
          </>
        )}

        {activeTab === 'export' && (
          <>
            {/* 4 Platform Preset Cards */}
            <section className="space-y-2.5">
              <label className="block text-xs font-semibold text-slate-200">平台預設方案</label>
              <div className="grid grid-cols-2 gap-2">
                {PRESET_ORDER.map((presetId) => {
                  const preset = EXPORT_PRESETS[presetId];
                  const active = exportSettings.presetId === presetId;
                  return (
                    <button
                      key={presetId}
                      type="button"
                      onClick={() =>
                        onChangeExportSettings(() => ({
                          fps: preset.fps,
                          width: preset.width,
                          maxColors: preset.maxColors,
                          dithering: preset.dithering,
                          presetId,
                        }))
                      }
                      className={`rounded-xl border p-2.5 text-left transition cursor-pointer ${
                        active
                          ? 'border-indigo-500/60 bg-indigo-500/15 shadow-sm shadow-indigo-500/15'
                          : 'border-[#232938] bg-[#0b0d12]/60 hover:border-slate-600'
                      }`}
                    >
                      <div className="text-xs font-semibold text-white">{preset.label}</div>
                      <div className="mt-0.5 text-[10px] leading-snug text-slate-400">
                        {preset.desc}
                      </div>
                    </button>
                  );
                })}
              </div>
            </section>

            {/* Fine-grained Export Controls */}
            <section className="space-y-4 border-t border-[#232938]/80 pt-4">
              {/* FPS Slider */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="text-slate-300">幀率 (FPS)</span>
                  <span className="font-mono font-semibold text-indigo-300 tabular-nums">
                    {exportSettings.fps} FPS
                  </span>
                </div>
                <input
                  type="range"
                  min={5}
                  max={30}
                  step={1}
                  value={exportSettings.fps}
                  onChange={(e) => {
                    const fps = parseInt(e.target.value, 10);
                    onChangeExportSettings((prev) => ({ ...prev, fps, presetId: 'custom' }));
                  }}
                  className="w-full"
                />
              </div>

              {/* Output Width Slider */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="text-slate-300">輸出寬度</span>
                  <span className="font-mono font-semibold text-indigo-300 tabular-nums">
                    {outDims.width} × {outDims.height}
                  </span>
                </div>
                <input
                  type="range"
                  min={320}
                  max={1920}
                  step={16}
                  value={exportSettings.width}
                  onChange={(e) => {
                    const width = parseInt(e.target.value, 10);
                    onChangeExportSettings((prev) => ({ ...prev, width, presetId: 'custom' }));
                  }}
                  className="w-full"
                />
              </div>

              {/* Max Colors Selector */}
              <div>
                <span className="mb-1.5 block text-xs text-slate-300">最大色盤數</span>
                <div className="grid grid-cols-4 gap-1.5">
                  {COLOR_OPTIONS.map((c) => (
                    <button
                      key={c}
                      type="button"
                      onClick={() =>
                        onChangeExportSettings((prev) => ({
                          ...prev,
                          maxColors: c,
                          presetId: 'custom',
                        }))
                      }
                      className={`rounded-lg border py-1.5 font-mono text-xs tabular-nums transition cursor-pointer ${
                        exportSettings.maxColors === c
                          ? 'border-indigo-500/50 bg-indigo-500/20 text-indigo-200'
                          : 'border-[#232938] bg-[#0b0d12]/60 text-slate-400 hover:border-slate-600 hover:text-slate-200'
                      }`}
                    >
                      {c}色
                    </button>
                  ))}
                </div>
              </div>

              {/* Dithering Selector */}
              <div>
                <span className="mb-1.5 block text-xs text-slate-300">色彩抖動 (Dithering)</span>
                <div className="grid grid-cols-3 gap-1.5">
                  {DITHER_OPTIONS.map((opt) => (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() =>
                        onChangeExportSettings((prev) => ({
                          ...prev,
                          dithering: opt.value,
                          presetId: 'custom',
                        }))
                      }
                      className={`rounded-lg border px-1.5 py-1.5 text-[11px] font-medium transition cursor-pointer ${
                        exportSettings.dithering === opt.value
                          ? 'border-indigo-500/50 bg-indigo-500/20 text-indigo-200'
                          : 'border-[#232938] bg-[#0b0d12]/60 text-slate-400 hover:border-slate-600 hover:text-slate-200'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>
            </section>

            {/* Live Summary Card */}
            <section className="rounded-xl border border-[#232938] bg-[#0b0d12]/80 p-3.5 space-y-2.5">
              <div className="flex items-center justify-between text-xs">
                <span className="text-slate-400">預估影格數</span>
                <span className="font-mono font-semibold text-slate-200 tabular-nums">
                  {estimatedFrameCount} 格
                </span>
              </div>
              <div className="flex items-center justify-between text-xs">
                <span className="text-slate-400">輸出總時長</span>
                <span className="font-mono font-semibold text-slate-200 tabular-nums">
                  {effectiveDuration.toFixed(2)} 秒
                </span>
              </div>
              <div className="flex items-center justify-between text-xs">
                <span className="text-slate-400">預估體積</span>
                <span
                  className={`font-mono font-semibold tabular-nums ${
                    exceedsDiscordLimit ? 'text-amber-400' : 'text-emerald-400'
                  }`}
                >
                  ~{formatBytes(estimatedBytes)}
                </span>
              </div>

              {exceedsDiscordLimit && (
                <div className="flex items-center gap-2 rounded-lg border border-amber-500/30 bg-amber-500/10 px-2.5 py-1.5 text-[11px] text-amber-300">
                  <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                  <span>預估超過 Discord 10MB 上傳限制，建議降低寬度或 FPS</span>
                </div>
              )}
            </section>
          </>
        )}
      </div>

      {/* Persistent Primary Export CTA */}
      <div className="border-t border-[#232938] p-4">
        <button
          type="button"
          onClick={onStartExport}
          className="flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-indigo-500 to-violet-600 px-4 py-3 text-sm font-semibold text-white shadow-lg shadow-indigo-500/25 transition hover:from-indigo-400 hover:to-violet-500 active:scale-[0.99] cursor-pointer"
        >
          <Sparkles className="h-4 w-4" />
          匯出 GIF
        </button>
      </div>
    </aside>
  );
}
