export type LoopMode = 'normal' | 'pingpong' | 'reverse';

export type ShadowLevel = 'none' | 'sm' | 'md' | 'lg';

export type DitheringMode = 'none' | 'floyd-steinberg' | 'bayer';

export type ExportPresetId = 'high' | 'github' | 'discord' | 'tiny' | 'custom';

export interface CutRange {
  id: string;
  start: number;
  end: number;
}

export interface TimeSegment {
  start: number;
  end: number;
}

export interface TimingSettings {
  trimStart: number;
  trimEnd: number;
  cuts: CutRange[];
  speed: number;
  loopMode: LoopMode;
  endFreezeSec: number;
}

export interface CropRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface BackgroundPreset {
  id: string;
  name: string;
  type: 'gradient' | 'solid' | 'transparent';
  css: string;
  colors?: string[];
  angle?: number;
}

export interface FrameStyle {
  enabled: boolean;
  backgroundId: string;
  padding: number;
  borderRadius: number;
  shadowLevel: ShadowLevel;
}

export interface ExportSettings {
  fps: number;
  width: number;
  maxColors: 32 | 64 | 128 | 256;
  dithering: DitheringMode;
  presetId: ExportPresetId;
}

export interface FramePlan {
  sourceTime: number;
  delayMs: number;
}

export interface MediaSourceInfo {
  url: string;
  blob?: Blob;
  fileName: string;
  duration: number;
  width: number;
  height: number;
  isRecording: boolean;
}

export interface ExportResult {
  blob: Blob;
  url: string;
  sizeBytes: number;
  frameCount: number;
  width: number;
  height: number;
  durationSec: number;
  coverPngUrl: string;
}
