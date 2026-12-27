import { describe, expect, it } from 'vitest';
import type { TimingSettings } from '../types/editor';
import {
  buildFramePlan,
  estimateGifSizeBytes,
  formatBytes,
  formatTime,
  getEffectiveDuration,
  getKeptSegments,
  mapPlaybackTimeToSource,
} from './timeline';

describe('getKeptSegments', () => {
  it('returns the full trimmed range when there are no cuts', () => {
    expect(getKeptSegments(1, 10, [])).toEqual([{ start: 1, end: 10 }]);
  });

  it('returns empty array when trimEnd <= trimStart', () => {
    expect(getKeptSegments(5, 5, [])).toEqual([]);
    expect(getKeptSegments(8, 3, [])).toEqual([]);
  });

  it('splits around a single middle cut', () => {
    const kept = getKeptSegments(0, 10, [{ id: 'c1', start: 3, end: 6 }]);
    expect(kept).toEqual([
      { start: 0, end: 3 },
      { start: 6, end: 10 },
    ]);
  });

  it('handles multiple unsorted non-overlapping cuts', () => {
    const kept = getKeptSegments(0, 12, [
      { id: 'c2', start: 7, end: 9 },
      { id: 'c1', start: 2, end: 4 },
    ]);
    expect(kept).toEqual([
      { start: 0, end: 2 },
      { start: 4, end: 7 },
      { start: 9, end: 12 },
    ]);
  });

  it('merges overlapping and adjacent cuts', () => {
    const kept = getKeptSegments(0, 10, [
      { id: 'c1', start: 2, end: 5 },
      { id: 'c2', start: 4, end: 7 },
      { id: 'c3', start: 7, end: 8 },
    ]);
    expect(kept).toEqual([
      { start: 0, end: 2 },
      { start: 8, end: 10 },
    ]);
  });

  it('clamps cuts to [trimStart, trimEnd] and ignores out-of-range cuts', () => {
    const kept = getKeptSegments(2, 8, [
      { id: 'before', start: 0, end: 1 },
      { id: 'leftOverlap', start: 1, end: 3 },
      { id: 'rightOverlap', start: 7, end: 10 },
      { id: 'after', start: 9, end: 12 },
    ]);
    expect(kept).toEqual([{ start: 3, end: 7 }]);
  });

  it('returns empty array when a cut covers the entire trimmed range', () => {
    expect(getKeptSegments(2, 8, [{ id: 'all', start: 0, end: 10 }])).toEqual(
      []
    );
  });
});

describe('getEffectiveDuration', () => {
  const segments = [
    { start: 0, end: 2 },
    { start: 4, end: 6 },
  ]; // total raw = 4s

  it('computes duration for normal, reverse, pingpong, speed, and endFreeze', () => {
    expect(getEffectiveDuration(segments, 1, 'normal', 0)).toBeCloseTo(4);
    expect(getEffectiveDuration(segments, 2, 'normal', 0)).toBeCloseTo(2);
    expect(getEffectiveDuration(segments, 0.5, 'reverse', 1)).toBeCloseTo(9);
    expect(getEffectiveDuration(segments, 2, 'pingpong', 0.5)).toBeCloseTo(4.5);
  });

  it('returns 0 for empty segments', () => {
    expect(getEffectiveDuration([], 1, 'normal', 2)).toBe(0);
  });
});

