import type {
  CutRange,
  FramePlan,
  LoopMode,
  TimeSegment,
  TimingSettings,
} from '../types/editor';

const EPSILON = 1e-6;
const MIN_DELAY_MS = 20;

/**
 * Clamps cuts to [trimStart, trimEnd], merges overlapping/adjacent cuts,
 * and returns sorted non-empty kept segments.
 */
export function getKeptSegments(
  trimStart: number,
  trimEnd: number,
  cuts: CutRange[]
): TimeSegment[] {
  const safeStart = Math.max(0, Number.isFinite(trimStart) ? trimStart : 0);
  const safeEnd = Math.max(0, Number.isFinite(trimEnd) ? trimEnd : 0);

  if (safeEnd <= safeStart + EPSILON) {
    return [];
  }

  const clampedCuts: TimeSegment[] = [];
  for (const cut of cuts) {
    if (!Number.isFinite(cut.start) || !Number.isFinite(cut.end)) continue;
    const s = Math.max(safeStart, Math.min(safeEnd, cut.start));
    const e = Math.max(safeStart, Math.min(safeEnd, cut.end));
    if (e > s + EPSILON) {
      clampedCuts.push({ start: s, end: e });
    }
  }

  if (clampedCuts.length === 0) {
    return [{ start: safeStart, end: safeEnd }];
  }

  clampedCuts.sort((a, b) => a.start - b.start || a.end - b.end);

  const mergedCuts: TimeSegment[] = [clampedCuts[0]];
  for (let i = 1; i < clampedCuts.length; i++) {
    const prev = mergedCuts[mergedCuts.length - 1];
    const curr = clampedCuts[i];
    if (curr.start <= prev.end + EPSILON) {
      prev.end = Math.max(prev.end, curr.end);
    } else {
      mergedCuts.push({ start: curr.start, end: curr.end });
    }
  }

  const kept: TimeSegment[] = [];
  let cursor = safeStart;

  for (const cut of mergedCuts) {
    if (cut.start > cursor + EPSILON) {
      kept.push({ start: cursor, end: cut.start });
    }
    cursor = Math.max(cursor, cut.end);
  }

  if (safeEnd > cursor + EPSILON) {
    kept.push({ start: cursor, end: safeEnd });
  }

  return kept;
}

function getRawSegmentsDuration(segments: TimeSegment[]): number {
  let total = 0;
  for (const seg of segments) {
    total += Math.max(0, seg.end - seg.start);
  }
  return total;
}

function mapLinearOffsetToSource(
  linearOffset: number,
  segments: TimeSegment[]
): number {
  if (segments.length === 0) return 0;

  let remaining = Math.max(0, linearOffset);
  for (let i = 0; i < segments.length; i++) {
    const seg = segments[i];
    const len = Math.max(0, seg.end - seg.start);
    const isLast = i === segments.length - 1;
    if (isLast || remaining < len - EPSILON) {
      return Math.min(seg.end, seg.start + Math.min(remaining, len));
    }
    remaining = Math.max(0, remaining - len);
  }

  return segments[segments.length - 1].end;
}

/**
 * Returns the effective output duration in seconds given kept segments,
 * playback speed, loop mode, and end freeze duration.
 */
export function getEffectiveDuration(
  segments: TimeSegment[],
  speed: number,
  loopMode: LoopMode,
  endFreezeSec: number
): number {
  const rawDuration = getRawSegmentsDuration(segments);
  if (rawDuration <= EPSILON) return 0;

  const safeSpeed = Math.max(0.05, Number.isFinite(speed) ? speed : 1);
  const safeFreeze = Math.max(0, Number.isFinite(endFreezeSec) ? endFreezeSec : 0);

  const singlePass = rawDuration / safeSpeed;
  const motionDuration = loopMode === 'pingpong' ? singlePass * 2 : singlePass;

  return motionDuration + safeFreeze;
}

/**
 * Builds the frame sampling plan across kept segments at timing.speed & fps.
 * Handles 'normal', 'reverse', and 'pingpong' (without duplicating turnaround frames),
 * adds endFreezeSec to the last frame's delayMs, and guarantees delayMs >= 20.
 */
export function buildFramePlan(
  segments: TimeSegment[],
  timing: TimingSettings,
  fps: number
): FramePlan[] {
  const rawDuration = getRawSegmentsDuration(segments);
  if (segments.length === 0 || rawDuration <= EPSILON) {
    return [];
  }

  const safeFps = Math.max(1, Number.isFinite(fps) ? fps : 15);
  const safeSpeed = Math.max(0.05, Number.isFinite(timing.speed) ? timing.speed : 1);
  const safeFreeze = Math.max(
    0,
    Number.isFinite(timing.endFreezeSec) ? timing.endFreezeSec : 0
  );

  const baseDelayMs = Math.max(MIN_DELAY_MS, Math.round(1000 / safeFps));
  const singlePassSec = rawDuration / safeSpeed;
  const forwardCount = Math.max(1, Math.round(singlePassSec * safeFps));

  const forwardTimes: number[] = [];
  if (forwardCount === 1) {
    forwardTimes.push(mapLinearOffsetToSource(0, segments));
  } else {
    const step = rawDuration / forwardCount;
    for (let i = 0; i < forwardCount; i++) {
      forwardTimes.push(mapLinearOffsetToSource(i * step, segments));
    }
  }

  let orderedTimes: number[];
  if (timing.loopMode === 'reverse') {
    orderedTimes = [...forwardTimes].reverse();
  } else if (timing.loopMode === 'pingpong') {
    if (forwardTimes.length <= 2) {
      orderedTimes = [...forwardTimes];
    } else {
      const returnTimes = forwardTimes.slice(1, -1).reverse();
      orderedTimes = [...forwardTimes, ...returnTimes];
    }
  } else {
    orderedTimes = forwardTimes;
  }

  const plan: FramePlan[] = orderedTimes.map((sourceTime) => ({
    sourceTime,
    delayMs: baseDelayMs,
  }));

  if (safeFreeze > 0 && plan.length > 0) {
    plan[plan.length - 1].delayMs = Math.max(
      MIN_DELAY_MS,
      plan[plan.length - 1].delayMs + Math.round(safeFreeze * 1000)
    );
  }

  return plan;
}