describe('buildFramePlan', () => {
  const baseTiming: TimingSettings = {
    trimStart: 0,
    trimEnd: 2,
    cuts: [],
    speed: 1,
    loopMode: 'normal',
    endFreezeSec: 0,
  };

  it('samples frames across kept segments at normal speed', () => {
    const segments = [
      { start: 0, end: 1 },
      { start: 3, end: 4 },
    ];
    const plan = buildFramePlan(segments, baseTiming, 10);
    expect(plan).toHaveLength(20);
    expect(plan[0].sourceTime).toBeCloseTo(0);
    expect(plan[0].delayMs).toBe(100);
    // Second half of frames should jump across the [1, 3] cut
    expect(plan[10].sourceTime).toBeCloseTo(3);
  });

  it('adjusts frame count according to speed', () => {
    const segments = [{ start: 0, end: 4 }];
    const fast = buildFramePlan(segments, { ...baseTiming, speed: 2 }, 10);
    expect(fast).toHaveLength(20);
  });

  it('reverses frame order in reverse mode', () => {
    const segments = [{ start: 0, end: 1 }];
    const plan = buildFramePlan(
      segments,
      { ...baseTiming, loopMode: 'reverse' },
      5
    );
    expect(plan).toHaveLength(5);
    expect(plan[0].sourceTime).toBeGreaterThan(plan[plan.length - 1].sourceTime);
  });

  it('creates pingpong sequence without duplicating turnaround frames', () => {
    const segments = [{ start: 0, end: 1 }];
    const plan = buildFramePlan(
      segments,
      { ...baseTiming, loopMode: 'pingpong' },
      5
    );
    // 5 forward frames: [0, 1, 2, 3, 4], return: [3, 2, 1] -> 8 frames total
    expect(plan).toHaveLength(8);
    expect(plan[4].sourceTime).not.toBeCloseTo(plan[5].sourceTime);
    expect(plan[3].sourceTime).toBeCloseTo(plan[5].sourceTime);
    expect(plan[1].sourceTime).toBeCloseTo(plan[7].sourceTime);
  });

  it('adds endFreezeSec to the last frame delay and enforces delayMs >= 20', () => {
    const segments = [{ start: 0, end: 1 }];
    const plan = buildFramePlan(
      segments,
      { ...baseTiming, endFreezeSec: 1.5 },
      100 // 10ms raw -> clamped to 20ms
    );
    expect(plan[0].delayMs).toBe(20);
    expect(plan[plan.length - 1].delayMs).toBe(1520);
  });

  it('returns empty array for empty segments', () => {
    expect(buildFramePlan([], baseTiming, 15)).toEqual([]);
  });
});

describe('mapPlaybackTimeToSource', () => {
  const segments = [
    { start: 0, end: 2 },
    { start: 5, end: 7 },
  ]; // raw = 4s

  const timing: TimingSettings = {
    trimStart: 0,
    trimEnd: 7,
    cuts: [{ id: 'c1', start: 2, end: 5 }],
    speed: 1,
    loopMode: 'normal',
    endFreezeSec: 1,
  };

  it('skips cut ranges in normal mode and freezes during endFreezeSec', () => {
    expect(mapPlaybackTimeToSource(1, segments, timing)).toEqual({
      sourceTime: 1,
      isFrozen: false,
    });
    expect(mapPlaybackTimeToSource(2.5, segments, timing)).toEqual({
      sourceTime: 5.5,
      isFrozen: false,
    });
    const frozen = mapPlaybackTimeToSource(4.5, segments, timing);
    expect(frozen.isFrozen).toBe(true);
    expect(frozen.sourceTime).toBeCloseTo(7);
  });

  it('maps reverse mode backwards across kept segments', () => {
    const revTiming: TimingSettings = {
      ...timing,
      loopMode: 'reverse',
      endFreezeSec: 0,
    };
    const res = mapPlaybackTimeToSource(1, segments, revTiming);
    expect(res.isFrozen).toBe(false);
    expect(res.sourceTime).toBeCloseTo(6);
  });

  it('maps pingpong forward then backward', () => {
    const ppTiming: TimingSettings = {
      ...timing,
      loopMode: 'pingpong',
      endFreezeSec: 0,
    };
    // Forward at t=1 -> source 1; Return at t=5 (1s into return from 4s) -> linear 3 -> source 6
    expect(mapPlaybackTimeToSource(1, segments, ppTiming).sourceTime).toBeCloseTo(
      1
    );
    expect(mapPlaybackTimeToSource(5, segments, ppTiming).sourceTime).toBeCloseTo(
      6
    );
  });
});

describe('estimateGifSizeBytes & formatting helpers', () => {
  it('estimates size monotonically with resolution, frames, and colors', () => {
    const small = estimateGifSizeBytes(480, 270, 30, 64);
    const large = estimateGifSizeBytes(960, 540, 60, 256);
    expect(small).toBeGreaterThan(0);
    expect(large).toBeGreaterThan(small);
    expect(estimateGifSizeBytes(0, 100, 10, 128)).toBe(0);
  });

  it('formats time and bytes cleanly', () => {
    expect(formatTime(12.4)).toBe('00:12.4');
    expect(formatTime(65.05)).toBe('01:05.1');
    expect(formatTime(-3)).toBe('00:00.0');

    expect(formatBytes(512)).toBe('512 B');
    expect(formatBytes(480 * 1024)).toBe('480 KB');
    expect(formatBytes(2.4 * 1024 * 1024)).toBe('2.4 MB');
  });
});