/**
 * Maps a continuous preview playback time (in output seconds) to the
 * corresponding source video timestamp, smoothly skipping cut ranges,
 * handling reverse/pingpong, and pausing during endFreezeSec.
 */
export function mapPlaybackTimeToSource(
  playbackSec: number,
  segments: TimeSegment[],
  timing: TimingSettings
): { sourceTime: number; isFrozen: boolean } {
  if (segments.length === 0) {
    return { sourceTime: Math.max(0, timing.trimStart), isFrozen: false };
  }

  const rawDuration = getRawSegmentsDuration(segments);
  if (rawDuration <= EPSILON) {
    return { sourceTime: segments[0].start, isFrozen: false };
  }

  const safeSpeed = Math.max(0.05, Number.isFinite(timing.speed) ? timing.speed : 1);
  const safeFreeze = Math.max(
    0,
    Number.isFinite(timing.endFreezeSec) ? timing.endFreezeSec : 0
  );

  const singlePassSec = rawDuration / safeSpeed;
  const motionDuration =
    timing.loopMode === 'pingpong' ? singlePassSec * 2 : singlePassSec;
  const totalDuration = motionDuration + safeFreeze;

  const safePlayback = Number.isFinite(playbackSec) ? playbackSec : 0;
  const wrapped =
    totalDuration > EPSILON
      ? ((safePlayback % totalDuration) + totalDuration) % totalDuration
      : 0;

  if (safeFreeze > EPSILON && wrapped >= motionDuration - EPSILON) {
    const finalLinear = timing.loopMode === 'normal' ? rawDuration : 0;
    return {
      sourceTime: mapLinearOffsetToSource(finalLinear, segments),
      isFrozen: true,
    };
  }

  let linearOffset: number;
  if (timing.loopMode === 'reverse') {
    linearOffset = Math.max(0, rawDuration - wrapped * safeSpeed);
  } else if (timing.loopMode === 'pingpong') {
    if (wrapped <= singlePassSec) {
      linearOffset = wrapped * safeSpeed;
    } else {
      linearOffset = Math.max(
        0,
        rawDuration - (wrapped - singlePassSec) * safeSpeed
      );
    }
  } else {
    linearOffset = wrapped * safeSpeed;
  }

  return {
    sourceTime: mapLinearOffsetToSource(linearOffset, segments),
    isFrozen: false,
  };
}

/**
 * Estimates final GIF file size in bytes based on dimensions, frame count,
 * and palette color depth using a realistic LZW screen-recording heuristic.
 */
export function estimateGifSizeBytes(
  width: number,
  height: number,
  frameCount: number,
  maxColors: number
): number {
  if (width <= 0 || height <= 0 || frameCount <= 0) {
    return 0;
  }

  const clampedColors = Math.max(2, Math.min(256, maxColors));
  const bitsPerPixel = Math.ceil(Math.log2(clampedColors));
  const rawFrameBytes = (width * height * bitsPerPixel) / 8;
  const paletteOverhead = clampedColors * 3 + 32;
  const compressionRatio = 0.14;

  const estimated =
    1024 + frameCount * (rawFrameBytes * compressionRatio + paletteOverhead);

  return Math.max(0, Math.round(estimated));
}

/**
 * Formats seconds as MM:SS.d (e.g. "00:12.4").
 */
export function formatTime(seconds: number): string {
  const safe = Number.isFinite(seconds) && seconds > 0 ? seconds : 0;
  const totalTenths = Math.round(safe * 10);
  const mins = Math.floor(totalTenths / 600);
  const remTenths = totalTenths % 600;
  const secs = Math.floor(remTenths / 10);
  const tenths = remTenths % 10;

  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}.${tenths}`;
}

/**
 * Formats byte count into human-readable units (e.g. "2.4 MB" or "480 KB").
 */
export function formatBytes(bytes: number): string {
  const safe = Number.isFinite(bytes) && bytes > 0 ? bytes : 0;

  if (safe < 1024) {
    return `${Math.round(safe)} B`;
  }
  if (safe < 1024 * 1024) {
    return `${Math.round(safe / 1024)} KB`;
  }
  if (safe < 1024 * 1024 * 1024) {
    return `${(safe / (1024 * 1024)).toFixed(1)} MB`;
  }
  return `${(safe / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}
